"""Build data/newton/walk/fronts/fronts.json.gz: the assessor record each Newton structure is drawn from.

    python -m newton_walk.fronts           # write data/newton/walk/fronts/fronts.json.gz
    python -m newton_walk.fronts --check   # rebuild in memory and compare byte for byte

Standard library only. Reads six committed tables:
  data/newton/footprints.csv               MassGIS structures, one row each (source_row)
  data/newton/building-parcel-overlaps.csv the parcel each structure overlaps most (rank 1)
  data/newton/parcels.csv                  MassGIS Level 3 parcels with the assessor style, storeys,
                                            year built, units and use code joined per parcel
  data/newton/assessor.csv                 the same fields per unit, for parcels with several records
  data/newton/lidar-parts.csv              the outlines drawn in parts, and the lot of each part
  data/newton/building-cards.csv           walls, roof, roofing and foundation from the City's property record
                                            cards, and the storeys where parcels.csv has none (newton_walk/cards.py)

For each structure the file gives its primary parcel (the rank 1 overlap), whether it is the largest
structure on that parcel, and the share of its footprint inside it. For each parcel that holds a
structure it gives the LOC_ID, use code, assessor style, storeys, year built, units and the front
class the Walk draws it with. Where a card names the walls, the Walk draws that material. Its colors, windows,
doors and shopfronts, and the walls of a building no card names, are illustration, chosen from these fields (FRONTS below).
A parcel describes a lot, not a wing, so only the largest structure on a lot takes its storeys.
An outline over several lots is several attached buildings, each with its own lot (newton_walk/attached.py).
`floors` is not a record: it is the lot's finished floor area over the ground its buildings cover.
No owner, sale or personal field is read or written.
"""
import argparse
import csv
import gzip
import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from newton_walk import attached, cards  # noqa: E402

OUT = ROOT / "data/newton/walk/fronts/fronts.json.gz"
SOURCES = ("data/newton/footprints.csv", "data/newton/building-parcel-overlaps.csv", "data/newton/parcels.csv",
           "data/newton/assessor.csv", "data/newton/lidar-parts.csv", "data/newton/building-cards.csv")
SCHEMA = 1

# How the Walk draws a parcel's main structure. Illustration chosen from the assessor use code and style.
# shop: a retail, restaurant, bank or mixed-use record, the only class that may get a shopfront.
FRONTS = ("house", "threedecker", "apartment", "shop", "office", "industrial", "civic", "outbuilding", "other")
SHOP_STYLES = {"Store", "Restaurant", "Retail Good", "Retail Exc", "Retail Condo", "Branch Bank", "Supermarket",
               "Department Str", "Commercial", "Res Style Comm", "Mixed Use", "FF Regional", "Funeral Home"}
OFFICE_STYLES = {"Office Bldg", "Office Good", "Profess. Bldg", "Condo Office", "Office/Warehs", "R & D"}
INDUSTRIAL_STYLES = {"Warehouse", "Light Indust", "Service Shop", "Self Storage", "Auto Sales Rpr", "Gas Station",
                     "Garage/Office", "Parking Garage", "Telephone Bldg"}
APARTMENT_STYLES = {"Apartments", "High Rise Apt", "Dormitory", "Hotel", "Nursing SNF", "Nursing ALF",
                    "Rest Homes"}
CIVIC_STYLES = {"Religious", "School", "School/College", "Clubs/Lodges", "Library", "Fire Station", "City/Town Hall",
                "Other Municip", "Auditorium", "Gym", "Hospital", "Theaters Encl.", "Tennis Club", "Country Club",
                "Health Club", "Day Care Center", "NNHS"}   # NNHS is Newton North High School
HOUSE_STYLES = {"Colonial", "Two Family", "Victorian", "Old Style", "Cape Cod", "Ranch", "Tudor", "End Townhouse",
                "Townhouse", "Split-Level", "Family Duplex", "Modern/Contemp", "Raised Ranch", "Bungalow"}


