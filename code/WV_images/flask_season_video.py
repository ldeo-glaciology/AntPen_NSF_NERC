"""Make a video of Flask Glacier through the 2025-26 melt season from Landsat and WorldView imagery.

The images are the layers ticked in the QGIS group "26-27-L_WV_record" of
remote sensing/AntarcticPeninsulaProject.qgz, plus the clear 18 Jan Landsat scene, Landsat scenes
from March and April 2026 that take it to the end of the season, and the 1 Dec 2025 and 2 Mar 2026
WorldView scenes found elsewhere under remote sensing/worldview. Each one is cropped to the same square,
labelled with its date and sensor, and shown for FRAME_SECONDS.

Run with an environment that has rasterio, Pillow and matplotlib (e.g. the pdem_tools env):

    python code/WV_images/flask_season_video.py

Needs ffmpeg, in that environment or on the PATH.
"""

import re
import shutil
import subprocess
import sys
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path

import numpy as np
import rasterio
from matplotlib import font_manager
from PIL import Image, ImageDraw, ImageFont
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT

REPO = Path(__file__).resolve().parents[2]
RS = REPO.parent / "remote sensing"
OUT_DIR = REPO / "presentations" / "flask_season_2025-26"

LANDSAT = "landsat/{}_02_T2_red_green_blue.tif"
WV_DEC = "worldview/fridge_1352_jkingslake/ortho/{}_01_P001_u16ns3031.tif"
WV_JAN = "worldview/jan26_FG/fridge_1385_jkingslake/ortho/{}_01_P001_u08rf3031.tif"
WV_APR = "worldview/jan26_FG/apr26_FG/fridge_1408_jkingslake/ortho/{}_01_P001_u16ns3031.tif"

IMAGES = [
    # One of the 1 Dec stereo pair (the other, 134237, covers slightly less of the crop).
    WV_DEC.format("WV03_20251201134339_10400100AEB70500_25DEC01134339-M1BS-510092016090"),
    WV_JAN.format("WV02_20260103133807_10300101209B3D00_26JAN03133807-M1BS-510155505010"),
    WV_JAN.format("WV03_20260108134535_10400100B3D0F700_26JAN08134535-M1BS-510173765020"),
    LANDSAT.format("LC08_L1GT_219106_20260108_20260114"),
    LANDSAT.format("LC09_L1GT_218106_20260109_20260109"),
    LANDSAT.format("LC08_L1GT_217106_20260110_20260115"),
    LANDSAT.format("LC09_L1GT_219106_20260116_20260116"),
    LANDSAT.format("LC09_L1GT_217106_20260118_20260119"),  # unticked in QGIS, but clear
    LANDSAT.format("LC09_L1GT_218106_20260125_20260125"),
    WV_JAN.format("WV02_20260126125003_10300101236D5400_26JAN26125003-M1BS-510205020070"),
    LANDSAT.format("LC08_L1GT_217106_20260126_20260204"),
    LANDSAT.format("LC08_L1GT_218106_20260202_20260217"),
    LANDSAT.format("LC09_L1GT_217106_20260203_20260203"),
    WV_APR.format("WV03_20260213132852_10400100B3259A00_26FEB13132852-M1BS-510249685060"),
    WV_APR.format("WV03_20260302130239_10400100B6944000_26MAR02130239-M1BS-510279542050"),
    # End of the season, added after the QGIS group.
    LANDSAT.format("LC08_L1GT_218106_20260306_20260313"),
    LANDSAT.format("LC08_L1GT_219106_20260313_20260328"),  # mostly cloud
    LANDSAT.format("LC09_L1GT_218106_20260314_20260314"),
    LANDSAT.format("LC09_L1GT_219106_20260321_20260321"),
    LANDSAT.format("LC08_L1GT_218106_20260407_20260416"),
    # Left out:
    # LANDSAT.format("LC08_L1GT_219106_20260124_20260130"),  # unticked in QGIS, cloudy
    # LANDSAT.format("LC08_L1GT_218106_20261016_20261021"),  # next spring, after the season
    # worldview/6234_2025nov05 (WV03, 4 Nov 2025): covers only 45% of the crop
    # worldview/6204_2025sep25 (WV02/WV03, 25 Sep 2025): winter, cloudy
]

