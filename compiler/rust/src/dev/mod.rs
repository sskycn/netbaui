mod studio;
pub(crate) use studio::{openapi, projects, publish, upgrade};

use netbaui_compiler::{
    Project,
    dev_support::{self, Event, Preview},
};
use std::sync::mpsc::{self, Sender};
type Message = dev_support::Message<studio::Call>;

pub fn run(
    project: Project,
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
    let studio = editor
        .map(|options| studio::Studio::start(options, &project, tx.clone(), None))
        .transpose()?;
    worker(project, preview, studio, tx, rx, None)
}

fn worker(
    project: Project,
    preview: Option<Preview>,
    mut studio: Option<studio::Studio>,
    tx: Sender<Message>,
    rx: mpsc::Receiver<Message>,
    ready: Option<Sender<Result<String, String>>>,
) -> Result<(), String> {
    dev_support::run(project, preview.as_ref(), tx, rx, |event, project| {
        match event {
            Event::Ready => {
                if let (Some(ready), Some(editor)) = (&ready, &studio) {
                    ready
                        .send(Ok(editor.url()))
                        .map_err(|_| "Project manager closed")?;
                }
            }
            Event::Built(result) => {
                if let Ok(report) = result {
                    crate::report(report);
                }
                if let Some(editor) = &mut studio {
                    match result {
                        Ok(report) => editor.published(&report.manifest),
                        Err(e) => editor.diagnostic = Some(e.clone()),
                    }
                }
            }
            Event::Request(call) => {
                if let (Some(editor), Some(preview)) = (&mut studio, &preview) {
                    editor.handle(call, project, preview);
                }
            }
        }
        Ok(())
    })
}
