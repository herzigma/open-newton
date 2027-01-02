// Street life plan: where the illustrated street furniture, parked cars and moving traffic go.
// Pure: no three.js, no DOM, so Node tests can load it.
//
// Every position is in local feet on the Newton grid. What is a record and what is illustration:
//   signals   one intersection per cluster of mapped OpenStreetMap traffic signals (record position);
//             the mast arms, heads, their placement on each approach and the phase cycle are illustration.
//   lamps     utility poles and streetlights at the City's recorded points. The models are illustration.
//   names     street-name blades at junctions of differently named OpenStreetMap streets: the names are
//             OpenStreetMap records, the blades and their corners are illustration.
//   parked    parked cars in the curb spaces where the City's signs and the general rules allow one
//             (newton_walk/curbs.py), and in most of the spaces the City paints on its streets and in
//             its lots: the rules and painted lines are records, the cars are illustration.
//   stop signs and hydrants stand where the City records them.
//   edges     the driven street graph the moving cars and people follow: OpenStreetMap centerlines,
//             widths as mapped or a class default (illustration).
//   stops     MBTA bus stop points (record, approximate); the pole and flag drawn there are illustration.
import {inRings} from "./geo.mjs";
import {clearOf, nearestClear} from "./green-plan.mjs";
import {roadWidth} from "./style.mjs";
import {mph} from "./traffic.mjs";

export const LIFE_ILLUSTRATIONS = {
  signals: "signal mast arms, heads and phases at mapped OpenStreetMap signals",
  lamps: "the models of poles and streetlights (their places are City records, moved to the curb where one falls in the road), wires, and their light at dusk",
  names: "street-name blades (names from OpenStreetMap)",
  vehicles: "parked and moving vehicles and their lights",
  people: "people on the sidewalks",
  stops: "bus stop poles at MBTA stop points",
  transit: "buses and trains on MBTA shapes, signed with the route of the shape (not live positions, not the timetable)",
  fittings: "the models of hydrants (their places are City records), litter bins and bus stop benches",
  stopSigns: "the models of stop signs (their places are City records, moved off the road where one falls in it)",
  turkeys: "wild turkeys",
  track: "rail track along the MBTA line shapes (approximate)",
  kerbside: "curbside bins, benches, bike racks, newspaper boxes, parking meters and sign posts on shop, office and civic frontage",
};

const NO_TRAFFIC = /^(proposed|construction|raceway|track|busway)$/;
const SERVICE_SKIP = /^(parking_aisle|driveway|drive-through|emergency_access)$/;
const RANK = {motorway: 6, trunk: 5, primary: 4, secondary: 3, tertiary: 2, unclassified: 1, residential: 1, living_street: 0, service: -1};

// A parked car's body seen from above: half its length and half its width, in feet (illustration; the
// largest of the car and truck shapes), and how close the walker comes before the car is left out.
export const BODY_HALF = [8.5, 3.6], BODY_CLEAR = 1.5;
/** Feet from (x, y) to the body of car c (centre c.x, c.y, heading c.h in radians, half length and width `half`); 0 inside. */
export function bodyGap(c, x, y, half = BODY_HALF) {
  const s = Math.sin(c.h), k = Math.cos(c.h), dx = x - c.x, dy = y - c.y;
  const along = Math.abs(dx * s + dy * k) - half[0], across = Math.abs(dx * k - dy * s) - half[1];
  return Math.hypot(Math.max(0, along), Math.max(0, across));
}

/** A small deterministic hash in [0, 1). */
export function hash(...v) {
  let n = 2166136261;
  for (const x of v) n = Math.imul(n ^ (Math.round(x * 10) | 0), 16777619) ^ (n >>> 13);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
}

const lines = g => (typeof g[0] === "number" ? [g] : g);
const cls = tags => String(tags.highway || "").replace(/_link$/, "");

/** Measured polyline in feet: {pts, cum, len}. */
export function measure(pts) {
  const cum = new Float64Array(pts.length / 2);
  for (let k = 1; k < cum.length; k++) cum[k] = cum[k - 1] + Math.hypot(pts[2 * k] - pts[2 * k - 2], pts[2 * k + 1] - pts[2 * k - 1]);
  return {pts, cum, len: cum[cum.length - 1] || 0};
}

/** The height of a measured track (`z`, feet at each point) at distance s along it. */
export function levelAlong(m, s) {
  const {cum, z} = m, n = cum.length;
  s = Math.max(0, Math.min(m.len, s));
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid;
    else hi = mid;
  }
  return z[lo] + (z[hi] - z[lo]) * ((s - cum[lo]) / (cum[hi] - cum[lo] || 1));
}

/** Point, unit direction and segment index at distance s along a measured line. */
export function along(m, s, out = {x: 0, y: 0, dx: 1, dy: 0}) {
  const {pts, cum} = m;
  const n = cum.length;
  s = Math.max(0, Math.min(m.len, s));
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid;
    else hi = mid;
  }
  const seg = cum[hi] - cum[lo] || 1, t = (s - cum[lo]) / seg;
  const ax = pts[2 * lo], ay = pts[2 * lo + 1], bx = pts[2 * hi], by = pts[2 * hi + 1];
  out.x = ax + (bx - ax) * t;
  out.y = ay + (by - ay) * t;
  out.dx = (bx - ax) / seg;
  out.dy = (by - ay) / seg;
  return out;
}

/**
 * A bus's axles through a turn. The front axle runs on the line at s; the rear axle is pulled after
 * it at the wheelbase, so on a corner of the route the body swings round in a curve and the rear cuts
 * the corner, as a real bus does, rather than pivoting on the polyline's vertex. `rear` is the last
 * rear axle point (null to start); a rear that is not about a wheelbase behind (a new bus, a jump
 * along the route) is placed on the line a straight wheelbase back. Returns {front, rear, heading,
 * steer}: heading radians clockwise from north, steer the front wheels' angle from the body's.
 */
export function trailAxle(line, s, rear, base) {
  const f = along(line, s, {});
  const front = {x: f.x, y: f.y};
  let rx, ry;
  const gap = rear ? Math.hypot(f.x - rear.x, f.y - rear.y) : 0;
  if (rear && gap > base * 0.7 && gap < base * 1.3) {
    rx = f.x - ((f.x - rear.x) / gap) * base;
    ry = f.y - ((f.y - rear.y) / gap) * base;
  } else {
    // Straight back along the line until a wheelbase away.
    let b = s - base;
    const q = {};
    for (let k = 0; k < 4; k++) {
      along(line, b, q);
      const c = Math.hypot(q.x - f.x, q.y - f.y);
      if (Math.abs(c - base) < 0.05 || b <= 0) break;
      b -= base - c;
    }
    along(line, b, q);
    const c = Math.hypot(q.x - f.x, q.y - f.y);
    // Short of the line's start: continue its first segment straight back.
    if (c < base * 0.99) [rx, ry] = [f.x - q.dx * base, f.y - q.dy * base];
    else [rx, ry] = [q.x, q.y];
  }
  const heading = Math.atan2(f.x - rx, f.y - ry);
  let steer = Math.atan2(f.dx, f.dy) - heading;
  steer = Math.atan2(Math.sin(steer), Math.cos(steer));
  return {front, rear: {x: rx, y: ry}, heading, steer};
}

