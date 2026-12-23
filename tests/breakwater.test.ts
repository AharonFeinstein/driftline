// Breakwater: flak, jumps, the convoy's V formation, the mission's flow, and hosting it in co-op.
import { describe, expect, it } from 'vitest';
import { convoyLead } from '../src/ai/pilot';
import { newCoop, newGame, tickGame, type Game } from '../src/game/campaign';
import { BREAKWATER } from '../src/game/missions/breakwater';
import { diff, grow, loopback, patch, slim } from '../src/net/protocol';
import { Lobby } from '../src/net/room';
import { GuestNet } from '../src/net/session';
import { jumpIn, jumpOut } from '../src/sim/jump';
import { STEP, step } from '../src/sim/step';
import { DEFAULT_LOADOUT, FLAK, JUMP, SHIPS } from '../src/sim/tuning';
import type { SimEvent, World } from '../src/sim/types';
import { createWorld, maxHull, spawnShip } from '../src/sim/world';

function arena(): World {
  const w = createWorld(1);
  w.planet.gm = 0;
  w.planet.x = 1e6;
  return w;
}
function run(w: World, secs: number): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let t = 0; t < secs; t += STEP) ev.push(...step(w, {}, STEP));
  return ev;
}
const tick = (g: Game, secs: number) => { for (let t = 0; t < secs && !g.over; t += STEP) tickGame(g, {}, STEP, (g.players ?? []).slice(1).map(() => ({}))); };

describe('flak', () => {
  it('bursts near enemy fighters and hurts every one in the burst', () => {
    const w = arena();
    const a = spawnShip(w, 'raider', 1, 1000, 0, Math.PI, 'A'), b = spawnShip(w, 'raider', 1, 1030, 40, Math.PI, 'B');
    a.ai = b.ai = false;
    w.shots.push({ k: 'f', x: 900, y: 0, vx: FLAK.speed, vy: 0, team: 0, o: 99, dmg: FLAK.dmg, life: 2, tg: -1 });
    const ev = run(w, 0.3);
    expect(ev.some((e) => e.t === 'flak')).toBe(true);
    for (const s of [a, b]) expect(s.hull + s.shield).toBeLessThan(SHIPS.raider.hull + SHIPS.raider.shield);
  });

  it('a Bastion carrier\'s batteries shoot down raiders', () => {
    const w = arena();
    const c = spawnShip(w, 'bastion', 0, 0, 0, 0, 'Resolute');
    expect(c.subs!.filter((x) => x.kind === 'flak')).toHaveLength(4);
    for (let i = 0; i < 4; i++) { const r = spawnShip(w, 'raider', 1, 1300 + i * 60, -200 + i * 120, Math.PI, `R${i}`); r.ai = false; r.vx = -80; }
    const ev = run(w, 12);
    expect(ev.filter((e) => e.t === 'boom' && e.team === 1).length).toBeGreaterThanOrEqual(2);
  });
});

describe('jumps', () => {
  it('a ship jumping in races in, can\'t be hurt on the way, and stops on its spot', () => {
    const w = arena(), ev: SimEvent[] = [];
    const c = spawnShip(w, 'bastion', 0, 500, 200, 0, 'Resolute');
    jumpIn(c, ev);
    expect(ev[0]).toMatchObject({ t: 'jump', phase: 'open' });
    expect(c.x).toBeLessThan(500 - JUMP.dist * 0.9); // starts far back along its heading
    w.shots.push({ k: 'b', x: c.x, y: c.y, vx: 1, vy: 0, team: 1, o: 9, dmg: 500, life: 1, tg: -1 });
    const out = run(w, JUMP.time + 0.1);
    expect(c.hull).toBe(maxHull(c));
    expect(out.some((e) => e.t === 'jump' && e.phase === 'in')).toBe(true);
    expect(Math.hypot(c.x - 500, c.y - 200)).toBeLessThan(15);
  });

  it('a ship jumping out leaves and counts as arrived', () => {
    const w = arena(), ev: SimEvent[] = [];
    const t = spawnShip(w, 'transport', 0, 0, 0, 0, 'Transport Ilsa');
    t.group = 'convoy';
    jumpOut(t, ev);
    const out = run(w, JUMP.outTime + 0.1);
    expect(out.some((e) => e.t === 'arrive' && e.group === 'convoy')).toBe(true);
    expect(w.ships.includes(t)).toBe(false);
  });
});

