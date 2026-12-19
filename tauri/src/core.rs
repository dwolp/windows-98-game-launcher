//! The desktop's backend (it was server.py, in Python, until 2026-12-16): the /api addresses
//! the page uses, for the window (Tauri's w98:// protocol) and the screenshot check (--serve, plain HTTP).

use crate::util::*;
use crate::win;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock, Mutex, OnceLock, RwLock};
use std::time::SystemTime;

// ------------------------------------------------------------------ state

pub enum Ui {
    Zoom(f64),
    FullScreen(bool),
    Exit,
    /// eXo's setup closed: the page reads the games again (installed or not)
    GamesChanged,
    /// "Play in Rust-DOS" didn't start the game: the page says why
    PlayFailed(String),
    /// the page's Windows 98 title bar: "min", "max" (or back), "close", "drag"
    Window(String),
}

pub struct Paths {
    pub rustdos: PathBuf,
    pub launchers: PathBuf,
    pub library: PathBuf,
}

impl Paths {
    /// The eXo + Rust-DOS kit: this app's kit\ folder (until 2026-12-17 it lived in Rust-DOS's folder,
    /// as exo-kit\). Without Rust-DOS there's none to use.
    fn kit(&self) -> PathBuf {
        if self.rustdos.as_os_str().is_empty() {
            return PathBuf::from("<no Rust-DOS>"); // a name no file can have
        }
        st().home.join("kit")
    }
    fn rustdos_list(&self) -> PathBuf {
        self.rustdos.parent().unwrap_or(&self.rustdos).join("rust-dos (games list).bat")
    }
}

#[derive(Clone)]
pub struct Coll {
    pub key: String,
    pub name: String,
    pub root: PathBuf,
    pub platform: String,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Game {
    pub id: String,
    pub c: String,
    pub t: String,
    pub y: String,
    pub g: String,
    pub d: String,
    pub p: String,
    pub app: String,
    pub notes: String,
    #[serde(default)]
    pub man: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub args: String,
    /// eXo's MusicPath: the game's theme music, when eXo names it (most are found by name in Music\<platform>)
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub mus: String,
    /// eXo's community star rating (0 to 5) and how many voted for it (0: not rated)
    #[serde(default)]
    pub sr: f32,
    #[serde(default)]
    pub sv: u32,
}

#[derive(Default)]
pub struct GameList {
    pub games: Vec<Game>,
    pub by_id: HashMap<String, usize>,
}

impl GameList {
    pub fn get(&self, id: &str) -> Option<&Game> {
        self.by_id.get(id).map(|&i| &self.games[i])
    }
}

type ImgIndex = HashMap<String, (u32, String)>;
/// a collection's gameplay screenshots: each game's (lower-case file name without -NN) pictures, in number order
type ShotIndex = HashMap<String, Vec<String>>;
/// a collection's music folder: each file's lower-case name without its extension, and its path
type MusicIndex = HashMap<String, String>;

pub struct St {
    pub home: PathBuf,
    pub web: PathBuf,
    cache: PathBuf,
    recent: PathBuf,
    settings: PathBuf,
    pub readonly: bool,
    pub token: String,
    pub paths: RwLock<Paths>,
    colls: RwLock<Vec<Coll>>,
    games: RwLock<Arc<GameList>>,
    img: Mutex<HashMap<String, Arc<ImgIndex>>>,
    img_locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    shots: Mutex<HashMap<String, Arc<ShotIndex>>>,
    music: Mutex<HashMap<String, Arc<MusicIndex>>>,
    flags: Mutex<HashMap<String, (bool, bool)>>,
    icons: Mutex<HashMap<(String, u32), Option<Arc<Vec<u8>>>>>,
    apply: Mutex<(bool, String)>,
    apply_queue: Mutex<Vec<String>>,
    /// the kit's apply as it goes: collection, games done, games in all, and each finished one's summary
    apply_prog: Mutex<(String, usize, usize, Vec<String>)>,
    files: Mutex<()>,
    watchers: AtomicUsize,
    claimed: Mutex<HashSet<u32>>,
    plays: Mutex<()>,
    pub hwnd: AtomicIsize,
    pub full: AtomicBool,
    /// the app's window is maximized (the title bar draws Restore, and no border)
    pub max: AtomicBool,
    pub ui: OnceLock<Box<dyn Fn(Ui) + Send + Sync>>,
}

static ST: OnceLock<St> = OnceLock::new();

pub fn st() -> &'static St {
    ST.get().expect("state")
}

const OURS: [&str; 2] = ["own", "pc"]; // games we added ourselves: Rust-DOS launchers, and PC games
const KEYS: [&str; 3] = ["w9x", "w3x", "dos"];

fn platform(key: &str) -> &'static str {
    match key {
        "w9x" => "Windows 9x",
        "w3x" => "Windows 3x",
        _ => "MS-DOS",
    }
}
fn kit_key(key: &str) -> &'static str {
    match key {
        "w9x" => "exo",
        "dos" => "exodos",
        _ => "exowin3x",
    }
}
fn coll_default_name(key: &str) -> &'static str {
    match key {
        "w9x" => "Windows 9x Games",
        "w3x" => "Windows 3.x Games",
        _ => "MS-DOS Games",
    }
}
fn list_file(key: &str) -> &'static str {
    match key {
        "w9x" => "games.txt",
        "dos" => "dos-games.txt",
        _ => "win3x-games.txt",
    }
}
fn apply_cmd(key: &str) -> &'static str {
    match key {
        "w9x" => "apply",
        "dos" => "dosapply",
        _ => "w3apply",
    }
}

macro_rules! re {
    ($name:ident, $pat:expr) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($pat).unwrap());
    };
}

pub fn init(home: PathBuf, readonly: bool) {
    let settings = std::env::var("DESKTOP98_SETTINGS").map(PathBuf::from).unwrap_or_else(|_| home.join("settings.json"));
    let token: String = {
        use rand::Rng;
        let mut r = rand::thread_rng();
        (0..16).map(|_| format!("{:02x}", r.gen::<u8>())).collect()
    };
    let st0 = St {
        web: home.join("web"),
        cache: home.join("games-cache.json"),
        recent: home.join("recent.json"),
        settings,
        readonly,
        token,
        paths: RwLock::new(Paths { rustdos: PathBuf::new(), launchers: PathBuf::new(), library: PathBuf::new() }),
        colls: RwLock::new(vec![]),
        games: RwLock::new(Arc::new(GameList::default())),
        img: Mutex::new(HashMap::new()),
        img_locks: Mutex::new(HashMap::new()),
        shots: Mutex::new(HashMap::new()),
        music: Mutex::new(HashMap::new()),
        flags: Mutex::new(HashMap::new()),
        icons: Mutex::new(HashMap::new()),
        apply: Mutex::new((false, String::new())),
        apply_queue: Mutex::new(vec![]),
        apply_prog: Mutex::new((String::new(), 0, 0, vec![])),
        files: Mutex::new(()),
        watchers: AtomicUsize::new(0),
        claimed: Mutex::new(HashSet::new()),
        plays: Mutex::new(()),
        hwnd: AtomicIsize::new(0),
        full: AtomicBool::new(false),
        max: AtomicBool::new(false),
        ui: OnceLock::new(),
        home,
    };
    let _ = ST.set(st0);
    *st().paths.write().unwrap() = paths_from_settings();
    ensure_kit();
    reload_games();
}

/// The folders from settings.json. Rust-DOS's is what Setup (the first start) or Games Setup was
/// told, nothing until then; what settings.json doesn't say comes from it: Launchers and library
/// beside its folder, as in E:\rust-dos\{rust-dos, Launchers, library}.
fn paths_from_settings() -> Paths {
    let s0 = read_settings();
    let set = |k: &str| s0.get(k).and_then(Value::as_str).filter(|v| !v.is_empty()).map(PathBuf::from);
    let rustdos = set("rustdos").unwrap_or_default();
    let beside = if rustdos.as_os_str().is_empty() { st().home.clone() } else { rustdos.parent().map(Path::to_path_buf).unwrap_or_else(|| rustdos.clone()) };
    Paths {
        launchers: set("launchers").unwrap_or_else(|| beside.join("Launchers")),
        library: set("library").unwrap_or_else(|| beside.join("library")),
        rustdos,
    }
}

/// The eXo kit is this app's kit\ folder. With Rust-DOS set:
/// - the first time, what the kit had in Rust-DOS's folder (exo-kit\, where it lived until 2026-12-17)
///   comes along: kit.ini, the games lists, profile maps, play log and cache\ (the eXoWin9x games'
///   C: drives, with their saves). The old folder is only read.
/// - what's still missing comes from kit\defaults (a fresh kit.ini, games lists with *)
/// - kit.ini's rustdos= says where Rust-DOS is (kit.ps1 reads it)
/// - the hooks in eXo's games name kit.ps1 by its full path: when the kit is somewhere new (moved
///   from exo-kit\, or this folder was moved), each collection's games get them again
fn ensure_kit() {
    let k = st().home.join("kit");
    let rd = rustdos();
    if st().readonly || rd.as_os_str().is_empty() || !k.join("kit.ps1").is_file() || !rd.join("rust-dos.exe").is_file() {
        return;
    }
    let old = rd.join("exo-kit");
    if !k.join("kit.ini").is_file() && old.join("kit.ini").is_file() {
        copy_missing(&old, &k);
    }
    copy_missing(&k.join("defaults"), &k);
    let ini = kit_ini();
    if !ini.get("rustdos").is_some_and(|v| same_path(Path::new(v), &rd)) {
        let _ = edit_kit_ini("rustdos", &pstr(&rd));
    }
    if !ini.get("kitdir").is_some_and(|v| same_path(Path::new(v), &k)) {
        for key in coll_paths().keys() {
            run_apply(key);
        }
        let _ = edit_kit_ini("kitdir", &pstr(&k));
    }
}

/// Files and folders of `from` that `to` doesn't have, copied (what's there already stays)
fn copy_missing(from: &Path, to: &Path) {
    let _ = std::fs::create_dir_all(to);
    for e in std::fs::read_dir(from).into_iter().flatten().flatten() {
        let (src, dst) = (e.path(), to.join(e.file_name()));
        if src.is_dir() {
            if e.file_name() != "defaults" {
                copy_missing(&src, &dst);
            }
        } else if !dst.exists() {
            let _ = std::fs::copy(&src, &dst);
        }
    }
}

fn kit() -> PathBuf {
    st().paths.read().unwrap().kit()
}

fn rustdos() -> PathBuf {
    st().paths.read().unwrap().rustdos.clone()
}

pub fn games() -> Arc<GameList> {
    st().games.read().unwrap().clone()
}

fn colls() -> Vec<Coll> {
    st().colls.read().unwrap().clone()
}

// --------------------------------------------------------------- settings

pub fn read_settings() -> Map<String, Value> {
    std::fs::read(&st().settings)
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default()
}

/// Write a file whole or not at all: a temporary file beside it, then swapped in.
fn write_whole(p: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let tmp = p.with_extension("tmp");
    std::fs::write(&tmp, bytes)?;
    std::fs::rename(&tmp, p)
}

pub fn write_settings(changes: Vec<(&str, Value)>) -> std::io::Result<()> {
    let _one = st().files.lock().unwrap();
    let mut s0 = read_settings();
    for (k, v) in changes {
        if v.is_null() {
            s0.remove(k); // null: forget it
        } else {
            s0.insert(k.to_string(), v);
        }
    }
    let mut buf = Vec::new();
    let fmt = serde_json::ser::PrettyFormatter::with_indent(b" ");
    let mut ser = serde_json::Serializer::with_formatter(&mut buf, fmt);
    s0.serialize(&mut ser).map_err(std::io::Error::other)?;
    write_whole(&st().settings, &buf)
}

fn hidden() -> HashSet<String> {
    read_settings()
        .get("hidden")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
        .unwrap_or_default()
}

pub fn scale() -> f64 {
    read_settings().get("scale").and_then(Value::as_f64).filter(|s| *s > 0.0).unwrap_or(1.0)
}

// ------------------------------------------------------------ collections

re!(INI_LINE, r"^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$");
re!(YEARS_DIR, r"^\d\d-\d\d$");

fn kit_ini() -> HashMap<String, String> {
    let mut out = HashMap::new();
    if let Ok(t) = read_text(&kit().join("kit.ini")) {
        for l in t.lines() {
            if let Some(m) = INI_LINE.captures(l) {
                if !l.trim_start().starts_with('#') {
                    out.insert(m[1].to_lowercase(), m[2].to_string());
                }
            }
        }
    }
    out
}

fn kit_ok() -> bool {
    kit().join("kit.ps1").is_file()
}

/// The collections' eXo folders (D:\eXoDOS\eXo), by key. With Rust-DOS and its kit they're kept in
/// the kit's kit.ini (its bats and other desktops use them too); without, in settings.json.
fn coll_paths() -> HashMap<&'static str, String> {
    let mut out = HashMap::new();
    if kit_ok() && kit().join("kit.ini").is_file() {
        let ini = kit_ini();
        for key in KEYS {
            if let Some(v) = ini.get(kit_key(key)).filter(|v| !v.is_empty()) {
                out.insert(key, v.clone());
            }
        }
    } else if let Some(m) = read_settings().get("collections").and_then(Value::as_object) {
        for key in KEYS {
            if let Some(v) = m.get(key).and_then(Value::as_str).filter(|v| !v.is_empty()) {
                out.insert(key, v.to_string());
            }
        }
    }
    out
}

/// settings.json keeps a copy of the collections, so they stay when Rust-DOS's folder is cleared.
fn save_coll_paths(m: &HashMap<&'static str, String>) -> std::io::Result<()> {
    let obj: Map<String, Value> = m.iter().map(|(k, v)| (k.to_string(), json!(v))).collect();
    write_settings(vec![("collections", Value::Object(obj))])
}

/// Rust-DOS's folder was just set: the kit gets the collections it doesn't have (and puts its hooks
/// in), and settings.json gets the ones only the kit had.
fn sync_kit_collections() {
    if !kit_ok() {
        return;
    }
    let ini = kit_ini();
    let mut mine: HashMap<&'static str, String> = HashMap::new();
    if let Some(m) = read_settings().get("collections").and_then(Value::as_object) {
        for key in KEYS {
            if let Some(v) = m.get(key).and_then(Value::as_str).filter(|v| !v.is_empty()) {
                mine.insert(key, v.to_string());
            }
        }
    }
    for key in KEYS {
        match ini.get(kit_key(key)).filter(|v| !v.is_empty()) {
            Some(v) => {
                mine.insert(key, v.clone());
            }
            None => {
                if let Some(v) = mine.get(key) {
                    if edit_kit_ini(kit_key(key), v).is_ok() {
                        run_apply(key);
                    }
                }
            }
        }
    }
    let _ = save_coll_paths(&mine);
}

fn coll_name(key: &str, root: &Path) -> String {
    let n = name_of(root);
    if key == "w9x" && YEARS_DIR.is_match(&n) {
        return format!("Windows {n} Games"); // eXoWin9x's 95-97 part
    }
    coll_default_name(key).to_string()
}

fn load_collections() -> Vec<Coll> {
    let (paths, hid) = (coll_paths(), hidden());
    let mut out = vec![];
    for key in KEYS {
        if let Some(v) = paths.get(key) {
            if !hid.contains(key) {
                let root = Path::new(v).parent().map(Path::to_path_buf).unwrap_or_default();
                out.push(Coll { key: key.into(), name: coll_name(key, &root), root, platform: platform(key).into() });
            }
        }
    }
    out
}

fn platform_xml(root: &Path, platform: &str) -> PathBuf {
    root.join("Data").join("Platforms").join(format!("{platform}.xml"))
}

// -------------------------------------------------------------- game list

fn read_platform(key: &str, root: &Path, plat: &str) -> Vec<Game> {
    use quick_xml::events::Event;
    let mut games = vec![];
    let Ok(mut rd) = quick_xml::Reader::from_file(platform_xml(root, plat)) else { return games };
    let mut buf = Vec::new();
    let mut depth = 0usize; // 1 = inside <Game>, 2 = in one of its fields
    let mut field = String::new();
    let mut vals: HashMap<String, String> = HashMap::new();
    let root_s = pstr(root);
    loop {
        match rd.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let name = String::from_utf8_lossy(e.name().as_ref()).into_owned();
                if depth == 0 && name == "Game" {
                    depth = 1;
                    vals.clear();
                } else if depth >= 1 {
                    depth += 1;
                    if depth == 2 {
                        field = name;
                        vals.entry(field.clone()).or_default();
                    }
                }
            }
            Ok(Event::Text(t)) if depth == 2 => {
                // XML makes line ends \n (an escaped &#13; stays)
                let raw = String::from_utf8_lossy(&t).replace("\r\n", "\n").replace('\r', "\n");
                let txt = quick_xml::escape::unescape(&raw).map(|c| c.into_owned()).unwrap_or(raw.clone());
                vals.entry(field.clone()).or_default().push_str(&txt);
            }
            Ok(Event::CData(t)) if depth == 2 => {
                vals.entry(field.clone()).or_default().push_str(&String::from_utf8_lossy(&t));
            }
            Ok(Event::End(_)) if depth >= 1 => {
                depth -= 1;
                if depth == 0 {
                    let v = |k: &str| vals.get(k).map(|s| s.trim().to_string()).unwrap_or_default();
                    if v("Hide").to_lowercase() != "true" {
                        let (app, title) = (v("ApplicationPath"), v("Title"));
                        if !app.is_empty() && !title.is_empty() {
                            let date = v("ReleaseDate");
                            let y = date.get(..4).filter(|y| y.chars().all(|c| c.is_ascii_digit())).unwrap_or("").to_string();
                            let genre = v("Genre").split(';').next().unwrap_or("").trim().to_string();
                            let man = v("ManualPath");
                            let mus = v("MusicPath");
                            let sv: u32 = v("CommunityStarRatingTotalVotes").parse().unwrap_or(0);
                            let sr: f32 = v("CommunityStarRating").parse().unwrap_or(0.0);
                            games.push(Game {
                                id: format!("{key}:{}", v("ID")),
                                c: key.into(),
                                t: title,
                                y,
                                g: if genre.is_empty() { "Other".into() } else { genre },
                                d: v("Developer"),
                                p: v("Publisher"),
                                app: pjoin(&root_s, &app),
                                notes: v("Notes"),
                                man: if man.is_empty() { String::new() } else { pjoin(&root_s, &man) },
                                args: String::new(),
                                mus: if mus.is_empty() { String::new() } else { pjoin(&root_s, &mus) },
                                sr: if sv > 0 { sr } else { 0.0 },
                                sv: if sr > 0.0 { sv } else { 0 },
                            });
                        }
                    }
                }
            }
            Ok(Event::Empty(_)) => {}
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    games
}

