"""Build data/newton/walk/ground/details.json.gz: the fences, storm drains, benches, lamps and other small things that stand
along Newton's streets and in its parks.

    python -m newton_walk.details            # write the file (needs the build libraries and sources)
    python -m newton_walk.details --check    # check the committed file; standard library only

fences  [kind, height, x, y, x, y, ...]: an index into `kinds`, the height in tenths of a foot, and the line. Most are the
        City's survey of the fences at its parks, schools, cemeteries and courts. The survey gives each site a list, such as
        "1810' of 4' fence, 800' of 42' fence", and not the height of each line, so every line here takes the entry whose
        length suits it best, and the lines round a tennis or basketball court the tallest. Sites with no list get 5 ft. The
        rest are the fences, walls and hedges OpenStreetMap has. A gap is left where a mapped path or street goes through.
drains  [x, y, heading x 1000]: the City's storm drains, each moved into the gutter of the curb beside it.
lamps   [kind, x, y]: gas lamps and other lights the City lists apart from its utility poles and concrete poles.
things  [kind, x, y, turn x 1000, text]: benches, picnic tables, trail signs and the like, from the City's trail maps and
        OpenStreetMap. Bike share stations are Bluebikes' own list, with their number of docks as the text. Signal boxes have
        the title of the historic picture the City has wrapped them in. What each looks like is illustration.
guards  [x, y, turn x 1000]: the corners where the City posts a school crossing guard.
docks   outlines of the docks on the Charles and the lakes (City), and piers (OpenStreetMap).
crossings  [type, x, y, x, y]: crosswalks the City lists and OpenStreetMap does not have.
"""
import argparse
import json
import math
import re
from collections import Counter, defaultdict

from newton_streets import CITY_NOTICE, CITY_OUT, OSM_ATTRIBUTION, OSM_NOTICE, OSM_OUT, ROOT, common
from newton_walk import OUT, SCHEMA

FILE = OUT / "ground/details.json.gz"
LIVE = ROOT / "sources/newton/city-live"
BIKES = ROOT / "sources/newton/places/bluebikes.json"
BIKES_URL = "https://gbfs.lyft.com/gbfs/1.1/bos/en/station_information.json"
KINDS = ("chain link", "black chain link", "green chain link", "pipe rail", "timber rail", "boards", "wire", "hedge", "stone wall", "metal pickets", "site fence")
LAMPS = ("Gas Lamp", "Gas Specialty Light", "Electric Specialty Light", "Shoebox Specialty Light")
THINGS = ("bench", "picnic table", "kiosk", "trail sign", "bike rack", "post box", "flagpole", "drinking fountain", "bin", "signal box", "bike share", "gazebo", "bollard", "mural")
COURT = ("Tennis", "Basketball", "Pickleball")


def classes(notes):
    """[[height in feet, kind, feet of it], ...] from the survey's words for one site, longest first."""
    out = Counter()
    for note in notes:
        for m in re.finditer(r"(?<![\d/])(\d+)\s*'{0,2}\s*(?:oof|opf|of|-)\s*-?\s*(\d+)\s*(['\"])([^\d]*)", re.sub(r"\bOF\b", "of", note or "")):
            length, high, mark, words = int(m[1]), int(m[2]), m[3], m[4].lower()
            high = high / 12 if high >= 30 or mark == '"' and high > 12 else high   # 42' in the notes is 42 inches
            if length < 10 or not 2.5 <= high <= 16:
                continue
            out[round(high, 1), 1 if "black" in words else 2 if "green" in words else 0] += length
    return [[h, k, n] for (h, k), n in sorted(out.items(), key=lambda t: (-t[1], t[0]))]


def timber(notes):
    """The kind of a fence with no wire in it, from the words for its posts and rails, or None."""
    words = " ".join(n or "" for n in notes).lower()
    return 4 if "cedar" in words or "4 x 4" in words else 3 if re.search(r"vinyl rail|pipe rail", words) and not re.search(r"fence|#9|#6", words) else None


def assign(lines, courts, notes):
    """[(kind, height in feet)] for the lines of one site. lines are their lengths; courts says which run round a court."""
    wood = timber(notes)
    if wood:
        return [(wood, 3.5)] * len(lines)
    left = [list(c) for c in classes(notes)]
    if not left:
        return [(0, 6.0 if "barbed" in " ".join(n or "" for n in notes) else 5.0)] * len(lines)
    out = [None] * len(lines)
    for i in sorted(range(len(lines)), key=lambda i: (not courts[i], -lines[i])):
        room = [c for c in left if c[2] >= 0.6 * lines[i]] or [max(left, key=lambda c: c[2])]
        if courts[i]:
            tall = [c for c in left if c[0] >= 8 and c[2] > 0] or room
            best = max(tall, key=lambda c: (c[0], c[2]))
        else:
            best = min(room, key=lambda c: abs(c[2] - lines[i]))
        best[2] -= lines[i]
        out[i] = (best[1], best[0])
    return out


