//! An opt-in local launcher. Each project keeps its own editor, build queue,
//! preview origin, session token and pending reviews.
use super::{Result, Studio, header_is, nonce, respond, store};
use crate::dev::{Message, Preview, worker};
use netbaui_compiler::{Project, ProjectOptions};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::{Arc, mpsc},
    thread,
};

use tiny_http::{Method, Server};

const CONFIG: &str = "netbaui.config.json";

fn valid(name: &str) -> bool {
    name.len() <= 128
        && name.starts_with(char::is_alphanumeric)
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_'))
}

fn project_dir(dir: &Path) -> bool {
    dir.symlink_metadata().is_ok_and(|m| m.is_dir())
        && dir
            .join(CONFIG)
            .symlink_metadata()
            .is_ok_and(|m| m.is_file())
}

struct Session {
    url: String,
    stop: mpsc::Sender<Message>,
    worker: Option<thread::JoinHandle<()>>,
}

impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.stop.send(Message::Stop);
        if let Some(handle) = self.worker.take() {
            let _ = handle.join();
        }
    }
}

fn launch(
    mut options: ProjectOptions,
    tx: mpsc::Sender<Message>,
    rx: mpsc::Receiver<Message>,
    ready: mpsc::Sender<Result<String>>,
    manager: String,
) -> Result<()> {
    let project = Project::open(options.clone()).map_err(|e| e.to_string())?;
    let mut config = project.config();
    let root = &options.cwd;
    if !config.src.starts_with(root)
        || !config.out_dir.starts_with(root)
        || config.src == root
        || config.out_dir == root
    {
        return Err("源码和输出目录必须位于项目内".into());
    }
    // Pin the approved roots across configuration reloads. Bind port zero on
    // the real listener so concurrent projects never race for a free port.
    config.host = "127.0.0.1";
    config.port = 0;
    let preview = Preview::start(&config, true)?;
    for (name, value) in [
        ("src", json!(config.src)),
        ("outDir", json!(config.out_dir)),
        ("host", json!(config.host)),
        ("port", json!(preview.port())),
    ] {
        options.overrides.insert(name.into(), value);
    }
    drop(project);
    let project = Project::open(options.clone()).map_err(|e| e.to_string())?;
    store::Workspace::from_project(&project)?;
    let editor = Studio::start(options, &project, tx.clone(), Some(manager))?;
    worker(project, Some(preview), Some(editor), tx, rx, Some(ready))
}

