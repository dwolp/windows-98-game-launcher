"""Windows 98 SE (was Game Desktop 98): a Windows 98 style desktop for the eXo collections and our
own Rust-DOS launchers. Made by Claude for this PC (2026-12-15).

Runs a small web server on 127.0.0.1 and opens it in an Edge app window.
Double-clicking a game runs the game's own .bat, the same file LaunchBox and
NostalgiApp run, so the eXo + Rust-DOS kit hooks start it in Rust-DOS.

  pyw server.py            start (fullscreen)
  pyw server.py --window   start in a normal window
  py  server.py --rebuild  rebuild the game list cache and quit
"""

import json
import os
import re
import secrets
import subprocess
import sys
import threading
import time
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

HERE = Path(__file__).resolve().parent
WEB = HERE / "web"
CACHE = HERE / "games-cache.json"
RECENT = HERE / "recent.json"
SETTINGS = Path(os.environ.get("DESKTOP98_SETTINGS") or HERE / "settings.json")   # the check uses a copy
PORT = int(os.environ.get("DESKTOP98_PORT", "8098"))  # another port for tests
FULLSCREEN = "--fullscreen" in sys.argv               # a window unless asked (the .bat: fullscreen)
READONLY = "--read-only" in sys.argv               # screenshot checks: no POST may change anything
EDGE = Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")


