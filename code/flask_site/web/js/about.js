// About & downloads: what the data are, how they were processed, credits, and every complete file.
import { el, fmtDate, fmtTime, human, loadJSON } from "./util.js";

export async function init(root, manifest) {
  const [dem, wv] = await Promise.all([loadJSON("data/dem/index.json"), loadJSON("data/worldview/index.json")]);
  const m = manifest;
  const a = (href, text, attrs = {}) => el("a", { href, ...attrs }, text);
  const row = (label, href, bytes, note = "") => el("tr", {}, el("td", {}, a(href, label, { download: "" })), el("td", {}, note), el("td", { class: "size" }, human(bytes)));
  const table = (...rows) => el("table", {}, el("thead", {}, el("tr", {}, el("th", {}, "File"), el("th", {}, "Notes"), el("th", {}, "Size"))), el("tbody", {}, ...rows));
  const d = m.aws.downloads, g = m.gnss.downloads, c = m.climate.downloads;
  const fram = dem.strips.filter((s) => s.source === "fram"), rema = dem.strips.filter((s) => s.source === "rema");

  root.replaceChildren(
    el("h2", {}, "Flask Glacier field data"),
    el("p", {}, "Data from the ", a("https://ldeo-glaciology.github.io/AntPen_NSF_NERC/", "FRAM project"),
      " (Flow Response of Antarctic Ice to Meltwater; NSF–NERC) on Flask Glacier, Antarctic Peninsula: the Flask 1 automatic weather station (AWS), its two cameras and GNSS receiver, regional climate model and reanalysis output at the site, satellite images and elevation models. ",
      "Pick a time on the timeline at the top and every tab follows it. ", el("b", {}, "Copy link to this view"), " makes a link that opens the same tab at the same time, zoom and settings."),
    el("p", {}, `Built ${fmtTime(m.built)} UTC.`),

    el("h2", {}, "Times"),
    el("p", {}, "Every time on this site is UTC. The weather station's hourly data are the corrected product's UTC times (the end of each hour); the logger clock itself runs 6 hours behind UTC, so its daily and power tables are shifted forward 6 hours. Both camera clocks are set to UTC, and satellite acquisition times are UTC. GNSS times are GPS time in the delivered files, which runs 18 s ahead of UTC: the site takes the 18 s off, and its GNSS CSV downloads give both. Elevation models are dated by their acquisition day."),

    el("h2", {}, "Weather station (Flask 1 AWS)"),
    el("p", {}, `Campbell Scientific CR1000X logger, deployed ${fmtDate(m.aws.spans[0][0])}. The hourly meteorology is the corrected hourly product of ${fmtDate(Date.parse(m.aws.product.date + "T00:00:00Z") / 1000)} (Rohi, FRAM team), as delivered, from ${fmtDate(m.aws.spans[0][0])} to ${fmtDate(m.aws.spans.at(-1)[1])}: the record ends on 29 Sep 2026, when the station starts to tilt. It gives the logged value, the corrected value and a flag for air temperature, wind, shortwave in and surface height, and both for longwave. The logger's daily diagnostics and hourly power tables (to ${fmtDate(m.aws.range[1])}) are not part of it; the site shows them for station health.`),
    el("h3", {}, "Corrections"),
    el("ul", {},
      el("li", {}, "Timestamps: an earlier 2026 export had shifted stamps (−2 h, then −3 h) and missing rows. They are corrected against the December 2024 field file, and the solar peak now falls where it should: the times are the logger clock plus 6 hours (plus 5 hours from 3 to 10 Dec 2024)."),
      el("li", {}, "Shortwave in: rime or snow on the upper dome gave bad values (shortwave out over in above 0.95). Those hours are flagged and about 660 of them (4 % of the record) rebuilt from shortwave out divided by a clean daily albedo."),
      el("li", {}, "Albedo: clean hourly and daily series."),
      el("li", {}, "Longwave: the logged values are the sensor signal without the σT⁴ term of the sensor body. σT⁴ is added using the TempVUE20 air temperature (provisional). It matches Larsen C well on average (bias −0.5 W/m²)."),
      el("li", {}, "Air temperature, wind and surface height: hours with missing, stuck or outlying logged values are filled or replaced, and flagged."),
    ),
    el("h3", {}, "Not yet solved"),
    el("ul", {},
      el("li", {}, "The rebuilt shortwave-in hours probably read about 10–15 % too high, because albedo is higher under overcast or rime. Rebuilt values below 10° sun elevation are low confidence."),
      el("li", {}, "Longwave body temperature: the CNR4 thermistor is in no file, so the air temperature stands in for it. Each kelvin of error is about 4.4 W/m². The error looks small in wind and may be larger in calm sun, where longwave in reads up to about 20–24 W/m² below Larsen C (unconfirmed)."),
    ),
    el("p", {}, "Positive degree days, for each UTC day: the corrected hourly air temperatures above 0 °C, summed and divided by 24, as for the ERA5 degree days below. Only days with all 24 hours get a value. The Time series tab charts them with RACMO2's and ERA5's."),
    el("p", {}, "Daily and power tables: rows before the deployment are dropped, and -999 and ±inf are missing. Their timestamps are rebuilt from the TOB3 frames (the reader added each record's offset as seconds instead of days or hours)."),
    table(
      row("Hourly met, corrected product", d.hourly.path, d.hourly.bytes, "CSV as delivered: logged, corrected and flag columns; UTC and UTC-3 times"),
      row("Daily diagnostics", d.daily.path, d.daily.bytes, "CSV, from the logger"),
      row("Hourly power", d.power.path, d.power.bytes, "CSV, from the logger"),
      row("Daily positive degree days", d.pdd.path, d.pdd.bytes, "CSV, from the corrected air temperature"),
      row("All four tables", d.netcdf.path, d.netcdf.bytes, "NetCDF"),
    ),
    el("p", {}, "Any subset of variables over any time range: Time series tab, ", el("b", {}, "Download data…"), "."),

    el("h2", {}, "GNSS (Flask 1, site KL02)"),
    el("p", {}, `Kinematic positions of the GNSS receiver at Flask 1, charted with the weather station on the Time series tab, from ${fmtDate(m.gnss.range[0])} to ${fmtDate(m.gnss.range[1])}, processed by Andrew Hoffman with GAMIT/GLOBK TRACK 1.53 (version ${m.gnss.version.number} of the solution, ${fmtDate(Date.parse(m.gnss.version.date + "T00:00:00Z") / 1000)}): every 30 s, with ambiguities resolved afresh each GPS day, against the continuous GNSS station SGP1 (51 km away) to 31 Dec 2025, and against SGP4 (Cape Alexander, 100 km away) from 1 Jan 2026, when SGP1 stopped recording. The README says which days are still to come.`),
    el("p", {}, "East, north and up are of the mark, from its first position, in metres. East and north are true directions at the site; up is the height change of the mark, which includes downslope advection, not surface elevation change. They carry a steady-base correction: the daily network coordinates of the base wander by centimetres, so each day is referred to the base moving on a straight line."),
    el("p", {}, "The panel shows the files as delivered: the 5 min positions (the median of the 30 s solutions in each bin), the daily positions and their detrended values, and the horizontal velocity from a 3-day Savitzky–Golay fit every 6 hours (following Hoffman et al., 2020). The files give no vertical velocity. The site adds two things for display: the 5 min positions detrended with the same straight lines as the daily file's detrended columns ",
      `(east ${m.gnss.lines.east}, north ${m.gnss.lines.north}, up ${m.gnss.lines.up} m/yr, recovered from that file), and whole days left out of the speed drawn at that day's hours of solutions.`),
    el("h3", {}, "Caveats from the processing notes"),
    el("ul", {},
      el("li", {}, "Spans of several hours can sit 0.05–0.4 m off while ambiguities are unfixed (at least 1 h on about a quarter of the days). The formal sigmas do not show this: use the daily positions or the speed rather than single 5 min values."),
      el("li", {}, "The speed leaves out days with wrong ambiguities all day (offset), days with too few neighbours to test (untested), and hours more than 40 mm off the daily track. Its 3-day window spreads short events: time them from the positions."),
      el("li", {}, "Absolute heights are about 17 mm too low (an antenna-model error). It is constant, so displacements and speeds are not affected. Ocean tide loading is not applied, so the vertical carries the base station's ocean tide."),
      el("li", {}, "The change of base on 1 Jan 2026 has no offset applied: expect a vertical step of 6–9 mm and a step of 3–5 mm south there, and north velocity and flow direction off by about 0.7 m/yr and 1.5° across 31 Dec–1 Jan. Against SGP4 far fewer ambiguities fix (median daily fixed fraction 0.11 in 2026, against 0.74 in 2025), so in 2026 the solution counts cannot be used to screen positions."),
      el("li", {}, "Do not interpret the 2026 vertical: the mark goes down faster from late January 2026 (about 1.6 m/yr, against 1.0 in 2024–2025), and the cause is not yet known."),
      el("li", {}, "The detrending lines are refitted whenever the record grows (east moved by up to 0.41 m between versions 1 and 2): measure an event against the days around it, not against zero."),
      el("li", {}, "No data from 29 May to 13 Jul 2025 (winter power loss), 29 May to 15 Jul 2026 (winter) and on a few other days; the README lists them all."),
    ),
    table(
      ...Object.keys(g).filter((k) => k.startsWith("pos5_")).sort().map((k) => row(`5 min positions, ${k.slice(5)}`, g[k].path, g[k].bytes, "CSV, GPS time")),
      row("Speed, 3 d Savitzky–Golay, every 6 h", g.speed.path, g.speed.bytes, "CSV, GPS time"),
      row("Daily positions, detrended positions and flags", g.daily.path, g.daily.bytes, "CSV, GPS time"),
      row("Processing notes", g.readme.path, g.readme.bytes, "README: methods, columns, gaps and known problems"),
    ),
    el("p", {}, "Any subset of variables over any time range: Time series tab, ", el("b", {}, "Download data…"), ". The 30 s positions and TRACK's daily files are with the project team."),
    el("p", {}, el("b", {}, "Credit: "), "base stations SGP1 and SGP4, operated by Durham University (SGP4 data from the EarthScope Consortium archive); IGS final orbits; GAMIT/GLOBK and TRACK (MIT)."),

    el("h2", {}, "Climate model and reanalysis (RACMO2, ERA5)"),
    el("p", {}, `Daily RACMO2.3p2 at 2 km (Noël et al., 2023; statistically downscaled from 27 km and forced by ERA5) from ${fmtDate(m.climate.ranges.racmo[0])} to ${fmtDate(m.climate.ranges.racmo[1])}, provided by Brice Noël (IMAU): 2 m air temperature, precipitation, snowmelt and 10 m wind speed (an experimental downscaled product). `,
      "The site interpolates each day bilinearly to Flask 1 from the four surrounding 2 km cells, with no correction for elevation. ",
      `Days missing from the whole local subset are left blank (${m.climate.missing.t2m} days of temperature, ${m.climate.missing.precip} of precipitation, ${m.climate.missing.ff10m} of wind speed, mostly in blocks of a few weeks).`),
    el("p", {}, `Positive degree days: RACMO2's are the daily mean 2 m temperature above 0 °C. ERA5's (${fmtDate(m.climate.ranges.era5[0])} to ${fmtDate(m.climate.ranges.era5[1])}) come from the GNSS processing: hourly 2 m temperature at the site (ERA5 via the Open-Meteo archive, at 400 m) above 0 °C, summed and divided by 24, so they count warm hours on days whose mean is below freezing. ERA5 is a 0.25° reanalysis: it says when it was warm, not how much melted.`),
    el("p", {}, "On the Time series tab, RACMO2's temperature is on the weather station's air temperature chart and its degree days on the positive degree days chart, for comparison; precipitation, snowmelt and wind are under RACMO2 and ERA5. ", el("b", {}, "All"), " there shows the field record; ", el("b", {}, "Since 1979"), " shows the whole model record."),
    table(
      row("RACMO2 at Flask 1, daily", c.racmo.path, c.racmo.bytes, "CSV: t2m, precipitation, snowmelt, 10 m wind, positive degree days"),
      row("ERA5 degree days at Flask 1, daily", c.era5.path, c.era5.bytes, "CSV, from the GNSS processing"),
    ),
    el("p", {}, el("b", {}, "Credit: "), "RACMO2.3p2 2 km data courtesy of Brice Noël (IMAU, Utrecht University); ERA5 from the Copernicus Climate Change Service, via Open-Meteo."),

    el("h2", {}, "Cameras"),
    el("p", {}, "The Cameras tab shows the AWS camera, the pole camera, or both side by side, each at its photo nearest the selected time. Stepping and playing by camera photo, and the photo-time and night filters, follow the cameras shown."),
    el("h3", {}, "AWS camera"),
    el("p", {}, `SpyPoint FORCE-PRO-S trail camera on the AWS: ${m.camera.count.toLocaleString()} photos (3840 × 2160) every 6 hours from ${fmtDate(m.camera.range[0])} to ${fmtDate(m.camera.range[1])}. Times are the EXIF times (UTC), checked against the stamp burned into each photo. Night photos are grey infrared shots; they are flagged automatically from their lack of colour and can be hidden.`),
    m.camera.video ? table(row("Timelapse, 13:00 and 19:00 UTC photos, 4K", m.camera.video.path, m.camera.video.bytes, "MP4")) : null,
    el("h3", {}, "Pole camera"),
    el("p", {}, `A second SpyPoint FORCE-PRO-S on a pole, looking across the AWS: ${m.pole.count.toLocaleString()} photos (3840 × 2160) every hour from ${fmtDate(m.pole.range[0])} to ${fmtDate(m.pole.range[1])}, with no photos between 05:00 UTC on 2 April and 16:00 on 8 April 2025. Times are the EXIF times (UTC), which match the stamp burned into each photo. Night photos are flagged as for the AWS camera. The site has web-size copies (1280 × 720) only; the originals are with the project team.`),
    el("p", {}, "Single photos and date ranges of either camera or both download from the Cameras tab, as a ZIP: at web size, or as originals for the AWS camera."),

    el("h2", {}, "Landsat"),
    el("p", {}, `Every Landsat Collection 2 Level-1 scene over Flask since 1973 (${m.landsat.length.toLocaleString()} scenes), from the `,
      a(m.landsatViewer, "LDEO Flask Landsat record", { target: "_blank", rel: "noopener" }), " built with ",
      a("https://github.com/ldeo-glaciology/landsat-record", "landsat-record", { target: "_blank", rel: "noopener" }),
      ". Each band is cropped to Flask at native resolution as a Cloud Optimized GeoTIFF; the Satellite data tab links them. Landsat data are public domain, courtesy of the U.S. Geological Survey."),

    el("h2", {}, "Worldview imagery"),
    el("p", {}, `${wv.scenes.length} Maxar Worldview scenes over Flask (${fmtDate(Date.parse(wv.scenes[0].t) / 1000)} to ${fmtDate(Date.parse(wv.scenes.at(-1).t) / 1000)}), supplied by the Polar Geospatial Center under the NextView licence. `,
      `They are shown here at ${wv.res} m, about a tenth of their resolution, as plain images: the licence does not allow full-resolution imagery on a public website. Each scene's parts are mosaicked over the Flask outline and contrast-stretched per band (${"0.5–99.8"} percentiles).`),
    el("p", {}, el("b", {}, "Licence: "), "Imagery © DigitalGlobe, Inc. (NextView licence), provided by the Polar Geospatial Center. Keep the copyright line with any image you download; do not use the images for commercial gain. Full-resolution imagery can be shared with the project team on request."),

    el("h2", {}, "Elevation models (DEMs)"),
    el("p", {}, `${dem.strips.length} SETSM strip DEMs over Flask from the Polar Geospatial Center: ${fram.length} from the project's own order (2024–25) and the ${rema.length} public REMA strips (${rema[0]?.date.slice(0, 4)}–${rema.at(-1)?.date.slice(0, 4)}) that have data at Flask 1, found with pdemtools and read from PGC's open-data bucket. `,
      `The site resamples every strip onto one 10 m grid over Flask so they line up, and links the original 2 m files. ${dem.masking} ${dem.note}`),
    el("p", {}, el("b", {}, "Credit: "), dem.credit, " REMA strips: ", el("i", {}, "DEMs provided by the Byrd Polar and Climate Research Center and the Polar Geospatial Center"), "; cite Howat et al. (2019), ",
      a("https://doi.org/10.5194/tc-13-665-2019", "doi:10.5194/tc-13-665-2019", { target: "_blank", rel: "noopener" }), "."),
    el("h3", {}, "The project's own strips"),
    table(...fram.flatMap((s) => [
      row(`${fmtDate(Date.parse(s.date) / 1000)} ${s.sensor}, 10 m on the site grid`, s.grid, s.grid_bytes, "Cloud Optimized GeoTIFF"),
      ...Object.values(s.originals).map((o) => row(`${fmtDate(Date.parse(s.date) / 1000)} ${s.sensor}, ${o.label}`, o.path, o.bytes, "PGC original")),
    ])),
    el("p", {}, "Each REMA strip's files (the 10 m grid here, and its 2 m DEM, bitmask, matchtag and metadata at PGC) are linked from the Satellite data tab (DEMs view) when it is selected."),

    el("h2", {}, "Using these data"),
    el("p", {}, "The weather station, GNSS and camera data are preliminary. Please contact the FRAM team before publishing results that use them, and acknowledge the project; ask Andrew Hoffman before publishing results from the GNSS solution. Cite the Polar Geospatial Center for the DEMs and Worldview imagery as above, and the USGS for Landsat."),
    el("h2", {}, "Rebuilding the site"),
    el("p", {}, "The site is static. Its data are made by the scripts in ", a("https://github.com/ldeo-glaciology/AntPen_NSF_NERC/tree/main/code/flask_site", "code/flask_site", { target: "_blank", rel: "noopener" }), " of the project repository, which also publish it."),
  );
  return { show() {} };
}
