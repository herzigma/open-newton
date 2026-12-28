"""Download the tileset nodes that touch Newton. Finished nodes are kept, so a stopped run resumes.

    python -m newton_lidar.fetch
"""
import concurrent.futures as cf
import json
import sys
import time
import urllib.request

from newton_lidar import BUFFER_FT, MAX_LEVEL, POINTS, PROJECT, REGISTER, ROOT, TILESET

sys.path.insert(0, str(ROOT))


def get(url, tries=5):
    for n in range(tries):
        try:
            with urllib.request.urlopen(TILESET + url, timeout=90) as f:
                return f.read()
        except OSError:
            if n == tries - 1:
                raise
            time.sleep(2 ** n)


def town_mercator():
    """The town outline, grown by BUFFER_FT, in the tileset's web mercator."""
    import massgis
    from massgis import common
    city, town = massgis.town("newton")
    r = common.reader(common.members(common.archive(town.boundary_archive), town.boundary))
    ids = [rec["TOWN_ID"] for rec in r.iterRecords(fields=["TOWN_ID"])]
    geoms, _ = common.shapes(r, town.boundary, city.grid)
    return common.to_grid(geoms[ids.index(town.town_id)].buffer(BUFFER_FT), city.grid.crs, "EPSG:3857")


def nodes():
    """{node key: point count} for every node of level MAX_LEVEL or coarser that touches the town."""
    import shapely
    from shapely.geometry import box
    ept = json.loads(get("ept.json"))
    b, side = ept["bounds"], ept["bounds"][3] - ept["bounds"][0]
    town = town_mercator()
    shapely.prepare(town)

    def touches(key):
        d, x, y, _ = map(int, key.split("-"))
        s = side / 2 ** d
        return town.intersects(box(b[0] + x * s, b[1] + y * s, b[0] + (x + 1) * s, b[1] + (y + 1) * s))

    found, todo = {}, ["0-0-0-0"]
    while todo:
        page = json.loads(get(f"ept-hierarchy/{todo.pop()}.json"))
        for key, count in page.items():
            if int(key.split("-")[0]) > MAX_LEVEL or key in found or not touches(key):
                continue
            if count == -1:
                todo.append(key)
            elif count:
                found[key] = count
    return found


def fetch(key):
    path = POINTS / f"{key}.laz"
    if not path.is_file():
        part = path.with_suffix(".part")
        part.write_bytes(get(f"ept-data/{key}.laz"))
        part.replace(path)
    return path.stat().st_size


def main():
    found = nodes()
    print(f"{len(found)} nodes, {sum(found.values()):,} points", flush=True)
    POINTS.mkdir(parents=True, exist_ok=True)
    total, t0 = 0, time.time()
    with cf.ThreadPoolExecutor(24) as pool:
        for n, size in enumerate(pool.map(fetch, sorted(found)), 1):
            total += size
            if n % 1000 == 0 or n == len(found):
                print(f"{n} nodes, {total / 1e6:,.0f} MB, {time.time() - t0:.0f} s", flush=True)
    REGISTER.write_text(json.dumps(dict(
        project=PROJECT, tileset=TILESET, max_level=MAX_LEVEL, nodes=len(found), points=sum(found.values()),
        bytes=total, license="Public domain (U.S. Geological Survey)",
        retrieved=time.strftime("%Y-%m-%d", time.gmtime())), indent=1) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
