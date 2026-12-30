"""What each measured bridge is built of, from the public bridge inventories. newton_walk.grades uses this.

MassDOT's inspection records give a bridge's type, material, years and the least clear height under it. The National Bridge
Inventory (Federal Highway Administration) adds the number of spans and the longest one. Its structure number holds the
state's bridge number. Neither holds the railroads' own bridges.
"""
import csv
import json

from newton_streets import common, sources

M = 3.28084


def records():
    """[{...}] of every bridge in the inventories near Newton, placed in local feet."""
    ox, oy = common.grid().origin
    federal = {}
    with sources.NBI.open(encoding="latin-1", newline="") as f:
        for r in csv.DictReader(f, quotechar="'"):
            if r["RECORD_TYPE_005A"] == "1":        # the route on the bridge, not one under it
                federal[r["STRUCTURE_NUMBER_008"].strip()[6:9]] = federal.get(r["STRUCTURE_NUMBER_008"].strip()[6:9], []) + [r]
    out = []
    for f in json.loads(sources.BRIDGES.read_text(encoding="utf-8"))["features"]:
        a, g = f["attributes"], f.get("geometry")
        if not g or not a["structureType"]:
            continue
        rec = dict(id=a["bridgeIdentificationNumber"], type=a["structureType"], of=a["structureMaterial"], x=g["x"] - ox, y=g["y"] - oy,
                   path=a["structureCategory"] == "Pedestrian", carries=" ".join((a["facilityCarried"] or "").split()),
                   over=" ".join((a["featureIntersected"] or "").split()), built=a["yearBuilt"] or 0, rebuilt=a["yearReconstructed"] or 0,
                   clear=round((a["underClearanceM"] or 0) * M, 1))
        # Bridge numbers repeat across the state: take the row whose crossing reads the same.
        rows = [r for r in federal.get(rec["id"], ()) if " ".join(r["FACILITY_CARRIED_007"].split())[:9] == rec["carries"][:9]]
        if len(rows) == 1:
            rec.update(spans=int(rows[0]["MAIN_UNIT_SPANS_045"]) + int(rows[0]["APPR_SPANS_046"] or 0),
                       longest=round(float(rows[0]["MAX_SPAN_LEN_MT_048"]) * M, 1), length=round(float(rows[0]["STRUCTURE_LEN_MT_049"]) * M, 1))
        out.append(rec)
    return out


def match(decks, found):
    """Give each deck ({ring, kind, names}) its record, or None. A record goes to one deck only: the nearest whose kind and
    street name agree with it."""
    import shapely
    pairs = []
    for n, d in enumerate(decks):
        d["record"] = None
        for r in found:
            gap = shapely.distance(d["ring"], shapely.Point(r["x"], r["y"]))
            if gap < 90 and r["path"] == (d["kind"] == "path") and d["kind"] != "rail":
                named = any(name in f" {r['carries'].upper()} " for name in d["names"])
                pairs.append((gap + (0 if named else 60), n, r["id"], r))
    taken = set()
    for score, n, key, r in sorted(pairs, key=lambda p: p[:3]):
        if decks[n]["record"] is None and key not in taken and score < 100:
            decks[n]["record"] = r
            taken.add(key)
