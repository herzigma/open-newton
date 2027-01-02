// Data loading and block streaming. Reads the walk manifest, the terrain, every OpenStreetMap, City
// and MBTA layer the manifest names, and the walk tiles; decides which 1,000 ft tiles to draw and at
// what detail. Owns no three.js object.
//
// Interface (see README.md, "Modules"):
//   createData(ctx) -> data
//   data.load()                   manifest and terrain; sets data.manifest, data.terrain, data.viewerTerrain
//   data.loadLayers(city)         every layer; sets data.layers, data.items, data.heights, data.trees,
//                                 data.stations, data.boundary, data.streets and data.nav
//   data.walkTile(key)            Promise of a walk tile {tile, b: structures, p: parcel parts}
//   data.plan(x, y, mode)         {wanted: [{i, j, key, d, level}], drop: [key]}: what to build or drop
//   data.radius(mode)             loading radius in feet
import {createNavigator} from "../../../viewer/navigation.mjs";
import {TILE_FT, bucket, gradesTable, gzJSON, heightTable, inRings, terrain, tileKey, tilesNear} from "./geo.mjs";
import {streetSection} from "./streets.mjs";

const ROOT = "../../";

async function getJSON(path) {
  const res = await fetch(ROOT + path);
  if (!res.ok) throw new Error(path + " " + res.status);
  if (!path.endsWith(".gz")) return res.json();
  return gzJSON(res);
}

/**
 * The terrain in the shape viewer/terrain.js drapes against: {enabled, data.grid.west/north,
 * elevationAt, slopeAt, normalAt}. Heights are the Newton drawn surface, so draped street pieces,
 * structures and the walker all stand on the same ground.
 */
export function viewerTerrain(t, normal, level = t.surface) {
  const e = 4;
  const slopeAt = (x, y, out = [0, 0]) => {
    out[0] = (level(x + e, y) - level(x - e, y)) / (2 * e);
    out[1] = (level(x, y + e) - level(x, y - e)) / (2 * e);
    return out;
  };
  return {
    enabled: true,
    data: {grid: {west: t.west, north: t.north}},
    elevationAt: (x, y) => level(x, y),
    // How many parts a 25 ft lattice square is cut into a side (viewer/terrain.js), so that pieces bend at the fine posts.
    parts: (i, j) => Math.max(1, Math.round(t.divisions(t.west + (i + 0.5) * 25, t.north - (j + 0.5) * 25) / 5)),
    slopeAt,
    normalAt(x, y, target) {
      const [a, b] = slopeAt(x, y);
      return (target || normal()).set(-a, 1, b).normalize();
    },
  };
}

/** Two lists of [east, north, polygons] cells as one, each cell once. */
export function joinCells(a, b) {
  const by = new Map(a.map(c => [c[0] + "," + c[1], c]));
  for (const [i, j, polys] of b) by.set(i + "," + j, [i, j, [...(by.get(i + "," + j)?.[2] || []), ...polys]]);
  return [...by.values()];
}

