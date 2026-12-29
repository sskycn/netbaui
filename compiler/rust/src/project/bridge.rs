//! Private JSON-lines transport for the Node compatibility API and release scripts.
//! One worker holds the incremental graphs until their builders are disposed.
use super::{BuildRequest, Project, ProjectOptions, chunks, styles, transform};
use crate::{CompileResult, HtmlOptions, compile_html, html::Location};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    io::{self, BufRead, Write},
    path::PathBuf,
};

fn config(project: &Project) -> Value {
    let c = &project.config;
    let mut value = json!(c.settings);
    value["configFile"] = json!(c.file);
    value["src"] = json!(c.src);
    value["pages"] = json!(c.pages);
    value["outDir"] = json!(c.out);
    if let Some((entry, name)) = &c.single {
        value["single"] = json!(c.src.join(entry));
        value["name"] = json!(name);
    }
    value
}

// Inspect emitted HTML without applying authoring restrictions to native output.
// Component expansion can produce deeper trees than the source depth limit.
fn inspect(text: String, document: bool) -> CompileResult<Value> {
    use swc_html_ast::*;
    use swc_html_parser::{
        parse_file_as_document, parse_file_as_document_fragment, parser::ParserConfig,
    };
    fn tree(children: Vec<Child>) -> Value {
        Value::Array(children.into_iter().map(|child|match child{
            Child::Text(t)=>json!({"text":t.data.as_ref()}),
            Child::Comment(t)=>json!({"comment":t.data.as_ref()}),
            Child::DocumentType(t)=>json!({"doctype":t.name.as_deref(),"system":t.system_id.as_deref(),"public":t.public_id.as_deref()}),
            Child::Element(e)=>{
                let attrs:Vec<_>=e.attributes.iter().map(|a|json!({"name":a.name.as_ref(),"prefix":a.prefix.as_deref(),"value":a.value.as_deref().unwrap_or("")})).collect();
                let mut node=json!({"tagName":e.tag_name.as_ref(),"namespace":format!("{:?}",e.namespace),"attrs":attrs});
                node["childNodes"]=tree(e.content.map_or(e.children,|c|c.children));
                node
            }
        }).collect())
    }
    let cm = swc_common::SourceMap::default();
    let file = cm.new_source_file(swc_common::FileName::Anon.into(), text);
    let config = ParserConfig {
        scripting_enabled: true,
        ..Default::default()
    };
    let mut errors = vec![];
    let children = if document {
        parse_file_as_document(&file, config, &mut errors).map(|d| d.children)
    } else {
        let context = Element {
            span: swc_common::DUMMY_SP,
            tag_name: "template".into(),
            namespace: Namespace::HTML,
            attributes: vec![],
            children: vec![],
            content: None,
            is_self_closing: false,
        };
        parse_file_as_document_fragment(
            &file,
            &context,
            DocumentMode::NoQuirks,
            None,
            config,
            &mut errors,
        )
        .map(|d| d.children)
    }
    .map_err(|e| Location::project().error("NB1004", e.message()))?;
    let mut root = json!({});
    root["childNodes"] = tree(children);
    Ok(root)
}

fn request(mut req: Value, projects: &mut HashMap<u64, Project>) -> CompileResult<Value> {
    let at = Location::project();
    let invalid = |e: serde_json::Error| at.error("NB5002", e.to_string());
    let id = req["id"].as_u64().unwrap_or_default();
    let text = req["source"].as_str().unwrap_or_default().to_owned();
    match req["op"].as_str().unwrap_or_default() {
        "html" => {
            let settings: HtmlOptions =
                serde_json::from_value(req["settings"].take()).map_err(invalid)?;
            let page = compile_html(&text, &settings)?;
            Ok(json!(page))
        }
        "parse" => inspect(text, req["document"] == true),
        "css" => {
            let name = req["filename"].as_str().unwrap_or("input.css");
            let source = if req["core"] == true {
                styles::all_sources()
            } else {
                text
            };
            transform::distribution_css(&transform::location(name, &source), req["lint"] == true)
        }
        "bundle" => chunks::distribution(
            PathBuf::from(req["cwd"].as_str().unwrap_or(".")),
            req["entry"].as_str().map(str::to_owned),
            text,
        )
        .map(|bundle| json!(bundle))
        .map_err(|e| at.error("NB2005", e)),
        "dispose" => {
            projects.remove(&id);
            Ok(Value::Null)
        }
        "config" | "build" => {
            let options: ProjectOptions =
                serde_json::from_value(req["settings"].take()).map_err(invalid)?;
            if req["op"] == "config" {
                return Ok(config(&Project::open(options)?));
            }
            let project = match projects.entry(id) {
                std::collections::hash_map::Entry::Occupied(e) => e.into_mut(),
                std::collections::hash_map::Entry::Vacant(e) => e.insert(Project::open(options)?),
            };
            let request = if req["check"] == true {
                BuildRequest::Check
            } else if req["changes"].is_array() {
                BuildRequest::Changed(
                    serde_json::from_value(req["changes"].take()).map_err(invalid)?,
                )
            } else {
                BuildRequest::Full
            };
            let report = project.build(request);
            let graph = &project.graph;
            let stats = json!({"sources":graph.users.len(),"resources":graph.resources.len(),
                "pages":graph.pages.len(),"edges":graph.users.values().map(|s|s.len()).sum::<usize>(),
                "outputs":graph.published.verified.len()});
            Ok(json!({"config":config(project),"stats":stats,"report":report}))
        }
        _ => Err(at.error("NB5002", "Invalid compiler request")),
    }
}

#[doc(hidden)]
pub fn run_bridge() -> Result<(), String> {
    let mut projects = HashMap::new();
    let mut output = io::stdout().lock();
    for line in io::stdin().lock().lines() {
        let input =
            serde_json::from_str(&line.map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        serde_json::to_writer(&mut output, &request(input, &mut projects))
            .map_err(|e| e.to_string())?;
        writeln!(output)
            .and_then(|_| output.flush())
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
