"""Sidewalks for the streets where OpenStreetMap maps none, and the paving in front of shops.

newton_walk.pavement calls `build` and puts the result in data/newton/walk/ground/sidewalks.json.gz.

OpenStreetMap's mappers have drawn sidewalks along the main streets and few of the side streets. The state's Road
Inventory (MassDOT) records a sidewalk width for each side of every public road, but not where the sidewalk lies. So
each street is walked in 20 ft steps, and at each step a line is cast to both sides: it finds the City's pavement
edge, then the first lot line behind it. MassDOT has also traced sidewalks from aerial photos by machine, with gaps under
trees and awnings. Where a traced sidewalk runs along at least two fifths of a stretch, the sidewalk is laid where the
tracing has it. Elsewhere its place is an estimate: along the curb in front of shops and offices, and behind 3 ft of
grass, or less where the lot line leaves less room, on other streets. The width is always the Road Inventory's.

A side is left alone where OpenStreetMap maps a sidewalk already or its street tag says there is none. The City has walked
its streets and listed each sidewalk, what it is made of, and whether grass lies between it and the curb. Where its survey
has a line, that decides whether a sidewalk is drawn, with 3 ft of grass or against the curb.

`fronts` is the ground between the curb and a shop's lot line, which the Walk paves. That is illustration.
"""
import json
import math
from collections import Counter

import numpy as np
import shapely

from newton_streets import OSM_OUT, common, sources
from newton_walk import OUT

SURVEY = sources.LIVE_DIR / "sidewalk-survey.geojson"
STEP, REACH = 200, 900                      # tenths of a foot: between casts, and how far one looks
LOT_REACH, GRASS, IN = 400, 30, 10          # how far past the curb a lot line is looked for; the strip of grass; clear of the lot line
NEAR, TURN = 400, math.cos(math.radians(30))  # a state road this close and this parallel is the same street
STREETS = {"trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street"}
SAYS = {"both": (1, 1), "yes": (1, 1), "left": (1, 0), "right": (0, 1), "no": (0, 0), "none": (0, 0)}


def tagged(tags):
    """What the mappers say of the (left, right) side: 1 a sidewalk, 0 none, None not said."""
    side = list(SAYS.get(tags.get("sidewalk"), (None, None)))
    for key, at in (("sidewalk:both", (0, 1)), ("sidewalk:left", (0,)), ("sidewalk:right", (1,))):
        v = tags.get(key)
        for k in at:
            if v in ("no", "none"):
                side[k] = 0
            elif v == "yes":
                side[k] = 1
    return side


def state_roads():
    """(lines, [(left ft, right ft)]) from the Road Inventory, local tenths. Widths may be None."""
    ox, oy = common.grid().origin
    lines, widths = [], []
    for f in json.loads(sources.STATE_ROADS.read_text(encoding="utf-8"))["features"]:
        a = f["attributes"]
        if a["Facility"] != 1 or not f.get("geometry"):
            continue
        for p in f["geometry"]["paths"]:
            if len(p) > 1:
                lines.append(shapely.LineString([((q[0] - ox) * 10, (q[1] - oy) * 10) for q in p]))
                widths.append((a["Lt_Sidewlk"], a["Rt_Sidewlk"]))
    return np.asarray(lines, dtype=object), widths


def traced():
    """MassDOT's machine-traced sidewalks, local tenths, straightened to half a foot."""
    ox, oy = common.grid().origin
    out = []
    for f in json.loads(sources.TRACED.read_text(encoding="utf-8"))["features"]:
        rings = [shapely.Polygon([((x - ox) * 10, (y - oy) * 10) for x, y in r]) for r in f["geometry"]["rings"] if len(r) > 3]
        if rings:
            whole = shapely.make_valid(shapely.simplify(np.asarray(rings, dtype=object), 5))
            out.append(shapely.make_valid(shapely.symmetric_difference_all(whole)))
    return np.asarray([p for g in out for p in shapely.get_parts(g) if p.geom_type == "Polygon"], dtype=object)


def polys(rows):
    out = [shapely.Polygon(np.reshape(p[0], (-1, 2)), [np.reshape(h, (-1, 2)) for h in p[1:]]) for p in rows]
    return shapely.make_valid(np.asarray(out, dtype=object))


