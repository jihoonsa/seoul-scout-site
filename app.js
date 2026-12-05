// Seoul Scout: a calm map that answers one founder question at a time.
//   0. Seoul at a glance: gaps and suggested neighborhoods for every trade (the opening view)
//   1. Which shop do you want to open?  ->  2. Suggested neighborhoods  ->  3. One neighborhood, in plain words
//   4. "Try opening it here": a what-if for one spot (simulation.js)      Any time: find by wishlist (wishlist.js)
//   A shop not on the list: the customer map "내 손님 지도" (customers.js)
// The map is our own: MapLibre draws an OpenStreetMap base map (data/seoul.pmtiles, see map-style.js) with the
// neighborhoods and store dots on it. Colors have one meaning each (colors.js).
// Data: data/dongs.json, data/store_meta.json, data/stores/<구>.json, data/addresses.json, data/customers.json.

import { COLORS, GAP_STYLE, STATUS, SUGGESTED_STYLE, gapStyle, hexToRgba, underWhite } from "./colors.js";
import { DOTS_MIN_ZOOM, LABELS_MIN_ZOOM, StoreDots } from "./store-dots.js";
import { DOTS_BEFORE, OUTLINE_BEFORE, TINT_BEFORE, WATER_HATCH, baseStyle, labelTexts, setBasePalette, waterHatchImage } from "./map-style.js";
import {
  SURVIVAL_YEARS, TYPICAL_AREA_M2, WALK_RADIUS_M, circlePolygon, gapSpreadByTrade, simulateOpening,
} from "./simulation.js";
import { CRITERIA, findMatches, wishlistReferences } from "./wishlist.js";
import { bindMenu, closeMenu, closeOpenMenu } from "./bar-menu.js";
import { centredBounds, holdCamera } from "./area-hold.js";
import { tradeIcon } from "./icons.js";
import { closeTour, showTourStep } from "./tour.js";
import { drawPictures, finishMotion, turnStep } from "./story-motion.js";
import { lineEnd, placeCards } from "./mini-cards.js";
import { GROUP_COLORS, addMarkerImages, kindIconKey, markerSvg } from "./shop-markers.js";
import { MAX_EXTRA_KINDS, kindsFromLink, searchKinds } from "./kind-picker.js";
import {
  CUSTOMER_GROUPS, NARROW_KEYS, TIME_BANDS, busiestTime, cleanChoice, curveDays, customerCount, customerCurve, meetsNarrow,
  narrowReferences,
} from "./customers.js";
import {
  formatNumber, formatPrice, formatWon, fullPlaceName, getLanguage, groupName, guName, placeName, setLanguage,
  setTradeNamesEn, surveyPointName, t, tradeName, typeName, zoneName,
} from "./i18n.js";

const RENT_FAR_KM = 2;            // beyond this the nearest rent survey says little about the neighborhood (D44)
const MAX_COMPARED = 3;
const PLAY_STEP_MS = 700;
// The tour (spec 5.7): step 1 is the welcome, steps 2 to 5 point at the real screen. Steps 4 and 5 open the spec's own
// honest example, 용답동 제과점: a gap whose 신호 세기 is 약함 (spec 5.4).
const TOUR_STEPS = 5;
const TOUR_TRADE = "제과점";
const TOUR_DONG = "11200790";        // 성동구 용답동
const TOUR_STREET_ZOOM = 16;         // close enough for the chosen trade's shop names (store-dots.js MAIN_NAMES_ZOOM)
const TOUR_MAP_BOX = [240, 160];   // px: the part of the map step 5 points at, around 용답동's bakeries
const TOUR_SHOPS_CENTER = [127.0530, 37.5627];   // [lng, lat]: between 용답동's bakeries 블레플러스 and 조잇 (none lies within 350 m of its centre)
const STREET_ZOOM = 16;           // "이 동네 가게 보기"
const ADDRESS_ZOOM = 17.5;        // a searched address
const BUSINESS_HOURS = [9, 22];   // the busiest hour shown to founders is within these hours
const SEOUL_BOUNDS = [126.764, 37.413, 127.184, 37.715];         // west, south, east, north
const MAP_LIMITS = [[126.3, 37.15], [127.65, 37.98]];             // the base map file covers this area
// How far the map may pan: the base map plus some plain ground to the south, so on a phone Seoul can rise into
// the strip above the bottom sheet (only the sheet ever sits over that ground)
const PAN_LIMITS = [[126.3, 36.75], [127.65, 37.98]];
const MIN_ZOOM = 9;               // the lowest zoom with no area held (all of Seoul and the land around it)
const BASEMAP = "data/seoul.pmtiles";
const KOREAN_FONT = "'Pretendard Variable', Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";
const HIT_RADIUS = 8;             // px: how close a pointer must be to pick a store dot
const SHARED_RANK_PX = 16;        // px: two pin dots closer than this share one rank, "05·06" (declutterPins)
const SEARCH_RESULTS = { dongs: 5, addresses: 6 };
const LEADS_SHOWN = 5;            // strongest leads listed in the opening view before "show all"
const SIM_ZOOM = 16.3;            // the simulation zooms no closer than this (the 5-minute walk fills a wide screen)
const SIM_NAMES_ZOOM = 17;        // while simulating, shop names show only from here (store-dots.js setNamesFromZoom)
const AREA_STEP_M2 = 5;
const AREA_LIMITS_M2 = [10, 300];
const SQUARE_METERS_PER_PYEONG = 3.3058;
const MIN_MIX_SHOPS = 3;          // below this, who buys and when describes one or two shops, not the neighborhood
const NIGHT_SHARE = 0.8;          // D115: a trade with this share of Seoul's sales after 17:00 gives the evening first
const EVENING_HOURS = [19, 23];   // D115: the weekday evening a night trade's people card and ask speak of
const BIG_SALES_CHANGE = 100;     // %: beyond this the source's sales estimate itself moved a lot (D59)
const EMPTY = { type: "FeatureCollection", features: [] };
const NO_TINT = { color: "#000000", opacity: 0 };
const FOCUS_MASK_OPACITY = 0.5;   // D144: while an area is open the rest of the map fades, so next door still shows
// Two stacked sheets, drawn like the search box's magnifier (index.html): line icons, not text glyphs (round 4)
const LAYERS_ICON = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round">`
  + `<path d="M9 2.5 16 6.25 9 10 2 6.25Z"/><path d="M2 9.75 9 13.5l7-3.75"/></svg>`;
// The menu buttons' chevron; it turns while the menu is open (style.css)
const CHEVRON_ICON = `<span class="layer-chevron" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" `
  + `stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5l4 4 4-4"/></svg></span>`;
// The trade menu's three columns (top bar design 5.2); each trade's group is in store_meta.json trade_groups
const TRADE_GROUPS = ["food", "beauty", "daily"];

// Map views: what the neighborhoods are tinted by. Tints sit under the roads and labels, so the map stays readable.
// D111 (team note): every view tints in one sky blue (it was D94's green), and darker is always better for a founder:
// lowerIsBetter flips the scale for closures, shops per visitor and rent. Each label says what darker means.
// D80: "none" comes first and is the opening view, so nothing is chosen or coloured until the founder asks for it.
const LAYERS = {
  none: { label: () => t("layerNone") },
  suggested: { label: () => t("layerSuggested"), withoutTrade: true },
  tradeGap: { label: () => t("layerTradeGap", tradeName(state.trade)), needsTrade: true, diverging: true,
              value: (dong) => dong.trades[state.trade]?.resid ?? null },
  crowd: { label: () => directed(t("layerCrowd"), "more"), color: COLORS.map,
           value: (dong) => dong.hourly[state.dayType][state.hour], timed: true },
  tradeSales: { label: () => directed(t("layerTradeSales", tradeName(state.trade)), "higher"), color: COLORS.map, needsTrade: true,
                value: (dong) => dong.trades[state.trade]?.sales_per_shop ?? null },
  close: { label: () => directed(t("layerClose"), "fewer"), color: COLORS.map, lowerIsBetter: true,
           value: (dong) => dong.kpi.close_rate_total },
  competition: { label: () => directed(t("layerCompetition"), "fewer"), color: COLORS.map, lowerIsBetter: true,
                 value: (dong) => dong.kpi.stores_per_1k_wd_day },
  rent: { label: () => directed(t("layerRent"), "cheaper"), color: COLORS.map, lowerIsBetter: true,
          value: (dong) => (dong.info.rent_area_km > RENT_FAR_KM ? null : dong.kpi.rent_small_shop) },
  customers: { label: () => directed(t("layerCustomers"), "more"), color: COLORS.map, customersOnly: true, value: customerValue },
};
const OPACITY_STEPS = [0.1, 0.25, 0.4, 0.55, 0.72];             // 5 quantile classes, light to strong (D80: wider apart)

// "Rent" -> "Rent (darker = cheaper)"
function directed(label, word) {
  return `${label} ${t("darker")[word]}`;
}

const state = {
  map: null, data: null, meta: null, dots: null,
  dongIndex: new Map(),         // dong code -> feature id in the "dongs" source
  bboxes: new Map(),            // dong code -> [west, south, east, north]
  fitBoxes: new Map(),          // dong code -> the box an opened area is fitted to, centred on the area (centredBounds)
  pins: [],                     // neighborhood name pins on the map (the overview)
  miniCards: [],                // a business type's mini cards on the map screen: [{ dong, marker }] (drawMiniCards)
  card: null,                   // the building whose card is open
  zoomBand: 0,                  // see zoomBand()
  extraKinds: [],               // "같이 볼 가게": extra SEMAS kinds shown on the map, in the order picked
  addresses: null,              // promise of the address search index, loaded on first use
  trade: "", selected: null, hovered: null, compared: [],
  layer: "none", dayType: "weekday", hour: 13, playing: null, breaks: null,   // D80: a plain map until something is chosen
  overview: null,              // gaps and suggestions for all trades (summarizeSuggestions)
  medians: {},                 // trade -> Seoul medians { sales, close }
  gapSpread: {},               // trade -> spread of its gap score (for the simulation)
  wishRefs: null,              // Seoul reference values for the wishlist
  wishlist: null,              // chosen wishlist conditions while the wishlist is open, else null
  wishMatches: new Set(),      // codes of the neighborhoods meeting all of them
  allLeads: false,             // opening view: all strongest leads shown
  startHidden: false,          // the start card folded to its pill, for the rest of the visit (D148)
  sim: null,                   // the simulation while it is open (startSimulation)
  customers: null,             // the customer map's choices { who, when, narrow, name } while it is open, else null
  customerData: null,          // promise of customers.json as { byCode, refs } (loadCustomerData)
  customerTable: null,         // the same, once loaded
  hold: null,                  // the open area held in view (holdArea): { code, zoom: its fitted zoom, applied }, else null
  fitOnOpen: true,             // the next area opened is fitted to the map (false: an address search keeps the camera)
  overviewOpen: false,         // the overview of every trade is open as a page (D143)
  compareOpen: false,          // the compare page is open (D146); it keeps an open report held behind it
  backStack: [],               // the pages under the one on show, latest last (pageSnapshot); empty on the map screen
};

start();
if (location.hostname === "localhost") window.seoulScout = state;   // for checking the page in the browser console

// ---------------------------------------------------------------------------
// Start-up
// ---------------------------------------------------------------------------
async function start() {
  const settings = readLink();
  setLanguage(settings.lang ?? "en");   // English by default: the class presents in English (D86)
  try {
    const [data, meta, guBorders] = await Promise.all([fetchJson("data/dongs.json"), fetchJson("data/store_meta.json"),
      fetchJson("data/gu_borders.json")]);
    state.data = data;
    state.meta = meta;
    state.guBorders = guBorders;
    setTradeNamesEn(meta.trade_names_en);
    prepareReferences();
    // The opening panel needs only the data: paint it now instead of after the map (round 2: LCP 4.8 s).
    // renderAll redraws it once the map is ready, which is when its buttons start to work.
    if (!settings.trade && !settings.dong && settings.mode !== "customers") {
      const sheet = document.getElementById("sheet-body");
      sheet.innerHTML = startView();
      sheet.classList.add("early");               // its buttons are not bound yet: it takes no clicks (style.css)
      sheet.setAttribute("aria-busy", "true");
    }
    await createMap();
    drawNeighborhoods();
    addBuildingHighlight();
    await addMarkerImages(state.map);
    state.dots = new StoreDots(state.map, state.meta, {
      beforeId: DOTS_BEFORE,
      onLoading: (loading) => { document.getElementById("dots-loading").hidden = !loading; },
    });
    addSimulationLayers();
    addFocusLayers();
    bindMapEvents();
    bindControls();
    const customerMode = settings.mode === "customers";   // a customer map link has no trade
    state.extraKinds = kindsFromLink(settings.also, state.meta, customerMode ? "" : settings.trade);   // before chooseTrade, which writes the link
    state.dots.setExtraKinds(state.extraKinds);
    if (!customerMode && settings.trade && state.data.trade_patterns.some((p) => p.trade === settings.trade)) chooseTrade(settings.trade, false);
    const linked = state.data.dongs.find((dong) => dong.code === settings.dong);
    drawPins();                                   // the opening view pins the strongest leads
    if (customerMode) await openCustomers(settings);
    renderAll();
    fitSeoul({ animate: false });
    if (linked) selectDong(linked);
    if (!readWelcomed()) openHelp("welcome");
  } catch (error) {
    showError(t("mapError", error.message));
  }
}

// The biggest part of Seoul's usual mix (by time or by age): the average shares of the areas with enough shops to count
// them (MIN_MIX_SHOPS); null when no area has them
function usualTop(dongs, trade, key) {
  const mixes = dongs.map((d) => d.trades[trade]).filter((v) => v?.[key] && (v.shops ?? 0) >= MIN_MIX_SHOPS).map((v) => v[key]);
  if (!mixes.length) return null;
  const sums = mixes[0].map((_, i) => mixes.reduce((sum, mix) => sum + mix[i], 0));
  return sums.indexOf(Math.max(...sums));
}

// A time mix's share after 17:00: the source's 17–21, 21–24 and 0–6 bands
function eveningShare(time) {
  return time[0] + time[4] + time[5];
}

// D115: Seoul's share of a trade's sales after 17:00, each area weighted by its sales; null without any
function seoulEveningShare(dongs, trade) {
  let evening = 0, all = 0;
  for (const dong of dongs) {
    const values = dong.trades[trade];
    if (!values?.time || !(values.sales_per_shop > 0) || !(values.shops > 0)) continue;
    const sales = values.sales_per_shop * values.shops;
    evening += sales * eveningShare(values.time);
    all += sales;
  }
  return all ? evening / all : null;
}

// Seoul figures every view compares with, computed once
function prepareReferences() {
  const dongs = state.data.dongs;
  const trades = state.data.trade_patterns.map((pattern) => pattern.trade);
  for (const trade of trades) {
    state.medians[trade] = {
      sales: median(dongs.map((d) => d.trades[trade]?.sales_per_shop)),
      close: median(dongs.map((d) => d.trades[trade]?.close_rate)),
      ticket: median(dongs.map((d) => d.trades[trade]?.ticket)),
      weekend: median(dongs.map((d) => d.trades[trade]?.weekend)),
      timeBand: usualTop(dongs, trade, "time"),   // D114: the cards' "Seoul's usual" busiest time and customer group
      ageGroup: usualTop(dongs, trade, "age"),
      evening: seoulEveningShare(dongs, trade),
    };
  }
  state.nightTrades = new Set(trades.filter((trade) => state.medians[trade].evening >= NIGHT_SHARE));   // 치킨, 호프·주점
  // rent near a survey point only: a far one says nothing about the area (RENT_FAR_KM)
  state.middleRent = median(dongs.filter((d) => d.info.rent_area_km <= RENT_FAR_KM).map((d) => d.kpi.rent_small_shop));
  state.gapSpread = gapSpreadByTrade(dongs, trades);
  state.wishRefs = wishlistReferences(dongs);
  state.spendingUsual = Object.fromEntries(SPENDING_KINDS.map((kind) => [kind, median(dongs.map((d) => d.spending[kind]))]));
  state.overview = summarizeSuggestions();
}

// Gaps (a trade far below its expected count, D13) and suggestions (gaps that passed the shortlist checks, D47)
function summarizeSuggestions() {
  const byDong = new Map();
  let gaps = 0, pairs = 0, robust = 0;
  for (const dong of state.data.dongs) {
    pairs += Object.values(dong.trades).filter((values) => values.resid !== null).length;
    const gapTrades = Object.entries(dong.trades)
      .filter(([, values]) => values.resid !== null && values.resid <= -2)
      .map(([trade]) => trade);
    gaps += gapTrades.length;
    // signal[0]: still a gap in all 5 cross-validation splits, i.e. on areas the model had not seen (D39, D72)
    robust += gapTrades.filter((trade) => dong.trades[trade].signal?.[0]).length;
    if (gapTrades.length || dong.trade_candidates.length) {
      byDong.set(dong.code, { gaps: gapTrades, suggested: dong.trade_candidates });
    }
  }
  const candidates = state.data.dongs.flatMap((dong) => dong.trade_candidates.map((candidate) => ({ dong, candidate })));
  const strong = candidates.filter(({ candidate }) => candidate.sales_per_shop === "high");
  return {
    byDong, gaps, candidates, strong, robust,
    byChance: Math.round(pairs * 0.0228),   // a bell curve puts 2.3% at −2 or below, shortage or not (D61, D66)
    gapDongs: [...byDong.values()].filter((summary) => summary.gaps.length).length,
    candidateDongs: new Set(candidates.map(({ dong }) => dong.code)).size,
    strongDongs: new Set(strong.map(({ dong }) => dong.code)).size,
  };
}

async function fetchJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path} (${response.status})`);
  return response.json();
}

function showError(message) {
  const box = document.getElementById("error");
  box.textContent = message;
  box.hidden = false;
}

async function createMap() {
  // The map draws Korean labels with the page font, once: wait (briefly) until it has loaded, or they stay in the fallback
  await Promise.race([document.fonts.load(`16px ${KOREAN_FONT}`), new Promise((resolve) => setTimeout(resolve, 1500))]);
  const protocol = new pmtiles.Protocol();
  maplibregl.addProtocol("pmtiles", protocol.tile);
  const [west, south, east, north] = SEOUL_BOUNDS;
  state.map = new maplibregl.Map({
    container: "map",
    style: baseStyle(getLanguage(), `pmtiles://${new URL(BASEMAP, location.href).href}`),
    bounds: [[west, south], [east, north]], maxBounds: PAN_LIMITS, minZoom: MIN_ZOOM, maxZoom: 19,
    dragRotate: false, pitchWithRotate: false, touchPitch: false,
    attributionControl: { compact: true },
    localIdeographFontFamily: KOREAN_FONT,      // Korean labels are drawn with the page font
  });
  state.map.touchZoomRotate.disableRotation();
  state.map.keyboard.disableRotation();
  state.map.addControl(new maplibregl.ScaleControl({ maxWidth: 96 }), "bottom-right");   // the atlas's scale bar (D75)
  state.map.on("error", (event) => console.warn("map:", event.error?.message ?? event));
  state.map.on("styleimagemissing", ({ id }) => {   // the water's hatch under a map view (D137)
    if (state.map.hasImage(id)) return;
    if (id === WATER_HATCH) state.map.addImage(id, waterHatchImage(), { pixelRatio: 2 });
  });
  return new Promise((resolve) => state.map.once("load", resolve));
}

function bindMapEvents() {
  const map = state.map;
  map.on("move", positionCard);
  map.on("zoom", () => {
    const band = zoomBand();
    if (band === state.zoomBand) return;
    const down = band < state.zoomBand;
    state.zoomBand = band;
    renderDotControls();
    renderLayerControl();
    if (down) closeCard();
  });
  map.on("moveend", refreshDots);
  map.on("moveend", declutterPins);   // after a zoom or a pan: overlaps and pins by the map's edge change
  // the mini cards ride their markers while the map moves and are placed again once it stops, so none jumps mid-drag
  map.on("moveend", placeMiniCards);
  map.on("resize", refitHold);   // the map's box follows the window, and the page's band when it moves there (placeStage)
  map.on("resize", placeMiniCards);
  // the side card grows ("More", a new headline) and the time pill comes and goes: the mini cards make room again
  const floatingBoxes = new ResizeObserver(placeMiniCards);
  for (const id of ["sheet", "time-strip"]) floatingBoxes.observe(document.getElementById(id));
  map.on("zoom", renderZoomButtons);
  map.on("mousemove", handlePointerMove);
  map.getCanvas().addEventListener("mouseleave", (event) => {
    document.getElementById("tooltip").hidden = true;
    if (!event.relatedTarget?.closest(".mini-card")) setHovered(null);   // a mini card lights its own area (drawMiniCards)
  });
  map.on("click", handleClick);
}

// Room left on the map's own box for what floats over it: the zoom hint at the top, the zoom buttons and "서울 전체"
// on the right, the map's bottom corner boxes at the bottom, and the side card on the left (D143)
function mapPadding() {
  const padding = { top: 40, right: 80, bottom: 80, left: 24 + sideCardRoom() };
  // Never leave less than 120 px of map: MapLibre refuses to fit into nothing
  const { clientWidth: width, clientHeight: height } = state.map.getContainer();
  const shrink = (a, b, size) => Math.min(1, (size - 120) / (padding[a] + padding[b]));
  const vertical = shrink("top", "bottom", height), horizontal = shrink("left", "right", width);
  return { top: padding.top * vertical, bottom: padding.bottom * vertical, left: padding.left * horizontal, right: padding.right * horizontal };
}

// Beside the side card the free map starts at its right edge, so Seoul's fit and its pins are not hidden under it
function sideCardRoom() {
  if (document.querySelector(".app").dataset.view !== "side") return 0;
  return document.getElementById("sheet").getBoundingClientRect().right - state.map.getContainer().getBoundingClientRect().left;
}

// Moves a point to the middle of the area the cards leave free (an offset does not change the map's padding)
function freeAreaOffset() {
  const padding = mapPadding();
  return [(padding.left - padding.right) / 2, (padding.top - padding.bottom) / 2];
}

function fitBounds([west, south, east, north], { animate = true } = {}) {
  state.map.fitBounds([[west, south], [east, north]], { padding: mapPadding(), animate, duration: animate ? 700 : 0 });
}

function fitSeoul({ animate = true } = {}) {
  fitBounds(SEOUL_BOUNDS, { animate });
}

// Spec 5.4: an opened area fills the map's box and is held there. Once the fit lands, the lowest zoom is the fitted
// zoom and the pan limit the fitted view grown by a quarter (area-hold.js). Without fit (an address search) the
// camera stays where it is and only the limits are set.
function holdArea(dong, { fit = true, animate = true } = {}) {
  const map = state.map;
  state.hold = null;   // first: the moveend that map.stop() fires must not apply an earlier hold
  map.stop();          // so an earlier move's moveend fires now, not after this fit has started
  map.setMinZoom(MIN_ZOOM);
  map.setMaxBounds(PAN_LIMITS);
  const camera = holdCamera(map, state.fitBoxes.get(dong.code));
  const hold = { code: dong.code, zoom: camera.zoom, applied: false };
  state.hold = hold;
  const apply = () => {
    if (state.hold !== hold) return;   // lifted, or moved to another area, before the fit landed
    setHoldLimits(camera);
    hold.applied = true;
    renderZoomButtons();
  };
  if (!fit) {
    apply();
    return;
  }
  map.once("moveend", apply);
  const still = !animate || matchMedia("(prefers-reduced-motion: reduce)").matches;
  map.easeTo({ center: camera.center, zoom: camera.zoom, duration: still ? 0 : 700 });
}

function setHoldLimits(camera) {
  state.map.setMinZoom(camera.zoom);
  state.map.setMaxBounds(camera.bounds);
}

function liftHold() {
  state.hold = null;
  state.map.setMaxBounds(PAN_LIMITS);
  state.map.setMinZoom(MIN_ZOOM);
  renderZoomButtons();
}

// The map's box changed size (the window, or the map moved into a page's band): the hold is worked out again for the
// new box. At the fit the area is fitted again; zoomed in past it, the camera stays and is only pulled inside the new
// limits.
function refitHold() {
  const hold = state.hold;
  if (!hold) return;
  if (!hold.applied) {
    holdArea(state.selected);   // the fit is still on its way: aim it at the new box
    return;
  }
  const map = state.map;
  const atFit = map.getZoom() <= hold.zoom + 0.01;
  const camera = holdCamera(map, state.fitBoxes.get(hold.code));
  hold.zoom = camera.zoom;
  setHoldLimits(camera);   // before the jump: the old lowest zoom would stop a smaller box's fit
  if (atFit) map.jumpTo({ center: camera.center, zoom: camera.zoom });
  renderZoomButtons();
}

// "−" looks disabled at the lowest zoom: the fit while an area is held
function renderZoomButtons() {
  const map = state.map;
  const atLimit = map.getZoom() <= map.getMinZoom() + 0.01;
  const zoomOut = document.getElementById("zoom-out");
  zoomOut.classList.toggle("at-limit", atLimit);
  zoomOut.setAttribute("aria-disabled", String(atLimit));
}

