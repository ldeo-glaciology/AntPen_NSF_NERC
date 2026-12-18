# SHIVER explainer: script for editing

Generated 07 December 2026 from `js/beats.js` and `index.html`. Edit the Word version with Track Changes; this copy is for reading.

## Title card

**Title:** SHIVER

**Subtitle:** Six decades of ice-sheet motion, in one place

**Introduction:** Satellites have been timing the flow of Antarctica and Greenland since the 1960s. The measurements were scattered across dozens of datasets. A new open archive puts 43 of them on one grid, and lets anyone query them in seconds.

**Byline:** An explainer of Davison et al., “The Sheffield Ice Velocity ExploreR (SHIVER)”, submitted. All maps and charts are drawn from the public SHIVER data.


## 1. Ice in motion

`intro` · full video 7 s · short video 6 s

![intro](stills/01_intro.jpg)

*On screen:* Greenland and Antarctica side by side, coloured by ice speed, with moving lines that follow the direction of flow. The view settles on Antarctica.

**Video caption:** Ice sheets flow. Satellites have been timing them for more than 60 years.

**Page text:**

The ice on Greenland and Antarctica is not still. It creeps outward from the high interior and speeds up into fast outlet glaciers that carry it to the sea.

On this map, colour is the measured speed of the ice surface. The moving lines follow the measured direction of flow. Their pace is compressed so that slow ice is visible too.


## 2. Why speed matters

`why` · full video 6 s · page only

![why](stills/02_why.jpg)

*On screen:* The camera moves in towards the Amundsen Sea coast of West Antarctica.

**Video caption:** How fast the ice moves helps set how fast the sea rises.

**Page text:**

Speed matters because ice crossing the coast adds to the ocean. Between 1992 and 2020 the two ice sheets raised global sea level by 21.0 ± 1.9 mm, and their rate of mass loss rose from 105 to 372 Gt a year (Otosaka et al. 2023).

Multiply speed by ice thickness and you get discharge. Antarctica's rose from 1,999 ± 175 to 2,224 ± 200 Gt a year between 1996 and 2024 (Davison et al. 2025). Ice-sheet models lean on the same measurements to start and test their projections (Seroussi et al. 2019).


## 3. Measuring speed from space

`measure` · full video 11 s · short video 8 s

![measure](stills/03_measure.jpg)

*On screen:* Zoom into a 5 km patch of the Pine Island ice shelf. Two Sentinel-2 images flick back and forth; yellow boxes track features and arrows show how far they moved. A readout gives the distance and speed.

**Video caption:** Two images, 24 days apart. The ice shelf moved 329 m. That is about 5,000 m a year.

**Page text:**

The method is simple to picture: photograph the same ice twice and see how far it moved.

These are real Sentinel-2 images of the Pine Island ice shelf, taken on 15 December 2024 and 8 January 2025. We tracked patches between them with phase correlation (Guizar-Sicairos et al. 2008). The surface moved about 329 m in 24 days, or roughly 5,010 m a year.

SHIVER's datasets for the same box give 4,824 to 4,987 m a year for periods that overlap the pair. Our quick check lands within about 4% of them.

Satellites also use radar, which works through cloud and polar night. Groups have refined these methods for decades, and their choices explain many of the differences between products.


## 4. Six decades of measurements

`fragments` · full video 9 s · short video 7 s

![fragments](stills/04_fragments.jpg)

*On screen:* A timeline of every measurement epoch, one row per dataset, Antarctica above Greenland. A yellow line sweeps from 1960 to 2026 while counters climb to 8,127 velocity fields and 43 datasets.

**Video caption:** 43 datasets. 8,127 velocity fields. Dozens of teams, satellites and time spans.

**Page text:**

Many research groups have done this, on many satellites, for many periods. Each bar on this chart is one **measurement epoch**: a velocity field covering a single image pair, or an average over a month, a year or longer.

The record starts in 1963, with ARGON spy-satellite images used to measure Totten Glacier (Li et al. 2023), and in 1972 in Greenland. It thickens sharply after 2014, when Sentinel-1 began its regular repeat passes.

As of October 2026 there are 2,809 epochs from 26 datasets for Antarctica and 5,318 from 17 for Greenland.


## 5. The fragmentation problem

`problem` · full video 7 s · short video 5 s

![problem](stills/05_problem.jpg)

*On screen:* Six tiles of the same 128 km square of Pine Island Glacier, each from a different dataset, labelled with dataset, years and pixel size.

**Video caption:** Same glacier. Different grids, coverage and time spans. Most had to be downloaded to explore.

