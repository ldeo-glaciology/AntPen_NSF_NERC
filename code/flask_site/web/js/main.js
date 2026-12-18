// Page shell: theme, tabs, the data-availability timeline and the selected time.
import {
  $, bus, el, fmtDate, fmtTime, hashPart, isoMinute, loadJSON, nearest, onTime, parseIso, saveHash, setTime, state, toast,
} from "./util.js";

const PANELS = {
  timeseries: () => import("./timeseries.js"), // weather station and GNSS
  camera: () => import("./camera.js"),
  satellite: () => import("./satellite.js"), // imagery and DEMs
  about: () => import("./about.js"),
};
const started = new Map();

/* ---------- theme ---------- */
function initTheme() {
  let stored = null;
  try { stored = localStorage.getItem("flask-theme"); } catch { /* storage blocked */ }
  if (stored) document.documentElement.dataset.theme = stored;
  $("theme").addEventListener("click", () => {
    const dark = document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches;
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("flask-theme", next); } catch { /* storage blocked */ }
    bus.dispatchEvent(new Event("theme"));
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => bus.dispatchEvent(new Event("theme")));
}

/* ---------- tabs ("all" shows the data panels together: camera and satellite data on the left, time series on the right) ---------- */
const DASH = ["camera", "timeseries", "satellite"];

function startPanel(name) {
  if (!started.has(name)) {
    started.set(name, PANELS[name]().then((mod) => mod.init($(`panel-${name}`), manifest)).catch((err) => {
      console.error(err);
      $(`panel-${name}`).prepend(el("p", { class: "hint" }, `This panel failed to load: ${err.message}`));
    }));
  }
  return started.get(name);
}

async function showTab(name) {
  // links from before panels were merged
  if (name === "imagery" || name === "dem") name = "satellite";
  if (name === "aws" || name === "gnss") name = "timeseries";
  if (name !== "all" && !PANELS[name]) name = "all";
  state.tab = name;
  const shown = name === "all" ? DASH : [name];
  document.body.classList.toggle("dash", name === "all");
  fitDash();
  for (const b of document.querySelectorAll(".tabs button")) b.setAttribute("aria-selected", b.dataset.tab === name);
  for (const p of document.querySelectorAll(".panel")) p.hidden = !shown.includes(p.id.replace("panel-", ""));
  saveHash();
  const mods = await Promise.all(shown.map(startPanel));
  mods.forEach((mod) => mod?.show?.()); // panels re-fit to the layout they are now in
  saveHash(); // again, now the panels have registered their settings
  bus.dispatchEvent(new CustomEvent("tab", { detail: name }));
}

// The grid fills the window below the header, timeline and tabs, whatever their height
function fitDash() {
  const top = document.querySelector("main").getBoundingClientRect().top + window.scrollY;
  document.documentElement.style.setProperty("--dash-top", `${Math.round(top)}px`);
}
window.addEventListener("resize", fitDash);
const topObserver = new ResizeObserver(fitDash);
for (const sel of ["header.top", ".overview", ".tabs"]) topObserver.observe(document.querySelector(sel));

/* ---------- stepping and playing through time ---------- */
const DAY = 86400;
let playing = null;

async function nextTime(t, dir) {
  const size = $("step-size").value;
  if (size === "photo") return (await import("./camera.js")).stepPhoto(t, dir);
  const d = new Date(t * 1000);
  if (size === "month") { d.setUTCMonth(d.getUTCMonth() + dir); return d.getTime() / 1000; }
  return t + dir * (size === "week" ? 7 : 1) * DAY;
}

function dataEnd() { return Math.max(manifest.aws.range[1], manifest.gnss.range[1], manifest.camera.range[1], manifest.pole.range[1]); }

async function step(dir) {
  const t = await nextTime(state.time, dir);
  if (t == null || (dir > 0 && t > dataEnd() + DAY)) return false;
  setTime(t, "play");
  return true;
}

function setPlaying(on) {
  if (!on) { clearTimeout(playing); playing = null; }
  $("play").textContent = on ? "❚❚ Pause" : "▶ Play";
  $("play").setAttribute("aria-pressed", on);
}

