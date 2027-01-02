"""Put the Mass Pike, the train lines and every bridge at their measured heights.

    python -m newton_walk.grades            # write the file (needs the build libraries and sources)
    python -m newton_walk.grades --check    # check the committed file; standard library only

The Walk's ground is a 125 ft grid averaged over 90 ft each way, which smooths a cut or an embankment away. Around the
railroads, the highways and the bridges this file gives it a post every 12.5 ft instead, read from the same USGS
bare-earth raster at 10 ft. The raster is measured with the bridges taken off, so under a deck it already holds the road,
track or river below.

cells   125 ft squares of fine ground. Within a road's pavement or a track's ballast a post takes the height of that road
        or track along its middle, so neither is tilted by the wall beside it, and the ground eases from there to the raster's
        over the next 30 ft. The squares fade into the coarse grid.
decks   bridge decks measured from the LiDAR (newton_lidar.decks), as a second surface over the ground: the outline, the
        heights on the same posts, and the part that is carriageway.
tracks  the MBTA line shapes with a height at every point.
over    buildings that stand over the Pike or a track: [row, the ground they stand on, outline].
abutments  walls under the bridges along the road below: [x, y, foot, top, ...]. Where the bank stands is measured; that a wall
        holds it there is illustration.
walls   retaining walls beside the highways and tracks: [x, y, foot, top, ...] every 10 ft, the high ground on the left.
        Their place and height are read from the raster. That a slope is a wall and not a bank is judged from its steepness.

Derived in part from OpenStreetMap (which way is a bridge, and where the highways run), so offered under the ODbL.
"""
import argparse
import csv
import json
import math

from newton_streets import CITY_CREDIT, CITY_OUT, OSM_NOTICE, OSM_OUT, ROOT, common
from newton_walk import OUT, SCHEMA, beyond, bridges

GRADES, DECKS = OUT / "ground/grades.json.gz", ROOT / "data/newton/lidar-decks.json.gz"
RASTER, TERRAIN = ROOT / "sources/newton/terrain/dem.f32", ROOT / "data/newton/layers/terrain.json"
SHAPES = ROOT / "data/newton/layers/service-shapes.json"
# Echo Bridge, seven granite arches. Spans and radii: the engineer's report on the Sudbury River conduit, copied in the
# National Register form, https://npgallery.nps.gov/GetAsset/353ae508-cc51-4caa-a5fb-bfc52f5e142a, which also puts the
# crown 51 ft over the water. Each arch's middle, in feet from the bridge's own (west is positive), is fitted to the
# measured banks and to Ellis Street; the crowns of the small ones are level with the great one in the form's photographs.
ARCHES, ECHO = ROOT / "data/newton/echo-bridge.csv", (-4941, -8091)
FT = 3937 / 1200
CELL, POST, N = 125, 12.5, 10               # ft: coarse grid, fine posts; posts to a coarse side
NEAR_LINE, NEAR_DECK, NEAR_WATER = 230, 190, 100    # ft of fine ground beside a line, a deck and a shore
FADE = 75                                   # ft over which the fine ground eases into the coarse grid at its rim
EASE = 30.0                                 # ft beside a road over which the ground eases from its height to the raster's
RAIL_HALF, STEP = 14.0, 10.0                # ft: half a two-track bed; between readings along a line
FAST = {"motorway", "motorway_link", "trunk", "trunk_link"}
STREET = {"primary", "secondary", "tertiary", "residential", "unclassified", "living_street"}
WIDE = {"motorway": 52, "motorway_link": 26, "trunk": 44, "trunk_link": 24, "primary": 40, "secondary": 36, "tertiary": 32}
SLAB = 8                                    # ft a deck is carried on over the bank at each end


# ---------- readings ----------
class Wall:
    """A retaining wall: where it stands, and the ground at its foot and behind its top, every 10 ft."""

    def __init__(self, x, y, low, high, left):
        import numpy as np
        import shapely
        if not left:                            # the high ground is kept on the left
            x, y, low, high = x[::-1], y[::-1], low[::-1], high[::-1]
        self.x, self.y, self.low, self.high = x, y, low, high
        self.geom = shapely.LineString(np.column_stack([x, y]))
        self.s = np.r_[0, np.cumsum(np.hypot(np.diff(x), np.diff(y)))]

    def beside(self, x, y, pts):
        """(distance behind the face, foot, top) at points."""
        import numpy as np
        import shapely
        s = np.clip(shapely.line_locate_point(self.geom, pts), 0, self.s[-1])
        k = np.clip(np.searchsorted(self.s, s, "right") - 1, 0, len(self.s) - 2)
        dx, dy = self.x[k + 1] - self.x[k], self.y[k + 1] - self.y[k]
        n = np.hypot(dx, dy) + 1e-9
        off = (dx * (y - self.y[k]) - dy * (x - self.x[k])) / n
        return off, np.interp(s, self.s, self.low), np.interp(s, self.s, self.high)


def find_walls(ground, lines, others, blocked):
    """The retaining walls beside highways and tracks. At each reading along a line the raster is read outward to each
    side, as far as the next road or track. A climb or drop of 5.5 ft or more that is steeper than a bank can stand is a
    wall. The raster smears a wall over 10 to 20 ft; the wall is put in the middle of that."""
    import numpy as np
    import shapely
    tree, out, reach = shapely.STRtree([ln.geom for ln in others]), [], np.arange(0, 112, 2.0)
    taken = []
    for line in lines:
        for side in (1, -1):
            found = [None] * len(line.s)
            nx, ny = line.nx * side, line.ny * side
            o = np.arange(max(8.0, line.half - 4), 110, 2.0)
            z = ground.at(line.x[:, None] + nx[:, None] * o, line.y[:, None] + ny[:, None] * o)
            rays = shapely.linestrings(np.stack([np.column_stack([line.x + nx * 12, line.y + ny * 12]),
                                                 np.column_stack([line.x + nx * 110, line.y + ny * 110])], axis=1))
            stop = np.full(len(line.s), 110.0)
            for r, k in zip(*tree.query(rays, predicate="intersects")):
                if others[k] is line:
                    continue
                hit = shapely.distance(rays[r].intersection(others[k].geom), shapely.Point(line.x[r], line.y[r]))
                stop[r] = min(stop[r], max(10.0, hit - others[k].half + 2))
            for i in range(len(line.s)):
                g = (z[i, 6:] - z[i, :-6]) / 12     # rise over 12 ft, at o[3:-3]
                steep = np.nonzero((np.abs(g) > 0.45) & (o[3:-3] < stop[i]))[0]
                if not len(steep):
                    continue
                a = b = steep[0]
                sign = np.sign(g[a])
                while b + 1 < len(g) and g[b + 1] * sign > 0.35:
                    b += 1
                lo, hi = max(0, a + 1), min(len(o) - 1, b + 5)
                rise, wide = z[i, hi] - z[i, lo], o[hi] - o[lo]
                if abs(rise) < 5 or abs(rise) / wide < 0.55:
                    continue
                # The middle is where the raster crosses half way up.
                half = (z[i, hi] + z[i, lo]) / 2
                m = lo + int(np.argmin(np.abs(z[i, lo:hi + 1] - half)))
                found[i] = (o[m], z[i, lo], z[i, hi])
            run = []
            for i in range(len(line.s) + 1):
                f = found[i] if i < len(line.s) else None
                ok = f and not blocked(line.x[i] + nx[i] * f[0], line.y[i] + ny[i] * f[0])
                if ok and run and (i - run[-1][0] > 7 or abs(f[0] - run[-1][1][0]) > 9 or np.sign(f[2] - f[1]) != np.sign(run[-1][1][2] - run[-1][1][1])):
                    out.append((line, side, run))
                    run = []
                if ok:
                    run.append((i, f))
                elif i == len(line.s) and run:
                    out.append((line, side, run))
    walls = []
    for line, side, run in sorted(out, key=lambda r: -len(r[2])):
        if len(run) < 4:
            continue
        i = np.arange(run[0][0], run[-1][0] + 1)
        at = np.array([r[0] for r in run])
        off, a, b = (smooth(running(np.interp(i, at, [r[1][k] for r in run]), 3), w) for k, w in ((0, 1), (1, 3), (2, 3)))
        # The face stands at the front of the smear, so that the ground's own step falls behind it.
        climbs = b.mean() > a.mean()
        ahead = np.full(len(i), 3.5)
        if climbs:                              # further forward where another road runs right behind the top
            px, py = line.x[i] + line.nx[i] * side * off, line.y[i] + line.ny[i] * side * off
            for n, k in zip(*tree.query(shapely.points(px, py), predicate="dwithin", distance=45.0)):
                if others[k] is not line and others[k].geom.distance(shapely.Point(px[n], py[n])) - others[k].half < 9:
                    ahead[n] = 7.5
        off = np.maximum(np.minimum(off, line.half + 2.5), off - smooth(ahead, 1)) if climbs else off + 3.5
        x, y = line.x[i] + line.nx[i] * side * off, line.y[i] + line.ny[i] * side * off
        geom = shapely.LineString(np.column_stack([x, y]))
        # Seen from both of the roads it stands between, or from two lanes of one: once is enough.
        fresh = ~np.any([shapely.dwithin(shapely.points(x, y), t, 14) for t in taken] or [np.zeros(len(x), bool)], axis=0)
        for part in np.split(np.arange(len(x)), np.nonzero(np.diff(fresh.astype(int)))[0] + 1):
            if len(part) >= 4 and fresh[part[0]]:
                up = b[part].mean() > a[part].mean()        # the ground climbs away from the line
                walls.append(Wall(x[part], y[part], np.minimum(a, b)[part], np.maximum(a, b)[part], left=(side == 1) == up))
        taken.append(geom)
    return walls


