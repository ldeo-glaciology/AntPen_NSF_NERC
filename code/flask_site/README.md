# Flask Glacier data site

A static website for viewing and sharing the FRAM team's Flask Glacier data:

- **Time series**: the Flask 1 weather station and GNSS charts in one list on one time axis, so they zoom and pan
  together.
  - Weather station: the corrected hourly product (Rohi, FRAM team; to 29 Sep 2026, when the station starts to
    tilt) with its logged, corrected and flag columns, the logger's station-health tables, and daily positive
    degree days from the corrected air temperature, charted with RACMO2's and ERA5's.
  - GNSS (site KL02): positions, detrended positions, speed, east and north velocity, flow direction and quality
    flags from Andrew Hoffman's TRACK solution, as delivered (no vertical velocity: the files have none). Version 2
    (26 Nov 2026) runs from 1 Dec 2024 to 7 Nov 2026, against base SGP1 to 2025 and SGP4 from 1 Jan 2026.
  - RACMO2 and ERA5: RACMO2.3p2 2 km daily 2 m temperature, precipitation, snowmelt and 10 m wind interpolated to
    Flask 1 (1979-2025), and positive degree days from RACMO2 and from the ERA5 file in the GNSS processing. RACMO2's
    temperature is drawn on the weather station's air temperature chart, and the degree days of all three on one
    chart. **All** shows the field record; **Since 1979** shows the whole model record.
  - Shown by default: positive degree days, GNSS east position (detrended, with the daily positions) and speed.
  - Dragging zooms every chart; **Previous zoom** steps back through earlier zooms (also in the All panels view), and
    each chart's **Y axis** button sets its limits (either end can be left to fit the data). Dragging the bar under a
    chart changes its height (double-click it for the default). Limits and heights are saved in the shared link. **Download data…** makes a CSV of any variables of either dataset over any time range.
- **Cameras**: every photo from the AWS camera (every 6 hours) and the pole camera (every hour, looking at the AWS),
  one or both side by side (**AWS** / **Pole** / **Both**, also in All panels), each at its photo nearest the
  selected time. Playback, filters (photo time, night/infrared) and ZIP downloads of a date range from either or both
  cameras at web size (or full resolution for the AWS camera), plus the AWS camera's 4K timelapse. The pole camera's
  originals (14.5 GB) are not put on the site (`"originals": False` in `build_camera.py`).
- **Satellite data**: two views, switched with **Imagery** / **DEMs** (also in All panels); their maps share one
  position, so the map stays put when switching.
  - **Imagery**: the Flask Landsat record (1973 onwards) and Worldview scenes at reduced resolution, in one
    time-ordered list browsed with one set of arrows (All / Landsat / Worldview narrows it; the cloud and sensor
    filters concern Landsat only; filtered-out scenes are grey on the timeline), on a
    polar stereographic map with the Flask outline and the AWS site. The Landsat band menu (also in All panels)
    picks the colour composite, the 15 m panchromatic band (Landsat 7, 8 and 9) or any single band; a scene without
    the chosen band shows its default one.
  - **DEMs**: the project's PGC strip DEMs plus the public REMA strips with data at Flask 1 (2011 onwards), on a
    shared 10 m grid, coloured and hillshaded in the browser, with differences between any two, a pointer readout,
    profiles (elevations, or each DEM minus A in difference mode) and the original files.

**All panels** (the default tab) shows the camera and satellite data on the left and the time series down the
right. A timeline across the
top shows when each dataset has data; picking a time there, or in any panel, moves every panel to it. The playback
bar steps back or forward one camera photo (or a day, week or month) or plays forward, and every panel follows.
The timeline zooms with the mouse wheel or a trackpad pinch (around the pointer), a double-click, or the −/+
buttons (around the selected time), from 1973 down to a single day, where each camera photo shows as a tick. A
sideways swipe, shift+wheel or dragging along the dates pans it; **Project years** and **Since 1973** reset it.
**Copy link to this view** makes a link that reopens the same tab, time, zoom and settings.

