// Satellite imagery panel: the Landsat record and reduced-resolution Worldview scenes in one time-ordered list,
// on one map, browsed with one set of controls.
import { makeMap, setupMaps } from "./maps.js";
import { $, bus, el, fmtTime, hashPart, human, loadJSON, nearest, onTime, parseIso, saveHash, setTime, state } from "./util.js";

const SENSORS = { MSS: /^LANDSAT_[1-5]$/, TM: /^LANDSAT_[45]$/, "ETM+": /^LANDSAT_7$/, OLI: /^LANDSAT_[89]$/ };
const BAND_NAMES = { rgb: "Colour composite", coastal: "Coastal", blue: "Blue", green: "Green", red: "Red", nir08: "Near infrared", nir09: "Near infrared 2", swir16: "Shortwave IR 1.6 µm", swir22: "Shortwave IR 2.2 µm", pan: "Panchromatic (15 m)", cirrus: "Cirrus", lwir: "Thermal", lwir11: "Thermal 10.9 µm", lwir12: "Thermal 12 µm", lwir_high: "Thermal (high gain)" };
const LANDSAT_CREDIT = "Landsat imagery courtesy of the U.S. Geological Survey, via the LDEO Flask Landsat record";
const SOURCES = { all: "All", landsat: "Landsat", worldview: "Worldview" };
const SOURCE_COLOR = { landsat: "--s3", worldview: "--s7" }; // the timeline's row colours

let landsat, worldview, map, layer, previewLayer;
let all = []; // every scene with an image, from both sources, in time order
let source = "all", list = [], cur = -1;
// Every scene is listed by default, so the arrows step one image at a time; the filters narrow the list
const DEFAULTS = { cloud: 100, valid: 0 };
const filters = { ...DEFAULTS, band: "rgb", sensors: new Set(Object.keys(SENSORS)) };
const hasImage = (s) => Object.keys(s.bands).length > 0; // two 2021 scenes in the Landsat record have none
const filtered = () => list.length < all.length;

const sensorOf = (s) => {
  if (/^LANDSAT_[45]$/.test(s.platform)) return s.id.startsWith("LM") ? "MSS" : "TM";
  return Object.keys(SENSORS).find((k) => SENSORS[k].test(s.platform)) || "MSS";
};
const sceneTime = (s) => s._t ?? (s._t = parseIso(s.t));
// fraction of the area imaged: Landsat's best band over Flask, Worldview's cover of the box
const coverOf = (s) => (s._src === "landsat" ? Math.max(...Object.values(s.bands).map((b) => b[1])) : s.cover);
const nameOf = (s) => (s._src === "landsat" ? s.platform.replace("LANDSAT_", "Landsat ") : `Worldview ${s.sensor}`);

/** Whether a scene passes the source choice and the filters (the cloud and sensor filters only concern Landsat). */
function passes(s) {
  if (source !== "all" && s._src !== source) return false;
  if (coverOf(s) * 100 < filters.valid) return false;
  if (s._src === "worldview") return true;
  return (s.cloud == null || s.cloud <= filters.cloud) && filters.sensors.has(sensorOf(s));
}

/** Tell the timeline which scenes are listed (it greys out the rest). */
function publishFilter() {
  const shown = { landsat: new Set(), worldview: new Set() };
  for (const s of list) shown[s._src].add(Math.floor(sceneTime(s)));
  state.imagery = { shown, count: list.length, total: all.length };
  bus.dispatchEvent(new Event("imagery-filter"));
}