impl Session {
    fn start(dir: PathBuf, ui_root: Option<PathBuf>, manager: String) -> Result<Self> {
        let options = ProjectOptions {
            cwd: dir,
            ui_root,
            config: Some(CONFIG.into()),
            ..Default::default()
        };
        let (tx, rx) = mpsc::channel();
        let (ready, started) = mpsc::channel();
        let stop = tx.clone();
        let worker = thread::Builder::new()
            .name("netbaui-project".into())
            .spawn(move || {
                if let Err(error) = launch(options, tx, rx, ready.clone(), manager) {
                    eprintln!("NetbaUI Studio: {error}");
                    let _ = ready.send(Err(error));
                }
            })
            .map_err(|e| e.to_string())?;
        let url = started.recv().map_err(|_| "项目启动失败")??;
        Ok(Self {
            url,
            stop,
            worker: Some(worker),
        })
    }
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase", deny_unknown_fields)]
enum Action {
    List,
    Create { name: String, template: String },
    Open { name: String },
    Stop { name: String },
}

struct Manager {
    url: String,
    root: PathBuf,
    ui_root: Option<PathBuf>,
    sessions: BTreeMap<String, Session>,
}

impl Manager {
    fn handle(&mut self, body: &[u8]) -> Result<Value> {
        let action: Action = serde_json::from_slice(body).map_err(|_| "无效的项目操作")?;
        if let Action::Create { name, .. } | Action::Open { name } | Action::Stop { name } = &action
            && !valid(name)
        {
            return Err("名称请以字母或数字开头，只使用字母、数字、下划线和短横线".into());
        }
        self.sessions
            .retain(|_, s| s.worker.as_ref().is_some_and(|h| !h.is_finished()));
        match action {
            Action::Create { name, template } => {
                let dir = self.root.join(name);
                fs::create_dir(&dir).map_err(|_| "目录已存在或无法创建")?;
                if let Err(error) = crate::init::run(&dir, &template) {
                    let _ = fs::remove_dir(dir);
                    return Err(error);
                }
            }
            Action::Open { name } if !self.sessions.contains_key(&name) => {
                let dir = self.root.join(&name);
                if !project_dir(&dir) || fs::canonicalize(&dir).ok().as_ref() != Some(&dir) {
                    return Err("请选择工作目录中的项目，不能使用链接或别名".into());
                }
                if self.sessions.len() >= 4 {
                    return Err("请先停止一个项目，最多同时运行四个项目".into());
                }
                let session = Session::start(dir, self.ui_root.clone(), self.url.clone())?;
                self.sessions.insert(name, session);
            }
            Action::Stop { name } => {
                self.sessions.remove(&name);
            }
            _ => (),
        }
        let mut projects = BTreeMap::new();
        for entry in fs::read_dir(&self.root).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            if let Ok(name) = entry.file_name().into_string()
                && valid(&name)
                && project_dir(&entry.path())
            {
                projects.insert(name, None);
            }
        }
        for (name, session) in &self.sessions {
            projects.insert(name.clone(), Some(&session.url));
        }
        Ok(json!({"projects":projects}))
    }
}

pub(crate) fn run(root: &Path, ui_root: Option<PathBuf>) -> Result<()> {
    let mut manager = Manager {
        url: String::new(),
        root: root
            .canonicalize()
            .ok()
            .filter(|p| p.is_dir())
            .ok_or("NB5002 Expected an existing workspace directory")?,
        ui_root: ui_root
            .map(fs::canonicalize)
            .transpose()
            .map_err(|e| e.to_string())?,
        sessions: BTreeMap::new(),
    };
    let server = Arc::new(Server::http(("127.0.0.1", 0)).map_err(|e| e.to_string())?);
    let host = server.server_addr().to_string();
    let origin = format!("http://{host}");
    manager.url = format!("{origin}/");
    let token = nonce()?;
    let index = include_str!("projects.html").replace("SESSION_TOKEN", &token);
    let stop = server.clone();
    ctrlc::set_handler(move || stop.unblock()).map_err(|e| e.to_string())?;
    println!("NetbaUI Projects: {origin}/");
    for mut req in server.incoming_requests() {
        if !header_is(&req, "Host", &host) {
            respond(req, 403, "text/plain", b"Forbidden");
        } else if req.method() == &Method::Get {
            match req.url() {
                "/" => respond(req, 200, "text/html", index.as_bytes()),
                "/projects.js" => {
                    respond(req, 200, "text/javascript", include_bytes!("projects.js"))
                }
                _ => respond(req, 404, "text/plain", b"Not found"),
            }
        } else if req.method() != &Method::Post
            || req.url() != "/projects"
            || !header_is(&req, "Origin", &origin)
            || !header_is(&req, "X-Netba-Studio", &token)
            || !header_is(&req, "Content-Type", "application/json")
        {
            respond(req, 403, "text/plain", b"Forbidden");
        } else {
            let mut body = Vec::new();
            if req.as_reader().take(4097).read_to_end(&mut body).is_err() || body.len() > 4096 {
                respond(req, 413, "text/plain", b"Request too large");
                continue;
            }
            let (status, data) = match manager.handle(&body) {
                Ok(value) => (200, value),
                Err(error) => (409, crate::diagnostic::editor_error(error)),
            };
            respond(req, status, "application/json", data.to_string().as_bytes());
        }
    }
    Ok(())
}
