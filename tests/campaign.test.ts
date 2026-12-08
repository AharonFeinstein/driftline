import { describe, expect, it } from 'vitest';
import { newGame, player, tickGame, type Game } from '../src/game/campaign';
import { MISSIONS } from '../src/game/missions';
import { STEP, step } from '../src/sim/step';
import { createWorld, spawnShip } from '../src/sim/world';

function run(g: Game, secs: number, each?: (g: Game) => void): void {
  for (let t = 0; t < secs && !g.over; t += STEP) { each?.(g); tickGame(g, {}, STEP); }
}
const ship = (g: Game, name: string) => g.world.ships.find((s) => s.name === name);

describe('asteroids', () => {
  it('stop bolts and bounce ships off', () => {
    const w = createWorld(1);
    w.planet.gm = 0; w.planet.x = 1e6;
    w.rocks = [{ x: 300, y: 0, r: 100, seed: 1 }];
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'Kestrel');
    p.ai = false;
    const t = spawnShip(w, 'raider', 1, 600, 0, Math.PI, 'R');
    t.ai = false;
    const ev = [];
    for (let i = 0; i < 60; i++) ev.push(...step(w, { [p.id]: { fire: true } }, STEP));
    expect(t.shield).toBe(34); // nothing got through the rock
    expect(ev.some((e) => e.t === 'rock')).toBe(true);
    p.vx = 600; // fly into it (with the stick centred the retros brake, so come in fast)
    let bumped = false;
    for (let i = 0; i < 90 && !bumped; i++) bumped = step(w, {}, STEP).some((e) => e.t === 'bump');
    expect(bumped).toBe(true);
    expect(Math.hypot(p.x - 300, p.y)).toBeGreaterThanOrEqual(100);
    expect(p.vx).toBeLessThan(0);
  });

  it('a mission scatters its field the same way for the same seed, clear of the Wren', () => {
    const a = newGame('mission', 9, 'lifeline'), b = newGame('mission', 9, 'lifeline');
    expect(a.world.rocks!.length).toBeGreaterThan(40);
    expect(a.world.rocks).toEqual(b.world.rocks);
    const wren = ship(a, 'Wren')!;
    for (const r of a.world.rocks!) expect(Math.hypot(r.x - wren.x, r.y - wren.y)).toBeGreaterThan(r.r + 400);
  });
});

describe('campaign', () => {
  it('the briefing choice decides who launches and where', () => {
    const q = newGame('mission', 3, 'listening-post', undefined, { choice: 'quiet' });
    const l = newGame('mission', 3, 'listening-post', undefined, { choice: 'loud' });
    expect(q.world.ships.some((s) => s.name === 'Lark')).toBe(false);
    expect(l.world.ships.some((s) => s.name === 'Lark')).toBe(true);
    expect(player(q)!.name).toBe('Kestrel');
    expect(q.mission!.story.approach).toBe('quiet');
    expect(l.world.ships.filter((s) => s.team === 1).length).toBeGreaterThan(q.world.ships.filter((s) => s.team === 1).length);
  });

  it('killing the mast before the uplink keeps them from calling for help', () => {
    const g = newGame('mission', 4, 'listening-post', undefined, { choice: 'quiet' });
    player(g)!.minHull = 1;
    const post = ship(g, 'Watchpost Sere')!;
    player(g)!.x = post.x - 1300; player(g)!.y = post.y; // spotted
    run(g, 2);
    for (const s of post.subs!) if (s.kind === 'mast') s.hp = 0;
    run(g, 40);
    expect(g.mission!.objectives.mast).toBe('done');
    expect(g.mission!.story.alarm).toBe('no');
    expect(ship(g, 'Bastion')).toBeUndefined();
  });

  it('a late mast lets help through, and Vesk comes back if he escaped before', () => {
    const g = newGame('mission', 4, 'listening-post', undefined, { choice: 'loud', known: { vesk: 'escaped' } });
    player(g)!.minHull = 1;
    run(g, 80, (g) => { for (const s of g.world.ships) if (s.team === 0 && s.name !== 'Halcyon') s.minHull = 1; });
    expect(g.mission!.objectives.mast).toBe('failed');
    expect(g.world.ships.some((s) => s.name === 'Bastion') || g.mission!.dead.includes('Bastion')).toBe(true);
    expect(g.world.ships.some((s) => s.name === 'Vesk' && s.ace) || g.mission!.dead.includes('Vesk')).toBe(true);
  });

  it('Vesk stays away if he was shot down in Ore Lane', () => {
    const g = newGame('mission', 4, 'listening-post', undefined, { choice: 'loud', known: { vesk: 'dead' } });
    player(g)!.minHull = 1;
    run(g, 80);
    expect(g.world.ships.some((s) => s.name === 'Vesk')).toBe(false);
  });

  it('destroying the station wins and is remembered', () => {
    const g = newGame('mission', 4, 'listening-post', undefined, { choice: 'quiet' });
    run(g, 1);
    const post = ship(g, 'Watchpost Sere')!;
    post.hull = 1;
    for (const x of post.subs!) if (x.kind === 'shieldgen') x.hp = 0;
    g.world.shots.push({ k: 'm', x: post.x - 10, y: post.y, vx: 100, vy: 0, team: 0, o: g.pid, tg: post.id, dmg: 100, life: 1 });
    run(g, 1);
    expect(g.mission!.status).toBe('won');
    expect(g.mission!.story.post).toBe('destroyed');
  });

  it('the Wren waits for her engines, then flies home', () => {
    const g = newGame('mission', 2, 'lifeline');
    const p = player(g)!;
    p.minHull = 1;
    const wren = ship(g, 'Wren')!;
    expect(wren.hull).toBe(3200);
    p.x = wren.x - 600; p.y = wren.y;
    run(g, 60, (g) => { const w = ship(g, 'Wren'); if (w) w.hull = 3200; });
    expect(Math.hypot(ship(g, 'Wren')!.vx, ship(g, 'Wren')!.vy)).toBeLessThan(5);
    run(g, 60, (g) => { const w = ship(g, 'Wren'); if (w) w.hull = 3200; });
    expect(g.mission!.objectives.hold).toBe('done');
    expect(ship(g, 'Wren')!.route).toBeDefined();
  });

  it('every mission spawns the player and names real groups', () => {
    for (const def of Object.values(MISSIONS)) {
      for (const c of def.choice?.options.map((o) => o.id) ?? [undefined]) {
        const g = newGame('mission', 1, def.id, undefined, { choice: c });
        expect(player(g), def.id).toBeDefined();
      }
      for (const tr of def.triggers) for (const a of tr.do) if (a.t === 'spawn') expect(def.groups[a.group], `${def.id}: ${a.group}`).toBeDefined();
    }
  });
});
