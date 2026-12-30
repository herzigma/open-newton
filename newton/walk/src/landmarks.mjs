// Landmarks: the buildings people know Newton by, each put together from its own parts instead of the general rules.
//
// Place, size and height of every part are measured: the MassGIS outline and the roof returns of the 2021 USGS LiDAR
// survey. What a part is (a portico, a balustrade, a clock) and what it is made of come from the published source named
// with each building. Window panes, moldings and the exact place of a window on its wall are illustration.
//
// Interface: landmarkOf(loc) -> {name, source, build(kit)} or null; landmarkMeshes(THREE, mark, materials, record) -> Group
import {kit} from "./landmark-kit.mjs";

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

const deg = d => (d * Math.PI) / 180;
const FORM = "https://npgallery.nps.gov/GetAsset/";
/** By MassGIS parcel id. */
const HAND = {
  F_735080_2948099: {name: "Newton City Hall and War Memorial", origin: [-100, 110], turn: deg(-3.7), level: 102, foot: -2.5, build: cityHall,
    source: "National Register form", url: FORM + "783b09e3-880d-4fae-b3aa-de31f1ce78ed"},
};

export const landmarkOf = (loc, main = true) => (main && HAND[loc]) || null;

export function landmarkMeshes(THREE, mark, materials, record) {
  const group = new THREE.Group(), k = kit(THREE, mark);
  mark.build(k);
  group.name = mark.name;
  for (const {mat, geometry, name} of k.finish(mark.name)) {
    const mesh = new THREE.Mesh(geometry, materials[mat]);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData = {kind: "structures", source: "MassGIS", starts: [0], records: [record], illustration: "window panes, moldings and colors of a landmark, on parts of measured size"};
    group.add(mesh);
  }
  return group;
}
