// The small things along Newton's streets and in its parks: fences, storm drains, benches, picnic tables, trail signs, bike
// racks, mailboxes, painted signal boxes, bike share stations, docks (data/newton/walk/ground/details.json.gz,
// newton_walk/details.py). Where they stand is a City, Bluebikes or OpenStreetMap record; what they look like is illustration.
// The gas lamps in the same file are drawn with the other street lamps (life.mjs).
//
// School crossing guards stand at the City's corners for them when school lets in and out.
//
// Interface: createDetails(ctx) -> {tile(t), frame(), near(x, y) -> caption or null}. Feet; world x east, y up, z south.
import {atHour, clockAt} from "./traffic.mjs";
import {block, blob, label, mergeGeometries, rod, vertexLambert} from "./life-props.mjs";

export const DETAIL_ILLUSTRATION = "the look of recorded fences, drains, benches, signs, racks, mailboxes, signal boxes, bike share stations and docks";
const BAY = 10;
const STEEL = 0x8f989a, WOOD = 0x8a6a48, CEDAR = 0xa08a6c, GREEN = 0x2f5b45, BLACK = 0x23272a;
// By kind in newton_walk/details.py KINDS: [post and rail color, mesh color or null, feet between posts].
const FENCE = [[STEEL, 0x8d9698, 10], [BLACK, 0x23272a, 10], [GREEN, 0x2f5b45, 10], [0x4a5154, null, 8], [CEDAR, null, 8], [0x94765a, null, 8], [0x7d7a70, 0x8b8a84, 10],
  [0x3f5a34, null, 6], [0x8b8880, null, 6], [BLACK, null, 8], [0x2c5f9c, null, 8]];

/** A fence line cut into bays of about `step` ft: [[x0, y0, x1, y1, feet along at the start], ...]. */
export function bays(line, step = BAY) {
  const out = [];
  let run = 0;
  for (let k = 0; k + 3 < line.length; k += 2) {
    const [ax, ay, bx, by] = [line[k] / 10, line[k + 1] / 10, line[k + 2] / 10, line[k + 3] / 10], L = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.round(L / step));
    for (let i = 0; i < n; i++) out.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n, ax + ((bx - ax) * (i + 1)) / n, ay + ((by - ay) * (i + 1)) / n, run + (L * i) / n]);
    run += L;
  }
  return out;
}

