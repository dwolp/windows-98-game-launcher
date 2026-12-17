<#
    eXo + Rust-DOS kit: plays eXoWin9x games in Rust-DOS, booting eXo's own
    Windows 98, from NostalgiApp, LaunchBox or eXo's launch .bat.
    See README.txt. Commands:

      kit.ps1 base          make Rust-DOS's copy of eXo's Windows 98 (once)
      kit.ps1 apply         switch the games in games.txt to Rust-DOS, and
                            every other game back to eXo's way
      kit.ps1 play <folder> (called by a game's exception.bat) start the game
                            in <folder> in Rust-DOS's built-in Windows;
                            exit code 0 = played, 1 = let eXo start it as
                            usual, 2 = install it first

      eXoDOS games (dos-games.txt, exodos= in kit.ini):
      kit.ps1 dosapply         switch the games in dos-games.txt to Rust-DOS
      kit.ps1 dosplay <folder> (called by an eXoDOS game's exception.bat) start
                               it in Rust-DOS; exit code 0 = played, 1 = DOSBox.
                               The first time, Rust-DOS imports eXo's dosbox.conf
                               into a profile, which is used from then on.
                               kit.ini exodosin=exo sends every game to eXo's
                               DOSBox, without undoing dosapply (exoin= and
                               exowin3xin= do the same for eXoWin9x, eXoWin3x)

      eXoWin3x games (win3x-games.txt, exowin3x= in kit.ini):
      kit.ps1 w3apply          switch the games in win3x-games.txt to Rust-DOS
      kit.ps1 w3play <folder>  (called by the game's launch .bat) start it in
                               Rust-DOS; exit code 0 = played, 1 = DOSBox,
                               2 = install it first

      apply, dosapply and w3apply with a game's launch folder (its folder in
      !win9x\<year>, !dos or !win3x) do only that game, as its list says.
#>
param([Parameter(Mandatory)] [ValidateSet('apply','play','dosapply','dosplay','w3apply','w3play')] [string] $Command,
      [string] $GameFolder,
      [switch] $NoLaunch,   # play: only write the game's Rust-DOS profile
      [switch] $Hidden)     # dosplay: Rust-DOS hidden and muted (for testing)
$ErrorActionPreference = 'Stop'

$Kit     = $PSScriptRoot
# The folder with rust-dos.exe: kit.ini's rustdos= (Windows 98 Game Launcher writes it; the kit lives
# in the launcher's kit\ folder). Without it the kit is in Rust-DOS's folder, as it used to be.
$RustDos = Split-Path $Kit -Parent
if (Test-Path -LiteralPath (Join-Path $Kit 'kit.ini')) {
    foreach ($l in [IO.File]::ReadAllLines((Join-Path $Kit 'kit.ini'))) {
        if ($l -match '^\s*rustdos\s*=\s*(.+?)\s*$') { $RustDos = $Matches[1] }
    }
}
$Exe     = Join-Path $RustDos 'rust-dos.exe'
$Marker  = 'eXo + Rust-DOS kit'
$Utf8    = New-Object System.Text.UTF8Encoding($false)


function Say([string] $t, [string] $c = 'Gray') { Write-Host $t -ForegroundColor $c }
# apply: "progress N/TOTAL" lines as the games are gone through (Windows 98 Game Launcher's progress window reads them)
function Say-Progress([int] $i, [int] $n) { if ($i -eq 1 -or $i % 20 -eq 0 -or $i -eq $n) { Write-Host "progress $i/$n" } }
# apply with one game's folder: the last line says where that game starts now
function Say-OneGame([string] $name, [int] $on) {
    Say $(if ($on) { "$name starts in Rust-DOS now." } else { "$name starts eXo's way now." }) Cyan
}

function Get-ExoFolder {
    if ($GameFolder) { return (Resolve-Path (Join-Path $GameFolder '..\..\..\..')).Path }
    foreach ($l in Get-Content (Join-Path $Kit 'kit.ini')) {
        if ($l -match '^\s*exo\s*=\s*(.+?)\s*$') { return $Matches[1] }
    }
    throw 'Set exo= in kit.ini to your eXoWin9x eXo folder'
}

function Write-Conf([string] $path, [string] $text) {
    [IO.File]::WriteAllText($path, ($text -replace "`r?`n", "`r`n"), $Utf8)
}

# Reads a game's Play.conf. Returns $null with a reason when Rust-DOS can't run it this way.
function Read-PlayConf([string] $launchDir, [string] $exo) {
    $conf = Join-Path $launchDir 'Play.conf'
    if (-not (Test-Path -LiteralPath $conf)) { return @{ Why = 'no Play.conf (not a DOSBox-X game)' } }
    $section = ''; $cycles = 'auto'; $mounts = @(); $zips = @(); $baseOk = $false
    foreach ($raw in [IO.File]::ReadAllLines($conf)) {
        $l = $raw.Trim()
        if ($l -match '^\[(.+)\]$') { $section = $Matches[1].ToLower(); continue }
        if ($section -eq 'cpu' -and $l -match '^cycles\s*=\s*(.+)$') {
            $v = $Matches[1]
            if     ($v -match 'limit\s+(\d+)')     { $cycles = $Matches[1] }
            elseif ($v -match '^(fixed\s+)?(\d+)') { $cycles = $Matches[2] }
            elseif ($v -match '^max')              { $cycles = 'max' }
        }
        if ($section -eq 'autoexec' -and $l -match '^imgmount\s+([a-z])\s+(.+)$') {
            $drive = $Matches[1].ToUpper()
            $tokens = @([regex]::Matches($Matches[2], '"([^"]*)"|(\S+)') | ForEach-Object {
                if ($_.Groups[1].Success) { $_.Groups[1].Value } else { $_.Groups[2].Value } })
            if ($drive -eq 'C') { $baseOk = ($tokens[0] -match 'x98\\W98-C\.vhd$'); continue }
            $files = @(); $type = $null; $i = 0
            while ($i -lt $tokens.Count) {
                $t = $tokens[$i]
                if ($t -eq '-t') { $type = $tokens[$i + 1]; $i += 2; continue }
                if ($t.StartsWith('-')) { $i += 2; continue }          # -ide 2m and the like
                $files += (Join-Path $exo ($t -replace '^\.\\', '')); $i++
            }
            $mounts += @{ Drive = $drive; Files = $files; Type = $type }
        }
        # A zip as a drive (MOUNT e "...zip"): only the built-in Windows uses these
        if ($section -eq 'autoexec' -and $l -match '^mount\s+([a-fh-z])\s+"?([^"]+?\.zip)"?\s*$') {
            $zips += @{ Drive = $Matches[1].ToUpper(); File = (Join-Path $exo ($Matches[2] -replace '^\.\\', '')) }
        }
    }
    if (-not $baseOk) { return @{ Why = "doesn't boot eXo's Windows 98 (W98-C.vhd) in DOSBox-X" } }
    foreach ($m in $mounts) { foreach ($f in $m.Files) {
        if (-not (Test-Path -LiteralPath $f)) { return @{ Why = "not installed yet ($(Split-Path $f -Leaf) missing)"; Missing = $true } } } }
    return @{ Cycles = $cycles; Mounts = $mounts; Zips = @($zips | Where-Object { Test-Path -LiteralPath $_.File }) }
}

# ---- Reading eXo's game disk (a FAT VHD), for Rust-DOS's built-in Windows ----
class FatEntry { [string] $Name; [string] $Short; [bool] $Dir; [uint32] $Cluster; [uint32] $Size }

class VhdFat {
    [IO.FileStream] $F; [bool] $Dyn; [uint32[]] $Bat; [long] $Bs; [long] $Bmp
    [long] $Fat; [long] $Data; [long] $RootPos; [int] $RootLen; [uint32] $Root32; [bool] $Fat32; [long] $Csz

    VhdFat([string] $path) {
        $this.F = [IO.File]::Open($path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
        $h = $this.Raw(0, 512)
        if ([Text.Encoding]::ASCII.GetString($h, 0, 8) -eq 'conectix' -and [VhdFat]::BE($h, 16, 8) -ne [uint64]::MaxValue) {
            $this.Dyn = $true
            $dh = $this.Raw([long][VhdFat]::BE($h, 16, 8), 1024)
            $this.Bs = [VhdFat]::BE($dh, 32, 4)
            $n = [int][VhdFat]::BE($dh, 28, 4)
            $t = $this.Raw([long][VhdFat]::BE($dh, 16, 8), $n * 4)
            $this.Bat = New-Object uint32[] $n
            for ($i = 0; $i -lt $n; $i++) { $this.Bat[$i] = [uint32][VhdFat]::BE($t, $i * 4, 4) }
            $this.Bmp = [Math]::Ceiling($this.Bs / 512 / 8 / 512) * 512
        }
        $base = [long][BitConverter]::ToUInt32($this.Read(0, 512), 454) * 512
        $b = $this.Read($base, 512)
        $bps = [BitConverter]::ToUInt16($b, 11)
        $fsz = [long][BitConverter]::ToUInt16($b, 22)
        $this.Fat32 = $fsz -eq 0
        if ($this.Fat32) { $fsz = [BitConverter]::ToUInt32($b, 36); $this.Root32 = [BitConverter]::ToUInt32($b, 44) }
        $this.Csz = $bps * $b[13]
        $this.Fat = $base + [BitConverter]::ToUInt16($b, 14) * $bps
        $this.RootPos = $this.Fat + $b[16] * $fsz * $bps
        $this.RootLen = [BitConverter]::ToUInt16($b, 17) * 32
        $this.Data = $this.RootPos + $this.RootLen
    }
    static [uint64] BE([byte[]] $b, [int] $o, [int] $n) { [uint64] $v = 0; for ($i = 0; $i -lt $n; $i++) { $v = $v * 256 + $b[$o + $i] }; return $v }
    [byte[]] Raw([long] $pos, [int] $n) { $buf = New-Object byte[] $n; $this.F.Position = $pos; [void]$this.F.Read($buf, 0, $n); return $buf }
    [byte[]] Read([long] $pos, [int] $n) {
        if (-not $this.Dyn) { return $this.Raw($pos, $n) }
        $out = New-Object byte[] $n; $done = 0
        while ($done -lt $n) {
            $blk = [Math]::Floor($pos / $this.Bs); $within = $pos - $blk * $this.Bs
            $take = [int][Math]::Min($n - $done, $this.Bs - $within)
            $e = $this.Bat[$blk]
            if ($e -ne [uint32]::MaxValue) { $this.F.Position = [long]$e * 512 + $this.Bmp + $within; [void]$this.F.Read($out, $done, $take) }
            $pos += $take; $done += $take
        }
        return $out
    }
    [uint32] Next([uint32] $c) {
        if ($this.Fat32) { return [BitConverter]::ToUInt32($this.Read($this.Fat + $c * 4, 4), 0) -band 0x0FFFFFFF }
        return [BitConverter]::ToUInt16($this.Read($this.Fat + $c * 2, 2), 0)
    }
    [byte[]] Chain([uint32] $c, [long] $size) {
        $ms = New-Object IO.MemoryStream
        $end = if ($this.Fat32) { 0x0FFFFFF8 } else { 0xFFF8 }
        while ($c -ge 2 -and $c -lt $end -and ($size -lt 0 -or $ms.Length -lt $size)) {
            $ms.Write($this.Read($this.Data + ($c - 2) * $this.Csz, [int]$this.Csz), 0, [int]$this.Csz); $c = $this.Next($c)
        }
        if ($size -ge 0) { $ms.SetLength([Math]::Min($size, $ms.Length)) }
        return $ms.ToArray()
    }
    [FatEntry[]] List([FatEntry] $dir) {
        $raw = if ($dir) { $this.Chain($dir.Cluster, -1) } elseif ($this.Fat32) { $this.Chain($this.Root32, -1) } else { $this.Read($this.RootPos, $this.RootLen) }
        $list = New-Object Collections.Generic.List[FatEntry]; $lfn = ''
        for ($i = 0; $i + 32 -le $raw.Length; $i += 32) {
            if ($raw[$i] -eq 0) { break }
            if ($raw[$i] -eq 0xE5) { $lfn = ''; continue }
            if ($raw[$i + 11] -eq 0x0F) {
                $part = [Text.Encoding]::Unicode.GetString($raw, $i + 1, 10) + [Text.Encoding]::Unicode.GetString($raw, $i + 14, 12) + [Text.Encoding]::Unicode.GetString($raw, $i + 28, 4)
                $lfn = $part.Split([char]0)[0] + $lfn; continue
            }
            $base = [Text.Encoding]::GetEncoding(437).GetString($raw, $i, 8).TrimEnd()
            $ext = [Text.Encoding]::GetEncoding(437).GetString($raw, $i + 8, 3).TrimEnd()
            $short = if ($ext) { "$base.$ext" } else { $base }
            $name = if ($lfn) { $lfn } else { $short }; $lfn = ''
            if ($short -eq '.' -or $short -eq '..' -or ($raw[$i + 11] -band 0x08)) { continue }
            $e = [FatEntry]::new(); $e.Name = $name; $e.Short = $short; $e.Dir = [bool]($raw[$i + 11] -band 0x10)
            $e.Cluster = [BitConverter]::ToUInt16($raw, $i + 26)
            if ($this.Fat32) { $e.Cluster += [uint32][BitConverter]::ToUInt16($raw, $i + 20) * 65536 }
            $e.Size = [BitConverter]::ToUInt32($raw, $i + 28)
            $list.Add($e)
        }
        return $list.ToArray()
    }
    # A path like "Windows\Desktop\Hover.lnk" (long or 8.3 names); $null if it isn't there
    [FatEntry] Find([string] $path) {
        $cur = $null
        foreach ($part in ($path.Trim('\') -split '\\' | Where-Object { $_ })) {
            $hit = $this.List($cur) | Where-Object { $_.Name.Trim() -eq $part.Trim() -or $_.Short -eq $part } | Select-Object -First 1
            if (-not $hit) { return $null }
            $cur = $hit
        }
        return $cur
    }
    # The same path in 8.3 names, for the built-in DOS; the path itself if it isn't there
    [string] ShortPath([string] $path) {
        $cur = $null; $out = @()
        foreach ($part in ($path.Trim('\') -split '\\' | Where-Object { $_ })) {
            $hit = $this.List($cur) | Where-Object { $_.Name.Trim() -eq $part.Trim() -or $_.Short -eq $part } | Select-Object -First 1
            if (-not $hit) { return $path }
            $out += $hit.Short; $cur = $hit
        }
        return '\' + ($out -join '\')
    }
    [byte[]] ReadFile([string] $path) { $e = $this.Find($path); if (-not $e -or $e.Dir) { return $null }; return $this.Chain($e.Cluster, $e.Size) }
    [void] CopyTree([FatEntry] $dir, [string] $dest, [string[]] $skip) {
        foreach ($e in $this.List($dir)) {
            $target = Join-Path $dest $e.Name
            if ($skip -contains $e.Name.ToUpper()) { continue }
            if ($e.Dir) { New-Item -ItemType Directory -Force $target | Out-Null; $this.CopyTree($e, $target, @()) }
            else { [IO.File]::WriteAllBytes($target, $this.Chain($e.Cluster, $e.Size)) }
        }
    }
    [void] Close() { $this.F.Dispose() }
}

# A Windows shortcut (.lnk): the program, its folder and its arguments
function Read-Lnk([byte[]] $b) {
    $flags = [BitConverter]::ToUInt32($b, 0x14); $pos = 0x4C; $path = ''; $s = @{}
    if ($flags -band 1) { $pos += 2 + [BitConverter]::ToUInt16($b, $pos) }
    if ($flags -band 2) {
        $size = [BitConverter]::ToUInt32($b, $pos); $off = [BitConverter]::ToUInt32($b, $pos + 16)
        if ($off) { $at = $pos + $off; $endAt = [Array]::IndexOf($b, [byte]0, $at); $path = [Text.Encoding]::Default.GetString($b, $at, $endAt - $at) }
        $pos += $size
    }
    $uni = [bool]($flags -band 0x80)
    foreach ($k in @(@(4, 'name'), @(8, 'rel'), @(16, 'dir'), @(32, 'args'))) {
        if ($flags -band $k[0]) {
            $n = [BitConverter]::ToUInt16($b, $pos); $pos += 2
            $len = if ($uni) { $n * 2 } else { $n }
            $s[$k[1]] = if ($uni) { [Text.Encoding]::Unicode.GetString($b, $pos, $len) } else { [Text.Encoding]::Default.GetString($b, $pos, $len) }
            $pos += $len
        }
    }
    return @{ Path = $path; Dir = $s['dir']; Args = ("$($s['args'])").Trim() }
}

# Which of a game's programs to start (eXo's Windows asks the same when there are several)
function Select-Program([string] $title, [string[]] $labels) {
    Add-Type -AssemblyName System.Drawing
    $f = New-Object Windows.Forms.Form
    $f.Text = "$title - start which?"; $f.StartPosition = 'CenterScreen'; $f.TopMost = $true
    $f.FormBorderStyle = 'FixedDialog'; $f.MinimizeBox = $false; $f.MaximizeBox = $false
    $f.Font = New-Object Drawing.Font('Segoe UI', 11)
    $f.ClientSize = New-Object Drawing.Size(460, (30 * $labels.Count + 12))
    $lb = New-Object Windows.Forms.ListBox
    $lb.Dock = 'Fill'; $lb.IntegralHeight = $false; $lb.ItemHeight = 30; $lb.DrawMode = 'OwnerDrawFixed'
    $lb.Add_DrawItem({ param($s, $e) $e.DrawBackground()
        [Windows.Forms.TextRenderer]::DrawText($e.Graphics, $s.Items[$e.Index], $e.Font, $e.Bounds, $e.ForeColor, [Windows.Forms.TextFormatFlags]::VerticalCenter) })
    $lb.Items.AddRange($labels); $lb.SelectedIndex = 0
    $lb.Add_DoubleClick({ $f.DialogResult = 'OK' })
    $lb.Add_KeyDown({ if ($_.KeyCode -eq 'Enter') { $f.DialogResult = 'OK' } elseif ($_.KeyCode -eq 'Escape') { $f.DialogResult = 'Cancel' } })
    $f.Controls.Add($lb)
    if ($f.ShowDialog() -eq 'OK') { return $lb.SelectedIndex }
    return -1
}

# The game in Rust-DOS's own (built-in) Windows instead of booting Windows 98. It all comes
# from eXo's game disk (D:): the shortcut eXo's Windows starts, the game's registry keys, and
# the files eXo copies onto C: first. Returns the profile's name, '' when no program was
# picked, or $null when the game can't be started this way (it then boots Windows 98).
function New-BuiltinProfile([string] $name, $g, [string[]] $own, [string] $pick, [string] $runPath) {
    $d = $g.Mounts | Where-Object { $_.Drive -eq 'D' -and $_.Files[0] -match '\.vhd$' } | Select-Object -First 1
    if (-not $d) { return $null }
    $vhd = $d.Files[0]
    $slug = (Get-Slug $name) + '-win'
    $cache = Join-Path $Kit "cache\$slug"; $cDrive = Join-Path $cache 'C'
    $fat = [VhdFat]::new($vhd)
    try {
        # The programs on eXo's game desktop (a .vbs there opens a shortcut of its own)
        $progs = @(); $regs = @('Reg.reg', 'changes.reg')
        $desk = $fat.Find('Windows\Desktop')
        if ($desk) { foreach ($e in ($fat.List($desk) | Sort-Object Name)) {
            $label = [IO.Path]::GetFileNameWithoutExtension($e.Name)
            if ($e.Name -match '\.lnk$') { $progs += @{ Label = $label; Lnk = (Read-Lnk $fat.Chain($e.Cluster, $e.Size)) } }
            elseif ($e.Name -match '\.vbs$') {
                $vbs = [Text.Encoding]::Default.GetString($fat.Chain($e.Cluster, $e.Size))
                foreach ($m in [regex]::Matches($vbs, '(?i)regedit\s+/s\s+D:\\([^"\s]+\.reg)')) { $regs += $m.Groups[1].Value }
                $m = [regex]::Match($vbs, '(?i)D:\\([^"]+\.lnk)')
                if ($m.Success) { $b = $fat.ReadFile($m.Groups[1].Value); if ($b) { $progs += @{ Label = $label; Lnk = (Read-Lnk $b) } } }
            }
        } }
        $progs = @($progs | Where-Object { $_.Lnk.Path -match '^[A-Za-z]:\\' })
        if (-not $progs) { return $null }
        $p = $null
        if ($pick) { $p = $progs | Where-Object { $_.Label -eq $pick } | Select-Object -First 1 }
        if (-not $p -and ($progs.Count -eq 1 -or $NoLaunch)) { $p = $progs[0] }
        if (-not $p) {
            $i = Select-Program $name @($progs | ForEach-Object { $_.Label })
            if ($i -lt 0) { return '' }
            $p = $progs[$i]
        }

        # The game's registry keys, as eXo's Windows imports them. Only before the first start:
        # after that the game's own registry (in its saves) has them, with its changes.
        $regText = ''
        foreach ($r in ($regs | Select-Object -Unique)) {
            $b = $fat.ReadFile($r)
            if ($b) { $regText += "`r`n" + ([Text.Encoding]::Default.GetString($b) -replace '^\s*REGEDIT4\s*', '') }
        }
        $regFile = Join-Path $RustDos "games\$slug.reg"
        if (-not (Test-Path -LiteralPath (Join-Path $RustDos "saves\$slug\C\REGISTRY.REG")) -and $regText.Trim()) {
            [IO.File]::WriteAllText($regFile, "REGEDIT4`r`n$regText", [Text.Encoding]::Default)
        } elseif (Test-Path -LiteralPath $regFile) { Remove-Item -LiteralPath $regFile }

        # What eXo's Windows copies onto C: before the game starts (its Windows folder's files,
        # and what its setup put on C:), made once per game disk
        $stamp = Join-Path $cache 'disk.txt'
        $disk = "$vhd $((Get-Item -LiteralPath $vhd).LastWriteTimeUtc.Ticks)"
        if (-not (Test-Path -LiteralPath $stamp) -or [IO.File]::ReadAllText($stamp) -ne $disk) {
            if (Test-Path -LiteralPath $cache) { Remove-Item -LiteralPath $cache -Recurse -Force }
            New-Item -ItemType Directory -Force (Join-Path $cDrive 'WINDOWS\TEMP') | Out-Null
            $w = $fat.Find('Windows')
            if ($w) { $fat.CopyTree($w, (Join-Path $cDrive 'WINDOWS'), @('DESKTOP', 'START MENU', 'RECENT', 'TEMP', 'APPLOG')) }
            $c = $fat.Find('Changes')
            if ($c) { $fat.CopyTree($c, $cDrive, @()) }
            Remove-Item -LiteralPath (Join-Path $cDrive 'WINDOWS\APPLOG') -Recurse -Force -ErrorAction SilentlyContinue
            [IO.File]::WriteAllText($stamp, $disk)
        }
        # (Until 2026-12-07 an empty DSOUND.VXD stand-in went here for LucasArts launchers;
        # Rust-DOS 1.10.1 has DSOUND.VXD in the built-in Windows itself, #3442.)

        # eXo's desktop colours and size for the game (Hover wants 256 colours, say)
        $emu = @('machine=svga_voodoo3', 'cpu=pentium_ii', 'win32_version=98se')
        if ($regText -match '"BitsPerPixel"="(\d+)"') { $emu += "win32_depth=$($Matches[1])" }
        if ($regText -match '"Resolution"="(\d+),(\d+)"' -and "$($Matches[1])x$($Matches[2])" -ne '640x480') { $emu += "win32_desktop=$($Matches[1])x$($Matches[2])" }
        $sys = Join-Path $cDrive 'WINDOWS\SYSTEM'
        if (Get-ChildItem -LiteralPath $sys -Filter *.dll -ErrorAction SilentlyContinue) { $emu += "win32_dlls=$sys" }
        $emu += $own

        $drives = @("C=`"$cDrive`"", "D=`"$vhd`"")
        foreach ($m in $g.Mounts) {
            if ($m.Drive -eq 'D') { continue }
            $type = if ($m.Type -in 'cdrom', 'iso') { ' cdrom' } else { '' }
            $drives += "$($m.Drive)=" + (($m.Files | ForEach-Object { "`"$_`"" }) -join ' ') + $type
        }
        foreach ($z in $g.Zips) { if ($drives -notmatch "^$($z.Drive)=") { $drives += "$($z.Drive)=`"$($z.File)`"" } }

        # Start it from its folder, by the 8.3 names the built-in DOS uses
        $lnk = $p.Lnk
        # games.txt "run=": start this program instead of the shortcut's (Worms 2's CD menu hangs)
        if ($runPath) { $lnk = @{ Path = $runPath; Dir = (Split-Path $runPath -Parent); Args = '' } }
        $dir =if ($lnk.Dir) { $lnk.Dir.TrimEnd('\') } else { Split-Path $lnk.Path -Parent }
        $dosDir = if ($dir.Substring(0, 1) -eq 'D') { 'D:' + $fat.ShortPath($dir.Substring(2)) } else { $dir }
        $dosExe = if ($lnk.Path.Substring(0, 1) -eq 'D') { 'D:' + $fat.ShortPath($lnk.Path.Substring(2)) } else { $lnk.Path }
        $q = { param($s) if ($s -match ' ') { "`"$s`"" } else { $s } }
        $run = if ((Split-Path $dosExe -Parent) -eq $dosDir) { Split-Path $dosExe -Leaf } else { & $q $dosExe }
        $auto = @('SET TEMP=C:\WINDOWS\TEMP', $dosDir.Substring(0, 2), "CD $(& $q $dosDir.Substring(2))", "$run $($lnk.Args)".Trim())
        if (Test-CloseOnExit) { $auto += 'EXIT' }     # Rust-DOS closes when the game ends

        $lines = @("# Made by the $Marker from eXo's game disk each time the game starts - edit games.txt instead.",
                   '[game]', "name=$name (built-in Windows)", 'windows=builtin', 'overlay=true', '',
                   '[emulator]') + $emu + @('', '[sound]', 'sbtype=sb16', '', '[drives]') + $drives + @('', '[autoexec]') + $auto
        Write-Conf (Join-Path $RustDos "games\$slug.conf") ($lines -join "`n")
        return $slug
    } finally { $fat.Close() }
}

function Get-Slug([string] $name) { 'exo-' + (($name.ToLower() -replace '[^a-z0-9]+', '-').Trim('-')) }

# games.txt: one eXo game name per line, optionally "| key=value; key=value" for Rust-DOS settings
function Read-GamesList([string] $file = 'games.txt') {
    $list = [ordered]@{}
    $all = $false; $skip = @{}
    foreach ($l in Get-Content (Join-Path $Kit $file)) {
        $l = $l.Trim(); if (-not $l -or $l.StartsWith('#')) { continue }
        if ($l -eq '*') { $all = $true; continue }
        if ($l.StartsWith('-')) { $skip[$l.Substring(1).Trim()] = $true; continue }
        $name, $extra = $l -split '\|', 2
        $list[$name.Trim()] = if ($extra) { ($extra -split ';' | ForEach-Object { $_.Trim() } | Where-Object { $_ }) -join "`n" } else { '' }
    }
    return @{ All = $all; Skip = $skip; Named = $list }
}

# Should this game start in Rust-DOS? -Name never; otherwise named games, or every
# game with *. (Rust-DOS also needs the game's DOSBox-X Play.conf to boot eXo's
# Windows 98, which the callers check.)
function Test-Wanted($games, [string] $name) {
    if ($games.Skip.ContainsKey($name)) { return $false }
    return ($games.All -or $games.Named.Contains($name))
}

function Get-IniValue([string] $key) {
    foreach ($l in Get-Content (Join-Path $Kit 'kit.ini')) {
        if ($l -match "^\s*$key\s*=\s*(.+?)\s*$") { return $Matches[1] }
    }
}

# kit.ini exoin= / exodosin= / exowin3xin=: rustdos (the games list decides) or exo (the whole
# collection eXo's way, hooks left in place; dosbox is the old word for it). Windows 98 Game Launcher's
# "Play in Rust-DOS" (EXOKIT_RUSTDOS=1) goes past it for one start.
function Test-CollExoWay([string] $key) {
    if ($env:EXOKIT_RUSTDOS -eq '1') { return $false }
    return @('exo', 'dosbox') -contains "$(Get-IniValue $key)".ToLower()
}

# kit.ini closeonexit= (default true): Rust-DOS closes when the game ends, instead of showing
# the DOS prompt. The built-in Windows comes back to the prompt only when the game's program and
# the programs it started have ended, so a launcher that starts the game doesn't close it early.
function Test-CloseOnExit {
    $v = Get-IniValue 'closeonexit'
    return -not ($v -and $v -match '^(false|no|off|0)$')
}

# EXIT at the end of a profile's [autoexec] (exit= in its [launch], when it has one), or not
function Set-ConfExit([string] $file, [bool] $on) {
    if (-not (Test-Path -LiteralPath $file)) { return }
    $bytes = [IO.File]::ReadAllBytes($file)
    $text = [IO.File]::ReadAllText($file)
    $nl = if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
    $lines = [Collections.Generic.List[string]]::new([string[]]($text -split "`r?`n"))
    $launch = -1; $auto = -1; $autoEnd = $lines.Count; $launchEnd = $lines.Count; $sec = ''
    for ($i = 0; $i -lt $lines.Count; $i++) {
        if ($lines[$i] -match '^\s*\[(\w+)\]\s*$') {
            if ($sec -eq 'autoexec') { $autoEnd = $i }
            if ($sec -eq 'launch') { $launchEnd = $i }
            $sec = $Matches[1].ToLower()
            if ($sec -eq 'autoexec') { $auto = $i }
            if ($sec -eq 'launch') { $launch = $i }
        }
    }
    $before = $lines -join $nl
    if ($launch -ge 0) {
        $want = "exit=$($on.ToString().ToLower())"
        $at = -1
        for ($i = $launch + 1; $i -lt $launchEnd; $i++) { if ($lines[$i] -match '^\s*exit\s*=') { $at = $i } }
        if ($at -ge 0) { $lines[$at] = $want } else { $lines.Insert($launch + 1, $want) }
    } elseif ($auto -ge 0) {
        $last = -1
        for ($i = $auto + 1; $i -lt $autoEnd; $i++) { if ($lines[$i].Trim()) { $last = $i } }
        $has = $last -ge 0 -and $lines[$last] -match '^\s*exit\s*$'
        if ($on -and -not $has) { $lines.Insert($(if ($last -ge 0) { $last + 1 } else { $auto + 1 }), 'EXIT') }
        if (-not $on -and $has) { $lines.RemoveAt($last) }
    } else { return }
    $after = $lines -join $nl
    if ($after -ne $before) {
        $bom = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
        [IO.File]::WriteAllText($file, $after, (New-Object System.Text.UTF8Encoding($bom)))
    }
}

# ------------------------------------------------------------------ play ----
# play-log.txt: why each live start went where it went (kept to the last 200 lines)
function Write-PlayLog([string] $what) {
    if ($NoLaunch) { return }
    try {
        $f = Join-Path $Kit 'play-log.txt'
        $old = @(if (Test-Path -LiteralPath $f) { Get-Content -LiteralPath $f -Tail 199 })
        $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $(Split-Path $GameFolder -Leaf)  $what  (keys: $([System.Windows.Forms.Control]::ModifierKeys))"
        Set-Content -LiteralPath $f -Value ($old + $line) -Encoding UTF8
    } catch { }
}

if ($Command -eq 'play') {
    try {
        Add-Type -AssemblyName System.Windows.Forms
        if (-not $NoLaunch -and [System.Windows.Forms.Control]::ModifierKeys -band [System.Windows.Forms.Keys]::Shift) { Write-PlayLog 'Shift held: eXo''s way'; exit 1 }
        if (-not $NoLaunch -and $env:EXOKIT_EXOWAY -eq '1') { Write-PlayLog 'started from a desktop without Rust-DOS: eXo''s way'; exit 1 }
        if (-not $NoLaunch -and (Test-CollExoWay 'exoin')) { Write-PlayLog 'eXoWin9x set to eXo''s way (kit.ini exoin=exo)'; exit 1 }
        if (-not (Test-Path -LiteralPath $Exe)) { Write-PlayLog 'rust-dos.exe missing: eXo''s way'; exit 1 }
        $name = Split-Path $GameFolder -Leaf
        if ($name -eq '.') { $name = Split-Path (Split-Path $GameFolder -Parent) -Leaf; $GameFolder = Split-Path $GameFolder -Parent }
        $games = Read-GamesList
        $exo = Get-ExoFolder
        # EXOKIT_RUSTDOS=1: Windows 98 Game Launcher's "Play in Rust-DOS", for this start, whatever games.txt says
        if ($env:EXOKIT_RUSTDOS -ne '1' -and -not (Test-Wanted $games $name)) { Write-PlayLog "not in games.txt as '$name': eXo's way"; exit 1 }
        $g = Read-PlayConf $GameFolder $exo
        if ($g.Missing) { Write-PlayLog "$($g.Why): install"; exit 2 }     # the hook installs it eXo's way, then asks again
        if ($g.Why) { Write-PlayLog "$($g.Why): eXo's way"; exit 1 }

        # games.txt settings: "shortcut=..." and "run=..." are the kit's, the rest Rust-DOS's
        # ("builtin" and "win98" from when there was a Windows 98 mode are ignored)
        $own = @(); $pick = $null; $runPath = $null
        if ($games.Named.Contains($name) -and $games.Named[$name]) {
            foreach ($s in ($games.Named[$name] -split "`n")) {
                if ($s -eq 'builtin' -or $s -eq 'win98') { continue }
                elseif ($s -match '^shortcut\s*=\s*(.+)$') { $pick = $Matches[1].Trim() }
                elseif ($s -match '^run\s*=\s*(.+)$') { $runPath = $Matches[1].Trim() }
                else { $own += $s }
            }
        }
        $slugW = New-BuiltinProfile $name $g $own $pick $runPath
        if ($slugW -eq '') { exit 0 }      # no program picked: start nothing
        if (-not $slugW) { Write-PlayLog "no program found for the built-in Windows: eXo's way"; exit 1 }
        Write-PlayLog "Rust-DOS, built-in Windows ($slugW)"
        if (-not $NoLaunch) { Start-Process -FilePath $Exe -ArgumentList '--game', $slugW -WorkingDirectory $RustDos -Wait }
        exit 0
    } catch {
        [IO.File]::WriteAllText((Join-Path $Kit 'last-error.txt'), "$name`r`n$_`r`n$($_.ScriptStackTrace)")
        Write-PlayLog "error (last-error.txt): eXo's way"
        exit 1
    }
}

# ---------------------------------------------------------------- eXoDOS ----
# eXoDOS games are DOS games: Rust-DOS imports eXo's dosbox.conf (its --import knows
# eXoDOS's layout) into a profile the first time, and plays that profile from then on.
$DosMap = Join-Path $Kit 'dos-profiles.txt'    # lines "<eXoDOS game folder>=<Rust-DOS profile>"

function Read-DosMap {
    $m = @{}
    if (Test-Path -LiteralPath $DosMap) {
        foreach ($l in Get-Content -LiteralPath $DosMap) { $k, $v = $l -split '=', 2; if ($v) { $m[$k.Trim()] = $v.Trim() } }
    }
    return $m
}

# eXo's name for the game in an !dos folder: its launch .bat's name, such as "DOOM (1993)"
function Get-DosName([string] $dir) {
    $b = Get-ChildItem -LiteralPath $dir -Filter '*).bat' -File | Select-Object -First 1
    if ($b) { return $b.BaseName } else { return (Split-Path $dir -Leaf) }
}

# dos-games.txt names a game by eXo's name or by its folder (DOOM)
function Test-DosWanted($games, [string] $dir) {
    $folder = Split-Path $dir -Leaf
    if ($games.Skip.ContainsKey($folder)) { return $false }
    if ($games.Named.Contains($folder) -or ($games.All -and $games.Skip.Count -eq 0)) { return $true }
    return (Test-Wanted $games (Get-DosName $dir))
}

# Rust-DOS's --import of a dosbox.conf: returns the new profile's file name in games\.
# The import also starts the game, so it runs paused (--deterministic with the debug server)
# and is quit at once: the profile gets fixed before the game's first start.
function Invoke-PausedImport([string] $conf) {
    $gamesDir = Join-Path $RustDos 'games'
    $l = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0); $l.Start(); $port = $l.LocalEndpoint.Port; $l.Stop()
    $before = @(Get-ChildItem -LiteralPath $gamesDir -Filter *.conf -Name)
    $p = Start-Process -FilePath $Exe -WorkingDirectory $RustDos -PassThru -ArgumentList '--import', "`"$conf`"",
             '--hidden', '--mute', '--deterministic', '--debug-server', "127.0.0.1:$port"
    $new = $null
    for ($i = 0; $i -lt 300 -and -not $new -and -not $p.HasExited; $i++) {
        Start-Sleep -Milliseconds 100
        $new = Get-ChildItem -LiteralPath $gamesDir -Filter *.conf -Name | Where-Object { $before -notcontains $_ } | Select-Object -First 1
    }
    for ($i = 0; $i -lt 50 -and -not $p.HasExited; $i++) {
        try { Invoke-RestMethod -Method Post "http://127.0.0.1:$port/api/control/quit" -TimeoutSec 2 | Out-Null; break }
        catch { Start-Sleep -Milliseconds 100 }
    }
    if (-not $p.WaitForExit(15000)) { $p.Kill() }
    if (-not $new) { throw "Rust-DOS's import of $conf made no profile" }
    Start-Sleep -Milliseconds 200
    return $new
}

if ($Command -eq 'dosplay') {
    try {
        Add-Type -AssemblyName System.Windows.Forms
        if (-not $NoLaunch -and [System.Windows.Forms.Control]::ModifierKeys -band [System.Windows.Forms.Keys]::Shift) { exit 1 }
        if (-not $NoLaunch -and $env:EXOKIT_EXOWAY -eq '1') { exit 1 }     # started from a desktop without Rust-DOS
        if (-not $NoLaunch -and (Test-CollExoWay 'exodosin')) { exit 1 }     # all eXoDOS games eXo's way
        if (-not (Test-Path -LiteralPath $Exe)) { exit 1 }
        $dir = (Resolve-Path -LiteralPath $GameFolder).Path.TrimEnd('\')
        $folder = Split-Path $dir -Leaf
        $name = Get-DosName $dir
        $conf = Join-Path $dir 'dosbox.conf'
        if (-not (Test-Path -LiteralPath $conf)) { exit 1 }
        if ($env:EXOKIT_RUSTDOS -ne '1' -and -not (Test-DosWanted (Read-GamesList 'dos-games.txt') $dir)) { exit 1 }
        $gamesDir = Join-Path $RustDos 'games'
        $test = if ($Hidden) { @('--hidden', '--mute') } else { @() }
        $prof = (Read-DosMap)[$folder]
        if ($prof -and (Test-Path -LiteralPath (Join-Path $gamesDir "$prof.conf"))) {
            if (-not $NoLaunch) {
                Set-ConfExit (Join-Path $gamesDir "$prof.conf") (Test-CloseOnExit)
                Start-Process -FilePath $Exe -ArgumentList (@('--game', $prof) + $test) -WorkingDirectory $RustDos -Wait
            }
            exit 0
        }
        if ($NoLaunch) { exit 0 }

        # The first time: Rust-DOS makes the profile from eXo's dosbox.conf, fixed before the game starts
        $new = Invoke-PausedImport $conf
        $prof = [IO.Path]::GetFileNameWithoutExtension($new)
        $f = Join-Path $gamesDir $new
        $t = [IO.File]::ReadAllText($f)
        # eXo's name in Rust-DOS's Games list (the import names it after the folder)
        $t = ([regex]'(?m)^name=.*$').Replace($t, "name=$name", 1)
        # eXo's cycles=max becomes Rust-DOS's auto: at max, games that time themselves by
        # the timer can stutter (Jungle Jack); auto speeds up for loading by itself
        $t = ([regex]'(?m)^cycles=max\s*$').Replace($t, 'cycles=auto')
        # eXo's 3dfx games have voodoo=true in dosbox.conf, which Rust-DOS's import (1.10.0) leaves out:
        # give the profile the Voodoo when the game also has 3dfx files (GTA's 3DFX version needs it)
        $exoConf = [IO.File]::ReadAllText($conf)
        $gameDir = Join-Path (Split-Path (Split-Path $dir)) $folder
        if ($exoConf -match '(?m)^\s*voodoo\s*=\s*true' -and $t -notmatch '(?m)^voodoo=' -and (Test-Path -LiteralPath $gameDir) -and
            (Get-ChildItem -LiteralPath $gameDir -Recurse -File -Depth 4 -ErrorAction SilentlyContinue |
                Where-Object { $_.Name -match '^glide.*\.(ovl|dll)$|3dfx' } | Select-Object -First 1)) {
            $t = ([regex]'(?m)^\[emulator\]\s*$').Replace($t, "[emulator]`r`nvoodoo=true", 1)
        }
        [IO.File]::WriteAllText($f, $t, $Utf8)
        [IO.File]::AppendAllText($DosMap, "$folder=$prof`r`n", $Utf8)
        Set-ConfExit $f (Test-CloseOnExit)
        Start-Process -FilePath $Exe -ArgumentList (@('--game', $prof) + $test) -WorkingDirectory $RustDos -Wait
        exit 0
    } catch {
        [IO.File]::WriteAllText((Join-Path $Kit 'last-error.txt'), "$GameFolder`r`n$_`r`n$($_.ScriptStackTrace)")
        exit 1
    }
}

if ($Command -eq 'dosapply') {
    $exo = Get-IniValue 'exodos'
    if (-not $exo) { throw 'Set exodos= in kit.ini to your eXoDOS "eXo" folder' }
    $root = Join-Path $exo 'eXoDOS\!dos'
    if (-not (Test-Path -LiteralPath $root)) { throw "Not an eXoDOS eXo folder: $exo (check exodos= in kit.ini)" }
    $games = Read-GamesList 'dos-games.txt'
    $kitPs = Join-Path $Kit 'kit.ps1'
    # eXo's launch.bat runs this instead of DOSBox, in eXo's folder, with %dosbox% and %var% set.
    # Its fallback starts DOSBox the way launch.bat would have.
    $hook = "@echo off`r`n" +
            "rem $Marker`: this eXoDOS game plays in Rust-DOS (hold Shift at launch for DOSBox).`r`n" +
            "rem dos-games.txt in $Kit decides which games; run 2 Apply DOS games list.bat after changing it.`r`n" +
            "powershell -NoProfile -ExecutionPolicy Bypass -File `"$kitPs`" dosplay `"%~dp0.`"`r`n" +
            "if not errorlevel 1 goto :eof`r`n" +
            "if exist `"%~dp0exception-exo.bat`" (call `"%~dp0exception-exo.bat`"& goto :eof)`r`n" +
            "cls`r`n" +
            "SET SDL_WINDOWS_DPI_SCALING=0`r`n" +
            "`".\emulators\dosbox\%dosbox%`" -conf `"%var%\dosbox.conf`" -conf `".\emulators\dosbox\options.conf`" -nomenu -noconsole`r`n" +
            "if exist stdout.txt del stdout.txt`r`n" +
            "if exist stderr.txt del stderr.txt`r`n" +
            "if exist glide.* del glide.*`r`n" +
            "if exist .\eXoDOS\CWSDPMI.swp del .\eXoDOS\CWSDPMI.swp`r`n"
    $checkNames = ($games.Named.Count + $games.Skip.Count) -gt 0
    $on = 0; $installed = 0; $added = 0; $off = @(); $seen = @{}; $menus = 0
    $all = @(Get-ChildItem -LiteralPath $root -Directory | Where-Object { -not $_.Name.StartsWith('!') }); $i = 0
    if ($GameFolder) { $all = @(Get-Item -LiteralPath $GameFolder) }   # one game (Windows 98 Game Launcher's Properties)
    foreach ($dir in $all) {
        $i++; Say-Progress $i $all.Count
        $seen[$dir.Name] = $true
        if ($checkNames) { $seen[(Get-DosName $dir.FullName)] = $true }
        $exc = Join-Path $dir.FullName 'exception.bat'
        $orig = Join-Path $dir.FullName 'exception-exo.bat'
        $hooked = (Test-Path -LiteralPath $exc) -and ([IO.File]::ReadAllText($exc).Contains($Marker))
        $want = (Test-Path -LiteralPath (Join-Path $dir.FullName 'dosbox.conf')) -and (Test-DosWanted $games $dir.FullName)
        # A game with eXo's own exception.bat (a menu: EGA or CGA, 86Box, ScummVM...) stays eXo's
        # unless dos-games.txt names it
        $ownExc = (Test-Path -LiteralPath $orig) -or ((Test-Path -LiteralPath $exc) -and -not $hooked)
        if ($want -and $ownExc -and -not ($games.Named.Contains($dir.Name) -or ($checkNames -and $games.Named.Contains((Get-DosName $dir.FullName))))) {
            $want = $false; $menus++
        }
        if ($want) {
            if (-not $hooked) {
                # eXo's own exception.bat is kept for Shift and for the fallback
                if (Test-Path -LiteralPath $exc) { Move-Item -LiteralPath $exc -Destination $orig -Force }
                $added++
            }
            if (-not $hooked -or [IO.File]::ReadAllText($exc) -ne $hook) { [IO.File]::WriteAllText($exc, $hook, $Utf8) }
            $on++
            if (Test-Path -LiteralPath (Join-Path $exo "eXoDOS\$($dir.Name)")) { $installed++ }
        } elseif ($hooked) {
            Remove-Item -LiteralPath $exc
            if (Test-Path -LiteralPath $orig) { Move-Item -LiteralPath $orig -Destination $exc }
            $off += $dir.Name
        }
    }
    foreach ($n in @($games.Named.Keys) + @($games.Skip.Keys)) {
        if (-not $GameFolder -and -not $seen[$n]) { Say "$n : no such game in eXoDOS (check the name in dos-games.txt)" Yellow }
    }
    if ($GameFolder) {
        if ($menus) { Say "It has eXo's own start menu (EGA or CGA, 86Box, ScummVM...), so it stays eXo's unless dos-games.txt names it." }
        Say-OneGame $all[0].Name $on; exit 0
    }
    if ($off.Count -le 20) { foreach ($n in $off) { Say "$n : back to DOSBox" } }
    Say ''
    if ($menus) { Say "$menus games with eXo's own start menu (EGA or CGA, 86Box, ScummVM...) stay eXo's; name one in dos-games.txt to switch it too." }
    Say ("{0} eXoDOS games start in Rust-DOS ({1} installed now; the rest will when installed). {2} newly switched on, {3} switched off." -f $on, $installed, $added, $off.Count) Cyan
    exit 0
}

# -------------------------------------------------------------- eXoWin3x ----
# Each installed eXoWin3x game is a whole C: drive with Windows 3.1 on it (eXo\eXoWin3x\<folder>),
# started by DOSBox from the game's dosbox.conf. Rust-DOS imports that dosbox.conf into a profile
# the first time, as for eXoDOS. eXoWin3x has no exception.bat, so the kit's hook goes into the
# game's own launch .bat (!win3x\<folder>\<name>.bat), between these two lines:
$W3Begin = "rem $Marker`: this game plays in Rust-DOS (hold Shift at launch for eXo's DOSBox)."
$W3End   = "rem end of $Marker"
$W3Map   = Join-Path $Kit 'w3-profiles.txt'    # lines "<eXoWin3x game folder>=<Rust-DOS profile>"
$Latin1  = [Text.Encoding]::GetEncoding(28591)  # reads and writes eXo's .bat files byte for byte

if ($Command -eq 'w3play') {
    try {
        Add-Type -AssemblyName System.Windows.Forms
        if (-not $NoLaunch -and [System.Windows.Forms.Control]::ModifierKeys -band [System.Windows.Forms.Keys]::Shift) { exit 1 }
        if (-not $NoLaunch -and $env:EXOKIT_EXOWAY -eq '1') { exit 1 }     # started from a desktop without Rust-DOS
        if (-not $NoLaunch -and (Test-CollExoWay 'exowin3xin')) { exit 1 }     # all eXoWin3x games eXo's way
        if (-not (Test-Path -LiteralPath $Exe)) { exit 1 }
        $dir = (Resolve-Path -LiteralPath $GameFolder).Path.TrimEnd('\')
        $folder = Split-Path $dir -Leaf
        $conf = Join-Path $dir 'dosbox.conf'
        if (-not (Test-Path -LiteralPath $conf)) { exit 1 }
        if ($env:EXOKIT_RUSTDOS -ne '1' -and -not (Test-DosWanted (Read-GamesList 'win3x-games.txt') $dir)) { exit 1 }
        # Installed = unzipped to eXo\eXoWin3x\<folder>, beside !win3x
        if (-not (Test-Path -LiteralPath (Join-Path (Split-Path (Split-Path $dir -Parent) -Parent) $folder))) { exit 2 }
        $gamesDir = Join-Path $RustDos 'games'
        $map = @{}
        if (Test-Path -LiteralPath $W3Map) {
            foreach ($l in Get-Content -LiteralPath $W3Map) { $k, $v = $l -split '=', 2; if ($v) { $map[$k.Trim()] = $v.Trim() } }
        }
        $prof = $map[$folder]
        if (-not ($prof -and (Test-Path -LiteralPath (Join-Path $gamesDir "$prof.conf")))) {
            # The first time: Rust-DOS imports eXo's dosbox.conf into a profile, fixed before the game starts
            $new = Invoke-PausedImport $conf
            $prof = [IO.Path]::GetFileNameWithoutExtension($new)
            $f = Join-Path $gamesDir $new
            $t = [IO.File]::ReadAllText($f)
            # eXo's name in Rust-DOS's Games list (the import names it after the folder)
            $t = ([regex]'(?m)^name=.*$').Replace($t, "name=$(Get-DosName $dir)", 1)
            # eXo's display card: Windows 3.1 on each game's C: has that card's driver (S3 or ET4000),
            # and the import makes both plain svga, where Windows quits at once
            $m = [regex]::Match([IO.File]::ReadAllText($conf), '(?m)^\s*machine\s*=\s*(svga_s3|svga_et4000)\b')
            if ($m.Success) { $t = ([regex]'(?m)^machine=.*$').Replace($t, "machine=$($m.Groups[1].Value)", 1) }
            # eXo's cycles=max becomes Rust-DOS's auto, as for eXoDOS games
            $t = ([regex]'(?m)^cycles=max\s*$').Replace($t, 'cycles=auto')
            [IO.File]::WriteAllText($f, $t, $Utf8)
            [IO.File]::AppendAllText($W3Map, "$folder=$prof`r`n", $Utf8)
        }
        if (-not $NoLaunch) {
            $test = if ($Hidden) { @('--hidden', '--mute') } else { @() }
            Set-ConfExit (Join-Path $gamesDir "$prof.conf") (Test-CloseOnExit)
            Start-Process -FilePath $Exe -ArgumentList (@('--game', $prof) + $test) -WorkingDirectory $RustDos -Wait
        }
        exit 0
    } catch {
        [IO.File]::WriteAllText((Join-Path $Kit 'last-error.txt'), "$GameFolder`r`n$_`r`n$($_.ScriptStackTrace)")
        exit 1
    }
}

if ($Command -eq 'w3apply') {
    $exo = Get-IniValue 'exowin3x'
    if (-not $exo) { throw 'Set exowin3x= in kit.ini to your eXoWin3x "eXo" folder' }
    $root = Join-Path $exo 'eXoWin3x\!win3x'
    if (-not (Test-Path -LiteralPath $root)) { throw "Not an eXoWin3x eXo folder: $exo (check exowin3x= in kit.ini)" }
    $games = Read-GamesList 'win3x-games.txt'
    $kitPs = Join-Path $Kit 'kit.ps1'
    $util = '"%~dp0..\..\..\util\setconsole.exe"'
    $play = "powershell -NoProfile -ExecutionPolicy Bypass -File `"$kitPs`" w3play `"%~dp0.`""
    # Goes after the .bat's first line (@echo off). Not installed: eXo's install.bat, then Rust-DOS.
    $block = @($W3Begin,
        "rem win3x-games.txt in $Kit decides which games; run 3 Apply Win3x games list.bat after changing it.",
        "$util /minimize", $play,
        'if not errorlevel 1 goto :eof',
        'if not errorlevel 2 goto rustdos_kit_exo',
        "$util /reset", 'setlocal', 'pushd "%~dp0."', 'call install.bat', 'popd', 'endlocal',
        "$util /minimize", $play,
        'if errorlevel 2 goto :eof',
        'if not errorlevel 1 goto :eof',
        ':rustdos_kit_exo', $W3End) -join "`r`n"
    $checkNames = ($games.Named.Count + $games.Skip.Count) -gt 0
    $on = 0; $installed = 0; $added = 0; $off = @(); $seen = @{}
    $all = @(Get-ChildItem -LiteralPath $root -Directory); $i = 0
    if ($GameFolder) { $all = @(Get-Item -LiteralPath $GameFolder) }   # one game (Windows 98 Game Launcher's Properties)
    foreach ($dir in $all) {
        $i++; Say-Progress $i $all.Count
        $seen[$dir.Name] = $true
        if ($checkNames) { $seen[(Get-DosName $dir.FullName)] = $true }
        $bat = Get-ChildItem -LiteralPath $dir.FullName -Filter '*).bat' -File | Select-Object -First 1
        if (-not $bat) { continue }
        $t = [IO.File]::ReadAllText($bat.FullName, $Latin1)
        # The .bat without the kit's block
        $plain = [regex]::Replace($t, '(?ms)^' + [regex]::Escape($W3Begin) + '.*?^' + [regex]::Escape($W3End) + '\r?\n', '')
        $hooked = $plain -ne $t
        $want = (Test-Path -LiteralPath (Join-Path $dir.FullName 'dosbox.conf')) -and (Test-DosWanted $games $dir.FullName) -and
                ($plain -match '^@echo off[ \t]*\r?\n')
        if ($want) {
            $newT = [regex]::new('^@echo off[ \t]*\r?\n').Replace($plain, [Text.RegularExpressions.MatchEvaluator] { param($m) $m.Value + $block + "`r`n" }, 1)
            if ($newT -ne $t) { [IO.File]::WriteAllText($bat.FullName, $newT, $Latin1) }
            if (-not $hooked) { $added++ }
            $on++
            if (Test-Path -LiteralPath (Join-Path $exo "eXoWin3x\$($dir.Name)")) { $installed++ }
        } elseif ($hooked) {
            [IO.File]::WriteAllText($bat.FullName, $plain, $Latin1)
            $off += $dir.Name
        }
    }
    foreach ($n in @($games.Named.Keys) + @($games.Skip.Keys)) {
        if (-not $GameFolder -and -not $seen[$n]) { Say "$n : no such game in eXoWin3x (check the name in win3x-games.txt)" Yellow }
    }
    if ($GameFolder) { Say-OneGame $all[0].Name $on; exit 0 }
    if ($off.Count -le 20) { foreach ($n in $off) { Say "$n : back to DOSBox" } }
    Say ''
    Say ("{0} eXoWin3x games start in Rust-DOS ({1} installed now; the rest will when installed). {2} newly switched on, {3} switched off." -f $on, $installed, $added, $off.Count) Cyan
    exit 0
}

# ----------------------------------------------------------------- apply ----
if ($Command -eq 'apply') {
    $exo = Get-ExoFolder
    $launchRoot = Join-Path $exo 'eXoWin9x\!win9x'
    if (-not (Test-Path -LiteralPath $launchRoot)) { throw "Not an eXoWin9x eXo folder: $exo (check exo= in kit.ini)" }
    $games = Read-GamesList
    $kitPs = Join-Path $Kit 'kit.ps1'
    $hook = "@echo off`r`n" +
            "rem $Marker`: this game plays in Rust-DOS's built-in Windows (hold Shift at launch for eXo's way).`r`n" +
            "rem games.txt in $Kit decides which games; run 1 Apply games list.bat after changing it.`r`n" +
            "powershell -NoProfile -ExecutionPolicy Bypass -File `"$kitPs`" play `"%~dp0.`"`r`n" +
            "if not errorlevel 1 (set launcher=QUIT& goto :eof)`r`n" +
            "if not errorlevel 2 goto exo`r`n" +
            "rem Not installed yet: install it with eXo's Install.bat, then play it in Rust-DOS.`r`n" +
            "`"%~dp0..\..\..\..\util\setconsole.exe`" /reset`r`n" +
            "setlocal`r`n" +
            "pushd `"%~dp0.`"`r`n" +
            "call Install.bat`r`n" +
            "popd`r`n" +
            "endlocal`r`n" +
            "cd /d `"%~dp0.`"`r`n" +
            "`"%~dp0..\..\..\..\util\setconsole.exe`" /minimize`r`n" +
            "powershell -NoProfile -ExecutionPolicy Bypass -File `"$kitPs`" play `"%~dp0.`"`r`n" +
            "if not errorlevel 1 (set launcher=QUIT& goto :eof)`r`n" +
            ":exo`r`n" +
            "if exist `"%~dp0exception-exo.bat`" call `"%~dp0exception-exo.bat`"`r`n"
    $bootsW98 = '(?im)^\s*imgmount\s+c\s+\S*x98\\W98-C\.vhd\s*$'
    $on = 0; $installed = 0; $added = 0; $off = @(); $seen = @{}

    $all = @(Get-ChildItem -LiteralPath $launchRoot -Directory | Get-ChildItem -Directory); $i = 0
    if ($GameFolder) { $all = @(Get-Item -LiteralPath $GameFolder) }   # one game (Windows 98 Game Launcher's Properties)
    foreach ($dir in $all) {
        $i++; Say-Progress $i $all.Count
        $name = $dir.Name; $seen[$name] = $true
        $exc = Join-Path $dir.FullName 'exception.bat'
        $orig = Join-Path $dir.FullName 'exception-exo.bat'
        $conf = Join-Path $dir.FullName 'Play.conf'
        $hooked = (Test-Path -LiteralPath $exc) -and ([IO.File]::ReadAllText($exc).Contains($Marker))
        $want = (Test-Wanted $games $name) -and (Test-Path -LiteralPath $conf) -and
                ([IO.File]::ReadAllText($conf) -match $bootsW98)
        if ($want) {
            if (-not $hooked) {
                # eXo's own exception.bat (the 86Box/DOSBox-X menu) is kept for Shift and for the fallback
                if (Test-Path -LiteralPath $exc) { Move-Item -LiteralPath $exc -Destination $orig -Force }
                $added++
            }
            if (-not $hooked -or [IO.File]::ReadAllText($exc) -ne $hook) { [IO.File]::WriteAllText($exc, $hook, $Utf8) }
            $on++
            $g = Read-PlayConf $dir.FullName $exo
            if (-not $g.Why) { $installed++ }
            if ($games.Named.Contains($name)) {
                if ($g.Why) { Say "$name : on, but plays eXo's way for now: $($g.Why)" Yellow } else { Say "$name : Rust-DOS" Green }
            }
        } elseif ($hooked) {
            Remove-Item -LiteralPath $exc
            if (Test-Path -LiteralPath $orig) { Move-Item -LiteralPath $orig -Destination $exc }
            $off += $name
        }
    }
    foreach ($n in @($games.Named.Keys) + @($games.Skip.Keys)) {
        if (-not $GameFolder -and -not $seen[$n]) { Say "$n : no such game in eXo (check the name in games.txt)" Yellow }
    }
    if ($GameFolder) { Say-OneGame $all[0].Name $on; exit 0 }
    foreach ($n in $off) { Say "$n : back to eXo's way" }
    Say ''
    Say ("{0} games start in Rust-DOS ({1} installed now; the rest will when installed). {2} newly switched on, {3} switched off." -f $on, $installed, $added, $off.Count) Cyan
}