def paved(ways):
    """The street pavement, one shape, in local feet: the City's, and past the city line the strips of newton_walk.beyond.
    Under a bridge it is both roads at once."""
    import numpy as np
    import shapely

    from newton_streets import sources
    proj = common.Projector()

    def local(xy):
        x, y = proj.t.transform(xy[:, 0], xy[:, 1])
        return np.column_stack([x - proj.origin[0], y - proj.origin[1]])

    doc = json.loads((sources.CITY_DIR / "Streets/StreetsPavement.geojson").read_text(encoding="utf-8-sig"))
    own = shapely.make_valid(shapely.transform([shapely.geometry.shape(f["geometry"]) for f in doc["features"]], local))
    return shapely.union_all([*own, beyond.strips([w for w in ways if w[1].get("highway") in FAST | STREET])])


def street_widths():
    """{way: [ft of pavement, ...]}: between the City's pavement edges, or past the city line as it is drawn there."""
    known = json.loads((CITY_OUT / "road-widths.json").read_text(encoding="utf-8"))["ways"]
    return {**{way: [beyond.width(t)] for way, t, *_ in beyond.ways()}, **known}


class Ground:
    """The 10 ft raster and the coarse grid, in local feet."""

    def __init__(self):
        import numpy as np

        import cities
        r, g = cities.load("newton").terrain.raster, json.loads(TERRAIN.read_text(encoding="utf-8"))["grid"]
        self.r, self.g, self.np = r, g, np
        self.fine = np.fromfile(RASTER, "<f4").reshape(r["rows"], r["cols"]).astype(float) * FT
        self.coarse = np.asarray(json.loads(TERRAIN.read_text(encoding="utf-8"))["values"], float) / 10

    def at(self, x, y):
        """Bare earth, bilinear."""
        np, r = self.np, self.r
        u = np.clip((np.asarray(x, float) - r["west"]) / r["step"], 0, r["cols"] - 1.001)
        v = np.clip((r["north"] - np.asarray(y, float)) / r["step"], 0, r["rows"] - 1.001)
        i, j = u.astype(int), v.astype(int)
        a, b, f = u - i, v - j, self.fine
        return (f[j, i] * (1 - a) + f[j, i + 1] * a) * (1 - b) + (f[j + 1, i] * (1 - a) + f[j + 1, i + 1] * a) * b

    def plane(self, x, y):
        """The coarse ground as the Walk draws it: each square split from its north-west to its south-east corner."""
        np, g = self.np, self.g
        fc, fs = (np.asarray(x, float) - g["west"]) / g["step"], (np.asarray(y, float) - g["north"]) / g["step"]
        c, s = np.floor(fc).astype(int), np.floor(fs).astype(int)
        u, w = fc - c, fs - s
        at = lambda i, k: self.coarse[np.clip(-k, 0, g["rows"] - 1), np.clip(i, 0, g["cols"] - 1)]  # noqa: E731
        za, zb, zc, zd = at(c, s), at(c + 1, s), at(c, s + 1), at(c + 1, s + 1)
        return np.where(u + w <= 1, za + u * (zb - za) + w * (zc - za), zd + (1 - u) * (zc - zd) + (1 - w) * (zb - zd))


def groups(key):
    """(value, where it stands) for each value of an array."""
    import numpy as np
    order = np.argsort(key, kind="stable")
    values, first = np.unique(key[order], return_index=True)
    return zip(values.tolist(), np.split(order, first[1:]))


def smooth(v, reach):
    import numpy as np
    k = np.ones(2 * reach + 1) / (2 * reach + 1)
    return np.convolve(np.pad(v, reach, mode="edge"), k, "valid")


def running(v, reach):
    import numpy as np
    p = np.pad(v, reach, mode="edge")
    return np.median(np.lib.stride_tricks.sliding_window_view(p, 2 * reach + 1), axis=1)


def bed(z, stiff):
    """A smooth line along the foot of the readings `z` (asymmetric least squares). A track or highway climbs gently, so
    a bump in the raster is an abutment, a platform or a building it left in, never the bed itself."""
    import numpy as np
    from scipy.sparse import diags
    from scipy.sparse.linalg import spsolve
    n = len(z)
    if n < 8:
        return z
    d = diags([1.0, -2.0, 1.0], [0, 1, 2], shape=(n - 2, n))
    w, fitted = np.ones(n), z
    for _ in range(12):
        fitted = spsolve((diags(w) + stiff * d.T @ d).tocsc(), w * z)
        w = np.where(z > fitted + 0.4, 0.01, 1.0)
    return fitted


class Line:
    """A road or track with a height every 10 ft along its middle."""

    def __init__(self, xy, half, kind, name=""):
        import numpy as np
        import shapely
        self.half, self.kind, self.name, self.edge = half, kind, name, None
        d = np.r_[0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]
        self.length = d[-1]
        self.s = np.linspace(0, d[-1], max(2, round(d[-1] / STEP) + 1))
        self.x, self.y = np.interp(self.s, d, xy[:, 0]), np.interp(self.s, d, xy[:, 1])
        dx, dy = np.gradient(self.x), np.gradient(self.y)
        n = np.hypot(dx, dy) + 1e-9
        self.nx, self.ny = -dy / n, dx / n
        self.geom = shapely.LineString(np.column_stack([self.x, self.y]))
        self.z = None

    def read(self, ground, bad=None, still=3):
        """Heights from the raster: the middle of the readings across the road, steadied along it. `bad` marks
        readings to bridge over (under a building, or on a deck the raster leaves out)."""
        import numpy as np
        reach = max(2.0, self.half - 7)
        z = np.median([ground.at(self.x + self.nx * o, self.y + self.ny * o) for o in np.linspace(-reach, reach, 5)], axis=0)
        if bad is not None and bad.any() and not bad.all():
            z = np.interp(self.s, self.s[~bad], z[~bad])
        self.z = bed(running(z, 2), 4e4) if self.kind == "rail" else smooth(running(z, min(still, 3)), still)
        return self

    def height(self, points):
        import numpy as np
        import shapely
        return np.interp(shapely.line_locate_point(self.geom, points), self.s, self.z)

    def widen(self, tree, clear):
        """Read how far the pavement (a search tree of its pieces) runs to each side. `clear` marks the readings that no
        bridge passes over: beneath one, the pavement of both roads is mapped as one, and the readings beside it count."""
        import numpy as np
        import shapely
        o = np.arange(0, 74, 2.0)
        self.edge = []
        for side in (1, -1):
            x, y = self.x[:, None] + self.nx[:, None] * side * o, self.y[:, None] + self.ny[:, None] * side * o
            on = np.zeros(x.size, bool)
            on[tree.query(shapely.points(x.ravel(), y.ravel()), predicate="intersects")[0]] = True
            on = on.reshape(x.shape)
            far = np.where(on.all(1), o[-1], o[np.argmin(on, axis=1)])
            good = clear & (far > 4)
            if good.any():              # under a bridge, the narrower of the readings on its two sides
                k = np.nonzero(good)[0]
                n = np.searchsorted(k, np.arange(len(self.s)))
                far = np.minimum(far[k[np.clip(n, 0, len(k) - 1)]], far[k[np.clip(n - (~good), 0, len(k) - 1)]])
            else:
                far = np.full(len(self.s), self.half)
            self.edge.append(np.clip(running(far, 2), self.half, self.half + 22))
        return self

    def room(self, points):
        """How far this road's own pavement runs from its middle, on the side each point is on."""
        import numpy as np
        import shapely
        s = shapely.line_locate_point(self.geom, points)
        k = np.clip(np.round(s / self.s[-1] * (len(self.s) - 1)).astype(int), 0, len(self.s) - 1)
        left = (shapely.get_x(points) - self.x[k]) * self.nx[k] + (shapely.get_y(points) - self.y[k]) * self.ny[k] > 0
        return np.where(left, np.interp(s, self.s, self.edge[0]), np.interp(s, self.s, self.edge[1]))


