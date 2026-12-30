//! A closed-world linker for the native ES modules used by NetbaUI. There is no
//! runtime loader. Unsupported graphs retain their original browser boundaries.
use super::{File, Files, PageRecord, constants, paths, transform};
use crate::{CompileResult, html::Location};
use indexmap::{IndexMap, IndexSet};
use std::{
    collections::{BTreeSet, HashMap, HashSet},
    path::PathBuf,
    rc::Rc,
};
use swc_atoms::Atom;
use swc_common::{DUMMY_SP as SP, GLOBALS, Globals, Mark};
use swc_ecma_ast::*;
use swc_ecma_transforms_base::{
    hygiene::{hygiene, rename},
    resolver,
};
use swc_ecma_visit::{Visit, VisitMut, VisitMutWith, VisitWith};

#[derive(Clone, PartialEq, serde::Serialize)]
struct Inputs {
    entries: Vec<String>,
    // Entry sets that actually load together. A change in page composition can
    // affect chunk placement without changing a single script.
    pages: Vec<Vec<usize>>,
    modules: IndexMap<String, String>,
    #[serde(skip_serializing_if = "BTreeSet::is_empty")]
    boundaries: BTreeSet<String>,
    minify: bool,
}

pub(super) struct Bundle {
    inputs: Inputs,
    files: Files,
    edges: HashMap<String, Imports>,
    emitted: HashMap<usize, Rc<Emitted>>,
}

#[derive(Clone, serde::Serialize, serde::Deserialize)]
struct Imports {
    names: Vec<String>,
    // Only the leading static imports block evaluation. Leave import() lazy.
    eager: usize,
}

// Linked files stay in the owned output. Keep only adjacency and digests
// in the journal. The ordered inputs include co-loading groups and URLs.
#[derive(serde::Serialize, serde::Deserialize)]
pub(super) struct Linked {
    key: String,
    edges: Vec<(String, Imports)>,
}

impl Linked {
    pub(super) fn save(bundle: &Bundle) -> Self {
        Self {
            key: super::digest(&serde_json::to_vec(&bundle.inputs).unwrap()),
            edges: bundle
                .files
                .keys()
                .map(|name| (name.clone(), bundle.edges[name].clone()))
                .collect(),
        }
    }

    fn restore(&self, inputs: &Inputs, disk: &super::restart::Saved) -> Option<Rc<Bundle>> {
        if self.key != super::digest(&serde_json::to_vec(inputs).ok()?) {
            return None;
        }
        let mut files = Files::new();
        let mut edges = HashMap::new();
        for (name, imports) in &self.edges {
            if imports.eager > imports.names.len() || files.contains_key(name) {
                return None;
            }
            let bytes = disk.read(name)?;
            files.insert(name.clone(), File::new(format!("chunk:{name}"), bytes));
            edges.insert(name.clone(), imports.clone());
        }
        if inputs
            .entries
            .iter()
            .chain(edges.values().flat_map(|i| &i.names))
            .any(|n| !files.contains_key(n))
        {
            return None;
        }
        Some(Rc::new(Bundle {
            inputs: inputs.clone(),
            files,
            edges,
            emitted: HashMap::new(),
        }))
    }
}

impl Bundle {
    pub(super) fn hints(&self, roots: &IndexSet<String>) -> Vec<&str> {
        let mut pending: Vec<_> = roots.iter().rev().map(String::as_str).collect();
        let mut visited = HashSet::new();
        let mut hints = vec![];
        while let Some(name) = pending.pop() {
            if !visited.insert(name) {
                continue;
            }
            let Some((path, edges)) = self.edges.get_key_value(name) else {
                continue;
            };
            if !roots.contains(name)
                && path.starts_with("_netba/c/")
                && self.files[path].data.len() >= 2048
            {
                hints.push(path.as_str());
            }
            pending.extend(edges.names[..edges.eager].iter().rev().map(String::as_str));
        }
        hints
    }
}

// Keep the linked input (including final URLs, hygiene and export
// bindings) instead of cloning a second SWC tree for every watched chunk.
// Never cache lazy edges that still need the post-minification scan.
struct Emitted {
    linked: String,
    members: Vec<usize>,
    entry: Option<String>,
    root: bool,
    aliases: HashMap<Atom, Atom>,
    path: String,
}

#[derive(Default)]
struct Unit {
    deps: IndexMap<String, usize>,
    lazy: IndexMap<String, usize>,
    exports: IndexMap<Atom, Id>,
}

#[derive(Default)]
struct Chunk {
    bytes: usize,
    members: Vec<usize>,
    // Preserve dependency order including side-effect-only imports.
    imports: IndexMap<usize, IndexMap<Id, Atom>>,
    exports: IndexMap<Atom, Id>,
    body: Vec<Vec<ModuleItem>>,
    entry: Option<String>,
    root: bool,
    names: HashMap<Atom, Atom>,
}

impl Chunk {
    // Private namespaces are never observable. When SWC leaves a single
    // named export list, publish its short locals directly. Consumers are
    // emitted after their dependencies and can import the final names.
    fn shorthand(&mut self, program: &mut Program) {
        let Program::Module(module) = program else {
            return;
        };
        let Some(ModuleItem::ModuleDecl(ModuleDecl::ExportNamed(list))) = module.body.last_mut()
        else {
            return;
        };
        if list.src.is_some() || list.specifiers.len() != self.exports.len() {
            return;
        }
        let mut names = HashMap::new();
        let mut locals = HashSet::new();
        for s in &list.specifiers {
            let ExportSpecifier::Named(ExportNamedSpecifier {
                orig: ModuleExportName::Ident(local),
                exported,
                ..
            }) = s
            else {
                return;
            };
            let name = match exported {
                Some(ModuleExportName::Ident(id)) => &id.sym,
                None => &local.sym,
                _ => return,
            };
            if local.sym.len() > 2 || !locals.insert(&local.sym) || !self.exports.contains_key(name)
            {
                return;
            }
            names.insert(name.clone(), local.sym.clone());
        }
        self.names = names;
        for s in &mut list.specifiers {
            if let ExportSpecifier::Named(named) = s {
                named.exported = None;
            }
        }
    }

    fn private_export(&mut self, id: &Id) -> Atom {
        debug_assert!(!self.root);
        if let Some((name, _)) = self.exports.iter().find(|(_, v)| *v == id) {
            return name.clone();
        }
        let name: Atom = short(self.exports.len()).into();
        self.exports.insert(name.clone(), id.clone());
        name
    }
}

struct Plan {
    constants: usize,
    effects: Vec<bool>,
    units: Vec<Unit>,
    chunks: Vec<Chunk>,
    owner: Vec<usize>,
}

