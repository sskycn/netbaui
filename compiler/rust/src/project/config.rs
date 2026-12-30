use super::{
    UI_VERSION, output,
    paths::{self, resolve},
};
use crate::{
    CompileResult, Diagnostic, HtmlMode, HtmlOptions,
    html::{Location, Origin},
};
use serde::Deserialize;
use serde_json::{Map, Value};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    rc::Rc,
};

/// Paths are relative to cwd, except input, output and JSON settings, which are
/// relative to the configuration file. Overrides use the JSON configuration keys.
#[derive(Clone, Debug, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ProjectOptions {
    pub cwd: PathBuf,
    pub config: Option<PathBuf>,
    pub input: Option<PathBuf>,
    pub output: Option<PathBuf>,
    pub ui_root: Option<PathBuf>,
    pub overrides: Map<String, Value>,
}

impl Default for ProjectOptions {
    fn default() -> Self {
        Self {
            cwd: ".".into(),
            config: None,
            input: None,
            output: None,
            ui_root: None,
            overrides: Map::new(),
        }
    }
}

#[derive(Deserialize, serde::Serialize, PartialEq)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Settings {
    src: String,
    out_dir: String,
    pub pages: String,
    pub layouts: String,
    components: String,
    pub assets: String,
    pub base: String,
    pub asset_mode: String,
    pub minify: bool,
    strict: bool,
    pub manual: bool,
    pub manifest: bool,
    html_mode: String,
    pub css_mode: String,
    pub js_mode: String,
    optimize: bool,
    pub max_compress: bool,
    pub precompress: bool,
    pub inline_assets: bool,
    pub styles: Vec<String>,
    pub modules: Vec<String>,
    pub extra: Vec<String>,
    depth: usize,
    pub(super) max_bytes: usize,
    pub host: String,
    pub port: u16,
}

impl Default for Settings {
    fn default() -> Self {
        let defaults = HtmlOptions::default();
        Self {
            src: "src".into(),
            out_dir: "dist".into(),
            pages: "pages".into(),
            layouts: "layouts".into(),
            components: "components".into(),
            assets: "assets".into(),
            base: String::new(),
            asset_mode: "auto".into(),
            minify: false,
            strict: true,
            manual: false,
            manifest: false,
            html_mode: "readable".into(),
            css_mode: "full".into(),
            js_mode: "modules".into(),
            optimize: false,
            max_compress: false,
            precompress: false,
            inline_assets: false,
            styles: vec![],
            modules: vec![],
            extra: vec![],
            depth: defaults.depth,
            max_bytes: defaults.max_bytes,
            host: "127.0.0.1".into(),
            port: 4177,
        }
    }
}

#[derive(PartialEq)]
pub(super) struct Config {
    pub file: PathBuf,
    pub settings: Settings,
    pub source: String,
    pub auto_css: bool,
    pub src: PathBuf,
    pub pages: PathBuf,
    pub out: PathBuf,
    pub single: Option<(String, String)>,
    pub dist: PathBuf,
    pub(super) exports: HashMap<String, String>,
}

#[derive(Deserialize, PartialEq)]
struct UiPackage {
    version: String,
    exports: HashMap<String, String>,
}

/// Project settings shared by native tools that do not need a source graph.
struct ProjectSettings {
    pub file: PathBuf,
    cwd: PathBuf,
    pub source: String,
    pub values: Map<String, Value>,
    origin: Rc<Origin>,
    configured: bool,
}

impl ProjectOptions {
    /// Read the project configuration and apply invocation overrides once.
    #[doc(hidden)]
    pub fn read_settings(&self) -> Result<(PathBuf, Map<String, Value>), Diagnostic> {
        self.load_settings()
            .map(|s| (s.file, s.values))
            .map_err(|e| *e)
    }

    fn load_settings(&self) -> CompileResult<ProjectSettings> {
        let at = Location::project();
        let cwd = fs::canonicalize(&self.cwd).map_err(|e| at.error("NB5002", e.to_string()))?;
        let file = resolve(
            &cwd,
            self.config
                .as_deref()
                .unwrap_or(Path::new("netbaui.config.json")),
        );
        file.parent()
            .ok_or_else(|| at.error("NB5002", "Invalid configuration file"))?;
        let configured = self.config.is_some() || file.exists();
        let source = if configured {
            fs::read_to_string(&file)
                .map_err(|e| at.error("NB5002", format!("Cannot read {}: {e}", file.display())))?
        } else {
            "{}".to_owned()
        };
        let origin = Rc::new(Origin {
            file: if configured {
                file.file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into()
            } else {
                "project".into()
            },
            input: if configured {
                Rc::from(source.as_str())
            } else {
                Rc::from("")
            },
            chain: vec![],
        });
        let mut json: Map<String, Value> = serde_json::from_str(&source).map_err(|e| {
            let offset = source
                .split_inclusive('\n')
                .take(e.line().saturating_sub(1))
                .map(str::len)
                .sum::<usize>()
                + e.column().saturating_sub(1);
            Location {
                origin: origin.clone(),
                offset,
            }
            .error("NB5002", format!("Cannot read JSON configuration: {e}"))
        })?;
        json.extend(self.overrides.clone());
        Ok(ProjectSettings {
            file,
            cwd,
            source,
            values: json,
            origin,
            configured,
        })
    }
}

