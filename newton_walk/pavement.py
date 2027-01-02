"""Build data/newton/walk/ground/: the street surface and sidewalks the Walk draws.

    python -m newton_walk.pavement            # write the files (needs the build libraries and sources)
    python -m newton_walk.pavement --check    # check the committed files; standard library only

pavement.json.gz   The City of Newton's street pavement polygons, cut into 500 ft cells. This is the City's
                   own mapped road surface, with its real corners, medians and turning circles.
sidewalks.json.gz  walks: OpenStreetMap sidewalk lines as strips, with the part over the City pavement cut away.
                   The strip width is 5 ft unless OpenStreetMap gives one, which is illustration. state: strips
                   for street sides OpenStreetMap maps no sidewalk on, at the width the MassDOT Road Inventory
                   records, placed where MassDOT traced one from aerial photos, else by estimate. Where the City's own
                   survey of its sidewalks has the street, it decides whether there is one, what it is made of (the last
                   item) and whether grass lies between it and the curb. fronts: the ground
                   between the curb and a shop's lot, paved in the Walk, which is illustration. This file is
                   derived from OpenStreetMap, so it is offered under the ODbL.
beyond.json.gz     cells: the streets past the city line, as OpenStreetMap maps them, widened (newton_walk.beyond) and cut
                   into the same 500 ft cells. The widths are illustration. lines: their middles, for lane paint.
"""
import argparse
import gzip
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from newton_streets import CITY_CREDIT, CITY_NOTICE, CITY_OUT, OSM_NOTICE, OSM_OUT, common, sources  # noqa: E402
from newton_walk import OUT, SCHEMA, beyond  # noqa: E402

PAVEMENT, SIDEWALKS, BEYOND = (OUT / f"ground/{name}.json.gz" for name in ("pavement", "sidewalks", "beyond"))
GRADES = OUT / "ground/grades.json.gz"
SOURCE = "Streets/StreetsPavement.geojson"
CELL = 5000          # tenths of a foot
WALK_FT = 5.0


def polygons(geom, least):
    """[[outer, hole, ...], ...] as flat integer rings, slivers under `least` square tenths left out."""
    out = []
    for g in getattr(geom, "geoms", [geom]):
        if g.geom_type != "Polygon" or g.area < least:
            continue
        rings = []
        for ring in (g.exterior, *g.interiors):
            flat, last = [], None
            for x, y in list(ring.coords)[:-1]:
                p = (round(x), round(y))
                if p != last:
                    flat += p
                    last = p
            if len(flat) >= 6:
                rings.append(flat)
            elif not rings:
                break
        if rings:
            out.append(rings)
    return out


def unholed(geom):
    """The polygon parts of a strip; one that closes a loop is cut in two, since a sidewalk is tested by its outline."""
    import shapely
    out = []
    for g in shapely.get_parts(geom):
        if g.geom_type != "Polygon":
            continue
        if g.interiors:
            x0, y0, x1, y1 = g.bounds
            mid = shapely.Polygon(g.interiors[0]).centroid.x
            out += [q for a, b in ((x0, mid), (mid, x1)) for q in unholed(g.intersection(shapely.box(a, y0, b, y1)))]
        else:
            out.append(g)
    return out


def tilted(mouth):
    """The sloping ground at a driveway's mouth, in tenths: 3 ft in from the curb, on the left of it."""
    import shapely
    ax, ay, bx, by = mouth
    n = ((bx - ax) ** 2 + (by - ay) ** 2) ** 0.5 or 1
    u, v = -(by - ay) / n * 30, (bx - ax) / n * 30
    return shapely.Polygon([(ax, ay), (bx, by), (bx + u, by + v), (ax + u, ay + v)])


