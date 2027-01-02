// Canada geese, mallards, swans, herons, rabbits and squirrels, each only in the 500 ft squares of Newton where somebody has
// logged one on iNaturalist (data/newton/walk/wildlife.json.gz, newton_walk/wildlife.py), and likelier where many have.
// The animals themselves are illustration. Turkeys have a file of their own (turkeys.mjs), which asks `often` here.
//
// Interface: createWildlife(ctx) -> {frame(dt), often(animal, x, y) -> sightings round a point, come(animal, x, y), stats()}.
// Feet; world x east, y up, z south.
import {blob, block, label, mergeGeometries, rod, vertexLambert} from "./life-props.mjs";

export const WILDLIFE_ILLUSTRATION = "geese, ducks, swans, herons, rabbits and squirrels, where people have logged them on iNaturalist";
// group: how many together. on: where it stands. walk and run: ft a second. shy: how near it lets you come. wander: ft from its place.
export const ANIMALS = {
  goose: {group: [5, 14], on: "lawn", walk: 1.1, run: 5, shy: 12, wander: 26, feeds: 0.7},
  duck: {group: [2, 7], on: "water", walk: 0.8, run: 3, shy: 22, wander: 24, feeds: 0.1},
  swan: {group: [1, 2], on: "water", walk: 0.7, run: 2, shy: 18, wander: 34, feeds: 0.3},
  heron: {group: [1, 1], on: "shore", walk: 0.3, run: 2, shy: 30, wander: 5, feeds: 0.15},
  rabbit: {group: [1, 2], on: "lawn", walk: 2.5, run: 15, shy: 20, wander: 14, feeds: 0.75},
  squirrel: {group: [1, 3], on: "lawn", walk: 6, run: 14, shy: 13, wander: 24, feeds: 0.5},
};
const SEEN = 520, AFLOAT = -0.3; // the water lies that far under the street section (ground.mjs WATER_FT)

