"""The trail cameras at Flask 1: web-sized copies of every photo, an index for the site, and links to the originals.

Two SpyPoint FORCE-PRO-S 2.0 cameras:
  aws    on the AWS, every 6 hours. The photo list and times come from trail_cam_frames_coarse8.zarr (made by
         code/trail_cams/trail_cam_datetimes.ipynb, EXIF times checked against the burned-in stamp).
  pole   on a pole looking at the AWS, every hour. The photo list and times come from each photo's EXIF
         DateTimeOriginal (which matches the burned-in stamp).
Both clocks are UTC.

Writes, under data/camera/ (AWS camera) and data/pole_camera/ (pole camera):
  index.json                    one entry per photo: time, file key, night/infrared flag, brightness
  web/<key>.webp                1280 x 720
  thumb/<key>.webp              320 x 180
  full/<key>.jpg                (AWS camera only) symlink to the original 3840 x 2160 JPEG; the pole camera's
                                originals (14.5 GB) are not put on the site
  aws_camera_timelapse_4k.mp4   (AWS camera) symlink to the timelapse video

Existing web/thumb files are kept, so a rerun only processes new photos (use --force to redo them).
"""

import argparse
import os
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
import xarray as xr
from PIL import Image

from common import CAMERA_DIR, DATA, POLE_CAMERA_DIR, human, link_or_copy, write_json

WEB_SIZE, THUMB_SIZE = (1280, 720), (320, 180)
STAMP_FRACTION = 2040 / 2160  # rows below this are the burned-in date/temperature bar
IR_COLOUR = 4.0  # mean |R-G| + |G-B| below this (0-510 scale) = a grey night/infrared photo
EXIF_DATETIME_ORIGINAL, EXIF_IFD = 0x9003, 0x8769


def aws_photos():
    ds = xr.open_zarr(CAMERA_DIR / "trail_cam_frames_coarse8.zarr", consolidated=False)
    return pd.DataFrame({"time": pd.to_datetime(ds.time.values), "photo": ds.photo.values})


def exif_photos(dcim):
    """Every JPEG under dcim with its EXIF DateTimeOriginal."""
    rows = []
    for path in sorted(dcim.glob("*/*.JPG")):
        stamp = Image.open(path).getexif().get_ifd(EXIF_IFD).get(EXIF_DATETIME_ORIGINAL)
        rows.append((pd.to_datetime(stamp, format="%Y:%m:%d %H:%M:%S"), str(path.relative_to(dcim))))
    return pd.DataFrame(rows, columns=["time", "photo"]).sort_values("time", ignore_index=True)


CAMERAS = {
    "aws": {
        "out": DATA / "camera", "dcim": CAMERA_DIR / "DCIM", "photos": aws_photos,
        "video": CAMERA_DIR / "aws_camera_timelapse_4k.mp4",
        "info": {"name": "AWS camera", "camera": "SpyPoint FORCE-PRO-S 2.0 on the Flask 1 AWS",
                 "interval": "every 6 hours (01:00, 07:00, 13:00, 19:00 UTC)", "step": 6 * 3600,
                 "time": "EXIF DateTime; the camera clock is set to UTC"},
    },
    "pole": {
        "out": DATA / "pole_camera", "dcim": POLE_CAMERA_DIR / "DCIM",
        "photos": lambda: exif_photos(POLE_CAMERA_DIR / "DCIM"),
        "originals": False,  # web-size copies only: the 14.5 GB of originals stay with the project
        "info": {"name": "Pole camera", "camera": "SpyPoint FORCE-PRO-S 2.0 on a pole at Flask 1, looking at the AWS",
                 "interval": "every hour", "step": 3600,
                 "time": "EXIF DateTimeOriginal (as burned into the photo); the camera clock is UTC"},
    },
}


def process(args):
    src, key, out, force = args
    web, thumb = out / "web" / f"{key}.webp", out / "thumb" / f"{key}.webp"
    if force or not (web.exists() and thumb.exists()):
        im = Image.open(src)
        im.draft("RGB", (im.width // 2, im.height // 2))  # fast half-resolution JPEG decode
        im = im.convert("RGB")
        im.resize(WEB_SIZE, Image.LANCZOS).save(web, "WEBP", quality=80, method=5)
        small = im.resize(THUMB_SIZE, Image.LANCZOS)
        small.save(thumb, "WEBP", quality=70, method=5)
    else:
        small = Image.open(thumb).convert("RGB")
    a = np.asarray(small, dtype="float32")[: int(THUMB_SIZE[1] * STAMP_FRACTION)]
    colour = float(np.mean(np.abs(a[..., 0] - a[..., 1]) + np.abs(a[..., 1] - a[..., 2])))
    return key, colour, float(a.mean()), web.stat().st_size, thumb.stat().st_size, Path(src).stat().st_size


def build(name, force):
    cam = CAMERAS[name]
    out = cam["out"]
    originals = cam.get("originals", True)
    for sub in ("web", "thumb", *(["full"] if originals else [])):
        (out / sub).mkdir(parents=True, exist_ok=True)
    photos = cam["photos"]()
    photos["key"] = photos.time.dt.strftime("%Y%m%d_%H%M%S")
    photos["path"] = [str(cam["dcim"] / p) for p in photos.photo]
    assert photos.key.is_unique, f"{name}: two photos share a time"
    print(f"{name}: {len(photos)} photos, {photos.time.min()} to {photos.time.max()}")

    jobs = [(p, k, out, force) for p, k in zip(photos.path, photos.key)]
    results = {}
    with ProcessPoolExecutor(max_workers=os.cpu_count()) as pool:
        for i, r in enumerate(pool.map(process, jobs, chunksize=8)):
            results[r[0]] = r
            if (i + 1) % 1000 == 0:
                print(f"  {i + 1}/{len(jobs)}")
    if originals:
        for p, k in zip(photos.path, photos.key):
            link_or_copy(p, out / "full" / f"{k}.jpg")
    elif (out / "full").exists():
        raise SystemExit(f"{out / 'full'} exists, but this camera's originals are not to be published: remove it")

    frames, sizes = [], {"web": 0, "thumb": 0, "full": 0}
    for row in photos.itertuples():
        _, colour, bright, web_b, thumb_b, full_b = results[row.key]
        sizes["web"] += web_b
        sizes["thumb"] += thumb_b
        sizes["full"] += full_b
        frames.append({
            "t": int(row.time.value // 10**9),
            "k": row.key,
            "p": row.photo,
            "ir": colour < IR_COLOUR,
            "b": round(bright, 1),
            "s": [web_b, full_b],
        })
    index = {**cam["info"], "originals": originals,
             "sizes": {"web": list(WEB_SIZE), "thumb": list(THUMB_SIZE), "full": [3840, 2160]},
             "totals": sizes, "frames": frames}
    video = cam.get("video")
    if video and video.exists():
        link_or_copy(video, out / video.name)
        index["video"] = {"path": f"data/{out.name}/{video.name}", "bytes": video.stat().st_size,
                          "description": "4K timelapse of the 13:00 and 19:00 UTC photos"}
    write_json(out / "index.json", index)
    n_ir = sum(f["ir"] for f in frames)
    print(f"{name}: {n_ir} night/infrared photos; web {human(sizes['web'])}, thumbs {human(sizes['thumb'])}, "
          f"originals {human(sizes['full'])}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true", help="re-make existing web and thumbnail images")
    args = parser.parse_args()
    for name in CAMERAS:
        build(name, args.force)


if __name__ == "__main__":
    main()
