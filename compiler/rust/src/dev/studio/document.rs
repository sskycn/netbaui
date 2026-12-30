//! Single-document OpenAPI input for Studio. No business requests or external
//! references are followed. This module is only compiled into the native CLI.
use super::Result;
use saphyr_parser::{Event, Parser, ScalarStyle};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{io::Read, time::Duration};
use url::Url;

pub const LIMIT: usize = 4 * 1024 * 1024;
const TOO_LARGE: &str = "接口文档不能超过 4 MiB";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Remote {
    url: String,
}

// Query strings are allowed on an explicit read, never in project metadata.
fn address(text: &str) -> Result<Url> {
    let invalid = "请输入 HTTP 或 HTTPS 文档地址，不含用户名、密码或片段";
    if text.len() > 4096 || text.contains(['\\', '\n', '\r', '\t']) {
        return Err(invalid.into());
    }
    let url = Url::parse(text).map_err(|_| invalid)?;
    if !matches!(url.scheme(), "http" | "https")
        || !url.has_host()
        || url.port() == Some(0)
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return Err(invalid.into());
    }
    Ok(url)
}

pub fn validate_source(text: &str) -> Result<()> {
    if address(text)?.query().is_some() {
        return Err("文档地址中的查询参数不能保存到项目".into());
    }
    Ok(())
}

fn loopback(url: &Url) -> bool {
    match url.host() {
        Some(url::Host::Domain(host)) => {
            let host = host.trim_end_matches('.');
            host == "localhost" || host.ends_with(".localhost")
        }
        Some(url::Host::Ipv4(ip)) => ip.is_loopback(),
        Some(url::Host::Ipv6(ip)) => std::net::IpAddr::V6(ip).to_canonical().is_loopback(),
        None => false,
    }
}

fn download(url: &Url) -> Result<Vec<u8>> {
    // Respect the developer's proxy and NO_PROXY settings. Never send a
    // loopback document URL to a proxy, even when NO_PROXY is unset.
    let mut config = ureq::Agent::config_builder();
    if loopback(url) {
        config = config.proxy(None);
    }
    let agent = config
        .max_redirects(0)
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(15)))
        .timeout_connect(Some(Duration::from_secs(5)))
        .build()
        .new_agent();
    let mut response = agent
        .get(url.as_str())
        .header(
            "Accept",
            "application/json, application/yaml, text/yaml, */*;q=0.5",
        )
        .header("Accept-Encoding", "identity")
        .header("Cache-Control", "no-cache")
        .call()
        .map_err(|e| match e {
            ureq::Error::Timeout(_) => "读取文档超时，请稍后重试",
            _ => "无法连接文档服务，请检查地址、网络和 HTTPS 证书",
        })?;
    let status = response.status();
    if status.is_redirection() {
        return Err("文档地址发生跳转，请输入最终 JSON 或 YAML 地址".into());
    }
    if !status.is_success() {
        return Err(format!("读取文档失败 · HTTP {}", status.as_u16()));
    }
    let mut bytes = Vec::new();
    response
        .body_mut()
        .as_reader()
        .take(LIMIT as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "接口文档读取不完整，请重试")?;
    Ok(bytes)
}

pub fn import(bytes: Vec<u8>, remote: bool) -> Result<Value> {
    let bytes = if remote {
        let source: Remote = serde_json::from_slice(&bytes).map_err(|_| "文档地址格式有误")?;
        download(&address(&source.url)?)?
    } else {
        bytes
    };
    if bytes.len() > LIMIT {
        return Err(TOO_LARGE.into());
    }
    let text = std::str::from_utf8(&bytes)
        .map_err(|_| "请选择 UTF-8 编码的 JSON 或 YAML 文档")?
        .trim_start_matches('\u{feff}');
    if text.trim().is_empty() || text.trim_start().starts_with('<') {
        return Err("请提供原始 JSON 或 YAML 文档，不能使用 Swagger UI 网页地址".into());
    }
    let (document, format) = match serde_json::from_str::<Value>(text) {
        Ok(doc) => (doc, "JSON"),
        Err(_) => (yaml(text)?, "YAML"),
    };
    if !document["paths"].is_object()
        || !(document["openapi"].is_string() || document["swagger"].is_string())
    {
        return Err("需要包含 paths 的 OpenAPI 或 Swagger 文档".into());
    }
    Ok(json!({"document":document,"format":format,"digest":super::store::hash(text)}))
}

pub(super) fn editor(bytes: Vec<u8>, remote: bool, nested: bool) -> Result<Value> {
    let result = import(bytes, remote)?;
    let parsed = super::contract::parse_with(&result["document"], &Default::default(), nested)?;
    Ok(
        json!({"groups":parsed.groups,"endpoints":super::dictionary::endpoints(&parsed.groups),"warnings":parsed.warnings,"format":result["format"],"digest":result["digest"]}),
    )
}

// Keep only the JSON data model. In particular status codes in a mapping are
// always keys, and quoted scalar values must retain their original type.
fn scalar(text: &str, style: ScalarStyle) -> Value {
    if style == ScalarStyle::Plain {
        match text {
            "" | "~" | "null" | "Null" | "NULL" => return Value::Null,
            "true" | "True" | "TRUE" => return Value::Bool(true),
            "false" | "False" | "FALSE" => return Value::Bool(false),
            _ => {
                if let Ok(n) = text.parse::<serde_json::Number>() {
                    return Value::Number(n);
                }
            }
        }
    }
    Value::String(text.into())
}

