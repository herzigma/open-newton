// Pure helpers for the Newton Walk: terrain, tiles, the address bar and point lookups.
// No DOM and no three.js, so Node tests can load them directly.

export const TILE_FT = 1000;
export const EYE_FT = 5.5;
export const SLAB_FT = 1.5;

const cellId = (i, j) => (i + 512) * 1024 + (j + 512);

/** Distance from a point to the nearest edge of a flat ring. */
function toRing(x, y, r) {
  let best = Infinity;
  for (let k = 0; k < r.length; k += 2) {
    const ax = r[k], ay = r[k + 1], dx = r[(k + 2) % r.length] - ax, dy = r[(k + 3) % r.length] - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y));
  }
  return best;
}

/** The height at (u, v) in a square of a mesh split from its north-west to its south-east post. */
const split = (sw, se, nw, ne, u, v) => (u + v <= 1 ? sw + u * (se - sw) + v * (nw - sw) : ne + (1 - u) * (nw - ne) + (1 - v) * (se - ne));

/**
 * data/newton/walk/ground/grades.json.gz (newton_walk/grades.py) as the Walk reads it: the squares of fine ground
 * around the Pike, the tracks and the bridges, and the bridge decks that lie over it. Heights in feet.
 */
export function gradesTable(json) {
  const cells = new Map(), decks = [], under = new Map();
  for (const [i, j, d] of json.cells) {
    const side = Math.round(Math.sqrt(d.length)), v = new Float32Array(d.length);
    for (let k = 0, row = 0, z = 0; k < d.length; k++) {
      if (k % side === 0) z = row += d[k];
      else z += d[k];
      v[k] = z / 10;
    }
    cells.set(cellId(i, j), {n: side - 1, v});
  }
  for (const d of json.decks) {
    const posts = new Map(d.posts.map(([i, j, z]) => [i * 65536 + j, z / 10])), box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let k = 0; k < d.ring.length; k += 2) {
      box[0] = Math.min(box[0], d.ring[k] / 10); box[2] = Math.max(box[2], d.ring[k] / 10);
      box[1] = Math.min(box[1], d.ring[k + 1] / 10); box[3] = Math.max(box[3], d.ring[k + 1] / 10);
    }
    const deck = {...d, posts, box};
    /** The deck's surface at a point on it or a few feet beside it. */
    deck.height = (x, y) => {
      const fx = x / json.post_ft, fy = y / json.post_ft, i = Math.floor(fx), j = Math.floor(fy), at = (a, b) => posts.get(a * 65536 + b);
      return split(at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1), fx - i, fy - j);
    };
    decks.push(deck);
    for (let i = Math.floor(box[0] / json.cell_ft); i <= Math.floor(box[2] / json.cell_ft); i++)
      for (let j = Math.floor(box[1] / json.cell_ft); j <= Math.floor(box[3] / json.cell_ft); j++) {
        const id = cellId(i, j);
        if (!under.has(id)) under.set(id, []);
        under.get(id).push(deck);
      }
  }
  return {cells, decks, under, cell: json.cell_ft, over: new Map(json.over.map(([row, z]) => [row, z / 10])), above: json.over, walls: json.walls, abutments: json.abutments || [], tracks: json.tracks};
}

/**
 * A terrain sampler over data/newton/layers/terrain.json, with the fine squares and bridge decks of `grades`
 * (gradesTable) where it has them. Heights in feet NAVD88.
 */
