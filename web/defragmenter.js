// Defragmenter (Claude, 2026-12-18): find the bad sectors on a disk whose block map looks like Disk
// Defragmenter's. Left-click a sector to check it; a number says how many of the 8 sectors around it are bad.
// Right-click marks a sector you think is bad. Clicking a number whose bad sectors are all marked checks the
// rest around it. The first sector checked is never bad. Uses app.js's createWindow, menuBar, dialog, msgBox, store.
"use strict";

const DEFRAG_LEVELS = {
  floppy: { name: "&Floppy Disk", short: "Floppy Disk", w: 9, h: 9, bad: 10 },
  hdd: { name: "&Hard Disk", short: "Hard Disk", w: 16, h: 16, bad: 40 },
  raid: { name: "&RAID Array", short: "RAID Array", w: 30, h: 16, bad: 99 },
};
// an X, drawn on marked sectors (white) and bad ones (red), 10 x 10 pixels
const defragX = (c) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" shape-rendering="crispEdges" fill="${c}">` +
  [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<rect x="${i}" y="${i}" width="2" height="1"/><rect x="${8 - i}" y="${i}" width="2" height="1"/>`).join("") + "</svg>");

let DEFRAG_WIN = null;
function openDefragmenter() {
  if (DEFRAG_WIN && WINS.has(DEFRAG_WIN)) { DEFRAG_WIN.activate(); return; }
  let level = store.get("defragLevel", "floppy");
  if (!DEFRAG_LEVELS[level]) level = "floppy";
  const W = createWindow({ title: "Defragmenter", icon: "defragmenter", w: 300, h: 300, resizable: false });
  DEFRAG_WIN = W;
  W.el.classList.add("bsw");
  W.body.innerHTML = `<div class="menubar" style="flex:none"></div>
    <div class="bs-top"><div class="bs-box sunken bs-left"></div><button class="btn bs-new"><span><u>D</u>efragment</span></button><div class="bs-box sunken bs-time"></div></div>
    <div class="bs-map sunken"><div class="bs-grid"></div></div>
    <div class="bs-status"><div class="sunken bs-st1"></div><div class="sunken bs-st2"></div></div>`;
  const grid = $(".bs-grid", W.body), left = $(".bs-left", W.body), time = $(".bs-time", W.body), st1 = $(".bs-st1", W.body), st2 = $(".bs-st2", W.body);
  grid.style.setProperty("--xw", `url("${defragX("#fff")}")`);
  grid.style.setProperty("--xr", `url("${defragX("#e00000")}")`);
  // a board: cells[i] = { bug (a bad sector), n (bad ones around), open, flag }; state: "ready" (no click yet), "on", "won", "lost"
  let L, cells, state, flags, opened, started = 0, timer = 0, rnd = Math.random;
  if (DEMO) { let s = 7; rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647); }   // the screenshot check: the same board each time
  const around = (i) => {
    const x = i % L.w, y = Math.floor(i / L.w), out = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if ((dx || dy) && nx >= 0 && ny >= 0 && nx < L.w && ny < L.h) out.push(ny * L.w + nx);
    }
    return out;
  };
  const secs = () => (started ? Math.min(999, Math.floor((Date.now() - started) / 1000)) : 0);
  const showTime = () => { const s = secs(); time.textContent = `Time: ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const showCounts = () => {
    left.textContent = `Bad sectors: ${L.bad - flags}`;
    const safe = L.w * L.h - L.bad;
    st1.textContent = state === "ready" ? "Click a sector to start." : state === "won" ? "Defragmentation is complete."
      : state === "lost" ? "Defragmenter found a bad sector." : `Drive C: ${Math.floor(opened / safe * 100)}% complete`;
  };
  const stopTimer = () => { clearInterval(timer); timer = 0; };
  const draw = (i) => {
    const c = cells[i], e = grid.children[i];
    e.className = "bs-c" + (c.open ? (c.bug ? " bad" : " open n" + c.n) : c.flag ? " flag" : c.alt ? " alt" : "");
    e.textContent = c.open && !c.bug && c.n ? c.n : "";
  };
  const newGame = () => {
    stopTimer(); started = 0;
    cells = Array.from({ length: L.w * L.h }, () => ({ bug: false, n: 0, open: false, flag: false, alt: rnd() < 0.3 }));
    state = "ready"; flags = 0; opened = 0;
    grid.style.gridTemplateColumns = `repeat(${L.w}, 16px)`;
    grid.innerHTML = "";
    for (let i = 0; i < cells.length; i++) { const e = el("div"); e.dataset.i = i; grid.appendChild(e); draw(i); }
    st2.textContent = L.short;
    showTime(); showCounts();
    fit();
  };
  // bad sectors placed at the first click: none on it or around it
  const plant = (first) => {
    const keep = new Set([first, ...around(first)]);
    let n = 0;
    while (n < L.bad) {
      const i = Math.floor(rnd() * cells.length);
      if (!cells[i].bug && !keep.has(i)) { cells[i].bug = true; n++; }
    }
    cells.forEach((c, i) => { c.n = around(i).filter((j) => cells[j].bug).length; });
    state = "on";
    if (!DEMO) { started = Date.now(); timer = setInterval(showTime, 1000); }
  };
  const lose = (hit) => {
    state = "lost"; stopTimer();
    cells.forEach((c, i) => { if (c.bug && !c.flag) { c.open = true; draw(i); } else if (c.flag && !c.bug) { grid.children[i].className = "bs-c wrong"; } });
    grid.children[hit].classList.add("boom");
    showCounts();
    msgBox("Defragmenter", "Defragmenter found a bad sector on drive C and cannot continue.<br><br>Click <b>Defragment</b> to try another disk.", "error");
  };
  const win = () => {
    state = "won"; stopTimer();
    cells.forEach((c, i) => { if (c.bug && !c.flag) { c.flag = true; draw(i); } });
    flags = L.bad; showCounts();
    const t = secs(), best = store.get("defragBest", {}), lv = Object.keys(DEFRAG_LEVELS).find((k) => DEFRAG_LEVELS[k] === L);
    const record = !best[lv] || t < best[lv];
    if (record && !DEMO) { best[lv] = t; store.set("defragBest", best); }
    playWav("tada");
    dialog("Defragmenter", `<div class="msg">${img("info", 32)}<div class="t">Defragmentation of drive C is complete.<br><br>Time: ${t} second${t === 1 ? "" : "s"}` +
      `${record ? " (a new best time for the " + L.short + ")" : ` (best: ${best[lv]})`}.<br><br>Do you want to quit Defragmenter?</div></div>`,
      [["&Yes", () => W.close(), true], ["&No"]], { w: 380 });
  };
  const open = (i) => {
    // the sectors with no bug around them open their neighbours, as far as that goes
    const todo = [i];
    while (todo.length) {
      const j = todo.pop(), c = cells[j];
      if (c.open || c.flag) continue;
      c.open = true; draw(j);
      if (c.bug) { lose(j); return; }
      opened++;
      if (!c.n) todo.push(...around(j));
    }
    showCounts();
    if (opened === cells.length - L.bad) win();
  };
  const check = (i) => {
    if (state === "won" || state === "lost") return;
    const c = cells[i];
    if (c.flag) return;
    if (state === "ready") plant(i);
    if (!c.open) { open(i); return; }
    // a number whose bad sectors are all marked: check the rest around it
    const ar = around(i);
    if (c.n && ar.filter((j) => cells[j].flag).length === c.n) for (const j of ar) { if (state !== "on") break; if (!cells[j].open && !cells[j].flag) open(j); }
  };
  const mark = (i) => {
    if (state !== "on" && state !== "ready") return;
    const c = cells[i];
    if (c.open) return;
    c.flag = !c.flag; flags += c.flag ? 1 : -1;
    draw(i); showCounts();
  };
  grid.onmousedown = (e) => { e.preventDefault(); };
  grid.onclick = (e) => { const t = e.target.closest(".bs-c"); if (t) check(+t.dataset.i); };
  grid.onauxclick = (e) => { const t = e.target.closest(".bs-c"); if (t && e.button === 1 && cells[+t.dataset.i].open) check(+t.dataset.i); };
  grid.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); const t = e.target.closest(".bs-c"); if (t) mark(+t.dataset.i); };
  $(".bs-new", W.body).onclick = () => newGame();
  W.el.addEventListener("keydown", (e) => { if (e.key === "F2") { e.preventDefault(); newGame(); } });
  // the window fits the board
  const fit = () => {
    W.el.style.width = "auto"; W.el.style.height = "auto";
    const r = W.el.getBoundingClientRect();
    W.el.style.width = Math.ceil(r.width) + "px"; W.el.style.height = Math.ceil(r.height) + "px";
  };
  const setLevel = (k) => { level = k; L = DEFRAG_LEVELS[k]; store.set("defragLevel", k); newGame(); };
  const bestText = () => {
    const best = store.get("defragBest", {});
    return Object.entries(DEFRAG_LEVELS).map(([k, l]) => `<div class="upr"><span>${l.short} (${l.w} x ${l.h}, ${l.bad} bad sectors)</span><b>${best[k] != null ? best[k] + " s" : "none yet"}</b></div>`).join("");
  };
  menuBar($(".menubar", W.body), {
    Game: () => [
      { label: "&New Disk", action: newGame },
      { sep: true },
      ...Object.entries(DEFRAG_LEVELS).map(([k, l]) => ({ label: l.name, radio: k === level, action: () => setLevel(k) })),
      { sep: true },
      { label: "&Best Times...", action: () => dialog("Best Times", `<div class="dlgbody upd" style="min-width:300px">${bestText()}</div>`,
        [["OK", null, true], ["&Reset Times", () => { store.set("defragBest", {}); }]], { w: 340 }) },
      { sep: true },
      { label: "E&xit", action: () => W.close() },
    ],
    Help: () => [
      { label: "&How to Play", action: () => dialog("How to Play Defragmenter", `<div class="dlgbody" style="line-height:1.4">
        Your disk has bad sectors. Find every one of them without checking it, and the disk is defragmented.<br><br>
        <b>Left-click</b> a sector to check it. A number tells how many of the 8 sectors around it are bad; an empty one opens the sectors around it.<br><br>
        <b>Right-click</b> a sector to mark it as bad.<br><br>
        <b>Click a number</b> whose bad sectors are all marked to check every other sector around it.<br><br>
        The first sector you check is never bad. Check every good sector to finish.</div>`, [["OK", null, true]], { w: 380 }) },
      { sep: true },
      { label: "&About Defragmenter", action: () => dialog("About Defragmenter", `<div class="msg">${img("defragmenter", 32)}<div class="t"><b>Defragmenter</b><br>for Windows 98 Game Launcher<br><br>
        Find the bad sectors before your files do.</div></div>`, [["OK", null, true]], { w: 320 }) },
    ],
  });
  W.onClose = () => { stopTimer(); if (DEFRAG_WIN === W) DEFRAG_WIN = null; };
  $(".mx", W.el).style.display = "none";   // the window is the board's size
  if (DEMO) W.badAt = (i) => cells[i].bug;   // the screenshot check marks real bad sectors, and checks one
  L = DEFRAG_LEVELS[level];
  newGame();
  W.activate();
  return W;
}
