"""Flask 1 AWS: the corrected hourly product and the logger's station-health tables, for the site's charts.

Hourly meteorology: the corrected hourly product (Rohi, FRAM team), Flask_AWS_hourly_YYYYMMDD.csv in AWS_DIR
(the newest by the date in its name), used as delivered:
  * times are its timestamp_UTC column (end of each hour); its timestamp_local_UTC-3 column is kept
  * logged, corrected and flag columns for air temperature, wind, shortwave in, longwave and snow
  * it ends on 29 Sep 2026, when the station starts to tilt
Its timestamps are the logger clock plus 6 hours from 10 Dec 2024 (plus 5 hours from 3 to 10 Dec 2024); the
corrections are summarised on the site's About tab.

Station health, from the logger's own tables (not in the corrected product):
  Station_1.Daily_Stats.dat   daily logger and SnowVUE diagnostics
  Station_1.CH201_Data.dat    hourly charge-controller (CH201) table
  * rows before the deployment (2 Dec 2024; the logger was tested in July 2024) are dropped
  * -999 and +/-inf become missing
  * times: the logger clock plus 6 hours, as in the corrected product
  * csiio mis-decodes their timestamps (it can't read the interval units, so the record offset within each
    TOB3 frame is added as seconds): Daily_Stats rows are fixed by turning the seconds into days, CH201 rows
    by turning them into hours

Positive degree days (PDD), for each UTC day: the corrected hourly air temperatures above 0 degC, summed and
divided by 24 (as for the ERA5 degree days in the GNSS processing). Hourly records are stamped at the end of
their hour, so the hour 23:00-24:00 counts for its own day. Only days with all 24 hours get a value.

Writes, under data/aws/:
  aws.json.gz                     every table, column-wise, for the charts (decompressed in the browser)
  Flask_AWS_hourly_YYYYMMDD.csv   a link to the corrected hourly product, as delivered
  flask1_aws_daily_stats.csv      daily logger / SnowVUE diagnostics
  flask1_aws_power.csv            hourly charge-controller (CH201) table
  flask1_aws_daily_pdd.csv        daily positive degree days from the corrected air temperature
  flask1_aws.nc                   all four tables in one NetCDF file
Files there from earlier builds (the cleaned and raw logger hourly CSVs) are removed.
"""

import re
import sys

import numpy as np
import pandas as pd
import xarray as xr
from csiio import read_csi_files

from common import AWS_DIR, DATA, clean_floats, human, link_or_copy, write_json

DEPLOYED = pd.Timestamp("2024-12-02 00:00")  # logger clock
LOGGER_UTC_OFFSET = pd.Timedelta(hours=-6)  # logger clock = UTC-6, as the corrected product's timestamps show
OUT = DATA / "aws"
PRODUCT = re.compile(r"Flask_AWS_hourly_(\d{8})\.csv")

UNIT_FIX = {"°c": "°C", "meters": "m", "Amp·Hr": "A h", "vdc": "V", "Deg": "°", "degrees": "°",
            "unitless": "", "RN": ""}

