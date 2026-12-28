// The City's scanned maps and aerial photographs under today's streets. Each view asks the City's map
// server for one picture of what is on screen; nothing else leaves the page.
import {TOWN, base, createMap, getJSON, pathOf, searchBox, villageNames} from "../home/flatmap.mjs";

const SERVER = "https://gisweb.newtonma.gov/server/rest/services/";
const ORIGIN = [735000, 2948000];
const MAPS = [
  ["1831", "1831_Town_Map", "Town map of 1831, before the railroad reached Newton."],
  ["1848", "1848_Town_Map", "Town map of 1848, with the rail line through West Newton and Auburndale."],
  ["1855", "1855_Town_Map", "Town map of 1855."],
  ["1917", "Atlas1917", "City atlas of 1917, drawn lot by lot. Zoom in to read owners’ names and house outlines."],
  ["1979", "Aerial1979", "Aerial photographs, 1979."],
  ["1994", "Aerial1994", "Aerial photographs, 1994."],
  ["2000", "Aerial2000", "Aerial photographs, 2000."],
  ["2008", "Aerial2008", "Aerial photographs, 2008."],
  ["2015", "AerialPhotos2015", "Aerial photographs, 2015."],
];
const $ = id => document.getElementById(id);
const b = await base();
const start = MAPS.findIndex(m => "#" + m[0] === location.hash);
let which = start < 0 ? 2 : start, picture = null, asked = 0, houses = null, spot = null;

const map = createMap({
  canvas: $("map"),
  inset: () => (innerWidth > 720 ? [10, 10, 10, 380] : [30, 10, innerHeight * 0.42, 10]),
  draw(ctx, m) {
    if (picture) {
      const [x0, y0, x1, y1] = picture.box;
      ctx.save();
      ctx.scale(1, -1);
      ctx.drawImage(picture.img, x0, -y1, x1 - x0, y1 - y0);
      ctx.restore();
    }
    const photo = which > 3;
    if ($("houses").checked && houses) {
      ctx.fillStyle = "#e8483f55";
      ctx.strokeStyle = "#c0271e";
      ctx.lineWidth = m.px(0.9);
      ctx.fill(houses, "evenodd");
      if (m.k > 0.05) ctx.stroke(houses);
    }
    if ($("today").checked) {
      ctx.lineJoin = "round";
      ctx.strokeStyle = photo ? "#ffd75e" : "#00703c";
      ctx.lineWidth = m.px(m.k > 0.05 ? 1.6 : 0.7);
      ctx.stroke(b.minor);
      ctx.lineWidth = m.px(m.k > 0.05 ? 2.6 : 1.6);
      ctx.stroke(b.major);
      ctx.strokeStyle = photo ? "#ffffff" : "#15302a";
      ctx.lineWidth = m.px(2);
      ctx.stroke(b.town);
    }
  },
  over(ctx, m) {
    if ($("today").checked) villageNames(ctx, m, b);
    if (!spot) return;
    const [x, y] = m.screen(...spot);
    ctx.strokeStyle = "#fff";
    ctx.fillStyle = "#c0271e";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, 7);
    ctx.stroke();
    ctx.fill();
  },
  moved: ask,
});

function ask() {
  const box = map.bounds(), id = ++asked, r = Math.min(devicePixelRatio || 1, 1.5);
  const size = [Math.round(map.width * r), Math.round(map.height * r)];
  const q = new URLSearchParams({bbox: [box[0] + ORIGIN[0], box[1] + ORIGIN[1], box[2] + ORIGIN[0], box[3] + ORIGIN[1]].map(v => v.toFixed(1)).join(),
    bboxSR: 2249, imageSR: 2249, size: size.join(), format: "jpg", f: "image"});
  const img = new Image();
  $("state").textContent = `Loading ${MAPS[which][0]} from the City’s map server…`;
  img.onload = () => {
    if (id !== asked) return;
    picture = {img, box};
    $("state").textContent = "";
    map.redraw();
  };
  img.onerror = () => {
    if (id === asked) $("state").textContent = "The City’s map server didn’t answer. Move the map to try again.";
  };
  img.src = `${SERVER}${MAPS[which][1]}/MapServer/export?${q}`;
}

function show() {
  $("when").value = which;
  $("when").setAttribute("aria-valuetext", MAPS[which][0]);
  $("year").textContent = MAPS[which][0];
  $("about").textContent = MAPS[which][2];
  history.replaceState(null, "", "#" + MAPS[which][0]);
}
$("when").addEventListener("input", e => {
  which = Number(e.target.value);
  picture = null;
  show();
  map.redraw();
  ask();
});
$("today").addEventListener("change", map.redraw);
$("houses").addEventListener("change", async () => {
  map.redraw();
  if (houses || !$("houses").checked) return;
  $("state").textContent = "Loading today’s buildings…";
  const d = await getJSON("newton/old-maps/buildings.json.gz");
  houses = pathOf(d.rings);
  $("state").textContent = "";
  map.redraw();
});
searchBox({input: $("q"), list: $("found"), names: b.names, go(r) {
  spot = r.box ? null : [r.x, r.y];
  map.fit(r.box ? [r.box[0] - 200, r.box[1] - 200, r.box[2] + 200, r.box[3] + 200] : [r.x - 600, r.y - 600, r.x + 600, r.y + 600]);
}});
show();
map.fit(TOWN);
