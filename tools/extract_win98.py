"""Copy the look and sounds of Windows 98 SE from eXo's Windows 98 disk image
(E:\\rust-dos\\rust-dos\\os\\exo-w98.vhd) into web\\win98 for Game Desktop 98.
Claude, 2026-12-15. The disk image is only read (7-Zip), never changed.

  py -I extract_win98.py [folder with the unpacked Windows files] [--all]
  py -I extract_win98.py --prune

Without a folder it unpacks the image with 7-Zip into a temporary folder.
Only the icons and bitmaps the desktop's code names are kept (--all keeps every
one, to pick a new one; --prune only removes the unused ones from web\\win98).
Writes: icons as .ico (from SHELL32.DLL, EXPLORER.EXE, PIFMGR.DLL ...),
bitmaps as .bmp (the Start button and menu banner in EXPLORER.EXE),
sounds, wallpapers, the shutdown screens, and MS Sans Serif as a web font.
"""

import os
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "web" / "win98"
# eXo's own Windows 98 (read only; the kit's copy of it, os\exo-w98.vhd, is gone since 2026-12-16)
VHD = Path(r"E:\eXoWin9x\95-97\eXo\emulators\dosbox\x98\parent\W98-C.vhd")
SEVENZIP = Path(r"C:\Program Files\7-Zip\7z.exe")

SOUNDS = ["The Microsoft Sound.wav", "LOGOFF.WAV", "DING.WAV", "CHORD.WAV", "CHIMES.WAV",
          "START.WAV", "RECYCLE.WAV", "TADA.WAV", "NOTIFY.WAV"]
WALLPAPERS = ["Black Thatch.bmp", "Blue Rivets.bmp", "Bubbles.bmp", "Carved Stone.bmp", "Circles.bmp",
              "Houndstooth.bmp", "Pinstripe.bmp", "Setup.bmp", "Straw Mat.bmp", "Tiles.bmp",
              "Triangles.bmp", "Waves.bmp"]
ICON_FILES = ["DESK.CPL", "SHELL32.DLL", "EXPLORER.EXE", "PIFMGR.DLL", "MORICONS.DLL", "COOL.DLL", "PROGMAN.EXE",
              "BROWSEUI.DLL", "SHDOCVW.DLL", "SNDVOL32.EXE", "USER.EXE",
              # file types: text, documents, pictures, sound and video
              "NOTEPAD.EXE", "WORDPAD.EXE", "KODAKIMG.EXE", "MPLAYER.EXE", "CDPLAYER.EXE",
              "APPWIZ.CPL",  # Add/Remove Programs
              "JOY.CPL",  # Games Setup (Game Controllers' joystick)
              "MMSYS.CPL",  # Sounds
              "MSCONFIG.EXE",  # System Configuration (the desktop's own startup settings)
              "HHCTRL.OCX"]  # Windows Help: its books, topic pages and toolbar
# eXo's DOSBox, for the "plays in eXo's DOSBox" mark (not from the Windows 98 disk)
DOSBOX_EXE = Path(r"E:\eXoDOS\eXo\emulators\dosbox\DOSBox.exe")


# ------------------------------------------------------- the boot logo

def mrci_block(d, pos):
    """One DoubleSpace ("DS") compressed block (MRCI), as MS-DOS 7 keeps the logo in IO.SYS.
    Bits are read low bit first; the block ends at an offset of 4415 once 8 KB are out."""
    bitpos, out = pos * 8, bytearray()

    def get(n):
        nonlocal bitpos
        v = 0
        for i in range(n):
            v |= ((d[bitpos >> 3] >> (bitpos & 7)) & 1) << i
            bitpos += 1
        return v
    while len(out) < 8192:
        c = get(2)
        if c == 2:                         # first bit 0, then 1: a byte below 128
            out.append(get(7))
            continue
        if c == 1:                         # first bit 1, then 0: a byte of 128 or more
            out.append(get(7) | 0x80)
            continue
        if c == 0:
            off = get(6)
        elif get(1) == 0:
            off = get(8) + 64
        else:
            off = get(12) + 320
            if off == 4415:                # end of a 512-byte sector
                continue
        n = 0
        while get(1) == 0:
            n += 1
        length = (1 << n) + get(n) + 1
        if not 0 < off <= len(out):
            break
        for _ in range(length):
            out.append(out[-off])
    return bytes(out[:8192])


