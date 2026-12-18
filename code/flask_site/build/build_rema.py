"""REMA strip DEMs: every public PGC SETSM strip over Flask, on the same 10 m grid as the project's DEMs.

The strips are found with pdemtools (pdt.search over PGC's STAC catalogue) and read straight from PGC's
public bucket: each strip's 2 m Cloud Optimized GeoTIFF is read at READ_RES m (GDAL uses the file's
overviews, so only a small part is downloaded), averaged onto the shared 10 m grid, and masked with the
strip's bitmask exactly like build_dem.py. Downloads on the site link PGC's own 2 m files.

Only strips with elevations at Flask 1 (the AWS site, within FLASK1_RADIUS after masking) are kept.
Strips that duplicate the project's own PGC order (same image pair) are left to build_dem.py.

pdemtools 1.2.4 sends an empty `query={}` with its STAC search, which PGC's API now answers with a 500
error; search() below drops it.

Writes data/dem/rema.json and <strip>_10m_grid.tif files, then rewrites data/dem/index.json.
Existing grids are reused; pass --force to fetch every strip again.
"""

import argparse
import json
import math
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd
import rasterio
from affine import Affine
from pystac_client import Client
from rasterio.warp import Resampling, reproject
from rasterio.windows import Window, from_bounds

from build_dem import (HEIGHT, NODATA, OUT, TRANSFORM, WIDTH, covers_flask1, flagged_fraction, mask_and_write,
                       write_index)
from common import AOI, write_json

READ_RES = 5.0
PAD = 50.0
WORKERS = 6
GDAL_ENV = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
                GDAL_HTTP_MAX_RETRY="5", GDAL_HTTP_RETRY_DELAY="2", GDAL_HTTP_MULTIRANGE="YES",
                GDAL_HTTP_MERGE_CONSECUTIVE_RANGES="YES", VSI_CACHE="TRUE")
REMA_CREDIT = ("REMA strip DEM provided by the Byrd Polar and Climate Research Center and the Polar Geospatial "
               "Center (Howat et al., 2019, doi:10.5194/tc-13-665-2019). DEMs produced using data from "
               "DigitalGlobe, Inc.")
FILES = {"href_dem": "2 m DEM", "href_mask": "bitmask (2 m)", "href_matchtag": "matchtag (2 m)",
         "href_metadata": "metadata"}


def search():
    """pdt.search, without the empty STAC query that PGC's API rejects."""
    import pdemtools as pdt

    original = Client.search

    def patched(self, *args, **kwargs):
        if kwargs.get("query") == {}:
            kwargs.pop("query")
        return original(self, *args, **kwargs)

    Client.search = patched
    try:
        return pdt.search(dataset="rema", bounds=AOI)
    finally:
        Client.search = original


def read_window(href, resampling):
    """The strip over the Flask box at READ_RES m: (array, transform, crs, nodata), or None."""
    with rasterio.open(href) as src:
        w = from_bounds(AOI[0] - PAD, AOI[1] - PAD, AOI[2] + PAD, AOI[3] + PAD, transform=src.transform)
        c0, r0 = max(0, math.floor(w.col_off)), max(0, math.floor(w.row_off))
        c1 = min(src.width, math.ceil(w.col_off + w.width))
        r1 = min(src.height, math.ceil(w.row_off + w.height))
        if c1 <= c0 or r1 <= r0:
            return None
        win = Window(c0, r0, c1 - c0, r1 - r0)
        step = READ_RES / abs(src.res[0])
        out_w, out_h = max(1, round(win.width / step)), max(1, round(win.height / step))
        data = src.read(1, window=win, out_shape=(out_h, out_w), resampling=resampling)
        transform = src.window_transform(win) * Affine.scale(win.width / out_w, win.height / out_h)
        return data, transform, src.crs, src.nodata


def content_length(url):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=30) as r:
            return int(r.headers.get("Content-Length", 0)) or None
    except Exception:
        return None


def strip_id(row):
    seg = row["title"].rsplit("_seg", 1)[-1]
    return row["pairname"] if seg == "1" else f"{row['pairname']}_seg{seg}"


def process(row, force, previous):
    sid = strip_id(row)
    grid_path = OUT / f"{sid}_10m_grid.tif"
    if not force and sid in previous and grid_path.exists():
        with rasterio.open(grid_path) as src:
            if covers_flask1(src.read(1)):
                return previous[sid]
        print(f"  {sid}: no data at Flask 1, left out")
        return None
    with rasterio.Env(**GDAL_ENV):
        dem = read_window(row["href_dem"], Resampling.average)
        if dem is None:
            return None
        data, transform, crs, nodata = dem
        grid = np.full((HEIGHT, WIDTH), NODATA, dtype="float32")
        reproject(data.astype("float32"), grid, src_transform=transform, src_crs=crs,
                  src_nodata=nodata if nodata is not None else -9999.0, dst_transform=TRANSFORM, dst_crs=crs,
                  dst_nodata=NODATA, resampling=Resampling.average)
        mask = read_window(row["href_mask"], Resampling.nearest)
        flagged = flagged_fraction(mask[0], mask[1], crs) if mask is not None else None
    stats = mask_and_write(sid, grid, flagged, crs, f"Elevation (m) from REMA strip {row['title']}, resampled to 10 m",
                           need_flask1=True)
    if stats is None:
        return None
    sensor = row["pairname"].split("_")[0]
    return {
        "id": sid, "strip": row["title"], "sensor": sensor, "date": row["date"], "version": "s2s041",
        "source": "rema", "credit": REMA_CREDIT,
        "originals": {k.replace("href_", ""): {"label": label, "path": row[k], "bytes": content_length(row[k])}
                      for k, label in FILES.items() if isinstance(row.get(k), str)},
        "cloud_percent": row.get("cloud_area_percent"), "rmse": row.get("rmse"), **stats,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true", help="fetch every strip again")
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)

    gdf = search()
    rows = pd.DataFrame(gdf.drop(columns="geometry"))
    rows["date"] = pd.to_datetime(rows["pdt_datetime1"]).dt.strftime("%Y-%m-%d")
    print(f"{len(rows)} REMA strips intersect the Flask box")
    local = {e["id"] for e in json.loads((OUT / "local.json").read_text())} if (OUT / "local.json").exists() else set()
    rows = rows[~rows.apply(strip_id, axis=1).isin(local)]
    print(f"{len(rows)} after leaving out the project's own strips")
    previous = {}
    if (OUT / "rema.json").exists():
        previous = {e["id"]: e for e in json.loads((OUT / "rema.json").read_text())}

    def safe(row):
        try:
            return process(row, args.force, previous)
        except Exception as err:  # one bad strip shouldn't stop the rest
            print(f"  {row['title']}: failed ({type(err).__name__}: {err})")
            return None

    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        entries = [e for e in pool.map(safe, [r for _, r in rows.iterrows()]) if e]
    entries.sort(key=lambda e: (e["date"], e["id"]))
    for e in entries:  # numpy/pandas scalars -> plain JSON
        for k in ("cloud_percent", "rmse"):
            v = e.get(k)
            e[k] = None if v is None or (isinstance(v, float) and math.isnan(v)) else round(float(v), 2)
    write_json(OUT / "rema.json", entries)
    print(f"{len(entries)} REMA strips written")
    write_index()


if __name__ == "__main__":
    main()
