//! Separate loopback editor. Only the dev worker owns the project and writes files.
mod canvas;
mod content;
mod contract;
mod dictionary;
mod document;
mod generate;
mod history;
mod impact;
mod links;
mod media;
pub(crate) mod openapi;
pub(crate) mod projects;
pub(crate) mod publish;
mod recovery;
mod sheet;
mod source;
mod store;
mod work;
pub(crate) use store::upgrade;
mod sync;

use super::{Message, Preview};
use netbaui_compiler::{BuildRequest, Manifest, Project, ProjectOptions};
use serde_json::{Value, json};
use std::{
    fs,
    io::Read,
    sync::{
        Arc,
        mpsc::{self, Sender},
    },
    thread,
};
use tiny_http::{Header, Method, Request, Response, Server};

const MAX_BODY: usize = 1024 * 1024;
type Result<T> = std::result::Result<T, String>;

struct Review {
    plan: store::Plan,
    batch: Option<openapi::editor::Guard>,
}

pub(super) struct Call {
    build: bool,
    review: Option<Box<Review>>,
    reply: Sender<Result<Value>>,
}

fn dispatch(tx: &Sender<Message>, review: Option<Review>, build: bool) -> Result<Value> {
    let (reply, rx) = mpsc::channel();
    tx.send(Message::Request(Call {
        review: review.map(Box::new),
        build,
        reply,
    }))
    .map_err(|_| "请重新启动开发服务")?;
    rx.recv().map_err(|_| "请重新启动开发服务")?
}

// A single worker owns the latest review for all editor modes. Document
// fetches and staging never block the HTTP listener or the build worker.
fn edit(
    options: &ProjectOptions,
    tx: &Sender<Message>,
    pending: &mut Option<Review>,
    draft: &mut Option<(Preview, tempfile::TempDir)>,
    index: &mut links::Index,
    path: &str,
    body: &[u8],
) -> Result<Value> {
    use openapi::editor;
    if matches!(
        path,
        "/plan" | "/batch/plan" | "/source/plan" | "/work/plan"
    ) {
        *pending = None;
    }
    if matches!(path, "/work/scan" | "/work/css" | "/work/fragment") {
        return work::scan(path, body);
    }
    if path == "/work/content" {
        return content::handle(body);
    }
    let workspace = store::Workspace::open(options)?;
    match path {
        "/source" | "/source/scan" => source::inspect(&workspace, body, path == "/source/scan"),
        "/work/tree" | "/work/read" | "/work/search" => work::inspect(&workspace, path, body),
        "/work/drafts" => recovery::handle(&workspace, body),
        "/work/media" => work::gallery(&workspace, index),
        "/work/wrappers" => Ok(generate::wrappers(&workspace)),
        "/work/deliver" => work::deliver(&workspace, options, body),
        "/work/diagnose" => work::diagnose(&workspace, options, body),
        "/work/impact" => impact::inspect(&workspace, index, body),
        "/work/history" => history::inspect(&workspace, body),
        "/work/rebase" => links::rebase(body),
        "/work/retarget" => links::retarget(&workspace, body),
        "/work/uses" => Ok(json!(index.analyze(&workspace)?)),
        "/work/preview" => work::preview(&workspace, options, body, draft),
        "/work/build" => dispatch(tx, None, true),
        "/source/plan" | "/work/plan" => {
            let plan = if path == "/work/plan" {
                work::review(&workspace, options, body, index)?
            } else {
                source::review(&workspace, options, body)?
            };
            let result = plan.describe();
            *pending = Some(Review { plan, batch: None });
            Ok(result)
        }
        "/batch" => editor::load(&workspace),
        "/batch/source" => editor::discover(&workspace, body),
        "/batch/design" => editor::design(&workspace, body),
        "/batch/validate" => {
            let page: generate::Page =
                serde_json::from_slice(body).map_err(|e| format!("配置格式错误 · {e}"))?;
            page.validate()?;
            Ok(json!({}))
        }
        "/batch/plan" => {
            let (plan, guard, result) = editor::review(workspace, options, body)?;
            *pending = Some(Review {
                plan,
                batch: Some(guard),
            });
            Ok(result)
        }
        "/plan" => {
            let draft = serde_json::from_slice(body).map_err(|e| format!("配置格式错误 · {e}"))?;
            let plan = workspace.plan(draft, options)?;
            let result = plan.describe();
            *pending = Some(Review { plan, batch: None });
            Ok(result)
        }
        "/apply" => {
            let request: Value = serde_json::from_slice(body).map_err(|e| e.to_string())?;
            if pending
                .as_ref()
                .is_none_or(|p| request["id"].as_str() != Some(&p.plan.id))
            {
                return Err("变更预览已过期，请重新检查".into());
            }
            let review = pending.take().unwrap();
            if let Some(batch) = &review.batch {
                batch.verify(&workspace, request["confirmed"] == true)?;
            }
            dispatch(tx, Some(review), false)
        }
        _ => Err("Unsupported request".into()),
    }
}