fn own_launchers() -> Vec<Game> {
    let dir = st().paths.read().unwrap().launchers.clone();
    let mut bats: Vec<PathBuf> = std::fs::read_dir(&dir)
        .map(|rd| rd.flatten().map(|e| e.path()).filter(|p| ext_of(&name_of(p)) == ".bat").collect())
        .unwrap_or_default();
    bats.sort_by_key(|p| pstr(p).to_lowercase());
    bats.iter()
        .map(|bat| {
            let name = stem_of(bat).replace(" (Rust-DOS test build)", " (test build)").replace(" (Rust-DOS)", "");
            Game {
                id: format!("own:{}", name_of(bat)),
                c: "own".into(),
                t: name,
                g: "CD Games".into(),
                app: pstr(bat),
                ..Default::default()
            }
        })
        .collect()
}

fn pc_games() -> Vec<Game> {
    let s0 = read_settings();
    let Some(list) = s0.get("pc").and_then(Value::as_array) else { return vec![] };
    list.iter()
        .map(|x| Game {
            id: format!("pc:{}", s(x, "id")),
            c: "pc".into(),
            t: s(x, "t").into(),
            y: s(x, "y").into(),
            g: "PC Games".into(),
            app: s(x, "app").into(),
            args: s(x, "args").into(),
            ..Default::default()
        })
        .collect()
}

fn sources(cs: &[Coll]) -> Vec<String> {
    let mut out = vec!["v4 (ratings)".to_string(), pstr(&st().paths.read().unwrap().launchers)];
    for c in cs {
        let xml = platform_xml(&c.root, &c.platform);
        let mt = std::fs::metadata(&xml)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
            .map(|d| d.as_secs_f64())
            .unwrap_or(0.0);
        out.push(format!("{}|{}", pstr(&xml), mt));
    }
    out
}

fn load_games(cs: &[Coll]) -> Vec<Game> {
    let src = sources(cs);
    let cache = &st().cache;
    if let Ok(b) = std::fs::read(cache) {
        if let Ok(v) = serde_json::from_slice::<Value>(&b) {
            if v.get("sources") == Some(&json!(src)) {
                if let Ok(mut gs) = serde_json::from_value::<Vec<Game>>(v["games"].clone()) {
                    gs.retain(|g| !OURS.contains(&g.c.as_str()));
                    gs.extend(own_launchers());
                    gs.extend(pc_games());
                    return gs;
                }
            }
        }
    }
    let mut gs = vec![];
    for c in cs {
        if platform_xml(&c.root, &c.platform).exists() {
            gs.extend(read_platform(&c.key, &c.root, &c.platform));
        }
    }
    let _ = std::fs::write(cache, serde_json::to_vec(&json!({"sources": src, "games": gs})).unwrap_or_default());
    gs.extend(own_launchers());
    gs.extend(pc_games());
    gs
}

pub fn reload_games() {
    let cs = load_collections();
    *st().colls.write().unwrap() = cs.clone();
    st().img.lock().unwrap().clear();
    st().shots.lock().unwrap().clear();
    st().music.lock().unwrap().clear();
    st().flags.lock().unwrap().clear();
    let gs = load_games(&cs);
    let by_id = gs.iter().enumerate().map(|(i, g)| (g.id.clone(), i)).collect();
    *st().games.write().unwrap() = Arc::new(GameList { games: gs, by_id });
    let mut keys: Vec<String> = vec![];
    for c in &cs {
        if !keys.contains(&c.key) {
            keys.push(c.key.clone());
        }
    }
    for k in keys {
        std::thread::spawn(move || {
            index_for(&k);
            shot_index(&k);
        });
    }
    std::thread::spawn(warm_flags);
}

/// Whether each game has a manual and Extras, found while the page is still starting (the games list
/// needs them; asked one game at a time it took most of a second). Manuals: each manuals folder is listed
/// once instead of one look a game.
fn warm_flags() {
    let gl = games();
    let mut listed: HashMap<PathBuf, HashSet<String>> = HashMap::new();
    for g in &gl.games {
        if st().flags.lock().unwrap().contains_key(&g.id) {
            continue;
        }
        let man = !g.man.is_empty() && {
            let p = Path::new(&g.man);
            match (p.parent(), p.file_name()) {
                (Some(par), Some(name)) => listed
                    .entry(par.to_path_buf())
                    .or_insert_with(|| {
                        std::fs::read_dir(par)
                            .map(|rd| {
                                rd.flatten()
                                    .filter(|e| !e.file_type().is_ok_and(|t| t.is_dir()))
                                    .map(|e| e.file_name().to_string_lossy().to_lowercase())
                                    .collect()
                            })
                            .unwrap_or_default()
                    })
                    .contains(&name.to_string_lossy().to_lowercase()),
                _ => p.is_file(),
            }
        };
        let f = (man, extras_dir(g).is_some_and(|e| e.is_dir()));
        st().flags.lock().unwrap().insert(g.id.clone(), f);
    }
}

fn is_ours(g: &Game) -> bool {
    OURS.contains(&g.c.as_str())
}

/// eXo unpacks a game beside its !win9x / !dos / !win3x folder:
/// eXo/eXoDOS/!dos/jinxter/x.bat -> eXo/eXoDOS/jinxter (the kit checks the same).
/// Where eXo unzips an eXo game: its launch folder without the !dos / !win9x / !win3x part
/// (eXoDOS\!dos\Foo -> eXoDOS\Foo, eXoWin9x\!win9x\1995\Foo -> eXoWin9x\1995\Foo).
fn install_dir(g: &Game) -> Option<PathBuf> {
    let par = parent(&g.app);
    let parts: Vec<&str> = par.split('\\').collect();
    let i = parts.iter().position(|p| p.starts_with('!'))?;
    let mut rest: Vec<&str> = parts.clone();
    rest.remove(i);
    let mut p = rest.join("\\");
    if p.len() == 2 && p.ends_with(':') {
        p.push('\\');
    }
    Some(PathBuf::from(p))
}

fn installed(g: &Game) -> bool {
    if is_ours(g) {
        return true;
    }
    install_dir(g).is_some_and(|d| d.is_dir()) // None: eXo's own menu entries (eXoDOS, eXoWin9x), not games
}

/// installed() for a whole games list: each collection folder is listed once (one look at the disk
/// instead of one a game); its folders' names, in lower case, as Windows ignores case
fn installed_in(g: &Game, dirs: &mut HashMap<PathBuf, HashSet<String>>) -> bool {
    if is_ours(g) {
        return true;
    }
    let Some(d) = install_dir(g) else { return false };
    let (Some(par), Some(name)) = (d.parent(), d.file_name()) else { return d.is_dir() };
    let set = dirs.entry(par.to_path_buf()).or_insert_with(|| {
        std::fs::read_dir(par)
            .map(|rd| {
                rd.flatten()
                    .filter(|e| e.file_type().is_ok_and(|t| t.is_dir() || (t.is_symlink() && e.path().is_dir())))
                    .map(|e| e.file_name().to_string_lossy().to_lowercase())
                    .collect()
            })
            .unwrap_or_default()
    });
    set.contains(&name.to_string_lossy().to_lowercase())
}

/// Uninstall the way eXo's Install.bat does, without its questions: delete the game's unzipped folder.
/// For eXoDOS games eXo can first keep the saves and settings, the files changed since the game's zip,
/// in eXoDOS\!save\<game>.zip (its install offers them back); backup does that with eXo's zip2.
/// Returns the folder, and the save zip when there is one.
fn uninstall_info(g: &Game) -> Result<(PathBuf, Option<(PathBuf, PathBuf)>), String> {
    if is_ours(g) || !KEYS.contains(&g.c.as_str()) {
        return Err(format!("{} isn't an eXo game.", g.t));
    }
    let dir = install_dir(g).filter(|d| d.is_dir()).ok_or_else(|| format!("{} isn't installed.", g.t))?;
    // only ever a game's own folder: eXo\eXoDOS\<game>, eXo\eXoWin3x\<game>, eXo\eXoWin9x\<year>\<game>
    let coll_dir = match g.c.as_str() {
        "dos" => "eXoDOS",
        "w3x" => "eXoWin3x",
        _ => "eXoWin9x",
    };
    let depth = if g.c == "w9x" { 2 } else { 1 };
    let mut up = dir.clone();
    for _ in 0..depth {
        up = up.parent().map(Path::to_path_buf).unwrap_or_default();
    }
    let name = name_of(&dir);
    if !name_of(&up).eq_ignore_ascii_case(coll_dir) || name.is_empty() || name.starts_with('!') || name.contains("..") {
        return Err(format!("{} isn't where eXo puts {} games, so it's left alone.", pstr(&dir), coll_dir));
    }
    let save = if g.c == "dos" {
        let game_name = stem_of(Path::new(&g.app));
        let zip = up.join(format!("{game_name}.zip"));
        zip.is_file().then(|| (zip, up.join("!save").join(format!("{game_name}.zip"))))
    } else {
        None
    };
    Ok((dir, save))
}

/// The bytes of the files in a folder and its folders (links into other folders aren't followed).
fn dir_size(dir: &Path) -> u64 {
    let Ok(rd) = std::fs::read_dir(dir) else { return 0 };
    let mut n = 0;
    for e in rd.flatten() {
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_dir() {
            n += dir_size(&e.path());
        } else if ft.is_file() {
            n += e.metadata().map(|m| m.len()).unwrap_or(0);
        }
    }
    n
}

/// An eXoDOS game's saves, eXo's way: its zip in eXo\eXoDOS, and eXoDOS\!save\<game>.zip, the files that
/// changed since it was unzipped. None: not an eXoDOS game, or eXo's game zip isn't there.
fn save_paths(g: &Game) -> Option<(PathBuf, PathBuf)> {
    if g.c != "dos" || is_ours(g) {
        return None;
    }
    let coll = install_dir(g)?.parent()?.to_path_buf();
    if !name_of(&coll).eq_ignore_ascii_case("eXoDOS") {
        return None;
    }
    let game_name = stem_of(Path::new(&g.app));
    let zip = coll.join(format!("{game_name}.zip"));
    zip.is_file().then(|| (zip, coll.join("!save").join(format!("{game_name}.zip"))))
}

/// One of eXo's tools in eXo\util (zip2, unzip), from a collection's folder (eXo\eXoDOS)
fn exo_util(coll: &Path, exe: &str) -> Result<PathBuf, String> {
    let p = coll.parent().map(|e| e.join("util").join(exe)).unwrap_or_default();
    if p.is_file() {
        Ok(p)
    } else {
        Err(format!("eXo's {exe} isn't in {}.", pstr(p.parent().unwrap_or(Path::new("")))))
    }
}

/// Keep the saves now, as eXo's uninstall does: zip2 --dif <game zip> -r .\<folder> --out !save\<game zip>.
/// false: no file changed since the game was unzipped, so there was nothing to keep (a zip kept before stays).
fn keep_saves(g: &Game) -> Result<bool, String> {
    use std::os::windows::process::CommandExt;
    let (dir, _) = uninstall_info(g)?;
    let (zip, out) = save_paths(g).ok_or_else(|| format!("eXo doesn't keep saves for {}.", g.t))?;
    let coll = dir.parent().map(Path::to_path_buf).unwrap_or_default();
    let zip2 = exo_util(&coll, "zip2.exe").map_err(|e| format!("{e} The saves couldn't be kept."))?;
    let _ = std::fs::create_dir_all(out.parent().unwrap_or(Path::new(".")));
    // zip2 replaces what was kept before, even with an empty zip when nothing changed: keep a copy until it's done
    let prev = out.with_extension("zip.before");
    let had = out.is_file() && std::fs::copy(&out, &prev).is_ok();
    let put_back = || {
        if had {
            let _ = std::fs::rename(&prev, &out);
        } else if out.is_file() {
            let _ = std::fs::remove_file(&out); // the empty zip zip2 just made
        }
    };
    let r = std::process::Command::new(&zip2)
        .arg("--dif")
        .arg(&zip)
        .arg("-r")
        .arg(format!(".\\{}", name_of(&dir)))
        .arg("--out")
        .arg(&out)
        .current_dir(&coll)
        .creation_flags(0x0800_0000)
        .output()
        .map_err(|e| {
            put_back();
            format!("Couldn't run eXo's zip2: {e}.")
        })?;
    // zip's 12 = "nothing to do"; a zip without files is nothing too
    match r.status.code() {
        // (without eXo's unzip to look inside, zip2's word is taken)
        Some(0) if zip_files(&out).is_none_or(|f| !f.is_empty()) => {
            if had {
                let _ = std::fs::remove_file(&prev);
            }
            Ok(true)
        }
        Some(0) | Some(12) => {
            put_back();
            Ok(false)
        }
        _ => {
            put_back();
            Err(format!("Keeping the saves failed:\n{}", tail(&String::from_utf8_lossy(&r.stdout), 600)))
        }
    }
}

/// The files in a kept-saves zip (eXo's unzip -Z1), without the folders; None: unzip isn't there
fn zip_files(zip: &Path) -> Option<Vec<String>> {
    use std::os::windows::process::CommandExt;
    let coll = zip.parent().and_then(Path::parent).map(Path::to_path_buf).unwrap_or_default();
    exo_util(&coll, "unzip.exe")
        .ok()
        .and_then(|u| std::process::Command::new(u).arg("-Z1").arg(zip).creation_flags(0x0800_0000).output().ok())
        .map(|o| String::from_utf8_lossy(&o.stdout).lines().map(str::trim).filter(|l| !l.is_empty() && !l.ends_with('/')).map(String::from).collect())
}

/// What's kept: when, how big, and the files in it (eXo's unzip -Z1 lists them)
fn saves_info(g: &Game) -> Value {
    let Some((_, out)) = save_paths(g) else { return json!({"supported": false}) };
    let mut v = json!({"supported": true, "installed": uninstall_info(g).is_ok(), "file": pstr(&out), "kept": null});
    if let Ok(m) = std::fs::metadata(&out) {
        let files = zip_files(&out).unwrap_or_default();
        let when = m.modified().ok().and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
        v["kept"] = json!({"bytes": m.len(), "when": when, "files": files});
    }
    v
}

/// Put the kept saves back into the installed game, as eXo's install does: unzip -o !save\<game>.zip -d eXoDOS
fn restore_saves(g: &Game) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    uninstall_info(g)?;
    let (_, out) = save_paths(g).ok_or_else(|| format!("eXo doesn't keep saves for {}.", g.t))?;
    if !out.is_file() {
        return Err(format!("No saves are kept for {}.", g.t));
    }
    let coll = out.parent().and_then(Path::parent).map(Path::to_path_buf).unwrap_or_default();
    let unzip = exo_util(&coll, "unzip.exe")?;
    let r = std::process::Command::new(unzip)
        .arg("-o")
        .arg(&out)
        .arg("-d")
        .arg(&coll)
        .creation_flags(0x0800_0000)
        .output()
        .map_err(|e| format!("Couldn't run eXo's unzip: {e}."))?;
    if !r.status.success() {
        return Err(format!("Restoring the saves failed:\n{}", tail(&String::from_utf8_lossy(&r.stdout), 600)));
    }
    Ok(())
}

fn uninstall(g: &Game, backup: bool) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let (dir, save) = uninstall_info(g)?;
    if backup && save.is_some() {
        keep_saves(g).map_err(|e| format!("{e} Nothing was removed."))?;
    }
    // rd /q /s, as eXo does
    let _ = std::process::Command::new("cmd")
        .raw_arg(format!("/c rd /q /s \"{}\"", pstr(&dir)))
        .creation_flags(0x0800_0000)
        .status();
    if dir.exists() {
        return Err(format!("Some of {} couldn't be removed (a file may be in use).", pstr(&dir)));
    }
    Ok(())
}

// ---------------------------------------------------------------- box art

re!(NUM, r"-(\d\d)$");

fn norm(s0: &str) -> String {
    let s1: String = s0.chars().map(|c| if ":'/\\?*\"<>|".contains(c) { '_' } else { c }).collect();
    s1.trim().to_lowercase()
}

fn walk_files(dir: &Path, f: &mut dyn FnMut(&Path, &str)) {
    // os.walk, top-down: a folder's files, then its folders, in listing order
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut subdirs = vec![];
    for e in rd.flatten() {
        let Ok(ft) = e.file_type() else { continue };
        let p = e.path();
        if ft.is_dir() || (ft.is_symlink() && p.is_dir()) {
            subdirs.push(p);
        } else {
            f(dir, &e.file_name().to_string_lossy());
        }
    }
    for d in subdirs {
        walk_files(&d, f);
    }
}

fn index_for(key: &str) -> Arc<ImgIndex> {
    if let Some(i) = st().img.lock().unwrap().get(key) {
        return i.clone();
    }
    let lock = st().img_locks.lock().unwrap().entry(key.to_string()).or_default().clone();
    let _g = lock.lock().unwrap(); // one lock a collection: DOS box art doesn't hold up Windows'
    if let Some(i) = st().img.lock().unwrap().get(key) {
        return i.clone();
    }
    let mut idx: ImgIndex = HashMap::new();
    for c in colls().iter().filter(|c| c.key == key) {
        for folder in ["Box - Front", "Box - Front - Reconstructed", "Screenshot - Game Title"] {
            let base = c.root.join("Images").join(&c.platform).join(folder);
            if !base.exists() {
                continue;
            }
            let base_s = pstr(&base);
            walk_files(&base, &mut |dirpath, f| {
                let ext = ext_of(f);
                if ![".png", ".jpg", ".jpeg", ".gif", ".bmp"].contains(&ext.as_str()) {
                    return;
                }
                let stem = &f[..f.len() - ext.len()];
                let (num, name) = match NUM.captures(stem) {
                    Some(m) => (m[1].parse().unwrap_or(0), &stem[..m.get(0).unwrap().start()]),
                    None => (0, stem),
                };
                let k2 = name.trim().to_lowercase();
                let full = format!("{}\\{}", pstr(dirpath), f);
                match idx.get(&k2) {
                    None => {
                        idx.insert(k2, (num, full)); // folders are walked in preference order
                    }
                    Some((n0, p0)) if p0.starts_with(&base_s) && num < *n0 => {
                        idx.insert(k2, (num, full));
                    }
                    _ => {}
                }
            });
        }
    }
    let idx = Arc::new(idx);
    st().img.lock().unwrap().insert(key.to_string(), idx.clone());
    idx
}

fn image_for(g: &Game) -> Option<String> {
    if is_ours(g) {
        return None;
    }
    let idx = index_for(&g.c);
    for k in [norm(&g.t), norm(&format!("{} ({})", g.t, g.y))] {
        if let Some((_, p)) = idx.get(&k) {
            return Some(p.clone());
        }
    }
    None
}

