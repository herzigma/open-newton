"""The registered inputs of the street data. Values read from the files on 2026-12-28 UTC.

data/newton/sources.json, written by newton_streets.fetch, holds the digest, timestamp and count of the
OpenStreetMap extract and of each live City layer. The City's GitHub files are pinned by commit.
"""
import json
from dataclasses import dataclass, field

from newton_streets import ROOT

REGISTER = ROOT / "data/newton/sources.json"

# ---------- OpenStreetMap ----------
OSM_SOURCE_ID = "osm-newton-overpass"
OSM_RAW = ROOT / "sources/newton/streets/newton-osm-raw.json"
OSM_QUERY = "newton_streets/newton.overpassql"
OSM_BOUNDARY_RELATION = 1942017         # Newton, admin_level 8
# The streets in the box around Newton: what lies past the city line, for the far ends of its bridges.
BEYOND_RAW = ROOT / "sources/newton/streets/beyond-osm-raw.json"
BEYOND_QUERY = "newton_streets/beyond.overpassql"

# ---------- City of Newton GIS ----------
CITY_REPO = "https://github.com/NewtonMAGIS/GISData"
CITY_COMMIT = "67e95367756d3b3808d0f91529f27f9aa57f42de"
CITY_COMMIT_DATE = "2026-12-03"
CITY_DIR = ROOT / "sources/newton/city-gis"
LIVE_DIR = ROOT / "sources/newton/city-live"
LIVE_SERVER = "https://gisweb.newtonma.gov/server/rest/services/"

# ---------- MassDOT Road Inventory ----------
# The width of the sidewalk on each side of every public road. Newton is town 207.
STATE_SERVER = "https://gis.massdot.state.ma.us/arcgis/rest/services/Roads/RoadInventory/MapServer/0"
STATE_WHERE = "City=207"
STATE_FIELDS = "St_Name,Facility,Lt_Sidewlk,Rt_Sidewlk"
STATE_ROADS = ROOT / "sources/newton/streets/massdot-roads.json"
# The 2024 Traffic Inventory: vehicles a day on every road (AADT), and the share of them in the busiest hour (K) and in
# the busier direction then (D).
TRAFFIC_SERVER = "https://gis.massdot.state.ma.us/arcgis/rest/services/Roads/TrafficInventoryYearEnd/MapServer/1"
TRAFFIC_FIELDS = "St_Name,Route_System,Route_Direction,Facility,F_F_Class,Num_Lanes,AADT,AADT_Year,AADT_Deriv,K_Factor,D_Factor,Av_Pct_SUT,Av_Pct_CT"
TRAFFIC = ROOT / "sources/newton/streets/massdot-traffic.json"
# Sidewalk shapes MassDOT traced from aerial photos by machine, in the box around Newton (EPSG 2249).
TRACED_SERVER = "https://gis.massdot.state.ma.us/arcgis/rest/services/Multimodal/Sidewalk_Polygons_Full_State_Coverage/FeatureServer/0"
TRACED_BOX = "721500,2932500,750500,2960000"
TRACED = ROOT / "sources/newton/streets/massdot-sidewalks.json"

# ---------- bridge inventories ----------
# What each bridge is built of, from MassDOT's inspection records, and its spans, from the National Bridge Inventory
# (Federal Highway Administration). The federal structure number holds the state's bridge number.
BRIDGE_SERVER = "https://gis.massdot.state.ma.us/arcgis/rest/services/Roads/Bridges/FeatureServer/0"
BRIDGE_BOX = "717000,2927000,750500,2961000"
BRIDGE_FIELDS = "bridgeIdentificationNumber,structureCategory,structureType,structureMaterial,facilityCarried,featureIntersected,yearBuilt,yearReconstructed,underClearanceM"
BRIDGES = ROOT / "sources/newton/bridges/massdot-bridges.json"
NBI_URL = "https://www.fhwa.dot.gov/bridge/nbi/2025/delimited/MA25.txt"
NBI = ROOT / "sources/newton/bridges/MA25.txt"


