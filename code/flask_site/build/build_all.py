"""Run every build step in order, then assemble the site.

    python code/flask_site/build/build_all.py            # everything
    python code/flask_site/build/build_all.py aws landsat  # only these steps, then the site

Run with the pdem_tools environment (csiio, rasterio, xarray, zarr, Pillow). Steps skip work that is
already done where they can (camera and Worldview images), so reruns after new data are quick.
"""

import sys
import time

import build_aws
import build_camera
import build_climate
import build_dem
import build_gnss
import build_landsat
import build_rema
import build_site
import build_worldview

# rema runs after dem: it leaves out strips the project's own order already has
STEPS = {"aws": build_aws, "gnss": build_gnss, "climate": build_climate, "camera": build_camera,
         "landsat": build_landsat, "worldview": build_worldview, "dem": build_dem, "rema": build_rema}


def main():
    names = sys.argv[1:] or list(STEPS)
    unknown = set(names) - set(STEPS)
    if unknown:
        sys.exit(f"unknown steps: {', '.join(sorted(unknown))} (choose from {', '.join(STEPS)})")
    sys.argv = sys.argv[:1]  # the steps parse their own (empty) arguments
    for name in names:
        start = time.time()
        print(f"--- {name}")
        STEPS[name].main()
        print(f"    {time.time() - start:.0f} s")
    build_site.main()


if __name__ == "__main__":
    main()
