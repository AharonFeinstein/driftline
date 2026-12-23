import { describe, expect, it } from 'vitest';
import { newGame, player, tickGame, type Game } from '../src/game/campaign';
import { STEP, step } from '../src/sim/step';
import { subPos, targetOf } from '../src/sim/targets';
import { BAY, BEAM, SHIELDGEN, SHIPS, SUB_BLEED } from '../src/sim/tuning';
import type { Command, Ship, SimEvent, World } from '../src/sim/types';
import { createWorld, spawnShip } from '../src/sim/world';

function arena(): World {
  const w = createWorld();
  w.planet.gm = 0;
  w.planet.x = 1e6; // planet far away
  return w;
}
const destroyer = (w: World, x = 0, y = 0, a = 0) => spawnShip(w, 'destroyer', 1, x, y, a, 'Cinderfall');
const part = (s: Ship, kind: string) => s.subs!.find((x) => x.kind === kind)!;
function run(w: World, seconds: number, cmds: (w: World) => Record<number, Command> = () => ({})): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let t = 0; t < seconds; t += STEP) ev.push(...step(w, cmds(w), STEP));
  return ev;
}
/** Fire one bolt from just outside the hull straight at a point. */
function shootAt(w: World, x: number, y: number, dmg = 10) {
  w.shots.push({ k: 'b', x: x - 40, y, vx: 900, vy: 0, team: 0, o: 999, dmg, life: 1, tg: -1 });
}