def build():
    import numpy as np
    import shapely
    from newton_streets.osm import load_extract
    proj = common.Projector()
    flat = lambda pts: np.reshape(proj.flat([tuple(p[:2]) for p in pts]), (-1, 2)) / 10  # noqa: E731

    def live(name):
        for f in json.loads((LIVE / f"{name}.geojson").read_text(encoding="utf-8"))["features"]:
            if f["geometry"]:
                yield f["properties"], f["geometry"]["type"], f["geometry"]["coordinates"]

    def points(name):
        for p, t, c in live(name):
            for q in [c] if t == "Point" else c:
                yield p, flat([q])[0]

    def lines(name):
        for p, t, c in live(name):
            for q in [c] if t == "LineString" else c:
                a = flat(q)
                if len(a) > 1 and shapely.LineString(a).length > 1:
                    yield p, a

    read = lambda name, root=CITY_OUT: common.read_gz(root / f"{name}.json.gz")["features"]  # noqa: E731
    line = lambda g: shapely.LineString(np.reshape(g, (-1, 2)) / 10)  # noqa: E731
    tenths = lambda a: [round(v * 10) for v in np.asarray(a).ravel()]  # noqa: E731
    paved = [shapely.Polygon(np.reshape(p[0], (-1, 2)) / 10, [np.reshape(h, (-1, 2)) / 10 for h in p[1:]])
             for c in common.read_gz(OUT / "ground/pavement.json.gz")["cells"] for p in c[2]]
    paved = shapely.STRtree(shapely.make_valid(np.asarray(paved, dtype=object)))
    curbs = [line(g) for f in read("pavement-edges") for g in f["g"] if len(g) >= 4]
    curb_tree = shapely.STRtree(curbs)
    edge = read("boundary", OSM_OUT)
    town = shapely.union_all([shapely.make_valid(q) for q in shapely.get_parts(shapely.polygonize([line(g) for f in edge for g in f["g"] if len(g) > 4]))])
    shapely.prepare(town)
    _, els = load_extract()
    tagged = [(e, e.get("tags", {})) for e in sorted(els, key=lambda e: (e["type"], e["id"])) if e["type"] in ("node", "way")]
    where = lambda e: flat([(e["lon"], e["lat"])])[0] if e["type"] == "node" else flat([(p["lon"], p["lat"]) for p in e["geometry"] if p])  # noqa: E731

    # ---- fences ----
    ways = [line(g).buffer(4, cap_style="flat") for f in [*read("paths", OSM_OUT), *read("sidewalks", OSM_OUT), *read("crossings", OSM_OUT)]
            if f["kind"] == "line" and f["tags"].get("highway") != "steps" for g in f["g"] if len(g) >= 4]
    ways += [line(g).buffer(9, cap_style="flat") for f in read("streets", OSM_OUT) if f["kind"] == "line" and f["tags"].get("highway") == "service" for g in f["g"] if len(g) >= 4]
    drives = OUT / "ground/driveways.json.gz"
    if drives.is_file():                                        # and where a driveway does
        for _, outline, *_ in common.read_gz(drives)["areas"]:
            xy = np.reshape(outline, (-1, 2)).cumsum(axis=0) / 10
            ways.append(shapely.make_valid(shapely.Polygon(xy)))
    gaps = shapely.STRtree(ways)
    courts = shapely.STRtree([shapely.make_valid(shapely.Polygon(np.reshape(f["g"][0], (-1, 2)) / 10)) for f in read("recreation") if f["p"].get("SPORT") in COURT])
    sites = defaultdict(list)
    for p, a in lines("fences"):
        sites[tuple(" ".join((p.get(k) or "").split()) for k in NOTES)].append(a)
    fences, tally = [], Counter()

    def put(kind, high, a):
        g = shapely.LineString(a)
        cut = [*ways_at(g), *paved.geometries[paved.query(g, predicate="intersects")]]
        for q in shapely.get_parts(g.difference(shapely.union_all(cut)) if cut else g):
            if q.geom_type == "LineString" and q.length >= 4:
                fences.append([kind, round(high * 10), *tenths(shapely.get_coordinates(q.simplify(0.15)))])
                tally[KINDS[kind]] += q.length / 5280

    def ways_at(g):
        """The paths that go through a fence, not the ones that run beside it."""
        for k in gaps.query(g, predicate="intersects"):
            if g.intersection(ways[k]).length < 30:
                yield ways[k]

    for notes, held in sites.items():
        near = [len(courts.query(shapely.LineString(a).interpolate(0.5, normalized=True).buffer(16), predicate="intersects")) > 0 for a in held]
        for a, (kind, high) in zip(held, assign([shapely.LineString(a).length for a in held], near, notes)):
            put(kind, high, a)
    for s in json.loads((ROOT / "data/newton/building-sites.json").read_text(encoding="utf-8"))["sites"]:
        for a in s["fences"]:
            put(KINDS.index("site fence"), s["fence_high"], np.reshape(a, (-1, 2)))
    known = shapely.STRtree([line(f[2:]) for f in fences])
    for e, t in tagged:
        b = t.get("barrier")
        if e["type"] != "way" or b not in ("fence", "wall", "hedge"):
            continue
        a = where(e)
        if len(a) < 2 or len(known.query(shapely.LineString(a).interpolate(0.5, normalized=True).buffer(8), predicate="intersects")) or not shapely.contains_xy(town, *a.mean(0)):
            continue
        made = f"{t.get('fence_type', '')} {t.get('material', '')}"
        kind = 7 if b == "hedge" or "hedge" in made else 8 if b == "wall" or "stone" in made else 5 if "wood" in made or "board" in made else 9 if re.search("metal|steel|bars|iron", made) else 0
        try:
            high = float(str(t.get("height", "")).split()[0]) * 3.2808
        except (ValueError, IndexError):
            high = {7: 5, 8: 3, 5: 6, 9: 4.5}.get(kind, 5)
        put(kind, high, a)

    for p, a in lines("trail-lines"):
        if p["Type"] == "Stone Wall":
            put(8, 2.5, a)

    # ---- storm drains, in the gutter ----
    drains, far = [], 0
    for _, q in points("drains"):
        pt = shapely.Point(q)
        g = curbs[curb_tree.nearest(pt)]
        d = g.distance(pt)
        if d > 8:
            far += 1
            continue
        s = g.project(pt)
        a, m, b = (shapely.get_coordinates(g.interpolate(v))[0] for v in (max(0, s - 2), s, min(g.length, s + 2)))
        u = (b - a) / (math.dist(a, b) or 1)
        for n in (np.array([-u[1], u[0]]), np.array([u[1], -u[0]])):
            at = m + n * 1.35
            if len(paved.query(shapely.Point(m + n * 2.6), predicate="intersects")):
                drains.append([*tenths(at), round(math.atan2(n[0], n[1]) * 1000)])
                break
    seen = set()
    drains = [d for d in sorted(drains) if (key := (d[0] // 30, d[1] // 30)) not in seen and not seen.add(key)]

    # ---- lamps the pole layer leaves out ----
    lamps = []
    for p, q in points("street-lights"):
        if p["LightType"] in LAMPS:
            on = shapely.Point(q)
            if len(paved.query(on, predicate="intersects")):    # mapped in the road: to the curb and 2 ft back
                g = curbs[curb_tree.nearest(on)]
                m = shapely.get_coordinates(g.interpolate(g.project(on)))[0]
                q = m + (m - q) / (math.dist(m, q) or 1) * 2
            lamps.append([LAMPS.index(p["LightType"]), *tenths(q)])

    # ---- things ----
    things = []
    spots = defaultdict(list)

    def facing(q, reach=60):
        """The way to the nearest path, sidewalk or street, clockwise from north, or 0."""
        k = towards.query_nearest(shapely.Point(q), max_distance=reach)
        if not len(k):
            return 0
        g = towards.geometries[k[0]]
        m = shapely.get_coordinates(g.interpolate(g.project(shapely.Point(q))))[0]
        return math.atan2(m[0] - q[0], m[1] - q[1]) if math.dist(m, q) > 0.5 else 0

    def add(kind, q, turn=None, text="", apart=12):
        if kind == "gazebo" and len(houses.query(shapely.Point(q).buffer(6), predicate="intersects")):
            return                                              # the state's outlines have it as a building
        if any(math.dist(q, o) < apart for o in spots[kind]) or not shapely.contains_xy(town, *q):
            return
        if kind not in ("bike share", "signal box", "mural") and len(paved.query(shapely.Point(q), predicate="intersects")):
            return
        spots[kind].append(tuple(q))
        things.append([THINGS.index(kind), *tenths(q), round((facing(q) if turn is None else turn) * 1000), text])

    towards = shapely.STRtree([line(g) for f in [*read("paths", OSM_OUT), *read("sidewalks", OSM_OUT), *read("streets", OSM_OUT)] if f["kind"] == "line" for g in f["g"] if len(g) >= 4]
                              + [line(g) for f in read("trails") for g in f["g"] if len(g) >= 4])
    houses = shapely.STRtree([shapely.union_all([shapely.make_valid(shapely.Polygon(np.reshape(p[0], (-1, 2)) / 10)) for p in b[5]])
                              for path in sorted((OUT / "tiles").glob("*.gz")) for b in common.read_gz(path)["b"]])
    def roomiest(q, turn, length):
        """Where a row of docks that long fits best within 45 ft of its point: off buildings first, then the road, then paths."""
        u, best = np.array([math.sin(turn), math.cos(turn)]), None
        n = np.array([u[1], -u[0]])
        walks = shapely.STRtree(ways)
        in_road = len(paved.query(shapely.Point(q), predicate="intersects")) > 0
        for along in range(-45, 46, 5):
            for out in range(-16, 17, 4):
                at = q + u * along + n * out
                row = shapely.LineString([at - u * length / 2, at + u * length / 2]).buffer(4, cap_style="flat")
                over = lambda tree: sum(tree.geometries[k].intersection(row).area for k in tree.query(row, predicate="intersects"))  # noqa: E731
                cost = 50 * over(houses) + (0 if in_road else 6 * over(paved)) + over(walks) + abs(along) + 2 * abs(out)
                if best is None or cost < best[0]:
                    best = (cost, at)
        return best[1]

    for p, q in points("trail-points"):
        kind = {"Bench": "bench", "Picnic Areas": "picnic table", "Kiosk": "kiosk", "Cons. Area Sign": "trail sign", "Trail Head": "trail sign", "Gazebo": "gazebo", "Bollard": "bollard"}.get(p["TYPE"]) \
            or ("gazebo" if (p["NAME"] or "").strip() == "Gazebo" else None)
        if kind:
            add(kind, q)
    for e, t in tagged:
        kind = {"bench": "bench", "bicycle_parking": "bike rack", "post_box": "post box", "drinking_water": "drinking fountain", "waste_basket": "bin"}.get(t.get("amenity")) \
            or ("picnic table" if t.get("leisure") == "picnic_table" else "flagpole" if t.get("man_made") == "flagpole" else None)
        if kind and not (kind == "bench" and e["type"] == "way"):
            q = where(e)
            add(kind, q if e["type"] == "node" else q.mean(0), apart=6)
    for p, q in points("signal-boxes"):
        title = " ".join((p["ShortText"] or "").split())
        title = "" if re.fullmatch(r"(.)\1*", title) else title          # one is filled with a single letter
        if "ompleted" in (p["Status"] or "") or (p["Year"] or 0) <= 2026 and title:
            add("signal box", q, text=title)
    bikes = json.loads(BIKES.read_text(encoding="utf-8"))
    for s in bikes["stations"]:
        g = flat([(s["lon"], s["lat"])])[0]
        if shapely.contains_xy(town, *g):
            k = curb_tree.query_nearest(shapely.Point(g))[0]
            c = curbs[k]
            at = c.project(shapely.Point(g))
            a, b = (shapely.get_coordinates(c.interpolate(v))[0] for v in (max(0, at - 5), min(c.length, at + 5)))
            turn = math.atan2(b[0] - a[0], b[1] - a[1])
            add("bike share", roomiest(g, turn, s["capacity"] * 2.5 + 6), turn, f"{s['capacity']} {s['name']}")
    for p, q in points("murals"):
        who = f", {p['Artist']}" if p["Artist"] else ""
        name = " ".join((p["Name"] or "").split())
        add("mural", q, 0, f"{'Mural' if name in ('', 'Untitled') else name}{who}{', ' + str(p['Year']) if p['Year'] else ''}", apart=1)

    guards = []
    for p, q in points("crossing-guards"):
        on = shapely.Point(q)
        g = curbs[curb_tree.nearest(on)]
        m = shapely.get_coordinates(g.interpolate(g.project(on)))[0]
        if len(paved.query(on, predicate="intersects")) or math.dist(m, q) < 2:     # on the sidewalk, facing the street
            s = g.project(on)
            a, b = (shapely.get_coordinates(g.interpolate(v))[0] for v in (max(0, s - 2), min(g.length, s + 2)))
            n = np.array([-(b - a)[1], (b - a)[0]]) / (math.dist(a, b) or 1)
            n = -n if len(paved.query(shapely.Point(m + n * 3), predicate="intersects")) else n
            q = m + n * 2.5
        guards.append([*tenths(q), round(math.atan2(m[0] - q[0], m[1] - q[1]) * 1000)])

    docks = []
    for p, t, c in live("docks"):
        for ring in [c[0]] if t == "Polygon" else [q[0] for q in c]:
            docks.append(tenths(flat(ring)[:-1]))
    have = shapely.STRtree([shapely.Polygon(np.reshape(d, (-1, 2)) / 10) for d in docks])
    for e, t in tagged:
        if t.get("man_made") == "pier" and e["type"] == "way":
            a = where(e)
            g = shapely.Polygon(a) if len(a) > 3 and math.dist(a[0], a[-1]) < 0.1 else shapely.LineString(a).buffer(2.5, cap_style="flat")
            if g.geom_type == "Polygon" and g.area > 20 and shapely.contains_xy(town.buffer(100), g.centroid.x, g.centroid.y) and not len(have.query(g, predicate="intersects")):
                docks.append(tenths(shapely.get_coordinates(g.exterior)[:-1]))

    crossings = []
    mapped = [line(g) for f in read("crossings", OSM_OUT) if f["kind"] == "line" for g in f["g"] if len(g) >= 4]
    mapped = shapely.STRtree(mapped + [shapely.Point(f["g"][0] / 10, f["g"][1] / 10) for f in read("crossings", OSM_OUT) if f["kind"] == "point"])
    for p, a in lines("crosswalks"):
        g = shapely.LineString(a)
        if p["Type_"] == "Removed" or not 14 < g.length < 130 or len(mapped.query(g.interpolate(0.5, normalized=True).buffer(25), predicate="intersects")):
            continue
        crossings.append([{"Continental": "zebra", "Ladder": "ladder", "Decorative": "lines", "Solid": "zebra"}.get(p["Type_"], "lines"), *tenths([a[0], a[-1]])])

    common.write_gz(FILE, common.header(
        schema=SCHEMA, what=__doc__.split("--check    # check the committed file; standard library only\n\n")[1].strip(), notice=CITY_NOTICE,
        attribution=f"{OSM_ATTRIBUTION}; Bluebikes", license=OSM_NOTICE, kinds=KINDS, lamp_kinds=LAMPS, thing_kinds=THINGS, bluebikes=bikes["retrieved"],
        fences=sorted(fences), drains=drains, lamps=sorted(lamps), things=sorted(things), guards=sorted(guards), docks=docks, crossings=crossings))
    print("fences:", ", ".join(f"{v:.1f} miles {k}" for k, v in tally.most_common()), f"· {far} drains away from any street")
    check()


NOTES = ("Post", "Post2", "Post3", "Rail", "Rail2", "Rail3", *(f"Type{i}" for i in range(1, 19)))


def fetch():
    """Bluebikes' public station list: name, place and number of docks."""
    from newton_streets.fetch import get, now
    d = json.loads(get(BIKES_URL))["data"]["stations"]
    BIKES.parent.mkdir(parents=True, exist_ok=True)
    BIKES.write_text(json.dumps(dict(url=BIKES_URL, retrieved=now(), stations=[{k: s[k] for k in ("name", "lat", "lon", "capacity")} for s in d])), encoding="utf-8")


def check():
    d = common.read_gz(FILE)
    for k, high, *line in d["fences"]:
        if not (0 <= k < len(KINDS) and 20 <= high <= 160 and len(line) >= 4 and len(line) % 2 == 0):
            raise SystemExit("FAIL details.json.gz: a fence is out of range")
    if any(not 0 <= t[0] < len(THINGS) for t in d["things"]) or any(not 0 <= v[0] < len(LAMPS) for v in d["lamps"]):
        raise SystemExit("FAIL details.json.gz: an unknown kind")
    n = Counter(THINGS[t[0]] for t in d["things"])
    print(f"{FILE.relative_to(ROOT).as_posix()}: {len(d['fences'])} fences, {len(d['drains'])} storm drains, {len(d['lamps'])} lamps, {len(d['docks'])} docks, "
          f"{len(d['crossings'])} more crosswalks, {', '.join(f'{v} {k}' for k, v in n.most_common())}, {FILE.stat().st_size:,} bytes")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--fetch", action="store_true", help="download Bluebikes' station list first")
    ap.add_argument("--only", action="store_true", help="with --fetch: download, and build later")
    a = ap.parse_args(argv)
    if a.fetch:
        fetch()
    if a.only:
        return
    check() if a.check else build()


if __name__ == "__main__":
    main()
