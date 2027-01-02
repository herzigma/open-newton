"""Build data/newton/walk/graves.json.gz: the headstones of Newton's cemeteries.

    python -m newton_aerial.graves            # write the file (needs the photographs and work/laser.npy)
    python -m newton_aerial.graves --check    # check the committed file; standard library only

In the state's 2025 photographs, at half a foot a pixel, a granite or marble headstone is a small bright bar on the grass.
Every such bar between 1 and 10 ft long is read, with its size, its heading and its shade of grey. Branches and litter under
trees look like that too, but point every way: a stone is kept where others nearby lie square to it, as graves in a row do. What
was cut is not on any map, and no name is read or kept.

The slates of the three old burying grounds are too thin to see from the air. Those are laid out by rule: rows running north and
south, facing west, with gaps, as many slates and marbles as the ground's National Register form counts
(data/newton/burying-grounds.json), and its tombs and obelisks about where that form puts them.

cells   by 250 ft square: [east, north, x, y, long, wide, heading, high, tone, ...]. x and y are feet x 10 inside the square, long, wide
        and high feet x 10, heading degrees from east, tone an index into `tones`.
mounds  the grassed tombs of the old grounds: [x, y, width, depth, heading the front looks to, high, front], feet x 10.
walls   the fieldstone walls of the old grounds: [high, x, y, x, y, ...], feet x 10, open at a gate.
monuments  [name, x, y, width, high], feet x 10: an octagonal shaft on a die and plinth.
tombs   mausoleums, the small buildings of a cemetery: [source_row, x, y, long, wide, heading, high, heading its door looks to], feet x 10.
"""
import argparse
import json
import math
from collections import defaultdict

from newton_aerial import CREDIT, ORIGIN, ROOT, SOURCE, X0, Y1
from newton_streets import CITY_OUT, OSM_OUT, common
from newton_walk import OUT, SCHEMA

FILE, CELL, PX = OUT / "graves.json.gz", 250, 0.5
RECORD = json.loads((ROOT / "data/newton/burying-grounds.json").read_text(encoding="utf-8"))
OLD = RECORD["grounds"]                                # by the City's name for each
TONES = ["#e9e6df", "#cfcdc8", "#b3b2af", "#8f9091", "#c9aa9b", "#c8bda6", "#5b5e63"]     # white marble, light, middling and dark grey granite, pink, tan, slate


def grounds():
    """{name: its shape in local feet}: the City's outlines, and for one that runs on past the city line all of it."""
    import numpy as np
    import shapely
    out = defaultdict(list)
    for f in common.read_gz(CITY_OUT / "cemeteries.json.gz")["features"]:
        for g in f["g"]:
            rings = g if isinstance(g[0], list) else [g]
            out[f["p"]["NAME"]].append(shapely.make_valid(shapely.Polygon(np.reshape(rings[0], (-1, 2)) / 10)))
    out = {k: shapely.union_all(v) for k, v in out.items()}
    proj = common.Projector()
    from newton_streets import sources
    for e in json.loads(sources.OSM_RAW.read_text(encoding="utf-8"))["elements"]:
        t = e.get("tags") or {}
        if t.get("landuse") == "cemetery" and e["type"] == "way":
            p = shapely.make_valid(shapely.Polygon(np.reshape(proj.flat([(q["lon"], q["lat"]) for q in e["geometry"]]), (-1, 2)) / 10))
            for k, g in out.items():
                if p.area > 1.5 * g.area and p.intersection(g).area > 0.8 * g.area:
                    out[k] = p.union(g)
    return {k: g for k, g in out.items() if g.area > 8000}