// ---------------------------------------------------------------------------
// Neighborhood shapes and names
// ---------------------------------------------------------------------------
function drawNeighborhoods() {
  const map = state.map;
  const features = state.data.dongs.map((dong, index) => {
    state.dongIndex.set(dong.code, index);
    const points = dong.polygons.flat(2);
    const lats = points.map((p) => p[0]), lngs = points.map((p) => p[1]);
    state.bboxes.set(dong.code, [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)]);
    state.fitBoxes.set(dong.code, centredBounds(dong.polygons));
    const coordinates = dong.polygons.map((rings) => rings.map((ring) => ring.map(([lat, lng]) => [lng, lat])));
    return { type: "Feature", id: index, properties: { code: dong.code }, geometry: { type: "MultiPolygon", coordinates } };
  });
  map.addSource("dongs", { type: "geojson", data: { type: "FeatureCollection", features } });

  // Everything outside Seoul is faded, so the city stands out (a large box with Seoul cut out of it)
  const seoulRings = state.data.seoul_outline.map(([outer]) => outer.map(([lat, lng]) => [lng, lat]));
  map.addSource("outside-seoul", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [coverBox(), ...seoulRings] } } });
  // The ink atlas (D75): the land outside Seoul fades into the ground, the city edge is a firm ink line
  // drawn see-through over white land, it shows exactly as the ground (round 4 measured #F6F7F5)
  map.addLayer({ id: "outside-seoul", type: "fill", source: "outside-seoul",
    paint: { "fill-color": underWhite(COLORS.ground, 0.8), "fill-opacity": 0.8 } }, OUTLINE_BEFORE);
  map.addLayer({ id: "seoul-border", type: "line", source: "outside-seoul",
    paint: { "line-color": COLORS.ink, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.2, 14, 2.2] } }, OUTLINE_BEFORE);

  // Suggested neighborhoods (and wishlist matches) get a blue outline; the selected one a dark ink outline
  const highlighted = ["boolean", ["feature-state", "highlighted"], false];
  // Close in, the tint thins (half by zoom 14, under a third at street level), so the streets and buildings stay readable
  const tint = ["coalesce", ["feature-state", "opacity"], 0];
  map.addLayer({ id: "dong-fill", type: "fill", source: "dongs",
    paint: { "fill-color": ["coalesce", ["feature-state", "color"], "#000000"],
             // D80: thins less than before (was half by 14), so the colours still tell areas apart close in
             "fill-opacity": ["interpolate", ["linear"], ["zoom"], 12, tint, 14, ["*", 0.75, tint], 16, ["*", 0.3, tint]] } },
  TINT_BEFORE);
  map.addLayer({ id: "dong-line", type: "line", source: "dongs",
    paint: { "line-color": ["case", highlighted, COLORS.map, COLORS.ink], "line-opacity": ["case", highlighted, 0.9, 0.3],
             "line-width": ["interpolate", ["linear"], ["zoom"], 10, ["case", highlighted, 1.4, 0.5], 14, ["case", highlighted, 2.2, 1]] } },
  OUTLINE_BEFORE);
  // The 25 구 borders (scripts/build_gu_borders.py), a darker ink line between the faint neighborhood lines
  map.addSource("gu-borders", { type: "geojson", data: state.guBorders });
  map.addLayer({ id: "gu-borders", type: "line", source: "gu-borders",
    paint: { "line-color": COLORS.ink, "line-opacity": 0.6, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1, 14, 1.8] } },
  OUTLINE_BEFORE);
  map.addLayer({ id: "dong-hover", type: "line", source: "dongs", filter: ["==", ["id"], -1],
    paint: { "line-color": COLORS.ink, "line-opacity": 0.6, "line-width": 2 } }, OUTLINE_BEFORE);
  map.addLayer({ id: "dong-selected", type: "line", source: "dongs", filter: ["==", ["id"], -1],
    paint: { "line-color": COLORS.ink, "line-width": 2.8 } }, OUTLINE_BEFORE);

  // Our own place names: the 25 구 when zoomed out, our 424 neighborhoods closer in (the base map's own place names
  // follow legal dongs, which differ from the 행정동 the data is about)
  const guPoints = new Map();
  const guNamesEn = new Map();
  for (const dong of state.data.dongs) {
    if (!guPoints.has(dong.gu)) guPoints.set(dong.gu, []);
    guPoints.get(dong.gu).push(dong.center);
    guNamesEn.set(dong.gu, dong.gu_en);
  }
  const point = ([lat, lng], properties) => ({ type: "Feature", properties, geometry: { type: "Point", coordinates: [lng, lat] } });
  const average = (centers) => [0, 1].map((i) => centers.reduce((sum, c) => sum + c[i], 0) / centers.length);
  // kept for hideCoveredGuNames: where each gu name sits
  state.guLabels = [...guPoints].map(([gu, centers]) => {
    const [lat, lng] = average(centers);
    return { name: gu, name_en: guNamesEn.get(gu), lngLat: [lng, lat] };
  });
  const labels = [
    ...[...guPoints].map(([gu, centers]) => point(average(centers), { kind: "gu", name: gu, name_en: guNamesEn.get(gu) })),
    ...state.data.dongs.map((dong) => point(dong.center,
      { kind: "dong", name: dong.dong.split(" ")[1], name_en: dong.dong_en, code: dong.code })),
  ];
  map.addSource("place-names", { type: "geojson", data: { type: "FeatureCollection", features: labels } });
  map.addLayer({ id: "gu-names", type: "symbol", source: "place-names", maxzoom: 11.5, filter: ["==", ["get", "kind"], "gu"],
    layout: { "text-field": placeLabelField(), "text-font": ["Noto Sans Medium"], "text-letter-spacing": 0.18,
              "text-size": ["interpolate", ["linear"], ["zoom"], 9, 11, 11, 14] },   // spaced like a printed atlas (D75)
    paint: { "text-color": "#4b4e52", "text-halo-color": "#ffffff", "text-halo-width": 1.8 } });
  map.addLayer({ id: "dong-names", type: "symbol", source: "place-names", minzoom: 11.5, maxzoom: 16, filter: dongNameFilter(),
    layout: { "text-field": placeLabelField(), "text-font": ["Noto Sans Regular"], "text-size": ["interpolate", ["linear"], ["zoom"], 12, 11, 15, 13.5] },
    paint: { "text-color": "#4b4e52", "text-halo-color": "#ffffff", "text-halo-width": 1.6 } });
}

// A box a little larger than the base map, for covers with a hole cut in them
function coverBox() {
  const [[west, south], [east, north]] = MAP_LIMITS;
  return [[west - 1, south - 1], [east + 1, south - 1], [east + 1, north + 1], [west - 1, north + 1], [west - 1, south - 1]];
}

// D112, D144: a chosen area stands out. Everything outside it fades, its labels, shops and colours too, so these two
// layers are added last, over every other; the area keeps its ink outline on top of the fade.
function addFocusLayers() {
  const map = state.map;
  map.addSource("focus-mask", { type: "geojson", data: EMPTY });
  map.addLayer({ id: "focus-mask", type: "fill", source: "focus-mask", layout: { visibility: "none" },
    paint: { "fill-color": COLORS.ground, "fill-opacity": FOCUS_MASK_OPACITY } });
  map.addLayer({ id: "focus-line", type: "line", source: "dongs", filter: ["==", ["id"], -1],
    paint: { "line-color": COLORS.ink, "line-width": 2.8 } });
}

// The cover with the area cut out of it. MapLibre reads a ring as a hole only when it turns the other way from the
// first ring (the box turns anticlockwise), so each of the area's outer rings is turned clockwise.
function focusMask(dong) {
  const clockwise = (ring) => {
    let turn = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) turn += (ring[i][0] - ring[j][0]) * (ring[i][1] + ring[j][1]);
    return turn > 0 ? ring : [...ring].reverse();
  };
  const holes = dong.polygons.map(([outer]) => clockwise(outer.map(([lat, lng]) => [lng, lat])));
  return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [coverBox(), ...holes] } };
}

// An area is open and no simulation runs (its 5-minute walk can cross the area's edge, so it keeps the whole map)
function isFocused() {
  return Boolean(state.selected) && !state.sim;
}

// Called with every panel update: when the open area changes, the fade, the pins, its shops and the shop controls
// follow. Leaving an area (not into a simulation) brings back the view the map had before it was opened.
function syncFocus() {
  const map = state.map;
  const code = isFocused() ? state.selected.code : null;
  if (!map?.getSource("focus-mask")) return;
  if (!state.selected && !state.focusCode) state.focusReturn = null;   // left from a simulation, where the cover was already off
  // kept before the hold moves the camera: with reduced motion its fit lands at once
  if (code && !state.focusReturn) state.focusReturn = { center: map.getCenter(), zoom: map.getZoom() };
  if (state.hold && state.hold.code !== code) liftHold();   // leaving, another area, or a simulation (code is null)
  if (code && !state.hold) {
    holdArea(state.selected, { fit: state.fitOnOpen });
    state.fitOnOpen = true;
  }
  if (code === state.focusCode) return;
  const back = !state.selected ? state.focusReturn : null;
  state.focusCode = code;
  closeCard();   // a building card belongs to the area left: back on the map screen its marker and ring are gone
  if (code) stopPlaying();   // the area opens still: each step of the hours would redraw its report
  document.getElementById("tooltip").hidden = true;   // a label from the hover before may name the area now open
  map.getSource("focus-mask").setData(code ? focusMask(state.selected) : EMPTY);
  map.setLayoutProperty("focus-mask", "visibility", code ? "visible" : "none");
  map.setFilter("focus-line", ["==", ["id"], code ? state.dongIndex.get(code) : -1]);
  state.dots.setFocusArea(code);   // D144: the open area's shops at any zoom
  if (!map.isMoving()) refreshDots();   // a fit on its way loads the store files where it lands (moveend), not where it starts
  restyleAll();
  drawPins();
  renderDotControls();   // the zoom hint and the shop controls: an open area's shops show at any zoom
  renderLayerControl();
  if (back) map.easeTo({ ...back, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 500 });
  if (!state.selected) state.focusReturn = null;
}

// Our gu and dong labels in the current language (each label carries both names)
function placeLabelField() {
  return ["get", getLanguage() === "en" ? "name_en" : "name"];
}

// Neighborhoods with a name pin or a mini card, so their plain label is left out
function dongNameFilter() {
  const carded = miniCardsShown() ? rankedCandidates().map(({ dong }) => dong) : [];
  const pinned = [...pinnedDongs(), ...carded].map((dong) => dong.code);
  return ["all", ["==", ["get", "kind"], "dong"], ["!", ["in", ["get", "code"], ["literal", pinned]]]];
}

function isCandidate(dong, trade = state.trade) {
  return Boolean(trade) && dong.trade_candidates.some((c) => c.trade === trade);
}

// Blue outline: wishlist matches while the wishlist is open, else the suggestions of the chosen trade (or of all trades)
function isHighlighted(dong) {
  if (state.wishlist) return state.wishMatches.has(dong.code);
  if (state.trade) return isCandidate(dong);
  return state.layer === "suggested" && Boolean(state.overview.byDong.get(dong.code)?.suggested.length);
}

// D147: the open area keeps the base map's own colours; the band's one line says where it stands
function styleDong(dong) {
  const tint = dong.code === state.focusCode ? NO_TINT : tintOf(dong);
  state.map.setFeatureState({ source: "dongs", id: state.dongIndex.get(dong.code) }, { ...tint, highlighted: isHighlighted(dong) });
}

function tintOf(dong) {
  if (state.wishlist) return state.wishMatches.has(dong.code) ? SUGGESTED_STYLE.one : NO_TINT;
  if (state.layer === "suggested") return suggestedTint(dong);
  const layer = LAYERS[state.layer];
  const value = layer.value ? layer.value(dong) : null;
  if (value === null) return NO_TINT;
  if (layer.diverging) {
    const { color, opacity } = gapStyle(simulatedGap(dong) ?? value);
    return { color, opacity };
  }
  return { color: layer.color, opacity: OPACITY_STEPS[classOf(layer, value)] };
}

// Opening view: a light blue where a trade has a gap, stronger where gaps passed the checks (suggested)
function suggestedTint(dong) {
  const summary = state.overview.byDong.get(dong.code);
  if (!summary) return NO_TINT;
  if (!summary.suggested.length) return SUGGESTED_STYLE.gapOnly;
  return summary.suggested.length > 1 ? SUGGESTED_STYLE.several : SUGGESTED_STYLE.one;
}

// While simulating, the simulated neighborhood shows its gap score with the new shop ("연 뒤") or without it
function simulatedGap(dong) {
  const gap = state.sim?.result?.competition.gap;
  if (!gap || state.sim.dong !== dong) return null;
  return state.sim.showAfter ? gap.after : gap.before;
}

function restyleAll() {
  const layer = LAYERS[state.layer];
  state.breaks = layer.value && !layer.diverging ? layerBreaks(layer) : null;
  for (const dong of state.data.dongs) styleDong(dong);
  syncBasePalette();
}

// D137: the base map in its Kakao/Naver colours, paler with grey water while a map view colours the areas blue
function syncBasePalette() {
  const palette = state.wishlist || state.layer !== "none" ? "calm" : "full";
  if (palette === state.basePalette) return;
  state.basePalette = palette;
  setBasePalette(state.map, palette);
}

function showOutline(layerId, dong) {
  state.map.setFilter(layerId, ["==", ["id"], dong ? state.dongIndex.get(dong.code) : -1]);
}

// Quantile limits. The hourly crowd uses all hours together, so colors can be compared across the day.
function layerBreaks(layer) {
  let values;
  if (layer.timed) {
    values = state.data.dongs.flatMap((dong) => [...dong.hourly.weekday, ...dong.hourly.weekend]);
  } else {
    values = state.data.dongs.map(layer.value).filter((v) => v !== null);
  }
  values.sort((a, b) => a - b);
  return [0.2, 0.4, 0.6, 0.8].map((share) => values[Math.floor(share * (values.length - 1))]);
}

function quantileClass(value, breaks) {
  const position = breaks.findIndex((limit) => value <= limit);
  return position === -1 ? breaks.length : position;
}

// 0 (lightest) to 4 (darkest): 4 is always the best for a founder, so low closures, competition and rent are dark (D94)
function classOf(layer, value) {
  const position = quantileClass(value, state.breaks);
  return layer.lowerIsBetter ? OPACITY_STEPS.length - 1 - position : position;
}

// The words under a ramp's light and dark ends
function legendWords(layer) {
  return layer.lowerIsBetter ? [t("bandHigh"), t("bandLow")] : [t("bandLow"), t("bandHigh")];
}

// Name pins: on the overview of every trade, the areas with a strongest lead (D80). A chosen trade's areas get mini
// cards instead (D145). The most important come first: they win when pins overlap (declutterPins).
function pinnedDongs() {
  if (state.trade || state.wishlist || state.sim || isFocused() || state.layer !== "suggested") return [];
  return strongDongsInOrder();
}

// At home, the areas where shops sell well, by their biggest gap among the trades that sell well: the order of the pins and of the lead list
function strongDongsInOrder() {
  const biggestStrongGap = (dong) => Math.max(...dong.trade_candidates
    .filter((c) => c.sales_per_shop === "high").map((c) => c.expected - c.actual));
  return state.data.dongs
    .filter((dong) => dong.trade_candidates.some((c) => c.sales_per_shop === "high"))
    .sort((a, b) => biggestStrongGap(b) - biggestStrongGap(a));
}

function candidateOf(dong, trade = state.trade) {
  return dong.trade_candidates.find((c) => c.trade === trade);
}

// A trade's suggested neighborhoods in one order for the list and the numbered pins:
// those whose shops already sell well first, then the biggest gap first
function rankedCandidates(trade = state.trade) {
  return state.data.dongs.filter((dong) => isCandidate(dong, trade)).map((dong) => ({ dong, candidate: candidateOf(dong, trade) }))
    .sort((a, b) => (b.candidate.sales_per_shop === "high") - (a.candidate.sales_per_shop === "high")
                    || a.dong.trades[trade].resid - b.dong.trades[trade].resid);
}

// The start steps' sample: the café list's first area with its own shop count and the usual one for its crowd
function startExample() {
  const first = rankedCandidates("카페")[0];
  if (!first) return null;
  return { dong: first.dong, actual: first.candidate.actual, usual: Math.round(first.candidate.expected) };
}

// "07": ranks and counts in two digits, like the numbered stops of a printed map
function pinRank(n) {
  return String(n).padStart(2, "0");
}

// A pin: the near-black dot sits on the neighborhood's centre, the rank and the name to its right (D75). The mini
// cards are drawn with the pins, so every change of view that redraws one redraws the other.
function drawPins() {
  for (const pin of state.pins) pin.remove();
  state.pins = [];
  state.map.setFilter("dong-names", dongNameFilter());
  pinnedDongs().forEach((dong, index) => {
    const button = document.createElement("button");
    button.className = "pin";
    button.type = "button";
    // D80: the pin carries only its number and name; "−25곳" on the map was hard to read, so the shop counts
    // live in the list and the report, said in words ("12곳 · 사람 수로 보면 보통 37곳")
    button.innerHTML = `<span class="pin-dot" aria-hidden="true"></span><span class="pin-rank">${pinRank(index + 1)}</span>`
      + `<span class="pin-name">${escapeHtml(placeName(dong))}</span>`;
    button.addEventListener("click", (event) => { event.stopPropagation(); selectDong(dong); });
    const holder = document.createElement("div");
    holder.appendChild(button);
    const pin = new maplibregl.Marker({ element: holder, anchor: "left", offset: [-8, 0] })
      .setLngLat([dong.center[1], dong.center[0]]).addTo(state.map);
    state.pins.push(pin);
  });
  showPins();
  drawMiniCards();
}

// Mini cards (D145, spec 4.1): on the map screen with a trade, each area worth a look gets a dot on its centre, a thin
// line and a small card with its rank, name and shop counts, in rankedCandidates' order. They replace the trade's
// numbered pins and the side card's list. Not with the wishlist or the customer map, nor on a page.
function miniCardsShown() {
  return Boolean(state.trade) && !isPageOpen() && !state.wishlist && !state.customers;
}

function drawMiniCards() {
  for (const { marker } of state.miniCards) marker.remove();
  state.miniCards = [];
  if (!miniCardsShown()) return;
  const ranked = rankedCandidates();
  ranked.forEach(({ dong, candidate }, index) => {
    const element = document.createElement("div");
    element.className = "mini-marker";
    element.style.zIndex = String(ranked.length - index);   // a line passing a higher rank's card goes under it
    element.innerHTML = `<svg class="mini-line" aria-hidden="true"><line x1="0" y1="0" x2="0" y2="0"/></svg>`
      + `<span class="mini-dot" aria-hidden="true"></span>`
      + `<button type="button" class="mini-card${dong === state.hovered ? " lit" : ""}" data-code="${dong.code}">`
      + `<span class="mini-rank">${pinRank(index + 1)}</span>`
      + `<span class="mini-name">${escapeHtml(placeName(dong))} <span class="mini-gu">${escapeHtml(guName(dong))}</span></span>`
      + `<span class="mini-count">${t("miniCardLine", candidate.actual, Math.round(candidate.expected))}</span></button>`;
    const card = element.querySelector(".mini-card");
    card.addEventListener("pointerenter", () => setHovered(dong));
    card.addEventListener("pointerleave", () => setHovered(null));
    card.addEventListener("click", (event) => { event.stopPropagation(); selectDong(dong); });   // not the map's click too
    const marker = new maplibregl.Marker({ element, anchor: "top-left" }).setLngLat([dong.center[1], dong.center[0]]).addTo(state.map);
    state.miniCards.push({ dong, marker });
  });
  placeMiniCards();
}

// Measures the cards, puts each where mini-cards.js finds room and draws its line from the dot to the card's nearest
// point. A card with no room hides with its dot and line. From zoom 15 they all hide, as the pins did: the shops show.
function placeMiniCards() {
  if (!state.miniCards.length) return;
  const map = state.map, closeUp = state.dots.active;
  for (const { marker } of state.miniCards) marker.getElement().hidden = closeUp;   // shown again before measuring
  if (closeUp) return;
  const origin = map.getContainer().getBoundingClientRect();
  const anchors = state.miniCards.map(({ dong, marker }) => {
    const at = map.project(marker.getLngLat()), card = marker.getElement().querySelector(".mini-card");
    // whole px, as MapLibre rounds a marker's place once the map stops
    return { x: origin.left + Math.round(at.x), y: origin.top + Math.round(at.y), width: card.offsetWidth,
             height: card.offsetHeight, avoid: areaScreenBox(dong, origin) };
  });
  const places = placeCards(anchors, miniCardBlocks(), origin);
  state.miniCards.forEach(({ marker }, index) => {
    const element = marker.getElement(), place = places[index], anchor = anchors[index];
    element.hidden = !place;
    if (!place) return;
    element.querySelector(".mini-card").style.transform = `translate(${place.left - anchor.x}px, ${place.top - anchor.y}px)`;
    const end = lineEnd(anchor, { ...place, right: place.left + anchor.width, bottom: place.top + anchor.height });
    const line = element.querySelector(".mini-line line");
    line.setAttribute("x2", end.x - anchor.x);
    line.setAttribute("y2", end.y - anchor.y);
  });
}

// An area's box on screen (page px), from its bounding box
function areaScreenBox(dong, origin) {
  const [west, south, east, north] = state.bboxes.get(dong.code);
  const northWest = state.map.project([west, north]), southEast = state.map.project([east, south]);
  return { left: origin.left + northWest.x, top: origin.top + northWest.y, right: origin.left + southEast.x, bottom: origin.top + southEast.y };
}

// What the mini cards keep clear of: the boxes over the map (coveredAreas), the top bar and the map's credit
function miniCardBlocks() {
  const more = [document.getElementById("top-bar"), state.map.getContainer().querySelector(".maplibregl-ctrl-bottom-right")]
    .map((element) => element.getBoundingClientRect()).filter((box) => box.width > 0 && box.height > 0);
  return [...coveredAreas(), ...more];
}

function showPins() {
  for (const pin of state.pins) pin.getElement().style.display = state.dots.active ? "none" : "";   // overview only
  declutterPins();
}

// A pin whose name would run past the map's right edge reads leftwards instead (style.css .pin.flip)
function flipPins() {
  const edge = state.map.getContainer().getBoundingClientRect().right;
  for (const pin of state.pins) {
    const button = pin.getElement().firstChild;
    button.classList.remove("flip");
    if (button.getBoundingClientRect().right > edge - 8) button.classList.add("flip");
  }
}

function overlaps(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

// A pin that would cover a more important one first drops its name box (the name stays for screen readers; style.css
// .pin.compact), then tries its rank on the dot's other side, above the dot and below it. A rank is never hidden
// (round 5: hidden ranks left gaps in the numbering): a dot on almost the same spot as a placed one adds its rank to that
// pin's ("05·06"); otherwise it keeps its last try, drawn under the higher ranks. A pin whose dot sits under the boxes
// in the map's corners, the floating cards or the zoom buttons, or off the map, is not drawn (rounds 5 and 6: a name
// peeked out beside them).
function declutterPins() {
  flipPins();
  const covered = coveredAreas();
  const map = state.map.getContainer().getBoundingClientRect();
  const placed = [];
  state.pins.forEach((pin, index) => {
    const element = pin.getElement();
    if (element.style.display === "none") return;
    element.style.zIndex = String(state.pins.length - index);
    const button = element.firstChild;
    button.classList.remove("compact", "above", "below", "merged");
    button.querySelector(".pin-also")?.remove();
    const dot = button.querySelector(".pin-dot").getBoundingClientRect();
    const middle = { left: dot.left + dot.width / 2, top: dot.top + dot.height / 2 };
    const offScreen = middle.left < map.left || middle.left > map.right || middle.top < map.top || middle.top > map.bottom;
    const underUi = offScreen || covered.some((area) => overlaps({ ...middle, right: middle.left, bottom: middle.top }, area));
    element.style.visibility = underUi ? "hidden" : "";
    if (underUi) return;
    const tries = [
      () => {},
      () => button.classList.add("compact"),
      () => button.classList.toggle("flip"),
      () => { button.classList.remove("flip"); button.classList.add("above"); },
      () => button.classList.replace("above", "below"),
    ];
    // only the rank and name can move: a dot touching a placed pin's dot would otherwise rule out every try
    let free = false;
    for (const step of tries) {
      step();
      const label = pinBox(button, { withDot: false });
      free = !placed.some((other) => overlaps(label, other.box));
      if (free) break;
    }
    // two dots on almost one spot (neighbouring areas at the city view): the earlier pin's rank reads "05·06"
    const twin = free ? null : placed.find((other) => Math.hypot(other.middle.left - middle.left, other.middle.top - middle.top) < SHARED_RANK_PX);
    if (twin) {
      button.classList.remove("above", "below");
      button.classList.add("merged");
      twin.rank.insertAdjacentHTML("beforeend", `<span class="pin-also" aria-hidden="true">·${pinRank(index + 1)}</span>`);
    }
    placed.push({ box: pinBox(button), middle, rank: button.querySelector(".pin-rank") });
  });
  hideCoveredGuNames(placed.map((pin) => pin.box));
}

// The screen boxes over the map: what sits in its corners, the time pill, the zoom buttons and, on the map screen, the
// floating card (a page sits beside its map band instead)
function coveredAreas() {
  return [...document.querySelectorAll(".map-corner > *, #time-strip, .zoom-controls, .app:not([data-view=page]) > #sheet")]
    .map((element) => element.getBoundingClientRect()).filter((box) => box.width > 0 && box.height > 0);
}

// What a pin draws: its dot (unless left out), its rank and (unless compact) its name box
function pinBox(button, { withDot = true } = {}) {
  const compact = button.classList.contains("compact");
  const boxes = [...button.children]
    .filter((part) => !(compact && part.classList.contains("pin-name")) && (withDot || !part.classList.contains("pin-dot")))
    .map((part) => part.getBoundingClientRect());
  return { left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)),
           top: Math.min(...boxes.map((b) => b.top)), bottom: Math.max(...boxes.map((b) => b.bottom)) };
}

// A gu name a pin would cover is left out, so the pins read first at the city view (round 2: pins sat on the names).
// The name's box is estimated from its letters: the gu-names text size (11 px at zoom 9 to 14 px at zoom 11),
// Korean letters about 1 em wide and English ones about 0.6 em, plus the 0.18 em letter spacing.
function hideCoveredGuNames(pinBoxes) {
  const map = state.map, english = getLanguage() === "en";
  if (!state.guLabels || !map.getLayer("gu-names")) return;   // pins can be drawn before the labels are added
  const origin = map.getContainer().getBoundingClientRect();
  const size = Math.min(14, Math.max(11, 11 + (map.getZoom() - 9) * 1.5));
  const covered = state.guLabels.filter((label) => {
    const at = map.project(label.lngLat);
    const text = english ? label.name_en : label.name;
    const halfWidth = (text.length * size * ((english ? 0.6 : 1) + 0.18)) / 2 + 2, halfHeight = size * 0.7;
    const box = { left: origin.left + at.x - halfWidth, right: origin.left + at.x + halfWidth,
                  top: origin.top + at.y - halfHeight, bottom: origin.top + at.y + halfHeight };
    return pinBoxes.some((pin) => overlaps(box, pin));
  }).map((label) => label.name);
  map.setFilter("gu-names", ["all", ["==", ["get", "kind"], "gu"], ["!", ["in", ["get", "name"], ["literal", covered]]]]);
}

// ---------------------------------------------------------------------------
// Pointer: hover and click on neighborhoods and store dots
// ---------------------------------------------------------------------------
function dongAt(point) {
  const feature = state.map.queryRenderedFeatures(point, { layers: ["dong-fill"] })[0];
  return feature ? state.data.dongs[feature.id] : null;
}

// How close the map is: 0 Seoul and 구 level, 1 neighbourhood level (shop markers), 2 street level (gray dots too)
function zoomBand() {
  const zoom = state.map.getZoom();
  if (zoom >= DOTS_MIN_ZOOM) return 2;
  return zoom >= LABELS_MIN_ZOOM ? 1 : 0;
}

// The store dot or shop marker closest to the pointer, within a few pixels (small dots are hard to hit exactly)
function storeDotAt(point) {
  if (!state.dots.streetLevel) return null;
  const box = [[point.x - HIT_RADIUS, point.y - HIT_RADIUS], [point.x + HIT_RADIUS, point.y + HIT_RADIUS]];
  const layers = ["store-icons", "shop-labels", "shop-outside", "store-icons-focus", "shop-labels-focus"];
  let best = null, bestDistance = Infinity;
  for (const feature of state.map.queryRenderedFeatures(box, { layers })) {
    const at = state.map.project(feature.geometry.coordinates);
    const y = at.y + (feature.properties.shift ?? 0);   // a stacked marker is drawn this far below its building's point
    const distance = (at.x - point.x) ** 2 + (y - point.y) ** 2;
    if (distance < bestDistance) {
      best = feature;
      bestDistance = distance;
    }
  }
  return best;
}

// The pointed-at area's outline, and its mini card lit with it
function setHovered(dong) {
  if (state.hovered === dong) return;
  state.hovered = dong;
  showOutline("dong-hover", dong);
  for (const card of state.miniCards) card.marker.getElement().querySelector(".mini-card").classList.toggle("lit", card.dong === dong);
}

function handlePointerMove(event) {
  const tooltip = document.getElementById("tooltip");
  if (event.originalEvent.target.closest(".mini-card")) {   // a mini card lights its own area (drawMiniCards)
    tooltip.hidden = true;
    return;
  }
  const dot = storeDotAt(event.point);
  const area = dongAt(event.point);
  const dong = isFocused() && area === state.selected ? null : area;   // D144: on a page the nearby areas answer
  setHovered(dong);
  state.map.getCanvas().style.cursor = dot || dong ? "pointer" : "";
  if (!dot && !dong) {
    tooltip.hidden = true;
    return;
  }
  if (dot) {
    const building = state.dots.buildingAt(dot.properties.building);
    const shown = building.stores.filter((s) => s.visible);
    tooltip.textContent = shown.length === 1 ? shown[0].name : `${building.name || building.address} · ${t("buildingStores", shown.length)}`;
  } else {
    tooltip.textContent = dongTooltip(dong);
  }
  tooltip.style.transform = `translate(${event.point.x + 14}px, ${event.point.y + 14}px)`;
  tooltip.hidden = false;
}

function dongTooltip(dong) {
  if (state.layer === "suggested" && !state.wishlist) {
    const summary = state.overview.byDong.get(dong.code);
    const place = fullPlaceName(dong);
    if (!summary) return place;
    const names = (list) => list.map(tradeName).join(", ");
    return summary.suggested.length ? `${place} · ${t("tooltipSuggested", names(summary.suggested.map((c) => c.trade)))}` :`${place} · ${t("tooltipGaps", names(summary.gaps))}`;
  }
  const layer = LAYERS[state.layer];
  const value = layer.value ? layer.value(dong) : null;
  return value === null || !layer.value ? fullPlaceName(dong) : `${fullPlaceName(dong)} · ${layerValueText(value)}`;
}

