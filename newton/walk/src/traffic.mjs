// When and how much: the clock the street life runs on, how many vehicles each street carries at that hour, and
// which curbs a car may stand at then. Pure rules; life.mjs draws from them.
//
// The volumes are MassDOT's 2024 estimates of vehicles a day, and the hours are a 24-hour count on two Newton streets
// (newton_walk/traffic.py says which); weekends and the highways follow the state's permanent counters. The parking rules are the City's, curb by curb (newton_walk/curbs.py). Which
// car passes, and which space is taken, is illustration.
//
// Interface:
//   clockAt(date) -> {day, hour, month, date}   Newton's own time; day 0 is Sunday, hour runs 0 to 24
//   atHour(hour) -> the same for a weekday in spring, when a visitor picks the hour; 24 to 48 is a Saturday, 48 to 72 a Sunday
//   hourShare(hours, k, hour)                   the share of a day's vehicles in that hour on a street whose busiest has k %
//   hourly(row, table, when, dx, oneway)        vehicles an hour [along the street, against it]
//   mph(tags)                                   the speed limit, or the usual one for the kind of street
//   taken(space, table, when)                   whether a curb space holds a car then

const ZONE = "America/New_York";
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function clockAt(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {timeZone: ZONE, weekday: "short", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric", hourCycle: "h23"}).formatToParts(now).map(q => [q.type, q.value]));
  return {day: DAYS.indexOf(p.weekday), hour: +p.hour + +p.minute / 60, month: +p.month, date: +p.day, now: true};
}
export const atHour = hour => ({day: [3, 6, 0][Math.floor(hour / 24)] ?? 3, hour: hour % 24, month: 5, date: 12, now: false});
/** "5:30 pm", "noon", "noon on a Saturday" */
export const hourName = h => {
  if (h >= 24) return hourName(h % 24) + (h < 48 ? " on a Saturday" : " on a Sunday");
  if (h === 12 || h === 0) return h ? "noon" : "midnight";
  const m = Math.round((h % 1) * 60), t = Math.floor(h) % 24;
  return (t % 12 || 12) + (m ? ":" + String(m).padStart(2, "0") : "") + (t < 12 ? " am" : " pm");
};

// The counted day, sharpened or flattened so that its busiest hour holds the share the state gives the street: raised to
// the power that does it, and made up to a whole day again. A highway's day is flat and a commuter road's has two peaks.
const powers = new WeakMap();
function power(hours, k) {
  if (!powers.has(hours)) powers.set(hours, new Map());
  const known = powers.get(hours);
  if (!known.has(k)) {
    const most = Math.max(...hours), peak = p => 1 / hours.reduce((n, v) => n + (v / most) ** p, 0);
    let a = 0.2, b = 4;
    for (let i = 0; i < 30; i++) {
      const p = (a + b) / 2;
      if (peak(p) * 100 < k) a = p;
      else b = p;
    }
    const sum = hours.reduce((n, v) => n + v ** a, 0);
    known.set(k, hours.map(v => v ** a / sum));
  }
  return known.get(k);
}
export function hourShare(hours, k, hour) {
  const day = k ? power(hours, k) : power(hours, 9);
  return between(day, hour);
}

/** A day's list of 24 at any time of day: between the middles of two hours, a little of each. */
const between = (list, hour) => {
  const h = (((hour - 0.5) % 24) + 24) % 24, i = Math.floor(h), t = h - i;
  return list[i] * (1 - t) + list[(i + 1) % 24] * t;
};

/**
 * row: [vehicles a day, K, D, trucks, basis, road] of traffic.json.gz. dx: how far east the street runs, -1 to 1. The state
 * counts both carriageways of a divided highway together, so one of them (oneway, with a D under 100) has its half.
 */
export function hourly(row, table, when, dx = 0, oneway = 0) {
  const d = row[2] || 55, kind = when.day === 6 ? "saturday" : when.day === 0 ? "sunday" : "weekday", road = table.roads && table.roads[row[5] || 0];
  const own = road && (row[5] || kind !== "weekday") ? table.days[road][kind] : null;
  // The Turnpike and Route 128 have counters of their own, and a city street's weekend is that of the state's main roads.
  if (own) {
    const all = row[0] * between(own.share, when.hour) / 10000, east = row[5] === 1 ? between(own.toward, when.hour) / 100 : 0.5;
    if (oneway) return d >= 100 ? [all, 0] : [all * (row[5] === 1 ? (dx * oneway > 0 ? east : 1 - east) : 0.5), 0];
    return [all / 2, all / 2];
  }
  const all = row[0] * hourShare(table.hours, row[1], when.hour) * (table.weekday || 1);
  const lean = (d >= 100 ? 0 : (d - 50) / 100) * (table.lean[Math.floor(when.hour) % 24] / 100) * dx;
  if (oneway) return d >= 100 ? [all, 0] : [all * (0.5 + lean * oneway), 0];
  return [all * (0.5 + lean), all * (0.5 - lean)];
}

const USUAL = {motorway: 60, trunk: 45, primary: 30, secondary: 30, tertiary: 25};
export function mph(tags) {
  const posted = parseInt(tags.maxspeed), kind = String(tags.highway || "");
  return posted > 0 ? posted : kind.endsWith("_link") ? 30 : USUAL[kind] || 25;
}

// From January 2 to March 15, 2027, nobody may leave a car on a street from 2 to 6 in the morning (the City Council's
// one-year trial of November 2, 2026). Other winters it has run from December 1 to March 31.
export const overnightBan = w => w.now && w.hour >= 2 && w.hour < 6 && (w.month === 1 ? w.date >= 2 : w.month === 2 || (w.month === 3 && w.date <= 15));
const weekday = w => w.day >= 1 && w.day <= 5;
const school = w => weekday(w) && (w.month <= 6 || w.month >= 9);
/** Whether a rule's hours forbid parking now: closed is [[days, from, to], ...]. */
export const closedNow = (closed, w) => closed.some(([days, a, b]) => w.hour >= a && w.hour < b && (days === 0 || (days === 1 ? weekday(w) : school(w))));
// A meter's curb empties when the shops shut.
const evening = h => (h >= 8 && h < 20 ? 1 : h >= 20 && h < 23 ? 0.6 : h >= 7 && h < 8 ? 0.5 : 0.12);

/** space: [east, north, heading, draw, rule, kind] of curbs.json.gz. */
export function taken(space, table, when) {
  if (overnightBan(when)) return false;
  const [, , , draw, rule, kind] = space;
  if (rule >= 0 && closedNow(table.rules[rule][1], when)) return false;
  return draw < 1000 * table.fill[kind] * (kind === 0 ? evening(when.hour) : 1);
}
