"""Flask 1 GNSS (site KL02): the TRACK positions and speeds as delivered, ready for the site's charts.

The data are not reprocessed. Read from GNSS_DIR (Andrew Hoffman's TRACK_processing folder):
  GNSS_SITE_1_KL02_TRACK_5min_positions_YYYY.csv  median east/north/up of the 30 s solutions in each 5 min bin,
                                                  one file per year (from version 2)
  GNSS_SITE_1_KL02_TRACK_speed_3d_savgol.csv      horizontal velocity (3 d Savitzky-Golay), every 6 h
  GNSS_SITE_1_KL02_TRACK_daily_positions.csv      daily positions, detrended positions and quality flags
  GNSS_SITE_1_KL02_TRACK_README.txt               how they were made (its first lines give the version)
  GNSS_SITE_1_KL02_TRACK_MANIFEST.txt             size and sha256 of every file of the delivery

Only files listed in the MANIFEST are read, and each must match its sha256. This keeps out files that a new
version superseded but that are still in the folder (version 2 left version 1's single 5 min file, which
holds the same 2024-2025 rows as the per-year files).

Writes, under data/gnss/:
  gnss.json.gz   the three tables, column-wise, for the charts (decompressed in the browser)
  links to the CSVs and the README, the complete files offered on the site (stale links are removed)

Added for display only:
  * times go from GPS time to UTC (minus 18 s); the site's CSV downloads keep GPS time too
  * detrended 5 min positions: the 5 min east/north/up minus the straight lines that the daily file's
    detrended columns take out. The lines are recovered from that file (east_m - east_detrended_m is the
    line at each daily epoch), so both sets are detrended alike.
  * a whole day left out of the speed (left_out_of_speed "offset" or "untested") is charted at that
    day's hours of solutions (epochs x 30 s), beside the hours the speed left out on other days
"""

import hashlib
import re
import sys

import numpy as np
import pandas as pd

from common import DATA, GNSS_DIR, clean_floats, human, link_or_copy, write_json

OUT = DATA / "gnss"
SITE = "GNSS_SITE_1_KL02_TRACK"
FILES = {
    "speed": f"{SITE}_speed_3d_savgol.csv",
    "daily": f"{SITE}_daily_positions.csv",
    "readme": f"{SITE}_README.txt",
}
MANIFEST = f"{SITE}_MANIFEST.txt"
POS5 = re.compile(rf"{SITE}_5min_positions_(\d{{4}})\.csv")  # the 5 min positions, one file per year
GPS_MINUS_UTC = pd.Timedelta(seconds=18)
YEAR = 365.25 * 86400  # the processing's year

TABLES = {
    # name: title, seconds between records, longest gap (s) a line is drawn across
    "pos5": ("5 min positions", 300, 1800),
    "speed": ("Speed (every 6 h)", 21600, 32400),
    "daily": ("Daily positions", 86400, 2 * 86400),
}

