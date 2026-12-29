use super::{Files, config::Config, digest, paths};
use crate::{CompileResult, Diagnostic, html::Location};
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs, io,
    path::{Path, PathBuf},
};
use unicode_normalization::UnicodeNormalization;

fn conflict(detail: impl std::fmt::Display) -> Box<Diagnostic> {
    Location::project().error(
        "NB5001",
        format!("Output collision or modified file: {detail}"),
    )
}

// Inspect each ancestor before probing a child. Never follow an output symlink.
fn check_directory(path: &Path, checked: &mut HashSet<PathBuf>) -> CompileResult<()> {
    if checked.contains(path) {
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
    checked.insert(path.to_owned());
    Ok(())
}

fn inspect(path: &Path, checked: &mut HashSet<PathBuf>) -> CompileResult<Option<fs::Metadata>> {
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

pub fn validate(src: &Path, out: &Path) -> CompileResult<()> {
    if out.parent().is_none() {
        return Err(conflict(out.display()));
    }
    let a = PathBuf::from(folded(&paths::logical(src)?));
    let b = PathBuf::from(folded(&paths::logical(out)?));
    if a.starts_with(&b) || b.starts_with(&a) {
        return Err(conflict("src and outDir must be disjoint"));
    }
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
    Some(Snapshot {
        digest: hash.into(),
        device: info.dev(),
        inode: info.ino(),
        size: info.len(),
        changed,
        modified: (info.mtime(), info.mtime_nsec()),
    })
}

#[cfg(not(unix))]
fn snapshot(_: &fs::Metadata, _: &str, _: Option<&fs::Metadata>) -> Option<Snapshot> {
    None
}

#[derive(Default, Serialize, Deserialize)]
struct State {
    format: String,
    source: String,
    files: IndexMap<String, String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    brotli: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    gzip: Vec<String>,
}

#[derive(Default)]
pub(super) struct Publication {
    pub(super) verified: Verified,
    // Only multi-page publications have a complete, sorted set of output names.
    canonical: Option<(String, State)>,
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
) -> CompileResult<Publication> {
    validate(&cfg.src, &cfg.out)?;
    let parent = cfg.out.parent().unwrap();
    let state = state_path(&cfg.out);
    let owner = paths::relative(parent, &cfg.src)?;
    let mut checked = HashSet::new();
    let state_info = inspect(&state, &mut checked)?;
    let exists = state_info.is_some();
    let prior_state;
    let mut unchanged_names = false;
    let old = if exists {
        // Always read the ownership file. Only the exact bytes we published
        // can vouch for a previously checked set of paths and their order.
        let bytes = fs::read(&state).map_err(|_| conflict(state.display()))?;
        if let Some((hash, cached)) = last.and_then(|p| p.canonical.as_ref())
            && cached.source == owner
            && digest(&bytes) == *hash
        {
            unchanged_names = cached.files.len() == files.len()
                && files.keys().all(|name| cached.files.contains_key(name));
            cached
        } else {
            prior_state = read_state(&bytes, &state, &owner)?;
            &prior_state
        }
    } else {
        prior_state = State::default();
        &prior_state
    };
    let previous = &old.files;
    let variants: HashSet<_> = old.brotli.iter().chain(&old.gzip).collect();
    let mut next = State {
        format: "netbaui-1".into(),
        source: owner,
        files: IndexMap::with_capacity(files.len()),
        brotli: vec![],
        gzip: vec![],
    };
    let mut changes = vec![];
    let mut snapshots = Verified::new();
    let mut installed = vec![];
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
    for name in &names {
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
        let old = previous.get(*name);
        let file = files.get(*name);
        if let Some(info) = &existing {
            let saved = old.ok_or_else(|| conflict(name))?;
            if let Some(item) = file.filter(|item| &item.hash == saved) {
                let current = last.and_then(|_| snapshot(info, saved, state_info.as_ref()));
                let reuse = current.is_some()
                    && current.as_ref() == last.and_then(|p| p.verified.get(*name));
                if !reuse
                    && fs::read(&dest).map_err(|_| conflict(name))?.as_slice() != item.data.as_ref()
                {
                    return Err(conflict(name));
                }
                if let Some(current) = current {
                    snapshots.insert((*name).clone(), current);
                }
            } else if digest(&fs::read(&dest).map_err(|_| conflict(name))?) != *saved {
                // Every replacement and retirement must verify the old bytes.
                return Err(conflict(name));
            }
        }
        let variant = variants.contains(*name);
        if let Some(file) = file {
            next.files.insert((*name).clone(), file.hash.clone());
            if file.owner.starts_with("br:") {
                next.brotli.push((*name).clone());
            } else if file.owner.starts_with("gz:") {
                next.gzip.push((*name).clone());
            }
        } else if cfg.single.is_some()
            && !(variant
                && name
                    .strip_suffix(".br")
                    .or_else(|| name.strip_suffix(".gz"))
                    .is_some_and(|source| files.contains_key(source)))
        {
            // Retain other pages and their encodings, never a stale encoding
            // of a file republished by this single-document compilation.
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
            && previous.len() == next.files.len()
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
                .and_then(|p| p.canonical.as_ref())
                .filter(|_| unchanged_names)
                .map(|(hash, _)| (hash.clone(), next)),
        });
    }
    let data = serde_json::to_vec(&next).unwrap();
    // Publish the ownership file last. Staging and backups stay on the same filesystem.
    changes.push(Change {
        dest: state.clone(),
        existed: exists,
        data: Some(&data),
    });
    apply(parent, &changes, install).map_err(|e| conflict(e.to_string()))?;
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
        canonical: cfg.single.is_none().then(|| (digest(&data), next)),
    })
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

fn apply(
    parent: &Path,
    changes: &[Change<'_>],
    rename: impl Fn(&Path, &Path, bool) -> io::Result<()>,
) -> io::Result<()> {
    fs::create_dir_all(parent)?;
    let staging = tempfile::Builder::new()
        .prefix(".netbaui-stage-")
        .tempdir_in(parent)?;
    let stage = |i: usize| staging.path().join(format!("next-{i}"));
    let backup = |i: usize| staging.path().join(format!("old-{i}"));
    for (i, c) in changes.iter().enumerate() {
        if let Some(data) = c.data {
            fs::write(stage(i), data)?;
        }
    }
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
