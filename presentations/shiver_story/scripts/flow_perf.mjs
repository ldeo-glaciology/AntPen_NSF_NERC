// Frame rate of the scroller while the flow lines are on screen, in Chrome on this machine.
//   node scripts/flow_perf.mjs [OUT_PNG]     desktop at 1440x900 and a throttled phone at 390x844
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webp": "image/webp" };
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  try {
    const body = await readFile(path.join(ROOT, u.pathname === "/" ? "/index.html" : decodeURIComponent(u.pathname)));
    res.writeHead(200, { "content-type": TYPES[path.extname(u.pathname)] || "text/html" }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/?t=4`;
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
for (const [name, w, h, dpr, throttle] of [["desktop", 1440, 900, 2, 1], ["phone (CPU ÷4)", 390, 844, 2, 4]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.error("pageerror:", e.message));
  await p.goto(url, { waitUntil: "load" });
  await p.evaluate(() => window.__story.ready);
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
  await p.waitForTimeout(1500);
  const gaps = await p.evaluate(() => new Promise((done) => {
    const g = []; let last = performance.now(); const t0 = last;
    const f = (now) => { g.push(now - last); last = now; now - t0 < 5000 ? requestAnimationFrame(f) : done(g); };
    requestAnimationFrame(f);
  }));
  // script time per frame, which is what more lines cost; the 60 fps cap hides any headroom
  const js = await p.evaluate(async () => {
    const t0 = performance.now();
    for (let i = 0; i < 60; i++) await window.__story.renderAt(4 + i / 60);
    return (performance.now() - t0) / 60;
  });
  console.log(`${name}: script ${js.toFixed(1)} ms per frame`);
  gaps.sort((x, y) => x - y);
  const q = (f) => gaps[Math.floor(f * (gaps.length - 1))].toFixed(1);
  console.log(`${name}: ${(gaps.length / 5).toFixed(0)} fps, median ${q(0.5)} ms, p95 ${q(0.95)} ms`);
  if (process.argv[2] && throttle === 1) await p.screenshot({ path: process.argv[2] });
  if (process.argv[3] && throttle !== 1) await p.screenshot({ path: process.argv[3] });
  await ctx.close();
}
await b.close();
server.close();
