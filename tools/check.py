"""Screenshot check for the Windows 98 Game Launcher desktop.

    py tools\\check.py            all views
    py tools\\check.py start tip  only these

Builds the app if its Rust code changed, starts a read-only copy of its backend
("Windows 98 Game Launcher.exe" --serve --read-only) on port 8099 (no POST can change
anything, and app.js blocks writes in demo mode too), opens every demo view in
headless Edge, waits until it has booted and its pictures and fonts are in,
and writes shots\\index.html: this run next to the last one, with changed
views and page errors marked. Nothing here launches a game or opens the real
desktop.
"""
import hashlib
import html
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cdp import Browser          # noqa: E402
from pngdiff import diff         # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "shots"
PORT = 8099
TAURI = ROOT / "tauri"
RUST_EXE = TAURI / "target" / "release" / "windows98se.exe"

# name: (demo, seconds to let the demo's own timers run, compare with the last run?)
# Views taken with more screen pixels per page pixel (the CRT look's lines need about 3)
SCALES = {"crt": 3, "foldertree": 2, "explorer": 2}
VIEWS = {
    "desktop":    ("desktop", 0.5, True),
    "labels":     ("labels", 0.5, True),
    "start":      ("start", 1.0, True),
    "startgame":  ("startgame", 1.2, True),
    "startsettings": ("startsettings", 0.8, True),
    "folder":     ("folder", 1.0, True),
    "mycomputer": ("mycomputer", 0.8, True),
    "thumbs":     ("thumbs", 1.5, True),
    "gamefolder": ("gamefolder", 1.0, True),
    "extras":     ("extras", 1.5, True),
    "find":       ("find", 0.5, True),
    "props":      ("props", 0.8, True),
    "toprated":   ("toprated", 1.5, True),
    "columns":    ("columns", 1.5, True),
    "defrag":     ("defrag", 1.0, True),
    "defraglost": ("defraglost", 1.0, True),
    "jukebox":    ("jukebox", 1.5, True),
    "miniplayer": ("miniplayer", 2.0, True),
    "shots":      ("shots", 1.5, True),
    "rustprops":  ("rustprops", 1.0, True),
    "display":    ("display", 0.8, True),
    "msconfig":   ("msconfig", 0.8, True),
    "msconfiggames": ("msconfiggames", 0.8, True),
    "sounds":     ("sounds", 0.8, True),
    "saver":      ("saver", 1.0, False),     # its preview runs the saver
    "shutdown":   ("shutdown", 0.8, True),
    "notepad":    ("notepad", 1.2, True),
    "imaging":    ("imaging", 1.5, True),
    "media":      ("media", 1.5, False),
    "balloon":    ("balloon", 0.8, True),
    "tip":        ("tip", 1.0, True),
    "setup":      ("setup", 1.0, True),
    "setupgames": ("setupgames", 1.0, True),
    "setupfolders": ("setupfolders", 1.0, True),
    "browse":     ("browse", 1.5, True),
    "addgame":    ("addgame", 1.5, True),
    "details":    ("details", 1.5, True),
    "pcgames":    ("pcgames", 1.0, True),
    "favorites":  ("favorites", 1.2, True),
    "played":     ("played", 1.0, True),
    "crt":        ("crt", 1.0, True),
    "marquee":    ("marquee", 0.5, True),
    "foldersel":  ("foldersel", 1.0, True),
    "foldertree": ("foldertree", 1.5, True),
    "explorer":   ("explorer", 1.0, True),
    "treedetails": ("treedetails", 1.5, True),
    "clouds":     ("clouds", 0.8, True),
    "clouds98":   ("clouds98", 0.8, True),
    "firstrun":   ("firstrun", 1.0, True),
    "welcome":    ("welcome", 1.0, True),
    "welcomehover": ("welcomehover", 1.0, True),
    "gamemenu":   ("gamemenu", 1.0, True),
    "displaysettings": ("displaysettings", 0.8, True),
    "applyprogress": ("applyprogress", 1.0, True),
    "addremove":  ("addremove", 1.0, True),
    "uninstall":  ("uninstall", 1.0, True),
    "uninstallmany": ("uninstallmany", 1.5, True),
    "help": ("help", 1.5, True),
    "helpindex": ("helpindex", 1.5, True),
    "helpsearch": ("helpsearch", 1.5, True),
    "bygenre": ("bygenre", 2.0, True),
    "bygroup": ("bygroup", 2.0, True),
    "bigfolder": ("bigfolder", 2.0, True),
    "bigthumbs": ("bigthumbs", 2.0, True),
    "bigdetails": ("bigdetails", 2.0, True),
    "biglist": ("biglist", 2.0, True),
    "saves": ("saves", 1.5, True),
    "update": ("update", 1.5, True),
    "filter": ("filter", 1.5, True),
    "allgames": ("allgames", 1.8, True),
    "viewsmenu": ("viewsmenu", 1.5, True),
    "startover":  ("startover", 1.5, True),
    "effects":    ("effects", 0.8, True),
    "addpc":      ("addpc", 1.8, True),
    "addkind":    ("addkind", 1.0, True),
    "addcd":      ("addcd", 1.8, True),
    "browsecd":   ("browsecd", 1.8, True),
    "adddrive":   ("adddrive", 1.8, True),
    "browser":    ("browser", 1.5, True),
    "iefavs":     ("iefavs", 1.5, True),
    "pipes":      ("pipes", 1.5, False),
    "flying":     ("flying", 1.5, False),
    "text3d":     ("text3d", 1.5, False),
}