SW_FLAG = "0: as logged (rounded; night values below 0 set to 0); 1: corrected or estimated; 2: missing"
# The corrected product's columns: label, unit, decimals, description
HOURLY = {
    "T_air_TempVue_logged_C": ("Air temperature, TempVUE20 (as logged)", "°C", 3, ""),
    "T_air_corrected_C": ("Air temperature (corrected)", "°C", 3, "TempVUE20, with missing or bad hours filled (see the flag)"),
    "T_air_flag": ("Air temperature flag", "", 0, "0: as logged; 1: logged value missing, filled; 2: logged value bad, replaced"),
    "RH_pct_wrt_water": ("Relative humidity (with respect to water)", "%", 2, ""),
    "pressure_hPa": ("Air pressure", "hPa", 0, ""),
    "wind_speed_top_logged_ms": ("Wind speed, top of mast (as logged)", "m/s", 3, "The logger's LowerWS channel"),
    "wind_speed_top_corrected_ms": ("Wind speed, top of mast (corrected)", "m/s", 3, ""),
    "wind_dir_top_corrected_deg": ("Wind direction, top of mast (corrected)", "°", 1, "Direction the wind blows from"),
    "wind_flag": ("Wind flag", "", 0, "0: as logged; 1: logged speed 0 (sensor stuck), corrected speed estimated"),
    "wind_speed_arm_1p75m_ms": ("Wind speed, arm at 1.75 m", "m/s", 3, "The logger's UpperWS channel"),
    "SW_in_logged_Wm2": ("Shortwave in (as logged)", "W/m²", 2, ""),
    "SW_in_corrected_Wm2": ("Shortwave in (corrected)", "W/m²", 2, "Hours with rime or snow on the upper dome rebuilt from shortwave out and the clean daily albedo"),
    "SW_in_flag": ("Shortwave in flag", "", 0, SW_FLAG),
    "SW_out_Wm2": ("Shortwave out", "W/m²", 2, ""),
    "albedo_hourly_clean": ("Albedo, hourly (clean)", "", 4, ""),
    "albedo_daily_clean": ("Albedo, daily (clean)", "", 4, "One value per local (UTC-3) day"),
    "LW_in_logged_Wm2": ("Longwave in (as logged, without σT⁴)", "W/m²", 2, "The sensor signal: σT⁴ of the sensor body is not added"),
    "LW_in_corrected_provisional_Wm2": ("Longwave in (provisional)", "W/m²", 2, "Logged signal plus σT⁴, with the TempVUE20 air temperature standing in for the sensor body"),
    "LW_out_logged_Wm2": ("Longwave out (as logged, without σT⁴)", "W/m²", 2, "The sensor signal: σT⁴ of the sensor body is not added"),
    "LW_out_corrected_provisional_Wm2": ("Longwave out (provisional)", "W/m²", 2, "Logged signal plus σT⁴, with the TempVUE20 air temperature standing in for the sensor body"),
    "snow_depth_logged_m": ("Snow depth, SnowVUE (as logged)", "m", 3, ""),
    "surface_height_change_m": ("Surface height change", "m", 3, "From the first value (0); up is positive"),
    "surface_height_flag": ("Surface height flag", "", 0, "0: from the logged depth; 1: the logged value was missing or an outlier, replaced"),
}

# Logger tables: label, decimals, description (keys not listed get their field name as label and 3 decimals)
META = {
    "CR1XTmp_C_Max": ("Logger temperature (daily max)", 2, ""),
    "CR1XTmp_C_Min": ("Logger temperature (daily min)", 2, ""),
    "BaroTmpC_Max": ("Barometer temperature (daily max)", 2, ""),
    "BaroTmpC_Min": ("Barometer temperature (daily min)", 2, ""),
    "SV_IntTemp_Max": ("SnowVUE internal temperature (daily max)", 1, ""),
    "SV_IntTemp_Min": ("SnowVUE internal temperature (daily min)", 1, ""),
    "SV_IntRH_Max": ("SnowVUE internal RH (daily max)", 0, ""),
    "SV_IntRH_Min": ("SnowVUE internal RH (daily min)", 0, ""),
    "SV_Pitch_Max": ("SnowVUE pitch (daily max)", 2, ""),
    "SV_Pitch_Min": ("SnowVUE pitch (daily min)", 2, ""),
    "SV_Roll_Max": ("SnowVUE roll (daily max)", 2, ""),
    "SV_Roll_Min": ("SnowVUE roll (daily min)", 2, ""),
    "SV_SupVolt_Max": ("SnowVUE supply voltage (daily max)", 2, ""),
    "SV_SupVolt_Min": ("SnowVUE supply voltage (daily min)", 2, ""),
    "VBatt_Max": ("Battery voltage (max)", 2, ""),
    "VBatt_Min": ("Battery voltage (min)", 2, ""),
    "V_in_2_Max": ("Charge input voltage (max)", 2, "Charge source DC In 2"),
    "V_in_2_Min": ("Charge input voltage (min)", 2, ""),
    "Sys_Amp_hr_Tot": ("System charge (hourly total)", 3, ""),
    "Load_Amp_hr_Tot": ("Load charge (hourly total)", 3, ""),
    "Batt_Amp_hr_Tot": ("Battery charge (hourly total)", 3, ""),
}
PDD = {
    "PDD": ("Positive degree days, AWS", "°C d", 2, "Corrected hourly air temperature above 0 °C, summed over the UTC day and divided by 24"),
    "Hours": ("Hours of air temperature in the day", "h", 0, ""),
}

