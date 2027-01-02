// Newton's cemeteries: headstones, mausoleums, and the mound tombs and fieldstone walls of the old burying grounds
// (data/newton/walk/graves.json.gz, newton_aerial/graves.py).
//
// In Newton, Calvary and St. Mary's cemeteries each stone stands where the 2025 aerial photographs show one, at its size,
// heading and shade. In the three old burying grounds the number of slates and marbles is on record and their places are not.
// What shape a stone was cut to is illustration everywhere, and no name is drawn.
//
// Interface: createGraves(ctx) -> {tile(t), near(x, y) -> a caption or null}. Feet; world x east, y up, z south.
import {TILE_FT} from "./geo.mjs";
import {block, label, mergeGeometries, vertexLambert} from "./life-props.mjs";

export const GRAVE_ILLUSTRATION = "the shapes of headstones, mausoleums and tombs, and where each stone of the three old burying grounds stands";
const NAMES = {"River St Cemetery": "West Parish Burying Ground", "Evergreen St Cemetery": "South Burying Ground", "St. Marys Cemetery": "St. Mary's Cemetery"};
const SUNK = 0.5;                                  // ft of a stone below the grass, for the slope under it
const frac = (a, b = 0) => {
  const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** The name of a shape for a stone: how high and long it is decides, then chance. `old` = slate or marble of a burying ground. */
export function cut(long, high, tone, chance) {
  if (high < 0.6) return "flush";
  if (tone === 6) return "slate";
  if (high >= 4 && high > 1.7 * long) return chance < 0.3 ? "cross" : "obelisk";
  if (tone === 0 && long < 2.7) return chance < 0.6 ? "round" : "tablet";
  return long < 2.1 ? (chance < 0.45 ? "round" : "tablet") : chance < 0.4 ? "serpentine" : "die";
}

/** A model one foot long, wide and high, standing on y = 0 and sunk below it. Base courses are a shade darker. */
export function stoneModel(THREE, kind) {
  const parts = [];
  const shade = (g, v) => {
    const n = g.attributes.position.count;
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(3 * n).fill(v), 3));
    return g;
  };
  const slab = (w, h, d, y, v) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(0, y + h / 2, 0);
    parts.push(shade(g.toNonIndexed(), v));
  };
  const face = (draw, y0, w = 1, d = 1, v = 1) => {
    const s = new THREE.Shape();
    draw(s);
    const g = new THREE.ExtrudeGeometry(s, {depth: d, bevelEnabled: false, curveSegments: 5});
    g.scale(w, 1, 1);
    g.translate(0, y0, -d / 2);
    parts.push(shade(g.index ? g.toNonIndexed() : g, v));
  };
  const arch = (shoulder, from) => s => {          // a round head, on square shoulders where there are any
    const r = 0.5 - shoulder, k = 1 - from;
    s.moveTo(-0.5, -SUNK);
    s.lineTo(0.5, -SUNK);
    s.lineTo(0.5, from);
    if (shoulder) s.lineTo(r, from);
    for (let i = 1; i < 8; i++) s.lineTo(r * Math.cos((i * Math.PI) / 8), from + k * Math.sin((i * Math.PI) / 8));
    if (shoulder) s.lineTo(-r, from);
    s.lineTo(-0.5, from);
  };
  if (kind === "flush") slab(1, 1 + SUNK, 1, -SUNK, 1);
  else if (kind === "slate") face(arch(0.16, 0.78), 0);
  else if (kind === "round") face(arch(0, 0.76), 0);
  else if (kind === "tablet") slab(1, 1 + SUNK, 1, -SUNK, 1);
  else if (kind === "obelisk") {
    slab(1, 0.12 + SUNK, 1, -SUNK, 0.84);
    slab(0.78, 0.16, 0.78, 0.12, 0.94);
    const shaft = new THREE.CylinderGeometry(0.2, 0.4, 0.62, 4, 1), tip = new THREE.ConeGeometry(0.2 * 1.02, 0.1, 4, 1);
    for (const [g, y] of [[shaft, 0.59], [tip, 0.95]]) {
      g.rotateY(Math.PI / 4);
      g.translate(0, y, 0);
      const flat = g.toNonIndexed();
      flat.computeVertexNormals();
      parts.push(shade(flat, 1));
    }
  } else if (kind === "cross") {
    slab(1, 0.14 + SUNK, 1, -SUNK, 0.84);
    slab(0.66, 0.1, 0.8, 0.14, 0.94);
    slab(0.24, 0.76, 0.5, 0.24, 1);
    slab(0.84, 0.13, 0.5, 0.68, 1);
  } else {
    slab(1, 0.2 + SUNK, 1, -SUNK, 0.86);
    if (kind === "die") slab(0.82, 0.8, 0.66, 0.2, 1);
    else face(s => {
      s.moveTo(-0.5, 0);
      s.lineTo(0.5, 0);
      s.lineTo(0.5, 0.62);
      for (let i = 1; i < 10; i++) s.lineTo(0.5 - i / 10, 0.62 + 0.18 * Math.sin((i * Math.PI) / 10) ** 1.5);
      s.lineTo(-0.5, 0.62);
    }, 0.2, 0.82, 0.66);
  }
  return mergeGeometries(THREE, parts);
}

