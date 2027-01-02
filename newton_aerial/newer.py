"""Build data/newton/walk/fronts/newer.json.gz: buildings in the City's outlines that the state's do not have yet.

    python -m newton_aerial.newer            # write the file (needs work/surface.npy, laser.npy and ground.npy)
    python -m newton_aerial.newer --check    # check the committed file; standard library only

Most of the state's outlines were traced from photographs of 2011, and the laser survey of 2021 measured what stood then.
The City corrects its own outlines from as-built plans as houses go up. So the Walk adds three things from the City's: houses
built since 2020, in place of what stood there; additions; and buildings the state never outlined, most of them garages.

One that stood in 2021 gets its height from the laser survey. A newer one has the assessor's count of stories, or that of
data/newton/newer-buildings.csv, which names its source. An outline is used only if the 2025 photographs show a roof there, the
City drew it since, or newer-buildings.csv names it.

hide        source rows of state outlines no longer drawn, because a newer building stands there, or a large site has been cleared (data/newton/building-sites.json).
tiles       by tile, rows as in walk/tiles: [row, "", date of the outline, whose it is, "CITY", rings]. row is 90,000,000 and up.
heights     [row, height, elevation of its ground, 1 if the height is worked out from its stories], as in walk/heights.json.gz.
structures  as in walk/fronts/fronts.json.gz: [row, index into its parcels, main, 100, 0].
walls       [row, stories, wall, source], from newer-buildings.csv.
felled      rows of canopy.json.gz that stood where one of these buildings is now.
"""
import argparse
import csv
import gzip
import json
import math
from collections import Counter, defaultdict
from datetime import datetime, timezone

from newton_aerial import ROOT
from newton_streets import CITY_NOTICE, common, sources
from newton_walk import OUT, SCHEMA, TILE_FT

FILE, NAMED = OUT / "fronts/newer.json.gz", ROOT / "data/newton/newer-buildings.csv"
FIRST, SURVEY, PHOTO = 90_000_000, "2021-03", "2025-04"
LEAST = 110         # square feet