# Square crop (EPSG:3031). It started as the largest square inside all four WorldView footprints
# (centred on -2369310, 1225125) and was moved a quarter of its width west to take in more of the
# melt ponds, so the WorldView frames have no data (black) in a small top-left corner (3-6% of the frame).
SIZE_M = 10_200.0
CENTER = (-2369310.0 - SIZE_M / 4, 1225125.0)
SIZE_PX = 1080
FRAME_SECONDS = 0.5
STRETCH_PERCENTILES = (1.0, 99.5)

SENSORS = {"LC08": "Landsat 8", "LC09": "Landsat 9", "WV02": "WorldView-2", "WV03": "WorldView-3"}


@dataclass
class Scene:
    path: Path
    sensor: str
    when: datetime

    @property
    def is_landsat(self):
        return self.sensor.startswith("Landsat")


def parse_scene(rel_path):
    path = RS / rel_path
    name = path.name
    if name.startswith("LC0"):
        acquired = name.split("_")[3]
        # Landsat crops carry no acquisition time; put them after a same-day WorldView scene.
        when = datetime.strptime(acquired + "235959", "%Y%m%d%H%M%S")
    else:
        when = datetime.strptime(re.match(r"WV0\d_(\d{14})_", name).group(1), "%Y%m%d%H%M%S")
    return Scene(path, SENSORS[name[:4]], when)


def grid():
    res = SIZE_M / SIZE_PX
    x0 = CENTER[0] - SIZE_M / 2
    y1 = CENTER[1] + SIZE_M / 2
    return from_origin(x0, y1, res, res)


def read_rgb(scene):
    """Read a scene's red, green and blue bands onto the frame grid, stretched to 0-255."""
    with rasterio.open(scene.path) as src:
        interp = [ci.name for ci in src.colorinterp]
        bands = [interp.index(c) + 1 for c in ("red", "green", "blue")]
        # Landsat (30 m) is upsampled; WorldView (~2 m) is averaged down.
        resampling = Resampling.cubic if scene.is_landsat else Resampling.average
        with WarpedVRT(src, crs="EPSG:3031", transform=grid(), width=SIZE_PX, height=SIZE_PX,
                       resampling=resampling, nodata=src.nodata) as vrt:
            data = vrt.read(bands, masked=True).astype("float32")
    if data.mask.any():
        print(f"  warning: {data.mask[0].mean():.1%} of the frame has no data")
    rgb = np.zeros((SIZE_PX, SIZE_PX, 3), "uint8")
    for i, band in enumerate(data):
        lo, hi = np.percentile(band.compressed(), STRETCH_PERCENTILES)
        scaled = np.clip((band.filled(lo) - lo) / (hi - lo), 0, 1)
        rgb[..., i] = np.round(scaled * 255)
    return rgb


def font(size, bold=True):
    path = font_manager.findfont(f"DejaVu Sans:{'bold' if bold else 'normal'}")
    return ImageFont.truetype(path, size)