function handleClick(event) {
  document.getElementById("tooltip").hidden = true;      // the click answers it: the card or the report opens
  if (state.sim) {
    moveSimulation(event.lngLat.lng, event.lngLat.lat);
    return;
  }
  const dot = storeDotAt(event.point);
  if (dot) {
    openCard(state.dots.buildingAt(dot.properties.building));
    return;
  }
  closeCard();
  const dong = dongAt(event.point);
  // a click fits the area too (spec 5.4); on a page a nearby area replaces the open one (D144), whose own streets
  // keep it open
  if (dong && dong !== state.selected) selectDong(dong);
}

// ---------------------------------------------------------------------------
// Building card: every store in the building, by floor
// ---------------------------------------------------------------------------
function addBuildingHighlight() {
  state.map.addSource("building-highlight", { type: "geojson", data: EMPTY });
  state.map.addLayer({ id: "building-highlight-fill", type: "fill", source: "building-highlight",
    paint: { "fill-color": COLORS.ink, "fill-opacity": 0.1 } }, OUTLINE_BEFORE);
  state.map.addLayer({ id: "building-highlight-line", type: "line", source: "building-highlight",
    paint: { "line-color": COLORS.ink, "line-width": 1.6 } }, OUTLINE_BEFORE);
}

// The OpenStreetMap building outline under the store position, if the base map has one there
function highlightBuilding(building) {
  const at = state.map.project([building.lng, building.lat]);
  const near = state.map.queryRenderedFeatures([[at.x - 6, at.y - 6], [at.x + 6, at.y + 6]], { layers: ["buildings"] });
  const footprint = near.find((feature) => containsPoint(feature.geometry, building.lng, building.lat)) ?? near[0];
  state.map.getSource("building-highlight").setData(footprint ? { type: "Feature", properties: {}, geometry: footprint.geometry } : EMPTY);
}

function openCard(building) {
  state.card = building;
  state.dots.select(building);
  highlightBuilding(building);
  const card = document.getElementById("store-card");
  card.innerHTML = buildingCardHtml(building);
  card.querySelector(".store-close").addEventListener("click", closeCard);
  card.querySelector("#simulate-building")?.addEventListener("click", () => startSimulation(building.lng, building.lat));
  card.hidden = false;
  card.querySelector(".floor-list").scrollTop = 0;
  positionCard();
}

function buildingCardHtml(building) {
  const stores = building.stores;
  const hidden = stores.filter((s) => !s.visible).length;
  const competitors = state.trade ? stores.filter((s) => s.competitor).length : 0;
  const kinds = countBy(stores.map((s) => s.group)).map(([group, n]) =>
    `<span class="kind">${escapeHtml(groupName(state.meta.groups[group]))} ${n}</span>`);
  const floors = [...countBy(stores.map((s) => s.floor)).map(([floor]) => floor)].sort(floorOrder).map((floor) => {
    const here = stores.filter((s) => s.floor === floor).sort((a, b) => (b.competitor - a.competitor) || a.group - b.group);
    // a plain store's dot has its type's map colour (D80); competitors and extra kinds keep their own marks
    const dotStyle = (s) => (s.competitor || s.extra ? "" : ` style="background:${GROUP_COLORS[state.meta.groups[s.group].key]}"`);
    const items = here.map((s) => `<li class="${s.competitor ? "competitor" : ""}${s.extra ? " extra" : ""}${s.visible ? "" : " faded"}">
        <span class="dot"${dotStyle(s)}></span><span class="store-line"><b>${escapeHtml(s.name)}</b> <span>${escapeHtml(s.subtype)}</span></span></li>`);
    return `<li><p class="floor-label">${escapeHtml(floorLabel(floor))}</p><ul class="floor-stores">${items.join("")}</ul></li>`;
  });
  const label = building.name || building.address;
  const kakao = `https://map.kakao.com/link/map/${encodeURIComponent(label)},${building.lat},${building.lng}`;
  const roadview = `https://map.kakao.com/link/roadview/${building.lat},${building.lng}`;
  const simulate = state.trade
    ? `<button type="button" class="primary-button small" id="simulate-building">${t("simulateBuilding", tradeName(state.trade))}</button>` : "";
  return `
    <button class="icon-button store-close" type="button" aria-label="${t("close")}">×</button>
    <p class="store-name">${escapeHtml(label)}</p>
    ${building.name ? `<p class="store-meta">${escapeHtml(building.address)}</p>` : ""}
    <p class="building-count">${t("buildingStores", stores.length)}${hidden ? ` <span>· ${t("hiddenStores", hidden)}</span>` : ""}
      ${competitors ? `<span class="status status-risk"><span aria-hidden="true">!</span>${t("buildingCompetitors", tradeName(state.trade), competitors)}</span>` : ""}</p>
    <p class="kinds">${kinds.join("")}</p>
    <ul class="floor-list">${floors.join("")}</ul>
    ${simulate}
    <p class="card-links"><a href="${kakao}" target="_blank" rel="noopener">${t("kakaoMap")} ↗</a><a href="${roadview}" target="_blank" rel="noopener">${t("roadview")} ↗</a></p>`;
}

function floorLabel(floor) {
  return floor === -1 ? t("floorBasement") : floor === 0 ? t("floorUnknown") : t("floor", floor);
}

// Basement first, then 1층, 2층, ...; unknown floors last
function floorOrder(a, b) {
  const rank = (floor) => (floor === 0 ? 1000 : floor);
  return rank(a) - rank(b);
}

// Above the dot when there is room, otherwise below it; always inside the map's box, which a page's band makes low
// (its height caps the card's, style.css), with the arrow on the dot
function positionCard() {
  if (!state.card) return;
  const card = document.getElementById("store-card");
  const at = state.map.project([state.card.lng, state.card.lat]);
  const { clientWidth: width, clientHeight: height } = state.map.getContainer();
  const gap = 14, margin = 8;
  const below = at.y - card.offsetHeight - gap < margin;
  const left = Math.min(Math.max(at.x - card.offsetWidth / 2, margin), width - card.offsetWidth - margin);
  const beside = below ? at.y + gap : at.y - card.offsetHeight - gap;
  const top = Math.max(Math.min(beside, height - card.offsetHeight - margin), margin);   // shifted up off the bottom edge
  card.style.transform = `translate(${left}px, ${top}px)`;
  card.style.setProperty("--arrow-x", `${Math.min(Math.max(at.x - left, 16), card.offsetWidth - 16)}px`);
  card.classList.toggle("below", below);
}

function closeCard() {
  if (!state.card) return;
  state.card = null;
  state.dots.select(null);
  state.map.getSource("building-highlight").setData(EMPTY);
  document.getElementById("store-card").hidden = true;
}

// ---------------------------------------------------------------------------
// Store dots
// ---------------------------------------------------------------------------
async function refreshDots() {
  if (!state.dots.needsFiles) return;
  const bounds = state.map.getBounds();
  const codeOfGu = codeOfGuName();
  const guCodes = new Set();
  const openAreaOnly = state.map.getZoom() < LABELS_MIN_ZOOM;   // below zoom 14 only an open area's own shops show (D144)
  for (const dong of state.data.dongs) {
    if (openAreaOnly && dong.code !== state.dots.focusCode) continue;
    const [w, s, e, n] = state.bboxes.get(dong.code);
    if (n >= bounds.getSouth() && s <= bounds.getNorth() && e >= bounds.getWest() && w <= bounds.getEast()) guCodes.add(codeOfGu[dong.gu]);
  }
  await state.dots.refresh([...guCodes]);
}

function codeOfGuName() {
  return Object.fromEntries(Object.entries(state.meta.files).map(([code, file]) => [file.gu, code]));
}

// The shop controls on the map: from zoom 14 the "같이 볼 가게" picker, from zoom 15 also the gray-dot group chips
function renderDotControls() {
  const active = state.dots.active;
  showPins();
  document.getElementById("zoom-hint").hidden = state.dots.streetLevel;
  const filters = document.getElementById("dot-filters");   // in the map view menu
  filters.hidden = !state.dots.streetLevel;
  if (filters.hidden) return;
  let groupChips = "";
  if (active) {
    const chips = state.meta.groups.map((group, index) => {
      const on = state.dots.visibleGroups.has(index);
      // each chip shows its type's icon in its map colour, so the chips are also the key to the map (D80)
      return `<button type="button" class="chip group-chip${on ? " on" : ""}" data-group="${index}" aria-pressed="${on}">
        ${markerSvg("group", group.key)}${escapeHtml(groupName(group))}</button>`;
    });
    groupChips = `<div class="chip-row">${chips.join("")}</div>`;
  }
  filters.innerHTML = `${groupChips}${extraKindsHtml()}`;
  for (const chip of filters.querySelectorAll(".chip[data-group]")) {
    chip.addEventListener("click", () => {   // toggles without closing the menu
      const groups = new Set(state.dots.visibleGroups);
      const index = Number(chip.dataset.group);
      if (groups.has(index)) groups.delete(index); else groups.add(index);
      state.dots.setVisibleGroups(groups);
      renderDotControls();
      filters.querySelector(`.chip[data-group="${index}"]`)?.focus();   // the redraw dropped the focused chip
      if (state.card) openCard(state.dots.buildingByPosition(state.card));
    });
  }
  bindExtraKinds(filters);
}

// "같이 볼 가게": the picked kinds as chips (tap to remove) and a search box for up to 3
// The map's picker uses the prefix "extra"; the customer map's panel has its own, "similar"
function extraKindsHtml(prefix = "extra", title = t("extraTitle")) {
  const full = state.extraKinds.length >= MAX_EXTRA_KINDS;
  const chips = state.extraKinds.map((kind) => {
    const name = state.meta.subtypes[kind];
    return `<button type="button" class="chip on extra-chip" data-kind="${kind}" aria-label="${escapeHtml(t("removeKind", name))}">
      ${markerSvg("extra", kindIconKey(kind, state.meta))}<span>${escapeHtml(name)}</span><span class="remove" aria-hidden="true">×</span></button>`;
  });
  const placeholder = full ? t("extraFull") : t("extraPlaceholder");
  return `<div class="extra-kinds"><p class="extra-title">${title}</p><div class="extra-row">${chips.join("")}
    <div class="extra-search-box"><input type="search" id="${prefix}-search" autocomplete="off" aria-controls="${prefix}-results"
      aria-label="${escapeHtml(title)}" placeholder="${escapeHtml(placeholder)}"${full ? " disabled" : ""}>
    <div id="${prefix}-results" class="extra-results" role="listbox" hidden></div></div></div></div>`;
}

function bindExtraKinds(box, prefix = "extra") {
  for (const chip of box.querySelectorAll(".extra-chip")) {
    chip.addEventListener("click", () => {
      chooseExtraKinds(state.extraKinds.filter((kind) => kind !== Number(chip.dataset.kind)));
      focusExtraSearch(prefix);
    });
  }
  const input = box.querySelector(`#${prefix}-search`);
  input.addEventListener("input", () => renderExtraResults(input.value, prefix));
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") document.querySelector(`#${prefix}-results button[data-kind]`)?.click();
    if (event.key === "Escape") {
      input.value = "";
      renderExtraResults("", prefix);
    }
  });
}

// Only the result list is redrawn while typing, so the search box keeps its focus
function renderExtraResults(query, prefix = "extra") {
  const list = document.getElementById(`${prefix}-results`);
  const exclude = new Set([...(state.trade ? state.meta.trade_subtypes[state.trade] : []), ...state.extraKinds]);
  const found = searchKinds(query, state.meta, exclude);
  list.hidden = !query.trim();
  list.innerHTML = found.length ? found.map((kind) => {
    const group = state.meta.groups[state.meta.subtype_groups[kind]];
    return `<button type="button" role="option" data-kind="${kind}">${markerSvg("extra", kindIconKey(kind, state.meta))}
      <span>${escapeHtml(state.meta.subtypes[kind])}</span><span class="extra-group">${escapeHtml(groupName(group))}</span></button>`;
  }).join("") : `<p class="extra-none">${t("extraNone")}</p>`;
  for (const button of list.querySelectorAll("button[data-kind]")) {
    button.addEventListener("click", () => {
      chooseExtraKinds([...state.extraKinds, Number(button.dataset.kind)]);
      focusExtraSearch(prefix);
    });
  }
}

function focusExtraSearch(prefix = "extra") {
  const input = document.getElementById(`${prefix}-search`);
  if (input && !input.disabled) input.focus();
}

// Shops only: the picked kinds change the map, the legend and the building card, never the analysis
function chooseExtraKinds(kinds) {
  state.extraKinds = kinds;
  state.dots.setExtraKinds(kinds);
  renderDotControls();
  renderLayerControl();
  refreshDots();
  if (state.customers) renderSheet({ keepScroll: true });   // the customer map counts the picked kinds per area
  writeLink();
}

// ---------------------------------------------------------------------------
// Choosing a trade, a neighborhood, a map view
// ---------------------------------------------------------------------------
// The key view comes with the choice: the trade's gaps, or (no trade) gaps and suggestions for all trades
function chooseTrade(trade, render = true) {
  state.customers = null;                         // any trade (or "전체 업종") leaves the customer map
  if (state.sim) endSimulation(false);
  state.trade = trade;
  state.layer = trade ? "tradeGap" : "none";      // clearing the trade goes back to the plain map (D80)
  stopPlaying();
  if (state.wishlist && !trade) state.wishlist = state.wishlist.filter((key) => !CRITERIA.find((c) => c.key === key).needsTrade);
  if (state.wishlist) updateWishMatches();
  const own = new Set(trade ? state.meta.trade_subtypes[trade] : []);   // a picked kind of the new trade turns red
  state.extraKinds = state.extraKinds.filter((kind) => !own.has(kind));
  state.dots.extraSubtypes = state.extraKinds;
  state.dots.setMainTrade(trade);
  drawPins();
  closeCard();
  if (render) {
    renderAll();                                  // an open area stays open under the new trade (D121)
    if (!isFocused()) fitSeoul();
  }
  writeLink();
}

// An area's report opens as a page (its syncFocus fits and holds the area, holdArea). Another area chosen while one is
// open replaces it, so Back still goes where the first one came from.
// fit: false keeps the camera where it is (an address search has already flown to the building)
function selectDong(dong, { fit = true } = {}) {
  state.fitOnOpen = fit;
  showOutline("dong-selected", dong);
  if (state.selected && !state.compareOpen) {
    state.selected = dong;
    renderSheet();
  } else {
    if (state.compareOpen) endSimulation(false);   // a simulation under the compare page ends: the report shows, not the simulation
    openPage({ selected: dong, compareOpen: false });
  }
  writeLink();
}

// "전체 업종 보기": the overview of every trade is a page; Seoul fills its band at once. From an area's page (the map
// view menu, spec 4.3 and 4.4) it is a page of its own over that area, so the area is let go: Back holds it again.
function openOverview() {
  setLayer("suggested");
  showOutline("dong-selected", null);
  openPage({ overviewOpen: true, compareOpen: false, selected: null });
  fitSeoul({ animate: false });
}

// The overview is the page on show (no report or simulation opened over it)
function overviewShown() {
  return state.overviewOpen && !state.selected && !state.sim && !state.compareOpen;
}

// The map view menu: "every trade" opens the overview page; any other view closes it
function chooseLayer(layer) {
  if (layer === "suggested") {
    if (!state.overviewOpen) openOverview();
    return;
  }
  if (overviewShown()) goBack();
  setLayer(layer);
}

function setLayer(layer) {
  state.layer = layer;
  stopPlaying();
  restyleAll();
  drawPins();
  renderLayerControl();
  // on the map screen with nothing chosen, the start card floats on the plain map and moves aside for a map view
  if (!state.trade && !isPageOpen() && !state.wishlist && !state.customers) renderSheet();
}

// ---------------------------------------------------------------------------
// Pages (D143): an area's report, the simulation and the overview are full pages over the map screen, with the map
// moved into their band. Back (and Esc) returns to where the page was opened from: the stack keeps what lay under it.
// ---------------------------------------------------------------------------
function pageSnapshot() {
  return { selected: state.selected, overviewOpen: state.overviewOpen, compareOpen: state.compareOpen };
}

function hasPage(snapshot) {
  return Boolean(snapshot.selected || snapshot.overviewOpen || snapshot.compareOpen);
}

function isPageOpen() {
  return Boolean(state.selected || state.sim || state.overviewOpen || state.compareOpen);
}

function openPage(change) {
  setHovered(null);   // a mini card clicked to open this page leaves with the map screen before its pointerleave fires
  state.backStack.push(pageSnapshot());
  Object.assign(state, change);
  renderSheet();
}

// A simulation ends back on its report; otherwise the page under this one shows, or the map screen
function goBack() {
  if (state.sim && !state.compareOpen) {
    endSimulation();
    return;
  }
  const leftOverview = state.overviewOpen, leftCompare = state.compareOpen;
  const previous = state.backStack.pop() ?? { selected: null, overviewOpen: false, compareOpen: false };   // nothing under it: the map screen
  Object.assign(state, previous);
  if (overviewShown()) restoreOverviewChoices();
  showOutline("dong-selected", state.selected);
  renderSheet();
  if (leftCompare) drawPins();   // the mini cards come back on the map screen
  writeLink();
  // the map's box changed with the page; a held area is fitted to its new box by refitHold instead
  const boxChanged = state.overviewOpen !== leftOverview || (leftCompare && state.overviewOpen);
  if (boxChanged && !state.selected) fitSeoul({ animate: false });
}

// The overview is every business type at once, on its own map view (openOverview). A page over it may have chosen a
// business type (a lead) or another map view; Back to the overview gives it back as it was opened, with its pins.
function restoreOverviewChoices() {
  if (state.trade) {
    chooseTrade("", false);
    renderTradeMenu();
    renderDotControls();
  }
  if (state.layer !== "suggested") setLayer("suggested");
}

// "← Back to the map" when Back leads to the map screen, "← Back" when it leads to another page
function backLabel() {
  const below = state.backStack.at(-1);
  return below && hasPage(below) ? `← ${t("back")}` : t("backToMap");
}

function viewKind() {
  if (isPageOpen()) return "page";
  const startCard = !state.trade && !state.customers && !state.wishlist;
  return startCard && state.layer === "none" ? "start" : "side";
}

function mapBand() {
  return `<div id="map-band" class="map-band"></div>`;
}

// Before a view's HTML is replaced the stage waits in its home, so the swap never takes the map out of the document
function parkStage() {
  const stage = document.getElementById("map-stage");
  if (stage.parentElement.id !== "map-home") document.getElementById("map-home").append(stage);
}

// The stage goes into the page's band, or fills the window under the bar. The map headline goes with it on a page,
// where it is the band's colour key; on the map screen it is the floating card's first block.
function placeStage() {
  const stage = document.getElementById("map-stage");
  const band = document.getElementById("map-band");
  (band ?? document.getElementById("map-home")).append(stage);
  // a page with no band (the compare page) covers the map waiting at home: inert keeps Tab off its hidden controls
  document.getElementById("map-home").inert = !band && isPageOpen();
  const headline = document.getElementById("map-headline");
  if (band) stage.querySelector(".map-corner.top-left").prepend(headline);
  else document.getElementById("sheet").prepend(headline);
  const map = state.map;
  if (!map) return;   // the opening view painted before the map
  syncScrollZoom();
  // the canvas keeps the size of the map's last resize, so a different box means the stage changed size
  const box = map.getContainer(), canvas = map.getCanvas();
  if (box.clientWidth !== canvas.clientWidth || box.clientHeight !== canvas.clientHeight) map.resize();
}

// Spec 4.3: in a page's band the wheel scrolls the page and only Ctrl + wheel zooms the map, which says so when the
// founder scrolls over it (MapLibre's cooperative gestures). On exactly while the stage sits in a band: a page with no
// band keeps its map waiting at home.
function syncScrollZoom() {
  const gestures = state.map.cooperativeGestures;
  if (!document.querySelector("#map-band #map-stage")) {
    gestures.disable();
    return;
  }
  if (gestures.isEnabled()) return;
  // shortcut: MapLibre 5.24 has no public setter for UI strings; check on a MapLibre upgrade
  state.map._locale["CooperativeGesturesHandler.WindowsHelpText"] = t("mapCtrlZoom");
  state.map._locale["CooperativeGesturesHandler.MacHelpText"] = t("mapCmdZoom");
  gestures.enable();   // its message is written now, in the language of the moment
}

// "For reference only" sits in the map's bottom-left corner on the start screen, where no card says it (spec 4.1)
function renderReferenceCorner() {
  const corner = document.getElementById("reference-corner");
  corner.hidden = viewKind() !== "start";
  corner.textContent = t("referenceNote");
}

function stopPlaying() {
  clearInterval(state.playing);
  state.playing = null;
}

function togglePlay() {
  if (state.playing) {
    stopPlaying();
  } else {
    state.playing = setInterval(() => {
      state.hour = (state.hour + 1) % 24;
      restyleAll();
      renderLayerControl();
      if (state.selected) renderSheet({ keepScroll: true });   // played on a page (D144), the report stays where it was read
    }, PLAY_STEP_MS);
  }
  renderLayerControl();
}

// ---------------------------------------------------------------------------
// Rendering: top bar, sheet, map controls
// ---------------------------------------------------------------------------
function renderAll() {
  document.getElementById("language").textContent = getLanguage() === "ko" ? "EN" : "한국어";
  document.getElementById("help").setAttribute("aria-label", t("helpButton"));
  document.getElementById("help").innerHTML = `<span aria-hidden="true">?</span> ${t("helpShort")}`;   // a word, not only "?" (D80)
  document.getElementById("search").placeholder = t("searchPlaceholder");
  document.getElementById("zoom-in").setAttribute("aria-label", t("zoomIn"));
  document.getElementById("zoom-out").setAttribute("aria-label", t("zoomOut"));
  document.getElementById("seoul-all").textContent = t("seoulAll");
  document.getElementById("zoom-hint").textContent = t("zoomHint");
  document.getElementById("dots-loading").textContent = t("loadingStores");
  document.getElementById("sources").textContent = t("sources");
  document.querySelector(".brand").textContent = t("appName");
  document.getElementById("map").setAttribute("aria-label", t("mapLabel"));
  renderTradeMenu();
  renderSheet();
  restyleAll();
  renderLayerControl();
  renderDotControls();
  renderCompareButton();
}

// The top bar's trade menu (top bar design 5.2): the button names the chosen trade or the customer map, or asks for a
// trade on a near-black fill; the menu lists 전체 업종, every trade by group and, at its bottom right, the customer map (D135).
// With a choice made, a × beside the button starts over (D136).
function renderTradeMenu() {
  const button = document.getElementById("trade-menu-button");
  const list = document.getElementById("trade-menu-list");
  const customersOn = Boolean(state.customers);
  button.classList.toggle("chosen", Boolean(state.trade) || customersOn);
  button.classList.toggle("empty", !state.trade && !customersOn);
  button.innerHTML = state.trade
    ? `${tradeIcon(state.trade)}<span class="trade-name">${escapeHtml(tradeName(state.trade))}</span>${CHEVRON_ICON}`
    : customersOn ? `<span class="trade-name">${t("notOnList")}</span>${CHEVRON_ICON}`
    : `<span>${t("pickTrade")}</span>${CHEVRON_ICON}`;
  const clear = document.getElementById("trade-clear");
  clear.hidden = !state.trade && !customersOn;
  clear.setAttribute("aria-label", t("startOver"));
  clear.title = t("startOver");
  const current = state.customers ? null : state.trade;   // "" (전체 업종) when there is no trade and no customer map
  const item = (trade, label) => `<button type="button" role="menuitemradio" class="menu-item trade-item${trade === current ? " on" : ""}"
      data-trade="${escapeHtml(trade)}" aria-checked="${trade === current}">${label}</button>`;
  const trades = Object.keys(state.meta.trade_subtypes);   // founder_trades.csv order: most common trades first
  const groups = TRADE_GROUPS.map((key) => {
    const title = t("menuGroups")[key];
    const items = trades.filter((trade) => state.meta.trade_groups[trade] === key)
      .map((trade) => item(trade, `${tradeIcon(trade)}${escapeHtml(tradeName(trade))}`));
    return `<div class="trade-group" role="group" aria-label="${escapeHtml(title)}">
      <p class="menu-group-title">${escapeHtml(title)}</p>${items.join("")}</div>`;
  });
  list.innerHTML = `${item("", t("allTrades"))}<div class="trade-groups">${groups.join("")}</div>
    <div class="trade-menu-foot"><button type="button" role="menuitemradio" id="customers-open"
      class="menu-item customers-open${customersOn ? " on" : ""}" aria-checked="${customersOn}">${t("notOnList")}</button></div>`;
  for (const choice of list.querySelectorAll("[data-trade]")) {
    choice.addEventListener("click", () => {
      closeMenu(list);
      if (choice.dataset.trade === (state.customers ? null : state.trade)) return;   // the marked one again: nothing changes
      if (overviewShown()) goBack();   // a trade is read on the map screen, not under the overview
      chooseTrade(choice.dataset.trade);
    });
  }
  document.getElementById("customers-open").addEventListener("click", () => {
    closeMenu(list);
    if (!state.customers) openCustomers();
  });
  button.disabled = false;   // the menu works from its first drawing, once the map is ready
}

// The ×: every choice goes (trade, customer map, area, wishlist, simulation, extra shop kinds), back to the start map (D136)
function startOver() {
  closeWishlist();
  state.selected = null;
  state.overviewOpen = false;
  state.compareOpen = false;
  state.backStack = [];
  showOutline("dong-selected", null);
  state.extraKinds = [];
  chooseTrade("", false);   // also ends a simulation and the customer map, clears the map view and redraws the pins
  renderAll();
  fitSeoul();
  document.getElementById("trade-menu-button").focus();   // the × itself is gone
}

// keepScroll: a choice in a form redraws the view without jumping back to its top, and keeps the focus on its button
function renderSheet({ keepScroll = false } = {}) {
  const body = document.getElementById("sheet-body");
  body.classList.remove("early");
  body.removeAttribute("aria-busy");
  const focusedId = keepScroll && body.contains(document.activeElement) ? document.activeElement.id : "";
  parkStage();
  if (!isPageOpen()) {   // the map screen has nothing under it, and the next report opens on its main card (D149)
    state.backStack = [];
    story.report = "";
  }
  // before the stage changes size (back to the map screen, or into another page's band, D149): its resize must not fit
  // the area being left again
  if (state.hold && state.hold.code !== state.selected?.code) liftHold();
  const reportOnScreen = body.querySelector(".key-numbers[data-mode]") ? story.report : null;
  const compareOnScreen = body.querySelector(".compare-page") ? story.compareTrade : null;
  body.innerHTML = currentView();
  bindSheet();
  document.querySelector(".app").dataset.view = viewKind();
  placeStage();
  // D150: a report's card draws its picture when the report opens, not when the same report is drawn again; D151: so
  // does the compare page's step, when the page opens or its business type changes
  const openingCard = body.querySelector('.key-numbers[data-mode="steps"] .kn.current');
  if (openingCard && story.report !== reportOnScreen) drawPictures(openingCard);
  const openingStep = body.querySelector('.compare-page[data-mode="steps"] .compare-step.current');
  if (openingStep && story.compareTrade !== compareOnScreen) drawPictures(openingStep);
  renderReferenceCorner();
  if (!keepScroll) document.getElementById("sheet").scrollTop = 0;
  if (focusedId) document.getElementById(focusedId)?.focus({ preventScroll: true });
  syncFocus();
  renderMapHeadline();   // its third line is the chosen area's standing
}

function currentView() {
  if (state.compareOpen) return compareView();
  if (state.sim) return simulationView();
  if (state.selected) return state.customers ? customerDongView(state.selected) : dongView(state.selected);
  if (state.overviewOpen) return overviewView();
  if (state.customers) return customersView();
  if (state.wishlist) return wishlistView();
  if (state.trade) return tradeView();
  return startView();
}

// ----- Opening view: Seoul at a glance -----
// D80: the opening view chooses nothing. It says how to start in three steps; the overview of every trade's gaps
// is one tap away ("전체 업종 보기"), as a page of its own (D143).

