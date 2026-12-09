// Click/tap orders for the player's own ship (owner: click a spot to fly there, click a target to attack
// it, and keep manoeuvring sensibly until the next click). Client-side like assist.ts: it only produces a
// Command, so the sim and multiplayer don't change. Hand flying (stick, keys) cancels the order at once.
//
// Orders:
// - move:   fly to a point, then hold the area (weave around it, fight enemy fighters that come close)
// - attack: an enemy fighter (circle it in gun range, shoot) or a capital part / hull (attack runs:
//           close in firing, break away past turret range, come round again)
// - escort: a friendly ship (stay near it, fight whatever goes after it)
// Missiles, flares and dodge stay manual; the autopilot flies a little worse than a good pilot by hand.
import { avoidHulls, beamDodge } from '../ai/pilot';
import { commandForVelocity, turnToward } from '../sim/flight';
import { lead, wrapA } from '../sim/math';
import { gunSpec } from '../sim/step';
import { hitR, hullValue, isCapital, targetOf, type Target } from '../sim/targets';
import { SHIPS } from '../sim/tuning';
import type { Command, Ship, World } from '../sim/types';

export type Order =
  | { k: 'move'; x: number; y: number }
  | { k: 'hold'; x: number; y: number }
  | { k: 'attack'; id: number; run?: 'in' | 'out'; runT?: number }
  | { k: 'escort'; id: number };

export const AUTO = {
  /** arrive: within this of the point, then hold */
  arrive: 180,
  /** hold: weave on a circle this big around the point, and fight enemy fighters this close to it */
  holdR: 380, holdFight: 1100,
  /** fighters: preferred gun distance (m) and how hard to circle at it */
  duel: 420, circle: 0.75,
  /** fire when the lead point is within this of the nose (rad), plus a bit for the target's size */
  fireCone: 0.07,
  /** capital runs: break off this close to the part, come back from this far */
  runIn: 380, runOut: 1500, runMax: 10,
  /** escort: sit this far off the friendly's hull; fight enemies this close to it */
  escortOff: 320, escortFight: 1400,
  /** cruise fraction (a hand pilot is a bit quicker), and boost when this far away */
  speed: 0.9, boostFar: 1600,
  /** steering wobble (rad): the autopilot is a decent pilot, not a perfect one */
  wobble: 0.05,
};

/** The best order for a click at world (x, y): an enemy near it, else a friendly ship, else the point. */
export function orderAt(w: World, p: Ship, x: number, y: number, slop: number): Order {
  let best: Order | undefined, bd = Infinity;
  for (const s of w.ships) {
    if (s.dead || s.id === p.id) continue;
    // capital parts first (you clicked on a turret, not the whole hull)
    if (s.team !== p.team) for (const sub of s.subs ?? []) {
      if (sub.hp <= 0) continue;
      const t = targetOf(w, sub.id);
      if (!t) continue;
      const d = Math.hypot(t.x - x, t.y - y) - sub.r;
      if (d < slop && d < bd) { bd = d - 40; best = { k: 'attack', id: sub.id }; }
    }
    const d = Math.hypot(s.x - x, s.y - y) - (isCapital(s) ? hitR(s) : SHIPS[s.kind].r);
    if (d < slop && d < bd) { bd = d; best = s.team !== p.team ? { k: 'attack', id: s.id } : { k: 'escort', id: s.id }; }
  }
  return best ?? { k: 'move', x, y };
}

/** What the order is about, for markers and the HUD line; undefined when its ship is gone. */
export function orderTarget(w: World, o: Order): Target | undefined {
  return o.k === 'attack' || o.k === 'escort' ? targetOf(w, o.id) : undefined;
}

export function orderLabel(w: World, o: Order): string {
  if (o.k === 'move') return 'Flying to marker';
  if (o.k === 'hold') return 'Holding area';
  const t = orderTarget(w, o);
  if (!t) return '';
  return o.k === 'escort' ? `Escorting ${t.ship.name}` : `Attacking ${t.sub ? `${t.ship.name} ${t.sub.name}` : t.ship.name}`;
}

