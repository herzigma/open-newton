"""Build data/newton/walk/: MassGIS outlines and parcels cut into 1,000 ft tiles, heights and the manifest.

    python -m newton_walk.build            # write the tiles and manifest, then run the other Walk builders
    python -m newton_walk.build --check    # rebuild the tiles in memory and compare byte for byte

A structure goes in the tile that holds its centroid, whole. A parcel is cut at each tile edge it
crosses, so a tile holds the part of every parcel inside it.
"""
import argparse
import gzip
import hashlib
import json
import math
import re
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import cities  # noqa: E402
from newton_walk import (CITY_LAYERS, CITY_NOTICE, LAYERS, OSM_ATTRIBUTION, OSM_LAYERS, OUT, SCHEMA,  # noqa: E402
                          TILE_FT)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def pack(obj):
    """Deterministic gzip JSON: sorted keys, no spaces, fixed gzip header."""
    raw = json.dumps(obj, separators=(",", ":"), sort_keys=True, ensure_ascii=False, allow_nan=False).encode()
    return gzip.compress(raw, compresslevel=9, mtime=0)


def rel(path):
    return Path(path).relative_to(ROOT).as_posix()


def reference(path, **extra):
    data = Path(path).read_bytes()
    return dict(path=rel(path), sha256=sha256(data), bytes=len(data), **extra)


def tile_of(x, y):
    """Tile indexes of a point in local feet."""
    return math.floor(x / TILE_FT), math.floor(y / TILE_FT)


def references():
    """The files the view reads from the folders that own them, with checksums and counts."""
    osm_dir, city_dir, layers_dir = ROOT / "data/newton/osm", ROOT / "data/newton/city", ROOT / "data/newton/layers"
    om = json.loads((osm_dir / "manifest.json").read_text(encoding="utf-8"))
    by = {e["layer"]: e for e in om["layers"]}
    osm = dict(attribution=om["attribution"], notice=om["notice"], license=om["license"],
               extract_timestamp=om["extract_timestamp"], copyright_url=om["copyright_url"],
               manifest=reference(osm_dir / "manifest.json"),
               places=reference(osm_dir / "places.json"),
               layers=[reference(osm_dir / by[k]["file"], key=k, count=by[k]["count"], label=by[k]["label"])
                       for k in OSM_LAYERS])
    assert osm["attribution"] == OSM_ATTRIBUTION
    layers = [reference(layers_dir / name, key=name.split(".")[0]) for name in LAYERS]
    sm = json.loads((city_dir / "manifest.json").read_text(encoding="utf-8"))
    assert sm["notice"] == CITY_NOTICE
    sby = {e["key"]: e for e in sm["layers"]}
    widths = json.loads((city_dir / "road-widths.json").read_text(encoding="utf-8"))
    city = dict(notice=sm["notice"], credit=sm["credit"], terms=sm["terms"],
                widths=reference(city_dir / "road-widths.json", count=widths["count"]),
                layers=[reference(city_dir / sby[k]["file"], key=k, count=sby[k]["count"], label=sby[k]["label"],
                                  group=sby[k]["group"], kind=sby[k]["kind"], edition=sby[k]["edition"])
                        for k in CITY_LAYERS])
    return osm, city, layers


