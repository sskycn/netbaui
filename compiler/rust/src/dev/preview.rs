use crate::media::{index_path, mime, negotiate, request_path};
use netbaui_compiler::{Manifest, ProjectConfig};
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File},
    hash::{DefaultHasher, Hash, Hasher},
    path::PathBuf,
    sync::{Arc, RwLock},
    thread,
};
use tiny_http::{Header, Method, Request, Response, ResponseBox, Server};

// PageRecord already describes the final URLs, including rewritten chunks,
// transitive imports and shared styles. Navigation links are not load edges.
struct Revisions {
    site: String,
    pages: HashMap<String, String>,
}

impl Revisions {
    fn new(manifest: &Manifest) -> Self {
        let files: HashMap<_, _> = manifest
            .files
            .iter()
            .map(|file| (file.path.as_str(), file.hash.as_str()))
            .collect();
        let revision = |paths: &mut dyn Iterator<Item = &str>| {
            let mut content = DefaultHasher::new();
            let mut styles = DefaultHasher::new();
            for path in paths {
                let group = if path
                    .rsplit_once('.')
                    .is_some_and(|(_, ext)| ext.eq_ignore_ascii_case("css"))
                {
                    &mut styles
                } else {
                    &mut content
                };
                if let Some(hash) = files.get(path) {
                    (path, hash).hash(group);
                } else {
                    path.hash(group);
                }
            }
            format!("{:016x}.{:016x}", content.finish(), styles.finish())
        };
        Self {
            site: revision(&mut manifest.files.iter().map(|file| file.path.as_str())),
            pages: manifest
                .pages
                .iter()
                .map(|page| (page.html.clone(), revision(&mut crate::page_outputs(page))))
                .collect(),
        }
    }

    fn get(&self, path: &str) -> &str {
        self.pages
            .get(index_path(path).as_ref())
            .unwrap_or(&self.site)
    }
}

fn live_response(text: &str, mime: &str, status: u16) -> ResponseBox {
    Response::from_string(text)
        .with_status_code(status)
        .with_header(Header::from_bytes("Content-Type", mime).unwrap())
        .with_header(Header::from_bytes("Cache-Control", "no-store").unwrap())
        .boxed()
}

struct Site {
    root: PathBuf,
    base: String,
    brotli: HashSet<PathBuf>,
    gzip: HashSet<PathBuf>,
    has_404: bool,
    revision: Option<Revisions>,
}

impl Site {
    fn open(&self, request: &Request) -> Option<ResponseBox> {
        let decoded = request_path(request.url().split('?').next()?)?;
        let name = decoded.strip_prefix(&self.base)?;
        if let Some(revision) = &self.revision {
            match name {
                "_netbaui/reload.js" => {
                    return Some(live_response(
                        include_str!("reload.js"),
                        "text/javascript",
                        200,
                    ));
                }
                "_netbaui/revision" => {
                    // Keep the unscoped endpoint for existing clients. A missing
                    // page also follows site changes until its route appears.
                    let path = request
                        .headers()
                        .iter()
                        .find(|h| h.field.equiv("X-NetbaUI-Page"))
                        .and_then(|h| request_path(h.value.as_str()));
                    let current = path
                        .as_deref()
                        .and_then(|p| p.strip_prefix(&self.base))
                        .map_or(revision.site.as_str(), |name| revision.get(name));
                    return Some(live_response(current, "text/plain", 200));
                }
                _ => {}
            }
        }
        let path = self.root.join(index_path(name).as_ref());
        self.file(request, path, 200, name).or_else(|| {
            if self.has_404 {
                self.file(request, self.root.join("errors/404.html"), 404, name)
            } else {
                None
            }
        })
    }

