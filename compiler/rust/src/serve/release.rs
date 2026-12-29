//! Open a complete release without loading source files or UI distribution assets.
use super::ssr::Renderer;
use netbaui_compiler::{FileRecord, ProjectOptions, SsrManifest, UI_VERSION, valid_base};
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File},
    io::{self, Read},
    path::{Path, PathBuf},
};

const MANIFEST: &str = "netbaui-manifest.json";

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    out_dir: Option<PathBuf>,
    host: Option<String>,
    port: Option<u16>,
    base: Option<String>,
}

#[derive(Deserialize)]
struct Page {
    entry: String,
    render: Option<String>,
    html: String,
    #[serde(default)]
    links: Vec<String>,
}

#[derive(Deserialize)]
struct Release {
    version: String,
    pages: Vec<Page>,
    files: Vec<FileRecord>,
    #[serde(default)]
    brotli: Vec<FileRecord>,
    #[serde(default)]
    gzip: Vec<FileRecord>,
    ssr: Option<SsrManifest>,
}

pub(super) struct Site {
    pub host: String,
    pub port: u16,
    pub base: String,
    pub files: HashMap<String, Asset>,
    pub renderer: Option<Renderer>,
}

pub(super) struct Asset {
    pub original: Variant,
    pub br: Option<Variant>,
    pub gzip: Option<Variant>,
}

pub(super) struct Variant {
    path: PathBuf,
    pub etag: String,
}

fn read(path: &Path) -> Result<Vec<u8>, String> {
    fs::read(path).map_err(|e| format!("Cannot read {}: {e}", path.display()))
}

fn regular(path: &Path) -> bool {
    fs::canonicalize(path).as_deref().ok() == Some(path) && path.is_file()
}

impl Variant {
    pub fn open(&self) -> io::Result<File> {
        if !regular(&self.path) {
            return Err(io::ErrorKind::NotFound.into());
        }
        File::open(&self.path)
    }

    fn verify(
        root: &Path,
        record: &FileRecord,
        mut page: Option<&mut Vec<u8>>,
    ) -> Result<Self, String> {
        let name = &record.path;
        if name == MANIFEST
            || name.contains(['\\', ':', '\0'])
            || name.split('/').any(|s| matches!(s, "" | "." | ".."))
        {
            return Err(format!("Invalid manifest path {name:?}"));
        }
        let file = Self {
            path: root.join(name),
            etag: format!("\"{}\"", record.hash),
        };
        let mut input = file
            .open()
            .map_err(|_| format!("Expected a regular file without symlinks: {name}"))?;
        let mut digest = Sha256::new();
        let mut buf = [0; 32768];
        let mut length = 0;
        loop {
            let n = input
                .read(&mut buf)
                .map_err(|e| format!("Cannot read {name}: {e}"))?;
            if n == 0 {
                break;
            }
            length += n;
            digest.update(&buf[..n]);
            if let Some(bytes) = &mut page {
                bytes.extend_from_slice(&buf[..n]);
            }
        }
        let hash: String = digest
            .finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        if length != record.bytes || hash != record.hash {
            return Err(format!(
                "Size or hash mismatch for {name}. Run netbaui build --manifest again."
            ));
        }
        Ok(file)
    }
}

impl Settings {
    fn load(options: ProjectOptions) -> Result<(Self, PathBuf), String> {
        let (config, values) = options.read_settings().map_err(|e| e.to_string())?;
        let settings: Settings = serde_json::from_value(Value::Object(values))
            .map_err(|e| format!("Invalid server settings: {e}"))?;
        let out = settings.out_dir.as_deref().unwrap_or(Path::new("dist"));
        if settings.host.as_ref().is_some_and(|s| s.trim().is_empty())
            || settings.port == Some(0)
            || out.as_os_str().is_empty()
        {
            return Err("Invalid host, port or outDir".into());
        }
        let out = config.parent().unwrap_or(Path::new(".")).join(out);
        let root = fs::canonicalize(&out)
            .ok()
            .filter(|p| p.is_dir() && !out.is_symlink())
            .ok_or_else(|| {
                format!(
                    "Missing or invalid output directory {}. Run netbaui build --manifest.",
                    out.display()
                )
            })?;
        Ok((settings, root))
    }
}

impl Release {
    fn load(root: &Path) -> Result<Self, String> {
        let path = root.join(MANIFEST);
        if !regular(&path) {
            return Err(format!(
                "Missing or invalid {MANIFEST}. Run netbaui build --manifest."
            ));
        }
        let release: Release = serde_json::from_slice(&read(&path)?)
            .map_err(|e| format!("Invalid {MANIFEST}: {e}. Run netbaui build --manifest."))?;
        if release.version != UI_VERSION {
            return Err(format!(
                "Expected UI {UI_VERSION}. Run netbaui build --manifest with a matching compiler."
            ));
        }
        if release
            .ssr
            .as_ref()
            .is_some_and(|s| s.version != 2 || s.templates.is_empty() || !valid_base(&s.base))
        {
            return Err("Invalid or outdated SSR metadata. Rebuild .nbhtml templates with --manifest and an explicit base.".into());
        }
        Ok(release)
    }

