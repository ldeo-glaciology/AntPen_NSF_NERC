// Shared state, the selected-time bus, the shareable URL, loading and download helpers.

/* ---------- state & the selected time ---------- */
export const bus = new EventTarget();
export const state = { time: null, tab: "all", params: new URLSearchParams(location.hash.slice(1)) };

// Every panel follows the selected time. `source` lets the panel that set it skip its own update.
export function setTime(t, source = "") {
  if (t == null || !Number.isFinite(t)) return;
  t = Math.round(t);
  if (t === state.time && source !== "init") return;
  state.time = t;
  document.getElementById("selected-time").textContent = fmtTime(t);
  bus.dispatchEvent(new CustomEvent("time", { detail: { t, source } }));
  saveHash();
}
export const onTime = (fn) => bus.addEventListener("time", (e) => fn(e.detail.t, e.detail.source));
export const onTheme = (fn) => bus.addEventListener("theme", fn);

/* ---------- the URL hash, so a view can be shared ---------- */
const hashParts = new Map(); // panel -> () => {key: value}
export const hashPart = (name, fn) => hashParts.set(name, fn);
let hashTimer;
export function saveHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    const p = new URLSearchParams();
    p.set("tab", state.tab);
    if (state.time != null) p.set("t", isoMinute(state.time));
    for (const fn of hashParts.values()) {
      for (const [k, v] of Object.entries(fn() || {})) if (v !== undefined && v !== null && v !== "") p.set(k, v);
    }
    history.replaceState(null, "", `#${p.toString().replaceAll("%3A", ":").replaceAll("%2C", ",")}`);
  }, 250);
}

