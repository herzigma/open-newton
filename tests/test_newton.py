"""Checks of the committed data and pages. Standard library only.

    python -m unittest discover tests
"""
import csv
import gzip
import json
import math
import re
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA, SITE = ROOT / "data/newton", ROOT / "newton"
sys.path.insert(0, str(ROOT))


def load(path):
    raw = (DATA / path).read_bytes()
    return json.loads(gzip.decompress(raw) if path.endswith(".gz") else raw)


def table(name):
    with (DATA / name).open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


class Data(unittest.TestCase):
    def test_every_builder_check_passes(self):
        for args in (["-m", "newton_streets.check"], ["-m", "newton_walk.check"], ["-m", "newton_walk.pavement", "--check"],
                     ["-m", "newton_walk.cards", "--check"], ["-m", "newton_walk.fronts", "--check"], ["-m", "newton_walk.ground", "--check"], ["-m", "newton_walk.feel", "--check"],
                     ["-m", "newton_walk.skyline", "--check"], ["-m", "newton_walk.grades", "--check"], ["-m", "newton_walk.landmarks", "--check"], ["-m", "newton_walk.commercial", "--check"],
                     ["-m", "newton_walk.curbs", "--check"], ["-m", "newton_walk.traffic", "--check"], ["-m", "newton_walk.play", "--check"], ["-m", "newton_walk.places", "--check"], ["-m", "newton_walk.historic", "--check"],
                     ["-m", "newton_walk.details", "--check"], ["-m", "newton_walk.wildlife", "--check"], ["-m", "newton_aerial.colors", "--check"], ["-m", "newton_aerial.driveways", "--check"],
                     ["-m", "newton_aerial.newer", "--check"], ["-m", "newton_aerial.shrubs", "--check"], ["-m", "newton_aerial.graves", "--check"],
                     ["-m", "newton_lidar.measure", "--check"]):
            with self.subTest(check=args[1]):
                r = subprocess.run([sys.executable, *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
                self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_no_personal_fields(self):
        """Owner names, sales, values and staff names are in several sources and must reach no output."""
        bad = re.compile(rb'"?(owner1?|own_addr|own_co|ls_price|sale_price|sale_date1?|ls_book|total_val|creator|editor)"?\s*[:,]', re.I)
        for path in [*DATA.rglob("*"), SITE / "map/data.js", SITE / "transit/data.js"]:
            if path.is_file() and path.suffix in (".csv", ".json", ".gz", ".js", ".geojson"):
                raw = path.read_bytes()
                raw = gzip.decompress(raw) if path.suffix == ".gz" else raw
                hit = bad.search(raw[:4000] if path.suffix == ".csv" else raw)
                self.assertIsNone(hit, f"{path.relative_to(ROOT)}: {hit and hit.group()}")

    def test_heights_follow_house_styles(self):
        parcels = {r["source_row"]: r for r in table("parcels.csv")}
        lot = {r["source_row"]: r["parcel_source_row"] for r in table("building-parcel-overlaps.csv") if r["rank"] == "1"}
        by = {}
        for f in table("footprints.csv"):
            if f["height_ft"] and float(f["gis_area_sqft"]) > 800:
                by.setdefault(parcels[lot[f["source_row"]]]["style"], []).append(float(f["height_ft"]))
        mid = {k: sorted(v)[len(v) // 2] for k, v in by.items()}
        self.assertLess(mid["Ranch"], mid["Cape Cod"])
        self.assertLess(mid["Cape Cod"], mid["Colonial"])
        self.assertLess(mid["Colonial"], mid["Victorian"])

    def test_measured_roofs_agree_with_openstreetmap(self):
        pitched = {r[0]: r[1] for r in load("walk/fronts/roofs.json.gz")["rows"]}
        known = [(pitched[r[0]], r[2] != "flat") for r in load("walk/fronts/walls.json.gz")["rows"] if r[2] and r[0] in pitched]
        self.assertGreater(len(known), 600)
        self.assertGreater(sum(bool(a) == b for a, b in known) / len(known), 0.97)

    def test_city_hall_is_not_an_office_block(self):
        """Its cupola once set its height, and the phone masts on its roof its use."""
        row = next(int(r["source_row"]) for r in table("building-parcel-overlaps.csv") if r["loc_id"] == "F_735080_2948099" and r["rank"] == "1")
        d = load("walk/fronts/fronts.json.gz")
        parcel = d["parcels"][next(s for s in d["structures"] if s[0] == row)[1]]
        self.assertEqual(d["fronts"][parcel[6]], "civic")
        self.assertEqual(parcel[8], "1000 COMMONWEALTH AVE")
        height = next(r[1] for r in load("walk/heights.json.gz")["rows"] if r[0] == row) / 10
        self.assertTrue(45 < height < 70, height)
        tower = next(r for r in load("walk/fronts/roofs.json.gz")["rows"] if r[0] == row)[3]
        self.assertTrue(100 < tower[3] / 10 < 125, tower)

    def test_houses_carry_the_citys_card(self):
        d = load("walk/fronts/fronts.json.gz")
        houses = [d["parcels"][lot] for _, lot, main, *_ in d["structures"] if main and d["fronts"][d["parcels"][lot][6]] == "house"]
        self.assertGreater(sum(p[10] >= 0 and bool(d["cards"][p[10]][0]) for p in houses) / len(houses), 0.98)
        cards = {p[8]: d["cards"][p[10]] for p in houses if p[10] >= 0}
        self.assertEqual(cards["551 CHESTNUT ST"][:3], ["Stone", "Gable", "Slate"])

    def test_attached_buildings_have_their_own_heights(self):
        """65-73 Union Street (two storeys) and 49-63 (one) share an outline with 93-105, and once took its 58 ft."""
        d, heights = load("walk/fronts/fronts.json.gz"), {r[0]: r[1] / 10 for r in load("walk/heights.json.gz")["rows"]}
        at = {d["parcels"][lot][8]: heights.get(row) for row, lot, main, *_ in d["structures"] if main}
        self.assertTrue(14 < at["49-63 UNION ST"] < 20, at["49-63 UNION ST"])
        self.assertTrue(26 < at["65-73 UNION ST"] < 34, at["65-73 UNION ST"])
        self.assertGreater(at["93-105 UNION ST"], 45)

    def test_a_flat_roof_is_not_its_air_conditioner(self):
        """780 Beacon Street, a one-storey bank, has its roof at 15 ft and equipment up to 19."""
        lots = {r["loc_id"]: r["site_addr"] for r in table("parcels.csv")}
        row = next(r["source_row"] for r in table("building-parcel-overlaps.csv") if r["rank"] == "1" and lots[r["loc_id"]] == "780 BEACON ST")
        r = next(r for r in table("lidar-heights.csv") if r["source_row"] == row)
        self.assertTrue(14 < float(r["height_ft"]) < 16 and float(r["top_ft"]) > 18, r)

    def test_openstreetmap_derivatives_carry_the_odbl(self):
        for path in ("walk/ground/sidewalks.json.gz", "walk/ground/centrelines.json.gz", "walk/fronts/walls.json.gz"):
            self.assertIn("ODbL", load(path)["license"], path)

    def test_no_car_is_parked_where_the_city_forbids_it(self):
        """A space's car stands 0.6 ft off a curb; the rule on the stretch of curb beside it has to allow it."""
        from newton_walk.curbs import HALF, NEVER
        curbs = load("walk/ground/curbs.json.gz")
        cells = {}
        for f in load("city/pavement-edges.json.gz")["features"]:
            if NEVER.match(f["p"].get("PARKING") or ""):
                for g in f["g"]:
                    for k in range(0, len(g) - 3, 2):
                        ax, ay, bx, by = (v / 10 for v in g[k:k + 4])
                        for i in range(int(min(ax, bx) // 50) - 1, int(max(ax, bx) // 50) + 2):
                            for j in range(int(min(ay, by) // 50) - 1, int(max(ay, by) // 50) + 2):
                                cells.setdefault((i, j), []).append((ax, ay, bx, by))
        metered = {k for k, (text, _) in enumerate(curbs["rules"]) if "Meter" in text}

        def gap(x, y, s):
            ax, ay, bx, by = s
            d = (bx - ax) ** 2 + (by - ay) ** 2 or 1
            t = max(0, min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / d))
            return math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y)
        for x, y, h, _, rule, _ in curbs["spaces"]:
            if rule in metered:
                continue                        # the City maps these spaces one by one
            x, y = x / 10, y / 10
            self.assertGreater(min((gap(x, y, s) for s in cells.get((int(x // 50), int(y // 50)), [])), default=99), 3.4, (x, y))
        hydrants = [(a / 10, b / 10) for a, b in curbs["hydrants"]]
        for x, y, *_ in curbs["spaces"][::7]:
            self.assertGreater(min(math.hypot(x / 10 - a, y / 10 - b) for a, b in hydrants), HALF + 9.9)

    def test_traffic_has_the_shape_of_the_count(self):
        d = load("walk/traffic.json.gz")
        names = {}
        for f in load("osm/streets.json.gz")["features"]:
            if f["id"] in d["ways"]:
                names.setdefault(f["tags"].get("name"), []).append(d["ways"][f["id"]][0])
        self.assertEqual(d["hours"].index(max(d["hours"])), 17)
        self.assertGreater(min(names["Massachusetts Turnpike"]), 90000)
        self.assertTrue(10000 < sorted(names["Walnut Street"])[len(names["Walnut Street"]) // 2] < 12000)
        self.assertLess(max(names["Carver Road"]), 400)

    def test_fences_take_their_heights_from_the_survey(self):
        from newton_walk.details import assign, classes
        self.assertEqual(classes(["1810' of 4' fence #9", "800' of 42' fence #9", "1 5/8 rails"]), [[4, 0, 1810], [3.5, 0, 800]])
        self.assertEqual(classes(["T court 450' of 10' black #6", "80' - 8' fence #6  80'-8' fence #9"]), [[10, 1, 450], [8, 0, 160]])
        # The long line takes the long entry, and the one round a court the tall one.
        self.assertEqual(assign([300, 100, 120], [False, False, True], ["310' of 4' fence #9", "110' of 6' fence #9", "130' of 10' fence #9"]), [(0, 4), (0, 6), (0, 10)])
        d = load("walk/ground/details.json.gz")
        miles = sum(math.dist(f[k:k + 2], f[k + 2:k + 4]) for f in d["fences"] for k in range(2, len(f) - 2, 2)) / 52800
        self.assertTrue(25 < miles < 40, miles)

    def test_weekends_at_the_counters(self):
        days = load("walk/traffic.json.gz")["days"]
        for road, by in days.items():
            total = {d: sum(v["share"]) for d, v in by.items()}
            self.assertTrue(total["weekday"] > total["saturday"] > total["sunday"], road)
            self.assertAlmostEqual((5 * total["weekday"] + total["saturday"] + total["sunday"]) / 70000, 1, places=1)

    def test_wildlife_is_counted_and_nobody_is_named(self):
        d = load("walk/wildlife.json.gz")
        self.assertEqual(set(d), {"schema", "what", "credit", "retrieved", "cell_ft", "cells", "hours"})
        self.assertTrue(all(isinstance(v, int) for cells in d["cells"].values() for v in cells))
        self.assertGreater(sum(d["cells"]["turkey"][2::3]), 150)

    def test_places_to_search_for(self):
        places = load("walk/places.json.gz")["places"]
        names = " ".join(p[0] for p in places)
        for name in ("Whole Foods Market", "Newton-Wellesley Hospital", "Newton Free Library", "Johnny's Luncheonette", "Crystal Lake", "Tennis courts (4), Newton Centre Playground"):
            self.assertIn(name, names)
        self.assertGreater(len(places), 2000)

    def test_transit(self):
        shapes = load("layers/service-shapes.json")
        names = {s["name"] for s in shapes["stations"]}
        self.assertLessEqual({"Riverside", "Woodland", "Waban", "Eliot", "Newton Highlands", "Newton Centre", "Chestnut Hill",
                              "Newtonville", "West Newton", "Auburndale"}, names)


class Pages(unittest.TestCase):
    pages = [ROOT / "index.html", *sorted(SITE.glob("*.html")), *sorted(SITE.glob("*/index.html"))]

    def test_local_links_exist(self):
        for page in self.pages:
            text = re.sub(r"<script type=\"application/octet-stream\".*?</script>|<!--.*?-->", "", page.read_text(encoding="utf-8"), flags=re.S)
            for link in re.findall(r'(?:href|src)="([^"#?]+)[^"]*"', text):
                if re.match(r"[a-z]+:", link) or "${" in link or "@@" in link:
                    continue
                target = (page.parent / link).resolve()
                self.assertTrue(target.is_file() or (target / "index.html").is_file(), f"{page.relative_to(ROOT)} -> {link}")

    def test_no_other_town(self):
        for page in self.pages:
            text = page.read_text(encoding="utf-8")
            if page.name != "atlas.html":
                self.assertNotRegex(text, r"Tufts|Mystic|Fells|unconfirmed", page.relative_to(ROOT))

    def test_openstreetmap_is_credited(self):
        for name in ("index.html", "zoning/index.html", "old-maps/index.html", "trees/index.html", "streets/index.html"):
            self.assertIn("openstreetmap.org/copyright", (SITE / name).read_text(encoding="utf-8"), name)

    def test_village_links_open_a_place(self):
        places = {p["key"] for p in load("osm/places.json")["places"]}
        links = set(re.findall(r'href="walk/#([a-z-]+)"', (SITE / "index.html").read_text(encoding="utf-8")))
        self.assertEqual(len(places), 17)
        self.assertGreaterEqual(len(links), 13)
        self.assertLessEqual(links, places)


if __name__ == "__main__":
    unittest.main()
