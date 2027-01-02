"""Build data/newton/walk/places.json.gz: the names the Walk's search box knows, beyond streets and addresses.

    python -m newton_walk.places --fetch    # download Overture's places for the box round Newton (needs duckdb)
    python -m newton_walk.places            # write the file (needs the build libraries)
    python -m newton_walk.places --check    # check the committed file; standard library only

Names come from OpenStreetMap, the City's lists of its buildings and schools, the courts and playgrounds of
newton_walk/play.py, and Overture Maps, which gathers what businesses, Meta, Microsoft and Foursquare publish. Overture
lists far more shops, and many things that are not a place to go to: companies registered at somebody's house, home
offices, agents and therapists under their own names. Kept is what the public walks into, on a lot that is not a house, and
never a name that reads as a person's (newton_walk/signs.py).

places  [name, kind, east, north, rank]: tenths of a foot; of two that match a search as well, the one of lower rank is first.
"""
import argparse
import json
import math
import re
from collections import Counter

from newton_streets import OSM_ATTRIBUTION, OSM_NOTICE, OSM_OUT, CITY_OUT, CITY_NOTICE, ROOT, common
from newton_walk import OUT, SCHEMA
from newton_walk.signs import GIVEN, TRADE, personal

FILE, RAW = OUT / "places.json.gz", ROOT / "sources/newton/places/overture.json"
RELEASE = "2026-12-16.0"
BOX = (-71.275, 42.280, -71.150, 42.372)
# Overture's branches of business that people visit; of services and health, only these twigs.
OPEN_TO_ALL = {"food_and_drink", "shopping", "lifestyle_services", "sports_and_recreation", "cultural_and_historic", "arts_and_entertainment",
               "education", "community_and_government", "travel_and_transportation", "lodging"}
TWIGS = {"bank_or_credit_union", "laundry_service", "post_office", "shipping_center", "vehicle_rental_service", "child_care_and_day_care", "funeral_service",
         "printing_service", "senior_living_facility", "hospital", "emergency_or_urgent_care_facility", "dental_clinic", "vision_or_eye_care_clinic",
         "primary_care_or_general_clinic", "pediatric_clinic", "physical_medicine_and_rehabilitation", "veterinary_care", "community_center", "library"}
NOT = {"atm", "social_or_community_service", "money_transfer_service", "parking", "airport", "ground_transport_facility_or_service", "massage_therapy", "transportation_service", "travel_service"}
AT_A_HOUSE = {"place_of_worship", "school", "park", "historic_site", "museum", "library"}
OSM_KIND = {"place_of_worship": "Place of worship", "fast_food": "Takeout", "cafe": "Cafe", "fuel": "Gas station", "school": "School", "university": "University",
            "nature_reserve": "Conservation land", "recreation_ground": "Recreation ground", "golf_course": "Golf course", "sports_centre": "Sports center", "fitness_centre": "Gym",
            "fire_station": "Fire station", "charging_station": "Car charging", "swimming_pool": "Swimming pool", "garden": "Garden", "dog_park": "Dog park", "kindergarten": "Preschool",
            "community_centre": "Community center", "arts_centre": "Arts center", "parking": "Parking", "hospital": "Hospital"}


