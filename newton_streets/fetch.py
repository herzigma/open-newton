"""Download the OpenStreetMap extract and the live City layers, and register what was downloaded.

    python -m newton_streets.fetch          # fetch what is missing
    python -m newton_streets.fetch --new    # fetch a new edition of everything

Files go to sources/newton/ (git-ignored). Digests, timestamps and counts go to data/newton/sources.json,
which the builders check. The query asks OpenStreetMap for no mapper names or changesets.
"""
import argparse
import json
import subprocess
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from newton_streets import ROOT, common, sources

AGENT = {"User-Agent": "open-newton-build/1.0"}
OVERPASS = "https://overpass-api.de/api/interpreter"


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def get(url, data=None):
    with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=AGENT), timeout=400) as f:
        return f.read()


def osm(new, old):
    path = sources.OSM_RAW
    if new or not path.is_file():
        query = (ROOT / sources.OSM_QUERY).read_text(encoding="utf-8")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(get(OVERPASS, urllib.parse.urlencode({"data": query}).encode()))
    digest = common.sha256_file(path)
    if old and old["sha256"] == digest:
        return old
    d = json.loads(path.read_text(encoding="utf-8"))
    if d.get("remark"):
        raise SystemExit(f"Overpass did not finish: {d['remark']}")
    return dict(sha256=digest, timestamp=d["osm3s"]["timestamp_osm_base"], retrieved=now(),
                elements=len({(e["type"], e["id"]) for e in d["elements"]}))


def live(key, new, old):
    layer, fields = sources.LIVE[key]
    path = sources.LIVE_DIR / f"{key}.geojson"
    base = f"{sources.LIVE_SERVER}{layer}/query"
    if new or not path.is_file():
        feats, offset = [], 0
        while True:
            q = dict(where="1=1", outFields=fields, outSR=4326, f="geojson", resultOffset=offset,
                     resultRecordCount=1000, orderByFields="OBJECTID", geometryPrecision=8)
            page = json.loads(get(base + "?" + urllib.parse.urlencode(q)))
            if "error" in page:
                raise SystemExit(f"{key}: {page['error']}")
            feats += page["features"]
            if len(page["features"]) < 1000:
                break
            offset += 1000
        count = json.loads(get(base + "?where=1%3D1&returnCountOnly=true&f=json"))["count"]
        if count != len(feats):
            raise SystemExit(f"{key}: {len(feats)} features read, the server counts {count}")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(dict(type="FeatureCollection", features=feats), sort_keys=True), encoding="utf-8")
    digest = common.sha256_file(path)
    if old and old["sha256"] == digest:
        return old
    n = len(json.loads(path.read_text(encoding="utf-8"))["features"])
    return dict(url=sources.LIVE_SERVER + layer, sha256=digest, retrieved=now(), count=n)


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--new", action="store_true")
    new = ap.parse_args().new
    old = json.loads(sources.REGISTER.read_text(encoding="utf-8")) if sources.REGISTER.is_file() else {}
    if not sources.CITY_DIR.is_dir():
        subprocess.run(["git", "init", "-q", str(sources.CITY_DIR)], check=True)
        for args in (["fetch", "-q", "--depth", "1", sources.CITY_REPO, sources.CITY_COMMIT],
                     ["checkout", "-q", "FETCH_HEAD"]):
            subprocess.run(["git", "-C", str(sources.CITY_DIR), *args], check=True)
    head = subprocess.run(["git", "-C", str(sources.CITY_DIR), "rev-parse", "HEAD"], check=True,
                          capture_output=True, text=True).stdout.strip()
    if head != sources.CITY_COMMIT:
        raise SystemExit(f"sources/newton/city-gis is at {head}, the profile pins {sources.CITY_COMMIT}")
    reg = dict(osm=osm(new, old.get("osm")),
               city=dict(repo=sources.CITY_REPO, commit=sources.CITY_COMMIT, commit_date=sources.CITY_COMMIT_DATE),
               live={k: live(k, new, old.get("live", {}).get(k)) for k in sources.LIVE})
    common.write_json(sources.REGISTER, reg)
    print(json.dumps(reg, indent=1))


if __name__ == "__main__":
    main()
