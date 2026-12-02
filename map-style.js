// Seoul Scout base map: OpenStreetMap data (cut by build_basemap.py into data/seoul.pmtiles), in the colours people know
// from Kakao Map and Naver Map (D137).
// Only what helps a founder find their way is drawn: water, parks, roads, rail, buildings, stations and a few landmarks.
// Our own layers go in between (see app.js): neighborhood tints under the roads, outlines and store dots under the labels.

export const TINT_BEFORE = "landcover";        // neighborhood tints sit under parks, woods, water, every road and building (D94; round 5: a tint over the river read as brown stripes)
export const OUTLINE_BEFORE = "label-water";   // neighborhood outlines sit under every label
export const DOTS_BEFORE = "stations-dot";     // store dots sit under the station labels

// The colours that do not change: the ground outside Seoul, the roads below motorways, rail, buildings and labels
const COLORS = {
  outside: "#f4f5f3", road: "#ffffff", roadCasing: "#e2e0da", rail: "#c9cbc6",
  building: "#ecebe7", buildingLine: "#dcdad5", text: "#6a6d71", textStrong: "#3a3c3f", halo: "#ffffff",
};
export const WATER_HATCH = "water-hatch";

// D137 (12/2 note, a must): woods and parks green, motorways yellow, rivers blue, homes beige, like Kakao Map and Naver
// Map. "full" is the plain map and an opened area (D112: no data there). "calm" is under a map view, where blue is the
// data: the same colours go pale, and water turns grey and hatched again (D111), so blue means only the data.
export const PALETTES = {
  full: { land: "#f6f6f3", homes: "#f3ead8", green: "#cde6bd", water: "#a8d3f0", waterPattern: null, waterLine: "#84bce3",
          stream: "#a8d3f0", waterText: "#2b6a9c", highway: "#ffd45c", highwayCasing: "#e3ad2b" },
  calm: { land: "#ffffff", homes: "#f8f4ec", green: "#e7f2df", water: "#e9ebee", waterPattern: WATER_HATCH, waterLine: "#a9b0b8",
          stream: "#e9ebee", waterText: "#5b6470", highway: "#fff0c2", highwayCasing: "#ead9a8" },
};
// Which paint of which layer takes which palette colour
const PALETTE_PAINT = {
  earth: { "fill-color": "land" }, "landuse-residential": { "fill-color": "homes" },
  landcover: { "fill-color": "green" }, "landuse-green": { "fill-color": "green" },
  water: { "fill-color": "water", "fill-pattern": "waterPattern" }, "water-edge": { "line-color": "waterLine" },
  "water-line": { "line-color": "stream" }, "label-water": { "text-color": "waterText", "text-halo-color": "water" },
  "label-water-line": { "text-color": "waterText", "text-halo-color": "water" },
  "roads-highway": { "line-color": "highway" }, "roads-highway-casing": { "line-color": "highwayCasing" },
};

// Switches the drawn map to a palette ("full" or "calm")
export function setBasePalette(map, name) {
  for (const [layer, paints] of Object.entries(PALETTE_PAINT)) {
    for (const [property, key] of Object.entries(paints)) map.setPaintProperty(layer, property, PALETTES[name][key]);
  }
}

// The style's layers start in the full palette
function withPalette(layers, name) {
  for (const layer of layers) {
    for (const [property, key] of Object.entries(PALETTE_PAINT[layer.id] ?? {})) {
      if (PALETTES[name][key] !== null) layer.paint = { ...layer.paint, [property]: PALETTES[name][key] };
    }
  }
  return layers;
}

// The water's fine horizontal hatch, drawn once into an image the map repeats (2x for sharp screens)
export function waterHatchImage() {
  const size = 10, data = new Uint8Array(size * size * 4);
  const paint = (row, [r, g, b]) => {
    for (let x = 0; x < size; x++) data.set([r, g, b, 255], (row * size + x) * 4);
  };
  for (let row = 0; row < size; row++) paint(row, row === 4 || row === 5 ? [0xd5, 0xd9, 0xde] : [0xe9, 0xeb, 0xee]);
  return { width: size, height: size, data };
}

// D84.1: what a place looks like under every tint; homes are beige since D137 (the palette above).
// D94: parks and woods and water are drawn over the tints, as places with no shops.
// OpenStreetMap in Seoul marks homes well (most apartment blocks), shops and factories only in part.
const LAND_USE = [
  { kinds: ["residential"], color: PALETTES.full.homes },               // apartment blocks and houses
  { kinds: ["commercial", "retail"], color: "#e7e8ee" },                // shopping streets and offices
  { kinds: ["industrial", "railway"], color: "#e1e2df" },               // factories, depots and rail yards
];
const GREEN_KINDS = ["park", "wood", "forest", "grass", "garden", "cemetery", "golf_course", "nature_reserve",
  "meadow", "scrub", "recreation_ground", "village_green", "allotments", "pitch", "playground", "national_park"];
