import { describe, expect, it } from 'vitest';
import { commandForVelocity, fly, predictPath, turnToward } from '../src/sim/flight';
import { wrapA } from '../src/sim/math';
import { FLIGHT, SHIPS } from '../src/sim/tuning';
import type { Command, Ship } from '../src/sim/types';
import { createWorld, spawnShip } from '../src/sim/world';

const DT = 1 / 60;
const NO_GRAVITY = { x: 0, y: 0, r: 1, gm: 0, name: 'none' };
const speed = (s: Ship) => Math.hypot(s.vx, s.vy);

function ship(assist = true): Ship {
  const w = createWorld();
  const s = spawnShip(w, 'fighter', 0, 5000, 0, 0, 'test');
  s.assist = assist;
  return s;
}
function run(s: Ship, c: Command, seconds: number, planet = NO_GRAVITY) {
  for (let t = 0; t < seconds; t += DT) fly(s, c, planet, DT);
}

describe('flight assist', () => {
  it('accelerates to cruise speed and holds it', () => {
    const s = ship();
    run(s, { thrust: 1 }, 5);
    expect(speed(s)).toBeCloseTo(SHIPS.fighter.cruise, 0);
    run(s, { thrust: 1 }, 3);
    expect(speed(s)).toBeCloseTo(SHIPS.fighter.cruise, 0);
  });

  it('brakes to a stop at a steady rate when the stick is released', () => {
    const s = ship();
    run(s, { thrust: 1 }, 5);
    run(s, {}, 1);
    const after1 = speed(s);
    expect(after1).toBeLessThan(SHIPS.fighter.cruise - 150);
    run(s, {}, 3);
    expect(speed(s)).toBeLessThan(2);
  });

  it('stops within about 120 m from cruise (owner asked for half the old 237 m slide)', () => {
    const s = ship();
    run(s, { thrust: 1 }, 4);
    const x0 = s.x;
    run(s, {}, 3);
    expect(s.x - x0).toBeGreaterThan(90);
    expect(s.x - x0).toBeLessThan(125);
  });

  it('holds position against gravity', () => {
    const w = createWorld();
    const s = spawnShip(w, 'fighter', 0, 900, 0, 0, 'test');
    run(s, {}, 6, w.planet);
    expect(speed(s)).toBeLessThan(10);
    expect(Math.hypot(s.x - 900, s.y)).toBeLessThan(40);
  });

  it('kills sideways drift after a turn', () => {
    const s = ship();
    run(s, { thrust: 1 }, 4);
    s.a = Math.PI / 2; // nose now points 90 degrees off the velocity
    run(s, { thrust: 1 }, 3);
    expect(Math.abs(s.vx)).toBeLessThan(5);
    expect(s.vy).toBeCloseTo(SHIPS.fighter.cruise, 0);
  });
});

describe('Newtonian mode', () => {
  it('pure Newtonian (soften 0) coasts forever with no input', () => {
    const k = { ...FLIGHT.newtonian };
    FLIGHT.newtonian.slip = 0; FLIGHT.newtonian.drag = 0;
    const s = ship(false);
    run(s, { thrust: 1 }, 1);
    const v = speed(s);
    run(s, {}, 5);
    Object.assign(FLIGHT.newtonian, k);
    expect(speed(s)).toBeCloseTo(v, 6);
  });

  it('only stops at the structural limit', () => {
    const s = ship(false);
    run(s, { thrust: 1 }, 20);
    expect(speed(s)).toBeCloseTo(SHIPS.fighter.cruise * FLIGHT.structural, 0);
  });
});

describe('rotation', () => {
  it('has angular inertia: it ramps up instead of snapping', () => {
    const s = ship();
    fly(s, { turn: 1 }, NO_GRAVITY, DT);
    expect(s.va).toBeLessThan(SHIPS.fighter.maxTurn * 0.5);
    run(s, { turn: 1 }, 1);
    expect(s.va).toBeGreaterThan(SHIPS.fighter.maxTurn * 0.8);
  });

  it('turnToward settles on the heading without overshooting', () => {
    const s = ship();
    const goal = 2.5;
    let maxPast = 0;
    for (let t = 0; t < 3; t += DT) {
      fly(s, { turn: turnToward(s, goal) }, NO_GRAVITY, DT);
      maxPast = Math.max(maxPast, wrapA(s.a - goal));
    }
    expect(Math.abs(wrapA(s.a - goal))).toBeLessThan(0.01);
    expect(maxPast).toBeLessThan(0.05);
  });
});

describe('helpers', () => {
  it('commandForVelocity asks for a velocity the assist then reaches', () => {
    const s = ship();
    s.a = 0.7;
    const want = { x: -120, y: 90 };
    for (let t = 0; t < 4; t += DT) fly(s, commandForVelocity(s, want.x, want.y), NO_GRAVITY, DT);
    expect(s.vx).toBeCloseTo(want.x, 0);
    expect(s.vy).toBeCloseTo(want.y, 0);
  });

  it('predictPath does not change the real ship and matches flying it', () => {
    const s = ship(false);
    s.vx = 100;
    const before = JSON.stringify(s);
    const path = predictPath(s, { thrust: 1, turn: 0.3 }, NO_GRAVITY, 1);
    expect(JSON.stringify(s)).toBe(before);
    run(s, { thrust: 1, turn: 0.3 }, 1 - 1e-9, NO_GRAVITY);
    const end = path[path.length - 1];
    expect(Math.hypot(end.x - s.x, end.y - s.y)).toBeLessThan(1e-6);
  });
});

