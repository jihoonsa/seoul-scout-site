// Shops on the map. The store register gives one position per building (its address point), so 554,092 stores sit
// on about 167,000 points.
// - From zoom 14, the chosen trade's shops show as red markers with their names, and the extra kinds picked under
//   "같이 볼 가게" as white markers (shop-markers.js). One marker per building per kind: "name +2" when it has more.
//   A building's markers stack downwards from its point, the chosen trade's on the point itself.
// - From zoom 15, the other shops show as icons, one per building, in the colour of the building's most common shop
//   type (shop-markers.js GROUP_COLORS); from zoom 17 with a name ("스타벅스 +4"). Tapping one lists every store by
//   floor. With a marked kind on the map, the icons fade so the markers stand out. (D80: three stages, as a founder
//   asked: far out nothing, closer icons, closest icons and names. They were gray dots without a type.)
// - D144: an open area's own shops show at any zoom, on layers of their own (setFocusArea): every marker, and as many
//   type icons as fit without overlapping. Outside it the stages above stay.
// Only the 구 files of the area on screen are loaded, and below zoom 15 only when some kind is marked or an area is open.

import { COLORS } from "./colors.js";
import { metersBetween } from "./simulation.js";
import { kindIconKey, markerImageId } from "./shop-markers.js";

export const LABELS_MIN_ZOOM = 14;               // the chosen trade's (and extra kinds') markers from the neighbourhood level
export const DOTS_MIN_ZOOM = 15;                 // every other shop's type icon from here
export const MAIN_NAMES_ZOOM = 16;               // the chosen trade's shop names from here
export const NAMES_MIN_ZOOM = 17;                // every other shop's name from here
const SOURCE = "stores";
const LABEL_SOURCE = "shop-labels";
const SELECTED_SOURCE = "store-selected";
const EMPTY = { type: "FeatureCollection", features: [] };
const LABEL_TEXT_PX = 12;
const MARKER_STEP_PX = 34;                       // a building's markers stack this far apart: a 24 px marker clears a two-line name
// A marker and its name move down by the feature's "shift" (px); icon-offset is in px, text-offset in ems of the text
const ICON_SHIFT = ["interpolate", ["linear"], ["get", "shift"], 0, ["literal", [0, 0]], 100, ["literal", [0, 100]]];
const TEXT_SHIFT = ["interpolate", ["linear"], ["get", "shift"],
  0, ["literal", [1.1, 0]], 100, ["literal", [1.1, 100 / LABEL_TEXT_PX]]];
const OUTSIDE_FOCUS = ["!", ["get", "focus"]];   // a building outside the open area (setFocusArea)

export class StoreDots {
  constructor(map, meta, { beforeId, onLoading } = {}) {
    this.map = map;
    this.meta = meta;
    this.onLoading = onLoading ?? (() => {});
    this.files = new Map();                      // 구 code -> { columns, buildings: [{ lat, lng, rows }] }
    this.pending = new Map();                    // 구 code -> fetch promise
    this.shownCodes = [];
    this.drawn = [];                             // the buildings on the map: { code, index }; features point here
    this.visibleGroups = new Set(meta.groups.map((_, index) => index).filter((index) => meta.groups[index].key !== "other"));
    this.mainTrade = null;
    this.competitorSubtypes = new Set();         // SEMAS subtypes of the chosen trade
    this.extraSubtypes = [];                     // "같이 볼 가게": extra SEMAS subtypes, in the order picked
    this.focusCode = null;                       // the open area's code, else null (setFocusArea)
    this.addLayers(beforeId);
  }

