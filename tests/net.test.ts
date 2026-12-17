import { describe, expect, it } from 'vitest';
import { dropPilot, newCoop, tickGame, type Game } from '../src/game/campaign';
import { diff, grow, loopback, patch, slim } from '../src/net/protocol';
import { GuestNet, HostNet, NET } from '../src/net/session';
import { STEP } from '../src/sim/step';
import { DEFAULT_LOADOUT } from '../src/sim/tuning';
import type { Command, Loadout } from '../src/sim/types';
import { byId } from '../src/sim/world';

const ION: Loadout = { gun: 'ion', msl: 'swarm' };

/** A host and a guest joined over an in-memory link, with a fake clock (ms) for the guest. */
function session(guestBuild = 'b1') {
  const { a, b, flush, jam, lossy } = loopback();
  const clock = { ms: 1000 };
  const st: { game?: Game; joinedInHook?: boolean; left: boolean; welcomed: number; refused?: string; closed: boolean } = { left: false, welcomed: -1, closed: false };
  const host = new HostNet(a, 'b1', {
    join: (l) => { st.joinedInHook = host.joined; st.game = newCoop(5, [DEFAULT_LOADOUT, l]); host.flush(st.game); return 1; },
    leave: () => { st.left = true; if (st.game) dropPilot(st.game, 1); },
  });
  const guest = new GuestNet(b, guestBuild, ION, {
    welcome: (s) => { st.welcomed = s; },
    refuse: (why) => { st.refused = why; },
    closed: () => { st.closed = true; },
  }, () => clock.ms);
  flush();
  /** one host step with the guest's command */
  const took: Command[] = [];
  const tick = () => { const g = st.game!, c = host.next(); took.push(c); const ev = tickGame(g, {}, STEP, [c]); host.after(g, ev); };
  /** one whole step on both sides: the guest sends, the host steps, the guest draws */
  const both = (cmd: Command = {}) => {
    guest.send(cmd); flush(); tick(); flush();
    clock.ms += STEP * 1000;
    return guest.frame(cmd);
  };
  return { host, guest, flush, st, tick, both, a, b, jam, lossy, clock, took };
}
const wren = (g: Game) => byId(g.world, g.players![1].id)!;
const speed = (g: Game) => Math.hypot(wren(g).vx, wren(g).vy);

