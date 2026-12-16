import { describe, expect, it } from 'vitest';
import { think } from '../src/ai/pilot';
import { equip, newGame, player, tickGame } from '../src/game/campaign';
import { hurt, hitCapital } from '../src/sim/capital';
import { STEP, step } from '../src/sim/step';
import { ACE, GUN_PORTS, GUNS, MISSILES, SHIPS, WEAPON_FX } from '../src/sim/tuning';
import type { Command, SimEvent, World } from '../src/sim/types';
import { createWorld, makeAce, maxHull, spawnShip } from '../src/sim/world';

function arena(): World {
  const w = createWorld(7);
  w.planet.gm = 0;
  w.planet.x = 1e6;
  return w;
}
function run(w: World, seconds: number, cmds: (w: World) => Record<number, Command> = () => ({})): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let t = 0; t < seconds; t += STEP) ev.push(...step(w, cmds(w), STEP));
  return ev;
}
const me = (w: World) => { const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'Kestrel'); p.ai = false; return p; };

describe('loadout guns', () => {
  it("the Heron's bolts leave its two wing-root barrels, left and right in turn", () => {
    const w = arena(), p = me(w);
    const [fwd, side] = GUN_PORTS.fighter!;
    const ev = run(w, 0.5, () => ({ [p.id]: { fire: true } })).filter((e) => e.t === 'fire');
    expect(ev.length).toBeGreaterThan(2);
    // ship frame: the ship faces +x and barely moves in half a second at rest
    for (const e of ev) if (e.t === 'fire') { expect(e.x - p.x).toBeCloseTo(fwd, -1); expect(Math.abs(Math.abs(e.y - p.y) - side)).toBeLessThan(1); }
    const sides = ev.map((e) => (e.t === 'fire' ? Math.sign(e.y - p.y) : 0));
    expect(sides[0]).toBe(-sides[1]);
  });

  it('the scatter cannon fires a spread of bolts per shot', () => {
    const w = arena(), p = me(w);
    equip(p, { gun: 'flak', msl: 'seeker' });
    step(w, { [p.id]: { fire: true } }, STEP);
    const bolts = w.shots.filter((m) => m.k === 'b');
    expect(bolts.length).toBe(GUNS.flak.n);
    const angles = bolts.map((m) => Math.atan2(m.vy, m.vx));
    expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(GUNS.flak.spread);
  });

  it('the rail driver hits hard and slow; pulse is the default', () => {
    const w = arena(), p = me(w);
    equip(p, { gun: 'rail', msl: 'seeker' });
    step(w, { [p.id]: { fire: true } }, STEP);
    const b = w.shots.find((m) => m.k === 'b')!;
    expect(b.dmg).toBe(GUNS.rail.dmg);
    expect(Math.hypot(b.vx, b.vy)).toBeCloseTo(GUNS.rail.speed, -1);
    expect(p.cd).toBeCloseTo(GUNS.rail.cd);
  });

  it('ion strips shields fast but barely marks bare hull', () => {
    const w = arena(), t = spawnShip(w, 'raider', 1, 0, 0, 0, 'R');
    const ev: SimEvent[] = [];
    hurt(t, 10, 1, ev, undefined, 'ion');
    expect(SHIPS.raider.shield - t.shield).toBeCloseTo(10 * WEAPON_FX.ion!.shield);
    t.shield = 0;
    const h = t.hull;
    hurt(t, 10, 1, ev, undefined, 'ion');
    expect(h - t.hull).toBeCloseTo(10 * WEAPON_FX.ion!.hull);
  });

  it('ion wrecks capital parts; a torpedo smashes plating', () => {
    const w = arena(), d = spawnShip(w, 'destroyer', 1, 0, 0, 0, 'D');
    for (const s of d.subs!) if (s.kind === 'shieldgen') s.hp = 0; // no hull damage reduction
    const ev: SimEvent[] = [];
    const tur = d.subs!.find((x) => x.kind === 'turret')!;
    const c = Math.cos(d.a), n = Math.sin(d.a);
    hitCapital(d, d.x + c * tur.ox - n * tur.oy, d.y + n * tur.ox + c * tur.oy, 10, 1, ev, 'ion');
    expect(tur.max - tur.hp).toBeCloseTo(10 * WEAPON_FX.ion!.part);
    const h = d.hull;
    hitCapital(d, d.x - 330, d.y, 100, 1, ev, 'torpedo');
    expect(h - d.hull).toBeCloseTo(100 * WEAPON_FX.torpedo!.plate);
  });
});