RACMO_NOTE = ("RACMO2: the daily mean 2 m temperature of RACMO2.3p2 at 2 km, interpolated to Flask 1 with no "
              "elevation correction (1979 to 2025; Since 1979 shows it all).")
# Charts on the site, in order. Each series is a column; "band" shades between a min and max column.
GROUPS = [
    # with RACMO2's daily mean at Flask 1 (the climate step's table) for comparison
    {"id": "air_temp", "title": "Air temperature", "unit": "°C", "table": "hourly", "zero": True,
     "note": "Weather station: TempVUE20, corrected (hours with a missing or bad logged value filled; see the flags "
             "chart). " + RACMO_NOTE,
     "series": [
        {"key": "T_air_corrected_C", "label": "AWS", "color": 0},
        {"key": "racmo_t2m", "label": "RACMO2 daily mean", "table": "climate.racmo", "color": 2, "width": 2,
         "gap": 129600, "near": 43200}]},
    {"id": "rh", "title": "Relative humidity", "unit": "%", "table": "hourly",
     "series": [{"key": "RH_pct_wrt_water", "label": "RH"}]},
    {"id": "wind", "title": "Wind speed (hourly mean)", "unit": "m/s", "table": "hourly",
     "note": "Top of the mast, corrected (hours when the sensor logged 0 are estimated), and the arm at 1.75 m.",
     "series": [{"key": "wind_speed_top_corrected_ms", "label": "Top"},
                {"key": "wind_speed_arm_1p75m_ms", "label": "Arm, 1.75 m"}]},
    {"id": "wind_dir", "title": "Wind direction (from)", "unit": "°", "table": "hourly", "points": True,
     "range": [0, 360], "series": [{"key": "wind_dir_top_corrected_deg", "label": "Top"}]},
    {"id": "pressure", "title": "Air pressure", "unit": "hPa", "table": "hourly",
     "series": [{"key": "pressure_hPa", "label": "Pressure"}]},
    {"id": "sw", "title": "Shortwave radiation", "unit": "W/m²", "table": "hourly",
     "note": "In, corrected: hours with rime or snow on the upper dome (shortwave out over in above 0.95) are rebuilt "
             "from shortwave out divided by the clean daily albedo. Rebuilt values probably read about 10-15 % high "
             "(albedo is higher under overcast or rime), and those below 10° sun elevation are low confidence.",
     "series": [{"key": "SW_in_corrected_Wm2", "label": "In, corrected", "color": 0},
                {"key": "SW_out_Wm2", "label": "Out", "color": 1},
                {"key": "SW_in_logged_Wm2", "label": "In, as logged", "color": 6}]},
    {"id": "albedo", "title": "Albedo (clean)", "unit": "", "table": "hourly", "range": [0, 1],
     "series": [{"key": "albedo_daily_clean", "label": "Daily", "color": 0},
                {"key": "albedo_hourly_clean", "label": "Hourly", "color": 1}]},
    {"id": "lw", "title": "Longwave radiation (provisional)", "unit": "W/m²", "table": "hourly",
     "note": "The logged signal plus σT⁴, with the TempVUE20 air temperature standing in for the CNR4 body "
             "temperature (its thermistor is in no file). Each kelvin of error is about 4.4 W/m². It matches Larsen C "
             "on average; in calm sun longwave in may read up to about 20-24 W/m² low (unconfirmed).",
     "series": [{"key": "LW_in_corrected_provisional_Wm2", "label": "In"},
                {"key": "LW_out_corrected_provisional_Wm2", "label": "Out"}]},
    {"id": "lw_logged", "title": "Longwave, as logged (without σT⁴)", "unit": "W/m²", "table": "hourly", "zero": True,
     "note": "The sensor signal as logged, before the body temperature's σT⁴ is added.",
     "series": [{"key": "LW_in_logged_Wm2", "label": "In"}, {"key": "LW_out_logged_Wm2", "label": "Out"}]},
    {"id": "snow", "title": "Surface height change (SnowVUE)", "unit": "m", "table": "hourly",
     "note": "From the first value; up is positive. Missing or outlying logged values are replaced (see the flags chart).",
     "series": [{"key": "surface_height_change_m", "label": "Surface height"}]},
    {"id": "snow_logged", "title": "Snow depth (SnowVUE, as logged)", "unit": "m", "table": "hourly",
     "series": [{"key": "snow_depth_logged_m", "label": "Snow depth"}]},
    {"id": "flags", "title": "Correction flags", "unit": "", "table": "hourly", "points": True, "pointSize": 4,
     "range": [-0.2, 2.2],
     "note": "0: as logged. Air temperature 1: logged value missing, filled; 2: logged value bad, replaced. Wind 1: "
             "logged 0, estimated. Shortwave in 1: corrected or estimated; 2: missing. Surface height 1: missing or "
             "outlier, replaced.",
     "series": [{"key": "T_air_flag", "label": "Air temperature"}, {"key": "wind_flag", "label": "Wind"},
                {"key": "SW_in_flag", "label": "Shortwave in"}, {"key": "surface_height_flag", "label": "Surface height"}]},
    {"id": "battery", "title": "Battery voltage", "unit": "V", "table": "power", "series": [
        {"key": "VBatt_Min", "label": "Battery", "band": ["VBatt_Min", "VBatt_Max"]}]},
    {"id": "charge_in", "title": "Charge input voltage", "unit": "V", "table": "power", "series": [
        {"key": "V_in_2_Min", "label": "DC in 2", "band": ["V_in_2_Min", "V_in_2_Max"]}]},
    {"id": "logger_temp", "title": "Logger & sensor temperatures (daily)", "unit": "°C", "table": "daily",
     "zero": True, "series": [
        {"key": "CR1XTmp_C_Min", "label": "Logger", "band": ["CR1XTmp_C_Min", "CR1XTmp_C_Max"]},
        {"key": "SV_IntTemp_Min", "label": "SnowVUE", "band": ["SV_IntTemp_Min", "SV_IntTemp_Max"]}]},
    {"id": "tilt", "title": "SnowVUE tilt (daily)", "unit": "°", "table": "daily", "zero": True,
     "note": "The corrected hourly record ends on 29 Sep 2026, when the station starts to tilt.", "series": [
        {"key": "SV_Pitch_Max", "label": "Pitch", "band": ["SV_Pitch_Min", "SV_Pitch_Max"]},
        {"key": "SV_Roll_Max", "label": "Roll", "band": ["SV_Roll_Min", "SV_Roll_Max"]}]},
    # Compared with the models: the "climate.*" tables are the site's RACMO2 and ERA5 data (build_climate.py)
    {"id": "pdd", "title": "Positive degree days", "unit": "°C d", "table": "pdd", "default": True,
     "note": "Weather station: corrected hourly air temperature above 0 °C, summed over each UTC day and divided by 24 "
             "(complete days only). ERA5 (from the GNSS processing): the same from hourly ERA5 temperatures at the "
             "site. RACMO2: the daily mean temperature above 0 °C, so it misses warm hours on days whose mean is "
             "below freezing.",
     "series": [{"key": "PDD", "label": "AWS", "color": 0},
                {"key": "racmo_pdd", "label": "RACMO2", "table": "climate.racmo", "color": 2},
                {"key": "era5_pdd", "label": "ERA5", "table": "climate.era5", "color": 6}]},
]