export async function init(root, manifest) {
  [landsat, worldview] = await Promise.all([loadJSON("data/landsat/index.json.gz"), loadJSON("data/worldview/index.json")]);
  for (const s of landsat.scenes) s._src = "landsat";
  for (const s of worldview.scenes) s._src = "worldview";
  all = [...landsat.scenes.filter(hasImage), ...worldview.scenes].sort((a, b) => sceneTime(a) - sceneTime(b));
  setupMaps(manifest);
  const p = state.params;
  if (Object.hasOwn(SOURCES, p.get("src") ?? "")) source = p.get("src"); // old links: src=worldview still means Worldview only
  if (p.get("band")) filters.band = p.get("band");
  if (p.get("cloud")) filters.cloud = Number(p.get("cloud"));
  if (p.get("valid")) filters.valid = Number(p.get("valid"));
  if (p.get("sens")) filters.sensors = new Set(p.get("sens").split(",").filter((k) => k in SENSORS));

  previewLayer = new ol.layer.Image({ zIndex: 1 });
  layer = new ol.layer.Image({ zIndex: 2 });
  map = makeMap("imagery-map", [previewLayer, layer]);

  const seg = $("img-source");
  seg.replaceChildren(...Object.entries(SOURCES).map(([k, v]) => {
    const b = el("button", { type: "button", "data-src": k, class: k === source ? "on" : "", title: k === "all" ? "Landsat and Worldview scenes in one list" : `${v} scenes only` }, v);
    b.addEventListener("click", () => {
      source = k;
      for (const o of seg.querySelectorAll("button")) o.classList.toggle("on", o === b);
      refilter();
      saveHash();
    });
    return b;
  }));
  $("img-prev").addEventListener("click", () => select(cur - 1, true));
  $("img-next").addEventListener("click", () => select(cur + 1, true));
  document.addEventListener("keydown", (e) => {
    if (state.tab !== "satellite" || state.sat !== "imagery" || e.target.closest("input, select, textarea, dialog")) return;
    if (e.key === "ArrowLeft") { select(cur - 1, true); e.preventDefault(); }
    if (e.key === "ArrowRight") { select(cur + 1, true); e.preventDefault(); }
  });
  onTime((t, src) => { if (src !== "imagery") selectTime(t); });
  hashPart("imagery", () => ({
    src: source === "all" ? "" : source,
    band: filters.band !== "rgb" ? filters.band : "",
    cloud: filters.cloud !== DEFAULTS.cloud ? filters.cloud : "",
    valid: filters.valid !== DEFAULTS.valid ? filters.valid : "",
    sens: filters.sensors.size === Object.keys(SENSORS).length ? "" : [...filters.sensors].join(",") || "none",
  }));
  buildFilters();
  refilter(p.get("scene"));
  return { show: () => map.updateSize() };
}

/* ---------- filters ---------- */
function slider(label, key, min, max, stepv, suffix, cls = "") {
  const out = el("output", {}, `${filters[key]}${suffix}`);
  const input = el("input", { type: "range", min, max, step: stepv, value: filters[key] });
  input.addEventListener("input", () => { filters[key] = Number(input.value); out.textContent = `${input.value}${suffix}`; });
  input.addEventListener("change", () => { refilter(); saveHash(); });
  return el("label", { class: `field ${cls}` }, label, el("div", { class: "row" }, input, out));
}

function buildFilters() {
  const band = el("select", { "aria-label": "Landsat band", title: "Landsat band (scenes without it show their default band)" },
    ...Object.entries(BAND_NAMES).map(([k, v]) => el("option", { value: k, selected: k === filters.band }, v)));
  band.addEventListener("change", () => { filters.band = band.value; show(); saveHash(); });
  const sensors = el("div", { class: "row" }, ...Object.keys(SENSORS).map((k) => {
    const box = el("input", { type: "checkbox", checked: filters.sensors.has(k) });
    box.addEventListener("change", () => { box.checked ? filters.sensors.add(k) : filters.sensors.delete(k); refilter(); saveHash(); });
    return el("label", { class: "check" }, box, k);
  }));
  // The band menu sits apart from the filters so the All panels view can keep it
  $("img-band").replaceChildren(el("label", { class: "field landsat-only" }, el("span", {}, "Landsat band"), band));
  $("img-filters").replaceChildren(
    slider("Max Landsat cloud cover (whole scene)", "cloud", 0, 100, 5, " %", "landsat-only"),
    slider("Min fraction of the area imaged", "valid", 0, 100, 5, " %"),
    el("div", { class: "field landsat-only" }, "Landsat sensors", sensors),
    el("p", { class: "credit", id: "img-count" }),
  );
}

