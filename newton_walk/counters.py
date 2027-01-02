"""Build data/newton/traffic-counters.csv: weekdays, Saturdays and Sundays, hour by hour, at the state's permanent counters in 2025.

    python -m newton_walk.counters    # needs `pip install pyogrio geopandas` and about 600 MB in sources/newton/streets/tmas/

MassDOT's counters run all year and report every hour to the Federal Highway Administration. The Bureau of Transportation
Statistics publishes the result as the Travel Monitoring Analysis System tables of its National Transportation Atlas. Two
stand on the Turnpike in Newton (east of Lowell Avenue and west of Newton Corner) and three on Route 128 beside it. None is
on a city street, so the shape of a city weekend comes from the state's counters on main roads within 30 miles.

share    an hour's vehicles in hundredths of a percent of an average day's, over the whole week
toward   the percent of them going east on the Turnpike, or north on Route 128; empty for the main roads
"""
import csv
import zipfile

from newton_streets import ROOT
from newton_streets.fetch import get

OUT, HELD = ROOT / "data/newton/traffic-counters.csv", ROOT / "sources/newton/streets/tmas"
ITEMS = {"volume": "5a9462b519854ec6a2334b3c0bdfc3c1", "stations": "ac3f8dd9c4454c20b8d3b7ac5247c8f4"}
ROADS = {"turnpike": ["0AET11", "007358"], "route 128": ["004165", "000415", "000032"]}
DAYS = {"weekday": (2, 3, 4, 5, 6), "saturday": (7,), "sunday": (1,)}   # the tables count Sunday as 1
CENTRE, MILES = (42.33, -71.21), 30


def main():
    import numpy as np
    import pandas as pd
    import pyogrio
    HELD.mkdir(parents=True, exist_ok=True)
    table = {}
    for name, item in ITEMS.items():
        path = HELD / f"{name}.zip"
        if not path.is_file():
            path.write_bytes(get(f"https://www.arcgis.com/sharing/rest/content/items/{item}/data"))
        with zipfile.ZipFile(path) as z:
            folder = HELD / z.namelist()[0].split("/")[0]
            if not folder.is_dir():
                z.extractall(HELD)
        table[name] = pyogrio.read_dataframe(folder, read_geometry=False, where="state_code='25'")
    hours = [f"hour_{h:02d}" for h in range(24)]
    v = table["volume"]
    v[hours] = v[hours].apply(pd.to_numeric, errors="coerce")
    v["day"] = pd.to_numeric(v.day_of_week).map({n: k for k, ns in DAYS.items() for n in ns})
    s = table["stations"].drop_duplicates("station_id")
    place = np.hypot((pd.to_numeric(s.latitude) - CENTRE[0]) * 69, (pd.to_numeric(s.longitude).abs() + CENTRE[1]) * 51)
    main_roads = s[(place < MILES) & pd.to_numeric(s.f_system).isin([14, 16, 17])].station_id.tolist()
    rows = []
    for road, ids in {**ROADS, "main roads": main_roads}.items():
        each = v[v.station_id.isin(ids)].groupby(["station_id", "travel_dir", "year_record", "month_record", "day_record", "day"])[hours].sum(min_count=1).reset_index()
        mean = each.groupby(["day", "station_id", "travel_dir"])[hours].mean()
        by = mean.groupby(level=["day", "station_id"]).sum()
        # Each counter's hours as shares of its own average day, so that a busy road does not outweigh the rest.
        average = sum(by.loc[d].sum(axis=1) * len(DAYS[d]) for d in DAYS) / 7
        east = mean[mean.index.get_level_values("travel_dir").astype(str).isin(["3", "1"])].groupby(level="day").sum()
        for d in DAYS:
            share = by.loc[d].div(average, axis=0).mean()
            for h, k in enumerate(hours):
                rows.append([road, d, h, round(float(share[k]) * 10000), "" if road == "main roads" or len(mean.loc[d].index.get_level_values(1).unique()) < 2
                             else round(float(100 * east.loc[d][k] / mean.loc[d].sum()[k]))])
        print(road, f"{by.index.get_level_values(1).nunique()} counters,", {d: round(float(by.loc[d].div(average, axis=0).mean().sum()), 2) for d in DAYS})
    with OUT.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["road", "day", "hour", "share", "toward"])
        w.writerows(rows)


if __name__ == "__main__":
    main()
