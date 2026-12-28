// A flat canvas map for the simple pages: pan, zoom, pinch, keyboard, a scale bar and picking.
// Coordinates are local feet on the Newton grid, x east and y north (data/newton/README.md).
// Paths are from the repository root; this file sits in newton/home/.
const ROOT = new URL("../../", import.meta.url).href;

export async function getJSON(path) {
  const res = await fetch(ROOT + path);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf[0] !== 0x1f || buf[1] !== 0x8b) return JSON.parse(new TextDecoder().decode(buf));
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
}

export const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
export const fmt = n => Number(n).toLocaleString("en-US");
export const title = s => String(s).toLowerCase().replace(/(^|[\s\-/(])([a-z])/g, (m, a, b) => a + b.toUpperCase());

/** A Path2D in feet from flat rings or lines in tenths of a foot. */
export function pathOf(parts, close = true, path = new Path2D()) {
  for (const l of parts) {
    path.moveTo(l[0] / 10, l[1] / 10);
    for (let k = 2; k < l.length; k += 2) path.lineTo(l[k] / 10, l[k + 1] / 10);
    if (close) path.closePath();
  }
  return path;
}

/** Even-odd test of a point in feet against flat rings in tenths. */
export function inside(x, y, rings) {
  let hit = false;
  x *= 10;
  y *= 10;
  for (const r of rings)
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
      if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) hit = !hit;
  return hit;
}

export function boxOf(parts) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const l of parts)
    for (let k = 0; k < l.length; k += 2) {
      a = Math.min(a, l[k]); c = Math.max(c, l[k]);
      b = Math.min(b, l[k + 1]); d = Math.max(d, l[k + 1]);
    }
  return [a / 10, b / 10, c / 10, d / 10];
}

export const TOWN = [-16722, -19700, 13945, 11212];

/**
 * createMap({canvas, draw, pick, moved}) -> map
 *   draw(ctx, map)  paint in feet; the transform is set, and map.px(n) gives n screen pixels in feet
 *   over(ctx, map)  paint labels and marks in screen pixels; map.screen(x, y) places them
 *   pick(x, y, map) a click or Enter, in feet
 *   moved(map)      after the view settles, for a link or an image request
 */
