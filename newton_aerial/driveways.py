"""Build data/newton/walk/ground/driveways.json.gz from what newton_aerial.paved saw: driveways, curb cuts and places for cars.

    python -m newton_aerial.driveways            # write the file (needs work/surface.npy)
    python -m newton_aerial.driveways --check    # check the committed file; standard library only

Nobody publishes a map of Newton's driveways, so these are found in the state's 2025 photographs (newton_aerial/paved.py
says how, and data/newton/paved-test.json how well). A found piece that stops at the sidewalk is carried across it to the
curb. One that an evergreen or a shadow cuts off from the street is joined to it by a strip 9 ft wide, if no house is in the way.

areas   [kind, outline, hole, ...]: kind is an index into `kinds`, by color: asphalt, concrete or pavers, brick, gravel. An
        outline here and in `green` is its first point and then the step to each next one: [x, y, dx, dy, ...].
green   [outline, hole, ...]: ground with plants on it in the lots of shops and offices, which are otherwise drawn paved.
mouths  [x, y, x, y]: where a driveway meets the curb, which drops there. The driveway is on the left, going from the first
        point to the second, and its first 3 ft are left out of `areas`, since they slope.
cuts    by street edge ("feature:part" of data/newton/city/pavement-edges.json.gz): pairs of distances along it, in tenths of a
        foot, between which no curb is drawn: the mouths, and edges the City maps with no street beside them.
cars    [x, y, heading x 1000, draw]: places a car fits in a driveway. draw is 0 to 999: one holds a car when it is below the
        share `fill` gives the hour. Each row after the first is the difference from the one before. Which house has a car out is illustration, never what a photograph showed.
"""
import argparse
import json
import math
import zlib
from collections import Counter, defaultdict

from newton_aerial import CREDIT, ROOT
from newton_streets import CITY_OUT, OSM_OUT, common
from newton_walk import OUT, SCHEMA

FILE = OUT / "ground/driveways.json.gz"
KINDS = ("asphalt", "concrete or pavers", "brick", "gravel")
FILL = (0.31, 0.55)         # by day: 60 cars counted in the driveways of 100 houses picked at random, with 1.9 places each. By night: a guess
BLOCK = 1500
CAR = (16.5, 6.6)


def draw(*v):
    return zlib.crc32(",".join(str(round(x)) for x in v).encode()) % 1000


