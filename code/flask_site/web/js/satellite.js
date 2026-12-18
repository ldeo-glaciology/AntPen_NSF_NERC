// Satellite data panel: the imagery view (imagery.js) and the elevation view (dem.js), one at a time, switched by
// the Imagery / DEMs buttons. Their maps share one view (maps.js), so the map stays put when switching.
// Each view starts the first time it is shown, so the DEM grids load only when someone looks at them.
import { bus, hashPart, saveHash, state } from "./util.js";

const VIEWS = { imagery: () => import("./imagery.js"), dem: () => import("./dem.js") };
const started = new Map();
let root, manifest;

function start(name) {
  if (!started.has(name)) started.set(name, VIEWS[name]().then((mod) => mod.init(root, manifest)));
  return started.get(name);
}

function layout() {
  for (const name of Object.keys(VIEWS)) {
    document.getElementById(`panel-${name}`).hidden = name !== state.sat;
    document.getElementById(`${name}-sub`).hidden = name !== state.sat;
  }
  for (const b of root.querySelectorAll(".sat-switch button")) b.classList.toggle("on", b.dataset.sat === state.sat);
}

async function show() {
  layout();
  const view = await start(state.sat);
  view?.show?.();
}

/** Show the imagery ("imagery") or elevation ("dem") view. */
export async function setView(name) {
  if (!VIEWS[name] || name === state.sat) return;
  state.sat = name;
  await show();
  saveHash();
  bus.dispatchEvent(new Event("sat-view"));
}

export async function init(el, m) {
  root = el;
  manifest = m;
  // links from before the panels were merged open with tab=imagery or tab=dem
  const p = state.params;
  state.sat = p.get("sat") === "dem" || p.get("tab") === "dem" ? "dem" : "imagery";
  for (const b of root.querySelectorAll(".sat-switch button")) b.addEventListener("click", () => setView(b.dataset.sat));
  hashPart("satellite", () => ({ sat: state.sat === "dem" ? "dem" : "" }));
  layout();
  return { show };
}