pub(super) struct Studio {
    server: Arc<Server>,
    options: ProjectOptions,
    pub diagnostic: Option<netbaui_compiler::Diagnostic>,
    routes: Vec<Value>,
}

fn nonce() -> Result<String> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

impl Studio {
    pub fn url(&self) -> String {
        format!("http://{}/", self.server.server_addr())
    }

    pub fn start(
        options: ProjectOptions,
        project: &Project,
        tx: Sender<Message>,
        manager: Option<String>,
    ) -> Result<Self> {
        // IndexedDB is origin scoped. Prefer the same loopback port for a
        // reopened project, falling back to a free port on collision.
        let key = store::hash(&project.config().src.to_string_lossy());
        let port = 20000 + u16::from_str_radix(&key[..4], 16).unwrap() % 20000;
        let server = Arc::new(
            Server::http(("127.0.0.1", port))
                .or_else(|_| Server::http(("127.0.0.1", 0)))
                .map_err(|e| e.to_string())?,
        );
        let host = server.server_addr().to_string();
        let origin = format!("http://{host}");
        let csrf = nonce()?;
        let index = include_str!("index.html").replace("SESSION_TOKEN", &csrf);
        let bench = include_str!("workbench.html")
            .replace("SESSION_TOKEN", &csrf)
            .replace("MANAGER_URL", manager.as_deref().unwrap_or(""));
        let ui = project.ui_dist().to_owned();
        let listener = server.clone();
        // Keep slow network reads off the editor listener and the build worker.
        // At most one active import and one pending request per dev session.
        let (imports, jobs) = mpsc::sync_channel::<(Request, Vec<u8>, bool)>(1);
        let worker_options = options.clone();
        let worker_tx = tx.clone();
        thread::Builder::new()
            .name("netbaui-import".into())
            .spawn(move || {
                let mut pending = None;
                let mut draft = None;
                let mut index = links::Index::default();
                for (request, body, remote) in jobs {
                    let (error_status, result) = match request.url() {
                        "/document" | "/models" => (
                            422,
                            document::editor(body, remote, request.url() == "/models"),
                        ),
                        "/reconcile" => (422, sync::compare(&body)),
                        path => (
                            409,
                            edit(
                                &worker_options,
                                &worker_tx,
                                &mut pending,
                                &mut draft,
                                &mut index,
                                path,
                                &body,
                            ),
                        ),
                    };
                    let (status, result) = match result {
                        Ok(doc) => (200, doc),
                        Err(error) => (error_status, crate::diagnostic::editor_error(error)),
                    };
                    respond(
                        request,
                        status,
                        "application/json",
                        result.to_string().as_bytes(),
                    );
                }
            })
            .map_err(|e| e.to_string())?;
        println!("NetbaUI Studio: {origin}/");
        thread::Builder::new()
            .name("netbaui-studio".into())
            .spawn(move || {
                for mut req in listener.incoming_requests() {
                    let matches = |name, val: &str| header_is(&req, name, val);
                    let path = req.url().to_owned();
                    let file = (path == "/document" || path == "/models")
                        && matches("Content-Type", "application/octet-stream");
                    if !matches("Host", &host) {
                        respond(req, 403, "text/plain", b"Forbidden");
                    } else if req.method() == &Method::Get {
                        let (mime, data): (&str, &[u8]) = match path.as_str() {
                            "/" => ("text/html", index.as_bytes()),
                            "/workbench" => ("text/html", bench.as_bytes()),
                            "/workbench.css" => ("text/css", include_bytes!("workbench.css")),
                            "/workbench.js" => ("text/javascript", include_bytes!("workbench.js")),
                            "/sessions.js" => ("text/javascript", include_bytes!("sessions.js")),
                            "/drafts.js" => ("text/javascript", include_bytes!("drafts.js")),
                            "/styles.js" => ("text/javascript", include_bytes!("styles.js")),
                            "/editor.js" => ("text/javascript", include_bytes!("editor.js")),
                            "/layout.js" => ("text/javascript", include_bytes!("layout.js")),
                            "/handles.js" => ("text/javascript", include_bytes!("handles.js")),
                            "/images.js" => ("text/javascript", include_bytes!("images.js")),
                            "/diagnostics.js" => {
                                ("text/javascript", include_bytes!("diagnostics.js"))
                            }
                            "/media.js" => ("text/javascript", include_bytes!("media.js")),
                            "/canvas.js" => ("text/javascript", include_bytes!("canvas.js")),
                            "/library.js" => ("text/javascript", include_bytes!("library.js")),
                            "/components.js" => {
                                ("text/javascript", include_bytes!("components.js"))
                            }
                            "/inspector.js" => ("text/javascript", include_bytes!("inspector.js")),
                            "/ranges.js" => ("text/javascript", include_bytes!("ranges.js")),
                            "/studio.css" => ("text/css", include_bytes!("studio.css")),
                            "/studio.js" => ("text/javascript", include_bytes!("studio.js")),
                            "/source.js" => ("text/javascript", include_bytes!("source.js")),
                            "/pages.js" => ("text/javascript", include_bytes!("pages.js")),
                            "/batch.js" => ("text/javascript", include_bytes!("batch.js")),
                            "/controls.js" => ("text/javascript", include_bytes!("controls.js")),
                            "/designer.js" => ("text/javascript", include_bytes!("designer.js")),
                            "/dictionaries.js" => {
                                ("text/javascript", include_bytes!("dictionaries.js"))
                            }
                            "/lookups.js" => ("text/javascript", include_bytes!("lookups.js")),
                            "/designer.css" => ("text/css", include_bytes!("designer.css")),
                            "/batch.css" => ("text/css", include_bytes!("batch.css")),
                            "/component-versions.js" => {
                                ("text/javascript", include_bytes!("component-versions.js"))
                            }
                            "/application.js" => {
                                ("text/javascript", include_bytes!("application.js"))
                            }
                            "/application-source.js" => {
                                ("text/javascript", include_bytes!("application-source.js"))
                            }
                            "/line-source.js" => {
                                ("text/javascript", include_bytes!("line-source.js"))
                            }
                            "/route-plan.js" => {
                                ("text/javascript", include_bytes!("route-plan.js"))
                            }
                            "/inventory.js" => ("text/javascript", include_bytes!("inventory.js")),
                            "/content.js" => ("text/javascript", include_bytes!("content.js")),
                            "/data.js" => ("text/javascript", include_bytes!("data.js")),
                            "/modules.js" => ("text/javascript", include_bytes!("modules.js")),
                            "/module-model.js" => {
                                ("text/javascript", include_bytes!("module-model.js"))
                            }
                            "/module-templates.js" => {
                                ("text/javascript", include_bytes!("module-templates.js"))
                            }
                            "/transfer.js" => ("text/javascript", include_bytes!("transfer.js")),
                            "/data-ui.js" => ("text/javascript", include_bytes!("data-ui.js")),
                            "/flow.js" => ("text/javascript", include_bytes!("flow.js")),
                            "/data-code.js" => ("text/javascript", include_bytes!("data-code.js")),
                            "/data-v1.js" => ("text/javascript", include_bytes!("data-v1.js")),
                            "/catalog.js" => ("text/javascript", include_bytes!("catalog.js")),
                            "/values.js" => (
                                "text/javascript",
                                include_bytes!("../../../../../src/data/values.js"),
                            ),
                            "/query.js" => (
                                "text/javascript",
                                include_bytes!("../../../../../src/data/query.js"),
                            ),
                            "/response.js" => (
                                "text/javascript",
                                include_bytes!("../../../../../src/data/response.js"),
                            ),
                            "/data-source.js" => {
                                ("text/javascript", include_bytes!("data-source.js"))
                            }
                            "/business.js" => ("text/javascript", include_bytes!("business.js")),
                            "/preview.js" => ("text/javascript", include_bytes!("preview.js")),
                            "/theme.js" => ("text/javascript", include_bytes!("theme.js")),
                            "/contract.js" => ("text/javascript", include_bytes!("contract.js")),
                            "/paging.js" => ("text/javascript", include_bytes!("paging.js")),
                            "/resource.js" => ("text/javascript", include_bytes!("resource.js")),
                            "/example.json" => ("application/json", include_bytes!("example.json")),
                            "/netbaui.css" | "/netbaui-data.min.js" => {
                                let mime = if path.ends_with(".css") {
                                    "text/css"
                                } else {
                                    "text/javascript"
                                };
                                match fs::read(ui.join(&path[1..])) {
                                    Ok(data) => respond(req, 200, mime, &data),
                                    Err(_) => respond(
                                        req,
                                        404,
                                        "text/plain",
                                        b"Missing NetbaUI distribution",
                                    ),
                                }
                                continue;
                            }
                            _ => ("text/plain", b"Not found"),
                        };
                        respond(
                            req,
                            if mime == "text/plain" { 404 } else { 200 },
                            mime,
                            data,
                        );
                    } else if req.method() != &Method::Post
                        || !matches!(
                            path.as_str(),
                            "/state"
                                | "/work/tree"
                                | "/work/read"
                                | "/work/search"
                                | "/work/css"
                                | "/work/scan"
                                | "/work/fragment"
                                | "/work/build"
                                | "/work/preview"
                                | "/work/drafts"
                                | "/work/impact"
                                | "/work/content"
                                | "/work/history"
                                | "/work/rebase"
                                | "/work/retarget"
                                | "/work/uses"
                                | "/work/media"
                                | "/work/wrappers"
                                | "/work/deliver"
                                | "/work/diagnose"
                                | "/work/plan"
                                | "/source"
                                | "/source/scan"
                                | "/source/plan"
                                | "/plan"
                                | "/apply"
                                | "/document"
                                | "/models"
                                | "/reconcile"
                                | "/batch"
                                | "/batch/source"
                                | "/batch/design"
                                | "/batch/validate"
                                | "/batch/plan"
                        )
                    {
                        respond(req, 405, "text/plain", b"Unsupported request");
                    } else if !matches("Origin", &origin)
                        || !matches("X-Netba-Studio", &csrf)
                        || !(file || matches("Content-Type", "application/json"))
                    {
                        respond(req, 403, "text/plain", b"Forbidden");
                    } else {
                        let mut body = Vec::new();
                        let limit = if file || path.starts_with("/batch/") {
                            document::LIMIT
                        } else if path == "/reconcile"
                            || path.starts_with("/source/")
                            || path.starts_with("/work/")
                        {
                            16 * MAX_BODY
                        } else {
                            MAX_BODY
                        };
                        if req.body_length().is_some_and(|n| n > limit)
                            || req
                                .as_reader()
                                .take(limit as u64 + 1)
                                .read_to_end(&mut body)
                                .is_err()
                            || body.len() > limit
                        {
                            respond(req, 413, "text/plain", b"Request too large");
                            continue;
                        }
                        if path != "/state" {
                            match imports.try_send((req, body, !file)) {
                                Ok(()) => {}
                                Err(mpsc::TrySendError::Full((request, _, _))) => respond(
                                    request,
                                    429,
                                    "application/json",
                                    r#"{"error":"文档读取中，请稍后重试"}"#.as_bytes(),
                                ),
                                Err(mpsc::TrySendError::Disconnected((request, _, _))) => respond(
                                    request,
                                    503,
                                    "application/json",
                                    r#"{"error":"请重新启动开发服务"}"#.as_bytes(),
                                ),
                            }
                            continue;
                        }
                        let (code, response) = match dispatch(&tx, None, false) {
                            Ok(value) => (200, value),
                            Err(error) => (409, crate::diagnostic::editor_error(error)),
                        };
                        respond(
                            req,
                            code,
                            "application/json",
                            response.to_string().as_bytes(),
                        );
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(Self {
            server,
            options,
            diagnostic: None,
            routes: vec![],
        })
    }

    // Keep only public page metadata from the last successful publication.
    // Reuse the build's page discovery without reading user source or SSR data.
    pub fn published(&mut self, manifest: &Manifest) {
        self.routes = manifest
            .pages
            .iter()
            .map(|page| {
                json!({
                    "entry":page.entry, "html":page.html, "render":page.render,
                    "scriptFree":page.script_free,"dependencies":page.dependencies
                })
            })
            .collect();
        self.diagnostic = None;
    }

    pub fn handle(&mut self, call: Call, project: &mut Project, preview: &Preview) {
        let result = store::Workspace::open(&self.options).and_then(|workspace| {
            let mut publish = |request| {
                let start = std::time::Instant::now();
                let report = project.build(request).map_err(|e| e.to_string())?;
                preview.published(&project.config(), &report.manifest);
                self.published(&report.manifest);
                crate::report(&report);
                Ok(json!({
                    "ok":true, "ms":start.elapsed().as_millis(),
                    "totals":report.manifest.totals, "rebuilt":report.rebuilt,
                    "warnings":report.warnings
                }))
            };
            if call.build {
                return publish(BuildRequest::Full);
            }
            let Some(review) = call.review else {
                let mut state =
                    workspace.describe(self.diagnostic.as_ref().map(|e| e.message.as_str()));
                state["diagnostic"] = json!(self.diagnostic);
                state["routes"] = json!(self.routes);
                state["src"] = json!(workspace.src);
                return Ok(state);
            };
            // Serialize the final digest checks and publication across dev processes.
            let lock_path = store::target(&workspace.root, ".netbaui/drafts/write.lock")?;
            std::fs::create_dir_all(lock_path.parent().unwrap()).map_err(|e| e.to_string())?;
            let _ = std::fs::File::create_new(store::target(
                &workspace.root,
                ".netbaui/drafts/.gitignore",
            )?)
            .and_then(|mut f| std::io::Write::write_all(&mut f, b"*\n"));
            let lock = std::fs::File::options()
                .create(true)
                .truncate(false)
                .write(true)
                .open(lock_path)
                .map_err(|e| e.to_string())?;
            lock.lock().map_err(|e| e.to_string())?;
            let _draft_guard = review
                .plan
                .draft_stamp
                .as_deref()
                .map(|stamp| recovery::verify(&workspace, stamp))
                .transpose()?;
            if let Some(batch) = &review.batch {
                batch.check(&workspace.root)?;
                if batch.config_only {
                    review.plan.apply(&workspace, || Ok(()))?;
                    return Ok(json!({"ok":true}));
                }
            }
            let changes = &review.plan.changes;
            let request =
                if review.plan.folders.is_empty() && changes.iter().all(|c| c.kind == "patch") {
                    let paths = changes.iter().map(|c| workspace.root.join(&c.file));
                    BuildRequest::Changed(paths.collect())
                } else {
                    BuildRequest::Full
                };
            let mut result = Value::Null;
            review.plan.apply(&workspace, || {
                result = publish(request)?;
                Ok(())
            })?;
            Ok(result)
        });
        let _ = call.reply.send(result);
    }
}

impl Drop for Studio {
    fn drop(&mut self) {
        self.server.unblock();
    }
}

fn header_is(request: &Request, name: &'static str, value: &str) -> bool {
    let mut headers = request.headers().iter().filter(|h| h.field.equiv(name));
    headers.next().is_some_and(|h| h.value.as_str() == value) && headers.next().is_none()
}

fn respond(request: Request, status: u16, mime: &str, body: &[u8]) {
    let client = if request.url() == "/workbench" {
        "connect-src 'self' https: http://127.0.0.1:* http://localhost:*; "
    } else {
        ""
    };
    let mut response = Response::from_data(body).with_status_code(status);
    for (key, value) in [
        ("Content-Type", format!("{mime}; charset=utf-8")),
        ("Cache-Control", "no-store".into()),
        ("Referrer-Policy", "no-referrer".into()),
        ("X-Content-Type-Options", "nosniff".into()),
        ("Cross-Origin-Resource-Policy", "same-origin".into()),
        (
            "Content-Security-Policy",
            format!(
                "{client}default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-src 'self' http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'"
            ),
        ),
    ] {
        response.add_header(Header::from_bytes(key, value).unwrap());
    }
    let _ = request.respond(response);
}
