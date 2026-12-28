"""Build every street data output in order. Run python -m newton_streets.fetch first.

    python -m newton_streets.build
"""
from newton_streets import check, city, osm, widths

if __name__ == "__main__":
    osm.build()
    city.build()
    widths.main()
    check.main()
