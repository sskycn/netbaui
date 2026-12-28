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
fn check(path: &Path, directory: bool, checked: &mut HashSet<PathBuf>) -> CompileResult<bool> {
    if directory && checked.contains(path) {
        return Ok(true);
    }
    if let Some(parent) = path.parent() {
        check(parent, true, checked)?;
    }
    let exists = match fs::symlink_metadata(path) {
        Ok(info) if directory && info.is_dir() => true,
        Ok(info) if !directory && info.is_file() => true,
        Err(e) if e.kind() == io::ErrorKind::NotFound => false,
        _ => return Err(conflict(path.display())),
    };
    if directory {
        checked.insert(path.to_owned());
    }
    Ok(exists)
}

fn folded(name: &str) -> String {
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
    check(out, true, &mut HashSet::new())?;
    Ok(())
}

#[derive(Serialize, Deserialize)]
struct State {
    format: String,
    source: String,
    files: IndexMap<String, String>,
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

pub fn publish(cfg: &Config, files: &Files, dry_run: bool) -> CompileResult<()> {
    validate(&cfg.src, &cfg.out)?;
    let parent = cfg.out.parent().unwrap();
    let state = parent.join(format!(
        ".{}.netbaui-state.json",
        cfg.out.file_name().unwrap().to_string_lossy()
    ));
    let owner = paths::relative(parent, &cfg.src)?;
    let mut checked = HashSet::new();
    let exists = check(&state, false, &mut checked)?;
    let mut previous = HashMap::new();
    if exists {
        let invalid = || conflict(state.display());
        let old: State = serde_json::from_slice(&fs::read(&state).map_err(|_| invalid())?)
            .map_err(|_| invalid())?;
        if old.format != "netbaui-1" || paths::logical(Path::new(&old.source))? != owner {
            return Err(invalid());
        }
        for (name, hash) in old.files {
            let key = paths::logical(Path::new(&name))?;
            if hash.len() != 64
                || !hash.bytes().all(|b| b.is_ascii_hexdigit())
                || previous.insert(key, hash).is_some()
            {
                return Err(invalid());
            }
        }
    }
    let mut next = State {
        format: "netbaui-1".into(),
        source: owner,
        files: IndexMap::new(),
    };
    let mut changes = vec![];
    let mut names: Vec<_> = previous.keys().chain(files.keys()).collect();
    names.sort_by(|a, b| paths::order(a, b));
    names.dedup();
    let prior: HashMap<_, _> = previous.keys().map(|s| (folded(s), s)).collect();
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
        let dest = cfg.out.join(name);
        let mut existed = check(&dest, false, &mut checked)?;
        if let Some(retired) = prior.get(&key)
            && retired != name
        {
            if cfg.single.is_some() || (existed && !same_entry(&cfg.out.join(retired), &dest)) {
                return Err(conflict(name));
            }
            existed = false;
        }
        let old = previous.get(*name);
        if existed
            && (old.is_none()
                || old != Some(&digest(&fs::read(&dest).map_err(|_| conflict(name))?)))
        {
            return Err(conflict(name));
        }
        let file = files.get(*name);
        if let Some(file) = file {
            next.files.insert((*name).clone(), file.hash.clone());
        } else if cfg.single.is_some() {
            next.files.insert((*name).clone(), old.unwrap().clone());
            continue;
        }
        let current = if existed { old } else { None };
        if current != file.map(|f| &f.hash) {
            changes.push(Change {
                dest,
                existed,
                data: file.map(|f| f.data.as_ref()),
            });
        }
    }
    if dry_run || (exists && changes.is_empty() && previous.len() == next.files.len()) {
        return Ok(());
    }
    let data = serde_json::to_vec(&next).unwrap();
    // Publish the ownership file last. Staging and backups stay on the same filesystem.
    changes.push(Change {
        dest: state,
        existed: exists,
        data: Some(&data),
    });
    apply(parent, &changes, |from, to| fs::rename(from, to)).map_err(|e| conflict(e.to_string()))
}

fn apply(
    parent: &Path,
    changes: &[Change<'_>],
    rename: impl Fn(&Path, &Path) -> io::Result<()>,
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
    let mut created = vec![];
    let result = (|| {
        for (i, c) in changes.iter().enumerate() {
            let folder = c.dest.parent().unwrap();
            if !folder.exists() {
                created.extend(
                    folder
                        .ancestors()
                        .take_while(|p| !p.exists())
                        .map(Path::to_path_buf),
                );
                fs::create_dir_all(folder)?;
            }
            if c.existed {
                rename(&c.dest, &backup(i))?;
            }
            applied += 1;
            if c.data.is_some() {
                rename(&stage(i), &c.dest)?;
            }
        }
        Ok(())
    })();
    if let Err(error) = result {
        let mut failed = false;
        for (i, c) in changes[..applied].iter().enumerate().rev() {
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
    Ok(())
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
    let failed = apply(root, &changes, |from, to| {
        if to == root.join("state") {
            return Err(io::Error::other("simulated failure"));
        }
        fs::rename(from, to)
    });
    assert!(failed.is_err());
    for name in ["a", "retired", "b", "state"] {
        assert_eq!(fs::read_to_string(root.join(name)).unwrap(), name);
    }
    assert_eq!(fs::read_dir(root).unwrap().count(), 4);
}
