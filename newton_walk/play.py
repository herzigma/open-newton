"""Build data/newton/walk/ground/play.json.gz: the courts, fields, playgrounds and greens of the Walk.

    python -m newton_walk.play            # write the file (needs the build libraries)
    python -m newton_walk.play --check    # check the committed file; standard library only

Where each one is, its outline, its sport and the color of its surface are the City's records (data/newton/city/recreation,
in which "Blue Clay" is blue court paint), with courts and playgrounds only OpenStreetMap has added. The City draws most
tennis and pickleball courts line by line. Lines are laid to the rule book on those, and on a bare pad as many courts as
it holds. Nets, hoops, goals, backstops, flags and play equipment are drawn to fit: no record says where they stand.

surfaces  [color, level, ring, ...]: an outline and its holes. Each lies over the ones before; level counts those under it.
lines     [color, x0, y0, x1, y1, width]: painted lines; the width, like every measure, in tenths of a foot.
things    [kind, east, north, turn x 1000, a, b]: turn in radians counter-clockwise from east; a and b are sizes, by kind.
places    [name, kind, east, north, count]: for the search box and the map.
"""
import argparse
import math
from collections import Counter, defaultdict

from newton_streets import CITY_NOTICE, CITY_OUT, OSM_ATTRIBUTION, OSM_NOTICE, OSM_OUT, ROOT, common
from newton_walk import OUT, SCHEMA

FILE = OUT / "ground/play.json.gz"
COLORS = {"Blue Clay": "#4673a8", "Red Clay": "#a4584a", "Green Clay": "#4f8062", "Concrete": "#b4b1a8", "Dirt": "#b18d66", "Sand": "#dbcba4",
          "Turf": "#5b9a4c", "Playground": "#9a7b58", "Paved Playground": "#8b8c8d", "Asphalt": "#77797c", "Fairway": "#86a866", "Green": "#9cc47a", "White": "#f4f3ec"}
WHITE = list(COLORS).index("White")
LABEL = {"Tennis": "Tennis courts", "Basketball": "Basketball court", "Pickleball": "Pickleball courts", "Baseball": "Baseball field", "Softball": "Softball field",
         "Soccer": "Soccer field", "Football": "Football field", "Lacrosse": "Lacrosse field", "Track": "Running track", "Playground": "Playground", "Bocce": "Bocce courts",
         "Swimming": "Swimming", "Golf": "Golf course"}


