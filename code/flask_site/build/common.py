"""Paths, the site outline and small helpers shared by the build steps.

Every step writes into OUT (default ~/Documents/data/FRAM_flask_site, outside the repo because the
camera photos and DEMs come to several GB). Override it with the FLASK_SITE_OUT environment variable.
"""

import gzip
import json
import math
import os
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
WEB = HERE.parent / "web"
REPO_LOGO = HERE.parents[2] / "pictures" / "FRAM_logo_FINAL_small.png"
OUT = Path(os.environ.get("FLASK_SITE_OUT", Path.home() / "Documents/data/FRAM_flask_site"))
DATA = OUT / "data"

AWS_DIR = Path.home() / "Documents/data/Flask 1 AWS"
GNSS_DIR = Path.home() / "Documents/data/Flask 1 - GNSS/TRACK_processing"  # Andrew Hoffman's TRACK solution for the Flask 1 GNSS (KL02)
# RACMO2.3p2 2 km daily fields (Brice Noel), subset around Flask: see code/rcm/racmo_2km_daily_1979-2025.ipynb
RACMO_ZARR = HERE.parents[2] / "data/rcm/flask_racmo2km_rechunked.zarr"
CAMERA_DIR = Path.home() / "Documents/data/AWS Camera"
POLE_CAMERA_DIR = Path.home() / "Documents/data/Pole Camera"
WV_ROOT = Path.home() / "Documents/projects/current_projects/AntPen_NSF_NERC/remote sensing/worldview"
# The 2024-25 order the site was asked for, plus the December 2025 strip delivered separately
DEM_DIRS = [
    WV_ROOT / "6158_2025apr22_Kingslake_2024_25_DEMs/dem",
    WV_ROOT / "flask_dem_2025dec01",
]
# Worldview folders that are not Flask, or hold derived products rather than PGC deliveries
WV_SKIP = ("coregistering", "lake_volume", "strips", "rema_mosaic", "kotick", "downscaled", "swift",
           "hillshading", "test", "ortho_ns")

LANDSAT = "https://storage.googleapis.com/ldeo-glaciology/landsat/flask_region"

# The Flask region outline from the Landsat record (EPSG:3031), snapped outward to a 10 m grid so the
# DEMs and Worldview images share pixel edges.
AOI_RAW = (-2383338.451411642, 1215305.450325377, -2359830.496259253, 1239458.7218937143)
AOI = (
    math.floor(AOI_RAW[0] / 10) * 10,
    math.floor(AOI_RAW[1] / 10) * 10,
    math.ceil(AOI_RAW[2] / 10) * 10,
    math.ceil(AOI_RAW[3] / 10) * 10,
)
AOI_VERTICES = [
    [-2372982.659403335, 1239458.7218937143], [-2359830.496259253, 1233036.2870873753],
    [-2368281.068372857, 1215305.450325377], [-2383338.451411642, 1223049.2473167523],
    [-2372982.659403335, 1239458.7218937143],
]
# Flask 1: the AWS, GNSS and cameras (EPSG:3031), from code/field_planning/site_projection_2026.ipynb
FLASK1 = (-2370639.6, 1224806.1)


def clean_floats(values, decimals):
    """A list of rounded floats with NaN/inf as None, ready for JSON."""
    arr = np.asarray(values, dtype="float64")
    arr = np.round(arr, decimals)
    out = arr.tolist()
    bad = ~np.isfinite(arr)
    if bad.any():
        for i in np.flatnonzero(bad):
            out[i] = None
    return out


def write_json(path, obj, gz=False):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(obj, separators=(",", ":"), allow_nan=False)
    if gz:
        with gzip.open(path, "wt", encoding="utf-8", compresslevel=9) as f:
            f.write(text)
    else:
        path.write_text(text, encoding="utf-8")
    return path


def human(nbytes):
    for unit in ("B", "KB", "MB", "GB"):
        if nbytes < 1000 or unit == "GB":
            return f"{nbytes:.0f} {unit}" if unit == "B" else f"{nbytes:.1f} {unit}"
        nbytes /= 1000


def link_or_copy(src, dest):
    """Symlink a large source file into the site (the S3 upload follows links)."""
    dest = Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.is_symlink() or dest.exists():
        if dest.is_symlink() and os.readlink(dest) == str(src):
            return dest
        dest.unlink()
    dest.symlink_to(src)
    return dest