function play() {
  if (playing) { setPlaying(false); return; }
  setPlaying(true);
  const tick = async () => {
    const started = performance.now();
    if (!(await step(1))) { setPlaying(false); return; }
    const wait = Math.max(0, 1000 / Number($("play-speed").value) - (performance.now() - started));
    if (playing) playing = setTimeout(tick, wait);
  };
  playing = setTimeout(tick, 0);
}

function initPlaybar() {
  $("step-back").addEventListener("click", () => { setPlaying(false); step(-1); });
  $("step-fwd").addEventListener("click", () => { setPlaying(false); step(1); });
  $("play").addEventListener("click", play);
  document.addEventListener("keydown", (e) => {
    if (e.target.closest("input, select, textarea, dialog, button") || e.metaKey || e.ctrlKey) return;
    if (state.tab === "satellite" && e.key.startsWith("Arrow")) return; // there the arrows step through scenes or strips
    if (e.key === "ArrowLeft") { setPlaying(false); step(-1); e.preventDefault(); }
    if (e.key === "ArrowRight") { setPlaying(false); step(1); e.preventDefault(); }
    if (e.key === " ") { play(); e.preventDefault(); }
  });
  for (const b of document.querySelectorAll("[data-open]")) b.addEventListener("click", () => showTab(b.dataset.open));
}

/* ---------- data-availability timeline ----------
   Zoom: wheel or pinch over the timeline, double-click, or the -/+ buttons. Pan: sideways swipe, shift+wheel,
   or drag along the dates. The presets reset the view. */
let manifest;
const ROWS = [
  { key: "aws", label: "Weather station", color: "--s1" },
  { key: "gnss", label: "GNSS", color: "--s4" },
  { key: "camera", label: "AWS camera", color: "--s2" },
  { key: "pole", label: "Pole camera", color: "--s6" },
  { key: "landsat", label: "Landsat", color: "--s3" },
  { key: "worldview", label: "Worldview", color: "--s7" },
  { key: "dem", label: "DEMs", color: "--s5" },
];
const tl = { span: "project", x0: 0, x1: 1, width: 800 };
const LABEL_W = 132, ROW_H = 20, TOP = 16, AXIS_H = 18, RIGHT = 8; // TOP leaves room for event labels
const MIN_SPAN = 86400; // zoom in as far as one day
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SVG_NS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs = {}) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
};
const plotW = () => tl.width - LABEL_W - RIGHT;

function limits() {
  const m = manifest;
  const end = Math.max(m.aws.range[1], m.camera.range[1], m.landsat.at(-1)?.[0] ?? 0) + 30 * 86400;
  return [Date.UTC(1972, 6, 1) / 1000, end];
}
function presetBounds(name) {
  const [lo, end] = limits();
  return name === "all" ? [lo, end] : [Date.UTC(2023, 7, 1) / 1000, end];
}

/** Show [x0, x1] on the timeline (kept within the record and no narrower than a day). */
function setView(x0, x1, preset = null) {
  const [lo, hi] = limits();
  const w = Math.min(hi - lo, Math.max(MIN_SPAN, x1 - x0));
  x0 = Math.max(lo, Math.min(x0, hi - w));
  tl.x0 = x0;
  tl.x1 = x0 + w;
  tl.span = preset;
  for (const b of document.querySelectorAll("#span button")) b.classList.toggle("on", b.dataset.span === preset);
  scheduleDraw();
  saveHash();
}
function zoomAt(t, factor) {
  // clamp the width first, so zooming past the limits never slides the view sideways
  const [lo, hi] = limits();
  const w = tl.x1 - tl.x0, f = (t - tl.x0) / w;
  const w2 = Math.min(hi - lo, Math.max(MIN_SPAN, w * factor));
  if (Math.abs(w2 - w) < 1) return;
  setView(t - f * w2, t - f * w2 + w2);
}
const panBy = (dt) => setView(tl.x0 + dt, tl.x1 + dt);
function zoomButton(factor) {
  const t = state.time != null && state.time >= tl.x0 && state.time <= tl.x1 ? state.time : (tl.x0 + tl.x1) / 2;
  zoomAt(t, factor);
}
let drawPending = false;
function scheduleDraw() {
  if (drawPending) return;
  drawPending = true;
  requestAnimationFrame(() => { drawPending = false; drawTimeline(); });
}

