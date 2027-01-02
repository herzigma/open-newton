// Node tests of the Walk's pure modules against the committed data:  node --test tests/walk.test.mjs
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {gunzipSync} from "node:zlib";
import {COMMERCIAL, frontSegments, frontsTable, frontWall, gambrelAt, joinedTo, photoTint, plan, shapeTable, streetIndex, streetWalls} from "../newton/walk/src/fronts.mjs";
import {bridgeMeshes, design, openings} from "../newton/walk/src/bridges.mjs";
import {landmarkMeshes, landmarkOf, setLandmarks} from "../newton/walk/src/landmarks.mjs";
import {setCommercial} from "../newton/walk/src/commerce.mjs";
import {joinCells} from "../newton/walk/src/data.mjs";
import {gradesTable, heightTable, inRings, terrain} from "../newton/walk/src/geo.mjs";
import {clearOf, lidarForm, polygonTest, settle} from "../newton/walk/src/green-plan.mjs";
import {boxOf, groundMesh} from "../newton/walk/src/meshes.mjs";
import {shellMeshes} from "../newton/walk/src/shell.mjs";
import {along, driveGraph, furniturePlan, levelAlong, lotPlan, measure, onRoad, parkingLines, polygonIndex, recordedPoles, signalPhase, signalPlan, stallPlan, stopPlan} from "../newton/walk/src/life-streets.mjs";
import {thingModel} from "../newton/walk/src/play.mjs";
import {bays, guardModel, thingModel as detailModel} from "../newton/walk/src/details.mjs";
import {cut, mausoleum, shaft, stoneModel} from "../newton/walk/src/graves.mjs";
import {ANIMALS, animalParts} from "../newton/walk/src/wildlife.mjs";
import {norm, rankSpots} from "../newton/walk/src/search.mjs";
import {atHour, clockAt, hourly, hourName, hourShare, overnightBan, taken} from "../newton/walk/src/traffic.mjs";
import {turkeyParts} from "../newton/walk/src/turkeys.mjs";
import {crossIndex, trafficLine, whereAt} from "../newton/walk/src/where.mjs";
import {cutLine, streetSection} from "../newton/walk/src/streets.mjs";
import {roadWidth} from "../newton/walk/src/style.mjs";
import {project, unproject} from "../newton/walk/src/vehicles.mjs";
import {VIEWS} from "../newton/walk/src/views.mjs";
import {widthClass} from "../newton/streets/model.mjs";

const load = f => {
  const raw = readFileSync(new URL("../data/newton/" + f, import.meta.url));
  return JSON.parse(f.endsWith(".gz") ? gunzipSync(raw) : raw);
};
const streets = load("osm/streets.json.gz").features, widths = load("city/road-widths.json").ways;
const ground = terrain(load("layers/terrain.json")).height;

const away = (x, y, line) => {
  let best = Infinity;
  for (let k = 0; k < line.length - 2; k += 2) {
    const [ax, ay, bx, by] = line.slice(k, k + 4).map(v => v / 10), dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y));
  }
  return best;
};

test("longitude and latitude land on the Newton grid", () => {
  const [x, y] = project(-71.208917, 42.337403); // City Hall, from pyproj
  assert.ok(Math.hypot(x + 135, y - 113) < 12, `${x}, ${y}`);
  if (unproject) {
    const [lon, lat] = unproject(x, y);
    assert.ok(Math.abs(lon + 71.208917) < 1e-6 && Math.abs(lat - 42.337403) < 1e-6);
  }
});

test("the painted ground never shows through the street laid on it", () => {
  const land = terrain(load("layers/terrain.json"));
  assert.ok([land.west, land.north].every(v => v % land.step === 0), "grid posts miss the ground tiles");
  // viewer/terrain.js lays streets on 25 ft cells, each cut from its north-west to its south-east corner.
  const street = (x, y) => {
    const L = 25, w = Math.floor(x / L) * L, n = Math.ceil(y / L) * L, s = (x - w) / L, t = (n - y) / L;
    const a = land.surface(w, n), d = land.surface(w + L, n - L);
    if (s >= t) return a + s * (land.surface(w + L, n) - a) + t * (d - land.surface(w + L, n));
    return a + t * (land.surface(w, n - L) - a) + s * (d - land.surface(w, n - L));
  };
  // Just enough of three.js for groundMesh to hand back its triangles.
  const THREE = {Float32BufferAttribute: class { constructor(a) { this.a = a; } }, MeshLambertMaterial: class {},
    BufferGeometry: class { setAttribute(k, v) { this[k] = v.a; } setIndex(i) { this.i = i; } computeVertexNormals() {} computeBoundingSphere() {} },
    Mesh: class { constructor(g) { this.geometry = g; } }};
  let worst = 0;
  for (const [i, j] of [[5, -1], [0, 0], [-7, -4], [3, 6], [11, -4], [-4, -9]]) { // hills and flat ground
    const {position: p, i: index} = groundMesh(THREE, i, j, land.surface, land.step, null, {}).geometry;
    for (let k = 0; k < index.length; k += 3)
      for (const [a, b, c] of [[1, 1, 1], [4, 1, 1], [1, 4, 1], [1, 1, 4]]) {
        const [x, z, y] = [0, 1, 2].map(m => (a * p[3 * index[k] + m] + b * p[3 * index[k + 1] + m] + c * p[3 * index[k + 2] + m]) / (a + b + c));
        worst = Math.max(worst, Math.abs(z - street(x, -y)));
      }
  }
  assert.ok(worst < 0.01, `${worst.toFixed(2)} ft apart`);
});

test("every opening view stands on the street it names", () => {
  for (const [key, v] of Object.entries(VIEWS)) {
    const d = Math.min(...streets.filter(f => f.tags.name === v.street).flatMap(f => f.g.map(l => away(v.x, v.y, l))));
    assert.ok(d < 25, `${key} is ${d.toFixed(0)} ft from ${v.street}`);
  }
});