LOGGER_FILES = {"daily": "Station_1.Daily_Stats.dat", "power": "Station_1.CH201_Data.dat"}
TABLE_TITLES = {"hourly": "Hourly met (corrected product)", "daily": "Daily diagnostics",
                "power": "Hourly power (CH201)", "pdd": "Daily degree days"}


def product_file():
    """The newest corrected hourly product in AWS_DIR, and its date."""
    found = sorted((m[1], p) for p in AWS_DIR.iterdir() if (m := PRODUCT.fullmatch(p.name)))
    assert found, f"no Flask_AWS_hourly_YYYYMMDD.csv in {AWS_DIR}"
    for _, p in found[:-1]:
        print(f"  older product, not used: {p.name}")
    date, path = found[-1]
    return path, f"{date[:4]}-{date[4:6]}-{date[6:]}"


def read_product(path):
    df = pd.read_csv(path)
    expected = ["timestamp_UTC", "timestamp_local_UTC-3", *HOURLY]
    assert list(df.columns) == expected, f"{path.name}: columns differ from those expected:\n{list(df.columns)}"
    t = pd.to_datetime(df.pop("timestamp_UTC"), format="%Y-%m-%d %H:%M:%S")
    local = pd.to_datetime(df.pop("timestamp_local_UTC-3"), format="%Y-%m-%d %H:%M")
    assert (t - local == pd.Timedelta(hours=3)).all(), "local time is not UTC-3 throughout"
    df.index = pd.DatetimeIndex(t, name="time")
    assert df.index.is_unique and df.index.is_monotonic_increasing, "times repeat or are out of order"
    assert (df.index.minute == 0).all() and (df.index.second == 0).all(), "times not on the hour"
    return df


