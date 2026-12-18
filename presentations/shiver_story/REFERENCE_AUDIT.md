# SHIVER manuscript: reference and fact audit

Checked 30 October 2026 against `ms.docx-1.pdf`. The PDF has no tables or figures, so anything cited only in Tables 1, 2 or 4 was compared with the same tables in the SHIVER documentation.

**How it was checked.** All 104 reference-list entries were looked up: 53 in Crossref, 19 in DataCite, 31 on the CEDA catalogue, 1 by URL. Titles, years and first authors were compared by script, and volumes and pages by eye against the PDF. Claims were compared with source abstracts where the wording mattered. Dataset claims were compared with the live Zarr stores (Antarctica v1.5.0, Greenland v1.6.0). Software claims were compared with the public SHIVER repositories.

**Headline.** Every DOI and URL in the list resolves, and no reference points to the wrong paper except possibly C3S (A4). The problems are references missing from the list, duplicates, ambiguous citations and inconsistent DOIs for SHIVER itself. Separately, two points in sections B and C need an author decision before review: the NetCDF timing claim and a fill-value problem in the data.

## A. Must fix in the reference list

### A1. Cited in the text but missing from the list

| Cited as | Page | Likely reference (DOI resolves; confirm it is the one intended) |
|---|---|---|
| Zwally et al., 2002 | 2 | *Science*, Surface melt-induced acceleration of Greenland ice-sheet flow. 10.1126/science.1072708 |
| Moon et al., 2014 | 2 | *GRL*, Distinct patterns of seasonal Greenland glacier velocity. 10.1002/2014GL061836 |
| Bevan et al., 2019 | 2 | *The Cryosphere*, Impact of warming shelf waters on ice mélange and terminus retreat. 10.5194/tc-13-2303-2019 |
| Scambos et al., 2004 | 2, 9 | *GRL*, Glacier acceleration and thinning after ice shelf collapse in the Larsen B embayment. 10.1029/2004GL020670 |
| Guillet et al., 2025 | 2 | *J. Glaciol.*, Global detection of glacier surges from surface velocities, elevation change and SAR backscatter data. 10.1017/jog.2025.10065 |
| Vaughan and Jonas, 1996 | 6 | FRISP Report No. 10, Measurements of velocity of Filchner-Ronne Ice Shelf (no DOI; citation is in the docs) |
| Hogg et al., 2017 | 9 | *GRL*, Increased ice flow in Western Palmer Land linked to ocean melting. 10.1002/2016GL072110 |
| Bartholomew et al., 2012 | 9 | *JGR Earth Surface*, Short-term variability in Greenland Ice Sheet motion forced by time-varying meltwater drainage. 10.1029/2011JF002220 |
| Sole et al., 2013 | 9 | *GRL*, Winter motion mediates dynamic response of the Greenland Ice Sheet to warmer summers. 10.1002/grl.50764 |
| Andrews et al., 2014 | 9 | *Nature*, Direct observations of evolving subglacial drainage beneath the Greenland Ice Sheet. 10.1038/nature13796 |

### A2. Contributing datasets in Table 2 with no list entry

The docs' Table 2 cites these and the manuscript's list omits them. This matters most, because the paper's own argument is that contributing datasets must be cited. Please confirm against the manuscript's Table 2.

- Bindschadler et al. (1996), *J. Glaciol.* 42
- Bohlander and Scambos (2002) (Bohlander_Scambos02)
- Brecher (1982), *Antarctic Journal of the US* 17(5)
- Joughin et al. (2003), *GRL* 30(13), 10.1029/2003GL017609
- Rosanova and Lucchitta (2001), *Eos* 82(47) (the docs misspell this as "Luccitta")
- Scambos et al. (2003), Antarctic ice velocity data archive, NSIDC
- Scambos et al. (2004), see A1
- Bindschadler and Raymond (2004), USAP-DC, 10.7265/N5KS6PH5
- Vaughan and Jonas (1996), see A1

### A3. The same reference listed twice under different letters

| Entries | DOI |
|---|---|
| Davison et al. 2020a, 2020b | 10.1029/2019JF005492 |
| Joughin et al. 2021a, 2021b | 10.1126/sciadv.abg3080 |
| Joughin et al. 2018a, 2018b | 10.5194/tc-12-2211-2018 |
| Solgaard et al. 2021a, 2021b | 10.5194/essd-13-3491-2021 |

### A4. Wrong or inconsistent details

