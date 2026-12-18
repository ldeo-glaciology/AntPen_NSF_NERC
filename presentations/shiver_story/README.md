# SHIVER: the scroll story and video

A scroll-driven explainer and a vertical video about the SHIVER ice velocity archive, built the same way as the PHIRE story: scrolling drives one timeline on the page, and `scripts/render_video.mjs` steps the same timeline frame by frame to make the video.

- `index.html`: the article. Serve it with `python3 -m http.server 8766` and open http://localhost:8766. Add `?t=30` to hold it at 30 s, or `?video&v=short` for the video layout (best in a 540 × 960 window).
- `video/shiver_short.mp4`: the short video, 1080 × 1920, 30 fps, no sound. `npm install && npm run video` remakes it. `video/shiver_short_web.mp4` is a smaller copy for the page.
- `REFERENCE_AUDIT.md`: the reference and fact check of the manuscript.

## Edit it

- **Words:** `js/beats.js`. Each beat has an article text, a video caption and durations (`short` sets the length in the short video and whether the beat appears in it).
- **What happens when:** `Story.state()` in `js/main.js`, as fractions of each beat.
- **Drawing:** `js/scene.js`.

## Rebuild the data

`scripts/pull_data.py CACHE` reads the public stores on Source Cooperative. `scripts/prepare_assets.py CACHE assets` writes `assets/`. Some inputs come from the one-off scripts in `scripts/oneoff/`, which were run by hand and use relative cache paths: the epoch tables, the Sentinel-2 pair and its tracking, the map gap-fill fields and the exact chunk sizes. That folder also holds the fill-value check and the reference lookup behind `REFERENCE_AUDIT.md`. The method is described in the Sources section of the page.

Numbers quoted on the page are in `assets/manifest.json`. They will drift as the stores update, mainly the Greenland epoch count.
