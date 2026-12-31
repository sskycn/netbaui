use std::{env, process::Command};

fn main() {
    println!("cargo::rerun-if-env-changed=NETBA_BIN");
    let compiler = env::var_os("NETBA_BIN").unwrap_or_else(|| "netba".into());
    let status = Command::new(compiler)
        .args(["ui", "embed", "--config", "netbaui.config.json"])
        .status()
        .expect("install the Netba CLI or set NETBA_BIN");
    assert!(status.success(), "NetbaUI compilation failed");
}