/** Nearest enemy fighter (not capital) within r of (x, y). */
function fighterNear(w: World, p: Ship, x: number, y: number, r: number): Ship | undefined {
  let best: Ship | undefined, bd = r;
  for (const s of w.ships) {
    if (s.dead || s.team === p.team || isCapital(s)) continue;
    const d = Math.hypot(s.x - x, s.y - y);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}

/** Steer to a wanted world velocity, nose on `aim`. */
function go(p: Ship, vx: number, vy: number, aim: number, ab = false): Command {
  return { ...commandForVelocity(p, vx, vy), turn: turnToward(p, aim), ab };
}

/** Fight one target: circle a fighter at gun range, or make runs on a capital part. Shoots when lined up. */
function engage(w: World, p: Ship, o: { run?: 'in' | 'out'; runT?: number }, t: Target): Command {
  const G = gunSpec(p), cruise = SHIPS[p.kind].cruise * AUTO.speed, range = G.speed * G.life;
  const L = lead(p, t, G.speed), aim = Math.atan2(L.y - p.y, L.x - p.x) + Math.sin(w.t * 1.7 + p.id) * AUTO.wobble;
  const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
  const capital = !!t.sub || isCapital(t.ship);
  const surface = t.sub ? 0 : capital ? hitR(t.ship) : 0, gap = d - surface;
  let vx: number, vy: number, nose = aim;
  if (capital) {
    // attack run: in firing, out past the turrets, round again (flanking a little each pass)
    o.run ??= 'in';
    o.runT = (o.runT ?? 0) + 1 / 60;
    // break off when close to the part, about to hit the hull, or the run is taking too long (the part is
    // round the far side): then swing out and come again from another angle
    const skim = hullValue(t.ship, p.x + p.vx * 0.7, p.y + p.vy * 0.7, 90) < 1;
    if (o.run === 'in' && (gap < AUTO.runIn || skim || o.runT > AUTO.runMax)) { o.run = 'out'; o.runT = 0; }
    if (o.run === 'out' && (gap > AUTO.runOut || o.runT > AUTO.runMax)) { o.run = 'in'; o.runT = 0; }
    // come at a part from its own side of the hull (outward from the ship's centre), so bolts reach it
    // before they hit plating; the whole ship is attacked from wherever we are
    let ox = -ux, oy = -uy;
    if (t.sub) { const ex = t.x - t.ship.x, ey = t.y - t.ship.y, e = Math.hypot(ex, ey) || 1; ox = ex / e; oy = ey / e; }
    const side = Math.sin(w.t * 0.25 + p.id) > 0 ? 1 : -1;
    const sx = t.x + ox * AUTO.runOut * 0.75 + t.ship.vx, sy = t.y + oy * AUTO.runOut * 0.75 + t.ship.vy;
    const wrongSide = t.sub && (p.x - t.x) * ox + (p.y - t.y) * oy < 150;
    if (o.run === 'in' && wrongSide) {
      // first swing round to the staging point off the part's side (wide of the hull)
      const dx2 = sx - p.x, dy2 = sy - p.y, d2 = Math.hypot(dx2, dy2) || 1;
      vx = (dx2 / d2) * cruise; vy = (dy2 / d2) * cruise; nose = Math.atan2(vy, vx);
      o.runT = 0;
    } else if (o.run === 'in') { vx = (ux - uy * side * 0.2) * cruise + t.ship.vx; vy = (uy + ux * side * 0.2) * cruise + t.ship.vy; }
    else { vx = (ox * 0.8 - oy * side * 0.6) * cruise; vy = (oy * 0.8 + ox * side * 0.6) * cruise; nose = Math.atan2(vy, vx); }
  } else {
    // keep at duel range and circle: radial speed to hold distance + a tangential slide
    const radial = Math.max(-1, Math.min(1, (gap - AUTO.duel) / 350)), side = Math.sin(w.t * 0.4 + p.id) > -0.3 ? 1 : -1;
    vx = (ux * radial - uy * side * AUTO.circle) * cruise + t.ship.vx * 0.6;
    vy = (uy * radial + ux * side * AUTO.circle) * cruise + t.ship.vy * 0.6;
  }
  const c = go(p, vx, vy, nose, gap > AUTO.boostFar);
  const off = Math.abs(wrapA(aim - p.a));
  c.fire = nose === aim && gap < range && off < AUTO.fireCone + Math.min(0.25, t.r / Math.max(60, d));
  c.tgt = t.id;
  return c;
}

/**
 * The autopilot's command for this step (or undefined when the order is finished / its target is gone and
 * there's nothing to fall back on). Mutates `o` (attack runs, move -> hold), returns the order to keep.
 */
export function autopilot(w: World, p: Ship, o: Order): { cmd: Command; order: Order } {
  const cruise = SHIPS[p.kind].cruise * AUTO.speed;
  let order = o, c: Command;
  // a beam lined up on us beats any order
  const br = beamDodge(w, p);
  if (br !== undefined) return { cmd: avoidHulls(w, p, go(p, Math.cos(br) * cruise * 1.2, Math.sin(br) * cruise * 1.2, br, true)), order };

  if (order.k === 'attack') {
    const t = targetOf(w, order.id);
    if (!t || t.team === p.team) order = { k: 'hold', x: p.x, y: p.y };
    else return { cmd: avoidHulls(w, p, engage(w, p, order, t)), order };
  }
  if (order.k === 'escort') {
    const f = w.ships.find((s) => s.id === (order as { id: number }).id && !s.dead);
    if (!f) order = { k: 'hold', x: p.x, y: p.y };
    else {
      const foe = fighterNear(w, p, f.x, f.y, AUTO.escortFight + hitR(f));
      if (foe) { const t = targetOf(w, foe.id)!; return { cmd: avoidHulls(w, p, engage(w, p, {}, t)), order }; }
      // sit off its flank, matching its speed
      const off = hitR(f) + AUTO.escortOff, a = f.a + Math.PI * 0.6 + Math.sin(w.t * 0.2 + p.id) * 0.5;
      const tx = f.x + Math.cos(a) * off, ty = f.y + Math.sin(a) * off, dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
      const k = Math.min(1, d / 400) * cruise;
      c = go(p, f.vx + (dx / (d || 1)) * k, f.vy + (dy / (d || 1)) * k, d > 250 ? Math.atan2(dy, dx) : f.a, d > AUTO.boostFar);
      return { cmd: avoidHulls(w, p, c), order };
    }
  }
  if (order.k === 'move') {
    const dx = order.x - p.x, dy = order.y - p.y, d = Math.hypot(dx, dy);
    if (d < AUTO.arrive) order = { k: 'hold', x: order.x, y: order.y };
    else {
      const k = Math.min(1, d / 700) * cruise; // ease in so we stop on the spot
      c = go(p, (dx / d) * k, (dy / d) * k, Math.atan2(dy, dx), d > AUTO.boostFar);
      return { cmd: avoidHulls(w, p, c), order };
    }
  }
  // hold: fight a fighter that comes near the spot, otherwise weave slowly around it
  const h = order as { x: number; y: number };
  const foe = fighterNear(w, p, h.x, h.y, AUTO.holdFight);
  if (foe) return { cmd: avoidHulls(w, p, engage(w, p, {}, targetOf(w, foe.id)!)), order };
  const a = w.t * 0.35 + p.id, tx = h.x + Math.cos(a) * AUTO.holdR, ty = h.y + Math.sin(a * 1.3) * AUTO.holdR * 0.6;
  const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 500) * cruise * 0.55;
  c = go(p, (dx / d) * k, (dy / d) * k, Math.atan2(dy, dx));
  return { cmd: avoidHulls(w, p, c), order };
}