/// The gameplay screenshots of each game in a collection, found once (eXoDOS has about 10,000).
fn shot_index(key: &str) -> Arc<ShotIndex> {
    if let Some(i) = st().shots.lock().unwrap().get(key) {
        return i.clone();
    }
    let lock = st().img_locks.lock().unwrap().entry(format!("shots:{key}")).or_default().clone();
    let _g = lock.lock().unwrap();
    if let Some(i) = st().shots.lock().unwrap().get(key) {
        return i.clone();
    }
    let mut raw: HashMap<String, Vec<(u32, String)>> = HashMap::new();
    for c in colls().iter().filter(|c| c.key == key) {
        let base = c.root.join("Images").join(&c.platform).join("Screenshot - Gameplay");
        walk_files(&base, &mut |dirpath, f| {
            let ext = ext_of(f);
            if ![".png", ".jpg", ".jpeg", ".gif", ".bmp"].contains(&ext.as_str()) {
                return;
            }
            let stem = &f[..f.len() - ext.len()];
            let (num, name) = match NUM.captures(stem) {
                Some(m) => (m[1].parse().unwrap_or(0), &stem[..m.get(0).unwrap().start()]),
                None => (0, stem),
            };
            raw.entry(name.trim().to_lowercase()).or_default().push((num, format!("{}\\{}", pstr(dirpath), f)));
        });
    }
    let idx: ShotIndex = raw
        .into_iter()
        .map(|(k, mut v)| {
            v.sort();
            (k, v.into_iter().map(|(_, p)| p).collect())
        })
        .collect();
    let idx = Arc::new(idx);
    st().shots.lock().unwrap().insert(key.to_string(), idx.clone());
    idx
}

fn shots_for(g: &Game) -> Vec<String> {
    if is_ours(g) {
        return vec![];
    }
    let idx = shot_index(&g.c);
    for k in [norm(&g.t), norm(&format!("{} ({})", g.t, g.y))] {
        if let Some(v) = idx.get(&k) {
            return v.clone();
        }
    }
    vec![]
}

// ---------------------------------------------------------------- music

/// what the page's player can play (eXoDOS's .mod, .xm and .s3m tunes it can't)
const PLAYABLE: [&str; 6] = [".mp3", ".ogg", ".wav", ".flac", ".m4a", ".opus"];

/// A collection's Music\<platform> folder, listed once: eXoDOS names each game's theme "Title (Year).mp3".
fn music_index(key: &str) -> Arc<MusicIndex> {
    if let Some(i) = st().music.lock().unwrap().get(key) {
        return i.clone();
    }
    let lock = st().img_locks.lock().unwrap().entry(format!("music:{key}")).or_default().clone();
    let _g = lock.lock().unwrap();
    if let Some(i) = st().music.lock().unwrap().get(key) {
        return i.clone();
    }
    let mut idx: MusicIndex = HashMap::new();
    for c in colls().iter().filter(|c| c.key == key) {
        walk_files(&c.root.join("Music").join(&c.platform), &mut |dirpath, f| {
            let ext = ext_of(f);
            if PLAYABLE.contains(&ext.as_str()) {
                idx.entry(f[..f.len() - ext.len()].trim().to_lowercase()).or_insert_with(|| format!("{}\\{}", pstr(dirpath), f));
            }
        });
    }
    let idx = Arc::new(idx);
    st().music.lock().unwrap().insert(key.to_string(), idx.clone());
    idx
}

/// A game's theme music: the one eXo names for it, else the one named after it in the music folder.
fn music_for(g: &Game) -> Option<String> {
    if is_ours(g) {
        return None;
    }
    if !g.mus.is_empty() && PLAYABLE.contains(&ext_of(&g.mus).as_str()) && Path::new(&g.mus).is_file() {
        return Some(g.mus.clone());
    }
    let idx = music_index(&g.c);
    [norm(&format!("{} ({})", g.t, g.y)), norm(&g.t)].iter().find_map(|k| idx.get(k).cloned())
}

/// Box art made small: fits in size x size, JPEG (PNG when it has see-through parts). Made once and kept in
/// <home>\thumbs\<size>, named by the picture's path, length and date, so a changed picture is made again.
/// None: the picture can't be read, or is small already (then the picture itself is sent).
fn small_image(src: &Path, size: u32) -> Option<(&'static str, Vec<u8>)> {
    let meta = std::fs::metadata(src).ok()?;
    let when = meta.modified().ok().and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
    // FNV-1a: the same name every time, whatever the Rust version
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in format!("{}|{}|{}", pstr(src).to_lowercase(), meta.len(), when).bytes() {
        h = (h ^ b as u64).wrapping_mul(0x0100_0000_01b3);
    }
    let dir = st().home.join("thumbs").join(size.to_string());
    for (ext, ctype) in [("jpg", "image/jpeg"), ("png", "image/png")] {
        if let Ok(b) = std::fs::read(dir.join(format!("{h:016x}.{ext}"))) {
            return Some((ctype, b));
        }
    }
    let img = image::ImageReader::open(src).ok()?.with_guessed_format().ok()?.decode().ok()?;
    if img.width() <= size && img.height() <= size {
        return None;
    }
    let small = img.thumbnail(size, size);
    let mut out = std::io::Cursor::new(Vec::new());
    let (ext, ctype) = if small.color().has_alpha() {
        small.write_to(&mut out, image::ImageFormat::Png).ok()?;
        ("png", "image/png")
    } else {
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 88).encode_image(&small.to_rgb8()).ok()?;
        ("jpg", "image/jpeg")
    };
    let b = out.into_inner();
    if !st().readonly && std::fs::create_dir_all(&dir).is_ok() {
        let _ = write_whole(&dir.join(format!("{h:016x}.{ext}")), &b);
    }
    Some((ctype, b))
}

// ------------------------------------------------------------------ recent

fn read_recent() -> Value {
    std::fs::read(&st().recent)
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .filter(Value::is_array)
        .unwrap_or(json!([]))
}

fn add_recent(gid: &str) {
    let _one = st().files.lock().unwrap();
    let mut r: Vec<Value> = read_recent().as_array().cloned().unwrap_or_default();
    r.retain(|x| x.as_str() != Some(gid));
    r.insert(0, json!(gid));
    r.truncate(30);
    let _ = write_whole(&st().recent, &serde_json::to_vec(&r).unwrap_or_default());
}

// ------------------------------------------- step aside while a game runs
// A game started from here may open behind the desktop, so the desktop
// minimizes itself, and comes back when the game's Rust-DOS has closed.

/// The desktop's window, while it may step aside (System Configuration > Games); 0 when it stays put.
fn my_window() -> isize {
    if step_aside_on() {
        st().hwnd.load(Ordering::Relaxed)
    } else {
        0
    }
}

fn step_aside_on() -> bool {
    read_settings().get("stepAside").and_then(Value::as_bool).unwrap_or(false)   // off unless System Configuration turns it on
}

/// The emulators a game started from here runs in: Rust-DOS, or when it goes eXo's way eXo's
/// DOSBox (dosbox*.exe: DOSBox, DOSBox-X and their builds), 86Box, PCBox, ScummVM or DREAMM
const PLAY_EXES: [&str; 5] = ["rust-dos.exe", "86box.exe", "pcbox.exe", "scummvm.exe", "dreamm.exe"];

fn play_pids() -> HashSet<u32> {
    win::pids_where(|n| {
        let n = n.to_lowercase();
        PLAY_EXES.contains(&n.as_str()) || (n.starts_with("dosbox") && n.ends_with(".exe"))
    })
}

/// While a game runs: the desktop steps aside (when System Configuration says so), and
/// the time from its emulator opening to closing goes to plays.json. `id` None: no record.
/// `proc`: a PC game's own process, waited for instead of an emulator.
fn watch_game(id: Option<String>, proc: Option<win::Handle>) {
    let before = play_pids();
    let h = my_window();
    if proc.is_some() {
        win::minimize(h); // a PC game: its own window comes up as it would from Explorer
    }
    st().watchers.fetch_add(1, Ordering::SeqCst);
    // a game in an emulator (Rust-DOS and the others) over the desktop in full screen: Windows'
    // taskbar hidden until it closes, as for an install script (a PC game's own process: not)
    let hid = proc.is_none() && taskbar_away();
    std::thread::spawn(move || {
        let mut began = None;
        if let Some(hp) = proc {
            let t = std::time::Instant::now();
            win::wait_and_close(hp);
            began = Some(t);
        } else {
            let start = std::time::Instant::now();
            let mut mine: HashSet<u32> = HashSet::new();
            while start.elapsed().as_secs() < 600 && mine.is_empty() {
                // installers can take a while
                std::thread::sleep(std::time::Duration::from_secs(1));
                let mut claimed = st().claimed.lock().unwrap();
                mine = play_pids().difference(&before).filter(|p| !claimed.contains(p)).copied().collect();
                claimed.extend(&mine);
            }
            if !mine.is_empty() {
                began = Some(std::time::Instant::now());
                // The game's window gets the keyboard focus (so Rust-DOS's mouse capture can take the mouse),
                // even when it started behind the desktop or a console; then the desktop steps aside
                let mut w = 0;
                for _ in 0..40 {
                    w = win::window_of(&mine);
                    if w != 0 {
                        break;
                    }
                    std::thread::sleep(std::time::Duration::from_millis(250));
                }
                win::activate(w);
                win::minimize(h);
            }
            let all = mine.clone();
            while !mine.is_empty() {
                std::thread::sleep(std::time::Duration::from_millis(1500));
                let now = play_pids();
                mine.retain(|p| now.contains(p));
            }
            st().claimed.lock().unwrap().retain(|p| !all.contains(p));
        }
        if let (Some(id), Some(t)) = (id, began) {
            record_play(&id, t.elapsed().as_secs());
            // the page re-reads the games and play times now: its focus re-read can come before this
            // write (Windows gives the desktop the focus as the emulator's window closes), and a
            // game's setup waited for (checkInstalls) is seen by its play count
            if let Some(ui) = st().ui.get() {
                ui(Ui::GamesChanged);
            }
        }
        if hid {
            taskbar_back();
        }
        if st().watchers.fetch_sub(1, Ordering::SeqCst) == 1 {
            win::bring_back(my_window()); // the page re-reads the games (and the play times) when it gets focus
        }
    });
}

// ------------------------------------------- play time (plays.json: id -> {n, secs, last})
fn plays_file() -> PathBuf {
    st().home.join("plays.json")
}

fn read_plays() -> Value {
    std::fs::read(plays_file())
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .filter(Value::is_object)
        .unwrap_or(json!({}))
}

fn record_play(id: &str, secs: u64) {
    let _lock = st().plays.lock().unwrap();
    let mut all = read_plays();
    let e = all.as_object_mut().unwrap().entry(id.to_string()).or_insert(json!({}));
    let n = e.get("n").and_then(Value::as_u64).unwrap_or(0) + 1;
    let total = e.get("secs").and_then(Value::as_u64).unwrap_or(0) + secs;
    *e = json!({"n": n, "secs": total, "last": win::now()});
    let tmp = plays_file().with_extension("json.tmp");
    if std::fs::write(&tmp, serde_json::to_vec_pretty(&all).unwrap_or_default()).is_ok() {
        let _ = std::fs::rename(&tmp, plays_file());
    }
}

/// eXo's Install.bat beside the game's launch .bat.
fn setup_bat(g: &Game) -> Option<PathBuf> {
    if is_ours(g) {
        return None;
    }
    let folder = PathBuf::from(parent(&g.app));
    std::fs::read_dir(&folder).ok()?.flatten().map(|e| e.path()).find(|p| name_of(p).eq_ignore_ascii_case("install.bat"))
}

/// Run a .bat in a console of its own, the desktop minimized meanwhile.
// ------------------------------- Windows' taskbar, hidden while a console runs over the full screen
// A window over the desktop in full screen (an install script's console, a game in Rust-DOS or another
// emulator, a file opened with Windows) brings Windows' taskbar up over it. It is hidden meanwhile, and
// shown again when the last such window closes. The marker file says
// it is hidden, so a desktop that ended without showing it (closed or crashed) shows it at its next start.
static TASKBAR_HIDERS: AtomicUsize = AtomicUsize::new(0);

fn taskbar_marker() -> PathBuf {
    st().home.join("taskbar-hidden")
}

/// While a console runs: hidden, when the desktop is in full screen. Returns whether it hid it (then call taskbar_back).
fn taskbar_away() -> bool {
    if !st().full.load(Ordering::Relaxed) || st().readonly {
        return false;
    }
    if TASKBAR_HIDERS.fetch_add(1, Ordering::SeqCst) == 0 {
        let _ = std::fs::write(taskbar_marker(), b"");
        win::taskbar(false);
    }
    true
}

fn taskbar_back() {
    if TASKBAR_HIDERS.fetch_sub(1, Ordering::SeqCst) == 1 {
        win::taskbar(true);
        let _ = std::fs::remove_file(taskbar_marker());
    }
}

/// At the start, and at the end: the taskbar shown again if this desktop hid it.
pub fn taskbar_restore() {
    if TASKBAR_HIDERS.swap(0, Ordering::SeqCst) > 0 || taskbar_marker().exists() {
        win::taskbar(true);
        let _ = std::fs::remove_file(taskbar_marker());
    }
}

fn run_setup(bat: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    // .\name in its own folder, in cmd's doubled quotes (they keep spaces and ( ) intact)
    let mut child = std::process::Command::new("cmd")
        .raw_arg(format!("/c \"\".\\{}\"\"", name_of(bat)))
        .current_dir(bat.parent().unwrap_or(Path::new(".")))
        .creation_flags(0x10) // CREATE_NEW_CONSOLE
        .spawn()
        .map_err(|e| format!("Could not start '{}': {e}", name_of(bat)))?;
    let h = my_window();
    win::minimize(h);
    let hid = taskbar_away();
    std::thread::spawn(move || {
        let _ = child.wait();
        if hid {
            taskbar_back();
        }
        win::bring_back(my_window());
        if let Some(ui) = st().ui.get() {
            ui(Ui::GamesChanged); // not only on focus: that re-read is skipped within 5 s of the last one
        }
    });
    Ok(())
}

/// Open a file as Explorer would (a .bat in a console of its own), with the desktop minimized meanwhile.
fn open_with_windows(path: &Path, program: Option<&str>) -> Result<(), String> {
    let ext = ext_of(&name_of(path));
    if ext == ".bat" || ext == ".cmd" {
        return run_setup(path);
    }
    let p = pstr(path);
    let params = program.map(|_| format!("\"{p}\""));
    let dir = parent(&p);
    let proc = win::shell_open_process(program.unwrap_or(&p), params.as_deref(), &dir)
        .map_err(|_| format!("Windows has no program to open '{}'.", name_of(path)))?;
    win::minimize(my_window());
    if let Some(hp) = proc {
        // Windows' taskbar hidden while it runs over the full screen, as for an install script
        let hid = taskbar_away();
        std::thread::spawn(move || {
            win::wait_and_close(hp);
            if hid {
                taskbar_back();
            }
            win::bring_back(my_window());
        });
    }
    Ok(())
}

// ------------------------------------------------- manuals, extras, files

fn extras_dir(g: &Game) -> Option<PathBuf> {
    if is_ours(g) {
        None
    } else {
        Some(PathBuf::from(parent(&g.app)).join("Extras"))
    }
}

fn game_flags(g: &Game) -> (bool, bool) {
    if let Some(f) = st().flags.lock().unwrap().get(&g.id) {
        return *f;
    }
    let f = (!g.man.is_empty() && Path::new(&g.man).is_file(), extras_dir(g).is_some_and(|e| e.is_dir()));
    st().flags.lock().unwrap().insert(g.id.clone(), f);
    f
}

fn list_extras(g: &Game, sub: &str) -> Option<Value> {
    let base = extras_dir(g)?;
    let d = inside(&base, sub)?;
    if !d.is_dir() {
        return None;
    }
    let mut items: Vec<(bool, String, u64)> = vec![];
    for e in std::fs::read_dir(&d).ok()?.flatten() {
        let p = e.path();
        let is_dir = p.is_dir();
        let size = if is_dir { 0 } else { match std::fs::metadata(&p) { Ok(m) => m.len(), Err(_) => continue } };
        items.push((is_dir, e.file_name().to_string_lossy().into_owned(), size));
    }
    items.sort_by_key(|(dir, n, _)| (!*dir, n.to_lowercase()));
    Some(Value::Array(items.into_iter().map(|(d, n, s0)| json!({"n": n, "d": d, "s": s0})).collect()))
}

// ------------------------------------------- where a game plays (the kit)
// Mirrors kit\kit.ps1: a game goes to Rust-DOS when the kit's hook is in place
// and its games list wants it; otherwise eXo starts it in DOSBox(-X).

const MARKER: &str = "eXo + Rust-DOS kit";
re!(BOOTS_W98, r"(?im)^\s*imgmount\s+c\s+\S*x98\\W98-C\.vhd\s*$");

struct KitList {
    all: bool,
    skip: HashSet<String>,
    named: HashMap<String, String>,
}

fn read_list(c: &str) -> KitList {
    let mut lst = KitList { all: false, skip: HashSet::new(), named: HashMap::new() };
    let Ok(t) = read_text(&kit().join(list_file(c))) else { return lst };
    for l in t.lines() {
        let l = l.trim();
        if l.is_empty() || l.starts_with('#') {
            continue;
        }
        if l == "*" {
            lst.all = true;
        } else if let Some(r) = l.strip_prefix('-') {
            lst.skip.insert(r.trim().to_string());
        } else {
            let (name, extra) = l.split_once('|').unwrap_or((l, ""));
            let ex: Vec<&str> = extra.split(';').map(str::trim).filter(|x| !x.is_empty()).collect();
            lst.named.insert(name.trim().to_string(), ex.join("\n"));
        }
    }
    lst
}

fn hooked(f: &Path) -> bool {
    std::fs::read(f).map(|b| String::from_utf8_lossy(&b).contains(MARKER)).unwrap_or(false)
}

/// The names the kit's list knows the game by (the first is what we write).
fn kit_names(g: &Game) -> Vec<String> {
    let folder = name_of(Path::new(&parent(&g.app)));
    if g.c == "w9x" {
        vec![folder]
    } else {
        vec![folder, stem_of(Path::new(&g.app))] // eXoDOS / eXoWin3x: folder or eXo's name
    }
}

fn kit_state(g: &Game) -> Map<String, Value> {
    kit_state_in(g, &read_list(&g.c))
}