describe('co-op over a link', () => {
  it('joins with the guest loadout; the guest flies its own ship, drawn where the host has it', () => {
    const { st, both } = session();
    expect(st.welcomed).toBe(1);
    // the host may start the game (and snapshot it) from inside the join hook: the guest counts as joined
    expect(st.joinedInHook).toBe(true);
    const g = st.game!, w0 = { ...wren(g) };
    expect(wren(g).gun).toBe('ion');
    let out;
    for (let i = 0; i < 90; i++) out = both({ thrust: 1 });
    expect(Math.hypot(wren(g).x - w0.x, wren(g).y - w0.y)).toBeGreaterThan(50);
    expect(out!.game.pid).toBe(g.players![1].id);
    const mine = byId(out!.game.world, out!.game.pid)!;
    // the guest is drawn in the present: within a step or two of the host's ship
    expect(Math.hypot(mine.x - wren(g).x, mine.y - wren(g).y)).toBeLessThan(15);
  });

  it('loses nothing when every other fast packet is dropped: commands come again in the next packets', () => {
    const lossy = session(), clean = session();
    lossy.lossy(2);
    for (let i = 0; i < 120; i++) { lossy.both({ thrust: 1 }); clean.both({ thrust: 1 }); }
    expect(speed(lossy.st.game!)).toBeGreaterThan(speed(clean.st.game!) * 0.9);
  });

  it('never loses a one-shot action, even when commands pile up', () => {
    const { host, guest, flush } = session();
    guest.send({ thrust: 1, missile: true });
    for (let i = 0; i < NET.maxQueue + 3; i++) guest.send({ thrust: 1 });
    flush();
    expect(host.next().missile).toBe(true);
    for (let i = 0; i < NET.maxQueue + 3; i++) expect(host.next().missile).toBeUndefined();
    guest.send({ thrust: 0.5, cm: true });
    flush();
    expect(host.next()).toMatchObject({ thrust: 0.5, cm: true });
    // nothing new: the held controls go on, the one-shot doesn't repeat
    const again = host.next();
    expect(again).toMatchObject({ thrust: 0.5 });
    expect(again.cm).toBeUndefined();
  });

  it('diffs snapshots: patching gives back the exact slimmed game, in much less', () => {
    const g = newCoop(9, [DEFAULT_LOADOUT, DEFAULT_LOADOUT]);
    let prev = slim(g), total = 0, whole = 0;
    for (let i = 0; i < 600; i++) {
      tickGame(g, { fire: true, thrust: 0.6, turn: Math.sin(i / 40) }, STEP, [{ fire: true }]);
      if (i % 3) continue;
      const cur = slim(g), d = diff(prev, cur);
      // same game (a key that comes back may sit in another place in its object: order means nothing here)
      expect(patch(JSON.parse(JSON.stringify(prev)), JSON.parse(JSON.stringify(d)))).toEqual(cur);
      total += JSON.stringify(d).length; whole += JSON.stringify(cur).length;
      prev = cur;
    }
    expect(total).toBeLessThan(whole * 0.6);
    // and back to the game: positions to 0.1, AI memory gone
    const back = grow(slim(g)) as Game;
    for (const s of g.world.ships) {
      const t = byId(back.world, s.id)!;
      expect(Math.abs(t.x - s.x)).toBeLessThanOrEqual(0.05);
      expect(Math.abs(t.a - s.a)).toBeLessThanOrEqual(0.0005);
      expect(t.jit).toBeUndefined();
    }
    expect(back.players).toEqual(g.players);
  });

  it('keeps decoding when snapshots are lost (each diff is from one the guest confirmed)', () => {
    const { st, both, lossy } = session();
    for (let i = 0; i < 30; i++) both();
    lossy(3);
    let out;
    for (let i = 0; i < 120; i++) out = both({ thrust: 1 });
    const shown = new Set(out!.game.world.ships.map((s) => s.id));
    for (const s of st.game!.world.ships) expect(shown.has(s.id)).toBe(true);
    expect(out!.game.world.t).toBeGreaterThan(st.game!.world.t - 0.5);
  });

  it('draws other ships between two real snapshots: no jumps when snapshots arrive', () => {
    const { both } = session();
    let lastX: number | undefined, worst = 0;
    for (let i = 0; i < 180; i++) {
      const out = both();
      const lark = out?.game.world.ships.find((s) => s.name === 'Lark');
      if (lark && lastX !== undefined && i > 20) worst = Math.max(worst, Math.abs(lark.x - lastX));
      if (lark) lastX = lark.x;
    }
    // a wingman moves at most ~6 m a step; a snap back would be far more
    expect(worst).toBeLessThan(12);
  });

  it('draws the guest\'s own bolts the moment it fires, from its guns', () => {
    const { both } = session();
    for (let i = 0; i < 20; i++) both();
    const out = both({ fire: true })!;
    const me = byId(out.game.world, out.game.pid)!;
    const mine = out.game.world.shots.filter((m) => m.o === me.id);
    expect(mine.length).toBeGreaterThan(0);
    expect(Math.hypot(mine[0].x - me.x, mine[0].y - me.y)).toBeLessThan(60);
    expect(out.ev.some((e) => e.t === 'fire' && e.id === me.id)).toBe(true);
    // the host's copy of the same shot is not played again later
    let more = 0;
    for (let i = 0; i < 30; i++) more += both()!.ev.filter((e) => e.t === 'fire' && e.id === me.id).length;
    expect(more).toBe(0);
  });

  it('tells the host how far behind it sees others (lag compensation)', () => {
    const { both, took } = session();
    for (let i = 0; i < 90; i++) both();
    const lag = Math.max(...took.slice(30).map((c) => c.lag ?? 0));
    expect(lag).toBeGreaterThan(0.05);
    expect(lag).toBeLessThan(0.5);
  });

  it('holds a snapshot back while the link is busy, then sends the latest', () => {
    const { st, guest, flush, tick, jam, clock } = session();
    for (let i = 0; i < 6; i++) { tick(); flush(); }
    jam(true);
    const t0 = st.game!.world.t;
    for (let i = 0; i < NET.snapEvery * 5; i++) { tick(); flush(); }
    clock.ms += 1000;
    expect(guest.frame({})!.game.world.t).toBeLessThanOrEqual(t0 + 0.01);
    jam(false);
    tick(); flush();
    expect(guest.frame({})!.game.world.t).toBeGreaterThan(t0 + 0.2);
  });

  it('turns a departed guest ship into an AI wingman', () => {
    const { st, a } = session();
    const id = st.game!.players![1].id;
    a.close();
    expect(st.left).toBe(true);
    expect(st.game!.players).toHaveLength(1);
    expect(byId(st.game!.world, id)?.ai).toBe(true);
  });

  it('refuses a guest on a different build', () => {
    const { st } = session('b2');
    expect(st.refused).toContain('b1');
    expect(st.game).toBeUndefined();
  });
});
