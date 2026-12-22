import { describe, expect, it } from 'vitest';
import { newGame, player, tickGame } from '../src/game/campaign';
import { Smooth } from '../src/render/smooth';
import { STEP } from '../src/sim/step';

describe('smooth drawing between game steps', () => {
  it('moves the drawn ship evenly on a 120 Hz screen', () => {
    const g = newGame('skirmish', 7), sm = new Smooth(), xs: [number, number][] = [];
    let acc = 0;
    for (let f = 0; f < 240; f++) {
      acc += 1 / 120 + (f % 3 - 1) * 1e-4; // frames never land exactly on the steps
      while (acc >= STEP) { tickGame(g, { thrust: 1 }, STEP); sm.note(g.world); acc -= STEP; }
      sm.during(g.world, acc, () => { const p = player(g)!; xs.push([p.x, p.y]); });
    }
    const moved = xs.slice(121).map((p, i) => Math.hypot(p[0] - xs[i + 120][0], p[1] - xs[i + 120][1]));
    const mean = moved.reduce((a, b) => a + b) / moved.length;
    expect(mean).toBeGreaterThan(1);
    // without smoothing half the frames don't move at all and the rest move double
    for (const m of moved) expect(Math.abs(m - mean) / mean).toBeLessThan(0.15);
  });

  it('leaves the world exactly as it was, even if drawing fails', () => {
    const g = newGame('mission', 3, 'breakwater'), sm = new Smooth();
    for (let i = 0; i < 60; i++) { tickGame(g, { thrust: 1, fire: true }, STEP); sm.note(g.world); }
    expect(g.world.shots.length).toBeGreaterThan(0);
    const before = JSON.stringify(g);
    sm.during(g.world, STEP * 0.7, () => { expect(JSON.stringify(g)).not.toBe(before); });
    expect(JSON.stringify(g)).toBe(before);
    expect(() => sm.during(g.world, STEP / 2, () => { throw new Error('draw'); })).toThrow('draw');
    expect(JSON.stringify(g)).toBe(before);
  });

  it('does not smear a ship that was teleported', () => {
    const g = newGame('skirmish', 7), sm = new Smooth(), p = player(g)!;
    sm.note(g.world);
    p.x += 5000; g.world.t += STEP;
    sm.note(g.world);
    const x = p.x;
    sm.during(g.world, STEP * 0.9, () => expect(p.x).toBe(x));
  });
});
