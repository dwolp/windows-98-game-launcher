# Windows 98 Game Launcher

A vibe coded Windows 98 style desktop for playing old games. You can currently add three eXo
collections (eXoDOS, eXoWin3x and eXoWin9x) and also add old games that run in Rust-Dos or modern games that run normally. All the games can be launched from the start menu or you can browse through them in a Windows Explorer like file manager that look and sound almost like Windows 98. eXo-games can easily be installed or uninstalled in the file manager. Oh and there's also a web browser that can only access the way back machine.

eXo's games start the way eXo starts them. Or if you point it to your [Rust-DOS](https://github.com/dividebysandwich/rust-dos)-folder
they can play in Rust-DOS instead. How neat! You can easily switch between launching in Rust-Dos or eXo's way either on a game by game basis or change the whole collection at once. 


## Features

- **Windows 98 desktop:** a Start menu, taskbar and folders that look and sound like the real thing, with an optional full-screen mode for ultimate immersion. 
- **eXo collections:** over 10,000 games to browse, install, uninstall and play, either eXo's way or in Rust-DOS.
- **Your own old games:** add them from a CD image, a real CD or an installed folder, and they play in Rust-DOS.
- **Your PC games:** newer Windows games you've installed, started from the same desktop.
- **Favorites and play times:** recently played, most played, and shortcuts on the desktop.
- **Internet Explorer 1998 mode:** browse old websites as they looked back then.
- **Help:** a built-in help guide and a setup wizard.

## How to use

- Build the zip yourself or download it from the releases page. Unzip and save the folder anywhere, then run Windows 98 Game Launcher.exe. Press F11 to go full screen.
- On first launch it asks you to point to your Rus-Dos installation as well as any eXo collections you might have.
- Contact me in the discussions if you need any assistance. Enjoy!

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

The Windows 98 files in `web\win98` come from eXo's Windows 98 disk image-

<img width="1542" height="1194" alt="w98-3" src="https://github.com/user-attachments/assets/bb185705-fdda-4251-a512-876593219ac1" />

<img width="1542" height="1194" alt="w98-1" src="https://github.com/user-attachments/assets/59a39de6-498d-41f1-bdb5-8835dd3312ef" />

<img width="1542" height="1194" alt="w98-2" src="https://github.com/user-attachments/assets/53d8184f-83cc-4931-a3b9-cd1da19c33c0" />



