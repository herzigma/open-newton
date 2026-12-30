"""Build data/newton/walk/fronts/landmarks.json.gz: the churches, synagogues, libraries and other landmarks of the Walk, each
with its own measured roof, walls and towers.

    python -m newton_walk.landmarks            # write the file (needs the build libraries, the sources and the LiDAR points)
    python -m newton_walk.landmarks --check    # check the committed file; standard library only

data/newton/landmark-buildings.csv names the buildings and says what each is made of, with a published source. Its style, year
and architect are the Massachusetts Historical Commission's, as MassGIS publishes them. newton_lidar.landmarks measures the
roofs and towers from the USGS returns, on the MassGIS outlines.

landmarks  row: the structure's source_row. at, turn, ground: the frame its parts are given in, turned `turn` radians from east;
           heights are above `ground`. faces: the roof, as rings of [u, v, height]. runs: the upright walls, [u0, v0, u1, v1, outer,
           slope of the roof over it x 10, then feet along, foot and top for each reading]. towers: [u, v, width, height of
           the shaft, top, form]. front: which run faces the street.
"""
import argparse
import csv
import json
import math

from newton_streets import OSM_OUT, ROOT, common
from newton_walk import OUT, SCHEMA

TABLE, FILE = ROOT / "data/newton/landmark-buildings.csv", OUT / "fronts/landmarks.json.gz"
HEIGHTS, PARTS = ROOT / "data/newton/lidar-heights.csv", ROOT / "data/newton/lidar-parts.csv"
STEP = 100000               # the parts of an outline are numbered source_row + STEP, + 2 STEP; a landmark is drawn whole
LOOKS = {"gothic", "romanesque", "tudor", "classical", "plain", "modern"}
TOWERS = {"", "none", "battlements", "flat", "pyramid", "stone spire", "slate spire", "belfry", "dome"}


def rows():
    with TABLE.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def outlines(want):
    """{source_row: outline in local feet} from the Walk's tiles, the parts of an outline put together again."""
    import numpy as np
    import shapely
    out = {k: [] for k in want}
    for path in sorted((OUT / "tiles").glob("*.gz")):
        for b in common.read_gz(path)["b"]:
            if b[0] % STEP in want:
                out[b[0] % STEP].append(shapely.union_all([shapely.make_valid(shapely.Polygon(np.reshape(p[0], (-1, 2)) / 10, [np.reshape(h, (-1, 2)) / 10 for h in p[1:]])) for p in b[5]]))
    return {k: shapely.union_all(v).buffer(0.3, join_style="mitre").buffer(-0.3, join_style="mitre") for k, v in out.items()}


def front(parts, frame, streets):
    """Which outer run is the front: it looks to the nearest street, and a gable or a wide wall more so than a narrow one."""
    import numpy as np
    import shapely
    (cx, cy), turn = frame
    e, n = np.array([math.cos(turn), math.sin(turn)]), np.array([-math.sin(turn), math.cos(turn)])
    best, pick, k = -1, None, 0
    for _, _, runs in parts:
        for r in runs:
            if r["outer"]:
                m = np.array([cx, cy]) + (r["a"] + r["b"])[0] / 2 * e + (r["a"] + r["b"])[1] / 2 * n
                d = r["b"] - r["a"]
                long = np.hypot(*d)
                out = (d[1] * e - d[0] * n) / long
                way = streets.geometries[streets.nearest(shapely.Point(m))]
                q = way.interpolate(way.project(shapely.Point(m)))
                to = np.array([q.x, q.y]) - m
                far = np.hypot(*to) + 1e-6
                tops = [h for _, _, h in r["rows"]]
                gable = max(tops) - min(tops[0], tops[-1]) > 4
                score = max(0, out @ to / far) * min(1, long / 24) * (1.5 if gable else 1) / (1 + far / 150)
                if long > 9 and score > best:
                    best, pick = score, k
            k += 1
    return pick


