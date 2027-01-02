"""Build data/newton/walk/ground/curbs.json.gz: where a car may stand at the curb, and the City's hydrants, signals and
stop signs.

    python -m newton_walk.curbs            # write the file (needs the build libraries)
    python -m newton_walk.curbs --check    # check the committed file; standard library only

The City's pavement edges carry the parking rule posted on about 130 miles of curb: no parking, a time limit, a permit, a
meter. Everywhere else the general rules hold (720 CMR 9.03 and M.G.L. c. 89): a car stands at the right-hand curb, or at
either curb of a one-way street, and never within 20 ft of a corner or a crosswalk, 10 ft of a hydrant, 30 ft of a stop sign,
at a bus stop, across a driveway, or where it would leave less than 10 ft of road to drive in. The cars are
illustration. How many spaces hold one was counted by eye on the state's aerial photographs of spring 2025 (`FILL`).

rules   the City's wording, with the hours each forbids parking: [text, [[days, from hour, to hour], ...]]. days: 0 every day,
        1 Monday to Friday, 2 school days.
spaces  [east, north, heading x 1000, draw, rule, kind]: heading in radians clockwise from north. draw is 0 to 999: a space
        holds a car when it is below the share `fill` gives its kind. rule is an index into `rules`, or -1.
kinds   metered and short-stay curbs, other limited ones, permit curbs, and the curbs with no rule on side and main streets.
hydrants  [east, north].    lights  [east, north]: the middle of each junction the City lists with traffic lights.
stops   [east, north, heading x 1000, 1 for a yield sign]: the junction, and the way the traffic it stops is heading. The
        City marks each sign as a symbol set back in the corner it stands at, so the street it stops is the one that has
        that corner on its right.
"""
import argparse
import math
import re
import zlib
from collections import Counter, defaultdict

from newton_streets import CITY_NOTICE, CITY_OUT, OSM_ATTRIBUTION, OSM_NOTICE, OSM_OUT, ROOT, common
from newton_walk import OUT, SCHEMA

FILE = OUT / "ground/curbs.json.gz"
KINDS = ("metered", "limited", "permit", "side street", "main street")
# Cars seen in about 750 spaces at 80 places were 60, 10, 4, 4 and 2 in a hundred. A third of those spaces on side streets lay
# across a driveway not mapped then, so the spaces that are left hold the same cars at these shares.
FILL = (0.65, 0.13, 0.053, 0.061, 0.027)
HALF, WIDE, GAP = 8.5, 3.3, 0.6         # ft: half a car's length and width, and from its side to the curb
STEP = 22
NEVER = re.compile(r"^(No Parking|No Parking on Street Corner|No Parking Here to Corner|No Standing|No Parking When .*|Private Way|Bus Parking.*"
                   r"|Taxi Stand|Loading Zone.*|Hand?icap.*|Handicaped.*|Visitor Parking|Live Parking)$")
SHORT = re.compile(r"Meter|^[123] Hour( Parking.*)?$|^15 Min$")
PERMIT = re.compile(r"Permit Parking|Permit Only|Parking Permit|Resident Only|School Days|Blue Zone|Business Permit|Except By", re.I)
# Hours a rule forbids parking, where it does not forbid it always or only limit it.
CLOSED = {
    "No Parking Weekdays": [[1, 0, 24]], "No Parking M-F": [[1, 0, 24]], "No Parking 8AM-10AM School Days": [[2, 8, 10]],
    "No Parking 4:40-6:30 PM": [[0, 16.67, 18.5]], "No Standing 7AM-4PM School Days": [[2, 7, 16]], "No Parking 7AM-10PM": [[0, 7, 22]],
    "No Parking 7AM-9AM & 4PM-6PM All Days": [[0, 7, 9], [0, 16, 18]], "No Parking 7AM-4PM School Days": [[2, 7, 16]], "No Parking 7-9 AM": [[0, 7, 9]],
}
MAIN = {"primary", "secondary", "tertiary"}
SIDE = {"residential", "unclassified", "living_street"}


def draw(*v):
    """A number from 0 to 999 that is always the same for the same place."""
    return zlib.crc32(",".join(str(round(x)) for x in v).encode()) % 1000