    fn base(&self, configured: Option<String>, render: bool) -> Result<String, String> {
        if render {
            let index = self.ssr.as_ref()
                .ok_or("Missing or outdated SSR metadata. Use .nbhtml pages and run netbaui build --manifest.")?;
            if configured.is_some_and(|b| b != index.base) {
                return Err("SSR requires a matching explicit build base. Run netbaui build --manifest --base / or use your deployment prefix.".into());
            }
            return Ok(index.base.clone());
        }
        let base = configured
            .filter(|s| !s.is_empty())
            .or_else(|| self.ssr.as_ref().map(|s| s.base.clone()))
            .unwrap_or_else(|| "/".into());
        if !valid_base(&base) {
            return Err("Expected base such as /guide/".into());
        }
        Ok(base)
    }
}

impl Site {
    pub fn load(
        options: ProjectOptions,
        routes: Option<PathBuf>,
        check_links: bool,
    ) -> Result<Self, String> {
        let (settings, root) = Settings::load(options)?;
        let release = Release::load(&root)?;
        let base = release.base(settings.base, routes.is_some())?;
        let mut pages = HashSet::new();
        let mut marked = release.ssr.map(|s| s.templates).unwrap_or_default();
        for page in &release.pages {
            let template = page
                .entry
                .rsplit_once('.')
                .is_some_and(|(_, ext)| ext.eq_ignore_ascii_case("nbhtml"));
            let dynamic = match (template, page.render.as_deref()) {
                (true, Some("ssg" | "csr")) => false,
                (_, None) | (true, Some("ssr")) => template,
                _ => return Err(format!("Invalid render mode for {}", page.html)),
            };
            if dynamic != marked.contains_key(&page.html) {
                return Err(format!(
                    "Missing or unexpected SSR template for {}",
                    page.html
                ));
            }
            if !pages.insert(page.html.as_str()) {
                return Err("Duplicate page in manifest".into());
            }
        }
        let mut templates = HashMap::new();
        let mut files = HashMap::new();
        for file in release.files {
            // Retain only verified HTML that will be rendered. Other assets are
            // hashed in chunks, including the precompressed copies.
            let inspect = pages.remove(file.path.as_str()) && marked.contains_key(&file.path);
            let mut bytes = Vec::new();
            let original = Variant::verify(&root, &file, inspect.then_some(&mut bytes))?;
            if inspect {
                let template = marked.swap_remove(&file.path).unwrap();
                let plan = template.verify(&file.path, &bytes)?;
                if routes.is_some() {
                    templates.insert(file.path.clone(), plan);
                }
            }
            if files
                .insert(
                    file.path,
                    Asset {
                        original,
                        br: None,
                        gzip: None,
                    },
                )
                .is_some()
            {
                return Err("Duplicate file in manifest".into());
            }
        }
        for (suffix, variants) in [(".br", release.brotli), (".gz", release.gzip)] {
            for variant in variants {
                let name = &variant.path;
                if files.contains_key(name) {
                    return Err(format!("Encoding collides with original {name}"));
                }
                let original = name
                    .strip_suffix(suffix)
                    .and_then(|s| files.get_mut(s))
                    .ok_or_else(|| format!("Invalid {suffix} variant {name}"))?;
                let slot = if suffix == ".br" {
                    &mut original.br
                } else {
                    &mut original.gzip
                };
                if slot
                    .replace(Variant::verify(&root, &variant, None)?)
                    .is_some()
                {
                    return Err(format!("Duplicate variant {name}"));
                }
            }
        }
        if !pages.is_empty() || !marked.is_empty() {
            return Err("Invalid page reference in manifest".into());
        }
        let renderer = if let Some(path) = routes {
            let path = fs::canonicalize(&path)
                .map_err(|e| format!("Cannot open --ssr configuration: {e}"))?;
            if !path.is_file() || path.starts_with(&root) {
                return Err("Keep the --ssr route file outside the published directory".into());
            }
            for name in templates.keys() {
                files.remove(name);
            }
            let renderer = Renderer::new(&read(&path)?, templates, &files)?;
            if check_links {
                // Links are source-relative entry names. The compiler emits
                // each target's exact public HTML path, including index.html.
                let hidden: HashMap<_, _> = release
                    .pages
                    .iter()
                    .filter(|page| {
                        !files.contains_key(&page.html) && renderer.find(&page.html).is_none()
                    })
                    .map(|page| (&page.entry, &page.html))
                    .collect();
                for page in &release.pages {
                    for link in &page.links {
                        if let Some(target) = hidden.get(link) {
                            return Err(format!(
                                "NB7008 {} links to hidden SSR preview {base}{target}. Add a route for /{target} or link to a public route.",
                                page.entry
                            ));
                        }
                    }
                }
            }
            Some(renderer)
        } else {
            None
        };
        Ok(Self {
            host: settings.host.unwrap_or_else(|| "127.0.0.1".into()),
            port: settings.port.unwrap_or(4177),
            base,
            files,
            renderer,
        })
    }
}
