"""Cut an outline where its roof steps up or down by a storey or more.

One MassGIS outline can hold a four-storey mill and its one-storey sheds. The roof returns are laid on a 4 ft grid
turned to the building's own axis, and the two groups of cells that differ most are taken apart when they stand
8.5 ft or more apart, each is mostly one level (over half its cells within 5 ft of its middle), the lower one is flat
(so that a sloping roof is not taken for a step), and each covers a tenth of the outline and 500 square feet. Parts under 12 ft wide (a stair head, a row of air conditioners) stay with
their neighbour. A part is looked at once more for a third level.
"""
CELL, STEP_FT, MIN_SQFT, MIN_SHARE, NARROW, MIN_RETURNS = 4.0, 8.5, 500, 0.1, 6.0, 40


def step(h):
    """The height that best parts the cells into two groups, or None when they are one roof."""
    import numpy as np
    s = np.sort(h)
    n = len(s)
    low = np.cumsum(s)[:-1]
    k = np.arange(1, n)
    gap = (s.sum() - low) / (n - k) - low / k
    at = int(np.argmax(k * (n - k) * gap ** 2))
    a, b = s[: at + 1], s[at + 1:]
    if np.median(b) - np.median(a) < STEP_FT or min(len(a), len(b)) < MIN_SHARE * n:
        return None
    if any((np.abs(q - np.median(q)) < 5).mean() < 0.55 for q in (a, b)):
        return None
    return float((s[at] + s[at + 1]) / 2)


def cut(g, x, y, h, depth=2):
    """[polygon, ...]: g, or its parts at different levels. x, y in the outline's own place, h feet above ground."""
    import numpy as np
    import shapely
    from shapely import affinity
    if depth == 0 or g.area < 2 * MIN_SQFT or len(h) < 80:
        return [g]
    ring = np.asarray(g.minimum_rotated_rectangle.exterior.coords)
    d = np.diff(ring, axis=0)
    d = d[np.argmax(np.hypot(*d.T))]
    turn, at = np.degrees(np.arctan2(d[1], d[0])), g.centroid
    flat = affinity.rotate(g, -turn, origin=at)
    c, s = np.cos(np.radians(-turn)), np.sin(np.radians(-turn))
    u, v = at.x + (x - at.x) * c - (y - at.y) * s, at.y + (x - at.x) * s + (y - at.y) * c
    x0, y0 = flat.bounds[:2]
    i, j = ((u - x0) // CELL).astype(int), ((v - y0) // CELL).astype(int)
    order = np.lexsort((h, j, i))
    i, j, z = i[order], j[order], h[order]
    first = np.nonzero(np.r_[True, (np.diff(i) != 0) | (np.diff(j) != 0)])[0]
    count = np.diff(np.r_[first, len(z)])
    mid, i, j = z[first + count // 2], i[first], j[first]
    t = step(mid)
    if t is None:
        return [g]
    up = mid > t
    # The slope of the lower roof, from neighbouring cells that both belong to it.
    grid = np.full((i.max() + 2, j.max() + 2), np.nan)
    grid[i[~up], j[~up]] = mid[~up]
    rise = np.hypot(grid[1:, :-1] - grid[:-1, :-1], grid[:-1, 1:] - grid[:-1, :-1])
    if np.isfinite(rise).sum() < 8 or np.degrees(np.arctan(np.nanmedian(rise) / CELL)) > 8:
        return [g]
    cells = shapely.box(x0 + i[up] * CELL, y0 + j[up] * CELL, x0 + (i[up] + 1) * CELL, y0 + (j[up] + 1) * CELL)
    square = dict(join_style="mitre")
    sound = lambda q: shapely.set_precision(shapely.make_valid(q), 0.01)  # noqa: E731
    flat = sound(flat)
    high = shapely.union_all(cells).buffer(NARROW / 2, **square).buffer(-NARROW * 1.5, **square).buffer(NARROW, **square)
    high = sound(shapely.intersection(sound(high.simplify(3)), flat))
    low = sound(shapely.difference(flat, high))
    low = sound(shapely.intersection(sound(low.buffer(-NARROW, **square).buffer(NARROW + 0.01, **square)), low))
    high = sound(shapely.difference(flat, low))
    parts = [p for q in (high, low) for p in shapely.get_parts(q) if p.geom_type == "Polygon"]
    keep = [p for p in parts if p.area >= MIN_SQFT and not p.buffer(-NARROW).is_empty
            and shapely.contains_xy(p, u, v).sum() >= MIN_RETURNS]
    if len(keep) < 2:
        return [g]
    for p in parts:
        if not any(p is q for q in keep):
            best = max(range(len(keep)), key=lambda k: (keep[k].buffer(0.5).intersection(p).area, -keep[k].distance(p)))
            keep[best] = shapely.union(keep[best], p)
    out = []
    for p in keep:
        p = max(shapely.get_parts(p.buffer(0.05, **square).buffer(-0.05, **square)), key=lambda q: q.area)
        p = affinity.rotate(p, turn, origin=at)
        m = shapely.contains_xy(p, x, y)
        if m.sum() < MIN_RETURNS or shapely.contains_xy(p.buffer(-1.64), x, y).sum() < MIN_RETURNS / 2:
            return [g]
        out += cut(p, x[m], y[m], h[m], depth - 1)
    return out if abs(sum(p.area for p in out) - g.area) < 0.02 * g.area else [g]
