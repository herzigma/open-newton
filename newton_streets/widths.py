"""Measure each street's paved width from the City's pavement edge lines.

    python -m newton_streets.widths

Writes data/newton/city/road-widths.json: OpenStreetMap way id -> [width in feet, samples]. Every 25 ft
along a way a line is cast 70 ft to each side; the nearest City pavement edge on each side gives one
width, and the way takes the median. A way with fewer than three such samples is left out and the maps
fall back to a default for its class. The ids are kept apart from the OpenStreetMap files on purpose:
the two sources have different terms.

Also writes data/newton/walk/ground/centrelines.json.gz: the same ways with each vertex moved to the middle
of the City's pavement, at most 15 ft. OpenStreetMap lines are traced by hand and sit a few feet off. The
Walk drives and paints along the moved lines, and its Geometry view keeps the originals. That file is derived
from OpenStreetMap, so it is offered under the ODbL.
"""
import json
from statistics import median

import numpy as np
import shapely

from newton_streets import CITY_CREDIT, CITY_NOTICE, CITY_OUT, OSM_NOTICE, OSM_OUT, ROOT, common

STEP, REACH, MIN_SAMPLES = 250, 700, 3      # tenths of a foot
DRIVEN = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street",
          "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link", "service"}
CENTRES = ROOT / "data/newton/walk/ground/centrelines.json.gz"
MOVE_MOST, NEAR = 150, 800                  # tenths of a foot: largest move, and how far along a sample speaks
LEAST, MOST = 8, 110                        # feet; outside this the edges belong to something else


def pulls(f, fair, wanted):
    """Add what one way asks of each of its vertices: a unit vector to its left and how far to move along it."""
    usual = median(o for _, o in fair)
    for part, flat in enumerate(f["g"]):
        p = np.reshape(flat, (-1, 2)).astype(float)
        along = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
        for k, (x, y) in enumerate(p):
            a, b = p[max(0, k - 1)], p[min(len(p) - 1, k + 1)]
            n = np.hypot(*(b - a))
            if not n:
                continue
            here = [o for (q, d), o in fair if q == part and abs(d - along[k]) <= NEAR]
            wanted.setdefault((int(x), int(y)), []).append(
                (-(b[1] - a[1]) / n, (b[0] - a[0]) / n, float(np.mean(here)) if here else usual))


def moved(wanted):
    """{vertex: moved vertex}. A shared vertex takes the least-squares answer to every way through it, so
    ways that met still meet."""
    out = {}
    for v, asks in wanted.items():
        n, o = np.array([a[:2] for a in asks]), np.array([a[2] for a in asks])
        d = np.linalg.solve(n.T @ n + 0.1 * np.eye(2), n.T @ o)
        far = np.hypot(*d)
        if far > MOVE_MOST:
            d *= MOVE_MOST / far
        out[v] = (round(v[0] + d[0]), round(v[1] + d[1]))
    return out


def main():
    edges = common.read_gz(CITY_OUT / "pavement-edges.json.gz")
    segs = []
    for f in edges["features"]:
        for flat in f["g"]:
            p = np.reshape(flat, (-1, 2))
            segs += [shapely.LineString(p[i:i + 2]) for i in range(len(p) - 1) if (p[i] != p[i + 1]).any()]
    segs = np.asarray(segs, dtype=object)
    tree = shapely.STRtree(segs)
    out, wanted = {}, {}
    for f in common.read_gz(OSM_OUT / "streets.json.gz")["features"]:
        if f["kind"] != "line" or f["tags"].get("highway") not in DRIVEN:
            continue
        rays, places = [], []
        for part, flat in enumerate(f["g"]):
            line = shapely.LineString(np.reshape(flat, (-1, 2)))
            for d in np.arange(STEP / 2, line.length, STEP):
                a, b = line.interpolate(max(0, d - 20)), line.interpolate(min(line.length, d + 20))
                n = np.hypot(b.x - a.x, b.y - a.y)
                if not n:
                    continue
                c, ux, uy = line.interpolate(d), -(b.y - a.y) / n, (b.x - a.x) / n
                places.append((part, d))
                rays.append([(c.x, c.y), (c.x + ux * REACH, c.y + uy * REACH), (c.x - ux * REACH, c.y - uy * REACH)])
        if not rays:
            continue
        origin = [r[0] for r in rays for _ in (1, 2)]
        lines = np.asarray([shapely.LineString([r[0], r[k]]) for r in rays for k in (1, 2)], dtype=object)
        i, j = tree.query(lines, predicate="intersects")
        near = np.full(len(lines), np.inf)
        if len(i):
            hit = shapely.distance(shapely.intersection(lines[i], segs[j]), shapely.points([origin[k] for k in i]))
            np.minimum.at(near, i, hit)
        left, right = near[0::2], near[1::2]
        good = [k for k in range(len(rays)) if LEAST <= (left[k] + right[k]) / 10 <= MOST]
        if len(good) >= MIN_SAMPLES:
            w = median((left[k] + right[k]) / 10 for k in good)
            out[f["id"]] = [round(w, 1), len(good)]
            # Samples of about the usual width say where the middle is; wide ones are at a junction or a bay.
            fair = [(places[k], (left[k] - right[k]) / 2) for k in good if 0.75 * w <= (left[k] + right[k]) / 10 <= 1.3 * w]
            if fair:
                pulls(f, fair, wanted)
    place = moved(wanted)
    ways = {}
    for f in common.read_gz(OSM_OUT / "streets.json.gz")["features"]:
        g = [[c for x, y in np.reshape(flat, (-1, 2)).tolist() for c in place.get((x, y), (x, y))] for flat in f["g"]]
        if g != f["g"]:
            ways[f["id"]] = g
    common.write_gz(CENTRES, common.header(
        what="OpenStreetMap street lines moved to the middle of the City of Newton's street pavement",
        notice=OSM_NOTICE, license="ODbL 1.0", credit=f"Pavement edges: {CITY_CREDIT}", count=len(ways), ways=ways))
    far = [np.hypot(b[0] - a[0], b[1] - a[1]) / 10 for a, b in place.items()]
    print(f"centrelines.json.gz: {len(ways)} ways, vertices moved {median(far):.1f} ft at the median, {np.percentile(far, 95):.1f} at the 95th")
    vals = [v[0] for v in out.values()]
    path = common.write_json(CITY_OUT / "road-widths.json", dict(
        what="paved width in feet of each OpenStreetMap way, measured between the City's pavement edge lines",
        credit=CITY_CREDIT, notice=CITY_NOTICE, source=dict(
            path="data/newton/city/pavement-edges.json.gz", sha256=common.sha256_file(CITY_OUT / "pavement-edges.json.gz")),
        count=len(out), median_ft=median(vals), ways=out))
    path.write_text(json.dumps(json.loads(path.read_text(encoding="utf-8")), separators=(",", ":")) + "\n",
                    encoding="utf-8", newline="\n")
    print(f"road-widths.json: {len(out)} ways, median {median(vals)} ft, "
          f"5th to 95th percentile {np.percentile(vals, 5):.0f} to {np.percentile(vals, 95):.0f} ft")


if __name__ == "__main__":
    main()
