import { makeSubs } from './capital';
import { dist } from './math';
import { ACE, PACE, SHIPS } from './tuning';
import type { Ship, ShipKind, Team, World } from './types';

export function createWorld(seed = 982451653): World {
  return { t: 0, seed, nid: 1, ships: [], shots: [], planet: { x: 0, y: 0, r: 300, gm: 2.2e7 * PACE, name: 'Thessaly' } };
}

export function spawnShip(w: World, kind: ShipKind, team: Team, x: number, y: number, a: number, name: string): Ship {
  const k = SHIPS[kind];
  const s: Ship = {
    id: w.nid++, kind, team, name, x, y, vx: 0, vy: 0, a, va: 0,
    hull: k.hull, shield: k.shield, wep: 100, ab: 100, cd: 0, mcd: 0, cmcd: 0, gi: 0, dcd: 0,
    mis: k.mis, cms: k.cms, lock: 0, tgt: -1, ets: [4, 4, 4], assist: true, hitT: 9,
    tf: 0, ts: 0, abOn: false, ai: team === 1, mode: 'auto', ev: 0, evA: 0, jit: 0, slot: 0,
  };
  const subs = makeSubs(w, k.subs, a);
  if (subs) s.subs = subs;
  w.ships.push(s);
  return s;
}

export const byId = (w: World, id: number): Ship | undefined => w.ships.find((s) => s.id === id && !s.dead);

export function nearestHostile(w: World, s: Ship): Ship | undefined {
  let best: Ship | undefined, bd = Infinity;
  for (const o of w.ships) {
    if (o.team === s.team || o.dead || o.kind === 'pod') continue;
    const d = dist(o, s);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

/** Hull a ship starts with (an ace is tougher than its class). */
export const maxHull = (s: Ship): number => SHIPS[s.kind].hull * (s.ace ? ACE.hullMult : 1) * (s.hm ?? 1);
/** Turn a freshly spawned enemy into a named ace. */
export function makeAce(s: Ship): void {
  s.ace = true;
  s.hull = maxHull(s);
}
