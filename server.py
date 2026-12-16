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
SETTINGS = HERE / "settings.json"
PORT = int(os.environ.get("DESKTOP98_PORT", "8098"))  # another port for tests
READONLY = "--read-only" in sys.argv               # screenshot checks: no POST may change anything
EDGE = Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")

# key, folder name, collection root, platform xml, image platform folder
COLLECTIONS = [
    ("w9x", "Windows 95-97 Games", Path(r"E:\eXoWin9x\95-97"), "Windows 9x"),
    ("w3x", "Windows 3.x Games", Path(r"E:\eXoWin3x"), "Windows 3x"),
    ("dos", "MS-DOS Games", Path(r"E:\eXoDOS"), "MS-DOS"),
]
OWN_LAUNCHERS = Path(r"E:\rust-dos\Launchers")
RUSTDOS_LIST = Path(r"E:\rust-dos\rust-dos (games list).bat")

TOKEN = secrets.token_hex(16)
last_ping = time.time()
restart = threading.Event()   # set when the window must reopen (screen area changed)
window_proc = None


def read_settings():
    try:
        return json.loads(SETTINGS.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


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
                data["games"] = [g for g in data["games"] if g["c"] != "own"] + _own_launchers()
                return data["games"]
        except (ValueError, KeyError):
            pass
    games = []
    for key, _, root, platform in COLLECTIONS:
        if (root / "Data" / "Platforms" / f"{platform}.xml").exists():
            games += _read_platform(key, root, platform)
    CACHE.write_text(json.dumps({"sources": src, "games": games}), encoding="utf-8")
    return games + _own_launchers()


GAMES = []
BY_ID = {}


def installed(g):
    """eXo unpacks a game beside its !win9x / !dos / !win3x folder:
    eXo/eXoDOS/!dos/jinxter/x.bat -> eXo/eXoDOS/jinxter (the kit checks the same)."""
    if g["c"] == "own":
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
    if game["c"] == "own":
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
    if g["c"] == "own":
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
    return None if g["c"] == "own" else Path(g["app"]).parent / "Extras"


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


def open_with_windows(path):
    """Open a file as Explorer would (a .bat in a console of its own), with the desktop
    minimized meanwhile; it comes back when that program closes, if Windows says which."""
    path = Path(path)
    if path.suffix.lower() in (".bat", ".cmd"):
        run_setup(path)
        return
    sei = SHELLEXECUTEINFOW(cbSize=ctypes.sizeof(SHELLEXECUTEINFOW), fMask=SEE_MASK_NOCLOSEPROCESS,
                            lpVerb="open", lpFile=str(path), lpDirectory=str(path.parent), nShow=1)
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

KIT = Path(r"E:\rust-dos\rust-dos\exo-kit")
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
    rd = RUSTDOS_LIST.parent / "rust-dos"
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
                             "m": m, "x": x, "r": runs_in(g) if g["c"] != "own" else "rd",
                             "me": os.path.splitext(g.get("man", ""))[1].lower() if m else ""})
            return self._send(200, {"games": slim, "recent": read_recent(),
                                    "scale": read_settings().get("scale", 1),
                                    "collections": [[k, n] for k, n, _, _ in COLLECTIONS]})
        if u.path == "/api/info":
            g = BY_ID.get(q.get("id", [""])[0])
            if not g:
                return self._send(404, {"error": "unknown game"})
            return self._send(200, {"notes": g["notes"], "img": bool(image_for(g)),
                                    "app": g["app"]})
        if u.path == "/api/runs":
            g = BY_ID.get(q.get("id", [""])[0])
            if not g or g["c"] == "own":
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
                v = (RUSTDOS_LIST.parent / "rust-dos" / "latest-version").read_text().strip()
            except OSError:
                v = ""
            return self._send(200, {"version": v})
        if u.path == "/api/ping":
            last_ping = time.time()
            return self._send(200, {"ok": True})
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
        if READONLY:
            return self._send(403, {"error": "read-only"})
        n = int(self.headers.get("Content-Length") or 0)
        try:
            data = json.loads(self.rfile.read(n) or b"{}")
        except ValueError:
            return self._send(400, {"error": "json"})
        u = urlparse(self.path)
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
            # Like a double-click in Explorer, started in the .bat's own folder.
            try:
                os.startfile(str(path), "open", "", str(path.parent))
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
            if not g or g["c"] == "own":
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


def open_window(url, fullscreen):
    args = [str(EDGE), f"--app={url}", f"--user-data-dir={HERE / 'edge-profile'}",
            "--no-first-run", "--disable-features=Translate", "--hide-crash-restore-bubble",
            "--autoplay-policy=no-user-gesture-required",
            "--start-fullscreen" if fullscreen else "--start-maximized"]
    scale = read_settings().get("scale", 1)
    if scale and scale != 1:
        args.append(f"--force-device-scale-factor={scale}")
    return subprocess.Popen(args)


def main():
    global GAMES, BY_ID
    if "--rebuild" in sys.argv:
        print(len(load_games(rebuild=True)), "games")
        return
    url = f"http://127.0.0.1:{PORT}/"
    try:
        srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        # Already running: just open another window onto it.
        open_window(url, "--window" not in sys.argv)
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
        window_proc = open_window(url + ("?resumed=1" if resumed else ""), "--window" not in sys.argv)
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
