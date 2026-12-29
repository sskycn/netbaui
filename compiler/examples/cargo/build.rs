use std::{env, process::Command};

fn main() {
    println!("cargo::rerun-if-env-changed=NETBAUI_RS");
    let compiler = env::var_os("NETBAUI_RS").unwrap_or_else(|| "netbaui-rs".into());
    let status = Command::new(compiler)
        .args(["embed", "--config", "netbaui.config.json"])
        .status()
        .expect("install the native compiler or set NETBAUI_RS");
    assert!(status.success(), "NetbaUI compilation failed");
}
