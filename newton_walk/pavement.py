"""Build data/newton/walk/ground/: the street surface and sidewalks the Walk draws.

    python -m newton_walk.pavement            # write both files (needs the build libraries and sources)
    python -m newton_walk.pavement --check    # check the committed files; standard library only

pavement.json.gz   The City of Newton's street pavement polygons, cut into 500 ft cells. This is the City's
                   own mapped road surface, with its real corners, medians and turning circles.
sidewalks.json.gz  OpenStreetMap sidewalk lines as strips, with the part over the City pavement cut away.
                   The strip width is 5 ft unless OpenStreetMap gives one, which is illustration. This file
                   is derived from OpenStreetMap, so it is offered under the ODbL.
"""
import argparse
import gzip
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from newton_streets import CITY_CREDIT, CITY_NOTICE, OSM_NOTICE, OSM_OUT, common, sources  # noqa: E402
from newton_walk import OUT, SCHEMA  # noqa: E402

PAVEMENT, SIDEWALKS = OUT / "ground/pavement.json.gz", OUT / "ground/sidewalks.json.gz"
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


def build():
    import numpy as np
    import shapely
    from shapely.geometry import box, shape
    path = sources.CITY_DIR / SOURCE
    proj = common.Projector()

    def local(xy):
        x, y = proj.t.transform(xy[:, 0], xy[:, 1])
        return np.column_stack([(x - proj.origin[0]) * 10, (y - proj.origin[1]) * 10])

    features = json.loads(path.read_text(encoding="utf-8-sig"))["features"]
    geoms = shapely.transform([shape(f["geometry"]) for f in features], local)
    surface = shapely.union_all(shapely.make_valid(geoms))
    surface = shapely.make_valid(surface.simplify(3))
    x0, y0, x1, y1 = (int(v // CELL) for v in surface.bounds)
    # Cut in strips first: the City's surface is one polygon with thousands of holes.
    cells = []
    for i in range(x0, x1 + 1):
        strip = shapely.intersection(surface, box(i * CELL, y0 * CELL, (i + 1) * CELL, (y1 + 1) * CELL))
        if strip.is_empty:
            continue
        for j in range(y0, y1 + 1):
            polys = polygons(shapely.intersection(strip, box(i * CELL, j * CELL, (i + 1) * CELL, (j + 1) * CELL)), 200)
            if polys:
                cells.append([i, j, polys])
    common.write_gz(PAVEMENT, common.header(
        schema=SCHEMA, what=__doc__.split("pavement.json.gz   ")[1].split("sidewalks.json.gz")[0].replace("\n                  ", ""),
        credit=CITY_CREDIT, notice=CITY_NOTICE, url=f"{sources.CITY_REPO}/blob/{sources.CITY_COMMIT}/{SOURCE}",
        source_sha256=common.sha256_file(path), cell=CELL, count=len(cells), cells=cells))
    parts = np.asarray([shapely.Polygon(*(lambda r: (r[0], r[1:]))([np.reshape(q, (-1, 2)) for q in p]))
                        for _, _, polys in cells for p in polys], dtype=object)
    parts = shapely.make_valid(parts)
    tree = shapely.STRtree(parts)
    walks = []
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
        near = tree.query(strip, predicate="intersects")
        if len(near):
            strip = strip.difference(shapely.union_all(parts[near]))
        polys = polygons(shapely.make_valid(strip), 1000)
        if polys:
            walks.append([f["id"], f["tags"].get("surface", ""), polys])
    common.write_gz(SIDEWALKS, common.header(
        schema=SCHEMA, what=__doc__.split("sidewalks.json.gz  ")[1].strip().replace("\n                  ", ""), notice=OSM_NOTICE,
        license="ODbL 1.0", credit=f"Pavement outline: {CITY_CREDIT}", count=len(walks), walks=walks))
    check()


def check():
    p, w = common.read_gz(PAVEMENT), common.read_gz(SIDEWALKS)
    if p["notice"] != CITY_NOTICE or w["notice"] != OSM_NOTICE:
        raise SystemExit("FAIL a ground file lacks its notice")
    if p["count"] != len(p["cells"]) or w["count"] != len(w["walks"]):
        raise SystemExit("FAIL a ground file's count differs from its rows")
    known = {f["id"] for f in common.read_gz(OSM_OUT / "sidewalks.json.gz")["features"]}
    if not {r[0] for r in w["walks"]} <= known:
        raise SystemExit("FAIL sidewalks.json.gz names a way that is not in data/newton/osm/sidewalks.json.gz")
    for path in (PAVEMENT, SIDEWALKS):
        print(f"{path.relative_to(ROOT).as_posix()}: {path.stat().st_size:,} bytes, sha256 "
              f"{hashlib.sha256(path.read_bytes()).hexdigest()[:12]}")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    check() if ap.parse_args(argv).check else build()


if __name__ == "__main__":
    main()
