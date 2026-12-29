//! Read-only release server. Editing and watching stay in dev.
mod release;
mod ssr;

use crate::media::{mime, negotiate};
use netbaui_compiler::ProjectOptions;
use percent_encoding::percent_decode_str;
use release::{Asset, Site};
use std::{
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};
use tiny_http::{Header, Method, Request, Response, ResponseBox, Server};

const STATIC_WORKERS: usize = 4;
const SSR_WORKERS: usize = 8;

pub const HELP: &str = "netbaui-rs serve [options]
Serve an existing release created by netbaui-rs build --manifest.

  --config FILE   Read project settings (default netbaui.config.json if present)
  --out-dir DIR   Published directory relative to the project (default dist)
  --base /path/   Mount prefix (default / for static sites, build prefix for SSR)
  --host HOST     Listen on this interface (default 127.0.0.1)
  --port PORT     Listen on this port (default 4177)
  --ssr FILE      Render routes from a private JSON file outside the published directory
  --check         Verify files and settings without listening or fetching data

With data-nb-ssr fields, an explicit build base and the configured origin variable set:
  netbaui-rs serve --ssr netbaui.ssr.json --check
  netbaui-rs serve --ssr netbaui.ssr.json --port 8080";

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name, value).unwrap()
}

fn error(status: u16) -> ResponseBox {
    let mut response = Response::from_string(format!(
        "<!doctype html><html lang=en><title>Error {status}</title><h1>Error {status}</h1>"
    ))
    .with_status_code(status)
    .with_header(header("Content-Type", "text/html; charset=utf-8"))
    .with_header(header("Cache-Control", "no-store"));
    if status == 405 {
        response.add_header(header("Allow", "GET, HEAD"));
    }
    if status == 406 {
        response.add_header(header("Vary", "Accept-Encoding"));
    }
    response.boxed()
}

fn static_response(req: &Request, name: &str, asset: &Asset) -> ResponseBox {
    let Some(encoding) = negotiate(req, asset.br.is_some(), asset.gzip.is_some()) else {
        return error(406);
    };
    let selected = match encoding {
        "br" => asset.br.as_ref().unwrap(),
        "gzip" => asset.gzip.as_ref().unwrap(),
        _ => &asset.original,
    };
    let cached = req
        .headers()
        .iter()
        .filter(|h| h.field.equiv("If-None-Match"))
        .flat_map(|h| h.value.as_str().split(','))
        .map(str::trim)
        .any(|s| s == "*" || s.strip_prefix("W/").unwrap_or(s) == selected.etag);
    let Ok(file) = selected.open() else {
        return error(500);
    };
    let mut response = Response::from_file(file)
        .with_chunked_threshold(usize::MAX)
        .with_status_code(if cached { 304 } else { 200 })
        .with_header(header("Content-Type", mime(Path::new(name))))
        .with_header(header("Cache-Control", "no-cache"))
        .with_header(header("ETag", &selected.etag));
    if asset.br.is_some() || asset.gzip.is_some() {
        response.add_header(header("Vary", "Accept-Encoding"));
    }
    if encoding != "identity" {
        response.add_header(header("Content-Encoding", encoding));
    }
    response.boxed()
}

// Decode only after splitting. An encoded slash cannot turn into a route boundary.
fn path(raw: &str) -> Option<String> {
    let raw = raw.strip_prefix('/')?;
    if raw.contains('#')
        || raw.split('%').skip(1).any(|p| {
            !p.as_bytes()
                .get(..2)
                .is_some_and(|pair| pair.iter().all(u8::is_ascii_hexdigit))
        })
    {
        return None;
    }
    let mut decoded = String::with_capacity(raw.len() + 1);
    let mut parts = raw.split('/').peekable();
    while let Some(part) = parts.next() {
        let segment = percent_decode_str(part).decode_utf8().ok()?;
        if (segment.is_empty() && parts.peek().is_some())
            || matches!(segment.as_ref(), "." | "..")
            || segment.contains(['/', '\\', '\0', ':'])
            || segment.chars().any(char::is_control)
        {
            return None;
        }
        decoded.push('/');
        decoded.push_str(&segment);
    }
    Some(decoded)
}

struct Job {
    request: Request,
    index: usize,
    name: String,
}

