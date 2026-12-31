//! Build the fixed set of NetbaUI library entry points without a JS host.
use super::{chunks, compression, output, paths, transform};
use crate::html::Location;
use std::{collections::BTreeMap, env, error::Error, fs, path::Path};

type Assets = BTreeMap<String, Vec<u8>>;

// Each entry is self-contained. The package exports also expose the original,
// independently importable modules.
const ENTRIES: &[(&str, &[&str])] = &[
    ("netbaui", &["auto.js"]),
    ("netbaui-pagination", &["components/pagination.js"]),
    ("netbaui-form", &["components/form.js"]),
    ("netbaui-data-form", &["components/data-form.js"]),
    ("netbaui-repeat", &["components/repeat.js"]),
    ("netbaui-selection", &["netbaui-selection-core.js"]),
    ("netbaui-hierarchy", &["netbaui-hierarchy-core.js"]),
    ("netbaui-calendar", &["netbaui-calendar-core.js"]),
    ("netbaui-files", &["netbaui-files-core.js"]),
    ("netbaui-layout", &["netbaui-layout-core.js"]),
    ("netbaui-pages", &["netbaui-pages-core.js"]),
    (
        "netbaui-data",
        &["components/table.js", "components/pagination.js"],
    ),
];

// Leave modular imports intact so separate consumers share one registry.
fn modules(root: &Path) -> Result<Assets, Box<dyn Error>> {
    let mut files = Assets::new();
    let src = root.join("src");
    let mut dirs = vec![src.clone()];
    while let Some(dir) = dirs.pop() {
        for item in fs::read_dir(dir)? {
            let item = item?;
            let kind = item.file_type()?;
            let path = item.path();
            if kind.is_dir() {
                dirs.push(path);
                continue;
            }
            let name = paths::logical(path.strip_prefix(&src)?)?;
            if matches!(name.as_str(), "auto.js" | "auto.d.ts")
                || !(name.ends_with(".js") || name.ends_with(".d.ts"))
            {
                continue;
            }
            if !kind.is_file() {
                return Err(format!("Expected a regular module at src/{name}").into());
            }
            files.insert(name, fs::read(path)?);
        }
    }
    Ok(files)
}

// A prebuilt CLI can be run after editing the checkout. Read the current
// ordered entry sheets here. Project builds can use the embedded modules.
fn checkout_css(root: &Path, entry: &str) -> Result<String, Box<dyn Error>> {
    use swc_css_ast::{AtRulePrelude, Rule};
    let at = Location::project();
    let read = |name: &str| -> Result<_, Box<dyn Error>> {
        Ok(String::from_utf8(paths::read(root, name, &at)?)?)
    };
    let mut paths = Vec::new();
    let sheet = transform::stylesheet(
        &transform::location(entry, &read(entry)?),
        Some(&mut |url, _| {
            paths.push(paths::dependency(entry, url, &at)?);
            Ok(url.to_owned())
        }),
        None,
    )?;
    if paths.is_empty()
        || !sheet.rules.iter().all(|rule| {
            matches!(rule, Rule::AtRule(a) if a.block.is_none()
            && matches!(a.prelude.as_deref(), Some(AtRulePrelude::ImportPrelude(import))
                if import.layer_name.is_none() && import.import_conditions.is_none()))
        })
    {
        return Err(format!("Expected only unconditional CSS imports in {entry}").into());
    }
    let mut css = Vec::new();
    for path in paths {
        if !path.starts_with("src/") {
            return Err(format!("Unexpected UI stylesheet {path}").into());
        }
        css.push(
            if entry == "src/netbaui.css" && path == "src/foundation.css" {
                checkout_css(root, &path)?
            } else {
                read(&path)?
            },
        );
    }
    Ok(css.join("\n"))
}

fn measure(name: &str, bytes: &[u8]) -> std::io::Result<()> {
    let [br, gz] = compression::encode(bytes)?;
    let raw = bytes.len();
    println!(
        "{name} {raw} bytes | gzip {} | Brotli {}",
        gz.as_ref().map_or(raw, Vec::len),
        br.as_ref().map_or(raw, Vec::len)
    );
    Ok(())
}

/// Build the public CSS, ESM and declaration files from the NetbaUI checkout.
#[doc(hidden)]
pub fn build_distribution(manifest: bool) -> Result<(), Box<dyn Error>> {
    let root = env::current_dir()?.canonicalize()?;
    let files = assemble(&root, manifest)?;
    if manifest {
        // Package this invocation's runtime files only, even in a nonempty dist.
        output::publish_distribution(&root, &files)?;
        let runtime: BTreeMap<_, _> = files
            .iter()
            .filter(|(path, _)| path.ends_with(".css") || path.ends_with(".js"))
            .map(|(path, bytes)| (path, super::digest(bytes)))
            .collect();
        println!("{}", serde_json::to_string(&runtime)?);
        return Ok(());
    }
    // Report the cost of the shared utilities without shipping another entry.
    let shared = files
        .keys()
        .filter(|path| path.starts_with("core/") && path.ends_with(".js"))
        .map(|path| {
            format!(
                "export * from {};\n",
                serde_json::json!(format!("./src/{path}"))
            )
        })
        .collect();
    let js = chunks::distribution_entry(&root, &mut Default::default(), None, shared)?;
    measure("shared.js", js.code.as_bytes())?;
    measure("shared.min.js", js.min.as_bytes())?;
    output::publish_distribution(&root, &files)?;
    Ok(())
}

