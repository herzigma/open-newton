"""What the state's 2025 aerial photographs of Newton show: roof colors, evergreen trees, hedges and driveways.

    python -m pip install -r newton_aerial/requirements.txt    # in an environment of its own; PyTorch is large
    python -m newton_aerial.photos       # download the photographs and lay them on one grid (about 5 minutes)
    python -m newton_aerial.colors       # roof colors and evergreens
    python -m newton_aerial.paved        # teach a small network what pavement looks like, and run it (over an hour, needs a GPU)
    python -m newton_aerial.driveways    # outlines, curb cuts and places for cars

MassGIS, Spring 2025: 15 cm pixels in red, green, blue and near infrared, taken between March 18 and April 23, before the
trees leafed out. Plants shine in the infrared and pavement does not, which tells a lawn from a driveway and a pine from a
bare maple. `python build.py` checks the files these write; it does not make them again.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "sources/newton/aerial"
WORK = SOURCE / "work"                          # arrays on the grid below, about 6 GB, git-ignored
CREDIT = "MassGIS (Bureau of Geographic Information), Commonwealth of Massachusetts EOTSS, 2025 aerial imagery"
ORIGIN = (735000, 2948000)                      # the Walk's origin in EPSG 2249 (cities/newton.py)
X0, Y0, X1, Y1 = -17000, -20000, 15000, 13000   # the grid in local feet, one pixel a foot; row 0 is the north edge
W, H = X1 - X0, Y1 - Y0


def window(x0, y0, x1, y1):
    """Rows and columns of a box in local feet, cut to the grid."""
    return slice(max(0, int(Y1 - y1)), min(H, int(Y1 - y0))), slice(max(0, int(x0 - X0)), min(W, int(x1 - X0)))


def mask(geom, rows, cols):
    """Which pixels of a window lie in a shape (local feet)."""
    import cv2
    import numpy as np
    import shapely
    out = np.zeros((rows.stop - rows.start, cols.stop - cols.start), "u1")
    at = np.array([X0 + cols.start, Y1 - rows.start])
    for p in shapely.get_parts(geom):
        if p.geom_type == "Polygon" and not p.is_empty:
            rings = [np.round((shapely.get_coordinates(r)[:, :2] - at) * [1, -1] * 16).astype("i4") for r in (p.exterior, *p.interiors)]
            cv2.fillPoly(out, rings, 1, shift=4)
    return out.astype(bool)


def buildings():
    """[(source_row, outline in local feet)]: each structure, or its parts where the Walk draws it in parts."""
    import shapely
    import massgis
    from massgis import structures
    from newton_walk import attached
    city, town = massgis.town("newton")
    _, kept, _, geoms = structures.load(city, town)
    geoms, cut = shapely.transform(geoms, lambda q: q - city.grid.origin), attached.parts()
    return [(int(k["source_row"]), g) for k, g in zip(kept, geoms) if k["source_row"] not in cut] \
        + [(int(p["source_row"]), attached.polygon(p)) for held in cut.values() for p in held]


def register():
    return json.loads((ROOT / "data/newton/aerial.json").read_text(encoding="utf-8"))
