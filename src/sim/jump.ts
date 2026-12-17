// Jumps: capital ships (and anything else) arriving through a rift or leaving through one. A ship mid-jump is
// moved here instead of flying, can't be hurt (capital.ts hurt) and doesn't fight (step.ts skips it).
import { SHIPS, JUMP } from './tuning';
import type { Ship, SimEvent } from './types';

/** Start a jump in: the ship arrives at its current spot, facing its current heading, JUMP.time from now. */
export function jumpIn(s: Ship, ev: SimEvent[]): void {
  s.jt = [s.x, s.y];
  s.jump = JUMP.time;
  place(s, 1);
  ev.push({ t: 'jump', phase: 'open', x: s.jt[0], y: s.jt[1], a: s.a, id: s.id, kind: s.kind, r: SHIPS[s.kind].r });
}

/** Start a jump out along the ship's heading; it's gone (with an `arrive` event) JUMP.outTime later. */
export function jumpOut(s: Ship, ev: SimEvent[]): void {
  if (s.jout !== undefined || s.dead) return;
  s.jt = [s.x, s.y];
  s.jout = 0;
  ev.push({ t: 'jump', phase: 'out', x: s.x, y: s.y, a: s.a, id: s.id, kind: s.kind, r: SHIPS[s.kind].r });
}

/** Arriving: `r` = share of the jump still to go (1 -> 0). The ship brakes hard onto its spot (cubic). */
function place(s: Ship, r: number): void {
  const c = Math.cos(s.a), n = Math.sin(s.a), back = JUMP.dist * r ** 3, sp = (3 * JUMP.dist * r * r) / JUMP.time + JUMP.arriveSpeed;
  s.x = s.jt![0] - c * back;
  s.y = s.jt![1] - n * back;
  s.vx = c * sp;
  s.vy = n * sp;
  s.va = 0;
}

/** Move a jumping ship. Returns true while it's mid-jump (the rest of its step is skipped). */
export function runJump(s: Ship, dt: number, ev: SimEvent[]): boolean {
  if ((s.jump ?? 0) > 0) {
    s.jump = Math.max(0, s.jump! - dt);
    place(s, s.jump / JUMP.time);
    if (s.jump === 0) {
      delete s.jump;
      delete s.jt;
      ev.push({ t: 'jump', phase: 'in', x: s.x, y: s.y, a: s.a, id: s.id, kind: s.kind, r: SHIPS[s.kind].r });
    }
    return true;
  }
  if (s.jout !== undefined) {
    s.jout += dt;
    const f = Math.min(1, s.jout / JUMP.outTime), c = Math.cos(s.a), n = Math.sin(s.a), fwd = JUMP.dist * f ** 3;
    const sp = (3 * JUMP.dist * f * f) / JUMP.outTime;
    s.x = s.jt![0] + c * fwd;
    s.y = s.jt![1] + n * fwd;
    s.vx = c * sp;
    s.vy = n * sp;
    if (f >= 1) {
      s.dead = true;
      ev.push({ t: 'arrive', x: s.x, y: s.y, id: s.id, name: s.name, group: s.group });
    }
    return true;
  }
  return false;
}
