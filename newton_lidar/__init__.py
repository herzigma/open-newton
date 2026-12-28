"""Building heights and tree crowns for Newton, measured from USGS 3DEP LiDAR.

    python -m newton_lidar.fetch       # download the points over Newton (about 1.5 GB, git-ignored)
    python -m newton_lidar.measure     # write data/newton/lidar-heights.csv and data/newton/trees/crowns.json.gz

Project MA_CentralEastern_2021_B21, flown in March and April 2021 before leaf-out. Public domain.
The points are read from the USGS public Entwine tileset on AWS, down to level 10, which holds about
five points per square metre. The full survey is denser; a roof or a crown does not need the rest.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TILESET = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/MA_CentralEastern_1_2021/"
PROJECT = "MA_CentralEastern_2021_B21"
MAX_LEVEL = 10
POINTS = ROOT / "sources/newton/lidar/points"
REGISTER = ROOT / "data/newton/lidar-source.json"
BUFFER_FT = 200       # points this far outside the town line are kept, for rings and crowns at the edge
