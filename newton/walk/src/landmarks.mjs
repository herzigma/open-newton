// Landmarks: the buildings people know Newton by, each put together from its own parts instead of the general rules.
//
// Place, size and height of every part are measured: the MassGIS outline and the roof returns of the 2021 USGS LiDAR
// survey. What a part is (a portico, a balustrade, a clock) and what it is made of come from the published source named
// with each building. Window panes, moldings and the exact place of a window on its wall are illustration.
//
// City Hall is put together by hand below. The churches, synagogues and other landmarks are measured face by face from the
// same returns (newton_walk/landmarks.py) and dressed here by their recorded style, wall material and kind of tower.
//
// Interface: setLandmarks(json); landmarkOf(row, loc, main) -> {name, source, build(kit)} or null; landmarkMeshes(THREE, mark, materials, record) -> Group
import {STEP} from "./fronts.mjs";
import {kit} from "./landmark-kit.mjs";
import {letteringMesh} from "./lettering.mjs";

const BRICK = "#c9b3a9", STONE = "#cfc4ab", WHITE = "#f1eee4", SLATE = "#6b727b", LEAD = "#8d959b", GRASS = -14;

/**
 * Newton City Hall and War Memorial, 1932, Allen and Collens. National Register form: a "raised central section with a massive
 * pedimented portico and crowning steeple" on the War Memorial side, wings "trimmed with quoins and balustrades around their
 * hip roofs"; on the City Hall side a "quatrastyle portico centered on an eleven bay facade articulated with quoins and
 * entablature"; "multi-pane sash set in rectangular openings at the first story and arched openings with keystones at the
 * second". u runs east, v north; z = 0 is 102 ft NAVD, a step above the drive on the City Hall side.
 */