def read_settings():
    try:
        return json.loads(SETTINGS.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def write_settings(**changes):
    st = read_settings()
    st.update(changes)
    SETTINGS.write_text(json.dumps(st, indent=1), encoding="utf-8")


# Where things are. Games Setup (Control Panel) changes these: the Rust-DOS, launcher and
# library folders in settings.json, the eXo collections in the kit's kit.ini.
_st = read_settings()
RUSTDOS_DIR = Path(_st.get("rustdos", r"E:\rust-dos\rust-dos"))
OWN_LAUNCHERS = Path(_st.get("launchers", r"E:\rust-dos\Launchers"))
LIBRARY = Path(_st.get("library", r"E:\rust-dos\library"))
TRACKER = Path(_st.get("tracker", r"E:\rust-dos\notes\Game test tracker.md"))   # our test notes
NOTES = TRACKER.parent                                                               # issue drafts go here
RUSTDOS_LIST = RUSTDOS_DIR.parent / "rust-dos (games list).bat"
KIT = RUSTDOS_DIR / "exo-kit"

PLATFORMS = {"w9x": "Windows 9x", "w3x": "Windows 3x", "dos": "MS-DOS"}   # LaunchBox platform names
KIT_KEYS = {"w9x": "exo", "dos": "exodos", "w3x": "exowin3x"}            # kit.ini: the collection's eXo folder
COLL_NAMES = {"w9x": "Windows 9x Games", "w3x": "Windows 3.x Games", "dos": "MS-DOS Games"}


def kit_ini():
    out = {}
    try:
        for l in (KIT / "kit.ini").read_text(encoding="utf-8-sig").splitlines():
            m = re.match(r"^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$", l)
            if m and not l.lstrip().startswith("#"):
                out[m.group(1).lower()] = m.group(2)
    except OSError:
        pass
    return out


def coll_name(key, root):
    if key == "w9x" and re.fullmatch(r"\d\d-\d\d", root.name):    # eXoWin9x's 95-97 part
        return f"Windows {root.name} Games"
    return COLL_NAMES[key]


def load_collections():
    """(key, folder name, collection root, platform) of each eXo collection the kit knows."""
    ini, hidden = kit_ini(), set(read_settings().get("hidden", []))
    out = []
    for key in ("w9x", "w3x", "dos"):
        v = ini.get(KIT_KEYS[key])
        if v and key not in hidden:
            root = Path(v).parent
            out.append((key, coll_name(key, root), root, PLATFORMS[key]))
    return out


COLLECTIONS = load_collections()

TOKEN = secrets.token_hex(16)
last_ping = time.time()
restart = threading.Event()   # set when the window must reopen (screen area changed)
window_proc = None


# ---------------------------------------------------------------- game list

def _text(el, tag):
    v = el.findtext(tag)
    return v.strip() if v else ""


def _read_platform(key, root, platform):
    xml = root / "Data" / "Platforms" / f"{platform}.xml"
    games = []
    for _, el in ET.iterparse(xml, events=("end",)):
        if el.tag != "Game":
            continue
        if _text(el, "Hide").lower() == "true":
            el.clear()
            continue
        app = _text(el, "ApplicationPath")
        title = _text(el, "Title")
        if app and title:
            date = _text(el, "ReleaseDate")
            genre = _text(el, "Genre").split(";")[0].strip() or "Other"
            games.append({
                "id": f"{key}:{_text(el, 'ID')}",
                "c": key,
                "t": title,
                "y": date[:4] if date[:4].isdigit() else "",
                "g": genre,
                "d": _text(el, "Developer"),
                "p": _text(el, "Publisher"),
                "app": str(root / app),
                "notes": _text(el, "Notes"),
                "man": str(root / _text(el, "ManualPath")) if _text(el, "ManualPath") else "",
            })
        el.clear()
    return games


def _own_launchers():
    games = []
    for bat in sorted(OWN_LAUNCHERS.glob("*.bat")):
        name = bat.stem.replace(" (Rust-DOS test build)", " (test build)")
        name = name.replace(" (Rust-DOS)", "")
        games.append({
            "id": f"own:{bat.name}", "c": "own", "t": name, "y": "",
            "g": "CD Games", "d": "", "p": "", "app": str(bat), "notes": "",
        })
    return games


OURS = ("own", "pc")    # games we added ourselves: Rust-DOS launchers, and PC games that run on this Windows


def _pc_games():
    return [{"id": f"pc:{x['id']}", "c": "pc", "t": x["t"], "y": x.get("y", ""), "g": "PC Games", "d": "", "p": "",
             "app": x["app"], "args": x.get("args", ""), "notes": ""} for x in read_settings().get("pc", [])]


def _sources():
    out = ["v2 (manuals)", str(OWN_LAUNCHERS)]
    for _, _, root, platform in COLLECTIONS:
        xml = root / "Data" / "Platforms" / f"{platform}.xml"
        out.append(f"{xml}|{xml.stat().st_mtime if xml.exists() else 0}")
    return out


def load_games(rebuild=False):
    src = _sources()
    if not rebuild and CACHE.exists():
        try:
            data = json.loads(CACHE.read_text(encoding="utf-8"))
            if data.get("sources") == src:
                data["games"] = [g for g in data["games"] if g["c"] not in OURS] + _own_launchers() + _pc_games()
                return data["games"]
        except (ValueError, KeyError):
            pass
    games = []
    for key, _, root, platform in COLLECTIONS:
        if (root / "Data" / "Platforms" / f"{platform}.xml").exists():
            games += _read_platform(key, root, platform)
    CACHE.write_text(json.dumps({"sources": src, "games": games}), encoding="utf-8")
    return games + _own_launchers() + _pc_games()


GAMES = []
BY_ID = {}


def installed(g):
    """eXo unpacks a game beside its !win9x / !dos / !win3x folder:
    eXo/eXoDOS/!dos/jinxter/x.bat -> eXo/eXoDOS/jinxter (the kit checks the same)."""
    if g["c"] in OURS:
        return True
    parts = Path(g["app"]).parent.parts
    for i, part in enumerate(parts):
        if part.startswith("!"):
            return os.path.isdir(os.path.join(*parts[:i], *parts[i + 1:]))
    return False  # eXo's own menu entries (eXoDOS, eXoWin9x), not games

# --------------------------------------------------------------- box art

_img_index = {}
_img_lock = {}
_BAD = re.compile(r"[:'/\\?*\"<>|]")
_NUM = re.compile(r"-(\d\d)$")


def _norm(s):
    return _BAD.sub("_", s).strip().lower()


def _index_for(key):
    if key in _img_index:
        return _img_index[key]
    with _img_lock.setdefault(key, threading.Lock()):   # one lock a collection: DOS box art doesn't hold up Windows'
        if key in _img_index:
            return _img_index[key]
        idx = {}
        for k, _, root, platform in COLLECTIONS:
            if k != key:
                continue
            for folder in ("Box - Front", "Box - Front - Reconstructed", "Screenshot - Game Title"):
                base = root / "Images" / platform / folder
                if not base.exists():
                    continue
                for dirpath, _, files in os.walk(base):
                    for f in files:
                        stem, ext = os.path.splitext(f)
                        if ext.lower() not in (".png", ".jpg", ".jpeg", ".gif", ".bmp"):
                            continue
                        m = _NUM.search(stem)
                        num = int(m.group(1)) if m else 0
                        name = stem[: m.start()] if m else stem
                        k2 = name.strip().lower()
                        if k2 not in idx:   # folders are walked in preference order
                            idx[k2] = (num, os.path.join(dirpath, f))
                        elif idx[k2][1].startswith(str(base)) and num < idx[k2][0]:
                            idx[k2] = (num, os.path.join(dirpath, f))
        _img_index[key] = idx
        return idx


def image_for(game):
    if game["c"] in OURS:
        return None
    idx = _index_for(game["c"])
    for k in (_norm(game["t"]), _norm(f"{game['t']} ({game['y']})")):
        if k in idx:
            return idx[k][1]
    return None


# ------------------------------------------------------------------ recent

def read_recent():
    try:
        return json.loads(RECENT.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []


def add_recent(gid):
    r = [x for x in read_recent() if x != gid]
    r.insert(0, gid)
    RECENT.write_text(json.dumps(r[:30]), encoding="utf-8")


# ------------------------------------------- step aside while a game runs
# A game started from here opens behind the fullscreen desktop, because Windows
# doesn't let a background program bring a new window to the front. So the
# desktop minimizes itself, and comes back when the game's Rust-DOS has closed.

import ctypes
from ctypes import wintypes

user32 = ctypes.windll.user32
_watch_lock = threading.Lock()
_watching = False


def desktop_windows():
    found = []
    cb_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def cb(hwnd, _):
        if user32.IsWindowVisible(hwnd):
            buf = ctypes.create_unicode_buffer(256)
            user32.GetWindowTextW(hwnd, buf, 256)
            cls = ctypes.create_unicode_buffer(64)
            user32.GetClassNameW(hwnd, cls, 64)
            if buf.value.startswith(("Windows 98", "Game Desktop 98")) and cls.value.startswith("Chrome_WidgetWin"):
                found.append(hwnd)
        return True
    user32.EnumWindows(cb_type(cb), 0)
    return found


def rustdos_pids():
    try:
        out = subprocess.run(["tasklist", "/FI", "IMAGENAME eq rust-dos.exe", "/FO", "CSV", "/NH"],
                             capture_output=True, text=True, creationflags=0x08000000).stdout
    except OSError:
        return set()
    return {int(l.split('","')[1]) for l in out.splitlines() if l.startswith('"rust-dos.exe"')}


def bring_back(hwnds):
    for h in hwnds:
        user32.ShowWindow(h, 9)                  # SW_RESTORE
        user32.keybd_event(0x12, 0, 0, 0)        # a tap of Alt lets us take the foreground
        user32.keybd_event(0x12, 0, 2, 0)
        user32.SetForegroundWindow(h)


def step_aside():
    """Minimize the desktop; restore it once the game's rust-dos.exe has come and gone."""
    global _watching
    hwnds = desktop_windows()
    if not hwnds:
        return
    before = rustdos_pids()
    for h in hwnds:
        user32.ShowWindow(h, 6)                  # SW_MINIMIZE
    with _watch_lock:
        if _watching:
            return
        _watching = True

    def watch():
        global _watching
        try:
            mine = set()
            deadline = time.time() + 600             # installers can take a while
            while time.time() < deadline and not mine:
                time.sleep(1)
                mine = rustdos_pids() - before
            while mine:
                time.sleep(1.5)
                mine &= rustdos_pids()
            bring_back(desktop_windows() or hwnds)
        finally:
            _watching = False
    threading.Thread(target=watch, daemon=True).start()


# ------------------------------------------------------------------ server

def setup_bat(g):
    """eXo's Install.bat beside the game's launch .bat: it installs the game, or (once
    installed) offers eXo's setup menu, Configure settings or Uninstall the game."""
    if g["c"] in OURS:
        return None
    folder = Path(g["app"]).parent
    try:
        for f in folder.iterdir():
            if f.name.lower() == "install.bat":
                return f
    except OSError:
        pass
    return None


def run_setup(bat):
    """Run eXo's Install.bat in a console of its own, the desktop minimized meanwhile."""
    # .\name in its own folder, in cmd's doubled quotes (they keep spaces and ( ) intact;
    # .\ because cmd may be told not to look in the current folder)
    proc = subprocess.Popen(f'cmd /c "".\\{bat.name}""', cwd=str(bat.parent), creationflags=0x10)  # CREATE_NEW_CONSOLE
    hwnds = desktop_windows()
    for h in hwnds:
        user32.ShowWindow(h, 6)                  # SW_MINIMIZE

    def watch():
        proc.wait()
        bring_back(desktop_windows() or hwnds)   # the page re-reads the games when it gets focus
    threading.Thread(target=watch, daemon=True).start()


# ------------------------------------------------- manuals, extras, files
# Each eXo game has an Extras folder beside its launch .bat (maps, soundtracks,
# books...) and maybe a manual (LaunchBox's ManualPath).

_flags = {}


def game_flags(g):
    """(has manual, has Extras), looked up once per game."""
    f = _flags.get(g["id"])
    if f is None:
        man = g.get("man", "")
        ex = extras_dir(g)
        f = (bool(man) and os.path.isfile(man), bool(ex) and ex.is_dir())
        _flags[g["id"]] = f
    return f


def extras_dir(g):
    return None if g["c"] in OURS else Path(g["app"]).parent / "Extras"


def inside(base, rel):
    """base/rel, or None if rel would leave base."""
    try:
        b = base.resolve()
        t = (b / rel).resolve()
    except (OSError, ValueError):
        return None
    return t if t == b or b in t.parents else None


def list_extras(g, sub):
    base = extras_dir(g)
    d = inside(base, sub) if base else None
    if not d or not d.is_dir():
        return None
    items = []
    for f in d.iterdir():
        try:
            items.append({"n": f.name, "d": f.is_dir(), "s": 0 if f.is_dir() else f.stat().st_size})
        except OSError:
            pass
    items.sort(key=lambda i: (not i["d"], i["n"].lower()))
    return items


SEE_MASK_NOCLOSEPROCESS = 0x40


class SHELLEXECUTEINFOW(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.DWORD), ("fMask", ctypes.c_ulong), ("hwnd", wintypes.HWND),
                ("lpVerb", wintypes.LPCWSTR), ("lpFile", wintypes.LPCWSTR), ("lpParameters", wintypes.LPCWSTR),
                ("lpDirectory", wintypes.LPCWSTR), ("nShow", ctypes.c_int), ("hInstApp", wintypes.HINSTANCE),
                ("lpIDList", ctypes.c_void_p), ("lpClass", wintypes.LPCWSTR), ("hkeyClass", wintypes.HKEY),
                ("dwHotKey", wintypes.DWORD), ("hIconOrMonitor", wintypes.HANDLE), ("hProcess", wintypes.HANDLE)]


def open_with_windows(path, program=None):
    """Open a file as Explorer would (a .bat in a console of its own), with the desktop
    minimized meanwhile; it comes back when that program closes, if Windows says which."""
    path = Path(path)
    if path.suffix.lower() in (".bat", ".cmd"):
        run_setup(path)
        return
    sei = SHELLEXECUTEINFOW(cbSize=ctypes.sizeof(SHELLEXECUTEINFOW), fMask=SEE_MASK_NOCLOSEPROCESS,
                            lpVerb="open", lpFile=program or str(path), lpParameters=f'"{path}"' if program else None,
                            lpDirectory=str(path.parent), nShow=1)
    if not ctypes.windll.shell32.ShellExecuteExW(ctypes.byref(sei)):
        raise OSError(f"Windows has no program to open '{path.name}'.")
    hwnds = desktop_windows()
    for h in hwnds:
        user32.ShowWindow(h, 6)
    if sei.hProcess:
        def watch():
            ctypes.windll.kernel32.WaitForSingleObject(sei.hProcess, 0xFFFFFFFF)
            ctypes.windll.kernel32.CloseHandle(sei.hProcess)
            bring_back(desktop_windows() or hwnds)
        threading.Thread(target=watch, daemon=True).start()


# ------------------------------------------- where a game plays (the kit)
# Mirrors exo-kit\kit.ps1: a game goes to Rust-DOS when the kit's hook is in place
# and its games list wants it; otherwise eXo starts it in DOSBox(-X).

MARKER = "eXo + Rust-DOS kit"
LIST_FILE = {"w9x": "games.txt", "dos": "dos-games.txt", "w3x": "win3x-games.txt"}
APPLY_CMD = {"w9x": "apply", "dos": "dosapply", "w3x": "w3apply"}
BOOTS_W98 = re.compile(r"(?im)^\s*imgmount\s+c\s+\S*x98\\W98-C\.vhd\s*$")
apply_state = {"busy": False, "error": ""}


def read_list(c):
    lst = {"all": False, "skip": set(), "named": {}}
    try:
        lines = (KIT / LIST_FILE[c]).read_text(encoding="utf-8-sig").splitlines()
    except OSError:
        return lst
    for l in lines:
        l = l.strip()
        if not l or l.startswith("#"):
            continue
        if l == "*":
            lst["all"] = True
        elif l.startswith("-"):
            lst["skip"].add(l[1:].strip())
        else:
            name, _, extra = l.partition("|")
            lst["named"][name.strip()] = "\n".join(x.strip() for x in extra.split(";") if x.strip())
    return lst


def kit_windows():
    try:
        for l in (KIT / "kit.ini").read_text(encoding="utf-8-sig").splitlines():
            m = re.match(r"^\s*windows\s*=\s*(.+?)\s*$", l)
            if m:
                return m.group(1)
    except OSError:
        pass
    return "win98"


def _hooked(f):
    try:
        return MARKER in f.read_text(encoding="latin-1")
    except OSError:
        return False


def kit_names(g):
    """The names the kit's list knows the game by (the first is what we write)."""
    folder = Path(g["app"]).parent
    if g["c"] == "w9x":
        return [folder.name]
    return [folder.name, Path(g["app"]).stem]     # eXoDOS / eXoWin3x: folder or eXo's name


def kit_state(g):
    c = g["c"]
    folder = Path(g["app"]).parent
    lst = read_list(c)
    names = kit_names(g)
    skipped = any(n in lst["skip"] for n in names)
    entry = next((n for n in names if n in lst["named"]), None)
    wanted = not skipped and (lst["all"] or entry is not None)
    extra = lst["named"].get(entry, "") if entry else ""
    win, settings = "default", []
    for s in extra.split("\n"):
        if s in ("builtin", "win98"):
            win = s
        elif s:
            settings.append(s)
    if c == "w9x":
        hooked = _hooked(folder / "exception.bat")
        try:
            can = bool(BOOTS_W98.search((folder / "Play.conf").read_text(encoding="latin-1")))
        except OSError:
            can = False
    elif c == "dos":
        hooked, can = _hooked(folder / "exception.bat"), True
    else:
        hooked, can = _hooked(Path(g["app"])), True
    return {"wanted": wanted, "hooked": hooked, "can": can, "windows": win,
            "default": kit_windows(), "settings": "; ".join(settings)}


def runs_in(g):
    """rb = Rust-DOS's built-in Windows, r98 = Rust-DOS booting Windows 98,
    rd = Rust-DOS, exo = eXo's DOSBox(-X), '' = not installed."""
    if g["c"] == "own":
        return "rd"
    if g["c"] == "pc":
        return "pc"
    if not installed(g):
        return ""
    k = kit_state(g)
    if not (k["wanted"] and k["hooked"] and k["can"]):
        return "exo"
    if g["c"] != "w9x":
        return "rd"
    win = k["default"] if k["windows"] == "default" else k["windows"]
    return "rb" if win == "builtin" else "r98"


def edit_list(g, rust, windows=None, settings=None):
    """Change the game's line(s) in its kit list, the way a person would."""
    c = g["c"]
    f = KIT / LIST_FILE[c]
    data = f.read_bytes()
    bom = data.startswith(b"\xef\xbb\xbf")
    raw = data.decode("utf-8-sig")
    nl = "\r\n" if "\r\n" in raw else "\n"
    names = kit_names(g)
    key = names[0] if c == "w9x" else names[1]
    lst = read_list(c)
    out, entry_at = [], None
    for l in raw.splitlines():
        s = l.strip()
        if s.startswith("-") and s[1:].strip() in names:
            if not rust:
                out.append(l)
            continue
        if s and not s.startswith("#") and s.partition("|")[0].strip() in names and s != "*":
            entry_at = len(out)
        out.append(l)
    if not rust and not any(l.strip().startswith("-") and l.strip()[1:].strip() in names for l in out):
        out.append(f"-{names[0]}")
    extra = None
    if c == "w9x" and windows is not None:
        parts = ([windows] if windows in ("builtin", "win98") else []) + \
                [x.strip() for x in (settings or "").split(";") if x.strip()]
        extra = "; ".join(parts)
    if extra is not None:
        line = f"{key} | {extra}" if extra else key
        if entry_at is not None:
            if extra or not lst["all"]:
                out[entry_at] = line
            else:
                out.pop(entry_at)
        elif extra or (rust and not lst["all"]):
            out.append(line)
    elif rust and not lst["all"] and entry_at is None:
        out.append(key)
    f.write_bytes((b"\xef\xbb\xbf" if bom else b"") + (nl.join(out) + nl).encode("utf-8"))


def run_apply(c):
    """The kit's apply for that collection (what "2 Apply games list.bat" runs), hidden."""
    def work():
        try:
            r = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                                str(KIT / "kit.ps1"), APPLY_CMD[c]], capture_output=True, text=True,
                               creationflags=0x08000000, timeout=900)
            apply_state["error"] = "" if r.returncode == 0 else (r.stderr or r.stdout).strip()[-600:]
        except (OSError, subprocess.SubprocessError) as e:
            apply_state["error"] = str(e)
        finally:
            apply_state["busy"] = False
    apply_state["busy"] = True
    threading.Thread(target=work, daemon=True).start()