fn dispatch(request: Request, site: &Site, jobs: &mpsc::SyncSender<Job>) {
    if !matches!(request.method(), Method::Get | Method::Head) {
        let _ = request.respond(error(405));
        return;
    }
    let raw = request.url().split('?').next().unwrap_or_default();
    let Some(decoded) = path(raw) else {
        let _ = request.respond(error(400));
        return;
    };
    let Some(name) = decoded.strip_prefix(&site.base) else {
        let _ = request.respond(error(404));
        return;
    };
    if let Some(index) = site.renderer.as_ref().and_then(|r| r.find(name)) {
        if negotiate(&request, false, false).is_none() {
            let _ = request.respond(error(406));
            return;
        }
        let job = Job {
            request,
            index,
            name: name.to_owned(),
        };
        if let Err(mpsc::TrySendError::Full(job) | mpsc::TrySendError::Disconnected(job)) =
            jobs.try_send(job)
        {
            let _ = job.request.respond(error(503));
        }
        return;
    }
    let index;
    let file = if name.is_empty() || name.ends_with('/') {
        index = format!("{name}index.html");
        &index
    } else {
        name
    };
    let response = match site.files.get(file) {
        Some(asset) => static_response(&request, file, asset),
        None => error(404),
    };
    let _ = request.respond(response);
}

fn render(renderer: &ssr::Renderer, job: Job) {
    let now = Instant::now();
    let query = job.request.url().split_once('?').map_or("", |(_, s)| s);
    let response = match renderer.render(job.index, &job.name, query) {
        Ok(body) => Response::from_data(body)
            .with_chunked_threshold(usize::MAX)
            .with_header(header("Content-Type", "text/html; charset=utf-8"))
            .with_header(header("Cache-Control", "private, no-store"))
            .boxed(),
        Err(status) => error(status),
    };
    eprintln!(
        "SSR {} {} {}ms",
        renderer.pattern(job.index),
        response.status_code().0,
        now.elapsed().as_millis()
    );
    let _ = job.request.respond(response);
}

pub fn run(options: ProjectOptions, routes: Option<PathBuf>, check: bool) -> Result<(), String> {
    let site = Arc::new(Site::load(options, routes)?);
    if check {
        println!("Verified release at {}", site.base);
        return Ok(());
    }
    let server = Arc::new(
        Server::http((site.host.as_str(), site.port))
            .map_err(|e| format!("Cannot listen on {}:{}: {e}", site.host, site.port))?,
    );
    let (tx, rx) = mpsc::channel();
    let stop = tx.clone();
    ctrlc::set_handler(move || {
        let _ = stop.send(Ok(()));
    })
    .map_err(|e| e.to_string())?;
    let running = Arc::new(AtomicBool::new(true));
    let (jobs, queue) = mpsc::sync_channel::<Job>(SSR_WORKERS);
    let mut workers = Vec::new();
    if site.renderer.is_some() {
        let queue = Arc::new(Mutex::new(queue));
        for _ in 0..SSR_WORKERS {
            let queue = queue.clone();
            let site = site.clone();
            workers.push(
                thread::Builder::new()
                    .spawn(move || {
                        loop {
                            // Release the receiver before doing any blocking I/O.
                            let next = queue.lock().unwrap().recv();
                            let Ok(job) = next else { break };
                            render(site.renderer.as_ref().unwrap(), job);
                        }
                    })
                    .map_err(|e| e.to_string())?,
            );
        }
    }
    for _ in 0..STATIC_WORKERS {
        let (server, site, running, jobs, tx) = (
            server.clone(),
            site.clone(),
            running.clone(),
            jobs.clone(),
            tx.clone(),
        );
        workers.push(
            thread::Builder::new()
                .spawn(move || {
                    while running.load(Ordering::Acquire) {
                        match server.recv() {
                            Ok(request) => dispatch(request, &site, &jobs),
                            Err(e) => {
                                let _ = tx.send(Err(e.to_string()));
                                break;
                            }
                        }
                    }
                })
                .map_err(|e| e.to_string())?,
        );
    }
    drop(jobs);
    println!("http://{}{}", server.server_addr(), site.base);
    let result = rx.recv().map_err(|e| e.to_string())?;
    running.store(false, Ordering::Release);
    for _ in 0..STATIC_WORKERS {
        server.unblock();
    }
    drop(server);
    let deadline = Instant::now() + Duration::from_secs(4);
    while workers.iter().any(|w| !w.is_finished()) && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(10));
    }
    result
}
