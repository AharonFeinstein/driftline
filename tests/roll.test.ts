import { describe, expect, it } from 'vitest';
import { newGame, player, tickGame } from '../src/game/campaign';
import { Fx } from '../src/render/fx';
import { updateCamera, type View } from '../src/render/view';
import { STEP } from '../src/sim/step';
import { clearRolls, ROLL, rollAngle, rollOf, rollSlices, startRoll, stepRolls } from '../src/render/roll';

describe('dodge barrel roll', () => {
  it('turns once, all the way round, never backwards', () => {
    expect(rollAngle(0)).toBe(0);
    expect(rollAngle(ROLL.time)).toBeCloseTo(Math.PI * 2, 9);
    for (let t = 0.01; t <= ROLL.time; t += 0.01) expect(rollAngle(t)).toBeGreaterThan(rollAngle(t - 0.01));
  });
  it('shows the top, then a flank with some thickness, then the belly', () => {
    const wide = (a: number, dir = 1) => { const s = rollSlices(a, dir), ys = s.flatMap((x) => [x.y0, x.y1]); return { s, w: Math.max(...ys) - Math.min(...ys) }; };
    const top = wide(0), side = wide(Math.PI / 2), under = wide(Math.PI);
    expect(top.s.every((x) => !x.belly)).toBe(true);
    expect(under.s.every((x) => x.belly)).toBe(true);
    expect(top.w).toBeGreaterThan(1.9);
    expect(side.w).toBeGreaterThan(0.4); // never a paper-thin line
    expect(side.w).toBeLessThan(0.9);
  });
  it('rolls toward the side it dodges to: the far wing comes up over the top', () => {
    const size = (dir: number, right: boolean) => Math.max(...rollSlices(0.8, dir).filter((x) => !x.belly && (right ? x.s0 > 0.7 : x.s1 < -0.7)).map((x) => x.k));
    expect(size(1, false)).toBeGreaterThan(size(1, true)); // to the right: the left wing is nearer
    expect(size(-1, true)).toBeGreaterThan(size(-1, false));
  });
  it('ends, and leaves nothing behind', () => {
    clearRolls();
    startRoll(5, 1);
    stepRolls(ROLL.time / 2);
    expect(rollOf(5)).toBeDefined();
    stepRolls(ROLL.time);
    expect(rollOf(5)).toBeUndefined();
  });
});

describe('dodge camera', () => {
  it('hangs back so the ship visibly slides across the screen, then catches up', () => {
    const v = { W: 1512, H: 860, touch: false, cam: { x: 0, y: 0, z: 1, user: 1, sp: 0, shake: 0, ox: 0, oy: 0, init: false } } as unknown as View;
    const g = newGame('mission', 3, 'tut-flight'), p = player(g)!, fx = new Fx();
    const fly = (n: number, dodge?: number) => {
      let most = 0;
      for (let i = 0; i < n; i++) {
        fx.fromEvents(tickGame(g, { thrust: 1, ...(i ? {} : { dodge }) }, STEP), g.pid, v, g.world);
        updateCamera(v, p, STEP);
        most = Math.max(most, Math.abs(p.y - v.cam.y) * v.cam.z);
      }
      return most;
    };
    fly(150);
    const y = p.y;
    expect(fly(60, p.a)).toBeGreaterThan(60); // px; about two ship widths (it was ~15)
    expect(Math.abs(p.y - y)).toBeGreaterThan(80); // m
    fly(150);
    expect(Math.abs(p.y - v.cam.y) * v.cam.z).toBeLessThan(5);
    expect(v.cam.slide).toBeUndefined();
  });
});