# ------------------------------------------------------------- notices

def notices():
    rd = RUSTDOS_DIR
    latest = installed_v = ""
    try:
        latest = (rd / "latest-version").read_text().strip()
    except OSError:
        pass
    try:
        with open(rd / "rust-dos.log", encoding="utf-8", errors="replace") as fh:
            m = re.match(r"rust-dos (\S+) started", fh.readline())
            installed_v = m.group(1) if m else ""
    except OSError:
        pass
    try:
        log = (KIT / "play-log.txt").read_text(encoding="utf-8-sig").splitlines()[-30:]
    except OSError:
        log = []
    return {"latest": latest, "installed": installed_v, "log": log}


# ------------------------------------------------------- Games Setup

def reload_games():
    global COLLECTIONS, GAMES, BY_ID
    COLLECTIONS = load_collections()
    _img_index.clear()
    GAMES = load_games()
    BY_ID = {g["id"]: g for g in GAMES}
    for key in dict.fromkeys(c[0] for c in COLLECTIONS):
        threading.Thread(target=_index_for, args=(key,), daemon=True).start()


def _count_games(xml):
    """How many games a LaunchBox platform file lists, without parsing it all."""
    n = 0
    with open(xml, "rb") as fh:
        while chunk := fh.read(1 << 20):
            n += chunk.count(b"<ApplicationPath>")
    return n


def setup_info():
    ini, hidden = kit_ini(), set(read_settings().get("hidden", []))
    colls = []
    for key in ("w9x", "w3x", "dos"):
        v = ini.get(KIT_KEYS[key], "")
        root = Path(v).parent if v else None
        xml = root / "Data" / "Platforms" / f"{PLATFORMS[key]}.xml" if root else None
        games = [g for g in GAMES if g["c"] == key]
        colls.append({"key": key, "name": coll_name(key, root) if root else COLL_NAMES[key],
                      "root": str(root) if root else "", "found": bool(xml and xml.is_file()),
                      "hidden": key in hidden, "games": len(games),
                      "installed": sum(1 for g in games if installed(g))})
    own = []
    for g in GAMES:
        if g["c"] == "pc":
            own.append({"id": g["id"], "file": "", "name": g["t"], "pc": True, "app": g["app"], "needsProgram": False})
        elif g["c"] == "own":
            conf = own_profile(g)
            own.append({"file": Path(g["app"]).name, "name": g["t"], "profile": conf.stem if conf else "",
                        "needsProgram": bool(conf and NEEDS_PROGRAM in conf.read_text(encoding="utf-8", errors="replace"))})
    return {"collections": colls, "own": own, "rustdos": str(RUSTDOS_DIR), "launchers": str(OWN_LAUNCHERS),
            "library": str(LIBRARY), "rustdosOk": (RUSTDOS_DIR / "rust-dos.exe").is_file(),
            "kitOk": (KIT / "kit.ps1").is_file()}


