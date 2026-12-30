"""Attached buildings that MassGIS outlines as one, cut apart at the lot lines.

A row of shops is often a single MassGIS outline over several lots, each lot holding its own building with its own
assessor record, height and front. The Walk draws them apart. An outline is cut where it is the largest structure on
two or more lots, holds at least 400 square feet and 8 percent of itself on each, and the assessor records floor area
on each. What lies outside those lots (a step into the sidewalk, a sliver over a lot line) goes to the piece it
touches most.

newton_lidar.measure cuts such an outline (`pieces`), and cuts any large building again where its roof steps by a
storey or more (newton_lidar/levels.py). It writes every part, with its outline, lot and height, to
data/newton/lidar-parts.csv, and the Walk's builders read them from there (`parts`).

A part is numbered source_row + 100000, + 200000 and so on. Its MassGIS id is still the whole outline's. The rest of the
project (the atlas, the parcel map, the footprint table) keeps the MassGIS outlines whole.
"""
import csv
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data/newton"
STEP, MIN_SQFT, MIN_SHARE = 100000, 400, 8


def rows(name):
    with (DATA / name).open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def lots():
    """{source_row: [parcel source_row, ...]}, largest share first, for the outlines to cut."""
    parcels = {r["source_row"]: r for r in rows("parcels.csv")}
    floor = defaultdict(float)
    for r in rows("assessor.csv"):
        floor[r["loc_id"]] += float(r["bld_area"] or 0)
    over, largest = defaultdict(list), {}
    for r in rows("building-parcel-overlaps.csv"):
        area, lot = float(r["intersection_sqft"]), r["parcel_source_row"]
        over[r["source_row"]].append((area, float(r["footprint_share_pct"]), lot))
        if area > largest.get(lot, (0,))[0]:
            largest[lot] = (area, r["source_row"])
    out = {}
    for row, held in over.items():
        good = [(a, lot) for a, share, lot in held if a >= MIN_SQFT and share >= MIN_SHARE and largest[lot][1] == row
                and floor[parcels[lot]["loc_id"]] > 0]
        if len(good) > 1:
            out[int(row)] = [int(lot) for _, lot in sorted(good, reverse=True)]
    return out


def parts():
    """{source_row: [row of lidar-parts.csv, ...]}, for every outline the Walk draws in parts."""
    out = defaultdict(list)
    for r in rows("lidar-parts.csv"):
        out[int(r["source_row"]) % STEP].append(r)
    return dict(out)


def polygon(part):
    """The outline of a part, in local feet."""
    import shapely
    return shapely.from_wkt(part["outline"])


def pieces(city, town, kept, geoms):
    """{source_row: [(parcel source_row, polygon), ...]}, largest first, in the grid the geometry came in."""
    import shapely
    from massgis import common
    land, _ = common.shapes(common.reader(common.members(common.archive(town.parcel_archive), town.parcels)),
                            town.parcels, city.grid)
    at, out = {k["source_row"]: g for k, g in zip(kept, geoms)}, {}
    for row, held in lots().items():
        g = at[row]
        cut = [max(shapely.get_parts(shapely.intersection(g, land[lot - 1])), key=lambda p: p.area) for lot in held]
        for q in sorted(shapely.get_parts(shapely.difference(g, shapely.union_all(cut))), key=lambda p: -p.area):
            if q.area < 0.5:
                continue
            touch = [c.buffer(0.5).intersection(q).area for c in cut]
            best = max(range(len(cut)), key=lambda i: touch[i]) if max(touch) > 0 else min(range(len(cut)), key=lambda i: cut[i].distance(q))
            cut[best] = shapely.union(cut[best], q)
        done = []
        for lot, c in zip(held, cut):
            c = max(shapely.get_parts(c.buffer(0.05, join_style="mitre").buffer(-0.05, join_style="mitre")), key=lambda p: p.area)
            done.append((lot, c))
        out[row] = done
    return out