/**
 * Where buses run. `lines` are measured route lines a bus drives along, its body `offset` feet to the
 * right of the line and `half` feet either side of that. Returns hit(x, y, r): true when a body of
 * half-width r centred at (x, y) would overlap that lane anywhere along a line, so a parked car is not
 * left standing where a bus will drive through it.
 */
export function busLane(lines, offset = 5.5, half = 4.25) {
  const g = grid(200), segs = [];
  for (const m of lines)
    for (let k = 1; k < m.cum.length; k++) {
      const ax = m.pts[2 * k - 2], ay = m.pts[2 * k - 1], bx = m.pts[2 * k], by = m.pts[2 * k + 1];
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 0.01) continue;
      const sg = {ax, ay, ux: (bx - ax) / L, uy: (by - ay) / L, L};
      segs.push(sg);
      g.add(sg, Math.min(ax, bx) - 20, Math.min(ay, by) - 20, Math.max(ax, bx) + 20, Math.max(ay, by) + 20);
    }
  return (x, y, r) => {
    let hit = false;
    g.near(x, y, 0, sg => {
      if (hit) return;
      const dx = x - sg.ax, dy = y - sg.ay;
      const t = dx * sg.ux + dy * sg.uy;
      if (t < -r || t > sg.L + r) return;
      // Right of travel: positive.
      const right = dx * sg.uy - dy * sg.ux;
      if (Math.abs(right - offset) < half + r) hit = true;
    });
    return hit;
  };
}

/** A uniform grid of items by their bounding box, for nearby queries. */
export function grid(cell = 250) {
  const cells = new Map();
  const key = (i, j) => i * 100003 + j;
  return {
    add(item, x0, y0, x1 = x0, y1 = y0) {
      for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++)
        for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) {
          const k = key(i, j);
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(item);
        }
    },
    near(x, y, r, fn) {
      const seen = new Set();
      for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++)
        for (let j = Math.floor((y - r) / cell); j <= Math.floor((y + r) / cell); j++)
          for (const it of cells.get(key(i, j)) || []) {
            if (seen.has(it)) continue;
            seen.add(it);
            fn(it);
          }
    },
  };
}

function inRing(x, y, r) {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i] / 10, yi = r[i + 1] / 10, xj = r[j] / 10, yj = r[j + 1] / 10;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/**
 * The driven street graph from OpenStreetMap street features, split where streets share a vertex.
 * Edges {id, name, cls, rank, width, oneway (1 along, -1 against, 0 both), a, b, ...measure}; nodes {x, y, edges}.
 */
export function driveGraph(streets) {
  const ways = [];
  for (const f of streets) {
    if (f.kind !== "line" || !f.tags) continue;
    const t = f.tags, c = cls(t), width = roadWidth(t);
    if (!(width > 0) || NO_TRAFFIC.test(t.highway) || RANK[c] === undefined) continue;
    if (c === "service" && SERVICE_SKIP.test(t.service || "")) continue;
    if (t.area === "yes") continue;
    const oneway = t.oneway === "yes" || t.oneway === "1" || t.junction === "roundabout" ? 1 : t.oneway === "-1" ? -1 : 0;
    for (const line of lines(f.g)) if (line.length >= 4) ways.push({id: f.id, t, c, width, measured: !!t.pavement_ft, oneway, line});
  }
  const uses = new Map();
  for (const {line} of ways)
    for (let k = 0; k < line.length; k += 2) {
      const key = line[k] + "," + line[k + 1];
      uses.set(key, (uses.get(key) || 0) + (k === 0 || k === line.length - 2 ? 2 : 1));
    }
  const nodes = [], ids = new Map(), edges = [];
  const node = (x, y) => {
    const key = x + "," + y;
    if (!ids.has(key)) {
      ids.set(key, nodes.length);
      nodes.push({x: x / 10, y: y / 10, edges: []});
    }
    return ids.get(key);
  };
  for (const w of ways) {
    let start = 0;
    for (let k = 2; k < w.line.length; k += 2) {
      const last = k === w.line.length - 2;
      if (!last && uses.get(w.line[k] + "," + w.line[k + 1]) < 2) continue;
      const piece = w.line.slice(start, k + 2);
      start = k;
      const pts = new Float64Array(piece.length);
      for (let i = 0; i < piece.length; i++) pts[i] = piece[i] / 10;
      const m = measure(pts);
      if (m.len < 1) continue;
      const e = {id: edges.length, way: w.id, mph: mph(w.t), name: w.t.name || "", cls: w.c, rank: RANK[w.c], width: w.width, oneway: w.oneway,
        lanes: parseInt(w.t.lanes) || 0, deck: !!w.t.bridge && w.t.bridge !== "no", a: node(piece[0], piece[1]), b: node(piece[piece.length - 2], piece[piece.length - 1]), ...m};
      edges.push(e);
      nodes[e.a].edges.push(e.id);
      nodes[e.b].edges.push(e.id);
    }
  }
  const index = grid(250);
  for (const e of edges) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < e.pts.length; k += 2) {
      x0 = Math.min(x0, e.pts[k]); x1 = Math.max(x1, e.pts[k]);
      y0 = Math.min(y0, e.pts[k + 1]); y1 = Math.max(y1, e.pts[k + 1]);
    }
    index.add(e, x0, y0, x1, y1);
  }
  return {nodes, edges, index};
}

/** Unit direction leaving node `n` along edge `e`, measured over the first `reach` feet. */
export function leaving(g, e, n, reach = 40) {
  const p = along(e, e.a === n ? Math.min(reach, e.len) : Math.max(0, e.len - reach));
  const o = g.nodes[n];
  const dx = p.x - o.x, dy = p.y - o.y, d = Math.hypot(dx, dy) || 1;
  return [dx / d, dy / d];
}

/** Nearest point on any edge within r feet: {e, s, x, y, d} or null. */
export function nearestEdge(g, x, y, r = 40, accept = () => true) {
  let best = null;
  g.index.near(x, y, r, e => {
    if (!accept(e)) return;
    const {pts, cum} = e;
    for (let k = 2; k < pts.length; k += 2) {
      const ax = pts[k - 2], ay = pts[k - 1], dx = pts[k] - ax, dy = pts[k + 1] - ay, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
      const px = ax + t * dx, py = ay + t * dy, d = Math.hypot(px - x, py - y);
      if (d <= r && (!best || d < best.d)) best = {e, s: cum[k / 2 - 1] + t * Math.sqrt(L2), x: px, y: py, d};
    }
  });
  return best;
}

