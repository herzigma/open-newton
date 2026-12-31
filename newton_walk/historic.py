"""Build data/newton/historic-inventory.csv and data/newton/walk/fronts/historic.json.gz: the style and date the Massachusetts
Historical Commission records for each inventoried building in Newton.

    python -m newton_walk.historic --fetch    # download the inventory again (about 7,600 points), then build
    python -m newton_walk.historic            # build from sources/newton/historic/mhc.json
    python -m newton_walk.historic --check    # check the committed files against each other; standard library only

The assessor calls most old houses "Colonial", "Victorian" or "Old Style", and gives many of them a round-number date. The
inventory (MassGIS publishes its points, not its forms) tells an Italianate house of 1865 from a Shingle Style one of 1890.
A record counts for the building its point lies in. Demolished buildings, and points in no outline, are left out. Of two
records for one building the first by number is kept.

historic.json.gz  styles: the names. rows: [source_row, style, year or 0]. The parts of an outline share its record.
"""
import argparse
import csv
import json
import re
import urllib.parse
import urllib.request

from newton_streets import ROOT, common
from newton_walk import OUT, SCHEMA

SERVER = "https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/AGOL/MHC_Inventory/FeatureServer/1/query"
RAW, TABLE, FILE = ROOT / "sources/newton/historic/mhc.json", ROOT / "data/newton/historic-inventory.csv", OUT / "fronts/historic.json.gz"
FIELDS = ("source_row", "struct_id", "mhc_id", "style", "built", "use")
STEP = 100000


def fetch():
    out, last = [], 0
    while True:
        ask = dict(where=f"TOWN_NAME='Newton' AND OBJECTID>{last}", outFields="*", outSR=2249, orderByFields="OBJECTID", resultRecordCount=1000, f="json")
        with urllib.request.urlopen(SERVER + "?" + urllib.parse.urlencode(ask), timeout=120) as r:
            got = json.load(r)["features"]
        if not got:
            break
        out += got
        last = max(f["attributes"]["OBJECTID"] for f in got)
    if len(out) < 7000:
        raise SystemExit(f"The inventory sent only {len(out)} points for Newton")
    RAW.parent.mkdir(parents=True, exist_ok=True)
    RAW.write_text(json.dumps(out), encoding="utf-8")
    print(f"{len(out)} points")


def build():
    import numpy as np
    import shapely
    ox, oy = common.grid().origin
    rows, shapes = [], []
    for path in sorted((OUT / "tiles").glob("*.gz")):
        for b in common.read_gz(path)["b"]:
            for p in b[5]:
                rows.append(b[0] % STEP)
                shapes.append(shapely.make_valid(shapely.Polygon(np.reshape(p[0], (-1, 2)) / 10)))
    tree, ids = shapely.STRtree(shapes), {}
    for name in ("lidar-parts.csv", "lidar-heights.csv"):
        with (ROOT / "data/newton" / name).open(encoding="utf-8", newline="") as f:
            for r in csv.DictReader(f):
                ids.setdefault(int(r["source_row"]) % STEP, r["struct_id"])
    kept = {}
    text = lambda v: " ".join((v or "").split()) if isinstance(v, str) else v or ""  # noqa: E731
    for f in sorted(json.loads(RAW.read_text(encoding="utf-8")), key=lambda f: int(re.sub(r"\D", "", f["attributes"]["MHCN"]) or 0)):
        a = {k: text(v) for k, v in f["attributes"].items()}
        if a["DEMOLISHED"] or a["TYPE"] != "Building" or not f.get("geometry"):
            continue
        hit = tree.query(shapely.Point(f["geometry"]["x"] - ox, f["geometry"]["y"] - oy), predicate="intersects")
        if len(hit) and (row := rows[min(hit)]) in ids:
            built = re.match(r"\d{4}", a["CONSTRUCTI"])
            kept.setdefault(row, dict(source_row=row, struct_id=ids[row], mhc_id=a["MHCN"], style=a["ARCHITECTU"].split(";")[0].strip(),
                                      built=built[0] if built else "", use=a["USE_TYPE"].split(";")[0].strip()))
    with TABLE.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, FIELDS, lineterminator="\n")
        w.writeheader()
        w.writerows(kept[k] for k in sorted(kept))
    common.write_gz(FILE, packed())
    check()


def packed():
    with TABLE.open(encoding="utf-8", newline="") as f:
        table = list(csv.DictReader(f))
    styles = sorted({r["style"] for r in table})
    return dict(schema=SCHEMA, credit="Massachusetts Historical Commission, through MassGIS", styles=styles,
                rows=[[int(r["source_row"]), styles.index(r["style"]), int(r["built"] or 0)] for r in table])


def check():
    d = common.read_gz(FILE)
    if d != packed():
        raise SystemExit("FAIL historic.json.gz is not made from historic-inventory.csv; run python -m newton_walk.historic")
    print(f"{FILE.relative_to(ROOT).as_posix()}: {len(d['rows'])} buildings, {len(d['styles'])} styles, {FILE.stat().st_size:,} bytes")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--fetch", action="store_true")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args(argv)
    if args.check:
        return check()
    if args.fetch or not RAW.is_file():
        fetch()
    build()


if __name__ == "__main__":
    main()
