// Single player: a downed player ejects and a wingman brings the pod back to the carrier, twice; then it's over.
import { describe, expect, it } from 'vitest';
import { newGame, player, tickGame, type Game } from '../src/game/campaign';
import { STEP } from '../src/sim/step';
import { isPod } from '../src/sim/targets';
import { RESCUE } from '../src/sim/tuning';
import type { Ship } from '../src/sim/types';

/** Shoot the player down through the normal damage path. */
function shootDown(g: Game): void {
  const p = player(g)!;
  p.x += 1500; // clear of the carrier's deck (a bolt there would hit the carrier)
  g.world.shots.push({ k: 'b', x: p.x, y: p.y, vx: 0, vy: 0, team: 1, o: -1, dmg: 1e6, life: 1, tg: -1 });
  tickGame(g, {}, STEP);
}
/** Run until the player is flying a fighter again (or `secs` pass); the waves are kept away meanwhile. */
function untilRelaunched(g: Game, secs: number): number {
  for (let t = 0; t < secs; t += STEP) {
    for (const s of g.world.ships) if (s.team === 1) s.dead = true;
    tickGame(g, {}, STEP);
    const p = player(g);
    if (p && !isPod(p)) return t;
    if (g.over) return -1;
  }
  return -1;
}

describe('pod rescue (single player)', () => {
  it('a wingman scoops the pod and lands it on the carrier; the player relaunches; twice, then it is over', () => {
    const g = newGame('skirmish', 3);
    expect(g.rescues).toBe(RESCUE.count);
    for (let i = 0; i < RESCUE.count; i++) {
      tickGame(g, {}, STEP);
      shootDown(g);
      expect(g.over).toBe(false);
      const pod = player(g)!;
      expect(isPod(pod)).toBe(true);
      const tug = g.world.ships.find((s) => s.rescue === pod.id) as Ship;
      expect(['Lark', 'Vane']).toContain(tug.name);
      const t = untilRelaunched(g, 120);
      expect(t).toBeGreaterThan(0);
      expect(g.comms.some((c) => /in tow/.test(c.text))).toBe(true);
      expect(player(g)!.kind).toBe('fighter');
      expect(g.world.ships.some((s) => s.rescue !== undefined)).toBe(false);
    }
    expect(g.rescues).toBe(0);
    shootDown(g);
    expect(g.over).toBe(true);
  });

  it('in a mission too, but not in training', () => {
    const m = newGame('mission', 3, 'lifeline');
    expect(m.rescues).toBe(RESCUE.count);
    tickGame(m, {}, STEP);
    shootDown(m);
    expect(m.over).toBe(false);
    expect(m.mission!.status).toBe('active');
    const t = newGame('mission', 3, 'tut-guns');
    expect(t.rescues).toBeUndefined();
  });

  it('with no wingman left to send, being shot down ends it', () => {
    const g = newGame('skirmish', 3);
    g.world.ships = g.world.ships.filter((s) => s.kind !== 'wing');
    tickGame(g, {}, STEP);
    shootDown(g);
    expect(g.over).toBe(true);
  });
});
