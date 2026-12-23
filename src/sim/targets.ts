// A target is either a whole ship or one subsystem of a capital ship. Everything that aims
// (locks, missiles, AI, HUD) goes through here, so subsystems are first-class targets.
import { dist } from './math';
import { SHIPS, TARGETING } from './tuning';
import type { Ship, Subsystem, Team, World } from './types';

export interface Target {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  team: Team;
  /** radius to aim/hit against */
  r: number;
  ship: Ship;
  sub?: Subsystem;
}

export const isCapital = (s: Ship): boolean => SHIPS[s.kind].len !== undefined;
/** Co-op escape pods are out of the fight: nothing targets them and shots pass them by. */
export const isPod = (s: Ship): boolean => s.kind === 'pod';
/** Unarmed-ish cargo ships a convoy is made of (ore haulers, transports): what escorts protect and bombers hunt. */
export const isHauler = (s: { kind: Ship['kind'] }): boolean => s.kind === 'freighter' || s.kind === 'transport';
/** Mid-jump (arriving or leaving): not in the fight yet / any more. */
export const jumping = (s: Ship): boolean => (s.jump ?? 0) > 0 || s.jout !== undefined;

/** Radius for "is it near this ship" checks: half-width for capitals, else the fighter radius. */
export const hitR = (s: Ship): number => SHIPS[s.kind].wid !== undefined ? SHIPS[s.kind].wid! / 2 : SHIPS[s.kind].r;

export function subPos(s: Ship, sub: { ox: number; oy: number }): [number, number] {
  const c = Math.cos(s.a), n = Math.sin(s.a);
  return [s.x + c * sub.ox - n * sub.oy, s.y + n * sub.ox + c * sub.oy];
}

export const subAlive = (sub: Subsystem): boolean => sub.hp > 0;

export function targetOf(w: World, id: number): Target | undefined {
  if (id < 0) return undefined;
  for (const s of w.ships) {
    if (s.dead) continue;
    if (s.id === id) return { id, x: s.x, y: s.y, vx: s.vx, vy: s.vy, team: s.team, r: hitR(s), ship: s };
    if (s.subs) for (const sub of s.subs) {
      if (sub.id === id && subAlive(sub)) {
        const [x, y] = subPos(s, sub);
        return { id, x, y, vx: s.vx, vy: s.vy, team: s.team, r: sub.r, ship: s, sub };
      }
    }
  }
  return undefined;
}

/** Hostile targets for cycling: ships nearest first, each capital followed by its live subsystems. */
/**
 * The closest thing to fight: fighters before capital ships (TARGETING.capital). When the last target was a part that just
 * died and its ship still flies, the closest live part of that ship.
 */
export function closestTarget(w: World, from: Ship): number | undefined {
  const near = (o: { x: number; y: number }) => Math.hypot(o.x - from.x, o.y - from.y);
  let best: number | undefined, bd = Infinity;
  const hurt = w.ships.find((s) => !s.dead && s.team !== from.team && s.subs?.some((x) => x.id === from.tgt && !subAlive(x)));
  if (hurt) {
    for (const x of hurt.subs!) { if (!subAlive(x)) continue; const [px, py] = subPos(hurt, x), d = near({ x: px, y: py }); if (d < bd) { bd = d; best = x.id; } }
    if (best !== undefined) return best;
  }
  for (const s of w.ships) {
    if (s.dead || s.team === from.team || isPod(s)) continue;
    const d = near(s) + (isCapital(s) ? TARGETING.capital : 0);
    if (d < bd) { bd = d; best = s.id; }
  }
  return best;
}

/**
 * The Target button: the closest enemy you haven't just stepped through (`seen`), so each press goes one further out and
 * never back and forth as ships move. Nearby fighters first, then capital ships and their parts, then the rest. With no
 * fighter near, on a capital ship it steps through her parts in order.
 */
export function nextTarget(w: World, from: Ship, seen: number[]): number | undefined {
  const d = (s: Ship) => Math.hypot(s.x - from.x, s.y - from.y), all = w.ships.filter((s) => !s.dead && s.team !== from.team && !isPod(s)).sort((a, b) => d(a) - d(b));
  const small = all.filter((s) => !isCapital(s)), near = small.filter((s) => d(s) < TARGETING.near).map((s) => s.id);
  const parts = all.filter(isCapital).flatMap((s) => [s.id, ...(s.subs ?? []).filter(subAlive).map((x) => x.id)]);
  const list = [...near, ...parts, ...small.filter((s) => d(s) >= TARGETING.near).map((s) => s.id)];
  const at = parts.indexOf(from.tgt);
  if (!near.length && at >= 0) return list[(at + 1) % list.length];
  return list.find((id) => id !== from.tgt && !seen.includes(id)) ?? list.find((id) => id !== from.tgt) ?? list[0];
}

export function hostileTargets(w: World, from: Ship): number[] {
  const ships = w.ships.filter((s) => s.team !== from.team && !s.dead && !isPod(s)).sort((a, b) => dist(a, from) - dist(b, from));
  const out: number[] = [];
  for (const s of ships) {
    out.push(s.id);
    if (s.subs) for (const sub of s.subs) if (subAlive(sub)) out.push(sub.id);
  }
  return out;
}

/**
 * The first live part of a capital that a bolt at (x, y) with velocity (vx, vy) will pass over within `secs`, if any:
 * the nearest one on its line, as seen from the ship (which may be moving).
 */
export function firstInLine(s: Ship, m: { x: number; y: number; vx: number; vy: number }, secs: number): Subsystem | undefined {
  const vx = m.vx - s.vx, vy = m.vy - s.vy, v = Math.hypot(vx, vy);
  if (!s.subs || v < 1) return undefined;
  const ux = vx / v, uy = vy / v;
  let best: Subsystem | undefined, near = v * secs;
  for (const sub of s.subs) {
    if (!subAlive(sub)) continue;
    const [sx, sy] = subPos(s, sub), dx = sx - m.x, dy = sy - m.y, along = dx * ux + dy * uy, off = dx * uy - dy * ux, r = sub.r + PART_PAD;
    if (Math.abs(off) >= r) continue;
    const half = Math.sqrt(r * r - off * off), at = Math.max(0, along - half); // where it reaches the part's edge
    if (along + half > 0 && at < near) { near = at; best = sub; }
  }
  return best;
}
/** A shot this close (m) to a part's edge still hits the part. */
export const PART_PAD = 4;

/** Ellipse value of a point against a capital hull: < 1 is inside. `pad` grows the ellipse. */
export function hullValue(s: Ship, x: number, y: number, pad = 0): number {
  const k = SHIPS[s.kind], a = k.len! / 2 + pad, b = k.wid! / 2 + pad;
  const dx = x - s.x, dy = y - s.y, c = Math.cos(s.a), n = Math.sin(s.a);
  const lx = dx * c + dy * n, ly = -dx * n + dy * c;
  return (lx * lx) / (a * a) + (ly * ly) / (b * b);
}
