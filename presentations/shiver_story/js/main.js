// Orchestration: one timeline, two drivers.
//   Article mode: the scroll position is mapped onto the timeline, beat by beat.
//   Video mode (?video): window.__story.renderAt(t) draws the frame at time t, for render_video.mjs.
// Add ?t=SECONDS to hold the article at one moment, and ?v=short for the short version.

import { VERSIONS, ORDER, TITLE, SUBTITLE } from "./beats.js";
import * as Z from "./scene.js";
import { clamp, lerp, smooth, ramp, easeInOut, interpolateZoom, loadJSON, loadImage } from "./util.js";

const params = new URLSearchParams(location.search);
const VIDEO = params.has("video");
const VERSION = params.get("v") || "full";
document.body.classList.toggle("video", VIDEO);
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ------------------------------------------------------------------ timeline

const source = Object.fromEntries(VERSIONS[VERSION].map((b) => [b.id, b]));
const beats = ORDER.map((id) => source[id] ?? { id, dur: 0, caption: "", html: "" });
let acc = 0;
const B = {};
for (const b of beats) {
  B[b.id] = { t0: acc, dur: b.dur };
  acc += b.dur;
}
const T_END = acc;
const has = (id) => B[id].dur > 0;
const at = (id, f) => B[id].t0 + f * B[id].dur;
const win = (t, a0, a1, b0, b1) => smooth(ramp(t, a0, a1)) * (1 - smooth(ramp(t, b0, b1)));
const between = (t, a, b) => (b > a ? clamp((t - a) / (b - a)) : t >= a ? 1 : 0);

// ------------------------------------------------------------------ data

async function load() {
  const manifest = await loadJSON("assets/manifest.json");
  const [epochs, tsPig, tsSaq] = await Promise.all(["epochs", "ts_pig", "ts_saq"].map((n) => loadJSON(`assets/${n}.json`)));
  const layer = async (L) => ({ ...L, img: await loadImage(L.src) });
  const [ant, gre, change, chi1, chi2] = await Promise.all([manifest.ant, manifest.gre, manifest.change, manifest.changeHi.ase, manifest.changeHi.peninsula].map(layer));
  const [s2a, s2b, app] = await Promise.all([loadImage(manifest.s2.a), loadImage(manifest.s2.b), loadImage("assets/app.webp")]);
  const frames = await Promise.all(manifest.chips.frames.map(async (f) => ({ ...f, img: await loadImage(f.src) })));
  manifest.chips.old = await Promise.all(manifest.chips.old.map(async (f) => ({ ...f, img: await loadImage(f.src) })));
  const small = !VIDEO && innerWidth < 900;
  const [fa, fg] = (await Promise.all(["flow_ant", "flow_gre"].map((n) => loadJSON(`assets/${n}.json`)))).map((j) => Uint8Array.from(atob(j.b64), (c) => c.charCodeAt(0)).buffer);
  await Promise.all(["650 40px Fraunces", "500 14px 'Instrument Sans'", "600 14px 'Instrument Sans'", "700 14px 'Instrument Sans'"].map((f) => document.fonts.load(f)));
  return {
    manifest, epochs, tsPig, tsSaq, ant, gre, change, changeHi: [chi1, chi2], s2a, s2b, app, frames,
    pigHi: { bbox: manifest.chips.bbox, img: frames.find((f) => f.k === 90).img },
    flowAnt: new Z.Flow(fa, small ? 0.45 : 1), flowGre: new Z.Flow(fg, small ? 0.45 : 1),
  };
}

// ------------------------------------------------------------------ app

class Story {
  constructor(d) {
    this.d = d;
    this.cv = document.getElementById("map");
    this.ctx = this.cv.getContext("2d");
    this.cap = document.getElementById("caption");
    this.brand = document.getElementById("brand");
    this.end = document.getElementById("endcard");
    this.credit = document.getElementById("credit");
    this.buildCamera();
    this.resize();
    addEventListener("resize", () => { this.resize(); this.draw(this.t ?? 0, this.clock ?? 0); });
  }

  layout() {
    if (VIDEO) return "video";
    return innerWidth >= 900 ? "desktop" : "mobile";
  }