/** The body and the head of one animal at the origin, facing +x: {body, head, neck: [x, y] where the head turns, nod: how far it goes down}. */
export function animalParts(THREE, kind) {
  const tilt = (g, a) => (g.rotateZ(a), g), b = (p, r, c, s = 10) => blob(THREE, p, r, c, s), r = (p, q, a, e, c, s = 6) => rod(THREE, p, q, a, e, c, s);
  const join = (...g) => mergeGeometries(THREE, g);
  if (kind === "goose") return {
    body: join(tilt(b([0, 0, 0], [1.15, 0.56, 0.52], 0x7d6d59, 14), 0.1).translate(0, 1.35, 0), b([0.55, 1.3, 0], [0.55, 0.48, 0.46], 0xb9ab95), tilt(b([0, 0, 0], [0.85, 0.3, 0.1], 0x5f5142), 0.06).translate(-0.2, 1.48, 0.45),
      tilt(b([0, 0, 0], [0.85, 0.3, 0.1], 0x5f5142), 0.06).translate(-0.2, 1.48, -0.45), b([-1, 1.3, 0], [0.34, 0.3, 0.34], 0xece8de), block(THREE, [-1.35, 1.42, 0], [0.5, 0.08, 0.42], 0x1e1c1a),
      ...[0.2, -0.2].map(z => r([0.05, 0.95, z], [0.05, 0, z], 0.06, 0.05, 0x26231f, 5))),
    head: join(r([0, 0, 0], [0.22, 1.35, 0], 0.2, 0.12, 0x1b1917, 8), b([0.34, 1.42, 0], [0.27, 0.16, 0.14], 0x1b1917), b([0.28, 1.36, 0], [0.13, 0.15, 0.155], 0xeeeae0), r([0.55, 1.4, 0], [0.84, 1.34, 0], 0.08, 0.03, 0x1b1917, 5)),
    neck: [0.85, 1.55], nod: 2.25};
  if (kind === "duck") return {
    body: join(b([0, 0.2, 0], [0.72, 0.32, 0.36], 0xa9a69d, 12), b([0.42, 0.24, 0], [0.34, 0.3, 0.32], 0x5b3a28), b([-0.62, 0.3, 0], [0.2, 0.18, 0.2], 0x24211f), block(THREE, [-0.1, 0.34, 0], [0.5, 0.06, 0.74], 0x35507f)),
    head: join(r([0, 0, 0], [0.08, 0.34, 0], 0.13, 0.11, 0xe9e6dd), b([0.14, 0.44, 0], [0.19, 0.16, 0.14], 0x23573f), block(THREE, [0.4, 0.4, 0], [0.26, 0.06, 0.13], 0xd0a83c)), neck: [0.52, 0.34], nod: 1.9};
  if (kind === "swan") return {
    body: join(b([0, 0.45, 0], [1.6, 0.72, 0.8], 0xf4f2ec, 14), tilt(b([0, 0, 0], [1.25, 0.5, 0.22], 0xffffff), 0.16).translate(-0.3, 0.85, 0.52), tilt(b([0, 0, 0], [1.25, 0.5, 0.22], 0xffffff), 0.16).translate(-0.3, 0.85, -0.52), b([-1.5, 0.75, 0], [0.4, 0.2, 0.3], 0xf4f2ec)),
    head: join(r([0, 0, 0], [-0.12, 0.9, 0], 0.24, 0.17, 0xf6f4ef, 8), r([-0.12, 0.85, 0], [0.18, 1.75, 0], 0.17, 0.13, 0xf6f4ef, 8), b([0.34, 1.82, 0], [0.3, 0.18, 0.17], 0xf6f4ef), r([0.58, 1.78, 0], [0.96, 1.62, 0], 0.09, 0.04, 0xd9692c, 6), b([0.56, 1.88, 0], [0.09, 0.08, 0.07], 0x1b1917, 6)),
    neck: [1.25, 0.75], nod: 1.7};
  if (kind === "heron") return {
    body: join(tilt(b([0, 0, 0], [0.95, 0.4, 0.36], 0x77869a, 12), 0.35).translate(0, 2.5, 0), b([-0.85, 2.2, 0], [0.4, 0.16, 0.2], 0x56637a), ...[0.13, -0.13].map(z => r([0, 2.2, z], [0.04, 0, z], 0.045, 0.04, 0x6b6350, 5))),
    head: join(r([0, 0, 0], [0.34, 0.6, 0], 0.14, 0.1, 0x9aa3ad), r([0.34, 0.6, 0], [0.12, 1.3, 0], 0.1, 0.08, 0xaab1b7), b([0.24, 1.42, 0], [0.26, 0.11, 0.1], 0xe8e8e2), block(THREE, [0.06, 1.48, 0], [0.5, 0.05, 0.14], 0x22262c), r([0.44, 1.4, 0], [1.02, 1.32, 0], 0.06, 0.015, 0xc9a04a, 5)),
    neck: [0.75, 2.75], nod: 1.3};
  if (kind === "rabbit") return {
    body: join(tilt(b([0, 0, 0], [0.5, 0.33, 0.27], 0x8a7357, 12), -0.12).translate(0, 0.34, 0), b([-0.2, 0.28, 0.17], [0.27, 0.24, 0.13], 0x7c674e), b([-0.2, 0.28, -0.17], [0.27, 0.24, 0.13], 0x7c674e), b([-0.5, 0.36, 0], [0.12, 0.12, 0.11], 0xf1ede4, 8), ...[0.1, -0.1].map(z => r([0.3, 0.2, z], [0.36, 0, z], 0.06, 0.05, 0x8a7357, 5))),
    head: join(b([0.12, 0.08, 0], [0.22, 0.17, 0.15], 0x917a5d), ...[0.07, -0.07].map(z => tilt(b([0, 0, 0], [0.05, 0.26, 0.06], 0x9a8266, 7), 0.25).translate(0.02, 0.36, z)), ...[0.13, -0.13].map(z => b([0.18, 0.12, z], [0.03, 0.03, 0.02], 0x17130f, 5))), neck: [0.38, 0.46], nod: 0.9};
  return {
    body: join(tilt(b([0, 0, 0], [0.34, 0.17, 0.15], 0x85827b, 10), 0.25).translate(0, 0.27, 0), b([0.06, 0.2, 0], [0.24, 0.12, 0.1], 0xd9d5cb, 8), tilt(b([0, 0, 0], [0.13, 0.4, 0.13], 0x94918a, 9), 0.25).translate(-0.4, 0.46, 0), b([-0.56, 0.84, 0], [0.16, 0.13, 0.12], 0xa5a29a, 8), ...[0.08, -0.08].map(z => r([-0.12, 0.15, z], [-0.08, 0, z], 0.05, 0.04, 0x85827b, 5))),
    head: join(b([0.1, 0.05, 0], [0.15, 0.11, 0.1], 0x85827b), ...[0.05, -0.05].map(z => b([0.02, 0.17, z], [0.03, 0.06, 0.03], 0x85827b, 5)), ...[0.085, -0.085].map(z => b([0.14, 0.08, z], [0.02, 0.02, 0.02], 0x17130f, 5))), neck: [0.3, 0.38], nod: 0.9};
}

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const inRing = (x, y, r) => {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  return c;
};