def syntax_checks():
    out = []
    for js in ("app.js", "defragmenter.js"):
        r = subprocess.run(["node", "--check", str(ROOT / "web" / js)], capture_output=True, text=True)
        out.append((f"{js} syntax", r.returncode == 0, r.stderr.strip()))
    for py in ("tools/check.py", "tools/cdp.py"):
        try:
            compile((ROOT / py).read_text(encoding="utf-8"), py, "exec")
            out.append((f"{py} syntax", True, ""))
        except SyntaxError as e:
            out.append((f"{py} syntax", False, str(e)))
    # the backend: cargo builds it again only when its code changed
    r = subprocess.run(["cargo", "build", "--release"], cwd=TAURI, capture_output=True, text=True)
    out.append(("Rust build", r.returncode == 0, "\n".join(l for l in r.stderr.splitlines() if l.startswith(("error", "warning")))[-1500:]))
    app = ROOT / "Windows 98 Game Launcher.exe"
    if r.returncode == 0 and (not app.exists() or RUST_EXE.read_bytes() != app.read_bytes()):
        try:
            shutil.copyfile(RUST_EXE, app)
            out.append(("new build in Windows 98 Game Launcher.exe", True, ""))
        except OSError:
            # the screenshots use the new build anyway (the server runs it from target\release)
            out.append(("Windows 98 Game Launcher.exe not updated: the app is running (copy it after closing, or run the check again)", True, ""))
    return out


def get(path, timeout=5):
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}{path}", timeout=timeout) as r:
        return r.read()