def photographs(shapes):
    """{name: (pixels, west, north)}: red, green, blue and infrared over each ground."""
    import zipfile

    import numpy as np
    import rasterio
    from rasterio.transform import from_origin
    from rasterio.warp import Resampling, reproject, transform_bounds
    frames = {k: [int(v) for v in g.buffer(20).bounds] for k, g in shapes.items()}
    out = {k: np.zeros((4, int((y1 - y0) / PX), int((x1 - x0) / PX)), "u1") for k, (x0, y0, x1, y1) in frames.items()}
    for path in sorted(SOURCE.glob("oq25_*.zip")):
        with zipfile.ZipFile(path) as z:
            inner = next(n for n in z.namelist() if n.endswith(".jp2"))
        with rasterio.open(f"/vsizip/{path}/{inner}") as r:
            b = transform_bounds(r.crs, "EPSG:2249", *r.bounds)
            for k, (x0, y0, x1, y1) in frames.items():
                if b[0] - ORIGIN[0] > x1 or b[2] - ORIGIN[0] < x0 or b[1] - ORIGIN[1] > y1 or b[3] - ORIGIN[1] < y0:
                    continue
                t = np.zeros_like(out[k])
                reproject(rasterio.band(r, [1, 2, 3, 4]), t, dst_transform=from_origin(ORIGIN[0] + x0, ORIGIN[1] + y1, PX, PX), dst_crs="EPSG:2249",
                          resampling=Resampling.cubic, num_threads=8)
                m = t.any(0)
                out[k][:, m] = t[:, m]
    return {k: (np.moveaxis(v, 0, 2).astype("f4"), frames[k][0], frames[k][3]) for k, v in out.items()}


def obstacles():
    """Search trees of what no stone stands on: [(shapes, ft to keep off)], the buildings, and their rows in MassGIS."""
    import numpy as np
    import shapely
    from newton_aerial import buildings
    poly = lambda r: shapely.make_valid(shapely.Polygon(np.reshape(r, (-1, 2)) / 10))  # noqa: E731
    pave = [poly(g[0]) for c in common.read_gz(OUT / "ground/pavement.json.gz")["cells"] for g in c[2]]
    lots = [shapely.make_valid(shapely.Polygon(np.cumsum(np.reshape(a[1], (-1, 2)), 0) / 10)) for a in common.read_gz(OUT / "ground/driveways.json.gz")["areas"]]
    ways = [shapely.LineString(np.reshape(l, (-1, 2)) / 10) for k in ("paths", "streets") for f in common.read_gz(OSM_OUT / f"{k}.json.gz")["features"]
            if f["kind"] == "line" for l in f["g"] if len(l) >= 4]
    wet = [poly(g if not isinstance(g[0], list) else g[0]) for k in ("ponds", "charles-river") for f in common.read_gz(CITY_OUT / f"{k}.json.gz")["features"] for g in f["g"] if len(g) > 6 or isinstance(g[0], list)]
    rows, homes = zip(*buildings())
    return [(shapely.STRtree(pave), 1.5), (shapely.STRtree(lots), 1.5), (shapely.STRtree(homes), 3), (shapely.STRtree([g for g in homes if g.area > 1300]), 40), (shapely.STRtree(ways), 5), (shapely.STRtree(wet), 4)], shapely.STRtree(homes), rows


def bars(v, west, north, ok):
    """Small bright upright bars: [x, y, long, wide, heading, contrast, (r, g, b)]."""
    import cv2
    import numpy as np
    grey, green = v[..., :3].mean(2), (v[..., 3] - v[..., 0]) / (v[..., 3] + v[..., 0] + 1)
    around = cv2.medianBlur(grey.astype("u1"), 23).astype("f4")
    rough, top = cv2.blur(np.abs(grey - around), (41, 41)), grey - around
    on = (top > np.maximum(16, 1.75 * rough)) & ok & (grey > 84) & (green < 0.17)
    n, lab, stat, _ = cv2.connectedComponentsWithStats(on.astype("u1"), connectivity=8)
    out = []
    for i in range(1, n):
        x, y, w, h, a = stat[i]
        if not 4 <= a <= 220:
            continue
        q, p = np.nonzero(lab[y:y + h, x:x + w] == i)
        (cx, cy), (long, wide), turn = cv2.minAreaRect(np.column_stack([p, q]).astype("f4"))
        long, wide = long + 1, wide + 1
        if wide > long:
            long, wide, turn = wide, long, turn + 90
        if a / (long * wide) < 0.52 or long > 20 or wide > 9:
            continue
        out.append((west + (x + cx + 0.5) * PX, north - (y + cy + 0.5) * PX, long * PX, wide * PX, -turn % 180, float(top[y + q, x + p].mean()), v[y + q, x + p, :3].mean(0), float(rough[int(y + cy), int(x + cx)])))
    return out


