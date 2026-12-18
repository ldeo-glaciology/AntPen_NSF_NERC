// Elevation panel: the project's PGC strip DEMs and every public REMA strip over Flask, on a shared
// 10 m grid, coloured and shaded in the browser, differenced, read under the pointer and sampled along
// drawn profiles (elevations, or differences from DEM A in difference mode).
import { formatLonLat, makeMap, setupMaps } from "./maps.js";
import {
  $, SEQUENTIAL, bus, css, csvCell, diverging, el, fmtDate, hashPart, human, loadGeoTIFF, loadJSON, nearest, onTheme,
  onTime, parseIso, ramp, rampCanvas, saveBlob, saveHash, seriesColor, setTime, state, toast,
} from "./util.js";

const MAX_PROFILE = 8; // one categorical colour each, never cycled
const KEEP_GRIDS = 10; // grids held in memory (each is ~45 MB once shaded)

let index, map, imageLayer, profileLayer, draw;
const grids = new Map(); // id -> Promise<{values, shade}>, most recently used last
let mode = "elev", selA = null, selB = null;
// Like the imagery panel: a source choice and filters make the list the arrows step through (DEM A follows the
// selected time within it). The defaults hide only strips that are mostly cloud or barely reach the box.
const SOURCES = { all: "All", fram: "FRAM", rema: "REMA" };
const DEFAULTS = { cover: 10, cloud: 50 };
const filt = { ...DEFAULTS };
let source = "all", list = [];
const colour = { min: 0, max: 1200, shade: true, opacity: 1, diff: 10 };
const profileSet = new Map(); // id -> colour slot
let rendered = null; // canvas holding the coloured grid
let profileCoords = null, profile = null, profileChart = null;

const timeOf = (s) => parseIso(`${s.date}T12:00`);
const passes = (s) => (source === "all" || s.source === source) && s.cover * 100 >= filt.cover && (s.masked ?? 0) * 100 <= filt.cloud;
const stripLabel = (s) => `${fmtDate(timeOf(s))} · ${s.sensor}`;
const sourceLabel = (s) => (s.source === "fram" ? "FRAM order" : "REMA");

const DEFAULT_B = "2025-01-25"; // DEM B stays where the user puts it; it starts on the post-drainage strip

// DEM A follows the selected time within the listed strips (in difference mode, never DEM B itself)
function nearestClear(t) {
  const pool = list.filter((s) => !(mode === "diff" && s === selB));
  if (!pool.length) return selA ?? index.strips.find((s) => s !== selB) ?? index.strips[0];
  return pool[nearest(pool, t, timeOf)];
}

/** The listed strip before (dir -1) or after (dir 1) DEM A, skipping DEM B in difference mode. */
function neighbour(dir) {
  const ok = (s) => !(mode === "diff" && s === selB);
  const i = list.indexOf(selA);
  if (i >= 0) {
    for (let j = i + dir; j >= 0 && j < list.length; j += dir) if (ok(list[j])) return list[j];
    return null;
  }
  const t = timeOf(selA), pool = list.filter(ok);
  return (dir > 0 ? pool.find((s) => timeOf(s) > t) : pool.findLast((s) => timeOf(s) < t)) ?? null;
}

/** Show a strip as DEM A; from the arrows or the list it also moves the selected time to it. */
function selectStrip(s, publish) {
  if (!s || s === selA) return;
  if (mode === "diff" && s === selB) { toast("That strip is DEM B. Pick another for A, or change B."); return; }
  selA = s;
  if (publish) setTime(timeOf(s), "dem"); // first, so the "days from the selected time" note is current
  changed(false);
}

/** Re-apply the source choice and filters; keep DEM A if it is still listed. */
function refilter() {
  list = index.strips.filter(passes);
  if (!list.includes(selA) && list.length) selA = nearestClear(state.time);
  const n = { fram: 0, rema: 0 };
  for (const s of list) n[s.source] += 1;
  $("dem-count").textContent = `Showing ${list.length} of ${index.strips.length} strips (${n.fram} FRAM, ${n.rema} REMA); the arrows step through these.`;
  state.dem = { shown: new Set(list.map(timeOf)), count: list.length, total: index.strips.length };
  bus.dispatchEvent(new Event("dem-filter")); // the timeline greys out the rest
}

