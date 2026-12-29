//! Request data is only used as URL components and escaped HTML text.
use super::release::Asset;
use netbaui_compiler::SsrField;
use serde::Deserialize;
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    env,
    time::Duration,
};
use url::{Host, Url, form_urlencoded};

const MAX_JSON: u64 = 1024 * 1024;
const MAX_HTML: usize = 8 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Config {
    version: u8,
    origin_env: String,
    routes: Vec<Route>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Route {
    path: String,
    page: String,
    get: String,
    #[serde(default)]
    query: Vec<String>,
}

pub(super) struct Template {
    pub bytes: Vec<u8>,
    pub fields: Vec<SsrField>,
}

pub(super) struct Renderer {
    origin: Url,
    routes: Vec<Route>,
    templates: HashMap<String, Template>,
    agent: ureq::Agent,
}

fn origin(key: &str) -> Result<Url, String> {
    if key.is_empty() || !key.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_') {
        return Err("Invalid originEnv variable name".into());
    }
    let invalid = || format!("Set {key} to an HTTPS origin or an HTTP loopback origin");
    let raw = env::var(key).map_err(|_| invalid())?;
    let (_, authority) = raw.split_once("://").ok_or_else(invalid)?;
    if authority
        .strip_suffix('/')
        .unwrap_or(authority)
        .contains(['/', '@', '\\', '?', '#'])
        || raw.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(invalid());
    }
    let url = Url::parse(&raw).map_err(|_| invalid())?;
    let loopback = match url.host() {
        Some(Host::Ipv4(ip)) => ip.is_loopback(),
        Some(Host::Ipv6(ip)) => std::net::IpAddr::V6(ip).to_canonical().is_loopback(),
        Some(Host::Domain(name)) => name == "localhost",
        None => return Err(invalid()),
    };
    if url.port() == Some(0) || !(url.scheme() == "https" || (url.scheme() == "http" && loopback)) {
        return Err(invalid());
    }
    Ok(url)
}

fn slug(value: &str) -> bool {
    (1..=128).contains(&value.len())
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

fn segments(path: &str) -> impl Iterator<Item = &str> {
    path[1..].split('/')
}

fn validate(path: &str) -> Result<HashSet<&str>, String> {
    let mut names = HashSet::new();
    if !path.starts_with('/')
        || path.contains("//")
        || path.contains(['?', '#', '\\', '%'])
        || path.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err("Expected an absolute path without host, query or fragment".into());
    }
    for part in segments(path) {
        if let Some(name) = part.strip_prefix(':') {
            if !slug(name) || !names.insert(name) {
                return Err(format!("Invalid or repeated route parameter {part}"));
            }
        } else if part.contains(':') || matches!(part, "." | "..") {
            return Err(format!("Invalid path segment in {path}"));
        }
    }
    Ok(names)
}

fn accepts(pattern: &str, value: &str) -> bool {
    if pattern.starts_with(':') {
        slug(value)
    } else {
        pattern == value
    }
}

impl Route {
    fn matches(&self, name: &str) -> bool {
        let mut input = name.split('/');
        segments(&self.path).all(|part| input.next().is_some_and(|s| accepts(part, s)))
            && input.next().is_none()
    }

    fn overlaps(&self, other: &Self) -> bool {
        let mut b = segments(&other.path);
        segments(&self.path).all(|a| {
            b.next().is_some_and(|b| {
                (a.starts_with(':') && b.starts_with(':')) || accepts(a, b) || accepts(b, a)
            })
        }) && b.next().is_none()
    }

    fn target(&self, origin: &Url, name: &str, query: &str) -> Result<Url, u16> {
        let mut url = origin.clone();
        {
            let mut path = url.path_segments_mut().expect("validated HTTP origin");
            path.clear();
            for part in segments(&self.get) {
                let value = if part.starts_with(':') {
                    segments(&self.path)
                        .zip(name.split('/'))
                        .find(|(p, _)| *p == part)
                        .unwrap()
                        .1
                } else {
                    part
                };
                path.push(value);
            }
        }
        if !self.query.is_empty() {
            let mut seen = HashSet::new();
            for (key, value) in form_urlencoded::parse(query.as_bytes()) {
                if self.query.iter().any(|s| s == key.as_ref()) {
                    if !seen.insert(key.clone()) {
                        return Err(400);
                    }
                    url.query_pairs_mut().append_pair(&key, &value);
                }
            }
        }
        Ok(url)
    }
}