def build():
    import numpy as np
    import shapely
    from newton_aerial import WORK, X0, Y0, mask, window
    proj = common.Projector()
    roofs, laser, ground = (np.load(WORK / f"{n}.npy", mmap_mode="r") for n in ("surface", "laser", "ground"))
    fronts, lots, shape = common.read_gz(OUT / "fronts/fronts.json.gz"), {}, lambda p: shapely.make_valid(shapely.Polygon(np.reshape(p[0], (-1, 2)) / 10, [np.reshape(h, (-1, 2)) / 10 for h in p[1:]]))
    for k, p in enumerate(fronts["parcels"]):
        lots[p[0]] = k
    ours, rows, land, loc = [], [], [], []
    for path in sorted((OUT / "tiles").glob("*.gz")):
        t = common.read_gz(path)
        for b in t["b"]:
            ours.append(shapely.union_all([shape(p) for p in b[5]]))
            rows.append(b[0])
        for p in t["p"]:
            if p[2] in ("FEE", "TAX"):
                land.append(shapely.union_all([shape(q) for q in p[3]]))
                loc.append(p[0])
    tree, land_tree, marks = shapely.STRtree(ours), shapely.STRtree(land), common.read_gz(OUT / "fronts/landmarks.json.gz")
    kept = {r for b in marks["landmarks"] for r in (b["row"], *b.get("rows", []))}
    with NAMED.open(encoding="utf-8", newline="") as f:
        named = {r["name"]: r for r in csv.DictReader(f)}

    def laid(g):
        """(share of it over 7 ft, height, ground elevation) from the laser survey."""
        x0, y0, x1, y1 = g.bounds
        i0, i1, j0, j1 = int((x0 - X0) // 2), int((x1 - X0) // 2) + 1, int((y0 - Y0) // 2), int((y1 - Y0) // 2) + 1
        xs, ys = np.meshgrid(X0 + (np.arange(i0, i1) + 0.5) * 2, Y0 + (np.arange(j0, j1) + 0.5) * 2)
        on = shapely.contains_xy(g, xs, ys)
        if on.sum() < 6:
            return 0, 0, float(ground[j0, i0])
        high = np.asarray(laser[1, j0:j1, i0:i1])[on] / 3
        tall = high[high > 7]
        return len(tall) / on.sum(), float(np.percentile(tall, 85)) if len(tall) else 0, float(np.median(np.asarray(ground[j0:j1, i0:i1])[on]))

    def seen(g):
        box = window(*g.bounds)
        v = np.asarray(roofs[box][..., 0])[mask(g, *box)]
        return float((v > 110).mean()) if len(v) else 0

    hide, tiles, heights, structures, walls, added, new_ground, tally = set(), defaultdict(list), [], [], [], [], [], Counter()

    def put(g, n, when, name, kind, lot, main, stood):
        g = max(shapely.get_parts(shapely.make_valid(g)), key=lambda q: q.area if q.geom_type == "Polygon" else 0)
        g = g.simplify(0.3)
        row = FIRST + n
        share, high, base = laid(g)
        parcel = fronts["parcels"][lot] if lot is not None else None
        says = named.get(name)
        floors = float(says["stories"]) if says else (parcel[3] if parcel and main else 0)
        if stood:
            top = high
        elif kind == "Detached" or not main and g.area < 700:
            top = 13
        else:
            top = floors * 12.5 + 3 if says else 29 if floors == 2 else floors * 9.5 + 9 if 0 < floors < 4 else floors * 10.5 + 4 if floors else 26
        ring = lambda r: [round(v * 10) for xy in shapely.get_coordinates(r)[:-1, :2] for v in xy]  # noqa: E731
        c = g.centroid
        tiles[f"{math.floor(c.x / TILE_FT)}_{math.floor(c.y / TILE_FT)}"].append([row, "", when[:4] or "", "City of Newton building outlines", "CITY", [[ring(g.exterior), *(ring(h) for h in g.interiors)]]])
        heights.append([row, round(top * 10), round(base * 10), int(not stood)])
        if lot is not None:
            structures.append([row, lot, int(main), 100, 0])
        if says:
            walls.append([row, floors, says["wall"], says["source"]])
        added.append(g)
        if not stood:
            new_ground.append(g)

    for f in json.loads((sources.LIVE_DIR / "buildings.geojson").read_text(encoding="utf-8"))["features"]:
        p, g0 = f["properties"], f["geometry"]
        when = datetime.fromtimestamp(p["Update_Date"] / 1000, timezone.utc).date().isoformat() if isinstance(p["Update_Date"], (int, float)) else (p["Update_Date"] or "")[:10]
        for part in [] if not g0 else [g0["coordinates"]] if g0["type"] == "Polygon" else g0["coordinates"]:
            rings = [np.reshape(proj.flat([tuple(q[:2]) for q in r]), (-1, 2)) / 10 for r in part]
            if len(rings[0]) < 4:
                continue
            g = shapely.make_valid(shapely.Polygon(rings[0], [h for h in rings[1:] if len(h) > 3]))
            if g.area < LEAST:
                continue
            hit = [k for k in tree.query(g, predicate="intersects")]
            over = {k: shapely.intersection(g, ours[k]).area for k in hit}
            share = sum(over.values()) / g.area
            at = land_tree.query(g.representative_point(), predicate="intersects")
            lot = lots.get(loc[at[0]]) if len(at) else None
            year = fronts["parcels"][lot][4] if lot is not None else 0
            name, kind, n = " ".join((p["Name"] or "").split()), p["Type"], p.get("OBJECTID") or f.get("id") or len(added)
            there = seen(g) > 0.45 or when >= PHOTO or name in named
            if share < 0.15:
                if not there:
                    tally["outlined by the City, but not in the photographs"] += 1
                    continue
                tall, high, _ = laid(g)
                stood = tall > 0.3 and high > 7.5
                put(g, n, when, name, kind, lot, kind != "Detached" and name in named or (kind != "Detached" and not stood and year >= 2020), stood)
                tally["garages and sheds" if kind == "Detached" else "buildings the state has no outline for"] += 1
            elif when >= SURVEY and share < 0.93 and there:
                gone = [k for k in hit if over[k] > 0.4 * ours[k].area]
                if year >= 2020 and not any(rows[k] in kept for k in gone) and kind != "Detached":
                    hide.update(rows[k] for k in gone)
                    put(g, n, when, name, kind, lot, True, False)
                    tally["houses built since 2020"] += 1
                    continue
                for q in shapely.get_parts(shapely.make_valid(g.difference(shapely.union_all([ours[k] for k in hit]).buffer(0.5, join_style="mitre")))):
                    if q.geom_type == "Polygon" and q.area > 180 and q.buffer(-4).area > 40:
                        tall, high, _ = laid(q)
                        put(q.buffer(0.5, join_style="mitre").intersection(g), n + 1_000_000 * (1 + len(added)), when, "", kind, lot, False, tall > 0.3 and high > 7.5)
                        tally["additions"] += 1
    for s in json.loads((ROOT / "data/newton/building-sites.json").read_text(encoding="utf-8"))["sites"]:
        hide.update(s["gone"])                                  # torn down since the state drew it
    marks = shapely.STRtree(new_ground)
    canopy = json.loads(gzip.decompress((OUT / "green/canopy.json.gz").read_bytes()))["rows"]
    at = marks.query(shapely.points([(r[0] / 10, r[1] / 10) for r in canopy]), predicate="dwithin", distance=3)[0]
    common.write_gz(FILE, common.header(
        schema=SCHEMA, what=__doc__.split("newer-buildings.csv names it.\n\n")[1].strip(), notice=CITY_NOTICE, canopy=len(canopy), hide=sorted(hide), tiles={k: sorted(v) for k, v in sorted(tiles.items())},
        heights=sorted(heights), structures=sorted(structures), walls=walls, felled=sorted({int(k) for k in at})))
    print(", ".join(f"{n} {k}" for k, n in tally.most_common()))
    check()


def check():
    d, known = common.read_gz(FILE), set()
    for path in (OUT / "tiles").glob("*.gz"):
        known |= {b[0] for b in common.read_gz(path)["b"]}
    new = [b[0] for v in d["tiles"].values() for b in v]
    if not set(d["hide"]) <= known or len(new) != len(set(new)) or min(new) < FIRST or {h[0] for h in d["heights"]} != set(new):
        raise SystemExit("FAIL newer.json.gz: rows do not match")
    if any(not 60 <= h[1] <= 1500 for h in d["heights"]):
        raise SystemExit("FAIL newer.json.gz: a height is out of range")
    print(f"{FILE.relative_to(ROOT).as_posix()}: {len(new):,} buildings from the City's outlines, {len(d['hide'])} state outlines hidden, {len(d['felled'])} trees gone, {FILE.stat().st_size:,} bytes")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    check() if ap.parse_args(argv).check else build()


if __name__ == "__main__":
    main()
