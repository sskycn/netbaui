//! Offline upgrades replay saved mappings. No contract fetch or application edits.
use super::{LIMIT, META, Plan, Workspace, check, hash, read};
use crate::dev::studio::Result;
use netbaui_compiler::ProjectOptions;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::process::ExitCode;

#[derive(Default)]
pub(crate) struct Options {
    pub write: bool,
    pub expect: Option<String>,
    pub rollback: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Backup {
    version: u8,
    settings: String,
    files: Vec<Original>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Original {
    file: String,
    before: Option<String>,
    after_hash: String,
}

fn backup_path(id: &str) -> Result<String> {
    if id.len() != 64
        || !id
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    {
        return Err("Invalid upgrade backup ID".into());
    }
    Ok(format!(".netbaui/upgrades/{id}.json"))
}

fn migrate(ws: Workspace, options: &ProjectOptions) -> Result<Plan> {
    let pages = ws.saved().cloned().collect::<Vec<_>>();
    if pages.is_empty() {
        return ws.empty_plan();
    }
    let plan = ws.batch(pages, Vec::new(), options)?;
    for change in &plan.changes {
        if !matches!(change.kind, "settings" | "create" | "update") {
            return Err(format!(
                "Cannot upgrade {} ({}) · resolve it in Studio first",
                change.file, change.kind
            ));
        }
    }
    Ok(plan)
}

// Capture just the owned changes. The digest also binds the snapshot to the
// expected post-upgrade settings, including when only a helper changed.
fn archive(plan: &Plan, ws: &Workspace) -> Result<(String, String)> {
    let settings = if let Some(meta) = plan.changes.iter().find(|c| c.file == META) {
        hash(&meta.after)
    } else {
        hash(&read(&ws.root, META)?.ok_or("Missing Studio settings")?)
    };
    let mut budget = LIMIT as usize;
    let mut files = Vec::new();
    for change in &plan.changes {
        budget = budget
            .checked_sub(change.before.as_ref().map_or(0, String::len))
            .ok_or("Upgrade backup exceeds 4 MiB")?;
        files.push(Original {
            file: change.file.clone(),
            before: change.before.clone(),
            after_hash: hash(&change.after),
        });
    }
    let text = serde_json::to_string(&Backup {
        version: 1,
        settings,
        files,
    })
    .map_err(|e| e.to_string())?;
    if text.len() > LIMIT as usize {
        return Err("Upgrade backup exceeds 4 MiB".into());
    }
    let id = hash(&text);
    Ok((id, text))
}

fn restore(ws: &Workspace, id: &str, options: &ProjectOptions) -> Result<Plan> {
    let text = read(&ws.root, &backup_path(id)?)?.ok_or("Missing upgrade backup")?;
    if hash(&text) != id {
        return Err("Upgrade backup checksum mismatch".into());
    }
    let saved: Backup = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    if saved.version != 1
        || saved.files.is_empty()
        || read(&ws.root, META)?.as_deref().map(hash) != Some(saved.settings)
    {
        return Err("Invalid backup or Studio settings changed since upgrade".into());
    }
    let mut plan = ws.empty_plan()?;
    for Original {
        file,
        before,
        after_hash,
    } in saved.files
    {
        if file == META {
            let original: super::State =
                serde_json::from_str(before.as_deref().ok_or("Missing prior settings")?)
                    .map_err(|e| e.to_string())?;
            if original.version != 1 {
                return Err("Unsupported prior settings".into());
            }
        } else {
            let name = file
                .strip_prefix(&format!("{}/", ws.src))
                .ok_or("Unexpected backup path")?;
            let allowed = ["scripts", &ws.layouts, &ws.assets].iter().any(|dir| {
                name.strip_prefix(&format!("{dir}/generated/"))
                    .is_some_and(|leaf| !leaf.is_empty() && !leaf.contains(['/', '\\', ':']))
            });
            if !allowed || ws.state.hashes.get(name) != Some(&after_hash) {
                return Err(format!("Unowned backup target {file}"));
            }
        }
        let now = read(&ws.root, &file)?;
        if now.as_deref().map(hash) != Some(after_hash) {
            return Err(format!("File changed since upgrade · {file}"));
        }
        let kind = if before.is_none() {
            "remove"
        } else {
            "restore"
        };
        plan.record(file, now, before.unwrap_or_default(), kind)?;
    }
    ws.check_staged(&plan, options)?;
    Ok(plan)
}

pub(crate) fn run(
    options: ProjectOptions,
    args: Options,
    verify: bool,
    json: bool,
) -> Result<ExitCode> {
    if (verify && args.write) || args.write != args.expect.is_some() {
        return Err("Use --check or --write --expect HASH after reviewing the upgrade".into());
    }
    let ws = Workspace::open(&options)?;
    let mut plan = match &args.rollback {
        Some(id) => restore(&ws, id, &options)?,
        None => migrate(ws, &options)?,
    };
    let files = plan.files();
    let pending = !files.is_empty();
    let mut backup = args.rollback.clone();
    if !pending {
        check(options.clone())?;
    } else if args.rollback.is_none() {
        let current = Workspace::open(&options)?;
        if plan.revision != current.revision {
            return Err(super::STALE.into());
        }
        let (id, text) = archive(&plan, &current)?;
        let path = backup_path(&id)?;
        // Include the snapshot in publication and failed-write recovery, but
        // never expose its contents in a report. Reuse an identical backup.
        match read(&current.root, &path)? {
            Some(existing) if existing != text => {
                return Err("Existing upgrade backup changed".into());
            }
            Some(_) => (),
            None => {
                plan.record(path, None, text, "backup")?;
                plan.changes.rotate_right(1);
            }
        }
        backup = Some(id);
    }
    let digest = hash(&json!([plan.revision, args.rollback, backup, files]).to_string());
    if args.expect.as_ref().is_some_and(|v| *v != digest) {
        return Err("Stale upgrade plan. Preview again before writing".into());
    }
    let status = if !pending {
        "clean"
    } else if !args.write {
        "pending"
    } else {
        let id = backup.as_deref().ok_or("Missing upgrade backup ID")?;
        let path = backup_path(id)?;
        let current = Workspace::open(&options)?;
        plan.apply(&current, || {
            check(options)?;
            if read(&current.root, &path)?.as_deref().map(hash).as_deref() != Some(id) {
                return Err("Backup changed during publication".into());
            }
            Ok(())
        })?;
        if args.rollback.is_some() {
            "restored"
        } else {
            "written"
        }
    };
    if json {
        println!(
            "{}",
            json!({"version":1,"status":status,"planHash":digest,"backup":backup,"files":files})
        );
    } else {
        for change in files {
            println!(
                "{} {}",
                change["kind"].as_str().unwrap(),
                change["file"]
                    .as_str()
                    .unwrap()
                    .replace(char::is_control, "�")
            );
        }
        println!("Upgrade {status}");
        if let Some(id) = backup {
            println!("Backup {id}")
        }
        if status == "pending" {
            println!("Review, then repeat with --write --expect {digest} instead of --check")
        }
    }
    Ok(if verify && pending {
        ExitCode::from(2)
    } else {
        ExitCode::SUCCESS
    })
}