test("a street takes its measured width before a mapped or default one", () => {
  assert.equal(roadWidth({highway: "residential", width: "10", pavement_ft: 24.9}), 24.9);
  assert.ok(roadWidth({highway: "residential", width: "10"}) > 32);
  assert.equal(widthClass([19.9, 5]), "a");
  assert.equal(widthClass([24, 5]), "c");
  assert.equal(widthClass(undefined), "none");
});

test("moved centre lines keep their junctions", () => {
  const moved = load("walk/ground/centrelines.json.gz").ways, to = new Map();
  for (const f of streets)
    for (const [i, l] of f.g.entries())
      for (let k = 0; k < l.length; k += 2) {
        const at = l[k] + "," + l[k + 1], now = moved[f.id] ? moved[f.id][i][k] + "," + moved[f.id][i][k + 1] : at;
        assert.equal(to.get(at) ?? now, now, `a junction at ${at} came apart`);
        to.set(at, now);
        const [x, y] = now.split(",").map(Number);
        assert.ok(Math.hypot(x - l[k], y - l[k + 1]) <= 152);
      }
});

test("the street section draws the City's pavement and kerbs", () => {
  const pave = load("walk/ground/pavement.json.gz"), walks = load("walk/ground/sidewalks.json.gz");
  const s = streetSection({"osm:streets": streets.map(f => ({...f, tags: {...f.tags, pavement_ft: widths[f.id]?.[0]}})), "city:pavement": pave,
    "osm:sidewalk-areas": walks.walks.flatMap(([id, surface, polys]) => polys.map(g => ({id, kind: "area", tags: {surface}, g}))),
    "city:pavement-edges": load("city/pavement-edges.json.gz").features, "osm:sidewalks": load("osm/sidewalks.json.gz").features});
  const near = s.fitRoads(3692, -2470, 300); // Centre Street in Newton Centre
  assert.ok(near.length > 0 && near.length < 400);
  assert.ok(s.curbs.length > 15000);
  assert.ok(s.walks.length > 3000);
});

test("poles carry a lamp only where the City records one", () => {
  const poles = recordedPoles({index: {near() {}}}, load("city/poles.json.gz").features).box(3000, -3200, 4400, -1800);
  assert.ok(poles.length > 40);
  assert.ok(poles.some(p => p.lit) && poles.some(p => !p.lit));
});

test("no pole, signal post, sign or hydrant stands in the road", () => {
  const areas = ["walks", "state"].flatMap(k => load("walk/ground/sidewalks.json.gz")[k]).flatMap(([id, , polys]) => polys.map(g => ({id, kind: "area", tags: {}, g})));
  const ways = streets.map(f => ({...f, tags: {...f.tags, pavement_ft: widths[f.id]?.[0]}}));
  const s = streetSection({"osm:streets": ways, "city:pavement": load("walk/ground/pavement.json.gz"), "osm:sidewalk-areas": areas});
  const road = polygonTest(s.roads), walk = polygonTest(s.walks), paved = (x, y) => road(x, y) && !walk(x, y), clear = (x, y) => clearOf([paved], x, y, 1);
  const g = driveGraph(ways), walks = polygonIndex(areas), records = load("city/poles.json.gz").features;
  const poles = recordedPoles(g, records, {paved}).box(-2e4, -2e4, 2e4, 2e4);
  assert.ok(poles.length > 0.99 * records.length, `only ${poles.length} poles are left`);
  const curbs = load("walk/ground/curbs.json.gz"), ft = v => v / 10;
  const signals = signalPlan(g, load("osm/signals.json.gz").features.filter(f => f.kind === "point").map(f => [f.g[0] / 10, f.g[1] / 10]), {clear, walks, lights: curbs.lights.map(l => l.map(ft))});
  const plan = furniturePlan(g, {signals, walks, clear, lamps: false});
  assert.ok(signals.length > 130 && plan.names.length > 1500 && plan.fittings.length > 250, `${signals.length} signals, ${plan.names.length} signs, ${plan.fittings.length} bins`);
  // The City's stop signs: nearly all have a spot behind the kerb of the street they hold.
  const stops = stopPlan(g, curbs.stops.map(([x, y, h, give]) => [x / 10, y / 10, h / 1000, give]), clear).filter(o => o.x !== null);
  assert.ok(stops.length > 0.95 * curbs.stops.length, `${stops.length} of ${curbs.stops.length} stop signs`);
  assert.ok(stops.every(o => o.back > 15 && o.back < 120));
  const posts = {poles, names: plan.names, fittings: plan.fittings, stops, signals: signals.flatMap(s => s.approaches.map(a => ({x: a.post[0], y: a.post[1]})))};
  for (const [kind, list] of Object.entries(posts)) assert.deepEqual(list.filter(o => paved(o.x, o.y)).slice(0, 3), [], `${kind} in the road`);
  // A street's planted island is a hole in its pavement: it is not the road.
  const island = polygonTest([[[0, 0, 1000, 0, 1000, 1000, 0, 1000], [400, 400, 600, 400, 600, 600, 400, 600]]]);
  assert.ok(island(10, 10) && !island(50, 50));
});

test("buildings near the village centres can all be planned, and no plan is out of scale", () => {
  const fronts = frontsTable(load("walk/fronts/fronts.json.gz")), heights = heightTable(load("walk/heights.json.gz"));
  const shapes = shapeTable(load("walk/fronts/roofs.json.gz"), load("walk/fronts/walls.json.gz"));
  let planned = 0, hall = null;
  for (const [i, j] of [[3, -3], [-5, 4], [0, 4], [0, -6], [-7, -4], [5, -1], [3, 6], [-1, 0], [0, 0]])
    for (const b of load(`walk/tiles/${i}_${j}.json.gz`).b) {
      const info = fronts.get(b[0]), p = plan(b, boxOf(b, heights, ground), info, ground, null, shapes.get(b[0]));
      if (!p) continue;
      planned++;
      assert.ok(p.eave > p.floor && p.top >= p.eave && p.levels >= 1 && p.levels < 20, `row ${b[0]}`);
      if (p.cls === "house" && info?.main && info.stories >= 2 && p.top - p.floor > 24) assert.ok(p.levels + (p.roof.gambrel ? 1 : 0) >= 2, `row ${b[0]} lost a storey`);
      if (info?.address === "1000 COMMONWEALTH AVE") hall = p;
    }
  assert.ok(planned > 500, `${planned} planned`);
  assert.ok(hall && hall.levels === 2 && hall.tower && hall.look.finish === "brick", "City Hall is two storeys of brick with a cupola");
});

