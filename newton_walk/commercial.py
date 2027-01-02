"""Build data/newton/walk/fronts/commercial.json.gz: the malls, plazas, big stores, offices, garages and warehouses of the
Walk, each with its own measured roof and walls and the look its front really has.

    python -m newton_walk.commercial            # write the file (needs the build libraries, the sources and the LiDAR points)
    python -m newton_walk.commercial --check    # check the committed file; standard library only

data/newton/commercial-buildings.json says what each building looks like: read by eye from the dated photograph or page its
`url` names, mostly street photographs people have shared on Mapillary (CC BY-SA 4.0). newton_lidar.landmarks measures the roofs
and walls from the USGS returns, on the MassGIS outlines, as it does for the churches. newton/walk/src/commerce.mjs draws them.

In the table, a building has the look of its plain walls, and `sides`, one for each way it has a public front: `faces` is the
compass bearing the side looks to, and `fronts`, if it is a row of unlike ones, run from left to right as one faces it, each up to
its share `to` of the side's width. A look is made of

    wall, color, trim      what the wall is made of (a word of WALLS in landmarks.mjs), and its colors
    draw                   glass, ribbon, curtain, banks, single, shops, box, blank, decks, or pumps for the roof over a gas station's pumps
    street                 the same for the ground floor, where it differs; also "parking"
    street_wall, street_color, glass, accent, awning, hood (a sloped false roof over shop windows), canopy, unit (ft to a shopfront), raise (ft it stands over the roof)
    entrance               tower, portal, gable, canopy or plain, with entrance_at (0 to 1), entrance_wide, entrance_color
    signs                  [name, color of the letters, place: 0 to 1 or "entrance", height of the letters in ft, "high" or "low" on the wall]
    back, back_look        the pattern of the walls on no side, and what else differs there (levels: the decks of a garage)

`shops` are the rows of small shops in the villages that are not brick: those keep the general rules, in the walls named here.

`struct` may name parts of an outline, as in "226775_896541:1". `height` is for one built since the survey: its flat roof, in
feet, estimated from its stories.
"""
import argparse
import csv
import json
from concurrent.futures import ProcessPoolExecutor

from newton_streets import ROOT, common
from newton_walk import OUT, SCHEMA
from newton_walk.landmarks import HEIGHTS, PARTS, flat, outlines, structures, tenths

TABLE, FILE, COLORS = ROOT / "data/newton/commercial-buildings.json", OUT / "fronts/commercial.json.gz", OUT / "fronts/roof-colors.json.gz"
PATTERNS = {"glass", "ribbon", "curtain", "banks", "single", "shops", "box", "blank", "decks", "pumps"}
STREET, ENTRANCES = PATTERNS | {"parking", ""}, {"tower", "portal", "gable", "canopy", "plain"}


def table():
    return json.loads(TABLE.read_text(encoding="utf-8"))["buildings"]


def village():
    """[row, wall, color, url] of every part of the village rows."""
    found, shops = {}, json.loads(TABLE.read_text(encoding="utf-8")).get("shops", [])
    for path in (HEIGHTS, PARTS):
        with path.open(encoding="utf-8", newline="") as f:
            for r in csv.DictReader(f):
                found.setdefault(r["struct_id"], set()).add(int(r["source_row"]))
    return [[row, b["wall"], b["color"], b["url"]] for b in shops for row in sorted(found[b["struct"]])]


def looks(b):
    """Every look in one building's row."""
    yield b
    yield {"draw": b.get("back", "blank"), **b.get("back_look", {})}
    for s in b.get("sides", ()):
        yield s
        yield from s.get("fronts", ())


def newer(outline, high):
    """A flat-roofed building on an outline, in the form newton_lidar.landmarks.measure gives."""
    import numpy as np
    import shapely
    g = shapely.geometry.polygon.orient(max(shapely.get_parts(outline), key=lambda q: q.area), 1)
    centre = np.array(shapely.get_coordinates(g.centroid)[0])
    xy = shapely.get_coordinates(g.exterior) - centre
    return centre, [[v for x, y in xy[:-1] for v in (tenths(x), tenths(y), tenths(high))]], \
        [[*map(tenths, (*p, *q)), 1, 0, 0, 0, tenths(high), tenths(np.hypot(*(q - p))), 0, tenths(high)] for p, q in zip(xy[:-1], xy[1:])]


