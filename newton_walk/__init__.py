"""The Newton Walk: a street-level 3D view of Newton.

    python -m newton_walk.build    # tiles and manifest, then every other Walk data file
    python -m newton_walk.check    # standard library only: files, checksums and counts
    node newton/walk/bundle.mjs    # bundle newton/walk/src/ into newton/walk/app.js

data/newton/walk/ holds MassGIS outlines and parcels cut into tiles, building heights and tree crowns
from USGS LiDAR, and small files made from the assessor table. The viewer reads every other layer from
the folder that owns it, and the manifest names each of those files with its SHA-256.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data/newton/walk"
TILE_FT = 1000
SCHEMA = 1
from newton_streets import CITY_NOTICE  # noqa: E402,F401
OSM_ATTRIBUTION = "(c) OpenStreetMap contributors"

# Layers the view reads from other folders. Each is (key, path, source, what it draws).
OSM_LAYERS = ("streets", "sidewalks", "paths", "crossings", "signals", "parks", "water", "pools", "sand", "boundary")
CITY_LAYERS = ("parks-rec", "open-space", "recreation", "cemeteries", "ponds", "charles-river", "streams",
               "trails", "parking-lots", "asphalt-paint", "pavement-edges", "poles")
LAYERS = ("terrain.json", "service-shapes.json", "bus-routes.json")