test("a house is drawn in the walls and roof on its City record card", () => {
  const fronts = frontsTable(load("walk/fronts/fronts.json.gz")), heights = heightTable(load("walk/heights.json.gz"));
  const shapes = shapeTable(load("walk/fronts/roofs.json.gz"), {rows: []});
  const drawn = {Clapboard: "boards", "Vinyl Siding": "boards", "Wood Shingle": "shingle", "Brick Veneer": "brick", "Stucco on Wood": "stucco", Stone: "tan"};
  let walls = 0, gambrels = 0;
  for (const [i, j] of [[2, -9], [-3, 5], [-5, -3], [0, 4], [5, -1], [-7, -4]])
    for (const b of load(`walk/tiles/${i}_${j}.json.gz`).b) {
      const info = fronts.get(b[0]), p = plan(b, boxOf(b, heights, ground), info, ground, null, shapes.get(b[0]));
      if (!p || p.cls !== "house" || !info?.card) continue;
      if (drawn[info.card.walls]) assert.equal(p.look.finish, drawn[info.card.walls], `row ${b[0]}`), walls++;
      if (p.roof.gambrel) {
        gambrels++;
        assert.equal(info.card.roof, "Gambrel");
        // Its walls stop where a plain gable's would, and the ends are filled up to the roof (shell.mjs).
        for (const w of p.walls) for (const z of [w.z0, w.z1]) assert.ok(z <= p.eave + p.roof.rise * gambrelAt(1 - (z - p.eave) / p.roof.rise) + 0.01);
      }
    }
  assert.ok(walls > 200 && gambrels > 3, `${walls} walls, ${gambrels} gambrels`);
});

test("an old house follows the style the state recorded for it", () => {
  const fronts = frontsTable(load("walk/fronts/fronts.json.gz")), heights = heightTable(load("walk/heights.json.gz"));
  const shapes = shapeTable(load("walk/fronts/roofs.json.gz"), load("walk/fronts/walls.json.gz"), load("walk/fronts/historic.json.gz"));
  let recorded = 0, mansards = 0;
  for (const [i, j] of [[3, -3], [-5, 4], [0, 4], [0, -6], [5, 7], [1, 8], [6, 7]])
    for (const b of load(`walk/tiles/${i}_${j}.json.gz`).b) {
      const p = plan(b, boxOf(b, heights, ground), fronts.get(b[0]), ground, null, shapes.get(b[0]));
      if (!p?.look?.record?.word) continue;
      recorded++;
      assert.ok(p.eave > p.floor && p.top >= p.eave && p.levels >= 1 && p.levels < 8, `row ${b[0]}`);
      if (p.roof.mansard) {
        mansards++;
        assert.match(p.look.record.style, /Second Empire/, `row ${b[0]}`);
      }
    }
  assert.ok(recorded > 100 && mansards > 5, `${recorded} houses, ${mansards} mansards`);
});

test("every train that runs in Newton can be drawn, sign and all", async t => {
  const fleet = await import("../viewer/fleet-detail.mjs").catch(e => (e.code === "ERR_MODULE_NOT_FOUND" ? null : Promise.reject(e)));
  if (!fleet) return t.skip("three.js is not installed: npm ci --prefix viewer");
  const routes = load("layers/service-shapes.json").routes.map(r => r.id ?? r.route);
  assert.ok(routes.includes("Green-B") && routes.includes("Green-D"), routes.join());
  const tram = {cars: 2, length: 72, width: 8.7, body: "#F2F2F0", stripe: "#00843D", tall: 1.12, pantograph: true};
  const coach = {cars: 6, length: 85, width: 10, body: "#C4C8CC", stripe: "#80276C", tall: 1.33, lead: {length: 71, body: "#80276C", stripe: "#FFD100", tall: 1.36}};
  for (const route of routes)
    for (const part of route.startsWith("Green") ? ["head", "car", "tail"] : ["loco", "car"])
      assert.ok(fleet.railGeometry(route.startsWith("Green") ? tram : coach, part, route), `${route} ${part}`);
});

test("a shopfront under a pitched roof stops at the eave", async t => {
  const THREE = await import("../viewer/node_modules/three/build/three.module.js").catch(() => null);
  if (!THREE) return t.skip("three.js is not installed: npm ci --prefix viewer");
  const fronts = frontsTable(load("walk/fronts/fronts.json.gz")), heights = heightTable(load("walk/heights.json.gz"));
  const shapes = shapeTable(load("walk/fronts/roofs.json.gz"), load("walk/fronts/walls.json.gz"));
  const mats = {masked: () => null, plain: () => null};
  let seen = 0;
  for (const b of load("walk/tiles/3_-3.json.gz").b) {
    const p = plan(b, boxOf(b, heights, ground), fronts.get(b[0]), ground, null, shapes.get(b[0]));
    if (!p || !["shop", "office"].includes(p.cls) || !["inset", "hip"].includes(p.roof.form)) continue;
    seen++;
    p.shopWalls = p.walls.flatMap((w, k) => (w.body && !w.facet && w.len >= 9 ? [k] : []));
    p.front = p.shopWalls[0];
    for (const mesh of shellMeshes(THREE, [p], mats).children) {
      if (!/ (plain|mask):/.test(mesh.name)) continue;
      const at = mesh.geometry.attributes.position;
      for (let i = 0; i < at.count; i++) assert.ok(at.getY(i) < p.eave + 0.1, `row ${p.row}: ${(at.getY(i) - p.eave).toFixed(1)} ft above the eave`);
    }
  }
  assert.ok(seen > 0, "no pitched shop in the tile");
});