function cityHall(k) {
  const {wall, walls, face, box, along, picture, row, prism, dome, column, balustrade, quoins, gable, hip, pediment} = k;
  // The band of stone under a parapet, with the balustrade over it, along a wall line.
  const crown = (a, b, z, rail = true) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    along("plain", STONE, a, b, 0, l, -0.1, 0.35, z - 4.4, z - 1.2);
    along("plain", STONE, a, b, -0.9, l + 0.9, -0.3, 1.3, z - 1.2, z);
    if (rail) balustrade(WHITE, a, b, z, 3.4, -0.3);
  };
  // ---- the two City Hall wings: two floors, a hipped roof behind a balustrade ----
  for (const [u0, v0, u1, v1] of [[10, 70.6, 115, 115.4], [8.2, -118.9, 113.1, -75.5]]) {
    const ring = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], top = 31.5;
    walls("brick", BRICK, ring, GRASS, top);
    walls("plain", "#a9a08e", [[u0 - 0.25, v0 - 0.25], [u1 + 0.25, v0 - 0.25], [u1 + 0.25, v1 + 0.25], [u0 - 0.25, v1 + 0.25]], GRASS, -1);
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % 4], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = l > 60 ? 9 : 3, m = l > 60 ? 7 : 9;
      if (i === 1) { // the end that faces the drive: a door between two windows
        picture("door", a, b, l / 2, -1, 6.4, 11.5);
        along("plain", STONE, a, b, l / 2 - 4.2, l / 2 + 4.2, 0, 1.1, 10.4, 11.4);
        for (const s of [m, l - m]) picture("sash", a, b, s, 1, 4.2, 7.6);
      } else row("sash", a, b, m, l - m, n, 1, 4.2, 7.6);
      row("sash", a, b, m, l - m, n, 13.6, 4.2, 8.4);
      quoins(STONE, a, b, 0, 26.5, 1);
      quoins(STONE, a, b, 0, 26.5, -1);
      crown(a, b, top + 1.2);
    });
    hip("slate", SLATE, u0 + 1.5, v0 + 1.5, u1 - 1.5, v1 - 1.5, top + 1.4, 48, 14, 22);
  }
  // ---- the links between the wings and the main block ----
  for (const [u0, v0, u1, v1] of [[10.4, 62, 57.9, 70.7], [8.2, -75.6, 56.2, -65]]) {
    walls("brick", BRICK, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], GRASS, 32);
    const a = [u1, v0], b = [u1, v1];
    picture("sash", a, b, (v1 - v0) / 2, 1, 4.2, 7.6);
    picture("sash", a, b, (v1 - v0) / 2, 13.6, 4.2, 8.4);
    crown(a, b, 32.7);
    face("slate", SLATE, [[u1, v0, 34], [u1, v1, 34], [38, v1, 46], [38, v0, 46]]);
    face("slate", SLATE, [[u0, v1, 34], [u0, v0, 34], [38, v0, 46], [38, v1, 46]]);
  }
  // ---- the main block of City Hall: eleven bays, the portico in the middle three ----
  const S = -66, N = 63.1, E = 62.2;
  {
    const a = [E, S], b = [E, N], l = N - S, top = 33;
    wall("brick", BRICK, a, b, GRASS, top);
    along("plain", "#a9a08e", a, b, 0, l, 0, 0.3, GRASS, -1);
    const side = [7.5, 16.8, 26.1, 35.4];
    for (const s of [...side, ...side.map(q => l - q)]) {
      picture("sash", a, b, s, 0.4, 4.3, 7.8);
      picture("arched", a, b, s, 12, 5.2, 11);
      along("plain", STONE, a, b, s - 0.55, s + 0.55, 0, 0.4, 22.6, 24.2); // the keystone
      along("plain", STONE, a, b, s - 3, s + 3, 0, 0.45, 11.4, 12);
    }
    crown(a, b, 34.4);
    quoins(STONE, a, b, 0, 29.5, 1);
    quoins(STONE, a, b, 0, 29.5, -1);
    // The gable roof, the brick ends with their chimneys, and four half-round dormers on the front slope.
    face("slate", SLATE, [[E - 0.6, S, 38], [E - 0.6, N, 38], [38.5, N, 59.5], [38.5, S, 59.5]]);
    face("slate", SLATE, [[5, N, 40], [5, S, 40], [20, S, 45.5], [20, N, 45.5]]);
    face("slate", SLATE, [[20, N, 45.5], [20, S, 45.5], [38.5, S, 59.5], [38.5, N, 59.5]]);
    const end = v => [[E, v, GRASS], [E, v, 38.4], [38.5, v, 60.4], [20, v, 46.4], [5, v, 41], [5, v, GRASS]];
    face("brick", BRICK, end(N));
    face("brick", BRICK, end(S).reverse());
    for (const v of [N - 3.6, S - 0.6]) {
      box("brick", BRICK, 26.5, v, 50, v + 4.2, 40, 62.6);
      box("plain", STONE, 26, v - 0.4, 50.5, v + 4.6, 62.6, 63.4);
    }
    for (const v of [-49, -33.5, 30.6, 46.1]) {
      const z = 43.5, u = E - 0.6 - (z - 38) / (21.5 / 23.1), A = [u + 0.4, v - 3.6], B = [u + 0.4, v + 3.6];
      picture("lunette", A, B, 3.6, z - 0.4, 7.2, 3.6, 0.2);
      face("slate", SLATE, [[u + 0.5, v - 3.6, z], [u + 0.5, v - 2.6, z + 2.5], [u + 0.5, v, z + 3.6], [u + 0.5, v + 2.6, z + 2.5], [u + 0.5, v + 3.6, z]]);
      for (const [p, q] of [[[-3.6, 0], [-2.6, 2.5]], [[-2.6, 2.5], [0, 3.6]], [[0, 3.6], [2.6, 2.5]], [[2.6, 2.5], [3.6, 0]]])
        face("slate", LEAD, [[u + 0.9, v + q[0], z + q[1]], [u + 0.9, v + p[0], z + p[1]], [u - 0.2 - p[1] * 1.07, v + p[0], z + p[1]], [u - 0.2 - q[1] * 1.07, v + q[0], z + q[1]]]);
    }
  }
  // The four-column portico.
  {
    const v0 = -21.8, v1 = 19.2, m = (v0 + v1) / 2, front = 76.4, a = [E, S], at = v => v - S;
    box("plain", "#b9b09c", E, v0 - 0.8, front + 0.6, v1 + 0.8, GRASS, -0.2);
    for (let i = 0; i < 4; i++) box("plain", "#c4bba7", front + 0.6, v0 + 5, front + 1.8 + i * 1.2, v1 - 5, GRASS, -0.8 - i * 0.6);
    for (const v of [-17.4, -6.2, 6.2, 17.4]) {
      column(STONE, front - 1.6, m + v, 1.45, -0.2, 26);
      along("plain", STONE, a, [E, N], at(m + v) - 1.2, at(m + v) + 1.2, 0, 0.5, -0.2, 26);
    }
    picture("door", a, [E, N], at(m), -0.2, 6.6, 11.8);
    for (const s of [-1, 1]) picture("sash", a, [E, N], at(m + s * 11.8), 0.4, 4.3, 7.8);
    row("arched", a, [E, N], at(m) - 11.8, at(m) + 11.8, 3, 14, 4.8, 9.6);
    box("plain", STONE, E, v0, front, v1, 26, 31.2);
    box("plain", STONE, E, v0 - 1, front + 1, v1 + 1, 31.2, 32.4);
    pediment("plain", STONE, STONE, [front - 0.4, v0], [front - 0.4, v1], 33.4, 11.4, 1.3);
    gable("slate", SLATE, 46, v0 - 0.6, front + 0.9, v1 + 0.6, 34, 46, "u", 0.4);
  }
  // The smaller, white cupola on the main block.
  {
    const u = 40.5, v = -0.6, half = (r, z0, z1, mat = "plain", c = WHITE) => box(mat, c, u - r, v - r, u + r, v + r, z0, z1);
    const sides = r => [[[u + r, v - r], [u + r, v + r]], [[u + r, v + r], [u - r, v + r]], [[u - r, v + r], [u - r, v - r]], [[u - r, v - r], [u + r, v - r]]];
    half(9.2, 44, 63.5, "boards");
    half(9.9, 63.5, 64.8);
    for (const [a, b] of sides(8.6)) balustrade(WHITE, a, b, 64.8, 2.6);
    half(6.1, 64.8, 77.2);
    for (const [a, b] of sides(6.1)) {
      picture("arched", a, b, 6.1, 67, 4, 8.4);
      for (const s of [0.5, 11.7]) along("plain", WHITE, a, b, s - 0.5, s + 0.7, 0, 0.4, 64.8, 77.2);
    }
    half(7, 77.2, 78.3);
    for (const [x, y] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) prism("plain", WHITE, u + x * 6.2, v + y * 6.2, 0.6, 78.3, 80.8, 8, 0.15);
    prism("plain", WHITE, u, v, 4.4, 78.3, 84);
    prism("plain", WHITE, u, v, 5, 84, 84.8);
    dome("plain", WHITE, u, v, 4.3, 84.8, 4.4);
    prism("plain", WHITE, u, v, 1.2, 88.6, 91, 8, 0.7);
    prism("plain", WHITE, u, v, 0.6, 91, 97, 6, 0);
  }
  // ---- the link to the War Memorial, and its curved corner ----
  const curve = [[5, -51.6], [4.1, -48], [2.7, -44.7], [0.9, -41.6], [-1.4, -38.8], [-4.1, -36.3], [-7.1, -34.2], [-10.3, -32.6], [-13.8, -31.6], [-19.1, -30.8]];
  {
    const south = [[-35.8, -31.6], [-19.1, -30.8]], north = [[18.7, 25.9], [-35.8, 25.3]], west = [[18.3, 63.7], [18.7, 25.9]];
    wall("brick", BRICK, ...south, GRASS, 39);
    wall("brick", BRICK, ...north, GRASS, 39);
    wall("brick", BRICK, ...west, GRASS, 39);
    wall("brick", BRICK, [5, -51.6], [5, -65.1], GRASS, 39);
    for (let i = curve.length - 1; i > 0; i--) wall("brick", BRICK, curve[i], curve[i - 1], GRASS, 39);
    for (let i = curve.length - 1; i > 0; i--) {
      crown(curve[i], curve[i - 1], 39.6, false);
      if (i % 3 === 1) picture("arched", curve[i], curve[i - 1], 1.6, 14, 4.4, 14);
    }
    crown(...south, 39.6); crown(...north, 39.6); crown(...west, 39.6);
    row("arched", ...north, 7, 47.5, 4, 14, 5.4, 14);
    row("sash", ...north, 7, 47.5, 4, 0.6, 4, 6);
    row("arched", ...west, 6, 32, 3, 14, 5.4, 14);
    row("sash", ...west, 6, 32, 3, 0.6, 4, 6);
    picture("arched", ...south, 8, 14, 5.4, 14);
    picture("sash", ...south, 8, 3, 4, 5);
    face("flat", "#8b8d8c", [[5, -65.1, 40], [22, -65.1, 40], [22, -30, 40], [-19.1, -30.8, 40], ...curve.slice(0, -1).reverse().map(p => [...p, 40])]);
    gable("slate", SLATE, -36, -29.4, 26, 25.4, 41, 58, "u", 0);
    face("slate", SLATE, [[5, 63.7, 40], [5, 25, 40], [20, 25, 45.5], [20, 63.7, 45.5]]);
  }
  // ---- the War Memorial hall: tall arched windows over a basement ----
  {
    const W = -147.4, X = -66.2, lo = -22.3, hi = 22, top = 41, wallW = -132;
    const south = [[wallW, lo], [X, lo]], north = [[X, hi], [wallW, hi]];
    for (const w of [south, north]) {
      const l = X - wallW;
      wall("brick", BRICK, ...w, GRASS, top);
      along("plain", STONE, ...w, 0, l, -0.1, 0.45, 10.6, 11.8);
      row("arched", ...w, 7.5, l - 7.5, 5, 14.5, 7.4, 17);
      row("sash", ...w, 7.5, l - 7.5, 5, 3.6, 4, 5);
      crown(...w, top);
      quoins(STONE, ...w, 12, 36, w === south ? -1 : 1);
    }
    gable("slate", SLATE, W + 1, lo + 0.6, -60, hi - 0.6, 43.4, 58.6, "u", 0);
    // The west front, behind four stone columns.
    const a = [wallW, hi], b = [wallW, lo], l = hi - lo, floor = 13, m = l / 2;
    wall("brick", BRICK, a, b, GRASS, 43);
    picture("door", a, b, m, floor, 8.2, 14);
    along("plain", STONE, a, b, m - 4.6, m + 4.6, 0, 0.2, 29, 34);
    for (const s of [1.8, l - 1.8]) along("plain", STONE, a, b, s - 1.5, s + 1.5, 0, 0.6, floor, 38.2);
    box("plain", "#b9b09c", W, lo, wallW, hi, GRASS, floor);
    for (const s of [-18.4, -6.2, 6.2, 18.4]) column(STONE, W + 2.6, (lo + hi) / 2 + s, 1.75, floor, 38.2);
    box("plain", STONE, W + 0.8, lo, wallW, hi, 38.2, 43);
    picture("memorial", [W + 0.8, hi], [W + 0.8, lo], m, 39.4, 30, 2.7);
    box("plain", STONE, W, lo - 0.9, wallW, hi + 0.9, 43, 44.2);
    pediment("plain", STONE, STONE, [W + 0.8, hi], [W + 0.8, lo], 45, 13.4, 1.4);
    picture("relief", [W + 0.8, hi], [W + 0.8, lo], m, 45.4, 15, 6.6);
    for (let i = 0; i < 16; i++) box("plain", i % 2 ? "#bcb4a2" : "#c4bca9", W - 1.2 - i * 1.15, lo + 2.6, W, hi - 2.6, GRASS, floor - 0.6 - i * 0.6);
    for (const v of [lo, hi - 2.4]) box("plain", STONE, W - 13, v, W, v + 2.4, GRASS, floor - 4);
  }
  // The cross wing under the steeple, a pediment at each end.
  {
    const w0 = -66, w1 = -35.7, s = -38.6, n = 38.7;
    walls("brick", BRICK, [[w0, s], [w1, s], [w1, n], [w0, n]], GRASS, 40);
    for (const [a, b] of [[[w0, s], [w1, s]], [[w1, n], [w0, n]]]) {
      const l = w1 - w0;
      picture("arched", a, b, l / 2, 14, 8, 18);
      picture("door", a, b, l / 2, 1.5, 5.4, 9.4);
      for (const q of [2, 8, l - 8, l - 2]) along("plain", STONE, a, b, q - 1.3, q + 1.3, 0, 0.5, 3, 36);
      along("plain", STONE, a, b, 0, l, -0.2, 0.7, 36, 40.4);
      pediment("plain", STONE, STONE, a, b, 41.3, 10.6, 1.3);
    }
    gable("slate", SLATE, w0, s, w1, n, 41, 52, "v", 0.6);
  }
  // ---- the steeple: a brick base with clocks, a white stage with arched windows, an open lantern, a dome ----
  {
    const u = -51, v = -0.6;
    const sides = r => [[[u + r, v - r], [u + r, v + r]], [[u + r, v + r], [u - r, v + r]], [[u - r, v + r], [u - r, v - r]], [[u - r, v - r], [u + r, v - r]]];
    const urn = (x, y, z, s) => { prism("plain", WHITE, x, y, 0.55 * s, z, z + 0.8 * s, 8); prism("plain", WHITE, x, y, 0.5 * s, z + 0.8 * s, z + 2 * s, 8, 1.05 * s); prism("plain", WHITE, x, y, 1.05 * s, z + 2 * s, z + 3.3 * s, 8, 0); };
    const corners = (r, f) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([x, y]) => f(u + x * r, v + y * r));
    box("brick", BRICK, u - 17, v - 17, u + 17, v + 17, 40, 71.5);
    for (const [a, b] of sides(17)) {
      picture("clock", a, b, 17, 58.2, 8.4, 8.4);
      along("plain", WHITE, a, b, -0.2, 34.2, -0.1, 0.4, 69.4, 72);
      along("plain", WHITE, a, b, -1.4, 35.4, -0.2, 1.5, 72, 74);
    }
    face("flat", "#a9aaa6", k.rect(u - 17, v - 17, u + 17, v + 17).map(p => [...p, 74]));
    for (const [a, b] of sides(17)) balustrade(WHITE, a, b, 74, 3.4, 0.3);
    corners(16.8, (x, y) => urn(x, y, 77.4, 1.1));
    box("plain", WHITE, u - 13, v - 13, u + 13, v + 13, 74, 79.5);
    box("boards", WHITE, u - 11.7, v - 11.7, u + 11.7, v + 11.7, 79.5, 101);
    for (const [a, b] of sides(11.7)) {
      picture("arched", a, b, 11.7, 82, 7, 14.6);
      for (const s of [1.3, 5, 18.4, 22.1]) along("plain", WHITE, a, b, s - 0.95, s + 0.95, 0, 0.6, 79.5, 99);
      along("plain", WHITE, a, b, -0.8, 24.2, -0.2, 1, 99, 101);
      // The curved pediment over the window.
      for (let i = 0; i < 8; i++) {
        const t = j => -1 + (2 * j) / 8, h = j => 3.4 * Math.sqrt(1 - t(j) ** 2 * 0.86) - 1.25;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]), P = (j, o, z) => [a[0] + ((b[0] - a[0]) / l) * (11.7 + 9 * t(j)) + ((b[1] - a[1]) / l) * o, a[1] + ((b[1] - a[1]) / l) * (11.7 + 9 * t(j)) - ((b[0] - a[0]) / l) * o, z];
        face("plain", WHITE, [P(i, 0.9, 100.9), P(i + 1, 0.9, 100.9), P(i + 1, 0.9, 101 + h(i + 1)), P(i, 0.9, 101 + h(i))]);
        face("plain", LEAD, [P(i, 0.9, 101 + h(i)), P(i + 1, 0.9, 101 + h(i + 1)), P(i + 1, -4, 101 + h(i + 1)), P(i, -4, 101 + h(i))]);
      }
    }
    face("flat", "#d9d8d0", k.rect(u - 11.9, v - 11.9, u + 11.9, v + 11.9).map(p => [...p, 101.1]));
    corners(11.2, (x, y) => urn(x, y, 101, 1.1));
    prism("plain", WHITE, u, v, 8.6, 101, 106);
    prism("plain", WHITE, u, v, 7.4, 106, 121.4);
    for (let i = 0; i < 8; i++) {
      const P = (j, r) => [u + r * Math.cos(Math.PI / 8 + (j * Math.PI) / 4), v + r * Math.sin(Math.PI / 8 + (j * Math.PI) / 4)], a = P(i, 7.4), b = P(i + 1, 7.4), c = P(i, 7.9);
      picture("opening", a, b, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, 107, 3.9, 11.6);
      column(WHITE, c[0], c[1], 0.55, 106, 120.4);
    }
    prism("plain", WHITE, u, v, 9, 120.4, 122.4);
    for (let i = 0; i < 8; i++) urn(u + 8 * Math.cos(Math.PI / 8 + (i * Math.PI) / 4), v + 8 * Math.sin(Math.PI / 8 + (i * Math.PI) / 4), 122.4, 0.75);
    dome("plain", WHITE, u, v, 6.6, 122.4, 7.6, 16);
    prism("plain", WHITE, u, v, 1.1, 129.6, 132, 8, 0.6);
    prism("plain", "#d9c98f", u, v, 0.32, 132, 147, 6, 0);
  }
}