/* date ticks: the finest step whose labels stay at least 64 px apart */
const TICK_STEPS = [["year", 50], ["year", 20], ["year", 10], ["year", 5], ["year", 2], ["year", 1],
  ["month", 6], ["month", 3], ["month", 1], ["day", 14], ["day", 7], ["day", 2], ["day", 1],
  ["hour", 12], ["hour", 6], ["hour", 3], ["hour", 1]];
const APPROX = { year: 365.25 * 86400, month: 30.44 * 86400, day: 86400, hour: 3600 };
function ticks() {
  const pxPerSec = plotW() / (tl.x1 - tl.x0);
  let step = TICK_STEPS[0];
  for (const s of TICK_STEPS) { if (APPROX[s[0]] * s[1] * pxPerSec >= 64) step = s; else break; }
  const [unit, n] = step;
  const d0 = new Date(tl.x0 * 1000);
  let y = d0.getUTCFullYear(), m = 0, t;
  const next = {
    year: () => { const v = Date.UTC(y, 0, 1) / 1000; y += n; return v; },
    month: () => { const v = Date.UTC(y, m, 1) / 1000; m += n; if (m >= 12) { m -= 12; y += 1; } return v; },
    day: () => { const v = t; t += n * 86400; return v; },
    hour: () => { const v = t; t += n * 3600; return v; },
  }[unit];
  if (unit === "year") y = Math.floor(y / n) * n;
  if (unit === "month") m = Math.floor(d0.getUTCMonth() / n) * n;
  if (unit === "day") t = Math.floor(tl.x0 / 86400 / n) * n * 86400;
  if (unit === "hour") t = Math.floor(tl.x0 / 3600 / n) * n * 3600;
  const out = [];
  for (let guard = 0; guard < 500; guard++) {
    const v = next();
    if (v > tl.x1) break;
    if (v < tl.x0) continue;
    const d = new Date(v * 1000), first = !out.length;
    const dm = `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
    let label;
    if (unit === "year") label = String(d.getUTCFullYear());
    else if (unit === "month") label = d.getUTCMonth() === 0 || first ? `${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}` : MON[d.getUTCMonth()];
    else if (unit === "day") label = first || (d.getUTCMonth() === 0 && d.getUTCDate() <= n) ? `${dm} ${d.getUTCFullYear()}` : dm;
    else label = d.getUTCHours() === 0 || first ? `${dm} ${String(d.getUTCHours()).padStart(2, "0")}:00` : `${String(d.getUTCHours()).padStart(2, "0")}:00`;
    out.push([v, label]);
  }
  return out;
}

function drawTimeline() {
  const host = $("timeline");
  tl.width = host.clientWidth || 800;
  const W = tl.width, H = TOP + ROWS.length * ROW_H + AXIS_H;
  const x = (t) => LABEL_W + ((t - tl.x0) / (tl.x1 - tl.x0)) * plotW();
  const inView = (t) => t >= tl.x0 && t <= tl.x1;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": "Timeline of available data" });

  for (const [t, text] of ticks()) {
    svg.append(svgEl("line", { x1: x(t), x2: x(t), y1: TOP, y2: H - AXIS_H + 2, class: "gridline" }));
    const label = svgEl("text", { x: x(t) + 3, y: H - 4, class: "tick-label" });
    label.textContent = text;
    svg.append(label);
  }

  const zoomedIn = tl.x1 - tl.x0 < 120 * 86400;
  ROWS.forEach((row, i) => {
    const yTop = TOP + i * ROW_H, color = getComputedStyle(document.documentElement).getPropertyValue(row.color).trim();
    const label = svgEl("text", { x: 0, y: yTop + ROW_H / 2 + 4, class: "row-label" });
    label.textContent = row.label;
    svg.append(label);
    svg.append(svgEl("rect", { x: LABEL_W, y: yTop + 4, width: plotW(), height: ROW_H - 8, rx: 2, class: "track" }));
    const g = svgEl("g", { fill: color, stroke: color });
    if ((row.key === "camera" || row.key === "pole") && zoomedIn && manifest[row.key].times) {
      // close in, one tick per photo
      for (const t of manifest[row.key].times) if (inView(t)) g.append(svgEl("line", { x1: x(t), x2: x(t), y1: yTop + 4, y2: yTop + ROW_H - 4, "stroke-width": 1.5 }));
    } else if (["aws", "gnss", "camera", "pole"].includes(row.key)) {
      for (const [a, b] of manifest[row.key].spans) {
        const xa = Math.max(LABEL_W, x(a)), xb = Math.min(W - RIGHT, x(b));
        if (xb < LABEL_W || xa > W - RIGHT) continue;
        g.append(svgEl("rect", { x: xa, y: yTop + 5, width: Math.max(1.5, xb - xa), height: ROW_H - 10, rx: 2, stroke: "none" }));
      }
    } else {
      const items = row.key === "dem" ? manifest.dem.map((t) => [t]) : manifest[row.key];
      // scenes hidden by the imagery panel's source choice or filters are drawn in grey, underneath the ones listed
      const shown = row.key === "dem" ? state.dem?.shown : row.key === "landsat" || row.key === "worldview" ? state.imagery?.shown[row.key] : null;
      const grey = svgEl("g", { class: "filtered-out" });
      if (shown) svg.append(grey);
      for (const [t] of items) {
        if (!inView(t)) continue;
        const xt = x(t);
        if (row.key === "dem") (shown && !shown.has(t) ? grey : g).append(svgEl("rect", { x: xt - 3, y: yTop + ROW_H / 2 - 3, width: 6, height: 6, transform: `rotate(45 ${xt} ${yTop + ROW_H / 2})`, stroke: "none" }));
        else (shown && !shown.has(t) ? grey : g).append(svgEl("line", { x1: xt, x2: xt, y1: yTop + 4, y2: yTop + ROW_H - 4, "stroke-width": row.key === "worldview" ? 2 : 1, "stroke-opacity": row.key === "landsat" ? 0.7 : 1 }));
      }
    }
    svg.append(g);
  });

  // events: the day shaded (once wide enough), a line through every row, and a label that jumps to the day
  for (const ev of manifest.events || []) {
    if (ev.end < tl.x0 || ev.t > tl.x1) continue;
    const xa = Math.max(LABEL_W, x(ev.t)), xb = Math.min(W - RIGHT, x(ev.end)), xe = (xa + xb) / 2;
    if (xb - xa > 3) svg.append(svgEl("rect", { x: xa, y: TOP, width: xb - xa, height: H - AXIS_H - TOP, class: "event-band" }));
    svg.append(svgEl("line", { x1: xe, x2: xe, y1: TOP - 3, y2: H - AXIS_H, class: "event-line" }));
    const right = xe > W - 160;
    const label = svgEl("text", { x: right ? xe - 4 : xe + 4, y: TOP - 5, class: "event-label", "text-anchor": right ? "end" : "start" });
    label.textContent = `${ev.label}, ${fmtDate(ev.t)}`;
    label.addEventListener("pointerdown", (e) => { e.stopPropagation(); setTime((ev.t + ev.end) / 2, "timeline"); });
    svg.append(label);
  }

  // the date axis is the handle for panning
  svg.append(svgEl("rect", { x: LABEL_W, y: H - AXIS_H, width: plotW(), height: AXIS_H, class: "axis-drag" }));
  const hover = svgEl("line", { y1: TOP, y2: H - AXIS_H, class: "hover-line", visibility: "hidden" });
  const cursor = svgEl("g", { visibility: "hidden" });
  cursor.append(svgEl("line", { y1: TOP, y2: H - AXIS_H, class: "cursor-line" }));
  cursor.append(svgEl("path", { d: `M-5,${TOP - 6} L5,${TOP - 6} L0,${TOP} Z`, class: "cursor-head" }));
  svg.append(hover, cursor);
  host.replaceChildren(svg, tl.tip || (tl.tip = el("div", { class: "tip", hidden: true })));
  tl.svg = svg; tl.x = x; tl.cursor = cursor; tl.hover = hover; tl.H = H;
  placeCursor();
}

// Pointer and wheel handling live on the host, so they survive each redraw
function timeAt(clientX) {
  const r = tl.svg.getBoundingClientRect();
  const px = ((clientX - r.left) / r.width) * tl.width;
  return { px, t: tl.x0 + ((px - LABEL_W) / plotW()) * (tl.x1 - tl.x0) };
}
function initTimelineInput() {
  const host = $("timeline");
  let drag = null; // {mode: "time" | "pan", startX, x0, x1}
  host.addEventListener("pointerdown", (e) => {
    if (!tl.svg || e.button !== 0) return;
    const { px, t } = timeAt(e.clientX);
    if (px < LABEL_W) return;
    const r = tl.svg.getBoundingClientRect();
    const y = ((e.clientY - r.top) / r.height) * tl.H;
    host.setPointerCapture(e.pointerId);
    if (y > tl.H - AXIS_H) { drag = { mode: "pan", startX: e.clientX, x0: tl.x0, x1: tl.x1 }; host.classList.add("panning"); return; }
    drag = { mode: "time" };
    setTime(t, "timeline");
  });
  host.addEventListener("pointermove", (e) => {
    if (!tl.svg) return;
    const tip = tl.tip;
    if (drag?.mode === "pan") {
      const r = tl.svg.getBoundingClientRect();
      const dt = ((e.clientX - drag.startX) / r.width) * tl.width / plotW() * (drag.x1 - drag.x0);
      setView(drag.x0 - dt, drag.x1 - dt);
      tip.hidden = true;
      return;
    }
    const { t } = timeAt(e.clientX);
    if (t < tl.x0 || t > tl.x1) { tl.hover.setAttribute("visibility", "hidden"); tip.hidden = true; return; }
    if (drag?.mode === "time") setTime(t, "timeline");
    tl.hover.setAttribute("x1", tl.x(t)); tl.hover.setAttribute("x2", tl.x(t)); tl.hover.setAttribute("visibility", "visible");
    tip.hidden = false;
    const span = tl.x1 - tl.x0;
    tip.replaceChildren(el("b", {}, span < 4 * 86400 ? `${fmtTime(t)} UTC` : fmtDate(t)), el("br"), ...describeNear(t), el("br"),
      el("span", { class: "muted" }, "Scroll or pinch to zoom · drag the dates to pan"));
    const r = host.getBoundingClientRect();
    tip.style.left = `${Math.max(0, Math.min(e.clientX - r.left + 12, r.width - tip.offsetWidth - 4))}px`;
    tip.style.top = `${e.clientY - r.top + 12}px`;
  });
  const stop = () => { drag = null; host.classList.remove("panning"); };
  host.addEventListener("pointerup", stop);
  host.addEventListener("pointercancel", stop);
  host.addEventListener("pointerleave", () => { if (tl.hover) tl.hover.setAttribute("visibility", "hidden"); if (tl.tip) tl.tip.hidden = true; });
  host.addEventListener("dblclick", (e) => { const { px, t } = timeAt(e.clientX); if (px >= LABEL_W) zoomAt(t, 0.4); });
  host.addEventListener("wheel", (e) => {
    if (!tl.svg) return;
    const { px, t } = timeAt(e.clientX);
    if (px < LABEL_W) return; // over the row labels the page scrolls as usual
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1; // lines or pages -> pixels
    const dx = e.deltaX * unit, dy = e.deltaY * unit;
    if (e.shiftKey || Math.abs(dx) > Math.abs(dy)) {
      panBy(((e.shiftKey ? dy || dx : dx) / plotW()) * (tl.x1 - tl.x0));
    } else {
      zoomAt(t, Math.exp(dy * (e.ctrlKey ? 0.01 : 0.0025))); // ctrlKey = trackpad pinch
    }
  }, { passive: false });
}

function describeNear(t) {
  const lines = [];
  const near = (list, key) => { const i = nearest(list, t, key); return i < 0 ? null : list[i]; };
  const day = 86400;
  const inSpans = (spans) => spans.some(([a, b]) => t >= a - 3600 && t <= b + 3600);
  lines.push(`Weather station: ${inSpans(manifest.aws.spans) ? "recording" : "no data"}`);
  lines.push(`GNSS: ${inSpans(manifest.gnss.spans) ? "positions" : "no data"}`);
  lines.push(`AWS camera: ${inSpans(manifest.camera.spans) ? "photos" : "no photos"}`);
  lines.push(`Pole camera: ${inSpans(manifest.pole.spans) ? "photos" : "no photos"}`);
  for (const ev of manifest.events || []) if (Math.abs((ev.t + ev.end) / 2 - t) < 3 * day) lines.unshift(`${ev.label}: ${fmtDate(ev.t)}`);
  const im = state.imagery;
  const hidden = (key, v) => (im && !im.shown[key].has(v[0]) ? ", filtered out" : "");
  const ls = near(manifest.landsat, (v) => v[0]);
  if (ls) lines.push(`Nearest Landsat: ${fmtDate(ls[0])} (${Math.round(Math.abs(ls[0] - t) / day)} d)${hidden("landsat", ls)}`);
  const wv = near(manifest.worldview, (v) => v[0]);
  if (wv) lines.push(`Nearest Worldview: ${fmtDate(wv[0])} (${Math.round(Math.abs(wv[0] - t) / day)} d)${hidden("worldview", wv)}`);
  if (im && im.count < im.total) lines.push(`Imagery filters: ${im.count.toLocaleString()} of ${im.total.toLocaleString()} scenes listed (grey = hidden)`);
  const dm = state.dem, dt = near(manifest.dem, (v) => v);
  if (dt != null) lines.push(`Nearest DEM: ${fmtDate(dt)} (${Math.round(Math.abs(dt - t) / day)} d)${dm && !dm.shown.has(dt) ? ", filtered out" : ""}`);
  if (dm && dm.count < dm.total) lines.push(`DEM filters: ${dm.count} of ${dm.total} strips listed (grey = hidden)`);
  return lines.flatMap((l) => [l, el("br")]).slice(0, -1);
}

function placeCursor() {
  if (!tl.cursor || state.time == null) return;
  const inside = state.time >= tl.x0 && state.time <= tl.x1;
  tl.cursor.setAttribute("visibility", inside ? "visible" : "hidden");
  if (inside) tl.cursor.setAttribute("transform", `translate(${tl.x(state.time)},0)`);
}

/* ---------- start ---------- */
async function start() {
  initTheme();
  manifest = await loadJSON("data/manifest.json");
  for (const b of document.querySelectorAll(".tabs button")) b.addEventListener("click", () => showTab(b.dataset.tab));
  for (const b of document.querySelectorAll("#span button")) {
    b.addEventListener("click", () => setView(...presetBounds(b.dataset.span), b.dataset.span));
  }
  $("tl-zoom-in").addEventListener("click", () => zoomButton(0.5));
  $("tl-zoom-out").addEventListener("click", () => zoomButton(2));
  initTimelineInput();
  hashPart("timeline", () => {
    if (tl.span === "project") return {};
    if (tl.span) return { tl: tl.span };
    return { tl: `${isoMinute(tl.x0)},${isoMinute(tl.x1)}` };
  });
  const view = (state.params.get("tl") || "").split(",");
  if (view[0] === "all") setView(...presetBounds("all"), "all");
  else if (view.length === 2 && parseIso(view[0]) != null && parseIso(view[1]) != null) setView(parseIso(view[0]), parseIso(view[1]));
  else setView(...presetBounds("project"), "project");
  initPlaybar();
  $("share").addEventListener("click", async () => {
    saveHash();
    await new Promise((r) => setTimeout(r, 300));
    try { await navigator.clipboard.writeText(location.href); toast("Link copied: it opens this tab at this time"); }
    catch { prompt("Copy this link:", location.href); }
  });
  onTime(placeCursor);
  bus.addEventListener("theme", scheduleDraw);
  bus.addEventListener("imagery-filter", scheduleDraw);
  bus.addEventListener("dem-filter", scheduleDraw);
  new ResizeObserver(scheduleDraw).observe($("timeline"));

  const p = state.params;
  setTime(parseIso(p.get("t") || "") ?? manifest.aws.range[1], "init");
  await showTab(p.get("tab") || "all");
}

start().catch((err) => {
  console.error(err);
  document.querySelector("main").prepend(el("p", { class: "hint" }, `The site failed to start: ${err.message}`));
});
