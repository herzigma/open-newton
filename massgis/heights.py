"""Join the LiDAR heights to the footprint rows.

newton/lidar_heights.py measures a height for each MassGIS structure from USGS 3DEP LiDAR and writes
the profile's lidar_heights table, keyed by snapshot and source row. This module copies the height, its
basis and the flight date onto the footprint. A structure the method stopped on keeps an empty height.
Called by massgis.structures. Without the table every height is left empty and the build still runs.
"""
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UNITS = "ft above ground"
BASIS = "USGS 3DEP LiDAR, roof above the ground beside the building, steeples, cupolas and rooftop equipment left out"


def join(city, town, footprints, fgeoms):
    """Fill the height columns of footprint rows in place. Returns validation extras."""
    path = ROOT / town.lidar_heights if town.lidar_heights else None
    if path is None or not path.is_file():
        return dict(heights="not used: no LiDAR height table")
    with path.open(encoding="utf-8", newline="") as f:
        table = {r["source_row"]: r for r in csv.DictReader(f)}
    n = 0
    for f in footprints:
        r = table.get(str(f["source_row"]))
        if r is None:
            continue
        if (r["snapshot"], r["struct_id"]) != (f["snapshot"], f["struct_id"]):
            raise SystemExit(f"{town.lidar_heights} is out of date at row {f['source_row']}. "
                             "Run newton/lidar_heights.py again.")
        if r["height_ft"]:
            f.update(height_ft=f"{float(r['height_ft']):.2f}", height_units=UNITS, height_basis=BASIS,
                     height_source_date=r["flight_date"])
            n += 1
    return dict(heights=f"{n} heights from {town.lidar_heights}")


def summary(footprints):
    """What a page says about its heights, or None when no footprint has one. footprints: footprints.csv rows."""
    dates = sorted({r["height_source_date"] for r in footprints if r["height_ft"]})
    if not dates:
        return None
    src = json.loads((ROOT / "data/newton/lidar-source.json").read_text(encoding="utf-8"))
    return dict(basis=BASIS, credit=f"U.S. Geological Survey, 3D Elevation Program, {src['project']}", flown=dates,
                url=src["tileset"], license=src["license"], count=sum(bool(r["height_ft"]) for r in footprints),
                without=sum(not r["height_ft"] for r in footprints))
