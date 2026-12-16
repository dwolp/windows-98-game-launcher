//! Small helpers: paths the way Python's pathlib writes them, text files the way Python reads them.

use serde_json::Value;
use std::path::{Path, PathBuf};

/// base \ rel, with "." and empty parts dropped and / turned into \ (as pathlib does).
pub fn pjoin(base: &str, rel: &str) -> String {
    let rel_abs = rel.len() >= 2 && rel.as_bytes()[1] == b':';
    let mut out: Vec<String> = vec![];
    let src = if rel_abs { rel.to_string() } else { format!("{base}\\{rel}") };
    for (i, part) in src.split(['\\', '/']).enumerate() {
        if part.is_empty() || part == "." {
            if i == 0 && part.is_empty() {
                out.push(String::new()); // \\server or \path
            }
            continue;
        }
        out.push(part.to_string());
    }
    let s = out.join("\\");
    if s.len() == 2 && s.ends_with(':') {
        s + "\\"
    } else {
        s
    }
}

pub fn pstr(p: &Path) -> String {
    let s = p.to_string_lossy();
    // canonicalize() gives \\?\E:\..., which Windows programs and people don't expect
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{rest}");
    }
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        return rest.to_string();
    }
    s.into_owned()
}

pub fn parent(p: &str) -> String {
    Path::new(p).parent().map(pstr).unwrap_or_default()
}

pub fn name_of(p: &Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

pub fn stem_of(p: &Path) -> String {
    p.file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

/// ".exe" style, lower case; "" when there's none (as os.path.splitext).
pub fn ext_of(name: &str) -> String {
    let base = name.rsplit(['\\', '/']).next().unwrap_or(name);
    let trimmed = base.trim_start_matches('.');
    match trimmed.rfind('.') {
        Some(i) => trimmed[i..].to_lowercase(),
        None => String::new(),
    }
}

/// A text file as Python's read_text: BOM dropped, line ends made \n.
pub fn read_text(p: &Path) -> std::io::Result<String> {
    let b = std::fs::read(p)?;
    let b = b.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&b);
    Ok(String::from_utf8_lossy(b).replace("\r\n", "\n").replace('\r', "\n"))
}

/// A text file with Windows line ends, as Python's write_text writes on Windows.
pub fn write_text(p: &Path, s: &str) -> std::io::Result<()> {
    std::fs::write(p, s.replace("\r\n", "\n").replace('\n', "\r\n"))
}

/// The path with symlinks and .. resolved (Python's resolve()), without the \\?\ prefix.
pub fn resolve(p: &Path) -> PathBuf {
    match std::fs::canonicalize(p) {
        Ok(c) => PathBuf::from(pstr(&c)),
        Err(_) => p.to_path_buf(),
    }
}

/// Windows compares paths without case.
pub fn same_path(a: &Path, b: &Path) -> bool {
    pstr(a).trim_end_matches('\\').to_lowercase() == pstr(b).trim_end_matches('\\').to_lowercase()
}

/// Is t inside b (not b itself)?
pub fn is_below(t: &Path, b: &Path) -> bool {
    let (t, b) = (pstr(t).to_lowercase(), pstr(b).trim_end_matches('\\').to_lowercase());
    t.len() > b.len() + 1 && t.starts_with(&b) && t.as_bytes()[b.len()] == b'\\'
}

/// base\rel, or None if rel would leave base.
pub fn inside(base: &Path, rel: &str) -> Option<PathBuf> {
    let b = std::fs::canonicalize(base).ok()?;
    let t = std::fs::canonicalize(b.join(rel.replace('/', "\\"))).ok()?;
    let (b, t) = (PathBuf::from(pstr(&b)), PathBuf::from(pstr(&t)));
    if same_path(&t, &b) || is_below(&t, &b) {
        Some(t)
    } else {
        None
    }
}

/// os.path.relpath(target, start) on the same drive; None across drives.
pub fn relpath(target: &Path, start: &Path) -> Option<String> {
    let t = pstr(target);
    let s = pstr(start);
    let tp: Vec<&str> = t.split('\\').filter(|x| !x.is_empty()).collect();
    let sp: Vec<&str> = s.split('\\').filter(|x| !x.is_empty()).collect();
    if tp.is_empty() || sp.is_empty() || !tp[0].eq_ignore_ascii_case(sp[0]) {
        return None;
    }
    let mut n = 0;
    while n < tp.len() && n < sp.len() && tp[n].to_lowercase() == sp[n].to_lowercase() {
        n += 1;
    }
    let mut parts: Vec<&str> = vec![".."; sp.len() - n];
    parts.extend(&tp[n..]);
    Some(if parts.is_empty() { ".".into() } else { parts.join("\\") })
}

pub fn safe_name(name: &str) -> String {
    let s: String = name.chars().map(|c| if r#"<>:"/\|?*"#.contains(c) { '-' } else { c }).collect();
    s.trim_matches([' ', '.']).to_string()
}

/// a-z0-9 runs, the rest made "-" (the kit's and our ids).
pub fn slug(s: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for c in s.to_lowercase().chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            if dash && !out.is_empty() {
                out.push('-');
            }
            dash = false;
            out.push(c);
        } else {
            dash = true;
        }
    }
    out
}

pub fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

pub fn file_size(p: &Path) -> u64 {
    std::fs::metadata(p).map(|m| m.len()).unwrap_or(0)
}