def assemble():
    """Every output file as {relative path: bytes}. Needs the build libraries and the MassGIS archives."""
    import shapely
    from shapely.geometry import box
    import massgis
    from massgis import common, structures
    from massgis.atlas import rings
    from newton_walk import attached
    city, town = massgis.town("newton")
    origin = city.grid.origin
    out = ROOT / town.out
    squash = lambda s: re.sub(r"\s+", " ", s).strip()  # noqa: E731  display only

    tiles = defaultdict(lambda: dict(b=[], p=[]))
    foot_rows = {r["source_row"]: r for r in common.read_csv(out / "footprints.csv")}
    _, kept, _, fgeoms = structures.load(city, town)
    assert len(kept) == len(foot_rows) == town.town_rows
    cut = attached.parts()
    for k, g in zip(kept, fgeoms):
        r = foot_rows[str(k["source_row"])]
        assert r["struct_id"] == k["struct_id"]
        c = g.centroid
        key = tile_of(c.x - origin[0], c.y - origin[1])
        drawn = [(int(q["source_row"]), attached.polygon(q), (0, 0)) for q in cut.get(k["source_row"], [])] or [(k["source_row"], g, origin)]
        for n, q, zero in drawn:
            tiles[key]["b"].append([n, r["struct_id"], r["imagery_date"], r["imagery"], r["source_type"], rings(q, zero)])

    parcel_rows = common.read_csv(out / "parcels.csv")
    pgeoms, _ = common.shapes(common.reader(common.members(common.archive(town.parcel_archive), town.parcels)),
                              town.parcels, city.grid)
    assert len(pgeoms) == len(parcel_rows) == town.parcels.rows
    for r, g in zip(parcel_rows, pgeoms):
        x0, y0, x1, y1 = g.bounds
        (i0, j0), (i1, j1) = tile_of(x0 - origin[0], y0 - origin[1]), tile_of(x1 - origin[0], y1 - origin[1])
        for i in range(i0, i1 + 1):
            for j in range(j0, j1 + 1):
                cell = box(origin[0] + i * TILE_FT, origin[1] + j * TILE_FT,
                           origin[0] + (i + 1) * TILE_FT, origin[1] + (j + 1) * TILE_FT)
                part = g if (i0 == i1 and j0 == j1) else shapely.intersection(g, cell)
                part = shapely.make_valid(part) if not part.is_valid else part
                polys = [p for p in getattr(part, "geoms", [part]) if p.geom_type == "Polygon" and p.area > 0.5]
                if not polys:
                    continue
                geom = polys[0] if len(polys) == 1 else shapely.MultiPolygon(polys)
                rr = rings(geom, origin)
                if rr:
                    tiles[(i, j)]["p"].append([r["loc_id"], squash(r["site_addr"]), r["poly_type"], rr])

    # Heights as [source_row, height, elevation of the ground it was measured from], one file for the whole city.
    tenths = lambda v: round(float(v) * 10)  # noqa: E731
    measured = sorted((int(r["source_row"]), tenths(r["height_ft"]), tenths(r["ground_ft"]))
                      for r in attached.rows("lidar-heights.csv") + attached.rows("lidar-parts.csv")
                      if r["height_ft"] and int(r["source_row"]) not in cut)
    basis = next(r["height_basis"] for r in foot_rows.values() if r["height_ft"])
    flown = sorted({r["height_source_date"] for r in foot_rows.values() if r["height_ft"]})
    files, entries = {"heights.json.gz": pack(dict(schema=SCHEMA, basis=basis, flown=flown, unit="0.1 ft", rows=measured))}, []
    for (i, j) in sorted(tiles):
        t = tiles[(i, j)]
        t["b"].sort()
        t["p"].sort(key=lambda p: p[0])
        name = f"tiles/{i}_{j}.json.gz"
        data = pack(dict(schema=SCHEMA, tile=[i, j], b=t["b"], p=t["p"]))
        files[name] = data
        entries.append(dict(tile=[i, j], file=name, sha256=sha256(data), bytes=len(data),
                            buildings=len(t["b"]), parcels=len(t["p"])))

    osm, city_refs, layers = references()
    places = json.loads((ROOT / "data/newton/osm/places.json").read_text())["places"]
    manifest = dict(
        schema=SCHEMA, title="Newton Walk", snapshot=town.snapshot, crs=city.grid.crs, origin=list(origin),
        unit="0.1 US survey foot", coordinates="integers: tenths of a foot east and north of origin",
        tile_ft=TILE_FT,
        counts=dict(buildings=sum(e["buildings"] for e in entries),
                    parcels=len({p[0] for t in tiles.values() for p in t["p"]}),
                    parcel_parts=sum(e["parcels"] for e in entries), tiles=len(entries)),
        start=dict(place="newton-centre", heading_deg=90, eye_ft=5.5),
        places=[dict(key=p["key"], name=p["name"], point=p["point"], source=p["source"][0]["url"]) for p in places],
        massgis=dict(
            structures=dict(title=town.structure_archive.title, url=town.structure_archive.url,
                            sha256=town.structure_archive.sha256, modified=town.structure_archive.modified[:10],
                            retrieved=town.structure_archive.retrieved[:10], credit=town.structure_credit),
            parcels=dict(title=town.parcel_archive.title, url=town.parcel_archive.url,
                         sha256=town.parcel_archive.sha256, modified=town.parcel_archive.modified[:10],
                         retrieved=town.parcel_archive.retrieved[:10], credit=town.parcel_credit),
            footprints=reference(out / "footprints.csv", count=len(foot_rows)),
            parcels_table=reference(out / "parcels.csv", count=len(parcel_rows)),
        ),
        heights=dict(path=rel(OUT / "heights.json.gz"), sha256=sha256(files["heights.json.gz"]),
                     bytes=len(files["heights.json.gz"]), count=len(measured), basis=basis, flown=flown),
        osm=osm, city=city_refs, layers=layers, tiles=entries,
        notes=["A structure is drawn as a box from the lowest ground under its outline to the elevation of its "
               "roof: the ground it was measured from plus its height. A structure with no height is drawn as a "
               "1.5 ft slab and labelled not mapped.",
               "Attached buildings under one MassGIS outline are cut apart at the lot lines, and a large building "
               "where its roof steps by a storey or more. The parts are numbered source_row + 100000, + 200000 and "
               "so on (newton_walk/attached.py).",
               "Parcel lines are for planning, not legal or surveyed boundaries.",
               "Transit paths are GTFS service shapes, approximate.",
               "This is an independent open-records project, not produced or endorsed by the City of Newton "
               "or MassGIS."],
    )
    files["manifest.json"] = (json.dumps(manifest, indent=1, ensure_ascii=False) + "\n").encode()
    return files


