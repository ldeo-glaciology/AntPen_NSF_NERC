"""Worldview DEMs from the project's PGC order: on one shared 10 m grid, plus links to the originals.

Each strip's 10 m DEM (*_dem_10m.tif, from PGC) is resampled bilinearly onto a 10 m grid covering the
Flask outline, so every DEM lines up pixel for pixel. Cells where more than MASK_FRACTION of the 2 m
bitmask is flagged as edge or cloud are removed (PGC's masked DEM; the water bit is left alone so
supraglacial lakes survive). Some strips are mostly cloud: 23 Nov 2024 loses almost all of its area.
The site reads these grids whole in the browser to colour them, shade them, read elevations, draw
profiles and difference any two. The strips are NOT co-registered to each other.

The ortho images that come with the strips are Worldview imagery (NextView) and are not published.
build_rema.py adds every public REMA strip over Flask to the same index.

Writes, under data/dem/:
  local.json                  this step's strips
  index.json                  this step's and build_rema.py's strips together (see write_index)
  <strip>_10m_grid.tif        float32 Cloud Optimized GeoTIFF on the shared grid, nodata -9999
  orig/<file>                 symlinks to PGC's 2 m DEM, 10 m DEM, matchtag, bitmask and metadata
"""

import json
import re
from datetime import datetime

import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject

from common import AOI, DATA, DEM_DIRS, FLASK1, human, link_or_copy, write_json

OUT = DATA / "dem"
RES = 10.0
NODATA = -9999.0
MASK_BITS = 0b101  # bitmask bit 0 = edge, bit 2 = cloud (bit 1, water, is kept)
MASK_FRACTION = 0.2
MIN_COVER = 0.02  # REMA strips covering less of the box than this (after masking) are left out
FLASK1_RADIUS = 50.0  # REMA strips need data within this distance (m) of Flask 1, the AWS site
WIDTH = int(round((AOI[2] - AOI[0]) / RES))
HEIGHT = int(round((AOI[3] - AOI[1]) / RES))
TRANSFORM = from_origin(AOI[0], AOI[3], RES, RES)
ORIGINALS = {"dem": "2 m DEM", "dem_10m": "10 m DEM", "matchtag": "matchtag (2 m)", "bitmask": "bitmask (2 m)",
             "meta": "metadata"}
NAME = re.compile(r"(WV0\d|GE01|W[123]W[123])_(\d{8})_([0-9A-F]{16})_([0-9A-F]{16})_(\d+)m_v(\d+)")
FRAM_CREDIT = "DEM(s) created by the Polar Geospatial Center from DigitalGlobe, Inc. imagery."


def strip_files(folder):
    """{'dem': path, 'dem_10m': path, ...} for one strip folder (segment 1)."""
    files = {}
    for p in folder.iterdir():
        for kind, suffix in (("dem", "_dem.tif"), ("dem_10m", "_dem_10m.tif"), ("matchtag", "_matchtag.tif"),
                             ("bitmask", "_bitmask.tif"), ("meta", "_meta.txt")):
            if p.name.endswith(suffix) and "_seg1_" in p.name:
                files[kind] = p
    return files


def meta_fields(path):
    fields = {}
    for line in path.read_text(errors="ignore").splitlines():
        if "=" in line:
            k, v = (s.strip() for s in line.split("=", 1))
            fields.setdefault(k, v)
    return fields


def flagged_fraction(bits, src_transform, crs):
    """Fraction of each 10 m cell flagged as edge or cloud, from a bitmask array."""
    flagged = np.zeros((HEIGHT, WIDTH), dtype="float32")
    reproject(((bits & MASK_BITS) != 0).astype("float32"), flagged, src_transform=src_transform, src_crs=crs,
              src_nodata=None, dst_transform=TRANSFORM, dst_crs=crs, resampling=Resampling.average)
    return flagged


def covers_flask1(grid):
    """Whether the grid has elevations within FLASK1_RADIUS of Flask 1."""
    col = (FLASK1[0] - TRANSFORM.c) / RES
    row = (TRANSFORM.f - FLASK1[1]) / RES
    r = int(np.ceil(FLASK1_RADIUS / RES))
    window = grid[max(0, int(row) - r):int(row) + r + 1, max(0, int(col) - r):int(col) + r + 1]
    return bool((window != NODATA).any())