The imagery and DEM views share one layout: a source choice (All / Landsat / Worldview; All / FRAM / REMA), filters,
◀ ▶ arrows (and the ← → keys on that tab) that step one item through the filtered list and move the selected time to
it, then the downloads and the list itself. Items the filters hide are grey on the timeline. In the DEM panel, DEM A is
always the listed strip nearest the selected time (the arrows step A, skipping B); DEM B (for differences) stays where
it is put and starts on 25 Jan 2025, the first strip after the lake drained. By default the DEM list hides strips
covering under 10 % of the area or more than 50 % masked as cloud.

**Events** such as the lake drainage on 9 Jan 2025 are listed in `EVENTS` in `build/build_site.py`. Each is marked
on the timeline (click its label to jump there), shaded on the weather-station charts and tagged in the camera
caption.

Published at <https://dbf73v5lztbti.cloudfront.net/fram-flask/index.html>.

## Layout

```
code/flask_site/
  build/        Python steps that turn the raw data into the site's files
  web/          the page: index.html, css/, js/ (no build step; libraries come from jsDelivr)
  publish.sh    uploads the built site to the data-share bucket
```

The built site goes to `~/Documents/data/FRAM_flask_site` (set `FLASK_SITE_OUT` to change it). It is about 6 GB,
mostly the original camera photos and 2 m DEMs, which are symlinked rather than copied.

## Building

With the `pdem_tools` environment (it has csiio, rasterio, xarray, zarr and Pillow):

```bash
cd code/flask_site/build
python build_all.py                 # every step, then the site
python build_all.py aws landsat     # only some steps, then the site
```

| Step | Reads | Writes (`data/…`) |
|---|---|---|
| `aws` | the newest `Flask_AWS_hourly_YYYYMMDD.csv` (corrected product) and `Station_1.Daily_Stats.dat` / `Station_1.CH201_Data.dat` in `~/Documents/data/Flask 1 AWS` | chart data, a link to the product CSV, station-health and degree-day CSVs, NetCDF |
| `climate` | `data/rcm/flask_racmo2km_rechunked.zarr` (repo) and the ERA5 degree-day CSV in the GNSS folder | chart data, the RACMO series as CSV, a link to the ERA5 CSV |
| `gnss` | the TRACK solution's 5 min (one file per year), speed and daily CSVs in `~/Documents/data/Flask 1 - GNSS/TRACK_processing`, only as listed in its MANIFEST | chart data, links to the CSVs and README |
| `camera` | `~/Documents/data/AWS Camera` (zarr index + DCIM JPEGs) and `~/Documents/data/Pole Camera/DCIM` (EXIF times) | for each camera, 1280 px and 320 px WebP copies and links to originals (`data/camera`, `data/pole_camera`) |
| `landsat` | the published Flask Landsat record's `index.json` | a copy of its scene list |
| `worldview` | PGC deliveries under `remote sensing/worldview` | 4 m browse images, attributed JPEGs |
| `dem` | PGC strip DEMs (2024–25 order and Dec 2025 strip) | 10 m COGs on a shared grid, links to originals |
| `rema` | REMA strips with data at Flask 1, found with pdemtools, read from PGC's open-data bucket | 10 m COGs, links to PGC's files |
| `site` | `web/` and the steps' outputs | the page and `data/manifest.json` |

Camera and Worldview images that already exist are reused; pass `--force` to those steps to remake them.
After `landsat-record update flask_region` adds scenes, rerun the `landsat` step: that bucket sends no CORS
headers, so the page can't read the live scene list from another host.

### Data handling worth knowing

- **Times are UTC everywhere on the site.** The AWS hourly data use the corrected product's `timestamp_UTC` as
  delivered. Its times are the logger clock plus 6 hours from 10 Dec 2024 (plus 5 hours from 3 to 10 Dec 2024),
  which agrees with logger pressure against ERA5 and with the sun's position. `build_aws.py` therefore adds 6 hours
  to the logger's daily and power tables (`LOGGER_UTC_OFFSET`). Both camera clocks are UTC, as are the satellite
  times; GNSS files are in GPS time (UTC + 18 s), which `build_gnss.py` converts.
  - Until 10 Dec 2026 the site used UTC-3 (from the field notes) for the logger, which put every weather station
    time 3 hours early.