def problems():
    """What keeps the desktop from working, for the balloon at start."""
    out = []
    if not (RUSTDOS_DIR / "rust-dos.exe").is_file():
        out.append(f"Rust-DOS isn't in {RUSTDOS_DIR}.")
    for key, name, root, platform in COLLECTIONS:
        if not (root / "Data" / "Platforms" / f"{platform}.xml").is_file():
            out.append(f"{name}: no collection in {root}.")
    if not COLLECTIONS and not any(g["c"] in OURS for g in GAMES):
        out.append("No games yet.")
    return out


def _volume_label(drive):
    buf = ctypes.create_unicode_buffer(261)
    ok = ctypes.windll.kernel32.GetVolumeInformationW(drive, buf, 261, None, None, None, None, 0)
    return buf.value if ok else ""


def browse(path, exts=()):
    """Folders (and files with these extensions) in path; the drives when path is empty."""
    if not path:
        drives = []
        mask = ctypes.windll.kernel32.GetLogicalDrives()
        for i in range(26):
            if mask & (1 << i):
                d = f"{chr(65 + i)}:\\"
                kind = ctypes.windll.kernel32.GetDriveTypeW(d)     # 5 = CD-ROM, 2 = removable
                drives.append({"name": f"{_volume_label(d) or ('CD-ROM' if kind == 5 else 'Local Disk')} ({d[:2]})",
                               "path": d, "kind": "cd" if kind == 5 else "hdd"})
        return {"path": "", "dirs": drives, "files": []}
    p = Path(path)
    if not p.is_dir():
        raise FileNotFoundError(f"'{path}' isn't a folder.")
    dirs, files = [], []
    try:
        entries = sorted(os.scandir(p), key=lambda e: e.name.lower())
    except PermissionError:
        entries = []
    for e in entries:
        try:
            attrs = e.stat(follow_symlinks=False).st_file_attributes
        except OSError:
            continue
        if attrs & 0x6:                    # hidden or system, as Explorer leaves them out
            continue
        if e.is_dir():
            dirs.append({"name": e.name, "path": e.path})
        elif exts and os.path.splitext(e.name)[1].lower() in exts:
            files.append({"name": e.name, "path": e.path})
    return {"path": str(p), "parent": str(p.parent) if p.parent != p else "", "dirs": dirs, "files": files}


def detect_collection(path):
    """The eXo collections in a folder: the folder itself, its parent (given the eXo folder) or one below."""
    p = Path(path)
    cands = [p, p.parent]
    try:
        cands += [Path(e.path) for e in os.scandir(p) if e.is_dir()]
    except OSError:
        pass
    found, seen = [], set()
    for c in cands:
        for key, platform in PLATFORMS.items():
            xml = c / "Data" / "Platforms" / f"{platform}.xml"
            if (key, str(c)) not in seen and xml.is_file() and (c / "eXo").is_dir():
                seen.add((key, str(c)))
                found.append({"key": key, "root": str(c), "name": coll_name(key, c), "games": _count_games(xml)})
    return found


def _edit_kit_ini(name, value):
    """Set name=value in kit.ini, keeping its comments, BOM and line ends."""
    f = KIT / "kit.ini"
    raw = f.read_bytes() if f.exists() else b""
    bom = raw.startswith(b"\xef\xbb\xbf")
    text = raw.decode("utf-8-sig")
    nl = "\r\n" if "\r\n" in text or not text else "\n"
    lines = text.splitlines()
    for i, l in enumerate(lines):
        if re.match(rf"^\s*{name}\s*=", l, re.I):
            lines[i] = f"{name}={value}"
            break
    else:
        lines.append(f"{name}={value}")
    f.write_bytes((b"\xef\xbb\xbf" if bom else b"") + (nl.join(lines) + nl).encode("utf-8"))


def set_collection(key, root):
    found = [c for c in detect_collection(root) if c["key"] == key and Path(c["root"]) == Path(root)]
    if not found:
        raise ValueError(f"No {COLL_NAMES[key][:-6]} collection in '{root}'.")
    _edit_kit_ini(KIT_KEYS[key], str(Path(root) / "eXo"))
    write_settings(hidden=[k for k in read_settings().get("hidden", []) if k != key])
    reload_games()
    if not apply_state["busy"]:
        run_apply(key)                # the kit's hooks in the collection's games (file edits only)


def hide_collection(key, hide):
    hidden = set(read_settings().get("hidden", []))
    hidden.add(key) if hide else hidden.discard(key)
    write_settings(hidden=sorted(hidden))
    reload_games()


def set_folder(kind, path):
    global RUSTDOS_DIR, OWN_LAUNCHERS, LIBRARY, RUSTDOS_LIST, KIT
    p = Path(path)
    if kind == "rustdos" and not (p / "rust-dos.exe").is_file():
        raise ValueError(f"There's no rust-dos.exe in '{p}'.")
    if not p.is_dir():
        raise ValueError(f"'{p}' isn't a folder.")
    write_settings(**{kind: str(p)})
    if kind == "rustdos":
        RUSTDOS_DIR, RUSTDOS_LIST, KIT = p, p.parent / "rust-dos (games list).bat", p / "exo-kit"
    elif kind == "launchers":
        OWN_LAUNCHERS = p
    else:
        LIBRARY = p
    reload_games()


# ---- Add Game: a game's folder (CD images, or the game installed) into a Rust-DOS profile

DISC_EXTS = {".cue", ".iso", ".chd", ".ccd", ".mds", ".nrg", ".toc", ".gdi"}
SKIP_PROGRAMS = re.compile(r"(?i)^(unins|uninst|setup|install|dxsetup|directx|vcredist|dotnet|readme|register|autorun)")


def _program_kind(f):
    """win for a Windows program (PE or NE), dos for the rest."""
    try:
        with open(f, "rb") as fh:
            head = fh.read(64)
            if head[:2] != b"MZ" or len(head) < 64:
                return "dos"
            off = int.from_bytes(head[60:64], "little")
            fh.seek(off)
            sig = fh.read(4)
            return "win" if sig[:4] == b"PE\0\0" or sig[:2] == b"NE" else "dos"
    except OSError:
        return "dos"


def scan_game(path):
    d = Path(path)
    if not d.is_dir():
        raise FileNotFoundError(f"'{path}' isn't a folder.")
    m = re.match(r"^(.*?)\s*\((\d{4})\)\s*$", d.name)
    name, year = (m.group(1), m.group(2)) if m else (d.name, "")
    discs = sorted(e.name for e in os.scandir(d) if e.is_file() and os.path.splitext(e.name)[1].lower() in DISC_EXTS)
    programs = []
    for dirpath, dirnames, files in os.walk(d):
        depth = len(Path(dirpath).relative_to(d).parts)
        if depth >= 3:
            dirnames[:] = []
        for f in files:
            if os.path.splitext(f)[1].lower() in (".exe", ".com", ".bat") and not SKIP_PROGRAMS.match(f):
                full = Path(dirpath) / f
                programs.append({"rel": str(full.relative_to(d)), "kind": _program_kind(full) if f.lower().endswith(".exe") else "dos",
                                 "size": full.stat().st_size})
        if len(programs) > 300:
            break
    programs.sort(key=lambda x: (len(Path(x["rel"]).parts), -x["size"]))   # big programs near the top first
    return {"dir": str(d), "name": name, "year": year, "discs": discs, "programs": programs[:300],
            "mode": "disc" if discs else "installed"}


def _safe_name(name):
    return re.sub(r'[<>:"/\\|?*]', "-", name).strip(" .")


def _make_config(args):
    r = subprocess.run([str(RUSTDOS_DIR / "rust-dos.exe"), "make-config", *args], capture_output=True, text=True,
                       errors="replace", cwd=str(RUSTDOS_DIR), timeout=180, creationflags=0x08000000)
    return r.returncode, (r.stdout + r.stderr).strip()


