"""Newton street data: OpenStreetMap streets, sidewalks and parks, and the City of Newton GIS set.

Two source sets are built into two folders and never mixed, because their terms differ:

    data/newton/osm/     OpenStreetMap, ODbL. Streets, sidewalks, crossings, signals, parks, places.
    data/newton/city/    City of Newton open GIS data. Parks and open space, water, parking lots and
                         stripes, trails, fields, street pavement edges, centerlines, villages, zoning.

    python -m newton_streets.fetch               # download the OpenStreetMap extract and live City layers
    python -m newton_streets.build               # every output below, in order
    python -m newton_streets.osm                 # OpenStreetMap set and the places list
    python -m newton_streets.city                # City set
    python -m newton_streets.check               # recount every output; standard library only
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OSM_OUT = ROOT / "data" / "newton" / "osm"
CITY_OUT = ROOT / "data" / "newton" / "city"
PAGE = ROOT / "newton" / "streets"

OSM_ATTRIBUTION = "(c) OpenStreetMap contributors"
OSM_NOTICE = ("Map data (c) OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0. "
              "https://www.openstreetmap.org/copyright")
CITY_CREDIT = "City of Newton, Massachusetts, GIS"
CITY_NOTICE = "City of Newton open GIS data, provided by the City without warranty"
CITY_TERMS = ("Published by the City of Newton as open GIS data (github.com/NewtonMAGIS/GISData and "
              "gisweb.newtonma.gov), subject to the Massachusetts public records law and provided without "
              "warranty of any kind. No other license is stated.")