// The three steps of the app, shown at home and in the welcome, each with the piece of screen it talks about
function startStepsHtml() {
  const example = startExample();   // steps 2 and 3 show a real area of the café list; without one they show no sample
  const pictures = [
    `<span class="trade-chip step-sample" aria-hidden="true">${tradeIcon("카페")}${escapeHtml(tradeName("카페"))}</span>`,
    // the map's own mini card (D145), so the sample looks like what the map shows
    example ? `<span class="mini-card step-sample" aria-hidden="true"><span class="mini-rank">${pinRank(1)}</span>`
      + `<span class="mini-name">${escapeHtml(placeName(example.dong))} <span class="mini-gu">${escapeHtml(guName(example.dong))}</span></span>`
      + `<span class="mini-count">${t("miniCardLine", example.actual, example.usual)}</span></span>` : "",
    example ? `<span class="kn step-sample" aria-hidden="true"><span class="kn-label">${escapeHtml(t("knShops", tradeName("카페")))}</span>`
      + `<span class="kn-value">${t("shopsNumber", example.actual)}</span><span class="kn-compare">${escapeHtml(t("knShopsCompare", example.usual))}</span></span>` : "",
  ];
  const steps = t("startSteps").map(([title, body], index) => `<li>
      <span class="step-number">${index + 1}</span>
      <div><p class="step-title">${title}</p><p class="step-body">${body}</p>${pictures[index]}</div></li>`);
  return `<ol class="steps start-steps">${steps.join("")}</ol>`;
}

// The start question's blank is a business type menu of its own (12/2 note, D129)
function startTradeSelect() {
  const trades = Object.keys(state.meta.trade_subtypes);
  const groups = TRADE_GROUPS.map((key) => {
    const options = trades.filter((trade) => state.meta.trade_groups[trade] === key)
      .map((trade) => `<option value="${escapeHtml(trade)}">${escapeHtml(tradeName(trade))}</option>`);
    return `<optgroup label="${escapeHtml(t("menuGroups")[key])}">${options.join("")}</optgroup>`;
  });
  return `<select id="start-trade" class="start-trade" aria-label="${escapeHtml(t("pickTrade"))}">
    <option value="" selected disabled>${escapeHtml(t("startBlank"))}</option>${groups.join("")}</select>`;
}

// D148: the card can fold to one pill, so the map is free; the pill brings it back
function startView() {
  if (state.startHidden) return `<button type="button" class="pill-button start-show" id="start-show">${t("startShow")}</button>`;
  return `<button type="button" class="icon-button start-hide" id="start-hide" aria-label="${escapeHtml(t("startHide"))}" title="${escapeHtml(t("startHide"))}">−</button>
    <h2 class="sheet-title start-question">${t("startQuestion", startTradeSelect())}</h2>
    <p class="sheet-lead">${t("startLead")}</p>
    ${startStepsHtml()}
    <div class="actions"><button type="button" class="primary-button" id="start-tour">${t("startTour")}</button></div>
    <section class="box start-more">
      <p class="box-headline">${t("startMoreTitle")}</p>
      <div class="start-links">
        <button type="button" class="secondary-button" id="show-overview">${t("startOverview")}</button>
        <button type="button" class="secondary-button" id="open-wishlist">${t("wishlistButton")}</button>
        <button type="button" class="secondary-button" data-open-customers>${t("ownConcept")}</button>
      </div>
    </section>`;
}

// Gaps of every trade at once (the old opening view, D54/D76), now behind a choice and with the method folded away
function overviewView() {
  const overview = state.overview;
  return `<div class="sheet-header"><button type="button" class="back-button" id="sheet-back">${backLabel()}</button>
      <div class="sheet-heading"><p class="eyebrow">${t("overviewTitle")}</p>
      <h2 class="sheet-title">${t("overviewHeadline", overview.candidateDongs)}</h2></div></div>
    ${mapBand()}
    ${referenceNote()}
    <p class="sheet-lead">${t("overviewIntro")}</p>
    <section class="box">
      <h3 class="box-headline">${t("tradeBarsTitle", tradeName(mostWorthALook().trade), mostWorthALook().total)}</h3>
      ${tradeBars()}
      <p class="fine-print">${t("tradeBarsNote")}</p>
    </section>
    <section class="box">
      <h3 class="box-headline">${t("leadsTitle", overview.strongDongs)}</h3>
      ${leadList()}
    </section>
    <details class="more"><summary>${t("overviewMethod")}</summary>
      <p class="sentence small">${insightSentence()}</p>
      ${funnelChart(overview)}
      ${chartHint(t("hintFunnel", overview.gapDongs, overview.candidateDongs, overview.strongDongs))}
      <p class="fine-print">${t("funnelNote", overview.byChance)}</p>
      <p class="check-line">${t("funnelCheck", overview.gaps, overview.robust)}</p>
      <p class="fine-print">${t("homeInsightSource")}</p>
    </details>`;
}

// The finding the method rests on: in which trades fewer shops went with higher sales per shop
function insightSentence() {
  const roomTrades = state.data.trade_patterns.filter((p) => p.pattern === "room").map((p) => tradeName(p.trade));
  const tested = state.data.trade_patterns.filter((p) => p.rho !== null).length;   // 독서실·스터디카페 has no sales to test (D139)
  return t("homeInsight", tested, roomTrades);
}

// Gaps -> suggestions -> strongest leads, as three shrinking bars (light blue, blue, then dark blue for the strongest)
function funnelChart(overview) {
  // counted in neighborhoods (곳), like the welcome and the map; the trade count (건) follows in the small line
  const rows = [
    { value: overview.gapDongs, label: t("funnelGaps", overview.gapDongs), sub: t("funnelGapsSub", overview.gaps), step: 1 },
    { value: overview.candidateDongs, label: t("funnelSuggested", overview.candidateDongs), sub: t("funnelSuggestedSub", overview.candidates.length), step: 2 },
    { value: overview.strongDongs, label: t("funnelStrong", overview.strongDongs), sub: t("funnelStrongSub", overview.strong.length), step: 3 },
  ];
  const items = rows.map((row) => `<li>
      <p class="funnel-label"><b>${row.label}</b> <span>${row.sub}</span></p>
      <div class="funnel-bar step-${row.step}" style="width:${Math.max(8, (row.value / overview.gapDongs) * 100)}%"></div></li>`);
  return `<ol class="funnel" aria-label="${t("funnelTitle")}">${items.join("")}</ol>`;
}

// Per trade: how many areas are worth a look, and how many of those also sell well
function tradeCounts() {
  return Object.keys(state.meta.trade_subtypes).map((trade) => {
    const here = state.overview.candidates.filter(({ candidate }) => candidate.trade === trade);
    return { trade, total: here.length, strong: here.filter(({ candidate }) => candidate.sales_per_shop === "high").length };
  });
}

// The first trade with the most areas worth a look: the bars' headline and the hint's example
function mostWorthALook() {
  return tradeCounts().reduce((best, count) => (count.total > best.total ? count : best));
}

// Suggested neighborhoods per trade: one blue bar each (the part where shops sell well in dark blue), with what a gap means for the trade
function tradeBars() {
  const counts = tradeCounts();
  const most = Math.max(...counts.map((c) => c.total));
  const rows = counts.map(({ trade, total, strong }) => {
    const pattern = state.data.trade_patterns.find((p) => p.trade === trade).pattern;
    const width = (total / most) * 100, strongWidth = total ? (strong / total) * 100 : 0;
    return `<li><button type="button" class="trade-bar" data-trade="${escapeHtml(trade)}" title="${escapeHtml(t("tradeBarTitle", tradeName(trade), total, strong))}">
        <span class="trade-bar-name">${escapeHtml(tradeName(trade))}</span>
        <span class="trade-bar-track"><span class="trade-bar-fill" style="width:${width}%"><span class="trade-bar-strong" style="width:${strongWidth}%"></span></span>
          <span class="trade-bar-value">${t("tradeBarValue", total, strong)}</span></span>
        ${statusChip(patternStatus(pattern), t("patternShort")[pattern])}
      </button></li>`;
  });
  const longest = mostWorthALook();
  return `<ul class="trade-bars">${rows.join("")}</ul>
    ${chartHint(t("hintTradeBars", tradeName(longest.trade), longest.total, longest.strong))}`;
}

function patternStatus(pattern) {
  return { room: "good", elsewhere: "risk", unclear: "neutral", untested: "neutral" }[pattern];
}

// The 18 strongest leads (gap + existing shops sell well), numbered by their area's pin on the map (round 5: the list
// counted trades, the map areas, so "04" named two places); an area's trades sit together, biggest gap first
function leadList() {
  const rank = new Map(strongDongsInOrder().map((dong, index) => [dong.code, index + 1]));
  const leads = state.overview.strong
    .map(({ dong, candidate }) => ({ dong, candidate, fewer: Math.max(1, Math.round(candidate.expected - candidate.actual)) }))
    .sort((a, b) => rank.get(a.dong.code) - rank.get(b.dong.code) || b.fewer - a.fewer);
  const shown = state.allLeads ? leads : leads.slice(0, LEADS_SHOWN);
  const items = shown.map(({ dong, candidate, fewer }) => {
    const ratio = dong.trades[candidate.trade].sales_per_shop / state.medians[candidate.trade].sales;
    return `<button type="button" class="place-card lead" data-rank="${pinRank(rank.get(dong.code))}" data-lead-trade="${escapeHtml(candidate.trade)}" data-code="${dong.code}">
      <span class="place-name"><span class="trade-tag">${escapeHtml(tradeName(candidate.trade))}</span>${escapeHtml(placeName(dong))} <span class="place-gu">${escapeHtml(guName(dong))}</span></span>
      <span class="place-line">${t("leadLine", fewer, ratio.toFixed(1))}</span></button>`;
  });
  const toggle = leads.length > LEADS_SHOWN
    ? `<button type="button" class="text-button" id="toggle-leads">${state.allLeads ? t("showFewerLeads") : t("showAllLeads", leads.length)}</button>` : "";
  return `<div class="place-list">${items.join("")}</div>${toggle}`;
}

// ---------------------------------------------------------------------------
// Reference-only notice (spec 5.5): the first-visit welcome, the ? help and the yellow note
// ---------------------------------------------------------------------------
const WELCOMED_KEY = "seoulScout.welcomed";

// Storage can be blocked (private mode, blocked site data): then the welcome simply shows on every visit
function readWelcomed() {
  try {
    return localStorage.getItem(WELCOMED_KEY) === "1";
  } catch {
    return false;
  }
}

function markWelcomed() {
  try {
    localStorage.setItem(WELCOMED_KEY, "1");
  } catch {
    // nothing to remember it in
  }
}

function referenceNote() {
  return `<p class="reference-note">${t("referenceNote")}</p>`;
}

// D80 onboarding: the welcome is the app in three steps, each next to the piece of screen it means, and one choice:
// try it on the real screen (the tour) or start. The figures that used to lead it are in the overview.
function welcomeView() {
  return `<h2 class="sheet-title">${t("welcomeTitle")}</h2>
    <p class="welcome-lead">${t("welcomeLeadSimple")}</p>
    ${startStepsHtml()}
    ${referenceNote()}
    <p class="sentence quiet">${t("welcomeBody")}</p>
    <div class="actions"><button type="button" class="secondary-button" id="welcome-skip">${t("welcomeSkip")}</button>
      <button type="button" class="primary-button" id="welcome-start" autofocus>${t("welcomeStart")}</button></div>`;
}

function helpView() {
  const about = t("aboutPoints").map((point) => `<li>${point}</li>`).join("");
  const colors = t("colorKey").map(([role, word, meaning]) =>
    `<li><span class="color-swatch swatch-${role}"></span><b>${word}</b> ${meaning}</li>`);
  return `<h2 class="sheet-title">${t("helpButton")}</h2>
    <section class="section"><h2 class="section-title">${t("howToTitle")}</h2>${startStepsHtml()}</section>
    <div class="actions tour-replay-row"><button type="button" class="primary-button" id="tour-replay">${t("helpTour")}</button></div>
    <section class="section" id="reading-guide"><h2 class="section-title">${t("guideTitle")}</h2>
      <ol class="about-points">${t("guideLines").map((line) => `<li>${line}</li>`).join("")}</ol></section>
    <section class="section"><h2 class="section-title">${t("colorKeyTitle")}</h2><ul class="color-key">${colors.join("")}</ul></section>
    <section class="section"><h2 class="section-title">${t("aboutTitle")}</h2><ul class="about-points">${about}</ul>
      <p class="fine-print">${t("sources")}</p></section>`;
}

// kind "welcome" (first visit) or "help" (the ? button); closing the welcome in any way counts as seen
function openHelp(kind) {
  const dialog = document.getElementById("help-dialog");
  dialog.dataset.kind = kind;
  dialog.setAttribute("aria-label", kind === "welcome" ? t("welcomeTitle") : t("helpButton"));
  document.getElementById("help-body").innerHTML = kind === "welcome" ? welcomeView() : helpView();
  document.getElementById("welcome-start")?.addEventListener("click", beginTour);
  document.getElementById("welcome-skip")?.addEventListener("click", () => {
    endTour();
    dialog.close();
  });
  document.getElementById("tour-replay")?.addEventListener("click", () => {
    dialog.close();
    openHelp("welcome");
  });
  if (!dialog.open) dialog.showModal();
}

// ---------------------------------------------------------------------------
// The tour (spec 5.7). The overlay is tour.js; here are the steps and the screen it leaves behind: however the
// tour ends (끝내기, ESC, ×, or 건너뛰기 after going back to the welcome), the screen is put back as it was.
// ---------------------------------------------------------------------------
const tour = { step: 0, saved: null };   // saved: the screen before the tour, while the tour runs

function viewSnapshot() {
  const customers = state.customers;
  return {
    trade: state.trade, layer: state.layer, selected: state.selected, overviewOpen: state.overviewOpen, compareOpen: state.compareOpen,
    customers: customers && { ...customers, who: [...customers.who], when: [...customers.when], narrow: [...customers.narrow] },
    wishlist: state.wishlist && [...state.wishlist], extraKinds: [...state.extraKinds],
    camera: { center: state.map.getCenter(), zoom: state.map.getZoom() },
    allAtOnce: story.allAtOnce,   // the tour shows the steps (showTourExample); the founder's choice comes back (D154)
  };
}

async function restoreView(saved) {
  if (saved.customers) {
    await openCustomers(saved.customers);
    if (state.customers) state.customers.name = saved.customers.name;   // null when customers.json failed to load
  } else {
    chooseTrade(saved.trade, false);
  }
  state.extraKinds = [...saved.extraKinds];
  state.dots.setExtraKinds(state.extraKinds);
  state.layer = saved.layer;
  state.wishlist = saved.wishlist;
  state.wishMatches = new Set();
  if (state.wishlist) updateWishMatches();
  state.selected = saved.selected;
  state.overviewOpen = saved.overviewOpen;
  state.compareOpen = saved.compareOpen;
  story.allAtOnce = saved.allAtOnce;
  // shortcut: the pages under a restored page are not kept, so its Back goes to the map screen; save the stack in
  // viewSnapshot if a tour started over a page opened from another page needs that page back
  state.backStack = [];
  showOutline("dong-selected", saved.selected);
  drawPins();
  renderAll();
  state.map.jumpTo(saved.camera);
  writeLink();
}

// The tour's own screens: a trade (or none) and maybe its example area, with nothing else open and no page under it
function showTourScreen(trade, dong) {
  chooseTrade(trade, false);
  state.wishlist = null;
  state.wishMatches = new Set();
  state.overviewOpen = false;
  state.compareOpen = false;
  state.backStack = [];
  state.selected = dong;
  showOutline("dong-selected", dong);
  renderAll();
}

// Step 2: Seoul at a glance
function showTourHome() {
  showTourScreen("", null);
  fitSeoul({ animate: false });
}

// Step 3: the example trade chosen, so the map shows its numbered areas and the headline explains the colours (D80:
// the opening map is plain, so there would be nothing to read)
function showTourTrade() {
  showTourScreen(TOUR_TRADE, null);
  fitSeoul({ animate: false });
}

// Steps 4 and 5: the example's report page, then the street around it in the page's map band
function showTourExample({ street = false } = {}) {
  const dong = tourDong();
  story.report = "";   // D149: the tour's report opens at step 1, on the main card it points at,
  story.allAtOnce = false;   // and in the steps, which its words teach
  showTourScreen(TOUR_TRADE, dong);
  // an offset, as the zoom-to-shops button does: a padding here would stay and stop the next fits from moving the map
  if (street) state.map.easeTo({ center: TOUR_SHOPS_CENTER, zoom: TOUR_STREET_ZOOM, offset: freeAreaOffset(), duration: 0 });
  else holdArea(dong, { animate: false });   // renderAll has started the hold already; this one lands at once
  if (street) document.getElementById("map-band")?.scrollIntoView({ block: "center" });
  else evidenceBox()?.scrollIntoView({ block: "nearest" });
}

function tourDong() {
  return state.data.dongs.find((dong) => dong.code === TOUR_DONG);
}

// Step 4 points at the report's main card (D80, D114: all seven cards are taller than a laptop screen)
function evidenceBox() {
  return document.querySelector("#sheet-body .key-numbers .kn-main");
}

// What each step points at, measured again on every frame by tour.js
function tourTargets(step) {
  const rectOf = (element) => element?.getBoundingClientRect();
  if (step === 2) return [rectOf(document.getElementById("trade-menu-button"))];
  if (step === 3) return [rectOf(document.getElementById("map-headline")), rectOf(document.getElementById("trade-menu-button"))];
  if (step === 4) {
    // the page ends at the window's edge: when a resize pushes the box past it, bring it back so its ring shows
    const box = evidenceBox(), rect = rectOf(box);
    if (rect && (rect.bottom > window.innerHeight || rect.top < 0)) box.scrollIntoView({ block: "nearest" });
    return [rectOf(box)];
  }
  const mapView = rectOf(document.getElementById("layer-toggle"));   // "같이 볼 가게" lives in its menu
  const point = state.map.project(TOUR_SHOPS_CENTER);
  const map = state.map.getContainer().getBoundingClientRect();
  const [width, height] = TOUR_MAP_BOX;
  const shops = new DOMRect(map.left + point.x - width / 2, map.top + point.y - height / 2, width, height);
  // 열어보기 is ringed only when the page shows all of it under the band
  const simulate = rectOf(document.getElementById("simulate-dong"));
  const simulateShows = simulate && simulate.top >= 0 && simulate.bottom <= window.innerHeight;
  return simulateShows ? [shops, mapView, simulate] : [shops, mapView];
}

function tourCopy(step) {
  const place = placeName(tourDong()), trade = tradeName(TOUR_TRADE);
  return {
    2: [t("tourTradeTitle"), t("tourTradeBody")],
    3: [t("tourMapTitle"), t("tourMapBody")],
    4: [t("tourReportTitle"), t("tourReportBody", place, trade)],
    5: [t("tourShopsTitle"), t("tourShopsBody", trade)],
  }[step];
}

// The welcome's start button: remember the screen once (going back to the welcome and on keeps the first one)
function beginTour() {
  tour.saved ??= viewSnapshot();
  document.getElementById("help-dialog").close();
  goToTourStep(2);
}

function goToTourStep(step) {
  tour.step = step;
  if (step === 1) {
    closeTour();
    openHelp("welcome");
    return;
  }
  if (step === 2) showTourHome();
  else if (step === 3) showTourTrade();
  else showTourExample({ street: step === 5 });
  const [title, body] = tourCopy(step);
  showTourStep({
    step, total: TOUR_STEPS, title, body, targets: () => tourTargets(step),
    onBack: () => goToTourStep(step - 1),
    onNext: () => (step === TOUR_STEPS ? endTour() : goToTourStep(step + 1)),
    onClose: () => endTour(),
  });
}

// Every way out of the tour ends here. With nothing saved (the welcome closed on a first visit) it does nothing.
async function endTour() {
  closeTour();
  const saved = tour.saved;
  tour.saved = null;                 // first: a second call while this one waits must not restore twice
  tour.step = 0;
  if (saved) await restoreView(saved);
}

// A status shown everywhere the same way: icon + word (+ what it is about), never color alone
function statusChip(status, label) {
  const word = t("statusWords")[status];
  return `<span class="status status-${status}"><span class="status-icon" aria-hidden="true">${STATUS[status].icon}</span>${label ? escapeHtml(label) : word}</span>`;
}

function statusLine(status, text) {
  return `<span class="status-text status-text-${status}"><span aria-hidden="true">${STATUS[status].icon}</span> ${text}</span>`;
}

// ----- One trade: its suggested neighborhoods -----
function tradeView() {
  const pattern = state.data.trade_patterns.find((p) => p.trade === state.trade);
  const count = rankedCandidates().length;   // the areas themselves are the map's mini cards (D145)
  const name = tradeName(state.trade);
  const { sales: salesMedian, close: closeMedian } = state.medians[state.trade];
  // D143 (spec 4.1 D1): the title and a hint on the card; the trade's pattern, the wishlist and Seoul's figures under "More"
  return `<h2 class="sheet-title">${t("tradeTitle", name, count)}</h2>
    ${referenceNote()}
    <p class="card-hint">${t("clickCardHint")}</p>
    ${count ? "" : `<p class="muted">${t("noCandidates")}</p>`}
    <details class="more trade-more"><summary>${t("tradeMore")}</summary>
      <p class="callout callout-${pattern.pattern}">${statusChip(patternStatus(pattern.pattern), t("patternShort")[pattern.pattern])} ${t("patterns")[pattern.pattern]}</p>
      <div class="actions"><button type="button" class="secondary-button" id="open-wishlist">${t("wishlistButton")}</button></div>
      <p class="subhead">${t("tradeSeoulTitle", name)}</p>
      <div class="kn-grid">
        ${keyNumber(t("knSalesSeoul"), salesMedian === null ? "–" : formatWon(salesMedian), t("knPer3Months"))}
        ${keyNumber(t("knCloseSeoul"), closeMedian === null ? "–" : `${closeMedian.toFixed(1)}%`, t("knCloseSeoulNote"))}
      </div>
      <p class="fine-print">${t("candidateExplain")} ${t("simHintTrade", name)}</p>
    </details>`;
}

// D80, D114: a report a shop owner reads in one look. The finding first, then 7 cards that each say what a number
// means for the business, with a small picture; the ask and its caveat (D113: no step-by-step story, no chart boxes);
// everything else (the area in words, the checks, notes, every figure) is folded under "자세히 보기".
function dongView(dong) {
  if (!state.trade) return pickTradeView(dong);
  const report = `${state.trade}|${dong.code}`;
  if (story.report !== report) {   // another area or business type starts at step 1 (spec 4.2)
    story.report = report;
    story.step = 0;
  }
  const cards = tradeCards(dong);
  return `
    ${sheetHeader(dong, { dataLine: true })}
    ${tradeVerdict(dong)}
    <section class="key-numbers" data-mode="${story.allAtOnce ? "all" : "steps"}" aria-label="${escapeHtml(t("readoutTitle"))}">
      <p class="eyebrow">${t("readoutTitle")}</p>
      ${storyControls(cards.map(cardLabel), story.step)}
      <div class="kn-grid">${cardsAroundBand(markCurrent(cards, story.step))}</div>
    </section>
    ${reportAsk(dong)}
    <div class="actions"><button type="button" class="primary-button" id="simulate-dong">${t("simulateHere", tradeName(state.trade))}</button></div>
    <div class="actions">
      <button type="button" class="secondary-button" id="zoom-stores">${t("zoomToStores")}</button>
      ${addCompareButton(dong)}
    </div>
    ${moreDetails(dong)}`;
}

// The map band follows the first row of cards (the main card and the next), so the main number stays on the first
// screen (spec 4.2); the CSS keeps it in the grid's second row whatever a grown card does to the rows
function cardsAroundBand(cards) {
  return [...cards.slice(0, 2), mapBand(), ...cards.slice(2)].join("");
}

// The report's header also says how old its data is, with the "for reference" note (D95: one line, not a box)
function sheetHeader(dong, { dataLine = false } = {}) {
  const kicker = [state.trade ? tradeName(state.trade) : "", guName(dong)].filter(Boolean).map(escapeHtml).join(" / ");
  const romanized = getLanguage() === "ko" ? `<span class="sheet-romanized">${escapeHtml(dong.dong_en)}</span>` : "";
  return `<div class="sheet-header">
      <button type="button" class="back-button" id="sheet-back">${backLabel()}</button>
      <div class="sheet-heading"><p class="kicker">${kicker}</p><h2 class="sheet-title report-title">${escapeHtml(placeName(dong))}</h2>
        <p class="sheet-subtitle">${romanized}${escapeHtml(typeName(dong.type))} · ${escapeHtml(zoneName(dong.zone))}</p>
        ${dataLine ? `<p class="data-line">${t("dataLine")}</p>` : ""}</div>
    </div>`;
}

function addCompareButton(dong) {
  const inCompare = state.compared.some((d) => d.code === dong.code);
  return `<button type="button" class="secondary-button" id="add-compare" ${inCompare ? "disabled" : ""}>${inCompare ? t("inCompare") : t("addCompare")}</button>`;
}

// D82: an area tapped without a trade opens no report; the panel asks for a trade, the area's leads first
function pickTradeView(dong) {
  const leads = state.overview.byDong.get(dong.code);
  const shown = new Set([...(leads?.suggested ?? []).map((c) => c.trade), ...(leads?.gaps ?? [])]);
  const others = Object.keys(state.meta.trade_subtypes).filter((trade) => !shown.has(trade))
    .map((trade) => `<button type="button" class="trade-chip" data-pick-trade="${escapeHtml(trade)}">${tradeIcon(trade)}${escapeHtml(tradeName(trade))}</button>`);
  return `
    ${sheetHeader(dong)}
    ${mapBand()}
    <p class="pick-trade-lead">${t("pickTradeLead")}</p>
    ${suggestedTradesSection(dong)}
    <section class="box">
      <h3 class="box-headline">${shown.size ? t("pickTradeOthers", others.length) : t("pickTradeAll", others.length)}</h3>
      <div class="chip-wrap">${others.join("")}</div>
    </section>
    <div class="actions">${addCompareButton(dong)}</div>`;
}

// D113: the step-by-step story is gone; its last step stays as the report's closing line: where to go and look,
// and why a gap is not a promise (Lesson 25: the ask and its caveat)
function reportAsk(dong) {
  const name = tradeName(state.trade);
  const pattern = state.data.trade_patterns.find((p) => p.trade === state.trade)?.pattern;
  const caveat = t("storyCaveat")[pattern] ?? t("storyCaveat").unclear;
  const hour = weekdayPeakHour(dong.hourly, state.nightTrades.has(state.trade) ? EVENING_HOURS : BUSINESS_HOURS);
  return `<p class="report-ask"><b>${escapeHtml(t("storyAsk", placeName(dong), hour, name))}</b>
    ${escapeHtml(caveat(name))}</p>`;
}

// The weekday's busiest hour between first and last, for the ask's "around {hour}"
function weekdayPeakHour(hourly, [first, last]) {
  let best = first;
  for (let hour = first; hour <= last; hour++) {
    if (hourly.weekday[hour] > hourly.weekday[best]) best = hour;
  }
  return best;
}

// D82: the area in words, before any trade's numbers: who is here (residents or visitors, weekdays or weekends),
// what kinds of shop it has, and Seoul's official 상권; the model's 7 inputs fold under it
const BUSY_BY_DAY = 1.5, BUSY_BY_NIGHT = 0.8;      // weekday day ÷ night crowd (Seoul's middle area: about 0.86)
const WEEKEND_MORE = 1.15, WEEKEND_FEWER = 0.85;   // weekend ÷ weekday afternoon crowd (Seoul's middle area: about 1.08)

function summarySentences(dong) {
  const info = dong.info, sentences = [];
  const dayNight = info.day_night_ratio;
  if (isKnown(dayNight)) {
    if (dayNight >= BUSY_BY_DAY) sentences.push(t("summaryByDay", dayNight.toFixed(1)));
    else if (dayNight <= BUSY_BY_NIGHT) sentences.push(t("summaryByNight", (1 / dayNight).toFixed(1)));
    else sentences.push(t("summaryMixed"));
  }
  const weekend = info.weekend_weekday_ratio;
  if (isKnown(weekend)) {
    if (weekend >= WEEKEND_MORE) sentences.push(t("summaryWeekendMore", Math.round((weekend - 1) * 100)));
    else if (weekend <= WEEKEND_FEWER) sentences.push(t("summaryWeekendFewer", Math.round((1 - weekend) * 100)));
    else sentences.push(t("summaryWeekendSame"));
  }
  const mix = info.shop_mix ?? [];
  const total = mix.reduce((sum, n) => sum + n, 0);
  if (total > 0) {
    const [first, second] = mix.map((n, group) => ({ n, group })).sort((a, b) => b.n - a.n);
    const share = (n) => Math.round((n / total) * 100);
    sentences.push(t("summaryShops", formatNumber(total), groupName(state.meta.groups[first.group]), share(first.n),
      groupName(state.meta.groups[second.group]), share(second.n)));
  }
  if (isKnown(info.n_districts)) sentences.push(t("summaryDistricts", Math.round(info.n_districts)));
  return sentences;
}

