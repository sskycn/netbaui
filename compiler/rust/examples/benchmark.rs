//! Release-mode project benchmark. Run after building the UI distribution.
use netbaui_compiler::{BuildRequest, Project, ProjectOptions};
use std::{fs, path::Path, time::Instant};

const RUNS: usize = 5;

fn copy_tree(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy_tree(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), target).unwrap();
        }
    }
}

// Same 1,000 pages and three component instances per page as compiler/benchmark.mjs.
fn synthetic(src: &Path) {
    for dir in ["layouts", "pages", "components"] {
        fs::create_dir_all(src.join(dir)).unwrap();
    }
    fs::write(src.join("layouts/base.html"), r#"<!doctype html><html><head><title>Page {{nb:id}}</title></head><body><nb-include src="header.html"></nb-include><main><nb-slot></nb-slot></main></body></html>"#).unwrap();
    fs::write(
        src.join("layouts/header.html"),
        r#"<header><nb-include src="brand.html"></nb-include></header>"#,
    )
    .unwrap();
    fs::write(src.join("layouts/brand.html"), "<nb-tag>Farm</nb-tag>").unwrap();
    fs::write(src.join("components/field.html"), r#"<nb-card title="{{nb:label}}"><nb-input label="{{nb:label}}"></nb-input><nb-slot></nb-slot></nb-card>"#).unwrap();
    let fields = r#"<nb-use src="../components/field.html" label="Plot">Tea</nb-use>"#.repeat(3);
    for id in 0..1000 {
        fs::write(
            src.join(format!("pages/{id}.html")),
            format!(r#"<nb-layout src="../layouts/base.html" id="{id}">{fields}</nb-layout>"#),
        )
        .unwrap();
    }
}

fn measure(shared: bool) {
    let temp = tempfile::tempdir().unwrap();
    let src = temp.path().join("src");
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap();
    let mut options = ProjectOptions {
        cwd: temp.path().into(),
        ui_root: Some(root.clone()),
        ..Default::default()
    };
    options.overrides.insert("minify".into(), true.into());
    let (name, pages, edits) = if shared {
        copy_tree(&root.join("compiler/examples/src"), &src);
        options.overrides.insert("optimize".into(), true.into());
        options.overrides.insert("jsMode".into(), "shared".into());
        (
            "examples/shared",
            11,
            vec![
                ("pages/agri/farms.html", "登记农场", "更新农场", 1),
                ("layouts/agri.html", "青禾农场", "青禾示范农场", 5),
                ("scripts/farms.js", "查找", "搜索", 1),
            ],
        )
    } else {
        synthetic(&src);
        (
            "1000 pages",
            1000,
            vec![
                ("pages/0.html", r#"id="0""#, r#"id="X""#, 1),
                ("layouts/base.html", "Page", "Site", 1000),
            ],
        )
    };
    let original: Vec<_> = edits
        .iter()
        .map(|(file, ..)| fs::read_to_string(src.join(file)).unwrap())
        .collect();
    let mut samples = vec![vec![]; edits.len() + 2];
    for run in 0..RUNS {
        for ((file, ..), text) in edits.iter().zip(&original) {
            fs::write(src.join(file), text).unwrap();
        }
        let site = format!("site{run}");
        let out = temp.path().join(&site);
        options.overrides.insert("outDir".into(), site.into());
        let start = Instant::now();
        let mut app = Project::open(options.clone()).unwrap();
        let initial = app.build(BuildRequest::Full).unwrap();
        samples[0].push(start.elapsed());
        assert_eq!(initial.rebuilt.len(), pages);
        for (i, ((file, before, after, expected), text)) in edits.iter().zip(&original).enumerate()
        {
            assert!(text.contains(before));
            fs::write(src.join(file), text.replace(before, after)).unwrap();
            let start = Instant::now();
            let report = app.build(BuildRequest::Changed(vec![file.into()])).unwrap();
            samples[i + 1].push(start.elapsed());
            assert_eq!(report.rebuilt.len(), *expected);
        }
        let start = Instant::now();
        let actual = app.build(BuildRequest::Changed(vec![])).unwrap();
        samples.last_mut().unwrap().push(start.elapsed());
        assert!(actual.rebuilt.is_empty());
        if run == RUNS - 1 {
            let clean = temp.path().join("verify");
            options.overrides.insert("outDir".into(), "verify".into());
            let expected = Project::open(options.clone())
                .unwrap()
                .build(BuildRequest::Full)
                .unwrap();
            assert_eq!(
                serde_json::to_vec(&actual.manifest).unwrap(),
                serde_json::to_vec(&expected.manifest).unwrap()
            );
            for file in &actual.manifest.files {
                assert_eq!(
                    fs::read(out.join(&file.path)).unwrap(),
                    fs::read(clean.join(&file.path)).unwrap(),
                    "{}",
                    file.path
                );
            }
            println!("{name} {:?}", actual.manifest.totals);
        }
    }
    let labels = std::iter::once("full")
        .chain(edits.iter().map(|e| e.0))
        .chain(["unchanged"]);
    for (label, mut times) in labels.zip(samples) {
        times.sort_unstable();
        println!("  {label} {:.2} ms", times[RUNS / 2].as_secs_f64() * 1000.0);
    }
}

fn main() {
    println!("Median of {RUNS} builds, excluding process startup");
    measure(false);
    measure(true);
    static_models(false);
    static_models(true);
}

// Compare a single consumer with 200 consumers of the same model.
// Both paths must preserve the exact clean build and zero JS.
fn static_models(shared: bool) {
    let temp = tempfile::tempdir().unwrap();
    let src = temp.path().join("src");
    fs::create_dir_all(src.join("pages")).unwrap();
    for i in 0..200 {
        let model = if shared { 0 } else { i };
        fs::write(
            src.join(format!("pages/{i}.nbhtml")),
            format!(
                r#"---
render: ssg
model: ../{model}.json
---
<!doctype html><html lang="en"><head><title>Inventory</title></head>
<body><main><h1>@Model.title</h1><ul>
@foreach (var item in Model.items) {{
<li>@item</li>
}}
</ul></main></body></html>"#
            ),
        )
        .unwrap();
        if shared && i != 0 {
            continue;
        }
        fs::write(
            src.join(format!("{i}.json")),
            r#"{"title":"A","items":[1,2,3,4,5]}"#,
        )
        .unwrap();
    }
    let options = ProjectOptions {
        cwd: temp.path().into(),
        ui_root: Some(Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")),
        ..Default::default()
    };
    let mut project = Project::open(options.clone()).unwrap();
    let initial = project.build(BuildRequest::Full).unwrap();
    assert_eq!(initial.manifest.totals.js, 0);
    let mut samples = vec![];
    for i in 0..RUNS {
        let model = if shared {
            "0.json".into()
        } else {
            format!("{i}.json")
        };
        fs::write(src.join(&model), format!(r#"{{"title":"{i}","items":[]}}"#)).unwrap();
        let start = Instant::now();
        let report = project
            .build(BuildRequest::Changed(vec![model.into()]))
            .unwrap();
        samples.push(start.elapsed());
        if shared {
            assert_eq!(report.rebuilt.len(), 200);
        } else {
            assert_eq!(report.rebuilt, [format!("pages/{i}.nbhtml")]);
        }
    }
    let actual = project.build(BuildRequest::Changed(vec![])).unwrap();
    let clean = Project::open(options)
        .unwrap()
        .build_once(BuildRequest::Check)
        .unwrap();
    assert_eq!(
        serde_json::to_vec(&actual.manifest).unwrap(),
        serde_json::to_vec(&clean.manifest).unwrap()
    );
    samples.sort_unstable();
    println!(
        "200 SSG pages, {} model edit {:.2} ms",
        if shared { "shared" } else { "one" },
        samples[RUNS / 2].as_secs_f64() * 1000.0
    );
}
