use std::{env, io::Write, process::ExitCode};

mod site {
    include!(concat!(env!("OUT_DIR"), "/netbaui.rs"));
}

// Print one embedded response body. The host application owns URL and HTTP policy.
fn main() -> ExitCode {
    let mut args = env::args().skip(1);
    let path = args.next().unwrap_or_else(|| "index.html".into());
    let Some(asset) = site::get(&path) else {
        eprintln!("Asset not found");
        return ExitCode::FAILURE;
    };
    let compressed = args.next().as_deref() == Some("br");
    let bytes = match asset.brotli {
        Some(data) if compressed => {
            eprintln!("Content-Encoding: br");
            data
        }
        _ => asset.bytes,
    };
    eprintln!("Content-Type: {}", asset.content_type);
    std::io::stdout().write_all(bytes).expect("write asset");
    ExitCode::SUCCESS
}
