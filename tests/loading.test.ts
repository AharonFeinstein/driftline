// Each mission fetches its own pictures and voice lines (render/needs.ts, audio/lines.ts) and the rest are freed, so a
// ship, scene or picture missing from those lists would pop in late in the middle of a fight. Check they're complete.
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { staleFiles } from '../src/app/offline';
import { newGame, spawnWave } from '../src/game/campaign';
import { MISSION_LIST, MISSIONS } from '../src/game/missions';
import { allArt } from '../src/render/art';
import { endlessArt, introArt, missionArt, shipNeeds } from '../src/render/needs';
import type { Ship } from '../src/sim/types';
import { makeScene, SCENE_SECS, stepScene } from '../src/ui/intro';

/** every picture these ships are drawn with is on the list */
function covers(list: string[], ships: Ship[]): void {
  const have = new Set(list), all = new Set(allArt());
  for (const s of ships) for (const n of shipNeeds(s.kind, s.team)) if (all.has(n)) expect(have, `${s.name}: ${n}`).toContain(n);
}

describe('loading by mission', () => {
  it('finds the pictures', () => expect(allArt().length).toBe(readdirSync('src/render/sprites').filter((f) => f.endsWith('.webp')).length));

  it('a mission asks for its own ships and nobody else\'s', () => {
    const ore = missionArt(MISSIONS['ore-lane']), school = missionArt(MISSIONS['tut-flight']), water = missionArt(MISSIONS.breakwater);
    expect(ore).toEqual(expect.arrayContaining(['fighter', 'wing-0', 'wing-1', 'carrier', 'destroyer', 'destroyer-dmg', 'freighter-2', 'part-beam', 'planet-thessaly']));
    for (const n of ['bastion', 'station', 'gate', 'spire']) expect(ore).not.toContain(n);
    expect(school).not.toContain('destroyer');
    expect(water).toEqual(expect.arrayContaining(['bastion', 'transport', 'part-flak', 'rock-0']));
    for (const m of MISSION_LIST) expect(missionArt(m).length, m.id).toBeLessThan(allArt().length * 0.75);
  });

  it('endless waves bring nothing that was not asked for', () => {
    const g = newGame('skirmish', 5);
    for (let n = 1; n <= 8; n++) spawnWave(g, n);
    covers(endlessArt(), g.world.ships);
  });

  it('every intro scene asks for the ships in it', () => {
    SCENE_SECS.forEach((_, i) => {
      const c = makeScene(i), seen = new Map<number, Ship>();
      while (c.t < c.dur) { stepScene(c, 1 / 30); for (const s of c.w.ships) seen.set(s.id, s); }
      const art = introArt(i);
      covers(art, [...seen.values()]);
      if (c.gates.length) expect(art).toContain('gate');
      if (c.w.rocks?.length) expect(art).toContain('rock-0');
    });
  });

  it('every picture is used by something', () => {
    const used = new Set([...MISSION_LIST.flatMap(missionArt), ...endlessArt(), ...introArt()]);
    // fx-rift: an earlier look for the jump effect, now drawn in code
    expect(allArt().filter((n) => !used.has(n) && n !== 'fx-rift')).toEqual([]);
  });
});

describe('offline copy', () => {
  it('drops older builds\' files, keeps this build\'s and what isn\'t ours', () => {
    const base = 'https://x.io/driftline/', files = ['index.html', 'assets/index-new.js', 'assets/raider-a1.webp', 'voice/1234.m4a'];
    const old = [base + 'assets/index-old.js', base + '?join=ABCDE', base + 'version.json?t=1', base + 'voice/dead.m4a'];
    expect(staleFiles([base, ...files.map((f) => base + f), 'https://fonts.gstatic.com/a.woff2', 'https://x.io/other/a.js', ...old], base, files)).toEqual(old);
  });
});
