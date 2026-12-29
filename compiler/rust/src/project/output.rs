use super::{Files, config::Config, digest, paths};
use crate::{CompileResult, Diagnostic, html::Location};
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    ffi::OsString,
    fs, io,
    path::{Path, PathBuf},
    rc::Rc,
};
use unicode_normalization::UnicodeNormalization;

fn conflict(detail: impl std::fmt::Display) -> Box<Diagnostic> {
    Location::project().error(
        "NB5001",
        format!("Output collision or modified file: {detail}"),
    )
}

// Inspect each ancestor before probing a child. Never follow an output symlink.
fn check_directory(path: &Path, checked: &mut HashSet<OsString>) -> CompileResult<()> {
    // Parents repeat across many sibling outputs. Hash the exact spelling
    // without splitting the same absolute path into components each time.
    if checked.contains(path.as_os_str()) {
        return Ok(());
    }
    if let Some(parent) = path.parent() {
        check_directory(parent, checked)?;
    }
    match fs::symlink_metadata(path) {
        Ok(info) if info.is_dir() => (),
        Err(e) if e.kind() == io::ErrorKind::NotFound => (),
        _ => return Err(conflict(path.display())),
    }
    checked.insert(path.as_os_str().to_owned());
    Ok(())
}

fn inspect(path: &Path, checked: &mut HashSet<OsString>) -> CompileResult<Option<fs::Metadata>> {
    if let Some(parent) = path.parent() {
        check_directory(parent, checked)?;
    }
    match fs::symlink_metadata(path) {
        Ok(info) if info.is_file() => Ok(Some(info)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        _ => Err(conflict(path.display())),
    }
}

fn folded(name: &str) -> String {
    if name.is_ascii() {
        return name.to_ascii_lowercase();
    }
    name.nfc().collect::<String>().to_lowercase()
}

pub(super) fn disjoint(src: &Path, out: &Path) -> CompileResult<()> {
    if out.parent().is_none() {
        return Err(conflict(out.display()));
    }
    let a = PathBuf::from(folded(&paths::logical(src)?));
    let b = PathBuf::from(folded(&paths::logical(out)?));
    if a.starts_with(&b) || b.starts_with(&a) {
        return Err(conflict("src and outDir must be disjoint"));
    }
    Ok(())
}

pub(super) fn validate(src: &Path, out: &Path) -> CompileResult<()> {
    disjoint(src, out)?;
    check_directory(out, &mut HashSet::new())
}

// Only reuse a check from the last successful publication. Even when mtime
// was restored, replacement changes the inode and in-place edits change ctime.
#[derive(PartialEq, Eq)]
pub(super) struct Snapshot {
    digest: String,
    device: u64,
    inode: u64,
    size: u64,
    changed: (i64, i64),
    modified: (i64, i64),
}

pub(super) type Verified = HashMap<String, Snapshot>;

fn state_path(out: &Path) -> PathBuf {
    out.with_file_name(format!(
        ".{}.netbaui-state.json",
        out.file_name().unwrap().to_string_lossy()
    ))
}

// UI modules live outside the watched source tree. Check their canonical
// paths on every edit, but avoid reading and hashing unchanged regular files.
// The same clock and inode conditions as for published files apply here.
pub(super) fn verify_ui(
    cfg: &Config,
    inputs: &HashMap<String, String>,
    verified: &mut Verified,
) -> bool {
    if inputs.is_empty() {
        return true;
    }
    let state = state_path(&cfg.out).symlink_metadata().ok();
    let mut parents = HashSet::new();
    for (name, hash) in inputs {
        let path = cfg.dist.join(name);
        let current = path
            .symlink_metadata()
            .ok()
            .and_then(|info| snapshot(&info, hash, state.as_ref()));
        if current.is_some() && current.as_ref() == verified.get(name) {
            // symlink_metadata already proved the leaf is a regular file with
            // the same identity. Resolve shared ancestors once per edit.
            let parent = path.parent().unwrap();
            if !parents.contains(parent) {
                if fs::canonicalize(parent).as_deref().ok() != Some(parent) {
                    return false;
                }
                parents.insert(parent.to_owned());
            }
            continue;
        }
        if !paths::read(&cfg.dist, name, &Location::project())
            .is_ok_and(|raw| digest(&raw) == *hash)
        {
            return false;
        }
        if let Some(stamp) = current {
            verified.insert(name.clone(), stamp);
        } else {
            verified.remove(name);
        }
    }
    true
}

#[cfg(unix)]
fn snapshot(info: &fs::Metadata, hash: &str, state: Option<&fs::Metadata>) -> Option<Snapshot> {
    use std::os::unix::fs::MetadataExt;
    let state = state?;
    let changed = (info.ctime(), info.ctime_nsec());
    // The state file is installed last. If both changes landed in the same
    // filesystem clock tick, a later edit could still have the same timestamp.
    if !info.is_file()
        || info.ino() == 0
        || info.nlink() != 1
        || info.dev() != state.dev()
        || changed >= (state.ctime(), state.ctime_nsec())
    {
        return None;
    }
    Some(stamp(info, hash))
}

// Seed the first edit only for UI inputs older than the build's starting
// second. The next edit still checks the publication clock, file identity,
// link count, timestamps and canonical ancestors before trusting a stamp.
#[cfg(unix)]
pub(super) fn initial_ui(
    info: &fs::Metadata,
    hash: &str,
    start: std::time::SystemTime,
) -> Option<Snapshot> {
    use std::os::unix::fs::MetadataExt;
    let cutoff = start.duration_since(std::time::UNIX_EPOCH).ok()?.as_secs() as i64;
    (info.ctime() < cutoff && info.nlink() == 1).then(|| stamp(info, hash))
}

#[cfg(not(unix))]
pub(super) fn initial_ui(_: &fs::Metadata, _: &str, _: std::time::SystemTime) -> Option<Snapshot> {
    None
}

#[cfg(unix)]
fn stamp(info: &fs::Metadata, hash: &str) -> Snapshot {
    use std::os::unix::fs::MetadataExt;
    Snapshot {
        digest: hash.into(),
        device: info.dev(),
        inode: info.ino(),
        size: info.len(),
        changed: (info.ctime(), info.ctime_nsec()),
        modified: (info.mtime(), info.mtime_nsec()),
    }
}

#[cfg(not(unix))]
fn snapshot(_: &fs::Metadata, _: &str, _: Option<&fs::Metadata>) -> Option<Snapshot> {
    None
}

#[derive(Default, Serialize, Deserialize)]
struct State {
    format: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    encoder: String,
    source: String,
    files: IndexMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    graph: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    brotli: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    gzip: Vec<String>,
}

#[derive(Default)]
pub(super) struct Publication {
    pub(super) verified: Verified,
    // Only multi-page publications have a complete, sorted set of output names.
    canonical: Option<(String, Rc<State>)>,
}

fn read_state(bytes: &[u8], path: &Path, owner: &str) -> CompileResult<State> {
    let invalid = || conflict(path.display());
    let mut old: State = serde_json::from_slice(bytes).map_err(|_| invalid())?;
    if old.format != "netbaui-1" || paths::logical(Path::new(&old.source))? != owner {
        return Err(invalid());
    }
    for (name, hash) in std::mem::take(&mut old.files) {
        let key = paths::logical(Path::new(&name))?;
        if hash.len() != 64
            || !hash.bytes().all(|b| b.is_ascii_hexdigit())
            || old.files.insert(key, hash).is_some()
        {
            return Err(invalid());
        }
    }
    Ok(old)
}

pub(super) fn saved(cfg: &Config) -> Option<super::restart::Saved> {
    let path = state_path(&cfg.out);
    inspect(&path, &mut HashSet::new()).ok()??;
    let owner = paths::relative(cfg.out.parent()?, &cfg.src).ok()?;
    let old = read_state(&fs::read(&path).ok()?, &path, &owner).ok()?;
    if cfg.settings.precompress && old.encoder != env!("NETBA_ENCODER") {
        return None;
    }
    super::restart::Saved::open(cfg, old.graph?, old.files)
}

// Index only complete pairs from the last multi-page publication. Leave
// ownership, collision checks and writes to publish(), even on a cache hit.
pub(super) struct Encoded {
    root: PathBuf,
    pairs: HashMap<String, (String, String, String)>,
}

impl Encoded {
    pub fn open(cfg: &Config) -> Option<Self> {
        let path = state_path(&cfg.out);
        inspect(&path, &mut HashSet::new()).ok()??;
        let owner = paths::relative(cfg.out.parent()?, &cfg.src).ok()?;
        let old = read_state(&fs::read(&path).ok()?, &path, &owner).ok()?;
        if old.encoder != env!("NETBA_ENCODER") {
            return None;
        }
        let gzip: HashSet<_> = old.gzip.iter().collect();
        let mut pairs = HashMap::new();
        for br in &old.brotli {
            let name = br.strip_suffix(".br")?;
            let gz = format!("{name}.gz");
            if !gzip.contains(&gz) || !paths::safe_name(name) {
                continue;
            }
            let hash = old.files.get(name)?;
            pairs.insert(
                hash.clone(),
                (
                    name.into(),
                    old.files.get(br)?.clone(),
                    old.files.get(&gz)?.clone(),
                ),
            );
        }
        Some(Self {
            root: cfg.out.clone(),
            pairs,
        })
    }

    pub fn take(&mut self, file: &super::File) -> Option<[Rc<super::File>; 2]> {
        let (path, br, gz) = self.pairs.remove(&file.hash)?;
        let load = |ext: &str, hash: &str| {
            let data = paths::read_bounded(
                &self.root,
                &format!("{path}.{ext}"),
                &Location::project(),
                file.data.len().checked_sub(1)?,
            )
            .ok()?;
            let encoded = super::File::new(format!("{ext}:"), data);
            (encoded.hash == hash).then(|| Rc::new(encoded))
        };
        let br = load("br", &br)?;
        let gz = load("gz", &gz)?;
        netbaui_encoding::matches(&file.data, &br.data, &gz.data).then_some([br, gz])
    }
}

#[test]
fn published_pairs_are_consumed_once_by_original_content() {
    let dir = tempfile::tempdir().unwrap();
    let input = super::File::new(
        "src:old".into(),
        "A repeatable asset. ".repeat(81).into_bytes(),
    );
    let [br, gz] = netbaui_encoding::encode(&input.data)
        .unwrap()
        .map(Option::unwrap);
    fs::write(dir.path().join("old.br"), &br).unwrap();
    fs::write(dir.path().join("old.gz"), &gz).unwrap();
    let mut encoded = Encoded {
        root: dir.path().canonicalize().unwrap(),
        pairs: HashMap::from([(input.hash.clone(), ("old".into(), digest(&br), digest(&gz)))]),
    };
    let changed = super::File::new("src:old".into(), b"changed".to_vec());
    assert!(encoded.take(&changed).is_none());
    let renamed = super::File::new("src:new".into(), input.data.clone());
    let pair = encoded.take(&renamed).expect("same content, different URL");
    assert_eq!(pair[0].data.as_ref(), br);
    assert_eq!(pair[1].data.as_ref(), gz);
    assert!(encoded.take(&input).is_none());
}

struct Change<'a> {
    dest: PathBuf,
    existed: bool,
    data: Option<&'a [u8]>,
}

