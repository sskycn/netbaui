//! Link only the modules already resolved and transformed by the asset pipeline.
use super::{File, Files, Module, PageRecord, paths};
use crate::{CompileResult, html::Location};
use indexmap::{IndexMap, IndexSet};
use rolldown::{
    Bundler, BundlerOptions, CommentsOptions, ExperimentalOptions, InputItem, OutputFormat,
    Platform, PreserveEntrySignatures, RawMinifyOptions, SanitizeFilename, TsConfig,
    plugin::{
        HookLoadArgs, HookLoadOutput, HookLoadReturn, HookResolveIdArgs, HookResolveIdOutput,
        HookResolveIdReturn, HookUsage, Plugin, PluginContext, SharedLoadPluginContext,
    },
};
use rolldown_common::{ModuleType, Output};
use std::{borrow::Cow, collections::HashMap, io, rc::Rc, thread};

const PREFIX: &str = "\0netbaui/";

// The virtual IDs and entry filenames are URL-encoded so imports between entries
// work even for logical file names containing spaces, '#' or literal percent signs.
#[derive(Debug)]
struct Modules(HashMap<String, String>);

impl Plugin for Modules {
    fn name(&self) -> Cow<'static, str> {
        "netbaui-modules".into()
    }

    fn register_hook_usage(&self) -> HookUsage {
        HookUsage::ResolveId | HookUsage::Load
    }

    async fn resolve_id(
        &self,
        _ctx: &PluginContext,
        args: &HookResolveIdArgs<'_>,
    ) -> HookResolveIdReturn {
        let raw = args.specifier;
        let key = if let Some(from) = args.importer {
            if paths::external(raw) {
                return Ok(Some(HookResolveIdOutput {
                    external: Some(true.into()),
                    normalize_external_id: Some(false),
                    ..HookResolveIdOutput::from_id(raw)
                }));
            }
            let from = from
                .strip_prefix(PREFIX)
                .ok_or_else(|| io::Error::other("Unknown importer"))?;
            let from = percent_encoding::percent_decode_str(from).decode_utf8()?;
            let name = paths::dependency(&from, raw, &Location::project())
                .map_err(|e| io::Error::other(e.to_string()))?;
            paths::url("", &name, "")
        } else {
            raw.to_owned()
        };
        if !self.0.contains_key(&key) {
            return Err(io::Error::other(format!("Missing resolved module {key}")).into());
        }
        Ok(Some(HookResolveIdOutput::from_id(format!("{PREFIX}{key}"))))
    }

    async fn load(&self, _ctx: SharedLoadPluginContext, args: &HookLoadArgs<'_>) -> HookLoadReturn {
        let code = args
            .id
            .strip_prefix(PREFIX)
            .and_then(|key| self.0.get(key))
            .ok_or_else(|| io::Error::other("Unknown module"))?;
        Ok(Some(HookLoadOutput {
            code: code.as_str().into(),
            module_type: Some(ModuleType::Js),
            ..Default::default()
        }))
    }
}

async fn bundle(
    modules: Modules,
    input: Vec<InputItem>,
    minify: bool,
) -> Result<Vec<Output>, String> {
    let options = BundlerOptions {
        input: Some(input),
        tsconfig: Some(TsConfig::Auto(false)),
        platform: Some(Platform::Browser),
        format: Some(OutputFormat::Esm),
        preserve_entry_signatures: Some(PreserveEntrySignatures::Strict),
        strict_execution_order: Some(true),
        // Defer only modules that need a wrapper to maintain evaluation order.
        experimental: minify.then_some(ExperimentalOptions {
            on_demand_wrapping: Some(true),
            ..Default::default()
        }),
        comments: minify.then_some(CommentsOptions {
            legal: true,
            annotation: false,
            jsdoc: false,
        }),
        entry_filenames: Some("[name].js".to_owned().into()),
        chunk_filenames: Some(
            if minify {
                "_netba/chunks/[hash].js"
            } else {
                "_netba/chunks/chunk-[hash].js"
            }
            .to_owned()
            .into(),
        ),
        sanitize_filename: Some(SanitizeFilename::Boolean(false)),
        minify: Some(RawMinifyOptions::Bool(minify)),
        ..Default::default()
    };
    let mut bundler = Bundler::with_plugins(options, vec![Plugin::new_shared(modules)])
        .map_err(|e| e.to_string())?;
    let result = bundler.generate().await;
    bundler.close().await.map_err(|e| e.to_string())?;
    result.map(|out| out.assets).map_err(|e| e.to_string())
}

