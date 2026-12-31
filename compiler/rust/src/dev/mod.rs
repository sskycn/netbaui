use netbaui_compiler::{
    Project,
    dev_support::{self, Event, Message, Preview},
};
use std::sync::mpsc;

pub fn run(project: Project, serve: bool, reload: bool) -> Result<(), String> {
    let (tx, rx) = mpsc::channel::<Message<()>>();
    let stop = tx.clone();
    ctrlc::set_handler(move || {
        let _ = stop.send(Message::Stop);
    })
    .map_err(|e| e.to_string())?;
    let preview = serve
        .then(|| Preview::start(&project.config(), reload))
        .transpose()?;
    dev_support::run(project, preview.as_ref(), tx, rx, |event, _| {
        if let Event::Built(Ok(report)) = event {
            crate::report(report);
        }
        Ok(())
    })
}