def stops():
    """[x, y, heading, yield, x and y of the sign itself] for each stop sign, in feet."""
    from newton_walk.landmarks import street_name
    legs, names = defaultdict(list), defaultdict(set)
    widths = common.load_json(CITY_OUT / "road-widths.json")["ways"]
    for f in common.read_gz(OSM_OUT / "streets.json.gz")["features"]:
        t = f["tags"]
        if f["kind"] != "line" or t.get("highway", "service") in ("service", "motorway", "construction", "track"):
            continue
        for g in f["g"]:
            pts = [(g[k] / 10, g[k + 1] / 10) for k in range(0, len(g), 2)]
            for k, p in enumerate(pts):
                names[p].add(street_name(t.get("name")))
                for step, oneway in ((1, ("yes", "1")), (-1, ("-1",))):
                    far, j = p, k
                    while 0 <= j + step < len(pts) and math.dist(p, far) < 30:
                        j += step
                        far = pts[j]
                    if far != p:                                # the street leaves the junction toward `far`; does traffic arrive by it?
                        legs[p].append((math.atan2(far[0] - p[0], far[1] - p[1]), t.get("oneway") not in oneway, widths.get(f["id"], [26])[0]))
    out, lost = [], 0
    for f in common.read_gz(CITY_OUT / "traffic-signs.json.gz")["features"]:
        x, y = f["g"][0][0] / 10, f["g"][0][1] / 10
        want = {street_name(n) for n in f["p"]["NAME"].split("&")}
        near = sorted((math.dist((x, y), p) + (0 if want <= names[p] else 90 if want & names[p] else 180), p) for p in legs if abs(p[0] - x) < 220 and abs(p[1] - y) < 220 and len(legs[p]) > 2)
        if not near or near[0][0] > 260:
            lost += 1
            continue
        p = near[0][1]
        corner = math.atan2(x - p[0], y - p[1])
        # Headings run clockwise, so the street with this corner on its right as it comes in is the next one round from it.
        turn, leaves, wide = min(((a - corner) % (2 * math.pi), a, w) for a, arrives, w in legs[p] if arrives)
        if turn > math.pi * 0.95:
            lost += 1
            continue
        cross = max([w for a, _, w in legs[p] if abs(math.sin(a - leaves)) > 0.5] or [26])
        u, v, back, right = math.sin(leaves), math.cos(leaves), cross / 2 + 9, wide / 2 + 3
        out.append([p[0], p[1], math.remainder(leaves + math.pi, 2 * math.pi), int(f["p"]["SIGN"] == "YIELD"), p[0] + u * back - v * right, p[1] + v * back + u * right])
    print(f"{len(out)} stop signs on their streets, {lost} at a corner that is not mapped")
    return out


