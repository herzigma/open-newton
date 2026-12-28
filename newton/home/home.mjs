// The home page. The address box: choose a street or address and land there in the Walk.
import {getJSON, searchBox} from "./flatmap.mjs";

const input = document.getElementById("q");
let ready = false;
async function start() {
  if (ready) return;
  ready = true;
  const names = new Map();
  for (const f of (await getJSON("data/newton/osm/streets.json.gz")).features)
    if (f.kind === "line" && f.tags.name && f.in) names.set(f.tags.name, [...(names.get(f.tags.name) || []), ...f.g]);
  searchBox({input, list: document.getElementById("found"), names, go(r) {
    // A street opens at the middle of its longest piece.
    const g = r.box && r.g.reduce((a, b) => (b.length > a.length ? b : a)), k = g && 2 * Math.floor(g.length / 4);
    const [x, y] = g ? [g[k] / 10, g[k + 1] / 10] : [r.x, r.y];
    location.href = `walk/#to=${x.toFixed(0)},${y.toFixed(0)}`;
  }});
  input.dispatchEvent(new Event("focus"));
  input.dispatchEvent(new Event("input"));
}
input.addEventListener("focus", () => start().catch(() => (ready = false)));
if (document.activeElement === input) start();

// The clip plays while it is on screen, unless the visitor has asked for less motion or paused it.
const clip = document.querySelector(".what video");
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  let ours = false, stopped = false;
  clip.addEventListener("pause", () => (stopped = !ours));
  clip.addEventListener("play", () => (stopped = false));
  new IntersectionObserver(([e]) => {
    ours = !e.isIntersecting;
    if (ours) clip.pause();
    else if (!stopped) clip.play().catch(() => {});
  }, {threshold: 0.4}).observe(clip);
}