/** A small granite temple in feet, its door to +x: steps, walls, pilasters, bronze doors, a low gable. */
export function mausoleum(THREE, deep, wide, high) {
  const out = [], W = 0xc9c7c0, D = 0xb4b2ab, box = (at, size, c) => out.push(block(THREE, at, size, c)), wall = high * 0.72;
  box([0, 0, 0], [deep + 1.2, 1.6, wide + 1.2], D);
  box([0, wall / 2 + 0.6, 0], [deep - 0.9, wall, wide - 0.5], W);
  for (const s of [1, -1]) for (const e of [1, -1]) box([(s * (deep - 1.3)) / 2, wall / 2 + 0.6, (e * (wide - 1.2)) / 2], [1.1, wall, 1.1], 0xd5d3cc);
  box([0, wall + 0.95, 0], [deep + 0.3, 0.9, wide + 0.3], 0xd5d3cc);
  const rise = Math.max(1.2, high - wall - 1.4), s = new THREE.Shape();
  s.moveTo(-wide / 2 - 0.3, 0);
  s.lineTo(wide / 2 + 0.3, 0);
  s.lineTo(0, rise);
  const g = new THREE.ExtrudeGeometry(s, {depth: deep + 0.6, bevelEnabled: false});
  g.translate(0, 0, -(deep + 0.6) / 2);
  g.rotateY(Math.PI / 2);
  g.translate(0, wall + 1.4, 0);
  const n = g.attributes.position.count, c = new THREE.Color(0xbdbbb4);
  g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(3 * n).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
  out.push(g);
  const door = Math.min(7, wall - 0.8);
  box([deep / 2 - 0.42, 0.8 + door / 2, 0], [0.12, door, Math.min(3.6, wide * 0.4)], 0x4d6a5b);
  box([deep / 2 - 0.36, 0.8 + door / 2, 0], [0.1, door, 0.1], 0x2f4439);
  box([deep / 2 + 0.6, 0.25, 0], [1.3, 0.9, Math.min(5, wide * 0.6)], 0xc2c0b9);
  return out;
}