def boot_logo(io_sys):
    """Windows 98's "Starting Windows 98" picture: IO.SYS keeps it in DS blocks."""
    d = io_sys.read_bytes()
    starts, i = [], d.find(b"DS\0\0")
    while i >= 0:
        starts.append(i)
        i = d.find(b"DS\0\0", i + 1)
    bmp = b"".join(mrci_block(d, s + 4) for s in starts)
    if bmp[:2] != b"BM":
        return None
    return bmp[:struct.unpack_from("<I", bmp, 2)[0]]


# ------------------------------------------------------------ PE resources

def pe_resources(data):
    """{type: {name: bytes}} for a 32-bit PE file's resources (first language)."""
    pe = struct.unpack_from("<I", data, 0x3C)[0]
    if data[pe:pe + 4] != b"PE\0\0":
        return None
    nsec = struct.unpack_from("<H", data, pe + 6)[0]
    optsize = struct.unpack_from("<H", data, pe + 20)[0]
    opt = pe + 24
    dirs = opt + (112 if struct.unpack_from("<H", data, opt)[0] == 0x20B else 96)   # PE32+ (64-bit) has a longer header
    rva_rsrc = struct.unpack_from("<I", data, dirs + 2 * 8)[0]
    secs = []
    for i in range(nsec):
        s = pe + 24 + optsize + i * 40
        vsize, va, rawsize, rawptr = struct.unpack_from("<IIII", data, s + 8)
        secs.append((va, max(vsize, rawsize), rawptr))

    def off(rva):
        for va, size, raw in secs:
            if va <= rva < va + size:
                return rva - va + raw
        raise ValueError(hex(rva))
    base = off(rva_rsrc)

    def entries(d):
        named, ids = struct.unpack_from("<HH", data, base + d + 12)
        for i in range(named + ids):
            name, target = struct.unpack_from("<II", data, base + d + 16 + i * 8)
            if name & 0x80000000:
                n = base + (name & 0x7FFFFFFF)
                ln = struct.unpack_from("<H", data, n)[0]
                name = data[n + 2:n + 2 + ln * 2].decode("utf-16le")
            yield name, target

    out = {}
    for typ, t in entries(0):
        for name, n in entries(t & 0x7FFFFFFF):
            for _, leaf in entries(n & 0x7FFFFFFF):
                rva, size = struct.unpack_from("<II", data, base + leaf)
                out.setdefault(typ, {})[name] = data[off(rva):off(rva) + size]
                break
    return out


def ne_resources(data):
    """{type: {name: bytes}} for a 16-bit NE file (PROGMAN.EXE, MORICONS.DLL)."""
    ne = struct.unpack_from("<I", data, 0x3C)[0]
    if data[ne:ne + 2] != b"NE":
        return None
    rtab = ne + struct.unpack_from("<H", data, ne + 0x24)[0]
    shift = struct.unpack_from("<H", data, rtab)[0]
    p = rtab + 2
    out = {}
    while True:
        typ, count = struct.unpack_from("<HH", data, p)
        if typ == 0:
            break
        p += 8
        for _ in range(count):
            offs, ln, _flags, rid = struct.unpack_from("<HHHH", data, p)
            p += 12
            if typ & 0x8000 and rid & 0x8000:
                out.setdefault(typ & 0x7FFF, {})[rid & 0x7FFF] = data[offs << shift:(offs << shift) + (ln << shift)]
    return out


def resources(path):
    data = path.read_bytes()
    return pe_resources(data) or ne_resources(data) or {}


