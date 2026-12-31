"""Build data/newton/building-cards.csv: what the City's property record cards say each building is made of.

    python -m newton_walk.cards --from FILE.xlsx   # write it from the City's spreadsheet (needs openpyxl)
    python -m newton_walk.cards --check            # check the committed file; standard library only

The Newton Assessing Department exported these fields for Open Newton on December 31, 2026: exterior walls, roof type,
roof material, foundation and story height, for each account. The words are the City's own, from the lookup tables in the
spreadsheet; "Other", "Minimum" and blanks are left out, since they name no material. The City could not export the walls
of most shops, offices, factories and public buildings, which its system keeps section by section, so those accounts have
no walls here. An account with several rows takes the most common word. The spreadsheet holds no owner, value or sale.
"""
import argparse
import csv
import hashlib
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data/newton/building-cards.csv"
FIELDS = ("prop_id", "walls", "roof", "roofing", "foundation", "stories")
SHA256 = "3f588b8591c92d68c1ae0618bf8b58bcdc7ca52fd3da43d55c3407c08202f9b9"   # the spreadsheet as received
COLUMNS = {"walls": ("Ext Walls", "Exterior Walls"), "roof": ("Roof type", "Roof Type"), "roofing": ("Roof material", "Roof Material"),
           "foundation": ("Foundation", "Foundation")}
NAMELESS = {"", "Other", "Minimum"}


def lookups(sheet):
    """{table title: {code: word}} from the sheet of lookup tables, one under another."""
    tables, words = {}, None
    for row in sheet.iter_rows(values_only=True):
        pair = [c for c in row if c is not None][:2]
        if len(pair) == 2 and pair[0] == "Index":
            words = tables[str(pair[1]).strip()] = {}
        elif len(pair) == 2 and words is not None:
            words[int(pair[0])] = str(pair[1]).strip()
    return tables


def read(path):
    import openpyxl
    if hashlib.sha256(Path(path).read_bytes()).hexdigest() != SHA256:
        raise SystemExit(f"FAIL {path} is not the spreadsheet these rules were written for")
    book = openpyxl.load_workbook(path, read_only=True, data_only=True)
    words, rows = lookups(book["Lookup Tables"]), book["Data"].iter_rows(values_only=True)
    head, accounts = next(rows), defaultdict(list)
    for row in rows:
        r = dict(zip(head, row))
        accounts[r["SBL"].strip()].append(r)
    out = []
    for prop_id, held in sorted(accounts.items()):
        card = {"prop_id": prop_id}
        for field, (column, table) in COLUMNS.items():
            named = Counter(w for r in held if (w := words[table].get(r[column] or 0, "")) not in NAMELESS)
            card[field] = named.most_common(1)[0][0] if named else ""
        card["stories"] = f"{max(float(r['Story Height'] or 0) for r in held):g}"
        out.append(card)
    return out


def cards():
    """{prop_id: row} from the committed file."""
    with open(OUT, newline="", encoding="utf-8") as f:
        return {r["prop_id"]: r for r in csv.DictReader(f)}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--from", dest="source", help="the City's spreadsheet")
    parser.add_argument("--check", action="store_true", help="check the committed file")
    args = parser.parse_args(argv)
    if args.source:
        with open(OUT, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, FIELDS, lineterminator="\n")
            w.writeheader()
            w.writerows(read(args.source))
    rows = cards()
    with open(ROOT / "data/newton/assessor.csv", newline="", encoding="utf-8") as f:
        known = {r["prop_id"] for r in csv.DictReader(f)}
    if not rows or tuple(next(iter(rows.values()))) != FIELDS or rows.keys() - known:
        raise SystemExit(f"FAIL {OUT.name} has other columns, or accounts that are not in assessor.csv")
    print(f"{OUT.name}: {len(rows):,} accounts, {sum(bool(r['walls']) for r in rows.values()):,} with walls")
    return 0


if __name__ == "__main__":
    sys.exit(main())
