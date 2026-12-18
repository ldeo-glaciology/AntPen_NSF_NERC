# Landsat record

This moved to its own repository, [ldeo-glaciology/landsat-record](https://github.com/ldeo-glaciology/landsat-record),
with its history. It builds a browsable record of every Landsat scene over an Antarctic site: crops at native
resolution, Cloud Optimized GeoTIFFs, and a viewer page that can be published to `gs://ldeo-glaciology`.

On CryoCloud:

```bash
pip install --user git+https://github.com/ldeo-glaciology/landsat-record
landsat-record run flask_region --publish
```

`flask_region` already has its outline on scratch from the notebook runs. For a new site, give an outline on its
first run, e.g. `--bbox W S E N` in lon/lat. The Flask outline is `sites/flask_region.geojson` in the new repository.