# ---------- the build ----------
def osm_lines():
    """[(id, tags, xy in feet, first node, last node)] of every road and railroad in the extract."""
    import numpy as np

    from newton_streets import sources
    proj, out = common.Projector(), []
    moved = common.read_gz(OUT / "ground/centrelines.json.gz")["ways"]
    for e in json.loads(sources.OSM_RAW.read_text(encoding="utf-8"))["elements"]:
        t = e.get("tags") or {}
        if e["type"] != "way" or not (t.get("highway") or t.get("railway")) or len(e.get("geometry") or ()) < 2:
            continue
        way = f"way/{e['id']}"
        flat = moved[way][0] if len(moved.get(way, ())) == 1 else proj.flat([(p["lon"], p["lat"]) for p in e["geometry"]])
        xy = np.reshape(flat, (-1, 2)) / 10
        if len(xy) > 1:
            out.append((way, t, xy, e["nodes"][0], e["nodes"][-1]))
    return out + beyond.ways()


def deck_height(deck, x, y):
    """A deck's surface at points, on its posts and split as the ground is. NaN away from its posts."""
    import numpy as np
    fx, fy = np.asarray(x, float) / POST, np.asarray(y, float) / POST
    c, s = np.floor(fx).astype(int), np.floor(fy).astype(int)
    u, w, post = fx - c, fy - s, deck["at"]
    at = lambda i, j: np.array([post.get((a, b), math.nan) for a, b in zip(i, j)])  # noqa: E731
    za, zb, zc, zd = at(c, s), at(c + 1, s), at(c, s + 1), at(c + 1, s + 1)
    return np.where(u + w <= 1, za + u * (zb - za) + w * (zc - za), zd + (1 - u) * (zc - zd) + (1 - w) * (zb - zd))


def carriageway(ring, heading, city, below):
    """The roadway across a deck, from the City's pavement at each end of it. None where it does not run straight over."""
    import numpy as np
    import shapely
    (ux, uy), xy, ends = heading, shapely.get_coordinates(ring), {}
    for p, q in zip(xy[:-1], xy[1:]):
        n = np.hypot(*(q - p))
        if n > 8 and abs((q - p) @ np.array([ux, uy])) < 0.7 * n:
            side = ((p + q) / 2 - shapely.get_coordinates(ring.centroid)[0]) @ np.array([ux, uy]) > 0
            ends.setdefault(bool(side), []).append(shapely.LineString([p, q]).buffer(9, cap_style="flat"))
    if len(ends) < 2:
        return None
    paved = [shapely.union_all(e).intersection(city).difference(below) for e in ends.values()]
    if min(p.area for p in paved) < 120:
        return None
    top = shapely.union_all(paved).convex_hull.intersection(ring)
    return top if 0.35 * ring.area < top.area else None


def level_rim(ring, at, ground):
    """Points every 4 ft along the edge of a deck beside which the ground is level with it, and the way out from each."""
    import numpy as np
    import shapely
    rim = ring.exterior
    s = np.arange(0, rim.length, 4.0)
    p, q = (shapely.get_coordinates(shapely.line_interpolate_point(rim, (s + e) % rim.length)) for e in (-2, 2))
    t = (q - p) / (np.hypot(*(q - p).T)[:, None] + 1e-9)
    m, out = (p + q) / 2, np.column_stack([t[:, 1], -t[:, 0]])
    if shapely.contains_xy(ring, *(m + out * 2).T).mean() > 0.5:
        out = -out
    up = deck_height(dict(at=at), m[:, 0], m[:, 1])
    off = np.median([np.abs(ground.at(m[:, 0] + out[:, 0] * r, m[:, 1] + out[:, 1] * r) - up) for r in (7, 10, 13)], axis=0)
    return m[off < 3], out[off < 3]


def waters():
    """Every mapped water: the river, the ponds and the brooks drawn as areas."""
    import numpy as np
    import shapely
    return [shapely.make_valid(shapely.Polygon(np.reshape(g, (-1, 2)) / 10))
            for path in (CITY_OUT / "charles-river.json.gz", CITY_OUT / "ponds.json.gz", OSM_OUT / "water.json.gz")
            for f in common.read_gz(path)["features"] if f.get("kind") not in ("line", "point") for g in f["g"] if len(g) >= 8]


def pieces(shapes, size=400):
    """The same areas cut into squares: a search tree over them is a hundred times faster than over a whole river."""
    import numpy as np
    import shapely
    out = []
    for g in shapes:
        x0, y0, x1, y1 = (math.floor(v / size) for v in g.bounds)
        i, j = (v.ravel() * size for v in np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)))
        cut = shapely.intersection(g, shapely.box(i, j, i + size, j + size))
        out += list(cut[shapely.area(cut) > 0])
    return out


def landed(ring, heading, at, ground, lines, wet):
    """A deck carried on to the ground at each end. The survey's returns stop at the joint, and the raster stays low for
    some way behind it: go on along each road until the raster has come up to the deck and the mapped water is behind (at
    most 48 ft), and 8 ft more.
    Then 12 ft out over any edge that is level with the ground, as an approach slab lies, so that no gap opens there."""
    import numpy as np
    import shapely
    u = np.asarray(heading)
    far = {1: 0, -1: 0}
    for line in lines:
        part = line.intersection(ring)
        if part.is_empty:
            continue
        xy = shapely.get_coordinates(part)
        for p, q in ((xy[0], xy[-1]), (xy[-1], xy[0])):
            way = (p - q) / max(1e-6, np.hypot(*(p - q)))
            side = 1 if way @ u > 0 else -1
            for t in range(4, 49, 2):
                x, y = p + way * t
                z = deck_height(dict(at=at), [p[0]], [p[1]])[0]
                if not z == z or (abs(ground.at(x, y) - z) < 2.5 and not len(wet.query(shapely.Point(x, y), predicate="dwithin", distance=4))):
                    break
            else:
                t = 0
            far[side] = max(far[side], t if t > 4 else 0)
    # Past the measured deck its surface is only a guess carried on; where the ground has come up to it, take the ground's.
    key = np.asarray(list(at))
    past = shapely.distance(shapely.points(key * POST), ring) > 6
    for (i, j), low in zip(key[past], ground.at(*(key[past] * POST).T)):
        if abs(low - at[(int(i), int(j))]) < 3:
            at[(int(i), int(j))] = float(low)
    steps = [side * t for side in (1, -1) for t in range(0, (far[side] or 0) + (SLAB if far[side] else 0) + 1, 2)]
    ring = shapely.union_all([shapely.transform(ring, lambda q, t=t: q + u * t) for t in steps])
    ring = shapely.Polygon(max(shapely.get_parts(ring.buffer(0.5).buffer(-0.5).simplify(1)), key=lambda g: g.area).exterior)
    rim, _ = level_rim(ring, at, ground)
    if len(rim):
        ring = ring.union(shapely.union_all(shapely.points(rim).tolist()).buffer(12)).buffer(4).buffer(-4).simplify(1)
        ring = shapely.Polygon(max(shapely.get_parts(ring), key=lambda g: g.area).exterior)
    return ring


