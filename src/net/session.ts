// Co-op sessions over a Link (DOM-free, so tests drive them through a loopback).
// Host: runs the real game; takes the guest's numbered commands one per step (each packet repeats the last few,
// so losses don't matter); sends snapshots as changes from one the guest confirmed, on the lane that may drop
// (a late snapshot is never waited for), and the events on the reliable lane.
// Guest: draws other ships a little in the past (`renderT`), gliding between two real snapshots, so uneven
// delivery never shows; its own ship is flown ahead from its commands (prediction) and its own bolts appear the
// moment it fires. Its commands carry how far behind it sees others (`lag`): the host's sim rewinds targets by
// that much for its bolts, so a hit on its screen is a hit.
import type { Game } from '../game/campaign';
import { fly } from '../sim/flight';
import { lead, wrapA } from '../sim/math';
import { gunSpec, STEP } from '../sim/step';
import { hullValue, isCapital, isPod, targetOf } from '../sim/targets';
import { GIMBAL, GUN_PORTS, SHIPS } from '../sim/tuning';
import type { Command, Loadout, Ship, Shot, SimEvent } from '../sim/types';
import { byId } from '../sim/world';
import { diff, grow, type Link, type Msg, packEvents, patch, sendFast, slim, unpackEvents } from './protocol';

export const NET = {
  /** host steps per snapshot (60 Hz / 3 = 20 snapshots a second) */
  snapEvery: 3,
  /** guest commands the host lets queue up before it skips ahead (merging their one-shot actions) */
  maxQueue: 3,
  /** unacknowledged commands a guest keeps for prediction */
  keep: 240,
  /** commands repeated in every command packet */
  redundancy: 6,
  /** snapshots kept as diff bases (both sides) */
  history: 64,
  /** guest: draw others this far behind the newest snapshot (s), plus twice the measured jitter, at most `maxDelay` */
  interp: 0.1,
  maxDelay: 0.35,
  /** guest: past the newest snapshot, coast at most this long (s) */
  maxExtrap: 0.25,
  /** guest: ms between pings */
  pingEvery: 500,
  /** guest: a corrected own ship starts this share of the way back toward where it was drawn (unless > snapDist m) */
  blend: 0.5,
  snapDist: 150,
  /** decoded snapshots a guest keeps to draw from */
  buffer: 24,
};

/** Command fields that happen once (a press), not held: never dropped or repeated. */
const ONE_SHOT = ['missile', 'cm', 'tgt', 'ets', 'order', 'dodge'] as const;
const held = (c: Command): Command => {
  const h = { ...c };
  for (const k of ONE_SHOT) delete h[k];
  return h;
};

export interface HostHooks {
  /** a guest said hello with a matching build: return its slot (players index), or undefined if full */
  join(loadout: Loadout): number | undefined;
  leave(): void;
}

export class HostNet {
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
  joined = false;
  /** snapshots held back because the link was still busy (debug) */
  skipped = 0;

  constructor(private link: Link, build: string, hooks: HostHooks) {
    link.onMsg((m: Msg) => {
      if (m.t === 'hello') {
        if (m.build !== build) { link.send({ t: 'refuse', why: `The host is on build ${build}, you're on ${m.build}. Reload both pages.` }); return; }
        // joined before the hook runs: it may start the game and send the first snapshot straight away
        this.joined = true;
        const slot = hooks.join(m.loadout);
        if (slot === undefined) { this.joined = false; link.send({ t: 'refuse', why: 'This game is full.' }); return; }
        link.send({ t: 'welcome', slot });
      } else if (m.t === 'cmd') {
        const first = m.s - m.c.length + 1;
        m.c.forEach((c, i) => { if (first + i > this.queued) { this.q.push({ s: first + i, c }); this.queued = first + i; } });
        if (m.ack > this.guestAck && this.hist.has(m.ack)) this.guestAck = m.ack;
      } else if (m.t === 'ping') sendFast(link, { t: 'pong', at: m.at });
    });
    link.onClose(() => { if (this.joined) hooks.leave(); this.joined = false; });
  }

