//! Windows 98 Game Launcher: a Windows 98 style desktop for the eXo collections, our Rust-DOS
//! launchers and PC games. A Tauri (WebView2) window shows the page in web\ (loaded from
//! disk, so it can change without a build), and the backend answers its /api requests directly.
//!
//!   "Windows 98 Game Launcher.exe"                    a window (its size and place are kept in settings.json)
//!   "Windows 98 Game Launcher.exe" --fullscreen       full screen (also: right-click the desktop > Full Screen, or F11; remembered)
//!   "Windows 98 Game Launcher.exe" --serve [--read-only]   plain HTTP on 127.0.0.1:DESKTOP98_PORT (the screenshot check)
#![windows_subsystem = "windows"]

mod core;
mod pe;
mod util;
mod web;
mod win;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

/// Where the window was, as a normal window (never full screen), kept in settings.json "window".
#[derive(Clone, Copy)]
struct Place {
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    max: bool,
}

fn saved_place() -> Option<Place> {
    let s = core::read_settings();
    let v = s.get("window")?;
    let n = |k: &str| v.get(k).and_then(|x| x.as_i64());
    let p = Place { x: n("x")? as i32, y: n("y")? as i32, w: n("w")? as u32, h: n("h")? as u32,
                    max: v.get("max").and_then(|x| x.as_bool()).unwrap_or(false) };
    (p.w >= 200 && p.h >= 150).then_some(p)
}

fn save_place(p: &Place) {
    let _ = core::write_settings(vec![("window", serde_json::json!({"x": p.x, "y": p.y, "w": p.w, "h": p.h, "max": p.max}))]);
}

/// The page's title bar draws Restore or Maximize, and hides in full screen
fn tell_state(w: &tauri::WebviewWindow) {
    let max = w.is_maximized().unwrap_or(false);
    let full = w.is_fullscreen().unwrap_or(false) || core::st().full.load(std::sync::atomic::Ordering::Relaxed);
    core::st().max.store(max, std::sync::atomic::Ordering::Relaxed);
    let _ = w.eval(format!("window.onWinState && window.onWinState({{max: {max}, full: {full}}})"));
}

/// Is the middle of the title bar on one of the screens? (A screen may have been unplugged since.)
fn on_a_screen(app: &tauri::App, p: &Place) -> bool {
    let (cx, cy) = (p.x + p.w as i32 / 2, p.y + 10);
    app.available_monitors().unwrap_or_default().iter().any(|m| {
        let (mp, ms) = (m.position(), m.size());
        cx >= mp.x && cx < mp.x + ms.width as i32 && cy >= mp.y && cy < mp.y + ms.height as i32
    })
}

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
    core::taskbar_restore(); // hidden by a desktop that ended while an install script ran (core: taskbar_away)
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
    // test runs leave the window place alone, unless they have a settings copy of their own
    let remember = debug_port.is_none() || std::env::var("DESKTOP98_SETTINGS").is_ok();
    let place: Arc<Mutex<Option<Place>>> = Arc::new(Mutex::new(None));
    let place_at_exit = place.clone();
    tauri::Builder::default()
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
            // first start: a centred window, 70% x 85% of the screen; after that where it was left
            let (mut w, mut h) = (1280.0, 800.0);
            if let Ok(Some(m)) = app.primary_monitor() {
                let (sz, sf) = (m.size(), m.scale_factor());
                w = sz.width as f64 * 0.70 / sf;
                h = sz.height as f64 * 0.85 / sf;
            }
            let url: tauri::Url = "http://w98.localhost/".parse().unwrap();
            let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("Windows 98 Game Launcher")
                .decorations(false) // the page draws Windows 98's title bar and border (host.js)
                .inner_size(w, h)
                .center()
                .visible(false) // shown once it has its place
                .data_directory(data_dir.clone())
                .additional_browser_args(&browser_args)
                .initialization_script("window.NATIVE98 = true;")
                .zoom_hotkeys_enabled(false)
                .build()?;
            let saved = if remember { saved_place().filter(|p| on_a_screen(app, p)) } else { None };
            if let Some(p) = saved {
                let _ = win.set_position(PhysicalPosition::new(p.x, p.y));
                let _ = win.set_size(PhysicalSize::new(p.w, p.h));
                if p.max {
                    let _ = win.maximize();
                }
            }
            *place.lock().unwrap() = saved.or_else(|| {
                let (pos, size) = (win.outer_position().ok()?, win.inner_size().ok()?);
                Some(Place { x: pos.x, y: pos.y, w: size.width, h: size.height, max: false })
            });
            if fullscreen {
                let _ = win.set_fullscreen(true);
            }
            let _ = win.show();
            fit_zoom(&win);
            let w2 = win.clone();
            let place2 = place.clone();
            win.on_window_event(move |e| {
                if let tauri::WindowEvent::Resized(_) | tauri::WindowEvent::ScaleFactorChanged { .. } = e {
                    fit_zoom(&w2);
                    tell_state(&w2);
                }
                // keep the normal window's place: not while it's full screen or minimized
                if let tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) = e {
                    let full = w2.is_fullscreen().unwrap_or(false) || core::st().full.load(std::sync::atomic::Ordering::Relaxed);
                    if !full && !w2.is_minimized().unwrap_or(false) {
                        let max = w2.is_maximized().unwrap_or(false);
                        let mut pl = place2.lock().unwrap();
                        if let Some(p) = pl.as_mut() {
                            p.max = max;
                            if !max {
                                if let (Ok(pos), Ok(size)) = (w2.outer_position(), w2.inner_size()) {
                                    if size.width > 0 && size.height > 0 {
                                        *p = Place { x: pos.x, y: pos.y, w: size.width, h: size.height, max: false };
                                    }
                                }
                            }
                        }
                    }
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
                        tell_state(&w);
                    }
                }
                core::Ui::Window(action) => {
                    if let Some(w) = handle.get_webview_window("main") {
                        let _ = match action.as_str() {
                            "min" => w.minimize(),
                            "max" if w.is_maximized().unwrap_or(false) => w.unmaximize(),
                            "max" => w.maximize(),
                            "close" => w.close(),
                            "drag" => w.start_dragging(),
                            _ => Ok(()),
                        };
                    }
                }
                core::Ui::Exit => handle.exit(0),
                core::Ui::GamesChanged => {
                    if let Some(w) = handle.get_webview_window("main") {
                        let _ = w.eval("window.onGamesChanged && window.onGamesChanged()");
                    }
                }
                core::Ui::PlayFailed(msg) => {
                    if let Some(w) = handle.get_webview_window("main") {
                        let _ = w.eval(format!("window.onPlayFailed && window.onPlayFailed({})", serde_json::json!(msg)));
                    }
                }
            }));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while starting Windows 98 Game Launcher")
        .run(move |_app, event| {
            if let tauri::RunEvent::Exit = event {
                core::taskbar_restore();
                if remember {
                    if let Some(p) = *place_at_exit.lock().unwrap() {
                        save_place(&p);
                    }
                }
            }
        });
}