def read_decks(ways, area, ground, widths, city):
    """The measured decks in the Walk, each with what it carries: road, rail or path."""
    import numpy as np
    import shapely
    lines = [shapely.LineString(xy) for _, _, xy, _, _ in ways]
    tree, out, wet = shapely.STRtree(lines), [], shapely.STRtree(pieces(waters()))
    for d in common.read_gz(DECKS)["decks"]:
        ring = shapely.Polygon(np.reshape(d["ring"], (-1, 2)) / 10)
        if not ring.intersects(area):
            continue
        at = {(i, j): z / 10 for i, j, z in d["posts"]}
        roads, kinds, heading, walked, carries, names = [], set(), (0, (1.0, 0.0)), False, [], set()
        for k in tree.query(ring, predicate="intersects"):
            way, t, *_ = ways[k]
            part = lines[k].intersection(ring)
            on = part.length
            if not t.get("bridge") or on < 0.3 * min(lines[k].length, 60):
                continue
            walked |= t.get("footway") == "sidewalk"
            # As the bridge inventories write them: "WASHNGTON ST" and "I 90".
            names |= {" " + t["name"].split()[0].upper()[:4]} if t.get("name") else set()
            names |= {f" {''.join(c for c in r if c.isdigit())} " for r in t.get("ref", "").split(";") if any(c.isdigit() for c in r)}
            if t.get("highway") in FAST | STREET or t.get("railway") in ("rail", "light_rail"):
                carries.append(k)
            xy = shapely.get_coordinates(part)
            if on > heading[0]:
                n = max(1e-6, float(np.hypot(*(xy[-1] - xy[0]))))
                heading = (on, tuple((xy[-1] - xy[0]) / n))
            if t.get("railway") in ("rail", "light_rail"):
                kinds.add("rail")
            elif t.get("highway") in FAST | STREET | {"service"}:
                kinds.add("fast" if t["highway"] in FAST else "road")
                half = widths.get(way, [WIDE.get(t["highway"], 26)])[0] / 2
                ux, uy = heading[1] if on == heading[0] else (xy[-1] - xy[0]) / max(1e-6, float(np.hypot(*(xy[-1] - xy[0]))))
                roads.append(shapely.LineString([xy[0] - np.array([ux, uy]) * 60, *xy, xy[-1] + np.array([ux, uy]) * 60]).buffer(half, cap_style="flat"))
            elif t.get("highway") or t.get("railway"):
                kinds.add("path")
        if walked and "fast" in kinds:          # Route 9 has sidewalks over the Green Line, as a street does
            kinds = {"road"}
        # A street over a brook, say, whose bridge nobody has mapped: it runs on and off the deck at the deck's own level.
        hidden = False
        for k in tree.query(ring, predicate="intersects") if not kinds else ():
            way, t, *_ = ways[k]
            part = lines[k].intersection(ring)
            if t.get("highway") not in STREET or part.length < 12:
                continue
            xy = shapely.get_coordinates(part)
            u = (xy[-1] - xy[0]) / max(1e-6, float(np.hypot(*(xy[-1] - xy[0]))))
            up = deck_height(dict(at=at), [xy[0][0], xy[-1][0]], [xy[0][1], xy[-1][1]])
            off = [min(abs(float(ground.at(*(p + u * way_out * r))) - z) for r in (12, 18, 24, 30)) for p, way_out, z in ((xy[0], -1, up[0]), (xy[-1], 1, up[1]))]
            if max(off) < 2:
                hidden, heading, carries = True, (part.length, tuple(u)), [k]
                kinds.add("road")
                roads.append(shapely.LineString([xy[0] - u * 60, *xy, xy[-1] + u * 60]).buffer(widths.get(way, [30])[0] / 2, cap_style="flat"))
        kind = next((k for k in ("rail", "fast", "road", "path") if k in kinds), "path" if ring.area < 6000 else "fast")
        if not heading[0]:
            c = np.asarray(ring.minimum_rotated_rectangle.exterior.coords)
            e = max(np.diff(c, axis=0), key=lambda v: np.hypot(*v))
            heading = (1, tuple(e / np.hypot(*e)))
        measured = ring
        if kind != "path":
            ring = landed(ring, heading[1], at, ground, [lines[k] for k in carries], wet)
        top = shapely.union_all(roads).intersection(ring) if roads else shapely.Polygon()
        if kind == "road" and roads:
            under = [lines[k].buffer(widths.get(ways[k][0], [30])[0] / 2 + 4, cap_style="flat") for k in tree.query(ring, predicate="intersects")
                     if ways[k][1].get("highway") in FAST | STREET and not ways[k][1].get("bridge")
                     and lines[k].intersection(ring.buffer(-10)).length > 12]
            straight = carriageway(ring, heading[1], city, shapely.union_all(under))
            if straight is not None:
                # Where more lanes cross than run straight over (a slip lane, a second street), the deck is paved for them too.
                inner = shapely.union_all([r.buffer(-3) for r in roads]).intersection(ring)
                top = straight if inner.difference(straight).area < 0.12 * inner.area else straight.union(top).buffer(6).buffer(-6).intersection(ring)
        # Where it is carried on past the joint, it lies over the City's mapped street, or a junction, and takes that shape.
        if kind == "road" and not top.is_empty:
            top = top.union(ring.difference(measured.buffer(1)).intersection(city)).buffer(1.5).buffer(-1.5).intersection(ring)
        # A highway deck is carriageway from rail to rail; a street's keeps a sidewalk where there is room for one.
        if kind == "fast" or (roads and top.area > 0.86 * ring.area):
            top = ring
        out.append(dict(ring=ring, kind=kind, road=top, heading=heading[1], at=at, hidden=hidden, names=names))
    return out