def read_logger(name):
    df, _ = read_csi_files(str(AWS_DIR / LOGGER_FILES[name]))
    units = {}
    renamed = {}
    for col in df.columns:
        m = re.match(r"(.+?) \((.*)\)$", col)
        key, unit = (m.group(1), m.group(2)) if m else (col, "")
        renamed[col] = key
        units[key] = UNIT_FIX.get(unit, unit)
    df = df.rename(columns=renamed).sort_index()
    df.index.name = "time"
    t = df.index.to_series()
    whole = t.dt.floor("min")
    offset = (t - whole).dt.total_seconds()
    if name == "daily":
        df.index = pd.DatetimeIndex(t.dt.normalize() + pd.to_timedelta(offset, unit="D"), name="time")
    elif name == "power":
        df.index = pd.DatetimeIndex(whole + pd.to_timedelta(offset, unit="h"), name="time")
    assert df.index.is_monotonic_increasing and df.index.is_unique, f"{name}: times not increasing"
    df = df.loc[DEPLOYED:].drop(columns=["RECORD"], errors="ignore")
    df.index = pd.DatetimeIndex(df.index - LOGGER_UTC_OFFSET, name="time")  # logger clock -> UTC
    num = df.select_dtypes("number").columns
    df[num] = df[num].replace([-999, np.inf, -np.inf], np.nan)
    return df, units


def degree_days(hourly):
    """Daily positive degree days from the corrected air temperature (UTC days with all 24 hours), timed at midday."""
    day = (hourly.index - pd.Timedelta(hours=1)).normalize()  # records are stamped at the end of their hour
    g = hourly["T_air_corrected_C"].groupby(day)
    out = pd.DataFrame({"Hours": g.count()})
    out.insert(0, "PDD", (g.apply(lambda t: t.clip(lower=0).sum()) / 24).where(out["Hours"] == 24))
    out.index = pd.DatetimeIndex(out.index + pd.Timedelta(hours=12), name="time")
    return out