test("shop doors meet the sidewalk, and shops have the floors their height and floor area say", () => {
  const fronts = frontsTable(load("walk/fronts/fronts.json.gz")), heights = heightTable(load("walk/heights.json.gz"));
  const shapes = shapeTable(load("walk/fronts/roofs.json.gz"), load("walk/fronts/walls.json.gz"));
  const index = streetIndex(streets.filter(f => f.tags.highway !== "service").flatMap(f => f.g.map(l => [f.tags.name || "", l, 0])));
  const floors = {}, off = [];
  for (const [i, j] of [[3, -3], [4, -3], [-5, 4], [0, 4], [0, -6], [-7, -4], [5, 7], [1, 8], [-11, 3], [6, 7]]) {
    const all = load(`walk/tiles/${i}_${j}.json.gz`).b;
    for (const b of all) {
      const joined = joinedTo(b, all), p = plan(b, boxOf(b, heights, ground), fronts.get(b[0]), ground, index, shapes.get(b[0]), joined);
      if (!p || !COMMERCIAL.has(p.cls)) continue;
      floors[p.info?.address] = Math.max(p.levels, floors[p.info?.address] || 0);
      p.front = frontWall(p, index);
      for (const k of streetWalls(p, index)) {
        const w = p.walls[k];
        assert.ok(!joined?.((w.x0 + w.x1) / 2 + w.nx * 2, (w.y0 + w.y1) / 2 + w.ny * 2), `row ${p.row} has a shopfront on a party wall`);
        for (const s of frontSegments(p, w, k)) {
          const u = s.entry ? (s.left ? s.u0 + 3.1 : s.u1 - 3.1) : (s.u0 + s.u1) / 2, t = u / w.len;
          off.push(Math.abs(s.base - 0.4 - ground(w.x0 + (w.x1 - w.x0) * t + w.nx * 3, w.y0 + (w.y1 - w.y0) * t + w.ny * 3)));
        }
      }
    }
  }
  assert.ok(off.length > 100 && off.filter(d => d > 0.5).length < off.length * 0.03, `${off.filter(d => d > 0.5).length} of ${off.length} doors off the sidewalk`);
  assert.equal(floors["65-73 UNION ST"], 2);
  assert.equal(floors["49-63 UNION ST"], 1);
  assert.equal(floors["2-12 WINDSOR RD"], 2); // its tall chimneys once made it three
  assert.equal(floors["261-275 CENTRE ST"], 1); // recorded as two
  assert.equal(floors["978 WATERTOWN ST"], 3); // the Railroad Hotel, from its National Register form
  assert.ok(floors["93-105 UNION ST"] >= 2, `${floors["93-105 UNION ST"]} floors at 93-105 Union Street`);
});

test("streets have the sidewalks the records give them, by the curb or a strip of grass behind it", () => {
  const doc = load("walk/ground/sidewalks.json.gz");
  // Aberdeen Street, where OpenStreetMap maps none: both sides, within a few feet of the curb and never on the road.
  const sides = doc.state.filter(([id]) => id.startsWith("way/9124160:"));
  assert.deepEqual(sides.map(s => s[0]).sort(), ["way/9124160:left", "way/9124160:right"]);
  for (const [id, width, polys] of doc.state) {
    assert.ok(width >= 3 && width <= 10, `${id} is ${width} ft wide`);
    for (const p of polys) assert.equal(p.length, 1, `${id} has a hole, which would pave its whole block`);
  }
  const [line] = load("walk/ground/centrelines.json.gz").ways["way/9124160"], half = widths["way/9124160"][0] / 2;
  for (const [id, width, polys] of sides) for (const [r] of polys) for (let k = 0; k < r.length; k += 2) {
    const d = away(r[k] / 10, r[k + 1] / 10, line) - half;
    assert.ok(d > -4 && d < 3 + width + 4, `${id} lies ${d.toFixed(1)} ft from the curb`);
  }
  assert.ok(doc.fronts.length > 500, "no paving in front of the shops");
});

test("a street tree keeps clear of the road and the walk", () => {
  const walk = (x, y) => Math.abs(x) < 3, tree = {x: 1, y: 0, lidarOnly: true}, stuck = {x: 0, y: 0, lidarOnly: true}, city = {x: 1, y: 0};
  settle(tree, walk);
  assert.ok(!walk(tree.x, tree.y) && Math.hypot(tree.x - 1, tree.y) < 6 && tree.crown[0] === 1);
  settle(stuck, () => true);
  settle(city, walk);
  assert.ok(stuck.x === 0 && city.x === 1, "only a lidar crown with clear ground near it moves");
});

test("the City's painted spaces hold parked cars, on the street and in the lots", () => {
  const paint = load("city/asphalt-paint.json.gz").features, lots = load("city/parking-lots.json.gz").features;
  const {street, lot} = parkingLines(paint, lots);
  assert.ok(stallPlan(driveGraph(streets), street).length > 200);
  const cars = lotPlan(lot, {fill: 1});
  assert.ok(cars.length > 5000 && cars.length < 14000, `${cars.length} spaces`);
  // No two cars overlap: every pair in one busy lot is a car's width apart.
  const here = cars.filter(c => Math.hypot(c.x - 4050, c.y + 2310) < 300);
  assert.ok(here.length > 60, `${here.length} at Newton Centre`);
  for (const c of here) for (const o of here) if (o !== c) assert.ok(Math.hypot(o.x - c.x, o.y - c.y) >= 7);
});

