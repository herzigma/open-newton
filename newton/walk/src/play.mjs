// Courts, fields and playgrounds: nets, hoops, goals, backstops, flags and play equipment
// (data/newton/walk/ground/play.json.gz, newton_walk/play.py). The colored surfaces and painted lines are laid with the
// ground (ground.mjs). Outlines, sports and colors are City records; the things standing on them are illustration.
//
// Interface: createPlay(ctx) -> {tile(t), near(x, y, r) -> {place, kind, d} or null}. Feet; world x east, y up, z south.
import {block, blob, label, mergeGeometries, rod, vertexLambert} from "./life-props.mjs";

export const PLAY_ILLUSTRATION = "nets, hoops, goals, backstops and play equipment at recorded courts, fields and playgrounds";
const STEEL = 0x8d9698, WHITE = 0xf1f0ea, WOOD = 0x8a6a48;
const BRIGHT = [0xc8402f, 0x2f6ea5, 0xe0a52a, 0x3b8a5a, 0x7b4f92, 0xd9692c, 0x2e8c93];

/**
 * One thing at the origin, its own x axis forward: {solid: [geometry], mesh: [geometry]}, mesh the see-through netting and
 * chain link. a, b and n are its sizes and which of its colors.
 */
export function thingModel(THREE, kind, a = 0, b = 0) {
  const solid = [], mesh = [];
  const post = (p, q, r = 0.12, c = STEEL, s = 6) => solid.push(rod(THREE, p, q, r, r, c, s));
  const sheet = (...p) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 1, 2, 0, 2, 3].flatMap(k => p[k])), 3));
    g.computeVertexNormals();
    mesh.push(g);
  };
  if (kind === "net") {
    const w = a / 2;
    for (const s of [w, -w]) post([0, 0, s], [0, b + 0.3, s], 0.13, 0x2f4a3c);
    sheet([0, 0.1, -w], [0, 0.1, w], [0, b, w], [0, b, -w]);
    solid.push(block(THREE, [0, b, 0], [0.12, 0.2, a], WHITE));
  } else if (kind === "hoop") {
    post([-4, 0, 0], [-4, 10.2, 0], 0.22);
    post([-4, 10.2, 0], [-0.2, 11.2, 0], 0.16);
    solid.push(block(THREE, [0, 11.4, 0], [0.16, 3.5, 6], WHITE), block(THREE, [0.1, 10.9, 0], [0.04, 0.12, 2], 0xb8452c), block(THREE, [0.1, 11.9, 0], [0.04, 0.12, 2], 0xb8452c));
    for (let k = 0; k < 10; k++) {
      const p = t => [0.95 + 0.75 * Math.cos(t), 10, 0.75 * Math.sin(t)], t0 = (k * Math.PI) / 5, t1 = ((k + 1) * Math.PI) / 5;
      post(p(t0), p(t1), 0.05, 0xd05a28, 4);
      const low = t => [0.95 + 0.45 * Math.cos(t), 8.6, 0.45 * Math.sin(t)];
      sheet(p(t0), p(t1), low(t1), low(t0));
    }
  } else if (kind === "goal") {
    const w = a / 2;
    for (const s of [w, -w]) {
      post([0, 0, s], [0, b, s], 0.17, WHITE);
      post([0, b, s], [2.5, b, s], 0.08, WHITE, 4);
      post([2.5, b, s], [6, 0, s], 0.08, WHITE, 4);
      sheet([0, 0, s], [6, 0, s], [2.5, b, s], [0, b, s]);
    }
    post([0, b, -w], [0, b, w], 0.17, WHITE);
    sheet([6, 0, -w], [6, 0, w], [2.5, b, w], [2.5, b, -w]);
    sheet([2.5, b, -w], [2.5, b, w], [0, b, w], [0, b, -w]);
  } else if (kind === "uprights") {
    post([5, 0, 0], [5, 8, 0], 0.3, 0xe3b92f, 8);
    post([5, 8, 0], [0, 10, 0], 0.26, 0xe3b92f, 8);
    post([0, 10, -11.65], [0, 10, 11.65], 0.2, 0xe3b92f);
    for (const s of [11.65, -11.65]) post([0, 10, s], [0, 30, s], 0.16, 0xe3b92f);
  } else if (kind === "base") solid.push(block(THREE, [0, 0.1, 0], [1.25, 0.2, 1.25], WHITE));
  else if (kind === "backstop") {
    const p = [[9, -22], [0, -9], [0, 9], [9, 22]];
    for (const [x, z] of p) post([x, 0, z], [x, 14, z], 0.14);
    for (let k = 0; k < 3; k++) {
      const [x0, z0] = p[k], [x1, z1] = p[k + 1];
      for (const h of [0.3, 7, 14]) post([x0, h, z0], [x1, h, z1], 0.07, STEEL, 4);
      sheet([x0, 0, z0], [x1, 0, z1], [x1, 14, z1], [x0, 14, z0]);
    }
  } else if (kind === "flag") {
    post([0, 0, 0], [0, 7, 0], 0.05, WHITE, 5);
    solid.push(block(THREE, [0.8, 6.4, 0], [1.6, 1.1, 0.04], 0xc8402f));
  } else if (kind === "tower") {
    const c = BRIGHT[a % 7], d = BRIGHT[(a + 2) % 7], e = BRIGHT[(a + 4) % 7];
    for (const [x, z] of [[-3, -3], [-3, 3], [3, -3], [3, 3]]) post([x, 0, z], [x, 10.5, z], 0.2, c, 8);
    solid.push(block(THREE, [0, 5, 0], [6.2, 0.3, 6.2], 0x6f7477));
    const roof = new THREE.ConeGeometry(5, 3, 4, 1);
    roof.rotateY(Math.PI / 4);
    roof.translate(0, 12, 0);
    solid.push(tinted(THREE, roof, d));
    for (const z of [3, -3]) for (let k = -2; k <= 2; k++) post([k * 1.2, 5.1, z], [k * 1.2, 8, z], 0.05, e, 4);
    for (const z of [3, -3]) post([-3, 8, z], [3, 8, z], 0.08, e, 4);
    // The slide, down the front; the ladder, up the back.
    for (const z of [1.1, -1.1]) post([3, 5.6, z], [11, 0.9, z], 0.14, e);
    const chute = new THREE.BoxGeometry(9.3, 0.15, 2.1);
    chute.rotateZ(-Math.atan2(4.6, 8));
    chute.translate(7, 3, 0);
    solid.push(tinted(THREE, chute, e));
    for (const z of [1, -1]) post([-5, 0, z], [-3, 5.3, z], 0.1, c);
    for (let k = 1; k < 6; k++) post([-5 + k * 0.38, k, -1], [-5 + k * 0.38, k, 1], 0.07, c, 4);
  } else if (kind === "swings") {
    const c = BRIGHT[a % 7];
    for (const z of [-11, 0, 11]) for (const x of [3.4, -3.4]) post([x, 0, z], [0, 8.4, z], 0.15, c);
    post([0, 8.4, -11.4], [0, 8.4, 11.4], 0.17, c);
    for (const z of [-7.4, -3.6, 3.6, 7.4]) {
      for (const s of [0.75, -0.75]) post([0, 8.3, z + s], [0, 1.7, z + s], 0.03, 0x5a5f61, 3);
      solid.push(block(THREE, [0, 1.65, z], [0.6, 0.12, 1.6], 0x2b2d2e));
    }
  } else if (kind === "climber") {
    // A dome of bars.
    const c = BRIGHT[a % 7], at = (i, k) => [5 * Math.cos(i) * Math.cos(k), 4.6 * Math.sin(k), 5 * Math.sin(i) * Math.cos(k)], rows = [0, 0.5, 1, 1.35];
    for (let i = 0; i < 8; i++) {
      const u = (i * Math.PI) / 4, v = ((i + 1) * Math.PI) / 4;
      for (let k = 0; k < 3; k++) {
        post(at(u, rows[k]), at(u, rows[k + 1]), 0.09, c, 5);
        post(at(u, rows[k + 1]), at(v, rows[k + 1]), 0.08, c, 5);
      }
    }
  } else if (kind === "spring") {
    const c = BRIGHT[a % 7];
    post([0, 0, 0], [0, 1.2, 0], 0.28, 0x3c4042, 8);
    solid.push(blob(THREE, [0, 2, 0], [1.5, 0.7, 0.45], c), blob(THREE, [1.35, 2.9, 0], [0.55, 0.5, 0.35], c));
    post([0.9, 2.9, -0.7], [0.9, 2.9, 0.7], 0.06, 0x3c4042, 4);
  }
  return {solid, mesh};
}
function tinted(THREE, g, hex) {
  const c = new THREE.Color(hex), q = g.index ? g.toNonIndexed() : g, n = q.attributes.position.count;
  q.setAttribute("color", new THREE.BufferAttribute(new Float32Array(Array.from({length: n}, () => [c.r, c.g, c.b]).flat()), 3));
  q.deleteAttribute("uv");
  return q;
}

