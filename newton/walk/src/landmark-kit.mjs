// The parts the Walk's landmarks are put together from: walls, roofs, columns, balustrades, quoins, towers, and
// pictures of windows and doors laid on the walls. Used by landmarks.mjs. Everything is given in the building's own
// frame, in feet: u along its main front's depth, v to the left of that, z above a level of its own.
//
// Pure geometry but for the pictures, which need a canvas; without one (Node tests) they are left blank.

/** Where each picture lies on the sheet: [column, row, columns, rows] of 256 px, on a sheet 8 by 8. */
const CELLS = {
  arched: [0, 0, 1, 2], sash: [1, 0, 1, 2], lancet: [2, 0, 1, 2], tracery: [3, 0, 2, 2], round: [5, 0, 1, 2], tudor: [6, 0, 1, 2], strip: [7, 0, 1, 2],
  door: [0, 2, 1, 2], pointdoor: [1, 2, 1, 2], rounddoor: [2, 2, 1, 2], rose: [3, 2, 2, 2], clock: [5, 2, 1, 1], lunette: [6, 2, 2, 1], oculus: [5, 3, 1, 1], louver: [6, 3, 1, 1],
  star: [7, 3, 1, 1], opening: [0, 4, 1, 2], palladian: [1, 4, 2, 2], memorial: [3, 4, 5, 1], relief: [3, 5, 3, 1], glasswall: [6, 5, 2, 1],
  pane: [0, 6, 1, 2], shopglass: [1, 6, 1, 2], shopdoor: [2, 6, 1, 2], steeldoor: [3, 6, 1, 2],
};
const COLS = 8, ROWS = 8, PX = 256;

