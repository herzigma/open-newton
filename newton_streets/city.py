"""Build the City of Newton layer set, data/newton/city/, from the sources newton_streets.fetch registered.

    python -m newton_streets.city

One gzip JSON file per layer in sources.CITY_LAYERS, with manifest.json. Only the fields named there are
copied. Coordinates are integers, tenths of a foot on the Newton grid.
"""
import json
from functools import lru_cache

from newton_streets import CITY_CREDIT, CITY_NOTICE, CITY_OUT, CITY_TERMS
from newton_streets import common, sources


@lru_cache(maxsize=1)
def read(path):
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    crs = ((data.get("crs") or {}).get("properties") or {}).get("name", "")
    if crs and "CRS84" not in crs:
        raise SystemExit(f"{path.name} is in {crs}, not longitude and latitude")
    return data["features"]


def parts(geom, kind):
    """The coordinate lists of a geometry: rings of a polygon, lines of a line."""
    t, c = geom["type"], geom["coordinates"]
    if kind == "point":
        return [[c]] if t == "Point" else [[q] for q in c] if t == "MultiPoint" else []
    if kind == "line":
        return [c] if t == "LineString" else c if t == "MultiLineString" else []
    return c if t == "Polygon" else [ring for poly in c for ring in poly] if t == "MultiPolygon" else []


def value(v):
    if isinstance(v, str):
        v = " ".join(v.split())
    return None if v in ("", "None") else v


def build_layer(proj, layer, reg):
    if layer.source.startswith("live:"):
        entry = reg["live"][layer.source[5:]]
        path = sources.LIVE_DIR / f"{layer.source[5:]}.geojson"
        digest = common.sha256_file(path)
        if digest != entry["sha256"]:
            raise SystemExit(f"{path.name} differs from data/newton/sources.json. Run python -m newton_streets.fetch.")
        origin = dict(url=entry["url"], edition=entry["retrieved"][:10])
    else:
        path = sources.CITY_DIR / layer.source
        digest = common.sha256_file(path)
        origin = dict(url=f"{sources.CITY_REPO}/blob/{sources.CITY_COMMIT}/{layer.source.replace(' ', '%20').replace('&', '%26')}",
                      edition=sources.CITY_COMMIT_DATE)
    feats = []
    for n, f in enumerate(read(path), 1):
        p = f["properties"]
        if not f["geometry"] or (layer.keep and not layer.keep(p)):
            continue
        g = [flat for flat in (proj.flat([tuple(q[:2]) for q in part]) for part in parts(f["geometry"], layer.kind))
             if len(flat) >= dict(polygon=6, line=4, point=2)[layer.kind]]
        if not g:
            continue
        props = {out: value(p.get(name)) for name, out in layer.fields.items()}
        feats.append(dict(id=p.get("OBJECTID") or n, p={**{k: v for k, v in props.items() if v is not None}, **layer.const},
                          g=g))
    out = common.write_gz(CITY_OUT / f"{layer.key}.json.gz", common.header(
        layer=layer.key, group=layer.group, label=layer.label, kind=layer.kind, credit=CITY_CREDIT,
        notice=CITY_NOTICE, terms=CITY_TERMS, **origin, source_sha256=digest, count=len(feats), features=feats))
    return dict(key=layer.key, group=layer.group, label=layer.label, kind=layer.kind, file=out.name, **origin,
                source_sha256=digest, count=len(feats), sha256=common.sha256_file(out), bytes=out.stat().st_size)


def build():
    reg, proj, layers = sources.register(), common.Projector(), []
    for layer in sources.CITY_LAYERS:
        layers.append(build_layer(proj, layer, reg))
        print(f"{layer.key:<19}{layers[-1]['count']:>7} features {layers[-1]['bytes']:>9} bytes", flush=True)
    common.write_json(CITY_OUT / "manifest.json", common.header(
        publisher="City of Newton", credit=CITY_CREDIT, notice=CITY_NOTICE, terms=CITY_TERMS, layers=layers))


if __name__ == "__main__":
    build()
