// The desktop (/?framed=1) in a frame, which index.html uses in two cases:
//  - in the app (NATIVE98): under a Windows 98 title bar that stands in for Windows' own (main.rs builds the
//    window without one): Minimize, Maximize/Restore, Close, drag it, double-click it; with Windows 98's
//    window border while it isn't maximized; nothing of it in full screen.
//  - with a resolution picked in Display > Settings (such as 800 by 600): the frame is that size, scaled to
//    fit, with black bars where the shapes differ.
"use strict";
(function () {
  const res = window.HOST98;             // null: the frame fills the space
  const app = !!window.NATIVE98;
  document.title = "Windows 98 Game Launcher";
  document.body.innerHTML = "";
  Object.assign(document.documentElement.style, { background: "#000", height: "100%", overflow: "hidden" });
  Object.assign(document.body.style, { background: "#000", margin: "0", height: "100%", overflow: "hidden" });

  // the window: border, title bar, and the space for the desktop
  const shell = document.createElement("div");
  shell.className = "appwin active" + (app ? " app" : "");
  const GL = {
    min: [[4, 9, 6, 2]],
    max: [[3, 2, 9, 2], [3, 4, 1, 7], [11, 4, 1, 7], [3, 10, 9, 1]],
    restore: [[5, 1, 6, 2], [5, 3, 1, 1], [10, 3, 1, 4], [9, 6, 1, 1], [2, 4, 6, 2], [2, 6, 1, 4], [7, 6, 1, 4], [2, 9, 6, 1]],
    close: [[4, 3, 2, 1], [10, 3, 2, 1], [5, 4, 2, 1], [9, 4, 2, 1], [6, 5, 4, 1], [7, 6, 2, 1], [6, 7, 4, 1], [5, 8, 2, 1], [9, 8, 2, 1], [4, 9, 2, 1], [10, 9, 2, 1]],
  };
  // drawn at twice Windows 98's size (the bar is as tall as Windows 11's), so every line stays sharp
  const glyph = (k) => `<svg class="gl" width="32" height="28" viewBox="0 0 16 14" shape-rendering="crispEdges">${GL[k].map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`).join("")}</svg>`;
  shell.innerHTML = (app ? `<div class="titlebar"><img src="win98/icons/user-105-32.ico" width="24" height="24" alt="" draggable="false"><span class="tt">Windows 98 Game Launcher</span>
      <button class="btn cbtn mn" tabindex="-1" title="Minimize">${glyph("min")}</button><button class="btn cbtn mx" tabindex="-1" title="Maximize">${glyph("max")}</button>
      <button class="btn cbtn close" tabindex="-1" title="Close">${glyph("close")}</button></div>` : "") + `<div class="apparea"></div>`;
  document.body.appendChild(shell);
  const area = shell.querySelector(".apparea");

  const f = document.createElement("iframe");
  const resumed = /resumed=1/.test(location.search) ? "&resumed=1" : "";
  f.src = "/?framed=1" + resumed + location.hash;
  Object.assign(f.style, { position: "absolute", border: "0", background: "#000", left: "0", top: "0" });
  area.appendChild(f);
  // Windows 98's 1-pixel checkerboards (scrollbars, a pressed taskbar button) stay sharp only when a desktop
  // pixel is a whole number of screen pixels; otherwise the page draws them plain gray (class "nodither")
  let kNow = 1;
  const dither = () => {
    const eff = kNow * devicePixelRatio;
    try { f.contentDocument?.documentElement.classList.toggle("nodither", Math.abs(eff - Math.round(eff)) > 0.02); } catch {}
  };
  f.addEventListener("load", dither);
  const fit = () => {
    if (!res) { Object.assign(f.style, { width: "100%", height: "100%", transform: "" }); kNow = 1; dither(); return; }
    const W = area.clientWidth, H = area.clientHeight;
    const k = Math.min(W / res.w, H / res.h);
    kNow = k; dither();
    Object.assign(f.style, { width: res.w + "px", height: res.h + "px", transformOrigin: "0 0", transform: `scale(${k})`,
      left: Math.round((W - res.w * k) / 2) + "px", top: Math.round((H - res.h * k) / 2) + "px" });
  };
  new ResizeObserver(fit).observe(area);
  fit();

  if (app) {
    // what the buttons and the bar ask of the window (main.rs does it)
    const win = (action) => fetch("/api/window", { method: "POST", headers: { "Content-Type": "application/json", "X-Token": window.TOKEN },
      body: JSON.stringify({ action }) }).catch(() => {});
    const bar = shell.querySelector(".titlebar");
    const mx = shell.querySelector(".mx");
    // maximized: Restore, and no border; full screen: no bar or border at all
    window.onWinState = (s) => {
      shell.classList.toggle("max", !!s.max);
      shell.classList.toggle("full", !!s.full);
      mx.innerHTML = glyph(s.max ? "restore" : "max");
      mx.title = s.max ? "Restore" : "Maximize";
    };
    fetch("/api/winstate").then((r) => r.json()).then(window.onWinState).catch(() => {});
    for (const b of shell.querySelectorAll(".cbtn")) b.onmousedown = (e) => e.stopPropagation();
    shell.querySelector(".mn").onclick = () => win("min");
    mx.onclick = () => win("max");
    shell.querySelector(".close").onclick = () => win("close");
    // a press on the bar moves the window (Windows does it, snapping included); a double-click maximizes or restores
    bar.onmousedown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      win(e.detail === 2 ? "max" : "drag");
    };
    // the bar is blue while the app (or the desktop in it) has the keyboard, grey when another program has
    const active = () => setTimeout(() => shell.classList.toggle("active", document.hasFocus()), 0);
    addEventListener("focus", active);
    addEventListener("blur", active);
    setInterval(active, 1000);
  }

  // the keyboard goes to the desktop
  f.onload = () => f.focus();
  area.addEventListener("mousedown", () => f.focus());
  addEventListener("focus", () => f.focus());
  // what the app tells the page (main.rs evaluates these in the top page) goes on to the desktop
  const to = (name) => (...a) => { try { f.contentWindow[name]?.(...a); } catch {} };
  window.onGamesChanged = to("onGamesChanged");
  window.onPlayFailed = to("onPlayFailed");
})();
