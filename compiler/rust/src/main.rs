mod dev;
mod diagnostic;
mod embed;
mod init;
mod media;
mod negotiation;
mod serve;

use netbaui_compiler::{BuildReport, BuildRequest, Project, ProjectOptions, UI_VERSION};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::{env, path::Path, process::ExitCode};

// The manifest exposes the final output edges after rewriting and packing.
// Navigation links do not transfer the destination's assets on this page.
fn page_outputs(page: &netbaui_compiler::PageRecord) -> impl Iterator<Item = &str> {
    std::iter::once(page.html.as_str()).chain(page.assets.keys().map(String::as_str))
}

const HELP: &str = "NetbaUI front-end toolkit · Rust compiler and native Web
  netbaui-rs dist [--manifest]  (build the UI library, optionally print runtime file hashes)
  netbaui-rs init [directory] [--template minimal|shell|admin|workshop]
    minimal (default) creates a single page. shell creates a blank App Shell.
    admin creates the nine-page App Shell. workshop combines SSG, CSR and a custom 404.
  netbaui-rs studio DIRECTORY  (manage projects under one trusted local directory)
  netbaui-rs openapi [SOURCE... | --batch FILE] [--menu] [--list | --write | --check] [--json]
  Run netbaui-rs openapi --help for page generation and incremental sync.
  netbaui-rs publish [--json]  (refresh content, validate routes, build and deep-check)
  netbaui-rs content [--write] [--json]  (review or publish the project Markdown collection)
  netbaui-rs upgrade [--rollback ID] [--check | --write --expect HASH] [--json]
    Preview offline regeneration of saved Studio API pages, or restore an upgrade backup.
  netbaui-rs embed (Cargo build script, writes to OUT_DIR)
  netbaui-rs compile src/index.html -o dist/index.html
  netbaui-rs build | check | test | analyze | watch | dev [--reload]
    build --analyze publishes with optimization decisions, cache and stage metrics.
    check --deep compares published output with a clean build and traces static references.
    test checks accessibility and obsolete markup without writing.
    dev --reload refreshes local CSS and reloads on other changes.
  netbaui-rs release DIRECTORY [--ssr FILE]  (build and verify a new directory)
  netbaui-rs deploy HOST:/ROOT [--out-dir DIR] [--check]  (static files only)
  netbaui-rs rollback HOST:/ROOT RELEASE_ID  (activate a verified static revision)
  netbaui-rs serve [--ssr FILE] [--check]  (alias: preview)
    Run netbaui-rs serve --help for release and listener options.
  dev starts a local Studio for themes and OpenAPI pages. Use --no-studio for preview only.
  --json  Print a structured build, check, test, analyze, compile, release, deploy, rollback or serve --check report\n  --ui-root DIR  --config FILE  --src DIR  --pages DIR  --out-dir DIR  --base /path/
  --asset-mode auto|full  --html-mode readable|compact|minimal  --css-mode full|shared|page  --js-mode modules|shared
  --optimize  --no-optimize  --max-compress  --no-max-compress  --precompress  --no-precompress
  --minify  --manual  --strict  --manifest  --host HOST  --port NUMBER  --help  --version
Use --no-minify, --no-manifest, --no-manual or --no-strict to override JSON.";

// Count each output URL once per page. This includes reachable lazy imports
// and explicit extras. Actual browser traffic depends on the navigation.
#[derive(serde::Serialize)]
struct Transfer<'a> {
    html: &'a str,
    files: usize,
    identity: usize,
    brotli: usize,
    gzip: usize,
}