/// kit_state with the game's kit list already read (the games list reads each once, not once a game)
fn kit_state_in(g: &Game, lst: &KitList) -> Map<String, Value> {
    let folder = PathBuf::from(parent(&g.app));
    let names = kit_names(g);
    let skipped = names.iter().any(|n| lst.skip.contains(n));
    let entry = names.iter().find(|n| lst.named.contains_key(*n));
    let wanted = !skipped && (lst.all || entry.is_some());
    let extra = entry.map(|e| lst.named[e].clone()).unwrap_or_default();
    // "builtin" and "win98" are left from when there was a Windows 98 mode
    let settings: Vec<&str> = extra.split('\n').filter(|s0| !s0.is_empty() && *s0 != "builtin" && *s0 != "win98").collect();
    let (hk, can) = match g.c.as_str() {
        "w9x" => (
            hooked(&folder.join("exception.bat")),
            std::fs::read(folder.join("Play.conf"))
                .map(|b| BOOTS_W98.is_match(&String::from_utf8_lossy(&b).replace("\r\n", "\n")))
                .unwrap_or(false),
        ),
        "dos" => (hooked(&folder.join("exception.bat")), true),
        _ => (hooked(Path::new(&g.app)), true),
    };
    let mut m = Map::new();
    m.insert("wanted".into(), json!(wanted));
    m.insert("hooked".into(), json!(hk));
    m.insert("can".into(), json!(can));
    m.insert("settings".into(), json!(settings.join("; ")));
    m
}

/// rb = Rust-DOS's built-in Windows (eXoWin9x games), rd = Rust-DOS, exo = eXo's DOSBox(-X), pc = this Windows, '' = not installed.
fn runs_in(g: &Game) -> &'static str {
    runs_in_with(g, installed(g), &mut RunsCtx::new())
}

/// What runs_in reads from the kit, read once for a whole games list
struct RunsCtx {
    ini: HashMap<String, String>,
    lists: HashMap<String, KitList>,
    /// eXo's index files (util\dosbox.txt, util\win9x.txt), by path, read once
    index: HashMap<PathBuf, Vec<String>>,
}

impl RunsCtx {
    fn new() -> Self {
        RunsCtx { ini: kit_ini(), lists: HashMap::new(), index: HashMap::new() }
    }
}

fn runs_in_with(g: &Game, inst: bool, cx: &mut RunsCtx) -> &'static str {
    match g.c.as_str() {
        "own" => return "rd",
        "pc" => return "pc",
        _ => {}
    }
    if !inst {
        return "";
    }
    if coll_exo_way_in(&cx.ini, &g.c) {
        return "exo";
    }
    let lst = cx.lists.entry(g.c.clone()).or_insert_with(|| read_list(&g.c));
    let k = kit_state_in(g, lst);
    let b = |n: &str| k[n].as_bool().unwrap_or(false);
    if !(b("wanted") && b("hooked") && b("can")) {
        return "exo";
    }
    if g.c == "w9x" { "rb" } else { "rd" }
}

// ------------------------------------------- which emulator eXo's own way starts
// As eXo's scripts decide it: eXoDOS's launch.bat looks the game up in util\dosbox.txt, eXoWin9x's
// game .bat in util\win9x.txt (a launcher: 9xlaunch*.bat), eXoWin3x's game .bat names its DOSBox.
// eXo's own exception.bat (kept as exception-exo.bat under the kit's hook) can offer more.

re!(EXO_DOSBOX, r#"(?i)\\dosbox\\(?:([^\\"%\r\n]+)\\)?dosbox(?:-x)?\.exe"#);
re!(EXO_LAUNCHER, r"(?i)set\s+launcher=([A-Za-z0-9_]+\.bat)");

/// A DOSBox build's name from its folder under eXo's emulators\dosbox ("" = the plain one)
fn dosbox_label(dir: &str) -> String {
    let d = dir.to_lowercase();
    if let Some(r) = d.strip_prefix("ece").filter(|r| !r.is_empty() && r.chars().all(|c| c.is_ascii_digit())) {
        return format!("DOSBox ECE r{r}");
    }
    if let Some(v) = d.strip_prefix("staging") {
        return format!("DOSBox Staging {v}").trim_end().to_string();
    }
    match d.as_str() {
        "" => "DOSBox 0.74".into(),
        "074r3" => "DOSBox 0.74-3".into(),
        "dosbox0.73" => "DOSBox 0.73".into(),
        "ece" => "DOSBox ECE".into(),
        "ece_svn" => "DOSBox ECE SVN".into(),
        "svn" | "svn_2" => "DOSBox SVN".into(),
        "daum" => "DOSBox SVN Daum".into(),
        "x" | "x98" => "DOSBox-X".into(),
        "x2" => "DOSBox-X 0.83.25".into(),
        "x98_26" => "DOSBox-X nightly".into(),
        "gunstick_dosbox" => "DOSBox GunStick".into(),
        _ => format!("DOSBox ({dir})"),
    }
}

/// The last line of an eXo index file that starts with the name, as findstr /i /b ... in a for loop
fn exo_index(cx: &mut RunsCtx, f: PathBuf, name: &str) -> Option<String> {
    let lines = cx.index.entry(f.clone()).or_insert_with(|| {
        read_text(&f).map(|t| t.lines().map(String::from).collect()).unwrap_or_default()
    });
    let n = name.to_lowercase();
    let hit = lines.iter().rev().find(|l| l.to_lowercase().starts_with(&n))?;
    Some(hit.split_once(':').map(|(_, v)| v.trim().to_string()).unwrap_or_default())
}

/// eXo's own exception.bat for the game, if it has one (not the kit's hook)
fn exo_exception(folder: &Path) -> Option<String> {
    let kept = folder.join("exception-exo.bat");
    let own = folder.join("exception.bat");
    let f = if kept.is_file() { kept } else if own.is_file() && !hooked(&own) { own } else { return None };
    read_text(&f).ok()
}

fn add_label(out: &mut Vec<String>, l: String) {
    if !l.is_empty() && !out.contains(&l) {
        out.push(l);
    }
}

/// The emulators a script names: DOSBox builds by path, 86Box, PCBox, ScummVM
fn script_emulators(t: &str, base: Option<&str>, out: &mut Vec<String>) {
    if let Some(b) = base {
        if t.to_lowercase().contains("%dosbox%") {
            add_label(out, b.to_string());
        }
    }
    for m in EXO_DOSBOX.captures_iter(t) {
        add_label(out, dosbox_label(m.get(1).map_or("", |x| x.as_str())));
    }
    let lt = t.to_lowercase();
    for (k, l) in [("86box", "86Box"), ("pcbox", "PCBox"), ("scummvm.exe", "ScummVM")] {
        if lt.contains(k) {
            add_label(out, l.into());
        }
    }
}

fn w9x_launcher_label(bat: &str, network: bool) -> String {
    let b = bat.to_lowercase();
    if b.starts_with("9xlaunch86box") {
        match &b["9xlaunch86box".len()..] {
            "me.bat" => "86Box (Windows ME)".into(),
            "p2.bat" => "86Box (Pentium II)".into(),
            _ => "86Box".into(),
        }
    } else if b.starts_with("9xlaunchpcbox") {
        "PCBox".into()
    } else if b == "9xlaunch2.bat" || network {
        "DOSBox-X nightly".into() // 9xlaunch2 always, 9xlaunch for a game with Network.ps1
    } else if b.starts_with("9xlaunch") {
        "DOSBox-X".into()
    } else {
        String::new()
    }
}

/// The emulator(s) eXo's own way starts the game in: "DOSBox Staging 0.81.1", "86Box or DOSBox-X"
fn exo_build(g: &Game, cx: &mut RunsCtx) -> String {
    let app = Path::new(&g.app);
    let Some(folder) = app.parent() else { return String::new() };
    let mut out = Vec::new();
    match g.c.as_str() {
        "dos" => {
            let Some(root) = folder.ancestors().nth(3) else { return String::new() };
            let base = exo_index(cx, root.join("util").join("dosbox.txt"), &stem_of(app))
                .filter(|v| !v.is_empty())
                .map(|v| dosbox_label(v.rsplit_once('\\').map_or("", |(d, _)| d)));
            match exo_exception(folder) {
                Some(t) => script_emulators(&t, base.as_deref(), &mut out),
                None => out.extend(base),
            }
        }
        "w9x" => {
            let Some(root) = folder.ancestors().nth(4) else { return String::new() };
            let network = folder.join("Network.ps1").is_file();
            let idx = exo_index(cx, root.join("util").join("win9x.txt"), &name_of(folder))
                .filter(|v| !v.is_empty())
                .unwrap_or_else(|| "9xlaunch.bat".into());
            add_label(&mut out, w9x_launcher_label(&idx, network));
            if let Some(t) = exo_exception(folder) {
                for m in EXO_LAUNCHER.captures_iter(&t) {
                    add_label(&mut out, w9x_launcher_label(&m[1], network));
                }
            }
        }
        "w3x" => {
            let t = read_text(app).unwrap_or_default();
            // the kit's block (rem eXo + Rust-DOS kit ... rem end of eXo + Rust-DOS kit) left out
            let own = match (t.find(&format!("rem {MARKER}")), t.find(&format!("rem end of {MARKER}"))) {
                (Some(a), Some(b)) if b > a => format!("{}{}", &t[..a], &t[b..]),
                _ => t,
            };
            script_emulators(&own, None, &mut out);
        }
        _ => {}
    }
    out.join(" or ")
}

/// Change the game's line(s) in its kit list, the way a person would.
fn edit_list(g: &Game, rust: bool, settings: Option<&str>) -> std::io::Result<()> {
    let c = g.c.as_str();
    let f = kit().join(list_file(c));
    let data = std::fs::read(&f)?;
    let bom = data.starts_with(b"\xef\xbb\xbf");
    let raw = String::from_utf8_lossy(if bom { &data[3..] } else { &data }).into_owned();
    let nl = if raw.contains("\r\n") { "\r\n" } else { "\n" };
    let names = kit_names(g);
    let key = if c == "w9x" { names[0].clone() } else { names[1].clone() };
    let lst = read_list(c);
    let is_skip = |l: &str| {
        let s0 = l.trim();
        s0.starts_with('-') && names.iter().any(|n| n == s0[1..].trim())
    };
    let mut out: Vec<String> = vec![];
    let mut entry_at: Option<usize> = None;
    for l in raw.lines() {
        let s0 = l.trim();
        if is_skip(l) {
            if !rust {
                out.push(l.to_string());
            }
            continue;
        }
        if !s0.is_empty() && !s0.starts_with('#') && s0 != "*" && names.iter().any(|n| n == s0.split('|').next().unwrap_or("").trim()) {
            entry_at = Some(out.len());
        }
        out.push(l.to_string());
    }
    if !rust && !out.iter().any(|l| is_skip(l)) {
        out.push(format!("-{}", names[0]));
    }
    let mut extra: Option<String> = None;
    if c == "w9x" {
        if let Some(set) = settings {
            let parts: Vec<&str> = set.split(';').map(str::trim).filter(|x| !x.is_empty()).collect();
            extra = Some(parts.join("; "));
        }
    }
    if let Some(ex) = extra {
        let line = if ex.is_empty() { key.clone() } else { format!("{key} | {ex}") };
        if let Some(i) = entry_at {
            if !ex.is_empty() || !lst.all {
                out[i] = line;
            } else {
                out.remove(i);
            }
        } else if !ex.is_empty() || (rust && !lst.all) {
            out.push(line);
        }
    } else if rust && !lst.all && entry_at.is_none() {
        out.push(key);
    }
    let mut bytes = if bom { b"\xef\xbb\xbf".to_vec() } else { vec![] };
    bytes.extend((out.join(nl) + nl).as_bytes());
    std::fs::write(&f, bytes)
}

/// The kit's apply for that collection (kit.ps1 apply, dosapply or w3apply), hidden.
/// Applies wait in a queue, one at a time (Setup adds several collections in a row).
fn run_apply(c: &str) {
    queue_apply(c.to_string());
}

/// The kit's apply for one game only (its launch folder), after Properties changed it
fn run_apply_game(g: &Game) {
    queue_apply(format!("{}\n{}", g.c, parent(&g.app)));
}

/// A queue entry is a collection key, or "key\nlaunch folder" for one game
fn queue_apply(entry: String) {
    {
        let mut q = st().apply_queue.lock().unwrap();
        let (c, _) = entry.split_once('\n').unwrap_or((&entry, ""));
        // a whole-collection apply waiting already covers the game
        if !q.iter().any(|x| *x == entry || x == c) {
            q.push(entry.clone());
        }
        let mut a = st().apply.lock().unwrap();
        if a.0 {
            return; // the one running takes it next
        }
        *a = (true, String::new());
        *st().apply_prog.lock().unwrap() = (String::new(), 0, 0, vec![]);
    }
    std::thread::spawn(|| {
        use std::os::windows::process::CommandExt;
        let mut errs: Vec<String> = vec![];
        loop {
            let next = {
                let mut q = st().apply_queue.lock().unwrap();
                if q.is_empty() {
                    *st().apply.lock().unwrap() = (false, errs.join("\n"));
                    return;
                }
                q.remove(0)
            };
            {
                let mut pr = st().apply_prog.lock().unwrap();
                pr.0 = next.clone();
                pr.1 = 0;
                pr.2 = 0;
            }
            let (key, game) = next.split_once('\n').unwrap_or((&next, ""));
            let mut cmd = std::process::Command::new("powershell");
            cmd.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]).arg(kit().join("kit.ps1")).arg(apply_cmd(key));
            if !game.is_empty() {
                cmd.arg(game);
            }
            let child = cmd
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::piped())
                .creation_flags(0x0800_0000)
                .spawn();
            let mut child = match child {
                Ok(c) => c,
                Err(e) => {
                    errs.push(e.to_string());
                    continue;
                }
            };
            // stderr on its own thread, so neither pipe can fill up and stop the kit
            let err_pipe = child.stderr.take();
            let err_thread = std::thread::spawn(move || {
                let mut s = String::new();
                if let Some(mut p) = err_pipe {
                    let _ = std::io::Read::read_to_string(&mut p, &mut s);
                }
                s
            });
            // "progress N/TOTAL" lines move the progress window; the rest is the kit's report
            let mut out = vec![];
            if let Some(p) = child.stdout.take() {
                for line in std::io::BufRead::lines(std::io::BufReader::new(p)).map_while(Result::ok) {
                    if let Some((d, n)) = line.strip_prefix("progress ").and_then(|x| x.split_once('/')) {
                        let mut pr = st().apply_prog.lock().unwrap();
                        pr.1 = d.trim().parse().unwrap_or(pr.1);
                        pr.2 = n.trim().parse().unwrap_or(pr.2);
                    } else if !line.trim().is_empty() {
                        out.push(line);
                    }
                }
            }
            let ok = child.wait().map(|s| s.success()).unwrap_or(false);
            let err_text = err_thread.join().unwrap_or_default();
            if ok {
                // the kit's last line says how many games start in Rust-DOS
                if let Some(l) = out.last() {
                    st().apply_prog.lock().unwrap().3.push(format!("{}: {}", coll_short(&next), l.trim()));
                }
            } else {
                let e = if err_text.trim().is_empty() { out.join("\n") } else { err_text };
                let e = e.trim().to_string();
                let n = e.chars().count();
                errs.push(e.chars().skip(n.saturating_sub(600)).collect());
            }
        }
    });
}

fn coll_short(key: &str) -> &'static str {
    match key.split('\n').next().unwrap_or(key) {
        "w9x" => "eXoWin9x",
        "dos" => "eXoDOS",
        _ => "eXoWin3x",
    }
}

/// The progress window's question: is the kit switching games, and how far has it got?
fn apply_status() -> Value {
    let (busy, error) = st().apply.lock().unwrap().clone();
    let (coll, done, total, summaries) = st().apply_prog.lock().unwrap().clone();
    let queue: Vec<String> = st().apply_queue.lock().unwrap().iter().map(|k| coll_short(k).to_string()).collect();
    json!({"busy": busy, "error": error, "coll": if coll.is_empty() { "" } else { coll_short(&coll) },
           "done": done, "total": total, "queue": queue, "summaries": summaries})
}

// ------------------------------------------------------------- notices

re!(STARTED, r"^rust-dos (\S+) started");

fn notices() -> Value {
    let rd = rustdos();
    let latest = std::fs::read_to_string(rd.join("latest-version")).map(|s| s.trim().to_string()).unwrap_or_default();
    let installed_v = std::fs::read(rd.join("rust-dos.log"))
        .ok()
        .and_then(|b| {
            let t = String::from_utf8_lossy(&b).into_owned();
            STARTED.captures(t.lines().next().unwrap_or("")).map(|m| m[1].to_string())
        })
        .unwrap_or_default();
    let log: Vec<String> = read_text(&kit().join("play-log.txt"))
        .map(|t| {
            let l: Vec<&str> = t.lines().collect();
            l[l.len().saturating_sub(30)..].iter().map(|s| s.to_string()).collect()
        })
        .unwrap_or_default();
    // eXo's collections: the version eXo's updater keeps (eXoDOS has one; the Windows collections don't)
    let exo: Vec<Value> = colls()
        .iter()
        .map(|c| {
            let v = std::fs::read_to_string(c.root.join("eXo").join("Update").join("ver").join("ver.txt"))
                .map(|s| s.trim().trim_start_matches("Version").trim().to_string())
                .unwrap_or_default();
            json!({"key": c.key, "name": c.name, "version": v})
        })
        .collect();
    json!({"latest": latest, "installed": installed_v, "log": log, "exo": exo})
}

/// The web pages Windows Update may open (only these: the page can't ask for any other address).
const WEB_PAGES: [(&str, &str); 3] = [
    ("exo", "https://www.retro-exo.com/"),
    ("rustdos", "https://github.com/dividebysandwich/rust-dos/releases"),
    ("launcher", "https://github.com/dwolp/windows-98-game-launcher/releases"),
];

/// This launcher's version, and the newest one on GitHub (Windows Update). GitHub is asked once an hour at
/// most, only when Windows Update opens; the request says nothing but a program name. Nothing is downloaded.
fn app_update() -> Value {
    static LAST: Mutex<Option<(std::time::Instant, String)>> = Mutex::new(None);
    let have = env!("CARGO_PKG_VERSION");
    let cached = LAST.lock().unwrap().as_ref().filter(|(t, _)| t.elapsed() < std::time::Duration::from_secs(3600)).map(|(_, v)| v.clone());
    let latest = cached.unwrap_or_else(|| {
        let v = ureq::AgentBuilder::new()
            .timeout(std::time::Duration::from_secs(8))
            .user_agent("windows-98-game-launcher")
            .build()
            .get("https://api.github.com/repos/dwolp/windows-98-game-launcher/releases/latest")
            .set("Accept", "application/vnd.github+json")
            .call()
            .ok()
            .and_then(|r| r.into_string().ok())
            .and_then(|t| serde_json::from_str::<Value>(&t).ok())
            .map(|j| s(&j, "tag_name").trim_start_matches('v').to_string())
            .unwrap_or_default();
        if !v.is_empty() {
            *LAST.lock().unwrap() = Some((std::time::Instant::now(), v.clone()));
        }
        v
    });
    json!({"installed": have, "latest": latest})
}

