import { describe, expect, it } from 'vitest';
import { COOP_NAMES, newCoop, tickGame, type Game } from '../src/game/campaign';
import { cleanCode, diff, grow, loopback, patch, slim } from '../src/net/protocol';
import { Lobby, Seat } from '../src/net/room';
import { GuestNet, NET } from '../src/net/session';
import { STEP } from '../src/sim/step';
import { COOP, DEFAULT_LOADOUT } from '../src/sim/tuning';
import type { Command, Loadout } from '../src/sim/types';
import { byId, maxHull } from '../src/sim/world';
import { wrapA } from '../src/sim/math';

const ION: Loadout = { gun: 'ion', msl: 'swarm' };
const NV = 'net1';

/** A game server (lobby) and players joined to it over in-memory links, with a fake clock (ms) for players. */
function server() {
  let seed = 5, r = 0;
  const lobby = new Lobby(NV, () => seed++, () => ((r = (r * 9301 + 49297) % 233280) / 233280));
  const clock = { ms: 1000 };
  const links: ReturnType<typeof loopback>[] = [];
  const flush = () => { for (let i = 0; i < 3; i++) links.forEach((l) => l.flush()); };
  /** a player connects; `code` joins that room, none opens one */
  const player = (code?: string, loadout: Loadout = DEFAULT_LOADOUT, build = NV) => {
    const l = loopback();
    links.push(l);
    lobby.accept(l.a);
    const st: { code?: string; name?: string; refused?: string; closed: boolean; lobby?: { names: string[]; you: number; mission?: string } } = { closed: false };
    const net = new GuestNet(l.b, build, loadout, {
      room: (c) => { st.code = c; },
      lobby: (names, you, mission) => { st.lobby = { names, you, mission }; },
      welcome: (n) => { st.name = n; },
      refuse: (why) => { st.refused = why; },
      closed: () => { st.closed = true; },
    }, code, () => clock.ms);
    flush();
    return { net, st, link: l };
  };
  const room = () => [...lobby.rooms.values()][0];
  const game = () => room().game!;
  /** one whole step: every player sends, the server steps, every player draws */
  const both = (cmds: Command[] = [], ps: { net: GuestNet }[] = []) => {
    ps.forEach((p, i) => p.net.send(cmds[i] ?? {}));
    flush();
    lobby.step();
    flush();
    clock.ms += STEP * 1000;
    return ps.map((p, i) => p.net.frame(cmds[i] ?? {}));
  };
  return { lobby, player, room, game, both, flush, clock, links };
}
const ship = (g: Game, name: string) => byId(g.world, g.players!.find((p) => p.name === name)!.id)!;
const speed = (g: Game, name: string) => Math.hypot(ship(g, name).vx, ship(g, name).vy);

/** Two players in a started game. */
function pair() {
  const s = server();
  const a = s.player();
  const b = s.player(a.st.code, ION);
  a.net.launch();
  s.flush();
  return { ...s, a, b, two: (ca: Command = {}, cb: Command = {}) => s.both([ca, cb], [a, b]) };
}

