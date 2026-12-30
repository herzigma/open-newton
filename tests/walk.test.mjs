// Node tests of the Walk's pure modules against the committed data:  node --test tests/walk.test.mjs
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {gunzipSync} from "node:zlib";
import {COMMERCIAL, frontSegments, frontsTable, frontWall, joinedTo, plan, shapeTable, streetIndex, streetWalls} from "../newton/walk/src/fronts.mjs";
import {heightTable, terrain} from "../newton/walk/src/geo.mjs";
import {settle} from "../newton/walk/src/green-plan.mjs";
import {boxOf, groundMesh} from "../newton/walk/src/meshes.mjs";
import {shellMeshes} from "../newton/walk/src/shell.mjs";
import {driveGraph, lotPlan, parkingLines, recordedPoles, stallPlan} from "../newton/walk/src/life-streets.mjs";
import {streetSection} from "../newton/walk/src/streets.mjs";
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
      if (p.cls === "house" && info?.main && info.stories >= 2 && p.top - p.floor > 24) assert.ok(p.levels >= 2, `row ${b[0]} lost a storey`);
      if (info?.address === "1000 COMMONWEALTH AVE") hall = p;
    }
  assert.ok(planned > 500, `${planned} planned`);
  assert.ok(hall && hall.levels === 2 && hall.tower && hall.look.finish === "brick", "City Hall is two storeys of brick with a cupola");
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