// ------------------------------------------------------- Games Setup

fn count_games(xml: &Path) -> usize {
    let Ok(b) = std::fs::read(xml) else { return 0 };
    let pat = b"<ApplicationPath>";
    b.windows(pat.len()).filter(|w| w == pat).count()
}

const NEEDS_PROGRAM: &str = "The game's program isn't known yet";

fn setup_info() -> Value {
    let (paths, hid) = (coll_paths(), hidden());
    let gl = games();
    let mut cs = vec![];
    for key in KEYS {
        let v = paths.get(key).cloned().unwrap_or_default();
        let root = if v.is_empty() { None } else { Path::new(&v).parent().map(Path::to_path_buf) };
        let xml = root.as_ref().map(|r| platform_xml(r, platform(key)));
        let gs: Vec<&Game> = gl.games.iter().filter(|g| g.c == key).collect();
        cs.push(json!({
            "key": key, "name": root.as_ref().map(|r| coll_name(key, r)).unwrap_or_else(|| coll_default_name(key).into()),
            "root": root.as_ref().map(|r| pstr(r)).unwrap_or_default(), "found": xml.is_some_and(|x| x.is_file()),
            "hidden": hid.contains(key), "exoWay": coll_exo_way(key), "games": gs.len(), "installed": gs.iter().filter(|g| installed(g)).count()}));
    }
    let mut own = vec![];
    for g in &gl.games {
        if g.c == "pc" {
            own.push(json!({"id": g.id, "file": "", "name": g.t, "pc": true, "app": g.app, "needsProgram": false}));
        } else if g.c == "own" {
            let conf = own_profile(g);
            let needs = conf.as_ref().is_some_and(|c| read_text(c).map(|t| t.contains(NEEDS_PROGRAM)).unwrap_or(false));
            own.push(json!({"id": g.id, "file": name_of(Path::new(&g.app)), "name": g.t,
                            "profile": conf.as_ref().map(|c| stem_of(c)).unwrap_or_default(), "needsProgram": needs}));
        }
    }
    let p = st().paths.read().unwrap();
    json!({"collections": cs, "own": own, "rustdos": pstr(&p.rustdos), "launchers": pstr(&p.launchers),
           "library": pstr(&p.library), "rustdosOk": p.rustdos.join("rust-dos.exe").is_file(),
           "kitOk": p.kit().join("kit.ps1").is_file()})
}

/// Right-click > Play in Rust-DOS for a game that goes eXo's way: the kit's own play step, as the
/// game's hook would run it, told to skip the games lists (EXOKIT_RUSTDOS=1). Nothing in eXo's
/// folders changes; the kit makes the game's Rust-DOS profile the first time, as usual.
fn play_in_rustdos(g: &Game) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    if !kit_ok() || !rustdos().join("rust-dos.exe").is_file() {
        return Err("Rust-DOS isn't set up: show where it is in Control Panel > Games Setup > Folders.".into());
    }
    if !installed(g) {
        return Err(format!("{} isn't installed yet. Right-click it and click Install.", g.t));
    }
    let cmd = match g.c.as_str() {
        "w9x" => "play",
        "dos" => "dosplay",
        _ => "w3play",
    };
    let folder = parent(&g.app);
    let kit_ps = kit().join("kit.ps1");
    let mut child = std::process::Command::new("powershell")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"])
        .arg(&kit_ps)
        .arg(cmd)
        .arg(format!("{folder}\\."))
        .env("EXOKIT_RUSTDOS", "1")
        .env_remove("EXOKIT_EXOWAY")
        .current_dir(&folder)
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .spawn()
        .map_err(|e| format!("Couldn't run the eXo + Rust-DOS kit: {e}"))?;
    let (title, log) = (g.t.clone(), kit().join("play-log.txt"));
    let err_file = kit().join("last-error.txt");
    let t0 = SystemTime::now();
    std::thread::spawn(move || {
        let code = child.wait().ok().and_then(|s| s.code()).unwrap_or(1);
        if code == 0 {
            return;
        }
        // why: the play log's last line (eXoWin9x games), or the kit's last-error.txt if it's new
        let fresh = |p: &Path| std::fs::metadata(p).and_then(|m| m.modified()).is_ok_and(|m| m >= t0);
        let mut why = String::new();
        if fresh(&log) {
            if let Ok(t) = read_text(&log) {
                if let Some(l) = t.lines().last() {
                    why = l.split("  ").filter(|x| !x.trim().is_empty()).nth(2).unwrap_or("").trim().to_string();
                }
            }
        }
        if why.is_empty() && fresh(&err_file) {
            why = read_text(&err_file).ok().and_then(|t| t.lines().nth(1).map(str::to_string)).unwrap_or_default();
        }
        let msg = if code == 2 {
            format!("{title} isn't installed yet. Right-click it and click Install.")
        } else if why.is_empty() {
            format!("{title} didn't start in Rust-DOS: the kit couldn't make a Rust-DOS setup from eXo's files for it.")
        } else {
            format!("{title} didn't start in Rust-DOS: {why}")
        };
        if let Some(ui) = st().ui.get() {
            ui(Ui::PlayFailed(msg));
        }
    });
    Ok(())
}

/// What keeps the desktop from working, for the balloon at start.
fn problems() -> Vec<String> {
    let mut out = vec![];
    let rd = rustdos();
    if !rd.as_os_str().is_empty() && !rd.join("rust-dos.exe").is_file() {
        out.push(format!("Rust-DOS isn't in {}.", pstr(&rd)));
    }
    let cs = colls();
    for c in &cs {
        if !platform_xml(&c.root, &c.platform).is_file() {
            out.push(format!("{}: no collection in {}.", c.name, pstr(&c.root)));
        }
    }
    if cs.is_empty() && !games().games.iter().any(is_ours) {
        out.push("No games yet.".into());
    }
    out
}

fn browse(path: &str, exts: &[String]) -> Result<Value, String> {
    if path.is_empty() {
        let dirs: Vec<Value> = win::drives()
            .into_iter()
            .map(|(root, cd, label)| {
                let shown = if !label.is_empty() { label } else if cd { "CD-ROM".into() } else { "Local Disk".into() };
                json!({"name": format!("{shown} ({})", &root[..2]), "path": root, "kind": if cd { "cd" } else { "hdd" }})
            })
            .collect();
        return Ok(json!({"path": "", "dirs": dirs, "files": []}));
    }
    let p = PathBuf::from(pjoin(path, ""));
    if !p.is_dir() {
        return Err(format!("'{path}' isn't a folder."));
    }
    use std::os::windows::fs::MetadataExt;
    let mut entries: Vec<std::fs::DirEntry> = std::fs::read_dir(&p).map(|rd| rd.flatten().collect()).unwrap_or_default();
    entries.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());
    let (mut dirs, mut files) = (vec![], vec![]);
    for e in entries {
        let Ok(md) = std::fs::symlink_metadata(e.path()) else { continue };
        if md.file_attributes() & 0x6 != 0 {
            continue; // hidden or system, as Explorer leaves them out
        }
        let name = e.file_name().to_string_lossy().into_owned();
        let full = pstr(&e.path());
        if e.path().is_dir() {
            dirs.push(json!({"name": name, "path": full}));
        } else if !exts.is_empty() && exts.contains(&ext_of(&name)) {
            files.push(json!({"name": name, "path": full}));
        }
    }
    let ps = pstr(&p);
    let par = p.parent().map(pstr).unwrap_or_default();
    Ok(json!({"path": ps, "parent": par, "dirs": dirs, "files": files}))
}

/// The eXo collections in a folder: the folder itself, its parent (given the eXo folder) or one below.
fn detect_collection(path: &str) -> Vec<Value> {
    let p = PathBuf::from(pjoin(path, ""));
    let up = p.parent().map(Path::to_path_buf).unwrap_or_else(|| p.clone());
    let dirs = |d: &Path| -> Vec<PathBuf> {
        std::fs::read_dir(d).map(|rd| rd.flatten().map(|e| e.path()).filter(|x| x.is_dir()).take(400).collect()).unwrap_or_default()
    };
    // the folder, the one it's in, and two levels below each (E:\ has E:\eXoWin9x\95-97;
    // picking E:\eXoDOS finds E:\eXoWin3x beside it)
    let mut cands = vec![p.clone(), up.clone()];
    for base in if up == p { vec![p.clone()] } else { vec![p.clone(), up.clone()] } {
        for c in dirs(&base) {
            cands.extend(dirs(&c));
            cands.push(c);
        }
    }
    let mut found = vec![];
    let mut seen = HashSet::new();
    for c in cands {
        for key in ["w9x", "w3x", "dos"] {
            let xml = platform_xml(&c, platform(key));
            if !seen.contains(&(key, pstr(&c))) && xml.is_file() && c.join("eXo").is_dir() {
                seen.insert((key, pstr(&c)));
                found.push(json!({"key": key, "root": pstr(&c), "name": coll_name(key, &c), "games": count_games(&xml)}));
            }
        }
    }
    found
}

/// Set name=value in kit.ini, keeping its comments, BOM and line ends.
/// kit.ini closeonexit= (default true): Rust-DOS closes when the game ends, not at the DOS prompt.
/// The kit applies it to eXo games; the desktop to the games added with Games Setup.
/// kit.ini exoin= / exodosin= / exowin3xin= = exo: all that collection's games start eXo's way (the
/// kit's hooks step aside); rustdos (or nothing): its games list decides. "dosbox" is the old word.
fn coll_way_key(key: &str) -> String {
    format!("{}in", kit_key(key))
}
fn coll_exo_way(key: &str) -> bool {
    coll_exo_way_in(&kit_ini(), key)
}

fn coll_exo_way_in(ini: &HashMap<String, String>, key: &str) -> bool {
    KEYS.contains(&key) && ini.get(&coll_way_key(key)).is_some_and(|v| v.eq_ignore_ascii_case("exo") || v.eq_ignore_ascii_case("dosbox"))
}

fn close_on_exit() -> bool {
    let v = kit_ini().get("closeonexit").map(|v| v.to_lowercase()).unwrap_or_default();
    !matches!(v.as_str(), "false" | "no" | "off" | "0")
}

/// EXIT at the end of a profile's [autoexec] (exit= in its [launch], when it has one), or not.
/// Same as Set-ConfExit in the kit.
fn set_conf_exit(file: &Path, on: bool) -> std::io::Result<()> {
    let raw = std::fs::read(file)?;
    let bom = raw.starts_with(b"\xef\xbb\xbf");
    let text = String::from_utf8_lossy(if bom { &raw[3..] } else { &raw }).into_owned();
    let nl = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let mut lines: Vec<String> = text.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l).to_string()).collect();
    let section = Regex::new(r"^\s*\[(\w+)\]\s*$").unwrap();
    let (mut launch, mut auto, mut launch_end, mut auto_end) = (None, None, lines.len(), lines.len());
    let mut sec = String::new();
    for (i, l) in lines.iter().enumerate() {
        if let Some(m) = section.captures(l) {
            if sec == "autoexec" { auto_end = i; }
            if sec == "launch" { launch_end = i; }
            sec = m[1].to_lowercase();
            if sec == "autoexec" { auto = Some(i); }
            if sec == "launch" { launch = Some(i); }
        }
    }
    let before = lines.join(nl);
    if let Some(at) = launch {
        let want = format!("exit={on}");
        let exit_key = Regex::new(r"(?i)^\s*exit\s*=").unwrap();
        match (at + 1..launch_end).filter(|&i| exit_key.is_match(&lines[i])).last() {
            Some(i) => lines[i] = want,
            None => lines.insert(at + 1, want),
        }
    } else if let Some(at) = auto {
        let last = (at + 1..auto_end).filter(|&i| !lines[i].trim().is_empty()).last();
        let has = last.is_some_and(|i| lines[i].trim().eq_ignore_ascii_case("exit"));
        if on && !has {
            lines.insert(last.unwrap_or(at) + 1, "EXIT".into());
        }
        if !on && has {
            lines.remove(last.unwrap());
        }
    } else {
        return Ok(());
    }
    let after = lines.join(nl);
    if after != before {
        let mut bytes = if bom { b"\xef\xbb\xbf".to_vec() } else { vec![] };
        bytes.extend(after.as_bytes());
        std::fs::write(file, bytes)?;
    }
    Ok(())
}

fn edit_kit_ini(name: &str, value: &str) -> std::io::Result<()> {
    if !kit().join("kit.ps1").is_file() {
        return Err(std::io::Error::other("Rust-DOS's folder isn't set yet, so there's no eXo + Rust-DOS kit to keep this in. Show where Rust-DOS is in Control Panel > Games Setup > Folders."));
    }
    let f = kit().join("kit.ini");
    let raw = std::fs::read(&f).unwrap_or_default();
    let bom = raw.starts_with(b"\xef\xbb\xbf");
    let text = String::from_utf8_lossy(if bom { &raw[3..] } else { &raw }).into_owned();
    let nl = if text.contains("\r\n") || text.is_empty() { "\r\n" } else { "\n" };
    let mut lines: Vec<String> = text.lines().map(String::from).collect();
    let re_ = Regex::new(&format!(r"(?i)^\s*{}\s*=", regex::escape(name))).unwrap();
    match lines.iter().position(|l| re_.is_match(l)) {
        Some(i) => lines[i] = format!("{name}={value}"),
        None => lines.push(format!("{name}={value}")),
    }
    let mut bytes = if bom { b"\xef\xbb\xbf".to_vec() } else { vec![] };
    bytes.extend((lines.join(nl) + nl).as_bytes());
    std::fs::write(f, bytes)
}

fn set_collection(key: &str, root: &str) -> Result<(), String> {
    if !KEYS.contains(&key) {
        return Err(format!("'{key}'"));
    }
    let ok = detect_collection(root).iter().any(|c| s(c, "key") == key && same_path(Path::new(s(c, "root")), Path::new(root)));
    if !ok {
        let n = coll_default_name(key);
        return Err(format!("No {} collection in '{root}'.", &n[..n.len() - 6]));
    }
    let exo = pstr(&Path::new(root).join("eXo"));
    let mut m = coll_paths();
    m.insert(KEYS.iter().find(|k| **k == key).copied().unwrap_or("dos"), exo.clone());
    save_coll_paths(&m).map_err(|e| e.to_string())?;
    // With Rust-DOS, its eXo + Rust-DOS kit (kit.ini) keeps the collections too, and hooks their games
    ensure_kit();
    let kit = kit_ok();
    if kit {
        edit_kit_ini(kit_key(key), &exo).map_err(|e| e.to_string())?;
    }
    let left: Vec<String> = hidden().into_iter().filter(|k| k != key).collect();
    write_settings(vec![("hidden", json!(left))]).map_err(|e| e.to_string())?;
    reload_games();
    if kit {
        run_apply(key); // the kit's hooks in the collection's games (file edits only)
    }
    Ok(())
}

fn hide_collection(key: &str, hide: bool) -> Result<(), String> {
    let mut h = hidden();
    if hide {
        h.insert(key.into());
    } else {
        h.remove(key);
    }
    let mut v: Vec<String> = h.into_iter().collect();
    v.sort();
    write_settings(vec![("hidden", json!(v))]).map_err(|e| e.to_string())?;
    reload_games();
    Ok(())
}

fn set_folder(kind: &str, path: &str) -> Result<(), String> {
    if kind == "rustdos" && path.trim().is_empty() {
        // keep the kit's collections in settings.json first, then forget Rust-DOS
        if kit_ok() {
            save_coll_paths(&coll_paths()).map_err(|e| e.to_string())?;
        }
        write_settings(vec![("rustdos", Value::Null)]).map_err(|e| e.to_string())?;
        *st().paths.write().unwrap() = paths_from_settings();
        reload_games();
        return Ok(());
    }
    let p = PathBuf::from(pjoin(path, ""));
    if kind == "rustdos" && !p.join("rust-dos.exe").is_file() {
        return Err(format!("There's no rust-dos.exe in '{}'.", pstr(&p)));
    }
    if !p.is_dir() {
        return Err(format!("'{}' isn't a folder.", pstr(&p)));
    }
    if !["rustdos", "launchers", "library"].contains(&kind) {
        return Err(format!("'{kind}'"));
    }
    write_settings(vec![(kind, json!(pstr(&p)))]).map_err(|e| e.to_string())?;
    *st().paths.write().unwrap() = paths_from_settings();
    if kind == "rustdos" {
        ensure_kit();
        sync_kit_collections();
    }
    reload_games();
    Ok(())
}

// ---- Add Game: a game's folder (CD images, or the game installed) into a Rust-DOS profile

const DISC_EXTS: [&str; 8] = [".cue", ".iso", ".chd", ".ccd", ".mds", ".nrg", ".toc", ".gdi"];
re!(SKIP_PROGRAMS, r"(?i)^(unins|uninst|setup|install|dxsetup|directx|vcredist|dotnet|readme|register|autorun)");
re!(NAME_YEAR, r"^(.*?)\s*\((\d{4})\)\s*$");

/// win for a Windows program Windows 98 can start (PE or NE), modern for one it can't (64-bit, or a
/// PE that asks for Windows 2000 or later: its subsystem version 5 or more; Windows 98 refuses those,
/// so Rust-DOS's built-in Windows can't start it), dos for the rest.
fn program_kind(f: &Path) -> &'static str {
    use std::io::{Read, Seek, SeekFrom};
    let Ok(mut fh) = std::fs::File::open(f) else { return "dos" };
    let mut head = [0u8; 64];
    if fh.read_exact(&mut head).is_err() || &head[..2] != b"MZ" {
        return "dos";
    }
    let off = u32::from_le_bytes([head[60], head[61], head[62], head[63]]) as u64;
    // "PE\0\0", the file header (machine first) and the optional header up to its subsystem version
    let mut pe = [0u8; 24 + 50];
    if fh.seek(SeekFrom::Start(off)).is_err() {
        return "dos";
    }
    let n = fh.read(&mut pe).unwrap_or(0);
    if n >= 2 && &pe[..2] == b"NE" {
        return "win";
    }
    if n < 4 || &pe[..4] != b"PE\0\0" {
        return "dos";
    }
    if n < pe.len() {
        return "win";
    }
    let machine = u16::from_le_bytes([pe[4], pe[5]]);
    let magic = u16::from_le_bytes([pe[24], pe[25]]);
    let subsystem_major = u16::from_le_bytes([pe[24 + 48], pe[24 + 49]]);
    if machine != 0x14c || magic == 0x20b || subsystem_major >= 5 {
        "modern"
    } else {
        "win"
    }
}

