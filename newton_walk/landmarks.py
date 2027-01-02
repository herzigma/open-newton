"""Build data/newton/walk/fronts/landmarks.json.gz: the churches, synagogues, libraries and other landmarks of the Walk, each
with its own measured roof, walls and towers.

    python -m newton_walk.landmarks            # write the file (needs the build libraries, the sources and the LiDAR points)
    python -m newton_walk.landmarks --check    # check the committed file; standard library only

data/newton/landmark-buildings.csv names the buildings and says what each is made of, with a published source. Its style, year
and architect are the Massachusetts Historical Commission's, as MassGIS publishes them. Colors, shutters ("-" for none), tall
columns, mansard roofs and a different lower story are what the photograph at photo_url shows. newton_lidar.landmarks measures the
roofs and towers from the USGS returns, on the MassGIS outlines. Those outlines miss parts of the old railroad stations, whose
walls stand far back under their roofs, so data/newton/landmark-stations.csv gives the edge of each station's roof and its
platform canopies, read from the same returns, and its walls and chimneys, placed by photographs: points as "east north" in feet,
heights above sea level.

Where one outline holds several unlike buildings, as at the hospital, a row can name the parts of it that it means, as the
state's outline is cut at lot lines (newton_walk/attached.py): "220920_897893:2+4".

landmarks  row: the structure's source_row; rows: the parts it is drawn for, if not all. at, turn, ground: the frame its parts are given in, turned `turn` radians from east;
           heights are above `ground`. faces: the roof, as rings of [u, v, height]. runs: the upright walls, [u0, v0, u1, v1, kind,
           slope of the roof over it x 10, then feet along, foot and top for each reading]; kind 1 is an outer wall, 0 a step
           between two roofs, 2 the open edge of a porch, 3 the wall behind a porch. towers: [u, v, width, height of
           the shaft, top, form]. front: which run faces the street. chimneys: [u, v, width, top]. porches: rings of [u, v]. Of a
           station also: rims, the runs of the roof's own edge; canopies [u0, v0, u1, v1, height of the ridge, height of the
           edges, feet to its left, feet to its right].
"""
import argparse
import csv
import json
import math
import re
from concurrent.futures import ProcessPoolExecutor

from newton_streets import OSM_OUT, ROOT, common
from newton_walk import OUT, SCHEMA

TABLE, FILE = ROOT / "data/newton/landmark-buildings.csv", OUT / "fronts/landmarks.json.gz"
STATIONS = ROOT / "data/newton/landmark-stations.csv"
HEIGHTS, PARTS = ROOT / "data/newton/lidar-heights.csv", ROOT / "data/newton/lidar-parts.csv"
STEP = 100000               # the parts of an outline are numbered source_row + STEP, + 2 STEP; a landmark is drawn whole
LOOKS = {"gothic", "romanesque", "tudor", "classical", "plain", "modern", "station", "house"}
TOWERS = {"", "none", "battlements", "flat", "pyramid", "stone spire", "slate spire", "belfry", "white belfry", "dome", "needle"}


def rows(path=TABLE):
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def points_of(text):
    """The numbers of each "a b c; a b c" group."""
    return [[float(v) for v in g.split()] for g in text.split(";") if g.strip()]


def outlines(want):
    """{source_row: outline in local feet} from the Walk's tiles, the parts of an outline put together again. want: {the
    structure's row, or a part's: the row it goes by}."""
    import numpy as np
    import shapely
    out = {k: [] for k in want.values()}
    for path in sorted((OUT / "tiles").glob("*.gz")):
        for b in common.read_gz(path)["b"]:
            k = want.get(b[0], want.get(b[0] % STEP))
            if k is not None:
                out[k].append(shapely.union_all([shapely.make_valid(shapely.Polygon(np.reshape(p[0], (-1, 2)) / 10, [np.reshape(h, (-1, 2)) / 10 for h in p[1:]])) for p in b[5]]))
    return {k: shapely.union_all(v).buffer(0.3, join_style="mitre").buffer(-0.3, join_style="mitre") for k, v in out.items()}