const LANDMARK_KINDS = ["university", "college", "park", "mall", "hospital"];
const FONT = ["Noto Sans Regular"];
const FONT_BOLD = ["Noto Sans Medium"];

// Korean shows the Korean name; English shows the English name where OpenStreetMap has one
export function nameField(language) {
  return language === "en"
    ? ["coalesce", ["get", "name:en"], ["get", "name"]]
    : ["coalesce", ["get", "name:ko"], ["get", "name"]];
}

// "용산" -> "용산역" in Korean; the English name stays as it is
function stationName(language) {
  if (language === "en") return nameField("en");
  const name = nameField("ko");
  return ["case", ["==", ["slice", name, ["-", ["length", name], 1]], "역"], name, ["concat", name, "역"]];
}

// Layers whose text follows the language toggle, and how to write their text
export function labelTexts(language) {
  return {
    "label-water": nameField(language), "label-water-line": nameField(language), "label-roads": nameField(language),
    "label-stations": stationName(language), "label-landmarks": nameField(language), "label-cities": nameField(language),
  };
}

const width = (stops) => ["interpolate", ["exponential", 1.6], ["zoom"], ...stops];
const notTunnel = ["!", ["to-boolean", ["get", "is_tunnel"]]];

export function baseStyle(language, basemapUrl) {
  const texts = labelTexts(language);
  return {
    version: 8,
    // Served with the page, only the ranges our labels use: a stalled font request to protomaps.github.io kept the map
    // from ever loading (D109). A range that is not here gets a quick 404, and MapLibre draws it with a local font.
    glyphs: `${new URL("vendor/noto-sans-glyphs/", import.meta.url).href}{fontstack}/{range}.pbf`,
    sources: {
      basemap: { type: "vector", url: basemapUrl, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · <a href="https://protomaps.com">Protomaps</a>' },
    },
    layers: withPalette([
      { id: "background", type: "background", paint: { "background-color": COLORS.outside } },
      { id: "earth", type: "fill", source: "basemap", "source-layer": "earth", paint: {} },
      ...LAND_USE.map(({ kinds, color }) => ({ id: `landuse-${kinds[0]}`, type: "fill", source: "basemap", "source-layer": "landuse",
        minzoom: 11, filter: ["in", ["get", "kind"], ["literal", kinds]], paint: { "fill-color": color } })),
      { id: "landcover", type: "fill", source: "basemap", "source-layer": "landcover", maxzoom: 8,
        filter: ["in", ["get", "kind"], ["literal", ["forest", "grassland", "scrub"]]], paint: {} },
      { id: "landuse-green", type: "fill", source: "basemap", "source-layer": "landuse",
        filter: ["in", ["get", "kind"], ["literal", GREEN_KINDS]], paint: {} },
      { id: "water", type: "fill", source: "basemap", "source-layer": "water",
        filter: ["==", ["geometry-type"], "Polygon"], paint: {} },
      { id: "water-edge", type: "line", source: "basemap", "source-layer": "water",
        filter: ["==", ["geometry-type"], "Polygon"], paint: { "line-width": 0.7 } },
      { id: "water-line", type: "line", source: "basemap", "source-layer": "water", minzoom: 12,
        filter: ["all", ["==", ["geometry-type"], "LineString"], ["in", ["get", "kind"], ["literal", ["river", "stream", "canal"]]]],
        paint: { "line-width": width([12, 0.8, 18, 6]) } },

      { id: "roads-path", type: "line", source: "basemap", "source-layer": "roads", minzoom: 15,
        filter: ["all", ["==", ["get", "kind"], "path"], notTunnel],
        paint: { "line-color": COLORS.road, "line-opacity": 0.85, "line-width": width([15, 0.6, 19, 3]) } },
      { id: "roads-minor-casing", type: "line", source: "basemap", "source-layer": "roads", minzoom: 14,
        filter: ["all", ["in", ["get", "kind"], ["literal", ["minor_road", "other"]]], notTunnel],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": COLORS.roadCasing, "line-width": width([14, 2, 19, 18]) } },
      { id: "roads-minor", type: "line", source: "basemap", "source-layer": "roads", minzoom: 12,
        filter: ["all", ["in", ["get", "kind"], ["literal", ["minor_road", "other"]]], notTunnel],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": COLORS.road, "line-width": width([12, 0.4, 14, 1.2, 19, 15]) } },
      { id: "rail", type: "line", source: "basemap", "source-layer": "roads", minzoom: 11,
        filter: ["all", ["==", ["get", "kind"], "rail"], ["!=", ["get", "kind_detail"], "subway"], notTunnel],
        paint: { "line-color": COLORS.rail, "line-width": width([11, 0.6, 18, 2.5]) } },
      { id: "roads-major-casing", type: "line", source: "basemap", "source-layer": "roads", minzoom: 12,
        filter: ["all", ["==", ["get", "kind"], "major_road"], notTunnel],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": COLORS.roadCasing, "line-width": width([12, 1.6, 19, 30]) } },
      { id: "roads-major", type: "line", source: "basemap", "source-layer": "roads", minzoom: 8,
        filter: ["all", ["==", ["get", "kind"], "major_road"], notTunnel],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": COLORS.road, "line-width": width([8, 0.4, 12, 1, 19, 26]) } },
      { id: "roads-highway-casing", type: "line", source: "basemap", "source-layer": "roads", minzoom: 10,
        filter: ["all", ["==", ["get", "kind"], "highway"], notTunnel],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-width": width([10, 1.6, 19, 34]) } },
      { id: "roads-highway", type: "line", source: "basemap", "source-layer": "roads", minzoom: 6,
        filter: ["all", ["==", ["get", "kind"], "highway"], notTunnel],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-width": width([6, 0.5, 10, 1.1, 19, 30]) } },
      { id: "buildings", type: "fill", source: "basemap", "source-layer": "buildings", minzoom: 14,
        paint: { "fill-color": COLORS.building, "fill-outline-color": COLORS.buildingLine,
                 "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 15, 1] } },

      { id: "label-water", type: "symbol", source: "basemap", "source-layer": "water", minzoom: 12,
        filter: ["all", ["==", ["geometry-type"], "Polygon"], ["has", "name"]],
        layout: { "text-field": texts["label-water"], "text-font": FONT, "text-size": 12, "text-max-width": 8 },
        paint: { "text-halo-width": 1 } },
      { id: "label-water-line", type: "symbol", source: "basemap", "source-layer": "water", minzoom: 11,
        filter: ["all", ["==", ["geometry-type"], "LineString"], ["==", ["get", "kind"], "river"], ["has", "name"]],
        layout: { "symbol-placement": "line", "text-field": texts["label-water-line"], "text-font": FONT,
                  "text-size": ["interpolate", ["linear"], ["zoom"], 11, 12, 16, 15], "text-letter-spacing": 0.2, "symbol-spacing": 500 },
        paint: { "text-halo-width": 1 } },
      { id: "label-roads", type: "symbol", source: "basemap", "source-layer": "roads", minzoom: 14,
        filter: ["all", ["has", "name"], ["any", ["in", ["get", "kind"], ["literal", ["highway", "major_road"]]],
                                          [">=", ["zoom"], 16.5]]],
        layout: { "symbol-placement": "line", "text-field": texts["label-roads"], "text-font": FONT,
                  "text-size": ["interpolate", ["linear"], ["zoom"], 14, 10.5, 18, 13], "symbol-spacing": 350 },
        paint: { "text-color": COLORS.text, "text-halo-color": COLORS.halo, "text-halo-width": 1.4 } },
      { id: "label-cities", type: "symbol", source: "basemap", "source-layer": "places", minzoom: 8, maxzoom: 12.5,
        filter: ["all", ["==", ["get", "kind"], "locality"], ["==", ["get", "kind_detail"], "city"], ["!=", ["get", "name"], "서울특별시"]],
        layout: { "text-field": texts["label-cities"], "text-font": FONT, "text-size": 12 },
        paint: { "text-color": "#8f928e", "text-halo-color": COLORS.halo, "text-halo-width": 1.2 } },
      { id: "stations-dot", type: "circle", source: "basemap", "source-layer": "pois", minzoom: 13,
        filter: ["==", ["get", "kind"], "station"],
        paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 13, 2.5, 17, 4.5], "circle-color": COLORS.halo,
                 "circle-stroke-color": COLORS.textStrong, "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 13, 1.4, 17, 2.2] } },
      { id: "label-stations", type: "symbol", source: "basemap", "source-layer": "pois", minzoom: 13,
        filter: ["==", ["get", "kind"], "station"],
        layout: { "text-field": texts["label-stations"], "text-font": FONT_BOLD,
                  "text-size": ["interpolate", ["linear"], ["zoom"], 13, 11, 17, 13.5],
                  "text-anchor": "top", "text-offset": [0, 0.7], "text-max-width": 7 },
        paint: { "text-color": COLORS.textStrong, "text-halo-color": COLORS.halo, "text-halo-width": 1.6 } },
      { id: "label-landmarks", type: "symbol", source: "basemap", "source-layer": "pois", minzoom: 15.5,
        filter: ["all", ["in", ["get", "kind"], ["literal", LANDMARK_KINDS]], ["has", "name"]],
        layout: { "text-field": texts["label-landmarks"], "text-font": FONT, "text-size": 11, "text-max-width": 7 },
        paint: { "text-color": "#6a6d71", "text-halo-color": COLORS.halo, "text-halo-width": 1.4 } },
    ], "full"),
  };
}
