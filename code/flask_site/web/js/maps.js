// OpenLayers maps in Antarctic Polar Stereographic (EPSG:3031). The imagery and DEM maps share one
// view, so zooming in on one place in one view of the Satellite data panel keeps it in the other.
import { css, hashPart, onTheme, saveHash, state } from "./util.js";

proj4.defs("EPSG:3031", "+proj=stere +lat_0=-90 +lat_ts=-71 +lon_0=0 +k=1 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs +type=crs");
ol.proj.proj4.register(proj4);
export const PROJ = ol.proj.get("EPSG:3031");

let manifest;
export let view;
const overlays = [];

export function setupMaps(m) {
  if (view) return;
  manifest = m;
  const [x0, y0, x1, y1] = m.aoi.bounds;
  const pad = 15000;
  view = new ol.View({
    projection: PROJ,
    center: [(x0 + x1) / 2, (y0 + y1) / 2],
    resolution: 40,
    extent: [x0 - pad, y0 - pad, x1 + pad, y1 + pad],
    constrainOnlyCenter: true,
    maxResolution: 200,
    minResolution: 0.5,
  });
  const v = (state.params.get("v") || "").split(",").map(Number);
  if (v.length === 3 && v.every(Number.isFinite)) { view.setCenter([v[0], v[1]]); view.setResolution(v[2]); }
  else view.set("fitPending", true);
  view.on("change", () => saveHash());
  hashPart("map", () => {
    if (state.tab !== "satellite") return {};
    const c = view.getCenter();
    return { v: `${Math.round(c[0])},${Math.round(c[1])},${view.getResolution().toFixed(2)}` };
  });
  onTheme(() => overlays.forEach((l) => l.changed()));
}

function overlayStyle(feature) {
  const ink = css("--ink"), surface = css("--surface");
  if (feature.get("kind") === "outline") {
    return new ol.style.Style({ stroke: new ol.style.Stroke({ color: ink, width: 1.25, lineDash: null }) });
  }
  return new ol.style.Style({
    image: new ol.style.Circle({ radius: 6, fill: new ol.style.Fill({ color: css("--s8") }), stroke: new ol.style.Stroke({ color: surface, width: 2 }) }),
    text: new ol.style.Text({
      text: feature.get("name"), offsetX: 10, textAlign: "left", font: "600 12px system-ui, sans-serif",
      fill: new ol.style.Fill({ color: ink }), stroke: new ol.style.Stroke({ color: surface, width: 3 }),
    }),
  });
}

/** The Flask outline and the Flask 1 site, drawn over everything. */
export function overlayLayer() {
  const outline = new ol.Feature({ geometry: new ol.geom.Polygon([manifest.aoi.vertices]), kind: "outline" });
  const site = new ol.Feature({ geometry: new ol.geom.Point(manifest.aoi.flask1), kind: "site", name: "Flask 1 (AWS, camera)" });
  const layer = new ol.layer.Vector({ source: new ol.source.Vector({ features: [outline, site] }), style: overlayStyle, zIndex: 50 });
  overlays.push(layer);
  return layer;
}

const toLonLat = (c) => ol.proj.transform(c, PROJ, "EPSG:4326");
export function formatLonLat(c) {
  const [lon, lat] = toLonLat(c);
  return `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? "S" : "N"}, ${Math.abs(lon).toFixed(4)}° ${lon < 0 ? "W" : "E"}`;
}

export function makeMap(target, layers) {
  const map = new ol.Map({
    target,
    layers: [...layers, overlayLayer()],
    view,
    // on phones the long imagery credit would cover the map; it is repeated in the sidebar
    controls: ol.control.defaults.defaults({ attributionOptions: matchMedia("(max-width: 700px)").matches ? { collapsible: true, collapsed: true } : { collapsible: false } }).extend([
      new ol.control.ScaleLine({ units: "metric" }),
      new ol.control.MousePosition({
        projection: PROJ,
        coordinateFormat: (c) => `${formatLonLat(c)}  ·  x ${Math.round(c[0])}, y ${Math.round(c[1])}`,
        placeholder: "", className: "ol-mouse-position",
      }),
    ]),
  });
  // Fit Flask into the first map that has a size (unless a shared link set the view)
  const fit = () => {
    const size = map.getSize();
    if (!view.get("fitPending") || !size || !size[0] || !size[1]) return false;
    view.fit(manifest.aoi.bounds, { size, padding: [20, 20, 20, 20] });
    view.set("fitPending", false);
    return true;
  };
  if (!fit()) {
    const key = map.on("change:size", () => { if (fit()) ol.Observable.unByKey(key); });
  }
  return map;
}