def front_class(use_code, style, units=0, stories=0, area=0):
    """The front class for a parcel's main structure, from its assessor style, then its use code."""
    u = use_code or ""
    if style == "Outbuildings":
        if area < 1500:
            return "outbuilding"
        style = ""                      # the record is a shed or garage; the building is something else
        if stories >= 3:
            return "apartment"
    if style == "Three Family":
        return "threedecker"
    if style in HOUSE_STYLES and area < 7000:       # also a house a college, church or the City owns
        return "house"
    if style in HOUSE_STYLES:                       # one record standing for a campus or a large block
        return "civic" if u[:1] == "9" else "apartment"
    if style == "Condominium" or u[:3] == "102":
        return "apartment" if units > 4 or area > 7000 else "house"
    if style in APARTMENT_STYLES or u[:3] in ("111", "112", "113", "125", "126"):
        return "apartment"
    if style in SHOP_STYLES or u == "3410" or u[:3] in ("031", "321", "322", "323", "324", "325", "326"):
        return "shop"
    if u[:1] == "9" and style in OFFICE_STYLES:
        return "civic"
    if style in OFFICE_STYLES or u[:2] == "34":
        return "office"
    if style in INDUSTRIAL_STYLES or u[:1] == "4" or u[:2] in ("31", "33"):
        return "industrial"
    if style in CIVIC_STYLES or u[:1] == "9" or u[:2] in ("30", "35", "36", "37", "38"):
        return "civic"
    if u[:1] == "1" or u[:2] == "01":
        return "house"
    return "other"


# Records that describe a lot, a mast or a shed rather than the main building on a parcel.
NOT_THE_BUILDING = {"Vacant Land", "Outbuildings"}


def shared(rows):
    """One description for a parcel with several assessor records.

    Condominiums: the most common style and use, the tallest unit's storeys, the earliest year and the number
    of units. Anything else, such as City Hall and the phone masts on it: the record with the most building area."""
    def common(key):
        values = Counter(r[key] for r in rows if r[key])
        return values.most_common(1)[0][0] if values else ""
    real = [r for r in rows if r["style"] not in NOT_THE_BUILDING and "tower" not in r["use_desc"].lower()] or rows
    condos = [r for r in real if r["use_code"][:3] == "102" or r["style"] in ("Condominium", "Condo Office", "Retail Condo")]
    if 2 * len(condos) >= len(real):
        rows = real
        years = [num(r["year_built"], int) for r in rows if num(r["year_built"], int) > 1600]
        return dict(use_code=common("use_code"), style=common("style"), use_desc=common("use_desc"),
                    stories=max(num(r["stories"]) for r in rows), year_built=min(years, default=0), units=len(rows),
                    site_addr=re.sub(r"\s*(?:UNIT|#)\s*\S+$", "", common("site_addr")))
    main = max(real, key=lambda r: (num(r["bld_area"]), num(r["res_area"]), num(r["stories"])))
    return {k: main[k] for k in ("use_code", "style", "use_desc", "stories", "year_built", "units", "site_addr")}