// A depth-first trace is the evaluation order of an acyclic synchronous ESM
// entry. Keep two files together only if they are consecutive in every trace
// that contains either. This also splits side effects that precede a shared
// dependency on one page but follow it on another.
fn trace(start: usize, deps: &[Vec<usize>]) -> Option<Vec<usize>> {
    let mut done = HashSet::new();
    let mut active = HashSet::new();
    let mut pending = vec![(start, false)];
    let mut order = vec![];
    while let Some((i, finish)) = pending.pop() {
        if finish {
            active.remove(&i);
            done.insert(i);
            order.push(i);
        } else if !done.contains(&i) {
            if !active.insert(i) {
                return None;
            }
            pending.push((i, true));
            pending.extend(deps[i].iter().rev().map(|&n| (n, false)));
        }
    }
    Some(order)
}

fn specifier(s: &Str) -> &str {
    s.value.as_str().expect("checked Unicode import")
}

pub(super) fn source(decl: &ModuleDecl) -> Option<&Str> {
    match decl {
        ModuleDecl::Import(i) => Some(&i.src),
        ModuleDecl::ExportNamed(e) => e.src.as_deref(),
        ModuleDecl::ExportAll(e) => Some(&e.src),
        _ => None,
    }
}

// Only move declarations whose evaluation cannot call user code or read an
// uninitialized binding. Allocation stays within the same entry set.
fn inert(module: &Module) -> bool {
    fn literal(e: &Expr) -> bool {
        match e {
            Expr::Lit(_) | Expr::Arrow(_) | Expr::Fn(_) => true,
            Expr::Tpl(_)|Expr::Bin(_)|Expr::Cond(_)|Expr::Unary(_)=> constants::value(e,&HashMap::new()).is_some(),
            Expr::Array(a) => a.elems.iter().flatten().all(|v| v.spread.is_none() && literal(&v.expr)),
            Expr::Object(o) => o.props.iter().all(|p| matches!(p, PropOrSpread::Prop(p)
                if matches!(p.as_ref(),Prop::KeyValue(kv) if !matches!(kv.key, PropName::Computed(_)) && literal(&kv.value)))),
            _ => false,
        }
    }
    module.body.iter().all(|item| {
        let decl = match item {
            ModuleItem::ModuleDecl(
                ModuleDecl::Import(_) | ModuleDecl::ExportAll(_) | ModuleDecl::ExportNamed(_),
            ) => return true,
            ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(e)) => &e.decl,
            ModuleItem::Stmt(Stmt::Decl(d)) => d,
            _ => return false,
        };
        match decl {
            Decl::Fn(_) => true,
            Decl::Var(v) => v
                .decls
                .iter()
                .all(|d| matches!(d.name, Pat::Ident(_)) && d.init.as_deref().is_none_or(literal)),
            _ => false,
        }
    })
}

// Assigning to an imported binding must still throw, even when its exporter
// uses let. Be conservative about destructuring and loop assignment targets.
#[derive(Default)]
struct Writes {
    targets: HashSet<Id>,
    left: bool,
}
impl Visit for Writes {
    fn visit_ident(&mut self, id: &Ident) {
        if self.left {
            self.targets.insert(id.to_id());
        }
    }
    // The receiver and computed key of a property write are reads. Still
    // descend so a nested assignment or update can re-enter write mode.
    fn visit_member_expr(&mut self, member: &MemberExpr) {
        let prev = std::mem::take(&mut self.left);
        member.visit_children_with(self);
        self.left = prev;
    }
    fn visit_assign_target(&mut self, t: &AssignTarget) {
        let prev = std::mem::replace(&mut self.left, true);
        t.visit_children_with(self);
        self.left = prev;
    }
    fn visit_update_expr(&mut self, e: &UpdateExpr) {
        let prev = std::mem::replace(&mut self.left, true);
        e.visit_children_with(self);
        self.left = prev;
    }
    fn visit_for_head(&mut self, head: &ForHead) {
        let prev = std::mem::replace(&mut self.left, true);
        head.visit_children_with(self);
        self.left = prev;
    }
}

// Expand intra-chunk edges at the position of the original import. Appending
// all dependencies in declaration-body order can run a sibling too early.
fn frontier(members: &[usize], owner: &[usize], deps: &[Vec<usize>]) -> IndexSet<usize> {
    let mut result = IndexSet::new();
    let mut visited = HashSet::new();
    let mut pending = vec![];
    let internal: HashSet<_> = members
        .iter()
        .flat_map(|&i| deps[i].iter().copied())
        .collect();
    for &start in members.iter().filter(|m| !internal.contains(m)) {
        pending.push(start);
        while let Some(i) = pending.pop() {
            if owner[i] != owner[start] {
                result.insert(owner[i]);
            } else if visited.insert(i) {
                pending.extend(deps[i].iter().rev());
            }
        }
    }
    result
}

