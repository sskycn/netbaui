use netbaui_compiler::ProjectConfig;
use percent_encoding::percent_decode_str;
use std::{
    fs::{self, File},
    path::{Path, PathBuf},
    sync::{Arc, RwLock},
    thread,
};
use tiny_http::{Header, Method, Request, Response, Server};

struct Site {
    root: PathBuf,
    base: String,
}

impl Site {
    fn open(&self, target: &str) -> Option<Response<File>> {
        let raw = target.split(['?', '#']).next()?;
        if raw.split('%').skip(1).any(|part| {
            !part
                .as_bytes()
                .get(..2)
                .is_some_and(|s| s.iter().all(u8::is_ascii_hexdigit))
        }) {
            return None;
        }
        let decoded = percent_decode_str(raw).decode_utf8().ok()?;
        let name = decoded.strip_prefix(&self.base)?;
        let mut path = self.root.clone();
        let mut parts = name.split('/').peekable();
        while let Some(segment) = parts.next() {
            if segment.is_empty() && parts.peek().is_none() {
                path.push("index.html");
            } else if matches!(segment, "" | "." | "..") || segment.contains(['\\', '\0', ':']) {
                return None;
            } else {
                path.push(segment);
            }
        }
        // Compare with the originally validated directory, including all ancestors.
        if fs::canonicalize(&path).ok()? != path || !path.is_file() {
            return None;
        }
        let file = File::open(&path).ok()?;
        Some(
            Response::from_file(file)
                .with_header(Header::from_bytes("Content-Type", mime(&path)).unwrap())
                .with_header(Header::from_bytes("Cache-Control", "no-store").unwrap()),
        )
    }
}

fn mime(file: &Path) -> &'static str {
    match file
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "html" | "htm" => "text/html",
        "css" => "text/css",
        "js" | "mjs" => "text/javascript",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "json" => "application/json",
        _ => "application/octet-stream",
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
    let file = site
        .read()
        .unwrap()
        .as_ref()
        .and_then(|s| s.open(request.url()));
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

    pub fn published(&self, config: &ProjectConfig<'_>) {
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
