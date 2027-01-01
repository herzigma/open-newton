// Search for the Newton Walk: shops, parks, courts and other places by name or kind, streets and addresses.
// Places: the walk manifest (OpenStreetMap place points). Streets: the names on the street graph
// (data.streets.paths), each found at the middle of its longest piece. Addresses: MassGIS parcel site
// addresses with their label points (data/newton/walk/feel/addresses.json.gz, built by
// newton_walk/feel.py), loaded the first time the box is used, as are the names of places
// (data/newton/walk/places.json.gz, newton_walk/places.py). Of several that match as well, the nearest comes first.
//
// Interface: createSearch(ctx) -> {find(text, limit, at: {x, y}) -> Promise<[{kind, name, x, y, loc?, spot?, far?}]>, warm(),
//   addressOf(loc) -> Promise<name or null>}
import {gzJSON} from "./geo.mjs";

const ROOT = "../../";
const ABBR = {street: "st", avenue: "av", ave: "av", road: "rd", place: "pl", court: "ct", terrace: "ter", parkway: "py",
  pkwy: "py", drive: "dr", lane: "ln", square: "sq", boulevard: "blvd", highway: "hwy", circle: "cir", north: "n", south: "s",
  east: "e", west: "w", saint: "st", mount: "mt"};
export const norm = s => String(s).toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean)
  .map(w => ABBR[w] || w).join(" ");

async function getJSON(path) {
  const res = await fetch(ROOT + path);
  if (!res.ok) throw new Error(path + " " + res.status);
  return gzJSON(res);
}

// Each street name once, at the middle vertex of its longest mapped piece.
export function streetIndex(paths) {
  const best = new Map();
  for (const p of paths) {
    const name = p[0], line = p[1];
    if (!name || !line || line.length < 4) continue;
    let len = 0;
    for (let k = 2; k < line.length; k += 2) len += Math.hypot(line[k] - line[k - 2], line[k + 1] - line[k - 1]);
    const b = best.get(name);
    if (!b || len > b.len) best.set(name, {len, line});
  }
  return [...best].map(([name, {line}]) => {
    const m = Math.floor(line.length / 4) * 2;
    return {kind: "Street", name, key: norm(name), x: line[m] / 10, y: line[m + 1] / 10};
  });
}

export function rank(items, q, limit) {
  const words = q.split(" ");
  const out = [];
  for (const it of items) {
    const k = it.key;
    let score = 0;
    if (k === q) score = 4;
    else if (k.startsWith(q)) score = 3;
    else if (words.every(w => k.split(" ").some(t => t.startsWith(w)))) score = 2;
    else if (k.includes(q)) score = 1;
    if (score) out.push([score, it]);
  }
  return out.sort((a, b) => b[0] - a[0] || a[1].name.length - b[1].name.length).slice(0, limit).map(a => a[1]);
}

// Words people use for the kinds of place the index has.
const ALSO = {food: "restaurant", eat: "restaurant", dinner: "restaurant", lunch: "restaurant", coffee: "cafe", gas: "gas station", temple: "synagogue", shul: "synagogue",
  worship: "church", haircut: "salon", barber: "salon", groceries: "supermarket", grocery: "supermarket", drugstore: "pharmacy", train: "station",
  t: "station", hoops: "basketball", ballfield: "baseball", football: "football", swings: "playground", playgrounds: "playground", bike: "bluebikes", nwh: "newton wellesley hospital"};

/** One edit apart or the same: a letter wrong, missing, extra, or two swapped. */
export function close(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0;
  while (i < a.length && a[i] === b[i]) i++;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const x = a.slice(i, a.length - j), y = b.slice(i, b.length - j);
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && y.length === 2 && x[0] === y[1] && x[1] === y[0]);
}