const frac = (a, b) => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/** One thing at the origin, facing its own +x: a list of geometries. */
export function thingModel(THREE, kind, seed = 0, text = "") {
  const out = [], post = (p, q, r, c, s = 6) => out.push(rod(THREE, p, q, r, r, c, s)), box = (p, s, c, ry = 0) => out.push(block(THREE, p, s, c, ry));
  if (kind === "bench") {
    for (const z of [-2.2, 2.2]) box([0, 0.72, z], [1.5, 1.44, 0.18], 0x3e4446);
    for (const x of [-0.45, 0, 0.45]) box([x, 1.5, 0], [0.38, 0.12, 5.6], WOOD);
    for (const h of [2.05, 2.55]) box([-0.78 - (h - 2) * 0.2, h, 0], [0.1, 0.38, 5.6], WOOD);
    for (const z of [-2.2, 2.2]) post([-0.7, 1.4, z], [-0.95, 2.8, z], 0.07, 0x3e4446, 5);
  } else if (kind === "picnic table") {
    box([0, 2.45, 0], [2.4, 0.14, 6], 0x9a7b56);
    for (const x of [-2.3, 2.3]) box([x, 1.45, 0], [0.85, 0.12, 6], 0x9a7b56);
    for (const z of [-2, 2]) {
      post([-1.9, 0, z], [0.75, 2.4, z], 0.11, 0x7d6346, 4);
      post([1.9, 0, z], [-0.75, 2.4, z], 0.11, 0x7d6346, 4);
      box([0, 1.34, z], [5.2, 0.28, 0.14], 0x7d6346);
    }
  } else if (kind === "kiosk") {
    for (const z of [-2.2, 2.2]) post([0, 0, z], [0, 7.2, z], 0.2, 0x6d543b);
    box([0, 4.7, 0], [0.18, 3.2, 4.3], 0x5b4a37);
    box([0.11, 4.7, 0], [0.04, 2.8, 3.9], 0xe7e2d0);
    box([0.14, 5.2, -0.9], [0.03, 1.2, 1.5], 0x8fb08a);
    for (const s of [1, -1]) {
      const g = new THREE.BoxGeometry(1.9, 0.14, 5.8);
      g.rotateZ(-s * 0.55);
      g.translate(s * 0.78, 7.15, 0);
      out.push(tint(THREE, g, 0x4d5a45));
    }
  } else if (kind === "trail sign") {
    post([0, 0, 0], [0, 5.2, 0], 0.16, 0x6d543b);
    box([0.14, 4.4, 0], [0.12, 1.3, 1.9], 0x2e5a3c);
    box([0.21, 4.55, 0], [0.02, 0.28, 1.4], 0xeeead8);
    box([0.21, 4.1, 0], [0.02, 0.12, 1.2], 0xeeead8);
  } else if (kind === "bike rack") {
    for (let k = 0; k < 3; k++) {
      const z = (k - 1) * 3;
      post([-1.1, 0, z], [-1.1, 2.6, z], 0.09, 0x3b4043);
      post([1.1, 0, z], [1.1, 2.6, z], 0.09, 0x3b4043);
      post([-1.1, 2.6, z], [1.1, 2.6, z], 0.09, 0x3b4043);
    }
    if (frac(seed, 1) < 0.6) bicycle(THREE, out, [0, 0, -3 + 0.5], [0x9c3d33, 0x35617f, 0x3f6b4a, 0x2e3133][Math.floor(frac(seed, 2) * 4)]);
  } else if (kind === "post box") {
    const blue = 0x23508c;
    for (const x of [-0.7, 0.7]) for (const z of [-0.65, 0.65]) box([x, 0.25, z], [0.15, 0.5, 0.15], blue);
    box([0, 2, 0], [1.75, 3.1, 1.6], blue);
    const top = new THREE.CylinderGeometry(0.875, 0.875, 1.6, 12, 1, false, 0, Math.PI);
    top.rotateX(-Math.PI / 2);
    top.rotateY(Math.PI / 2);
    top.rotateY(Math.PI / 2);
    top.translate(0, 3.55, 0);
    out.push(tint(THREE, top, blue));
    box([0.89, 3.2, 0], [0.04, 0.5, 1.2], 0xe9ecef);
  } else if (kind === "flagpole") {
    post([0, 0, 0], [0, 30, 0], 0.16, 0xe3e6e6, 8);
    out.push(blob(THREE, [0, 30.2, 0], [0.3, 0.3, 0.3], 0xd1ab48, 8));
    for (let k = 0; k < 13; k++) box([2.9, 29.2 - k * 0.27, 0], [5.6, 0.27, 0.05], k % 2 ? 0xf3f1ea : 0xb02f36);
    box([1.25, 28.26, 0], [2.3, 1.9, 0.08], 0x2b3a66);
  } else if (kind === "drinking fountain") {
    post([0, 0, 0], [0, 2.9, 0], 0.32, GREEN, 8);
    box([0.25, 3, 0], [1.3, 0.3, 0.95], 0xb4babb);
  } else if (kind === "bin") {
    post([0, 0, 0], [0, 3, 0], 0.85, 0x2f3a35, 10);
    post([0, 3, 0], [0, 3.25, 0], 0.92, 0x1f2724, 10);
  } else if (kind === "signal box") {
    // A steel cabinet on a concrete pad, wrapped in one of the City's historic pictures: sepia, with the scene suggested.
    box([0, 0.25, 0], [2.3, 0.5, 3], 0xb9b6ac);
    box([0, 2.7, 0], [1.7, 4.4, 2.4], 0xb39a72);
    box([0, 4.98, 0], [1.9, 0.16, 2.6], 0x8f979a);
    for (const s of [1, -1]) {
      box([s * 0.87, 3.5, 0], [0.03, 1.9, 2.1], 0xd9c59c);
      box([s * 0.89, 2.85, 0], [0.02, 0.7, 2.1], 0x8b7350);
      for (let k = 0; k < 3; k++) {
        const h = 0.6 + frac(seed, k + 3) * 0.7;
        box([s * 0.895, 3.1 + h / 2, -0.65 + k * 0.65], [0.02, h, 0.48], k % 2 ? 0x6f5a3d : 0x9d845c);
      }
      box([s * 0.89, 1.2, 0], [0.02, 0.55, 2], 0xf0e6cb);
    }
  } else if (kind === "bike share") {
    const n = Math.max(7, Math.min(25, parseInt(text, 10) || 11)), L = n * 2.5;
    box([0, 0.12, 0], [2.4, 0.24, L], 0x4a5053);
    box([0.4, 3.4, -L / 2 - 2], [0.7, 6.8, 2.1], 0x2c3135);
    box([0.77, 4.2, -L / 2 - 2], [0.04, 2.2, 1.7], 0x1f6fb4);
    for (let k = 0; k < n; k++) {
      const z = -L / 2 + 1.25 + k * 2.5;
      box([-0.5, 1.5, z], [0.45, 2.6, 0.35], 0x3a4044);
      if (frac(seed + k, 7) < 0.55) bicycle(THREE, out, [1.9, 0, z], 0x2a6db0);
    }
  } else if (kind === "gazebo") {
    const N = 8, R = 8;
    for (let k = 0; k < N; k++) {
      const a = (k * 2 * Math.PI) / N, b = ((k + 1) * 2 * Math.PI) / N, p = [R * Math.cos(a), R * Math.sin(a)], q = [R * Math.cos(b), R * Math.sin(b)];
      post([p[0], 0.8, p[1]], [p[0], 9, p[1]], 0.22, 0xeae7dc);
      if (k) post([p[0], 3.4, p[1]], [q[0], 3.4, q[1]], 0.09, 0xeae7dc, 4);
    }
    const floor = new THREE.CylinderGeometry(R + 0.6, R + 0.6, 0.8, N), roof = new THREE.ConeGeometry(R + 1.8, 5, N);
    floor.translate(0, 0.4, 0);
    roof.translate(0, 11.5, 0);
    out.push(tint(THREE, floor, 0x9b948a), tint(THREE, roof, 0x5d6468));
  } else if (kind === "bollard") post([0, 0, 0], [0, 3.2, 0], 0.28, 0x3a4044, 8);
  return out;
}
/** A crossing guard, facing +x, a stop paddle raised. Illustration: an orange cap, a yellow vest, nobody in particular. */
export function guardModel(THREE) {
  const r = (p, q, a, c, s = 7) => rod(THREE, p, q, a, a, c, s), b = (p, q, c) => blob(THREE, p, q, c, 10);
  const sign = new THREE.CylinderGeometry(0.72, 0.72, 0.06, 8);
  sign.rotateY(Math.PI / 8);
  sign.rotateZ(Math.PI / 2);
  sign.translate(0.55, 7.7, 1.15);
  return [r([0, 0.2, 0.28], [0, 2.9, 0.24], 0.24, 0x2b3038), r([0, 0.2, -0.28], [0, 2.9, -0.24], 0.24, 0x2b3038), b([0.15, 0.14, 0.28], [0.42, 0.15, 0.2], 0x17191b), b([0.15, 0.14, -0.28], [0.42, 0.15, 0.2], 0x17191b),
    b([0, 3.85, 0], [0.48, 1.15, 0.66], 0xd7e23a), block(THREE, [0.3, 3.75, 0], [0.42, 0.16, 1.12], 0xe9edf0), b([0, 5.35, 0], [0.34, 0.44, 0.34], 0xa9795a), b([0, 5.66, 0], [0.38, 0.2, 0.38], 0xe0702a), block(THREE, [0.38, 5.58, 0], [0.4, 0.05, 0.5], 0xe0702a),
    r([0, 4.6, 0.6], [0.35, 5.3, 1.05], 0.16, 0xd7e23a), r([0.35, 5.3, 1.05], [0.5, 6.2, 1.15], 0.13, 0xd7e23a), r([0.5, 5.9, 1.15], [0.55, 7.2, 1.15], 0.05, 0xb98f5a, 5), r([0, 4.6, -0.6], [0.15, 3.1, -0.72], 0.16, 0xd7e23a),
    tint(THREE, sign, 0xc0272d), block(THREE, [0.59, 7.7, 1.15], [0.02, 0.24, 0.85], 0xf5f3ec)];
}
function tint(THREE, g, hex) {
  const c = new THREE.Color(hex), q = g.index ? g.toNonIndexed() : g, n = q.attributes.position.count;
  q.setAttribute("color", new THREE.BufferAttribute(new Float32Array(Array.from({length: n}, () => [c.r, c.g, c.b]).flat()), 3));
  q.deleteAttribute("uv");
  return q;
}
/** A parked bicycle with its wheels along x, its middle at [x, y, z]. */
function bicycle(THREE, out, [x, y, z], hex) {
  for (const s of [-1.75, 1.75]) {
    const w = new THREE.TorusGeometry(1.05, 0.07, 4, 14);
    w.translate(x + s, y + 1.12, z);
    out.push(tint(THREE, w, 0x24282a));
  }
  const bar = (a, b, r = 0.08) => out.push(rod(THREE, [x + a[0], y + a[1], z], [x + b[0], y + b[1], z], r, r, hex, 4));
  bar([-1.75, 1.12], [-0.7, 2.6]);
  bar([-1.75, 1.12], [-0.2, 1]);
  bar([-0.2, 1], [-0.7, 2.9]);
  bar([-0.2, 1], [1.3, 2.5]);
  bar([-0.6, 2.5], [1.3, 2.6]);
  bar([1.75, 1.12], [1.25, 3.1]);
  out.push(block(THREE, [x - 0.75, y + 3, z], [0.9, 0.16, 0.45], 0x1e2224), rod(THREE, [x + 1.2, y + 3.15, z - 0.85], [x + 1.2, y + 3.15, z + 0.85], 0.05, 0.05, 0x1e2224, 4));
}