describe('capital ships', () => {
  it('spawn with their subsystems, each a valid target', () => {
    const w = arena(), d = destroyer(w);
    expect(d.subs!.map((x) => x.kind).sort()).toEqual(['beam', 'engine', 'shieldgen', 'turret', 'turret', 'turret', 'turret']);
    for (const sub of d.subs!) expect(targetOf(w, sub.id)?.sub?.id).toBe(sub.id);
  });

  it('a hit on a subsystem damages it, and some of it the hull behind (one hit reported)', () => {
    const w = arena(), d = destroyer(w);
    for (const s of d.subs!) if (s.kind === 'turret') s.cd = 99; // keep turrets quiet
    d.shield = 0; d.hitT = 0; // (the knock-on goes through the shield like any hit: see the shield tests)
    const beam = part(d, 'beam'), [bx, by] = subPos(d, beam);
    shootAt(w, bx, by, 50);
    const ev = run(w, 0.2);
    expect(beam.hp).toBe(beam.max - 50);
    expect(d.hull).toBeCloseTo(SHIPS.destroyer.hull - 50 * SUB_BLEED);
    expect(ev.filter((e) => e.t === 'hit' && e.id === d.id).length).toBe(1);
  });

  it('its shield stops the first hits, lets more through as it drains, and collapses with the generator', () => {
    const w = arena(), d = destroyer(w), max = SHIPS.destroyer.shield;
    for (const s of d.subs!) if (s.kind === 'turret') s.cd = 99;
    // a spot on the hull with no subsystem under it: a full shield stops all of it (and drains by it)
    shootAt(w, -330, 0, 100);
    run(w, 0.2);
    expect(d.hull).toBeCloseTo(SHIPS.destroyer.hull, 5);
    expect(d.shield).toBeCloseTo(max - 100, 5);
    // at a quarter strength it stops only half (0.25 ** 0.5)
    d.shield = max / 4;
    let before = d.hull;
    shootAt(w, -330, 0, 100);
    run(w, 0.2);
    expect(before - d.hull).toBeCloseTo(100 * (1 - Math.sqrt(0.25)), 5);
    // generator down: the shield collapses within a few seconds and never recharges; everything gets through
    d.shield = max;
    part(d, 'shieldgen').hp = 0;
    run(w, 4);
    expect(d.shield).toBe(0);
    before = d.hull;
    shootAt(w, -330, 0, 100);
    run(w, 0.2);
    expect(before - d.hull).toBeCloseTo(100, 5);
  });

  it('its shield recharges while the generator stands and nobody is shooting', () => {
    const w = arena(), d = destroyer(w);
    for (const s of d.subs!) if (s.kind === 'turret') s.cd = 99;
    d.shield = 100; d.hitT = 0;
    run(w, SHIELDGEN.delay + 2);
    expect(d.shield).toBeGreaterThan(100 + SHIELDGEN.regen);
  });

  it('with its engines destroyed it cannot move or turn', () => {
    const w = arena(), d = destroyer(w);
    part(d, 'engine').hp = 0;
    run(w, 5, () => ({ [d.id]: { thrust: 1, turn: 1 } }));
    expect(Math.hypot(d.x, d.y)).toBeLessThan(1);
    expect(d.a).toBeCloseTo(0, 5);
  });

  it('turrets shoot fighters in range', () => {
    const w = arena(), d = destroyer(w);
    const f = spawnShip(w, 'raider', 0, 0, -500, 0, 'target');
    const ev = run(w, 4);
    expect(ev.some((e) => e.t === 'fire' && e.id === d.id)).toBe(true);
    expect(f.hull + f.shield).toBeLessThan(SHIPS.raider.hull + SHIPS.raider.shield);
  });

  it('the beam warns, then fires and cuts a hauler in its line', () => {
    const w = arena(), d = destroyer(w);
    for (const s of d.subs!) if (s.kind === 'turret') s.hp = 0;
    const h = spawnShip(w, 'freighter', 0, 1700, 0, 0, 'Hauler');
    part(d, 'beam').cd = 0;
    const ev = run(w, BEAM.charge + BEAM.fire + 0.2);
    const phases = ev.filter((e) => e.t === 'beam').map((e) => (e as { phase: string }).phase);
    expect(phases).toEqual(['charge', 'fire']);
    expect(SHIPS.freighter.hull - h.hull).toBeGreaterThan(BEAM.dps * BEAM.fire * 0.8);
  });

  it('fighters fly straight over a capital hull', () => {
    const w = arena(), d = destroyer(w);
    for (const s of d.subs!) s.hp = 0;
    const f = spawnShip(w, 'fighter', 0, 0, -600, Math.PI / 2, 'p');
    f.vy = 350;
    const ev = run(w, 4, () => ({ [f.id]: { thrust: 1 } }));
    expect(f.y).toBeGreaterThan(600);
    expect(ev.some((e) => e.t === 'bump')).toBe(false);
  });

  it('a fighter flies onto the carrier runway from the stern, lands and is repaired', () => {
    const w = arena();
    const c = spawnShip(w, 'carrier', 0, 0, 0, 0, 'Halcyon');
    const A = SHIPS.carrier.len! / 2;
    const f = spawnShip(w, 'fighter', 0, -A - 300, 0, 0, 'p');
    f.hull = 40;
    f.mis = 0;
    // fly in along the centre line, then let go of the stick: the retro thrusters stop us on the deck
    run(w, 2, () => ({ [f.id]: { thrust: 1 }, [c.id]: {} }));
    const ev = run(w, 6, () => ({ [f.id]: {}, [c.id]: {} }));
    expect(f.x).toBeGreaterThan(-A);
    expect(f.deck).toBe(c.id);
    expect(ev.some((e) => e.t === 'bay' && e.id === f.id)).toBe(true);
    expect(f.hull).toBeGreaterThan(110);
    expect(f.mis).toBeGreaterThanOrEqual(2);
  });

  it('landing again within 10 s of the last repair is flagged, so the deck crew does not repeat itself', () => {
    const w = arena();
    const c = spawnShip(w, 'carrier', 0, 0, 0, 0, 'Halcyon');
    const f = spawnShip(w, 'fighter', 0, 0, 0, 0, 'p');
    const go = (x: number, secs: number) => {
      f.x = x; f.y = 0; f.vx = f.vy = 0;
      return run(w, secs, () => ({ [f.id]: {}, [c.id]: {} })).filter((e) => e.t === 'bay');
    };
    expect(go(0, 12)).toEqual([{ t: 'bay', id: f.id }]);
    expect(go(-3000, 5)).toEqual([]);
    expect(go(0, 1)).toEqual([{ t: 'bay', id: f.id, again: true }]);
    expect(go(-3000, 10.5)).toEqual([]);
    expect(go(0, 1)).toEqual([{ t: 'bay', id: f.id }]);
  });

  it('a fighter crossing the carrier from the side passes over it, on the deck only over the runway', () => {
    const w = arena();
    const c = spawnShip(w, 'carrier', 0, 0, 0, 0, 'Halcyon');
    const B = SHIPS.carrier.wid! / 2;
    const side = spawnShip(w, 'fighter', 0, 0, -B - 200, Math.PI / 2, 'side');
    side.vy = 200;
    let wasOn = false;
    for (let t = 0; t < 4; t += STEP) {
      step(w, { [side.id]: { thrust: 1 }, [c.id]: {} }, STEP);
      if (side.deck === c.id) { wasOn = true; expect(Math.abs(side.y)).toBeLessThanOrEqual(BAY.halfW); }
    }
    expect(wasOn).toBe(true);
    expect(side.y).toBeGreaterThan(B);
    expect(side.deck).toBeUndefined();
  });

  it('an enemy fighter flies over the runway but cannot use it', () => {
    const w = arena();
    const c = spawnShip(w, 'carrier', 0, 0, 0, 0, 'Halcyon');
    const A = SHIPS.carrier.len! / 2;
    const e = spawnShip(w, 'raider', 1, -A - 300, 0, 0, 'e');
    e.vx = 250;
    for (let t = 0; t < 2; t += STEP) {
      step(w, { [e.id]: { thrust: 1 }, [c.id]: {} }, STEP);
      expect(e.deck).toBeUndefined();
    }
  });
});