def hidden_decks(ground, tracks, decks, blocked, city, town):
    """Streets that cross a track on a deck the survey counts as ground: for 40 to 200 ft the raster stands 8 ft or more
    over the bed, with no measured deck and no building there. The deck is a plane through that raster."""
    import numpy as np
    import shapely
    have, out = shapely.union_all([d["ring"] for d in decks]).buffer(14), []
    for line in {ln.name: ln for ln in tracks}.values():
        here = ground.at(line.x, line.y)
        pts = shapely.points(line.x, line.y)
        up = (here - line.z > 8) & ~shapely.within(pts, have) & shapely.within(pts, town) & ~blocked(line)
        i = np.nonzero(up)[0]
        for run in np.split(i, np.nonzero(np.diff(i) > 2)[0] + 1):
            if not 4 <= len(run) <= 20:
                continue
            ring = shapely.LineString(np.column_stack([line.x[run], line.y[run]])).buffer(line.half + 9, cap_style="flat")
            q = np.array([(x, y) for x in np.arange(ring.bounds[0], ring.bounds[2], 5) for y in np.arange(ring.bounds[1], ring.bounds[3], 5)
                          if ring.contains(shapely.Point(x, y))])
            z = ground.at(q[:, 0], q[:, 1])
            q, z = q[z > line.z[run].mean() + 8], z[z > line.z[run].mean() + 8]
            fit, *_ = np.linalg.lstsq(np.column_stack([np.ones(len(q)), q]), z, rcond=None)
            x0, y0, x1, y1 = (v / POST for v in ring.buffer(36).bounds)
            at = {(a, b): float(fit @ [1, a * POST, b * POST]) for a in range(int(x0), int(x1) + 1) for b in range(int(y0), int(y1) + 1)
                  if ring.distance(shapely.Point(a * POST, b * POST)) <= 36}
            m = run[len(run) // 2]
            out.append(dict(ring=ring, kind="road", road=ring.intersection(city), heading=(line.nx[m], line.ny[m]), at=at, hidden=True, names=set()))
    return out


def piers(deck, low, ground, below):
    """Where columns can stand under a deck: lines across it, clear of every road and track below, `low`. [x, y, half], and
    for a row that runs askew with what passes beneath (`below`, lines), its direction."""
    import numpy as np
    import shapely
    (ux, uy), ring = deck["heading"], deck["ring"]
    xy = shapely.get_coordinates(ring)
    s = xy @ np.array([ux, uy])
    c = ring.centroid
    s0 = c.x * ux + c.y * uy
    if deck["kind"] == "path" and np.ptp(s) < 120 or np.ptp(s) < 55:
        return []
    free = []
    for d in np.arange(s.min() + 18, s.max() - 18, 4):
        x, y = c.x + ux * (d - s0), c.y + uy * (d - s0)
        across = shapely.LineString([(x - uy * 200, y + ux * 200), (x + uy * 200, y - ux * 200)]).intersection(ring)
        if across.is_empty:
            continue
        across = max(shapely.get_parts(across), key=lambda g: g.length)
        mid = across.interpolate(0.5, normalized=True)
        gap = float(deck_height(deck, [mid.x], [mid.y])[0] - ground.at(mid.x, mid.y))
        free.append((d, mid.x, mid.y, across.length / 2, gap > 9 and not low.intersects(across)))
    spans = (deck.get("record") or {}).get("spans")
    if spans:
        # As many as the inventory counts: the middle spans of the longest length, or all alike, each pier at the nearest
        # place clear of what runs below, square to the bridge or in line with the road or track beside it.
        long, whole = deck["record"]["longest"], np.ptp(s) if deck["record"]["length"] > np.ptp(s) else deck["record"]["length"]
        end = max(0.3 * long, (whole - long * (spans - 2)) / 2) if spans > 2 else whole / spans
        at = (s.min() + s.max() - whole) / 2 + end + np.arange(spans - 1) * (long if spans > 2 else 0)
        ways = [np.array([-uy, ux])]
        for g in below:
            xy = shapely.get_coordinates(g.intersection(ring))
            v = xy[-1] - xy[0] if len(xy) > 1 else np.zeros(2)
            if np.hypot(*v) > 20 and abs(v @ np.array([ux, uy])) < 0.8 * np.hypot(*v):
                v = v / np.hypot(*v)
                if all(abs(v @ w) < 0.995 for w in ways):
                    ways.append(v)
        out, last = [], -1e9
        for d in at:
            best = None
            for off in sorted(np.arange(-0.35 * long, 0.35 * long, 2.0), key=abs):
                x, y = c.x + ux * (d + off - s0), c.y + uy * (d + off - s0)
                if d + off - last < 0.3 * long or best:
                    continue
                for v in ways:
                    across = shapely.LineString([(x - v[0] * 300, y - v[1] * 300), (x + v[0] * 300, y + v[1] * 300)]).intersection(ring)
                    if across.is_empty:
                        continue
                    across = max(shapely.get_parts(across), key=lambda g: g.length)
                    mid = across.interpolate(0.5, normalized=True)
                    if low.intersects(across) or not float(deck_height(deck, [mid.x], [mid.y])[0] - ground.at(mid.x, mid.y)) > 9:
                        continue
                    best = (d + off, [round(q * 10) for q in (mid.x, mid.y, across.length / 2)] + ([] if v is ways[0] else [round(float(q), 3) for q in v]))
                    break
            if best:
                last = best[0]
                out.append(best[1])
        return out
    out, run = [], []
    for f in free + [(None,) * 4 + (False,)]:
        if f[4]:
            run.append(f)
        elif run:
            if len(run) > 1 or run[0][3] < 40:
                n = max(1, round(4 * len(run) / 75))
                out += [run[int((k + 0.5) * len(run) / n)][1:4] for k in range(n)]
            run = []
    return [[round(v * 10) for v in p] for p in out]


def built(deck, lines):
    """What the inventories say of a deck, for drawing it, with the depth of its beams: the least height of the deck over
    the roads and tracks below, less the clear height on record."""
    import numpy as np
    import shapely
    r = deck["record"]
    if not r:
        return {}
    out = {k: r[k] for k in ("id", "type", "of", "built", "rebuilt", "spans", "longest", "clear") if r.get(k)}
    if r["clear"]:
        gaps = [np.nanmin(np.append(deck_height(deck, ln.x[on], ln.y[on]) - ln.z[on], np.inf))
                for ln in lines if (on := shapely.intersects_xy(deck["ring"], ln.x, ln.y)).any()]
        gaps = [g for g in gaps if 11 < g < 60]
        if gaps:
            out["depth"] = round(float(np.clip(min(gaps) - r["clear"], 1.5, 9)), 1)
    # How far an opening leans to follow the road or track that runs through it: feet along the bridge for each foot across.
    ux, uy = deck["heading"]
    low = max(lines, key=lambda ln: ln.geom.intersection(deck["ring"]).length if ln.kind != "street" or ln.edge else 0)
    xy = shapely.get_coordinates(low.geom.intersection(deck["ring"]))
    if len(xy) > 1 and np.hypot(*(xy[-1] - xy[0])) > 15:
        c, s = (xy[-1] - xy[0]) @ np.array([ux, uy]), (xy[-1] - xy[0]) @ np.array([-uy, ux])
        if abs(s) > 0.5 * abs(c):
            out["lean"] = round(float(c / s), 2)
    return {"record": out}


def tenths(geom, least=30):
    """Polygons as flat rings in tenths of a foot."""
    import shapely
    out = []
    for g in shapely.get_parts(geom):
        if g.geom_type == "Polygon" and g.area >= least:
            out.append([[round(v * 10) for v in shapely.get_coordinates(r)[:-1].ravel()] for r in (g.exterior, *g.interiors)])
    return out


def build():
    import numpy as np
    import shapely
    ground, ways = Ground(), osm_lines()
    town, city, widths = beyond.city(), paved(ways), street_widths()
    area = beyond.area()
    decks = read_decks(ways, area, ground, widths, city)
    deck_tree = shapely.STRtree([d["ring"] for d in decks])
    # Footprints, to read past the buildings that stand over the Pike.
    rows, feet, had = [], [], set()
    for path in sorted((OUT / "tiles").glob("*.gz")):
        for b in common.read_gz(path)["b"]:
            if b[0] not in had:
                had.add(b[0])
                rows.append(b[0])
                feet.append(shapely.union_all([shapely.make_valid(shapely.Polygon(np.reshape(p[0], (-1, 2)) / 10)) for p in b[5]]))
    feet_tree = shapely.STRtree(feet)

    def inside(line, tree, geoms, grow=0.0):
        """Which of a line's readings fall in any of the geometries."""
        pts = shapely.points(line.x, line.y)
        hit = tree.query(pts, predicate="dwithin", distance=grow) if grow else tree.query(pts, predicate="intersects")
        bad = np.zeros(len(pts), bool)
        bad[hit[0]] = True
        return bad

    # ---- lines and their heights ----
    ends = {}                                   # node -> height of the deck that starts there
    for way, t, xy, a, b in ways:
        if t.get("bridge"):
            for node, p, q in ((a, xy[0], xy[-1]), (b, xy[-1], xy[0])):
                for k in deck_tree.query(shapely.Point(p), predicate="dwithin", distance=30):
                    step = (q - p) / max(1.0, np.hypot(*(q - p))) * 6
                    z = [v for v in deck_height(decks[k], [p[0] + step[0], p[0]], [p[1] + step[1], p[1]]) if v == v]
                    if z:
                        ends[node] = z[0]
    lines = []
    for way, t, xy, a, b in ways:
        kind = "fast" if t.get("highway") in FAST else "street" if t.get("highway") in STREET else None
        if not kind or t.get("bridge"):
            continue
        line = Line(xy, widths.get(way, [WIDE.get(t["highway"], 28)])[0] / 2, kind, t.get("name", ""))
        bad = inside(line, feet_tree, feet) if kind == "fast" else np.zeros(len(line.s), bool)
        if t.get("tunnel") or bad.mean() > 0.5:
            # Under a building from end to end: read the ground straight on past each end instead.
            far = []
            for p, q in ((xy[0], xy[min(1, len(xy) - 1)]), (xy[-1], xy[-2])):
                u = (p - q) / max(1.0, np.hypot(*(p - q)))
                out = [float(ground.at(*(p + u * d))) for d in range(20, 400, 20)
                       if not len(feet_tree.query(shapely.Point(p + u * d), predicate="dwithin", distance=12))]
                far.append(np.median(out[:3]) if out else float(ground.at(*p)))
            line.z = np.interp(line.s, [0, line.length], far)
        else:
            line.read(ground, bad)
        # The last 45 ft before a bridge climb to the deck: the raster drops away under the abutment.
        for node, s in ((a, line.s), (b, line.length - line.s)):
            if node in ends:
                w = np.clip(1 - s / 45, 0, 1)
                line.z = line.z * (1 - w) + ends[node] * w
        lines.append(line)
    tracks = []
    shapes = json.loads(SHAPES.read_text(encoding="utf-8"))["shapes"]
    for n, s in enumerate(shapes):
        parts = s["line"] if isinstance(s["line"][0][0], list) else [s["line"]]
        line = Line(np.asarray([p for part in parts for p in part], float), RAIL_HALF, "rail", s["route"])
        # On a deck of its own the track is level with the deck; under another's, the deck stands well above it.
        bridge, line.deck = np.zeros(len(line.s), bool), np.zeros(len(line.s), bool)
        here = ground.at(line.x, line.y)
        for d in decks:
            on = shapely.intersects_xy(d["ring"], line.x, line.y)
            if on.any():
                near = shapely.dwithin(shapely.points(line.x, line.y), d["ring"], 90) & ~shapely.dwithin(shapely.points(line.x, line.y), d["ring"], 40)
                if near.any() and abs(np.median(list(d["at"].values())) - np.median(here[near])) < 4:
                    line.deck |= on
                    bridge |= shapely.dwithin(shapely.points(line.x, line.y), d["ring"], 18)
                    d["kind"], d["road"] = "rail", shapely.Polygon()
        line.read(ground, bridge | inside(line, feet_tree, feet))
        tracks.append(line)
    more = hidden_decks(ground, tracks, decks, lambda ln: inside(ln, feet_tree, feet), city, town)
    decks += more
    bridges.match(decks, bridges.records())
    print(f"{len(lines)} roads, {len(tracks)} track shapes, {len(decks)} decks, {len(more)} of them found over a track")

    # ---- which squares get fine ground ----
    reach = [ln.geom.buffer(NEAR_LINE) for ln in lines if ln.kind == "fast"] + [ln.geom.buffer(NEAR_LINE) for ln in tracks]
    reach += [d["ring"].buffer(NEAR_DECK) for d in decks]
    # And along the water, whose banks the coarse grid smooths away: the river, and the shore of each pond.
    wet = waters()
    reach += [shapely.boundary(g).buffer(NEAR_WATER) for g in wet if g.area > 20000]
    zone = shapely.union_all([shapely.union_all(reach).intersection(area),
                              shapely.union_all([ln.geom.buffer(NEAR_LINE) for ln in tracks]).intersection(town.buffer(2500))])
    shapely.prepare(zone)
    x0, y0, x1, y1 = (math.floor(v / CELL) for v in zone.bounds)
    at = [(i, j) for i in range(x0, x1 + 1) for j in range(y0, y1 + 1)]
    squares = shapely.box(*(np.asarray([(i * CELL, j * CELL, (i + 1) * CELL, (j + 1) * CELL) for i, j in at], float).T))
    g = ground.g
    fits = np.asarray([g["west"] <= i * CELL and (i + 1) * CELL <= g["west"] + (g["cols"] - 1) * CELL
                       and g["north"] - (g["rows"] - 1) * CELL <= j * CELL and (j + 1) * CELL <= g["north"] for i, j in at])
    chosen = shapely.intersects(zone, squares) & fits
    cells = [c for c, k in zip(at, chosen) if k]
    region = shapely.union_all(squares[chosen])

    # ---- the fine posts ----
    every = lines + tracks
    tree = shapely.STRtree([ln.geom for ln in every])
    room = {"fast": 2.0, "street": 7.0, "rail": 6.0}
    half = np.asarray([ln.half + room[ln.kind] for ln in every])
    bare = np.asarray([ln.half - (3 if ln.kind == "rail" else 0) for ln in every])
    ends = []                                   # (deck, the stretches of its edge where the ground outside is level with it)
    for d in decks:
        rim, _ = level_rim(d["ring"], d["at"], ground)
        if len(rim):
            ends.append((d, shapely.multipoints(rim)))

    # How far the highways' pavement really runs to each side. A street that passes under a bridge keeps its sidewalks too.
    paving, below = shapely.STRtree(pieces([city])), []
    for ln in lines:
        if ln.kind == "fast":
            below.append(ln.widen(paving, ~inside(ln, deck_tree, None, ln.half + 24)))
        elif ln.kind == "street" and any(np.nanmax(np.append(deck_height(decks[k], ln.x[on], ln.y[on]) - ln.z[on], -1)) > 10
                                         for k in deck_tree.query(ln.geom, predicate="intersects")
                                         if (on := shapely.intersects_xy(decks[k]["ring"], ln.x, ln.y)).any()):
            ln.edge = [np.full(len(ln.s), ln.half + 8.0)] * 2
            below.append(ln)
    below_tree, inner_tree = shapely.STRtree([ln.geom for ln in below]), shapely.STRtree([d["ring"].buffer(-9) for d in decks])

    under = shapely.STRtree([d["ring"].buffer(6) for d in decks])
    fronts = find_walls(ground, [ln for ln in lines if ln.kind == "fast"] + [tracks[k] for k in {ln.name: k for k, ln in enumerate(tracks)}.values()],
                        every, lambda x, y: len(under.query(shapely.Point(x, y), predicate="intersects"))
                        or len(feet_tree.query(shapely.Point(x, y), predicate="dwithin", distance=6)))
    front_tree = shapely.STRtree([w.geom for w in fronts])
    water_tree = shapely.STRtree(pieces(wet))
    low_lines = [k for k, ln in enumerate(every) if ln.kind != "street"]
    spanning = shapely.STRtree([every[k].geom for k in low_lines])
    span_tree = shapely.STRtree([f.buffer(-2) for f in feet if any(spanning.geometries[h].intersection(f).length > 15
                                                                    for h in spanning.query(f, predicate="intersects"))])

    span_ways = shapely.STRtree([shapely.LineString(xy) for _, t, xy, *_ in ways if t.get("bridge") and (t.get("highway") or t.get("railway"))])

    def fine(x, y):
        """The height of the ground at points of the fine squares."""
        pts, box = shapely.points(x, y), shapely.box(np.min(x), np.min(y), np.max(x), np.max(y))
        # Bare earth, eased a little so that the raster's grain does not show. The raster spreads a wall over 10 to 20 ft:
        # where the ground is that steep, each point takes the height of the ground clear of the slope on its own side.
        z = 0.4 * ground.at(x, y) + 0.15 * sum(ground.at(x + a * 6, y + b * 6) for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1)))
        gx, gy = (ground.at(x + 8, y) - ground.at(x - 8, y)) / 16, (ground.at(x, y + 8) - ground.at(x, y - 8)) / 16
        g = np.hypot(gx, gy) + 1e-9
        up, down = ground.at(x + gx / g * 12, y + gy / g * 12), ground.at(x - gx / g * 12, y - gy / g * 12)
        steep = np.clip((g - 0.55) / 0.3, 0, 1)
        z = z * (1 - steep) + np.where(up - z < z - down, up, down) * steep
        # On a road or a track, its own height: the one it is nearest the middle of, eased into any other at that level, so
        # that the ground does not step where two meet.
        held, street = np.full(len(x), np.inf), np.zeros(len(x), bool)
        post, which = tree.query(pts, predicate="dwithin", distance=60.0 + EASE)
        dist, reach, level = shapely.distance(pts[post], tree.geometries[which]), half[which].copy(), np.empty(len(post))
        free, beside = np.ones(len(post), bool), np.zeros(len(x), bool)
        beside[deck_tree.query(pts, predicate="dwithin", distance=45.0)[0]] = True
        approach = beside.copy()                # OpenStreetMap's bridges reach further than the survey's decks
        approach[span_ways.query(pts, predicate="dwithin", distance=45.0)[0]] = True
        for k, m in groups(which):
            ln = every[k]
            level[m] = ln.height(pts[post[m]])
            if ln.kind == "rail":               # nothing is held up where the track is on its own bridge
                free[m] = np.interp(shapely.line_locate_point(ln.geom, pts[post[m]]), ln.s, ln.deck.astype(float)) < 0.5
            elif ln.kind == "fast":             # as far as its pavement runs, turning lanes and all, but for the banks by a bridge
                reach[m] = np.where(approach[post[m]], reach[m], np.maximum(reach[m], ln.room(pts[post[m]]) + 2))
        post, which, dist, reach, level = (v[free] for v in (post, which, dist, reach, level))
        # Pavement and ballast come before the ground kept level beside them: a street along a cut keeps its curb.
        core = np.minimum(bare[which], reach)
        share = np.where(dist <= core, 0.5 * dist / core, 0.5 + 0.5 * (dist - core) / np.maximum(reach - core, 0.1))
        on = share <= 1
        order = np.lexsort((share[on], post[on]))
        i, first = np.unique(post[on][order], return_index=True)
        best = np.full(len(x), np.nan)
        best[i], held[i] = level[on][order][first], share[on][order][first]
        street[i] = np.asarray([every[k].kind == "street" for k in which[on][order][first]], bool)
        like = on & (np.abs(level - best[post]) < 2)
        w = ((1 - share[like]) / (share[like] + 0.04)) ** 2 + 1e-4      # along its middle a road keeps its own height
        sums = np.bincount(post[like], w * level[like], len(x)) / np.maximum(np.bincount(post[like], w, len(x)), 1e-9)
        z[i] = sums[i]
        # Beside it the ground eases from that height to the raster's. A step there would fall on whichever posts happen to
        # lie outside the curb, and a road that runs askew with the posts would get an edge like a wave.
        by = ~(held[post] <= 1) & (dist - reach < EASE) & ~approach[post]
        post, which, dist, reach, level = (v[by] for v in (post, which, dist, reach, level))
        foot = shapely.line_interpolate_point(tree.geometries[which], shapely.line_locate_point(tree.geometries[which], pts[post]))
        across = shapely.linestrings(np.stack([shapely.get_coordinates(pts[post]), shapely.get_coordinates(foot)], axis=1))
        open_ = np.ones(len(post), bool)
        open_[front_tree.query(across, predicate="intersects")[0]] = False      # not through a retaining wall
        post, dist, reach, level = (v[open_] for v in (post, dist, reach, level))
        t = np.clip((dist - reach) / EASE, 0, 1)
        w = 1 - t * t * (3 - 2 * t)
        near, pull = np.zeros(len(x)), w / (1.0001 - w)
        np.maximum.at(near, post, w)
        beside_road = np.bincount(post, pull * level, len(x)) / np.maximum(np.bincount(post, pull, len(x)), 1e-9)
        z = np.where(near > 0, z + near * (beside_road - z), z)
        # By a bridge the raster leaves the bank lying over the edge of the road below. That road keeps its level as far
        # as its pavement runs, and to the next post, so that the curb does not climb the bank. Nor does the street that ends at
        # the bridge reach out over it, where the deck covers it.
        covered = np.zeros(len(x), bool)
        covered[inner_tree.query(pts, predicate="intersects")[0]] = True
        post, which = below_tree.query(pts, predicate="dwithin", distance=74.0)
        for k in np.unique(which):
            i = post[which == k]
            i = i[beside[i] & (street[i] & covered[i] | ~(held[i] <= 1))]
            level = below[k].height(pts[i])
            low = (shapely.distance(pts[i], below[k].geom) < below[k].room(pts[i]) + 9) & (z[i] > level + np.where(street[i], 6, 2))
            z[i[low]], held[i[low]] = level[low], 1
        # Between two carriageways the median lies level with them; under a deck the raster has only a guess there.
        for i in np.nonzero(covered & ~(held <= 1))[0]:
            sides = []
            for k in below_tree.query(pts[i], predicate="dwithin", distance=70.0):
                q = below[k].geom.interpolate(below[k].geom.project(pts[i]))
                sides.append((q.x - x[i], q.y - y[i], float(below[k].height(pts[i:i + 1])[0])))
            z[i] = min([z[i], *((a[2] + b[2]) / 2 for a in sides for b in sides if a[0] * b[0] + a[1] * b[1] < 0 and abs(a[2] - b[2]) < 4)])
        # Beside a wall, the ground at its foot or at its top. The step falls just behind the face.
        post, which = front_tree.query(pts, predicate="dwithin", distance=17.0)
        near = shapely.distance(pts[post], front_tree.geometries[which])
        order = np.lexsort((near, post))            # between two walls, the nearer one
        order = order[np.unique(post[order], return_index=True)[1]]
        post, which = post[order], which[order]
        for k in np.unique(which):
            i = post[(which == k)]
            off, foot, top = fronts[k].beside(x[i], y[i], pts[i])
            free = ~(held[i] <= 1)
            # A road keeps its own height but does not run out past the face of the wall that holds it up.
            z[i] = np.where(free | ((off < 2) & (z[i] > foot + 3)), np.where(off < 8.3, foot, top), z[i])
        # Mapped water lies level to its shore, and the bank rises from there.
        near = water_tree.query(pts, predicate="dwithin", distance=13.0)[0]
        afloat = np.unique(water_tree.query(pts, predicate="intersects")[0])
        near = np.union1d(near[~(held[near] <= 1)], afloat)
        if len(near):
            ring = [(a * r, b * r) for r in (0, 12, 25) for a, b in ((1, 0), (.7, .7), (0, 1), (-.7, .7), (-1, 0), (-.7, -.7), (0, -1), (.7, -.7))]
            z[near] = np.min([ground.at(x[near] + a, y[near] + b) for a, b in ring], axis=0)
        # Under a building that spans the road, the floor is the road's; the raster has only a guess there.
        inside = span_tree.query(pts, predicate="intersects")[0]
        for i in np.unique(inside):
            if not held[i] <= 1:
                k = min(low_lines, key=lambda q: every[q].geom.distance(pts[i]))
                if every[k].geom.distance(pts[i]) < 110:
                    z[i] = every[k].height(pts[i:i + 1])[0]
        wetted = set(afloat.tolist())
        # At the ends of a deck the bank comes up to meet it, so that the street runs on level.
        for d, far in ends:
            near = np.nonzero(shapely.dwithin(pts, far, 13))[0]
            if not len(near):
                continue
            for i, h in zip(near, deck_height(d, x[near], y[near])):
                if h == h and i not in wetted and abs(z[i] - h) < 40 and not any(every[k].geom.distance(pts[i]) < (every[k].room(pts[i:i + 1])[0] + 7 if every[k].edge else bare[k])
                                      and every[k].height(pts[i:i + 1])[0] < h - 6
                                      for k in tree.query(pts[i], predicate="dwithin", distance=74.0)):
                    z[i] = h - 0.12
        # Nothing of the ground stands up through a deck.
        for d in decks:
            on = np.nonzero(shapely.intersects(d["ring"], pts))[0] if d["ring"].distance(box) == 0 else ()
            if len(on):
                h = deck_height(d, x[on], y[on])
                z[on] = np.where(z[on] > h - 0.12, h - 0.12, z[on])
                rim = np.setdiff1d(np.nonzero(shapely.dwithin(pts, d["ring"], 6.5))[0], on)
                rim = rim[~(held[rim] <= 1)]            # nor right beside one, where the bank of the next bridge may
                h = deck_height(d, x[rim], y[rim])
                z[rim] = np.where(z[rim] > h + 0.8, h - 0.12, z[rim])
        # Out to the rim the fine ground eases into the coarse grid, and meets it exactly there.
        ease = np.clip(shapely.distance(pts, region.boundary) / FADE, 0, 1)
        ease = ease * ease * (3 - 2 * ease)
        return z * ease + ground.plane(x, y) * (1 - ease)

    # A track that runs on out of the fine ground eases onto the coarse grid with it.
    for ln in tracks:
        at = shapely.points(ln.x, ln.y)
        ease = np.where(shapely.within(at, region), np.clip(shapely.distance(at, region.boundary) / FADE, 0, 1), 0)
        ease = ease * ease * (3 - 2 * ease)
        ln.z = ln.z * ease + ground.plane(ln.x, ln.y) * (1 - ease)

    def posts(squares, n):
        """{(east, north) in posts of 125/n ft: height in tenths} for some squares."""
        key = np.asarray(sorted({(i * n + p, j * n + q) for i, j in squares for p in range(n + 1) for q in range(n + 1)}))
        v = np.round(fine(key[:, 0] * CELL / n, key[:, 1] * CELL / n) * 10).astype(int)
        return dict(zip(map(tuple, key.tolist()), v.tolist()))

    low = shapely.STRtree([ln.geom for ln in every if ln.kind != "street"])
    plain = posts(cells, N)
    walled = {(math.floor(x / CELL), math.floor(y / CELL)) for w in fronts for a in range(len(w.x)) for x in (w.x[a] - 17, w.x[a] + 17)
              for y in (w.y[a] - 17, w.y[a] + 17)}
    # Beside a wall, and under and around a deck, the posts come twice as close.
    round_deck = shapely.STRtree([d["ring"].buffer(16) for d in decks if d["kind"] != "path" or d["ring"].area > 3000])
    walled |= {c for c in cells if len(round_deck.query(shapely.box(c[0] * CELL, c[1] * CELL, (c[0] + 1) * CELL, (c[1] + 1) * CELL), predicate="intersects"))}
    walled &= set(cells)
    close = posts(sorted(walled), 2 * N) if walled else {}
    for (i, j) in list(close):
        # Along the edge of a square with wider posts, the ones between lie on the line between those.
        for along, (di, dj) in ((i % (2 * N) == 0 and j % 2, (0, 1)), (j % (2 * N) == 0 and i % 2, (1, 0))):
            if along:
                x, y = i / (2 * N), j / (2 * N)
                sides = [(int(x) - 1, math.floor(y)), (int(x), math.floor(y))] if di == 0 else [(math.floor(x), int(y) - 1), (math.floor(x), int(y))]
                if not all(c in walled for c in sides):
                    close[(i, j)] = round((close[(i - di, j - dj)] + close[(i + di, j + dj)]) / 2)
    # ---- abutments: a wall along the edge of the road below, where the bank under a bridge steps up behind it ----
    abutments = []
    for ln in below:
        for side, edge in zip((1, -1), ln.edge):
            put = lambda o: (ln.x + ln.nx * side * (edge + o), ln.y + ln.ny * side * (edge + o))  # noqa: E731
            x, y = put(1.5)
            top, near = np.full(len(x), np.nan), np.full(len(x), np.inf)
            for k in deck_tree.query(ln.geom, predicate="dwithin", distance=60.0):
                d, pts = decks[k], shapely.points(x, y)
                if d["kind"] == "path" or (d["record"] or {}).get("type", "").startswith(("Arch", "Frame")):
                    continue
                gap = shapely.distance(pts, d["ring"])
                h = deck_height(d, x, y)
                on = (gap < 14) & (gap < near) & (h - ln.z > 9)
                top[on], near[on] = h[on] - 0.3, gap[on]
            on = np.isfinite(top)
            if not on.any():
                continue
            i = np.nonzero(on)[0]
            bank = np.max([fine(*(v[i] for v in put(o))) for o in (16, 21)], axis=0)
            # A wing wall comes down past the deck.
            top[i] = np.where(near[i] == 0, np.where(bank > ln.z[i] + 4, top[i], -np.inf), np.minimum(bank, ln.z[i] + (top[i] - ln.z[i]) * (1 - near[i] / 20)))
            i = i[top[i] > ln.z[i] + 3]
            for run in np.split(i, np.nonzero(np.diff(i) > 1)[0] + 1):
                if len(run) > 1 and (near[run] == 0).any():
                    abutments.append([round(v * 10) for v in np.column_stack([x[run], y[run], ln.z[run] - 1, top[run]]).ravel()])
    # ---- buildings over a low line ----
    over = []
    for k, foot in enumerate(feet):
        for h in low.query(foot, predicate="intersects"):
            if low.geometries[h].intersection(foot).length > 15:
                rim = foot.exterior if foot.geom_type == "Polygon" else max(foot.geoms, key=lambda q: q.area).exterior
                q = [rim.interpolate(d) for d in np.arange(0, rim.length, 10)]
                over.append([rows[k], round(float(np.percentile(ground.at([p.x for p in q], [p.y for p in q]), 85)) * 10), tenths(foot)])
                break

    # ---- what a deck is drawn with ----
    beds = shapely.STRtree([ln.geom.buffer(ln.half + 3, cap_style="flat") for ln in every])
    lit = []
    for d in decks:
        if not tenths(d["ring"]):
            continue
        near = beds.query(d["ring"], predicate="intersects")
        low = shapely.union_all(beds.geometries[near]) if len(near) else shapely.Polygon()
        below = [every[k] for k in near if every[k].geom.intersection(d["ring"]).length > 20]
        if d["record"]:         # piers are on record: they may stand right beside the pavement, on a median, say
            low = shapely.union_all([ln.geom.buffer(ln.half + 1 - 3 * (ln.kind == "rail"), cap_style="flat") for ln in below])
        # Opened by half a foot, so that no sliver joins the sidewalk of one side to the other's.
        walk = d["ring"].difference(d["road"]).buffer(-0.6, join_style="mitre").buffer(0.6, join_style="mitre") if d["kind"] == "road" else shapely.Polygon()
        walk = shapely.union_all([g for g in shapely.get_parts(walk) if g.area > 40])
        if d["kind"] == "road" and not d["road"].is_empty:      # what is too small for a sidewalk is paved with the rest
            d["road"] = d["ring"].difference(walk)
        curbs = shapely.line_merge(shapely.union_all(shapely.boundary(d["road"]).intersection(d["ring"].buffer(-2)))) if tenths(walk) else None
        stone = dict(hidden=1) if d.get("hidden") else {}
        if d["ring"].contains(shapely.Point(ECHO)):
            west = 1 if d["heading"][0] < 0 else -1
            stone = dict(arches=[[round(float(r[k]) * 10 * (west if k == "centre_ft" else 1)) for k in ("centre_ft", "span_ft", "radius_ft", "crown_ft")]
                                 for r in csv.DictReader(ARCHES.read_text(encoding="utf-8").splitlines())])
        lit.append(dict(**stone, **built(d, every), kind=d["kind"], ring=tenths(d["ring"])[0][0], road=tenths(d["road"]), walk=tenths(walk),
                        curbs=[[round(v * 10) for v in shapely.get_coordinates(c).ravel()] for c in shapely.get_parts(curbs) if c.length > 6]
                        if curbs is not None else [], along=[round(v, 3) for v in d["heading"]], piers=piers(d, low, ground, [ln.geom for ln in below]),
                        posts=[[i, j, round(z * 10)] for (i, j), z in sorted(d["at"].items())]))
    out = []
    for i, j in cells:
        n, at = (2 * N, close) if (i, j) in walled else (N, plain)
        v = np.asarray([at[(i * n + p, j * n + q)] for q in range(n + 1) for p in range(n + 1)])
        d = np.empty_like(v)
        d[0], d[1:] = v[0], np.diff(v)
        rows0 = np.arange(n + 1, len(v), n + 1)
        d[rows0] = v[rows0] - v[rows0 - n - 1]      # the first post of a row follows the one south of it
        out.append([i, j, d.tolist()])
    common.write_gz(GRADES, dict(
        schema=SCHEMA, what=__doc__.split("\n\n", 2)[2].split("\n\nDerived")[0], unit="0.1 ft; heights NAVD88", notice=OSM_NOTICE,
        license="ODbL 1.0", credit=f"Bare earth and bridge decks: USGS 3DEP, public domain. Pavement widths: {CITY_CREDIT}. Track lines: MBTA.",
        cell_ft=CELL, post_ft=POST,
        order="cells [east, north, posts]: the square's south-west corner in squares from the origin, then 11 by 11 posts (21 by 21 beside "
              "a wall), west to east and south to north, each the difference from the post before it (a row's first from the row before)",
        cells=out, over=over,
        walls=[[round(v * 10) for v in np.column_stack([w.x, w.y, w.low, w.high]).ravel()] for w in fronts],
        abutments=abutments, decks=lit,
        tracks=[dict(shape=n, route=ln.name, line=[round(v * 10) for v in np.column_stack([ln.x, ln.y]).ravel()],
                     z=[round(v * 10) for v in ln.z], deck=[int(v) for v in ln.deck]) for n, ln in enumerate(tracks)]))
    check()


def check():
    d = common.read_gz(GRADES)
    if d["notice"] != OSM_NOTICE:
        raise SystemExit("FAIL grades.json.gz lacks its notice")
    if any(len(c[2]) not in ((N + 1) ** 2, (2 * N + 1) ** 2) for c in d["cells"]) or len({(c[0], c[1]) for c in d["cells"]}) != len(d["cells"]):
        raise SystemExit("FAIL a square of grades.json.gz has the wrong posts")
    if any(not len(t["z"]) == len(t["deck"]) == len(t["line"]) // 2 for t in d["tracks"]):
        raise SystemExit("FAIL a track in grades.json.gz has a point without a height")
    print(f"{GRADES.relative_to(ROOT).as_posix()}: {len(d['cells']):,} fine squares, {len(d['decks'])} decks, {len(d['tracks'])} tracks, "
          f"{len(d['over'])} buildings over a road or track, {len(d['walls'])} walls, {len(d['abutments'])} abutments, {GRADES.stat().st_size:,} bytes")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    check() if ap.parse_args(argv).check else build()


if __name__ == "__main__":
    main()
