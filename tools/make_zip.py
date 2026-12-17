"""Make the portable zip for a fresh install on another computer (Claude, 2026-12-16).

    py tools\\make_zip.py

Builds the app (cargo build --release) and writes dist\\Windows 98 Game Launcher.zip with:
  Windows 98 Game Launcher.exe, web\\ (with the Windows 98 files), kit\\ (the eXo kit,
  without this computer's collection paths) and README.txt. Nothing personal goes in: no
  settings.json, recent.json, plays.json, games cache or webview profile.
"""
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KIT = ROOT / "kit"
EXE = ROOT / "tauri" / "target" / "release" / "windows98se.exe"
DIST = ROOT / "dist"
NAME = "Windows 98 Game Launcher"

# The kit's program. Its kit.ini and games lists go in kit\defaults: the app makes kit.ini and the
# lists from them on the first start, unless Rust-DOS's folder has an older kit (exo-kit\) to bring along.
KIT_FILES = ["kit.ps1", "README.txt", "1 Apply games list.bat", "2 Apply DOS games list.bat",
             "3 Apply Win3x games list.bat"]
LISTS = ["games.txt", "dos-games.txt", "win3x-games.txt"]

README = """Windows 98 Game Launcher - a Windows 98 desktop for the eXo collections
=========================================================

It plays the games of your eXo collections (eXoWin9x, eXoDOS, eXoWin3x) and games you add
yourself. eXo's games start the way eXo starts them; with Rust-DOS they can play in Rust-DOS.

Setting it up on a new computer

1. Your eXo collections: copy or unpack them anywhere.

2. Rust-DOS (only if you want it): put it anywhere, e.g. E:\\rust-dos\\rust-dos\\rust-dos.exe.
   Your games and library folders go beside its folder (E:\\rust-dos\\Launchers, library)
   unless Games Setup > Folders says otherwise.
   (Bring rust-dos.conf from the old computer if you want Rust-DOS's own settings.)

3. Unzip this folder anywhere and start "Windows 98 Game Launcher.exe" (a desktop shortcut to it is
   handy). It needs Microsoft Edge WebView2, which Windows 11 has.

4. Windows 98 Game Launcher Setup opens the first time:
   - How to play eXo's games: eXo's way, or in Rust-DOS (pick its folder). The eXo + Rust-DOS
     kit is kit\\ in this folder. If Rust-DOS's folder has an older kit (exo-kit\\), its
     settings, games lists and cache (with the eXoWin9x games' saves) are copied over.
   - Collections: tick each one you have and pick its folder. With Rust-DOS, Finish writes
     the kit's kit.ini and switches the collections' games to Rust-DOS (the games lists in
     kit\\).
   Cancel, and Setup opens again next time. Later changes: Control Panel > Games Setup.


Your settings (collections, wallpaper, favorites, play times...) are kept in this folder
(settings.json, recent.json, plays.json, webview\\), so the folder can be moved as a whole.
thumbs\\ holds small copies of the box art, made as they're needed; it can be deleted.
"""


def main():
    r = subprocess.run(["cargo", "build", "--release"], cwd=ROOT / "tauri")
    if r.returncode:
        sys.exit("cargo build failed")
    stage = DIST / NAME
    if stage.exists():
        shutil.rmtree(stage)       # only the staging folder this script makes
    stage.mkdir(parents=True)
    shutil.copy2(EXE, stage / f"{NAME}.exe")
    shutil.copytree(ROOT / "web", stage / "web", ignore=shutil.ignore_patterns("__pycache__"))
    kit = stage / "kit"
    kit.mkdir()
    for f in KIT_FILES:
        shutil.copy2(KIT / f, kit / f)
    (kit / "defaults").mkdir()
    shutil.copy2(KIT / "defaults" / "kit.ini", kit / "defaults" / "kit.ini")
    for f in LISTS:      # your own games lists (with their per-game settings), or the plain ones
        shutil.copy2(KIT / f if (KIT / f).is_file() else KIT / "defaults" / f, kit / "defaults" / f)
    (stage / "README.txt").write_bytes(README.replace("\n", "\r\n").encode("utf-8"))
    out = DIST / f"{NAME}.zip"
    out.unlink(missing_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for f in sorted(stage.rglob("*")):
            if f.is_file():
                z.write(f, Path(NAME) / f.relative_to(stage))
    n = sum(1 for f in stage.rglob("*") if f.is_file())
    print(f"{out}: {n} files, {out.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