  resize() {
    document.body.dataset.layout = this.layout();
    const stage = document.getElementById("stage");
    const W = stage.clientWidth, H = stage.clientHeight;
    const dpr = VIDEO ? devicePixelRatio : Math.min(2, devicePixelRatio || 1);
    this.W = W; this.H = H; this.dpr = dpr;
    this.cv.width = Math.round(W * dpr);
    this.cv.height = Math.round(H * dpr);
    this.cv.style.width = `${W}px`;
    this.cv.style.height = `${H}px`;
    const lay = this.layout();
    if (lay === "video") this.area = { x: 20, y: 58, w: W - 40, h: H * 0.63 };
    else if (lay === "desktop") {
      const col = Math.min(460, W * 0.38) + 56;
      this.area = { x: col, y: 26, w: W - col - 28, h: H - 52 };
    } else this.area = { x: 12, y: 14, w: W - 24, h: H - 34 };
  }

  buildCamera() {
    const M = this.d.manifest;
    const p = M.places;
    const chip = M.chips.bbox;
    const chipC = [(chip[0] + chip[1]) / 2, (chip[2] + chip[3]) / 2];
    const s2 = M.s2.corners;
    const s2C = [(s2.tr[0] + s2.bl[0]) / 2, (s2.tr[1] + s2.bl[1]) / 2];
    const V = {
      both: [0, 1500, 8700],
      ant: [0, 0, 5500],
      ase: [-1500, -350, 1450],
      s2Wide: [s2C[0], s2C[1], 150],
      s2: [s2C[0], s2C[1], 5],
      chip: [chipC[0], chipC[1], (chip[1] - chip[0]) / 0.6],
      saq: [p.saq[0], p.saq[1], 1300],
      peninsula: [-2390, 1265, 520],
      aseHi: [-1500, -340, 900],
    };
    const K = [];
    const key = (t, v) => K.push([t, v]);
    key(0, V.both);
    key(at("intro", 0.5), V.both);
    key(at("intro", 1), V.ant);
    if (has("why")) {
      key(at("why", 0.1), V.ant);
      key(at("why", 0.95), V.ase);
    }
    key(at("measure", 0.0), has("why") ? V.ase : V.ant);
    key(at("measure", 0.3), V.s2);
    key(at("measure", 0.9), V.s2);
    key(at("fragments", 0.08), V.chip);
    key(at("seasonal", 0), V.chip);
    key(at("seasonal", 0.02), V.saq);
    key(at("change", 0.0), V.saq);
    key(at("change", 0.08), V.ant);
    key(at("change", 0.36), V.ant);
    key(at("change", 0.52), V.aseHi);
    key(at("change", 0.64), V.aseHi);
    key(at("change", 0.8), V.peninsula);
    key(at("change", 0.97), V.peninsula);
    if (has("agree")) key(at("agree", 0.1), V.chip);
    if (has("beyond")) {
      key(at("beyond", 0.0), V.chip);
      key(at("beyond", 0.25), V.both);
    }
    key(at("tool", 0.0), has("beyond") ? V.both : V.peninsula);
    key(at("credit", 0.0), V.both);
    key(T_END + 5, V.both);
    K.sort((a, b) => a[0] - b[0]);
    this.camKeys = K.map(([t, v], i) => ({ t, v, next: K[i + 1] ? interpolateZoom(v, K[i + 1][1]) : null }));
  }

  camera(t) {
    const K = this.camKeys;
    if (t <= K[0].t) return K[0].v;
    for (let i = 0; i < K.length - 1; i++) {
      if (t < K[i + 1].t) return K[i].next(easeInOut(between(t, K[i].t, K[i + 1].t)));
    }
    return K[K.length - 1].v;
  }

