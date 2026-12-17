eXo + Rust-DOS kit
==================

Plays eXoWin9x games in Rust-DOS (https://github.com/dividebysandwich/rust-dos)
instead of DOSBox-X. They start in Rust-DOS's built-in Windows, with the
game's disk and CD as eXo mounts them, from the Windows 98 Game Launcher desktop,
NostalgiApp, LaunchBox or eXo's launch .bat as usual. Nothing of eXo's is
written to: each game's changes are kept in Rust-DOS's saves folder.

Setup
  Windows 98 Game Launcher does all this: the kit is its kit\ folder, and its
  Games Setup fills in kit.ini and runs the Applies. By hand:
  1. In kit.ini, set rustdos= to your Rust-DOS folder (the one with
     rust-dos.exe). Without it the kit expects to be in that folder, as
     exo-kit\ beside rust-dos.exe.
  2. In kit.ini, set exo= to your eXoWin9x "eXo" folder.
  3. Run "1 Apply games list.bat". games.txt starts with *: every game that
     can starts in Rust-DOS, also ones you install later. Leave a game out
     with a -Name line, and run Apply again after changing games.txt.

Playing
  Start the game as usual. Hold Shift while it starts to play it eXo's way
  that one time. A game that isn't installed (unzipped) yet is installed by
  eXo's own installer first, then starts in Rust-DOS.
  Rust-DOS keys: Ctrl+Shift+F12 shows the frame rate, hold Alt+F12 to fast-forward.

  The built-in Windows starts in seconds, with no Windows to boot. The kit
  takes what eXo's Windows would use from the game's disk: the program its
  desktop shortcut starts (it asks which, if there are several), the game's
  registry keys, and the files eXo copies onto C:. games.txt has a game's
  settings for it.

What it does
  Only games that eXo runs in DOSBox-X with its Windows 98 can work (those with
  a Play.conf that mounts W98-C.vhd). Apply puts a small exception.bat in each
  chosen game's launch folder (eXo\eXoWin9x\!win9x\<year>\<game>), installed
  or not; eXo's launcher runs it before anything else. If the game already had one (the
  86Box/DOSBox-X menu), it is kept as exception-exo.bat and used when you hold
  Shift. At launch the kit reads the game's Play.conf (disks, CDs and eXo's
  speed cap) and writes a Rust-DOS game profile, so the games also show in
  Rust-DOS's own Games list (Ctrl+F12).

  Not every game works in Rust-DOS yet; add a -Name line for it to games.txt
  and run Apply again to go back to eXo's way for it.

eXoDOS games
  The kit also plays eXoDOS's DOS games in Rust-DOS. Set exodos= in kit.ini to
  your eXoDOS "eXo" folder and run "2 Apply DOS games list.bat". dos-games.txt
  works like games.txt: * is every game, -Name leaves one out (eXo's name with
  the year, or its folder name in eXoDOS\!dos). Hold Shift at launch for eXo's
  DOSBox. exodosin=exo in kit.ini sends every eXoDOS game to eXo's DOSBox
  (exodosin=rustdos switches them back); nothing else changes. exoin= and
  exowin3xin= do the same for eXoWin9x and eXoWin3x.
  The first time a game starts, Rust-DOS imports eXo's DOSBox setup for it
  (its --import knows eXoDOS) into a game profile, and the game starts from
  that profile from then on (dos-profiles.txt says which is which). Change a
  game's settings in Rust-DOS while it plays; F2 saves them to its profile.
  Delete the profile to have it made again. What the game writes goes to
  Rust-DOS's saves folder, so its saved games are apart from DOSBox's.
  Games for which eXo has its own start menu (an exception.bat that chooses
  EGA or CGA, 86Box, ScummVM...) stay eXo's unless dos-games.txt names them.
  eXoDOS's language packs (!german and so on) aren't switched.

eXoWin3x games
  The kit also plays eXoWin3x's Windows 3.x games in Rust-DOS. Set exowin3x=
  in kit.ini to your eXoWin3x "eXo" folder and run "3 Apply Win3x games
  list.bat". win3x-games.txt works like dos-games.txt: * is every game, -Name
  leaves one out (eXo's name with the year, or its folder name in
  eXoWin3x\!win3x). Hold Shift at launch for eXo's DOSBox.
  eXoWin3x has no exception.bat, so Apply adds a few lines to each game's own
  launch .bat (eXoWin3x\!win3x\<game>\<name>.bat), right after its first line,
  between "rem eXo + Rust-DOS kit" and "rem end of eXo + Rust-DOS kit"; Apply
  takes them out again for games no longer listed. The rest of the .bat is
  left as it was.
  The first time a game starts, Rust-DOS imports eXo's dosbox.conf into a
  game profile (w3-profiles.txt says which is which), and the kit gives it
  eXo's display card (S3 or ET4000: the Windows 3.1 on each game's drive has
  that card's driver). A game that isn't installed yet is installed by eXo's
  install.bat first.
Undo
  Empty games.txt, dos-games.txt and win3x-games.txt (remove the * too) and run
  the three Applies.
  Then delete this folder's cache\ and the saves\exo-*
  and games\exo-* files in the Rust-DOS folder, and the profiles and saves named
  in dos-profiles.txt and w3-profiles.txt.

Moving the kit
  The hooks Apply puts in eXo's games name kit.ps1 by its full path, so run
  the Applies again after moving this folder (Windows 98 Game Launcher does
  that by itself when it starts from a new place).

After an eXo update
  Run Apply again (an update can replace the games' exception.bat), and for
  an eXoDOS update "2 Apply DOS games list.bat", for an eXoWin3x update
  "3 Apply Win3x games list.bat" (an update can replace the games' .bat files).
