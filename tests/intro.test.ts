// The intro's story beats run on the real sim, so a change to guns, beams or hulls could quietly break them
// (a hauler that no longer dies, a drone that gets away). Play every scene through and check they land.
import { describe, expect, it } from 'vitest';
import { INTRO } from '../src/game/story';
import type { SimEvent } from '../src/sim/types';
import { makeScene, SCENE_SECS, stepScene } from '../src/ui/intro';

/** Play scene `i` to its end; returns when each ship was destroyed. */
function play(i: number): Record<string, number> {
  const c = makeScene(i), died: Record<string, number> = {};
  while (c.t < c.dur) {
    const ev: SimEvent[] = stepScene(c, 1 / 30);
    for (const e of ev) if (e.t === 'boom') died[e.name] = c.t;
    for (const s of c.w.ships) expect(Number.isFinite(s.x + s.y + s.a + s.vx + s.vy)).toBe(true);
  }
  return died;
}

describe('intro', () => {
  it('has a scene for every narrated panel', () => expect(SCENE_SECS.length).toBe(INTRO.length));

  it('the Reach: raiders gut a hauler, then the Cinderfall burns one down before the scene ends', () => {
    const died = play(2);
    expect(died['Prey 2']).toBeGreaterThan(14.2); // after "the whole border is burning" starts
    expect(died['Prey 2']).toBeLessThan(SCENE_SECS[2] - 0.7);
    expect(Object.keys(died).filter((n) => !n.startsWith('Prey'))).toEqual([]);
  });

  it('Kestrel: both training drones go down and the wing comes through', () => {
    const died = play(4);
    expect(Object.keys(died).sort()).toEqual(['Drone 1', 'Drone 2']);
    for (const t of Object.values(died)) expect(t).toBeLessThan(SCENE_SECS[4] - 0.7);
  });

  it('your posting: the new battle carriers first, then the Halcyon as she is named', () => {
    const c = makeScene(3), names = () => c.w.ships.map((s) => s.name);
    while (c.t < 7) stepScene(c, 1 / 30);
    expect(c.w.ships.filter((s) => s.kind === 'bastion').length).toBe(3);
    expect(names()).not.toContain('Halcyon');
    while (c.t < 7.3) stepScene(c, 1 / 30);
    expect(names()).toContain('Halcyon');
  });

  it('nobody dies in the quiet scenes', () => { for (const i of [0, 1, 3, 5]) expect(play(i)).toEqual({}); });
});
