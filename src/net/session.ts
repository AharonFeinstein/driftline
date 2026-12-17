// Co-op sessions over a Link (DOM-free, so tests drive them through a loopback).
// Host: runs the real game; takes the guest's numbered commands one per step; sends a snapshot of the whole
// game every few steps with the events since the last one. Guest: sends a command every step and draws the
// newest snapshot, its own ship predicted ahead through the commands the host hasn't applied yet; between
// snapshots everything coasts on its velocity.
import type { Game } from '../game/campaign';
import { fly } from '../sim/flight';
import { STEP } from '../sim/step';
import type { Command, Loadout, SimEvent } from '../sim/types';
import { byId } from '../sim/world';
import type { Link, Msg } from './protocol';

export const NET = {
  /** host steps per snapshot (60 Hz / 3 = 20 snapshots a second) */
  snapEvery: 3,
  /** guest commands the host lets queue up before it skips ahead (merging their one-shot actions) */
  maxQueue: 4,
  /** unacknowledged commands a guest keeps for prediction */
  keep: 240,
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
  joined = false;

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

  /** After each host step: keep its events, and every few steps send the guest a snapshot. */
  after(g: Game, ev: SimEvent[]): void {
    if (!this.joined) return;
    this.ev.push(...ev);
    if (++this.n % NET.snapEvery === 0) this.flush(g);
  }

  flush(g: Game): void {
    if (!this.joined) return;
    this.link.send({ t: 'snap', g, ev: this.ev, ack: this.ack });
    this.ev = [];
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
  private pending: { s: number; c: Command }[] = [];
  private snap?: { g: Game; ev: SimEvent[]; ack: number };
  /** bytes of the last snapshot (JSON), for the debug readout */
  lastBytes = 0;

  constructor(private link: Link, build: string, loadout: Loadout, hooks: GuestHooks) {
    link.onMsg((m: Msg) => {
      if (m.t === 'welcome') { this.slot = m.slot; hooks.welcome(m.slot); }
      else if (m.t === 'refuse') hooks.refuse(m.why);
      else if (m.t === 'snap') {
        // events from a snapshot that never got drawn still play (sounds, explosions)
        const ev = this.snap ? [...this.snap.ev, ...m.ev] : m.ev;
        this.snap = { g: m.g, ev, ack: m.ack };
      }
    });
    link.onClose(() => hooks.closed());
    link.send({ t: 'hello', build, loadout });
  }

  /** Send this step's command. */
  send(c: Command): void {
    const s = ++this.seq;
    this.pending.push({ s, c });
    if (this.pending.length > NET.keep) this.pending.shift();
    this.link.send({ t: 'cmd', s, c });
  }

  /** The newest snapshot since the last call (or undefined), as this guest sees it: `pid` is its own ship, flown ahead. */
  take(): { game: Game; ev: SimEvent[] } | undefined {
    const sn = this.snap;
    if (!sn || this.slot < 0) return undefined;
    this.snap = undefined;
    const g = sn.g, me = g.players?.[this.slot];
    this.pending = this.pending.filter((p) => p.s > sn.ack);
    if (me) {
      g.pid = me.id;
      const s = byId(g.world, me.id);
      if (s && s.tow === undefined) for (const p of this.pending) fly(s, p.c, g.world.planet, STEP);
    }
    return { game: g, ev: sn.ev };
  }

  close(): void { this.link.close(); }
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