def add_game(data):
    d = Path(data["dir"])
    name = data.get("name", "").strip()
    year = data.get("year", "").strip()
    if not name or not d.is_dir():
        raise ValueError("Give the game a name and a folder.")
    if data.get("mode") == "native":
        return add_pc_game(d, name, year, data.get("program", ""), data.get("args", ""))
    bat = OWN_LAUNCHERS / f"{_safe_name(name)} (Rust-DOS).bat"
    if bat.exists():
        raise ValueError(f"There's a game named '{name}' already ({bat.name}).")
    args = ["rust-dos", str(d), "--config-dir", str(RUSTDOS_DIR), "--name", name]
    if year:
        args += ["--year", year]
    if not data.get("almanac", True):
        args.append("--offline")
    prog_kind = ""
    if data.get("mode") == "installed":
        rel = data.get("program", "")
        prog = (d / rel).resolve()
        if not rel or not prog.is_file() or d.resolve() not in prog.parents:
            raise ValueError("Pick the game's program.")
        prog_kind = _program_kind(prog)
        args += ["--installed", str(d), "--program", str(prog), "--game-program", "C:\\" + rel.replace("/", "\\")]
    else:
        args += ["--installed", str(LIBRARY / _safe_name(name) / "C")]   # the install goes to the library
    code, out = _make_config(args + ["--dry-run"])
    m = re.search(r"^=== (.+\.conf)\s*$", out, re.M)
    if code or not m:
        raise ValueError("Rust-DOS couldn't make a profile:\n" + out[-1500:])
    conf = Path(m.group(1))
    if conf.exists():
        raise ValueError(f"Rust-DOS has a profile named {conf.stem} already. Give the game another name.")
    code, out = _make_config(args)
    if code or not conf.exists():
        raise ValueError("Rust-DOS couldn't make a profile:\n" + out[-1500:])
    text = conf.read_text(encoding="utf-8")
    if prog_kind == "win" and not re.search(r"(?m)^\s*windows\s*=", text):
        # The almanac had nothing: start from what make-config gives Windows games
        text = re.sub(r"(?m)^\[game\]\s*$", "[game]\nwindows=builtin", text, count=1)
        if not re.search(r"(?m)^\[emulator\]", text):
            text += "\n[emulator]\nmachine=svga_voodoo3\ncpu=pentium_ii\nmemsize=128\nwin32_version=98se\n"
        conf.write_text(text, encoding="utf-8")
    OWN_LAUNCHERS.mkdir(parents=True, exist_ok=True)
    try:
        rel_rd = "%~dp0" + os.path.relpath(RUSTDOS_DIR, OWN_LAUNCHERS)
    except ValueError:                 # on another drive
        rel_rd = str(RUSTDOS_DIR)
    how = "installs it from the CD images the first time" if data.get("mode") != "installed" else f"runs {data.get('program')}"
    bat.write_text(f"@echo off\r\nrem Starts {name}{f' ({year})' if year else ''} in Rust-DOS (profile games\\{conf.stem}.conf, "
                   f"added with Games Setup on {time.strftime('%Y-%m-%d')}).\r\nrem The game is in {d}; Rust-DOS {how}.\r\n"
                   f'start "" /D "{rel_rd}" "{rel_rd}\\rust-dos.exe" --game {conf.stem}\r\n', encoding="utf-8")
    reload_games()
    return {"profile": conf.stem, "bat": bat.name, "id": f"own:{bat.name}", "output": out[-1500:]}


NEEDS_PROGRAM = "The game's program isn't known yet"


def own_profile(g):
    """The Rust-DOS profile a launcher starts (--game NAME), if it's there."""
    try:
        m = re.search(r"--game\s+(\S+)", Path(g["app"]).read_text(encoding="utf-8", errors="replace"))
    except OSError:
        return None
    conf = RUSTDOS_DIR / "games" / f"{m.group(1)}.conf" if m else None
    return conf if conf and conf.is_file() else None


def _c_drive(text):
    m = re.search(r'(?m)^\s*C\s*=\s*"?([^"\r\n]+?)"?\s*$', text)
    return Path(m.group(1)) if m else None


def installed_programs(file):
    """After the install from CD images: the programs in the game's C: drive."""
    g = BY_ID.get(f"own:{Path(file).name}")
    conf = own_profile(g) if g else None
    c = _c_drive(conf.read_text(encoding="utf-8")) if conf else None
    if not c or not c.is_dir():
        raise FileNotFoundError("The game isn't installed yet: play it once to install it, then set its program.")
    return scan_game(str(c))["programs"]


def set_program(file, rel):
    """Put the installed game's program in its profile: a [launch] section that keeps the installer."""
    g = BY_ID.get(f"own:{Path(file).name}")
    conf = own_profile(g) if g else None
    if not conf:
        raise FileNotFoundError("That game has no Rust-DOS profile.")
    text = conf.read_text(encoding="utf-8")
    c = _c_drive(text)
    prog = (c / rel).resolve() if c else None
    if not prog or not prog.is_file() or c.resolve() not in prog.parents:
        raise ValueError("Pick one of the game's programs.")
    i = text.find("# " + NEEDS_PROGRAM)
    if i < 0:
        raise ValueError("The profile has its program already.")
    tail = text[i:]
    m = re.search(r"(?ms)^\[autoexec\]\s*\n(.*?)(?=^\[|\Z)", tail)
    lines = [l.strip() for l in (m.group(1) if m else "").splitlines() if l.strip()]
    drive = next((l for l in lines if re.fullmatch(r"[A-Za-z]:", l)), "D:")
    folder = next((l[3:].strip() for l in lines if l.upper().startswith("CD ")), "\\")
    setup = lines[-1] if lines else "SETUP.EXE"
    installer = f"{drive}{folder.rstrip(chr(92))}\\{setup}"
    rest = tail[m.end():] if m else ""
    new = text[:i] + "[launch]\ngame=C:\\" + rel.replace("/", "\\") + f"\ninstaller={installer}\n" + (("\n" + rest.lstrip()) if rest.strip() else "")
    conf.write_text(new, encoding="utf-8")
    reload_games()


# ------------------------------------------------- test results and issue drafts

_tracker = {"mtime": None, "rows": {}}


def _tkey(title, year):
    t = re.sub(r"\s*\(\d{4}\)$", "", title.lower().strip()).replace("&", " and ")   # eXo has "Broken Sword: ... (1997)"
    t = re.sub(r"^(.*), (the|a|an)$", r"\2 \1", t)          # "Curse of Monkey Island, The"
    t = re.sub(r"['\u2019]", "", t)
    return re.sub(r"[^a-z0-9]+", " ", t).strip() + "|" + (year or "")


def tracker_rows():
    """The game test tracker's table, by game, read again when the file changes."""
    try:
        mtime = TRACKER.stat().st_mtime
    except OSError:
        return {}
    if _tracker["mtime"] == mtime:
        return _tracker["rows"]
    rows = {}
    for line in TRACKER.read_text(encoding="utf-8", errors="replace").splitlines():
        if not line.startswith("| ") or line.startswith("| Game ") or line.startswith("|---"):
            continue
        cells = [c.strip() for c in line.strip()[1:-1].split("|")]
        if len(cells) < 7:
            continue
        game, version, status, tested, notes, issue, almanac = cells[:7]
        m = re.match(r"^(.*?)\s*\((\d{4})\)(.*)$", game)
        if not m:
            continue
        title, year, tags = m.group(1), m.group(2), m.group(3).lower()
        low = status.lower()
        # the status's first word decides; a mixed one ("DOS: works ...; Windows: crashes") goes by its worst part
        if low.startswith("works with fix"):
            code = "fix"
        elif re.match(r"(reported|works)\b", low):
            code = "ok"
        elif re.match(r"(issue|broken)\b", low):
            code = "bad"
        elif low.startswith("testing"):
            code = "test"
        else:
            code = "bad" if re.search(r"\b(issue|broken|crash)", low) else "ok" if "works" in low else ""
        colls = {k for k, word in (("dos", "exodos"), ("w9x", "exowin9x"), ("w3x", "exowin3x")) if word in tags}
        alm = re.search(r"#(\d+) green", almanac)
        rows[_tkey(title, year)] = {
            "s": code, "status": status.replace("**", ""), "version": version, "tested": tested, "notes": notes,
            "issues": sorted(set(re.findall(r"#(\d{3,5})", issue + " " + status)), key=int),
            "almanac": alm.group(1) if alm else "", "colls": sorted(colls)}
    _tracker.update(mtime=mtime, rows=rows)
    return rows