/** An octagonal granite shaft on a die and plinth, in feet. */
export function shaft(THREE, wide, high) {
  const out = [], box = (w, y, h, c) => out.push(block(THREE, [0, y + h / 2, 0], [w, h, w], c)), foot = high * 0.3;
  box(wide, -1, 2, 0xa3a19a);
  box(wide * 0.78, 1, 1.3, 0xb0aea7);
  box(wide * 0.54, 2.3, foot - 3.1, 0xbab8b1);
  box(wide * 0.66, foot - 0.8, 0.8, 0xc2c0b9);
  const tint = (g, hex) => {
    const c = new THREE.Color(hex), f = g.toNonIndexed(), n = f.attributes.position.count;
    f.computeVertexNormals();
    f.setAttribute("color", new THREE.BufferAttribute(new Float32Array(3 * n).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
    return f;
  };
  const r = wide * 0.24, tall = high - foot, body = new THREE.CylinderGeometry(r * 0.62, r, tall * 0.93, 8, 1), tip = new THREE.ConeGeometry(r * 0.63, tall * 0.07, 8, 1);
  body.translate(0, foot + tall * 0.465, 0);
  tip.translate(0, high - tall * 0.035, 0);
  out.push(tint(body, 0xbcbab3), tint(tip, 0xbcbab3));
  return out;
}

export function createGraves(ctx) {
  const {THREE, data} = ctx, models = {};
  let byTile = null, stone = null;
  function index() {
    if (byTile) return byTile;
    byTile = new Map();
    const d = data.layers.graves;
    if (!d) return byTile;
    const at = (x, y) => {
      const key = Math.floor(x / TILE_FT) + "_" + Math.floor(y / TILE_FT);
      if (!byTile.has(key)) byTile.set(key, {stones: [], tombs: [], mounds: [], walls: [], monuments: []});
      return byTile.get(key);
    };
    for (const [i, j, ...v] of d.cells) {
      const mine = at(i * d.cell_ft, j * d.cell_ft);
      for (let k = 0; k < v.length; k += 7) mine.stones.push([i * d.cell_ft + v[k] / 10, j * d.cell_ft + v[k + 1] / 10, v[k + 2] / 10, v[k + 3] / 10, v[k + 4], v[k + 5] / 10, v[k + 6]]);
    }
    for (const t of d.tombs) at(t[1] / 10, t[2] / 10).tombs.push(t);
    for (const t of d.monuments) at(t[1] / 10, t[2] / 10).monuments.push(t);
    for (const t of d.mounds) at(t[0] / 10, t[1] / 10).mounds.push(t);
    for (const [high, ...line] of d.walls)
      for (let k = 0; k + 3 < line.length; k += 2) at(line[k] / 10, line[k + 1] / 10).walls.push([high / 10, ...line.slice(k, k + 4).map(c => c / 10)]);
    return byTile;
  }

  function tile(t) {
    const mine = ctx.state.mode === "illustrated" ? index().get(t.key) : null;
    if (!mine) return null;
    const group = new THREE.Group(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), size = new THREE.Vector3();
    const ground = (x, y) => data.terrain.street(x, y) + 0.25, c = new THREE.Color(), tones = data.layers.graves.tones, sorts = new Map(), solid = [];
    group.name = "cemetery";
    for (const s of mine.stones) {
      const kind = cut(s[2], s[5], s[6], frac(s[0], s[1]));
      sorts.set(kind, [...(sorts.get(kind) || []), s]);
    }
    if (!stone) {
      stone = new THREE.MeshLambertMaterial({vertexColors: true});
      stone.userData.shared = true;
    }
    for (const [kind, list] of sorts) {
      const mesh = new THREE.InstancedMesh((models[kind] ??= stoneModel(THREE, kind)).clone(), stone, list.length), square = kind === "obelisk" || kind === "cross";
      list.forEach(([x, y, long, wide, turn, high, tone], i) => {
        const r = frac(y, x), plain = kind === "slate" || kind === "round" || kind === "tablet";
        q.setFromAxisAngle(up, (turn * Math.PI) / 180);
        // Seen from above, a stone with a base is as wide as its base.
        size.set(long, high, plain ? Math.min(wide, 0.55) : kind === "flush" ? wide : square ? Math.min(long, Math.max(wide, 0.7 * long)) : Math.max(1, Math.min(wide, 2.2)));
        mesh.setMatrixAt(i, m.compose(at.set(x, ground(x, y), -y), q, size));
        mesh.setColorAt(i, c.set(tones[tone]).multiplyScalar(0.86 + 0.2 * r));
      });
      mesh.castShadow = kind !== "flush";
      mesh.receiveShadow = true;
      mesh.name = "headstones, " + kind;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
    const put = (parts, x, y, turn, z = ground(x, y)) => {
      m.makeRotationY((turn * Math.PI) / 180).setPosition(x, z, -y);
      for (const g of parts) solid.push(g.applyMatrix4(m));
    };
    for (const [, x, y, long, wide, turn, high, door] of mine.tombs) {
      // The door goes on the side of the building nearest to where it looks.
      const quarter = Math.round((door - turn) / 90), along = quarter % 2 === 0;
      put(mausoleum(THREE, (along ? long : wide) / 10, (along ? wide : long) / 10, high / 10), x / 10, y / 10, turn + quarter * 90);
    }
    for (const [, x, y, wide, high] of mine.monuments) put(shaft(THREE, wide / 10, high / 10), x / 10, y / 10, 0);
    for (const [x10, y10, wide10, deep10, turn, high10, front] of mine.mounds) {
      const wide = wide10 / 10, deep = deep10 / 10, high = high10 / 10, parts = [], stoneFront = front === "brick" ? 0x8d5b48 : 0xa9a69d;
      parts.push(block(THREE, [0, high / 2 - 0.4, 0], [0.9, high + 0.8, wide], stoneFront));
      parts.push(block(THREE, [0.1, high - 0.2, 0], [1, 0.7, wide * 0.72], 0xbab7ae), block(THREE, [0.44, high * 0.4, 0], [0.1, high * 0.72, 2.6], 0x6d6a63));
      // Grass over the vault, sloping down to the back.
      const s = new THREE.Shape([[0, -1], [0, high + 0.35], [-deep * 0.35, high + 0.1], [-deep * 1.25, -1]].map(([a, b]) => new THREE.Vector2(a, b)));
      const g = new THREE.ExtrudeGeometry(s, {depth: wide, bevelEnabled: false}), n = g.attributes.position.count, green = new THREE.Color(0x46602c);
      g.translate(-0.3, 0, -wide / 2);
      g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(3 * n).map((_, i) => [green.r, green.g, green.b][i % 3]), 3));
      parts.push(g);
      put(parts, x10 / 10, y10 / 10, turn);
    }
    for (const [high, ax, ay, bx, by] of mine.walls) {
      // Dry-laid fieldstone: rough courses, each stone its own length, height and shade.
      const L = Math.hypot(bx - ax, by - ay), turn = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI, rows = Math.max(2, Math.round(high / 0.95));
      for (let row = 0; row < rows; row++)
        for (let d = 0; d < L - 0.1;) {
          const r = frac(ax + d, by + row), s = frac(ay + row, bx + d), long = Math.min(L - d, 1.1 + 1.5 * r), x = ax + ((bx - ax) * (d + long / 2)) / L, y = ay + ((by - ay) * (d + long / 2)) / L;
          const tall = (high / rows) * (0.94 + 0.22 * s), at = row ? (high / rows) * (row + 0.5) : tall / 2 - 0.3;
          put([block(THREE, [0, at, 0.24 * (r - 0.5)], [long - 0.06, row ? tall : tall + 0.6, 1.9 - 0.2 * row + 0.3 * s], [0x8b8880, 0x77746c, 0x989489, 0x85796b, 0x6f6f6c][Math.floor(5 * frac(r, s))])], x, y, turn);
          d += long;
        }
    }
    if (solid.length) {
      const body = new THREE.Mesh(mergeGeometries(THREE, solid), vertexLambert(THREE));
      body.castShadow = body.receiveShadow = true;
      body.name = "tombs and walls";
      group.add(body);
    }
    return label(group, GRAVE_ILLUSTRATION);
  }

  return {
    tile,
    /** The monument beside you, or the cemetery you stand in, or null. */
    near(x, y) {
      for (const [name, a, b] of (data.layers.graves && data.layers.graves.monuments) || []) if (Math.hypot(a / 10 - x, b / 10 - y) < 60) return name;
      for (const f of data.layers["city:cemeteries"] || [])
        for (const rings of f.g) {
          const r = Array.isArray(rings[0]) ? rings[0] : rings;
          let inside = false;
          for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
            if (r[i + 1] > y * 10 !== r[j + 1] > y * 10 && x * 10 < ((r[j] - r[i]) * (y * 10 - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
          if (inside) return NAMES[f.p.NAME] || f.p.NAME;
        }
      return null;
    },
  };
}