/* ---------- time (all times are UTC epoch seconds and shown in UTC; the AWS hourly product is in UTC) ---------- */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0");
export function fmtTime(t) {
  const d = new Date(t * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
export function fmtDate(t) {
  const d = new Date(t * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export const fmtMonthYear = (t) => { const d = new Date(t * 1000); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
export const isoMinute = (t) => new Date(t * 1000).toISOString().slice(0, 16);
export const isoDate = (t) => new Date(t * 1000).toISOString().slice(0, 10);
export const parseIso = (s) => { const ms = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`); return Number.isFinite(ms) ? ms / 1000 : null; };
export const fileStamp = (t) => isoMinute(t).replace(/[-:]/g, "").replace("T", "_");

/** Index of the value in a sorted array nearest to t. */
export function nearest(sorted, t, key = (v) => v) {
  let lo = 0, hi = sorted.length - 1;
  if (hi < 0) return -1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (key(sorted[mid]) < t) lo = mid + 1; else hi = mid;
  }
  if (lo > 0 && Math.abs(key(sorted[lo - 1]) - t) <= Math.abs(key(sorted[lo]) - t)) return lo - 1;
  return lo;
}

/* ---------- loading ---------- */
// .json.gz files are decompressed here, so they work from any static host whatever headers it sends.
const cache = new Map();
export function loadJSON(url) {
  if (!cache.has(url)) {
    cache.set(url, (async () => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
        return JSON.parse(await new Response(stream).text());
      }
      return JSON.parse(new TextDecoder().decode(bytes));
    })());
    cache.get(url).catch(() => cache.delete(url));
  }
  return cache.get(url);
}

const scripts = new Map();
export function loadScript(src, global) {
  if (!scripts.has(src)) {
    scripts.set(src, new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.crossOrigin = "anonymous";
      s.onload = () => resolve(window[global]);
      s.onerror = () => { scripts.delete(src); reject(new Error(`could not load ${src}`)); };
      document.head.append(s);
    }));
  }
  return scripts.get(src);
}
export const loadGeoTIFF = () => loadScript("https://cdn.jsdelivr.net/npm/geotiff@2.1.3/dist-browser/geotiff.js", "GeoTIFF");
export const loadFflate = () => loadScript("https://cdn.jsdelivr.net/npm/fflate@0.8.2/umd/index.js", "fflate");

/* ---------- downloads ---------- */
export function saveUrl(href, filename) {
  const a = document.createElement("a");
  a.href = href;
  if (filename) a.download = filename;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
}
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  saveUrl(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
export function csvCell(v) {
  if (v == null) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/**
 * Zip a list of {url, name} into one file, fetching a few at a time. Stored, not compressed:
 * photos are already compressed. onProgress(done, total, bytes).
 */
export async function zipFiles(files, zipName, onProgress, signal) {
  const fflate = await loadFflate();
  const chunks = [];
  const zip = new fflate.Zip((err, chunk) => { if (err) throw err; chunks.push(chunk); });
  let done = 0, bytes = 0, next = 0;
  const results = new Array(files.length);
  let emitted = 0;
  const emit = () => {
    while (emitted < files.length && results[emitted]) {
      const { name, data } = results[emitted];
      const entry = new fflate.ZipPassThrough(name);
      zip.add(entry);
      entry.push(data, true);
      results[emitted] = true;
      emitted++;
    }
  };
  async function worker() {
    while (next < files.length) {
      if (signal?.aborted) throw new DOMException("cancelled", "AbortError");
      const i = next++;
      const response = await fetch(files[i].url, { signal });
      if (!response.ok) throw new Error(`${files[i].url}: HTTP ${response.status}`);
      const data = new Uint8Array(await response.arrayBuffer());
      results[i] = { name: files[i].name, data };
      bytes += data.length;
      done++;
      onProgress?.(done, files.length, bytes);
      emit();
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  emit();
  zip.end();
  saveBlob(new Blob(chunks, { type: "application/zip" }), zipName);
}

/* ---------- small UI helpers ---------- */
export const $ = (id) => document.getElementById(id);
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "html") node.innerHTML = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, "");
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) node.append(c);
  return node;
}
export function human(bytes) {
  if (bytes == null) return "";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  while (bytes >= 1000 && i < units.length - 1) { bytes /= 1000; i++; }
  return `${bytes < 10 && i ? bytes.toFixed(1) : Math.round(bytes)} ${units[i]}`;
}
let toastTimer;
export function toast(message, seconds = 2.5) {
  const t = $("toast");
  t.textContent = message;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), seconds * 1000);
}
export const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const seriesColor = (i) => css(`--s${(i % 8) + 1}`);
export function withAlpha(color, alpha) {
  const m = color.match(/^#([0-9a-f]{6})$/i);
  if (!m) return color;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
export function hexToRgb(color) {
  const n = parseInt(color.replace("#", ""), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

/** A modal built from a form; resolves when it closes. */
export function openDialog(build) {
  const dialog = $("dialog");
  dialog.replaceChildren();
  const form = el("form", { method: "dialog" });
  build(form, () => dialog.close());
  dialog.append(form);
  dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener("close", resolve, { once: true }));
}

/* ---------- colour ramps (OKLab interpolation) ---------- */
function srgbToLinear(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
function linearToSrgb(c) { c = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; return Math.round(Math.min(1, Math.max(0, c)) * 255); }
function toOklab([r, g, b]) {
  [r, g, b] = [r, g, b].map(srgbToLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromOklab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(linearToSrgb);
}
/** A 256-entry RGB lookup table through the given hex stops. */
export function ramp(stops) {
  const labs = stops.map((s) => toOklab(hexToRgb(s)));
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const x = (i / 255) * (labs.length - 1);
    const k = Math.min(labs.length - 2, Math.floor(x));
    const f = x - k;
    const rgb = fromOklab(labs[k].map((v, j) => v + (labs[k + 1][j] - v) * f));
    lut.set(rgb, i * 3);
  }
  return lut;
}
// Sequential = one hue (blue, light -> dark). Diverging = red <-> blue through a neutral grey.
export const SEQUENTIAL = ["#cde2fb", "#86b6ef", "#3987e5", "#1c5cab", "#0d366b"];
export const diverging = () => ["#8f1f22", "#e34948", css("--mid"), "#3987e5", "#104281"];
export function rampCanvas(lut, width = 180, height = 10) {
  const c = el("canvas", { width, height });
  const ctx = c.getContext("2d");
  for (let x = 0; x < width; x++) {
    const i = Math.round((x / (width - 1)) * 255) * 3;
    ctx.fillStyle = `rgb(${lut[i]},${lut[i + 1]},${lut[i + 2]})`;
    ctx.fillRect(x, 0, 1, height);
  }
  return c;
}
