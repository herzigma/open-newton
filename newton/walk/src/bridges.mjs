// The city's bridges: what stands under and beside each measured deck.
//
// A deck's outline and surface are measured (USGS LiDAR, newton_lidar/decks.py), and so is the ground below it. What it
// is built of comes from the public bridge inventories where they list it (newton_walk/bridges.py): steel beams or
// concrete ones, a box, a frame, arches or a truss, the number of spans, and the depth of the beams from the clear height
// under them. The parapets, railings and abutments, the shapes of these parts, and everything under a bridge with no
// record are illustration, and follow what the bridge carries. Piers stand only clear of the roads and tracks below.
// The paved top near the walker is laid by ground.mjs in the street's own materials; here is a plain one for further off.
//
// Interface: createBridges(ctx) -> {stats()}; bridgeMeshes(THREE, terrain, cover) -> Group, where
// cover(x, y) names what is on the ground at a point: "grass", "road" or "walk".

import {clipRing} from "./drape.mjs";
import {inRings} from "./geo.mjs";
import {grid} from "./life-streets.mjs";

const LABEL = "shapes of the beams, arches, trusses, parapets, railings, abutments and piers of bridges on measured decks, and the finish of measured retaining walls";
const LOOK = {
  // depth: ft from the surface to the bottom of the beams. slab: ft of concrete over them. beams: ft between beams.
  road: {depth: 4.6, slab: 1.2, beams: 8, side: "parapet", steel: 0x55665c},
  fast: {depth: 5.2, slab: 1.2, beams: 8.5, side: "barrier", steel: 0x6d6f6c},
  rail: {depth: 4.2, slab: 0.9, beams: 7, side: "girder", steel: 0x3d4a44},
  path: {depth: 1.8, slab: 0.5, beams: 4, side: "railing", steel: 0x5a4a3a},
};
const BEHIND = {grass: 0x58653a, road: 0x4b4d51, walk: 0xd2ccc0}, LIFT = {grass: 0.3, road: 0.04, walk: 0.4};
const CONCRETE = 0xb8b2a5, SHADE = 0x9f998d, TOP = {road: 0x5b5d61, fast: 0x5b5d61, rail: 0x77726b, path: 0x9a8f7e, walk: 0xb7b1a4};
const STEEL = 0x55665c, CAST = 0xa39d91, TIMBER = 0x6b5a48;
const DROP = 2.2;    // ft a deck must stand over the ground beside it to have a side at all
const PIECE = 8;     // ft between readings along an edge

/** How to draw a deck: LOOK for what it carries, changed to what the inventories say it is built of. */
export function design(deck) {
  const look = {...LOOK[deck.kind], form: "beams"}, r = deck.record;
  if (!r || deck.arches) return look;
  const steel = /steel/i.test(r.of), wood = /wood/i.test(r.of);
  look.steel = steel ? (deck.kind === "path" ? look.steel : STEEL) : wood ? TIMBER : CAST;
  if (/^Arch - Deck/.test(r.type)) Object.assign(look, {form: "arch", depth: 2.4});
  else if (/^Frame/.test(r.type)) Object.assign(look, {form: "frame", depth: 2.8, least: 2.4});
  else if (/^Box Beam/.test(r.type)) Object.assign(look, {form: "box", depth: 3.2, least: 2.4});
  else if (/^Slab/.test(r.type)) Object.assign(look, {form: "box", depth: 1.8});
  else if (/^Truss - Thru/.test(r.type)) Object.assign(look, {form: "beams", over: "truss", depth: deck.kind === "path" ? 1.6 : 2.4});
  else if (/^Arch - Thru/.test(r.type)) Object.assign(look, {form: "beams", over: "arch", depth: 2.2});
  if (r.depth) look.depth = Math.max(r.depth, look.least || look.slab + 0.6);
  return look;
}

/** The openings under an arched or framed bridge along its middle line: [[from, to], ...] in feet from the deck's middle.
 * As many as are on record and as long, centred on the drop below the deck. `gap(t)` is that drop. */
export function openings(from, to, gap, spans = 1, longest = 0, pier = 5) {
  let most = 0;
  for (let t = from; t <= to; t += 2) most = Math.max(most, gap(t) || 0);
  if (most < 3) return [];
  let a = Infinity, b = -Infinity;
  for (let t = from; t <= to; t += 1) if (gap(t) > most / 2) (a = Math.min(a, t)), (b = Math.max(b, t));
  // No wider than the drop: the bank under the rest of a long span belongs to the ground.
  const all = Math.min(to - from - 4, Math.max(6, b - a), longest ? spans * longest + (spans - 1) * pier : Infinity), one = (all - (spans - 1) * pier) / spans;
  if (one < 3) return [];
  const start = Math.max(from + 2, Math.min(to - 2 - all, (a + b) / 2 - all / 2));
  return Array.from({length: spans}, (_, k) => [start + k * (one + pier), start + k * (one + pier) + one]);
}

/** A flat ring in tenths as [x, y] points in feet, counter-clockwise. */
function points(ring) {
  const p = [];
  let area = 0;
  for (let k = 0; k < ring.length; k += 2) p.push([ring[k] / 10, ring[k + 1] / 10]);
  p.forEach(([x, y], k) => {
    const [a, b] = p[(k + 1) % p.length];
    area += x * b - a * y;
  });
  return area < 0 ? p.reverse() : p;
}