function areaSummary(dong) {
  const info = dong.info, sentences = summarySentences(dong), weekend = info.weekend_weekday_ratio;
  const percent = (share) => (isKnown(share) ? `${(share * 100).toFixed(1)}%` : "–");
  const inputs = [
    t("crowdNumber", formatNumber(dong.kpi.lp_wd_day)),
    `${formatNumber(dong.kpi.res_pop)}${t("people")}`,
    isKnown(weekend) ? t("timesNumber", weekend.toFixed(2)) : "–",
    percent(info.res_share_0_14), percent(info.res_share_65p), percent(info.long_foreign_share), percent(info.temp_foreign_share),
  ].map((value, index) => `<tr><td>${escapeHtml(t("inputLabels")[index])}</td><td>${value}</td></tr>`);
  return `<section class="area-summary">
      <p class="eyebrow">${t("summaryTitle")}</p>
      <p class="summary-text">${sentences.join(" ")}</p>
      <details class="summary-inputs"><summary>${t("inputsTitle")}</summary>
        <table class="figures">${inputs.join("")}</table>
        <p class="fine-print">${t("inputsNote")}</p></details>
    </section>`;
}

// One key number: what it is, the number, what it is compared with, and a chip only when it stands out (D95);
// the customer map's report and the trade list's Seoul figures still use it
function keyNumber(label, value, compare = "", chip = "", main = false) {
  return `<div class="kn${main ? " kn-main" : ""}"><p class="kn-label">${escapeHtml(label)}</p><p class="kn-value">${value}</p>`
    + `${compare ? `<p class="kn-compare">${compare}</p>` : ""}${chip}</div>`;
}

// The best fifth of Seoul's areas is good, the worst fifth risk; everything between gets no chip (D95: exceptions only)
function tileStatus(value, values, lowerIsBetter) {
  if (!Number.isFinite(value)) return null;
  if (betterThanTenths(value, values, lowerIsBetter) >= 8) return "good";
  if (betterThanTenths(value, values, !lowerIsBetter) >= 8) return "risk";
  return null;
}

function tileChip(value, values, lowerIsBetter) {
  const status = tileStatus(value, values, lowerIsBetter);
  return status ? statusChip(status) : "";
}

// "about 1 in 8": a closure rate in % as one shop in k; null when nothing closed or there is no rate
function oneIn(rate) {
  return Number.isFinite(rate) && rate > 0 ? Math.round(100 / rate) : null;
}

// Seoul's usual value is the middle of its areas; null when it is unknown or 0
function vsUsual(value, usual) {
  return Number.isFinite(value) && usual > 0 ? t("vsSeoulUsual", value / usual) : "";
}

const joinCompare = (...parts) => parts.filter(Boolean).join(" · ");
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);

// "+3% on a year ago", or "same as a year ago" when it rounds to 0; "" when unknown
function salesChangeText(change) {
  if (!isKnown(change)) return "";
  const rounded = Math.round(change);
  return rounded === 0 ? t("sameYearAgo") : t("salesChangeShort", signed(rounded));
}

// A word in near-black: what Seoul Scout points at (fewer shops than its crowd would usually mean)
function brandChip(label) {
  return `<span class="status status-brand"><span class="status-icon" aria-hidden="true">↓</span>${escapeHtml(label)}</span>`;
}

// The sentence above the numbers: does this area have fewer of the trade than its crowd would usually mean? (D81: said with its own numbers)
function verdictHeadline(dong) {
  const name = tradeName(state.trade);
  const values = dong.trades[state.trade] ?? {};
  const shops = values.shops ?? 0;
  const expected = isKnown(values.expected) ? Math.round(values.expected) : null;
  let headline = t("headShopsSimilar", name);
  if (expected !== null && values.resid <= -1) headline = t("verdictFewer", name, Math.max(1, expected - shops));
  else if (expected !== null && values.resid >= 1) headline = t("verdictMore", name, Math.max(1, shops - expected));
  // D81: the lead explained with the area's own numbers, not "similar areas"
  const reason = expected === null ? ""
    : t("verdictReason", formatNumber(dong.kpi.lp_wd_day), formatNumber(dong.kpi.res_pop), name, shops, expected);
  return { headline, reason };
}

function tradeVerdict(dong) {
  const candidate = dong.trade_candidates.find((c) => c.trade === state.trade);
  const { headline, reason } = verdictHeadline(dong);
  const tags = candidate ? statusChip("good", t("candidateTag")) : "";   // no star chip and no signal (12/2 note, D132)
  return `<section class="verdict">
      <h3 class="verdict-headline">${headline}</h3>
      ${reason ? `<p class="verdict-reason">${reason}</p>` : ""}
      ${tags ? `<p class="box-tag">${tags}</p>` : ""}
    </section>`;
}

// ---------------------------------------------------------------------------
// The report's cards (D114, the team note): each says what its number means for the business in one easy sentence,
// with a small picture and what it is compared with. The + button grows a card to two of the page's three columns with
// its picture twice as tall and its figures listed, moving the cards after it; it never covers the map.
// ---------------------------------------------------------------------------
const grownCards = { report: "", keys: new Set() };   // kept while the same trade and area stay open
// D149: the report's step, kept while the same business type and area stay open; "all at once" is kept for the visit.
// Memory only: not in the link, no history entry.
const story = { report: "", step: 0, compareTrade: null, compareStep: 0, allAtOnce: false };
const CARD_ORDER = {
  day: ["shops", "sales", "closures", "time", "buyers", "people", "rent", "spending"],
  night: ["shops", "time", "people", "sales", "closures", "buyers", "rent", "spending"],   // D115: the evening first
};
// The spending card (D120): the ten kinds in dongs.json, the kind a trade sells into, and when a kind is worth a sentence
const SPENDING_KINDS = ["groceries", "clothing", "household", "medical", "transport", "education", "nightlife", "leisure", "other", "eating_out"];
const TRADE_SPENDING = {
  카페: "eating_out", 제과점: "eating_out", 한식음식점: "eating_out", 분식: "eating_out", 치킨: "eating_out", "호프·주점": "eating_out",
  중식음식점: "eating_out", 일식음식점: "eating_out", 양식음식점: "eating_out", 패스트푸드점: "eating_out",
  교습학원: "education",
};
const SPENDING_ONE_KIND = 80;     // one kind takes this share or more of the area's money
const SPENDING_STANDS_OUT = 10;   // a kind this many points above Seoul's ordinary area

// A card grown in one report opens small in the next: another trade or another area
function resetGrownCards(report) {
  if (grownCards.report === report) return;
  grownCards.report = report;
  grownCards.keys.clear();
}

function tradeCards(dong) {
  resetGrownCards(`${state.trade}|${dong.code}`);
  const values = dong.trades[state.trade] ?? {}, name = escapeHtml(tradeName(state.trade));
  const night = state.nightTrades.has(state.trade);
  const cards = {
    shops: shopsCard(values, name), sales: salesCard(values, name), closures: closuresCard(dong, values, name),
    time: timeCard(values, name, night), buyers: buyersCard(values, name), people: peopleCard(dong, night), rent: rentCard(dong),
    spending: spendingCard(dong, state.trade),
  };
  return CARD_ORDER[night ? "night" : "day"].map((key) => cards[key]);
}

function card({ key, label, sentence, graph = "", more = "", compare = "", chip = "", main = false }) {
  const grown = Boolean(graph) && grownCards.keys.has(key);
  const grow = graph ? `<button type="button" class="kn-grow" aria-expanded="${grown}" aria-label="${escapeHtml(t(grown ? "knShrink" : "knGrow", label))}">`
    + `${grown ? "−" : "+"}</button>` : "";
  return `<div class="kn${main ? " kn-main" : ""}${grown ? " grown" : ""}" data-card="${key}">
      <div class="kn-head"><p class="kn-label">${escapeHtml(label)}</p>${grow}</div>
      <p class="kn-sentence">${sentence}</p>
      ${graph ? `<div class="kn-graph" aria-hidden="true">${graph}</div>` : ""}${graph && more ? `<div class="kn-more">${more}</div>` : ""}
      <p class="kn-compare">${compare || t("cellNoData")}</p>${chip}</div>`;
}

function toggleCard(button) {
  const element = button.closest(".kn"), key = element.dataset.card, grown = !grownCards.keys.has(key);
  if (grown) grownCards.keys.add(key);
  else grownCards.keys.delete(key);
  element.classList.toggle("grown", grown);
  button.setAttribute("aria-expanded", String(grown));
  button.setAttribute("aria-label", t(grown ? "knShrink" : "knGrow", element.querySelector(".kn-label").textContent));
  button.textContent = grown ? "−" : "+";
}

// ---------------------------------------------------------------------------
// D149: the report as steps, one card at a time on a stage with the map band beside it (spec 4.1, 4.2); "See all at
// once" shows the grid above (spec 4.4). A step or a mode switch changes the page in place: a redraw would move the map.
// ---------------------------------------------------------------------------

// A card's label as plain text, read from its HTML: each dot is named after its card
function cardLabel(cardHtml) {
  const template = document.createElement("template");
  template.innerHTML = cardHtml;
  return template.content.querySelector(".kn-label").textContent;
}

// The card on the stage carries "current"; the others stay in the page, hidden while stepping
function markCurrent(cards, step) {
  return cards.map((cardHtml, index) => (index === step ? cardHtml.replace('class="kn', 'class="kn current') : cardHtml));
}

// The row at the top of the stage: "1 / 8", Back, a dot per card, Next, and at its end the switch of layout. Above the
// card, Back and Next never move from step to step (spec 4.2, measured on 2026-12-04).
function storyControls(labels, step) {
  const dots = labels.map((label, index) => `<button type="button" class="story-dot" data-step="${index}"
      aria-label="${escapeHtml(t("storyDot", index + 1, label))}"${index === step ? ' aria-current="step"' : ""}></button>`);
  return `<div class="story-controls">
      <span class="story-count">${step + 1} / ${labels.length}</span>
      <button type="button" class="story-back" id="story-back"${step === 0 ? " disabled" : ""}>${t("storyBack")}</button>
      <div class="story-dots">${dots.join("")}</div>
      <button type="button" class="story-next" id="story-next"${step === labels.length - 1 ? " disabled" : ""}>${t("storyNext")}</button>
      <button type="button" class="pill-button story-mode" id="story-mode">${t(story.allAtOnce ? "storySteps" : "storyAll")}</button>
    </div>`;
}

// The step on show: the report's, or the compare page's (D151)
function currentStep() {
  return state.compareOpen ? story.compareStep : story.step;
}

// direction (1 forward, -1 back) is for the card's motion (spec 4.3). The report's cards, or the compare page's steps
// (D151): the section with a data-mode is the one or the other.
function showStep(index, direction) {
  const section = document.querySelector("#sheet-body [data-mode]");
  const cards = section.querySelectorAll(".kn-grid > .kn, .compare-steps > .compare-step");
  if (index < 0 || index >= cards.length) return;
  finishMotion(section);   // D150: a click never waits; the last step's motion ends where it was going
  const leaving = [...cards].find((card) => card.classList.contains("current")), entering = cards[index];
  if (entering !== leaving) {   // before the swap: the leaving card is copied as it shows on the stage
    turnStep(leaving, entering, direction);
    drawPictures(entering);
  }
  leaving?.classList.remove("current");
  entering.classList.add("current");
  section.querySelector(".story-count").textContent = `${index + 1} / ${cards.length}`;
  for (const dot of section.querySelectorAll(".story-dot")) {
    if (Number(dot.dataset.step) === index) dot.setAttribute("aria-current", "step");
    else dot.removeAttribute("aria-current");
  }
  const back = document.getElementById("story-back"), next = document.getElementById("story-next");
  back.disabled = index === 0;
  next.disabled = index === cards.length - 1;
  // the button pressed went off (Back on step 1, Next on the last): the focus moves to the other one, not to the page
  if (document.activeElement === back && back.disabled) next.focus();
  if (document.activeElement === next && next.disabled) back.focus();
  if (state.compareOpen) story.compareStep = index;
  else story.step = index;
}

function setAllAtOnce(on) {
  story.allAtOnce = on;
  if (state.compareOpen) {   // D151: the compare page's two layouts are drawn apart; it has no map to keep still
    renderSheet({ keepScroll: true });
    return;
  }
  const section = document.querySelector("#sheet-body .key-numbers[data-mode]");
  finishMotion(section);   // all at once has no step motion (D150): a leaving card's copy must not land in the grid
  section.dataset.mode = on ? "all" : "steps";
  document.getElementById("story-mode").textContent = t(on ? "storySteps" : "storyAll");
  placeStage();   // the band changed place and size: the map resizes and refitHold centres the area again
}

// The arrow keys step only on the report or the compare page in steps (D151), with no dialog or bar menu open, and
// never from a field or the map, where they move the cursor or pan the map (spec 4.2, Review Focus 3)
function storyKeysOn() {
  const stepping = document.querySelector('#sheet-body [data-mode="steps"]');
  const somethingOpen = document.querySelector("dialog[open], .bar-menu:not([hidden]), #store-card:not([hidden])");
  const focus = document.activeElement;
  const keysTaken = focus?.matches("input, select, textarea") || focus === state.map?.getCanvas();
  return Boolean(stepping) && !somethingOpen && !keysTaken;
}

// The chosen trade's values in every area, for where this one stands
function tradeValues(key) {
  return state.data.dongs.map((d) => d.trades[state.trade]?.[key]).filter(Number.isFinite);
}

// The shops against the usual for the crowd (D81), the year's change, and the gap in near-black when there are fewer
function shopsCard(values, name) {
  const shops = values.shops ?? 0, change = values.shops_change;
  const expected = isKnown(values.expected) ? Math.round(values.expected) : null, pair = shopsPair(values);
  return card({
    key: "shops", main: true, label: t("knShops", tradeName(state.trade)),
    sentence: t("knShopsSentence", name, shops, expected),
    graph: pair ? pairBars(...pair) : "",
    more: isKnown(change) ? `<p>${t("knShopsMore", shops - change, shops)}</p>` : "",
    compare: !isKnown(change) ? t("knNoYearAgo") : change === 0 ? t("sameYearAgo") : t("knShopsChange", signed(change)),
    chip: expected !== null && values.resid <= -1 ? brandChip(t("fewerVerdict", Math.max(1, expected - shops))) : "",
  });
}

// The two bars of the shops, sales and rent cards, each with its words: this area's value, then the usual one; null
// when the card draws none. The compare page draws the same pairs on one scale (D151).
function shopsPair(values) {
  if (!isKnown(values.expected)) return null;
  const shops = values.shops ?? 0, expected = Math.round(values.expected);
  return [{ name: t("pairHere"), value: shops, text: t("shopsNumber", shops) },
          { name: t("pairUsualCrowd"), value: expected, text: t("shopsAbout", expected) }];
}

function salesPair(values) {
  const sales = values.sales_per_shop, usual = state.medians[state.trade].sales;
  if (!isKnown(sales) || !(usual > 0)) return null;
  return [{ name: t("pairHere"), value: sales, text: formatWon(sales) }, { name: t("pairUsualSeoul"), value: usual, text: formatWon(usual) }];
}

function rentPair(dong) {
  const rent = dong.kpi.rent_small_shop, usual = state.middleRent;
  if (dong.info.rent_area_km > RENT_FAR_KM || !isKnown(rent) || !(usual > 0)) return null;
  return [{ name: t("pairHere"), value: rent, text: formatWon(shopRentMonth(rent)) },
          { name: t("pairUsualSeoul"), value: usual, text: formatWon(shopRentMonth(usual)) }];
}

function salesCard(values, name) {
  const sales = values.sales_per_shop, usual = state.medians[state.trade].sales, pair = salesPair(values);
  if (!isKnown(sales)) {
    return card({ key: "sales", label: t("knSales"), sentence: t("knSalesNone", name),
                  compare: isKnown(usual) ? t("knSeoulCompare", name, formatWon(usual)) : "" });
  }
  return card({
    key: "sales", label: t("knSales"), sentence: t("knSalesSentence", name, formatWon(roundForStory(sales))),
    graph: pair ? pairBars(...pair) : "",
    more: `<p>${t("knSalesMonth", formatWon(sales / 3))}</p>`,
    compare: joinCompare(salesChangeText(values.sales_change), vsUsual(sales, usual)),
    chip: tileChip(sales, tradeValues("sales_per_shop"), false),
  });
}

// "about 1 in 8", or "about 7 in 10" when most closed (1 in k stops reading well below 1 in 3)
function closureShare(rate) {
  return rate >= 40 ? t("closeTenths", Math.round(rate / 10)) : t("closeOneIn", oneIn(rate));
}

// Ten houses, as many filled as the share of the trade's shops that closed in a year (the team note); red only in
// Seoul's worst fifth (D95). Without the trade's count, the area's count over all trades is the comparison.
function closuresCard(dong, values, name) {
  const close = values.close_rate, usual = state.medians[state.trade].close;
  const usualText = usual > 0 ? t("knCloseUsual", closureShare(usual)) : "";
  if (!isKnown(close)) {
    const all = dong.kpi.close_rate_total;
    return card({ key: "closures", label: t("knClose"), sentence: t("knCloseUnknown", name),
                  compare: !isKnown(all) ? usualText : all > 0 ? t("knCloseAllCompare", closureShare(all)) : t("knCloseAllNone") });
  }
  const status = tileStatus(close, tradeValues("close_rate"), true);
  return card({
    key: "closures", label: t("knClose"),
    sentence: close > 0 ? t("knCloseSentence", name, closureShare(close)) : t("knCloseNone", name),
    graph: housesGraph(close, status === "risk"), more: `<p>${t("knHousesMore")}</p>`,
    compare: usualText, chip: status ? statusChip(status) : "",
  });
}

// When the trade sells: the busiest of the source's six time bands on a line of the day (the team note, D117); a night
// trade says its share after 17:00 first, against all of Seoul's (D115)
function timeCard(values, name, night) {
  const shares = values.time, shops = values.shops ?? 0, { timeBand: usual, evening } = state.medians[state.trade];
  const compare = night ? t("knTimeEveningUsual", Math.round(evening * 100))
    : usual === null ? "" : t("knTimeUsual", t("timeBands")[usual]);
  if (!shares || shops < MIN_MIX_SHOPS) {
    return card({ key: "time", label: t("knTime"), compare,
                  sentence: shops < MIN_MIX_SHOPS ? t("knTimeTooFew", name, shops) : t("knTimeNone", name) });
  }
  const busiest = shares.indexOf(Math.max(...shares)), band = t("timeBands")[busiest];
  return card({
    key: "time", label: t("knTime"), compare,
    sentence: night ? t("knTimeEvening", name, t("wonOf10k", eveningShare(shares) * 100), band)
      : t("knTimeSentence", name, band, t("wonOf10k", shares[busiest] * 100)),
    graph: timeStrip(shares, { night }), more: shareList(shares, t("timeBands")),
  });
}

// Who buys: the biggest age group's share of sales, as a pie (the team note); every group and women's share when grown
function buyersCard(values, name) {
  const ages = values.age, shops = values.shops ?? 0, usual = state.medians[state.trade].ageGroup;
  if (!ages || shops < MIN_MIX_SHOPS) {
    return card({ key: "buyers", label: t("knBuyers"),
                  sentence: shops < MIN_MIX_SHOPS ? t("knBuyersTooFew", name, shops) : t("knBuyersNone", name),
                  compare: usual === null ? "" : t("knBuyersUsual", t("buyerAgePhrases")[usual], false) });
  }
  const top = ages.indexOf(Math.max(...ages));
  const women = isKnown(values.female) ? `<p>${t("knWomen", Math.round(values.female * 100))}</p>` : "";
  return card({
    key: "buyers", label: t("knBuyers"),
    sentence: t("knBuyersSentence", t("buyerAgePhrases")[top], Math.round(ages[top] * 100), name),
    graph: pieGraph(ages), more: `${shareList(ages, t("buyerAges"))}${women}`,
    compare: usual === null ? "" : t("knBuyersUsual", t("buyerAgePhrases")[usual], usual === top),
  });
}

// The average weekday evening crowd (EVENING_HOURS), from the hourly foot traffic
function eveningCrowd(dong) {
  const hours = dong.hourly.weekday.slice(EVENING_HOURS[0], EVENING_HOURS[1] + 1);
  return hours.every(Number.isFinite) ? hours.reduce((sum, n) => sum + n, 0) / hours.length : NaN;
}

// The people here on weekday afternoons, or evenings for a night trade (D115): a sentence only (the team note)
function peopleCard(dong, night) {
  const crowdOf = night ? eveningCrowd : (d) => d.kpi.lp_wd_day;
  const crowd = crowdOf(dong), label = t(night ? "knCrowdEvening" : "knCrowd");
  const all = state.data.dongs.map(crowdOf).filter(Number.isFinite);
  if (!Number.isFinite(crowd)) return card({ key: "people", label, sentence: t("cellNoData") });
  return card({
    key: "people", label,
    sentence: t(night ? "knCrowdEveningSentence" : "knCrowdSentence", formatNumber(roundForStory(crowd)), tenthsText(crowd, all, false, "crowd")),
    compare: t("knCrowdUsual", formatNumber(roundForStory(median(all)))), chip: tileChip(crowd, all, false),
  });
}

// What a 10-pyeong (33 ㎡) shop pays a month, from rent in 천원 per ㎡ a month
function shopRentMonth(perSquareMetre) {
  return perSquareMetre * 1000 * 33;
}

// Rent as a founder counts it: what a 10-pyeong shop pays a month, against Seoul's middle area; a survey point more
// than RENT_FAR_KM away says nothing about this area (D116)
function rentCard(dong) {
  const rent = dong.kpi.rent_small_shop, km = dong.info.rent_area_km;
  const where = t("knRentWhere", escapeHtml(surveyPointName(dong)), km === 0 ? 0 : km.toFixed(1));
  if (km > RENT_FAR_KM) return card({ key: "rent", label: t("knRent"), sentence: t("knRentFarSentence", km.toFixed(1)), compare: where });
  if (!isKnown(rent)) return card({ key: "rent", label: t("knRent"), sentence: t("knRentNone"), compare: where });
  const near = state.data.dongs.filter((d) => d.info.rent_area_km <= RENT_FAR_KM).map((d) => d.kpi.rent_small_shop).filter(Number.isFinite);
  const pair = rentPair(dong);
  return card({
    key: "rent", label: t("knRent"), sentence: t("knRentSentence", formatWon(roundForStory(shopRentMonth(rent)))),
    graph: pair ? pairBars(...pair) : "",
    more: `<p>${where}</p>`,
    compare: joinCompare(t("rentNumber", rent), vsUsual(rent, state.middleRent)), chip: tileChip(rent, near, true),
  });
}

// Where the area's money goes (D120): out of every 1만 원 spent here (D131), how much each kind takes, against Seoul's
// ordinary area. The highlighted kind is the one the trade sells into, else the one the sentence names.
function spendingFinding(spending, usual) {
  const byShare = [...SPENDING_KINDS].sort((a, b) => spending[b] - spending[a]);
  if (spending[byShare[0]] >= SPENDING_ONE_KIND) return { rule: "oneKind", kind: byShare[0] };
  const lift = (kind) => spending[kind] - usual[kind];
  const standout = [...SPENDING_KINDS].sort((a, b) => lift(b) - lift(a))[0];
  if (lift(standout) >= SPENDING_STANDS_OUT) return { rule: "standsOut", kind: standout };
  return { rule: "likeUsual", kind: byShare[0] };
}

function spendingCard(dong, trade) {
  const spending = dong.spending, usual = state.spendingUsual, kinds = t("spendingKinds"), won = (share) => t("wonOf10k", share);
  const finding = spendingFinding(spending, usual), name = (kind) => kinds[kind];
  const sentence = {
    oneKind: () => t("knSpendingOneKind", name(finding.kind), won(spending[finding.kind])),
    standsOut: () => t("knSpendingStandsOut", name(finding.kind), won(spending[finding.kind]), won(usual[finding.kind])),
    likeUsual: () => t("knSpendingLikeUsual", name(finding.kind), won(spending[finding.kind])),
  }[finding.rule]();
  const highlight = TRADE_SPENDING[trade] ?? finding.kind;
  const byShare = [...SPENDING_KINDS].sort((a, b) => spending[b] - spending[a]);
  const shown = new Set([...byShare.slice(0, 4), highlight, finding.kind]);
  const rows = byShare.map((kind) => `<tr><td>${escapeHtml(name(kind))}</td><td>${spending[kind].toFixed(1)}%</td>`
    + `<td>${t("knSpendingCell", usual[kind].toFixed(1))}</td></tr>`);
  return card({
    key: "spending", label: t("knSpending"), sentence,
    graph: spendingBars(spending, byShare.filter((kind) => shown.has(kind)), highlight),
    more: `<table class="figures">${rows.join("")}</table><p>${t("knSpendingNote")}</p>`,
    compare: t("knSpendingCompare", name(highlight), won(spending[highlight]), won(usual[highlight])),
  });
}

// The spending card's bars: one row per kind, in the order given, the highlighted kind in blue, each with the tick
// of Seoul's ordinary area
function spendingBars(spending, kinds, highlight) {
  const usual = state.spendingUsual, names = t("spendingKinds");
  const rows = kinds.map((kind) => `<div class="spend-row${kind === highlight ? " on" : ""}">`
    + `<span class="spend-name">${escapeHtml(names[kind])}</span><span class="spend-track">`
    + `<i class="spend-fill" style="width:${spending[kind].toFixed(1)}%"></i>`
    + `<i class="spend-usual" style="left:${usual[kind].toFixed(1)}%"></i></span></div>`);
  return `<div class="spend-bars">${rows.join("")}</div>`;
}

// ----- The cards' pictures -----
// Two bars: this area in ink, the usual hatched (the "typical" style), each with its name and value above it. top is
// the value of a full bar: the longer of the two, or the compare page's longest among its areas (D151)
function pairBars(here, usual, top = Math.max(here.value, usual.value) || 1) {
  const row = (part, typical) => `<div class="pair-row"><span class="pair-text">${escapeHtml(part.name)} · ${escapeHtml(part.text)}</span>`
    + `<i${typical ? ' class="typical"' : ""} style="width:${part.value > 0 ? Math.max(1, (100 * part.value) / top).toFixed(1) : 0}%"></i></div>`;
  return `<div class="pair-bars">${row(here, false)}${row(usual, true)}</div>`;
}

const HOUSE = "M1.5 6.5 6 2l4.5 4.5V11h-9Z";   // one house in a 12 × 12 box

// Ten houses, the closed share filled in ink (red when risky); a part-closed house is filled in part
function housesGraph(rate, risky) {
  const closed = Math.min(10, rate / 10), fill = risky ? COLORS.risk : COLORS.ink;
  const houses = Array.from({ length: 10 }, (_, i) => {
    const part = Math.max(0, Math.min(1, closed - i)), width = (12 * part).toFixed(2);
    const filled = part > 0 ? `<svg class="house-fill" width="${width}" height="12" viewBox="0 0 ${width} 12"><path d="${HOUSE}" fill="${fill}"/></svg>` : "";
    return `<g class="house" transform="translate(${i * 13} 0)">${filled}<path d="${HOUSE}" fill="none" stroke="${COLORS.ink}" stroke-linejoin="round"/></g>`;
  });
  return `<svg class="houses" viewBox="0 0 129 12">${houses.join("")}</svg>`;
}

const SALES_BANDS = [[0, 6], [6, 11], [11, 14], [14, 17], [17, 21], [21, 24]];   // the hours of t("timeBands")