export function terrain(json, grades = null) {
  const g = json.grid;
  const rows = json.values.length, cols = json.values[0].length;
  const v = new Float32Array(rows * cols);
  json.values.forEach((row, r) => row.forEach((x, c) => (v[r * cols + c] = x / 10)));
  const at = (c, r) => v[Math.min(rows - 1, Math.max(0, r)) * cols + Math.min(cols - 1, Math.max(0, c))];
  const fineCell = (x, y) => grades && grades.cells.get(cellId(Math.floor(x / grades.cell), Math.floor(y / grades.cell)));
  function inCell({n, v}, x, y) {
    const fx = (x / grades.cell - Math.floor(x / grades.cell)) * n, fy = (y / grades.cell - Math.floor(y / grades.cell)) * n;
    const i = Math.min(n - 1, Math.floor(fx)), j = Math.min(n - 1, Math.floor(fy)), k = j * (n + 1) + i;
    return split(v[k], v[k + 1], v[k + n + 1], v[k + n + 2], fx - i, fy - j);
  }
  /** Ground height at a point in local feet, bilinear between grid posts, clamped at the edge. */
  function height(x, y) {
    const cell = fineCell(x, y);
    if (cell) return inCell(cell, x, y);
    const fc = (x - g.west) / g.step, fr = (g.north - y) / g.step;
    const c = Math.floor(fc), r = Math.floor(fr), tc = fc - c, tr = fr - r;
    const a = at(c, r), b = at(c + 1, r), d = at(c, r + 1), e = at(c + 1, r + 1);
    return a * (1 - tc) * (1 - tr) + b * tc * (1 - tr) + d * (1 - tc) * tr + e * tc * tr;
  }
  /**
   * Height of the drawn ground mesh at a point: each 125 ft cell is two triangles split from its
   * north-west to its south-east post, as groundMesh and viewer/terrain.js cut it. Overlays and the walker use this,
   * so they sit exactly on the drawn surface.
   */
  function surface(x, y) {
    const cell = fineCell(x, y);
    if (cell) return inCell(cell, x, y);
    const fc = (x - g.west) / g.step, fs = (y - g.north) / g.step;
    const c = Math.floor(fc), s = Math.floor(fs);
    const u = fc - c, w = fs - s;
    const r = -s; // the post row of the cell's south edge, counted south from the north edge
    const za = at(c, r), zb = at(c + 1, r), zc = at(c, r - 1), zd = at(c + 1, r - 1);
    return u + w <= 1 ? za + u * (zb - za) + w * (zc - za) : zd + (1 - u) * (zc - zd) + (1 - w) * (zb - zd);
  }
  // The ground mesh needs a few feet to step up from the foot of a wall to its top. That slot lies behind the face, out of
  // sight from below; from above bridges.mjs covers it with a strip level with the top, which is what one stands on there.
  const LEDGE = 9, REACH = 17, faces = new Map();
  for (const w of grades ? grades.walls : []) for (let k = 0; k + 7 < w.length; k += 4) {
    const [ax, ay, , a1, bx, by, , b1] = w.slice(k, k + 8).map(v => v / 10), len = Math.hypot(bx - ax, by - ay);
    if (len < 0.5) continue;
    const f = {ax, ay, ux: (bx - ax) / len, uy: (by - ay) / len, len, a1, b1};
    for (let i = Math.floor((Math.min(ax, bx) - REACH) / 50); i <= Math.floor((Math.max(ax, bx) + REACH) / 50); i++)
      for (let j = Math.floor((Math.min(ay, by) - REACH) / 50); j <= Math.floor((Math.max(ay, by) + REACH) / 50); j++) {
        const id = cellId(i, j);
        faces.has(id) ? faces.get(id).push(f) : faces.set(id, [f]);
      }
  }
  /** The level behind the top of a retaining wall at a point up to 17 ft behind its face; -Infinity anywhere else. */
  function ledge(x, y) {
    let best = -Infinity;
    for (const f of faces.get(cellId(Math.floor(x / 50), Math.floor(y / 50))) || []) {
      const t = (x - f.ax) * f.ux + (y - f.ay) * f.uy, off = (y - f.ay) * f.ux - (x - f.ax) * f.uy; // high ground on the left
      if (t < -0.5 || t > f.len + 0.5 || off < 0 || off > REACH) continue;
      const top = f.a1 + (f.b1 - f.a1) * Math.max(0, Math.min(1, t / f.len));
      let wide = LEDGE, far = -Infinity;
      for (let o = LEDGE; o <= REACH; o += 2) {
        const z = surface(f.ax + f.ux * t - f.uy * o, f.ay + f.uy * t + f.ux * o);
        if (z > far) (far = z), (wide = o);
        if (z > top - 1) break;
      }
      if (off < wide && far > top - 5) best = Math.max(best, top + (far - top) * (off / wide));
    }
    return best;
  }
  /** What one stands on away from a bridge: the ground, or the level behind a wall's top. */
  const stand = (x, y) => (faces.size ? Math.max(surface(x, y), ledge(x, y)) : surface(x, y));
  const bounds = {west: g.west, north: g.north, east: g.west + (cols - 1) * g.step, south: g.north - (rows - 1) * g.step};
  /** Posts to a side of the 125 ft square that holds a point: 1, or more where the ground is fine. */
  const divisions = (x, y) => fineCell(x, y)?.n || 1;
  /** The bridge deck over (or under) a point, the highest where two cross; null where there is none. */
  function deckAt(x, y) {
    const list = grades && grades.under.get(cellId(Math.floor(x / grades.cell), Math.floor(y / grades.cell)));
    let best = null;
    if (list) for (const d of list) {
      if (x < d.box[0] || x > d.box[2] || y < d.box[1] || y > d.box[3] || !inRings(x * 10, y * 10, [d.ring])) continue;
      const z = d.height(x, y);
      if (z === z && (!best || z > best.z)) best = {deck: d, z};
    }
    return best;
  }
  /**
   * The height underfoot for something that stood at height `was` a moment ago. A bridge puts two surfaces over one
   * point: whoever comes along the street stays up on the deck, and whoever comes along the Pike passes below. To start
   * on one of them, `was` is Infinity for the deck and -Infinity for the ground.
   */
  function follow(x, y, was = -Infinity) {
    const z = stand(x, y), d = deckAt(x, y);
    if (!d) {
      // Just over the edge of a deck, by a mapped line that is a few feet out: still on it.
      const near = was - z > 4 && was < Infinity && deckBeside(x, y, 14, true), up = near ? near.height(x, y) : NaN;
      return Math.abs(up - was) < 3 ? up : z;
    }
    if (was === Infinity || (was === -Infinity && d.deck.hidden)) return d.z; // hidden: no mapped way says it is a bridge
    return was - z > d.z - was ? d.z : z;
  }
  /**
   * The height at which something starts at (x, y) on a street line (flat feet): it is followed in from the nearest point
   * of the line that is clear of every bridge. `bridge`: the line is mapped as one, for when no such point is near.
   */
  function enter(pts, x, y, bridge = false) {
    if (!deckAt(x, y)) return stand(x, y);
    const walk = [];
    let near = 0, best = Infinity;
    for (let k = 0; k + 3 < pts.length; k += 2) {
      const dx = pts[k + 2] - pts[k], dy = pts[k + 3] - pts[k + 1], n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 6));
      for (let i = 0; i < n; i++) walk.push([pts[k] + (dx * i) / n, pts[k + 1] + (dy * i) / n]);
    }
    walk.forEach(([a, b], k) => {
      const d = Math.hypot(a - x, b - y);
      if (d < best) (best = d), (near = k);
    });
    for (let d = 1; d < 50; d++)
      for (const side of [1, -1]) {
        const from = walk[near + side * d];
        if (!from || deckAt(...from)) continue;
        let z = stand(...from);
        for (let k = near + side * d; k !== near; k -= side) z = follow(...walk[k], z);
        return follow(x, y, z);
      }
    // All of it is over or under a bridge. Where the ground steps along it like a wall, it runs on top: the last few feet
    // of the street past the part that is mapped as the bridge.
    walk.push([pts[pts.length - 2], pts[pts.length - 1]]);
    const steps = walk.slice(Math.max(0, near - 10), near + 11).map(p => stand(...p)).some((z, k, g) => k && Math.abs(z - g[k - 1]) > 2.5);
    return follow(x, y, bridge || steps ? Infinity : -Infinity);
  }
  /** The street bridge a point is on, or within `reach` ft of the edge of; null away from one. */
  function deckBeside(x, y, reach = 8, any = false) {
    let best = null, near = reach;
    if (grades) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
      for (const d of grades.under.get(cellId(Math.floor((x + i * reach) / grades.cell), Math.floor((y + j * reach) / grades.cell))) || []) {
        if ((!any && d.kind !== "road") || x < d.box[0] - reach || x > d.box[2] + reach || y < d.box[1] - reach || y > d.box[3] + reach) continue;
        const gap = inRings(x * 10, y * 10, [d.ring]) ? 0 : toRing(x * 10, y * 10, d.ring) / 10;
        if (gap <= near) (best = d), (near = gap - 1e-9);
      }
    return best;
  }
  /** Street level: the deck on or right beside a street bridge, else the ground. For what stands beside a street. */
  function street(x, y) {
    const z = stand(x, y), d = deckBeside(x, y), up = d ? d.height(x, y) : NaN;
    return up - z > 4 ? up : z;
  }
  return {height, surface, ledge, divisions, deckAt, deckBeside, follow, enter, street, decks: grades ? grades.decks : [], over: grades ? grades.over : new Map(),
    walls: grades ? grades.walls : [], abutments: grades ? grades.abutments : [], above: grades ? grades.above : [], step: g.step, west: g.west, north: g.north, bounds, min: json.min_ft, max: json.max_ft};
}