def in_rows(found):
    """The bright ones, and of the fainter those that have others square to them nearby. A small one has no heading of its own
    and takes its neighbors'."""
    import numpy as np
    from scipy.spatial import cKDTree
    if not found:
        return []
    xy, turn = np.array([f[:2] for f in found]), np.array([f[4] for f in found])
    sure = np.array([f[2] >= 1.8 and f[2] > 1.3 * f[3] for f in found])
    near, kept = cKDTree(xy), []
    off = lambda a, b: np.abs((a - b + 45) % 90 - 45)  # noqa: E731
    bright = np.array([f[5] > max(27, 2.6 * f[7]) and f[7] < 13 and f[2] >= 2.1 for f in found]) & sure    # a stone beyond doubt
    good = bright.copy()
    for i in np.nonzero(sure & ~bright)[0]:
        j = [k for k in near.query_ball_point(xy[i], 46) if k != i and sure[k]]
        clear = [k for k in j if bright[k]]             # by the sure ones, where there are enough
        j = clear if len(clear) >= 3 else j
        good[i] = len(j) >= 3 and (off(turn[i], turn[j]) < 12).sum() >= max(3, 0.5 * len(j))
    for i, f in enumerate(found):
        j = [k for k in near.query_ball_point(xy[i], 34) if k != i and good[k]]
        if good[i]:
            kept.append((*f[:4], float(turn[i]), *f[5:]))
        elif not sure[i] and len(j) >= 3 and f[7] < 13:
            a = np.radians(2 * turn[j])
            kept.append((*f[:4], float(np.degrees(np.arctan2(np.sin(a).mean(), np.cos(a).mean())) / 2 % 180), *f[5:]))
    return kept


def tone(rgb):
    r, g, b = (float(c) for c in rgb)
    light = (r + g + b) / 3
    if r - b > 36:                              # the spring photographs are warm all over
        return 4 if r - g > 19 else 5
    return 0 if light > 190 else 1 if light > 158 else 2 if light > 128 else 3


def by_rule(shape, clear, old, seed, ground):
    """An old ground: (its stones, its mound tombs). Rows of stones running north and south, the slates of a family together."""
    import random

    import numpy as np
    import shapely
    rnd, spots, mounds = random.Random(seed), [], []
    x0, y0, x1, y1 = shape.bounds
    inner, lean = shape.buffer(-7), rnd.uniform(-3, 3)
    # The tombs: side by side, dug into a bank, their fronts to the west.
    t, n = old["tombs"], old["tombs"]["count"]
    wide, deep = 7.5, 11
    for frac_x in np.linspace(*{"west": (0.1, 0.6), "northeast": (0.95, 0.4), "southeast": (0.62, 0.95)}[t["where"]], 40):
        x, mid = x0 + frac_x * (x1 - x0), y0 + {"west": 0.5, "northeast": 0.72, "southeast": 0.27}[t["where"]] * (y1 - y0)
        row = shapely.box(x - 1, mid - n * wide / 2, x + deep, mid + n * wide / 2)
        if inner.contains(row) and all(clear((a, b)) for a in (x, x + deep) for b in np.arange(mid - n * wide / 2, mid + n * wide / 2, 6)):
            mounds = [[round(v * 10) for v in (x, mid + (k - (n - 1) / 2) * wide, wide, deep)] + [180, 45, t["front"]] for k in range(n)]
            inner = inner.difference(row.buffer(5))
            break
    for x in np.arange(x0 + 5, x1, 8.5):
        y = y0 + rnd.uniform(0, 5)
        while y < y1:
            p = (x + rnd.uniform(-0.7, 0.7) + (y - y0) * math.tan(math.radians(lean)), y)
            if inner.contains(shapely.Point(p)) and clear(p):
                spots.append(p)
            y += rnd.uniform(3.2, 5.6)
    out = []
    for high, where in old["obelisks"]:
        best = max(spots, key=lambda p: ground(*p) if where == "highest" else -abs(p[0] - x0 - rnd.uniform(0.3, 0.6) * (x1 - x0)) - abs(p[1] - y0 - (0.8 if where == "north" else rnd.uniform(0.35, 0.65)) * (y1 - y0)))
        spots = [p for p in spots if math.dist(p, best) > 7]
        out.append((*best, 1.5 + high / 9, 1.4 + high / 9, 90, high, 0))
    # Families lie together: keep the stones where a slow field is high, until there are as many as are on record.
    wave = [(rnd.uniform(0, 6.3), rnd.uniform(0, 6.3), rnd.uniform(28, 60), rnd.uniform(28, 60)) for _ in range(5)]
    field = {p: sum(math.sin(p[0] / u + a) * math.cos(p[1] / v + b) for a, b, u, v in wave) + rnd.uniform(-3.5, 3.5) for p in spots}
    kept = sorted(spots, key=field.get, reverse=True)[:old["stones"]]
    kinds = [6] * old["slate"] + [0] * old["marble"] + [2] * old["other"]
    for (x, y), kind in zip(sorted(kept, key=lambda p: p[0] * 0.02 + rnd.uniform(0, 3)), kinds):
        high = rnd.uniform(1.7, 3.3) if kind == 6 else rnd.uniform(2.6, 4)
        out.append((x, y, rnd.uniform(1.6, 2.5), 0.28 if kind == 6 else 0.36, (90 + lean + rnd.uniform(-5, 5)) % 180, high, kind))
    return out, mounds