function refilter(keepId) {
  const keep = keepId || list[cur]?.id;
  list = all.filter(passes);
  for (const f of $("panel-imagery").querySelectorAll(".landsat-only")) f.hidden = source === "worldview";
  renderList();
  publishFilter();
  const n = { landsat: 0, worldview: 0 };
  for (const s of list) n[s._src]++;
  $("img-count").textContent = `Showing ${list.length.toLocaleString()} of ${all.length.toLocaleString()} scenes `
    + `(${n.landsat.toLocaleString()} Landsat, ${n.worldview} Worldview); the arrows step through these.`;
  const i = keep ? list.findIndex((s) => s.id === keep) : -1;
  if (i >= 0) select(i, false);
  else if (list.length) selectTime(state.time);
  else { cur = -1; show(); }
}

function renderList() {
  const host = $("img-list");
  let year = null;
  const rows = [];
  list.forEach((s, i) => {
    const t = sceneTime(s), y = new Date(t * 1000).getUTCFullYear();
    if (y !== year) { year = y; rows.push(el("div", { class: "year" }, String(y))); }
    const meta = s._src === "landsat"
      ? `${s.platform.replace("LANDSAT_", "L")} · ${sensorOf(s)} · cloud ${s.cloud != null ? Math.round(s.cloud) : "?"} %`
      : `${s.sensor} · ${s.kind} · ${Math.round(s.cover * 100)} % of area`;
    const tag = el("span", { class: `src-tag ${s._src}` }, el("i", { style: `background: var(${SOURCE_COLOR[s._src]})` }), SOURCES[s._src]);
    const b = el("button", { type: "button", role: "option", "data-i": i }, el("span", {}, fmtTime(t)), tag, el("span", { class: "meta" }, meta));
    b.addEventListener("click", () => select(i, true));
    rows.push(b);
  });
  if (!rows.length) rows.push(el("p", { class: "hint", style: "padding:12px" }, "No scenes match these filters."));
  host.replaceChildren(...rows);
}

function selectTime(t) {
  if (!list.length || t == null) return;
  select(nearest(list, t, sceneTime), false);
}

function select(i, publish) {
  if (i < 0 || i >= list.length) return;
  cur = i;
  for (const b of $("img-list").querySelectorAll("button.on")) b.classList.remove("on");
  const row = $("img-list").querySelector(`button[data-i="${i}"]`);
  if (row) {
    row.classList.add("on");
    row.setAttribute("aria-selected", "true");
    // scroll the list only, never the page
    const listEl = $("img-list"), box = listEl.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (r.top < box.top + 24 || r.bottom > box.bottom) listEl.scrollTop += r.top - box.top - box.height / 2;
  }
  if (publish) setTime(sceneTime(list[cur]), "imagery"); // first, so the "days from the selected time" note is current
  show();
  saveHash();
}

/* ---------- the image on the map ---------- */
function staticSource(url, extent, credit) {
  return new ol.source.ImageStatic({ url, imageExtent: extent, projection: "EPSG:3031", attributions: credit, crossOrigin: null, interpolate: true });
}

function landsatImage(s) {
  const band = filters.band === "rgb" ? (s.bands.rgb ? "rgb" : s.default) : (s.bands[filters.band] ? filters.band : s.default);
  const [res] = s.bands[band];
  return { band, url: `${landsat.base}/browse/${band}/${s.id}.webp`, extent: s.grids[res] };
}

