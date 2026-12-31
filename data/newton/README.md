# Newton data

Snapshot `newton-2026-12-28`. Every file here is built by the commands in the [main README](../../README.md#rebuild-the-data) and checked by `python -m unittest discover tests`. Coordinates are local US survey feet (or tenths of a foot, where the file says so) east and north of 735000, 2948000 in EPSG:2249, which is near City Hall.

## Files

| Files | What they hold | Source | Terms |
| --- | --- | --- | --- |
| `parcels.csv`, `assessor.csv` | 24,136 lots and 30,333 assessor records, fiscal year 2026 | [MassGIS Level 3 parcels](https://www.mass.gov/info-details/massgis-data-property-tax-parcels) with the Newton Assessing Department | Public record |
| `footprints.csv`, `building-parcel-overlaps.csv` | 29,043 building outlines and the lots they stand on | [MassGIS Building Structures](https://www.mass.gov/info-details/massgis-data-building-structures-2-d), May 2026 | Public record |
| `lidar-heights.csv`, `walk/green/canopy.json.gz` | Roof height, slope and towers per building, and 117,780 tree crowns | Measured by `newton_lidar` from USGS 3DEP LiDAR, `MA_CentralEastern_2021_B21`, flown March 20 and 21, 2021 | Public domain |
| `lidar-parts.csv` | Each piece's outline, lot, and roof height (where one outline covers several attached buildings, or one building whose roof steps up or down) | As above | Public domain |
| `lidar-decks.json.gz` | Outlines and surface heights for 105 bridges in and beside Newton | As above | Public domain |
| `city/` | Street pavement edges, poles, parks, ponds, parking, trails, zoning, villages | [City of Newton open GIS data](https://github.com/NewtonMAGIS/GISData), commit `67e9536`, and [gisweb.newtonma.gov](https://gisweb.newtonma.gov/server/rest/services) | Subject to the Massachusetts public records law. No warranty, and no other license stated |
| `osm/`, `walk/ground/centrelines.json.gz`, `walk/fronts/walls.json.gz`, `walk/fronts/signs.json.gz` | Streets, sidewalks, crossings, signals, parks, shop names, some wall materials, and layers derived from them | OpenStreetMap contributors, extract of December 28, 2026 | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| `walk/ground/sidewalks.json.gz` | OpenStreetMap sidewalks, plus MassDOT Road Inventory widths and traced shapes for the street sides volunteers didn't map | OpenStreetMap contributors; MassDOT [Road Inventory](https://gis.massdot.state.ma.us/arcgis/rest/services/Roads/RoadInventory/MapServer/0) and [traced sidewalks](https://gis.massdot.state.ma.us/arcgis/rest/services/Multimodal/Sidewalk_Polygons_Full_State_Coverage/FeatureServer/0), December 29, 2026 | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The Road Inventory is public domain; no license stated for the traced layer |
| `walk/ground/grades.json.gz` | More detailed ground around the Pike, Route 9, Route 128, the tracks, and the water, plus bridge decks, retaining walls, and track heights. Also bridge structure, clearance, and span count | USGS 3DEP; OpenStreetMap contributors for which streets are bridges; City pavement widths; MBTA track lines; [MassDOT bridge inspections](https://gis.massdot.state.ma.us/arcgis/rest/services/Roads/Bridges/FeatureServer/0) and the [National Bridge Inventory](https://www.fhwa.dot.gov/bridge/nbi/ascii.cfm), 2025 | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| `walk/ground/beyond.json.gz` | Streets just past the city line, so bridges and roads don't end in grass (widths are estimates) | OpenStreetMap contributors, extract of December 30, 2026 | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| `layers/` | Ground elevation, rail lines, bus routes, stations | USGS 3DEP and the MBTA schedule feed | Public domain; [MBTA developer license](https://www.mass.gov/files/documents/2017/10/27/develop_license_agree_0.pdf) |
| `landmarks.csv` | Wall material for 10 landmarks, and the number of stories for one (each with a published source), plus which ones get drawn as public buildings instead of shops | National Register nomination forms | Public record |
| `landmark-buildings.csv` | 267 churches, synagogues, libraries, railroad and fire stations, schools, college buildings, and houses, most of them historic, with style, date, architect, wall material, paint colors (where a photograph shows them), and the measured place and size of each steeple | Wall materials from the source named in each row. Colors matched by eye to the Wikimedia Commons photograph linked in `photo_url`, or to the source in the row. Styles, dates, and architects from the [MHC Historic Inventory](https://www.mass.gov/info-details/massgis-data-mhc-historic-inventory) (Massachusetts Historical Commission, through MassGIS) | Public record |
| `landmark-stations.csv` | Roof edge, walls, platform canopies, and chimneys of the three old Boston and Albany stations, because the state outlines leave out part of their roofs | Roof edges and canopies measured from the LiDAR. Walls and chimneys placed by eye from Wikimedia Commons photographs | Public domain |
| `historic-inventory.csv`, `walk/fronts/historic.json.gz` | Style, date, and use on record for 6,953 buildings, matched to our outlines | [MHC Historic Inventory](https://www.mass.gov/info-details/massgis-data-mhc-historic-inventory) (Massachusetts Historical Commission, through MassGIS), December 30, 2026 | Public record |
| `walk/fronts/landmarks.json.gz` | Roof, walls, steeple, chimneys, and porches of each of those landmarks, one flat face at a time | Measured by `newton_lidar.landmarks` from the same LiDAR, on MassGIS outlines | Public domain; outlines are public record |
| `echo-bridge.csv` | Size of each Echo Bridge arch, from an 1870s engineer's report | [National Register form](https://npgallery.nps.gov/GetAsset/353ae508-cc51-4caa-a5fb-bfc52f5e142a) that copies the report | Public record |
| `walk/` | The Walk's tiles and small files made from the tables above | As above | As above |

`sources.json` and `cities/newton.py` pin each download by digest (a checksum), date, and count, so we know if a file changes on us.

## What we leave out

Owner names and addresses, assessed values, sale prices and dates, and the names of City staff who edited a layer. Several sources carry them. Our builders never read those fields, and a test fails if one reaches a file.

## Known limits

- Most building outlines were traced from 2011 photos, so newer ones may be missing and a demolished building may still show up.
- 3,607 structures don't have a measured height, mostly sheds and garages. 286 of those are outlines newer than the 2021 flight (a height from that flight would just describe the building that used to be there).
- The assessor often lists a shop or office as just 1 story. Where height and floor area say otherwise, the Walk draws as many floors as they support.
- The laser survey was flown before leaf-out, so it under-counts small and thin trees. It doesn't record species, either.
- About half the sidewalks come from state records instead of someone mapping them. They can sit a few feet off, and for about 5% of all sidewalks we're estimating where they go.
- Bridge decks, roads, tracks, and banks sit at measured heights. State and federal records say what 74 of the 106 bridges are built of, and how many spans 63 of them have. The railings, the abutments, and the exact shapes of beams and arches are drawn to look right.
- On every landmark, we draw windows, doors, and trim to match its recorded style. For the three old Boston and Albany stations, we placed the walls and chimneys by eye from photos. The steeple on the Church of Jesus Christ of Latter-day Saints went up after the 2021 LiDAR flight, and we didn't find a published height for it, so its placement and height are estimates from the builder's photos.
- Sometimes a steep roof slope facing away from the plane didn't send anything back. When that happened, we filled it in to match the opposite slope.
- We draw the historic houses as a few plain blocks and turrets fitted to the survey points, so small bays, dormers, and crossing gables get left out or simplified. A low, narrow roof against a house becomes an open porch.
- Wall materials reflect the National Register forms, mostly from 1986 and 1990. We matched colors on 141 landmarks by eye to Wikimedia Commons photos, most from 2008 to 2011, and on about 30 more to the source in their row. Nearly every other paint color in the Walk is made up.
- Four listed buildings still follow the general rules: Strong's Block, the Railroad Hotel, and the street railway carbarn (so they keep their shopfronts), and the Jackson School. The Gershom Hyde House has no outline in the state data, so it isn't drawn. And we didn't find a published source for the walls of the old engine house on High Street, so the general rules draw that one too.
- Schools have their own window rules: banks of windows, long ribbons, panels, or fins, depending on what photos show. The number and spacing of the windows is a guess. We found no published source for the walls of the Peirce School on Temple Street or Mount Alvernia Academy, so the general rules draw those.
- School construction since the March 2021 survey is missing: the new Countryside and Franklin schools (we still draw the old buildings), the 2026 addition behind Horace Mann, and Brimmer and May's recreation center. At Lincoln-Eliot, we draw the north wing that was torn down and replaced as one story on its old outline.
- The state's historic inventory gives a style for most of its 6,953 buildings here, and the Walk uses it for the walls, paint, and roof shape of about 4,300 houses. The inventory records the style, not the actual colors, so we pick colors for the period.
- Any bridge built after the 2021 flight isn't there, including the new path beside the Needham Street bridge.
- The ground is built from points 6 to 12 ft apart near the Pike, the tracks, and the water, and 125 ft apart everywhere else, so small walls and steps get smoothed away.
- Newton keeps a street tree inventory, and the City released a 2022 copy through a [public records request](https://www.muckrock.com/foi/newton-18/press-inquiry-tree-inventory-153192/). It would add species, but that site doesn't let a script download it.