describe('loadout missiles', () => {
  it('a swarm pod launches several missiles for one round', () => {
    const w = arena(), p = me(w), t = spawnShip(w, 'raider', 1, 600, 0, Math.PI, 'R');
    t.ai = false;
    equip(p, { gun: 'pulse', msl: 'swarm' });
    expect(p.mis).toBe(MISSILES.swarm.count);
    p.tgt = t.id;
    run(w, MISSILES.swarm.lock + 0.1, () => ({ [p.id]: { missile: true } }));
    expect(w.shots.filter((m) => m.k === 'm').length).toBeGreaterThanOrEqual(MISSILES.swarm.n);
    expect(p.mis).toBe(MISSILES.swarm.count - 1);
  });

  it('a torpedo needs its longer lock', () => {
    const w = arena(), p = me(w), t = spawnShip(w, 'raider', 1, 600, 0, Math.PI, 'R');
    t.ai = false;
    equip(p, { gun: 'pulse', msl: 'torpedo' });
    p.tgt = t.id;
    run(w, MISSILES.seeker.lock + 0.2, () => ({ [p.id]: { missile: true } }));
    expect(w.shots.some((m) => m.k === 'm')).toBe(false);
    run(w, MISSILES.torpedo.lock, () => ({ [p.id]: { missile: true } }));
    expect(w.shots.some((m) => m.k === 'm' && m.wp === 'torpedo')).toBe(true);
  });

  it('a mission starts with the chosen loadout', () => {
    const g = newGame('mission', 3, 'ore-lane', { gun: 'ion', msl: 'torpedo' });
    const p = player(g)!;
    expect([p.gun, p.msl, p.mis]).toEqual(['ion', 'torpedo', MISSILES.torpedo.count]);
  });
});

describe('new enemies', () => {
  it('interceptors dodge bolts that would hit them', () => {
    const w = arena(), p = me(w), i = spawnShip(w, 'interceptor', 1, 500, 0, Math.PI, 'I');
    let dodges = 0;
    for (let k = 0; k < 40; k++) {
      i.dcd = 0; i.ab = 100; i.x = 500; i.y = 0; i.vx = i.vy = 0;
      w.shots = [{ k: 'b', x: 300, y: 0, vx: 900, vy: 0, team: 0, o: p.id, dmg: 9, life: 1, tg: -1 }];
      if (think(w, i, undefined, STEP).dodge !== undefined) dodges++;
    }
    expect(dodges).toBeGreaterThan(0);
  });

  it('a gunship holds off at range instead of closing in', () => {
    const w = arena(), p = me(w), gsh = spawnShip(w, 'gunship', 1, 600, 0, Math.PI, 'G');
    gsh.tgt = p.id;
    const c = think(w, gsh, undefined, STEP);
    expect(c.thrust ?? 0).toBeLessThan(0); // too close: backs off
  });

  it('an ace is tougher, breaks off when beaten, and escapes if not chased', () => {
    const w = arena(), p = me(w), v = spawnShip(w, 'interceptor', 1, 800, 0, Math.PI, 'Vesk');
    makeAce(v);
    expect(v.hull).toBe(SHIPS.interceptor.hull * ACE.hullMult);
    v.hull = maxHull(v) * ACE.fleeAt - 1;
    p.minHull = 1;
    const ev = run(w, 30, (w) => ({ [v.id]: think(w, v, undefined, STEP), [p.id]: {} }));
    expect(ev.some((e) => e.t === 'flee')).toBe(true);
    expect(ev.some((e) => e.t === 'escaped')).toBe(true);
    expect(v.dead).toBe(true);
  });

  it('Ore Lane brings in the gunship and Vesk', () => {
    const g = newGame('mission', 1, 'ore-lane');
    player(g)!.minHull = 1;
    for (let t = 0; t < 100 && !g.over; t += STEP) tickGame(g, {}, STEP);
    const names = g.world.ships.map((s) => s.name).concat(g.mission!.dead);
    expect(names).toContain('Lancer');
    expect(names).toContain('Vesk');
  });
});
