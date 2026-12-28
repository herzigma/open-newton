"""Check the street data outputs against their manifests and, when present, their sources.

    python -m newton_streets.check

Standard library only. Every file's digest, size and count must equal its manifest. Every OpenStreetMap
feature keeps its element id, and when the extract is present each layer is recounted in it. No City
value may sit in the OpenStreetMap folder, and no City file may hold a field its layer does not name.
"""
import json
import re
import sys

from newton_streets import CITY_CREDIT, CITY_NOTICE, CITY_OUT, OSM_ATTRIBUTION, OSM_NOTICE, OSM_OUT
from newton_streets import common, sources

ID = re.compile(r"^(node|way|relation)/[0-9]+$")


def fail(msg):
    raise SystemExit(f"FAIL {msg}")


def check_file(folder, entry):
    path = folder / entry["file"]
    if not path.is_file():
        fail(f"{path} is listed in the manifest but missing")
    if common.sha256_file(path) != entry["sha256"] or path.stat().st_size != entry["bytes"]:
        fail(f"{path} differs from its manifest entry; rebuild it")
    return common.read_gz(path)


def check_osm():
    manifest = json.loads((OSM_OUT / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["extract_timestamp"] == sources.register()["osm"]["timestamp"]
    assert manifest["attribution"] == OSM_ATTRIBUTION and manifest["notice"] == OSM_NOTICE
    from newton_streets import osm
    selectors = {stem: sel for stem, _, _, sel in osm.LAYERS}
    raw = None
    if sources.OSM_RAW.is_file():
        _, els = osm.load_extract()
        raw = {(e["type"], e["id"]): e for e in els}
    lines = []
    for entry in manifest["layers"]:
        data = check_file(OSM_OUT, entry)
        feats = data["features"]
        for key in ("notice", "attribution", "extract_timestamp", "license"):
            if data.get(key) != manifest[key]:
                fail(f"{entry['file']} lacks the {key} line")
        ids = [f["id"] for f in feats]
        if len(ids) != entry["count"] or data["count"] != entry["count"]:
            fail(f"{entry['file']} has {len(ids)} features, manifest {entry['count']}")
        if len(set(ids)) != len(ids) or not all(ID.match(i) for i in ids):
            fail(f"{entry['file']} has a repeated or malformed OpenStreetMap id")
        note = "extract not present, recount skipped"
        if raw is not None:
            n = sum(1 for e in raw.values() if selectors[entry["layer"]](e))
            if n != len(ids) or n != entry["extract_count"]:
                fail(f"{entry['layer']}: extract has {n} matching elements, {len(ids)} written")
            for i in ids:
                typ, oid = i.split("/")
                if (typ, int(oid)) not in raw:
                    fail(f"{i} in {entry['file']} is not in the extract")
            note = f"equals the extract's {n}"
        lines.append(f"osm  {entry['layer']:<10} {len(ids):>6} features, {note}")
    hw = manifest["highway_ways"]
    if hw["extract"] != hw["written"]:
        fail(f"{hw['written']} of {hw['extract']} highway ways written")
    lines.append(f"osm  highway ways {hw['written']} of {hw['extract']} written")
    places = json.loads((OSM_OUT / "places.json").read_text(encoding="utf-8"))
    if places["notice"] != OSM_NOTICE or len(places["places"]) != manifest["places"]["count"]:
        fail("places.json lacks the notice or its count")
    for p in places["places"]:
        if not p["source"] or not all(s["url"].startswith("https://www.openstreetmap.org/") for s in p["source"]):
            fail(f"place {p['name']} has no public source")
    lines.append(f"osm  places {len(places['places'])}, each with an OpenStreetMap source link")
    # Nothing from the City set may sit in the OpenStreetMap folder.
    for path in OSM_OUT.iterdir():
        if path.name == "README.md":
            continue
        text = path.read_bytes()
        if path.suffix == ".gz":
            import gzip
            text = gzip.decompress(text)
        if b"City of Newton" in text:
            fail(f"{path.name} holds a City of Newton value")
    return lines


def check_city():
    manifest = json.loads((CITY_OUT / "manifest.json").read_text(encoding="utf-8"))
    if manifest["notice"] != CITY_NOTICE or manifest["credit"] != CITY_CREDIT:
        fail("City manifest lacks the notice or the credit")
    lines = []
    for entry in manifest["layers"]:
        data = check_file(CITY_OUT, entry)
        if data.get("notice") != CITY_NOTICE or data.get("credit") != CITY_CREDIT:
            fail(f"{entry['file']} lacks the notice or credit")
        if len(data["features"]) != entry["count"]:
            fail(f"{entry['file']}: {len(data['features'])} features, manifest {entry['count']}")
        allowed = set(next(l for l in sources.CITY_LAYERS if l.key == entry["key"]).fields.values()) | {"Type"}
        if any(set(f["p"]) - allowed for f in data["features"]):
            fail(f"{entry['file']} holds a field its layer does not name")
        lines.append(f"city {entry['key']:<18} {entry['count']:>6} features")
    widths = json.loads((CITY_OUT / "road-widths.json").read_text(encoding="utf-8"))
    if widths["source"]["sha256"] != common.sha256_file(CITY_OUT / "pavement-edges.json.gz"):
        fail("road-widths.json was measured on another edition; run python -m newton_streets.widths")
    lines.append(f"city road widths        {widths['count']:>6} ways")
    return lines


def main():
    lines = check_osm() + check_city()
    print("\n".join(lines))
    print("Newton street map outputs check passed.")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        sys.exit(f"FAIL {e}")