def write_icons(res, prefix, dest):
    icons, groups = res.get(3, {}), res.get(14, {})
    n = 0
    for gid, grp in groups.items():
        _, _, count = struct.unpack_from("<HHH", grp, 0)
        imgs = []
        for i in range(count):
            w, h, colors, _, planes, bpp, size, iid = struct.unpack_from("<BBBBHHIH", grp, 6 + i * 14)
            if iid in icons:
                imgs.append((w, h, colors, planes, bpp, icons[iid]))
        if not imgs:
            continue
        hdr = struct.pack("<HHH", 0, 1, len(imgs))
        offset = 6 + 16 * len(imgs)
        dirs, blobs = b"", b""
        for w, h, colors, planes, bpp, blob in imgs:
            dirs += struct.pack("<BBBBHHII", w, h, colors, 0, planes, bpp, len(blob), offset + len(blobs))
            blobs += blob
        (dest / f"{prefix}-{gid}.ico").write_bytes(hdr + dirs + blobs)
        # One file per size too (the most colours), so a 16 px icon is the drawn 16 px one.
        for size in (16, 32):
            best = [im for im in imgs if (im[0] or 256) == size]
            if best:
                w, h, colors, planes, bpp, blob = max(best, key=lambda im: im[4])
                one = struct.pack("<HHH", 0, 1, 1) + struct.pack("<BBBBHHII", w, h, colors, 0, planes, bpp, len(blob), 22)
                (dest / f"{prefix}-{gid}-{size}.ico").write_bytes(one + blob)
        n += 1
    return n


def prune_icons(dest=None):
    """Keep only the icons the desktop names (web\\*.js|css|html, tauri\\src\\*.rs), every size of each.
    The DLLs have hundreds; to use another one, name it in the code (ICO in app.js) and run this script
    again without --prune, which extracts them all and prunes again."""
    import re
    dest = dest or OUT / "icons"
    root = HERE.parent
    src = "".join(p.read_text(encoding="utf-8", errors="replace")
                  for p in [*(root / "web").glob("*.js"), *(root / "web").glob("*.css"), *(root / "web").glob("*.html"),
                            *(root / "tauri" / "src").glob("*.rs")])
    # every "name-number" in the code, overlapping ones too: "shell32-4", "user-105", "dosbox-dosbox_ico"
    words = set(re.findall(r"(?=([a-z0-9_]+-[a-z0-9_]+))", src.lower()))
    kept = gone = 0
    for f in sorted(dest.glob("*.ico")):
        key = re.sub(r"-(16|32)$", "", f.stem)
        if key.lower() in words:
            kept += 1
        else:
            f.unlink()          # extracted by this script; run it again without --prune to get them back
            gone += 1
    return kept, gone


def prune_bitmaps(dest=None):
    """Keep only the bitmaps the desktop names, by file name ("explorer-143.png"). The .bmp files are
    what the .png ones are made from; the page uses only the .png ones."""
    dest = dest or OUT / "bitmaps"
    root = HERE.parent
    src = "".join(p.read_text(encoding="utf-8", errors="replace")
                  for p in [*(root / "web").glob("*.js"), *(root / "web").glob("*.css"), *(root / "web").glob("*.html"),
                            *(root / "tauri" / "src").glob("*.rs")])
    kept = gone = 0
    for f in sorted(dest.iterdir()):
        if not f.is_file():
            continue
        if f.name in src:
            kept += 1
        else:
            f.unlink()          # extracted by this script; run it again without --prune to get them back
            gone += 1
    return kept, gone


def write_bitmaps(res, prefix, dest):
    n = 0
    for bid, dib in res.get(2, {}).items():
        hsize, = struct.unpack_from("<I", dib, 0)
        if hsize == 12:
            bpp = struct.unpack_from("<H", dib, 10)[0]
            pal = (1 << bpp) * 3 if bpp <= 8 else 0
        else:
            bpp, _, _, _, _, used = struct.unpack_from("<HIIiiI", dib, 14)
            pal = (used or (1 << bpp if bpp <= 8 else 0)) * 4
        filehdr = struct.pack("<2sIHHI", b"BM", 14 + len(dib), 0, 0, 14 + hsize + pal)
        (dest / f"{prefix}-{bid}.bmp").write_bytes(filehdr + dib)
        n += 1
    return n