def tracker_for(g):
    rows = tracker_rows()
    row = rows.get(_tkey(g["t"], g.get("y", "")))
    if not row and ":" in g["t"]:            # "Independence War: The Starship Simulator" as "Independence War"
        row = rows.get(_tkey(g["t"].split(":")[0], g.get("y", "")))
    if row and row["colls"] and g["c"] not in row["colls"]:
        return None
    return row


def game_profile(g):
    """The Rust-DOS profile a game starts with: the kit's for eXo games, the launcher's for our own."""
    if g["c"] == "own":
        return own_profile(g)
    folder = Path(g["app"]).parent.name
    games = RUSTDOS_DIR / "games"
    if g["c"] in ("dos", "w3x"):
        try:
            for l in (KIT / ("dos-profiles.txt" if g["c"] == "dos" else "w3-profiles.txt")).read_text(encoding="utf-8-sig").splitlines():
                k, _, v = l.partition("=")
                if k.strip().lower() == folder.lower() and (games / f"{v.strip()}.conf").is_file():
                    return games / f"{v.strip()}.conf"
        except OSError:
            pass
        return None
    slug = "exo-" + re.sub(r"[^a-z0-9]+", "-", folder.lower()).strip("-")
    for name in ((f"{slug}-win", slug) if runs_in(g) != "r98" else (slug, f"{slug}-win")):
        if (games / f"{name}.conf").is_file():
            return games / f"{name}.conf"
    return None


_sysinfo = {}


def system_info():
    if not _sysinfo:
        try:
            out = subprocess.run([str(RUSTDOS_DIR / "rust-dos.exe"), "--version"], capture_output=True, text=True,
                                 timeout=15, creationflags=0x08000000).stdout.strip()
        except (OSError, subprocess.TimeoutExpired):
            out = ""
        _sysinfo["version"] = re.sub(r"^rust-dos\s+", "", out) or "?"
        try:
            ps = ("$o=(Get-CimInstance Win32_OperatingSystem).Caption -replace '^Microsoft ','';"
                  "$g=(Get-CimInstance Win32_VideoController | Where-Object { $_.Name -notmatch 'Idd|Virtual|Basic|Remote|Parsec|Meta' } | Select-Object -First 1).Name; \"$o, $g\"")
            _sysinfo["system"] = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True,
                                                timeout=30, creationflags=0x08000000).stdout.strip() or "?"
        except (OSError, subprocess.TimeoutExpired):
            _sysinfo["system"] = "?"
    return _sysinfo


SOURCE = {"w9x": "eXoWin9x", "w3x": "eXoWin3x", "dos": "eXoDOS"}
RUNS_WORDS = {"rb": "Rust-DOS's built-in Windows", "r98": "Rust-DOS, booting eXo's Windows 98 image", "rd": "Rust-DOS",
              "exo": "eXo's DOSBox (not Rust-DOS)"}


def report_draft(g, what):
    """A GitHub issue draft in the rust-dos issue form, saved in the notes folder. Nothing is posted."""
    info = system_info()
    runs = runs_in(g) if g["c"] != "own" else "rd"
    conf = game_profile(g)
    title = f"{g['t']} ({g['y']})" if g.get("y") else g["t"]
    first = (what.strip().splitlines() or [""])[0].strip().rstrip(".")
    folder = Path(g["app"]).parent.name
    windows = g["c"] in ("w9x", "w3x") or bool(conf and re.search(r"(?m)^\s*windows\s*=\s*builtin", conf.read_text(encoding="utf-8", errors="replace")))
    if g["c"] == "own":
        where = f"{title}, set up by us from its own files (launcher {Path(g['app']).name})."
    else:
        where = f"{title}, as installed in {SOURCE[g['c']]}" + (f" ({folder})." if folder.lower() != title.lower() else ".")
    log = [l for l in notices()["log"] if folder.lower() in l.lower() or g["t"].lower() in l.lower()][-5:]
    parts = [f"Title: {title}: {first or '(what goes wrong, in a few words)'}", "",
             "### Game or program", "", where, "",
             "### DOS or Windows", "", "Windows" if windows else "DOS", ""]
    if windows:
        parts += ["### For a Windows game, how did it run?", "",
                  "In a Windows 98 image (eXo's)" if runs == "r98" else "In the built-in Windows (98 SE)", ""]
    parts += ["### rust-dos version", "", info["version"], "", "### Your system", "", info["system"], "",
              "### Configuration", ""]
    if conf:
        parts += [f"The game profile ({conf.name}):", "", "```ini", conf.read_text(encoding="utf-8", errors="replace").strip(), "```", ""]
    else:
        parts += ["(The game profile wasn't found: paste it here.)", ""]
    parts += ["### What happens, and what you expected", "", what.strip() or "(What goes wrong, and what you expected to see.)", ""]
    if log:
        parts += ["The desktop's play log for it:", "", "```", *log, "```", ""]
    plays = RUNS_WORDS.get(runs) or (RUNS_WORDS["rb"] if windows else "Rust-DOS")
    parts += ["### How to reproduce it", "", f"1. Start {title} (it plays in {plays}).",
              "2. (Where it goes wrong, and how to get there.)", ""]
    NOTES.mkdir(parents=True, exist_ok=True)
    base = f"Rust-DOS issue draft - {_safe_name(g['t'])}"
    f = NOTES / f"{base}.md"
    n = 2
    while f.exists():
        f = NOTES / f"{base} ({n}).md"
        n += 1
    f.write_text("\n".join(parts), encoding="utf-8")
    return {"name": f.name, "path": str(f), "text": "\n".join(parts)}


def open_draft(name):
    f = NOTES / Path(name).name
    if f.suffix.lower() != ".md" or not f.is_file():
        raise FileNotFoundError(f"There's no draft named '{name}'.")
    open_with_windows(f, program="notepad.exe")


_exe_icons = {}


def exe_icon(path, size):
    """The program's first icon at this size (the most colours), as an .ico; None if it has none."""
    key = (str(path), size)
    if key not in _exe_icons:
        sys.path.insert(0, str(HERE / "tools"))
        import struct
        from extract_win98 import resources
        ico = None
        try:
            res = resources(Path(path))
            icons, groups = res.get(3, {}), res.get(14, {})
            for grp in groups.values():
                count = struct.unpack_from("<HHH", grp, 0)[2]
                imgs = []
                for i in range(count):
                    w, h, colors, _, planes, bpp, _size, iid = struct.unpack_from("<BBBBHHIH", grp, 6 + i * 14)
                    if iid in icons:
                        imgs.append((w or 256, h or 256, colors, planes, bpp, icons[iid]))
                if not imgs:
                    continue
                # this size if it's there, else the smallest bigger one, else the biggest
                fit = [im for im in imgs if im[0] == size] or sorted([im for im in imgs if im[0] > size], key=lambda im: im[0])[:1] \
                    or sorted(imgs, key=lambda im: -im[0])[:1]
                w, h, colors, planes, bpp, blob = max(fit, key=lambda im: im[4])
                ico = struct.pack("<HHH", 0, 1, 1) + struct.pack("<BBBBHHII", w % 256, h % 256, colors, 0, planes, bpp, len(blob), 22) + blob
                break
        except (OSError, ValueError, struct.error, IndexError):
            ico = None
        _exe_icons[key] = ico
    return _exe_icons[key]


class SHFILEOPSTRUCTW(ctypes.Structure):
    _fields_ = [("hwnd", wintypes.HWND), ("wFunc", wintypes.UINT), ("pFrom", wintypes.LPCWSTR),
                ("pTo", wintypes.LPCWSTR), ("fFlags", ctypes.c_ushort), ("fAnyOperationsAborted", wintypes.BOOL),
                ("hNameMappings", ctypes.c_void_p), ("lpszProgressTitle", wintypes.LPCWSTR)]


def recycle(path):
    """Into the Recycle Bin, so it can be put back."""
    op = SHFILEOPSTRUCTW(wFunc=3, pFrom=str(path) + "\0\0", fFlags=0x40 | 0x10 | 0x4 | 0x400)  # ALLOWUNDO|NOCONFIRMATION|SILENT|NOERRORUI
    if ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op)) or op.fAnyOperationsAborted:
        raise OSError(f"Couldn't move '{path.name}' to the Recycle Bin.")