// ---------- landmarks measured face by face (newton_walk/landmarks.py) ----------

/** What each kind of wall is drawn with: material, color, color of its trim. */
export const WALLS = {
  granite: ["rubble", "#c3bfb6", "#d8d0bf"], puddingstone: ["rubble", "#a6958a", "#cdbfa9"], fieldstone: ["rubble", "#b3a894", "#d3c9b4"], "mixed stone": ["rubble", "#b7a998", "#cdbda6"],
  brownstone: ["ashlar", "#94705a", "#a98a72"], limestone: ["ashlar", "#ddd4c0", "#e6dfcf"], concrete: ["stucco", "#cfcabf", "#dcd7cb"], stucco: ["stucco", "#e4dccb", "#8a7a66"],
  brick: ["brick", "#d9c4b9", "#d6cbb6"], "yellow brick": ["buff", "#e9d6ae", "#e2d8c2"], "pale brick": ["buff", "#dcb6a2", "#e6dccb"], "composition stone": ["ashlar", "#d3c8b6", "#e6dfcf"], "tan brick": ["buff", "#cdb591", "#e2d8c2"], "white panels": ["plain", "#eceae4", "#d6d4ce"], "metal panels": ["plain", "#8b9094", "#c9ccce"],
  "wood clapboard": ["boards", "#f1eee6", "#fbf9f3"], "wood shingle": ["shingle", "#a5937c", "#e9e2d2"],
  "half-timber": ["stucco", "#efe3bf", "#5a4032"],
};
/** The openings of each style: windows of the main walls, the great window of a gable, the door, windows of plain halls. */
const LOOKS = {
  gothic: {win: "lancet", great: "tracery", door: "pointdoor", hall: "tudor", slim: 0.34, buttress: true},
  romanesque: {win: "round", great: "round", door: "rounddoor", hall: "sash", slim: 0.42, rose: true},
  tudor: {win: "tudor", great: "tudor", door: "pointdoor", hall: "tudor", slim: 0.5},
  classical: {win: "arched", great: "palladian", door: "door", hall: "sash", slim: 0.46},
  plain: {win: "sash", great: "palladian", door: "door", hall: "sash", slim: 0.5},
  modern: {win: "strip", great: "glasswall", door: "door", hall: "strip", slim: 0.5},
  house: {win: "sash", great: "sash", door: "door", hall: "sash", slim: 0.5},
  station: {win: "sash", great: "sash", door: "door", hall: "sash", slim: 0.5, tint: "#c39a80"},
};
/** Paint for houses, whose color nobody records: before 1850, the Victorians, and after 1895. */
const PAINTS = [["#f3f0e4", "#f0e7c8", "#e4d9b4", "#d9dcd6", "#f3f0e4", "#cdd3d2"], ["#cdbd94", "#a9b5a0", "#c4ad92", "#b3c0c4", "#dbcda8", "#9aa893", "#c79f86", "#d3d0c0"], ["#f0ecdf", "#dcd5c0", "#c9d0cc", "#bcc4ba", "#f3f0e4", "#d9cfae"]];
const STUCCOS = ["#e6dcc6", "#ded6c6", "#ebe3d0", "#d8cbb2"], SHUTTERS = ["#26352f", "#23282d", "#3b2a28", "#2c3a46"];
const FOOT = -22; // ft a wall goes on down below the level it was measured from