#[doc(hidden)]
pub fn valid_base(base: &str) -> bool {
    base == "/"
        || (base.starts_with('/')
            && base.ends_with('/')
            && base[1..base.len() - 1].split('/').all(identifier))
}

impl Config {
    pub fn load(options: ProjectOptions, production: bool) -> CompileResult<Self> {
        let at = Location::project();
        let ProjectSettings {
            file,
            cwd,
            source,
            values: mut json,
            origin,
            configured,
        } = options.load_settings()?;
        let root = file.parent().expect("checked configuration path");
        let invalid = |message: &str| {
            let offset = source
                .match_indices('"')
                .find_map(|(i, _)| {
                    let (key, tail) = source[i + 1..].split_once('"')?;
                    (!key.is_empty() && tail.trim_start().starts_with(':') && message.contains(key))
                        .then_some(i)
                })
                .unwrap_or(0);
            Location {
                origin: origin.clone(),
                offset,
            }
            .error("NB5002", message)
        };
        let explicit_src = options.overrides.contains_key("src");
        if production && !json.contains_key("optimize") {
            json.entry("maxCompress").or_insert(true.into());
        }
        let maximum = json.get("maxCompress") == Some(&Value::Bool(true));
        let auto_css = maximum && !json.contains_key("cssMode");
        if maximum {
            json.entry("htmlMode").or_insert("minimal".into());
            json.entry("jsMode").or_insert("shared".into());
            json.entry("precompress").or_insert(true.into());
        }
        if maximum || json.get("optimize") == Some(&Value::Bool(true)) {
            json.entry("minify").or_insert(true.into());
            json.entry("htmlMode").or_insert("compact".into());
            json.entry("cssMode").or_insert("shared".into());
        }
        let s: Settings =
            serde_json::from_value(Value::Object(json)).map_err(|e| invalid(&e.to_string()))?;
        if !matches!(s.html_mode.as_str(), "readable" | "compact" | "minimal") {
            return Err(invalid("Expected htmlMode readable, compact or minimal"));
        }
        if !matches!(s.css_mode.as_str(), "full" | "page" | "shared") {
            return Err(invalid("Expected cssMode full, shared or page"));
        }
        if !matches!(s.js_mode.as_str(), "modules" | "shared") {
            return Err(invalid("Expected jsMode modules or shared"));
        }
        if !matches!(s.asset_mode.as_str(), "auto" | "full") {
            return Err(invalid("assetMode must be full or auto"));
        }
        if !s.base.is_empty() && !valid_base(&s.base) {
            return Err(invalid("base must be empty or a path such as /team/"));
        }
        for (key, list) in [
            ("modules", &s.modules),
            ("extra", &s.extra),
            ("styles", &s.styles),
        ] {
            if list
                .iter()
                .any(|name| name.contains('\\') || !paths::safe_name(name))
            {
                return Err(invalid(&format!("Expected safe relative paths in {key}")));
            }
        }
        for name in &s.styles {
            if !super::styles::known(name) {
                return Err(invalid(&format!("Unknown CSS module {name}")));
            }
        }
        if !(1..=128).contains(&s.depth) || s.max_bytes == 0 || s.port == 0 || s.host.is_empty() {
            return Err(invalid("Invalid depth, maxBytes, host or port"));
        }
        for (key, name) in [
            ("src", &s.src),
            ("outDir", &s.out_dir),
            ("pages", &s.pages),
            ("layouts", &s.layouts),
            ("components", &s.components),
            ("assets", &s.assets),
        ] {
            if name.trim().is_empty() || name.contains('\0') {
                return Err(invalid(&format!("Invalid path {key}")));
            }
        }
        let mut src = resolve(root, &s.src);
        let input = options.input.map(|p| resolve(root, p));
        if let Some(path) = &input
            && !path.starts_with(&src)
            && !configured
            && !explicit_src
        {
            src = path
                .parent()
                .ok_or_else(|| invalid("Invalid input"))?
                .to_owned();
        }
        let src = fs::canonicalize(src)
            .ok()
            .filter(|p| p.is_dir())
            .ok_or_else(|| invalid(&format!("Missing source directory {}", s.src)))?;
        for (key, name) in [
            ("pages", &s.pages),
            ("layouts", &s.layouts),
            ("components", &s.components),
            ("assets", &s.assets),
        ] {
            if !resolve(&src, name).starts_with(&src) {
                return Err(invalid(&format!("{key} must be under src")));
            }
        }
        let pages = resolve(&src, &s.pages);
        let mut out = resolve(root, &s.out_dir);
        let single = if let Some(path) = input {
            let name = paths::logical(
                path.strip_prefix(&src)
                    .map_err(|_| invalid("Compile an HTML file inside src"))?,
            )?;
            if super::ssr::is_template(&name) {
                return Err(invalid(
                    "Use project build --manifest for .nbhtml templates",
                ));
            }
            if !paths::is_html(&name) {
                return Err(invalid("Compile an HTML file inside src"));
            }
            let target = options
                .output
                .map(|p| resolve(root, p))
                .unwrap_or_else(|| out.join(path.file_name().unwrap()));
            let dest = paths::logical(Path::new(target.file_name().unwrap_or_default()))?;
            if !paths::is_html(&dest) {
                return Err(invalid("Expected -o file.html"));
            }
            out = target.parent().unwrap().to_owned();
            Some((name, dest))
        } else {
            if options.output.is_some() {
                return Err(invalid("Use outDir for a multi-page build"));
            }
            None
        };
        output::validate(&src, &out)?;
        let ui = if let Some(dir) = options.ui_root {
            resolve(&cwd, dir)
        } else {
            std::env::current_exe()
                .map_err(|e| invalid(&e.to_string()))?
                .with_file_name("ui")
        };
        let ui = fs::canonicalize(ui).map_err(|_| {
            invalid("Missing UI assets. Supply --ui-root or install ui beside netbaui-rs")
        })?;
        let pkg: UiPackage = serde_json::from_slice(&paths::read(&ui, "package.json", &at)?)
            .map_err(|e| invalid(&format!("Invalid UI package.json: {e}")))?;
        if pkg.version != UI_VERSION {
            return Err(invalid(&format!(
                "Expected UI {UI_VERSION}, found {}",
                pkg.version
            )));
        }
        let dist = ui.join("dist");
        if !dist.is_dir() || fs::canonicalize(&dist).ok().as_ref() != Some(&dist) {
            return Err(invalid("Expected a built UI dist directory"));
        }
        output::disjoint(&dist, &out)?;
        Ok(Self {
            file,
            settings: s,
            source,
            auto_css,
            src,
            pages,
            out,
            dist,
            exports: pkg.exports,
            single,
        })
    }