// Group by identical sets of consumers. Reject a merge if it changes any
// observable evaluation order, including that of dependencies of a sibling.
fn coalesce(
    visible: &[bool],
    traces: &[Vec<usize>],
    deps: &[Vec<usize>],
    initial: Vec<Vec<usize>>,
    visits: &[Vec<usize>],
    roots: &IndexSet<usize>,
) -> Option<Vec<Vec<usize>>> {
    let mut users = vec![Vec::new(); visible.len()];
    for (root, order) in traces.iter().enumerate() {
        for &i in order {
            users[i].push(root);
        }
    }
    let check = |groups: &[Vec<usize>]| -> Option<Vec<usize>> {
        let mut group = vec![0; visible.len()];
        for (j, members) in groups.iter().enumerate() {
            for &i in members {
                group[i] = j;
            }
        }
        let mut links: Vec<Vec<_>> = groups
            .iter()
            .map(|g| frontier(g, &group, deps).into_iter().collect())
            .collect();
        for order in traces {
            let bundled = trace(group[*order.last()?], &links)?;
            if !bundled
                .iter()
                .flat_map(|&j| groups[j].iter())
                .filter(|&&i| visible[i])
                .eq(order.iter().filter(|&&i| visible[i]))
            {
                return None;
            }
        }
        links.push((0..groups.len()).collect());
        let mut order = trace(groups.len(), &links)?;
        order.pop();
        Some(order)
    };
    let mut groups = initial;
    let mut order = if let Some(order) = check(&groups) {
        order
    } else {
        groups = groups.into_iter().flatten().map(|m| vec![m]).collect();
        check(&groups)?
    };
    let mut buckets = IndexMap::<&[usize], Vec<usize>>::new();
    for (i, g) in groups.iter().enumerate() {
        buckets.entry(&users[g[0]]).or_default().push(i);
    }
    let mut position = vec![0; visible.len()];
    for (j, &m) in groups.iter().flatten().enumerate() {
        position[m] = j;
    }
    let mut combine = |groups: &mut Vec<Vec<usize>>, parts: &[usize]| {
        let mut candidate = groups.clone();
        for &j in &parts[1..] {
            let members = std::mem::take(&mut candidate[j]);
            candidate[parts[0]].extend(members);
        }
        candidate[parts[0]].sort_unstable_by_key(|&m| position[m]);
        if let Some(next) = check(&candidate) {
            *groups = candidate;
            order = next;
            return true;
        }
        false
    };
    for parts in buckets.values().filter(|parts| parts.len() > 1) {
        if !combine(&mut groups, parts) && parts.len() > 2 {
            // A single ordering barrier need not strand every other small
            // shared dependency. Work backwards to extend a legal suffix.
            for pair in parts.windows(2).rev() {
                combine(&mut groups, pair);
            }
        }
    }
    // Different roots on the same pages can use the same private helpers.
    // Keep public namespaces separate and recheck every root's side effects.
    if !visits.is_empty() {
        let mut coverage = vec![vec![]; visible.len()];
        for (page, entries) in visits.iter().enumerate() {
            for &root in entries {
                for &m in &traces[root] {
                    if coverage[m].last() != Some(&page) {
                        coverage[m].push(page);
                    }
                }
            }
        }
        let mut by_page = IndexMap::<&[usize], Vec<usize>>::new();
        for (j, members) in groups.iter().enumerate() {
            if !members.is_empty() && members.iter().all(|&i| !roots.contains(&i) && !visible[i]) {
                by_page.entry(&coverage[members[0]]).or_default().push(j);
            }
        }
        for parts in by_page.values().filter(|parts| parts.len() > 1) {
            combine(&mut groups, parts);
        }
    }
    Some(
        order
            .into_iter()
            .map(|j| std::mem::take(&mut groups[j]))
            .filter(|g| !g.is_empty())
            .collect(),
    )
}

impl Plan {
    fn new(files: &Files, entries: &[String], pages: &[Vec<usize>]) -> Option<Self> {
        let mut units = vec![];
        let mut roots = IndexSet::new();
        for path in entries {
            roots.insert(files.get_index_of(path)?);
        }
        for (path, file) in files {
            let script = file.module.as_ref()?;
            if script.preserve
                || !path.ends_with(".js")
                || script.tree.shebang.is_some()
                || swc_ecma_utils::contains_top_level_await(&script.tree)
            {
                return None;
            }
            let mut unit = Unit::default();
            let lookup = |raw: &str| {
                if let Some(n) = script.edges.get(raw) {
                    return files.get_index_of(n);
                }
                if paths::external(raw) {
                    return None;
                }
                let name = paths::dependency(path, raw, &Location::project()).ok()?;
                files.get_index_of(&name)
            };
            for item in &script.tree.body {
                let ModuleItem::ModuleDecl(decl) = item else {
                    continue;
                };
                match decl {
                    ModuleDecl::Import(i)
                        if i.with.is_some()
                            || i.specifiers
                                .iter()
                                .any(|s| matches!(s, ImportSpecifier::Namespace(_))) =>
                    {
                        return None;
                    }
                    ModuleDecl::ExportNamed(e)
                        if e.with.is_some()
                            || e.specifiers
                                .iter()
                                .any(|s| !matches!(s, ExportSpecifier::Named(_))) =>
                    {
                        return None;
                    }
                    ModuleDecl::ExportAll(e) if e.with.is_some() => return None,
                    _ => {}
                }
                if let Some(s) = source(decl) {
                    let raw = specifier(s);
                    unit.deps.insert(raw.into(), lookup(raw)?);
                }
            }
            for raw in &script.lazy {
                let dep = lookup(raw)?;
                unit.lazy.insert(raw.clone(), dep);
                roots.insert(dep);
            }
            units.push(unit);
        }
        let deps: Vec<Vec<_>> = units
            .iter()
            .map(|u| u.deps.values().copied().collect())
            .collect();
        let mut before = HashMap::new();
        let mut after = HashMap::new();
        let mut sequence = IndexSet::new();
        let traces: Vec<_> = roots
            .iter()
            .map(|&root| trace(root, &deps))
            .collect::<Option<_>>()?;
        for order in &traces {
            for (j, &i) in order.iter().enumerate() {
                sequence.insert(i);
                for (map, neighbor) in [
                    (&mut before, j.checked_sub(1).map(|k| order[k])),
                    (&mut after, order.get(j + 1).copied()),
                ] {
                    let old = map.entry(i).or_insert(neighbor);
                    if *old != neighbor {
                        *old = None;
                    }
                }
            }
        }
        if sequence.len() != files.len() {
            return None;
        }
        let effects: Vec<_> = files
            .values()
            .map(|f| !inert(&f.module.as_ref().unwrap().tree))
            .collect();
        let groups = {
            let mut groups = Vec::<Vec<usize>>::new();
            for i in sequence {
                if !before[&i].is_some_and(|prev| after[&prev] == Some(i) && !roots.contains(&prev))
                {
                    groups.push(vec![]);
                }
                groups.last_mut().unwrap().push(i);
            }
            let mut visits = pages.to_vec();
            if !pages.is_empty() {
                // Lazy boundaries are independent visits, including those
                // that happen to be public entries on some other page.
                let lazy: IndexSet<_> = units.iter().flat_map(|u| u.lazy.values()).collect();
                visits.extend(
                    lazy.into_iter()
                        .map(|i| vec![roots.get_index_of(i).unwrap()]),
                );
            }
            coalesce(&effects, &traces, &deps, groups, &visits, &roots)?
        };
        let mut chunks = Vec::<Chunk>::new();
        let mut owner = vec![0; files.len()];
        for members in groups {
            for &i in &members {
                owner[i] = chunks.len();
            }
            let last = *members.last()?;
            let (name, _) = files.get_index(last)?;
            chunks.push(Chunk {
                bytes: members.iter().map(|&m| files[m].data.len()).sum(),
                members,
                root: roots.contains(&last),
                entry: entries.contains(name).then(|| name.clone()),
                ..Default::default()
            });
        }
        for chunk in &mut chunks {
            for dep in frontier(&chunk.members, &owner, &deps) {
                chunk.imports.entry(dep).or_default();
            }
        }
        // An entry's namespace is public. A different module cannot reach a
        // private binding by importing it from that entry's URL.
        for (i, edges) in deps.iter().enumerate() {
            for &j in edges {
                if owner[i] != owner[j] && chunks[owner[j]].root && !roots.contains(&j) {
                    return None;
                }
            }
        }
        Some(Self {
            constants: 0,
            effects,
            units,
            chunks,
            owner,
        })
    }

