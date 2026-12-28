// Tree crowns from the 2021 LiDAR (data/newton/walk/green/canopy.json.gz): find the tallest on a street.
import {TOWN, base, createMap, esc, fmt, getJSON, searchBox, villageNames} from "../home/flatmap.mjs";

const NEAR_FT = 70;      // a crown this close to a street's centre line counts as on it
const AROUND_FT = 300;   // and this close to an address
const CLASSES = [[0, "#b9d8a4", "Under 30 ft"], [30, "#7fb573", "30 to 50 ft"], [50, "#3f8f55", "50 to 70 ft"], [70, "#176b46", "70 to 90 ft"], [90, "#0b3f33", "Over 90 ft"]];
const $ = id => document.getElementById(id);
const classOf = h => CLASSES.reduce((best, c, i) => (h >= c[0] ? i : best), 0);

const [b, doc] = await Promise.all([base(), getJSON("data/newton/walk/green/canopy.json.gz")]);
const trees = doc.rows.map(([x, y, h, w, , clear]) => ({x: x / 10, y: y / 10, h: h / 10, w: w / 10, clear: clear / 10, c: classOf(h / 10)}));
const CELL = 500, cells = new Map(), key = (x, y) => Math.floor(x / CELL) * 1000 + Math.floor(y / CELL);
for (const t of trees) {
  const k = key(t.x, t.y);
  if (!cells.has(k)) cells.set(k, []);
  cells.get(k).push(t);
}
const within = (x0, y0, x1, y1, f) => {
  for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
    for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++) for (const t of cells.get(i * 1000 + j) || []) f(t);
};
// Zoomed out, the city is one still picture; circles are drawn only once they can be told apart.
const still = document.createElement("canvas"), SCALE = 0.05;
still.width = (TOWN[2] - TOWN[0]) * SCALE;
still.height = (TOWN[3] - TOWN[1]) * SCALE;
{
  const c = still.getContext("2d");
  for (const t of [...trees].sort((p, q) => p.h - q.h)) {
    c.fillStyle = CLASSES[t.c][1];
    c.beginPath();
    c.arc((t.x - TOWN[0]) * SCALE, (TOWN[3] - t.y) * SCALE, Math.max(0.7, (t.w / 2) * SCALE), 0, 7);
    c.fill();
  }
}
let listed = [], chosen = null, street = null, heading = "";