    fn file(
        &self,
        request: &Request,
        mut path: PathBuf,
        status: u16,
        name: &str,
    ) -> Option<ResponseBox> {
        // Compare with the originally validated directory, including all ancestors.
        if fs::canonicalize(&path).ok()? != path || !path.is_file() {
            return None;
        }
        let content_type = mime(&path);
        let inject = self
            .revision
            .as_ref()
            .filter(|_| content_type == "text/html");
        let br = inject.is_none() && self.brotli.contains(&path);
        let gzip = inject.is_none() && self.gzip.contains(&path);
        let Some(encoding) = negotiate(request, br, gzip) else {
            return Some(
                Response::empty(406)
                    .with_header(Header::from_bytes("Vary", "Accept-Encoding").unwrap())
                    .boxed(),
            );
        };
        if let Some(revision) = inject {
            let revision = revision.get(name);
            let mut html = fs::read_to_string(path).ok()?;
            // Keep the doctype first. Do not search inline scripts for closing tags.
            let end = html.trim_end();
            let before_html = end.strip_suffix("</html>").unwrap_or(end).trim_end();
            let offset = before_html
                .strip_suffix("</body>")
                .unwrap_or(before_html)
                .len();
            html.insert_str(
                offset,
                &format!(
                    r#"<script type="module" src="{}_netbaui/reload.js?{revision}"></script>"#,
                    self.base
                ),
            );
            return Some(live_response(&html, "text/html; charset=utf-8", status));
        }
        if encoding != "identity" {
            path.add_extension(if encoding == "br" { "br" } else { "gz" });
            if fs::canonicalize(&path).ok()? != path || !path.is_file() {
                return None;
            }
        }
        let mut response = Response::from_file(File::open(path).ok()?)
            .with_status_code(status)
            .with_header(Header::from_bytes("Content-Type", content_type).unwrap())
            .with_header(Header::from_bytes("Cache-Control", "no-store").unwrap());
        if br || gzip {
            response.add_header(Header::from_bytes("Vary", "Accept-Encoding").unwrap());
        }
        if encoding != "identity" {
            response.add_header(Header::from_bytes("Content-Encoding", encoding).unwrap());
        }
        Some(response.boxed())
    }
}

fn serve(request: Request, site: &RwLock<Option<Site>>) {
    if !matches!(request.method(), Method::Get | Method::Head) {
        let _ = request.respond(
            Response::empty(405).with_header(Header::from_bytes("Allow", "GET, HEAD").unwrap()),
        );
        return;
    }
    // Release the lock before writing to a potentially slow client.
    let file = site.read().unwrap().as_ref().and_then(|s| s.open(&request));
    if let Some(response) = file {
        let _ = request.respond(response);
    } else {
        let _ = request.respond(
            Response::from_string("Missing output. Check the build diagnostics.")
                .with_status_code(404),
        );
    }
}

pub(super) struct Preview {
    reload: bool,
    server: Arc<Server>,
    site: Arc<RwLock<Option<Site>>>,
}

impl Preview {
    pub fn start(config: &ProjectConfig<'_>, reload: bool) -> Result<Self, String> {
        let server = Arc::new(
            Server::http((config.host, config.port))
                .map_err(|e| format!("Cannot listen on {}:{}: {e}", config.host, config.port))?,
        );
        let site = Arc::new(RwLock::new(None));
        let listener = server.clone();
        let current = site.clone();
        thread::Builder::new()
            .name("netbaui-preview".into())
            .spawn(move || {
                for request in listener.incoming_requests() {
                    serve(request, &current);
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(Self {
            server,
            site,
            reload,
        })
    }

    pub fn published(&self, config: &ProjectConfig<'_>, manifest: &Manifest) {
        let base = if config.base.is_empty() {
            "/"
        } else {
            config.base
        };
        let site = Site {
            root: config.out_dir.to_owned(),
            revision: self.reload.then(|| Revisions::new(manifest)),
            base: base.to_owned(),
            has_404: manifest.pages.iter().any(|p| p.html == "errors/404.html"),
            brotli: manifest
                .brotli
                .iter()
                .map(|f| config.out_dir.join(f.path.trim_end_matches(".br")))
                .collect(),
            gzip: manifest
                .gzip
                .iter()
                .map(|f| config.out_dir.join(f.path.trim_end_matches(".gz")))
                .collect(),
        };
        let mut current = self.site.write().unwrap();
        let changed = current.as_ref().is_none_or(|site| site.base != base);
        *current = Some(site);
        drop(current);
        if changed {
            println!("http://{}{base}", self.server.server_addr());
        }
    }
}

impl Drop for Preview {
    fn drop(&mut self) {
        self.server.unblock();
    }
}
