// Fronts: how the Walk draws a Newton structure in Illustrated mode, worked out from its records.
// Pure functions, no three.js, so Node tests can run them.
//
// Records: the MassGIS outline, the City height when one is recorded, and the assessor style, storeys,
// year and use of the structure's rank 1 parcel (data/newton/walk/fronts/, newton_walk/fronts.py).
// Everything a plan adds is illustration: the roof form, wall finish, paint, storey lines, window bays,
// the door and stoop, and a shopfront. A roof is fitted inside the recorded height, never above it.
// A structure with no recorded height is raised from its parcel's assessor storeys only when it is the
// largest structure on that parcel; the plan says so (plan.drawnFrom), and Geometry mode never asks.
//
// Units are feet on the Newton grid: x east, y north, z up (NAVD88 from the terrain).

export const STOREY_FT = 10.5;
export const BAY_FT = 8.1;

export function hash(n) {
  n = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  n ^= n >>> 13;
  n = Math.imul(n, 0xc2b2ae35);
  return (n ^ (n >>> 16)) >>> 0;
}

/** The fronts file as a lookup: get(source_row) -> assessor fields of the structure's parcel, or null. */
export function frontsTable(json) {
  const byRow = new Map();
  for (const [row, parcel, main, share, stepped] of json.structures) byRow.set(row, [parcel, main, share, stepped]);
  return {
    snapshot: json.snapshot,
    get(row) {
      const s = byRow.get(row);
      if (!s) return null;
      const [loc, use, style, stories, year, units, front, useDesc, address, floors, card] = json.parcels[s[0]];
      const [walls, roof, roofing, foundation] = (s[1] && json.cards?.[card]) || [];
      return {loc, use, address: address || "", style: json.styles[style], stories, year, units, front: json.fronts[front],
        useDesc: json.uses[useDesc], main: !!s[1], share: s[2], floors: s[3] ? 0 : floors || 0, stepped: !!s[3],
        card: walls || roof || roofing || foundation ? {walls, roof, roofing, foundation} : null};
    },
  };
}

/**
 * source_row -> {pitched, rise, tower: {x, y, w, top} or null, edge: rings in feet, material, form, osm}, from
 * roofs.json.gz (LiDAR) and walls.json.gz (OpenStreetMap). Lengths in feet; a tower's top is above the ground.
 */
export function shapeTable(roofs, walls, historic = null, colors = null) {
  const out = new Map();
  for (const [row, pitched, rise, tower, edge] of roofs.rows)
    out.set(row, {pitched: !!pitched, rise: rise / 10, tower: tower ? {x: tower[0] / 10, y: tower[1] / 10, w: tower[2] / 10, top: tower[3] / 10} : null,
      edge: edge.map(r => Array.from({length: r.length / 2}, (_, k) => [r[2 * k] / 10, r[2 * k + 1] / 10]))});
  for (const [row, material, form, osm] of walls.rows) out.set(row, {...out.get(row), material, form, osm});
  for (const [row, material, cite, cls, stories] of roofs.landmarks || []) out.set(row, {...out.get(row), material, cite, cls, stories: +stories || 0});
  // The style and date of the state's historic inventory (newton_walk/historic.py).
  for (const [row, style, year] of historic?.rows || []) out.set(row, {...out.get(row), recorded: {style: historic.styles[style], year}});
  // The color of the roof in the state's 2025 aerial photographs (newton_aerial/colors.py).
  for (const [row, ...rgb] of colors?.rows || []) out.set(row, {...out.get(row), photo: rgb});
  return out;
}

// ---------- geometry helpers ----------

/** The outer rings of a structure in feet, largest first, each counter-clockwise, with its area. */
export function outlines(b) {
  const out = [];
  for (const poly of b[5]) {
    const r = poly[0], pts = [];
    for (let k = 0; k < r.length; k += 2) pts.push([r[k] / 10, r[k + 1] / 10]);
    if (pts.length > 2 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
    let a = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    if (a < 0) pts.reverse();
    // Drop repeated and nearly collinear points so walls are whole runs.
    const clean = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[(i + pts.length - 1) % pts.length], q = pts[i], n = pts[(i + 1) % pts.length];
      const ax = q[0] - p[0], ay = q[1] - p[1], bx = n[0] - q[0], by = n[1] - q[1];
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      if (la < 0.3) continue;
      if (lb > 0.3 && Math.abs(ax * by - ay * bx) / (la * lb) < 0.035 && ax * bx + ay * by > 0) continue;
      clean.push(q);
    }
    if (clean.length >= 3) out.push({pts: clean, area: Math.abs(a) / 2, holes: poly.length - 1});
  }
  return out.sort((p, q) => q.area - p.area);
}

/** The smallest rectangle around a ring: centre, long axis (unit), half length and half width, and fill. */
export function orientedBox(pts, area) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 1e-6) continue;
    const ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, y] of pts) {
      const a = x * ux + y * uy, b = -x * uy + y * ux;
      a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
    }
    const s = (a1 - a0) * (b1 - b0);
    if (!best || s < best.s) best = {s, ux, uy, a0, a1, b0, b1};
  }
  const {ux, uy, a0, a1, b0, b1, s} = best;
  const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
  const cx = ca * ux - cb * uy, cy = ca * uy + cb * ux;
  let ax = ux, ay = uy, L = (a1 - a0) / 2, W = (b1 - b0) / 2;
  if (W > L) [ax, ay, L, W] = [-uy, ux, W, L];
  return {cx, cy, ax, ay, L, W, fill: s > 0 ? area / s : 0};
}

// ---------- the look, chosen from the assessor record (illustration) ----------

const PAINT = ["#f1eee1", "#bbcbc9", "#c4bcad", "#8d9c93", "#b5bbc1", "#d5cfb8", "#9eacb6", "#ece7d8", "#d9c6b7",
  "#a6aba3", "#d6d9d5", "#768d9c", "#f0d59f", "#637a85", "#8e9b89", "#b9b9ab", "#8094ac", "#e4dccb", "#c9cfc4",
  "#a65e4e", "#6f7f5e", "#c99a55", "#4f6577", "#8a5d6b", "#e6c879", "#5d6b58", "#b4473d", "#3f5566", "#d7b49a"];
const TRIM = ["#efe8d6", "#ede6db", "#fbf8f0", "#e7e4dc", "#f4efe2", "#2f3a33", "#e9dfc5", "#4a3f36"];
const ACCENT = ["#3f5054", "#4f5a44", "#704738", "#354b57", "#745d50", "#454744", "#7a3b32", "#2f3f4f"];
const BRICK = ["#ffffff", "#f3e6dc", "#e8ddd8", "#fbeee2"];
const FIELDSTONE = ["#b3a894", "#a6a093", "#c3bfb6", "#a6958a"];
const STUCCO = ["#d9d2c3", "#cfc6b4", "#e2ddd2", "#bdb6a8", "#c9c2b0"];
const ROOFS = [[0.58, 0.58, 0.6], [0.5, 0.47, 0.45], [0.42, 0.44, 0.48], [0.62, 0.56, 0.5], [0.36, 0.37, 0.4]];

