// Co-op sessions over a Link (DOM-free, so tests drive them through a loopback).
// Host: runs the real game; takes the guest's numbered commands one per step; sends a snapshot of the whole
// game every few steps with the events since the last one. Guest: sends a command every step and draws the
// newest snapshot, its own ship predicted ahead through the commands the host hasn't applied yet; between
// snapshots everything coasts on its velocity.
import type { Game } from '../game/campaign';
import { fly } from '../sim/flight';
import { STEP } from '../sim/step';
import { wrapA } from '../sim/math';
import type { Command, Loadout, SimEvent } from '../sim/types';
import { byId } from '../sim/world';
import { type Link, type Msg, pack, unpack } from './protocol';

export const NET = {
  /** host steps per snapshot (60 Hz / 3 = 20 snapshots a second) */
  snapEvery: 3,
  /** guest commands the host lets queue up before it skips ahead (merging their one-shot actions) */
  maxQueue: 4,
  /** unacknowledged commands a guest keeps for prediction */
  keep: 240,
  /** events kept for a snapshot that can't go yet (the link is busy) */
  maxEvents: 600,
  /**
   * Guest smoothing: on a new snapshot each ship starts this share of the way back toward where it was drawn,
   * so corrections glide (halving every snapshot) instead of jumping. Further than `snapDist` m: just jump.
   */
  blend: 0.5,
  snapDist: 150,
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
  private last: Command = {};
  private ack = 0;
  private ev: SimEvent[] = [];
  private n = 0;
  private due = false;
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
      } else if (m.t === 'cmd') this.q.push({ s: m.s, c: m.c });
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
   * After each host step: keep its events, and every few steps send the guest a snapshot. While the link is still
   * sending the last one, wait: queued snapshots would only arrive later and later (that was the guest's lag).
   */
  after(g: Game, ev: SimEvent[]): void {
    if (!this.joined) return;
    this.ev.push(...ev);
    if (this.ev.length > NET.maxEvents) this.ev.splice(0, this.ev.length - NET.maxEvents);
    if (++this.n % NET.snapEvery === 0) { if (this.due) this.skipped++; this.due = true; }
    if (this.due && !this.link.busy?.()) this.flush(g);
  }

  flush(g: Game): void {
    if (!this.joined) return;
    this.link.send({ t: 'snap', d: pack({ g, ev: this.ev }), ack: this.ack });
    this.ev = [];
    this.due = false;
  }

  close(): void { this.link.close(); }
}

export interface GuestHooks {
  welcome(slot: number): void;
  refuse(why: string): void;
  closed(): void;
}

export class GuestNet {
  slot = -1;
  private seq = 0;
  private pending: { s: number; c: Command; at: number }[] = [];
  private snap?: { g: Game; ev: SimEvent[]; ack: number };
  /** size of the last snapshot (characters of JSON), and round trip in ms (command sent -> applied -> seen) */
  lastBytes = 0;
  ping = 0;

  constructor(private link: Link, build: string, loadout: Loadout, hooks: GuestHooks) {
    link.onMsg((m: Msg) => {
      if (m.t === 'welcome') { this.slot = m.slot; hooks.welcome(m.slot); }
      else if (m.t === 'refuse') hooks.refuse(m.why);
      else if (m.t === 'snap') {
        const x = unpack(m.d);
        this.lastBytes = m.d.length;
        // events from a snapshot that never got drawn still play (sounds, explosions)
        const ev = this.snap ? [...this.snap.ev, ...x.ev] : x.ev;
        this.snap = { g: x.g, ev, ack: m.ack };
      }
    });
    link.onClose(() => hooks.closed());
    link.send({ t: 'hello', build, loadout });
  }

  /** Send this step's command. */
  send(c: Command): void {
    const s = ++this.seq;
    this.pending.push({ s, c, at: Date.now() });
    if (this.pending.length > NET.keep) this.pending.shift();
    this.link.send({ t: 'cmd', s, c });
  }

  /**
   * The newest snapshot since the last call (or undefined), as this guest sees it: `pid` is its own ship, flown
   * ahead through the commands the host hasn't applied yet, with its own shots moved along with it (so they
   * leave its guns, not the spot the host last saw it). `prev`, the picture drawn until now: ships glide from
   * it to the new positions.
   */
  take(prev?: Game): { game: Game; ev: SimEvent[] } | undefined {
    const sn = this.snap;
    if (!sn || this.slot < 0) return undefined;
    this.snap = undefined;
    const g = sn.g, me = g.players?.[this.slot];
    const acked = this.pending.find((p) => p.s === sn.ack);
    if (acked) this.ping = this.ping ? this.ping * 0.8 + (Date.now() - acked.at) * 0.2 : Date.now() - acked.at;
    this.pending = this.pending.filter((p) => p.s > sn.ack);
    if (me) {
      g.pid = me.id;
      const s = byId(g.world, me.id);
      if (s && s.tow === undefined) {
        const x0 = s.x, y0 = s.y;
        for (const p of this.pending) fly(s, p.c, g.world.planet, STEP);
        const dx = s.x - x0, dy = s.y - y0;
        for (const m of g.world.shots) if (m.o === s.id && m.k === 'b') { m.x += dx; m.y += dy; }
      }
    }
    if (prev) smooth(prev, g);
    return { game: g, ev: sn.ev };
  }

  close(): void { this.link.close(); }
}

/** Start each ship part of the way back toward where it was drawn (NET.blend), unless it moved too far. */
function smooth(prev: Game, g: Game): void {
  const old = new Map(prev.world.ships.map((s) => [s.id, s]));
  for (const s of g.world.ships) {
    const p = old.get(s.id);
    if (!p || p.kind !== s.kind || s.tow !== undefined || Math.hypot(p.x - s.x, p.y - s.y) > NET.snapDist) continue;
    s.x += (p.x - s.x) * NET.blend;
    s.y += (p.y - s.y) * NET.blend;
    s.a += wrapA(p.a - s.a) * NET.blend;
  }
}

/**
 * Guest, between snapshots: everything coasts on its velocity and the guest's own ship flies its command,
 * so the picture keeps moving at 60 Hz. The next snapshot replaces all of it.
 */
export function coast(g: Game, cmd: Command, dt = STEP): void {
  const w = g.world;
  w.t += dt;
  for (const s of w.ships) {
    if (s.id === g.pid && s.tow === undefined) { fly(s, cmd, w.planet, dt); continue; }
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.a += s.va * dt;
  }
  for (const m of w.shots) { m.x += m.vx * dt; m.y += m.vy * dt; }
}
