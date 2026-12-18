"""Copy the web page into the site folder and write data/manifest.json from the other steps' outputs.

The manifest is everything the page needs before any tab opens: the Flask outline, and when each
dataset has data (for the timeline across the top).
"""

import gzip
import json
import shutil
from datetime import datetime, timezone

from common import AOI, AOI_VERTICES, DATA, FLASK1, LANDSAT, OUT, REPO_LOGO, WEB, write_json


# Dated events marked on the timeline, the weather-station charts and the camera caption.
# Each covers one whole day (UTC); add more here.
EVENTS = [
    {"date": "2025-01-09", "label": "Lake drains"},
]


def spans(times, gap):
    """Merge sorted times into [start, end] runs with no gap longer than `gap` seconds."""
    out = []
    for t in times:
        if out and t - out[-1][1] <= gap:
            out[-1][1] = t
        else:
            out.append([t, t])
    return out


def load(path):
    opener = gzip.open if str(path).endswith(".gz") else open
    with opener(path, "rt", encoding="utf-8") as f:
        return json.load(f)


def main():
    for item in WEB.iterdir():
        dest = OUT / item.name
        if item.is_dir():
            shutil.copytree(item, dest, dirs_exist_ok=True)
        else:
            shutil.copy2(item, dest)
    (OUT / "assets").mkdir(exist_ok=True)
    shutil.copy2(REPO_LOGO, OUT / "assets" / "fram_logo.png")

    aws = load(DATA / "aws" / "aws.json.gz")
    gnss = load(DATA / "gnss" / "gnss.json.gz")
    climate = load(DATA / "climate" / "climate.json.gz")
    camera = load(DATA / "camera" / "index.json")
    pole = load(DATA / "pole_camera" / "index.json")
    landsat = load(DATA / "landsat" / "index.json.gz")
    worldview = load(DATA / "worldview" / "index.json")
    dem = load(DATA / "dem" / "index.json")
    hourly = aws["tables"]["hourly"]["time"]
    cam_times = [f["t"] for f in camera["frames"]]
    pole_times = [f["t"] for f in pole["frames"]]

    def epoch(iso):
        return int(datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp())

    manifest = {
        "built": int(datetime.now(timezone.utc).timestamp()),
        "aoi": {"bounds": list(AOI), "vertices": AOI_VERTICES, "flask1": list(FLASK1)},
        "aws": {"range": aws["range"], "spans": spans(hourly, 2 * 3600), "product": aws["product"],
                "downloads": aws["downloads"]},
        "gnss": {"range": gnss["range"], "spans": spans(gnss["tables"]["pos5"]["time"], 2 * 3600),
                 "lines": gnss["lines"], "version": gnss["version"], "bases": gnss["bases"], "downloads": gnss["downloads"]},
        "climate": {"range": climate["range"], "ranges": climate["ranges"], "missing": climate["missing"],
                    "downloads": climate["downloads"]},
        "camera": {"range": [cam_times[0], cam_times[-1]], "count": len(cam_times),
                   "spans": spans(cam_times, 7 * 3600), "times": cam_times, "video": camera.get("video")},
        "pole": {"range": [pole_times[0], pole_times[-1]], "count": len(pole_times), "spans": spans(pole_times, 2 * 3600),
                 "times": pole_times, "totals": pole["totals"]},
        "landsat": [[epoch(s["t"]), s["cloud"]] for s in landsat["scenes"]],
        "landsatViewer": f"{LANDSAT}/index.html",
        "worldview": [[epoch(s["t"]), s["cover"]] for s in worldview["scenes"]],
        "dem": [int(datetime.fromisoformat(s["date"] + "T12:00:00+00:00").timestamp()) for s in dem["strips"]],
        "events": [{**e, "t": int(datetime.fromisoformat(e["date"] + "T00:00:00+00:00").timestamp()),
                    "end": int(datetime.fromisoformat(e["date"] + "T00:00:00+00:00").timestamp()) + 86400}
                   for e in EVENTS],
    }
    write_json(DATA / "manifest.json", manifest)
    print(f"site written to {OUT}")


if __name__ == "__main__":
    main()