// The City's property record cards (newton_walk/cards.py), in the finishes drawn here, and roof tints for the roofing they name.
const CARD_WALLS = [[/Brick/, "brick"], [/^Stone$/, "tan"], [/Stucco|Precast/, "stucco"], [/Shingle|Asphalt/, "shingle"], [/Cinder/, "block"], [/FRAME|Metal/, null], [/./, "boards"]];
const ROOFING = [[/Slate/, [[0.4, 0.43, 0.5], [0.36, 0.38, 0.43], [0.43, 0.41, 0.47], [0.41, 0.46, 0.46]]], [/Tile/, [[0.98, 0.52, 0.36], [0.86, 0.46, 0.33]]],
  [/Wood/, [[0.62, 0.5, 0.4], [0.55, 0.49, 0.44]]], [/Metal/, [[0.6, 0.67, 0.64], [0.48, 0.5, 0.53]]]];
// The City's shorthand, in plain words.
const CARD_WORDS = {"Asphalt Shng": "asphalt shingle", "Rolled Compos": "rolled roofing", "Metal/Tin": "metal", "Comp/Wall Brd": "composition board", "Wood on Sheath": "wood siding", "Pre Fab Wood": "prefabricated wood",
  "Brick/Masonry": "brick", "Stucco/Masonry": "stucco on masonry", "Brick/Fieldstone": "brick or fieldstone", "Concrete/Cinder": "concrete block", "WD STL FRAME": "wood or steel frame", "Steel Frm": "steel frame"};
export const cardWord = w => (w ? CARD_WORDS[w] || w.toLowerCase() : "");
const cardWalls = info => CARD_WALLS.find(([re]) => re.test(info?.card?.walls || ""))?.[1];