test("cars park and drive by the hour and by the City's signs", () => {
  const curbs = load("walk/ground/curbs.json.gz"), full = w => curbs.spaces.filter(s => taken(s, curbs, w)).length;
  const noon = full(atHour(12)), night = full(atHour(3));
  assert.ok(noon > 2000 && noon < 3500, `${noon} cars at the curb at noon`);
  assert.ok(night < 0.8 * noon, `${night} at 3 in the morning`);
  // The winter ban of 2027: January 2 to March 15, from 2 to 6.
  const at = iso => clockAt(new Date(iso));
  assert.ok(overnightBan(at("2027-01-20T08:30:00Z")) && full(at("2027-01-20T08:30:00Z")) === 0);
  for (const iso of ["2027-01-20T12:30:00Z", "2026-12-31T08:30:00Z", "2027-03-16T08:30:00Z"]) assert.ok(!overnightBan(at(iso)), iso);
  const t = load("walk/traffic.json.gz");
  for (const k of [7, 9, 13]) assert.ok(Math.abs(Math.max(...Array.from({length: 24}, (_, h) => hourShare(t.hours, k, h + 0.5))) - k / 100) < 0.002, `K ${k}`);
  const row = [12000, 9, 60, 40, 0], sum = h => hourly(row, t, atHour(h), 1).reduce((a, b) => a + b);
  assert.ok(sum(17.5) > 1000 && sum(3.5) < 60, `${sum(17.5)} and ${sum(3.5)} an hour`);
  const [east, west] = hourly(row, t, atHour(8.5), 1);
  assert.ok(east > 1.3 * west, "toward Boston in the morning");
  assert.ok(Math.abs(hourly(row, t, atHour(8.5), 1, 1)[0] - east) < 1, "one side of a divided road has its own half");
  // Weekends and the Turnpike follow the state's counters.
  const day = (r, from) => Array.from({length: 24}, (_, h) => hourly(r, t, atHour(from + h + 0.5), 1).reduce((a, b) => a + b)).reduce((a, b) => a + b);
  assert.ok(day(row, 48) < 0.85 * day(row, 0) && day(row, 24) < day(row, 0), "a Sunday is quieter than a weekday");
  assert.ok(sum(24 + 8) < 0.6 * sum(8) && sum(24 + 12.5) > sum(12.5), "a Saturday starts late");
  const pike = Object.values(t.ways).find(r => r[5] === 1);
  assert.ok(hourly(pike, t, atHour(6), 1, 1)[0] > 1.5 * hourly(pike, t, atHour(6), -1, 1)[0], "the Turnpike runs toward Boston before seven");
  assert.equal(hourName(36), "noon on a Saturday");
  // No two groups of a signal are ever green together.
  for (const n of [2, 3]) for (let s = 0; s < 28 * n; s += 0.5) assert.ok(Array.from({length: n}, (_, g) => signalPhase(g, s, 0, n)).filter(p => p !== "red").length <= 1);
});

test("the box finds a shop by name, by kind and with a slip of the finger, and the sign says where you are", () => {
  const spots = load("walk/places.json.gz").places.map(([name, kind, x, y, rank]) => ({name, kind, key: norm(name), words: norm(name).split(" "), sort: norm(kind), x: x / 10, y: y / 10, rank}));
  const first = (q, at = {x: 4250, y: -2400}) => rankSpots(spots, norm(q), at, 5).map(r => r[1]);
  assert.equal(first("whole foods")[0].name, "Whole Foods Market");
  assert.equal(first("nwh")[0].name, "Newton-Wellesley Hospital");
  assert.match(first("jonnys luncheonette")[0].name, /Johnny.s Luncheonette/);
  const near = first("playground");
  assert.ok(near.every((s, i) => /playground/i.test(s.name) && (!i || s.far >= near[i - 1].far - 1)), "the nearest playground first");
  const paths = streetSection({"osm:streets": streets}).paths, index = crossIndex(paths);
  const line = paths.filter(p => p[0] === "Langley Road").sort((a, b) => b[1].length - a[1].length)[0][1], k = Math.floor(line.length / 4) * 2;
  const w = whereAt(index, paths, "Langley Road", line[k] / 10, line[k + 1] / 10, 0);
  assert.match(w.where, /^(between .+ and .+|at .+|near .+)$/);
  assert.match(trafficLine({aday: 13003, now: 1170, basis: 0, hour: 17.5, live: false}, () => "5:30 pm"), /13,000 vehicles a day, 1,200 an hour at 5:30 pm/);
});

test("every net, hoop and swing can be drawn, and so can a turkey", async t => {
  const THREE = await import("../viewer/node_modules/three/build/three.module.js").catch(() => null);
  if (!THREE) return t.skip("needs npm ci --prefix viewer");
  const play = load("walk/ground/play.json.gz"), kinds = new Set(play.things.map(q => q[0]));
  const sound = g => assert.ok(g.attributes.position.array.every(Number.isFinite) && g.attributes.position.count > 2);
  for (const kind of kinds) {
    const {solid, mesh} = thingModel(THREE, kind, 24, 8);
    assert.ok(solid.length, `nothing to a ${kind}`);
    [...solid, ...mesh].forEach(sound);
  }
  for (const tom of [false, true]) for (const [name, g] of Object.entries(turkeyParts(THREE, tom))) if (name !== "size") sound(g);
  assert.ok(play.things.filter(q => q[0] === "net").length > 110 && play.things.filter(q => q[0] === "hoop").length > 50);
});

test("fences, benches and animals can be drawn, and a curb stops at a driveway", async t => {
  // cuts: pairs of distances along the line, in tenths.
  const line = [0, 0, 1000, 0, 1000, 1000];
  assert.deepEqual(cutLine(line, undefined), [line]);
  assert.deepEqual(cutLine(line, [200, 300]), [[0, 0, 200, 0], [300, 0, 1000, 0, 1000, 1000]]);
  assert.deepEqual(cutLine(line, [0, 100, 900, 1100]), [[100, 0, 900, 0], [1000, 100, 1000, 1000]]);
  assert.deepEqual(cutLine(line, [1500, 2000]), [[0, 0, 1000, 0, 1000, 500]]);
  // A roof keeps its hue, and the middling grey of the photographs is the middling grey drawn.
  const [r, g, b] = photoTint([150, 90, 70]);
  assert.ok(r > g && g > b && Math.abs(photoTint([112, 112, 112])[1] - 0.52) < 1e-9);
  assert.equal(lidarForm({x: 0, y: 0, h: 60, w: 40, evergreen: true}), "cone");
  const d = load("walk/ground/details.json.gz"), list = bays(d.fences.reduce((a, f) => (f.length > a.length ? f : a)).slice(2));
  assert.ok(list.every((q, i) => Math.hypot(q[2] - q[0], q[3] - q[1]) < 16 && (!i || Math.hypot(q[0] - list[i - 1][2], q[1] - list[i - 1][3]) < 0.01)));
  const THREE = await import("../viewer/node_modules/three/build/three.module.js").catch(() => null);
  if (!THREE) return t.skip("needs npm ci --prefix viewer");
  const sound = g => assert.ok(g.attributes.position.array.every(Number.isFinite) && g.attributes.position.count > 2);
  for (const kind of d.thing_kinds) if (kind !== "mural") {
    const parts = detailModel(THREE, kind, 5, "15 Somewhere");
    assert.ok(parts.length, `nothing to a ${kind}`);
    parts.forEach(sound);
  }
  guardModel(THREE).forEach(sound);
  for (const kind of Object.keys(ANIMALS)) {
    const {body, head} = animalParts(THREE, kind);
    sound(body), sound(head);
  }
  assert.deepEqual(Object.keys(load("walk/wildlife.json.gz").cells).filter(k => k !== "turkey").sort(), Object.keys(ANIMALS).sort());
});

