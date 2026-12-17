import { describe, expect, it } from 'vitest';
import { joinPilot, newCoop, newGame, tickGame, type Game } from '../src/game/campaign';
import { bayPos } from '../src/sim/capital';
import { STEP } from '../src/sim/step';
import { DEFAULT_LOADOUT, LAG_COMP, OPENING } from '../src/sim/tuning';
import { step } from '../src/sim/step';
import { createWorld } from '../src/sim/world';
import type { Command, Ship } from '../src/sim/types';
import { byId, nearestHostile, spawnShip } from '../src/sim/world';

const L = [DEFAULT_LOADOUT, DEFAULT_LOADOUT];
const pilotShip = (g: Game, i: number): Ship => byId(g.world, g.players![i].id)!;
const carrier = (g: Game): Ship => g.world.ships.find((s) => s.kind === 'carrier')!;

/** A quiet co-op game: no enemies and no next wave, so only what the test does happens. */
function quiet(seed = 7): Game {
  const g = newCoop(seed, L);
  g.world.ships = g.world.ships.filter((s) => s.team === 0);
  g.waveT = 1e9;
  return g;
}
function run(g: Game, secs: number, host: Command = {}, guest: Command = {}): void {
  for (let t = 0; t < secs; t += STEP) tickGame(g, host, STEP, [guest]);
}
/** Shoot a ship down through the normal damage path: a hostile bolt sitting on it. */
function shootDown(g: Game, s: Ship): void {
  g.world.shots.push({ k: 'b', x: s.x, y: s.y, vx: 0, vy: 0, team: 1, o: -1, dmg: 1e6, life: 1, tg: -1 });
  run(g, STEP);
}