def build():
    import numpy as np
    import shapely

    from newton_lidar import landmarks as lidar
    rows = table()
    by_struct, only = structures([b["struct"] for b in rows], TABLE.name)
    foot = outlines({q: by_struct[b["struct"]] for b in rows for q in only.get(b["struct"], [by_struct[b["struct"]]])})
    points = lidar.returns({k: g.buffer(14).bounds for k, g in foot.items()})
    with ProcessPoolExecutor() as pool:
        keys = [by_struct[b["struct"]] for b in rows if not b.get("height")]
        measured = dict(zip(keys, pool.map(lidar.measure, [points[k] for k in keys], [foot[k] for k in keys], [[]] * len(keys))))
    colors, out = {row: rgb for row, *rgb in common.read_gz(COLORS)["rows"]}, []
    for b in rows:
        k, t = by_struct[b["struct"]], tenths
        if b.get("height"):
            level = float(np.median(points[k][points[k][:, 3] == 2][:, 2]))
            centre, faces, runs = newer(foot[k], b["height"])
            item = dict(at=[t(v) for v in centre], turn=0, ground=t(level), top=b["height"], faces=faces, runs=runs)
        else:
            m, faces, runs = measured[k], [], []
            for _, got, up in m["parts"]:
                for ring, p in got:
                    xy = shapely.get_coordinates(shapely.geometry.polygon.orient(ring, 1).exterior)[:-1]
                    faces.append([v for x, y in xy for v in (t(x), t(y), t(lidar.level(p, x, y)))])
                runs += map(flat, up)
            item = dict(at=[t(v) for v in m["centre"]], turn=round(m["turn"], 5), ground=t(m["ground"]), top=round(m["top"]), faces=faces, runs=runs)
        if b["struct"] in only:
            item["rows"] = only[b["struct"]]
        rgb = next((colors[q] for q in item.get("rows", [k]) if q in colors), None)
        out.append(dict(row=k, **{q: v for q, v in b.items() if q != "height"}, **item, **({"rgb": rgb} if rgb else {})))
        print(f"{b['name'][:50]:50} {len(item['faces']):3} roofs {len(item['runs']):4} walls")
    common.write_gz(FILE, dict(
        schema=SCHEMA, what=__doc__.split("\n\n", 2)[2].strip(), unit="0.1 ft, but for turn, in radians, and top, in feet",
        credit="Roofs: USGS 3DEP LiDAR, public domain. Outlines: MassGIS. Fronts: read from the photograph or page named with each building; those on "
               "Mapillary are by their contributors, CC BY-SA 4.0.", buildings=out, walls=village()))
    check()


def check():
    d, rows = common.read_gz(FILE), table()
    if [m["struct"] for m in d["buildings"]] != [b["struct"] for b in rows] or len({b["struct"] for b in rows}) != len(rows):
        raise SystemExit("FAIL commercial.json.gz and commercial-buildings.json name different buildings")
    for b in rows:
        if not b.get("url", "").startswith("http") or "google." in b["url"] or not b.get("source"):
            raise SystemExit(f"FAIL {b['name']}: no published source")
        for s in looks(b):
            if s.get("draw", "blank") not in PATTERNS or s.get("street", "") not in STREET or (s.get("entrance") or "plain") not in ENTRANCES:
                raise SystemExit(f"FAIL {b['name']}: an unknown pattern or entrance")
        for s in b.get("sides", ()):
            ends = [f["to"] for f in s.get("fronts", ())]
            if ends != sorted(ends) or ends and ends[-1] != 1:
                raise SystemExit(f"FAIL {b['name']}: its fronts do not run from left to right")
    if d["walls"] != village():
        raise SystemExit("FAIL commercial.json.gz does not hold the village rows of commercial-buildings.json")
    for m in d["buildings"]:
        if not m["faces"] or any(len(f) % 3 or len(f) < 9 for f in m["faces"]) or any(len(r) % 3 or len(r) < 12 for r in m["runs"]):
            raise SystemExit(f"FAIL {m['name']}: a roof or a wall is cut short")
    print(f"{FILE.relative_to(ROOT).as_posix()}: {len(d['buildings'])} buildings, {len(d['walls'])} more walls, {sum(len(m['faces']) for m in d['buildings'])} roofs, {FILE.stat().st_size:,} bytes")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    check() if ap.parse_args(argv).check else build()


if __name__ == "__main__":
    main()