export function createDetails(ctx) {
  const {THREE, data} = ctx;
  let byTile = null, from = null;
  const shared = {};

  function index() {
    const d = data.layers.details;
    if (from === d && byTile) return byTile;
    from = d;
    byTile = new Map();
    const put = (key, x, y, v) => {
      const k = Math.floor(x / 1000) + "_" + Math.floor(y / 1000);
      if (!byTile.has(k)) byTile.set(k, {bays: [], drains: [], things: [], docks: [], guards: []});
      byTile.get(k)[key].push(v);
    };
    if (!d) return byTile;
    for (const [kind, high, ...line] of d.fences) {
      const list = bays(line, FENCE[kind][2]);
      list.forEach((b, i) => put("bays", (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, [kind, high / 10, ...b, i === list.length - 1]));
    }
    for (const q of d.drains) put("drains", q[0] / 10, q[1] / 10, q);
    for (const q of d.things) put("things", q[1] / 10, q[2] / 10, q);
    for (const q of d.guards) put("guards", q[0] / 10, q[1] / 10, q);
    for (const q of d.docks) put("docks", q[0] / 10, q[1] / 10, q);
    return byTile;
  }

  /** Chain link and iron pickets as a picture a foot wide that fades to a haze far off. */
  function wire(kind) {
    if (shared[kind]) return shared[kind];
    const c = document.createElement("canvas"), g = c.getContext("2d"), bars = kind === 9;
    c.width = c.height = 128;
    g.strokeStyle = "#fff";
    g.lineWidth = bars ? 14 : 5;
    g.beginPath();
    if (bars) for (const x of [32, 96]) g.moveTo(x, 0), g.lineTo(x, 128);
    else for (let k = -128; k <= 256; k += 32) g.moveTo(k, 0), g.lineTo(k + 128, 128), g.moveTo(k, 0), g.lineTo(k - 128, 128);
    g.stroke();
    const map = new THREE.CanvasTexture(c);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 8;
    const m = new THREE.MeshLambertMaterial({color: FENCE[kind][1] ?? FENCE[kind][0], map, transparent: true, side: THREE.DoubleSide, depthWrite: false});
    m.userData.shared = true;
    return (shared[kind] = m);
  }
  function grate() {
    if (shared.grate) return shared.grate;
    const c = document.createElement("canvas"), g = c.getContext("2d");
    c.width = c.height = 64;
    g.fillStyle = "#5f6263";
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = "#141617";
    for (let i = 0; i < 2; i++) for (let k = 0; k < 7; k++) g.fillRect(6 + i * 28, 6 + k * 7.7, 24, 4.4);
    const m = new THREE.MeshLambertMaterial({map: new THREE.CanvasTexture(c), polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8});
    m.userData.shared = true;
    return (shared.grate = m);
  }

  function tile(t) {
    const mine = ctx.state.mode === "illustrated" ? index().get(t.key) : null;
    if (!mine) return null;
    const solid = [], sheets = new Map(), up = (x, y) => data.terrain.street(x, y) + 0.3, group = new THREE.Group(), m = new THREE.Matrix4();
    group.name = "details";
    for (const [kind, h, ax, ay, bx, by, run, last] of mine.bays) {
      const za = up(ax, ay), zb = up(bx, by), [c, mesh] = FENCE[kind], L = Math.hypot(bx - ax, by - ay) || 1;
      if (Math.abs(za - zb) > 9) continue;                         // a wall or a deck lies between the two posts
      const rail = (p, r = 0.07, col = c) => solid.push(rod(THREE, [ax, za + p, -ay], [bx, zb + p, -by], r, r, col, 4));
      const posts = (r, top = h, s = 5) => {
        solid.push(rod(THREE, [ax, za - 0.6, -ay], [ax, za + top, -ay], r, r, c, s));
        if (last) solid.push(rod(THREE, [bx, zb - 0.6, -by], [bx, zb + top, -by], r, r, c, s));
      };
      if (mesh !== null || kind === 9) {
        posts(0.11, h + 0.1);
        rail(h);
        if (kind === 9) rail(0.5, 0.06);
        if (!sheets.has(kind)) sheets.set(kind, {pos: [], uv: []});
        const s = sheets.get(kind), q = [[ax, za + 0.05, -ay, run, 0], [bx, zb + 0.05, -by, run + L, 0], [bx, zb + h, -by, run + L, h], [ax, za + h, -ay, run, h]];
        for (const k of [0, 1, 2, 0, 2, 3]) s.pos.push(q[k][0], q[k][1], q[k][2]), s.uv.push(q[k][3], q[k][4]);
      } else if (kind === 3) {
        posts(0.12);
        rail(h);
        rail(h / 2);
      } else if (kind === 4) {
        posts(0.26, h + 0.2, 7);
        plank(ax, za + h - 0.2, ay, bx, zb + h - 0.2, by, 0.33, 0.33, c);
        plank(ax, za + 1.3, ay, bx, zb + 1.3, by, 0.16, 0.66, c);
      } else if (kind === 5) plank(ax, za + h / 2, ay, bx, zb + h / 2, by, 0.16, h, frac(ax, ay) < 0.5 ? c : 0x8b6f54);
      else if (kind === 10) plank(ax, za + h / 2, ay, bx, zb + h / 2, by, 0.12, h, c);
      else if (kind === 7) plank(ax, za + h / 2, ay, bx, zb + h / 2, by, 2.6, h * (0.92 + 0.12 * frac(ax, ay)), frac(bx, ay) < 0.5 ? c : 0x486539);
      else if (kind === 8) plank(ax, za + h / 2 - 0.3, ay, bx, zb + h / 2 - 0.3, by, 1.5, h + 0.6, [0x8b8880, 0x7d7a73, 0x989489][Math.floor(frac(ax, by) * 3)]);
    }
    /** A long box between two points, its height following the ground. */
    function plank(ax, za, ay, bx, zb, by, wide, high, c) {
      const L = Math.hypot(bx - ax, by - ay) || 1, u = (-(by - ay) / L) * (wide / 2), v = ((bx - ax) / L) * (wide / 2), H = high / 2;
      const p = [];
      for (const [x, y, z] of [[ax, ay, za], [bx, by, zb]]) for (const s of [1, -1]) for (const e of [H, -H]) p.push([x + u * s, z + e, -(y + v * s)]);
      const g = new THREE.BufferGeometry(), faces = [[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]];
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(faces.flatMap(([a, b, d, e]) => [a, d, b, a, e, d].flatMap(k => p[k]))), 3));
      g.computeVertexNormals();
      solid.push(tint(THREE, g, c));
    }
    for (const [kind, x10, y10, turn, text] of mine.things) {
      const x = x10 / 10, y = y10 / 10, name = data.layers.details.thing_kinds[kind];
      if (name === "mural") continue;                             // a caption on the street sign only
      // turn is clockwise from north, and a model faces +x (east). A bike share station lies along its curb.
      m.makeRotationY(Math.PI / 2 - turn / 1000).setPosition(x, up(x, y), -y);
      if (name === "bike share") m.makeRotationY(-turn / 1000).setPosition(x, up(x, y), -y);
      for (const g of thingModel(THREE, name, x10 + y10, text)) solid.push(g.applyMatrix4(m));
    }
    for (const d of mine.docks) {
      const shape = new THREE.Shape();
      let cx = 0, cy = 0, z = -Infinity;
      for (let k = 0; k < d.length; k += 2) {
        shape[k ? "lineTo" : "moveTo"](d[k] / 10, d[k + 1] / 10);
        cx += d[k] / 10, cy += d[k + 1] / 10;
        z = Math.max(z, data.terrain.street(d[k] / 10, d[k + 1] / 10));
      }
      const g = new THREE.ExtrudeGeometry(shape, {depth: 0.5, bevelEnabled: false});
      g.rotateX(-Math.PI / 2);
      g.translate(0, z + 0.9, 0);
      solid.push(tint(THREE, g, 0x9c8a70));
      for (let k = 0; k < d.length; k += 2) solid.push(rod(THREE, [d[k] / 10, z - 3, -d[k + 1] / 10], [d[k] / 10, z + 2.2, -d[k + 1] / 10], 0.25, 0.25, 0x6d5a44, 6));
    }
    if (solid.length) {
      const body = new THREE.Mesh(mergeGeometries(THREE, solid), vertexLambert(THREE));
      body.castShadow = body.receiveShadow = true;
      body.name = "fences and fittings";
      group.add(body);
    }
    for (const [kind, s] of sheets) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(s.pos, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(s.uv, 2));
      g.computeVertexNormals();
      const o = new THREE.Mesh(g, wire(kind));
      o.name = "fence wire";
      o.renderOrder = 2;
      group.add(o);
    }
    if (mine.drains.length) {
      const pos = [], uv = [];
      for (const [x10, y10, turn] of mine.drains) {
        const x = x10 / 10, y = y10 / 10, a = turn / 1000, n = [Math.sin(a), Math.cos(a)], u = [n[1], -n[0]];
        const at = (s, e) => {
          const px = x + u[0] * s * 1.05 + n[0] * e * 0.9, py = y + u[1] * s * 1.05 + n[1] * e * 0.9;
          return [px, data.terrain.street(px, py) + 0.05, -py];
        };
        const q = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], w = [[0, 0], [1, 0], [1, 1], [0, 1]];
        for (const k of [0, 2, 1, 0, 3, 2]) pos.push(...q[k]), uv.push(...w[k]);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      const o = new THREE.Mesh(g, grate());
      o.receiveShadow = true;
      o.name = "storm drains";
      group.add(o);
    }
    if (mine.guards.length) {
      const parts = mine.guards.flatMap(([x, y, turn]) => {
        m.makeRotationY(Math.PI / 2 - turn / 1000).setPosition(x / 10, up(x / 10, y / 10) + 0.1, -y / 10);
        return guardModel(THREE).map(g => g.applyMatrix4(m));
      });
      const o = new THREE.Mesh(mergeGeometries(THREE, parts), vertexLambert(THREE));
      o.castShadow = true;
      o.name = "crossing guards";
      o.visible = false;
      group.add(o);
    }
    return label(group, DETAIL_ILLUSTRATION);
  }

  // On duty from 7:45 to 9 and from 2:15 to 3:45 on a school day.
  let checked = 0;
  function frame(dt) {
    checked -= dt;
    if (checked > 0 || ctx.state.mode !== "illustrated") return;
    checked = 1;
    const picked = ctx.state.hour, w = picked === null || picked === undefined ? clockAt() : atHour(picked), h = w.hour;
    const on = w.day >= 1 && w.day <= 5 && (w.month <= 6 || w.month >= 9) && (h >= 7.75 && h < 9 || h >= 14.25 && h < 15.75);
    for (const t of ctx.W.tiles.values()) if (t.parts.details) for (const o of t.parts.details.children) if (o.name === "crossing guards") o.visible = on;
  }

  return {
    tile, frame,
    /** The caption for a mural, painted signal box or bike share station beside you, or null. */
    near(x, y) {
      const d = data.layers.details;
      let best = null;
      for (const [kind, a, b, , text] of (d && d.things) || []) {
        const r = {"signal box": 30, mural: 110, "bike share": 45}[d.thing_kinds[kind]];
        const far = r && text ? Math.hypot(a / 10 - x, b / 10 - y) : Infinity;
        if (far < r && (!best || far / r < best.d)) best = {d: far / r, kind: d.thing_kinds[kind], text};
      }
      if (!best) return null;
      if (best.kind === "bike share") return `Bluebikes: ${best.text.replace(/^\d+ /, "")}, ${parseInt(best.text, 10)} docks`;
      return best.kind === "mural" ? `Mural here: ${best.text}` : `On the signal box: ${best.text}`;
    },
  };
}