test("headstones stand on the grass of their cemeteries, as many in the old grounds as are on record", async t => {
  const d = load("walk/graves.json.gz"), record = JSON.parse(readFileSync(new URL("../data/newton/burying-grounds.json", import.meta.url))).grounds, kinds = new Set(), roads = load("walk/ground/pavement.json.gz").cells.flatMap(c => c[2]).map(g => g[0]);
  for (const [name, g] of Object.entries(record)) assert.equal(d.stones[name], g.stones + g.obelisks.length, name);
  const boxes = roads.map(r => [Math.min(...r.filter((_, i) => i % 2 === 0)), Math.max(...r.filter((_, i) => i % 2 === 0)), Math.min(...r.filter((_, i) => i % 2)), Math.max(...r.filter((_, i) => i % 2)), r]);
  let n = 0, onRoad = 0;
  for (const [i, j, ...v] of d.cells) {
    const near = boxes.filter(b => b[0] < (i + 1) * 2500 && b[1] > i * 2500 && b[2] < (j + 1) * 2500 && b[3] > j * 2500);
    for (let k = 0; k < v.length; k += 7, n++) {
      const x = i * 2500 + v[k], y = j * 2500 + v[k + 1];
      kinds.add(cut(v[k + 2] / 10, v[k + 5] / 10, v[k + 6], (n % 10) / 10));
      if (near.some(b => inRings(x, y, [b[4]]))) onRoad++;
    }
  }
  assert.ok(n > 20000 && onRoad === 0, `${onRoad} of ${n} stones stand in a road`);
  const THREE = await import("../viewer/node_modules/three/build/three.module.js").catch(() => null);
  if (!THREE) return t.skip("needs npm ci --prefix viewer");
  for (const kind of kinds) {
    const g = stoneModel(THREE, kind);
    g.computeBoundingBox();
    const {min, max} = g.boundingBox;
    assert.ok(g.attributes.position.array.every(Number.isFinite) && min.y < 0 && Math.abs(max.y - 1) < 0.02 && max.x - min.x < 1.001, `a ${kind} is one foot high and wide`);
  }
  for (const parts of [mausoleum(THREE, 14, 19, 13), shaft(THREE, 7.5, 28)]) for (const g of parts) assert.ok(g.attributes.position.array.every(Number.isFinite));
});

// ---- roads, tracks and bridges at their own heights ----
const grades = gradesTable(load("walk/ground/grades.json.gz")), land = terrain(load("layers/terrain.json"), grades);
const graph = () => {
  const moved = load("walk/ground/centrelines.json.gz").ways;
  return driveGraph(streets.map(f => (moved[f.id] ? {...f, g: moved[f.id]} : f)));
};

test("the Pike and the tracks run below the streets that cross them", () => {
  // Place, a point on the bridge, and the least clearance: 14 ft is about the lowest that trucks and trains can use.
  for (const [name, x, y] of [["Harvard Street over the Pike", 1700, 5543], ["Centre Street over the Pike", 3108, 6131], ["Centre Street over the D Line", 2973, -3694], ["Walnut Street over the D Line", 627, -5624]]) {
    const deck = land.deckAt(x, y);
    assert.ok(deck, `no deck at ${name}`);
    const clear = deck.z - land.surface(x, y);
    assert.ok(clear > 13 && clear < 32, `${name}: ${clear.toFixed(1)} ft from road to road`);
  }
  for (const [k, d] of land.decks.entries()) {
    if (d.kind === "path") continue; // a footbridge may start in the side of a bank
    let over = 0;
    for (let i = 0; i < d.ring.length; i += 2) over = Math.max(over, land.surface(d.ring[i] / 10, d.ring[i + 1] / 10) - d.height(d.ring[i] / 10, d.ring[i + 1] / 10));
    assert.ok(over < 1.5, `ground stands ${over.toFixed(1)} ft above deck ${k} (${d.kind}) at ${d.box.slice(0, 2).map(Math.round)}`);
  }
});

test("the fine ground meets the coarse ground at its rim", () => {
  const coarse = terrain(load("layers/terrain.json")), L = land.step;
  let worst = 0, rims = 0;
  const fine = new Set(load("walk/ground/grades.json.gz").cells.map(([i, j]) => i + "_" + j));
  for (const key of fine) {
    const [i, j] = key.split("_").map(Number);
    for (const [a, b, dx, dy] of [[i - 1, j, 0, 1], [i, j - 1, 1, 0]]) {
      if (fine.has(a + "_" + b)) continue;
      rims++;
      for (let t = 0; t <= 1; t += 0.1) worst = Math.max(worst, Math.abs(land.surface(i * L + dx * t * L, j * L + dy * t * L) - coarse.surface(i * L + dx * t * L, j * L + dy * t * L)));
    }
  }
  assert.ok(rims > 500 && worst < 0.2, `${worst.toFixed(2)} ft at the rim`);
});