    // Re-use the same resolved Id for every reference to a live binding, even
    // across re-export chains. Never snapshot a mutable export into a const.
    fn binding(&mut self, to: usize, dep: usize, key: &Atom) -> CompileResult<Id> {
        let id = self.units[dep]
            .exports
            .get(key)
            .ok_or_else(|| {
                Location::project().error("NB2005", format!("No matching export for {key}"))
            })?
            .clone();
        let from = self.owner[dep];
        if from != to {
            let chunk = &mut self.chunks[from];
            let alias = if chunk.root {
                key.clone()
            } else {
                chunk.private_export(&id)
            };
            self.chunks[to]
                .imports
                .entry(from)
                .or_default()
                .insert(id.clone(), alias);
        }
        Ok(id)
    }

    fn link(
        &mut self,
        files: &Files,
        optimize: bool,
        unresolved: Mark,
        mut resolved: HashMap<String, Module>,
    ) -> CompileResult<bool> {
        let mut values = constants::Facts::default();
        for group in 0..self.chunks.len() {
            for i in self.chunks[group].members.clone() {
                let (path, file) = files.get_index(i).unwrap();
                let mut tree = resolved.remove(path).unwrap_or_else(|| {
                    let mut tree = file.module.as_ref().unwrap().tree.clone();
                    tree.visit_mut_with(&mut resolver(unresolved, Mark::new(), false));
                    tree
                });
                let deps = self.units[i].deps.clone();
                let mut aliases = HashMap::<Id, Id, _>::default();
                // Collect all imports first. Export lists may precede imports.
                for item in &tree.body {
                    let ModuleItem::ModuleDecl(ModuleDecl::Import(import)) = item else {
                        continue;
                    };
                    let dep = deps[specifier(&import.src)];
                    for spec in &import.specifiers {
                        let (local, name) = match spec {
                            ImportSpecifier::Named(n) => (
                                &n.local,
                                match &n.imported {
                                    Some(ModuleExportName::Ident(id)) => id.sym.clone(),
                                    None => n.local.sym.clone(),
                                    _ => return Ok(false),
                                },
                            ),
                            ImportSpecifier::Default(d) => (&d.local, "default".into()),
                            _ => return Ok(false),
                        };
                        let id = self.binding(group, dep, &name)?;
                        aliases.insert(local.to_id(), id);
                    }
                }
                if !aliases.is_empty() {
                    let mut writes = Writes::default();
                    tree.visit_with(&mut writes);
                    if aliases.keys().any(|id| writes.targets.contains(id)) {
                        return Ok(false);
                    }
                }
                let mut body = vec![];
                let mut exports = IndexMap::new();
                for item in tree.body {
                    let decl = match item {
                        ModuleItem::Stmt(s) => {
                            body.push(ModuleItem::Stmt(s));
                            continue;
                        }
                        ModuleItem::ModuleDecl(d) => d,
                    };
                    match decl {
                        ModuleDecl::Import(_) => {}
                        ModuleDecl::ExportDecl(d) => {
                            match &d.decl {
                                Decl::Fn(f) => {
                                    exports.insert(f.ident.sym.clone(), f.ident.to_id());
                                }
                                Decl::Class(c) => {
                                    exports.insert(c.ident.sym.clone(), c.ident.to_id());
                                }
                                Decl::Var(v) => {
                                    for var in &v.decls {
                                        for id in swc_ecma_utils::find_pat_ids::<_, Id>(&var.name) {
                                            exports.insert(id.0.clone(), id);
                                        }
                                    }
                                }
                                _ => return Ok(false),
                            }
                            body.push(Stmt::Decl(d.decl).into());
                        }
                        ModuleDecl::ExportNamed(e) => {
                            for spec in e.specifiers {
                                let ExportSpecifier::Named(n) = spec else {
                                    return Ok(false);
                                };
                                let ModuleExportName::Ident(orig) = n.orig else {
                                    return Ok(false);
                                };
                                let name = match n.exported {
                                    Some(ModuleExportName::Ident(id)) => id.sym,
                                    None => orig.sym.clone(),
                                    _ => return Ok(false),
                                };
                                let id = if let Some(s) = &e.src {
                                    self.binding(group, deps[specifier(s)], &orig.sym)?
                                } else {
                                    aliases
                                        .get(&orig.to_id())
                                        .cloned()
                                        .unwrap_or_else(|| orig.to_id())
                                };
                                if exports.insert(name, id).is_some() {
                                    return Ok(false);
                                }
                            }
                        }
                        ModuleDecl::ExportAll(e) => {
                            let dep = deps[specifier(&e.src)];
                            for key in self.units[dep].exports.keys().cloned().collect::<Vec<_>>() {
                                if key != "default" {
                                    let id = self.binding(group, dep, &key)?;
                                    if exports.insert(key, id.clone()).is_some_and(|old| old != id)
                                    {
                                        return Ok(false);
                                    }
                                }
                            }
                        }
                        ModuleDecl::ExportDefaultDecl(e) => {
                            let (id, decl) = match e.decl {
                                DefaultDecl::Fn(f) if f.ident.is_some() => {
                                    let ident = f.ident.unwrap();
                                    (
                                        ident.to_id(),
                                        Decl::Fn(FnDecl {
                                            ident,
                                            declare: false,
                                            function: f.function,
                                        }),
                                    )
                                }
                                DefaultDecl::Class(c) if c.ident.is_some() => {
                                    let ident = c.ident.unwrap();
                                    (
                                        ident.to_id(),
                                        Decl::Class(ClassDecl {
                                            ident,
                                            declare: false,
                                            class: c.class,
                                        }),
                                    )
                                }
                                _ => return Ok(false),
                            };
                            exports.insert("default".into(), id);
                            body.push(Stmt::Decl(decl).into());
                        }
                        ModuleDecl::ExportDefaultExpr(e)
                            if !matches!(
                                &*e.expr,
                                Expr::Fn(_) | Expr::Arrow(_) | Expr::Class(_)
                            ) =>
                        {
                            let ident = Ident::new_private("_default".into(), SP);
                            exports.insert("default".into(), ident.to_id());
                            body.push(
                                Stmt::Decl(Decl::Var(Box::new(VarDecl {
                                    kind: VarDeclKind::Const,
                                    decls: vec![VarDeclarator {
                                        span: SP,
                                        name: ident.into(),
                                        init: Some(e.expr),
                                        definite: false,
                                    }],
                                    ..Default::default()
                                })))
                                .into(),
                            );
                        }
                        _ => return Ok(false),
                    }
                }
                tree.body = body;
                if !aliases.is_empty() {
                    tree.visit_mut_with(&mut rename(&aliases));
                }
                self.chunks[group].body.push(tree.body);
                self.units[i].exports = exports;
            }
            if self.chunks[group].root {
                let last = *self.chunks[group].members.last().unwrap();
                self.chunks[group].exports = self.units[last].exports.clone();
            }
        }
        if optimize {
            for chunk in &self.chunks {
                if chunk.root {
                    for id in chunk.exports.values() {
                        values.expose(id)
                    }
                }
                for (&m, body) in chunk.members.iter().zip(&chunk.body) {
                    if files[m].ui_input.is_none() {
                        body.visit_with(&mut values)
                    }
                }
            }
            for chunk in &mut self.chunks {
                for (&m, body) in chunk.members.iter().zip(&mut chunk.body) {
                    if files[m].ui_input.is_none() {
                        values.module(body)
                    }
                }
            }
            self.constants = values.replacements;
            if !values.scalar.is_empty() || !values.objects.is_empty() {
                self.prune_constants(&values);
            }
        }
        Ok(true)
    }

