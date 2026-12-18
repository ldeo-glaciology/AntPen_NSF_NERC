// Time series panel: the Flask 1 weather station, GNSS, and RACMO2 / ERA5 charts on one time axis (see charts.js), so
// they zoom and pan together, with CSV downloads of each.
import { chartPanel } from "./charts.js";
import { isoDate, isoMinute } from "./util.js";

const GPS_MINUS_UTC = 18; // seconds
const isoSecond = (t) => new Date(t * 1000).toISOString().slice(0, 19).replace("T", " ");

const panel = chartPanel({
  id: "ts",
  keys: { g: "g", x: "x", robust: "robust", ylim: "ylim", h: "h" }, // the weather station tab's names, so its links still work
  downloadTitle: "Download time series data",
  sources: [
    {
      id: "aws",
      label: "Weather station",
      url: "data/aws/aws.json.gz",
      sections: [["Meteorology", ["air_temp", "rh", "wind", "wind_dir", "pressure"]],
        ["Degree days (with RACMO2 and ERA5)", ["pdd"]],
        ["Radiation", ["sw", "albedo", "lw", "lw_logged"]], ["Snow", ["snow", "snow_logged"]],
        ["Corrections", ["flags"]],
        ["Station health", ["battery", "charge_in", "logger_temp", "tilt"]]],
      steps: { hourly: 3600, power: 3600, daily: 86400, pdd: 86400 },
      bandNote: (g) => `Lines: ${g.table.endsWith(".daily") ? "daily max" : "hourly mean"}; shading: ${g.table.endsWith(".daily") ? "daily" : "hourly"} min to max.`,
      download: {
        prefix: "flask1_aws",
        header: (t, d) => t.name === "hourly"
          ? `# Flask 1 AWS, hourly met: the corrected product of ${d.product.date} (${d.product.file}; Rohi, FRAM team), as delivered (see the site's About tab). Times: UTC, end of each hour.`
          : t.name === "pdd"
            ? `# Flask 1 AWS, daily positive degree days from the corrected hourly air temperature (${d.product.file}), per UTC day. Times: midday UTC.`
            : `# Flask 1 AWS, ${t.title} table from the logger (-999 and inf as missing). Times: UTC (the logger clock plus 6 hours).`,
        times: [["time_UTC", (t) => isoMinute(t).replace("T", " ")]],
        files: { hourly: "Hourly met, corrected product (CSV as delivered)", daily: "Daily diagnostics (CSV)", power: "Hourly power (CSV)", pdd: "Daily degree days (CSV)", netcdf: "All tables (NetCDF)" },
      },
    },
    {
      id: "gnss",
      label: "GNSS",
      url: "data/gnss/gnss.json.gz",
      sections: [["Positions", ["pos_east", "pos_north", "pos_up"]],
        ["Detrended positions", ["det_east", "det_north", "det_up"]],
        ["Velocity", ["speed", "vel_east", "vel_north", "azimuth"]],
        ["Quality", ["fixed_5min", "fixed_daily", "epochs", "window", "left_out"]]],
      download: {
        prefix: "flask1_gnss_kl02",
        header: (t, d) => `# Flask 1 GNSS (KL02), TRACK solution version ${d.version.number} of ${d.version.date} (A. Hoffman), ${t.title}. Times: UTC, and GPS time (UTC + 18 s) as in the delivered files. `
          + "Detrended 5 min positions and whole_day_left_out_h were added by the site; see its About tab.",
        times: [["time_UTC", isoSecond], ["time_GPS", (t) => isoSecond(t + GPS_MINUS_UTC)]],
        // the 5 min positions come one file per year (pos5_2024, ...)
        files: (d) => ({
          ...Object.fromEntries(Object.keys(d).filter((k) => k.startsWith("pos5_")).sort().map((k) => [k, `5 min positions, ${k.slice(5)} (CSV)`])),
          speed: "Speed, 3 d Savitzky-Golay (CSV)", daily: "Daily positions and flags (CSV)", readme: "Processing notes (README)",
        }),
      },
    },
    {
      id: "climate",
      label: "RACMO2 and ERA5",
      url: "data/climate/climate.json.gz",
      context: true, // 1979 onwards: "All" stays the field record; "Since 1979" shows it all
      // RACMO2's temperature and degree days are on the weather station's air temperature and degree day charts
      sections: [["RACMO2 at Flask 1, daily", ["racmo_precip", "racmo_melt", "racmo_wind"]]],
      download: {
        prefix: "flask1_climate",
        header: (t) => `# Flask 1, ${t.title}. RACMO2.3p2 2 km (Noel et al. 2023; data from Brice Noel, IMAU), bilinearly interpolated to Flask 1; ERA5 degree days from the GNSS processing (A. Hoffman). Dates are UTC days.`,
        times: [["date", isoDate]],
        files: { racmo: "RACMO2 at Flask 1, daily (CSV)", era5: "ERA5 degree days, daily (CSV)" },
      },
    },
  ],
});

export const init = panel.init;
/** The charts as drawn (for checking scales from the console). */
export const chartList = panel.chartList;