def fieldstone(shape, old):
    """The old ground's stone walls: under its surveyed fence, on the sides the form names, open 12 ft at each gate."""
    import numpy as np
    import shapely
    w, out = old["walls"], []
    fences = [shapely.LineString(np.reshape(f[2:], (-1, 2)) / 10) for f in common.read_gz(OUT / "ground/details.json.gz")["fences"]]
    ring = shapely.get_coordinates(shapely.segmentize(shapely.geometry.polygon.orient(max(shapely.get_parts(shape), key=lambda g: g.area)).exterior, 4))[:-1]
    wide = np.roll(ring, -5, 0) - np.roll(ring, 5, 0)                                           # the way the edge runs hereabouts
    sides = [max({"east": d[1], "west": -d[1], "north": -d[0], "south": d[0]}.items(), key=lambda kv: kv[1])[0] for d in wide]
    edge, found = shapely.STRtree(shapely.points(ring)), defaultdict(list)
    for f in fences:
        if f.within(shape.buffer(25)):
            pts = shapely.get_coordinates(shapely.segmentize(f, 4))
            for p, q in zip(pts, pts[1:]):
                mid = shapely.Point((p + q) / 2)
                if mid.distance(shape.exterior if shape.geom_type == "Polygon" else shape.boundary) < 25:
                    found[sides[edge.nearest(mid)]].append((tuple(p), tuple(q)))
    for name in w["sides"]:
        lines = [g for g in shapely.get_parts(shapely.line_merge(shapely.MultiLineString(sorted({tuple(sorted(e)) for e in found[name]})))) if g.length > 6]
        for g in lines:
            if name in w["gates"] and g.length == max(q.length for q in lines):
                g = g.difference(g.interpolate(0.5, normalized=True).buffer(6))
            out += [[round(w["high"] * 10), *(round(v * 10) for v in np.ravel(shapely.get_coordinates(q)))] for q in shapely.get_parts(shapely.simplify(g, 0.3))]
    return out


