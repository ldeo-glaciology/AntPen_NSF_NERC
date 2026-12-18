"""Turn the cached arrays from pull_data.py into the files the story loads from assets/.

    python prepare_assets.py CACHE_DIR ASSETS_DIR
"""
import sys, json, re, base64, datetime as dt
from pathlib import Path
import numpy as np, pandas as pd
from PIL import Image
from scipy.ndimage import map_coordinates
from pyproj import Transformer
from matplotlib.colors import LinearSegmentedColormap

CACHE, OUT = Path(sys.argv[1]), Path(sys.argv[2])
(OUT / "chips").mkdir(parents=True, exist_ok=True)

# speed colours: cold and dark in the slow interior, hot along the fast outlets
SPEED = LinearSegmentedColormap.from_list("speed", ["#12233b", "#1a4b78", "#1f8aa8", "#5cc9bd", "#dff3cf", "#ffd166", "#ff7a3c"], N=1024)
SPEED_MIN, SPEED_MAX = 1.0, 4000.0
# speed change: blue for slowing, hot for speeding up, transparent near zero
CHANGE = LinearSegmentedColormap.from_list("change", ["#7cc4ff", "#2f6fd0", "#10233f", "#b3341f", "#ff7a3c", "#ffe08a"], N=1024)


def speed_rgba(v):
    n = np.log(np.clip(v, SPEED_MIN, SPEED_MAX) / SPEED_MIN) / np.log(SPEED_MAX / SPEED_MIN)
    rgba = (SPEED(n) * 255).astype("u1")
    rgba[..., 3] = np.where(np.isfinite(v), 255, 0).astype("u1")
    return rgba


def change_rgba(d):
    lim = 1000.0
    s = np.sign(d) * np.log1p(np.abs(d) / 10) / np.log1p(lim / 10)
    rgba = (CHANGE(np.clip(s, -1, 1) * 0.5 + 0.5) * 255).astype("u1")
    a = np.clip((np.abs(d) - 15) / 45, 0, 1) * 255
    rgba[..., 3] = np.where(np.isfinite(d), a, 0).astype("u1")
    return rgba