describe('co-op game server', () => {
  it('opens a room with a code; everyone in it sees who\'s there; the host launches', () => {
    const s = server();
    const a = s.player();
    expect(cleanCode(a.st.code!)).toBe(a.st.code);
    expect(a.st.lobby).toEqual({ names: ['Kestrel'], you: 0 });
    const b = s.player(a.st.code, ION);
    expect(a.st.lobby).toEqual({ names: ['Kestrel', 'Wren'], you: 0 });
    expect(b.st.lobby).toEqual({ names: ['Kestrel', 'Wren'], you: 1 });
    b.net.launch(); // only the host can
    s.flush();
    expect(s.room().game).toBeUndefined();
    a.net.launch();
    s.flush();
    expect(a.st.name).toBe('Kestrel');
    expect(b.st.name).toBe('Wren');
    expect(ship(s.game(), 'Wren').gun).toBe('ion');
  });

  it('a joining pilot flies their own ship, drawn where the server has it', () => {
    const { game, two } = pair();
    const g = game(), w0 = { ...ship(g, 'Wren') };
    let out;
    for (let i = 0; i < 90; i++) out = two({}, { thrust: 1 })[1];
    expect(Math.hypot(ship(g, 'Wren').x - w0.x, ship(g, 'Wren').y - w0.y)).toBeGreaterThan(50);
    const mine = byId(out!.game.world, out!.game.pid)!;
    expect(mine.name).toBe('Wren');
    // drawn in the present: within a step or two of the server's ship
    expect(Math.hypot(mine.x - ship(g, 'Wren').x, mine.y - ship(g, 'Wren').y)).toBeLessThan(15);
  });

  it('refuses a wrong version, an unknown code and a full room', () => {
    const s = server();
    expect(s.player(undefined, DEFAULT_LOADOUT, 'old').st.refused).toContain('Reload');
    expect(s.player('ZZZZZ').st.refused).toContain('ZZZZZ');
    const a = s.player();
    for (let i = 1; i < COOP.maxPilots; i++) expect(s.player(a.st.code).st.lobby?.you).toBe(i);
    expect(s.player(a.st.code).st.refused).toContain('full');
  });

  it('runs four pilots with bigger waves', () => {
    const s = server();
    const a = s.player();
    for (let i = 1; i < 4; i++) s.player(a.st.code);
    a.net.launch();
    s.flush();
    const g = s.game();
    expect(g.players!.map((p) => p.name)).toEqual(COOP_NAMES.slice(0, 4));
    const foes = (n: number) => {
      const c = newCoop(5, Array(n).fill(DEFAULT_LOADOUT));
      for (let t = 0; t < 5.5; t += 1 / 60) tickGame(c, {}, 1 / 60, Array(n - 1).fill({}));
      return c.world.ships.filter((x) => x.team === 1).length;
    };
    expect(foes(4)).toBeGreaterThan(foes(2));
  });

  it('when a pilot leaves their ship joins the wing; anyone may leave, even who opened it; empty rooms close', () => {
    const { lobby, a, b, game, two } = pair();
    const kid = ship(game(), 'Kestrel').id;
    a.link.a.close();
    expect(game().players!.map((p) => p.name)).toEqual(['Wren']);
    expect(byId(game().world, kid)?.ai).toBe(true);
    for (let i = 0; i < 10; i++) two();
    expect(b.st.closed).toBe(false);
    b.link.a.close();
    expect(lobby.rooms.size).toBe(0);
  });

  it('the host can launch alone; later pilots fly straight into the game', () => {
    const s = server();
    const a = s.player();
    a.net.launch();
    s.flush();
    expect(s.game().players!.map((p) => p.name)).toEqual(['Kestrel']);
    const b = s.player(a.st.code);
    expect(b.st.name).toBe('Wren');
    expect(b.st.lobby).toBeUndefined();
  });

  it('if the host leaves before launch, the next in line hosts', () => {
    const s = server();
    const a = s.player(), b = s.player(a.st.code), c = s.player(a.st.code);
    a.link.a.close();
    s.flush();
    expect(b.st.lobby).toEqual({ names: ['Kestrel', 'Wren'], you: 0 });
    expect(c.st.lobby?.you).toBe(1);
    b.net.launch();
    s.flush();
    expect([b.st.name, c.st.name]).toEqual(['Kestrel', 'Wren']);
  });

  it('a late pilot takes the first free callsign', () => {
    const s = server();
    const a = s.player();
    const b = s.player(a.st.code);
    a.net.launch();
    s.flush();
    a.link.a.close();
    expect(b.st.name).toBe('Wren');
    const c = s.player(a.st.code);
    expect(c.st.name).toBe('Kestrel');
  });

  it('anyone can relaunch an ended game, for the whole room', () => {
    const { game, a, b, two } = pair();
    game().over = true;
    two();
    b.net.again();
    for (let i = 0; i < 5; i++) two();
    expect(game().over).toBe(false);
    expect(game().world.t).toBeLessThan(1);
    expect(a.st.name).toBe('Kestrel');
  });

  it('loses nothing when every other fast packet is dropped: commands come again in the next packets', () => {
    const lossy = pair(), clean = pair();
    lossy.links.forEach((l) => l.lossy(2));
    for (let i = 0; i < 120; i++) { lossy.two({}, { thrust: 1 }); clean.two({}, { thrust: 1 }); }
    expect(speed(lossy.game(), 'Wren')).toBeGreaterThan(speed(clean.game(), 'Wren') * 0.9);
  });

  it('never loses a one-shot action, even when commands pile up', () => {
    const { a, b, flush } = loopback();
    const seat = new Seat(a, DEFAULT_LOADOUT, () => {});
    const send = (s: number, c: Command[]) => { b.sendFast!({ t: 'cmd', s, c, ack: 0 }); flush(); };
    send(1, [{ thrust: 1, missile: true }]);
    for (let i = 2; i < NET.maxQueue + 5; i++) send(i, [{ thrust: 1 }]);
    expect(seat.next().missile).toBe(true);
    for (let i = 0; i < NET.maxQueue + 3; i++) expect(seat.next().missile).toBeUndefined();
    send(NET.maxQueue + 5, [{ thrust: 0.5, cm: true }]);
    expect(seat.next()).toMatchObject({ thrust: 0.5, cm: true });
    const again = seat.next();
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
      expect(patch(JSON.parse(JSON.stringify(prev)), JSON.parse(JSON.stringify(d)))).toEqual(cur);
      total += JSON.stringify(d).length; whole += JSON.stringify(cur).length;
      prev = cur;
    }
    expect(total).toBeLessThan(whole * 0.6);
    const back = grow(slim(g)) as Game;
    for (const s of g.world.ships) {
      const t = byId(back.world, s.id)!;
      expect(Math.abs(t.x - s.x)).toBeLessThanOrEqual(0.05);
      expect(Math.abs(t.a - s.a)).toBeLessThanOrEqual(0.0005);
      expect(t.jit).toBeUndefined();
    }
    expect(back.players).toEqual(g.players);
  });

  it('keeps decoding when snapshots are lost (each diff is from one the player confirmed)', () => {
    const { game, two, links } = pair();
    for (let i = 0; i < 30; i++) two();
    links.forEach((l) => l.lossy(3));
    let out;
    for (let i = 0; i < 120; i++) out = two({}, { thrust: 1 })[1];
    const shown = new Set(out!.game.world.ships.map((s) => s.id));
    for (const s of game().world.ships) expect(shown.has(s.id)).toBe(true);
    expect(out!.game.world.t).toBeGreaterThan(game().world.t - 0.5);
  });

  it('draws other ships between two real snapshots: no jumps when snapshots arrive', () => {
    const { two } = pair();
    let lastX: number | undefined, worst = 0;
    for (let i = 0; i < 180; i++) {
      const lark = two()[1]?.game.world.ships.find((s) => s.name === 'Lark');
      if (lark && lastX !== undefined && i > 20) worst = Math.max(worst, Math.abs(lark.x - lastX));
      if (lark) lastX = lark.x;
    }
    expect(worst).toBeLessThan(12);
  });

  it('draws a player\'s own bolts the moment they fire, from their guns', () => {
    const { two } = pair();
    for (let i = 0; i < 20; i++) two();
    const out = two({}, { fire: true })[1]!;
    const me = byId(out.game.world, out.game.pid)!;
    const mine = out.game.world.shots.filter((m) => m.o === me.id);
    expect(mine.length).toBeGreaterThan(0);
    expect(Math.hypot(mine[0].x - me.x, mine[0].y - me.y)).toBeLessThan(60);
    expect(out.ev.some((e) => e.t === 'fire' && e.id === me.id)).toBe(true);
    // the server's copy of the same shot is not played again later
    let more = 0;
    for (let i = 0; i < 30; i++) more += two()[1]!.ev.filter((e) => e.t === 'fire' && e.id === me.id).length;
    expect(more).toBe(0);
  });

  it('tells the server how far behind it sees others (lag compensation)', () => {
    const { game, two } = pair();
    let lag = 0;
    for (let i = 0; i < 90; i++) { two(); if (i > 30) lag = Math.max(lag, ship(game(), 'Wren').lag ?? 0); }
    expect(lag).toBeGreaterThan(0.05);
    expect(lag).toBeLessThan(0.5);
  });

  it('holds a snapshot back while the link is busy, then sends the latest', () => {
    const { lobby, b, game, flush, links, clock } = pair();
    for (let i = 0; i < 6; i++) { lobby.step(); flush(); }
    links[1].jam(true);
    const t0 = game().world.t;
    for (let i = 0; i < NET.snapEvery * 5; i++) { lobby.step(); flush(); }
    clock.ms += 1000;
    expect(b.net.frame({})!.game.world.t).toBeLessThanOrEqual(t0 + 0.01);
    links[1].jam(false);
    lobby.step(); flush();
    expect(b.net.frame({})!.game.world.t).toBeGreaterThan(t0 + 0.2);
  });
});

describe('own ship on a choppy link', () => {
  it('a correction turns the nose smoothly instead of snapping it', () => {
    const s = server();
    const a = s.player(), b = s.player(a.st.code);
    a.net.launch();
    s.flush();
    let r = 7, prev: number | undefined, prevD = 0, worst = 0;
    const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < 60 * 30; i++) {
      for (const pl of s.game().players!) { const sh = byId(s.game().world, pl.id); if (sh) sh.minHull = maxHull(sh); }
      const cb: Command = { thrust: 1, turn: Math.sin(i / 50) };
      a.net.send({}); b.net.send(cb);
      if (rnd() >= 0.3) s.flush(); // 30% of the time messages bunch up and arrive late
      s.lobby.step();
      if (rnd() >= 0.3) s.flush();
      s.clock.ms += STEP * 1000;
      a.net.frame({});
      const f = b.net.frame(cb);
      if (!f) continue;
      const me = byId(f.game.world, f.game.pid)!, d = prev === undefined ? 0 : wrapA(me.a - prev);
      if (i > 300) worst = Math.max(worst, Math.abs(d - prevD));
      prevD = d; prev = me.a;
    }
    expect(worst * 180 / Math.PI).toBeLessThan(5); // was up to ~20 deg in one frame
  });
});
