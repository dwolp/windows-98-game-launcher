// Windows 98 Game Launcher for the eXo collections, with or without Rust-DOS (Claude, 2026-12-15).
// Icons, bitmaps, sounds and the font come from eXo's own Windows 98 SE.
"use strict";

// In a fixed screen resolution the desktop is in a frame (host.js): the app's own things are the top page's
const FRAMED = window !== top;
if (FRAMED && !window.NATIVE98) { try { window.NATIVE98 = top.NATIVE98; } catch {} }
const reloadAll = (url) => (url ? top.location.replace(url) : top.location.reload());

// ------------------------------------------------------------------ basics
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};
const W98 = "win98/";
// Sound events, as Control Panel > Sounds lists them; each plays its file from the scheme (store "sounds"), "" = none.
const SOUND_EVENTS = [
  ["default", "Default sound", "ding"], ["error", "Critical Stop", "chord"], ["startwin", "Start Windows", "the-microsoft-sound"],
  ["exit", "Exit Windows", "logoff"], ["nav", "Start Navigation", "start"], ["recycle", "Empty Recycle Bin", "recycle"],
];
const SOUND_FILES = ["chimes", "chord", "ding", "logoff", "notify", "recycle", "start", "tada", "the-microsoft-sound"];
const soundFile = (ev) => { const s = store.get("sounds", {}); return ev in s ? s[ev] : (SOUND_EVENTS.find((e) => e[0] === ev) || [])[2] || ""; };
const playWav = (file) => { const a = new Audio(file ? `${W98}sounds/${file}.wav` : undefined); if (file) a.play().catch(() => {}); return a; };
const sound = (ev) => playWav(soundFile(ev));

async function api(path, body) {
  // screenshot demos never change anything: only calls that just look go through
  if (DEMO && body !== undefined && !["/api/browse", "/api/detect", "/api/scan", "/api/programs"].includes(path)) return {};
  const opt = body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json", "X-Token": window.TOKEN }, body: JSON.stringify(body),
  };
  const r = await fetch(path, opt);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}

// ------------------------------------------------------------------ icons
const ICO = {
  computer: "explorer-100", folder: "shell32-4", folderopen: "shell32-5", recycle: "shell32-32", recyclefull: "shell32-33",
  programs: "shell32-20", documents: "shell32-21", settings: "shell32-22", find: "shell32-23", help: "shell32-24",
  run: "shell32-25", logoff: "shell32-45", shutdown: "shell32-28", favorites: "shell32-44", update: "shell32-47",
  control: "shell32-36", dos: "pifmgr-1", w9x: "shell32-3", w3x: "user-100", cd: "shell32-12", hdd: "shell32-8",
  info: "user-104", warn: "user-101", question: "user-102", error: "user-103", volume: "sndvol32-304",
  winlogo: "user-105", display: "desk-100", showdesk: "shell32-35", shortcut: "shell32-30", explorer: "explorer-101",
  notepad: "notepad-2", notepadapp: "notepad-1", pdf: "wordpad-165", html: "shell32-1", wdoc: "wordpad-154",
  image: "kodakimg-129", imaging: "kodakimg-128", audio: "mplayer-12", midi: "mplayer-13", video: "mplayer-11",
  ie: "iexplore-32528", iepage: "iexplore-32547", globe: "iexplore-32542",
  mplayerapp: "mplayer-10", jukebox: "cdplayer-110", gamesetup: "joy-102", addremove: "appwiz-1500", msconfig: "msconfig-1", sounds: "mmsys-110", soundev: "mmsys-101", wavfile: "mmsys-117", app: "shell32-3", unknown: "shell32-1", setupapp: "shell32-2", dosbox: "dosbox-DOSBOX_ICO",
};
const NO16 = new Set(["pifmgr-1", "user-101", "user-102", "user-103", "user-104", "cdplayer-110"]);
const RUSTDOS_URL = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(ICONS.rustdos);
function icoUrl(key, size = 32) {
  if (key === "rustdos") return RUSTDOS_URL;
  if (key === "defragmenter") return "defragmenter.svg";   // Defragmenter's own icon (defragmenter.js)
  if (key.startsWith("exe:")) return `/exeicon?id=${encodeURIComponent(key.slice(4))}&s=${size}`;
  const n = ICO[key] || key;
  return `${W98}icons/${n}${size === 16 && NO16.has(n) ? "" : "-" + size}.ico`;
}
const img = (key, size = 32, attrs = "") =>
  `<img src="${icoUrl(key, size)}" width="${size}" height="${size}" draggable="false" alt="" ${attrs}` +
  `${key.startsWith("exe:") ? ` onerror="this.onerror=null;this.src='${icoUrl("app", size)}';this.parentNode.style.setProperty('--u','url(${icoUrl("app", size)})')"` : ""}>`;
// An icon that turns blue-dithered when selected, as Windows 98 draws it.
function icw(key, size = 32, shortcut = false, badge = false) {
  const u = icoUrl(key, size);
  return `<span class="icw" style="--u:url('${u}')">${img(key, size)}${shortcut ? `<img class="ov" src="${icoUrl("shortcut", size)}" width="${size}" height="${size}" alt="">` : ""}` +
    `${badge ? `<img class="bdg${size === 16 ? " s" : ""}" src="${icoUrl("dosbox", 16)}" alt="" title="Plays in eXo's DOSBox">` : ""}</span>`;
}
// eXo's DOSBox mark: an installed game that won't start in Rust-DOS (without Rust-DOS, none do)
const exoBadge = (it) => KIT_OK && it.kind === "game" && it.g.r === "exo";

// ------------------------------------------------------------------ games
let GAMES = [], ALL = [], BY_ID = {}, RECENT = [], COLLS = [], SCALE = 1, PROBLEMS = [], PLAYS = {}, FIRST_RUN = false;
let showAll = store.get("showAll", false);
const COLL_ICON = { w9x: "w9x", w3x: "w3x", dos: "dos", own: "cd", pc: "app" };
const COLL_NAME = { own: "CD Games", pc: "PC Games" };
const COLL_TYPE = { w9x: "Windows 95 Game", w3x: "Windows 3.1 Game", dos: "MS-DOS Game", own: "CD Game", pc: "Windows Game" };
const COLL_DRIVE = { w9x: "C", w3x: "D", dos: "E", own: "F", pc: "G" };
const OURS = ["own", "pc"];                       // games we added: Rust-DOS launchers, and PC games
const gameIcon = (g) => (g.c === "pc" ? "exe:" + g.id : COLL_ICON[g.c]);
// String order made once: localeCompare with options sets up its rules on every call (10,000 games took half a second)
const cmp = new Intl.Collator().compare;                                            // the order localeCompare gives
const cmpN = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;   // 2 before 10, case ignored

async function loadGames() {
  const data = await api("/api/games");
  ALL = data.games; ratingMean = 0; RECENT = data.recent; COLLS = data.collections; SCALE = data.scale || 1; PROBLEMS = data.problems || []; FULLSCREEN = !!data.fullscreen; START_FULL = !!data.startFullscreen; STEP_ASIDE = data.stepAside === true; CLOSE_ON_EXIT = data.closeOnExit !== false; KIT_OK = !!data.kitOk; RUSTDOS_OK = !!data.rustdosOk; APPLYING = !!data.applying;
  PLAYS = data.plays || {};
  FIRST_RUN = !!data.firstRun;
  for (const [k, n] of COLLS) COLL_NAME[k] = n;
  BY_ID = Object.fromEntries(ALL.map((g) => [g.id, g]));
  applyFilter();
}
function applyFilter() { GAMES = showAll ? ALL : ALL.filter((g) => g.i); }
function setShowAll(v) { showAll = v; store.set("showAll", v); applyFilter(); refreshAll(); }
const gamesOf = (c) => GAMES.filter((g) => g.c === c);
const allColls = () => [...COLLS.map(([c]) => c), "own", "pc"];

// Favorites (kept in this desktop's storage; the first ones are the desktop shortcuts there were)
if (store.get("favorites", null) === null) store.set("favorites", store.get("shortcuts", []));
const favIds = () => store.get("favorites", []);
const isFav = (id) => favIds().includes(id);
function setFav(id, on) { setFavs([id], on); }
function setFavs(ids, on) {
  const f = favIds().filter((x) => !ids.includes(x));
  if (on) f.push(...ids);
  store.set("favorites", f);
  refreshAll("favorites");
}
const favGames = () => favIds().map((id) => BY_ID[id]).filter(Boolean).sort((a, b) => cmp(a.t, b.t));

// Play time: what the desktop measured for the games started from it (plays.json)
const PLAY_KEYS = ["ps", "pn", "pl", "rt"];   // sorted most first (rt: Top Rated's rating)
const playVal = (g, k) => { if (k === "rt") return ratingScore(g); const p = PLAYS[g.id]; return k === "ps" ? p?.secs || 0 : k === "pn" ? p?.n || 0 : p?.last || ""; };
// Top Rated: eXo's community ratings, a game with few votes drawn toward the average of all (so one 5-star
// vote doesn't beat DOOM's 147 votes); the 250 best
const TOP_N = 250, RATING_PULL = 5;
let ratingMean = 0;
const ratingScore = (g) => (g.sv ? (g.sv * g.sr + RATING_PULL * ratingMean) / (g.sv + RATING_PULL) : 0);
const topRated = () => {
  const rated = ALL.filter((g) => g.sv);
  if (!ratingMean) { const v = rated.reduce((a, g) => a + g.sv, 0); ratingMean = v ? rated.reduce((a, g) => a + g.sv * g.sr, 0) / v : 0; }
  return rated.sort((a, b) => ratingScore(b) - ratingScore(a)).slice(0, TOP_N);
};
const ratingText = (g) => (g.sv ? `${g.sr.toFixed(1)} of 5 (${g.sv} vote${g.sv === 1 ? "" : "s"})` : "");
function fmtTime(secs) {
  if (secs < 60) return "Less than a minute";
  const m = Math.round(secs / 60), h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`;
}
function playedText(g) {
  const p = PLAYS[g.id];
  if (!p) return "Not yet from this desktop";
  return `${p.n} time${p.n === 1 ? "" : "s"}, ${fmtTime(p.secs)} in all; last ${p.last}`;
}
const playedGames = () => Object.keys(PLAYS).map((id) => BY_ID[id]).filter(Boolean);

// Screenshot checks (#demo=...) never start anything
const DEMO = /demo=/.test(location.hash);
// Windows 98's 1-pixel checkerboards drawn plain gray when a desktop pixel isn't a whole number of screen
// pixels (host.js does it for the desktop in its frame, which it may scale)
if (window === top) document.documentElement.classList.toggle("nodither", Math.abs(devicePixelRatio - Math.round(devicePixelRatio)) > 0.02);
const STARTED = new Map();      // id -> when it was last started, to ignore a second start right after
async function launch(id, how = "") {
  if (DEMO) return;
  if (Date.now() - (STARTED.get(id) || 0) < 4000) return;
  STARTED.set(id, Date.now());
  document.body.classList.add("hourglass");
  setTimeout(() => document.body.classList.remove("hourglass"), 3000);
  try {
    const r = await api("/api/launch", { id, how });
    if (r.recent) { RECENT = r.recent; refreshAll("recent"); }
    if (BY_ID[id]?.c === "own") watchForInstall(id);
  } catch (e) {
    STARTED.delete(id);
    document.body.classList.remove("hourglass");
    msgBox("Error", esc(e.message), "error");
  }
}

// A game added from its CD image runs its setup until it has a program. Started from here, the desktop
// waits for Rust-DOS to close (its play time is written then: PLAYS[id].n goes up) and asks for the program.
// Kept in localStorage, so a desktop closed and opened again during the setup still asks.
const INSTALLS_KEY = "w98installs";
const installs = () => { try { return JSON.parse(localStorage.getItem(INSTALLS_KEY)) || {}; } catch { return {}; } };
const saveInstalls = (o) => localStorage.setItem(INSTALLS_KEY, JSON.stringify(o));
async function watchForInstall(id) {
  const info = await api("/api/setupinfo").catch(() => null);
  const o = info?.own.find((x) => x.id === id);
  if (!o?.needsProgram) return;
  saveInstalls({ ...installs(), [id]: { file: o.file, name: o.name, n: PLAYS[id]?.n || 0 } });
}
let checkingInstalls = false;
async function checkInstalls() {
  if (DEMO || checkingInstalls) return;
  const all = installs();
  const done = Object.entries(all).filter(([id, p]) => (PLAYS[id]?.n || 0) > p.n);
  if (!done.length) return;
  checkingInstalls = true;
  try {
    for (const [id] of done) delete all[id];
    saveInstalls(all);
    for (const [, p] of done) await askForProgram(p);
  } finally { checkingInstalls = false; }
}
async function askForProgram(p) {
  const info = await api("/api/setupinfo").catch(() => null);
  if (!info?.own.find((x) => x.file === p.file)?.needsProgram) return;   // set already, or removed
  let r;
  try { r = await api("/api/programs", { file: p.file }); } catch { r = { programs: [] }; }
  if (!r.programs.length) {
    return msgBox(p.name, `Rust-DOS has closed, but ${esc(p.name)} isn't installed yet: there are no programs on its drive C:.<br><br>Play it again to run its setup.`, "info");
  }
  await new Promise((resolve) => {
    let sel = 0;
    const W = dialog(p.name, `<div class="dlgbody">Rust-DOS has closed. If ${esc(p.name)}'s setup is done, pick the program that starts the game:
      <div class="listbox sunken" style="height:150px;margin-top:6px">${r.programs.map((x, i) => `<div class="${i ? "" : "sel"}">${esc(x.rel)}</div>`).join("")}</div>
      <div style="margin-top:6px">Not now: playing it runs its setup again. Games Setup, on Your Games, can set the program later.</div></div>`,
      [["OK", async () => { const res = await setupCall("/api/setprogram", { file: p.file, program: r.programs[sel].rel });
        if (res) { await afterSetupChange(); msgBox(p.name, `${esc(p.name)} is ready: playing it now starts ${esc(r.programs[sel].rel)}.`, "info"); } resolve(); }, true],
       ["Not now", () => resolve()]], { w: 400 });
    const prev = W.onClose; W.onClose = () => { prev?.(); resolve(); };
    $$(".listbox div", W.body).forEach((d, i) => {
      d.onmousedown = () => { $$(".listbox div", W.body).forEach((x) => x.classList.remove("sel")); d.classList.add("sel"); sel = i; };
      d.ondblclick = () => $(".btn.default", W.body).click();
    });
  });
}

// ------------------------------------------------------------------ places
// eXo's Install.bat: installs the game, or once installed opens eXo's setup menu
// (Configure settings / Uninstall the game)
async function setupGame(id) {
  if (DEMO) return;
  try { await api("/api/setup", { id }); }
  catch (e) { msgBox("Error", esc(e.message), "error"); }
}
const isExo = (g) => !OURS.includes(g.c);
// Uninstall: what eXo's setup does, without its questions. The game's unzipped folder goes; an eXoDOS
// game's saves and settings can be kept in eXoDOS\!save first (eXo's install offers them back).
async function uninstallGame(g, done) { return uninstallGames([g], done); }
// Delete on a game you added (a PC game, or a Rust-DOS launcher): as Games Setup's Remove does.
async function removeOwnGame(g) {
  const pc = g.c === "pc";
  if (!(await ask("Confirm File Delete", pc ? `Remove ${esc(g.t)} from PC Games?<br><br>Only the desktop forgets it. The game itself stays where it is.`
    : `Remove ${esc(g.t)}?<br><br>Its launcher, its Rust-DOS profile and its saves (what the game changed in Rust-DOS) go to the Recycle Bin. The game's own files stay where they are.`))) return;
  try {
    const file = pc ? "" : (await api("/api/info?id=" + encodeURIComponent(g.id))).app.split("\\").pop();
    await api("/api/removegame", { file, id: pc ? g.id : "" });
  } catch (e) { msgBox("Error Deleting File", esc(e.message).replace(/\n/g, "<br>"), "error"); return; }
  if (isFav(g.id)) setFav(g.id, false);
  await loadGames().then(() => refreshAll()).catch(() => {});
  [...WINS].find((w) => w.addRemove)?.refresh?.();
}
// Rename on a game you added. A CD game's id comes from its launcher's name, so what the page keeps
// by id (favorites, desktop shortcuts and their places, a setup waited for) moves to the new id.
// Resolves with Games Setup's info after the rename, or null.
function renameOwnGame(id, name) {
  return new Promise((resolve) => {
    let res = null;
    const W = dialog("Rename", `<div class="dlgbody">New name for ${esc(name)}:<input class="field nn" value="${esc(name)}" style="width:100%;box-sizing:border-box;margin-top:6px"></div>`,
      [["OK", () => { go(); return false; }, true], ["Cancel"]], { w: 360 });
    const prev = W.onClose; W.onClose = () => { prev?.(); resolve(res); };
    const box = $(".nn", W.body);
    setTimeout(() => { box.focus(); box.select(); }, 0);
    async function go() {
      const nn = box.value.trim();
      if (!nn) return msgBox("Rename", "Give the game a name.", "warn");
      if (nn === name) return W.close();
      if (/[\\/:*?"<>|]/.test(nn)) return msgBox("Rename", 'A game\'s name can\'t have any of these characters:<br><br>\\ / : * ? " &lt; &gt; |', "warn");
      const r = await setupCall("/api/renamegame", { id, name: nn });
      if (!r) return;
      if (r.id !== id) {
        const swap = (a) => a.map((x) => (x === id ? r.id : x));
        store.set("favorites", swap(store.get("favorites", [])));
        store.set("shortcuts", swap(store.get("shortcuts", [])));
        const pos = store.get("pos", {});
        if (pos["g:" + id]) { pos["g:" + r.id] = pos["g:" + id]; delete pos["g:" + id]; store.set("pos", pos); }
        const all = installs();
        if (all[id]) { all[r.id] = { ...all[id], file: r.id.replace(/^own:/, ""), name: nn }; delete all[id]; saveInstalls(all); }
      }
      res = r;
      await afterSetupChange();
      [...WINS].find((w) => w.addRemove)?.refresh?.();
      W.close();
    }
  });
}
// Several at once: one question, then a progress window as the folders go
// Disk sizes of installed eXo games (Add/Remove Programs, Properties): each asked for once, a few at a time
const SIZES = new Map(), SIZE_DONE = new Map(), SIZE_WAIT = [];
let sizeBusy = 0;
function gameSize(g) {
  let p = SIZES.get(g.id);
  if (!p) {
    p = new Promise((res) => SIZE_WAIT.push([g.id, res]));
    SIZES.set(g.id, p);
    pumpSizes();
  }
  return p;
}
function pumpSizes() {
  while (sizeBusy < 3 && SIZE_WAIT.length) {
    const [id, res] = SIZE_WAIT.shift();
    sizeBusy++;
    api("/api/size?id=" + encodeURIComponent(id)).catch(() => null)
      .then((r) => { sizeBusy--; SIZE_DONE.set(id, r); res(r); pumpSizes(); });
  }
}
function forgetSize(id) { SIZES.delete(id); SIZE_DONE.delete(id); }
const fmtBytes = (n) => (n >= 1024 ** 4 ? `${(n / 1024 ** 4).toFixed(2)} TB` : n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(n >= 10 * 1024 ** 3 ? 1 : 2)} GB`
  : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(n >= 100 * 1024 ** 2 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
// what some games take together, once every size is in
function sizeOf(gs) {
  let n = 0;
  for (const g of gs) { const s = SIZE_DONE.get(g.id); if (s === undefined) return null; n += s?.bytes || 0; }
  return n;
}

async function uninstallGames(gs, done) {
  gs = gs.filter((g) => isExo(g) && g.i);
  if (!gs.length) return;
  const infos = [];
  for (const g of gs) {
    try { infos.push({ g, ...(await api("/api/uninstall?id=" + encodeURIComponent(g.id))) }); }
    catch (e) { if (gs.length === 1) return msgBox("Uninstall", esc(e.message), "error"); }
  }
  if (!infos.length) return;
  const one = infos.length === 1 ? infos[0] : null;
  const backups = infos.filter((x) => x.canBackup);
  const names = infos.slice(0, 8).map((x) => esc(x.g.t)).join("<br>") + (infos.length > 8 ? `<br>and ${infos.length - 8} more` : "");
  const keep = !backups.length ? "" : one
    ? `Keep my saves and settings for this game (in eXoDOS\\!save${one.hasSave ? ", in place of the ones kept before" : ""}). Installing it again offers them back.`
    : `Keep the saves and settings of the eXoDOS games among them (${backups.length}, in eXoDOS\\!save). Installing one again offers them back.`;
  const W = dialog(one ? "Confirm Uninstall" : "Confirm Multiple Uninstall", `<div class="msg">${img("question", 32)}<div class="t">
      ${one ? `Are you sure you want to remove '${esc(one.g.t)}' and all of its components?
        <div style="margin-top:8px">The folder ${esc(one.dir)} is deleted, as eXo's uninstall does.</div>`
      : `Are you sure you want to remove these ${infos.length} games and all of their components?
        <div class="sunken" style="margin-top:8px;padding:3px 5px;max-height:130px;overflow:auto;background:#fff">${names}</div>
        <div style="margin-top:8px">Their folders are deleted, as eXo's uninstall does.</div>`}
      ${sizeOf(infos.map((x) => x.g)) ? `<div style="margin-top:8px">This frees ${fmtBytes(sizeOf(infos.map((x) => x.g)))}.</div>` : ""}
      ${keep ? `<label class="wizopt"><input type="checkbox" class="bk" checked><span>${keep}</span></label>` : ""}
    </div></div>`, [["&Yes", () => {
      if (DEMO) return;      // screenshot checks never remove anything
      const backup = !!$(".bk", W.body)?.checked;
      runUninstalls(infos.map((x) => x.g), backup).then(() => done?.());
    }], ["&No", null, true]], { w: 420 });
  sound("default");
}
async function runUninstalls(gs, backup) {
  // one game: the hourglass; more: Windows 98's progress window
  let P = null;
  if (gs.length > 1) {
    P = createWindow({ title: "Uninstall", icon: "addremove", w: 400, h: 100, dialog: true, resizable: false });
    P.body.innerHTML = `<div class="dlgbody"><div style="display:flex;gap:12px;align-items:flex-start">${img("setupapp", 32)}
      <div style="flex:1"><div class="u1">&nbsp;</div><div class="u2" style="margin-top:4px">&nbsp;</div></div></div>
      <div class="progbar sunken" style="margin-top:12px"><div></div></div></div>`;
    centre(P);
  }
  document.body.classList.add("hourglass");
  const failed = [];
  for (let i = 0; i < gs.length; i++) {
    if (P) {
      $(".u1", P.body).textContent = `Removing ${gs[i].t}...`;
      $(".u2", P.body).textContent = `Game ${i + 1} of ${gs.length}`;
      $(".progbar > div", P.body).style.width = Math.round(i / gs.length * 100) + "%";
    }
    try { await api("/api/uninstall", { id: gs[i].id, backup }); forgetSize(gs[i].id); }
    catch (e) { failed.push(`${esc(gs[i].t)}: ${esc(e.message).replace(/\n/g, "<br>")}`); }
  }
  P?.close();
  document.body.classList.remove("hourglass");
  await loadGames().then(() => refreshAll()).catch(() => {});
  [...WINS].find((w) => w.addRemove)?.refresh?.();
  if (failed.length) msgBox("Uninstall", (gs.length > 1 ? `${gs.length - failed.length} of ${gs.length} games were removed.<br><br>` : "") + failed.join("<br><br>"), "error");
  else sound("recycle");
}
// What a double-click does: the menu's bold item
const openGame = (g) => (g.i || !isExo(g) ? launch(g.id) : setupGame(g.id));
function gameOpenItems(g) {
  if (!isExo(g)) return [{ label: "&Open", bold: true, action: () => launch(g.id) }];
  if (!g.i) return [{ label: "&Install", bold: true, action: () => setupGame(g.id) }];
  return [{ label: "&Open", bold: true, action: () => launch(g.id) },
    // with Rust-DOS: this start in Rust-DOS, or eXo's way, whatever the games lists say
    ...(RUSTDOS_OK && KIT_OK ? [{ label: "Play in &Rust-DOS", action: () => launch(g.id, "rustdos") }, { label: "Play &eXo's Way", action: () => launch(g.id, "exo") }] : []),
    { label: "Con&figure...", action: () => setupGame(g.id) },
    { label: "U&ninstall...", action: () => uninstallGame(g) }];
}

// root = My Games; mycomputer; coll; recent; bin; control; by (By Genre...) and its groups
const ROOT = { type: "root" };
// My Games > By Genre, By Year, By Developer, By Publisher: a folder for each, with the games of every collection.
// A developer or publisher field can name several, split by ";".
const BY = { g: "By Genre", y: "By Year", d: "By Developer", p: "By Publisher" };
const byValues = (g, by) => {
  const v = by === "g" && OURS.includes(g.c) ? "" : (g[by] || "").trim();   // your own games' "genre" is their folder's name
  if (!v) return ["Unknown"];
  return by === "d" || by === "p" ? [...new Set(v.split(";").map((s) => s.trim()).filter(Boolean))] : [v];
};
function byGroups(by) {
  const m = new Map();
  for (const g of GAMES) for (const v of byValues(g, by)) { if (!m.has(v)) m.set(v, 0); m.set(v, m.get(v) + 1); }
  const keys = [...m.keys()].sort((x, y) => (x === "Unknown") - (y === "Unknown") ||
    cmpN(x, y));
  return keys.map((v) => [v, m.get(v)]);
}
const MYCOMP = { type: "mycomputer" };
const child = (parent, props) => ({ ...props, parent });
function nodeName(n) {
  switch (n.type) {
    case "root": return "My Games";
    case "mycomputer": return "My Computer";
    case "coll": return n.parent?.type === "mycomputer" ? `${COLL_NAME[n.c]} (${COLL_DRIVE[n.c]}:)` : COLL_NAME[n.c];
    case "recent": return "Recently Played";
    case "favorites": return "Favorites";
    case "played": return "Most Played";
    case "top": return "Top Rated";
    case "bin": return "Recycle Bin";
    case "control": return "Control Panel";
    case "game": return n.g.t;
    case "extras": return n.sub ? n.sub.split("/").pop() : "Extras";
    case "by": return BY[n.by];
    case "group": return n.v;
    case "all": return "All Games";
  }
}
function nodeIcon(n, small) {
  if (n.type === "mycomputer") return "computer";
  if (n.type === "bin") return store.get("bin", []).length ? "recyclefull" : "recycle";
  if (n.type === "control") return "control";
  if (n.type === "coll" && n.parent?.type === "mycomputer") return n.c === "own" ? "cd" : "hdd";
  if (n.type === "recent") return "documents";
  if (n.type === "favorites") return "favorites";
  if (n.type === "played") return "programs";
  return small ? "folderopen" : "folder";
}
const nodePath = (n) => {
  if (n.type === "mycomputer") return "My Computer";
  if (n.type === "bin") return "C:\\RECYCLED";
  if (n.type === "control") return "Control Panel";
  if (n.type === "coll" && n.parent?.type === "mycomputer") return `${COLL_DRIVE[n.c]}:\\`;
  const chain = [];
  for (let p = n; p; p = p.parent) chain.unshift(p);
  const rest = (from) => chain.slice(from).map(nodeName).join("\\");
  // a game folder opened from a collection's drive in My Computer (the Folders tree)
  if (chain[0].type === "mycomputer" && chain[1]?.type === "coll") return `${COLL_DRIVE[chain[1].c]}:\\${rest(2)}`;
  return "C:\\My Games" + (chain.length > 1 ? "\\" + rest(1) : "");
};
function folderItems(n) {
  switch (n.type) {
    case "root":
      return [...allColls().map((c) => ({ kind: "folder", node: child(ROOT, { type: "coll", c }) })),
        { kind: "folder", node: child(ROOT, { type: "all" }) },
        { kind: "folder", node: child(ROOT, { type: "favorites" }) },
        { kind: "folder", node: child(ROOT, { type: "played" }) },
        ...(ALL.some((g) => g.sv) ? [{ kind: "folder", node: child(ROOT, { type: "top" }) }] : []),
        { kind: "folder", node: child(ROOT, { type: "recent" }) },
        ...Object.keys(BY).map((by) => ({ kind: "folder", node: child(ROOT, { type: "by", by }) }))];
    case "mycomputer":
      return [...allColls().map((c) => ({ kind: "folder", node: child(MYCOMP, { type: "coll", c }) })),
        { kind: "folder", node: child(MYCOMP, { type: "control" }) }];
    case "coll": return gamesOf(n.c).map((g) => ({ kind: "game", g }));
    case "recent": return RECENT.map((id) => BY_ID[id]).filter((g) => g && (showAll || g.i)).map((g) => ({ kind: "game", g }));
    case "favorites": return favGames().map((g) => ({ kind: "game", g }));
    case "played": return playedGames().map((g) => ({ kind: "game", g }));
    case "top": return topRated().map((g) => ({ kind: "game", g }));
    case "bin": return store.get("bin", []).map((id) => BY_ID[id]).filter(Boolean).map((g) => ({ kind: "game", g, binned: true }));
    case "control": return [{ kind: "applet", name: "Add/Remove Programs", icon: "addremove", open: () => showAddRemove(),
      desc: "Removes eXo games you've installed, or installs a game of your own." },
      { kind: "applet", name: "Display", icon: "display", open: () => showDisplay(),
      desc: "Changes the appearance of your desktop, such as the background and screen area." },
      { kind: "applet", name: "Games Setup", icon: "gamesetup", open: () => showGamesSetup(),
        desc: "Tells this desktop where your eXo collections are (and Rust-DOS, if you use it), and adds games from their folders." },
      { kind: "applet", name: "Sounds", icon: "sounds", open: () => showSounds(),
        desc: "Changes the sounds of this desktop: when it starts and shuts down, opens folders, warns you." },
      { kind: "applet", name: "System Configuration", icon: "msconfig", open: () => showMsconfig(),
        desc: "Chooses how this desktop starts, and what it does while a game runs." }];
    case "game": return gameFolderItems(n.g);
    case "extras": return extrasItems(n);
    case "by": return byGroups(n.by).map(([v]) => ({ kind: "folder", node: child(n, { type: "group", by: n.by, v }) }));
    case "all": return GAMES.map((g) => ({ kind: "game", g }));   // every collection's games in one folder
    case "group": return GAMES.filter((g) => byValues(g, n.by).includes(n.v)).map((g) => ({ kind: "game", g }));
  }
}
const itemName = (it) => (it.kind === "game" ? it.g.t : it.kind === "folder" ? nodeName(it.node) : it.name);
const itemIcon = (it) => (it.kind === "game" ? gameIcon(it.g) : it.kind === "folder" ? nodeIcon(it.node)
  : it.kind === "file" ? (it.ext === "bat" || it.ext === "cmd" ? "dos" : ftype(it.ext).icon) : it.icon);

function sortItems(items, key, desc) {
  const folders = items.filter((i) => i.kind !== "game");
  if (PLAY_KEYS.includes(key)) {
    const games = items.filter((i) => i.kind === "game").sort((a, b) => {
      const x = playVal(a.g, key), y = playVal(b.g, key);
      return (typeof x === "number" ? x - y : cmp(x, y)) || cmp(b.g.t, a.g.t);
    });
    return folders.concat(desc ? games.reverse() : games);
  }
  const games = items.filter((i) => i.kind === "game").sort((a, b) =>
    cmpN(a.g[key] || "\uffff", b.g[key] || "\uffff") ||
    cmp(a.g.t, b.g.t));
  return folders.concat(desc ? games.reverse() : games);
}

// ------------------------------------------------------------------ game folders, manuals, extras
// A game opens as a folder too (Explore): Play, its manual, its Extras, Uninstall.
const RUNS_TEXT = (g) => ({ rb: "Rust-DOS, built-in Windows", rd: "Rust-DOS", pc: "This PC's Windows",
  exo: g.eb ? `eXo's ${g.eb}` : g.c === "w9x" ? "eXo's DOSBox-X" : "eXo's DOSBox" }[g.r] || "");
const collNode = (c) => child(ROOT, { type: "coll", c });
const gameNode = (g) => child(collNode(g.c), { type: "game", g });
const extrasNode = (g, parent) => child(parent || gameNode(g), { type: "extras", g, sub: "" });
const EXTRAS = new Map();           // "id|sub" -> items, once listed
const exKey = (n) => `${n.g.id}|${n.sub}`;
async function loadExtras(n) {
  const r = await api(`/api/extras?id=${encodeURIComponent(n.g.id)}&sub=${encodeURIComponent(n.sub)}`);
  EXTRAS.set(exKey(n), r.items);
}
function gameFolderItems(g) {
  const out = [];
  if (g.i || !isExo(g)) out.push({ kind: "action", name: `Play ${g.t}`, icon: gameIcon(g), open: () => launch(g.id),
    desc: g.r ? `Plays in ${RUNS_TEXT(g)}.` : "" });
  else out.push({ kind: "action", name: `Install ${g.t}`, icon: "setupapp", open: () => setupGame(g.id), desc: "Installs the game with eXo's setup." });
  if (g.m) out.push({ kind: "file", g, src: "m", rel: "", name: `${g.t} Manual${g.me}`, ext: g.me.slice(1) });
  if (g.x) out.push({ kind: "folder", node: extrasNode(g) });
  if (g.i && isExo(g)) out.push({ kind: "action", name: `Uninstall ${g.t}`, icon: "setupapp", open: () => setupGame(g.id),
    desc: "eXo's setup menu: configure settings or uninstall the game." });
  return out;
}
function extrasItems(n) {
  const list = EXTRAS.get(exKey(n));
  if (!list) return [];
  return list.map((f) => f.d
    ? { kind: "folder", node: child(n, { type: "extras", g: n.g, sub: n.sub ? `${n.sub}/${f.n}` : f.n }) }
    : { kind: "file", g: n.g, src: "x", rel: n.sub ? `${n.sub}/${f.n}` : f.n, name: f.n, size: f.s, ext: extOf(f.n) });
}
const extOf = (n) => (/\.([^.\\/]+)$/.exec(n)?.[1] || "").toLowerCase();

// What a file is, and what opens it
const FTYPES = [
  [["txt", "nfo", "diz", "asc", "ini", "cfg", "log", "me", "1st", "now", "faq", "lst", "bat", "cmd"], "text", "notepad", "Text Document"],
  [["pdf"], "doc", "pdf", "PDF Document"],
  [["htm", "html"], "doc", "html", "HTML Document"],
  [["jpg", "jpeg", "png", "gif", "bmp", "webp"], "image", "image", "Image"],
  [["mp3", "ogg", "opus", "wav", "flac", "m4a"], "audio", "audio", "Sound"],
  [["mid", "midi", "rmi"], "ext", "midi", "MIDI Sequence"],
  [["mp4", "m4v", "webm", "ogv"], "video", "video", "Video Clip"],
  [["avi", "mpg", "mpeg", "mkv", "wmv", "mov"], "ext", "video", "Video Clip"],
  [["doc", "rtf", "wri", "docx"], "ext", "wdoc", "Document"],
  [["exe", "com"], "ext", "app", "Application"],
];
function ftype(ext) {
  for (const [exts, kind, icon, type] of FTYPES) if (exts.includes(ext)) return { kind, icon, type: ext === "bat" ? "MS-DOS Batch File" : type };
  return { kind: "ext", icon: "unknown", type: ext ? `${ext.toUpperCase()} File` : "File" };
}
// .bat files in Extras are eXo's alternate launchers: they run, not open in Notepad
const fileKind = (it) => (it.ext === "bat" || it.ext === "cmd" ? "ext" : ftype(it.ext).kind);
const fileUrl = (it) => it.src === "m"
  ? `/m/${encodeURIComponent(it.g.id)}/${encodeURIComponent(it.name)}`
  : `/x/${encodeURIComponent(it.g.id)}/${it.rel.split("/").map(encodeURIComponent).join("/")}`;
const fmtSize = (n) => (n == null ? "" : n < 1024 ? `${n} bytes` : `${Math.max(1, Math.round(n / 1024)).toLocaleString()}KB`);
function openFile(it, siblings = []) {
  const k = fileKind(it);
  if (k === "text") return openNotepad(it);
  if (k === "doc") return openDocument(it);
  if (k === "image") return openImaging(it, siblings.filter((s) => s.kind === "file" && fileKind(s) === "image"));
  if (k === "audio" || k === "video") {
    const list = siblings.filter((s) => s.kind === "file" && fileKind(s) === k);
    return openMediaPlayer(list.length ? list : [it], Math.max(0, list.indexOf(it)));
  }
  openExternal(it);
}
async function openExternal(it) {
  if (DEMO) return;
  try { await api("/api/openfile", { id: it.g.id, kind: it.src, p: it.rel }); }
  catch (e) { msgBox(it.name, esc(e.message), "error"); }
}
const openManual = (g) => openFile({ kind: "file", g, src: "m", rel: "", name: `${g.t} Manual${g.me}`, ext: g.me.slice(1) });

// Notepad: text the way DOS wrote it (code page 437 for .nfo/.diz art)
const CP437 = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ";
function decodeText(buf, ext) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder("utf-8").decode(b.subarray(3));
  const dos = () => { let s = ""; for (const c of b) s += c < 128 ? String.fromCharCode(c) : CP437[c - 128]; return s; };
  if (["nfo", "diz", "asc"].includes(ext)) return dos();
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch {}
  let box = 0, high = 0;
  for (const c of b) if (c >= 128) { high++; if (c >= 0xb0 && c <= 0xdf) box++; }
  return high && box / high > 0.5 ? dos() : new TextDecoder("windows-1252").decode(b);
}
function openTextWindow(title, text, nfo = false) {
  const W = createWindow({ title: `${title} - Notepad`, icon: "notepadapp", w: 680, h: 480 });
  W.body.innerHTML = `<div class="menubar" style="flex:none"></div><textarea class="notepad${nfo ? " nfo" : ""}" readonly spellcheck="false" wrap="off"></textarea>`;
  const ta = $("textarea", W.body);
  ta.value = text;
  let wrap = false;
  menuBar($(".menubar", W.body), {
    File: () => [{ label: "&Close", action: () => W.close() }],
    Edit: () => [{ label: "&Copy", action: () => navigator.clipboard?.writeText(ta.value.slice(ta.selectionStart, ta.selectionEnd)) },
      { label: "Select &All", action: () => { ta.focus(); ta.select(); } }, { sep: true },
      { label: "&Word Wrap", check: wrap, action: () => { wrap = !wrap; ta.wrap = wrap ? "soft" : "off"; } }],
    Search: () => [{ label: "&Find...", action: () => {
      const q = prompt("Find what:"); if (!q) return;
      const i = ta.value.toLowerCase().indexOf(q.toLowerCase(), ta.selectionEnd);
      if (i >= 0) { ta.focus(); ta.setSelectionRange(i, i + q.length); } else msgBox("Notepad", `Cannot find "${esc(q)}"`, "info");
    } }],
    Help: () => [{ label: "&About Notepad", action: showAbout }],
  });
  return W;
}
async function openNotepad(it) {
  try {
    const r = await fetch(fileUrl(it));
    if (!r.ok) throw new Error(`Cannot find the file '${it.name}'.`);
    openTextWindow(it.name, decodeText(await r.arrayBuffer(), it.ext), true);
  } catch (e) { msgBox("Notepad", esc(e.message), "error"); }
}
function openDocument(it) {
  const pdf = it.ext === "pdf";
  const W = createWindow({ title: pdf ? it.name : `${it.name} - Microsoft Internet Explorer`, icon: pdf ? "pdf" : "explorer", w: 860, h: 620 });
  W.body.innerHTML = `<iframe class="docframe sunken" src="${esc(fileUrl(it))}"></iframe>`;
  W.toggleMax();
}
function openImaging(it, list) {
  if (!list.includes(it)) list = [it];
  let i = list.indexOf(it), fit = true;
  const W = createWindow({ title: "", icon: "imaging", w: 760, h: 560 });
  W.body.innerHTML = `<div class="menubar" style="flex:none"></div>
    <div class="imgbar"><button class="btn pv"><span>&lt; Previous</span></button><button class="btn nx"><span>Next &gt;</span></button>
      <button class="btn ft"><span>Best Fit</span></button><button class="btn ac"><span>Actual Size</span></button></div>
    <div class="imgview sunken"><img alt=""></div><div class="statusbar"><div class="s1"></div><div class="grip-r">o</div></div>`;
  const show = () => {
    const cur = list[i];
    W.setTitle(`${cur.name} - Imaging`);
    const im = $(".imgview img", W.body);
    im.src = fileUrl(cur);
    im.className = fit ? "fit" : "";
    $(".s1", W.body).textContent = `${i + 1} of ${list.length}  ${fmtSize(cur.size)}`;
    $(".pv", W.body).disabled = i === 0; $(".nx", W.body).disabled = i === list.length - 1;
  };
  $(".pv", W.body).onclick = () => { if (i > 0) { i--; show(); } };
  $(".nx", W.body).onclick = () => { if (i < list.length - 1) { i++; show(); } };
  $(".ft", W.body).onclick = () => { fit = true; show(); };
  $(".ac", W.body).onclick = () => { fit = false; show(); };
  W.el.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") $(".nx", W.body).click(); if (e.key === "ArrowLeft") $(".pv", W.body).click(); });
  menuBar($(".menubar", W.body), { File: () => [{ label: "&Close", action: () => W.close() }],
    View: () => [{ label: "&Best Fit", radio: fit, action: () => { fit = true; show(); } }, { label: "&Actual Size", radio: !fit, action: () => { fit = false; show(); } }],
    Help: () => [{ label: "&About Imaging", action: showAbout }] });
  show();
}
const hms = (s) => (isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");
// list: files (or eXo's theme music: items with their own url, and the game for its box art);
// opts.music: the one music window, a new one takes its place; opts.shuffle: Play > Shuffle is there
let MUSIC_WIN = null;
function openMediaPlayer(list, start, opts = {}) {
  let i = start;
  const video = fileKind(list[0]) === "video";
  if (opts.music) MUSIC_WIN?.close();
  const W = createWindow({ title: "", icon: opts.music ? "jukebox" : "mplayerapp", w: video ? 720 : 420, h: video ? 520 : 360 });
  if (opts.music) { MUSIC_WIN = W; miniPlayer(W); }
  W.body.innerHTML = `<div class="menubar" style="flex:none"></div>
    <div class="mpscreen ${video ? "" : "audio"}">${video ? "<video></video>" : `<audio></audio><span class="mpic">${img("audio")}</span><div class="mpname"></div>`}</div>
    ${video || list.length < 2 ? "" : `<div class="mplist sunken"></div>`}
    <div class="mpbar"><input type="range" class="seek" min="0" max="1000" value="0">
      <div class="mpbtns"><button class="btn mpb pl" title="Play"><span>\u25b6</span></button><button class="btn mpb pa" title="Pause"><span>\u2759\u2759</span></button><button class="btn mpb st" title="Stop"><span>\u25a0</span></button>
        <div class="tbsep"></div><button class="btn mpb pr" title="Previous"><span>\u23ee</span></button><button class="btn mpb nx" title="Next"><span>\u23ed</span></button>
        <span class="mptime"></span><span class="mpvol" data-tip="Volume">${img("volume", 16)}<input type="range" class="vol" min="0" max="100"></span></div></div>`;
  const m = $(video ? "video" : "audio", W.body), seek = $(".seek", W.body);
  // the volume, kept for every player (localStorage "mpvol", 0 to 100); the mini player's slider follows it
  const vol = $(".vol", W.body);
  W.setVol = (v) => {
    v = Math.max(0, Math.min(100, Math.round(v)));
    m.volume = v / 100; vol.value = v; store.set("mpvol", v);
    const mv = W.mini && $(".mvol", W.mini); if (mv) mv.value = v;
  };
  vol.oninput = () => W.setVol(+vol.value);
  W.setVol(store.get("mpvol", 100));
  const load = (play = true) => {
    const cur = list[i];
    W.setTitle(`${cur.name} - ${opts.music ? "Game Music" : "Media Player"}`);
    m.src = cur.url || fileUrl(cur);
    W.onTrack?.(cur);
    if (!video) {
      $(".mpname", W.body).textContent = cur.name;
      const ic = $(".mpic", W.body);
      if (cur.g) {
        const a = new Image();
        a.alt = ""; a.className = "mpart";
        a.onerror = () => { ic.innerHTML = img("audio"); };
        a.src = `/img?id=${encodeURIComponent(cur.g.id)}&s=192`;
        ic.replaceChildren(a);
      }
    }
    $(".mplist div.sel", W.body)?.scrollIntoView({ block: "nearest" });
    $$(".mplist div", W.body).forEach((d, j) => d.classList.toggle("sel", j === i));
    if (play) m.play().catch(() => {});
  };
  const lst = $(".mplist", W.body);
  if (lst) list.forEach((f, j) => { const d = el("div", "", esc(f.name)); d.ondblclick = () => { i = j; load(); }; lst.appendChild(d); });
  $(".pl", W.body).onclick = () => m.play().catch(() => {});
  $(".pa", W.body).onclick = () => m.pause();
  $(".st", W.body).onclick = () => { m.pause(); m.currentTime = 0; };
  $(".pr", W.body).onclick = () => { if (i > 0) { i--; load(); } };
  $(".nx", W.body).onclick = () => { if (i < list.length - 1) { i++; load(); } };
  m.onended = () => { if (i < list.length - 1) { i++; load(); } };
  let dragging = false;
  seek.onmousedown = () => { dragging = true; };
  seek.onchange = () => { dragging = false; if (m.duration) m.currentTime = seek.value / 1000 * m.duration; };
  m.ontimeupdate = () => {
    if (!dragging && m.duration) seek.value = Math.round(m.currentTime / m.duration * 1000);
    $(".mptime", W.body).textContent = `${hms(m.currentTime)} / ${hms(m.duration)}`;
  };
  m.onplay = m.onpause = () => W.onPlaying?.(!m.paused);
  W.onClose = () => { m.pause(); m.removeAttribute("src"); m.load(); if (MUSIC_WIN === W) MUSIC_WIN = null; W.mini?.remove(); };
  // Shuffle: the list in a new order, from its first
  const reshuffle = () => {
    for (let j = list.length - 1; j > 0; j--) { const k = Math.floor(Math.random() * (j + 1)); [list[j], list[k]] = [list[k], list[j]]; }
    $$(".mplist div", W.body).forEach((d, j) => { d.textContent = list[j].name; });
    i = 0; load();
  };
  menuBar($(".menubar", W.body), { File: () => [{ label: "&Close", action: () => W.close() }],
    Play: () => [{ label: "&Play", action: () => m.play().catch(() => {}) }, { label: "P&ause", action: () => m.pause() }, { label: "&Stop", action: () => $(".st", W.body).click() },
      ...(opts.shuffle && list.length > 1 ? [{ sep: true }, { label: "S&huffle", action: reshuffle }] : [])],
    Help: () => [{ label: "&About Media Player", action: showAbout }] });
  load();
}
// Game Music's mini player: while its window is minimized, a strip on the taskbar beside the clock with the
// game's box art and name (a click on them brings the window back), Previous, Play/Pause and Next
function miniPlayer(W) {
  const mini = el("div", "mini", `<div class="grip"></div><span class="mpic16"></span><span class="mname"></span>
    <button class="btn minib mpv" data-tip="Previous"><span>\u23ee</span></button><button class="btn minib mpp" data-tip="Pause"><span>\u2759\u2759</span></button>
    <button class="btn minib mnx" data-tip="Next"><span>\u23ed</span></button><input type="range" class="mvol" min="0" max="100" data-tip="Volume">
    <button class="btn minib mup" data-tip="Restore"><span>\u25ad</span></button>`);
  mini.style.display = "none";
  mini.onmousedown = (e) => e.stopPropagation();
  $("#tray").before(mini);
  W.mini = mini;
  const click = (sel) => $(sel, W.body)?.click();
  const back = () => { mini.style.display = "none"; W.task.style.display = ""; };
  const restore = () => { back(); W.restore(); };
  $(".mpv", mini).onclick = () => click(".pr");
  $(".mnx", mini).onclick = () => click(".nx");
  $(".mpp", mini).onclick = () => { const a = $("audio", W.body); if (a.paused) click(".pl"); else click(".pa"); };
  $(".mup", mini).onclick = restore;
  const mv = $(".mvol", mini);
  mv.value = store.get("mpvol", 100);
  mv.oninput = () => W.setVol?.(+mv.value);
  $(".mname", mini).onclick = restore;
  $(".mpic16", mini).onclick = restore;
  W.onTrack = (cur) => {
    $(".mname", mini).textContent = cur.name;
    $(".mname", mini).dataset.tip = cur.name;
    const ic = $(".mpic16", mini);
    if (cur.g) {
      const a = new Image();
      a.alt = ""; a.onerror = () => { ic.innerHTML = img("jukebox", 16); };
      a.src = `/img?id=${encodeURIComponent(cur.g.id)}&s=192`;
      ic.replaceChildren(a);
    } else ic.innerHTML = img("jukebox", 16);
  };
  W.onPlaying = (on) => {
    const b = $(".mpp", mini);
    b.firstElementChild.textContent = on ? "\u2759\u2759" : "\u25b6";
    b.dataset.tip = on ? "Pause" : "Play";
  };
  const min = W.minimize, act = W.activate;
  W.minimize = () => { min(); W.task.style.display = "none"; mini.style.display = ""; };
  // to the mini player at once, without the window flying to the taskbar (a folder's Theme Music link)
  W.toMini = () => {
    W.el.classList.add("min"); W.el.classList.remove("active"); W.task.classList.remove("pressed");
    W.task.style.display = "none"; mini.style.display = "";
    topWindow()?.activate();
  };
  W.activate = () => { if (mini.style.display !== "none") back(); act(); };
}
// eXo's theme music for games: one game's (its menu), or a shuffled playlist (Start > Programs > Game Music)
const musicItem = (g) => ({ name: g.t + (g.y && !g.t.endsWith(`(${g.y})`) ? ` (${g.y})` : ""), ext: "mp3", url: `/music?id=${encodeURIComponent(g.id)}`, g });
// mini: straight to the taskbar's mini player, the window not shown
function playMusic(games, shuffle, mini) {
  const list = games.map(musicItem);
  if (!list.length) return;
  if (shuffle) for (let j = list.length - 1; j > 0; j--) { const k = Math.floor(Math.random() * (j + 1)); [list[j], list[k]] = [list[k], list[j]]; }
  openMediaPlayer(list, 0, { music: true, shuffle });
  if (MUSIC_WIN && list.length === 1) MUSIC_WIN.gid = games[0].id;   // one game's theme (a folder's Music link stops it)
  if (mini) MUSIC_WIN?.toMini();
}
function musicMenu() {
  const all = ALL.filter((g) => g.mu), inst = all.filter((g) => g.i), fav = all.filter((g) => isFav(g.id));
  const row = (label, gs) => ({ label: `${label} (${gs.length.toLocaleString()})`, icon: "jukebox", disabled: !gs.length, action: () => playMusic(gs, true) });
  return [row("&All Games", all), row("&Installed Games", inst), row("&Favorites", fav)];
}
function gameSubmenu(g) {
  const out = [];
  if (g.i) out.push({ label: `Play ${g.t}`, icon: gameIcon(g), action: () => launch(g.id) });
  else out.push({ label: `Install ${g.t}`, icon: "setupapp", action: () => setupGame(g.id) });
  if (g.m) out.push({ label: `${g.t} Manual`, icon: ftype(g.me.slice(1)).icon, action: () => openManual(g) });
  if (g.x) out.push({ label: "Extras", icon: "folder", action: () => openFolder(extrasNode(g)) });
  if (g.i) out.push({ sep: true }, { label: `Uninstall ${g.t}`, icon: "setupapp", action: () => setupGame(g.id) });
  return out;
}

// ------------------------------------------------------------------ item views
// A folder with this many items or more draws only those on screen (and a few around), each in a cell of
// fixed size; smaller folders draw them all and let the page lay them out.
const VIRTUAL_FROM = 400;
// Details view's columns for games: each folder shows its own set at first; a right-click on the headers
// shows or hides any of these (kept a set of columns, in localStorage "cols")
const GAME_COLS = [["t", "Name", 280], ["y", "Year", 54], ["d", "Developer", 180], ["p", "Publisher", 180], ["g", "Genre", 130],
  ["type", "Type", 130], ["r", "Plays in", 170], ["in", "In Folder", 150], ["rt", "Rating", 140], ["ps", "Time Played", 110],
  ["pn", "Times", 50], ["pl", "Last Played", 120]];
const DEFAULT_COLS = [["t", "Name", 280], ["y", "Year", 54], ["d", "Developer", 180], ["p", "Publisher", 180], ["type", "Type", 130], ["r", "Plays in", 170]];
function renderItems(container, items, view, opts) {
  container.innerHTML = "";
  container.onscroll = null;
  container._ro?.disconnect();
  container._ro = null;
  // selected: the set; idx: the focused one (dotted line); anchor: where a Shift range starts
  const sel = { idx: -1, set: new Set(), anchor: -1 };
  const els = [];          // the items' elements by index; a big folder has only those drawn now
  const n = items.length;
  const virt = n >= VIRTUAL_FROM;
  const details = view === "details";
  const base = opts.columns || DEFAULT_COLS, pool = opts.pool || base, colSig = base.map((c) => c[0]).join(",");
  const colKeys = (store.get("cols", {})[colSig] || base.map((c) => c[0])).filter((k) => pool.some((c) => c[0] === k));
  if (!colKeys.includes("t")) colKeys.unshift("t");
  const cols = colKeys.map((k) => base.find((c) => c[0] === k) || pool.find((c) => c[0] === k));   // the folder's own widths first
  const setCols = (keys) => { const all = store.get("cols", {}); if (keys) all[colSig] = keys; else delete all[colSig]; store.set("cols", all); opts.onColumns?.(); };
  let lay = null;          // a big folder's layout: cell sizes, and columns or rows
  const setSel = (set, focus = sel.idx, scroll = false) => {
    const old = sel.set;
    let changed = focus !== sel.idx || old.size !== set.size;
    sel.set = set;
    for (const i of old) if (!set.has(i)) { els[i]?.classList.remove("sel"); changed = true; }
    for (const i of set) if (!old.has(i)) { els[i]?.classList.add("sel"); changed = true; }
    if (focus !== sel.idx) { els[sel.idx]?.classList.remove("focus"); sel.idx = focus; els[focus]?.classList.add("focus"); }
    if (scroll) reveal(sel.idx);
    if (changed) opts.onSelect?.(set.size ? items[set.has(sel.idx) ? sel.idx : set.values().next().value] : null, set.size);
  };
  const select = (i, scroll = true) => { sel.anchor = i; setSel(items[i] ? new Set([i]) : new Set(), i, scroll); };
  const range = (a, b) => { const r = new Set(); for (let k = Math.min(a, b); k <= Math.max(a, b); k++) r.add(k); return r; };
  const selectedAll = () => [...sel.set].sort((a, b) => a - b).map((i) => items[i]);
  // the icon (or picture) and the name of an item: what a click or the selection box hits
  const partsOf = (e) => {
    const lbs = $$(".lb > span", e).filter((x) => x.offsetWidth);
    return [$(".thumb", e) || $(".icw", e), ...(lbs.length ? lbs : $$(".lb", e))].filter(Boolean);
  };
  const open = (i) => items[i] && opts.onOpen(items[i]);

  // one item's element: a table row in Details, else an icon with its name
  const small = view === "list" || view === "small";
  const lw = view === "thumbs" ? 108 : view === "large" ? 71 : 0;
  const makeRow = (it) => {
    const tr = el("tr");
    const g = it.kind === "game" ? it.g : null;
    const cell = (k) => {
      if (k === "t") return `<td class="n">${icw(itemIcon(it), 16, false, exoBadge(it))}<span class="lb">${esc(itemName(it))}</span></td>`;
      if (k === "type") return `<td>${g ? COLL_TYPE[g.c] : it.kind === "applet" ? "Control Panel applet" : it.kind === "file" ? ftype(it.ext).type
        : it.kind === "action" ? "Shortcut" : "File Folder"}</td>`;
      if (k === "size") return `<td style="text-align:right">${it.kind === "file" ? fmtSize(it.size) : ""}</td>`;
      if (k === "r") return `<td>${g ? esc(RUNS_TEXT(g)) : ""}</td>`;
      if (k === "in") return `<td>${g ? esc(COLL_NAME[g.c]) : ""}</td>`;
      if (k === "ps") return `<td>${g && PLAYS[g.id] ? esc(fmtTime(PLAYS[g.id].secs)) : ""}</td>`;
      if (k === "pn") return `<td style="text-align:right">${g && PLAYS[g.id] ? PLAYS[g.id].n : ""}</td>`;
      if (k === "pl") return `<td>${g && PLAYS[g.id] ? esc(PLAYS[g.id].last) : ""}</td>`;
      if (k === "rt") return `<td>${g ? esc(ratingText(g)) : ""}</td>`;
      return `<td>${g ? esc(g[k]) : ""}</td>`;
    };
    tr.innerHTML = cols.map(([k]) => cell(k)).join("");
    return tr;
  };
  const makeIcon = (it) => {
    const d = el("div", "item");
    // names cut with "...": icons after two lines; List and Small Icons on one line in the 220px item
    // (194px is left for the name; the page's font has no "…" for CSS's ellipsis to draw)
    const short = lw ? fitLabel(itemName(it), lw) : small ? fitLabel(itemName(it), 194, 1) : itemName(it);
    const lb = lw ? `<span class="lb"><span class="short">${esc(short)}</span><span class="full">${esc(itemName(it))}</span></span>` : `<span class="lb">${esc(short)}</span>`;
    if (view === "thumbs" && it.kind === "game" && !OURS.includes(it.g.c)) {
      // a big folder asks for the picture once scrolling rests (loadThumbs), not for each one a scrollbar drag passes
      d.innerHTML = `<div class="thumb"><img class="art" loading="lazy" decoding="async" ${virt ? "data-src" : "src"}="/img?id=${encodeURIComponent(it.g.id)}&s=192" alt=""
        onerror="this.replaceWith(Object.assign(document.createElement('img'),{src:'${icoUrl(itemIcon(it))}',width:32,height:32}))"></div>${lb}`;
    } else if (view === "thumbs" && it.kind === "file" && fileKind(it) === "image") {
      d.innerHTML = `<div class="thumb"><img class="art" loading="lazy" src="${esc(fileUrl(it))}" alt=""></div>${lb}`;
    } else if (view === "thumbs") {
      d.innerHTML = `<div class="thumb">${icw(itemIcon(it), 32, false, exoBadge(it))}</div>${lb}`;
    } else {
      d.innerHTML = `${icw(itemIcon(it), small ? 16 : 32, false, exoBadge(it))}${lb}`;
    }
    if (short !== itemName(it)) d.dataset.tip = itemName(it);   // a name cut short: the whole of it when pointed at
    return d;
  };
  const wire = (e, i) => {
    e.onmousedown = (ev) => {
      container.focus(); ev.stopPropagation();
      if (ev.button === 0 && ev.shiftKey && sel.anchor >= 0) {          // Shift: from the anchor to here (Ctrl+Shift: added)
        const r = range(sel.anchor, i);
        if (ev.ctrlKey) for (const k of sel.set) r.add(k);
        setSel(r, i);
      } else if (ev.button === 0 && ev.ctrlKey) {                      // Ctrl: add or take away
        const r = new Set(sel.set);
        if (r.has(i)) r.delete(i); else r.add(i);
        sel.anchor = i; setSel(r, i);
      } else if (ev.button !== 0 && sel.set.has(i)) setSel(sel.set, i); // a right-click keeps the selection
      else select(i, false);
    };
    e.ondblclick = () => open(i);
    e.oncontextmenu = (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      if (!sel.set.has(i)) select(i, false);
      const its = selectedAll();
      openMenu(its.length > 1 ? itemsMenu(its, opts) : itemMenu(items[i], opts), ev.clientX, ev.clientY);
    };
  };
  const build = (i) => {
    const e = details ? makeRow(items[i]) : makeIcon(items[i]);
    wire(e, i);
    if (sel.set.has(i)) e.classList.add("sel");
    if (sel.idx === i) e.classList.add("focus");
    els[i] = e;
    return e;
  };

  let wrap = null, tbody = null;
  if (!n) {
    opts.onSelect?.(null);
  } else if (details) {
    const t = el("table", "details");
    t.innerHTML = "<colgroup>" + cols.map((c) => `<col style="width:${c[2]}px">`).join("") + "</colgroup>";
    const head = el("tr");
    for (const [k, label] of cols) {
      const th = el("th", null, esc(label));
      th.onclick = () => opts.onSort?.(k);
      head.appendChild(th);
    }
    head.onmousedown = (e) => { if (e.button === 2) e.stopPropagation(); };
    head.oncontextmenu = (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      openMenu([...pool.map(([k, label]) => ({ label, check: colKeys.includes(k), disabled: k === "t",
          action: () => setCols(colKeys.includes(k) ? colKeys.filter((x) => x !== k) : [...colKeys, k]) })),
        { sep: true }, { label: "&Reset Columns", disabled: !store.get("cols", {})[colSig], action: () => setCols(null) }], ev.clientX, ev.clientY);
    };
    t.appendChild(el("thead")).appendChild(head);
    tbody = el("tbody");
    if (!virt) for (let i = 0; i < n; i++) tbody.appendChild(build(i));
    t.appendChild(tbody);
    container.appendChild(t);
  } else {
    wrap = el("div", "view-" + view);
    if (!virt) {
      const frag = document.createDocumentFragment();
      for (let i = 0; i < n; i++) frag.appendChild(build(i));
      wrap.appendChild(frag);
    }
    container.appendChild(wrap);
  }

  // ---- a big folder: the cells' sizes from a sample item, then only what's in sight is drawn
  const px = (v) => parseFloat(v) || 0;
  const measure = () => {
    if (details) {
      const tr = build(0);
      tbody.replaceChildren(tr);
      lay = { rowH: tr.offsetHeight || 17, head: tbody.parentNode.tHead.offsetHeight, nameW: cols[0][2] };
      tr.remove(); els.length = 0;
      return;
    }
    const probe = build(0);
    // a name of two lines: the most a cell shows (the selected one's full name goes over the cell below)
    const s = $(".short", probe);
    if (s) s.textContent = fitLabel("Mmmmmmmmmm Mmmmmmmmmm Mmmmmmmmmm Mmmmmmmmmm", lw);
    wrap.replaceChildren(probe);
    const cs = getComputedStyle(probe), ws = getComputedStyle(wrap);
    const gapX = px(ws.columnGap), gapY = px(ws.rowGap);
    lay = {
      w: probe.offsetWidth, h: probe.offsetHeight, mL: px(cs.marginLeft), mT: px(cs.marginTop),
      padL: px(ws.paddingLeft), padT: px(ws.paddingTop), padR: px(ws.paddingRight), padB: px(ws.paddingBottom),
      gapX, gapY,
    };
    lay.colP = lay.w + lay.mL + px(cs.marginRight) + gapX;
    lay.rowP = lay.h + lay.mT + px(cs.marginBottom) + gapY;
    probe.remove(); els.length = 0;
    wrap.classList.add("virt");
  };
  // columns across (or, in List, rows down) for the folder's size now
  const arrange = () => {
    if (details) return;
    if (view === "list") {
      lay.rows = Math.max(1, Math.floor((container.clientHeight - lay.padT - lay.padB + lay.gapY) / lay.rowP));
      lay.cols = Math.ceil(n / lay.rows);
      wrap.style.width = `${lay.padL + lay.cols * lay.colP + lay.padR}px`;
    } else {
      lay.cols = Math.max(1, Math.floor((container.clientWidth - lay.padL - lay.padR + lay.gapX) / lay.colP));
      lay.rows = Math.ceil(n / lay.cols);
      wrap.style.height = `${lay.padT + lay.rows * lay.rowP - lay.gapY + lay.padB}px`;
    }
  };
  // where item i's cell is, in the folder's scrolling area
  const cellRect = (i) => {
    if (details) return { x: 0, y: lay.head + i * lay.rowH, w: lay.nameW, h: lay.rowH };
    const [c, r] = view === "list" ? [Math.floor(i / lay.rows), i % lay.rows] : [i % lay.cols, Math.floor(i / lay.cols)];
    return { x: lay.padL + c * lay.colP + lay.mL, y: lay.padT + r * lay.rowP + lay.mT, w: lay.w, h: lay.h, c, r };
  };
  const drawn = new Set();
  let shown = [-1, -1];
  const paint = (force) => {
    if (!lay) return;
    const c = container;
    let a, b;
    if (details) {
      a = Math.floor((c.scrollTop - lay.head) / lay.rowH) - 10;
      b = Math.ceil((c.scrollTop + c.clientHeight) / lay.rowH) + 10;
    } else if (view === "list") {
      a = (Math.floor((c.scrollLeft - lay.padL) / lay.colP) - 1) * lay.rows;
      b = (Math.ceil((c.scrollLeft + c.clientWidth) / lay.colP) + 1) * lay.rows;
    } else {
      a = (Math.floor((c.scrollTop - lay.padT) / lay.rowP) - 1) * lay.cols;
      b = (Math.ceil((c.scrollTop + c.clientHeight) / lay.rowP) + 1) * lay.cols;
    }
    a = Math.max(0, a); b = Math.min(n, b);
    if (!force && a === shown[0] && b === shown[1]) return;
    shown = [a, b];
    for (const i of drawn) if (i < a || i >= b) {
      const im = view === "thumbs" && els[i]?.querySelector("img.art[src]");
      if (im && !im.complete) { im.onerror = null; im.removeAttribute("src"); }   // gone from sight before it came: not wanted now
      els[i]?.remove(); delete els[i]; drawn.delete(i);
    }
    if (details) {
      // rows a..b between two spacers as tall as the rows left out
      const sp = (h) => { const tr = el("tr", "vsp"); tr.innerHTML = `<td colspan="${cols.length}" style="height:${h}px;padding:0"></td>`; if (!h) tr.style.display = "none"; return tr; };
      const rows = [];
      for (let i = a; i < b; i++) { rows.push(els[i] || build(i)); drawn.add(i); }
      tbody.replaceChildren(sp(a * lay.rowH), ...rows, sp((n - b) * lay.rowH));
      return;
    }
    const frag = document.createDocumentFragment();
    for (let i = a; i < b; i++) {
      if (els[i] && !force) continue;
      const e = els[i] || build(i);
      const r = cellRect(i);
      e.style.left = `${r.x - lay.mL}px`;
      e.style.top = `${r.y - lay.mT}px`;
      if (!small) e.style.height = `${lay.h}px`;
      if (!e.parentNode) frag.appendChild(e);
      drawn.add(i);
    }
    wrap.appendChild(frag);
    if (view === "thumbs") { clearTimeout(thumbTimer); if (Date.now() - lastScroll > 100) loadThumbs(); else thumbTimer = setTimeout(loadThumbs, 110); }
  };
  // Thumbnails: the pictures of what's drawn, once scrolling has rested for a moment
  let thumbTimer = 0, lastScroll = 0;
  const loadThumbs = () => {
    for (const i of drawn) {
      const im = els[i]?.querySelector("img[data-src]");
      if (im) { im.src = im.dataset.src; im.removeAttribute("data-src"); }
    }
  };
  // bring item i into sight
  const reveal = (i) => {
    if (!items[i]) return;
    if (!virt) { els[i]?.scrollIntoView({ block: "nearest" }); return; }
    const r = cellRect(i), c = container, top = details ? lay.head : 0;
    if (r.y - top < c.scrollTop) c.scrollTop = r.y - top;
    else if (r.y + r.h > c.scrollTop + c.clientHeight) c.scrollTop = r.y + r.h - c.clientHeight;
    if (view === "list") {
      if (r.x < c.scrollLeft) c.scrollLeft = r.x;
      else if (r.x + r.w > c.scrollLeft + c.clientWidth) c.scrollLeft = r.x + r.w - c.clientWidth;
    }
    paint();
  };
  if (virt) {
    measure();
    arrange();
    container.onscroll = () => { lastScroll = Date.now(); paint(); };
    let lastW = container.clientWidth, lastH = container.clientHeight;
    container._ro = new ResizeObserver(() => {
      if (container.clientWidth === lastW && container.clientHeight === lastH) return;
      lastW = container.clientWidth; lastH = container.clientHeight;
      // the item at the top left stays there when the columns (or List's rows) change
      const c = container, list = view === "list";
      const top = details ? 0 : list ? Math.max(0, Math.floor((c.scrollLeft - lay.padL) / lay.colP)) * lay.rows
        : Math.max(0, Math.floor((c.scrollTop - lay.padT) / lay.rowP)) * lay.cols;
      arrange();
      if (!details && top) { const r = cellRect(Math.min(top, n - 1)); if (list) c.scrollLeft = r.x - lay.mL; else c.scrollTop = r.y - lay.mT; }
      paint(true);
    });
    container._ro.observe(container);
    paint(true);
  }

  // A drag on the folder's background draws the selection box (Ctrl: added); the folder scrolls when it goes past an edge
  container.onmousedown = (ev) => {
    if (!(ev.target === container || ev.target.classList.contains("view-" + view))) return;
    container.focus();
    const base = ev.ctrlKey ? new Set(sel.set) : new Set();
    if (!ev.ctrlKey) select(-1);
    if (ev.button !== 0 || !n) return;
    const cr = container.getBoundingClientRect();
    const toC = (x, y) => [x - cr.left + container.scrollLeft, y - cr.top + container.scrollTop];   // the folder's own coordinates
    const [sx, sy] = toC(ev.clientX, ev.clientY);
    // a big folder: each item's cell; else its icon and name as drawn
    const boxes = virt ? items.map((_, i) => { const r = cellRect(i); return [[r.x, r.y, r.x + r.w, r.y + r.h]]; })
      : els.map((e) => partsOf(e).map((p) => {
        const r = p.getBoundingClientRect(), [l, t] = toC(r.left, r.top);
        return [l, t, l + r.width, t + r.height];
      }));
    let box = null, last = null;
    const update = () => {
      if (!last) return;
      const [cx, cy] = toC(last.clientX, last.clientY);
      if (!box) {
        if (Math.hypot(cx - sx, cy - sy) < 3) return;
        box = el("div", "marquee fixed");
        document.body.appendChild(box);
      }
      const x0 = Math.min(sx, cx), x1 = Math.max(sx, cx), y0 = Math.min(sy, cy), y1 = Math.max(sy, cy);
      const vw = container.clientWidth, vh = container.clientHeight, ox = cr.left - container.scrollLeft, oy = cr.top - container.scrollTop;
      const vl = Math.max(x0 + ox, cr.left), vr = Math.min(x1 + ox, cr.left + vw), vt = Math.max(y0 + oy, cr.top), vb = Math.min(y1 + oy, cr.top + vh);
      Object.assign(box.style, { left: vl + "px", top: vt + "px", width: Math.max(0, vr - vl) + "px", height: Math.max(0, vb - vt) + "px" });
      const r = new Set(base);
      boxes.forEach((parts, i) => {
        if (parts.some(([l, t, rr, b]) => rr >= x0 && l <= x1 && b >= y0 && t <= y1)) { if (base.has(i)) r.delete(i); else r.add(i); }
      });
      setSel(r);
    };
    const mv = (m) => { last = m; update(); };
    const scroller = setInterval(() => {
      if (!last) return;
      const dx = last.clientX < cr.left ? -1 : last.clientX > cr.left + container.clientWidth ? 1 : 0;
      const dy = last.clientY < cr.top ? -1 : last.clientY > cr.top + container.clientHeight ? 1 : 0;
      if (dx || dy) { container.scrollLeft += dx * 16; container.scrollTop += dy * 16; update(); }
    }, 30);
    const up = () => { clearInterval(scroller); removeEventListener("mousemove", mv); removeEventListener("mouseup", up); box?.remove(); };
    addEventListener("mousemove", mv); addEventListener("mouseup", up);
  };
  container.oncontextmenu = (ev) => { ev.preventDefault(); opts.onBackground?.(ev); };
  container.tabIndex = 0;
  let typed = "", typedAt = 0;
  container.onkeydown = (ev) => {
    if (ev.key === "Backspace") { opts.onBack?.(); ev.preventDefault(); return; }
    if (ev.key === "F5") { ev.preventDefault(); opts.onRefresh?.(); return; }
    if (!n) return;
    if (ev.key === "Enter" && ev.altKey) { const it = items[sel.idx]; if (it?.kind === "game") showProps(it.g); return; }
    if (ev.key === "a" && ev.ctrlKey) { ev.preventDefault(); setSel(range(0, n - 1), Math.max(sel.idx, 0)); return; }
    if (ev.key === "Enter") { if (sel.set.size > 1) openMany(selectedAll(), opts); else open(sel.idx); return; }
    const vertical = details || view === "list";
    const keys = { ArrowRight: details ? 0 : 1, ArrowLeft: details ? 0 : -1, Home: -1e9, End: 1e9 };
    if (ev.key in keys || ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      let i = Math.max(sel.idx, 0);
      const down = ev.key === "ArrowDown";
      if (ev.key in keys) i = sel.idx < 0 ? 0 : Math.min(n - 1, Math.max(0, i + keys[ev.key]));
      else if (vertical) i = Math.min(n - 1, Math.max(0, i + (down ? 1 : -1)));
      else if (virt) { const j = i + (down ? lay.cols : -lay.cols); if (j >= 0 && j < n) i = j; }
      else {
        const cur = els[i].getBoundingClientRect();
        for (let k = i + (down ? 1 : -1); k >= 0 && k < n; k += down ? 1 : -1) {
          const r = els[k].getBoundingClientRect();
          if (Math.abs(r.left - cur.left) < 4 && (down ? r.top > cur.top : r.top < cur.top)) { i = k; break; }
        }
      }
      if (ev.shiftKey && sel.anchor >= 0) setSel(range(sel.anchor, i), i, true);
      else select(i);
      return;
    }
    if (ev.key.length === 1 && !ev.ctrlKey && !ev.altKey) {
      const now = Date.now();
      typed = now - typedAt > 900 ? ev.key.toLowerCase() : typed + ev.key.toLowerCase();
      typedAt = now;
      const start = typed.length === 1 ? sel.idx + 1 : Math.max(sel.idx, 0);
      for (let k = 0; k < n; k++) {
        const j = (start + k) % n;
        if (itemName(items[j]).toLowerCase().startsWith(typed)) { select(j); break; }
      }
    }
  };
  return { select, selected: () => (sel.set.has(sel.idx) ? items[sel.idx] : undefined), selectedAll };
}

// Opening several: folders in windows of their own; more than three games asks first
function openMany(its, opts) {
  const go = () => its.forEach((it) => (it.kind === "folder" ? openFolder(it.node) : opts.onOpen(it)));
  const games = its.filter((it) => it.kind === "game" && !it.binned).length;
  if (games > 3) msgBox("Open", `Start ${games} games at once?`, "question", [["&Yes", go, true], ["&No"]]);
  else go();
}
// The right-click menu for several selected items
function itemsMenu(its, opts) {
  const binned = its.filter((it) => it.binned).map((it) => it.g);
  if (binned.length === its.length) {
    return [{ label: "R&estore", bold: true, action: () => binned.forEach((g) => restoreShortcut(g.id)) }, { sep: true },
      { label: "Cu&t", disabled: true }, { sep: true }, { label: "&Delete", action: () => emptyBin(binned.map((g) => g.id)) },
      { sep: true }, { label: "P&roperties", disabled: true }];
  }
  const games = its.filter((it) => it.kind === "game" && !it.binned).map((it) => it.g);
  const allFav = games.length && games.every((g) => isFav(g.id));
  const removable = games.filter((g) => isExo(g) && g.i);
  return [
    { label: "&Open", bold: true, action: () => openMany(its, opts) },
    ...(games.length ? [
      allFav ? { label: "Remove from F&avorites", action: () => setFavs(games.map((g) => g.id), false) }
        : { label: "Add to F&avorites", action: () => setFavs(games.map((g) => g.id), true) },
      { sep: true },
      { label: "Se&nd To", sub: () => [{ label: "Desktop (create shortcut)", icon: "showdesk", action: () => games.forEach((g) => addShortcut(g.id)) }] },
    ] : []),
    ...(removable.length ? [{ sep: true }, { label: `U&ninstall${removable.length > 1 ? ` ${removable.length} Games` : ""}...`, action: () => uninstallGames(removable) }] : []),
    { sep: true }, { label: "Cu&t", disabled: true }, { label: "&Copy", disabled: true },
    { sep: true }, { label: "P&roperties", disabled: true },
  ];
}

function itemMenu(it, opts) {
  if (it.kind === "folder" || it.kind === "applet") {
    return [
      { label: "&Open", bold: true, action: () => opts.onOpen(it) },
      ...(it.kind === "folder" ? [{ label: "E&xplore", action: () => openFolder(it.node, { explore: true }) }] : []),
      { sep: true }, { label: "Create &Shortcut", disabled: true }, { sep: true },
      { label: "P&roperties", disabled: it.kind === "applet", action: () => showFolderProps(it.node) },
    ];
  }
  if (it.kind === "file") {
    return [{ label: "&Open", bold: true, action: () => opts.onOpen(it) },
      ...(fileKind(it) !== "ext" ? [{ label: "Open &with Windows", action: () => openExternal(it) }] : []),
      { sep: true }, { label: "Cu&t", disabled: true }, { label: "&Copy", disabled: true }, { sep: true },
      { label: "P&roperties", disabled: true }];
  }
  if (it.kind === "action") return [{ label: "&Open", bold: true, action: () => it.open() }];
  const g = it.g;
  if (it.binned) {
    return [{ label: "R&estore", bold: true, action: () => restoreShortcut(g.id) }, { sep: true },
      { label: "Cu&t", disabled: true }, { sep: true }, { label: "&Delete", action: () => emptyBin([g.id]) },
      { sep: true }, { label: "P&roperties", action: () => showProps(g) }];
  }
  const onDesk = store.get("shortcuts", []).includes(g.id);
  return [
    ...gameOpenItems(g),
    ...(isExo(g) ? [{ label: "E&xplore", action: () => openFolder(gameNode(g), { explore: true }) }] : []),
    ...(g.m ? [{ label: "&Manual", action: () => openManual(g) }] : []),
    ...(g.mu ? [{ label: "Play T&heme Music", action: () => playMusic([g]) }] : []),
    isFav(g.id) ? { label: "Remove from F&avorites", action: () => setFav(g.id, false) }
      : { label: "Add to F&avorites", action: () => setFav(g.id, true) },
    { label: "&Quick View", disabled: true },
    { sep: true },
    { label: "Se&nd To", sub: () => [
      { label: "Desktop (create shortcut)", icon: "showdesk", disabled: onDesk, action: () => addShortcut(g.id) },
    ] },
    { sep: true },
    { label: "Cu&t", disabled: true }, { label: "&Copy", disabled: true },
    { sep: true },
    { label: "Create &Shortcut", disabled: onDesk, action: () => addShortcut(g.id) },
    isExo(g) ? { label: "&Delete", disabled: true } : { label: "&Delete", action: () => removeOwnGame(g) },
    isExo(g) ? { label: "Rena&me", disabled: true } : { label: "Rena&me", action: () => renameOwnGame(g.id, g.t) },
    { sep: true },
    { label: "P&roperties", action: () => showProps(g) },
  ];
}

// ------------------------------------------------------------------ windows
let zTop = 10, cascade = 0;
const WINS = new Set();

function zoom(from, to, done) {
  const z = el("div", "zoomrect");
  document.body.appendChild(z);
  Object.assign(z.style, { left: from.left + "px", top: from.top + "px", width: from.width + "px", height: "18px" });
  z.animate([
    { left: from.left + "px", top: from.top + "px", width: from.width + "px" },
    { left: to.left + "px", top: to.top + "px", width: to.width + "px" },
  ], { duration: 170, easing: "linear" }).onfinish = () => { z.remove(); done?.(); };
}

// Caption button glyphs, pixel for pixel as Windows 98 draws them on a 16x14 button
// (rects: x, y, w, h), so they stay crisp at any screen area.
const GLYPH_RECTS = {
  min: [[4, 9, 6, 2]],
  max: [[3, 2, 9, 2], [3, 4, 1, 7], [11, 4, 1, 7], [3, 10, 9, 1]],
  restore: [[5, 1, 6, 2], [5, 3, 1, 1], [10, 3, 1, 4], [9, 6, 1, 1], [2, 4, 6, 2], [2, 6, 1, 4], [7, 6, 1, 4], [2, 9, 6, 1]],
  close: [[4, 3, 2, 1], [10, 3, 2, 1], [5, 4, 2, 1], [9, 4, 2, 1], [6, 5, 4, 1], [7, 6, 2, 1], [6, 7, 4, 1], [5, 8, 2, 1], [9, 8, 2, 1], [4, 9, 2, 1], [10, 9, 2, 1]],
};
const glyph = (k) => `<svg class="gl" width="16" height="14" viewBox="0 0 16 14" shape-rendering="crispEdges">${GLYPH_RECTS[k].map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`).join("")}</svg>`;
const EDGES = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

// Windows that open once (Control Panel's applets, a game's Properties): opening one again brings
// the open one forward. raiseOne(key) at the top of a show function, before its window is made.
let NEXT_ONE = null;
function raiseOne(key) {
  const o = [...WINS].find((w) => w.one === key);
  if (o) { o.activate(); return true; }
  NEXT_ONE = key;
  queueMicrotask(() => { NEXT_ONE = null; }); // only the window made right after this
  return false;
}

function createWindow({ title, icon, w = 640, h = 440, x, y, resizable = true, dialog = false, modal = false }) {
  const win = el("div", "window");
  const off = (cascade++ % 8) * 22;
  const vw = innerWidth, vh = innerHeight - 28;
  w = Math.min(w, vw - 8); h = Math.min(h, vh - 8);
  Object.assign(win.style, { width: w + "px", height: h + "px",
    left: (x ?? Math.max(0, Math.min(vw - w, 40 + off))) + "px", top: (y ?? Math.max(0, Math.min(vh - h, 20 + off))) + "px" });
  win.innerHTML = `<div class="titlebar">${icon ? img(icon, 16) : ""}<span class="tt"></span>
    ${dialog ? "" : `<button class="btn cbtn mn" tabindex="-1">${glyph("min")}</button><button class="btn cbtn mx" tabindex="-1">${glyph("max")}</button>`}
    <button class="btn cbtn close" tabindex="-1">${glyph("close")}</button></div><div class="wbody"></div>${resizable ? EDGES.map((e) => `<div class="rz ${e}" data-e="${e}"></div>`).join("") : ""}`;
  const W = {
    el: win, body: $(".wbody", win), dialog,
    setTitle(t) { $(".tt", win).textContent = t; if (W.task) $(".t", W.task).textContent = t; },
    setIcon(k) { const i = $(".titlebar img", win); if (i) i.src = icoUrl(k, 16); if (W.task) $("img", W.task).src = icoUrl(k, 16); },
    activate() {
      for (const o of WINS) { o.el.classList.remove("active"); o.task?.classList.remove("pressed"); }
      win.classList.remove("min");
      win.classList.add("active");
      W.task?.classList.add("pressed");
      win.style.zIndex = ++zTop;
    },
    minimize() {
      const from = win.getBoundingClientRect(), to = W.task.getBoundingClientRect();
      win.classList.add("min"); win.classList.remove("active"); W.task.classList.remove("pressed");
      zoom(from, to);
      topWindow()?.activate();
    },
    restore() {
      win.classList.remove("min");
      const to = win.getBoundingClientRect();
      win.classList.add("min");
      zoom(W.task.getBoundingClientRect(), to, () => W.activate());
    },
    toggleMax() {
      const from = win.getBoundingClientRect();
      win.classList.toggle("max");
      $(".mx", win).innerHTML = glyph(win.classList.contains("max") ? "restore" : "max");
      zoom(from, win.getBoundingClientRect());
    },
    close() { win.remove(); W.task?.remove(); W.block?.remove(); WINS.delete(W); W.onClose?.(); topWindow()?.activate(); },
  };
  if (!dialog) {
    W.task = el("button", "btn task", `${img(icon || "folder", 16)}<span class="t"></span>`);
    W.task.onmousedown = (e) => e.stopPropagation();
    W.task.onclick = () => (win.classList.contains("min") ? W.restore() : win.classList.contains("active") ? W.minimize() : W.activate());
    $("#tasks").appendChild(W.task);
    $(".mn", win).onclick = () => W.minimize();
    $(".mx", win).onclick = () => W.toggleMax();
    $(".titlebar", win).ondblclick = (e) => { if (!e.target.closest("button")) W.toggleMax(); };
  }
  if (modal) {
    // Clicks outside a modal dialog only beep, as in Windows.
    W.block = el("div");
    W.block.style.cssText = `position:fixed;inset:0;z-index:${++zTop}`;
    W.block.onmousedown = (e) => { e.stopPropagation(); sound("default"); W.activate(); };
    $("#windows").appendChild(W.block);
  }
  $(".close", win).onclick = () => W.close();
  win.addEventListener("mousedown", () => W.activate(), true);
  const drag = (e, mode) => {
    if (e.button !== 0 || win.classList.contains("max")) return;
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY, r = win.getBoundingClientRect();
    const mv = (ev) => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (mode === "move") {
        win.style.left = Math.min(innerWidth - 40, Math.max(-r.width + 60, r.left + dx)) + "px";
        win.style.top = Math.min(innerHeight - 50, Math.max(0, r.top + dy)) + "px";
      } else {
        // any edge or corner: n/s move the top or bottom, e/w the right or left side
        const minW = 200, minH = 100;
        if (mode.includes("e")) win.style.width = Math.max(minW, r.width + dx) + "px";
        if (mode.includes("s")) win.style.height = Math.max(minH, r.height + dy) + "px";
        if (mode.includes("w")) { const w = Math.max(minW, r.width - dx); win.style.width = w + "px"; win.style.left = r.right - w + "px"; }
        if (mode.includes("n")) { const h = Math.max(minH, r.height - dy); win.style.height = h + "px"; win.style.top = Math.max(0, r.bottom - h) + "px"; }
      }
    };
    // a frame (Internet Explorer's page) would take the mouse while it's over it: not while dragging
    const up = () => { removeEventListener("mousemove", mv); removeEventListener("mouseup", up); document.body.classList.remove("dragging"); };
    document.body.classList.add("dragging");
    addEventListener("mousemove", mv); addEventListener("mouseup", up);
  };
  $(".titlebar", win).onmousedown = (e) => { if (!e.target.closest("button")) drag(e, "move"); };
  if (resizable) for (const h of $$(".rz", win)) h.onmousedown = (e) => { e.stopPropagation(); drag(e, h.dataset.e); };
  W.setTitle(title);
  $("#windows").appendChild(win);
  if (NEXT_ONE) { W.one = NEXT_ONE; NEXT_ONE = null; }
  WINS.add(W);
  W.activate();
  return W;
}
function topWindow() {
  let best = null;
  for (const w of WINS) if (!w.el.classList.contains("min") && (!best || +w.el.style.zIndex > +best.el.style.zIndex)) best = w;
  return best;
}
function centre(W) {
  W.el.style.height = "auto";
  const r = W.el.getBoundingClientRect();
  W.el.style.left = Math.round((innerWidth - r.width) / 2) + "px";
  W.el.style.top = Math.max(0, Math.round((innerHeight - 28 - r.height) / 2)) + "px";
}

// ------------------------------------------------------------------ menus
let menuStack = [];
function closeMenus(level = 0) {
  while (menuStack.length > level) {
    const m = menuStack.pop();
    m.el.remove();
    m.opts.onClose?.();
  }
}
function openMenu(items, x, y, opts = {}, level = 0, fromRow = null) {
  closeMenus(level);
  const withIcons = items.some((i) => i.icon);
  const m = el("div", "menu" + (opts.start ? " start" : withIcons ? " icons" : ""));
  const rowsEl = opts.start ? el("div", "rows") : m;
  if (opts.start) { m.appendChild(el("div", "banner")); m.appendChild(rowsEl); }
  let timer = null;
  for (const it of items) {
    if (it.sep) { rowsEl.appendChild(el("div", "sep")); continue; }
    const r = el("div", "row" + (it.disabled ? " dis" : ""));
    const [text, keys] = it.label.split("\t");      // "&Full Screen\tF11": the shortcut on the right
    const label = esc(text).replace(/&amp;(.)/, "<u>$1</u>");
    r.innerHTML = (it.icon ? img(it.icon, opts.start ? 32 : 16) : "") +
      `<span>${it.bold ? "<b>" + label + "</b>" : label}</span>` + (keys ? `<span class="keys">${esc(keys)}</span>` : "") +
      (it.sub ? `<span class="arr">8</span>` : "") +
      (it.check ? `<span class="chk">a</span>` : it.radio ? `<span class="chk">h</span>` : "");
    const openSub = () => {
      const rr = r.getBoundingClientRect();
      const sub = typeof it.sub === "function" ? it.sub() : it.sub;
      openMenu(sub.length ? sub : [{ label: "(Empty)", disabled: true }], rr.right - 3, rr.top - 3, {}, level + 1, r);
    };
    r.onmouseenter = () => {
      $$(".row.hi", rowsEl).forEach((o) => o.classList.remove("hi"));
      r.classList.add("hi");
      clearTimeout(timer);
      if (menuStack[level + 1]?.fromRow === r) return;
      timer = setTimeout(() => {
        // the mouse may have gone on to another branch, and this menu closed, in the meantime
        if (!r.isConnected || !r.classList.contains("hi")) return;
        it.sub && !it.disabled ? openSub() : closeMenus(level + 1);
      }, 300);
    };
    r.onmousedown = (e) => e.stopPropagation();
    r.onclick = () => {
      if (it.disabled) return;
      if (it.sub) { clearTimeout(timer); if (menuStack[level + 1]?.fromRow !== r) openSub(); return; }
      closeMenus();
      it.action?.();
    };
    rowsEl.appendChild(r);
  }
  m.onmousedown = (e) => e.stopPropagation();
  $("#menus").appendChild(m);
  const r = m.getBoundingClientRect();
  if (x + r.width > innerWidth) x = fromRow ? fromRow.getBoundingClientRect().left - r.width + 3 : innerWidth - r.width;
  if (y + r.height > innerHeight) { y = Math.max(0, innerHeight - r.height); if (!fromRow) m.classList.add("up"); }
  m.style.left = Math.max(0, x) + "px";
  m.style.top = y + "px";
  menuStack.push({ el: m, opts, fromRow });
  return m;
}
document.addEventListener("mousedown", () => closeMenus());
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenus(); });
document.addEventListener("contextmenu", (e) => e.preventDefault());

function menuBar(bar, menus) {
  for (const name of Object.keys(menus)) {
    const mi = el("span", "mi", name.replace(/^(.)/, "<u>$1</u>"));
    bar.appendChild(mi);
    const show = () => {
      closeMenus();
      mi.classList.add("open");
      const r = mi.getBoundingClientRect();
      openMenu(menus[name](), r.left, r.bottom, { onClose: () => mi.classList.remove("open") });
    };
    mi.onmousedown = (e) => { e.stopPropagation(); mi.classList.contains("open") ? closeMenus() : show(); };
    mi.onmouseenter = () => { if ($(".mi.open", bar) && !mi.classList.contains("open")) show(); };
  }
}

// ------------------------------------------------------------------ explorer
const OPEN_FOLDERS = new Set();
const VIEWS = [["large", "Lar&ge Icons"], ["small", "S&mall Icons"], ["list", "&List"], ["details", "&Details"], ["thumbs", "T&humbnails"]];
const TB = { back: 0, forward: 1, up: 28, cut: 5, copy: 6, paste: 7, undo: 8, del: 10, props: 15, views: 20 };

// explore: open with the Folders bar (Explore, Windows Explorer), else as View > Explorer Bar was left
function openFolder(node, { explore = false } = {}) {
  const W = createWindow({ title: nodeName(node), icon: nodeIcon(node, true), w: explore ? 860 : 780, h: 520 });
  const st = { node, back: [], fwd: [], view: store.get("view", "large"), sort: "t", desc: false, web: store.get("webview", true),
    tree: explore || store.get("foldertree", false) };
  W.body.innerHTML = `<div class="coolbar">
      <div class="band menuband"><div class="menubar"></div><div class="throbber"><div></div></div></div>
      <div class="band tb"></div>
      <div class="band"><div class="addr"><span>A<u>d</u>dress</span><div class="combo sunken"><span class="ai"></span><span class="t"></span><button class="btn ddb" tabindex="-1">6</button></div></div>
        <div class="filt"><span>Fi<u>l</u>ter</span><input class="field fq" spellcheck="false" autocomplete="off" title="Show only the games with these words in their name, year, developer or publisher (Ctrl+F; Esc clears it)"></div></div>
    </div>
    <div class="exrow"><div class="fbar"><div class="fbhead"><span>Folders</span><button class="btn cbtn fbx" tabindex="-1" title="Close">${glyph("close")}</button></div>
      <div class="ftree" tabindex="0"></div></div><div class="fsplit"></div>
      <div class="explorebox"><div class="webview"></div><div class="wvsplit"></div><div class="content"></div></div></div>
    <div class="statusbar"><div class="s1"></div><div class="s2" style="width:140px"></div><div class="s3" style="width:140px"></div><div class="grip-r">o</div></div>`;
  const content = $(".content", W.body), wv = $(".webview", W.body), tb = $(".tb", W.body);
  const tbtn = (key, label, fn, dd) => {
    const b = el("div", "tbbtn" + (dd ? " hasdd" : ""), `<div class="ti" style="background-position:-${TB[key] * 20}px 0"></div><span>${label}</span>${dd ? '<span class="dd">6</span>' : ""}`);
    b.onmousedown = (e) => e.stopPropagation();
    b.onclick = (e) => { if (!b.classList.contains("dis")) fn(e, b); };
    tb.appendChild(b);
    return b;
  };
  const sepb = () => tb.appendChild(el("div", "tbsep2"));
  let list = null, items = [];
  const throb = () => $(".throbber div", W.body).animate([{ backgroundPosition: "0 0" }, { backgroundPosition: "0 -880px" }], { duration: 900, easing: "steps(40)" });
  // the Filter box: only the items whose name has all its words (another folder starts unfiltered)
  const fq = $(".fq", W.body);
  st.q = "";
  // Where you are in a folder: scrolled to, what's selected, the filter. Back and Forward take you back to it,
  // and a refresh, a sort or another view keeps it.
  const itemKey = (it) => (!it ? null : it.kind === "game" ? "g:" + it.g.id : it.kind === "folder" ? "f:" + nodePath(it.node) : "n:" + itemName(it));
  const place = () => ({ top: content.scrollTop, left: content.scrollLeft, sel: itemKey(list?.selected()), q: st.q });
  const here = () => ({ node: st.node, ...place() });
  const nav = (r) => { sound("nav"); throb(); st.q = fq.value = r?.q || ""; render(r || null); };
  const go = (n, r) => { st.back.push(here()); st.fwd = []; st.node = n; nav(r); };
  // Up: the folder you were in is selected in its parent, as Windows does
  const up = () => { const c = st.node; if (c.parent) go(c.parent, { sel: "f:" + nodePath(c), reveal: true }); };
  const back = () => { if (st.back.length) { st.fwd.push(here()); const h = st.back.pop(); st.node = h.node; nav(h); } };
  const fwd = () => { if (st.fwd.length) { st.back.push(here()); const h = st.fwd.pop(); st.node = h.node; nav(h); } };
  // the mouse's back and forward buttons, and Alt+Left / Alt+Right
  W.el.addEventListener("mouseup", (e) => { if (e.button === 3 || e.button === 4) { e.preventDefault(); e.button === 3 ? back() : fwd(); } });
  W.el.addEventListener("mousedown", (e) => { if (e.button === 3 || e.button === 4) e.preventDefault(); });
  W.el.addEventListener("keydown", (e) => {
    if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight") && !e.target.closest?.("input")) { e.preventDefault(); e.key === "ArrowLeft" ? back() : fwd(); }
  });
  const bBack = tbtn("back", "Back", back, true), bFwd = tbtn("forward", "Forward", fwd, true), bUp = tbtn("up", "Up", up);
  sepb(); for (const [k, l] of [["cut", "Cut"], ["copy", "Copy"], ["paste", "Paste"]]) tbtn(k, l, () => {}).classList.add("dis");
  sepb(); tbtn("undo", "Undo", () => {}).classList.add("dis");
  sepb(); tbtn("del", "Delete", () => {}).classList.add("dis");
  tbtn("props", "Properties", () => { const it = list?.selected(); if (it?.kind === "game") showProps(it.g); else showFolderProps(st.node); });
  // Views: the views, and below them whether uninstalled games are shown (as on the View menu)
  sepb(); tbtn("views", "Views", (e, b) => { const r = b.getBoundingClientRect();
    openMenu([...viewItems(), { sep: true }, { label: "Show &Uninstalled Games", check: showAll, action: () => setShowAll(!showAll) }], r.left, r.bottom); }, true);
  const viewItems = () => VIEWS.map(([v, l]) => ({ label: l, radio: st.view === v, action: () => setView(v) }));
  // Each folder keeps its own view and sort order (as Windows 98 did); a folder opened the first time opens in
  // the view of the folder you came from (in a new window: the view used last), and keeps it. Game folders share one, and Extras folders one, rather than one for each game.
  const prefKey = (n) => (n.type === "coll" ? "coll:" + n.c : n.type === "by" || n.type === "group" ? n.type + ":" + n.by : n.type);
  const savePrefs = () => { const p = store.get("folderprefs", {}); p[prefKey(st.node)] = { view: st.view, sort: st.sort, desc: st.desc }; store.set("folderprefs", p); };
  const loadPrefs = () => {
    const p = store.get("folderprefs", {})[prefKey(st.node)];
    st.view = p?.view || st.view || store.get("view", "large");   // the first time: as the folder you came from
    const own = (k) => (k === "rt" ? st.node.type === "top" : st.node.type === "played");   // a folder's own sorts
    if (p?.sort && (!PLAY_KEYS.includes(p.sort) || own(p.sort))) { st.sort = p.sort; st.desc = !!p.desc; }
    else if (st.node.type === "played") { st.sort = "ps"; st.desc = true; }   // Most Played: the most played first
    else if (st.node.type === "top") { st.sort = "rt"; st.desc = true; }      // Top Rated: the best first
    else { st.sort = "t"; st.desc = false; }
    if (!p) savePrefs();   // a folder keeps the view it first opened in, whatever is picked in another later
  };
  const setView = (v) => { const r = place(); st.view = v; store.set("view", v); savePrefs(); render({ sel: r.sel, reveal: true }); };
  const setSort = (k, desc) => { const r = place(); st.sort = k; st.desc = desc; savePrefs(); render({ sel: r.sel, reveal: true, q: st.q }); };
  const describe = (it) => {
    const n = st.node;
    let h = `${img(nodeIcon(n))}<h1>${esc(nodeName(n))}</h1><div class="wvline"></div>`;
    // a game's links, as Windows 98's web view folders had: Play (Install when it isn't), Properties, and
    // Music when eXo has the game's theme (it plays in the taskbar's mini player; a click again stops it)
    const musicOn = (g) => MUSIC_WIN?.gid === g.id;
    const musicLink = (mu, g) => { mu.textContent = "Music"; mu.dataset.tip = musicOn(g) ? "Stop the theme music" : "Play the theme music"; };
    const links = (g) => `<div class="wvlinks"><a class="wvplay" href="#">${g.i || !isExo(g) ? "Play" : "Install"}</a><a class="wvprops" href="#">Properties</a>${g.mu ? '<a class="wvmusic" href="#"></a>' : ""}</div>`;
    const linked = (g) => { if (!g) return; const p = $(".wvplay", wv), q = $(".wvprops", wv), mu = $(".wvmusic", wv);
      if (p) p.onclick = (e) => { e.preventDefault(); openGame(g); };
      if (q) q.onclick = (e) => { e.preventDefault(); showProps(g); };
      if (mu) {
        musicLink(mu, g);
        mu.onclick = (e) => { e.preventDefault(); if (musicOn(g)) MUSIC_WIN.close(); else playMusic([g], false, true); musicLink(mu, g); };
      } };
    if (!it && n.type === "game") {
      const g = n.g;
      h += `${COLL_TYPE[g.c]}${g.y ? "<br>" + esc(g.y) : ""}${g.r ? "<br>Plays in " + esc(RUNS_TEXT(g)) : ""}${links(g)}`;
      if (!OURS.includes(g.c)) h += `<img class="art" decoding="async" src="/img?id=${encodeURIComponent(g.id)}&s=512" alt="" onerror="this.remove()">`;
      wv.innerHTML = h; linked(g);
      if (!OURS.includes(g.c)) api("/api/info?id=" + encodeURIComponent(g.id)).then((info) => { if (st.node === n && !list?.selected()) panelShots(wv, g, info.shots); }).catch(() => {});
      return;
    } else if (!it) {
      if (n.type === "coll" || n.type === "group" || n.type === "all") h += `${folderItems(n).length} game(s)${showAll ? "" : " installed"}.<br><br>`;
      if (n.type === "by") h += `The games of every collection, in a folder for each ${{ g: "genre", y: "year", d: "developer", p: "publisher" }[n.by]}.<br><br>`;
      h += "Select an item to view its description.";
    } else if (it.kind === "file") {
      h += `<b>${esc(it.name)}</b>${esc(ftype(it.ext).type)}${it.src === "x" ? "<br>Size: " + fmtSize(it.size) : ""}`;
      if (fileKind(it) === "image") h += `<img class="art" src="${esc(fileUrl(it))}" alt="">`;
    } else if (it.kind === "action") {
      h += `<b>${esc(it.name)}</b>${esc(it.desc || "")}`;
    } else if (it.kind === "game") {
      const g = it.g;
      h += `<b>${esc(g.t)}</b>${COLL_TYPE[g.c]}${g.y ? "<br>" + esc(g.y) : ""}${g.d ? "<br>" + esc(g.d) : ""}${g.r ? "<br>Plays in " + esc(RUNS_TEXT(g)) : ""}${it.binned ? "" : links(g)}`;
      if (!OURS.includes(g.c)) h += `<img class="art" decoding="async" src="/img?id=${encodeURIComponent(g.id)}&s=512" alt="" onerror="this.remove()">`;
      h += `<div class="desc"></div>`;
      api("/api/info?id=" + encodeURIComponent(g.id)).then((info) => {
        const d = $(".desc", wv);
        if (d && list?.selected() === it && info.notes) d.textContent = info.notes;   // all of it: the panel scrolls
        if (d && list?.selected() === it) panelShots(wv, g, info.shots);
      }).catch(() => {});
    } else if (it.kind === "applet") {
      h += `<b>${esc(it.name)}</b>${esc(it.desc)}`;
    } else if (it.node.type === "coll") {
      const c = it.node.c, tot = ALL.filter((g) => g.c === c).length, inst = ALL.filter((g) => g.c === c && g.i).length;
      const deg = tot ? Math.max(inst ? 3 : 0, Math.round(inst / tot * 360)) : 0;
      h += `<b>${esc(nodeName(it.node))}</b>${it.node.parent?.type === "mycomputer" ? (c === "own" ? "CD-ROM Disc" : "Local Disk") : "File Folder"}
        <div class="pie"><div class="side"></div><div class="top" style="background:conic-gradient(#0000ff 0 ${deg}deg,#ff00ff ${deg}deg 360deg)"></div></div>
        <div class="legend"><span style="background:#0000ff"></span>Installed: ${inst.toLocaleString()}</div>
        <div class="legend"><span style="background:#ff00ff"></span>Not installed: ${(tot - inst).toLocaleString()}</div>
        Capacity: ${tot.toLocaleString()} games`;
    } else {
      h += `<b>${esc(itemName(it))}</b>${it.node.type === "control" ? "System Folder" : "File Folder"}`;
    }
    wv.innerHTML = h;
    if (it?.kind === "game" && !it.binned) linked(it.g);
  };
  // the side panel: hidden when the window is too narrow for it and the list; its width is dragged at its edge
  const fitWeb = () => wv.classList.toggle("hidden", !st.web || $(".explorebox", W.body).offsetWidth < wv.offsetWidth + 300);
  wv.style.width = store.get("webvieww", 212) + "px";

  // The Folders Explorer bar: Desktop, My Computer, My Games and the Recycle Bin as a tree with
  // Windows 98's dotted lines. A folder opens its children the first time it's expanded.
  const ftree = $(".ftree", W.body), fbar = $(".fbar", W.body), fsplit = $(".fsplit", W.body);
  const DESK = { type: "desktop" };
  const treeName = (n) => (n.type === "desktop" ? "Desktop" : nodeName(n));
  const treeIcon = (n, open) => (n.type === "desktop" ? "shell32-35" : nodeIcon(n, open));
  const treeKey = (n) => (n.type === "desktop" ? "desktop" : nodePath(n));
  const treeKids = (n) => {
    switch (n.type) {
      case "desktop": return [MYCOMP, ROOT, { type: "bin" }];
      case "mycomputer": case "root": case "by": return folderItems(n).filter((i) => i.kind === "folder").map((i) => i.node);
      case "coll": return gamesOf(n.c).filter((g) => isExo(g)).sort((a, b) => cmp(a.t, b.t)).map((g) => child(n, { type: "game", g }));
      case "game": return n.g.x ? [extrasNode(n.g, n)] : [];
      case "extras": return extrasItems(n).filter((i) => i.kind === "folder").map((i) => i.node);
      default: return [];
    }
  };
  const mayHaveKids = (n) => (n.type === "extras" ? !EXTRAS.has(exKey(n)) || treeKids(n).length > 0
    : n.type === "coll" ? gamesOf(n.c).some(isExo) : n.type === "game" ? !!n.g.x : ["desktop", "mycomputer", "root", "by"].includes(n.type));
  let troot = null, tsel = null, tbuild = 0;
  // lines: for each level above, whether a dotted line runs down there (that ancestor has more below it)
  const tnode = (n, depth, lines, last, parentEl) => {
    const row = el("div", "tn");
    row.innerHTML = lines.map((v) => `<span class="ln${v ? " v" : ""}"></span>`).join("") +
      (depth ? `<span class="ln el${last ? " last" : ""}"><span class="tg${mayHaveKids(n) ? "" : " none"}">+</span></span>` : "") +
      img(treeIcon(n), 16) + `<span class="tl">${esc(treeName(n))}</span>`;
    const t = { n, row, kids: el("div", "kids"), depth, open: false, loaded: false, key: treeKey(n), children: [] };
    t.kids.style.display = "none";
    row._t = t;
    parentEl.append(row, t.kids);
    t.toggle = async (want = !t.open) => {
      if (want && !t.loaded) {
        if (n.type === "extras" && !EXTRAS.has(exKey(n))) { try { await loadExtras(n); } catch { /* shown empty */ } }
        if (t.loaded) return t.toggle(want);   // another toggle got there first
        const ks = treeKids(n), frag = document.createDocumentFragment();
        const sub = depth ? [...lines, !last] : [];
        t.children = ks.map((k, i) => tnode(k, depth + 1, sub, i === ks.length - 1, frag));
        t.kids.append(frag);
        t.loaded = true;
      }
      t.open = want && t.children.length > 0;
      t.kids.style.display = t.open ? "" : "none";
      const tg = $(".tg", row);
      if (tg) { tg.textContent = t.open ? "−" : "+"; tg.classList.toggle("none", t.loaded && !t.children.length); }
    };
    return t;
  };
  const tselect = (t, scroll) => {
    if (tsel) { tsel.row.classList.remove("sel"); $("img", tsel.row).src = icoUrl(treeIcon(tsel.n), 16); }
    tsel = t;
    if (!t) return;
    t.row.classList.add("sel");
    $("img", t.row).src = icoUrl(treeIcon(t.n, true), 16);
    if (scroll) t.row.scrollIntoView({ block: "nearest" });
  };
  // open the tree down to the folder shown, and select it
  const syncTree = async () => {
    if (!st.tree) return;
    const me = ++tbuild;
    const first = !troot;
    if (!troot) { ftree.innerHTML = ""; tsel = null; troot = tnode(DESK, 0, [], true, ftree); await troot.toggle(true); }
    const chain = [];
    for (let p = st.node; p; p = p.parent) chain.unshift(p);
    let t = troot;
    for (const n of chain) {
      if (!t.open) await t.toggle(true);
      if (me !== tbuild) return;
      const next = t.children.find((c) => c.key === treeKey(n));
      if (!next) break;
      t = next;
    }
    tselect(t === troot ? null : t);
    if (first && t !== troot && t.key === treeKey(st.node)) await t.toggle(true);   // Explore opens the folder it starts in
    if (me === tbuild) tsel?.row.scrollIntoView({ block: "center" });
  };
  const treeGo = (t) => {
    tselect(t);
    if (t.n.type !== "desktop" && t.key !== treeKey(st.node)) go(t.n);
  };
  ftree.onmousedown = (e) => {
    const row = e.target.closest(".tn");
    if (!row || e.button !== 0) return;
    if (e.target.closest(".tg")) { row._t.toggle(); return; }
    treeGo(row._t);
  };
  ftree.ondblclick = (e) => { const row = e.target.closest(".tn"); if (row && !e.target.closest(".tg")) row._t.toggle(); };
  let keyTimer = 0;
  ftree.onkeydown = (e) => {
    if (!tsel) return;
    const rows = $$(".tn", ftree).filter((r) => r.offsetParent);
    const i = rows.indexOf(tsel.row);
    let to = null;
    if (e.key === "ArrowDown") to = rows[i + 1];
    else if (e.key === "ArrowUp") to = rows[i - 1];
    else if (e.key === "Home") to = rows[0];
    else if (e.key === "End") to = rows[rows.length - 1];
    else if (e.key === "ArrowRight") { if (!tsel.open) tsel.toggle(true); else to = tsel.children[0]?.row; }
    else if (e.key === "ArrowLeft") { if (tsel.open) tsel.toggle(false); else to = rows.slice(0, i).reverse().find((r) => r._t.depth < tsel.depth); }
    else if (e.key === "Enter" || e.key === "+" || e.key === "-") tsel.toggle(e.key === "+" ? true : e.key === "-" ? false : undefined);
    else return;
    e.preventDefault();
    if (!to) return;
    tselect(to._t, true);
    // as Windows does: go there once the arrow keys rest
    clearTimeout(keyTimer);
    keyTimer = setTimeout(() => { if (tsel === to._t) treeGo(to._t); }, 400);
  };
  const setTree = (on) => {
    st.tree = on;
    store.set("foldertree", on);
    fbar.classList.toggle("hidden", !on);
    fsplit.classList.toggle("hidden", !on);
    W.setTitle((on ? "Exploring - " : "") + nodeName(st.node));
    fitWeb();
    syncTree();
  };
  fbar.style.width = store.get("foldertreew", 200) + "px";
  fbar.classList.toggle("hidden", !st.tree);
  fsplit.classList.toggle("hidden", !st.tree);
  $(".fbx", W.body).onclick = () => setTree(false);
  fsplit.onmousedown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const sx = e.clientX, w0 = fbar.offsetWidth;
    const mv = (ev) => { fbar.style.width = Math.max(80, Math.min(W.el.offsetWidth - 160, w0 + ev.clientX - sx)) + "px"; fitWeb(); };
    const up = () => { removeEventListener("mousemove", mv); removeEventListener("mouseup", up); store.set("foldertreew", fbar.offsetWidth); };
    addEventListener("mousemove", mv); addEventListener("mouseup", up);
  };
  $(".wvsplit", W.body).onmousedown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const sx = e.clientX, w0 = wv.offsetWidth, box = $(".explorebox", W.body);
    const mv = (ev) => { wv.style.width = Math.max(150, Math.min(box.offsetWidth - 300, w0 + ev.clientX - sx)) + "px"; };
    const up = () => { removeEventListener("mousemove", mv); removeEventListener("mouseup", up); store.set("webvieww", wv.offsetWidth); };
    addEventListener("mousemove", mv); addEventListener("mouseup", up);
  };
  const openItem = (it) => (it.kind === "folder" ? go(it.node) : it.kind === "applet" || it.kind === "action" ? it.open()
    : it.kind === "file" ? openFile(it, items) : it.binned ? showProps(it.g) : openGame(it.g));
  // r: where to be afterwards ({top, left, sel, reveal}); null: the top; left out: where it is now (a refresh)
  const render = (r) => {
    const to = r === undefined ? place() : r;
    if (st.node.type === "extras" && !EXTRAS.has(exKey(st.node))) {
      const n = st.node;
      $(".s1", W.body).textContent = "Loading...";
      loadExtras(n).then(() => { if (st.node === n) render(to); }).catch((e) => { content.innerHTML = ""; $(".s1", W.body).textContent = e.message; });
    }
    if (st.prefsFor !== st.node) { st.prefsFor = st.node; loadPrefs(); }
    items = folderItems(st.node);
    const total = items.length, words = st.q.toLowerCase().split(/\s+/).filter(Boolean);
    // the filter: every word in the name, or in the name, year, developer and publisher together
    // ("sierra 1990"); the games whose names have them come first
    const byName = new Set();
    if (words.length) items = items.filter((it) => {
      const t = itemName(it).toLowerCase();
      if (words.every((w) => t.includes(w))) { byName.add(it); return true; }
      const more = it.kind === "game" ? `${t} ${it.g.y || ""} ${it.g.d || ""} ${it.g.p || ""}`.toLowerCase() : t;
      return words.every((w) => more.includes(w));
    });
    items = sortItems(items, st.sort, st.desc);   // after the filter: only what's shown is sorted
    if (words.length && byName.size < items.length) items = [...items.filter((it) => byName.has(it)), ...items.filter((it) => !byName.has(it))];
    W.setTitle((st.tree ? "Exploring - " : "") + nodeName(st.node));
    syncTree();
    W.setIcon(nodeIcon(st.node, true));
    $(".ai", W.body).innerHTML = img(nodeIcon(st.node, true), 16);
    $(".combo .t", W.body).textContent = nodePath(st.node);
    bBack.classList.toggle("dis", !st.back.length);
    bFwd.classList.toggle("dis", !st.fwd.length);
    bUp.classList.toggle("dis", !st.node.parent);
    fitWeb();
    describe(null);   // the folder now shown, not what was selected in the last one
    const count = words.length ? `${items.length} of ${total} object(s) match "${st.q.trim()}"` : `${items.length} object(s)`;
    $(".s1", W.body).textContent = count;
    $(".s3", W.body).innerHTML = `${img("computer", 16)}My Computer`;
    list = renderItems(content, items, st.view, {
      columns: st.node.type === "extras" || st.node.type === "game" ? [["t", "Name", 300], ["size", "Size", 80], ["type", "Type", 150]]
        : st.node.type === "group" || st.node.type === "all" ? [["t", "Name", 280], ["in", "In Folder", 150], ["y", "Year", 54], ["d", "Developer", 180], ["p", "Publisher", 180], ["g", "Genre", 150]]
        : st.node.type === "played" ? [["t", "Name", 280], ["ps", "Time Played", 110], ["pn", "Times", 50], ["pl", "Last Played", 120], ["y", "Year", 54], ["type", "Type", 130]]
        : st.node.type === "top" ? [["t", "Name", 280], ["rt", "Rating", 140], ["y", "Year", 54], ["g", "Genre", 130], ["d", "Developer", 170], ["type", "Type", 130]]
        : undefined,
      pool: st.node.type === "extras" || st.node.type === "game" ? undefined : GAME_COLS,
      onColumns: () => { const r = place(); render({ sel: r.sel }); },
      onOpen: (it) => openItem(it),
      onSelect: (it, n) => {
        describe(n > 1 ? null : it);
        $(".s1", W.body).textContent = n > 1 ? `${n} object(s) selected` : it ? (it.kind === "game" ? `${COLL_TYPE[it.g.c]}${it.g.y ? ", " + it.g.y : ""}${it.g.r ? " - plays in " + RUNS_TEXT(it.g) : ""}`
          : it.kind === "file" ? `${ftype(it.ext).type}${it.size != null && it.src === "x" ? ", " + fmtSize(it.size) : ""}` : itemName(it)) : count;
      },
      onSort: (k) => setSort(k, st.sort === k ? !st.desc : false),
      onBack: up, onRefresh: () => loadGames().then(() => refreshAll()),
      onBackground: (ev) => openMenu([
        { label: "&View", sub: viewItems },
        { sep: true },
        { label: "Arrange &Icons", sub: arrangeItems },
        { label: "Line &Up Icons", disabled: true },
        { sep: true },
        { label: "R&efresh", action: () => render() },
        { sep: true },
        { label: "&Paste", disabled: true }, { label: "Paste &Shortcut", disabled: true },
        { sep: true },
        { label: "P&roperties", action: () => showFolderProps(st.node) },
      ], ev.clientX, ev.clientY),
    });
    content.scrollTop = to?.top || 0;
    content.scrollLeft = to?.left || 0;
    if (to?.sel) { const i = items.findIndex((it) => itemKey(it) === to.sel); if (i >= 0) list.select(i, !!to.reveal); }
    // the Folders tree keeps the keyboard while you walk it, and the Filter box while you type
    if (!ftree.contains(document.activeElement) && document.activeElement !== fq) content.focus();
  };
  let fqTimer = 0;
  // a new filter: its matches from the top
  fq.oninput = () => { clearTimeout(fqTimer); fqTimer = setTimeout(() => { if (fq.value !== st.q) { st.q = fq.value; render(null); } }, 120); };
  fq.onkeydown = (e) => {
    if (e.key === "Escape" && fq.value) { e.preventDefault(); e.stopPropagation(); fq.value = ""; fq.oninput(); }
    else if (e.key === "Enter" || e.key === "ArrowDown") { e.preventDefault(); clearTimeout(fqTimer); if (fq.value !== st.q) { st.q = fq.value; render(null); } content.focus(); }
  };
  W.el.addEventListener("keydown", (e) => {
    if ((e.ctrlKey && e.key.toLowerCase() === "f") || (e.altKey && e.key.toLowerCase() === "l")) { e.preventDefault(); fq.focus(); fq.select(); }
  });
  const arrangeItems = () => [["t", "by &Name"], ["y", "by &Year"], ["d", "by &Developer"], ["p", "by &Publisher"],
    ...(st.node.type === "played" ? [["ps", "by &Time Played"], ["pl", "by &Last Played"]] : []),
    ...(st.node.type === "top" ? [["rt", "by &Rating"]] : [])]
    .map(([k, l]) => ({ label: l, radio: st.sort === k, action: () => setSort(k, PLAY_KEYS.includes(k)) }));
  const openSel = () => { const it = list?.selected(); if (it) openItem(it); };
  menuBar($(".menubar", W.body), {
    File: () => [
      { label: "&Open", bold: true, disabled: !list?.selected(), action: openSel },
      { sep: true },
      { label: "Create &Shortcut", disabled: list?.selected()?.kind !== "game", action: () => addShortcut(list.selected().g.id) },
      { label: "P&roperties", action: () => { const it = list?.selected(); it?.kind === "game" ? showProps(it.g) : showFolderProps(st.node); } },
      { sep: true },
      { label: "&Close", action: () => W.close() },
    ],
    Edit: () => [{ label: "&Undo", disabled: true }, { sep: true }, { label: "Cu&t", disabled: true }, { label: "&Copy", disabled: true },
      { label: "&Paste", disabled: true }, { sep: true }, { label: "Select &All", disabled: true }],
    View: () => [
      { label: "&Toolbars", sub: () => [{ label: "&Standard Buttons", check: true, disabled: true }, { label: "&Address Bar", check: true, disabled: true }] },
      { label: "Status &Bar", check: true, disabled: true },
      // the Folders tree on or off (Windows 98's other Explorer bars, Search, Favorites, History, aren't here)
      { label: "&Explorer Bar", check: st.tree, action: () => setTree(!st.tree) },
      { sep: true },
      { label: "As &Web Page", check: st.web, action: () => { st.web = !st.web; store.set("webview", st.web); fitWeb(); } },
      { sep: true },
      ...viewItems(),
      { sep: true },
      { label: "Arrange &Icons", sub: arrangeItems },
      { sep: true },
      { label: "Show &Uninstalled Games", check: showAll, action: () => setShowAll(!showAll) },
      { label: "&Refresh", action: () => loadGames().then(() => refreshAll()) },
    ],
    Go: () => [
      { label: "&Back", disabled: !st.back.length, action: back },
      { label: "&Forward", disabled: !st.fwd.length, action: fwd },
      { label: "&Up One Level", disabled: !st.node.parent, action: up },
      { sep: true },
      { label: "&My Computer", action: () => go(MYCOMP) },
      { label: "My &Games", action: () => go(ROOT) },
      { label: "&Recently Played", action: () => go(child(ROOT, { type: "recent" })) },
      { label: "M&ost Played", action: () => go(child(ROOT, { type: "played" })) },
      { label: "&Top Rated", disabled: !ALL.some((g) => g.sv), action: () => go(child(ROOT, { type: "top" })) },
    ],
    Favorites: () => {
      const g = list?.selected()?.kind === "game" ? list.selected().g : null;
      return [
        g && isFav(g.id) ? { label: "&Remove from Favorites", action: () => setFav(g.id, false) }
          : { label: "&Add to Favorites", disabled: !g, action: () => setFav(g.id, true) },
        { label: "&Organize Favorites...", action: () => go(child(ROOT, { type: "favorites" })) },
        { sep: true }, ...favoritesMenu()];
    },
    Help: () => [{ label: "&Help Topics", action: () => showHelp() }, { sep: true }, { label: "&About Windows 98", action: showAbout }],
  });
  W.refresh = (what) => {
    if (what !== "recent") troot = null;    // the games or collections changed: build the tree again
    if (what !== "recent" || st.node.type === "recent" || st.node.type === "played") render();
  };
  OPEN_FOLDERS.add(W);
  W.onClose = () => OPEN_FOLDERS.delete(W);
  new ResizeObserver(fitWeb).observe(W.el);
  render();
  describe(null);
  return W;
}
function refreshAll(what) { for (const w of OPEN_FOLDERS) w.refresh(what); if (what !== "recent") renderDesktop(); }

// ------------------------------------------------------------------ Start menu
function gameRows(list) {
  const rows = (gs) => gs.sort((a, b) => cmp(a.t, b.t)).map((g) => (isExo(g)
    ? { label: g.t, icon: "programs", sub: () => gameSubmenu(g) }
    : { label: g.t, icon: gameIcon(g), action: () => launch(g.id) }));
  if (list.length <= 60) return rows(list);
  const groups = {};
  for (const g of list) {
    const ch = g.t[0].toUpperCase();
    (groups[ch >= "A" && ch <= "Z" ? ch : "#"] ||= []).push(g);
  }
  return [..."#ABCDEFGHIJKLMNOPQRSTUVWXYZ"].filter((k) => groups[k]).map((k) => ({ label: k, icon: "programs", sub: () => rows(groups[k]) }));
}
function favoritesMenu() {
  const s = favGames();
  return s.length ? s.map((g) => ({ label: g.t, icon: gameIcon(g), action: () => openGame(g) })) : [{ label: "(Empty)", disabled: true }];
}
function startItems() {
  return [
    { label: "Windows Update", icon: "update", action: showUpdate },
    { sep: true },
    { label: "&Programs", icon: "programs", sub: () => [
      ...allColls().map((c) => ({ label: COLL_NAME[c], icon: "programs", sub: () => gameRows(gamesOf(c)) })),
      ...(ALL.some((g) => g.mu) ? [{ label: "Game Music", icon: "jukebox", sub: musicMenu }] : []),
      { label: "Defragmenter", icon: "defragmenter", action: () => openDefragmenter() },
      ...(RUSTDOS_OK ? [{ label: "MS-DOS Prompt", icon: "dos", action: () => launch("rustdos") }] : []),
      { label: "Internet Explorer", icon: "ie", action: () => openBrowser() },
      { label: "Windows Explorer", icon: "explorer", action: () => openFolder(ROOT, { explore: true }) },
      { label: "Welcome To Windows", icon: "winlogo", action: showWelcome },
    ] },
    { label: "F&avorites", icon: "favorites", sub: favoritesMenu },
    { label: "&Documents", icon: "documents", sub: () => {
      const r = RECENT.map((id) => BY_ID[id]).filter((g) => g && (showAll || g.i)).slice(0, 15);
      return [{ label: "My Games", icon: "folder", action: () => openFolder(ROOT) }, { sep: true },
        ...r.map((g) => ({ label: g.t, icon: gameIcon(g), action: () => launch(g.id) }))];
    } },
    { label: "&Settings", icon: "settings", sub: () => [
      { label: "&Control Panel", icon: "control", action: () => openFolder(child(MYCOMP, { type: "control" })) },
      { sep: true },
      // every Control Panel applet, straight from here
      ...folderItems(child(MYCOMP, { type: "control" })).map((a) => ({ label: a.name === "System Configuration" ? "S&ystem Configuration" : a.name === "Add/Remove Programs" ? "Add/&Remove Programs" : "&" + a.name, icon: a.icon, action: a.open })),
    ] },
    { label: "&Find", icon: "find", sub: () => [{ label: "&Files or Folders...", icon: "find", action: openFind }] },
    { label: "&Help", icon: "help", action: () => showHelp() },
    { label: "&Run...", icon: "run", action: showRun },
    { sep: true },
    { label: "&Log Off...", icon: "logoff", action: showLogOff },
    { label: "Sh&ut Down...", icon: "shutdown", action: showShutdown },
  ];
}
function toggleStart() {
  const sb = $("#start");
  if (sb.classList.contains("pressed")) { closeMenus(); return; }
  closeMenus();
  sb.classList.add("pressed");
  const m = openMenu(startItems(), 2, 0, { start: true, onClose: () => sb.classList.remove("pressed") });
  m.style.top = (innerHeight - 27 - m.offsetHeight) + "px";
  m.classList.add("up");
}

// ------------------------------------------------------------------ dialogs
function dialog(title, html, buttons, { w = 360, icon, modal = true, dither = false } = {}) {
  let dim = null;
  if (dither) { dim = el("div", "dither"); dim.style.zIndex = ++zTop; $("#windows").appendChild(dim); }
  const W = createWindow({ title, icon, w, h: 100, dialog: true, resizable: false, modal });
  W.body.innerHTML = `${html}<div class="btnrow"></div>`;
  buttons.forEach(([label, fn, def]) => {
    const b = el("button", "btn" + (def ? " default" : ""), `<span>${label.replace(/&(.)/, "<u>$1</u>")}</span>`);
    if (fn === false) b.disabled = true;
    b.onclick = () => { if (fn?.(W) !== false) W.close(); };
    $(".btnrow", W.body).appendChild(b);
    if (def) setTimeout(() => b.focus(), 0);
  });
  W.onClose = () => dim?.remove();
  centre(W);
  W.el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") W.close();
    if (e.key === "Enter" && e.target.tagName !== "BUTTON") $(".btn.default", W.body)?.click();
  });
  return W;
}
function msgBox(title, text, kind = "info", buttons = [["OK", null, true]]) {
  sound(kind === "info" ? "default" : "error");
  return dialog(title, `<div class="msg">${img(kind, 32)}<div class="t">${text}</div></div>`, buttons, { w: 400 });
}
function tabbed(W, names, pages) {
  const tabs = el("div", "tabs");
  const page = el("div", "tabpage");
  const show = (i) => {
    $$(".tab", tabs).forEach((x, j) => x.classList.toggle("on", i === j));
    page.leave?.(); page.leave = null;
    page.innerHTML = "";
    pages[i](page);
  };
  const prev = W.onClose;
  W.onClose = () => { page.leave?.(); prev?.(); };
  names.forEach((n, i) => {
    const t = el("div", "tab", esc(n));
    t.onmousedown = (e) => { e.stopPropagation(); show(i); };
    tabs.appendChild(t);
  });
  W.body.prepend(tabs, page);
  show(0);
}

function showProps(g) {
  if (raiseOne("props:" + g.id)) return;
  const W = dialog(`${g.t} Properties`, "", [["OK", () => { W.applyRust?.(); }, true], ["Cancel"], ["&Apply", () => { W.applyRust?.(); return false; }]], { w: 384 });
  $$(".btnrow .btn", W.el).find((b) => b.textContent === "Apply").disabled = true;
  const rt = isExo(g) && KIT_OK, sv = g.c === "dos", sh = isExo(g);
  let infoP = null;
  const info = () => (infoP ||= api("/api/info?id=" + encodeURIComponent(g.id)));
  tabbed(W, ["General", "Description", ...(sh ? ["Screenshots"] : []), ...(sv ? ["Saves"] : []), ...(rt ? ["Plays in"] : [])], [
    (p) => {
      p.innerHTML = `<div style="display:flex;align-items:center;gap:18px">${img(gameIcon(g))}<input class="field" style="flex:1" value="${esc(g.t)}" readonly></div>
        <div class="etched" style="margin:14px 0"></div>
        <div class="kv"><div>Type:</div><div>${COLL_TYPE[g.c]}</div><div>Location:</div><div>C:\\My Games\\${esc(COLL_NAME[g.c])}</div>
          <div>Year:</div><div>${esc(g.y || "Unknown")}</div><div>Developer:</div><div>${esc(g.d || "Unknown")}</div>
          <div>Publisher:</div><div>${esc(g.p || "Unknown")}</div></div>
        <div class="etched" style="margin:14px 0"></div>
        <div class="kv"><div>Genre:</div><div>${esc(g.g)}</div><div>Installed:</div><div>${g.i ? "Yes" : "No (right-click > Install)"}</div>
          ${g.i && isExo(g) ? `<div>Size on disk:</div><div class="psz">${SIZE_DONE.get(g.id) ? fmtBytes(SIZE_DONE.get(g.id).bytes) : "Working it out..."}</div>` : ""}
          ${g.r ? `<div>Plays in:</div><div>${esc(RUNS_TEXT(g))}</div>` : ""}${g.sv ? `<div>Rating:</div><div>${esc(ratingText(g))}</div>` : ""}<div>Played:</div><div>${esc(playedText(g))}</div></div>`;
      if (g.i && isExo(g)) gameSize(g).then((s) => { const e = $(".psz", p); if (e) e.textContent = s ? `${fmtBytes(s.bytes)} (${s.bytes.toLocaleString()} bytes)` : "Unknown"; });
    },
    (p) => {
      p.innerHTML = `<div style="display:flex;gap:10px"><div class="art" style="width:120px;flex:none;text-align:center">${img(gameIcon(g))}</div>
        <div class="field notes" style="height:250px;flex:1;overflow:auto;white-space:pre-wrap;user-select:text;padding:4px">Loading...</div></div>`;
      info().then((info) => {
        $(".notes", p).textContent = info.notes || "(No description.)";
        if (info.img) $(".art", p).innerHTML = `<img src="/img?id=${encodeURIComponent(g.id)}&s=512" style="max-width:120px;max-height:250px;image-rendering:auto" alt="">`;
      }).catch((e) => { $(".notes", p).textContent = e.message; });
    },
    ...(sh ? [shotsTab(g, W, info)] : []),
    ...(sv ? [savesTab(g)] : []),
    ...(rt ? [rustTab(g, W)] : []),
  ]);
  centre(W);
}
// a game's gameplay screenshots from its eXo collection: the Nth (from 0), s: a copy that fits in s x s
const shotUrl = (g, i, s) => `/img?id=${encodeURIComponent(g.id)}&shot=${i}${s ? "&s=" + s : ""}`;
// Properties > Screenshots: the box art, then the screenshots, one at a time; Previous and Next (or the arrow
// keys, or a click on the picture) go round them
function shotsTab(g, W, info) {
  return (p) => {
    p.innerHTML = `<div class="shotbox"><span>Loading...</span></div>
      <div class="shotbar"><button class="btn sprev" disabled><span>&lt; <u>P</u>revious</span></button><span class="shotn"></span>
      <button class="btn snext" disabled><span><u>N</u>ext &gt;</span></button></div>`;
    const box = $(".shotbox", p), lbl = $(".shotn", p), prev = $(".sprev", p), next = $(".snext", p);
    let i = 0, n = 0, urls = [];
    const show = () => {
      box.innerHTML = `<img src="${urls[i]}" alt=""${n > 1 ? ' style="cursor:pointer"' : ""}>`;
      lbl.textContent = `Picture ${i + 1} of ${n}`;
    };
    box.onclick = (e) => { if (e.target.tagName === "IMG") step(1); };
    const step = (d) => { if (n > 1) { i = (i + d + n) % n; show(); } };
    prev.onclick = () => step(-1);
    next.onclick = () => step(1);
    const key = (e) => {
      if (!p.isConnected || e.target.closest?.("input,textarea,select")) return;
      const k = e.key.toLowerCase();
      if (e.key === "ArrowLeft" || (k === "p" && e.altKey)) { e.preventDefault(); step(-1); }
      if (e.key === "ArrowRight" || (k === "n" && e.altKey)) { e.preventDefault(); step(1); }
    };
    W.el.addEventListener("keydown", key);
    p.leave = () => W.el.removeEventListener("keydown", key);
    info().then((inf) => {
      if (!p.isConnected) return;
      urls = [...(inf.img ? [`/img?id=${encodeURIComponent(g.id)}`] : []), ...Array.from({ length: inf.shots || 0 }, (_, j) => shotUrl(g, j))];
      n = urls.length;
      if (!n) { box.innerHTML = "<span>There are no pictures of this game.</span>"; return; }
      prev.disabled = next.disabled = n < 2;
      show();
    }).catch((e) => { box.innerHTML = `<span>${esc(e.message)}</span>`; });
  };
}
// the folder window's side panel: a game's screenshots under its box art, the next one when it's clicked
function panelShots(wv, g, n) {
  if (!n || $(".shot", wv)) return;
  const im = el("img", "art shot");
  im.alt = ""; im.decoding = "async";
  im.onerror = () => { im.style.display = "none"; };
  let i = 0;
  im.src = shotUrl(g, 0, 512);
  const d = $(".desc", wv);
  if (d) d.before(im); else wv.appendChild(im);
  if (n > 1) {
    im.style.cursor = "pointer";
    im.dataset.tip = `Screenshot 1 of ${n}. Click for the next one.`;
    im.onclick = () => {
      i = (i + 1) % n;
      im.src = shotUrl(g, i, 512);
      im.style.display = "";
      im.dataset.tip = `Screenshot ${i + 1} of ${n}. Click for the next one.`;
    };
  }
}
function showFolderProps(n) {
  if (raiseOne("fprops:" + nodePath(n))) return;
  const list = folderItems(n);
  const W = dialog(`${nodeName(n)} Properties`, "", [["OK", null, true], ["Cancel"], ["&Apply", false]], { w: 360 });
  tabbed(W, ["General"], [(p) => {
    p.innerHTML = `<div style="display:flex;align-items:center;gap:18px">${img(nodeIcon(n))}<input class="field" style="flex:1" value="${esc(nodeName(n))}" readonly></div>
      <div class="etched" style="margin:14px 0"></div>
      <div class="kv"><div>Type:</div><div>${n.type === "mycomputer" || n.type === "control" ? "System Folder" : "File Folder"}</div><div>Location:</div><div>${esc(nodePath(n))}</div>
      <div>Contains:</div><div>${list.filter((i) => i.kind === "game").length} games, ${list.filter((i) => i.kind !== "game").length} folders</div></div>`;
  }]);
  centre(W);
}
function showAbout() {
  const counts = allColls().map((c) => `${esc(COLL_NAME[c])}: ${ALL.filter((g) => g.c === c && g.i).length.toLocaleString()} of ${ALL.filter((g) => g.c === c).length.toLocaleString()} installed`).join("<br>");
  dialog("About Windows 98", `<div class="msg">${img("winlogo")}<div class="t"><b>Microsoft (R) Windows 98</b><br>4.10.2222 A (Second Edition)<br>for your old games<br><br>${counts}<br><br>Double-click a game to play it. For help, press F1.</div></div>`,
    [["OK", null, true]], { w: 420 });
}
// Windows Update: what's installed of Rust-DOS and eXo's collections, and where their updates are
// (the pages open in your web browser; only the two addresses core.rs knows)
async function showUpdate() {
  if (raiseOne("update")) return;
  let n = NOTICES;
  try { n = await api("/api/notices"); } catch {}
  const up = RUSTDOS_OK && n.latest && n.installed && newer(n.latest, n.installed);
  const rd = !RUSTDOS_OK
    ? `Rust-DOS isn't set up on this computer. To play eXo's games in it, show where it is in Control Panel &gt; Games Setup &gt; Folders.`
    : `Installed: <b>${esc(n.installed || "unknown")}</b><br>Newest release: <b>${esc(n.latest || "unknown")}</b><br><br>` +
      (up ? "A newer Rust-DOS is out. Download it from its releases page." : n.latest ? "You have the newest version." : "Rust-DOS tells which version is newest once it has run.");
  const exo = (n.exo || []).map((c) => `<div class="upr"><span>${esc(c.name)}</span>${c.version ? `<b>${esc(c.version)}</b>` : "<span>not recorded</span>"}</div>`).join("") ||
    "<div>No eXo collection is set up.</div>";
  if (raiseOne("update")) return;
  const W = dialog("Windows Update", `<div class="dlgbody upd">
    <div style="display:flex;gap:12px;align-items:center;margin-bottom:10px">${img("update", 32)}<div>Windows Update tells you what's installed and where the updates are.</div></div>
    <fieldset><legend>Windows 98 Game Launcher</legend><div class="wapp">Checking for a newer version...</div>
      <div style="text-align:right;margin-top:8px"><button class="btn wlr"><span>Launcher Re<u>l</u>eases...</span></button></div></fieldset>
    <fieldset style="margin-top:8px"><legend>Rust-DOS</legend><div class="${up ? "upnew" : ""}">${rd}</div>
      ${RUSTDOS_OK ? `<div style="text-align:right;margin-top:8px"><button class="btn wrd"><span>Rust-DOS <u>R</u>eleases...</span></button></div>` : ""}</fieldset>
    <fieldset style="margin-top:8px"><legend>eXo's collections</legend>${exo}
      <div style="margin-top:8px">eXo's updates and news are on eXo's website.</div>
      <div style="text-align:right;margin-top:8px"><button class="btn wexo"><span><u>e</u>Xo's Website...</span></button></div></fieldset>
  </div>`, [["Close", null, true]], { w: 400, icon: "update" });
  const web = (page) => api("/api/web", { page }).catch((e) => msgBox("Windows Update", esc(e.message || String(e)), "error"));
  $(".wrd", W.body)?.addEventListener("click", () => web("rustdos"));
  $(".wexo", W.body).addEventListener("click", () => web("exo"));
  $(".wlr", W.body).addEventListener("click", () => web("launcher"));
  // the launcher: this version, and the newest release on GitHub (asked only now, as the window opens)
  const appText = (a) => {
    const up = a.latest && newer(a.latest, a.installed);
    return `<div class="${up ? "upnew" : ""}">Installed: <b>${esc(a.installed)}</b><br>Newest release: <b>${esc(a.latest || "unknown")}</b><br><br>` +
      (up ? "A newer version is out. Download its zip from the releases page, close the launcher, and unzip it over this folder. Your settings and games stay as they are."
        : a.latest ? "You have the newest version." : "GitHub couldn't be reached to find the newest version.") + "</div>";
  };
  (DEMO ? Promise.resolve({ installed: "0.1.0", latest: "0.1.0" }) : api("/api/appupdate"))
    .then((a) => { const e = $(".wapp", W.body); if (e) e.innerHTML = appText(a); })
    .catch(() => { const e = $(".wapp", W.body); if (e) e.textContent = "GitHub couldn't be reached to find the newest version."; });
}
function showRun() {
  if (raiseOne("run")) return;
  const W = dialog("Run", `<div class="dlgbody"><div style="display:flex;gap:14px">${img("run")}<div style="padding-top:2px">Type the name of a program, folder, document, or Internet resource, and Windows will open it for you.</div></div>
    <div style="display:flex;align-items:center;gap:10px;margin-top:14px"><span><u>O</u>pen:</span><input class="field q" list="runlist" style="flex:1" spellcheck="false"></div>
    <datalist id="runlist">${GAMES.slice(0, 3000).map((g) => `<option value="${esc(g.t)}">`).join("")}</datalist></div>`,
    [["OK", (W) => {
      const raw = $(".q", W.body).value.trim(), q = raw.toLowerCase();
      if (!q) return false;
      if (RUSTDOS_OK && ["command", "command.com", "rust-dos"].includes(q)) { launch("rustdos"); return; }
      if (q === "explorer") { openFolder(ROOT, { explore: true }); return; }
      if (q === "defragmenter" || q === "defragmenter.exe") { openDefragmenter(); return; }
      if (q === "control") { openFolder(child(MYCOMP, { type: "control" })); return; }
      if (q === "msconfig" || q === "msconfig.exe") { showMsconfig(); return; }
      if (q === "mmsys.cpl" || q === "sounds") { showSounds(); return; }
      const g = GAMES.find((x) => x.t.toLowerCase() === q) || GAMES.find((x) => x.t.toLowerCase().startsWith(q)) || GAMES.find((x) => x.t.toLowerCase().includes(q));
      if (g) launch(g.id);
      else msgBox(raw, `Cannot find the file '${esc(raw)}' (or one of its components). Make sure the path and filename are correct and that all required libraries are available.`, "error");
    }, true], ["Cancel"], ["&Browse...", () => { openFolder(ROOT); }]], { w: 360, modal: false });
  W.el.style.left = "6px";
  W.el.style.top = (innerHeight - 28 - W.el.offsetHeight - 6) + "px";
  setTimeout(() => $(".q", W.body).focus(), 0);
}
function showLogOff() {
  dialog("Log Off Windows", `<div class="msg">${img("logoff")}<div class="t">Are you sure you want to log off?</div></div>`,
    [["&Yes", () => goodbye("logoff"), true], ["&No"]], { w: 300, dither: true });
}
function showShutdown() {
  dialog("Shut Down Windows", `<div class="msg">${img("shutdown")}<div><div style="margin:8px 0 10px">What do you want the computer to do?</div>
      <div style="display:flex;flex-direction:column;gap:7px;margin-left:8px">
      <label><input type="radio" name="sd" value="standby"> <span>S<u>t</u>and by</span></label>
      <label><input type="radio" name="sd" value="off" checked> <span><u>S</u>hut down</span></label>
      <label><input type="radio" name="sd" value="restart"> <span><u>R</u>estart</span></label>
      <label><input type="radio" name="sd" value="dos" ${RUSTDOS_OK ? "" : "disabled"}> <span>Restart in <u>M</u>S-DOS mode</span></label></div></div></div>`,
    [["OK", (W) => {
      const v = $("input[name=sd]:checked", W.body).value;
      if (v === "standby") api("/api/minimize", {}).catch(() => {});
      else if (v === "dos") launch("rustdos");
      else goodbye(v);
    }, true], ["Cancel"], ["&Help", false]], { w: 340, dither: true });
}
function goodbye(what) {
  closeMenus();
  for (const w of [...WINS]) w.close();
  const s = sound("exit");
  const scr = el("div", "", `<img src="${W98}shutting-down.bmp" alt="">`);
  scr.id = "byescr";
  setTimeout(() => document.body.appendChild(scr), 300);
  if (what === "off") {
    setTimeout(() => {
      scr.innerHTML = `<img src="${W98}safe-to-turn-off.bmp" alt="">`;
      setTimeout(() => api("/api/shutdown", {}).finally(() => window.close()), 2500);
    }, Math.max(2600, (s.duration || 0) * 1000));
  } else {
    setTimeout(() => reloadAll(), 2600);
  }
}

// Display Properties: Background, Appearance, Settings (screen area)
const WALLPAPERS = ["(None)", "Black Thatch", "Blue Rivets", "Bubbles", "Carved Stone", "Circles", "Clouds", "Houndstooth", "Pinstripe", "Setup", "Straw Mat", "Tiles", "Triangles", "Waves", "Windows 98 Clouds"];
// Wallpapers that aren't .bmp files, from the user's own copies (2026-12-16): Windows 95's clouds,
// and the Windows 98 flag on clouds (800x600, upscaled)
const WALL_EXT = { Clouds: "jpg", "Windows 98 Clouds": "jpg" };
const COLORS = [["Teal", "#008080"], ["Black", "#000000"], ["Navy", "#000080"], ["Dark Gray", "#808080"], ["Maroon", "#800000"],
  ["Green", "#008000"], ["Purple", "#800080"], ["Olive", "#808000"], ["Slate Blue", "#3a6ea5"]];
const deskSettings = () => ({ color: "#008080", wall: "(None)", mode: "tile", ...store.get("desk", {}) });
function wallCss(d, scale = 1) {
  if (!d.wall || d.wall === "(None)") return "background-image:none";
  return `background-image:url('${W98}wallpaper/${d.wall}.${WALL_EXT[d.wall] || "bmp"}');background-repeat:${d.mode === "tile" ? "repeat" : "no-repeat"};` +
    `background-position:${d.mode === "tile" ? "0 0" : "center"};background-size:${d.mode === "stretch" ? "100% 100%" : scale === 1 ? "auto" : "var(--wsz)"}`;
}
function applyDesk() {
  const d = deskSettings();
  document.body.style.setProperty("--desk", d.color);
  $("#desktop").style.cssText = wallCss(d);
}
// ------------------------------------------------------------------ monitor look (Display > Effects)
// Rust-DOS's CRT looks for the desktop. They're drawn over the page at the screen's own pixels, one
// scanline per desktop pixel row, so a zoom that isn't a whole number blends instead of making a grid;
// with fewer than about 3 screen pixels per row the lines fade, as in Rust-DOS. No curved glass: the
// page can't make clicks follow a curve.
const CRT_LOOKS = [["none", "None"], ["scanlines", "Scanlines (VGA monitor)"], ["aperture", "Aperture grille"], ["crt", "CRT (shadow mask, rounded tube)"]];
const crtSettings = () => ({ look: "none", glow: 20, ...store.get("crt", {}) });
// how dark the gaps between lines get, and how much the phosphor mask takes from the other colours
const CRT_LOOK = { scanlines: { lines: 0.5, mask: 0, bright: 1.15 }, aperture: { lines: 0.35, mask: 0.3, bright: 1.25 }, crt: { lines: 0.4, mask: 0.25, bright: 1.25 } };
let crtTimer = 0;
function applyCrt() {
  const c = crtSettings(), look = CRT_LOOK[c.look];
  let ov = document.getElementById("crt");
  if (!look) { ov?.remove(); document.body.style.filter = ""; return; }
  if (!ov) {
    // outside <body>, so the glow doesn't blur the lines
    ov = el("div"); ov.id = "crt";
    ov.innerHTML = `<canvas></canvas><div class="vig"></div><svg width="0" height="0" style="position:absolute"><filter id="crtglow" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feGaussianBlur in="SourceGraphic" stdDeviation="1.5" result="b"/><feComponentTransfer in="b" result="g"><feFuncR type="linear" slope="0"/><feFuncG type="linear" slope="0"/><feFuncB type="linear" slope="0"/></feComponentTransfer>
      <feBlend in="SourceGraphic" in2="g" mode="screen"/></filter></svg>`;
    document.documentElement.appendChild(ov);
    addEventListener("resize", () => { clearTimeout(crtTimer); crtTimer = setTimeout(() => document.getElementById("crt") && drawCrt(), 100); });
  }
  ov.className = c.look;
  for (const f of ov.querySelectorAll("feFuncR, feFuncG, feFuncB")) f.setAttribute("slope", (c.glow / 100 * 0.8).toFixed(3));
  ov.querySelector("feGaussianBlur").setAttribute("stdDeviation", (1 + c.glow / 50).toFixed(2));
  document.body.style.filter = `brightness(${look.bright})` + (c.glow > 0 ? " url(#crtglow)" : "");
  drawCrt();
}
function drawCrt() {
  const ov = document.getElementById("crt"), look = CRT_LOOK[crtSettings().look];
  if (!ov || !look) return;
  const cv = ov.querySelector("canvas"), dpr = devicePixelRatio;
  const w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
  cv.width = w; cv.height = h;
  const fade = Math.min(1, Math.max(0, (dpr - 1) / 2));   // screen pixels per desktop row: 1 none, 3 full
  const gap = 0.4;                                          // the dark part of each row
  const cum = (u) => Math.floor(u) * gap + Math.max(0, (u - Math.floor(u)) - (1 - gap));
  const rows = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    const u0 = y / dpr, u1 = (y + 1) / dpr;
    rows[y] = 1 - look.lines * fade * (cum(u1) - cum(u0)) / (u1 - u0);
  }
  const ctx = cv.getContext("2d"), im = ctx.createImageData(w, h), px = im.data;
  const m = 1 - look.mask, dots = ov.className === "crt";
  for (let y = 0, i = 0; y < h; y++) {
    const r = rows[y] * 255, shift = dots ? (Math.floor(y / 2) % 2) * 2 : 0;   // the shadow mask's triads, staggered
    for (let x = 0; x < w; x++, i += 4) {
      const ch = (x + shift) % 3;
      px[i] = ch === 0 ? r : r * m; px[i + 1] = ch === 1 ? r : r * m; px[i + 2] = ch === 2 ? r : r * m; px[i + 3] = 255;
    }
  }
  ctx.putImageData(im, 0, 0);
}
// Display > Settings > Screen area: the usual 4:3 and 16:9 resolutions, up to what the screen has
const RESOLUTIONS = [["4:3", [[640, 480], [800, 600], [1024, 768], [1152, 864], [1280, 960], [1400, 1050], [1600, 1200], [2048, 1536]]],
  ["16:9", [[1280, 720], [1366, 768], [1600, 900], [1920, 1080], [2560, 1440], [3840, 2160]]]];
function showDisplay() {
  if (raiseOne("display")) return;
  const d = deskSettings();
  const resNow = store.get("res", null);
  let res = resNow;
  // The preview screen is 152 px wide for the whole desktop, so wallpapers shrink with it.
  const monitor = () => `<div class="monitor"><div class="scr" style="background-color:${d.color};--wsz:${(152 / innerWidth * 100).toFixed(1)}% auto;${wallCss(d, 2).replace("background-size:auto", "")}"></div></div>`;
  const sv = saverSettings();
  const crt = crtSettings();
  const apply = () => {
    store.set("crt", crt); applyCrt();
    store.set("desk", d); applyDesk();
    store.set("saver", sv);
    if (JSON.stringify(res) !== JSON.stringify(resNow)) setResolution(res);
  };
  const W = dialog("Display Properties", "", [["OK", () => apply(), true], ["Cancel"], ["&Apply", () => { apply(); return false; }]], { w: 404 });
  tabbed(W, ["Background", "Screen Saver", "Appearance", "Effects", "Web", "Settings"], [
    (p) => {
      const draw = () => {
        p.innerHTML = `${monitor()}<div style="display:flex;gap:10px"><div style="flex:1"><u>W</u>allpaper<br>Select an HTML Document or a picture:
          <div class="listbox sunken" style="margin-top:4px">${WALLPAPERS.map((w) => `<div class="${w === d.wall ? "sel" : ""}">${esc(w)}</div>`).join("")}</div></div>
          <div style="width:96px;display:flex;flex-direction:column;gap:6px;padding-top:30px"><button class="btn" disabled><span>Browse...</span></button><button class="btn" disabled><span>Pattern...</span></button>
          <div style="margin-top:4px"><u>D</u>isplay:</div><select class="field mode"><option value="center">Center</option><option value="tile">Tile</option><option value="stretch">Stretch</option></select></div></div>`;
        $(".mode", p).value = d.mode;
        $(".mode", p).onchange = (e) => { d.mode = e.target.value; draw(); };
        $$(".listbox div", p).forEach((x) => { x.onmousedown = () => { d.wall = x.textContent; draw(); }; });
        $(".listbox .sel", p)?.scrollIntoView({ block: "nearest" });
      };
      draw();
    },
    (p) => {
      const draw = () => {
        p.leave?.(); p.leave = null;
        p.innerHTML = `<div class="monitor"><div class="scr" style="background:${sv.name === "(None)" ? d.color : "#000"};overflow:hidden"></div></div>
          <fieldset><legend><u>S</u>creen Saver</legend>
            <div style="display:flex;gap:8px;align-items:center"><select class="field nm" style="width:170px">${Object.keys(SAVERS).map((n) => `<option>${esc(n)}</option>`).join("")}</select>
              <button class="btn st" ${sv.name === "3D Text" ? "" : "disabled"}><span>Se<u>t</u>tings...</span></button><button class="btn pv" ${sv.name === "(None)" ? "disabled" : ""}><span>Pre<u>v</u>iew</span></button></div>
            <div style="display:flex;gap:8px;align-items:center;margin-top:10px"><label><input type="checkbox" disabled> <span><u>P</u>assword protected</span></label>
              <span style="margin-left:auto"><u>W</u>ait:</span><input type="number" class="field wt" min="1" max="60" style="width:46px" value="${sv.wait}"><span>minutes</span></div>
          </fieldset>
          <fieldset><legend>Energy saving features of monitor</legend><div style="display:flex;align-items:center;gap:10px">${img("display")}
            <span style="flex:1">To adjust the power settings for your monitor, click Settings.</span><button class="btn" disabled><span>Setti<u>n</u>gs</span></button></div></fieldset>`;
        $(".nm", p).value = sv.name;
        $(".nm", p).onchange = (e) => { sv.name = e.target.value; draw(); };
        $(".wt", p).onchange = (e) => { sv.wait = Math.min(60, Math.max(1, parseInt(e.target.value, 10) || 10)); };
        $(".pv", p).onclick = () => { store.set("saver", sv); startSaver(sv.name); };
        $(".st", p).onclick = () => {
          const D = dialog("3D Text Setup", `<div class="dlgbody">Text:<input class="field tx" style="width:100%;margin-top:4px" value="${esc(sv.text)}"></div>`,
            [["OK", (D) => { sv.text = $(".tx", D.body).value.trim() || "Windows 98"; draw(); }, true], ["Cancel"]], { w: 300 });
          setTimeout(() => $(".tx", D.body).select(), 0);
        };
        if (SAVERS[sv.name]) { const stop = SAVERS[sv.name]($(".scr", p), sv); p.leave = stop; }
      };
      draw();
    },
    (p) => {
      const draw = () => {
        p.innerHTML = `${monitor()}<div style="display:flex;align-items:center;gap:8px"><span><u>I</u>tem:</span><select class="field" disabled style="flex:1"><option>Desktop</option></select>
          <span>Co<u>l</u>or:</span><select class="field col">${COLORS.map(([n, c]) => `<option value="${c}">${n}</option>`).join("")}</select></div>`;
        $(".col", p).value = d.color;
        $(".col", p).onchange = (e) => { d.color = e.target.value; draw(); };
      };
      draw();
    },
    (p) => {
      p.innerHTML = `<fieldset><legend>Monitor</legend>
          <div style="display:grid;grid-template-columns:60px 1fr;gap:8px;align-items:center">
            <span><u>L</u>ook:</span><select class="field look">${CRT_LOOKS.map(([k, n]) => `<option value="${k}" ${k === crt.look ? "selected" : ""}>${n}</option>`).join("")}</select>
            <span><u>G</u>low:</span><div style="display:flex;align-items:center;gap:6px"><span>None</span><input type="range" class="glow" min="0" max="100" step="5" value="${crt.glow}" style="flex:1"><span>Most</span></div></div>
          <div style="margin-top:8px">The look of a monitor of the time, like Rust-DOS's CRT shaders. Its lines show best with a small
            screen area (Settings tab) or in full screen.</div></fieldset>
        <fieldset style="margin-top:8px"><legend>Visual effects</legend><label><input type="checkbox" checked disabled> <span><u>A</u>nimate windows, menus and lists</span></label></fieldset>`;
      const glow = $(".glow", p);
      const sync = () => { glow.disabled = crt.look === "none"; };
      $(".look", p).onchange = (e) => { crt.look = e.target.value; sync(); };
      glow.oninput = () => { crt.glow = +glow.value; };
      sync();
    },
    (p) => { p.innerHTML = `<label><input type="checkbox" disabled> <span><u>V</u>iew my Active Desktop as a web page</span></label>`; },
    (p) => {
      p.innerHTML = `<div class="monitor"><div class="scr" style="background:${d.color}"></div></div>
        <div>Display:<br>Plug and Play Monitor on Standard PCI Graphics Adapter (VGA)</div>
        <div style="display:flex;gap:10px;margin-top:12px"><fieldset style="flex:1;margin:0"><legend><u>C</u>olors</legend><select class="field" disabled style="width:100%"><option>True Color (32 bit)</option></select></fieldset>
        <fieldset style="flex:1;margin:0"><legend><u>S</u>creen area</legend><select class="field area" style="width:100%"></select>
          <div class="at" style="margin-top:4px"></div></fieldset></div>`;
      // the screen's own pixels (the whole monitor, not only the window)
      const sw = Math.round(screen.width * devicePixelRatio), sh = Math.round(screen.height * devicePixelRatio);
      const sel = $(".area", p);
      sel.innerHTML = `<option value="">Fit the window</option>` + RESOLUTIONS.map(([g, list]) => `<optgroup label="${g}">` +
        list.filter(([w, h]) => w <= sw && h <= sh).map(([w, h]) => `<option value="${w}x${h}">${w} by ${h} pixels</option>`).join("") + "</optgroup>").join("");
      sel.value = res ? `${res.w}x${res.h}` : "";
      if (sel.selectedIndex < 0) sel.value = "";
      const txt = () => {
        $(".at", p).textContent = res ? "Scaled to fit, with black bars where the shapes differ." : "The desktop fills the window, whatever its shape.";
      };
      sel.onchange = () => { const [w, h] = sel.value.split("x").map(Number); res = sel.value ? { w, h } : null; txt(); };
      txt();
    },
  ]);
  centre(W);
  return W.el;
}
async function setResolution(res) {
  document.body.innerHTML = "";
  document.body.style.background = "#000";
  if (res) store.set("res", res); else localStorage.removeItem("res");
  // no zoom on the top page: the frame is scaled to fit, and "Fit the window" is the screen's own pixels
  if (Math.abs(SCALE - 1) > 0.01) { try { await api("/api/screen", { scale: 1 }); } catch {} }
  reloadAll("/?resumed=1");
}

// ------------------------------------------------------------------ Find
function openFind() {
  const W = createWindow({ title: "Find: All Files", icon: "find", w: 640, h: 440 });
  W.body.innerHTML = `<div class="menubar" style="flex:none"></div>
    <div style="display:flex;gap:10px;padding:2px 4px 6px"><div style="flex:1"><div class="tabs" style="padding-left:2px"><div class="tab on">Name &amp; Location</div><div class="tab">Date</div><div class="tab">Advanced</div></div>
      <div class="tabpage" style="min-height:0;margin:0;padding:12px 10px">
        <div style="display:grid;grid-template-columns:104px 1fr;gap:8px;align-items:center">
          <span><u>N</u>amed:</span><input class="field q" spellcheck="false">
          <span><u>C</u>ontaining text:</span><input class="field" disabled>
          <span><u>L</u>ook in:</span><select class="field lk"><option value="">My Games</option>${allColls().map((c) => `<option value="${c}">${esc(COLL_NAME[c])}</option>`).join("")}</select>
          <span>Ye<u>a</u>r:</span><input class="field yr" style="width:70px"></div>
        <label style="margin-top:10px"><input type="checkbox" class="sa" ${showAll ? "checked" : ""}> Include <u>u</u>ninstalled games</label></div></div>
      <div style="display:flex;flex-direction:column;gap:6px;padding-top:28px"><button class="btn go default"><span>F<u>i</u>nd Now</span></button><button class="btn" disabled><span>Sto<u>p</u></span></button><button class="btn nw"><span>Ne<u>w</u> Search</span></button>
        <div style="text-align:center;margin-top:12px">${img("find")}</div></div></div>
    <div class="explorebox" style="margin:0"><div class="content"></div></div>
    <div class="statusbar"><div class="s1"></div><div class="grip-r">o</div></div>`;
  menuBar($(".menubar", W.body), { File: () => [{ label: "&Close", action: () => W.close() }], Edit: () => [{ label: "Select &All", disabled: true }],
    View: () => [{ label: "&Details", radio: true }], Options: () => [{ label: "&Case Sensitive", disabled: true }], Help: () => [{ label: "&About Windows 98", action: showAbout }] });
  const content = $(".content", W.body);
  const st = { sort: "t", desc: false, res: [] };
  const show = () => renderItems(content, sortItems(st.res, st.sort, st.desc), "details", {
    columns: [["t", "Name", 260], ["in", "In Folder", 160], ["y", "Year", 50], ["d", "Developer", 170]],
    pool: GAME_COLS, onColumns: () => show(),
    onOpen: (it) => openGame(it.g),
    onSort: (k) => { st.desc = st.sort === k ? !st.desc : false; st.sort = k; show(); },
  });
  const run = () => {
    const words = $(".q", W.body).value.toLowerCase().split(/\s+/).filter(Boolean);
    const c = $(".lk", W.body).value, y = $(".yr", W.body).value.trim();
    const pool = $(".sa", W.body).checked ? ALL : ALL.filter((g) => g.i);
    const hay = (g) => (g.t + " " + g.d + " " + g.p + " " + g.g).toLowerCase();
    const found = pool.filter((g) => (!c || g.c === c) && (!y || g.y === y) && words.every((w) => hay(g).includes(w)));
    st.res = found.slice(0, 1000).map((g) => ({ kind: "game", g }));
    $(".s1", W.body).textContent = `${found.length} file(s) found` + (found.length > 1000 ? " (first 1000 shown)" : "");
    show();
  };
  $(".go", W.body).onclick = run;
  $(".nw", W.body).onclick = () => { $(".q", W.body).value = ""; st.res = []; $(".s1", W.body).textContent = ""; show(); };
  for (const i of $$("input,select", W.body)) i.onkeydown = (e) => { if (e.key === "Enter") run(); };
  show();
  setTimeout(() => $(".q", W.body).focus(), 0);
}

// ------------------------------------------------------------------ desktop
function addShortcut(id) {
  const s = store.get("shortcuts", []);
  if (!s.includes(id)) { s.push(id); store.set("shortcuts", s); renderDesktop(); }
}
function binShortcut(id) {
  store.set("shortcuts", store.get("shortcuts", []).filter((x) => x !== id));
  const p = store.get("pos", {}); delete p["g:" + id]; store.set("pos", p);
  const b = store.get("bin", []);
  if (!b.includes(id)) b.push(id);
  store.set("bin", b);
  refreshAll();
}
function restoreShortcut(id) {
  store.set("bin", store.get("bin", []).filter((x) => x !== id));
  addShortcut(id);
  refreshAll();
}
function emptyBin(ids) {
  const b = store.get("bin", []);
  const which = ids || b;
  if (!which.length) return;
  msgBox("Confirm File Delete", which.length === 1 ? `Are you sure you want to delete '${esc(BY_ID[which[0]]?.t)}'?<br>(Only the shortcut. The game stays.)`
    : `Are you sure you want to delete these ${which.length} items?<br>(Only the shortcuts. The games stay.)`, "question",
    [["&Yes", () => { store.set("bin", b.filter((x) => !which.includes(x))); sound("recycle"); refreshAll(); }, true], ["&No"]]);
}

const GRID = { w: 75, h: 75, x: 2, y: 2 };
function renderDesktop() {
  const d = $("#desktop");
  const selIds = new Set($$(".dicon.sel", d).map((x) => x.dataset.id)), focusId = $(".dicon.focus", d)?.dataset.id;
  d.innerHTML = "";
  const binFull = store.get("bin", []).length > 0;
  const icons = [
    { id: "mycomputer", name: "My Computer", icon: "computer", open: () => openFolder(MYCOMP), props: () => showFolderProps(MYCOMP) },
    { id: "mygames", name: "My Games", icon: "folder", open: () => openFolder(ROOT), props: () => showFolderProps(ROOT) },
    { id: "ie", name: "Internet Explorer", icon: "ie", open: () => openBrowser() },
    { id: "bin", name: "Recycle Bin", icon: binFull ? "recyclefull" : "recycle", open: () => openFolder({ type: "bin" }), bin: true },
    ...store.get("shortcuts", []).map((id) => BY_ID[id]).filter(Boolean).map((g) => ({
      id: "g:" + g.id, name: g.t, icon: gameIcon(g), open: () => openGame(g), game: g,
    })),
  ];
  const pos = store.get("pos", {});
  const rows = Math.max(1, Math.floor((d.clientHeight - GRID.y) / GRID.h));
  const taken = new Set(icons.filter((i) => pos[i.id]).map((i) => `${pos[i.id][0]},${pos[i.id][1]}`));
  let slot = 0;
  const nextSlot = () => {
    for (;;) {
      const x = GRID.x + Math.floor(slot / rows) * GRID.w, y = GRID.y + (slot % rows) * GRID.h;
      slot++;
      if (!taken.has(`${x},${y}`)) { taken.add(`${x},${y}`); return [x, y]; }
    }
  };
  for (const ic of icons) {
    if (!pos[ic.id]) pos[ic.id] = nextSlot();
    const e = el("div", "dicon", `${icw(ic.icon, 32, !!ic.game)}<span class="lb"><span class="short">${esc(ic.name)}</span><span class="full">${esc(ic.name)}</span></span>`);
    e.dataset.id = ic.id;
    e.style.left = pos[ic.id][0] + "px"; e.style.top = pos[ic.id][1] + "px";
    if (selIds.has(ic.id)) e.classList.add("sel");
    if (ic.id === focusId) e.classList.add("focus");
    e.onmousedown = (ev) => {
      ev.stopPropagation(); closeMenus(); d.focus();
      if (ev.ctrlKey && ev.button === 0) { e.classList.toggle("sel"); focusIcon(e); return; }   // Ctrl+click: add or take away
      const wasSel = e.classList.contains("sel");
      if (!wasSel) selectOnly(e); else focusIcon(e);
      if (ev.button !== 0) return;
      // dragging moves all the selected icons
      const sx = ev.clientX, sy = ev.clientY;
      const group = $$(".dicon.sel", d).map((x) => ({ x, ox: parseInt(x.style.left), oy: parseInt(x.style.top) }));
      let moving = false;
      const mv = (m) => {
        if (!moving && Math.hypot(m.clientX - sx, m.clientY - sy) < 4) return;
        moving = true;
        for (const g of group) { g.x.style.left = g.ox + m.clientX - sx + "px"; g.x.style.top = g.oy + m.clientY - sy + "px"; }
      };
      const up = (m) => {
        removeEventListener("mousemove", mv); removeEventListener("mouseup", up);
        if (!moving) { if (wasSel) selectOnly(e); return; }   // a click on one of several selected: just that one
        const ids = group.map((g) => g.x.dataset.id);
        const br = $(`.dicon[data-id="bin"]`, d).getBoundingClientRect();
        const games = ids.map((id) => icons.find((i) => i.id === id)?.game).filter(Boolean);
        if (!ids.includes("bin") && games.length && m.clientX >= br.left && m.clientX <= br.right && m.clientY >= br.top && m.clientY <= br.bottom) {
          for (const g of games) binShortcut(g.id);
          return;
        }
        const p = store.get("pos", {});
        for (const g of group) p[g.x.dataset.id] = [Math.max(0, parseInt(g.x.style.left)), Math.max(0, parseInt(g.x.style.top))];
        store.set("pos", p);
      };
      addEventListener("mousemove", mv); addEventListener("mouseup", up);
    };
    e.ondblclick = ic.open;
    e.oncontextmenu = (ev) => {
      ev.preventDefault(); ev.stopPropagation(); closeMenus(); d.focus();
      if (!e.classList.contains("sel")) selectOnly(e); else focusIcon(e);
      const many = selectedIcons();
      let menu;
      if (many.length > 1) {
        const games = many.filter((i) => i.game);
        menu = [{ label: "&Open", bold: true, action: () => many.forEach((i) => i.open()) }, { sep: true },
          { label: "Cu&t", disabled: true }, { label: "&Copy", disabled: true }, { sep: true },
          { label: "&Delete", disabled: !games.length, action: () => games.forEach((i) => binShortcut(i.game.id)) }, { sep: true },
          { label: "P&roperties", disabled: true }];
      } else if (ic.bin) menu = [{ label: "&Open", bold: true, action: ic.open }, { label: "E&xplore", action: ic.open }, { sep: true },
        { label: "Empty Recycle &Bin", disabled: !binFull, action: () => emptyBin() }, { sep: true }, { label: "P&roperties", disabled: true }];
      else if (ic.game) menu = [...gameOpenItems(ic.game), { sep: true }, { label: "Cu&t", disabled: true }, { label: "&Copy", disabled: true },
        { sep: true }, { label: "Create &Shortcut", disabled: true }, { label: "&Delete", action: () => binShortcut(ic.game.id) }, { label: "Rena&me", disabled: true },
        { sep: true }, { label: "P&roperties", action: () => showProps(ic.game) }];
      else menu = [{ label: "&Open", bold: true, action: ic.open }, ...(ic.props ? [{ label: "E&xplore", action: ic.open }] : []), { sep: true },
        { label: "P&roperties", disabled: !ic.props, action: ic.props }];
      openMenu(menu, ev.clientX, ev.clientY);
    };
    d.appendChild(e);
    shortenLabel($(".short", e), ic.name);
  }
  store.set("pos", pos);
  function selectOnly(e) { $$(".dicon", d).forEach((x) => x.classList.remove("sel")); e.classList.add("sel"); focusIcon(e); }
  function focusIcon(e) { $$(".dicon", d).forEach((x) => x.classList.remove("focus")); e.classList.add("focus"); }
  function selectedIcons() { return $$(".dicon.sel", d).map((x) => icons.find((i) => i.id === x.dataset.id)).filter(Boolean); }
  // A drag on the desktop draws the selection box; the icons it touches are selected (Ctrl: added)
  d.onmousedown = (ev) => {
    if (ev.target !== d) return;
    d.focus();
    if (!ev.ctrlKey) $$(".dicon", d).forEach((x) => x.classList.remove("sel", "focus"));
    if (ev.button !== 0) return;
    const before = new Set($$(".dicon.sel", d));
    const sx = ev.clientX, sy = ev.clientY;
    let box = null;
    const mv = (m) => {
      if (!box) {
        if (Math.hypot(m.clientX - sx, m.clientY - sy) < 3) return;
        box = el("div", "marquee");
        d.appendChild(box);
      }
      const r0 = d.getBoundingClientRect();
      const x0 = Math.max(r0.left, Math.min(sx, m.clientX)), x1 = Math.min(r0.right - 1, Math.max(sx, m.clientX));
      const y0 = Math.max(r0.top, Math.min(sy, m.clientY)), y1 = Math.min(r0.bottom - 1, Math.max(sy, m.clientY));
      Object.assign(box.style, { left: x0 - r0.left + "px", top: y0 - r0.top + "px", width: Math.max(0, x1 - x0) + "px", height: Math.max(0, y1 - y0) + "px" });
      for (const x of $$(".dicon", d)) {
        // the icon and its label, not the empty sides of the label's column
        const parts = [$(".icw", x), ...$$(".lb > span", x).filter((sp) => sp.offsetWidth)].map((p) => p.getBoundingClientRect());
        const hit = parts.some((r) => r.right >= x0 && r.left <= x1 && r.bottom >= y0 && r.top <= y1);
        x.classList.toggle("sel", before.has(x) !== hit);
      }
    };
    const up = () => { removeEventListener("mousemove", mv); removeEventListener("mouseup", up); box?.remove(); };
    addEventListener("mousemove", mv); addEventListener("mouseup", up);
  };
  d.onkeydown = (ev) => {
    if (ev.key === "a" && ev.ctrlKey) { ev.preventDefault(); $$(".dicon", d).forEach((x) => x.classList.add("sel")); return; }
    const many = selectedIcons();
    if (!many.length) return;
    if (ev.key === "Enter") many.forEach((i) => i.open());
    if (ev.key === "Delete") many.filter((i) => i.game).forEach((i) => binShortcut(i.game.id));
  };
  d.oncontextmenu = (ev) => {
    ev.preventDefault();
    openMenu([
      { label: "Active &Desktop", sub: () => [{ label: "&View As Web Page", disabled: true }] },
      { sep: true },
      { label: "Arrange &Icons", sub: () => [{ label: "by &Name", action: arrangeDesktop }] },
      { label: "Line &Up Icons", action: lineUpDesktop },
      { sep: true },
      { label: "R&efresh", action: () => loadGames().then(() => refreshAll()) },
      { label: "&Full Screen\tF11", check: isFullScreen(), action: toggleFullScreen },
      { sep: true },
      { label: "&Paste", disabled: true }, { label: "Paste &Shortcut", disabled: true },
      { sep: true },
      { label: "Ne&w", sub: () => [{ label: "&Folder", disabled: true }, { label: "&Shortcut", disabled: true }] },
      { sep: true },
      { label: "P&roperties", action: () => showDisplay() },
    ], ev.clientX, ev.clientY);
  };
}
// Windows 98 stops a long icon name after two lines with "..." (shown whole when selected)
// Two lines and "...", as Explorer cuts icon names, measured on a canvas (no page layout,
// so a folder of thousands of games opens as fast as before).
const _fit = { ctx: null, ready: false, cache: new Map() };
function fitLabel(name, width, lines = 2) {
  const key = width + "|" + lines + "|" + name;
  if (_fit.cache.has(key)) return _fit.cache.get(key);
  // measured in the font the names are drawn in (the page's, 13 px); before it has loaded, nothing is kept
  const ready = document.fonts.status === "loaded";
  if (!_fit.ctx || !_fit.ready) {
    const cs = getComputedStyle(document.body);
    _fit.ctx ||= document.createElement("canvas").getContext("2d");
    _fit.ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    _fit.ready = ready;
  }
  const w = (t) => _fit.ctx.measureText(t).width;
  const wrap = (text) => {           // greedy word wrap; a word too long for a line breaks anywhere
    const out = []; let line = "";
    // as the page breaks lines: at spaces, and after a hyphen
    for (const word of text.split(" ")) {
      word.split(/(?<=-)/).forEach((part, pi) => {
        const t = line ? line + (pi ? "" : " ") + part : part;
        if (w(t) <= width) { line = t; return; }
        if (line) out.push(line);
        line = part;
        while (w(line) > width) { let i = line.length - 1; while (i > 1 && w(line.slice(0, i)) > width) i--; out.push(line.slice(0, i)); line = line.slice(i); }
      });
    }
    if (line) out.push(line);
    return out;
  };
  let res = name;
  if (wrap(name).length > lines) {
    const words = name.split(" ");
    res = null;
    for (let n = words.length - 1; n >= 1 && !res; n--) { const t = words.slice(0, n).join(" ") + "..."; if (wrap(t).length <= lines) res = t; }
    for (let t = name; !res && t.length > 1;) { t = t.slice(0, -1); if (wrap(t + "...").length <= lines) res = t + "..."; }
  }
  if (ready) _fit.cache.set(key, res);
  return res;
}
function shortenLabel(span, name) {
  const lh = parseFloat(getComputedStyle(span).lineHeight) || 15;
  if (span.offsetHeight <= lh * 2 + 2) return;
  let words = name.split(" ");
  while (words.length > 1) {
    words.pop();
    span.textContent = words.join(" ") + "...";
    if (span.offsetHeight <= lh * 2 + 2) return;
  }
  let t = name;
  while (t.length > 1) { t = t.slice(0, -1); span.textContent = t + "..."; if (span.offsetHeight <= lh * 2 + 2) return; }
}
function arrangeDesktop() { store.set("pos", {}); renderDesktop(); }
function lineUpDesktop() {
  const p = store.get("pos", {});
  for (const k of Object.keys(p)) p[k] = [GRID.x + Math.round((p[k][0] - GRID.x) / GRID.w) * GRID.w, GRID.y + Math.round((p[k][1] - GRID.y) / GRID.h) * GRID.h];
  store.set("pos", p);
  renderDesktop();
}

// ------------------------------------------------------------------ Internet Explorer (1998 mode)
// The web as it was in a year: the Wayback Machine's copies of pages (the backend's /api/web fetches
// and rewrites them: links come back to it, pictures load from the archive, scripts are taken out).
// The page shows in a sandboxed frame that runs no scripts; this window reads it (same origin) for its
// address and title, and sends links meant for the whole window or a new one to the frame itself.
const IETB = { back: 0, forward: 1, stop: 2, refresh: 3, home: 4, search: 5, favorites: 6, history: 12 };
const IE_YEARS = Array.from({ length: 17 }, (_, i) => 1996 + i);
const IE_SITES = [
  ["Search the Web", [["Yahoo!", "www.yahoo.com"], ["AltaVista", "www.altavista.digital.com"], ["Excite", "www.excite.com"], ["Lycos", "www.lycos.com"],
    ["HotBot", "www.hotbot.com"], ["Infoseek", "www.infoseek.com"], ["WebCrawler", "www.webcrawler.com"], ["Ask Jeeves", "www.askjeeves.com"], ["Google", "www.google.com"]]],
  ["Games", [["id Software", "www.idsoftware.com"], ["Blizzard", "www.blizzard.com"], ["3D Realms", "www.3drealms.com"], ["Valve", "www.valvesoftware.com"],
    ["LucasArts", "www.lucasarts.com"], ["Sierra", "www.sierra.com"], ["Westwood", "www.westwood.com"], ["Interplay", "www.interplay.com"],
    ["Epic MegaGames", "www.epicgames.com"], ["Nintendo", "www.nintendo.com"], ["Sega", "www.sega.com"], ["PlayStation", "www.playstation.com"],
    ["GameSpot", "www.gamespot.com"], ["IGN", "www.ign.com"], ["PC Gamer", "www.pcgamer.com"], ["Blue's News", "www.bluesnews.com"]]],
  ["Hardware", [["3dfx", "www.3dfx.com"], ["NVIDIA", "www.nvidia.com"], ["Creative Labs", "www.creative.com"], ["Intel", "www.intel.com"], ["AMD", "www.amd.com"]]],
  ["News", [["CNN", "www.cnn.com"], ["BBC News", "news.bbc.co.uk"], ["MSNBC", "www.msnbc.com"], ["The New York Times", "www.nytimes.com"], ["Wired", "www.wired.com"], ["Slashdot", "slashdot.org"]]],
  ["Downloads", [["Download.com", "www.download.com"], ["TUCOWS", "www.tucows.com"], ["Shareware.com", "www.shareware.com"], ["WinFiles", "www.winfiles.com"]]],
  ["Around the Web", [["GeoCities", "www.geocities.com"], ["Tripod", "www.tripod.com"], ["Angelfire", "www.angelfire.com"], ["Space Jam", "www.spacejam.com"],
    ["Netscape", "home.netscape.com"], ["Microsoft", "www.microsoft.com"], ["Apple", "www.apple.com"], ["Amazon.com", "www.amazon.com"], ["eBay", "www.ebay.com"], ["AOL", "www.aol.com"]]],
];
let ieScrollCss = null;
// a year as the archive's time: that year on today's date (the copy nearest 17 December 1998, on 17 December)
const ieTs = (year) => { const d = new Date(); return `${year}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`; };
const ieAddr = (u) => (/^[a-z]+:\/\//i.test(u) ? u : "http://" + u);
const ieSrc = (ts, u) => `/api/web?ts=${encodeURIComponent(ts)}&url=${encodeURIComponent(ieAddr(u))}`;
const ieDate = (ts) => { const m = /^(\d{4})(\d\d)?(\d\d)?/.exec(ts || ""); if (!m) return "";
  return m[2] ? new Date(+m[1], +m[2] - 1, +(m[3] || 1)).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : m[1]; };

// The start page: 1998's famous sites, for the year picked
function ieStartPage(year) {
  const groups = IE_SITES.map(([h, sites]) => `<td valign="top" width="33%"><font face="Arial" size="2"><b>${esc(h)}</b><br>
    ${sites.map(([t, u]) => `<a href="${esc(ieSrc(ieTs(year), u))}">${esc(t)}</a>`).join("<br>\n")}</font><br><br></td>`);
  const rows = [];
  for (let i = 0; i < groups.length; i += 3) rows.push(`<tr>${groups.slice(i, i + 3).join("")}</tr>`);
  return `<html><head><title>Start Page</title><meta name="w98-start" content="1"></head>
    <body bgcolor="#ffffff" link="#0000cc" vlink="#551a8b" style="margin:16px">
    <table width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="#000080" style="padding:8px 12px">
      <font face="Arial" size="5" color="#ffffff"><b>The Web in ${year}</b></font><br>
      <font face="Arial" size="2" color="#c0c0ff">Pages as they were, from the Wayback Machine at web.archive.org</font></td></tr></table>
    <p><font face="Times New Roman" size="3">Type an address in the <b>Address</b> bar, or pick a site. The <b>Year</b> box takes you to another year.
    Old pages can take a while to come: the archive looks for the copy nearest today's date in that year.</font></p>
    <hr size="1" noshade><table width="100%" cellpadding="4" cellspacing="0">${rows.join("")}</table><hr size="1" noshade>
    <font face="Arial" size="1" color="#808080">Best viewed with Internet Explorer 5 at 800 x 600. Scripts, Java and plug-ins don't run here.</font>
    </body></html>`;
}

function openBrowser(addr) {
  const W = createWindow({ title: "Internet Explorer", icon: "ie", w: 820, h: 600 });
  const st = { year: store.get("ieYear", 1998), cur: null, back: [], fwd: [], how: "go", spin: null };
  W.body.innerHTML = `<div class="coolbar">
      <div class="band menuband"><div class="menubar"></div><div class="throbber"><div></div></div></div>
      <div class="band tb ietb"></div>
      <div class="band"><div class="addr"><span>A<u>d</u>dress</span><div class="combo sunken"><span class="ai">${img("iepage", 16)}</span><input class="t ieurl" spellcheck="false" autocomplete="off"><button class="btn ddb" tabindex="-1">6</button></div><button class="btn iego">Go</button></div>
        <div class="filt"><span><u>Y</u>ear</span><select class="field ieyr">${IE_YEARS.map((y) => `<option ${y === st.year ? "selected" : ""}>${y}</option>`).join("")}</select></div></div>
    </div>
    <div class="iebox"><iframe class="ieframe" sandbox="allow-same-origin allow-forms" title="Web page"></iframe></div>
    <div class="statusbar"><div class="s1">Done</div><div class="s2" style="width:150px"></div><div class="s3" style="width:120px">${img("globe", 16)}<span>Internet</span></div><div class="grip-r">o</div></div>`;
  const frame = $(".ieframe", W.body), url = $(".ieurl", W.body), tb = $(".ietb", W.body), s1 = $(".s1", W.body), s2 = $(".s2", W.body);
  const tbtn = (key, label, fn, dd) => {
    const b = el("div", "tbbtn ie" + (dd ? " hasdd" : ""), `<div class="ti" style="background-position:-${IETB[key] * 20}px 0"></div><span>${label}</span>${dd ? '<span class="dd">6</span>' : ""}`);
    b.onmousedown = (e) => e.stopPropagation();
    b.onclick = (e) => { if (!b.classList.contains("dis")) fn(e, b); };
    tb.appendChild(b);
    return b;
  };
  const menuAt = (b, items) => { const r = b.getBoundingClientRect(); openMenu(items, r.left, r.bottom); };
  const spin = (on) => {
    st.spin?.cancel(); st.spin = null;
    if (on) st.spin = $(".throbber div", W.body).animate([{ backgroundPosition: "0 0" }, { backgroundPosition: "0 -880px" }], { duration: 900, easing: "steps(40)", iterations: Infinity });
    bStop.classList.toggle("dis", !on);
  };
  const label = (p) => (p ? p.title || p.url : "Start Page");
  // where the frame goes: a page {ts, url} (ts the year, or a capture's time), or null for the start page
  const load = (p, how = "go") => {
    if (how === "go" && st.cur !== undefined) { st.back.push(st.cur); st.fwd = []; }
    st.how = how;
    st.cur = p;
    spin(true);
    if (!p) { frame.removeAttribute("src"); frame.srcdoc = ieStartPage(st.year); s1.textContent = "Opening page Start Page..."; }
    else { frame.removeAttribute("srcdoc"); frame.src = ieSrc(p.ts, p.url); url.value = ieAddr(p.url); s1.textContent = `Opening page ${ieAddr(p.url)}...`; }
    sound("nav");
    sync();
  };
  const go = (text) => {
    text = (text || "").trim();
    if (!text) return;
    const typed = store.get("ieTyped", []).filter((x) => x !== text);
    store.set("ieTyped", [text, ...typed].slice(0, 15));
    load({ ts: ieTs(st.year), url: text });
  };
  const back = () => { if (st.back.length) { st.fwd.push(st.cur); load(st.back.pop(), "hist"); } };
  const fwd = () => { if (st.fwd.length) { st.back.push(st.cur); load(st.fwd.pop(), "hist"); } };
  const jump = (list, i, other) => {   // Back's or Forward's list: straight to one of them, the ones passed to the other list
    const idx = list.length - 1 - i, passed = list.splice(idx + 1), p = list.pop();
    other.push(st.cur, ...passed.reverse());
    load(p, "hist");
  };
  const histItems = (list, other) => list.slice().reverse().slice(0, 9).map((p, i) => ({ label: label(p), action: () => jump(list, i, other) }));
  const refresh = () => { if (st.cur) { spin(true); frame.contentWindow?.location.reload(); } else load(null, "hist"); };
  const stop = () => { try { frame.contentWindow?.stop(); } catch { /* gone */ } spin(false); s1.textContent = "Done"; };
  const home = () => load(null);
  const sync = () => { bBack.classList.toggle("dis", !st.back.length); bFwd.classList.toggle("dis", !st.fwd.length); };

  const bBack = tbtn("back", "Back", (e, b) => (e.target.closest(".dd") ? menuAt(b, histItems(st.back, st.fwd)) : back()), true);
  const bFwd = tbtn("forward", "Forward", (e, b) => (e.target.closest(".dd") ? menuAt(b, histItems(st.fwd, st.back)) : fwd()), true);
  const bStop = tbtn("stop", "Stop", stop);
  tbtn("refresh", "Refresh", refresh);
  tbtn("home", "Home", home);
  tb.appendChild(el("div", "tbsep2"));
  tbtn("search", "Search", () => go("www.altavista.digital.com"));
  tbtn("favorites", "Favorites", (e, b) => menuAt(b, favItems()), true);
  tbtn("history", "History", (e, b) => menuAt(b, historyItems()), true);

  // Favorites: the start page's sites, and the pages you add (kept with the desktop's other settings)
  const favs = () => store.get("ieFavs", []);
  const addFav = () => {
    if (!st.cur) return msgBox("Add Favorite", "The start page is always on the Favorites menu.", "info");
    const f = favs().filter((x) => x.url !== st.cur.url);
    store.set("ieFavs", [...f, { t: label(st.cur), url: st.cur.url, ts: st.cur.ts }]);
    s1.textContent = `${label(st.cur)} is on the Favorites menu now.`;
  };
  const favItems = () => [
    { label: "&Add to Favorites...", action: addFav },
    { label: "&Organize Favorites...", disabled: !favs().length, action: organizeFavs },
    { sep: true },
    ...IE_SITES.map(([h, sites]) => ({ label: h, icon: "folder", sub: () => sites.map(([t, u]) => ({ label: t, icon: "iepage", action: () => go(u) })) })),
    ...(favs().length ? [{ sep: true }] : []),
    ...favs().map((f) => ({ label: f.t, icon: "iepage", action: () => load({ ts: f.ts || ieTs(st.year), url: f.url }) })),
  ];
  const organizeFavs = () => {
    const D = dialog("Organize Favorites", `<div class="dlgbody">Pick a page and click Delete to take it off the Favorites menu.
      <div class="listbox sunken iefavs" style="height:160px;margin-top:6px">${favs().map((f, i) => `<div data-i="${i}">${esc(f.t)}</div>`).join("")}</div></div>`,
      [["Delete", () => { const s = $(".iefavs .sel", D.body); if (s) { const f = favs(); f.splice(+s.dataset.i, 1); store.set("ieFavs", f); } }], ["Close"]], { w: 360 });
    $$(".iefavs div", D.body).forEach((d) => { d.onmousedown = () => { $$(".iefavs div", D.body).forEach((x) => x.classList.remove("sel")); d.classList.add("sel"); }; });
  };
  // History: the pages seen lately, in any window
  const remember = (p) => {
    const h = store.get("ieHistory", []).filter((x) => x.url !== p.url);
    store.set("ieHistory", [{ t: label(p), url: p.url, ts: p.ts }, ...h].slice(0, 30));
  };
  const historyItems = () => {
    const h = store.get("ieHistory", []);
    return h.length ? [...h.slice(0, 20).map((p) => ({ label: p.t + `  (${ieDate(p.ts).replace(/^.* /, "")})`, icon: "iepage", action: () => load({ ts: p.ts, url: p.url }) })),
      { sep: true }, { label: "&Clear History", action: () => store.set("ieHistory", []) }] : [{ label: "(Empty)", disabled: true }];
  };

  menuBar($(".menubar", W.body), {
    File: () => [{ label: "&New Window", action: () => openBrowser() }, { label: "&Open...", action: () => { url.focus(); url.select(); } }, { sep: true },
      { label: "&Close", action: () => W.close() }],
    Edit: () => [{ label: "&Copy", action: () => { try { navigator.clipboard?.writeText(frame.contentWindow.getSelection().toString()); } catch { /* none */ } } },
      { label: "Select &All", action: () => { try { const d = frame.contentDocument; d.getSelection().selectAllChildren(d.body); } catch { /* none */ } } }],
    View: () => [{ label: "&Stop", disabled: !st.spin, action: stop }, { label: "&Refresh", action: refresh }, { sep: true },
      { label: "&Year", sub: () => IE_YEARS.map((y) => ({ label: String(y), radio: y === st.year, action: () => setYear(y) })) }],
    Go: () => [{ label: "&Back", disabled: !st.back.length, action: back }, { label: "&Forward", disabled: !st.fwd.length, action: fwd }, { sep: true },
      { label: "&Home Page", action: home }, { label: "&Search the Web", action: () => go("www.altavista.digital.com") }],
    Favorites: favItems,
    Help: () => [{ label: "&About Internet Explorer", action: () => dialog("About Internet Explorer", `<div class="msg">${img("ie")}<div class="t"><b>Internet Explorer</b><br>for Windows 98 Game Launcher<br><br>
      The web as it was, from the Wayback Machine at web.archive.org: the copy of a page nearest today's date in the year in the Year box.<br><br>
      Pages show without their scripts, Java or plug-ins, and nothing is sent to the sites themselves.</div></div>`, [["OK", null, true]], { w: 380 }) }],
  });

  // a year: the start page in it, or the page you're on as it was then
  const setYear = (y) => {
    st.year = y; store.set("ieYear", y); $(".ieyr", W.body).value = String(y);
    load(st.cur ? { ts: ieTs(y), url: st.cur.url } : null, st.cur ? "go" : "hist");
  };
  $(".ieyr", W.body).onchange = (e) => setYear(+e.target.value);
  $(".iego", W.body).onclick = () => go(url.value);
  url.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); go(url.value); frame.focus(); } };
  url.onfocus = () => setTimeout(() => url.select(), 0);
  $(".ddb", W.body).onmousedown = (e) => { e.stopPropagation(); const r = $(".combo", W.body).getBoundingClientRect();
    const t = store.get("ieTyped", []);
    openMenu(t.length ? t.map((x) => ({ label: x, action: () => { url.value = x; go(x); } })) : [{ label: "(Empty)", disabled: true }], r.left, r.bottom); };

  // A page (or one of its frames) came: read where it is, and hook its links and clicks
  const hook = (doc) => {
    if (!doc || doc.__w98) return;
    doc.__w98 = true;
    // Windows 98's scroll bars in the page too (the desktop's own, from style.css)
    ieScrollCss ??= [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch { return []; } })
      .map((r) => r.cssText).filter((t) => t.startsWith("::-webkit-scrollbar")).join("\n");
    const css = doc.createElement("style");
    css.textContent = ieScrollCss;
    (doc.head || doc.documentElement)?.appendChild(css);
    doc.addEventListener("mousedown", () => { closeMenus(); W.activate(); }, true);
    doc.addEventListener("keydown", keys, true);
    doc.addEventListener("mouseover", (e) => {
      const a = e.target.closest?.("a[href], area[href]");
      const q = a && new URL(a.href, location.href).searchParams.get("url");
      s1.textContent = q || (a && !a.href.startsWith(location.origin) ? a.href : st.spin ? s1.textContent : "Done");
    });
    doc.addEventListener("click", (e) => {
      const a = e.target.closest?.("a[href], area[href]");
      if (!a) return;
      const href = a.getAttribute("href") || "";
      if (href.startsWith("#")) return;
      const q = new URL(a.href, location.href);
      if (q.origin !== location.origin || q.pathname !== "/api/web") { e.preventDefault(); return; }   // mailto: and the like: nowhere to go
      const t = (a.getAttribute("target") || "").toLowerCase();
      const named = t && !t.startsWith("_") && [...frame.contentDocument.querySelectorAll("frame, iframe")].some((f) => f.name.toLowerCase() === t);
      if (doc === frame.contentDocument && !t || ["_top", "_parent", "_blank", "_new"].includes(t) || (t && !t.startsWith("_") && !named) || t === "_self" && doc === frame.contentDocument) {
        e.preventDefault();
        load({ ts: q.searchParams.get("ts"), url: q.searchParams.get("url") });
      }
    }, true);
    // A form (a search box): its question asked of the archive at the form's own address. Forms that
    // send their answers (POST) went to the site itself, and can't here.
    doc.addEventListener("submit", (e) => {
      e.preventDefault();
      const f = e.target, q = new URL(f.getAttribute("action") || location.href, location.href);
      const cap = (doc.querySelector('meta[name="w98-capture"]')?.content || "").split(" ");
      const orig = q.pathname === "/api/web" && q.searchParams.get("url") || cap[1];
      if (!orig || (f.getAttribute("method") || "get").toLowerCase() !== "get") {
        s1.textContent = "This form sent its answers to the site itself, which archived pages can't do.";
        return;
      }
      const u = new URL(orig);
      u.search = new URLSearchParams(new FormData(f, e.submitter)).toString();
      load({ ts: q.searchParams.get("ts") || cap[0] || ieTs(st.year), url: u.toString() });
    }, true);
    for (const f of doc.querySelectorAll("frame, iframe")) {
      f.addEventListener("load", () => hook(f.contentDocument));
      if (f.contentDocument?.readyState === "complete") hook(f.contentDocument);
    }
  };
  frame.addEventListener("load", () => {
    const doc = frame.contentDocument;
    if (!doc || (!frame.srcdoc && !frame.src)) return;
    spin(false);
    const cap = doc.querySelector('meta[name="w98-capture"]')?.content || "";
    const sp = cap.indexOf(" ");
    if (st.cur && sp > 0) {
      st.cur = { ts: cap.slice(0, sp), url: cap.slice(sp + 1), title: doc.title.trim(), err: !!doc.querySelector('meta[name="w98-error"]') };
      url.value = st.cur.url;
      s2.textContent = st.cur.err ? "" : "Archived " + ieDate(st.cur.ts);
      if (!st.cur.err) remember(st.cur);
    } else if (!st.cur) { url.value = ""; s2.textContent = ""; }
    W.setTitle(`${st.cur ? st.cur.title || st.cur.url : "Start Page"} - Internet Explorer`);
    s1.textContent = "Done";
    hook(doc);
    sync();
  });
  // F5, Esc, Alt+Left/Right and Alt+Home, in the window and in the page
  const keys = (e) => {
    if (e.key === "F5") { e.preventDefault(); refresh(); }
    else if (e.key === "Escape" && st.spin) { e.preventDefault(); stop(); }
    else if (e.altKey && e.key === "ArrowLeft") { e.preventDefault(); back(); }
    else if (e.altKey && e.key === "ArrowRight") { e.preventDefault(); fwd(); }
    else if (e.altKey && e.key === "Home") { e.preventDefault(); home(); }
    else if (e.altKey && e.key.toLowerCase() === "d") { e.preventDefault(); url.focus(); url.select(); }
  };
  W.el.addEventListener("keydown", keys);
  W.el.addEventListener("mouseup", (e) => { if (e.button === 3 || e.button === 4) { e.preventDefault(); e.button === 3 ? back() : fwd(); } });
  st.cur = undefined;   // the first page isn't Back's
  if (addr) load({ ts: ieTs(st.year), url: addr }); else load(null);
  st.back = [];
  sync();
  return W;
}

// ------------------------------------------------------------------ taskbar
function buildTaskbar() {
  $("#start").innerHTML = `<img src="${W98}bitmaps/explorer-143.png" alt=""><span>Start</span>`;
  $("#start").onmousedown = (e) => { e.stopPropagation(); toggleStart(); };
  const q = $("#quick");
  const quick = [["ie", "Launch Internet Explorer Browser", () => openBrowser()], ["showdesk", "Show Desktop", () => { for (const w of WINS) if (!w.dialog && !w.el.classList.contains("min")) w.minimize(); }],
    ["folder", "My Games", () => openFolder(ROOT)], ["control", "Control Panel", () => openFolder(child(MYCOMP, { type: "control" }))]];
  for (const [icon, title, fn] of quick) {
    const b = el("div", "qbtn", img(icon, 16));
    b.title = title;
    b.onmousedown = (e) => e.stopPropagation();
    b.onclick = fn;
    q.appendChild(b);
  }
  $("#tray").insertAdjacentHTML("afterbegin", img("volume", 16, 'id="trayvol" title="Volume"'));
  // the speaker opens Sounds (this desktop's own sounds; Windows' volume is Windows' own)
  $("#trayvol").onmousedown = (e) => e.stopPropagation();
  $("#trayvol").onclick = () => showSounds();
}
function tick() {
  const now = DEMO ? new Date(1998, 5, 25, 12, 0) : new Date();   // fixed in demos so screenshots compare
  const c = $("#clock");
  c.textContent = now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  c.title = now.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Meta" || (e.ctrlKey && e.key === "Escape")) { e.preventDefault(); toggleStart(); }
  if (e.key === "F11") { e.preventDefault(); toggleFullScreen(); }
  if (e.key === "F1") { e.preventDefault(); showHelp(); }
});

// Full screen: the Tauri window does it itself (and remembers it for the next start); in Edge the page asks the browser.
let FULLSCREEN = false, START_FULL = false, STEP_ASIDE = false, CLOSE_ON_EXIT = true, KIT_OK = false, RUSTDOS_OK = false, APPLYING = false;
const isFullScreen = () => (window.NATIVE98 ? FULLSCREEN : !!document.fullscreenElement);
async function toggleFullScreen() {
  closeMenus();
  if (window.NATIVE98) {
    try { FULLSCREEN = START_FULL = (await api("/api/fullscreen", { on: !FULLSCREEN })).on; } catch (e) { msgBox("Full Screen", e.message); }
  } else if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
}

// ------------------------------------------------------------------ Properties > Rust-DOS
// Where the game plays, kept in the kit's games list (kit\games.txt and friends).
// Properties > Saves: what eXo keeps of an eXoDOS game (eXoDOS\!save\<game>.zip, the files changed since it was
// installed), and Keep Saves Now / Restore / Delete, as eXo's own uninstall and install do them.
function savesTab(g) {
  return (p) => {
    p.innerHTML = `<div style="display:flex;gap:12px;align-items:flex-start">${img("shell32-7", 32)}<div>eXo keeps an MS-DOS game's saves and settings, the files that changed since it was installed, in eXoDOS\\!save. Installing the game again offers them back.</div></div>
      <div class="etched" style="margin:12px 0"></div>
      <div class="kv"><div>Kept:</div><div class="svw">Looking...</div><div>Size:</div><div class="svs"></div><div>Location:</div><div class="svl" style="word-break:break-all"></div></div>
      <div style="margin-top:10px">Files:</div><div class="listbox sunken svf" style="height:96px;background:#fff;margin-top:4px"></div>
      <div class="setbtns">${btnHtml("&Keep Saves Now", "svk")}${btnHtml("&Restore", "svr")}${btnHtml("&Delete", "svd")}</div>`;
    let info = null;
    const when = (s) => new Date(s * 1000).toLocaleString(undefined, { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
    const draw = (i) => {
      info = i;
      if (!$(".svw", p)) return;      // the tab was left meanwhile
      const k = i.kept;
      $(".svw", p).textContent = !i.supported ? "eXo doesn't keep saves for this game." : k ? when(k.when) : "Nothing yet";
      $(".svs", p).textContent = k ? `${fmtSize(k.bytes)}, ${k.files.length} file${k.files.length === 1 ? "" : "s"}` : "";
      $(".svl", p).textContent = i.supported ? i.file : "";
      $(".svf", p).innerHTML = k ? k.files.map((f) => `<div>${esc(f)}</div>`).join("") : `<div style="color:#808080">${i.supported && !i.installed ? "(The game isn't installed.)" : "(None)"}</div>`;
      $(".svk", p).disabled = !i.supported || !i.installed;
      $(".svr", p).disabled = !k || !i.installed;
      $(".svd", p).disabled = !k;
    };
    const run = async (action) => {
      document.body.classList.add("hourglass");
      try {
        const r = await api("/api/saves", { id: g.id, action });
        if (r.info) draw(r.info);
        return r;
      } catch (e) { msgBox("Saves", esc(e.message).replace(/\n/g, "<br>"), "error"); return null; }
      finally { document.body.classList.remove("hourglass"); }
    };
    $(".svk", p).onclick = async () => {
      if (info?.kept && !(await ask("Keep Saves Now", `This replaces the saves of ${esc(g.t)} kept on ${esc(when(info.kept.when))}.<br><br>Keep the saves now?`))) return;
      const r = await run("keep");
      if (r && r.kept === false) msgBox("Saves", `No file has changed since ${esc(g.t)} was installed, so there was nothing new to keep.${info?.kept ? " The saves kept before are still there." : ""}`);
      else if (r?.kept) sound("default");
    };
    $(".svr", p).onclick = async () => {
      if (!(await ask("Restore Saves", `The kept files of ${esc(g.t)} (${esc(when(info.kept.when))}) replace the ones in its folder now.<br><br>Restore them?`))) return;
      if (await run("restore")) sound("default");
    };
    $(".svd", p).onclick = async () => {
      if (!(await ask("Delete Saves", `Move the kept saves of ${esc(g.t)} to the Recycle Bin?`))) return;
      if (await run("delete")) sound("recycle");
    };
    $$(".setbtns .btn", p).forEach((b) => { b.disabled = true; });
    api("/api/saves?id=" + encodeURIComponent(g.id)).then(draw).catch((e) => { $(".svw", p).textContent = e.message; });
  };
}
function rustTab(g, W) {
  return (p) => {
    p.innerHTML = "Loading...";
    api("/api/runs?id=" + encodeURIComponent(g.id)).then((k) => {
      const exoName = RUNS_TEXT({ ...g, r: "exo" });
      p.innerHTML = `<div style="display:flex;align-items:center;gap:14px">${img("rustdos")}<div>Plays in: <b class="now">${esc(RUNS_TEXT({ ...g, r: k.runs }) || "(not installed)")}</b></div></div>
        <div class="etched" style="margin:10px 0"></div>
        <fieldset><legend>Start this game in</legend>
          <label><input type="radio" name="rd" value="1" ${k.wanted && !k.exoWay ? "checked" : ""} ${k.can && !k.exoWay ? "" : "disabled"}> <span><u>R</u>ust-DOS</span></label>
          <label style="margin-top:5px"><input type="radio" name="rd" value="0" ${k.wanted && !k.exoWay ? "" : "checked"}> <span><u>${esc(exoName.slice(0, 1))}</u>${esc(exoName.slice(1))}</span></label>
          ${k.exoWay ? `<div class="hint">Every ${esc({ dos: "eXoDOS", w9x: "eXoWin9x", w3x: "eXoWin3x" }[g.c] || "")} game plays eXo's way, as set in Games Setup (Control Panel). Set the collection back to Rust-DOS there to choose game by game.</div>`
            : k.can ? "" : `<div class="hint">eXo has no DOSBox-X setup with its Windows 98 for this game, so it can't start in Rust-DOS.</div>`}
        </fieldset>
        ${g.c === "w9x" ? `<fieldset><legend>Rust-DOS's built-in Windows</legend>
          <div>Rust-DOS <u>s</u>ettings for this game:</div>
          <input class="field set" style="width:100%;margin-top:3px" spellcheck="false" placeholder="e.g. win32_depth=8; fullscreen=true">
        </fieldset>` : ""}
        ${k.exoWay ? "" : `<div class="hint">Hold Shift while a game starts to play it eXo's way that time. Saved in kit\\${esc(k.list)}.</div>`}`;
      if (g.c === "w9x") $(".set", p).value = k.settings;
      const state = () => ({ rust: $("input[name=rd]:checked", p)?.value === "1",
        settings: g.c === "w9x" ? $(".set", p).value.trim() : undefined });
      let first = JSON.stringify(state());
      const applyBtn = $$(".btnrow .btn", W.el).find((b) => b.textContent === "Apply");
      const changed = () => { if (applyBtn) applyBtn.disabled = JSON.stringify(state()) === first; };
      for (const i of $$("input,select", p)) { i.oninput = changed; i.onchange = changed; }
      W.applyRust = async () => {
        if (JSON.stringify(state()) === first) return;
        document.body.classList.add("hourglass");
        try {
          await api("/api/runs", { id: g.id, ...state() });
          await waitApplyQuietly();
        } catch (e) { msgBox("Plays in", esc(e.message), "error"); }
        document.body.classList.remove("hourglass");
        await loadGames(); refreshAll();
        // Apply (the window stays open): show where it starts now
        const ng = GAMES.find((x) => x.id === g.id);
        if (ng && WINS.has(W)) { $(".now", p).textContent = RUNS_TEXT(ng) || "(not installed)"; first = JSON.stringify(state()); changed(); }
      };
    }).catch((e) => { p.textContent = e.message; });
  };
}

// ------------------------------------------------------------------ System Configuration Utility (msconfig)
// How the desktop starts. The logo and sound are kept in the page's storage, full screen in settings.json.
const startupSettings = () => ({ logo: true, sound: true, ...store.get("startup", {}) });
function showMsconfig() {
  if (raiseOne("msconfig")) return;
  const su = startupSettings();
  let full = START_FULL, aside = STEP_ASIDE, close = CLOSE_ON_EXIT;
  const W = dialog("System Configuration Utility", "", [["OK", () => apply(), true], ["Cancel"], ["&Apply", () => { apply(); return false; }]], { w: 420, icon: "msconfig" });
  const apply = () => {
    store.set("startup", su);
    if (window.NATIVE98 && full !== START_FULL)
      api("/api/fullscreen", { on: full, now: false }).then(() => { START_FULL = full; }).catch((e) => msgBox("System Configuration Utility", esc(e.message), "error"));
    if (aside !== STEP_ASIDE)
      api("/api/prefs", { stepAside: aside }).then(() => { STEP_ASIDE = aside; }).catch((e) => msgBox("System Configuration Utility", esc(e.message), "error"));
    if (close !== CLOSE_ON_EXIT)
      api("/api/prefs", { closeOnExit: close }).then(() => { CLOSE_ON_EXIT = close; }).catch((e) => msgBox("System Configuration Utility", esc(e.message), "error"));
  };
  tabbed(W, ["General", "Games"], [
    (p) => {
      const draw = () => {
        const mode = su.logo && su.sound ? "normal" : !su.logo && !su.sound && !su.sel ? "quick" : "sel";
        p.innerHTML = `<fieldset><legend>Startup selection</legend>
            <label style="display:block;margin:2px 0 6px"><input type="radio" name="su" value="normal" ${mode === "normal" ? "checked" : ""}> <span><u>N</u>ormal startup - show the Windows 98 logo and play the startup sound</span></label>
            <label style="display:block;margin-bottom:6px"><input type="radio" name="su" value="quick" ${mode === "quick" ? "checked" : ""}> <span><u>Q</u>uick startup - go straight to the desktop</span></label>
            <label style="display:block;margin-bottom:4px"><input type="radio" name="su" value="sel" ${mode === "sel" ? "checked" : ""}> <span><u>S</u>elective startup</span></label>
            <div style="padding-left:22px">
              <label style="display:block;margin-bottom:4px"><input type="checkbox" class="logo" ${su.logo ? "checked" : ""} ${mode === "sel" ? "" : "disabled"}> <span>Show the "Starting Windows 98" <u>l</u>ogo</span></label>
              <label style="display:block"><input type="checkbox" class="snd" ${su.sound ? "checked" : ""} ${mode === "sel" ? "" : "disabled"}> <span>Play the Windows startup s<u>o</u>und</span></label></div></fieldset>
          <fieldset><legend>When the desktop has started</legend>
            <div style="display:flex;align-items:center;gap:8px"><span><u>O</u>pen:</span><select class="field open" style="flex:1">${startFolders().map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join("")}</select></div></fieldset>
          <fieldset><legend>Window</legend>
            <label style="display:block"><input type="checkbox" class="full" ${full ? "checked" : ""} ${window.NATIVE98 ? "" : "disabled"}> <span>Start in <u>f</u>ull screen</span></label>
            <div style="margin:6px 0 0 22px">To switch now, right-click the desktop and click Full Screen, or press F11.</div></fieldset>`;
        $$("input[name=su]", p).forEach((r) => { r.onchange = () => {
          if (r.value === "normal") Object.assign(su, { logo: true, sound: true, sel: false });
          else if (r.value === "quick") Object.assign(su, { logo: false, sound: false, sel: false });
          else su.sel = true;
          draw();
        }; });
        $(".logo", p).onchange = (e) => { su.logo = e.target.checked; su.sel = true; };
        $(".snd", p).onchange = (e) => { su.sound = e.target.checked; su.sel = true; };
        $(".full", p).onchange = (e) => { full = e.target.checked; };
        $(".open", p).value = startFolders().some(([k]) => k === su.open) ? su.open : "";
        $(".open", p).onchange = (e) => { su.open = e.target.value; };
      };
      draw();
    },
    (p) => {
      p.innerHTML = `<fieldset><legend>While a game runs</legend>
          <label style="display:block"><input type="checkbox" class="aside" ${aside ? "checked" : ""}> <span><u>M</u>inimize this desktop</span></label>
          <div style="margin:6px 0 0 22px">It comes back when the game closes. This also goes for eXo's setup and for files opened with Windows (manuals, extras).
            Without it, the desktop stays where it is, and a game may open behind it.</div></fieldset>
        ${KIT_OK ? "" : `<div class="hint" style="margin-top:8px">The one below is for Rust-DOS. To use it, show where it is in Control Panel > Games Setup > Folders.</div>`}
        <fieldset style="margin-top:8px"><legend>When a game ends</legend>
          <label style="display:block"><input type="checkbox" class="close" ${close ? "checked" : ""} ${KIT_OK ? "" : "disabled"}> <span><u>C</u>lose Rust-DOS</span></label>
          <div style="margin:6px 0 0 22px">Without it, Rust-DOS stays open at the DOS prompt. This goes for Rust-DOS games
            (eXo's and the ones added with Games Setup) from the next time each one starts.</div></fieldset>
        <div style="margin-top:10px">Where each eXo collection plays: Control Panel > Games Setup > Collections.</div>`;
      $(".aside", p).onchange = (e) => { aside = e.target.checked; };
      $(".close", p).onchange = (e) => { close = e.target.checked; };
    },
  ]);
  centre(W);
  return W.el;
}

// What System Configuration can open when the desktop has started: [key, name]
function startFolders() {
  return [["", "(Nothing)"], ["root", nodeName(ROOT)], ["mycomp", nodeName(MYCOMP)], ["recent", nodeName(child(ROOT, { type: "recent" }))], ["favorites", "Favorites"], ["played", "Most Played"],
    ...allColls().map((c) => ["coll:" + c, nodeName(child(ROOT, { type: "coll", c }))])];
}
function openStartFolder(key) {
  if (key === "root") openFolder(ROOT);
  else if (key === "mycomp") openFolder(MYCOMP);
  else if (key === "recent") openFolder(child(ROOT, { type: "recent" }));
  else if (key === "favorites" || key === "played") openFolder(child(ROOT, { type: key }));
  else if (key?.startsWith("coll:") && allColls().includes(key.slice(5))) openFolder(child(ROOT, { type: "coll", c: key.slice(5) }));
}

// ------------------------------------------------------------------ Sounds (Control Panel)
function showSounds() {
  if (raiseOne("sounds")) return;
  const cur = Object.fromEntries(SOUND_EVENTS.map(([ev]) => [ev, soundFile(ev)]));
  let sel = SOUND_EVENTS[0][0];
  const SCHEMES = { "Windows Default": Object.fromEntries(SOUND_EVENTS.map(([ev, , f]) => [ev, f])), "No Sounds": Object.fromEntries(SOUND_EVENTS.map(([ev]) => [ev, ""])) };
  const schemeOf = () => Object.keys(SCHEMES).find((n) => SOUND_EVENTS.every(([ev]) => SCHEMES[n][ev] === cur[ev])) || "";
  const apply = () => {
    const def = SCHEMES["Windows Default"];
    store.set("sounds", Object.fromEntries(SOUND_EVENTS.filter(([ev]) => cur[ev] !== def[ev]).map(([ev]) => [ev, cur[ev]])));
  };
  const W = dialog("Sounds Properties", "", [["OK", () => apply(), true], ["Cancel"], ["&Apply", () => { apply(); return false; }]], { w: 380, icon: "sounds" });
  tabbed(W, ["Sounds"], [
    (p) => {
      const draw = () => {
        const sch = schemeOf();
        p.innerHTML = `<div>E<u>v</u>ents:</div>
          <div class="listbox sunken sndlist" style="margin-top:4px;height:150px">
            <div class="grp">${img("sounds", 16)} <span>Windows</span></div>
            ${SOUND_EVENTS.map(([ev, name]) => `<div class="ev ${ev === sel ? "sel" : ""}" data-ev="${ev}"><span class="ic">${cur[ev] ? img("soundev", 16) : ""}</span><span>${esc(name)}</span></div>`).join("")}</div>
          <fieldset style="margin-top:8px"><legend>Sound</legend>
            <div style="display:flex;gap:10px;align-items:flex-end">
              <div style="flex:1"><u>N</u>ame:<select class="field nm" style="width:100%;margin-top:3px"><option value="">(None)</option>${SOUND_FILES.map((f) => `<option value="${f}">${esc(f)}.wav</option>`).join("")}</select></div>
              <div style="text-align:center">Preview:<div style="display:flex;align-items:center;gap:6px;margin-top:3px">${cur[sel] ? img("wavfile", 32) : `<span style="display:inline-block;width:32px;height:32px"></span>`}
                <button class="btn pv" style="min-width:26px;width:26px" ${cur[sel] ? "" : "disabled"} title="Play"><span class="play">4</span></button></div></div></div></fieldset>
          <fieldset><legend>Schemes</legend>
            <select class="field sch" style="width:100%">${sch ? "" : `<option value="">(Current)</option>`}${Object.keys(SCHEMES).map((n) => `<option>${n}</option>`).join("")}</select></fieldset>`;
        $(".nm", p).value = cur[sel];
        $(".sch", p).value = sch;
        $$(".sndlist .ev", p).forEach((d) => { d.onmousedown = () => { sel = d.dataset.ev; draw(); }; d.ondblclick = () => playWav(cur[sel]); });
        $(".nm", p).onchange = (e) => { cur[sel] = e.target.value; draw(); };
        $(".pv", p).onclick = () => playWav(cur[sel]);
        $(".sch", p).onchange = (e) => { if (SCHEMES[e.target.value]) Object.assign(cur, SCHEMES[e.target.value]); draw(); };
        $(".sndlist .sel", p)?.scrollIntoView({ block: "nearest" });
      };
      draw();
    },
  ]);
  centre(W);
}

// ------------------------------------------------------------------ the boot logo
// "Starting Windows 98" from eXo's IO.SYS; its bar moves by turning palette entries 236-255.
async function showBootLogo(ms) {
  let buf;
  try { buf = await (await fetch(`${W98}starting.bmp`)).arrayBuffer(); } catch { return; }
  const dv = new DataView(buf), off = dv.getUint32(10, true), w = dv.getInt32(18, true), h = dv.getInt32(22, true);
  if (w !== 320 || h !== 400) return;
  const pal = [];
  for (let i = 0; i < 256; i++) pal.push([dv.getUint8(54 + i * 4 + 2), dv.getUint8(54 + i * 4 + 1), dv.getUint8(54 + i * 4)]);
  const px = new Uint8Array(buf, off, w * h);
  const scr = el("div", "", "<canvas width=\"320\" height=\"400\"></canvas>");
  scr.id = "bootlogo";
  document.body.appendChild(scr);
  const cv = $("canvas", scr), cx = cv.getContext("2d"), im = cx.createImageData(w, h);
  const paint = (y0) => {
    for (let y = y0; y < h; y++) {
      const src = (h - 1 - y) * w;
      for (let x = 0; x < w; x++) {
        const c = pal[px[src + x]], o = (y * w + x) * 4;
        im.data[o] = c[0]; im.data[o + 1] = c[1]; im.data[o + 2] = c[2]; im.data[o + 3] = 255;
      }
    }
    cx.putImageData(im, 0, 0, 0, y0, w, h - y0);
  };
  paint(0);
  const spin = setInterval(() => { pal.splice(236, 20, ...pal.slice(237, 256), pal[236]); paint(393); }, 50);
  await new Promise((done) => {
    const t = setTimeout(done, ms);
    const skip = () => { clearTimeout(t); done(); };
    scr.addEventListener("mousedown", skip);
    addEventListener("keydown", skip, { once: true });
  });
  clearInterval(spin);
  scr.remove();
}

// ------------------------------------------------------------------ screen savers
// Windows 98 SE's own savers, redrawn: Flying Windows, 3D Pipes, 3D Text, Blank Screen.
const saverSettings = () => ({ name: "(None)", wait: 10, text: "Windows 98", ...store.get("saver", {}) });
function canvasIn(host) {
  const cv = el("canvas");
  cv.width = Math.max(1, host.clientWidth); cv.height = Math.max(1, host.clientHeight);
  cv.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
  host.appendChild(cv);
  return cv;
}
function loop(fn) {
  let id = 0, on = true;
  const step = (t) => { if (!on) return; fn(t); id = requestAnimationFrame(step); };
  id = requestAnimationFrame(step);
  return () => { on = false; cancelAnimationFrame(id); };
}
const SAVERS = {
  "(None)": null,
  "Blank Screen": () => () => {},
  "Flying Windows": (host) => {
    const cv = canvasIn(host), cx = cv.getContext("2d"), W = cv.width, H = cv.height;
    const n = Math.max(10, Math.round(W * H / 34000)), flags = [];
    const spawn = (f, far) => Object.assign(f, { x: (Math.random() * 2 - 1) * 1.2, y: (Math.random() * 2 - 1) * 1.2, z: far ? 4 : 0.6 + Math.random() * 3.4, ph: Math.random() * 6 });
    for (let i = 0; i < n; i++) flags.push(spawn({}, false));
    const COLS = ["#ff0000", "#00ff00", "#0000ff", "#ffff00"];
    let last = 0;
    const stop = loop((t) => {
      const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
      cx.fillStyle = "#000"; cx.fillRect(0, 0, W, H);
      flags.sort((a, b) => b.z - a.z);
      for (const f of flags) {
        f.z -= dt * 1.1;
        if (f.z < 0.15) spawn(f, true);
        const s = Math.min(W, H) * 0.035 / f.z, X = W / 2 + f.x / f.z * W / 2, Y = H / 2 + f.y / f.z * H / 2;
        if (X < -s * 2 || X > W + s * 2 || Y < -s * 2 || Y > H + s * 2) { spawn(f, true); continue; }
        const wave = (u) => Math.sin(t / 260 + f.ph + u * 2.4) * s * 0.12;
        for (let q = 0; q < 4; q++) {
          const qx = q % 2, qy = q >> 1, x0 = X - s + qx * s * 1.04, y0 = Y - s * 0.9 + qy * s * 0.94;
          cx.fillStyle = COLS[q];
          cx.beginPath();
          cx.moveTo(x0, y0 + wave(qx)); cx.lineTo(x0 + s * 0.96, y0 + wave(qx + 0.96));
          cx.lineTo(x0 + s * 0.96, y0 + s * 0.88 + wave(qx + 0.96)); cx.lineTo(x0, y0 + s * 0.88 + wave(qx));
          cx.fill();
        }
      }
    });
    return () => { stop(); cv.remove(); };
  },
  "3D Pipes": (host) => {
    const cv = canvasIn(host), cx = cv.getContext("2d"), W = cv.width, H = cv.height;
    const NX = 16, NY = 12, NZ = 12, grid = new Set(), key = (p) => p.join(",");
    const COLS = [[220, 30, 30], [30, 200, 30], [40, 60, 230], [230, 210, 30], [30, 200, 210], [210, 40, 210], [220, 220, 220], [230, 120, 30]];
    const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const f = W * 0.8;                  // the grid about fills the screen
    const proj = (p) => { const z = p[2] + 16; return [W / 2 + (p[0] - NX / 2 + 0.5) * f / z, H / 2 + (p[1] - NY / 2 + 0.5) * f / z, f / z]; };
    const rgb = (c, k) => `rgb(${c.map((v) => Math.max(0, Math.min(255, Math.round(v * k)))).join(",")})`;
    let pipe = null, pipes = 0, timer = 0;
    const clear = () => { cx.fillStyle = "#000"; cx.fillRect(0, 0, W, H); grid.clear(); pipes = 0; };
    const ball = (p, c) => {
      const [x, y, s] = proj(p), r = s * 0.22;
      const g = cx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
      g.addColorStop(0, rgb(c, 1.6)); g.addColorStop(0.5, rgb(c, 1)); g.addColorStop(1, rgb(c, 0.35));
      cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, r, 0, Math.PI * 2); cx.fill();
    };
    const tube = (a, b, c) => {
      const [x0, y0, s0] = proj(a), [x1, y1, s1] = proj(b), w = (s0 + s1) / 2 * 0.3;
      const len = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
      const g = cx.createLinearGradient(x0 + nx * w / 2, y0 + ny * w / 2, x0 - nx * w / 2, y0 - ny * w / 2);
      g.addColorStop(0, rgb(c, 0.35)); g.addColorStop(0.3, rgb(c, 1.5)); g.addColorStop(0.55, rgb(c, 1)); g.addColorStop(1, rgb(c, 0.3));
      cx.strokeStyle = g; cx.lineWidth = w; cx.lineCap = "butt";
      cx.beginPath(); cx.moveTo(x0, y0); cx.lineTo(x1, y1); cx.stroke();
    };
    const newPipe = () => {
      for (let k = 0; k < 50; k++) {
        const p = [NX, NY, NZ].map((n) => Math.floor(Math.random() * n));
        if (!grid.has(key(p))) { grid.add(key(p)); ball(p, COLS[pipes % COLS.length]);
          return { p, d: DIRS[Math.floor(Math.random() * 6)], c: COLS[pipes++ % COLS.length], left: 50 + Math.floor(Math.random() * 90) }; }
      }
      return null;
    };
    clear();
    const stop = loop((t) => {
      if (t - timer < 45) return;
      timer = t;
      if (!pipe) { if (pipes >= 8) clear(); pipe = newPipe(); if (!pipe) { clear(); return; } }
      if (--pipe.left <= 0) { ball(pipe.p, pipe.c); pipe = null; return; }
      const ok = (d) => { const q = pipe.p.map((v, i) => v + d[i]); return q.every((v, i) => v >= 0 && v < [NX, NY, NZ][i]) && !grid.has(key(q)); };
      let d = pipe.d;
      if (Math.random() < 0.25 || !ok(d)) {
        const turns = DIRS.filter((x) => x.some((v, i) => v !== 0 && pipe.d[i] === 0) && ok(x));
        if (turns.length) { d = turns[Math.floor(Math.random() * turns.length)]; }
        else if (!ok(d)) { pipe = null; return; }
      }
      const turned = d !== pipe.d;
      const q = pipe.p.map((v, i) => v + d[i]);
      tube(pipe.p, q, pipe.c);
      if (turned) ball(pipe.p, pipe.c);
      grid.add(key(q));
      pipe.p = q; pipe.d = d;
    });
    return () => { stop(); cv.remove(); };
  },
  "3D Text": (host, opts) => {
    const wrap = el("div", "saver3d");
    const size = Math.max(10, host.clientWidth / 9);
    const layers = [];
    for (let i = 14; i >= 0; i--) layers.push(`<span style="transform:translateZ(${-i * size / 40}px);color:rgb(${70 + (14 - i) * 6},${70 + (14 - i) * 6},${90 + (14 - i) * 7})">${esc(opts.text)}</span>`);
    wrap.innerHTML = `<div class="t3" style="font-size:${size}px">${layers.join("")}<span class="front" style="font-size:${size}px">${esc(opts.text)}</span></div>`;
    host.appendChild(wrap);
    const t3 = $(".t3", wrap);
    const stop = loop((t) => { t3.style.transform = `rotateY(${Math.sin(t / 2600) * 70}deg) rotateX(${Math.sin(t / 3700) * 25}deg) rotateZ(${Math.sin(t / 5100) * 12}deg)`; });
    return () => { stop(); wrap.remove(); };
  },
};
let saverStop = null, lastInput = Date.now();
function startSaver(name) {
  if (saverStop || !SAVERS[name]) return;
  closeMenus();
  const host = el("div");
  host.id = "saver";
  document.body.appendChild(host);
  const stop = SAVERS[name](host, saverSettings());
  let x0 = null, y0 = null;
  const end = () => {
    stop(); host.remove(); saverStop = null; lastInput = Date.now();
    removeEventListener("keydown", end, true); removeEventListener("mousedown", end, true); removeEventListener("mousemove", mv, true);
  };
  const mv = (e) => { if (x0 === null) { x0 = e.clientX; y0 = e.clientY; } else if (Math.hypot(e.clientX - x0, e.clientY - y0) > 6) end(); };
  setTimeout(() => { addEventListener("keydown", end, true); addEventListener("mousedown", end, true); addEventListener("mousemove", mv, true); }, 400);
  saverStop = end;
}
for (const ev of ["mousemove", "mousedown", "keydown", "wheel"]) addEventListener(ev, () => { if (!saverStop) lastInput = Date.now(); }, true);
setInterval(() => {
  const s = saverSettings();
  const playing = $$("video,audio").some((m) => !m.paused);
  if (s.name !== "(None)" && !saverStop && !playing && document.visibilityState === "visible" && document.hasFocus() &&
      Date.now() - lastInput > s.wait * 60000) startSaver(s.name);
}, 5000);

// ------------------------------------------------------------------ tray balloons
function balloon({ title, text, icon = "info", onClick }) {
  $("#balloon")?.remove();
  const b = el("div", "", `<div class="bt">${img(icon, 16)}<b>${esc(title)}</b><button class="bx" title="Close">r</button></div><div class="bb">${esc(text)}</div>`);
  b.id = "balloon";
  document.body.appendChild(b);
  const tray = $("#trayvol").getBoundingClientRect();   // balloons point at the tray
  b.style.right = Math.max(4, innerWidth - tray.right - 14) + "px";
  const close = () => { b.remove(); clearTimeout(t); };
  const t = setTimeout(close, 15000);
  b.onmousedown = (e) => e.stopPropagation();
  b.onclick = (e) => { close(); if (!e.target.closest(".bx")) onClick?.(); };
}
const verNum = (v) => v.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
const newer = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
let NOTICES = { log: [] };
async function checkNotices() {
  try { NOTICES = await api("/api/notices"); } catch { return; }
  const n = NOTICES;
  // The play log: a game that went to eXo's DOSBox instead of Rust-DOS
  const rows = n.log.map((l) => l.split(/ {2,}/)).filter((r) => r.length >= 3);
  const newest = rows.length ? rows[rows.length - 1][0] : "";
  const seen = store.get("seenLog", null);
  if (seen === null) store.set("seenLog", newest);
  else {
    const bad = rows.filter((r) => r[0] > seen && /eXo's way|error/.test(r[2]));
    store.set("seenLog", newest || seen);
    if (bad.length) {
      const r = bad[bad.length - 1], why = r[2].replace(/: eXo's way$/, "");
      balloon({ title: r[1], text: `Started eXo's way, not in Rust-DOS: ${why}. Click to see the play log.`, icon: "warn", onClick: showPlayLog });
      return;
    }
  }
  if (n.latest && n.installed && newer(n.latest, n.installed) && store.get("seenVer", "") !== n.latest) {
    store.set("seenVer", n.latest);
    balloon({ title: "Rust-DOS update", text: `Rust-DOS ${n.latest} is out. You have ${n.installed}. Click for Windows Update.`, icon: "update", onClick: showUpdate });
  }
}
const showPlayLog = () => openTextWindow("play-log.txt", NOTICES.log.length ? NOTICES.log.join("\n") : "(No games started yet.)");

// ------------------------------------------------------------------ start up
(async function boot() {
  tick(); setInterval(tick, 5000);
  setInterval(() => fetch("/api/ping").catch(() => {}), 30000);
  buildTaskbar();
  applyDesk();
  applyCrt();
  const quiet = /resumed=1/.test(location.search) || /demo=/.test(location.hash);
  // the games list loads while the logo shows, not before it
  const loading = loadGames().then(() => null, (e) => e);
  const su = startupSettings();     // System Configuration Utility: the logo and the sound can be left out
  const logo = !quiet && su.logo;
  if (logo) { await showBootLogo(3800); await new Promise((r) => setTimeout(r, 500)); }
  const failed = await loading;
  if (failed) {
    document.body.classList.add("booted");
    msgBox("Windows", "Could not load the games: " + esc(failed.message), "error");
    return;
  }
  setTimeout(() => {
    document.body.classList.add("booted", "hourglass");
    renderDesktop();
    if (!quiet && su.sound) sound("startwin");
    setTimeout(() => document.body.classList.remove("hourglass"), 1500);
    let last = Date.now();
    // after eXo's setup (install, uninstall) the app calls this
    window.onPlayFailed = (text) => { STARTED.clear(); msgBox("Rust-DOS", esc(text), "warn"); };
    window.onGamesChanged = () => { last = Date.now(); EXTRAS.clear(); loadGames().then(() => { refreshAll(); [...WINS].find((w) => w.addRemove)?.refresh?.(); checkInstalls(); }); };
    // back from a game: the games and play times again (always while a setup is waited for: checkInstalls)
    addEventListener("focus", () => {
      if (Date.now() - last > 5000 || Object.keys(installs()).length) {
        last = Date.now(); EXTRAS.clear(); loadGames().then(() => { refreshAll(); checkInstalls(); }); setTimeout(checkNotices, 1500);
      }
    });
    if (!DEMO) setTimeout(checkInstalls, 2500);   // closed and opened again during a setup
    demo();
    if (!quiet) openStartFolder(su.open);
    if (FIRST_RUN && !DEMO) setTimeout(() => firstRunWizard(), 800);
    else if (PROBLEMS.length && !DEMO) setTimeout(() => balloon({ title: "Games Setup", icon: "warn", text: PROBLEMS.join(" ") + " Click here to set it up.",
      onClick: () => showGamesSetup(PROBLEMS.some((x) => x.startsWith("Rust-DOS")) ? 2 : 0) }), 2500);
    if (!FIRST_RUN && !quiet && store.get("welcome", true)) setTimeout(showWelcome, 900);
    if (APPLYING && !DEMO) setTimeout(() => showApplyProgress(), 1200);
    setTimeout(checkNotices, PROBLEMS.length ? 20000 : 4000);
  }, logo ? 300 : 0);
})();

// Screenshot checks: #demo=folder|mycomputer|start|find|props|display|shutdown|thumbs
function demo() {
  const m = location.hash.match(/demo=(\w+)/);
  if (!m) return;
  const d = m[1];
  if (d === "folder") openFolder(child(ROOT, { type: "coll", c: "dos" }));
  if (d === "mycomputer") { const W = openFolder(MYCOMP); setTimeout(() => $(".item", W.body)?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })), 50); }
  if (d === "thumbs") { store.set("view", "thumbs"); openFolder(child(ROOT, { type: "coll", c: "w9x" })).toggleMax(); store.set("view", "large"); }
  if (d === "find") openFind();
  if (d === "props") showProps(GAMES.find((g) => g.c === "w9x") || GAMES[0]);
  // Defragmenter: a game under way (the same board each time), and one lost
  if (d === "defrag" || d === "defraglost") {
    const W = openDefragmenter(), g = $(".bs-grid", W.body), at = (i) => g.children[i];
    at(40).click();
    const bad = [...g.children].map((e, i) => i).filter((i) => W.badAt(i));
    if (d === "defrag") bad.slice(0, 3).forEach((i) => at(i).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })));
    else at(bad[0]).click();
  }
  if (d === "columns") { store.set("view", "details"); openFolder(child(ROOT, { type: "coll", c: "dos" })); store.set("view", "large");
    setTimeout(() => { const th = $$("table.details th")[1]; if (th) { const r = th.getBoundingClientRect(); th.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: r.left + 10, clientY: r.bottom })); } }, 300); }
  if (d === "toprated") { store.set("view", "details"); openFolder(child(ROOT, { type: "top" })).toggleMax(); store.set("view", "large"); }
  if (d === "jukebox") { const gs = ALL.filter((g) => g.mu).slice(0, 40); if (gs.length) openMediaPlayer(gs.map(musicItem), 0, { music: true, shuffle: true }); }
  if (d === "miniplayer") { const gs = ALL.filter((g) => g.mu).slice(0, 40); if (gs.length) { openMediaPlayer(gs.map(musicItem), 0, { music: true, shuffle: true }); setTimeout(() => MUSIC_WIN?.minimize(), 300); } }
  if (d === "shots") { showProps(GAMES.find((g) => g.c === "w9x") || GAMES[0]); setTimeout(() => $$(".tab").find((t) => t.textContent === "Screenshots")?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })), 0); }
  if (d === "display") showDisplay();
  if (d === "msconfig") showMsconfig();
  if (d === "msconfiggames") $$(".tab", showMsconfig())[1]?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  if (d === "sounds") showSounds();
  if (d === "shutdown") showShutdown();
  if (d === "gamefolder") openFolder(gameNode(GAMES.find((g) => g.x && g.m) || GAMES[0]));
  if (d === "extras") { const g = GAMES.find((g) => g.x && g.c === "dos") || GAMES[0]; openFolder(extrasNode(g)); }
  if (d === "rustprops") { showProps(GAMES.find((g) => g.c === "w9x") || GAMES[0]); setTimeout(() => $$(".tab").find((t) => t.textContent === "Plays in")?.dispatchEvent(new MouseEvent("mousedown")), 100); }
  if (d === "saver") { showDisplay(); setTimeout(() => { $$(".tab")[1]?.dispatchEvent(new MouseEvent("mousedown")); const s = $(".nm"); s.value = "3D Pipes"; s.onchange({ target: s }); }, 100); }
  // headless screenshots throttle animation frames: run the saver on timers there
  if (/rafshim/.test(location.hash)) window.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 16);
  if (d === "pipes" || d === "flying" || d === "text3d") startSaver({ pipes: "3D Pipes", flying: "Flying Windows", text3d: "3D Text" }[d]);
  if (d === "notepad") { const g = GAMES.find((g) => g.m && g.me === ".txt"); if (g) openManual(g); }
  if (d === "imaging" || d === "media") {
    const g = GAMES.find((g) => g.t === "The Lost Vikings") || GAMES.find((g) => g.x);
    const n = extrasNode(g);
    loadExtras(n).then(() => {
      const items = extrasItems(n), want = d === "imaging" ? "image" : "video";
      const it = items.find((i) => i.kind === "file" && fileKind(i) === want);
      if (it) openFile(it, items);
    });
  }
  if (d === "labels") {
    store.set("desk", { color: "#008080", wall: "Houndstooth", mode: "tile" }); applyDesk();
    const g = GAMES.find((x) => x.t.length > 30);
    if (g) addShortcut(g.id);
    renderDesktop();
  }
  if (d === "balloon") balloon({ title: "Big Red Racing (1995)", text: "Started eXo's way, not in Rust-DOS: Shift held. Click to see the play log.", icon: "warn" });
  if (d === "tip") { const t = $("#trayvol"), r = t.getBoundingClientRect(); t.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, clientX: r.left + 8, clientY: r.top + 8 })); }
  if (d === "details") { store.set("view", "details"); openFolder(child(ROOT, { type: "coll", c: "w9x" })).toggleMax(); store.set("view", "large"); }
  if (d === "pcgames") openFolder(child(ROOT, { type: "coll", c: "pc" }));
  if (d === "marquee") {
    const dk = $("#desktop"), r = dk.getBoundingClientRect();
    dk.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, clientX: r.left + 140, clientY: r.top + 260 }));
    dispatchEvent(new MouseEvent("mousemove", { clientX: r.left + 20, clientY: r.top + 100 }));
  }
  if (d === "treedetails") {   // a wide Details list beside the Folders tree stays in the window
    store.set("view", "details");
    const W = openFolder(MYCOMP, { explore: true });
    store.set("view", "large");
    setTimeout(() => $$(".ftree .tn", W.body).find((r) => r.textContent.includes("MS-DOS"))?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })), 300);
  }
  if (d === "explorer") openFolder(MYCOMP, { explore: true });
  if (d === "foldertree") openFolder(gameNode(GAMES.find((g) => g.x && g.c === "dos") || GAMES[0]), { explore: true });
  if (d === "foldersel") {
    const W = openFolder(child(ROOT, { type: "coll", c: "dos" }));
    setTimeout(() => {
      const c = $(".content", W.body), r = c.getBoundingClientRect();
      c.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, clientX: r.right - 6, clientY: r.top + 6 }));
      dispatchEvent(new MouseEvent("mousemove", { clientX: r.left + 160, clientY: r.top + 150 }));
    }, 300);
  }
  if (d === "clouds" || d === "clouds98") { store.set("desk", { color: "#008080", wall: d === "clouds" ? "Clouds" : "Windows 98 Clouds", mode: "stretch" }); applyDesk(); }
  if (d === "firstrun") firstRunWizard();
  if (d === "welcome") showWelcome();
  if (d === "applyprogress") showApplyProgress({ busy: true, coll: "eXoDOS", done: 3120, total: 7667, queue: ["eXoWin3x"], summaries: [], error: "" });
  if (d === "addremove") showAddRemove();
  if (d === "update") showUpdate();
  if (d === "saves") { const g = GAMES.find((x) => x.c === "dos" && x.i); if (g) { showProps(g); setTimeout(() => $$(".tab").find((x) => x.textContent === "Saves")?.dispatchEvent(new MouseEvent("mousedown")), 100); } }
  if (d === "bygenre") openFolder(child(ROOT, { type: "by", by: "g" }));
  if (d === "bygroup") { store.set("view", "details"); openFolder(child(child(ROOT, { type: "by", by: "y" }), { type: "group", by: "y", v: "1996" })).toggleMax(); store.set("view", "large"); }
  if (d === "viewsmenu") {
    const W = openFolder(child(ROOT, { type: "coll", c: "dos" }));
    setTimeout(() => $$(".tbbtn", W.body).find((b) => b.textContent.startsWith("Views"))?.click(), 100);
  }
  if (d === "filter" || d === "allgames") {
    showAll = true; applyFilter(); store.set("view", "details");
    const W = openFolder(d === "filter" ? child(ROOT, { type: "coll", c: "dos" }) : child(ROOT, { type: "all" }));
    if (d === "allgames") W.toggleMax();
    store.set("view", "large");
    const q = $(".fq", W.body); q.focus(); q.value = "doom"; q.dispatchEvent(new Event("input"));
  }
  if (d === "bigfolder" || d === "bigthumbs" || d === "bigdetails" || d === "biglist") {
    store.set("view", { bigfolder: "large", bigthumbs: "thumbs", bigdetails: "details", biglist: "list" }[d]);
    showAll = true; applyFilter();
    const W = openFolder(child(ROOT, { type: "coll", c: "dos" }));
    W.toggleMax(); store.set("view", "large");
    // down a long way, then select one there
    setTimeout(() => { const c = $(".content", W.body); if (d === "biglist") c.scrollLeft = 20000; else c.scrollTop = 30000; setTimeout(() => $$(".item, tbody tr:not(.vsp)", c)[30]?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })), 100); }, 300);
  }
  if (d === "help") showHelp("start");
  if (d === "helpindex") { const W = showHelp("uninstall"); setTimeout(() => { $$(".tab", W.body)[1].dispatchEvent(new MouseEvent("mousedown")); const q = $(".hhq", W.body); q.value = "sav"; q.oninput(); }, 100); }
  if (d === "helpsearch") { const W = showHelp("way"); setTimeout(() => { $$(".tab", W.body)[2].dispatchEvent(new MouseEvent("mousedown")); const q = $(".hhs", W.body); q.value = "dosbox"; $(".hhlist", W.body).click(); }, 100); }
  if (d === "uninstall") { const g = GAMES.find((x) => x.c === "dos" && x.i); if (g) uninstallGame(g); }
  if (d === "uninstallmany") uninstallGames(GAMES.filter((x) => isExo(x) && x.i).slice(0, 5));
  if (d === "gamemenu") {    // a game's right-click menu (Play in Rust-DOS / Play eXo's Way)
    const W = openFolder(child(ROOT, { type: "coll", c: "w9x" }));
    setTimeout(() => {
      const it = $(".item", W.body), r = it.getBoundingClientRect();
      it.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: r.left + 20, clientY: r.top + 20 }));
    }, 300);
  }
  if (d === "welcomehover") { const W = showWelcome(); setTimeout(() => $$(".wlitem", W.body)[2]?.dispatchEvent(new MouseEvent("mouseenter")), 100); }
  if (d === "startover") showGamesSetup(2).then((W) => $(".reset", W.el)?.click());
  if (d === "crt") { store.set("crt", { look: "crt", glow: 20 }); applyCrt(); openFolder(MYCOMP); }
  if (d === "displaysettings") { const W = showDisplay(); setTimeout(() => $$(".tab", W)[5]?.dispatchEvent(new MouseEvent("mousedown")), 100); }
  if (d === "effects") { const W = showDisplay(); setTimeout(() => $$(".tab", W)[3]?.dispatchEvent(new MouseEvent("mousedown")), 100); }
  if (d === "favorites" || d === "played") {
    const some = GAMES.filter((g) => g.i).slice(0, 4);
    store.set("favorites", some.slice(0, 3).map((g) => g.id));
    PLAYS = Object.fromEntries(some.map((g, i) => [g.id, { n: 7 - i * 2, secs: [21000, 4300, 650, 40][i], last: `1998-06-2${4 - i} 2${i}:15` }]));
    if (d === "played") { store.set("view", "details"); openFolder(child(ROOT, { type: "played" })); store.set("view", "large"); }
    else {
      openFolder(child(ROOT, { type: "favorites" }));
      setTimeout(() => { toggleStart(); setTimeout(() => $$(".menu.start .row")[2].onclick(), 150); }, 100);
    }
  }
  if (d === "addpc") { const W = addGameWizard({ dir: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application", kind: "pc" }); setTimeout(() => $(".next", W.body).click(), 100); }
  if (d === "addkind") addGameWizard({});
  if (d === "adddrive") { const W = addGameWizard({ drive: "F:\\", kind: "rd" }); }
  if (d === "addcd") { const W = addGameWizard({ disc: "D:\\Games\\CMR2.iso", kind: "rd" }); setTimeout(() => $(".next", W.body).click(), 100); }
  if (d === "browsecd") browseFolder("Pick the game's CD image.", "D:\\Games\\CMR2.iso", [".cue", ".iso", ".chd"]);
  if (d === "browser") openBrowser();
  if (d === "iefavs") { const W = openBrowser(); setTimeout(() => $$(".tbbtn.ie", W.body)[6].click(), 400); }
  if (d === "setup") showGamesSetup();
  if (d === "setupgames") showGamesSetup(1);
  if (d === "setupfolders") showGamesSetup(2);
  if (d === "browse") browseFolder("Pick the game's folder.", "E:\\rust-dos\\library\\Viper Racing");
  if (d === "addgame") { const W = addGameWizard({ dir: "E:\\rust-dos\\library\\Viper Racing", kind: "rd" }); setTimeout(() => $(".next", W.body).click(), 100); }
  if (d === "startgame") {
    toggleStart();
    setTimeout(() => { $$(".menu.start .row")[1].onclick(); setTimeout(() => { $$(".menu")[1].querySelector(".row").onclick();
      setTimeout(() => $$(".menu")[2].querySelector(".row").onclick(), 150); }, 150); }, 200);
  }
  if (d === "startsettings") {
    toggleStart();
    setTimeout(() => [...$$(".menu.start .row")].find((r) => r.textContent.startsWith("Settings"))?.onclick(), 200);
  }
  if (d === "start") {
    toggleStart();
    setTimeout(() => { $$(".menu.start .row")[1].onclick(); setTimeout(() => $$(".menu")[1].querySelector(".row").onclick(), 150); }, 200);
  }
}

// Win98-style tooltips: replace the browser's native title tooltip everywhere.
(function () {
  let tip = null, timer = 0, cur = null, lastX = 0, lastY = 0, shownAt = 0;
  const hide = () => { clearTimeout(timer); timer = 0; if (tip) tip.style.display = "none"; cur = null; };
  function show() {
    if (!cur || !cur.isConnected) return hide();
    const text = cur.dataset.tip;
    if (!text) return;
    if (!tip) { tip = document.createElement("div"); tip.id = "tip98"; document.body.appendChild(tip); }
    tip.textContent = text;
    tip.style.display = "block"; tip.style.left = "0px"; tip.style.top = "0px";
    const w = tip.offsetWidth, h = tip.offsetHeight, vw = innerWidth, vh = innerHeight;
    let x = lastX, y = lastY + 20;
    if (y + h > vh - 2) y = lastY - h - 4;
    if (x + w > vw - 2) x = vw - w - 2;
    tip.style.left = Math.max(2, x) + "px"; tip.style.top = Math.max(2, y) + "px";
    shownAt = Date.now();
    timer = setTimeout(hide, 5000);
  }
  // text cut at its edge (Details cells, taskbar buttons, Add/Remove): its whole text as the tip, found when
  // pointed at, as only then is it known whether it's cut (folder items cut with "..." have their tip already)
  const CUT = "table.details td, .task .t, .arlist .arn";
  document.addEventListener("mouseover", (e) => {
    const c = e.target.closest?.(CUT);
    if (c) { if (c.scrollWidth > c.clientWidth + 1) c.dataset.tip = c.textContent.trim(); else delete c.dataset.tip; }
    let t = e.target.closest ? e.target.closest("[title],[data-tip]") : null;
    if (t && t.hasAttribute("title")) { const v = t.getAttribute("title"); t.removeAttribute("title"); if (v) t.dataset.tip = v; }
    if (t === cur) return;
    const wasShown = tip && tip.style.display === "block";
    hide();
    if (!t || !t.dataset.tip) return;
    cur = t; lastX = e.clientX; lastY = e.clientY;
    timer = setTimeout(show, wasShown ? 50 : 500);
  }, true);
  document.addEventListener("mousemove", (e) => { if (cur && !(tip && tip.style.display === "block")) { lastX = e.clientX; lastY = e.clientY; } }, true);
  for (const ev of ["mousedown", "wheel", "keydown", "blur"]) addEventListener(ev, hide, true);
  // Keep later title changes (e.g. the clock's date) flowing into data-tip.
  new MutationObserver((ms) => { for (const m of ms) { const t = m.target; const v = t.getAttribute("title"); if (v !== null) { t.removeAttribute("title"); t.dataset.tip = v; if (t === cur && tip && tip.style.display === "block") tip.textContent = v; } } })
    .observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["title"] });
})();

// ------------------------------------------------------------------ Games Setup (Control Panel)
// Where the eXo collections, Rust-DOS and your own games are. Add Game makes a Rust-DOS profile
// from a game's folder (its CD images, or the game installed) with Rust-DOS's own make-config.

async function afterSetupChange() { try { EXTRAS.clear(); await loadGames(); refreshAll(); } catch {} }
const busy = (on) => document.body.classList.toggle("hourglass", on);
const fmtN = (n) => n.toLocaleString("en-US");
function ask(title, text, kind = "question") {
  return new Promise((res) => {
    const W = msgBox(title, text, kind, [["&Yes", () => res(true), true], ["&No", () => res(false)]]);
    const prev = W.onClose; W.onClose = () => { prev?.(); res(false); };
  });
}
async function setupCall(path, body) {
  busy(true);
  try { return await api(path, body); }
  catch (e) { msgBox("Games Setup", esc(e.message).replace(/\n/g, "<br>"), "warn"); return null; }
  finally { busy(false); }
}
// A list of rows to pick from, two lines each, as Add/Remove Programs has
function pickList(p, rows, onPick) {
  const box = el("div", "listbox sunken setlist");
  let sel = -1;
  rows.forEach((r, i) => {
    const d = el("div", "", `${img(r.icon, 16)}<div><div>${esc(r.name)}</div>${r.sub ? `<div class="sub">${esc(r.sub)}</div>` : ""}</div>`);
    d.onmousedown = () => { $$(":scope > div", box).forEach((x) => x.classList.remove("sel")); d.classList.add("sel"); sel = i; onPick(i); };
    box.appendChild(d);
  });
  p.appendChild(box);
  return { get sel() { return sel; } };
}
const btnHtml = (label, cls) => `<button class="btn ${cls}"><span>${label.replace(/&(.)/, "<u>$1</u>")}</span></button>`;

async function showGamesSetup(tab = 0) {
  if (raiseOne("gamesetup")) return;
  let info = await setupCall("/api/setupinfo");
  if (!info) return;
  if (raiseOne("gamesetup")) return;
  const W = dialog("Games Setup", "", [["OK", null, true]], { w: 430, icon: "gamesetup" });
  let cur = null;
  const redraw = (newInfo) => { if (newInfo) info = newInfo; if (cur) { cur.p.innerHTML = ""; cur.fn(cur.p); } afterSetupChange(); };
  const page = (fn) => (p) => { cur = { p, fn }; fn(p); };
  const collections = (p) => {
    p.insertAdjacentHTML("beforeend", `<div>The eXo collections on this computer.${info.kitOk ? " Games Setup tells the eXo + Rust-DOS kit where they are too." : ""}</div>`);
    const list = pickList(p, info.collections.filter((c) => c.root).map((c) => ({ icon: COLL_ICON[c.key], name: c.name,
      sub: `${c.root} (${!c.found ? "not found" : c.hidden ? "hidden" : `${fmtN(c.games)} games, ${fmtN(c.installed)} installed`})` +
        (info.kitOk ? (c.exoWay ? " - plays eXo's way" : " - plays in Rust-DOS") : "") })),
      (i) => {
        const c = info.collections.filter((c) => c.root)[i];
        $(".hide span", p).innerHTML = c.hidden ? "<u>S</u>how" : "<u>H</u>ide"; $(".hide", p).disabled = false;
        $(".way span", p).innerHTML = c.exoWay ? "Play in <u>R</u>ust-DOS" : "Play <u>e</u>Xo's Way"; $(".way", p).disabled = false;
      });
    p.insertAdjacentHTML("beforeend", `<div class="setbtns">${btnHtml("&Add...", "add")}${btnHtml("&Hide", "hide")}${info.kitOk ? btnHtml("Play &eXo's Way", "way") : ""}</div>` +
      (info.kitOk ? `<div class="sub">In Rust-DOS, a collection's games play there when its games list in the eXo + Rust-DOS kit has them; eXo's way, all of them start as eXo starts them. Right-click a game to play it the other way once.</div>` : ""));
    $(".hide", p).disabled = true;
    if (info.kitOk) {
      $(".way", p).disabled = true;
      $(".way", p).onclick = async () => {
        const c = info.collections.filter((c) => c.root)[list.sel];
        const r = await setupCall("/api/collection", { key: c.key, exoWay: !c.exoWay });
        if (r) { redraw(r); afterSetupChange(); }
      };
    }
    $(".hide", p).onclick = async () => {
      const c = info.collections.filter((c) => c.root)[list.sel];
      const r = await setupCall("/api/collection", { key: c.key, hide: !c.hidden });
      if (r) redraw(r);
    };
    $(".add", p).onclick = async () => {
      const path = await browseFolder("Pick the folder an eXo collection is in, such as eXoDOS or eXoWin9x.", info.collections.find((c) => c.root)?.root || "");
      if (!path) return;
      const r = await setupCall("/api/detect", { path });
      if (!r) return;
      if (!r.found.length) return msgBox("Games Setup", `There's no eXo collection (eXoDOS, eXoWin9x or eXoWin3x) in ${esc(path)}.`, "warn");
      const used = new Set();
      for (const f of r.found) {
        if (used.has(f.key)) continue;
        const now = info.collections.find((c) => c.key === f.key);
        if (now.root && now.root.toLowerCase() === f.root.toLowerCase() && !now.hidden) continue;    // that one already
        const swap = now.root && now.root.toLowerCase() !== f.root.toLowerCase() ? `<br><br>It takes the place of the one in ${esc(now.root)}.` : "";
        if (!(await ask("Games Setup", `${esc(f.name)} with ${fmtN(f.games)} games is in ${esc(f.root)}. Use it?${swap}`))) continue;
        const res = await setupCall("/api/collection", { key: f.key, root: f.root });
        if (res) { redraw(res); used.add(f.key); }
      }
      if (used.size) showApplyProgress();
    };
  };
  const own = (p) => {
    p.insertAdjacentHTML("beforeend", `<div class="msg" style="padding:0 0 10px">${img("gamesetup", 32)}<div class="t" style="padding-top:0">To add a game from its CD image, or a game installed already, click Add Game.</div></div>
      <div class="setbtns" style="margin-top:0">${btnHtml("Add &Game...", "add")}</div><div class="etched"></div>
      <div>The games you added. Pick one to set its program, rename it or remove it.</div>`);
    const games = info.own;
    const list = pickList(p, games.map((o) => ({ icon: o.pc ? "exe:" + o.id : "cd", name: o.name,
      sub: o.pc ? "Runs on this PC's Windows: " + o.app : o.needsProgram ? "Needs its program: play it once to install it, then click Set Program." : "In Rust-DOS" })),
      (i) => { $(".prog", p).disabled = !games[i].needsProgram; $(".rem", p).disabled = $(".ren", p).disabled = false; });
    p.insertAdjacentHTML("beforeend", `<div class="setbtns">${btnHtml("Set &Program...", "prog")}${btnHtml("Rena&me...", "ren")}${btnHtml("&Remove", "rem")}</div>`);
    $(".prog", p).disabled = $(".rem", p).disabled = $(".ren", p).disabled = true;
    $(".add", p).onclick = () => addGameWizard({}, (r) => redraw(r));
    $(".ren", p).onclick = async () => { const o = games[list.sel]; const r = await renameOwnGame(o.id, o.name); if (r) redraw(r); };
    $(".prog", p).onclick = () => setProgramDialog(games[list.sel], (r) => redraw(r));
    $(".rem", p).onclick = async () => {
      const o = games[list.sel];
      if (!(await ask("Games Setup", o.pc ? `Remove ${esc(o.name)} from PC Games?<br><br>Only the desktop forgets it. The game itself stays where it is.`
        : `Remove ${esc(o.name)}?<br><br>Its launcher, its Rust-DOS profile and its saves (what the game changed in Rust-DOS) go to the Recycle Bin. The game's own files stay where they are.`))) return;
      const r = await setupCall("/api/removegame", { file: o.file, id: o.id || "" });
      if (r) redraw(r);
    };
  };
  const folders = (p) => {
    const row = (kind, legend, text, ok) => `<fieldset class="sunkenset"><legend>${legend}</legend><div>${text}</div>
      <div class="setpath"><input class="field" readonly value="${esc(info[kind])}">${btnHtml("B&rowse...", "br-" + kind)}</div>${ok === undefined ? "" : `<div class="sub">${ok}</div>`}</fieldset>`;
    p.insertAdjacentHTML("beforeend",
      row("rustdos", "Rust-DOS (if you use it)", "The folder with rust-dos.exe in it.",
        !info.rustdos ? "Not set: eXo's games start eXo's way." : info.rustdosOk ? "rust-dos.exe is there." + (info.kitOk ? " The eXo + Rust-DOS kit is in this desktop's kit folder." : " The eXo + Rust-DOS kit is missing (kit folder).") : "There's no rust-dos.exe there.") +
      row("launchers", "Your games", "Where the launchers of the games you add go.") +
      row("library", "Library", "Where games install to from their CD images.") +
      `<div class="setbtns">${btnHtml("&Start Over...", "reset")}</div>`);
    $(".reset", p).onclick = () => startOver(W);
    if (info.rustdos) {     // no Rust-DOS from now on: eXo's way
      const b = el("span", "", btnHtml("&None", "none-rustdos"));
      $(".br-rustdos", p).after(b.firstChild);
      $(".none-rustdos", p).onclick = async () => { const r = await setupCall("/api/folder", { kind: "rustdos", path: "" }); if (r) redraw(r); };
    }
    for (const kind of ["rustdos", "launchers", "library"]) {
      $(".br-" + kind, p).onclick = async () => {
        const path = await browseFolder(kind === "rustdos" ? "Pick the folder Rust-DOS is in (with rust-dos.exe)." : "Pick a folder.", info[kind]);
        if (!path) return;
        const r = await setupCall("/api/folder", { kind, path });
        if (r) { redraw(r); if (kind === "rustdos") showApplyProgress(); }
      };
    }
  };
  tabbed(W, ["Collections", "Your Games", "Folders"], [page(collections), page(own), page(folders)]);
  if (tab) $$(".tab", W.el)[tab]?.dispatchEvent(new MouseEvent("mousedown"));
  centre(W);
  return W;
}

// Setup, the first time the desktop starts (settings.json has no setupDone): where Rust-DOS is
// (its kit goes in if it has none) and which eXo collections to use. Nothing is guessed.
const SETUP_COLLS = [["w9x", "eXoWin9x"], ["dos", "eXoDOS"], ["w3x", "eXoWin3x"]];
async function firstRunWizard() {
  const info = await api("/api/setupinfo").catch(() => null);
  if (!info) return;
  const st = { rustdos: info.rustdosOk ? info.rustdos : "", useRd: !!info.rustdosOk, kitOk: info.kitOk,
    colls: Object.fromEntries(SETUP_COLLS.map(([k]) => { const c = info.collections.find((x) => x.key === k); return [k, { root: c?.found ? c.root : "", on: !!c?.found, games: c?.games || 0 }]; })) };
  let step = 0;
  const W = createWindow({ title: "Windows 98 Game Launcher Setup", icon: "gamesetup", w: 506, h: 372, dialog: true, resizable: false, modal: true });
  W.body.innerHTML = `<div class="wiz"><img class="wizpic" src="${W98}bitmaps/appwiz-5000.png" alt=""><div class="wizpage"></div></div>
    <div class="etched" style="margin:0 11px"></div><div class="btnrow" style="padding-top:11px">${btnHtml("< &Back", "back")}${btnHtml("&Next >", "next default")}<span style="width:6px"></span>${btnHtml("Cancel", "cancel")}</div>`;
  const pg = $(".wizpage", W.body), back = $(".back", W.body), next = $(".next", W.body);
  $(".cancel", W.body).onclick = () => W.close();
  const draw = () => {
    back.disabled = step === 0;
    $("span", next).innerHTML = step === 3 ? "Finish" : "<u>N</u>ext &gt;";
    if (step === 0) {
      pg.innerHTML = `<p><b>Welcome to Windows 98 Game Launcher Setup.</b></p>
        <p>This desktop plays the games of your eXo collections (eXoWin9x, eXoDOS, eXoWin3x), and games you add yourself.</p>
        <p>eXo's games start the way eXo starts them. If you have Rust-DOS, they can play in Rust-DOS instead.</p>
        <p>Setup asks about Rust-DOS, and where your eXo collections are.</p><p style="margin-top:22px">Click Next to continue.</p>`;
    } else if (step === 1) {
      pg.innerHTML = `<p>How do you want to play eXo's games?</p>
        <label class="wizopt"><input type="radio" name="rdm" value="exo" ${st.useRd ? "" : "checked"}><span>e<u>X</u>o's way, as eXo's own launcher starts them (in DOSBox)</span></label>
        <label class="wizopt"><input type="radio" name="rdm" value="rd" ${st.useRd ? "checked" : ""}><span>In <u>R</u>ust-DOS, where it can. Pick the folder with rust-dos.exe in it:</span></label>
        <div class="setpath" style="margin-left:22px"><input class="field rd" value="${esc(st.rustdos)}">${btnHtml("B&rowse...", "br")}</div>
        <p style="margin:12px 0 0 22px">The eXo + Rust-DOS kit, which starts eXo's games in Rust-DOS, is this desktop's kit folder. If Rust-DOS's folder has an older one (exo-kit), its settings, lists and saves come along.</p>
        <p style="margin-top:12px">You can change this later in Control Panel > Games Setup.</p>`;
      const sync = () => { $(".rd", pg).disabled = $(".br", pg).disabled = !st.useRd; };
      $$("input[name=rdm]", pg).forEach((r) => { r.onchange = () => { st.useRd = r.value === "rd"; sync(); if (st.useRd) $(".rd", pg).focus(); }; });
      $(".br", pg).onclick = async () => { const p = await browseFolder("Pick the folder Rust-DOS is in (with rust-dos.exe).", st.rustdos); if (p) { st.rustdos = p; $(".rd", pg).value = p; } };
      $(".rd", pg).oninput = (e) => { st.rustdos = e.target.value; };
      sync();
    } else if (step === 2) {
      pg.innerHTML = `<div style="display:flex;gap:10px;align-items:flex-start"><p style="flex:1;margin-top:0">Which eXo collections do you have? Tick each one and pick its folder, or click Find All and pick the folder they're in.</p>${btnHtml("&Find All...", "findall")}</div>` +
        SETUP_COLLS.map(([k, n]) => `<fieldset class="sunkenset"><legend><label><input type="checkbox" class="on-${k}" ${st.colls[k].on ? "checked" : ""}> ${n}</label></legend>
          <div class="setpath"><input class="field" readonly value="${esc(st.colls[k].root)}">${btnHtml("B&rowse...", "br-" + k)}</div></fieldset>`).join("");
      $(".findall", pg).onclick = async () => {
        const start = SETUP_COLLS.map(([k]) => st.colls[k].root).find(Boolean) || "";
        const path = await browseFolder("Pick the folder your eXo collections are in, such as the drive they're on.", start);
        if (!path) return;
        const r = await setupCall("/api/detect", { path });
        if (!r) return;
        if (!r.found.length) return msgBox("Windows 98 Game Launcher Setup", `There are no eXo collections in or around ${esc(path)}.`, "warn");
        const got = new Set();
        for (const f of r.found) if (!got.has(f.key)) { got.add(f.key); Object.assign(st.colls[f.key], { root: f.root, on: true, games: f.games }); }
        draw();
      };
      for (const [k, n] of SETUP_COLLS) {
        $(".on-" + k, pg).onchange = (e) => { st.colls[k].on = e.target.checked; };
        $(".br-" + k, pg).onclick = async () => {
          const path = await browseFolder(`Pick the folder ${n} is in.`, st.colls[k].root);
          if (!path) return;
          const r = await setupCall("/api/detect", { path });
          if (!r) return;
          const f = r.found.find((x) => x.key === k);
          if (!f) return msgBox("Windows 98 Game Launcher Setup", `There's no ${n} in ${esc(path)}.`, "warn");
          Object.assign(st.colls[k], { root: f.root, on: true, games: f.games });
          draw();
        };
      }
    } else {
      const on = SETUP_COLLS.filter(([k]) => st.colls[k].on);
      pg.innerHTML = `<p>Setup is ready.</p><div class="kv"><div>Rust-DOS:</div><div>${st.useRd ? esc(st.rustdos) : "(none: eXo's way)"}</div>
        ${on.map(([k, n]) => `<div>${n}:</div><div>${esc(st.colls[k].root)}${st.colls[k].games ? ` (${fmtN(st.colls[k].games)} games)` : ""}</div>`).join("")}</div>
        <p style="margin-top:14px">${on.length && !st.useRd ? "Click Finish. The collections' games start the way eXo starts them."
          : on.length ? "Click Finish to switch the collections' games to Rust-DOS (the kit's games lists decide which ones). It takes a moment, and goes on after Setup closes."
          : "No collections: you can add your own games in Control Panel > Games Setup. Click Finish."}</p>`;
    }
  };
  back.onclick = () => { step--; draw(); };
  next.onclick = async () => {
    if (step === 1 && !st.useRd) {
      if (info.rustdos) { const r = await setupCall("/api/folder", { kind: "rustdos", path: "" }); if (!r) return; }
      st.kitOk = false;
    } else if (step === 1) {
      if (!st.rustdos.trim()) return msgBox("Windows 98 Game Launcher Setup", "Type Rust-DOS's folder, or click Browse.", "warn");
      const r = await setupCall("/api/folder", { kind: "rustdos", path: st.rustdos.trim() });
      if (!r) return;
      st.kitOk = r.kitOk;
      if (!r.kitOk) return msgBox("Windows 98 Game Launcher Setup", "The eXo + Rust-DOS kit isn't in this desktop's kit folder. eXo's games won't start in Rust-DOS without it.", "warn");
    } else if (step === 2) {
      const missing = SETUP_COLLS.find(([k]) => st.colls[k].on && !st.colls[k].root);
      if (missing) return msgBox("Windows 98 Game Launcher Setup", `Pick the folder ${missing[1]} is in, or untick it.`, "warn");
    } else if (step === 3) {
      next.disabled = back.disabled = true;
      for (const [k] of SETUP_COLLS) {
        const c = st.colls[k];
        if (c.on) await setupCall("/api/collection", { key: k, root: c.root });
        else if (info.collections.find((x) => x.key === k)?.root) await setupCall("/api/collection", { key: k, hide: true });   // the kit has it, this desktop doesn't show it
      }
      await api("/api/prefs", { setupDone: true }).catch(() => {});
      FIRST_RUN = false;
      W.close();
      await afterSetupChange();
      if (store.get("welcome", true)) showWelcome();
      showApplyProgress();
      return;
    }
    step++; draw();
  };
  W.el.addEventListener("keydown", (e) => { if (e.key === "Escape") W.close(); });
  draw();
  centre(W);
  return W;
}

// Welcome to Windows 98: Windows 98's own Welcome screen, with its pictures, telling what this desktop does
const WELCOME_TOPICS = [
  { name: "Set Up Your Games", pic: "regwiz", color: "#e8401c",
    text: "Tell this desktop where your eXo collections are (and Rust-DOS, if you use it), and add games of your own: CD images, games installed already, and games that run on this PC's Windows.<br><br>Click here to open Games Setup.",
    action: () => showGamesSetup() },
  { name: "Find Your Games", pic: "icw", color: "#30a030",
    text: "Your games are in My Games, a folder for each collection. Installed games are shown; to see the rest, click Show Uninstalled Games on the View menu. Playing one that isn't installed installs it first.<br><br>Click here to open My Games.",
    action: () => openFolder(ROOT) },
  { name: "Discover This Desktop", pic: "tour", color: "#2050c0",
    text: "Right-click a game for its Properties, to add it to Favorites, or to put a shortcut on the desktop. Played Games keeps your play times. Explore shows the Folders tree, Display Properties has the wallpapers, screen savers and the CRT look, and F11 makes it full screen.<br><br>Click here to explore My Games.",
    action: () => openFolder(ROOT, { explore: true }) },
  { name: "When a Game Won't Start", pic: "tuneup", color: "#e0b000", noRd: true,
    text: "Right-click an eXo game for Uninstall or Configure: eXo's setup menu, with the game's settings. With Rust-DOS you could also try it there: show where Rust-DOS is in Games Setup, on the Folders tab.<br><br>Click here to open Games Setup.",
    noRdAction: () => showGamesSetup(2) },
  { name: "When a Game Won't Start", pic: "tuneup", color: "#e0b000", rd: true,
    text: "Hold Shift as you start an eXo game to play it eXo's way instead of in Rust-DOS. If a game went eXo's way by itself, the play log says why. A game's Properties has a Plays in tab to choose where it starts, with its settings.<br><br>Click here to see the play log.",
    action: () => showPlayLog() },
];
const welcomeText = () => `Windows 98 Game Launcher plays your old games: your eXo collections${RUSTDOS_OK ? ", in Rust-DOS where they can," : ""} and games of your own. Point to a topic on the left to find out more, or click it to start.`;
const welcomeTopics = () => WELCOME_TOPICS.filter((t) => RUSTDOS_OK ? !t.noRd : !t.rd).map((t) => t.noRdAction ? { ...t, action: t.noRdAction } : t);
function showWelcome() {
  const old = [...WINS].find((w) => w.welcome);
  if (old) { old.activate(); return old; }
  const W = createWindow({ title: "Welcome to Windows 98", icon: "winlogo", w: 620, h: 420, dialog: true, resizable: false });
  W.welcome = true;
  const wp = (k) => `${W98}welcome/${k}.png`;
  const TOPICS = welcomeTopics();
  W.body.innerHTML = `<div class="welcome">
    <div class="wltop"><span class="wlto">Welcome to</span><img src="${wp("win")}" alt="Windows 98"></div>
    <div class="wlmain">
      <div class="wlside"><div class="wlhead">CONTENTS</div>
        ${TOPICS.map((t, i) => `<div class="wlitem" data-i="${i}" tabindex="0"><span class="wlsq" style="background:${t.color}"></span>${esc(t.name)}</div>`).join("")}
        <img class="wlflag" src="${wp("logo")}" alt=""></div>
      <div class="wlpane"><img class="wlpic" alt=""><div class="wltitle"></div><div class="wltext"></div></div>
    </div>
    <div class="wlbottom"><label><input type="checkbox" class="wlshow" ${store.get("welcome", true) ? "checked" : ""}> <span><u>S</u>how this screen each time Windows 98 starts.</span></label>
      <img src="${wp("ms")}" alt="Microsoft">${btnHtml("Close", "wlclose default")}</div></div>`;
  const pic = $(".wlpic", W.body), title = $(".wltitle", W.body), text = $(".wltext", W.body);
  const show = (t) => {
    pic.src = wp(t ? t.pic : "default");
    title.textContent = t ? t.name : "Welcome";
    text.innerHTML = t ? t.text : welcomeText();
    $$(".wlitem", W.body).forEach((x) => x.classList.toggle("hi", !!t && TOPICS[x.dataset.i] === t));
  };
  $$(".wlitem", W.body).forEach((x) => {
    const t = TOPICS[x.dataset.i];
    x.onmouseenter = x.onfocus = () => show(t);
    x.onclick = () => t.action();
    x.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); t.action(); } };
  });
  $(".wlside", W.body).onmouseleave = () => show(null);
  $(".wlshow", W.body).onchange = (e) => store.set("welcome", e.target.checked);
  $(".wlclose", W.body).onclick = () => W.close();
  W.el.addEventListener("keydown", (e) => { if (e.key === "Escape") W.close(); });
  show(null);
  centre(W);
  setTimeout(() => $(".wlclose", W.body)?.focus(), 0);
  return W;
}

// Games Setup's progress window: the eXo + Rust-DOS kit switching a collection's games to Rust-DOS
// (its games lists decide which), which goes on in the background. Hide closes the window, not the work.
let APPLY_W = null;
// One game's switch (Properties > Plays in) takes the kit a second: no window, unless it has to
// wait behind a whole collection's apply, or fails
async function waitApplyQuietly() {
  const t0 = Date.now();
  for (;;) {
    const s = await api("/api/applystatus").catch(() => null);
    if (!s) return;
    if (!s.busy) { if (s.error) msgBox("Plays in", "Switching the game failed:<br><br>" + esc(s.error), "error"); return; }
    if (s.total > 1 || Date.now() - t0 > 4000) return showApplyProgress();
    await new Promise((r) => setTimeout(r, 150));
  }
}

function showApplyProgress(demo) {
  if (APPLY_W && WINS.has(APPLY_W)) { APPLY_W.activate(); return APPLY_W.done; }
  const W = createWindow({ title: "Games Setup", icon: "gamesetup", w: 400, h: 100, dialog: true, resizable: false });
  APPLY_W = W;
  W.body.innerHTML = `<div class="dlgbody"><div style="display:flex;gap:12px;align-items:flex-start">${img("gamesetup", 32)}
      <div style="flex:1"><div class="ap1">Getting ready...</div><div class="ap2" style="margin-top:4px">&nbsp;</div></div></div>
      <div class="progbar sunken" style="margin-top:12px"><div></div></div><div class="ap3" style="margin-top:8px;min-height:13px"></div></div>
    <div class="btnrow">${btnHtml("&Hide", "hide default")}</div>`;
  const open = () => WINS.has(W);
  const prev = W.onClose; W.onClose = () => { prev?.(); if (APPLY_W === W) APPLY_W = null; };
  $(".hide", W.body).onclick = () => W.close();
  W.el.addEventListener("keydown", (e) => { if (e.key === "Escape" || e.key === "Enter") W.close(); });
  centre(W);
  setTimeout(() => $(".hide", W.body)?.focus(), 0);
  let resolve;
  W.done = new Promise((r) => { resolve = r; });
  const bar = $(".progbar > div", W.body);
  const draw = (s) => {
    $(".ap1", W.body).textContent = `Switching the ${s.coll || "collection's"} games to Rust-DOS...`;
    $(".ap2", W.body).textContent = s.total ? `Game ${fmtN(s.done)} of ${fmtN(s.total)}` : "Looking at the games...";
    $(".ap3", W.body).textContent = s.queue.length ? `Then: ${s.queue.join(", ")}` : "";
    bar.style.width = (s.total ? Math.min(100, Math.round(s.done / s.total * 100)) : 0) + "%";
  };
  let first = true;
  const tick = async () => {
    const s = demo || await api("/api/applystatus").catch(() => null);
    if (!s) { W.close(); resolve(); return; }
    if (s.busy) {
      if (open()) draw(s);
      first = false;
      if (!demo) setTimeout(tick, 400);
      return;
    }
    // nothing was running: no window
    if (first && !s.error) { W.close(); resolve(); return; }
    await loadGames().then(() => refreshAll()).catch(() => {});
    if (s.error) { W.close(); msgBox("Games Setup", "Switching the games to Rust-DOS failed:<br><br>" + esc(s.error), "error"); }
    else if (open()) {
      sound("default");
      $(".ap1", W.body).textContent = "Done. The kit's games lists decide which games play in Rust-DOS.";
      $(".ap2", W.body).innerHTML = s.summaries.map(esc).join("<br>") || "&nbsp;";
      $(".ap3", W.body).textContent = "";
      bar.style.width = "100%";
      $(".hide span", W.body).textContent = "OK";
    }
    resolve();
  };
  tick();
  return W.done;
}

// Control Panel > Add/Remove Programs: Windows 98's Install/Uninstall page for the installed eXo games.
// Add/Remove opens eXo's setup for the game (uninstall it, or change its settings); Install adds a game of your own.
function showAddRemove() {
  const old = [...WINS].find((w) => w.addRemove);
  if (old) { old.activate(); return old.el; }
  const W = dialog("Add/Remove Programs Properties", "", [["OK", null, true], ["Cancel"], ["&Apply", false]], { w: 404, icon: "addremove" });
  W.addRemove = true;
  let sel = -1, list = [], picked = new Set(), anchor = -1;
  tabbed(W, ["Install/Uninstall"], [(p) => {
    p.innerHTML = `<div class="msg" style="padding:2px 0 0">${img("addremove", 32)}<div class="t" style="padding-top:0">To install a new game from its CD images or folder, click Install.</div></div>
      <div class="setbtns" style="margin-top:4px">${btnHtml("&Install...", "inst")}</div>
      <div class="etched" style="margin:10px 0"></div>
      <div class="msg" style="padding:0">${img("setupapp", 32)}<div class="t" style="padding-top:0">The following games can be automatically removed by Windows. To remove a game, select it from the list and click Add/Remove (Ctrl or Shift picks several).</div></div>
      <div style="display:flex;align-items:center;justify-content:flex-end;gap:6px;margin-top:6px"><span><u>S</u>ort by:</span><select class="field arsort" style="width:90px"><option value="t">Name</option><option value="s">Size</option></select></div>
      <div class="listbox sunken arlist" style="height:180px;margin-top:4px" tabindex="0"></div>
      <div class="arinfo" style="margin-top:6px;min-height:26px"></div>
      <div class="setbtns" style="margin-top:2px">${btnHtml("Add/&Remove...", "rem")}</div>`;
    const box = $(".arlist", p), rem = $(".rem", p), sortSel = $(".arsort", p), infoEl = $(".arinfo", p);
    sortSel.value = store.get("arsort", "t");
    const sizeTxt = (g) => { const s = SIZE_DONE.get(g.id); return s === undefined ? "..." : s ? fmtBytes(s.bytes) : ""; };
    // the total, what's free, and what the picked games take
    const info = () => {
      const known = list.filter((g) => SIZE_DONE.has(g.id));
      const total = known.reduce((n, g) => n + (SIZE_DONE.get(g.id)?.bytes || 0), 0);
      const free = {};
      for (const g of known) { const s = SIZE_DONE.get(g.id); if (s?.free != null) free[s.drive] = s.free; }
      const pk = [...picked].map((i) => list[i]).filter(Boolean);
      const pkSize = sizeOf(pk);
      const line1 = !list.length ? "" : known.length < list.length ? `Working out the sizes... (${fmtN(known.length)} of ${fmtN(list.length)})`
        : `${fmtN(list.length)} installed game${list.length === 1 ? "" : "s"} use ${fmtBytes(total)}. ` +
          Object.entries(free).map(([d, f]) => `${fmtBytes(f)} free on ${d}`).join(", ");
      const line2 = pk.length > 1 ? `${fmtN(pk.length)} picked${pkSize != null ? `: ${fmtBytes(pkSize)}` : ""}.` : "";
      infoEl.innerHTML = esc(line1) + (line2 ? "<br>" + esc(line2) : "");
    };
    let resort = 0;
    const fill = () => {
      const keepIds = new Set([...picked].map((i) => list[i]?.id));
      list = ALL.filter((g) => isExo(g) && g.i).sort((a, b) => cmp(a.t, b.t));
      if (sortSel.value === "s") list.sort((a, b) => (SIZE_DONE.get(b.id)?.bytes ?? -1) - (SIZE_DONE.get(a.id)?.bytes ?? -1));
      picked = new Set(list.map((g, i) => (keepIds.has(g.id) ? i : -1)).filter((i) => i >= 0));
      sel = picked.size ? Math.min(...picked) : -1;
      // a name in two collections says which is which
      const n = {};
      for (const g of list) n[g.t] = (n[g.t] || 0) + 1;
      const name = (g) => (n[g.t] > 1 ? `${g.t} (${COLL_NAME[g.c]})` : g.t);
      box.innerHTML = list.length ? list.map((g, i) => `<div class="${picked.has(i) ? "sel" : ""}" data-i="${i}">${img(gameIcon(g), 16)}<span class="arn">${esc(name(g))}</span><span class="arsz">${sizeTxt(g)}</span></div>`).join("")
        : `<div style="color:#808080">(No eXo games are installed.)</div>`;
      rem.disabled = !picked.size;
      info();
      // the sizes come in a few at a time; sorted by size, the list sorts again once they're in
      list.forEach((g, i) => {
        if (SIZE_DONE.has(g.id)) return;
        gameSize(g).then(() => {
          if (!WINS.has(W) || list[i] !== g) return;
          const s = $(`[data-i="${i}"] .arsz`, box);
          if (s) s.textContent = sizeTxt(g);
          info();
          if (sortSel.value === "s" && list.every((x) => SIZE_DONE.has(x.id))) { clearTimeout(resort); resort = setTimeout(fill, 50); }
        });
      });
      $$("[data-i]", box).forEach((d) => {
        d.onmousedown = (e) => {
          const i = +d.dataset.i;
          if (e.shiftKey && anchor >= 0) { picked = new Set(); for (let j = Math.min(anchor, i); j <= Math.max(anchor, i); j++) picked.add(j); }
          else if (e.ctrlKey) { picked.has(i) ? picked.delete(i) : picked.add(i); anchor = i; }
          else { picked = new Set([i]); anchor = i; }
          sel = i;
          $$("[data-i]", box).forEach((x) => x.classList.toggle("sel", picked.has(+x.dataset.i)));
          rem.disabled = !picked.size;
          info();
        };
        d.ondblclick = () => rem.click();
      });
    };
    W.refresh = fill;
    sortSel.onchange = () => { store.set("arsort", sortSel.value); picked = new Set(); anchor = -1; fill(); };
    fill();
    rem.onclick = () => { if (picked.size) uninstallGames([...picked].sort((a, b) => a - b).map((i) => list[i])); };
    $(".inst", p).onclick = () => addGameWizard({}, () => {});
  }]);
  centre(W);
  return W.el;
}

// ------------------------------------------------------------------ Windows Help
// Start > Help (F1): Windows 98's HTML Help window, with Contents, Index and Search, about this desktop.
// A topic: id, title t, index words kw, html; <a data-t="id"> goes to a topic, <a data-go="..."> opens a part of the desktop.
const HELP_GO = {
  setup: () => showGamesSetup(0), yourgames: () => showGamesSetup(1), folders: () => showGamesSetup(2), addremove: showAddRemove,
  display: () => { const w = showDisplay(); setTimeout(() => $$(".tab", w)[5]?.dispatchEvent(new MouseEvent("mousedown")), 50); },
  background: showDisplay, sounds: showSounds, mygames: () => openFolder(ROOT), find: openFind, welcome: showWelcome,
  played: () => openFolder(child(ROOT, { type: "played" })), update: showUpdate,
};
function helpBooks() {
  const rd = RUSTDOS_OK, go = (k, what) => `<p class="hgo"><a data-go="${k}"><img src="${W98}bitmaps/hhctrl-SHORTCUT.png" alt=""></a> <a data-go="${k}">Click here</a> to open ${what}.</p>`;
  const steps = (...s) => `<ol>${s.map((x) => `<li>${x}</li>`).join("")}</ol>`;
  return [
    { book: "Introducing Windows 98 Game Launcher", topics: [
      { id: "start", t: "Welcome to the Game Launcher", kw: ["welcome", "about this desktop", "eXo collections", "collections, eXo's"], html: `
        <p>Windows 98 Game Launcher is a desktop for your old games. It shows the games of eXo's collections (eXoDOS, eXoWin3x and eXoWin9x) and the games you add yourself, the way Windows 98 would have.</p>
        <p>The games start as eXo starts them, in eXo's DOSBox${rd ? ", or in Rust-DOS" : ""}. Nothing about the collections is changed by looking around: only installing and uninstalling a game touches its folder.</p>
        <p>To find your way around, see:</p>
        <ul><li><a data-t="first">Getting started</a></li><li><a data-t="find">Finding a game</a></li><li><a data-t="play">Installing and playing a game</a></li></ul>
        ${go("welcome", "the Welcome screen")}` },
      { id: "first", t: "Getting started", kw: ["getting started", "Setup", "adding collections", "collections, adding", "Find All"], html: `
        <p>The first time it starts, Windows 98 Game Launcher Setup asks which eXo collections you have and where they are.</p>
        <p><b>To add a collection later</b></p>
        ${steps("Open Control Panel, and then double-click <b>Games Setup</b>.", "On the <b>Collections</b> tab, click <b>Add</b>.", "Pick the collection's folder, the one with eXo in it.")}
        ${go("setup", "Games Setup")}
        <p class="hnote"><b>Tip</b></p><ul><li>In Setup, <b>Find All</b> looks for all three collections in one folder, such as a drive they are all on.</li>
        <li>To hide a collection without forgetting it, select it on the Collections tab and click <b>Hide</b>.</li></ul>` },
      { id: "rustdos", t: "eXo's way and Rust-DOS", kw: ["Rust-DOS", "eXo's way", "DOSBox", "emulators", "playing in Rust-DOS"], html: `
        <p>eXo's way, a game starts the way eXo's own launcher starts it, mostly in eXo's DOSBox. That's always there.</p>
        <p>Rust-DOS is another emulator. If you have it with the eXo + Rust-DOS kit, each collection can play in Rust-DOS instead, and the kit's games lists say which of its games do.</p>
        ${rd ? `<p><b>To switch a collection between them</b></p>
        ${steps("Open Control Panel, and then double-click <b>Games Setup</b>.", "On the <b>Collections</b> tab, select the collection.", "Click <b>Play eXo's Way</b> or <b>Play in Rust-DOS</b>.")}
        ${go("setup", "Games Setup")}
        <p>To play one game the other way just once, right-click it and click <b>Play in Rust-DOS</b> or <b>Play eXo's Way</b>. A game marked with eXo's DOSBox icon plays eXo's way.</p>`
        : `<p><b>To use Rust-DOS</b></p>
        ${steps("Open Control Panel, and then double-click <b>Games Setup</b>.", "On the <b>Folders</b> tab, click <b>Browse</b> beside Rust-DOS and pick its folder.")}
        ${go("folders", "Games Setup's Folders tab")}`}
        <p>Related topics: <a data-t="play">Installing and playing a game</a></p>` },
    ] },
    { book: "Playing Games", topics: [
      { id: "find", t: "Finding a game", kw: ["finding a game", "My Games", "Start menu", "Favorites", "Recently Played", "Most Played", "searching", "Filter box", "filtering a folder"], html: `
        <p>There are several ways to get to a game:</p>
        <ul><li>Double-click <b>My Games</b> on the desktop. Each collection has its own folder, and <b>All Games</b> has the games of every collection.</li>
        <li>On the <b>Start</b> menu, point to <b>Programs</b>, and then to a collection.</li>
        <li>In a folder, type part of a name in the <b>Filter</b> box right of the Address bar (or press CTRL+F). Only the games with those words in their names, years, developers or publishers are shown (try "sierra" or "1995"), the ones with them in their names first. Press ESC to show them all again.</li>
        <li>On the <b>Start</b> menu, point to <b>Find</b>, and then click <b>Files or Folders</b> to find a game by name.</li>
        <li><b>Favorites</b> on the Start menu has the games you added to it. <b>Documents</b> has the ones you played lately.</li>
        <li>In My Games, <b>Recently Played</b> and <b>Most Played</b> list what you played from this desktop, with play times.</li></ul>
        ${go("mygames", "My Games")}
        <p class="hnote"><b>Note</b></p><ul><li>Folders show only installed games. To see every game, click <b>Show Uninstalled Games</b> on a folder's <b>View</b> menu.</li></ul>` },
      { id: "play", t: "Installing and playing a game", kw: ["installing a game", "playing a game", "starting a game", "Configure", "eXo's menu", "settings, a game's"], html: `
        <p>eXo's games are zipped until you install them. Installing one runs eXo's own install, which unzips it beside the zip.</p>
        <p><b>To install a game</b></p>
        ${steps("Click <b>Show Uninstalled Games</b> on a folder's <b>View</b> menu.", "Double-click the game, or right-click it and click <b>Install</b>.", "Answer eXo's questions in the window that opens.")}
        <p><b>To play a game</b></p>
        ${steps("Double-click the game.")}
        <p>To change a game's settings, right-click it and click <b>Configure</b>. That opens eXo's menu for it.</p>
        <p>Related topics: <a data-t="rustdos">eXo's way and Rust-DOS</a>, <a data-t="uninstall">Uninstalling games</a></p>` },
      { id: "own", t: "Adding your own games", kw: ["your own games", "CD Games", "PC Games", "adding a game", "CD images"], html: `
        <p>Games that aren't in eXo's collections can be added too: from the game's CD image, or a game that is installed already.</p>
        <p><b>To add a game</b></p>
        ${steps("Open Control Panel, and then double-click <b>Add/Remove Programs</b>.", "Click <b>Install</b>, and follow the steps.")}
        ${go("addremove", "Add/Remove Programs")}
        <p>The first step asks what kind of game it is: an old game for Rust-DOS from its CD image (a file, or the CD in this PC's drive), an old game installed already, or a Windows game for this PC. Old games are added one at a time; if a game has more CDs, pick the first, and the others in its folder come along. A copy-protected disc (SafeDisc, SecuROM) passes its check only from a full image of the disc, with every sector as it is (a BIN and CUE from redumper or disc-archiver): not from an ISO, nor from the disc in this PC's drive. Rust-DOS's copy-protection.md says how to make one. When you add a CD image, Rust-DOS can start the game's setup right away. When you close Rust-DOS after the setup, the desktop asks which program starts the game. For Windows games, tick <b>It's a folder of several games</b> to add the game in each of its subfolders at once.</p>
        <p>Games played in ${rd ? "Rust-DOS" : "an emulator"} go in <b>CD Games</b>; Windows games go in <b>PC Games</b>. Games Setup's <b>Your Games</b> tab lists them, to rename, change or remove; or right-click one and click <b>Rename</b> or <b>Delete</b>.</p>` },
    ] },
    { book: "Removing Games", topics: [
      { id: "uninstall", t: "Uninstalling games", kw: ["uninstalling a game", "removing a game", "saves, keeping", "!save", "deleting a game"], html: `
        <p>Uninstalling an eXo game deletes its unzipped folder, as eXo's uninstall does. The game's zip stays, so it can be installed again.</p>
        <p><b>To uninstall a game</b></p>
        ${steps("Right-click the game, and then click <b>Uninstall</b>.", "Click <b>Yes</b>.")}
        <p>For eXoDOS games you can keep the saves and settings first. They go in eXoDOS\\!save, and installing the game again offers them back.</p>
        <p class="hnote"><b>Tip</b></p><ul><li>To remove several games at once, see <a data-t="uninstallmany">Uninstalling several games</a>.</li></ul>` },
      { id: "uninstallmany", t: "Uninstalling several games", kw: ["uninstalling several games", "several games", "selecting games"], html: `
        <p><b>To uninstall several games from a folder</b></p>
        ${steps("Select the games: hold down CTRL and click each one, or drag a box around them.", "Right-click one of them, and then click <b>Uninstall</b>.", "Click <b>Yes</b>.")}
        <p><b>To uninstall several games in Add/Remove Programs</b></p>
        ${steps("Hold down CTRL and click each game, or click one and SHIFT+click another to pick all in between.", "Click <b>Add/Remove</b>, and then click <b>Yes</b>.")}
        ${go("addremove", "Add/Remove Programs")}` },
      { id: "saves", t: "Keeping your saves", kw: ["saves", "saved games", "keeping saves", "restoring saves", "!save"], html: `
        <p>For MS-DOS games, eXo can keep your saves and settings: the files that changed since the game was installed. They go in eXoDOS\\!save, and installing the game again offers them back.</p>
        <p><b>To keep, restore or delete a game's saves</b></p>
        ${steps("Right-click the game, and then click <b>Properties</b>.", "Click the <b>Saves</b> tab. It shows when the saves were kept and which files they are.", "Click <b>Keep Saves Now</b>, <b>Restore</b> or <b>Delete</b>.")}
        <p class="hnote"><b>Notes</b></p><ul><li><b>Restore</b> puts the kept files back over the ones in the game's folder.</li>
        <li><b>Delete</b> moves the kept saves to the Recycle Bin.</li>
        <li>If nothing changed since the game was installed, nothing is kept, and saves kept before stay as they were.</li></ul>
        <p>Related topics: <a data-t="uninstall">Uninstalling games</a></p>` },
      { id: "space", t: "Seeing how much space games use", kw: ["disk space", "space, freeing", "size of a game", "free space"], html: `
        <p>Add/Remove Programs shows how much space each installed game takes, all of them together, and what is free on the drive.</p>
        ${steps("Open Control Panel, and then double-click <b>Add/Remove Programs</b>.", "To see the biggest games first, click <b>Size</b> in the <b>Sort by</b> box.")}
        ${go("addremove", "Add/Remove Programs")}
        <p>A game's <b>Properties</b> shows its size on disk too.</p>` },
    ] },
    { book: "Changing the Desktop", topics: [
      { id: "resolution", t: "Changing the screen resolution", kw: ["resolution", "screen size", "4:3", "16:9", "Display"], html: `
        <p>The desktop can be shown at a fixed Windows 98 resolution, scaled to fit, with black bars around it.</p>
        ${steps("Right-click the desktop, and then click <b>Properties</b>.", "On the <b>Settings</b> tab, pick a resolution.")}
        ${go("display", "Display Properties")}
        <p>To fill the screen, press F11. Press F11 again to go back to a window.</p>` },
      { id: "look", t: "Changing the wallpaper and sounds", kw: ["wallpaper", "background", "sounds", "colors", "screen saver"], html: `
        <p>Display Properties changes the wallpaper, the screen saver and the colors. Sounds, in Control Panel, sets what plays when.</p>
        ${go("background", "Display Properties")}
        ${go("sounds", "Sounds")}` },
      { id: "startover", t: "Starting over", kw: ["starting over", "Start Over", "resetting the desktop"], html: `
        <p>Start Over makes this desktop forget its collections and your games, and run Setup again. The games themselves stay where they are.</p>
        ${steps("Open Control Panel, and then double-click <b>Games Setup</b>.", "On the <b>Folders</b> tab, click <b>Start Over</b>.")}
        ${go("folders", "Games Setup's Folders tab")}` },
    ] },
    { book: "Browsing the Web", topics: [
      { id: "web", t: "The web of 1998", kw: ["Internet Explorer", "web pages", "browsing", "Wayback Machine", "1998", "year, the web's", "old websites"], html: `
        <p>Internet Explorer shows the web as it was: the Wayback Machine's copy of a page (web.archive.org), the one nearest today's date in the year in the <b>Year</b> box. On 17 December, for example, 1998 shows the copy nearest 17 December 1998.</p>
        <p><b>To open a page</b></p>
        ${steps("Double-click <b>Internet Explorer</b> on the desktop, or click its button next to Start.", "Type an address in the <b>Address</b> bar, such as www.blizzard.com, and press ENTER. Or click a site on the start page, or on the <b>Favorites</b> menu.")}
        <p>Picking another year shows the page you're on as it was then. Links stay in the year of the page you're on.</p>
        <p>Pages show without their scripts, Java or plug-ins, and nothing goes to the sites themselves. Old pages can take a while to come, and some weren't kept at all: try another year.</p>` },
    ] },
    { book: "Troubleshooting", topics: [
      { id: "nostart", t: "A game doesn't start", kw: ["game doesn't start", "problems", "troubleshooting"], html: `
        <ul><li>Check that the game is installed. An uninstalled game installs when you double-click it.</li>
        ${rd ? "<li>Right-click the game and click <b>Play eXo's Way</b>. If it starts that way, it doesn't work in Rust-DOS yet.</li>" : ""}
        <li>Right-click the game and click <b>Configure</b> to change eXo's settings for it.</li>
        <li>If its collection was moved, open Games Setup and add the collection's new folder.</li></ul>
        ${go("setup", "Games Setup")}` },
      { id: "missing", t: "Games are missing", kw: ["games missing", "missing games", "refreshing"], html: `
        <ul><li>Folders show only installed games. Click <b>Show Uninstalled Games</b> on a folder's <b>View</b> menu.</li>
        <li>A hidden collection isn't shown. Open Games Setup, select it on the Collections tab, and click <b>Show</b>.</li>
        <li>To read the games lists again, click <b>Refresh</b> on a folder's <b>View</b> menu.</li></ul>
        ${go("setup", "Games Setup")}` },
      { id: "update", t: "Getting updates", kw: ["Windows Update", "updating Rust-DOS", "updating eXo", "new version", "eXo's website"], html: `
        <p>Windows Update, at the top of the Start menu, shows which versions you have${rd ? " and tells you if a newer Rust-DOS is out" : ""}.</p>
        <p>Its buttons open ${rd ? "Rust-DOS's releases page and " : ""}eXo's website in your web browser, where the updates are.</p>${go("update", "Windows Update")}` },
    ] },
  ];
}
// HTML Help's pictures: books and pages (16 px each), the toolbar (20 px each; grey, and in color under the mouse)
const HH_ICON = { book: 0, bookopen: 1, page: 8 };
const HH_TB = { hide: 12, show: 13, back: 0, forward: 1, options: 10 };
function showHelp(topic) {
  const old = [...WINS].find((w) => w.help);
  if (old) { old.activate(); if (topic) old.go(topic); return old; }
  const W = createWindow({ title: "Windows Help", icon: "help", w: 700, h: 480 });
  W.help = true;
  const BOOKS = helpBooks(), TOPICS = {};
  for (const b of BOOKS) for (const tp of b.topics) TOPICS[tp.id] = { ...tp, book: b.book };
  const hist = [], fwd = [];
  let cur = null, tabsShown = true;
  const tb = (k, label) => `<div class="hhb" data-k="${k}"><span class="hhi" style="--x:${-20 * HH_TB[k]}px"></span><span>${label}</span></div>`;
  W.body.innerHTML = `<div class="hh">
    <div class="hhtb">${tb("hide", "Hide")}${tb("back", "Back")}${tb("forward", "Forward")}${tb("options", "Options")}</div>
    <div class="hhmain">
      <div class="hhleft"><div class="tabs"><div class="tab on">Contents</div><div class="tab"><u>I</u>ndex</div><div class="tab"><u>S</u>earch</div></div>
        <div class="tabpage hhpage">
          <div class="hhp hhc"><div class="hhtree sunken" tabindex="0"></div></div>
          <div class="hhp hhx gone"><div>Type in the <u>k</u>eyword to find:</div><input class="field hhq" spellcheck="false"><div class="listbox sunken hhkw" tabindex="0"></div><div class="hhbtns">${btnHtml("&Display", "hhshow")}</div></div>
          <div class="hhp hhf gone"><div>Type in the <u>w</u>ord(s) to search for:</div><div class="hhrow"><input class="field hhs" spellcheck="false">${btnHtml("&List Topics", "hhlist")}</div>
            <div>Select <u>T</u>opic to display:</div><div class="listbox sunken hhres" tabindex="0"></div><div class="hhfound">&nbsp;</div><div class="hhbtns">${btnHtml("D&isplay", "hhshow2")}</div></div>
        </div></div>
      <div class="hhright sunken"><div class="hhdoc"></div></div>
    </div></div>`;
  const doc = $(".hhdoc", W.body), tree = $(".hhtree", W.body);
  // Contents: the books open and close; a topic shows on the right
  const open = new Set();
  const drawTree = () => {
    tree.innerHTML = BOOKS.map((b, i) => `<div class="hhn" data-b="${i}"><span class="hhic" style="--x:${-16 * (open.has(i) ? HH_ICON.bookopen : HH_ICON.book)}px"></span><span class="hl">${esc(b.book)}</span></div>` +
      (open.has(i) ? b.topics.map((tp) => `<div class="hhn sub${cur === tp.id ? " sel" : ""}" data-t="${tp.id}"><span class="hhic" style="--x:${-16 * HH_ICON.page}px"></span><span class="hl">${esc(tp.t)}</span></div>`).join("") : "")).join("");
    $$(".hhn", tree).forEach((n) => {
      n.onclick = () => {
        if (n.dataset.b) { const i = +n.dataset.b; open.has(i) ? open.delete(i) : open.add(i); drawTree(); }
        else show(n.dataset.t);
      };
    });
  };
  const show = (id, how = "go") => {
    const tp = TOPICS[id];
    if (!tp) return;
    if (how === "go" && cur && cur !== id) { hist.push(cur); fwd.length = 0; }
    cur = id;
    doc.innerHTML = `<h1>${esc(tp.t)}</h1>${tp.html}`;
    doc.parentNode.scrollTop = 0;
    $$("a[data-t]", doc).forEach((a) => { a.onclick = () => show(a.dataset.t); });
    $$("a[data-go]", doc).forEach((a) => { a.onclick = () => HELP_GO[a.dataset.go]?.(); });
    // the Contents follow along
    open.add(BOOKS.findIndex((b) => b.book === tp.book));
    drawTree();
    $(".hhn.sel", tree)?.scrollIntoView({ block: "nearest" });
    $('.hhb[data-k="back"]', W.body).classList.toggle("dis", !hist.length);
    $('.hhb[data-k="forward"]', W.body).classList.toggle("dis", !fwd.length);
  };
  W.go = (id) => show(id);
  const back = () => { if (hist.length) { fwd.push(cur); show(hist.pop(), "hist"); } };
  const forward = () => { if (fwd.length) { hist.push(cur); show(fwd.pop(), "hist"); } };
  const hideTabs = () => {
    tabsShown = !tabsShown;
    $(".hhleft", W.body).classList.toggle("gone", !tabsShown);
    const b = $('.hhb[data-k="hide"]', W.body);
    b.dataset.k = tabsShown ? "hide" : "show";
    $(".hhi", b).style.setProperty("--x", `${-20 * HH_TB[tabsShown ? "hide" : "show"]}px`);
    $("span:last-child", b).textContent = tabsShown ? "Hide" : "Show";
  };
  $$(".hhb", W.body).forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.k;
      if (k === "hide" || k === "show") hideTabs();
      else if (k === "back") back();
      else if (k === "forward") forward();
      else if (k === "options") {
        const r = b.getBoundingClientRect();
        openMenu([{ label: tabsShown ? "&Hide Tabs" : "S&how Tabs", action: hideTabs }, { label: "&Back", disabled: !hist.length, action: back },
          { label: "&Forward", disabled: !fwd.length, action: forward }, { label: "&Home", action: () => show("start") }, { sep: true },
          { label: "&About Windows 98", action: showAbout }], r.left, r.bottom);
      }
    };
    b.onmousedown = (e) => { if (b.dataset.k === "options") e.stopPropagation(); };
  });
  // Index: every topic's words, A to Z; typing picks the first that starts so
  const KW = [];
  for (const tp of Object.values(TOPICS)) for (const k of tp.kw) KW.push([k, tp.id]);
  KW.sort((a, b) => cmpN(a[0], b[0]));
  const kwBox = $(".hhkw", W.body), q = $(".hhq", W.body);
  let kwSel = -1;
  kwBox.innerHTML = KW.map(([k], i) => `<div data-i="${i}">${esc(k)}</div>`).join("");
  const pickKw = (i) => {
    kwSel = i;
    $$("div", kwBox).forEach((d) => d.classList.toggle("sel", +d.dataset.i === i));
    $(`[data-i="${i}"]`, kwBox)?.scrollIntoView({ block: "nearest" });
  };
  q.oninput = () => {
    const v = q.value.trim().toLowerCase();
    const i = v ? KW.findIndex(([k]) => k.toLowerCase().startsWith(v)) : -1;
    if (i >= 0) pickKw(i);
  };
  $$("div", kwBox).forEach((d) => { d.onmousedown = () => { pickKw(+d.dataset.i); q.value = KW[kwSel][0]; }; d.ondblclick = () => show(KW[+d.dataset.i][1]); });
  const showKw = () => { if (kwSel >= 0) show(KW[kwSel][1]); };
  $(".hhshow", W.body).onclick = showKw;
  q.onkeydown = (e) => { if (e.key === "Enter") showKw(); };
  // Search: the topics that have all the words, most mentions first
  const plain = Object.fromEntries(Object.values(TOPICS).map((tp) => {
    const d = document.createElement("div"); d.innerHTML = tp.html; return [tp.id, (tp.t + " " + d.textContent).toLowerCase()];
  }));
  const res = $(".hhres", W.body), s = $(".hhs", W.body);
  let found = [], resSel = -1;
  const pickRes = (i) => { resSel = i; $$("div", res).forEach((d) => d.classList.toggle("sel", +d.dataset.i === i)); };
  const search = () => {
    const words = s.value.toLowerCase().split(/\s+/).filter(Boolean);
    const count = (txt, w) => txt.split(w).length - 1;
    found = !words.length ? [] : Object.keys(plain).filter((id) => words.every((w) => plain[id].includes(w)))
      .sort((a, b) => words.reduce((n, w) => n + count(plain[b], w) - count(plain[a], w), 0));
    res.innerHTML = found.map((id, i) => `<div data-i="${i}">${esc(TOPICS[id].t)}</div>`).join("");
    $(".hhfound", W.body).textContent = words.length ? `Found: ${found.length}` : "";
    $$("div", res).forEach((d) => { d.onmousedown = () => pickRes(+d.dataset.i); d.ondblclick = () => show(found[+d.dataset.i]); });
    pickRes(found.length ? 0 : -1);
    if (!found.length && words.length) sound("default");
  };
  $(".hhlist", W.body).onclick = search;
  s.onkeydown = (e) => { if (e.key === "Enter") search(); };
  $(".hhshow2", W.body).onclick = () => { if (resSel >= 0) show(found[resSel]); };
  // the three tabs
  $$(".hhleft .tab", W.body).forEach((tab, i) => {
    tab.onmousedown = (e) => {
      e.stopPropagation();
      $$(".hhleft .tab", W.body).forEach((x, j) => x.classList.toggle("on", i === j));
      $$(".hhp", W.body).forEach((x, j) => x.classList.toggle("gone", i !== j));
      setTimeout(() => (i === 1 ? q : i === 2 ? s : tree).focus(), 0);
    };
  });
  W.el.addEventListener("keydown", (e) => {
    if (e.altKey && e.key === "ArrowLeft") back();
    if (e.altKey && e.key === "ArrowRight") forward();
  });
  show(topic && TOPICS[topic] ? topic : "start", "first");
  return W;
}

// Games Setup > Start Over: this desktop forgets its setup and runs Setup again on a fresh start
function startOver(setupW) {
  const W = dialog("Start Over", `<div class="msg">${img("question", 32)}<div class="t">
      This desktop forgets the collections, Rust-DOS's folder and your PC games, and starts again with Windows 98 Game Launcher Setup.
      ${KIT_OK ? "<br><br>The collection folders are also emptied in the eXo + Rust-DOS kit, so any desktop using this Rust-DOS has to add them again." : ""}
      eXo's games${KIT_OK ? ", Rust-DOS's profiles" : ""} and the games you added stay where they are.
      <label class="wizopt" style="margin-top:12px"><input type="checkbox" class="personal"> Also forget favorites, play times, recently played, desktop shortcuts, wallpaper and the other look settings</label>
    </div></div>`, [["&Start Over", async () => {
      const personal = $(".personal", W.el).checked;
      try { await api("/api/reset", { personal }); }
      catch (e) { msgBox("Start Over", esc(e.message), "error"); return; }
      if (DEMO) return;
      if (personal) localStorage.clear();
      setupW?.close();
      reloadAll("/");
    }], ["Cancel", null, true]], { w: 420 });
  sound("default");
  return W;
}

// Browse for Folder, with the tree of drives and folders Windows 98 shows
// exts (such as [".iso", ".cue"]): the tree also shows those files, and one of them is picked, not a folder
function browseFolder(text, start = "", exts = null) {
  return new Promise((resolve) => {
    let chosen = null;
    const W = dialog(exts ? "Browse" : "Browse for Folder", `<div style="padding:10px 11px 8px">${esc(text)}</div><div class="tree sunken" tabindex="0"></div>`,
      [["OK", () => resolve(chosen), true], ["Cancel", () => resolve(null)]], { w: 320 });
    const prev = W.onClose; W.onClose = () => { prev?.(); resolve(null); };
    const tree = $(".tree", W.body);
    const okBtn = $(".btn.default", W.body); okBtn.disabled = true;
    const select = (n) => { $$(".tn.sel", tree).forEach((x) => x.classList.remove("sel")); n.row.classList.add("sel"); chosen = (exts && !n.file ? "" : n.path) || null; okBtn.disabled = !chosen; };
    const node = (name, path, icon, depth, parentEl, file = false) => {
      const row = el("div", "tn", `<span class="tg${file ? " none" : ""}">${file ? "" : "+"}</span>${img(icon, 16)}<span class="tl">${esc(name)}</span>`);
      row.style.paddingLeft = depth * 19 + 2 + "px";
      const kids = el("div", "kids");
      parentEl.append(row, kids);
      const n = { row, kids, path, depth, file, open: false, loaded: false };
      n.toggle = async (force) => {
        if (file) return;
        const want = force ?? !n.open;
        if (want && !n.loaded) {
          let r;
          try { r = await api("/api/browse", exts ? { path, exts } : { path }); } catch { r = { dirs: [] }; }
          n.loaded = true;
          n.children = r.dirs.map((d) => node(d.name, d.path, d.kind || "folder", depth + 1, kids))
            .concat((r.files || []).map((f) => node(f.name, f.path, "cd", depth + 1, kids, true)));
          if (!n.children.length) $(".tg", row).classList.add("none");
        }
        n.open = want;
        kids.style.display = want ? "" : "none";
        $(".tg", row).textContent = want ? "\u2212" : "+";
      };
      $(".tg", row).onmousedown = (e) => { e.stopPropagation(); n.toggle(); };
      row.onmousedown = () => select(n);
      row.ondblclick = () => (file ? okBtn.click() : n.toggle());
      return n;
    };
    const root = node("My Computer", "", "computer", 0, tree);
    $(".tg", root.row).classList.add("none");
    (async () => {
      await root.toggle(true);
      // open the tree down to where we start
      let n = root;
      const want = start.replace(/\//g, "\\").toLowerCase();
      while (want && n.children) {
        const next = n.children.find((c) => want === c.path.toLowerCase().replace(/\\$/, "") || want.startsWith(c.path.toLowerCase().replace(/\\?$/, "\\")));
        if (!next) break;
        n = next;
        if (want === n.path.toLowerCase().replace(/\\$/, "")) break;
        await n.toggle(true);
      }
      if (n !== root) { select(n); n.row.scrollIntoView({ block: "center" }); }
    })();
  });
}

// Add Game: three pages, with the picture of the Windows 98 Install Program wizard
function addGameWizard(prefill = {}, done) {
  // kind: rd (an old game for Rust-DOS) or pc (a Windows game for this PC); each has its own pages.
  // An old game is one at a time: one CD image (mode disc; its other CDs come along) or its installed folder (mode installed).
  const st = { kind: prefill.kind || (RUSTDOS_OK ? "rd" : "pc"), dir: prefill.dir || "", disc: prefill.disc || "", discs: [], scan: null, name: "", year: "",
    mode: prefill.disc || prefill.drive ? "disc" : "installed", program: "", almanac: true, several: false, pcs: [],
    src: prefill.drive ? "drive" : "file", drive: prefill.drive || "", drives: [] };   // src: the CD from an image file or a drive (drives: this PC's CD drives)   // several, pcs: a folder of several PC games, one a subfolder
  const DISC_EXTS = [".cue", ".iso", ".chd", ".ccd", ".mds", ".nrg", ".toc", ".gdi"];
  const choice = () => (st.kind === "pc" ? "pc" : st.mode === "disc" ? "rdcd" : "rd");
  let page = "kind";
  const hist = [];
  const W = createWindow({ title: "Add Game", icon: "gamesetup", w: 506, h: 372, dialog: true, resizable: false, modal: true });
  W.body.innerHTML = `<div class="wiz"><img class="wizpic" src="${W98}bitmaps/appwiz-5000.png" alt=""><div class="wizpage"></div></div>
    <div class="etched" style="margin:0 11px"></div><div class="btnrow" style="padding-top:11px">${btnHtml("< &Back", "back")}${btnHtml("&Next >", "next default")}<span style="width:6px"></span>${btnHtml("Cancel", "cancel")}</div>`;
  const pg = $(".wizpage", W.body), back = $(".back", W.body), next = $(".next", W.body);
  $(".cancel", W.body).onclick = () => W.close();
  const go = (p) => { hist.push(page); page = p; draw(); };
  const progs = () => (st.kind === "pc" ? st.scan.programs.filter((x) => x.kind !== "dos") : st.scan.programs);
  const kindText = (x) => (x.kind === "win" ? "Windows 98" : x.kind === "modern" ? "newer Windows" : "MS-DOS");
  const nameRows = () => `<div class="kv"><div><u>N</u>ame:</div><input class="field nm" value="${esc(st.name)}"><div><u>Y</u>ear:</div><input class="field yr" value="${esc(st.year)}" style="width:60px"></div>`;
  const progList = (rows) => `<select class="field prog" size="${rows}">${progs().map((x) => `<option value="${esc(x.rel)}" ${x.rel === st.program ? "selected" : ""}>${esc(x.rel)}${st.kind === "rd" ? `  (${kindText(x)})` : ""}</option>`).join("")}</select>`;
  const wireName = () => {
    $(".nm", pg).oninput = (e) => { st.name = e.target.value; };
    $(".yr", pg).oninput = (e) => { st.year = e.target.value; };
    $(".prog", pg).onchange = (e) => { st.program = e.target.value; };
  };
  // Rust-DOS can't start a program for a newer Windows than 98: offer to add it for this PC instead
  const toPC = async (why) => {
    if (!(await ask("Add Game", `${why}<br><br>Add it as a Windows game for this PC instead?`))) return false;
    st.kind = "pc"; st.mode = "native";
    if (!progs().some((x) => x.rel === st.program)) st.program = progs()[0]?.rel || "";
    go("pc");
    return true;
  };
  const draw = () => {
    back.disabled = !hist.length;
    $("span", next).innerHTML = ["finish", "pcmany"].includes(page) ? "Finish" : "<u>N</u>ext &gt;";
    if (page === "kind") {
      const rdOff = RUSTDOS_OK ? "" : "disabled";
      pg.innerHTML = `<p style="margin-top:0">What kind of game are you adding?</p>
        <label class="wizopt"><input type="radio" name="k" value="rdcd" ${choice() === "rdcd" ? "checked" : ""} ${rdOff}><b>An old game for Rust-DOS, from its CD image</b></label>
        <div style="margin:0 0 8px 20px">A .cue, .iso or .chd file, or the CD in this PC's drive. Rust-DOS starts the game's setup from it.</div>
        <label class="wizopt"><input type="radio" name="k" value="rd" ${choice() === "rd" ? "checked" : ""} ${rdOff}><b>An old game for Rust-DOS, installed already</b></label>
        <div style="margin:0 0 8px 20px">A folder with an MS-DOS, Windows 3.1, 95 or 98 game in it.${RUSTDOS_OK ? "" : " Needs Rust-DOS: set its folder in Games Setup, on Folders."}</div>
        <label class="wizopt"><input type="radio" name="k" value="pc" ${choice() === "pc" ? "checked" : ""}><b>A Windows game for this PC</b></label>
        <div style="margin:0 0 0 20px">A newer game, installed on this PC already. It starts on this PC's own Windows, not in Rust-DOS.</div>`;
      $$("input[name=k]", pg).forEach((r) => { r.onchange = () => { st.kind = r.value === "pc" ? "pc" : "rd"; st.mode = r.value === "rdcd" ? "disc" : "installed"; }; });
    } else if (page === "folder" && choice() === "rdcd") {
      const drv = st.drives.length;
      pg.innerHTML = `<p style="margin-top:0">Where is the game's CD?</p>
        <label class="wizopt"><input type="radio" name="src" value="file" ${st.src === "file" ? "checked" : ""}><span><b>A CD image</b>: a .cue, .iso or .chd file</span></label>
        <div style="margin:2px 0 4px 20px"><div class="setpath"><input class="field dir" value="${esc(st.disc)}">${btnHtml("B&rowse...", "br")}</div>
          <div style="margin-top:3px">If the game has more CDs, pick the first: the others in the same folder come along.</div></div>
        <label class="wizopt" style="margin-top:10px"><input type="radio" name="src" value="drive" ${st.src === "drive" ? "checked" : ""} ${drv ? "" : "disabled"}><b>The CD in this PC's drive</b></label>
        <div style="margin:2px 0 0 20px">${drv ? `<select class="field drv" style="width:100%">${st.drives.map((x) => `<option value="${esc(x.path)}" ${x.path === st.drive ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
          <div style="margin-top:3px">Keep it in the drive when you play. A copy-protected disc (SafeDisc, SecuROM) doesn't pass from the drive: it needs a full image of the disc.</div>` : "This PC has no CD drive."}</div>`;
      const pick = (v) => { st.src = v; $(".dir", pg).disabled = $(".br", pg).disabled = v !== "file"; if ($(".drv", pg)) $(".drv", pg).disabled = v !== "drive"; };
      $$("input[name=src]", pg).forEach((r) => { r.onchange = () => pick(r.value); });
      $(".br", pg).onclick = async () => { const p = await browseFolder("Pick the game's CD image.", st.disc, DISC_EXTS); if (p) { st.disc = p; $(".dir", pg).value = p; } };
      $(".dir", pg).oninput = (e) => { st.disc = e.target.value; };
      if ($(".drv", pg)) { st.drive = st.drive || st.drives[0].path; $(".drv", pg).onchange = (e) => { st.drive = e.target.value; }; }
      pick(st.src);
      if (st.src === "file") setTimeout(() => $(".dir", pg).focus(), 0);
    } else if (page === "folder") {
      pg.innerHTML = `<p style="margin-top:0">Type the location of the game's folder, or click Browse.</p>
        <p>${st.kind === "rd" ? "The folder the game is installed in: Rust-DOS uses it as drive C:."
          : "The folder the game is installed in, such as one in Program Files."}</p>
        <p style="margin-top:22px"><u>F</u>older:</p><div class="setpath"><input class="field dir" value="${esc(st.dir)}">${btnHtml("B&rowse...", "br")}</div>` +
        (st.kind === "pc" ? `<label class="wizopt" style="margin-top:12px"><input type="checkbox" class="sev" ${st.several ? "checked" : ""}>It's a folder of several games: look in its subfolders</label>` : "");
      if (st.kind === "pc") $(".sev", pg).onchange = (e) => { st.several = e.target.checked; };
      $(".br", pg).onclick = async () => { const p = await browseFolder("Pick the game's folder.", st.dir); if (p) { st.dir = p; $(".dir", pg).value = p; } };
      $(".dir", pg).oninput = (e) => { st.dir = e.target.value; };
      setTimeout(() => $(".dir", pg).focus(), 0);
    } else if (page === "rd" && st.mode === "disc" && st.src === "drive") {
      const dv = st.drives.find((x) => x.path === st.drive);
      pg.innerHTML = nameRows() + `<p style="margin-top:14px">From the CD in ${esc(dv ? dv.name : st.drive)}.</p>
        <p>Rust-DOS uses the drive as its D:, with the real disc in it: for the setup, and when you play.</p>`;
      $(".nm", pg).oninput = (e) => { st.name = e.target.value; };
      $(".yr", pg).oninput = (e) => { st.year = e.target.value; };
    } else if (page === "rd" && st.mode === "disc") {
      pg.innerHTML = nameRows() + `<div style="margin-top:12px">${st.discs.length === 1 ? "Its CD image:" : `Its ${st.discs.length} CD images:`}</div>
        <div class="sunken" style="height:96px;overflow-y:auto;background:#fff;padding:1px 3px;margin-top:2px">${st.discs.map((x) => `<div>${esc(x)}</div>`).join("")}</div>
        <div style="margin-top:6px">In ${esc(st.scan.dir)}</div>`;
      $(".nm", pg).oninput = (e) => { st.name = e.target.value; };
      $(".yr", pg).oninput = (e) => { st.year = e.target.value; };
    } else if (page === "rd") {
      pg.innerHTML = nameRows() + `<div style="margin-top:12px">The game's program:</div>${progList(7)}`;
      wireName();
    } else if (page === "pcmany") {
      pg.innerHTML = `<p style="margin-top:0">These subfolders have Windows programs. Tick the games to add, and pick each one's program.</p>
        <div class="sunken" style="height:200px;overflow-y:auto;background:#fff;padding:1px">${st.pcs.map((g, i) => `
          <div style="display:flex;align-items:center;gap:4px;padding:1px 2px">
            <input type="checkbox" class="pk" data-i="${i}" ${g.on ? "checked" : ""}>
            <input class="field pn" data-i="${i}" value="${esc(g.name)}" style="flex:1;min-width:0">
            <select class="field pp" data-i="${i}" style="width:150px">${g.programs.map((x) => `<option value="${esc(x.rel)}" ${x.rel === g.program ? "selected" : ""}>${esc(x.rel)}</option>`).join("")}</select></div>`).join("")}</div>`;
      $$(".pk", pg).forEach((x) => { x.onchange = () => { st.pcs[x.dataset.i].on = x.checked; }; });
      $$(".pn", pg).forEach((x) => { x.oninput = () => { st.pcs[x.dataset.i].name = x.value; }; });
      $$(".pp", pg).forEach((x) => { x.onchange = () => { st.pcs[x.dataset.i].program = x.value; }; });
    } else if (page === "pc") {
      pg.innerHTML = nameRows() + `<div style="margin-top:12px">The game's program:</div>${progList(7)}`;
      wireName();
    } else {
      const native = st.kind === "pc";
      const how = st.mode === "disc"
        ? "After Finish, Rust-DOS can start its setup from the CD image right away."
        : native ? `Play starts ${esc(st.program)} on this PC's Windows, in its own folder. The desktop steps aside while it runs. Nothing in the game's folder is changed.`
        : `Rust-DOS starts ${esc(st.program)}, with the game's folder as drive C:. What the game changes goes to Rust-DOS's saves, not into the folder.`;
      pg.innerHTML = `<p>Click Finish to add <b>${esc(st.name)}</b>${st.year ? ` (${esc(st.year)})` : ""} to ${native ? "PC Games" : "CD Games"}.</p><p>${how}</p>` +
        (native ? "" : `<label class="wizopt" style="margin-top:18px"><input type="checkbox" class="alm" ${st.almanac ? "checked" : ""}>Ask almanac.rust-dos.com for the settings it plays best with</label>`);
      if (!native) $(".alm", pg).onchange = (e) => { st.almanac = e.target.checked; };
    }
  };
  back.onclick = () => { page = hist.pop(); draw(); };
  const nameOk = () => {
    if (!st.name.trim()) { msgBox("Add Game", "Give the game a name.", "warn"); return false; }
    if (st.year && !/^\d{4}$/.test(st.year.trim())) { msgBox("Add Game", "The year is four digits, such as 1998.", "warn"); return false; }
    return true;
  };
  next.onclick = async () => {
    if (page === "kind") return go("folder");
    if (page === "folder" && choice() === "rdcd" && st.src === "drive") {
      if (!st.drive) return msgBox("Add Game", "Pick the CD drive.", "warn");
      const dv = st.drives.find((x) => x.path === st.drive);
      const label = (dv?.name || "").replace(/\s*\([A-Z]:\)$/, "");
      const guess = /^(CD-ROM|Local Disk)$/i.test(label) ? "" : label.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
      if (st.scan?.dir !== st.drive) Object.assign(st, { name: guess, year: "" });
      Object.assign(st, { scan: { dir: st.drive }, discs: [], mode: "disc" });
      return go("rd");
    }
    if (page === "folder" && choice() === "rdcd") {
      // one CD image: the game's other CDs in its folder come along (its group); the name comes from the file
      const f = st.disc.trim().replace(/\//g, "\\").replace(/^"(.*)"$/, "$1");
      if (!f) return msgBox("Add Game", "Type the game's CD image, or click Browse.", "warn");
      const ext = (f.match(/\.[^.\\]+$/) || [""])[0].toLowerCase();
      if (!DISC_EXTS.includes(ext)) return msgBox("Add Game", `${esc(f.split("\\").pop())} isn't a CD image. Pick a .cue, .iso or .chd file.`, "warn");
      const cut = f.lastIndexOf("\\");
      const s = await setupCall("/api/scan", { path: f.slice(0, cut), deep: false });
      if (!s) return;
      const file = f.slice(cut + 1).toLowerCase(), stem = file.replace(/\.[^.]+$/, "");
      if (!s.discs.some((x) => x.toLowerCase() === file)) return msgBox("Add Game", `There's no CD image ${esc(f.slice(cut + 1))} in ${esc(s.dir)}.`, "warn");
      const g = (s.groups || []).find((x) => x.discs.some((d) => d.toLowerCase() === file))
        || (s.groups || []).find((x) => x.discs.some((d) => d.toLowerCase().replace(/\.[^.]+$/, "") === stem));
      const discs = g ? g.discs : [s.discs.find((x) => x.toLowerCase() === file)];
      if (st.scan?.dir !== s.dir || st.discs.join() !== discs.join()) Object.assign(st, { name: g?.name || stem, year: g?.year || "" });
      Object.assign(st, { scan: s, discs, mode: "disc" });
      return go("rd");
    }
    if (page === "folder") {
      if (!st.dir.trim()) return msgBox("Add Game", "Type the game's folder, or click Browse.", "warn");
      if (st.kind === "pc" && st.several) {
        const m = await setupCall("/api/scanmany", { path: st.dir.trim() });
        if (!m) return;
        if (!m.games.length) return msgBox("Add Game", "None of that folder's subfolders has a Windows program.", "warn");
        st.pcs = m.games.map((g) => ({ ...g, program: g.programs[0].rel, on: true }));
        return go("pcmany");
      }
      const s = await setupCall("/api/scan", { path: st.dir.trim(), deep: st.kind === "pc" });
      if (!s) return;
      if (st.scan?.dir !== s.dir) Object.assign(st, { name: s.name, year: s.year });
      st.scan = s;
      if (!s.discs.length && !s.programs.length) return msgBox("Add Game", "There are no CD images or programs in that folder.", "warn");
      if (st.kind === "rd" && !s.programs.length) {
        return msgBox("Add Game", "That folder has CD images, not an installed game. Click Back and pick An old game for Rust-DOS, from its CD image.", "warn");
      }
      if (st.kind === "pc") {
        if (!progs().length) {
          return msgBox("Add Game", s.discs.length ? "That folder has CD images, not an installed Windows game. CD images are for Rust-DOS: click Back and pick An old game for Rust-DOS, from its CD image."
            : "There are no Windows programs in that folder, only MS-DOS ones. Those play in Rust-DOS: click Back and pick An old game for Rust-DOS.", "warn");
        }
        st.mode = "native";
        if (!progs().some((x) => x.rel === st.program)) st.program = progs()[0].rel;
        return go("pc");
      }
      if (!s.programs.some((x) => x.rel === st.program)) st.program = s.programs[0]?.rel || "";
      if (s.programs[0]?.kind === "modern") {
        if (await toPC(`${esc(s.programs[0].rel)} is for a newer Windows than Windows 98, so it can't start in Rust-DOS.`)) return;
      }
      st.mode = "installed";
      return go("rd");
    }
    if (page === "rd") {
      if (!nameOk()) return;
      if (st.mode === "installed") {
        if (!st.program) return msgBox("Add Game", "Pick the game's program.", "warn");
        if (st.scan.programs.find((x) => x.rel === st.program)?.kind === "modern") {
          await toPC(`${esc(st.program)} is for a newer Windows than Windows 98, so it can't start in Rust-DOS.`);
          return;
        }
      }
      return go("finish");
    }
    if (page === "pcmany") {
      const pick = st.pcs.filter((g) => g.on).map((g) => ({ ...g, name: g.name.trim() }));
      if (!pick.length) return msgBox("Add Game", "Tick the games to add.", "warn");
      if (pick.some((g) => !g.name)) return msgBox("Add Game", "Give each ticked game a name.", "warn");
      next.disabled = back.disabled = true;
      busy(true);
      const added = [], failed = [];
      for (const [i, g] of pick.entries()) {
        pg.innerHTML = `<p style="margin-top:0">Adding ${esc(g.name)}...</p><p>Game ${i + 1} of ${pick.length}</p>
          <div class="progbar sunken"><div style="width:${Math.round(i / pick.length * 100)}%"></div></div>`;
        try { await api("/api/addgame", { dir: g.dir, name: g.name, year: g.year, mode: "native", program: g.program }); added.push(g.name); }
        catch (e) { failed.push(`${esc(g.name)}: ${esc(e.message).replace(/\n/g, "<br>")}`); }
      }
      busy(false);
      W.close();
      await afterSetupChange();
      const ok = added.length ? `${added.length === 1 ? esc(added[0]) + " is" : added.length + " games are"} in PC Games now.` : "";
      msgBox("Add Game", ok + (failed.length ? (ok ? "<br><br>" : "") + `These weren't added:<br><br>${failed.join("<br><br>")}` : ""), failed.length ? "warn" : "info");
      done?.(await api("/api/setupinfo").catch(() => null));
      return;
    }
    if (page === "pc") {
      if (!nameOk()) return;
      if (!st.program) return msgBox("Add Game", "Pick the game's program.", "warn");
      return go("finish");
    }
    next.disabled = back.disabled = true;
    const r = await setupCall("/api/addgame", { dir: st.scan.dir, name: st.name.trim(), year: st.year.trim(), mode: st.kind === "pc" ? "native" : st.mode, program: st.program, almanac: st.almanac,
      ...(st.mode === "disc" && st.kind === "rd" ? (st.src === "drive" ? { drive: st.drive } : { discs: st.discs }) : {}) });
    next.disabled = back.disabled = false;
    if (!r) return;
    W.close();
    await afterSetupChange();
    if (st.kind === "rd" && st.mode === "disc") {
      if (await ask("Add Game", `${esc(st.name)} is in CD Games now.<br><br>Install it now? Rust-DOS starts its setup from the CD${st.src === "drive" ? " in the drive" : " image"}. If you say No, Start, Programs, CD Games starts it later.<br><br>When the setup is done, close Rust-DOS: the desktop then asks which program starts the game.`)) launch(r.id);
    } else msgBox("Add Game", `${esc(st.name)} is in ${st.kind === "pc" ? "PC Games" : "CD Games"} now.`, "info");
    done?.(await api("/api/setupinfo").catch(() => null));
  };
  W.el.addEventListener("keydown", (e) => { if (e.key === "Escape") W.close(); });
  if (prefill.kind) { hist.push("kind"); page = "folder"; }
  // this PC's CD drives, for a game from the CD in a drive
  api("/api/browse", { path: "" }).then((r) => { st.drives = r.dirs.filter((x) => x.kind === "cd"); if (page === "folder" && WINS.has(W)) draw(); }).catch(() => {});
  draw();
  centre(W);
  return W;
}

async function setProgramDialog(o, done) {
  const r = await setupCall("/api/programs", { file: o.file });
  if (!r) return;
  if (!r.programs.length) return msgBox("Games Setup", `There are no programs in ${esc(o.name)}'s drive C: yet. Play it once to install it.`, "warn");
  let sel = 0;
  const W = dialog(`Set Program`, `<div class="dlgbody">Pick the program that starts ${esc(o.name)}:<div class="listbox sunken" style="height:150px;margin-top:6px">${r.programs.map((x, i) => `<div class="${i ? "" : "sel"}">${esc(x.rel)}</div>`).join("")}</div></div>`,
    [["OK", () => { setupCall("/api/setprogram", { file: o.file, program: r.programs[sel].rel }).then((res) => res && done?.(res)); }, true], ["Cancel"]], { w: 380 });
  $$(".listbox div", W.body).forEach((d, i) => { d.onmousedown = () => { $$(".listbox div", W.body).forEach((x) => x.classList.remove("sel")); d.classList.add("sel"); sel = i; }; });
}