export async function init(root, manifest) {
  index = await loadJSON("data/dem/index.json");
  setupMaps(manifest);
  const strips = index.strips;
  const fram = strips.filter((s) => s.source === "fram");
  const range = fram.length ? fram : strips;
  colour.min = Math.floor(Math.min(...range.map((s) => s.p1)) / 50) * 50;
  colour.max = Math.ceil(Math.max(...range.map((s) => s.p99)) / 50) * 50;
  const p = state.params;
  mode = p.get("dmode") === "diff" ? "diff" : "elev";
  if (p.get("cover")) filt.cover = Number(p.get("cover"));
  if (p.get("dcloud")) filt.cloud = Number(p.get("dcloud"));
  if (Object.hasOwn(SOURCES, p.get("dsrc") ?? "")) source = p.get("dsrc");
  const find = (id) => (id ? strips.find((s) => s.id.startsWith(id)) : null);
  selB = find(p.get("demb")) || strips.find((s) => s.date === DEFAULT_B && s.source === "fram")
    || strips.find((s) => s.date === DEFAULT_B) || strips.at(-1);
  list = strips.filter(passes);
  selA = find(p.get("dem")) || nearestClear(state.time);
  if (mode === "diff" && selA === selB) selA = nearestClear(state.time); // A may equal B when only A is shown
  const fromHash = (p.get("prof") || "").split(",").map(find).filter(Boolean);
  (fromHash.length ? fromHash : fram).slice(0, MAX_PROFILE).forEach((s, i) => profileSet.set(s.id, i));

  imageLayer = new ol.layer.Image({
    source: new ol.source.ImageCanvas({ canvasFunction, projection: "EPSG:3031", ratio: 1 }),
  });
  profileLayer = new ol.layer.Vector({
    source: new ol.source.Vector(),
    style: () => new ol.style.Style({ stroke: new ol.style.Stroke({ color: css("--cursor"), width: 2.5 }) }),
    zIndex: 60,
  });
  map = makeMap("dem-map", [imageLayer, profileLayer]);
  map.on("pointermove", (e) => readout(e.coordinate));
  map.getViewport().addEventListener("pointerleave", () => { $("dem-readout").hidden = true; });

  for (const b of $("dem-mode").querySelectorAll("button")) {
    b.classList.toggle("on", b.dataset.mode === mode);
    b.addEventListener("click", () => {
      mode = b.dataset.mode;
      if (mode === "diff" && selA === selB) selA = nearestClear(state.time);
      for (const o of $("dem-mode").querySelectorAll("button")) o.classList.toggle("on", o === b);
      changed();
    });
  }
  const seg = $("dem-source");
  seg.replaceChildren(...Object.entries(SOURCES).map(([k, v]) => {
    const b = el("button", { type: "button", class: k === source ? "on" : "", title: k === "all" ? "The project's strips and REMA's in one list" : k === "fram" ? "Only the project's own (FRAM order) strips" : "Only public REMA strips" }, v);
    b.addEventListener("click", () => {
      source = k;
      for (const o of seg.querySelectorAll("button")) o.classList.toggle("on", o === b);
      refilter();
      changed();
    });
    return b;
  }));
  $("dem-prev").addEventListener("click", () => selectStrip(neighbour(-1), true));
  $("dem-next").addEventListener("click", () => selectStrip(neighbour(1), true));
  document.addEventListener("keydown", (e) => {
    if (state.tab !== "satellite" || state.sat !== "dem" || draw || e.target.closest("input, select, textarea, dialog")) return;
    if (e.key === "ArrowLeft") { selectStrip(neighbour(-1), true); e.preventDefault(); }
    if (e.key === "ArrowRight") { selectStrip(neighbour(1), true); e.preventDefault(); }
  });
  $("dem-profile").addEventListener("click", startProfile);
  $("dem-profile-clear").addEventListener("click", clearProfile);
  $("dem-profile-csv").addEventListener("click", profileCsv);
  onTime((t, source) => {
    if (source === "dem") return;
    const s = nearestClear(t);
    if (s !== selA) { selA = s; changed(false); } else current(); // keep the "days from the selected time" note current
  });
  onTheme(() => { update(); if (profile) drawProfile(); });
  hashPart("dem", () => (["satellite", "all"].includes(state.tab) ? {
    dmode: mode === "diff" ? "diff" : "",
    dem: selA.id.slice(0, 30),
    demb: selB.date === DEFAULT_B && selB.source === "fram" ? "" : selB.id.slice(0, 30),
    dsrc: source === "all" ? "" : source,
    cover: filt.cover !== DEFAULTS.cover ? filt.cover : "",
    dcloud: filt.cloud !== DEFAULTS.cloud ? filt.cloud : "",
  } : {}));
  buildFilters();
  refilter();
  controls();
  renderList();
  update();
  return {
    show: () => {
      map.updateSize();
      if (profileChart) profileChart.setSize({ width: $("dem-profile-chart").clientWidth, height: 280 });
    },
  };
}