const lum = c => {
  const n = parseInt(c.slice(1), 16);
  return (0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;
};
/** Trim colour: mostly whites and creams; a dark trim only on a light wall, a light one on a dark wall. */
function trimFor(wall, seed) {
  const t = TRIM[seed % TRIM.length];
  return lum(t) < 0.4 && lum(wall) < 0.62 ? TRIM[(seed >>> 5) % 5] : t;
}

// Newton assessor styles in the words the shared Cambridge detail code reads (viewer/details.js period()).
const PERIOD_WORDS = [[/^Colonial|Tudor/i, "COLONIAL"], [/Cape/i, "CAPE"], [/Victorian/i, "VICTORIAN"],
  [/Three Family/i, "THREE-DECKER"], [/Two Family|Duplex/i, "TWO-FAMILY"], [/Old Style|Bungalow|Condominium/i, "CONVENTIONAL"],
  [/Modern|Contemp|Ranch|Split|Townhouse/i, "MODERN"], [/High Rise|Office/i, "CONDO-MID"], [/Apart|Dorm|Nursing/i, "APARTMENTS"]];

export function periodStyle(style) {
  for (const [re, word] of PERIOD_WORDS) if (re.test(style || "")) return word;
  return String(style || "").toUpperCase();
}

/**
 * The drawing class of a structure: the parcel's front class for its largest structure, otherwise a
 * garage or shed when small, or a house-like secondary building.
 */
export function classOf(info, area) {
  if (!info) return area < 450 ? "outbuilding" : "other";
  if (!info.main) return area < 900 ? "outbuilding" : info.front === "house" ? "house" : info.front;
  if (info.front === "house" && area < 300) return "outbuilding";
  return info.front;
}

// Of the 685 Newton houses whose walls OpenStreetMap's mappers recorded, the share in brick, stucco and stone by
// assessor style, in percent (December 2026). The rest are wood. Houses with no recorded wall are drawn to match.
// Houses in the state's historic inventory are drawn in their recorded style: the word the shared detail code knows it by,
// walls in percent [boards, shingle, brick, stucco] after the 98 listed houses whose National Register forms name them (English
// Revival after OpenStreetMap, as below), and paint from the colors photographed on the listed houses, by period.
const AGES = {
  early: ["#f1efe8", "#f1efe8", "#f3f2ec", "#ecd07e", "#edcf72", "#f0c65c", "#b9b9bc", "#c3c2b7", "#b5c0ca", "#8d4a4a", "#6f6c69", "#d7bd84", "#d8bf8b", "#a89f92", "#c8bd8c", "#e6ebf2"],
  victorian: ["#b9bcbc", "#c5b1a6", "#dcdad0", "#a9b6b6", "#c2504a", "#eee3ae", "#cfd8da", "#e7cc80", "#8fc8b6", "#dfe0d6", "#b5baab", "#cdb894", "#edcf72", "#b7a6a3", "#c8a9c4", "#8f959b", "#6f7f95",
    "#f0efe6", "#b8b0a0", "#efe6cf", "#e6d3ac", "#f1eeea"],
  revival: ["#f3f2ec", "#f1f1ee", "#f2f2ef", "#f3f0e4", "#e6e4dd", "#eab5a5", "#efd383", "#d9c0b9", "#eccb72", "#c9cfc4", "#d5cfb8", "#bbcbc9"],
  shingled: ["#9a4a42", "#b5b1a6", "#e9d9ac", "#6f7c94", "#a7a286", "#6b584a", "#a7a59c", "#7c705f", "#8c8479", "#9a958a", "#9b9a83", "#5f6b84", "#c3ab84", "#e9e6df"],
};
const PLASTER = ["#d8d2c4", "#a39584", "#e9e7e2", "#e9e2cf", "#d5d0c6", "#ebe7da", "#b7ab98", "#cfc4ad", "#d6c6ae", "#efefec"];
const RECORDED = [[/Shingle Style/, "SHINGLE", "shingled", 0, 92, 4, 4], [/Queen Anne|Victorian Eclectic/, "QUEEN ANNE", "victorian", 62, 28, 6, 4], [/Stick/, "STICK", "victorian", 94, 6, 0, 0],
  [/Second Empire/, "SECOND EMPIRE", "victorian", 82, 16, 2, 0], [/Italianate|Gothic/, "ITALIANATE", "victorian", 90, 8, 2, 0], [/Greek/, "GREEK REVIVAL", "early", 92, 3, 5, 0],
  [/Federal|Georgian|First Period|^Colonial$/, "FEDERAL", "early", 90, 5, 5, 0], [/English Revival/, "TUDOR", "shingled", 4, 4, 60, 32], [/Craftsman|Bungalow/, "CRAFTSMAN", "shingled", 6, 48, 2, 44],
  [/Spanish|French/, "COLONIAL", "revival", 0, 0, 10, 90], [/Colonial Revival|Classical|Garrison|Cape|Four-square/, "COLONIAL", "revival", 66, 13, 13, 8]];
export const recordOf = (cls, shape) => {
  const kept = (cls === "house" || cls === "threedecker") && shape?.recorded, known = kept && RECORDED.find(([re]) => re.test(kept.style));
  return kept ? {style: kept.style, year: kept.year, word: known?.[1], paint: known?.[2], walls: known?.slice(3)} : null;
};

const HOUSE_WALLS = [[/Tudor/, 87, 11, 0], [/Colonial/, 18, 5, 1], [/Cape/, 20, 2, 0], [/Ranch|Split/, 28, 5, 9], [/Modern|Contemp/, 0, 9, 0],
  [/Victorian/, 0, 2, 0], [/Old Style|Bungalow|Family|Duplex/, 6, 2, 0]];

/** A roof's tint from its color in the aerial photographs: the middling grey there is the middling grey here, and the haze is taken out. */
export function photoTint(rgb, grey = 0.52) {
  const light = (rgb[0] + rgb[1] + rgb[2]) / 3;
  return rgb.map(c => Math.max(0.16, Math.min(1.05, (grey * (light + (c - light) * 1.5)) / 112)));
}

/**
 * The look of a structure: wall finish (boards, shingle, brick, tan, stucco or block), paint, trim and
 * door colours, window shape and roof tint. All illustration; the assessor style and year only steer it.
 */
export function lookOf(row, cls, info, measured = null) {
  const seed = hash(info?.stepped ? row % STEP : row); // the levels of one building look alike
  const record = recordOf(cls, measured);
  const year = record?.year || info?.year || 0;
  const style = record?.word || periodStyle(info?.style);
  let finish;
  const r = (seed >>> 8) % 100;
  if (record?.walls) {
    const [boards, shingle, brick] = record.walls;
    finish = r < boards ? "boards" : r < boards + shingle ? "shingle" : r < boards + shingle + brick ? "brick" : "stucco";
  } else if (cls === "house") {
    const [, brick, stucco, stone] = HOUSE_WALLS.find(([re]) => re.test(info?.style || "")) || [0, 10, 5, 0];
    finish = r < brick ? "brick" : r < brick + stucco ? "stucco" : r < brick + stucco + stone ? "tan" : (seed >>> 15) % 5 ? "boards" : "shingle";
  } else if (cls === "threedecker" || cls === "outbuilding" || cls === "other")
    finish = cls === "outbuilding" ? (r < 70 ? "boards" : "stucco") :
      r < 66 ? "boards" : r < 84 ? "shingle" : year && year < 1950 && r < 93 ? "brick" : "stucco";
  // OpenStreetMap's mappers recorded brick on every Newton shop (13) and school, hall or church (8) they gave a wall,
  // on 8 of 10 apartment blocks and 3 of 4 offices (December 2026). Stone is drawn only where a source says stone.
  else if (cls === "shop" || cls === "civic") finish = "brick";
  else if (cls === "apartment") finish = r < 80 ? "brick" : "stucco";
  else if (cls === "office") finish = r < 75 || !(year >= 1950) ? "brick" : "stucco";
  else finish = r < 60 ? "block" : r < 80 ? "brick" : "stucco";
  // The City's card comes before any guess. OpenStreetMap's mappers saw the building from the street, so their brick front
  // on a wood house stays; their plain "wood" gives way to the card, which says which kind.
  const card = cls !== "outbuilding" && cardWalls(info), timber = f => f === "boards" || f === "shingle";
  if (card) finish = card;
  const known = {wood: (record?.walls ? finish === "shingle" || record.walls[1] > 80 : r >= 80) ? "shingle" : "boards", brick: "brick", stone: "tan", plaster: "stucco", stucco: "stucco", concrete: "stucco",
    cement_block: "block", "tan brick": "block", "composition stone": "stucco", "metal panels": "stucco"}[measured?.material];
  if (known && cls !== "outbuilding" && !(card && timber(card) && timber(known))) finish = known;
  const masonry = finish === "brick" || finish === "tan";
  const wall = measured?.tone && !masonry ? measured.tone : finish === "tan" ? FIELDSTONE[(seed >>> 4) % FIELDSTONE.length] : masonry ? BRICK[(seed >>> 4) % BRICK.length] :
    finish === "stucco" || finish === "block" ? (record?.paint ? PLASTER[(seed >>> 4) % PLASTER.length] : STUCCO[(seed >>> 4) % STUCCO.length]) :
    record?.paint ? AGES[record.paint][(seed >>> 10) % AGES[record.paint].length] : PAINT[(seed >>> 10) % PAINT.length];
  // An older masonry block (before 1950, or of no recorded year) keeps punched windows with stone sills
  // and lintels even where its assessor style reads as an office: the detail bays take an apartment
  // style word for it (bayStyle) and its far walls the single-window mask.
  const oldMasonry = masonry && cls !== "industrial" && (!year || year < 1950);
  const shape = cls === "industrial" || (cls === "office" && !oldMasonry) || style === "MODERN" || style === "CONDO-MID" ||
    (year >= 1960 && cls !== "house") ? "modern" :
    cls === "threedecker" || cls === "apartment" || cls === "shop" || /COLONIAL/.test(style) ? "paired" : "single";
  const bayStyle = oldMasonry && /MODERN|CONTEMP|CONDO-?MID|OFFICE|LAB/.test(style) ? "APARTMENT" : style;
  return {
    seed, finish, wall, shape, year, style, bayStyle, record,
    kind: finish === "boards" || finish === "shingle" ? "wood" : masonry ? "brick" : "stucco",
    trim: trimFor(wall, seed),
    accent: ACCENT[(seed >>> 3) % ACCENT.length],
    roofTint: measured?.photo ? photoTint(measured.photo) : pick(ROOFING.find(([re]) => re.test(info?.card?.roofing || ""))?.[1] || ROOFS, seed >>> 6),
    flatTint: measured?.photo ? photoTint(measured.photo, 0.6) : [0, 0, 0].fill(0.62 + ((seed >>> 20) % 10) * 0.025),
  };
}

const pick = (list, n) => list[n % list.length];
/** Where a gambrel's steep lower slope ends: the share of the half span still to go to the ridge, and of the rise climbed by then. */
export const GAMBREL = [0.7, 0.62];
/** Height of a gambrel roof over its eave, as a share of its rise, `r` of the half span out from the ridge. */
export const gambrelAt = r => (r >= GAMBREL[0] ? (GAMBREL[1] * (1 - r)) / (1 - GAMBREL[0]) : 1 - ((1 - GAMBREL[1]) * r) / GAMBREL[0]);

/** Roof form and pitch (rise over half span): measured, with the form the City's card or OpenStreetMap names, else from the class and style. */
export function roofOf(cls, info, box, seed, shape = null) {
  if (shape && shape.pitched !== undefined) {
    // Measured: flat or pitched, and how far it rises. OpenStreetMap or the style says gable or hip.
    if (!shape.pitched) return {form: "flat"};
    if (shape.edge.length) return {form: "inset", pitch: Math.max(0.2, shape.rise / box.W), edge: shape.edge};
    const card = info?.card?.roof, gambrel = box.fill > 0.86 && (shape.form ? shape.form === "gambrel" : card === "Gambrel");
    if (gambrel) return {form: "gable", gambrel: true, pitch: Math.max(0.2, shape.rise / box.W)};
    const hip = box.fill > 0.86 && (shape.form ? /hip|pyramid/.test(shape.form) : card ? card === "Hip" : cls === "house" && /Colonial|Family|Bungalow|Ranch/.test(info?.style || "") && seed % 4 === 0);
    return {form: hip ? "hip" : "gable", pitch: Math.max(0.2, shape.rise / box.W)};
  }
  const style = info?.style || "";
  const rect = box.fill > 0.86;
  if (cls === "threedecker" || cls === "apartment" || cls === "shop" || cls === "office" || cls === "industrial")
    return {form: "flat"};
  if (cls === "civic") return /Church/i.test(style) && box.W < 40 ? {form: "gable", pitch: 1.0} : {form: "flat"};
  if (box.W > 24 || box.fill < 0.6) return {form: "flat"};
  if (cls === "outbuilding") return rect && box.W < 14 ? {form: "gable", pitch: 0.45} : {form: "flat"};
  if (/Modern|Contemp/i.test(style)) return {form: "flat"};
  let pitch = 0.72;
  if (/Cape/i.test(style)) pitch = 0.92;
  else if (/Ranch|Split/i.test(style)) pitch = 0.42;
  else if (/Bungalow/i.test(style)) pitch = 0.62;
  // An irregular outline under one ridge would make a steep tower of a roof: keep it low.
  if (!rect) pitch *= 0.6;
  const hip = rect && ((/Ranch|Bungalow/i.test(style) && seed % 3 === 0) || (/Col|Convent|Family/i.test(style) && seed % 7 === 0));
  return {form: hip ? "hip" : "gable", pitch};
}

/** An outline pulled in by d ft on every side, or null when it is too narrow or too jagged for that. */
export function pulledIn(pts, d) {
  const n = pts.length, area = q => q.reduce((a, [x, y], i) => a + (q[(i + n - 1) % n][0] * y - x * q[(i + n - 1) % n][1]) / 2, 0), out = [];
  for (let i = 0; i < n; i++) {
    const p = pts[(i + n - 1) % n], q = pts[i], r = pts[(i + 1) % n], a = Math.hypot(q[0] - p[0], q[1] - p[1]), b = Math.hypot(r[0] - q[0], r[1] - q[1]);
    const u = [(q[0] - p[0]) / a, (q[1] - p[1]) / a], v = [(r[0] - q[0]) / b, (r[1] - q[1]) / b], turn = u[0] * v[1] - u[1] * v[0], dot = u[0] * v[0] + u[1] * v[1];
    if (a < 2 * d || b < 2 * d || dot < -0.6) return null;
    const k = Math.abs(turn) < 0.05 ? 0 : (1 - dot) / turn;
    out.push([q[0] - u[1] * d - u[0] * d * k, q[1] + u[0] * d - u[1] * d * k]);
  }
  const was = area(pts), now = area(out);
  return now > 0.45 * was && now < was ? out : null;
}

// ---------- the plan ----------

/**
 * A structure's drawing plan, or null when it is drawn as a plain marker.
 *   b      walk tile structure [row, struct, imageryDate, imagery, type, rings]
 *   box    {base, top, height} from meshes.boxOf (height null when none is recorded)
 *   info   fronts table entry or null
 *   ground (x, y) -> z
 *   index  the street index (streetIndex), when known: a masonry block's ground storey is set to the
 *          street it fronts
 *   joined (x, y) -> true inside the building next door under the same MassGIS outline (joinedTo): a wall on it
 *          is a party wall, with no shopfront or door, and windows only over that building's roof (joined.top)
 * Returns {row, cls, look, roof, base, floor, eave, top, levels, storey, rings, walls, drawnFrom, ...}.
 * walls: [{x0, y0, x1, y1, len, nx, ny, z0, z1, body}] where z0/z1 are the tops at each end (a gable end
 * rises to its peak), and body is true for a wall that carries storeys of windows.
 */
export function plan(b, box, info, ground, index = null, shape = null, joined = null) {
  const shapes = outlines(b);
  if (!shapes.length) return null;
  const main = shapes[0];
  const area = shapes.reduce((a, s) => a + s.area, 0);
  const cls = shape?.cls || classOf(info, area);
  let top = box.top, drawnFrom = 0, shed = false;
  if (box.height === null) {
    // Height not recorded: only the largest structure on its parcel, with assessor storeys, is raised.
    const st = info && info.main && info.stories > 0 && area >= 250 ? info.stories : 0;
    // A small outbuilding with neither (a garage or shed) is drawn as one low storey under a roof, as
    // labelled illustration, rather than as a pale sheet on the lawn.
    if (!st && cls === "outbuilding" && area >= 60 && area <= 900) shed = true;
    else if (!st) return null;
    else drawnFrom = st;
  }
  const obb = orientedBox(main.pts, main.area);
  let hiGround = -Infinity, loGround = Infinity;
  for (const s of shapes)
    for (const [x, y] of s.pts) {
      const g = ground(x, y);
      hiGround = Math.max(hiGround, g);
      loGround = Math.min(loGround, g);
    }
  const look = lookOf(b[0], cls, info, shape);
  const low = shed || cls === "outbuilding" ? 0.35 : look.kind === "wood" ? (info?.card?.foundation === "Slab" ? 0.6 : 1.75) : COMMERCIAL.has(cls) || cls === "industrial" ? 0.35 : 0.9;
  // A wood house sits on a foundation above its highest ground; a masonry or commercial block steps
  // down to its street, so its ground storey starts near the low side (the uphill side is set into the
  // slope). Where a wall still stands well above its ground, shell.mjs draws a lower storey of windows.
  // Where the street index is known, "its street" is the street its front wall faces: on a lot that falls
  // away behind the street a floor set from the
  // lowest corner buried the shop doors and display windows under the sidewalk.
  const street = look.kind === "wood" ? null : frontGround(main.pts, index, ground, Math.min, joined);
  const sill = look.kind === "wood" ? hiGround
    : street !== null ? Math.min(hiGround, Math.max(loGround, street)) : Math.min(hiGround, loGround + 2.5);
  let floor = Math.max(box.base + 0.3, sill + low);
  // Shopfronts stand on their own stretch of sidewalk (frontSegments), so the storeys over a shop row start
  // from the high end of its street wall, leaving the shop there a full ground storey.
  if (COMMERCIAL.has(cls) && street !== null) {
    const high = frontGround(main.pts, index, ground, Math.max, joined);
    floor = Math.max(floor, Math.min(high, hiGround) + low - 2);
  }
  let roof = roofOf(cls, info, obb, look.seed, shape);
  // A house recorded as Second Empire, or with a mansard on its card, has its top floor in one: steep slate up to a level
  // deck, with dormers.
  const deck = (look.record?.word === "SECOND EMPIRE" || info?.card?.roof === "Mansard") && !shed && shapes.length === 1 && !main.holes && top - floor > 21 ? pulledIn(main.pts, 2.4) || pulledIn(main.pts, 1.6) || pulledIn(main.pts, 1) : null;
  if (deck) roof = {form: "inset", edge: [deck], pitch: 1, mansard: true};
  if (shed) {
    const eave = floor + 8.5;
    top = roof.form !== "flat" ? eave + Math.min(obb.W * roof.pitch, 5) : eave + 1;
  } else if (drawnFrom) {
    const levels = Math.max(1, Math.floor(drawnFrom + 0.01));
    const attic = drawnFrom - levels > 0.2;
    const eave = floor + levels * (cls === "shop" || cls === "industrial" ? 12 : 10);
    if (roof.form !== "flat") top = eave + Math.min(obb.W * roof.pitch, attic ? 12 : 9);
    else top = eave + 2;
  }
  if (top - floor < 6) return null;
  // Fit the roof inside the height: the eave keeps at least one 7.5 ft storey under it.
  let rise = 0;
  if (roof.form === "inset" || (roof.form !== "flat" && shapes.length === 1 && !main.holes)) {
    // The assessor's full storeys stand below the eaves, at 8 ft each or more.
    // The top one of a gambrel's stands in its roof.
    const full = Math.max(1, (info && info.main && info.stories >= 1 ? Math.floor(info.stories + 0.01) : 1) - (roof.gambrel ? 1 : 0));
    rise = Math.min(obb.W * roof.pitch, 0.6 * (top - floor), top - floor - Math.max(7.5, 8 * Math.min(full, Math.floor((top - floor - 3) / 8))));
    if (roof.mansard) rise = 9;
    // The survey sees little of a gambrel's steep lower slope, so its eave is set by the storeys: all but the top one, at
    // 9.5 ft each, stand below it.
    if (roof.gambrel && info?.stories >= 1) rise = Math.max(rise, Math.min(0.62 * (top - floor), obb.W * 1.25, top - floor - 9.5 * Math.max(1, Math.ceil(info.stories) - 1)));
    if (rise < 2.5) roof = {form: "flat"};
  } else roof = {form: "flat"};
  const eave = roof.form === "flat" ? top : top - rise;
  // Storeys: the assessor count when it fits the wall, else the height over 10.5 ft.
  const wallH = eave - floor - (roof.form === "flat" ? 1.6 : 0.4);
  let levels = info && info.main && info.stories >= 1 ? Math.floor(info.stories + 0.01) : 0;
  if (levels >= 3 && roof.mansard) levels--; // the assessor counts the one in the mansard
  // A shop's or office's storeys field is often a bare 1. Its floor area says how many floors there really are, as
  // far as the wall has room for them; with no such help a wall over 21 ft is two storeys, or more. Under a roof
  // that rises 9 ft or more, the top floor of three is in the roof, behind dormers.
  const space = COMMERCIAL.has(cls) && info?.main ? info.floors : 0, attic = !!roof.mansard || (rise >= 9 && space >= 2.5);
  if (COMMERCIAL.has(cls) && levels <= 1) {
    const room = Math.max(1, Math.floor((wallH - 11) / 9) + 1), area1 = attic ? space - 0.8 : space;
    levels = area1 > 0 && area1 < 1.35 && wallH < 34 ? 1 : area1 >= 1.35 && wallH > 19 ? Math.min(room, Math.max(2, Math.round(area1)))
      : wallH > 21 ? Math.min(room, Math.round((wallH - 14) / 12) + 1) : 1;
  }
  // Recorded as two storeys or more, but with one storey's floor area in a low wall: one tall shop storey.
  if (COMMERCIAL.has(cls) && levels > 1 && space > 0 && space < 1.35 && wallH < 19) levels = 1;
  // A published count of storeys, for the part of the building tall enough to hold them.
  if (shape?.stories && wallH / shape.stories >= 8) levels = shape.stories;
  // A hall or school recorded with storeys of 22 ft or more has more of them than the record says (not a church).
  if (cls === "civic" && levels > 1 && wallH / levels > 22 && !/Religious/.test(info?.style || "")) levels = Math.round(wallH / 15);
  // A bank, church, school or shop can have one very tall storey, so the count is doubted there only past 34 ft.
  const tallest = cls === "house" || cls === "threedecker" || cls === "outbuilding" ? 14.5 : 34;
  if (!levels || wallH / levels < 7.6 || wallH / levels > tallest) {
    levels = Math.max(1, Math.round(wallH / (cls === "industrial" ? 14 : STOREY_FT)));
    if (wallH / levels > 14.5) levels = Math.ceil(wallH / 13);
  }
  let storey = wallH / levels, groundH = storey;
  if (COMMERCIAL.has(cls)) {
    // A shop or office block: a tall ground storey for the shopfronts, the upper storeys share the rest.
    // Above a single shop storey the rest of the wall is a plain parapet.
    if (levels === 1) groundH = Math.min(wallH, 15.5);
    else {
      groundH = Math.min(15, Math.max(13.5, storey));
      if ((wallH - groundH) / (levels - 1) < 8.5) groundH = Math.max(storey, wallH - (levels - 1) * 8.5);
      storey = (wallH - groundH) / (levels - 1);
    }
  }
  const walls = [];
  const rings = [];
  for (const s of shapes) {
    let pts = s.pts;
    const tops = [];
    if (roof.form === "gable" && s === main) {
      // Insert the points where the outline crosses the ridge line, so each wall is planar.
      const side = ([x, y]) => -(x - obb.cx) * obb.ay + (y - obb.cy) * obb.ax;
      const out = [];
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length], sp = side(p), sq = side(q);
        out.push(p);
        if ((sp > 0.05 && sq < -0.05) || (sp < -0.05 && sq > 0.05)) {
          const t = sp / (sp - sq);
          out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
        }
      }
      pts = out;
      for (const p of pts) tops.push(eave + rise * Math.max(0, 1 - Math.abs(side(p)) / obb.W));
    } else for (let i = 0; i < pts.length; i++) tops.push(eave);
    rings.push({pts, tops, main: s === main});
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      const [x0, y0] = pts[i], [x1, y1] = pts[j];
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 0.05) continue;
      // Counter-clockwise ring: the outward normal is to the right of the direction of travel.
      walls.push({x0, y0, x1, y1, len, nx: (y1 - y0) / len, ny: -(x1 - x0) / len, z0: tops[i], z1: tops[j],
        body: !shed && len >= 5.5 && wallH >= 6.5, g: Math.min(ground(x0, y0), ground(x1, y1)), ring: rings.length - 1});
    }
    if (joined) for (const w of walls) if (w.ring === rings.length - 1 && onParty(w, joined)) {
      // A wall on the building next door is blank up to that building's roof. Whole storeys above it have windows.
      const p0 = {ground: groundH, storey}, over = joined.top ? joined.top(w) : Infinity;
      let from = 1;
      while (from < levels && floor + levelZ(p0, from) < over - 1) from++;
      w.party = true;
      w.body = w.body && from < levels;
      w.from = from;
    }
    if (!shed) facets(walls.filter(w => w.ring === rings.length - 1), wallH);
  }
  return {row: b[0], cls, look, at: ground, roof: {...roof, rise, box: obb}, base: box.base, floor, eave, top, levels, storey,
    ground: groundH, wallH, attic, rings, walls, drawnFrom, shed, area, info, shape,
    tower: shape?.tower && box.height !== null ? {...shape.tower, z: box.base + shape.tower.top, spire: /Religious/.test(info?.style || "")} : null,
    trade: COMMERCIAL.has(cls) || cls === "industrial" ? tradeOf(info?.style) : null};
}

