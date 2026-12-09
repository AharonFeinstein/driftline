import { describe, expect, it } from 'vitest';
import { autopilot, orderAt, type Order } from '../src/input/autopilot';
import { handFlying } from '../src/input/command';
import { keys } from '../src/input/devices';
import { think } from '../src/ai/pilot';
import { STEP, step } from '../src/sim/step';
import type { Ship, World } from '../src/sim/types';
import { createWorld, spawnShip } from '../src/sim/world';

function setup(): { w: World; p: Ship } {
  const w = createWorld(3);
  w.planet.gm = 0; w.planet.x = 1e7;
  const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'Kestrel');
  return { w, p };
}

/** Fly the player on an order for `secs`; AI ships think for themselves. Returns the order at the end. */
function fly(w: World, p: Ship, o: Order, secs: number, each?: () => void): Order {
  for (let t = 0; t < secs; t += STEP) {
    const r = autopilot(w, p, o);
    o = r.order;
    const cmds: Record<number, ReturnType<typeof think>> = { [p.id]: r.cmd };
    for (const s of w.ships) if (s.ai) cmds[s.id] = think(w, s, undefined, STEP);
    step(w, cmds, STEP);
    each?.();
  }
  return o;
}

describe('click-to-command autopilot', () => {
  it('flies to a spot, then holds the area', () => {
    const { w, p } = setup();
    let o = fly(w, p, { k: 'move', x: 2500, y: 900 }, 14);
    expect(o.k).toBe('hold');
    let far = 0;
    o = fly(w, p, o, 12, () => { far = Math.max(far, Math.hypot(p.x - 2500, p.y - 900)); });
    expect(far).toBeLessThan(900);
  });

  it('hunts down an enemy fighter it was sent at, then holds', () => {
    const { w, p } = setup();
    const r = spawnShip(w, 'raider', 1, 1600, 300, Math.PI, 'Drone');
    const o = fly(w, p, { k: 'attack', id: r.id }, 30);
    expect(w.ships.includes(r)).toBe(false); // destroyed
    expect(o.k).toBe('hold');
  });

  it('makes attack runs on a capital ship part', () => {
    const { w, p } = setup();
    p.hull = 1e6;
    const d = spawnShip(w, 'destroyer', 1, 3500, 0, 0, 'Hulk');
    const part = d.subs!.find((s) => s.kind === 'turret')!;
    fly(w, p, { k: 'attack', id: part.id }, 40);
    expect(part.hp).toBeLessThan(part.max * 0.7);
  });

  it('escorts a friendly ship and keeps up with it', () => {
    const { w, p } = setup();
    const f = spawnShip(w, 'freighter', 0, 800, 600, 0, 'Hauler');
    f.ai = true; f.route = [[9000, 600]]; f.wp = 0; f.routeSpeed = 70;
    let far = 0;
    fly(w, p, { k: 'escort', id: f.id }, 30, () => { if (w.t > 10) far = Math.max(far, Math.hypot(p.x - f.x, p.y - f.y)); });
    expect(far).toBeLessThan(1000);
  });

  it('reads a click: enemy -> attack, friendly -> escort, empty space -> move', () => {
    const { w, p } = setup();
    const e = spawnShip(w, 'raider', 1, 1000, 0, 0, 'Raider');
    const f = spawnShip(w, 'freighter', 0, -1500, 0, 0, 'Hauler');
    expect(orderAt(w, p, 1010, 5, 60)).toEqual({ k: 'attack', id: e.id });
    expect(orderAt(w, p, -1500, 20, 60)).toEqual({ k: 'escort', id: f.id });
    expect(orderAt(w, p, 400, 2000, 60)).toEqual({ k: 'move', x: 400, y: 2000 });
  });

  it('hand flying cancels an order', () => {
    expect(handFlying()).toBe(false);
    keys.KeyW = true;
    expect(handFlying()).toBe(true);
    keys.KeyW = false;
  });
});
