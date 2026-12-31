use std::{
    fs,
    io::{self, Write},
    path::Path,
};

const CONFIG: &str = "netbaui.config.json";
const SETTINGS: &str = r#"{
  "src": "src",
  "pages": "pages",
  "outDir": "dist"
}
"#;
/// Exact initial contents of an untouched minimal page.
pub const INDEX: &str = r#"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Welcome</title></head>
<body><nb-card title="Welcome"><nb-button variant="primary">Start</nb-button></nb-card></body></html>
"#;
const MINIMAL: &[(&str, &str)] = &[("src/pages/index.html", INDEX)];

// Ship the tested examples in both CLIs, without scanning a developer's checkout
// for extra files or requiring a templates directory beside the executable.
macro_rules! template_files {
    ($dir:literal, $($name:literal),+ $(,)?) => {
        &[$(($name, include_str!(concat!("../../../", $dir, "/", $name)))),+]
    };
}

const WORKSHOP: &[(&str, &str)] = template_files![
    "docs/workflow-example",
    "netbaui.config.json",
    "src/data/sessions.json",
    "src/layouts/site.nbhtml",
    "src/pages/index.nbhtml",
    "src/pages/counter.nbhtml",
    "src/pages/errors/404.html",
    "src/scripts/counter.ts",
];

const SHELL: &[(&str, &str)] = template_files![
    "examples/applications/shell",
    "APP-SHELL.md",
    "src/assets/shell.css",
    "src/layouts/menu.html",
    "src/layouts/shell.html",
    "src/pages/index.html",
    "src/scripts/shell.js",
];

const ADMIN: &[(&str, &str)] = template_files![
    "examples/applications/console",
    "APP-SHELL.md",
    "src/assets/console.css",
    "src/layouts/admin.html",
    "src/layouts/device-form.html",
    "src/layouts/icons.html",
    "src/layouts/menu.html",
    "src/pages/alerts.html",
    "src/pages/create.html",
    "src/pages/device.html",
    "src/pages/devices.html",
    "src/pages/edit.html",
    "src/pages/index.html",
    "src/pages/members.html",
    "src/pages/profile.html",
    "src/pages/settings.html",
    "src/scripts/alerts.js",
    "src/scripts/app.js",
    "src/scripts/device-form.js",
    "src/scripts/device.js",
    "src/scripts/devices.js",
    "src/scripts/editor.js",
    "src/scripts/home.js",
    "src/scripts/members.js",
    "src/scripts/profile.js",
    "src/scripts/query.js",
    "src/scripts/records.js",
    "src/scripts/settings.js",
    "src/scripts/shell.js",
    "src/scripts/store.js",
];

fn missing(path: &Path) -> bool {
    fs::symlink_metadata(path).is_err_and(|e| e.kind() == io::ErrorKind::NotFound)
}

pub fn run(root: &Path, template: &str) -> Result<(), String> {
    let (sources, app_shell) = match template {
        "minimal" => (MINIMAL, None),
        "workshop" => (WORKSHOP, None),
        "shell" => (SHELL, Some("blank")),
        "admin" => (ADMIN, Some("admin")),
        _ => {
            return Err(format!(
                "NB5002 Unknown template {template:?}. Choose minimal, shell, admin or workshop."
            ));
        }
    };
    let mut files = sources.to_vec();
    if template != "minimal" && missing(&root.join(".gitignore")) {
        files.push((
            ".gitignore",
            "/dist/\n/.dist.netbaui-state.json\n/.netbaui/upgrades/\n/node_modules/\n",
        ));
    }
    if !files.iter().any(|(name, _)| *name == CONFIG) {
        files.push((CONFIG, SETTINGS));
    }

    // Reject occupied paths, including dangling symlinks, before creating anything.
    let new_root = missing(root);
    if !new_root && !fs::symlink_metadata(root).is_ok_and(|m| m.is_dir()) {
        return Err(format!(
            "NB5001 Expected a project directory: {}",
            root.display()
        ));
    }
    for name in std::iter::once("src").chain(
        files
            .iter()
            .map(|(name, _)| *name)
            .filter(|s| !s.contains('/')),
    ) {
        if !missing(&root.join(name)) {
            return Err(format!("NB5001 Refusing to replace {name}"));
        }
    }

    let mut dirs = Vec::new();
    let mut written = Vec::new();
    let result = (|| -> io::Result<()> {
        let mut mkdir = |path| {
            fs::create_dir(&path)?;
            dirs.push(path);
            Ok::<_, io::Error>(())
        };
        if new_root {
            mkdir(root.to_owned())?;
        }
        let mut folders = std::collections::BTreeSet::new();
        for (name, _) in &files {
            folders.extend(
                Path::new(name)
                    .ancestors()
                    .skip(1)
                    .filter(|p| !p.as_os_str().is_empty()),
            );
        }
        for folder in folders {
            mkdir(root.join(folder))?;
        }
        for (name, contents) in files {
            let path = root.join(name);
            let mut file = fs::File::create_new(&path)?;
            written.push(path);
            file.write_all(contents.as_bytes())?;
        }
        Ok(())
    })();
    if let Err(error) = result {
        // Remove only files we created, and only directories still empty.
        for file in written {
            let _ = fs::remove_file(file);
        }
        for dir in dirs.into_iter().rev() {
            let _ = fs::remove_dir(dir);
        }
        return Err(format!(
            "NB5001 Cannot initialize project in {}: {error}",
            root.display()
        ));
    }
    if let Some(kind) = app_shell {
        println!("Created the {kind} App Shell. See APP-SHELL.md for setup and page examples.");
    }
    Ok(())
}