OWN = ("manifest.json", "heights.json.gz")


def ours(p):
    """The files this module writes. The folders beside tiles/ belong to the other builders."""
    return p.is_file() and (p.name in OWN and p.parent == OUT or p.relative_to(OUT).parts[0] == "tiles")


def write(files):
    old = {p.relative_to(OUT).as_posix() for p in OUT.rglob("*") if ours(p)}
    for name, data in files.items():
        path = OUT / name
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.name + ".part")
        tmp.write_bytes(data)
        tmp.replace(path)
    for name in sorted(old - set(files)):
        (OUT / name).unlink()


def available():
    """None when a rebuild can run, else the reason it cannot."""
    try:
        import numpy, pyproj, shapefile, shapely  # noqa: F401,E401
    except ImportError as exc:
        return f"build library missing ({exc.name}); install requirements.txt"
    city = cities.load("newton")
    for a in (city.town.structure_archive, city.town.parcel_archive):
        if not (ROOT / a.path).is_file():
            return f"source archive missing: {a.path}"
    return None


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true", help="rebuild in memory and compare with data/newton/walk/")
    args = parser.parse_args(argv)
    reason = available()
    if args.check and reason:
        print(f"newton_walk.build --check skipped: {reason}")
        return 0
    if reason:
        raise SystemExit(reason)
    files = assemble()
    if args.check:
        bad = [n for n, d in files.items() if not (OUT / n).is_file() or (OUT / n).read_bytes() != d]
        bad += sorted({p.relative_to(OUT).as_posix() for p in OUT.rglob("*") if ours(p)} - set(files))
        if bad:
            raise SystemExit(f"FAIL data/newton/walk/ differs from a rebuild: {', '.join(bad[:8])}. "
                             "Run python -m newton_walk.build")
        print(f"data/newton/walk/ matches a rebuild: {len(files)} files")
        return 0
    write(files)
    m = json.loads(files["manifest.json"])
    print(f"data/newton/walk/: {m['counts']['tiles']} tiles, {m['counts']['buildings']} structures, "
          f"{m['heights']['count']} heights, {m['counts']['parcels']} parcels")
    from newton_walk import curbs, details, feel, fronts, grades, ground, pavement, places, play, roofs, signs, skyline, traffic, wildlife
    for step in (fronts, roofs, ground, grades, pavement, signs, feel, skyline, curbs, traffic, play, details, places, wildlife):
        step.main([])
    return 0


if __name__ == "__main__":
    sys.exit(main())
