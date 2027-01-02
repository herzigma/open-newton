"""Build data/newton/walk/traffic.json.gz: how many vehicles a day each mapped street carries, and when.

    python -m newton_walk.traffic            # write the file (needs the build libraries and the sources)
    python -m newton_walk.traffic --check    # check the committed file; standard library only

Vehicles a day, the share of them in the busiest hour (K), the busier direction's share then (D) and the share that are
trucks come from MassDOT's Traffic Inventory for 2024. Most of its figures are counts carried forward or read across from
a neighbouring stretch, so they are estimates. It gives every street it has no count for the same 1,154 a day.

A street that leads nowhere else can only carry the trips of the homes on it. Where such a street, and everything past it,
holds fewer addresses than would make 1,154 trips, it takes 9.43 trips a day for each, the Institute of Transportation
Engineers' average for a detached house (Trip Generation Manual, 11th edition, land use 210).

How a day runs comes from data/newton/traffic-counts.csv: every vehicle that passed on Washington Street west of Walnut
Street and on Walnut Street north of Washington Street on Thursday, November 19, 2015, hour by hour, in the traffic study
for Washington Place (VHB, May 2016), which the City published in its Friday Packet of June 3, 2016. Weekends, and every day
on the Turnpike and Route 128, come from the state's permanent counters in 2025 (data/newton/traffic-counters.csv,
newton_walk.counters).

ways    OpenStreetMap way: [vehicles a day, K in percent, D in percent, trucks in tenths of a percent, basis]; basis is
        an index into `bases`. A sixth number, 1 or 2, is an index into `roads`: the Turnpike, Route 128.
hours   the share of a day's vehicles in each hour from midnight, in hundredths of a percent.
lean    how far the eastbound share of each hour leans from the westbound one, with 100 the lean of the hour from 8 in the
        morning: toward Boston at breakfast, away from it at supper.
limits  OpenStreetMap way: the posted limit in miles an hour, from the City's map of posted speeds, for streets whose mappers
        gave none.
days    by road and then weekday, saturday and sunday: the share of an average day's vehicles in each hour, in hundredths of a
        percent, and for the two highways the percent of them heading east or north. The weekday of `hours` adds up to one
        day, so `weekday` says how much busier than the average day it is.
"""
import argparse
import csv
import json
import math
from collections import defaultdict

from newton_streets import OSM_ATTRIBUTION, OSM_NOTICE, OSM_OUT, ROOT, common, sources
from newton_walk import OUT, SCHEMA

FILE, COUNTS, COUNTERS = OUT / "traffic.json.gz", ROOT / "data/newton/traffic-counts.csv", ROOT / "data/newton/traffic-counters.csv"
ROADS = ("main roads", "turnpike", "route 128")
PLACEHOLDER = 1154          # what the inventory gives a street nobody counted
TRIPS = 9.43                # a day, for a detached house
BASES = ("MassDOT estimate for 2024", "MassDOT's figure for streets without a count", "homes on a dead end")
HIGHWAY = {"motorway", "trunk"}
NEAR, FAR = 45, 150         # ft from a mapped street to the state's line for it; the far side of a divided highway


def day():
    with COUNTS.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    total = [sum(int(r[k]) for k in r if k != "hour") for r in rows]
    lean = [(int(r["washington_eb"]) - int(r["washington_wb"])) / (int(r["washington_eb"]) + int(r["washington_wb"])) for r in rows]
    # By night a handful of cars say nothing of a direction: lean only from 6 in the morning to 10 at night.
    lean = [v if 6 <= h < 22 else 0 for h, v in enumerate(lean)]
    most = lean[8]              # the hour from 8, the busiest of the morning
    return [round(10000 * v / sum(total)) for v in total], [max(-100, min(100, round(100 * v / most))) for v in lean]