def mask_and_write(sid, grid, flagged, crs, description, min_cover=MIN_COVER, need_flask1=False):
    """Mask flagged cells, write the grid COG, and return its stats (None if too little is left)."""
    before = grid != NODATA
    masked = before & (flagged > MASK_FRACTION) if flagged is not None else np.zeros_like(before)
    cloud = float(masked.sum() / max(1, before.sum()))
    grid[masked] = NODATA
    valid = grid != NODATA
    cover = float(valid.mean())
    if cover < min_cover:
        print(f"  {sid}: covers {cover:.1%} of the box after masking, left out")
        return None
    if need_flask1 and not covers_flask1(grid):
        print(f"  {sid}: no data at Flask 1, left out")
        return None
    lo, hi = (float(v) for v in np.percentile(grid[valid], [1, 99]))
    out = OUT / f"{sid}_10m_grid.tif"
    profile = dict(driver="COG", width=WIDTH, height=HEIGHT, count=1, dtype="float32", crs=crs,
                   transform=TRANSFORM, nodata=NODATA, compress="DEFLATE", predictor=3, blocksize=512,
                   overview_resampling="average")
    with rasterio.open(out, "w", **profile) as dst:
        dst.write(grid, 1)
        dst.update_tags(1, DESCRIPTION=description)
    print(f"  {sid}: covers {cover:.0%} ({cloud:.0%} masked), {lo:.0f} to {hi:.0f} m, {human(out.stat().st_size)}")
    return {"cover": round(cover, 3), "masked": round(cloud, 3), "p1": round(lo, 1), "p99": round(hi, 1),
            "grid": f"data/dem/{out.name}", "grid_bytes": out.stat().st_size}


def write_index():
    """Merge the project's strips with the REMA strips (the project's copy wins where both exist)."""
    def load(name):
        path = OUT / name
        return json.loads(path.read_text()) if path.exists() else []
    local, rema = load("local.json"), load("rema.json")
    have = {e["id"] for e in local}
    strips = sorted(local + [e for e in rema if e["id"] not in have], key=lambda e: (e["date"], e["id"]))
    write_json(OUT / "index.json", {
        "crs": "EPSG:3031", "res": RES, "width": WIDTH, "height": HEIGHT, "nodata": NODATA,
        "bounds": [AOI[0], AOI[1], AOI[0] + WIDTH * RES, AOI[1] + HEIGHT * RES],
        "credit": FRAM_CREDIT,
        "note": "Strips are not co-registered to each other; differences include offsets of up to a few metres.",
        "masking": "Cells flagged as strip edge or cloud in PGC's bitmask are removed; the water flag is not applied.",
        "strips": strips,
    })
    print(f"index: {len(local)} project strips + {len(strips) - len(local)} REMA strips")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    folders = sorted({p.parent for d in DEM_DIRS for p in d.rglob("*_seg1_dem.tif")}, key=lambda p: p.name)
    entries = []
    for folder in folders:
        m = NAME.match(folder.name)
        if not m:
            print(f"  not a strip folder name, skipped: {folder.name}")
            continue
        sensor, date, cat1, cat2, _, version = m.groups()
        files = strip_files(folder)
        sid = f"{sensor}_{date}_{cat1}_{cat2}"
        grid = np.full((HEIGHT, WIDTH), NODATA, dtype="float32")
        with rasterio.open(files["dem_10m"]) as src:
            reproject(rasterio.band(src, 1), grid, src_nodata=src.nodata, dst_nodata=NODATA,
                      dst_transform=TRANSFORM, dst_crs=src.crs, resampling=Resampling.bilinear)
            crs = src.crs
        flagged = None
        if "bitmask" in files:
            with rasterio.open(files["bitmask"]) as src:
                flagged = flagged_fraction(src.read(1), src.transform, src.crs)
        stats = mask_and_write(sid, grid, flagged, crs,
                               f"Elevation (m) from PGC SETSM strip {folder.name}, resampled to 10 m",
                               min_cover=0.005)  # keep the project's own strips, however cloudy
        if stats is None:
            continue
        originals = {}
        for kind, label in ORIGINALS.items():
            if kind in files:
                link = link_or_copy(files[kind], OUT / "orig" / files[kind].name)
                originals[kind] = {"label": label, "path": f"data/dem/orig/{link.name}",
                                   "bytes": files[kind].stat().st_size}
        meta = meta_fields(files["meta"]) if "meta" in files else {}
        when = datetime.strptime(date, "%Y%m%d")
        entries.append({
            "id": sid, "strip": folder.name, "sensor": sensor, "date": f"{when:%Y-%m-%d}", "version": version,
            "source": "fram", "credit": FRAM_CREDIT, "originals": originals,
            "setsm": meta.get("SETSM Version", ""), **stats,
        })
    write_json(OUT / "local.json", entries)
    print(f"{len(entries)} project DEM strips written")
    write_index()


if __name__ == "__main__":
    main()