/// deep: programs in subfolders too (a game for this PC); else only the folder's own, unless it has
/// none and no CD images (a game installed in a folder of its own inside it, such as C\Game)
fn scan_game(path: &str, deep: bool) -> Result<Value, String> {
    let d = PathBuf::from(pjoin(path, ""));
    if !d.is_dir() {
        return Err(format!("'{path}' isn't a folder."));
    }
    let dname = name_of(&d);
    let (name, year) = match NAME_YEAR.captures(&dname) {
        Some(m) => (m[1].to_string(), m[2].to_string()),
        None => (dname.clone(), String::new()),
    };
    let mut discs: Vec<String> = std::fs::read_dir(&d)
        .map(|rd| {
            rd.flatten()
                .filter(|e| e.path().is_file() && DISC_EXTS.contains(&ext_of(&e.file_name().to_string_lossy()).as_str()))
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .collect()
        })
        .unwrap_or_default();
    discs.sort();
    let mut progs = find_programs(&d, if deep { 3 } else { 0 });
    if progs.is_empty() && discs.is_empty() && !deep {
        progs = find_programs(&d, 3);
    }
    // a modern Windows game (its biggest program) runs on this PC's Windows, not in Rust-DOS
    let mode = if !discs.is_empty() {
        "disc"
    } else if progs.first().is_some_and(|p| s(p, "kind") == "modern") {
        "native"
    } else {
        "installed"
    };
    let groups = disc_groups(&discs);
    Ok(json!({"dir": pstr(&d), "name": name, "year": year, "discs": discs, "groups": groups, "programs": progs, "mode": mode}))
}

/// A folder of several Windows games, one a subfolder (Add Game's "several games" for this PC):
/// each subfolder with Windows programs, its name and year from the folder's name, its programs.
fn scan_many(path: &str) -> Result<Value, String> {
    let d = PathBuf::from(pjoin(path, ""));
    if !d.is_dir() {
        return Err(format!("'{path}' isn't a folder."));
    }
    let mut subs: Vec<PathBuf> = std::fs::read_dir(&d)
        .map_err(|e| e.to_string())?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect();
    subs.sort_by_key(|p| name_of(p).to_lowercase());
    let mut games = vec![];
    for sd in subs {
        let progs: Vec<Value> = find_programs(&sd, 3).into_iter().filter(|p| s(p, "kind") != "dos").collect();
        if progs.is_empty() {
            continue;
        }
        let n = name_of(&sd);
        let (name, year) = match NAME_YEAR.captures(&n) {
            Some(m) => (m[1].to_string(), m[2].to_string()),
            None => (n.clone(), String::new()),
        };
        games.push(json!({"dir": pstr(&sd), "name": name, "year": year, "programs": progs}));
    }
    Ok(json!({"dir": pstr(&d), "games": games}))
}

/// The programs in a game's folder, to depth 3: the ones nearest the top first, big before small.
fn find_programs(d: &Path, max_depth: usize) -> Vec<Value> {
    let d = d.to_path_buf();
    let mut programs: Vec<(String, &'static str, u64, usize)> = vec![];
    let mut stack: Vec<(PathBuf, usize)> = vec![(d.clone(), 0)];
    'walk: while let Some((dir, depth)) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        let (mut subdirs, mut files) = (vec![], vec![]);
        for e in rd.flatten() {
            if e.path().is_dir() {
                subdirs.push(e.path());
            } else {
                files.push(e.file_name().to_string_lossy().into_owned());
            }
        }
        for f in files {
            let ext = ext_of(&f);
            if [".exe", ".com", ".bat"].contains(&ext.as_str()) && !SKIP_PROGRAMS.is_match(&f) {
                let full = dir.join(&f);
                let rel = pstr(&full)[pstr(&d).trim_end_matches('\\').len() + 1..].to_string();
                let kind = if f.to_lowercase().ends_with(".exe") { program_kind(&full) } else { "dos" };
                let parts = rel.split('\\').count();
                programs.push((rel, kind, file_size(&full), parts));
            }
        }
        if programs.len() > 300 {
            break 'walk;
        }
        if depth < max_depth {
            for sd in subdirs.into_iter().rev() {
                stack.push((sd, depth + 1));
            }
        }
    }
    programs.sort_by(|a, b| a.3.cmp(&b.3).then(b.2.cmp(&a.2))); // big programs near the top first
    programs.truncate(300);
    programs.into_iter().map(|(rel, kind, size, _)| json!({"rel": rel, "kind": kind, "size": size})).collect()
}

re!(DISC_MARK, r"(?i)[\s._-]*[\(\[]?\b(?:disc|disk|cd|dvd)[\s._-]*(?:\d{1,2}|[a-d])\b(?:\s*of\s*\d+)?[\)\]]?");
const DISC_PREF: [&str; 8] = [".cue", ".chd", ".ccd", ".mds", ".gdi", ".toc", ".iso", ".nrg"];

/// A folder's CD images as games: one image a disc (a .cue before an .iso of the same name), and the
/// discs of one game together, by their names without "(Disc 2)", "CD1" and the like.
fn disc_groups(discs: &[String]) -> Vec<Value> {
    let rank = |f: &str| DISC_PREF.iter().position(|e| *e == ext_of(f)).unwrap_or(99);
    let stem = |f: &str| stem_of(Path::new(f));
    let mut best: Vec<String> = vec![];
    for f in discs {
        match best.iter_mut().find(|b| stem(b).to_lowercase() == stem(f).to_lowercase()) {
            Some(b) => {
                if rank(f) < rank(b) {
                    *b = f.clone();
                }
            }
            None => best.push(f.clone()),
        }
    }
    let mut groups: Vec<(String, Vec<String>)> = vec![];
    for f in best {
        let base = DISC_MARK.replace_all(&stem(&f), "").replace('_', " ");
        let base = base.trim().trim_end_matches(['-', ' ', '.']).to_string();
        let base = if base.is_empty() { stem(&f) } else { base };
        match groups.iter_mut().find(|g| g.0.to_lowercase() == base.to_lowercase()) {
            Some(g) => g.1.push(f),
            None => groups.push((base, vec![f])),
        }
    }
    groups
        .into_iter()
        .map(|(base, mut fs)| {
            fs.sort();
            let (name, year) = match NAME_YEAR.captures(&base) {
                Some(m) => (m[1].to_string(), m[2].to_string()),
                None => (base.clone(), String::new()),
            };
            json!({"name": name, "year": year, "discs": fs})
        })
        .collect()
}

fn make_config(args: &[String]) -> (i32, String) {
    use std::os::windows::process::CommandExt;
    let rd = rustdos();
    match std::process::Command::new(rd.join("rust-dos.exe"))
        .arg("make-config")
        .args(args)
        .current_dir(&rd)
        .creation_flags(0x0800_0000)
        .output()
    {
        Ok(o) => {
            let out = format!("{}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr));
            (o.status.code().unwrap_or(1), out.trim().to_string())
        }
        Err(e) => (1, e.to_string()),
    }
}

fn tail(s0: &str, n: usize) -> String {
    let c = s0.chars().count();
    s0.chars().skip(c.saturating_sub(n)).collect()
}

re!(CONF_LINE, r"(?m)^=== (.+\.conf)\s*$");
re!(HAS_WINDOWS, r"(?m)^\s*windows\s*=");
re!(GAME_SECTION, r"(?m)^\[game\]\s*$");
re!(EMU_SECTION, r"(?m)^\[emulator\]");

/// A file inside the folder d (the game's program), from a path relative to it.
fn program_in(d: &Path, rel: &str) -> Option<PathBuf> {
    if rel.is_empty() {
        return None;
    }
    let prog = resolve(&d.join(rel.replace('/', "\\")));
    (prog.is_file() && is_below(&prog, &resolve(d))).then_some(prog)
}

/// The setup program on a CD in a drive, as D: sees it: the one AUTORUN.INF opens, else SETUP.EXE.
fn cd_setup(root: &Path) -> Result<String, String> {
    let find = |rel: &str| program_in(root, rel).map(|_| format!("D:\\{}", rel.trim_start_matches('\\').to_uppercase()));
    let inf = std::fs::read_dir(root).into_iter().flatten().flatten().map(|e| e.path()).find(|p| name_of(p).eq_ignore_ascii_case("autorun.inf"));
    if let Some(text) = inf.and_then(|p| std::fs::read(p).ok()).map(|b| String::from_utf8_lossy(&b).into_owned()) {
        for line in text.lines() {
            let l = line.trim();
            if l.len() > 5 && l[..5].eq_ignore_ascii_case("open=") {
                let v = l[5..].trim();
                let prog = if let Some(q) = v.strip_prefix('"') { q.split('"').next().unwrap_or("") } else { v.split_whitespace().next().unwrap_or("") };
                if let Some(p) = find(prog) {
                    return Ok(p);
                }
            }
        }
    }
    // then the names DOS games' CDs used too (Little Big Adventure's has INSTALL.BAT)
    ["SETUP.EXE", "INSTALL.EXE", "INSTALL.BAT", "INSTALL.COM", "SETUP.BAT", "SETUP.COM"]
        .iter()
        .find_map(|n| find(n))
        .ok_or_else(|| format!("There's no setup program on the CD in {}: no AUTORUN.INF, and no SETUP or INSTALL program.", pstr(root)))
}

fn add_game(data: &Value) -> Result<Value, String> {
    let d = PathBuf::from(pjoin(s(data, "dir"), ""));
    let name = s(data, "name").trim().to_string();
    let year = s(data, "year").trim().to_string();
    if name.is_empty() || !d.is_dir() {
        return Err("Give the game a name and a folder.".into());
    }
    let mode = s(data, "mode");
    if mode == "native" {
        return add_pc_game(&d, &name, &year, s(data, "program"), s(data, "args"));
    }
    let (launchers, library, rd) = {
        let p = st().paths.read().unwrap();
        (p.launchers.clone(), p.library.clone(), p.rustdos.clone())
    };
    let bat = launchers.join(format!("{} (Rust-DOS).bat", safe_name(&name)));
    if bat.exists() {
        return Err(format!("There's a game named '{name}' already ({}).", name_of(&bat)));
    }
    let mut args: Vec<String> = vec!["rust-dos".into(), pstr(&d), "--config-dir".into(), pstr(&rd), "--name".into(), name.clone()];
    if !year.is_empty() {
        args.extend(["--year".into(), year.clone()]);
    }
    if !data.get("almanac").and_then(Value::as_bool).unwrap_or(true) {
        args.push("--offline".into());
    }
    let mut prog_kind = "";
    let mut cd_win = ""; // the kind of the setup on a CD in a drive, which make-config can't look at
    let rel = s(data, "program").to_string();
    if mode == "installed" {
        let prog = program_in(&d, &rel).ok_or("Pick the game's program.")?;
        prog_kind = program_kind(&prog);
        if prog_kind == "modern" {
            return Err(format!("{rel} needs a newer Windows than Windows 98, so it can't start in Rust-DOS. Add it as a game that runs on this PC's Windows."));
        }
        args.extend(["--installed".into(), pstr(&d), "--program".into(), pstr(&prog), "--game-program".into(), format!("C:\\{}", rel.replace('/', "\\"))]);
    } else {
        args.extend(["--installed".into(), pstr(&library.join(safe_name(&name)).join("C"))]); // the install goes to the library
        // the CD in one of this PC's drives (dir is its root): D: is the drive itself, and as make-config
        // can't look in a drive, the desktop finds the setup as make-config would (AUTORUN.INF's open=, else SETUP.EXE)
        let drive = s(data, "drive");
        if !drive.is_empty() {
            let root = format!("{}:\\", drive.trim_end_matches(['\\', ':']));
            if !win::drives().iter().any(|(r, cd, _)| *cd && r.eq_ignore_ascii_case(&root)) {
                return Err(format!("{root} isn't a CD drive."));
            }
            if std::fs::read_dir(&root).is_err() {
                return Err(format!("There's no CD in {root}."));
            }
            let setup = cd_setup(Path::new(&root))?;
            cd_win = program_in(Path::new(&root), &setup[3..]).map(|p| program_kind(&p)).unwrap_or("");
            if cd_win == "modern" {
                return Err(format!("{} on the CD is for a newer Windows than Windows 98, so it can't start in Rust-DOS.", &setup[3..]));
            }
            args.extend(["--disc".into(), root.clone(), "--installer".into(), setup]);
        }
        // one game's discs from a folder of several games' CD images (all of them when not given)
        for x in data.get("discs").and_then(Value::as_array).into_iter().flatten() {
            let f = program_in(&d, x.as_str().unwrap_or("")).ok_or("One of the CD images isn't in the folder.")?;
            args.extend(["--disc".into(), pstr(&f)]);
        }
    }
    let mut dry = args.clone();
    dry.push("--dry-run".into());
    let (code, out) = make_config(&dry);
    let conf = match CONF_LINE.captures(&out) {
        Some(m) if code == 0 => PathBuf::from(m[1].to_string()),
        _ => return Err(format!("Rust-DOS couldn't make a profile:\n{}", tail(&out, 1500))),
    };
    // make-config names the profile after the game it finds, whatever the name typed. A profile of that
    // name that a launcher starts is that game, added already; one that none starts (left by a Remove
    // before Remove took profiles too) goes to the Recycle Bin, and the new one takes its place.
    if conf.exists() {
        let prof = stem_of(&conf);
        let user = std::fs::read_dir(&launchers).into_iter().flatten().flatten().map(|e| e.path()).find(|p| {
            let t = std::fs::read(p).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
            ext_of(&name_of(p)) == ".bat" && GAME_ARG.captures(&t).is_some_and(|m| m[1].eq_ignore_ascii_case(&prof))
        });
        if let Some(b) = user {
            let other = stem_of(&b).replace(" (Rust-DOS)", "");
            return Err(format!("Rust-DOS takes this to be the same game as {other}, which is in CD Games already (its profile is {prof}). Remove {other} first to add it again."));
        }
        win::recycle(&conf)?;
        let saves = rd.join("saves").join(&prof);
        if saves.is_dir() {
            win::recycle(&saves)?;
        }
    }
    let (code, out) = make_config(&args);
    if code != 0 || !conf.exists() {
        return Err(format!("Rust-DOS couldn't make a profile:\n{}", tail(&out, 1500)));
    }
    let mut text = read_text(&conf).map_err(|e| e.to_string())?;
    // From CD images: the install goes into the library's C: folder, as Add Game says, not into
    // Rust-DOS's saves (overlay=true, which a new profile has, sends all the game writes there,
    // its install too, and the Games page's R would take the install away)
    if mode != "installed" && text.contains("overlay=true") {
        text = text.replacen("overlay=true", "overlay=false", 1);
        write_text(&conf, &text).map_err(|e| e.to_string())?;
    }
    if prog_kind == "win" && !HAS_WINDOWS.is_match(&text) {
        // The almanac had nothing: start from what make-config gives Windows games
        text = GAME_SECTION.replacen(&text, 1, "[game]\nwindows=builtin").into_owned();
        if !EMU_SECTION.is_match(&text) {
            text.push_str("\n[emulator]\nmachine=svga_voodoo3\ncpu=pentium_ii\nmemsize=128\nwin32_version=98se\n");
        }
        write_text(&conf, &text).map_err(|e| e.to_string())?;
    }
    if cd_win == "win" && !EMU_SECTION.is_match(&text) && !HAS_WINDOWS.is_match(&text) {
        // The setup on a CD in a drive is a Windows program: what make-config gives a CD image's Windows
        // setup (it looks in images, not in drives), so Rust-DOS starts Windows 98, not DOS
        let block = "[emulator]\nmachine=svga_voodoo3\ncpu=pentium_ii\nmemsize=128\ncycles=auto\nwin32=true\nwin32_version=98se\n\n";
        text = match text.find("\n[drives]") {
            Some(i) => format!("{}{block}{}", &text[..=i], &text[i + 1..]),
            None => format!("{text}\n{block}"),
        };
        write_text(&conf, &text).map_err(|e| e.to_string())?;
    }
    let _ = set_conf_exit(&conf, close_on_exit());
    std::fs::create_dir_all(&launchers).map_err(|e| e.to_string())?;
    let rel_rd = match relpath(&rd, &launchers) {
        Some(r) => format!("%~dp0{r}"),
        None => pstr(&rd), // on another drive
    };
    let how = if mode != "installed" { "installs it from the CD images the first time".to_string() } else { format!("runs {rel}") };
    let yr = if year.is_empty() { String::new() } else { format!(" ({year})") };
    let stem = stem_of(&conf);
    let body = format!(
        "@echo off\r\nrem Starts {name}{yr} in Rust-DOS (profile games\\{stem}.conf, added with Games Setup on {}).\r\nrem The game is in {}; Rust-DOS {how}.\r\nstart \"\" /D \"{rel_rd}\" \"{rel_rd}\\rust-dos.exe\" --game {stem}\r\n",
        win::today(),
        pstr(&d)
    );
    std::fs::write(&bat, body).map_err(|e| e.to_string())?;
    reload_games();
    Ok(json!({"profile": stem, "bat": name_of(&bat), "id": format!("own:{}", name_of(&bat)), "output": tail(&out, 1500)}))
}

re!(GAME_ARG, r"--game\s+(\S+)");
re!(C_DRIVE, r#"(?m)^\s*C\s*=\s*"?([^"\r\n]+?)"?\s*$"#);

/// The Rust-DOS profile a launcher starts (--game NAME), if it's there.
fn own_profile(g: &Game) -> Option<PathBuf> {
    let b = std::fs::read(&g.app).ok()?;
    let t = String::from_utf8_lossy(&b).into_owned();
    let m = GAME_ARG.captures(&t)?;
    let conf = rustdos().join("games").join(format!("{}.conf", &m[1]));
    conf.is_file().then_some(conf)
}

fn c_drive(text: &str) -> Option<PathBuf> {
    C_DRIVE.captures(text).map(|m| PathBuf::from(m[1].to_string()))
}

fn own_game(file: &str) -> Option<Game> {
    games().get(&format!("own:{}", name_of(Path::new(file)))).cloned()
}

/// After the install from CD images: the programs in the game's C: drive.
/// Where a profile's drive C: has its files: the game's saves folder first (a profile with
/// overlay=true writes there, its install too: saves\<profile>\C beside the games folder), then C: itself.
fn c_dirs(conf: &Path, text: &str) -> Vec<PathBuf> {
    let saves = conf.parent().and_then(Path::parent).map(|rd| rd.join("saves").join(stem_of(conf)).join("C"));
    saves.into_iter().chain(c_drive(text)).filter(|d| d.is_dir()).collect()
}

fn installed_programs(file: &str) -> Result<Value, String> {
    let conf = own_game(file).and_then(|g| own_profile(&g)).ok_or("That game has no Rust-DOS profile.")?;
    let text = read_text(&conf).map_err(|e| e.to_string())?;
    let mut progs: Vec<Value> = vec![];
    for d in c_dirs(&conf, &text) {
        for p in scan_game(&pstr(&d), true)?["programs"].as_array().cloned().unwrap_or_default() {   // the install's own folder, such as C:\GAME
            if !progs.iter().any(|q| s(q, "rel").eq_ignore_ascii_case(s(&p, "rel"))) {
                progs.push(p);
            }
        }
    }
    if progs.is_empty() {
        return Err("The game isn't installed yet: play it once to install it, then set its program.".into());
    }
    Ok(Value::Array(progs))
}

/// Put the installed game's program in its profile: a [launch] section that keeps the installer.
fn set_program(file: &str, rel: &str) -> Result<(), String> {
    let conf = own_game(file).and_then(|g| own_profile(&g)).ok_or("That game has no Rust-DOS profile.")?;
    let text = read_text(&conf).map_err(|e| e.to_string())?;
    if !c_dirs(&conf, &text).iter().any(|c| program_in(c, rel).is_some()) {
        return Err("Pick one of the game's programs.".into());
    }
    let i = text.find(&format!("# {NEEDS_PROGRAM}")).ok_or("The profile has its program already.")?;
    let tail_ = &text[i..];
    // [autoexec] and its lines up to the next section
    let (body, end) = match tail_.find("[autoexec]").filter(|&p| p == 0 || tail_.as_bytes()[p - 1] == b'\n') {
        Some(p) => {
            let after_hdr = tail_[p + 10..].find('\n').map(|n| p + 10 + n + 1).unwrap_or(tail_.len());
            let hdr_ok = tail_[p + 10..after_hdr].trim().is_empty();
            if hdr_ok {
                let e;
                let mut pos = after_hdr;
                loop {
                    if pos >= tail_.len() {
                        e = tail_.len();
                        break;
                    }
                    if tail_[pos..].starts_with('[') {
                        e = pos;
                        break;
                    }
                    match tail_[pos..].find('\n') {
                        Some(n) => pos += n + 1,
                        None => {
                            e = tail_.len();
                            break;
                        }
                    }
                }
                (Some(tail_[after_hdr..e].to_string()), e)
            } else {
                (None, 0)
            }
        }
        None => (None, 0),
    };
    let lines: Vec<String> = body.as_deref().unwrap_or("").lines().map(str::trim).filter(|l| !l.is_empty()).map(String::from).collect();
    let drive = lines
        .iter()
        .find(|l| l.len() == 2 && l.as_bytes()[0].is_ascii_alphabetic() && l.ends_with(':'))
        .cloned()
        .unwrap_or_else(|| "D:".into());
    let folder = lines.iter().find(|l| l.to_uppercase().starts_with("CD ")).map(|l| l[3..].trim().to_string()).unwrap_or_else(|| "\\".into());
    // the installer: the last line that runs something (not EXIT, a drive or a CD)
    let setup = lines
        .iter()
        .rev()
        .find(|l| {
            let u = l.to_uppercase();
            u != "EXIT" && !u.starts_with("CD ") && !u.starts_with("CD\\") && !(l.len() == 2 && l.ends_with(':')) && !u.starts_with("REM ") && !u.starts_with('@')
        })
        .cloned()
        .unwrap_or_else(|| "SETUP.EXE".into());
    // make-config runs a batch file with CALL (CALL INSTALL.BAT): the installer is the file itself
    let setup = match setup.get(..5) {
        Some(c) if c.eq_ignore_ascii_case("CALL ") => setup[5..].trim().to_string(),
        _ => setup,
    };
    let installer = format!("{drive}{}\\{setup}", folder.trim_end_matches('\\'));
    let rest = if body.is_some() { &tail_[end..] } else { "" };
    let mut new = format!("{}[launch]\ngame=C:\\{}\ninstaller={installer}\n", &text[..i], rel.replace('/', "\\"));
    if !rest.trim().is_empty() {
        new.push('\n');
        new.push_str(rest.trim_start());
    }
    write_text(&conf, &new).map_err(|e| e.to_string())?;
    reload_games();
    Ok(())
}

fn exe_icon(path: &str, size: u32) -> Option<Arc<Vec<u8>>> {
    let key = (path.to_string(), size);
    if let Some(v) = st().icons.lock().unwrap().get(&key) {
        return v.clone();
    }
    let ico = crate::pe::exe_icon(Path::new(path), size).map(Arc::new);
    st().icons.lock().unwrap().insert(key, ico.clone());
    ico
}

/// A Windows game that runs on this PC: only remembered in settings.json, nothing is written to the game.
fn add_pc_game(d: &Path, name: &str, year: &str, rel: &str, args: &str) -> Result<Value, String> {
    let prog = program_in(d, rel).ok_or("Pick the game's program.")?;
    if ![".exe", ".bat", ".cmd", ".lnk", ".url"].contains(&ext_of(&name_of(&prog)).as_str()) {
        return Err("Pick a program (.exe) for the game.".into());
    }
    let mut pcs: Vec<Value> = read_settings().get("pc").and_then(Value::as_array).cloned().unwrap_or_default();
    if pcs.iter().any(|x| s(x, "t").to_lowercase() == name.to_lowercase()) {
        return Err(format!("There's a PC game named '{name}' already."));
    }
    let mut gid = slug(name);
    if gid.is_empty() {
        gid = "game".into();
    }
    while pcs.iter().any(|x| s(x, "id") == gid) {
        gid.push_str("-2");
    }
    pcs.push(json!({"id": gid, "t": name, "y": year, "app": pstr(&prog), "args": args}));
    write_settings(vec![("pc", Value::Array(pcs))]).map_err(|e| e.to_string())?;
    reload_games();
    Ok(json!({"id": format!("pc:{gid}"), "pc": true}))
}

fn remove_game(file: &str, gid: &str) -> Result<(), String> {
    if gid.starts_with("pc:") {
        let pcs: Vec<Value> = read_settings().get("pc").and_then(Value::as_array).cloned().unwrap_or_default();
        let left: Vec<Value> = pcs.iter().filter(|x| format!("pc:{}", s(x, "id")) != gid).cloned().collect();
        if left.len() == pcs.len() {
            return Err("There's no such PC game.".into());
        }
        write_settings(vec![("pc", Value::Array(left))]).map_err(|e| e.to_string())?;
        reload_games();
        return Ok(());
    }
    let launchers = st().paths.read().unwrap().launchers.clone();
    let bat = launchers.join(name_of(Path::new(file)));
    if ext_of(&name_of(&bat)) != ".bat" || !bat.is_file() {
        return Err(format!("There's no '{file}' in {}.", pstr(&launchers)));
    }
    // its Rust-DOS profile and the profile's saves go too (all to the Recycle Bin), unless another
    // launcher starts the same profile; the game's own files stay
    let conf = own_game(file).and_then(|g| own_profile(&g));
    win::recycle(&bat)?;
    if let Some(conf) = conf {
        let prof = stem_of(&conf);
        let shared = std::fs::read_dir(&launchers).into_iter().flatten().flatten().any(|e| {
            let t = std::fs::read(e.path()).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
            ext_of(&name_of(&e.path())) == ".bat" && GAME_ARG.captures(&t).is_some_and(|m| m[1].eq_ignore_ascii_case(&prof))
        });
        if !shared {
            win::recycle(&conf)?;
            let saves = rustdos().join("saves").join(&prof);
            if saves.is_dir() {
                win::recycle(&saves)?;
            }
        }
    }
    reload_games();
    Ok(())
}

/// Rename a game you added. A PC game: its name in settings.json (the id stays). A CD game: its
/// launcher's file name (the name and id come from it) and the profile's name=, with its play times
/// and the recently played list moved to the new id. Returns the game's id after the rename.
fn rename_game(gid: &str, name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Give the game a name.".into());
    }
    if gid.starts_with("pc:") {
        let mut pcs: Vec<Value> = read_settings().get("pc").and_then(Value::as_array).cloned().unwrap_or_default();
        let e = pcs.iter_mut().find(|x| format!("pc:{}", s(x, "id")) == gid).ok_or("There's no such PC game.")?;
        e["t"] = json!(name);
        write_settings(vec![("pc", Value::Array(pcs))]).map_err(|e| e.to_string())?;
        reload_games();
        return Ok(gid.to_string());
    }
    let g = games().get(gid).cloned().filter(|g| g.c == "own").ok_or("There's no such game.")?;
    let bat = PathBuf::from(&g.app);
    let new = bat.with_file_name(format!("{} (Rust-DOS).bat", safe_name(name)));
    let same_file = name_of(&new).eq_ignore_ascii_case(&name_of(&bat));
    if new.exists() && !same_file {
        return Err(format!("There's a game named '{name}' already ({}).", name_of(&new)));
    }
    // the profile's name (Rust-DOS's window title); the launcher still starts the same profile
    if let Some(conf) = own_profile(&g) {
        if let Ok(text) = read_text(&conf) {
            let mut done = false;
            let out: Vec<String> = text
                .split('\n')
                .map(|l| {
                    if !done && l.trim_start().to_lowercase().starts_with("name=") {
                        done = true;
                        format!("name={name}{}", if l.ends_with('\r') { "\r" } else { "" })
                    } else {
                        l.to_string()
                    }
                })
                .collect();
            if done {
                std::fs::write(&conf, out.join("\n")).map_err(|e| format!("Could not change {}: {e}", name_of(&conf)))?;
            }
        }
    }
    if same_file && name_of(&new) == name_of(&bat) {
        reload_games();
        return Ok(gid.to_string());
    }
    if same_file {
        // only the case changes: Windows renames in two steps
        let tmp = bat.with_extension("bat.rename");
        std::fs::rename(&bat, &tmp).and_then(|_| std::fs::rename(&tmp, &new))
    } else {
        std::fs::rename(&bat, &new)
    }
    .map_err(|e| format!("Could not rename {}: {e}", name_of(&bat)))?;
    let nid = format!("own:{}", name_of(&new));
    {
        let _lock = st().plays.lock().unwrap();
        let mut all = read_plays();
        if let Some(v) = all.as_object_mut().and_then(|o| o.remove(gid)) {
            all[&nid] = v;
            let tmp = plays_file().with_extension("json.tmp");
            if std::fs::write(&tmp, serde_json::to_vec_pretty(&all).unwrap_or_default()).is_ok() {
                let _ = std::fs::rename(&tmp, plays_file());
            }
        }
    }
    {
        let _one = st().files.lock().unwrap();
        let r: Vec<Value> = read_recent().as_array().cloned().unwrap_or_default();
        if r.iter().any(|x| x.as_str() == Some(gid)) {
            let r: Vec<Value> = r.into_iter().map(|x| if x.as_str() == Some(gid) { json!(nid) } else { x }).collect();
            let _ = write_whole(&st().recent, &serde_json::to_vec(&r).unwrap_or_default());
        }
    }
    reload_games();
    Ok(nid)
}

// ------------------------------------------------------------- requests

pub struct Resp {
    pub status: u16,
    pub ctype: String,
    pub body: Vec<u8>,
    pub headers: Vec<(String, String)>,
}

impl Resp {
    fn json(status: u16, v: Value) -> Resp {
        Resp { status, ctype: "application/json".into(), body: serde_json::to_vec(&v).unwrap_or_default(), headers: vec![] }
    }
    fn bytes(ctype: &str, body: Vec<u8>, cache: bool) -> Resp {
        let mut r = Resp { status: 200, ctype: ctype.into(), body, headers: vec![] };
        if cache {
            r.headers.push(("Cache-Control".into(), "max-age=86400".into()));
        }
        r
    }
    fn err(status: u16, msg: impl Into<String>) -> Resp {
        Resp::json(status, json!({"error": msg.into()}))
    }
    fn empty404() -> Resp {
        Resp { status: 404, ctype: "text/plain".into(), body: vec![], headers: vec![] }
    }
}

fn mime(ext: &str) -> &'static str {
    match ext {
        ".html" | ".htm" => "text/html; charset=utf-8",
        ".js" => "text/javascript; charset=utf-8",
        ".css" => "text/css; charset=utf-8",
        ".png" => "image/png",
        ".jpg" | ".jpeg" => "image/jpeg",
        ".gif" => "image/gif",
        ".bmp" => "image/bmp",
        ".svg" => "image/svg+xml",
        ".ico" => "image/x-icon",
        ".wav" => "audio/wav",
        ".ttf" => "font/ttf",
        ".pdf" => "application/pdf",
        ".txt" => "text/plain; charset=windows-1252",
        ".mp3" => "audio/mpeg",
        ".ogg" | ".opus" => "audio/ogg",
        ".flac" => "audio/flac",
        ".m4a" => "audio/mp4",
        ".mp4" | ".m4v" => "video/mp4",
        ".webm" => "video/webm",
        ".ogv" => "video/ogg",
        _ => "application/octet-stream",
    }
}

