"""Rebuild everything Open Newton serves, in order. See README.md.

    python build.py            # from downloaded sources
    python build.py --fetch    # download the sources first (about 2 GB, mostly LiDAR)
    python build.py --lidar    # also measure heights, roofs and trees again (about twenty minutes)

MassGIS archives download themselves when missing, and every source is checked against its pinned digest.
"""
import argparse
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
T, L = "sources/newton/transit/", "data/newton/layers/"
FEED, SUBWAY = T + "MBTA_GTFS.zip", T + "mbta_rapid_transit.zip"
DOWNLOADS = {
    FEED: "https://cdn.mbta.com/MBTA_GTFS.zip",
    SUBWAY: "https://s3.us-east-1.amazonaws.com/download.massgis.digital.mass.gov/shapefiles/state/mbta_rapid_transit.zip",
}


def run(*args, to=None):
    print("==", " ".join(args), flush=True)
    cmd = [sys.executable, *args] if args[0] != "node" else list(args)
    if to:
        out = subprocess.run(cmd, cwd=ROOT, check=True, stdout=subprocess.PIPE).stdout
        (ROOT / to).write_bytes(out.replace(b"\r\n", b"\n"))  # Windows prints CRLF
    else:
        subprocess.run(cmd, cwd=ROOT, check=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--fetch", action="store_true")
    ap.add_argument("--lidar", action="store_true")
    a = ap.parse_args()
    if a.fetch:
        for step in ("places", "details", "wildlife"):
            run("-m", f"newton_walk.{step}", "--fetch", "--only")
        run("-m", "newton_streets.fetch")
        run("-m", "newton_lidar.fetch")
        for path, url in DOWNLOADS.items():
            (ROOT / path).parent.mkdir(parents=True, exist_ok=True)
            urllib.request.urlretrieve(url, ROOT / path)
        (ROOT / "sources/newton/terrain").mkdir(parents=True, exist_ok=True)
        run("layers/terrain.py", "--fetch", "sources/newton/terrain/dem.f32", "--write")
    if a.lidar:
        run("-m", "newton_lidar.measure")
        run("-m", "newton_lidar.decks")
    for step in ("parcels", "structures", "overlaps", "atlas"):
        run("-m", "massgis." + step)
    run("-m", "newton_streets.build")
    run("-m", "layers.mbta", FEED, "--graph", to=L + "mbta-stations.json")
    run("-m", "layers.boundary", "--massgis", SUBWAY)
    run("-m", "layers.shapes", FEED, L + "boundary.geojson", "--write", L + "service-shapes.json")
    run("-m", "layers.bus", FEED, L + "boundary.geojson", "--write", L + "bus-routes.json")
    run("-m", "layers.underground", FEED, SUBWAY, "--shapes", L + "service-shapes.json", "--write", L + "rail-depth.json")
    run("-m", "layers.stopcheck", FEED, L + "boundary.geojson", L + "service-shapes.json", L + "bus-routes.json", "--write", L + "stop-check.json")
    run("-m", "layers.transit_page")
    run("-m", "newton_walk.build")
    run("-m", "newton_walk.historic", *(["--fetch"] if a.fetch else []))
    if a.lidar:
        run("-m", "newton_walk.landmarks")
        run("-m", "newton_walk.commercial")
    run("newton/map/build.py")
    run("newton/old-maps/build.py")
    run("newton/home/build.py")
    run("node", "newton/walk/bundle.mjs")
    run("-m", "unittest", "discover", "tests")
    run("node", "--test", "tests/walk.test.mjs")


if __name__ == "__main__":
    main()