  state(t) {
    const S = {};
    const inPanel = win(t, at("fragments", 0), at("fragments", 0.1), at("change", 0), at("change", 0.08));
    const toolA = win(t, at("tool", 0), at("tool", 0.1), at("credit", 0), at("credit", 0.08));
    const creditA = smooth(ramp(t, at("credit", 0.02), at("credit", 0.12)));
    const agreeA = has("agree") ? win(t, at("agree", 0), at("agree", 0.1), at("beyond", 0), at("beyond", 0.12)) : 0;
    const changeA = win(t, at("change", 0.04), at("change", 0.16), has("agree") ? at("agree", 0) : at("tool", 0), has("agree") ? at("agree", 0.1) : at("tool", 0.1));
    const s2A = win(t, at("measure", 0.16), at("measure", 0.26), at("measure", 0.9), at("measure", 0.98));

    S.map = {
      cam: this.camera(t),
      speed: 1 - 0.75 * changeA,
      pigHi: (1 - changeA) * win(t, at("measure", 0.0), at("measure", 0.12), at("seasonal", 0), at("seasonal", 0.02)),
      change: changeA,
      changeHi: changeA * smooth(ramp(t, at("change", 0.4), at("change", 0.5))),
      flow: 1 - Math.max(
        smooth(ramp(t, at("measure", 0.02), at("measure", 0.16))) * (1 - smooth(ramp(t, has("beyond") ? at("beyond", 0.1) : at("credit", 0), has("beyond") ? at("beyond", 0.3) : at("credit", 0.1)))),
        0
      ),
      alpha: 1,
    };
    S.dim = Math.max(
      inPanel * 0.975,
      0.975 * toolA,
      agreeA * 0.975,
      creditA * 0.86,
      win(t, -1, 0, at("intro", 0.35), at("intro", 0.48)) * (VIDEO ? 0.45 : 0)
    );
    S.pair = {
      alpha: s2A,
      track: between(t, at("measure", 0.32), at("measure", 0.68)),
      flip: VIDEO ? Math.floor((t - at("measure", 0.2)) / 0.75) % 2 === 1 : undefined,
    };
    S.catalog = {
      alpha: win(t, at("fragments", 0.04), at("fragments", 0.12), at("fragments", 0.93), at("problem", 0.04)),
      sweep: lerp(1960, 2027, easeInOut(between(t, at("fragments", 0.08), at("fragments", 0.85)))),
    };
    const stackP = between(t, at("unify", 0.32), at("unify", 0.85));
    S.cube = {
      alpha: win(t, at("problem", 0.0), at("problem", 0.08), at("series", 0.04), at("series", 0.12)),
      scatter: between(t, at("problem", 0), at("problem", 0.55)),
      gather: easeInOut(between(t, at("unify", 0), at("unify", 0.25))),
      gatherFade: between(t, at("unify", 0.24), at("unify", 0.34)),
      stack: stackP,
      tilt: easeInOut(between(t, at("unify", 0.25), at("unify", 0.62))),
      axis: smooth(ramp(t, at("unify", 0.6), at("unify", 0.72))),
      chunkMode: t >= at("chunks", 0),
      lift: easeInOut(between(t, at("chunks", 0), at("chunks", 0.12))),
      tower: win(t, at("chunks", 0.08), at("chunks", 0.18), at("chunks", 0.38), at("chunks", 0.44)) +
        win(t, at("chunks", 0.88), at("chunks", 0.96), at("series", 0.02), at("series", 0.1)),
      block: win(t, at("chunks", 0.38), at("chunks", 0.46), at("chunks", 0.62), at("chunks", 0.68)),
      slab: win(t, at("chunks", 0.62), at("chunks", 0.7), at("chunks", 0.86), at("chunks", 0.92)),
      slabIndex: 30,
      ghost: Math.max(
        win(t, at("chunks", 0.08), at("chunks", 0.18), at("chunks", 0.38), at("chunks", 0.44)) +
        win(t, at("chunks", 0.88), at("chunks", 0.96), at("series", 0.02), at("series", 0.1)),
        win(t, at("chunks", 0.38), at("chunks", 0.46), at("chunks", 0.62), at("chunks", 0.68))
      ),
    };
    const c = S.cube;
    S.cards = {
      cards: win(t, at("chunks", 0.06), at("chunks", 0.14), at("series", 0.0), at("series", 0.08)),
      bars: [between(t, at("chunks", 0.12), at("chunks", 0.3)), between(t, at("chunks", 0.42), at("chunks", 0.56)), between(t, at("chunks", 0.66), at("chunks", 0.84))],
      tower: c.tower, block: c.block, slab: c.slab,
    };

    // Pine Island chart
    const pigA = win(t, at("series", 0.08), at("series", 0.16), has("seasonal") ? at("seasonal", 0) : at("change", 0), has("seasonal") ? at("seasonal", 0.08) : at("change", 0.05));
    const sw = lerp(1991, 2025.5, between(t, at("series", 0.14), at("series", 0.9)));
    const stats = this.d.manifest.series.pig;
    S.pig = {
      alpha: pigA,
      xlim: [1991, 2025.5],
      ylim: [2200, 5250],
      ystep: 500,
      sweep: sw,
      show: () => 1,
      r: 2.2,
      legendH: 54,
      notes: [
        { x: 1992.6, y: stats.early, text: "≈ 2,620 m/yr", dy: -14, alpha: between(t, at("series", 0.2), at("series", 0.3)) },
        { x: 2024.5, y: stats.late, text: "≈ 4,700 m/yr", dy: 34, align: "right", alpha: between(t, at("series", 0.88), at("series", 0.95)) },
      ],
    };
    S.flip = { alpha: pigA, year: sw };

    // Saqqarliup Sermia chart: annual averages first, then everything else
    const annual = (s) => /annual/.test(s.name);
    const addP = between(t, at("seasonal", 0.3), at("seasonal", 0.5));
    const zoomP = easeInOut(between(t, at("seasonal", 0.32), at("seasonal", 0.55)));
    S.saq = {
      alpha: win(t, at("seasonal", 0.04), at("seasonal", 0.12), at("change", 0), at("change", 0.06)),
      xlim: [lerp(1984, 2014, zoomP), 2027],
      ylim: [0, 620],
      ystep: 100,
      sweep: lerp(1984, 2027, between(t, at("seasonal", 0.07), at("seasonal", 0.3))),
      show: (s) => (annual(s) ? 1 : addP),
      r: 2,
      top: 34,
      legendH: 38,
      head: "Saqqarliup Sermia, west Greenland",
      sub: addP < 0.5 ? "Annual averages only, 1 km box" : "All 13 datasets, 1 km box",
      notes: [{ x: 2024.9, y: 540, text: "≈ 540 m/yr", align: "right", dx: -10, dy: -2, alpha: between(t, at("seasonal", 0.72), at("seasonal", 0.82)) }],
    };

    // Agreement: the same Pine Island points, zoomed to the crowded years
    if (has("agree")) {
      const big = new Set(["ENVEO_Sentinel-1_PIG", "ENVEO_monthly", "Joughin_Sentinel-1", "MEaSUREs_annual", "ITS_LIVE_annual", "SID_annual", "MEaSUREs_multiyear", "Joughin_TSX"]);
      S.agree = {
        alpha: agreeA,
        xlim: [2014, 2025],
        ylim: [3600, 5000],
        ystep: 200,
        sweep: 2026,
        show: () => 1,
        r: 2.8,
        top: 34,
        legendH: 54,
        head: "Pine Island again, 2014–2025",
        sub: "Each colour is an independently produced dataset",
      };
    }

    S.app = { alpha: toolA, stats: between(t, at("tool", 0.2), at("tool", 0.55)) };
    S.credits = { alpha: creditA * (1 - smooth(ramp(t, at("credit", 0.72), at("credit", 0.84)))), reveal: between(t, at("credit", 0.05), at("credit", 0.55)) };

    const P = this.d.manifest.places;
    const ca = changeA * (1 - smooth(ramp(t, at("change", 0.38), at("change", 0.42))));
    const caZ = changeA;
    const pinA = between(t, at("change", 0.18), at("change", 0.3));
    S.pins = [
      { xy: P.ase, text: "Amundsen Sea", alpha: ca * pinA, dx: 24, dy: 32 },
      { xy: P.getz, text: "Getz", alpha: ca * pinA, dx: -22, dy: 30 },
      { xy: P.george, text: "George VI", alpha: ca * pinA, dx: 34, dy: 16 },
      { xy: P.peninsula, text: "Larsen B", alpha: ca * pinA, dx: 34, dy: -26 },
      { xy: P.totten, text: "Totten", alpha: ca * pinA, dx: -24, dy: -38 },
      { xy: P.pig, text: "Pine Island", alpha: caZ * win(t, at("change", 0.48), at("change", 0.56), at("change", 0.66), at("change", 0.7)), dx: -30, dy: 46 },
      { xy: P.peninsula, text: "Larsen B embayment", alpha: caZ * win(t, at("change", 0.78), at("change", 0.86), at("change", 0.99), at("change", 1.0)), dx: -40, dy: 74 },
      { xy: P.brunt, text: "Brunt Ice Shelf", alpha: has("beyond") ? win(t, at("beyond", 0.2), at("beyond", 0.32), at("beyond", 0.92), at("tool", 0.04)) : 0, dx: 30, dy: -24 },
      { xy: P.wgr, text: "West Greenland", alpha: has("beyond") ? win(t, at("beyond", 0.2), at("beyond", 0.32), at("beyond", 0.92), at("tool", 0.04)) : 0, dx: -30, dy: -20 },
    ];

    const span = S.map.cam[2];
    S.legend = {
      speed: (1 - changeA) * (1 - S.pair.alpha) * (1 - Math.max(inPanel, toolA, agreeA, creditA)) * (VIDEO ? smooth(ramp(t, at("intro", 0.55), at("intro", 0.8))) : 1),
      change: changeA * (1 - Math.max(agreeA, toolA)),
    };
    S.scale = Math.max(changeA, S.legend.speed > 0.5 ? 1 : 0) * (1 - Math.max(inPanel, toolA, agreeA, creditA)) * (1 - S.pair.alpha);
    S.creditText =
      S.pair.alpha > 0.5 ? "Copernicus Sentinel-2 data, processed from AWS Open Data; speeds from SHIVER"
      : toolA > 0.5 ? "SHIVER web app, screenshot taken 30 October 2026"
      : changeA > 0.5 ? "MEaSUREs multi-year velocity (Rignot et al. 2022), read from SHIVER"
      : S.cube.alpha > 0.5 ? "Speed: contributing datasets as read from SHIVER at 200 m"
      : inPanel > 0.5 ? "Data: SHIVER unified dataset, Antarctica v1.5.0, Greenland v1.6.0"
      : "Speed and flow direction: MEaSUREs, read from SHIVER";

    // --- title and captions
    S.titleAlpha = VIDEO ? 1 - smooth(ramp(t, at("intro", 0.46), at("intro", 0.56))) : 0;
    S.endAlpha = VIDEO ? smooth(ramp(t, at("credit", 0.72), at("credit", 0.84))) : 0;
    if (VIDEO) {
      const i = beats.findIndex((b) => b.dur > 0 && t >= B[b.id].t0 && t < B[b.id].t0 + b.dur);
      const b = beats[i >= 0 ? i : beats.length - 1];
      const bt = B[b.id];
      let a = win(t, bt.t0 + 0.05, bt.t0 + 0.4, bt.t0 + bt.dur - 0.3, bt.t0 + bt.dur);
      if (b.id === "intro") a = win(t, at("intro", 0.56), at("intro", 0.64), at("intro", 1) - 0.3, at("intro", 1));
      if (b.id === "credit") a = win(t, at("credit", 0.01), at("credit", 0.08), at("credit", 0.66), at("credit", 0.74));
      S.caption = { text: b.caption, alpha: a };
    }
    return S;
  }