describe('mission: Ore Lane', () => {
  const runGame = (g: Game, seconds: number, cmd: Command = {}) => {
    for (let t = 0; t < seconds && !g.over; t += STEP) tickGame(g, cmd, STEP);
  };

  it('sets up the carrier, convoy, wing and destroyer', () => {
    const g = newGame('mission', 11);
    const names = g.world.ships.map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(['Halcyon', 'Kestrel', 'Lark', 'Vane', 'Hauler Tamsin', 'Hauler Brack', 'Hauler Oriel', 'Cinderfall']));
    expect(player(g)?.name).toBe('Kestrel');
    expect(g.mission!.status).toBe('active');
  });

  it('knocking out the beam completes the secondary objective', () => {
    const g = newGame('mission', 11);
    const d = g.world.ships.find((s) => s.name === 'Cinderfall')!;
    part(d, 'beam').hp = 0;
    runGame(g, 0.1);
    expect(g.mission!.objectives.beam).toBe('done');
  });

  it('the haulers make the jump when nothing stops them', () => {
    const g = newGame('mission', 11);
    g.world.ships = g.world.ships.filter((s) => s.team === 0); // no destroyer
    g.mission!.fired = g.mission!.fired.map(() => true); // no enemy waves
    g.mission!.fired[g.mission!.fired.length - 1] = false; // keep the win trigger
    runGame(g, 160);
    expect(g.mission!.arrived.convoy).toBe(3);
    expect(g.mission!.status).toBe('won');
  });

  it('plays out to an ending on its own and is deterministic', () => {
    const a = newGame('mission', 21), b = newGame('mission', 21);
    runGame(a, 240);
    runGame(b, 240);
    expect(a.over).toBe(true);
    expect(['won', 'lost']).toContain(a.mission!.status);
    expect(JSON.stringify(a.world)).toBe(JSON.stringify(b.world));
  });

  it('wing "disable" order sends wingmen at the destroyer engines', () => {
    const g = newGame('mission', 11);
    const d = g.world.ships.find((s) => s.name === 'Cinderfall')!;
    runGame(g, 0.1, { order: 'disable' });
    runGame(g, 0.1);
    const wing = g.world.ships.filter((s) => s.kind === 'wing');
    for (const s of wing) expect(s.tgt).toBe(part(d, 'engine').id);
  });
});