def test_settings():
    """A copy of settings.json for the check, with two sample PC games (Windows' own programs)."""
    try:
        st = json.loads((ROOT / "settings.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        st = {}
    win = Path(os.environ.get("SystemRoot", r"C:\Windows"))
    edge = Path(os.environ.get("ProgramFiles(x86)", "")) / "Microsoft/Edge/Application/msedge.exe"
    st["pc"] = [{"id": "sample-notepad", "t": "Notepad (sample)", "y": "", "app": str(win / "notepad.exe")},
                {"id": "sample-edge", "t": "Edge (sample)", "y": "", "app": str(edge)}]
    f = SHOTS / "settings.json"
    f.write_text(json.dumps(st), encoding="utf-8")
    return f


def start_server():
    env = dict(os.environ, DESKTOP98_PORT=str(PORT), DESKTOP98_SETTINGS=str(test_settings()))
    # its log goes to a file: a pipe nobody reads fills up and stops the server
    log = open(SHOTS / "server.log", "w", encoding="utf-8", errors="replace")
    cmd = [str(RUST_EXE), "--serve", "--read-only"]
    proc = subprocess.Popen(cmd, cwd=ROOT, env=env,
                            stdout=log, stderr=subprocess.STDOUT, creationflags=0x08000000)
    for _ in range(240):                      # the first start may rebuild the games cache
        if proc.poll() is not None:
            raise SystemExit("server exited: " + (SHOTS / "server.log").read_text(errors="replace")[-800:])
        try:
            get("/api/ping", 1)
            return proc
        except OSError:
            time.sleep(0.5)
    proc.kill()
    raise SystemExit(f"server did not answer on port {PORT}")


def main(names):
    SHOTS.mkdir(exist_ok=True)
    prev = SHOTS / "prev"
    prev.mkdir(exist_ok=True)
    for n in names:                              # keep the last run to compare with
        if (SHOTS / f"{n}.png").exists():
            shutil.copy2(SHOTS / f"{n}.png", prev / f"{n}.png")
    checks = syntax_checks()
    for label, ok, msg in checks:
        print(("ok    " if ok else "FAIL  ") + label + ("" if ok else ": " + msg))
    if not all(ok for _, ok, _ in checks):
        return 1
    t0 = time.time()
    proc = start_server()
    results = []
    try:
        n_games = len(json.loads(get("/api/games", 120)).get("games", []))
        print(f"{'ok' if n_games else 'FAIL':6}games list: {n_games} games")
        with Browser() as b:
            for name in names:
                demo, settle, _ = VIEWS[name]
                t = time.time()
                png, errors = b.capture(f"http://127.0.0.1:{PORT}/#demo={demo}", settle, scale=SCALES.get(name, 1))
                cur = SHOTS / f"{name}.png"
                cur.unlink(missing_ok=True)
                if png:
                    cur.write_bytes(png)
                results.append((name, png is not None, errors, time.time() - t))
    finally:
        proc.terminate()
        try:
            proc.wait(10)
        except subprocess.TimeoutExpired:
            proc.kill()

    digest = lambda p: hashlib.sha1(p.read_bytes()).hexdigest()
    rows, bad = [], 0
    for name, ok, errors, took in results:
        cur, old = SHOTS / f"{name}.png", prev / f"{name}.png"
        note = ""
        if not ok:
            state = "NOT READY"
        elif not old.exists():
            state = "new"
        elif not VIEWS[name][2]:
            state = "animated"
        elif digest(cur) == digest(old):
            state = "same"
        else:
            n, box = diff(old, cur)
            state, note = "CHANGED", f"{n} pixels in {box}" if n is not None else box
        bad += (not ok) + bool(errors)
        print(f"{state:9} {name:11} {took:4.1f}s  {note}" + (f"  {len(errors)} page error(s): {errors[0][:120]}" if errors else ""))
        rows.append((name, state, note, errors))
    write_index(rows)
    print(f"\n{len(names)} views in {time.time() - t0:.0f}s. Open {SHOTS / 'index.html'}")
    return 1 if bad or not n_games else 0


def write_index(rows):
    stamp = time.strftime("%Y-%m-%d %H:%M")
    css = ("body{font:13px Segoe UI,sans-serif;background:#ddd;margin:16px}h1{font-size:18px}"
           ".v{background:#fff;margin:0 0 16px;padding:8px;border:1px solid #999}.v h2{font-size:14px;margin:0 0 6px}"
           ".pair{display:flex;gap:8px}.pair div{flex:1}.pair img{width:100%;border:1px solid #888}"
           ".s{padding:1px 6px;border-radius:3px;margin-left:6px;font-size:12px}"
           ".CHANGED{background:#fc6}.same{background:#cec}.new{background:#cdf}.animated{background:#eee}"
           ".NOTREADY,.err{background:#f99}.err{padding:4px;margin-top:6px;font:12px Consolas,monospace;white-space:pre-wrap}"
           "label{margin-left:12px;font-weight:normal}")
    out = [f"<!doctype html><meta charset=utf-8><title>Desktop98 check</title><style>{css}</style>",
           f"<h1>Windows 98 Game Launcher desktop check, {stamp}<label><input type=checkbox id=ch> only changed or failing</label></h1>"]
    for name, state, note, errors in rows:
        flag = state in ("CHANGED", "NOT READY", "new") or errors
        out.append(f'<div class="v{"" if flag else " ok"}"><h2>{name}<span class="s {state.replace(" ", "")}">{state}</span> '
                   f'<small>{html.escape(note)}</small></h2><div class=pair>'
                   f'<div>this run<br><img loading=lazy src="{name}.png"></div>'
                   + (f'<div>last run<br><img loading=lazy src="prev/{name}.png"></div>' if state in ("CHANGED", "animated") else "")
                   + "</div>" + (f'<div class=err>{html.escape(chr(10).join(errors))}</div>' if errors else "") + "</div>")
    out.append("<script>ch.onchange=()=>document.querySelectorAll('.v.ok').forEach(v=>v.style.display=ch.checked?'none':'')</script>")
    (SHOTS / "index.html").write_text("\n".join(out), encoding="utf-8")


if __name__ == "__main__":
    want = sys.argv[1:] or list(VIEWS)
    unknown = [n for n in want if n not in VIEWS]
    if unknown:
        raise SystemExit("unknown view(s): %s. Known: %s" % (", ".join(unknown), ", ".join(VIEWS)))
    sys.exit(main(want))