def save(rgba, name, q=82):
    Image.fromarray(rgba, "RGBA").save(OUT / name, "WEBP", quality=q, alpha_quality=90, method=6)
    print(name, rgba.shape, (OUT / name).stat().st_size // 1024, "kB")


def clean(v, speed):
    # some contributing datasets carry a -2e9 fill value in vx/vy where speed is NaN
    return np.where(np.isfinite(speed) & (np.abs(v) < 1e5), v, np.nan)


def block_mean(a, f):
    h, w = a.shape[0] // f * f, a.shape[1] // f * f
    b = a[:h, :w].reshape(h // f, f, w // f, f)
    with np.errstate(all="ignore"):
        import warnings
        warnings.simplefilter("ignore")
        return np.nanmean(b, axis=(1, 3))


SUB = 5  # integration substeps per stored point


def streamlines(vx, vy, x, y, n, step_km, seed, steps=44):
    """Paths through the measured velocity field, stepped so that each point is one tick of display time.
    Direction is real. Rate is compressed (speed^0.55) so slow ice still visibly moves."""
    rng = np.random.default_rng(seed)
    sp = np.hypot(vx, vy)
    ok = np.isfinite(sp) & (sp > 2)
    jj, ii = np.where(ok)
    w = np.power(np.clip(sp[ok], 2, 3000), 0.4)
    pick = rng.choice(len(jj), size=n, p=w / w.sum())
    fx, fy = np.nan_to_num(vx), np.nan_to_num(vy)
    dx, dy = x[1] - x[0], y[1] - y[0]
    lines, speeds = [], []
    for k in pick:
        j, i = jj[k] + rng.random() - 0.5, ii[k] + rng.random() - 0.5
        px, py, ps = [], [], []
        for _ in range(steps):
            u = map_coordinates(fx, [[j], [i]], order=1)[0]
            v = map_coordinates(fy, [[j], [i]], order=1)[0]
            s = np.hypot(u, v)
            jr, ir = int(round(j)), int(round(i))
            if s < 1 or not (0 <= jr < sp.shape[0] and 0 <= ir < sp.shape[1]) or not ok[jr, ir]:
                break
            px.append(x[0] + i * dx); py.append(y[0] + j * dy); ps.append(s)
            for _sub in range(SUB):
                u = map_coordinates(fx, [[j], [i]], order=1)[0]
                v = map_coordinates(fy, [[j], [i]], order=1)[0]
                s = np.hypot(u, v)
                if s < 1:
                    break
                d = step_km / SUB * 1000 * (s / 1000) ** 0.55
                i += (u / s) * d / dx      # vx is along +x
                j += (v / s) * d / dy      # vy is along +y; dy is negative where y runs north to south
        if len(px) >= 8:
            lines.append((np.array(px) / 1000, np.array(py) / 1000)); speeds.append(np.array(ps))
    return lines, speeds


def write_flow(name, lines, speeds, offset=(0, 0)):
    offs, pts, ss = [0], [], []
    for (lx, ly), s in zip(lines, speeds):
        pts.append(np.stack([np.round((lx + offset[0]) * 4), np.round((ly + offset[1]) * 4)], 1).astype("<i2"))
        ss.append((np.log(np.clip(s, 1, 4000)) / np.log(4000) * 255).astype("u1"))
        offs.append(offs[-1] + len(lx))
    pts, ss = np.concatenate(pts), np.concatenate(ss)
    # one binary blob, kept as base64 JSON because the artifact host does not serve raw binary files
    blob = np.array([len(lines), len(pts)], "<u4").tobytes() + np.array(offs, "<u4").tobytes() + pts.tobytes() + ss.tobytes()
    json.dump({"b64": base64.b64encode(blob).decode()}, open(OUT / name, "w"))
    print(name, len(lines), "lines", len(pts), "pts", (OUT / name).stat().st_size // 1024, "kB")


GRE_OFFSET = (-100.0, 6100.0)  # Greenland's own polar stereographic km, moved above Antarctica on one canvas

man = {"speedRange": [SPEED_MIN, SPEED_MAX], "greOffset": GRE_OFFSET}

# ------------------------------------------------------------------ ice sheet maps and flow lines
a = dict(np.load(CACHE / "ant_map.npz"))
ax, ay = a["x"], a["y"]
# fill gaps in the newest multi-year map from the two earlier ones, for the display only
fill = np.load(CACHE / "ant_fill.npz")
display = {"speed": a["speed"].copy(), "vx": clean(a["vx"], a["speed"]), "vy": clean(a["vy"], a["speed"])}
for yr in (2014, 2007):
    gap = ~np.isfinite(display["speed"])
    display["speed"][gap] = fill[f"s{yr}"][gap]
    display["vx"][gap] = clean(fill[f"x{yr}"], fill[f"s{yr}"])[gap]
    display["vy"][gap] = clean(fill[f"y{yr}"], fill[f"s{yr}"])[gap]
    print("coverage after fill", yr, float(np.isfinite(display["speed"]).mean()))
save(speed_rgba(display["speed"]), "speed_ant.webp")
man["ant"] = {"src": "assets/speed_ant.webp", "bbox": [float(ax[0]) / 1e3, float(ax[-1]) / 1e3, float(ay[-1]) / 1e3, float(ay[0]) / 1e3]}
save(change_rgba(a["speed"] - a["old"]), "change_ant.webp")
man["change"] = {"src": "assets/change_ant.webp", "bbox": man["ant"]["bbox"]}
f = 4
vx, vy = block_mean(display["vx"], f), block_mean(display["vy"], f)
lx, ly = ax[:vx.shape[1] * f].reshape(-1, f).mean(1), ay[:vx.shape[0] * f].reshape(-1, f).mean(1)
L, S = streamlines(vx, vy, lx, ly, 5200, 34, 11)
write_flow("flow_ant.json", L, S)

g = np.load(CACHE / "gre_map.npz")
gx, gy = g["x"], g["y"]
save(speed_rgba(g["speed"]), "speed_gre.webp")
man["gre"] = {"src": "assets/speed_gre.webp", "bbox": [float(gx[0]) / 1e3 + GRE_OFFSET[0], float(gx[-1]) / 1e3 + GRE_OFFSET[0], float(gy[-1]) / 1e3 + GRE_OFFSET[1], float(gy[0]) / 1e3 + GRE_OFFSET[1]]}
f = 4
vx, vy = block_mean(clean(g["vx"], g["speed"]), f), block_mean(clean(g["vy"], g["speed"]), f)
lx, ly = gx[:vx.shape[1] * f].reshape(-1, f).mean(1), gy[:vx.shape[0] * f].reshape(-1, f).mean(1)
L, S = streamlines(vx, vy, lx, ly, 2000, 18, 12)
write_flow("flow_gre.json", L, S, GRE_OFFSET)

# higher-resolution change crops
h = np.load(CACHE / "change_hi.npz")
man["changeHi"] = {}
for r in ["peninsula", "ase"]:
    save(change_rgba(h[r + "_new"] - h[r + "_old"]), f"change_{r}.webp")
    b = h[r + "_bbox"] / 1e3
    man["changeHi"][r] = {"src": f"assets/change_{r}.webp", "bbox": [float(v) for v in b]}

# ------------------------------------------------------------------ the catalogue of measurement epochs
FAMILY = [
    (r"^MEaSUREs", "measures"), (r"^ITS_LIVE", "its"), (r"^ENVEO|^ESA_CCI", "esa"), (r"^SHIFT", "shift"), (r"^PROMICE", "promice"),
    (r"^Joughin", "joughin"), (r"^C3S", "c3s"), (r"^SID", "sid"), (r"^Mouginot", "mouginot"), (r".*", "legacy"),
]
family = lambda s: next(f for p, f in FAMILY if re.match(p, s))
year = lambda s: pd.to_datetime(s).dt.year + (pd.to_datetime(s).dt.dayofyear - 1) / 365.25
cat = {"sheets": {}}
tot = 0
for sheet in ["antarctica", "greenland"]:
    e = pd.read_csv(f"{sys.argv[1]}/../work/{sheet}_epochs.csv")
    e["y0"], e["y1"] = year(e.start), year(e.end)
    rows = []
    for name, d in sorted(e.groupby("src"), key=lambda kv: kv[1].y0.min()):
        d = d.sort_values("y0")
        rows.append({"name": name, "family": family(name), "n": len(d), "y0": [round(v, 2) for v in d.y0], "y1": [round(v, 2) for v in d.y1],
                     "first": d.start.min()[:10], "last": d.end.max()[:10], "medianDays": round(float(((pd.to_datetime(d.end) - pd.to_datetime(d.start)).dt.total_seconds() / 86400).median()), 1)})
    cat["sheets"][sheet] = rows
    tot += len(e)
    print(sheet, len(rows), "sources", len(e), "epochs", e.start.min(), e.end.max())
cat["total"] = tot
cat["datasets"] = sum(len(v) for v in cat["sheets"].values())
json.dump(cat, open(OUT / "epochs.json", "w"), separators=(",", ":"))

# ------------------------------------------------------------------ time series, filtered the way the SHIVER app does (server/utils/extract_multi_zarr_ts.py)
def hampel(s):
    s = s.copy()
    med = s.rolling(5, center=True, min_periods=1).median()
    dev = (s - med).abs()
    mad = dev.rolling(5, center=True, min_periods=1).median()
    thr = 3.0 * 1.4826 * mad
    sd = s.std() if s.std() > 0 else 1.0
    thr = thr.replace(0, np.nan).fillna(3.0 * sd)
    return dev > thr


man["series"] = {}
for name in ["pig", "saq"]:
    d = np.load(CACHE / f"ts_{name}.npz", allow_pickle=True)
    df = pd.DataFrame({"t": pd.to_datetime(d["time"], unit="s"), "s": d["med"], "e": d["err"], "src": d["src"].astype(str),
                       "t0": pd.to_datetime(d["start"], unit="s"), "t1": pd.to_datetime(d["end"], unit="s")}).dropna(subset=["s"]).sort_values("t").reset_index(drop=True)
    bad = hampel(df.s)
    print(name, "raw", len(df), "rejected by Hampel", int(bad.sum()))
    df = df[~bad].reset_index(drop=True)
    df["y"] = df.t.dt.year + (df.t.dt.dayofyear - 1) / 365.25
    df["days"] = (df.t1 - df.t0).dt.total_seconds() / 86400
    srcs = sorted(df.src.unique())
    out = {"sources": [{"name": s, "family": family(s), "n": int((df.src == s).sum())} for s in srcs],
           "y": [round(v, 3) for v in df.y], "s": [round(float(v), 1) for v in df.s], "e": [round(float(v), 1) for v in df.e], "k": [srcs.index(s) for s in df.src],
           "days": [round(float(v), 1) for v in df.days]}
    json.dump(out, open(OUT / f"ts_{name}.json", "w"), separators=(",", ":"))
    tt = pd.Series(df.s.values, index=df.y.values)
    stats = {"n": len(df), "sources": len(srcs), "rejected": int(bad.sum()), "first": float(df.y.min()), "last": float(df.y.max()), "box_m": float(d["buf"]) * 2}
    if name == "pig":
        stats["early"] = float(tt[(tt.index >= 1992) & (tt.index < 1997)].median())
        stats["late"] = float(tt[tt.index >= 2021].median())
        stats["pct"] = (stats["late"] / stats["early"] - 1) * 100
    if name == "saq":
        short = df[df.days <= 40]
        annual = df[df.days >= 300]
        stats["annual_2015_2022"] = [float(annual[(annual.y > 2015) & (annual.y < 2023)].s.min()), float(annual[(annual.y > 2015) & (annual.y < 2023)].s.max())]
        stats["short_2015_2022"] = [float(short[(short.y > 2015) & (short.y < 2023)].s.quantile(0.02)), float(short[(short.y > 2015) & (short.y < 2023)].s.quantile(0.98))]
        w = short[(short.y > 2015) & (short.y < 2023)]
        by = w.groupby(w.y.astype(int))["s"]
        stats["yearly_ratio_median"] = float((by.quantile(0.95) / by.quantile(0.05)).median())
        stats["peak_2025"] = float(short[short.y > 2024].s.quantile(0.98))
    man["series"][name] = stats
    print(name, stats)

# ------------------------------------------------------------------ Pine Island through time
c = np.load(CACHE / "pig_chips.npz", allow_pickle=True)
c2 = np.load(CACHE / "pig_chips2.npz", allow_pickle=True)
idx, src = c["idx"], c["src"].astype(str)
st, en = pd.to_datetime(c["start"], unit="s"), pd.to_datetime(c["end"], unit="s")
KEEP = [0, 3, 6, 7, 10, 13, 16, 22, 25, 26, 27, 29, 32, 34, 36, 37, 40, 42, 46, 47, 49, 51, 53, 57, 59, 60, 64, 65, 70, 72, 76, 78, 82, 85, 88, 90, 94, 96, 97, 99, 100, 103, 105, 106]
frames = []
for k in KEEP:
    fn = f"chips/f{k:03d}.webp"
    save(speed_rgba(c[str(idx[k])]), fn, q=72)
    frames.append({"k": k, "src": "assets/" + fn, "name": str(src[k]), "family": family(str(src[k])), "start": str(st[k])[:10], "end": str(en[k])[:10],
                   "y": round(st[k].year + (st[k].dayofyear - 1) / 365.25, 2), "cov": round(float(np.isfinite(c[str(idx[k])]).mean()), 2)})
old = []
for name, s0, s1 in [("Rosanova_PIG74", "1973-01-24", "1975-02-13"), ("Scambos_PIG87", "1986-12-21", "1988-12-18")]:
    if name in c2 and np.isfinite(c2[name]).any():
        fn = f"chips/{name}.webp"
        save(speed_rgba(c2[name]), fn, q=72)
        old.append({"src": "assets/" + fn, "name": name, "family": "legacy", "start": s0, "end": s1, "y": float(s0[:4]), "cov": round(float(np.isfinite(c2[name]).mean()), 2)})
    else:
        print("no coverage", name)
xc, yc = c["x"], c["y"]
ts_pig = np.load(CACHE / "ts_pig.npz")
man["chips"] = {"bbox": [float(xc[0]) / 1e3, float(xc[-1]) / 1e3, float(yc[-1]) / 1e3, float(yc[0]) / 1e3], "px": len(xc), "frames": frames, "old": old,
                "point": [float(ts_pig["x"]) / 1e3, float(ts_pig["y"]) / 1e3]}

# ------------------------------------------------------------------ a real image pair, Sentinel-2 band 4 at 10 m
p = np.load(CACHE / "s2_pair.npz")
s2 = json.load(open(CACHE / "s2_summary.json"))
lo, hi = np.percentile(p["a"], 1), np.percentile(p["a"], 99.5)
for key in "ab":
    im = np.clip((p[key] - lo) / (hi - lo), 0, 1) ** 0.85
    Image.fromarray((im * 255).astype("u1"), "L").save(OUT / f"s2_{key}.webp", "WEBP", quality=74, method=6)
    print("s2", key, (OUT / f"s2_{key}.webp").stat().st_size // 1024, "kB")
tr = Transformer.from_crs(32714, 3031, always_xy=True)
x0, y0, n = float(p["x0"]), float(p["y0"]), p["a"].shape[0]
corners = {k: [v / 1e3 for v in tr.transform(*xy)] for k, xy in {"tl": (x0, y0), "tr": (x0 + n * 10, y0), "bl": (x0, y0 - n * 10)}.items()}
man["s2"] = {"a": "assets/s2_a.webp", "b": "assets/s2_b.webp", "dateA": "2024-12-15", "dateB": "2025-01-08", "days": 24, "px": n, "corners": corners,
             "tracked_m": round(s2["track"]["m"]), "tracked_my": round(s2["track"]["ms"], -1), "dx_px": s2["track"]["dx"], "dy_px": s2["track"]["dy"],
             "shiver": {k: round(v) for k, v in s2["shiver"].items() if v}}

ant = Transformer.from_crs(4326, 3031, always_xy=True)
gre = Transformer.from_crs(4326, 3413, always_xy=True)
A = lambda lon, lat: [round(v / 1e3, 1) for v in ant.transform(lon, lat)]
G = lambda lon, lat: [round(gre.transform(lon, lat)[0] / 1e3 + GRE_OFFSET[0], 1), round(gre.transform(lon, lat)[1] / 1e3 + GRE_OFFSET[1], 1)]
# Places named in Figure 8 of the paper, near the middle of the docs' bounding boxes
man["places"] = {"pig": A(-99.6068, -75.2051), "ase": A(-104.0, -75.5), "getz": A(-127.0, -74.6), "george": A(-69.5, -71.8), "peninsula": A(-62.15, -65.5), "totten": A(116.3, -67.0),
                 "brunt": A(-25.5, -75.4), "saq": G(-50.1874, 68.8267), "wgr": G(-49.5, 67.1), "halley": A(-26.6, -75.6)}
man["chunks"] = json.load(open(CACHE / "chunk_exact.json"))
json.dump(man, open(OUT / "manifest.json", "w"), indent=1)
print(json.dumps({k: man[k] for k in ["series", "chunks", "s2"]}, indent=1)[:2500])
