use netbaui_compiler::{BuildRequest, Project, ProjectOptions, UI_VERSION};
use serde_json::Value;
use std::{env, process::ExitCode};

const HELP: &str = "NetbaUI Rust HTML compiler
  netbaui-rs compile src/index.html -o dist/index.html
  netbaui-rs build | check | analyze
  --ui-root DIR  --config FILE  --src DIR  --pages DIR  --out-dir DIR  --base /path/
  --asset-mode auto|full  --html-mode readable|compact  --css-mode full  --js-mode modules
  --minify  --manual  --strict  --manifest  --help  --version
Use --no-minify, --no-manifest, --no-manual or --no-strict to override JSON.
Use the Node CLI for shared bundles, selected CSS, init, watch or dev.";

fn run() -> Result<(), String> {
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
                        "manifest" | "manual" | "strict" | "minify" | "optimize"
                    )
                {
                    return Err(format!("NB5002 Unknown option {arg}\n{HELP}"));
                }
                insert(name, Value::Bool(name == flag));
            }
        }
    }
    let Some(command) = positional.first().map(String::as_str) else {
        println!("{HELP}");
        return Ok(());
    };
    let request = match command {
        "compile" if positional.len() == 2 => {
            options.input = Some((&positional[1]).into());
            BuildRequest::Full
        }
        "build" if positional.len() == 1 => BuildRequest::Full,
        "check" | "analyze" if positional.len() == 1 => BuildRequest::Check,
        _ => return Err(format!("NB5002 Unsupported command or arguments\n{HELP}")),
    };
    let result = Project::open(options)
        .and_then(|mut project| project.build(request))
        .map_err(|e| e.to_string())?;
    for warning in result.warnings {
        eprintln!("{warning}");
    }
    println!(
        "Verified {} pages, compiled {}",
        result.manifest.pages.len(),
        result.rebuilt.len()
    );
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