- **AWS degree days**: corrected hourly air temperatures above 0 °C, summed over each UTC day and divided by 24, for
  days with all 24 hours (`degree_days` in `build_aws.py`). The PDD chart is defined there too; its RACMO2 and
  ERA5 series name the climate step's tables (`climate.racmo`, `climate.era5`).
- **RACMO2**: the zarr subset's unit attributes are wrong (t2mcorr is K; precipcorr and snowmeltcorr mm w.e. per
  day; ff10mcorr m/s). `build_climate.py` interpolates bilinearly to Flask 1 and leaves days missing from the whole
  subset blank. Its positive degree days are the daily mean temperature above 0 °C; ERA5's are from hourly values.
- **GNSS** data are not reprocessed. `build_gnss.py` only converts GPS time to UTC (minus 18 s; the site's CSV
  downloads keep GPS time too), detrends the 5 min positions with the straight lines that the daily file's detrended
  columns remove (recovered from that file; it checks they are one line), and charts whole days left out of the
  speed at that day's hours of solutions. The processing README asks that Andrew Hoffman be asked before results
  from the solution are published.
  - It reads only the files the folder's `GNSS_SITE_1_KL02_TRACK_MANIFEST.txt` lists, and checks each one's sha256.
    A new version can leave superseded files in the folder: version 2 split the 5 min positions into one file per
    year and left version 1's single file (the same 2024-2025 rows) beside them, which would otherwise be read
    twice. The per-year files must each hold only their own year and must not overlap.
  - The solution's version comes from the README's `Version N, YYYY-MM-DD.` line; the site shows it on the About
    tab and in the CSV headers. Stale links in `data/gnss` are removed. **On publishing after a new version**, delete
    files the site no longer links from the bucket too (`s3 sync` does not delete): e.g. version 1's
    `data/gnss/GNSS_SITE_1_KL02_TRACK_5min_positions.csv`.
- **AWS hourly product** (corrections listed on the site's About tab): used as delivered; `build_aws.py` checks its
  columns, that times are whole hours, unique and in order, and that its local time is UTC-3 throughout. Its "top"
  wind is the logger's LowerWS channel and its 1.75 m arm wind the UpperWS channel. A newer
  `Flask_AWS_hourly_YYYYMMDD.csv` in the AWS folder is picked up by the next build.
- **AWS station-health tables** (daily diagnostics, CH201 power): pre-deployment rows dropped; -999 and ±inf
  missing.
- **csiio timestamps**: csiio can't read the Daily_Stats and CH201 interval units and adds each record's offset as
  seconds. `build_aws.py` turns those seconds back into days and hours respectively.
- **DEMs** are masked with PGC's bitmask (edge and cloud bits, not water). The 23 Nov 2024 strip is 96 % cloud.
  Strips are not co-registered, so differences carry offsets of a few metres. REMA strips are kept only if they have
  data within 50 m of Flask 1 after masking (14 of 69 in Nov 2026).
- **pdemtools search**: pdemtools 1.2.4 sends an empty `query={}` to PGC's STAC API, which now answers with a 500
  error. `build_rema.py` drops it; the fix in pdemtools is to pass `query=query or None` in `_search_index_stac`.
- **Worldview** (NextView licence): only reduced-resolution (4 m), non-georeferenced images with the copyright
  line are published. PGC asks for approval before NextView imagery is displayed publicly; get it before sharing
  the link widely. The DEMs' ortho images are imagery and are not published.

## Previewing locally

```bash
python3 code/flask_site/serve.py
```

then open <http://localhost:8765>.

## Publishing

```bash
code/flask_site/publish.sh --dryrun   # see what would change
code/flask_site/publish.sh            # upload and clear the CloudFront cache
```

The page code and indexes are uploaded with `Cache-Control: no-cache`, so visitors get updates on their next
visit; data files keep normal caching. The bucket (`antpen-data-share-374525045086`, eu-west-2) is private and
served read-only through CloudFront;
see `infra/data-share.yaml`. The site holds no credentials. If the AWS login has expired, run
`aws login --profile jkingslake`.
