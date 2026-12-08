import { describe, expect, it } from 'vitest';
import { newGame, player, tickGame } from '../src/game/campaign';
import { STEP } from '../src/sim/step';

describe('wingmen and warships', () => {
  it('join the leader against a warship when no fighters are left: guns first', () => {
    const g = newGame('mission', 2, 'ore-lane');
    const p = player(g)!; p.minHull = 1e9;
    const d = g.world.ships.find((s) => s.name === 'Cinderfall')!;
    for (let t = 0; t < 60; t += STEP) {
      for (const s of g.world.ships) if (s.team === 1 && !s.subs && !s.route) s.dead = true; // no fighters
      p.x = d.x - 1400; p.y = d.y - 900; p.vx = d.vx; p.vy = d.vy; // the leader is in on the fight
      tickGame(g, {}, STEP);
    }
    const guns = d.subs!.filter((x) => (x.kind === 'turret' || x.kind === 'beam') && x.hp > 0).length;
    expect(guns).toBeLessThan(5); // started with 4 turrets + the beam
    expect(g.world.ships.filter((s) => s.kind === 'wing').length).toBeGreaterThan(0);
  });

  it('leave a warship alone while the leader stays away (they keep escorting)', () => {
    const g = newGame('mission', 2, 'ore-lane');
    const p = player(g)!; p.minHull = 1e9;
    const d = g.world.ships.find((s) => s.name === 'Cinderfall')!;
    for (let t = 0; t < 30; t += STEP) {
      for (const s of g.world.ships) if (s.team === 1 && !s.subs && !s.route) s.dead = true;
      tickGame(g, {}, STEP);
    }
    expect(d.subs!.every((x) => x.hp === x.max)).toBe(true);
  });
});