/** The parts of one MassGIS outline (attached buildings, or the levels of one building) are numbered source_row + STEP, + 2 STEP (newton_walk/attached.py). */
export const STEP = 100000;

/**
 * For a part of an outline: (x, y) -> true inside one of its other parts. Null for a whole outline. With `topOf`
 * (b -> the elevation of its roof), joined.top(wall) is the highest roof that stands against that wall.
 */
export function joinedTo(b, all, topOf = null) {
  if (b[0] < STEP) return null;
  const rings = all.filter(o => o !== b && o[0] > STEP && o[0] % STEP === b[0] % STEP)
    .flatMap(o => outlines(o).map(s => ({pts: s.pts, top: topOf ? topOf(o) : 0})));
  const inside = ({pts: r}, x, y) => {
    let odd = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++)
      if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) odd = !odd;
    return odd;
  };
  const joined = (x, y) => rings.some(r => inside(r, x, y));
  if (topOf) joined.top = w => {
    let top = -Infinity;
    for (const t of [0.1, 0.3, 0.5, 0.7, 0.9])
      for (const r of rings) if (r.top > top && inside(r, w.x0 + (w.x1 - w.x0) * t + w.nx * 2, w.y0 + (w.y1 - w.y0) * t + w.ny * 2)) top = r.top;
    return top;
  };
  return joined;
}
const onParty = (w, joined) => joined((w.x0 + w.x1) / 2 + w.nx * 2, (w.y0 + w.y1) / 2 + w.ny * 2);

