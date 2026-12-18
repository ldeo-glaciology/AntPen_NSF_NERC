// Cameras panel: the AWS camera (every 6 hours) and the pole camera (every hour), one or both side by side, each
// showing its photo nearest the selected time. Filters, a slider and playback over the cameras shown, and ZIP
// downloads.
import {
  $, el, fileStamp, fmtTime, hashPart, human, isoDate, loadJSON, nearest, onTime, openDialog, parseIso,
  saveHash, saveUrl, setTime, state, zipFiles,
} from "./util.js";

const CAMS = {
  aws: { label: "AWS camera", short: "AWS", base: "data/camera", file: "flask1_aws_camera" },
  pole: { label: "Pole camera", short: "Pole", base: "data/pole_camera", file: "flask1_pole_camera" },
};
const SHOW = { aws: ["aws"], pole: ["pole"], both: ["aws", "pole"] };
const HOURS = [1, 7, 13, 19]; // the AWS camera's photo times, which the pole camera also takes
let shown = "both";
// Every photo is shown by default, so stepping "Camera photo" moves one photo at a time. The filters (photo
// times, night photos) also apply to stepping and playback, so those skip what is hidden here.
let hours = new Set(HOURS), otherHours = true, hideIR = false;
const cams = {}; // id -> {index, frames, list, cur, view}
let steps = []; // the times of the photos shown, for the slider
let aws = null, events = [], loaded = null;

const hourOf = (t) => Math.round((t % 86400) / 3600) % 24; // 12:59:59 counts as 13:00
const url = (id, kind, f) => `${CAMS[id].base}/${kind}/${f.k}.${kind === "full" ? "jpg" : "webp"}`;
// the pole camera's originals are not on the site: its downloads are web size
const hasOriginals = (id) => cams[id]?.index.originals !== false;
const keep = (f) => (HOURS.includes(hourOf(f.t)) ? hours.has(hourOf(f.t)) : otherHours) && !(hideIR && f.ir);
const active = () => SHOW[shown];

function readHash() {
  const p = state.params;
  if (SHOW[p.get("cams")]) shown = p.get("cams");
  if (p.get("ch")) {
    const h = p.get("ch").split(",").map(Number).filter((v) => HOURS.includes(v));
    if (h.length) hours = new Set(h);
  }
  otherHours = p.get("oh") !== "0";
  hideIR = p.get("hideir") === "1";
}

/** Both cameras' photo lists (also for stepping before the panel has opened). */
function load() {
  loaded ||= (readHash(), Promise.all(Object.keys(CAMS).map(async (id) => {
    const index = await loadJSON(`${CAMS[id].base}/index.json`);
    cams[id] = { index, frames: index.frames, list: [], cur: 0, view: null };
  })));
  return loaded;
}

/** The next (dir 1) or previous (dir -1) photo time after t, among the photos the cameras shown and the filters keep. */
export async function stepPhoto(t, dir) {
  await load();
  const next = active().map((id) => {
    const fr = cams[id].frames;
    return dir > 0 ? fr.find((f) => f.t > t + 1 && keep(f))?.t : fr.findLast((f) => f.t < t - 1 && keep(f))?.t;
  }).filter((x) => x != null);
  if (!next.length) return null;
  return dir > 0 ? Math.min(...next) : Math.max(...next);
}

export async function init(root, manifest) {
  events = manifest?.events || [];
  await load();
  $("cam-hide-ir").checked = hideIR;
  for (const b of root.querySelectorAll(".cam-pick button")) b.addEventListener("click", () => pick(b.dataset.cams));
  buildHours();
  $("cam-hide-ir").addEventListener("change", (e) => { hideIR = e.target.checked; refilter(); });
  $("cam-slider").addEventListener("input", (e) => { const t = steps[Number(e.target.value)]; if (t != null) { setTime(t, "camera"); showAll(t); } });
  $("cam-download-range").addEventListener("click", rangeDialog);
  onTime((t, source) => { if (source !== "camera") showAll(t); });
  hashPart("camera", () => ({
    cams: shown === "both" ? "" : shown,
    ch: hours.size === HOURS.length ? "" : [...hours].join(","),
    oh: otherHours ? "" : "0",
    hideir: hideIR ? "1" : "",
  }));
  loadJSON("data/aws/aws.json.gz").then((d) => { aws = d; for (const id of active()) caption(id); }).catch(() => {});
  layout();
  refilter();
  return { show: () => active().forEach(strip) };
}