/** The stretches [from, to] of the line p + t·u inside a polygon of points, in order. */
export function chords(poly, x, y, ux, uy) {
  const t = [];
  for (let k = 0; k < poly.length; k++) {
    const [ax, ay] = poly[k], [bx, by] = poly[(k + 1) % poly.length];
    const sa = (ax - x) * uy - (ay - y) * ux, sb = (bx - x) * uy - (by - y) * ux;
    if (sa > 0 === sb > 0) continue;
    const f = sa / (sa - sb);
    t.push((ax + (bx - ax) * f - x) * ux + (ay + (by - ay) * f - y) * uy);
  }
  t.sort((a, b) => a - b);
  const out = [];
  for (let k = 0; k + 1 < t.length; k += 2) out.push([t[k], t[k + 1]]);
  return out;
}

/** Granite blocks in level courses: four courses of 1.5 ft to a 12 by 6 ft tile. */
function granite(THREE) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas"), g = (c.width = 512, c.height = 256, c.getContext("2d"));
  let n = 7;
  const r = () => ((n = (n * 16807) % 2147483647) / 2147483647);
  g.fillStyle = "#6f6a61";
  g.fillRect(0, 0, 512, 256);
  for (let row = 0; row < 4; row++)
    for (let x = row % 2 ? -64 : 0; x < 512; x += 128) {
      const v = 142 + r() * 34, w = r() * 8;
      g.fillStyle = `rgb(${v + w | 0},${v | 0},${v - 9 | 0})`;
      for (const at of [x, x + 512]) g.fillRect(at + 1.5, row * 64 + 1.5, 125, 61);
    }
  for (let k = 0; k < 5000; k++) {
    g.fillStyle = r() < 0.5 ? "rgba(255,255,255,.07)" : "rgba(40,34,26,.09)";
    g.fillRect(r() * 512, r() * 256, 1 + r() * 3, 1 + r() * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Face brick in running bond: 16 courses to a tile of 5.33 by 3.56 ft. */
function brickwork(THREE) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas"), g = (c.width = 512, c.height = 512, c.getContext("2d"));
  let n = 11;
  const r = () => ((n = (n * 16807) % 2147483647) / 2147483647);
  g.fillStyle = "#a08d7d";
  g.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 16; row++)
    for (let x = row % 2 ? -32 : 0; x < 512; x += 64) {
      const v = r() * 26;
      g.fillStyle = `rgb(${134 + v | 0},${72 + v * 0.7 | 0},${56 + v * 0.6 | 0})`;
      for (const at of [x, x + 512]) g.fillRect(at + 1.5, row * 32 + 1.5, 61, 29);
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Everything but the paved top, as one mesh, and a plain top for the distance, as another. */
export function bridgeMeshes(THREE, terrain, cover = () => "grass") {
  let pos, col, tops, topCol;
  const c = new THREE.Color(), blocks = new Map();
  const tri = (P, Q, R, hex, into = pos, paint = col) => {
    c.set(hex);
    for (const [x, y, z] of [P, Q, R]) {
      into.push(x, z, -y);
      paint.push(c.r, c.g, c.b);
    }
  };
  const quad = (A, B, C, D, hex) => (tri(A, B, C, hex), tri(A, C, D, hex));
  /** A box along a line from a to b (points with their own heights): h0 to h1 above it, from `o0` to `o1` out along (nx, ny). */
  const bar = (a, b, nx, ny, o0, o1, h0, h1, hex, ends = false) => {
    const P = (p, o, h) => [p[0] + nx * o, p[1] + ny * o, p[2] + h];
    quad(P(a, o1, h0), P(b, o1, h0), P(b, o1, h1), P(a, o1, h1), hex);
    quad(P(b, o0, h0), P(a, o0, h0), P(a, o0, h1), P(b, o0, h1), hex);
    quad(P(a, o1, h1), P(b, o1, h1), P(b, o0, h1), P(a, o0, h1), hex);
    quad(P(a, o0, h0), P(b, o0, h0), P(b, o1, h0), P(a, o1, h0), hex);
    if (ends) {
      quad(P(a, o0, h0), P(a, o1, h0), P(a, o1, h1), P(a, o0, h1), hex);
      quad(P(b, o1, h0), P(b, o0, h0), P(b, o0, h1), P(b, o1, h1), hex);
    }
  };
  const near = (x, y) => {
    const block = Math.floor(x / 2640) + "," + Math.floor(y / 2640);
    if (!blocks.has(block)) blocks.set(block, [[], [], [], []]);
    [pos, col, tops, topCol] = blocks.get(block);
  };
  let walls = 0, columns = 0;
  const stone = {pos: [], uv: [], col: []}, brick = {pos: [], uv: [], col: []};
  // Echo Bridge above its arches. The National Register form quotes the plans: granite "up to the level of the conduit",
  // then "a handsome face-brick parapet, formed by pilasters into panels, and capped with a heavy granite coping, the whole
  // surmounted by an ornamental railing". Feet, scaled from photograph HAER MA-39-1 (Library of Congress, 1982) by the 19 ft
  // that the form puts between the great arch's crown and the top.
  const COPING = 1.8, BRICK = 7, LEDGE = 1.8, PANEL = 8.5, PILASTER = 1.75, RAIL = 3.9;
  /** A stone bridge of arches: two faces with the openings cut out, their vaults, and a ring of voussoirs round each. */
  function masonry(d, ring) {
    const [ux, uy] = d.along, cx = (d.box[0] + d.box[2]) / 2, cy = (d.box[1] + d.box[3]) / 2, wide = 9;
    const s = ring.map(([x, y]) => (x - cx) * ux + (y - cy) * uy), s0 = Math.min(...s), s1 = Math.max(...s);
    const P = (t, o, z) => [cx + ux * t - uy * o, cy + uy * t + ux * o, z];
    const crest = t => d.height(cx + ux * t, cy + uy * t), top = t => crest(t) - COPING - BRICK - LEDGE / 2, base = t => Math.min(terrain.surface(...P(t, 9, 0)), terrain.surface(...P(t, -9, 0))) - 3;
    const face = (A, B, C, uvs, shade) => [A, B, C].forEach(([x, y, z], k) => {
      stone.pos.push(x, z, -y);
      stone.uv.push(uvs[k][0] / 12, uvs[k][1] / 6);
      stone.col.push(shade, shade, shade);
    });
    const arches = d.arches.map(a => a.map(v => v / 10)).map(([c, span, r, crown]) => {
      const a = span / 2, zc = crown - r, turn = Math.asin(Math.min(1, a / r)), n = Math.max(8, Math.round((r * turn) / 3));
      const arc = Array.from({length: 2 * n + 1}, (_, k) => ((k - n) / n) * turn).map(w => [c + r * Math.sin(w), zc + r * Math.cos(w)]);
      return {c, a, r, zc, turn, arc, foot: Math.min(base(c - a), base(c + a), arc[0][1]) - 1, deep: r > 60 ? 5 : 2.3};
    }).sort((p, q) => p.c - q.c);
    const outline = [[s0, base(s0)]];
    for (const {c, a, arc, foot} of arches) outline.push([c - a, foot], ...arc, [c + a, foot]);
    outline.push([s1, base(s1)]);
    for (let k = 24; k >= 0; k--) outline.push([s0 + ((s1 - s0) * k) / 24, top(s0 + ((s1 - s0) * k) / 24)]);
    const tris = THREE.ShapeUtils.triangulateShape(outline.map(([t, z]) => new THREE.Vector2(t, z)), []);
    for (const side of [-1, 1]) {
      for (const f of tris) {
        const q = (side < 0 ? f : [...f].reverse()).map(i => outline[i]);
        face(...q.map(([t, z]) => P(t, side * wide, z)), q, 1);
      }
      // The voussoirs stand a little proud of the face, one lighter, one darker.
      for (const {c, r, zc, turn, deep} of arches) {
        const m = Math.max(9, 2 * Math.round((r * turn) / 2.2) + 1);
        for (let k = 0; k < m; k++) {
          const w0 = -turn + (2 * turn * k) / m, w1 = -turn + (2 * turn * (k + 1)) / m, o = side * (wide + 0.25);
          const at = (w, q) => P(c + q * Math.sin(w), o, zc + q * Math.cos(w)), hex = k % 2 ? 0xa7a197 : 0x9a948a;
          const Q = [at(w0, r), at(w1, r), at(w1, r + deep), at(w0, r + deep)];
          if (side < 0) quad(...Q, hex);
          else quad(Q[3], Q[2], Q[1], Q[0], hex);
        }
      }
    }
    // The vault and the inner faces of the piers.
    for (const {c, a, arc, foot} of arches) {
      const line = [[c - a, foot], ...arc, [c + a, foot]];
      let run = 0;
      for (let k = 0; k + 1 < line.length; k++) {
        const [p, q] = [line[k], line[k + 1]], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const [A, B, C, D] = [P(p[0], -wide, p[1]), P(p[0], wide, p[1]), P(q[0], wide, q[1]), P(q[0], -wide, q[1])], u = [[-wide, run], [wide, run], [wide, run + len], [-wide, run + len]];
        face(A, B, C, [u[0], u[1], u[2]], 0.86);
        face(A, C, D, [u[0], u[2], u[3]], 0.86);
        run += len;
      }
    }
    const n = Math.max(1, Math.round((s1 - s0) / PANEL)), wide1 = (s1 - s0) / n, IRON = 0x2f3638;
    const panel = (t0, t1, side, o, lift) => {
      const q = [[t0, crest(t0) - COPING - BRICK], [t1, crest(t1) - COPING - BRICK], [t1, crest(t1) - COPING], [t0, crest(t0) - COPING]];
      for (const f of side < 0 ? [[0, 1, 2], [0, 2, 3]] : [[2, 1, 0], [3, 2, 0]]) for (const k of f) {
        const [x, y, z] = P(q[k][0], side * o, q[k][1]);
        brick.pos.push(x, z, -y);
        brick.uv.push(q[k][0] / 5.33, q[k][1] / 3.56);
        brick.col.push(lift, lift, lift);
      }
    };
    for (const side of [-1, 1]) for (let k = 0; k < n; k++) {
      const p = s0 + wide1 * k, q = p + wide1, A = P(p, side * wide, crest(p)), B = P(q, side * wide, crest(q)), nx = -uy * side, ny = ux * side;
      bar(A, B, nx, ny, -0.6, 0.75, -COPING - BRICK - LEDGE, -COPING - BRICK, 0xaaa499); // the ledge the brick stands on
      bar(A, B, nx, ny, -1.6, 0.75, -COPING, 0.3, 0xb8b2a7);                              // the coping
      panel(p, q, side, wide - 0.35, 0.94);
      const m = (p + q) / 2, a = P(m - PILASTER / 2, side * wide, crest(m)), b = P(m + PILASTER / 2, side * wide, crest(m));
      panel(m - PILASTER / 2, m + PILASTER / 2, side, wide, 1);
      for (const [v, w] of [[a, -1], [b, 1]]) quad([v[0], v[1], v[2] - COPING - BRICK], [v[0] - nx * 0.35, v[1] - ny * 0.35, v[2] - COPING - BRICK],
        [v[0] - nx * 0.35, v[1] - ny * 0.35, v[2] - COPING], [v[0], v[1], v[2] - COPING], w * side < 0 ? 0x7d4a3c : 0x75453a);
      // The railing: a post between the panels, a rail above and below, two crossed rods and a boss where they meet.
      const at = (t, h) => [...P(t, side * (wide - 0.7), 0).slice(0, 2), crest(t) + h], e = 0.13;
      bar(at(p - 0.16, 0), at(p + 0.16, 0), nx, ny, -0.16, 0.16, 0.3, RAIL, IRON, true);
      for (const h of [0.75, RAIL - 0.45]) bar(at(p, h), at(q, h), nx, ny, -0.07, 0.07, 0, 0.14, IRON);
      bar(at(p, 0.85), at(q, RAIL - 0.5), nx, ny, -0.05, 0.05, 0, 0.1, IRON);
      bar(at(p, RAIL - 0.5), at(q, 0.85), nx, ny, -0.05, 0.05, 0, 0.1, IRON);
      bar(at(m - 0.32, (RAIL + 0.35) / 2), at(m + 0.32, (RAIL + 0.35) / 2), nx, ny, -e, e, -0.32, 0.32, IRON, true);
    }
  }
  /** A bridge that is solid from its deck to its openings: `soffit(t)` is the underside along its middle line, NaN where it
   * stands on the ground. Sides, underside, and the faces of its piers and abutments. */
  function solid(d, ring, look, spans, soffit, hex) {
    // Closest together where an arch is steepest.
    const stations = (a, b) => Array.from({length: 21}, (_, k) => (a + b) / 2 - ((b - a) / 2) * Math.cos((k * Math.PI) / 20));
    const [ux, uy] = d.along, cx = (d.box[0] + d.box[2]) / 2, cy = (d.box[1] + d.box[3]) / 2, lean = d.record?.lean || 0;
    // Feet along the bridge, counted on lines that run the way the road below does.
    const along = (x, y) => (x - cx) * (ux + lean * uy) + (y - cy) * (uy - lean * ux), W = 400;
    const at = (t, o) => [cx + ux * (t + lean * o) - uy * o, cy + uy * (t + lean * o) + ux * o], l = Math.hypot(1, lean);
    const under = (t, x, y) => {
      const z = soffit(t);
      return z === z ? Math.min(z, d.height(x, y) - look.slab) : terrain.surface(x, y) - 2;
    };
    ring.forEach(([ax, ay], k) => {
      const [bx, by] = ring[(k + 1) % ring.length], len = Math.hypot(bx - ax, by - ay);
      if (len < 0.5) return;
      const cuts = new Set([0, 1]), ta = along(ax, ay), tb = along(bx, by), n = Math.ceil(len / 12);
      for (let i = 1; i < n; i++) cuts.add(i / n);
      if (Math.abs(tb - ta) > 0.5) for (const v of spans.flatMap(([a, b]) => [a - 0.02, a + 0.02, ...stations(a, b).slice(1, -1), b - 0.02, b + 0.02])) {
        const f = (v - ta) / (tb - ta);
        if (f > 0 && f < 1) cuts.add(f);
      }
      const f = [...cuts].sort((p, q) => p - q);
      for (let i = 0; i + 1 < f.length; i++) {
        const p = [ax + (bx - ax) * f[i], ay + (by - ay) * f[i]], q = [ax + (bx - ax) * f[i + 1], ay + (by - ay) * f[i + 1]];
        // Each piece keeps to its own side of an opening's edge, so that a face stays upright there.
        const mid = along((p[0] + q[0]) / 2, (p[1] + q[1]) / 2), side = v => mid + (along(...v) - mid) * 0.999;
        quad([...p, under(side(p), ...p)], [...q, under(side(q), ...q)], [...q, d.height(...q) - 0.02], [...p, d.height(...p) - 0.02], hex);
      }
    });
    for (const [a, b] of spans) {
      const cut = stations(a, b);
      for (let i = 0; i + 1 < cut.length; i++) {
        const t0 = cut[i], t1 = cut[i + 1];
        const piece = clipRing(ring, [at(t0, -W), at(t1, -W), at(t1, W), at(t0, W)]);
        if (piece.length < 3) continue;
        for (const f of THREE.ShapeUtils.triangulateShape(piece.map(([x, y]) => new THREE.Vector2(x, y)), [])) {
          const [P, Q, R] = f.map(i => [...piece[i], under(Math.min(t1 - 0.001, Math.max(t0 + 0.001, along(...piece[i]))), ...piece[i])]);
          tri(P, R, Q, SHADE);
        }
      }
      for (const [t, e] of [[a, 0.01], [b, -0.01]]) for (const [o0, o1] of chords(ring, ...at(t, 0), (lean * ux - uy) / l, (lean * uy + ux) / l)) {
        const p = at(t, o0 / l), q = at(t, o1 / l);
        const foot = v => terrain.surface(...v) - 2, head = v => under(t + e, ...v);
        for (const [v, w] of [[p, q], [q, p]]) if (head(v) > foot(v)) quad([...v, foot(v)], [...w, foot(w)], [...w, head(w)], [...v, head(v)], hex);
      }
    }
  }
  /** What stands over the deck of a truss or tied-arch bridge, along both of its sides. */
  function over(d, ring, look) {
    const [ux, uy] = d.along, cx = (d.box[0] + d.box[2]) / 2, cy = (d.box[1] + d.box[3]) / 2, hex = look.steel;
    const [[o0, o1] = [0, 0]] = chords(ring, cx, cy, -uy, ux).sort((p, q) => q[1] - q[0] - p[1] + p[0]);
    if (o1 - o0 < 4) return;
    for (const [o, out] of [[o0 + 0.5, -1], [o1 - 0.5, 1]]) {
      const run = chords(ring, cx - uy * o, cy + ux * o, ux, uy).sort((p, q) => q[1] - q[0] - p[1] + p[0])[0];
      if (!run) continue;
      const long = Math.min(run[1] - run[0] - 2, d.record.longest || Infinity), mid = (run[0] + run[1]) / 2, a = mid - long / 2;
      const tall = look.over === "arch" ? long * 0.16 : d.kind === "path" ? 4.6 : 6.5, n = Math.max(3, Math.round(long / (look.over === "arch" ? 9 : tall * 1.25)));
      const at = (k, h) => {
        const t = a + (long * k) / n, x = cx - uy * o + ux * t, y = cy + ux * o + uy * t;
        return [x, y, d.height(x, y) + h];
      };
      const rise = k => (look.over === "arch" ? 4 * tall * (k / n) * (1 - k / n) : k === 0 || k === n ? 0 : tall), w = d.kind === "path" ? 0.2 : 0.4;
      for (let k = 0; k < n; k++) {
        bar(at(k, 0.3), at(k + 1, 0.3), -uy * out, ux * out, -w, w, -0.4, 0.4, hex);
        bar(at(k, rise(k)), at(k + 1, rise(k + 1)), -uy * out, ux * out, -w, w, -0.1, 2 * w - 0.1, hex);
        if (k) bar(at(k - 0.04, 0), at(k + 0.04, 0), -uy * out, ux * out, -w * 0.6, w * 0.6, 0, rise(k), hex, true);
        if (look.over === "truss" && k && k + 1 < n) bar(k < n / 2 ? at(k, tall) : at(k, 0.3), k < n / 2 ? at(k + 1, 0.3) : at(k + 1, tall), -uy * out, ux * out, -w * 0.5, w * 0.5, -0.15, 0.15, hex);
      }
    }
  }
  // ---- abutments along the road below: a face, thick enough to be seen from behind ----
  const held = new Set();
  for (const w of terrain.abutments) for (let k = 0; k + 7 < w.length; k += 4) {
    const [ax, ay, a0, a1, bx, by, b0, b1] = w.slice(k, k + 8).map(v => v / 10);
    const under = terrain.deckAt((ax + bx) / 2, (ay + by) / 2);
    near(ax, ay);
    if (under) held.add(under.deck);
    for (const [P, Q] of [[[ax, ay, a0, a1], [bx, by, b0, b1]], [[bx, by, b0, b1], [ax, ay, a0, a1]]]) quad([P[0], P[1], P[2]], [Q[0], Q[1], Q[2]], [Q[0], Q[1], Q[3]], [P[0], P[1], P[3]], CONCRETE);
    walls++;
  }
  for (const d of terrain.decks) {
    // One pair of meshes to each half mile, so that only the bridges in view are drawn.
    near(d.box[0], d.box[1]);
    const look = design(d), ring = points(d.ring), [ux, uy] = d.along;
    const at = (x, y) => [x, y, d.height(x, y)], gap = (x, y) => d.height(x, y) - terrain.surface(x, y);
    // ---- sides ----
    ring.forEach(([ax, ay], k) => {
      const [bx, by] = ring[(k + 1) % ring.length], len = Math.hypot(bx - ax, by - ay);
      if (len < 0.5) return;
      const ex = (bx - ax) / len, ey = (by - ay) / len, nx = ey, ny = -ex, n = Math.max(1, Math.round(len / PIECE));
      for (let i = 0; i < n; i++) {
        const a = at(ax + (bx - ax) * i / n, ay + (by - ay) * i / n), b = at(ax + (bx - ax) * (i + 1) / n, ay + (by - ay) * (i + 1) / n);
        if (!(gap((a[0] + b[0]) / 2 + nx * 3, (a[1] + b[1]) / 2 + ny * 3) > DROP)) continue;
        const end = Math.abs(ex * ux + ey * uy) < 0.5; // across the way the bridge runs: no parapet over the lane
        if (d.arches) continue;
        if (look.form === "beams") {
          bar(a, b, nx, ny, -0.8, 0, -look.slab, 0.02, SHADE);
          bar(a, b, nx, ny, -2.0, -1.1, -look.depth, -look.slab, look.steel);
        } else if (look.form === "box") bar(a, b, nx, ny, -0.8, 0, -look.depth, 0.02, look.steel);
        if (end) continue;
        if (look.side === "parapet") {
          bar(a, b, nx, ny, -1.1, -0.1, 0, 2.7, CONCRETE);
          bar(a, b, nx, ny, -0.75, -0.45, 3.5, 3.75, 0x4a5350);
          bar(a, b, nx, ny, -0.75, -0.45, 4.35, 4.6, 0x4a5350);
          bar([a[0] - ex * 0.15, a[1] - ey * 0.15, a[2]], [a[0] + ex * 0.15, a[1] + ey * 0.15, a[2]], nx, ny, -0.8, -0.4, 2.7, 4.7, 0x4a5350, true);
        } else if (look.side === "barrier") {
          bar(a, b, nx, ny, -1.3, -0.1, 0, 2.8, CONCRETE);
        } else if (look.side === "girder") {
          bar(a, b, nx, ny, -0.9, -0.2, 0, 2.4, look.steel);
          bar(a, b, nx, ny, -1.2, 0.1, 2.4, 2.6, look.steel);
        } else {
          for (const h of [1.3, 2.4, 3.5]) bar(a, b, nx, ny, -0.45, -0.2, h, h + 0.22, 0x6b5a48);
          bar([a[0] - ex * 0.17, a[1] - ey * 0.17, a[2]], [a[0] + ex * 0.17, a[1] + ey * 0.17, a[2]], nx, ny, -0.5, -0.15, 0, 3.75, 0x6b5a48, true);
        }
      }
    });
    if (d.arches) masonry(d, ring);
    if (look.over) over(d, ring, look);
    if (look.form === "arch" || look.form === "frame") {
      const cx = (d.box[0] + d.box[2]) / 2, cy = (d.box[1] + d.box[3]) / 2, s = ring.map(([x, y]) => (x - cx) * ux + (y - cy) * uy), arch = look.form === "arch";
      const o = ring.map(([x, y]) => (y - cy) * ux - (x - cx) * uy), o0 = Math.min(...o), o1 = Math.max(...o), lean = d.record.lean || 0;
      // The least drop on five lines that lean with the road below: what stands in the way of any of them is bank, and
      // belongs behind a pier or an abutment.
      const drop = t => [0.12, 0.3, 0.5, 0.7, 0.88].map(f => o0 + (o1 - o0) * f).map(v => gap(cx + ux * (t + lean * v) - uy * v, cy + uy * (t + lean * v) + ux * v) || 0).reduce((p, q) => Math.min(p, q));
      const spans = openings(Math.min(...s), Math.max(...s), drop, d.record.spans, d.record.longest, arch ? 5 : 3);
      // The legs of a frame stand 9 ft in, before the steps in which the ground mesh climbs the bank behind them.
      if (!arch && spans.length && spans.at(-1)[1] - spans[0][0] > 30) (spans[0][0] += 9), (spans.at(-1)[1] -= 9);
      const crowns = spans.map(([a, b]) => {
        const m = (a + b) / 2, half = (b - a) / 2, x = cx + ux * m, y = cy + uy * m, crown = d.height(x, y) - look.depth;
        // An arch springs a foot over the water, or as high as a half circle lets it; a frame's beam deepens by 2 ft at its legs.
        const rise = arch ? Math.max(1, Math.min(half, crown - terrain.surface(x, y) - 1)) : 2;
        return {a, b, m, crown, r: (half * half + rise * rise) / (2 * rise)};
      });
      solid(d, ring, look, spans, t => {
        const o = crowns.find(o => t >= o.a && t <= o.b);
        return o ? o.crown - o.r + Math.sqrt(Math.max(0, o.r * o.r - (t - o.m) ** 2)) : NaN;
      }, /masonry/i.test(d.record.of) ? 0x958f84 : CAST);
      walls += spans.length;
    }
    // ---- the underside: a slab, and beams under it the way the bridge runs ----
    const shape = ring.map(([x, y]) => new THREE.Vector2(x, y));
    if (!d.arches && (look.form === "beams" || look.form === "box")) for (const f of THREE.ShapeUtils.triangulateShape(shape, [])) {
      const [P, Q, R] = f.map(i => [...ring[i], d.height(...ring[i]) - (look.form === "box" ? look.depth : look.slab)]);
      tri(P, R, Q, SHADE);
    }
    // The plain top, cut at the deck's posts so that it lies just under the paved one everywhere.
    const S = 12.5;
    for (let X = Math.floor(d.box[0] / S) * S; X < d.box[2]; X += S)
      for (let Y = Math.floor(d.box[1] / S) * S; Y < d.box[3]; Y += S)
        for (const cell of [[[X, Y], [X + S, Y], [X, Y + S]], [[X + S, Y], [X + S, Y + S], [X, Y + S]]]) {
          const piece = clipRing(ring, cell);
          if (piece.length < 3) continue;
          const v = piece.map(([x, y]) => new THREE.Vector2(x, y));
          for (const f of THREE.ShapeUtils.triangulateShape(v, [])) tri(...f.map(i => [...piece[i], d.height(...piece[i]) - 0.35]), TOP[d.kind], tops, topCol);
        }
    if (d.arches || look.form === "arch" || look.form === "frame") continue;
    const s = ring.map(([x, y]) => -x * uy + y * ux), s0 = Math.min(...s), s1 = Math.max(...s);
    const m = Math.max(1, Math.round((s1 - s0 - 4) / look.beams));
    if (look.form === "beams") for (let i = 0; i <= m; i++) {
      const o = s0 + 2 + ((s1 - s0 - 4) * i) / m, x = -uy * o, y = ux * o;
      for (const [t0, t1] of chords(ring, x, y, ux, uy)) {
        const n = Math.max(1, Math.round((t1 - t0) / 24));
        for (let k = 0; k < n; k++) {
          const p = t0 + ((t1 - t0) * k) / n, q = t0 + ((t1 - t0) * (k + 1)) / n;
          bar(at(x + ux * p, y + uy * p), at(x + ux * q, y + uy * q), -uy, ux, -0.45, 0.45, -look.depth, -look.slab, look.steel);
        }
      }
    }
    // ---- abutments: a wall across each end, where the bank under the deck has reached the bottom ----
    if (d.kind !== "path" && !held.has(d)) ring.forEach(([ax, ay], k) => {
      const [bx, by] = ring[(k + 1) % ring.length], len = Math.hypot(bx - ax, by - ay);
      if (len < 10 || Math.abs((bx - ax) * ux + (by - ay) * uy) > 0.75 * len) return;
      // Inward: against the outward normal, along the way the bridge runs.
      const side = Math.sign(-((by - ay) * ux - (bx - ax) * uy)) || 1, ix = ux * side, iy = uy * side;
      const mx = (ax + bx) / 2, my = (ay + by) / 2, far = Math.max(gap(mx + ix * 30, my + iy * 30), gap(mx + ix * 45, my + iy * 45));
      if (!(far > 7)) return;
      let t = 0;
      while (t < 34 && !(gap(mx + ix * t, my + iy * t) > 0.8 * far)) t += 1;
      if (t >= 34) return; // a long bank, not a wall
      const n = Math.max(1, Math.round(len / 10));
      for (let i = 0; i < n; i++) {
        const p = [ax + (bx - ax) * i / n + ix * t, ay + (by - ay) * i / n + iy * t], q = [ax + (bx - ax) * (i + 1) / n + ix * t, ay + (by - ay) * (i + 1) / n + iy * t];
        const zp = d.height(...p) - look.slab, zq = d.height(...q) - look.slab;
        if (!(zp === zp && zq === zq)) continue;
        const A = [...p, terrain.surface(...p) - 2], B = [...q, terrain.surface(...q) - 2];
        quad(A, B, [...q, zq], [...p, zp], CONCRETE);
        quad(B, A, [...p, zp], [...q, zq], CONCRETE);
      }
      walls++;
    });
    // ---- piers: a cap beam on round columns ----
    for (const [px, py, h, vx = -uy, vy = ux] of d.piers) {
      const x = px / 10, y = py / 10, half = h / 10 - 2.5;
      if (half < 1) continue;
      const a = at(x - vx * half, y - vy * half), b = at(x + vx * half, y + vy * half);
      if (!(a[2] === a[2] && b[2] === b[2])) continue;
      if (half > 4) bar(a, b, vy, -vx, -1.4, 1.4, -look.depth - 2.6, -look.depth, CONCRETE, true);
      const n = half > 4 ? Math.max(2, Math.round((2 * half) / 16) + 1) : 1;
      for (let i = 0; i < n; i++) {
        const f = n === 1 ? 0.5 : 0.08 + (0.84 * i) / (n - 1), qx = a[0] + (b[0] - a[0]) * f, qy = a[1] + (b[1] - a[1]) * f;
        const z1 = d.height(qx, qy) - look.depth - (half > 4 ? 2.5 : 0), z0 = terrain.surface(qx, qy) - 2;
        if (!(z1 > z0 + 3)) continue;
        for (let k = 0; k < 10; k++) {
          const u = (k * Math.PI) / 5, v = ((k + 1) * Math.PI) / 5, P = (w, z) => [qx + 1.35 * Math.cos(w), qy + 1.35 * Math.sin(w), z];
          quad(P(u, z0), P(v, z0), P(v, z1), P(u, z1), CONCRETE);
        }
        columns++;
      }
    }
  }
  // ---- retaining walls beside the Pike and the tracks: a face, a coping, and a joint every 10 ft ----
  for (const w of terrain.walls) for (let k = 0; k + 7 < w.length; k += 4) {
    const [ax, ay, a0, a1, bx, by, b0, b1] = w.slice(k, k + 8).map(v => v / 10), len = Math.hypot(bx - ax, by - ay);
    if (len < 0.5) continue;
    near(ax, ay);
    // The high ground is on the left; the face looks right.
    const nx = (by - ay) / len, ny = -(bx - ax) / len, hex = [0xb4aea1, 0xaea89b, 0xb8b2a6][(k / 4) % 3];
    quad([ax, ay, a0 - 3], [bx, by, b0 - 3], [bx, by, b1 + 0.6], [ax, ay, a1 + 0.6], hex);
    quad([bx, by, b1 - 2], [ax, ay, a1 - 2], [ax, ay, a1 + 0.6], [bx, by, b1 + 0.6], hex);
    bar([ax, ay, a1], [bx, by, b1], nx, ny, -1.5, 0.35, 0.45, 1.25, 0xc6c0b3);
    walls++;
  }
  // ---- the strip behind each wall's top, over the slot in which the ground mesh steps up (terrain.ledge) ----
  // A sheet of points 2 ft apart going back from the face and 5 ft apart along it, each shared by the pieces around it.
  for (const w of terrain.walls) {
    const at = [], P = k => [w[4 * k] / 10, w[4 * k + 1] / 10], n = w.length / 4;
    const back = (p, q) => {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      return [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
    };
    for (let k = 0; k < n; k++) {
      const p = P(k), u = back(P(Math.max(0, k - 1)), P(Math.min(n - 1, k + 1)));
      at.push([p, u]);
      if (k + 1 < n) at.push([[(p[0] + P(k + 1)[0]) / 2, (p[1] + P(k + 1)[1]) / 2], back(p, P(k + 1))]);
    }
    const rows = at.map(([p, u]) => Array.from({length: 9}, (_, j) => {
      const o = 2 * j + 0.05, x = p[0] + u[0] * o, y = p[1] + u[1] * o, z = terrain.ledge(x, y), g = terrain.surface(x, y), kind = cover(x, y);
      return {p: [x, y, z > -Infinity ? Math.max(z, g - 0.35) + LIFT[kind] : g - 0.35 + LIFT[kind]], up: z > g + 0.2};
    }));
    for (let i = 0; i + 1 < rows.length; i++) {
      const kinds = Array.from({length: 8}, (_, j) => {
        const c = [rows[i][j], rows[i][j + 1], rows[i + 1][j], rows[i + 1][j + 1]].map(v => v.p);
        return cover((c[0][0] + c[3][0]) / 2, (c[0][1] + c[3][1]) / 2);
      });
      // A sidewalk that starts within 10 ft of the wall runs right up to it.
      const from = kinds.indexOf("walk");
      if (from > 0 && from < 6) kinds.fill("walk", 0, from);
      near(...rows[i][0].p);
      for (let j = 0; j < 8; j++) {
        const c = [rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]];
        if (c.some(v => v.up)) quad(...c.map(v => v.p), BEHIND[kinds[j]]);
      }
    }
  }
  // ---- the underside of a building over the road ----
  for (const [, z, polys] of terrain.above) for (const poly of polys) {
    const [ring, ...holes] = poly.map(r => points(r)), all = [...ring, ...holes.flat()], v = r => r.map(([x, y]) => new THREE.Vector2(x, y));
    near(...ring[0]);
    for (const f of THREE.ShapeUtils.triangulateShape(v(ring), holes.map(v))) {
      const [P, Q, R] = f.map(i => [...all[i], z / 10 - 0.4]);
      tri(P, R, Q, SHADE);
      tri(P, Q, R, SHADE);
    }
  }
  const group = new THREE.Group();
  group.name = "bridges";
  let triangles = 0;
  for (const [name, p, k] of [...blocks.values()].flatMap(([a, b, e, f]) => [["Bridge structure", a, b], ["Bridge decks, far", e, f]])) {
    if (!p.length) continue;
    triangles += p.length / 9;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(k, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({vertexColors: true}));
    mesh.name = name;
    mesh.castShadow = name === "Bridge structure";
    mesh.receiveShadow = true;
    mesh.userData = {illustration: LABEL, source: "USGS", kind: "bridges"};
    mesh.raycast = () => {}; // picking reaches the records underneath
    group.add(mesh);
  }
  for (const [part, skin] of [[stone, granite], [brick, brickwork]]) {
    if (!part.pos.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(part.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(part.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(part.col, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({vertexColors: true, map: skin(THREE), color: 0xffffff}));
    mesh.name = "Echo Bridge";
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData = {illustration: "coursing and colors of the granite and brick, on arches of published size", source: "USGS", kind: "bridges"};
    mesh.raycast = () => {};
    group.add(mesh);
  }
  group.userData = {decks: terrain.decks.length, walls, columns, triangles};
  return group;
}

/** What is mapped on the ground at a point: "walk", "road", or "grass" for the rest. */
function coverOf({walks = [], roads = []}) {
  const idx = grid(100);
  for (const [kind, list] of [["walk", walks], ["road", roads]]) for (const poly of list) {
    const r = poly[0], box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let k = 0; k < r.length; k += 2) {
      box[0] = Math.min(box[0], r[k] / 10); box[2] = Math.max(box[2], r[k] / 10);
      box[1] = Math.min(box[1], r[k + 1] / 10); box[3] = Math.max(box[3], r[k + 1] / 10);
    }
    idx.add({kind, poly, box}, ...box);
  }
  return (x, y) => {
    let on = "grass";
    idx.near(x, y, 1, ({kind, poly, box}) => {
      if (on !== "walk" && x > box[0] && x < box[2] && y > box[1] && y < box[3] && inRings(x * 10, y * 10, poly)) on = kind;
    });
    return on;
  };
}

export function createBridges(ctx) {
  let stats = null;
  // The street layers say what lies behind the walls, so the bridges wait for them, as the streets do.
  ctx.on("layers", () => {
    const group = bridgeMeshes(ctx.THREE, ctx.data.terrain, coverOf(ctx.data.streets));
    ctx.world.add(group);
    stats = group.userData;
  });
  return {stats: () => stats};
}
