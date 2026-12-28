"""City profiles. Each city keeps its values in cities/<name>.py and shared scripts read them here.

    from cities import load
    city = load("newton")

A profile module defines one PROFILE of type Profile. Shared scripts must not hold a city's
URLs, layer names, expected counts, checksums or map origin. See cities/README.md.
"""
from __future__ import annotations

from dataclasses import dataclass
import importlib
from pathlib import Path
import sys

DEFAULT = "newton"
HERE = Path(__file__).resolve().parent

# Text that a shapefile .prj must contain for each coordinate system a profile may name.
# Add a system only after checking a real .prj from that publisher.
PRJ_MARKERS = {
    "EPSG:2249": ("NAD_1983_StatePlane_Massachusetts_Mainland_FIPS_2001_Feet", 'UNIT["Foot_US",0.3048006096'),
}


@dataclass(frozen=True)
class Layer:
    """One published dataset, pinned to the edition the snapshot was built from."""
    name: str                       # the publisher's layer name
    sha256: str                     # digest of the selected archive members, see the script for the method
    crs: str = "EPSG:2249"          # coordinate system of the published geometry
    date: str | None = None         # publisher's last-modified date for this edition
    rows: int | None = None         # expected row count
    metadata: str | None = None     # dictionary or metadata page
    download: str | None = None     # archive URL
    title: str | None = None        # plain name used in source registers
    slim_sha256: str | None = None  # digest of an accepted attribute-trimmed copy, if any


@dataclass(frozen=True)
class Grid:
    """The local drawing grid. Every output coordinate is relative to origin, in unit."""
    crs: str                  # e.g. "EPSG:2249"
    unit: str                 # e.g. "US survey foot"
    origin: tuple[int, int]   # east, north of the local origin in crs units


@dataclass(frozen=True)
class Terrain:
    """The ground grid layers/terrain.py requests from the USGS 3DEP image service."""
    project: str                    # lidar project name the request is pinned to
    acquired: tuple[str, str]       # first and last flight dates of that project
    raster: dict                    # west, north, step, cols, rows of the requested raster, local feet
    grid: dict                      # west, north, step, cols, rows of the shipped grid, local feet
    pit_ft: float                   # ground below this is treated as an open excavation


@dataclass(frozen=True)
class Boundary:
    """The city boundary file the transit layers clip to."""
    url: str
    commit: str          # last commit to that file when checked
    commit_date: str
    publisher: str
    license: str


@dataclass(frozen=True)
class Transit:
    """What the MBTA layers keep for this city."""
    municipality: str            # stops.txt municipality value of stops in the city
    rail_routes: tuple[str, ...] # GTFS route ids drawn by layers.shapes, in display order
    boundary: Boundary


@dataclass(frozen=True)
class Archive:
    """A zip file a publisher serves whole. A build checks the digest of the file itself."""
    url: str
    sha256: str          # SHA-256 of the archive file as downloaded
    path: str            # local copy, relative to the repository root, kept out of git
    retrieved: str       # UTC time of the checked download
    modified: str        # publisher's Last-Modified for this edition
    title: str


@dataclass(frozen=True)
class Town:
    """A Massachusetts town built from MassGIS statewide layers: Level 3 parcels and Building Structures."""
    town_id: int                 # MassGIS town id
    snapshot: str                # snapshot id every output row names
    out: str                     # output folder, relative to the repository root
    page: str                    # self-contained atlas page, relative to the repository root
    parcel_archive: Archive
    parcels: Layer               # tax parcel polygons in parcel_archive; sha256 of the .shp member
    assessor: Layer              # assessor table in parcel_archive; sha256 of the .dbf member
    use_codes: Layer             # use code lookup table in parcel_archive; sha256 of the .dbf member
    fiscal_year: int
    structure_archive: Archive
    structures: Layer            # structure polygons; sha256 of the .shp member; rows in the whole extract
    town_rows: int               # extract rows whose TOWN_ID is town_id
    hosted: str                  # the publisher's feature layer for the structures, used by the reprojection test
    boundary_archive: Archive
    boundary: Layer              # municipal polygons; sha256 of the .shp member
    parcel_credit: str
    structure_credit: str
    boundary_credit: str
    lidar_heights: str | None = None   # table written by newton/lidar_heights.py, joined by massgis/heights.py


@dataclass(frozen=True)
class Profile:
    name: str
    title: str
    grid: Grid
    town: Town | None = None             # MassGIS town layers
    terrain: Terrain | None = None
    transit: Transit | None = None


def available():
    """Names of every city with a profile module."""
    return sorted(p.stem for p in HERE.glob("*.py") if p.stem != "__init__" and not p.stem.startswith("_"))


def load(name=DEFAULT, only=None):
    """Return the named city's Profile. Stop with the list of cities when there is none.

    only names the cities a script has values for. A script that still holds one city's
    values passes only=("newton",) so another city stops before anything is written."""
    names = available()
    if name not in names:
        raise SystemExit(f"Unknown city {name!r}. Available cities: {', '.join(names)}.")
    if only is not None and name not in only:
        raise SystemExit(f"This command has values for {', '.join(only)} only, not {name!r}.")
    profile = importlib.import_module(f"cities.{name}").PROFILE
    if not isinstance(profile, Profile) or profile.name != name:
        raise SystemExit(f"cities/{name}.py must define PROFILE = Profile(name={name!r}, ...)")
    return profile


def check_argv(only=None, argv=None):
    """Stop on an unknown --city before a script loads numpy, pyshp or Shapely.

    Scripts call this under if __name__ == "__main__" ahead of their heavy imports, so the
    city error does not depend on the build dependencies. argparse reads --city again later."""
    argv = sys.argv[1:] if argv is None else argv
    for i, arg in enumerate(argv):
        if arg == "--city" and i + 1 < len(argv):
            load(argv[i + 1], only)
        elif arg.startswith("--city="):
            load(arg.split("=", 1)[1], only)


def prj_markers(crs):
    """The .prj text expected for a coordinate system, or a clear error."""
    try:
        return PRJ_MARKERS[crs]
    except KeyError:
        raise SystemExit(f"No .prj check is recorded for {crs}. Add one to cities/__init__.py after checking a real file.") from None


def add_argument(parser):
    """Add --city to an argparse parser, defaulting to Newton."""
    parser.add_argument("--city", default=DEFAULT, metavar="NAME",
                        help=f"City profile under cities/ (default {DEFAULT}; available: {', '.join(available())})")
    return parser
