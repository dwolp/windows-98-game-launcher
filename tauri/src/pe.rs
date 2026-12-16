//! Icons out of Windows programs (PE, and 16-bit NE), as tools/extract_win98.py reads them.

fn u16at(d: &[u8], o: usize) -> Option<u16> {
    d.get(o..o + 2).map(|b| u16::from_le_bytes([b[0], b[1]]))
}

fn u32at(d: &[u8], o: usize) -> Option<u32> {
    d.get(o..o + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
}

/// The icon images (type 3, by id) and icon groups (type 14, in file order) of a program.
#[derive(Default)]
pub struct Res {
    pub icons: Vec<(u32, Vec<u8>)>,
    pub groups: Vec<Vec<u8>>,
}

impl Res {
    fn icon(&self, id: u32) -> Option<&Vec<u8>> {
        self.icons.iter().find(|(i, _)| *i == id).map(|(_, b)| b)
    }
}

fn pe_resources(d: &[u8]) -> Option<Res> {
    let pe = u32at(d, 0x3C)? as usize;
    if d.get(pe..pe + 4)? != b"PE\0\0" {
        return None;
    }
    let nsec = u16at(d, pe + 6)? as usize;
    let optsize = u16at(d, pe + 20)? as usize;
    let opt = pe + 24;
    let dirs = opt + if u16at(d, opt)? == 0x20B { 112 } else { 96 }; // PE32+ (64-bit) has a longer header
    let rva_rsrc = u32at(d, dirs + 16)? as usize;
    let mut secs = vec![];
    for i in 0..nsec {
        let s = pe + 24 + optsize + i * 40;
        let (vsize, va, rawsize, rawptr) = (u32at(d, s + 8)?, u32at(d, s + 12)?, u32at(d, s + 16)?, u32at(d, s + 20)?);
        secs.push((va as usize, vsize.max(rawsize) as usize, rawptr as usize));
    }
    let off = |rva: usize| secs.iter().find(|(va, size, _)| *va <= rva && rva < va + size).map(|(va, _, raw)| rva - va + raw);
    let base = off(rva_rsrc)?;
    // (id or None for a named entry, target) of a resource directory
    let entries = |dir: usize| -> Option<Vec<(Option<u32>, usize)>> {
        let named = u16at(d, base + dir + 12)? as usize;
        let ids = u16at(d, base + dir + 14)? as usize;
        let mut v = vec![];
        for i in 0..named + ids {
            let name = u32at(d, base + dir + 16 + i * 8)?;
            let target = u32at(d, base + dir + 20 + i * 8)? as usize;
            v.push((if name & 0x8000_0000 != 0 { None } else { Some(name) }, target));
        }
        Some(v)
    };
    let mut res = Res::default();
    for (typ, t) in entries(0)? {
        if typ != Some(3) && typ != Some(14) {
            continue;
        }
        for (name, n) in entries(t & 0x7FFF_FFFF)? {
            if let Some((_, leaf)) = entries(n & 0x7FFF_FFFF)?.first() {
                let rva = u32at(d, base + leaf)? as usize;
                let size = u32at(d, base + leaf + 4)? as usize;
                let o = off(rva)?;
                let blob = d.get(o..o + size)?.to_vec();
                if typ == Some(3) {
                    if let Some(id) = name {
                        res.icons.push((id, blob));
                    }
                } else {
                    res.groups.push(blob);
                }
            }
        }
    }
    Some(res)
}

fn ne_resources(d: &[u8]) -> Option<Res> {
    let ne = u32at(d, 0x3C)? as usize;
    if d.get(ne..ne + 2)? != b"NE" {
        return None;
    }
    let rtab = ne + u16at(d, ne + 0x24)? as usize;
    let shift = u16at(d, rtab)? as u32;
    let mut p = rtab + 2;
    let mut res = Res::default();
    loop {
        let typ = u16at(d, p)?;
        let count = u16at(d, p + 2)?;
        if typ == 0 {
            break;
        }
        p += 8;
        for _ in 0..count {
            let (offs, ln, rid) = (u16at(d, p)? as usize, u16at(d, p + 2)? as usize, u16at(d, p + 6)?);
            p += 12;
            if typ & 0x8000 != 0 && rid & 0x8000 != 0 {
                let (a, b) = (offs << shift, (offs << shift) + (ln << shift));
                let blob = d.get(a..b.min(d.len()))?.to_vec();
                match typ & 0x7FFF {
                    3 => res.icons.push(((rid & 0x7FFF) as u32, blob)),
                    14 => res.groups.push(blob),
                    _ => {}
                }
            }
        }
    }
    Some(res)
}

/// The program's first icon at this size (the most colours), as a one-image .ico.
pub fn exe_icon(path: &std::path::Path, size: u32) -> Option<Vec<u8>> {
    let data = std::fs::read(path).ok()?;
    let res = pe_resources(&data).or_else(|| ne_resources(&data))?;
    for grp in &res.groups {
        let count = u16at(grp, 4)? as usize;
        // (w, h, colors, planes, bpp, blob)
        let mut imgs = vec![];
        for i in 0..count {
            let e = 6 + i * 14;
            let (w, h, colors) = (*grp.get(e)? as u32, *grp.get(e + 1)? as u32, *grp.get(e + 2)?);
            let (planes, bpp, iid) = (u16at(grp, e + 4)?, u16at(grp, e + 6)?, u16at(grp, e + 12)? as u32);
            if let Some(blob) = res.icon(iid) {
                imgs.push((if w == 0 { 256 } else { w }, if h == 0 { 256 } else { h }, colors, planes, bpp, blob));
            }
        }
        if imgs.is_empty() {
            continue;
        }
        // this size if it's there, else the smallest bigger one, else the biggest
        let mut fit: Vec<_> = imgs.iter().filter(|im| im.0 == size).collect();
        if fit.is_empty() {
            fit = imgs.iter().filter(|im| im.0 > size).min_by_key(|im| im.0).into_iter().collect();
        }
        if fit.is_empty() {
            fit = imgs.iter().max_by_key(|im| im.0).into_iter().collect();
        }
        // the most colours; the first of equals, as Python's max()
        let mut best = fit[0];
        for im in &fit[1..] {
            if im.4 > best.4 {
                best = im;
            }
        }
        let (w, h, colors, planes, bpp, blob) = *best;
        let mut ico = vec![0, 0, 1, 0, 1, 0];
        ico.extend([(w % 256) as u8, (h % 256) as u8, colors, 0]);
        ico.extend(planes.to_le_bytes());
        ico.extend(bpp.to_le_bytes());
        ico.extend((blob.len() as u32).to_le_bytes());
        ico.extend(22u32.to_le_bytes());
        ico.extend_from_slice(blob);
        return Some(ico);
    }
    None
}