export const tileOf = (x, y) => [Math.floor(x / TILE_FT), Math.floor(y / TILE_FT)];
export const tileKey = (i, j) => i + "_" + j;

/** Tiles whose square comes within r feet of (x, y), nearest first. */
export function tilesNear(x, y, r) {
  const out = [];
  const [i0, j0] = tileOf(x - r, y - r), [i1, j1] = tileOf(x + r, y + r);
  for (let i = i0; i <= i1; i++)
    for (let j = j0; j <= j1; j++) {
      const dx = Math.max(i * TILE_FT - x, 0, x - (i + 1) * TILE_FT);
      const dy = Math.max(j * TILE_FT - y, 0, y - (j + 1) * TILE_FT);
      const d = Math.hypot(dx, dy);
      if (d <= r) out.push({i, j, key: tileKey(i, j), d});
    }
  return out.sort((a, b) => a.d - b.d || a.i - b.i || a.j - b.j);
}

const MODES = ["illustrated", "geometry"];

/** The JSON in a .gz response. Some hosts unzip a .gz on the way out, so look at the bytes, not the name. */
export async function gzJSON(res) {
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf[0] !== 0x1f || buf[1] !== 0x8b) return JSON.parse(new TextDecoder().decode(buf));
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
}

/** A spot to face from the nearest street, from the parcel map's and atlas's "Open in the Walk" links:
 * #to=x,y in local feet. Returns {x, y} or null. */