def spaces(every=False):
    """Every space a car may stand in, or only those the widest fill could use. Returns (rows, rules, counts of what was left out)."""
    import numpy as np
    import shapely
    line = lambda flat: shapely.LineString(np.reshape(flat, (-1, 2)) / 10)  # noqa: E731
    read = lambda name, root=CITY_OUT: common.read_gz(root / f"{name}.json.gz")["features"]  # noqa: E731
    points = lambda feats, keep=lambda f: True: [shapely.Point(f["g"][0][0] / 10, f["g"][0][1] / 10) if isinstance(f["g"][0], list) else shapely.Point(f["g"][0] / 10, f["g"][1] / 10) for f in feats if keep(f)]  # noqa: E731
    streets, service = [], []
    widths = common.load_json(CITY_OUT / "road-widths.json")["ways"]
    for f in read("streets", OSM_OUT):
        t = f["tags"]
        if f["kind"] != "line":
            continue
        for g in f["g"]:
            if t.get("highway") in MAIN | SIDE:
                streets.append((line(g), t, widths.get(f["id"], [0])[0]))
            elif t.get("highway") == "service":
                service.append(line(g))
    by_street, by_service = shapely.STRtree([s[0] for s in streets]), shapely.STRtree(service)
    clear = [(shapely.STRtree(points(feats, keep)), reach) for feats, keep, reach in (
        (read("hydrants"), lambda f: True, HALF + 10),
        (read("crossings", OSM_OUT), lambda f: f["kind"] == "point", HALF + 20),
        ([dict(g=[q[4] * 10, q[5] * 10]) for q in stops()], lambda f: True, HALF + 30),
        (read("signals", OSM_OUT), lambda f: f["kind"] == "point", HALF + 60))]
    clear.append((shapely.STRtree([shapely.Point(s["point"]) for s in common.load_json(ROOT / "data/newton/layers/bus-routes.json")["stops"]]), HALF + 45))
    curbs = [(line(g), (f["p"].get("PARKING") or "").removeprefix("None"), f["p"].get("NAME") == "INTERSECTION") for f in read("pavement-edges") for g in f["g"] if len(g) >= 4]
    closed = [g for g, rule, corner in curbs if corner or rule and NEVER.match(rule)]
    by_closed = shapely.STRtree(closed)
    metered = points(read("parking-spaces"), lambda f: f["p"]["KIND"] == "Street" and f["p"].get("PERMIT") != "Handicapped")
    by_meter = shapely.STRtree(metered)
    drives = OUT / "ground/driveways.json.gz"                   # where driveways meet the curb (newton_aerial)
    by_mouth = shapely.STRtree([shapely.LineString([(a / 10, b / 10), (c / 10, d / 10)]) for a, b, c, d in common.read_gz(drives)["mouths"]] if drives.is_file() else [])
    rows, rules, out = [], {}, Counter()

    def place(p, dx, dy, rule, n, meter=False):
        """A car at the curb point p, which runs along (dx, dy)."""
        near = [k for k in by_street.query(p.buffer(60)) if streets[k][0].distance(p) < 60]
        best = None
        for k in near:
            g = streets[k][0]
            s = g.project(p)
            a, b = g.interpolate(max(0, s - 6)), g.interpolate(min(g.length, s + 6))
            L = math.hypot(b.x - a.x, b.y - a.y) or 1
            ux, uy = (b.x - a.x) / L, (b.y - a.y) / L
            if abs(ux * dx + uy * dy) < 0.94:
                continue
            m = g.interpolate(s)
            d = m.distance(p)
            if best is None or d < best[0]:
                best = (d, k, ux, uy, (p.x - m.x) * uy - (p.y - m.y) * ux)
        if best is None:
            return out.update(["no street beside it"])
        d, k, ux, uy, right = best
        g, t, width = streets[k]
        if d < 8:
            return out.update(["an island in the road"])
        width = width or 2 * d
        main, oneway = t["highway"] in MAIN, t.get("oneway") in ("yes", "1", "-1")
        kind = 4 if main else 3
        if rule:
            kind = 0 if SHORT.search(rule) else 2 if PERMIT.search(rule) else 1
        if t.get("bridge", "no") != "no":
            return out.update(["a bridge"])
        # Room to drive past: with a car at each curb, or at one.
        sides = 1 if width - 4 * (WIDE + GAP) < 10 else 2
        if not meter and width - 2 * sides * (WIDE + GAP) < 10 or sides == 1 and not rule and (right > 0) != (draw(g.coords[0][0]) < 500):
            return out.update(["too narrow"])
        nx, ny = (-uy, ux) if right > 0 else (uy, -ux)          # from the curb into the road
        x, y = p.x + nx * (WIDE + GAP), p.y + ny * (WIDE + GAP)
        go = -1 if t.get("oneway") == "-1" else 1 if oneway or right > 0 else -1
        ux, uy = ux * go, uy * go
        q = shapely.Point(x, y)
        body = shapely.LineString([(x - ux * HALF, y - uy * HALF), (x + ux * HALF, y + uy * HALF)]).buffer(WIDE, cap_style="flat")
        if not meter and len(by_closed.query(body.buffer(1.5), predicate="intersects")):
            return out.update(["no parking there"])
        for what, (tree, reach) in zip(("a hydrant", "a crosswalk", "a stop sign", "a signal", "a bus stop"), clear):
            if len(tree.query(q.buffer(reach), predicate="intersects")):
                return out.update([what])
            if meter:
                break
        if not meter and (len(by_service.query(body.buffer(6), predicate="intersects")) or len(by_mouth.query(body.buffer(2), predicate="intersects"))):
            return out.update(["driveway"])
        if rule:
            rules.setdefault(rule, len(rules))
        rows.append([x, y, math.atan2(ux, uy), n, rules.get(rule, -1), kind])

    for g, rule, corner in curbs:
        if corner or rule and NEVER.match(rule):
            continue
        if rule and len(by_meter.query(g.buffer(12), predicate="intersects")):
            continue                                            # the City maps each space here
        n = int((g.length - 4) // STEP)
        for k in range(n):
            s = (g.length - n * STEP) / 2 + (k + 0.5) * STEP
            p, a, b = g.interpolate(s), g.interpolate(s - 5), g.interpolate(s + 5)
            drawn = draw(p.x, p.y)
            if not every and not rule and drawn >= 1000 * FILL[3]:
                continue
            L = math.hypot(b.x - a.x, b.y - a.y) or 1
            place(p, (b.x - a.x) / L, (b.y - a.y) / L, rule, drawn)
    edges = [c for c in curbs if not c[2]]
    by_curb = shapely.STRtree([c[0] for c in edges])
    for m in metered:
        k = by_curb.query_nearest(m)[0]
        g, rule, _ = edges[k]
        if g.distance(m) > 20:
            out["a space away from any curb"] += 1
            continue
        s = g.project(m)
        p, a, b = g.interpolate(s), g.interpolate(max(0, s - 5)), g.interpolate(min(g.length, s + 5))
        L = math.hypot(b.x - a.x, b.y - a.y) or 1
        place(p, (b.x - a.x) / L, (b.y - a.y) / L, rule if rule and not NEVER.match(rule) else "2 Hour Meters", draw(p.x, p.y), True)
    # Spaces mapped closer than a car is long are stalls at an angle, which the City also paints; the Walk reads those lines.
    tree, kept, taken = shapely.STRtree([shapely.Point(r[:2]) for r in rows]), [], set()
    for i, r in enumerate(rows):
        if any(j in taken for j in tree.query(shapely.Point(r[:2]).buffer(18), predicate="intersects") if j != i):
            out["a space too near another"] += 1
            continue
        taken.add(i)
        kept.append([round(r[0] * 10), round(r[1] * 10), round(r[2] * 1000), *r[3:]])
    return kept, list(rules), out


def build():
    rows, rules, out = spaces()
    read = lambda name: common.read_gz(CITY_OUT / f"{name}.json.gz")["features"]  # noqa: E731
    common.write_gz(FILE, common.header(
        schema=SCHEMA, what=__doc__.split("\n\n")[-1].strip(), notice=CITY_NOTICE, attribution=OSM_ATTRIBUTION, license=OSM_NOTICE,
        kinds=KINDS, fill=FILL, rules=[[r, CLOSED.get(r, [])] for r in rules], spaces=rows,
        hydrants=[f["g"][0] for f in read("hydrants")],
        lights=[f["g"][0] for f in read("traffic-signals") if f["p"]["TYPE"] == "Traffic Light"], stops=sorted({(round(q[0] * 10), round(q[1] * 10), round(q[2] * 1000), q[3]) for q in stops()})))
    print("left out:", ", ".join(f"{n} {k}" for k, n in out.most_common()))
    check()


def check():
    d = common.read_gz(FILE)
    for x, y, h, draw_, rule, kind in d["spaces"]:
        if not (-3200 <= h <= 3200 and 0 <= draw_ < 1000 and -1 <= rule < len(d["rules"]) and 0 <= kind < len(KINDS)):
            raise SystemExit(f"FAIL curbs.json.gz: a space at {x}, {y} is out of range")
    if any(NEVER.match(text) for text, _ in d["rules"]):
        raise SystemExit("FAIL curbs.json.gz: a car is placed where the City forbids parking")
    n = Counter(KINDS[r[5]] for r in d["spaces"])
    print(f"{FILE.relative_to(ROOT).as_posix()}: {len(d['spaces'])} curb spaces ({', '.join(f'{v} {k}' for k, v in n.items())}), {len(d['hydrants'])} hydrants, {len(d['stops'])} stop signs, {FILE.stat().st_size:,} bytes")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    check() if ap.parse_args(argv).check else build()


if __name__ == "__main__":
    main()
