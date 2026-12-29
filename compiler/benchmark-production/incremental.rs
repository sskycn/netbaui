// Compile the same driver against each release library. This avoids timing watcher
// debounce, process startup or differences between the two JavaScript bridges.
use netbaui_compiler::{BuildRequest, Project, ProjectOptions};
use std::{env, fs, path::Path, time::Instant};

fn main() {
    let mut args = env::args().skip(1);
    let mut app = Project::open(ProjectOptions {
        ui_root: Some(args.next().unwrap().into()),
        ..Default::default()
    })
    .unwrap();
    let entry = args.next().unwrap();
    let from = args.next().unwrap();
    let to = args.next().unwrap();
    let runs: usize = args.next().unwrap().parse().unwrap();
    let path = Path::new("src").join(&entry);
    let original = fs::read_to_string(&path).unwrap();
    let change = original.replacen(&from, &to, 1);
    assert_ne!(original, change);
    app.build(BuildRequest::Full).unwrap();
    let manifest = Path::new("site/netbaui-manifest.json");
    let first = fs::read(manifest).unwrap();
    for i in 0..runs {
        fs::write(&path, if i % 2 == 0 { &change } else { &original }).unwrap();
        let start = Instant::now();
        let report = app
            .build(BuildRequest::Changed(vec![entry.clone().into()]))
            .unwrap();
        let elapsed = start.elapsed().as_secs_f64() * 1000.;
        assert_eq!(report.rebuilt, [entry.as_str()]);
        assert_eq!(fs::read(manifest).unwrap() == first, i % 2 != 0);
        println!("{elapsed:.3}");
    }
    fs::write(path, original).unwrap();
}