def to_csv(df, units, path):
    out = df.copy()
    out.columns = [f"{c} [{units[c]}]" if units.get(c) else c for c in out.columns]
    out.index.name = "time_UTC"
    out.to_csv(path, date_format="%Y-%m-%d %H:%M:%S", float_format="%.6g")
    return path


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    path, date = product_file()
    hourly = read_product(path)
    print(f"hourly: {path.name} (product of {date}), {len(hourly)} rows, {hourly.index.min()} to {hourly.index.max()} UTC")
    tables, units, meta = {"hourly": hourly}, {}, {}
    for key, (label, unit, dec, desc) in {**HOURLY, **PDD}.items():
        units[key], meta[key] = unit, (label, dec, desc)
    for name in LOGGER_FILES:
        tables[name], u = read_logger(name)
        units.update(u)
        print(f"{name}: {len(tables[name])} rows, {tables[name].index.min()} to {tables[name].index.max()} UTC")
    tables["pdd"] = degree_days(hourly)
    print(f"pdd: {len(tables['pdd'])} days, {int(tables['pdd']['PDD'].notna().sum())} complete")

    payload = {"tables": {}, "variables": {}, "groups": GROUPS, "product": {"file": path.name, "date": date}}
    for name, df in tables.items():
        cols = {}
        for col in df.columns:
            if df[col].dtype == object:
                continue
            label, dec, desc = meta.get(col) or META.get(col, (col, 3, ""))
            cols[col] = clean_floats(df[col].to_numpy(dtype="float64"), dec)
            payload["variables"][col] = {"label": label, "unit": units.get(col, ""), "table": name,
                                         "description": desc, "decimals": dec}
        payload["tables"][name] = {"title": TABLE_TITLES[name], "time": df.index.as_unit("s").asi8.tolist(),
                                   "columns": cols}
    payload["range"] = [int(min(t["time"][0] for t in payload["tables"].values())),
                        int(max(t["time"][-1] for t in payload["tables"].values()))]

    downloads = {
        "hourly": link_or_copy(path, OUT / path.name),
        "daily": to_csv(tables["daily"], units, OUT / "flask1_aws_daily_stats.csv"),
        "power": to_csv(tables["power"], units, OUT / "flask1_aws_power.csv"),
        "pdd": to_csv(tables["pdd"], units, OUT / "flask1_aws_daily_pdd.csv"),
    }

    ds = xr.Dataset()
    for name, df in tables.items():
        dim = f"time_{name}"
        sub = df.copy()
        sub.index.name = dim
        for col in sub.columns:
            label, _, desc = meta.get(col) or META.get(col, (col, 3, ""))
            values = sub[col].astype(str) if sub[col].dtype == object else sub[col].astype("float32")
            ds[col] = xr.DataArray(values.to_numpy(), dims=dim, coords={dim: sub.index.to_numpy()},
                                   attrs={"long_name": label, "units": units.get(col, ""),
                                          **({"comment": desc} if desc else {}), "table": name})
        ds[dim].attrs.update({"long_name": f"time ({name} table), UTC", "time_zone": "UTC"})
    ds.attrs = {
        "title": "Flask 1 automatic weather station (Flask Glacier, Antarctic Peninsula)",
        "project": "FRAM (NSF-NERC AntPen)",
        "station": "Campbell Scientific CR1000X, Station_1",
        "location_epsg3031": "x=-2370639.6, y=1224806.1",
        "hourly": f"corrected hourly product {path.name} (Rohi, FRAM team), as delivered; ends 29 Sep 2026",
        "time": "UTC. Hourly: the product's timestamp_UTC (end of each hour). Daily and power tables: the logger "
                "clock plus 6 hours.",
    }
    nc = OUT / "flask1_aws.nc"
    ds.to_netcdf(nc, encoding={v: {"zlib": True, "complevel": 4} for v in ds.data_vars if ds[v].dtype != object})
    downloads["netcdf"] = nc

    for old in OUT.iterdir():  # downloads of earlier builds: the cleaned and raw logger hourly CSVs
        if old.name != "aws.json.gz" and old not in downloads.values() and old.suffix in (".csv", ".nc"):
            print(f"  removed {old.name} (from an earlier build)")
            old.unlink()
    payload["downloads"] = {k: {"path": f"data/aws/{p.name}", "bytes": p.stat().st_size}
                            for k, p in downloads.items()}
    out = write_json(OUT / "aws.json.gz", payload, gz=True)
    print(f"wrote {out} ({human(out.stat().st_size)})")
    for k, v in payload["downloads"].items():
        print(f"  {k}: {v['path']} ({human(v['bytes'])})")


if __name__ == "__main__":
    sys.exit(main())