function sheet(THREE, anisotropy = 8) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas"), g = (c.width = COLS * PX, c.height = ROWS * PX, c.getContext("2d"));
  const DARK = "#27323c", LIT = "#4b5a66", WHITE = "#f2efe6", STONE = "#d6cdb8", LEAD = "#20242a";
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const at = (name, draw) => {
    const [x, y, w, h] = CELLS[name];
    g.save();
    g.beginPath();
    g.rect(x * PX, y * PX, w * PX, h * PX);
    g.clip();
    g.translate(x * PX, y * PX);
    draw(w * PX, h * PX);
    g.restore();
  };
  const pointed = (x0, x1, y0, y1, k = 1) => { // a pointed arch: k is the height of the head over half its width
    const m = (x0 + x1) / 2, s = y0 + ((x1 - x0) / 2) * 1.6 * k;
    g.beginPath();
    g.moveTo(x0, y1); g.lineTo(x0, s);
    g.quadraticCurveTo(x0, y0 + (s - y0) * 0.35, m, y0);
    g.quadraticCurveTo(x1, y0 + (s - y0) * 0.35, x1, s);
    g.lineTo(x1, y1); g.closePath();
  };
  const rounded = (x0, x1, y0, y1) => {
    const r = (x1 - x0) / 2;
    g.beginPath();
    g.moveTo(x0, y1); g.lineTo(x0, y0 + r);
    g.arc((x0 + x1) / 2, y0 + r, r, Math.PI, 0);
    g.lineTo(x1, y1); g.closePath();
  };
  const glass = (w, h) => {
    const s = g.createLinearGradient(0, 0, w, h);
    s.addColorStop(0, LIT); s.addColorStop(0.5, DARK); s.addColorStop(1, "#33414c");
    return s;
  };
  const muntins = (x0, x1, y0, y1, nx, ny, t = 5, color = WHITE) => {
    g.fillStyle = color;
    for (let i = 1; i < nx; i++) g.fillRect(x0 + ((x1 - x0) * i) / nx - t / 2, y0, t, y1 - y0);
    for (let j = 1; j < ny; j++) g.fillRect(x0, y0 + ((y1 - y0) * j) / ny - t / 2, x1 - x0, t);
  };
  // Leaded glass by daylight from outside: dark, with dull color in it.
  const leaded = (x0, x1, y0, y1, step = 17) => {
    const hues = ["#2b3440", "#34303f", "#3b2c30", "#2b3a35", "#3a3a2e", "#27303a"];
    for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
      g.fillStyle = hues[Math.floor(rnd() * hues.length)];
      g.fillRect(x, y, step, step);
    }
    g.strokeStyle = LEAD; g.lineWidth = 1.5;
    for (let q = -h2(y0, y1); q < x1 - x0 + h2(y0, y1); q += step * 1.4) {
      g.beginPath(); g.moveTo(x0 + q, y0); g.lineTo(x0 + q + (y1 - y0) * 0.5, y1); g.stroke();
      g.beginPath(); g.moveTo(x0 + q, y1); g.lineTo(x0 + q + (y1 - y0) * 0.5, y0); g.stroke();
    }
  };
  const h2 = (a, b) => Math.abs(b - a) * 0.5;
  at("arched", (w, h) => {
    rounded(4, w - 4, 4, h); g.fillStyle = WHITE; g.fill();
    rounded(26, w - 26, 26, h - 22); g.save(); g.clip(); g.fillStyle = glass(w, h); g.fillRect(0, 0, w, h);
    const r = (w - 52) / 2, cy = 26 + r;
    muntins(26, w - 26, cy, h - 22, 4, 5, 6);
    g.fillStyle = WHITE; g.fillRect(0, cy - 5, w, 10); g.fillRect(0, (cy + h - 22) / 2 - 6, w, 12);
    g.strokeStyle = WHITE; g.lineWidth = 6;
    g.beginPath(); g.arc(w / 2, cy, r * 0.45, Math.PI, 0); g.stroke();
    for (const a of [0.25, 0.5, 0.75]) { g.beginPath(); g.moveTo(w / 2 - Math.cos(a * Math.PI) * r * 0.45, cy - Math.sin(a * Math.PI) * r * 0.45); g.lineTo(w / 2 - Math.cos(a * Math.PI) * r, cy - Math.sin(a * Math.PI) * r); g.stroke(); }
    g.restore();
  });
  at("sash", (w, h) => {
    g.fillStyle = WHITE; g.fillRect(0, 0, w, h);
    g.fillStyle = glass(w, h); g.fillRect(24, 26, w - 48, h - 58);
    muntins(24, w - 24, 26, h - 32, 3, 4, 6);
    g.fillStyle = WHITE; g.fillRect(20, h / 2 - 10, w - 40, 14);
    g.fillStyle = "#cfc7b4"; g.fillRect(0, h - 24, w, 24);
  });
  at("lancet", (w, h) => {
    pointed(4, w - 4, 4, h); g.fillStyle = STONE; g.fill();
    pointed(36, w - 36, 40, h - 26); g.save(); g.clip(); leaded(0, w, 0, h); g.restore();
    g.fillStyle = STONE; g.fillRect(w / 2 - 6, h * 0.34, 12, h);
    g.strokeStyle = STONE; g.lineWidth = 11;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(w / 2, h * 0.36); g.quadraticCurveTo(w / 2 + s * 6, h * 0.22, w / 2 + s * w * 0.27, h * 0.17); g.stroke(); }
  });
  at("tracery", (w, h) => {
    pointed(4, w - 4, 4, h, 0.8); g.fillStyle = STONE; g.fill();
    pointed(30, w - 30, 34, h - 24, 0.8); g.save(); g.clip(); leaded(0, w, 0, h, 19);
    g.fillStyle = STONE;
    for (const f of [0.25, 0.5, 0.75]) g.fillRect(30 + (w - 60) * f - 6, h * 0.44, 12, h);
    g.strokeStyle = STONE; g.lineWidth = 11;
    for (let i = 0; i < 4; i++) { const x0 = 30 + ((w - 60) * i) / 4, x1 = x0 + (w - 60) / 4; g.beginPath(); g.moveTo(x0, h * 0.5); g.quadraticCurveTo(x0, h * 0.4, (x0 + x1) / 2, h * 0.36); g.quadraticCurveTo(x1, h * 0.4, x1, h * 0.5); g.stroke(); }
    for (const [x, y, r] of [[w / 2, h * 0.2, 46], [w * 0.31, h * 0.31, 32], [w * 0.69, h * 0.31, 32]]) for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(x + Math.cos((k * Math.PI) / 2) * r * 0.45, y + Math.sin((k * Math.PI) / 2) * r * 0.45, r * 0.5, 0, 7); g.stroke(); }
    g.restore();
  });
  at("round", (w, h) => {
    rounded(4, w - 4, 4, h); g.fillStyle = STONE; g.fill();
    rounded(34, w - 34, 34, h - 24); g.save(); g.clip(); leaded(0, w, 0, h); g.restore();
    g.fillStyle = "#6b6257"; g.fillRect(34, h * 0.45, w - 68, 7);
  });
  at("tudor", (w, h) => {
    g.fillStyle = STONE; g.fillRect(0, 0, w, h);
    for (const x of [18, w / 2 + 7]) { g.save(); g.beginPath(); g.rect(x, 20, w / 2 - 25, h - 44); g.clip(); leaded(0, w, 0, h, 15); g.restore(); }
    g.fillStyle = STONE; g.fillRect(0, h * 0.38, w, 14);
  });
  at("strip", (w, h) => {
    g.fillStyle = "#4a4d4e"; g.fillRect(0, 0, w, h);
    g.fillStyle = glass(w, h); g.fillRect(14, 10, w - 28, h - 20);
    muntins(14, w - 14, 10, h - 10, 2, 4, 8, "#4a4d4e");
  });
  const leaves = (w, h, y0, color) => {
    g.fillStyle = color; g.fillRect(34, y0, w - 68, h - y0);
    g.strokeStyle = "rgba(0,0,0,.42)"; g.lineWidth = 5;
    g.beginPath(); g.moveTo(w / 2, y0); g.lineTo(w / 2, h); g.stroke();
    for (const x of [48, w / 2 + 12]) for (const [a, b] of [[0.05, 0.3], [0.36, 0.62], [0.68, 0.95]]) g.strokeRect(x, y0 + (h - y0) * a, w / 2 - 60, (h - y0) * (b - a));
  };
  at("door", (w, h) => {
    g.fillStyle = STONE; g.fillRect(0, 0, w, h);
    g.fillStyle = "#bfb59f"; g.fillRect(0, 0, w, 26); g.fillRect(14, 44, w - 28, 10);
    g.fillStyle = WHITE; g.fillRect(30, 70, w - 60, 66);
    g.fillStyle = glass(w, h); g.fillRect(38, 78, w - 76, 50); muntins(38, w - 38, 78, 128, 4, 1, 5);
    leaves(w, h, 140, "#1f4a4e");
  });
  at("pointdoor", (w, h) => {
    pointed(4, w - 4, 4, h, 0.9); g.fillStyle = STONE; g.fill();
    pointed(22, w - 22, 26, h, 0.9); g.fillStyle = "#a99f8c"; g.fill();
    pointed(34, w - 34, 44, h, 0.9); g.save(); g.clip(); leaded(0, w, 0, h * 0.36); leaves(w, h, h * 0.36, "#5a2f22");
    g.fillStyle = STONE; g.fillRect(0, h * 0.35, w, 12); g.restore();
  });
  at("rounddoor", (w, h) => {
    rounded(4, w - 4, 4, h); g.fillStyle = STONE; g.fill();
    rounded(20, w - 20, 22, h); g.fillStyle = "#a08d77"; g.fill();
    rounded(34, w - 34, 38, h); g.save(); g.clip(); leaded(0, w, 0, h * 0.4); leaves(w, h, h * 0.36, "#5a2f22");
    g.fillStyle = STONE; g.fillRect(0, h * 0.35, w, 12); g.restore();
  });
  at("rose", (w, h) => {
    g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 4, 0, 7); g.fillStyle = STONE; g.fill();
    g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 40, 0, 7); g.save(); g.clip(); leaded(0, w, 0, h, 19);
    g.strokeStyle = STONE; g.lineWidth = 12;
    for (let k = 0; k < 12; k++) { const a = (k * Math.PI) / 6; g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * 50, h / 2 + Math.sin(a) * 50); g.lineTo(w / 2 + Math.cos(a) * w, h / 2 + Math.sin(a) * w); g.stroke(); g.beginPath(); g.arc(w / 2 + Math.cos(a + Math.PI / 12) * w * 0.36, h / 2 + Math.sin(a + Math.PI / 12) * w * 0.36, 34, 0, 7); g.stroke(); }
    g.beginPath(); g.arc(w / 2, h / 2, 50, 0, 7); g.stroke(); g.restore();
  });
  at("clock", (w, h) => {
    g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 3, 0, 7); g.fillStyle = STONE; g.fill();
    g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 28, 0, 7); g.fillStyle = "#1d2b3a"; g.fill();
    g.strokeStyle = "#e9d9a0"; g.lineWidth = 7;
    for (let k = 0; k < 12; k++) { const a = (k * Math.PI) / 6; g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * 74, h / 2 + Math.sin(a) * 74); g.lineTo(w / 2 + Math.cos(a) * 92, h / 2 + Math.sin(a) * 92); g.stroke(); }
    g.lineWidth = 9; g.beginPath(); g.moveTo(w / 2 - 34, h / 2 - 22); g.lineTo(w / 2, h / 2); g.lineTo(w / 2 + 34, h / 2 - 50); g.stroke();
  });
  at("oculus", (w, h) => {
    g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 3, 0, 7); g.fillStyle = STONE; g.fill();
    g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 34, 0, 7); g.save(); g.clip(); leaded(0, w, 0, h); g.restore();
  });
  at("lunette", (w, h) => {
    g.beginPath(); g.arc(w / 2, h, w / 2 - 6, Math.PI, 0); g.closePath(); g.fillStyle = WHITE; g.fill();
    g.beginPath(); g.arc(w / 2, h - 16, w / 2 - 44, Math.PI, 0); g.closePath(); g.save(); g.clip(); g.fillStyle = glass(w, h); g.fillRect(0, 0, w, h);
    g.strokeStyle = WHITE; g.lineWidth = 9;
    for (const a of [0.2, 0.4, 0.6, 0.8]) { g.beginPath(); g.moveTo(w / 2, h - 16); g.lineTo(w / 2 - Math.cos(a * Math.PI) * w, h - 16 - Math.sin(a * Math.PI) * w); g.stroke(); }
    g.beginPath(); g.arc(w / 2, h - 16, w * 0.17, Math.PI, 0); g.stroke(); g.restore();
  });
  at("louver", (w, h) => {
    g.fillStyle = STONE; g.fillRect(0, 0, w, h); g.fillStyle = "#23262a"; g.fillRect(22, 22, w - 44, h - 44);
    g.fillStyle = "#6d6b64"; for (let y = 30; y < h - 30; y += 24) g.fillRect(22, y, w - 44, 11);
  });
  at("star", (w, h) => {
    g.strokeStyle = "#d8b45a"; g.lineWidth = 15; g.lineJoin = "round";
    for (const s of [1, -1]) { g.beginPath(); for (let k = 0; k < 3; k++) { const a = (k * 2 * Math.PI) / 3 - (s * Math.PI) / 2; g[k ? "lineTo" : "moveTo"](w / 2 + Math.cos(a) * 108, h / 2 + Math.sin(a) * 108); } g.closePath(); g.stroke(); }
  });
  at("opening", (w, h) => { // an open arch, seen through to the dark
    rounded(4, w - 4, 4, h); g.fillStyle = WHITE; g.fill();
    rounded(30, w - 30, 32, h); const s = g.createLinearGradient(0, 0, 0, h); s.addColorStop(0, "#39424b"); s.addColorStop(1, "#6f7b85"); g.fillStyle = s; g.fill();
  });
  at("palladian", (w, h) => {
    g.fillStyle = WHITE; g.fillRect(0, h * 0.34, w, h);
    rounded(w * 0.25, w * 0.75, 4, h); g.fill();
    g.save(); rounded(w * 0.29, w * 0.71, 26, h - 22); g.clip(); g.fillStyle = glass(w, h); g.fillRect(0, 0, w, h); muntins(w * 0.29, w * 0.71, h * 0.25, h - 22, 4, 5, 7); g.restore();
    for (const x of [24, w * 0.79]) { g.fillStyle = glass(w, h); g.fillRect(x, h * 0.4, w * 0.21 - 24, h * 0.6 - 24); muntins(x, x + w * 0.21 - 24, h * 0.4, h - 24, 2, 4, 6); }
  });
  at("memorial", (w, h) => {
    g.fillStyle = "#c9bfa8"; g.fillRect(0, 0, w, h); g.fillStyle = "#6d6350"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `600 ${h * 0.5}px Georgia, "Times New Roman", serif`; g.fillText("NEWTON · WAR · MEMORIAL", w / 2, h * 0.53, w * 0.94);
  });
  at("relief", (w, h) => { // a carved pediment group, hinted at
    for (const x of [0.37, 0.63]) { g.fillStyle = "#c3b89f"; g.fillRect(w * x - h * 0.2, h * 0.38, h * 0.4, h * 0.62); g.fillStyle = "#b3a88f"; for (let k = 0; k < 6; k++) g.fillRect(w * x - h * 0.15, h * (0.46 + k * 0.085), h * 0.3, 6); }
    for (const [x, s] of [[0.5, 1], [0.24, 0.8], [0.76, 0.8]]) for (const [d, tone] of [[7, "#a99e85"], [0, "#c9bea6"]]) {
      g.fillStyle = tone;
      g.beginPath(); g.arc(w * x + d, h * (1 - 0.9 * s) + d * 0.6, h * 0.075, 0, 7); g.fill();
      g.beginPath(); g.moveTo(w * x - h * 0.12 + d, h * (1 - 0.74 * s)); g.quadraticCurveTo(w * x + d, h * (1 - 0.88 * s), w * x + h * 0.12 + d, h * (1 - 0.74 * s)); g.lineTo(w * x + h * 0.17 + d, h); g.lineTo(w * x - h * 0.17 + d, h); g.fill();
    }
  });
  at("glasswall", (w, h) => {
    g.fillStyle = "#565a5c"; g.fillRect(0, 0, w, h); g.fillStyle = glass(w, h); g.fillRect(8, 8, w - 16, h - 16); muntins(8, w - 8, 8, h - 8, 6, 2, 10, "#565a5c");
  });
  // ---- for commercial buildings (commerce.mjs) ----
  at("pane", (w, h) => { // one light of a glass wall, pale, to be tinted: sky above, the street below
    g.fillStyle = "#dfe4e6"; g.fillRect(0, 0, w, h);
    const s = g.createLinearGradient(0, 0, 0, h); s.addColorStop(0, "#f2f7fa"); s.addColorStop(0.45, "#cbd7de"); s.addColorStop(0.62, "#a9b8c1"); s.addColorStop(1, "#8d9ca6");
    g.fillStyle = s; g.fillRect(9, 9, w - 18, h - 18);
    g.save(); g.beginPath(); g.rect(9, 9, w - 18, h - 18); g.clip();
    g.fillStyle = "rgba(255,255,255,.2)"; g.beginPath(); g.moveTo(w * 0.1, h); g.lineTo(w * 0.62, 0); g.lineTo(w * 0.9, 0); g.lineTo(w * 0.38, h); g.fill();
    g.fillStyle = "rgba(20,28,34,.16)"; g.fillRect(0, h * 0.78, w, h);
    g.restore();
  });
  const room = (x0, x1, y0, y1) => { // plate glass by day: the sky and the street in it, and a lit shop behind
    const s = g.createLinearGradient(0, y0, 0, y1); s.addColorStop(0, "#9fb0b8"); s.addColorStop(0.3, "#76848b"); s.addColorStop(0.62, "#565f63"); s.addColorStop(1, "#6b6a64");
    g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
    g.fillStyle = s; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    if (y1 - y0 > 120) {
      for (const q of [0.3, 0.72]) { g.fillStyle = "rgba(255,238,200,.55)"; g.beginPath(); g.ellipse(x0 + (x1 - x0) * q, y0 + (y1 - y0) * 0.3, 13, 5, 0, 0, 7); g.fill(); }
      g.fillStyle = "rgba(214,190,150,.28)"; g.fillRect(x0, y0 + (y1 - y0) * 0.6, x1 - x0, (y1 - y0) * 0.4);
    }
    g.fillStyle = "rgba(226,238,246,.2)"; g.beginPath(); g.moveTo(x0, y1); g.lineTo(x0 + (x1 - x0) * 0.5, y0); g.lineTo(x0 + (x1 - x0) * 1.1, y0); g.lineTo(x0 + (x1 - x0) * 0.55, y1); g.fill();
    g.restore();
  };
  at("shopglass", (w, h) => {
    g.fillStyle = "#4a4f52"; g.fillRect(0, 0, w, h);
    room(5, w - 5, 8, h * 0.2); room(5, w - 5, h * 0.2 + 8, h - 40);
    g.fillStyle = "#6a6c6a"; g.fillRect(0, h - 34, w, 34);
  });
  at("shopdoor", (w, h) => {
    g.fillStyle = "#4a4f52"; g.fillRect(0, 0, w, h);
    room(5, w - 5, 8, h * 0.2);
    for (const x of [8, w / 2 + 5]) room(x, x + w / 2 - 13, h * 0.2 + 10, h - 22);
    g.fillStyle = "#c9ced0"; for (const x of [w / 2 - 20, w / 2 + 14]) g.fillRect(x, h * 0.5, 6, h * 0.22);
  });
  at("steeldoor", (w, h) => {
    g.fillStyle = "#5b5f60"; g.fillRect(0, 0, w, h); g.fillStyle = "#8a8f90"; g.fillRect(16, 16, w - 32, h - 16);
    g.fillStyle = "#3b4045"; g.fillRect(w * 0.34, h * 0.14, w * 0.32, h * 0.18); g.fillStyle = "#d2d6d7"; g.fillRect(w - 56, h * 0.52, 18, 8);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

/** Coursed stone: "ashlar" in level courses, "rubble" in broken ones; "buff" is pale brick and "panels" are flat sheets with open
 * joints. A tile is 8 by 8 ft. */
export function stonework(THREE, kind, anisotropy = 8) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas"), g = (c.width = c.height = 512, c.getContext("2d"));
  let n = kind === "ashlar" ? 19 : 31;
  const r = () => ((n = (n * 16807) % 2147483647) / 2147483647);
  g.fillStyle = "#b3ab9d";
  g.fillRect(0, 0, 512, 512);
  const stone = (x, y, w, h) => {
    const v = 208 + r() * 44 - 14, t = r() * 16 - 8;
    g.fillStyle = `rgb(${v + t | 0},${v | 0},${v - t * 0.8 | 0})`;
    for (const at of [x, x - 512]) g.fillRect(at + 1.6, y + 1.6, w - 3.2, h - 3.2);
  };
  if (kind === "buff") {
    for (let i = 0; i < 36; i++) for (let x = i % 2 ? -21 : 0; x < 512; x += 42.67) {
      const v = 226 + r() * 22;
      g.fillStyle = `rgb(${v | 0},${v - 3 | 0},${v - 8 | 0})`;
      g.fillRect(x + 1, i * 14.22 + 1, 40.6, 12.2);
    }
  }
  if (kind === "panels") {
    g.fillStyle = "#f4f4f2"; g.fillRect(0, 0, 512, 512);
    for (const [x, y, v] of [[0, 0, 245], [256, 0, 243], [0, 256, 243], [256, 256, 246]]) { g.fillStyle = `rgb(${v},${v},${v - 1})`; g.fillRect(x + 2, y + 2, 252, 252); }
    g.fillStyle = "#a5a7a6"; for (const q of [0, 256]) { g.fillRect(q, 0, 2.4, 512); g.fillRect(0, q, 512, 2.4); }
  }
  const rows = kind === "buff" || kind === "panels" ? [] : kind === "ashlar" ? [64, 64, 64, 64, 64, 64, 64, 64] : [48, 72, 40, 64, 56, 80, 44, 60, 48];
  let y = 0;
  for (const h of rows) {
    for (let x = -r() * 60; x < 512;) {
      const w = kind === "ashlar" ? 96 + r() * 64 : 44 + r() * 86;
      if (kind !== "ashlar" && r() < 0.3) { stone(x, y, w, h * 0.5); stone(x, y + h * 0.5, w, h * 0.5); } else stone(x, y, w, h);
      x += w;
    }
    y += h;
  }
  for (let k = 0; k < 6000; k++) { g.fillStyle = r() < 0.5 ? "rgba(255,255,255,.07)" : "rgba(40,34,26,.08)"; g.fillRect(r() * 512, r() * 512, 1 + r() * 3, 1 + r() * 2); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  return t;
}

/** The materials a landmark is drawn with, shared by all: `mats` from walls.mjs, plus stone, slate and the pictures. */
export function landmarkMaterials(THREE, mats, shade, anisotropy = 8) {
  const make = map => {
    const m = shade(new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide, map}));
    m.userData.shared = true;
    return m;
  };
  const picture = make(sheet(THREE, anisotropy));
  picture.alphaTest = 0.5;
  picture.polygonOffset = true;
  picture.polygonOffsetFactor = picture.polygonOffsetUnits = -2;
  return {brick: mats.plain("brick"), boards: mats.plain("boards"), shingle: mats.plain("shingle"), stucco: mats.plain("stucco"),
    tan: mats.plain("tan"), ashlar: make(stonework(THREE, "ashlar", anisotropy)), rubble: make(stonework(THREE, "rubble", anisotropy)), buff: make(stonework(THREE, "buff", anisotropy)), panels: make(stonework(THREE, "panels", anisotropy)), plain: mats.trim, slate: mats.roof, flat: mats.flat, picture};
}

