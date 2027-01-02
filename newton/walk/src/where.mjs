// Which street the walker is on, and between which two others: the words on the street sign over the view.
// Pure. paths are data.streets.paths: [name, line (flat, tenths), major, from node, to node, ...].

/** Where each named street meets another: Map from name to [{x, y, others: [names]}], in feet. */
export function crossIndex(paths) {
  const nodes = new Map(), out = new Map();
  for (const [name, line, , a, b] of paths) {
    if (!name) continue;
    for (const [id, x, y] of [[a, line[0], line[1]], [b, line[line.length - 2], line[line.length - 1]]]) {
      if (!nodes.has(id)) nodes.set(id, {x: x / 10, y: y / 10, names: new Set()});
      nodes.get(id).names.add(name);
    }
  }
  for (const {x, y, names} of nodes.values())
    if (names.size > 1) for (const n of names) {
      if (!out.has(n)) out.set(n, []);
      out.get(n).push({x, y, others: [...names].filter(o => o !== n)});
    }
  return out;
}

const AT = 50, FAR = 4000;
/** The nearest named street to a point and its distance in feet, or null. */
export function namedNear(paths, x, y, r = 500) {
  let best = null;
  for (const [name, line] of paths) {
    if (!name) continue;
    for (let k = 0; k + 3 < line.length; k += 2) {
      const ax = line[k] / 10, ay = line[k + 1] / 10, dx = line[k + 2] / 10 - ax, dy = line[k + 3] / 10 - ay;
      if (Math.min(Math.abs(ax - x), Math.abs(ax + dx - x)) > r + Math.abs(dx) || Math.min(Math.abs(ay - y), Math.abs(ay + dy - y)) > r + Math.abs(dy)) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
      if (d < (best ? best.d : r)) best = {name, d};
    }
  }
  return best;
}

/**
 * {name, where}: the street and a few words that place it, "at Centre Street" or "between Centre Street and Sumner Street".
 * Off a named street (a lot, a path, a field) name is the nearest one and where begins "off" it. yaw: radians from north.
 */
export function whereAt(index, paths, street, x, y, yaw) {
  let name = street, off = false;
  if (!name) {
    const n = namedNear(paths, x, y);
    if (!n) return null;
    [name, off] = [n.name, n.d > 40];
  }
  if (off) return {name, off, where: ""};
  const hx = Math.sin(yaw), hy = Math.cos(yaw), best = [null, null];
  for (const c of index.get(name) || []) {
    const dx = c.x - x, dy = c.y - y, d = Math.hypot(dx, dy), k = dx * hx + dy * hy >= 0 ? 1 : 0;
    if (d < AT) return {name, off, where: "at " + c.others[0]};
    if (d < FAR && (!best[k] || d < best[k].d)) best[k] = {d, other: c.others[0]};
  }
  const [a, b] = best.map(o => o && o.other);
  return {name, off, where: a && b && a !== b ? `between ${a} and ${b}` : a || b ? "near " + (a && b ? a : a || b) : ""};
}

const round = n => (n >= 20000 ? Math.round(n / 1000) * 1000 : n >= 1000 ? Math.round(n / 100) * 100 : n >= 30 ? Math.round(n / 10) * 10 : Math.max(1, Math.round(n)));
/** The sign's small line about traffic, from life.mjs streetAt: {aday, now, basis, mph, hour, live}. */
export function trafficLine(s, hourName) {
  if (!s) return "";
  const limit = s.mph ? ` · ${s.mph} mph` : "";
  if (s.basis === 1) return "No traffic count on this street" + limit;
  const n = round(s.now).toLocaleString("en-US");
  return `About ${round(s.aday).toLocaleString("en-US")} vehicles a day, ${s.now < 1 ? "hardly any" : n} ${s.live ? "this hour" : "an hour at " + hourName(s.hour)}${limit}`;
}
