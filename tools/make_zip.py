"""Make the portable zip for a fresh install on another computer (Claude, 2026-12-16).

    py tools\\make_zip.py

Builds the app (cargo build --release) and writes dist\\Windows 98 SE.zip with:
  Windows 98 SE.exe, Windows 98 SE.bat, web\\ (with the Windows 98 files), kit\\ (the eXo kit,
  without this computer's collection paths) and README.txt. Nothing personal goes in: no
  settings.json, recent.json, plays.json, games cache or webview profile.
"""
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KIT = Path(r"E:\rust-dos\rust-dos\exo-kit")
EXE = ROOT / "tauri" / "target" / "release" / "windows98se.exe"
DIST = ROOT / "dist"
NAME = "Windows 98 SE"

# The kit's program and its games lists; not its caches, logs, backups or profile maps
KIT_FILES = ["kit.ps1", "README.txt", "games.txt", "dos-games.txt", "win3x-games.txt",
             "1 Make Windows 98 copy.bat", "2 Apply games list.bat", "3 Apply DOS games list.bat",
             "4 Apply Win3x games list.bat"]

KIT_INI = """# eXo + Rust-DOS kit settings
# Games Setup (Control Panel) fills in the collection folders when you add them there.
# Your eXoWin9x "eXo" folder: the one with util\\ and eXoWin9x\\ in it.
# exo=
# Which Windows eXoWin9x games start in: builtin (Rust-DOS's own, starts in seconds)
# or win98 (boots eXo's Windows 98). Hold Ctrl at launch for the other one.
windows=builtin
# Your eXoDOS "eXo" folder: the one with util\\ and eXoDOS\\ in it (leave it out if you have no eXoDOS).
# exodos=
# Your eXoWin3x "eXo" folder: the one with util\\ and eXoWin3x\\ in it (leave it out if you have no eXoWin3x).
# exowin3x=
# Close Rust-DOS when the game ends (true), or stay at the DOS prompt (false).
closeonexit=true
# Where eXoDOS games play: rustdos (the games in dos-games.txt in Rust-DOS) or dosbox (all of them eXo's way).
exodosin=rustdos
"""

README = """Windows 98 SE - a Windows 98 desktop for the eXo collections and Rust-DOS
==========================================================================

Setting it up on a new computer

1. Rust-DOS: put it anywhere, e.g. E:\\rust-dos\\rust-dos\\rust-dos.exe. Your games, library
   and notes folders go beside its folder (E:\\rust-dos\\Launchers, library, notes) unless
   Games Setup > Folders says otherwise.
   (Bring rust-dos.conf from the old computer if you want Rust-DOS's own settings.)

2. Your eXo collections (eXoWin9x, eXoDOS, eXoWin3x): copy or unpack them anywhere.

3. Unzip this folder anywhere and start "Windows 98 SE.exe" (a desktop shortcut to it is
   handy). It needs Microsoft Edge WebView2, which Windows 11 has.

4. Windows 98 SE Setup opens the first time:
   - Rust-DOS: pick its folder. If it has no eXo kit, Setup puts the one in kit\\ (in this
     folder) there as exo-kit\\.
   - Collections: tick each one you have and pick its folder. Finish writes the kit's
     kit.ini and switches the collections' games to Rust-DOS (the games lists in exo-kit\\).
   Cancel, and Setup opens again next time. Later changes: Control Panel > Games Setup.

5. Only for eXoWin9x games set to start in eXo's Windows 98 (not the built-in Windows):
   run exo-kit\\"1 Make Windows 98 copy.bat" once, or copy rust-dos\\os\\exo-w98.vhd from the
   old computer.

Your settings (wallpaper, favorites, play times...) are kept in this folder
(settings.json, recent.json, plays.json, webview\\), so the folder can be moved as a whole.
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
    shutil.copy2(ROOT / f"{NAME}.bat", stage / f"{NAME}.bat")
    shutil.copytree(ROOT / "web", stage / "web", ignore=shutil.ignore_patterns("__pycache__"))
    kit = stage / "kit"
    kit.mkdir()
    for f in KIT_FILES:
        shutil.copy2(KIT / f, kit / f)
    (kit / "kit.ini").write_bytes(KIT_INI.replace("\n", "\r\n").encode("utf-8"))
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