  draw(t, clock) {
    this.t = t;
    this.clock = clock;
    const { ctx, W, H, dpr, area, d } = this;
    ctx.__dpr = dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#04070d";
    ctx.fillRect(0, 0, W, H);
    const S = this.state(t);

    const view = Z.drawMap(ctx, W, H, S.map, d, area, clock);
    const useB = Z.drawPair(ctx, S.pair, d, view, clock);
    Z.drawDim(ctx, W, H, S.dim);
    Z.drawPins(ctx, S.pins, view);
    Z.drawPairHud(ctx, S.pair, d, area, useB);

    Z.drawCatalog(ctx, S.catalog, d, area);
    Z.drawCube(ctx, S.cube, d, area);
    Z.drawStoreCards(ctx, S.cards, d, area);

    if (S.pig.alpha > 0.003) {
      const iw = Math.min(area.h * 0.34, area.w * 0.42);
      const chartArea = { x: area.x, y: area.y + iw + 14, w: area.w, h: area.h - iw - 14 };
      Z.drawFlipInset(ctx, S.flip, d, { x: area.x, y: area.y, s: iw });
      Z.drawChart(ctx, S.pig, d.tsPig, chartArea, d);
    }
    if (S.saq.alpha > 0.003) Z.drawChart(ctx, S.saq, d.tsSaq, area, d);
    if (S.agree && S.agree.alpha > 0.003) Z.drawChart(ctx, S.agree, d.tsPig, area, d);
    Z.drawApp(ctx, S.app, d, area);
    Z.drawCreditList(ctx, S.credits, d, area);
    if (VIDEO) Z.drawCaptionBand(ctx, W, H);

    // legends sit at the bottom of the drawing area
    const lx = area.x + (this.layout() === "mobile" ? 2 : 4);
    const lw = Math.min(area.w - 8, 280);
    const ly = area.y + area.h - 26;
    Z.drawSpeedLegend(ctx, lx, ly, lw, S.legend.speed);
    Z.drawChangeLegend(ctx, lx, ly, lw, S.legend.change);
    const stacked = area.w < lw + 130;
    Z.drawScaleBar(ctx, area.x + area.w - 110, stacked ? ly - 22 : ly + 18, view, S.scale);

    this.credit.textContent = S.creditText;
    if (VIDEO) {
      this.cap.textContent = S.caption.text;
      this.cap.style.opacity = S.caption.alpha;
      this.brand.style.opacity = S.titleAlpha;
      this.end.style.opacity = S.endAlpha;
    }
  }
}