export function createPlay(ctx) {
  const {THREE, data} = ctx;
  let byTile = null, from = null, netting = null;
  function index() {
    const play = data.layers.play;
    if (from === play && byTile) return byTile;
    from = play;
    byTile = new Map();
    for (const q of (play && play.things) || []) {
      const k = Math.floor(q[1] / 10000) + "_" + Math.floor(q[2] / 10000);
      if (!byTile.has(k)) byTile.set(k, []);
      byTile.get(k).push(q);
    }
    return byTile;
  }
  function material() {
    if (!netting) {
      netting = new THREE.MeshLambertMaterial({color: 0x59615f, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false});
      netting.userData.shared = true;
    }
    return netting;
  }
  function tile(t) {
    const list = ctx.state.mode === "illustrated" ? index().get(t.key) : null;
    if (!list) return null;
    const solid = [], mesh = [], m = new THREE.Matrix4();
    for (const [kind, x10, y10, turn, a, b] of list) {
      const x = x10 / 10, y = y10 / 10, models = thingModel(THREE, kind, kind === "tower" || kind === "swings" || kind === "climber" || kind === "spring" ? Math.round(a / 10) : a / 10, b / 10);
      m.makeRotationY(turn / 1000).setPosition(x, data.terrain.street(x, y) + 0.36, -y);
      for (const g of models.solid) solid.push(g.applyMatrix4(m));
      for (const g of models.mesh) mesh.push(g.applyMatrix4(m));
    }
    const group = new THREE.Group();
    group.name = "play";
    const body = new THREE.Mesh(mergeGeometries(THREE, solid), vertexLambert(THREE));
    body.castShadow = body.receiveShadow = true;
    body.name = "courts and play equipment";
    group.add(body);
    if (mesh.length) {
      const net = new THREE.Mesh(mergeGeometries(THREE, mesh), material());
      net.name = "nets and chain link";
      group.add(net);
    }
    return label(group, PLAY_ILLUSTRATION);
  }
  return {
    tile,
    /** The nearest court, field or playground with a name, within r ft. */
    near(x, y, r = 150) {
      let best = null;
      for (const [place, kind, a, b] of (data.layers.play && data.layers.play.places) || []) {
        const d = Math.hypot(a / 10 - x, b / 10 - y);
        if (d < r && (!best || d < best.d)) best = {place, kind, d};
      }
      return best;
    },
  };
}