export function readTarget(hash) {
  const m = /^#?to=(-?[\d.]+),(-?[\d.]+)$/.exec(String(hash || ""));
  if (!m) return null;
  const x = Number(m[1]), y = Number(m[2]);
  return Number.isFinite(x) && Number.isFinite(y) ? {x, y} : null;
}

/** View state from location.search and location.hash. Hash: #east,north,heading in local feet and degrees. */
export function readState(search, hash, places, start = {place: "newton-centre", heading_deg: 0}) {
  const q = new URLSearchParams(String(search || "").replace(/^\?/, ""));
  const mode = MODES.includes(q.get("mode")) ? q.get("mode") : "illustrated";
  const city = q.get("city") !== "0";
  const parts = String(hash || "").replace(/^#/, "").split(",").map(Number);
  const first = places.find(p => p.key === start.place) || places[0];
  let view = {x: first.point[0] / 10, y: first.point[1] / 10, heading: start.heading_deg || 0, place: first.key};
  const named = places.find(p => "#" + p.key === hash);
  const target = readTarget(hash);
  if (named) view = {x: named.point[0] / 10, y: named.point[1] / 10, heading: 0, place: named.key};
  // Load around the spot; the start moves to the nearest street once the streets are in.
  else if (target) view = {x: target.x, y: target.y, heading: 0, place: null};
  else if (parts.length >= 2 && parts.slice(0, 2).every(Number.isFinite)) {
    view = {x: parts[0], y: parts[1], heading: Number.isFinite(parts[2]) ? ((parts[2] % 360) + 360) % 360 : 0, place: null};
  }
  const hour = q.get("hour") === null || !(Number(q.get("hour")) >= 0 && Number(q.get("hour")) < 72) ? null : Number(q.get("hour"));
  return {mode, city, hour, ...view};
}

/** The address for a view: query keeps the mode and the City switch, the hash keeps position and heading. */
export function writeState(s) {
  const q = new URLSearchParams();
  if (s.mode !== "illustrated") q.set("mode", s.mode);
  if (!s.city) q.set("city", "0");
  if (Number.isFinite(s.hour)) q.set("hour", s.hour);
  // --- light.mjs: keep a chosen light look in the link ---
  if (s.light && s.light !== "springAfterRain") q.set("light", s.light);
  // --- end light.mjs ---
  // --- movement.mjs [gauntlet feel r4]: keep the pace and the Rooftops view in the link ---
  if (s.pace && s.pace !== 1) q.set("pace", s.pace);
  if (s.view === "roof") q.set("view", "roof");
  // --- end movement.mjs ---
  const qs = q.toString();
  const h = ((Math.round(s.heading) % 360) + 360) % 360;
  return (qs ? "?" + qs : "") + "#" + s.x.toFixed(1) + "," + s.y.toFixed(1) + "," + h;
}

/** Even-odd point in rings given as flat [x0, y0, x1, y1, ...] lists. */
export function inRings(x, y, rings) {
  let inside = false;
  for (const r of rings)
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  return inside;
}

/** Parcels of a walk tile that hold a point in tenths of a foot. A parcel cut at tile edges is one entry. */
export function parcelsAt(tile, x10, y10) {
  return tile.p.filter(p => p[3].some(poly => inRings(x10, y10, poly)));
}

/**
 * source_row -> {ft, base} from data/newton/walk/heights.json.gz: the roof above the ground it was measured from,
 * and that ground's elevation. Rows with no height are not in the file.
 */
export function heightTable(json) {
  return new Map(json.rows.map(([row, tenths, base, guess]) => [row, {ft: tenths / 10, base: base / 10, ...(guess && {guess: true})}]));
}

/** Bucket features into walk tiles by bounding box. Each feature is {g: rings or lines in tenths, ...}. */
export function bucket(features, into, layer) {
  for (const f of features) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const lines = typeof f.g[0] === "number" ? [f.g] : f.g;
    for (const l of lines)
      for (let k = 0; k < l.length; k += 2) {
        if (l[k] < x0) x0 = l[k];
        if (l[k] > x1) x1 = l[k];
        if (l[k + 1] < y0) y0 = l[k + 1];
        if (l[k + 1] > y1) y1 = l[k + 1];
      }
    const [i0, j0] = tileOf(x0 / 10, y0 / 10), [i1, j1] = tileOf(x1 / 10, y1 / 10);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const k = tileKey(i, j);
        if (!into.has(k)) into.set(k, []);
        into.get(k).push({layer, f});
      }
  }
  return into;
}

