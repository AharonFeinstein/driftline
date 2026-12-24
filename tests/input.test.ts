import { beforeEach, describe, expect, it } from 'vitest';
import { buildCommand, touchSpeed } from '../src/input/command';
import { SHIPS } from '../src/sim/tuning';
import { keys, pad, ptr, touch } from '../src/input/devices';
import { fly, turnToward } from '../src/sim/flight';
import { createWorld, spawnShip } from '../src/sim/world';

const NO_GRAVITY = { x: 0, y: 0, r: 1, gm: 0, name: 'none' };
const SHIP_SCREEN: [number, number] = [400, 300];

function fighter(a: number) {
  return spawnShip(createWorld(), 'fighter', 0, 5000, 0, a, 'test');
}
/** Flies as a player does in the game (spawned ships get the AI pilots' assist controller). */
function pilot(a: number) { const s = fighter(a); s.assist = false; return s; }
function flyWithKeys(a: number, held: string[], seconds: number, mouse?: [number, number]) {
  const s = fighter(a);
  for (const k in keys) keys[k] = false;
  for (const k of held) keys[k] = true;
  ptr.on = !!mouse;
  if (mouse) { ptr.x = mouse[0]; ptr.y = mouse[1]; }
  for (let t = 0; t < seconds; t += 1 / 60) fly(s, buildCommand(s, SHIP_SCREEN, 'simple'), NO_GRAVITY, 1 / 60);
  return s;
}

describe('simple controls, a move key held (mouse aims, keys move relative to the ship)', () => {
  beforeEach(() => { pad.active = false; ptr.b = [false, false, false]; });

  it('W flies forward along the nose', () => {
    const s = flyWithKeys(0, ['KeyW'], 2, [800, 300]); // cursor right: nose stays right
    expect(s.vx).toBeGreaterThan(300);
    expect(Math.abs(s.vy)).toBeLessThan(10);
  });

  it('W follows the nose wherever the mouse points it', () => {
    const s = flyWithKeys(0, ['KeyW'], 3, [400, 0]); // cursor straight up
    expect(s.a).toBeCloseTo(-Math.PI / 2, 1);
    expect(s.vy).toBeLessThan(-300);
  });

  it('D strafes to the right of the nose', () => {
    const s = flyWithKeys(0, ['KeyD'], 2, [800, 300]); // nose right, so its right is screen-down
    expect(s.vy).toBeGreaterThan(200);
    expect(Math.abs(s.a)).toBeLessThan(0.05);
  });

  it('without a mouse A/D turn the ship and W thrusts', () => {
    const turned = flyWithKeys(0, ['KeyD'], 0.4);
    expect(turned.a).toBeGreaterThan(0.5);
    const s = flyWithKeys(0, ['KeyW'], 2);
    expect(s.vx).toBeGreaterThan(300);
  });

  it('diagonals are not faster than straight lines', () => {
    const straight = flyWithKeys(0, ['KeyW'], 4, [800, 300]);
    const diag = flyWithKeys(0, ['KeyD', 'KeyW'], 4, [800, 300]);
    expect(Math.hypot(diag.vx, diag.vy)).toBeLessThanOrEqual(Math.hypot(straight.vx, straight.vy) + 1);
  });

  it('boost works sideways too', () => {
    const plain = flyWithKeys(0, ['KeyD'], 3, [800, 300]);
    const boosted = flyWithKeys(0, ['KeyD', 'ShiftLeft'], 3, [800, 300]);
    expect(Math.hypot(boosted.vx, boosted.vy)).toBeGreaterThan(Math.hypot(plain.vx, plain.vy) * 1.4);
  });
});

describe('mouse flying: the cursor is the stick, the ship its centre', () => {
  beforeEach(() => { pad.active = touch.active = false; ptr.b = [false, false, false]; for (const k in keys) keys[k] = false; });
  /** the player's ship, flown with the cursor `dx, dy` px from it */
  const fly1 = (s: ReturnType<typeof pilot>, dx: number, dy: number, secs: number) => {
    ptr.on = true; ptr.x = SHIP_SCREEN[0] + dx; ptr.y = SHIP_SCREEN[1] + dy;
    for (let t = 0; t < secs; t += 1 / 60) fly(s, buildCommand(s, SHIP_SCREEN, 'simple'), NO_GRAVITY, 1 / 60);
    return s;
  };

  it('flies toward the cursor with no key held, faster the further away it is', () => {
    const far = fly1(pilot(0), 0, 300, 3), mid = fly1(pilot(0), 0, 140, 3);
    expect(Math.sin(far.a)).toBeGreaterThan(0.99);
    expect(far.vy).toBeGreaterThan(SHIPS.fighter.cruise);
    expect(Math.abs(far.vx)).toBeLessThan(10);
    expect(mid.vy).toBeGreaterThan(100);
    expect(mid.vy).toBeLessThan(far.vy * 0.6);
  });

  it('brings the ship to a stop, still turning, with the cursor close; lying on the ship it holds the heading', () => {
    const s = fly1(pilot(0), 300, 0, 3);
    fly1(s, 0, 40, 2);
    expect(Math.hypot(s.vx, s.vy)).toBeLessThan(15);
    expect(Math.sin(s.a)).toBeGreaterThan(0.99);
    const a = s.a;
    fly1(s, -5, 0, 1);
    expect(s.a).toBeCloseTo(a, 1);
    keys.KeyD = true; // strafing with the cursor on the ship must not spin it
    fly1(s, -5, 0, 1);
    expect(s.a).toBeCloseTo(a, 1);
  });

  it('a held move key takes over: S backs away from what the mouse aims at, A and D slide', () => {
    keys.KeyS = true;
    const back = fly1(pilot(0), 300, 0, 2);
    expect(back.vx).toBeLessThan(-200);
    expect(Math.abs(back.a)).toBeLessThan(0.05);
    keys.KeyS = false; keys.KeyA = true;
    const side = fly1(pilot(0), 300, 0, 2);
    expect(side.vy).toBeLessThan(-200);
    expect(Math.abs(side.vx)).toBeLessThan(10);
  });

  it('boost goes flat out however near the cursor is', () => {
    keys.ShiftLeft = true;
    expect(fly1(pilot(0), 80, 0, 2).vx).toBeGreaterThan(700);
  });

  it('a mouse left lying there does not fly the ship while a controller or touch screen is in use', () => {
    pad.active = true;
    expect(Math.hypot(...((s) => [s.vx, s.vy] as const)(fly1(pilot(0), 300, 0, 2)))).toBe(0);
    pad.active = false; touch.active = true; touch.mx = touch.my = 0;
    expect(Math.hypot(...((s) => [s.vx, s.vy] as const)(fly1(pilot(0), 300, 0, 2)))).toBe(0);
    touch.active = false;
  });
});