re!(RANGE, r"bytes=(\d*)-(\d*)");
const CHUNK: u64 = 8 << 20; // an open range (a video) is sent in pieces of this size

/// A file, in pieces if the player asks for a range (seeking in videos).
fn send_file(path: &Path, range: Option<&str>) -> Resp {
    use std::io::{Read, Seek, SeekFrom};
    let size = file_size(path);
    let (mut start, mut end) = (0u64, size.saturating_sub(1));
    let mut status = 200;
    let mut headers = vec![("Accept-Ranges".to_string(), "bytes".to_string())];
    if let Some(m) = range.and_then(|r| RANGE.captures(r)) {
        if !m[1].is_empty() || !m[2].is_empty() {
            if !m[1].is_empty() {
                start = m[1].parse().unwrap_or(0);
                end = if !m[2].is_empty() { m[2].parse::<u64>().unwrap_or(end).min(end) } else { end };
            } else {
                start = size.saturating_sub(m[2].parse().unwrap_or(0));
            }
            end = end.min(start + CHUNK - 1);
            status = 206;
            headers.push(("Content-Range".into(), format!("bytes {start}-{end}/{size}")));
        }
    }
    let mut body = vec![];
    if size > 0 && end >= start {
        if let Ok(mut fh) = std::fs::File::open(path) {
            let _ = fh.seek(SeekFrom::Start(start));
            let _ = fh.take(end - start + 1).read_to_end(&mut body);
        }
    }
    let ext = ext_of(&name_of(path));
    if [".htm", ".html", ".svg", ".xml", ".xhtml"].contains(&ext.as_str()) {
        // Pages from Extras get no scripts and no access to this desktop's own pages
        headers.push(("Content-Security-Policy".into(), "sandbox".into()));
    }
    Resp { status, ctype: mime(&ext).into(), body, headers }
}

fn game_file(kind: &str, gid: &str, rel: &str) -> Option<PathBuf> {
    let gl = games();
    let g = gl.get(gid)?;
    if kind == "m" {
        return (!g.man.is_empty() && Path::new(&g.man).is_file()).then(|| PathBuf::from(&g.man));
    }
    let f = inside(&extras_dir(g)?, rel)?;
    f.is_file().then_some(f)
}

fn unquote(s0: &str) -> String {
    percent_encoding::percent_decode_str(s0).decode_utf8_lossy().into_owned()
}

fn query(q: &str) -> HashMap<String, String> {
    q.split('&')
        .filter(|x| !x.is_empty())
        .filter_map(|kv| {
            let (k, v) = kv.split_once('=').unwrap_or((kv, ""));
            let v = v.replace('+', " ");
            (!v.is_empty()).then(|| (unquote(k), unquote(&v)))
        })
        .collect()
}

const LOOK_ONLY: [&str; 5] = ["/api/browse", "/api/detect", "/api/scan", "/api/scanmany", "/api/programs"]; // POSTs that change nothing

pub struct Req<'a> {
    pub method: &'a str,
    pub target: &'a str, // path?query
    pub token: Option<String>,
    pub range: Option<String>,
    pub body: &'a [u8],
}

pub fn handle(r: &Req) -> Resp {
    let res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        if r.method == "POST" {
            post(r)
        } else {
            get(r)
        }
    }));
    res.unwrap_or_else(|e| {
        let msg = e.downcast_ref::<String>().cloned().or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_default();
        Resp::err(500, format!("Error: {msg}"))
    })
}