/** Index of the building a triangle belongs to, from the first triangle of each building. */
export function rangeIndex(starts, tri) {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= tri) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Median and 95th percentile of a list of frame times in milliseconds. */
export function frameStats(times) {
  if (!times.length) return {frames: 0, median: null, p95: null};
  const s = [...times].sort((a, b) => a - b);
  const q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return {frames: s.length, median: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2)};
}

/**
 * Whether a walker of radius r at (x, y) in feet touches a structure. `structures` are records with
 * `bbox` [x0, y0, x1, y1] in feet and `rings` as polygons of flat rings in tenths of a foot.
 */
export function blocked(x, y, r, structures) {
  const x10 = x * 10, y10 = y * 10, r10 = r * 10;
  for (const s of structures) {
    const b = s.bbox;
    if (x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r) continue;
    for (const poly of s.rings) {
      if (inRings(x10, y10, poly)) return s;
      for (const ring of poly)
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const ax = ring[j], ay = ring[j + 1], dx = ring[i] - ax, dy = ring[i + 1] - ay;
          const t = Math.max(0, Math.min(1, ((x10 - ax) * dx + (y10 - ay) * dy) / (dx * dx + dy * dy || 1)));
          if (Math.hypot(ax + t * dx - x10, ay + t * dy - y10) < r10) return s;
        }
    }
  }
  return null;
}

/** Move from (x, y) by (dx, dy), sliding along a structure instead of entering it. */
export function step(x, y, dx, dy, r, structures) {
  if (blocked(x, y, r, structures)) return [x + dx, y + dy]; // already inside one: let the walker out
  if (!blocked(x + dx, y + dy, r, structures)) return [x + dx, y + dy];
  if (!blocked(x + dx, y, r, structures)) return [x + dx, y];
  if (!blocked(x, y + dy, r, structures)) return [x, y + dy];
  return [x, y];
}