# key in the site's data: (table, column in the source file, label, unit, decimals, description)
VARIABLES = {
    "east_m": ("pos5", "east_m", "East position (5 min)", "m", 4, "Median of the 30 s solutions in the bin"),
    "north_m": ("pos5", "north_m", "North position (5 min)", "m", 4, "Median of the 30 s solutions in the bin"),
    "up_m": ("pos5", "up_m", "Up position (5 min)", "m", 4, "Height change of the mark, not surface elevation change"),
    "east_detrended_m": ("pos5", None, "East position, detrended (5 min)", "m", 4, "East minus the daily file's line"),
    "north_detrended_m": ("pos5", None, "North position, detrended (5 min)", "m", 4, "North minus the daily file's line"),
    "up_detrended_m": ("pos5", None, "Up position, detrended (5 min)", "m", 4, "Up minus the daily file's line"),
    "base": ("pos5", "base", "Base station", "", None, "SGP1 to 31 Dec 2025, SGP4 from 1 Jan 2026"),
    "solutions": ("pos5", "solutions", "Solutions in the bin", "", 0, "30 s solutions in the 5 min bin (at most 10)"),
    "fixed_solutions": ("pos5", "fixed_solutions", "Fully fixed solutions in the bin", "", 0, "Solutions with every ambiguity fixed"),
    "speed_m_per_yr": ("speed", "speed_m_per_yr", "Horizontal speed", "m/yr", 3, "365.25 d years"),
    "east_m_per_yr": ("speed", "east_m_per_yr", "East velocity", "m/yr", 3, ""),
    "north_m_per_yr": ("speed", "north_m_per_yr", "North velocity", "m/yr", 3, ""),
    "azimuth_deg": ("speed", "azimuth_deg", "Flow direction", "°", 2, "Clockwise from north"),
    "window_fraction_used": ("speed", "window_fraction_used", "Fraction of the fit window used", "", 2, "Fraction of a full window of 5 min samples that the robust fit kept"),
    "daily_east_m": ("daily", "east_m", "East position (daily)", "m", 4, ""),
    "daily_north_m": ("daily", "north_m", "North position (daily)", "m", 4, ""),
    "daily_up_m": ("daily", "up_m", "Up position (daily)", "m", 4, ""),
    "daily_east_detrended_m": ("daily", "east_detrended_m", "East position, detrended (daily)", "m", 4, ""),
    "daily_north_detrended_m": ("daily", "north_detrended_m", "North position, detrended (daily)", "m", 4, ""),
    "daily_up_detrended_m": ("daily", "up_detrended_m", "Up position, detrended (daily)", "m", 4, ""),
    "daily_base": ("daily", "base", "Base station (daily)", "", None, ""),
    "fixed_fraction": ("daily", "fixed_fraction", "Fully fixed fraction", "", 3, "Fraction of the day's solutions with every ambiguity fixed"),
    "epochs": ("daily", "epochs", "Solutions (30 s) in the day", "", 0, ""),
    "hours_left_out_of_speed": ("daily", "hours_left_out_of_speed", "Hours left out of the speed", "h", 0, "Hours more than 40 mm off the daily track"),
    "left_out_of_speed": ("daily", "left_out_of_speed", "Day left out of the speed", "", None, "offset or untested"),
    "whole_day_left_out_h": ("daily", None, "Whole day left out of the speed (its hours of solutions)", "h", 1, "Added for the chart: epochs x 30 s on days left out"),
}

LINE = {"det": "Minus the record-mean velocity (one straight line per component through the daily positions, as in the "
        "daily file's detrended columns): the departure from the mean motion, not a filter. The lines are refitted "
        "whenever the record grows: measure an event against the days around it, not against zero."}
DAILY = ("Dots: the daily positions, detrended, from the daily file (each day's robust median, which leaves out "
         "the excursions).")
# the daily positions drawn as dots over a 5 min chart: a series from another table of this dataset
DAILY_DOTS = {"label": "Daily", "table": "daily", "points": True, "pointSize": 5, "ink": True, "near": 43200}
FIVE_MIN = ("Median of the 30 s solutions in each 5 min bin. Spans of several hours can sit 0.05-0.4 m off while "
            "ambiguities are unfixed; the daily positions and the speed leave these out.")
BASES = ("Solved against SGP1 (51 km away) to 31 Dec 2025 and against SGP4 (100 km) from 1 Jan 2026, with no offset "
         "applied at the change.")
NORTH_STEP = "The change of base puts a step of 3-5 mm south into the north positions at 1 January 2026."
UP_2026 = ("Do not interpret the 2026 vertical: the mark goes down faster from late January 2026 (about 1.6 m/yr, "
           "against 1.0 in 2024-2025) and the cause is not yet known. Expect a step of 6-9 mm at the change of base "
           "on 1 January 2026.")
VEL_STEP = ("Across 31 Dec 2025 - 1 Jan 2026 (the change of base) the north velocity and the flow direction are off by "
            "about 0.7 m/yr and 1.5°, the speed by at most 0.2 m/yr.")