/** Classes whose street walls carry shopfronts on a tall ground storey. */
export const COMMERCIAL = new Set(["shop", "office"]);

/** Height above the floor of storey `level`, and that storey's height. */
export function levelZ(p, level) {
  return level <= 0 ? 0 : p.ground + (level - 1) * p.storey;
}
export function storeyH(p, level) {
  return level <= 0 ? p.ground : p.storey;
}

/**
 * Curved and many-sided runs: consecutive short walls (under 9 ft) that turn less than 45 degrees
 * between them. Each wall in a run of at least 10 ft is a facet: it carries the run's window rhythm
 * (w.run = [offset along the run, run length]) in the painted far walls, so a rounded corner keeps
 * its windows and storey lines instead of going blank.
 */
function facets(ring, wallH) {
  const n = ring.length;
  if (n < 3 || wallH < 6.5) return;
  const short = w => w.len < 9;
  const turn = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.nx * b.nx + a.ny * b.ny)));
  const joined = i => short(ring[i]) && short(ring[(i + 1) % n]) && turn(ring[i], ring[(i + 1) % n]) < Math.PI / 4;
  // Start at a wall that does not continue the previous one.
  let start = -1;
  for (let i = 0; i < n; i++) if (!joined((i + n - 1) % n)) { start = i; break; }
  if (start < 0) start = 0; // a fully round ring: one run all the way round
  for (let k = 0; k < n;) {
    const run = [ring[(start + k) % n]];
    while (k + run.length < n && joined((start + k + run.length - 1) % n)) run.push(ring[(start + k + run.length) % n]);
    k += run.length;
    const total = run.reduce((a, w) => a + w.len, 0);
    if (run.length < 2 || total < 10) continue;
    let u = 0;
    for (const w of run) {
      w.run = [u, total];
      w.facet = true;
      w.body = true;
      u += w.len;
    }
  }
}