    pub fn html(&self, entry: &str) -> HtmlOptions {
        let s = &self.settings;
        HtmlOptions {
            cwd: self.src.clone(),
            filename: entry.into(),
            strict: s.strict,
            manual: s.manual,
            html_mode: match s.html_mode.as_str() {
                "minimal" => HtmlMode::Minimal,
                "compact" => HtmlMode::Compact,
                _ => HtmlMode::Readable,
            },
            depth: s.depth,
            max_bytes: s.max_bytes,
        }
    }

    pub fn library(&self, name: &str, at: &Location) -> CompileResult<String> {
        let key = format!("./{name}");
        let entry = self.exports.get(&key).cloned().or_else(|| {
            // The package also exports modular JS through ./dist/*.
            if let Some(module) = name.strip_prefix("dist/") {
                if !module.ends_with(".js") || !paths::safe_name(module) || module.contains('*') {
                    return None;
                }
                return Some(self.exports.get("./dist/*")?.replace('*', module));
            }
            let component = name.strip_prefix("components/")?;
            if !identifier(component) {
                return None;
            }
            Some(self.exports.get("./components/*")?.replace('*', component))
        });
        entry
            .and_then(|s| s.strip_prefix("./dist/").map(str::to_owned))
            .filter(|s| {
                name != "auto"
                    && s.ends_with(".js")
                    && !s.contains(['*', '\\'])
                    && paths::safe_name(s)
            })
            .ok_or_else(|| at.error("NB2003", format!("Use a modular @netba/ui entry: {name}")))
    }
}

fn identifier(name: &str) -> bool {
    !name.is_empty()
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
}
