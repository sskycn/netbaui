#![cfg(feature = "project")]

use netbaui_compiler::{
    BuildRequest, Project, ProjectOptions, UI_VERSION,
    dev_support::{self, Event, Message},
    init, runtime_assets,
};
use std::{fs, sync::mpsc};

#[test]
fn standalone_consumer_builds_and_serializes_requests() {
    let dir = tempfile::tempdir().unwrap();
    let ui = dir.path().join("ui");
    let cwd = dir.path().join("demo");
    let assets = runtime_assets().unwrap();
    for name in [
        "dist/netbaui.css",
        "dist/netbaui-data.min.js",
        "dist/data/values.js",
        "dist/data/query.js",
        "dist/data/response.js",
    ] {
        assert!(assets.contains_key(name));
    }
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&assets["package.json"]).unwrap()["version"],
        UI_VERSION
    );
    for (file, data) in assets {
        let dest = ui.join(file);
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        fs::write(dest, data).unwrap();
    }
    init::run(&cwd, "minimal").unwrap();
    let options = ProjectOptions {
        cwd,
        ui_root: Some(ui),
        ..Default::default()
    };
    let project = Project::open(options.clone()).unwrap();
    let (raw, dirs) = project.editor_settings();
    assert_eq!(
        raw,
        fs::read_to_string(&options.read_settings().unwrap().0).unwrap()
    );
    assert_eq!(dirs[0], "pages");
    let css = ".中{background:url('./one.png')}";
    assert_eq!(
        Project::editor_links("site.css", css).unwrap(),
        [(css.find("./one").unwrap(), "./one.png".to_owned())]
    );
    let (tx, rx) = mpsc::channel();
    let mut events = vec![];
    dev_support::run(project, None, tx.clone(), rx, |event, project| {
        match event {
            Event::Ready => events.push("ready"),
            Event::Built(result) => {
                assert_eq!(result.unwrap().manifest.pages.len(), 1);
                events.push("built");
                tx.send(Message::Request("read")).unwrap();
            }
            Event::Request(cmd) => {
                events.push(cmd);
                assert!(
                    project
                        .build(BuildRequest::Changed(vec![]))
                        .unwrap()
                        .rebuilt
                        .is_empty()
                );
                tx.send(Message::Stop).unwrap();
            }
        }
        Ok(())
    })
    .unwrap();
    assert_eq!(events, ["ready", "built", "read"]);
}
