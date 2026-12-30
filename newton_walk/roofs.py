"""Build two small files the Walk shapes its buildings from.

    python -m newton_walk.roofs

data/newton/walk/fronts/roofs.json.gz    From the LiDAR table (newton_lidar): per structure, whether the roof is
    flat or pitched, how far it rises from the eaves, and any steeple or cupola with its place, width and top.
    Also the wall material of the few landmarks in data/newton/landmarks.csv, each with its published source, and
    the class to draw one as where its assessor record misleads (an old railroad station with a restaurant in it).
    A pitched roof on an outline too wide or too irregular for one ridge also gets the outline of its upper
    edge, the footprint pulled in, so that it can be drawn sloping on every side.
data/newton/walk/fronts/walls.json.gz    From OpenStreetMap, under the ODbL: wall material and roof shape where a
    mapper recorded them, joined to the structure that holds the middle of the mapped building.
"""
import csv
import gzip
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from newton_walk import OUT, SCHEMA, attached  # noqa: E402

HEIGHTS, PARTS = ROOT / "data/newton/lidar-heights.csv", ROOT / "data/newton/lidar-parts.csv"
ROOFS, WALLS = OUT / "fronts/roofs.json.gz", OUT / "fronts/walls.json.gz"


def tenths(v):
    return round(float(v) * 10) if v else 0


def save(path, doc):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(gzip.compress(json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode(), 9, mtime=0))
    print(f"{path.relative_to(ROOT).as_posix()}: {len(doc['rows'])} rows, {path.stat().st_size:,} bytes")


def upper_edge(g):
    """The rings of the footprint pulled in by most of its half width, or [] when nothing is left."""
    import shapely
    reach = shapely.maximum_inscribed_circle(g, tolerance=1).length
    for share in (0.8, 0.6, 0.4):
        inner = g.buffer(-min(28, reach * share), join_style="mitre", mitre_limit=2).simplify(0.5)
        polys = [p for p in getattr(inner, "geoms", [inner]) if p.geom_type == "Polygon" and p.area > 12]
        if polys and all(not p.interiors for p in polys):
            return [[round(v * 10) for xy in p.exterior.coords[:-1] for v in xy] for p in polys]
    return []


def main(argv=None):
    import numpy as np
    import shapely
    import massgis
    from massgis import structures
    from newton_streets import OSM_NOTICE, common, sources
    from newton_streets.osm import load_extract, rep_point
    city, town = massgis.town("newton")
    _, kept, _, geoms = structures.load(city, town)
    geoms = shapely.transform(geoms, lambda q: q - city.grid.origin)
    # Each part of an outline drawn in parts has its own roof.
    cut = attached.parts()
    whole = [(k["source_row"], g) for k, g in zip(kept, geoms) if k["source_row"] not in cut]
    kept, geoms = zip(*(whole + [(int(p["source_row"]), attached.polygon(p)) for held in cut.values() for p in held]))
    kept, geoms = [dict(source_row=n) for n in kept], np.asarray(geoms, dtype=object)
    # A tower on a house is nearly always a tree over the roof, so only churches and public buildings keep one.
    fronts = json.loads(gzip.decompress((OUT / "fronts/fronts.json.gz").read_bytes()))
    civic = {row for row, parcel, main, *_ in fronts["structures"] if main and fronts["fronts"][fronts["parcels"][parcel][6]] == "civic"}
    table = {}
    for path in (HEIGHTS, PARTS):
        with path.open(encoding="utf-8", newline="") as f:
            table |= {int(r["source_row"]): r for r in csv.DictReader(f)}
    rows = []
    for k, g in zip(kept, geoms):
        r = table[k["source_row"]]
        if not r["roof"]:
            continue
        box = g.minimum_rotated_rectangle
        x, y = box.exterior.coords.xy
        sides = sorted(np.hypot(np.diff(x), np.diff(y)))
        hard = g.geom_type != "Polygon" or bool(g.interiors) or sides[0] > 48 or g.area / box.area < 0.6
        edge = upper_edge(g) if r["roof"] == "pitched" and hard and g.geom_type == "Polygon" else []
        tower = [tenths(r["tower_e"]), tenths(r["tower_n"]), tenths(r["tower_w"]), tenths(r["tower_ft"])] if r["tower_ft"] and k["source_row"] in civic else 0
        rise = 0
        if r["roof"] == "pitched":
            reach = min(28, 0.8 * shapely.maximum_inscribed_circle(g, tolerance=1).length) if edge else sides[0] / 2
            rise = min(float(r["rise_ft"]), 1.1 * reach * np.tan(np.radians(float(r["slope_deg"]))))
        rows.append([k["source_row"], int(r["roof"] == "pitched"), tenths(rise), tower, edge])
    with (ROOT / "data/newton/landmarks.csv").open(encoding="utf-8", newline="") as f:
        landmarks = {r["loc_id"]: r for r in csv.DictReader(f)}
    marks = [[row, *(landmarks[fronts["parcels"][parcel][0]][k] for k in ("material", "source_url", "drawn_as", "stories"))]
             for row, parcel, main, *_ in fronts["structures"] if main and fronts["parcels"][parcel][0] in landmarks]
    if {m[2] for m in marks} != {r["source_url"] for r in landmarks.values()} or len(marks) < len(landmarks):
        raise SystemExit("data/newton/landmarks.csv names a parcel with no building")
    save(ROOFS, dict(landmarks=marks, schema=SCHEMA, snapshot=town.snapshot, source="data/newton/lidar-heights.csv", unit="0.1 ft",
                     fields=["source_row", "pitched", "rise", "tower [east, north, width, top above ground] or 0", "upper edge rings"],
                     rows=rows))
    # What a mapper recorded for a building holds for each of its levels.
    level = {}
    for held in cut.values():
        for p in held:
            level[int(p["source_row"])] = [int(q["source_row"]) for q in held if q is p or (p["stepped"] == q["stepped"] == "1" and
                                           q["parcel_source_row"] == p["parcel_source_row"])]
    _, els = load_extract()
    proj, tree, found = common.Projector(), shapely.STRtree(geoms), {}
    for e in els:
        t = e.get("tags", {})
        if "building" not in t or not (t.get("building:material") or t.get("roof:shape")):
            continue
        at = rep_point(e)
        if at is None:
            continue
        x, y = proj.point(at[1], at[0])
        for i in tree.query(shapely.Point(x / 10, y / 10), predicate="within"):
            for n in level.get(kept[i]["source_row"], [kept[i]["source_row"]]):
                found[n] = [n, t.get("building:material", ""), t.get("roof:shape", ""), f"{e['type']}/{e['id']}"]
    save(WALLS, dict(schema=SCHEMA, notice=OSM_NOTICE, license="ODbL 1.0", extract_sha256=sources.register()["osm"]["sha256"],
                     fields=["source_row", "building:material", "roof:shape", "osm"], rows=sorted(found.values())))
    return 0


if __name__ == "__main__":
    sys.exit(main())