describe('co-op', () => {
  it('radio calls go to the right pilot: everyone for the waves, the one who did it otherwise', () => {
    const solo = newGame('skirmish', 3), duo = newCoop(3, L);
    expect(solo.comms[0].text).toMatch(/, Kestrel\. Get your bearings/);
    expect(duo.comms[0].text).toMatch(/, Kestrel and Wren\. Get your bearings/);
    for (let t = 0; t < 5.5; t += STEP) { tickGame(solo, {}, STEP); tickGame(duo, {}, STEP, [{}]); }
    expect(solo.comms.at(-1)!.text).toMatch(/^Kestrel, Ashen Reach/);
    expect(duo.comms.at(-1)!.text).toMatch(/^Kestrel and Wren, Ashen Reach/);
    // Wren orders the wing: the replies that name a pilot name Wren
    const g = quiet();
    run(g, STEP, {}, { order: 'form' });
    run(g, 2);
    // only Wren's own wingman (co-op splits the wing) answers, and only it took the order
    const replies = g.comms.filter((c) => c.who === 'Lark' || c.who === 'Vane');
    expect(replies.length).toBe(1);
    const mine = g.world.ships.find((s) => s.name === replies[0].who)!, other = g.world.ships.find((s) => (s.name === 'Lark' || s.name === 'Vane') && s !== mine)!;
    expect(mine.wingOf).toBe('Wren');
    expect(other.wingOf).toBe('Kestrel');
    for (const c of replies) expect(c.text).not.toMatch(/Kestrel|\{you\}/);
    // kills: whoever scores is the one Control congratulates
    const k = quiet();
    for (let i = 0; i < 40; i++) {
      const r = spawnShip(k.world, 'raider', 1, 0, 9000 + i * 200, 0, `R${i}`);
      k.world.shots.push({ k: 'b', x: r.x, y: r.y, vx: 0, vy: 0, team: 0, o: pilotShip(k, 1).id, dmg: 1e6, life: 1, tg: -1 });
      run(k, 0.05);
    }
    const said = k.comms.filter((c) => /kill|Splash/.test(c.text)).map((c) => c.text);
    expect(said.some((t) => t.includes('Wren'))).toBe(true);
    expect(said.some((t) => t.includes('Kestrel'))).toBe(false);
  });

  it('the AI wing splits between the pilots and each part forms up on its own pilot', () => {
    const g = newCoop(3, [DEFAULT_LOADOUT, DEFAULT_LOADOUT], 'breakwater');
    run(g, 6);
    const wing = g.world.ships.filter((s) => s.team === 0 && s.ai && s.kind === 'wing' && !s.escort);
    const kes = wing.filter((s) => s.wingOf === 'Kestrel'), wren = wing.filter((s) => s.wingOf === 'Wren');
    expect(kes.length + wren.length).toBe(wing.length);
    expect(Math.abs(kes.length - wren.length)).toBeLessThanOrEqual(1);
    // each part sits nearer its own pilot (the pilots idle 140 m apart; give the wing time to settle)
    const ps = (n: string) => g.world.ships.find((s) => s.name === n && !s.ai)!;
    pilotShip(g, 1).x += 2500; // Wren drifts off on their own
    run(g, 20);
    const near = (s: { x: number; y: number }, p: { x: number; y: number }) => Math.hypot(s.x - p.x, s.y - p.y);
    for (const s of wren) if (!s.dead) expect(near(s, ps('Wren'))).toBeLessThan(near(s, ps('Kestrel')));
    // a third pilot joins: they get a share too
    joinPilot(g, DEFAULT_LOADOUT);
    run(g, STEP);
    expect(g.world.ships.filter((s) => s.wingOf === 'Merlin').length).toBeGreaterThanOrEqual(2);
  });

  it('starts calm: wave 1 jumps in after the opening seconds, ahead of the launch', () => {
    for (const g of [newGame('skirmish', 3), newCoop(3, L)]) {
      const foes = () => g.world.ships.filter((s) => s.team === 1);
      expect(foes()).toHaveLength(0);
      const others = g.players ? [{}] : undefined;
      for (let t = 0; t < OPENING.secs - 0.1; t += STEP) tickGame(g, {}, STEP, others);
      expect(foes()).toHaveLength(0);
      for (let t = 0; t < 0.3; t += STEP) tickGame(g, {}, STEP, others);
      expect(g.wave).toBe(1);
      expect(foes().length).toBeGreaterThan(0);
      // in front of the launch heading
      const p = byId(g.world, g.pid)!, f = foes()[0], a = g.open!.a;
      expect((f.x - p.x) * Math.cos(a) + (f.y - p.y) * Math.sin(a)).toBeGreaterThan(300);
    }
  });

  it('starts two human pilots off the carrier, with the AI wing and a bigger first wave', () => {
    const g = newCoop(3, L);
    expect(g.mode).toBe('coop');
    expect(g.players!.map((p) => p.name)).toEqual(['Kestrel', 'Wren']);
    expect(g.pid).toBe(g.players![0].id);
    for (let i = 0; i < 2; i++) expect(pilotShip(g, i)).toMatchObject({ kind: 'fighter', ai: false, assist: false });
    expect(carrier(g).name).toBe('Halcyon');
    expect(g.world.ships.filter((s) => s.kind === 'wing')).toHaveLength(2);
    const solo = newGame('skirmish', 3);
    for (let t = 0; t < OPENING.secs + 0.2; t += STEP) { tickGame(g, {}, STEP, [{}]); tickGame(solo, {}, STEP); }
    expect(g.world.ships.filter((s) => s.team === 1).length).toBeGreaterThan(solo.world.ships.filter((s) => s.team === 1).length);
    expect(solo.players).toBeUndefined();
  });

  it('flies each pilot from their own command', () => {
    const g = quiet();
    const h0 = { ...pilotShip(g, 0) }, g0 = { ...pilotShip(g, 1) };
    run(g, 1, {}, { thrust: 1 });
    const h = pilotShip(g, 0), w = pilotShip(g, 1);
    expect(Math.hypot(w.x - g0.x, w.y - g0.y)).toBeGreaterThan(100);
    expect(Math.hypot(h.x - h0.x, h.y - h0.y)).toBeLessThan(20);
  });

  it('ejects a downed pilot into a pod that nothing targets or hits', () => {
    const g = quiet();
    shootDown(g, pilotShip(g, 1));
    const pod = pilotShip(g, 1);
    expect(pod.kind).toBe('pod');
    expect(g.players![1].downs).toBe(1);
    expect(g.over).toBe(false);
    // a raider sitting next to the pod picks the host, not the pod; its bolts pass the pod by
    const r = spawnShip(g.world, 'raider', 1, pod.x + 50, pod.y, Math.PI, 'Raider');
    expect(nearestHostile(g.world, r)?.kind).not.toBe('pod');
    g.world.shots.push({ k: 'b', x: pod.x, y: pod.y, vx: 0, vy: 0, team: 1, o: r.id, dmg: 1e6, life: 1, tg: -1 });
    g.world.ships = g.world.ships.filter((s) => s.team === 0);
    run(g, 0.1);
    expect(pilotShip(g, 1).kind).toBe('pod');
  });

  it('scoop the pod up, land it on the carrier and the pilot relaunches', () => {
    const g = quiet();
    shootDown(g, pilotShip(g, 1));
    const pod = pilotShip(g, 1), host = pilotShip(g, 0);
    // fly over the pod slowly: it's scooped up and trails behind on the tow line
    host.x = pod.x + 20; host.y = pod.y; host.vx = pod.vx; host.vy = pod.vy;
    // it's reeled onto the line: no jump on pickup
    let px = pod.x, py = pod.y, jump = 0;
    for (let i = 0; i < 6; i++) { tickGame(g, {}, STEP, [{}]); jump = Math.max(jump, Math.hypot(pod.x - px - pod.vx * STEP, pod.y - py - pod.vy * STEP)); px = pod.x; py = pod.y; }
    expect(jump).toBeLessThan(12);
    expect(pod.tow).toBe(host.id);
    expect(g.comms.some((m) => m.text.includes('in tow'))).toBe(true);
    run(g, 1, { thrust: 1 });
    expect(Math.hypot(pod.x - host.x, pod.y - host.y)).toBeLessThan(60);
    // land on the runway: the pod is delivered and Wren relaunches in a fresh Heron on the deck
    const c = carrier(g), [bx, by] = bayPos(c);
    host.x = bx; host.y = by; host.vx = c.vx; host.vy = c.vy;
    run(g, 0.2);
    const wren = pilotShip(g, 1);
    expect(wren.kind).toBe('fighter');
    expect(wren.name).toBe('Wren');
    expect(g.world.ships.some((s) => s.kind === 'pod')).toBe(false);
    expect(Math.hypot(wren.x - c.x, wren.y - c.y)).toBeLessThan(800);
  });

  it('is over when both pilots are in pods, or when the carrier is lost', () => {
    const g = quiet();
    shootDown(g, pilotShip(g, 1));
    expect(g.over).toBe(false);
    shootDown(g, pilotShip(g, 0));
    expect(g.over).toBe(true);
    expect(g.pid).toBe(g.players![0].id);
    expect(pilotShip(g, 0).kind).toBe('pod');

    const h = quiet();
    // a capital takes a moving bolt on its plating (a still one never gets through the deck)
    const c = carrier(h);
    c.hull = 1;
    h.world.shots.push({ k: 'b', x: c.x, y: c.y, vx: 600, vy: 0, team: 1, o: -1, dmg: 1e6, life: 1, tg: -1 });
    run(h, 0.5);
    expect(h.over).toBe(true);
    expect(h.endText).toContain('Halcyon');
  });

  it('is deterministic and survives a JSON round trip (it goes over the network)', () => {
    const a = newCoop(11, L), b = newCoop(11, L);
    for (let i = 0; i < 600; i++) {
      const c: Command = { thrust: 1, turn: Math.sin(i / 40), fire: i % 3 === 0 };
      tickGame(a, c, STEP, [{ thrust: 0.5, fire: true }]);
      tickGame(b, c, STEP, [{ thrust: 0.5, fire: true }]);
    }
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const copy = JSON.parse(JSON.stringify(a)) as Game;
    tickGame(a, {}, STEP, [{}]); tickGame(copy, {}, STEP, [{}]);
    expect(JSON.stringify(copy)).toBe(JSON.stringify(a));
  });

  it('lag compensation: a network pilot\'s bolts hit fighters where that pilot saw them', () => {
    const shoot = (lag: number | undefined) => {
      const w = createWorld(1);
      w.planet.gm = 0; w.planet.x = 1e6;
      const r = spawnShip(w, 'raider', 1, 0, 0, 0, 'Raider');
      r.vx = 300; r.ai = false; r.assist = false;
      // a still bolt where the raider was 0.2 s ago (60 m behind it), as a lagging pilot saw it
      w.shots.push({ k: 'b', x: -60, y: 0, vx: 0, vy: 0, team: 0, o: -1, dmg: 5, life: 1, tg: -1, ...(lag ? { lag } : {}) });
      return step(w, {}, STEP).some((e) => (e.t === 'hit' || e.t === 'shd') && e.id === r.id);
    };
    expect(shoot(undefined)).toBe(false);
    expect(shoot(0.2)).toBe(true);
    // Command.lag reaches the pilot's bolts, capped
    const w = createWorld(2);
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'Wren');
    p.ai = false;
    step(w, { [p.id]: { fire: true, lag: 5 } }, STEP);
    expect(w.shots.find((m) => m.o === p.id)?.lag).toBe(LAG_COMP.max);
  });
});
