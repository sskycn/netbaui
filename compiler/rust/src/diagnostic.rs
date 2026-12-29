//! Adapt legacy string errors at CLI and editor boundaries. The build API
//! already supplies structured diagnostics and keeps its existing format.
use serde::Serialize;

#[derive(Serialize)]
pub(crate) struct Issue {
    pub code: String,
    pub severity: &'static str,
    pub file: String,
    pub line: usize,
    pub column: usize,
    pub message: String,
}

fn code(text: &str) -> Option<&str> {
    let value = text.split_ascii_whitespace().next()?;
    let digits = value.strip_prefix("NB")?;
    (digits.len() == 4 && digits.bytes().all(|b| b.is_ascii_digit())).then_some(value)
}

// Match the compiler's first line only. A path may contain spaces and colons.
fn source(first: &str) -> Option<(&str, usize, usize, &str)> {
    let (location, detail) = first.split_once(" error ")?;
    let (path, column) = location.rsplit_once(':')?;
    let (file, line) = path.rsplit_once(':')?;
    Some((
        file,
        line.parse().ok()?,
        column.parse().ok()?,
        code(detail)?,
    ))
}

impl Issue {
    pub fn new(message: String, severity: &'static str, fallback: &str) -> Self {
        let first = message.lines().next().unwrap_or_default();
        let (file, line, column, id) =
            source(first).unwrap_or_else(|| ("project", 1, 1, code(first).unwrap_or(fallback)));
        Self {
            code: id.into(),
            severity,
            file: file.into(),
            line,
            column,
            message,
        }
    }
}

pub fn editor_error(error: String) -> serde_json::Value {
    let diagnostic = Issue::new(error, "error", "NB8001");
    serde_json::json!({"error":diagnostic.message,"diagnostic":diagnostic})
}

#[test]
fn preserves_paths_and_ignores_excerpts() {
    let text = "C:/some dir/表单.html:12:3 error NB1001 Unknown\n  detail".to_owned();
    let issue = Issue::new(text.clone(), "error", "NB8001");
    assert_eq!(issue.file, "C:/some dir/表单.html");
    assert_eq!(
        (issue.line, issue.column, issue.code.as_str()),
        (12, 3, "NB1001")
    );
    assert_eq!(issue.message, text);
    assert_eq!(
        Issue::new(format!("Bad input\n{text}"), "error", "NB8001").code,
        "NB8001"
    );
}