/* ---------- which cameras, and the filters ---------- */
function pick(name) {
  if (!SHOW[name] || name === shown) return;
  shown = name;
  layout();
  refilter();
}

/** One view (photo, caption, strip) per camera shown, side by side. */
function layout() {
  for (const b of document.querySelectorAll(".cam-pick button")) b.classList.toggle("on", b.dataset.cams === shown);
  const host = $("cam-views");
  host.classList.toggle("both", active().length > 1);
  host.replaceChildren(...active().map((id) => {
    const img = el("img", { alt: `${CAMS[id].label} photo` });
    const cap = el("figcaption");
    const stripEl = el("div", { class: "cam-strip", "aria-label": `Nearby ${CAMS[id].label} photos` });
    cams[id].view = { img, cap, strip: stripEl };
    return el("div", { class: "cam-view", "data-cam": id }, el("figure", { class: "cam-stage" }, img, cap), stripEl);
  }));
  $("cam-other-hours").hidden = !active().includes("pole");
}

function buildHours() {
  const seg = $("cam-hours");
  const toggle = (b, on) => b.classList.toggle("on", on);
  const count = () => hours.size + (otherHours ? 1 : 0);
  seg.replaceChildren(...HOURS.map((h) => {
    const b = el("button", { type: "button", class: hours.has(h) ? "on" : "", title: `Photos taken at ${String(h).padStart(2, "0")}:00 UTC (both cameras)` }, `${String(h).padStart(2, "0")}:00`);
    b.addEventListener("click", () => {
      if (hours.has(h) && count() > 1) hours.delete(h); else hours.add(h);
      toggle(b, hours.has(h));
      refilter();
    });
    return b;
  }), (() => {
    const b = el("button", { type: "button", id: "cam-other-hours", class: otherHours ? "on" : "", title: "The pole camera's photos at the other hours (it takes one every hour)" }, "Other hours");
    b.addEventListener("click", () => {
      if (!otherHours || count() > 1) otherHours = !otherHours;
      toggle(b, otherHours);
      refilter();
    });
    return b;
  })());
}

function refilter() {
  for (const c of Object.values(cams)) c.list = c.frames.filter(keep);
  steps = [...new Set(active().flatMap((id) => cams[id].list.map((f) => f.t)))].sort((a, b) => a - b);
  $("cam-slider").max = Math.max(0, steps.length - 1);
  $("cam-count").textContent = active().map((id) => `${CAMS[id].short} ${cams[id].list.length.toLocaleString()} of ${cams[id].frames.length.toLocaleString()}`).join(" · ") + " photos";
  showAll(state.time);
  saveHash();
}

/* ---------- the photos ---------- */
function showAll(t) {
  if (t == null) return;
  if (steps.length) $("cam-slider").value = nearest(steps, t);
  for (const id of active()) show(id, t);
}

function show(id, t) {
  const c = cams[id], v = c.view;
  if (!c.list.length) { v.img.removeAttribute("src"); v.cap.textContent = "No photos match these filters."; v.strip.replaceChildren(); return; }
  c.cur = nearest(c.list, t, (f) => f.t);
  const f = c.list[c.cur];
  v.img.src = url(id, "web", f);
  caption(id, t);
  strip(id);
  for (const k of [1, 2, 3]) { const n = c.list[c.cur + k]; if (n) new Image().src = url(id, "web", n); }
}

function awsAt(t) {
  if (!aws) return null;
  const h = aws.tables.hourly;
  const i = nearest(h.time, t);
  if (i < 0 || Math.abs(h.time[i] - t) > 3600) return null;
  const c = h.columns;
  return { temp: c.T_air_corrected_C[i], wind: c.wind_speed_top_corrected_ms[i], sw: c.SW_in_corrected_Wm2[i], p: c.pressure_hPa[i] };
}

