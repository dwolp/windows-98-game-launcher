@echo off
rem Windows 98 SE: a Windows 98 style desktop for the eXo collections, the
rem Rust-DOS launchers and your PC games (Claude, 2026-12-15; moved here from
rem E:\rust-dos\Desktop98 on 2026-12-16; the Tauri app since 2026-12-16).
rem Its look, sounds and font come from eXo's Windows 98 (tools\extract_win98.py).
rem Where Rust-DOS, the kit and the collections are: Control Panel > Games Setup.
rem It starts in a window. Add  fullscreen  after the .bat name for full screen.
rem Build it again after changing tauri\src: py tools\check.py (it builds and checks).
if /i "%~1"=="fullscreen" (
  start "" "%~dp0Windows 98 SE.exe" --fullscreen
) else (
  start "" "%~dp0Windows 98 SE.exe"
)