def structures(names, table):
    """{a name in a table: the row it goes by}, and {name: the rows of the parts it means} where it is not all of its outline."""
    by_struct, only = {}, {}
    for path in (PARTS, HEIGHTS):
        with path.open(encoding="utf-8", newline="") as f:
            by_struct |= {r["struct_id"]: int(r["source_row"]) % STEP for r in csv.DictReader(f)}
    for name in names:
        whole, _, some = name.partition(":")
        if some and whole in by_struct:
            only[name] = [by_struct[whole] + STEP * int(n) for n in some.split("+")]
            by_struct[name] = only[name][0]
    missing = [name for name in names if name not in by_struct]
    if missing:
        raise SystemExit(f"data/newton/{table} names structures that are not there: {missing}")
    return by_struct, only


def tenths(v):
    return round(float(v) * 10)


def flat(q):
    """An upright wall as it is written to the file."""
    out = [tenths(v) for v in (*q["a"], *q["b"])] + [q.get("kind", int(q["outer"])), round(q["slope"] * 10)]
    for s, low, high in q["rows"]:
        out += [tenths(s), 0 if low is None else tenths(low), tenths(high)]
    return out


def street_name(text):
    """A street's name without its number and its kind: "524 CALIFORNIA ST" and "California Street" are both CALIFORNIA."""
    words = re.sub(r"[^A-Z0-9 ]", "", (text or "").upper()).split()
    while words and words[0][0].isdigit():
        words.pop(0)
    kinds = "ST STREET AVE AV AVENUE RD ROAD TER TERR TERRACE PL PLACE LN LANE CT COURT DR DRIVE CIR CIRCLE PK PARK SQ SQUARE PKWY BLVD HWY WAY".split()
    for k, w in enumerate(words):
        if k and w in kinds:
            return " ".join(words[:k])
    return " ".join(words)


def front(parts, frame, streets, own=None, faces=None):
    """Which outer run is the front: it looks to the street the building has its address on (`own`), or else to the nearest
    one, and a gable or a wide wall more so than a narrow one. faces: the compass bearing it looks to, where that is known."""
    import numpy as np
    import shapely
    (cx, cy), turn = frame
    e, n = np.array([math.cos(turn), math.sin(turn)]), np.array([-math.sin(turn), math.cos(turn)])
    best, pick, k = -1, None, 0
    for _, _, runs in parts:
        for r in runs:
            if r["outer"] and r.get("kind") != 2 or r.get("kind") == 3:
                m = np.array([cx, cy]) + (r["a"] + r["b"])[0] / 2 * e + (r["a"] + r["b"])[1] / 2 * n
                d = r["b"] - r["a"]
                long = np.hypot(*d)
                out = (d[1] * e - d[0] * n) / long
                way = own or streets.geometries[streets.nearest(shapely.Point(m))]
                q = way.interpolate(way.project(shapely.Point(m)))
                to = np.array([q.x, q.y]) - m
                far = np.hypot(*to) + 1e-6
                tops = [h for _, _, h in r["rows"]]
                gable = max(tops) - min(tops[0], tops[-1]) > 4
                score = max(0, out @ to / far) * min(1, long / 24) * (1.5 if gable else 1) / (1 + far / 150) * min(1, max(tops) / 20) ** 0.5
                if faces is not None:
                    score = max(0, out @ (math.sin(math.radians(faces)), math.cos(math.radians(faces)))) ** 3 * long * max(tops)
                if long > 9 and score > best:
                    best, pick = score, k
            k += 1
    return pick