describe('Breakwater', () => {
  it('the transports fly a V behind the lead, and the next one takes over when the lead is lost', () => {
    const g = newGame('mission', 2, 'breakwater');
    tick(g, 10);
    const w = g.world, L = convoyLead(w, 'convoy')!;
    expect(L.name).toBe('Transport Ilsa');
    const c = Math.cos(L.a), n = Math.sin(L.a);
    for (const s of w.ships.filter((x) => x.group === 'convoy' && x !== L)) {
      const dx = s.x - L.x, dy = s.y - L.y, back = dx * c + dy * n, side = -dx * n + dy * c;
      expect(Math.abs(back - s.vee![0])).toBeLessThan(120);
      expect(Math.abs(side - s.vee![1])).toBeLessThan(120);
    }
    L.dead = true;
    w.ships = w.ships.filter((s) => !s.dead);
    // and one whose engines are shot out drops out of the lead too (it drifts; the V goes on)
    const crip = convoyLead(w, 'convoy')!;
    for (const x of crip.subs!) if (x.kind === 'engine') x.hp = 0;
    const next = convoyLead(w, 'convoy')!;
    const wp = next.wp;
    tick(g, 5);
    expect(crip.vee![0]).toBe(-300);
    expect(next).not.toBe(crip);
    expect(next.vee![0]).toBe(-300);
    expect(next.wp).toBeGreaterThanOrEqual(wp!);
    expect(Math.hypot(next.vx, next.vy)).toBeGreaterThan(30); // still flying the route
  });

  it('runs its waves in order, at least 20 s after each is beaten; a carrier jumps in for the last one and the convoy wins', () => {
    const g = newGame('mission', 4, 'breakwater'), w = g.world, m = g.mission!;
    // a stand-in for real pilots: nobody on our side can be destroyed
    for (const s of w.ships) if (s.team === 0) s.minHull = maxHull(s);
    const spawned: Record<string, number> = {}, cleared: Record<string, number> = {};
    for (let t = 0; t < 1500 && !g.over; t += STEP) {
      tickGame(g, {}, STEP);
      for (const k of Object.keys(m.flags)) {
        if (k[0] === 's' && !(k in spawned)) spawned[k] = w.t;
        if (k[0] === 'c' && !(k in cleared)) cleared[k] = w.t;
      }
      // keep the AI-only fight from stalling: finish off a wave's last stragglers
      if (Math.round(w.t * 60) % 600 === 0) for (const s of w.ships) if (s.team === 1 && s.group && w.ships.filter((o) => o.group === s.group).length <= 3) s.dead = true;
    }
    expect(Object.keys(spawned)).toEqual(['sw1', 'sw2', 'sw3', 'sw4', 'sw5', 'sw6', 'sw7']);
    for (let i = 2; i <= 6; i++) expect(spawned['sw' + i] - cleared['cw' + (i - 1)]).toBeGreaterThanOrEqual(19.9);
    expect(m.flags.fleet).toBeGreaterThan(spawned.sw7);
    expect(m.status).toBe('won');
    expect(m.objectives.convoy).toBe('done');
  }, 120_000);

  it('waves come in from several sides, spread their targets out, and part of them goes for the transports', () => {
    const g = newGame('mission', 6, 'breakwater'), w = g.world, m = g.mission!;
    for (const s of w.ships) if (s.team === 0) s.minHull = maxHull(s);
    const seen = new Set<string>();
    for (let t = 0; t < 700 && !m.flags.sw7; t += STEP) {
      tickGame(g, {}, STEP);
      for (const id of ['w1', 'w2', 'w3', 'w4', 'w5', 'w6']) {
        if (seen.has(id) || !m.flags['s' + id]) continue;
        seen.add(id);
        const L = convoyLead(w, 'convoy')!, foes = w.ships.filter((s) => s.group === id);
        const sides = new Set(foes.map((s) => Math.round(Math.atan2(s.y - L.y, s.x - L.x) / 0.7)));
        expect(sides.size, `${id}: groups round the convoy`).toBeGreaterThanOrEqual(2);
        tickGame(g, {}, STEP);
        const on = new Map<number, number>();
        for (const s of foes) on.set(s.tgt, (on.get(s.tgt) ?? 0) + 1);
        expect(Math.max(...on.values()), `${id}: most on one ship`).toBeLessThanOrEqual(4);
        expect(on.get(g.pid) ?? 0).toBeLessThanOrEqual(3);
        const convoy = foes.filter((s) => w.ships.some((o) => o.id === s.tgt && o.kind === 'transport')).length;
        expect(convoy / foes.length, `${id}: share after the transports`).toBeGreaterThan(0.2);
      }
      if (Math.round(w.t * 60) % 300 === 0) for (const s of w.ships) if (s.team === 1 && m.flags['s' + s.group] && w.t - m.flags['s' + s.group!] > 10) s.dead = true;
    }
    expect(seen.size).toBe(6);
  }, 60_000);

  it('lost wingmen only come back if they ejected in time', () => {
    const g = newGame('mission', 7, 'breakwater'), w = g.world, m = g.mission!;
    tick(g, 1);
    const lost = w.ships.filter((s) => s.team === 0 && s.kind === 'wing').map((s) => s.name);
    for (const s of w.ships) if (lost.includes(s.name)) s.minHull = undefined;
    for (const s of w.ships.filter((x) => lost.includes(x.name))) w.shots.push({ k: 'b', x: s.x, y: s.y, vx: s.vx, vy: s.vy, team: 1, o: -5, dmg: 5000, life: 1, tg: -1 });
    tick(g, 1);
    expect(w.ships.filter((s) => lost.includes(s.name))).toEqual([]);
    const gone = m.gone ?? [];
    expect(gone.length).toBeGreaterThan(1); // about half of 13
    expect(gone.length).toBeLessThan(12);
    for (let t = 0; t < 60 && !m.flags.cw1; t += STEP) { tickGame(g, {}, STEP); if (w.t > 16) for (const s of w.ships) if (s.team === 1) s.dead = true; }
    expect(m.flags.cw1).toBeDefined();
    expect(w.ships.filter((s) => lost.includes(s.name)).map((s) => s.name).sort()).toEqual(lost.filter((n) => !gone.includes(n)).sort());
  });

  it('transports have no shield generator, and no shield', () => {
    const g = newGame('mission', 1, 'breakwater');
    for (const s of g.world.ships.filter((x) => x.kind === 'transport')) {
      expect(s.subs!.map((x) => x.kind)).toEqual(['turret', 'engine']);
      expect(s.shield).toBe(0);
    }
  });

  it('one carrier jumps in between the convoy and the last wave; the transports wait behind her until every enemy is gone', () => {
    const g = newGame('mission', 5, 'breakwater'), w = g.world, m = g.mission!;
    for (const s of w.ships) if (s.team === 0) s.minHull = maxHull(s);
    const last = BREAKWATER.triggers.findIndex((t) => t.do.some((a) => a.t === 'spawn' && a.group === 'w7'));
    for (let i = 0; i < last; i++) m.fired[i] = true;
    m.flags.cw6 = -60;
    for (let t = 0; t < 90 && !m.flags.fleet; t += STEP) tickGame(g, {}, STEP);
    tick(g, 12);
    const L = convoyLead(w, 'convoy')!, big = w.ships.filter((s) => s.kind === 'bastion');
    expect(big.map((s) => s.name)).toEqual(['Resolute']);
    const ahead = (s: { x: number; y: number }) => (s.x - L.x) * Math.cos(L.a) + (s.y - L.y) * Math.sin(L.a);
    expect(ahead(big[0])).toBeGreaterThan(700);
    for (const s of w.ships) if (s.group === 'convoy') { expect(Math.hypot(s.vx, s.vy)).toBeLessThan(12); expect(ahead(s)).toBeLessThan(ahead(big[0]) - 300); }
    // one enemy left: they still wait
    const one = w.ships.find((s) => s.group === 'w7')!;
    one.minHull = maxHull(one); one.ai = false;
    for (const s of w.ships) if (s.team === 1 && s !== one) s.dead = true;
    tick(g, 10);
    expect(m.flags.out).toBeUndefined();
    one.dead = true;
    tick(g, 8);
    expect(m.status).toBe('won');
  }, 30_000);

  it('the convoy holds at the field edge while a wave is still on it', () => {
    const g = newGame('mission', 5, 'breakwater'), w = g.world, m = g.mission!;
    for (const s of w.ships) if (s.group === 'convoy' || s.id === g.pid) { s.minHull = maxHull(s); for (const x of s.subs ?? []) x.hp = x.max = 1e9; }
    // no escorts: wave 3 can't be beaten, so the convoy must stop at the edge of the field
    w.ships = w.ships.filter((s) => s.kind !== 'wing');
    for (let t = 0; t < 400; t += STEP) {
      tickGame(g, {}, STEP);
      if (!m.flags.sw3 && (m.flags.sw1 || m.flags.sw2)) for (const s of w.ships) if (s.team === 1) s.dead = true; // waves 1 and 2 go quickly
      if (m.flags.sw3) for (const s of w.ships) if (s.team === 1) s.minHull = maxHull(s); // wave 3 stays
    }
    const L = convoyLead(w, 'convoy')!;
    expect(m.flags.cw3).toBeUndefined();
    expect(L.wp).toBe(3);
    expect(Math.hypot(L.vx, L.vy)).toBeLessThan(5);
  }, 60_000);

  it('co-op: pilots start side by side where the player would, with the convoy and the allies', () => {
    const g = newCoop(3, [DEFAULT_LOADOUT, DEFAULT_LOADOUT, DEFAULT_LOADOUT], 'breakwater');
    expect(g.mode).toBe('coop');
    expect(g.mission?.id).toBe('breakwater');
    expect(g.players!.map((p) => p.name)).toEqual(['Kestrel', 'Wren', 'Merlin']);
    expect(g.world.ships.filter((s) => s.name === 'Kestrel')).toHaveLength(1);
    expect(g.world.ships.filter((s) => s.group === 'convoy')).toHaveLength(5);
    expect(g.world.ships.filter((s) => s.team === 0 && s.kind === 'wing')).toHaveLength(13);
    tick(g, 16);
    // wave 1 is bigger with three pilots (minPilots extras)
    const solo = newGame('mission', 3, 'breakwater');
    tick(solo, 16);
    expect(g.world.ships.filter((s) => s.group === 'w1').length).toBeGreaterThan(solo.world.ships.filter((s) => s.group === 'w1').length);
  });

  it('co-op: the host picks the mission; the server runs it', () => {
    const lobby = new Lobby('nv', () => 3, () => 0.5);
    const links = [loopback(), loopback()];
    const flush = () => { for (let i = 0; i < 3; i++) links.forEach((l) => l.flush()); };
    let code = '';
    links.forEach((l) => lobby.accept(l.a));
    const hooks = { room: (c: string) => { code = c; }, welcome: () => {}, refuse: () => {}, closed: () => {} };
    const host = new GuestNet(links[0].b, 'nv', DEFAULT_LOADOUT, hooks, { mission: 'breakwater' });
    flush();
    let seen: string | undefined;
    new GuestNet(links[1].b, 'nv', DEFAULT_LOADOUT, { ...hooks, lobby: (_n, _y, m) => { seen = m; } }, code);
    flush();
    expect(seen).toBe('breakwater'); // the joiner's card names the mission
    host.launch();
    flush();
    const g = [...lobby.rooms.values()][0].game!;
    expect(g.mission?.id).toBe('breakwater');
    expect(g.players).toHaveLength(2);
  });

  it('snapshots key asteroids by seed: a broken rock doesn\'t resend the field', () => {
    const g = newGame('mission', 3, 'breakwater'), w = g.world;
    const a = slim(g) as Record<string, unknown>;
    const r = w.rocks!.find((x) => x.r < 100)!;
    const i = w.rocks!.indexOf(r);
    w.rocks!.splice(i, 1);
    w.rocks!.push({ x: r.x, y: r.y, r: 40, seed: r.seed + 720720, vx: 3, vy: 0 });
    const b = slim(g), d = diff(a, b);
    expect(grow(patch(a, d))).toEqual(grow(b));
    // a chipped rock (same order): just its change
    w.rocks![0].hp = 50;
    const c = slim(g), d2 = diff(b, c);
    expect(JSON.stringify(d2).length).toBeLessThan(120);
    expect(grow(patch(b, d2))).toEqual(grow(c));
    expect(new Set(w.rocks!.map((x) => x.seed)).size).toBe(w.rocks!.length);
  });
});

describe('sharing targets out', () => {
  it('with every wingman gone, only a few hunt the pilot and the rest go for the transports', async () => {
    const { think } = await import('../src/ai/pilot'); const { createWorld, spawnShip } = await import('../src/sim/world'); const { HUNT } = await import('../src/sim/tuning');
    const w = createWorld(3), me = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me'); me.ai = false;
    const t = spawnShip(w, 'transport', 0, -3000, 0, 0, 'transport');
    const foes = Array.from({ length: 12 }, (_, i) => { const e = spawnShip(w, 'raider', 1, 900 + i * 60, i * 70, Math.PI, `r${i}`); e.hunt = 'escorts'; return e; });
    for (const e of foes) think(w, e, me, 1 / 60);
    expect(foes.filter((e) => e.tgt === me.id).length).toBe(HUNT.onPilot);
    expect(foes.filter((e) => e.tgt === t.id).length).toBe(12 - HUNT.onPilot);
  });
});
