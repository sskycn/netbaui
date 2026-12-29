mod dev;
mod embed;
mod media;

use netbaui_compiler::{BuildReport, BuildRequest, Project, ProjectOptions, UI_VERSION};
use serde_json::Value;
use std::{
    env, fs,
    io::{self, Write},
    process::ExitCode,
};

const HELP: &str = "NetbaUI Rust HTML compiler
  netbaui-rs dist [--manifest]  (build the UI library, optionally print runtime file hashes)
  netbaui-rs init
  netbaui-rs embed (Cargo build script, writes to OUT_DIR)
  netbaui-rs compile src/index.html -o dist/index.html
  netbaui-rs build | check | analyze | watch | dev
  --ui-root DIR  --config FILE  --src DIR  --pages DIR  --out-dir DIR  --base /path/
  --asset-mode auto|full  --html-mode readable|compact|minimal  --css-mode full|shared|page  --js-mode modules|shared
  --optimize  --no-optimize  --max-compress  --no-max-compress  --precompress  --no-precompress
  --minify  --manual  --strict  --manifest  --host HOST  --port NUMBER  --help  --version
Use --no-minify, --no-manifest, --no-manual or --no-strict to override JSON.";

fn init() -> Result<(), String> {
    const CONFIG: &str = "netbaui.config.json";
    const PAGE: &str = "src/pages/index.html";
    const SETTINGS: &str = r#"{
  "src": "src",
  "pages": "pages",
  "outDir": "dist"
}
"#;
    const INDEX: &str = r#"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Welcome</title></head>
<body><nb-card title="Welcome"><nb-button variant="primary">Start</nb-button></nb-card></body></html>
"#;
    // Check dangling links too. Create each file exclusively even after preflight.
    for name in ["src", CONFIG] {
        match fs::symlink_metadata(name) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => (),
            _ => return Err(format!("NB5001 Refusing to replace {name}")),
        }
    }
    fn write(name: &str, data: &str) -> io::Result<()> {
        let mut file = fs::File::create_new(name)?;
        if let Err(e) = file.write_all(data.as_bytes()) {
            drop(file);
            let _ = fs::remove_file(name);
            return Err(e);
        }
        Ok(())
    }
    let failure = |e| format!("NB5001 Cannot initialize project: {e}");
    fs::create_dir("src").map_err(failure)?;
    if let Err(e) = fs::create_dir("src/pages")
        .and_then(|_| write(PAGE, INDEX))
        .and_then(|_| {
            write(CONFIG, SETTINGS).inspect_err(|_| {
                let _ = fs::remove_file(PAGE);
            })
        })
    {
        let _ = fs::remove_dir("src/pages");
        let _ = fs::remove_dir("src");
        return Err(failure(e));
    }
    Ok(())
}

fn report(result: &BuildReport) {
    for warning in &result.warnings {
        eprintln!("{warning}");
    }
    println!(
        "Verified {} pages, compiled {}",
        result.manifest.pages.len(),
        result.rebuilt.len()
    );
}

fn run() -> Result<(), String> {
    if env::args().nth(1).as_deref() == Some("__bridge") {
        return netbaui_compiler::run_bridge();
    }
    let mut options = ProjectOptions::default();
    let mut args = env::args().skip(1).peekable();
    let mut positional = vec![];
    let mut insert = |name: &str, value: Value| {
        options.overrides.insert(name.into(), value);
    };
    while let Some(arg) = args.next() {
        if arg == "--" {
            positional.extend(args);
            break;
        }
        if !arg.starts_with('-') {
            positional.push(arg);
            continue;
        }
        let (key, inline) = arg
            .split_once('=')
            .map_or((arg.as_str(), None), |(key, v)| (key, Some(v.to_string())));
        let mut value = || {
            inline
                .clone()
                .or_else(|| args.next_if(|v| !v.starts_with('-')))
                .ok_or_else(|| format!("NB5002 Missing value for {key}"))
        };
        match key {
            "-h" | "--help" => {
                println!("{HELP}");
                return Ok(());
            }
            "-v" | "--version" => {
                println!("{UI_VERSION}");
                return Ok(());
            }
            "--config" => options.config = Some(value()?.into()),
            "--ui-root" => options.ui_root = Some(value()?.into()),
            "-o" | "--output" => options.output = Some(value()?.into()),
            "--src" | "--pages" | "--base" | "--host" => insert(&key[2..], value()?.into()),
            "--port" => insert(
                "port",
                value()?
                    .parse::<u16>()
                    .map_err(|_| "NB5002 Invalid port")?
                    .into(),
            ),
            "--out-dir" => insert("outDir", value()?.into()),
            "--asset-mode" => insert("assetMode", value()?.into()),
            "--html-mode" => insert("htmlMode", value()?.into()),
            "--css-mode" => insert("cssMode", value()?.into()),
            "--js-mode" => insert("jsMode", value()?.into()),
            _ => {
                let flag = key.strip_prefix("--").unwrap_or("");
                let name = flag.strip_prefix("no-").unwrap_or(flag);
                if inline.is_some()
                    || !matches!(
                        name,
                        "manifest"
                            | "manual"
                            | "strict"
                            | "minify"
                            | "optimize"
                            | "max-compress"
                            | "precompress"
                    )
                {
                    return Err(format!("NB5002 Unknown option {arg}\n{HELP}"));
                }
                let enabled = name == flag;
                insert(
                    if name == "max-compress" {
                        "maxCompress"
                    } else {
                        name
                    },
                    Value::Bool(enabled),
                );
            }
        }
    }
    let Some(command) = positional.first().map(String::as_str) else {
        println!("{HELP}");
        return Ok(());
    };
    let request = match command {
        "dist"
            if positional.len() == 1
                && options.config.is_none()
                && options.output.is_none()
                && options.overrides.keys().all(|key| key == "manifest") =>
        {
            let manifest = options.overrides.get("manifest") == Some(&Value::Bool(true));
            return netbaui_compiler::build_distribution(manifest).map_err(|e| e.to_string());
        }
        "init" if positional.len() == 1 && options.output.is_none() => return init(),
        "embed" if positional.len() == 1 && options.output.is_none() => return embed::run(options),
        "watch" | "dev" if positional.len() == 1 && options.output.is_none() => {
            let project = Project::open(options).map_err(|e| e.to_string())?;
            return dev::run(project, command == "dev");
        }
        "compile" if positional.len() == 2 => {
            options.input = Some((&positional[1]).into());
            BuildRequest::Full
        }
        "build" if positional.len() == 1 => BuildRequest::Full,
        "check" | "analyze" if positional.len() == 1 => BuildRequest::Check,
        _ => return Err(format!("NB5002 Unsupported command or arguments\n{HELP}")),
    };
    let result = Project::production(options)
        .and_then(|mut project| project.build(request))
        .map_err(|e| e.to_string())?;
    report(&result);
    if command == "analyze" {
        println!("{}", result.manifest.analyze());
    }
    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}