fn yaml(text: &str) -> Result<Value> {
    let mut stack: Vec<(Value, Option<String>)> = Vec::new();
    let mut root = None;
    // Consume parsing events rather than expanding anchors or invoking YAML
    // tag constructors. Limit both nesting and allocations before conversion.
    for (index, event) in Parser::new_from_str(text).enumerate() {
        let (event, span) = event.map_err(|e| {
            format!(
                "YAML 格式错误 · 第 {} 行，第 {} 列",
                e.marker().line(),
                e.marker().col() + 1
            )
        })?;
        let error = |msg: &str| format!("YAML 第 {} 行 · {msg}", span.start.line());
        if index >= 200_000 || stack.len() > 64 {
            return Err(error("文档过于复杂，请按资源拆分"));
        }
        let value = match event {
            Event::StreamStart | Event::StreamEnd | Event::DocumentEnd => continue,
            Event::DocumentStart(_) => {
                if root.is_some() {
                    return Err(error("仅支持单文档 YAML"));
                }
                continue;
            }
            Event::MappingStart(0, None) | Event::SequenceStart(0, None) => {
                let node = if matches!(event, Event::MappingStart(..)) {
                    json!({})
                } else {
                    json!([])
                };
                stack.push((node, None));
                continue;
            }
            Event::MappingEnd | Event::SequenceEnd => {
                let Some((node, None)) = stack.pop() else {
                    return Err(error("集合未闭合"));
                };
                node
            }
            Event::Scalar(text, style, 0, None) => {
                if let Some((Value::Object(map), key)) = stack.last_mut() {
                    if key.is_none() {
                        if text == "<<" || map.contains_key(text.as_ref()) {
                            return Err(error("存在重复键或合并键"));
                        }
                        *key = Some(text.into_owned());
                        continue;
                    }
                    if key.as_deref() == Some("swagger") && text == "2.0" {
                        json!("2.0")
                    } else {
                        scalar(&text, style)
                    }
                } else {
                    scalar(&text, style)
                }
            }
            _ => return Err(error("不支持锚点、别名和显式标签，请展开后导入")),
        };
        match stack.last_mut() {
            None => root = Some(value),
            Some((Value::Array(items), _)) => items.push(value),
            Some((Value::Object(map), key)) => {
                let name = key.take().ok_or_else(|| error("仅支持标量键"))?;
                map.insert(name, value);
            }
            _ => return Err(error("无效集合")),
        }
    }
    root.ok_or_else(|| "YAML 文档为空".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn yaml_scalars_preserve_types_and_response_keys() {
        let text = r#"---
swagger: 2.0
paths:
  /things:
    get:
      description: |
        Query things
        by name
      parameters:
        - {name: page, in: query, type: integer, required: false}
      responses:
        200:
          schema: {type: array, items: {$ref: '#/definitions/Thing'}}
definitions:
  Thing:
    type: object
    properties:
      name: {type: string, enum: ['false', '123', 'null']}
      scale: {type: number, minimum: -1.5, maximum: 5}
"#;
        let result = import(text.as_bytes().to_vec(), false).unwrap();
        assert_eq!(result["format"], "YAML");
        let doc = &result["document"];
        assert_eq!(doc["swagger"], "2.0");
        let get = &doc["paths"]["/things"]["get"];
        assert_eq!(get["parameters"][0]["required"], false);
        assert_eq!(
            get["responses"]["200"]["schema"]["items"]["$ref"],
            "#/definitions/Thing"
        );
        let fields = &doc["definitions"]["Thing"]["properties"];
        assert_eq!(fields["name"]["enum"], json!(["false", "123", "null"]));
        assert_eq!(fields["scale"]["minimum"], -1.5);
        let encoded = serde_json::to_vec(doc).unwrap();
        let parsed = import(encoded, false).unwrap();
        assert_eq!(parsed["format"], "JSON");
        assert_eq!(parsed["document"], *doc);
    }

    #[test]
    fn rejects_malformed_unbounded_and_unrelated_documents() {
        for text in [
            "<html>Swagger UI</html>",
            "{}",
            "openapi: 3.0.0\npaths: [",
            "swagger: '2.0'\npaths: {}\npaths: {}",
            "swagger: '2.0'\npaths: {}\n---\npaths: {}",
            "swagger: '2.0'\npaths: {}\nvalue: !external test",
            "swagger: '2.0'\npaths: {}\na: &model []\nb: *model",
        ] {
            assert!(import(text.as_bytes().to_vec(), false).is_err(), "{text}");
        }
        let nested = format!(
            "openapi: 3.1.0\npaths: {{}}\nx: {}{}",
            "[".repeat(80),
            "]".repeat(80)
        );
        assert!(import(nested.into_bytes(), false).is_err());
        assert!(import(vec![b' '; LIMIT + 1], false).is_err());
        assert!(import(vec![0xff], false).is_err());
    }

    #[test]
    fn local_document_hosts_are_always_direct() {
        for source in [
            "http://localhost:9000",
            "http://app.localhost.",
            "http://127.0.0.1",
            "http://[::1]",
            "http://[::ffff:127.0.0.1]",
        ] {
            assert!(loopback(&address(source).unwrap()));
        }
        assert!(!loopback(&address("https://api.example.test").unwrap()));
    }

    #[test]
    fn only_persist_document_locations_without_userinfo_or_query_strings() {
        for text in [
            "file:///spec.yaml",
            "data:application/json,{}",
            "https://user:pw@example.test/api",
            "http://example.test/api#detail",
            "https://example.test/spec?key=private",
        ] {
            assert!(validate_source(text).is_err());
        }
        assert!(validate_source("http://127.0.0.1:8080/api-docs").is_ok());
        assert!(validate_source("https://example.test/openapi.yaml").is_ok());
    }
}
