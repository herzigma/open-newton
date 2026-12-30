// The city's bridges: what stands under and beside each measured deck.
//
// A deck's outline and surface are measured (USGS LiDAR, newton_lidar/decks.py), and so is the ground below it. The
// beams, parapets, railings, abutments and piers drawn here are illustration: their kind follows what the bridge
// carries (a street, a highway, a railroad or a path), and piers stand only clear of the roads and tracks below.
// The paved top near the walker is laid by ground.mjs in the street's own materials; here is a plain one for further off.
//
// Interface: createBridges(ctx) -> {stats()}; bridgeMeshes(THREE, terrain, cover) -> Group, where
// cover(x, y) names what is on the ground at a point: "grass", "road" or "walk".

import {clipRing} from "./drape.mjs";
import {inRings} from "./geo.mjs";
import {grid} from "./life-streets.mjs";

const LABEL = "bridge beams, parapets, railings, abutments and piers on measured decks, and the finish of measured retaining walls";
const LOOK = {
  // depth: ft from the surface to the bottom of the beams. slab: ft of concrete over them. beams: ft between beams.
  road: {depth: 4.6, slab: 1.2, beams: 8, side: "parapet", steel: 0x55665c},
  fast: {depth: 5.2, slab: 1.2, beams: 8.5, side: "barrier", steel: 0x6d6f6c},
  rail: {depth: 4.2, slab: 0.9, beams: 7, side: "girder", steel: 0x3d4a44},
  path: {depth: 1.8, slab: 0.5, beams: 4, side: "railing", steel: 0x5a4a3a},
};
const BEHIND = {grass: 0x58653a, road: 0x4b4d51, walk: 0xd2ccc0}, LIFT = {grass: 0.3, road: 0.04, walk: 0.4};
const CONCRETE = 0xb8b2a5, SHADE = 0x9f998d, TOP = {road: 0x5b5d61, fast: 0x5b5d61, rail: 0x77726b, path: 0x9a8f7e, walk: 0xb7b1a4};
const DROP = 2.2;    // ft a deck must stand over the ground beside it to have a side at all
const PIECE = 8;     // ft between readings along an edge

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
  const stone = {pos: [], uv: [], col: []};
  /** A stone bridge of arches: two faces with the openings cut out, their vaults, and a ring of voussoirs round each. */
  function masonry(d, ring) {
    const [ux, uy] = d.along, cx = (d.box[0] + d.box[2]) / 2, cy = (d.box[1] + d.box[3]) / 2, wide = 9;
    const s = ring.map(([x, y]) => (x - cx) * ux + (y - cy) * uy), s0 = Math.min(...s), s1 = Math.max(...s);
    const P = (t, o, z) => [cx + ux * t - uy * o, cy + uy * t + ux * o, z];
    const top = t => d.height(cx + ux * t, cy + uy * t) - 0.3, base = t => Math.min(terrain.surface(...P(t, 9, 0)), terrain.surface(...P(t, -9, 0))) - 3;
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
    outline.push([s1, base(s1)], [s1, top(s1)], [s0, top(s0)]);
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
    // A string course under the parapet, and the parapet's coping.
    const n = Math.round((s1 - s0) / 20);
    for (let k = 0; k < n; k++) for (const side of [-1, 1]) {
      const p = s0 + ((s1 - s0) * k) / n, q = s0 + ((s1 - s0) * (k + 1)) / n, A = P(p, side * wide, top(p)), B = P(q, side * wide, top(q));
      bar(A, B, -uy * side, ux * side, -0.4, 0.9, -7.4, -6.6, 0xa29c91);
      bar(A, B, -uy * side, ux * side, -1.2, 1.4, -0.7, 0.32, 0xb3ada2);
    }
  }
  for (const d of terrain.decks) {
    // One pair of meshes to each half mile, so that only the bridges in view are drawn.
    near(d.box[0], d.box[1]);
    const look = LOOK[d.kind], ring = points(d.ring), [ux, uy] = d.along;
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
        if (d.arches) {
          // "Guarded on each side by a low iron railing."
          if (!end) for (const h of [1.2, 2.2, 3.3]) bar(a, b, nx, ny, -1.1, -0.95, h, h + 0.13, 0x2f3638);
          if (!end) bar([a[0] - ex * 0.08, a[1] - ey * 0.08, a[2]], [a[0] + ex * 0.08, a[1] + ey * 0.08, a[2]], nx, ny, -1.12, -0.92, 0, 3.5, 0x2f3638, true);
          continue;
        }
        bar(a, b, nx, ny, -0.8, 0, -look.slab, 0.02, SHADE);
        bar(a, b, nx, ny, -2.0, -1.1, -look.depth, -look.slab, look.steel);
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
    // ---- the underside: a slab, and beams under it the way the bridge runs ----
    const shape = ring.map(([x, y]) => new THREE.Vector2(x, y));
    if (!d.arches) for (const f of THREE.ShapeUtils.triangulateShape(shape, [])) {
      const [P, Q, R] = f.map(i => [...ring[i], d.height(...ring[i]) - look.slab]);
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
    if (d.arches) continue;
    const s = ring.map(([x, y]) => -x * uy + y * ux), s0 = Math.min(...s), s1 = Math.max(...s);
    const m = Math.max(1, Math.round((s1 - s0 - 4) / look.beams));
    for (let i = 0; i <= m; i++) {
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
    if (d.kind !== "path") ring.forEach(([ax, ay], k) => {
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
    for (const [px, py, h] of d.piers) {
      const x = px / 10, y = py / 10, half = h / 10 - 2.5;
      if (half < 1) continue;
      const a = at(x + uy * half, y - ux * half), b = at(x - uy * half, y + ux * half);
      if (!(a[2] === a[2] && b[2] === b[2])) continue;
      if (half > 4) bar(a, b, ux, uy, -1.4, 1.4, -look.depth - 2.6, -look.depth, CONCRETE, true);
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
  if (stone.pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(stone.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(stone.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(stone.col, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({vertexColors: true, map: granite(THREE), color: 0xffffff}));
    mesh.name = "Echo Bridge";
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData = {illustration: "granite coursing and color, on arches of published size", source: "USGS", kind: "bridges"};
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