// The hours of the line of the day, from 10:00 to 24:00 (the team note). D117: it starts at 06:00 when 6–11h is the
// busiest band, and runs on to 06:00 (30) for night trades (D115) or when 0–6h is the busiest.
function timeWindow(shares, night) {
  const busiest = shares.indexOf(Math.max(...shares));
  return [busiest === 1 ? 6 : 10, night || busiest === 0 ? 30 : 24];
}

// One line of the day over timeWindow's hours, the busiest band in blue with an ink edge. span: the compare page's
// window shared by its areas (D151); every line on it shows the same hours, the bands' ends where they fit.
function timeStrip(shares, { night = false, span = null } = {}) {
  const busiest = shares.indexOf(Math.max(...shares));
  const [start, end] = span ?? timeWindow(shares, night);
  const [from, to] = busiest === 0 ? [24, 30] : SALES_BANDS[busiest];
  const at = (hour) => (100 * (Math.min(end, Math.max(start, hour)) - start)) / (end - start);
  // the hours named under the line, each where it fits: the band's ends always, then the line's ends (and 17:00 for a
  // night trade); on a shared span the line's ends, then every band's ends, so every area's line names the same hours
  const lineEnds = [start, end, ...(night ? [17] : [])];
  const hours = span ? [...lineEnds, ...SALES_BANDS.flat()] : [from, to, ...lineEnds];
  const ticks = [];
  for (const hour of hours) {
    if (ticks.every((kept) => Math.abs(at(kept) - at(hour)) >= 12)) ticks.push(hour);
  }
  ticks.sort((a, b) => a - b);
  const shift = (hour) => (at(hour) <= 0 ? "0" : at(hour) >= 100 ? "-100%" : "-50%");   // the end labels stay inside the card
  const tick = (hour) => `<span style="left:${at(hour).toFixed(1)}%;transform:translateX(${shift(hour)})">${hour === 24 ? 24 : hour % 24}</span>`;
  const evening = night ? `<i class="hour-evening" style="left:${at(17).toFixed(1)}%;width:${(100 - at(17)).toFixed(1)}%"></i>` : "";
  return `<div class="hour-line"><div class="hour-track">${evening}<i class="hour-top" data-band="${busiest}" `
    + `style="left:${at(from).toFixed(1)}%;width:${(at(to) - at(from)).toFixed(1)}%"></i></div>`
    + `<div class="hour-ticks">${ticks.map(tick).join("")}</div></div>`;
}

const PIE_GREYS = ["#9aa0a6", "#d5d9de"];   // the other slices, alternating so neighbours stay apart

// A pie of the sales by age: the biggest slice blue with an ink edge, drawn last so its edge shows; the others grey
function pieGraph(shares) {
  const total = shares.reduce((sum, share) => sum + share, 0) || 1, top = shares.indexOf(Math.max(...shares));
  const point = (angle) => `${Math.cos(angle).toFixed(4)} ${Math.sin(angle).toFixed(4)}`;
  let angle = -Math.PI / 2, grey = 0, topSlice = "";
  const slices = shares.map((share, age) => {
    if (share <= 0) return "";
    const sweep = (2 * Math.PI * share) / total, from = angle;
    angle += sweep;
    const d = sweep > 2 * Math.PI - 0.001 ? "M0 -1A1 1 0 1 1 0 1A1 1 0 1 1 0 -1Z"
      : `M0 0L${point(from)}A1 1 0 ${sweep > Math.PI ? 1 : 0} 1 ${point(angle)}Z`;
    if (age === top) {
      topSlice = `<path class="top" data-age="${age}" d="${d}" fill="${COLORS.map}" stroke="${COLORS.ink}" stroke-width="0.04" stroke-linejoin="round"/>`;
      return "";
    }
    return `<path data-age="${age}" d="${d}" fill="${PIE_GREYS[grey++ % 2]}" stroke="#fff" stroke-width="0.03"/>`;
  });
  return `<svg class="pie" viewBox="-1.05 -1.05 2.1 2.1">${slices.join("")}${topSlice}</svg>`;
}

// Every share behind a picture, for the grown card: a time band or an age group and its share of sales
function shareList(shares, labels) {
  const top = shares.indexOf(Math.max(...shares));
  const rows = shares.map((share, i) => `<li${i === top ? ' class="top"' : ""}><span>${escapeHtml(labels[i])}</span><b>${Math.round(share * 100)}%</b></li>`);
  return `<ul class="share-list">${rows.join("")}</ul>`;
}

// All shops of the area: how many of every 100 closed in a year (the customer map's report)
function closeAllKeyNumber(dong) {
  return keyNumber(t("knCloseAll"), t("healthNumber", Math.round(dong.kpi.close_rate_total)));
}

// Rent as a founder counts it: what a 10-pyeong (33 ㎡) shop pays a month, against Seoul's middle area
function rentKeyNumber(dong) {
  const rent = dong.kpi.rent_small_shop;
  if (dong.info.rent_area_km > RENT_FAR_KM || !isKnown(rent)) return keyNumber(t("knRent"), "–", t("knRentFar"));
  const near = state.data.dongs.filter((d) => d.info.rent_area_km <= RENT_FAR_KM).map((d) => d.kpi.rent_small_shop).filter(Number.isFinite);
  return keyNumber(t("knRent"), t("knRentValue", formatWon(rent * 1000 * 33)),   // rent: 천원 per ㎡ a month
    joinCompare(t("rentNumber", rent), vsUsual(rent, state.middleRent)), tileChip(rent, near, true));
}

// Everything else, folded: sentences rather than charts, then every figure in a table
function moreDetails(dong) {
  const lines = [];
  if (state.trade) {
    const values = dong.trades[state.trade] ?? {};
    const { ticket: ticketMedian, weekend: weekendMedian } = state.medians[state.trade];
    const pattern = state.data.trade_patterns.find((p) => p.trade === state.trade).pattern;
    lines.push(`<p class="sentence">${t("patterns")[pattern]}</p>`);
    if (isKnown(values.franchise)) lines.push(`<p class="sentence">${t("franchise", Math.round(values.franchise * 100))}</p>`);
    lines.push(trendSentence(values));
    if (values.time && (values.shops ?? 0) >= MIN_MIX_SHOPS) {
      lines.push(`<p class="sentence">${t("weekendSales", Math.round((values.weekend ?? 0) * 100), t("vsSeoul", weekendMedian ? values.weekend / weekendMedian : 1))}</p>`);
      if (values.ticket) lines.push(`<p class="sentence">${t("avgTicket", formatPrice(values.ticket), t("vsSeoul", ticketMedian ? values.ticket / ticketMedian : 1))}</p>`);
    }
    lines.push(`<p class="fine-print">${t("customersNote")}</p>`);
  }
  const ages = ["wd_day_share_0_19", "wd_day_share_20_34", "wd_day_share_35_49", "wd_day_share_50_64", "wd_day_share_65p"]
    .map((key) => dong.info[key] ?? 0);
  const ageText = ages.map((share, index) => `${t("ageBands")[index]} ${Math.round(share * 100)}%`).join(" · ");
  lines.push(`<p class="subhead">${t("whoComes")}</p><p class="sentence">${ageText}</p>`);
  lines.push(`<p class="sentence">${t("residentsSentence", formatNumber(dong.kpi.res_pop), rankText("res_pop", dong.kpi.res_pop))}</p>`);
  lines.push(`<p class="sentence">${t("openClose", Math.round(dong.kpi.open_rate_total), Math.round(dong.kpi.close_rate_total))}</p>`);
  const area = surveyPointName(dong), km = dong.info.rent_area_km;
  if (km > RENT_FAR_KM) lines.push(`<p class="sentence muted">${t("rentFar", escapeHtml(area), km.toFixed(1))}</p>`);
  else {
    lines.push(`<p class="sentence">${t("vacancySentence", Math.round(dong.kpi.vacancy_small_shop))}</p>`);
    lines.push(`<p class="fine-print">${t("rentWhere", escapeHtml(area), km === 0 ? 0 : km.toFixed(1))}</p>`);
  }
  const rows = Object.keys(state.data.kpis).map((key) => {
    const value = dong.kpi[key];
    return `<tr><td>${escapeHtml(t("kpiLabels")[key])}</td><td>${value === null ? "–" : value.toLocaleString(undefined, { maximumFractionDigits: 1 })}</td><td>${rankText(key, value)}</td></tr>`;
  });
  return `<details class="more"><summary>${t("moreDetails")}</summary>
      <div class="more-body">${state.trade ? areaSummary(dong) : ""}${lines.join("")}</div>
      <p class="subhead">${t("sectionMore")}</p><table class="figures">${rows.join("")}</table>
    </details>`;
}

// Without a trade: the trades this neighborhood is suggested for (or has a gap in), each one tap away
function suggestedTradesSection(dong) {
  const summary = state.overview.byDong.get(dong.code);
  if (!summary) return "";
  const suggested = summary.suggested.map((c) => `<button type="button" class="trade-chip suggested" data-pick-trade="${escapeHtml(c.trade)}">
      ${tradeIcon(c.trade)}${escapeHtml(tradeName(c.trade))}</button>`);
  const gapOnly = summary.gaps.filter((trade) => !summary.suggested.some((c) => c.trade === trade))
    .map((trade) => `<button type="button" class="trade-chip" data-pick-trade="${escapeHtml(trade)}">${tradeIcon(trade)}${escapeHtml(tradeName(trade))}</button>`);
  if (!suggested.length && !gapOnly.length) return "";
  const gapChips = gapOnly.length ? `<div class="chip-wrap">${gapOnly.join("")}</div>` : "";
  return box({
    headline: suggested.length ? t("dongSuggestedTitle", suggested.length, placeName(dong)) : t("dongGapsTitle", gapOnly.length),
    picture: suggested.length
      ? `<div class="chip-wrap">${suggested.join("")}</div>${gapOnly.length ? `<p class="subhead">${t("dongGapsTitle", gapOnly.length)}</p>${gapChips}` : ""}`
      : gapChips,
    notes: `<p class="fine-print">${t("dongSuggestedNote")}</p>`,
  });
}

function trendSentence(values) {
  if (values.shops_change === null || values.shops_change === undefined) return "";
  const before = (values.shops ?? 0) - values.shops_change;
  const sales = values.sales_change === null || values.sales_change === undefined ? ""
    : t("salesChange", signed(Math.round(values.sales_change)), Math.abs(values.sales_change) > BIG_SALES_CHANGE);
  return `<p class="sentence">${t("shopsChange", before, values.shops ?? 0, signed(values.shops_change))}${sales}</p>`;
}

// One idea per box: a plain headline first, then a picture with its 읽는 법, the number and short notes
// (spec 5.2, 5.7). No picture (a missing value), no hint.
function box({ headline, picture = "", hint = "", number = "", notes = "", tag = "" }) {
  return `<section class="box">
      <h3 class="box-headline">${headline}</h3>
      ${tag}${picture}${picture && hint ? chartHint(hint) : ""}${number ? `<p class="box-number">${number}</p>` : ""}${notes}
    </section>`;
}

// "? 읽는 법" under a chart. A <details>, so it opens by keyboard with no script, like the 신호 세기 badge.
function chartHint(text) {
  return `<details class="chart-hint"><summary><span class="hint-mark" aria-hidden="true">?</span>${t("hintSummary")}</summary>`
       + `<p>${escapeHtml(text)}</p></details>`;
}

// People by hour, weekday (line and area) and weekend (dashed). The lines stretch with the panel;
// the labels are HTML, so they keep their size (D69). The customer map draws only the chosen days and
// shades the chosen hours ([from, to] pairs) under the lines.
function hourlyChart(hourly, { days = ["weekday", "weekend"], shade = [] } = {}) {
  const width = 340, height = 100;   // drawing units only: the SVG stretches to the chart's box
  const highest = Math.max(...days.flatMap((day) => hourly[day]));
  const x = (hour) => (hour / 23) * width;
  const y = (value) => (1 - value / (highest || 1)) * height;   // a day with nobody stays a flat line
  const path = (values) => values.map((v, h) => `${h ? "L" : "M"}${x(h).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const area = `${path(hourly.weekday)}L${x(23)},${y(0)}L${x(0)},${y(0)}Z`;
  const ticks = [0, 6, 12, 18, 23].map((h) => `<span style="left:${((h / 23) * 100).toFixed(1)}%">${h}</span>`).join("");
  const now = LAYERS[state.layer].timed
    ? `<line x1="${x(state.hour)}" x2="${x(state.hour)}" y1="0" y2="${height}" class="now-line"/>` : "";
  const shaded = shade.map(([from, to]) =>
    `<rect class="my-time" x="${x(from).toFixed(1)}" y="0" width="${(x(Math.min(to, 23)) - x(from)).toFixed(1)}" height="${height}"/>`);
  const weekday = days.includes("weekday")
    ? `<path d="${area}" class="weekday-area"/><path d="${path(hourly.weekday)}" class="weekday-line"/>` : "";
  const weekend = days.includes("weekend") ? `<path d="${path(hourly.weekend)}" class="weekend-line"/>` : "";
  return `<div class="chart hourly" role="img" aria-label="${t("layerCrowd")}">
      <span class="chart-max">${formatNumber(highest)}${t("people")}</span>
      <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
        ${shaded.join("")}${weekday}${weekend}${now}</svg>
      <div class="chart-ticks">${ticks}</div>
    </div>`;
}

// The headline's key to the numbers on the map: the overview's pins (D75), or a trade's mini cards (D145)
function pinKeyHtml() {
  if (isFocused()) return "";   // an open area's page draws no pins or mini cards
  const sample = state.trade ? `<span class="mini-rank" aria-hidden="true">01</span>`
    : `<span class="pin" aria-hidden="true"><span class="pin-dot"></span><span class="pin-rank">01</span></span>`;
  return `<p class="legend-extra legend-pin-key">${sample}${t(state.trade ? "pinKeyTrade" : "pinKeyHome")}</p>`;
}

// The map view menu in the top bar, and the map's bottom-left boxes: the time strip for an hourly view, the shop key
function renderLayerControl() {
  const layer = LAYERS[state.layer];
  document.getElementById("layer-toggle").innerHTML =
    `<span class="layer-icon" aria-hidden="true">${LAYERS_ICON}</span><span>${t("layerButton")}</span>${CHEVRON_ICON}`;
  const available = ([, l]) => (state.customers ? l.customersOnly
    : !l.customersOnly && (!l.needsTrade || state.trade) && (!l.withoutTrade || !state.trade));
  const options = Object.entries(LAYERS).filter(available).map(([key, l]) =>
    `<button type="button" role="menuitemradio" aria-checked="${key === state.layer}" class="menu-item${key === state.layer ? " on" : ""}" data-layer="${key}">${escapeHtml(l.label())}</button>`);
  const menu = document.getElementById("layer-options");
  menu.innerHTML = options.join("");
  for (const item of menu.querySelectorAll(".menu-item")) {
    item.addEventListener("click", () => {
      closeMenu(document.getElementById("layer-menu"));
      chooseLayer(item.dataset.layer);
    });
  }
  renderTimeStrip(layer.timed);
  const shopKey = document.getElementById("shop-key");
  shopKey.innerHTML = shopLegendHtml();
  shopKey.hidden = !shopKey.innerHTML || isFocused();   // D147: an open area's page has no shop key
  renderMapHeadline();
}

// The hours of an hourly view (weekday or weekend, the hour, play), in a pill at the map's bottom centre
function renderTimeStrip(shown) {
  const strip = document.getElementById("time-strip");
  strip.hidden = !shown;
  if (!shown) return;
  strip.innerHTML = `
    <div class="time-control">
      <div class="segmented" role="group">
        <button type="button" data-day="weekday" class="${state.dayType === "weekday" ? "on" : ""}">${t("weekday")}</button>
        <button type="button" data-day="weekend" class="${state.dayType === "weekend" ? "on" : ""}">${t("weekend")}</button>
      </div>
      <div class="slider-row">
        <button type="button" class="play" id="play" aria-label="${state.playing ? t("pause") : t("play")}">${state.playing ? "❚❚" : "▶"}</button>
        <input type="range" min="0" max="23" step="1" value="${state.hour}" id="hour" aria-label="${t("layerCrowd")}">
        <span class="hour-label">${t("hourLabel", state.hour)}</span>
      </div>
    </div>`;
  for (const button of strip.querySelectorAll("[data-day]")) {
    button.addEventListener("click", () => { state.dayType = button.dataset.day; restyleAll(); renderLayerControl(); if (state.selected) renderSheet({ keepScroll: true }); });
  }
  strip.querySelector("#hour").addEventListener("input", (event) => {
    state.hour = Number(event.target.value);
    restyleAll();
    strip.querySelector(".hour-label").textContent = t("hourLabel", state.hour);
    renderMapHeadline();
  });
  strip.querySelector("#play").addEventListener("click", togglePlay);
}

// ---------------------------------------------------------------------------
// The map headline (D95): line 1 the finding, line 2 how to read the colour, line 3 where the chosen area stands
// ---------------------------------------------------------------------------
function renderMapHeadline() {
  const box = document.getElementById("map-headline");
  const content = state.data ? mapHeadlineContent() : null;
  const withKey = !isFocused();   // D147: an open area's page keeps only the line on where the area stands
  box.hidden = !content || (!withKey && !content.standing);
  if (box.hidden) return;
  const { finding, key, colors, words = [], here = -1, standing = "", note = "" } = content;
  const bar = colors.map((color, index) => `<span${index === here ? ' class="here"' : ""} style="background:${color}"></span>`).join("");
  box.setAttribute("aria-live", state.playing ? "off" : "polite");   // the playing hour would be read out every step
  const standingLine = standing ? `<p class="mh-standing">${escapeHtml(standing)}</p>` : "";
  const html = !withKey ? standingLine : `<div class="mh-top"><p class="mh-finding">${escapeHtml(finding)}</p></div>
    <div class="mh-read"><p class="mh-key">${escapeHtml(key)}</p><div class="legend-bar">${bar}</div>
      <div class="legend-words">${words.map((word) => `<span>${escapeHtml(word)}</span>`).join("")}</div>
      <button type="button" id="mh-guide" class="text-button">${t("mhGuide")}</button></div>
    ${standingLine}${note}`;
  if (html !== state.headlineHtml) {   // a live region: rewriting the same words would read them out again
    state.headlineHtml = html;
    box.innerHTML = html;
    box.querySelector("#mh-guide")?.addEventListener("click", openReadingGuide);
  }
}

// What the headline says for the current view, or null when the map shows no colour
function mapHeadlineContent() {
  if (state.wishlist) {
    if (!state.wishlist.length) return null;
    return { finding: t("mhWishlist", state.wishMatches.size), key: t("mhKeyWish"), colors: [SUGGESTED_STYLE.one.wash] };
  }
  const layer = LAYERS[state.layer];
  if (state.layer === "none") return null;
  if (state.layer === "suggested") {
    const count = state.data.dongs.filter((dong) => state.overview.byDong.get(dong.code)?.suggested.length).length;
    return { finding: t("mhSuggested", count), key: t("mhKey", t("mhKeys").suggested), words: t("suggestedLegend"),
             colors: [SUGGESTED_STYLE.gapOnly, SUGGESTED_STYLE.one, SUGGESTED_STYLE.several].map((style) => style.wash), note: pinKeyHtml() };
  }
  if (layer.diverging) return gapHeadline();
  const best = bestAreas(state.layer);
  if (!best.length) return null;   // the customer map before anything is chosen
  const context = { day: t("mhDay")[state.dayType], hour: state.hour, trade: tradeName(state.trade),
                    count: state.data.dongs.filter((dong) => layer.value(dong) !== null).length };
  const value = state.selected ? layer.value(state.selected) : null;
  const shown = value !== null && value !== undefined && state.breaks;
  return {
    finding: t("mhFindings")[state.layer](t("mhList", best.map(placeName)), context),
    key: t("mhKey", t("mhKeys")[state.layer]),
    colors: OPACITY_STEPS.map((opacity) => hexToRgba(layer.color, opacity)),   // the same 5 classes the map draws
    words: legendWords(layer),
    here: shown ? classOf(layer, value) : -1,
    standing: shown ? t("mhStanding", placeName(state.selected), standingText(state.layer, state.selected)) : "",
    note: state.customers?.narrow.length ? `<p class="mh-note">${t("legendCustomersExtra")}</p>` : "",
  };
}

function gapHeadline() {
  const resid = (dong) => dong.trades[state.trade]?.resid ?? null;
  const far = state.data.dongs.filter((dong) => resid(dong) !== null && resid(dong) <= GAP_STYLE[0].upTo).length;
  const worth = state.data.dongs.filter((dong) => isCandidate(dong)).length;
  const chosen = state.selected && resid(state.selected) !== null ? simulatedGap(state.selected) ?? resid(state.selected) : null;
  const here = chosen === null ? -1 : GAP_STYLE.indexOf(gapStyle(chosen));
  return {
    finding: t("mhGap", tradeName(state.trade), far, worth),
    key: t("mhKey", t("mhKeys").tradeGap),
    colors: GAP_STYLE.map((style) => style.wash),
    words: t("legendGapWords"),
    here,
    standing: here === -1 ? "" : t("mhStanding", placeName(state.selected), t("mhGapLevels")[here]),
    note: state.sim ? "" : pinKeyHtml(),
  };
}

// The areas with the best value for a view, best first; areas without a value are left out
function bestAreas(layerKey, count = 3) {
  const layer = LAYERS[layerKey];
  const direction = layer.lowerIsBetter ? 1 : -1;
  return state.data.dongs
    .map((dong) => ({ dong, value: layer.value(dong) }))
    .filter(({ value }) => Number.isFinite(value))
    .sort((a, b) => direction * (a.value - b.value))
    .slice(0, count)
    .map(({ dong }) => dong);
}

// How many tenths of Seoul's areas this value beats (0 to 10), for "busier than 8 in 10 areas"
function betterThanTenths(value, values, lowerIsBetter) {
  const beaten = values.filter((other) => (lowerIsBetter ? other > value : other < value)).length;
  return Math.floor((10 * beaten) / values.length);
}

// "busier than 8 in 10 areas", or the other way round ("quieter than 7 in 10 areas") when that says more; "" with no data
function standingText(layerKey, dong) {
  const layer = LAYERS[layerKey];
  const value = layer.value(dong);
  if (!Number.isFinite(value)) return "";
  return tenthsText(value, state.data.dongs.map(layer.value).filter(Number.isFinite), layer.lowerIsBetter, layerKey);
}

function tenthsText(value, values, lowerIsBetter, key) {
  const better = betterThanTenths(value, values, lowerIsBetter);
  const worse = betterThanTenths(value, values, !lowerIsBetter);
  return better >= worse ? t("mhTenths", better, t("mhBetter")[key]) : t("mhTenths", worse, t("mhWorse")[key]);
}

function openReadingGuide() {
  openHelp("help");
  document.getElementById("reading-guide").scrollIntoView({ block: "start" });
}

// The legend's "가게" section (D71): the same markers the map draws, from zoom 14 where they show, and at any zoom with
// an area open (D144)
function shopLegendHtml() {
  if (!state.dots?.streetLevel) return "";
  const rows = [];
  if (state.trade) {
    rows.push(`<li>${markerSvg("main", state.trade)}<span>${escapeHtml(t("legendMainShops", tradeName(state.trade)))}</span></li>`);
    // while simulating, the trade's shops outside the walk are small rings (store-dots.js setWalkArea)
    if (state.sim) rows.push(`<li><span class="dot-key outside"></span><span>${escapeHtml(t("legendOutsideWalk", tradeName(state.trade)))}</span></li>`);
  }
  for (const kind of state.extraKinds) {
    rows.push(`<li>${markerSvg("extra", kindIconKey(kind, state.meta))}<span>${escapeHtml(state.meta.subtypes[kind])}</span></li>`);
  }
  const other = state.dots.active ? t("legendOtherShops") : t("legendOtherShopsZoom");
  const sample = ["cafe", "food", "retail"].map((key) => markerSvg("group", key)).join("");
  rows.push(`<li><span class="legend-icons">${sample}</span><span>${other}</span></li>`);
  return `<div class="legend-shops"><p class="legend-title">${t("legendShopsTitle")}</p><ul>${rows.join("")}</ul></div>`;
}

function renderCompareButton() {
  const button = document.getElementById("compare-open");
  button.hidden = state.compared.length === 0;
  button.textContent = t("compareButton", state.compared.length);
}

// The compare page (D146, spec 4.5): one column per area, the report's own cards as rows. Each cell is a card's label,
// sentence and comparison line read from the card the report would draw, so a row says the same thing in every column.
// Without a business type only the cards that need none exist: people, rent and spending.
function compareCells(dong) {
  const cards = state.trade ? tradeCards(dong) : [peopleCard(dong, false), rentCard(dong), spendingCard(dong, null)];
  const template = document.createElement("template");
  template.innerHTML = cards.join("");
  const cells = new Map();
  for (const card of template.content.querySelectorAll("[data-card]")) {
    const part = (selector) => card.querySelector(selector).innerHTML;
    cells.set(card.dataset.card, { label: part(".kn-label"), labelText: card.querySelector(".kn-label").textContent,
                                   sentence: part(".kn-sentence"), compare: part(".kn-compare") });
  }
  return cells;
}

// D151 (spec 4.5): the compare page steps through the cards like the report, each area's picture on one scale; "See all
// at once" shows the columns (D146). The two layouts are drawn apart: the page has no map that a redraw would move.
function compareView() {
  // building the cards runs resetGrownCards for each area: the open report's grown cards are put back afterwards
  const grown = { report: grownCards.report, keys: new Set(grownCards.keys) };
  const areas = state.compared.map((dong) => ({ dong, cells: compareCells(dong) }));
  grownCards.report = grown.report;
  grownCards.keys = grown.keys;
  if (story.compareTrade !== state.trade) {   // another business type starts at step 1; an area in or out keeps the step
    story.compareTrade = state.trade;
    story.compareStep = 0;
  }
  const rowKeys = [...areas[0].cells.keys()];   // the same trade for every area: the same cards in the same order
  const controls = storyControls(rowKeys.map((key) => areas[0].cells.get(key).labelText), story.compareStep);
  return `<div class="sheet-header"><button type="button" class="back-button" id="sheet-back">${backLabel()}</button>
      <div class="sheet-heading"><h2 class="sheet-title">${t("compareTitle")}</h2></div></div>
    <section class="compare-page" data-mode="${story.allAtOnce ? "all" : "steps"}">
      ${story.allAtOnce ? controls + compareColumns(areas, rowKeys) : compareSteps(areas, rowKeys, controls)}
    </section>
    <button type="button" class="text-button" id="clear-compare">${t("clearCompare")}</button>`;
}

// An area's head: its name and district, an × to take it out and "Open report"
function compareHead(dong) {
  return `<div class="compare-head"><p class="compare-name">${escapeHtml(placeName(dong))}</p><p class="compare-gu">${escapeHtml(guName(dong))}</p>
        <button type="button" class="icon-button compare-remove" data-code="${dong.code}" aria-label="${escapeHtml(t("removeFromCompare", placeName(dong)))}">×</button>
        <button type="button" class="secondary-button compare-open-report" data-code="${dong.code}">${t("openReport")}</button></div>`;
}

// "See all at once" (D146): one column per area, the cards' names as rows
function compareColumns(areas, rowKeys) {
  const rowNames = rowKeys.map((key) => `<p class="compare-rowname" data-card="${key}">${areas[0].cells.get(key).label}</p>`);
  const columns = areas.map(({ dong, cells }) => {
    const rows = rowKeys.map((key) => `<div class="compare-cell" data-card="${key}"><p class="kn-sentence">${cells.get(key).sentence}</p>`
      + `<p class="kn-compare">${cells.get(key).compare}</p></div>`);
    return `<div class="compare-col" data-code="${dong.code}">
      ${compareHead(dong)}
      ${rows.join("")}</div>`;
  });
  return `<div class="compare-grid" style="--columns:${areas.length}; --rows:${rowKeys.length + 1}">
      <div class="compare-names"><div class="compare-head"></div>${rowNames.join("")}</div>${columns.join("")}</div>`;
}

// The steps: the areas' heads in a row, then the stage, the controls over one step per card. A step is the card's name
// and one row per area in the heads' order: its name, its picture on the areas' shared scale, its sentence and
// comparison line. The steps sit in a box of their own (display: contents), so the copy of a leaving step that
// turnStep puts after it stays out of the steps' list, in the same cell of the stage.
function compareSteps(areas, rowKeys, controls) {
  const dongs = areas.map(({ dong }) => dong);
  const steps = rowKeys.map((key, index) => {
    const pictures = comparePictures(key, dongs);
    const rows = areas.map(({ dong, cells }) => `<div class="compare-row" data-code="${dong.code}">`
      + `<p class="compare-row-name">${escapeHtml(placeName(dong))}</p>`
      + `<div class="compare-row-picture" aria-hidden="true">${pictures.get(dong.code)}</div>`
      + `<div class="compare-row-words"><p class="kn-sentence">${cells.get(key).sentence}</p>`
      + `<p class="kn-compare">${cells.get(key).compare}</p></div></div>`);
    return `<div class="compare-step${index === story.compareStep ? " current" : ""}" data-card="${key}">`
      + `<h3 class="compare-step-title">${areas[0].cells.get(key).label}</h3>${rows.join("")}</div>`;
  });
  return `<div class="compare-heads" style="--columns:${areas.length}">${dongs.map(compareHead).join("")}</div>
    <div class="compare-stage">${controls}<div class="compare-steps">${steps.join("")}</div></div>`;
}

const COMPARED_SPENDING_KINDS = 4;

// The spending rows of the compare page: the same kinds for every area, the business type's kind (D120) first, then
// the kinds that take the most money across the areas together, until there are four
function compareSpendingKinds(dongs, trade) {
  const total = (kind) => dongs.reduce((sum, dong) => sum + dong.spending[kind], 0);
  const byTotal = [...SPENDING_KINDS].sort((a, b) => total(b) - total(a));
  const tradeKind = TRADE_SPENDING[trade];
  if (tradeKind) return [...new Set([tradeKind, ...byTotal])].slice(0, COMPARED_SPENDING_KINDS);
  // without one, each area's row is blue on the kind its own card names, so each of those has a row (D154); at most
  // MAX_COMPARED of them, then the biggest, all biggest first
  const ownKinds = dongs.map((dong) => spendingFinding(dong.spending, state.spendingUsual).kind);
  return [...new Set([...ownKinds, ...byTotal])].slice(0, COMPARED_SPENDING_KINDS).sort((a, b) => total(b) - total(a));
}

// One card's pictures on the compare page, by area code: the report's own picture at its small size, on one scale for
// all the areas (spec 4.5); "" for people and for an area without the number, whose row gives the card's reason
function comparePictures(key, dongs) {
  const pictures = new Map(dongs.map((dong) => [dong.code, ""]));
  const values = (dong) => dong.trades[state.trade] ?? {};
  const enoughShops = (dong) => (values(dong).shops ?? 0) >= MIN_MIX_SHOPS;   // the time and buyers cards' rule
  switch (key) {
    case "shops":
    case "sales":
    case "rent": {
      const pairOf = { shops: (dong) => shopsPair(values(dong)), sales: (dong) => salesPair(values(dong)), rent: rentPair }[key];
      const pairs = dongs.map((dong) => [dong.code, pairOf(dong)]).filter(([, pair]) => pair);
      // a full bar is the longest bar of all, the areas' own and the usual ones, so no bar is cut
      const top = Math.max(...pairs.flatMap(([, pair]) => pair.map((part) => part.value))) || 1;
      for (const [code, pair] of pairs) pictures.set(code, pairBars(...pair, top));
      break;
    }
    case "closures": {
      const rates = tradeValues("close_rate");
      for (const dong of dongs) {
        const close = values(dong).close_rate;
        if (isKnown(close)) pictures.set(dong.code, housesGraph(close, tileStatus(close, rates, true) === "risk"));
      }
      break;
    }
    case "time": {
      const night = state.nightTrades.has(state.trade);
      const withLine = dongs.filter((dong) => values(dong).time && enoughShops(dong));
      // one window for every line: the earliest start and the latest end of the areas' own (D117)
      const windows = withLine.map((dong) => timeWindow(values(dong).time, night));
      const span = [Math.min(...windows.map(([start]) => start)), Math.max(...windows.map(([, end]) => end))];
      for (const dong of withLine) pictures.set(dong.code, timeStrip(values(dong).time, { night, span }));
      break;
    }
    case "buyers":
      for (const dong of dongs.filter((d) => values(d).age && enoughShops(d))) {
        pictures.set(dong.code, pieGraph(values(dong).age));
      }
      break;
    case "spending": {
      const kinds = compareSpendingKinds(dongs, state.trade);
      for (const dong of dongs) {
        const highlight = TRADE_SPENDING[state.trade] ?? spendingFinding(dong.spending, state.spendingUsual).kind;   // as the card
        pictures.set(dong.code, spendingBars(dong.spending, kinds, highlight));
      }
      break;
    }
  }
  return pictures;
}

// The last area taken out leaves nothing to compare: it acts as Clear all
function removeFromCompare(code) {
  state.compared = state.compared.filter((d) => d.code !== code);
  if (!state.compared.length) {
    clearCompare();
    return;
  }
  renderCompareButton();
  renderSheet({ keepScroll: true });
}

function clearCompare() {
  state.compared = [];
  renderCompareButton();
  goBack();
}

// ---------------------------------------------------------------------------
// Controls that exist once
// ---------------------------------------------------------------------------
function bindControls() {
  document.getElementById("language").addEventListener("click", () => {
    setLanguage(getLanguage() === "ko" ? "en" : "ko");
    state.map.cooperativeGestures.disable();   // its message is written as it turns on: on in the band, it is written anew
    syncScrollZoom();
    for (const [layerId, text] of Object.entries(labelTexts(getLanguage()))) state.map.setLayoutProperty(layerId, "text-field", text);
    for (const layerId of ["gu-names", "dong-names"]) state.map.setLayoutProperty(layerId, "text-field", placeLabelField());
    renderAll();
    drawPins();
    if (state.card) openCard(state.dots.buildingByPosition(state.card));
    if (state.sim) state.sim.marker.getElement().querySelector(".my-shop-label").textContent = t("myShop", tradeName(state.trade));
    writeLink();
  });
  const helpDialog = document.getElementById("help-dialog");
  document.getElementById("help").addEventListener("click", () => openHelp("help"));
  document.getElementById("help-close").addEventListener("click", () => {
    if (helpDialog.dataset.kind === "welcome") endTour();   // the welcome reached by going back in the tour
    helpDialog.close();
  });
  helpDialog.addEventListener("cancel", () => { if (helpDialog.dataset.kind === "welcome") endTour(); });   // ESC
  helpDialog.addEventListener("close", () => { if (helpDialog.dataset.kind === "welcome") markWelcomed(); });  // any way out of it
  document.getElementById("zoom-in").addEventListener("click", () => state.map.zoomIn());
  document.getElementById("zoom-out").addEventListener("click", () => state.map.zoomOut());
  document.getElementById("seoul-all").addEventListener("click", () => {
    while (isPageOpen()) goBack();   // all of Seoul is the map screen's view
    fitSeoul();
  });
  document.getElementById("compare-open").addEventListener("click", () => {
    if (state.compareOpen) return;
    openPage({ compareOpen: true });
    drawPins();   // the mini cards give way to the page
  });
  // Esc: an open bar menu closes first, on its own; then the building card (a dialog too); then a page goes back
  // (spec 4.2), the compare page too. The dialogs (help, the tour) keep their own Esc.
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const dialogOpen = Boolean(document.querySelector("dialog[open]"));
    if (!dialogOpen && closeOpenMenu()) return;
    if (!dialogOpen && !state.card && isPageOpen()) goBack();
    else closeCard();
  });
  // D149, D151: ← and → step the report's cards and the compare page's; with a modifier they stay the browser's (Alt + ←
  // is its Back)
  document.addEventListener("keydown", (event) => {
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!direction || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !storyKeysOn()) return;
    event.preventDefault();
    showStep(currentStep() + direction, direction);
  });
  bindMenu(document.getElementById("trade-menu-button"), document.getElementById("trade-menu-list"));
  bindMenu(document.getElementById("layer-toggle"), document.getElementById("layer-menu"));
  document.getElementById("trade-clear").addEventListener("click", startOver);
  bindSearch();
}

function bindSheet() {
  const on = (selector, handler) => document.getElementById(selector)?.addEventListener("click", handler);
  const dongOf = (code) => state.data.dongs.find((d) => d.code === code);
  on("sheet-back", goBack);
  for (const button of document.querySelectorAll(".compare-remove")) button.addEventListener("click", () => removeFromCompare(button.dataset.code));
  for (const button of document.querySelectorAll(".compare-open-report")) {
    button.addEventListener("click", () => selectDong(dongOf(button.dataset.code)));
  }
  on("clear-compare", clearCompare);
  for (const card of document.querySelectorAll(".place-card, .example-open")) {
    card.addEventListener("click", () => {
      if (card.dataset.leadTrade) openLead(card.dataset.leadTrade, dongOf(card.dataset.code));
      else selectDong(dongOf(card.dataset.code));
    });
  }
  for (const bar of document.querySelectorAll(".trade-bar")) {
    bar.addEventListener("click", () => {
      if (overviewShown()) goBack();   // the trade is read on the map screen, not under the overview
      chooseTrade(bar.dataset.trade);
    });
  }
  for (const chip of document.querySelectorAll("[data-pick-trade]")) {
    chip.addEventListener("click", () => openLead(chip.dataset.pickTrade, state.selected));
  }
  on("toggle-leads", () => { state.allLeads = !state.allLeads; renderSheet({ keepScroll: true }); });
  for (const button of document.querySelectorAll("#sheet-body .kn-grow")) button.addEventListener("click", () => toggleCard(button));
  on("story-back", () => showStep(currentStep() - 1, -1));
  on("story-next", () => showStep(currentStep() + 1, 1));
  for (const dot of document.querySelectorAll("#sheet-body .story-dot")) {
    const index = Number(dot.dataset.step);
    dot.addEventListener("click", () => showStep(index, index < currentStep() ? -1 : 1));
  }
  on("story-mode", () => setAllAtOnce(!story.allAtOnce));
  on("start-tour", beginTour);
  on("start-hide", () => { state.startHidden = true; renderSheet(); });
  on("start-show", () => { state.startHidden = false; renderSheet(); });
  document.getElementById("start-trade")?.addEventListener("change", (event) => chooseTrade(event.target.value));
  on("show-overview", openOverview);
  on("open-wishlist", openWishlist);
  on("wishlist-back", closeWishlist);
  for (const button of document.querySelectorAll("#sheet-body [data-open-customers]")) {
    button.addEventListener("click", () => openCustomers());
  }
  on("customers-back", closeCustomers);
  for (const list of ["who", "when", "narrow"]) {
    for (const chip of document.querySelectorAll(`#sheet-body [data-${list}]`)) {
      chip.addEventListener("click", () => toggleCustomerChoice(list, chip.dataset[list]));
    }
  }
  for (const bar of document.querySelectorAll("#sheet-body .customer-bar")) {
    bar.addEventListener("click", () => selectDong(dongOf(bar.dataset.code)));
  }
  document.getElementById("idea-name")?.addEventListener("input", (event) => { state.customers.name = event.target.value; });
  if (document.getElementById("similar-search")) bindExtraKinds(document.getElementById("sheet-body"), "similar");
  for (const chip of document.querySelectorAll("[data-criterion]")) chip.addEventListener("click", () => toggleCriterion(chip.dataset.criterion));
  on("simulate-dong", async () => {
    const dong = state.selected;
    const [lng, lat] = await state.dots.storeCenter(codeOfGuName()[dong.gu], dong.code) ?? [dong.center[1], dong.center[0]];
    startSimulation(lng, lat);
  });
  bindSimulationControls();
  document.getElementById("zoom-stores")?.addEventListener("click", async () => {
    const dong = state.selected;
    const center = await state.dots.storeCenter(codeOfGuName()[dong.gu], dong.code) ?? [dong.center[1], dong.center[0]];
    state.map.easeTo({ center, zoom: STREET_ZOOM, offset: freeAreaOffset(), duration: 800 });
  });
  document.getElementById("add-compare")?.addEventListener("click", () => {
    if (!state.compared.some((d) => d.code === state.selected.code)) {
      state.compared = [...state.compared, state.selected].slice(-MAX_COMPARED);
    }
    renderCompareButton();
    renderSheet({ keepScroll: true });
  });
}