  /** The guest's command for this step: the next one queued, or (none arrived yet) the last held controls. */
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
   * After each host step: keep its events; every few steps send them (reliable) and a snapshot (may drop). While
   * the link is still busy the snapshot waits: queued snapshots would only arrive later and later.
   */
  after(g: Game, ev: SimEvent[]): void {
    if (!this.joined) return;
    this.ev.push(...ev);
    if (++this.n % NET.snapEvery !== 0) { if (this.due && !this.link.busy?.()) this.flush(g); return; }
    if (this.ev.length) { this.link.send({ t: 'ev', at: g.world.t, ev: packEvents(this.ev) }); this.ev = []; }
    if (this.due) this.skipped++;
    this.due = true;
    if (!this.link.busy?.()) this.flush(g);
  }

  /** Send a snapshot now: the changes since the newest one the guest has, or the whole game. */
  flush(g: Game): void {
    if (!this.joined) return;
    const tree = slim(g), n = ++this.snapN, base = this.hist.get(this.guestAck);
    sendFast(this.link, { t: 'snap', n, b: base ? this.guestAck : 0, d: JSON.stringify(base ? diff(base, tree) : tree), ack: this.ack });
    this.hist.set(n, tree);
    this.hist.delete(n - NET.history);
    this.due = false;
  }

  close(): void { this.link.close(); }
}

export interface GuestHooks {
  welcome(slot: number): void;
  refuse(why: string): void;
  closed(): void;
}

interface Snap { t: number; g: Game; at: number }

export class GuestNet {
  slot = -1;
  /** round trip to the host (ms), measured with pings on the fast lane */
  ping = 0;
  /** size of the last snapshot message (characters) */
  lastBytes = 0;
  private seq = 0;
  private pending: { s: number; c: Command }[] = [];
  private trees = new Map<number, unknown>();
  private newestN = 0;
  private buf: Snap[] = [];
  private ack = 0;
  private evQ: { at: number; ev: SimEvent[] }[] = [];
  private renderT = -1;
  private jitter = 0;
  private lastArrive = 0;
  private lastPing = 0;
  private me?: Ship;
  private local: Shot[] = [];
  private lcd = 0;

  constructor(private link: Link, build: string, loadout: Loadout, hooks: GuestHooks, private now: () => number = () => Date.now()) {
    link.onMsg((m: Msg) => {
      if (m.t === 'welcome') { this.slot = m.slot; hooks.welcome(m.slot); }
      else if (m.t === 'refuse') hooks.refuse(m.why);
      else if (m.t === 'snap') this.snapIn(m);
      else if (m.t === 'ev') this.evQ.push({ at: m.at, ev: unpackEvents(m.ev) });
      else if (m.t === 'pong') { const rtt = this.now() - m.at; this.ping = this.ping ? this.ping * 0.7 + rtt * 0.3 : rtt; }
    });
    link.onClose(() => hooks.closed());
    link.send({ t: 'hello', build, loadout });
  }

  /** the network path, once known: 'direct' or 'relay' */
  route(): string | undefined { return this.link.route?.(); }

  private snapIn(m: Extract<Msg, { t: 'snap' }>): void {
    if (m.n <= this.newestN) return; // late or repeated: a newer one is already here
    const base = m.b ? this.trees.get(m.b) : undefined;
    if (m.b && base === undefined) return; // its base is gone; the host will diff from a newer one
    const tree = m.b ? patch(base, JSON.parse(m.d)) : JSON.parse(m.d);
    this.lastBytes = m.d.length;
    this.trees.set(m.n, tree);
    for (const k of this.trees.keys()) if (k <= m.n - NET.history) this.trees.delete(k);
    this.newestN = m.n;
    this.ack = m.ack;
    const g = grow(tree) as Game, at = this.now();
    const newest = this.buf[this.buf.length - 1];
    // a new game (the host relaunched): world time starts again
    if (newest && g.world.t < newest.t - 0.5) { this.buf = []; this.renderT = -1; this.evQ = this.evQ.filter((e) => e.at <= g.world.t + 1); this.local = []; this.me = undefined; }
    if (this.lastArrive) {
      const gap = (at - this.lastArrive) / 1000, want = NET.snapEvery * STEP;
      this.jitter = this.jitter * 0.9 + Math.abs(gap - want) * 0.1;
    }
    this.lastArrive = at;
    this.buf.push({ t: g.world.t, g, at });
    if (this.buf.length > NET.buffer) this.buf.shift();
    this.predict(g);
  }