    // An otherwise dead import can still evaluate a dependency. Only a
    // private leaf with inert declarations may lose its last request.
    fn prune_constants(&mut self, values: &constants::Facts) {
        #[derive(Default)]
        struct Reads(HashSet<Id>);
        impl Visit for Reads {
            fn visit_ident(&mut self, ident: &Ident) {
                self.0.insert(ident.to_id());
            }
        }
        let candidates: HashSet<_> = self
            .chunks
            .iter()
            .enumerate()
            .filter_map(|(i, chunk)| {
                (!chunk.root
                    && chunk.imports.is_empty()
                    && !chunk.exports.is_empty()
                    && chunk.exports.values().all(|id| {
                        values.scalar.contains_key(id) || values.objects.contains_key(id)
                    })
                    && chunk.members.iter().all(|&m| !self.effects[m]))
                .then_some(i)
            })
            .collect();
        if candidates.is_empty() {
            return;
        }
        for chunk in &mut self.chunks {
            if !chunk.imports.keys().any(|d| candidates.contains(d)) {
                continue;
            }
            let mut reads = Reads::default();
            for body in &chunk.body {
                body.visit_with(&mut reads);
            }
            reads.0.extend(chunk.exports.values().cloned());
            chunk.imports.retain(|i, names| {
                !candidates.contains(i) || names.keys().any(|n| reads.0.contains(n))
            });
        }
    }
}

fn short(mut n: usize) -> String {
    let mut name = String::new();
    loop {
        name.push((b'a' + (n % 26) as u8) as char);
        n /= 26;
        if n == 0 {
            return name;
        }
    }
}

struct Lazy<'a>(
    &'a IndexMap<String, usize>,
    &'a [usize],
    &'a [String],
    &'a str,
);

// A constant condition or an unused function can eliminate the last dynamic
// import. Inspect the optimized tree, without parsing the generated bytes.
#[derive(Default)]
struct LiveImports {
    urls: HashSet<String>,
    unknown: bool,
}

// Dependencies of a batch already have final URLs and export names. The
// SWC pass runs with fresh Globals and owns the tree and namespace it edits.
struct Emission {
    index: usize,
    chunk: Chunk,
    tree: Module,
    linked: Option<String>,
    lazy: bool,
    live: LiveImports,
    bytes: CompileResult<Vec<u8>>,
}

impl Emission {
    fn run(&mut self, minify: bool) {
        let chunk = &mut self.chunk;
        self.bytes = transform::emit_linked(
            std::mem::take(&mut self.tree),
            minify,
            Some(&mut |program| {
                if minify && !chunk.root && chunk.exports.len() > 1 {
                    chunk.shorthand(program);
                }
                if minify && self.lazy {
                    program.visit_with(&mut self.live);
                }
            }),
        );
    }
}

impl Visit for LiveImports {
    fn visit_call_expr(&mut self, call: &CallExpr) {
        if matches!(call.callee, Callee::Import(_)) {
            if let Some(Expr::Lit(Lit::Str(s))) =
                call.args.first().map(|arg| arg.expr.unwrap_parens())
                && let Some(value) = s.value.as_str()
            {
                self.urls.insert(value.to_owned());
            } else {
                self.unknown = true;
            }
        }
        call.visit_children_with(self);
    }
}
impl VisitMut for Lazy<'_> {
    fn visit_mut_call_expr(&mut self, node: &mut CallExpr) {
        if matches!(node.callee, Callee::Import(_))
            && let Some(arg) = node.args.first_mut()
            && let Expr::Lit(Lit::Str(s)) = arg.expr.unwrap_parens_mut()
            && let Some(&target) = self.0.get(specifier(s))
        {
            s.value = paths::module_path(self.3, &self.2[self.1[target]]).into();
            s.raw = None;
        }
        node.visit_mut_children_with(self);
    }
}

impl Plan {
    fn assemble(&mut self, i: usize, names: &[String], path: &str) -> Module {
        let chunk = &self.chunks[i];
        let mut body = vec![];
        let mut seen = HashSet::new();
        for (&dep, bindings) in &chunk.imports {
            let url = paths::module_path(path, &names[dep]);
            let specifiers = bindings
                .iter()
                .filter(|(id, _)| seen.insert((*id).clone()))
                .map(|(id, key)| {
                    ImportSpecifier::Named(ImportNamedSpecifier {
                        local: id.clone().into(),
                        span: SP,
                        is_type_only: false,
                        imported: Some(ModuleExportName::Ident(Ident::new_no_ctxt(
                            self.chunks[dep].names.get(key).unwrap_or(key).clone(),
                            SP,
                        ))),
                    })
                })
                .collect();
            body.push(
                ModuleDecl::Import(ImportDecl {
                    span: SP,
                    specifiers,
                    src: Box::new(Str {
                        span: SP,
                        value: url.into(),
                        raw: None,
                    }),
                    type_only: false,
                    with: None,
                    phase: Default::default(),
                })
                .into(),
            );
        }
        let chunk = &mut self.chunks[i];
        for (&m, mut items) in chunk.members.iter().zip(chunk.body.drain(..)) {
            if !self.units[m].lazy.is_empty() {
                items.visit_mut_with(&mut Lazy(&self.units[m].lazy, &self.owner, names, path));
            }
            body.append(&mut items);
        }
        if !chunk.exports.is_empty() {
            let specifiers = chunk
                .exports
                .iter()
                .map(|(name, id)| {
                    ExportSpecifier::Named(ExportNamedSpecifier {
                        span: SP,
                        orig: ModuleExportName::Ident(id.clone().into()),
                        exported: Some(ModuleExportName::Ident(Ident::new_no_ctxt(
                            name.clone(),
                            SP,
                        ))),
                        is_type_only: false,
                    })
                })
                .collect();
            body.push(
                ModuleDecl::ExportNamed(NamedExport {
                    span: SP,
                    specifiers,
                    src: None,
                    type_only: false,
                    with: None,
                })
                .into(),
            );
        }
        let mut tree = Module {
            body,
            ..Default::default()
        };
        tree.visit_mut_with(&mut hygiene());
        tree
    }

