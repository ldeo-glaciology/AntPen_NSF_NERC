"""Pull the numbers behind the SHIVER story straight from the public Zarr stores on Source Cooperative.

    python pull_data.py CACHE_DIR [maps|series|chips|sizes ...]

Raw arrays are cached as .npz; prepare_assets.py turns them into the files in assets/.
"""
import sys, json, time, os
import numpy as np, pandas as pd, xarray as xr
from pyproj import Transformer

CACHE = sys.argv[1]
STEPS = sys.argv[2:] or ["maps", "series", "chips", "sizes"]
BASE = "https://data.source.coop/uos-shiver"
url = lambda sheet, kind: f"{BASE}/{sheet}/{sheet}_multisource_velocity_{kind}.zarr"
SHEETS = {"antarctica": "EPSG:3031", "greenland": "EPSG:3413"}


def sources(ds):
    v = ds.data_source.compute().values
    return np.array([s.decode() if isinstance(s, bytes) else str(s) for s in v])


def bounds(ds):
    return pd.DataFrame(ds.time_bnds.compute().values, columns=["start", "end"])


def pick(ds, src, start):
    """Index of the epoch of source `src` that starts in year `start`."""
    s, b = sources(ds), bounds(ds)
    i = np.where((s == src) & (b.start.dt.year == start))[0]
    assert len(i), (src, start)
    return int(i[0])


def grab(ds, i, names=("speed", "vx", "vy")):
    return {n: ds[n].isel(time=i).compute().values.astype("f4") for n in names}


def maps():
    A = "antarctica"
    ds = xr.open_zarr(url(A, "spatial"), group="3", consolidated=True)  # 1.6 km
    new, old = pick(ds, "MEaSUREs_multiyear", 2020), pick(ds, "MEaSUREs_multiyear", 1995)
    a, o = grab(ds, new), grab(ds, old, ("speed",))
    np.savez_compressed(f"{CACHE}/ant_map.npz", speed=a["speed"], vx=a["vx"], vy=a["vy"], old=o["speed"], x=ds.x.values, y=ds.y.values)
    print("ant map", a["speed"].shape, np.isfinite(a["speed"]).mean(), np.isfinite(o["speed"]).mean(), np.isfinite(a["vx"]).mean())

    G = "greenland"
    ds = xr.open_zarr(url(G, "spatial"), group="2", consolidated=True)  # 800 m
    i = pick(ds, "MEaSUREs_annual", 2022)
    g = grab(ds, i)
    np.savez_compressed(f"{CACHE}/gre_map.npz", speed=g["speed"], vx=g["vx"], vy=g["vy"], x=ds.x.values, y=ds.y.values)
    print("gre map", g["speed"].shape, np.isfinite(g["speed"]).mean())


SITES = {
    # Fig. 7 of the paper / docs notebook coordinates
    "pig": ("antarctica", -99.6068, -75.2051, 3000),
    "saq": ("greenland", -50.1874, 68.8267, 500),
    # further sites used in the article
    "crane": ("antarctica", -62.30, -65.36, 1500),
    "totten": ("antarctica", 116.33, -67.09, 3000),
    "wgr": ("greenland", -49.0, 67.1, 10000),
}


def series():
    only = [s for s in sys.argv[3:]] if len(sys.argv) > 3 else SITES
    for name in only:
        sheet, lon, lat, buf = SITES[name]
        ds = xr.open_zarr(url(sheet, "timeseries"), consolidated=True).sortby("time")
        tr = Transformer.from_crs("EPSG:4326", SHEETS[sheet], always_xy=True)
        x, y = tr.transform(lon, lat)
        ys = slice(y + buf, y - buf) if ds.y[0] > ds.y[-1] else slice(y - buf, y + buf)
        sub = ds.sel(x=slice(x - buf, x + buf), y=ys)
        t0 = time.time()
        speed = sub.speed.compute().values.astype("f4")
        err = sub.speed_error.compute().values.astype("f4")
        took = time.time() - t0
        med = np.nanmedian(speed.reshape(speed.shape[0], -1), axis=1)
        emed = np.nanmedian(err.reshape(err.shape[0], -1), axis=1)
        cnt = np.isfinite(speed).reshape(speed.shape[0], -1).sum(1)
        b = bounds(ds)
        np.savez_compressed(f"{CACHE}/ts_{name}.npz", med=med, err=emed, count=cnt, src=sources(ds),
                            start=b.start.values.astype("datetime64[s]").astype("f8"),
                            end=b.end.values.astype("datetime64[s]").astype("f8"),
                            time=ds.time.values.astype("datetime64[s]").astype("f8"), x=x, y=y, buf=buf, took=took, npx=speed.shape[1]*speed.shape[2])
        print(name, "valid", int(np.isfinite(med).sum()), "of", len(med), "px", speed.shape[1:], f"{took:.1f}s", "sources", len(set(sources(ds)[np.isfinite(med)])))


