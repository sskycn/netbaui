fn main() {
    println!("cargo::rerun-if-changed=build.rs");
    #[cfg(feature = "project")]
    {
        // The CLI has no plug-in ABI. Keep private Rust symbols out of the
        // Mach-O export trie, which survives stripping the symbol table.
        if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos")
            && std::env::var("PROFILE").as_deref() == Ok("release")
        {
            println!("cargo::rustc-link-arg-bin=netbaui-rs=-Wl,-exported_symbol,_main");
        }
        println!("cargo::rerun-if-changed=../../package.json");
        let package: serde_json::Value = serde_json::from_str(include_str!("../../package.json"))
            .expect("invalid UI package.json");
        let version = package["version"].as_str().expect("missing UI version");
        println!("cargo::rustc-env=NETBA_UI_VERSION={version}");
        embed_styles();
        controller_inputs();
        // A changed codec, trial policy or target must not reuse older wire bytes.
        use sha2::{Digest, Sha256};
        let mut fingerprint = Sha256::new();
        fingerprint.update(std::env::var("TARGET").unwrap());
        for path in ["Cargo.lock", "encoding/Cargo.toml", "encoding/lib.rs"] {
            println!("cargo::rerun-if-changed={path}");
            fingerprint.update(std::fs::read(path).unwrap());
        }
        let key: String = fingerprint
            .finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        println!("cargo::rustc-env=NETBA_ENCODER={key}");

        // Include compiler sources and embedded data even for two private
        // builds with the same package version.
        fn sources(dir: &std::path::Path, hash: &mut Sha256) {
            let mut paths: Vec<_> = std::fs::read_dir(dir)
                .unwrap()
                .map(|item| item.unwrap().path())
                .collect();
            paths.sort();
            for path in paths {
                if path.is_dir() {
                    sources(&path, hash);
                } else if path.extension().is_some_and(|ext| ext == "rs") {
                    hash.update(path.to_string_lossy().as_bytes());
                    hash.update(Sha256::digest(std::fs::read(path).unwrap()));
                }
            }
        }
        println!("cargo::rerun-if-changed=src");
        let mut build = Sha256::new();
        build.update(key);
        build.update(version);
        sources(std::path::Path::new("src"), &mut build);
        let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
        for path in [
            "build.rs".into(),
            "Cargo.toml".into(),
            out.join("styles.rs"),
            out.join("controllers.rs"),
        ] {
            build.update(Sha256::digest(std::fs::read(path).unwrap()));
        }
        let graph: String = build
            .finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        println!("cargo::rustc-env=NETBA_GRAPH={graph}");
    }
}

// The two UI entry sheets are ordered lists of local imports. Embed their
// modules in the CLI so standalone projects only need the existing UI bundle.
#[cfg(feature = "project")]
fn embed_styles() {
    use std::{env, fs, path::PathBuf};

    fn read(name: &str) -> String {
        println!("cargo::rerun-if-changed=../../src/{name}");
        fs::read_to_string(format!("../../src/{name}")).expect("missing UI stylesheet")
    }

    fn imports(entry: &str) -> Vec<String> {
        read(entry)
            .lines()
            .filter(|line| !line.trim().is_empty())
            .map(|line| {
                line.trim()
                    .strip_prefix("@import \"./")
                    .and_then(|s| s.strip_suffix("\";"))
                    .unwrap_or_else(|| panic!("Unexpected UI import in {entry}: {line}"))
                    .to_owned()
            })
            .collect()
    }

    let mut groups = Vec::new();
    for path in imports("netbaui.css") {
        let name = path
            .rsplit('/')
            .next()
            .unwrap()
            .strip_suffix(".css")
            .unwrap();
        let css = if path == "foundation.css" {
            imports(&path)
                .iter()
                .map(|p| read(p))
                .collect::<Vec<_>>()
                .join("\n")
        } else {
            read(&path)
        };
        groups.push((name.to_owned(), css));
    }
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    fs::write(out.join("styles.rs"), format!("&{groups:?}")).unwrap();
}

// Only these controllers have reviewed class construction rules. A different
// UI distribution, including a locally edited copy, must take the full sheet.
#[cfg(feature = "project")]
fn controller_inputs() {
    use sha2::{Digest, Sha256};
    use std::{env, fs, path::PathBuf};
    let mut inputs = vec![];
    for (folder, names) in [
        ("core", "dom floating handle overlay position"),
        ("advanced", "choices control panel select-shell"),
        ("layouts", "link page"),
        ("data", "controls local query view"),
        ("form", "errors fields render validation"),
        (
            "components",
            "accordion app-layout dashboard data-form detail-page dialog drawer dropdown form form-page list-page loading menu pagination popover select table tabs tooltip",
        ),
    ] {
        for name in names.split_whitespace() {
            let relative = format!("{folder}/{name}.js");
            let path = format!("../../src/{relative}");
            println!("cargo::rerun-if-changed={path}");
            let bytes = fs::read(path).expect("missing UI controller");
            let hash: String = Sha256::digest(bytes)
                .iter()
                .map(|byte| format!("{byte:02x}"))
                .collect();
            inputs.push((format!("_netba/{relative}"), hash));
        }
    }
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    fs::write(out.join("controllers.rs"), format!("&{inputs:?}")).unwrap();
}
