mod preview;
mod studio;
pub(crate) use studio::openapi;

use netbaui_compiler::{BuildRequest, Project};
use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use preview::Preview;
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::mpsc::{self, RecvTimeoutError, Sender},
    time::{Duration, Instant},
};

const DEBOUNCE: Duration = Duration::from_millis(90);
const CONFIG_POLL: Duration = Duration::from_millis(100);

enum Message {
    Source(notify::Result<Event>),
    Studio(studio::Call),
    Stop,
}

fn observe(root: &Path, tx: &Sender<Message>) -> Result<RecommendedWatcher, String> {
    let sender = tx.clone();
    let mut watcher = RecommendedWatcher::new(
        move |event: notify::Result<Event>| {
            // Compiling opens every dependency. Do not enqueue our own reads.
            if let Ok(e) = &event
                && e.kind.is_access()
                && !e.need_rescan()
            {
                return;
            }
            let _ = sender.send(Message::Source(event));
        },
        Config::default().with_follow_symlinks(false),
    )
    .map_err(|e| e.to_string())?;
    watcher
        .watch(root, RecursiveMode::Recursive)
        .map_err(|e| format!("Cannot watch {}: {e}", root.display()))?;
    Ok(watcher)
}

// Watch descriptors may refer to a retired directory after a tree replacement.
#[cfg(unix)]
fn identity(path: &Path) -> Option<(u64, u64)> {
    use std::os::unix::fs::MetadataExt;
    let meta = fs::symlink_metadata(path).ok()?;
    meta.is_dir().then(|| (meta.dev(), meta.ino()))
}

#[cfg(not(unix))]
fn identity(path: &Path) -> Option<std::time::SystemTime> {
    fs::symlink_metadata(path).ok()?.created().ok()
}

#[derive(Default)]
struct Pending {
    paths: HashSet<PathBuf>,
    full: bool,
    deadline: Option<Instant>,
}

impl Pending {
    fn schedule(&mut self, full: bool) {
        self.full |= full;
        self.deadline = Some(Instant::now() + DEBOUNCE);
    }

    fn record(&mut self, root: &Path, event: Event) {
        if event.need_rescan() || event.paths.is_empty() || event.kind.is_other() {
            self.schedule(true);
        } else {
            for path in event.paths {
                // Ignore queued notifications from a previous source tree.
                if let Ok(name) = path.strip_prefix(root) {
                    self.paths.insert(name.to_owned());
                    self.schedule(name.as_os_str().is_empty());
                }
            }
        }
    }

    fn take(&mut self) -> BuildRequest {
        let batch = std::mem::take(self);
        if batch.full {
            BuildRequest::Full
        } else {
            BuildRequest::Changed(batch.paths.into_iter().collect())
        }
    }
}

pub fn run(
    mut project: Project,
    serve: bool,
    reload: bool,
    editor: Option<netbaui_compiler::ProjectOptions>,
) -> Result<(), String> {
    let (tx, rx) = mpsc::channel();
    let stop = tx.clone();
    ctrlc::set_handler(move || {
        let _ = stop.send(Message::Stop);
    })
    .map_err(|e| e.to_string())?;
    let config = project.config();
    let preview = serve.then(|| Preview::start(&config, reload)).transpose()?;
    let mut studio = editor
        .map(|options| studio::Studio::start(options, &project, tx.clone()))
        .transpose()?;
    let file = config.file.to_owned();
    let mut settings = fs::read(&file).ok();
    let mut root = config.src.to_owned();
    let mut id = identity(&root);
    let mut watcher = Some(observe(&root, &tx)?);
    let mut pending = Pending {
        full: true,
        deadline: Some(Instant::now()),
        ..Default::default()
    };
    let mut poll = Instant::now() + CONFIG_POLL;
    loop {
        let now = Instant::now();
        if now >= poll {
            poll = now + CONFIG_POLL;
            // Read only the config, including transitions to or from implicit defaults.
            let current = fs::read(&file).ok();
            if current != settings {
                settings = current;
                pending.schedule(true);
            }
            let current = identity(&root);
            if current != id {
                watcher = current.map(|_| observe(&root, &tx)).transpose()?;
                id = current;
                pending.schedule(true);
            }
        }
        if pending.deadline.is_some_and(|deadline| now >= deadline) {
            // Only this thread builds. Native events continue to queue during publication.
            let result = project.build(pending.take());
            if let Some(studio) = &mut studio {
                match &result {
                    Ok(report) => studio.published(&report.manifest),
                    Err(e) => studio.diagnostic = Some(e.to_string()),
                }
            }
            let config = project.config();
            if root != config.src {
                root = config.src.to_owned();
                id = identity(&root);
                watcher = Some(observe(&root, &tx)?);
                // Cover edits between loading the new root and installing its observer.
                pending.schedule(true);
            }
            match result {
                Ok(report) => {
                    if let Some(server) = &preview {
                        server.published(&config, &report.manifest);
                    }
                    super::report(&report);
                }
                Err(e) => eprintln!("{e}"),
            }
        }
        let wake = pending.deadline.map_or(poll, |deadline| deadline.min(poll));
        match rx.recv_timeout(wake.saturating_duration_since(Instant::now())) {
            Ok(Message::Stop) | Err(RecvTimeoutError::Disconnected) => break,
            Err(RecvTimeoutError::Timeout) => (),
            Ok(Message::Source(Ok(event))) => pending.record(&root, event),
            Ok(Message::Source(Err(error))) => {
                eprintln!("Source watcher: {error}");
                pending.schedule(true);
            }
            Ok(Message::Studio(call)) => {
                if let (Some(studio), Some(preview)) = (&mut studio, &preview) {
                    studio.handle(call, &mut project, preview);
                }
            }
        }
    }
    drop(watcher);
    Ok(())
}