describe('AI pilots steer clear', () => {
  it('ships fly over the planet: no collision, no damage', async () => {
    const w = createWorld();
    const a = spawnShip(w, 'raider', 1, -900, 0, 0, 'over');
    a.ai = false; a.vx = 400;
    const ev: SimEvent[] = [];
    for (let t = 0; t < 5; t += STEP) ev.push(...step(w, { [a.id]: { thrust: 1 } }, STEP));
    expect(a.x).toBeGreaterThan(300); // crossed the disc
    expect(a.hull).toBe(SHIPS.raider.hull);
    expect(ev.filter((e) => e.t === 'bump')).toEqual([]);
  });

  it('a fighter heading into a capital hull turns away before hitting it', async () => {
    const { think } = await import('../src/ai/pilot');
    const w = arena();
    const d = destroyer(w, 0, 0, Math.PI / 2);
    for (const s of d.subs!) s.hp = 0;
    const a = spawnShip(w, 'raider', 1, -900, 0, 0, 'chaser');
    spawnShip(w, 'fighter', 0, 900, 0, 0, 'prey').ai = false;
    a.vx = 300;
    const ev: SimEvent[] = [];
    for (let t = 0; t < 6; t += STEP) ev.push(...step(w, { [a.id]: think(w, a, undefined, STEP) }, STEP));
    expect(ev.filter((e) => e.t === 'bump' && e.id === a.id && e.v > 60)).toEqual([]);
  });
});

describe('the carrier', () => {
  it('follows the convoy but stays out of the destroyer\'s beam range', () => {
    const g = newGame('mission', 3);
    const c = g.world.ships.find((s) => s.name === 'Halcyon')!;
    const d = g.world.ships.find((s) => s.name === 'Cinderfall')!;
    const x0 = c.x, y0 = c.y;
    let closest = Infinity, maxLag = 0;
    for (let t = 0; t < 100 && !g.over; t += STEP) {
      const p = player(g); if (p) p.hull = 120;
      tickGame(g, {}, STEP);
      closest = Math.min(closest, Math.hypot(c.x - d.x, c.y - d.y) - SHIPS.carrier.len! / 2);
      const convoy = g.world.ships.filter((s) => s.group === 'convoy');
      if (convoy.length && t > 30) maxLag = Math.max(maxLag, Math.min(...convoy.map((s) => Math.hypot(s.x - c.x, s.y - c.y))));
    }
    expect(Math.hypot(c.x - x0, c.y - y0)).toBeGreaterThan(1500); // it came along
    expect(closest).toBeGreaterThan(BEAM.range); // never inside beam reach
    expect(c.hull).toBeGreaterThan(SHIPS.carrier.hull * 0.97); // the beam never touched it (a stray bolt from the fighters over it may)
    expect(maxLag).toBeLessThan(5800); // hangs back past the destroyer, but isn't left behind
  });
});