def build():
    import cv2
    import numpy as np
    import shapely
    import shapely.ops
    from newton_aerial import WORK
    shapes, laser = grounds(), np.load(WORK / "laser.npy", mmap_mode="r")
    avoid, homes, rows = obstacles()
    relief = json.loads((ROOT / "data/newton/layers/terrain.json").read_text(encoding="utf-8"))
    level, frame = np.asarray(relief["values"], float) / 10, relief["grid"]
    height = lambda x, y: float(level[int(round((frame["north"] - y) / frame["step"])), int(round((x - frame["west"]) / frame["step"]))])  # noqa: E731
    trunks = shapely.STRtree(shapely.points([(e / 10, n / 10) for e, n, *_ in common.read_gz(OUT / "green/canopy.json.gz")["rows"]]))
    photos = photographs({k: g for k, g in shapes.items() if k not in OLD})
    stones, tombs, mounds, walls, tally = [], [], [], [], {}
    for name, shape in shapes.items():
        if name in OLD:
            clear = lambda p: all(not len(t.query(shapely.Point(p), predicate="dwithin", distance=d + 1)) for t, d in avoid) and not len(trunks.query(shapely.Point(p), predicate="dwithin", distance=2.6))  # noqa: E731
            got, more = by_rule(shape, clear, OLD[name], len(name), height)
            mounds += more
            walls += fieldstone(shape, OLD[name])
        else:
            v, west, north = photos[name]
            ok = np.zeros(v.shape[:2], "u1")
            at = lambda g: [np.round((shapely.get_coordinates(q.exterior) - [west, north]) * [1 / PX, -1 / PX]).astype("i4") for q in shapely.get_parts(g) if q.geom_type == "Polygon"]  # noqa: E731, B023
            cv2.fillPoly(ok, at(shape.buffer(-1)), 1)
            for t, d in avoid:
                for i in t.query(shape.buffer(25)):
                    for ring in at(t.geometries[i].buffer(d)):
                        cv2.fillPoly(ok, [ring], 0)
            got = []
            for x, y, long, wide, turn, bright, rgb, _ in in_rows(bars(v, west, north, ok.astype(bool))):
                # As high as the laser found it, where it did; a small square one lies flush with the grass.
                r, c = int((y - (Y1 - 2 * laser.shape[1])) / 2), int((x - X0) / 2)
                up = float(laser[1, max(0, r - 1):r + 2, max(0, c - 1):c + 2].max()) / 3 if 0 <= r < laser.shape[1] and 0 <= c < laser.shape[2] else 0
                flush = long < 1.9 and wide > 0.55 * long and bright < 34
                high = 0.3 if flush else up if 1.6 <= up <= 13 and up < 3.2 * long + 1.5 else min(4.6, 1.3 + 0.55 * long)
                got.append((x, y, long - 0.25, max(0.45, wide - 0.45), turn, high, tone(rgb)))
        for i in homes.query(shape, predicate="contains"):
            g = homes.geometries[i]
            if g.area < 900:
                box = np.asarray(g.minimum_rotated_rectangle.exterior.coords)
                e = max(np.diff(box, axis=0)[:2], key=lambda q: np.hypot(*q))
                long, c = float(np.hypot(*e)), g.centroid
                # Its door looks to the nearest drive or path.
                to = min((shapely.ops.nearest_points(g, t.geometries[t.nearest(c)])[1] for t, _ in (avoid[1], avoid[4])), key=c.distance)
                r, k = int((c.y - (Y1 - 2 * laser.shape[1])) / 2), int((c.x - X0) / 2)
                up = float(np.median(laser[1, r - 1:r + 2, k - 1:k + 2])) / 3
                tombs.append([rows[i]] + [round(q * 10) for q in (c.x, c.y, long, g.area / long)] + [round(math.degrees(math.atan2(e[1], e[0])) % 180), round(10 * (up if 7 < up < 26 else 12.5)), round(math.degrees(math.atan2(to.y - c.y, to.x - c.x)) % 360)])
        stones += got
        tally[name] = len(got)
        print(f"{name:28} {len(got):6,} stones", flush=True)
    cells = defaultdict(list)
    for x, y, long, wide, turn, high, t in sorted(stones, key=lambda s: (s[0], s[1])):
        i, j = int(x // CELL), int(y // CELL)
        cells[i, j] += [round((x - i * CELL) * 10), round((y - j * CELL) * 10), round(long * 10), round(wide * 10), round(turn), round(high * 10), t]
    common.write_gz(FILE, dict(schema=SCHEMA, what=__doc__.split("\n\n", 2)[2].strip(), credit=CREDIT + "; laser survey: USGS 3DEP", cell_ft=CELL, tones=TONES, stones=tally,
                               cells=[[i, j, *v] for (i, j), v in sorted(cells.items())], tombs=sorted(tombs), mounds=mounds, walls=walls,
                               monuments=[[q["name"], *(round(v * 10) for v in (*q["at"], q["wide"], q["high"]))] for q in RECORD["monuments"]]))
    check()


def check():
    d = common.read_gz(FILE)
    n = sum((len(c) - 2) // 7 for c in d["cells"])
    if n != sum(d["stones"].values()) or any((len(c) - 2) % 7 for c in d["cells"]) or any(t[3] <= 0 for t in d["tombs"] + d["mounds"]):
        raise SystemExit("FAIL graves.json.gz is cut short")
    if any(not 0 <= v < len(d["tones"]) for c in d["cells"] for v in c[8::7]):
        raise SystemExit("FAIL a stone of graves.json.gz has no tone")
    print(f"{FILE.relative_to(ROOT).as_posix()}: {n:,} headstones in {len(d['stones'])} cemeteries, {len(d['tombs']) + len(d['mounds'])} tombs, {FILE.stat().st_size:,} bytes")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    check() if ap.parse_args(argv).check else build()


if __name__ == "__main__":
    main()
