@echo off
rem Windows 98 SE: a Windows 98 style desktop for the eXo collections, the
rem Rust-DOS launchers and your PC games (Claude, 2026-12-15; moved here from
rem E:\rust-dos\Desktop98 on 2026-12-16). Its look, sounds and font come from
rem eXo's Windows 98 (tools\extract_win98.py). Where Rust-DOS, the kit and the
rem collections are: Control Panel > Games Setup.
rem It starts in a window. Add  fullscreen  after the .bat name for full screen.
if /i "%~1"=="fullscreen" (
  start "" pyw "%~dp0server.py" --fullscreen
) else (
  start "" pyw "%~dp0server.py"
)
