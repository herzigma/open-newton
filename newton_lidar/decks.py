"""Find Newton's bridge decks in the USGS LiDAR points.

    python -m newton_lidar.decks

The survey classes every return from a bridge deck as 17. Returns that lie within a few feet of each other are one deck.
Its outline is the edge of those returns and its surface a smooth fit through them, read on the 12.5 ft posts that the
Walk's ground uses near a bridge. Writes data/newton/lidar-decks.json.gz. Needs the points from newton_lidar.fetch.

Under a deck the USGS bare-earth raster already shows the road, track or water below, so newton_walk.grades needs only
this file to put one level over the other.
"""
import json
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from newton_lidar.measure import FT, POINTS, REGISTER
from newton_streets import ROOT, common

OUT = ROOT / "data/newton/lidar-decks.json.gz"
POST, CELL = 12.5, 5.0          # ft: between the Walk's fine posts; of the raster that groups returns
LEAST_SQFT, LEAST_RETURNS = 150, 40
REACH, EDGE = 32.0, 90.0        # ft: returns a post's height is fitted to; posts kept past the outline, for the approaches


def read(args):
    path, origin = args
    import laspy
    from pyproj import Transformer
    las = laspy.read(path)
    keep = np.asarray(las.classification) == 17
    if not keep.any():
        return None
    r = 6378137.0
    lon = np.degrees(np.asarray(las.x)[keep] / r)
    lat = np.degrees(2 * np.arctan(np.exp(np.asarray(las.y)[keep] / r)) - np.pi / 2)
    x, y = Transformer.from_crs("EPSG:4269", "EPSG:2249", always_xy=True).transform(lon, lat)
    return np.column_stack([x - origin[0], y - origin[1], np.asarray(las.z)[keep] * FT])


def groups(p):
    """A label per point: returns within 7 ft of each other across and 1 ft up or down are one deck, so that a ramp that
    passes close over or beside another is a deck of its own."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    from scipy.spatial import cKDTree
    pairs = cKDTree(p * [1, 1, 7]).query_pairs(7.0, output_type="ndarray")
    return connected_components(coo_matrix((np.ones(len(pairs)), pairs.T), shape=(len(p),) * 2), directed=False)[1]


def fit(p, x, y):
    """The deck's height at (x, y): a tilted plane through the returns around it, the nearest weighing most."""
    d = np.hypot(p[:, 0] - x, p[:, 1] - y)
    reach = max(REACH, np.partition(d, min(len(d) - 1, 25))[min(len(d) - 1, 25)] * 1.3)
    near = d < reach
    q, w = p[near], np.sqrt((1 - (d[near] / reach) ** 2) ** 2 + 1e-3)
    a = np.column_stack([np.ones(len(q)), q[:, 0] - x, q[:, 1] - y])
    for _ in range(2):              # once more without what stands on the deck
        c, *_ = np.linalg.lstsq(a * w[:, None], q[:, 2] * w, rcond=None)
        off = np.abs(q[:, 2] - a @ c)
        w = np.where(off > max(0.6, 2.5 * np.median(off)), 0, w)
    return float(c[0])


def main():
    import shapely
    origin = common.grid().origin
    files = sorted(POINTS.glob("*.laz"))
    want = json.loads(REGISTER.read_text(encoding="utf-8"))["nodes"]
    if len(files) != want:
        raise SystemExit(f"{len(files)} point files, the register says {want}. Run python -m newton_lidar.fetch.")
    with ProcessPoolExecutor() as pool:
        p = np.concatenate([q for q in pool.map(read, [(str(f), origin) for f in files], chunksize=16) if q is not None])
    p = p[np.lexsort(p.T)]
    name, decks = groups(p), []
    for k in np.unique(name):
        q = p[name == k]
        if len(q) < LEAST_RETURNS:
            continue
        thin = q[np.unique((q[:, :2] / 1.5).astype(int), axis=0, return_index=True)[1]]
        edge = shapely.concave_hull(shapely.multipoints(thin[:, :2]), ratio=min(0.25, 14 / max(30, np.ptp(q[:, :2], axis=0).max())))
        edge = shapely.make_valid(edge.buffer(4).buffer(-3).simplify(1.5))
        edge = max(shapely.get_parts(edge), key=lambda g: g.area)
        if edge.geom_type != "Polygon" or edge.area < LEAST_SQFT:
            continue
        edge = shapely.Polygon(edge.exterior)
        x0, y0, x1, y1 = (v / POST for v in edge.buffer(EDGE).bounds)
        posts = [(i, j) for i in range(int(np.ceil(x0)), int(x1) + 1) for j in range(int(np.ceil(y0)), int(y1) + 1)
                 if edge.distance(shapely.Point(i * POST, j * POST)) <= EDGE]
        decks.append(dict(ring=[round(v * 10) for v in shapely.get_coordinates(edge)[:-1].ravel()], returns=len(q),
                          posts=[[i, j, round(fit(q, i * POST, j * POST) * 10)] for i, j in posts]))
    decks.sort(key=lambda d: d["ring"][:2])
    common.write_gz(OUT, dict(schema=1, what="Bridge decks measured from USGS LiDAR returns of class 17", unit="0.1 ft; heights NAVD88",
                              post_ft=POST, posts="[east post, north post, height]: posts are 12.5 ft apart, counted from the grid's origin",
                              count=len(decks), decks=decks))
    print(f"{OUT.relative_to(ROOT).as_posix()}: {len(p):,} returns, {len(decks)} decks, {OUT.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
