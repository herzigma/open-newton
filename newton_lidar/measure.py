"""Measure every MassGIS structure and find every tree crown in the LiDAR points.

    python -m newton_lidar.measure            # write all three outputs (about twelve minutes)
    python -m newton_lidar.measure --check    # check the committed outputs; standard library only

Outputs
  data/newton/lidar-heights.csv            one row per structure, with a height or the reason there is none
  data/newton/lidar-parts.csv              the same for each part of an outline the Walk draws in parts, with the part's
                                           outline: attached buildings on their own lots (newton_walk/attached.py),
                                           and buildings whose roof steps by a storey or more (levels.py)
  data/newton/walk/green/canopy.json.gz    one row per tree crown: position, height, width, clearance

Work is done on the Newton grid in feet, in 4,000 ft blocks read with a margin.

Building height
  1. The outlines in each 2,000 ft cell are moved together by up to 6 ft, to the position that holds the
     most building returns. The outlines were traced from imagery and sit a foot or two off.
  2. Ground is the median ground return 3 to 16 ft outside the outline, other outlines left out.
  3. The top is the 99th percentile building return inside the outline shrunk by 1.6 ft, less the ground.
     Height is the same, unless the 80th percentile is lower by over 12 ft and over a third: then a
     steeple, cupola or tower stands above the main roof, and height is the 80th percentile. On a flat roof
     (step 4) height is the main roof instead: the median of the highest 3 ft band that holds a fifth of the
     returns. The 99th percentile there is an air conditioner or a stair head, a median 4 ft above the roof.
     On a pitched roof the returns on chimneys (6 ft over the roof round them) are left out first.
  4. The roof is pitched when neighbouring 3 ft cells slope 11 degrees or more at the median, else flat.
     Slope is the median of the cells between 8 and 62 degrees. Rise is the spread of all its returns, which
     porches and wings stretch, so newton_walk.roofs also limits it by the slope over the half width.
  5. A tower is four or more returns in a compact cluster over 10 ft above the main roof, and in the upper
     half of whatever stands above it, on a building over 1,500 square feet: its place, width and top. On a
     house this is nearly always a tree, so newton_walk.roofs keeps towers on churches and public buildings only.
  A structure needs 20 building returns and 10 ground returns, and a roof more than 6.5 ft up.
  An outline traced from imagery later than the flight is measured only when building returns fill at
  least 85 percent of it. Otherwise the survey saw the house that stood there before, or bare ground.

Tree crowns
  1. Canopy height is the highest vegetation return above ground in each 1 m cell. Cells within 1 m of a
     structure are cleared, so eaves are left out, and returns over 148 ft are dropped as birds or noise.
  2. The surface is closed and smoothed over 3 by 3 cells, because leaf-off crowns have gaps.
  3. A top is a cell at least 13 ft high that is the highest within 2 to 5 m, wider for taller trees.
  4. Crown width is the mean, over eight directions, of the distance to where the canopy falls below half
     the top's height or starts to rise into a neighbour, doubled.
  5. Tops with fewer than 9 returns around them are dropped. They are mostly wires, poles and signs.
  6. Tops over four times as tall as wide, or three times within 12 ft of a building, are dropped. They are
     cupolas, chimneys, masts and roof edges that the survey classed as vegetation.
  Rows are tenths of a foot. Species is not in the LiDAR.
"""
import argparse
import csv
import gzip
import json
import math
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import date, timedelta
from pathlib import Path

from newton_lidar import BUFFER_FT, POINTS, PROJECT, REGISTER, ROOT, TILESET

sys.path.insert(0, str(ROOT))
from newton_lidar import levels  # noqa: E402
from newton_walk import attached  # noqa: E402
HEIGHTS = ROOT / "data/newton/lidar-heights.csv"
PARTS = ROOT / "data/newton/lidar-parts.csv"
CROWNS = ROOT / "data/newton/walk/green/canopy.json.gz"
FT = 3937 / 1200
BLOCK, MARGIN, CELL = 4000, 80, 2000
M = FT                      # one metre in feet: the canopy cell
MIN_TOP, MAX_TOP = 4 * FT, 45 * FT
SUPPORT = 9
CLEAR_MAX = 60.0
FLIGHT_YEAR = 2021
DAY0 = date(1980, 1, 6)     # GPS epoch; the files hold seconds since then less 1e9
FIELDS = ["snapshot", "source_row", "struct_id", "height_ft", "top_ft", "flight_date", "ground_ft", "roof_returns",
          "ground_returns", "roof_share", "shift_e_ft", "shift_n_ft", "stop_reason", "roof", "slope_deg", "rise_ft", "tower_e", "tower_n", "tower_w", "tower_ft"]


