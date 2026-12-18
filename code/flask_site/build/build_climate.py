"""RACMO2.3p2 (2 km) at Flask 1 and the ERA5 degree days from the GNSS processing, daily, for the time series.

Reads:
  RACMO_ZARR   RACMO2.3p2 at 2 km, statistically downscaled from 27 km (Noel et al. 2023) and forced by ERA5:
               daily fields for 1979-2025 from Brice Noel (IMAU), cut to a box around Flask on CryoCloud
               (code/rcm/racmo_2km_daily_1979-2025.ipynb). The variables' unit attributes are wrong; from Brice's
               notes, t2mcorr is K, precipcorr and snowmeltcorr are mm w.e. per day, and ff10mcorr is m/s (an
               experimental downscaled wind speed).
  GNSS_DIR / GNSS_SITE_1_KL02_TRACK_era5_degree_days.csv   ERA5 at the site (via the Open-Meteo archive, at
               400 m) per UTC day, from Andrew Hoffman's GNSS processing.

Writes, under data/climate/:
  climate.json.gz              both tables, column-wise, for the charts
  flask1_racmo2km_daily.csv    the RACMO series at Flask 1
  a link to the ERA5 CSV

Method:
  * RACMO at Flask 1 is the bilinear interpolation between the four 2 km cells around it, with no correction for
    elevation. Days missing from the whole subset stay missing.
  * RACMO positive degree days are the daily mean 2 m temperature above 0 degC (so a day with a few hours above
    freezing but a mean below counts 0). ERA5's, from the CSV, are hourly temperatures above 0 degC summed and
    divided by 24.
  * Daily values are charted at midday UTC.
"""

import sys

import numpy as np
import pandas as pd
import xarray as xr

from common import DATA, FLASK1, GNSS_DIR, RACMO_ZARR, clean_floats, human, link_or_copy, write_json

OUT = DATA / "climate"
ERA5_CSV = "GNSS_SITE_1_KL02_TRACK_era5_degree_days.csv"
MIDDAY = pd.Timedelta(hours=12)

# key: (table, column in the CSV/source, label, unit, decimals, description)
VARIABLES = {
    "racmo_t2m": ("racmo", "t2m", "2 m air temperature, daily mean (RACMO2)", "°C", 2, ""),
    "racmo_precip": ("racmo", "precip", "Precipitation (RACMO2)", "mm w.e./day", 2, ""),
    "racmo_melt": ("racmo", "snowmelt", "Snowmelt (RACMO2)", "mm w.e./day", 2, ""),
    "racmo_wind": ("racmo", "ff10m", "10 m wind speed, daily mean (RACMO2)", "m/s", 2, "Experimental downscaled wind speed"),
    "racmo_pdd": ("racmo", "pdd", "Positive degree days (RACMO2)", "°C d", 2, "Daily mean 2 m temperature above 0 °C"),
    "era5_pdd": ("era5", "positive_degree_days_C_d", "Positive degree days (ERA5)", "°C d", 2, "Hourly 2 m temperature above 0 °C, summed and divided by 24"),
    "era5_t_mean": ("era5", "mean_temperature_2m_C", "2 m air temperature, daily mean (ERA5)", "°C", 2, ""),
    "era5_t_max": ("era5", "max_temperature_2m_C", "2 m air temperature, daily max (ERA5)", "°C", 2, ""),
    "era5_rain": ("era5", "rain_mm", "Rain (ERA5)", "mm", 1, ""),
    "era5_hours": ("era5", "hours", "Hours of ERA5 data in the day", "h", 0, ""),
}
TABLES = {"racmo": "RACMO2.3p2, daily", "era5": "ERA5 degree days, daily"}

RACMO = ("RACMO2.3p2 at 2 km (Noël et al., 2023), forced by ERA5, interpolated to Flask 1 from the four "
         "surrounding 2 km cells; no elevation correction.")