FIXING = ("Against SGP4 (from 1 Jan 2026, 100 km away) far fewer ambiguities fix (daily median 0.11, against 0.74 in "
          "2025), so in 2026 these counts cannot be used to screen the positions.")

# Charts on the site, in order (the page groups them into sections). "color" picks the series colour,
# so east, north and up keep theirs from chart to chart.
GROUPS = [
    {"id": "pos_east", "title": "East position", "unit": "m", "table": "pos5", "note": f"{FIVE_MIN} {BASES}",
     "series": [{"key": "east_m", "label": "East", "color": 0}]},
    {"id": "pos_north", "title": "North position", "unit": "m", "table": "pos5", "note": f"{FIVE_MIN} {BASES} {NORTH_STEP}",
     "series": [{"key": "north_m", "label": "North", "color": 1}]},
    {"id": "pos_up", "title": "Up position", "unit": "m", "table": "pos5",
     "note": f"Height change of the mark, not surface elevation change: it includes downslope advection. {UP_2026} {FIVE_MIN}",
     "series": [{"key": "up_m", "label": "Up", "color": 2}]},
    {"id": "det_east", "title": "East position, detrended", "unit": "m", "table": "pos5", "default": True,
     "note": f"{LINE['det']} {FIVE_MIN} {DAILY}",
     "series": [{"key": "east_detrended_m", "label": "5 min", "color": 0}, {**DAILY_DOTS, "key": "daily_east_detrended_m"}]},
    {"id": "det_north", "title": "North position, detrended", "unit": "m", "table": "pos5",
     "note": f"{LINE['det']} {NORTH_STEP} {FIVE_MIN} {DAILY}",
     "series": [{"key": "north_detrended_m", "label": "5 min", "color": 1}, {**DAILY_DOTS, "key": "daily_north_detrended_m"}]},
    {"id": "det_up", "title": "Up position, detrended", "unit": "m", "table": "pos5",
     "note": f"{UP_2026} {LINE['det']} {FIVE_MIN} {DAILY}",
     "series": [{"key": "up_detrended_m", "label": "5 min", "color": 2}, {**DAILY_DOTS, "key": "daily_up_detrended_m"}]},
    {"id": "speed", "title": "Horizontal speed", "unit": "m/yr", "table": "speed", "default": True,
     "note": "Slope of a quadratic fitted to the east and north positions within 1.5 days either side (3 d "
             "Savitzky-Golay), every 6 h. Values 6 h apart share most of their window; time short events from "
             f"the positions. {VEL_STEP} There is no vertical velocity in the files.",
     "series": [{"key": "speed_m_per_yr", "label": "Speed", "color": 6}]},
    {"id": "vel_east", "title": "East velocity", "unit": "m/yr", "table": "speed",
     "series": [{"key": "east_m_per_yr", "label": "East", "color": 0}]},
    {"id": "vel_north", "title": "North velocity", "unit": "m/yr", "table": "speed", "note": VEL_STEP,
     "series": [{"key": "north_m_per_yr", "label": "North", "color": 1}]},
    {"id": "azimuth", "title": "Flow direction", "unit": "°", "table": "speed",
     "note": f"Direction of the horizontal velocity, clockwise from north. {VEL_STEP}",
     "series": [{"key": "azimuth_deg", "label": "Direction"}]},
    {"id": "fixed_5min", "title": "Solutions per 5 min", "unit": "", "table": "pos5", "range": [0, 10.5],
     "note": f"30 s solutions in each 5 min bin (at most 10), and how many had every ambiguity fixed. {FIXING}",
     "series": [{"key": "solutions", "label": "All"}, {"key": "fixed_solutions", "label": "Fully fixed"}]},
    {"id": "fixed_daily", "title": "Fully fixed fraction, daily", "unit": "", "table": "daily",
     "range": [0, 1], "dots": True,
     "note": f"Fraction of each day's 30 s solutions with every ambiguity fixed. {FIXING}",
     "series": [{"key": "fixed_fraction", "label": "Fixed fraction"}]},
    {"id": "epochs", "title": "Solutions per day", "unit": "", "table": "daily", "dots": True,
     "note": "30 s solutions in each GPS day (2,880 for a full day).",
     "series": [{"key": "epochs", "label": "Solutions"}]},
    {"id": "window", "title": "Speed fit: fraction of window used", "unit": "", "table": "speed", "range": [0.5, 1.02],
     "note": "Fraction of a full window of 5 min samples that the robust fit kept. No speed is given where less "
             "than 60 % of a window, or a quarter on either side, is left.",
     "series": [{"key": "window_fraction_used", "label": "Window used"}]},
    {"id": "left_out", "title": "Left out of the speed, daily", "unit": "h", "table": "daily", "points": True, "pointSize": 5,
     "note": "Hours more than 40 mm off the track through the daily positions (excursions), and whole days left "
             "out (offset: wrong ambiguities all day; untested: too few neighbouring days), drawn at that day's "
             "hours of solutions.",
     "series": [{"key": "hours_left_out_of_speed", "label": "Hours left out"},
                {"key": "whole_day_left_out_h", "label": "Whole day left out"}]},
]