    // When several entries import A, B and B starts by importing A, let B
    // forward A's live bindings. The depth-first evaluation order is identical
    // even when an earlier sibling has already evaluated either dependency.
    // Only public entries consume this rewrite and only private chunks forward.
    fn share_imports(&mut self) {
        let mut pairs = IndexMap::<_, Vec<_>>::new();
        for (i, entry) in self.chunks.iter().enumerate() {
            if entry.entry.is_none() {
                continue;
            }
            let mut keys = entry.imports.keys().copied();
            let Some(mut dep) = keys.next() else { continue };
            for via in keys {
                let shared = &self.chunks[via];
                if !self.chunks[dep].root
                    && !shared.root
                    && shared.imports.keys().next() == Some(&dep)
                {
                    pairs.entry((dep, via)).or_default().push(i);
                    break;
                }
                dep = via;
            }
        }
        for ((dep, via), entries) in pairs {
            if entries.len() < 2 {
                continue;
            }
            // A removed import saves about 40 raw bytes. Allow up to four
            // extra named specifiers per URL, leaving room for longer aliases.
            let shared = &self.chunks[via];
            let bindings: HashSet<_> = entries
                .iter()
                .flat_map(|&i| self.chunks[i].imports[&dep].keys())
                .collect();
            let added = bindings.len()
                + bindings
                    .iter()
                    .filter(|id| !shared.imports[&dep].contains_key(**id))
                    .count();
            if added > 4 * entries.len() {
                continue;
            }
            for i in entries {
                let mut bindings = self.chunks[i].imports.shift_remove(&dep).unwrap();
                let shared = &mut self.chunks[via];
                for (id, name) in &mut bindings {
                    shared.imports[&dep].insert(id.clone(), name.clone());
                    *name = shared.private_export(id);
                }
                self.chunks[i].imports[&via].extend(bindings);
            }
        }
    }

    fn render(
        mut self,
        inputs: Inputs,
        previous: Option<&Bundle>,
        retain: bool,
    ) -> CompileResult<Option<Bundle>> {
        if inputs.minify {
            self.share_imports();
        }
        let mut deps = Vec::new();
        for chunk in &self.chunks {
            let mut edges: IndexSet<_> = chunk.imports.keys().copied().collect();
            for &i in &chunk.members {
                edges.extend(self.units[i].lazy.values().map(|&n| self.owner[n]));
            }
            deps.push(edges.into_iter().collect());
        }
        let n = deps.len();
        deps.push((0..n).collect());
        let Some(mut order) = trace(n, &deps) else {
            return Ok(None);
        };
        let cache = retain && inputs.minify && n > 1;
        let mut emitted = HashMap::new();
        let mut names = vec![String::new(); n];
        let mut files = Files::new();
        let mut edges = HashMap::new();
        // Schedule independent modules together. This only changes CPU
        // scheduling, never the order of imports in a generated module.
        let mut level = vec![0; n];
        for &i in &order[..n] {
            level[i] = deps[i].iter().map(|&d| level[d] + 1).max().unwrap_or(0);
        }
        order[..n].sort_by_key(|&i| level[i]);
        let prefix = if inputs.minify {
            "_netba/c/"
        } else {
            "_netba/chunks/chunk-"
        };
        let placeholder = format!("{prefix}_.js");
        for batch in order[..n].chunk_by(|&a, &b| level[a] == level[b]) {
            let mut jobs = Vec::with_capacity(batch.len());
            for &i in batch {
                let path = self.chunks[i]
                    .entry
                    .clone()
                    .unwrap_or_else(|| placeholder.clone());
                let tree = self.assemble(i, &names, &path);
                let chunk = &mut self.chunks[i];
                let lazy = deps[i].len() > chunk.imports.len();
                let linked = (cache && !lazy).then(|| swc_ecma_codegen::to_code(&tree));
                if let Some(code) = &linked
                    && let Some(last) = previous
                    && let Some(saved) = last.emitted.get(&i)
                    && saved.entry == chunk.entry
                    && saved.root == chunk.root
                    && *code == saved.linked
                    && saved.members == chunk.members
                    && chunk
                        .members
                        .iter()
                        .all(|&m| last.inputs.modules.get_index(m) == inputs.modules.get_index(m))
                {
                    chunk.names.clone_from(&saved.aliases);
                    emitted.insert(i, saved.clone());
                    continue;
                }
                let chunk = std::mem::take(chunk);
                jobs.push(Emission {
                    index: i,
                    lazy,
                    linked,
                    tree,
                    chunk,
                    live: LiveImports::default(),
                    bytes: Ok(Vec::new()),
                });
            }
            // Balance source bytes, not statement count. One large function
            // can cost far more to optimize than a list of re-exports.
            if inputs.minify && jobs.len() > 1 && jobs.iter().any(|j| j.chunk.bytes >= 4096) {
                let mut by_size: Vec<_> = jobs.iter_mut().collect();
                by_size.sort_unstable_by_key(|j| std::cmp::Reverse(j.chunk.bytes));
                let mut load = [0, 0];
                let mut queues = [Vec::new(), Vec::new()];
                for job in by_size {
                    let i = usize::from(load[0] > load[1]);
                    load[i] += job.chunk.bytes;
                    queues[i].push(job);
                }
                let [mut main, mut worker] = queues;
                super::together(&mut main, &mut worker, |job| job.run(true));
            } else {
                for job in &mut jobs {
                    job.run(inputs.minify);
                }
            }
            let mut completed = jobs.into_iter();
            for &i in batch {
                let (name, file) = if let Some(saved) = emitted.get(&i) {
                    (
                        saved.path.clone(),
                        previous.unwrap().files[&saved.path].clone(),
                    )
                } else {
                    let Emission {
                        index,
                        chunk,
                        lazy,
                        live,
                        bytes,
                        linked,
                        ..
                    } = completed.next().unwrap();
                    debug_assert_eq!(index, i);
                    let path = chunk.entry.as_deref().unwrap_or(&placeholder);
                    if inputs.minify && lazy && !live.unknown {
                        deps[i].retain(|&j| {
                            chunk.imports.contains_key(&j)
                                || live.urls.contains(&paths::module_path(path, &names[j]))
                        });
                    }
                    let mut file = File::new(String::new(), bytes?);
                    let name = chunk
                        .entry
                        .clone()
                        .unwrap_or_else(|| format!("{prefix}{}.js", &file.hash[..12]));
                    file.owner = format!("chunk:{name}");
                    if let Some(linked) = linked {
                        emitted.insert(
                            i,
                            Rc::new(Emitted {
                                linked,
                                members: chunk.members.clone(),
                                root: chunk.root,
                                entry: chunk.entry.clone(),
                                aliases: chunk.names.clone(),
                                path: name.clone(),
                            }),
                        );
                    }
                    self.chunks[i] = chunk;
                    (name, file)
                };
                // Identical module bodies can still own different registries.
                if files.contains_key(&name) {
                    return Ok(None);
                }
                names[i] = name.clone();
                edges.insert(
                    name.clone(),
                    Imports {
                        eager: self.chunks[i].imports.len(),
                        names: deps[i].iter().map(|&j| names[j].clone()).collect(),
                    },
                );
                files.insert(name, file);
            }
        }
        // Keep public roots, and only the private chunks still reachable from
        // them. Source edges stay in the incremental invalidation graph.
        let mut keep = HashSet::new();
        let mut pending: Vec<_> = inputs.entries.iter().collect();
        while let Some(name) = pending.pop() {
            if keep.insert(name.clone()) {
                pending.extend(edges[name].names.iter());
            }
        }
        files.retain(|name, _| keep.contains(name));
        edges.retain(|name, _| keep.contains(name));
        emitted.retain(|_, saved| keep.contains(&saved.path));
        Ok(Some(Bundle {
            emitted,
            inputs,
            files,
            edges,
        }))
    }
}