function show() {
  const s = list[cur];
  const sub = $("imagery-sub");
  $("img-prev").disabled = cur <= 0;
  $("img-next").disabled = cur < 0 || cur >= list.length - 1;
  if (!s) {
    layer.setSource(null);
    previewLayer.setSource(null);
    $("img-current").replaceChildren(el("b", {}, "No scenes"), "match these filters");
    $("img-downloads").replaceChildren();
    if (sub) sub.textContent = "no scenes match the filters";
    return;
  }
  const t = sceneTime(s);
  const note = $("imagery-loading");
  let current;
  if (s._src === "landsat") {
    const img = landsatImage(s);
    current = staticSource(img.url, img.extent, LANDSAT_CREDIT);
    previewLayer.setSource(null);
    const label = img.band === "rgb" ? (s.composite?.includes("blue") ? "natural colour" : `false colour (${s.composite?.join(", ")})`) : BAND_NAMES[img.band];
    $("img-current").replaceChildren(el("b", {}, `${fmtTime(t)} UTC`), `${nameOf(s)} · ${label}`);
    downloadsLandsat(s, img.band);
  } else {
    previewLayer.setSource(staticSource(s.files.preview, worldview.bounds, s.credit));
    current = staticSource(s.files.display, worldview.bounds, s.credit);
    $("img-current").replaceChildren(el("b", {}, `${fmtTime(t)} UTC`), `${nameOf(s)} · ${s.kind}, ${worldview.res} m`);
    downloadsWorldview(s);
  }
  if (sub) sub.textContent = `${nameOf(s)}, ${fmtTime(t)}` + (filtered() ? ` · filtered: ${list.length} of ${all.length} scenes` : "");
  const gap = state.time != null ? Math.abs(t - state.time) / 86400 : 0;
  if (gap >= 1) {
    const n = gap < 60 ? Math.round(gap) : Math.round(gap / 30.4);
    const unit = gap < 60 ? "day" : "month";
    $("img-current").append(el("span", { class: "meta muted", style: "display:block;font-size:11.5px" }, `${n} ${unit}${n === 1 ? "" : "s"} from the selected time`));
  }
  note.hidden = false;
  current.once("imageloadend", () => { note.hidden = true; });
  current.once("imageloaderror", () => { note.hidden = false; note.textContent = "This image could not be loaded."; });
  note.textContent = "Loading image…";
  layer.setSource(current);
}

function downloadsLandsat(s, band) {
  const bands = band === "rgb" ? s.composite || [] : [band];
  const links = bands.map((b) => el("a", { href: `${landsat.base}/${s.id}/${s.id}_${b}.tif`, target: "_blank", rel: "noopener" },
    `GeoTIFF, ${BAND_NAMES[b] || b} band`, el("span", { class: "size" }, `${s.grids[s.bands[b][0]] ? s.bands[b][0] : "?"} m`)));
  $("img-downloads").replaceChildren(
    el("h3", {}, "Download this scene"),
    ...links,
    el("a", { href: `${landsat.base}/browse/${band}/${s.id}.webp`, target: "_blank", rel: "noopener" }, "Browse image (WebP)"),
    el("a", { href: landsat.viewer, target: "_blank", rel: "noopener" }, "Open the full Landsat record viewer ↗"),
    el("p", { class: "credit" }, `${s.id}. GeoTIFFs are the Collection 2 Level-1 bands cropped to Flask at native resolution (public domain, USGS).`),
  );
}

function downloadsWorldview(s) {
  $("img-downloads").replaceChildren(
    el("h3", {}, "Download this scene"),
    el("a", { href: s.files.download, download: `${s.id}_flask_${worldview.res}m.jpg` }, `Image with credit line (JPEG, ${worldview.res} m)`, el("span", { class: "size" }, human(s.bytes.download))),
    el("p", { class: "credit" }, s.credit),
    el("p", { class: "credit" }, `Worldview scenes from the Polar Geospatial Center are shown at ${worldview.res} m (the originals are about 0.5 m): the NextView licence allows only reduced-resolution images on a public site. Colour where the scene has multispectral bands, otherwise panchromatic.`),
    el("p", { class: "credit" }, "Not for commercial use. Keep the copyright line with the image. Full-resolution imagery is available to the project team on request."),
  );
}
