"""Measure the roofs and towers of Newton's landmarks from the USGS LiDAR points.

newton_walk.landmarks uses this. A house gets one ridge and a height from the general rules. A church has a nave, transepts, an
apse and a tower, so its roof is read plane by plane: each patch of returns that lie on one plane is a face of the roof,
and two faces meet where their planes cross. A listed house is read as a few plain blocks instead (newton_lidar.blocks). Every wall stands on the MassGIS outline, moved by the few feet that fit it
to the returns best.
"""
import math

import numpy as np

from newton_lidar import blocks

CELL = 2.0                  # ft: between roof readings
OFF, TURN = 0.7, 0.16       # ft off a plane and slope against it at which a reading is not part of it
LEAST = 14                  # readings to a face


def fit_shift(outline, x, y):
    """The move of up to 8 ft that puts the most roof returns inside the outline, the smaller of equal ones."""
    import shapely
    pick = np.random.default_rng(7).choice(len(x), min(len(x), 6000), replace=False)
    best = (-1, 0.0, 0.0)
    for step, reach in ((2.0, 8.0), (0.5, 1.5)):
        cx, cy = best[1:]
        for dx in np.arange(-reach, reach + 0.01, step):
            for dy in np.arange(-reach, reach + 0.01, step):
                a, b = cx + dx, cy + dy
                got = shapely.contains_xy(outline, x[pick] - a, y[pick] - b).sum() - 0.002 * len(pick) * math.hypot(a, b)
                if got > best[0]:
                    best = (got, float(a), float(b))
    return best[1:]


def main_turn(outline):
    """The direction, in radians, that most of an outline's length runs in or square to."""
    import shapely
    w, a = [], []
    for g in shapely.get_parts(outline):
        d = np.diff(shapely.get_coordinates(g.exterior), axis=0)
        w.append(np.hypot(*d.T))
        a.append(np.arctan2(d[:, 1], d[:, 0]))
    w, a = np.concatenate(w), np.concatenate(a)
    z = (w ** 2 * np.exp(4j * a)).sum()
    return float(np.angle(z) / 4)


def plane(u, v, z, w=None):
    """z = a u + b v + c by least squares, twice more without the readings that lie off it."""
    m = np.column_stack([u, v, np.ones(len(u))])
    w = np.ones(len(u)) if w is None else w
    for _ in range(3):
        c, *_ = np.linalg.lstsq(m * w[:, None], z * w, rcond=None)
        off = np.abs(z - m @ c)
        w = np.where(off > max(0.5, 2.5 * np.median(off)), 0.02, 1.0)
    return c


def steep(p):
    """How much further off a reading may lie on a steep plane than on a level one."""
    return 1 + 0.6 * math.hypot(p[0], p[1])


def level(p, x, y):
    """The height of a face at a point: on its plane, but never past the readings it was fitted to."""
    return float(np.clip(p[0] * x + p[1] * y + p[2], p[3], p[4]))


