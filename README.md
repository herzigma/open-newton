# Open Newton

A free 3D map of Newton, Massachusetts, built from public records. Walk any street, look up a lot's zoning, compare your block against maps from 1831 to 1917, and find the tallest tree on your street. It's live at **[opennewton.org](https://opennewton.org)**.

[![Newton City Hall in the Walk, across the lawn from City Hall Drive](newton/home/previews/city-hall.jpg)](https://opennewton.org/newton/walk/#99.6,95.8,279)

Newton is the third city in the family. [Open Cambridge](https://github.com/burhanazeem/open-cambridge) came first; [Open Medford](https://github.com/natea/OpenMedford) showed statewide data could carry the same idea to another town, and this repo pulls code from both.

| Page | What's on it |
| --- | --- |
| [The Walk](https://opennewton.org/newton/walk/) | Street-level 3D. Walk or bike around, tap a building for its record, or ride a live MBTA bus or train |
| [3D atlas](https://opennewton.org/newton/atlas.html) | The city from above in one file (works offline, too) |
| [Parcels](https://opennewton.org/newton/map/) | Lots and buildings, by address or parcel ID |
| [Zoning](https://opennewton.org/newton/zoning/) | Zoning districts and the 2023 village center overlay |
| [Old maps](https://opennewton.org/newton/old-maps/) | Maps from 1831, 1848, 1855, and 1917, plus aerial photos from 1979 to 2015, under today's streets |
| [Trees](https://opennewton.org/newton/trees/) | 117,780 tree crowns by height |
| [Streets](https://opennewton.org/newton/streets/) | Streets by paved width, sidewalks, crossings, and poles |
| [Transit](https://opennewton.org/newton/transit/) | Rail lines, stations, and bus routes |

## Run it

Nothing to install and no build step: every page reads files already in the repo. Start any local web server in this folder, then open <http://127.0.0.1:8000/>. For example:

```sh
python -m http.server 8000 --bind 127.0.0.1
```

## What's different in Newton

Medford draws its streets by widening a center line. Newton maps the pavement itself, so roads here keep their real shape, corners, and medians (much nicer to walk around in).

A few other things are specific to Newton:

- About 21,700 buildings, including 99% of houses, have the walls, roof type, and roofing on their City property record card. Colors are still made up.
- 16,653 utility poles and streetlights stand where the City records them, and they only light up where it records a lamp. About 1,250 of the City's points fall just inside the road, so those poles are moved to the curb. Another 59 are left out, because aerial photos show no pole there or the lamp is on a bridge.
- Cars park only where the City's posted curb rules allow it, at the hours they allow. Moving traffic follows MassDOT's 2024 volume for each street and a 2015 hourly count, and stops at the City's stop signs.
- The City's courts, fields, and playgrounds are drawn in their recorded colors, and the search box knows about 2,500 places by name or kind.
- Neither the City nor the state publishes building heights for Newton, so heights, slopes, steeples, and cupolas all come from laser points (lidar, measured in `newton_lidar`).
- More than half of the Mass Pike in Newton sits at least 6 ft below the ground next to it. The Walk puts the Pike, the D Line, and the commuter rail at their surveyed heights, and runs the streets over them on measured bridges.
- Zoning and old maps pull straight from layers the City already serves.

## Something look wrong?

[Open an issue](https://github.com/herzigma/open-newton/issues) with the address and what's off. Skip colors, windows, and doors; those are invented, so they're going to be wrong. If a building has the wrong height, shape, or number of stories, though, we'd definitely want to hear about it.

## Rebuild the data

You need Python 3.13 and Node 24 or later.

```sh
python -m venv .venv
.venv/Scripts/activate        # on macOS or Linux: source .venv/bin/activate
python -m pip install -r requirements.txt
npm ci --prefix viewer --ignore-scripts
node viewer/node_modules/esbuild/install.js
python build.py --fetch --lidar
```

Later, `python build.py` rebuilds from the files you already have. After changing only the Walk's code, run `node newton/walk/bundle.mjs`.

| Folder | What is in it |
| --- | --- |
| `cities/newton.py` | Newton's profile: map origin, source files, digests and dates |
| `massgis/` | Lots, outlines and the 3D atlas, from statewide layers |
| `newton_lidar/` | Roof, tree and bridge measurement |
| `newton_streets/` | OpenStreetMap and City of Newton layers, street widths |
| `newton_walk/` | The Walk's tiles, ground heights, pavement, roofs, signs, addresses, curb parking, traffic, courts and places |
| `layers/` | Ground elevation and the MBTA |
| `viewer/`, `tour/`, `journey/`, `trees/`, `walk/`, `audio/` | Drawing code and assets shared with Open Cambridge, at their original paths |
| `data/newton/` | Everything the pages read. [Sources, terms and limits](data/newton/README.md) |

## Check it

```sh
python -m unittest discover tests
node --test tests/walk.test.mjs
```

## Terms

The code is under the [MIT license](LICENSE), as in Open Cambridge and Open Medford. Data keeps the terms of its source, listed in the [data notes](data/newton/README.md). Files derived from OpenStreetMap are under the ODbL. The bundled three.js, earcut and Boston Drive code carry their own [licenses](viewer/), the sound clips are described in [audio/sfx/SOURCES.md](audio/sfx/SOURCES.md), and the three car models in [tour/traffic/README.md](tour/traffic/README.md).

Open Newton is an independent project. The City of Newton, MassGIS, and the MBTA didn't make or endorse it, and you shouldn't use it for legal, survey, or zoning decisions.