export function createData(ctx) {
  const data = {
    manifest: null, terrain: null, viewerTerrain: null,
    layers: {}, open: new Set() /* rows of roofs on posts, which one can walk under */, items: new Map(), heights: null, trees: [], stations: [], transit: {}, boundary: null,
    streets: null, nav: null, tiles: new Map(), newer: null,
  };
  // Buildings newer than the state's outlines, from the City's (newton_aerial/newer.py): laid over the tiles, heights and
  // fronts as they load. Without the file the Walk shows the state's alone.
  const newerReady = typeof fetch === "undefined" ? Promise.resolve(null) : getJSON("data/newton/walk/fronts/newer.json.gz")
    .then(d => (data.newer = {...d, hide: new Set(d.hide)})).catch(() => null);
  data.newerReady = newerReady;

  data.load = async () => {
    data.manifest = await getJSON("data/newton/walk/manifest.json");
    const layers = Object.fromEntries(data.manifest.layers.map(r => [r.key, r]));
    const [ground, grades] = await Promise.all([getJSON(layers.terrain.path), getJSON("data/newton/walk/ground/grades.json.gz").then(gradesTable)]);
    data.grades = grades;
    data.terrain = terrain(ground, grades);
    data.viewerTerrain = viewerTerrain(data.terrain, () => new ctx.THREE.Vector3());
    return data;
  };

  data.loadLayers = async city => {
    const m = data.manifest;
    const items = new Map(), raw = {};
    let boundary = null, stations = [], heights = null, widths = {}, centres = {}, beyond = [];
    const trees = [];   // Newton publishes no tree inventory; every tree comes from the LiDAR crowns (green.mjs)
    const tasks = m.osm.layers.map(async ref => {
      const d = await getJSON(ref.path);
      if (ref.key === "boundary") return void (boundary = d.features.flatMap(f => f.g));
      raw["osm:" + ref.key] = d.features;
      const lines = d.features.filter(f => f.kind === "line" && (ref.key === "water" || ref.key === "crossings"));
      const rest = d.features.filter(f => !lines.includes(f));
      bucket(rest, items, "osm:" + ref.key);
      bucket(lines, items, "osm:" + ref.key + "-line");
    });
    tasks.push(Promise.all([getJSON(m.heights.path), newerReady]).then(([d, newer]) => (heights = heightTable(newer ? {...d, rows: [...d.rows, ...newer.heights]} : d))));
    const layers = Object.fromEntries(m.layers.map(r => [r.key, r]));
    tasks.push(getJSON(layers["service-shapes"].path).then(d => {
      const names = new Map(d.routes.map(r => [r.id, r.name]));
      // Each line shape with the height of its track (newton_walk/grades.py), a point every 10 ft.
      bucket(data.grades.tracks.map(t => ({g: t.line, z: t.z, route: t.route, name: names.get(t.route)})), items, "mbta:rail");
      stations = d.stations;
      data.transit.rail = d;
    }));
    tasks.push(getJSON(layers["bus-routes"].path).then(d => {
      const lines = [];
      for (const r of d.routes) for (const p of r.patterns) if (p.typicality === "typical") lines.push({g: p.line.flat().map(v => Math.round(v * 10)), route: r.name, toward: p.toward});
      data.transit.bus = d;
      bucket(lines, items, "mbta:bus");
      bucket(d.stops.map(s => ({g: s.point.map(v => Math.round(v * 10)), stop: s})), items, "mbta:stops");
    }));
    if (city && m.city) {
      tasks.push(...m.city.layers.map(async ref => {
        const features = (await getJSON(ref.path)).features;
        raw["city:" + ref.key] = features;
        bucket(features, items, "city:" + ref.key);
      }));
      tasks.push(getJSON(m.city.widths.path).then(d => (widths = d.ways)));
      // Where a car may park, the City's hydrants and stop signs, and how many vehicles each street carries.
      tasks.push(getJSON("data/newton/walk/ground/curbs.json.gz").then(d => (raw.curbs = d)));
      // Courts, fields and playgrounds (newton_walk/play.py): one layer a color, for the ground seen from afar.
      tasks.push(getJSON("data/newton/walk/ground/play.json.gz").then(d => {
        raw.play = d;
        d.surfaces.forEach(([c, , ...g]) => bucket([{g, kind: "area"}], items, "play:" + c));
      }));
      // Driveways and their curb cuts, seen in the 2025 aerial photographs (newton_aerial/driveways.py).
      tasks.push(getJSON("data/newton/walk/ground/driveways.json.gz").then(d => {
        // Outlines come as steps from point to point, and cars as differences from the one before.
        const points = r => r.map((v, k) => (k > 1 ? (r[k] = r[k - 2] + v) : v));
        for (const a of d.areas) for (let k = 1; k < a.length; k++) points(a[k]);
        for (const g of d.green) g.forEach(points);
        for (let k = 1; k < d.cars.length; k++) for (let j = 0; j < 4; j++) d.cars[k][j] += d.cars[k - 1][j];
        raw.driveways = d;
        raw["city:driveways"] = d.areas.map(([k, ...g]) => ({kind: "area", p: {kind: k}, g}));
        bucket(raw["city:driveways"], items, "city:driveways");
      }));
      // Fences, storm drains, benches, lamps and the like (newton_walk/details.py).
      tasks.push(getJSON("data/newton/walk/ground/details.json.gz").then(d => (raw.details = d)));
      // Headstones, tombs and the walls of the old burying grounds (newton_aerial/graves.py).
      tasks.push(getJSON("data/newton/walk/graves.json.gz").then(d => (raw.graves = d)));
      // Where people have logged geese, turkeys and the rest (newton_walk/wildlife.py).
      tasks.push(getJSON("data/newton/walk/wildlife.json.gz").then(d => (raw.wildlife = d)));
      tasks.push(getJSON("data/newton/walk/traffic.json.gz").then(d => (raw.traffic = d)));
      tasks.push(getJSON("data/newton/walk/ground/centrelines.json.gz").then(d => (centres = d.ways)));
      tasks.push(getJSON("data/newton/walk/ground/pavement.json.gz").then(d => {
        raw["city:pavement"] = d;
        bucket(d.cells.flatMap(c => c[2]).map(g => ({g, kind: "area"})), items, "city:pavement");
      }));
      // The streets past the city line (newton_walk/beyond.py): strips in the same cells, and their middles.
      tasks.push(getJSON("data/newton/walk/ground/beyond.json.gz").then(d => {
        beyond = d.cells;
        raw["osm:beyond"] = d.lines.map(([id, tags, g]) => ({id, kind: "line", tags, g: [g]}));
        bucket(d.cells.flatMap(c => c[2]).map(g => ({g, kind: "area"})), items, "osm:beyond");
        bucket(raw["osm:beyond"], items, "osm:beyond-line");
      }));
      tasks.push(getJSON("data/newton/walk/ground/sidewalks.json.gz").then(d => {
        const areas = (rows, tags) => rows.flatMap(([id, note, polys, surface = ""]) => polys.map(g => ({id, kind: "area", tags: {surface, ...tags(note)}, g})));
        // OpenStreetMap's sidewalks, then the ones the state's road records give a width for.
        raw["osm:sidewalk-areas"] = [...areas(d.walks, surface => ({surface})), ...areas(d.state, width => ({width}))];
        raw["shop-fronts"] = d.fronts;
        raw.decks = data.grades.decks;
        bucket(raw["osm:sidewalk-areas"], items, "osm:sidewalk-areas");
      }));
    }
    await Promise.all(tasks);
    if (raw["city:pavement"]) raw["city:pavement"] = {...raw["city:pavement"], cells: joinCells(raw["city:pavement"].cells, beyond)};
    // The City's pavement edges give each street its real width and middle; the ids join the two sources here
    // only. The Geometry view keeps the OpenStreetMap lines, which were put in `items` above.
    const limits = (raw.traffic && raw.traffic.limits) || {};
    for (const f of raw["osm:streets"]) if (limits[f.id] && !f.tags.maxspeed) f.tags = {...f.tags, maxspeed: limits[f.id] + " mph"};
    for (const f of raw["osm:streets"]) if (widths[f.id]) f.tags = {...f.tags, pavement_ft: widths[f.id][0]};
    raw["osm:streets"] = raw["osm:streets"].map(f => (centres[f.id] ? {...f, g: centres[f.id]} : f));
    // A footbridge newer than the survey has no measured deck: left out, rather than laid across the water below it.
    raw["osm:paths"] = raw["osm:paths"].filter(f => f.kind !== "line" || !f.tags.bridge || f.tags.bridge === "no" || !f.g.some(l => {
      const z = k => data.terrain.surface(l[2 * k] / 10, l[2 * k + 1] / 10), n = l.length / 2, x = (l[0] + l[l.length - 2]) / 20, y = (l[1] + l[l.length - 1]) / 20;
      const wet = ["city:charles-river", "osm:water"].some(k => (raw[k] || []).some(w => w.kind !== "line" && inRings(x * 10, y * 10, w.g)));
      return !data.terrain.deckAt(x, y) && (wet || data.terrain.surface(x, y) < Math.min(z(0), z(n - 1)) - 5);
    }));
    // Crosswalks the City lists and OpenStreetMap lacks join the mapped ones.
    if (raw.details) raw["osm:crossings"] = [...raw["osm:crossings"], ...raw.details.crossings.map(([marks, ...g]) => ({id: "city", kind: "line", tags: {crossing: "marked", "crossing:markings": marks}, g: [g]}))];
    Object.assign(data, {layers: raw, items, boundary, stations, heights, trees});
    data.streets = streetSection(raw, trees);
    data.nav = data.streets.paths.length ? createNavigator(data.streets.paths) : null;
    return data;
  };

  data.walkTile = key => {
    if (data.tiles.has(key)) return data.tiles.get(key);
    const entry = data.manifest.tiles.find(t => tileKey(...t.tile) === key);
    const p = Promise.all([entry ? getJSON("data/newton/walk/" + entry.file) : {tile: key.split("_").map(Number), b: [], p: []}, newerReady]).then(([t, newer]) =>
      newer && (newer.tiles[key] || t.b.some(b => newer.hide.has(b[0]))) ? {...t, b: [...t.b.filter(b => !newer.hide.has(b[0])), ...(newer.tiles[key] || [])]} : t);
    data.tiles.set(key, p);
    return p;
  };

  data.radius = mode => (ctx.phone() ? 1400 : 2000) * (mode === "illustrated" ? 0.75 : 1);

  // Detail of a tile by its distance: 3 is vector ground (geometry mode only; illustrated mode draws a
  // street section block near the camera instead), 2 a fine raster, 1 a coarse one.
  data.level = (d, mode) => (mode === "geometry" && d <= (ctx.phone() ? 200 : 320) ? 3 : d <= 900 ? 2 : 1);

  data.plan = (x, y, mode, built) => {
    const r = data.radius(mode), b = data.terrain.bounds;
    const wanted = tilesNear(x, y, r)
      .filter(w => (w.i + 1) * TILE_FT > b.west && w.i * TILE_FT < b.east && (w.j + 1) * TILE_FT > b.south && w.j * TILE_FT < b.north)
      .map(w => ({...w, level: data.level(w.d, mode)}));
    const keys = new Set(wanted.map(w => w.key));
    const drop = [...built].filter(key => {
      const [i, j] = key.split("_").map(Number);
      return !keys.has(key) && Math.hypot((i + 0.5) * TILE_FT - x, (j + 0.5) * TILE_FT - y) > r + 900;
    });
    return {wanted, drop};
  };

  return data;
}