fn transfer(report: &BuildReport) -> Vec<Transfer<'_>> {
    let manifest = &report.manifest;
    let mut sizes: HashMap<_, _> = manifest
        .files
        .iter()
        .map(|file| (file.path.as_str(), [file.bytes; 3]))
        .collect();
    for (slot, variants) in [(1, &manifest.brotli), (2, &manifest.gzip)] {
        for variant in variants {
            if let Some((name, _)) = variant.path.rsplit_once('.')
                && let Some(row) = sizes.get_mut(name)
            {
                row[slot] = variant.bytes;
            }
        }
    }
    manifest
        .pages
        .iter()
        .map(|page| {
            let mut total = Transfer {
                html: &page.html,
                files: 0,
                identity: 0,
                brotli: 0,
                gzip: 0,
            };
            for name in page_outputs(page) {
                if let Some([identity, br, gz]) = sizes.get(name) {
                    total.files += 1;
                    total.identity += identity;
                    total.brotli += br;
                    total.gzip += gz;
                }
            }
            total
        })
        .collect()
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
    let mut reload = false;
    let mut ssr = None;
    let mut check = false;
    let mut explain = false;
    let mut deep = false;
    let mut upgrade = dev::upgrade::Options::default();
    let mut json = false;
    let mut seen = HashSet::new();
    let mut duplicate = None;
    let mut insert = |name: &str, value: Value| {
        options.overrides.insert(name.into(), value);
    };
    while let Some(arg) = args.next() {
        if arg == "--" {
            positional.extend(args);
            break;
        }
        if arg == "openapi" && positional.is_empty() {
            if json || reload || no_studio || template.is_some() || check || ssr.is_some() {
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
        if !seen.insert(key.to_owned()) {
            duplicate = Some(key.to_owned());
        }
        let mut value = || {
            inline
                .clone()
                .or_else(|| args.next_if(|v| !v.starts_with('-')))
                .ok_or_else(|| format!("NB5002 Missing value for {key}"))
        };
        match key {
            "-h" | "--help" => {
                if positional
                    .first()
                    .is_some_and(|s| s == "serve" || s == "preview")
                {
                    println!("{}", serve::HELP);
                } else {
                    println!("{HELP}");
                }
                return Ok(ExitCode::SUCCESS);
            }
            "-v" | "--version" => {
                println!("{UI_VERSION}");
                return Ok(ExitCode::SUCCESS);
            }
            "--reload" if inline.is_none() && !reload => reload = true,
            "--no-studio" if inline.is_none() && !no_studio => no_studio = true,
            "--json" if inline.is_none() && !json => json = true,
            "--write"
                if inline.is_none()
                    && positional
                        .first()
                        .is_some_and(|v| v == "upgrade" || v == "content") =>
            {
                upgrade.write = true
            }
            "--expect" if positional.first().is_some_and(|v| v == "upgrade") => {
                upgrade.expect = Some(value()?)
            }
            "--rollback" if positional.first().is_some_and(|v| v == "upgrade") => {
                upgrade.rollback = Some(value()?)
            }
            "--ssr" => ssr = Some(value()?.into()),
            "--analyze"
                if inline.is_none()
                    && !explain
                    && positional.first().is_some_and(|v| v == "build") =>
            {
                explain = true
            }
            "--deep"
                if inline.is_none()
                    && !deep
                    && positional.first().is_some_and(|v| v == "check") =>
            {
                deep = true
            }
            "--check" if inline.is_none() => check = true,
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
    let mode = positional.first().map(String::as_str);
    if reload && mode != Some("dev") {
        return Err("NB5002 --reload is only valid with dev".into());
    }
    if matches!(mode, Some("content" | "publish")) {
        if duplicate.is_some()
            || positional.len() != 1
            || ssr.is_some()
            || template.is_some()
            || check
            || deep
            || options.output.is_some()
            || !options.overrides.is_empty()
        {
            return Err("NB5002 Invalid content options".into());
        }
        return dev::publish::run(options, upgrade.write, json, mode == Some("publish"));
    }
    if mode == Some("upgrade") {
        if duplicate.is_some()
            || positional.len() != 1
            || ssr.is_some()
            || template.is_some()
            || options.output.is_some()
            || !options.overrides.is_empty()
        {
            return Err("NB5002 Invalid upgrade options".into());
        }
        return dev::upgrade::run(options, upgrade, check, json);
    }
    if (check || ssr.is_some())
        && !(mode == Some("deploy") && check && ssr.is_none())
        && !matches!(mode, Some("serve" | "preview"))
        && (mode != Some("release") || check)
    {
        return Err(
            "NB5002 Use --ssr and --check with serve or preview, or --ssr with release".into(),
        );
    }
    if template.is_some() && positional.first().map(String::as_str) != Some("init") {
        return Err("NB5002 --template is only valid with init".into());
    }
    let Some(command) = positional.first().map(String::as_str) else {
        println!("{HELP}");
        return Ok(ExitCode::SUCCESS);
    };
    if json
        && !matches!(
            command,
            "check" | "test" | "build" | "analyze" | "compile" | "release" | "deploy" | "rollback"
        )
        && !(check && matches!(command, "serve" | "preview"))
    {
        return Err(
            "NB5002 Use --json with check, test, build, analyze, compile, release, deploy, rollback or serve --check"
                .into(),
        );
    }
    let request = match command {
        "deploy"
            if positional.len() == 2
                && options.output.is_none()
                && duplicate.is_none()
                && options
                    .overrides
                    .keys()
                    .all(|k| matches!(k.as_str(), "outDir" | "base")) =>
        {
            return serve::deploy::upload(options, &positional[1], check, json)
                .map(|()| ExitCode::SUCCESS);
        }
        "rollback"
            if positional.len() == 3
                && options.output.is_none()
                && duplicate.is_none()
                && options.overrides.is_empty()
                && options.config.is_none() =>
        {
            return serve::deploy::rollback(&positional[1], &positional[2], json)
                .map(|()| ExitCode::SUCCESS);
        }
        "release" if positional.len() == 2 && options.output.is_none() => {
            if let Some(key) = duplicate {
                return Err(format!("NB5002 Duplicate {key}"));
            }
            if options.overrides.contains_key("outDir")
                || seen.contains("--no-manifest")
                || seen.contains("--host")
                || seen.contains("--port")
            {
                return Err("NB5002 release requires a new directory and a manifest, without listener options".into());
            }
            return serve::publish(options, &positional[1], ssr, json).map(|()| ExitCode::SUCCESS);
        }
        "serve" | "preview" if positional.len() == 1 && options.output.is_none() => {
            if let Some(key) = duplicate {
                return Err(format!("NB5002 Duplicate {key}"));
            }
            if !options
                .overrides
                .keys()
                .all(|k| matches!(k.as_str(), "outDir" | "base" | "host" | "port"))
            {
                return Err("NB5002 serve accepts only published site and listener options".into());
            }
            return serve::run(options, ssr, check, json).map(|()| ExitCode::SUCCESS);
        }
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
        "studio"
            if positional.len() == 2
                && options.output.is_none()
                && options.config.is_none()
                && options.overrides.is_empty() =>
        {
            return dev::projects::run(Path::new(&positional[1]), options.ui_root)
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
                reload,
                (!no_studio && command == "dev").then_some(options),
            )
            .map(|()| ExitCode::SUCCESS);
        }
        "compile" if positional.len() == 2 => {
            options.input = Some((&positional[1]).into());
            BuildRequest::Full
        }
        "build" if positional.len() == 1 => BuildRequest::Full,
        "check" | "test" | "analyze" if positional.len() == 1 => BuildRequest::Check,
        _ => return Err(format!("NB5002 Unsupported command or arguments\n{HELP}")),
    };
    let mut analysis = None;
    let result = Project::production(options).and_then(|project| {
        if explain {
            let (report, details) = project.build_analyzed()?;
            analysis = Some(details);
            Ok(report)
        } else if deep {
            project.verify()
        } else if command == "test" {
            project.test()
        } else {
            project.build_once(request)
        }
    });
    let status = if command == "test"
        && result
            .as_ref()
            .is_ok_and(|report| report.warnings.iter().any(|w| w.code.starts_with("NB7")))
    {
        ExitCode::FAILURE
    } else {
        ExitCode::SUCCESS
    };
    if json {
        match result {
            Ok(report) => {
                if command == "analyze" || explain {
                    #[derive(serde::Serialize)]
                    struct Analysis<'a> {
                        #[serde(flatten)]
                        report: &'a BuildReport,
                        transfer: Vec<Transfer<'a>>,
                        #[serde(skip_serializing_if = "Option::is_none")]
                        analysis: Option<&'a Value>,
                    }
                    println!(
                        "{}",
                        serde_json::to_string(&Analysis {
                            report: &report,
                            analysis: analysis.as_ref(),
                            transfer: transfer(&report)
                        })
                        .unwrap()
                    );
                } else {
                    println!("{}", serde_json::to_string(&report).unwrap());
                }
                return Ok(status);
            }
            Err(error) => {
                println!("{}", serde_json::json!({"error": error}));
                return Ok(ExitCode::FAILURE);
            }
        }
    }
    let result = result.map_err(|e| e.to_string())?;
    report(&result);
    if command == "analyze" || explain {
        println!("Page graph bytes including lazy assets (identity / Brotli / Gzip)");
        for row in transfer(&result) {
            println!(
                "  {} ({} files)  {} / {} / {}",
                row.html, row.files, row.identity, row.brotli, row.gzip
            );
        }
        println!("{}", result.manifest.analyze());
        if let Some(a) = analysis {
            println!(
                "JS savings {} bytes, {} constants, {} private names",
                a["scriptBytesSaved"], a["constants"], a["privateNames"]
            );
            println!(
                "Resource cache {}/{} hits, {} encoded pairs restored",
                a["cache"]["resourceHits"],
                a["cache"]["resourceRequests"],
                a["cache"]["restoredEncodings"]
            );
            for (stage, ms) in a["stagesMs"].as_object().unwrap() {
                println!("  {stage} {:.2} ms", ms.as_f64().unwrap());
            }
            for decision in a["decisions"].as_array().unwrap() {
                println!(
                    "  {} {} — {}",
                    decision["action"].as_str().unwrap(),
                    decision["subject"].as_str().unwrap(),
                    decision["reason"].as_str().unwrap()
                );
            }
        }
    }
    Ok(status)
}

fn main() -> ExitCode {
    match run() {
        Ok(code) => code,
        Err(error) => {
            let flags = || env::args().skip(1).take_while(|s| s != "--");
            if flags().any(|s| s == "--json") {
                let deployment = flags().any(|s| {
                    matches!(
                        s.as_str(),
                        "serve" | "preview" | "release" | "deploy" | "rollback"
                    )
                });
                let issue = diagnostic::Issue::new(
                    error.clone(),
                    "error",
                    if deployment { "NB8003" } else { "NB5002" },
                );
                println!("{}", serde_json::json!({"error":issue}));
            }
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}
