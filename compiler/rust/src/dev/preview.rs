use crate::media::{index_path, mime, negotiate, request_path};
use netbaui_compiler::{Manifest, ProjectConfig};
use std::{
    collections::HashSet,
    fs::{self, File},
    path::PathBuf,
    sync::{Arc, RwLock},
    thread,
};
use tiny_http::{Header, Method, Request, Response, ResponseBox, Server};

struct Site {
    root: PathBuf,
    base: String,
    brotli: HashSet<PathBuf>,
    gzip: HashSet<PathBuf>,
    has_404: bool,
}

impl Site {
    fn open(&self, request: &Request) -> Option<ResponseBox> {
        let decoded = request_path(request.url().split('?').next()?)?;
        let name = decoded.strip_prefix(&self.base)?;
        let path = self.root.join(index_path(name).as_ref());
        self.file(request, path, 200).or_else(|| {
            if self.has_404 {
                self.file(request, self.root.join("errors/404.html"), 404)
            } else {
                None
            }
        })
    }

    fn file(&self, request: &Request, mut path: PathBuf, status: u16) -> Option<ResponseBox> {
        // Compare with the originally validated directory, including all ancestors.
        if fs::canonicalize(&path).ok()? != path || !path.is_file() {
            return None;
        }
        let content_type = mime(&path);
        let br = self.brotli.contains(&path);
        let gzip = self.gzip.contains(&path);
        let Some(encoding) = negotiate(request, br, gzip) else {
            return Some(
                Response::empty(406)
                    .with_header(Header::from_bytes("Vary", "Accept-Encoding").unwrap())
                    .boxed(),
            );
        };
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
    server: Arc<Server>,
    site: Arc<RwLock<Option<Site>>>,
}

impl Preview {
    pub fn start(config: &ProjectConfig<'_>) -> Result<Self, String> {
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
        Ok(Self { server, site })
    }

    pub fn published(&self, config: &ProjectConfig<'_>, manifest: &Manifest) {
        let mut current = self.site.write().unwrap();
        let base = if config.base.is_empty() {
            "/"
        } else {
            config.base
        };
        let changed = current.as_ref().is_none_or(|site| site.base != base);
        *current = Some(Site {
            root: config.out_dir.to_owned(),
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
        });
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