impl Renderer {
    pub fn new(
        input: &[u8],
        templates: HashMap<String, Template>,
        files: &HashMap<String, Asset>,
    ) -> Result<Self, String> {
        let config: Config =
            serde_json::from_slice(input).map_err(|e| format!("Invalid SSR configuration: {e}"))?;
        if config.version != 1 || config.routes.is_empty() {
            return Err("Expected SSR version 1 and nonempty routes".into());
        }
        let mut pages = HashSet::new();
        for (i, route) in config.routes.iter().enumerate() {
            let captures = validate(&route.path)?;
            let used = validate(&route.get)?;
            if !used.is_subset(&captures)
                || !templates.contains_key(&route.page)
                || route
                    .query
                    .iter()
                    .any(|s| s.is_empty() || s.chars().any(char::is_control))
                || route.query.iter().collect::<HashSet<_>>().len() != route.query.len()
            {
                return Err(format!(
                    "Invalid parameter, query or SSR page for {}",
                    route.path
                ));
            }
            if segments(&route.path).next() == Some("_netba")
                || route.matches("netbaui-manifest.json")
                || config.routes[..i].iter().any(|other| route.overlaps(other))
                || files.keys().any(|name| {
                    route.matches(name)
                        || name.strip_suffix("index.html").is_some_and(|alias| {
                            (alias.is_empty() || alias.ends_with('/')) && route.matches(alias)
                        })
                })
            {
                return Err(format!("Conflicting or reserved SSR route {}", route.path));
            }
            pages.insert(&route.page);
        }
        if let Some(name) = templates.keys().find(|name| !pages.contains(name)) {
            return Err(format!("Missing SSR route for {name}"));
        }
        Ok(Self {
            origin: origin(&config.origin_env)?,
            routes: config.routes,
            templates,
            agent: ureq::Agent::config_builder()
                .proxy(None)
                .http_status_as_error(false)
                .max_redirects(0)
                .timeout_global(Some(Duration::from_secs(3)))
                .build()
                .new_agent(),
        })
    }

    pub fn find(&self, name: &str) -> Option<usize> {
        // A leading parameter such as /:locale must never claim UI assets.
        if name == "_netba" || name.starts_with("_netba/") {
            return None;
        }
        self.routes.iter().position(|route| route.matches(name))
    }

    pub fn pattern(&self, index: usize) -> &str {
        &self.routes[index].path
    }

    pub fn render(&self, index: usize, name: &str, query: &str) -> Result<Vec<u8>, u16> {
        let route = &self.routes[index];
        let url = route.target(&self.origin, name, query)?;
        let mut response = self
            .agent
            .get(url.as_str())
            .header("Accept", "application/json")
            .header("Accept-Encoding", "identity")
            .call()
            .map_err(upstream_error)?;
        match response.status().as_u16() {
            200 => (),
            status @ (403 | 404) => return Err(status),
            _ => return Err(502),
        }
        let data = response
            .body_mut()
            .with_config()
            .limit(MAX_JSON)
            .read_to_vec()
            .map_err(upstream_error)?;
        let record: Value = serde_json::from_slice(&data).map_err(|_| 502u16)?;
        self.templates[&route.page].fill(&record)
    }
}

fn upstream_error(error: ureq::Error) -> u16 {
    match error {
        ureq::Error::Timeout(_) => 504,
        ureq::Error::Io(e) if e.kind() == std::io::ErrorKind::TimedOut => 504,
        _ => 502,
    }
}

fn append(out: &mut Vec<u8>, bytes: &[u8]) -> Result<(), u16> {
    if bytes.len() > MAX_HTML - out.len() {
        return Err(502);
    }
    out.extend_from_slice(bytes);
    Ok(())
}

fn escape(out: &mut Vec<u8>, text: &str) -> Result<(), u16> {
    let bytes = text.as_bytes();
    let mut start = 0;
    for (i, b) in bytes.iter().enumerate() {
        let entity = match b {
            b'&' => "&amp;",
            b'<' => "&lt;",
            b'>' => "&gt;",
            _ => continue,
        };
        append(out, &bytes[start..i])?;
        append(out, entity.as_bytes())?;
        start = i + 1;
    }
    append(out, &bytes[start..])
}

impl Template {
    fn fill(&self, record: &Value) -> Result<Vec<u8>, u16> {
        let mut out = Vec::with_capacity(self.bytes.len().min(MAX_HTML));
        let mut cursor = 0;
        for part in &self.fields {
            append(&mut out, &self.bytes[cursor..part.start])?;
            let value = part
                .field
                .split('.')
                .try_fold(record, |v, k| v.get(k))
                .ok_or(502u16)?;
            match value {
                Value::String(s) => escape(&mut out, s)?,
                Value::Number(_) | Value::Bool(_) => {
                    append(&mut out, value.to_string().as_bytes())?
                }
                _ => return Err(502),
            }
            cursor = part.end;
        }
        append(&mut out, &self.bytes[cursor..])?;
        Ok(out)
    }
}