# --------------------------------------------- BMP -> PNG (magenta clear)

# Welcome to Windows 98: its pictures (.WBM) are BMPs whose first 64 bytes are XORed with a
# 4-byte key, the same in every file; the key comes from what a BMP's first bytes must be.
WELCOME = ["WIN", "LOGO", "MS", "DEFAULT", "TOUR", "TUNEUP", "REGWIZ", "ICW"]


def wbm_to_bmp(b):
    plain = b"BM" + struct.pack("<I", len(b))
    key = bytes(b[i] ^ plain[i] for i in range(4))
    return bytes(c ^ key[i % 4] if i < 64 else c for i, c in enumerate(b))


def write_welcome(files):
    """The Welcome screen's pictures (bright green is see-through)."""
    dest = OUT / "welcome"
    dest.mkdir(exist_ok=True)
    n = 0
    for name in WELCOME:
        if f"{name}.WBM" in files:
            bmp_to_png(wbm_to_bmp(files[f"{name}.WBM"].read_bytes()), dest / f"{name.lower()}.png", key=(0, 255, 0))
            n += 1
    return n


def bmp_to_png(bmp_bytes, png_path, key=(255, 0, 255)):
    """Toolbar strips mark see-through pixels with magenta; PNG keeps them clear."""
    import zlib
    d = bmp_bytes
    off, = struct.unpack_from("<I", d, 10)
    hsize, = struct.unpack_from("<I", d, 14)
    if hsize == 12:
        w, h, _, bpp = struct.unpack_from("<HHHH", d, 18)
        comp, used, palent = 0, 0, 3
    else:
        w, h, _, bpp, comp = struct.unpack_from("<iiHHI", d, 18)
        used, = struct.unpack_from("<I", d, 46)
        palent = 4
    if comp not in (0, 1, 2, 3):
        raise ValueError("compressed bitmap")
    flip = h > 0
    h = abs(h)
    rle = None
    if comp in (1, 2):                      # RLE8 / RLE4: unpack to one index per pixel
        rle = [[0] * w for _ in range(h)]
        x = y = 0
        p = off
        while p + 1 < len(d) and y < h:
            n, v = d[p], d[p + 1]
            p += 2
            if n:
                for k in range(n):
                    if x < w:
                        rle[y][x] = v if comp == 1 else (v >> 4 if k % 2 == 0 else v & 15)
                    x += 1
            elif v == 0:
                x, y = 0, y + 1
            elif v == 1:
                break
            elif v == 2:
                x += d[p]; y += d[p + 1]; p += 2
            else:
                if comp == 1:
                    for k in range(v):
                        if x < w:
                            rle[y][x] = d[p + k]
                        x += 1
                    p += (v + 1) & ~1
                else:
                    for k in range(v):
                        b = d[p + k // 2]
                        if x < w:
                            rle[y][x] = b >> 4 if k % 2 == 0 else b & 15
                        x += 1
                    p += ((v + 3) // 4) * 2
    pal = []
    if bpp <= 8:
        n = used or (1 << bpp)
        p0 = 14 + hsize
        pal = [(d[p0 + i * palent + 2], d[p0 + i * palent + 1], d[p0 + i * palent]) for i in range(n)]
    stride = ((w * bpp + 31) // 32) * 4
    rows = []
    for y in range(h):
        r = off + (h - 1 - y if flip else y) * stride
        out = bytearray()
        for x in range(w):
            if rle is not None:
                idx = rle[h - 1 - y if flip else y][x]
                c = pal[idx] if idx < len(pal) else (0, 0, 0)
            elif bpp == 24:
                b, g, rr = d[r + x * 3], d[r + x * 3 + 1], d[r + x * 3 + 2]
                c = (rr, g, b)
            elif bpp == 32:
                b, g, rr = d[r + x * 4], d[r + x * 4 + 1], d[r + x * 4 + 2]
                c = (rr, g, b)
            elif bpp == 16:
                v, = struct.unpack_from("<H", d, r + x * 2)
                c = ((v >> 10 & 31) * 255 // 31, (v >> 5 & 31) * 255 // 31, (v & 31) * 255 // 31)
            else:
                per = 8 // bpp
                byte = d[r + x // per]
                idx = (byte >> ((per - 1 - x % per) * bpp)) & ((1 << bpp) - 1)
                c = pal[idx] if idx < len(pal) else (0, 0, 0)
            out += bytes(c) + (b"\0" if key and c == key else b"\xff")
        rows.append(b"\0" + bytes(out))

    def chunk(t, data):
        return struct.pack(">I", len(data)) + t + data + struct.pack(">I", zlib.crc32(t + data) & 0xFFFFFFFF)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b"")
    Path(png_path).write_bytes(png)


# ------------------------------------------------------- MS Sans Serif font

def fnt_fonts(path):
    """The FNT bitmap fonts inside a .FON file, as dicts."""
    res = resources(path)
    fonts = []
    for fid, d in sorted(res.get(8, {}).items()):
        ver, = struct.unpack_from("<H", d, 0)
        points, vres, hres, ascent = struct.unpack_from("<HHHH", d, 0x44)
        pix_h, = struct.unpack_from("<H", d, 0x58)
        weight, = struct.unpack_from("<H", d, 0x53)
        first, last = d[0x5F], d[0x60]
        tbl = 0x76 if ver == 0x200 else 0x94
        glyphs = {}
        for i, ch in enumerate(range(first, last + 1)):
            if ver == 0x200:
                w, goff = struct.unpack_from("<HH", d, tbl + i * 4)
            else:
                w, goff = struct.unpack_from("<HI", d, tbl + i * 6)
            cols = (w + 7) // 8
            rows = []
            for y in range(pix_h):
                bits = 0
                for c in range(cols):
                    bits = (bits << 8) | d[goff + c * pix_h + y]
                rows.append((bits, cols * 8))
            glyphs[ch] = (w, rows)
        fonts.append({"points": points, "height": pix_h, "ascent": ascent, "weight": weight, "glyphs": glyphs})
    return fonts


def embolden(fnt):
    """Bold the way Windows 98 does it for MS Sans Serif: each row drawn twice, 1 px apart."""
    g2 = {}
    for ch, (w, rows) in fnt["glyphs"].items():
        # one column wider; each pixel also drawn one to the right
        g2[ch] = (w + 1, [((bits << 1) | bits, nbits + 1) for bits, nbits in rows])
    return {**fnt, "glyphs": g2}


def build_font(fnt, name, out_path, bold=False):
    from fontTools.fontBuilder import FontBuilder
    from fontTools.pens.ttGlyphPen import TTGlyphPen
    upm_px = 128                                 # font units per pixel
    upm = fnt["height"] * upm_px
    asc = fnt["ascent"] * upm_px
    names, metrics, glyfs, cmap = [".notdef"], {".notdef": (upm_px * 4, 0)}, {}, {}
    pen = TTGlyphPen(None)
    glyfs[".notdef"] = pen.glyph()
    for ch, (w, rows) in sorted(fnt["glyphs"].items()):
        u = bytes([ch]).decode("cp1252", errors="ignore")
        if not u:
            continue
        gname = f"g{ch}"
        pen = TTGlyphPen(None)
        for y, (bits, nbits) in enumerate(rows):
            x = 0
            while x < w:
                if bits >> (nbits - 1 - x) & 1:
                    x0 = x
                    while x < w and bits >> (nbits - 1 - x) & 1:
                        x += 1
                    top = asc - y * upm_px
                    pen.moveTo((x0 * upm_px, top))
                    pen.lineTo((x * upm_px, top))
                    pen.lineTo((x * upm_px, top - upm_px))
                    pen.lineTo((x0 * upm_px, top - upm_px))
                    pen.closePath()
                else:
                    x += 1
        glyfs[gname] = pen.glyph()
        names.append(gname)
        metrics[gname] = (w * upm_px, 0)
        cmap[ord(u)] = gname
    fb = FontBuilder(upm, isTTF=True)
    fb.setupGlyphOrder(names)
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyfs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=asc, descent=-(upm - asc))
    fb.setupNameTable({"familyName": name, "styleName": "Bold" if bold else "Regular"})
    fb.setupOS2(sTypoAscender=asc, sTypoDescender=-(upm - asc), usWinAscent=asc, usWinDescent=upm - asc,
                usWeightClass=700 if bold else 400)
    fb.setupPost()
    fb.save(str(out_path))


# -------------------------------------------------------------------- main

def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if "--prune" in sys.argv:
        print("icons kept: %d, removed: %d" % prune_icons())
        print("bitmaps kept: %d, removed: %d" % prune_bitmaps())
        return
    if args:
        src = Path(args[0])
        tmp = None
    else:
        tmp = Path(tempfile.mkdtemp(prefix="win98-"))
        subprocess.run([str(SEVENZIP), "e", "-y", f"-o{tmp}", str(VHD)], check=False, capture_output=True)
        src = tmp
    files = {p.name.upper(): p for p in src.iterdir() if p.is_file()}
    OUT.mkdir(parents=True, exist_ok=True)
    for sub in ("icons", "bitmaps", "sounds", "wallpaper"):
        (OUT / sub).mkdir(exist_ok=True)
    for f in ICON_FILES:
        if f in files:
            res = resources(files[f])
            stem = f.split(".")[0].lower()
            print(f, write_icons(res, stem, OUT / "icons"), "icons,",
                  write_bitmaps(res, stem, OUT / "bitmaps"), "bitmaps")
    for name in SOUNDS:
        if name.upper() in files:
            shutil.copy2(files[name.upper()], OUT / "sounds" / name.lower().replace(" ", "-"))
    for name in WALLPAPERS:
        if name.upper() in files:
            shutil.copy2(files[name.upper()], OUT / "wallpaper" / name)
    for bmp in (OUT / "bitmaps").glob("*.bmp"):
        try:
            # The Display Properties monitor marks see-through pixels with yellow
            key = (255, 255, 0) if bmp.stem in ("desk-1250", "desk-1251") else (255, 0, 255)
            bmp_to_png(bmp.read_bytes(), bmp.with_suffix(".png"), key)
        except (ValueError, IndexError, struct.error) as e:
            print("no png for", bmp.name, e)
    print("Welcome pictures:", write_welcome(files))
    if "IO.SYS" in files:
        logo = boot_logo(files["IO.SYS"])
        if logo:
            (OUT / "starting.bmp").write_bytes(logo)
        print("boot logo:", "starting.bmp" if logo else "not found in IO.SYS")
    if DOSBOX_EXE.exists():
        print("DOSBox icon:", write_icons(resources(DOSBOX_EXE), "dosbox", OUT / "icons"))
    if "--all" not in sys.argv:
        print("icons kept: %d, removed: %d (the ones the desktop doesn't name; --all keeps them)" % prune_icons())
        print("bitmaps kept: %d, removed: %d" % prune_bitmaps())
    if "MARLETT.TTF" in files:
        shutil.copy2(files["MARLETT.TTF"], OUT / "marlett.ttf")
    for name, out in (("LOGOW.SYS", "shutting-down.bmp"), ("LOGOS.SYS", "safe-to-turn-off.bmp")):
        if name in files:
            shutil.copy2(files[name], OUT / out)
    try:
        for fon, family, bold in (("SSERIFE.FON", "Win98 Sans", False),):
            if fon in files:
                fonts = fnt_fonts(files[fon])
                for f in fonts:
                    print(fon, f["points"], "pt", f["height"], "px", "weight", f["weight"])
                small = next((f for f in fonts if f["points"] == 8), fonts[0])
                build_font(small, family, OUT / "ms-sans-serif-8.ttf")
                build_font(embolden(small), family, OUT / "ms-sans-serif-8-bold.ttf", bold=True)
    except ImportError:
        print("fontTools is missing: py -m pip install fonttools (the font is skipped)")
    if tmp:
        shutil.rmtree(tmp, ignore_errors=True)
    print("done:", OUT)


if __name__ == "__main__":
    main()
