use netbaui_compiler::{Manifest, ProjectConfig};
use percent_encoding::percent_decode_str;
use std::{
    collections::HashSet,
    fs::{self, File},
    path::{Path, PathBuf},
    sync::{Arc, RwLock},
    thread,
};
use tiny_http::{Header, Method, Request, Response, ResponseBox, Server};

struct Site {
    root: PathBuf,
    base: String,
    brotli: HashSet<PathBuf>,
    gzip: HashSet<PathBuf>,
}

impl Site {
    fn open(&self, request: &Request) -> Option<ResponseBox> {
        let raw = request.url().split(['?', '#']).next()?;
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
        "js" | "mjs" | "cjs" => "text/javascript",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "json" => "application/json",
        "webmanifest" => "application/manifest+json",
        "wasm" => "application/wasm",
        "xml" => "application/xml",
        "txt" => "text/plain",
        _ => "application/octet-stream",
    }
}

// Prefer Brotli on ties, unless an explicit preference excludes it.
fn negotiate(request: &Request, has_br: bool, has_gzip: bool) -> Option<&'static str> {
    let mut br = None;
    let mut gzip = None;
    let mut wildcard = None;
    let mut identity = None;
    for item in request
        .headers()
        .iter()
        .filter(|h| h.field.equiv("Accept-Encoding"))
        .flat_map(|h| h.value.as_str().split(','))
    {
        let (coding, q) = match item.split_once(';') {
            None => (item, 1.0),
            Some((coding, parameters)) => {
                let q = parameters
                    .trim()
                    .split_once('=')
                    .filter(|(k, _)| k.trim().eq_ignore_ascii_case("q"))
                    .and_then(|(_, v)| v.trim().parse::<f32>().ok())
                    .filter(|q| (0.0..=1.0).contains(q))
                    .unwrap_or(0.0);
                (coding, q)
            }
        };
        match coding.trim().to_ascii_lowercase().as_str() {
            "br" => br = Some(q),
            "gzip" | "x-gzip" => gzip = Some(q),
            "identity" => identity = Some(q),
            "*" => wildcard = Some(q),
            _ => (),
        }
    }
    let br = if has_br {
        br.or(wildcard).unwrap_or(0.0)
    } else {
        0.0
    };
    let gzip = if has_gzip {
        gzip.or(wildcard).unwrap_or(0.0)
    } else {
        0.0
    };
    if br > 0.0 && br >= gzip && br >= identity.unwrap_or(0.0) {
        Some("br")
    } else if gzip > 0.0 && gzip >= identity.unwrap_or(0.0) {
        Some("gzip")
    } else if identity == Some(0.0) || (identity.is_none() && wildcard == Some(0.0)) {
        None
    } else {
        Some("identity")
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