fn link_group(
    files: &Files,
    inputs: &Inputs,
    previous: Option<&Bundle>,
    retain: bool,
    mut analysis: Option<&mut super::analysis::Analysis>,
) -> CompileResult<Option<Bundle>> {
    if !inputs.boundaries.is_empty() {
        return Ok(None);
    }
    let mut sources: Files = inputs
        .modules
        .keys()
        .map(|name| (name.clone(), files[name].clone()))
        .collect();
    let start = analysis.as_ref().map_or(0, |a| a.decisions.len());
    let result = GLOBALS.set(&Globals::new(), || -> CompileResult<Option<Bundle>> {
        // Scope marks are valid only within this link. Hand consumer trees
        // directly to the linker without resolving the same bindings again.
        let unresolved = Mark::new();
        let resolved = if inputs.minify {
            super::controllers::features::specialize(
                &mut sources,
                &inputs.entries,
                analysis.as_deref_mut(),
                unresolved,
            )
        } else {
            HashMap::new()
        };
        let Some(mut plan) = Plan::new(&sources, &inputs.entries, &inputs.pages) else {
            return Ok(None);
        };
        if !plan.link(&sources, inputs.minify, unresolved, resolved)? {
            return Ok(None);
        }
        drop(sources);
        let count = plan.constants;
        let bundle = plan.render(inputs.clone(), previous, retain)?;
        if bundle.is_some()
            && let Some(a) = analysis.as_mut()
        {
            a.constants += count
        }
        Ok(bundle)
    })?;
    if result.is_none()
        && let Some(a) = analysis
    {
        a.decisions.truncate(start);
    }
    Ok(result)
}

// Keep opaque modules and their importers at their original URLs. Each
// outgoing edge from this region becomes a public entry. Compatible siblings
// may still share dependencies without hiding any observed exports.
fn independent(
    files: &Files,
    inputs: Inputs,
    mut analysis: Option<&mut super::analysis::Analysis>,
) -> CompileResult<Option<Bundle>> {
    let n = inputs.modules.len();
    let mut users = vec![Vec::new(); n];
    let mut deps = vec![Vec::new(); n];
    let mut pinned = vec![false; n];
    let mut pending = Vec::new();
    for (i, name) in inputs.modules.keys().enumerate() {
        let script = files[name].module.as_ref().unwrap();
        if inputs.boundaries.contains(name)
            || script.preserve
            || !name.ends_with(".js")
            || script.tree.shebang.is_some()
            || swc_ecma_utils::contains_top_level_await(&script.tree)
        {
            pending.push(i);
        }
        for dep in script.edges.values() {
            if let Some(j) = inputs.modules.get_index_of(dep) {
                users[j].push(i);
                deps[i].push(j);
            }
        }
    }
    while let Some(i) = pending.pop() {
        if !std::mem::replace(&mut pinned[i], true) {
            pending.extend(&users[i]);
        }
    }
    let mut roots: HashSet<_> = inputs
        .entries
        .iter()
        .filter_map(|entry| inputs.modules.get_index_of(entry))
        .collect();
    for (i, &fixed) in pinned.iter().enumerate() {
        if fixed {
            roots.extend(&deps[i]);
        }
    }
    // Retry each remaining connected component independently. A cycle or
    // unsupported export shape in one group cannot invalidate the others.
    let mut seen = pinned.clone();
    let mut result = Files::new();
    let mut edges = HashMap::new();
    let mut linked = vec![false; n];
    for i in 0..n {
        if seen[i] {
            continue;
        }
        let mut members = Vec::new();
        pending.push(i);
        while let Some(j) = pending.pop() {
            if !std::mem::replace(&mut seen[j], true) {
                members.push(j);
                pending.extend(&users[j]);
                pending.extend(&deps[j]);
            }
        }
        if members.len() == n {
            return Ok(None);
        }
        members.sort_unstable();
        let mut entries = vec![];
        let mut modules = IndexMap::with_capacity(members.len());
        for &j in &members {
            let (path, hash) = inputs.modules.get_index(j).unwrap();
            if roots.contains(&j) {
                entries.push(path.clone());
            }
            modules.insert(path.clone(), hash.clone());
        }
        if entries.is_empty() {
            continue;
        }
        let group = Inputs {
            entries,
            modules,
            boundaries: BTreeSet::new(),
            pages: vec![],
            minify: true,
        };
        if let Some(bundle) = link_group(files, &group, None, false, analysis.as_deref_mut())? {
            for j in members {
                linked[j] = true;
            }
            edges.extend(bundle.edges);
            for (path, file) in bundle.files {
                if result.insert(path, file).is_some() {
                    return Ok(None);
                }
            }
        }
    }
    if !linked.contains(&true) {
        return Ok(None);
    }
    for (i, name) in inputs.modules.keys().enumerate() {
        if linked[i] {
            continue;
        }
        if let Some(a) = analysis.as_mut() {
            let reason = if inputs.boundaries.contains(name) {
                "integrity or distinct URL identities"
            } else if pinned[i] {
                "observable module URL or evaluation boundary"
            } else {
                "cycle or unsupported module syntax"
            };
            a.note(name, "retain", reason);
        }
        let file = &files[name];
        let bytes = transform::emit(file.module.as_ref().unwrap().tree.clone(), true)?;
        if result
            .insert(name.clone(), File::new(file.owner.clone(), bytes))
            .is_some()
        {
            return Ok(None);
        }
        let names = deps[i]
            .iter()
            .map(|&j| inputs.modules.get_index(j).unwrap().0.clone())
            .collect();
        edges.insert(name.clone(), Imports { names, eager: 0 });
    }
    Ok(Some(Bundle {
        inputs,
        files: result,
        edges,
        emitted: HashMap::new(),
    }))
}