const map = createMap({
  canvas: $("map"),
  inset: () => (innerWidth > 720 ? [10, 10, 10, 380] : [30, 10, innerHeight * 0.42, 10]),
  draw(ctx, m) {
    ctx.fillStyle = "#f4f6f1";
    ctx.fill(b.town, "evenodd");
    ctx.fillStyle = "#c4dcea";
    ctx.fill(b.water, "evenodd");
    if (m.k < 0.06) {
      ctx.save();
      ctx.scale(1, -1);
      ctx.drawImage(still, TOWN[0], -TOWN[3], TOWN[2] - TOWN[0], TOWN[3] - TOWN[1]);
      ctx.restore();
    } else {
      const seen = [], [x0, y0, x1, y1] = m.bounds();
      within(x0 - 60, y0 - 60, x1 + 60, y1 + 60, t => seen.push(t));
      seen.sort((p, q) => p.h - q.h);
      ctx.strokeStyle = "#ffffff99";
      ctx.lineWidth = m.px(0.8);
      for (const t of seen) {
        ctx.fillStyle = CLASSES[t.c][1];
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.w / 2, 0, 7);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.lineJoin = "round";
    ctx.strokeStyle = m.k < 0.06 ? "#ffffffcc" : "#8b918c";
    ctx.lineWidth = m.px(m.k > 0.06 ? 1.2 : 0.7);
    ctx.stroke(b.minor);
    ctx.lineWidth = m.px(m.k > 0.06 ? 2.2 : 1.7);
    ctx.stroke(b.major);
    if (street) {
      ctx.strokeStyle = "#ffc845";
      ctx.lineWidth = Math.max(m.px(3), 10);
      ctx.stroke(street);
    }
    ctx.strokeStyle = "#15302a";
    ctx.lineWidth = m.px(1.6);
    ctx.stroke(b.town);
  },
  over(ctx, m) {
    if (m.k < 0.06) villageNames(ctx, m, b);
    listed.forEach((t, i) => {
      const [x, y] = m.screen(t.x, t.y), on = t === chosen;
      ctx.fillStyle = on ? "#ffc845" : "#15302a";
      ctx.strokeStyle = on ? "#15302a" : "#fff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = on ? "#15302a" : "#fff";
      ctx.font = `700 13px ${getComputedStyle(document.body).fontFamily}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(i + 1, x, y + 0.5);
    });
  },
  pick(x, y, m) {
    let best = null, far = Infinity;
    within(x - 60, y - 60, x + 60, y + 60, t => {
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < Math.max(t.w / 2, m.px(12)) && d < far) (best = t), (far = d);
    });
    if (!best) return;
    if (!listed.includes(best)) (listed = [best]), (street = null), (heading = "This tree");
    choose(best);
  },
});

function choose(t) {
  chosen = t;
  panel();
  map.redraw();
}

function panel() {
  const rows = listed.map((t, i) => `<tr><td><button type="button" data-i="${i}">${i + 1}. ${t.h.toFixed(0)} ft tall</button></td><td>${t.w.toFixed(0)} ft wide</td></tr>`).join("");
  let html = `<h2>${esc(heading)}</h2>`;
  if (!listed.length) html += "<p>The survey found no crown over 13 feet here.</p>";
  if (listed.length > 1) html += `<table class="pick"><tr><th>Tallest</th><th>Crown</th></tr>${rows}</table>`;
  if (chosen)
    html += `<dl class="facts"><dt>Height</dt><dd>${chosen.h.toFixed(0)} ft</dd><dt>Crown</dt><dd>about ${chosen.w.toFixed(0)} ft across</dd>` +
      `<dt>Nearest building</dt><dd>${chosen.clear >= 60 ? "over 60 ft away" : chosen.clear.toFixed(0) + " ft away"}</dd></dl>` +
      `<a class="act" href="../walk/#to=${chosen.x.toFixed(0)},${chosen.y.toFixed(0)}">See it in the Walk</a>`;
  $("detail").innerHTML = html;
  for (const el of $("detail").querySelectorAll("[data-i]")) el.addEventListener("click", () => choose(listed[el.dataset.i]));
}

function tallest(test, box) {
  const found = [];
  within(...box, t => test(t) && found.push(t));
  return found.sort((p, q) => q.h - p.h).slice(0, 8);
}

searchBox({input: $("q"), list: $("found"), names: b.names, go(r) {
  chosen = null;
  if (r.box) {
    const segs = r.g.flatMap(l => Array.from({length: l.length / 2 - 1}, (_, k) => l.slice(2 * k, 2 * k + 4).map(v => v / 10)));
    const near = t => segs.some(([ax, ay, bx, by]) => {
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((t.x - ax) * dx + (t.y - ay) * dy) / L));
      return Math.hypot(ax + u * dx - t.x, ay + u * dy - t.y) < NEAR_FT;
    });
    listed = tallest(near, [r.box[0] - NEAR_FT, r.box[1] - NEAR_FT, r.box[2] + NEAR_FT, r.box[3] + NEAR_FT]);
    street = new Path2D();
    for (const [ax, ay, bx, by] of segs) street.moveTo(ax, ay), street.lineTo(bx, by);
    heading = r.name;
    map.fit([r.box[0] - 150, r.box[1] - 150, r.box[2] + 150, r.box[3] + 150]);
  } else {
    street = null;
    listed = tallest(t => Math.hypot(t.x - r.x, t.y - r.y) < AROUND_FT, [r.x - AROUND_FT, r.y - AROUND_FT, r.x + AROUND_FT, r.y + AROUND_FT]);
    heading = `Near ${r.name}`;
    map.fit([r.x - 340, r.y - 340, r.x + 340, r.y + 340]);
  }
  panel();
}});
$("total").textContent = `The survey found ${fmt(trees.length)} tree crowns over 13 feet in Newton. Search a street, or click a tree.`;
$("key").innerHTML = CLASSES.map(([, colour, name]) => `<span><i style="background:${colour};border-radius:50%"></i>${name}</span>`).join("");
map.fit(TOWN);