  addLayers(beforeId) {
    this.map.addSource(SOURCE, { type: "geojson", data: EMPTY });
    this.map.addSource(LABEL_SOURCE, { type: "geojson", data: EMPTY });
    this.map.addSource(SELECTED_SOURCE, { type: "geojson", data: EMPTY });
    // Every other shop: its type's icon from zoom 15, its name too from 17. Icons that would overlap wait for a closer
    // zoom (the busiest buildings are placed first), as on any street map.
    // Two layers: the icons are placed first, the names then fill the room left, so a name never hides an icon
    const icons = {
      type: "symbol", source: SOURCE,
      layout: {
        "icon-image": ["get", "icon"],
        // below zoom 15 only an open area's icons show (D144), smaller further out, under its markers' size
        "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.3, DOTS_MIN_ZOOM, 0.62, NAMES_MIN_ZOOM, 0.85, 19, 1],
        "icon-padding": 1,
        "symbol-sort-key": ["get", "rank"],
      },
      paint: { "icon-opacity": ["case", ["get", "dim"], 0.4, 1] },
    };
    this.map.addLayer({ ...icons, id: "store-icons", minzoom: DOTS_MIN_ZOOM, filter: OUTSIDE_FOCUS }, beforeId);
    // D144: the open area's at any zoom, as many as fit (a big area holds thousands of shops)
    this.map.addLayer({ ...icons, id: "store-icons-focus", filter: ["get", "focus"] }, beforeId);
    this.map.addLayer({
      id: "store-names", type: "symbol", source: SOURCE, minzoom: NAMES_MIN_ZOOM,
      filter: ["!", ["get", "dim"]],
      layout: {
        "text-field": ["get", "label"], "text-font": ["Noto Sans Regular"], "text-size": 11,
        // right of the icon if there is room, else left, above or below; clear of the icon's own box
        "text-variable-anchor": ["left", "right", "top", "bottom"], "text-radial-offset": 1.4, "text-padding": 0,
        "text-max-width": 8, "symbol-sort-key": ["get", "rank"],
      },
      paint: { "text-color": "#3d4044", "text-halo-color": "#ffffff", "text-halo-width": 1.4 },
    }, "store-icons");   // under the icons: the map places the upper layer's symbols first
    this.map.addLayer({
      id: "store-selected", type: "circle", source: SELECTED_SOURCE, minzoom: LABELS_MIN_ZOOM,
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 15, ["case", ["get", "marker"], 15, 7], 18, 16],
               "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": COLORS.ink, "circle-stroke-width": 2.5 },
    }, beforeId);
    // On top of the base map's labels, so shop names win against street names; the chosen trade sorts first
    const markers = {
      type: "symbol", source: LABEL_SOURCE,
      layout: {
        "icon-image": ["get", "icon"], "icon-offset": ICON_SHIFT,
        "text-field": ["step", ["zoom"], "", MAIN_NAMES_ZOOM, ["get", "label"]], "text-font": ["Noto Sans Medium"], "text-size": LABEL_TEXT_PX,
        "text-anchor": "left", "text-offset": TEXT_SHIFT, "text-max-width": 8,
        "text-optional": true,                   // in a crowded street the marker stays and the name gives way
        "symbol-sort-key": ["get", "order"],
      },
      paint: { "text-color": COLORS.ink, "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
    };
    this.map.addLayer({ ...markers, id: "shop-labels", minzoom: LABELS_MIN_ZOOM, filter: OUTSIDE_FOCUS });
    // D144: in the open area every marker shows at any zoom, named where the name fits; below zoom 14 they shrink, so
    // a dense area (역삼1동: 545 café buildings) reads as dots, not a dark patch. There a building shows its first marker
    // only (the chosen trade's, when it has one): a stack would sit hundreds of metres off its building, and MapLibre
    // scales icon-offset by icon-size while the name and the hit test (app.js storeDotAt) keep the full step.
    // Under "shop-labels": the map places the upper layer first, so the markers outside the area keep their places.
    // On top, the open area's white markers and names took red markers' places just outside it (Review Focus 2's
    // rule: a white marker never displaces a red one). Its own markers show anyway (icon-allow-overlap).
    const firstOnlyBelow14 = ["any", [">=", ["zoom"], LABELS_MIN_ZOOM], ["==", ["get", "shift"], 0]];
    this.map.addLayer({ ...markers, id: "shop-labels-focus", filter: ["all", ["get", "focus"], firstOnlyBelow14],
      layout: { ...markers.layout, "icon-allow-overlap": true, "text-field": ["get", "label"],
                "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.4, 13, 0.5, LABELS_MIN_ZOOM, 1] } }, "shop-labels");
    // While simulating, the chosen trade's shops outside the 5-minute walk: a small hollow ring each (setWalkArea)
    this.map.addLayer({
      id: "shop-outside", type: "circle", source: LABEL_SOURCE, minzoom: LABELS_MIN_ZOOM, layout: { visibility: "none" },
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 15, 2.5, 18, 3.5], "circle-color": "#ffffff",
               "circle-stroke-color": COLORS.accent, "circle-stroke-width": 1.5, "circle-stroke-opacity": 0.7 },
    }, beforeId);
  }

  // The simulation's walk (a GeoJSON polygon; null ends it). Round 4: about 120 equal markers in and out of the walk
  // read as noise, so the chosen trade keeps its markers only inside; outside they shrink to hollow rings.
  setWalkArea(polygon) {
    const mainTrade = ["==", ["get", "order"], 0];
    const inWalk = ["any", ["!", mainTrade], ["within", polygon]];
    this.map.setFilter("shop-labels", polygon ? ["all", OUTSIDE_FOCUS, inWalk] : OUTSIDE_FOCUS);
    this.map.setFilter("shop-outside", polygon ? ["all", mainTrade, ["!", ["within", polygon]]] : null);
    this.map.setLayoutProperty("shop-outside", "visibility", polygon ? "visible" : "none");
  }

  // Whether the type icons (active) and the markers (streetLevel) show: from their zoom, and at any zoom in an open area
  get active() {
    return this.map.getZoom() >= DOTS_MIN_ZOOM || this.focusCode !== null;
  }

  get streetLevel() {
    return this.map.getZoom() >= LABELS_MIN_ZOOM || this.focusCode !== null;
  }

  // The open area (its code, or null): its buildings go on the focus layers (D144)
  setFocusArea(code) {
    this.focusCode = code;
    this.map.setLayerZoomRange("store-selected", code ? 0 : LABELS_MIN_ZOOM, 24);   // a card's ring too, at any zoom
    this.draw();
  }

  // Whether the area on screen needs its 구 files: for the gray dots, or for the markers of a chosen kind
  get needsFiles() {
    const marked = this.competitorSubtypes.size > 0 || this.extraSubtypes.length > 0;
    return this.active || (this.streetLevel && marked);
  }

  // Shop names only from this zoom (null: at every zoom the markers show). The simulation sets 17: in the walk circle
  // dozens of names piled onto "내 카페" (round 3), and its markers and their dots already count the rivals.
  setNamesFromZoom(zoom) {
    const label = ["get", "label"];
    this.map.setLayoutProperty("shop-labels", "text-field", ["step", ["zoom"], "", zoom ?? MAIN_NAMES_ZOOM, label]);
  }

  setVisibleGroups(groups) {
    this.visibleGroups = new Set(groups);
    this.draw();
  }

  setMainTrade(trade) {
    this.mainTrade = trade || null;
    this.competitorSubtypes = new Set(this.mainTrade ? this.meta.trade_subtypes[this.mainTrade] : []);
    this.draw();
  }

  setExtraKinds(subtypes) {
    this.extraSubtypes = [...subtypes];
    this.draw();
  }

  isMarked(subtype) {
    return this.competitorSubtypes.has(subtype) || this.extraSubtypes.includes(subtype);
  }

  // Load the 구 files that overlap the screen, then draw their buildings
  async refresh(guCodesOnScreen) {
    if (!this.needsFiles) return;
    const missing = guCodesOnScreen.filter((code) => !this.files.has(code));
    if (missing.length) {
      this.onLoading(true);
      await Promise.all(missing.map((code) => this.load(code)));
      this.onLoading(false);
    }
    const same = guCodesOnScreen.length === this.shownCodes.length && guCodesOnScreen.every((c) => this.shownCodes.includes(c));
    if (!same || missing.length) {
      this.shownCodes = guCodesOnScreen;
      this.draw();
    }
  }

  load(code) {
    if (!this.pending.has(code)) {
      const request = fetch(this.meta.files[code].file).then((response) => response.json()).then((columns) => {
        this.files.set(code, { columns, buildings: groupByBuilding(columns) });
      });
      this.pending.set(code, request);
    }
    return this.pending.get(code);
  }

  // The kinds shown with markers and names: the chosen trade first, so it is placed first and wins collisions
  markedKinds() {
    const kinds = [];
    if (this.mainTrade) kinds.push({ subtypes: this.competitorSubtypes, icon: markerImageId("main", this.mainTrade), order: 0 });
    this.extraSubtypes.forEach((subtype, position) => kinds.push({
      subtypes: new Set([subtype]), icon: markerImageId("extra", kindIconKey(subtype, this.meta)), order: 1 + position,
    }));
    return kinds;
  }

  // Per building: one marker per marked kind it holds, and one gray dot for its other stores of a visible group.
  // Every feature's "building" property indexes this.drawn.
  draw() {
    this.drawn = [];
    const dots = [], labels = [];
    const kinds = this.markedKinds();
    const faded = kinds.length > 0;
    for (const code of this.shownCodes) {
      const file = this.files.get(code);
      if (!file) continue;
      const { group, sub, name, unit } = file.columns;
      file.buildings.forEach((building, index) => {
        const id = this.drawn.length;
        const geometry = { type: "Point", coordinates: [building.lng, building.lat] };
        // in the open area when any of the feature's own stores is: a building point can hold two areas' stores
        const inFocus = (rows) => rows.some((row) => unit[row] === this.focusCode);
        let markers = 0;                         // on one point, a second marker would collide with the first and vanish
        for (const kind of kinds) {
          const rows = building.rows.filter((row) => kind.subtypes.has(sub[row]));
          if (!rows.length) continue;
          labels.push({ type: "Feature", geometry, properties: {
            building: id, icon: kind.icon, order: kind.order, label: shopLabel(rows.map((row) => name[row])),
            shift: markers * MARKER_STEP_PX, focus: inFocus(rows) } });
          markers += 1;
        }
        const others = building.rows.filter((row) => !this.isMarked(sub[row]) && this.visibleGroups.has(group[row]));
        if (others.length) {
          // the building shows as its most common type; its name is that type's first shop, "+N" for the rest
          const top = mostCommon(others.map((row) => group[row]));
          const first = others.find((row) => group[row] === top);
          dots.push({ type: "Feature", id, geometry, properties: {
            building: id, count: others.length, dim: faded, rank: -others.length, focus: inFocus(others),
            icon: markerImageId("group", this.meta.groups[top].key),
            label: shopLabel([name[first], ...others.filter((row) => row !== first).map((row) => name[row])]) } });
        }
        if (markers || others.length) this.drawn.push({ code, index });
      });
    }
    this.map.getSource(SOURCE).setData({ type: "FeatureCollection", features: dots });
    this.map.getSource(LABEL_SOURCE).setData({ type: "FeatureCollection", features: labels });
  }

  // The building of a feature on the "store-dots" or "shop-labels" layer (its "building" property)
  buildingAt(building) {
    const { code, index } = this.drawn[building];
    return this.describe(code, index);
  }

  // The building at a position, also when nothing of it is drawn (e.g. a searched address with only hidden kinds of store)
  buildingByPosition({ code, lat, lng }) {
    const file = this.files.get(code);
    if (!file) return null;
    const index = file.buildings.findIndex((b) => Math.abs(b.lat - lat) < 1e-6 && Math.abs(b.lng - lng) < 1e-6);
    return index === -1 ? null : this.describe(code, index);
  }

  // Everything the building card needs
  describe(code, index) {
    const { columns, buildings } = this.files.get(code);
    const building = buildings[index];
    const stores = building.rows.map((row) => ({
      name: columns.name[row], group: columns.group[row], subtype: this.meta.subtypes[columns.sub[row]],
      floor: columns.floor[row], competitor: this.competitorSubtypes.has(columns.sub[row]),
      extra: this.extraSubtypes.includes(columns.sub[row]),
      visible: this.isMarked(columns.sub[row]) || this.visibleGroups.has(columns.group[row]),
    }));
    // the building's most common name; one-letter entries ("제", "B") are typing slips in the register
    const names = building.rows.map((row) => columns.bldg[row]).filter((n) => n >= 0)
      .map((n) => columns.buildings[n]).filter((name) => name.length >= 2);
    return {
      code, lat: building.lat, lng: building.lng, stores,
      name: names.length ? mostCommon(names) : "",
      address: `${this.meta.files[code].gu} ${columns.addr[building.rows[0]]}`, unit: columns.unit[building.rows[0]],
    };
  }

  // Where a neighborhood's stores are: the median store position, as [lng, lat] (its shape's middle can be a park)
  async storeCenter(code, unit) {
    await this.load(code);
    const { lat, lng, unit: units } = this.files.get(code).columns;
    const rows = units.flatMap((u, row) => (u === unit ? [row] : []));
    if (!rows.length) return null;
    const middle = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
    return [middle(rows.map((row) => lng[row])), middle(rows.map((row) => lat[row]))];
  }

  // Stores of the chosen trade within a distance of a point, nearest first (from the 구 files already loaded)
  competitorsNear(lng, lat, radiusM) {
    const found = [];
    for (const { columns } of this.files.values()) {
      columns.sub.forEach((sub, row) => {
        if (!this.competitorSubtypes.has(sub)) return;
        const distance = metersBetween(lng, lat, columns.lng[row], columns.lat[row]);
        if (distance <= radiusM) found.push({ lng: columns.lng[row], lat: columns.lat[row], name: columns.name[row], distance });
      });
    }
    return found.sort((a, b) => a.distance - b.distance);
  }

  // A ring around the building whose card is open (larger around a marker than around a dot)
  select(building) {
    const marker = building?.stores.some((store) => store.competitor || store.extra) ?? false;
    const features = building
      ? [{ type: "Feature", geometry: { type: "Point", coordinates: [building.lng, building.lat] }, properties: { marker } }]
      : [];
    this.map.getSource(SELECTED_SOURCE).setData({ type: "FeatureCollection", features });
  }
}

// A marker's name: the first shop, and how many more of the kind the building holds
export function shopLabel(names) {
  return names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0];
}

function groupByBuilding(columns) {
  const byPoint = new Map();
  columns.lat.forEach((lat, row) => {
    const key = `${lat},${columns.lng[row]}`;
    if (!byPoint.has(key)) byPoint.set(key, { lat, lng: columns.lng[row], rows: [] });
    byPoint.get(key).rows.push(row);
  });
  return [...byPoint.values()];
}

function mostCommon(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}