def annotate(rgb, scene, scenes):
    img = Image.fromarray(rgb).convert("RGBA")
    overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    pad = 28

    # Date and sensor, top left.
    date_font, sensor_font = font(56), font(30, bold=False)
    date_text = f"{scene.when.day} {scene.when:%b %Y}"
    dw = draw.textbbox((0, 0), date_text, font=date_font)[2]
    sw = draw.textbbox((0, 0), scene.sensor, font=sensor_font)[2]
    draw.rounded_rectangle((pad - 16, pad - 12, pad + max(dw, sw) + 16, pad + 112), 12, fill=(0, 0, 0, 150))
    draw.text((pad, pad - 4), date_text, font=date_font, fill="white")
    draw.text((pad, pad + 66), scene.sensor, font=sensor_font, fill=(225, 225, 225, 255))

    # Season timeline along the bottom: a tick per image, the current one highlighted.
    first = min(s.when.date() for s in scenes)
    last = max(s.when.date() for s in scenes)
    tl_x0, tl_x1, tl_y = pad + 20, SIZE_PX - pad - 20, SIZE_PX - 52
    draw.rounded_rectangle((pad - 8, tl_y - 34, SIZE_PX - pad + 8, SIZE_PX - pad + 14), 12, fill=(0, 0, 0, 120))

    def x_of(d):
        return tl_x0 + (tl_x1 - tl_x0) * (d - first).days / max((last - first).days, 1)

    draw.line((tl_x0, tl_y, tl_x1, tl_y), fill=(255, 255, 255, 160), width=3)
    month = date(first.year, first.month, 1)
    small = font(18, bold=False)
    while month <= last:
        if month >= first:
            draw.line((x_of(month), tl_y - 8, x_of(month), tl_y + 8), fill=(255, 255, 255, 200), width=2)
        label_day = max(month, first)
        draw.text((x_of(label_day) + 4, tl_y - 30), f"{month:%b}", font=small, fill=(255, 255, 255, 220))
        month = date(month.year + month.month // 12, month.month % 12 + 1, 1)
    for s in scenes:
        x = x_of(s.when.date())
        draw.ellipse((x - 4, tl_y - 4, x + 4, tl_y + 4), fill=(255, 255, 255, 140))
    x = x_of(scene.when.date())
    draw.ellipse((x - 10, tl_y - 10, x + 10, tl_y + 10), fill=(255, 196, 0, 255), outline="black", width=2)

    # 2 km scale bar, above the timeline on the right.
    bar_px = 2000 / (SIZE_M / SIZE_PX)
    bx1, by = SIZE_PX - pad - 8, tl_y - 62
    bx0 = bx1 - bar_px
    draw.rounded_rectangle((bx0 - 12, by - 32, bx1 + 12, by + 14), 10, fill=(0, 0, 0, 120))
    draw.rectangle((bx0, by - 3, bx1, by + 3), fill="white")
    label = "2 km"
    lw = draw.textbbox((0, 0), label, font=small)[2]
    draw.text(((bx0 + bx1 - lw) / 2, by - 28), label, font=small, fill="white")

    return Image.alpha_composite(img, overlay).convert("RGB")


def main():
    scenes = sorted((parse_scene(p) for p in IMAGES), key=lambda s: s.when)
    frames_dir = OUT_DIR / "frames"
    if frames_dir.exists():
        shutil.rmtree(frames_dir)
    frames_dir.mkdir(parents=True)

    for i, scene in enumerate(scenes):
        print(f"{i + 1:2d}/{len(scenes)} {scene.when:%Y-%m-%d} {scene.sensor:12s} {scene.path.name}")
        frame = annotate(read_rgb(scene), scene, scenes)
        frame.save(frames_dir / f"{i:03d}_{scene.when:%Y%m%d}_{scene.sensor.replace(' ', '')}.png")

    video = OUT_DIR / "flask_season_2025-26.mp4"
    # Prefer the environment's ffmpeg: the Homebrew one can break when its libraries are upgraded.
    env_ffmpeg = Path(sys.prefix) / "bin" / "ffmpeg"
    ffmpeg = str(env_ffmpeg) if env_ffmpeg.exists() else "ffmpeg"
    subprocess.run([
        ffmpeg, "-y", "-loglevel", "error",
        "-framerate", str(1 / FRAME_SECONDS), "-pattern_type", "glob", "-i", str(frames_dir / "*.png"),
        "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-crf", "16", "-movflags", "+faststart",
        str(video),
    ], check=True)
    print(f"wrote {video}")


if __name__ == "__main__":
    main()