// A lead from the opening view (or a trade chip in a neighborhood): choose its trade and open the neighborhood
function openLead(trade, dong) {
  chooseTrade(trade, false);
  renderAll();
  selectDong(dong);
}

// ---------------------------------------------------------------------------
// Find by wishlist (wishlist.js): tick conditions, see the neighborhoods meeting all of them outlined in blue
// ---------------------------------------------------------------------------
function openWishlist() {
  state.wishlist = [];
  state.selected = null;
  showOutline("dong-selected", null);
  updateWishMatches();
  refreshWishlistMap();
  fitSeoul();
}

function closeWishlist() {
  state.wishlist = null;
  state.wishMatches = new Set();
  refreshWishlistMap();
}

function toggleCriterion(key) {
  const chosen = new Set(state.wishlist);
  if (chosen.has(key)) chosen.delete(key); else chosen.add(key);
  state.wishlist = CRITERIA.map((c) => c.key).filter((k) => chosen.has(k));    // keep the list order
  updateWishMatches();
  refreshWishlistMap();
}

function updateWishMatches() {
  const result = currentWishResult();
  state.wishMatches = new Set(state.wishlist.length ? result.matches.map(({ dong }) => dong.code) : []);
}

function currentWishResult() {
  return findMatches(state.data.dongs, state.wishlist, state.trade, state.wishRefs, state.medians[state.trade]);
}

function refreshWishlistMap() {
  restyleAll();
  drawPins();
  renderLayerControl();
  renderSheet();
}

function wishlistView() {
  const groups = ["customers", "risk", "trade"].map((group) => {
    const chips = CRITERIA.filter((c) => c.group === group).map((criterion) => {
      const disabled = criterion.needsTrade && !state.trade;
      const chosen = state.wishlist.includes(criterion.key);
      return `<button type="button" class="chip${chosen ? " on" : ""}" data-criterion="${criterion.key}" aria-pressed="${chosen}" ${disabled ? "disabled" : ""}>
        <span class="check" aria-hidden="true">${chosen ? "✓" : "+"}</span>${escapeHtml(criterionLabel(criterion.key))}</button>`;
    });
    return `<p class="subhead">${escapeHtml(t("wishlistGroups")[group](state.trade ? tradeName(state.trade) : ""))}</p><div class="chip-wrap">${chips.join("")}</div>`;
  });
  return `<div class="sheet-header">
      <button type="button" class="icon-button" id="wishlist-back" aria-label="${t("back")}">‹</button>
      <div class="sheet-heading"><p class="eyebrow">${t("wishlistTitle")}</p><h2 class="sheet-title">${wishlistHeadline()}</h2>
        <p class="sheet-subtitle">${state.trade ? escapeHtml(tradeName(state.trade)) : t("wishlistAllTrades")}</p></div>
    </div>
    <p class="sheet-lead">${t("wishlistIntro")}</p>
    ${groups.join("")}
    ${state.trade ? "" : `<p class="fine-print">${t("needsTradeNote")}</p>`}
    <section class="box">${wishlistResults()}</section>`;
}

// The heading counts the areas meeting every ticked condition, out of Seoul's (D108)
function wishlistHeadline() {
  const total = state.data.dongs.length;
  if (!state.wishlist.length) return t("wishlistStart", total);
  return t("wishlistFinding", currentWishResult().matches.length, total);
}

function criterionLabel(key) {
  const label = t("criteria")[key];
  return typeof label === "function" ? label(state.trade ? tradeName(state.trade) : "") : label;
}

function wishlistResults() {
  if (!state.wishlist.length) return `<p class="muted">${t("wishlistNone")}</p>`;
  const { matches, nearMisses } = currentWishResult();
  const card = ({ dong, missing }) => `<button type="button" class="place-card" data-code="${dong.code}">
      <span class="place-name">${escapeHtml(placeName(dong))} <span class="place-gu">${escapeHtml(guName(dong))} · ${escapeHtml(typeName(dong.type))}</span></span>
      <span class="place-line">${wishLine(dong)}</span>
      ${missing.length ? `<span class="status status-neutral"><span class="status-icon" aria-hidden="true">–</span>${escapeHtml(t("missingLabel", criterionLabel(missing[0])))}</span>` : ""}
    </button>`;
  const shown = matches.slice(0, 12);
  let html = `<h3 class="box-headline">${t("wishlistCount", matches.length)}</h3>`;
  html += shown.length ? `<div class="place-list">${shown.map(card).join("")}</div>` : `<p class="muted">${t("wishlistEmpty")}</p>`;
  if (matches.length > shown.length) html += `<p class="fine-print">${t("wishlistMore", matches.length - shown.length)}</p>`;
  if (matches.length < 3 && nearMisses.length) {
    html += `<p class="subhead">${t("nearMissTitle")}</p><div class="place-list">${nearMisses.slice(0, 5).map(card).join("")}</div>`;
  }
  return html;
}

function wishLine(dong) {
  if (!state.trade) return t("crowdShort", formatNumber(dong.kpi.lp_wd_day));
  const values = dong.trades[state.trade] ?? {};
  return t("knShopsSentence", tradeName(state.trade), values.shops ?? 0, values.expected == null ? null : Math.round(values.expected));
}

// ---------------------------------------------------------------------------
// The customer map "내 손님 지도" (customers.js, spec 5.6, D73): for a shop not on the list, the founder picks
// who their customers are and when they come; areas with more of those people are a darker blue.
// ---------------------------------------------------------------------------
function loadCustomerData() {
  state.customerData ??= fetchJson("data/customers.json").then((json) => ({
    byCode: new Map(json.dongs.map((entry) => [entry.code, entry])),
    refs: narrowReferences(json.dongs),
  }));
  return state.customerData;
}

// The file loads first, so a failed or slow load leaves the app where it was
async function openCustomers(choice = {}) {
  try {
    state.customerTable = await loadCustomerData();
  } catch (error) {
    console.warn("customers.json:", error.message);
    state.customerData = null;                    // the next tap fetches again
    showToast(t("customersLoadError"));
    return;
  }
  chooseTrade("", false);                         // also ends a simulation and leaves a trade
  state.wishlist = null;
  state.wishMatches = new Set();
  state.selected = null;
  state.overviewOpen = false;
  state.compareOpen = false;
  showOutline("dong-selected", null);
  state.customers = { ...cleanChoice(choice), name: "" };
  state.layer = "customers";
  drawPins();
  renderAll();
  fitSeoul();
  writeLink();
}

function closeCustomers() {
  state.customers = null;
  state.selected = null;
  showOutline("dong-selected", null);
  state.layer = "none";
  drawPins();
  renderAll();
  writeLink();
}

function toggleCustomerChoice(list, key) {
  const chosen = state.customers[list];
  const next = chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key];
  state.customers = { ...state.customers, ...cleanChoice({ ...state.customers, [list]: next }) };
  restyleAll();
  renderLayerControl();
  renderSheet({ keepScroll: true });
  writeLink();
}

// How many of the chosen people an area has at the chosen times; null when nothing is chosen or a switch fails
function customerValue(dong) {
  const choice = state.customers, table = state.customerTable;
  const entry = table?.byCode.get(dong.code);
  if (!choice || !entry) return null;
  if (!choice.narrow.every((key) => meetsNarrow(key, dong, entry, table.refs, state.wishRefs))) return null;
  return customerCount(entry.people, choice.who, choice.when);
}

// Seoul's ordinary area: the median over all 424, without the switches
function customerTypical() {
  const { who, when } = state.customers;
  return median([...state.customerTable.byCode.values()].map((entry) => customerCount(entry.people, who, when)));
}

function similarShops(dong) {
  const shops = state.customerTable.byCode.get(dong.code).shops;
  return state.extraKinds.reduce((sum, kind) => sum + shops[kind], 0);
}

function customerChips(keys, chosen, list, labels) {
  const chips = keys.map((key) => {
    const on = chosen.includes(key);
    return `<button type="button" class="chip${on ? " on" : ""}" data-${list}="${key}" aria-pressed="${on}">
      <span class="check" aria-hidden="true">${on ? "✓" : "+"}</span>${escapeHtml(labels[key])}</button>`;
  });
  return `<div class="chip-wrap">${chips.join("")}</div>`;
}

function customersView() {
  const { who, when, narrow, name } = state.customers;
  return `<div class="sheet-header">
      <button type="button" class="icon-button" id="customers-back" aria-label="${t("back")}">‹</button>
      <div class="sheet-heading"><p class="eyebrow">${t("customersTitle")}</p><h2 class="sheet-title">${customerHeadline()}</h2>
        <p class="sheet-subtitle">${t("customersSubtitle")}</p></div>
    </div>
    ${referenceNote()}
    <label class="idea-name">${t("ideaNameLabel")}
      <input type="text" id="idea-name" maxlength="30" placeholder="${escapeHtml(t("ideaNamePlaceholder"))}" value="${escapeHtml(name)}"></label>
    <p class="subhead">${t("whoTitle")}</p>
    ${customerChips(CUSTOMER_GROUPS, who, "who", t("customerGroups"))}
    <p class="fine-print">${t("visitorsNote")}</p>
    <p class="subhead">${t("whenTitle")}</p>
    ${customerChips(Object.keys(TIME_BANDS), when, "when", t("customerTimes"))}
    ${extraKindsHtml("similar", t("similarTitle"))}
    <p class="subhead">${t("narrowTitle")}</p>
    ${customerChips(NARROW_KEYS, narrow, "narrow", t("narrowLabels"))}
    <section class="box">${customerResults()}</section>`;
}

// Areas with a count for the chosen customers and times, most first; null until both are picked
function customerRows() {
  const { who, when } = state.customers;
  if (!who.length || !when.length) return null;
  return state.data.dongs.map((dong) => ({ dong, count: customerValue(dong) }))
    .filter((row) => row.count !== null)
    .sort((a, b) => b.count - a.count);
}

// The heading names the area with the most of the chosen customers, against a typical area (D108)
function customerHeadline() {
  const rows = customerRows(), total = state.data.dongs.length;
  if (!rows) return t("customersStart", total);
  if (!rows.length) return t("customersNoneHeadline", total);
  return t("customersFinding", escapeHtml(placeName(rows[0].dong)), formatNumber(rows[0].count), formatNumber(customerTypical()));
}

function customerResults() {
  const { narrow } = state.customers;
  const rows = customerRows();
  if (!rows) return `<p class="muted">${t("customersPick")}</p>`;
  if (!rows.length) return `<p class="muted">${t("customersNone")}</p>`;
  const typical = customerTypical();
  return `<h3 class="box-headline">${t("customersTopTitle")}</h3>
    ${customerBars(rows.slice(0, 5), typical)}
    ${chartHint(t("hintCustomerBars", placeName(rows[0].dong), formatNumber(rows[0].count), formatNumber(typical)))}
    <p class="fine-print">${t("customersTypical", formatNumber(typical))}</p>
    ${narrow.length ? `<p class="fine-print">${t("customersMatching", rows.length)}</p>` : ""}`;
}

// The top areas as bars, with Seoul's ordinary area as a gray tick. A group, not an image: each bar is a button.
function customerBars(rows, typical) {
  const highest = Math.max(rows[0].count, typical);   // the tick stays inside the track
  const share = (value) => `${((100 * value) / highest).toFixed(1)}%`;
  const bars = rows.map(({ dong, count }) => {
    const similar = state.extraKinds.length ? `<span class="customer-line">${t("similarLine", similarShops(dong))}</span>` : "";
    return `<button type="button" class="customer-bar" data-code="${dong.code}">
      <span class="customer-name">${escapeHtml(placeName(dong))}</span>
      <span class="customer-track"><span class="customer-fill" style="width:${share(count)};background:${COLORS.map}"></span>
        <span class="customer-typical" style="left:${share(typical)}"></span></span>
      <span class="customer-number">${formatNumber(count)}${t("people")}</span>${similar}</button>`;
  });
  return `<div class="customer-bars" role="group" aria-label="${escapeHtml(t("customersAria"))}">${bars.join("")}</div>`;
}

// An area's report inside the customer map: my customers at my times, similar shops, then closures, rent and spending
function customerDongView(dong) {
  resetGrownCards(`customers|${dong.code}`);
  const headline = t("customerHeadline", placeName(dong), state.customers.name.trim());
  return `
    <div class="sheet-header">
      <button type="button" class="back-button" id="sheet-back">${backLabel()}</button>
      <div class="sheet-heading"><h2 class="sheet-title">${escapeHtml(headline)}</h2>
        <p class="sheet-subtitle">${escapeHtml(guName(dong))} · ${escapeHtml(typeName(dong.type))} · ${escapeHtml(zoneName(dong.zone))}</p></div>
    </div>
    ${referenceNote()}
    ${mapBand()}
    ${customerSection(dong)}
    ${similarSection(dong)}
    <section class="key-numbers"><div class="kn-grid">${[closeAllKeyNumber(dong), rentKeyNumber(dong), spendingCard(dong, null)].join("")}</div></section>
    <div class="actions"><button type="button" class="secondary-button" id="zoom-stores">${t("zoomToStores")}</button></div>`;
}

// The chosen people hour by hour on the chosen days, the chosen times shaded, against Seoul's ordinary area
function customerSection(dong) {
  const { who, when } = state.customers;
  const people = state.customerTable.byCode.get(dong.code).people;
  const count = customerCount(people, who, when);
  if (count === null) return box({ headline: t("myCustomersPickHead") });
  const everyCount = [...state.customerTable.byCode.values()].map((entry) => customerCount(entry.people, who, when));
  const days = curveDays(when);
  const busiest = busiestTime(people, who, when);
  const curves = { weekday: customerCurve(people, who, "weekday"), weekend: customerCurve(people, who, "weekend") };
  const shade = when.map((key) => [TIME_BANDS[key].from, TIME_BANDS[key].to]);
  const keys = days.map((day) => `<span class="key ${day}"></span>${t(day)}`).join(" ");
  return box({
    headline: t("myCustomersHead")[band(everyCount, count)],
    picture: `${hourlyChart(curves, { days, shade })}
      <p class="chart-caption">${keys} <span class="key my-time"></span>${t("myTimeKey")} · ${t("customerPeak", busiest.hour, t(busiest.dayType))}</p>`,
    hint: t("hintCustomerCurve", t(busiest.dayType), busiest.hour, formatNumber(busiest.value)),
    number: `${t("myCustomersNumber", formatNumber(count))} <span>${t("myCustomersTypical", formatNumber(customerTypical()))}</span>`,
    notes: who.includes("visitors") ? `<p class="fine-print">${t("visitorsNote")}</p>` : "",
  });
}

// Similar shops are counted, never judged: more is not worse and fewer is not better
function similarSection(dong) {
  // nothing picked yet: no box (an empty one reads as a placeholder); the kind picker on the left offers the choice
  if (!state.extraKinds.length) return "";
  const shops = state.customerTable.byCode.get(dong.code).shops;
  const rows = state.extraKinds.map((kind) => `<li>${markerSvg("extra", kindIconKey(kind, state.meta))}
      <span>${escapeHtml(state.meta.subtypes[kind])}</span><b class="similar-count">${t("similarCount", shops[kind])}</b></li>`);
  return box({
    headline: t("similarHead"),
    picture: `<ul class="similar-list">${rows.join("")}</ul>`,
    notes: `<p class="fine-print">${t("similarNote")}</p>`,
  });
}

