//! Internet Explorer's 1998 mode: web pages as they were in a year, from the Wayback Machine
//! (web.archive.org), shown inside the desktop (Claude, 2026-12-17).
//!
//! GET /api/web?ts=1998&url=http://www.yahoo.com/ fetches the archive's copy nearest that time in its
//! original form (web/<ts>id_/<url>, without the archive's own toolbar), and rewrites it for the page's
//! frame: links and frames come back here (the capture's time, so a site stays in its year), pictures,
//! backgrounds and style sheets load from the archive, and scripts are taken out (the frame runs none:
//! it's sandboxed, and the page reads it to show the address and title). Nothing but web.archive.org is
//! ever asked for, and only these GETs.

use regex::bytes::{Captures, Regex as BRegex};
use regex::Regex;
use std::io::Read;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tauri::Url;

pub struct Page {
    pub ctype: String,
    pub body: Vec<u8>,
}

macro_rules! re {
    ($name:ident, $t:ty, $pat:expr) => {
        fn $name() -> &'static $t {
            static R: OnceLock<$t> = OnceLock::new();
            R.get_or_init(|| <$t>::new($pat).unwrap())
        }
    };
}

re!(capture_url, Regex, r"^https?://web\.archive\.org/web/(\d+)(?:[a-z]{2}_)?/(.+)$");
re!(script_re, BRegex, r"(?is)<script\b.*?</script\s*>|<noscript\b[^>]*>|</noscript\s*>");
re!(base_re, BRegex, r#"(?is)<base\b[^>]*?\bhref\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)[^>]*>"#);
re!(tag_re, BRegex, r"(?is)<(a|area|frame|iframe|img|input|body|table|td|th|tr|embed|link|form|meta|layer|ilayer)\b([^>]*)>");
re!(attr_re, BRegex, r#"(?is)(\s)(href|src|lowsrc|background|action|content)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)"#);
re!(refresh_re, BRegex, r#"(?is)http-equiv\s*=\s*["']?refresh"#);
re!(refresh_url, Regex, r"(?i)^(\s*\d*\s*;?\s*url\s*=\s*)(.+)$");

fn agent() -> &'static ureq::Agent {
    static A: OnceLock<ureq::Agent> = OnceLock::new();
    A.get_or_init(|| {
        ureq::AgentBuilder::new()
            .timeout_connect(Duration::from_secs(15))
            .timeout(Duration::from_secs(60))
            .redirects(10)
            .user_agent("Mozilla/4.0 (compatible; MSIE 5.01; Windows 98)")
            .build()
    })
}

/// The last pages shown, so Back and Forward don't ask the archive again
fn cache() -> &'static Mutex<Vec<(String, Arc<Page>)>> {
    static C: OnceLock<Mutex<Vec<(String, Arc<Page>)>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(vec![]))
}

