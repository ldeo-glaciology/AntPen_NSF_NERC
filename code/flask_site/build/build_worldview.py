"""Worldview: reduced-resolution browse images of every PGC Worldview scene over Flask.

NextView licence: full-resolution imagery must not be posted on a public website, and everything shown
must carry the copyright line. So the site only gets plain images (no georeferencing in the files) at
RES metres, each scene's parts mosaicked over the Flask outline. Multispectral scenes are shown in
natural colour from their red/green/blue bands; WV01 (panchromatic only) in grey.

Writes, under data/worldview/:
  index.json                 the scenes (sensor, time, extent, coverage) and their files
  <scene>.webp               RES m, transparent outside the image, for the map
  <scene>_preview.webp       PREVIEW_RES m, loaded first
  <scene>.jpg                RES m with the copyright line on a strip below, for download

PGC asks for approval before NextView imagery is displayed publicly; get it before sharing the site.
"""

import argparse
import math
import re
from collections import defaultdict
from datetime import datetime, timezone

import numpy as np
import rasterio
from PIL import Image, ImageDraw, ImageFont
from rasterio.enums import ColorInterp, Resampling
from rasterio.merge import merge

from common import AOI, DATA, WV_ROOT, WV_SKIP, human, write_json

OUT = DATA / "worldview"
RES = 4.0
PREVIEW_RES = 16.0
MIN_COVER = 0.05  # skip scenes covering less than this fraction of the outline
STRETCH = (0.5, 99.8)  # percentiles
NAME = re.compile(r"(WV0\d)_(\d{14})_([0-9A-F]{16})_\d{2}[A-Z]{3}\d{8}-(P1BS|M1BS)-\w+?_P(\d{3})_(u\d{2}\w\w)3031\.tif$")

BOUNDS = (math.floor(AOI[0] / PREVIEW_RES) * PREVIEW_RES, math.floor(AOI[1] / PREVIEW_RES) * PREVIEW_RES,
          math.ceil(AOI[2] / PREVIEW_RES) * PREVIEW_RES, math.ceil(AOI[3] / PREVIEW_RES) * PREVIEW_RES)


def find_scenes():
    scenes = defaultdict(lambda: {"P1BS": [], "M1BS": []})
    for path in sorted(WV_ROOT.rglob("WV0*_*.tif")):
        if any(part in WV_SKIP for part in path.relative_to(WV_ROOT).parts):
            continue
        m = NAME.search(path.name)
        if not m:
            continue
        sensor, stamp, catid, kind, _, _ = m.groups()
        try:
            with rasterio.open(path) as src:
                b = src.bounds
        except rasterio.errors.RasterioIOError:
            print(f"  unreadable, skipped: {path.name}")
            continue
        overlap = (max(0, min(b.right, AOI[2]) - max(b.left, AOI[0]))
                   * max(0, min(b.top, AOI[3]) - max(b.bottom, AOI[1])))
        if overlap == 0:
            continue
        s = scenes[catid]
        s["sensor"] = sensor
        s["time"] = min(s.get("time", stamp), stamp)
        s[kind].append(path)
    return scenes


def rgb_indexes(path):
    with rasterio.open(path) as src:
        ci = list(src.colorinterp)
    if src.count == 1:
        return [1]
    want = [ColorInterp.red, ColorInterp.green, ColorInterp.blue]
    if all(c in ci for c in want):
        return [ci.index(c) + 1 for c in want]
    return {8: [5, 3, 2], 4: [3, 2, 1], 3: [1, 2, 3]}[src.count]


def mosaic(paths, indexes, res):
    with rasterio.open(paths[0]) as src0:
        nodata = src0.nodata if src0.nodata is not None else 0
    sources = [rasterio.open(p) for p in paths]
    try:
        data, _ = merge(sources, bounds=BOUNDS, res=res, indexes=indexes, nodata=nodata,
                        resampling=Resampling.average)
    finally:
        for s in sources:
            s.close()
    valid = np.all(data != nodata, axis=0) & np.all(data > 0, axis=0)
    return data.astype("float32"), valid


