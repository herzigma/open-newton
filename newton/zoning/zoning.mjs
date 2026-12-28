// Zoning districts and the Village Center Overlay District, from the City's own layers.
import {TOWN, base, boxOf, createMap, esc, fmt, getJSON, inside, pathOf, searchBox, villageNames} from "../home/flatmap.mjs";

// The City's names for its codes (the zoning layer's metadata and legend). The colours are ours.
const FAMILIES = [
  ["Single residence", "#f7e3a1", {SR1: "Single Residence 1", SR2: "Single Residence 2", SR3: "Single Residence 3"}],
  ["Multi-residence", "#f0ad62", {MR1: "Multi-Residence 1", MR2: "Multi-Residence 2", MR3: "Multi-Residence 3", MR4: "Multi-Residence 4"}],
  ["Business", "#dc6f63", {BU1: "Business 1", BU2: "Business 2", BU4: "Business 4", BU5: "Business 5"}],
  ["Mixed use", "#b684c4", {MU1: "Mixed Use 1", MU2: "Mixed Use 2", MU3: "Mixed Use 3", MU4: "Mixed Use 4"}],
  ["Manufacturing", "#a3a5b8", {MAN: "Manufacturing", LMD: "Limited Manufacturing"}],
  ["Public use", "#a9c8d6", {PUB: "Public Use"}],
  ["Open space", "#9fca8f", {ORD: "Open Space/Recreation"}],
];
const OVERLAY = {MRT: ["Multi-Residence Transit", "#7a3b8f"], VC2: ["Village Center 2", "#a3195b"], VC3: ["Village Center 3", "#4b0d3a"]};
const family = code => FAMILIES.find(f => f[2][code]);
const $ = id => document.getElementById(id);

const [b, zoning, overlay, manifest] = await Promise.all([base(), getJSON("data/newton/city/zoning.json.gz"),
  getJSON("data/newton/city/village-overlay.json.gz"), getJSON("data/newton/city/manifest.json")]);
const area = g => Math.abs(g.reduce((sum, r) => {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return sum + a / 200;
}, 0));

// A code such as MR1/MRT is a base district and the overlay on it. VC2, VC3 and MRT alone have no base.
const districts = zoning.features.map(f => {
  const [first] = f.p.ZONE.split("/");
  return {code: f.p.ZONE, base: OVERLAY[first] ? null : first, g: f.g, box: boxOf(f.g), lot: f.p.POLY === "FEE", sqft: area(f.g)};
});
const overlays = overlay.features.map(f => ({zone: f.p.ZONE, village: f.p.NAME, g: f.g, box: boxOf(f.g)}));
const fills = new Map(), lots = districts.filter(d => d.lot);
for (const d of districts) {
  const colour = !d.lot ? "#ffffff" : d.base ? family(d.base)[1] : "#ead6e6";
  fills.set(colour, pathOf(d.g, true, fills.get(colour)));
}
const overlayPaths = Object.entries(OVERLAY).map(([zone, [, colour]]) => [colour, pathOf(overlays.filter(o => o.zone === zone).flatMap(o => o.g))]);
let showOverlay = true, spot = null, chosen = null;

const map = createMap({
  canvas: $("map"),
  inset: () => (innerWidth > 720 ? [10, 10, 10, 380] : [30, 10, innerHeight * 0.42, 10]),
  draw(ctx, m) {
    ctx.fillStyle = "#fff";
    ctx.fill(b.town, "evenodd");
    for (const [colour, path] of fills) {
      ctx.fillStyle = colour;
      ctx.fill(path, "evenodd");
    }
    ctx.fillStyle = "#c4dcea";
    ctx.fill(b.water, "evenodd");
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = m.px(m.k > 0.05 ? 0.8 : 0.4);
    ctx.stroke(b.minor);
    if (showOverlay)
      for (const [colour, path] of overlayPaths) {
        ctx.fillStyle = colour + "40";
        ctx.fill(path, "evenodd");
        ctx.strokeStyle = colour;
        ctx.lineWidth = m.px(1.8);
        ctx.stroke(path);
      }
    if (chosen) {
      ctx.strokeStyle = "#15302a";
      ctx.lineWidth = m.px(3);
      ctx.stroke(pathOf(chosen.g));
    }
    ctx.strokeStyle = "#15302a";
    ctx.lineWidth = m.px(1.6);
    ctx.stroke(b.town);
  },
  over(ctx, m) {
    villageNames(ctx, m, b);
    if (!spot) return;
    const [x, y] = m.screen(...spot);
    ctx.fillStyle = "#15302a";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, 7);
    ctx.stroke();
    ctx.fill();
  },
  pick: (x, y) => look(x, y),
});

function look(x, y, name = "") {
  const hit = list => list.find(d => x >= d.box[0] && x <= d.box[2] && y >= d.box[1] && y <= d.box[3] && inside(x, y, d.g));
  const d = hit(districts), o = hit(overlays);
  spot = [x, y];
  chosen = d && d.lot ? d : null;
  let html = name ? `<h2>${esc(name)}</h2>` : "<h2>This spot</h2>";
  if (!d) html += "<p>No district here. It is outside Newton.</p>";
  else if (!d.lot) html += "<p>A street, rail line or water. The City’s map gives it no lot district.</p>";
  else {
    html += '<dl class="facts">';
    if (d.base) html += `<dt>District</dt><dd><b>${family(d.base)[2][d.base]}</b> (${d.base})</dd>`;
    if (o) html += `<dt>Overlay</dt><dd><b>${OVERLAY[o.zone][0]}</b> (${o.zone}), ${esc(o.village)}</dd>`;
    html += "</dl>";
    if (o) html += "<p>The City Council adopted the overlay on December 4, 2023. An owner may build under it or under the district beneath.</p>";
    html += `<a class="act" href="../walk/#to=${x.toFixed(0)},${y.toFixed(0)}">Stand here in the Walk</a>`;
  }
  $("detail").innerHTML = html;
  map.redraw();
}

searchBox({input: $("q"), list: $("found"), names: b.names, go(r) {
  if (r.box) {
    spot = chosen = null;
    $("detail").innerHTML = `<h2>${esc(r.name)}</h2><p>Click a lot along the street.</p>`;
    map.fit([r.box[0] - 200, r.box[1] - 200, r.box[2] + 200, r.box[3] + 200], 0.4);
  } else {
    look(r.x, r.y, r.name);
    map.fit([r.x - 700, r.y - 700, r.x + 700, r.y + 700]);
  }
}});
$("overlay").addEventListener("change", e => {
  showOverlay = e.target.checked;
  map.redraw();
});

const total = lots.reduce((a, d) => a + d.sqft, 0);
$("key").innerHTML = FAMILIES.map(([name, colour, codes]) => {
  const share = lots.filter(d => codes[d.base]).reduce((a, d) => a + d.sqft, 0) / total;
  return `<span><i style="background:${colour}"></i>${name} ${(100 * share).toFixed(share < 0.1 ? 1 : 0)}%</span>`;
}).join("") + Object.values(OVERLAY).map(([name, colour]) => `<span><i style="background:${colour}40;box-shadow:inset 0 0 0 2px ${colour}"></i>${name}</span>`).join("");
const edition = manifest.layers.find(l => l.key === "zoning").edition;
$("edition").innerHTML = `Shares are of lot area, about ${fmt(Math.round(total / 43560))} acres, not counting streets, rail and water. Read from the City’s map server on ${edition}. ` +
  "Check the ordinance and ask the City before relying on this.";
map.fit(TOWN);