export function createWildlife(ctx) {
  const {THREE, data} = ctx, kits = new Map(), groups = new Map(), timers = new Map(Object.keys(ANIMALS).map((k, i) => [k, 2 + i * 1.3]));
  let doc = null, water = null, clock = 0;
  const home = () => ctx.world.getObjectByName("street life");
  const counts = kind => {
    const held = data.layers.wildlife;
    if (held !== doc || !doc) {
      doc = held;
      groups.forEach((_, k) => leave(k));
      water = null;
      if (doc) doc.at = Object.fromEntries(Object.entries(doc.cells).map(([k, v]) => [k, new Map(Array.from({length: v.length / 3}, (_, i) => [v[3 * i] + "," + v[3 * i + 1], v[3 * i + 2]]))]));
    }
    return doc ? doc.at[kind] : new Map();
  };
  /** How many of an animal have been logged in the square a point is in, and a third as much for the squares round it. */
  function often(kind, x, y) {
    const m = counts(kind), i = Math.floor(x / 500), j = Math.floor(y / 500);
    let n = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) n += (m.get(i + a + "," + (j + b)) || 0) * (a || b ? 1 / 3 : 1);
    return n;
  }
  const wet = (x, y) => {
    water ??= ["city:ponds", "city:charles-river", "osm:water"].flatMap(k => data.layers[k] || []).filter(f => f.kind !== "line" && f.kind !== "point").flatMap(f => (typeof f.g[0] === "number" ? [f.g] : f.g.slice(0, 1))).map(r => {
      const b = [Infinity, Infinity, -Infinity, -Infinity];
      for (let k = 0; k < r.length; k += 2) (b[0] = Math.min(b[0], r[k])), (b[1] = Math.min(b[1], r[k + 1])), (b[2] = Math.max(b[2], r[k])), (b[3] = Math.max(b[3], r[k + 1]));
      return {r, b};
    });
    const a = x * 10, c = y * 10;
    return water.some(({r, b}) => a > b[0] && a < b[2] && c > b[1] && c < b[3] && inRing(a, c, r));
  };
  // Off the road, out of the water and not in a house; or in the water and a way from the bank; or just beside it.
  function stands(on, x, y) {
    const inWater = wet(x, y);
    if (on === "water") return inWater && [[9, 0], [-9, 0], [0, 9], [0, -9]].every(([a, b]) => wet(x + a, y + b));
    const life = ctx.get("life"), walls = ctx.get("movement");
    if (inWater || walls && walls.inside(x, y) || life && life.onPavement && life.onPavement(x, y)) return false;
    return on === "lawn" || [[7, 0], [-7, 0], [0, 7], [0, -7]].some(([a, b]) => wet(x + a, y + b));
  }

  function leave(kind) {
    const g = groups.get(kind);
    if (g) for (const a of g.list) a.group.parent && a.group.parent.remove(a.group);
    groups.delete(kind);
  }
  function arrive(kind, x, y, near = false) {
    const A = ANIMALS[kind], root = home();
    if (!root) return false;
    for (let tries = 0; tries < (near ? 400 : 60); tries++) {
      const a = Math.random() * 2 * Math.PI, d = near ? 25 + Math.random() * 190 : 90 + Math.random() * 300, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      if (!near && !(counts(kind).get(Math.floor(px / 500) + "," + Math.floor(py / 500)) > 0) || !stands(A.on, px, py)) continue;
      if (!kits.has(kind)) kits.set(kind, animalParts(THREE, kind));
      const kit = kits.get(kind), n = A.group[0] + Math.floor(Math.random() * (A.group[1] - A.group[0] + 1)) * (ctx.phone() ? 0.6 : 1) | 0, list = [];
      for (let i = 0; i < Math.max(1, n); i++) {
        const group = new THREE.Group(), mesh = g => {
          const m = new THREE.Mesh(g, vertexLambert(THREE));
          m.castShadow = true;
          return m;
        };
        const body = mesh(kit.body), head = mesh(kit.head);
        head.position.set(kit.neck[0], kit.neck[1], 0);
        group.add(body, head);
        group.scale.setScalar(0.92 + Math.random() * 0.16);
        label(group, WILDLIFE_ILLUSTRATION);
        const at = {group, head, x: px, y: py, h: Math.random() * 7, v: 0, goal: null, rest: Math.random() * 5, feed: Math.random() < A.feeds, nod: 0, step: Math.random() * 6};
        for (let t = 0; t < 12; t++) {
          const sx = px + (Math.random() - 0.5) * A.wander, sy = py + (Math.random() - 0.5) * A.wander;
          if (stands(A.on, sx, sy)) {
            [at.x, at.y] = [sx, sy];
            break;
          }
        }
        list.push(at);
        root.add(group);
      }
      groups.set(kind, {x: px, y: py, list});
      return true;
    }
    return false;
  }

  function frame(dt) {
    const root = home();
    if (!root || !root.visible || !ctx.ready() || ctx.state.mode !== "illustrated" || !data.layers.wildlife) return;
    clock += dt;
    const x = ctx.camera.position.x, y = -ctx.camera.position.z, picked = ctx.state.hour, hour = picked === null || picked === undefined ? 13 : Math.floor(picked % 24);
    for (const kind of Object.keys(ANIMALS)) {
      const A = ANIMALS[kind], g = groups.get(kind);
      if (!g) {
        timers.set(kind, timers.get(kind) - dt);
        if (timers.get(kind) > 0) continue;
        timers.set(kind, 6 + Math.random() * 5);
        // As likely as they are logged here, and at this hour of the day.
        const h = data.layers.wildlife.hours[kind], busy = (h[hour] + h[(hour + 1) % 24] + h[(hour + 23) % 24]) / (3 * Math.max(...h)), n = often(kind, x, y);
        if (n && Math.random() < Math.min(0.7, 0.12 + n * 0.05) * Math.min(1, busy * 1.6)) arrive(kind, x, y);
        continue;
      }
      if (Math.hypot(g.x - x, g.y - y) > SEEN) {
        leave(kind);
        continue;
      }
      for (const a of g.list) {
        const near = Math.hypot(a.x - x, a.y - y), flee = near < A.shy;
        a.rest -= dt;
        if (flee && !(a.goal && a.goal.flee)) {
          const u = (a.x - x) / (near || 1), v = (a.y - y) / (near || 1), turn = (Math.random() - 0.5) * 1.2, d = 18 + Math.random() * 14;
          a.goal = {x: a.x + (u * Math.cos(turn) - v * Math.sin(turn)) * d, y: a.y + (u * Math.sin(turn) + v * Math.cos(turn)) * d, flee: true};
        } else if (!a.goal && a.rest < 0) {
          a.rest = 2 + Math.random() * 7;
          a.feed = Math.random() < A.feeds;
          if (Math.random() < 0.55) a.goal = {x: g.x + (Math.random() - 0.5) * 2 * A.wander, y: g.y + (Math.random() - 0.5) * 2 * A.wander, flee: false};
        }
        let want = 0;
        if (a.goal) {
          const dx = a.goal.x - a.x, dy = a.goal.y - a.y;
          if (Math.hypot(dx, dy) < 1.2) a.goal = null;
          else {
            want = a.goal.flee ? A.run : A.walk;
            a.h += wrap(Math.atan2(dx, dy) - a.h) * Math.min(1, dt * (a.goal.flee ? 8 : 3));
          }
        }
        a.v += (want - a.v) * Math.min(1, dt * 5);
        const hop = kind === "rabbit" || kind === "squirrel" ? Math.abs(Math.sin(a.step)) : 1;
        if (a.v > 0.05) {
          const nx = a.x + Math.sin(a.h) * a.v * hop * dt, ny = a.y + Math.cos(a.h) * a.v * hop * dt;
          if (stands(A.on === "shore" ? "lawn" : A.on, nx, ny)) [a.x, a.y] = [nx, ny];
          else a.goal = null;
        }
        a.step += dt * (kind === "rabbit" || kind === "squirrel" ? 9 : a.v * 3);
        a.nod += ((a.feed && a.v < 0.3 && !flee ? 1 : 0) - a.nod) * Math.min(1, dt * 3);
        a.head.rotation.z = -a.nod * (animalNod(kind) + 0.12 * Math.sin(clock * 6 + a.step));
        const z = data.terrain.street(a.x, a.y) + (A.on === "water" ? AFLOAT + 0.03 * Math.sin(clock * 1.4 + a.step) : 0.3);
        a.group.position.set(a.x, z + (hop < 1 && a.v > 0.4 ? hop * (kind === "rabbit" ? 0.5 : 0.25) : 0), -a.y);
        a.group.rotation.y = Math.PI / 2 - a.h;
      }
    }
  }
  const animalNod = kind => kits.get(kind).nod;
  ctx.on("layers", () => [...groups.keys()].forEach(leave));

  return {
    frame, often,
    /** Have one kind come near (x, y), for probes and pictures. */
    come(kind, x, y) {
      counts(kind);
      leave(kind);
      return arrive(kind, x, y, true);
    },
    stats: () => Object.fromEntries([...groups].map(([k, g]) => [k, {n: g.list.length, at: [Math.round(g.x), Math.round(g.y)]}])),
  };
}
