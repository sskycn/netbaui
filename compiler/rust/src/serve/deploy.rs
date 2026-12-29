//! Ship only verified public assets. The manifest can contain private SSR
//! plans, so never copy the entire release directory.
use super::release::{Site, Variant};
use netbaui_compiler::ProjectOptions;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io,
    process::{Command, Stdio},
};

fn destination(target: &str) -> Result<(&str, &str), String> {
    let invalid = "NB5002 Expected deployment target [user@]host:/absolute/path";
    let (host, root) = target.split_once(':').ok_or(invalid)?;
    let safe = |part: &str| {
        !matches!(part, "" | "." | "..")
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-'))
    };
    if host.starts_with('-')
        || host.matches('@').count() > 1
        || !host.split('@').all(safe)
        || !root
            .strip_prefix('/')
            .is_some_and(|s| s.split('/').all(safe))
    {
        return Err(invalid.into());
    }
    Ok((host, root))
}

fn activate((host, root): (&str, &str), id: &str, archive: Option<File>) -> Result<String, String> {
    if id.len() != 64
        || !id
            .bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
    {
        return Err("NB5002 Expected a lowercase SHA-256 release ID".into());
    }
    // Only validated path segments and a digest enter the remote command.
    // File names and data travel over stdin.
    let mode = if archive.is_some() {
        "install"
    } else {
        "rollback"
    };
    let script = include_str!("deploy.sh").replace('\'', "'\\''");
    let cmd = format!("sh -c '{script}' netbaui {root} {id} {mode}");
    let output = Command::new("ssh")
        .args([
            "-T",
            "-oBatchMode=yes",
            "-oStrictHostKeyChecking=yes",
            "--",
            host,
            &cmd,
        ])
        .stdin(archive.map_or_else(Stdio::null, Stdio::from))
        .output()
        .map_err(|e| format!("NB8003 Cannot run ssh: {e}"))?;
    if !output.status.success() {
        return Err(format!(
            "NB8003 Remote activation failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

pub fn rollback(target: &str, id: &str, json: bool) -> Result<(), String> {
    let previous = activate(destination(target)?, id, None)?;
    if json {
        println!(
            "{}",
            json!({"release":id,"previous":previous,"activated":true})
        );
    } else {
        println!("Activated {id} on {target} (previous {previous})");
    }
    Ok(())
}

pub fn upload(
    options: ProjectOptions,
    target: &str,
    check: bool,
    json: bool,
) -> Result<(), String> {
    let remote = destination(target)?;
    let site = Site::load(options, None, true)?;
    let mut files = BTreeMap::new();
    for (name, asset) in &site.files {
        for (suffix, variant) in [
            ("", Some(&asset.original)),
            (".br", asset.br.as_ref()),
            (".gz", asset.gzip.as_ref()),
        ] {
            if let Some(file) = variant {
                let path = format!("{name}{suffix}");
                if path.chars().any(char::is_control) || files.insert(path, file).is_some() {
                    return Err("NB8003 Unsupported or duplicate static output path".into());
                }
            }
        }
    }
    if files.is_empty() {
        return Err("NB8003 No public files to deploy".into());
    }
    let mut sums = String::new();
    for (name, variant) in &files {
        sums.push_str(&format!(
            "{}  public/{name}\n",
            variant.etag.trim_matches('"')
        ));
    }
    let id: String = Sha256::digest(&sums)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    let previous = if check {
        None
    } else {
        let archive = stage(&files, &sums)
            .map_err(|e| format!("NB8003 Cannot prepare static tar archive: {e}"))?;
        Some(activate(remote, &id, Some(archive))?)
    };
    if json {
        println!(
            "{}",
            json!({"release":id,"previous":previous,"activated":!check,"files":files.keys().collect::<Vec<_>>()})
        );
    } else {
        println!(
            "{} static release {id} ({} files) for {target}",
            if check { "Verified" } else { "Activated" },
            files.len()
        );
        if let Some(old) = previous
            && !old.is_empty()
        {
            println!("Previous release {old}");
        }
    }
    Ok(())
}

fn stage(files: &BTreeMap<String, &Variant>, sums: &str) -> io::Result<File> {
    let dir = tempfile::tempdir()?;
    for (name, variant) in files {
        let path = dir.path().join("public").join(name);
        fs::create_dir_all(path.parent().unwrap())?;
        let mut dest = File::create_new(path)?;
        io::copy(&mut variant.open()?, &mut dest)?;
    }
    fs::write(dir.path().join("sums"), sums)?;
    let status = Command::new("tar")
        .current_dir(dir.path())
        .env("COPYFILE_DISABLE", "1")
        .args(["-cf", "site.tar", "sums", "public"])
        .status()?;
    if !status.success() {
        return Err(io::Error::other("tar failed"));
    }
    File::open(dir.path().join("site.tar"))
}