def build():
    import numpy as np
    import shapely

    from newton_lidar import landmarks as lidar
    table = rows()
    by_struct, only = structures([r["struct_id"] for r in table], TABLE.name)
    foot = outlines({q: by_struct[r["struct_id"]] for r in table for q in only.get(r["struct_id"], [by_struct[r["struct_id"]]])})
    stations = {by_struct[r["struct_id"]]: r for r in rows(STATIONS)}
    foot |= {k: shapely.Polygon(points_of(r["roof"])) for k, r in stations.items()}
    points = lidar.returns({k: g.buffer(14).bounds for k, g in foot.items()})
    for r in table:
        if r["rebuilt"]:                # "east north; east north; ...: feet" is a part torn down since the survey, and how tall what stands there now is
            ring, high = r["rebuilt"].split(":")
            k = by_struct[r["struct_id"]]
            a = points[k] = points[k].copy()
            on = shapely.contains_xy(shapely.Polygon(points_of(ring)), a[:, 0], a[:, 1])
            level = np.median(a[a[:, 3] == 2][:, 2]) + float(high)
            a[on & np.isin(a[:, 3], (1, 6)) & (a[:, 2] > level), 2] = level
            points[k] = a[~(on & (a[:, 3] != 6) & (a[:, 2] > level))]
    lines, names = zip(*[(shapely.LineString(np.reshape(g, (-1, 2)) / 10), street_name(f["tags"].get("name"))) for f in common.read_gz(OSM_OUT / "streets.json.gz")["features"]
             if f["kind"] == "line" and f["tags"].get("highway") not in ("service", "motorway", "motorway_link") for g in f["g"] if len(g) >= 4])
    streets, out = shapely.STRtree(lines), []
    fronts = common.read_gz(OUT / "fronts/fronts.json.gz")
    address = {s[0]: fronts["parcels"][s[1]][8] for s in fronts["structures"]}

    def own_street(k, middle):
        name = street_name(address.get(k))
        near = [g for g, n in zip(lines, names) if n and n == name and g.distance(shapely.Point(middle)) < 500]
        return shapely.union_all(near) if near else None

    t = tenths
    jobs = []
    for r in table:
        k = by_struct[r["struct_id"]]
        known = [[float(r[c]) for c in ("tower_e", "tower_n", "tower_w", "tower_shaft", "tower_top")]] if r["tower_e"] else [] if r["towers"] == "0" or r["tower"] in ("", "none") else None
        jobs.append((points[k], foot[k], known, shapely.Polygon(points_of(stations[k]["walls"])) if k in stations else None, r["kind"] == "house", r["roof_form"] == "mansard"))
    with ProcessPoolExecutor() as pool:
        measured = list(pool.map(lidar.measure, *zip(*jobs)))
    for r, m in zip(table, measured):
        k = by_struct[r["struct_id"]]
        station = stations.get(k)
        faces, runs = [], []
        for _, got, up in m["parts"]:
            for ring, p in got:
                xy = shapely.get_coordinates(shapely.geometry.polygon.orient(ring, 1).exterior)[:-1]
                faces.append([v for x, y in xy for v in (t(x), t(y), t(lidar.level(p, x, y)))])
            runs += map(flat, up)
        form = r["tower"]
        towers = [[t(w[c]) for c in ("u", "v", "w", "shaft", "top")] + [form] for w in m["towers"]
                  if form not in ("", "none") and w["over"] > 0.4 and w["w"] < 40 and (w["top"] - w["shaft"] > 4 or form in ("battlements", "flat"))]
        towers = sorted(towers, key=lambda w: -w[4])[:1]
        item = dict(row=k, struct=r["struct_id"], name=r["name"], kind=r["kind"], look=r["look"], wall=r["wall"], tower=form, source=r["source"], url=r["source_url"],
                    at=[t(v) for v in m["centre"]], turn=round(m["turn"], 5), ground=t(m["ground"]), top=round(m["top"]), front=front(m["parts"], (m["centre"], m["turn"]), streets, own_street(k, m["centre"]) if r["kind"] == "house" else None, float(r["faces"]) if r["faces"] else None),
                    faces=faces, runs=runs, towers=towers)
        if r["struct_id"] in only:
            item["rows"] = only[r["struct_id"]]
        if station:
            (cx, cy), c, s = m["centre"], math.cos(m["turn"]), math.sin(m["turn"])
            here = lambda x, y: [t((x - cx) * c + (y - cy) * s), t((y - cy) * c - (x - cx) * s)]  # noqa: E731, B023
            item |= dict(rims=[flat(q) for q in m["rims"]],
                         canopies=[[*here(*q[:2]), *here(*q[2:4]), t(q[4] - m["ground"]), t(q[5] - m["ground"]), t(q[6]), t(q[7])] for q in points_of(station["canopies"])],
                         chimneys=[[*here(*q[:2]), t(q[2]), t(q[3] - m["ground"])] for q in points_of(station["chimneys"])])
        elif r["kind"] != "worship" and m["chimneys"]:
            item["chimneys"] = [[t(c) for c in q] for q in m["chimneys"]]
        if m["porches"]:
            item["porches"] = [[t(c) for xy in shapely.get_coordinates(shapely.geometry.polygon.orient(g, 1).exterior)[:-1] for c in xy] for g in m["porches"]]
        out.append({**item, **{c: r[c] for c in ("color", "trim", "roof", "style", "built", "portico", "star", "spire", "windows", "panel", "lower", "roof_form", "shutters", "door", "photo_url") if r.get(c)}})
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
