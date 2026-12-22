// Where an arrow to something off screen goes: at the screen's edge, but never on (or under) a HUD card. If a card is
// in the way the arrow slides in toward the ship until it and its label are clear.

export interface Box { x: number; y: number; w: number; h: number }

export const overlaps = (a: Box, b: Box, gap = 0): boolean =>
  a.x < b.x + b.w + gap && a.x + a.w > b.x - gap && a.y < b.y + b.h + gap && a.y + a.h > b.y - gap;

export const inside = (x: number, y: number, b: Box): boolean => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

/** How close to the middle an arrow may be pushed (px), the gap it keeps from a card, and the step it slides in by. */
const EDGE = { nearest: 90, gap: 8, step: 3 };

/**
 * From (cx, cy) along angle `a`, `r` px out: the furthest spot where `size` (the box the arrow and its label fill
 * when the arrow is at a point) is clear of every card.
 */
export function clearSpot(cx: number, cy: number, a: number, r: number, cards: Box[], size: (x: number, y: number) => Box): [number, number] {
  const c = Math.cos(a), n = Math.sin(a), at = (d: number): [number, number] => [cx + c * d, cy + n * d];
  for (let d = r; d > EDGE.nearest; d -= EDGE.step) {
    const [x, y] = at(d), b = size(x, y);
    if (!cards.some((k) => overlaps(b, k, EDGE.gap))) return [x, y];
  }
  return at(r); // nowhere clear (a tiny window): the edge, drawn over the card
}
