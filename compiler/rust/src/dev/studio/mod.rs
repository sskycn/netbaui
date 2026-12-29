//! Separate loopback editor. Only the dev worker owns the project and writes files.
mod contract;
mod document;
mod generate;
pub(crate) mod openapi;
mod store;
mod sync;

use super::{Message, Preview};
use netbaui_compiler::{BuildRequest, Project, ProjectOptions};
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

pub(super) struct Call {
    path: String,
    body: Vec<u8>,
    reply: Sender<Result<Value>>,
}

pub(super) struct Studio {
    server: Arc<Server>,
    options: ProjectOptions,
    plan: Option<store::Plan>,
    pub diagnostic: Option<String>,
}

fn nonce() -> Result<String> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

impl Studio {
    pub fn start(options: ProjectOptions, project: &Project, tx: Sender<Message>) -> Result<Self> {
        let server = Arc::new(Server::http(("127.0.0.1", 0)).map_err(|e| e.to_string())?);
        let host = server.server_addr().to_string();
        let origin = format!("http://{host}");
        let csrf = nonce()?;
        let index = include_str!("index.html").replace("SESSION_TOKEN", &csrf);
        let ui = project.ui_dist().to_owned();
        let listener = server.clone();
        // Keep slow network reads off the editor listener and the build worker.
        // At most one active import and one pending request per dev session.
        let (imports, jobs) = mpsc::sync_channel::<(Request, Vec<u8>, bool)>(1);
        thread::Builder::new()
            .name("netbaui-import".into())
            .spawn(move || {
                for (request, body, remote) in jobs {
                    let mapped = if request.url() == "/reconcile" {
                        sync::compare(&body)
                    } else {
                        document::editor(body, remote)
                    };
                    let (status, result) = match mapped {
                        Ok(doc) => (200, doc),
                        Err(error) => (422, json!({"error":error})),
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
                    let matches = |name: &'static str, val: &str| {
                        let mut headers = req.headers().iter().filter(|h| h.field.equiv(name));
                        headers.next().is_some_and(|h| h.value.as_str() == val)
                            && headers.next().is_none()
                    };
                    let path = req.url().to_owned();
                    let file =
                        path == "/document" && matches("Content-Type", "application/octet-stream");
                    if !matches("Host", &host) {
                        respond(req, 403, "text/plain", b"Forbidden");
                    } else if req.method() == &Method::Get {
                        let (mime, data): (&str, &[u8]) = match path.as_str() {
                            "/" => ("text/html", index.as_bytes()),
                            "/studio.css" => ("text/css", include_bytes!("studio.css")),
                            "/studio.js" => ("text/javascript", include_bytes!("studio.js")),
                            "/preview.js" => ("text/javascript", include_bytes!("preview.js")),
                            "/theme.js" => ("text/javascript", include_bytes!("theme.js")),
                            "/contract.js" => ("text/javascript", include_bytes!("contract.js")),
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
                            "/state" | "/plan" | "/apply" | "/document" | "/reconcile"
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
                        let limit = if file {
                            document::LIMIT
                        } else if path == "/reconcile" {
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
                        if matches!(path.as_str(), "/document" | "/reconcile") {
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
                        let (reply, rx) = mpsc::channel();
                        if tx
                            .send(Message::Studio(Call { path, body, reply }))
                            .is_err()
                        {
                            break;
                        }
                        let (code, response) = match rx.recv() {
                            Ok(Ok(value)) => (200, value),
                            Ok(Err(error)) => (409, json!({"error":error})),
                            Err(_) => break,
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
            plan: None,
            diagnostic: None,
        })
    }

    pub fn handle(&mut self, call: Call, project: &mut Project, preview: &Preview) {
        let _ = call
            .reply
            .send(self.execute(&call.path, &call.body, project, preview));
    }

    fn execute(
        &mut self,
        path: &str,
        body: &[u8],
        project: &mut Project,
        preview: &Preview,
    ) -> Result<Value> {
        let workspace = store::Workspace::open(&self.options)?;
        match path {
            "/state" => Ok(workspace.describe(self.diagnostic.as_deref())),
            "/plan" => {
                self.plan = None;
                let draft =
                    serde_json::from_slice(body).map_err(|e| format!("配置格式错误 · {e}"))?;
                let plan = workspace.plan(draft, &self.options)?;
                let result = plan.describe();
                self.plan = Some(plan);
                Ok(result)
            }
            _ => {
                let request: Value = serde_json::from_slice(body).map_err(|e| e.to_string())?;
                let plan = self
                    .plan
                    .take()
                    .filter(|p| request["id"].as_str() == Some(&p.id))
                    .ok_or("变更预览已过期，请重新检查")?;
                plan.apply(&workspace, || {
                    let report = project
                        .build(BuildRequest::Full)
                        .map_err(|e| e.to_string())?;
                    preview.published(&project.config(), &report.manifest);
                    crate::report(&report);
                    Ok(())
                })?;
                self.diagnostic = None;
                Ok(json!({"ok":true}))
            }
        }
    }
}

impl Drop for Studio {
    fn drop(&mut self) {
        self.server.unblock();
    }
}

fn respond(request: Request, status: u16, mime: &str, body: &[u8]) {
    let mut response = Response::from_data(body).with_status_code(status);
    for (key,value) in [
        ("Content-Type",format!("{mime}; charset=utf-8")),
        ("Cache-Control","no-store".into()),
        ("Referrer-Policy","no-referrer".into()),
        ("X-Content-Type-Options","nosniff".into()),
        ("Cross-Origin-Resource-Policy","same-origin".into()),
        ("Content-Security-Policy","default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'".into())
    ] {
        response.add_header(Header::from_bytes(key,value).unwrap());
    }
    let _ = request.respond(response);
}