# RACMO2's temperature (on the air temperature chart) and degree days (on the positive degree days chart) are
# charted with the weather station's (build_aws.py)
GROUPS = [
    {"id": "racmo_precip", "title": "Precipitation, RACMO2", "unit": "mm w.e./day", "table": "racmo", "note": RACMO,
     "series": [{"key": "racmo_precip", "label": "RACMO2", "color": 0}]},
    {"id": "racmo_melt", "title": "Snowmelt, RACMO2", "unit": "mm w.e./day", "table": "racmo", "note": RACMO,
     "series": [{"key": "racmo_melt", "label": "RACMO2", "color": 2}]},
    {"id": "racmo_wind", "title": "Wind speed at 10 m, RACMO2 daily mean", "unit": "m/s", "table": "racmo",
     "note": RACMO + " An experimental downscaled wind speed.",
     "series": [{"key": "racmo_wind", "label": "RACMO2", "color": 6}]},
]


def racmo_at_flask1():
    ds = xr.open_zarr(RACMO_ZARR)
    x, y = FLASK1
    cells = ds.sel(x=slice(x - 2000, x + 2000), y=slice(y - 2000, y + 2000))
    assert cells.sizes["x"] == 2 and cells.sizes["y"] == 2, "Flask 1 is not inside the RACMO subset"
    p = ds.interp(x=x, y=y).load()  # bilinear; NaN on days missing from the subset
    df = pd.DataFrame({
        "t2m": p.t2mcorr.to_numpy() - 273.15,
        "precip": p.precipcorr.to_numpy(),
        "snowmelt": p.snowmeltcorr.to_numpy(),
        "ff10m": p.ff10mcorr.to_numpy(),
    }, index=pd.DatetimeIndex(p.time.to_numpy(), name="date"))
    df["pdd"] = df["t2m"].clip(lower=0)
    return df


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    racmo = racmo_at_flask1()
    era5 = pd.read_csv(GNSS_DIR / ERA5_CSV, parse_dates=["date_utc"], index_col="date_utc")
    frames = {"racmo": racmo, "era5": era5}
    for name, df in frames.items():
        missing = df.isna().sum()
        print(f"{name}: {len(df)} days, {df.index.min():%Y-%m-%d} to {df.index.max():%Y-%m-%d}; "
              f"missing days: {missing[missing > 0].to_dict() or 'none'}")

    payload = {"tables": {}, "variables": {}, "groups": GROUPS}
    for name, title in TABLES.items():
        df = frames[name]
        cols = {}
        for key, (table, src, label, unit, dec, desc) in VARIABLES.items():
            if table != name:
                continue
            cols[key] = clean_floats(df[src].to_numpy(dtype="float64"), dec)
            payload["variables"][key] = {"label": label, "unit": unit, "table": name, "description": desc,
                                         "decimals": dec, "name": src}
        payload["tables"][name] = {"title": title, "step": 86400,
                                   "time": (df.index + MIDDAY).as_unit("s").asi8.tolist(), "columns": cols}
    payload["range"] = [min(t["time"][0] for t in payload["tables"].values()),
                        max(t["time"][-1] for t in payload["tables"].values())]
    payload["missing"] = {k: int(v) for k, v in racmo.isna().sum().items()}
    payload["ranges"] = {k: [t["time"][0], t["time"][-1]] for k, t in payload["tables"].items()}
    assert era5.index.is_unique and era5.index.is_monotonic_increasing, "ERA5: a day twice or out of order"

    csv = OUT / "flask1_racmo2km_daily.csv"
    out = racmo.rename(columns={"t2m": "t2m [degC]", "precip": "precip [mm w.e./day]", "snowmelt": "snowmelt [mm w.e./day]",
                                "ff10m": "ff10m [m/s]", "pdd": "pdd [degC d]"})
    with open(csv, "w") as f:
        f.write(f"# RACMO2.3p2 2 km (Noel et al. 2023, forced by ERA5; data from Brice Noel, IMAU), daily, bilinearly "
                f"interpolated to Flask 1 (EPSG:3031 x={FLASK1[0]}, y={FLASK1[1]}). pdd = daily mean t2m above 0 degC.\n")
        out.to_csv(f, date_format="%Y-%m-%d", float_format="%.3f")
    downloads = {"racmo": csv, "era5": link_or_copy(GNSS_DIR / ERA5_CSV, OUT / ERA5_CSV)}
    payload["downloads"] = {k: {"path": f"data/climate/{p.name}", "bytes": p.stat().st_size} for k, p in downloads.items()}
    path = write_json(OUT / "climate.json.gz", payload, gz=True)
    print(f"wrote {path} ({human(path.stat().st_size)})")


if __name__ == "__main__":
    sys.exit(main())