#[allow(clippy::too_many_arguments)]
pub(super) fn split(
    files: &mut Files,
    pages: &mut [PageRecord],
    scripts: &[IndexSet<String>],
    boundaries: BTreeSet<String>,
    minify: bool,
    previous: Option<&Rc<Bundle>>,
    disk: Option<&super::restart::Saved>,
    retain: bool,
    mut analysis: Option<&mut super::analysis::Analysis>,
) -> CompileResult<Option<Rc<Bundle>>> {
    if scripts.iter().all(IndexSet::is_empty) {
        return Ok(None);
    }
    let at = Location::project();
    let mut entries: Vec<_> = scripts.iter().flatten().cloned().collect();
    super::unique(&mut entries);
    let mut page_roots = vec![];
    if minify {
        let index: HashMap<_, _> = entries
            .iter()
            .enumerate()
            .map(|(i, name)| (name, i))
            .collect();
        for page in scripts.iter().filter(|p| !p.is_empty()) {
            let mut set: Vec<_> = page.iter().map(|name| index[name]).collect();
            set.sort_unstable();
            page_roots.push(set);
        }
        page_roots.sort_unstable();
        page_roots.dedup();
        if page_roots.iter().all(|p| p.len() == 1) {
            page_roots.clear();
        }
    }
    let inputs = Inputs {
        pages: page_roots,
        boundaries,
        entries,
        modules: files
            .iter()
            .filter(|(_, file)| file.module.is_some())
            .map(|(p, f)| (p.clone(), f.hash.clone()))
            .collect(),
        minify,
    };
    let restored = disk.and_then(|d| d.graph.bundle.as_ref()?.restore(&inputs, d));
    let bundle = match previous.or(restored.as_ref()) {
        Some(last) if last.inputs == inputs => last.clone(),
        _ => {
            let linked = link_group(
                files,
                &inputs,
                previous.map(Rc::as_ref),
                retain,
                analysis.as_deref_mut(),
            )?;
            let bundle = match linked {
                Some(bundle) => bundle,
                None if !inputs.minify => return Ok(None),
                None => {
                    let Some(bundle) = independent(files, inputs, analysis)? else {
                        return Ok(None);
                    };
                    bundle
                }
            };
            Rc::new(bundle)
        }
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
            for path in imports.names.iter().rev() {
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

#[derive(serde::Serialize)]
pub(super) struct Distribution {
    pub code: String,
    pub min: String,
    pub inputs: Vec<String>,
}

// The JSON bridge accepts independent requests, possibly for different roots.
pub(super) fn distribution(
    cwd: PathBuf,
    entry: Option<String>,
    source: String,
) -> Result<Distribution, String> {
    let root = cwd.canonicalize().map_err(|e| e.to_string())?;
    distribution_entry(&root, &mut HashMap::new(), entry, source)
}

// One invocation of dist shares parsed modules, never linked bodies or virtual
// entries. Each standalone entry still gets its own reachable dependency set.
pub(super) fn distribution_entry(
    root: &std::path::Path,
    parsed: &mut HashMap<String, (File, Vec<String>)>,
    entry: Option<String>,
    source: String,
) -> Result<Distribution, String> {
    let virtual_name = "__netbaui_entry__.js";
    let entry = entry.unwrap_or_else(|| virtual_name.into());
    let mut pending = vec![entry.clone()];
    let mut files = Files::new();
    let at = Location::project();
    while let Some(name) = pending.pop() {
        if files.contains_key(&name) {
            continue;
        }
        if let Some((file, dependencies)) = parsed.get(&name) {
            pending.extend(dependencies.iter().cloned());
            files.insert(name, file.clone());
            continue;
        }
        let code = if name == virtual_name {
            source.clone()
        } else {
            let bytes = paths::read(root, &name, &at).map_err(|e| e.to_string())?;
            String::from_utf8(bytes).map_err(|e| e.to_string())?
        };
        let start = pending.len();
        let file = transform::javascript(
            &transform::location(&name, &code),
            name.clone(),
            false,
            true,
            &mut |raw, _, module| {
                if !module || !raw.starts_with('.') {
                    return Err(at.error("NB2003", format!("Expected relative UI import {raw}")));
                }
                pending.push(paths::dependency(&name, raw, &at)?);
                Ok(raw.into())
            },
        )
        .map_err(|e| e.to_string())?;
        if name != virtual_name {
            parsed.insert(name.clone(), (file.clone(), pending[start..].to_vec()));
        }
        files.insert(name, file);
    }
    let mut plan = Plan::new(&files, &[entry], &[]).ok_or("Expected standalone NetbaUI modules")?;
    let inputs = files
        .keys()
        .filter(|p| *p != virtual_name)
        .cloned()
        .collect();
    GLOBALS.set(&Globals::new(), || {
        if plan.chunks.len() != 1
            || !plan
                .link(&files, false, Mark::new(), HashMap::new())
                .map_err(|e| e.to_string())?
        {
            return Err("Unsupported standalone UI entry".into());
        }
        let tree = plan.assemble(0, &[], "ui.js");
        let emit = |tree, minify| {
            transform::emit(tree, minify)
                .map(|bytes| String::from_utf8(bytes).unwrap())
                .map_err(|e| e.to_string())
        };
        Ok(Distribution {
            code: emit(tree.clone(), false)?,
            min: emit(tree, true)?,
            inputs,
        })
    })
}