fn get(r: &Req) -> Resp {
    let (path, q) = r.target.split_once('?').unwrap_or((r.target, ""));
    let q = query(q);
    let qid = q.get("id").cloned().unwrap_or_default();
    match path {
        "/" => {
            let html = read_text(&st().web.join("index.html")).unwrap_or_default().replace("%%TOKEN%%", &st().token);
            return Resp::bytes(mime(".html"), html.into_bytes(), false);
        }
        "/api/games" => {
            let gl = games();
            let mut slim = Vec::with_capacity(gl.games.len());
            let mut cx = RunsCtx::new();
            let mut dirs = HashMap::new();
            for g in &gl.games {
                let (m, x) = game_flags(g);
                let inst = installed_in(g, &mut dirs);
                let mut o = Map::new();
                for (k, v) in [("id", &g.id), ("c", &g.c), ("t", &g.t), ("y", &g.y), ("g", &g.g), ("d", &g.d), ("p", &g.p)] {
                    o.insert(k.into(), json!(v));
                }
                o.insert("i".into(), json!(inst));
                o.insert("m".into(), json!(m));
                o.insert("x".into(), json!(x));
                let r = runs_in_with(g, inst, &mut cx);
                o.insert("r".into(), json!(r));
                if inst && ["dos", "w9x", "w3x"].contains(&g.c.as_str()) {
                    // eXo's way: what it plays in, or what Shift and the Plays in tab would pick
                    let eb = exo_build(g, &mut cx);
                    if !eb.is_empty() {
                        o.insert("eb".into(), json!(eb));
                    }
                }
                o.insert("me".into(), json!(if m { ext_of(&g.man) } else { String::new() }));
                if music_for(g).is_some() {
                    o.insert("mu".into(), json!(true));
                }
                if g.sv > 0 {
                    o.insert("sr".into(), json!((g.sr * 10.0).round() / 10.0));
                    o.insert("sv".into(), json!(g.sv));
                }
                slim.push(Value::Object(o));
            }
            let s0 = read_settings();
            let cs: Vec<Value> = colls().iter().map(|c| json!([c.key, c.name])).collect();
            return Resp::json(200, json!({"games": slim, "recent": read_recent(), "scale": s0.get("scale").cloned().unwrap_or(json!(1)),
                                          "collections": cs, "problems": problems(),
                                          "fullscreen": st().full.load(Ordering::Relaxed),
                                          "startFullscreen": s0.get("fullscreen").and_then(Value::as_bool).unwrap_or(false),
                                          "stepAside": step_aside_on(), "closeOnExit": close_on_exit(), "plays": read_plays(),
                                          "kitOk": kit_ok(), "rustdosOk": rustdos().join("rust-dos.exe").is_file(), "applying": st().apply.lock().unwrap().0,
                                          "firstRun": s0.get("setupDone").and_then(Value::as_bool) != Some(true)}));
        }
        // Internet Explorer's 1998 mode: the Wayback Machine's copy of a page (web.rs). The page's frame is
        // sandboxed; the header keeps an archived page from running anything even outside it.
        "/api/web" => {
            let p = crate::web::page(q.get("ts").map(String::as_str).unwrap_or("1998"), q.get("url").map(String::as_str).unwrap_or(""));
            let mut r = Resp::bytes(&p.ctype, p.body.clone(), false);
            r.headers.push(("Content-Security-Policy".into(), "sandbox allow-same-origin allow-forms; script-src 'none'; object-src 'none'; frame-ancestors 'self'".into()));
            return r;
        }
        "/api/setupinfo" => return Resp::json(200, setup_info()),
        "/api/applystatus" => return Resp::json(200, apply_status()),
        "/api/info" => {
            let gl = games();
            let Some(g) = gl.get(&qid) else { return Resp::err(404, "unknown game") };
            return Resp::json(200, json!({"notes": g.notes, "img": image_for(g).is_some(), "shots": shots_for(g).len(), "music": music_for(g).is_some(), "app": g.app}));
        }
        "/api/uninstall" => {
            let gl = games();
            let Some(g) = gl.get(&qid) else { return Resp::err(404, "unknown game") };
            return match uninstall_info(g) {
                Ok((dir, save)) => Resp::json(200, json!({"dir": pstr(&dir), "canBackup": save.is_some(),
                    "hasSave": save.as_ref().is_some_and(|(_, out)| out.is_file())})),
                Err(e) => Resp::err(400, e),
            };
        }
        "/api/saves" => {
            let gl = games();
            let Some(g) = gl.get(&qid) else { return Resp::err(404, "unknown game") };
            return Resp::json(200, saves_info(g));
        }
        "/api/winstate" => {
            return Resp::json(200, json!({"full": st().full.load(Ordering::Relaxed), "max": st().max.load(Ordering::Relaxed)}));
        }
        "/api/size" => {
            // how much an installed eXo game takes, and what's free on its drive (Add/Remove Programs, Properties)
            let gl = games();
            let Some(g) = gl.get(&qid) else { return Resp::err(404, "unknown game") };
            let Some(dir) = install_dir(g).filter(|d| !is_ours(g) && d.is_dir()) else { return Resp::err(404, "not installed") };
            let drive: String = pstr(&dir).chars().take(2).collect();
            return Resp::json(200, json!({"bytes": dir_size(&dir), "free": win::disk_free(&dir), "drive": drive}));
        }
        "/api/runs" => {
            let gl = games();
            let Some(g) = gl.get(&qid).filter(|g| !is_ours(g)) else { return Resp::err(404, "not an eXo game") };
            let mut k = kit_state(g);
            let (busy, error) = st().apply.lock().unwrap().clone();
            k.insert("runs".into(), json!(runs_in(g)));
            k.insert("busy".into(), json!(busy));
            k.insert("error".into(), json!(error));
            k.insert("list".into(), json!(list_file(&g.c)));
            k.insert("exoWay".into(), json!(coll_exo_way_in(&kit_ini(), &g.c))); // the whole collection (Games Setup)
            return Resp::json(200, Value::Object(k));
        }
        "/api/extras" => {
            let gl = games();
            let items = gl.get(&qid).and_then(|g| list_extras(g, q.get("sub").map(String::as_str).unwrap_or("")));
            return match items {
                Some(i) => Resp::json(200, json!({"items": i})),
                None => Resp::err(404, "no such folder"),
            };
        }
        "/api/notices" => return Resp::json(200, notices()),
        "/api/appupdate" => return Resp::json(200, app_update()),
        "/api/version" => {
            let v = std::fs::read_to_string(rustdos().join("latest-version")).map(|s| s.trim().to_string()).unwrap_or_default();
            return Resp::json(200, json!({"version": v}));
        }
        "/api/ping" => return Resp::json(200, json!({"ok": true})),
        "/exeicon" => {
            let gl = games();
            let size = q.get("s").and_then(|s| s.parse().ok()).unwrap_or(32);
            let ico = gl.get(&qid).filter(|g| g.c == "pc").and_then(|g| exe_icon(&g.app, size));
            return match ico {
                Some(i) => Resp::bytes("image/x-icon", (*i).clone(), true),
                None => Resp::empty404(), // the page falls back to the generic icon
            };
        }
        "/music" => {
            let gl = games();
            return match gl.get(&qid).and_then(music_for) {
                Some(p) => send_file(Path::new(&p), r.range.as_deref()),
                None => Resp::empty404(),
            };
        }
        "/img" => {
            let gl = games();
            // shot=N: the game's Nth gameplay screenshot (from 0) instead of its box art
            let shot = q.get("shot").and_then(|n| n.parse::<usize>().ok());
            let found = gl.get(&qid).and_then(|g| match shot {
                Some(n) => shots_for(g).get(n).cloned(),
                None => image_for(g),
            });
            let Some(p) = found else { return Resp::empty404() };
            // s: a smaller copy that fits in s x s (thumbnails, the side panel), so the page doesn't hold full-size box art
            if let Some(s) = q.get("s").and_then(|s| s.parse::<u32>().ok()) {
                if let Some((ctype, b)) = small_image(Path::new(&p), if s <= 192 { 192 } else { 512 }) {
                    return Resp::bytes(ctype, b, true);
                }
            }
            return match std::fs::read(&p) {
                Ok(b) => Resp::bytes(mime(&ext_of(&p)), b, true),
                Err(_) => Resp::empty404(),
            };
        }
        _ => {}
    }
    if path.starts_with("/x/") || path.starts_with("/m/") {
        let parts: Vec<&str> = path.splitn(4, '/').collect(); // "", "x", id, rel
        let rel = parts.get(3).map(|x| unquote(x)).unwrap_or_default();
        return match game_file(parts[1], &unquote(parts.get(2).unwrap_or(&"")), &rel) {
            Some(f) => send_file(&f, r.range.as_deref()),
            None => Resp::err(404, "not found"),
        };
    }
    let rel = unquote(path);
    if let Some(f) = inside(&st().web, rel.trim_start_matches('/')) {
        if f.is_file() {
            return match std::fs::read(&f) {
                Ok(b) => Resp::bytes(mime(&ext_of(&name_of(&f))), b, false),
                Err(_) => Resp::err(404, "not found"),
            };
        }
    }
    Resp::err(404, "not found")
}

fn post(r: &Req) -> Resp {
    if r.token.as_deref() != Some(st().token.as_str()) {
        return Resp::err(403, "token");
    }
    let path = r.target.split('?').next().unwrap_or("");
    if st().readonly && !LOOK_ONLY.contains(&path) && path != "/api/fullscreen" {   // full screen: saved only when not read-only
        return Resp::err(403, "read-only");
    }
    let data: Value = if r.body.is_empty() {
        json!({})
    } else {
        match serde_json::from_slice(r.body) {
            Ok(v) => v,
            Err(_) => return Resp::err(400, "json"),
        }
    };
    let gl = games();
    let id = s(&data, "id").to_string();
    // the Games Setup group: errors come back as 400 with the message
    let setup: Option<Result<Value, String>> = match path {
        "/api/browse" => {
            let exts: Vec<String> = data.get("exts").and_then(Value::as_array).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
            Some(browse(s(&data, "path"), &exts))
        }
        "/api/detect" => Some(Ok(json!({"found": detect_collection(s(&data, "path"))}))),
        "/api/scan" => Some(scan_game(s(&data, "path"), data.get("deep").and_then(Value::as_bool).unwrap_or(false))),
        "/api/scanmany" => Some(scan_many(s(&data, "path"))),
        "/api/collection" => Some(if let Some(v) = data.get("exoWay").and_then(Value::as_bool) {
            // Games Setup > Collections: the whole collection eXo's way, or in Rust-DOS (its games list)
            let key = s(&data, "key");
            if !KEYS.contains(&key) {
                Err(format!("'{key}'"))
            } else {
                edit_kit_ini(&coll_way_key(key), if v { "exo" } else { "rustdos" }).map_err(|e| e.to_string()).map(|_| reload_games())
            }
        } else {
            match data.get("hide").filter(|h| !h.is_null()) {
                Some(h) => hide_collection(s(&data, "key"), h.as_bool().unwrap_or(false)),
                None => set_collection(s(&data, "key"), s(&data, "root")),
            }
        }
        .map(|_| setup_info())),
        "/api/folder" => Some(set_folder(s(&data, "kind"), s(&data, "path")).map(|_| setup_info())),
        "/api/addgame" => Some(add_game(&data)),
        "/api/programs" => Some(installed_programs(s(&data, "file")).map(|p| json!({"programs": p}))),
        "/api/setprogram" => Some(set_program(s(&data, "file"), s(&data, "program")).map(|_| setup_info())),
        "/api/removegame" => Some(remove_game(s(&data, "file"), &id).map(|_| setup_info())),
        "/api/renamegame" => Some(rename_game(&id, s(&data, "name")).map(|nid| {
            let mut v = setup_info();
            v["id"] = json!(nid);
            v
        })),
        _ => None,
    };
    if let Some(res) = setup {
        return match res {
            Ok(v) => Resp::json(200, v),
            Err(e) => Resp::err(400, e),
        };
    }
    match path {
        "/api/launch" => {
            // right-click > Play in Rust-DOS / Play eXo's Way: for this start only
            let how = data.get("how").and_then(Value::as_str).unwrap_or("");
            if how == "rustdos" {
                if let Some(g) = gl.get(&id).filter(|g| KEYS.contains(&g.c.as_str()) && !matches!(runs_in(g), "rb" | "rd")) {
                    return match play_in_rustdos(g) {
                        Ok(()) => {
                            watch_game(Some(id.clone()), None);
                            add_recent(&id);
                            Resp::json(200, json!({"ok": true, "recent": read_recent()}))
                        }
                        Err(e) => Resp::err(400, e),
                    };
                }
            }
            let (p, args) = if id == "rustdos" {
                let list = st().paths.read().unwrap().rustdos_list();
                (if list.is_file() { list } else { rustdos().join("rust-dos.exe") }, String::new())
            } else {
                match gl.get(&id) {
                    Some(g) => (PathBuf::from(&g.app), g.args.clone()),
                    None => return Resp::err(404, "unknown game"),
                }
            };
            if !p.exists() {
                return Resp::err(404, format!("Cannot find '{}'.", pstr(&p)));
            }
            // A launcher that starts a Rust-DOS profile: EXIT or not, as System Configuration says
            if let Some(conf) = gl.get(&id).and_then(own_profile) {
                let _ = set_conf_exit(&conf, close_on_exit());
            }
            // eXo's games can carry the hooks of an eXo + Rust-DOS kit (put there by another desktop, or
            // its bats). Without Rust-DOS here, the kit is told to send them eXo's way, as Shift does.
            if gl.get(&id).is_some_and(|g| KEYS.contains(&g.c.as_str())) {
                if kit_ok() && how != "exo" {
                    std::env::remove_var("EXOKIT_EXOWAY");
                } else {
                    std::env::set_var("EXOKIT_EXOWAY", "1");
                }
            }
            // Like a double-click in Explorer, started in the program's own folder.
            win::allow_foreground();
            let pc = gl.get(&id).is_some_and(|g| g.c == "pc");
            let mut proc = None;
            if pc {
                match win::shell_open_process(&pstr(&p), (!args.is_empty()).then_some(args.as_str()), &parent(&pstr(&p))) {
                    Ok(h) => proc = h,
                    Err(()) => return Resp::err(500, format!("Could not start '{}'.", name_of(&p))),
                }
            } else if let Err(e) = win::shell_open(&pstr(&p), &args, &parent(&pstr(&p))) {
                return Resp::err(500, format!("Could not start '{}': {e}", name_of(&p)));
            }
            watch_game((id != "rustdos").then(|| id.clone()), proc);
            if id != "rustdos" {
                add_recent(&id);
            }
            Resp::json(200, json!({"ok": true, "recent": read_recent()}))
        }
        "/api/uninstall" => {
            let Some(g) = gl.get(&id) else { return Resp::err(404, "unknown game") };
            let backup = data.get("backup").and_then(Value::as_bool).unwrap_or(false);
            match uninstall(g, backup) {
                Ok(()) => Resp::json(200, json!({"ok": true})),
                Err(e) => Resp::err(500, e),
            }
        }
        "/api/saves" => {
            let Some(g) = gl.get(&id) else { return Resp::err(404, "unknown game") };
            let r = match data.get("action").and_then(Value::as_str).unwrap_or("") {
                "keep" => keep_saves(g).map(|kept| json!({"kept": kept})),
                "restore" => restore_saves(g).map(|_| json!({"ok": true})),
                // to the Recycle Bin, so a mistake can be undone
                "delete" => match save_paths(g) {
                    Some((_, out)) if out.is_file() => win::recycle(&out).map(|_| json!({"ok": true})),
                    _ => Err(format!("No saves are kept for {}.", g.t)),
                },
                _ => Err("unknown action".into()),
            };
            match r {
                Ok(mut v) => {
                    v["info"] = saves_info(g);
                    Resp::json(200, v)
                }
                Err(e) => Resp::err(500, e),
            }
        }
        "/api/setup" => {
            let Some(g) = gl.get(&id) else { return Resp::err(404, "unknown game") };
            let Some(bat) = setup_bat(g) else { return Resp::err(404, format!("'{}' has no eXo setup (Install.bat).", g.t)) };
            match run_setup(&bat) {
                Ok(()) => Resp::json(200, json!({"ok": true})),
                Err(e) => Resp::err(500, e),
            }
        }
        "/api/runs" => {
            let Some(g) = gl.get(&id).filter(|g| !is_ours(g)) else { return Resp::err(404, "not an eXo game") };
            let rust = data.get("rust").and_then(Value::as_bool).unwrap_or(true);
            let set = data.get("settings").and_then(Value::as_str);
            if let Err(e) = edit_list(g, rust, set) {
                return Resp::err(500, format!("OSError: {e}"));
            }
            run_apply_game(g); // only this game: the rest of its collection is as it was
            Resp::json(200, json!({"ok": true}))
        }
        "/api/openfile" => {
            let kind = data.get("kind").and_then(Value::as_str).unwrap_or("x");
            let Some(f) = game_file(kind, &id, s(&data, "p")) else { return Resp::err(404, "Cannot find that file.") };
            match open_with_windows(&f, None) {
                Ok(()) => Resp::json(200, json!({"ok": true})),
                Err(e) => Resp::err(500, e),
            }
        }
        "/api/web" => {
            let Some((_, url)) = WEB_PAGES.iter().find(|(k, _)| Some(*k) == data.get("page").and_then(Value::as_str)) else {
                return Resp::err(404, "no such page");
            };
            match win::shell_open(url, "", "") {
                Ok(()) => Resp::json(200, json!({"ok": true})),
                Err(e) => Resp::err(500, e),
            }
        }
        "/api/minimize" => {
            win::minimize(st().hwnd.load(Ordering::Relaxed)); // Shut Down > Stand by: always
            Resp::json(200, json!({"ok": true}))
        }
        "/api/screen" => {
            // Screen area: the page grows or shrinks as a whole
            let sc = data.get("scale").and_then(Value::as_f64).unwrap_or(1.0).clamp(0.5, 4.0);
            let sc = (sc * 1000.0).round() / 1000.0;
            let _ = write_settings(vec![("scale", json!(sc))]);
            if let Some(ui) = st().ui.get() {
                ui(Ui::Zoom(sc));
            }
            Resp::json(200, json!({"ok": true}))
        }
        "/api/window" => {
            let action = data.get("action").and_then(Value::as_str).unwrap_or("");
            if !["min", "max", "close", "drag"].contains(&action) {
                return Resp::err(400, "unknown action");
            }
            if let Some(ui) = st().ui.get() {
                ui(Ui::Window(action.into()));
            }
            Resp::json(200, json!({"ok": true}))
        }
        "/api/fullscreen" => {
            // the window's full screen, kept for the next start ("now": false only keeps it, as System Configuration does)
            let on = data.get("on").and_then(Value::as_bool).unwrap_or(false);
            if !st().readonly {
                let _ = write_settings(vec![("fullscreen", json!(on))]);
            }
            if data.get("now").and_then(Value::as_bool).unwrap_or(true) {
                st().full.store(on, Ordering::Relaxed);
                if let Some(ui) = st().ui.get() {
                    ui(Ui::FullScreen(on));
                }
            }
            Resp::json(200, json!({"on": on}))
        }
        "/api/reset" => {
            // Games Setup > Start Over: forget the folders, the collections shown, the PC games and that
            // Setup was done, so the next start runs Setup. The collection folders live in the kit's kit.ini,
            // so they're emptied there too.
            if kit().join("kit.ini").is_file() {
                for key in KEYS {
                    if let Err(e) = edit_kit_ini(kit_key(key), "") {
                        return Resp::err(500, e.to_string());
                    }
                }
            }
            let mut keys = vec!["rustdos", "launchers", "library", "tracker", "hidden", "pc", "setupDone", "collections"];
            let personal = data.get("personal").and_then(Value::as_bool).unwrap_or(false);
            if personal {
                keys.extend(["scale", "fullscreen", "stepAside"]);
            }
            if let Err(e) = write_settings(keys.into_iter().map(|k| (k, Value::Null)).collect()) {
                return Resp::err(500, e.to_string());
            }
            if personal {
                let _one = st().files.lock().unwrap();
                let _ = write_whole(&st().recent, b"[]");
                let _ = std::fs::write(plays_file(), b"{}");
            }
            *st().paths.write().unwrap() = paths_from_settings();
            reload_games();
            Resp::json(200, json!({"ok": true}))
        }
        "/api/prefs" => {
            // System Configuration's settings kept in settings.json
            if let Some(v) = data.get("stepAside").and_then(Value::as_bool) {
                if let Err(e) = write_settings(vec![("stepAside", json!(v))]) {
                    return Resp::err(500, e.to_string());
                }
            }
            // Setup (the first start) is done
            if data.get("setupDone").and_then(Value::as_bool) == Some(true) {
                if let Err(e) = write_settings(vec![("setupDone", json!(true))]) {
                    return Resp::err(500, e.to_string());
                }
            }
            // and in the kit's kit.ini, which the kit reads when it starts an eXo game
            if let Some(v) = data.get("closeOnExit").and_then(Value::as_bool) {
                if let Err(e) = edit_kit_ini("closeonexit", if v { "true" } else { "false" }) {
                    return Resp::err(500, e.to_string());
                }
            }
            Resp::json(200, json!({"ok": true}))
        }
        "/api/shutdown" => {
            std::thread::spawn(|| {
                std::thread::sleep(std::time::Duration::from_millis(300));
                match st().ui.get() {
                    Some(ui) => ui(Ui::Exit),
                    None => std::process::exit(0),
                }
            });
            Resp::json(200, json!({"ok": true}))
        }
        _ => Resp::err(404, "not found"),
    }
}