describe('hitting subsystems you have not targeted', () => {
  const sideShot = (w: World, x: number, y: number, dmg = 30, tg = -1) =>
    w.shots.push({ k: 'b', x, y, vx: 0, vy: 950, team: 0, o: 999, dmg, life: 2, tg });

  it('a bolt aimed at the shield generator crosses the hull to strike it in the middle', () => {
    const w = arena(), d = destroyer(w);
    for (const s of d.subs!) if (s.kind === 'turret') s.cd = 99;
    const gen = part(d, 'shieldgen'), [gx] = subPos(d, gen);
    d.shield = 0; d.hitT = 0;
    sideShot(w, gx, -SHIPS.destroyer.wid! / 2 - 30, 30, gen.id); // from just off the port side, straight across
    run(w, 0.4);
    expect(gen.hp).toBe(gen.max - 30);
    expect(d.hull).toBeCloseTo(SHIPS.destroyer.hull - 30 * SUB_BLEED); // only the knock-on
  });

  it('the same bolt fired without aiming at a part hits the plating near the edge instead', () => {
    const w = arena(), d = destroyer(w);
    for (const s of d.subs!) if (s.kind === 'turret') s.cd = 99;
    const gen = part(d, 'shieldgen'), [gx] = subPos(d, gen);
    d.shield = 0; d.hitT = 0;
    sideShot(w, gx, -SHIPS.destroyer.wid! / 2 - 30);
    run(w, 0.4);
    expect(gen.hp).toBe(gen.max);
    expect(SHIPS.destroyer.hull - d.hull).toBeCloseTo(30, 5);
  });

  /** A pilot hangs still at `deg` off the bow, `dist` m from the shield generator, and fires at it for a second. What was hit? */
  const shoot = (deg: number, dist: number, ai = false, aside = 0) => {
    const w = arena(), d = destroyer(w), a = (deg * Math.PI) / 180;
    d.ai = false;
    for (const x of d.subs!) x.cd = 1e6;
    const [gx, gy] = subPos(d, part(d, 'shieldgen'));
    const p = spawnShip(w, 'fighter', 0, gx + Math.cos(a) * dist + aside, gy + Math.sin(a) * dist, a + Math.PI, 'P');
    p.ai = ai;
    p.tgt = d.id;
    const { x, y } = p;
    for (let i = 0; i < 130; i++) {
      Object.assign(p, { x, y, vx: 0, vy: 0, a: a + Math.PI, va: 0, wep: 100 });
      step(w, { [p.id]: { fire: i < 60, tgt: d.id } }, 1 / 60);
    }
    return d.subs!.filter((s) => s.hp < s.max).map((s) => s.kind);
  };

  it("a pilot's bolts fly on over the deck to the first part in line, however far, without targeting it", () => {
    for (const [deg, dist] of [[60, 700], [90, 700], [135, 600], [0, 300], [180, 400]]) expect(shoot(deg, dist), `${deg} deg, ${dist} m`).toEqual(['shieldgen']);
    expect(shoot(0, 700)).toEqual(['beam']); // from ahead the beam cannon is in the way
    expect(shoot(180, 750)).toEqual(['engine']);
    expect(shoot(90, 1100)).toEqual([]); // out of range
  });

  it('with no part in line they still strike the plating, and AI pilots gain nothing', () => {
    expect(shoot(90, 500, false, 110)).toEqual([]);
    expect(shoot(90, 500, true)).toEqual([]);
  });

  it('a bolt with no part in its path hits the plating after crossing a little of the deck', () => {
    const w = arena(), d = destroyer(w);
    for (const s of d.subs!) if (s.kind === 'turret') s.cd = 99;
    d.shield = 0; d.hitT = 0;
    sideShot(w, -230, -SHIPS.destroyer.wid! / 2 - 30, 100);
    run(w, 0.4);
    expect(SHIPS.destroyer.hull - d.hull).toBeCloseTo(100, 5);
    expect(w.shots.length).toBe(0);
  });

  it('an untargeted missile homing on the ship bursts on a part it flies over', () => {
    const w = arena(), d = destroyer(w);
    for (const s of d.subs!) if (s.kind === 'turret') s.cd = 99;
    const t = d.subs!.find((x) => x.kind === 'turret' && x.oy < 0)!, [tx] = subPos(d, t);
    w.shots.push({ k: 'm', x: tx, y: -SHIPS.destroyer.wid! / 2 - 40, vx: 0, vy: 640, team: 0, o: 999, dmg: 55, life: 2, tg: d.id });
    run(w, 0.4);
    expect(t.hp).toBe(t.max - 55);
  });
});

describe('the destroyer manoeuvres', () => {
  it('moves to fight the convoy, never touches the planet, and stays on its leash', () => {
    const g = newGame('mission', 2);
    const d = g.world.ships.find((s) => s.name === 'Cinderfall')!;
    const x0 = d.x, y0 = d.y;
    let moved = 0, bumps = 0, far = 0;
    for (let t = 0; t < 120 && !g.over; t += STEP) {
      const p = player(g); if (p) p.hull = 120;
      for (const e of tickGame(g, {}, STEP)) if (e.t === 'bump' && e.id === d.id) bumps++;
      moved = Math.max(moved, Math.hypot(d.x - x0, d.y - y0));
      far = Math.max(far, Math.hypot(d.x - x0, d.y - y0));
    }
    expect(moved).toBeGreaterThan(600);
    expect(bumps).toBe(0);
    expect(far).toBeLessThan(2100); // WARSHIP.leash + some drift
  });
});
