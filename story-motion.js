// D150: the report's motion (spec 4.3), also the compare page's (D151). A step slides its card in, and the card's
// picture draws itself. The browser's Web Animations API, no library; nothing moves for people who ask for less motion
// (D70). Every animation ends on the card exactly as the page draws it, and leaves no class or inline style behind.
const STEP_MS = 300;
const STEP_SHIFT_PX = 24;
const OURS = { id: "story-motion", easing: "ease-out" };   // every animation here: marked, so finishMotion ends only these
const BAR_MS = 450;
const USUAL_BAR_DELAY_MS = 80;   // the usual bar starts just after this area's
const HOUSE_MS = 160;
const HOUSE_GAP_MS = 40;
const WASH_MS = 200;
const BAND_MS = 350;
const PIE_MS = 550;
const SPEND_BAR_MS = 300;
const SPEND_ROW_GAP_MS = 30;
const SPEND_MARK_MS = 150;
// The pie opens under a conic mask. A gradient does not blend from one angle to the next, so the mask steps every 10°,
// about one step a frame.
const PIE_MASKS = Array.from({ length: 37 }, (_, step) => ({ maskImage: `conic-gradient(#000 ${step * 10}deg, transparent 0)` }));

function lessMotion() {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// The leaving card fades and slides 24 px out while the entering one slides in from the other side (direction 1: from
// the right). Call it before the leaving card hides: a copy of it, as it shows, is what leaves. The copy stays out of
// the cards' list (the page counts the cards) and goes when its motion ends.
export function turnStep(leaving, entering, direction) {
  if (lessMotion()) return;
  const shift = STEP_SHIFT_PX * direction, timing = { duration: STEP_MS, ...OURS };
  if (leaving) {
    const copy = leaving.cloneNode(true);
    copy.inert = true;
    leaving.parentElement.after(copy);
    const exit = copy.animate({ opacity: [1, 0], transform: ["none", `translateX(${-shift}px)`] }, timing);
    const removeCopy = () => copy.remove();
    exit.finished.then(removeCopy, removeCopy);   // the promise, not the finish event: gone before any code reads the page
  }
  entering.animate({ opacity: [0, 1], transform: [`translateX(${shift}px)`, "none"] }, timing);
}

// Every picture inside root draws itself to its final, unchanged state; a card with no picture does nothing
export function drawPictures(root) {
  if (lessMotion()) return;
  growPairBars(root);
  fillHouses(root);
  drawDayLine(root);
  sweepPie(root);
  growSpendingBars(root);
}

// A click never waits: every running animation of this file under root jumps to its end, so fast clicks land on the
// right card. Any other (the map band's, a transition) is left alone: a looping one would throw on finish().
export function finishMotion(root) {
  for (const animation of root.getAnimations({ subtree: true })) {
    if (animation.id === OURS.id) animation.finish();
  }
}

// A bar grows from 0 to the width its style gives it; it waits at 0 through its delay
function growWidth(bar, duration, delay) {
  bar.animate({ width: ["0%", bar.style.width] }, { duration, delay, ...OURS, fill: "backwards" });
}

// Each picture's motion counts within that picture, so the compare page's rows (D151), one picture each, all draw at
// the same time.

// Two bars grow from 0: this area's first, the usual one 80 ms later
function growPairBars(root) {
  for (const pair of root.querySelectorAll(".pair-bars")) {
    pair.querySelectorAll("i").forEach((bar, index) => growWidth(bar, BAR_MS, index * USUAL_BAR_DELAY_MS));
  }
}

// The closed houses fill one by one, left to right
function fillHouses(root) {
  for (const houses of root.querySelectorAll(".houses")) {
    houses.querySelectorAll(".house-fill").forEach((house, index) => {
      house.animate({ opacity: [0, 1] }, { duration: HOUSE_MS, delay: index * HOUSE_GAP_MS, ...OURS, fill: "backwards" });
    });
  }
}

// The day line: a night trade's evening wash fades in, then the busiest band grows from its middle
function drawDayLine(root) {
  for (const line of root.querySelectorAll(".hour-line")) {
    const wash = line.querySelector(".hour-evening"), band = line.querySelector(".hour-top");
    wash?.animate({ opacity: [0, 1] }, { duration: WASH_MS, ...OURS });
    band?.animate({ scale: ["0 1", "1 1"] }, { duration: BAND_MS, delay: wash ? WASH_MS : 0, ...OURS, fill: "backwards" });
  }
}

// The pie sweeps open clockwise from 12 o'clock
function sweepPie(root) {
  for (const pie of root.querySelectorAll(".pie")) pie.animate(PIE_MASKS, { duration: PIE_MS, ...OURS });
}

// The spending bars grow top to bottom, then the ticks of Seoul's ordinary area fade in
function growSpendingBars(root) {
  for (const bars of root.querySelectorAll(".spend-bars")) {
    const fills = bars.querySelectorAll(".spend-fill");
    fills.forEach((fill, row) => growWidth(fill, SPEND_BAR_MS, row * SPEND_ROW_GAP_MS));
    const barsEnd = (fills.length - 1) * SPEND_ROW_GAP_MS + SPEND_BAR_MS;
    for (const mark of bars.querySelectorAll(".spend-usual")) {
      mark.animate({ opacity: [0, 1] }, { duration: SPEND_MARK_MS, delay: barsEnd, ...OURS, fill: "backwards" });
    }
  }
}
