//! JSON-lines driver for testing the library against the Node reference.
use netbaui_compiler::{HtmlMode, HtmlOptions, compile_html};
use serde::Deserialize;
use std::{
    io::{self, BufRead},
    path::PathBuf,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Case {
    source: String,
    cwd: Option<PathBuf>,
    filename: Option<PathBuf>,
    strict: Option<bool>,
    manual: Option<bool>,
    html_mode: Option<String>,
    depth: Option<usize>,
    max_bytes: Option<usize>,
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let defaults = HtmlOptions::default();
    for line in io::stdin().lock().lines() {
        let case: Case = serde_json::from_str(&line?)?;
        let options = HtmlOptions {
            cwd: case.cwd.unwrap_or_else(|| defaults.cwd.clone()),
            filename: case.filename.unwrap_or_else(|| defaults.filename.clone()),
            strict: case.strict.unwrap_or(defaults.strict),
            manual: case.manual.unwrap_or(defaults.manual),
            html_mode: match case.html_mode.as_deref() {
                None | Some("readable") => HtmlMode::Readable,
                Some("compact") => HtmlMode::Compact,
                Some("minimal") => HtmlMode::Minimal,
                Some(_) => return Err("Expected readable, compact or minimal".into()),
            },
            depth: case.depth.unwrap_or(defaults.depth),
            max_bytes: case.max_bytes.unwrap_or(defaults.max_bytes),
        };
        match compile_html(&case.source, &options) {
            Ok(page) => println!("{}", serde_json::to_string(&page)?),
            Err(error) => println!("{}", serde_json::to_string(&error)?),
        }
    }
    Ok(())
}