# Plainer words for Overture's kinds and for a few of OpenStreetMap's.
PLAIN = {"Personal/beauty service": "Salon", "Casual eatery": "Restaurant", "Fashion and apparel store": "Clothing", "Hardware home and garden store": "Home and garden",
         "Christian place of worship": "Church", "Jewish place of worship": "Synagogue", "Muslim place of worship": "Mosque", "Bank/credit union": "Bank", "Wellness service": "Wellness",
         "Automotive service": "Auto service", "College university": "College", "Physical medicine and rehabilitation": "Physical therapy", "Sport/recreation club": "Sports club",
         "Sport/fitness facility": "Fitness", "Place of learning": "School", "Non alcoholic beverage venue": "Cafe", "Coffee shop": "Cafe", "Pharmacy and drug store": "Pharmacy", "Chemist": "Pharmacy",
         "Fueling station": "Gas station", "Food and beverage store": "Food shop", "Books music and video store": "Books and music", "Shopping": "Shop", "Animal/pet service": "Pet care",
         "Specialty store": "Shop", "Education": "Classes", "Educational service": "Classes", "Specialty school": "Classes", "Shipping/delivery service": "Shipping", "Dentist": "Dental clinic",
         "Flowers and gifts store": "Flowers and gifts", "Personal care and beauty store": "Beauty shop", "Stadium arena": "Sports", "Hairdresser": "Salon", "Beauty": "Salon", "Family service": "Services",
         "Sporting goods store": "Sporting goods", "Toys and games store": "Toys", "Department store": "Department store", "Elementary school": "School", "Convenience": "Convenience store"}


def fetch():
    import duckdb
    RAW.parent.mkdir(parents=True, exist_ok=True)
    c = duckdb.connect()
    c.execute("install httpfs; load httpfs; set s3_region='us-west-2'")
    w, s, e, n = BOX
    c.execute(f"""copy (select id, names.primary as name, taxonomy.hierarchy as tree, basic_category as kind, confidence, operating_status as status,
        brand.names.primary as brand, list_sort(list_distinct([x.dataset for x in sources])) as datasets, bbox.xmin as lon, bbox.ymin as lat
        from read_parquet('s3://overturemaps-us-west-2/release/{RELEASE}/theme=places/type=place/*')
        where bbox.xmin between {w} and {e} and bbox.ymin between {s} and {n} order by id) to '{RAW.as_posix()}' (format json)""")


def tidy(name):
    name = re.sub(r"\s*#\s*\d+$", "", " ".join(name.split()))
    name = re.split(r"\s+[|–—]\s+", name)[0]
    # "Such a Salon - Jane Doe, Owner", "Hair by Jane at Such a Salon": the business, without the person.
    head, *rest = re.split(r"\s+-\s+|,\s+(?=[A-Z][a-z]+ [A-Z])", name)
    if rest and {w.strip(",.").lower() for w in " ".join(rest).split()} & (GIVEN | {"owner", "stylist", "realtor", "agent"}):
        name = head
    name = re.sub(r",?\s+(inc|llc|ltd|corp)\.?$", "", name, flags=re.I)
    if name.isupper() and len(name) > 5:
        name = " ".join(w if len(w) < 4 and w not in ("THE", "AND", "OF") else w.capitalize() for w in name.split())
    return name


key = lambda s: re.sub(r"[^a-z0-9]+", "", re.sub(r"\b(the|inc|llc|newton|of|and|restaurant|store)\b", "", s.lower().replace("&", "and")))  # noqa: E731


