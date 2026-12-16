//! Windows 98 SE: a Windows 98 style desktop for the eXo collections, our Rust-DOS
//! launchers and PC games. A Tauri (WebView2) window shows the page in web\ (loaded from
//! disk, so it can change without a build), and the backend answers its /api requests directly.
//!
//!   "Windows 98 SE.exe"                    a window (Tauri remembers its size and place)
//!   "Windows 98 SE.exe" --fullscreen       full screen (also: right-click the desktop > Full Screen, or F11; remembered)
//!   "Windows 98 SE.exe" --serve [--read-only]   plain HTTP on 127.0.0.1:DESKTOP98_PORT (the screenshot check)
#![windows_subsystem = "windows"]

mod core;
mod pe;
mod util;
mod win;

use std::path::PathBuf;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

/// The app folder: the one with web\index.html, from the exe's folder up (the exe may be in tauri\target\...).
fn find_home() -> PathBuf {
    if let Ok(h) = std::env::var("DESKTOP98_HOME") {
        return PathBuf::from(h);
    }
    let exe = std::env::current_exe().unwrap_or_default();
    let mut d = exe.parent().map(|p| p.to_path_buf());
    while let Some(p) = d {
        if p.join("web").join("index.html").is_file() {
            return p;
        }
        d = p.parent().map(|p| p.to_path_buf());
    }
    exe.parent().map(|p| p.to_path_buf()).unwrap_or_default()
}

fn to_http(r: core::Resp) -> tauri::http::Response<Vec<u8>> {
    let mut b = tauri::http::Response::builder().status(r.status).header("Content-Type", r.ctype);
    if !r.headers.iter().any(|(k, _)| k == "Cache-Control") {
        b = b.header("Cache-Control", "no-store");
    }
    for (k, v) in r.headers {
        b = b.header(k, v);
    }
    b.body(r.body).unwrap_or_default()
}

/// The chosen screen area's zoom, but never so big that the desktop is less than 480 pixels tall:
/// a small window (or a slip of the slider) must leave the desktop usable.
fn fit_zoom(win: &tauri::WebviewWindow) {
    let mut z = core::scale();
    if let (Ok(size), Ok(sf)) = (win.inner_size(), win.scale_factor()) {
        if size.height > 0 && !win.is_minimized().unwrap_or(false) {
            z = z.min(size.height as f64 / sf / 480.0).max(0.25);
        }
    }
    let _ = win.set_zoom(z);
}

