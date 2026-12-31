"""Read a house from the USGS LiDAR points as a few plain blocks: boxes under gabled, hipped, lean-to or flat-topped roofs, and
round turrets. newton_lidar.landmarks uses this for the houses.

Following every patch of returns (landmarks.faces) suits a church, whose roofs are large. A Victorian house has a dozen small
ones, and the lines between them come out ragged. Blocks cannot: each has straight walls and true ridges, and where two
blocks meet the higher one shows. They are fitted by making the roof they form together lie as near to the returns as it can.
"""
import math

import numpy as np

WALL = 99.0                 # the "slope" of a side the roof does not fall to: a gable end, or the high side of a lean-to
CAP = 5.0                   # ft: a return further off than this counts no more than this
MOST = 9                    # blocks to a house


def height(b, u, v):
    """The roof of one block at each point, 0 outside it. b: u0, u1, v0, v1, eaves, the slope up from each of those four
    sides, top."""
    d = np.stack([u - b[0], b[1] - u, v - b[2], b[3] - v])
    z = np.minimum(b[9], b[4] + (np.asarray(b[5:9])[:, None] * d).min(0))
    return np.where((d > 0).all(0), z, 0.0)


def slab(b):
    """Whether a block is half a gable that stands up more than a story and a half on its own, which no house has."""
    for (s, t), wide in (((b[5], b[6]), b[1] - b[0]), ((b[7], b[8]), b[3] - b[2])):
        if (s < WALL) != (t < WALL) and min(min(s, t) * wide, b[9] - b[4]) > 13:
            return True
    return False


def cone(t, u, v):
    """The roof of a turret: u, v, radius, eaves, slope, top."""
    d = t[2] - np.hypot(u - t[0], v - t[1])
    return np.where(d > 0, np.minimum(t[5], t[3] + t[4] * d), 0.0)


def arcs(ring):
    """Round bays of an outline: [(u, v, radius, ways)] of each run of short edges that turns steadily through a third of a
    circle. ways: the axis directions the bay looks in, one for a bow on a wall and two for a turret on a corner."""
    import shapely
    p = shapely.get_coordinates(shapely.simplify(shapely.Polygon(ring), 0.3).exterior)[:-1]
    n = len(p)
    e = np.roll(p, -1, 0) - p
    long = np.hypot(*e.T)
    a = np.arctan2(e[:, 1], e[:, 0])
    turn = (np.roll(a, -1) - a + math.pi) % (2 * math.pi) - math.pi     # at the end of each edge
    bend = (np.minimum(long, np.roll(long, -1)) < 9) & (np.abs(turn) > 0.08) & (np.abs(turn) < 0.95)
    if bend.all():
        return []
    start = next(k for k in range(n) if not bend[k])
    out, run = [], []
    for k in [(start + i) % n for i in range(n + 1)]:
        if bend[k]:
            run.append(k)
            continue
        if len(run) > 2 and abs(turn[run].sum()) > 1.2 and abs(np.sign(turn[run]).sum()) == len(run):
            q = p[[(j + 1) % n for j in run]]           # the corners it turns at
            (x, y, c), *_ = np.linalg.lstsq(np.column_stack([2 * q, np.ones(len(q))]), (q ** 2).sum(1), rcond=None)
            r = math.sqrt(max(c + x * x + y * y, 0))
            to = q.mean(0) - (x, y)
            to = to / max(np.hypot(*to), 1e-6)
            if 3 < r < 16:
                out.append((float(x), float(y), r, tuple((k, math.copysign(1.0, to[k])) for k in (0, 1) if abs(to[k]) > 0.42)))
        run = []
    return out