/** Every body wall that faces a street within 60 ft of its centreline: shopfront walls on a corner block. */
export function streetWalls(p, index) {
  if (!index) return [];
  const out = [];
  p.walls.forEach((w, k) => {
    if (!w.body || w.party || w.facet || w.len < 9) return;
    if (k === p.front) return void out.push(k);
    const f = facing(index, w);
    if (f && f.d < 60) {
      w.street = true;
      w.streetD ??= f.d;
      out.push(k);
    }
  });
  return out;
}

// ---------- streets: which wall faces one ----------

/** A grid of street centreline segments (feet) from data.streets.paths (tenths). */
export function streetIndex(paths, cell = 120) {
  const grid = new Map();
  for (const [name, line, major] of paths || []) {
    for (let k = 0; k + 3 < line.length; k += 2) {
      const s = {x0: line[k] / 10, y0: line[k + 1] / 10, x1: line[k + 2] / 10, y1: line[k + 3] / 10, name, major};
      const i0 = Math.floor(Math.min(s.x0, s.x1) / cell), i1 = Math.floor(Math.max(s.x0, s.x1) / cell);
      const j0 = Math.floor(Math.min(s.y0, s.y1) / cell), j1 = Math.floor(Math.max(s.y0, s.y1) / cell);
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const key = i + "," + j;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(s);
        }
    }
  }
  return {
    near(x, y, r) {
      const out = new Set();
      for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++)
        for (let j = Math.floor((y - r) / cell); j <= Math.floor((y + r) / cell); j++)
          for (const s of grid.get(i + "," + j) || []) out.add(s);
      return out;
    },
  };
}

/** Distance from a wall's midpoint, straight out along its normal, to the first street centreline. */
export function facing(index, w, max = 75) {
  const mx = (w.x0 + w.x1) / 2, my = (w.y0 + w.y1) / 2;
  let best = null;
  for (const s of index.near(mx + w.nx * max / 2, my + w.ny * max / 2, max / 2 + 10)) {
    const ex = s.x1 - s.x0, ey = s.y1 - s.y0;
    const den = w.nx * ey - w.ny * ex;
    if (Math.abs(den) < 1e-6) continue;
    const t = ((s.x0 - mx) * ey - (s.y0 - my) * ex) / den;
    const u = ((s.x0 - mx) * w.ny - (s.y0 - my) * w.nx) / den;
    if (t <= 0 || t > max || u < -0.02 || u > 1.02) continue;
    const el = Math.hypot(ex, ey);
    const along = Math.abs(w.nx * ex + w.ny * ey) / el; // 0 when the street runs along the wall
    if (along > 0.55) continue;
    if (!best || t < best.d) best = {d: t, name: s.name, major: s.major, square: 1 - along};
  }
  return best;
}

