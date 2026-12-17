// The game server's rooms (DOM-free: the server (server/main.ts) and tests drive it over Links).
// A player says hello: with no code it opens a room (and gets the code to share), with a code it joins that room.
// A room's game starts when its second pilot arrives; later pilots launch into it from the carrier, up to
// COOP.maxPilots. The server steps every room's game at 60 Hz: each pilot's numbered commands (one per step;
// each packet repeats the last few, so losses don't matter) in, snapshots out (as changes from one the player
// confirmed, on the lane that may drop) plus the events (reliable). Anyone can relaunch an ended game.
import { dropPilot, type Game, joinPilot, newCoop, tickGame } from '../game/campaign';
import { STEP } from '../sim/step';
import { COOP } from '../sim/tuning';
import type { Command, Loadout, SimEvent } from '../sim/types';
import { diff, type Link, type Msg, newCode, packEvents, sendFast, slim } from './protocol';
import { NET } from './session';

/** Command fields that happen once (a press), not held: never dropped or repeated. */
const ONE_SHOT = ['missile', 'cm', 'tgt', 'ets', 'order', 'dodge'] as const;
const held = (c: Command): Command => {
  const h = { ...c };
  for (const k of ONE_SHOT) delete h[k];
  return h;
};

/** One player's connection to a room: their command queue and what they've been sent. */
export class Seat {
  name?: string;
  private q: { s: number; c: Command }[] = [];
  private queued = 0;
  private last: Command = {};
  private ack = 0;
  private ev: SimEvent[] = [];
  private n = 0;
  private due = false;
  private snapN = 0;
  private guestAck = 0;
  private hist = new Map<number, unknown>();
  /** snapshots held back because the link was still busy (stats) */
  skipped = 0;

  constructor(readonly link: Link, readonly loadout: Loadout, onAgain: () => void) {
    link.onMsg((m: Msg) => {
      if (m.t === 'cmd') {
        const first = m.s - m.c.length + 1;
        m.c.forEach((c, i) => { if (first + i > this.queued) { this.q.push({ s: first + i, c }); this.queued = first + i; } });
        if (m.ack > this.guestAck && this.hist.has(m.ack)) this.guestAck = m.ack;
      } else if (m.t === 'ping') sendFast(link, { t: 'pong', at: m.at });
      else if (m.t === 'again') onAgain();
    });
  }

  /** A game started (or they joined one): their callsign; the next snapshot is a whole one. */
  welcome(name: string): void {
    this.name = name;
    this.hist.clear();
    this.guestAck = 0;
    this.q = [];
    this.last = {};
    this.ev = [];
    this.due = true;
    this.link.send({ t: 'welcome', name });
  }

  /** This pilot's command for this step: the next one queued, or (none arrived yet) the last held controls. */
  next(): Command {
    while (this.q.length > NET.maxQueue) {
      const drop = this.q.shift()!, into = this.q[0].c;
      for (const k of ONE_SHOT) if (drop.c[k] !== undefined && into[k] === undefined) (into as Record<string, unknown>)[k] = drop.c[k];
    }
    const m = this.q.shift();
    if (!m) return held(this.last);
    this.ack = m.s;
    this.last = m.c;
    return m.c;
  }

  /**
   * After each step: keep its events; every few steps send them (reliable) and a snapshot (may drop). While the
   * link is still busy the snapshot waits: queued snapshots would only arrive later and later.
   */
  after(g: Game, ev: SimEvent[], tree: () => unknown): void {
    if (!this.name) return;
    this.ev.push(...ev);
    if (++this.n % NET.snapEvery !== 0) { if (this.due && !this.link.busy?.()) this.flush(tree); return; }
    if (this.ev.length) { this.link.send({ t: 'ev', at: g.world.t, ev: packEvents(this.ev) }); this.ev = []; }
    if (this.due) this.skipped++;
    this.due = true;
    if (!this.link.busy?.()) this.flush(tree);
  }