@dataclass(frozen=True)
class CityLayer:
    key: str        # output file name, data/newton/city/<key>.json.gz
    group: str      # how the page groups it
    label: str      # plain words for the legend
    kind: str       # polygon, line or point
    source: str     # a path in the City repository, or "live:<key in LIVE>"
    fields: dict = field(default_factory=dict)  # published field -> output name. Nothing else is copied.
    keep: object = None      # function of the published properties
    const: dict = field(default_factory=dict)   # added to every feature


# Layers the City serves but does not put on GitHub, on its own map server or on ArcGIS Online. Only these fields are
# requested: the trails layer also names the staff who drew each line, which is never downloaded.
CITY_ONLINE = "https://services2.arcgis.com/tzEm6xoZwL8UEMn8/arcgis/rest/services/"
LIVE = {
    "fields": ("Basemap4Esri/MapServer/12", "Name,Surface,Sport"),
    "trails": ("TrailMaps/MapServer/2", "Name,Type,Site,SurfaceType,Accessible"),
    "bikeways": ("Data/MapServer/22", "Name,Status,FacilityType"),
    "village-overlay": ("Data/MapServer/23", "Zone,Name"),
    "zoning-live": ("Data/MapServer/24", "Zoning,POLY_TYPE,LastEdit"),
    "buildings": ("Data/MapServer/46", "Name,Type,Source,Update_Date,Update_Type"),
    "drains": ("311/MapServer/0", "OBJECTID"),
    "street-lights": ("311/MapServer/1", "LightType"),
    "crosswalks": ("SchoolBusStops/MapServer/3", "Type_"),
    "crossing-guards": ("SchoolBusStops/MapServer/2", "School"),
    "fences": ("Basemap4Esri/MapServer/5", "Post,Post2,Post3,Rail,Rail2,Rail3," + ",".join(f"Type{i}" for i in range(1, 19))),
    "docks": ("Basemap4Esri/MapServer/10", "NAME"),
    "trail-points": ("TrailMaps/MapServer/74", "NAME,TYPE,Rotation"),
    "trail-lines": ("TrailMaps/MapServer/33", "Type,Name"),
    "signal-boxes": ("TrafficSignalBoxes/MapServer/1", "Intersection,Type,Year,Status,ShortText"),
    "sidewalk-survey": (CITY_ONLINE + "NewtonSidewalks_07142023/FeatureServer/0", "condition,sdwlk_mat,grass_strp"),
    "posted-speed": (CITY_ONLINE + "Posted_Speed/FeatureServer/0", "KAI_Speed"),
    "murals": (CITY_ONLINE + "Murals2026/FeatureServer/0", "Name,Artist,Address,Location_or_Village,Year"),
}

OPEN = "Open Space/OpenSpace.geojson"
OPEN_FIELDS = {"Name": "NAME", "OS_Type": "TYPE", "Pub_Access": "ACCESS"}


def _os(*types):
    return lambda p: p["OS_Type"] in types