def lots():
    """(polygons, [paved for a shop or office?]) from the walk tiles."""
    paved = set(json.loads((OUT / "ground/parcel-ground.json").read_text(encoding="utf-8"))["paved"])
    rows, shop = [], []
    for path in sorted((OUT / "tiles").glob("*.gz")):
        for loc, _, kind, ps in common.read_gz(path)["p"]:
            if kind in ("FEE", "TAX"):
                rows += ps
                shop += [loc in paved] * len(ps)
    return polys(rows), np.asarray(shop)


def heading(line, s):
    a, b = line.interpolate(max(0, s - 100)), line.interpolate(min(line.length, s + 100))
    n = math.hypot(b.x - a.x, b.y - a.y) or 1
    return (b.x - a.x) / n, (b.y - a.y) / n


def spans(tree, geoms, rays):
    """For each ray, the stretches [from, to] of it inside the geometries, and which one, in order."""
    out = [[] for _ in rays]
    i, k = tree.query(rays, predicate="intersects")
    cut = shapely.intersection(rays[i], geoms[k])
    start = shapely.get_point(rays, 0)
    for r, g, c in zip(i, k, cut):
        for part in shapely.get_parts(c):
            q = shapely.get_coordinates(part)
            d = np.hypot(q[:, 0] - start[r].x, q[:, 1] - start[r].y)
            out[r].append((d.min(), d.max(), g))
    for s in out:
        s.sort()
    return out


def curb(inside):
    """How far the pavement a ray starts on (or 15 ft from) runs, or NaN."""
    end = None
    for a, b, _ in inside:
        if end is None:
            if a > 150:
                return math.nan
            end = b
        elif a <= end + 10:
            end = max(end, b)
    return math.nan if end is None else end


def steady(v, reach=3):
    """A running median that ignores NaN."""
    out = np.full(len(v), math.nan)
    for i in range(len(v)):
        w = v[max(0, i - reach):i + reach + 1]
        if np.isfinite(w).any():
            out[i] = np.nanmedian(w)
    return out


def runs(on, least=3):
    """[(first, last)] of the stretches of True, after gaps and stretches shorter than `least` are smoothed out."""
    on = [bool(v) for v in on]
    for want in (False, True):          # first close short gaps, then drop short stretches
        i = 0
        while i < len(on):
            j = i
            while j < len(on) and on[j] == on[i]:
                j += 1
            if on[i] is want and j - i < least and (want or (i > 0 and j < len(on))):
                on[i:j] = [not want] * (j - i)
            i = j
    out, i = [], 0
    while i < len(on):
        if on[i]:
            j = i
            while j + 1 < len(on) and on[j + 1]:
                j += 1
            out.append((i, j))
            i = j
        i += 1
    return out


def survey():
    """The City's survey of its sidewalks: (lines a foot wide in tenths, there or missing, grass strip or not, material)."""
    proj, lines, there, grass, made = common.Projector(), [], [], [], []
    for f in json.loads(SURVEY.read_text(encoding="utf-8"))["features"]:
        p, g = f["properties"], f["geometry"]
        for part in [] if not g else [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]:
            flat = proj.flat([tuple(q[:2]) for q in part])
            if len(flat) >= 4:
                lines.append(shapely.LineString(np.reshape(flat, (-1, 2))).buffer(5, cap_style="flat"))
                there.append(p["condition"] != "Missing" and p["sdwlk_mat"] != "Gravel")
                grass.append(p["grass_strp"] == "Yes")
                made.append({"Asphalt": "asphalt", "Brick": "bricks", "Pavers": "paving_stones", "Concrete": "concrete"}.get(p["sdwlk_mat"], ""))
    return np.asarray(lines, dtype=object), np.asarray(there), np.asarray(grass), made


def surfaces(strips, looked):
    """The material the survey gives for most of the length beside each strip, or ''."""
    lines, there, _, made = looked
    tree, out = shapely.STRtree(lines), []
    for g in strips:
        votes = Counter()
        for k in tree.query(g.buffer(50), predicate="intersects"):
            if there[k]:
                votes[made[k]] += lines[k].intersection(g.buffer(50)).area
        out.append(votes.most_common(1)[0][0] if votes else "")
    return out