/**
 * The ground at the foot of the wall of an outline `pts` that a front door would go on (frontWall's
 * choice, made on the bare outline before a plan exists): the lower of its two ends, or the higher with
 * `pick` Math.max. Null when no wall looks at a street within 70 ft, or without a street index.
 */
export function frontGround(pts, index, ground, pick = Math.min, joined = null) {
  if (!index || !pts || pts.length < 3) return null;
  let best = null, score = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 7.5) continue;
    const w = {x0, y0, x1, y1, len, nx: (y1 - y0) / len, ny: -(x1 - x0) / len};
    if (joined && onParty(w, joined)) continue;
    const f = facing(index, w);
    if (!f || f.d > 70) continue;
    const sc = Math.min(len, 40) * 0.6 - f.d * 0.5 + (f.name ? 6 : 0) + f.major * 4 + f.square * 8;
    if (sc > score) [score, best] = [sc, pick(ground(x0, y0), ground(x1, y1))];
  }
  return best;
}

/** The wall a front door or shopfront goes on: the longest-facing, nearest wall that looks at a street. */
export function frontWall(p, index) {
  if (!index) return -1;
  let best = -1, score = -Infinity;
  p.walls.forEach((w, k) => {
    if (!w.body || w.party || w.len < 7.5) return;
    const f = facing(index, w);
    if (!f || f.d > 70) return;
    const s = Math.min(w.len, 40) * 0.6 - f.d * 0.5 + (f.name ? 6 : 0) + f.major * 4 + f.square * 8;
    if (s > score) [score, best, w.streetD] = [s, k, f.d];
  });
  if (best >= 0) p.walls[best].street = true;
  return best;
}

/**
 * The window bays of a body wall: n bays of equal width, centred in the run. Shared by the painted far
 * walls and the near relief, so a window sits in the same place in both.
 */
export function bays(w) {
  if (w.run) {
    const n = Math.max(1, Math.round(w.run[1] / BAY_FT));
    return {n, slot: w.run[1] / n, inset: 0};
  }
  // Keep windows clear of the corners: a margin at each end, and no window at all on a wall too short
  // to hold a whole one (no slivers against a corner board or a step in the outline).
  const inset = w.len >= 12 ? 0.9 : 0.55, usable = w.len - 2 * inset;
  if (usable < 4.4) return {n: 0, slot: w.len, inset: 0};
  const n = Math.max(1, Math.round(usable / BAY_FT));
  return {n, slot: usable / n, inset};
}

// ---------- commercial frontage: a row of storefront buildings (illustration) ----------

const SEG_ACCENT = ["#23392f", "#5b1f22", "#1f2f45", "#2c2b29", "#4a3a26", "#33473d", "#6b4a1f", "#3b2a3a", "#1d4746"];
const SEG_TRIM = ["#e9e1cf", "#d8cfbf", "#c9c0b0", "#efe9dc"];
export const DOOR_BAY = 4.8, WALK_FT = 0.4; // ft: an entry bay's width; the drawn sidewalk above the ground

/**
 * A long street wall of a shop or office record drawn as a row of storefronts, 25 to 40 ft each: its own
 * shop colour, trim, cornice profile and parapet step, with a pier between. Newton's outlines are one
 * building each, so the wall itself keeps one finish and colour from end to end. Returns
 * [{u0, u1, finish, wall, accent, trim, cornice, parapet, awning, seed, base, entry, left}]; illustration
 * throughout. `base` is the level the shop stands on: the sidewalk at its door. The door is in an entry bay
 * (`entry`) at the `left` or right end where there is room, on a slope at the uphill end, so that the door
 * meets the sidewalk and the stone under the windows takes up the fall.
 */
export function frontSegments(p, w, wi) {
  const L = p.look;
  const seed0 = hash(p.row * 131 + wi * 7 + 3);
  const target = 25 + (seed0 % 16);
  const m = w.len < 34 ? 1 : Math.max(1, Math.round(w.len / target));
  // Uneven widths: each cut moves up to a fifth of a segment.
  const cuts = [0];
  for (let i = 1; i < m; i++) cuts.push((i + (((hash(seed0 + i) % 1000) / 1000) - 0.5) * 0.4) * w.len / m);
  cuts.push(w.len);
  const out = [];
  for (let i = 0; i < m; i++) {
    const h = hash(seed0 * 17 + i * 101);
    const finish = L.finish, flat = p.roof.form === "flat";
    const walk = u => p.at(w.x0 + (w.x1 - w.x0) * u / w.len + w.nx * 3, w.y0 + (w.y1 - w.y0) * u / w.len + w.ny * 3) + WALK_FT;
    const entry = cuts[i + 1] - cuts[i] - 1.4 - DOOR_BAY >= 7.4, in0 = 0.7 + DOOR_BAY / 2;
    const z0 = walk(cuts[i] + in0), z1 = walk(cuts[i + 1] - in0);
    const left = Math.abs(z0 - z1) > 0.3 ? z0 > z1 : (h >>> 13) % 2 === 0;
    const door = entry ? (left ? z0 : z1) : walk((cuts[i] + cuts[i + 1]) / 2);
    out.push({
      u0: cuts[i], u1: cuts[i + 1], finish, seed: h,
      wall: L.wall,
      accent: SEG_ACCENT[(h >>> 9) % SEG_ACCENT.length],
      trim: SEG_TRIM[(h >>> 13) % SEG_TRIM.length],
      cornice: flat ? (h >>> 17) % 3 : 1,
      parapet: !flat ? 0 : m > 1 ? [0, 1, 2, 0, 1.5][(h >>> 19) % 5] : [0, 0, 1.5, 1][(h >>> 19) % 4],
      // A crown over the cornice: 0 none, 1 a raised centre panel with its own cap, 2 corner blocks.
      crown: flat && cuts[i + 1] - cuts[i] >= 18 ? [0, 1, 2, 0, 1][(h >>> 26) % 5] : 0,
      awning: (h >>> 21) % 5 < 2,
      shape: L.shape,
      entry, left, base: Math.max(p.base, Math.min(door, p.floor + p.ground - 8)),
    });
  }
  return out;
}

/** Upper-storey window bays inside one shop-row segment (fronts.mjs frontSegments): shared by the
 * painted mask in the shell and the relief windows so the two line up. */
export const SEG_INSET = 0.9;
export function segBays(sg) {
  const usable = sg.u1 - sg.u0 - 2 * SEG_INSET;
  const n = Math.max(1, Math.round(usable / BAY_FT));
  return {n, slot: usable / n};
}

/**
 * Storeys of front porch on the front wall of a wood house or three-decker, or 0. Newton's two-families
 * and three-deckers often carry stacked porches; this is illustration, and only drawn with room to the
 * street (the wall is at least 30 ft from the centreline).
 */