def found(town, taken, box=None):
    """(driveways, plants): shapes in local feet, one set for each BLOCK ft square, cut at its edges and at the city line. taken: a tree of the shapes to leave out."""
    import cv2
    import numpy as np
    import shapely
    from rasterio.features import shapes
    from rasterio.transform import from_origin
    from scipy import ndimage as nd
    from newton_aerial import H, W, WORK, X0, Y1, mask
    seen = np.load(WORK / "surface.npy", mmap_mode="r")
    drives, plants, edge, disc = [], [], 24, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    r0, r1, c0, c1 = (0, H, 0, W) if box is None else (int(Y1 - box[3]), int(Y1 - box[1]), int(box[0] - X0), int(box[2] - X0))
    for r in range(r0 // BLOCK * BLOCK, r1, BLOCK):
        for c in range(c0 // BLOCK * BLOCK, c1, BLOCK):
            a, b = max(0, r - edge), max(0, c - edge)
            v = np.asarray(seen[a:r + BLOCK + edge, b:c + BLOCK + edge]).astype("f4")
            rows, cols = slice(a, a + v.shape[0]), slice(b, b + v.shape[1])
            here = shapely.box(X0 + cols.start, Y1 - rows.stop, X0 + cols.stop, Y1 - rows.start)
            if not v.any() or not town.intersects(here):
                continue
            v[~mask(town.intersection(here), rows, cols)] = 0
            roof, drive, walk = (nd.gaussian_filter(v[..., k], 1.1) for k in range(3))
            on = (drive > 100) & (drive > roof * 0.9) & (drive > walk * 0.9)
            on = cv2.morphologyEx(on.astype("u1"), cv2.MORPH_CLOSE, disc)
            for k in taken.query(here):
                x0, y0, x1, y1 = taken.geometries[k].bounds
                i = slice(max(rows.start, int(Y1 - y1) - 1), min(rows.stop, int(Y1 - y0) + 2))
                j = slice(max(cols.start, int(x0 - X0) - 1), min(cols.stop, int(x1 - X0) + 2))
                if i.stop > i.start and j.stop > j.start:
                    on[i.start - a:i.stop - a, j.start - b:j.stop - b][mask(taken.geometries[k], i, j)] = 0
            bare = ((roof + drive + walk) < 90).astype("u1") * mask(town.intersection(here), rows, cols)
            bare = cv2.morphologyEx(bare, cv2.MORPH_OPEN, disc)
            for m, out in ((on, drives), (bare, plants)):
                m = m[r - a:r - a + BLOCK, c - b:c - b + BLOCK]
                out += [shapely.geometry.shape(g) for g, one in shapes(m, mask=m > 0, transform=from_origin(X0 + c, Y1 - r, 1, 1)) if one]
    return drives, plants


def smooth(g, by=2.4):
    """A shape of square feet with its stairs taken out, and any part narrower than twice `by`."""
    return g.buffer(1.2, join_style="mitre", mitre_limit=2).buffer(-1.2 - by, join_style="mitre", mitre_limit=2).buffer(by, join_style="mitre", mitre_limit=2).simplify(1.1)


def polygons(g, least):
    import shapely
    return [p for p in shapely.get_parts(shapely.make_valid(g)) if p.geom_type == "Polygon" and p.area >= least]


def rings(p):
    import shapely
    return [[round(v * 10) for xy in shapely.get_coordinates(r)[:-1, :2] for v in xy] for r in (p.exterior, *(h for h in p.interiors if shapely.Polygon(h).area > 30))]


def houses():
    import numpy as np
    import shapely
    out = []
    for path in sorted((OUT / "tiles").glob("*.gz")):
        for b in common.read_gz(path)["b"]:
            out += [shapely.make_valid(shapely.Polygon(np.reshape(p[0], (-1, 2)) / 10)) for p in b[5]]
    return out


def build(box=None, save=True):
    """The whole city, or the blocks that touch a box in local feet."""
    import numpy as np
    import shapely
    from shapely.ops import substring
    line = lambda g: shapely.LineString(np.reshape(g, (-1, 2)) / 10)  # noqa: E731
    area = lambda p: shapely.make_valid(shapely.Polygon(np.reshape(p[0], (-1, 2)) / 10, [np.reshape(h, (-1, 2)) / 10 for h in p[1:] if len(h) >= 6]))  # noqa: E731
    read = lambda name, root=CITY_OUT: common.read_gz(root / f"{name}.json.gz")["features"]  # noqa: E731
    street = [area(p) for name in ("pavement", "beyond") for c in common.read_gz(OUT / f"ground/{name}.json.gz")["cells"] for p in c[2]]
    lots = [area([f["g"][0]]) for f in read("parking-lots")]
    wet = [area([f["g"][0]]) for name in ("ponds", "charles-river") for f in read(name)] + [area([f["g"][0]]) for f in read("water", OSM_OUT) if f["kind"] == "area"]
    walls, edges = houses(), [(f"{i}:{k}", line(g)) for i, f in enumerate(read("pavement-edges")) for k, g in enumerate(f["g"]) if len(g) >= 4]
    land, used = defaultdict(list), set(common.load_json(OUT / "ground/parcel-ground.json")["paved"])
    for path in sorted((OUT / "tiles").glob("*.gz")):
        for loc, _, poly, polys in common.read_gz(path)["p"]:
            if loc in used and poly != "WATER":
                land[loc] += [area(p) for p in polys]
    shops = shapely.union_all([g for v in land.values() for g in v])
    street_tree, wall_tree, edge_tree = shapely.STRtree(street), shapely.STRtree(walls), shapely.STRtree([g for _, g in edges])
    solid = shapely.STRtree(street + walls + lots + wet)
    if box is not None:
        shops = shops.intersection(shapely.box(*box))

    def off(g, tree=solid):
        near = tree.query(g, predicate="intersects")
        return g.difference(shapely.union_all(tree.geometries[near])) if len(near) else g

    def curb(p, reach):
        """(distance, key, edge, how far along it) of the nearest street edge that has a street beside it."""
        best = None
        for k in edge_tree.query(p.buffer(reach)):
            key, g = edges[k]
            d = g.distance(p)
            if d <= reach and (best is None or d < best[0]):
                s = g.project(shapely.get_point(shapely.shortest_line(p, g), -1))
                if len(street_tree.query(g.interpolate(s).buffer(1.5), predicate="intersects")):
                    best = (d, key, g, s)
        return best

    def beside(g, key, e, d):
        """The street edge a piece is joined to, and any other within 7 ft of it: a lot can lie round the end of a private road."""
        yield key, e, d
        for k in edge_tree.query(g, predicate="dwithin", distance=7):
            other, line_ = edges[k]
            at = line_.project(shapely.get_point(shapely.shortest_line(g, line_), -1))
            if other != key and len(street_tree.query(line_.interpolate(at).buffer(1.5), predicate="intersects")):
                yield other, line_, g.distance(line_)

    def reach(g, key, e, d):
        """The ground between a piece and the curb in front of it, for each stretch that comes near. Notes the mouths."""
        for f in polygons(g.intersection(e.buffer(d + 6)), 4):
            at = sorted(e.project(shapely.Point(p)) for p in shapely.get_coordinates(f) if e.distance(shapely.Point(p)) < d + 6)
            if not at or at[-1] - at[0] < 5:
                continue
            a, b = at[0], at[-1]
            mouths.append((key, a, b))
            if b - a > 60:                                      # a lot open to the street all along, on a curve perhaps
                yield substring(e, a, b).buffer(d + 2, cap_style="flat")
            else:
                ground = shapely.MultiPoint([e.interpolate(a), e.interpolate((a + b) / 2), e.interpolate(b)]).convex_hull
                yield shapely.union(ground, g.intersection(substring(e, a, b).buffer(d + 5, cap_style="flat"))).convex_hull

    # The edge of a street shows a little past the City's line for it: a driveway is looked for from 3 ft back, and joined to the curb below.
    edge = read("boundary", OSM_OUT)
    town = shapely.union_all([shapely.make_valid(q) for q in shapely.get_parts(shapely.polygonize([line(g) for f in edge for g in f["g"] if len(g) > 4]))]).buffer(40)
    shapely.prepare(town)
    drives, plants = found(town, shapely.STRtree([g.buffer(3) for g in street] + walls + lots + wet), box)
    print("read the photographs", flush=True)
    pieces = [q for g in polygons(shapely.union_all(drives), 40) for part in polygons(smooth(g), 40) for q in polygons(off(part), 80)]
    print(len(pieces), "pieces of driveway seen", flush=True)

    # ---- to the curb ----
    mouths, tally, joined = [], Counter(), []
    for g in pieces:
        hit = curb(g, 95)
        if hit is None:
            (joined.append(g), tally.update(["far from a street"])) if g.area > 400 else tally.update(["dropped: small, and far from a street"])
            continue
        d, key, e, s = hit
        if d > 30:
            strip = shapely.shortest_line(g, e).buffer(4.5, cap_style="square")
            if len(wall_tree.query(strip, predicate="intersects")) or d > 90:
                (joined.append(g), tally.update(["behind a house"])) if g.area > 400 else tally.update(["dropped: small, and behind a house"])
                continue
            g = shapely.union(g, strip)
            tally["joined past a tree or a shadow"] += 1
            d = 0
        joined.append(shapely.union_all([g, *(q for near in beside(g, key, e, d) for q in reach(g, *near))]))
        tally["at the curb"] += 1
    # A row of garages has one long mouth, and two of a house's may touch.
    opened = defaultdict(list)
    for key, a, b in sorted(mouths):
        if opened[key] and a < opened[key][-1][1] + 4:
            opened[key][-1][1] = max(b, opened[key][-1][1])
        else:
            opened[key].append([a, b])
    whole = [q for g in polygons(shapely.union_all(joined), 80) for q in polygons(off(g).buffer(-0.3).buffer(0.3, join_style="mitre").simplify(0.6), 80)]

    # ---- curb cuts ----
    at, ends = dict(edges), []
    for key, runs in opened.items():
        for a, b in runs:
            corners = shapely.get_coordinates(substring(at[key], a, b).simplify(0.4))     # one for each straight stretch of it
            for p, q in zip(corners, corners[1:]):
                n, m = math.dist(p, q), (p + q) / 2
                if n < 0.5:
                    continue
                left = shapely.Point(m[0] - (q[1] - p[1]) / n * 2, m[1] + (q[0] - p[0]) / n * 2)
                if len(street_tree.query(left, predicate="intersects")):
                    p, q = q, p
                ends.append([round(v * 10) for v in (*p, *q)])
    slopes = [slope(e) for e in ends]
    slope_tree = shapely.STRtree(slopes)
    whole = [q for g in whole for q in polygons(off(g, slope_tree), 60)]

    print(len(whole), "driveways and lots", flush=True)

    # ---- plants in paved lots ----
    shop_tree = shapely.STRtree(shapely.get_parts(shops))
    green, plant_tree = [], shapely.STRtree(plants)
    for s in shapely.get_parts(shops):
        near = plant_tree.query(s, predicate="intersects")
        if len(near):
            green += [q for g in polygons(shapely.union_all(shapely.intersection(plant_tree.geometries[near], s)), 150) for q in polygons(off(smooth(g, 2)), 150)]

    # ---- what it is made of ----
    kinds = [surface(g) for g in whole]
    whole, kinds, green = cleared(whole, kinds, green)

    # ---- places for cars ----
    sidewalks = common.read_gz(OUT / "ground/sidewalks.json.gz")
    walk_tree = shapely.STRtree([area(p) for k in ("walks", "state") for r in sidewalks[k] for p in r[2]])
    cars = []
    for g in whole:
        if not 150 < g.area < 4500 or len(shop_tree.query(g.representative_point(), predicate="intersects")):
            continue
        cars += places(g, walk_tree, edge_tree)

    print(len(cars), "places for cars", flush=True)

    # ---- curbs ----
    cuts = {}
    paved = shapely.STRtree([*street, *whole, *slopes, *lots, *(shapely.Polygon(np.reshape(d["ring"], (-1, 2)) / 10) for d in common.read_gz(OUT / "ground/grades.json.gz")["decks"])])
    for key, e in edges:
        n = max(1, int(e.length // 8))
        mid = shapely.points([e.interpolate((k + 0.5) / n, normalized=True).coords[0] for k in range(n)])
        on = np.zeros(n, bool)
        on[paved.query(shapely.buffer(mid, 3), predicate="intersects")[0]] = True
        runs, k = [list(r) for r in opened.get(key, [])], 0
        while k < n:
            j = k
            while j < n and not on[j]:
                j += 1
            if j - k >= 3:
                runs.append([e.length * k / n, e.length * j / n])
            k = max(j, k + 1)
        if runs:
            merged = []
            for a, b in sorted(runs):
                if merged and a <= merged[-1][1]:
                    merged[-1][1] = max(b, merged[-1][1])
                else:
                    merged.append([a, b])
            cuts[key] = [round(v * 10) for r in merged for v in r]
    print(", ".join(f"{n} {k}" for k, n in tally.most_common()))
    doc = common.header(
        schema=SCHEMA, what="areas   " + __doc__.split("areas   ", 1)[1].strip(), credit=CREDIT, kinds=KINDS, fill=FILL,
        areas=sorted([[k, *rings(g)] for k, g in zip(kinds, whole)]), green=sorted(rings(g) for g in green), mouths=sorted(ends), cuts=cuts,
        cars=sorted([round(x * 10), round(y * 10), round(h * 1000), draw(x, y)] for x, y, h in cars))
    if save:
        common.write_gz(FILE, packed(doc))
        check()
    return doc


def packed(doc):
    """The same with outlines as steps and a foot's worth of needless corners taken out, which is a third of the size."""
    import numpy as np
    import shapely

    def steps(r):
        a = np.reshape(r, (-1, 2))
        return [*a[0].tolist(), *np.diff(a, axis=0).ravel().tolist()]

    def simpler(shape):
        p = shapely.Polygon(np.reshape(shape[0], (-1, 2)), [np.reshape(h, (-1, 2)) for h in shape[1:]])
        q = p.simplify(10)
        q = q if q.geom_type == "Polygon" and q.is_valid and not q.is_empty else p
        return [steps(np.round(shapely.get_coordinates(r)[:-1, :2]).astype(int)) for r in (q.exterior, *q.interiors)]

    cars = sorted(doc["cars"], key=lambda c: (c[0] // 2500, c[1] // 2500, c))
    return {**doc, "areas": [[a[0], *simpler(a[1:])] for a in doc["areas"]], "green": [simpler(g) for g in doc["green"]],
            "cars": [cars[0], *([v - w for v, w in zip(b, a)] for a, b in zip(cars, cars[1:]))] if cars else []}


def slope(mouth):
    """The first 3 ft of a driveway, from its mouth in tenths of a foot."""
    import shapely
    ax, ay, bx, by = (v / 10 for v in mouth)
    n = math.dist((ax, ay), (bx, by)) or 1
    u, v = -(by - ay) / n * 3, (bx - ax) / n * 3
    return shapely.Polygon([(ax, ay), (bx, by), (bx + u, by + v), (ax + u, ay + v)])


def surface(g):
    """An index into KINDS, from the middle color of the sunlit part."""
    import numpy as np
    from newton_aerial import WORK, mask, window
    global photo
    photo = globals().get("photo")
    if photo is None:
        photo = np.load(WORK / "rgbn.npy", mmap_mode="r")
    at = window(g.bounds[0] - 1, g.bounds[1] - 1, g.bounds[2] + 2, g.bounds[3] + 2)
    v = np.asarray(photo[at])[mask(g.buffer(-1), *at)].astype(float)
    if len(v) < 30:
        return 0
    light = v[:, :3].mean(1)
    red, grn, blu = np.median(v[light >= np.percentile(light, 40), :3], axis=0)
    light = (red + grn + blu) / 3
    return 2 if red - blu > 30 and red > grn + 12 else 3 if red - blu > 24 and light < 165 else 1 if light > 150 else 0


def places(g, walks, curbs):
    """[(x, y, heading)] where cars fit, those farthest from the street first."""
    import numpy as np
    import shapely
    k = curbs.query_nearest(g)[0]
    e = curbs.geometries[k]
    s = e.project(shapely.get_point(shapely.shortest_line(g, e), -1))
    a, b = e.interpolate(max(0, s - 6)), e.interpolate(min(e.length, s + 6))
    along = math.atan2(b.x - a.x, b.y - a.y)
    long = g.minimum_rotated_rectangle
    c = shapely.get_coordinates(long)
    sides = sorted((math.dist(c[i], c[i + 1]), math.atan2(c[i + 1][0] - c[i][0], c[i + 1][1] - c[i][1])) for i in range(2))
    turns = [along + math.pi / 2, sides[1][1], along]
    room, near = g.buffer(0.5), walks.query(g.buffer(4), predicate="intersects")
    if len(near):
        room = room.difference(shapely.union_all(walks.geometries[near]))
    room = room.difference(e.buffer(7))
    if room.is_empty or room.area < 90:
        return []
    shapely.prepare(room)
    x0, y0, x1, y1 = room.bounds
    grid = [(x, y) for x in np.arange(x0 + 2, x1, 2.5) for y in np.arange(y0 + 2, y1, 2.5)]
    inside = shapely.contains_xy(room, np.array(grid)) if grid else []
    grid = sorted((q for q, ok in zip(grid, inside) if ok), key=lambda q: -e.distance(shapely.Point(q)))
    out, taken = [], []
    for turn in turns:
        u = (math.sin(turn), math.cos(turn))
        for x, y in grid:
            if len(out) >= 3:
                return out
            L, half = CAR[0] / 2, CAR[1] / 2
            body = shapely.Polygon([(x + u[0] * p * L + u[1] * q * half, y + u[1] * p * L - u[0] * q * half) for p, q in ((1, 1), (1, -1), (-1, -1), (-1, 1))])
            if any(body.distance(t) < 1.6 for t in taken) or not shapely.covers(room, body):
                continue
            taken.append(body)
            out.append((x, y, turn + (math.pi if draw(x, y, 7) < 350 else 0)))
    return out


def cleared(whole, kinds, green):
    """The same with each large building site (data/newton/building-sites.json) one stretch of bare ground."""
    import numpy as np
    import shapely
    for s in json.loads((ROOT / "data/newton/building-sites.json").read_text(encoding="utf-8"))["sites"]:
        g = shapely.Polygon(np.reshape(s["outline"], (-1, 2)))
        out = lambda q: shapely.intersection(q, g).area < 0.5 * q.area  # noqa: E731, B023
        kept = [(q, k) for q, k in zip(whole, kinds) if out(q)]
        whole, kinds, green = [q for q, _ in kept] + [g], [k for _, k in kept] + [KINDS.index("gravel")], [q for q in green if out(q)]
    return whole, kinds, green


def check():
    d = common.read_gz(FILE)
    for kind, *shape in d["areas"]:
        if not 0 <= kind < len(KINDS) or any(len(r) < 6 or len(r) % 2 for r in shape):
            raise SystemExit("FAIL driveways.json.gz: an area is out of range")
    if any(len(v) % 2 or v != sorted(v) for v in d["cuts"].values()):
        raise SystemExit("FAIL driveways.json.gz: a cut runs backward")
    n = Counter(KINDS[a[0]] for a in d["areas"])
    print(f"{FILE.relative_to(ROOT).as_posix()}: {len(d['areas']):,} driveways and lots ({', '.join(f'{v:,} {k}' for k, v in n.most_common())}), {len(d['mouths']):,} curb cuts, "
          f"{len(d['cars']):,} places for cars, {len(d['green']):,} planted patches, {FILE.stat().st_size:,} bytes")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    check() if ap.parse_args(argv).check else build()


if __name__ == "__main__":
    main()