/// Build the runtime corresponding to this SDK for packaging, without
/// modifying the dependency checkout. Use from a build tool, not at runtime.
/// Keys are relative to the directory accepted as ProjectOptions.ui_root.
pub fn runtime_assets() -> Result<BTreeMap<String, Vec<u8>>, Box<dyn Error>> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()?;
    let mut output = BTreeMap::new();
    let pkg: serde_json::Value = serde_json::from_str(include_str!("../../../../package.json"))?;
    output.insert(
        "package.json".into(),
        serde_json::to_vec(&serde_json::json!({
            "version":super::UI_VERSION,"exports":pkg["exports"],"type":"module"
        }))?,
    );
    for (path, data) in assemble(&root, true)? {
        if path.ends_with(".js") || path.ends_with(".css") {
            output.insert(format!("dist/{path}"), data);
        }
    }
    Ok(output)
}

fn assemble(root: &Path, manifest: bool) -> Result<Assets, Box<dyn Error>> {
    let read = |path| paths::read(root, path, &Location::project());
    let auto = read("src/auto.d.ts")?;
    let mut files = modules(root)?;
    files.insert("netbaui.d.ts".into(), auto);
    for (name, source) in [
        ("netbaui", checkout_css(root, "src/netbaui.css")?),
        (
            "netbaui-reset",
            String::from_utf8(read("src/base/reset.css")?)?,
        ),
    ] {
        let (code, min) = transform::distribution_pair(&transform::location(name, &source))?;
        for (suffix, css) in [("", code), (".min", min)] {
            let path = format!("{name}{suffix}.css");
            if !manifest {
                measure(&format!("dist/{path}"), css.as_bytes())?;
            }
            files.insert(path, css.into_bytes());
            files.insert(format!("{name}{suffix}.d.css.ts"), b"export {};\n".to_vec());
        }
    }
    let mut parsed = Default::default();
    for &(name, paths) in ENTRIES {
        let js = if let [path] = paths {
            chunks::distribution_entry(
                root,
                &mut parsed,
                Some(format!("src/{path}")),
                String::new(),
            )?
        } else {
            let source = paths
                .iter()
                .map(|path| format!("export * from './src/{path}';\n"))
                .collect();
            chunks::distribution_entry(root, &mut parsed, None, source)?
        };
        if name != "netbaui" {
            let declarations: String = paths
                .iter()
                .map(|path| format!("export * from './{path}';\n"))
                .collect();
            files.insert(format!("{name}.d.ts"), declarations.into_bytes());
        }
        files.insert(
            format!("{name}.min.d.ts"),
            format!("export * from './{name}.js';\n").into_bytes(),
        );
        for (suffix, code) in [("", js.code), (".min", js.min)] {
            let path = format!("{name}{suffix}.js");
            if !manifest {
                measure(&format!("dist/{path}"), code.as_bytes())?;
            }
            if files.insert(path.clone(), code.into_bytes()).is_some() {
                return Err(format!("Standalone entry collides with {path}").into());
            }
        }
    }
    Ok(files)
}

#[test]
fn shared_parsing_preserves_standalone_entry_boundaries() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    fs::write(root.join("common.js"), "export const a = 42;").unwrap();
    fs::write(root.join("lib.js"), "export * from './common.js';").unwrap();
    fs::write(root.join("extra.js"), "export const extra = 1;").unwrap();
    let mut parsed = Default::default();
    let first = "export * from './lib.js'; export * from './extra.js';";
    let second = "export {a as b} from './lib.js';";
    let bundle = chunks::distribution_entry(&root, &mut parsed, None, first.into()).unwrap();
    assert_eq!(bundle.inputs.len(), 3);
    assert_eq!(parsed.len(), 3);
    let clean = chunks::distribution(root.clone(), None, second.into()).unwrap();
    fs::remove_file(root.join("common.js")).unwrap();
    let cached = chunks::distribution_entry(&root, &mut parsed, None, second.into()).unwrap();
    assert_eq!(cached.inputs, ["lib.js", "common.js"]);
    assert_eq!(cached.code, clean.code);
    assert_eq!(cached.min, clean.min);
}

#[test]
fn checkout_and_embedded_styles_preserve_the_same_order() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap();
    assert_eq!(
        checkout_css(&root, "src/netbaui.css").unwrap(),
        super::styles::all_sources()
    );
}

#[test]
fn checkout_reads_current_css_and_rejects_conditional_imports() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    fs::create_dir(root.join("src")).unwrap();
    let entry = "src/netbaui.css";
    fs::write(root.join(entry), r#"@import "./colors.css";"#).unwrap();
    for css in [".a{color:red}", ".b{color:blue}"] {
        fs::write(root.join("src/colors.css"), css).unwrap();
        assert_eq!(checkout_css(&root, entry).unwrap(), css);
    }
    fs::write(root.join(entry), r#"@import "./colors.css" print;"#).unwrap();
    assert!(checkout_css(&root, entry).is_err());
}