def stretch(data, valid):
    out = np.zeros(data.shape[1:] + (data.shape[0],), dtype="uint8")
    if not valid.any():
        return out
    for i, band in enumerate(data):
        v = band[valid]
        sample = v[:: max(1, v.size // 2_000_000)]
        lo, hi = np.percentile(sample, STRETCH)
        scaled = np.clip((band - lo) / max(hi - lo, 1e-6), 0, 1)
        out[..., i] = np.round(scaled * 255).astype("uint8")
    return out


def to_image(rgb, valid):
    if rgb.shape[-1] == 1:
        rgb = np.repeat(rgb, 3, axis=-1)
    alpha = np.where(valid, 255, 0).astype("uint8")
    return Image.fromarray(np.dstack([rgb, alpha]), "RGBA")


def credit_jpeg(image, text, path):
    """Flatten onto white and add the copyright line on a strip below the image."""
    font_size = max(14, image.height // 150)
    try:
        font = ImageFont.load_default(size=font_size)
    except TypeError:
        font = ImageFont.load_default()
    strip = int(font_size * 2.2)
    canvas = Image.new("RGB", (image.width, image.height + strip), "white")
    canvas.paste(image, (0, 0), image)
    ImageDraw.Draw(canvas).text((font_size, image.height + strip // 2), text, fill="black", font=font, anchor="lm")
    canvas.save(path, "JPEG", quality=88, optimize=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true", help="re-make scenes that already have images")
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)

    scenes = find_scenes()
    print(f"{len(scenes)} Worldview scenes overlap the Flask outline")
    width = (BOUNDS[2] - BOUNDS[0]) / RES
    height = (BOUNDS[3] - BOUNDS[1]) / RES
    entries = []
    for catid, s in sorted(scenes.items(), key=lambda kv: kv[1]["time"]):
        t = datetime.strptime(s["time"], "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc)
        key = f"{s['sensor']}_{t:%Y%m%d_%H%M%S}"
        colour = bool(s["M1BS"])
        paths = s["M1BS"] if colour else s["P1BS"]
        display, preview, download = OUT / f"{key}.webp", OUT / f"{key}_preview.webp", OUT / f"{key}.jpg"
        credit = (f"Imagery © {t.year} DigitalGlobe, Inc. (NextView licence), provided by the Polar Geospatial "
                  f"Center. {s['sensor']} {t:%Y-%m-%d %H:%M} UTC, reduced to {RES:g} m. FRAM project, Flask Glacier.")
        if args.force or not (display.exists() and preview.exists() and download.exists()):
            data, valid = mosaic(paths, rgb_indexes(paths[0]), RES)
            cover = float(valid.mean())
            if cover < MIN_COVER:
                print(f"  {key}: covers {cover:.0%} of the outline, skipped")
                continue
            image = to_image(stretch(data, valid), valid)
            image.save(display, "WEBP", quality=82, method=5)
            image.resize((round(width * RES / PREVIEW_RES), round(height * RES / PREVIEW_RES)),
                         Image.LANCZOS).save(preview, "WEBP", quality=75, method=5)
            credit_jpeg(image, credit, download)
        else:
            with Image.open(display) as im:
                cover = float((np.asarray(im.getchannel("A")) > 0).mean())
        with rasterio.open(paths[0]) as src:
            native = round(abs(src.res[0]), 2)
        entries.append({
            "id": key, "sensor": s["sensor"], "t": t.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "kind": "colour" if colour else "panchromatic", "native_res": native, "cover": round(cover, 3),
            "files": {"display": f"data/worldview/{display.name}", "preview": f"data/worldview/{preview.name}",
                      "download": f"data/worldview/{download.name}"},
            "bytes": {"display": display.stat().st_size, "download": download.stat().st_size},
            "credit": credit,
        })
        print(f"  {key}: {'colour' if colour else 'pan'}, {len(paths)} part(s), covers {cover:.0%}, "
              f"{human(display.stat().st_size)}")
    write_json(OUT / "index.json", {
        "res": RES, "preview_res": PREVIEW_RES, "bounds": list(BOUNDS), "crs": "EPSG:3031",
        "licence": ("NextView licence: reduced-resolution images only; full-resolution imagery is not posted. "
                    "Images may not be used for commercial gain and must keep the copyright line."),
        "scenes": entries,
    })
    print(f"{len(entries)} scenes written")


if __name__ == "__main__":
    main()
