"""Build the data and Landsat images for the Flask 1 spring-weather scroll page.

Reads the Flask 1 AWS hourly table, cuts it to the page's window, and renders every Landsat
scene of the Flask region from the same weeks (from the ldeo-glaciology Landsat record) to WebP.
Writes presentations/flask1_spring_2026/data.json and img/*.webp next to index.html.

Run with the pdem_tools env (it has csiio, rasterio and Pillow):

    python code/aws/flask1_spring_page.py [--cache DIR]

--cache keeps the downloaded Landsat band files between runs.
"""

import argparse
import json
import tempfile
import urllib.request
from pathlib import Path

import numpy as np
import pandas as pd
import rasterio
from csiio import read_csi_files
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "presentations" / "flask1_spring_2026"
AWS_FILE = Path("/Users/jkingslake/Documents/data/Flask 1 AWS/Station_1.Hourly.dat")
RECORD = "https://storage.googleapis.com/ldeo-glaciology/landsat/flask_region"

# Logger clock, as recorded. The window runs one month back from the day after the landing.
START = pd.Timestamp("2026-10-15 00:00")
END = pd.Timestamp("2026-11-17 00:00")

# Flask 1 (AWS, GNSS, cameras), EPSG:3031, from code/field_planning/site_projection_2026.ipynb.
FLASK1 = (-2370639.6, 1224806.1)

# Landsat Collection 2 L1 DN -> top-of-atmosphere reflectance (the same rescaling for every OLI band),
# then one fixed stretch for all scenes so cloud and snow brightness compare between dates.
REFL_MULT, REFL_ADD = 2.0e-5, -0.1
STRETCH = (0.0, 1.2)
GAMMA = 1.6


def load_aws():
    df, _ = read_csi_files(str(AWS_FILE))
    df.columns = [c.split(" ")[0] for c in df.columns]
    df = df.sort_index().loc[START:END]
    snow = df["Snow_Depth"]
    # The sonic ranger drops out in November (readings of -8 m and similar). Drop hours more than
    # 5 cm from the 9-hour running median; the storm's rise (up to ~3 cm/h) passes through intact.
    median = snow.rolling(9, center=True, min_periods=3).median()
    good = (snow - median).abs() < 0.05
    snow = snow.where(good)
    zero = snow.loc[: START + pd.Timedelta(hours=23)].median()
    print(f"snow depth: dropped {(~good).sum()} spiky hours; zeroed at {zero:.3f} m")
    return pd.DataFrame({
        "snow": (snow - zero) * 100,  # cm change since the first day
        "temp": df["AirTmpC_Avg"],
        "sw": df["SW_IN"].clip(lower=0),
    })


def fetch(url, dest):
    if not dest.exists():
        with urllib.request.urlopen(url) as r:
            dest.write_bytes(r.read())
    return dest


def render_scene(scene, cache):
    sun = np.radians(scene["sun"])
    bands = []
    for band in ("red", "green", "blue"):
        path = fetch(f"{RECORD}/{scene['id']}/{scene['id']}_{band}.tif", cache / f"{scene['id']}_{band}.tif")
        with rasterio.open(path) as src:
            dn = src.read(1).astype("float32")
        bands.append((REFL_MULT * dn + REFL_ADD) / np.sin(sun))
    valid = dn > 0
    rgb = np.clip((np.stack(bands, -1) - STRETCH[0]) / (STRETCH[1] - STRETCH[0]), 0, 1) ** (1 / GAMMA)
    rgba = np.dstack([np.round(rgb * 255).astype("uint8"), (valid * 255).astype("uint8")])
    name = f"img/{scene['datetime'][:10]}_{scene['id'][:4]}.webp"
    Image.fromarray(rgba, "RGBA").save(OUT / name, quality=82, method=6)
    return name


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", type=Path, default=None)
    args = parser.parse_args()
    cache = args.cache or Path(tempfile.mkdtemp())
    cache.mkdir(parents=True, exist_ok=True)
    (OUT / "img").mkdir(parents=True, exist_ok=True)

    aws = load_aws()
    t0 = START
    hours = ((aws.index - t0) / pd.Timedelta(hours=1)).astype(int).tolist()

    with urllib.request.urlopen(f"{RECORD}/index.json") as r:
        index = json.load(r)
    scenes = []
    for s in index["scenes"]:
        when = pd.Timestamp(s["datetime"]).tz_localize(None)
        if not (START <= when < END) or "rgb" not in s["images"]:
            continue
        bounds = s["images"]["rgb"]["bounds"]
        scenes.append({
            "id": s["id"],
            "platform": s["platform"].replace("_", " ").title(),
            "utc": s["datetime"],
            "date": s["datetime"][:10],
            # Placed at midday on the acquisition date: the logger clock is not UTC.
            "hour": int((pd.Timestamp(s["datetime"][:10]) - t0) / pd.Timedelta(hours=1)) + 12,
            "img": render_scene(s, cache),
            "station": [
                (FLASK1[0] - bounds[0]) / (bounds[2] - bounds[0]),
                (bounds[3] - FLASK1[1]) / (bounds[3] - bounds[1]),
            ],
            "width_km": (bounds[2] - bounds[0]) / 1000,
        })
        print(f"  {s['id']}  {s['datetime']}  -> {scenes[-1]['img']}")

    def series(col, nd):
        return [None if pd.isna(v) else round(float(v), nd) for v in aws[col]]

    data = {
        "start": t0.isoformat(),
        "hours_total": int((END - START) / pd.Timedelta(hours=1)),
        "hours": hours,
        "snow": series("snow", 1),
        "temp": series("temp", 1),
        "sw": series("sw", 0),
        "scenes": scenes,
    }
    (OUT / "data.json").write_text(json.dumps(data, separators=(",", ":")))
    print(f"wrote {OUT / 'data.json'}: {len(hours)} hours ({aws.index[0]} to {aws.index[-1]}), {len(scenes)} scenes")

    # Numbers quoted in the page's captions.
    daily = aws.resample("D").agg({"snow": "median", "temp": ["min", "max"], "sw": "max"})
    print(daily.round(1).to_string())


if __name__ == "__main__":
    main()