// A case-insensitive lookup can resolve both spellings to one directory entry.
// Never treat a separate destination (even a hard link) as a managed alias.
#[cfg(unix)]
fn same_entry(old: &Path, new: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (old.symlink_metadata(), new.symlink_metadata()) {
        (Ok(a), Ok(b)) => a.nlink() == 1 && a.dev() == b.dev() && a.ino() == b.ino(),
        _ => false,
    }
}

#[cfg(not(unix))]
fn same_entry(old: &Path, new: &Path) -> bool {
    matches!((old.canonicalize(), new.canonicalize()), (Ok(a), Ok(b)) if a == b)
}

pub(super) fn publish(
    cfg: &Config,
    files: &Files,
    dry_run: bool,
    last: Option<&Publication>,
    graph: Option<serde_json::Value>,
) -> CompileResult<Publication> {
    let parent = cfg.out.parent().unwrap();
    let state = state_path(&cfg.out);
    let owner = paths::relative(parent, &cfg.src)?;
    let mut checked = HashSet::new();
    // Config has already established lexical disjointness. Recheck every
    // ancestor at publication, sharing this traversal with the state file.
    check_directory(&cfg.out, &mut checked)?;
    let state_info = inspect(&state, &mut checked)?;
    let exists = state_info.is_some();
    let prior_state;
    let mut unchanged_names = false;
    let mut same_order = false;
    let old = if exists {
        // Always read the ownership file. Only the exact bytes we published
        // can vouch for a previously checked set of paths and their order.
        let bytes = fs::read(&state).map_err(|_| conflict(state.display()))?;
        if let Some((hash, cached)) = last.and_then(|p| p.canonical.as_ref())
            && cached.source == owner
            && digest(&bytes) == *hash
        {
            same_order = cached.files.len() == files.len() && cached.files.keys().eq(files.keys());
            unchanged_names = same_order
                || (cached.files.len() == files.len()
                    && files.keys().all(|name| cached.files.contains_key(name)));
            cached.as_ref()
        } else {
            prior_state = read_state(&bytes, &state, &owner)?;
            &prior_state
        }
    } else {
        prior_state = State::default();
        &prior_state
    };
    let previous = &old.files;
    // Only single-document builds need to identify retired variants while
    // planning. Other builds only need this set for an unchanged publication.
    let variants =
        std::cell::LazyCell::new(|| old.brotli.iter().chain(&old.gzip).collect::<HashSet<_>>());
    let mut next = State {
        format: "netbaui-1".into(),
        encoder: if cfg.settings.precompress && cfg.single.is_none() {
            env!("NETBA_ENCODER").into()
        } else {
            String::new()
        },
        source: owner,
        graph,
        files: IndexMap::new(),
        brotli: vec![],
        gzip: vec![],
    };
    if !dry_run && !unchanged_names {
        next.files.reserve(files.len());
    }
    let mut changes = vec![];
    let mut snapshots = if cfg!(unix) && last.is_some() {
        Verified::with_capacity(files.len())
    } else {
        Verified::new()
    };
    let mut installed = vec![];
    let mut buffer = std::cell::LazyCell::new(|| vec![0; paths::VERIFY_BUFFER]);
    let mut names: Vec<_> = previous.keys().collect();
    let mut prior = HashMap::new();
    if !unchanged_names {
        names.extend(files.keys());
        names.sort_by(|a, b| paths::order(a, b));
        names.dedup();
        prior.extend(previous.keys().map(|s| (folded(s), s)));
        let mut keys: HashSet<_> = files.keys().map(|s| folded(s)).collect();
        if prior.len() != previous.len() || keys.len() != files.len() {
            return Err(conflict("duplicate output name"));
        }
        keys.extend(prior.keys().cloned());
        // Verify and back up retired entries before installing new spellings.
        names.sort_by_key(|name| files.contains_key(*name));
        for name in &names {
            if !paths::safe_name(name) || name.as_str() == "__proto__" {
                return Err(conflict(name));
            }
            let key = folded(name);
            if key
                .match_indices('/')
                .any(|(i, _)| keys.contains(&key[..i]))
            {
                return Err(conflict(name));
            }
        }
    }
    for (index, name) in names.iter().enumerate() {
        let dest = cfg.out.join(name);
        let mut existing = inspect(&dest, &mut checked)?;
        if !unchanged_names
            && let Some(retired) = prior.get(&folded(name))
            && retired != name
        {
            if cfg.single.is_some()
                || (existing.is_some() && !same_entry(&cfg.out.join(retired), &dest))
            {
                return Err(conflict(name));
            }
            existing = None;
        }
        let (old, file) = if same_order {
            (Some(&previous[index]), Some(&files[index]))
        } else {
            (previous.get(*name), files.get(*name))
        };
        if let Some(info) = &existing {
            let saved = old.ok_or_else(|| conflict(name))?;
            if let Some(item) = file.filter(|item| &item.hash == saved) {
                let current = last.and_then(|_| snapshot(info, saved, state_info.as_ref()));
                let reuse = current.is_some()
                    && current.as_ref() == last.and_then(|p| p.verified.get(*name));
                if !reuse
                    && !paths::matches_bytes(&dest, item.data.as_ref(), &mut buffer)
                        .map_err(|_| conflict(name))?
                {
                    return Err(conflict(name));
                }
                if let Some(current) = current {
                    snapshots.insert((*name).clone(), current);
                }
            } else if paths::file_digest(&dest, &mut buffer).map_err(|_| conflict(name))? != *saved
            {
                // Every replacement and retirement must verify the old bytes.
                return Err(conflict(name));
            }
        }
        // A read-only check still verifies every destination, including
        // retirements, but never needs a second ownership map or write plan.
        if dry_run {
            continue;
        }
        if let Some(file) = file {
            if !unchanged_names {
                next.files.insert((*name).clone(), file.hash.clone());
            }
            if file.owner.starts_with("br:") {
                next.brotli.push((*name).clone());
            } else if file.owner.starts_with("gz:") {
                next.gzip.push((*name).clone());
            }
        } else if cfg.single.is_some()
            && !(variants.contains(*name)
                && name
                    .strip_suffix(".br")
                    .or_else(|| name.strip_suffix(".gz"))
                    .is_some_and(|source| files.contains_key(source)))
        {
            // Retain other pages and their encodings, never a stale encoding
            // of a file republished by this single-document compilation.
            let variant = variants.contains(*name);
            next.files.insert((*name).clone(), old.unwrap().clone());
            if variant && name.ends_with(".gz") {
                next.gzip.push((*name).clone());
            } else if variant {
                next.brotli.push((*name).clone());
            }
            continue;
        }
        let existed = existing.is_some();
        let current = if existed { old } else { None };
        if current != file.map(|f| &f.hash) {
            if cfg!(unix)
                && last.is_some()
                && let Some(file) = file
            {
                installed.push((*name, &file.hash));
            }
            changes.push(Change {
                dest,
                existed,
                data: file.map(|f| f.data.as_ref()),
            });
        }
    }
    if dry_run
        || (exists
            && changes.is_empty()
            && old.encoder == next.encoder
            && old.graph == next.graph
            && (unchanged_names || previous.len() == next.files.len())
            && variants.len() == next.brotli.len() + next.gzip.len()
            && next
                .brotli
                .iter()
                .chain(&next.gzip)
                .all(|p| variants.contains(p)))
    {
        return Ok(Publication {
            verified: snapshots,
            canonical: last
                .filter(|_| unchanged_names)
                .and_then(|p| p.canonical.clone()),
        });
    }
    if unchanged_names {
        // Only allocate a replacement state when we must publish new bytes.
        // Keep the canonical order rather than the packer's insertion order.
        next.files = previous.clone();
        if same_order {
            for (hash, file) in next.files.values_mut().zip(files.values()) {
                if hash != &file.hash {
                    hash.clone_from(&file.hash);
                }
            }
        } else {
            for (name, hash) in &mut next.files {
                hash.clone_from(&files[name].hash);
            }
        }
    }
    let data = serde_json::to_vec(&next).unwrap();
    // Publish the ownership file last. Staging and backups stay on the same filesystem.
    let fresh = !exists
        && !files.is_empty()
        && cfg
            .out
            .symlink_metadata()
            .is_err_and(|e| e.kind() == io::ErrorKind::NotFound);
    if !fresh || !publish_new(&cfg.out, files, &state, &data).map_err(conflict)? {
        changes.push(Change {
            dest: state.clone(),
            existed: exists,
            data: Some(&data),
        });
        apply(parent, &changes, install).map_err(conflict)?;
    }
    if last.is_none() {
        return Ok(Publication::default());
    }
    let state_info = state.symlink_metadata().ok();
    for (name, hash) in installed {
        if let Ok(info) = cfg.out.join(name).symlink_metadata()
            && let Some(current) = snapshot(&info, hash, state_info.as_ref())
        {
            snapshots.insert(name.clone(), current);
        }
    }
    Ok(Publication {
        verified: snapshots,
        canonical: cfg.single.is_none().then(|| (digest(&data), Rc::new(next))),
    })
}