  /** Send a snapshot now: the changes since the newest one they have, or the whole game. */
  flush(tree: () => unknown): void {
    const t = tree(), n = ++this.snapN, base = this.hist.get(this.guestAck);
    sendFast(this.link, { t: 'snap', n, b: base ? this.guestAck : 0, d: JSON.stringify(base ? diff(base, t) : t), ack: this.ack });
    this.hist.set(n, t);
    this.hist.delete(n - NET.history);
    this.due = false;
  }
}

export class Room {
  seats: Seat[] = [];
  game?: Game;

  constructor(readonly code: string, private seed: () => number) {}

  add(seat: Seat): void {
    this.seats.push(seat);
    if (!this.game) { if (this.seats.length >= 2) this.start(); return; }
    if (this.game.over) return; // they fly in the next game
    joinPilot(this.game, seat.loadout);
    seat.welcome(this.game.players![this.game.players!.length - 1].name);
  }

  remove(seat: Seat): void {
    this.seats = this.seats.filter((s) => s !== seat);
    const g = this.game;
    if (!g || !seat.name) return;
    const i = g.players!.findIndex((p) => p.name === seat.name);
    if (i >= 0 && g.players!.length > 1) dropPilot(g, i);
  }

  /** A new game for everyone here. */
  start(): void {
    const g = (this.game = newCoop(this.seed(), this.seats.map((s) => s.loadout)));
    this.seats.forEach((s, i) => s.welcome(g.players![i].name));
  }

  again(): void { if (this.game?.over) this.start(); }

  /** One fixed step of this room's game. */
  step(): void {
    const g = this.game;
    if (!g) return;
    const by = new Map(this.seats.filter((s) => s.name).map((s) => [s.name!, s]));
    const cmds = g.players!.map((p) => by.get(p.name)?.next() ?? {});
    const ev = tickGame(g, cmds[0] ?? {}, STEP, cmds.slice(1));
    let tree: unknown;
    const get = () => (tree ??= slim(g));
    for (const s of this.seats) s.after(g, ev, get);
  }
}

export class Lobby {
  rooms = new Map<string, Room>();

  /** `seed`: a new game's seed; `rand`: for codes. */
  constructor(private build: string, private seed: () => number, private rand: () => number) {}

  /** A new connection: it says hello, then opens or joins a room. */
  accept(link: Link): void {
    let seat: Seat | undefined, room: Room | undefined;
    link.onMsg((m: Msg) => {
      if (m.t !== 'hello' || seat) return;
      if (m.build !== this.build) { link.send({ t: 'refuse', why: `The game server is on build ${this.build}, you're on ${m.build}. Reload the page.` }); return; }
      if (m.code) {
        room = this.rooms.get(m.code);
        if (!room) { link.send({ t: 'refuse', why: `No game with the code ${m.code}. Check it, or ask for a new one.` }); return; }
        if (room.seats.length >= COOP.maxPilots) { link.send({ t: 'refuse', why: `That game is full (${COOP.maxPilots} pilots).` }); room = undefined; return; }
      } else {
        let code = newCode(this.rand);
        while (this.rooms.has(code)) code = newCode(this.rand);
        room = new Room(code, this.seed);
        this.rooms.set(code, room);
        link.send({ t: 'room', code });
      }
      const r = room;
      seat = new Seat(link, m.loadout, () => r.again());
      r.add(seat);
    });
    link.onClose(() => {
      if (!room || !seat) return;
      room.remove(seat);
      if (!room.seats.length) this.rooms.delete(room.code);
    });
  }

  /** One fixed step of every game. */
  step(): void { for (const r of this.rooms.values()) r.step(); }

  stats(): { rooms: number; players: number; games: number } {
    let players = 0, games = 0;
    for (const r of this.rooms.values()) { players += r.seats.length; if (r.game && !r.game.over) games++; }
    return { rooms: this.rooms.size, players, games };
  }
}