  /** Own ship from the newest snapshot, flown ahead through the commands the host hasn't applied yet. */
  private predict(g: Game): void {
    const pl = g.players?.[this.slot];
    this.pending = this.pending.filter((p) => p.s > this.ack);
    const s = pl ? byId(g.world, pl.id) : undefined;
    if (!s) { this.me = undefined; return; }
    const me: Ship = structuredClone(s);
    if (me.tow === undefined) for (const p of this.pending) fly(me, p.c, g.world.planet, STEP);
    const was = this.me;
    if (was && was.id === me.id && Math.hypot(was.x - me.x, was.y - me.y) < NET.snapDist) {
      me.x += (was.x - me.x) * NET.blend;
      me.y += (was.y - me.y) * NET.blend;
    }
    this.me = me;
  }

  /** How far behind (s) this guest sees the others when a command reaches the host (for lag compensation). */
  private viewLag(): number {
    const nw = this.buf[this.buf.length - 1];
    if (!nw || this.renderT < 0) return 0;
    return Math.max(0, nw.t + (this.now() - nw.at) / 1000 + this.ping / 1000 - this.renderT);
  }

  /** Send this step's command (with the last few again, and how far behind we see). */
  send(c: Command): void {
    const s = ++this.seq, cmd = { ...c, lag: Math.round(this.viewLag() * 1000) / 1000 };
    this.pending.push({ s, c: cmd });
    if (this.pending.length > NET.keep) this.pending.shift();
    sendFast(this.link, { t: 'cmd', s, c: this.pending.slice(-NET.redundancy).map((p) => p.c), ack: this.newestN });
    const t = this.now();
    if (t - this.lastPing > NET.pingEvery) { this.lastPing = t; sendFast(this.link, { t: 'ping', at: t }); }
  }

  /**
   * The picture for this step (undefined before the first snapshot): others at `renderT` between two snapshots,
   * the own ship flown on from its command, own bolts drawn from the guns. `ev`: events now due.
   */
  frame(cmd: Command, dt = STEP): { game: Game; ev: SimEvent[] } | undefined {
    const nw = this.buf[this.buf.length - 1];
    if (!nw || this.slot < 0) return undefined;
    const delay = Math.min(NET.maxDelay, NET.interp + 2 * this.jitter);
    const target = nw.t + (this.now() - nw.at) / 1000 - delay;
    this.renderT = this.renderT < 0 ? target : this.renderT + dt + (target - this.renderT) * 0.1;
    const rt = this.renderT;
    // A: newest snapshot at or before rt; B: the one after it (none: coast on from A)
    let i = this.buf.length - 1;
    while (i > 0 && this.buf[i].t > rt) i--;
    const A = this.buf[i], B = this.buf[i + 1];
    const f = B ? Math.max(0, Math.min(1, (rt - A.t) / (B.t - A.t))) : 0, ex = B ? 0 : Math.min(NET.maxExtrap, Math.max(0, rt - A.t));

    const game: Game = structuredClone(nw.g), w = game.world;
    const myId = game.players?.[this.slot]?.id ?? -1;
    game.pid = myId;
    const from = new Map(A.g.world.ships.map((s) => [s.id, s]));
    const ships: Ship[] = [];
    for (const s0 of (B ?? A).g.world.ships) {
      if (s0.id === myId) continue;
      const s = structuredClone(s0), a = from.get(s.id);
      if (B && a) {
        s.x = a.x + (s.x - a.x) * f; s.y = a.y + (s.y - a.y) * f;
        s.a = a.a + wrapA(s.a - a.a) * f;
      } else if (!B) { s.x += s.vx * ex; s.y += s.vy * ex; s.a += s.va * ex; }
      ships.push(s);
    }
    const ev: SimEvent[] = [];
    if (this.me) {
      if (this.me.tow === undefined) fly(this.me, cmd, w.planet, dt);
      else {
        const tug = ships.find((s) => s.id === this.me!.tow);
        if (tug) { const back = SHIPS[tug.kind].r + 34; this.me.x = tug.x - Math.cos(tug.a) * back; this.me.y = tug.y - Math.sin(tug.a) * back; this.me.a = tug.a; }
      }
      this.fire(cmd, ships, ev, dt);
      ships.push(structuredClone(this.me));
    }
    w.ships = ships;
    const age = rt - A.t;
    w.shots = [...A.g.world.shots.filter((m) => m.o !== myId || m.k !== 'b').map((m) => ({ ...m, x: m.x + m.vx * age, y: m.y + m.vy * age })), ...this.local.map((m) => ({ ...m }))];
    // events at their time on our clock; events about us (we're drawn in the present) at once; our shots are local
    for (const e of this.evQ) {
      const mine = e.at > rt ? e.ev.filter((x) => 'id' in x && x.id === myId && x.t !== 'fire') : [];
      if (mine.length) { ev.push(...mine); e.ev = e.ev.filter((x) => !mine.includes(x)); }
    }
    const due = this.evQ.filter((e) => e.at <= rt + 0.001);
    this.evQ = this.evQ.filter((e) => e.at > rt + 0.001);
    for (const e of due) ev.push(...e.ev.filter((x) => !(x.t === 'fire' && x.id === myId)));
    return { game, ev };
  }