- **C3S (Copernicus, 2020).** The list gives the title "Ice Sheet Velocity for Antarctica and Greenland…" with DOI 10.24381/cds.0b96b838. DataCite registers that DOI as *Greenland ice sheet annual gridded velocity data from 2017 to present*. C3S annual is also used for Antarctica, so the Antarctic record probably needs its own citation and DOI. I could not find that DOI automatically.
- **Luetzenburg et al.** Cited in the text as 2025 and listed as 2026 (*ESSD* 18, 2026).
- **Locust.** Listed as "2023, V. 2.43.1". PyPI shows version 2.43.1 was released on 12 January 2026.
- **Gerrish et al. 2024.** The URL is doubled (`https://doi.org/https://doi.org/…`). The DOI itself is for version 7.9 and the title should probably say so.
- **Davison (2026) has three different DOIs across the paper.**
  - Abstract, section 3.2 and section 7 use 10.5281/zenodo.21375860. Zenodo titles this "initial release of Zarr creation code v1.0.0".
  - The reference list uses 10.5281/zenodo.21804560, which is v1.1.1.
  - The docs tell users to cite the all-versions DOI, 10.5281/zenodo.21375859 (latest v1.6.0).
  - Pick one. The all-versions DOI plus a stated version seems best, since the stores keep updating.
- **App source code.** The paper uses 10.5281/zenodo.21378057 and the README uses 10.5281/zenodo.21378056. Same question.
- **Mouginot annual, 1972–2017.** The docs cite Mouginot et al. (2017) for this product. That paper covers Landsat-8, Sentinel-1 and RADARSAT-2 mapping and is the processing description, not the 1972–2017 data. The data are the Dryad records the docs link to (10.7280/D1MM37, D1GW91, D1595V, D11H3X), which are not in the manuscript's list. Worth adding, given this is the Greenland record's oldest source.
- **Name of the tool.** The title and text use "Sheffield Ice Velocity ExploreR"; the Zenodo title used "SHeffield" in earlier versions, and the app and docs still do. Harmonise.

### A5. Ambiguous citations in the text

- "Mankoff et al. 2020" matches two entries (*ESSD* 12, 1367 and 2811). The discharge sentence on page 2 means the solid-ice paper.
- "Rignot et al. 2022" matches two entries without letters (*GRL* paper and NSIDC dataset). The docs call them 2022a and b.
- "Mouginot et al. 2017" matches three entries, one with no letter.
- "Joughin et al. 2018a/b" in the text need rechecking once A3 is fixed. "Joughin et al. 2018c" is the *J. Glaciol.* paper.
- "Davison et al. 2020" and "Solgaard et al. 2021" have no letters in the text while the list has a and b.

## B. Claims that do not match the code, data or sources

**B1. NetCDF extraction speed (abstract and section 5.3): please check before review.** The abstract says primary tasks "including time-series and NetCDF extraction" execute in under three seconds. Section 5.3 reports that NetCDF extraction "exhibited low latency", with a p90 of 49 ms. In `server/routers/multiSourceCube.py`, `/download` adds the job to `BackgroundTasks` and returns HTTP 202 straight away, so 49 ms is the time to accept the request. Section 5.1 itself says a link is emailed on completion. A reviewer who reads the code will notice. Suggested fix: report it as request acknowledgement, and add a measured end-to-end cube time.

**B2. Load-test results are not reproducible from the repository.**
- The only 100-user report in `tests/results/` is dated 10 February 2026 and lasts 6.5 minutes, not 5 hours. It gives a time-series p90 of 9,400 ms and a tile p90 of about 4,700 ms, against the paper's 1,400 and 68 ms.
- `locust.conf` specifies 200 users for 10 minutes, and reports were run against `localhost:8000`.
- The February report is probably an earlier setup, and I can't say the paper's figures are wrong. But the five-hour report should be archived with the paper, and the text should say where the load was generated from, because a localhost run excludes internet latency.
- The story quotes the paper's figures and attributes them to the paper's load test.

**B3. Fill values in `vx` and `vy` (data, section 3.2).** All four Greenland MEaSUREs sources (annual, monthly, quarterly, winter) carry an unmasked value of about −2×10⁹ in `vx` and `vy` wherever `speed` is NaN.
- This appears in the spatial store (checked at pyramid levels 2 and 4) and in the timeseries store (e.g. 40 of the 5,318 epochs at one test pixel).
- Sampled epochs from every other source, in both ice sheets, are clean.
- Anyone averaging `vx` or computing strain from those epochs gets nonsense. It would also affect the strain and EOF notebooks if they include these sources.
- This should be fixed in the stores or documented. The story masks these values.