def delivery():
    """The files of the delivery: {name: sha256} from the MANIFEST, each checked against the file in the folder."""
    listed = {}
    for line in (GNSS_DIR / MANIFEST).read_text().splitlines()[1:]:
        size, sha, name = line.split(maxsplit=2)
        listed[name] = sha
    return listed


def checked(name, listed):
    """The path of a file of the delivery, after checking it against the MANIFEST."""
    assert name in listed, f"{name} is not in {MANIFEST}: not part of this delivery"
    path = GNSS_DIR / name
    sha = hashlib.sha256(path.read_bytes()).hexdigest()
    assert sha == listed[name], f"{name} does not match its sha256 in {MANIFEST}"
    return path


def read(path, **kw):
    df = pd.read_csv(path, parse_dates=["time_gps"], **kw)
    df.index = pd.DatetimeIndex(df.pop("time_gps") - GPS_MINUS_UTC, name="time")  # GPS time -> UTC
    assert df.index.is_monotonic_increasing and df.index.is_unique, f"{path.name}: times not increasing"
    return df


def read_pos5(paths):
    """The per-year 5 min files as one table, checking that each holds only its own year (GPS time) and that
    together they neither overlap nor repeat a time."""
    parts = []
    for year, path in sorted(paths.items()):
        df = read(path)
        gps_years = set((df.index + GPS_MINUS_UTC).year)
        assert gps_years == {year}, f"{path.name}: rows from {sorted(gps_years)}, not only {year}"
        parts.append(df)
        print(f"  {path.name}: {len(df)} rows")
    pos5 = pd.concat(parts)
    assert pos5.index.is_monotonic_increasing and pos5.index.is_unique, "5 min files overlap"
    return pos5


def version(readme):
    """(number, date) from the README's 'Version N, YYYY-MM-DD.' line."""
    m = re.search(r"^Version (\d+), (\d{4}-\d{2}-\d{2})\.", readme.read_text(), re.M)
    assert m, "no 'Version N, YYYY-MM-DD.' line in the README"
    return {"number": int(m[1]), "date": m[2]}


def runs(times, labels):
    """[{base, range: [first, last]}] for each run of one label (the base station) through the record."""
    out = []
    for t, b in zip(times, labels):
        if out and out[-1]["base"] == b:
            out[-1]["range"][1] = t
        else:
            out.append({"base": b, "range": [t, t]})
    return out


