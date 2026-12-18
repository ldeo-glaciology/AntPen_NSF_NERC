// Everything drawn on the stage canvas. Each function takes a state and draws one frame, so the
// article and the video share the same pictures. Coordinates are CSS pixels; km are polar stereographic.

import { clamp, lerp, smooth, ramp, easeInOut, fmtInt } from "./util.js";

export const FAMILY = {
  measures: { color: "#5fd38d", label: "MEaSUREs" },
  mouginot: { color: "#a8e05f", label: "Mouginot" },
  its: { color: "#c08bff", label: "ITS_LIVE" },
  esa: { color: "#ff9e5c", label: "ENVEO / ESA CCI" },
  shift: { color: "#f4f7fa", label: "SHIFT" },
  promice: { color: "#6fb7ff", label: "PROMICE" },
  joughin: { color: "#4ee0d0", label: "Joughin" },
  c3s: { color: "#ff7f9e", label: "C3S" },
  sid: { color: "#ffd84d", label: "SID (EOCIS)" },
  legacy: { color: "#d9c39a", label: "Earlier studies" },
};

const SANS = '"Instrument Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
const SERIF = '"Fraunces", Georgia, serif';
const INK = "#eef3f7", INK2 = "#b9c6d2", MUTED = "#7e8c99", LINE = "rgba(255,255,255,0.14)";
const SPEED_STOPS = ["#12233b", "#1a4b78", "#1f8aa8", "#5cc9bd", "#dff3cf", "#ffd166", "#ff7a3c"];
const CHANGE_STOPS = ["#7cc4ff", "#2f6fd0", "#10233f", "#b3341f", "#ff7a3c", "#ffe08a"];

