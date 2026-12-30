"""Build the home page's map of Newton and put it in newton/index.html.

    python newton/home/build.py

Draws the town line, the Charles, ponds, parks, main streets and rail lines from the committed layers, with each
village as a link into the Walk. Also fills in the counts the page quotes. Standard library only.
"""
import gzip
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA, PAGE = ROOT / "data/newton", ROOT / "newton/index.html"
W, S, E, N = -18200, -20600, 15600, 12200     # local feet
K = 1000 / (E - W)


def load(path):
    raw = (DATA / path).read_bytes()
    return json.loads(gzip.decompress(raw) if path.endswith(".gz") else raw)


def thin(pts, tol):
    """Douglas-Peucker in feet."""
    keep, stack = {0, len(pts) - 1}, [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = pts[a], pts[b]
        n = ((bx - ax) ** 2 + (by - ay) ** 2) ** 0.5
        best, far = 0, tol
        for i in range(a + 1, b):
            x, y = pts[i]
            d = abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / n if n else ((x - ax) ** 2 + (y - ay) ** 2) ** 0.5
            if d > far:
                best, far = i, d
        if best:
            keep.add(best)
            stack += [(a, best), (best, b)]
    return [pts[i] for i in sorted(keep)]


def at(x, y):
    return f"{(x - W) * K:.1f} {(N - y) * K:.1f}"


def d(flat, tol=25, close=False, scale=10):
    pts = [(flat[i] / scale, flat[i + 1] / scale) for i in range(0, len(flat), 2)]
    half = len(pts) // 2
    pts = thin(pts[:half + 1], tol)[:-1] + thin(pts[half:], tol) if close and len(pts) > 8 else thin(pts, tol)
    return "M" + "L".join(at(*p) for p in pts) + ("Z" if close else "")


def size(ring):
    return abs(sum(ring[i - 2] * ring[i + 1] - ring[i] * ring[i - 1] for i in range(0, len(ring), 2))) / 200


def inside(x, y, rings):
    hit = False
    for r in rings:
        for i in range(0, len(r), 2):
            ax, ay, bx, by = r[i - 2] / 10, r[i - 1] / 10, r[i] / 10, r[i + 1] / 10
            if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
                hit = not hit
    return hit


def svg():
    outline = load("osm/boundary.json.gz")["features"][0]["g"]
    town = "".join(d(r, 20, True) for r in outline)
    river = "".join(d(r, 22, True) for f in load("city/charles-river.json.gz")["features"] for r in f["g"] if size(r) > 20000)
    ponds = "".join(d(r, 22, True) for f in load("city/ponds.json.gz")["features"] for r in f["g"]
                    if size(r) > 90000 and inside(r[0] / 10, r[1] / 10, outline))
    parks = "".join(d(r, 45, True) for k in ("parks-rec", "open-space", "cemeteries")
                    for f in load(f"city/{k}.json.gz")["features"] for r in f["g"] if size(r) > 150000)
    main = "".join(d(l, 30) for f in load("osm/streets.json.gz")["features"] for l in f["g"]
                   if re.match(r"(trunk|primary|secondary)$", f["tags"].get("highway", "")))
    pike = "".join(d(l, 30) for f in load("osm/streets.json.gz")["features"] for l in f["g"] if f["tags"].get("highway") == "motorway")
    shapes = load("layers/service-shapes.json")
    rail = {}
    for s in shapes["shapes"]:
        rail.setdefault(s["route"], d([v for p in s["line"] for v in p], 30, scale=1))
    stations = "".join(f'<circle cx="{at(*s["point"]).split()[0]}" cy="{at(*s["point"]).split()[1]}" r="3.4"/>'
                       for s in shapes["stations"])
    out = [f'<svg viewBox="0 0 1000 {(N - S) * K:.0f}" role="group" aria-label="Map of Newton. Each village is a link into the Walk.">',
           f'<path class="m-town" d="{town}"/>', f'<path class="m-park" d="{parks}"/>', f'<path class="m-water" d="{ponds}{river}"/>',
           f'<path class="m-pike" d="{pike}"/>', f'<path class="m-main" d="{main}"/>',
           f'<path class="m-rail" d="{rail["CR-Worcester"]}"/>', f'<path class="m-green" d="{rail["Green-D"]}"/>',
           f'<path class="m-line" d="{town}"/>', f'<g class="m-stop">{stations}</g>']
    # Label nudges in map units, so that names clear the rail lines and one another.
    nudge = {"newton-highlands": (0, 16), "thompsonville": (18, 10), "newton-corner": (0, -6), "waban": (0, 20), "newtonville": (6, 20),
             "west-newton": (0, -14), "auburndale": (0, -14), "newton-centre": (0, -14), "chestnut-hill": (-8, 22), "lower-falls": (30, 4)}
    for p in load("osm/places.json")["places"][:13]:
        x, y = map(float, at(p["point"][0] / 10, p["point"][1] / 10).split())
        dx, dy = nudge.get(p["key"], (0, 0))
        name = html.escape(p["name"].replace("Newton Upper", "Upper").replace("Newton Lower", "Lower"))
        w = 13 * len(name) * 0.82 + 20
        out.append(f'<a href="walk/#{p["key"]}" class="m-village"><rect x="{x + dx - w / 2:.0f}" y="{y + dy - 16:.0f}" width="{w:.0f}" height="32" rx="16"/>'
                   f'<text x="{x + dx:.0f}" y="{y + dy + 7:.0f}">{name}</text></a>')
    return "\n".join(out) + "\n</svg>"


def main():
    walk = load("walk/manifest.json")
    # MassGIS outlines, not the parts the Walk draws some of them in.
    counts = dict(buildings=walk["massgis"]["footprints"]["count"], parcels=walk["counts"]["parcels"], heights=walk["heights"]["count"],
                  trees=load("walk/green/canopy.json.gz")["counts"]["crowns"], poles=len(load("city/poles.json.gz")["features"]),
                  stops=len(load("layers/bus-routes.json")["stops"]), routes=len(load("layers/bus-routes.json")["routes"]))
    s = PAGE.read_text(encoding="utf-8")
    s = re.sub(r"(<!-- map -->).*?(<!-- /map -->)", lambda m: m[1] + "\n" + svg() + "\n" + m[2], s, flags=re.S)
    for k, v in counts.items():
        s = re.sub(rf'(<b data-n="{k}">)[^<]*', lambda m: f"{m[1]}{v:,}", s)
    PAGE.write_text(s, encoding="utf-8", newline="\n")
    print("newton/index.html", PAGE.stat().st_size, "bytes", counts)


if __name__ == "__main__":
    main()
