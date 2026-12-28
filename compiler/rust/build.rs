fn main() {
    println!("cargo::rerun-if-changed=build.rs");
    #[cfg(feature = "project")]
    {
        println!("cargo::rerun-if-changed=../../package.json");
        let package: serde_json::Value = serde_json::from_str(include_str!("../../package.json"))
            .expect("invalid UI package.json");
        let version = package["version"].as_str().expect("missing UI version");
        println!("cargo::rustc-env=NETBA_UI_VERSION={version}");
    }
}