test("trains climb no steeper than trains can, and their beds are clear", () => {
  const at = {};
  for (const k of grades.tracks) {
    const m = measure(Float64Array.from(k.line, v => v / 10));
    m.z = k.z.map(v => v / 10);
    let steepest = 0, buried = 0, n = 0;
    for (let s = 100; s < m.len; s += 20) {
      along(m, s, at);
      if (k.route === "Green-B" || at.x < -13500 || at.x > 13800) continue; // the B Line runs in the street
      steepest = Math.max(steepest, Math.abs(levelAlong(m, s) - levelAlong(m, s - 100)) / 100);
      n++;
      if (!land.deckAt(at.x, at.y) && land.surface(at.x, at.y) - levelAlong(m, s) > 1) buried++;
    }
    assert.ok(steepest < 0.04, `${k.route} climbs ${(100 * steepest).toFixed(1)}%`);
    assert.ok(buried <= n * 0.01, `${k.route}: ${buried} of ${n} points under the ground`);
  }
});

test("a car drives onto a bridge and under it without a jump", () => {
  const g = graph(), q = {};
  let bridges = 0, jumps = [], lifted = [], below = 0;
  for (const e of g.edges.filter(e => e.deck)) {
    along(e, e.len / 2, q);
    if (!land.deckAt(q.x, q.y) || q.x < -12000) continue; // past the city line the survey stops short of the ramps
    for (const n of [e.a, e.b])
      for (const id of g.nodes[n].edges) {
        const o = g.edges[id];
        if (o === e || o.deck) continue;
        bridges++;
        let was = -Infinity, worst = 0;
        const go = (edge, s) => {
          along(edge, s, q);
          const z = was > -1e9 ? land.follow(q.x, q.y, was) : land.enter(edge.pts, q.x, q.y, false); // as life.mjs starts one
          if (was > -1e9) worst = Math.max(worst, Math.abs(z - was));
          was = z;
        };
        for (let s = Math.min(150, o.len); s >= 0; s -= 2) go(o, o.a === n ? s : o.len - s);
        for (let s = 0; s <= e.len; s += 2) go(e, e.a === n ? s : e.len - s);
        if (worst > 1.6) jumps.push(`${worst.toFixed(1)} ft on ${o.name || o.cls} at ${Math.round(q.x)},${Math.round(q.y)}`);
      }
  }
  for (const e of g.edges.filter(e => !e.deck && e.rank >= 1)) {
    let was;
    for (let s = 0; s <= e.len; s += 4) {
      along(e, s, q);
      const z = was === undefined ? land.enter(e.pts, q.x, q.y, false) : land.follow(q.x, q.y, was);
      if (land.deckAt(q.x, q.y)) below++;
      if (Math.abs(z - was) > 4 && Math.abs(q.x) < 12000) lifted.push(`${e.name || e.cls} at ${Math.round(q.x)},${Math.round(q.y)}`);
      was = z;
    }
  }
  assert.ok(bridges > 80, `${bridges} ways onto bridges`);
  assert.ok(jumps.length <= 2, jumps.join("; "));
  assert.ok(below > 500, `${below} points at bridges`);
  assert.deepEqual(lifted, [], "roads that jump between the two levels of a bridge");
});

test("every bridge can be drawn", async t => {
  const THREE = await import("../viewer/node_modules/three/build/three.module.js").catch(() => null);
  if (!THREE) return t.skip("needs npm ci --prefix viewer");
  const group = bridgeMeshes(THREE, land);
  let triangles = 0;
  group.traverse(m => {
    if (!m.geometry) return;
    const p = m.geometry.attributes.position.array;
    assert.ok(p.every(Number.isFinite), "a bridge mesh has a corner without a place");
    triangles += p.length / 9;
  });
  assert.ok(triangles > 10000, `${triangles} triangles`);
});

test("a bridge is drawn as the inventories say it is built", () => {
  const decks = land.decks, of = id => decks.find(d => d.record?.id === id);
  const known = decks.filter(d => d.record);
  assert.ok(known.length > 60, `${known.length} of ${decks.length} decks have a record`);
  assert.equal(new Set(known.map(d => d.record.id)).size, known.length, "one record on two decks");
  assert.equal(design(of("4R6")).form, "beams");        // Centre Street over the Pike: steel beams
  assert.equal(design(of("4U2")).form, "box");          // Walnut Street over the D Line: concrete boxes
  assert.equal(design(of("2CP")).form, "arch");         // Wales Street over the Charles
  assert.equal(design(of("2ED")).form, "frame");        // Route 9 over Centre Street
  assert.equal(design(of("4TU")).over, "truss");        // Hammond Street over the D Line
  assert.equal(design({kind: "road"}).form, "beams");
  for (const d of known) assert.ok(d.record.depth === undefined || (d.record.depth >= 1.5 && d.record.depth <= 9), `${d.record.id} is ${d.record.depth} ft deep`);
  const three = openings(-90, 90, t => (Math.abs(t) < 80 ? 20 : 0), 3, 46);
  assert.deepEqual(three.map(([a, b]) => Math.round(b - a)), [46, 46, 46]);
  assert.ok(Math.abs(three[0][0] + three[2][1]) < 2, "the arches stand off the middle");
  assert.deepEqual(openings(-20, 20, () => 1), []);
});

