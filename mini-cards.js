// Mini cards (D145, spec 4.1): where each area worth a look puts its small card. No card overlaps another card, a box
// floating over the map or any area's dot, and each keeps clear of its own area where it can. Pure: boxes in screen
// px in, places out, so the same map always gives the same cards (app.js placeMiniCards measures and draws them).

export const CARD_GAP = 8;                              // px kept between a card and anything else
export const LINE_LENGTHS = [32, 64, 104, 152, 208];    // px from the dot to the card, shortest first
export const DIRECTIONS = 12;                           // directions tried at each length, starting to the right
const DOT_ROOM = 6;                                     // px: no card comes this close to any area's dot

// anchors, in rank order: { x, y, width, height, avoid }: the dot, the card's size and the area's box. blocked and
// bounds are boxes { left, top, right, bottom }. Returns { left, top } per anchor, or null when nothing fits. The
// higher ranks choose first. A dot off the map or under a blocked box gets no card: its line would lead under it.
export function placeCards(anchors, blocked, bounds) {
  const placed = [];
  return anchors.map((anchor) => {
    if (!isInside(anchor, bounds) || blocked.some((box) => isInside(anchor, box))) return null;
    const taken = [...blocked, ...placed];
    const box = firstFreeBox(anchor, anchors, taken, bounds, anchor.avoid) ?? firstFreeBox(anchor, anchors, taken, bounds, null);
    if (!box) return null;
    placed.push(box);
    return { left: box.left, top: box.top };
  });
}

// The point of the card's box nearest the dot: where the line from the dot meets the card
export function lineEnd(anchor, box) {
  return { x: clamp(anchor.x, box.left, box.right), y: clamp(anchor.y, box.top, box.bottom) };
}

// Rings of lengths, each tried in every direction: the first box that fits, or null
function firstFreeBox(anchor, anchors, taken, bounds, avoid) {
  for (const length of LINE_LENGTHS) {
    for (let step = 0; step < DIRECTIONS; step++) {
      const box = cardBox(anchor, length, (2 * Math.PI * step) / DIRECTIONS);
      const clear = isWithin(box, bounds) && !taken.some((other) => overlaps(grow(box, CARD_GAP), other))
        && !anchors.some((dot) => isInside(dot, grow(box, DOT_ROOM))) && !(avoid && overlaps(box, avoid));
      if (clear) return box;
    }
  }
  return null;
}

// The card centred at the dot plus `length` and half the card's size along the direction, so all of it lies at least
// `length` beyond the dot that way. Whole px, so its text stays sharp.
function cardBox({ x, y, width, height }, length, angle) {
  const along = { x: Math.cos(angle), y: Math.sin(angle) };
  const half = (Math.abs(along.x) * width + Math.abs(along.y) * height) / 2;
  const left = Math.round(x + along.x * (length + half) - width / 2);
  const top = Math.round(y + along.y * (length + half) - height / 2);
  return { left, top, right: left + width, bottom: top + height };
}

// Inside bounds, CARD_GAP from its edges
function isWithin(box, bounds) {
  return box.left >= bounds.left + CARD_GAP && box.right <= bounds.right - CARD_GAP
    && box.top >= bounds.top + CARD_GAP && box.bottom <= bounds.bottom - CARD_GAP;
}

function isInside(point, box) {
  return point.x > box.left && point.x < box.right && point.y > box.top && point.y < box.bottom;
}

function overlaps(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function grow(box, by) {
  return { left: box.left - by, top: box.top - by, right: box.right + by, bottom: box.bottom + by };
}

function clamp(value, low, high) {
  return Math.min(Math.max(value, low), high);
}