// Stage independent files together for large sites. Only the private stage
// is written concurrently. Destination checks, commit and rollback stay ordered.
fn write_stage(writes: Vec<(PathBuf, &[u8])>) -> io::Result<()> {
    use std::io::Write;
    let write = |(path, bytes): &(PathBuf, &[u8])| fs::File::create_new(path)?.write_all(bytes);
    if writes.len() < 32 {
        return writes.iter().try_for_each(write);
    }
    let (left, right) = writes.split_at(writes.len() / 2);
    let mut halves = [(left, Ok(())), (right, Ok(()))];
    let (a, b) = halves.split_at_mut(1);
    super::together(a, b, |(items, result)| {
        *result = items.iter().try_for_each(write)
    });
    halves.into_iter().try_for_each(|(_, result)| result)
}

// A new site can be installed in two renames, independent of file count.
// Never replace a directory or an ownership file created by another writer.
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn publish_new(out: &Path, files: &Files, state: &Path, data: &[u8]) -> io::Result<bool> {
    use rustix::fs::{CWD, RenameFlags, renameat_with};
    let parent = out.parent().unwrap();
    fs::create_dir_all(parent)?;
    let stage = tempfile::Builder::new()
        .prefix(".netbaui-stage-")
        .tempdir_in(parent)?;
    let tree = stage.path().join("site");
    let record = stage.path().join("state");
    let mut dirs = HashSet::new();
    let mut writes = Vec::with_capacity(files.len());
    for (name, file) in files {
        let path = tree.join(name);
        let dir = path.parent().unwrap();
        if !dirs.contains(dir) {
            fs::create_dir_all(dir)?;
            dirs.insert(dir.to_owned());
        }
        writes.push((path, file.data.as_ref()));
    }
    write_stage(writes)?;
    fs::write(&record, data)?;
    let install = |a: &Path, b: &Path| {
        renameat_with(CWD, a, CWD, b, RenameFlags::NOREPLACE).map_err(io::Error::from)
    };
    if let Err(e) = install(&tree, out) {
        return match e.kind() {
            io::ErrorKind::Unsupported | io::ErrorKind::InvalidInput => Ok(false),
            _ => Err(e),
        };
    }
    if let Err(e) = install(&record, state) {
        install(out, &tree)?;
        return Err(e);
    }
    Ok(true)
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
fn publish_new(_: &Path, _: &Files, _: &Path, _: &[u8]) -> io::Result<bool> {
    Ok(false)
}

// The library owns fixed public paths in its checkout. Stage all files before
// replacing those paths and leave other files in dist untouched.
pub(super) fn publish_distribution(
    root: &Path,
    files: &std::collections::BTreeMap<String, Vec<u8>>,
) -> CompileResult<()> {
    let out = root.join("dist");
    let mut checked = HashSet::new();
    let mut changes = vec![];
    for (name, data) in files {
        if !paths::safe_name(name) {
            return Err(conflict(name));
        }
        let dest = out.join(name);
        let existed = inspect(&dest, &mut checked)?.is_some();
        if existed && fs::read(&dest).is_ok_and(|old| old == *data) {
            continue;
        }
        changes.push(Change {
            dest,
            existed,
            data: Some(data),
        });
    }
    if !changes.is_empty() {
        apply(root, &changes, install).map_err(conflict)?;
    }
    Ok(())
}

fn install(from: &Path, to: &Path, exchange: bool) -> io::Result<()> {
    if exchange {
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        {
            use rustix::fs::{CWD, RenameFlags, renameat_with};
            return renameat_with(CWD, from, CWD, to, RenameFlags::EXCHANGE).map_err(Into::into);
        }
        #[cfg(not(any(target_os = "macos", target_os = "linux")))]
        return Err(io::ErrorKind::Unsupported.into());
    }
    fs::rename(from, to)
}

// A small edit usually replaces only an HTML file, its encodings and the
// two manifests. Each exchange leaves the backup in the temporary file.
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn replace_batch(
    parent: &Path,
    changes: &[Change<'_>],
    rename: &impl Fn(&Path, &Path, bool) -> io::Result<()>,
) -> io::Result<bool> {
    use std::{io::Write, os::unix::fs::PermissionsExt};
    let mut staged = Vec::with_capacity(changes.len());
    for change in changes {
        let mut file = tempfile::Builder::new()
            .prefix(".netbaui-stage-")
            .permissions(fs::Permissions::from_mode(0o666))
            .tempfile_in(parent)?;
        file.write_all(change.data.unwrap())?;
        staged.push(file.into_temp_path());
    }
    for (i, change) in changes.iter().enumerate() {
        if let Err(e) = rename(&staged[i], &change.dest, true) {
            let mut failed = vec![];
            for (mut backup, old) in staged.into_iter().zip(&changes[..i]).rev() {
                if fs::rename(&backup, &old.dest).is_err() {
                    backup.disable_cleanup(true);
                    failed.push(backup.to_path_buf());
                }
            }
            if !failed.is_empty() {
                return Err(io::Error::other(format!(
                    "{e}. Rollback incomplete. Backups at {failed:?}"
                )));
            }
            return if i == 0 { Ok(false) } else { Err(e) };
        }
    }
    Ok(true)
}

fn apply(
    parent: &Path,
    changes: &[Change<'_>],
    rename: impl Fn(&Path, &Path, bool) -> io::Result<()>,
) -> io::Result<()> {
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    if changes.len() <= 8
        && changes.iter().all(|c| c.existed && c.data.is_some())
        && replace_batch(parent, changes, &rename)?
    {
        return Ok(());
    }
    fs::create_dir_all(parent)?;
    let staging = tempfile::Builder::new()
        .prefix(".netbaui-stage-")
        .tempdir_in(parent)?;
    let stage = |i: usize| staging.path().join(format!("next-{i}"));
    let backup = |i: usize| staging.path().join(format!("old-{i}"));
    write_stage(
        changes
            .iter()
            .enumerate()
            .filter_map(|(i, c)| c.data.map(|data| (stage(i), data)))
            .collect(),
    )?;
    let mut applied = 0;
    let mut exchanged = vec![false; changes.len()];
    let mut created = vec![];
    let mut prepared = HashSet::new();
    let result = (|| {
        for (i, c) in changes.iter().enumerate() {
            let folder = c.dest.parent().unwrap();
            if prepared.insert(folder) && !folder.exists() {
                created.extend(
                    folder
                        .ancestors()
                        .take_while(|p| !p.exists())
                        .map(Path::to_path_buf),
                );
                fs::create_dir_all(folder)?;
            }
            if c.existed {
                // A successful exchange leaves the original in the staging
                // slot. Unsupported filesystems keep the two-rename path.
                if c.data.is_some() && rename(&stage(i), &c.dest, true).is_ok() {
                    exchanged[i] = true;
                    applied += 1;
                    continue;
                }
                rename(&c.dest, &backup(i), false)?;
            }
            applied += 1;
            if c.data.is_some() {
                rename(&stage(i), &c.dest, false)?;
            }
        }
        Ok(())
    })();
    if let Err(error) = result {
        let mut failed = false;
        for (i, c) in changes[..applied].iter().enumerate().rev() {
            if exchanged[i] {
                failed |= fs::rename(stage(i), &c.dest).is_err();
                continue;
            }
            if c.dest.exists() && fs::rename(&c.dest, stage(i)).is_err() {
                failed = true;
            }
            if c.existed && fs::rename(backup(i), &c.dest).is_err() {
                failed = true;
            }
        }
        for dir in created {
            let _ = fs::remove_dir(dir);
        }
        if failed {
            return Err(io::Error::other(format!(
                "{error}. Rollback incomplete. Backups at {}",
                staging.keep().display()
            )));
        }
        return Err(error);
    }
    // The backup names are already known. Avoid walking the staging tree
    // again on every edit. TempDir still cleans up if anything remains.
    for (i, change) in changes.iter().enumerate() {
        if change.existed {
            let original = if exchanged[i] { stage(i) } else { backup(i) };
            let _ = fs::remove_file(original);
        }
    }
    if fs::remove_dir(staging.path()).is_ok() {
        let _ = staging.keep();
    }
    Ok(())
}

#[test]
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn new_site_never_replaces_an_existing_tree_or_state() {
    let tmp = tempfile::tempdir().unwrap();
    let out = tmp.path().join("site");
    let state = state_path(&out);
    let files = Files::from([(
        "nested/post.html".into(),
        super::File::new("page".into(), b"post".as_slice()),
    )]);
    fs::write(&state, b"other writer").unwrap();
    match publish_new(&out, &files, &state, b"next") {
        Ok(false) => return, // Filesystem does not support exclusive rename.
        Err(e) => assert_eq!(e.kind(), io::ErrorKind::AlreadyExists),
        Ok(true) => panic!("replaced another writer's state"),
    }
    assert_eq!(fs::read(&state).unwrap(), b"other writer");
    assert!(!out.exists());
    fs::remove_file(&state).unwrap();
    assert!(publish_new(&out, &files, &state, b"next").unwrap());
    assert_eq!(fs::read(out.join("nested/post.html")).unwrap(), b"post");
    assert_eq!(fs::read(&state).unwrap(), b"next");
    assert!(publish_new(&out, &files, &state, b"later").is_err());
    assert_eq!(fs::read(&state).unwrap(), b"next");
    assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 2);
}

#[test]
fn distribution_preflights_all_paths_and_preserves_unrelated_files() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    let out = root.join("dist");
    fs::create_dir(&out).unwrap();
    fs::write(out.join("a.js"), b"old").unwrap();
    fs::write(out.join("notes"), b"user").unwrap();
    let mut assets = std::collections::BTreeMap::from([
        ("a.js".into(), b"new".to_vec()),
        ("notes/other.js".into(), b"bad".to_vec()),
    ]);
    assert!(publish_distribution(&root, &assets).is_err());
    assert_eq!(fs::read(out.join("a.js")).unwrap(), b"old");
    assets.remove("notes/other.js");
    assets.insert("nested/b.js".into(), b"added".to_vec());
    publish_distribution(&root, &assets).unwrap();
    assert_eq!(fs::read(out.join("a.js")).unwrap(), b"new");
    assert_eq!(fs::read(out.join("nested/b.js")).unwrap(), b"added");
    assert_eq!(fs::read(out.join("notes")).unwrap(), b"user");
}

#[test]
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn small_replacements_restore_originals_on_a_late_error() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let changes = ["page", "manifest", "state"].map(|name| {
        let dest = root.join(name);
        fs::write(&dest, name).unwrap();
        Change {
            dest,
            existed: true,
            data: Some(b"new"),
        }
    });
    let result = apply(root, &changes, |from, to, exchange| {
        if to == root.join("state") {
            return Err(io::Error::other("simulated failure"));
        }
        install(from, to, exchange)
    });
    assert!(result.is_err());
    for name in ["page", "manifest", "state"] {
        assert_eq!(fs::read_to_string(root.join(name)).unwrap(), name);
    }
    assert_eq!(fs::read_dir(root).unwrap().count(), 3);
    apply(root, &changes, |from, to, exchange| {
        if exchange {
            return Err(io::ErrorKind::Unsupported.into());
        }
        install(from, to, false)
    })
    .unwrap();
    for change in changes {
        assert_eq!(fs::read(change.dest).unwrap(), b"new");
    }
    assert_eq!(fs::read_dir(root).unwrap().count(), 3);
}

