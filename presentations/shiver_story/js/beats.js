// The story, beat by beat. One list drives both the scrolling article and the video.
//
//   id       used by main.js to attach visuals to the beat
//   dur      seconds in the video (and the relative scroll length in the article)
//   short    seconds in the short video; a beat without it is left out of the short version
//   caption  the on-screen line in the video; keep it short enough to read in `dur`
//   html     the article text for the beat
//
// Every number here comes from assets/manifest.json, assets/epochs.json, the paper or the source
// linked next to it. Edit the words here; timings of the visuals are fractions of each beat in main.js.

export const TITLE = "SHIVER";
export const SUBTITLE = "Six decades of ice-sheet motion, in one place";
export const DEK =
  "Satellites have been timing the flow of Antarctica and Greenland since the 1960s. The measurements were scattered across dozens of datasets. A new open archive puts 43 of them on one grid, and lets anyone query them in seconds.";

export const ORDER = ["intro", "why", "measure", "fragments", "problem", "unify", "chunks", "series", "seasonal", "change", "agree", "beyond", "tool", "credit"];

const cite = (text, doi) => `<a href="https://doi.org/${doi}" target="_blank" rel="noopener">${text}</a>`;

const BEATS = [
  {
    id: "intro",
    dur: 7,
    short: 6,
    caption: "Ice sheets flow. Satellites have been timing them for more than 60 years.",
    html: `<p>The ice on Greenland and Antarctica is not still. It creeps outward from the high interior and speeds up
      into fast outlet glaciers that carry it to the sea.</p>
      <p>On this map, <span class="key">colour</span> is the measured speed of the ice surface. The moving lines follow
      the measured direction of flow. Their pace is compressed so that slow ice is visible too.</p>`,
  },
  {
    id: "why",
    dur: 6,
    caption: "How fast the ice moves helps set how fast the sea rises.",
    html: `<p>Speed matters because ice crossing the coast adds to the ocean. Between 1992 and 2020 the two ice sheets
      raised global sea level by 21.0&nbsp;±&nbsp;1.9&nbsp;mm, and their rate of mass loss rose from 105 to
      372&nbsp;Gt a year (${cite("Otosaka et al. 2023", "10.5194/essd-15-1597-2023")}).</p>
      <p>Multiply speed by ice thickness and you get discharge. Antarctica's rose from 1,999&nbsp;±&nbsp;175 to
      2,224&nbsp;±&nbsp;200&nbsp;Gt a year between 1996 and 2024 (${cite("Davison et al. 2025", "10.5194/essd-17-3259-2025")}).
      Ice-sheet models lean on the same measurements to start and test their projections
      (${cite("Seroussi et al. 2019", "10.5194/tc-13-1441-2019")}).</p>`,
  },
  {
    id: "measure",
    dur: 11,
    short: 8,
    caption: "Two images, 24 days apart. The ice shelf moved 329 m. That is about 5,000 m a year.",
    html: `<p>The method is simple to picture: photograph the same ice twice and see how far it moved.</p>
      <p>These are real Sentinel-2 images of the Pine Island ice shelf, taken on 15 December 2024 and 8 January 2025.
      We tracked patches between them with phase correlation
      (${cite("Guizar-Sicairos et al. 2008", "10.1364/OL.33.000156")}). The surface moved about 329&nbsp;m in 24 days,
      or roughly 5,010&nbsp;m a year.</p>
      <p>SHIVER's datasets for the same box give 4,824 to 4,987&nbsp;m a year for periods that overlap the pair. Our quick check
      lands within about 4% of them.</p>
      <p class="note">Satellites also use radar, which works through cloud and polar night. Groups have refined these
      methods for decades, and their choices explain many of the differences between products.</p>`,
  },
  {
    id: "fragments",
    dur: 9,
    short: 7,
    caption: "43 datasets. 8,127 velocity fields. Dozens of teams, satellites and time spans.",
    html: `<p>Many research groups have done this, on many satellites, for many periods. Each bar on this chart is one
      <strong>measurement epoch</strong>: a velocity field covering a single image pair, or an average over a month,
      a year or longer.</p>
      <p>The record starts in 1963, with ARGON spy-satellite images used to measure Totten Glacier
      (${cite("Li et al. 2023", "10.1038/s41467-023-39588-x")}), and in 1972 in Greenland. It thickens sharply
      after 2014, when Sentinel-1 began its regular repeat passes.</p>
      <p>As of October 2026 there are 2,809 epochs from 26 datasets for Antarctica and 5,318 from 17 for Greenland.</p>`,
  },
  {
    id: "problem",
    dur: 7,
    short: 5,
    caption: "Same glacier. Different grids, coverage and time spans. Most had to be downloaded to explore.",
    html: `<p>That abundance has a cost. Here is the same 128&nbsp;km square of Pine Island Glacier in six of those
      datasets. Pixel sizes, gaps and periods all differ, and the products came in different formats.</p>
      <p>Most of them had to be downloaded before anyone could look at them. So people tended to pick one or two, and
      everyone repeated the same curation work. ${cite("ITS_LIVE", "10.5194/tc-19-3517-2025")} showed the alternative by
      serving its own global record from the cloud. SHIVER extends that idea across products.</p>`,
  },
  {
    id: "unify",
    dur: 8,
    short: 5,
    caption: "SHIVER puts every field on one 200 m grid, in time order. Original dates and errors are kept.",
    html: `<p>SHIVER reprojects every field onto one <strong>200&nbsp;m grid</strong> per ice sheet, using nearest-neighbour
      resampling so the original values are preserved. It then stacks them in time order into a single data cube. This one
      holds 44 real epochs of Pine Island.</p>
      <p>Each epoch keeps its start, end and middle dates, and its error estimates. Where a product published no errors,
      an assumed 5% of speed is used instead.</p>
      <p>The full Antarctic cube is 28,680&nbsp;×&nbsp;24,580 pixels by 2,809 epochs. Its speed variable alone would fill
      about 8&nbsp;TB uncompressed.</p>`,
  },
  {
    id: "chunks",
    dur: 12,
    short: 7,
    caption: "Stored in the cloud as chunks. A time series needs 2 reads and 10 MB, not 2,809 reads and 614 MB.",
    html: `<p>A cube that large only works if you can read a sliver of it. SHIVER uses
      <strong>Zarr</strong>, a format that stores an array as many separately compressed chunks in the cloud
      (${cite("Miles et al. 2026", "10.5281/zenodo.20038593")}).</p>
      <p>Chunk shape decides what is fast, so there are three copies with the same contents. <strong>Towers</strong> suit a
      long record at one place. <strong>Blocks</strong> suit a glacier over a few years. <strong>Slabs</strong> suit whole
      maps at one time, with zoomed-out versions built in.</p>
      <p>We measured the difference for a 6&nbsp;km box on Pine Island by asking the server for the size of every
      chunk involved. The bars show the speed variable only.</p>`,
  },
  {
    id: "series",
    dur: 12,
    short: 8,
    caption: "One click on Pine Island: 12 datasets, one curve. The glacier sped up by about 80% in 30 years.",
    html: `<p>Here is what that buys. This is every measurement in a 6&nbsp;km box near the Pine Island grounding line:
      537 points from 12 independent datasets, after the same outlier filter the SHIVER app uses. Colours show the
      dataset family.</p>
      <p>Speed rose from about 2,620&nbsp;m a year in the early 1990s to about 4,700&nbsp;m a year by the early 2020s. The
      image above follows the glacier as the ice front retreats.</p>
      <p>The long rise is attributed mainly to ocean-driven thinning that reduced the ice shelf's support and let the
      grounding line retreat. The plateau after 2009 and the renewed jump after 2017 match what
      ${cite("Joughin et al. (2021)", "10.1126/sciadv.abg3080")} reported, who tied the latest speed-up to
      a 19&nbsp;km retreat of the shelf front.</p>`,
  },
  {
    id: "seasonal",
    dur: 10,
    short: 6,
    caption: "Annual maps look calm. Combine them with 12-day data and this Greenland glacier pulses every year.",
    html: `<p>Combining products also reveals what any one timescale misses. This is 1&nbsp;km of Saqqarliup Sermia in
      west Greenland, first in annual averages alone.</p>
      <p>Add the 12-day SHIFT and 24-day PROMICE records and the same glacier swings by about a factor of two within a
      typical year between 2015 and 2022. Its 2024–25 peaks reach about 540&nbsp;m a year, well above any earlier year on this chart.</p>
      <p>Seasonal swings like these are a global feature of ice flow, and they offer clues to how ice responds to melt
      (${cite("Greene &amp; Gardner 2025", "10.1126/science.adx6654")}).</p>`,
  },
  {
    id: "change",
    dur: 13,
    short: 8,
    caption: "Subtract 1995–2001 from 2020–22, and Antarctica's change appears in a single map.",
    html: `<p>Because every epoch shares a grid, two of them can be differenced directly. This map subtracts the
      1995–2001 MEaSUREs multi-year field from the one for 2020–22, a comparison also made by
      ${cite("Rignot et al. (2022)", "10.1029/2022GL100141")}. <span class="key hot">Warm</span> colours mean faster flow;
      <span class="key cold">blue</span> means slower.</p>
      <p>The speed-up reaches far inland across the <strong>Amundsen Sea Embayment</strong>, where discharge grew 77%
      from 1973 to 2013 (${cite("Mouginot et al. 2014", "10.1002/2013GL059069")}), and along the <strong>Getz</strong> coast.
      Glaciers feeding <strong>George VI Ice Shelf</strong> have sped up
      (${cite("Hogg et al. 2017", "10.1002/2016GL072110")}), as have those behind the former
      <strong>Larsen B</strong> ice shelf, which collapsed in 2002 (${cite("Scambos et al. 2004", "10.1029/2004GL020670")}).
      <strong>Totten Glacier</strong> shows up in East Antarctica, where the speed-up has been traced back to the 1960s (${cite("Li et al. 2023", "10.1038/s41467-023-39588-x")}).</p>`,
  },
  {
    id: "agree",
    dur: 8,
    caption: "Do the datasets agree? Mostly, to within their stated errors.",
    html: `<p>Do independent products actually agree? Mostly. Among all valid pairs in slow-to-fast ice (excluding ice slower
      than 100&nbsp;m a year), the average absolute difference is 16.5&nbsp;m a year in Greenland and 35.7&nbsp;m a year in Antarctica.
      Pairwise root-mean-square differences run from 10.2 to 191.2&nbsp;m a year, generally within formal errors.</p>
      <p>The agreement is not perfect. Shear margins and the steep, narrow glaciers of the Antarctic Peninsula disagree most. Some pairs differ
      systematically: Antarctic ITS_LIVE annual reads high against MEaSUREs annual below 1,000&nbsp;m a year and
      low above 2,000&nbsp;m a year, though the two products' years are offset by six months.</p>
      <p>Many products also lack full metadata on when within a period their measurements were made. The authors ask
      users to read these comparisons cautiously and to run their own filtering for research. Outliers remain in the
      app's quick-look data.</p>`,
  },
  {
    id: "beyond",
    dur: 7,
    caption: "Same data, other questions: rifts opening, drainage changing, models improving.",
    html: `<p>Because the archive also holds the east and north components of velocity, it supports other questions. The
      documentation walks through strain rates across <strong>Brunt Ice Shelf</strong>, where Chasm-1 grew before iceberg
      A-81 calved in January 2023 (strain method: ${cite("Alley et al. 2018", "10.1017/jog.2018.23")}).</p>
      <p>In <strong>west Greenland</strong>, the unified data show the slowdown of the land-terminating margin during
      warm years (${cite("Tedstone et al. 2015", "10.1038/nature15722")}) and a later speed-up as melt fell
      (${cite("Williams et al. 2020", "10.1038/s41598-020-58355-2")}).</p>`,
  },
  {
    id: "tool",
    dur: 10,
    short: 6,
    caption: "Click anywhere for a time series. Compare any two periods. Export a data cube. No download needed first.",
    html: `<p>All of this is open in the <strong>SHIVER web app</strong>. Click up to ten places for time series, with
      adjustable filtering and trends. View or difference any two epochs. Draw a shape up to 15,000&nbsp;km² and request
      up to a year of data as a NetCDF cube, emailed as a link when ready. A free account unlocks everything, and clicking a
      time series worked for us without logging in.</p>
      <p>In a five-hour load test with 100 simulated users, 90% of server responses took under 1.4&nbsp;s for a time
      series, 110&nbsp;ms for a velocity field and 140&nbsp;ms for a speed-change map. Researchers can also skip the app and
      read the stores directly with a few lines of Python; the
      <a href="https://shiver-zarr.readthedocs.io/" target="_blank" rel="noopener">documentation</a> has worked notebooks.</p>`,
  },
  {
    id: "credit",
    dur: 8,
    short: 6,
    caption: "Every export lists the datasets it drew on, so the teams who made them get cited.",
    html: `<p>SHIVER did not make these measurements. They are the work of many teams over many years, so every download comes with a
      citation table for exactly the datasets it touched, and the documentation shows how to generate the same list in code.</p>
      <p><strong>Try it:</strong> <a href="https://shiver-ice-velocity.github.io/SHIVER/" target="_blank" rel="noopener">shiver-ice-velocity.github.io/SHIVER</a></p>`,
  },
];

export const VERSIONS = {
  full: BEATS,
  short: BEATS.filter((b) => b.short).map((b) => ({ ...b, dur: b.short })),
};
