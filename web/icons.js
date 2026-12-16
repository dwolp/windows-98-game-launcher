// Hand-drawn 32x32 icons in a Windows 98-like pixel style (Claude, 2026-12-15).
const ICONS = (() => {
  const s = (body) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" shape-rendering="crispEdges">${body}</svg>`;
  const folderBack = `<path fill="#000" d="M2 7h11l2 2h14v19H2z"/><path fill="#ffff9c" d="M3 8h9l2 2h14v3H3z"/>
    <path fill="#c6c600" d="M3 12h25v15H3z"/>`;
  const folderFront = `<path fill="#000" d="M2 13h28l-2 15H2z"/><path fill="#ffff00" d="M3 14h26l-2 13H3z"/>
    <path fill="#ffff9c" d="M3 14h26v1H3z"/><path fill="#c6c600" d="M3 26h24v1H3z"/>`;
  const folder = s(folderBack + folderFront);
  const win = (inner, bar = "#000080") => s(`<path fill="#000" d="M1 4h30v24H1z"/><path fill="#c0c0c0" d="M2 5h28v22H2z"/>
    <path fill="${bar}" d="M3 6h26v3H3z"/><path fill="#fff" d="M26 6h2v2h-2z"/><path fill="#fff" d="M3 10h26v16H3z"/>${inner}`);
  return {
    folder,
    mygames: s(folderBack + folderFront +
      `<path fill="#000" d="M11 17h10v6H11z"/><path fill="#808080" d="M12 18h8v4h-8z"/><path fill="#c00" d="M13 19h2v2h-2z"/>
       <path fill="#000" d="M17 12h2v6h-2z"/><path fill="#f00" d="M16 10h4v3h-4z"/><path fill="#fff" d="M17 10h1v1h-1z"/>`),
    dos: s(`<path fill="#000" d="M1 4h30v24H1z"/><path fill="#c0c0c0" d="M2 5h28v22H2z"/><path fill="#000080" d="M3 6h26v3H3z"/>
       <path fill="#000" d="M3 10h26v16H3z"/><path fill="#c0c0c0" d="M5 12h1v4H5zM6 12h2v1H6zM6 15h2v1H6zM10 13h1v1h-1zM10 15h1v1h-1zM12 12h1v4h-1z"/>
       <path fill="#c0c0c0" d="M14 15h1v1h-1zM15 14h1v1h-1zM16 13h1v1h-1zM17 12h1v1h-1z"/><path fill="#fff" d="M19 15h3v1h-3z"/>`),
    w3x: win(`<path fill="#008080" d="M5 12h9v6H5z"/><path fill="#fff" d="M6 13h2v1H6z"/><path fill="#808000" d="M16 12h11v2H16zM16 15h8v1h-8zM16 17h10v1H16z"/>
       <path fill="#800080" d="M5 20h22v1H5zM5 22h16v1H5z"/>`, "#000080"),
    w9x: win(`<path fill="#000" d="M9 13h14v11H9z"/><path fill="#ff0" d="M10 14h12v9H10z"/><path fill="#f00" d="M12 16h3v3h-3z"/>
       <path fill="#00f" d="M17 16h3v3h-3z"/><path fill="#080" d="M12 20h8v2h-8z"/>`, "#000080"),
    cd: s(`<circle cx="16" cy="16" r="13" fill="#000"/><circle cx="16" cy="16" r="12" fill="#c0c0c0"/>
       <path fill="#ff80ff" d="M6 10h4v3H6z"/><path fill="#80ffff" d="M21 19h5v3h-5z"/><path fill="#ffff80" d="M8 20h4v3H8z"/><path fill="#fff" d="M19 7h4v3h-4z"/>
       <circle cx="16" cy="16" r="4" fill="#808080"/><circle cx="16" cy="16" r="2" fill="#008080"/>`),
    recycle: s(`<path fill="#000" d="M7 7h18v2H7zM8 9h16l-2 20H10z"/><path fill="#fff" d="M9 10h14l-2 18H11z"/>
       <path fill="#c0c0c0" d="M18 10h5l-2 18h-4z"/><path fill="#808080" d="M12 11h1v16h-1zM16 11h1v16h-1zM20 11h1v16h-1z"/>
       <path fill="#008000" d="M14 15h4v1h-4zM13 16h2v3h-2zM17 16h2v2h-2z"/><path fill="#c0c0c0" d="M8 8h16v1H8z"/>`),
    rustdos: s(`<path fill="#000" d="M3 5h26v18H3z"/><path fill="#c0c0c0" d="M4 6h24v16H4z"/><path fill="#000" d="M6 8h20v12H6z"/>
       <path fill="#b7410e" d="M8 10h3v8H8zM11 10h3v1h-3zM13 11h1v3h-1zM11 14h2v1h-2zM12 15h1v1h-1zM13 16h1v2h-1z"/>
       <path fill="#ffb000" d="M17 10h3v1h-3zM16 11h1v6h-1zM20 11h1v6h-1zM17 17h3v1h-3zM23 10h2v8h-2z"/>
       <path fill="#000" d="M10 23h12v2H10z"/><path fill="#808080" d="M7 25h18v3H7z"/><path fill="#000" d="M6 28h20v1H6z"/>`),
    recent: s(folderBack + folderFront + `<circle cx="16" cy="20" r="6" fill="#000"/><circle cx="16" cy="20" r="5" fill="#fff"/>
       <path fill="#000" d="M16 17h1v4h-1zM16 20h3v1h-3z"/>`),
    programs: s(`<path fill="#000" d="M2 6h20v16H2z"/><path fill="#c0c0c0" d="M3 7h18v14H3z"/><path fill="#000080" d="M4 8h16v2H4z"/>
       <path fill="#000" d="M10 12h20v16H10z"/><path fill="#c0c0c0" d="M11 13h18v14H11z"/><path fill="#000080" d="M12 14h16v2H12z"/><path fill="#fff" d="M12 17h16v9H12z"/>`),
    documents: s(`<path fill="#000" d="M7 3h13l6 6v20H7z"/><path fill="#fff" d="M8 4h11v6h6v18H8z"/><path fill="#808080" d="M20 4l5 5h-5z"/>
       <path fill="#000080" d="M10 13h12v1H10zM10 16h12v1H10zM10 19h12v1H10zM10 22h8v1h-8z"/>`),
    settings: s(`<path fill="#000" d="M3 4h18v14H3z"/><path fill="#c0c0c0" d="M4 5h16v12H4z"/><path fill="#008080" d="M6 7h12v8H6z"/>
       <path fill="#000" d="M18 16h11v12H18z"/><path fill="#ff0" d="M19 17h9v10h-9z"/><path fill="#000" d="M21 19h5v1h-5zM21 22h5v1h-5zM21 25h3v1h-3z"/>`),
    find: s(`<path fill="#000" d="M3 5h16v20H3z"/><path fill="#fff" d="M4 6h14v18H4z"/><path fill="#808080" d="M6 9h10v1H6zM6 12h10v1H6zM6 15h6v1H6z"/>
       <circle cx="20" cy="17" r="6" fill="#000"/><circle cx="20" cy="17" r="4" fill="#80ffff"/><path fill="#fff" d="M18 15h2v1h-2z"/>
       <path fill="#000" d="M24 21l5 5-2 2-5-5z"/><path fill="#808000" d="M25 23l3 3-1 1-3-3z"/>`),
    help: s(`<path fill="#000" d="M5 3h20v26H5z"/><path fill="#008080" d="M6 4h18v24H6z"/><path fill="#004040" d="M6 4h3v24H6z"/>
       <path fill="#ff0" d="M13 9h6v1h-6zM12 10h2v3h-2zM18 10h2v4h-2zM16 14h2v2h-2zM16 19h2v2h-2z"/>`),
    shutdown: s(`<path fill="#000" d="M3 3h26v18H3z"/><path fill="#c0c0c0" d="M4 4h24v16H4z"/><path fill="#000" d="M6 6h20v12H6z"/>
       <path fill="#000080" d="M7 7h18v10H7z"/><path fill="#000" d="M11 21h10v2H11z"/><path fill="#c0c0c0" d="M5 23h22v5H5z"/>
       <path fill="#000" d="M4 28h24v1H4z"/><path fill="#0f0" d="M23 25h2v1h-2z"/>`),
    game: win(`<path fill="#000" d="M8 15h16v8H8z"/><path fill="#808080" d="M9 16h14v6H9z"/><path fill="#000" d="M11 17h1v4h-1zM10 18h3v2h-3z"/>
       <path fill="#f00" d="M19 17h2v2h-2z"/><path fill="#00f" d="M17 19h2v2h-2z"/>`),
    joy: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">
       <path fill="#000" d="M2 10h12v5H2z"/><path fill="#808080" d="M3 11h10v3H3z"/><path fill="#f00" d="M10 12h2v1h-2z"/>
       <path fill="#000" d="M6 4h2v7H6z"/><path fill="#f00" d="M5 1h4v4H5z"/><path fill="#fff" d="M6 2h1v1H6z"/></svg>`,
    close: `<svg viewBox="0 0 8 7" shape-rendering="crispEdges"><path d="M0 0h2v1h1v1h2V1h1V0h2v1H7v1H6v1H5v1h1v1h1v1h1v1H6V6H5V5H3v1H2v1H0V6h1V5h1V4h1V3H2V2H1V1H0z"/></svg>`,
    maxi: `<svg viewBox="0 0 9 9" shape-rendering="crispEdges"><path d="M0 0h9v9H0zM1 2v6h7V2z"/></svg>`,
    restore: `<svg viewBox="0 0 8 8" shape-rendering="crispEdges"><path d="M2 0h6v5H6v3H0V3h2zM3 1v1h4v2h-1V2H2v0zM1 4v3h4V4z"/></svg>`,
    mini: `<svg viewBox="0 0 6 2" shape-rendering="crispEdges"><path d="M0 0h6v2H0z"/></svg>`,
    back: `<svg width="14" height="14" viewBox="0 0 14 14" shape-rendering="crispEdges"><path fill="#008000" d="M6 2h1v3h6v4H7v3H6v-1H5v-1H4V9H3V8H2V6h1V5h1V4h1V3h1z"/></svg>`,
    up: `<svg width="16" height="14" viewBox="0 0 16 14" shape-rendering="crispEdges"><path fill="#000" d="M1 3h5l1 1h8v9H1z"/><path fill="#ff0" d="M2 5h12v7H2z"/>
       <path fill="#000" d="M8 5h1v1h1v1h1v1H9v3H8V8H6V7h1V6h1z"/></svg>`,
  };
})();

const iconFor = (kind) => ICONS[kind] || ICONS.game;