/** Something the map and profile depend on changed. */
function changed(rebuildControls = true) {
  if (rebuildControls) { controls(); renderList(); } else markSelection();
  update();
  if (profileCoords) buildProfile();
  saveHash();
}

/* ---------- loading and shading ---------- */
function loadGrid(strip) {
  if (grids.has(strip.id)) {
    const hit = grids.get(strip.id);
    grids.delete(strip.id);
    grids.set(strip.id, hit);
    return hit;
  }
  const promise = (async () => {
    const GeoTIFF = await loadGeoTIFF();
    const response = await fetch(strip.grid);
    if (!response.ok) throw new Error(`${strip.grid}: HTTP ${response.status}`);
    const tiff = await GeoTIFF.fromArrayBuffer(await response.arrayBuffer());
    const [values] = await (await tiff.getImage(0)).readRasters();
    return { values, shade: hillshade(values, index.width, index.height, index.res, index.nodata) };
  })();
  grids.set(strip.id, promise);
  promise.catch(() => grids.delete(strip.id));
  const pinned = new Set([selA?.id, selB?.id, ...profileSet.keys()]);
  for (const id of grids.keys()) {
    if (grids.size <= KEEP_GRIDS) break;
    if (!pinned.has(id)) grids.delete(id);
  }
  return promise;
}

function hillshade(z, w, h, res, nodata) {
  const out = new Uint8Array(w * h).fill(255);
  const zen = (45 * Math.PI) / 180, az = (315 * Math.PI) / 180;
  const cz = Math.cos(zen), sz = Math.sin(zen);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (z[i] === nodata) continue;
      const v = (dx, dy) => { const q = z[i + dy * w + dx]; return q === nodata ? z[i] : q; };
      const a = v(-1, -1), b = v(0, -1), c = v(1, -1), d = v(-1, 0), f = v(1, 0), g = v(-1, 1), hh = v(0, 1), k = v(1, 1);
      const dzdx = (c + 2 * f + k - (a + 2 * d + g)) / (8 * res);
      const dzdy = (g + 2 * hh + k - (a + 2 * b + c)) / (8 * res);
      const slope = Math.atan(Math.hypot(dzdx, dzdy));
      const aspect = Math.atan2(dzdy, -dzdx);
      out[i] = Math.round(255 * Math.max(0, cz * Math.cos(slope) + sz * Math.sin(slope) * Math.cos(az - aspect)));
    }
  }
  return out;
}

let updating = 0;
async function update() {
  const ticket = ++updating;
  const note = $("dem-loading");
  note.hidden = false;
  note.textContent = mode === "diff" ? "Loading two DEMs…" : "Loading DEM…";
  current();
  try {
    const a = await loadGrid(selA);
    const b = mode === "diff" ? await loadGrid(selB) : null;
    if (ticket !== updating) return; // a newer selection has taken over
    rendered = paint(a, b);
    imageLayer.getSource().setAttributions(mode === "diff" && selB.credit !== selA.credit ? [selA.credit, selB.credit] : selA.credit);
    imageLayer.getSource().changed();
    legend();
    downloads();
    note.hidden = true;
  } catch (err) {
    console.error(err);
    note.textContent = `Could not load the DEM: ${err.message}`;
  }
}