// ------------------------------------------------------------------ article (scroll) driver

function buildArticle(story) {
  const steps = document.getElementById("steps");
  for (const b of beats) {
    if (!b.html || !b.dur) continue;
    const sec = document.createElement("section");
    sec.className = "step";
    sec.dataset.beat = b.id;
    sec.style.minHeight = `${Math.max(110, b.dur * 24)}vh`;
    sec.innerHTML = `<div class="card">${b.html}</div>`;
    steps.appendChild(sec);
  }
  const secs = [...steps.querySelectorAll(".step")];
  const line = () => (story.layout() === "mobile" ? innerHeight * 0.56 + 14 : innerHeight * 0.72);
  let anchors = [];
  const measure = () => {
    const top = (s) => s.getBoundingClientRect().top + scrollY;
    anchors = [{ y: top(secs[0]) - innerHeight * 0.6, t: 0 }, ...secs.map((s) => ({ y: top(s), t: B[s.dataset.beat].t0 }))];
    const last = secs[secs.length - 1];
    anchors.push({ y: last.getBoundingClientRect().bottom + scrollY, t: T_END });
  };
  measure();
  addEventListener("resize", measure);
  const target = () => {
    const y = scrollY + line();
    if (y <= anchors[0].y) return 0;
    for (let i = 0; i < anchors.length - 1; i++) {
      if (y < anchors[i + 1].y) return lerp(anchors[i].t, anchors[i + 1].t, (y - anchors[i].y) / (anchors[i + 1].y - anchors[i].y));
    }
    return T_END;
  };
  let frozen = params.has("t") ? +params.get("t") : null;
  window.__story.seek = (s) => (frozen = s);
  let t = frozen ?? target(), last = performance.now();
  const tick = (now) => {
    const goal = frozen ?? target();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    t = reduceMotion || Math.abs(goal - t) < 0.002 ? goal : t + (goal - t) * (1 - Math.exp(-dt * 9));
    story.draw(t, reduceMotion ? 3 : now / 1000);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ------------------------------------------------------------------ boot

const ready = load().then((data) => {
  const story = new Story(data);
  document.body.classList.add("loaded");
  if (VIDEO) story.draw(0, 0);
  else buildArticle(story);
  return story;
});

ready.catch((err) => {
  console.error(err);
  const m = document.getElementById("loading");
  if (m) m.textContent = `Could not load the story data: ${err.message}`;
});

window.__story = {
  duration: T_END,
  version: VERSION,
  ready: ready.then(() => true),
  renderAt: async (t) => {
    const story = await ready;
    story.draw(t, t);
  },
};
