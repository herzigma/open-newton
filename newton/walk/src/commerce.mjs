// Commercial buildings: malls, plazas, big stores, offices, garages and warehouses, each in its own walls and windows.
//
// Place, size and height are measured, as for the landmarks: the MassGIS outline and the roof returns of the 2021 USGS LiDAR
// survey. What a front is made of, the kind of its windows, its entrance and the names on it are read from the dated street
// photograph cited with each building (data/newton/commercial-buildings.json). The spacing of windows, the size of letters
// and the exact place of a door are illustration.
//
// A building has one look for the walls nobody sees from the street, and a look for each of its `sides`. A side may be a row
// of unlike `fronts`, as at a mall where every store has its own.
//
// Interface: setCommercial(json) takes in data/newton/walk/fronts/commercial.json.gz
import {photoTint} from "./fronts.mjs";
import {WALLS, addMarks} from "./landmarks.mjs";

const FOOT = -24;       // ft a wall goes on down below the level it was measured from
const PARAPET = 1.6;    // ft the walls stand over a flat roof
const SQUARE = 0.62;    // how nearly a wall must look the way its side does
const GLASS = "#b3c4ce", DARK = "#2a2f33";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const hexOf = c => "#" + c.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => hexOf(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
const lift = (hex, by) => hexOf(rgb(hex).map(v => v * by));

/** A color read from a photograph, as it must be laid on to look so in the Walk's light, which deepens the middling tones. */
const seen = hex => hexOf(rgb(hex).map(v => 255 * (v / 255) ** 0.78));

/** The material and color of a wall. A color seen in a photograph goes over a pale texture, so that it comes out as seen. */
function skinOf(word, color) {
  const [mat, tone] = WALLS[word] || WALLS.stucco;
  if (/panels/.test(word)) return ["panels", lift(seen(color || tone), 1.03)];
  if (!color) return [mat, tone];
  return mat === "brick" || mat === "buff" ? ["buff", lift(seen(color), 1.06)] : [mat, lift(seen(color), mat === "ashlar" || mat === "rubble" ? 1.12 : 1.02)];
}

/** Tinted glass mirrors a good deal of the sky. */
const sky = tint => mix(seen(tint), "#dcebf4", 0.3);

/** A wall of the file: its ends, its way and its outward normal, and rows of [feet along, foot, top]. */
function lineOf(run) {
  const a = [run[0] / 10, run[1] / 10], b = [run[2] / 10, run[3] / 10], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, rows = [];
  for (let i = 6; i < run.length; i += 3) rows.push([run[i] / 10, run[i + 1] / 10, run[i + 2] / 10]);
  const e = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  return {a, b, L, e, n: [e[1], -e[0]], rows, outer: run[4] === 1 || run[4] === 3};
}

function at(rows, s, j) {
  let i = 1;
  while (i < rows.length - 1 && rows[i][0] < s) i++;
  const [p, q] = [rows[i - 1], rows[i]], t = q[0] - p[0] < 0.05 ? 1 : clamp((s - p[0]) / (q[0] - p[0]), 0, 1);
  return p[j] + (q[j] - p[j]) * t;
}

/** The middle value of [value, weight] pairs. */
function median(pairs) {
  const l = pairs.filter(p => Number.isFinite(p[0])).sort((p, q) => p[0] - q[0]), half = l.reduce((a, p) => a + p[1], 0) / 2;
  let sum = 0;
  for (const [v, w] of l) if ((sum += w) >= half) return v;
  return 0;
}

/** How a building of the file is put together, on the kit of landmark-kit.mjs. */
export function commerce(mark) {
  return k => {
    const roofTone = mark.rgb ? hexOf(photoTint(mark.rgb, 0.62).map(v => v * 255)) : "#9a9c9b", slopeTone = mark.slope || (mark.rgb ? roofTone : "#737981");
    for (const ring of mark.faces) {
      const pts = [];
      for (let i = 0; i < ring.length; i += 3) pts.push([ring[i] / 10, ring[i + 1] / 10, ring[i + 2] / 10]);
      const zs = pts.map(p => p[2]), level = Math.max(...zs) - Math.min(...zs) < 1.6;
      k.face(level ? "flat" : "slate", level ? roofTone : slopeTone, pts);
    }
    if (mark.draw === "pumps") return pumps();
    const c = Math.cos(mark.turn), d = Math.sin(mark.turn);
    const way = deg => { const x = Math.sin((deg * Math.PI) / 180), y = Math.cos((deg * Math.PI) / 180); return [x * c + y * d, y * c - x * d]; };
    const walls = mark.runs.map(lineOf), outer = walls.filter(w => w.outer);
    const sides = (mark.sides || []).map(s => ({...s, f: way(s.faces)}));
    for (const w of walls) {
      const near = sides.map(s => [s, s.f[0] * w.n[0] + s.f[1] * w.n[1]]).sort((p, q) => q[1] - p[1])[0];
      w.side = near && near[1] > SQUARE ? near[0] : null;
      if (!w.side && near && w.L < 32 && near[1] > -0.25) [w.side, w.turned] = [near[0], true]; // the return of a bay, or the slant of a corner
      w.top = median(w.rows.slice(1).map((r, i) => [(r[2] + w.rows[i][2]) / 2, r[0] - w.rows[i][0]]));
    }
    // Every floor of a building lies level, so they are counted up from the ground before its main front.
    const fronts = outer.filter(w => w.side && w.side === sides[0] && !w.turned), main = fronts.length ? fronts : outer;
    const soil = (w, s) => k.ground(w.a[0] + w.e[0] * s + w.n[0] * 2, w.a[1] + w.e[1] * s + w.n[1] * 2);
    const floor = median(main.map(w => [median([0.1, 0.3, 0.5, 0.7, 0.9].map(q => [soil(w, w.L * q), 1])), w.L])) + 0.3;
    // How high it is: the level a quarter of its roof reaches, for a tall part may stand back behind a low edge.
    const roofs = mark.faces.map(f => {
      let twice = 0, z = 0;
      const n = f.length / 3;
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; twice += f[3 * i] * f[3 * j + 1] - f[3 * j] * f[3 * i + 1]; z += f[3 * i + 2] / 10 / n; }
      return [z, Math.abs(twice)];
    }).sort((p, q) => q[0] - p[0]), all = roofs.reduce((t, r) => t + r[1], 0);
    let sum = 0;
    const high = Math.max(9, (roofs.find(r => (sum += r[1]) > 0.25 * all) || roofs[0])[0] - floor, median(main.map(w => [w.top, w.L])) - floor);
    const stories = Math.max(1, mark.stories || Math.round(high / 13.5));
    const open = /shops|glass/.test((sides[0] || mark).street || mark.street || ""), ground = stories === 1 ? high : clamp((high / stories) * (open ? 1.16 : 1.02), 10.5, 18);
    const storey = stories === 1 ? high : (high - ground) / (stories - 1);

    for (const s of sides) { // how far the side runs, left to right as one faces it
      s.e = [-s.f[1], s.f[0]];
      const ends = outer.filter(w => w.side === s && !w.turned && w.L > 4).flatMap(w => [w.a, w.b]).map(p => p[0] * s.e[0] + p[1] * s.e[1]);
      [s.lo, s.hi] = ends.length ? [Math.min(...ends), Math.max(...ends)] : [0, 1];
      let from = 0;
      s.parts = (s.fronts?.length ? s.fronts : [{}]).map((f, i, all) => {
        const to = i === all.length - 1 ? 1 : f.to, part = {...mark, ...s, fronts: null, signs: null, entrance: null, ...(s.fronts?.length ? {} : {signs: s.signs, entrance: s.entrance}), ...f, from, to, spans: []};
        from = to;
        return part;
      });
    }
    const plain = {...mark, ...(mark.back ? {draw: mark.back, street: "", street_wall: "", street_color: "", awning: "", canopy: ""} : {}), ...mark.back_look, signs: null, entrance: null};
    for (const w of walls) {
      if (w.L < 0.4) continue;
      const s = w.side;
      if (!s) { span(w, 0, w.L, plain); continue; }
      if (w.turned) {
        const p = ((w.a[0] + w.b[0]) / 2) * s.e[0] + ((w.a[1] + w.b[1]) / 2) * s.e[1], u = (p - s.lo) / (s.hi - s.lo || 1);
        span(w, 0, w.L, s.parts.find(q => u <= q.to) || s.parts.at(-1));
        continue;
      }
      const p0 = w.a[0] * s.e[0] + w.a[1] * s.e[1], p1 = w.b[0] * s.e[0] + w.b[1] * s.e[1], wide = s.hi - s.lo || 1;
      const where = p => clamp(((s.lo + p * wide - p0) / (p1 - p0 || 1)) * w.L, 0, w.L);
      let from = 0;
      s.parts.forEach((part, i) => {
        const to = i === s.parts.length - 1 ? w.L : where(part.to);
        if (to - from < 2.5 && to < w.L) return; // a sliver goes with its neighbor
        if (to > from + 0.3) {
          span(w, from, to, part);
          if (w.outer || w.top - at(w.rows, w.L / 2, 1) > 9) part.spans.push([w, from, to]);
        }
        from = to;
      });
    }
    for (const s of sides) for (const part of s.parts) dress(s, part);

    /** One stretch of a wall in one look. */
    function span(w, s0, s1, look) {
      const P = s => [w.a[0] + w.e[0] * s, w.a[1] + w.e[1] * s], A = P(s0), B = P(s1), len = s1 - s0;
      const rows = [[s0, at(w.rows, s0 + 0.02, 1), at(w.rows, s0 + 0.02, 2)], ...w.rows.filter(r => r[0] > s0 + 0.03 && r[0] < s1 - 0.03), [s1, at(w.rows, s1 - 0.02, 1), at(w.rows, s1 - 0.02, 2)]]
        .map(([s, low, top]) => [s - s0, w.outer ? FOOT : low, top]);
      const [mat, tone] = skinOf(look.wall, look.color), trim = look.trim || (WALLS[look.wall] || WALLS.stucco)[2], tint = look.glass || "";
      k.upright(mat, tone, A, B, rows);
      const top = s => at(rows, s, 2), low = s => (w.outer ? soil(w, s0 + s) : at(rows, s, 1));
      // The parapet, and the coping along it. A front may stand up higher than its roof.
      if (w.outer) {
        const up = PARAPET + (look.raise || 0);
        for (let i = 0, j; i + 1 < rows.length; i = j) {
          for (j = i + 1; j + 1 < rows.length && Math.abs(rows[j + 1][2] - rows[i][2]) < 0.8; j++);
          const [p, q] = [rows[i][0], rows[j][0]], z = Math.max(rows[i][2], rows[j][2]);
          if (q - p < 0.5 || Math.abs(rows[i][2] - rows[j][2]) > 2.5) continue;
          k.along(mat, tone, A, B, p, q, -1, 0, z - 0.6, z + up);
          k.along("plain", trim, A, B, p, q, -1.1, 0.28, z + up, z + up + 0.5);
        }
      }
      if (len < (look.draw === "glass" ? 1.4 : 5)) return;
      const put = (name, s, z, width, height, color = "#ffffff", out = 0.14) => {
        const foot = Math.max(z, Math.max(low(Math.max(0.1, s - width / 2)), low(Math.min(len - 0.1, s + width / 2))) + 0.15), head = Math.min(z + height, Math.min(top(Math.max(0.1, s - width / 2)), top(Math.min(len - 0.1, s + width / 2))) - 0.5);
        if (head - foot < 0.55 * height) return false;
        k.picture(name, A, B, s, foot, width, head - foot, out, color);
        return true;
      };
      const band = (color, s, t, z0, z1, out = 0.3, m = "plain") => {
        const roof = Math.min(top(s + 0.1), top((s + t) / 2), top(t - 0.1));
        if (Math.min(z1, roof) - z0 > 0.2 && z0 > low((s + t) / 2) - 3) k.along(m, color, A, B, s, t, -0.05, out, z0, Math.min(z1, roof));
      };
      const own = look.stories && look.stories !== mark.stories ? look.stories : 0, mine = own ? (w.top - floor) / own : 0;
      const G = own ? (own === 1 ? w.top - floor : mine * 1.08) : ground, H = own ? (own === 1 ? G : (w.top - floor - G) / (own - 1)) : storey;
      const below = look.street || (look.draw === "shops" || !(stories > 1 || own > 1) ? look.draw : "");
      const one = own ? own === 1 : stories === 1;
      if (look.draw === "decks") return decks();
      // ---- the ground floor ----
      if (w.outer) {
        let out = 0;
        if (look.street_wall || look.street_color) {
          const [m2, t2] = skinOf(look.street_wall || look.wall, look.street_color);
          const h = one ? Math.min(G * 0.36, 7) : G;
          k.along(m2, t2, A, B, 0, len, -0.05, (out = 0.25), FOOT, floor + h - 0.3);
          band(trim, 0, len, floor + h - 0.3, floor + h + 0.3, 0.45);
        }
        if (below === "shops") shops(out);
        else if (below === "parking") {
          band(DARK, 1, len - 1, floor + 0.4, floor + G - 2.6, 0.12 + out);
          for (let i = 0, n = Math.max(1, Math.round(len / 26)); i <= n; i++) { const s = clamp((len * i) / n, 1, len - 1); k.along(mat, tone, A, B, s - 1, s + 1, 0, 0.9, FOOT, floor + G - 2); }
        } else if (below && !/box|blank/.test(below)) pattern(below, floor, G, true, out);
        else if (!below) pattern(look.draw, floor, G, true, out);
        else if (len > 70) for (let s = 30; s < len - 12; s += 88) put("steeldoor", s, floor, 3.4, 7.2, "#ffffff", 0.14 + out);
      }
      // ---- the floors over it ----
      if (!/box|blank/.test(look.draw)) for (let f = 0, z = floor + G; f < 12 && z + 0.66 * H < w.top + 0.5 && H > 7; f++, z += H) {
        if (one && w.outer) break;
        if (look.draw !== "shops") pattern(look.draw, z, H, false, 0);
      }
      if (look.accent && /box|blank/.test(look.draw) && w.side) band(look.accent, 0, len, w.top - 3.4, w.top - 0.6, 0.18);

      /** The windows of one floor. */
      function pattern(kind, z, h, street, o) {
        const pane = tint ? sky(tint) : GLASS, out = 0.14 + o;
        if (kind === "glass") {
          const edge = Math.min(0.4, len * 0.1), n = Math.max(1, Math.round((len - 2 * edge) / 5.1)), width = (len - 2 * edge) / n, sill = street ? 0.3 : 2;
          for (let i = 0; i < n; i++) put("pane", edge + width * (i + 0.5), z + sill, width, h - sill - (street ? 1.5 : 0.7), pane, out);
          band(street ? trim : mix(pane, "#14181b", 0.42), edge / 2, len - edge / 2, z + h - (street ? 1.2 : 0.7), z + h + (street ? 0 : 2), out + 0.03);
          if (!street && z < floor + G + 1) band(mix(pane, "#14181b", 0.42), edge / 2, len - edge / 2, z - 0.2, z + 2, out + 0.03);
        } else if (kind === "ribbon" || kind === "curtain") {
          const n = Math.max(1, Math.round((len - 2.4) / 4.6)), width = (len - 2.4) / n, sill = kind === "ribbon" ? 3.2 : 2.9, tall = h * (kind === "ribbon" ? 0.48 : 0.6);
          let any = 0;
          for (let i = 0; i < n; i++) any += put(tint ? "pane" : "strip", 1.2 + width * (i + 0.5), z + sill, width - 0.04, tall, tint ? sky(tint) : "#ffffff", out);
          if (!any) return;
          if (kind === "ribbon") band(trim, 1, len - 1, z + sill - 0.45, z + sill, out + 0.14);
          else {
            band(look.accent || mix(pane, "#14181b", 0.35), 1.2, len - 1.2, z + Math.max(0.2, sill - 3.1), z + sill, out - 0.04);
            for (let i = 0, m = Math.max(1, Math.round(len / 23)); i <= m; i++) band(trim, clamp((len * i) / m - 0.5, 0, len - 1), clamp((len * i) / m + 0.5, 1, len), z, z + h, out + 0.12);
          }
        } else if (kind === "banks" || kind === "single") {
          const m = Math.max(1, Math.round(len / (kind === "banks" ? 22 : 11.5))), bay = len / m, q = kind === "banks" ? clamp(Math.floor((bay - 5) / 4.4), 1, 5) : 1, width = kind === "banks" ? 4.4 : Math.min(5, bay * 0.5);
          for (let i = 0; i < m; i++) {
            let any = 0;
            for (let j = 0; j < q; j++) any += put(tint ? "pane" : "strip", bay * (i + 0.5) + (j - (q - 1) / 2) * width, z + 3, width - 0.05, h * 0.54, tint ? sky(tint) : "#ffffff", out);
            if (any === q) band(trim, bay * (i + 0.5) - (q * width) / 2 - 0.35, bay * (i + 0.5) + (q * width) / 2 + 0.35, z + 2.5, z + 3, out + 0.16);
          }
        }
      }

      /** A row of shopfronts: glass between piers, a door to each, the sign band over them, and an awning where there is one. */
      function shops(o) {
        const m = Math.max(1, Math.round(len / (look.unit || 27))), bay = len / m, head = floor + Math.min(10.4, G * 0.7), sill = floor + 0.25;
        for (let i = 0; i < m; i++) {
          const inner = bay - 2.2, n = Math.max(1, Math.round(inner / 5.6)), width = inner / n, door = Math.floor(n / 2);
          for (let j = 0; j < n; j++) put(j === door ? "shopdoor" : "shopglass", bay * i + 1.1 + width * (j + 0.5), sill, width, head - sill, "#ffffff", 0.14 + o);
        }
        band(look.accent || trim, 0.4, len - 0.4, head + 0.25, Math.min(head + 3.3, floor + G - 0.9), 0.42 + o);
        if (look.awning) {
          const Q = (s, r, z) => [A[0] + w.e[0] * s + w.n[0] * r, A[1] + w.e[1] * s + w.n[1] * r, z];
          for (let i = 0; i < m; i++) {
            const s = bay * i + 1.2, t = bay * (i + 1) - 1.2;
            if (low((s + t) / 2) > floor + 2) continue;
            k.face("plain", look.awning, [Q(s, 3.4, head - 2.1), Q(t, 3.4, head - 2.1), Q(t, 0.4 + o, head + 0.3), Q(s, 0.4 + o, head + 0.3)]);
            k.face("plain", mix(look.awning, "#000000", 0.18), [Q(s, 3.4, head - 2.8), Q(t, 3.4, head - 2.8), Q(t, 3.4, head - 2.1), Q(s, 3.4, head - 2.1)]);
          }
        }
        if (look.hood && w.outer) { // a sloped false roof over the shop windows
          const Q = (s, r, z) => [A[0] + w.e[0] * s + w.n[0] * r, A[1] + w.e[1] * s + w.n[1] * r, z], z1 = Math.max(head + 2.4, Math.min(w.top + PARAPET, head + 6));
          k.face("slate", look.hood, [Q(0, 3, head + 0.3), Q(len, 3, head + 0.3), Q(len, 0.2, z1), Q(0, 0.2, z1)]);
          k.face("plain", mix(look.hood, "#000000", 0.3), [Q(0, 3, head - 0.3), Q(len, 3, head - 0.3), Q(len, 3, head + 0.3), Q(0, 3, head + 0.3)]);
          k.face("plain", trim, [Q(0, 0, head - 0.3), Q(len, 0, head - 0.3), Q(len, 3, head - 0.3), Q(0, 3, head - 0.3)]);
          for (const s of [0, len]) k.face("plain", trim, [Q(s, 0, head - 0.3), Q(s, 3, head - 0.3), Q(s, 3, head + 0.3), Q(s, 0.2, z1)]);
        }
        if (look.canopy) k.along("plain", look.canopy, A, B, 0.2, len - 0.2, 0, 7, head + 0.25, head + 1.3);
      }

      /** An open garage: a band of wall at each deck, the dark between, and piers. */
      function decks() {
        if (!w.outer) return;
        const n = Math.max(1, look.levels || Math.round((w.top - floor) / 10.6)), h = (w.top - floor) / n, m = Math.max(1, Math.round(len / 29));
        for (let f = 0; f < n; f++) {
          band("#24282b", 0.6, len - 0.6, floor + h * f + (f ? 0 : 0.4), floor + h * (f + 1) - 3.7, 0.12);
          k.along(mat, tone, A, B, 0, len, 0, 0.75, floor + h * (f + 1) - 3.7, floor + h * (f + 1));
        }
        for (let i = 0; i <= m; i++) { const s = clamp((len * i) / m, 1.2, len - 1.2); k.along(mat, tone, A, B, s - 1.2, s + 1.2, 0, 1.1, FOOT, floor + h * (n - 0.35) - 3.7); }
      }
    }

    /** The entrance of a front and the names on it, once each, on whichever of its walls stands foremost there. */
    function dress(s, part) {
      if (!part.spans.length) return;
      const wide = s.hi - s.lo, head = floor + Math.min(10.4, ground * 0.7), low = part.street === "shops" || part.draw === "shops";
      const pick = (u, tall = 0) => { // the wall at a place along the front, and the feet along it; `tall` prefers a high one
        const p = s.lo + (part.from + (part.to - part.from) * u) * wide;
        let best = null;
        for (const [w, s0, s1] of part.spans) {
          const q = (p - w.a[0] * s.e[0] - w.a[1] * s.e[1]) / (w.e[0] * s.e[0] + w.e[1] * s.e[1]), off = Math.max(0, s0 - q, q - s1), fore = w.a[0] * s.f[0] + w.a[1] * s.f[1];
          const score = -off * 4 + fore * 0.5 + Math.min(40, s1 - s0) * 0.5 + w.top * tall - (w.outer || tall ? 0 : 200);
          if (!best || score > best.score) best = {score, w, s: clamp(q, s0, s1), s0, s1};
        }
        return best;
      };
      let door = null;
      if (part.entrance) {
        const g = pick(part.entrance_at ?? 0.5), asked = part.entrance_wide || 28, room = (g.s1 - g.s0) * 0.92;
        if (asked > room && /tower|portal/.test(part.entrance) && asked < 0.5 * wide) {
          // Wider than the piece of wall it starts from: it stands before that wall and its neighbors, square to the side.
          const m = [g.w.a[0] + g.w.e[0] * g.s, g.w.a[1] + g.w.e[1] * g.s], P = q => [m[0] + s.e[0] * q, m[1] + s.e[1] * q];
          const near = part.spans.map(q => q[0]).filter(w => Math.abs(((w.a[0] + w.b[0]) / 2 - m[0]) * s.e[0] + ((w.a[1] + w.b[1]) / 2 - m[1]) * s.e[1]) < asked / 2 + w.L / 2);
          const top = Math.max(...near.map(w => w.top), g.w.top), w = {a: P(-asked / 2), b: P(asked / 2), L: asked, e: s.e, n: s.f, rows: [[0, FOOT, top], [asked, FOOT, top]], top, outer: true, side: s};
          door = {...entrance(w, asked / 2, asked, part), width: asked};
        } else if (Math.min(asked, room) > 8) {
          const width = Math.min(asked, room);
          door = {...entrance(g.w, clamp(g.s, g.s0 + width / 2, g.s1 - width / 2), width, part), width};
        }
      }
      const signs = part.signs || [], spots = signs.filter(q => q[2] !== "entrance").map(q => q[2] ?? 0.5);
      for (const [text, color, where, size, height] of signs) {
        if (where === "entrance" && door) { letters(door.w, door.s, door.z, text, color, size || clamp(door.width / (text.length * 0.66), 1.4, 3.6), door.width - 1.5, door.out); continue; }
        const g = pick(where === "entrance" ? part.entrance_at ?? 0.5 : where ?? 0.5, height === "high" ? 4 : 0);
        // A name stays clear of the next one along the front.
        const next = Math.min(1, ...spots.map(q => Math.abs(q - where)).filter(q => q > 0.02)) * (part.to - part.from) * wide, room = Math.min(g.s1 - g.s0, next) - 1, h = Math.min(size || (low ? 2 : 3), Math.max(1, room / (0.68 * text.length)));
        const z = height === "high" ? g.w.top - 1 - h * 0.6 : height === "low" ? floor + ground + 0.6 : low ? head + 1.75 : Math.max(floor + ground * 0.6, g.w.top - 2.6), long = Math.min(room, h * 0.68 * text.length + 1);
        letters(g.w, clamp(g.s, g.s0 + long / 2 + 0.4, g.s1 - long / 2 - 0.4), z, text, color, h, room, part.hood && low ? 2.9 : 0.75);
      }
    }
    function letters(w, s, z, text, color, h, room, out) {
      k.sign(w.a, w.b, s, z, Math.min(room, h * 0.9 * text.length + 2), h * 1.5, text, color || "#f2f2f2", out);
    }

    /** The roof over the pumps of a gas station: a deep edge in the company's color, on posts, and the pumps on their islands. */
    function pumps() {
      const edge = mark.runs.map(lineOf).filter(w => w.outer && w.L > 3), top = median(edge.map(w => [median(w.rows.map(r => [r[2], 1])), w.L]));
      const mid = [0, 1].map(i => edge.reduce((t, w) => t + (w.a[i] + w.b[i]) * w.L, 0) / edge.reduce((t, w) => t + 2 * w.L, 0));
      const long = edge.reduce((a, b) => (b.L > a.L ? b : a)), e = long.e, n = long.n, [near, half] = [Math.abs((long.a[0] - mid[0]) * n[0] + (long.a[1] - mid[1]) * n[1]), long.L / 2];
      for (const w of edge) {
        k.along("plain", mark.color || "#e8e8e6", w.a, w.b, 0, w.L, -0.5, 0.3, top - 2.9, top + 0.4);
        if (mark.accent) k.along("plain", mark.accent, w.a, w.b, 0, w.L, 0, 0.38, top - 2, top - 0.7);
        const name = mark.sides?.[0]?.signs?.[0];
        if (name && w.L > 20) k.sign(w.a, w.b, w.L * 0.12 + 3, top - 1.3, 8, 2.6, name[0], name[1], 0.5);
      }
      for (const ring of mark.faces) { // its ceiling
        const pts = [];
        for (let i = ring.length - 3; i >= 0; i -= 3) pts.push([ring[i] / 10, ring[i + 1] / 10, top - 2.7]);
        k.face("plain", "#eeeeea", pts);
      }
      const rows = near > 17 ? [-0.5, 0.5] : [0], many = Math.max(2, Math.round(long.L / 24));
      for (const r of rows) for (let i = 0; i < many; i++) {
        const u = ((i + 0.5) / many - 0.5) * 2 * half * 0.94, p = [mid[0] + e[0] * u + n[0] * r * near, mid[1] + e[1] * u + n[1] * r * near], z = k.ground(...p);
        const P = (a, b) => [p[0] + e[0] * a + n[0] * b, p[1] + e[1] * a + n[1] * b];
        k.along("plain", "#dedfdc", P(-0.5, 0), P(0.5, 0), 0, 1, -0.5, 0.5, z - 2, top - 2.7);
        k.along("plain", "#b9b6ac", P(-4.5, 0), P(4.5, 0), 0, 9, -1.6, 1.6, z - 2, z + 0.5);
        k.along("plain", "#f0f0ee", P(-3.9, 0), P(-1.3, 0), 0, 2.6, -0.9, 0.9, z + 0.5, z + 6.4);
        k.along("plain", mark.accent || "#3a4a86", P(-3.95, 0), P(-1.25, 0), 0, 2.7, -0.95, 0.95, z + 5.2, z + 6.45);
        k.along("plain", "#23272a", P(-3.6, 0), P(-1.6, 0), 0, 2, -0.94, 0.94, z + 3.4, z + 4.8);
      }
    }

    /** What marks the way in: a tower over the roof, a frame as high as the wall, a gable, a canopy, or only doors. */
    function entrance(w, s, width, look) {
      const {a, b} = w, top = at(w.rows, s, 2), tone = look.entrance_color || look.trim || "#d8d4ca", kind = look.entrance, pane = look.glass ? sky(look.glass) : GLASS, foot = Math.max(floor, soil(w, s)) + 0.1;
      const doors = Math.max(1, Math.round(Math.min(width * 0.6, 24) / 6)), leaf = 6, half = width / 2;
      const ways = out => { for (let i = 0; i < doors; i++) k.picture("shopdoor", a, b, s + (i - (doors - 1) / 2) * leaf, foot, leaf, Math.min(9.4, top - foot - 1), out); };
      if (kind === "canopy" || kind === "plain" || top - foot < 11) {
        ways(0.5);
        if (kind !== "plain") {
          k.along("plain", tone, a, b, s - half, s + half, 0, 8, foot + 10.2, foot + 11.5);
          for (const q of [s - half + 0.8, s + half - 0.8]) k.along("plain", tone, a, b, q - 0.35, q + 0.35, 6.8, 7.5, foot - 3, foot + 10.2);
        }
        return {w, s, z: Math.min(top - 1.6, foot + 13.2), out: 0.5};
      }
      const head = kind === "tower" ? top + clamp((top - floor) * 0.2, 5, 10) : top + (kind === "gable" ? 0.4 : PARAPET + 1.6), deep = kind === "tower" ? 2.8 : 1.7;
      const [mat, skin] = look.entrance_wall ? skinOf(look.entrance_wall, look.entrance_color) : ["panels", lift(seen(tone), 1.03)];
      k.along(mat, skin, a, b, s - half, s + half, kind === "tower" ? -Math.min(14, width * 0.5) : -1, deep, FOOT, head);
      k.along("plain", look.trim || mix(tone, "#ffffff", 0.3), a, b, s - half - 0.3, s + half + 0.3, kind === "tower" ? -Math.min(14, width * 0.5) - 0.3 : -1.2, deep + 0.35, head, head + 0.55);
      ways(deep + 0.14);
      // Glass over the doors, up to where the name is.
      const z0 = foot + 10, z1 = head - (look.signs?.some(q => q[2] === "entrance") ? 5.2 : 2), n = Math.max(1, Math.round((width * 0.68) / 5.1)), each = (width * 0.68) / n;
      if (z1 - z0 > 4) for (let f = 0, m = Math.max(1, Math.round((z1 - z0) / 11)); f < m; f++) for (let i = 0; i < n; i++)
        k.picture("pane", a, b, s + (i - (n - 1) / 2) * each, z0 + ((z1 - z0) * f) / m, each, (z1 - z0) / m - 0.3, deep + 0.14, pane);
      if (kind === "gable") k.pediment(mat, skin, look.trim || "#ece7da", ...[-half, half].map(q => [a[0] + w.e[0] * (s + q) + w.n[0] * deep, a[1] + w.e[1] * (s + q) + w.n[1] * deep]), head + 1, width * 0.2, 0.7);
      return {w, s, z: Math.max(z0 + 1.6, head - 2.9), out: deep + 0.3};
    }
  };
}

/** Take in data/newton/walk/fronts/commercial.json.gz. */
export const setCommercial = json => addMarks(json.buildings.map(m => ({...m, kind: "commercial"})), commerce);
