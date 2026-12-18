// Screenshot the scroll page at a given size, one image per beat, and report console errors.
//   node scripts/page_shots.mjs OUT_DIR WIDTH HEIGHT [beat,beat,...]
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [OUT, W, H, list] = process.argv.slice(2);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webp": "image/webp" };
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  try {
    const body = await readFile(path.join(ROOT, decodeURIComponent(u.pathname === "/" ? "/index.html" : u.pathname)));
    res.writeHead(200, { "content-type": TYPES[path.extname(u.pathname)] || "text/html" }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
await mkdir(OUT, { recursive: true });
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--force-color-profile=srgb"] });
const p = await b.newPage({ viewport: { width: +W, height: +H }, deviceScaleFactor: 1 });
p.on("console", (m) => m.type() === "error" && console.error("console:", m.text()));
p.on("pageerror", (e) => console.error("pageerror:", e.message));
await p.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "load" });
await p.evaluate(() => window.__story.ready);
await p.waitForTimeout(800);
await p.screenshot({ path: path.join(OUT, "frame_hero.png") });
const beats = list ? list.split(",") : await p.$$eval(".step", (e) => e.map((s) => s.dataset.beat));
const stats = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, h: document.documentElement.scrollHeight }));
console.log(stats);
let i = 0;
for (const id of beats) {
  for (const f of [0.25, 0.75]) {
    await p.evaluate(([id, f]) => {
      const s = document.querySelector(`.step[data-beat="${id}"]`);
      const r = s.getBoundingClientRect();
      const line = innerWidth >= 900 ? innerHeight * 0.72 : innerHeight * 0.56 + 14;
      scrollTo(0, r.top + scrollY + r.height * f - line);
    }, [id, f]);
    await p.waitForTimeout(900);
    await p.screenshot({ path: path.join(OUT, `frame_${String(i++).padStart(2, "0")}_${id}.png`) });
  }
}
await p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
await p.waitForTimeout(500);
await p.screenshot({ path: path.join(OUT, "frame_zend.png") });
await b.close();
server.close();
