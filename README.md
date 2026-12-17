# Windows 98 Game Launcher

A Windows 98 style desktop for playing old games. It shows the games of the eXo
collections (eXoDOS, eXoWin3x and eXoWin9x) and games you add yourself, in folders,
menus and windows that look and sound like Windows 98.

eXo's games start the way eXo starts them. With [Rust-DOS](https://github.com/dividebysandwich/rust-dos)
they can play in Rust-DOS instead, game by game (a game's Properties > Plays in).

## What's in here

- `tauri/` – the app (Rust, Tauri 2)
- `web/` – the desktop itself (HTML, CSS, JavaScript) and the Windows 98 icons, sounds and fonts it uses
- `kit/` – the eXo + Rust-DOS kit, which hooks eXo's games so they start in Rust-DOS
- `tools/` – the screenshot check, the zip builder and the script that takes the Windows 98 files from eXo's disk image

## Building

```
py tools\make_zip.py
```

builds the app and writes `dist\Windows 98 Game Launcher.zip`. Unzip it anywhere and start
`Windows 98 Game Launcher.exe`; Setup asks where your eXo collections and Rust-DOS are.
It needs Windows 10 or 11 (Microsoft Edge WebView2).

`py tools\check.py` builds the app and screenshots every view to compare with the last run.

The Windows 98 files in `web\win98` come from eXo's Windows 98 disk image, so this repo stays private.
