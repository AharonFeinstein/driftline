import { beforeEach, describe, expect, it } from 'vitest';
import { buildCommand } from '../src/input/command';
import { keys, pad, ptr, touch } from '../src/input/devices';
import { fly, turnToward } from '../src/sim/flight';
import { createWorld, spawnShip } from '../src/sim/world';

const NO_GRAVITY = { x: 0, y: 0, r: 1, gm: 0, name: 'none' };
const SHIP_SCREEN: [number, number] = [400, 300];

function fighter(a: number) {
  return spawnShip(createWorld(), 'fighter', 0, 5000, 0, a, 'test');
}
function flyWithKeys(a: number, held: string[], seconds: number, mouse?: [number, number]) {
  const s = fighter(a);
  for (const k in keys) keys[k] = false;
  for (const k of held) keys[k] = true;
  ptr.on = !!mouse;
  if (mouse) { ptr.x = mouse[0]; ptr.y = mouse[1]; }
  for (let t = 0; t < seconds; t += 1 / 60) fly(s, buildCommand(s, SHIP_SCREEN, 'simple'), NO_GRAVITY, 1 / 60);
  return s;
}

describe('simple controls (mouse aims, keys move relative to the ship)', () => {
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

describe('touch: move stick + Guns / Missile buttons', () => {
  const reset = () => { touch.active = false; touch.mx = touch.my = touch.sx = touch.sy = 0; pad.active = false; ptr.on = false; for (const k in keys) keys[k] = false; };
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

  it('Guns dragged slides the ship that way on screen without turning the nose; with the stick it adds on', () => {
    const s = fighter(0); // facing right
    touch.active = true; touch.sx = 0; touch.sy = 1; // thumb dragged down
    for (let t = 0; t < 1.5; t += 1 / 60) fly(s, buildCommand(s, SHIP_SCREEN, 'simple'), NO_GRAVITY, 1 / 60);
    expect(Math.cos(s.a)).toBeGreaterThan(0.98); // nose didn't move
    expect(s.vy).toBeGreaterThan(150); // sliding down the screen
    expect(Math.abs(s.vx)).toBeLessThan(40);
    const b = fighter(0);
    touch.sx = -1; touch.sy = 0; // dragged back: backs off with the nose still forward
    for (let t = 0; t < 1.5; t += 1 / 60) fly(b, buildCommand(b, SHIP_SCREEN, 'simple'), NO_GRAVITY, 1 / 60);
    expect(Math.cos(b.a)).toBeGreaterThan(0.98);
    expect(b.vx).toBeLessThan(-150);
    touch.sx = touch.sy = 0;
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