function text(ctx, s, x, y, { size = 13, weight = 500, color = INK, align = "left", base = "alphabetic", family = SANS, alpha = 1 } = {}) {
  if (alpha <= 0.003) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = `${weight} ${size}px ${family}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = base;
  ctx.fillText(s, x, y);
  ctx.restore();
}

// Word-wrap into lines no wider than maxW; returns the y below the last line.
function wrapped(ctx, s, x, y, maxW, lh, o = {}) {
  ctx.save();
  ctx.font = `${o.weight ?? 500} ${o.size ?? 13}px ${o.family ?? SANS}`;
  const lines = [];
  let line = "";
  for (const w of s.split(" ")) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  ctx.restore();
  for (const l of lines) { text(ctx, l, x, y, o); y += lh; }
  return y;
}

// ------------------------------------------------------------------ flow lines

const PER_LINE = 4; // particles sharing each flow path

export class Flow {
  constructor(buf, density = 1) {
    const head = new Uint32Array(buf, 0, 2);
    const nL = head[0], nP = head[1];
    this.off = new Uint32Array(buf.slice(8, 8 + (nL + 1) * 4));
    const p0 = 8 + (nL + 1) * 4;
    this.xy = new Int16Array(buf.slice(p0, p0 + nP * 4));
    this.s = new Uint8Array(buf.slice(p0 + nP * 4, p0 + nP * 5));
    this.n = Math.floor(nL * density);
    // a fixed starting phase per particle, so any moment can be redrawn exactly
    this.phase = new Float32Array(nL * PER_LINE);
    let seed = 1234567;
    for (let i = 0; i < this.phase.length; i++) { seed = (seed * 16807) % 2147483647; this.phase[i] = seed / 2147483647; }
  }
  // clock in seconds. Each particle is a short dash that glides along its path, placed between stored
  // points so it moves smoothly; a dash shorter than the point spacing bends at most once.
  draw(ctx, clock, alpha, view) {
    if (alpha <= 0.003) return;
    const bins = [
      { min: 0, c: "rgba(170,210,235,", a: 0.5, w: 0.45 },
      { min: 105, c: "rgba(205,238,245,", a: 0.7, w: 0.55 },
      { min: 150, c: "rgba(245,252,245,", a: 0.88, w: 0.65 },
      { min: 195, c: "rgba(255,244,205,", a: 0.95, w: 0.75 },
      { min: 225, c: "rgba(255,255,255,", a: 1, w: 0.9 },
    ];
    const paths = bins.map(() => new Path2D());
    const LEN = 0.6, RATE = 2; // dash length in stored points, and points travelled per second
    const { s, ox, oy, cam } = view;
    const k = s / 4; // stored coordinates are quarter-kilometres
    const cx = cam[0] * 4, cy = cam[1] * 4;
    const W = ctx.canvas.width / ctx.__dpr, H = ctx.canvas.height / ctx.__dpr;
    const { xy, off, phase } = this;
    for (let i = 0; i < this.n; i++) {
      const a = off[i], span = off[i + 1] - a - 1;
      for (let j = 0; j < PER_LINE; j++) {
        const head = LEN + (phase[i * PER_LINE + j] * span + clock * RATE) % (span - LEN);
        const tail = head - LEN;
        const n1 = Math.min(span - 1, Math.floor(head)), n0 = Math.floor(tail);
        const f1 = head - n1, f0 = tail - n0;
        const p1 = 2 * (a + n1), p0 = 2 * (a + n0);
        const hx = ox + (xy[p1] + (xy[p1 + 2] - xy[p1]) * f1 - cx) * k;
        const hy = oy - (xy[p1 + 1] + (xy[p1 + 3] - xy[p1 + 1]) * f1 - cy) * k;
        if (hx < -4 || hx > W + 4 || hy < -4 || hy > H + 4) continue;
        let b = 0;
        const sp = this.s[a + n1];
        while (b < bins.length - 1 && sp >= bins[b + 1].min) b++;
        const P = paths[b];
        P.moveTo(ox + (xy[p0] + (xy[p0 + 2] - xy[p0]) * f0 - cx) * k, oy - (xy[p0 + 1] + (xy[p0 + 3] - xy[p0 + 1]) * f0 - cy) * k);
        if (n1 > n0) P.lineTo(ox + (xy[p1] - cx) * k, oy - (xy[p1 + 1] - cy) * k);
        P.lineTo(hx, hy);
      }
    }
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    bins.forEach((b, i) => {
      ctx.strokeStyle = `${b.c}${b.a * alpha})`;
      ctx.lineWidth = b.w;
      ctx.stroke(paths[i]);
    });
    ctx.restore();
  }
}

// ------------------------------------------------------------------ map

export function makeView(cam, area) {
  const s = Math.min(area.w, area.h) / cam[2];
  const ox = area.x + area.w / 2, oy = area.y + area.h / 2;
  return { s, ox, oy, cam, tf: (x, y) => [ox + (x - cam[0]) * s, oy - (y - cam[1]) * s] };
}

function drawLayer(ctx, L, view, alpha) {
  if (alpha <= 0.003 || !L) return;
  const [x0, x1, y0, y1] = L.bbox;
  const [sx, sy] = view.tf(x0, y1);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(L.img, sx, sy, (x1 - x0) * view.s, (y1 - y0) * view.s);
  ctx.restore();
}

export function drawMap(ctx, W, H, st, d, area, clock) {
  const view = makeView(st.cam, area);
  drawLayer(ctx, d.ant, view, st.speed);
  drawLayer(ctx, d.gre, view, st.speed);
  drawLayer(ctx, d.change, view, st.change);
  if (st.pigHi > 0) drawLayer(ctx, d.pigHi, view, st.pigHi);
  if (st.changeHi > 0) for (const L of d.changeHi) drawLayer(ctx, L, view, st.changeHi);
  if (st.flow > 0) {
    const a = st.flow;
    d.flowAnt.draw(ctx, clock, a, view);
    d.flowGre.draw(ctx, clock, a, view);
  }
  return view;
}

export function drawCaptionBand(ctx, W, H) {
  const y0 = H * 0.69;
  const g = ctx.createLinearGradient(0, y0, 0, H * 0.74);
  g.addColorStop(0, "rgba(4,7,13,0)");
  g.addColorStop(1, "rgba(4,7,13,0.96)");
  ctx.fillStyle = g;
  ctx.fillRect(0, y0, W, H - y0);
}

export function drawDim(ctx, W, H, a) {
  if (a <= 0.003) return;
  ctx.fillStyle = `rgba(5,8,14,${a})`;
  ctx.fillRect(0, 0, W, H);
}

function gradientBar(ctx, stops, x, y, w, h) {
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

export function drawSpeedLegend(ctx, x, y, w, alpha) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  text(ctx, "Ice surface speed, metres per year", x, y - 6, { size: 11, color: INK2 });
  gradientBar(ctx, SPEED_STOPS, x, y, w, 7);
  const lg = (v) => x + (w * Math.log(v)) / Math.log(4000);
  for (const v of [1, 10, 100, 1000, 4000]) {
    text(ctx, fmtInt(v), lg(v), y + 20, { size: 10.5, color: INK2, align: v === 1 ? "left" : v === 4000 ? "right" : "center" });
  }
  ctx.restore();
}

export function drawChangeLegend(ctx, x, y, w, alpha) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  text(ctx, "Change in speed, 1995–2001 to 2020–22 (m/yr)", x, y - 6, { size: 11, color: INK2 });
  gradientBar(ctx, CHANGE_STOPS, x, y, w, 7);
  const sc = (v) => x + w * (0.5 + 0.5 * (Math.sign(v) * Math.log1p(Math.abs(v) / 10)) / Math.log1p(100));
  for (const v of [-1000, -100, 0, 100, 1000]) {
    text(ctx, v > 0 ? `+${fmtInt(v)}` : v < 0 ? `−${fmtInt(-v)}` : "0", sc(v), y + 20, { size: 10.5, color: INK2, align: v === -1000 ? "left" : v === 1000 ? "right" : "center" });
  }
  ctx.restore();
}

export function drawScaleBar(ctx, x, y, view, alpha) {
  if (alpha <= 0.01) return;
  const nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
  const km = nice.find((k) => k * view.s > 60) ?? 2000;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x, y); ctx.lineTo(x + km * view.s, y);
  ctx.stroke();
  text(ctx, `${fmtInt(km)} km`, x, y - 5, { size: 11, color: INK });
  ctx.restore();
}

export function drawPins(ctx, pins, view) {
  for (const p of pins) {
    if (p.alpha <= 0.01) continue;
    const [x, y] = view.tf(p.xy[0], p.xy[1]);
    const lx = x + (p.dx ?? 30), ly = y + (p.dy ?? -22);
    ctx.save();
    ctx.globalAlpha = p.alpha;
    ctx.strokeStyle = "rgba(255,255,255,0.8)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.moveTo(x, y); ctx.lineTo(lx, ly);
    ctx.stroke();
    ctx.font = `600 13px ${SANS}`;
    const tw = ctx.measureText(p.text).width;
    const right = (p.dx ?? 30) >= 0;
    ctx.fillStyle = "rgba(5,8,14,0.72)";
    ctx.fillRect(right ? lx : lx - tw - 10, ly - 10, tw + 10, 20);
    text(ctx, p.text, right ? lx + 5 : lx - 5, ly, { size: 13, weight: 600, align: right ? "left" : "right", base: "middle" });
    ctx.restore();
  }
}

// ------------------------------------------------------------------ the Sentinel-2 pair, drawn in place on the map

export function drawPair(ctx, st, d, view, clock) {
  if (st.alpha <= 0.003) return;
  const s = d.manifest.s2;
  const useB = st.flip !== undefined ? st.flip : Math.floor(clock / 0.8) % 2 === 1;
  const img = useB ? d.s2b : d.s2a;
  const n = s.px;
  const [tlx, tly] = view.tf(...s.corners.tl), [trx, try_] = view.tf(...s.corners.tr), [blx, bly] = view.tf(...s.corners.bl);
  const px = (i, j) => [tlx + ((trx - tlx) * i + (blx - tlx) * j) / n, tly + ((try_ - tly) * i + (bly - tly) * j) / n];
  ctx.save();
  ctx.globalAlpha = st.alpha;
  ctx.setTransform(ctx.__dpr * (trx - tlx) / n, ctx.__dpr * (try_ - tly) / n, ctx.__dpr * (blx - tlx) / n, ctx.__dpr * (bly - tly) / n, ctx.__dpr * tlx, ctx.__dpr * tly);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, 0, 0);
  ctx.setTransform(ctx.__dpr, 0, 0, ctx.__dpr, 0, 0);

  // tracked patches: the ice moved by minus the measured image shift
  const dx = -s.dx_px, dy = -s.dy_px, W = 56;
  const points = [[600, 600], [525, 700], [690, 520], [720, 690], [500, 520]];
  points.forEach(([i, j], k) => {
    const a = clamp((st.track - k * 0.09) / 0.2);
    if (a <= 0) return;
    const f = useB ? 1 : 0;
    const box = (cx, cy, c, lw) => {
      const q = [px(cx - W / 2, cy - W / 2), px(cx + W / 2, cy - W / 2), px(cx + W / 2, cy + W / 2), px(cx - W / 2, cy + W / 2)];
      ctx.beginPath();
      q.forEach((p, m) => (m ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath();
      ctx.strokeStyle = c;
      ctx.lineWidth = lw;
      ctx.stroke();
    };
    ctx.globalAlpha = st.alpha * a;
    box(i, j, "rgba(255,255,255,0.45)", 1);
    box(i + f * dx, j + f * dy, "#ffd166", 1.8);
    const [ax, ay] = px(i, j), [bx, by] = px(i + dx, j + dy);
    ctx.strokeStyle = "#ffd166";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
    ctx.stroke();
    const th = Math.atan2(by - ay, bx - ax);
    ctx.fillStyle = "#ffd166";
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx - 7 * Math.cos(th - 0.45), by - 7 * Math.sin(th - 0.45));
    ctx.lineTo(bx - 7 * Math.cos(th + 0.45), by - 7 * Math.sin(th + 0.45));
    ctx.fill();
  });
  ctx.restore();
  return useB;
}

export function drawPairHud(ctx, st, d, area, useB) {
  if (st.alpha <= 0.01) return;
  const s = d.manifest.s2;
  const x = area.x + 10, y = area.y + 16;
  ctx.save();
  ctx.globalAlpha = st.alpha;
  const lab = useB ? "8 January 2025" : "15 December 2024";
  ctx.fillStyle = "rgba(5,8,14,0.74)";
  ctx.fillRect(x - 8, y - 8, 214, 56);
  text(ctx, lab, x, y + 8, { size: 19, weight: 650, family: SERIF });
  text(ctx, "Sentinel-2, Pine Island ice shelf", x, y + 32, { size: 12, color: INK2 });
  const a = clamp((st.track - 0.75) * 4);
  if (a > 0) {
    ctx.globalAlpha = st.alpha * a;
    const bh = 70, by = area.y + area.h - bh - 8, bw = Math.min(area.w - 4, 390), bx = area.x + 2;
    ctx.fillStyle = "rgba(5,8,14,0.82)";
    ctx.fillRect(bx, by, bw, bh);
    text(ctx, `${fmtInt(s.tracked_m)} m in ${s.days} days`, bx + 12, by + 28, { size: 22, weight: 650, family: SERIF, color: "#ffd166" });
    text(ctx, `≈ ${fmtInt(s.tracked_my)} m/yr · SHIVER datasets: 4,824–4,987 m/yr`, bx + 12, by + 52, { size: 12.5, color: INK });
  }
  ctx.restore();
}

// ------------------------------------------------------------------ catalogue of epochs

export function drawCatalog(ctx, st, d, area) {
  if (st.alpha <= 0.003) return;
  const cat = d.epochs;
  const a = st.alpha;
  ctx.save();
  ctx.globalAlpha = a;
  const narrow = area.w < 620;
  const labW = narrow ? 112 : 150;
  const X0 = area.x + labW, X1 = area.x + area.w - 6;
  const Y0 = 1960, Y1 = 2027;
  const xOf = (y) => X0 + ((y - Y0) / (Y1 - Y0)) * (X1 - X0);
  const groups = [["ANTARCTICA", cat.sheets.antarctica], ["GREENLAND", cat.sheets.greenland]];
  const nRows = cat.sheets.antarctica.length + cat.sheets.greenland.length;
  const top = area.y + 66;
  const rowH = (area.h - 66 - 66) / nRows;
  const sweep = st.sweep;

  let seen = 0, seenData = 0;
  let y = top + 14;
  // year grid
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  for (let yr = 1960; yr <= 2020; yr += 10) {
    const x = xOf(yr);
    ctx.beginPath();
    ctx.moveTo(x, top); ctx.lineTo(x, area.y + area.h - 22);
    ctx.stroke();
    text(ctx, String(yr), x, area.y + area.h - 7, { size: 11, color: MUTED, align: "center" });
  }
  groups.forEach(([name, rows], gi) => {
    text(ctx, name, area.x, y - 3, { size: 10.5, weight: 700, color: INK2 });
    y += 2;
    for (const r of rows) {
      const c = FAMILY[r.family].color;
      const on = sweep >= r.y0[0];
      if (on) seenData++;
      const la = clamp((sweep - r.y0[0]) / 0.8);
      text(ctx, r.name.replace(/_/g, " "), X0 - 8, y + rowH / 2, { size: Math.min(10.5, rowH * 0.92), color: INK2, align: "right", base: "middle", alpha: 0.3 + 0.7 * la });
      ctx.fillStyle = c;
      ctx.globalAlpha = a * (r.n > 300 ? 0.32 : 0.62);
      const h = Math.max(2.5, rowH - 2);
      for (let i = 0; i < r.y0.length; i++) {
        if (r.y0[i] > sweep) break;
        const e = Math.min(sweep, r.y1[i]);
        const x0 = xOf(r.y0[i]);
        ctx.fillRect(x0, y + (rowH - h) / 2, Math.max(1.2, xOf(e) - x0), h);
        seen++;
      }
      ctx.globalAlpha = a;
      y += rowH;
    }
    y += gi === 0 ? 14 : 0;
  });

  // sweep line
  if (sweep < Y1 - 0.5) {
    const x = xOf(sweep);
    ctx.strokeStyle = "#ffd166";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, top); ctx.lineTo(x, area.y + area.h - 22);
    ctx.stroke();
  }
  // counters
  const big = narrow ? 30 : 38;
  text(ctx, fmtInt(seen), area.x, area.y + big, { size: big, weight: 650, family: SERIF, color: "#ffd166" });
  ctx.font = `650 ${big}px ${SERIF}`;
  const w1 = ctx.measureText(fmtInt(8127)).width;
  text(ctx, "velocity fields", area.x + w1 + 10, area.y + big - 2, { size: 13, color: INK2 });
  ctx.font = `13px ${SANS}`;
  const w2 = ctx.measureText("velocity fields").width;
  const x3 = area.x + w1 + w2 + 34;
  text(ctx, String(seenData), x3, area.y + big, { size: big, weight: 650, family: SERIF, color: "#ffd166" });
  ctx.font = `650 ${big}px ${SERIF}`;
  text(ctx, "datasets", x3 + ctx.measureText("43").width + 10, area.y + big - 2, { size: 13, color: INK2 });
  text(ctx, String(Math.min(2026, Math.floor(sweep))), area.x + area.w, area.y + big, { size: big, weight: 650, family: SERIF, color: INK, align: "right" });
  ctx.restore();
}

// ------------------------------------------------------------------ Pine Island tiles, stack and chunks

const TILES = [
  { pick: (d) => d.manifest.chips.old.find((f) => f.name === "Scambos_PIG87"), res: "500 m", name: "Scambos PIG87" },
  { pick: (d) => d.frames.find((f) => f.k === 3), res: "500 m", name: "Joughin PIG ERS" },
  { pick: (d) => d.frames.find((f) => f.k === 40), res: "450 m", name: "MEaSUREs ASE" },
  { pick: (d) => d.frames.find((f) => f.k === 49), res: "500 m", name: "Joughin TSX" },
  { pick: (d) => d.frames.find((f) => f.k === 47), res: "120 m", name: "ITS_LIVE annual" },
  { pick: (d) => d.frames.find((f) => f.k === 106), res: "250 m", name: "SID annual" },
];

const fmtPeriod = (f) => {
  const a = f.start.slice(0, 4), b = f.end.slice(0, 4);
  return a === b ? a : `${a}–${b.slice(2)}`;
};

// A slice of the data cube at height z (0 to 1), u and v running -0.5 to 0.5 across the tile.
// tilt 0 looks straight down, as on the map; tilt 1 looks at the stack from the side.
function iso(C, u, v, z) {
  const th = lerp(0, -0.62, C.tilt), k = lerp(1, 0.56, C.tilt);
  const x = u * Math.cos(th) - v * Math.sin(th);
  const y = u * Math.sin(th) + v * Math.cos(th);
  return [C.cx + x * C.S, C.cy + y * C.S * k - z * C.H * C.tilt];
}

function drawSlice(ctx, img, C, z, alpha) {
  const [ox, oy] = iso(C, -0.5, -0.5, z);
  const [ax, ay] = iso(C, 0.5, -0.5, z);
  const [bx, by] = iso(C, -0.5, 0.5, z);
  const n = img.naturalWidth;
  const r = ctx.__dpr;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.setTransform((r * (ax - ox)) / n, (r * (ay - oy)) / n, (r * (bx - ox)) / n, (r * (by - oy)) / n, r * ox, r * oy);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

function poly(ctx, pts) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  ctx.closePath();
}

// A wireframe (and faint fill) box in the cube's space
function box3(ctx, C, u0, u1, v0, v1, z0, z1, color, alpha, fill = 0.14) {
  if (alpha <= 0.003) return;
  const P = (u, v, z) => iso(C, u, v, z);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.7;
  const faces = [
    [P(u0, v1, z0), P(u1, v1, z0), P(u1, v1, z1), P(u0, v1, z1)],
    [P(u1, v1, z0), P(u1, v0, z0), P(u1, v0, z1), P(u1, v1, z1)],
    [P(u0, v0, z1), P(u1, v0, z1), P(u1, v1, z1), P(u0, v1, z1)],
  ];
  for (const f of faces) {
    poly(ctx, f);
    ctx.globalAlpha = alpha * fill;
    ctx.fill();
    ctx.globalAlpha = alpha;
    ctx.stroke();
  }
  ctx.restore();
}

export function cubeLayout(area, st) {
  // Flat, the tile matches the map. Tilted, the whole stack fits above the store cards when they show.
  const cardH = Math.min(area.h * 0.36, 176) + 12;
  const avail = area.h - cardH * st.lift;
  const footprint = 0.56 * 1.395; // screen height of the tilted square, per unit S
  const S1 = Math.min(avail / (footprint + 0.8), (area.w - 76) / 1.395);
  const S0 = Math.min(area.w, area.h) * 0.6;
  const cy1 = area.y + avail - (S1 * footprint) / 2;
  return {
    S: lerp(S0, S1, st.tilt),
    H: S1 * 0.8,
    tilt: st.tilt,
    cx: area.x + area.w / 2 - 14 * st.tilt,
    cy: lerp(area.y + area.h / 2, cy1, st.tilt),
  };
}

export function drawCube(ctx, st, d, area) {
  if (st.alpha <= 0.003) return null;
  const C = cubeLayout(area, st);
  const fr = d.frames;
  ctx.save();
  ctx.globalAlpha = st.alpha;

  // the scattered tiles of the "problem" beat
  if (st.scatter > 0.001) {
    const narrow = area.w < 620;
    const cols = narrow ? 2 : 3, rows = narrow ? 3 : 2;
    const gapY = 34;
    const tw = Math.min((area.w - 16 * (cols - 1)) / cols, (area.h - 10 - gapY * rows) / rows);
    const gridW = cols * tw + (cols - 1) * 16;
    const x0 = area.x + (area.w - gridW) / 2;
    const y0 = area.y + (area.h - rows * (tw + gapY)) / 2;
    TILES.forEach((T, i) => {
      const f = T.pick(d);
      const col = i % cols, row = Math.floor(i / cols);
      const homeX = x0 + col * (tw + 16) + tw / 2, homeY = y0 + row * (tw + gapY) + tw / 2;
      const jitter = [-0.03, 0.022, -0.016, 0.03, -0.024, 0.018][i];
      const appear = smooth(ramp(st.scatter, i * 0.07, 0.35 + i * 0.07));
      const gather = st.gather;
      const px = lerp(homeX, C.cx, gather), py = lerp(homeY, C.cy, gather);
      const size = lerp(tw, C.S, gather);
      const rot = lerp(jitter, 0, gather);
      ctx.save();
      ctx.globalAlpha = st.alpha * appear * (1 - clamp(st.gatherFade));
      ctx.translate(px, py);
      ctx.rotate(rot);
      ctx.fillStyle = "#0b1420";
      ctx.fillRect(-size / 2, -size / 2, size, size);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(f.img, -size / 2, -size / 2, size, size);
      ctx.strokeStyle = "rgba(255,255,255,0.28)";
      ctx.lineWidth = 1;
      ctx.strokeRect(-size / 2, -size / 2, size, size);
      ctx.rotate(-rot);
      if (gather < 0.05) {
        text(ctx, T.name, -size / 2, size / 2 + 15, { size: 12, weight: 600 });
        text(ctx, `${fmtPeriod(f)} · ${T.res}`, -size / 2, size / 2 + 29, { size: 11, color: INK2 });
      }
      ctx.restore();
    });
  }

  // the stack, oldest at the bottom
  if (st.stack > 0.001) {
    const y0 = fr[0].y, y1 = fr[fr.length - 1].y;
    const zOf = (y) => (y - y0) / (y1 - y0);
    fr.forEach((f, i) => {
      const a = clamp(st.stack * fr.length - i * (1 - 1 / fr.length));
      if (a <= 0) return;
      const glow = st.slab > 0.01 ? (i === st.slabIndex ? 1 : 1 - 0.75 * st.slab) : 1;
      drawSlice(ctx, f.img, C, zOf(f.y), st.alpha * a * (st.tilt > 0.3 ? 0.92 : 1) * glow * (1 - 0.65 * st.ghost));
    });
    // time axis on the corner of the stack
    const axA = st.tilt * st.axis;
    if (axA > 0.01) {
      const [ax0, ay0] = iso(C, 0.5, 0.5, 0), [ax1, ay1] = iso(C, 0.5, 0.5, 1);
      ctx.save();
      ctx.globalAlpha = st.alpha * axA;
      ctx.strokeStyle = INK2;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ax0, ay0); ctx.lineTo(ax1, ay1);
      ctx.stroke();
      for (const yr of [1995, 2005, 2015, 2024]) {
        const z = zOf(yr);
        const [tx, ty] = iso(C, 0.5, 0.5, z);
        ctx.beginPath();
        ctx.moveTo(tx, ty); ctx.lineTo(tx + 6, ty);
        ctx.stroke();
        text(ctx, String(yr), tx + 9, ty, { size: 11.5, color: INK2, base: "middle" });
      }
      ctx.restore();
    }
    // chunk shapes, to scale for the 128 km tile
    const km = d.manifest.chips.bbox[1] - d.manifest.chips.bbox[0];
    const u = (d.manifest.chips.point[0] - d.manifest.chips.bbox[0]) / km - 0.5;
    const v = (d.manifest.chips.bbox[3] - d.manifest.chips.point[1]) / km - 0.5;
    const tw = 12.8 / km / 2;
    box3(ctx, C, u - tw, u + tw, v - tw, v + tw, 0, 1.04, "#ffd166", st.alpha * st.tower, 0.2);
    const bw = 51.2 / km / 2;
    box3(ctx, C, 0.04 - bw, 0.04 + bw, 0.06 - bw, 0.06 + bw, 0.34, 0.34 + 300 / 2809, "#6fe6ff", st.alpha * st.block, 0.22);
    if (st.slab > 0.003) {
      const z = zOf(fr[st.slabIndex].y);
      const w = 204.8 / km / 2;
      ctx.save();
      ctx.globalAlpha = st.alpha * st.slab;
      poly(ctx, [iso(C, -w, -w, z), iso(C, w, -w, z), iso(C, w, w, z), iso(C, -w, w, z)]);
      ctx.strokeStyle = "#ff8fb8";
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();
  return C;
}

export function drawStoreCards(ctx, st, d, area) {
  const a = st.cards;
  if (a <= 0.01) return;
  const CH = d.manifest.chunks;
  const rows = [
    { key: "timeseries", label: "Towers", shape: "64 × 64 × all epochs", color: "#ffd166", on: st.tower },
    { key: "cubed", label: "Blocks", shape: "256 × 256 × 300", color: "#6fe6ff", on: st.block },
    { key: "spatial", label: "Slabs", shape: "1024 × 1024 × 1", color: "#ff8fb8", on: st.slab },
  ];
  const h = Math.min(area.h * 0.36, 176);
  const y0 = area.y + area.h - h;
  ctx.save();
  ctx.globalAlpha = a;
  text(ctx, "To read one 6 km Pine Island time series", area.x, y0 + 4, { size: 12.5, weight: 600, color: INK });
  const rowH = (h - 16) / 3;
  const barMax = area.w - (area.w < 620 ? 150 : 190);
  rows.forEach((r, i) => {
    const y = y0 + 16 + i * rowH;
    const c = CH[r.key];
    const mb = c.bytes / 1e6;
    const grow = st.bars[i];
    const lit = 0.45 + 0.55 * clamp(r.on * 2);
    ctx.globalAlpha = a * lit;
    text(ctx, r.label, area.x, y + 14, { size: 13.5, weight: 650, color: r.color });
    text(ctx, r.shape, area.x, y + 29, { size: 10.5, color: MUTED });
    const bx = area.x + (area.w < 620 ? 124 : 150);
    const w = Math.max(3, (barMax * grow * mb) / 614);
    ctx.fillStyle = r.color;
    ctx.fillRect(bx, y + 5, w, 11);
    const reqs = c.requests === 1 ? "1 read" : `${fmtInt(c.requests)} reads`;
    text(ctx, `${reqs} · ${mb >= 100 ? fmtInt(mb) : mb.toFixed(mb < 10 ? 1 : 0)} MB`, bx, y + 30, { size: 12, weight: 600, alpha: clamp(grow * 3) });
    ctx.globalAlpha = a;
  });
  ctx.restore();
}

// ------------------------------------------------------------------ time-series charts

export function drawChart(ctx, st, ts, area, d) {
  if (st.alpha <= 0.003) return;
  ctx.save();
  ctx.globalAlpha = st.alpha;
  const narrow = area.w < 620;
  const left = 46, right = 10, bottom = 24, top = st.top ?? 8;
  const X0 = area.x + left, X1 = area.x + area.w - right, Y0 = area.y + top, Y1 = area.y + area.h - bottom - (st.legendH ?? 44);
  const [xa, xb] = st.xlim, [ya, yb] = st.ylim;
  const xOf = (x) => X0 + ((x - xa) / (xb - xa)) * (X1 - X0);
  const yOf = (v) => Y1 - ((v - ya) / (yb - ya)) * (Y1 - Y0);
  // axes
  const step = st.ystep;
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  for (let v = Math.ceil(ya / step) * step; v <= yb; v += step) {
    const y = yOf(v);
    ctx.beginPath();
    ctx.moveTo(X0, y); ctx.lineTo(X1, y);
    ctx.stroke();
    text(ctx, fmtInt(v), X0 - 6, y, { size: 11, color: INK2, align: "right", base: "middle" });
  }
  text(ctx, "m/yr", X0 - 6, Y0 - 1 + (top > 16 ? -8 : 8), { size: 10.5, color: MUTED, align: "right" });
  const xstep = xb - xa > 36 ? 10 : xb - xa > 12 ? 5 : 2;
  for (let v = Math.ceil(xa / xstep) * xstep; v <= xb; v += xstep) {
    const x = xOf(v);
    ctx.beginPath();
    ctx.moveTo(x, Y1); ctx.lineTo(x, Y1 + 5);
    ctx.stroke();
    text(ctx, String(v), x, Y1 + 18, { size: 11.5, color: INK2, align: "center" });
  }
  // points, clipped to the plot
  ctx.save();
  ctx.beginPath();
  ctx.rect(X0, Y0 - 6, X1 - X0, Y1 - Y0 + 8);
  ctx.clip();
  const srcAlpha = ts.sources.map((s) => st.show(s));
  const R = st.r ?? 2.1;
  for (let i = 0; i < ts.y.length; i++) {
    const k = ts.k[i], al = srcAlpha[k];
    if (al <= 0.01 || ts.y[i] > st.sweep) continue;
    const x = xOf(ts.y[i]), y = yOf(ts.s[i]);
    ctx.globalAlpha = st.alpha * al * (ts.sources[k].n > 300 ? 0.72 : 1);
    ctx.fillStyle = FAMILY[ts.sources[k].family].color;
    ctx.beginPath();
    ctx.arc(x, y, ts.days[i] > 300 ? R + 0.8 : R, 0, 6.3);
    ctx.fill();
  }
  ctx.restore();
  ctx.globalAlpha = st.alpha;
  if (st.sweep < xb) {
    const x = xOf(st.sweep);
    ctx.strokeStyle = "rgba(255,209,102,0.7)";
    ctx.beginPath();
    ctx.moveTo(x, Y0); ctx.lineTo(x, Y1);
    ctx.stroke();
  }
  // legend: families in the data
  const fams = [...new Set(ts.sources.map((s) => s.family))];
  let lx = X0 - 40, ly = Y1 + 36;
  for (const f of fams) {
    const n = ts.sources.filter((s) => s.family === f).reduce((m, s) => Math.max(m, st.show(s)), 0);
    const lab = FAMILY[f].label;
    ctx.font = `11.5px ${SANS}`;
    const w = ctx.measureText(lab).width + 20;
    if (lx + w > area.x + area.w) { lx = X0 - 40; ly += 17; }
    ctx.globalAlpha = st.alpha * (0.25 + 0.75 * n);
    ctx.fillStyle = FAMILY[f].color;
    ctx.beginPath();
    ctx.arc(lx + 4, ly - 4, 3.5, 0, 6.3);
    ctx.fill();
    text(ctx, lab, lx + 12, ly, { size: 11.5, color: INK });
    lx += w;
  }
  ctx.globalAlpha = st.alpha;
  // annotations
  for (const A of st.notes || []) {
    if (A.alpha <= 0.01) continue;
    const x = xOf(A.x), y = yOf(A.y);
    ctx.save();
    ctx.globalAlpha = st.alpha * A.alpha;
    const tx = x + (A.dx ?? 0), ty = y + (A.dy ?? -18);
    ctx.font = `650 ${A.size ?? 15}px ${SERIF}`;
    const tw = ctx.measureText(A.text).width;
    const bx = A.align === "right" ? tx - tw - 8 : A.align === "center" ? tx - tw / 2 - 4 : tx - 4;
    ctx.fillStyle = "rgba(5,8,14,0.72)";
    ctx.fillRect(bx, ty - (A.size ?? 15) - 2, tw + 8, (A.size ?? 15) + 7);
    text(ctx, A.text, A.align === "right" ? tx - 4 : A.align === "center" ? tx : tx, ty, { size: A.size ?? 15, weight: 650, family: SERIF, color: A.color ?? "#ffd166", align: A.align ?? "left" });
    ctx.restore();
  }
  // headline stat
  if (st.head) {
    text(ctx, st.head, X0 + 4, Y0 + 13, { size: narrow ? 13 : 14, weight: 650, color: INK, alpha: st.headAlpha ?? 1 });
    if (st.sub) text(ctx, st.sub, X0 + 4, Y0 + 30, { size: 11.5, color: INK2, alpha: st.headAlpha ?? 1 });
  }
  ctx.restore();
}

// The glacier inset above the Pine Island chart: follows the chart's time cursor
export function drawFlipInset(ctx, st, d, rect) {
  if (st.alpha <= 0.01) return;
  const fr = d.frames;
  const usable = fr.filter((f) => f.cov > 0.45);
  let f = usable[0];
  for (const c of usable) if (c.y <= st.year) f = c;
  ctx.save();
  ctx.globalAlpha = st.alpha;
  ctx.fillStyle = "#0b1420";
  ctx.fillRect(rect.x, rect.y, rect.s, rect.s);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(f.img, rect.x, rect.y, rect.s, rect.s);
  ctx.strokeStyle = "rgba(255,255,255,0.3)";
  ctx.strokeRect(rect.x, rect.y, rect.s, rect.s);
  const km = d.manifest.chips.bbox[1] - d.manifest.chips.bbox[0];
  const px = rect.x + ((d.manifest.chips.point[0] - d.manifest.chips.bbox[0]) / km) * rect.s;
  const py = rect.y + ((d.manifest.chips.bbox[3] - d.manifest.chips.point[1]) / km) * rect.s;
  const b = (6 / km) * rect.s;
  ctx.strokeStyle = "#ffd166";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(px - b / 2, py - b / 2, b, b);
  const tx = rect.x + rect.s + 12;
  text(ctx, fmtPeriod(f), tx, rect.y + 22, { size: 24, weight: 650, family: SERIF });
  text(ctx, f.name.replace(/_/g, " "), tx, rect.y + 41, { size: 12, color: FAMILY[f.family].color, weight: 600 });
  text(ctx, "Pine Island Glacier, 128 km across", tx, rect.y + 59, { size: 11.5, color: INK2 });
  text(ctx, "Yellow box: the 6 km box charted below", tx, rect.y + 75, { size: 11.5, color: INK2 });
  ctx.restore();
}

// ------------------------------------------------------------------ the app and the closing credit

export function drawApp(ctx, st, d, area) {
  if (st.alpha <= 0.003) return;
  const img = d.app;
  const narrow = area.w < 620;
  const w = area.w;
  const h = (w * img.naturalHeight) / img.naturalWidth;
  const y = area.y + (narrow ? 4 : Math.max(0, (area.h - h - 150) / 2)) + (1 - st.alpha) * 14;
  ctx.save();
  ctx.globalAlpha = st.alpha;
  ctx.drawImage(img, area.x, y, w, h);
  ctx.strokeStyle = "rgba(255,255,255,0.25)";
  ctx.strokeRect(area.x, y, w, h);
  const rows = [
    ["1.4 s", "time series", "90% of server responses, 100 simulated users"],
    ["110 ms", "velocity field", "any epoch, from the Zarr store"],
    ["140 ms", "speed change", "difference of any two epochs"],
  ];
  const ry = y + h + 34;
  const rh = Math.min(38, (area.y + area.h - ry) / 3);
  rows.forEach((r, i) => {
    const a = clamp(st.stats * 3 - i);
    const yy = ry + i * rh;
    text(ctx, r[0], area.x, yy, { size: narrow ? 21 : 24, weight: 650, family: SERIF, color: "#ffd166", alpha: a });
    text(ctx, r[1], area.x + (narrow ? 88 : 100), yy - 6, { size: 13, weight: 650, alpha: a });
    text(ctx, r[2], area.x + (narrow ? 88 : 100), yy + 9, { size: 11.5, color: INK2, alpha: a });
  });
  ctx.restore();
}

export function drawCreditList(ctx, st, d, area) {
  if (st.alpha <= 0.003) return;
  const all = [...d.epochs.sheets.antarctica, ...d.epochs.sheets.greenland].map((r) => r);
  const cols = area.w < 620 ? 2 : 3;
  const colW = area.w / cols;
  const lh = 15.2;
  const perCol = Math.ceil(all.length / cols);
  const h = perCol * lh;
  const y0 = area.y + Math.max(0, (area.h - h) * 0.3);
  ctx.save();
  all.forEach((r, i) => {
    const c = Math.floor(i / perCol), row = i % perCol;
    const a = clamp(st.reveal * all.length * 1.05 - i);
    text(ctx, r.name.replace(/_/g, " "), area.x + c * colW + 12, y0 + row * lh, { size: 11.8, color: INK2, alpha: st.alpha * a });
    ctx.globalAlpha = st.alpha * a;
    ctx.fillStyle = FAMILY[r.family].color;
    ctx.beginPath();
    ctx.arc(area.x + c * colW + 4, y0 + row * lh - 4, 2.6, 0, 6.3);
    ctx.fill();
    ctx.globalAlpha = 1;
  });
  ctx.restore();
}
