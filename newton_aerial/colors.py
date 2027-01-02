"""The color of each roof, and which trees are evergreen, from the 2025 photographs.

    python -m newton_aerial.colors            # write both files (needs newton_aerial.photos first)
    python -m newton_aerial.colors --check    # check the committed files; standard library only

data/newton/walk/fronts/roof-colors.json.gz   rows [source_row, red, green, blue]: the middle color, 0 to 255, of the sunlit
    part of each roof, 3 ft in from its edge. Roofs mostly under trees are left out.
data/newton/walk/green/evergreen.json.gz      evergreen: a character for each row of canopy.json.gz, 1 for a crown that was
    dark green and bright in the infrared in the photographs, which were taken before the leaves came out.
"""
import argparse
import gzip
import json

from newton_aerial import CREDIT, ROOT

ROOFS, TREES, CANOPY = (ROOT / f"data/newton/walk/{p}.json.gz" for p in ("fronts/roof-colors", "green/evergreen", "green/canopy"))
GREEN, DARK = 0.34, 108      # the infrared index and the brightness that part a pine from a lawn or a bare crown


def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def write(path, doc):
    path.write_bytes(gzip.compress((json.dumps(doc, separators=(",", ":")) + "\n").encode(), 9, mtime=0))


def index(v):
    """The vegetation index of pixels [..., red, green, blue, infrared]."""
    return (v[..., 3] - v[..., 0]) / (v[..., 3] + v[..., 0] + 1)


def build():
    import numpy as np
    from newton_aerial import H, W, WORK, buildings, mask, window
    from newton_streets.common import sha256_file
    photo = np.load(WORK / "rgbn.npy", mmap_mode="r")
    rows = []
    for row, g in buildings():
        q = g.buffer(-3)
        q = g.buffer(-1) if q.is_empty or q.area < 60 else q
        if q.is_empty:
            continue
        box = window(q.bounds[0] - 1, q.bounds[1] - 1, q.bounds[2] + 2, q.bounds[3] + 2)
        if box[0].stop - box[0].start < 2 or box[1].stop - box[1].start < 2:
            continue
        v = np.asarray(photo[box])[mask(q, *box)].astype(float)
        if len(v) < 40 or np.median(index(v)) > 0.22:
            continue
        light = v[:, :3].mean(1)
        sunny = v[(light >= np.percentile(light, 35)) & (light <= np.percentile(light, 90))]
        rows.append([row, *(int(c) for c in np.median(sunny[:, :3], axis=0))])
    write(ROOFS, dict(credit=CREDIT, what=__doc__.split("roof-colors.json.gz   ")[1].split("\ndata/")[0].replace("\n   ", ""), count=len(rows), rows=sorted(rows)))
    marks = []
    for e, n, _, wide, *_ in read(CANOPY)["rows"]:
        r = max(3, min(25, wide * 0.035))
        box = window(e / 10 - r, n / 10 - r, e / 10 + r, n / 10 + r)
        v = np.asarray(photo[box]).reshape(-1, 4).astype(float)
        marks.append("1" if len(v) and np.median(index(v)) > GREEN and np.median(v[:, :3].mean(1)) < DARK else "0")
    write(TREES, dict(credit=CREDIT, what=__doc__.split("evergreen.json.gz      ")[1].strip().replace("\n   ", ""), canopy_sha256=sha256_file(CANOPY), evergreen="".join(marks)))
    assert photo.shape == (H, W, 4)
    check()


def check():
    from newton_streets.common import sha256_file
    roofs, trees = read(ROOFS), read(TREES)
    if roofs["count"] != len(roofs["rows"]) or any(not 0 <= c <= 255 for r in roofs["rows"] for c in r[1:]):
        raise SystemExit("FAIL roof-colors.json.gz")
    if trees["canopy_sha256"] != sha256_file(CANOPY) or len(trees["evergreen"]) != len(read(CANOPY)["rows"]):
        raise SystemExit("FAIL evergreen.json.gz was made for another canopy.json.gz")
    n = trees["evergreen"].count("1")
    print(f"{len(roofs['rows']):,} roof colors, {ROOFS.stat().st_size:,} bytes; {n:,} evergreens of {len(trees['evergreen']):,} trees, {TREES.stat().st_size:,} bytes")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    check() if ap.parse_args(argv).check else build()


if __name__ == "__main__":
    main()