def banks(near):
    """The fine ground that climbs more than one foot in two, in tenths, where it touches a shape."""
    import numpy as np
    import shapely
    out, d = [], common.read_gz(GRADES)
    shapely.prepare(near)
    for i, j, v in d["cells"]:
        square = shapely.box(*(q * d["cell_ft"] * 10 for q in (i, j, i + 1, j + 1)))
        if not near.intersects(square):
            continue
        n = round(len(v) ** 0.5)
        z = np.reshape(v, (n, n)).copy()
        z[:, 0] = np.cumsum(z[:, 0])
        z, s = np.cumsum(z, axis=1), d["cell_ft"] * 10 / (n - 1)
        corners = np.stack([z[:-1, :-1], z[:-1, 1:], z[1:, :-1], z[1:, 1:]])
        b, a = np.nonzero(np.ptp(corners, axis=0) > 0.5 * s)
        x, y = i * d["cell_ft"] * 10 + a * s, j * d["cell_ft"] * 10 + b * s
        out += list(shapely.box(x, y, x + s, y + s))
    return shapely.union_all(out).buffer(40).buffer(-30)


def cut(surface, least=200):
    """[[east, north, polygons], ...]: a surface in 500 ft cells."""
    from shapely.geometry import box
    import shapely
    x0, y0, x1, y1 = (int(v // CELL) for v in surface.bounds)
    # In strips first: the City's surface is one polygon with thousands of holes.
    cells = []
    for i in range(x0, x1 + 1):
        strip = shapely.intersection(surface, box(i * CELL, y0 * CELL, (i + 1) * CELL, (y1 + 1) * CELL))
        if strip.is_empty:
            continue
        for j in range(y0, y1 + 1):
            polys = polygons(shapely.intersection(strip, box(i * CELL, j * CELL, (i + 1) * CELL, (j + 1) * CELL)), least)
            if polys:
                cells.append([i, j, polys])
    return cells


def build():
    import numpy as np
    import shapely
    from shapely.geometry import shape
    from newton_walk import walks as unmapped
    path = sources.CITY_DIR / SOURCE
    proj = common.Projector()

    def local(xy):
        x, y = proj.t.transform(xy[:, 0], xy[:, 1])
        return np.column_stack([(x - proj.origin[0]) * 10, (y - proj.origin[1]) * 10])

    features = json.loads(path.read_text(encoding="utf-8-sig"))["features"]
    geoms = shapely.transform([shape(f["geometry"]) for f in features], local)
    surface = shapely.union_all(shapely.make_valid(geoms))
    surface = shapely.make_valid(surface.simplify(3))
    # Where a bridge carries a road, the deck has the pavement (newton_walk.grades). What passes under it keeps its own.
    found = common.read_gz(GRADES)["decks"]
    decks = [(d["kind"], shapely.Polygon(np.reshape(d["ring"], (-1, 2))), d["along"]) for d in found]
    widths = json.loads((CITY_OUT / "road-widths.json").read_text(encoding="utf-8"))["ways"]
    centres = common.read_gz(OUT / "ground/centrelines.json.gz")["ways"]
    below = [shapely.LineString(np.reshape(g, (-1, 2))).buffer(widths.get(f["id"], [30])[0] * 5 + 60, cap_style="flat")
             for f in common.read_gz(OSM_OUT / "streets.json.gz")["features"] if f["kind"] == "line" and not f["tags"].get("bridge")
             for g in centres.get(f["id"], f["g"]) if len(g) >= 4]
    outer = beyond.ways()
    below += [shapely.LineString(xy * 10).buffer(beyond.width(t) * 5 + 60, cap_style="flat") for _, t, xy, *_ in outer if t.get("bridge", "no") == "no"]
    below_tree, carried = shapely.STRtree(below), []
    for d, (kind, ring, _) in zip(found, decks):
        if d.get("hidden"):
            carried.append(ring)
        elif kind in ("road", "fast"):
            under = below_tree.geometries[below_tree.query(ring, predicate="intersects")]
            carried.append(ring.difference(shapely.union_all(under)) if len(under) else ring)
    carried = shapely.union_all(carried)
    surface = shapely.make_valid(surface.difference(carried))
    # Past the city line: the streets of both extracts, in feet and then in tenths.
    streets = [(f["id"], f["tags"], np.reshape(centres.get(f["id"], [g])[0] if len(f["g"]) == 1 else g, (-1, 2)) / 10)
               for f in common.read_gz(OSM_OUT / "streets.json.gz")["features"] if f["kind"] == "line" and f["tags"].get("highway") != "service"
               for g in f["g"] if len(g) >= 4]
    laid = shapely.transform(beyond.strips(streets + outer), lambda q: q * 10).simplify(3)
    # Side by side at two levels, the drawn widths of a highway and its ramp lap over the bank between them: none is laid there.
    past = cut(shapely.make_valid(laid.difference(shapely.union_all([carried, surface, banks(laid)]))))
    common.write_gz(BEYOND, common.header(
        schema=SCHEMA, what=__doc__.split("beyond.json.gz     ")[1].strip().replace("\n                  ", ""), notice=OSM_NOTICE,
        license="ODbL 1.0", credit="OpenStreetMap contributors", cell=CELL, count=len(past), cells=past,
        lines=[[way, {**{k: t[k] for k in ("highway", "lanes", "oneway", "bridge") if k in t}, "pavement_ft": beyond.width(t)}, [round(v * 10) for v in xy.ravel()]]
               for way, t, xy, *_ in outer]))
    cells = cut(surface)
    common.write_gz(PAVEMENT, common.header(
        schema=SCHEMA, what=__doc__.split("pavement.json.gz   ")[1].split("sidewalks.json.gz")[0].replace("\n                  ", ""),
        credit=CITY_CREDIT, notice=CITY_NOTICE, url=f"{sources.CITY_REPO}/blob/{sources.CITY_COMMIT}/{SOURCE}",
        source_sha256=common.sha256_file(path), cell=CELL, count=len(cells), cells=cells))
    # A sidewalk along the curb gives way to the first 3 ft of a driveway, which slope (newton_aerial/driveways.py).
    drives = OUT / "ground/driveways.json.gz"
    slopes = [s for m in common.read_gz(drives)["mouths"] for s in [tilted(m)]] if drives.is_file() else []
    parts = np.asarray([shapely.Polygon(*(lambda r: (r[0], r[1:]))([np.reshape(q, (-1, 2)) for q in p]))
                        for _, _, polys in cells for p in polys], dtype=object)
    parts = shapely.make_valid(parts)
    bare, parts = parts, np.asarray([*parts, *slopes], dtype=object)
    tree = shapely.STRtree(parts)
    walks, whole = [], []
    for f in common.read_gz(OSM_OUT / "sidewalks.json.gz")["features"]:
        if f["kind"] != "line":
            continue
        try:
            width = float(f["tags"].get("width", "").split()[0]) * 3.2808
        except (ValueError, IndexError):
            width = WALK_FT
        width = width if 3 <= width <= 25 else WALK_FT
        lines = shapely.MultiLineString([np.reshape(g, (-1, 2)) for g in f["g"] if len(g) >= 4])
        strip = lines.buffer(width * 5, cap_style="flat", join_style="mitre", mitre_limit=2)
        for kind, ring, along in decks:         # a sidewalk that goes over a bridge is the deck's
            if kind != "path" and lines.intersects(ring):
                xy = shapely.get_coordinates(lines.intersection(ring))
                run = xy[-1] - xy[0]
                if abs(run @ np.asarray(along)) > 0.7 * np.hypot(*run):
                    strip = strip.difference(ring)
        whole.append(strip)
        near = tree.query(strip, predicate="intersects")
        if len(near):
            strip = strip.difference(shapely.union_all(parts[near]))
        polys = polygons(shapely.make_valid(strip), 1000)
        if polys:
            walks.append([f["id"], f["tags"].get("surface", ""), polys])
    # The sides OpenStreetMap leaves out, from the state's widths, each clear of the pavement and of the strips before it.
    looked = unmapped.survey()
    added, fronts, miles = unmapped.build(bare, whole, looked)
    laid = np.asarray(whole + [g for _, _, g in added], dtype=object)
    spans = shapely.union_all([ring for kind, ring, _ in decks if kind in ("road", "fast")])
    shapely.prepare(spans)
    fronts = [g.difference(spans) if g.intersects(spans) else g for g in fronts]
    laid_tree = shapely.STRtree(laid)

    def clear(g, before):
        near, over = tree.query(g, predicate="intersects"), laid_tree.query(g, predicate="intersects")
        cut = [*parts[near], *laid[over[over < before]]]
        return shapely.make_valid(g.difference(shapely.union_all(cut)) if cut else g)

    # What each is made of: OpenStreetMap's word, else the City survey's.
    ids = {id_ for id_, _, _ in walks}
    uncut = {f["id"]: g for f, g in zip((f for f in common.read_gz(OSM_OUT / "sidewalks.json.gz")["features"] if f["kind"] == "line"), whole) if f["id"] in ids}
    for row, made in zip(walks, unmapped.surfaces([uncut[r[0]] for r in walks], looked)):
        row[1] = row[1] or made
    state = []
    for k, (way, width, g) in enumerate(added):
        polys = polygons(shapely.MultiPolygon(unholed(clear(g, len(whole) + k))), 1000)
        if polys:
            state.append([way, width, polys, unmapped.surfaces([g], looked)[0]])
    paved = polygons(shapely.MultiPolygon([q for g in shapely.get_parts(shapely.union_all(fronts)) for q in unholed(clear(g, len(laid)))]), 1000)
    common.write_gz(SIDEWALKS, common.header(
        schema=SCHEMA, what=__doc__.split("sidewalks.json.gz  ")[1].strip().replace("\n                  ", ""), notice=OSM_NOTICE,
        license="ODbL 1.0", credit=f"Pavement outline: {CITY_CREDIT}. Sidewalk widths under state: MassDOT Road Inventory and traced sidewalks.",
        count=len(walks), state_miles=miles, walks=walks, state=state, fronts=paved))
    check()


def check():
    p, w, b = common.read_gz(PAVEMENT), common.read_gz(SIDEWALKS), common.read_gz(BEYOND)
    if p["notice"] != CITY_NOTICE or w["notice"] != OSM_NOTICE or b["notice"] != OSM_NOTICE:
        raise SystemExit("FAIL a ground file lacks its notice")
    if p["count"] != len(p["cells"]) or w["count"] != len(w["walks"]) or b["count"] != len(b["cells"]):
        raise SystemExit("FAIL a ground file's count differs from its rows")
    known = {f["id"] for f in common.read_gz(OSM_OUT / "sidewalks.json.gz")["features"]}
    if not {r[0] for r in w["walks"]} <= known:
        raise SystemExit("FAIL sidewalks.json.gz names a way that is not in data/newton/osm/sidewalks.json.gz")
    streets = {f["id"] for f in common.read_gz(OSM_OUT / "streets.json.gz")["features"]}
    if not {r[0].split(":")[0] for r in w["state"]} <= streets:
        raise SystemExit("FAIL sidewalks.json.gz names a way that is not in data/newton/osm/streets.json.gz")
    print(f"{len(w['walks']):,} mapped sidewalks, {len(w['state']):,} from the state's widths, {len(w['fronts']):,} shop fronts; miles {w['state_miles']}")
    for path in (PAVEMENT, SIDEWALKS, BEYOND):
        print(f"{path.relative_to(ROOT).as_posix()}: {path.stat().st_size:,} bytes, sha256 "
              f"{hashlib.sha256(path.read_bytes()).hexdigest()[:12]}")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    check() if ap.parse_args(argv).check else build()


if __name__ == "__main__":
    main()