function caption(id, t = state.time) {
  const c = cams[id], f = c.list[c.cur];
  if (!f || !c.view) return;
  const parts = [el("span", { class: "cam-name" }, CAMS[id].label), el("b", {}, `${fmtTime(f.t)} UTC`)];
  if (f.ir) parts.push(el("span", { class: "badge" }, "night / infrared"));
  for (const ev of events) if (f.t >= ev.t && f.t < ev.end) parts.push(el("span", { class: "badge event" }, ev.label));
  // when the nearest photo is well away from the selected time (a gap, or outside the record), say how far
  const gap = t == null ? 0 : Math.abs(f.t - t);
  if (gap > 1.5 * c.index.step) {
    const days = gap / 86400;
    parts.push(el("span", { class: "badge" }, days < 2 ? `${Math.round(gap / 3600)} h from the selected time` : `${Math.round(days)} days from the selected time`));
  }
  const w = awsAt(f.t);
  if (w) {
    if (w.temp != null) parts.push(el("span", {}, `Air ${w.temp.toFixed(1)} °C`));
    if (w.wind != null) parts.push(el("span", {}, `Wind ${w.wind.toFixed(1)} m/s`));
    if (w.sw != null) parts.push(el("span", {}, `SW in ${Math.max(0, w.sw).toFixed(0)} W/m²`));
    if (w.p != null) parts.push(el("span", {}, `${w.p.toFixed(0)} hPa`));
  }
  const full = hasOriginals(id);
  const dl = el("button", { type: "button", class: "link cam-dl", title: full ? "Download this photo at full resolution (JPEG)" : "Download this photo at web size (WebP; the originals are not on the site)" }, full ? "Download" : "Download (web size)");
  dl.addEventListener("click", () => saveUrl(url(id, full ? "full" : "web", f), `${CAMS[id].file}_${f.k}.${full ? "jpg" : "webp"}`));
  parts.push(el("span", { class: "cam-file" }, `${f.p} · photo ${c.cur + 1} of ${c.list.length}`), dl);
  c.view.cap.replaceChildren(...parts);
}

function strip(id) {
  const c = cams[id], host = c.view?.strip;
  if (!host || !host.offsetParent || !c.list.length) return;
  const n = Math.max(3, Math.floor(host.clientWidth / 142));
  const start = Math.max(0, Math.min(c.list.length - n, c.cur - Math.floor(n / 2)));
  host.replaceChildren(...c.list.slice(start, start + n).map((f, k) => {
    const b = el("button", { type: "button", class: start + k === c.cur ? "on" : "", title: fmtTime(f.t) },
      el("img", { src: url(id, "thumb", f), alt: "", loading: "lazy" }), el("span", {}, fmtTime(f.t)));
    b.addEventListener("click", () => { setTime(f.t, "camera"); showAll(f.t); });
    return b;
  }));
}

