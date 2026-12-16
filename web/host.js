// Display > Settings > Screen resolution: the desktop at a fixed size (such as 800 by 600), in a
// frame scaled to fit the window or screen, with black bars where the shapes differ. index.html
// loads this instead of app.js when a resolution is picked; the desktop itself is /?framed=1.
"use strict";
(function () {
  const res = window.HOST98;
  document.title = "Windows 98 SE";
  document.body.innerHTML = "";
  Object.assign(document.documentElement.style, { background: "#000", height: "100%", overflow: "hidden" });
  Object.assign(document.body.style, { background: "#000", margin: "0", height: "100%", overflow: "hidden" });
  const f = document.createElement("iframe");
  const resumed = /resumed=1/.test(location.search) ? "&resumed=1" : "";
  f.src = "/?framed=1" + resumed + location.hash;
  Object.assign(f.style, { position: "absolute", border: "0", width: res.w + "px", height: res.h + "px", transformOrigin: "0 0", background: "#000" });
  document.body.appendChild(f);
  const fit = () => {
    const k = Math.min(innerWidth / res.w, innerHeight / res.h);
    f.style.left = Math.round((innerWidth - res.w * k) / 2) + "px";
    f.style.top = Math.round((innerHeight - res.h * k) / 2) + "px";
    f.style.transform = `scale(${k})`;
  };
  fit();
  addEventListener("resize", fit);
  // the keyboard goes to the desktop
  f.onload = () => f.focus();
  addEventListener("mousedown", () => f.focus());
  addEventListener("focus", () => f.focus());
  // what the app tells the page (main.rs evaluates these in the top page) goes on to the desktop
  const to = (name) => (...a) => { try { f.contentWindow[name]?.(...a); } catch {} };
  window.onGamesChanged = to("onGamesChanged");
  window.onPlayFailed = to("onPlayFailed");
})();