function measured(mark) {
  const [skin, tone, trim] = WALLS[mark.wall] || WALLS.brick, look = LOOKS[mark.look] || LOOKS.plain;
  const age = parseInt(mark.built) || 1900, home = look === LOOKS.house, pick = list => list[mark.row % list.length];
  const mansard = mark.roof_form === "mansard", base = WALLS[mark.lower];
  const paint = home && (skin === "boards" ? pick(PAINTS[age < 1850 ? 0 : age < 1895 ? 1 : 2]) : skin === "stucco" ? pick(STUCCOS) : "");
  const wallTone = mark.color || paint || tone, trimTone = mark.trim || trim, wood = skin === "boards" || skin === "shingle", roofTone = mark.roof || "#737981";
  return k => {
    for (const ring of mark.faces) {
      const pts = [];
      for (let i = 0; i < ring.length; i += 3) pts.push([ring[i] / 10, ring[i + 1] / 10, ring[i + 2] / 10]);
      const zs = pts.map(p => p[2]), level = Math.max(...zs) - Math.min(...zs) < 0.6;
      k.face(level ? "flat" : "slate", level ? (mark.windows === "decks" && mark.roof) || "#8f918f" : roofTone, pts);
    }
    const peakZ = mark.faces.reduce((z, f) => Math.max(z, ...f.filter((_, i) => i % 3 === 2)), 0) / 10;
    const longest = mark.runs.reduce((l, r) => (r[4] === 1 ? Math.max(l, Math.hypot(r[2] - r[0], r[3] - r[1]) / 10) : l), 0);
    mark.runs.forEach((r, i) => upright(r, i === mark.front));
    for (const t of mark.towers) tower(t.slice(0, 5).map(v => v / 10), t[5]);
    if (mark.rims) station();
    else for (const [u, v, w, top] of (mark.chimneys || []).map(c => c.map(x => x / 10))) {
      const r = w / 2;
      k.box("brick", "#cfa493", u - r, v - r, u + r, v + r, top - 14, top);
      k.box("brick", "#cfa493", u - r - 0.25, v - r - 0.25, u + r + 0.25, v + r + 0.25, top - 1.2, top - 0.5);
    }
    for (const ring of mark.porches || []) deck(ring);

    function upright(run, front) {
      const [ax, ay, bx, by, sort, slope] = run, outer = sort === 1 || sort === 3, a = [ax / 10, ay / 10], b = [bx / 10, by / 10], L = Math.hypot(b[0] - a[0], b[1] - a[1]), rows = [];
      for (let i = 6; i < run.length; i += 3) rows.push([run[i] / 10, outer ? FOOT : run[i + 1] / 10, run[i + 2] / 10, run[i + 1] / 10]);
      const cheek = !outer && mark.rims; // the side of a dormer
      const at = (s, j) => {
        let i = 1;
        while (i < rows.length - 1 && rows[i][0] < s) i++;
        const [p, q] = [rows[i - 1], rows[i]], t = q[0] - p[0] < 0.05 ? 1 : Math.max(0, Math.min(1, (s - p[0]) / (q[0] - p[0])));
        return p[j] + (q[j] - p[j]) * t;
      };
      // The top story of a mansard stands behind a steep face of slate, over a cornice, with dormers in it.
      const low0 = Array.from({length: 20}, (_, i) => at((L * (i + 0.5)) / 20, 2)).sort((p, q) => p - q)[6];
      const under = outer ? k.ground((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) + 6 : Math.max(...rows.map(r => r[1]));
      // One that rises from a lower roof is slate from there up.
      const steepAt = mansard && L > 8.5 && low0 - under > (outer ? 13 : 6) && low0 > 0.76 * peakZ ? Math.max(low0 - 9.4, outer ? 0 : under) : null;
      if (steepAt !== null) {
        k.upright("slate", roofTone, a, b, rows.map(r => [r[0], steepAt, Math.max(steepAt, r[2])]));
        for (const r of rows) r[2] = Math.min(r[2], steepAt);
        k.along("plain", trimTone, a, b, -1, L + 1, -0.1, 1.25, steepAt - 1.2, steepAt + 0.15);
        k.along("plain", trimTone, a, b, -0.3, L + 0.3, -0.1, 0.45, low0 - 0.7, low0 + 0.1);
        const n = low0 - steepAt > 8 ? Math.max(1, Math.round((L - 3) / 9.5)) : 0;
        for (let i = 0; i < n; i++) {
          const s = (L * (i + 0.5)) / n;
          k.along("plain", trimTone, a, b, s - 1.9, s + 1.9, 0, 1, steepAt + 1, steepAt + 7.4);
          k.along("slate", roofTone, a, b, s - 2.3, s + 2.3, 0, 1.4, steepAt + 7.4, steepAt + 7.9);
          k.picture("sash", a, b, s, steepAt + 1.6, 2.6, 5.2, 1.06);
        }
      }
      if (sort !== 2) k.upright(cheek ? "shingle" : skin, cheek ? "#8d7d6e" : wallTone, a, b, rows);
      if (sort === 2) return porchEdge();
      const soil = s => k.ground(a[0] + ((b[0] - a[0]) * s) / L, a[1] + ((b[1] - a[1]) * s) / L);
      // The floor the openings of an outer wall are set from: the ground before it, but no lower than its high end less 4 ft.
      const g = outer ? Math.max(soil(L / 2), Math.max(soil(1), soil(L - 1)) - 4) : 0;
      const top = s => at(s, 2), low = outer ? () => g - 0.5 : s => at(s, 1), highest = Math.max(...rows.map(r => r[2])), eave = Math.min(top(0.5), top(L - 0.5));
      // The height most of the wall reaches, which its floors are counted from: under a gable that is the eaves, but a wall with
      // one low corner has more floors than that corner.
      const pointed = [0.2, 0.8].every(q => top(L * q) < highest - 1.5);
      const most = Array.from({length: 20}, (_, i) => top((L * (i + 0.5)) / 20)).sort((p, q) => p - q)[6], main = pointed ? eave : most;
      // The edge of the roof: a gutter or a coping along a level top, a board or coping up a gable.
      for (let i = 0; i + 1 < rows.length; i++) {
        const [s0, , h0] = rows[i], [s1, , h1] = rows[i + 1];
        if (s1 - s0 < 0.8 || (outer && mark.rims) || (cheek && Math.max(h0 - rows[i][1], h1 - rows[i + 1][1]) < 1.6)) continue;
        k.rake("plain", cheek ? "#8f806e" : trimTone, a, b, s0, h0, s1, h1, wood ? 0.9 : 0.55, wood ? 0.9 : 0.7);
      }
      // A picture, if it fits under the roof and over whatever stands before the wall.
      const put = (name, s, z, w, h, least = 0.6) => {
        const room = Math.min(top(s - w / 2), top(s), top(s + w / 2)) - 1.3 - z, tall = Math.min(h, room);
        if (s - w / 2 < 0.8 || s + w / 2 > L - 0.8 || tall < least * h || z < Math.max(low(s - w / 2), low(s + w / 2)) + (outer ? 0 : 1)) return false;
        k.picture(name, a, b, s, z, w, tall, undefined, look.tint);
        return true;
      };
      if (outer && mark.rims && L > 6) { // brownstone at the corners, and in courses under and over the windows
        for (const end of [1, -1]) k.quoins(trimTone, a, b, g, eave - 1, end);
        for (const z of [g + 2, g + 10.2]) if (z < eave - 1.4) k.along("plain", trimTone, a, b, 0, L, -0.1, 0.14, z, z + 0.7);
      }
      if (outer && !wood && L > 6) k.along(skin, wallTone, a, b, 0, L, 0, 0.35, FOOT, g + 1.6);
      if (base && outer && L > 2) k.along(base[0], base[1], a, b, 0, L, -0.05, 0.08, FOOT, Math.min(g + 9.6, eave - 0.6));
      if (mark.windows === "decks") return outer && L > 12 && decks();
      if (mark.wall === "half-timber" && outer && L > 4) timbers();
      if (home) return dwelling();
      const mid = L / 2, gable = L > 15 && highest - eave > 4 && Math.abs(peak() - mid) < 0.25 * L, steep = slope >= 3.5 && mark.kind === "worship" && look !== LOOKS.modern && look !== LOOKS.plain;
      if (!outer) return inner();
      if (front) return entry();
      if (gable && steep) {
        const w = Math.min(0.42 * L, 15), h = Math.min((highest - 8) * 0.62, w * 1.7);
        put(look.great, mid, g + Math.max(7, (eave - g) * 0.35), w, h);
        if (L > 34) for (const s of [mid - w / 2 - 6, mid + w / 2 + 6]) put(look.win, s, g + 7, 3.6, Math.min((eave - g) * 0.55, 13));
        return;
      }
      if (L < 5.4) return;
      const tall = (mark.kind === "worship" ? eave : main) - g;
      if (steep && tall > 9) {
        const n = Math.max(1, Math.round(L / 13)), bay = L / n, w = Math.min(5.2, Math.max(2.4, bay * look.slim)), h = Math.min(tall * 0.62, w * 4);
        for (let i = 0; i < n; i++) {
          put(look.win, bay * (i + 0.5), g + tall * 0.2, w, h, 0.5);
          if (look.buttress && !wood && i && L > 24 && tall > 12) {
            k.along(skin, wallTone, a, b, bay * i - 1.1, bay * i + 1.1, 0, 2.2, FOOT, g + tall * 0.5);
            k.along(skin, wallTone, a, b, bay * i - 1, bay * i + 1, 0, 1.2, g + tall * 0.5, g + tall * 0.82);
            k.along("plain", trimTone, a, b, bay * i - 1.2, bay * i + 1.2, 0, 2.3, g + tall * 0.5, g + tall * 0.5 + 0.4);
          }
        }
        return;
      }
      if (mark.windows) return classrooms(most - g);
      floors(tall);

      /** The openings of a wall of a house: windows floor by floor, one under the gable, and the front door. */
      function dwelling() {
        const crest = s => { let q = 0; for (const r of rows) if (r[2] > top(q) + 0.01) q = r[0]; return q; };
        if (!outer) { // the front of a dormer, or a wall over a lower roof
          const foot = Math.max(low(0.6), low(L / 2), low(L - 0.6)), up = Math.max(...rows.map(r => r[2])) - foot;
          if (L < 3.6 || up < 3.8 || Math.abs(low(0.6) - low(L - 0.6)) > 1.6) return;
          const n = Math.max(1, Math.round(L / 8.5)), tiers = Math.max(1, Math.round((eave - foot) / 9.8));
          for (let f = 0; f < tiers; f++) for (let i = 0; i < n; i++) window((L * (i + 0.5)) / n, foot + 1.1 + ((eave - foot) / tiers) * f, Math.min(2.9, L * 0.55), Math.min(4.8, up / tiers - 1.6), false, 0.5);
          return;
        }
        const tall = main - g;
        if (L < 4 || highest - g < 6) return;
        const each = age > 1850 && age < 1900 ? 11.4 : 9.8; // Victorian rooms are the taller
        const n = Math.max(1, Math.min(4, Math.round((tall - 0.8) / each))), storey = tall > 8 ? tall / n : 9.6, m = Math.max(1, Math.round((L - 1.5) / 8.4)), doorAt = front ? Math.floor(m / 2) : -1;
        const over = sort === 3 ? s => at(s, 3) : () => -99, peak = highest - eave > 6.5 && Math.abs(crest() - L / 2) < 0.25 * L && pointed;
        for (let f = 0; f < 5; f++) for (let i = 0; i < m; i++) {
          const s = (L * (i + 0.5)) / m, shed = over(s), lone = peak && f >= n;
          let z = g + 2.6 + storey * f, h = Math.min(5.5, storey * 0.58);
          if (i === doorAt && f === 0) { entrance(s, shed); continue; }
          if (lone && L < 32) continue;
          if (shed > z + 2 && shed < z + h + 1.6) { if (f) z = shed + 0.8; else h = shed - 1.6 - z; } else if (shed > z - 0.8 && shed <= z + 2) z = shed + 0.8;
          if (h > 2.6) window(s, z, Math.min(3, (L / m) * 0.42), h, f < n && (age < 1865 || (age > 1890 && mark.row % 2 === 0)), f < n ? 0.55 : 0.8);
        }
        if (front && mark.portico) giants(+mark.portico);
        if (peak && L < 32) window(crest(), eave + (highest - eave) * 0.12, 2.8, Math.min(4.8, (highest - eave) * 0.5), false, 0.6);
      }
      /** Dark posts, rails and braces laid over the plaster of the upper stories. */
      function timbers() {
        const z0 = base ? g + 9.6 : g + 1, n = Math.max(1, Math.round(L / 4.1));
        for (let i = 0; i <= n; i++) { const s = Math.min(L - 0.3, Math.max(0.3, (L * i) / n)); if (top(s) - z0 > 2) k.along("plain", trimTone, a, b, s - 0.28, s + 0.28, 0, 0.1, z0, top(s) - 0.3); }
        for (let z = z0; z < highest - 1; z += 4.8) {
          let from = null;
          for (let s = 0; s <= L + 0.01; s += 0.5) { const under = top(Math.min(s, L)) > z + 0.6; if (under && from === null) from = s; if (from !== null && (!under || s + 0.5 > L)) { k.along("plain", trimTone, a, b, from, Math.min(s, L), 0, 0.1, z, z + 0.5); from = null; } }
        }
      }
      function window(s, z, w, h, guess, least) {
        const shutters = mark.shutters ? mark.shutters !== "-" : guess && !mark.photo_url;
        if (!put("sash", s, z, w, h, least) || !shutters) return;
        const tone = mark.shutters || pick(SHUTTERS), high = Math.min(h, Math.min(top(s - w / 2), top(s + w / 2)) - 1.3 - z);
        for (const d of [-1, 1]) if (s + d * (w / 2 + 1.5) > 0.3 && s + d * (w / 2 + 1.5) < L - 0.3) k.along("plain", tone, a, b, s + d * (w / 2 + 0.75) - 0.62, s + d * (w / 2 + 0.75) + 0.62, 0, 0.13, z + 0.2, z + high);
      }
      /** Columns two stories tall across the front, under a deep entablature: a Greek temple's, in wood. */
      function giants(n) {
        const e = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], z1 = main - 2.4, wide = Math.min(L, 46), s0 = L / 2 - wide / 2, r = Math.min(1.15, wide / n / 5);
        k.along("plain", "#b9b2a2", a, b, s0, s0 + wide, 0, 5.4, FOOT, g + 1);
        for (let i = 0; i < n; i++) { const s = s0 + 1.6 + ((wide - 3.2) * i) / (n - 1); k.column(trimTone, a[0] + e[0] * s + e[1] * 4, a[1] + e[1] * s - e[0] * 4, r, g + 1, z1); }
        k.along("plain", trimTone, a, b, s0 - 0.3, s0 + wide + 0.3, -0.1, 5.4, z1, z1 + 1.9);
        const P = (s, o) => [a[0] + e[0] * s + e[1] * o, a[1] + e[1] * s - e[0] * o], rise = pointed ? Math.min(highest - main, wide * 0.32) : 0, zt = z1 + 1.9, m = s0 + wide / 2;
        if (rise > 3) {
          k.pediment("plain", wallTone, trimTone, P(s0, 5), P(s0 + wide, 5), zt + 0.9, rise, 0.7);
          k.face("slate", roofTone, [[...P(s0 + wide, 5.6), zt + 0.9], [...P(s0 + wide, -0.5), zt + 0.9], [...P(m, -0.5), zt + 0.9 + rise], [...P(m, 5.6), zt + 0.9 + rise]]);
          k.face("slate", roofTone, [[...P(s0, -0.5), zt + 0.9], [...P(s0, 5.6), zt + 0.9], [...P(m, 5.6), zt + 0.9 + rise], [...P(m, -0.5), zt + 0.9 + rise]]);
        } else k.face("flat", "#8f918f", [[...P(s0, 5.4), zt + 0.1], [...P(s0 + wide, 5.4), zt + 0.1], [...P(s0 + wide, 0), zt + 1.4], [...P(s0, 0), zt + 1.4]]);
      }
      function entrance(s, shed) {
        const z = g + 0.9, w = 4.8, h = Math.min(8.2, (shed > z ? shed - 1.4 : eave - 1) - z), hooded = sort !== 3 && eave - g > 11.5;
        if (put("door", s, z, w, h, 0.5) && mark.door) k.along("plain", mark.door, a, b, s - w * 0.33, s + w * 0.33, 0, 0.35, z, z + h * 0.7);
        for (let i = 0; i < 3; i++) k.along("plain", "#b5aea0", a, b, s - 3.4 - 0.4 * i, s + 3.4 + 0.4 * i, 0, 1.2 + (hooded ? 3.4 : 0) + 1 * (2 - i), FOOT, z - 0.55 * (2 - (2 - i)) - 0.1);
        if (!hooded || (front && mark.portico)) return;
        const e = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], P = (q, o) => [a[0] + e[0] * q + e[1] * o, a[1] + e[1] * q - e[0] * o], zt = z + h + 0.3;
        for (const q of [s - 2.9, s + 2.9]) k.column(trimTone, ...P(q, 3.9), 0.34, z - 0.1, zt);
        k.along("plain", trimTone, a, b, s - 3.5, s + 3.5, 0, 4.5, zt, zt + 0.9);
        const A = P(s - 3.5, 4.5), B = P(s + 3.5, 4.5), A0 = P(s - 3.5, 0), B0 = P(s + 3.5, 0), M = P(s, 4.5), M0 = P(s, 0), zr = zt + 0.9;
        k.face("plain", trimTone, [[...A, zr], [...B, zr], [...M, zr + 1.9]]);
        k.face("slate", roofTone, [[...B, zr], [...B0, zr], [...M0, zr + 1.9], [...M, zr + 1.9]]);
        k.face("slate", roofTone, [[...A0, zr], [...A, zr], [...M, zr + 1.9], [...M0, zr + 1.9]]);
      }
      /** The open side of a porch: posts, a beam under the roof, a rail, and the skirt under its floor. */
      function porchEdge() {
        const e = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], P = s => [a[0] + e[0] * s - e[1] * 0.55, a[1] + e[1] * s + e[0] * 0.55], h = s => at(s, 2);
        for (let i = 0; i + 1 < rows.length; i++) if (rows[i + 1][0] - rows[i][0] > 0.4) k.rake("plain", trimTone, a, b, rows[i][0], rows[i][2], rows[i + 1][0], rows[i + 1][2], 0.35, 1.3);
        const floor = Math.max(k.ground(...P(1)), k.ground(...P(L - 1)), k.ground(...P(L / 2))) + 1.5;
        k.along("plain", "#a9a294", a, b, 0, L, -0.6, 0, FOOT, floor);
        if (L < 3) return;
        const n = Math.max(1, Math.round((L - 1.2) / 8)), s0 = 0.6, s1 = L - 0.6, way = Math.floor(n / 2), step = (s1 - s0) / n;
        for (let i = 0; i <= n; i++) { const s = s0 + step * i, p = P(s); if (h(s) - floor > 4) k.box("plain", trimTone, p[0] - 0.3, p[1] - 0.3, p[0] + 0.3, p[1] + 0.3, floor, h(s) - 1); }
        for (let i = 0; i < n; i++) if (step > 2 && !(L > 14 && i === way)) for (const z of [0.5, 2.6]) k.along("plain", trimTone, a, b, s0 + step * i + 0.3, s0 + step * (i + 1) - 0.3, -0.65, -0.45, floor + z, floor + z + 0.22);
      }
      function floors(high, skip = null) {
        // A church has tall windows, in one tier or two, where a school has floors of them.
        const church = mark.kind === "worship" && look !== LOOKS.modern && look !== LOOKS.plain && high > 17;
        const n = Math.max(1, Math.min(church ? 2 : 4, Math.round((high - 1.5) / (church ? 24 : 11.5)))), storey = (high - 2) / n, m = Math.max(1, Math.round(L / 9.5));
        for (let f = 0; f < n; f++) for (let i = 0; i < m; i++) {
          const s = (L * (i + 0.5)) / m;
          if (skip && f === 0 && Math.abs(s - skip) < 6) continue;
          put(church ? look.win : look.hall, s, g + 2.6 + storey * f, Math.min(4.2, (L / m) * 0.5), Math.min(church ? 15 : 7.4, storey * 0.6), 0.55);
        }
      }
      /**
       * The walls of a school, whose floors are taller than a house's and whose windows come by the classroom. mark.windows:
       * "banks" of sash between brick piers, or a "single" one every few feet; a "ribbon" from end to end; a "curtain", a ribbon over panels of mark.panel;
       * "fins", a ribbon behind upright fins. The short ends of the last three are blank, as they mostly are.
       */
      function classrooms(high, skip = null) {
        const kind = mark.windows, sashes = kind === "banks" || kind === "single", tall = sashes ? 13.4 : 12.4, n = Math.max(1, sashes ? Math.floor((high + 1.5) / tall) : Math.round(high / tall - 0.15)), H = Math.min(tall, (high - 0.8) / n), spare = Math.max(0, high - n * H), foot = g + Math.min(4.5, spare * 0.55);
        if (sashes) {
          const m = Math.max(1, Math.round(L / (kind === "single" ? 9.4 : 27))), bay = L / m;
          for (let f = 0; f < n; f++) for (let i = 0; i < m; i++) {
            const q = Math.max(1, Math.min(6, Math.floor((bay - 6) / 3.8))), c = bay * (i + 0.5), z = foot + H * f + 3.2, h = H * 0.6;
            if (L < 6 || (skip !== null && f === 0 && Math.abs(c - skip) < (q * 3.6) / 2 + 5)) continue;
            let seen = 0;
            for (let j = 0; j < q; j++) seen += put("sash", c + (j - (q - 1) / 2) * 3.6, z, 3.5, h, 0.7);
            if (seen === q) k.along("plain", trimTone, a, b, c - q * 1.8 - 0.4, c + q * 1.8 + 0.4, -0.05, 0.3, z - 0.6, z);
          }
          if (gable && highest - eave > 9) for (const j of [-1, 0, 1]) put("sash", peak() + j * 4.4, Math.max(eave, foot + H * n) + 1.6, 3.5, Math.min(7.4, (highest - eave) * 0.5), 0.6);
          if (L > 6 && spare > 3 && highest - eave < 1) k.along("plain", trimTone, a, b, 0, L, -0.05, 0.35, foot + H * n - 0.4, foot + H * n + 0.5);
          return;
        }
        if (L < 8 || (!front && L < Math.min(34, longest * 0.25))) return;
        const m = Math.max(1, Math.round(L / 30)), bay = L / m, q = Math.max(1, Math.floor((bay - 2.4) / 4.3)), w = (bay - 2.4) / q;
        for (let f = 0; f < n; f++) for (let i = 0; i < m; i++) {
          const z = foot + H * f + (kind === "ribbon" ? 3.4 : 2.8), h = H * (kind === "ribbon" ? 0.5 : 0.62), s0 = bay * i + 1.2;
          let from = null;
          for (let j = 0; j < q; j++) {
            const s = s0 + w * (j + 0.5), on = !(skip !== null && f === 0 && Math.abs(s - skip) < 7) && put("strip", s, z, w - 0.06, h, 0.75);
            if (on) from ??= s - w / 2;
            if (from !== null && (!on || j === q - 1)) {
              const to = on ? s + w / 2 : s - w / 2;
              if (kind === "ribbon") k.along("plain", trimTone, a, b, from - 0.2, to + 0.2, -0.05, 0.3, z - 0.5, z);
              else if (mark.panel) k.along("plain", mark.panel, a, b, from - 0.2, to + 0.2, -0.05, 0.14, z - 3, z);
              from = null;
            }
          }
        }
        if (kind === "fins") for (let i = 0, c = Math.max(2, Math.round(L / 9)); i <= c; i++) {
          const s = Math.min(L - 0.5, Math.max(0.5, (L * i) / c));
          if (skip === null || Math.abs(s - skip) > 5) k.along("plain", trimTone, a, b, s - 0.45, s + 0.45, -0.05, 2, FOOT, top(s) - 0.4);
        }
      }
      /** An open parking garage: a band of concrete at each deck, the dark between them, and piers of mark.panel in front. */
      function decks() {
        const n = Math.max(1, Math.round((main - g) / 10.6)), h = (main - g) / n, m = Math.max(1, Math.round(L / 29));
        for (let f = 0; f < n; f++) {
          k.along("plain", "#24282b", a, b, 0.6, L - 0.6, 0, 0.12, g + h * f + (f ? 0 : 0.4), g + h * (f + 1) - 3.7);
          k.along(skin, wallTone, a, b, 0, L, 0, 0.75, g + h * (f + 1) - 3.7, g + h * (f + 1));
        }
        for (let i = 0; i <= m; i++) {
          const s = Math.min(L - 1.6, Math.max(1.6, (L * i) / m));
          k.along("brick", mark.panel || trimTone, a, b, s - 1.6, s + 1.6, 0, 1.7, FOOT, g + h * (n - 0.35) - 3.7);
        }
      }
      function peak() {
        let s = 0;
        for (const r of rows) if (r[2] > top(s) + 0.01) s = r[0];
        return s;
      }
      function entry() {
        if (mark.portico) porch(+mark.portico);
        const c = gable ? peak() : mid, w = Math.min(8.4, Math.max(5.4, L * 0.24)), h = Math.min(w * 1.7, (eave - g) * 0.7 + 3);
        if (put(look.door, c, g + 0.4, w, h, 0.4) && mark.door) k.along("plain", mark.door, a, b, c - w * 0.33, c + w * 0.33, 0, 0.35, g + 0.4, g + 0.4 + h * 0.7);
        for (let i = 0; i < 3; i++) k.along("plain", "#b9b2a4", a, b, c - w * 0.7 - 0.7 * i, c + w * 0.7 + 0.7 * i, 0, 1.4 + 1.1 * (2 - i), FOOT, g + 0.4 - 0.55 * i);
        if (mark.windows) return classrooms(most - g, c);
        if (mark.kind !== "worship" || look === LOOKS.plain) return floors((mark.kind === "worship" ? eave : main) - g, c);
        if (look === LOOKS.modern) {
          for (const s of [c - w * 1.6, c + w * 1.6]) put("strip", s, g + 1.5, 3.4, Math.min(16, eave - g - 4));
          if (mark.star) k.picture("star", a, b, c, g + h + 3, 5, 5);
          return;
        }
        const big = Math.min(0.45 * L, 16), z = g + h + 2.6;
        if (look.rose && highest - z > 12) put("rose", c, z, Math.min(big, highest - z - 4, 13), Math.min(big, highest - z - 4, 13), 0.98);
        else if (highest - z > 9) put(look.great, c, z, big, Math.min(big * 1.5, highest - z - 3), 0.4);
        for (const s of [c - w / 2 - big / 2 - 1.5, c + w / 2 + big / 2 + 1.5]) put(look.win, s, g + 4, 3.2, Math.min(12, (eave - g) * 0.6));
      }
      /** A columned front: n columns under a pediment, before the middle of the wall. */
      function porch(n) {
        const wide = Math.min(L * 0.92, Math.max(24, (eave - g) * 1.3)), deep = 9, c = mid, z1 = g + Math.min((eave - g) * 0.86, 27), r0 = Math.min(1.5, (z1 - g) / 17);
        const e = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], P = (s, o) => [a[0] + e[0] * s + e[1] * o, a[1] + e[1] * s - e[0] * o], h = wide * 0.2, zp = z1 + 3.4;
        k.along("plain", "#c4bca9", a, b, c - wide / 2 - 0.6, c + wide / 2 + 0.6, 0, deep + 0.8, FOOT, g + 1);
        for (let i = 0; i < 3; i++) k.along("plain", "#bdb5a3", a, b, c - wide / 2 + 1, c + wide / 2 - 1, deep + 0.8, deep + 1.9 + i, FOOT, g + 0.6 - i * 0.5);
        for (let i = 0; i < n; i++) k.column(trimTone, ...P(c - wide / 2 + r0 * 1.4 + ((wide - r0 * 2.8) * i) / (n - 1), deep - r0 * 1.4), r0, g + 1, z1);
        k.along("plain", trimTone, a, b, c - wide / 2, c + wide / 2, 0, deep, z1, z1 + 2.6);
        k.along("plain", trimTone, a, b, c - wide / 2 - 0.8, c + wide / 2 + 0.8, 0, deep + 0.8, z1 + 2.6, z1 + 3.4);
        const A = P(c - wide / 2, deep), B = P(c + wide / 2, deep), M = P(c, deep), M0 = P(c, 0), A0 = P(c - wide / 2, 0), B0 = P(c + wide / 2, 0);
        k.pediment("plain", trimTone, trimTone, A, B, zp, h, 0.9);
        k.face("slate", roofTone, [[...B, zp], [...B0, zp], [...M0, zp + h], [...M, zp + h]]);
        k.face("slate", roofTone, [[...A0, zp], [...A, zp], [...M, zp + h], [...M0, zp + h]]);
      }
      /** A wall that rises over a lower roof: a clerestory, the end of a higher roof, or the side of a broad tower. */
      function inner() {
        const foot = Math.max(low(1), low(mid), low(L - 1)), rises = Math.min(top(1), top(mid), top(L - 1)) - foot;
        if (cheek) { // a row of small windows under the roof of a dormer that looks along the building's short side
          const up = Math.max(rises, gable ? highest - foot - 3 : 0), n = gable ? 3 : Math.floor((L - 1.5) / 4.2);
          if (L > 7 && up > 2.8 && L > Math.min(16, 6 + up)) for (let i = 0; i < n; i++) put("sash", (gable ? peak() : mid) + (i - (n - 1) / 2) * 4.2, foot + 1, 3, Math.min(4.6, up - 1.4), 0.3);
          return;
        }
        if (L < 6 || (rises < 6.5 && !gable)) return;
        if (mark.windows) { // the upper floors of a wing, or a gym's high windows
          if (L < 14 || rises < 7) return;
          const banks = mark.windows === "banks" || mark.windows === "single", h = Math.min(rises * 0.6, 7.6, rises >= 11 ? 7.6 : 5), n = Math.max(1, Math.round(L / (banks ? 9 : 4.3))), w = banks ? 3.8 : L / n;
          const tiers = Math.max(1, Math.floor((rises + 2) / 13)), step = rises / tiers;
          for (let f = 0; f < tiers; f++) for (let i = 0; i < n; i++) put(banks ? "sash" : "strip", (L * (i + 0.5)) / n, foot + step * f + (step - h) * 0.5, w - 0.06, h, 0.7);
          return;
        }
        if (gable && steep && highest - foot > 16) { // a gable over a porch or an aisle has the great window
          const w = Math.min(0.36 * L, 15), h = Math.min(w * (look.rose ? 1.25 : 1.5), highest - foot - 8);
          put(look.great, peak(), foot + 2.4, w, h, 0.5);
          return;
        }
        const n = Math.max(1, Math.round(L / 9)), h = Math.min(rises * 0.6, 14);
        for (let i = 0; i < n; i++) put(steep || mark.kind === "worship" ? look.win : look.hall, (L * (i + 0.5)) / n, foot + (rises - h) * 0.45, Math.min(3.6, (L / n) * 0.45), h, 0.5);
        if (highest > mark.top - 1 && mark.tower === "battlements" && highest - eave < 1.5) {
          const m = Math.max(2, Math.round(L / 4.6));
          for (let i = 0; i < m; i++) k.along(skin, wallTone, a, b, (L * (i + 0.2)) / m, (L * (i + 0.8)) / m, -0.8, 0.25, eave, eave + 2.4);
        }
      }
    }

    /**
     * What makes a Boston and Albany station: a roof that reaches far out over its walls, on timber brackets, or on posts
     * where it reaches farthest; canopies along the platform; stone chimneys.
     */
    function station() {
      const timber = "#a48a69", board = "#c3ad8b", lines = mark.rims.map(line), stands = mark.runs.filter(r => r[4]).map(line);
      for (const ring of mark.faces) { // the boarding under the eaves
        const pts = [];
        for (let i = 0; i < ring.length; i += 3) pts.unshift([ring[i] / 10, ring[i + 1] / 10, ring[i + 2] / 10 - 0.6]);
        k.face("plain", timber, pts);
      }
      for (const {a, b, rows} of lines) for (let i = 0; i + 1 < rows.length; i++) if (rows[i + 1][0] - rows[i][0] > 0.4) k.rake("plain", board, a, b, rows[i][0], rows[i][1], rows[i + 1][0], rows[i + 1][1], 0.3, 0.9);
      const DEEP = 8.6;
      for (const {a, b, rows, l, e} of stands) {
        const n = Math.max(1, Math.round((l - 2) / 9.5));
        if (l > 5) for (let i = 0; i <= n; i++) {
          const s = 1 + ((l - 2) * i) / n, p = [a[0] + e[0] * s, a[1] + e[1] * s], out = [e[1], -e[0]], hit = reach(p, out);
          if (!hit || hit.d < 2.2 || hit.d > DEEP) continue;
          const z = height(rows, s), q = [p[0] + out[0] * (hit.d - 0.9), p[1] + out[1] * (hit.d - 0.9)];
          k.beam("plain", timber, [...p, z - 1], [...q, hit.z - 0.9], 0.55);
          k.beam("plain", timber, [...p, Math.min(z, hit.z) - 4.6], [...q, hit.z - 1], 0.6);
        }
      }
      for (const {a, b, rows, l, e} of lines) {
        if (l < 6) continue;
        const n = Math.max(1, Math.round((l - 3) / 13));
        for (let i = 0; i < n + 1; i++) {
          const s = 1.5 + ((l - 3) * i) / n, p = [a[0] + e[0] * s - e[1] * 1.4, a[1] + e[1] * s + e[0] * 1.4], z = height(rows, s);
          if (Math.min(...stands.map(w => apart(p, w))) > DEEP - 1.4) post(p, e, z - 0.5, [1, -1].filter(d => s + d * 5 > 0 && s + d * 5 < l), 3.6);
        }
      }
      for (const c of mark.canopies) canopy(...c.map(v => v / 10));
      for (const [u, v, w, top] of mark.chimneys.map(c => c.map(x => x / 10))) {
        k.box(skin, wallTone, u - w / 2, v - w / 2, u + w / 2, v + w / 2, top - 16, top - 0.7);
        k.box("plain", trimTone, u - w / 2 - 0.3, v - w / 2 - 0.3, u + w / 2 + 0.3, v + w / 2 + 0.3, top - 0.7, top);
      }

      function line(run) {
        const a = [run[0] / 10, run[1] / 10], b = [run[2] / 10, run[3] / 10], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, rows = [];
        for (let i = 6; i < run.length; i += 3) rows.push([run[i] / 10, run[i + 2] / 10]);
        return {a, b, rows, l, e: [(b[0] - a[0]) / l, (b[1] - a[1]) / l]};
      }
      function height(rows, s) {
        let i = 1;
        while (i < rows.length - 1 && rows[i][0] < s) i++;
        const [p, q] = [rows[i - 1], rows[i]], t = q[0] - p[0] < 0.05 ? 1 : Math.max(0, Math.min(1, (s - p[0]) / (q[0] - p[0])));
        return p[1] + (q[1] - p[1]) * t;
      }
      /** How far the roof reaches out from a point, and how high its edge is there. */
      function reach(p, out) {
        let best = null;
        for (const {a, l, e, rows} of lines) {
          const det = e[0] * out[1] - e[1] * out[0], x = p[0] - a[0], y = p[1] - a[1];
          if (Math.abs(det) < 0.2) continue;
          const s = (x * out[1] - y * out[0]) / det, d = (x * e[1] - y * e[0]) / det;
          if (s > -0.5 && s < l + 0.5 && d > 0 && (!best || d < best.d)) best = {d, z: height(rows, s)};
        }
        return best;
      }
      function apart(p, {a, e, l}) {
        const s = Math.max(0, Math.min(l, (p[0] - a[0]) * e[0] + (p[1] - a[1]) * e[1]));
        return Math.hypot(p[0] - a[0] - e[0] * s, p[1] - a[1] - e[1] * s);
      }
      /** A post up to z, with braces along e. */
      function post(p, e, z, braces, long) {
        const foot = k.ground(...p) - 0.5;
        if (z - foot < 5) return;
        k.box("plain", board, p[0] - 0.45, p[1] - 0.45, p[0] + 0.45, p[1] + 0.45, foot, z);
        for (const d of braces) k.beam("plain", board, [...p, z - long], [p[0] + e[0] * d * long, p[1] + e[1] * d * long, z - 0.1], 0.5);
      }
      /** A gabled roof over a platform on one row of posts, or, with nothing to its left, a roof that leans on the wall there. */
      function canopy(u0, v0, u1, v1, ridge, edge, left, right) {
        const l = Math.hypot(u1 - u0, v1 - v0), e = [(u1 - u0) / l, (v1 - v0) / l], P = (s, o, z) => [u0 + e[0] * s + e[1] * o, v0 + e[1] * s - e[0] * o, z], hip = Math.min(right, l / 3) * 0.8;
        const slope = (mat, tone, dz, turn) => {
          const quads = [[P(0, right, edge), P(l, right, edge), P(l - hip, 0, ridge), P(hip, 0, ridge)], [P(0, -left, edge), P(0, right, edge), P(hip, 0, ridge)], [P(l, right, edge), P(l, -left, edge), P(l - hip, 0, ridge)]];
          if (left) quads.push([P(l, -left, edge), P(0, -left, edge), P(hip, 0, ridge), P(l - hip, 0, ridge)]);
          for (const q of quads) { const f = q.map(([x, y, z]) => [x, y, z + dz]); k.face(mat, tone, turn ? f.reverse() : f); }
        };
        slope("slate", roofTone, 0, false);
        slope("plain", timber, -0.45, true);
        const rim = left ? [P(0, right, edge), P(l, right, edge), P(l, -left, edge), P(0, -left, edge)] : [P(0, 0, edge), P(0, right, edge), P(l, right, edge), P(l, 0, edge)];
        rim.forEach((p, i) => { const q = rim[(i + 1) % rim.length]; if (left || i < 3) k.along("plain", board, p, q, 0, Math.hypot(q[0] - p[0], q[1] - p[1]), -0.1, 0.25, edge - 0.8, edge + 0.1); });
        const n = Math.max(1, Math.round((l - 5) / (left ? 14 : 9)));
        for (let i = 0; i <= n; i++) {
          const s = 2.5 + ((l - 5) * i) / n, p = P(s, 0, 0).slice(0, 2);
          if (left) {
            post(p, e, ridge - 1.2, [1, -1], 3);
            for (const o of [right - 0.8, 0.8 - left]) k.beam("plain", board, [...p, edge - 3.4], P(s, o, edge - 0.5), 0.5);
          } else k.beam("plain", timber, [...p, edge - 3.6], P(s, right - 0.8, edge - 0.5), 0.6);
        }
      }
    }

    function deck(ring) {
      const pts = [];
      for (let i = 0; i < ring.length; i += 2) pts.push([ring[i] / 10, ring[i + 1] / 10]);
      const z = Math.max(...pts.map(p => k.ground(...p))) + 1.45;
      k.face("plain", "#b9b2a2", pts.map(p => [...p, z]));
    }

    /** A steeple or cupola of measured place, width and height, in the form on record. */
    function tower([u, v, w, shaft, top], form) {
      const r = w / 2, sides = (q, x = u, y = v) => [[[x + q, y - q], [x + q, y + q]], [[x + q, y + q], [x - q, y + q]], [[x - q, y + q], [x - q, y - q]], [[x - q, y - q], [x + q, y - q]]];
      const bells = form === "belfry" || form === "white belfry", timber = wood || bells, stoneTop = form === "stone spire", white = wood ? wallTone : "#f1eee6", over = top - shaft;
      if (form === "needle") { // Trinity Chapel, Boston College: a tapering shaft of pale stone under a thin white spike
        const mat = "stucco", tone = "#f3e6c9", foot = k.ground(u, v) - 1;
        k.prism(mat, tone, u, v, r * 1.75, foot, shaft, 4, r * 1.2);
        for (const [a, b] of sides(r * 0.86)) k.row("strip", a, b, r * 0.86, r * 0.86, 1, shaft - 9, r * 0.5, 7, 0.4);
        k.prism("plain", "#f4f4f0", u, v, r * 0.42, shaft, top, 8, 0.12);
        k.prism("plain", "#d8b45a", u, v, 0.6, top, top + 1, 8);
        k.box("plain", "#d8b45a", u - 0.12, v - 0.12, u + 0.12, v + 0.12, top + 1, top + 5);
        k.box("plain", "#d8b45a", u - 0.12, v - 1.2, u + 0.12, v + 1.2, top + 3.2, top + 3.5);
        return;
      }
      if (bells) {
        // A wooden steeple on the ridge: a square stage, an open bell stage, and a small dome or a spire.
        const z0 = Math.max(shaft - 14, mark.top - 6), z1 = shaft, q = r * 0.78;
        k.box(wood ? skin : "boards", white, u - r, v - r, u + r, v + r, Math.min(z0, peakZ) - 12, z1); // it starts inside the roof
        k.box("plain", trimTone, u - r - 0.7, v - r - 0.7, u + r + 0.7, v + r + 0.7, z1 - 1, z1);
        const bell = z1 + Math.max(5, Math.min(over * 0.4, w * 1.1));
        k.box("plain", white, u - q, v - q, u + q, v + q, z1, bell);
        for (const [a, b] of sides(q)) k.picture("opening", a, b, q, z1 + 0.8, q * 1.05, (bell - z1) * 0.78, 0.12);
        k.box("plain", trimTone, u - q - 0.6, v - q - 0.6, u + q + 0.6, v + q + 0.6, bell - 0.8, bell + 0.2);
        if (top - bell > 2.2 * q) k.prism(...(form === "belfry" ? ["slate", "#7b828a"] : ["plain", "#f1eee6"]), u, v, q * 1.2, bell + 0.2, top, 8, 0);
        else {
          k.dome("plain", "#8fa59a", u, v, q * 0.95, bell + 0.2, Math.max(2, (top - bell) * 0.6), 12);
          k.prism("plain", "#c9b36a", u, v, 0.25, bell + (top - bell) * 0.55, top, 6, 0);
        }
        return;
      }
      k.walls(skin, wallTone, k.rect(u - r, v - r, u + r, v + r), FOOT, shaft);
      k.face("flat", "#8f918f", k.rect(u - r, v - r, u + r, v + r).map(p => [...p, shaft - 0.05]));
      const bellH = Math.min(17, Math.max(7, shaft * 0.2)), arch = look === LOOKS.gothic || look === LOOKS.tudor ? "lancet" : look === LOOKS.modern ? "louver" : "round";
      for (const [a, b] of sides(r)) {
        const n = w > 13 ? 2 : 1, ww = Math.min(4.6, (w / n) * 0.42);
        k.row(arch, a, b, w / (2 * n) + (n > 1 ? w * 0.02 : 0), w - w / (2 * n) - (n > 1 ? w * 0.02 : 0), n, shaft - bellH - 3.2, ww, bellH);
        for (let z = 9; z + 9 < shaft - bellH - 5; z += Math.max(15, shaft * 0.2)) k.picture(arch, a, b, r, z, Math.min(3, w * 0.2), 7.5);
        for (const z of [shaft - bellH - 4.6, shaft - 1.1]) k.along("plain", trimTone, a, b, -0.4, w + 0.4, -0.1, 0.5, z, z + 0.8);
        if (look.buttress && !timber && w > 11) for (const s of [0.9, w - 0.9]) {
          k.along(skin, wallTone, a, b, s - 1.1, s + 1.1, 0, 1.9, FOOT, shaft * 0.5);
          k.along(skin, wallTone, a, b, s - 1, s + 1, 0, 1, shaft * 0.5, shaft * 0.86);
        }
      }
      const corners = f => [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([x, y]) => f(u + x * (r - 0.9), v + y * (r - 0.9)));
      if (form === "battlements") {
        for (const [a, b] of sides(r)) {
          k.along(skin, wallTone, a, b, 0, w, -0.8, 0.25, shaft - 0.2, shaft + 1.8);
          const n = Math.max(2, Math.round(w / 4.6));
          for (let i = 0; i < n; i++) k.along(skin, wallTone, a, b, (w * (i + 0.2)) / n, (w * (i + 0.8)) / n, -0.8, 0.25, shaft + 1.8, shaft + 4);
        }
        corners((x, y) => (k.prism("plain", trimTone, x, y, 1.3, shaft, shaft + 5, 4), k.prism("plain", trimTone, x, y, 1.4, shaft + 5, Math.max(shaft + 9, Math.min(top, shaft + 14)), 4, 0)));
      } else if (form === "flat") {
        for (const [a, b] of sides(r)) k.along("plain", trimTone, a, b, -0.7, w + 0.7, -0.8, 0.8, shaft - 0.3, shaft + 1.5);
        if (wood && over > 3) corners((x, y) => k.prism("plain", trimTone, x, y, 0.6, shaft + 1.5, top, 4, 0));
      }
      else if (form === "dome") k.dome("plain", "#8fa59a", u, v, r * 0.95, shaft, over * 0.8, 16);
      else { // a spire, or a low pyramid
        const mat = stoneTop ? skin : mark.spire ? "plain" : "slate", c = stoneTop ? wallTone : mark.spire || "#7b828a";
        for (const [a, b] of sides(r)) k.along("plain", trimTone, a, b, -0.7, w + 0.7, -0.5, 0.7, shaft - 0.4, shaft + 0.6);
        if (over < 1.1 * w) k.prism(mat, c, u, v, (r + 0.7) * Math.SQRT2, shaft + 0.6, top, 4, 0);
        else {
          k.prism(mat, c, u, v, r * 1.02, shaft + 0.6, top, 8, 0);
          corners((x, y) => (k.prism(skin, wallTone, x, y, 1.5, shaft, shaft + over * 0.1, 4), k.prism(mat, c, x, y, 1.6, shaft + over * 0.1, shaft + over * 0.24, 4, 0)));
          k.prism("plain", "#c9b36a", u, v, 0.2, top - 1, top + 3.5, 6, 0);
        }
      }
    }
  };
}