// ---------------------------------------------------------------------------
// Simulation (simulation.js): "what if I open my shop here?"
// A near-black pin marks the shop; the 5-minute walk around it is drawn, competitors inside get a red ring, and the
// neighborhood's gap tint can be shown before and after the shop opens. Tap the map or drag the pin to move it.
// ---------------------------------------------------------------------------
function addSimulationLayers() {
  const map = state.map;
  map.addSource("sim-area", { type: "geojson", data: EMPTY });
  // the 5-minute walk: a thin ink dash, no fill, so "내 가게" is the only filled near-black mark there (round 5: a coloured
  // ring and wash with the rivals' rings read as one muddy texture). Dash lengths are in line widths: 4 px on, 4 off.
  map.addLayer({ id: "sim-area-line", type: "line", source: "sim-area",
    paint: { "line-color": COLORS.ink, "line-width": 1.5, "line-dasharray": [2.67, 2.67] } }, OUTLINE_BEFORE);
  map.addSource("sim-rivals", { type: "geojson", data: EMPTY });
  map.addLayer({ id: "sim-rivals-ring", type: "circle", source: "sim-rivals",
    // a small red dot under each rival's marker (risk: inside the walk): where a crowded street hides the marker, the dot still counts it
    // (an empty ring per building piled up into a tangle, round 2)
    paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 15, 3, 18, 4.5], "circle-color": COLORS.risk,
             "circle-stroke-color": "#ffffff", "circle-stroke-width": 1 } }, DOTS_BEFORE);
  map.addLayer({ id: "sim-rivals-label", type: "symbol", source: "sim-rivals", filter: ["get", "labeled"],
    layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Medium"], "text-size": 11, "text-anchor": "top",
              "text-offset": [0, 1.6], "text-allow-overlap": true },     // below the ring
    paint: { "text-color": COLORS.riskText, "text-halo-color": "#ffffff", "text-halo-width": 1.6 } }, DOTS_BEFORE);
}

async function startSimulation(lng, lat) {
  const dong = dongAtLngLat(lng, lat);
  if (!state.trade || !dong) return;
  closeCard();
  state.wishlist = null;
  state.wishMatches = new Set();
  state.layer = "tradeGap";
  stopPlaying();
  const element = document.createElement("div");
  element.className = "my-shop";
  element.innerHTML = `<span class="my-shop-label">${escapeHtml(t("myShop", tradeName(state.trade)))}</span><span class="my-shop-pin"></span>`;
  const marker = new maplibregl.Marker({ element, anchor: "bottom", draggable: true }).setLngLat([lng, lat]).addTo(state.map);
  marker.on("dragend", () => { const at = marker.getLngLat(); moveSimulation(at.lng, at.lat); });
  state.sim = { lng, lat, dong, marker, showAfter: true, areaM2: TYPICAL_AREA_M2[state.trade] ?? 50, nearby: [], result: null };
  state.dots.setNamesFromZoom(SIM_NAMES_ZOOM);
  state.selected = dong;
  showOutline("dong-selected", dong);
  syncFocus();   // the cover lifts now, not after the district files load
  // the page and its band before the camera aims: a move under way when the map's box changes size lands where it
  // was aimed in the old box (a report in steps has a narrower band, D149)
  renderSheet();
  drawPins();
  renderLayerControl();
  state.map.easeTo({ center: [lng, lat], zoom: simulationZoom(lng, lat), offset: freeAreaOffset(), duration: 800 });
  await updateSimulation();
}

// Close enough to see the store dots, and far enough (where the screen is small) to see the whole 5-minute walk
function simulationZoom(lng, lat) {
  const ring = circlePolygon(lng, lat, WALK_RADIUS_M).geometry.coordinates[0];
  const lngs = ring.map(([x]) => x), lats = ring.map(([, y]) => y);
  const bounds = [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
  const fit = state.map.cameraForBounds(bounds, { padding: mapPadding() });
  return Math.min(SIM_ZOOM, Math.max(DOTS_MIN_ZOOM, fit?.zoom ?? SIM_ZOOM));
}

async function moveSimulation(lng, lat) {
  const dong = dongAtLngLat(lng, lat);
  if (!dong) {
    showToast(t("simOutside"));
    state.sim.marker.setLngLat([state.sim.lng, state.sim.lat]);
    return;
  }
  Object.assign(state.sim, { lng, lat, dong });
  state.sim.marker.setLngLat([lng, lat]);
  if (state.selected !== dong) {
    state.selected = dong;
    showOutline("dong-selected", dong);
  }
  await updateSimulation();
}

// Load the 구 files the walk area touches, count competitors inside it, and recompute
async function updateSimulation({ keepScroll = false } = {}) {
  const sim = state.sim;
  const codes = guCodesNear(sim.lng, sim.lat, WALK_RADIUS_M);
  await Promise.all(codes.map((code) => state.dots.load(code)));
  if (state.sim !== sim) return;                          // ended while loading
  sim.nearby = state.dots.competitorsNear(sim.lng, sim.lat, WALK_RADIUS_M);
  const pattern = state.data.trade_patterns.find((p) => p.trade === state.trade).pattern;
  sim.result = simulateOpening({
    dong: sim.dong, trade: state.trade, pattern, spread: state.gapSpread[state.trade], seoul: state.medians[state.trade],
    nearby: sim.nearby, areaM2: sim.areaM2, rentKnown: sim.dong.info.rent_area_km <= RENT_FAR_KM,
  });
  drawSimulationMap();
  restyleAll();
  renderSheet({ keepScroll });
}

function drawSimulationMap() {
  const sim = state.sim;
  const area = circlePolygon(sim.lng, sim.lat, WALK_RADIUS_M);
  state.map.getSource("sim-area").setData(area);
  state.dots.setWalkArea(area.geometry);
  // one ring per building; the three nearest buildings get their distance
  const buildings = new Map();
  for (const rival of sim.nearby) {
    const key = `${rival.lng},${rival.lat}`;
    if (!buildings.has(key)) buildings.set(key, rival);
  }
  const features = [...buildings.values()].map((rival, index) => ({
    type: "Feature", geometry: { type: "Point", coordinates: [rival.lng, rival.lat] },
    properties: { labeled: index < 3, label: t("meters", Math.round(rival.distance)) },
  }));
  state.map.getSource("sim-rivals").setData({ type: "FeatureCollection", features });
  sim.marker.getElement().classList.toggle("before", !sim.showAfter);
}

function endSimulation(render = true) {
  const sim = state.sim;
  if (!sim) return;
  sim.marker.remove();
  state.sim = null;
  state.dots.setNamesFromZoom(null);
  state.dots.setWalkArea(null);
  state.map.getSource("sim-area").setData(EMPTY);
  state.map.getSource("sim-rivals").setData(EMPTY);
  if (render) {
    restyleAll();
    drawPins();
    renderSheet();
  }
}

function bindSimulationControls() {
  const on = (selector, handler) => document.getElementById(selector)?.addEventListener("click", handler);
  on("sim-end", () => endSimulation());
  on("sim-end-bottom", () => endSimulation());
  const changeArea = (step) => {
    const [smallest, largest] = AREA_LIMITS_M2;
    state.sim.areaM2 = Math.min(largest, Math.max(smallest, state.sim.areaM2 + step));
    updateSimulation({ keepScroll: true });
  };
  on("area-smaller", () => changeArea(-AREA_STEP_M2));
  on("area-larger", () => changeArea(AREA_STEP_M2));
}

function simulationView() {
  const sim = state.sim, result = sim.result, name = tradeName(state.trade);
  const gu = guName(sim.dong), dongName = placeName(sim.dong);
  const header = `<div class="sheet-header">
      <button type="button" class="back-button" id="sim-end">← ${t("back")}</button>
      <div class="sheet-heading"><p class="eyebrow">${t("simEyebrow")}</p><h2 class="sheet-title">${t("simTitle", name)}</h2>
        <p class="sheet-subtitle">${escapeHtml(dongName)} · ${escapeHtml(gu)}</p></div>
    </div>
    ${mapBand()}`;
  if (!result) return `${header}<p class="muted">${t("loadingStores")}</p>`;
  // D134 (12/2 note): what changes when the shop opens, in one figure (the old 열기 전 / 연 뒤 switch changed only a caption)
  const figure = `<p class="sim-figure">${t("simFigure", name, result.competition.nearbyBefore, result.competition.nearbyAfter)}</p>`;
  const parts = ["competition", "sales", "survival", "rent"].map((part) =>
    `<div class="score"><p class="score-label">${t("simParts")[part]}</p><p class="score-figure">${scoreFigure(part, result)}</p>${statusChip(result[part].status)}</div>`);
  return `${header}
    ${referenceNote()}
    <p class="sheet-lead">${t("simHowTo")}</p>
    ${figure}
    <div class="scorecard">${parts.join("")}</div>
    ${simCompetitionSection(result.competition, name)}
    ${simSalesSection(result.sales, name)}
    ${simSurvivalSection(result.survival)}
    ${simRentSection(result.rent)}
    <p class="fine-print">${t("simCaveat")}</p>
    <div class="actions"><button type="button" class="secondary-button" id="sim-end-bottom">${t("simEnd")}</button></div>`;
}

// The one figure under each part's status, so the four cells read as results, not empty slots (round 3)
function scoreFigure(part, result) {
  const figures = t("scoreFigures");
  if (part === "competition") return figures.competition(result.competition.nearbyAfter);
  if (part === "sales") {
    return result.sales.fromSeoul ? "–" : figures.sales((result.sales.likely / state.medians[state.trade].sales).toFixed(1));
  }
  if (part === "survival") return figures.survival(Math.round(result.survival.curve[3] * 100));
  return result.rent.monthly === null ? "–" : figures.rent(formatWon(result.rent.monthly));
}

function simCompetitionSection(competition, name) {
  const nearbyText = competition.nearbyBefore
    ? `${t("simNearby", name, competition.nearbyBefore, competition.nearbyAfter)} · ${t("simNearest", Math.round(competition.nearest.distance))}`
    : t("simNoneNearby", name);
  const gap = competition.gap;
  return `<section class="box">
      <h3 class="box-headline">${t("simCompetitionTitle", name, competition.nearbyAfter)}</h3>
      <p class="sentence">${nearbyText}</p>
      ${gap ? `<p class="sentence">${t("simDongShops", name, gap.shopsBefore, gap.shopsAfter, Math.round(gap.expected))}</p>${gapMeter(gap)}
        ${chartHint(t("hintGapMeter", name, gap.shopsBefore, gap.shopsAfter, Math.round(gap.expected)))}
        <p class="sentence small">${statusLine(competition.status, t("simGapMove")[competition.status])}</p>` : ""}
    </section>`;
}

// Where the neighborhood sits on the gap scale, before (hollow) and after (dark blue) the new shop
function gapMeter(gap) {
  const lowest = -3, highest = 3;
  const position = (score) => ((Math.min(highest, Math.max(lowest, score)) - lowest) / (highest - lowest)) * 100;
  const bands = GAP_STYLE.map((style, index) => {
    const from = index === 0 ? lowest : GAP_STYLE[index - 1].upTo;
    const to = Math.min(style.upTo, highest);
    return `<span style="left:${position(from)}%;width:${position(to) - position(from)}%;background:${style.wash}"></span>`;
  });
  const labels = t("gapScale").map((label, index) => `<span style="left:${index * 50}%">${label}</span>`);
  return `<div class="gap-meter" role="img" aria-label="${escapeHtml(t("gapMeterLabel", gap.before.toFixed(1), gap.after.toFixed(1)))}">
      <div class="gap-track">${bands.join("")}
        <i class="marker before" style="left:${position(gap.before)}%"></i>
        <i class="marker after" style="left:${position(gap.after)}%"></i></div>
      <div class="gap-scale">${labels.join("")}</div>
      <p class="gap-keys"><span class="key-before"></span>${t("simBefore")} <span class="key-after"></span>${t("simAfter")}</p>
    </div>`;
}

function simSalesSection(sales, name) {
  const pattern = state.data.trade_patterns.find((p) => p.trade === state.trade).pattern;
  const seoul = state.medians[state.trade].sales;
  if (seoul === null) {   // no sales row anywhere in Seoul (독서실·스터디카페, D138): no estimate, and no bar to draw
    return `<section class="box">
      <h3 class="box-headline">${t("simSalesNoneTitle")}</h3>
      <p class="sentence muted">${t("simSalesNone")}</p>
    </section>`;
  }
  return `<section class="box">
      <h3 class="box-headline">${t("simSalesTitle", formatWon(sales.likely))}</h3>
      ${sales.fromSeoul ? `<p class="sentence">${t("simSalesFromSeoul")}</p>` : `<p class="sentence">${t("simSalesRange", formatWon(sales.low), formatWon(sales.high))}</p>`}
      ${salesBar(sales, seoul)}
      ${chartHint(sales.fromSeoul ? t("hintSalesSeoul", formatWon(seoul)) : t("hintSalesRange", formatWon(sales.low), formatWon(sales.high)))}
      <p class="sentence">${statusLine(sales.status, t("simSalesLikely", formatWon(sales.likely), t("vsSeoul", sales.likely / seoul)))}</p>
      ${sales.fromSeoul ? "" : `<p class="fine-print">${t("simSalesExplain")} ${t("simLean")[pattern]} ${t("simNeighborsDrop", name, Math.max(1, Math.round(sales.neighborsDrop * 100)))}</p>`}
    </section>`;
}

// The sales range (light blue), the likeliest point (dark blue: your shop) and the Seoul median (gray)
function salesBar(sales, seoul) {
  const top = Math.max(sales.high, seoul) * 1.15;
  const at = (value) => (value / top) * 100;
  // the Seoul label hangs off the side of its line that has room, so it never runs past the panel
  const seoulSide = at(seoul) > 60 ? "to-left" : at(seoul) < 40 ? "to-right" : "";
  return `<div class="range-bar" role="img" aria-label="${escapeHtml(t("simSalesRange", formatWon(sales.low), formatWon(sales.high)))}">
      <div class="range-track">
        <span class="range-fill" style="left:${at(sales.low)}%;width:${Math.max(1.5, at(sales.high) - at(sales.low))}%"></span>
        <i class="range-likely" style="left:${at(sales.likely)}%"></i>
        <i class="range-seoul ${seoulSide}" style="left:${at(seoul)}%"><span>${t("seoulMedianShort")}</span></i>
      </div>
      <div class="range-scale"><span>0</span><span>${formatWon(top)}</span></div>
    </div>`;
}

function simSurvivalSection(survival) {
  const percent = (share) => Math.round(share * 100);
  return `<section class="box">
      <h3 class="box-headline">${t("simSurvivalTitle", percent(survival.curve[3]))}</h3>
      <p class="sentence">${statusLine(survival.status, t("simSurvival", percent(survival.curve[1]), percent(survival.curve[3]), percent(survival.seoulCurve[3])))}</p>
      ${survivalChart(survival)}
      ${chartHint(t("hintSurvival", percent(survival.curve[3])))}
      <p class="fine-print">${survival.fromSeoul ? `${t("simSurvivalFromSeoul")} ` : ""}${t("simSurvivalExplain")}</p>
    </section>`;
}

// Two lines over 0-5 years: this spot (blue, your shop) and the Seoul median of the trade (gray, dashed).
// The lines stretch with the panel; every label is HTML, so text keeps its size (D69).
function survivalChart(survival) {
  const x = (year) => (year / SURVIVAL_YEARS) * 100;   // % of the plot's width
  const y = (share) => (1 - share) * 100;              // % of the plot's height
  const path = (curve) => curve.map((share, year) => `${year ? "L" : "M"}${x(year).toFixed(1)},${y(share).toFixed(1)}`).join("");
  const grid = [0, 0.5, 1].map((share) => `<line x1="0" x2="100" y1="${y(share)}" y2="${y(share)}" class="grid"/>`).join("");
  const shares = [0, 0.5, 1].map((share) => `<span style="top:${y(share)}%">${Math.round(share * 100)}%</span>`).join("");
  const years = Array.from({ length: SURVIVAL_YEARS + 1 }, (_, year) => `<span style="left:${x(year)}%">${t("yearShort", year)}</span>`).join("");
  const points = survival.curve.map((share, year) => `<i class="here-point" style="left:${x(year)}%;top:${y(share).toFixed(1)}%"
      title="${t("yearShort", year)}: ${Math.round(share * 100)}%"></i>`).join("");
  // Each line is named at its last point; when the two lines end close together the names are pushed apart
  const end = SURVIVAL_YEARS, labelGap = 14;   // % of the plot's height
  let hereY = y(survival.curve[end]), seoulY = y(survival.seoulCurve[end]);
  if (Math.abs(hereY - seoulY) < labelGap) {
    const middle = (hereY + seoulY) / 2, hereSide = hereY >= seoulY ? 1 : -1;
    hereY = middle + (hereSide * labelGap) / 2;
    seoulY = middle - (hereSide * labelGap) / 2;
  }
  return `<div class="chart survival" role="img" aria-label="${t("simSurvivalTitle", Math.round(survival.curve[3] * 100))}">
      <div class="chart-shares">${shares}</div>
      <div class="chart-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${grid}
          <path d="${path(survival.seoulCurve)}" class="seoul-line"/><path d="${path(survival.curve)}" class="here-line"/></svg>
        ${points}
      </div>
      <div class="chart-ends">
        <span class="here-label" style="top:${hereY.toFixed(1)}%">${t("thisSpot")}</span>
        <span class="seoul-label" style="top:${seoulY.toFixed(1)}%">${t("seoulMedianShort")}</span>
      </div>
      <div class="chart-ticks">${years}</div>
    </div>`;
}

function simRentSection(rent) {
  const pyeong = Math.round(rent.areaM2 / SQUARE_METERS_PER_PYEONG);
  const stepper = `<div class="stepper">
      <button type="button" id="area-smaller" aria-label="${t("areaSmaller")}">−</button>
      <span>${t("simArea", rent.areaM2, pyeong)}</span>
      <button type="button" id="area-larger" aria-label="${t("areaLarger")}">+</button></div>`;
  const sentence = rent.monthly === null
    ? `<p class="sentence muted">${t("simRentUnknown")}</p>`
    : `<p class="sentence">${statusLine(rent.status, rent.share === null ? t("simRentOnly", formatWon(rent.monthly)) : t("simRent", formatWon(rent.monthly), Math.round(rent.share * 100)))}</p>`;
  return `<section class="box">
      <h3 class="box-headline">${rent.monthly === null ? t("simRentTitleUnknown", escapeHtml(placeName(state.sim.dong)))
        : t("simRentTitle", formatWon(rent.monthly))}</h3>
      ${stepper}${sentence}
      <p class="fine-print">${t("simAreaHint")} ${t("simRentRule")}</p>
    </section>`;
}

// The neighborhood a point is in (ray casting on our 424 shapes)
function dongAtLngLat(lng, lat) {
  return state.data.dongs.find((dong) => {
    const [west, south, east, north] = state.bboxes.get(dong.code);
    if (lng < west || lng > east || lat < south || lat > north) return false;
    const coordinates = dong.polygons.map((rings) => rings.map((ring) => ring.map(([pLat, pLng]) => [pLng, pLat])));
    return containsPoint({ type: "MultiPolygon", coordinates }, lng, lat);
  }) ?? null;
}

// 구 codes of the neighborhoods whose box touches a circle around a point
function guCodesNear(lng, lat, radiusM) {
  const dLat = radiusM / 110540, dLng = radiusM / (111320 * Math.cos(lat * (Math.PI / 180)));
  const codeOfGu = codeOfGuName();
  const codes = new Set();
  for (const dong of state.data.dongs) {
    const [west, south, east, north] = state.bboxes.get(dong.code);
    if (north >= lat - dLat && south <= lat + dLat && east >= lng - dLng && west <= lng + dLng) codes.add(codeOfGu[dong.gu]);
  }
  return [...codes];
}

function showToast(message) {
  const box = document.getElementById("error");
  box.textContent = message;
  box.hidden = false;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { box.hidden = true; }, 2500);
}

// ---------------------------------------------------------------------------
// Search: neighborhoods, road and lot addresses, building names
// ---------------------------------------------------------------------------
function loadAddresses() {
  if (!state.addresses) state.addresses = fetchJson("data/addresses.json").then(prepareAddresses);
  return state.addresses;
}

// One entry per building point, with its search text written without spaces ("강남구테헤란로152역삼동737강남파이낸스센터")
function prepareAddresses(columns) {
  const codeOfGu = codeOfGuName();
  return columns.road.map((road, i) => {
    const gu = columns.gu_names[columns.gu[i]];
    const jibun = columns.jibun[i], name = columns.name[i];
    return { gu, code: codeOfGu[gu], road, jibun, name, lat: 37 + columns.lat[i] / 1e5, lng: 126 + columns.lng[i] / 1e5,
             text: `${gu}${road}${jibun}${name}`.replace(/\s/g, ""), exact: [road, jibun, name, `${gu}${road}`].map((s) => s.replace(/\s/g, "")) };
  });
}

function findAddresses(addresses, query) {
  const found = [];
  for (const address of addresses) {
    if (address.text.includes(query)) found.push(address);
  }
  // exact addresses and building names first, then the rest in address order
  const exact = (a) => (a.exact.includes(query) ? 0 : 1);
  return found.sort((a, b) => exact(a) - exact(b)).slice(0, SEARCH_RESULTS.addresses);
}

function bindSearch() {
  const input = document.getElementById("search");
  const list = document.getElementById("search-results");
  let results = [];
  const choose = (result) => {
    input.value = "";
    list.hidden = true;
    input.blur();
    if (state.sim) endSimulation(false);
    if (state.hold) liftHold();   // a search moves the camera past the held area's limits
    if (result.dong) selectDong(result.dong);
    else goToAddress(result.address);
  };
  const render = (dongs, addresses, loading) => {
    results = [...dongs.map((dong) => ({ dong })), ...addresses.map((address) => ({ address }))];
    const items = [];
    if (dongs.length) {
      items.push(`<li class="group-title">${t("searchDongs")}</li>`);
      dongs.forEach((d, i) => items.push(`<li><button type="button" data-result="${i}">${escapeHtml(placeName(d))} <span>${escapeHtml(guName(d))}</span></button></li>`));
    }
    if (addresses.length) {
      items.push(`<li class="group-title">${t("searchAddresses")}</li>`);
      addresses.forEach((a, i) => items.push(`<li><button type="button" data-result="${dongs.length + i}">${escapeHtml(a.name || `${a.gu} ${a.road}`)}
        <span>${escapeHtml(a.name ? `${a.gu} ${a.road}` : a.jibun)}</span></button></li>`));
    }
    if (loading) items.push(`<li class="empty">${t("searchLoading")}</li>`);
    else if (!results.length) items.push(`<li class="empty">${t("noSearchResult")}</li>`);
    list.innerHTML = items.join("");
    list.hidden = false;
    for (const button of list.querySelectorAll("button")) button.addEventListener("click", () => choose(results[Number(button.dataset.result)]));
  };
  const search = async () => {
    const query = input.value.trim().replace(/\s/g, "");
    if (!query) {
      list.hidden = true;
      results = [];
      return;
    }
    // English names too: "yongdap" or "Yongdap-dong" finds 용답동, "gangnam" the dongs of 강남구
    const latin = query.toLowerCase().replace(/-/g, "");
    const latinName = (name) => name.toLowerCase().replace(/[\s-]/g, "");
    const dongs = state.data.dongs.filter((d) => d.dong.replace(/\s/g, "").includes(query)
      || (latin && (latinName(d.dong_en).includes(latin) || latinName(d.gu_en).includes(latin))))
      .slice(0, SEARCH_RESULTS.dongs);
    if (query.length < 2) {
      render(dongs, [], false);
      return;
    }
    const ready = state.addresses && (await Promise.race([state.addresses, Promise.resolve(null)]));
    if (!ready) render(dongs, [], true);
    const addresses = await loadAddresses();
    if (input.value.trim().replace(/\s/g, "") !== query) return;      // the user kept typing
    render(dongs, findAddresses(addresses, query), false);
  };
  let timer = null;
  input.addEventListener("focus", () => { loadAddresses(); });
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(search, 120);
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && results.length) choose(results[0]);
    if (event.key === "Escape") {
      input.value = "";
      list.hidden = true;
      event.stopPropagation();   // clearing the search does not also leave the page (bindControls' Esc)
    }
  });
}

// Fly to a searched building, then open its card and the neighborhood it belongs to
function goToAddress(address) {
  closeCard();
  state.map.stop();   // a fit still easing must not fire the listener below early
  // listen before flying: under reduced motion the flight is a jump and its moveend fires at once
  state.map.once("moveend", async () => {
    await refreshDots();
    await state.dots.load(address.code);
    const building = state.dots.buildingByPosition({ code: address.code, lat: address.lat, lng: address.lng });
    const dong = building && state.data.dongs.find((d) => d.code === building.unit);
    if (!dong) {
      if (isFocused()) goBack();   // the search lifted the hold: with no area to hold, an open one is left (D112)
      return;
    }
    selectDong(dong, { fit: false });   // the search lifted the hold: the area is held again, in place, on its page
    const show = () => openCard(building);
    if (state.map.areTilesLoaded()) show(); else state.map.once("idle", show);
  });
  state.map.flyTo({ center: [address.lng, address.lat], zoom: ADDRESS_ZOOM, offset: freeAreaOffset(), duration: 1200 });
}

// ---------------------------------------------------------------------------
// Shareable link: #trade=카페&dong=11350595&lang=en, or #mode=customers&who=20_34&when=weekdayEvening
// ---------------------------------------------------------------------------
function readLink() {
  const params = new URLSearchParams(location.hash.slice(1));
  const list = (key) => (params.get(key) ?? "").split(",").filter(Boolean);
  return { trade: params.get("trade"), dong: params.get("dong"), lang: params.get("lang"), also: list("also"),
           mode: params.get("mode"), who: list("who"), when: list("when"), narrow: list("narrow") };
}

// The customer map writes its choices instead of a trade; the shop idea's name stays on this screen
function writeLink() {
  const params = new URLSearchParams();
  if (state.customers) {
    params.set("mode", "customers");
    for (const list of ["who", "when", "narrow"]) {
      if (state.customers[list].length) params.set(list, state.customers[list].join(","));
    }
  } else if (state.trade) {
    params.set("trade", state.trade);
  }
  if (state.selected) params.set("dong", state.selected.code);
  if (state.extraKinds.length) params.set("also", state.extraKinds.map((kind) => state.meta.subtypes[kind]).join(","));
  if (getLanguage() !== "en") params.set("lang", getLanguage());
  history.replaceState(null, "", params.toString() ? `#${params}` : location.pathname);
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
function median(values) {
  const known = values.filter((v) => v !== null && v !== undefined).sort((a, b) => a - b);
  if (!known.length) return null;
  const middle = Math.floor(known.length / 2);
  return known.length % 2 ? known[middle] : (known[middle - 1] + known[middle]) / 2;
}

function rankText(kpi, value) {
  if (value === null || value === undefined) return "";
  const values = state.data.dongs.map((d) => d.kpi[kpi]).filter((v) => v !== null);
  const higher = values.filter((v) => v > value).length / values.length;
  const lower = values.filter((v) => v < value).length / values.length;
  return higher <= 0.5 ? t("rankTop", Math.max(1, Math.round(higher * 100))) : t("rankBottom", Math.max(1, Math.round(lower * 100)));
}

// Where a value sits among Seoul's neighborhoods: the lower, middle or upper third
function band(values, value) {
  const known = values.filter(isKnown).sort((a, b) => a - b);
  const low = known[Math.floor(known.length / 3)], high = known[Math.floor((2 * known.length) / 3)];
  return value <= low ? "low" : value >= high ? "high" : "mid";
}

function isKnown(value) {
  return value !== null && value !== undefined;
}

function layerValueText(value) {
  switch (state.layer) {
    case "crowd":
    case "customers": return `${formatNumber(value)}${t("people")}`;
    case "close": return `${value.toFixed(1)}%`;
    case "rent": return `${value.toFixed(1)}k/㎡`;
    case "competition": return value.toFixed(1);
    case "tradeGap": return t("gapLegend")[GAP_STYLE.findIndex((s) => value <= s.upTo)];
    case "tradeSales": return formatWon(value);
    default: return "";
  }
}

// 23,456 -> 23,000: two significant figures, for numbers said in a sentence (tiles keep the exact value)
function roundForStory(n) {
  if (!Number.isFinite(n) || n === 0) return n;
  const step = 10 ** (Math.floor(Math.log10(Math.abs(n))) - 1);
  return Math.round(n / step) * step;
}

// [[value, how often]] from most to least common
function countBy(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

// Is a point inside a polygon outline? (ray casting on the outer rings)
function containsPoint(geometry, lng, lat) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  return polygons.some(([outer]) => {
    let inside = false;
    for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) {
      const [xi, yi] = outer[i], [xj, yj] = outer[j];
      if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  });
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