CITY_LAYERS = (
    CityLayer("parks-rec", "parks", "Parks and school grounds", "polygon", OPEN, OPEN_FIELDS,
              _os("PARKS", "SCHOOL", "GOLF")),
    CityLayer("open-space", "parks", "Conservation land, reservations, aqueducts and medians", "polygon", OPEN,
              OPEN_FIELDS, _os("CON COMM", "DCR", "AQUEDUCT", "MEDIAN", "VACANT", "EXEMPT")),
    CityLayer("cemeteries", "parks", "Cemeteries", "polygon", OPEN, OPEN_FIELDS, _os("CEM")),
    CityLayer("recreation", "parks", "Sports fields and courts", "polygon", "live:fields",
              {"Name": "NAME", "Surface": "SURFACE", "Sport": "SPORT"}),
    CityLayer("trails", "trails", "Trails", "line", "live:trails",
              {"Name": "NAME", "Type": "TYPE", "Site": "SITE", "SurfaceType": "SURFACE", "Accessible": "ACCESSIBLE"}),
    CityLayer("bikeways", "bike", "Bicycle network", "line", "live:bikeways",
              {"Name": "NAME", "Status": "STATUS", "FacilityType": "TYPE"}),
    CityLayer("ponds", "water", "Ponds and lakes", "polygon", "Surface Waters/SurfaceWater.geojson",
              {"NAME": "NAME"}, lambda p: p["DISPLAY"] in (1, 2) and (p["NAME"] or "").strip() != "Charles River"),
    CityLayer("charles-river", "water", "Charles River", "polygon", "Surface Waters/SurfaceWater.geojson",
              {"NAME": "NAME"}, lambda p: (p["NAME"] or "").strip() == "Charles River"),
    CityLayer("streams", "water", "Brooks", "line", "Streams/Streams.geojson",
              {"NAME": "NAME", "TYPE": "TYPE", "Flow": "FLOW"}),
    CityLayer("parking-lots", "parking", "Mapped parking lots", "polygon", "Parking Lots/ParkingLots.geojson",
              {"Name": "NAME", "Type": "TYPE", "NumSpaces": "SPACES"}),
    CityLayer("asphalt-paint", "parking", "Parking lot stripes", "line", "Parking Lots/ParkingLines.geojson",
              const={"Type": "PARKING"}),
    CityLayer("parking-spaces", "parking", "Metered and reserved parking spaces", "point", "Parking Spaces/ParkingSpaces.geojson",
              {"Location": "LOCATION", "LocType": "KIND", "HourLimit": "HOURS", "Permit": "PERMIT"},
              lambda p: p["LocType"] in ("Street", "Lot", "Park Entrance")),
    CityLayer("hydrants", "streets", "Fire hydrants", "point", "Fire Hydrants/FireHydrants.geojson"),
    CityLayer("traffic-signs", "streets", "Stop and yield signs", "point", "Traffic Signs & Signals/TrafficSigns.geojson",
              {"Intersecti": "NAME", "Sign": "SIGN"}),
    CityLayer("traffic-signals", "streets", "Traffic signals and beacons", "point",
              "Traffic Signs & Signals/TrafficSignals.geojson", {"Intersection": "NAME", "Type": "TYPE"}),
    CityLayer("facilities", "places", "City buildings", "point", "City Facilities/CityFacilities.geojson",
              {"Name": "NAME", "Type": "TYPE"}),
    CityLayer("schools", "places", "Schools", "point", "Schools/Schools.geojson",
              {"NAME": "NAME", "Type": "TYPE", "ADDRESS": "ADDRESS"}),
    CityLayer("poles", "poles", "Utility poles and streetlights", "point", "Utility Poles/UtilityPoles.geojson",
              {"POINT_SUBT": "TYPE", "LUMENSIZE": "LUMENS"}, lambda p: p["POINT_SUBT"] in ("P", "RP", "SL", "HS")),
    CityLayer("pavement-edges", "pavement", "Street pavement edges", "line",
              "Streets/StreetsPavementEdge.geojson", {"NAME": "NAME", "PkngReg": "PARKING"}),
    CityLayer("road-centerlines", "centerlines", "Street centerlines", "line",
              "Streets/StreetCenterLines.geojson", {"NAME": "NAME", "TYPE": "TYPE", "ONEWAY": "ONEWAY"}),
    CityLayer("villages", "places", "Village labels", "point", "Villages/Villages.geojson", {"NAME": "NAME"}),
    CityLayer("historic-districts", "places", "Historic districts", "polygon",
              "Historic Districts/HistoricDistricts.geojson", {"Name": "NAME", "Type": "TYPE"},
              lambda p: True),
    CityLayer("zoning", "zoning", "Zoning districts", "polygon", "live:zoning-live",
              {"Zoning": "ZONE", "POLY_TYPE": "POLY"}),
    CityLayer("village-overlay", "zoning", "Village Center Overlay District", "polygon", "live:village-overlay",
              {"Zone": "ZONE", "Name": "NAME"}),
)


def register():
    if not REGISTER.is_file():
        raise SystemExit("Missing data/newton/sources.json. Run python -m newton_streets.fetch.")
    return json.loads(REGISTER.read_text(encoding="utf-8"))