# ---------- reading ----------
def read_node(args):
    """One tileset node on the Newton grid: east, north, up (ft), class and flight day, clipped to the town."""
    path, origin, bounds = args
    import laspy
    import numpy as np
    from pyproj import Transformer
    las = laspy.read(path)
    cls = np.asarray(las.classification)
    keep = np.isin(cls, (2, 3, 4, 5, 6))
    if not keep.any():
        return None
    r = 6378137.0           # the tileset's web mercator, undone by hand so that no datum shift is applied
    lon = np.degrees(np.asarray(las.x)[keep] / r)
    lat = np.degrees(2 * np.arctan(np.exp(np.asarray(las.y)[keep] / r)) - np.pi / 2)
    x, y = Transformer.from_crs("EPSG:4269", "EPSG:2249", always_xy=True).transform(lon, lat)
    x, y = x - origin[0], y - origin[1]
    inside = (x > bounds[0]) & (x < bounds[2]) & (y > bounds[1]) & (y < bounds[3])
    if not inside.any():
        return None
    day = ((np.asarray(las.gps_time)[keep][inside] + 1e9) // 86400).astype("int16")
    return (x[inside].astype("float32"), y[inside].astype("float32"),
            (np.asarray(las.z)[keep][inside] * FT).astype("float32"), cls[keep][inside].astype("uint8"), day)


# ---------- buildings ----------
def best_shift(outlines, x, y):
    """The move of up to 6 ft that puts most building returns inside the outlines, by a coarse then fine search."""
    import numpy as np
    import shapely
    if len(x) < 500 or len(outlines) < 5:
        return 0.0, 0.0
    if len(x) > 30000:
        pick = np.random.default_rng(207).choice(len(x), 30000, replace=False)
        x, y = x[pick], y[pick]
    allof = shapely.union_all(outlines)
    shapely.prepare(allof)

    def score(dx, dy):
        return int(shapely.contains_xy(allof, x - dx, y - dy).sum())

    best = (score(0, 0), 0.0, 0.0)
    for step, reach in ((2.0, 6.0), (0.5, 1.5)):
        cx, cy = best[1], best[2]
        for dx in np.arange(-reach, reach + 0.01, step):
            for dy in np.arange(-reach, reach + 0.01, step):
                got = score(cx + dx, cy + dy)
                if got > best[0]:
                    best = (got, float(cx + dx), float(cy + dy))
    return best[1], best[2]


def roof_shape(x, y, h, height, area):
    """The roof columns of one building. x, y are local feet in the outline's own position, h feet above ground."""
    import numpy as np
    out, size = {}, 3.3
    main = h <= height + 3
    i, j = ((y[main] - y.min()) // size).astype(int), ((x[main] - x.min()) // size).astype(int)
    grid = np.full((i.max() + 2, j.max() + 2), -np.inf)
    np.maximum.at(grid, (i, j), h[main])
    a, right, up = grid[:-1, :-1], grid[:-1, 1:], grid[1:, :-1]
    ok = np.isfinite(a) & np.isfinite(right) & np.isfinite(up)
    if ok.sum() >= 8:
        slope = np.degrees(np.arctan(np.hypot(right[ok] - a[ok], up[ok] - a[ok]) / size))
        pitched = float(np.median(slope)) >= 11
        out["roof"] = "pitched" if pitched else "flat"
        if pitched:
            # The slope of the roof planes themselves: steps down to a porch or a wing are far steeper.
            out["slope_deg"] = f"{np.median(slope[(slope >= 8) & (slope <= 62)]):.0f}"
            low, high = np.percentile(h[main], (6, 97))
            out["rise_ft"] = f"{(high - low) / 0.91:.1f}"
    above = h > height + max(10, 0.45 * (h.max() - height))
    if area > 1500 and above.sum() >= 4:
        tx, ty = x[above], y[above]
        cx, cy = float(np.median(tx)), float(np.median(ty))
        near = np.hypot(tx - cx, ty - cy) < 25
        if near.mean() > 0.7:
            cells = len(set(zip((tx[near] // size).astype(int).tolist(), (ty[near] // size).astype(int).tolist())))
            width = min(40.0, max(8.0, math.sqrt(cells) * size))
            out.update(tower_e=f"{cx:.1f}", tower_n=f"{cy:.1f}", tower_w=f"{width:.0f}", tower_ft=f"{h[above][near].max():.1f}")
    return out


def main_roof(h):
    """The level of a flat roof, feet above ground: the highest 3 ft band that holds a fifth of the returns."""
    import numpy as np
    s = np.sort(h)
    n = np.searchsorted(s, s + 3, side="right") - np.arange(len(s))
    held = np.nonzero(n >= 0.2 * len(s))[0]
    return float(np.median(s[held[-1]: held[-1] + n[held[-1]]])) if len(held) else float(np.percentile(s, 70))


def chimneys(x, y, h):
    """True for returns whose 3.3 ft cell stands over 6 ft above the median of the 5 by 5 cells round it."""
    import warnings
    import numpy as np
    size, reach = 3.3, 2
    i, j = ((y - y.min()) // size).astype(int), ((x - x.min()) // size).astype(int)
    grid = np.full((i.max() + 1 + 2 * reach, j.max() + 1 + 2 * reach), np.nan)
    order = np.lexsort((h, j, i))
    a, b, z = i[order], j[order], h[order]
    first = np.nonzero(np.r_[True, (np.diff(a) != 0) | (np.diff(b) != 0)])[0]
    grid[a[first] + reach, b[first] + reach] = z[first + np.diff(np.r_[first, len(z)]) // 2]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        around = np.nanmedian(np.lib.stride_tricks.sliding_window_view(grid, (2 * reach + 1,) * 2), axis=(2, 3))
    return h > around[i, j] + 6


def roof(x, y, h, area):
    """The height and roof columns of one roof. h is feet above ground."""
    import numpy as np
    most, top = np.percentile(h, (80, 99))
    row = dict(top_ft=f"{top:.1f}", height_ft=f"{most if top - most > max(12, most / 3) else top:.1f}", roof="")
    row.update(roof_shape(x, y, h, float(row["height_ft"]), area))
    if row["roof"] == "flat":
        row["height_ft"] = f"{max(6.6, main_roof(h)):.1f}"
    elif row["roof"] == "pitched":
        clear = h[~chimneys(x, y, h)]
        if len(clear) >= 20:
            row["height_ft"] = f"{max(6.6, min(float(row['height_ft']), np.percentile(clear, 99))):.1f}"
    return row


def buildings(rows, near, x, y, z, c, day):
    """Height rows of the structures in one block. near: every outline in reach, for the ground rings."""
    import numpy as np
    import shapely
    order = np.argsort(x, kind="stable")
    x, y, z, c, day = x[order], y[order], z[order], c[order], day[order]
    built, ground = c == 6, c == 2
    tree = shapely.STRtree(near)
    cells, out = defaultdict(list), []
    for r in rows:
        cells[(math.floor(r["x"] / CELL), math.floor(r["y"] / CELL))].append(r)
    for (i, j), members in cells.items():
        m = built & (x > i * CELL - 20) & (x < (i + 1) * CELL + 20) & (y > j * CELL - 20) & (y < (j + 1) * CELL + 20)
        dx, dy = best_shift([r["g"] for r in members if "lot" not in r], x[m], y[m])
        for r in members:
            g = shapely.transform(r["g"], lambda q: q + (dx, dy))
            b = g.bounds
            lo, hi = np.searchsorted(x, (b[0] - 18, b[2] + 18))
            k = lo + np.nonzero((y[lo:hi] > b[1] - 18) & (y[lo:hi] < b[3] + 18))[0]
            core = g.buffer(-1.64)
            core = core if core.area > 40 else g
            kr = k[built[k]]
            kr = kr[shapely.contains_xy(core, x[kr], y[kr])]
            others = [near[q] for q in tree.query(r["g"].buffer(20)) if near[q] is not r["g"]
                      and not near[q].equals(r["g"])]
            ring = g.buffer(16.4).difference(g.buffer(3.3))
            if others:
                ring = ring.difference(shapely.transform(shapely.union_all(others), lambda q: q + (dx, dy)).buffer(1.6))
            kg = k[ground[k]]
            kg = kg[shapely.contains_xy(ring, x[kg], y[kg])] if not ring.is_empty else kg[:0]
            share = 0.0
            if len(kr):
                filled = len(set(zip((x[kr] // 3.3).astype(int).tolist(), (y[kr] // 3.3).astype(int).tolist())))
                share = min(1.0, filled * 3.3 ** 2 / core.area)
            row = dict(snapshot=r["snapshot"], source_row=r["source_row"], struct_id=r["struct_id"], height_ft="", top_ft="",
                       flight_date="", ground_ft="", roof_returns=len(kr), ground_returns=len(kg),
                       roof_share=f"{share:.2f}", shift_e_ft=f"{dx:.1f}", shift_n_ft=f"{dy:.1f}", stop_reason="",
                       roof="", slope_deg="", rise_ft="", tower_e="", tower_n="", tower_w="", tower_ft="")
            if len(kg) >= 10:
                base = float(np.median(z[kg]))
                row["ground_ft"] = f"{base:.1f}"
            if len(kr) < 20:
                row["stop_reason"] = "few_roof_returns"
            elif len(kg) < 10:
                row["stop_reason"] = "few_ground_returns"
            elif np.percentile(z[kr], 90) - base < 6.56:
                row["stop_reason"] = "roof_under_6.5_ft"
            elif int(r["imagery_date"][:4] or 0) > FLIGHT_YEAR and share < 0.85:
                row["stop_reason"] = "outline_newer_than_survey"
            else:
                row["flight_date"] = (DAY0 + timedelta(days=int(np.median(day[kr])))).isoformat()
                px, py, h = x[kr] - dx, y[kr] - dy, z[kr] - base
                held = levels.cut(r["g"], px, py, h) if r.get("steps") else []
                for p in held if len(held) > 1 else []:
                    inside = p.buffer(-1.64) if p.buffer(-1.64).area > 40 else p
                    k = shapely.contains_xy(inside, px, py)
                    out.append(row | roof(px[k], py[k], h[k], p.area) | dict(roof_returns=int(k.sum()), outline=p, stepped=1, lot=r.get("lot")))
                row.update(roof(px, py, h, g.area))
            if "lot" in r:
                row.update(outline=r["g"], stepped=0, lot=r["lot"])
            out.append(row)
    return out


# ---------- trees ----------
def window_max(a, r):
    import numpy as np
    p = np.pad(a, r, constant_values=-np.inf)
    rows = p[:, : p.shape[1] - 2 * r].copy()
    for k in range(1, 2 * r + 1):
        np.maximum(rows, p[:, k: k + rows.shape[1]], out=rows)
    out = rows[: rows.shape[0] - 2 * r].copy()
    for k in range(1, 2 * r + 1):
        np.maximum(out, rows[k: k + out.shape[0]], out=out)
    return out


def window_mean(a):
    import numpy as np
    p = np.pad(a, 1, mode="edge")
    return sum(p[i: i + a.shape[0], j: j + a.shape[1]] for i in range(3) for j in range(3)) / 9.0


def fill(grid):
    """Fill empty ground cells, mostly under buildings, from their neighbours."""
    import numpy as np
    g = grid.copy()
    for _ in range(60):
        holes = np.isnan(g)
        if not holes.any():
            break
        p = np.pad(g, 1, constant_values=np.nan)
        stack = np.stack([p[i: i + g.shape[0], j: j + g.shape[1]] for i in range(3) for j in range(3)])
        with np.errstate(all="ignore"):
            import warnings
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                g[holes] = np.nanmean(stack, axis=0)[holes]
    return np.where(np.isnan(g), np.nanmedian(g) if np.isfinite(g).any() else 0.0, g)


def crowns(core, near, town, x, y, z, c):
    """Crown rows whose top lies in the block core and inside the town: feet, before clearance."""
    import numpy as np
    import shapely
    x0, y0 = core[0] - MARGIN, core[1] - MARGIN
    n = int(math.ceil((BLOCK + 2 * MARGIN) / M)) + 1
    g = c == 2
    if g.sum() < 100:
        return []
    half = n // 2 + 1
    gi, gj = ((y[g] - y0) // (2 * M)).astype(int), ((x[g] - x0) // (2 * M)).astype(int)
    total, count = np.zeros((half, half)), np.zeros((half, half))
    np.add.at(total, (gi, gj), z[g])
    np.add.at(count, (gi, gj), 1)
    ground = fill(np.where(count > 0, total / np.maximum(count, 1), np.nan))
    v = (c >= 3) & (c <= 5)
    vi, vj = ((y[v] - y0) // M).astype(int), ((x[v] - x0) // M).astype(int)
    h = z[v] - ground[vi // 2, vj // 2]
    ok = (h > 1.6) & (h < MAX_TOP)
    canopy, returns = np.zeros((n, n)), np.zeros((n, n))
    np.maximum.at(canopy, (vi[ok], vj[ok]), h[ok])
    up = ok & (h > 6.56)
    np.add.at(returns, (vi[up], vj[up]), 1)
    for poly in near:
        poly = poly.buffer(M)
        b = poly.bounds
        j0, j1 = max(0, int((b[0] - x0) // M)), min(n, int((b[2] - x0) // M) + 1)
        i0, i1 = max(0, int((b[1] - y0) // M)), min(n, int((b[3] - y0) // M) + 1)
        if j0 < j1 and i0 < i1:
            jj, ii = np.meshgrid(np.arange(j0, j1), np.arange(i0, i1))
            canopy[i0:i1, j0:j1][shapely.contains_xy(poly, x0 + (jj + 0.5) * M, y0 + (ii + 0.5) * M)] = 0.0
    closed = window_max(canopy, 1)
    smooth = window_mean(closed)
    top = np.zeros_like(smooth, dtype=bool)
    for r, lo, hi in ((2, 4, 8), (3, 8, 14), (4, 14, 20), (5, 20, 99)):
        top |= (smooth >= lo * FT) & (smooth < hi * FT) & (smooth >= window_max(smooth, r))
    ti, tj = np.nonzero(top)
    order = np.argsort(-smooth[ti, tj], kind="stable")
    taken, out = np.zeros_like(top), []
    for i, j in zip(ti[order].tolist(), tj[order].tolist()):
        if taken[max(0, i - 2): i + 3, max(0, j - 2): j + 3].any():
            continue
        taken[i, j] = True
        px, py = x0 + (j + 0.5) * M, y0 + (i + 0.5) * M
        if not (core[0] <= px < core[0] + BLOCK and core[1] <= py < core[1] + BLOCK):
            continue
        if returns[max(0, i - 2): i + 3, max(0, j - 2): j + 3].sum() < SUPPORT:
            continue
        height = float(closed[i, j])
        floor, reach = max(6.56, 0.5 * height), 0.0
        for di, dj in ((0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1), (-1, 0), (-1, 1)):
            last, d = smooth[i, j], 0.0
            for k in range(1, 13):
                a, b = i + di * k, j + dj * k
                if not (0 <= a < n and 0 <= b < n) or smooth[a, b] < floor or smooth[a, b] > last + 2:
                    break
                last, d = min(last, smooth[a, b]), k * math.hypot(di, dj) * M
            reach += d + 0.5 * M
        out.append((px, py, height, 2 * max(M, reach / 8)))
    if not out:
        return []
    shapely.prepare(town)
    keep = shapely.contains_xy(town, [t[0] for t in out], [t[1] for t in out])
    out = [t for t, k in zip(out, keep) if k]
    clear = np.full(len(out), CLEAR_MAX)
    if len(near) and out:
        at, dist = shapely.STRtree(near).query_nearest(shapely.points([t[:2] for t in out]), max_distance=CLEAR_MAX,
                                                       return_distance=True, all_matches=False)
        np.minimum.at(clear, at[0], dist)
    return [[round(10 * v) for v in (*t[:2], *t[2:])] + [0, round(10 * q)] for t, q in zip(out, clear.tolist())]


def tree_shaped(row):
    """False for a crown row too thin to be a tree."""
    _, _, height, width, _, clear = row
    return height <= 4 * width and not (height > 3 * width and clear < 120)


def block(args):
    core, rows, near, town, pts = args
    return buildings(rows, near, *pts) if rows else [], crowns(core, near, town, *pts[:4])


# ---------- running ----------
def main():
    import numpy as np
    import shapely
    import massgis
    from massgis import common, structures
    city, town = massgis.town("newton")
    origin = city.grid.origin
    _, kept, _, geoms = structures.load(city, town)
    geoms = shapely.transform(geoms, lambda q: q - origin)
    whole = {k["source_row"]: k for k in kept}
    cut = [dict(whole[row], lot=lot, g=shapely.transform(g, lambda q: q - origin))
           for row, held in attached.pieces(city, town, kept, shapely.transform(geoms, lambda q: q + origin)).items()
           for lot, g in held]
    # Houses are left whole: a porch or a garage is not another building.
    lots = {int(r["source_row"]): r for r in attached.rows("parcels.csv")}
    home = {int(r["source_row"]): int(r["parcel_source_row"]) for r in attached.rows("building-parcel-overlaps.csv") if r["rank"] == "1"}
    for k in kept + cut:
        use = lots[k.get("lot") or home[k["source_row"]]]["use_code"][:3]
        k["steps"] = use not in ("101", "104", "105", "106", "109", "102")
    r = common.reader(common.members(common.archive(town.boundary_archive), town.boundary))
    ids = [rec["TOWN_ID"] for rec in r.iterRecords(fields=["TOWN_ID"])]
    outline, _ = common.shapes(r, town.boundary, city.grid)
    outline = shapely.transform(outline[ids.index(town.town_id)], lambda q: q - origin)
    for k, g in zip(kept, geoms):
        p = g.representative_point()
        k.update(g=g, x=p.x, y=p.y)
    for k in cut:
        p = k["g"].representative_point()
        k.update(x=p.x, y=p.y)
    bounds = outline.buffer(BUFFER_FT).bounds
    files = sorted(POINTS.glob("*.laz"))
    want = json.loads(REGISTER.read_text(encoding="utf-8"))["nodes"]
    if len(files) != want:
        raise SystemExit(f"{len(files)} point files, the register says {want}. Run python -m newton_lidar.fetch.")
    held, days, total = defaultdict(list), Counter(), 0
    with ProcessPoolExecutor() as pool:
        for got in pool.map(read_node, [(str(f), origin, bounds) for f in files], chunksize=16):
            if got is None:
                continue
            x, y, z, c, day = got
            total += len(x)
            days.update(dict(zip(*(q.tolist() for q in np.unique(day, return_counts=True)))))
            for i in range(math.floor((x.min() - MARGIN) / BLOCK), math.floor((x.max() + MARGIN) / BLOCK) + 1):
                for j in range(math.floor((y.min() - MARGIN) / BLOCK), math.floor((y.max() + MARGIN) / BLOCK) + 1):
                    m = ((x >= i * BLOCK - MARGIN) & (x < (i + 1) * BLOCK + MARGIN)
                         & (y >= j * BLOCK - MARGIN) & (y < (j + 1) * BLOCK + MARGIN))
                    if m.any():
                        held[(i, j)].append((x[m], y[m], z[m], c[m], day[m]))
    print(f"{total:,} points read into {len(held)} blocks", flush=True)
    members = defaultdict(list)
    for k in kept + cut:
        members[(math.floor(k["x"] / BLOCK), math.floor(k["y"] / BLOCK))].append(k)
    index = shapely.STRtree(geoms)

    def jobs():
        for i, j in sorted(held):
            near = geoms[index.query(shapely.box(i * BLOCK - 160, j * BLOCK - 160, (i + 1) * BLOCK + 160, (j + 1) * BLOCK + 160))]
            pts = tuple(np.concatenate(a) for a in zip(*held.pop((i, j))))
            yield (i * BLOCK, j * BLOCK), members.get((i, j), []), near, outline, pts

    rows, tops = [], []
    with ProcessPoolExecutor(8) as pool:
        for n, (b, t) in enumerate(pool.map(block, jobs()), 1):
            rows += b
            tops += t
            print(f"block {n}: {len(b)} structures, {len(t)} crowns", flush=True)
    # The parts of each outline: its lots, each whole or in its levels.
    parts, stepped = defaultdict(list), {(r["source_row"], r["lot"]) for r in rows if r.get("stepped")}
    for r in rows:
        if "outline" in r and (r["stepped"] or (r["source_row"], r["lot"]) not in stepped):
            parts[r["source_row"]].append(r)
    cut_up = {k["source_row"] for k in cut}
    for row in list(parts):         # the levels of an outline that is also cut at lot lines come from its pieces
        if row in cut_up:
            parts[row] = [r for r in parts[row] if r["lot"]]
        parts[row].sort(key=lambda r: (-r["outline"].area, r["outline"].wkt))
    flat = [r | dict(source_row=row + n * attached.STEP, parcel_source_row=r["lot"] or home[row],
                     area_sqft=round(r["outline"].area), outline=shapely.to_wkt(r["outline"], rounding_precision=1))
            for row, held in sorted(parts.items()) for n, r in enumerate(held, 1)]
    rows = [r for r in rows if "outline" not in r]
    seen = {r["source_row"] for r in rows}
    rows += [dict.fromkeys(FIELDS, "") | dict(snapshot=k["snapshot"], source_row=k["source_row"], struct_id=k["struct_id"],
                                              stop_reason="no_points") for k in kept if k["source_row"] not in seen]
    rows.sort(key=lambda r: r["source_row"])
    common.write_csv(HEIGHTS, rows, FIELDS)
    columns = FIELDS + ["parcel_source_row", "stepped", "area_sqft", "outline"]
    common.write_csv(PARTS, [{k: r[k] for k in columns} for r in flat], columns)
    tops = sorted(t for t in tops if tree_shaped(t))
    flown = [(DAY0 + timedelta(days=d)).isoformat() for d in sorted(days) if days[d] > total / 1000]
    doc = dict(title="Newton tree crowns from the 2021 USGS LiDAR",
               credit=f"U.S. Geological Survey, 3D Elevation Program lidar point cloud, project {PROJECT}",
               source=TILESET, license="USGS 3DEP data are in the public domain", flown=flown, season="leaf off",
               crs=city.grid.crs, origin=list(origin), unit="0.1 US survey foot",
               method=__doc__.split("Tree crowns\n")[1].strip(),
               fields=["east", "north", "height", "crown", "city", "clear"], counts=dict(crowns=len(tops)),
               rows=tops, city_clear=[])
    CROWNS.parent.mkdir(parents=True, exist_ok=True)
    CROWNS.write_bytes(gzip.compress((json.dumps(doc, separators=(",", ":")) + "\n").encode(), mtime=0))
    print("flown", flown)
    check()


def check():
    with HEIGHTS.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    if len({r["struct_id"] for r in rows}) != len(rows):
        raise SystemExit("lidar-heights.csv repeats a structure")
    if any(bool(r["height_ft"]) == bool(r["stop_reason"]) for r in rows):
        raise SystemExit("lidar-heights.csv has a row with both or neither of a height and a stop reason")
    d = json.loads(gzip.decompress(CROWNS.read_bytes()))
    if d["counts"]["crowns"] != len(d["rows"]) or any(len(r) != 6 or not MIN_TOP * 8 < r[2] <= MAX_TOP * 10 for r in d["rows"]):
        raise SystemExit("canopy.json.gz has a wrong count or a row out of range")
    print(f"heights: {sum(bool(r['height_ft']) for r in rows)} of {len(rows)} structures;",
          dict(Counter(r["stop_reason"] for r in rows if r["stop_reason"])), f"crowns: {len(d['rows'])}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    check() if ap.parse_args().check else main()