#[test]
fn failed_install_restores_replaced_and_retired_files() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let mut changes = vec![];
    for name in ["a", "retired", "b", "state"] {
        let dest = root.join(name);
        fs::write(&dest, name).unwrap();
        changes.push(Change {
            dest,
            existed: true,
            data: (name != "retired").then_some(b"new"),
        });
    }
    for allow_exchange in [false, true] {
        let failed = apply(root, &changes, |from, to, exchange| {
            if to == root.join("state") {
                return Err(io::Error::other("simulated failure"));
            }
            if exchange && !allow_exchange {
                return Err(io::ErrorKind::Unsupported.into());
            }
            install(from, to, exchange)
        });
        assert!(failed.is_err());
        for name in ["a", "retired", "b", "state"] {
            assert_eq!(fs::read_to_string(root.join(name)).unwrap(), name);
        }
        assert_eq!(fs::read_dir(root).unwrap().count(), 4);
    }
}

#[test]
fn parallel_staging_fails_without_replacing_existing_data() {
    let stage = tempfile::tempdir().unwrap();
    for conflict in [0, 48] {
        let dir = stage.path().join(conflict.to_string());
        fs::create_dir(&dir).unwrap();
        let occupied = dir.join(conflict.to_string());
        fs::write(&occupied, b"existing").unwrap();
        let writes = (0..64)
            .map(|i| (dir.join(i.to_string()), b"new".as_slice()))
            .collect();
        assert_eq!(
            write_stage(writes).unwrap_err().kind(),
            io::ErrorKind::AlreadyExists
        );
        assert_eq!(fs::read(&occupied).unwrap(), b"existing");
    }
}

#[cfg(unix)]
#[test]
fn initial_ui_stamp_excludes_recent_changes_and_hard_links() {
    use std::{
        os::unix::fs::MetadataExt,
        time::{Duration, UNIX_EPOCH},
    };
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("ui.js");
    fs::write(&path, "export {};").unwrap();
    let info = path.metadata().unwrap();
    let same = UNIX_EPOCH + Duration::from_secs(info.ctime() as u64);
    let later = same + Duration::from_secs(10);
    assert!(initial_ui(&info, "abc", same).is_none());
    assert!(initial_ui(&info, "abc", later).is_some());
    fs::hard_link(&path, dir.path().join("alias")).unwrap();
    assert!(initial_ui(&path.metadata().unwrap(), "abc", later).is_none());
}