/** Clusters of points within `r` feet of each other (single link). */
function clusters(points, r) {
  const out = [], used = new Uint8Array(points.length);
  for (let i = 0; i < points.length; i++) {
    if (used[i]) continue;
    const c = [i];
    used[i] = 1;
    for (let k = 0; k < c.length; k++)
      for (let j = 0; j < points.length; j++)
        if (!used[j] && Math.hypot(points[j][0] - points[c[k]][0], points[j][1] - points[c[k]][1]) <= r) {
          used[j] = 1;
          c.push(j);
        }
    out.push(c.map(i => points[i]));
  }
  return out;
}

const JOIN = 40; // feet: junction nodes this close are one intersection
const ARM = 34; // feet: the longest mast arm drawn

/** Mapped signal points grouped by the junction they stand at. `lights` are the middles of the City's signalised
 * junctions: a point within 170 ft of one is a signal of it, since at a wide junction the signals are mapped at the stop
 * lines, far from the middle. Other points go to the junction (graph node of three or more legs) within 75 ft of each;
 * those with none near are mid-block signals, clustered within 110 ft (node -1). */
function junctionGroups(g, points, lights = []) {
  const groups = [], lone = [], own = new Map();
  const legs = n => n.edges.reduce((k, id) => k + 1 + g.edges[id].rank / 10, 0);
  for (const [x, y] of lights) {
    let node = -1, most = 0;
    g.nodes.forEach((n, i) => {
      const d = Math.hypot(n.x - x, n.y - y);
      if (n.edges.length >= 3 && d < 60 && legs(n) - d / 30 > most) [most, node] = [legs(n) - d / 30, i];
    });
    if (node >= 0 && !groups.some(q => q.node === node)) {
      groups.push({node, pts: []});
      own.set(x + "," + y, groups.at(-1));
    }
  }
  for (const p of points) {
    let light = null, near = 170;
    for (const l of lights) {
      const d = Math.hypot(l[0] - p[0], l[1] - p[1]);
      if (d < near && own.has(l[0] + "," + l[1])) [near, light] = [d, l];
    }
    if (light) {
      own.get(light[0] + "," + light[1]).pts.push(p);
      continue;
    }
    let best = -1, bd = 75;
    g.nodes.forEach((n, i) => {
      if (n.edges.length < 3 || Math.abs(n.x - p[0]) > bd || Math.abs(n.y - p[1]) > bd) return;
      const d = Math.hypot(n.x - p[0], n.y - p[1]);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best < 0) {
      lone.push(p);
      continue;
    }
    const n = g.nodes[best];
    const same = groups.find(q => Math.hypot(g.nodes[q.node].x - n.x, g.nodes[q.node].y - n.y) <= JOIN);
    if (same) {
      same.pts.push(p);
      // The busiest node stands for the junction.
      if (n.edges.length > g.nodes[same.node].edges.length) same.node = best;
    } else groups.push({node: best, pts: [p]});
  }
  for (const pts of clusters(lone, 110)) groups.push({node: -1, pts});
  return groups;
}

/**
 * Signalised intersections from mapped OpenStreetMap signal points (feet). Each has its centre, the
 * mapped points, and one approach for each street leg that carries traffic toward it:
 * {d: outward unit vector, half: half width, name, cross: the street it meets, group: 0 or 1,
 *  post: [x, y], head: [x, y]}. The approach placement is illustration.
 */
export function signalPlan(g, points, {clear = () => true, walks = null, lights = []} = {}) {
  const out = [];
  // Real posts stand on the sidewalk: the first spot on one, out from the kerb of that corner, where there is one.
  const onWalk = (C, t, r, ahead, half) => {
    if (walks)
      for (const back of [0, 4, -4, 8, -8, 12, -12, -16, -20])
        for (let out = -Math.max(9, half / 2); out <= 18; out += 1.5) {
          const x = C.x + t[0] * (ahead + back) + r[0] * (half + out), y = C.y + t[1] * (ahead + back) + r[1] * (half + out);
          if (walks.hit(x, y, 0) && Math.hypot(x - C.x, y - C.y) <= 85 && clear(x, y)) return [x, y];
        }
    return null;
  };
  for (const {pts, node} of junctionGroups(g, points, lights)) {
    let C, centre = null;
    const raw = [];
    if (node >= 0) {
      // Each mapped signal belongs to the junction nearest it; a junction drawn as several close nodes
      // (a divided street, a doubled way) is one intersection.
      centre = {i: node};
      C = g.nodes[node];
      g.nodes.forEach((n, i) => {
        if (Math.abs(n.x - C.x) > JOIN || Math.abs(n.y - C.y) > JOIN || Math.hypot(n.x - C.x, n.y - C.y) > JOIN) return;
        for (const id of n.edges) {
          const e = g.edges[id];
          const o = g.nodes[e.a === i ? e.b : e.a];
          // Skip short links inside the junction itself.
          if (Math.hypot(o.x - C.x, o.y - C.y) <= JOIN) continue;
          const [dx, dy] = leaving(g, e, i, 60);
          // Traffic must be able to drive toward the centre along this leg.
          const toward = e.oneway === 0 || (e.oneway === 1 ? e.b === i : e.a === i);
          raw.push({d: [dx, dy], e, toward});
        }
      });
    } else {
      const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      const hit = nearestEdge(g, cx, cy, 60);
      if (!hit) continue;
      C = {x: hit.x, y: hit.y};
      const p = along(hit.e, hit.s);
      for (const s of [1, -1]) raw.push({d: [p.dx * s, p.dy * s], e: hit.e,
        toward: hit.e.oneway === 0 || hit.e.oneway === (s === 1 ? -1 : 1)});
    }
    // Merge legs that point the same way (a divided street, a doubled way).
    const legs = [];
    for (const r of raw) {
      const same = legs.find(l => l.d[0] * r.d[0] + l.d[1] * r.d[1] > Math.cos(Math.PI / 6));
      if (same) {
        same.toward = same.toward || r.toward;
        if (r.e.rank > same.e.rank || (r.e.rank === same.e.rank && r.e.width > same.e.width)) same.e = r.e;
        continue;
      }
      legs.push({...r});
    }
    if (legs.length < 2) continue;
    const axis = legs.reduce((a, l) => (l.e.rank > a.e.rank || (l.e.rank === a.e.rank && l.e.width > a.e.width) ? l : a), legs[0]).d;
    for (const l of legs) l.group = Math.abs(l.d[0] * axis[0] + l.d[1] * axis[1]) > Math.cos(Math.PI / 4) ? 0 : 1;
    // Two streets that come in side by side cannot both go: the lesser of them has a phase to itself.
    for (const l of legs) if (legs.some(o => o !== l && o.group === l.group && o.d[0] * l.d[0] + o.d[1] * l.d[1] > 0.3 && o.toward && l.toward && (o.e.rank > l.e.rank || (o.e.rank === l.e.rank && legs.indexOf(o) < legs.indexOf(l))))) l.third = true;
    for (const l of legs) if (l.third) l.group = 2;
    const crossHalf = group => Math.max(14, ...legs.filter(l => l.group !== group).map(l => l.e.width / 2));
    // The stop line of a leg: at the signal mapped on it, or short of the cross street.
    const stopLine = l => pts.reduce((far, [x, y]) => {
      const dx = x - C.x, dy = y - C.y, out = dx * l.d[0] + dy * l.d[1];
      return Math.abs(dx * l.d[1] - dy * l.d[0]) < 14 + out * 0.2 ? Math.max(far, out) : far;
    }, crossHalf(l.group) + 4);
    const approaches = [];
    for (const l of legs) {
      if (!l.toward) continue;
      const half = l.e.width / 2, t = [-l.d[0], -l.d[1]], r = [t[1], -t[0]];
      const ahead = crossHalf(l.group) + 7;
      const cross = legs.filter(o => o !== l && o.e.name && o.e.name !== l.e.name)
        .sort((a, b) => Math.abs(a.d[0] * l.d[0] + a.d[1] * l.d[1]) - Math.abs(b.d[0] * l.d[0] + b.d[1] * l.d[1]))[0];
      const twoWay = l.e.oneway === 0;
      // The post stands behind the kerb: step it out until it is off every carriageway and clear of the
      // line the walker follows.
      // A wide mapped street or a square may put that corner far off: then search along the leg and across
      // it, nearest first, for a spot on a City sidewalk (where the City maps them).
      let post = onWalk(C, t, r, ahead, half);
      if (!post) search: for (const back of [0, 8, -8, 16, -16, 26]) {
        for (const out of [4, 5.5, 7, 9, 11, 14, 0, -4, -8, -12, -16]) {
          if (back !== 0 && out > 9) continue;
          const p = [C.x + t[0] * (ahead + back) + r[0] * (half + out), C.y + t[1] * (ahead + back) + r[1] * (half + out)];
          if (Math.hypot(p[0] - C.x, p[1] - C.y) > 85 || onRoad(g, p[0], p[1], -1) || !clear(p[0], p[1])) continue;
          if (walks && (out <= 0 || back !== 0) && !walks.hit(p[0], p[1], 0.5)) continue;
          post = p;
          break search;
        }
      }
      if (!post) {
        // Last, the nearest spot off every carriageway within 45 ft of that corner, on a City sidewalk where
        // the City maps one there.
        const T = [C.x + t[0] * ahead + r[0] * (half + 4), C.y + t[1] * ahead + r[1] * (half + 4)];
        let bd = Infinity;
        for (let dx = -45; dx <= 45; dx += 4.5)
          for (let dy = -45; dy <= 45; dy += 4.5) {
            const d = Math.hypot(dx, dy), x = T[0] + dx, y = T[1] + dy;
            if (d > 45 || d >= bd || Math.hypot(x - C.x, y - C.y) > 85 || onRoad(g, x, y, -1) || !clear(x, y) || (walks && !walks.hit(x, y, 0.5))) continue;
            // Still on the approach's own side of the junction.
            if ((x - C.x) * r[0] + (y - C.y) * r[1] < 0) continue;
            bd = d;
            post = [x, y];
          }
      }
      if (!post) continue;
      // The mast arm reaches square across the approach from its post toward the middle of the lanes it
      // controls, and no further than a real arm (ARM ft): it never spans the street to the far kerb.
      const lane = twoWay ? half * 0.45 : 0;
      const across = (post[0] - C.x) * r[0] + (post[1] - C.y) * r[1];
      const reach = Math.sign(across - lane) * Math.min(Math.abs(across - lane), ARM);
      approaches.push({
        d: l.d, half, name: l.e.name, cross: cross ? cross.e.name : "", group: l.group,
        post,
        head: [post[0] - r[0] * reach, post[1] - r[1] * reach],
        stop: stopLine(l),
      });
      // On a main street a second head stands on a post at the near corner, before the crosswalk, facing
      // the same traffic (and anyone walking up that street): a post head only, no arm.
      if (l.e.rank < 2) continue;
      const beside = onWalk(C, [-t[0], -t[1]], r, ahead, half);
      near: for (const back of [0, 6, -6, 12]) {
        for (const out of [4, 5.5, 7, 9, 0, -4, -8, -12]) {
          const p = beside || [C.x - t[0] * (ahead + back) + r[0] * (half + out), C.y - t[1] * (ahead + back) + r[1] * (half + out)];
          if (Math.hypot(p[0] - C.x, p[1] - C.y) > 85 || onRoad(g, p[0], p[1], -1) || !clear(p[0], p[1])) continue;
          if (walks && (out <= 0 || back !== 0) && !walks.hit(p[0], p[1], 0.5)) continue;
          if (approaches.some(a => Math.hypot(a.post[0] - p[0], a.post[1] - p[1]) < 14)) continue;
          approaches.push({d: l.d, half, name: l.e.name, cross: cross ? cross.e.name : "", group: l.group,
            post: p, head: [p[0], p[1]], stop: stopLine(l), nearSide: true});
          break near;
        }
      }
    }
    if (approaches.length) out.push({x: C.x, y: C.y, node: centre ? centre.i : -1, points: pts, approaches, phases: legs.some(l => l.group === 2) ? 3 : 2});
  }
  return out;
}

/** The phase of a signal group at time t seconds: "green", "yellow" or "red", one group after another. Illustration. */
export function signalPhase(group, t, offset = 0, phases = 2) {
  const cycle = 28 * phases, s = (((t + offset) % cycle) + cycle) % cycle - 28 * group;
  return s < 0 || s >= 27 ? "red" : s < 23 ? "green" : "yellow";
}

/** True when (x, y) lies inside the illustrated carriageway of any street of the graph. */
export function onRoad(g, x, y, margin = 0.3) {
  let hit = false;
  g.index.near(x, y, 30, e => {
    if (hit) return;
    const {pts} = e, h = e.width / 2 - margin;
    for (let k = 2; k < pts.length && !hit; k += 2) {
      const ax = pts[k - 2], ay = pts[k - 1], dx = pts[k] - ax, dy = pts[k + 1] - ay, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
      if (Math.hypot(ax + t * dx - x, ay + t * dy - y) < h) hit = true;
    }
  });
  return hit;
}

/** A lookup of City polygons (driveways, sidewalks; flat tenths rings) by point. */
export const polygonIndex = features => drivewayIndex(features);

/** A lookup of City driveway polygons (flat tenths rings) by point. */
export function drivewayIndex(features) {
  const idx = grid(100);
  for (const f of features || []) {
    if (f.kind === "line" || f.kind === "point") continue;
    for (const r of lines(f.g)) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < r.length; k += 2) {
        x0 = Math.min(x0, r[k]); x1 = Math.max(x1, r[k]);
        y0 = Math.min(y0, r[k + 1]); y1 = Math.max(y1, r[k + 1]);
      }
      idx.add({r, x0: x0 / 10, y0: y0 / 10, x1: x1 / 10, y1: y1 / 10}, x0 / 10, y0 / 10, x1 / 10, y1 / 10);
    }
  }
  return {
    /** True when (x, y) lies within `pad` feet of a driveway's box and inside it or near it. */
    hit(x, y, pad = 0) {
      let found = false;
      idx.near(x, y, pad + 1, d => {
        if (found || x < d.x0 - pad || x > d.x1 + pad || y < d.y0 - pad || y > d.y1 + pad) return;
        if (pad === 0 ? inRing(x, y, d.r) : inRing(x, y, d.r) || [[pad, 0], [-pad, 0], [0, pad], [0, -pad]].some(([a, b]) => inRing(x + a, y + b, d.r)))
          found = true;
      });
      return found;
    },
  };
}

