// Wild turkeys, which walk Newton's quiet streets as if they owned them. Illustration, but for where: they come oftener
// where people have logged them on iNaturalist (wildlife.mjs).
//
// A flock of three to nine keeps to one quiet street near the walker: along the grass beside it, pecking, now and then
// across the road in a line while the cars wait (life.mjs asks inRoad()). A tom fans his tail when somebody comes near;
// nearer still, they all hurry off. They roost by night, so an hour picked after dark has none.
//
// Interface: createTurkeys(ctx) -> {frame(dt), inRoad() -> [{at: {x, y}}], stats(), come(x, y)}. Feet; world x east, y up, z south.
import {blob, block, label, mergeGeometries, rod, vertexLambert} from "./life-props.mjs";
import {along} from "./life-streets.mjs";

export const TURKEY_ILLUSTRATION = "wild turkeys on quiet streets";
const FLOCK = [3, 9], SEEN = 620, WALK = 1.9, HURRY = 6.5;
const BRONZE = 0x4a3a2c, DARK = 0x2c241e, RUST = 0x7a4a2c, BUFF = 0xb9a083, SKIN = 0xa9555a, BLUE = 0x7fa0b8, LEG = 0xb07a72;

/** The parts of one bird, standing at the origin and facing +x: {body, fan, head, leg} geometries. A tom is larger and darker. */
export function turkeyParts(THREE, tom) {
  const k = tom ? 1.25 : 1, body = tom ? DARK : BRONZE, g = {};
  const tilt = (h, a) => {
    h.rotateZ(a);
    return h;
  };
  // Breast, back and folded wings; the tail closed behind.
  g.body = mergeGeometries(THREE, [
    tilt(blob(THREE, [0, 0, 0], [0.95 * k, 0.62 * k, 0.58 * k], body, 14), 0.22).translate(0, 1.75 * k, 0),
    tilt(blob(THREE, [0, 0, 0], [0.55 * k, 0.55 * k, 0.5 * k], tom ? 0x3b2d22 : 0x5b4734, 12), 0).translate(0.5 * k, 1.72 * k, 0),
    ...[1, -1].map(s => tilt(blob(THREE, [0, 0, 0], [0.72 * k, 0.36 * k, 0.13 * k], RUST, 10), 0.12).translate(-0.12 * k, 1.78 * k, s * 0.53 * k)),
    ...(tom ? [rod(THREE, [0.98 * k, 1.6 * k, 0], [1.08 * k, 0.95 * k, 0], 0.05, 0.03, 0x15110e, 4)] : [])]);
  // Five feathers, a little spread, with the pale band at the end.
  g.tail = mergeGeometries(THREE, [-2, -1, 0, 1, 2].flatMap(i => [[-0.5, 1.05, body], [-1.06, 0.1, BUFF]].map(([x, l, c]) =>
    block(THREE, [x * k, 0, 0], [l * k, 0.06, 0.2 * k], c).rotateY(i * 0.11).rotateZ(0.22 - Math.abs(i) * 0.03).translate(-0.72 * k, 1.72 * k, 0))));
  // The fan, up and open: each feather dark, barred with rust, tipped with buff.
  const fan = [];
  for (let i = -8; i <= 8; i++) {
    const a = i * 0.155;
    for (const [r, l, w, c] of [[0.75, 1.1, 0.34, i % 2 ? 0x3a2c22 : 0x46352a], [1.4, 0.16, 0.38, RUST], [1.54, 0.14, 0.4, BUFF]])
      fan.push(block(THREE, [0, r * k, 0], [0.05, l * k, w * k], c).rotateX(a).translate(-0.85 * k - Math.abs(i) * 0.004, 1.75 * k, 0));
  }
  g.fan = mergeGeometries(THREE, fan);
  // Neck and head from the shoulder, so that they nod and peck from there.
  g.head = mergeGeometries(THREE, [rod(THREE, [0, 0, 0], [0.3 * k, 0.95 * k, 0], 0.17 * k, 0.09 * k, tom ? 0x5d4038 : 0x6a5340, 7), rod(THREE, [0.3 * k, 0.9 * k, 0], [0.34 * k, 1.2 * k, 0], 0.09 * k, 0.08 * k, SKIN, 6),
    blob(THREE, [0.42 * k, 1.27 * k, 0], [0.19 * k, 0.13 * k, 0.11 * k], BLUE, 8), rod(THREE, [0.56 * k, 1.27 * k, 0], [0.74 * k, 1.22 * k, 0], 0.05 * k, 0.015, 0xc9b070, 5),
    ...(tom ? [blob(THREE, [0.5 * k, 1.08 * k, 0], [0.07, 0.17, 0.06], 0xc23b35, 6)] : [])]);
  g.leg = mergeGeometries(THREE, [blob(THREE, [0, -0.2 * k, 0], [0.2 * k, 0.34 * k, 0.17 * k], body, 8), rod(THREE, [0, -0.4 * k, 0], [-0.05 * k, -0.85 * k, 0], 0.045, 0.04, LEG, 5), rod(THREE, [-0.05 * k, -0.85 * k, 0], [0, -1.3 * k, 0], 0.04, 0.035, LEG, 5),
    ...[-0.5, 0, 0.5].map(a => rod(THREE, [0, -1.3 * k, 0], [0.26 * k * Math.cos(a), -1.33 * k, 0.26 * k * Math.sin(a)], 0.03, 0.02, LEG, 4)), rod(THREE, [0, -1.3 * k, 0], [-0.12 * k, -1.33 * k, 0], 0.03, 0.02, LEG, 4)]);
  return {...g, size: k};
}

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export function createTurkeys(ctx) {
  const {THREE, data} = ctx;
  let kit = null, flock = null, look = 2, clock = 0;
  const parts = () => (kit ??= [turkeyParts(THREE, false), turkeyParts(THREE, true)]);
  const home = () => ctx.world.getObjectByName("street life");

  function bird(tom) {
    const p = parts()[tom ? 1 : 0], k = p.size, group = new THREE.Group(), mat = vertexLambert(THREE);
    const mesh = g => {
      const m = new THREE.Mesh(g, mat);
      m.castShadow = true;
      return m;
    };
    const body = mesh(p.body), tail = mesh(p.tail), fan = mesh(p.fan), head = mesh(p.head), legs = [mesh(p.leg), mesh(p.leg)];
    head.position.set(0.62 * k, 1.95 * k, 0);
    legs.forEach((l, i) => l.position.set(0, 1.33 * k, (i ? -1 : 1) * 0.24 * k));
    fan.visible = false;
    group.add(body, tail, fan, head, ...legs);
    label(group, TURKEY_ILLUSTRATION);
    return {group, body, tail, fan, head, legs, tom, k, x: 0, y: 0, h: 0, v: 0, step: Math.random() * 6, peck: 0, rest: Math.random() * 4, show: 0};
  }

  // A flock on a quiet street in reach: {edge, dir, s, side, birds, cross}. The flock has a place on the street and a side of it; each
  // bird keeps a place of its own round that.
  function gather(x, y, near = false) {
    const life = ctx.get("life"), root = home();
    const streets = life && life.quietStreets ? life.quietStreets(x, y, near ? 260 : 420) : [];
    if (!root || !streets.length) return;
    const p = {};
    for (let tries = 0; tries < 90; tries++) {
      const edge = streets[Math.floor(Math.random() * streets.length)], s = Math.random() * edge.len;
      along(edge, s, p);
      const d = Math.hypot(p.x - x, p.y - y), side = Math.random() < 0.5 ? 1 : -1;
      if (d < (near ? 30 : 110) || d > (near ? 240 : 400) || edge.len < 80) continue;
      const n = FLOCK[0] + Math.floor(Math.random() * (ctx.phone() ? 4 : FLOCK[1] - FLOCK[0] + 1));
      flock = {edge, dir: Math.random() < 0.5 ? 1 : -1, s, side, off: 0, cross: 12 + Math.random() * 25, birds: []};
      flock.off = lane();
      for (let i = 0; i < n; i++) {
        const b = bird(i === 0 || (i === 1 && n > 5));
        b.back = i * 2.6 + Math.random() * 2;
        b.out = (Math.random() - 0.5) * 7;
        [b.x, b.y] = spot(b);
        b.h = Math.atan2(p.dx * flock.dir, p.dy * flock.dir);
        flock.birds.push(b);
        root.add(b.group);
      }
      return;
    }
  }
  const lane = () => flock.side * (flock.edge.width / 2 + 7);
  function spot(b) {
    const e = flock.edge, p = along(e, Math.max(0, Math.min(e.len, flock.s - flock.dir * b.back)), {});
    const off = flock.off + b.out * (Math.abs(flock.off) < e.width / 2 ? 0.35 : 1);
    return [p.x + p.dy * off, p.y - p.dx * off];
  }
  function scatter() {
    for (const b of flock.birds) b.group.parent && b.group.parent.remove(b.group);
    flock = null;
  }

  function frame(dt) {
    const root = home();
    if (!root || !root.visible || !ctx.ready() || ctx.state.mode !== "illustrated") return;
    clock += dt;
    const x = ctx.camera.position.x, y = -ctx.camera.position.z, dark = ctx.state.hour !== null && ctx.state.hour !== undefined && (ctx.state.hour % 24 < 6 || ctx.state.hour % 24 >= 19);
    if (flock && (dark || Math.hypot(flock.birds[0].x - x, flock.birds[0].y - y) > SEEN)) scatter();
    if (!flock) {
      look -= dt;
      if (look > 0 || dark) return;
      look = 5;
      // Oftener where people have logged them, and now and then anywhere.
      const seen = ctx.get("wildlife").often("turkey", x, y);
      if (Math.random() < Math.min(0.75, 0.08 + 0.12 * seen)) gather(x, y);
      return;
    }
    const e = flock.edge, near = Math.min(...flock.birds.map(b => Math.hypot(b.x - x, b.y - y))), scared = near < 11;
    // The flock ambles on, stops to feed, and turns round where its street ends.
    flock.rest = (flock.rest || 0) - dt;
    if (flock.rest < -14) flock.rest = 4 + Math.random() * 7;
    const pace = scared ? HURRY * 0.8 : flock.rest > 0 && Math.abs(flock.off - lane()) < 1 ? 0 : WALK * 0.75;
    flock.s += flock.dir * pace * dt;
    if (flock.s > e.len - 12 || flock.s < 12) {
      flock.s = Math.max(12, Math.min(e.len - 12, flock.s));
      flock.dir = -flock.dir;
    }
    flock.cross -= dt;
    if (flock.cross < 0) {
      flock.cross = 30 + Math.random() * 40;
      flock.side = -flock.side;
    }
    const to = lane() - flock.off;
    flock.off += Math.sign(to) * Math.min(Math.abs(to), 1.5 * dt);
    const walls = ctx.get("movement");
    for (const b of flock.birds) {
      const [tx, ty] = spot(b);
      let dx = tx - b.x, dy = ty - b.y, d = Math.hypot(dx, dy);
      const from = Math.hypot(b.x - x, b.y - y);
      if (from < 11) {
        // Away from whoever that is.
        dx = b.x - x;
        dy = b.y - y;
        d = 30;
      }
      b.rest -= dt;
      const want = from < 11 ? HURRY : d > 14 ? HURRY * 0.5 : d > 2.2 ? WALK * (0.8 + 0.06 * d) : 0;
      if (want === 0 && b.rest < -3 - Math.random() * 6) b.rest = 1.5 + Math.random() * 3;
      b.v += (want - b.v) * Math.min(1, dt * 3);
      if (d > 0.5 && want > 0) b.h += wrap(Math.atan2(dx, dy) - b.h) * Math.min(1, dt * 3.2);
      const nx = b.x + Math.sin(b.h) * b.v * dt, ny = b.y + Math.cos(b.h) * b.v * dt;
      if (!(walls && walls.inside(nx, ny))) [b.x, b.y] = [nx, ny];
      else b.h += dt * 2;
      const onRoad = Math.abs(flock.off) < e.width / 2;
      b.inRoad = onRoad;
      // A tom struts when somebody is about, and stands to do it.
      b.show += ((b.tom && from < 45 && from > 11 ? 1 : 0) - b.show) * Math.min(1, dt * 2);
      b.fan.visible = b.show > 0.05;
      b.fan.scale.setScalar(Math.max(0.05, b.show));
      b.fan.position.set(-0.9 * b.k * (1 - b.show), 1.7 * b.k * (1 - b.show), 0);
      b.tail.visible = b.show < 0.5;
      b.body.scale.set(1, 1 + 0.12 * b.show, 1 + 0.22 * b.show);
      b.step += b.v * dt * 2.6 / b.k;
      const swing = Math.sin(b.step), feeding = b.rest > 0 && b.v < 0.4 && b.show < 0.3;
      b.peck += ((feeding ? 1 : 0) - b.peck) * Math.min(1, dt * 4);
      // The head goes down to feed; walking, it is thrown forward a step at a time.
      b.head.rotation.z = -b.peck * (2.05 + 0.18 * Math.sin(clock * 9 + b.step)) - 0.12 * Math.max(0, Math.sin(b.step * 2)) * Math.min(1, b.v) + 0.35 * b.show;
      b.legs[0].rotation.z = swing * 0.55 * Math.min(1, b.v);
      b.legs[1].rotation.z = -swing * 0.55 * Math.min(1, b.v);
      const z = data.terrain.street(b.x, b.y) + (onRoad ? 0.06 : 0.34);
      b.group.position.set(b.x, z + Math.abs(Math.cos(b.step)) * 0.05 * Math.min(1, b.v), -b.y);
      b.group.rotation.set(0, Math.PI / 2 - b.h, 0);
      b.at = {x: b.x, y: b.y};
    }
  }
  ctx.on("layers", () => flock && scatter());

  return {
    frame,
    /** The birds on the road now, for traffic to stop for. */
    inRoad: () => (flock ? flock.birds.filter(b => b.inRoad && b.at) : []),
    /** Have a flock come near (x, y), for probes and pictures. */
    come(x, y) {
      if (flock) scatter();
      gather(x, y, true);
      return !!flock;
    },
    stats: () => flock && {birds: flock.birds.length, street: flock.edge.name, at: [Math.round(flock.birds[0].x), Math.round(flock.birds[0].y)]},
  };
}
