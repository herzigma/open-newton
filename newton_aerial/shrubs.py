"""Build data/newton/walk/green/shrubs.json.gz: hedges and evergreen shrubs, from the 2025 photographs and the 2021 laser survey.

    python -m newton_aerial.shrubs            # write the file (needs work/rgbn.npy and work/laser.npy)
    python -m newton_aerial.shrubs --check    # check the committed file; standard library only

A hedge was green and bright in the infrared before the leaves came out, like a pine, but the laser found it between 1.5 and
13 ft high. Those within 70 ft of a building are kept, or 45 ft of a street, or in a cemetery; deeper in the woods nobody walks by. Each patch is filled with round shrubs, the largest that fit first, so a hedge comes out as a row of them. Shrubs
that lose their leaves do not show in the photographs, so there are more than these.

rows    by 250 ft square: [east, north, x, y, width, height, x, y, ...]. east and north count squares; x and y are feet inside
        it, and width and height are in half feet.
"""
import argparse
from collections import defaultdict

from newton_aerial import CREDIT, ROOT
from newton_streets import CITY_OUT, OSM_OUT, common
from newton_walk import OUT, SCHEMA

FILE, CELL, BLOCK = OUT / "green/shrubs.json.gz", 250, 1000
GREEN, DARK = 0.3, 112
LOW, HIGH = 1.5, 13


def build():
    import cv2
    import numpy as np
    from newton_aerial import H, W, WORK, X0, Y1, buildings
    from newton_aerial.colors import index
    photo, laser = np.load(WORK / "rgbn.npy", mmap_mode="r"), np.load(WORK / "laser.npy", mmap_mode="r")
    trees = common.read_gz(OUT / "green/canopy.json.gz")["rows"]
    ever = common.read_gz(OUT / "green/evergreen.json.gz")["evergreen"]
    crowns = defaultdict(list)
    for (e, n, _, wide, *_), green in zip(trees, ever):
        if green == "1":
            crowns[int(Y1 - n / 10) // BLOCK, int(e / 10 - X0) // BLOCK].append((e / 10, n / 10, wide / 20))
    rows, edge, small = defaultdict(list), 20, np.ones((2, 2), "u1")
    beside = np.zeros((H // 4, W // 4), "u1")                   # a quarter of the scale
    spot = lambda xy: np.round((np.asarray(xy) - [X0, Y1]) * [0.25, -0.25]).astype("i4")  # noqa: E731
    for _, g in buildings():
        x, y = spot(g.centroid.coords[0])
        cv2.circle(beside, (int(x), int(y)), int((70 + (g.area / 3.1) ** 0.5) / 4), 1, -1)
    for f in common.read_gz(OSM_OUT / "streets.json.gz")["features"]:
        for g in f["g"] if f["kind"] == "line" else []:
            cv2.polylines(beside, [spot(np.reshape(g, (-1, 2)) / 10)], False, 1, 24)
    for f in common.read_gz(CITY_OUT / "cemeteries.json.gz")["features"]:
        for g in f["g"]:
            cv2.fillPoly(beside, [spot(np.reshape(g[0] if isinstance(g[0], list) else g, (-1, 2)) / 10)], 1)
    yy, xx = np.mgrid[-6:7, -6:7]
    for r in range(0, H, BLOCK):
        for c in range(0, W, BLOCK):
            a, b = max(0, r - edge), max(0, c - edge)
            a1, b1 = min(H, r + BLOCK + edge), min(W, c + BLOCK + edge)
            v = np.asarray(photo[a:a1, b:b1]).astype("f4")
            if not v.any():
                continue
            above = np.repeat(np.repeat(np.asarray(laser[1, (H - a1) // 2:(H - a) // 2, b // 2:b1 // 2])[::-1], 2, 0), 2, 1) / 3
            above = cv2.dilate(above.astype("f4"), np.ones((5, 5), "u1"))
            on = (index(v) > GREEN) & (v[..., :3].mean(2) < DARK) & (above >= LOW) & (above <= HIGH)
            on &= np.repeat(np.repeat(beside[a // 4:(a1 + 3) // 4, b // 4:(b1 + 3) // 4], 4, 0), 4, 1)[:on.shape[0], :on.shape[1]] > 0
            on = cv2.morphologyEx(cv2.morphologyEx(on.astype("u1"), cv2.MORPH_OPEN, small), cv2.MORPH_CLOSE, np.ones((3, 3), "u1"))
            for i in (-1, 0, 1):                                # not the skirts of a pine, which is drawn as a tree
                for j in (-1, 0, 1):
                    for x, y, w in crowns.get((r // BLOCK + i, c // BLOCK + j), []):
                        cv2.circle(on, (int(x - X0 - b), int(Y1 - y - a)), int(w + 1), 0, -1)
            far = cv2.distanceTransform(np.pad(on, 1), cv2.DIST_L2, 5)[1:-1, 1:-1]
            at = np.argwhere(far >= 1.8)
            for p, q in at[np.argsort(-far[at[:, 0], at[:, 1]], kind="stable")]:
                wide = min(4.5, float(far[p, q]))
                if not on[p, q]:
                    continue
                near = (yy ** 2 + xx ** 2) <= (1.75 * wide) ** 2
                p0, q0 = p - 6, q - 6
                sub = on[max(0, p0):p + 7, max(0, q0):q + 7]
                sub[near[max(0, -p0):max(0, -p0) + sub.shape[0], max(0, -q0):max(0, -q0) + sub.shape[1]]] = 0
                if r <= a + p < r + BLOCK and c <= b + q < c + BLOCK:
                    x, y = X0 + b + q + 0.5, Y1 - a - p - 0.5
                    i, j = int(x // CELL), int(y // CELL)
                    rows[i, j] += [int(x - i * CELL), int(y - j * CELL), round(5 * wide), round(2 * min(float(above[p, q]), 4 + 3 * wide))]
    common.write_gz(FILE, common.header(schema=SCHEMA, what=__doc__.split("more than these.\n\n")[1].strip(), credit=CREDIT + "; U.S. Geological Survey, 3D Elevation Program",
                                        cell_ft=CELL, count=sum(len(v) for v in rows.values()) // 4, rows=[[i, j, *v] for (i, j), v in sorted(rows.items())]))
    check()


def check():
    d = common.read_gz(FILE)
    if any((len(r) - 2) % 4 or min(r[2:]) < 0 or max(r[2::4] + r[3::4]) > CELL for r in d["rows"]) or d["count"] != sum(len(r) // 4 for r in d["rows"]):
        raise SystemExit("FAIL shrubs.json.gz: a row is out of range")
    print(f"{FILE.relative_to(ROOT).as_posix()}: {d['count']:,} shrubs, {FILE.stat().st_size:,} bytes")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    check() if ap.parse_args(argv).check else build()


if __name__ == "__main__":
    main()