describe('dodge and agility', () => {
  it('a dodge along a fast flight path throws the ship to one side', async () => {
    const { step } = await import('../src/sim/step');
    const { SHIPS } = await import('../src/sim/tuning');
    const w = createWorld();
    w.planet.gm = 0;
    const v = SHIPS.fighter.cruise * 1.7;
    const s = spawnShip(w, 'fighter', 0, 5000, 0, 0, 'p');
    s.vx = v;
    step(w, { [s.id]: { dodge: 0, thrust: 1 } }, DT);
    expect(Math.abs(s.vy)).toBeGreaterThan(200);
    const first = Math.sign(s.vy);
    // the next straight-ahead dodge goes the other way
    s.vx = v; s.vy = 0; s.dcd = 0;
    step(w, { [s.id]: { dodge: 0, thrust: 1 } }, DT);
    expect(Math.sign(s.vy)).toBe(-first);
    // a stick leaning left picks the left side
    s.vx = v; s.vy = 0; s.dcd = 0;
    step(w, { [s.id]: { dodge: -0.3, thrust: 1 } }, DT);
    expect(s.vy).toBeLessThan(-200);
  });

  it('bursts sideways, then assist brings the ship back to the asked speed', async () => {
    const { step } = await import('../src/sim/step');
    const { DODGE } = await import('../src/sim/tuning');
    const w = createWorld();
    w.planet.gm = 0;
    const s = spawnShip(w, 'fighter', 0, 5000, 0, 0, 'p');
    step(w, { [s.id]: { dodge: Math.PI / 2 } }, DT);
    expect(s.vy).toBeGreaterThan(DODGE.speed * 0.8);
    expect(s.ab).toBeCloseTo(100 - DODGE.cost, 0);
    // cooldown: a second dodge right away does nothing
    const vy = s.vy;
    step(w, { [s.id]: { dodge: Math.PI / 2 } }, DT);
    expect(s.vy).toBeLessThanOrEqual(vy);
    for (let i = 0; i < 90; i++) step(w, { [s.id]: {} }, DT);
    expect(Math.hypot(s.vx, s.vy)).toBeLessThan(10);
    // it moved a useful distance sideways
    expect(s.y).toBeGreaterThan(80);
  });

  it('the player out-turns enemy raiders, so flanking works', () => {
    expect(SHIPS.fighter.maxTurn).toBeGreaterThan(SHIPS.raider.maxTurn * 1.3);
    expect(SHIPS.fighter.angAcc).toBeGreaterThan(SHIPS.raider.angAcc * 2);
  });
});

describe('assist off is a softened Newtonian', () => {
  const ship = () => { const s = spawnShip(createWorld(), 'fighter', 0, 0, 0, 0, 't'); s.assist = false; return s; };
  it('centring the stick brakes: slower than assist, but stopped within ~3 s from top speed', () => {
    const off = ship(), on = ship(); on.assist = true;
    for (const s of [off, on]) { run(s, { thrust: 1 }, 3); run(s, {}, 0.5); }
    expect(Math.hypot(off.vx, off.vy)).toBeGreaterThan(Math.hypot(on.vx, on.vy) + 100); // still gliding
    run(off, {}, 2.5);
    expect(Math.hypot(off.vx, off.vy)).toBeLessThan(25);
  });
  it('slides settle: after a hard turn the velocity swings round toward the nose, unlike pure Newtonian', () => {
    const k = { ...FLIGHT.newtonian };
    const angle = (pure: boolean) => {
      if (pure) { FLIGHT.newtonian.slip = 0; FLIGHT.newtonian.drag = 0; }
      const s = ship();
      run(s, { thrust: 1 }, 0.8);
      s.a = Math.PI / 2; s.va = 0;
      run(s, { thrust: 1 }, 0.8);
      Object.assign(FLIGHT.newtonian, k);
      return Math.atan2(s.vy, s.vx);
    };
    expect(angle(false)).toBeGreaterThan(angle(true) + 0.3);
  });
});

describe('boost', () => {
  it('held past empty, it stays off until it has refilled enough to relight (no on-off flicker)', () => {
    const s = ship(false);
    let edges = 0, was = false;
    for (let i = 0; i < 600; i++) {
      fly(s, { thrust: 1, ab: true }, NO_GRAVITY, DT);
      if (s.abOn && !was) edges++;
      was = s.abOn;
    }
    // one long burn, then a relight every time it has refilled to `relight` (a few seconds apart), not 12 a second
    const AB = FLIGHT.afterburner, cycle = (AB.relight - 1) / AB.regen + (AB.relight - 1) / AB.burn;
    expect(edges).toBeLessThanOrEqual(1 + Math.ceil(10 / cycle));
    expect(edges).toBeGreaterThan(1);
  });
});
