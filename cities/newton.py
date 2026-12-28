"""Newton, Massachusetts. Values for the newton-2026-12-28 snapshot built from MassGIS statewide layers.

Every URL, digest, date and count here was read from the source file on 2026-12-28 UTC. The City of
Newton's own open data is a separate layer set under data/newton/city/ (see newton_streets/sources.py).
"""
from cities import Archive, Boundary, Grid, Layer, Profile, Terrain, Town, Transit

S3 = "https://s3.us-east-1.amazonaws.com/download.massgis.digital.mass.gov/shapefiles/"
L3 = S3 + "l3parcels/L3_SHP_M207_NEWTON.zip"
STRUCTURES = S3 + "structures/structures_poly_207.zip"
TOWNS = S3 + "state/townssurvey_shp.zip"
MASSGIS = "EPSG:26986"

PROFILE = Profile(
    name="newton",
    title="Newton",
    # The centroid of the City Hall parcel (1000 Commonwealth Ave, LOC_ID F_735080_2948099) is
    # 734,967 E 2,948,115 N in EPSG 2249 feet, rounded to 1,000 ft.
    grid=Grid(crs="EPSG:2249", unit="US survey foot", origin=(735000, 2948000)),
    town=Town(
        town_id=207,
        snapshot="newton-2026-12-28",
        out="data/newton",
        page="newton/atlas.html",
        parcel_archive=Archive(
            url=L3,
            sha256="a30be98482b783cd3bbe92eeb31e34de477594eb760021a9d11cdf5b3245b31e",
            path="sources/newton/parcels/L3_SHP_M207_NEWTON.zip",
            retrieved="2026-12-28T18:15:32Z", modified="2026-11-27T16:08:10Z",
            title="MassGIS Level 3 parcels, Newton, CY26_FY26",
        ),
        parcels=Layer(name="L3_SHP_M207_Newton/M207TaxPar_CY26_FY26", crs=MASSGIS, rows=24136,
                      sha256="6bf2f4b48d793d44edbc72f6ed81b5be39d61994123722654e3431518a042108",
                      date="2026-11-06", download=L3, title="Tax parcels CY26_FY26"),
        assessor=Layer(name="L3_SHP_M207_Newton/M207Assess_CY26_FY26", crs="none", rows=30333,
                       sha256="5b518fd9be3592934813b56a3b5d877015cb0adf2523974b7120a0ecaaa5efbf",
                       download=L3, title="Assessor table FY2026"),
        use_codes=Layer(name="L3_SHP_M207_Newton/M207UC_LUT_CY26_FY26", crs="none", rows=703,
                        sha256="94fc27221c5739d57495f02154c8283deea6526bdf0c3028f99934f8bcf3c4be",
                        download=L3, title="Use code descriptions"),
        fiscal_year=2026,
        structure_archive=Archive(
            url=STRUCTURES,
            sha256="92b82b0efee2e491957af6f28b69764dd9bc9c225e329040a76c1f56a394713a",
            path="sources/newton/buildings/structures_poly_207.zip",
            retrieved="2026-12-28T18:15:32Z", modified="2026-05-21T03:41:24Z",
            title="MassGIS Building Structures (2-D), Newton extract, last updated 2026-05-20",
        ),
        structures=Layer(name="structures_poly_207", crs=MASSGIS, rows=29080,
                         sha256="f68aa4ae70d5f334a4e516f2ffd6d38e8b1b8ec7eeca292bca76a4b859942423",
                         date="2026-05-20", download=STRUCTURES, title="Building Structures (2-D)"),
        town_rows=29043,
        hosted="https://services1.arcgis.com/hGdibHYSPO59RG1h/ArcGIS/rest/services/Building_Structures/FeatureServer/0",
        boundary_archive=Archive(
            url=TOWNS,
            sha256="fa28c827471a88698ec0bfc7ce11b6957cfbf93f4e1e15c980e8d04410a9537d",
            path="sources/newton/boundary/townssurvey_shp.zip",
            retrieved="2026-12-28T18:15:32Z", modified="2024-05-20T19:20:35Z",
            title="MassGIS Massachusetts Municipalities (survey based)",
        ),
        boundary=Layer(name="TOWNSSURVEY_POLYM", crs=MASSGIS, rows=351,
                       sha256="2277c95307fd418cc4cd2bcf6030132b4ec44b635ab0dff9b89f9152188d6d8f",
                       date="2024-04-15", download=TOWNS, title="Municipalities (multi-part polygons)"),
        parcel_credit="MassGIS Level 3 parcels with the City of Newton Assessing Department.",
        structure_credit="MassGIS Building Structures (2-D). Credit: Rolta, MassGIS, City of Boston.",
        boundary_credit="MassGIS Massachusetts Municipalities.",
        # MassGIS and the City publish no building heights for Newton. Heights are measured from
        # USGS LiDAR by newton/lidar_heights.py and joined by massgis/heights.py.
        lidar_heights="data/newton/lidar-heights.csv",
    ),
    # Read by layers/terrain.py. The town polygon spans local east -16,722 to 13,945 ft and north
    # -19,700 to 11,212 ft. The grid adds about 900 ft on each side and the raster 300 ft more, so the
    # 90 ft average reaches every grid point.
    terrain=Terrain(
        project="MA_CentralEastern_2021_B21",
        acquired=("2021-03-20", "2021-04-24"),
        raster={"west": -17950, "north": 12450, "step": 10, "cols": 3316, "rows": 3341},
        # Edges on multiples of the step, so the posts meet the 1,000 ft tiles the Walk draws the ground in.
        grid={"west": -17625, "north": 12125, "step": 125, "cols": 261, "rows": 263},
        pit_ft=-6.0,
    ),
    # Read by layers/shapes.py, bus.py, mbta.py and boundary.py. Green Line D and the Worcester Line
    # stop in Newton. Green Line B's Boston College station is just over the line in Boston.
    transit=Transit(
        municipality="Newton",
        rail_routes=("Green-D", "Green-B", "CR-Worcester"),
        boundary=Boundary(
            url=TOWNS, commit="", commit_date="",
            publisher="MassGIS (Bureau of Geographic Information)",
            license="Not stated in the package. Metadata use limit: a cartographic product, not a legal boundary",
        ),
    ),
)
