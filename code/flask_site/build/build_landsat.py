"""Landsat: a compact copy of the Flask Landsat record's scene list for the site.

The record itself (browse images and Cloud Optimized GeoTIFFs for every scene since 1973) stays where
landsat-record publishes it, gs://ldeo-glaciology/landsat/flask_region. The site shows its browse images
and links its GeoTIFFs directly. Only the scene list is copied, because that bucket doesn't send CORS
headers, so a page on another host can't read its index.json. Rerun this after `landsat-record update`
to pick up new scenes (the site also tries the live list first, in case CORS is ever enabled).

Writes data/landsat/index.json.gz.
"""

import json
import urllib.request

from common import DATA, LANDSAT, human, write_json


def main():
    with urllib.request.urlopen(f"{LANDSAT}/index.json", timeout=60) as r:
        record = json.load(r)
    scenes = []
    for s in record["scenes"]:
        grids, bands = {}, {}
        for name, info in s["images"].items():
            key = f"{info['res']:g}"
            grids.setdefault(key, [round(v, 1) for v in info["bounds"]])
            bands[name] = [key, info["valid"]]
        scenes.append({
            "id": s["id"], "t": s["datetime"], "platform": s["platform"], "cloud": s.get("cloud"),
            "sun": round(s["sun"], 2) if s.get("sun") is not None else None,
            "grids": grids, "bands": bands, "composite": s.get("composite"), "default": s.get("default"),
        })
    out = {
        "title": record["title"], "product": record["product"], "crs": record["crs"],
        "base": LANDSAT, "viewer": f"{LANDSAT}/index.html", "cogs": record.get("cogs_available", False),
        "scenes": scenes,
    }
    path = write_json(DATA / "landsat" / "index.json.gz", out, gz=True)
    print(f"{len(scenes)} scenes, {scenes[0]['t'][:10]} to {scenes[-1]['t'][:10]}; "
          f"wrote {path} ({human(path.stat().st_size)})")


if __name__ == "__main__":
    main()
