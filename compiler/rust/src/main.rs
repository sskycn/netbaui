mod dev;
mod embed;
mod init;
mod media;

use netbaui_compiler::{BuildReport, BuildRequest, Project, ProjectOptions, UI_VERSION};
use serde_json::Value;
use std::{env, path::Path, process::ExitCode};

const HELP: &str = "NetbaUI Rust HTML compiler
  netbaui-rs dist [--manifest]  (build the UI library, optionally print runtime file hashes)
  netbaui-rs init [directory] [--template minimal|shell|admin]
    minimal (default) creates a single page. shell creates a blank App Shell.
    admin creates the nine-page App Shell with sample data.
  netbaui-rs openapi [SOURCE... | --batch FILE] [--menu] [--list | --write | --check] [--json]
  Run netbaui-rs openapi --help for page generation and incremental sync.
  netbaui-rs embed (Cargo build script, writes to OUT_DIR)
  netbaui-rs compile src/index.html -o dist/index.html
  netbaui-rs build | check | analyze | watch | dev
  dev starts a local Studio for themes and OpenAPI pages. Use --no-studio for preview only.
  --ui-root DIR  --config FILE  --src DIR  --pages DIR  --out-dir DIR  --base /path/
  --asset-mode auto|full  --html-mode readable|compact|minimal  --css-mode full|shared|page  --js-mode modules|shared
  --optimize  --no-optimize  --max-compress  --no-max-compress  --precompress  --no-precompress
  --minify  --manual  --strict  --manifest  --host HOST  --port NUMBER  --help  --version
Use --no-minify, --no-manifest, --no-manual or --no-strict to override JSON.";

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

fn run() -> Result<ExitCode, String> {
    let mut args = env::args().skip(1).peekable();
    // Bump the protocol independently when the JSON request or response shape changes.
    let api = format!("1@{UI_VERSION}");
    match args.peek().map(String::as_str) {
        Some("__node_api") => {
            println!("{api}");
            return Ok(ExitCode::SUCCESS);
        }
        Some("__bridge") => {
            if args.nth(1).as_ref() != Some(&api) {
                return Err(format!("NB5003 Expected NetbaUI Node API {api}"));
            }
            return netbaui_compiler::run_bridge().map(|()| ExitCode::SUCCESS);
        }
        _ => {}
    }
    let mut options = ProjectOptions::default();
    let mut positional = vec![];
    let mut template = None;
    let mut no_studio = false;
    let mut insert = |name: &str, value: Value| {
        options.overrides.insert(name.into(), value);
    };
    while let Some(arg) = args.next() {
        if arg == "--" {
            positional.extend(args);
            break;
        }
        if arg == "openapi" && positional.is_empty() {
            if no_studio || template.is_some() {
                return Err("NB5002 Invalid openapi options".into());
            }
            return Ok(dev::openapi::run(args.collect(), options));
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
                return Ok(ExitCode::SUCCESS);
            }
            "-v" | "--version" => {
                println!("{UI_VERSION}");
                return Ok(ExitCode::SUCCESS);
            }
            "--no-studio" if inline.is_none() && !no_studio => no_studio = true,
            "--template" => {
                if template.is_some() {
                    return Err("NB5002 Duplicate --template".into());
                }
                template = Some(value()?);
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
    if no_studio && positional.first().map(String::as_str) != Some("dev") {
        return Err("NB5002 --no-studio is only valid with dev".into());
    }
    if template.is_some() && positional.first().map(String::as_str) != Some("init") {
        return Err("NB5002 --template is only valid with init".into());
    }
    let Some(command) = positional.first().map(String::as_str) else {
        println!("{HELP}");
        return Ok(ExitCode::SUCCESS);
    };
    let request = match command {
        "dist"
            if positional.len() == 1
                && options.config.is_none()
                && options.output.is_none()
                && options.overrides.keys().all(|key| key == "manifest") =>
        {
            let manifest = options.overrides.get("manifest") == Some(&Value::Bool(true));
            return netbaui_compiler::build_distribution(manifest)
                .map(|()| ExitCode::SUCCESS)
                .map_err(|e| e.to_string());
        }
        "init"
            if positional.len() <= 2
                && options.output.is_none()
                && options.config.is_none()
                && options.overrides.is_empty() =>
        {
            let dir = positional.get(1).map(String::as_str).unwrap_or(".");
            return init::run(Path::new(dir), template.as_deref().unwrap_or("minimal"))
                .map(|()| ExitCode::SUCCESS);
        }
        "embed" if positional.len() == 1 && options.output.is_none() => {
            return embed::run(options).map(|()| ExitCode::SUCCESS);
        }
        "watch" | "dev" if positional.len() == 1 && options.output.is_none() => {
            let project = Project::open(options.clone()).map_err(|e| e.to_string())?;
            return dev::run(
                project,
                command == "dev",
                (!no_studio && command == "dev").then_some(options),
            )
            .map(|()| ExitCode::SUCCESS);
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
        .and_then(|project| project.build_once(request))
        .map_err(|e| e.to_string())?;
    report(&result);
    if command == "analyze" {
        println!("{}", result.manifest.analyze());
    }
    Ok(ExitCode::SUCCESS)
}

fn main() -> ExitCode {
    match run() {
        Ok(code) => code,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}