fn serve(port: u16) {
    let server = match tiny_http::Server::http(("127.0.0.1", port)) {
        Ok(s) => s,
        Err(_) => std::process::exit(1),
    };
    for mut rq in server.incoming_requests() {
        std::thread::spawn(move || {
            fn hdr(rq: &tiny_http::Request, n: &'static str) -> Option<String> {
                rq.headers().iter().find(|h| h.field.equiv(n)).map(|h| h.value.as_str().to_string())
            }
            let host = hdr(&rq, "Host").unwrap_or_default();
            let hostname = host.split(':').next().unwrap_or("").to_string();
            if hostname != "127.0.0.1" && hostname != "localhost" {
                let _ = rq.respond(tiny_http::Response::from_string("{\"error\": \"host\"}").with_status_code(403));
                return;
            }
            let (token, range) = (hdr(&rq, "X-Token"), hdr(&rq, "Range"));
            let mut body = vec![];
            let _ = rq.as_reader().read_to_end(&mut body);
            let method = rq.method().as_str().to_string();
            let target = rq.url().to_string();
            let r = core::handle(&core::Req { method: &method, target: &target, token, range, body: &body });
            let mut resp = tiny_http::Response::from_data(r.body).with_status_code(r.status);
            let mut hs = vec![("Content-Type".to_string(), r.ctype)];
            if !r.headers.iter().any(|(k, _)| k == "Cache-Control") {
                hs.push(("Cache-Control".into(), "no-store".into()));
            }
            hs.extend(r.headers);
            for (k, v) in hs {
                if let Ok(h) = tiny_http::Header::from_bytes(k.as_bytes(), v.as_bytes()) {
                    resp.add_header(h);
                }
            }
            let _ = rq.respond(resp);
        });
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let has = |a: &str| args.iter().any(|x| x == a);
    let home = find_home();
    core::init(home.clone(), has("--read-only"));
    if has("--serve") {
        let port = std::env::var("DESKTOP98_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8098);
        serve(port);
        return;
    }
    // full screen when asked (the .bat's "fullscreen"), or when it was left full screen last time
    let fullscreen = has("--fullscreen") || core::read_settings().get("fullscreen").and_then(|v| v.as_bool()).unwrap_or(false);
    core::st().full.store(fullscreen, std::sync::atomic::Ordering::Relaxed);
    // Test runs (the check): a debugging port, their own WebView2 profile, and no saved window place
    let debug_port = std::env::var("DESKTOP98_DEBUG_PORT").ok();
    let data_dir = std::env::var("DESKTOP98_WEBVIEW").map(PathBuf::from).unwrap_or_else(|_| home.join("webview"));
    let mut browser_args =
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,Translate --autoplay-policy=no-user-gesture-required".to_string();
    if let Some(p) = &debug_port {
        browser_args += &format!(" --remote-debugging-port={p}");
    }
    let mut builder = tauri::Builder::default();
    if debug_port.is_none() {
        builder = builder.plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(tauri_plugin_window_state::StateFlags::all() - tauri_plugin_window_state::StateFlags::FULLSCREEN)
                .build(),
        );
    }
    builder
        .register_asynchronous_uri_scheme_protocol("w98", |_ctx, req, responder| {
            std::thread::spawn(move || {
                let target = req.uri().path_and_query().map(|p| p.as_str().to_string()).unwrap_or_else(|| "/".into());
                let hdr = |n: &str| req.headers().get(n).and_then(|v| v.to_str().ok()).map(String::from);
                let r = core::handle(&core::Req {
                    method: req.method().as_str(),
                    target: &target,
                    token: hdr("X-Token"),
                    range: hdr("Range"),
                    body: req.body(),
                });
                responder.respond(to_http(r));
            });
        })
        .setup(move |app| {
            // first start: a centred window, 70% x 85% of the screen; after that the window-state plugin puts it back
            let (mut w, mut h) = (1280.0, 800.0);
            if let Ok(Some(m)) = app.primary_monitor() {
                let (sz, sf) = (m.size(), m.scale_factor());
                w = sz.width as f64 * 0.70 / sf;
                h = sz.height as f64 * 0.85 / sf;
            }
            let url: tauri::Url = "http://w98.localhost/".parse().unwrap();
            let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("Windows 98 SE")
                .inner_size(w, h)
                .center()
                .fullscreen(fullscreen)
                .data_directory(data_dir.clone())
                .additional_browser_args(&browser_args)
                .initialization_script("window.NATIVE98 = true;")
                .zoom_hotkeys_enabled(false)
                .build()?;
            fit_zoom(&win);
            let w2 = win.clone();
            win.on_window_event(move |e| {
                if let tauri::WindowEvent::Resized(_) | tauri::WindowEvent::ScaleFactorChanged { .. } = e {
                    fit_zoom(&w2);
                }
            });
            if let Ok(hwnd) = win.hwnd() {
                core::st().hwnd.store(hwnd.0 as isize, std::sync::atomic::Ordering::Relaxed);
            }
            let handle = app.handle().clone();
            let _ = core::st().ui.set(Box::new(move |cmd| match cmd {
                core::Ui::Zoom(_) => {
                    if let Some(w) = handle.get_webview_window("main") {
                        fit_zoom(&w);
                    }
                }
                core::Ui::FullScreen(on) => {
                    if let Some(w) = handle.get_webview_window("main") {
                        let _ = w.set_fullscreen(on);
                        let _ = w.set_focus();
                    }
                }
                core::Ui::Exit => handle.exit(0),
            }));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Windows 98 SE");
}
