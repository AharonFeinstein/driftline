// Balance check: run a mission headless over many seeds with the player idle and invulnerable, so the
// result is what the wing (and the convoy) manage on their own. Not part of `npm run verify`.
//   npm run balance                          Ore Lane, 8 seeds
//   BAL_MISSION=lifeline BAL_SEEDS=12 npm run balance
//   BAL_MISSION=skirmish BAL_SECS=120 npm run balance   (skirmish: reports the wave reached)
// STATUS.md quotes these numbers ("Ore Lane idle, invulnerable player: 7/8 wins"): rerun after tuning.
import { it } from 'vitest';
import { newGame, player, tickGame } from '../src/game/campaign';
import { STEP } from '../src/sim/step';
import { maxHull } from '../src/sim/world';

const id = process.env.BAL_MISSION ?? 'ore-lane';
const seeds = Number(process.env.BAL_SEEDS ?? 8);
const secs = Number(process.env.BAL_SECS ?? 300);

it(`balance: ${id}, ${seeds} seeds`, () => {
  const rows: Record<string, string | number>[] = [];
  let wins = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const g = id === 'skirmish' ? newGame('skirmish', seed) : newGame('mission', seed, id);
    const p = player(g);
    if (p) p.minHull = maxHull(p); // invulnerable
    const start = new Set(g.world.ships.filter((s) => s.team === 0 && s.ai).map((s) => s.name));
    while (g.world.t < secs && !g.over) tickGame(g, {}, STEP);
    const m = g.mission;
    if (m?.status === 'won') wins++;
    rows.push({
      seed,
      result: m ? m.status : `wave ${g.wave}`,
      time: Math.round(g.world.t),
      lost: m ? Object.entries(m.lost).map(([k, v]) => `${k} ${v}`).join(', ') || '-' : '-',
      friendliesLost: m ? [...start].filter((n) => m.dead.includes(n)).join(', ') || '-' : '-',
      score: g.score,
    });
  }
  console.table(rows);
  if (id !== 'skirmish') console.log(`${id}: ${wins}/${seeds} wins (idle, invulnerable player)`);
}, 600_000);
