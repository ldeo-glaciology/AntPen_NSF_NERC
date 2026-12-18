// Record the Flask 1 spring-weather page's playback as an MP4.
//
// Drives headless Chrome over the DevTools protocol (no packages needed, Node 22+), steps the page's
// time cursor frame by frame, screenshots each frame, and encodes them with ffmpeg.
//
//   node code/aws/flask1_page_video.mjs [dark|light]
//
// Reads presentations/flask1_spring_2026/{index.html,data.json,img/} (built by flask1_spring_page.py)
// and writes presentations/flask1_spring_2026/flask1_spring_2026[_light].mp4.
// Set FFMPEG to choose the ffmpeg binary (default: the pdem_tools env's, else ffmpeg on the PATH).

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const scheme = process.argv[2] === "light" ? "light" : "dark";
const PAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../presentations/flask1_spring_2026");
const OUT = join(PAGE_DIR, scheme === "dark" ? "flask1_spring_2026.mp4" : "flask1_spring_2026_light.mp4");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const envFfmpeg = join(homedir(), ".local/share/mamba/envs/pdem_tools/bin/ffmpeg");
const FFMPEG = process.env.FFMPEG || (existsSync(envFfmpeg) ? envFfmpeg : "ffmpeg");

const PORT = 9333, W = 1600, H = 900, DPR = 1.2, FPS = 30; // 1920x1080 output
const HOLD_START = 1.0, RUN = 33, HOLD_END = 3.0; // seconds

// A copy of the page wrapped in the skeleton the Artifact publish adds, with data.json inlined
// (fetch() can't read file:// URLs) and the interactive controls hidden.
const work = mkdtempSync(join(tmpdir(), "flask1-video-"));
const data = readFileSync(join(PAGE_DIR, "data.json"), "utf8");
const TOTAL = JSON.parse(data).hours_total;
const page = join(work, "page.html");
writeFileSync(page, [
  "<!doctype html><html><head><meta charset=\"utf-8\">",
  `<base href="${pathToFileURL(PAGE_DIR).href}/">`,
  "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">",
  "<style>:root{color-scheme:light}body{margin:0;font:14px system-ui}img{max-width:100%}[hidden]{display:none!important}",
  "#play{visibility:hidden}.strip-wrap .unit{display:none}</style>",
  `<script>const __D=${data};const __f=window.fetch;window.fetch=(u,o)=>String(u).endsWith("data.json")?Promise.resolve(new Response(JSON.stringify(__D))):__f(u,o);</script>`,
  "</head><body>", readFileSync(join(PAGE_DIR, "index.html"), "utf8"), "</body></html>",
].join("\n"));

const chrome = spawn(CHROME, [
  "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(work, "profile")}`,
  "--hide-scrollbars", `--window-size=${W},${H}`, "--no-first-run", "--no-default-browser-check", "about:blank",
], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === "page"); } catch {}
  }
  if (!target) throw new Error("Chrome did not start");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let nextId = 1;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const msg = JSON.parse(e.data);
    if (!msg.id || !pending.has(msg.id)) return;
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
  });
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = nextId++;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };

  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: DPR, mobile: false });
  // Reduced motion makes the image swaps instant, so every frame is deterministic.
  await send("Emulation.setEmulatedMedia", { features: [
    { name: "prefers-color-scheme", value: scheme }, { name: "prefers-reduced-motion", value: "reduce" },
  ] });
  await send("Page.navigate", { url: pathToFileURL(page).href });
  await sleep(1500);
  await evaluate(`(async () => {
    await document.fonts.ready;
    for (let i = 0; i < 100 && !document.querySelector("#svg-snow path"); i++) await new Promise((r) => setTimeout(r, 100));
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
  })()`);

  const go = (h) => evaluate(`(async () => {
    const s = document.getElementById("scrolly");
    const top = s.getBoundingClientRect().top + scrollY, span = s.offsetHeight - innerHeight;
    window.scrollTo(0, top + (${h} / ${TOTAL}) * span);
    for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
    const img = [...document.querySelectorAll("#sat-frame img")].find((i) => i.style.opacity !== "0");
    if (img && !img.complete) await img.decode().catch(() => {});
  })()`);

  const n0 = Math.round(HOLD_START * FPS), n1 = Math.round(RUN * FPS), n2 = Math.round(HOLD_END * FPS);
  const hours = [...Array(n0).fill(0), ...Array.from({ length: n1 }, (_, i) => (i / (n1 - 1)) * TOTAL), ...Array(n2).fill(TOTAL)];
  for (const [k, h] of hours.entries()) {
    await go(h);
    const shot = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(work, `f${String(k).padStart(5, "0")}.png`), Buffer.from(shot.data, "base64"));
    if (k % 150 === 0) console.log(`frame ${k}/${hours.length}`);
  }
  ws.close();

  const enc = spawnSync(FFMPEG, [
    "-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(work, "f%05d.png"),
    "-c:v", "libx264", "-crf", "18", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", OUT,
  ], { stdio: "inherit" });
  if (enc.status !== 0) throw new Error(`ffmpeg failed (${FFMPEG})`);
  console.log(`wrote ${OUT}`);
} finally {
  chrome.kill();
  rmSync(work, { recursive: true, force: true });
}