export function porchLevels(p) {
  if (p.front < 0 || p.look.kind !== "wood" || (p.cls !== "house" && p.cls !== "threedecker")) return 0;
  const w = p.walls[p.front];
  if (!w || w.len < 15 || !(w.streetD >= 25) || bays(w).n < 2) return 0;
  if (p.cls === "threedecker") return Math.min(3, p.levels);
  if (/TWO-FAMILY|CONVENTIONAL/.test(p.look.style) && p.levels >= 2) return p.look.seed % 3 ? 2 : 1;
  return p.look.seed % 4 === 0 ? 0 : 1;
}

/** Porch depth: up to 6.5 ft, less where the house stands close to its street. */
export function porchDepth(p) {
  const w = p.walls[p.front];
  return Math.max(4.5, Math.min(6.5, (w.streetD || 30) - 19));
}

/** The bay that holds the front door on a front wall (index), chosen so it repeats. */
export function doorBay(p, w) {
  const {n} = bays(w);
  if (n <= 1) return 0;
  if (n === 3 && /COLONIAL|CAPE/.test(p.look.style)) return 1;
  return p.look.seed % 2 ? 0 : n - 1;
}

/** Interior kind of a shopfront from the OpenStreetMap tag of its sign: 0 home-like (a cafe or
 * restaurant), 1 shop, 2 office. Illustration steered by a record. */
export function signRoom(tag) {
  if (/^amenity=(restaurant|cafe|fast_food|bar|pub|ice_cream)/.test(tag)) return 0;
  if (/^(office=|amenity=(bank|dentist|clinic|doctors|post_office|library))/.test(tag)) return 2;
  return 1;
}

/**
 * Assessor Style values that name a trade or building type, and the storefront each steers (illustration).
 * show: the window display (relief.mjs shopDisplay, walls.mjs NEWTON_GLASS): 0 shelves, 1 flowers or
 * produce, 2 a clothes rail, 3 a cafe curtain, 4 blinds, 5 posters, 6 bread shelves over a pastry case;
 * -1 an office room. word: the trade as the record writes it (only the abbreviations in ABBREV spelled
 * out), lettered on a board only where OpenStreetMap records no business name; "" leaves the board plain.
 * front: also give a storefront to an industrial record (a service station office, a car wash).
 * awning: "warm" always hangs a warm awning. Styles not listed here keep the seeded fronts.
 */
export const TRADES = {
  "Bakery": {trade: "bakery", word: "Bakery", show: 6, awning: "warm"},
  "Restaurant": {trade: "restaurant", word: "Restaurant", show: 3, awning: "warm"},
  "Fast Food Rest": {trade: "restaurant", word: "", show: 3},
  "Branch Bank": {trade: "bank", word: "Bank", show: 4},
  "Pharmacy": {trade: "pharmacy", word: "Pharmacy", show: 5},
  "Convenience Store": {trade: "convenience store", word: "Convenience Store", show: 1},
  "Supermarket": {trade: "supermarket", word: "Supermarket", show: 1},
  "Gas Mart": {trade: "convenience store", word: "", show: 5},
  "Dry Cln/Laundr": {trade: "dry cleaner", word: "Dry Cleaning", show: 2},
  "Dept/Disc Store": {trade: "department store", word: "", show: 2},
  "Dispensary": {trade: "dispensary", word: "Dispensary", show: 4},
  "Serv Sta 1-Bay": {trade: "service station", word: "Service Station", show: -1, front: true},
  "Serv Sta 2-bay": {trade: "service station", word: "Service Station", show: -1, front: true},
  "Serv Sta 3-Bay": {trade: "service station", word: "Service Station", show: -1, front: true},
  "Car Wash": {trade: "car wash", word: "Car Wash", show: -1, front: true},
};
/** Assessor abbreviations spelled out in a board word; the test checks every word against these. */
export const ABBREV = {"Serv Sta": "Service Station", "Dry Cln": "Dry Cleaning"};

/** The trade an assessor Style names, with the Style itself, or null. */
export function tradeOf(style) {
  const t = TRADES[style || ""];
  return t ? {...t, style} : null;
}

/**
 * The one shop-row segment of a plan that carries its trade word: the longest segment of the front wall
 * when that is a shop wall, otherwise of the longest shop wall. "wall:segment", or "" for none.
 */
export function tradeSegment(p) {
  if (!p.trade?.word || !p.shopWalls?.length) return "";
  const wi = p.shopWalls.includes(p.front) ? p.front : p.shopWalls.reduce((a, b) => (p.walls[b].len > p.walls[a].len ? b : a));
  let best = -1, bl = 0;
  frontSegments(p, p.walls[wi], wi).forEach((sg, si) => {
    if (sg.u1 - sg.u0 > bl) [best, bl] = [si, sg.u1 - sg.u0];
  });
  return best < 0 ? "" : wi + ":" + best;
}

/**
 * The lettering on a sign board, or null for a plain one: a business name recorded in OpenStreetMap
 * first; otherwise, on the plan's trade segment only, the trade word from the assessor Style. Never a
 * name made up here. Returns {text, from: "osm" | "assessor"}.
 */
export function boardText(sign, trade, isTradeSegment) {
  if (sign && sign.name) return {text: sign.name, from: "osm"};
  if (trade && trade.word && isTradeSegment) return {text: trade.word, from: "assessor"};
  return null;
}

/**
 * Business names recorded in OpenStreetMap, each on the shop-row segment nearest its point: a segment
 * of a street wall of a shop or office record within 70 ft, one name per segment (the nearest wins).
 * signs: [[x, y, name, tag, osm]] in tenths of a foot (data/newton/walk/fronts/signs.json.gz).
 * Sets p.signs, a Map from "wall:segment" to {name, tag, osm}, on each plan and returns the count.
 */
export function matchSigns(plans, signs, keep = () => true) {
  const segs = [];
  for (const p of plans) {
    p.signs = new Map();
    for (const wi of p.shopWalls || []) {
      const w = p.walls[wi], ex = (w.x1 - w.x0) / w.len, ey = (w.y1 - w.y0) / w.len;
      frontSegments(p, w, wi).forEach((sg, si) => {
        if (sg.u1 - sg.u0 < 9) return;
        segs.push({p, key: wi + ":" + si, ax: w.x0 + ex * sg.u0, ay: w.y0 + ey * sg.u0, bx: w.x0 + ex * sg.u1, by: w.y0 + ey * sg.u1});
      });
    }
  }
  const best = new Map();
  for (const s of signs) {
    const x = s[0] / 10, y = s[1] / 10;
    if (!keep(x, y)) continue;
    let pick = null, d = 70;
    for (const g of segs) {
      const dx = g.bx - g.ax, dy = g.by - g.ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((x - g.ax) * dx + (y - g.ay) * dy) / l2)) : 0;
      const e = Math.hypot(x - g.ax - dx * t, y - g.ay - dy * t);
      if (e < d) [d, pick] = [e, g];
    }
    if (pick && !(best.get(pick)?.d <= d)) best.set(pick, {d, name: s[2], tag: s[3], osm: s[4]});
  }
  for (const [g, v] of best) g.p.signs.set(g.key, {name: v.name, tag: v.tag, osm: v.osm});
  return best.size;
}