def build():
    if not RAW.is_file():
        raise SystemExit("Missing sources/newton/places/overture.json. Run python -m newton_walk.places --fetch.")
    import numpy as np
    import shapely
    from newton_streets.osm import load_extract, rep_point
    proj = common.Projector()
    lots = common.read_gz(OUT / "fronts/fronts.json.gz")
    use = {s[0]: lots["fronts"][lots["parcels"][s[1]][6]] for s in lots["structures"]}
    shapes, uses = [], []
    for path in sorted((OUT / "tiles").glob("*.gz")):
        for b in common.read_gz(path)["b"]:
            if b[0] in use and use[b[0]] != "outbuilding":
                shapes.append(shapely.union_all([shapely.make_valid(shapely.Polygon(np.reshape(p[0], (-1, 2)) / 10)) for p in b[5]]))
                uses.append(use[b[0]])
    tree = shapely.STRtree(shapes)
    edge = common.read_gz(OSM_OUT / "boundary.json.gz")["features"]
    town = shapely.union_all([shapely.make_valid(q) for q in shapely.get_parts(shapely.polygonize([shapely.LineString(np.reshape(g, (-1, 2)) / 10) for f in edge for g in f["g"] if len(g) > 4]))])
    print(f"Newton: {town.area / 5280 ** 2:.1f} square miles")
    rows = []

    def add(name, kind, x, y, rank, reach=260):
        name = tidy(name)
        if len(name) < 3 or not shapely.contains_xy(town, x / 10, y / 10):
            return False
        k = key(name)
        for r in rows:
            if (k == r[5] or len(min(k, r[5], key=len)) > 5 and (k.startswith(r[5]) or r[5].startswith(k))) and math.hypot(r[2] - x, r[3] - y) < reach * 10:
                return False
        rows.append([name, PLAIN.get(kind, kind), x, y, rank, k])
        return True

    for f in common.read_gz(CITY_OUT / "schools.json.gz")["features"]:
        if "closed" not in f["p"]["NAME"]:
            add(f["p"]["NAME"], "School", *f["g"][0], 0)
    for f in common.read_gz(CITY_OUT / "facilities.json.gz")["features"]:
        add(f["p"]["NAME"], {"Rec": "Recreation", "Muni": "City building", "FireSta": "Fire station", "Library": "Library", "Police": "Police"}.get(f["p"]["TYPE"], "City building"), *f["g"][0], 0)
    # Calvary lies in Waltham for the most part, and OpenStreetMap's point for it does too.
    for f in common.read_gz(CITY_OUT / "cemeteries.json.gz")["features"]:
        if f["p"]["NAME"] in ("Calvary Cemetery", "Mount Benedict Cemetery"):
            p = shapely.Polygon(np.reshape(f["g"][0] if not isinstance(f["g"][0][0], list) else f["g"][0][0], (-1, 2))).representative_point()
            add(f["p"]["NAME"], "Cemetery", round(p.x), round(p.y), 2)
    for name, x, y, *_ in common.read_gz(OUT / "graves.json.gz")["monuments"]:
        add(name, "Monument", x, y, 2)
    _, els = load_extract()
    for e in sorted(els, key=lambda e: (e["type"], e["id"])):
        t, kind = e.get("tags", {}), None
        name = " ".join(str(t.get("name", "")).split())
        if not name or personal(name) or t.get("access") == "private" and t.get("amenity") != "school":
            continue
        for k in ("amenity", "shop", "leisure", "tourism", "office", "craft", "historic", "railway", "man_made", "landuse", "building"):
            v = t.get(k)
            if not v or k == "railway" and v not in ("station", "halt") or k == "man_made" and v != "bridge" or k == "landuse" and v != "cemetery" or k == "historic" and v in ("district", "yes") \
                    or v in ("parking_entrance", "atm", "vending_machine", "pitch", "swimming_pool", "parking", "social_facility", "bench", "post_box", "recycling", "bicycle_rental") or k == "building" and v in ("yes", "house", "residential") and "Hall" not in name:
                continue
            if v == "place_of_worship":
                v = {"jewish": "synagogue", "christian": "church", "muslim": "mosque"}.get(t.get("religion"), v)
            kind = {"railway": "Station", "landuse": "Cemetery", "building": "Building", "man_made": "Bridge"}.get(k) or OSM_KIND.get(v) or ("Shop" if v == "yes" else v.replace("_", " ").capitalize())
            break
        p = rep_point(e)
        if kind and p:
            add(name, kind, *proj.point(p[1], p[0]), 1 if kind in ("Station", "Park", "Hospital", "School") else 2)
    for name, kind, x, y, n in common.read_gz(OUT / "ground/play.json.gz")["places"]:
        rows.append([f"{kind}, {name}" if n < 2 else f"{kind} ({n}), {name}", "Recreation", x, y, 2, ""])
    small = common.read_gz(OUT / "ground/details.json.gz")
    for kind, x, y, _, text in small["things"]:
        what = small["thing_kinds"][kind]
        if what == "bike share":
            rows.append([f"Bluebikes, {text.split(' ', 1)[1]}", "Bike share", x, y, 2, ""])
        elif what == "mural" and not text.startswith("Mural"):
            rows.append([f"Mural: {text.split(',')[0]}", "Public art", x, y, 2, ""])
    why = Counter()
    for line in RAW.read_text(encoding="utf-8").splitlines():
        p = json.loads(line)
        trail, name = p["tree"] or [], p["name"] or ""
        twig = set(trail)
        if p["status"] == "permanently_closed" or p["confidence"] < 0.6:
            why["closed or doubtful"] += 1
        elif set(p["datasets"]) <= {"BrightQuery", "Overture", "Overture-signals"}:
            why["a registration, not a place"] += 1
        elif not trail or twig & (NOT - ({"social_or_community_service"} if "community_center" in twig else set())) or not (trail[0] in OPEN_TO_ALL or twig & TWIGS):
            why["not for the public to walk into"] += 1
        elif personal(re.sub(r",?\s+(Jr|Sr|II|III)\.?$", "", tidy(name))) or re.search(r"\b(advisor|realtor|attorney|agent|loan officer)\b", name, re.I) or trail[0] == "health_care" and "hospital" not in twig and not set(re.findall(r"[a-zé]+", name.lower())) & (TRADE | {"dental", "pediatrics", "orthodontics", "physicians", "medical", "therapy", "urgent", "vision", "optical", "associates", "health", "animal", "eye"}) \
                or set(name.lower().split()) & GIVEN and len(name.split()) <= 3 and not {w.strip(",.'") for w in name.lower().split()} & TRADE and trail[0] in ("lifestyle_services", "education", "arts_and_entertainment"):
            why["a person's name"] += 1
        else:
            x, y = proj.point(p["lon"], p["lat"])
            q = shapely.Point(x / 10, y / 10)
            on = tree.query(q, predicate="intersects")
            k = on[0] if len(on) else tree.query_nearest(q)[0]
            if uses[k] == "house" and not twig & AT_A_HOUSE:
                why["at a house"] += 1
                continue
            kind = {"funeral_service": "funeral_home", "child_care_and_day_care": "child_care"}.get(trail[-1]) or p["kind"] or trail[-1]
            kind = kind.replace("_", " ").replace(" or ", "/")
            why["kept" if add(name, kind[:1].upper() + kind[1:], x, y, 3) else "known already, or out of town"] += 1
    rows.sort(key=lambda r: (r[4], r[0], r[2]))
    common.write_gz(FILE, dict(schema=SCHEMA, what=__doc__.split("\n\n")[-1].strip(), attribution=OSM_ATTRIBUTION + "; Overture Maps Foundation, overturemaps.org",
                               license=OSM_NOTICE + " Names only Overture has: CDLA Permissive 2.0, and Apache 2.0 for Foursquare's. City names: " + CITY_NOTICE + ".",
                               overture=dict(release=RELEASE, sha256=common.sha256_file(RAW)), places=[r[:5] for r in rows]))
    print("Overture:", ", ".join(f"{n} {k}" for k, n in why.most_common()))
    check()


def check():
    d = common.read_gz(FILE)
    for name, kind, x, y, rank in d["places"]:
        if not name or not kind or personal(name):
            raise SystemExit(f"FAIL places.json.gz: {name!r} should not be listed")
    print(f"{FILE.relative_to(ROOT).as_posix()}: {len(d['places'])} places, {FILE.stat().st_size:,} bytes")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--fetch", action="store_true")
    ap.add_argument("--only", action="store_true", help="with --fetch: download, and build later")
    a = ap.parse_args(argv)
    if a.fetch:
        fetch()
    if a.only:
        return
    check() if a.check else build()


if __name__ == "__main__":
    main()
