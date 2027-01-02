"""Build data/newton/walk/wildlife.json.gz: where in Newton people have seen turkeys, geese, rabbits and a few others.

    python -m newton_walk.wildlife --fetch    # ask iNaturalist again, then build
    python -m newton_walk.wildlife            # build from what was downloaded
    python -m newton_walk.wildlife --check    # check the committed file; standard library only

iNaturalist's observations with a photograph or sound, whose place is known to within 300 ft. Only the place and the hour are
asked for: never who saw the animal. What is kept is a count for each 500 ft square, so a single sighting cannot be read
back from it.

cells   by animal: [east, north, sightings, ...]: the square's corner in units of 500 ft, and how many were seen in it.
hours   by animal: sightings in each hour of the day, from midnight.
"""
import argparse
import json
import time
import urllib.parse
from collections import Counter

from newton_streets import ROOT, common
from newton_walk import OUT, SCHEMA

FILE, RAW = OUT / "wildlife.json.gz", ROOT / "sources/newton/wildlife/inaturalist.json"
API = "https://api.inaturalist.org/v1/observations?"
ANIMALS = {"turkey": "Meleagris gallopavo", "goose": "Branta canadensis", "rabbit": "Sylvilagus floridanus", "squirrel": "Sciurus carolinensis", "swan": "Cygnus olor",
           "duck": "Anas platyrhynchos", "heron": "Ardea herodias"}
BOX = dict(nelat=42.3685, nelng=-71.1565, swlat=42.2830, swlng=-71.2705)
CELL, NEAR = 500, 91        # ft; metres


def fetch():
    from newton_streets.fetch import get, now
    out = dict(retrieved=now(), seen={})
    for animal, name in ANIMALS.items():
        rows, after = [], 0
        while True:
            page = json.loads(get(API + urllib.parse.urlencode(dict(taxon_name=name, verifiable="true", geoprivacy="open", taxon_geoprivacy="open", acc_below=NEAR, order="asc",
                                                                    order_by="id", id_above=after, per_page=200, **BOX))))["results"]
            rows += [[o["location"], (o.get("time_observed_at") or "")[11:13]] for o in page if o.get("location")]
            if len(page) < 200:
                break
            after = page[-1]["id"]
            time.sleep(1.1)     # iNaturalist asks for no more than one request a second
        out["seen"][animal] = rows
        print(animal, len(rows), flush=True)
        time.sleep(1.1)
    RAW.parent.mkdir(parents=True, exist_ok=True)
    RAW.write_text(json.dumps(out), encoding="utf-8")


def build():
    import numpy as np
    import shapely
    from newton_streets import OSM_OUT
    proj, d = common.Projector(), json.loads(RAW.read_text(encoding="utf-8"))
    edge = common.read_gz(OSM_OUT / "boundary.json.gz")["features"]
    town = shapely.union_all([shapely.make_valid(q) for q in shapely.get_parts(shapely.polygonize([shapely.LineString(np.reshape(g, (-1, 2)) / 10) for f in edge for g in f["g"] if len(g) > 4]))]).buffer(200)
    cells, hours = {}, {}
    for animal, rows in d["seen"].items():
        n, h = Counter(), [0] * 24
        for place, hour in rows:
            lat, lon = map(float, place.split(","))
            x, y = (v / 10 for v in proj.point(lon, lat))
            if shapely.contains_xy(town, x, y):
                n[int(x // CELL), int(y // CELL)] += 1
                if hour:
                    h[int(hour)] += 1
        cells[animal] = [v for (i, j), c in sorted(n.items()) for v in (i, j, c)]
        hours[animal] = h
    common.write_gz(FILE, dict(schema=SCHEMA, what=__doc__.split("\n\n")[-1].strip(), credit="Sightings shared on iNaturalist (inaturalist.org), counted by 500 ft square",
                               retrieved=d["retrieved"][:10], cell_ft=CELL, cells=cells, hours=hours))
    check()


def check():
    d = common.read_gz(FILE)
    if set(d["cells"]) != set(ANIMALS) or any(len(v) % 3 for v in d["cells"].values()) or any(len(v) != 24 for v in d["hours"].values()):
        raise SystemExit("FAIL wildlife.json.gz")
    print(f"{FILE.relative_to(ROOT).as_posix()}: " + ", ".join(f"{sum(v[2::3])} {k} sightings" for k, v in d["cells"].items()) + f", {FILE.stat().st_size:,} bytes")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--fetch", action="store_true")
    ap.add_argument("--only", action="store_true", help="with --fetch: download, and build later")
    a = ap.parse_args(argv)
    if a.fetch:
        fetch()
    if a.only:
        return
    check() if a.check else build()


if __name__ == "__main__":
    main()
