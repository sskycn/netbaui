//! Commit validated changes in order and roll back a failed install.
use super::{Change, Files};
use std::{
    collections::HashSet,
    fs, io,
    path::{Path, PathBuf},
};

// Stage independent files together for large sites. Only the private stage
// is written concurrently. Destination checks, commit and rollback stay ordered.
pub(super) fn write_stage(writes: Vec<(PathBuf, &[u8])>) -> io::Result<()> {
    use std::io::Write;
    let write = |(path, bytes): &(PathBuf, &[u8])| fs::File::create_new(path)?.write_all(bytes);
    if writes.len() < 32 {
        return writes.iter().try_for_each(write);
    }
    let (left, right) = writes.split_at(writes.len() / 2);
    let mut halves = [(left, Ok(())), (right, Ok(()))];
    let (a, b) = halves.split_at_mut(1);
    super::super::together(a, b, |(items, result)| {
        *result = items.iter().try_for_each(write)
    });
    halves.into_iter().try_for_each(|(_, result)| result)
}

// A new site can be installed in two renames, independent of file count.
// Never replace a directory or an ownership file created by another writer.
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub(super) fn publish_new(
    out: &Path,
    files: &Files,
    state: &Path,
    data: &[u8],
) -> io::Result<bool> {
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
pub(super) fn publish_new(_: &Path, _: &Files, _: &Path, _: &[u8]) -> io::Result<bool> {
    Ok(false)
}

pub(super) fn install(from: &Path, to: &Path, exchange: bool) -> io::Result<()> {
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

pub(super) fn apply(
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
