// Screenshot the live SHIVER app with Pine Island selected, for the "tool" beat.
import { chromium } from "playwright-core";
const b = await chromium.launch({ channel: "chrome", headless: true });
const p = await b.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 });
await p.goto("https://shiver-ice-velocity.github.io/SHIVER/map?reg=Antarctica&z=5&c=-75.2051,-99.6068&p=-75.1908,-99.4736,500", { waitUntil: "load" });
await p.waitForTimeout(12000);
// dismiss the tour and cookie notice, however late they appear
for (let i = 0; i < 4; i++) {
  for (const name of ["Decline", "Skip Tour"]) {
    const el = p.getByRole("button", { name, exact: true });
    if (await el.count()) await el.first().click({ timeout: 2000 }).catch(() => {});
  }
  await p.waitForTimeout(1500);
}
await p.screenshot({ path: process.argv[2] });
await b.close();