def add_pc_game(d, name, year, rel, args=""):
    """A Windows game that runs on this PC: only remembered in settings.json, nothing is written to the game."""
    prog = (d / rel).resolve()
    if not rel or not prog.is_file() or d.resolve() not in prog.parents:
        raise ValueError("Pick the game's program.")
    if prog.suffix.lower() not in (".exe", ".bat", ".cmd", ".lnk", ".url"):
        raise ValueError("Pick a program (.exe) for the game.")
    pcs = read_settings().get("pc", [])
    if any(x["t"].lower() == name.lower() for x in pcs):
        raise ValueError(f"There's a PC game named '{name}' already.")
    gid = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "game"
    while any(x["id"] == gid for x in pcs):
        gid += "-2"
    pcs.append({"id": gid, "t": name, "y": year, "app": str(prog), "args": args})
    write_settings(pc=pcs)
    reload_games()
    return {"id": f"pc:{gid}", "pc": True}


def remove_game(file, gid=""):
    if gid.startswith("pc:"):
        pcs = read_settings().get("pc", [])
        left = [x for x in pcs if f"pc:{x['id']}" != gid]
        if len(left) == len(pcs):
            raise FileNotFoundError("There's no such PC game.")
        write_settings(pc=left)
        reload_games()
        return
    bat = OWN_LAUNCHERS / Path(file).name
    if bat.suffix.lower() != ".bat" or not bat.is_file():
        raise FileNotFoundError(f"There's no '{file}' in {OWN_LAUNCHERS}.")
    recycle(bat)
    reload_games()


MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg", ".gif": "image/gif", ".bmp": "image/bmp",
        ".svg": "image/svg+xml", ".ico": "image/x-icon", ".wav": "audio/wav", ".ttf": "font/ttf",
        ".pdf": "application/pdf", ".txt": "text/plain; charset=windows-1252", ".htm": "text/html",
        ".html": "text/html", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".opus": "audio/ogg",
        ".flac": "audio/flac", ".m4a": "audio/mp4", ".mp4": "video/mp4", ".m4v": "video/mp4",
        ".webm": "video/webm", ".ogv": "video/ogg"}
# Pages from Extras get no scripts and no access to this desktop's own pages
SANDBOX = {".htm", ".html", ".svg", ".xml", ".xhtml"}


LOOK_ONLY = {"/api/browse", "/api/detect", "/api/scan", "/api/programs"}   # POSTs that change nothing


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype="application/json", cache=False):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
        elif isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "max-age=86400" if cache else "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, path):
        """A file, in pieces if the player asks for a range (seeking in videos)."""
        size = path.stat().st_size
        start, end = 0, size - 1
        m = re.match(r"bytes=(\d*)-(\d*)", self.headers.get("Range") or "")
        if m and (m.group(1) or m.group(2)):
            if m.group(1):
                start = int(m.group(1))
                end = min(size - 1, int(m.group(2))) if m.group(2) else size - 1
            else:
                start = max(0, size - int(m.group(2)))
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            self.send_response(200)
        ext = path.suffix.lower()
        self.send_header("Content-Type", MIME.get(ext, "application/octet-stream"))
        self.send_header("Content-Length", str(max(0, end - start + 1)))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-store")
        if ext in SANDBOX:
            self.send_header("Content-Security-Policy", "sandbox")
        self.end_headers()
        try:
            with open(path, "rb") as fh:
                fh.seek(start)
                left = end - start + 1
                while left > 0:
                    chunk = fh.read(min(left, 262144))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (ConnectionError, OSError):
            pass

    def _game_file(self, kind, gid, rel):
        """kind x: a file in the game's Extras; m: its manual."""
        g = BY_ID.get(gid)
        if not g:
            return None
        if kind == "m":
            return Path(g["man"]) if g.get("man") and os.path.isfile(g["man"]) else None
        base = extras_dir(g)
        f = inside(base, rel) if base else None
        return f if f and f.is_file() else None

    def _local(self):
        host = (self.headers.get("Host") or "").split(":")[0]
        return host in ("127.0.0.1", "localhost")

    def do_GET(self):
        self._safe(self._get)

    def do_POST(self):
        self._safe(self._post)

    def _safe(self, fn):
        try:
            fn()
        except Exception as e:  # show it in the page instead of a dropped connection
            try:
                self._send(500, {"error": f"{type(e).__name__}: {e}"})
            except OSError:
                pass

    def _get(self):
        global last_ping
        if not self._local():
            return self._send(403, {"error": "host"})
        u = urlparse(self.path)
        q = parse_qs(u.query)
        if u.path == "/":
            html = (WEB / "index.html").read_text(encoding="utf-8").replace("%%TOKEN%%", TOKEN)
            return self._send(200, html, MIME[".html"])
        if u.path == "/api/games":
            slim = []
            for g in GAMES:
                m, x = game_flags(g)
                slim.append({**{k: g[k] for k in ("id", "c", "t", "y", "g", "d", "p")}, "i": installed(g),
                             "m": m, "x": x, "r": runs_in(g) if g["c"] not in OURS else ("rd" if g["c"] == "own" else "pc"),
                             "me": os.path.splitext(g.get("man", ""))[1].lower() if m else "",
                             **({"ts": tr["s"], "ti": tr["issues"], "ta": tr["almanac"]} if (tr := tracker_for(g)) else {})})
            return self._send(200, {"games": slim, "recent": read_recent(),
                                    "scale": read_settings().get("scale", 1),
                                    "collections": [[k, n] for k, n, _, _ in COLLECTIONS],
                                    "problems": problems()})
        if u.path == "/api/tracker":
            g = BY_ID.get(q.get("id", [""])[0])
            return self._send(200, {"row": tracker_for(g) if g else None})
        if u.path == "/api/setupinfo":
            return self._send(200, setup_info())
        if u.path == "/api/info":
            g = BY_ID.get(q.get("id", [""])[0])
            if not g:
                return self._send(404, {"error": "unknown game"})
            return self._send(200, {"notes": g["notes"], "img": bool(image_for(g)),
                                    "app": g["app"]})
        if u.path == "/api/runs":
            g = BY_ID.get(q.get("id", [""])[0])
            if not g or g["c"] in OURS:
                return self._send(404, {"error": "not an eXo game"})
            return self._send(200, {**kit_state(g), "runs": runs_in(g), "busy": apply_state["busy"],
                                    "error": apply_state["error"], "list": LIST_FILE[g["c"]]})
        if u.path == "/api/extras":
            g = BY_ID.get(q.get("id", [""])[0])
            items = list_extras(g, q.get("sub", [""])[0]) if g else None
            if items is None:
                return self._send(404, {"error": "no such folder"})
            return self._send(200, {"items": items})
        if u.path == "/api/notices":
            return self._send(200, notices())
        if u.path.startswith(("/x/", "/m/")):
            parts = u.path.split("/", 3)            # "", "x", id, rel
            f = self._game_file(parts[1], unquote(parts[2]), unquote(parts[3]) if len(parts) > 3 else "")
            if not f:
                return self._send(404, {"error": "not found"})
            return self._send_file(f)
        if u.path == "/api/version":
            try:
                v = (RUSTDOS_DIR / "latest-version").read_text().strip()
            except OSError:
                v = ""
            return self._send(200, {"version": v})
        if u.path == "/api/ping":
            last_ping = time.time()
            return self._send(200, {"ok": True})
        if u.path == "/exeicon":
            g = BY_ID.get(q.get("id", [""])[0])
            ico = exe_icon(g["app"], int(q.get("s", ["32"])[0])) if g and g["c"] == "pc" else None
            if not ico:
                return self._send(404, b"", "text/plain")    # the page falls back to the generic icon
            return self._send(200, ico, "image/x-icon", cache=True)
        if u.path == "/img":
            g = BY_ID.get(q.get("id", [""])[0])
            p = image_for(g) if g else None
            if not p:
                return self._send(404, b"", "text/plain")
            ext = os.path.splitext(p)[1].lower()
            return self._send(200, Path(p).read_bytes(), MIME.get(ext, "application/octet-stream"), cache=True)
        f = (WEB / unquote(u.path).lstrip("/")).resolve()
        if f.is_file() and WEB in f.parents:
            return self._send(200, f.read_bytes(), MIME.get(f.suffix.lower(), "application/octet-stream"))
        self._send(404, {"error": "not found"})

    def _post(self):
        if not self._local() or self.headers.get("X-Token") != TOKEN:
            return self._send(403, {"error": "token"})
        u = urlparse(self.path)
        if READONLY and u.path not in LOOK_ONLY:
            return self._send(403, {"error": "read-only"})
        n = int(self.headers.get("Content-Length") or 0)
        try:
            data = json.loads(self.rfile.read(n) or b"{}")
        except ValueError:
            return self._send(400, {"error": "json"})
        try:
            if u.path == "/api/browse":
                return self._send(200, browse(data.get("path", ""), tuple(data.get("exts", []))))
            if u.path == "/api/detect":
                return self._send(200, {"found": detect_collection(data.get("path", ""))})
            if u.path == "/api/scan":
                return self._send(200, scan_game(data.get("path", "")))
            if u.path == "/api/collection":
                if data.get("hide") is not None:
                    hide_collection(data["key"], bool(data["hide"]))
                else:
                    set_collection(data["key"], data["root"])
                return self._send(200, setup_info())
            if u.path == "/api/folder":
                set_folder(data["kind"], data["path"])
                return self._send(200, setup_info())
            if u.path == "/api/addgame":
                return self._send(200, add_game(data))
            if u.path == "/api/programs":
                return self._send(200, {"programs": installed_programs(data.get("file", ""))})
            if u.path == "/api/setprogram":
                set_program(data.get("file", ""), data.get("program", ""))
                return self._send(200, setup_info())
            if u.path == "/api/report":
                g = BY_ID.get(data.get("id", ""))
                if not g or g["c"] == "pc":
                    raise KeyError("not a Rust-DOS game")
                return self._send(200, report_draft(g, data.get("what", "")))
            if u.path == "/api/opendraft":
                open_draft(data.get("name", ""))
                return self._send(200, {"ok": True})
            if u.path == "/api/removegame":
                remove_game(data.get("file", ""), data.get("id", ""))
                return self._send(200, setup_info())
        except (ValueError, OSError, KeyError, subprocess.TimeoutExpired) as e:
            return self._send(400, {"error": str(e)})
        if u.path == "/api/launch":
            gid = data.get("id", "")
            if gid == "rustdos":
                path = RUSTDOS_LIST
            else:
                g = BY_ID.get(gid)
                if not g:
                    return self._send(404, {"error": "unknown game"})
                path = Path(g["app"])
            if not path.exists():
                return self._send(404, {"error": f"Cannot find '{path}'."})
            # Like a double-click in Explorer, started in the program's own folder.
            try:
                os.startfile(str(path), "open", g.get("args", "") if gid != "rustdos" else "", str(path.parent))
            except OSError as e:
                return self._send(500, {"error": f"Could not start '{path.name}': {e}"})
            step_aside()
            if gid != "rustdos":
                add_recent(gid)
            return self._send(200, {"ok": True, "recent": read_recent()})
        if u.path == "/api/setup":              # eXo's Install.bat: install, or configure/uninstall
            g = BY_ID.get(data.get("id", ""))
            if not g:
                return self._send(404, {"error": "unknown game"})
            bat = setup_bat(g)
            if not bat:
                return self._send(404, {"error": f"'{g['t']}' has no eXo setup (Install.bat)."})
            try:
                run_setup(bat)
            except OSError as e:
                return self._send(500, {"error": f"Could not start '{bat.name}': {e}"})
            return self._send(200, {"ok": True})
        if u.path == "/api/runs":               # Properties > Rust-DOS
            g = BY_ID.get(data.get("id", ""))
            if not g or g["c"] in OURS:
                return self._send(404, {"error": "not an eXo game"})
            if apply_state["busy"]:
                return self._send(409, {"error": "The games list is still being applied. Try again in a moment."})
            edit_list(g, bool(data.get("rust", True)), data.get("windows"), data.get("settings"))
            run_apply(g["c"])
            return self._send(200, {"ok": True})
        if u.path == "/api/openfile":           # a file from Extras or the manual, with Windows
            f = self._game_file(data.get("kind", "x"), data.get("id", ""), data.get("p", ""))
            if not f:
                return self._send(404, {"error": "Cannot find that file."})
            try:
                open_with_windows(f)
            except OSError as e:
                return self._send(500, {"error": str(e)})
            return self._send(200, {"ok": True})
        if u.path == "/api/minimize":           # Shut Down > Stand by
            for h in desktop_windows():
                user32.ShowWindow(h, 6)
            return self._send(200, {"ok": True})
        if u.path == "/api/screen":
            # Screen area: Edge reopens with this scale, so everything grows together.
            scale = float(data.get("scale", 1))
            st = read_settings()
            st["scale"] = round(min(4.0, max(0.5, scale)), 3)
            SETTINGS.write_text(json.dumps(st), encoding="utf-8")
            restart.set()
            self._send(200, {"ok": True})

            def close_late():
                time.sleep(4)   # the page closes itself; this is in case it can't
                if window_proc and window_proc.poll() is None:
                    window_proc.terminate()
            threading.Thread(target=close_late, daemon=True).start()
            return
        if u.path == "/api/shutdown":
            self._send(200, {"ok": True})
            threading.Thread(target=lambda: (time.sleep(0.3), os._exit(0)), daemon=True).start()
            return
        self._send(404, {"error": "not found"})


