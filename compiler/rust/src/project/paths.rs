use crate::{CompileResult, html::Location};
use percent_encoding::percent_decode_str;
use std::{
    cmp::Ordering,
    fs,
    path::{Component, Path, PathBuf},
};

pub fn order(a: &str, b: &str) -> Ordering {
    if a.is_ascii() && b.is_ascii() {
        a.cmp(b)
    } else {
        a.encode_utf16().cmp(b.encode_utf16())
    }
}

pub fn logical(path: &Path) -> CompileResult<String> {
    path.to_str()
        .map(|s| normalize(s, std::path::MAIN_SEPARATOR))
        .ok_or_else(|| Location::project().error("NB2003", "Expected a UTF-8 path"))
}

// Resolve configuration paths lexically, before inspecting any output directory.
pub fn resolve(base: &Path, path: impl AsRef<Path>) -> PathBuf {
    let mut result = PathBuf::new();
    for part in base.join(path).components() {
        match part {
            Component::CurDir => (),
            Component::ParentDir => {
                result.pop();
            }
            _ => result.push(part),
        }
    }
    result
}

pub fn relative(from: &Path, to: &Path) -> CompileResult<String> {
    let common = from
        .components()
        .zip(to.components())
        .take_while(|(a, b)| a == b)
        .count();
    if common == 0 && from.is_absolute() {
        return logical(to);
    }
    let mut result = PathBuf::new();
    for _ in from.components().skip(common) {
        result.push("..");
    }
    result.extend(to.components().skip(common));
    logical(&result)
}

pub fn safe_name(name: &str) -> bool {
    !name.contains('\0')
        && !name.split('/').any(|part| matches!(part, "" | "." | ".."))
        && name.split('/').all(|s| {
            let mut parts = Path::new(s).components();
            matches!(parts.next(), Some(Component::Normal(_))) && parts.next().is_none()
        })
}

pub fn read(root: &Path, name: &str, at: &Location) -> CompileResult<Vec<u8>> {
    read_input(root, name, at).map(|(bytes, _)| bytes)
}

pub(super) fn regular(
    root: &Path,
    name: &str,
    at: &Location,
) -> CompileResult<(PathBuf, fs::Metadata)> {
    if !safe_name(name) {
        return Err(at.error("NB2003", "Path must stay inside the resource root"));
    }
    let file = root.join(name);
    let missing = || at.error("NB2001", format!("Missing local file {name}"));
    let actual = fs::canonicalize(&file).map_err(|_| missing())?;
    if actual == file
        && let Ok(info) = fs::metadata(&actual)
        && info.is_file()
    {
        return Ok((file, info));
    }
    Err(at.error("NB2003", "Use a regular file inside src without symlinks"))
}

pub(super) const VERIFY_BUFFER: usize = 64 * 1024;

// Hashing a cached dependency and comparing a publication only need a
// bounded buffer, even for large downloads. The caller checks the path.
pub(super) fn file_digest(path: &Path, buffer: &mut [u8]) -> std::io::Result<String> {
    use sha2::{Digest, Sha256};
    use std::io::Read;
    let mut file = fs::File::open(path)?;
    let mut sha = Sha256::new();
    loop {
        let n = match file.read(buffer) {
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            result => result?,
        };
        if n == 0 {
            return Ok(super::digest_hex(sha.finalize().into()));
        }
        sha.update(&buffer[..n]);
    }
}

pub(super) fn matches_bytes(
    path: &Path,
    expected: &[u8],
    buffer: &mut [u8],
) -> std::io::Result<bool> {
    use std::io::Read;
    let mut file = fs::File::open(path)?;
    for part in expected.chunks(buffer.len()) {
        let buf = &mut buffer[..part.len()];
        file.read_exact(buf)?;
        if part != buf {
            return Ok(false);
        }
    }
    Ok(file.read(&mut buffer[..1])? == 0)
}

// Return the validation metadata from before the read, never a later stat
// that could describe a different version of the file.
pub fn read_input(
    root: &Path,
    name: &str,
    at: &Location,
) -> CompileResult<(Vec<u8>, fs::Metadata)> {
    let (file, info) = regular(root, name, at)?;
    let bytes =
        fs::read(file).map_err(|_| at.error("NB2001", format!("Missing local file {name}")))?;
    Ok((bytes, info))
}