  /** Own bolts, drawn the moment we fire (the host's copies are hidden); they stop on what they'd hit here. */
  private fire(cmd: Command, ships: Ship[], ev: SimEvent[], dt: number): void {
    const me = this.me!;
    this.local = this.local.filter((m) => {
      m.x += m.vx * dt; m.y += m.vy * dt; m.life -= dt;
      if (m.life <= 0) return false;
      return !ships.some((s) => s.team !== m.team && !isPod(s) && (isCapital(s) ? hullValue(s, m.x, m.y) < 1 : (s.x - m.x) ** 2 + (s.y - m.y) ** 2 < (SHIPS[s.kind].r + 2) ** 2));
    });
    this.lcd -= dt;
    if (!cmd.fire || isPod(me) || this.lcd > 0) return;
    const G = gunSpec(me);
    if (me.wep < G.cost) return;
    const fx = Math.cos(me.a), fy = Math.sin(me.a), sc = SHIPS[me.kind].r / 15, port = GUN_PORTS[me.kind];
    const ox = port ? port[0] : 10 * sc, oy = (me.gi++ % 2 ? 1 : -1) * (port ? port[1] : 5 * sc);
    const x = me.x + fx * ox - fy * oy, y = me.y + fy * ox + fx * oy;
    let ba = me.a;
    const gt = targetOf({ ships } as Game['world'], me.tgt);
    if (cmd.gimbal && gt && gt.team !== me.team && !(isCapital(gt.ship) && !gt.sub)) {
      const L = lead(me, gt, G.speed), ga = Math.atan2(L.y - me.y, L.x - me.x);
      if (Math.abs(wrapA(ga - me.a)) < GIMBAL.cone) ba = ga;
    }
    for (let i = 0; i < G.n; i++) {
      const a = ba + (G.n > 1 ? (i / (G.n - 1) - 0.5) * G.spread * 2 : 0);
      this.local.push({ k: 'b', x, y, vx: me.vx + Math.cos(a) * G.speed, vy: me.vy + Math.sin(a) * G.speed, team: me.team, o: me.id, dmg: G.dmg, life: G.life, tg: -1, ...(me.gun && me.gun !== 'pulse' ? { wp: me.gun } : {}) });
    }
    me.wep -= G.cost;
    this.lcd = G.cd;
    ev.push({ t: 'fire', x, y, id: me.id, team: me.team, ...(me.gun ? { gun: me.gun } : {}) });
  }

  close(): void { this.link.close(); }
}