def week():
    """{road: {day: [shares of an average day], ...}} from the permanent counters."""
    out = {road: {} for road in ROADS}
    with COUNTERS.open(encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            held = out[r["road"]].setdefault(r["day"], dict(share=[], toward=[]))
            held["share"].append(int(r["share"]))
            if r["toward"]:
                held["toward"].append(int(r["toward"]))
    return out


def build():
    import numpy as np
    import shapely
    from newton_walk.landmarks import street_name
    origin = common.grid().origin
    state = defaultdict(list)
    for f in json.loads(sources.TRAFFIC.read_text(encoding="utf-8"))["features"]:
        a = f["attributes"]
        kind = "ramp" if a["Facility"] in (7, 10) or a["Route_System"] == "R" else "highway" if a["F_F_Class"] in (1, 2) else "street"
        for path in (f.get("geometry") or {}).get("paths", []):
            if len(path) > 1 and a["AADT"]:
                state[kind].append((shapely.LineString(np.array(path)[:, :2] - origin), a))
    trees = {k: shapely.STRtree([g for g, _ in v]) for k, v in state.items()}

    def at(p, turn, name, kind, reach):
        """The state's record for the road at a point: along it, the same street by name if there is one."""
        best = None
        for k in trees[kind].query(p.buffer(reach)):
            g, a = state[kind][k]
            d = g.distance(p)
            s = g.project(p)
            u, v = g.interpolate(max(0, s - 5)), g.interpolate(min(g.length, s + 5))
            off = abs(math.sin(math.atan2(v.y - u.y, v.x - u.x) - turn))
            if d > reach or off > 0.5 and g.length > 12:
                continue
            score = d + 60 * off - (40 if name and street_name(a["St_Name"]) == name else 0)
            if best is None or score < best[0]:
                best = (score, a)
        return best and best[1]

    ways, lines = {}, []
    for f in common.read_gz(OSM_OUT / "streets.json.gz")["features"]:
        t = f["tags"]
        c = (t.get("highway") or "").removesuffix("_link")
        if f["kind"] != "line" or c in ("service", "construction", "track", "proposed"):
            continue
        kind = "ramp" if t["highway"].endswith("_link") else "highway" if c == "motorway" else "street"
        seen = defaultdict(float)
        for flat in f["g"]:
            g = shapely.LineString(np.reshape(flat, (-1, 2)) / 10)
            lines.append((f["id"], t, g))
            for s in np.arange(min(20, g.length / 2), g.length, 60):
                p, q = g.interpolate(s), g.interpolate(min(g.length, s + 5))
                o = g.interpolate(max(0, s - 5))
                turn = math.atan2(q.y - o.y, q.x - o.x)
                for k, reach in ((kind, FAR if c in HIGHWAY else NEAR), ("street", NEAR), ("ramp", NEAR)):
                    a = at(p, turn, street_name(t.get("name")), k, reach)
                    if a:
                        seen[json.dumps(a, sort_keys=True)] += 1
                        break
        if seen:
            a = json.loads(max(seen, key=lambda k: (seen[k], k)))
            trucks = (a["Av_Pct_SUT"] or 0) + (a["Av_Pct_CT"] or 0)
            ways[f["id"]] = [a["AADT"], a["K_Factor"] or 0, a["D_Factor"] or 0, round(1000 * trucks / a["AADT"]), int(a["AADT"] == PLACEHOLDER)]
            road = {"I 90": 1, "I 95": 2}.get((t.get("ref") or "").split(";")[0]) if kind == "highway" else None
            if road:
                ways[f["id"]].append(road)

    for way, trips in dead_ends(lines).items():
        if way in ways and ways[way][4] == 1 and trips < PLACEHOLDER:
            ways[way][0], ways[way][4] = max(10, round(trips)), 2
    # Posted limits: what the City's line beside most of a street says.
    proj, posted, limits = common.Projector(), [], {}
    for f in json.loads((sources.LIVE_DIR / "posted-speed.geojson").read_text(encoding="utf-8"))["features"]:
        v, g = f["properties"]["KAI_Speed"], f["geometry"]
        for part in [] if not g or not v else [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]:
            flat = proj.flat([tuple(q[:2]) for q in part])
            if len(flat) >= 4:
                posted.append((shapely.LineString(np.reshape(flat, (-1, 2)) / 10), v))
    posted_tree, seen = shapely.STRtree([g for g, _ in posted]), defaultdict(lambda: defaultdict(int))
    for way, t, g in lines:
        if t.get("maxspeed"):
            continue
        for s in np.arange(min(20, g.length / 2), g.length, 40):
            p, a, b = g.interpolate(s), g.interpolate(max(0, s - 6)), g.interpolate(min(g.length, s + 6))
            for k in posted_tree.query(p.buffer(20), predicate="intersects"):
                h, v = posted[k]
                at_ = h.project(p)
                c, d = h.interpolate(max(0, at_ - 6)), h.interpolate(min(h.length, at_ + 6))
                if abs((b.x - a.x) * (d.x - c.x) + (b.y - a.y) * (d.y - c.y)) > 0.85 * math.dist((a.x, a.y), (b.x, b.y)) * math.dist((c.x, c.y), (d.x, d.y)):
                    seen[way][v] += 1
    for way, votes in seen.items():
        limits[way] = max(votes, key=lambda v: (votes[v], -v))
    hours, lean = day()
    days = week()
    common.write_gz(FILE, dict(
        schema=SCHEMA, what=__doc__.split("\n\n", 5)[5].strip(), source=sources.TRAFFIC_SERVER, retrieved=sources.register()["state_traffic"]["retrieved"][:10],
        counts=COUNTS.relative_to(ROOT).as_posix(), attribution=OSM_ATTRIBUTION, license=OSM_NOTICE, bases=BASES, hours=hours, lean=lean, roads=ROADS, days=days,
        weekday=round(sum(days["main roads"]["weekday"]["share"]) / 10000, 3), limits=limits, ways=ways))
    check()


def dead_ends(lines):
    """{way: trips a day} for streets that, taken away, would cut a piece of the town off: nothing can pass through them."""
    import numpy as np
    import shapely
    from newton_walk.landmarks import street_name
    key = lambda p: (round(p[0] * 10), round(p[1] * 10))  # noqa: E731
    used, nodes, edges = defaultdict(int), {}, []
    for _, _, g in lines:
        for k, p in enumerate(g.coords):
            used[key(p)] += 2 if k in (0, len(g.coords) - 1) else 1
    for way, t, g in lines:
        c, a = list(g.coords), 0
        for k in range(1, len(c)):
            if k == len(c) - 1 or used[key(c[k])] > 1:
                u, v = (nodes.setdefault(key(c[i]), len(nodes)) for i in (a, k))
                edges.append((way, u, v, shapely.LineString(c[a:k + 1]), street_name(t.get("name"))))
                a = k
    # Each address on the nearest stretch of its own street.
    homes, tree = np.zeros(len(edges)), shapely.STRtree([e[3] for e in edges])
    for name, x, y, _ in common.read_gz(OUT / "feel/addresses.json.gz")["addresses"]:
        p, s = shapely.Point(x / 10, y / 10), street_name(name)
        near = [k for k in tree.query(p.buffer(400)) if edges[k][4] == s]
        if near:
            homes[min(near, key=lambda k: edges[k][3].distance(p))] += 1
    beyond = shapely.STRtree([shapely.LineString(np.reshape(flat, (-1, 2)) / 10) for _, _, flat in common.read_gz(OUT / "ground/beyond.json.gz")["lines"]])
    out = [len(beyond.query(shapely.Point(x / 10, y / 10).buffer(30), predicate="intersects")) > 0 for x, y in nodes]
    link = defaultdict(list)
    for k, (_, u, v, _, _) in enumerate(edges):
        link[u].append((v, k))
        link[v].append((u, k))
    # Depth first: an edge is a bridge when nothing beyond it reaches back past it (Tarjan).
    order, low, via, trips = {}, {}, {}, {}
    for root in range(len(nodes)):
        if root in order:
            continue
        order[root], via[root], tour, stack = len(order), None, [root], [(root, iter(link[root]))]
        low[root] = order[root]
        while stack:
            n, it = stack[-1]
            step = next(((m, k) for m, k in it if k != via[n]), None)
            if step is None:
                stack.pop()
                if stack:
                    low[stack[-1][0]] = min(low[stack[-1][0]], low[n])
            elif step[0] in order:
                low[n] = min(low[n], order[step[0]])
            else:
                m, via[m] = step[0], step[1]
                order[m] = low[m] = len(order)
                tour.append(m)
                stack.append((m, iter(link[m])))
        # What lies past each node: the homes on every edge whose deeper end is there or below.
        past, leads = defaultdict(float), {n: out[n] for n in tour}
        for n in tour:
            for m, k in link[n]:
                if order[m] < order[n]:
                    past[n] += homes[k]
        for n in reversed(tour):
            if via[n] is None:
                continue
            way, u, v, _, _ = edges[via[n]]
            up = u if v == n else v
            if low[n] > order[up] and not leads[n]:
                trips[way] = max(trips.get(way, 0), past[n] * TRIPS)
            past[up] += past[n]
            leads[up] = leads[up] or leads[n]
    return trips


def check():
    d = common.read_gz(FILE)
    if abs(sum(d["hours"]) - 10000) > 20 or len(d["hours"]) != 24 or len(d["lean"]) != 24:
        raise SystemExit("FAIL traffic.json.gz: the hours do not add up to a day")
    if [*map(list, day())] != [d["hours"], d["lean"]]:
        raise SystemExit("FAIL traffic.json.gz and traffic-counts.csv tell different days")
    if d["days"] != week() or any(len(v["share"]) != 24 for road in d["days"].values() for v in road.values()):
        raise SystemExit("FAIL traffic.json.gz and traffic-counters.csv tell different weeks")
    if any(len(r) not in (5, 6) or not 0 < r[0] < 250000 or not 0 <= r[4] < len(BASES) for r in d["ways"].values()):
        raise SystemExit("FAIL traffic.json.gz: a street's row is out of range")
    if any(not 10 <= v <= 65 for v in d["limits"].values()):
        raise SystemExit("FAIL traffic.json.gz: a speed limit is out of range")
    n = [sum(r[4] == k for r in d["ways"].values()) for k in range(3)]
    print(f"{FILE.relative_to(ROOT).as_posix()}: {len(d['ways'])} streets ({n[0]} estimated by MassDOT, {n[1]} on its figure for uncounted streets, {n[2]} dead ends), {FILE.stat().st_size:,} bytes")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    check() if ap.parse_args(argv).check else build()


if __name__ == "__main__":
    main()