/// What was typed in the Address bar, as an address: "yahoo.com" -> http://yahoo.com/
pub fn normalize(u: &str) -> Option<Url> {
    let u = u.trim();
    let full = if u.contains("://") { u.to_string() } else { format!("http://{u}") };
    let url = Url::parse(&full).ok()?;
    (matches!(url.scheme(), "http" | "https") && url.host_str().is_some()).then_some(url)
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

fn pct(s: &str) -> String {
    percent_encoding::utf8_percent_encode(s, percent_encoding::NON_ALPHANUMERIC).to_string()
}

fn nav_url(ts: &str, abs: &str) -> String {
    format!("/api/web?ts={ts}&url={}", pct(abs))
}

/// The page for /api/web: the archive's copy, or a page that says why there's none
pub fn page(ts: &str, url: &str) -> Arc<Page> {
    let ts: String = ts.chars().filter(|c| c.is_ascii_digit()).take(14).collect();
    // a year alone: the copy nearest the middle of it (the archive counts "1998" from its very end)
    let ts = match ts.len() {
        0..=3 => "19980701".to_string(),
        4 => format!("{ts}0701"),
        _ => ts,
    };
    let Some(url) = normalize(url) else {
        return Arc::new(error_page(&ts, url, "That isn't a web address. Type one such as www.yahoo.com."));
    };
    let key = format!("{ts} {url}");
    if let Some((_, p)) = cache().lock().unwrap().iter().find(|(k, _)| *k == key) {
        return p.clone();
    }
    let p = Arc::new(fetch(&ts, &url));
    let mut c = cache().lock().unwrap();
    c.retain(|(k, _)| *k != key);
    c.push((key, p.clone()));
    let mut total: usize = c.iter().map(|(_, p)| p.body.len()).sum();
    while c.len() > 60 || (total > 40 << 20 && c.len() > 1) {
        total -= c[0].1.body.len();
        c.remove(0);
    }
    p
}

fn fetch(ts: &str, url: &Url) -> Page {
    let year = &ts[..4];
    let resp = match agent().get(&format!("https://web.archive.org/web/{ts}id_/{url}")).call() {
        Ok(r) => r,
        Err(ureq::Error::Status(404, _)) => {
            return error_page(ts, url.as_str(), &format!("The Wayback Machine has no copy of this page from around {year}. Try another year in the Year box, or another address."));
        }
        Err(ureq::Error::Status(code, _)) => {
            return error_page(ts, url.as_str(), &format!("The Wayback Machine couldn't give this page (error {code}). It may be busy: try again in a moment."));
        }
        Err(e) => {
            return error_page(ts, url.as_str(), &format!("The Wayback Machine (web.archive.org) can't be reached. Check that this PC is online.<br><br><small>{}</small>", esc(&e.to_string())));
        }
    };
    // where the archive's redirects ended: the capture's own time and address
    let (cap_ts, orig) = match capture_url().captures(resp.get_url()) {
        Some(m) => (m[1].to_string(), m[2].to_string()),
        None => (ts.to_string(), url.to_string()),
    };
    let mime = resp.content_type().to_ascii_lowercase();
    let ctype = resp.header("Content-Type").unwrap_or("text/html").to_string();
    let mut body = vec![];
    if let Err(e) = resp.into_reader().take(30 << 20).read_to_end(&mut body) {
        return error_page(ts, url.as_str(), &format!("The page stopped coming: {}", esc(&e.to_string())));
    }
    if mime != "text/html" {
        return Page { ctype, body };
    }
    let base = Url::parse(&orig).unwrap_or_else(|_| url.clone());
    // the character set: what the archive says, unless it says UTF-8 (or nothing) of a page that isn't:
    // then Windows' own (1998's pages were mostly that), so "Blizzard Entertainment's" keeps its '
    let said = ctype.to_ascii_lowercase();
    let ctype = if std::str::from_utf8(&body).is_ok() {
        if said.contains("charset") { ctype } else { "text/html; charset=utf-8".into() }
    } else if said.contains("charset") && !said.contains("utf-8") {
        ctype
    } else {
        "text/html; charset=windows-1252".into()
    };
    Page { ctype, body: rewrite(&body, &base, &cap_ts) }
}

fn unq(v: &[u8]) -> String {
    let s = String::from_utf8_lossy(v);
    let s = s.trim();
    let s = s.strip_prefix('"').and_then(|x| x.strip_suffix('"')).or_else(|| s.strip_prefix('\'').and_then(|x| x.strip_suffix('\''))).unwrap_or(s);
    s.trim().replace("&amp;", "&")
}

/// An address in the page, made whole: None for the ones left as they are (#top, mailto:)
fn resolve(base: &Url, v: &str) -> Option<String> {
    let lower = v.to_ascii_lowercase();
    if v.is_empty() || v.starts_with('#') || lower.starts_with("mailto:") || lower.starts_with("data:") {
        return None;
    }
    if lower.starts_with("javascript:") {
        return Some(String::new());
    }
    let u = base.join(v).ok()?;
    matches!(u.scheme(), "http" | "https").then(|| u.to_string())
}

/// The archive's copy made to work in the frame: links back here, the rest from the archive
pub fn rewrite(html: &[u8], page: &Url, ts: &str) -> Vec<u8> {
    let mut base = page.clone();
    if let Some(m) = base_re().captures(html) {
        if let Ok(b) = page.join(&unq(&m[1])) {
            base = b;
        }
    }
    let html = script_re().replace_all(html, &b""[..]);
    let html = base_re().replace_all(&html, &b""[..]);
    let out = tag_re().replace_all(&html, |t: &Captures| {
        let tag = String::from_utf8_lossy(&t[1]).to_ascii_lowercase();
        let refresh = tag == "meta" && refresh_re().is_match(&t[2]);
        let attrs = attr_re().replace_all(&t[2], |a: &Captures| {
            let name = String::from_utf8_lossy(&a[2]).to_ascii_lowercase();
            let v = unq(&a[3]);
            let new = match (tag.as_str(), name.as_str()) {
                ("meta", "content") if refresh => refresh_url().captures(&v).and_then(|m| {
                    let target = resolve(&base, m[2].trim_matches(|c| c == '\'' || c == '"'))?;
                    Some(format!("{}{}", &m[1], nav_url(ts, &target)))
                }),
                ("meta", _) | (_, "content") => None,
                ("a" | "area", "href") | ("frame" | "iframe" | "layer" | "ilayer", "src") | ("form", "action") => {
                    resolve(&base, &v).map(|abs| if abs.is_empty() { "#".into() } else { nav_url(ts, &abs) })
                }
                (_, "href" | "src" | "lowsrc" | "background") => {
                    resolve(&base, &v).map(|abs| if abs.is_empty() { "#".into() } else { format!("https://web.archive.org/web/{ts}im_/{abs}") })
                }
                _ => None,
            };
            match new {
                Some(n) => format!("{}{}=\"{}\"", String::from_utf8_lossy(&a[1]), name, esc(&n)).into_bytes(),
                None => a[0].to_vec(),
            }
        });
        let mut o = b"<".to_vec();
        o.extend_from_slice(&t[1]);
        o.extend_from_slice(&attrs);
        o.push(b'>');
        o
    });
    let mut body = format!("<meta name=\"w98-capture\" content=\"{} {}\">", esc(ts), esc(page.as_str())).into_bytes();
    body.extend_from_slice(&out);
    body
}

/// Internet Explorer's own page for one it can't show
fn error_page(ts: &str, url: &str, why: &str) -> Page {
    let html = format!(
        r##"<html><head><meta name="w98-capture" content="{ts} {u}"><meta name="w98-error" content="1"><title>The page cannot be displayed</title></head>
<body bgcolor="white" style="font-family: Verdana, Tahoma, sans-serif; font-size: 8pt; margin: 18px">
<table width="420" cellpadding="3" cellspacing="5"><tr><td valign="top" style="font-family: Verdana; font-size: 8pt">
<h1 style="font-size: 13pt; font-weight: bold; margin: 0 0 10px">The page cannot be displayed</h1>
<p>{why}</p><hr color="#c0c0c0" noshade>
<p>Please try the following:</p><ul><li>Click the <b>Refresh</b> button, or try again later.</li>
<li>If you typed the page address in the Address bar, make sure that it is spelled correctly.</li>
<li>Pick another year in the <b>Year</b> box: the archive keeps more of some years than others.</li></ul>
<p style="color: #808080">{u}</p></td></tr></table></body></html>"##,
        ts = esc(ts),
        u = esc(url),
        why = why
    );
    Page { ctype: "text/html; charset=utf-8".into(), body: html.into_bytes() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rewrites() {
        let page = Url::parse("http://www.example.com/dir/index.html").unwrap();
        let html = br##"<html><head><script>alert(1)</script></head><body background="bg.gif">
<a href="next.html" target="_top">n</a> <a href='/abs.htm'>a</a> <a href=http://other.com/>o</a>
<a href="#top">t</a> <a href="mailto:x@y.z">m</a> <a href="javascript:void(0)">j</a>
<img src="pics/a.gif" lowsrc="lo.gif"> <frame src="left.html"><form action="/cgi-bin/s">
<meta http-equiv="refresh" content="0; URL=moved.html"></body></html>"##;
        let out = String::from_utf8(rewrite(html, &page, "19981202000000")).unwrap();
        assert!(!out.contains("alert"));
        assert!(out.contains(r#"href="/api/web?ts=19981202000000&amp;url=http%3A%2F%2Fwww%2Eexample%2Ecom%2Fdir%2Fnext%2Ehtml""#), "{out}");
        assert!(out.contains("url=http%3A%2F%2Fwww%2Eexample%2Ecom%2Fabs%2Ehtm"));
        assert!(out.contains("url=http%3A%2F%2Fother%2Ecom%2F"));
        assert!(out.contains(r##"href="#top""##) && out.contains(r#"href="mailto:x@y.z""#) && out.contains(r##"href="#">j"##));
        assert!(out.contains(r#"src="https://web.archive.org/web/19981202000000im_/http://www.example.com/dir/pics/a.gif""#));
        assert!(out.contains(r#"background="https://web.archive.org/web/19981202000000im_/http://www.example.com/dir/bg.gif""#));
        assert!(out.contains("url=http%3A%2F%2Fwww%2Eexample%2Ecom%2Fdir%2Fleft%2Ehtml"));
        assert!(out.contains("0; URL=/api/web?ts=19981202000000&amp;url=http%3A%2F%2Fwww%2Eexample%2Ecom%2Fdir%2Fmoved%2Ehtml"));
        assert!(out.starts_with(r#"<meta name="w98-capture" content="19981202000000 http://www.example.com/dir/index.html">"#));
    }

    #[test]
    fn base_tag() {
        let page = Url::parse("http://a.com/x/y.html").unwrap();
        let out = String::from_utf8(rewrite(br#"<base href="http://b.com/z/"><img src="p.gif">"#, &page, "1998")).unwrap();
        assert!(out.contains("1998im_/http://b.com/z/p.gif") && !out.contains("<base"));
    }

    #[test]
    fn addresses() {
        assert_eq!(normalize("yahoo.com").unwrap().as_str(), "http://yahoo.com/");
        assert!(normalize("ftp://x.com").is_none());
        assert!(normalize("").is_none());
    }
}