def build(pavement, mapped, looked):
    """pavement: polygons. mapped: the OpenStreetMap sidewalk strips, uncut. looked: what `survey` returns.
    Returns (walks, fronts, tally): walks [[way id and side, width ft, strip]], fronts [polygon]."""
    pave = shapely.STRtree(pavement)
    roads, widths = state_roads()
    near_road = shapely.STRtree(roads)
    lot, shop = lots()
    lot_tree = shapely.STRtree(lot)
    paths = [shapely.LineString(np.reshape(g, (-1, 2))).buffer(25, cap_style="flat")
             for f in common.read_gz(OSM_OUT / "paths.json.gz")["features"] if f["kind"] == "line"
             and f["tags"].get("highway") in ("footway", "path", "cycleway") for g in f["g"] if len(g) >= 4]
    known = np.asarray(list(mapped) + paths, dtype=object)
    known_tree = shapely.STRtree(known)
    lines, there, grass, _ = looked
    line_tree = shapely.STRtree(lines)
    seen = traced()
    seen_tree = shapely.STRtree(seen)
    centres = common.read_gz(OUT / "ground/centrelines.json.gz")["ways"]
    walks, fronts, tally = [], [], dict(traced=0.0, estimated=0.0, mapped=0.0, none=0.0, unknown=0.0, city_says_no=0.0, city_says_yes=0.0)
    for f in common.read_gz(OSM_OUT / "streets.json.gz")["features"]:
        if f["kind"] != "line" or f["tags"].get("highway") not in STREETS or f["tags"].get("tunnel") == "yes" \
                or f["tags"].get("bridge", "no") != "no":          # a bridge's sidewalks are part of its deck
            continue
        says = tagged(f["tags"])
        for part, flat in enumerate(centres.get(f["id"], f["g"])):
            line = shapely.LineString(np.reshape(flat, (-1, 2)))
            if line.length < 300:
                continue
            at = np.linspace(0, line.length, max(3, round(line.length / STEP) + 1))
            dirs = [heading(line, s) for s in at]
            pts = [line.interpolate(s) for s in at]
            # The state's widths on the (left, right) of this way at each step.
            told = []
            for p, (ux, uy) in zip(pts, dirs):
                best = (NEAR, None)
                for k in near_road.query(p.buffer(NEAR)):
                    d = roads[k].distance(p)
                    if d < best[0]:
                        vx, vy = heading(roads[k], roads[k].project(p))
                        dot = ux * vx + uy * vy
                        if abs(dot) > TURN:
                            best = (d, widths[k] if dot > 0 else widths[k][::-1])
                told.append(best[1])
            for side, sign in ((0, 1), (1, -1)):
                rays = np.asarray([shapely.LineString([(p.x, p.y), (p.x - sign * uy * REACH, p.y + sign * ux * REACH)])
                                   for p, (ux, uy) in zip(pts, dirs)], dtype=object)
                c = np.array([curb(s) for s in spans(pave, pavement, rays)])
                if not np.isfinite(c).any():
                    continue
                # Where a side street opens the pavement runs on: take the curb of the steps around it.
                usual = np.nanmedian(c)
                c[c > usual * 1.35 + 40] = math.nan
                c = steady(c)
                gap, front = np.full(len(at), math.nan), np.zeros(len(at), bool)
                for i, s in enumerate(spans(lot_tree, lot, rays)):
                    hit = next((q for q in s if q[1] > c[i] + 5), None) if np.isfinite(c[i]) else None
                    if hit and hit[0] < c[i] + LOT_REACH:
                        gap[i], front[i] = max(0, hit[0] - c[i]), shop[hit[2]]
                gap = steady(gap)
                ok = np.isfinite(c) & np.isfinite(gap)
                if not ok.any():
                    continue
                c, gap = (np.interp(at, at[ok], v[ok]) for v in (c, gap))  # a short gap in a run is bridged
                held = np.zeros(len(at), bool)
                for i, s in enumerate(spans(known_tree, known, rays)):
                    # A strip met end on or crossing (a path to a door) is long along the ray; one alongside is not.
                    held[i] = any(b - a < 160 and c[i] - 60 < (a + b) / 2 < c[i] + max(250, gap[i] + 40) for a, b, _ in s) if ok[i] else False
                wide = np.array([t[side] if t and t[side] is not None else -1 for t in told], float)
                if says[side] == 0:
                    wide[:] = 0
                elif says[side] == 1:
                    wide[wide <= 0] = 5
                step = line.length / (len(at) - 1) / 52800
                # The City walked its sidewalks: where its survey has a line, it decides whether there is one.
                close = np.zeros(len(at), bool)
                for i, s in enumerate(spans(line_tree, lines, rays)):
                    hit = next((q for q in s if c[i] - 60 < q[0] < c[i] + 200), None) if ok[i] else None
                    if hit is None:
                        continue
                    if not there[hit[2]]:
                        tally["city_says_no"] += (wide[i] > 0 and not held[i]) * step
                        wide[i] = 0
                    elif wide[i] <= 0 and says[side] != 0:
                        tally["city_says_yes"] += (not held[i]) * step
                        wide[i] = 5
                    close[i] = there[hit[2]] and not grass[hit[2]]
                tally["mapped"] += held.sum() * step
                tally["none"] += (~held & (wide == 0)).sum() * step
                tally["unknown"] += (~held & (wide < 0)).sum() * step
                # How far past the curb the middle of a traced sidewalk lies, where one runs along here.
                middle = np.full(len(at), math.nan)
                for i, s in enumerate(spans(seen_tree, seen, rays)):
                    hit = next(((a + b) / 2 for a, b, _ in s if 15 < b - a < 130 and c[i] - 40 < a < c[i] + min(200, gap[i] + 30)), None) if ok[i] else None
                    if hit is not None:
                        middle[i] = hit - c[i]
                shops = np.zeros(len(at), bool)
                for i, j in runs(ok & front):
                    shops[i:j + 1] = True
                for i, j in runs([bool(o and w > 0 and not h) for o, w, h in zip(ok, wide, held)]):
                    w = min(10.0, max(3.0, float(np.median(wide[i:j + 1][wide[i:j + 1] > 0]))))
                    found = np.isfinite(middle[i:j + 1]).mean() >= 0.4
                    lead = np.where(shops | close, 0, np.clip(gap - IN - w * 10, 0, GRASS))
                    if found:
                        here = steady(middle[i:j + 1], 4)
                        lead[i:j + 1] = np.maximum(0, np.where(np.isfinite(here), here, np.nanmedian(here)) - w * 5)
                    mid = c + w * 5 + lead
                    mid = np.convolve(np.r_[mid[i], mid[i:j + 1], mid[j]], [0.25, 0.5, 0.25], "valid")
                    q = [(p.x - sign * uy * m, p.y + sign * ux * m) for p, (ux, uy), m in zip(pts[i:j + 1], dirs[i:j + 1], mid)]
                    # 3 ft past each end, so that the next way's strip meets it.
                    for a, b in ((0, 1), (-1, -2)):
                        dx, dy = q[a][0] - q[b][0], q[a][1] - q[b][1]
                        n = math.hypot(dx, dy) or 1
                        q[a] = (q[a][0] + dx / n * 30, q[a][1] + dy / n * 30)
                    walks.append([f"{f['id']}:{'left' if sign > 0 else 'right'}", round(w, 1),
                                  shapely.LineString(q).buffer(w * 5, cap_style="flat", join_style="mitre", mitre_limit=2)])
                    tally["traced" if found else "estimated"] += (j - i) * step
                for i, j in runs(ok & front & (gap < 250)):
                    a = [(p.x - sign * uy * (m - 5), p.y + sign * ux * (m - 5)) for p, (ux, uy), m in zip(pts[i:j + 1], dirs[i:j + 1], c[i:j + 1])]
                    b = [(p.x - sign * uy * m, p.y + sign * ux * m) for p, (ux, uy), m in zip(pts[i:j + 1], dirs[i:j + 1], c[i:j + 1] + gap[i:j + 1] + 5)]
                    fronts.append(shapely.make_valid(shapely.Polygon(a + b[::-1])))
    # Corners the casts miss: what is left of the ground beside a shop's lot, unless another lot is near.
    shops, others = shapely.union_all(lot[shop]), shapely.STRtree(lot[~shop])
    # Not down beside the Pike or the tracks, where no shop has its front.
    low = [shapely.LineString(np.reshape(t["line"], (-1, 2))).buffer(400) for t in common.read_gz(OUT / "ground/grades.json.gz")["tracks"]]
    low += [shapely.LineString(np.reshape(g, (-1, 2))).buffer(600) for f in common.read_gz(OSM_OUT / "streets.json.gz")["features"]
            if f["tags"].get("highway", "").startswith("motorway") for g in f["g"] if len(g) >= 4]
    low = shapely.union_all(low)
    fronts = [g for f in fronts for g in shapely.get_parts(f.difference(low)) if g.area > 1000]
    paved = shapely.union_all([*fronts, *pavement, low])
    for g in shapely.get_parts(shops.buffer(450, join_style="mitre").difference(shapely.union_all([paved, shops]))):
        if g.area > 5000 and g.distance(shops) < 10 and not len(others.query(g, predicate="dwithin", distance=200)):
            fronts.append(g)
    return walks, fronts, {k: round(v, 1) for k, v in tally.items()}