def chips():
    """A 128 km square over Pine Island Glacier at the full 200 m resolution, from every source that sees it."""
    sheet = "antarctica"
    ds = xr.open_zarr(url(sheet, "spatial"), group="0", consolidated=True)
    tr = Transformer.from_crs("EPSG:4326", SHEETS[sheet], always_xy=True)
    cx, cy = tr.transform(-100.6, -75.1)
    half = 64000
    sub = ds.sel(x=slice(cx - half, cx + half), y=slice(cy + half, cy - half))
    src, b = sources(ds), bounds(ds)
    ts = np.load(f"{CACHE}/ts_pig.npz", allow_pickle=True)
    ok = np.isfinite(ts["med"])
    # the store is already in time order, so the indices line up with the time-series file
    order = np.argsort(ds.time.values)
    valid = np.zeros(len(src), bool); valid[order[ok]] = True
    keep = np.where(valid)[0]
    print("epochs over PIG box", len(keep))
    wanted = {}
    for i in keep:
        s, year = src[i], b.start[i].year
        wanted.setdefault((s, year), []).append(i)
    # at most one epoch per source and year, the middle one
    idx = sorted({v[len(v) // 2] for v in wanted.values()}, key=lambda i: b.start[i])
    print("chips", len(idx))
    out = {}
    for n, i in enumerate(idx):
        sp = sub.speed.isel(time=i).compute().values.astype("f4")
        cov = float(np.isfinite(sp).mean())
        print(n, i, src[i], str(b.start[i])[:10], str(b.end[i])[:10], round(cov, 3), flush=True)
        out[str(i)] = sp
    np.savez_compressed(f"{CACHE}/pig_chips.npz", **out, idx=np.array(idx), src=src[idx],
                        start=b.start.values[idx].astype("datetime64[s]").astype("f8"), end=b.end.values[idx].astype("datetime64[s]").astype("f8"),
                        x=sub.x.values, y=sub.y.values)


def chips2():
    """The oldest Pine Island epochs, which sit outside the 6 km box used for the time series."""
    ds = xr.open_zarr(url("antarctica", "spatial"), group="0", consolidated=True)
    tr = Transformer.from_crs("EPSG:4326", SHEETS["antarctica"], always_xy=True)
    cx, cy = tr.transform(-100.6, -75.1)
    half = 64000
    sub = ds.sel(x=slice(cx - half, cx + half), y=slice(cy + half, cy - half))
    src, b = sources(ds), bounds(ds)
    out = {}
    for s in ["Rosanova_PIG74", "Scambos_PIG87", "ENVEO_Sentinel-1_PIG"]:
        for i in np.where(src == s)[0][:1 if s != "ENVEO_Sentinel-1_PIG" else 0]:
            sp = sub.speed.isel(time=int(i)).compute().values.astype("f4")
            print(s, str(b.start[i])[:10], str(b.end[i])[:10], float(np.isfinite(sp).mean()), np.nanmax(sp) if np.isfinite(sp).any() else None)
            out[s] = sp
    np.savez_compressed(f"{CACHE}/pig_chips2.npz", **out)


def change_hi():
    """Speed change at higher resolution for two regions of Figure 8 of the paper."""
    ds = xr.open_zarr(url("antarctica", "spatial"), group="1", consolidated=True)  # 400 m
    new, old = pick(ds, "MEaSUREs_multiyear", 2020), pick(ds, "MEaSUREs_multiyear", 1995)
    tr = Transformer.from_crs("EPSG:4326", SHEETS["antarctica"], always_xy=True)
    # bounding boxes in lat/lon from the docs notebook (simple_layers)
    regions = {"peninsula": (-64.2506, -61.9245, -66.7136, -62.3837), "ase": (-74.384, -89.529, -77.041, -113.937)}
    out = {}
    for name, (lat1, lon1, lat2, lon2) in regions.items():
        xs, ys = tr.transform([lon1, lon2, lon2, lon1], [lat1, lat1, lat2, lat2])
        pad = 15000
        sub = ds.sel(x=slice(min(xs) - pad, max(xs) + pad), y=slice(max(ys) + pad, min(ys) - pad))
        out[name + "_new"] = sub.speed.isel(time=new).compute().values.astype("f4")
        out[name + "_old"] = sub.speed.isel(time=old).compute().values.astype("f4")
        out[name + "_bbox"] = np.array([float(sub.x[0]), float(sub.x[-1]), float(sub.y[-1]), float(sub.y[0])])
        print(name, out[name + "_new"].shape, out[name + "_bbox"], "ok", np.isfinite(out[name + "_new"]).mean(), np.isfinite(out[name + "_old"]).mean())
    np.savez_compressed(f"{CACHE}/change_hi.npz", **out)


def sizes():
    """Real object sizes of the chunks a Pine Island time series needs, in each store."""
    import requests
    res = {}
    for kind in ["timeseries", "spatial", "cubed"]:
        kw = {"group": "0"} if kind == "spatial" else {}
        ds = xr.open_zarr(url("antarctica", kind), consolidated=True, **kw)
        ch = ds.speed.encoding["chunks"]
        ts = np.load(f"{CACHE}/ts_pig.npz")
        x0, y0 = float(ts["x"]), float(ts["y"])
        ix = int(np.argmin(np.abs(ds.x.values - x0))); iy = int(np.argmin(np.abs(ds.y.values - y0)))
        cy, cx = iy // ch[1], ix // ch[2]
        pre = url("antarctica", kind) + ("/0" if kind == "spatial" else "")
        T = ds.sizes["time"]
        ctimes = list(range(0, T, ch[0]))
        sample = ctimes if len(ctimes) <= 60 else list(np.array(ctimes)[np.linspace(0, len(ctimes) - 1, 60).astype(int)])
        tot, n = 0, 0
        for ct in sample:
            r = requests.head(f"{pre}/speed/c/{ct}/{cy}/{cx}", timeout=30)
            if r.ok and r.headers.get("content-length"):
                tot += int(r.headers["content-length"]); n += 1
        scale = len(ctimes) / max(1, len(sample))
        res[kind] = dict(chunks=list(ch), time_chunks=len(ctimes), sampled=len(sample), found=n, sample_bytes=tot, est_total_bytes=tot * scale)
        print(kind, res[kind])
    json.dump(res, open(f"{CACHE}/chunk_sizes.json", "w"), indent=1)


for s in STEPS:
    if s in globals():
        print("=====", s, flush=True)
        globals()[s]()