const deg = d => (d * Math.PI) / 180;
const FORM = "https://npgallery.nps.gov/GetAsset/";
/** By MassGIS parcel id. */
const HAND = {
  F_735080_2948099: {name: "Newton City Hall and War Memorial", origin: [-100, 110], turn: deg(-3.7), level: 102, foot: -2.5, build: cityHall,
    source: "National Register form", url: FORM + "783b09e3-880d-4fae-b3aa-de31f1ce78ed"},
};

const table = new Map();
/** Add buildings measured face by face, by structure row; build(mark) gives the function that puts one together. */
export function addMarks(marks, build) {
  for (const m of marks) {
    const mark = {...m, origin: m.at.map(v => v / 10), turn: m.turn, level: m.ground / 10, foot: 0, top: m.top, source: m.source, url: m.url, build: build(m)};
    for (const row of m.rows || [m.row]) table.set(row, mark);
  }
  return table;
}
/** Take in data/newton/walk/fronts/landmarks.json.gz. */
export const setLandmarks = json => addMarks(json.landmarks, measured);

/** The landmark a structure is, or is a part of (its parts are numbered row + STEP, + 2 STEP), or null. */
export const landmarkOf = (row, loc, main = true) => (main && HAND[loc]) || table.get(row) || table.get(row % STEP) || null;

export function landmarkMeshes(THREE, mark, materials, record, land = null) {
  const group = new THREE.Group(), k = kit(THREE, mark, land);
  mark.build(k);
  group.name = mark.name;
  for (const {mat, geometry, name} of k.finish(mark.name)) {
    const mesh = new THREE.Mesh(geometry, materials[mat]);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData = {kind: "structures", source: "MassGIS", starts: [0], records: [record], illustration: "window panes, moldings and colors of a landmark, on parts of measured size"};
    group.add(mesh);
  }
  const letters = letteringMesh(THREE, k.labels); // names on a commercial building
  if (letters) group.add(letters);
  return group;
}