def daily_lines(daily):
    """The straight lines (value at t=0, slope per second) that the daily file's detrended columns remove."""
    t = (daily.index - pd.Timestamp("2025-01-01")).total_seconds().to_numpy()
    lines = {}
    for c in ("east", "north", "up"):
        line = (daily[f"{c}_m"] - daily[f"{c}_detrended_m"]).to_numpy()
        slope, at0 = np.polyfit(t, line, 1)
        worst = np.abs(line - (at0 + slope * t)).max()
        assert worst < 2e-4, f"{c}: the daily detrending is not one straight line (off by {worst:.4f} m)"
        lines[c] = (at0, slope)
    return lines


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    listed = delivery()
    paths = {k: checked(f, listed) for k, f in FILES.items()}
    years = {int(m[1]): checked(name, listed) for name in listed if (m := POS5.fullmatch(name))}
    assert years, f"no 5 min position files in {MANIFEST}"
    ignored = sorted(p.name for p in GNSS_DIR.glob(f"{SITE}_5min_positions*.csv") if p.name not in listed)
    if ignored:
        print(f"  not in {MANIFEST}, so not read: {', '.join(ignored)}")
    for y, p in years.items():
        paths[f"pos5_{y}"] = p
    ver = version(paths["readme"])
    print(f"TRACK solution version {ver['number']} of {ver['date']}")

    pos5 = read_pos5(years)
    speed = read(paths["speed"])
    daily = read(paths["daily"], keep_default_na=False, na_values=[""])
    daily["left_out_of_speed"] = daily["left_out_of_speed"].replace("", np.nan)
    assert daily["date"].is_unique, "daily: a date appears twice"
    bad = set(pos5["base"]) | set(daily["base"])
    assert bad <= {"SGP1", "SGP4"}, f"unknown base stations: {bad}"

    lines = daily_lines(daily)
    t5 = (pos5.index - pd.Timestamp("2025-01-01")).total_seconds().to_numpy()
    for c, (at0, slope) in lines.items():
        pos5[f"{c}_detrended_m"] = pos5[f"{c}_m"] - (at0 + slope * t5)
    whole = daily["left_out_of_speed"].notna()
    daily["whole_day_left_out_h"] = (daily["epochs"] * 30 / 3600).where(whole)

    frames = {"pos5": pos5, "speed": speed, "daily": daily}
    payload = {"tables": {}, "variables": {}, "groups": GROUPS, "version": ver,
               "lines": {c: round(float(s * YEAR), 3) for c, (_, s) in lines.items()}}  # m/yr, for the About tab
    for name, (title, step, gap) in TABLES.items():
        df = frames[name]
        cols = {}
        for key, (table, src, label, unit, dec, desc) in VARIABLES.items():
            if table != name:
                continue
            column = df[src or key]
            if dec is None:
                cols[key] = [None if pd.isna(v) else str(v) for v in column]
            else:
                cols[key] = clean_floats(column.to_numpy(dtype="float64"), dec)
            payload["variables"][key] = {"label": label, "unit": unit, "table": name, "description": desc,
                                         "decimals": dec, "name": src or key}
        payload["tables"][name] = {"title": title, "step": step, "gap": gap,
                                   "time": df.index.as_unit("s").asi8.tolist(), "columns": cols}
        print(f"{name}: {len(df)} rows, {df.index.min()} to {df.index.max()} UTC")
    payload["range"] = [min(t["time"][0] for t in payload["tables"].values()),
                        max(t["time"][-1] for t in payload["tables"].values())]

    payload["bases"] = runs(payload["tables"]["pos5"]["time"], payload["tables"]["pos5"]["columns"]["base"])
    print(f"bases: {[(b['base'], str(pd.Timestamp(b['range'][0], unit='s').date()), str(pd.Timestamp(b['range'][1], unit='s').date())) for b in payload['bases']]}")

    downloads = {k: link_or_copy(p, OUT / p.name) for k, p in paths.items()}
    for old in OUT.iterdir():  # links to files of an earlier delivery (version 1's single 5 min file)
        if old.is_symlink() and old not in downloads.values():
            print(f"  removed stale link {old.name}")
            old.unlink()
    payload["downloads"] = {k: {"path": f"data/gnss/{p.name}", "bytes": p.stat().st_size} for k, p in downloads.items()}
    path = write_json(OUT / "gnss.json.gz", payload, gz=True)
    print(f"detrending lines (m/yr): {payload['lines']}")
    print(f"wrote {path} ({human(path.stat().st_size)})")


if __name__ == "__main__":
    sys.exit(main())