**Page text:**

That abundance has a cost. Here is the same 128 km square of Pine Island Glacier in six of those datasets. Pixel sizes, gaps and periods all differ, and the products came in different formats.

Most of them had to be downloaded before anyone could look at them. So people tended to pick one or two, and everyone repeated the same curation work. ITS_LIVE showed the alternative by serving its own global record from the cloud. SHIVER extends that idea across products.


## 6. One grid, one cube

`unify` · full video 8 s · short video 5 s

![unify](stills/06_unify.jpg)

*On screen:* The tiles slide together, then 44 epochs stack into a tilted data cube with a time axis from 1995 to 2024.

**Video caption:** SHIVER puts every field on one 200 m grid, in time order. Original dates and errors are kept.

**Page text:**

SHIVER reprojects every field onto one **200 m grid** per ice sheet, using nearest-neighbour resampling so the original values are preserved. It then stacks them in time order into a single data cube. This one holds 44 real epochs of Pine Island.

Each epoch keeps its start, end and middle dates, and its error estimates. Where a product published no errors, an assumed 5% of speed is used instead.

The full Antarctic cube is 28,680 × 24,580 pixels by 2,809 epochs. Its speed variable alone would fill about 8 TB uncompressed.


## 7. Chunks in the cloud

`chunks` · full video 12 s · short video 7 s

![chunks](stills/07_chunks.jpg)

*On screen:* The cube shows a tall yellow tower, then a blue block, then a pink slab. Bars beneath compare reads and megabytes needed for one Pine Island time series.

**Video caption:** Stored in the cloud as chunks. A time series needs 2 reads and 10 MB, not 2,809 reads and 614 MB.

**Page text:**

A cube that large only works if you can read a sliver of it. SHIVER uses **Zarr**, a format that stores an array as many separately compressed chunks in the cloud (Miles et al. 2026).

Chunk shape decides what is fast, so there are three copies with the same contents. **Towers** suit a long record at one place. **Blocks** suit a glacier over a few years. **Slabs** suit whole maps at one time, with zoomed-out versions built in.

We measured the difference for a 6 km box on Pine Island by asking the server for the size of every chunk involved. The bars show the speed variable only.


## 8. Pine Island in one click

`series` · full video 12 s · short video 8 s

![series](stills/08_series.jpg)

*On screen:* A Pine Island speed chart fills from 1992 to 2024, dots coloured by dataset family. Above it, a map of the glacier steps through the years as the ice front retreats.

**Video caption:** One click on Pine Island: 12 datasets, one curve. The glacier sped up by about 80% in 30 years.

**Page text:**

Here is what that buys. This is every measurement in a 6 km box near the Pine Island grounding line: 537 points from 12 independent datasets, after the same outlier filter the SHIVER app uses. Colours show the dataset family.

Speed rose from about 2,620 m a year in the early 1990s to about 4,700 m a year by the early 2020s. The image above follows the glacier as the ice front retreats.

The long rise is attributed mainly to ocean-driven thinning that reduced the ice shelf's support and let the grounding line retreat. The plateau after 2009 and the renewed jump after 2017 match what Joughin et al. (2021) reported, who tied the latest speed-up to a 19 km retreat of the shelf front.


## 9. What one timescale misses

`seasonal` · full video 10 s · short video 6 s

![seasonal](stills/09_seasonal.jpg)

*On screen:* A chart for Saqqarliup Sermia, Greenland: first annual averages only (flat), then 12-day and 24-day data appear and the chart zooms to 2014 onwards, showing yearly pulses.

**Video caption:** Annual maps look calm. Combine them with 12-day data and this Greenland glacier pulses every year.

**Page text:**

Combining products also reveals what any one timescale misses. This is 1 km of Saqqarliup Sermia in west Greenland, first in annual averages alone.

Add the 12-day SHIFT and 24-day PROMICE records and the same glacier swings by about a factor of two within a typical year between 2015 and 2022. Its 2024–25 peaks reach about 540 m a year, well above any earlier year on this chart.

Seasonal swings like these are a global feature of ice flow, and they offer clues to how ice responds to melt (Greene & Gardner 2025).


## 10. Antarctica's change in one map

`change` · full video 13 s · short video 8 s

![change](stills/10_change.jpg)

*On screen:* Antarctica coloured by speed change from 1995–2001 to 2020–22 (warm faster, blue slower), labelled Amundsen Sea, Getz, George VI, Larsen B and Totten. Then zooms to Pine Island and to the Larsen B embayment.