def build():
    import numpy as np
    import shapely

    from newton_lidar import landmarks as lidar
    table = rows()
    by_struct = {}
    for path in (PARTS, HEIGHTS):
        with path.open(encoding="utf-8", newline="") as f:
            by_struct |= {r["struct_id"]: int(r["source_row"]) % STEP for r in csv.DictReader(f)}
    missing = [r["name"] for r in table if r["struct_id"] not in by_struct]
    if missing:
        raise SystemExit(f"data/newton/landmark-buildings.csv names structures that are not there: {missing}")
    foot = outlines({by_struct[r["struct_id"]] for r in table})
    points = lidar.returns({k: g.buffer(14).bounds for k, g in foot.items()})
    lines = [shapely.LineString(np.reshape(g, (-1, 2)) / 10) for f in common.read_gz(OSM_OUT / "streets.json.gz")["features"]
             if f["kind"] == "line" and f["tags"].get("highway") not in ("service", "motorway", "motorway_link") for g in f["g"] if len(g) >= 4]
    streets, out = shapely.STRtree(lines), []
    t = lambda v: round(float(v) * 10)  # noqa: E731
    for r in table:
        k = by_struct[r["struct_id"]]
        known = [[float(r[c]) for c in ("tower_e", "tower_n", "tower_w", "tower_shaft", "tower_top")]] if r["tower_e"] else [] if r["towers"] == "0" or r["tower"] in ("", "none") else None
        m = lidar.measure(points[k], foot[k], known)
        faces, runs = [], []
        for _, got, up in m["parts"]:
            for ring, p in got:
                xy = shapely.get_coordinates(shapely.geometry.polygon.orient(ring, 1).exterior)[:-1]
                faces.append([v for x, y in xy for v in (t(x), t(y), t(lidar.level(p, x, y)))])
            for q in up:
                flat = [t(v) for v in (*q["a"], *q["b"])] + [int(q["outer"]), round(q["slope"] * 10)]
                for s, low, high in q["rows"]:
                    flat += [t(s), 0 if low is None else t(low), t(high)]
                runs.append(flat)
        form = r["tower"]
        towers = [[t(w[c]) for c in ("u", "v", "w", "shaft", "top")] + [form] for w in m["towers"]
                  if form not in ("", "none") and w["over"] > 0.4 and w["w"] < 40 and (w["top"] - w["shaft"] > 4 or form in ("battlements", "flat"))]
        towers = sorted(towers, key=lambda w: -w[4])[:1]
        item = dict(row=k, struct=r["struct_id"], name=r["name"], kind=r["kind"], look=r["look"], wall=r["wall"], tower=form, source=r["source"], url=r["source_url"],
                    at=[t(v) for v in m["centre"]], turn=round(m["turn"], 5), ground=t(m["ground"]), top=round(m["top"]), front=front(m["parts"], (m["centre"], m["turn"]), streets),
                    faces=faces, runs=runs, towers=towers)
        out.append({**item, **{c: r[c] for c in ("color", "trim", "roof", "style", "built", "portico", "star") if r.get(c)}})
        print(f"{r['name'][:44]:44} {len(faces):3} faces {len(runs):4} walls {len(towers)} towers")
    common.write_gz(FILE, dict(schema=SCHEMA, what=__doc__.split("\n\n", 3)[3].strip(), unit="0.1 ft, but for turn, in radians, and top, in feet",
                               credit="Roofs and towers: USGS 3DEP LiDAR, public domain. Outlines: MassGIS. Styles: Massachusetts Historical Commission.",
                               landmarks=out))
    check()


def check():
    d, table = common.read_gz(FILE), rows()
    if [m["struct"] for m in d["landmarks"]] != [r["struct_id"] for r in table]:
        raise SystemExit("FAIL landmarks.json.gz and landmark-buildings.csv name different buildings")
    for r in table:
        if r["look"] not in LOOKS or r["tower"] not in TOWERS:
            raise SystemExit(f"FAIL {r['name']}: unknown look or tower")
    for m in d["landmarks"]:
        if not m["faces"] or any(len(f) % 3 or len(f) < 9 for f in m["faces"]) or any(len(r) % 3 or len(r) < 12 for r in m["runs"]):
            raise SystemExit(f"FAIL {m['name']}: a face or a wall is cut short")
    print(f"{FILE.relative_to(ROOT).as_posix()}: {len(d['landmarks'])} landmarks, {sum(len(m['faces']) for m in d['landmarks'])} roof faces, "
          f"{sum(len(m['towers']) for m in d['landmarks'])} steeples, {FILE.stat().st_size:,} bytes")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    check() if ap.parse_args(argv).check else build()


if __name__ == "__main__":
    main()