def rooms(domain):
    """The largest boxes that fit an outline, along its own lines: (u0, v0, u1, v1), the biggest first."""
    import shapely
    xy = shapely.get_coordinates(domain)
    lines = []
    for q in xy.T:
        got = []
        for x in np.sort(q):
            if not got or x - got[-1] > 2.5:
                got.append(float(x))
        lines.append(got)
    a, b, c, d = domain.bounds
    n, m = int(c - a) + 1, int(d - b) + 1
    gu, gv = np.meshgrid(a + 0.5 + np.arange(n), b + 0.5 + np.arange(m), indexing="ij")
    area = np.zeros((n + 1, m + 1))
    area[1:, 1:] = shapely.contains_xy(domain, gu, gv).cumsum(0).cumsum(1)
    out = []
    for i, u0 in enumerate(lines[0]):
        for u1 in lines[0][i + 1:]:
            for j, v0 in enumerate(lines[1]):
                for v1 in lines[1][j + 1:]:
                    if u1 - u0 < 6 or v1 - v0 < 6:
                        continue
                    i0, i1, j0, j1 = int(u0 - a), int(u1 - a), int(v0 - b), int(v1 - b)
                    full = area[i1, j1] - area[i0, j1] - area[i1, j0] + area[i0, j0]
                    if full > 0.93 * (i1 - i0) * (j1 - j0):
                        out.append((u0, v0, u1, v1))
    out.sort(key=lambda q: -(q[2] - q[0]) * (q[3] - q[1]))
    keep = []
    for q in out:
        if not any(k[0] <= q[0] and k[1] <= q[1] and k[2] >= q[2] and k[3] >= q[3] for k in keep):
            keep.append(q)
    return keep[:10]


def corner(arc, u, v):
    """What a round bay takes from the boxes: all that lies beyond its middle, in the ways it looks."""
    x, y, r, ways = arc
    p = (u - x, v - y)
    on = np.ones(np.shape(u), bool)
    for k, sign in ways:
        on &= p[k] * sign > 0
    if len(ways) == 1:
        on &= np.abs(p[1 - ways[0][0]]) < r
    return on


