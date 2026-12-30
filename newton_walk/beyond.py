"""The roads just past the city line, so that Newton's bridges and streets do not end in grass there.

newton_walk.grades and newton_walk.pavement use this. The City's pavement map stops at the line. Past it, as far as
one sees from there, OpenStreetMap's streets are laid as strips. Their width is illustration: 12 ft a lane and the shoulders on a
highway, and a usual width for the class of any other street. Everything here is derived from OpenStreetMap (ODbL).
"""
import json

from newton_streets import OSM_OUT, ROOT, common, sources

TERRAIN = ROOT / "data/newton/layers/terrain.json"
SHOULDERS = {"motorway": 14, "motorway_link": 10, "trunk": 6, "trunk_link": 6}
USUAL = {"primary": 40, "secondary": 36, "tertiary": 32, "primary_link": 20, "secondary_link": 20, "tertiary_link": 20}


def width(tags):
    """ft of pavement drawn for a street."""
    kind = tags.get("highway")
    if kind in SHOULDERS:
        lanes = tags.get("lanes", "")
        return 12 * (int(lanes) if lanes.isdigit() else 1 if kind.endswith("_link") else 3) + SHOULDERS[kind]
    return USUAL.get(kind, 26)


def city():
    """Newton's outline in local feet."""
    import numpy as np
    import shapely
    return shapely.union_all([shapely.Polygon(np.reshape(g, (-1, 2)) / 10) for f in common.read_gz(OSM_OUT / "boundary.json.gz")["features"]
                              for g in f["g"] if len(g) >= 8]).buffer(0)


def area():
    """The ground one sees from the city line: 1,500 ft past it, as far as the terrain goes."""
    import shapely
    g = json.loads(TERRAIN.read_text(encoding="utf-8"))["grid"]
    return city().buffer(1500).intersection(shapely.box(g["west"], g["north"] - (g["rows"] - 1) * g["step"], g["west"] + (g["cols"] - 1) * g["step"], g["north"]))


def ways():
    """[(id, tags, xy in feet, first node, last node)] of the streets around the city that the city's own extract leaves out."""
    import numpy as np
    import shapely
    proj, near = common.Projector(), area().buffer(200)
    shapely.prepare(near)
    known = {e["id"] for e in json.loads(sources.OSM_RAW.read_text(encoding="utf-8"))["elements"] if e["type"] == "way"}
    out = []
    for e in json.loads(sources.BEYOND_RAW.read_text(encoding="utf-8"))["elements"]:
        if e["id"] in known or len(e["geometry"]) < 2:
            continue
        xy = np.reshape(proj.flat([(p["lon"], p["lat"]) for p in e["geometry"]]), (-1, 2)) / 10
        if len(xy) > 1 and near.intersects(shapely.LineString(xy)):
            out.append((f"way/{e['id']}", e["tags"], xy, e["nodes"][0], e["nodes"][-1]))
    return out


def strips(streets):
    """The pavement past the city line, one shape in local feet. `streets`: ways of both extracts, as from ways()."""
    import shapely
    laid = shapely.union_all([shapely.LineString(xy).buffer(width(t) / 2, cap_style="round") for _, t, xy, *_ in streets])
    # It laps the City's pavement by 4 ft, so that no gap shows at the line.
    return shapely.make_valid(laid.intersection(area()).difference(city().buffer(-4)))