test("streets go on past the city line, and a highway's curb keeps to its level by a bridge", () => {
  const past = load("walk/ground/beyond.json.gz"), all = joinCells(load("walk/ground/pavement.json.gz").cells, past.cells);
  assert.equal(new Set(all.map(c => c[0] + "," + c[1])).size, all.length, "a cell is there twice");
  const at = new Map(all.map(([i, j, polys]) => [i + "," + j, polys]));
  const paved = (x, y) => (at.get(Math.floor(x / 500) + "," + Math.floor(y / 500)) || []).some(p => inRings(x * 10, y * 10, p));
  // A few feet past each end of a street or highway bridge there is street, or another deck.
  let ends = 0, bare = [];
  for (const d of land.decks) {
    if ((d.kind !== "road" && d.kind !== "fast") || d.hidden) continue;
    const [ux, uy] = d.along, c = [(d.box[0] + d.box[2]) / 2, (d.box[1] + d.box[3]) / 2], r = Math.hypot(d.box[2] - d.box[0], d.box[3] - d.box[1]) / 2;
    for (const side of [1, -1]) {
      let t = r + 10;
      while (t > 0 && !inRings((c[0] + ux * side * t) * 10, (c[1] + uy * side * t) * 10, [d.ring])) t -= 2;
      ends++;
      const near = [-16, -8, 0, 8, 16].some(o => {
        const x = c[0] + ux * side * (t + 14) - uy * o, y = c[1] + uy * side * (t + 14) + ux * o;
        return paved(x, y) || land.deckAt(x, y);
      });
      if (!near) bare.push(`${c.map(Math.round)}`);
    }
  }
  assert.ok(ends > 100 && bare.length < 0.06 * ends, `${bare.length} of ${ends} bridge ends stop in grass: ${bare.join(" ")}`);
  // The south curb of the Pike either side of the Centre Street bridge.
  for (const [x, y] of [[5400, 6802], [5440, 6812], [5468, 6818], [5540, 6836], [5570, 6844], [5600, 6851]])
    assert.ok(land.surface(x, y) < 36, `the Pike's curb stands at ${land.surface(x, y).toFixed(1)} ft at ${x}, ${y}`);
});

test("a landmark stands on its own outline, at its measured height", async t => {
  const THREE = await import("../viewer/node_modules/three/build/three.module.js").catch(() => null);
  if (!THREE) return t.skip("needs npm ci --prefix viewer");
  const mark = landmarkOf(0, "F_735080_2948099"), group = landmarkMeshes(THREE, mark, {}, {}), box = new THREE.Box3(); // City Hall
  let triangles = 0;
  group.traverse(m => {
    if (!m.geometry) return;
    const p = m.geometry.attributes.position.array;
    assert.ok(p.every(Number.isFinite), `${m.name} has a corner without a place`);
    triangles += p.length / 9;
    box.union(new THREE.Box3().setFromBufferAttribute(m.geometry.attributes.position));
  });
  assert.ok(triangles > 5000 && triangles < 60000, `${triangles} triangles`);
  // The outline runs from 248 ft west to 22 ft east and from 16 ft south to 225 ft north; the front steps reach 21 ft further.
  assert.ok(box.min.x > -275 && box.max.x < 26 && -box.max.z > -20 && -box.min.z < 228, `it runs past its lot: ${box.min.toArray()} ${box.max.toArray()}`);
  assert.ok(box.max.y > 235 && box.max.y < 252, `its finial is at ${box.max.y} ft`); // the highest return is 241 ft
});

test("every measured landmark can be drawn inside its own outline", async t => {
  const THREE = await import("../viewer/node_modules/three/build/three.module.js").catch(() => null);
  if (!THREE) return t.skip("needs npm ci --prefix viewer");
  const marks = [...setLandmarks(load("walk/fronts/landmarks.json.gz")).values()];
  assert.ok(marks.length > 60, `${marks.length} landmarks`);
  for (const m of marks) {
    const box = new THREE.Box3();
    let triangles = 0;
    landmarkMeshes(THREE, m, {}, {}).traverse(q => {
      if (!q.geometry) return;
      const p = q.geometry.attributes.position.array;
      assert.ok(p.every(Number.isFinite), `${m.name}: a corner without a place`);
      triangles += p.length / 9;
      box.union(new THREE.Box3().setFromBufferAttribute(q.geometry.attributes.position));
    });
    assert.ok(triangles > 40 && triangles < 40000, `${m.name}: ${triangles} triangles`);
    const high = Math.max(...m.faces.flatMap(f => f.filter((_, i) => i % 3 === 2)), ...m.towers.map(w => w[4])) / 10;
    assert.ok(high < 215 && box.max.y - m.level < high + 16, `${m.name} is ${high} ft high and drawn ${(box.max.y - m.level).toFixed(0)}`);
    assert.ok(m.front !== null, `${m.name} has no front`);
  }
});

test("malls, plazas and offices are drawn inside their outlines, with windows where their photographs show them", async t => {
  const THREE = await import("../viewer/node_modules/three/build/three.module.js").catch(() => null);
  if (!THREE) return t.skip("needs npm ci --prefix viewer");
  const doc = load("walk/fronts/commercial.json.gz"), table = setCommercial(doc);
  assert.ok(doc.buildings.length > 90, `${doc.buildings.length} buildings`);
  for (const b of doc.buildings) {
    const m = table.get((b.rows || [b.row])[0]), box = new THREE.Box3();
    let triangles = 0, windows = 0;
    landmarkMeshes(THREE, m, {}, {}, land.surface).traverse(q => {
      if (!q.geometry) return;
      const p = q.geometry.attributes.position.array;
      assert.ok(p.every(Number.isFinite), `${b.name}: a corner without a place`);
      triangles += p.length / 9;
      if (/picture/.test(q.name)) windows += p.length / 18;
      box.union(new THREE.Box3().setFromBufferAttribute(q.geometry.attributes.position));
    });
    assert.equal(m.kind, "commercial", b.name);
    assert.ok(triangles > 20 && triangles < 40000, `${b.name}: ${triangles} triangles`);
    const looks = [b, ...(b.sides || []).flatMap(s => [s, ...(s.fronts || [])])];
    if (!looks.every(l => /blank|decks|box|pumps/.test(l.draw || b.draw))) assert.ok(windows > 2, `${b.name} has no windows`);
    const high = Math.max(...b.faces.flatMap(f => f.filter((_, i) => i % 3 === 2))) / 10;
    assert.ok(box.max.y - m.level < high + 16, `${b.name} is ${high} ft high and drawn ${(box.max.y - m.level).toFixed(0)}`);
    const wide = Math.max(...b.runs.flatMap(r => [Math.hypot(r[0], r[1]), Math.hypot(r[2], r[3])])) / 10 + 14;
    for (const x of [box.min.x, box.max.x]) assert.ok(Math.abs(x - m.origin[0]) < wide, `${b.name} runs past its outline`);
  }
});