function paint(a, b) {
  const { width: w, height: h, nodata } = index;
  const canvas = rendered?.width === w ? rendered : Object.assign(document.createElement("canvas"), { width: w, height: h });
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(w, h);
  const px = img.data;
  const lut = mode === "diff" ? ramp(diverging()) : ramp(SEQUENTIAL);
  const alpha = Math.round(colour.opacity * 255);
  for (let i = 0; i < w * h; i++) {
    const za = a.values[i];
    if (za === nodata) continue;
    let f;
    if (b) {
      const zb = b.values[i];
      if (zb === nodata) continue;
      // red (start of the ramp) = surface lowered, blue = raised, grey midpoint = no change
      f = 0.5 + 0.5 * Math.max(-1, Math.min(1, (zb - za) / colour.diff));
    } else {
      f = Math.max(0, Math.min(1, (za - colour.min) / (colour.max - colour.min)));
    }
    const j = Math.round(f * 255) * 3;
    const sh = a.shade[i] / 255;
    const s = colour.shade ? (b ? 0.7 + 0.3 * sh : 0.35 + 0.65 * sh) : 1;
    const o = i * 4;
    px[o] = lut[j] * s; px[o + 1] = lut[j + 1] * s; px[o + 2] = lut[j + 2] * s; px[o + 3] = alpha;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function canvasFunction(extent, resolution, pixelRatio, size) {
  const c = document.createElement("canvas");
  c.width = size[0];
  c.height = size[1];
  if (!rendered) return c;
  const ctx = c.getContext("2d");
  const [bx0, , , by1] = index.bounds;
  const scale = size[0] / (extent[2] - extent[0]);
  ctx.imageSmoothingEnabled = resolution > index.res / 2;
  ctx.drawImage(rendered, (bx0 - extent[0]) * scale, (extent[3] - by1) * scale, index.width * index.res * scale, index.height * index.res * scale);
  return c;
}

/* ---------- sidebar ---------- */
function current() {
  const text = [el("b", {}, `${mode === "diff" ? "A: " : ""}${fmtDate(timeOf(selA))}`), `${selA.sensor} · ${sourceLabel(selA)}`];
  if (mode === "diff") text.push(el("span", { class: "meta muted", style: "display:block;font-size:11.5px" }, `B: ${stripLabel(selB)} (stays put)`));
  const gap = state.time != null ? Math.abs(timeOf(selA) - state.time) / 86400 : 0;
  if (gap >= 1) {
    const n = gap < 60 ? Math.round(gap) : Math.round(gap / 30.4);
    const unit = gap < 60 ? "day" : "month";
    text.push(el("span", { class: "meta muted", style: "display:block;font-size:11.5px" }, `${n} ${unit}${n === 1 ? "" : "s"} from the selected time`));
  }
  $("dem-current").replaceChildren(...text);
  $("dem-prev").disabled = !neighbour(-1);
  $("dem-next").disabled = !neighbour(1);
  const sub = $("dem-sub");
  if (sub) sub.textContent = (mode === "diff" ? `${stripLabel(selB)} minus ${stripLabel(selA)}` : `${stripLabel(selA)} (${sourceLabel(selA)})`)
    + (list.length < index.strips.length ? ` · filtered: ${list.length} of ${index.strips.length} strips` : "");
}

function rangeField(label, key, min, max, step, fmt, onChange = update) {
  const out = el("output", {}, fmt(colour[key]));
  const input = el("input", { type: "range", min, max, step, value: colour[key] });
  input.addEventListener("input", () => { colour[key] = Number(input.value); out.textContent = fmt(colour[key]); });
  input.addEventListener("change", onChange);
  return el("label", { class: "field" }, label, el("div", { class: "row" }, input, out));
}

/** The filters, laid out as in the imagery panel. */
function buildFilters() {
  const slider = (label, key) => {
    const out = el("output", {}, `${filt[key]} %`);
    const input = el("input", { type: "range", min: 0, max: 100, step: 5, value: filt[key] });
    input.addEventListener("input", () => { out.textContent = `${input.value} %`; });
    input.addEventListener("change", () => { filt[key] = Number(input.value); refilter(); changed(); });
    return el("label", { class: "field" }, label, el("div", { class: "row" }, input, out));
  };
  $("dem-filters").replaceChildren(
    slider("Min fraction of the area covered", "cover"),
    slider("Max fraction masked as cloud", "cloud"),
    el("p", { class: "credit", id: "dem-count" }),
  );
}

/** How DEM A (or B - A) is drawn. */
function controls() {
  const shade = el("input", { type: "checkbox", checked: colour.shade });
  shade.addEventListener("change", () => { colour.shade = shade.checked; update(); });
  $("dem-controls").replaceChildren(...(mode === "elev"
    ? [rangeField("Colour scale bottom", "min", -100, 1500, 10, (v) => `${v} m`),
      rangeField("Colour scale top", "max", 0, 2000, 10, (v) => `${v} m`),
      rangeField("Opacity", "opacity", 0.2, 1, 0.05, (v) => `${Math.round(v * 100)} %`),
      el("label", { class: "check" }, shade, "Hillshade")]
    : [bSelect(),
      rangeField("Colour scale ± (B − A)", "diff", 1, 60, 1, (v) => `±${v} m`),
      el("label", { class: "check" }, shade, "Hillshade (from A)"),
      el("p", { class: "credit" }, `${index.note} Red: surface lower in B than A; blue: higher. A is the strip nearest the selected time: the arrows and the list move A (and the time) to another strip.`)]));
}

function bSelect() {
  const options = index.strips.filter((x) => passes(x) || x === selB);
  const s = el("select", {}, ...options.map((x) => el("option", { value: x.id, selected: x === selB }, `${stripLabel(x)} · ${sourceLabel(x)}`)));
  s.addEventListener("change", () => {
    selB = index.strips.find((x) => x.id === s.value);
    if (selA === selB) selA = nearestClear(state.time);
    changed();
  });
  return el("label", { class: "field" }, "DEM B (stays put; A follows the selected time)", s);
}

/** The listed strips: click one to show it as DEM A; tick the box to include it in profiles. */
function renderList() {
  const rows = [el("div", { class: "list-head" }, el("span", {}, "Click a strip to show it"), el("span", {}, "Profile"))];
  let year = null;
  for (const s of list) {
    const y = s.date.slice(0, 4);
    if (y !== year) { year = y; rows.push(el("div", { class: "year" }, y)); }
    const tag = el("span", { class: "src-tag" }, el("i", { class: "diamond", style: "background: var(--s5)" }), s.source === "fram" ? "FRAM" : "REMA");
    const meta = `${s.sensor} · ${Math.round(s.cover * 100)} % of area · cloud ${Math.round((s.masked ?? 0) * 100)} %`;
    const pick = el("button", { type: "button", role: "option" }, el("span", {}, fmtDate(timeOf(s))), tag, el("span", { class: "meta" }, meta));
    pick.addEventListener("click", () => selectStrip(s, true));
    const inProfile = el("input", { type: "checkbox", checked: profileSet.has(s.id), "aria-label": `Include ${stripLabel(s)} in profiles` });
    const swatch = el("span", { class: "swatch", style: profileSet.has(s.id) ? `background:${seriesColor(profileSet.get(s.id))}` : "" });
    inProfile.addEventListener("change", () => {
      if (inProfile.checked) {
        const used = new Set(profileSet.values());
        const slot = [...Array(MAX_PROFILE).keys()].find((k) => !used.has(k));
        if (slot === undefined) { inProfile.checked = false; toast(`A profile can include up to ${MAX_PROFILE} DEMs`); return; }
        profileSet.set(s.id, slot);
      } else {
        profileSet.delete(s.id);
      }
      swatch.style.background = profileSet.has(s.id) ? seriesColor(profileSet.get(s.id)) : "";
      if (profileCoords) buildProfile();
      saveHash();
    });
    rows.push(el("div", { class: "dem-row", "data-id": s.id }, el("span", { class: "ab" }), pick,
      el("label", { class: "prof", title: "Include in profiles" }, inProfile, swatch)));
  }
  if (!list.length) rows.push(el("p", { class: "hint", style: "padding:12px" }, "No strips match these filters."));
  $("dem-list").replaceChildren(...rows);
  markSelection();
}

/** Mark DEM A (and B in difference mode) in the list and scroll A into view, the list only. */
function markSelection() {
  const host = $("dem-list");
  for (const row of host.querySelectorAll(".dem-row")) {
    const isA = row.dataset.id === selA.id, isB = mode === "diff" && row.dataset.id === selB.id;
    row.classList.toggle("on", isA);
    row.querySelector(".pick, button").setAttribute("aria-selected", String(isA));
    row.querySelector(".ab").textContent = mode === "diff" ? (isA ? "A" : isB ? "B" : "") : "";
  }
  const row = host.querySelector(".dem-row.on");
  if (row) {
    const box = host.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (box.height && (r.top < box.top + 48 || r.bottom > box.bottom)) host.scrollTop += r.top - box.top - box.height / 2;
  }
}

function legend() {
  const host = $("dem-legend");
  if (mode === "diff") {
    host.replaceChildren(el("div", {}, "B − A (m)"), rampCanvas(ramp(diverging()), 180, 10),
      el("div", { class: "ends" }, el("span", {}, `−${colour.diff}`), el("span", {}, "0"), el("span", {}, `+${colour.diff}`)));
  } else {
    host.replaceChildren(el("div", {}, "Elevation (m)"), rampCanvas(ramp(SEQUENTIAL), 180, 10),
      el("div", { class: "ends" }, el("span", {}, `${colour.min}`), el("span", {}, `${colour.max}`)));
  }
}

function downloads() {
  const s = selA;
  const items = [el("h3", {}, "Download this DEM"),
    el("a", { href: s.grid, download: "" }, "10 m DEM on the site grid (COG)", el("span", { class: "size" }, human(s.grid_bytes)))];
  for (const o of Object.values(s.originals)) {
    const remote = /^https?:/.test(o.path);
    items.push(el("a", { href: o.path, ...(remote ? { target: "_blank", rel: "noopener" } : { download: "" }) },
      `${remote ? "PGC" : "Original PGC"} ${o.label}`, el("span", { class: "size" }, o.bytes ? human(o.bytes) : "at PGC")));
  }
  items.push(el("p", { class: "credit" }, `${s.strip}. ${s.credit || index.credit}`));
  $("dem-downloads").replaceChildren(...items);
}

/* ---------- reading values ---------- */
function sample(values, x, y) {
  const { bounds, res, width, height, nodata } = index;
  const col = (x - bounds[0]) / res - 0.5, row = (bounds[3] - y) / res - 0.5;
  const c0 = Math.floor(col), r0 = Math.floor(row);
  if (c0 < 0 || r0 < 0 || c0 >= width - 1 || r0 >= height - 1) return null;
  const fx = col - c0, fy = row - r0;
  const q = [values[r0 * width + c0], values[r0 * width + c0 + 1], values[(r0 + 1) * width + c0], values[(r0 + 1) * width + c0 + 1]];
  if (q.some((v) => v === nodata)) {
    const v = values[Math.round(row) * width + Math.round(col)];
    return v === nodata ? null : v;
  }
  return q[0] * (1 - fx) * (1 - fy) + q[1] * fx * (1 - fy) + q[2] * (1 - fx) * fy + q[3] * fx * fy;
}

async function readout(coord) {
  const box = $("dem-readout");
  const a = await grids.get(selA.id)?.catch(() => null);
  if (!a) return;
  const za = sample(a.values, coord[0], coord[1]);
  const lines = [formatLonLat(coord)];
  if (mode === "diff") {
    const b = await grids.get(selB.id)?.catch(() => null);
    const zb = b ? sample(b.values, coord[0], coord[1]) : null;
    lines.push(`A ${za == null ? "–" : `${za.toFixed(1)} m`} · B ${zb == null ? "–" : `${zb.toFixed(1)} m`}`);
    if (za != null && zb != null) lines.push(`B − A ${(zb - za) >= 0 ? "+" : ""}${(zb - za).toFixed(2)} m`);
  } else {
    lines.push(`Elevation ${za == null ? "no data" : `${za.toFixed(1)} m`}`);
  }
  box.replaceChildren(...lines.flatMap((l) => [l, el("br")]).slice(0, -1));
  box.hidden = false;
}

/* ---------- profiles ---------- */
function startProfile() {
  // a double-click finishes the line, so it must not also zoom the map
  const dblZoom = map.getInteractions().getArray().find((i) => i instanceof ol.interaction.DoubleClickZoom);
  const done = () => { map.removeInteraction(draw); draw = null; setTimeout(() => dblZoom?.setActive(true), 300); };
  if (draw) { done(); $("dem-profile").textContent = "Draw a profile"; return; }
  dblZoom?.setActive(false);
  profileLayer.getSource().clear();
  draw = new ol.interaction.Draw({ source: profileLayer.getSource(), type: "LineString" });
  draw.on("drawend", (e) => {
    done();
    $("dem-profile").textContent = "Draw a new profile";
    profileCoords = e.feature.getGeometry().getCoordinates();
    buildProfile();
  });
  map.addInteraction(draw);
  $("dem-profile").textContent = "Cancel drawing";
}

/** The DEMs ticked for profiles, in date order. */
function profileStrips() {
  return index.strips.filter((s) => profileSet.has(s.id));
}

let profileTicket = 0;
async function buildProfile() {
  const ticket = ++profileTicket;
  const members = profileStrips();
  const needed = mode === "diff" && !members.includes(selA) ? [...members, selA] : members;
  const note = $("dem-loading");
  note.hidden = false;
  note.textContent = `Loading ${needed.length} DEMs for the profile…`;
  const loaded = new Map(await Promise.all(needed.map(async (s) => [s.id, await loadGrid(s).catch(() => null)])));
  note.hidden = true;
  if (ticket !== profileTicket) return;
  const pts = [];
  let dist = 0;
  for (let k = 0; k < profileCoords.length - 1; k++) {
    const [x0, y0] = profileCoords[k], [x1, y1] = profileCoords[k + 1];
    const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(len / index.res));
    for (let j = k ? 1 : 0; j <= n; j++) pts.push([dist + (len * j) / n, x0 + ((x1 - x0) * j) / n, y0 + ((y1 - y0) * j) / n]);
    dist += len;
  }
  const along = (s) => { const g = loaded.get(s.id); return pts.map(([, x, y]) => (g ? sample(g.values, x, y) : null)); };
  const elevations = new Map(needed.map((s) => [s.id, along(s)]));
  profile = { pts, members, elevations, mode, a: selA };
  drawProfile();
}

function drawProfile() {
  $("dem-profile-panel").hidden = false;
  const host = $("dem-profile-chart");
  profileChart?.destroy();
  const diff = profile.mode === "diff";
  const za = diff ? profile.elevations.get(profile.a.id) : null;
  const series = diff ? profile.members.filter((s) => s !== profile.a) : profile.members;
  const arrays = series.map((s) => {
    const z = profile.elevations.get(s.id);
    return diff ? z.map((v, i) => (v == null || za[i] == null ? null : v - za[i])) : z;
  });
  $("dem-profile-title").textContent = diff ? `Difference from A (${stripLabel(profile.a)}) along the profile` : "Elevation profile";
  if (!series.length) {
    host.replaceChildren(el("p", { class: "hint" }, diff ? "Tick DEMs other than A for the profile to compare them with A." : "Tick DEMs for the profile in the list."));
    profileChart = null;
    return;
  }
  const muted = css("--muted"), grid = css("--grid"), axisC = css("--axis");
  const axis = { stroke: muted, grid: { stroke: grid, width: 1 }, ticks: { stroke: axisC, width: 1, size: 4 }, font: "11px system-ui, sans-serif" };
  const unit = (v) => (diff && v > 0 ? `+${v} m` : `${v} m`);
  // Differences: clip the axis to the 1st-99th percentile so a few cloud or blunder cells don't flatten
  // the metre-scale changes (the CSV keeps every value)
  let yRange;
  if (diff) {
    const vals = Float64Array.from(arrays.flat().filter((v) => v != null)).sort();
    if (vals.length > 20) {
      const lo = Math.min(0, vals[Math.floor(vals.length * 0.01)]), hi = Math.max(0, vals[Math.ceil(vals.length * 0.99) - 1]);
      const pad = Math.max(0.5, (hi - lo) * 0.1);
      yRange = [lo - pad, hi + pad];
    }
  }
  profileChart = new uPlot({
    width: host.clientWidth || 800, height: 280,
    scales: { x: { time: false }, ...(yRange ? { y: { range: yRange } } : {}) },
    axes: [{ ...axis, values: (u, t) => t.map((v) => `${(v / 1000).toFixed(1)} km`) }, { ...axis, size: 60, values: (u, t) => t.map(unit) }],
    series: [{ label: "Distance", value: (u, v) => (v == null ? "–" : `${(v / 1000).toFixed(2)} km`) },
      ...series.map((s) => ({
        label: diff ? `${stripLabel(s)} − A` : stripLabel(s), stroke: seriesColor(profileSet.get(s.id)), width: 1.5,
        value: (u, v) => (v == null ? "–" : diff ? `${v >= 0 ? "+" : ""}${v.toFixed(2)} m` : `${v.toFixed(1)} m`),
      }))],
    cursor: { drag: { x: true, y: false } },
    hooks: diff ? { drawAxes: [(u) => { // a zero line: no change from A
      const y = Math.round(u.valToPos(0, "y", true)) + 0.5;
      if (y < u.bbox.top || y > u.bbox.top + u.bbox.height) return;
      u.ctx.save();
      u.ctx.strokeStyle = css("--axis");
      u.ctx.lineWidth = devicePixelRatio;
      u.ctx.beginPath(); u.ctx.moveTo(u.bbox.left, y); u.ctx.lineTo(u.bbox.left + u.bbox.width, y); u.ctx.stroke();
      u.ctx.restore();
    }] } : {},
  }, [profile.pts.map((p) => p[0]), ...arrays], host);
  $("dem-profile-panel").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function clearProfile() {
  profileLayer.getSource().clear();
  profile = null;
  profileCoords = null;
  profileChart?.destroy();
  profileChart = null;
  $("dem-profile-panel").hidden = true;
}

function profileCsv() {
  if (!profile) return;
  const diff = profile.mode === "diff";
  const cols = [...profile.elevations.keys()];
  const za = diff ? profile.elevations.get(profile.a.id) : null;
  const others = diff ? profile.members.filter((s) => s !== profile.a) : [];
  const head = ["distance_m", "x_epsg3031", "y_epsg3031", ...cols.map((id) => `${id}_m`), ...others.map((s) => `${s.id}_minus_A_m`)];
  const lines = [head.map(csvCell).join(",")];
  profile.pts.forEach(([d, x, y], i) => {
    const elev = cols.map((id) => { const v = profile.elevations.get(id)[i]; return v == null ? "" : v.toFixed(2); });
    const dh = others.map((s) => { const v = profile.elevations.get(s.id)[i]; return v == null || za[i] == null ? "" : (v - za[i]).toFixed(2); });
    lines.push([d.toFixed(1), x.toFixed(1), y.toFixed(1), ...elev, ...dh].join(","));
  });
  const note = `# Elevation profile across strip DEMs (10 m grid, bilinear)${diff ? `; A = ${profile.a.id}` : ""}. Strips are not co-registered. Credits: PGC; REMA strips Howat et al. 2019.\n`;
  saveBlob(new Blob([note, lines.join("\n"), "\n"], { type: "text/csv" }), diff ? "flask_dem_profile_minus_A.csv" : "flask_dem_profile.csv");
}
