import { beforeEach, describe, expect, it } from 'vitest';
import { buildCommand } from '../src/input/command';
import { keys, pad, ptr } from '../src/input/devices';
import { fly } from '../src/sim/flight';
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

describe('simple controls (move and aim separate)', () => {
  beforeEach(() => { pad.active = false; ptr.b = [false, false, false]; });

  it('W moves up the screen even when the nose points right', () => {
    const s = flyWithKeys(0, ['KeyW'], 2, [800, 300]); // cursor to the right keeps the nose right
    expect(s.vy).toBeLessThan(-200);
    expect(Math.abs(s.vx)).toBeLessThan(10);
    expect(Math.abs(s.a)).toBeLessThan(0.05);
  });

  it('the nose follows the mouse while strafing', () => {
    const s = flyWithKeys(0, ['KeyD'], 2, [400, 0]); // cursor straight up
    expect(s.vx).toBeGreaterThan(200);
    expect(s.a).toBeCloseTo(-Math.PI / 2, 1);
  });

  it('without a mouse the ship turns to face where it is moving', () => {
    const s = flyWithKeys(0, ['KeyS'], 2);
    expect(s.a).toBeCloseTo(Math.PI / 2, 1);
    expect(s.vy).toBeGreaterThan(250);
  });

  it('diagonals are not faster than straight lines', () => {
    const straight = flyWithKeys(0, ['KeyD'], 4, [800, 300]);
    const diag = flyWithKeys(-Math.PI / 4, ['KeyD', 'KeyW'], 4, [800, 0]);
    expect(Math.hypot(diag.vx, diag.vy)).toBeLessThanOrEqual(Math.hypot(straight.vx, straight.vy) + 1);
  });

  it('boost works sideways too', () => {
    const plain = flyWithKeys(0, ['KeyW'], 3, [800, 300]);
    const boosted = flyWithKeys(0, ['KeyW', 'ShiftLeft'], 3, [800, 300]);
    expect(Math.hypot(boosted.vx, boosted.vy)).toBeGreaterThan(Math.hypot(plain.vx, plain.vy) * 1.4);
  });
});