/** Places for a query: by name first, then by kind ("playground", "pizza"), the nearest first among equals. */
export function rankSpots(spots, q, at, limit) {
  const words = q.split(" "), other = ALSO[q] && norm(ALSO[q]), out = [];
  for (const s of spots) {
    let score = 0;
    if (s.key === q || s.key === other) score = 5;
    else if (s.key.startsWith(q + " ")) score = 4.8;
    else if (s.key.startsWith(q)) score = 4;
    else if (words.every(w => s.words.some(t => t.startsWith(w)))) score = 3;
    else if (s.sort === q || s.sort === other || (q.length > 3 && s.sort.split(" ").some(t => t.startsWith(q)))) score = 2.5;
    else if (q.length > 3 && s.key.includes(q)) score = 1;
    else if (q.length > 4 && words.every(w => s.words.some(t => t.startsWith(w) || (w.length > 3 && close(w, t))))) score = 0.5;
    if (!score) continue;
    const far = Math.hypot(s.x - at.x, s.y - at.y);
    out.push([score - s.rank * 0.05 - Math.min(1.2, far / 20000), {...s, far}]);
  }
  return out.sort((a, b) => b[0] - a[0]).slice(0, limit);
}

export function createSearch(ctx) {
  let streets = null, streetsFor = null, addresses = null, spots = null, loading = null;
  const places = () => ctx.data.manifest.places.map(p => ({kind: "Village", name: p.name, key: norm(p.name),
    x: p.point[0] / 10, y: p.point[1] / 10, place: p.key}));
  function warm() {
    if (!loading) loading = Promise.all([
      getJSON("data/newton/walk/feel/addresses.json.gz").then(d => {
        addresses = d.addresses.map(a => ({kind: "Address", name: a[0], key: norm(a[0]), x: a[1] / 10, y: a[2] / 10, loc: a[3]}));
      }).catch(err => {
        console.warn("address list unavailable", err);
        addresses = [];
      }),
      getJSON("data/newton/walk/places.json.gz").then(d => {
        spots = d.places.map(([name, kind, x, y, rank]) => {
          const key = norm(name);
          return {kind, name, key, words: key.split(" "), sort: norm(kind), x: x / 10, y: y / 10, rank, spot: true};
        });
      }).catch(err => {
        console.warn("place list unavailable", err);
        spots = [];
      })]);
    return loading;
  }
  async function find(text, limit = 9, at = {x: 0, y: 0}) {
    const q = norm(text);
    if (!q) return [];
    const paths = ctx.data.streets ? ctx.data.streets.paths : [];
    if (streetsFor !== paths) {
      streets = streetIndex(paths);
      streetsFor = paths;
    }
    const numbered = /^\d/.test(q);
    if (numbered || q.length > 1) await warm();
    if (numbered) {
      const named = rankSpots(spots || [], q, at, 2).filter(r => r[0] > 3).map(r => r[1]);
      return [...named, ...rank(addresses || [], q, limit - named.length)];
    }
    const villages = rank(places(), q, 2), roads = rank(streets, q, 4), near = rankSpots(spots || [], q, at, limit);
    // A street named in full comes before the shops called after it, and a full shop name before streets like it.
    const whole = roads.filter(r => r.key === q || r.key.startsWith(q + " "));
    const head = near.length && near[0][0] > 3.9 ? [...near.slice(0, 3).map(r => r[1]), ...whole] : [...whole, ...near.slice(0, 3).map(r => r[1])];
    const seen = new Set(), out = [];
    for (const it of [...villages, ...head, ...near.map(r => r[1]), ...roads, ...rank(addresses || [], q, 3)]) {
      const id = it.kind + "|" + it.name + "|" + Math.round(it.x / 50) + "|" + Math.round(it.y / 50);
      if (!seen.has(id) && seen.add(id)) out.push(it);
    }
    return out.slice(0, limit);
  }
  // The site address of a parcel (MassGIS LOC_ID), for the inspector's heading; null if it has none.
  let byLoc = null;
  async function addressOf(loc) {
    if (!loc) return null;
    await warm();
    if (!byLoc) {
      byLoc = new Map();
      for (const a of addresses) if (!byLoc.has(a.loc)) byLoc.set(a.loc, a.name);
    }
    return byLoc.get(loc) || null;
  }
  return {find, warm, addressOf};
}