pub fn read_bounded(root: &Path, name: &str, at: &Location, max: usize) -> CompileResult<Vec<u8>> {
    if max == usize::MAX {
        return read(root, name, at);
    }
    let (file, _) = regular(root, name, at)?;
    let missing = || at.error("NB2001", format!("Missing local file {name}"));
    use std::io::Read;
    let mut bytes = vec![];
    fs::File::open(file)
        .map_err(|_| missing())?
        .take(max as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| missing())?;
    if bytes.len() > max {
        return Err(at.error("NB2004", format!("{name} exceeds byte limit")));
    }
    Ok(bytes)
}

pub fn external(raw: &str) -> bool {
    raw.starts_with(['/', '#', '?'])
        || raw.split_once(':').is_some_and(|(scheme, _)| {
            scheme.starts_with(|c: char| c.is_ascii_alphabetic())
                && scheme
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"+.-".contains(&b))
        })
}

pub fn split_url(raw: &str) -> (&str, &str) {
    raw.split_at(raw.find(['?', '#']).unwrap_or(raw.len()))
}

// An encoded separator or dot segment must pass the same checks as a literal one.
pub fn dependency(from: &str, path: &str, at: &Location) -> CompileResult<String> {
    let invalid = || at.error("NB2003", format!("Invalid URL encoding {path}"));
    for (i, _) in path.match_indices('%') {
        if !path
            .as_bytes()
            .get(i + 1..i + 3)
            .is_some_and(|s| s.iter().all(u8::is_ascii_hexdigit))
        {
            return Err(invalid());
        }
    }
    let decoded = percent_decode_str(path)
        .decode_utf8()
        .map_err(|_| invalid())?;
    let outside = || at.error("NB2003", format!("Reference outside src: {path}"));
    let mut dest = PathBuf::from(from);
    dest.pop();
    for part in Path::new(decoded.as_ref()).components() {
        match part {
            Component::Normal(s) => dest.push(s),
            Component::CurDir => (),
            Component::ParentDir if dest.pop() => (),
            _ => return Err(outside()),
        }
    }
    if decoded.contains('\0') {
        return Err(outside());
    }
    logical(&dest)
}

pub fn url(from: &str, to: &str, base: &str) -> String {
    let mut segments = Vec::new();
    let mut target = to.split('/').peekable();
    if base.is_empty() {
        let mut parent = from.split('/').take(from.matches('/').count()).peekable();
        while parent.peek().is_some() && parent.peek() == target.peek() {
            parent.next();
            target.next();
        }
        segments.extend(parent.map(|_| ".."));
    }
    segments.extend(target);
    let mut output = base.to_owned();
    for (i, part) in segments.iter().enumerate() {
        if i > 0 {
            output.push('/');
        }
        for b in part.bytes() {
            if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) {
                output.push(b as char);
            } else {
                use std::fmt::Write;
                write!(output, "%{b:02X}").unwrap();
            }
        }
    }
    output
}

pub fn module_path(from: &str, to: &str) -> String {
    let path = url(from, to, "");
    if path.starts_with("../") {
        path
    } else {
        format!("./{path}")
    }
}

pub fn is_html(name: &str) -> bool {
    name.rsplit_once('.')
        .is_some_and(|(_, ext)| ext.eq_ignore_ascii_case("html") || ext.eq_ignore_ascii_case("htm"))
}

fn normalize(relative: &str, separator: char) -> String {
    relative.replace(separator, "/")
}

#[test]
fn encode_logical_names_after_removing_windows_drive_or_unc_root() {
    for root in [r"C:\site", r"\\server\share\site"] {
        let name = |suffix: &str| normalize(&format!(r"{root}\{suffix}")[root.len() + 1..], '\\');
        let from = name(r"agri\详情\view.html");
        assert_eq!(from, "agri/详情/view.html");
        let css = name(r"_netba\netbaui.css");
        assert_eq!(url(&from, &css, ""), "../../_netba/netbaui.css");
        assert_eq!(url(&from, &css, "/team/ui/"), "/team/ui/_netba/netbaui.css");
        assert_eq!(
            url(&from, &name(r"assets\茶 1#%.svg"), ""),
            "../../assets/%E8%8C%B6%201%23%25.svg"
        );
        assert_eq!(
            module_path(
                &name(r"agri\a.init.js"),
                &name(r"_netba\components\dialog.js")
            ),
            "../_netba/components/dialog.js"
        );
        assert_eq!(
            module_path(&name(r"js\a.js"), &name(r"js\.local.js")),
            "./.local.js"
        );
    }
    assert_eq!(
        url("a.html", &normalize(r"files/a\b.svg", '/'), ""),
        "files/a%5Cb.svg"
    );
}