class Fit:
    """The returns of one house, and how far a set of blocks lies from them."""

    strict = True               # no tall half gables
    boxes = False               # flat-topped boxes only, but for a porch: a mansard roof seen from above

    def __init__(self, u, v, h, cls, domain, bays):
        import shapely
        from scipy import ndimage
        a, b, c, d = domain.buffer(7).bounds
        roof = (cls == 6) & (h > 5) & shapely.contains_xy(domain.buffer(3), u, v)
        soil = (cls == 2) & shapely.contains_xy(domain.buffer(7), u, v)
        n, m = int((c - a) / 2) + 1, int((d - b) / 2) + 1
        seen = np.zeros((n, m), bool)
        for k in (roof, soil):
            seen[((u[k] - a) // 2).astype(int).clip(0, n - 1), ((v[k] - b) // 2).astype(int).clip(0, m - 1)] = True
        gu, gv = (q.ravel() for q in np.meshgrid(a + 1 + 2 * np.arange(n), b + 1 + 2 * np.arange(m), indexing="ij"))
        blank = ~ndimage.binary_dilation(seen).ravel()
        inside = shapely.contains_xy(domain, gu, gv)
        # Every return, then the places with none: under a tree the outline alone says whether there is a house.
        self.u = np.concatenate([u[roof], u[soil], gu[blank]])
        self.v = np.concatenate([v[roof], v[soil], gv[blank]])
        self.h = np.concatenate([h[roof], np.zeros(soil.sum()), np.where(inside[blank], np.nan, 0.0)])
        self.w = np.concatenate([np.ones(roof.sum()), np.ones(soil.sum()), np.where(inside[blank], 0.45, 0.9)])
        self.roofs = int(roof.sum())
        self.dark = np.isnan(self.h)
        self.box = domain.bounds
        self.free = ~np.any([corner(a, self.u, self.v) for a in bays], axis=0) if bays else np.ones(len(self.u), bool)

    def over(self, b):
        return height(b, self.u, self.v) * self.free

    def off(self, z):
        e = np.minimum(np.abs(z - self.h), CAP)
        e[self.dark] = np.where(z[self.dark] > 0, 0, CAP)
        return e * self.w

    def total(self, z):
        return float(self.off(z).sum())

    def roof(self, blocks, turrets):
        z = np.zeros(len(self.u))
        for b in blocks:
            z = np.maximum(z, self.over(b))
        for t in turrets:
            z = np.maximum(z, cone(t, self.u, self.v))
        return z

    def settle(self, b, rest, rounds=((4, 3), (2, 2), (1, 1), (0.5, 0.5))):
        """Move one block's sides, heights and slopes, one at a time, for as long as that brings the roof nearer."""
        best = self.total(np.maximum(rest, self.over(b)))
        for side, up in rounds:
            for _ in range(12):
                was = best
                flat = all(s == WALL for s in b[5:9])
                for k in range(10):
                    if 5 <= k < 9 and self.boxes and b[9] > 17:
                        continue
                    if 5 <= k < 9:
                        tries = [b[k] * 1.15, b[k] / 1.15, b[k ^ 1], WALL] if b[k] < WALL else [0.35, 0.8, 1.4]
                    else:
                        step = side if k < 4 else up
                        tries = [b[k] + step, b[k] - step]
                    for q in tries:
                        c = list(b)
                        c[k] = q
                        if flat and k in (4, 9):
                            c[4] = c[9] = q
                        c = [c]
                        if k < 4:               # a side can move alone, or the block with it
                            c.append([*b])
                            c[1][k], c[1][k ^ 1] = q, b[k ^ 1] + q - b[k]
                        for t in c:
                            if t[1] - t[0] < 4 or t[3] - t[2] < 4 or t[4] < 5 or t[9] < t[4] or not all(0.08 < s < 4 or s == WALL for s in t[5:9]) or self.strict and slab(t):
                                continue
                            got = self.total(np.maximum(rest, self.over(t)))
                            if got < best - 0.05:
                                b, best = t, got
                if best > was - 0.5:
                    break
        return b, best


def starts(box, z, boxes=False):
    """A block over a box in each plain form, for heights z of the returns on it."""
    u0, v0, u1, v1 = box
    if boxes and np.percentile(z, 60) > 17:
        return [[u0, u1, v0, v1, t, WALL, WALL, WALL, WALL, t] for t in map(float, np.percentile(z, [40, 65, 88]))]
    low, mid, top = np.percentile(z, [12, 50, 96])
    low = max(low, 5.0)
    rise = max(top - low, 0.5)
    a, b = 2 * rise / max(v1 - v0, 4), 2 * rise / max(u1 - u0, 4)
    a, b = (float(np.clip(s, 0.1, 3.5)) for s in (a, b))
    side = [u0, u1, v0, v1]
    out = [[*side, low, WALL, WALL, a, a, top + 1], [*side, low, b, b, WALL, WALL, top + 1], [*side, low, max(a, b), max(a, b), max(a, b), max(a, b), top + 1],
           [*side, mid, WALL, WALL, WALL, WALL, mid], [*side, low, 2.2, 2.2, 2.2, 2.2, top]]
    for k in range(4):                          # a lean-to, low on one side
        s = [WALL] * 4
        s[k] = float(np.clip((b if k < 2 else a) / 2, 0.1, 1.5))
        out.append([*side, low, *s, top + 1])
    return out


def fit(u, v, h, cls, domain, mansard=False):
    """(blocks, turrets, bays, share): what a house is made of, the bays its turrets stand in, and how much of the returns'
    height it leaves unexplained, 0 to 1."""
    import shapely
    bays = [a for g in shapely.get_parts(domain) for a in arcs(g.exterior.coords) if a[3]]
    f = Fit(u, v, h, cls, domain, bays)
    f.boxes = mansard
    if f.roofs < 60:
        return [], [], [], 1.0
    on = ~f.dark & (f.h > 0)
    zero = np.zeros(len(f.u))
    space = rooms(domain)

    def within(box):
        return on & (f.u > box[0]) & (f.u < box[2]) & (f.v > box[1]) & (f.v < box[3])

    def attempt():
        first = []
        for box in [f.box, *space[:7]]:
            z = f.h[within(box)]
            if len(z) > 25:
                first += sorted((f.settle(s, zero, ((4, 3), (2, 2))) for s in starts(box, z, f.boxes)), key=lambda q: q[1])[:3]
        ends = []
        for block, _ in sorted(first, key=lambda q: q[1])[:6]:
            got = grow(f, [block], bays, space, on, within)
            ends.append((got[2] + 14 * len(got[0]), got))
        return min(ends, key=lambda q: q[0])

    cost, best = attempt()
    if not mansard:
        f.strict = False
        other = attempt()
        if other[0] < 0.85 * cost:          # the tall half gable is really there
            best = other[1]
        else:
            f.strict = True
    blocks, turrets, now = best
    blocks, now = tidy(f, blocks, turrets, now)
    if mansard:
        blocks = whole_mansard(blocks)
    return blocks, turrets, bays, now / f.total(zero)


def whole_mansard(blocks):
    """The steep sides of a mansard, seen from above, look like a lower box that shows only as a rim: raise it to the deck."""
    import shapely
    rect = lambda b: shapely.box(b[0], b[2], b[1], b[3])  # noqa: E731
    blocks = sorted(([*b] for b in blocks), key=lambda b: -b[9])
    for k, b in enumerate(blocks):
        higher = [c for c in blocks[:k] if c[9] > b[9] and rect(c).distance(rect(b)) < 0.5]
        if b[9] < 17 or not higher:
            continue
        rim = rect(b).difference(shapely.union_all([rect(c) for c in higher]))
        near = min(higher, key=lambda c: c[9])
        if near[9] - b[9] < 11 and rim.buffer(-4.3).area < 0.06 * rim.area:
            b[4] = b[9] = near[9]
    return blocks


def grow(f, blocks, bays, space, on, within):
    """Add turrets, then blocks where the returns still lie over the roof, until another would not bring it much nearer."""
    from scipy import ndimage
    turrets, now = [], f.total(f.roof(blocks, []))
    for bay in bays:
        x, y, r, _ = bay
        far = np.hypot(f.u - x, f.v - y)
        near = on & (far < r + 1) & corner(bay, f.u, f.v)
        edge = near & (far > 0.6 * r)
        if edge.sum() < 3:
            continue
        rest = f.roof(blocks, turrets)
        tries = [(x, y, r + 0.5, max(float(np.median(f.h[edge])) + e, 6.0), s, float(np.percentile(f.h[near], 97)) + 1)
                 for e in (-8, -6, -5, -4, -3, -2, -1, 0, 1, 2) for s in (0.05, 0.3, 0.5, 0.7, 0.9, 1.1, 1.4, 1.8)]
        now, t = min((f.total(np.maximum(rest, cone(t, f.u, f.v))), t) for t in tries)
        turrets.append(t)
    while len(blocks) < MOST:
        z = f.roof(blocks, turrets)
        under = on & (f.h - z > 1.6)
        i, j = ((f.u - f.box[0]) // 3).astype(int) + 4, ((f.v - f.box[1]) // 3).astype(int) + 4
        grid = np.zeros((max(i.max(), 0) + 6, max(j.max(), 0) + 6))
        ok = under & (i >= 0) & (j >= 0)
        np.add.at(grid, (i[ok], j[ok]), np.minimum(f.h - z, CAP)[ok])
        lab, count = ndimage.label(grid > 0)
        found = []
        for k in sorted(range(1, count + 1), key=lambda k: -grid[lab == k].sum())[:3]:
            m = ok.copy()
            m[ok] = lab[i[ok], j[ok]] == k
            if m.sum() < 7:
                continue
            box = [*np.percentile(f.u[m], [3]) - 1, *np.percentile(f.v[m], [3]) - 1, *np.percentile(f.u[m], [97]) + 1, *np.percentile(f.v[m], [97]) + 1]
            if box[2] - box[0] < 4 or box[3] - box[1] < 4:
                continue
            for s in starts(box, f.h[m], f.boxes):
                found.append(f.settle(s, z, ((3, 2), (1, 1))))
        for box in space:
            m = within(box)
            if (under & m).sum() > 0.35 * m.sum() > 5:
                for s in starts(box, f.h[m], f.boxes):
                    found.append(f.settle(s, z, ((3, 2), (1, 1))))
        if not found:
            break
        new, got = min(found, key=lambda q: q[1])
        if now - got < max(16, 0.035 * now):
            break
        blocks.append(new)
        # The others give way to the new one.
        for _ in range(2):
            for k in range(len(blocks)):
                blocks[k], now = f.settle(blocks[k], f.roof(blocks[:k] + blocks[k + 1:], turrets), ((2, 2), (0.5, 0.5)))
    # One that the rest make up for goes.
    for b in sorted(blocks, key=lambda b: (b[1] - b[0]) * (b[3] - b[2])):
        rest = [c for c in blocks if c is not b]
        if rest and f.total(f.roof(rest, turrets)) < now + 12:
            blocks, now = rest, f.total(f.roof(rest, turrets))
    return blocks, turrets, now


def tidy(f, blocks, turrets, now):
    """Sides that nearly line up do, and slopes that are nearly alike are, where that costs the fit little."""
    room = 0.012 * now + 3

    def attempt(change):
        nonlocal blocks, now
        got = f.total(f.roof(change, turrets))
        if got < now + room:
            blocks, now = change, got
            return True
        return False

    # Two blocks that one would do for, such as the halves of a gable, are one.
    joined = True
    while joined and len(blocks) > 1 and not f.boxes:
        joined = False
        for i in range(len(blocks)):
            for j in range(i):
                a, b = blocks[i], blocks[j]
                box = [min(a[0], b[0]), min(a[2], b[2]), max(a[1], b[1]), max(a[3], b[3])]
                size = [(q[1] - q[0]) * (q[3] - q[2]) for q in (a, b)]
                if (box[2] - box[0]) * (box[3] - box[1]) > 1.2 * sum(size):
                    continue
                rest = [c for k, c in enumerate(blocks) if k not in (i, j)]
                under, m = f.roof(rest, turrets), ~f.dark & (f.h > 0) & (f.u > box[0]) & (f.u < box[2]) & (f.v > box[1]) & (f.v < box[3])
                if m.sum() < 20:
                    continue
                one, got = min((f.settle(s, under, ((2, 2), (1, 1), (0.5, 0.5))) for s in starts(box, f.h[m])[:3]), key=lambda q: q[1])
                if got < now + 14 + 0.03 * now:
                    blocks, now, joined = [*rest, one], got, True
                    break
            if joined:
                break
    for k, b in enumerate(blocks):      # a ridge, where the top is cut off only a little way below one
        peak = min([(b[1] - b[0]) / (1 / b[5] + 1 / b[6]) for _ in (0,) if max(b[5], b[6]) < WALL] + [(b[3] - b[2]) / (1 / b[7] + 1 / b[8]) for _ in (0,) if max(b[7], b[8]) < WALL], default=None)
        if peak and b[9] < b[4] + peak + 0.5:
            slope = min(s for s in b[5:9] if s < WALL)
            change = [*blocks[:k], [*b[:9], b[4] + peak + 1], *blocks[k + 1:]]
            if (b[4] + peak - b[9]) / slope < 2.2:
                blocks, now = change, f.total(f.roof(change, turrets))
            else:
                attempt(change)
    for k in range(len(blocks)):
        for a, b in ((5, 6), (7, 8)):
            s, t = blocks[k][a], blocks[k][b]
            if s != t and max(s, t) < WALL and max(s, t) / min(s, t) < 1.5:
                attempt([*blocks[:k], [*blocks[k][:a], (s + t) / 2, (s + t) / 2, *blocks[k][b + 1:]], *blocks[k + 1:]])
    for k in range(len(blocks)):
        for j in range(k):
            for side in range(4):
                for other in ((0, 1) if side < 2 else (2, 3)):
                    gap = abs(blocks[k][side] - blocks[j][other])
                    if 0 < gap < 2.2:
                        c = list(blocks[k])
                        c[side] = blocks[j][other]
                        attempt([*blocks[:k], c, *blocks[k + 1:]])
            if 0 < abs(blocks[k][4] - blocks[j][4]) < 1.8:
                c = list(blocks[k])
                c[4] = blocks[j][4]
                attempt([*blocks[:k], c, *blocks[k + 1:]])
    return blocks, now


def planes(b):
    """The faces of a block's roof: [(polygon, (a, b, c))] with z = a u + b v + c on each."""
    import shapely
    u0, u1, v0, v1, eave = b[:5]
    rect = shapely.box(u0, v0, u1, v1)
    every = [p for s, p in ((b[5], (b[5], 0.0, eave - b[5] * u0)), (b[6], (-b[6], 0.0, eave + b[6] * u1)),
                            (b[7], (0.0, b[7], eave - b[7] * v0)), (b[8], (0.0, -b[8], eave + b[8] * v1))) if s < WALL] + [(0.0, 0.0, float(b[9]))]
    out = []
    for k, p in enumerate(every):
        g = rect
        for j, q in enumerate(every):
            if j != k:
                g = g.intersection(below(p, q, rect))
        if g.geom_type == "Polygon" and g.area > 0.5:
            out.append((g, p))
    return out


def below(p, q, rect):
    """Where plane p lies under plane q, as a polygon that covers that part of `rect`."""
    import shapely
    a, b, c = q[0] - p[0], q[1] - p[1], q[2] - p[2]
    n = math.hypot(a, b)
    if n < 1e-9:
        return rect.buffer(1) if c >= 0 else shapely.Polygon()
    a, b, c = a / n, b / n, c / n                       # a u + b v + c >= 0
    x, y = rect.centroid.coords[0]
    d, far = a * x + b * y + c, 400.0
    x, y = x - a * d, y - b * d                         # on the line
    return shapely.Polygon([(x - b * far, y + a * far), (x + b * far, y - a * far), (x + b * far + a * far, y - a * far + b * far), (x - b * far + a * far, y + a * far + b * far)])


def faces(blocks, turrets, bays, domain, sides=16):
    """What shows of the roofs the blocks form together: [(polygon, plane, low, high)] that share their edges."""
    import shapely
    every, away = [], []
    whole = shapely.union_all([shapely.box(b[0], b[2], b[1], b[3]) for b in blocks])
    for x, y, r, ways in bays:
        lo, hi = [-400.0, -400.0], [400.0, 400.0]
        for k, sign in ways:
            (lo if sign > 0 else hi)[k] = 0.0
        if len(ways) == 1:
            lo[1 - ways[0][0]], hi[1 - ways[0][0]] = -r, r
        away.append(shapely.box(x + lo[0], y + lo[1], x + hi[0], y + hi[1]))
    # Where a block runs far out over open ground, the outline cuts it off.
    spill = whole.difference(domain.buffer(1.0, join_style="mitre")).buffer(-1.2, join_style="mitre").buffer(2.2, join_style="mitre")
    away = shapely.union_all([*away, spill])
    for n, b in enumerate(blocks):
        every += [(n, q, p) for g, p in planes(b) for q in shapely.get_parts(g.difference(away)) if q.geom_type == "Polygon" and q.area > 1]
    for n, (x, y, r, eave, slope, top) in enumerate(turrets):
        ring = [(x + r * math.cos(2 * math.pi * (k + 0.5) / sides), y + r * math.sin(2 * math.pi * (k + 0.5) / sides)) for k in range(sides)]
        peak = min(top, eave + slope * r)
        cut = 0.0 if peak >= eave + slope * r - 0.1 else 1 - (peak - eave) / max(slope * r, 1e-6)
        inner = [(x + (q[0] - x) * cut, y + (q[1] - y) * cut) for q in ring]
        for k in range(sides):
            m = math.cos(math.pi / sides)
            a = 2 * math.pi * (k + 1) / sides
            fall = slope / m
            p = (-fall * math.cos(a), -fall * math.sin(a), eave + fall * r * m + fall * (math.cos(a) * x + math.sin(a) * y))
            quad = shapely.Polygon([ring[k], ring[(k + 1) % sides], inner[(k + 1) % sides], inner[k]]) if cut else shapely.Polygon([ring[k], ring[(k + 1) % sides], (x, y)])
            every.append((1000 + n, quad, p))
        if cut:
            every.append((1000 + n, shapely.Polygon(inner), (0.0, 0.0, peak)))
    out = []
    for i, (n, g, p) in enumerate(every):
        for j, (m, h, q) in enumerate(every):
            if m == n or not g.intersects(h):
                continue
            over = h.intersection(below(p, q, h))       # there the other roof is the higher
            if j > i and p == q:
                continue
            if over.area > 1e-6:
                g = g.difference(over)
        for part in shapely.get_parts(g):
            if part.geom_type == "Polygon" and part.area > 1.5:
                z = [p[0] * x + p[1] * y + p[2] for x, y in part.exterior.coords]
                out.append((part, np.array([*p, min(z), max(z)])))
    return out
