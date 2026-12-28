fn main() {
    println!("cargo::rerun-if-changed=build.rs");
    #[cfg(feature = "project")]
    {
        println!("cargo::rerun-if-changed=../../package.json");
        let package: serde_json::Value = serde_json::from_str(include_str!("../../package.json"))
            .expect("invalid UI package.json");
        let version = package["version"].as_str().expect("missing UI version");
        println!("cargo::rustc-env=NETBA_UI_VERSION={version}");
        embed_styles();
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
