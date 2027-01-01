"""Build the data file of the Newton parcel map (newton/map/data.js).

Reads the tables the MassGIS builders wrote under data/newton/ and the parcel, structure and
boundary archives they verified, and writes one packed file the page reads with a script tag,
so the map opens from a static server or a local file with no other request.

    python3 newton/map/build.py            # write newton/map/data.js
    python3 newton/map/build.py --check    # rebuild in memory and compare, write nothing

What goes in: for each tax parcel its LOC_ID, map-parcel id, site address, polygon type, the two
area measures, flags and the assessor fields that describe the property, not a person (use,
style, stories, year built, units, building and living area, zoning, lot size) with the fiscal
year. Owner names, values, sale prices and sale dates are not in data/newton/ and are not read.
For each structure its STRUCT_ID, source row, outline type, imagery date and imagery, and its
height measured from USGS LiDAR, when it has one.
"""
import argparse
import base64
from collections import defaultdict
import gzip
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
import cities  # noqa: E402

OUT = ROOT / "newton" / "map" / "data.js"
CITY = "newton"
NOTICE = ("An independent open-records project. Not produced or endorsed by the City of Newton or MassGIS. "
          "Parcel lines are for planning, not legal or surveyed boundaries.")
# Assessor fields that describe a property. The table holds no owner, value or sale fields.
ASSESSOR = ("prop_id", "site_addr", "use_code", "use_desc", "style", "stories", "year_built", "units",
            "bld_area", "res_area", "num_rooms", "lot_size", "lot_units", "zoning", "fy")
PERSONAL = ("owner", "own_", "ls_price", "ls_date", "sale", "price", "book", "page", "phone", "note", "comment")


def squash(text):
    return re.sub(r"\s+", " ", text or "").strip()


def number(text):
    return None if text in ("", None) else float(text)


def ring_codes(geometry, origin):
    """Polygons as rings of whole local feet, first vertex absolute and the rest as steps."""
    parts = geometry.geoms if geometry.geom_type == "MultiPolygon" else [geometry]
    out = []
    for part in parts:
        poly = []
        for ring in [part.exterior, *part.interiors]:
            pts, last = [], None
            for x, y in list(ring.coords)[:-1]:
                pt = (round(x - origin[0]), round(y - origin[1]))
                if pt != last:
                    pts.append(pt)
                    last = pt
            if len(pts) > 1 and pts[0] == pts[-1]:
                pts.pop()
            if len(pts) < 3:
                continue
            flat = [pts[0][0], pts[0][1]]
            for (ax, ay), (bx, by) in zip(pts, pts[1:]):
                flat += [bx - ax, by - ay]
            poly.append(flat)
        if poly:
            out.append(poly)
    return out