// Project::build is synchronous and may itself be called inside an async application.
fn link(modules: Modules, input: Vec<InputItem>, minify: bool) -> Result<Vec<Output>, String> {
    thread::Builder::new()
        .spawn(move || {
            tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .build()
                .map_err(|e| e.to_string())?
                .block_on(bundle(modules, input, minify))
        })
        .map_err(|e| e.to_string())?
        .join()
        .map_err(|_| "Failed to link ES modules".to_owned())?
}

#[derive(PartialEq)]
struct Inputs {
    entries: Vec<String>,
    modules: HashMap<String, Rc<[u8]>>,
    minify: bool,
}

pub(super) struct Bundle {
    inputs: Inputs,
    files: Files,
    edges: HashMap<String, Vec<String>>,
}

fn render(inputs: Inputs) -> CompileResult<Bundle> {
    let at = Location::project();
    let mut modules = HashMap::new();
    for (name, bytes) in &inputs.modules {
        let code = str::from_utf8(bytes).map_err(|e| at.error("NB2005", e.to_string()))?;
        modules.insert(paths::url("", name, ""), code.to_owned());
    }
    let names: IndexMap<_, _> = inputs
        .entries
        .iter()
        .map(|name| (paths::url("", name, ""), name.clone()))
        .collect();
    let input = names
        .keys()
        .map(|key| InputItem {
            name: key.strip_suffix(".js").map(str::to_owned),
            import: key.clone(),
        })
        .collect();
    let output = link(Modules(modules), input, inputs.minify)
        .map_err(|e| at.error("NB2005", e.replace(r"\0netbaui/", "")))?;
    let logical = |path: &str| names.get(path).cloned().unwrap_or_else(|| path.to_owned());
    let mut edges = HashMap::new();
    let mut files = Files::new();
    for asset in output {
        let Output::Chunk(chunk) = asset else {
            return Err(at.error("NB2005", "Unexpected non-JavaScript output"));
        };
        let imports: Vec<_> = chunk
            .imports
            .iter()
            .chain(&chunk.dynamic_imports)
            .filter(|path| !paths::external(path))
            .map(|path| logical(path))
            .collect();
        let name = logical(&chunk.filename);
        let file = File::new(format!("chunk:{name}"), chunk.code.as_bytes());
        if files.insert(name.clone(), file).is_some() {
            return Err(at.error("NB5001", format!("Chunk collision {name}")));
        }
        edges.insert(name, imports);
    }
    Ok(Bundle {
        inputs,
        files,
        edges,
    })
}

pub(super) fn split(
    files: &mut Files,
    pages: &mut [PageRecord],
    scripts: &[IndexSet<String>],
    minify: bool,
    previous: Option<&Rc<Bundle>>,
) -> CompileResult<Option<Rc<Bundle>>> {
    if scripts.iter().all(IndexSet::is_empty) {
        return Ok(None);
    }
    let at = Location::project();
    let mut modules = HashMap::new();
    for (name, file) in files.iter().filter(|(_, f)| f.module.is_some()) {
        // Recheck URL-sensitive edges even if minification removed the import.
        if !name.ends_with(".js")
            || file.module == Some(Module::Preserve)
            || str::from_utf8(&file.data).is_ok_and(|code| code.contains("import.meta"))
        {
            return Ok(None);
        }
        modules.insert(name.clone(), file.data.clone());
    }
    let mut entries: Vec<_> = scripts.iter().flatten().cloned().collect();
    super::unique(&mut entries);
    let inputs = Inputs {
        entries,
        modules,
        minify,
    };
    let bundle = match previous {
        Some(last) if last.inputs == inputs => last.clone(),
        _ => Rc::new(render(inputs)?),
    };

    // Keep the cached pages modular. Their shared chunks can change even when
    // only another page was rebuilt or removed.
    for (page, roots) in pages.iter_mut().zip(scripts) {
        let mut pending: Vec<_> = roots
            .iter()
            .rev()
            .map(|name| (name.clone(), page.assets[name].clone()))
            .collect();
        page.assets.retain(|name, _| files[name].module.is_none());
        while let Some((name, why)) = pending.pop() {
            if page.assets.contains_key(&name) {
                continue;
            }
            let imports = bundle
                .edges
                .get(&name)
                .ok_or_else(|| at.error("NB2005", format!("Missing bundled entry {name}")))?;
            for path in imports.iter().rev() {
                // An entry can now import another entry directly (e.g. page
                // options). Visit it as a root to keep its public asset reason.
                if !roots.contains(path) {
                    pending.push((path.clone(), format!("shared import of {name}")));
                }
            }
            page.assets.insert(name, why);
        }
    }
    files.retain(|_, f| f.module.is_none());
    for (name, file) in &bundle.files {
        if files.insert(name.clone(), file.clone()).is_some() {
            return Err(at.error("NB5001", format!("Chunk collision {name}")));
        }
    }
    Ok(Some(bundle))
}
