// A time-series panel: one chart per variable group from one or more datasets (the weather station and the
// GNSS), on one shared time axis: the charts zoom, pan and follow the cursor together. Y-axis limits per chart,
// and CSV downloads of any variables over any time range.
import {
  $, csvCell, css, el, fileStamp, fmtDate, fmtTime, hashPart, human, isoMinute, loadJSON, nearest, onTheme, onTime,
  openDialog, parseIso, saveBlob, saveHash, seriesColor, setTime, state, toast, withAlpha,
} from "./util.js";

const dash = () => document.body.classList.contains("dash");
const chartHeight = () => (dash() ? 110 : 160); // the default; each chart's handle can change it
const MIN_H = 70, MAX_H = 900, KEY_STEP = 20;
const WINDOW = 30 * 86400; // the all-panels view opens on a month around the selected time
const sameZoom = (a, b) => a === b || (a != null && b != null && Math.abs(a[0] - b[0]) < 1 && Math.abs(a[1] - b[1]) < 1);
const fmtLimit = (v) => (Number.isFinite(v) ? String(+v.toPrecision(3)) : "");

/**
 * A chart panel. Its elements are named `${cfg.id}-…` (charts, group-list, range, robust, reset, back, back-dash,
 * download).
 *
 * cfg: id; keys (the URL-hash names for g, x, robust, ylim, h); sources, each {id, label, url, sections ([title,
 * [group ids]] for the list), steps (record interval per table, for data without `step`), decimals(key) (legend
 * decimals, else the variable's own), bandNote(group) (the note under charts with min to max shading),
 * download {prefix, header(table, sourceData), times: [[column, (t) => text]], files: {key: label} or (downloads) => {key: label}}}.
 *
 * A source with `context: true` (a long model record, say) does not widen "All", which stays the span of the
 * other sources; a "Since <year>" button shows everything.
 *
 * Each source's data file holds {tables: {name: {title, time, columns, step?, gap?}}, variables, groups, range,
 * downloads}; a table's `step` is its record interval and `gap` the longest gap a line is drawn across (seconds).
 * Here the tables are keyed "<source>.<table>"; group ids must be unique across sources. A series may name
 * another `table`, of its own dataset or, as "<source>.<table>", of another: the chart then plots a join of the
 * tables on time. Series options: color (palette index), ink (drawn in the ink colour), points / pointSize (dots
 * only), width (line width), gap (seconds: break the line only where records are further apart than this; nulls
 * from the join are bridged), near (seconds: the legend shows the nearest value within this, for sparse series
 * such as daily values on a 5 min chart).
 */
