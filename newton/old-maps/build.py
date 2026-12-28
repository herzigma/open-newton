"""Build newton/old-maps/buildings.json.gz: today's building outlines, to lay over the old maps.

    python newton/old-maps/build.py

Outer rings of the MassGIS structures in the committed Walk tiles, whole feet of precision, sheds left out.
Standard library only.
"""
import gzip
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TILES = ROOT / "data/newton/walk/tiles"
OUT = Path(__file__).with_name("buildings.json.gz")


def area(r):
    return abs(sum(r[i - 2] * r[i + 1] - r[i] * r[i - 1] for i in range(0, len(r), 2))) / 200


rings = []
for path in sorted(TILES.glob("*.json.gz")):
    for b in json.loads(gzip.decompress(path.read_bytes()))["b"]:
        rings += [[round(v / 10) * 10 for v in poly[0]] for poly in b[5] if area(poly[0]) > 300]
OUT.write_bytes(gzip.compress(json.dumps(dict(source="MassGIS Building Structures (2-D), May 2026", rings=rings),
                                         separators=(",", ":")).encode(), 9, mtime=0))
print(OUT.name, len(rings), "outlines", OUT.stat().st_size, "bytes")