**Video caption:** Subtract 1995–2001 from 2020–22, and Antarctica's change appears in a single map.

**Page text:**

Because every epoch shares a grid, two of them can be differenced directly. This map subtracts the 1995–2001 MEaSUREs multi-year field from the one for 2020–22, a comparison also made by Rignot et al. (2022). Warm colours mean faster flow; blue means slower.

The speed-up reaches far inland across the **Amundsen Sea Embayment**, where discharge grew 77% from 1973 to 2013 (Mouginot et al. 2014), and along the **Getz** coast. Glaciers feeding **George VI Ice Shelf** have sped up (Hogg et al. 2017), as have those behind the former **Larsen B** ice shelf, which collapsed in 2002 (Scambos et al. 2004). **Totten Glacier** shows up in East Antarctica, where the speed-up has been traced back to the 1960s (Li et al. 2023).


## 11. Do the datasets agree?

`agree` · full video 8 s · page only

![agree](stills/11_agree.jpg)

*On screen:* The Pine Island chart again, zoomed to 2014–2025, so the different datasets can be compared point by point.

**Video caption:** Do the datasets agree? Mostly, to within their stated errors.

**Page text:**

Do independent products actually agree? Mostly. Among all valid pairs in slow-to-fast ice (excluding ice slower than 100 m a year), the average absolute difference is 16.5 m a year in Greenland and 35.7 m a year in Antarctica. Pairwise root-mean-square differences run from 10.2 to 191.2 m a year, generally within formal errors.

The agreement is not perfect. Shear margins and the steep, narrow glaciers of the Antarctic Peninsula disagree most. Some pairs differ systematically: Antarctic ITS_LIVE annual reads high against MEaSUREs annual below 1,000 m a year and low above 2,000 m a year, though the two products' years are offset by six months.

Many products also lack full metadata on when within a period their measurements were made. The authors ask users to read these comparisons cautiously and to run their own filtering for research. Outliers remain in the app's quick-look data.


## 12. Other questions

`beyond` · full video 7 s · page only

![beyond](stills/12_beyond.jpg)

*On screen:* Both ice sheets with flow lines again, with Brunt Ice Shelf and West Greenland labelled.

**Video caption:** Same data, other questions: rifts opening, drainage changing, models improving.

**Page text:**

Because the archive also holds the east and north components of velocity, it supports other questions. The documentation walks through strain rates across **Brunt Ice Shelf**, where Chasm-1 grew before iceberg A-81 calved in January 2023 (strain method: Alley et al. 2018).

In **west Greenland**, the unified data show the slowdown of the land-terminating margin during warm years (Tedstone et al. 2015) and a later speed-up as melt fell (Williams et al. 2020).


## 13. The SHIVER app

`tool` · full video 10 s · short video 6 s

![tool](stills/13_tool.jpg)

*On screen:* A screenshot of the SHIVER app with a Pine Island time series, with three response times beneath it.

**Video caption:** Click anywhere for a time series. Compare any two periods. Export a data cube. No download needed first.

**Page text:**

All of this is open in the **SHIVER web app**. Click up to ten places for time series, with adjustable filtering and trends. View or difference any two epochs. Draw a shape up to 15,000 km² and request up to a year of data as a NetCDF cube, emailed as a link when ready. A free account unlocks everything, and clicking a time series worked for us without logging in.

In a five-hour load test with 100 simulated users, 90% of server responses took under 1.4 s for a time series, 110 ms for a velocity field and 140 ms for a speed-change map. Researchers can also skip the app and read the stores directly with a few lines of Python; the documentation has worked notebooks.


## 14. Credit where it is due

`credit` · full video 8 s · short video 6 s

![credit](stills/14_credit.jpg)

*On screen:* The names of all 43 contributing datasets appear in columns over a dimmed map. The video ends on a SHIVER card with links.

**Video caption:** Every export lists the datasets it drew on, so the teams who made them get cited.

**Page text:**

SHIVER did not make these measurements. They are the work of many teams over many years, so every download comes with a citation table for exactly the datasets it touched, and the documentation shows how to generate the same list in code.

**Try it:** shiver-ice-velocity.github.io/SHIVER


## End card

SHIVER

The Sheffield Ice Velocity ExploreR. Open data, open code, one grid.

shiver-ice-velocity.github.io/SHIVER

shiver-zarr.readthedocs.io

Davison et al., submitted. Data: doi.org/10.5281/zenodo.21375859. Built on the work of the teams behind all 43 contributing datasets.