def _has_window_placement(profile):
    """True once Edge has saved this app window's size and position (it restores them itself)."""
    try:
        prefs = json.loads((profile / "Default" / "Preferences").read_text(encoding="utf-8"))
        saved = prefs.get("browser", {}).get("app_window_placement", {})
        return any(k.startswith("localhost") for k in saved)
    except (OSError, ValueError, AttributeError):
        return False


def _default_window(scale):
    """First start: a centred window, 70% x 85% of the screen, in Edge's (scaled) units."""
    try:
        user32 = ctypes.windll.user32
        user32.SetProcessDPIAware()
        sw, sh = user32.GetSystemMetrics(0), user32.GetSystemMetrics(1)
    except (AttributeError, OSError):
        sw, sh = 1920, 1080
    w, h = int(sw * 0.70), int(sh * 0.85)
    x, y = (sw - w) // 2, (sh - h) // 3
    return [f"--window-size={int(w / scale)},{int(h / scale)}",
            f"--window-position={int(x / scale)},{int(y / scale)}"]


def open_window(url, fullscreen):
    profile = HERE / "edge-profile"
    scale = read_settings().get("scale", 1) or 1
    args = [str(EDGE), f"--app={url}", f"--user-data-dir={profile}",
            "--no-first-run", "--disable-features=Translate", "--hide-crash-restore-bubble",
            "--autoplay-policy=no-user-gesture-required"]
    if fullscreen:
        args.append("--start-fullscreen")
    elif not _has_window_placement(profile):
        args += _default_window(scale)
    if scale != 1:
        args.append(f"--force-device-scale-factor={scale}")
    return subprocess.Popen(args)


def main():
    global GAMES, BY_ID
    if "--rebuild" in sys.argv:
        print(len(load_games(rebuild=True)), "games")
        return
    url = f"http://localhost:{PORT}/"   # Edge remembers the window size for localhost, not 127.0.0.1
    try:
        srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        # Already running: just open another window onto it.
        open_window(url, FULLSCREEN)
        return
    GAMES = load_games()
    BY_ID = {g["id"]: g for g in GAMES}
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    for key in dict.fromkeys(c[0] for c in COLLECTIONS):   # box art indexes, ready before the first folder opens
        threading.Thread(target=_index_for, args=(key,), daemon=True).start()
    if "--no-window" in sys.argv:
        srv_wait = threading.Event()
        srv_wait.wait()
    global window_proc
    resumed = False
    while True:
        started = time.time()
        window_proc = open_window(url + ("?resumed=1" if resumed else ""), FULLSCREEN)
        window_proc.wait()
        if restart.is_set():
            restart.clear()
            resumed = True
            time.sleep(0.5)
            continue
        break
    if time.time() - started > 5:
        os._exit(0)  # the window was closed
    # Edge handed the window to a running copy: quit when the page stops pinging.
    while time.time() - last_ping < 300:
        time.sleep(10)
    os._exit(0)


if __name__ == "__main__":
    main()