export function createMap({canvas, draw, over, pick, moved, inset = () => [0, 0, 0, 0]}) {
  const ctx = canvas.getContext("2d");
  const map = {x: 0, y: 0, k: 0.02, width: 1, height: 1, canvas};
  let queued = false, timer = 0;
  map.px = n => n / map.k;
  map.screen = (x, y) => [(x - map.x) * map.k + map.width / 2, map.height / 2 - (y - map.y) * map.k];
  map.world = (sx, sy) => [map.x + (sx - map.width / 2) / map.k, map.y - (sy - map.height / 2) / map.k];
  map.bounds = () => [...map.world(0, map.height), ...map.world(map.width, 0)];
  map.redraw = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const r = Math.min(devicePixelRatio || 1, 2);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(map.k * r, 0, 0, -map.k * r, (map.width / 2 - map.x * map.k) * r, (map.height / 2 + map.y * map.k) * r);
      draw(ctx, map);
      ctx.setTransform(r, 0, 0, r, 0, 0);
      if (over) over(ctx, map);
      scaleBar(ctx, map);
    });
  };
  const settle = () => {
    map.redraw();
    clearTimeout(timer);
    timer = setTimeout(() => moved && moved(map), 220);
  };
  map.resize = () => {
    const r = Math.min(devicePixelRatio || 1, 2);
    map.width = canvas.clientWidth || 1;
    map.height = canvas.clientHeight || 1;
    canvas.width = Math.round(map.width * r);
    canvas.height = Math.round(map.height * r);
    settle();
  };
  map.fit = (box, most = 0.6) => {
    const [t, r, b, l] = inset();
    const w = Math.max(60, map.width - l - r), h = Math.max(60, map.height - t - b);
    map.k = Math.min(most, 0.94 * Math.min(w / Math.max(1, box[2] - box[0]), h / Math.max(1, box[3] - box[1])));
    map.x = (box[0] + box[2]) / 2 - (l - r) / 2 / map.k;
    map.y = (box[1] + box[3]) / 2 + (t - b) / 2 / map.k;
    settle();
  };
  map.zoom = (f, sx = map.width / 2, sy = map.height / 2) => {
    const [wx, wy] = map.world(sx, sy);
    map.k = Math.min(2, Math.max(0.008, map.k * f));
    map.x = wx - (sx - map.width / 2) / map.k;
    map.y = wy + (sy - map.height / 2) / map.k;
    settle();
  };
  map.pan = (dx, dy) => {
    map.x -= dx / map.k;
    map.y += dy / map.k;
    settle();
  };
  const at = e => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const fingers = new Map();
  let travelled = 0;
  canvas.addEventListener("pointerdown", e => {
    canvas.setPointerCapture(e.pointerId);
    if (!fingers.size) travelled = 0;
    fingers.set(e.pointerId, at(e));
  });
  canvas.addEventListener("pointermove", e => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const now = at(e);
    if (fingers.size === 1) map.pan(now[0] - was[0], now[1] - was[1]);
    else {
      const other = [...fingers].find(([id]) => id !== e.pointerId)[1];
      const d0 = Math.hypot(was[0] - other[0], was[1] - other[1]), d1 = Math.hypot(now[0] - other[0], now[1] - other[1]);
      if (d0 > 0 && d1 > 0) map.zoom(d1 / d0, (now[0] + other[0]) / 2, (now[1] + other[1]) / 2);
      map.pan((now[0] - was[0]) / 2, (now[1] - was[1]) / 2);
    }
    travelled += Math.hypot(now[0] - was[0], now[1] - was[1]);
    fingers.set(e.pointerId, now);
  });
  const lift = e => {
    const p = fingers.get(e.pointerId);
    fingers.delete(e.pointerId);
    if (e.type === "pointerup" && p && !fingers.size && travelled < 6 && pick) pick(...map.world(...p), map);
  };
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    map.zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), ...at(e));
  }, {passive: false});
  canvas.addEventListener("dblclick", e => map.zoom(2, ...at(e)));
  canvas.addEventListener("keydown", e => {
    const step = {ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80]}[e.key];
    if (step) map.pan(...step);
    else if (e.key === "+" || e.key === "=") map.zoom(1.4);
    else if (e.key === "-") map.zoom(1 / 1.4);
    else if (e.key === "Home") map.fit(TOWN);
    else if (e.key === "Enter" && pick) pick(map.x, map.y, map);
    else return;
    e.preventDefault();
  });
  new ResizeObserver(map.resize).observe(canvas);
  for (const [id, f] of [["plus", () => map.zoom(1.6)], ["minus", () => map.zoom(1 / 1.6)], ["fit", () => map.fit(TOWN)]])
    document.getElementById(id)?.addEventListener("click", f);
  map.resize();
  return map;
}

function scaleBar(ctx, map) {
  const el = document.getElementById("scale");
  if (!el) return;
  const want = 90 / map.k, steps = [50, 100, 200, 500, 1000, 2640, 5280, 10560];
  const ft = steps.filter(s => s <= want).pop() || 20;
  el.style.width = ft * map.k + "px";
  el.textContent = ft >= 2640 ? ft / 5280 + (ft === 2640 ? " mile" : ft === 5280 ? " mile" : " miles") : fmt(ft) + " ft";
}