describe('touch: move stick + Guns / Missile buttons', () => {
  const reset = () => { touch.active = false; touch.mx = touch.my = 0; pad.active = false; ptr.on = false; for (const k in keys) keys[k] = false; };
  beforeEach(reset);

  it('the stick moves the ship that way on screen and turns it to face that way', () => {
    const s = fighter(Math.PI); // facing left
    touch.active = true; touch.mx = 0; touch.my = 1; // drag down
    for (let t = 0; t < 1.5; t += 1 / 60) fly(s, buildCommand(s, SHIP_SCREEN, 'simple'), NO_GRAVITY, 1 / 60);
    expect(s.vy).toBeGreaterThan(150);
    expect(Math.abs(s.vx)).toBeLessThan(40);
    expect(Math.cos(s.a - Math.PI / 2)).toBeGreaterThan(0.9); // nose now points down the screen
    reset();
  });

  it('a short push turns the nose with almost no speed; a full push still reaches cruise', () => {
    const short = pilot(0); // facing right
    touch.active = true; touch.mx = 0; touch.my = 0.15; // ~19 px down
    for (let t = 0; t < 1.5; t += 1 / 60) fly(short, buildCommand(short, SHIP_SCREEN, 'simple'), NO_GRAVITY, 1 / 60);
    expect(Math.cos(short.a - Math.PI / 2)).toBeGreaterThan(0.9); // turned to point down
    expect(Math.hypot(short.vx, short.vy)).toBeLessThan(15);
    const full = pilot(0);
    touch.mx = 1; touch.my = 0;
    for (let t = 0; t < 4; t += 1 / 60) fly(full, buildCommand(full, SHIP_SCREEN, 'simple'), NO_GRAVITY, 1 / 60);
    expect(full.vx).toBeGreaterThan(SHIPS.fighter.cruise * 0.9);
    expect(touchSpeed(0.5)).toBeLessThan(0.4); // about in step with the push, a little gentler
    reset();
  });

  it('the phone stick is a throttle: a steady push holds a steady speed, and a turn sheds the old momentum', () => {
    const s = pilot(0);
    touch.active = true;
    const go = (mx: number, my: number, secs: number) => { touch.mx = mx; touch.my = my; for (let t = 0; t < secs; t += 1 / 60) fly(s, buildCommand(s, SHIP_SCREEN, 'simple'), NO_GRAVITY, 1 / 60); };
    go(0.6, 0, 1); const v1 = s.vx; go(0.6, 0, 3);
    expect(v1).toBeGreaterThan(150);
    expect(Math.abs(s.vx - v1)).toBeLessThan(20);
    go(1, 0, 3); expect(s.vx).toBeGreaterThan(500);
    go(0, 0.5, 1.5); // a gentle push down: it used to keep flying right at full speed
    expect(Math.abs(s.vx)).toBeLessThan(60);
    expect(s.vy).toBeGreaterThan(100);
    reset();
  });

  it('the nose follows the stick and comes round faster than with keys (phone handling)', () => {
    const turned = (agile: boolean) => {
      const s = fighter(0);
      touch.active = agile; touch.mx = -1; touch.my = 0; // stick hard left: about-face
      let t = 0;
      for (; t < 3 && Math.cos(s.a) > -0.98; t += 1 / 60) {
        const c = agile ? buildCommand(s, SHIP_SCREEN, 'simple') : { turn: turnToward(s, Math.PI) }; // vs mouse-style aim
        fly(s, c, NO_GRAVITY, 1 / 60);
      }
      reset();
      return t;
    };
    const phone = turned(true), plain = turned(false);
    expect(phone).toBeLessThan(0.5);
    expect(phone).toBeLessThan(plain * 0.7);
  });
});