**B4. Greenland trend paragraph (page 9).**
- "During the period 2019 to 2025, air temperatures were generally lower (Williams et al., 2020)": a 2020 paper with data to 2019 cannot support this period.
- The text describes deceleration "from 2003 to 2020", while Williams et al. report slowdown to about 2012, then acceleration from 2013 to 2019. If the unified data really show deceleration to 2020, that disagrees with the cited paper and should be said directly.

**B5. Halley and A-81 (page 9).** The sentence reads as though iceberg A-81 forced Halley's move. The move was in 2016/17 and A-81 calved in January 2023. It was the growth of Chasm-1 (and the Halloween Crack) that prompted the move. A small rewording fixes this.

**B6. Text and docs disagree on timestamps.** The paper says up to 1000 ms of noise was added and that the minimum resolution is one day. The docs say one millisecond and four days. The stores show offsets of 1 to 4 ms. ENVEO ERS has a stated separation of one day, so "one day" appears right.

**B7. Small errors.**
- Section 7 is numbered twice (Data and Code Availability, Conclusions).
- "pre-computer COG layers" should be "pre-computed" (page 13).
- The time-series notebook comment says 3000 m while the code uses a 5000 m buffer, giving a 10 km box at Pine Island, whereas the paper's Figure 7 says 6 km.
- Docs Tables 1 and 2 say "valid on August 25th, 2026" but list PROMICE data to 9 September. Their "Time Sep." column shows 364 days for Li Totten, whereas the epochs in the store have a median of 4,017 days.
- The docs' variable table labels `vy_error` as "Easting".

## C. Checked and correct

- 17 and 26 contributing datasets, 43 in total. 1963 and 1972 start dates. Live stores now extend to 20 January 2026 (Antarctica) and 3 October 2026 (Greenland), because PROMICE updates continue.
- 200 m grids, EPSG:3413 and 3031, chunk shapes, pyramid levels (3,200 m Greenland, 6,400 m Antarctica).
- The Hampel filter (3 scaled MADs, 5-epoch window) and 1/Δt daily weighting match `server/utils/extract_multi_zarr_ts.py`.
- Li et al. 2023 (1963–1989, ARGON and Landsat), Mouginot et al. 2014 (ASE), Joughin et al. 2021, Rignot et al. 2022, Scambos et al. 2004, Tuckett et al. 2019, Otosaka et al. 2023 and Davison et al. 2025 say what they are cited for.
- List-only references (Davison 2023, Gardner 2022, Hogg 2025, Joughin 2010, 2015, 2023a–c, Rignot 2014, Rott 2011, 2018, Solgaard 2026, Wuite 2015, and the ESA CCI records) are cited in the docs' Tables 1 and 2, so they presumably appear in the manuscript's tables.
- Online and print years differ harmlessly for Bunce 2021, Joughin 2018c and Morlighem 2020. Mankoff 2025 is a later version of a record first registered in 2020.

## D. Not checked

- Tables 1 to 4, all figures, Figures S1 to S3 and Videos S1 and S2 are not in the PDF.
- The statistics in section 3.3 (16.5, 35.7, 10.2 to 191.2 m/yr) were not recomputed; the story attributes them to the paper.
- I did not read full papers, only abstracts and metadata, so "says what it is cited for" means at the level of the abstract. Tedstone et al. 2015 and Wallis et al. 2023 had no abstract available and were checked by title only.

## Appendix: every reference-list entry

