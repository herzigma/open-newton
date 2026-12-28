"""Run every MassGIS town step in order: parcels, footprints with LiDAR heights, overlaps, atlas.

    python3 -m massgis.build --city newton

Each step is its own module and can be run alone.
"""
import argparse
import subprocess
import sys

import cities

STEPS = ("massgis.parcels", "massgis.structures", "massgis.overlaps", "massgis.atlas")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    cities.add_argument(parser)
    cities.check_argv()
    args = parser.parse_args()
    import massgis
    massgis.town(args.city)
    for step in STEPS:
        cmd = [sys.executable, "-m", step, "--city", args.city]
        print("==", " ".join(cmd[1:]), flush=True)
        subprocess.run(cmd, check=True)


if __name__ == "__main__":
    main()
