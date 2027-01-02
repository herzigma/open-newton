"""Download the 2025 photographs and lay them on the Walk's grid: work/rgbn.npy, a pixel a foot, red, green, blue, infrared.

    python -m newton_aerial.photos
"""
import json
import urllib.parse
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor

import numpy as np

from newton_aerial import CREDIT, H, ORIGIN, ROOT, SOURCE, W, WORK, X0, X1, Y0, Y1

INDEX = "https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/Color_2025_Aerial_Imagery_Index/FeatureServer/0/query?"
AGENT = {"User-Agent": "open-newton-build/1.0"}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=300) as f:
        return f.read()


def tiles():
    """{name: address} of every photograph that holds a Newton building."""
    import shapely
    from newton_aerial import buildings
    ask = dict(where="1=1", geometry=f"{ORIGIN[0] + X0},{ORIGIN[1] + Y0},{ORIGIN[0] + X1},{ORIGIN[1] + Y1}", geometryType="esriGeometryEnvelope",
               inSR=2249, outSR=2249, outFields="TILE_NAME,URL", f="json")
    at = shapely.STRtree([shapely.Point(g.centroid.x + ORIGIN[0], g.centroid.y + ORIGIN[1]) for _, g in buildings()])
    return {f["attributes"]["TILE_NAME"]: f["attributes"]["URL"] for f in json.loads(get(INDEX + urllib.parse.urlencode(ask)))["features"]
            if len(at.query(shapely.Polygon(f["geometry"]["rings"][0]), predicate="contains"))}


def main():
    import rasterio
    from rasterio.transform import from_origin
    from rasterio.warp import Resampling, reproject, transform_bounds
    from newton_streets.common import sha256_file, write_json
    WORK.mkdir(parents=True, exist_ok=True)
    found = tiles()

    def fetch(name):
        path = SOURCE / f"oq25_{name}.zip"
        if not path.is_file():
            path.write_bytes(get(found[name]))
        return name, path

    with ThreadPoolExecutor(4) as pool:
        held = dict(pool.map(fetch, sorted(found)))
    out = np.lib.format.open_memmap(WORK / "rgbn.npy", "w+", "u1", (H, W, 4))
    for name, path in held.items():
        with zipfile.ZipFile(path) as z:
            inner = next(n for n in z.namelist() if n.endswith(".jp2"))
            z.extract(inner, WORK)
        with rasterio.open(WORK / inner) as r:
            b = transform_bounds(r.crs, "EPSG:2249", *r.bounds)
            c0, c1 = max(0, int(b[0] - ORIGIN[0] - X0)), min(W, int(b[2] - ORIGIN[0] - X0) + 1)
            r0, r1 = max(0, int(ORIGIN[1] + Y1 - b[3])), min(H, int(ORIGIN[1] + Y1 - b[1]) + 1)
            if c1 > c0 and r1 > r0:
                t = np.zeros((4, r1 - r0, c1 - c0), "u1")
                reproject(rasterio.band(r, [1, 2, 3, 4]), t, dst_transform=from_origin(ORIGIN[0] + X0 + c0, ORIGIN[1] + Y1 - r0, 1, 1), dst_crs="EPSG:2249",
                          resampling=Resampling.average, num_threads=8)
                m, v = t.any(0), out[r0:r1, c0:c1]
                v[m] = np.moveaxis(t, 0, 2)[m]
        (WORK / inner).unlink()
        print(inner, flush=True)
    out.flush()
    write_json(ROOT / "data/newton/aerial.json", dict(
        title="Massachusetts 2025 aerial imagery, 15 cm, red, green, blue and near infrared", credit=CREDIT, taken=["2025-03-18", "2025-04-23"],
        index=INDEX.split("/query")[0], tiles=[dict(name=n, url=found[n], sha256=sha256_file(p)) for n, p in held.items()]))


if __name__ == "__main__":
    main()