| Entry | Identifier | Looked up in | Note |
|---|---|---|---|
| Alley 2018 | 10.1017/jog.2018.23 | crossref |  |
| Andersen 2020 | 10.3390/rs12122014 | crossref |  |
| Boxall 2022 | 10.5194/tc-16-3907-2022 | crossref |  |
| Bunce 2021 | 10.1017/jog.2020.109 | crossref | registry year 2020 |
| Chudley 2026 | 10.1029/2025AV002150 | crossref |  |
| Chudley 2022 | 10.5194/tc-16-2629-2022 | crossref |  |
| Cook 2014 | 10.1017/S0954102014000200 | crossref |  |
| Copernicus Climate Change Service 2020 | 10.24381/CDS.0B96B838 | datacite | title differs from registered title; see A4 |
| Davison 2020a | 10.1029/2019JF005492 | crossref | duplicate; see A3 |
| Davison 2020b | 10.1029/2019JF005492 | crossref | duplicate; see A3 |
| Davison 2023 | 10.1038/s41467-023-36990-3 | crossref |  |
| Davison 2025 | 10.5194/essd-17-3259-2025 | crossref |  |
| Davison 2026 | 10.5281/zenodo.21804560 | datacite |  |
| Davison 2026 | 10.15131/SHEF.DATA.33113111.V1 | datacite |  |
| ESA Greenland Ice Sheet CCI project team 2016a | https://catalogue.ceda.ac.uk/uuid/0b23b3c771db4fff8958196432d978cb | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2016b | https://catalogue.ceda.ac.uk/uuid/84b5cf8380894d719b61deac5abf3bae | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2016c | https://catalogue.ceda.ac.uk/uuid/e4f39152bc50466f8887bd2a343cac93 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2018a | https://catalogue.ceda.ac.uk/uuid/eaed9fba86c44e9c854dfbdec9d16b99 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2018b | https://catalogue.ceda.ac.uk/uuid/27fc79c6e65f4302a18ec9788605c246 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2018c | https://catalogue.ceda.ac.uk/uuid/17767027aa484505b7b732aee6619c74 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2018d | https://catalogue.ceda.ac.uk/uuid/2e54b40f184b44c797db36e192d2b679 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2018e | https://catalogue.ceda.ac.uk/uuid/a0d9764a3068439b997c42928ef739d2 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2018f | https://catalogue.ceda.ac.uk/uuid/723067f77b8b43609079d721e3b4a3c7 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2018g | https://catalogue.ceda.ac.uk/uuid/22254b5608ab430fa360d0ff7e71c34e | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2018h | https://catalogue.ceda.ac.uk/uuid/8d475d7d92894765ad1ddda16de0e610 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2018i | https://catalogue.ceda.ac.uk/uuid/2457272c747f4d6ca33cb40833bd9cc2 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2018j | https://catalogue.ceda.ac.uk/uuid/8381d3f3998143fd9b53c7086b7061e3 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2018k | https://catalogue.ceda.ac.uk/uuid/f31e8e988c4144bebe13892b53d08e42 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2018l | https://catalogue.ceda.ac.uk/uuid/e7fa45e785a64481960c3b140038c948 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2018m | https://catalogue.ceda.ac.uk/uuid/cfe3102659f34d33b123b2a0043e4068 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2018n | https://catalogue.ceda.ac.uk/uuid/aae643e1a7614c24b6b604dea82cad93 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2018o | https://catalogue.ceda.ac.uk/uuid/84faf575c8e841a3a16476b05cbd657d | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2019a | https://catalogue.ceda.ac.uk/uuid/41e2300068b44fa190f24272dc08dcd0 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2019b | https://catalogue.ceda.ac.uk/uuid/5c9935b8b8854baeb7a256446293c03b | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2019c | https://catalogue.ceda.ac.uk/uuid/0e289294f2c141bca545cd9d7fcb62d0 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2019d | https://catalogue.ceda.ac.uk/uuid/e1c0c34e0cc942898b3626efd1dcc095 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2019e | https://catalogue.ceda.ac.uk/uuid/925e3f0e807243e2936cc492f5207af6 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2019f | https://catalogue.ceda.ac.uk/uuid/81332b9a10f14bda8a1a83b6463bb6de | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2019g | https://catalogue.ceda.ac.uk/uuid/1dd4c30a78d84e628cd8097bae3148fd | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2019h | https://catalogue.ceda.ac.uk/uuid/ef5c6596cae548c6aea9dea181c7624c | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2019i | https://catalogue.ceda.ac.uk/uuid/e3dbdc32f7b6476e949d52d8d3990205 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2019j | https://catalogue.ceda.ac.uk/uuid/88d02eb5a6c14952aa88028894d8a69c | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2019k | https://catalogue.ceda.ac.uk/uuid/1e3fcdc14e2246c69fc54f0e1fe7a6ca | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2019l | https://catalogue.ceda.ac.uk/uuid/94f3670150de4bac90773806e26646f2 | ceda |  |
| ESA Greenland Ice Sheet CCI project team 2019m | https://catalogue.ceda.ac.uk/uuid/ada968fd392d49fbbb07ac84eeb23ac6 | ceda |  |
| Fahnestock 2016 | 10.1016/j.rse.2015.11.023 | crossref |  |
| Gardner 2022 | 10.5067/6II6VW8LLWJ7 | datacite |  |
| Gardner 2025 | 10.5194/tc-19-3517-2025 | crossref |  |
| Gerrish 2024 | 10.5285/f2792d06-1e9d-4e00-a5c6-37d43bee5297 | datacite | doubled URL prefix; see A4 |
| Goelzer 2018 | 10.5194/tc-12-1433-2018 | crossref |  |
| Greene 2025 | 10.1126/science.adx6654 | crossref |  |
| Guizar-Sicairos 2008 | 10.1364/OL.33.000156 | crossref |  |
| Hogg 2025 | 10.5285/C0B464B3DA9845758CD33591E57C4ABF | datacite |  |
| Joughin 2002 | 10.3189/172756402781817978 | crossref |  |
| Joughin 2023a | 10.5067/USBL3Z8KF9C3 | datacite |  |
| Joughin 2023b | 10.5067/EGKZX6FXXM4P | datacite |  |
| Joughin 2023c | 10.5067/V5KW64S63OSN | datacite |  |
| Joughin 1998 | 10.1109/36.655315 | crossref |  |
| Joughin 2021a | 10.1126/sciadv.abg3080 | crossref | duplicate; see A3 |
| Joughin 2021b | 10.1126/sciadv.abg3080 | crossref | duplicate; see A3 |
| Joughin 2018a | 10.5194/tc-12-2211-2018 | crossref | duplicate; see A3 |
| Joughin 2018b | 10.5194/tc-12-2211-2018 | crossref | duplicate; see A3 |
| Joughin 2018c | 10.1017/jog.2017.73 | crossref | registry year 2017 |
| Joughin 2010 | 10.3189/002214310792447734 | crossref |  |
| Joughin 2015 | 10.5067/OC7B04ZM9G6Q | datacite |  |
| Kovács 2026 | 10.1038/s41597-026-06765-8 | crossref |  |
| Lei 2022 | 10.5194/essd-14-5111-2022 | crossref |  |
| Li 2023 | 10.1038/s41467-023-39588-x | crossref |  |
| Luetzenburg 2026 | 10.5194/essd-18-411-2026 | crossref | text says 2025; see A4 |
| Lüttig 2017 | 10.3390/rs9101062 | crossref |  |
| Mankoff 2025 | 10.22008/FK2/XKQVL7 | datacite | registry year 2020 |
| Mankoff 2020 | 10.5194/essd-12-2811-2020 | crossref |  |
| Mankoff 2020 | 10.5194/essd-12-1367-2020 | crossref |  |
| Merryman Boncori 2018 | 10.3390/rs10060929 | crossref |  |
| Miles 2026 | 10.5281/zenodo.20038593 | datacite |  |
| Millan 2022 | 10.1038/s41561-021-00885-z | crossref |  |
| Moore 2023 | 10.1007/s00418-023-02209-1 | crossref |  |
| Morlighem 2020 | 10.1038/s41561-019-0510-8 | crossref | registry year 2019 |
| Mouginot 2014 | 10.1002/2013GL059069 | crossref |  |
| Mouginot 2019 | 10.7280/D1WT11 | datacite |  |
| Mouginot 2017 | 10.3390/rs9040364 | crossref |  |
| Mouginot 2017a | 10.5067/9T4EPQXTJYW9 | datacite |  |
| Mouginot 2017b | 10.5067/AXE4121732AD | datacite |  |
| Otosaka 2023 | 10.5194/essd-15-1597-2023 | crossref |  |
| Rignot 2014 | 10.5067/MEASURES/CRYOSPHERE/NSIDC-0545.001 | datacite |  |
| Rignot 2022 | 10.1029/2022GL100141 | crossref |  |
| Rignot 2022 | 10.5067/FB851ZIZYX5O | datacite |  |
| Rosenau 2015 | 10.1016/j.rse.2015.07.012 | crossref |  |
| Rott 2011 | 10.5194/tc-5-125-2011 | crossref |  |
| Rott 2018 | 10.5194/tc-12-1273-2018 | crossref |  |
| Seroussi 2019 | 10.5194/tc-13-1441-2019 | crossref |  |
| Sole 2026 | 10.15131/shef.data.33113009.v1 | datacite |  |
| Solgaard 2021a | 10.5194/essd-13-3491-2021 | crossref | duplicate; see A3 |
| Solgaard 2021b | 10.5194/essd-13-3491-2021 | crossref | duplicate; see A3 |
| Solgaard 2026 | 10.22008/FK2/K70OPK | datacite |  |
| Strozzi 2002 | 10.1109/TGRS.2002.805079 | crossref |  |
| Tatem 2008 | 10.1511/2008.74.390 | crossref |  |
| Tedstone 2015 | 10.1038/nature15722 | crossref |  |
| The Locust Authors 2023 |  | GitHub | year wrong; see A4 |
| Tuckett 2019 | 10.1038/s41467-019-12039-2 | crossref |  |
| Wallis 2023 | 10.1038/s41561-023-01131-4 | crossref |  |
| Williams 2020 | 10.1038/s41598-020-58355-2 | crossref |  |
| Wuite 2026 | 10.1016/j.rse.2025.115092 | crossref |  |
| Wuite 2015 | 10.5194/tc-9-957-2015 | crossref |  |