/** Halo text in screen pixels. */
export function label(ctx, text, x, y, {size = 13, weight = 600, color = "#15302a", halo = "#ffffffd9"} = {}) {
  ctx.font = `${weight} ${size}px ${getComputedStyle(document.body).fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = 4;
  ctx.strokeStyle = halo;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/** The base everything shares: town line, water, streets and village names. */
export async function base() {
  const [boundary, streets, ponds, river, places] = await Promise.all([
    getJSON("data/newton/osm/boundary.json.gz"), getJSON("data/newton/osm/streets.json.gz"), getJSON("data/newton/city/ponds.json.gz"),
    getJSON("data/newton/city/charles-river.json.gz"), getJSON("data/newton/osm/places.json")]);
  const major = new Path2D(), minor = new Path2D(), names = new Map();
  for (const f of streets.features) {
    if (f.kind !== "line") continue;
    const big = /^(motorway|trunk|primary|secondary)(_link)?$/.test(f.tags.highway);
    if (f.tags.highway !== "service") pathOf(f.g, false, big ? major : minor);
    if (f.tags.name) names.set(f.tags.name, [...(names.get(f.tags.name) || []), ...f.g]);
  }
  const water = pathOf([...ponds.features, ...river.features].flatMap(f => f.g));
  return {town: pathOf(boundary.features[0].g), townRings: boundary.features[0].g, water, major, minor, names,
    villages: places.places.slice(0, 13).map(p => ({key: p.key, name: p.name, x: p.point[0] / 10, y: p.point[1] / 10}))};
}

export function villageNames(ctx, map, b, options) {
  if (map.k < 0.012) return;
  for (const v of b.villages) label(ctx, v.name.replace(/^Newton (Upper|Lower) /, "$1 "), ...map.screen(v.x, v.y), options);
}

/**
 * A search box over streets and addresses. go(result) gets {name, box} or {name, x, y, loc}.
 * Addresses load the first time the box is used.
 */
export function searchBox({input, list, names, go}) {
  let addresses = null, found = [], at = -1;
  const norm = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\bstreet\b/g, "st").replace(/\bavenue\b/g, "ave")
    .replace(/\broad\b/g, "rd").replace(/\bdrive\b/g, "dr").replace(/\bterrace\b/g, "ter").replace(/\bcircle\b/g, "cir")
    .replace(/\blane\b/g, "ln").replace(/\bplace\b/g, "pl").replace(/\bparkway\b/g, "pkwy").replace(/\s+/g, " ").trim();
  const streets = [...names].map(([name, g]) => ({name, key: norm(name), box: boxOf(g), g}));
  const load = async () => {
    if (addresses) return;
    addresses = [];
    const d = await getJSON("data/newton/walk/feel/addresses.json.gz");
    addresses = d.addresses.map(([name, x, y, loc]) => ({name, key: norm(name), loc, x: x / 10, y: y / 10}));
    show();
  };
  const choose = r => {
    if (!r) return;
    input.value = r.name;
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    go(r);
  };
  const show = () => {
    const q = norm(input.value);
    at = -1;
    found = q.length < 2 ? [] : (/^\d/.test(q) ? addresses || [] : streets)
      .filter(s => s.key.startsWith(q) || s.key.includes(" " + q)).sort((a, b) => a.key.length - b.key.length || (a.key < b.key ? -1 : 1)).slice(0, 7);
    list.innerHTML = found.map((r, i) => `<li role="option" id="opt${i}" aria-selected="false">${esc(r.name)}</li>`).join("");
    list.hidden = !found.length;
    input.setAttribute("aria-expanded", String(!!found.length));
  };
  input.addEventListener("focus", () => load().catch(() => {}));
  input.addEventListener("input", show);
  input.addEventListener("blur", () => setTimeout(() => (list.hidden = true), 150));
  input.addEventListener("keydown", e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      at = (at + (e.key === "ArrowDown" ? 1 : -1) + found.length) % (found.length || 1);
      [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === at)));
      input.setAttribute("aria-activedescendant", "opt" + at);
      e.preventDefault();
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(found[Math.max(0, at)]);
    } else if (e.key === "Escape") list.hidden = true;
  });
  list.addEventListener("pointerdown", e => {
    const i = [...list.children].indexOf(e.target.closest("li"));
    if (i >= 0) choose(found[i]);
  });
}