def raster(u, v, z, u0, v0, n, m):
    """The return of middle height in each cell: its u, v and height, the empty cells filled from around them, and which
    were empty. Where a return really lies matters: on a steep roof a foot along is a foot and a half up."""
    from scipy import ndimage
    i, j = ((u - u0) // CELL).astype(int), ((v - v0) // CELL).astype(int)
    ok = (i >= 0) & (i < n) & (j >= 0) & (j < m)
    key, read = i[ok] * m + j[ok], np.stack([u[ok], v[ok], z[ok]])
    order = np.lexsort((read[2], key))
    key, read = key[order], read[:, order]
    first = np.r_[0, np.nonzero(np.diff(key))[0] + 1]
    count = np.diff(np.r_[first, len(key)])
    grid = np.full((3, n * m), np.nan)
    grid[:, key[first]] = read[:, first + count // 2]
    grid = grid.reshape(3, n, m)
    empty = np.isnan(grid[2])
    near = ndimage.distance_transform_edt(empty, return_distances=False, return_indices=True)
    return grid[:, near[0], near[1]], empty


def faces(u, v, z, domain, stray=None):
    """Split a roof into planes. domain: the outline in the building's own frame; stray: (u, v, z) of returns the survey did
    not class as building, some of which are a ridge. Returns (label grid, planes, u0, v0)."""
    import shapely
    from scipy import ndimage
    a, b, c, d = domain.bounds
    u0, v0 = a - CELL, b - CELL
    n, m = int((c - a) / CELL) + 3, int((d - b) / CELL) + 3
    (ru, rv, grid), empty = raster(u, v, z, u0, v0, n, m)
    cu, cv = np.meshgrid(u0 + (np.arange(n) + 0.5) * CELL, v0 + (np.arange(m) + 0.5) * CELL, indexing="ij")
    inside = shapely.contains_xy(domain.buffer(CELL * 0.75), cu, cv)
    # A plane through each cell's neighbours: its slope, and how well they lie on it.
    gu, gv, rough = np.zeros((n, m)), np.zeros((n, m)), np.full((n, m), np.inf)
    for si, sj in ((0, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):   # the window that lies all on one side of an edge fits best
        side = [(a + si, b + sj) for a in range(-2, 3) for b in range(-2, 3) if abs(a) + abs(b) < 4] if not si else [(a + si, b + sj) for a in (-1, 0, 1) for b in (-1, 0, 1)]
        U, V, H = (np.stack([np.roll(q, (-a, -b), (0, 1)) for a, b in side], -1) for q in (ru, rv, grid))
        U, V = U - cu[..., None], V - cv[..., None]
        M = np.stack([U, V, np.ones_like(U)], -1)
        A = np.einsum("...ki,...kj->...ij", M, M) + np.eye(3) * 1e-3
        sol = np.linalg.solve(A, np.einsum("...ki,...k->...i", M, H)[..., None])[..., 0]
        off = np.abs(H - np.einsum("...ki,...i->...k", M, sol))
        off = np.sort(off, -1)[..., -2] + 0.05 * (si != 0)      # but for the worst of them
        better = off < rough
        rough = np.where(better, off, rough)
        gu, gv = np.where(better, sol[..., 0], gu), np.where(better, sol[..., 1], gv)
    label = np.full((n, m), -1)
    planes = []
    order = np.argsort(np.where(inside & ~empty, rough, 1e9), axis=None)
    for s in order:
        i, j = divmod(int(s), m)
        if not inside[i, j] or empty[i, j] or rough[i, j] > 0.9:
            break
        if label[i, j] >= 0:
            continue
        p = np.array([gu[i, j], gv[i, j], grid[i, j] - gu[i, j] * ru[i, j] - gv[i, j] * rv[i, j]])
        got, edge, seen, grown = [(i, j)], [(i, j)], {(i, j)}, 1
        while edge:
            i, j = edge.pop(0)
            for q in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                if q in seen or not (0 <= q[0] < n and 0 <= q[1] < m) or not inside[q] or label[q] >= 0:
                    continue
                if abs(p[0] * ru[q] + p[1] * rv[q] + p[2] - grid[q]) < OFF * steep(p) and math.hypot(gu[q] - p[0], gv[q] - p[1]) < TURN * steep(p) ** 2:
                    seen.add(q)
                    got.append(q)
                    edge.append(q)
            if len(got) > 1.6 * grown and len(got) > 6:
                g = np.array(got).T
                p = plane(ru[g[0], g[1]], rv[g[0], g[1]], grid[g[0], g[1]])
                grown = len(got)
        if len(got) >= LEAST and math.hypot(p[0], p[1]) < 3:
            g = np.array(got).T
            label[g[0], g[1]] = len(planes)
            planes.append(plane(ru[g[0], g[1]], rv[g[0], g[1]], grid[g[0], g[1]]))
    if not planes:
        g = np.nonzero(inside)
        z = float(np.median(grid[g]))
        return np.where(inside, 0, -1), [np.array([0, 0, z, z, z])], u0, v0
    # A steep dark slope that faces away from the aircraft can send nothing back. Where a slope rises to the edge of such a gap,
    # the other side of the ridge is taken to fall as that slope does.
    gaps, count = ndimage.label(ndimage.binary_opening(empty & inside, np.ones((2, 2))))
    for q in range(1, count + 1):
        gap = gaps == q
        if gap.sum() < 24:
            continue
        ring = ndimage.binary_dilation(gap, np.ones((3, 3)), iterations=2) & ~gap & (label >= 0)
        best = None
        for k in np.unique(label[ring]):
            p, here = planes[k], ring & (label == k)
            g = math.hypot(p[0], p[1])
            if g < 0.55 or here.sum() < 6:
                continue
            along = (cu * p[0] + cv * p[1]) / g
            edge = np.percentile(along[here], 75)
            beyond = (along[gap] > edge - CELL).mean()      # the gap lies up the slope from it
            if beyond > 0.75 and (best is None or g * edge + p[2] > best[0]):   # of two, the one that rises higher
                best = (g * edge + p[2], p, g, edge + CELL)
        if best:
            _, p, g, edge = best
            along, high = (cu * p[0] + cv * p[1]) / g, g * edge + p[2]
            wide = np.percentile(along[gap], 95) - edge
            if stray is not None and wide > 18:         # a whole nave sent nothing back but its ridge
                i, j = ((stray[0] - u0) // CELL).astype(int), ((stray[1] - v0) // CELL).astype(int)
                ok = (i >= 0) & (i < n) & (j >= 0) & (j < m)
                ok[ok] = gap[i[ok], j[ok]]
                if ok.sum() > 8 and (top := float(np.percentile(stray[2][ok], 85))) > high + 8:
                    k = 2 * (top - high) / wide
                    up = np.array([p[0] / g * k, p[1] / g * k, high - k * edge])
                    mid = along < edge + wide / 2
                    for half, q_ in ((gap & mid, up), (gap & ~mid, np.array([-up[0], -up[1], up[2] + 2 * k * (edge + wide / 2)]))):
                        grid[half], ru[half], rv[half], label[half] = (q_[0] * cu + q_[1] * cv + q_[2])[half], cu[half], cv[half], len(planes)
                        planes.append(q_)
                    empty &= ~gap
                    continue
            twin = np.array([-p[0], -p[1], p[2] + 2 * g * edge])
            falls = twin[0] * cu + twin[1] * cv + twin[2]
            use = gap & (falls > 6)
            grid[use], ru[use], rv[use], label[use] = falls[use], cu[use], cv[use], len(planes)
            empty &= ~use
            planes.append(twin)
    P = np.array(planes)
    # Join faces that are one plane, the most alike first, and measure the joint face again.
    while True:
        best, pair = 1.0, None
        size = [int((label == k).sum()) for k in range(len(P))]
        for a_ in range(len(P)):
            for b_ in range(a_):
                if not size[a_] or not size[b_] or np.hypot(*(P[a_][:2] - P[b_][:2])) > 0.2 * steep(P[a_]) ** 2:
                    continue
                g = np.nonzero(label == (a_ if size[a_] < size[b_] else b_))
                big = P[b_ if size[a_] < size[b_] else a_]
                off = np.median(np.abs(big[0] * ru[g] + big[1] * rv[g] + big[2] - grid[g])) / (0.9 * steep(big))
                if off < best:
                    best, pair = off, (a_, b_)
        if not pair:
            break
        label[label == pair[0]] = pair[1]
        g = np.nonzero(label == pair[1])
        P[pair[1]] = plane(ru[g], rv[g], grid[g])
    # Near-level faces are level, and one that nearly follows a wall follows it.
    for q, p in enumerate(P):
        g = np.nonzero(label == q)
        for k, at in ((0, ru), (1, rv)):
            if len(g[0]) and (abs(p[k]) < 0.05 or abs(p[k]) < 0.1 * abs(p[1 - k])):
                p[2] += p[k] * float(np.mean(at[g]))
                p[k] = 0
    height = np.stack([p[0] * ru + p[1] * rv + p[2] for p in P])
    # Each cell takes the plane it lies on, near enough, preferring its neighbours'.
    todo = inside & (label < 0)
    if todo.any():
        near = ndimage.distance_transform_edt(label < 0, return_distances=False, return_indices=True)
        label = np.where(todo, label[tuple(near)], label)
    for _ in range(10):
        cost, pick = np.full((n, m), np.inf), label.copy()
        around = [np.roll(label, s, (0, 1)) for s in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1))]
        for cand in [label, *around]:
            ok = cand >= 0
            miss = np.minimum(np.abs(np.take_along_axis(height, np.maximum(cand, 0)[None], 0)[0] - grid), 4) * np.where(empty, 0.5, 1)
            lone = sum((o != cand) & (o >= 0) for o in around[:4]) * 0.55 + sum((o != cand) & (o >= 0) for o in around[4:]) * 0.25
            c_ = np.where(ok & inside, miss + lone, np.inf)
            take = c_ < cost - 1e-9
            cost[take], pick[take] = c_[take], cand[take]
        if (pick == label).all():
            break
        label = pick
    label[~inside] = -1
    # What is left of a face too small to see joins its neighbour.
    for k in range(len(P)):
        parts, count = ndimage.label(label == k)
        for q in range(1, count + 1):
            g = parts == q
            if 0 < g.sum() < 7:
                ring = ndimage.binary_dilation(g) & ~g & (label >= 0)
                if ring.any():
                    label[g] = np.bincount(label[ring]).argmax()
    low, high = np.zeros(len(P)), np.zeros(len(P))
    for k in range(len(P)):
        g = (label == k) & (~empty | (np.abs(height[k] - grid) < 1))
        if g.any():
            low[k], high[k] = np.percentile(grid[g], [1, 99])
    return label, np.column_stack([P, low - 1.2, high + 1.2]), u0, v0


def straight(cover, move, domain, spread=3.0):
    """Corners that zigzag by a cell or so along one wall, moved onto one line. A wall here runs along the building's own
    axes. Adds to `move` {corner: where it goes}."""
    import shapely
    key = lambda q: (round(q[0], 3), round(q[1], 3))  # noqa: E731
    pos, links = {}, set()
    for g in cover:
        for ring in (g.exterior, *g.interiors):
            c = [key(q) for q in shapely.get_coordinates(ring)]
            pos.update((q, move.get(q, q)) for q in c)
            links.update(tuple(sorted(e)) for e in zip(c[:-1], c[1:]))
    for axis in (0, 1):
        size = lambda e: abs(pos[e[0]][1 - axis] - pos[e[1]][1 - axis])  # noqa: E731, B023
        walls = {}
        for e in sorted(links, key=lambda e: (-size(e), e)):
            if abs(pos[e[0]][axis] - pos[e[1]][axis]) > 0.6 * size(e):
                continue
            joined = {id(w): w for w in (walls.get(q, {q: 0.0}) for q in e)}
            new = {}
            for w in joined.values():
                new.update(w)
            across = [pos[q][axis] for q in new]
            if max(across) - min(across) > spread:
                continue
            for q in e:
                new[q] += size(e)
            walls.update(dict.fromkeys(new, new))
        for w in {id(w): w for w in walls.values()}.values():
            if len(w) < 3:
                continue
            line = sum(pos[q][axis] * n for q, n in w.items()) / sum(w.values())
            for q in w:
                to = (line, pos[q][1]) if axis == 0 else (pos[q][0], line)
                if domain.exterior.distance(shapely.Point(pos[q])) > 0.5 or domain.exterior.distance(shapely.Point(to)) < 0.3:
                    pos[q] = to
    return pos


def polygons(label, planes, u0, v0, domain):
    """The faces as polygons that share their edges: [(polygon, plane)], in the building's own frame."""
    import shapely
    keys = [int(k) for k in np.unique(label) if k >= 0]
    shapes = []
    for k in keys:
        i, j = np.nonzero(label == k)
        shapes.append(shapely.union_all(shapely.box(u0 + i * CELL, v0 + j * CELL, u0 + (i + 1) * CELL, v0 + (j + 1) * CELL)))
    whole = [(p, k) for g, k in zip(shapes, keys) for p in shapely.get_parts(g)]
    cover = shapely.coverage_simplify([p for p, _ in whole], 3.2)
    # Where two faces cross, their shared corners move onto the line in which the planes meet.
    at = {}
    for (_, k), g in zip(whole, cover):
        for q in shapely.get_coordinates(g):
            at.setdefault((round(q[0], 3), round(q[1], 3)), set()).add(k)
    move = {}
    for (x, y), ks in at.items():
        ks = sorted(ks)
        z = [planes[k][:3] @ [x, y, 1] for k in ks]
        rows = [(planes[a] - planes[b])[:3] for n, a in enumerate(ks) for m, b in enumerate(ks[:n]) if abs(z[n] - z[m]) < 2.6 and np.hypot(*(planes[a] - planes[b])[:2]) > 0.15]
        if rows:
            A = np.array([r[:2] / np.hypot(*r[:2]) for r in rows])
            t = np.array([-(r[:2] @ [x, y] + r[2]) / np.hypot(*r[:2]) for r in rows])
            d, *_ = np.linalg.lstsq(A, t, rcond=0.2)
            if np.hypot(*d) < 3.2:
                move[(x, y)] = (x + d[0], y + d[1])
    move = straight(cover, move, domain)
    out = []
    for (_, k), g in zip(whole, cover):
        g = shapely.transform(g, lambda q: np.array([move.get((round(a, 3), round(b, 3)), (a, b)) for a, b in q]).reshape(-1, 2))
        g = shapely.make_valid(g).intersection(domain)
        out += [(p, planes[k]) for p in shapely.get_parts(g) if p.geom_type == "Polygon" and p.area > 6]
    return out


def towers(u, v, z, domain, roof_top, least=6.0):
    """Steeples and cupolas: compact clusters over the main roof that taper, or that the survey classed as anything but a
    building: [{u, v, w, shaft, top}] in the building's own frame. `shaft` is the height up to which it keeps its width w."""
    import shapely
    from scipy import ndimage
    near = shapely.contains_xy(domain.buffer(9), u, v) & (z > roof_top + least)
    if near.sum() < 6:
        return []
    au, av, az = u, v, z
    u, v, z = u[near], v[near], z[near]
    i, j = ((u - u.min()) // 3).astype(int) + 3, ((v - v.min()) // 3).astype(int) + 3
    grid = np.zeros((i.max() + 4, j.max() + 4), bool)
    grid[i, j] = True
    lab, count = ndimage.label(ndimage.binary_closing(grid, np.ones((3, 3))), np.ones((3, 3)))
    out = []
    for k in range(1, count + 1):
        on = lab[i, j] == k
        if on.sum() < 6:
            continue
        h = z[on]
        high = h >= np.sort(h)[-max(4, int(0.12 * len(h)))]
        cu, cv = float(np.median(u[on][high])), float(np.median(v[on][high]))
        top = float(np.sort(h)[-2])
        # How far the returns reach from the middle, 6 ft of height at a time.
        reach = []
        for level in np.arange(roof_top + least, top, 6.0):
            m = (np.abs(au - cu) < 17) & (np.abs(av - cv) < 17) & (az >= level) & (az < level + 6)
            if m.sum() >= 3:
                reach.append((level + 3, float(np.percentile(np.maximum(np.abs(au[m] - cu), np.abs(av[m] - cv)), 90))))
        if not reach:
            continue
        widest = np.median([r for _, r in reach][:max(1, len(reach) // 2)])
        shaft = max([lv for lv, r in reach if r > 0.8 * widest], default=reach[0][0])
        out.append(dict(u=cu, v=cv, w=float(2 * widest), shaft=float(shaft + 3), top=top, returns=int(on.sum()),
                        over=float(shapely.box(cu - widest, cv - widest, cu + widest, cv + widest).intersection(domain).area / (4 * widest ** 2))))
    return out


def runs(faces, domain):
    """The upright faces under a roof: the outer walls, and the steps where one face stands over another. Edges that follow
    each other in one line are one run: {a, b, rows: [(s, low, high)], outer, slope}, its outside to the right of a to b."""
    import shapely
    polys = [shapely.geometry.polygon.orient(p, 1) for p, _ in faces]
    tree = shapely.STRtree(polys)
    corners = shapely.points(np.concatenate([shapely.get_coordinates(p) for p in polys]))
    corner_tree = shapely.STRtree(corners)
    at = lambda k, q: level(faces[k][1], *q)  # noqa: E731
    edges = []
    for k, p in enumerate(polys):
        for ring in (p.exterior, *p.interiors):
            xy = shapely.get_coordinates(ring)
            for a, b in zip(xy[:-1], xy[1:]):
                line = shapely.LineString([a, b])
                if line.length < 0.4:
                    continue
                cut = sorted({0.0, line.length, *(round(line.project(corners[n]), 2) for n in corner_tree.query(line, predicate="dwithin", distance=0.08))})
                cut = [c for n, c in enumerate(cut) if n == 0 or c - cut[n - 1] > 0.3]
                e = (b - a) / line.length
                out = np.array([e[1], -e[0]])
                for s, t in zip(cut[:-1], cut[1:]):
                    q0, q1 = a + e * s, a + e * t
                    m = (q0 + q1) / 2 + out * 0.35
                    beside = [n for n in tree.query(shapely.Point(m), predicate="intersects") if n != k]
                    slope = math.hypot(*faces[k][1][:2])
                    if not beside:
                        if domain.exterior.distance(shapely.Point(m)) < 1.5 or not domain.contains(shapely.Point(m)):
                            edges.append((q0, q1, None, None, at(k, q0), at(k, q1), slope))
                    elif at(k, (q0 + q1) / 2) > at(beside[0], (q0 + q1) / 2) + 0.35:
                        edges.append((q0, q1, at(beside[0], q0), at(beside[0], q1), at(k, q0), at(k, q1), slope))
    # Chain what runs on in one line. The two halves of a gable can miss each other by a foot at the ridge.
    used, out = set(), []
    start, end = (np.array([e[k] for e in edges]) for k in (0, 1))
    ahead = (end - start) / np.hypot(*(end - start).T)[:, None]
    kind = np.array([e[2] is None for e in edges])

    def next_of(n, free=True):
        gap = start - end[n]
        ok = (np.hypot(*gap.T) < 1.7) & (np.abs(gap[:, 0] * ahead[n, 1] - gap[:, 1] * ahead[n, 0]) < 0.9) & (ahead @ ahead[n] > 0.994) & (kind == kind[n])
        ok[n] = False
        found = [m for m in np.nonzero(ok)[0] if not free or m not in used]
        return min(found, key=lambda m: np.hypot(*gap[m]), default=None)

    follows = {next_of(n, False) for n in range(len(edges))}
    heads = [n for n in range(len(edges)) if n not in follows]
    for n in heads + list(range(len(edges))):
        if n in used:
            continue
        chain = [n]
        used.add(n)
        while (m := next_of(chain[-1])) is not None:
            used.add(m)
            chain.append(m)
        a, b = edges[chain[0]][0], edges[chain[-1]][1]
        rows, s = [], 0.0
        for m in chain:
            q0, q1, l0, l1, h0, h1, _ = edges[m]
            rows += [(s, l0, h0), (s + float(np.hypot(*(q1 - q0))), l1, h1)]
            s = rows[-1][0]
        out.append(dict(a=a, b=b, rows=rows, outer=edges[n][2] is None, slope=max(edges[m][6] for m in chain)))
    return out


def chimneys(u, v, h, cls, got):
    """Small clusters of returns that stand over the roof under them, clear of any tree: [(u, v, width, top)]."""
    import shapely
    over, crest = np.full(len(u), np.nan), []
    for ring, p in got:
        x, y = shapely.get_coordinates(ring).T
        crest += [(a, b, level(p, a, b)) for a, b in zip(x, y)]
        on = shapely.contains_xy(ring, u, v)
        over[on] = h[on] - np.clip(p[0] * u[on] + p[1] * v[on] + p[2], p[3], p[4])
    up = np.nonzero((over > 2) & (over < 14) & np.isin(cls, (1, 6)))[0]
    used, out = set(), []
    for i in up[np.argsort(-h[up], kind="stable")]:
        if i in used:
            continue
        far = np.hypot(u - u[i], v - v[i])
        mine = [j for j in up if j not in used and far[j] < 4]
        used.update(mine)
        tree = (far < 7) & np.isin(cls, (3, 4, 5)) & (h > h[i] - 6)
        ridge = max((z for x, y, z in crest if math.hypot(x - u[i], y - v[i]) < 14), default=0)     # the peak of a small gable is no chimney
        if len(mine) > 1 and h[i] > ridge + 1 and not tree.any() and ((far < 7) & (h > h[i] - 1.5)).sum() <= len(mine) + 1:
            a, b = u[mine], v[mine]
            out.append((float((a.min() + a.max()) / 2), float((b.min() + b.max()) / 2), float(np.clip(max(np.ptp(a), np.ptp(b)) + 0.6, 2, 4.2)), float(h[mine].max())))
    return out


def porches(got, ups, domain):
    """The roofs of a house so low and narrow that they are likely to stand over a porch, as rings of [u, v]. Marks the runs
    under them: kind 2 is a porch's open edge, 3 is the wall of the house behind it, which goes on down to the ground."""
    import shapely
    low = []
    for g, p in got:
        x, y = shapely.get_coordinates(g).T
        z = [level(p, a, b) for a, b in zip(x, y)]
        if max(z) < 19 and min(z) < 14:
            low.append(g)
    out = []
    # A wide porch, or a wing with a porch along it: what is left once everything a room could stand in is taken away.
    for g in shapely.get_parts(shapely.union_all(low).buffer(0.2, join_style="mitre").buffer(-0.2, join_style="mitre")) if low else []:
        if g.geom_type != "Polygon":
            continue
        room = g.buffer(-6.6, join_style="mitre").buffer(6.6, join_style="mitre")
        for q in shapely.get_parts(g.difference(room) if room.area < 0.6 * g.area else shapely.Polygon()):
            if q.geom_type == "Polygon" and q.area > 40 and q.intersection(domain.exterior.buffer(0.5)).length > 10:
                out.append(shapely.simplify(q, 0.4))
    for r in ups:
        d = r["b"] - r["a"]
        side = np.array([d[1], -d[0]]) / np.hypot(*d) * 0.7
        m = (r["a"] + r["b"]) / 2
        if r["outer"] and any(g.contains(shapely.Point(m - side)) for g in out):
            r["kind"] = 2
        elif not r["outer"] and any(g.contains(shapely.Point(m + side)) for g in out):
            r["kind"] = 3
    return out


def measure(points, outline, known=None, walls=None, house=False, mansard=False):
    """Everything about one building: its frame, faces, upright runs and towers. points: east, north, height, class. known:
    [(east, north, width, shaft, top)] of a steeple read from the returns by eye, where a tree beside it blurs the search.
    walls: where the outer walls stand when that is well inside the edge of the roof, as at a railroad station. The outline
    is then the roof's own edge, read from these returns, and `rims` has the runs of that edge. house: read it as a few plain
    blocks (newton_lidar.blocks), and look for porches."""
    import shapely
    ground = float(np.median(points[points[:, 3] == 2][:, 2]))
    h, cls = points[:, 2] - ground, points[:, 3]
    roof = (cls == 6) & (h > (2 if walls is not None else 5))
    six = points[roof]
    move = (0.0, 0.0) if walls is not None else fit_shift(outline, six[:, 0], six[:, 1])
    turn = main_turn(outline)
    centre = np.array(shapely.get_coordinates(outline.centroid)[0])
    R = np.array([[math.cos(turn), math.sin(turn)], [-math.sin(turn), math.cos(turn)]])
    local = (points[:, :2] - move - centre) @ R.T
    domain = shapely.transform(outline, lambda q: (q - centre) @ R.T)
    u, v = local.T
    # The main roof reaches as high as a fair share of the returns do.
    levels = np.arange(8, 120, 2)
    share = np.array([(h[roof] > x).mean() for x in levels])
    top = float(levels[np.nonzero(share > 0.035)[0][-1]] + 2)
    if known is None:
        found = towers(u[cls != 2], v[cls != 2], h[cls != 2], domain, top)
    else:
        found = [dict(zip("uv", R @ (np.array([e, n]) - move - centre)), w=w, shaft=shaft, top=high, over=1.0) for e, n, w, shaft, high in known]
    ok = roof & shapely.contains_xy(domain.buffer(2), u, v)
    out, rims, stacks, open_, left = [], [], [], [], 0.0
    for part in shapely.get_parts(domain):
        mine = ok & shapely.contains_xy(part.buffer(2), u, v)
        for t in found:
            if t["over"] > 0.45:
                mine &= ~((np.abs(u - t["u"]) < t["w"] / 2 + 1) & (np.abs(v - t["v"]) < t["w"] / 2 + 1) & (h > min(top - 6, t["shaft"] - 12)))
        if mine.sum() < 30:
            continue
        if house:
            near = shapely.contains_xy(part.buffer(12), u, v)
            *made, share = blocks.fit(u[near], v[near], h[near], cls[near], part, mansard)
            got = blocks.faces(*made, part)
            for whole in shapely.get_parts(shapely.union_all([g for g, _ in got]).buffer(0.05, join_style="mitre").buffer(-0.05, join_style="mitre")):
                here = [(g, p) for g, p in got if whole.contains(g.representative_point())]
                up = runs(here, whole)
                stacks += chimneys(u[near], v[near], h[near], cls[near], here)
                open_ += porches(here, up, whole)
                out.append((whole, here, up))
            left = max(left, share)
            continue
        odd = np.isin(cls, (1, 5)) & (h > 12)
        label, planes, u0, v0 = faces(u[mine], v[mine], h[mine], part, (u[odd], v[odd], h[odd]))
        got = polygons(label, planes, u0, v0, part)
        up = runs(got, part)
        if walls is not None:
            core = shapely.transform(walls, lambda q: (q - centre) @ R.T).intersection(part)
            under = [(q, p) for g, p in got for q in shapely.get_parts(g.intersection(core)) if q.geom_type == "Polygon" and q.area > 1]
            rims += [r for r in up if r["outer"]]
            up = [r for r in runs(under, core) if r["outer"]] + [r for r in up if not r["outer"]]
        near = shapely.contains_xy(part.buffer(8), u, v)
        stacks += chimneys(u[near], v[near], h[near], cls[near], got)
        out.append((part, got, up))
    return dict(ground=ground, turn=turn, centre=centre, top=top, towers=found, parts=out, rims=rims, chimneys=stacks, porches=open_, left=left)


def _read(args):
    path, origin, boxes = args
    import laspy
    from pyproj import Transformer

    from newton_lidar.measure import FT
    las = laspy.read(path)
    r = 6378137.0
    lon = np.degrees(np.asarray(las.x) / r)
    lat = np.degrees(2 * np.arctan(np.exp(np.asarray(las.y) / r)) - np.pi / 2)
    x, y = Transformer.from_crs("EPSG:4269", "EPSG:2249", always_xy=True).transform(lon, lat)
    x, y, out = x - origin[0], y - origin[1], {}
    if not len(x):
        return out
    west, south, east, north = x.min(), y.min(), x.max(), y.max()
    for k, (x0, y0, x1, y1) in boxes.items():
        if x0 < east and x1 > west and y0 < north and y1 > south:
            m = (x > x0) & (x < x1) & (y > y0) & (y < y1)
            if m.any():
                out[k] = np.column_stack([x[m], y[m], np.asarray(las.z)[m] * FT, np.asarray(las.classification)[m]])
    return out


def returns(boxes):
    """{key: returns [east, north, height, class]} inside each box (west, south, east, north)."""
    from concurrent.futures import ProcessPoolExecutor

    from newton_lidar.measure import POINTS
    from newton_streets import common
    origin, found = common.grid().origin, {k: [] for k in boxes}
    with ProcessPoolExecutor() as pool:
        for got in pool.map(_read, [(str(f), origin, boxes) for f in sorted(POINTS.glob("*.laz"))], chunksize=8):
            for k, q in got.items():
                found[k].append(q)
    return {k: (lambda a: a[np.lexsort(a.T)])(np.concatenate(v)) for k, v in found.items() if v}