def assemble():
    import massgis
    from massgis import common, structures
    city, town = massgis.town(CITY)
    out = ROOT / town.out
    origin = city.grid.origin
    parcel_rows = common.read_csv(out / "parcels.csv")
    header = list(parcel_rows[0]) + list(common.read_csv(out / "assessor.csv")[0])
    leaked = [h for h in header if any(p in h.lower() for p in PERSONAL)]
    assert not leaked, f"personal fields in the Newton tables: {leaked}"
    bundle = common.archive(town.parcel_archive)
    pgeoms, _ = common.shapes(common.reader(common.members(bundle, town.parcels)), town.parcels, city.grid)
    assert len(pgeoms) == len(parcel_rows) == town.parcels.rows
    index = {r["loc_id"]: i for i, r in enumerate(parcel_rows)}
    records = defaultdict(list)
    for a in common.read_csv(out / "assessor.csv"):
        if a["loc_id"] in index:
            records[index[a["loc_id"]]].append([squash(a[k]) if k == "site_addr" else a[k] for k in ASSESSOR])
    p = []
    for i, (r, g) in enumerate(zip(parcel_rows, pgeoms)):
        p.append([r["loc_id"], r["map_par_id"], squash(r["site_addr"]), r["poly_type"],
                  number(r["gis_area_sqft"]), number(r["recorded_area_sqft"]), r["flags"], int(r["assessor_rows"]),
                  int(r["source_row"]), ring_codes(g, origin), records.get(i, [])])
    foot_rows = {r["source_row"]: r for r in common.read_csv(out / "footprints.csv")}
    _, kept, _, fgeoms = structures.load(city, town)
    assert len(kept) == len(foot_rows) == town.town_rows
    overlaps = defaultdict(list)
    for o in common.read_csv(out / "building-parcel-overlaps.csv"):
        overlaps[o["source_row"]].append([index[o["loc_id"]], round(float(o["footprint_share_pct"]), 1)])
    b = []
    for k, g in zip(kept, fgeoms):
        r = foot_rows[str(k["source_row"])]
        assert r["struct_id"] == k["struct_id"]
        h = number(r["height_ft"])
        b.append([int(r["source_row"]), r["struct_id"], r["source_type"], r["imagery_date"], r["imagery"],
                  h, r["flags"], ring_codes(g, origin), overlaps[r["source_row"]]])
    br = common.reader(common.members(common.archive(town.boundary_archive), town.boundary))
    ids = [rec["TOWN_ID"] for rec in br.iterRecords(fields=["TOWN_ID"])]
    bgeoms, _ = common.shapes(br, town.boundary, city.grid)
    line = ring_codes(bgeoms[ids.index(town.town_id)], origin)
    from massgis.heights import summary
    heights = summary(foot_rows.values())
    sources = [dict(name=a.title, url=a.url, modified=a.modified[:10], retrieved=a.retrieved[:10], credit=c)
               for a, c in ((town.parcel_archive, town.parcel_credit), (town.structure_archive, town.structure_credit),
                            (town.boundary_archive, town.boundary_credit))]
    meta = dict(title=city.title, snapshot=town.snapshot, fiscal_year=town.fiscal_year, notice=NOTICE,
                origin=list(origin), crs=city.grid.crs, unit=city.grid.unit, assessor_fields=list(ASSESSOR),
                sources=sources, heights=heights,
                counts=dict(parcels=len(p), structures=len(b), heights=sum(x[5] is not None for x in b),
                            assessor=sum(len(x[10]) for x in p)))
    # Courts, fields and playgrounds, as the Walk draws them (newton_walk/play.py), in whole feet.
    play = json.loads(gzip.decompress((ROOT / "data/newton/walk/ground/play.json.gz").read_bytes()))
    feet = lambda ring: [round(v / 10) for v in ring]  # noqa: E731
    areas = [[s[0], [[ring[0], ring[1], *(v for k in range(2, len(ring), 2) for v in (ring[k] - ring[k - 2], ring[k + 1] - ring[k - 1]))] for ring in map(feet, s[2:])]] for s in play["surfaces"]]
    return dict(meta=meta, p=p, b=b, line=line,
                play=dict(colors=play["colors"], areas=areas, places=[[n, k, round(x / 10), round(y / 10), c] for n, k, x, y, c in play["places"]]))


def pack(data):
    raw = json.dumps(data, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()
    packed = base64.b64encode(gzip.compress(raw, compresslevel=9, mtime=0)).decode()
    text = ("// Newton parcel map data, written by newton/map/build.py. Do not edit by hand.\n"
            f"// Snapshot {data['meta']['snapshot']}: {json.dumps(data['meta']['counts'])}\n"
            f'window.NEWTON_MAP = "{packed}";\n')
    return text, len(raw)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true", help="Rebuild in memory and compare with the file")
    args = parser.parse_args()
    data = assemble()
    text, raw = pack(data)
    if args.check:
        if not OUT.is_file() or OUT.read_text(encoding="utf-8") != text:
            raise SystemExit(f"{OUT.relative_to(ROOT)} is out of date. Run python3 newton/map/build.py")
        print(OUT.relative_to(ROOT), "is current", data["meta"]["counts"])
        return
    OUT.write_text(text, encoding="utf-8", newline="\n")
    print(OUT.relative_to(ROOT), len(text.encode()), "bytes,", raw, "bytes unpacked", data["meta"]["counts"])


if __name__ == "__main__":
    main()