/* ---------- range download ---------- */
function rangeDialog() {
  const all = Object.values(cams).flatMap((c) => c.frames);
  const t0 = Math.min(...all.map((f) => f.t)), t1 = Math.max(...all.map((f) => f.t));
  const mid = state.time ?? t1;
  openDialog((form, close) => {
    const which = el("select", {}, ...Object.entries({ aws: "AWS camera", pole: "Pole camera", both: "Both cameras" })
      .map(([k, v]) => el("option", { value: k, selected: k === shown }, v)));
    const from = el("input", { type: "date", value: isoDate(mid - 3 * 86400), min: isoDate(t0), max: isoDate(t1) });
    const to = el("input", { type: "date", value: isoDate(mid + 3 * 86400), min: isoDate(t0), max: isoDate(t1) });
    const hourBoxes = HOURS.map((h) => el("input", { type: "checkbox", value: h, checked: hours.has(h) }));
    const other = el("input", { type: "checkbox", checked: otherHours });
    const ir = el("input", { type: "checkbox", checked: hideIR });
    const sizes = cams.aws.index.sizes;
    const res = el("select", {}, el("option", { value: "web" }, `Web size, ${sizes.web.join(" × ")} WebP`),
      el("option", { value: "full" }, `Original, ${sizes.full.join(" × ")} JPEG (AWS camera)`));
    const summary = el("span", { class: "muted" });
    const bar = el("div", { class: "progress", hidden: true }, el("div"));
    const go = el("button", { type: "button", class: "btn primary" }, "Download ZIP");
    let picked = [], controller = null;
    const LIMIT = 2e9;
    const update = () => {
      const a = parseIso(from.value), b = parseIso(to.value) + 86400;
      const hs = new Set(hourBoxes.filter((x) => x.checked).map((x) => Number(x.value)));
      const ok = (f) => f.t >= a && f.t < b && (HOURS.includes(hourOf(f.t)) ? hs.has(hourOf(f.t)) : other.checked) && !(ir.checked && f.ir);
      // originals only where the site has them (the AWS camera); a camera without them comes at web size
      const ids = SHOW[which.value], anyFull = ids.some(hasOriginals);
      res.options[1].disabled = !anyFull;
      if (!anyFull) res.value = "web";
      picked = ids.flatMap((id) => cams[id].frames.filter(ok).map((f) => ({ id, f, full: res.value === "full" && hasOriginals(id) })));
      const bytes = picked.reduce((s, x) => s + x.f.s[x.full ? 1 : 0], 0);
      const webOnly = res.value === "full" && ids.some((id) => !hasOriginals(id)) ? " (pole camera photos at web size: its originals are not on the site)" : "";
      summary.textContent = `${picked.length.toLocaleString()} photos, about ${human(bytes)}${webOnly}${bytes > LIMIT ? " — too large for one download; narrow the dates or hours" : ""}`;
      go.disabled = !picked.length || bytes > LIMIT;
    };
    [which, from, to, other, ir, res, ...hourBoxes].forEach((x) => x.addEventListener("change", update));
    go.addEventListener("click", async () => {
      go.disabled = true;
      bar.hidden = false;
      controller = new AbortController();
      const full = res.value === "full";
      const files = picked.map(({ id, f, full: orig }) => ({ url: url(id, orig ? "full" : "web", f), name: `${CAMS[id].file}_${f.k}.${orig ? "jpg" : "webp"}` }));
      const times = picked.map((x) => x.f.t);
      const prefix = which.value === "both" ? "flask1_cameras" : CAMS[which.value].file;
      try {
        await zipFiles(files, `${prefix}_${fileStamp(Math.min(...times))}_${fileStamp(Math.max(...times))}${full ? "" : "_web"}.zip`,
          (done, total, bytes) => {
            bar.firstChild.style.width = `${(100 * done) / total}%`;
            summary.textContent = `Fetched ${done} of ${total} (${human(bytes)})…`;
          }, controller.signal);
        close();
      } catch (err) {
        if (err.name !== "AbortError") { console.error(err); summary.textContent = `Download failed: ${err.message}`; }
        go.disabled = false;
      }
    });
    const cancel = el("button", { type: "button", class: "btn", onclick: () => { controller?.abort(); close(); } }, "Cancel");
    const video = cams.aws.index.video;
    form.append(
      el("h2", {}, "Download camera photos"),
      el("label", { class: "field" }, "Camera", which),
      el("div", { class: "row" }, el("label", { class: "field" }, "From (UTC)", from), el("label", { class: "field" }, "To (UTC, inclusive)", to)),
      el("div", { class: "field" }, "Photo times (UTC)", el("div", { class: "row" },
        ...hourBoxes.map((b, i) => el("label", { class: "check" }, b, `${String(HOURS[i]).padStart(2, "0")}:00`)),
        el("label", { class: "check", title: "The pole camera takes a photo every hour" }, other, "Other hours (pole camera)"))),
      el("label", { class: "check" }, ir, "Leave out night (infrared) photos"),
      el("label", { class: "field" }, "Resolution", res),
      bar,
      el("div", { class: "actions" }, summary, cancel, go),
      video ? el("div", { class: "downloads" }, el("h3", {}, "Timelapse"),
        el("a", { href: video.path, download: "" }, `AWS camera: ${video.description} (MP4)`, el("span", { class: "size" }, human(video.bytes)))) : null,
    );
    update();
  });
}