const TILE = {brick: [8.1, 10.5], tan: [8.1, 10.5], boards: [8.1, 10.5], shingle: [8.1, 10.5], stucco: [8, 8], ashlar: [8, 8], rubble: [8, 8], buff: [8, 8], panels: [8, 8], plain: [8, 8], slate: [10, 8], flat: [12, 12]};

/**
 * Collects a landmark's faces. origin [x, y] and turn (radians, counter-clockwise from east) place its frame; `level` is
 * the elevation of z = 0, and `foot` is about where the ground lies; `land(x, y)` is the ground itself, where it is known.
 * `finish()` returns the meshes.
 */
export function kit(THREE, {origin, turn, level, foot = 0}, land = null) {
  const cu = Math.cos(turn), su = Math.sin(turn), buckets = new Map(), c = new THREE.Color();
  const world = ([u, v, z]) => [origin[0] + u * cu - v * su, origin[1] + u * su + v * cu, z + level];
  const CLEAR = -999;
  /** The ground at a point of the building's own frame. */
  const ground = (u, v) => (land ? land(origin[0] + u * cu - v * su, origin[1] + u * su + v * cu) - level : foot);
  let base = CLEAR; // z of the foot of the wall being drawn, for the shade there; CLEAR for whatever does not stand on the ground
  function put(mat, pts, uvs, color) {
    if (!buckets.has(mat)) buckets.set(mat, {pos: [], uv: [], col: [], wb: []});
    const b = buckets.get(mat);
    c.set(color);
    pts.forEach((p, k) => {
      const [x, y, z] = world(p);
      b.pos.push(x, z, -y); b.uv.push(uvs[k][0], uvs[k][1]); b.col.push(c.r, c.g, c.b); b.wb.push(base === CLEAR ? base : (land ? land(x, y) : base + level) - 1.5);
    });
  }
  /** A flat face through 3D points, counter-clockwise from outside; uv from the distance along its level line and up its slope. */
  function face(mat, color, pts) {
    let n = [0, 0, 0];
    for (let k = 0; k < pts.length; k++) {
      const [a, b] = [pts[k], pts[(k + 1) % pts.length]];
      n = [n[0] + (a[1] - b[1]) * (a[2] + b[2]), n[1] + (a[2] - b[2]) * (a[0] + b[0]), n[2] + (a[0] - b[0]) * (a[1] + b[1])];
    }
    const l = Math.hypot(...n) || 1, h = Math.hypot(n[0], n[1]);
    n = n.map(v => v / l);
    const e = h / l > 0.02 ? [-n[1] / (h / l), n[0] / (h / l), 0] : [1, 0, 0]; // level, along the face
    const f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]]; // up the face
    const [tu, tv] = TILE[mat] || [8, 8], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const flat = pts.map(p => new THREE.Vector2(dot(p, e), dot(p, f)));
    for (const t of pts.length === 3 ? [[0, 1, 2]] : THREE.ShapeUtils.triangulateShape(flat, [])) put(mat, t.map(i => pts[i]), t.map(i => [flat[i].x / tu, flat[i].y / tv]), color);
  }
  /** An upright wall from a to b ([u, v] each), its outside to the right; z1b is its top at b when that differs. */
  function wall(mat, color, a, b, z0, z1, z1b = z1) {
    base = z0 < foot ? foot : CLEAR;
    face(mat, color, [[...a, z0], [...b, z0], [...b, z1b], [...a, z1]].filter((p, k, q) => k === 0 || Math.hypot(p[0] - q[k - 1][0], p[1] - q[k - 1][1], p[2] - q[k - 1][2]) > 0.01));
    base = CLEAR;
  }
  /** An upright face over the line a to b with an uneven foot and top: rows of [feet along, foot, top]. */
  function upright(mat, color, a, b, rows) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, P = (s, z) => [a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l, z], pts = [];
    const add = p => { const q = pts.at(-1); if (!q || Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 0.02) pts.push(p); };
    base = rows[0][1] < foot ? foot : CLEAR;
    for (const [s, z] of rows) add(P(s, z));
    for (const [s, , z] of [...rows].reverse()) add(P(s, z));
    if (pts.length > 2) face(mat, color, pts);
    base = CLEAR;
  }
  /** A board or coping along the sloping top of a wall, from s0 at height h0 to s1 at h1, `deep` out and `thick` high. */
  function rake(mat, color, a, b, s0, h0, s1, h1, deep, thick) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, e = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [e[1], -e[0]], P = (s, o, z) => [a[0] + e[0] * s + n[0] * o, a[1] + e[1] * s + n[1] * o, z];
    const A = [P(s0, deep, h0 - thick), P(s1, deep, h1 - thick), P(s1, deep, h1 + 0.15), P(s0, deep, h0 + 0.15)], B = [P(s0, -0.3, h0 - thick), P(s1, -0.3, h1 - thick), P(s1, -0.3, h1 + 0.15), P(s0, -0.3, h0 + 0.15)];
    face(mat, color, A);
    face(mat, color, [A[3], A[2], B[2], B[3]]);
    face(mat, color, [B[0], B[1], A[1], A[0]]);
  }
  /** Walls round a ring of [u, v], counter-clockwise. */
  const walls = (mat, color, ring, z0, z1) => ring.forEach((p, k) => wall(mat, color, p, ring[(k + 1) % ring.length], z0, z1));
  const rect = (u0, v0, u1, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  function box(mat, color, u0, v0, u1, v1, z0, z1) {
    const r = rect(Math.min(u0, u1), Math.min(v0, v1), Math.max(u0, u1), Math.max(v0, v1));
    walls(mat, color, r, z0, z1);
    face(mat, color, r.map(p => [...p, z1]));
    face(mat, color, [...r].reverse().map(p => [...p, z0]));
  }
  /** A box lying along a wall line: s0 to s1 along a to b, o0 to o1 out from it. */
  function along(mat, color, a, b, s0, s1, o0, o1, z0, z1) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, e = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [e[1], -e[0]];
    const P = (s, o) => [a[0] + e[0] * s + n[0] * o, a[1] + e[1] * s + n[1] * o], r = [P(s0, o1), P(s1, o1), P(s1, o0), P(s0, o0)];
    walls(mat, color, r, z0, z1);
    face(mat, color, r.map(p => [...p, z1]));
    face(mat, color, [...r].reverse().map(p => [...p, z0]));
  }
  /** A square timber from point p to point q, w thick. */
  function beam(mat, color, p, q, w) {
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], h = Math.hypot(d[0], d[1]), l = Math.hypot(h, d[2]) || 1;
    const e = h > 0.01 ? [-d[1] / h, d[0] / h, 0] : [1, 0, 0], f = [(d[1] * e[2] - d[2] * e[1]) / l, (d[2] * e[0] - d[0] * e[2]) / l, (d[0] * e[1] - d[1] * e[0]) / l];
    const P = (o, i, j) => o.map((c, k) => c + (e[k] * i + f[k] * j) * w / 2), ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    ring.forEach(([i, j], k) => { const [m, n] = ring[(k + 1) % 4]; face(mat, color, [P(p, i, j), P(p, m, n), P(q, m, n), P(q, i, j)]); });
  }
  /** A picture from the sheet on the wall line a to b: its middle s ft along, its foot at z, w wide and h high. */
  function picture(name, a, b, s, z, w, h, out = 0.12, color = "#ffffff") {
    const cell = CELLS[name], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, e = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [e[1], -e[0]];
    const P = (t, y) => [a[0] + e[0] * t + n[0] * out, a[1] + e[1] * t + n[1] * out, y];
    const x0 = cell[0] / COLS + 0.0008, x1 = (cell[0] + cell[2]) / COLS - 0.0008, y1 = 1 - cell[1] / ROWS - 0.001, y0 = 1 - (cell[1] + cell[3]) / ROWS + 0.001;
    const Q = [P(s - w / 2, z), P(s + w / 2, z), P(s + w / 2, z + h), P(s - w / 2, z + h)], T = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    for (const t of [[0, 1, 2], [0, 2, 3]]) put("picture", t.map(i => Q[i]), t.map(i => T[i]), color);
  }
  /** A row of the same picture, n of them evenly from s0 to s1 along the wall. */
  const row = (name, a, b, s0, s1, n, z, w, h, out, color) => {
    for (let k = 0; k < n; k++) picture(name, a, b, n === 1 ? (s0 + s1) / 2 : s0 + ((s1 - s0) * k) / (n - 1), z, w, h, out, color);
  };
  /** A regular prism of n sides round (u, v); r1 is its radius at the top, 0 for a point. */
  function prism(mat, color, u, v, r0, z0, z1, n = 8, r1 = r0, turn8 = Math.PI / n) {
    const P = (k, r, z) => [u + r * Math.cos(turn8 + (k * 2 * Math.PI) / n), v + r * Math.sin(turn8 + (k * 2 * Math.PI) / n), z];
    for (let k = 0; k < n; k++) face(mat, color, r1 > 0.02 ? [P(k, r0, z0), P(k + 1, r0, z0), P(k + 1, r1, z1), P(k, r1, z1)] : [P(k, r0, z0), P(k + 1, r0, z0), [u, v, z1]]);
    if (r1 > 0.02) face(mat, color, Array.from({length: n}, (_, k) => P(k, r1, z1)));
  }
  function dome(mat, color, u, v, r, z0, h, n = 12) {
    for (let k = 0; k < 5; k++) {
      const a = (k * Math.PI) / 10, b = ((k + 1) * Math.PI) / 10;
      prism(mat, color, u, v, r * Math.cos(a), z0 + h * Math.sin(a), z0 + h * Math.sin(b), n, k === 4 ? 0 : r * Math.cos(b));
    }
  }
  /** A classical column with a square base and capital. */
  function column(color, u, v, r, z0, z1) {
    box("plain", color, u - r * 1.35, v - r * 1.35, u + r * 1.35, v + r * 1.35, z0, z0 + r * 0.7);
    prism("plain", color, u, v, r * 1.2, z0 + r * 0.7, z0 + r * 1.2, 14);
    prism("plain", color, u, v, r, z0 + r * 1.2, z1 - r * 1.2, 14, r * 0.86);
    prism("plain", color, u, v, r * 0.9, z1 - r * 1.2, z1 - r * 0.6, 14, r * 1.2);
    box("plain", color, u - r * 1.3, v - r * 1.3, u + r * 1.3, v + r * 1.3, z1 - r * 0.6, z1);
  }
  /** A balustrade on a line: posts, rails and balusters. */
  function balustrade(color, a, b, z, h = 3.2, out = 0) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(l / 9));
    along("plain", color, a, b, 0, l, out - 0.45, out + 0.45, z, z + h * 0.2);
    along("plain", color, a, b, 0, l, out - 0.5, out + 0.5, z + h * 0.82, z + h);
    for (let k = 0; k <= n; k++) along("plain", color, a, b, Math.max(0, (l * k) / n - 0.7), Math.min(l, (l * k) / n + 0.7), out - 0.5, out + 0.5, z, z + h);
    for (let k = 0; k < n; k++) for (let j = 1; j < 7; j++) along("plain", color, a, b, (l * (k + j / 7)) / n - 0.2, (l * (k + j / 7)) / n + 0.2, out - 0.2, out + 0.2, z + h * 0.2, z + h * 0.82);
  }
  /** Quoins up the corner where the wall line a to b ends, on that wall. */
  function quoins(color, a, b, z0, z1, end = 1) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let z = z0, k = 0; z + 1.1 <= z1; z += 1.25, k++) { const w = k % 2 ? 2.4 : 1.5; along("plain", color, a, b, end > 0 ? l - w : -0.12, end > 0 ? l + 0.12 : w, -0.1, 0.13, z, z + 1.1); }
  }
  /** A gabled roof over a rectangle, its ridge along u or v; the ends are open. `over` is the eave's overhang. */
  function gable(mat, color, u0, v0, u1, v1, eave, ridge, axis = "u", over = 1) {
    if (axis === "u") {
      const m = (v0 + v1) / 2, k = (ridge - eave) / ((v1 - v0) / 2), z = eave - k * over;
      face(mat, color, [[u0, v0 - over, z], [u1, v0 - over, z], [u1, m, ridge], [u0, m, ridge]]);
      face(mat, color, [[u1, v1 + over, z], [u0, v1 + over, z], [u0, m, ridge], [u1, m, ridge]]);
    } else {
      const m = (u0 + u1) / 2, k = (ridge - eave) / ((u1 - u0) / 2), z = eave - k * over;
      face(mat, color, [[u1 + over, v0, z], [u1 + over, v1, z], [m, v1, ridge], [m, v0, ridge]]);
      face(mat, color, [[u0 - over, v1, z], [u0 - over, v0, z], [m, v0, ridge], [m, v1, ridge]]);
    }
  }
  /** A hipped roof over a rectangle: h0 and h1 are how far the ridge stands in from its two ends along u. */
  function hip(mat, color, u0, v0, u1, v1, eave, ridge, h0, h1) {
    const m = (v0 + v1) / 2, A = [u0 + h0, m, ridge], B = [u1 - h1, m, ridge];
    face(mat, color, [[u0, v0, eave], [u1, v0, eave], B, A]);
    face(mat, color, [[u1, v1, eave], [u0, v1, eave], A, B]);
    face(mat, color, [[u1, v0, eave], [u1, v1, eave], B]);
    face(mat, color, [[u0, v1, eave], [u0, v0, eave], A]);
  }
  /** A triangular pediment on the wall line a to b, standing `deep` out: the tympanum and its raking cornice. */
  function pediment(mat, color, trim, a, b, z, h, deep = 1) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), e = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [e[1], -e[0]], P = (s, o, y) => [a[0] + e[0] * s + n[0] * o, a[1] + e[1] * s + n[1] * o, y];
    face(mat, color, [P(0, 0, z), P(l, 0, z), P(l / 2, 0, z + h)]);
    along("plain", trim, a, b, -deep, l + deep, -0.2, deep, z - 0.9, z);
    const t = 1.1;
    for (const [s0, s1] of [[-deep, l / 2], [l + deep, l / 2]]) {
      const z0 = z - (deep * h) / (l / 2), F = [P(s0, deep, z0), P(s1, deep, z + h), P(s1, deep, z + h + t), P(s0, deep, z0 + t)], B = [P(s0, 0, z0), P(s1, 0, z + h), P(s1, 0, z + h + t), P(s0, 0, z0 + t)];
      const turned = s0 > s1, q = f => (turned ? [...f].reverse() : f);
      face("plain", trim, q(F));
      face("plain", trim, q([B[0], B[1], F[1], F[0]]));
      face("plain", trim, q([F[3], F[2], B[2], B[3]]));
    }
  }
  /** A name on the wall line a to b: its middle s ft along at height z, on a board w by h (lettering.mjs). */
  const labels = [];
  function sign(a, b, s, z, w, h, text, fg, out = 0.3) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, e = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [e[1], -e[0]];
    const [X, Y, H] = world([a[0] + e[0] * s + n[0] * out, a[1] + e[1] * s + n[1] * out, z]);
    labels.push({X, Y, H, nx: n[0] * cu - n[1] * su, ny: n[0] * su + n[1] * cu, w, h, text, fg, face: 1});
  }
  function finish(name) {
    const out = [];
    for (const [mat, b] of buckets) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(b.uv, 2));
      g.setAttribute("color", new THREE.Float32BufferAttribute(b.col, 3));
      g.setAttribute("wallBase", new THREE.Float32BufferAttribute(b.wb, 1));
      g.computeVertexNormals();
      g.computeBoundingSphere();
      out.push({mat, geometry: g, name: name + " " + mat});
    }
    return out;
  }
  return {ground, labels, sign, put, face, wall, upright, rake, walls, rect, box, along, beam, picture, row, prism, dome, column, balustrade, quoins, gable, hip, pediment, finish};
}