export function chartPanel(cfg) {
  let data; // {tables, groups, range (what "All" shows), span (everything), sources}: every source merged
  let events = [];
  const selected = new Set();
  let charts = []; // {u, group}
  const groupOf = new WeakMap(); // uPlot instance -> its variable group
  let zoom = null; // [min, max] seconds, or null for everything
  const zoomHistory = []; // earlier zoom windows, newest last, for "Previous zoom"
  const ylims = new Map(); // group id -> [bottom, top], either null for automatic
  const heights = new Map(); // group id -> plot height (px) set with the chart's resize handle
  const yControls = new WeakMap(); // uPlot instance -> its y-axis inputs
  let robust = true;
  let syncing = false;
  let renderedDash = null; // which layout the charts were drawn for
  const byId = (name) => $(`${cfg.id}-${name}`);
  const K = cfg.keys;
  const srcOf = (tk) => data.sources[data.tables[tk].src];
  const varOf = (tk, key) => srcOf(tk).data.variables[key];
  const stepOf = (tk) => { const t = data.tables[tk]; return t?.step ?? data.sources[t?.src]?.steps?.[t.name] ?? 3600; };
  const colorOf = (s, i) => seriesColor(s.color ?? i);
  const fullRange = () => ({ min: data.range[0], max: data.range[1] });

  function merge(loaded) {
    const out = { tables: {}, groups: [], range: [Infinity, -Infinity], span: [Infinity, -Infinity], sources: {} };
    const widen = (r, [a, b]) => [Math.min(r[0], a), Math.max(r[1], b)];
    cfg.sources.forEach((src, i) => {
      const d = loaded[i];
      out.sources[src.id] = { ...src, data: d };
      for (const [name, t] of Object.entries(d.tables)) out.tables[`${src.id}.${name}`] = { ...t, src: src.id, name };
      out.span = widen(out.span, d.range);
      if (!src.context) out.range = widen(out.range, d.range);
    });
    // groups second, so a series can use a table of any dataset
    cfg.sources.forEach((src, i) => {
      for (const g0 of loaded[i].groups) {
        if (out.groups.some((x) => x.id === g0.id)) console.warn(`chart id ${g0.id} is used twice`);
        const base = `${src.id}.${g0.table}`;
        const series = g0.series.map((x) => ({ ...x, _table: !x.table ? base : x.table.includes(".") ? x.table : `${src.id}.${x.table}` }));
        const missing = series.find((x) => !out.tables[x._table]);
        if (missing) { console.warn(`chart ${g0.id}: no table ${missing._table}`); continue; }
        const others = [...new Set(series.map((x) => x._table))].filter((t) => t !== base);
        out.groups.push({ ...g0, src: src.id, series, table: others.length ? join(out, [base, ...others], series) : base });
      }
    });
    if (!Number.isFinite(out.range[0])) out.range = out.span;
    return out;
  }

  /** A table on the times of several tables of one dataset, holding the series' columns (null where a table has no record). */
  function join(out, keys, series) {
    const key = keys.join("+");
    let t = out.tables[key];
    if (!t) {
      const time = [...new Set(keys.flatMap((k) => out.tables[k].time))].sort((a, b) => a - b);
      const first = out.tables[keys[0]];
      const step = first.step ?? out.sources[first.src].steps?.[first.name]; // the join keeps its first table's interval
      t = out.tables[key] = { ...first, name: key, step, time, columns: {}, virtual: true, index: new Map(time.map((x, i) => [x, i])) };
    }
    for (const x of series) {
      for (const k of [x.key, ...(x.band || [])]) {
        if (t.columns[k]) continue;
        const from = out.tables[x._table], col = new Array(t.time.length).fill(null);
        from.time.forEach((tt, i) => { col[t.index.get(tt)] = from.columns[k][i]; });
        t.columns[k] = col;
      }
    }
    return key;
  }

  async function init(root, manifest) {
    events = manifest?.events || [];
    data = merge(await Promise.all(cfg.sources.map((s) => loadJSON(s.url))));
    const p = state.params;
    const fromHash = (p.get(K.g) || "").split(",").filter((g) => data.groups.some((x) => x.id === g));
    for (const g of fromHash.length ? fromHash : data.groups.filter((g) => g.default).map((g) => g.id)) selected.add(g);
    if (p.get(K.x)) {
      const [a, b] = p.get(K.x).split(",").map(parseIso);
      if (a && b && b > a) zoom = [a, b];
    }
    robust = p.get(K.robust) !== "0";
    byId("robust").checked = robust;
    for (const part of (p.get(K.ylim) || "").split(",")) {
      const [id, a, b] = part.split(":");
      const num = (s) => (s === "" || s == null ? null : Number(s));
      const lim = [num(a), num(b)];
      if (!data.groups.some((g) => g.id === id) || lim.some((v) => v != null && !Number.isFinite(v))) continue;
      if (lim.some((v) => v != null) && !(lim[0] != null && lim[1] != null && lim[1] <= lim[0])) ylims.set(id, lim);
    }
    for (const part of (p.get(K.h) || "").split(",")) {
      const [id, v] = part.split(":"), h = Math.round(Number(v));
      if (data.groups.some((g) => g.id === id) && h >= MIN_H && h <= MAX_H) heights.set(id, h);
    }

    buildGroupList();
    buildRanges();
    byId("robust").addEventListener("change", (e) => { robust = e.target.checked; refitY(); saveHash(); });
    byId("reset").addEventListener("click", () => setZoom(null));
    for (const id of ["back", "back-dash"]) byId(id).addEventListener("click", back);
    updateBack();
    byId("download").addEventListener("click", downloadDialog);
    onTime((t) => {
      follow(t);
      for (const { u } of charts) { u.redraw(false, false); if (u.cursor.idx == null) legendAtSelected(u); }
    });
    onTheme(render);
    hashPart(cfg.id, () => ({
      [K.g]: [...selected].join(","),
      [K.x]: zoom ? `${isoMinute(zoom[0])},${isoMinute(zoom[1])}` : "",
      [K.robust]: robust ? "" : "0",
      [K.ylim]: [...ylims].map(([id, [a, b]]) => `${id}:${a ?? ""}:${b ?? ""}`).join(","),
      [K.h]: [...heights].map(([id, h]) => `${id}:${h}`).join(","),
    }));
    new ResizeObserver(() => resize()).observe(byId("charts"));
    return { show };
  }

  function show() {
    if (dash() && !zoom && state.time != null) zoom = clampRange([state.time - WINDOW / 2, state.time + WINDOW / 2]);
    if (renderedDash !== dash()) render(); else resize();
  }

  function clampRange([a, b]) {
    const [t0, t1] = data.span, w = b - a;
    if (a < t0) { a = t0; b = Math.min(t1, t0 + w); }
    if (b > t1) { b = t1; a = Math.max(t0, t1 - w); }
    return [a, b];
  }

  // While zoomed, keep the selected time in view: if it leaves the window, slide the window to it.
  function follow(t) {
    if (!zoom || t == null || (t >= zoom[0] && t <= zoom[1])) return;
    const w = zoom[1] - zoom[0];
    const start = t > zoom[1] ? t - 0.2 * w : t - 0.8 * w; // leave room ahead in the direction of travel
    const next = clampRange([start, start + w]);
    if (!sameZoom(next, zoom)) setZoom(next, false); // sliding along is not a new zoom
  }

  /* ---------- zoom history ---------- */
  function remember(prev, next) {
    if (sameZoom(prev, next) || (zoomHistory.length && sameZoom(zoomHistory[zoomHistory.length - 1], prev))) return;
    zoomHistory.push(prev);
    if (zoomHistory.length > 50) zoomHistory.shift();
    updateBack();
  }

  function back() {
    if (zoomHistory.length) setZoom(zoomHistory.pop(), false);
    updateBack();
  }

  function updateBack() {
    const prev = zoomHistory[zoomHistory.length - 1];
    const tip = !zoomHistory.length ? "No earlier zoom to go back to"
      : `Back to ${prev ? `${fmtTime(prev[0])} – ${fmtTime(prev[1])}` : "all the data"}`;
    for (const id of ["back", "back-dash"]) {
      const b = byId(id);
      if (b) { b.disabled = !zoomHistory.length; b.title = tip; }
    }
  }

  /* ---------- controls ---------- */
  function buildGroupList() {
    const host = byId("group-list");
    host.replaceChildren();
    for (const src of cfg.sources) {
      if (cfg.sources.length > 1) host.append(el("div", { class: "group-source" }, src.label));
      for (const [title, ids] of src.sections) {
        host.append(el("div", { class: "group-section" }, title));
        for (const id of ids) {
          const g = data.groups.find((x) => x.id === id && x.src === src.id);
          if (!g) continue;
          const box = el("input", { type: "checkbox", checked: selected.has(id) });
          box.addEventListener("change", () => { box.checked ? selected.add(id) : selected.delete(id); render(); saveHash(); });
          host.append(el("label", {}, box, g.title.replace(/ \(.*\)$/, "")));
        }
      }
    }
  }

  /** The range buttons: all, each summer and winter, the last 30 days, and everything when a source reaches further back. */
  function seasons() {
    const [t0, t1] = data.range;
    const clamp = ([a, b]) => [Math.max(a, t0), Math.min(b, t1)];
    const out = [["All", null]];
    const y0 = new Date(t0 * 1000).getUTCFullYear(), y1 = new Date(t1 * 1000).getUTCFullYear();
    for (let y = y0; y <= y1; y++) {
      const summer = [Date.UTC(y, 10, 1) / 1000, Date.UTC(y + 1, 3, 1) / 1000];
      const winter = [Date.UTC(y, 3, 1) / 1000, Date.UTC(y, 10, 1) / 1000];
      if (winter[1] > t0 && winter[0] < t1) out.push([`Winter ${y}`, clamp(winter)]);
      if (summer[1] > t0 && summer[0] < t1) out.push([`Summer ${y}–${String(y + 1).slice(2)}`, clamp(summer)]);
    }
    out.push(["Last 30 days", clamp([t1 - 30 * 86400, t1])]);
    if (data.span[0] < t0 - 365 * 86400) out.push([`Since ${new Date(data.span[0] * 1000).getUTCFullYear()}`, data.span]);
    return out;
  }

  function buildRanges() {
    const host = byId("range");
    host.replaceChildren();
    for (const [label, range] of seasons()) {
      host.append(el("button", { type: "button", onclick: () => setZoom(range) }, label));
    }
  }

  function setZoom(range, record = true) {
    if (record) remember(zoom, range);
    zoom = range;
    syncing = true;
    for (const { u } of charts) u.setScale("x", range ? { min: range[0], max: range[1] } : fullRange());
    syncing = false;
    saveHash();
  }

  /* ---------- charts ---------- */
  function render() {
    const host = byId("charts");
    charts.forEach(({ u }) => u.destroy());
    charts = [];
    host.replaceChildren();
    const width = Math.max(320, host.clientWidth - (dash() ? 4 : 26));
    renderedDash = dash();
    syncing = true; // a new chart's first setScale would otherwise reset the shared zoom
    let lastSrc = null;
    for (const g of data.groups) {
      if (!selected.has(g.id)) continue;
      if (cfg.sources.length > 1 && g.src !== lastSrc) host.append(el("h3", { class: "chart-source" }, data.sources[g.src].label));
      lastSrc = g.src;
      const yc = yLimitControls(g);
      const card = el("div", { class: "chart-card" },
        el("header", {}, el("h2", {}, g.title), el("span", { class: "unit" }, g.unit ? `(${g.unit})` : ""), yc.btn), yc.row);
      const src = data.sources[g.src];
      if (g.series.some((s) => s.band) && src.bandNote) card.append(el("p", { class: "note" }, src.bandNote(g)));
      if (g.note) card.append(el("p", { class: "note" }, g.note));
      host.append(card);
      const u = lineChart(g, card, width);
      card.append(resizeHandle(g, u));
      yc.u = u;
      yControls.set(u, yc);
      showY(u);
      charts.push({ u, group: g });
    }
    // every chart shows the same window, whatever span its own data cover
    const r = zoom ? { min: zoom[0], max: zoom[1] } : fullRange();
    for (const { u } of charts) u.setScale("x", r);
    syncing = false;
    charts.forEach(({ u }) => legendAtSelected(u));
    if (!charts.length) host.append(el("p", { class: "hint" }, "Pick variables on the left to plot them."));
  }

  /**
   * The bar under a chart: drag it (or focus it and press up / down) to change the chart's height; double-click it
   * for the default height. Heights are kept in the shared link.
   */
  function resizeHandle(g, u) {
    const bar = el("div", {
      class: "chart-resize", role: "separator", tabindex: "0", "aria-orientation": "horizontal",
      "aria-label": `Height of the ${g.title} chart`, "aria-valuemin": MIN_H, "aria-valuemax": MAX_H, "aria-valuenow": u.height,
      title: "Drag to change the chart's height (double-click for the default)",
    });
    const apply = (px, save) => {
      const height = Math.round(Math.min(MAX_H, Math.max(MIN_H, px)));
      if (height !== u.height) u.setSize({ width: u.width, height });
      bar.setAttribute("aria-valuenow", height);
      if (save) {
        if (height === chartHeight()) heights.delete(g.id); else heights.set(g.id, height);
        saveHash();
      }
    };
    let drag = null, frame = 0;
    bar.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      bar.setPointerCapture(e.pointerId);
      drag = { y: e.clientY, h: u.height, want: u.height };
      bar.classList.add("dragging");
      document.body.classList.add("resizing-chart");
    });
    bar.addEventListener("pointermove", (e) => {
      if (!drag) return;
      drag.want = drag.h + e.clientY - drag.y;
      cancelAnimationFrame(frame); // one redraw per frame, however fast the pointer moves
      frame = requestAnimationFrame(() => apply(drag.want, false));
    });
    const end = () => {
      if (!drag) return;
      cancelAnimationFrame(frame);
      apply(drag.want, true);
      drag = null;
      bar.classList.remove("dragging");
      document.body.classList.remove("resizing-chart");
    };
    bar.addEventListener("pointerup", end);
    bar.addEventListener("pointercancel", end);
    bar.addEventListener("dblclick", () => apply(chartHeight(), true));
    bar.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      apply(u.height + (e.key === "ArrowDown" ? KEY_STEP : -KEY_STEP), true);
    });
    return bar;
  }

  function resize() {
    const host = byId("charts");
    if (!host || host.offsetParent === null) return;
    const width = Math.max(320, host.clientWidth - (dash() ? 4 : 26));
    for (const { u } of charts) if (Math.abs(u.width - width) > 2) u.setSize({ width, height: u.height });
  }

  function commonOpts(g, width, height) {
    const muted = css("--muted"), grid = css("--grid"), axis = css("--axis");
    const axisOpts = { stroke: muted, grid: { stroke: grid, width: 1 }, ticks: { stroke: axis, width: 1, size: 4 }, font: "11px system-ui, sans-serif" };
    return {
      width, height,
      tzDate: (ts) => uPlot.tzDate(new Date(ts * 1e3), "Etc/UTC"),
      cursor: {
        sync: { key: cfg.id, setSeries: false, scales: ["x", null] },
        drag: { x: true, y: false, setScale: true },
        points: { size: 7, width: 2 },
      },
      scales: { x: { time: true } },
      axes: [{ ...axisOpts }, { ...axisOpts, size: 52, label: "" }],
      legend: { live: true },
      hooks: {
        setScale: [(u, key) => {
          if (key !== "x" || syncing) return;
          const { min, max } = u.scales.x;
          const xs = u.data[0];
          // a double-click fits a chart to its own data: take that, or exactly the "All" window, as "show all".
          // (uPlot applies scale changes a moment later, so this also runs after setZoom; a wider window, such
          // as "Since 1979", stays as it is.)
          const ownFit = Math.abs(min - xs[0]) < 1 && Math.abs(max - xs[xs.length - 1]) < 1;
          const isAll = Math.abs(min - data.range[0]) < 1 && Math.abs(max - data.range[1]) < 1;
          const next = ownFit || isAll ? null : [min, max];
          remember(zoom, next); // a drag or double-click on a chart
          zoom = next;
          syncing = true;
          const r = next ? { min, max } : fullRange();
          for (const c of charts) if (c.u !== u || !next) c.u.setScale("x", r);
          syncing = false;
          saveHash();
        }],
        draw: [drawEvents, drawSelectedTime, drawNoData],
        ready: [(u) => clickToSetTime(u)],
        // when the pointer leaves the charts, the legend goes back to the selected time
        setCursor: [(u) => { if (u.cursor.idx == null) legendAtSelected(u); }],
      },
    };
  }

  /**
   * Break a line where its records are further apart in time than the table allows. Nulls alone do not break it
   * (in a joined table they only mark the other table's times).
   */
  const timeGaps = (maxGap) => (u, sidx, i0, i1) => {
    const xs = u.data[0], ys = u.data[sidx], out = [];
    let prev = -1;
    for (let i = i0; i <= i1; i++) {
      if (ys[i] == null) continue;
      if (prev >= 0 && xs[i] - xs[prev] > maxGap) out.push([u.valToPos(xs[prev], "x", true), u.valToPos(xs[i], "x", true)]);
      prev = i;
    }
    return out;
  };

  /** The series' value nearest record idx within maxDt seconds (for a sparse series in a joined table). */
  function nearValue(u, si, idx, maxDt) {
    const xs = u.data[0], ys = u.data[si], t = xs[idx];
    for (let d = 0; ; d++) {
      const a = idx - d, b = idx + d;
      const okA = a >= 0 && t - xs[a] <= maxDt, okB = b < xs.length && xs[b] - t <= maxDt;
      if (!okA && !okB) return null;
      if (okA && ys[a] != null) return ys[a];
      if (okB && ys[b] != null) return ys[b];
    }
  }

  function lineChart(g, card, width) {
    const table = data.tables[g.table];
    const cols = table.columns;
    const src = data.sources[g.src];
    const series = [{ label: "Time (UTC)", value: (u, v) => (v == null ? "–" : fmtTime(v)) }];
    const arrays = [table.time];
    g.series.forEach((s, i) => {
      const color = s.ink ? css("--ink") : colorOf(s, i);
      const dec = src.decimals?.(s.key) ?? varOf(s._table, s.key)?.decimals ?? 2;
      arrays.push(cols[s.key]);
      // points: plain dots only (pointSize, default 2.5 px; no outline, so dense dots don't cover each other);
      // dots: a line with a dot at each record
      const style = s.points ?? g.points
        ? { width: 0, paths: () => null, fill: color, points: { show: true, size: s.pointSize ?? g.pointSize ?? 2.5, fill: color, stroke: color, width: 0 } } // fill: the legend swatch
        : g.dots
          ? { width: s.width ?? 1.25, points: { show: true, size: 4, fill: color, stroke: color, width: 0 } }
          : { width: s.width ?? 1.25, points: { show: false } };
      const gap = s.gap ?? table.gap;
      const fmt = (v) => (v == null ? "–" : `${v.toFixed(dec)}${g.unit ? ` ${g.unit}` : ""}`);
      // in a joined table every series has nulls at the other tables' times: show its nearest record instead
      const near = s.near ?? (table.virtual ? table.step ?? 0 : 0);
      series.push({
        label: s.label, stroke: color, spanGaps: false, ...style,
        ...(gap ? { gaps: timeGaps(gap) } : {}),
        value: (u, v, si, idx) => fmt(v == null && near && idx != null ? nearValue(u, si, idx, near) : v),
      });
    });
    const opts = commonOpts(g, width, heights.get(g.id) ?? chartHeight());
    opts.series = series;
    opts.scales.y = { range: (u, lo, hi) => yRange(u, g, lo, hi) };
    opts.hooks.drawClear = [(u) => drawBands(u, g)];
    opts.hooks.setScale.push((u, key) => { if (key === "y") showY(u); });
    const u = new uPlot(opts, arrays, card);
    groupOf.set(u, g);
    return u;
  }

  /* ---------- the selected time in each chart ---------- */
  /** Index of the record at the selected time, or null if there is none within 1.5 records of it. */
  function selectedIdx(u) {
    const t = state.time, xs = u.data[0], g = groupOf.get(u);
    if (t == null || !xs.length || !g) return null;
    const i = nearest(xs, t);
    return Math.abs(xs[i] - t) <= 1.5 * stepOf(g.table) ? i : null;
  }

  function legendAtSelected(u) {
    u.setLegend({ idx: selectedIdx(u) }, false);
  }

  /** Re-run the charts' scales (all, or one), so their y-axes are fitted again for the current window. */
  function refitY(only) {
    syncing = true;
    for (const { u } of charts) if (!only || u === only) u.setScale("x", { min: u.scales.x.min, max: u.scales.x.max });
    syncing = false;
  }

  /* ---------- y-axis limits ---------- */
  /** The "Y axis" button for a chart's header and the row of inputs it opens. */
  function yLimitControls(g) {
    const lim = ylims.get(g.id);
    const input = (v, what) => el("input", { type: "number", step: "any", value: v ?? "", "aria-label": `${g.title}: ${what} of the y-axis` });
    const lo = input(lim?.[0], "bottom"), hi = input(lim?.[1], "top");
    const auto = el("button", { type: "button", class: "btn small" }, "Auto");
    const row = el("div", { class: "ylim", hidden: !lim },
      "Y axis from", lo, "to", hi, g.unit ? el("span", {}, g.unit) : "", auto,
      el("span", { class: "muted" }, "Leave a box empty to fit that end to the data."));
    const btn = el("button", { type: "button", class: "btn small ylim-btn", "aria-expanded": String(!!lim), title: "Set this chart's y-axis limits" }, "Y axis");
    const yc = { btn, row, lo, hi, u: null };
    btn.addEventListener("click", () => {
      row.hidden = !row.hidden;
      btn.setAttribute("aria-expanded", String(!row.hidden));
      if (!row.hidden) lo.focus();
    });
    const apply = () => {
      const a = lo.value === "" ? null : Number(lo.value), b = hi.value === "" ? null : Number(hi.value);
      const bad = a != null && b != null && !(b > a);
      lo.classList.toggle("bad", bad);
      hi.classList.toggle("bad", bad);
      if (bad) { toast("The top of the y-axis must be above the bottom."); return; }
      if (a == null && b == null) ylims.delete(g.id); else ylims.set(g.id, [a, b]);
      btn.classList.toggle("on", ylims.has(g.id));
      refitY(yc.u);
      saveHash();
    };
    lo.addEventListener("change", apply);
    hi.addEventListener("change", apply);
    auto.addEventListener("click", () => { lo.value = ""; hi.value = ""; apply(); });
    btn.classList.toggle("on", !!lim);
    return yc;
  }

  /** Show the current limits as the inputs' placeholders, so an empty box says where that end is. */
  function showY(u) {
    const yc = yControls.get(u);
    if (!yc) return;
    yc.lo.placeholder = fmtLimit(u.scales.y.min);
    yc.hi.placeholder = fmtLimit(u.scales.y.max);
  }

  function yRange(u, g, lo, hi) {
    const [a0, b0] = autoRange(u, g, lo, hi);
    const lim = ylims.get(g.id);
    if (!lim) return [a0, b0];
    let a = lim[0] ?? a0, b = lim[1] ?? b0;
    if (!(b > a)) { // one end set beyond the data's other end
      if (lim[0] == null) a = b - Math.max(1, Math.abs(b) * 0.1);
      else b = a + Math.max(1, Math.abs(a) * 0.1);
    }
    return [a, b];
  }

  function autoRange(u, g, lo, hi) {
    if (g.range) return g.range;
    const [i0, i1] = visibleIdx(u);
    const cols = data.tables[g.table].columns;
    if (robust) {
      const keys = g.series.flatMap((s) => [s.key, ...(s.band || [])]);
      const vals = [];
      for (const k of keys) { const a = cols[k]; for (let i = i0; i <= i1; i++) if (a[i] != null) vals.push(a[i]); }
      if (vals.length > 20) {
        const sorted = Float64Array.from(vals).sort();
        lo = sorted[Math.floor(sorted.length * 0.001)];
        hi = sorted[Math.ceil(sorted.length * 0.999) - 1];
      } else if (vals.length) { lo = Math.min(...vals); hi = Math.max(...vals); }
    } else {
      // uPlot's own min/max only covers the plotted lines; widen to the bands
      for (const s of g.series) for (const k of s.band || []) {
        const a = cols[k];
        for (let i = i0; i <= i1; i++) if (a[i] != null) { if (a[i] < lo) lo = a[i]; if (a[i] > hi) hi = a[i]; }
      }
    }
    if (lo == null || hi == null || !Number.isFinite(lo)) return [0, 1];
    if (lo === hi) { lo -= 1; hi += 1; }
    return uPlot.rangeNum(lo, hi, 0.08, true);
  }

  // While uPlot fits the y-axis after a zoom, u.scales.x still holds the previous window, but
  // series[0].idxs already holds the new one; so y-ranges must use idxs.
  function visibleIdx(u) {
    const idxs = u.series[0].idxs;
    if (idxs && Number.isInteger(idxs[0]) && Number.isInteger(idxs[1]) && idxs[1] >= idxs[0]) return [idxs[0], idxs[1]];
    const xs = u.data[0];
    const min = u.scales.x.min ?? xs[0], max = u.scales.x.max ?? xs[xs.length - 1];
    let i0 = 0, i1 = xs.length - 1;
    while (i0 < i1 && xs[i0] < min) i0++;
    while (i1 > i0 && xs[i1] > max) i1--;
    return [i0, i1];
  }

  function drawBands(u, g) {
    const cols = data.tables[g.table].columns;
    const xs = u.data[0];
    const [i0, i1] = visibleIdx(u);
    const maxGap = 2.5 * stepOf(g.table);
    const ctx = u.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(u.bbox.left, u.bbox.top, u.bbox.width, u.bbox.height);
    ctx.clip();
    g.series.forEach((s, si) => {
      if (!s.band || !u.series[si + 1].show) return;
      const lo = cols[s.band[0]], hi = cols[s.band[1]];
      ctx.fillStyle = withAlpha(colorOf(s, si), 0.2);
      let run = [];
      const flush = () => {
        if (run.length > 1) {
          ctx.beginPath();
          run.forEach((i, k) => { const x = u.valToPos(xs[i], "x", true), y = u.valToPos(hi[i], "y", true); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
          for (let k = run.length - 1; k >= 0; k--) ctx.lineTo(u.valToPos(xs[run[k]], "x", true), u.valToPos(lo[run[k]], "y", true));
          ctx.closePath();
          ctx.fill();
        }
        run = [];
      };
      for (let i = Math.max(0, i0 - 1); i <= Math.min(xs.length - 1, i1 + 1); i++) {
        if (lo[i] == null || hi[i] == null || (run.length && xs[i] - xs[run[run.length - 1]] > maxGap)) flush();
        if (lo[i] != null && hi[i] != null) run.push(i);
      }
      flush();
    });
    ctx.restore();
  }

  // Dated events (e.g. the lake drainage): a shaded band for the day and a label at the top
  function drawEvents(u) {
    const { min, max } = u.scales.x;
    const ctx = u.ctx, dpr = devicePixelRatio;
    for (const ev of events) {
      if (ev.end < min || ev.t > max) continue;
      const x0 = u.valToPos(Math.max(ev.t, min), "x", true), x1 = u.valToPos(Math.min(ev.end, max), "x", true);
      const w = Math.max(2 * dpr, x1 - x0), xc = (x0 + x1) / 2;
      ctx.save();
      ctx.fillStyle = withAlpha(css("--s8"), 0.18);
      ctx.fillRect(xc - w / 2, u.bbox.top, w, u.bbox.height);
      ctx.fillStyle = css("--s8");
      ctx.fillRect(xc - dpr / 2, u.bbox.top, dpr, u.bbox.height);
      ctx.font = `600 ${10 * dpr}px system-ui, sans-serif`;
      ctx.textAlign = "left"; // uPlot leaves its axis alignment on the context
      ctx.textBaseline = "alphabetic";
      const text = ev.label, tw = ctx.measureText(text).width;
      // left of the band (the time cursor often sits on the band itself), unless that runs off the chart
      const left = xc - w / 2 - 6 * dpr - tw >= u.bbox.left;
      const tx = left ? xc - w / 2 - 6 * dpr - tw : xc + w / 2 + 6 * dpr, ty = u.bbox.top + 11 * dpr;
      ctx.fillStyle = css("--surface");
      ctx.globalAlpha = 0.85;
      ctx.fillRect(tx - 2 * dpr, ty - 9 * dpr, tw + 4 * dpr, 12 * dpr);
      ctx.globalAlpha = 1;
      ctx.fillStyle = css("--ink-2");
      ctx.fillText(text, tx, ty);
      ctx.restore();
    }
  }

  // A chart whose data lie wholly outside the window says so, and where its data are
  function drawNoData(u) {
    const g = groupOf.get(u), xs = u.data[0];
    if (!g || !xs.length) return;
    const { min, max } = u.scales.x;
    if (xs[0] <= max && xs[xs.length - 1] >= min) return;
    const ctx = u.ctx, dpr = devicePixelRatio;
    ctx.save();
    ctx.font = `${12 * dpr}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = css("--muted");
    ctx.fillText(`No ${data.sources[g.src].label} data in this window (data ${fmtDate(xs[0])} to ${fmtDate(xs[xs.length - 1])})`,
      u.bbox.left + u.bbox.width / 2, u.bbox.top + u.bbox.height / 2);
    ctx.restore();
  }

  function drawSelectedTime(u) {
    const t = state.time;
    if (t == null || t < u.scales.x.min || t > u.scales.x.max) return;
    const x = Math.round(u.valToPos(t, "x", true)) + 0.5;
    const ctx = u.ctx;
    ctx.save();
    ctx.strokeStyle = css("--cursor");
    ctx.lineWidth = 1.5 * devicePixelRatio;
    ctx.beginPath();
    ctx.moveTo(x, u.bbox.top);
    ctx.lineTo(x, u.bbox.top + u.bbox.height);
    ctx.stroke();
    ctx.fillStyle = css("--cursor");
    ctx.beginPath();
    const s = 5 * devicePixelRatio;
    ctx.moveTo(x - s, u.bbox.top); ctx.lineTo(x + s, u.bbox.top); ctx.lineTo(x, u.bbox.top + s * 1.2);
    ctx.fill();
    // a marker on each line at the selected record, matching the values in the legend
    const i = selectedIdx(u);
    if (i != null) {
      const px = u.valToPos(u.data[0][i], "x", true);
      ctx.lineWidth = 2 * devicePixelRatio;
      ctx.strokeStyle = css("--surface");
      for (let k = 1; k < u.series.length; k++) {
        const v = u.data[k][i];
        if (v == null || !u.series[k].show) continue;
        const py = u.valToPos(v, "y", true);
        if (py < u.bbox.top || py > u.bbox.top + u.bbox.height) continue;
        ctx.fillStyle = u.series[k].stroke(u, k);
        ctx.beginPath();
        ctx.arc(px, py, 4 * devicePixelRatio, 0, 2 * Math.PI);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function clickToSetTime(u) {
    let down = null;
    u.over.addEventListener("mousedown", (e) => { down = [e.clientX, e.clientY]; });
    u.over.addEventListener("click", (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 3) return;
      const t = u.posToVal(e.clientX - u.over.getBoundingClientRect().left, "x");
      if (Number.isFinite(t)) setTime(t, cfg.id);
    });
  }

  /* ---------- downloads ---------- */
  function downloadDialog() {
    const tables = Object.fromEntries(Object.entries(data.tables).filter(([, t]) => !t.virtual)); // joins are for charts only
    let tableName = charts[0]?.group.series[0]._table || Object.keys(tables)[0];
    const range = zoom || data.range;
    openDialog((form, close) => {
      const varsBox = el("div", { class: "vars" });
      const from = el("input", { type: "datetime-local", value: isoMinute(range[0]) });
      // the boxes hold whole minutes: round the end up so a last record at hh:mm:ss is included
      const to = el("input", { type: "datetime-local", value: isoMinute(Math.ceil(range[1] / 60) * 60) });
      const summary = el("span", { class: "muted" });
      const fillVars = () => {
        const shown = new Set(data.groups.filter((g) => selected.has(g.id))
          .flatMap((g) => g.series.filter((s) => s._table === tableName).flatMap((s) => [s.key, ...(s.band || [])])));
        varsBox.replaceChildren(...Object.keys(tables[tableName].columns).map((k) => {
          const v = varOf(tableName, k);
          return el("label", {}, el("input", { type: "checkbox", value: k, checked: shown.size ? shown.has(k) : true, onchange: count }),
            `${v.label}${v.unit ? ` (${v.unit})` : ""}`);
        }));
        count();
      };
      function count() {
        const a = parseIso(from.value), b = parseIso(to.value);
        const n = tables[tableName].time.filter((t) => t >= a && t <= b).length;
        const k = varsBox.querySelectorAll("input:checked").length;
        summary.textContent = `${n.toLocaleString()} rows × ${k} variables`;
      }
      from.addEventListener("change", count);
      to.addEventListener("change", count);
      const tablePick = el("select", { "aria-label": "Table" }, ...cfg.sources.map((src) => el("optgroup", { label: src.label },
        ...Object.entries(tables).filter(([, t]) => t.src === src.id)
          .map(([key, t]) => el("option", { value: key, selected: key === tableName }, t.title)))));
      tablePick.addEventListener("change", () => { tableName = tablePick.value; fillVars(); });
      const all = el("button", { type: "button", class: "btn", onclick: () => { varsBox.querySelectorAll("input").forEach((i) => { i.checked = true; }); count(); } }, "All");
      const none = el("button", { type: "button", class: "btn", onclick: () => { varsBox.querySelectorAll("input").forEach((i) => { i.checked = false; }); count(); } }, "None");
      const go = el("button", { type: "button", class: "btn primary" }, "Download CSV");
      go.addEventListener("click", () => {
        const keys = [...varsBox.querySelectorAll("input:checked")].map((i) => i.value);
        const a = parseIso(from.value), b = parseIso(to.value);
        if (!keys.length || !(b > a)) return;
        const t = tables[tableName], dl = srcOf(tableName).download;
        const head = [...dl.times.map(([name]) => name), ...keys.map((k) => {
          const v = varOf(tableName, k), name = v.name ?? k;
          return v.unit ? `${name} [${v.unit}]` : name;
        })];
        const lines = [head.map(csvCell).join(",")];
        for (let i = 0; i < t.time.length; i++) {
          if (t.time[i] < a || t.time[i] > b) continue;
          lines.push([...dl.times.map(([, fmt]) => fmt(t.time[i])), ...keys.map((k) => csvCell(t.columns[k][i]))].join(","));
        }
        saveBlob(new Blob([dl.header(t, data.sources[t.src].data), "\n", lines.join("\n"), "\n"], { type: "text/csv" }), `${dl.prefix}_${t.name}_${fileStamp(a)}_${fileStamp(b)}.csv`);
        close();
      });
      const files = cfg.sources.flatMap((src) => {
        const d = data.sources[src.id].data.downloads || {};
        const files = typeof src.download.files === "function" ? src.download.files(d) : src.download.files;
        const links = Object.entries(files).filter(([k]) => d[k])
          .map(([k, label]) => el("a", { href: d[k].path, download: "" }, label, el("span", { class: "size" }, human(d[k].bytes))));
        return links.length ? [el("h3", {}, cfg.sources.length > 1 ? `${src.label}: complete files` : "Complete files"), ...links] : [];
      });
      form.append(
        el("h2", {}, cfg.downloadTitle),
        el("label", { class: "field" }, "Table", tablePick),
        el("div", { class: "row" }, el("label", { class: "field" }, "From (UTC)", from), el("label", { class: "field" }, "To (UTC)", to)),
        el("div", { class: "field" }, el("div", { class: "row" }, "Variables", el("span", { class: "spacer" }), all, none), varsBox),
        el("div", { class: "actions" }, summary, el("button", { type: "button", class: "btn", onclick: close }, "Cancel"), go),
        el("div", { class: "downloads" }, ...files),
      );
      fillVars();
    });
  }

  return { init, chartList: () => charts.map(({ u, group }) => ({ u, id: group.id })) };
}
