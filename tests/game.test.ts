import { describe, expect, it } from 'vitest';
import { type Game, newGame, player, tickGame } from '../src/game/campaign';
import { STEP, step } from '../src/sim/step';
import { MISSILE } from '../src/sim/tuning';
import type { Command, SimEvent } from '../src/sim/types';
import { createWorld, spawnShip } from '../src/sim/world';

function runGame(g: Game, seconds: number, cmd: (g: Game) => Command = () => ({})) {
  const events: SimEvent[] = [];
  for (let t = 0; t < seconds && !g.over; t += STEP) events.push(...tickGame(g, cmd(g), STEP));
  return events;
}

describe('simulation', () => {
  it('is deterministic: same seed and commands give the same world', () => {
    const a = newGame('skirmish', 42), b = newGame('skirmish', 42);
    runGame(a, 20, () => ({ thrust: 1, fire: true, turn: 0.2 }));
    runGame(b, 20, () => ({ thrust: 1, fire: true, turn: 0.2 }));
    expect(JSON.stringify(a.world)).toBe(JSON.stringify(b.world));
  });

  it('the whole Game replays exactly, radio chatter included (no Math.random in game rules)', () => {
    const run = () => { const g = newGame('skirmish', 9); runGame(g, 60, () => ({ fire: true, turn: 0.3, thrust: 0.5 })); return g; };
    const a = run(), b = run();
    expect(a.comms.length).toBeGreaterThan(1);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('world state survives a JSON round trip (snapshots, network)', () => {
    const g = newGame('skirmish', 7);
    runGame(g, 5);
    const copy: Game = JSON.parse(JSON.stringify(g));
    runGame(g, 5);
    runGame(copy, 5);
    expect(JSON.stringify(copy.world)).toBe(JSON.stringify(g.world));
  });

  it('locks a target held in the nose cone, then the missile hits', () => {
    const w = createWorld();
    const s = spawnShip(w, 'fighter', 0, 2000, 0, 0, 'shooter');
    const t = spawnShip(w, 'raider', 1, 2600, 0, Math.PI, 'target');
    t.ai = false;
    const ev: SimEvent[] = [];
    for (let i = 0; i < 60 * 1.3; i++) ev.push(...step(w, { [s.id]: { tgt: t.id } }, STEP));
    expect(ev.some((e) => e.t === 'lock' && e.id === s.id)).toBe(true);
    for (let i = 0; i < 60 * 3; i++) ev.push(...step(w, { [s.id]: { missile: i === 0 } }, STEP));
    expect(ev.some((e) => e.t === 'mis' && e.tg === t.id)).toBe(true);
    expect(ev.some((e) => (e.t === 'hit' || e.t === 'shd') && e.id === t.id && e.dmg === MISSILE.dmg)).toBe(true);
  });
});

describe('game', () => {
  it('wingmen fight on their own and waves advance', () => {
    const g = newGame('skirmish', 3);
    // player just holds station near the start (can't die: enemies now kill an idle pilot); wingmen clear wave 1
    player(g)!.minHull = 1;
    runGame(g, 90);
    expect(g.score).toBeGreaterThan(0);
    expect(g.wave).toBeGreaterThanOrEqual(2);
  });

  it('wing orders reach the wingmen', () => {
    const g = newGame('skirmish', 5);
    runGame(g, 0.1, () => ({ order: 'form' }));
    const wing = g.world.ships.filter((s) => s.team === 0 && s.ai);
    expect(wing.length).toBe(2);
    expect(wing.every((s) => s.mode === 'form')).toBe(true);
  });

  it('formation flying keeps wingmen close to a moving leader', () => {
    const g = newGame('skirmish', 9);
    g.world.ships = g.world.ships.filter((s) => s.team === 0); // no enemies
    for (const s of g.world.ships) if (s.ai) s.mode = 'form';
    g.waveT = 1e9; // hold the next wave
    player(g)!.assist = true; // a steady leader
    runGame(g, 12, () => ({ thrust: 0.6, turn: 0.05 }));
    const p = player(g)!;
    for (const s of g.world.ships) if (s.ai) expect(Math.hypot(s.x - p.x, s.y - p.y)).toBeLessThan(220);
  });
});