def build():
    import numpy as np
    import shapely
    shape = lambda g: shape([g]) if isinstance(g[0], int) else shapely.make_valid(shapely.Polygon(np.reshape(g[0], (-1, 2)) / 10, [np.reshape(h, (-1, 2)) / 10 for h in g[1:] if len(h) >= 6]))  # noqa: E731
    read = lambda name, root=CITY_OUT: common.read_gz(root / f"{name}.json.gz")["features"]  # noqa: E731
    biggest = lambda g: max(shapely.get_parts(g), key=lambda q: q.area)  # noqa: E731
    feats = []                                                  # [sport, surface, name, outline]
    for f in read("recreation"):
        p, g = f["p"], shape(f["g"])
        sport = {"Swmiiing": "Swimming"}.get(p.get("SPORT"), p.get("SPORT"))
        if g.area > 8:
            feats.append([sport, p.get("SURFACE"), p.get("NAME"), g])
    city = shapely.STRtree([f[3] for f in feats])
    for f in read("parks", OSM_OUT):
        t = f["tags"]
        sport = "Playground" if t.get("leisure") == "playground" else {"tennis": "Tennis", "basketball": "Basketball", "pickleball": "Pickleball"}.get(t.get("sport")) if t.get("leisure") == "pitch" else None
        if not sport or f["kind"] not in ("area", "polygon"):
            continue
        g = shape(f["g"])
        if g.area > 300 and not any(feats[k][3].intersection(g).area > 0.15 * g.area for k in city.query(g, predicate="intersects")):
            feats.append([sport, "Playground" if sport == "Playground" else "Asphalt", t.get("name"), g])
    parks = [(shape(f["g"]), f["p"]["NAME"]) for f in read("parks-rec") + read("open-space") if f["p"].get("NAME")]
    parks += [(shape(f["g"]), f["tags"]["name"]) for f in read("parks", OSM_OUT) if f["kind"] not in ("line", "point") and f["tags"].get("name") and f["tags"].get("leisure") not in ("pitch", "playground")]
    by_park = shapely.STRtree([g for g, _ in parks])

    ways = [(shapely.LineString(np.reshape(g, (-1, 2)) / 10), f["tags"]["name"]) for f in read("streets", OSM_OUT) if f["kind"] == "line" and f["tags"].get("name") for g in f["g"] if len(g) >= 4]
    by_way = shapely.STRtree([g for g, _ in ways])

    def park(g):
        """The park or school a place is in (or beside), and whether it is in one: a court in somebody's yard is not."""
        on = by_park.query(g.representative_point(), predicate="intersects")
        if len(on):
            return parks[min(on, key=lambda k: parks[k][0].area)][1], True
        k = by_park.query_nearest(g.representative_point())[0]
        return parks[k][1] if parks[k][0].distance(g) < 250 else ways[by_way.query_nearest(g.representative_point())[0]][1], False

    def frame(g):
        """The middle of an outline's tightest rectangle, the direction of its long side, and its length and width."""
        c = np.array(shapely.minimum_rotated_rectangle(g).exterior.coords)
        u, v = c[1] - c[0], c[2] - c[1]
        if np.hypot(*u) < np.hypot(*v):
            u, v = v, u
        return c[:4].mean(0), math.atan2(u[1], u[0]), float(np.hypot(*u)), float(np.hypot(*v))

    lines, things = [], []
    t = lambda v: round(float(v) * 10)  # noqa: E731

    def at(c, turn, x, y):
        return c[0] + x * math.cos(turn) - y * math.sin(turn), c[1] + x * math.sin(turn) + y * math.cos(turn)

    def mark(c, turn, *path, width=0.25):
        """A painted line through points given along and across the court."""
        p = [at(c, turn, *q) for q in path]
        lines.extend([WHITE, t(a[0]), t(a[1]), t(b[0]), t(b[1]), round(width * 10)] for a, b in zip(p, p[1:]))

    def box(c, turn, x, y, width=0.25):
        mark(c, turn, (-x, -y), (x, -y), (x, y), (-x, y), (-x, -y), width=width)

    def ring(c, turn, x, y, r, a=0.0, b=2 * math.pi, n=20, width=0.3):
        mark(c, turn, *((x + r * math.cos(a + (b - a) * k / n), y + r * math.sin(a + (b - a) * k / n)) for k in range(n + 1)), width=width)

    def thing(kind, c, turn, x=0.0, y=0.0, spin=0.0, a=0.0, b=0.0):
        e, n = at(c, turn, x, y)
        things.append([kind, t(e), t(n), round(1000 * math.remainder(turn + spin, 2 * math.pi)), t(a), t(b)])

    def tennis(c, turn):
        box(c, turn, 39, 18)
        for s in (1, -1):
            mark(c, turn, (-39, 13.5 * s), (39, 13.5 * s))
            mark(c, turn, (21 * s, -13.5), (21 * s, 13.5))
            mark(c, turn, (39 * s, 0), (38.6 * s, 0))
        mark(c, turn, (-21, 0), (21, 0))
        thing("net", c, turn, a=42, b=3.2)

    def pickleball(c, turn):
        box(c, turn, 22, 10, 0.2)
        for s in (1, -1):
            mark(c, turn, (7 * s, -10), (7 * s, 10), width=0.2)
            mark(c, turn, (7 * s, 0), (22 * s, 0), width=0.2)
        thing("net", c, turn, a=22, b=2.9)

    def near(done, c, r):
        return any(math.hypot(c[0] - q[0], c[1] - q[1]) < r for q in done)

    def fill(pads, done, long, wide, gap, draw):
        """On each pad with no court drawn on it, as many as fit, in rows side by side."""
        for g in pads:
            c, turn, L, W = frame(g)
            if any(g.buffer(3).contains(shapely.Point(q)) for q in done) or W < wide * 0.9 or L < long * 0.95 or g.area < 0.75 * L * W:
                continue
            best = (0,)
            for side, (A, B) in enumerate(((L, W), (W, L))):    # courts lie across the run A, their length along B
                n, m = int((A + gap * 0.4) // (wide + gap)) or int(A >= wide * 0.9), int((B + gap) // (long + gap * 1.6)) or int(B >= long * 0.95)
                best = max(best, (n * m, side, n, m, A, B))
            if not best[0]:
                continue
            _, side, n, m, A, B = best
            for i in range(n):
                for j in range(m):
                    o, r = (i + 0.5) * A / n - A / 2, (j + 0.5) * B / m - B / 2
                    q = at(c, turn, *((o, r) if side == 0 else (r, o)))
                    draw(q, turn + (math.pi / 2 if side == 0 else 0))
                    done.append(q)

    of = lambda sport: [f[3] for f in feats if f[0] == sport]  # noqa: E731
    courts = defaultdict(list)
    for g in of("Tennis"):
        c, turn, L, W = frame(g)
        if abs(L - 78) < 3 and abs(W - 36) < 4 and not near(courts["Tennis"], c, 20):
            tennis(c, turn)
            courts["Tennis"].append(tuple(c))
    fill([g for g in of("Tennis") if g.area > 2500], courts["Tennis"], 78, 36, 14, tennis)
    for g in of("Pickleball"):
        c, turn, L, W = frame(g)
        if abs(L - 20) < 2 and abs(W - 14) < 2 and not near(courts["Pickleball"], c, 12):
            pickleball(c, turn + math.pi / 2)
            courts["Pickleball"].append(tuple(c))
    fill([g for g in of("Pickleball") if g.area > 780], courts["Pickleball"], 44, 20, 9, pickleball)

    pads = []
    for g in sorted(of("Basketball"), key=lambda q: -q.area):   # a court is often drawn on a pad that is drawn too
        if g.area > 900 and not any(q.intersection(g).area > 0.5 * g.area for q in pads):
            pads.append(g)
    keys = [g for g in of("Basketball") if 12 < frame(g)[2] < 30 and 9 < frame(g)[3] < 17 and g.area > 150]

    def hoop(c, out):
        """A hoop whose board stands at c and looks the other way from `out`."""
        thing("hoop", c, out + math.pi)
        ring(at(c, out, -4, 0), out + math.pi, 0, 0, 20.5, -math.pi * 0.42, math.pi * 0.42)
    for pad in pads:
        mine = [frame(k) for k in keys if pad.buffer(4).intersects(k.centroid)]
        c, turn, L, W = frame(pad)
        ends = []
        for kc, kt, kl, kw in mine:
            # The key runs in from the baseline, on the side nearer the edge of the pad.
            a = max((kt, kt + math.pi), key=lambda s: -pad.exterior.distance(shapely.Point(at(kc, s, kl / 2, 0))) if pad.geom_type == "Polygon" else 0)
            if near(ends, at(kc, a, kl / 2, 0), 12):
                continue
            ends.append(at(kc, a, kl / 2, 0))
            hoop(ends[-1], a)
            box(kc, kt, kl / 2, kw / 2)
        if not ends and L > 34:
            for a in (turn, turn + math.pi) if L > 62 else (turn,):
                e = at(c, a, L / 2 - 3, 0)
                hoop(e, a)
                box(at(e, a, -9.5, 0), a, 9.5, 6)
            box(c, turn, L / 2 - 3, W / 2 - 2)
            if L > 62:
                mark(c, turn, (0, 2 - W / 2), (0, W / 2 - 2))
                ring(c, turn, 0, 0, 6)
        courts["Basketball"].append(tuple(c))

    for g in of("Soccer") + of("Lacrosse"):
        c, turn, L, W = frame(g)
        if L < 120 or g.area < 0.9 * L * W:
            continue
        x, y, k = L / 2 - 4, W / 2 - 4, min(1, W / 200)
        box(c, turn, x, y, 0.35)
        mark(c, turn, (0, -y), (0, y), width=0.35)
        ring(c, turn, 0, 0, 30 * k)
        for s in (1, -1):
            for d, w in ((54 * k, 66 * k), (18 * k, 30 * k)):
                mark(c, turn, (s * x, -w), (s * (x - d), -w), (s * (x - d), w), (s * x, w), width=0.35)
            thing("goal", c, turn, s * x, 0, 0 if s > 0 else math.pi, a=24 * k, b=8 * k)
    for g in of("Football"):
        c, turn, L, W = frame(g)
        if L < 300 or W < 140 or g.area < 0.9 * L * W:
            continue
        box(c, turn, 180, 80, 0.4)
        for k in range(-10, 11):
            mark(c, turn, (15 * k, -80), (15 * k, 80), width=0.35)
        for s in (1, -1):
            thing("uprights", c, turn, 180 * s, 0, 0 if s > 0 else math.pi)

    for g in of("Baseball") + of("Softball"):
        L, W = frame(g)[2:]
        if not 70 < L < 200 or g.area < 0.3 * L * W:
            continue
        # Home plate is at the corner of the infield: where its two longest straight sides meet square.
        c = np.array(shapely.simplify(biggest(g), 5).exterior.coords)[:-1]
        best = None
        for k in range(len(c)):
            for skip in (1, 2):                                 # the corner itself may be cut off
                a, b = c[k - 1] - c[k], c[(k + skip + 1) % len(c)] - c[(k + skip) % len(c)] if skip > 1 else c[(k + 1) % len(c)] - c[k]
                la, lb = np.hypot(*a), np.hypot(*b)
                if min(la, lb) < 25:
                    continue
                turned = math.degrees(math.acos(max(-1, min(1, a @ b / la / lb))))
                if abs(turned - 90) < 25:
                    score = min(la, lb) - abs(turned - 90)
                    if best is None or score > best[0]:
                        best = (score, (c[k] + c[(k + skip - 1) % len(c)]) / 2, a / la + b / lb, max(la, lb))
        if not best:
            continue
        _, home, into, side = best
        a = math.atan2(into[1], into[0])
        home = at(home, a, 4, 0)
        base = 90 if side > 105 else 60
        for s in (1, -1):
            mark(home, a + s * math.pi / 4, (0, 0), (base * 2.1, 0), width=0.35)
            thing("base", home, a + s * math.pi / 4, base)
        thing("base", home, a, base * math.sqrt(2))
        thing("base", home, a)
        thing("backstop", home, a, -14)
        courts["Diamond"].append(home)

    hard = shapely.union_all([f[3] for f in feats if f[0] not in ("Playground", None, "Golf") and f[3].area > 150]).buffer(3)
    # Play equipment: a tower with a slide, then swings, then something small, each where the ground is open round it.
    for sport, _, name, g in feats:
        if sport == "Golf" and name and "Green" in name:
            thing("flag", (g.centroid.x, g.centroid.y), 0)
        if sport != "Playground" or g.area < 250 or _ == "Paved Playground" or _ == "Concrete":
            continue
        room = g.difference(hard)
        if room.is_empty or room.area < 250:
            continue
        room, turn = biggest(room), frame(g)[1]
        for kind, need in (("tower", 11), ("swings", 12), ("climber", 7), ("spring", 4), ("spring", 4)):
            inner = room.buffer(-need)
            if inner.is_empty:
                continue
            p = biggest(inner).representative_point()
            thing(kind, (p.x, p.y), turn, a=len(things) % 7)
            left = room.difference(p.buffer(need + 1))
            if left.is_empty:
                break
            room = biggest(left)

    surfaces = []
    for sport, surface, name, g in feats:
        if sport in ("Soccer", "Lacrosse") and surface == "Grass" or surface in (None, "Grass", "Water") and sport != "Golf" or sport == "Swimming" and surface == "Water":
            continue
        kind = ("Green" if name and "Green" in name else "Fairway") if sport == "Golf" and surface != "Sand" else surface
        if kind in COLORS:
            surfaces.append((g.area, kind, g))
    out, laid = [], []
    for _, kind, g in sorted(surfaces, key=lambda s: -s[0]):
        level = max((n + 1 for q, n in laid if q.intersects(g)), default=0)
        laid.append((g.buffer(-0.3), level))
        for q in shapely.get_parts(g):
            if q.geom_type == "Polygon" and q.area > 3:
                q = shapely.geometry.polygon.orient(q.simplify(0.15), 1)
                out.append([list(COLORS).index(kind), level, *([t(v) for xy in r.coords[:-1] for v in xy] for r in (q.exterior, *q.interiors))])

    found = defaultdict(list)
    for sport, _, name, g in feats:
        if sport in LABEL and not (sport == "Golf" and not (name or "").endswith("Green")):
            found[(sport, *park(g))].append(g)
    places = []
    for (sport, where, inside), list_ in sorted(found.items()):
        near_ = [q for q in courts.get(sport, []) if any(g.buffer(6).contains(shapely.Point(q)) for g in list_)]
        big = max(list_, key=lambda g: g.area)
        if sport in ("Baseball", "Softball", "Basketball", "Tennis", "Football") and big.area < 900:
            continue
        if not inside and len(near_) < 3 and sport != "Playground":
            continue                                            # a court at a house: drawn, but nobody's to be sent to
        p = big.representative_point()
        places.append([where, LABEL[sport], t(p.x), t(p.y), len(near_)])
    common.write_gz(FILE, common.header(schema=SCHEMA, what=__doc__.split("\n\n")[-1].strip(), notice=CITY_NOTICE, attribution=OSM_ATTRIBUTION, license=OSM_NOTICE,
                                        colors=list(COLORS.values()), surfaces=out, lines=lines, things=things, places=places))
    print({k: len(v) for k, v in courts.items()}, Counter(q[0] for q in things))
    check()


def check():
    d = common.read_gz(FILE)
    if any(not 0 <= s[0] < len(d["colors"]) or len(s[2]) < 6 or len(s[2]) % 2 for s in d["surfaces"]) or any(len(q) != 6 for q in d["lines"] + d["things"]):
        raise SystemExit("FAIL play.json.gz: a surface, line or thing is cut short")
    if any(math.hypot(q[3] - q[1], q[4] - q[2]) > 4200 for q in d["lines"]):
        raise SystemExit("FAIL play.json.gz: a painted line is longer than any field")
    print(f"{FILE.relative_to(ROOT).as_posix()}: {len(d['surfaces'])} surfaces, {len(d['lines'])} lines, {len(d['things'])} things, {len(d['places'])} places, {FILE.stat().st_size:,} bytes")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    check() if ap.parse_args(argv).check else build()


if __name__ == "__main__":
    main()