/** Points to keep clear of, by a radius each: [[x, y, r], ...] in feet. */
export function clearance(list) {
  const idx = grid(100);
  for (const p of list) idx.add(p, p[0] - p[2], p[1] - p[2], p[0] + p[2], p[1] + p[2]);
  return (x, y) => {
    let hit = false;
    idx.near(x, y, 1, p => (hit = hit || Math.hypot(p[0] - x, p[1] - y) < p[2]));
    return hit;
  };
}

const LAMP_CLASSES = new Set(["primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "trunk"]);

/** The kerb on one side of a street (feet from the centreline along the unit normal nx, ny): where the City
 * maps sidewalks, the first sidewalk point out from the centreline, since the drawn road surface reaches
 * that kerb; else the street's illustrated half width. */
function kerbOffset(walks, e, x, y, nx, ny) {
  if (e.measured) return e.width / 2; // the City's pavement edge is the kerb
  if (!walks) return e.width / 2;
  let off = Math.max(5, e.width * 0.22);
  for (; off <= e.width / 2 + 16; off += 2) if (walks.hit(x + nx * off, y + ny * off, 0)) break;
  if (off > e.width / 2 + 16) return e.width / 2;
  if (walks.hit(x + nx * (off - 1), y + ny * (off - 1), 0)) off -= 1;
  return off;
}

/**
 * The City's recorded poles in the shape lampPlanner gives. features: [{p: {TYPE, LUMENS}, g: [[x, y]]}] in
 * tenths of a foot. SL is a light pole, the rest are utility poles; a pole carries a lamp only where the City
 * records one. Each faces its nearest street.
 *
 * About one point in 13 falls on the City's own pavement (`paved`). Aerial photos show the pole itself at the curb
 * beside it, so up to POLE_OFF feet the pole is stood there. Farther in, the photos show no pole (the junction or
 * the lot was rebuilt, or the lamp hangs on a bridge over the road, `deck`), and it is left out.
 */
export const POLE_OFF = 15;
export function recordedPoles(g, features, {paved = null, deck = () => false, drive = null} = {}) {
  const cells = new Map(), at = v => Math.floor(v / 200);
  for (const f of features) {
    const x = f.g[0][0] / 10, y = f.g[0][1] / 10, key = at(x) + "," + at(y);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push({x, y, u: 0, v: 0, kind: {SL: "davit", GAS: "gas", POST: "post"}[f.p.TYPE] || "utility", lit: f.p.LUMENS > 0 || f.p.TYPE === "SL", edge: null});
  }
  const face = l => {
    if (l.u || l.v || l.gone) return l;
    if (paved && !clearOf([paved], l.x, l.y, 0.5)) {
      const spot = deck(l.x, l.y) ? null : nearestClear(l.x, l.y, paved, POLE_OFF);
      if (!spot) {
        l.gone = true;
        return l;
      }
      [l.x, l.y] = spot;
    }
    // A point a few feet into a driveway is a pole beside it.
    if (drive && drive(l.x, l.y)) [l.x, l.y] = nearestClear(l.x, l.y, (x, y) => drive(x, y) || !!paved && paved(x, y), 9) || [l.x, l.y];
    const hit = nearestEdge(g, l.x, l.y, 90);
    const dx = hit ? hit.x - l.x : 1, dy = hit ? hit.y - l.y : 0, d = Math.hypot(dx, dy) || 1;
    l.u = dx / d;
    l.v = dy / d || 0;
    return l;
  };
  return {
    edge: () => [],
    box(x0, y0, x1, y1) {
      const out = [];
      // A pole may be stood across a cell line from its record.
      for (let i = at(x0 - POLE_OFF); i <= at(x1 + POLE_OFF); i++)
        for (let j = at(y0 - POLE_OFF); j <= at(y1 + POLE_OFF); j++)
          for (const l of cells.get(i + "," + j) || []) if (!face(l).gone && l.x >= x0 && l.x < x1 && l.y >= y0 && l.y < y1) out.push(l);
      return out;
    },
  };
}

/**
 * Street lamps [{x, y, u, v, kind, edge}] (u, v the unit vector from the pole toward the street), planned
 * one street at a time on demand: edge(e) for one way, box(x0, y0, x1, y1) for the lamps standing in a box.
 * Main streets get davit lamps on both sides, staggered; side streets wooden utility poles on one side.
 */
export function lampPlanner(g, {avoid = [], drives = null, walks = null, clear: walkClear = () => true} = {}) {
  const clear = clearance(avoid);
  // Lamps: davit lamps on both sides of a main street, wooden utility poles on one side of a side street.
  if (lamper) for (const e of g.edges) lamps.push(...lamper.edge(e));
  // Name blades at junctions where differently named streets meet.
  g.nodes.forEach((n, i) => {
    if (n.edges.length < 3) return;
    const named = [...new Set(n.edges.map(id => g.edges[id]).filter(e => e.name && e.rank >= 0).map(e => e.name))];
    if (named.length < 2 || signalAt(n.x, n.y)) return;
    const es = n.edges.map(id => g.edges[id]);
    const a = es.find(e => e.name === named[0]), b = es.find(e => e.name === named[1]);
    const [ax, ay] = leaving(g, a, i), [bx, by] = leaving(g, b, i);
    const off = Math.max(a.width, b.width) / 2 + 5;
    const sin = Math.abs(ax * by - ay * bx) || 1;
    const k0 = Math.min(off / Math.max(0.5, sin), off * 1.8);
    // The corner between the two streets, out past both kerbs, or the next corner round where that one has no
    // room. A flared or skewed corner's kerb lies farther out than the streets' widths say.
    for (const [sa, sb] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      let cx = sa * ax + sb * bx, cy = sa * ay + sb * by;
      const cl = Math.hypot(cx, cy);
      [cx, cy] = cl < 0.2 ? [-ay * sa, ax * sa] : [cx / cl, cy / cl];
      for (let k = k0; k <= k0 + 36; k += 1.5) {
        const x = n.x + cx * k, y = n.y + cy * k;
        if (onRoad(g, x, y, -1) || clear(x, y) || (drives && drives.hit(x, y, 1)) || !walkClear(x, y)) continue;
        names.push({x, y, names: [named[0], named[1]], dirs: [[ax, ay], [bx, by]]});
        return;
      }
    }
  });
  // Litter bins at the corners of signalised junctions (illustration).
  const fittings = [];
  for (const sg of signals)
    for (const a of sg.approaches) {
      const t = [-a.d[0], -a.d[1]];
      const x = a.post[0] - t[0] * 5 + t[1] * 1.5, y = a.post[1] - t[1] * 5 - t[0] * 1.5;
      if (onRoad(g, x, y, -0.8) || (drives && drives.hit(x, y, 1)) || (walks && !walks.hit(x, y, 2.5)) || !walkClear(x, y)) continue;
      fittings.push({kind: "bin", x, y, axis: Math.atan2(a.d[1], a.d[0])});
    }
  return {lamps, names, fittings};
}

/**
 * Static street furniture along the graph: lamps [{x, y, u, v, kind}] (u, v the unit vector from the
 * pole toward the street), name blades [{x, y, names: [a, b], angle}] and the bins at signals. `avoid` lists
 * [x, y, r] points to keep clear (crossings, signals, stops); `drives` is a drivewayIndex.
 */
export function furniturePlan(g, {avoid = [], drives = null, signals = [], walks = null, clear: walkClear = () => true, lamps: withLamps = true} = {}) {
  const names = [];
  const lamper = withLamps ? lampPlanner(g, {avoid, drives, walks, clear: walkClear}) : null;
  const lamps = [];
  const clear = clearance(avoid);
  const signalAt = clearance(signals.map(s => [s.x, s.y, 120]));
  // Lamps: davit lamps on both sides of a main street, wooden utility poles on one side of a side street.
  if (lamper) for (const e of g.edges) lamps.push(...lamper.edge(e));
  // Name blades at junctions where differently named streets meet.
  g.nodes.forEach((n, i) => {
    if (n.edges.length < 3) return;
    const named = [...new Set(n.edges.map(id => g.edges[id]).filter(e => e.name && e.rank >= 0).map(e => e.name))];
    if (named.length < 2 || signalAt(n.x, n.y)) return;
    const es = n.edges.map(id => g.edges[id]);
    const a = es.find(e => e.name === named[0]), b = es.find(e => e.name === named[1]);
    const [ax, ay] = leaving(g, a, i), [bx, by] = leaving(g, b, i);
    const off = Math.max(a.width, b.width) / 2 + 5;
    const sin = Math.abs(ax * by - ay * bx) || 1;
    const k0 = Math.min(off / Math.max(0.5, sin), off * 1.8);
    // The corner between the two streets, out past both kerbs, or the next corner round where that one has no
    // room. A flared or skewed corner's kerb lies farther out than the streets' widths say.
    for (const [sa, sb] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      let cx = sa * ax + sb * bx, cy = sa * ay + sb * by;
      const cl = Math.hypot(cx, cy);
      [cx, cy] = cl < 0.2 ? [-ay * sa, ax * sa] : [cx / cl, cy / cl];
      for (let k = k0; k <= k0 + 36; k += 1.5) {
        const x = n.x + cx * k, y = n.y + cy * k;
        if (onRoad(g, x, y, -1) || clear(x, y) || (drives && drives.hit(x, y, 1)) || !walkClear(x, y)) continue;
        names.push({x, y, names: [named[0], named[1]], dirs: [[ax, ay], [bx, by]]});
        return;
      }
    }
  });
  // Litter bins at the corners of signalised junctions (illustration).
  const fittings = [];
  for (const sg of signals)
    for (const a of sg.approaches) {
      const t = [-a.d[0], -a.d[1]];
      const x = a.post[0] - t[0] * 5 + t[1] * 1.5, y = a.post[1] - t[1] * 5 - t[0] * 1.5;
      if (onRoad(g, x, y, -0.8) || (drives && drives.hit(x, y, 1)) || (walks && !walks.hit(x, y, 2.5)) || !walkClear(x, y)) continue;
      fittings.push({kind: "bin", x, y, axis: Math.atan2(a.d[1], a.d[0])});
    }
  return {lamps, names, fittings};
}

/**
 * The City's stop signs on the street graph. stops: [[east, north, heading, yield], ...] in feet and radians: a junction
 * and the way the traffic it stops is heading. Returns [{x, y, h, edge, node, back, yield}]: the sign at the right-hand
 * kerb before the cross street (x null where no spot is `clear`), and how far short of the junction that traffic stands.
 */
export function stopPlan(g, stops, clear = () => true) {
  const index = grid(150), out = [], seen = new Set();
  g.nodes.forEach((n, i) => n.edges.length >= 3 && index.add(i, n.x, n.y));
  for (const [x, y, h, give] of stops) {
    let node = -1, bd = 40;
    index.near(x, y, 40, i => {
      const d = Math.hypot(g.nodes[i].x - x, g.nodes[i].y - y);
      if (d < bd) [bd, node] = [d, i];
    });
    if (node < 0) continue;
    const n = g.nodes[node], ux = Math.sin(h), uy = Math.cos(h);
    let edge = null, best = 0.75, cross = 0;
    const ways = n.edges.map(id => [g.edges[id], ...leaving(g, g.edges[id], node)]);
    for (const [e, lx, ly] of ways) {
      const along = -(lx * ux + ly * uy);
      if (along > best && !(e.oneway && (e.oneway === 1) !== (e.b === node))) [best, edge] = [along, e];
    }
    if (!edge || seen.has(edge.id * 2 + (edge.b === node ? 1 : 0))) continue;
    seen.add(edge.id * 2 + (edge.b === node ? 1 : 0));
    for (const [e, lx, ly] of ways) if (e !== edge && Math.abs(lx * uy - ly * ux) > 0.5) cross = Math.max(cross, e.width);
    // Behind the kerb at the stop line, or as near to there as is off the road: a wide corner's kerb swings back.
    const back = (cross || 26) / 2 + 16;
    let at = null;
    find: for (let b = 0; b <= 32; b += 4) for (let r = 3; r <= 15; r += 1.5) {
      const px = n.x - ux * (back + b) + uy * (edge.width / 2 + r), py = n.y - uy * (back + b) - ux * (edge.width / 2 + r);
      if (!clear(px, py)) continue;
      at = [px, py];
      break find;
    }
    out.push({x: at && at[0], y: at && at[1], h, edge: edge.id, node, back: back - 2, yield: !!give});
  }
  return out;
}

/**
 * Parked cars in the parking stalls the City paints. `ticks` are the City's short road-paint lines
 * ([x0, y0, x1, y1] feet): a stall line runs square to the kerb, about 7 ft long, and the stalls of a
 * block side are the gaps between consecutive lines. A car (illustration) stands in most stalls, facing
 * the traffic on its side. Returns [{x, y, h, seed}], h the heading in radians clockwise from north.
 */
export function stallPlan(g, ticks, {fill = 0.85} = {}) {
  const marks = [], angled = [];
  const p = {x: 0, y: 0, dx: 1, dy: 0};
  for (const [x0, y0, x1, y1] of ticks) {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 5.5 || len > 22) continue;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const hit = nearestEdge(g, mx, my, 70, e => e.rank >= 1);
    if (!hit) continue;
    along(hit.e, hit.s, p);
    const lat = (mx - p.x) * p.dy - (my - p.y) * p.dx; // right of the edge's a-to-b direction: > 0
    if (Math.abs(lat) < 8) continue;
    const cos = Math.abs(((x1 - x0) * p.dx + (y1 - y0) * p.dy) / len);
    // Square to the street, and out at the kerb side of it, not a lane line down the middle: a parallel
    // stall's end mark.
    if (len <= 9.5 && cos <= 0.35) {
      marks.push({x: mx, y: my, dx: p.dx, dy: p.dy, e: hit.e, side: Math.sign(lat)});
      continue;
    }
    // A long line at an angle to the street, out at the kerb: the side of an angled stall.
    if (len >= 12 && cos > 0.3 && cos < 0.95) {
      // Pointing in toward the kerb, the way a car noses into the stall.
      let ux = (x1 - x0) / len, uy = (y1 - y0) / len;
      if ((ux * p.dy - uy * p.dx) * Math.sign(lat) < 0) {
        ux = -ux;
        uy = -uy;
      }
      angled.push({x: mx, y: my, ux, uy, dx: p.dx, dy: p.dy});
    }
  }
  // A stall is the gap between a line and the next one along the kerb (the edge it falls on may change
  // between them).
  const idx = grid(60);
  for (const m of marks) idx.add(m, m.x, m.y, m.x, m.y);
  const out = [];
  for (const m of marks) {
    let next = null, best = Infinity;
    idx.near(m.x, m.y, 28, o => {
      if (o === m) return;
      const fwd = (o.x - m.x) * m.dx + (o.y - m.y) * m.dy, off = Math.abs((o.x - m.x) * m.dy - (o.y - m.y) * m.dx);
      if (fwd >= 16 && fwd <= 27 && off < 4 && Math.abs(o.dx * m.dx + o.dy * m.dy) > 0.9 && fwd < best) {
        best = fwd;
        next = o;
      }
    });
    if (!next || hash(Math.round(m.x), Math.round(m.y), 31) > fill) continue;
    const x = (m.x + next.x) / 2, y = (m.y + next.y) / 2, e = m.e;
    // A line the City drew twice makes one stall.
    if (out.some(o => Math.abs(o.x - x) < 6 && Math.abs(o.y - y) < 6)) continue;
    // Facing the way traffic runs on that side (on the right of a one-way street, its own way).
    const dir = e.oneway ? e.oneway : m.side > 0 ? 1 : -1;
    out.push({x, y, h: Math.atan2(m.dx * dir, m.dy * dir) + (hash(x, y, 5) - 0.5) * 0.03, seed: Math.floor(hash(x, y, 9) * 1e6), stall: true});
  }
  // An angled stall is the gap between two of its side lines, about a car's width apart along the kerb
  // and drawn the same way. The car sits between them, nose to the kerb, along the lines.
  const aidx = grid(60);
  for (const m of angled) aidx.add(m, m.x, m.y, m.x, m.y);
  for (const m of angled) {
    let next = null, best = Infinity;
    aidx.near(m.x, m.y, 20, o => {
      if (o === m) return;
      const fwd = (o.x - m.x) * m.dx + (o.y - m.y) * m.dy, off = Math.abs((o.x - m.x) * m.dy - (o.y - m.y) * m.dx);
      if (fwd >= 7 && fwd <= 16 && off < 4 && o.ux * m.ux + o.uy * m.uy > 0.95 && fwd < best) {
        best = fwd;
        next = o;
      }
    });
    if (!next || hash(Math.round(m.x), Math.round(m.y), 31) > fill) continue;
    // The car's middle a little toward the kerb from the lines' middles: its nose near the line ends.
    const x = (m.x + next.x) / 2 + m.ux * 0.8, y = (m.y + next.y) / 2 + m.uy * 0.8;
    if (out.some(o => Math.abs(o.x - x) < 5 && Math.abs(o.y - y) < 5)) continue;
    out.push({x, y, h: Math.atan2(m.ux, m.uy) + (hash(x, y, 5) - 0.5) * 0.04, seed: Math.floor(hash(x, y, 9) * 1e6), stall: true, angled: true});
  }
  return out;
}

/**
 * The City's painted parking lines ([x0, y0, x1, y1] feet), split into those in a mapped parking lot and those
 * on a street. features: asphalt-paint [{p: {Type}, g: [line]}]; lots: parking-lots [{g: rings}], both in tenths.
 */
export function parkingLines(features, lots) {
  const idx = grid(200), street = [], lot = [];
  for (const f of lots) {
    const xs = f.g[0].filter((_, k) => k % 2 === 0), ys = f.g[0].filter((_, k) => k % 2);
    const at = (fn, list) => list.reduce((a, b) => fn(a, b)) / 10;
    idx.add(f.g, at(Math.min, xs), at(Math.min, ys), at(Math.max, xs), at(Math.max, ys));
  }
  for (const f of features) {
    if (!f.p || !/^(ROAD|PARKING)$/.test(f.p.Type)) continue;
    for (const l of f.g) {
      if (l.length !== 4) continue;
      let inside = false;
      const x = (l[0] + l[2]) / 2, y = (l[1] + l[3]) / 2;
      idx.near(x / 10, y / 10, 0, rings => (inside = inside || inRings(x, y, rings)));
      (inside ? lot : street).push(l.map(v => v / 10));
    }
  }
  return {street, lot};
}

/**
 * Parked cars in the spaces the City paints in its lots. A space is the gap, about a car's width and door,
 * between two side lines drawn the same way; a line twice as long is shared by two spaces nose to nose. A car
 * (illustration) stands in some of the spaces. Returns [{x, y, h, seed, lot: true}] like stallPlan's list.
 */
export function lotPlan(lines, {fill = 0.6, clear = () => false} = {}) {
  const sides = [], idx = grid(40), taken = grid(40), out = [];
  for (const [x0, y0, x1, y1] of lines) {
    const len = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / len, uy = (y1 - y0) / len;
    const n = len >= 13 && len <= 24 ? 1 : len >= 30 && len <= 42 ? 2 : 0;
    for (let k = 0; k < n; k++) sides.push({x: x0 + ux * len * (k + 0.5) / n, y: y0 + uy * len * (k + 0.5) / n, ux, uy});
  }
  for (const s of sides) idx.add(s, s.x, s.y);
  for (const s of sides) {
    let next = null, best = Infinity;
    idx.near(s.x, s.y, 14, o => {
      const dx = o.x - s.x, dy = o.y - s.y, over = dx * -s.uy + dy * s.ux;
      if (o === s || Math.abs(o.ux * s.ux + o.uy * s.uy) < 0.97 || Math.abs(dx * s.ux + dy * s.uy) > 5) return;
      if (over >= 7.5 && over <= 11.5 && over < best) [best, next] = [over, o];
    });
    if (!next) continue;
    const x = (s.x + next.x) / 2, y = (s.y + next.y) / 2;
    if (hash(x, y, 31) > fill || clear(x, y)) continue;
    let free = true;
    taken.near(x, y, 7, o => (free = free && Math.hypot(o.x - x, o.y - y) >= 7));
    if (!free) continue;
    const c = {x, y, h: Math.atan2(s.ux, s.uy) + (hash(x, y, 7) < 0.5 ? Math.PI : 0) + (hash(x, y, 5) - 0.5) * 0.05, seed: Math.floor(hash(x, y, 9) * 1e6), lot: true};
    taken.add(c, x, y);
    out.push(c);
  }
  return out;
}

/**
 * Shop frontage: the street sides that shop and office structures face. `outlines` are rings of
 * [x, y, x, y, ...] in feet, one or more per structure. A block side (an edge of the street graph,
 * one side) with any 20 ft of such an outline within 35 ft of its kerb is shop frontage. Returns a Map from
 * edge id * 2 + (side > 0) to {e, side, spans: [[s0, s1], ...]}. Illustration input: the use class
 * comes from the assessor record; the frontage it implies is drawn, not recorded.
 */
export function frontage(g, outlines, out = new Map()) {
  const p = {x: 0, y: 0, dx: 1, dy: 0};
  for (const r of outlines)
    for (let k = 0; k + 3 < r.length; k += 2) {
      const ax = r[k], ay = r[k + 1], bx = r[k + 2], by = r[k + 3], L = Math.hypot(bx - ax, by - ay);
      for (let t = 10; t < L; t += 20) {
        const x = ax + ((bx - ax) * t) / L, y = ay + ((by - ay) * t) / L;
        const hit = nearestEdge(g, x, y, 75, e => e.rank >= 1 && e.rank <= 4);
        if (!hit || Math.hypot(hit.x - x, hit.y - y) - hit.e.width / 2 > 35) continue;
        along(hit.e, hit.s, p);
        const side = p.dy * (x - hit.x) - p.dx * (y - hit.y) >= 0 ? 1 : -1;
        const key = hit.e.id * 2 + (side > 0 ? 1 : 0);
        if (!out.has(key)) out.set(key, {e: hit.e, side, spans: []});
        // A shop on a block marks that whole block side: the street outside a shop is a shopping street.
        if (!out.get(key).spans.length) out.get(key).spans.push([0, hit.e.len]);
      }
    }
  return out;
}

const KERBSIDE = ["bin", "meter", "rack", "newsbox", "bench", "meter", "sign", "rack", "meter", "bin", "newsbox", "bench"];

/**
 * Kerbside furniture along shop frontage, one piece every 26 ft or so in the strip behind the kerb:
 * bins, benches, bike racks, newspaper boxes, parking meters and sign posts (illustration). `taken`
 * is a Set of slot keys already filled, so neighbouring tiles never place the same slot twice.
 */
export function kerbsidePlan(g, sides, {avoid = [], drives = null, walks = null, clear: walkClear = () => true, taken = new Set(), added = []} = {}) {
  const items = [], clear = clearance(avoid), p = {x: 0, y: 0, dx: 1, dy: 0};
  const STEP = 26;
  for (const {e, side, spans} of sides) {
    const nodeClear = n => {
      const node = g.nodes[n];
      if (node.edges.length < 3) return 4;
      // Where the City maps the sidewalks the corner is found from them (crossings are kept clear anyway).
      return Math.min(walks ? 14 : Infinity, Math.max(14, ...node.edges.map(id => g.edges[id].width / 2)) + 8);
    };
    const lo = nodeClear(e.a), hi = e.len - nodeClear(e.b);
    for (const [a, b] of spans)
      for (let k = Math.ceil(Math.max(a, lo) / STEP); k * STEP <= Math.min(b, hi); k++) {
        const slot = e.id + ":" + side + ":" + k;
        if (taken.has(slot)) continue;
        taken.add(slot);
        added.push(slot);
        const kind = KERBSIDE[Math.floor(hash(e.id, k, side, 31) * KERBSIDE.length)];
        // Every slot a little off the grid, so a block does not read as a fence.
        along(e, k * STEP + (hash(e.id, k, 33) - 0.5) * 8, p);
        const nx = p.dy * side, ny = -p.dx * side;
        // The mapped width and the City kerb differ by a few feet: take the first spot behind the
        // drawn carriageway that is on the City sidewalk.
        const lead = kind === "meter" || kind === "sign" ? 1.4 : 2.3;
        const kerb = kerbOffset(walks, e, p.x, p.y, nx, ny);
        let x = 0, y = 0, found = false;
        for (const extra of [0, 1.5, 3, 4.5, 6.5, 9, 12]) {
          const off = kerb + lead + extra;
          x = p.x + nx * off;
          y = p.y + ny * off;
          if (walks ? !walks.hit(x, y, 0.5) || (!walks.hit(x, y, 0) && onRoad(g, x, y, -0.8)) : onRoad(g, x, y, -0.8)) continue;
          if (!walkClear(x, y)) continue;
          found = true;
          break;
        }
        if (!found || clear(x, y) || (drives && drives.hit(x, y, 2))) continue;
        // axis: the direction along the kerb; benches and boxes face the walk, away from the street.
        items.push({kind, x, y, axis: Math.atan2(p.dy, p.dx), u: -nx, v: -ny, seed: Math.floor(hash(e.id, k, side, 35) * 1e6)});
      }
  }
  return items;
}

/** Bucket items with {x, y} by 1,000 ft tile key. */
export function byTile(items, key) {
  const out = new Map();
  for (const it of items) {
    const k = key(it.x, it.y);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(it);
  }
  return out;
}

/** Shorten a street name for a blade: "Salem Street" -> "Salem St". */
export function bladeName(name) {
  return String(name)
    .replace(/\bStreet$/, "St").replace(/\bAvenue$/, "Ave").replace(/\bRoad$/, "Rd").replace(/\bPlace$/, "Pl")
    .replace(/\bParkway$/, "Pkwy").replace(/\bSquare$/, "Sq").replace(/\bTerrace$/, "Ter").replace(/\bCourt$/, "Ct")
    .replace(/\bBoulevard$/, "Blvd").replace(/\bHighway$/, "Hwy").replace(/\bDrive$/, "Dr").replace(/\bLane$/, "Ln");
}