def read_csv(rel):
    with open(ROOT / rel, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def num(s, cast=float):
    try:
        return cast(s)
    except (TypeError, ValueError):
        return 0


def assemble():
    """The file as bytes."""
    foot = read_csv(SOURCES[0])
    overlaps = [r for r in read_csv(SOURCES[1]) if r["rank"] == "1"]
    parcels = {r["source_row"]: r for r in read_csv(SOURCES[2])}
    units = defaultdict(list)
    for r in read_csv(SOURCES[3]):
        units[r["loc_id"]].append(r)
    for p in parcels.values():
        if int(p["assessor_rows"]) > 1:
            p.update(shared(units[p["loc_id"]]))
    snapshot = foot[0]["snapshot"]
    assert len(overlaps) == len(foot), "every structure has one rank 1 parcel"
    assert {r["snapshot"] for r in foot + overlaps} | {r["snapshot"] for r in parcels.values()} == {snapshot}

    # The largest structure on each parcel takes the parcel's storeys.
    largest = {}
    for r in overlaps:
        p, a = r["parcel_source_row"], float(r["intersection_sqft"])
        if p not in largest or a > largest[p][0]:
            largest[p] = (a, r["source_row"])

    # Floors by area: finished floor area over the ground the lot's buildings cover. The storeys field of a shop or
    # office is often a bare 1 (93-105 Union Street: 1 storey, 3.2 floors of space), so the Walk checks it with this.
    covered = defaultdict(float)
    for r in read_csv(SOURCES[1]):
        covered[r["parcel_source_row"]] += float(r["intersection_sqft"])

    def floors(lot, p):
        space = sum(num(u["res_area"]) for u in units[p["loc_id"]]) if units[p["loc_id"]] else num(p["res_area"])
        return round(space / covered[lot], 1) if covered[lot] > 100 else 0

    # An attached building is the largest structure on its own lot, whichever lot its outline overlaps most.
    cut = attached.parts()
    whole = {str(lot): str(row) for row, held in attached.lots().items() for lot in held}
    for r in read_csv(SOURCES[1]):
        if whole.get(r["parcel_source_row"]) == r["source_row"]:
            largest[r["parcel_source_row"]] = (float(r["intersection_sqft"]), r["source_row"])
    styles, uses, index = [], [], {}
    parcel_rows, structures = [], []

    def idx(table, value):
        if value not in table:
            table.append(value)
        return table.index(value)

    held_cards, card_rows = cards.cards(), []

    def card(p):
        """The lot's walls, roof, roofing and foundation, each the most common word on its accounts' cards, and its storeys."""
        held = [c for u in units[p["loc_id"]] or [p] if (c := held_cards.get(u["prop_id"]))]
        words = []
        for field in ("walls", "roof", "roofing", "foundation"):
            named = Counter(c[field] for c in held if c[field])
            words.append(named.most_common(1)[0][0] if named else "")
        return (idx(card_rows, words) if any(words) else -1), max((num(c["stories"]) for c in held), default=0)

    joined = []
    for r in sorted(overlaps, key=lambda r: int(r["source_row"])):
        if parcels[r["parcel_source_row"]]["loc_id"] != r["loc_id"]:
            raise SystemExit(f"FAIL overlap row {r['source_row']} names {r['loc_id']}, parcels.csv has another lot")
        held = cut.get(int(r["source_row"]))
        joined += [r] if not held else [dict(p, footprint_share_pct=100, whole=r["source_row"]) for p in held]
    for r in joined:
        p = parcels[r["parcel_source_row"]]
        if r["parcel_source_row"] not in index:
            index[r["parcel_source_row"]] = len(parcel_rows)
            year = num(p["year_built"], int)
            made, storeys = card(p)
            parcel_rows.append([p["loc_id"], p["use_code"], idx(styles, p["style"]), num(p["stories"]) or storeys,
                                year if 1600 < year < 2100 else 0, num(p["units"], int),
                                FRONTS.index(front_class(p["use_code"], p["style"], num(p["units"], int), num(p["stories"]),
                                                         largest[r["parcel_source_row"]][0])), idx(uses, p["use_desc"]),
                                " ".join(p["site_addr"].split()), floors(r["parcel_source_row"], p), made])
        main = largest[r["parcel_source_row"]][1] == r.get("whole", r["source_row"])
        structures.append([int(r["source_row"]), index[r["parcel_source_row"]], int(main),
                           round(float(r["footprint_share_pct"])), int(r.get("stepped", 0))])

    def ref(rel):
        data = (ROOT / rel).read_bytes()
        return dict(path=rel, sha256=hashlib.sha256(data).hexdigest(), bytes=len(data))

    doc = dict(
        schema=SCHEMA, snapshot=snapshot,
        about="Assessor fields per MassGIS structure, joined through its rank 1 parcel overlap. A card holds the walls, "
              "roof, roofing and foundation the City's property record cards give the lot's main building. Colors, "
              "windows, doors and shopfronts, and the walls of a building with no card, are illustration. Only the "
              "largest structure on a parcel (main = 1) takes the parcel's storeys and card.",
        sources=[ref(s) for s in SOURCES],
        fronts=list(FRONTS), styles=styles, uses=uses,
        parcel_fields=["loc_id", "use_code", "style", "stories", "year_built", "units", "front", "use", "site_addr", "floors", "card"],
        card_fields=["walls", "roof", "roofing", "foundation"], cards=card_rows,
        parcels=parcel_rows,
        structure_fields=["source_row", "parcel", "main", "footprint_share_pct", "stepped: one level of a building of several"],
        structures=structures,
    )
    raw = json.dumps(doc, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()
    return gzip.compress(raw, compresslevel=9, mtime=0)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true", help="rebuild in memory and compare")
    args = parser.parse_args(argv)
    data = assemble()
    rel = OUT.relative_to(ROOT).as_posix()
    if args.check:
        if not OUT.is_file() or OUT.read_bytes() != data:
            raise SystemExit(f"FAIL {rel} differs from a rebuild; run python -m newton_walk.fronts")
        doc = json.loads(gzip.decompress(data))
        print(f"{rel} matches a rebuild: {len(doc['structures'])} structures, {len(doc['parcels'])} parcels")
        return 0
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(data)
    print(f"{rel} {len(data):,} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
