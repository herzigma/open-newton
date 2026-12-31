// The Illustrated shell of a tile's structures: walls with their finish and painted windows, the
// foundation course, gables, pitched, hipped and flat roofs with eaves, and cornices. One mesh per
// material; each mesh carries kind "structures" with starts and records, so the inspector picks a
// structure from any of them. THREE is passed in, so Node tests can build it without a browser.
import {bays, doorBay, frontSegments, segBays, SEG_INSET, COMMERCIAL, GAMBREL, gambrelAt} from "./fronts.mjs";

const OVERHANG = 0.9;

function bucket() {
  return {pos: [], uv: [], col: [], wb: [], wi: [], fp: [], site: [], starts: [], tris: 0};
}

/**
 * plans: from fronts.plan (with .record and .front set); mats: walls.mjs materials.
 * Returns a Group of meshes, each userData {kind: "structures", starts, records, illustration}.
 */
export function shellMeshes(THREE, plans, mats, name = "") {
  const buckets = new Map();
  const c = new THREE.Color(), t = new THREE.Color(), q = new THREE.Color();
  const records = plans.map(p => p.record);
  let k = -1;
  const get = key => {
    if (!buckets.has(key)) buckets.set(key, bucket());
    const b = buckets.get(key);
    while (b.starts.length <= k) b.starts.push(b.tris);
    return b;
  };
  let cur = null; // per plan: paint, frame, site, base, info
  function tri(b, pts, uvs) {
    for (let i = 0; i < 3; i++) {
      const [x, y, z] = pts[i];
      b.pos.push(x, z, -y);
      b.uv.push(uvs[i][0], uvs[i][1]);
      b.col.push(cur.col.r, cur.col.g, cur.col.b);
      b.wb.push(cur.base);
      b.wi.push(cur.eaveRel, cur.interior);
      b.fp.push(cur.frame.r, cur.frame.g, cur.frame.b);
      b.site.push(cur.cx, cur.cy);
    }
    b.tris++;
  }
  // A vertical quad on a wall: along a from u0 to u1 (feet from the wall start), z from za to zb at each end.
  function wallQuad(b, w, u0, u1, za0, za1, zb0, zb1, uv) {
    const ex = (w.x1 - w.x0) / w.len, ey = (w.y1 - w.y0) / w.len;
    const P = (u, z) => [w.x0 + ex * u, w.y0 + ey * u, z];
    const a = P(u0, za0), bq = P(u1, za1), cq = P(u1, zb1), d = P(u0, zb0);
    const A = uv(u0, za0), B = uv(u1, za1), C = uv(u1, zb1), D = uv(u0, zb0);
    tri(b, [a, bq, cq], [A, B, C]);
    tri(b, [a, cq, d], [A, C, D]);
  }
  // A board standing out of a wall: from u0 to u1 along it, z0 to z1, d out from the face.
  // faces: f front, t top, b bottom, s start end, e far end (each two triangles; leave out the hidden ones).
  function prism(b, w, u0, u1, z0, z1, d, faces = "ftbse") {
    const ex = (w.x1 - w.x0) / w.len, ey = (w.y1 - w.y0) / w.len;
    const P = (u, o, z) => [w.x0 + ex * u + w.nx * o, w.y0 + ey * u + w.ny * o, z];
    const quads = {
      f: [P(u0, d, z0), P(u1, d, z0), P(u1, d, z1), P(u0, d, z1)],
      t: [P(u0, d, z1), P(u1, d, z1), P(u1, 0, z1), P(u0, 0, z1)],
      b: [P(u0, 0, z0), P(u1, 0, z0), P(u1, d, z0), P(u0, d, z0)],
      s: [P(u0, 0, z0), P(u0, d, z0), P(u0, d, z1), P(u0, 0, z1)],
      e: [P(u1, d, z0), P(u1, 0, z0), P(u1, 0, z1), P(u1, d, z1)],
    };
    for (const f of faces) {
      const Q = quads[f];
      tri(b, [Q[0], Q[1], Q[2]], [[0, 0], [1, 0], [1, 1]]);
      tri(b, [Q[0], Q[2], Q[3]], [[0, 0], [1, 1], [0, 1]]);
    }
  }
  function poly2(b, pts2, z, uv) {
    const v = pts2.map(([x, y]) => new THREE.Vector2(x, y));
    for (const f of THREE.ShapeUtils.triangulateShape(v, [])) {
      const P = f.map(i => [pts2[i][0], pts2[i][1], z(pts2[i])]);
      tri(b, P, P.map(uv));
    }
  }

  // Dormers along the street walls of a block whose top floor is in its roof (fronts.mjs plan: attic): a trim face
  // with a dark window, set 1.2 ft back from the eave, its flat top running back to the slope. Illustration.
  function dormers(p, edges, rise = p.roof.rise) {
    const tb = get("trim"), trim = cur.col.clone(), glass = new THREE.Color("#2a3640"), lead = new THREE.Color("#6f7f78");
    for (const w of p.walls) {
      if (!w.body || w.facet || w.ring !== 0 || w.len < 12) continue;
      const mx = (w.x0 + w.x1) / 2, my = (w.y0 + w.y1) / 2, ex = (w.x1 - w.x0) / w.len, ey = (w.y1 - w.y0) / w.len;
      const reach = Math.min(...edges.map(([x, y]) => -((x - mx) * w.nx + (y - my) * w.ny)).filter(d => d > 1));
      const at = p.roof.mansard || p.roof.gambrel ? 0.4 : 1.2, k = rise / reach, z = p.eave + at * k, h = Math.min(6.4, rise * (at < 1 ? 0.66 : 0.55));
      if (!(k > 0.4) || !Number.isFinite(k)) continue;
      const P = (u, o, y) => [w.x0 + ex * u - w.nx * o, w.y0 + ey * u - w.ny * o, y], n = Math.max(1, Math.round(w.len / 17));
      const quad = (a, b, c2, d) => (tri(tb, [a, b, c2], [[0, 0], [1, 0], [1, 1]]), tri(tb, [a, c2, d], [[0, 0], [1, 1], [0, 1]]));
      for (let i = 0; i < n; i++) {
        const u = w.len * (i + 0.5) / n, a = u - 2.3, b = u + 2.3, back = at + h / k;
        cur.col = trim;
        quad(P(a, at, z), P(b, at, z), P(b, at, z + h), P(a, at, z + h));
        tri(tb, [P(a, back, z + h), P(a, at, z), P(a, at, z + h)], [[0, 1], [1, 0], [1, 1]]);
        tri(tb, [P(b, at, z), P(b, back, z + h), P(b, at, z + h)], [[0, 0], [1, 1], [0, 1]]);
        cur.col = glass;
        quad(P(a + 0.7, at - 0.08, z + 0.9), P(b - 0.7, at - 0.08, z + 0.9), P(b - 0.7, at - 0.08, z + h - 0.8), P(a + 0.7, at - 0.08, z + h - 0.8));
        cur.col = lead;
        quad(P(a - 0.4, at - 0.5, z + h + 0.1), P(b + 0.4, at - 0.5, z + h + 0.1), P(b + 0.4, back, z + h + 0.1), P(a - 0.4, back, z + h + 0.1));
        quad(P(a - 0.4, at - 0.5, z + h - 0.3), P(b + 0.4, at - 0.5, z + h - 0.3), P(b + 0.4, at - 0.5, z + h + 0.1), P(a - 0.4, at - 0.5, z + h + 0.1));
      }
    }
    cur.col = trim;
  }

  // A gambrel: on each side a steep slope with dormers, then a shallow one up to the ridge. The walls stop at a plain gable's
  // slope (fronts.mjs plan), so the ends get the rest of the wall up to the roof.
  function gambrelOf(p, trimCol, toWorld) {
    const R = p.roof, {L: hl, W: hw} = R.box, rb = get("roof"), tb = get("trim"), wb = get("plain:" + p.look.finish), [out, up] = GAMBREL;
    const paint = new THREE.Color(p.look.wall), slate = cur.col.clone(), ea = hl + 0.8, o = 0.7;
    const line = [[hw + o, p.eave - 0.45], [hw * out, p.eave + R.rise * up], [0, p.eave + R.rise]];
    for (const side of [1, -1]) {
      let run = 0;
      for (let i = 0; i < 2; i++) {
        const [s0, z0] = line[i], [s1, z1] = line[i + 1], next = run + Math.hypot(s1 - s0, z1 - z0) / 8;
        const P = [[-ea, s0, z0], [ea, s0, z0], [ea, s1, z1], [-ea, s1, z1]].map(([a, s, z]) => [...toWorld(a, side * s), z]);
        const U = [[-ea / 10, run], [ea / 10, run], [ea / 10, next], [-ea / 10, next]];
        run = next;
        cur.col = slate;
        tri(rb, [P[0], P[1], P[2]], [U[0], U[1], U[2]]);
        tri(rb, [P[0], P[2], P[3]], [U[0], U[2], U[3]]);
        // Rake boards down both ends, and a fascia along the eave.
        cur.col = trimCol;
        for (const [A, B] of i ? [[P[0], P[3]], [P[1], P[2]]] : [[P[0], P[3]], [P[1], P[2]], [P[0], P[1]]]) {
          const A2 = [A[0], A[1], A[2] - 0.55], B2 = [B[0], B[1], B[2] - 0.55];
          tri(tb, [A2, B2, B], [[0, 0], [1, 0], [1, 1]]);
          tri(tb, [A2, B, A], [[0, 0], [1, 1], [0, 1]]);
        }
      }
    }
    cur.col = paint;
    const ring = p.rings.findIndex(r => r.main), share = z => Math.min(1, Math.max(0, 1 - (z - p.eave) / R.rise));
    for (const w of p.walls) {
      if (w.ring !== ring) continue;
      const r0 = share(w.z0), r1 = share(w.z1), at = r => p.eave + R.rise * gambrelAt(r), pts = [[0, w.z0], [w.len, w.z1], [w.len, at(r1)]];
      if ((r0 - out) * (r1 - out) < 0) pts.push([(w.len * (r0 - out)) / (r0 - r1), at(out)]);
      pts.push([0, at(r0)]);
      const P = pts.map(([u, z]) => [w.x0 + ((w.x1 - w.x0) * u) / w.len, w.y0 + ((w.y1 - w.y0) * u) / w.len, z]), U = pts.map(([u, z]) => [u / 8.1, (z - p.floor) / 10.5]);
      for (let i = 1; i + 1 < P.length; i++) tri(wb, [P[0], P[i], P[i + 1]], [U[0], U[i], U[i + 1]]);
    }
    cur.col = trimCol;
    dormers(p, [[-ea, hw * out], [ea, hw * out], [-ea, -hw * out], [ea, -hw * out]].map(([a, s]) => toWorld(a, s)), R.rise * up);
    cur.col = paint;
  }

  // Steeples and cupolas.
  // Place, width and top are measured (LiDAR). The form is illustration: a spire on a church, a lantern under a
  // small dome on anything else.
  function towerOf(p) {
    const T = p.tower, L = p.look, {ax, ay} = p.roof.box, from = p.eave - 1, tall = T.z - from;
    const corner = (h, z, a, s) => [T.x + (ax * a - ay * s) * h, T.y + (ay * a + ax * s) * h, z];
    const four = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    const box4 = (b, h, z0, z1) => four.forEach((c, j) => {
      const d = four[(j + 1) % 4], A = corner(h, z0, ...c), B = corner(h, z0, ...d), C = corner(h, z1, ...d), D = corner(h, z1, ...c);
      tri(b, [A, B, C], [[0, 0], [h / 4, 0], [h / 4, (z1 - z0) / 8]]);
      tri(b, [A, C, D], [[0, 0], [h / 4, (z1 - z0) / 8], [0, (z1 - z0) / 8]]);
    });
    const cone = (b, h, z0, z1) => four.forEach((c, j) => tri(b, [corner(h, z0, ...c), corner(h, z0, ...four[(j + 1) % 4]), [T.x, T.y, z1]], [[0, 0], [h / 5, 0], [h / 10, (z1 - z0) / 8]]));
    [cur.cx, cur.cy] = [1e7, 1e7];
    const half = Math.min(12, T.w / 2), stone = new THREE.Color("#e9e4d6");
    if (T.spire) {
      const zs = from + tall * 0.58;
      cur.col = new THREE.Color(L.wall);
      box4(get("plain:" + L.finish), half, from, zs);
      cur.col = stone;
      box4(get("trim"), half + 0.6, zs - 1.2, zs);
      cur.col = new THREE.Color().setRGB(...L.roofTint);
      cone(get("roof"), half + 0.4, zs, T.z);
    } else {
      cur.col = stone;
      box4(get("trim"), half, from, from + tall * 0.45);
      box4(get("trim"), half * 0.72, from + tall * 0.45, from + tall * 0.78);
      cur.col = new THREE.Color("#5d6f68");
      cone(get("trim"), half * 0.85, from + tall * 0.78, T.z);
    }
  }

  // A shop or office street wall as a row of storefronts (fronts.mjs frontSegments): each
  // with its own shop colour, trim, upper windows, cornice profile and parapet step, a
  // storefront cornice over the shops and a pier between buildings.
  function shopRow(p, w, wi, zG, zBody) {
    const segs = frontSegments(p, w, wi);
    const paint = cur.col, frame = cur.frame;
    const tb = get("trim");
    // Up to the eave, not the ridge: a shop under a pitched roof ends where its roof begins (flat: the same height).
    const tops = segs.map(sg => p.eave + sg.parapet);
    // The gable over a shop on the end wall of a ridged roof.
    if (w.z0 > p.eave + 0.02 || w.z1 > p.eave + 0.02)
      wallQuad(get("plain:" + p.look.finish), w, 0, w.len, p.eave, p.eave, w.z0, w.z1, (u, z) => [u / 8.1, (z - zG) / p.storey]);
    segs.forEach((sg, i) => {
      const len = sg.u1 - sg.u0, masonry = sg.finish === "brick" || sg.finish === "tan";
      const wallCol = new THREE.Color(sg.wall), stone = new THREE.Color(masonry ? "#d8cfbf" : sg.trim);
      // The stone each shopfront stands on, below its own stretch of sidewalk.
      cur.col = q.set("#aaa294").clone();
      wallQuad(get("plain:stucco"), w, sg.u0, sg.u1, p.base, p.base, sg.base, sg.base, (u, z) => [u / 8, (z - p.base) / 8]);
      cur.col = wallCol;
      // Shopfronts seen from afar, in this building's shop colour.
      const m = Math.max(1, Math.round(len / 13)), s13 = len / m;
      cur.frame = new THREE.Color(sg.accent);
      wallQuad(get("mask:" + sg.finish + ":shop"), w, sg.u0, sg.u1, sg.base, sg.base, zG, zG, (u, z) => [(u - sg.u0) / s13, (z - sg.base) / (zG - sg.base)]);
      cur.frame = new THREE.Color(sg.trim);
      const shape = sg.shape;
      const {n, slot} = segBays(sg);
      if (p.levels > 1)
        wallQuad(get("mask:" + sg.finish + ":" + shape), w, sg.u0, sg.u1, zG, zG, zBody, zBody, (u, z) => [(u - sg.u0 - SEG_INSET) / slot, (z - zG) / p.storey]);
      const top = tops[i];
      if (top > zBody + 0.02)
        wallQuad(get("plain:" + sg.finish), w, sg.u0, sg.u1, zBody, zBody, top, top, (u, z) => [u / 8.1, (z - zG) / p.storey]);
      // A tall plain wall over a single shop storey: raised panel frames, one over each shop bay.
      if (p.levels === 1 && top - zG > 4) {
        const z0 = zG + 0.9, z1 = top - 2.9, bays = Math.max(1, Math.round(len / 13)), pitch = (len - 1.8) / bays;
        cur.col = sg.finish === "brick" ? q.set("#8d5140") : sg.finish === "tan" ? q.set("#847b6d") : q.copy(wallCol).multiplyScalar(0.88);
        if (z1 - z0 > 0.8) for (let b = 0; b < bays; b++) {
          const a = sg.u0 + 0.9 + pitch * b + 0.7, c = a + pitch - 1.4;
          prism(tb, w, a, c, z1 - 0.3, z1, 0.18, "ftb");
          prism(tb, w, a, c, z0, z0 + 0.3, 0.18, "ftb");
          prism(tb, w, a, a + 0.3, z0 + 0.3, z1 - 0.3, 0.18, "fse");
          prism(tb, w, c - 0.3, c, z0 + 0.3, z1 - 0.3, 0.18, "fse");
        }
      }
      // Storefront cornice between the shops and the storeys over them.
      cur.col = stone;
      if (p.levels > 1) prism(tb, w, sg.u0, sg.u1, zG - 0.55, zG + 0.2, 0.85, "ftb");
      // The top: a heavy cornice with a frieze, a plain coping, or corbelled brick courses.
      if (sg.cornice === 0) {
        prism(tb, w, sg.u0, sg.u1, top - 1.0, top + 0.35, 1.5, "ftb");
        prism(tb, w, sg.u0, sg.u1, top - 1.35, top - 1.0, 0.8, "fb");
        cur.col = q.copy(wallCol).multiplyScalar(masonry ? 0.8 : 0.9);
        prism(tb, w, sg.u0, sg.u1, top - 2.3, top - 1.35, 0.15, "fb");
      } else if (sg.cornice === 1) {
        prism(tb, w, sg.u0, sg.u1, top - 0.3, top + 0.25, 0.5, "ftb");
      } else {
        cur.col = q.copy(wallCol).multiplyScalar(0.88);
        prism(tb, w, sg.u0, sg.u1, top - 1.7, top - 1.25, 0.22, "fb");
        prism(tb, w, sg.u0, sg.u1, top - 1.25, top - 0.7, 0.45, "fb");
        cur.col = stone;
        prism(tb, w, sg.u0, sg.u1, top - 0.7, top + 0.2, 0.7, "ftb");
      }
      // A crown over the cornice: a raised centre panel in the wall finish with its own cap, or a block
      // at each end.
      const ctop = top + (sg.cornice === 0 ? 0.35 : sg.cornice === 1 ? 0.25 : 0.2);
      if (sg.crown === 1) {
        const c0 = sg.u0 + len * 0.3, c1 = sg.u1 - len * 0.3, ch = 1.6 + (sg.seed % 3) * 0.5;
        cur.col = wallCol;
        prism(tb, w, c0, c1, ctop - 0.05, ctop + ch, 0.6, "ftse");
        cur.col = stone;
        prism(tb, w, c0 - 0.3, c1 + 0.3, ctop + ch, ctop + ch + 0.35, 0.9, "ftbse");
      } else if (sg.crown === 2) {
        cur.col = stone;
        for (const [a, b] of [[sg.u0 + 0.2, sg.u0 + 1.8], [sg.u1 - 1.8, sg.u1 - 0.2]])
          prism(tb, w, a, b, ctop - 0.05, ctop + 1.3, 0.8, "ftse");
      }
      // A pier between this building and the next, up past the higher of their tops.
      if (i > 0) {
        cur.col = masonry ? q.set("#cbbfae") : q.copy(wallCol).multiplyScalar(0.85);
        prism(tb, w, sg.u0 - 0.7, sg.u0 + 0.7, Math.min(sg.base, segs[i - 1].base) - 2.5, Math.max(top, tops[i - 1]) + 0.45, 0.45, "ftse");
      }
    });
    cur.col = paint;
    cur.frame = frame;
  }

  for (const p of plans) {
    k++;
    const L = p.look;
    const masonry = L.finish === "brick" || L.finish === "tan";
    c.set(L.wall);
    t.set(L.trim);
    cur = {col: c.clone(), frame: t.clone(), base: p.base, eaveRel: p.eave - p.base,
      interior: (p.cls === "house" || p.cls === "threedecker" || p.cls === "apartment" ? 0 : 2) + ((p.row * 0.618) % 1) * 0.4,
      cx: p.roof.box.cx, cy: p.roof.box.cy};
    const paint = cur.col, trimCol = cur.frame;
    // The foundation the City's card names: fieldstone (or brick) under most old houses, poured concrete or block under the rest.
    const under = p.info?.card?.foundation || "", rubble = /Fieldstone/.test(under) && !masonry, footed = rubble ? "tan" : /Block/.test(under) && !masonry ? "block" : "stucco";
    const footing = new THREE.Color(rubble ? "#b5ada0" : masonry ? "#b9a99a" : L.finish === "block" ? "#a8a39a" : "#9d978d");
    const zG = p.floor + p.ground, zBody = zG + (p.levels - 1) * p.storey;
    const shopWalls = new Set(p.shopWalls || []);
    // A tall block: a lighter stone base storey, a belt over it and piers (its shop street walls are
    // drawn as a shop row instead).
    const big = (p.cls === "apartment" || p.cls === "office" || p.cls === "civic" || p.cls === "shop") && p.levels >= 4;
    const wood = L.kind === "wood";
    const accent = new THREE.Color(L.accent);
    const site = [cur.cx, cur.cy];
    p.walls.forEach((w, wi) => {
      const feet = (u, z) => [u / 8, (z - p.base) / 8];
      // A wall standing well above its own ground (a slope) gets lower storeys of windows down to it.
      const shop = shopWalls.has(wi);
      let foot = p.floor;
      if (w.body && !shop && !w.party && p.floor - w.g > 6.5) {
        const nb = Math.floor((p.floor - w.g - 1.2) / p.storey);
        if (nb >= 1) foot = p.floor - nb * p.storey;
      }
      // Foundation: below the lowest storey, rough and darker.
      cur.col = footing;
      if (!shop) wallQuad(get("plain:" + footed), w, 0, w.len, p.base, p.base, foot, foot, feet);
      cur.col = paint;
      const top0 = w.z0, top1 = w.z1;
      const B = w.body ? bays(w) : null;
      if (w.body && (B.n > 0 || shop)) {
        const {slot, inset} = B;
        const off = w.run ? w.run[0] : 0;
        const bu = u => (u - inset + off) / slot;
        // A facet of a curved run keeps its painted windows close up too: the relief draws no bays there.
        if (w.facet) [cur.cx, cur.cy] = [1e7, 1e7];
        const mask = "mask:" + L.finish + ":" + L.shape;
        if (foot < p.floor)
          wallQuad(get(mask), w, 0, w.len, foot, foot, p.floor, p.floor, (u, z) => [bu(u), (z - p.floor) / p.storey]);
        if (shop) shopRow(p, w, wi, zG, zBody);
        else if (w.party) {
          // Blank up to the roof next door, then the storeys that stand clear of it.
          const z = zG + (w.from - 1) * p.storey;
          wallQuad(get("plain:" + L.finish), w, 0, w.len, p.floor, p.floor, z, z, (u, y) => [u / 8.1, (y - p.floor) / 10.5]);
          wallQuad(get(mask), w, 0, w.len, z, z, zBody, zBody, (u, y) => [bu(u), (y - zG) / p.storey]);
          if (top0 > zBody + 0.02 || top1 > zBody + 0.02)
            wallQuad(get("plain:" + L.finish), w, 0, w.len, zBody, zBody, top0, top1, (u, y) => [u / 8.1, (y - zG) / p.storey]);
        } else {
          if (big) {
            // A base storey in a lighter stone under a tall block.
            cur.col = q.set("#d6cdbd");
            wallQuad(get("mask:stucco:" + L.shape), w, 0, w.len, p.floor, p.floor, zG, zG, (u, z) => [bu(u), (z - p.floor) / p.ground]);
            cur.col = paint;
          } else if (Math.abs(p.ground - p.storey) < 1e-6) {
            // Even storeys: one quad for the whole body.
            wallQuad(get(mask), w, 0, w.len, p.floor, p.floor, zBody, zBody, (u, z) => [bu(u), (z - p.floor) / p.storey]);
          } else wallQuad(get(mask), w, 0, w.len, p.floor, p.floor, zG, zG, (u, z) => [bu(u), (z - p.floor) / p.ground]);
          if (p.levels > 1 && (big || Math.abs(p.ground - p.storey) >= 1e-6))
            wallQuad(get(mask), w, 0, w.len, zG, zG, zBody, zBody, (u, z) => [bu(u), (z - zG) / p.storey]);
          // Above the window storeys: the parapet strip of a flat roof or the gable of a pitched one.
          if (top0 > zBody + 0.02 || top1 > zBody + 0.02)
            wallQuad(get("plain:" + L.finish), w, 0, w.len, zBody, zBody, top0, top1, (u, z) => [u / 8.1, (z - zG) / p.storey]);
        }
        [cur.cx, cur.cy] = site;
        // Trim that reads from down the street: corner boards on wood, a stone belt over a tall block's
        // base and piers up its face.
        const tb = get("trim");
        if (wood && !w.facet && w.len >= 6) {
          // One board at the start of each wall; its end face shows on the wall before it.
          cur.col = trimCol;
          prism(tb, w, 0, 0.5, p.floor - 0.2, zBody, 0.12, "fs");
        }
        if (big && !shop && !w.party && !w.facet) {
          cur.col = q.set("#d6cdbd");
          prism(tb, w, -0.2, w.len + 0.2, zG - 0.5, zG + 0.15, 0.6, "ftb");
          if (w.len >= 20) {
            cur.col = q.copy(paint).multiplyScalar(0.86);
            const step = 2 * slot;
            for (let u = inset + step; u < w.len - slot * 0.9; u += step) prism(tb, w, u - 0.6, u + 0.6, zG + 0.15, zBody, 0.3, "fse");
          }
        }
        cur.col = paint;
      } else {
        wallQuad(get("plain:" + L.finish), w, 0, w.len, p.floor, p.floor, top0, top1, (u, z) => [u / 8.1, (z - p.floor) / 10.5]);
        if (wood && w.len >= 6) {
          cur.col = trimCol;
          prism(get("trim"), w, 0, 0.5, p.floor - 0.2, Math.min(top0, top1, zBody), 0.12, "fs");
          cur.col = paint;
        }
      }
    });
    // ---- roofs ----
    const R = p.roof, box = R.box;
    const {ax, ay, cx, cy, L: hl, W: hw} = box;
    const toWorld = (a, s) => [cx + ax * a - ay * s, cy + ay * a + ax * s];
    cur.col = q.setRGB(...L.roofTint);
    if (R.gambrel) gambrelOf(p, trimCol, toWorld);
    else if (R.form === "gable" || R.form === "hip") {
      const rect = box.fill > 0.86;
      const rb = get("roof");
      if (rect || R.form === "hip") {
        // A rectangle with eaves: the roof planes run past the walls and drop below the eave line.
        const o = OVERHANG, ea = R.form === "hip" ? o : 0.8;
        const zAt = s => p.eave + R.rise * (1 - Math.abs(s) / hw);
        const ridge = R.form === "hip" ? Math.max(0, hl - hw) : hl + ea;
        const slopeLen = Math.hypot(hw, R.rise);
        const uvp = (a, s) => [a / 10, ((hw - Math.abs(s)) / hw) * slopeLen / 8];
        for (const side of [1, -1]) {
          const s0 = side * (hw + o), z0 = zAt(hw + o);
          const quad = [[-(hl + ea), s0], [hl + ea, s0], [ridge, 0], [-ridge, 0]];
          const P = quad.map(([a, s]) => [...toWorld(a, s), s === 0 ? p.eave + R.rise : z0]);
          const U = quad.map(([a, s]) => uvp(a, s));
          tri(rb, [P[0], P[1], P[2]], [U[0], U[1], U[2]]);
          tri(rb, [P[0], P[2], P[3]], [U[0], U[2], U[3]]);
          if (R.form === "hip") {
            // Hip ends: a triangle from the two eave corners to the ridge end.
            const e = side * (hl + o);
            const zE = p.eave - R.rise * o / hw;
            const H = [[e, -(hw + o)], [e, hw + o], [side * ridge, 0]];
            const PH = H.map(([a, s], i) => [...toWorld(a, s), i === 2 ? p.eave + R.rise : zE]);
            const UH = H.map(([a, s]) => [s / 10, ((hl + o - Math.abs(a)) / hw) * slopeLen / 8]);
            tri(rb, PH, UH);
          }
        }
        // Fascia and rake boards in the trim colour.
        cur.col = trimCol;
        const fb = get("trim");
        const zE = zAt(hw + o);
        for (const side of [1, -1]) {
          const s0 = side * (hw + o);
          const A = [...toWorld(-(hl + ea), s0), zE], B = [...toWorld(hl + ea, s0), zE];
          const A2 = [A[0], A[1], zE - 0.55], B2 = [B[0], B[1], zE - 0.55];
          tri(fb, [A2, B2, B], [[0, 0], [1, 0], [1, 1]]);
          tri(fb, [A2, B, A], [[0, 0], [1, 1], [0, 1]]);
          if (R.form === "gable")
            for (const end of [1, -1]) {
              const a = end * (hl + ea);
              const E = [...toWorld(a, s0), zE], F = [...toWorld(a, 0), p.eave + R.rise];
              tri(fb, [[E[0], E[1], E[2] - 0.5], [F[0], F[1], F[2] - 0.5], F], [[0, 0], [1, 0], [1, 1]]);
              tri(fb, [[E[0], E[1], E[2] - 0.5], F, E], [[0, 0], [1, 1], [0, 1]]);
            }
        }
        cur.col = paint;
      } else {
        // An irregular outline: two planes over the outline pushed out by the eave overhang (each point
        // where the outline crosses the ridge slides along the ridge), with a fascia or rake board on
        // every roof edge.
        const ring = p.rings.find(r => r.main);
        const side = ([x, y]) => -(x - cx) * ay + (y - cy) * ax;
        const zOf = pt => p.eave + R.rise * (1 - Math.abs(side(pt)) / hw);
        const pts = ring.pts, n = pts.length, o = OVERHANG;
        const out = pts.map((P, i) => {
          const A = pts[(i + n - 1) % n], B = pts[(i + 1) % n];
          const l1 = Math.hypot(P[0] - A[0], P[1] - A[1]) || 1, l2 = Math.hypot(B[0] - P[0], B[1] - P[1]) || 1;
          const n1 = [(P[1] - A[1]) / l1, -(P[0] - A[0]) / l1], n2 = [(B[1] - P[1]) / l2, -(B[0] - P[0]) / l2];
          const k = o / Math.max(0.35, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
          let Q = [P[0] + (n1[0] + n2[0]) * k, P[1] + (n1[1] + n2[1]) * k];
          if (Math.abs(side(P)) < 0.06) {
            // Back onto the ridge line, along the ridge.
            const d = side(Q);
            Q = [Q[0] + ay * d, Q[1] - ax * d];
          }
          return Q;
        });
        for (const sgn of [1, -1]) {
          const half = out.filter((Q, i) => sgn * side(pts[i]) >= -0.06);
          if (half.length < 3) continue;
          poly2(rb, half, pt => zOf(pt), P => [(P[0] - cx) * ax / 10 + (P[1] - cy) * ay / 10, side(P) / 8]);
        }
        cur.col = trimCol;
        const fb = get("trim");
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          if (Math.abs(side(pts[i])) < 0.06 && Math.abs(side(pts[j])) < 0.06) continue;
          if (side(pts[i]) * side(pts[j]) < -0.01) continue;
          const A = [...out[i], zOf(out[i])], B = [...out[j], zOf(out[j])];
          const A2 = [A[0], A[1], A[2] - 0.55], B2 = [B[0], B[1], B[2] - 0.55];
          tri(fb, [A2, B2, B], [[0, 0], [1, 0], [1, 1]]);
          tri(fb, [A2, B, A], [[0, 0], [1, 1], [0, 1]]);
        }
        cur.col = paint;
      }
    } else if (R.form === "inset") {
      // A pitched roof over an outline with no single ridge: it slopes in from every eave to an upper edge
      // (the footprint pulled in, newton_walk/roofs.py), with a level deck inside that edge.
      const rb = get("roof"), fb = get("trim"), v = pts => pts.map(([x, y]) => new THREE.Vector2(x, y));
      const ring = p.rings.find(r => r.main), n = ring.pts.length, all = [...ring.pts, ...R.edge.flat()], zTop = p.eave + R.rise;
      for (const f of THREE.ShapeUtils.triangulateShape(v(ring.pts), R.edge.map(v))) {
        const P = f.map(i => [all[i][0], all[i][1], i < n ? p.eave : zTop]);
        tri(rb, P, P.map(q => [((q[0] - cx) * ax + (q[1] - cy) * ay) / 10, ((q[0] - cx) * -ay + (q[1] - cy) * ax) / 8]));
      }
      for (const e of R.edge) poly2(rb, e, () => zTop, P => [P[0] / 10, P[1] / 8]);
      cur.col = trimCol;
      if (p.attic) dormers(p, R.edge.flat());
      for (const w of p.walls) if (w.ring === p.rings.indexOf(ring)) prism(fb, w, -0.4, w.len + 0.4, p.eave - 0.8, p.eave + 0.15, 0.9, "ftb");
      cur.col = paint;
    } else {
      // Flat roof: a membrane on every outline at the top of the walls.
      const fb = get("flat");
      cur.col = q.setScalar(L.flatTint);
      for (const r of p.rings) poly2(fb, r.pts, () => p.top - 0.05, P => [P[0] / 12, P[1] / 12]);
      cur.col = paint;
      // Cornice: a projecting band around the main outline for flat-roofed blocks and three-deckers; a
      // deeper one with a frieze under it on shops, offices and tall blocks.
      if (p.cls !== "outbuilding" && p.cls !== "industrial" && p.top - p.floor > 12) {
        const cb = get("trim");
        const ring = p.rings.find(r => r.main);
        const heavy = COMMERCIAL.has(p.cls) || p.cls === "apartment" || p.cls === "civic" || big;
        const deep = heavy ? 1.5 : p.cls === "threedecker" ? 1.3 : 0.85;
        const z0 = p.top - (heavy ? 1.0 : p.cls === "threedecker" ? 1.5 : 1.1), z1 = p.top + 0.35;
        const capCol = masonry ? new THREE.Color("#d8cfbf") : trimCol.clone();
        for (const [wi, w] of p.walls.entries()) {
          if (!w.body && w.len < 2) continue;
          if (w.ring !== p.rings.indexOf(ring) || shopWalls.has(wi)) continue;
          const ext = w.facet ? 0.05 : deep;
          cur.col = capCol;
          prism(cb, w, -ext, w.len + ext, z0, z1, deep, w.facet || !heavy ? "ftb" : "ftbse");
          if (heavy) {
            // Frieze and a moulding under the cap.
            prism(cb, w, -0.3, w.len + 0.3, z0 - 0.35, z0, deep * 0.55, "fb");
            cur.col = q.copy(paint).multiplyScalar(masonry ? 0.8 : 0.92);
            prism(cb, w, 0, w.len, z0 - 1.15, z0 - 0.35, 0.18, "fb");
          }
        }
        cur.col = paint;
      }
    }
    if (p.tower) towerOf(p);
  }
  k = plans.length;
  const group = new THREE.Group();
  group.name = "fronts " + name;
  for (const [key, b] of buckets) {
    if (!b.tris) continue;
    while (b.starts.length < plans.length) b.starts.push(b.tris);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(b.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(b.col, 3));
    g.setAttribute("wallBase", new THREE.Float32BufferAttribute(b.wb, 1));
    g.setAttribute("wallInfo", new THREE.Float32BufferAttribute(b.wi, 2));
    if (key.startsWith("mask:")) {
      g.setAttribute("framePaint", new THREE.Float32BufferAttribute(b.fp, 3));
      g.setAttribute("site", new THREE.Float32BufferAttribute(b.site, 2));
    }
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const [kind, finish, shape] = key.split(":");
    const material = kind === "mask" ? mats.masked(finish, shape) : kind === "plain" ? mats.plain(finish) :
      kind === "roof" ? mats.roof : kind === "flat" ? mats.flat : mats.trim;
    const mesh = new THREE.Mesh(g, material);
    mesh.name = "fronts " + key + " " + name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData = {kind: "structures", source: "MassGIS", starts: b.starts, records,
      illustration: kind === "roof" || kind === "flat" ? "roof form and cover" :
        kind === "trim" ? "eaves, rakes and cornices" : "wall finish, paint and painted windows"};
    group.add(mesh);
  }
  return group;
}

export {doorBay};
