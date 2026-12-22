// A co-op player's side of the link to the game server (DOM-free, so tests drive it through a loopback; the
// server's side is room.ts). The player sends a numbered command every step and
// draws other ships a little in the past (`renderT`), gliding between two real snapshots, so uneven
// delivery never shows; its own ship is flown ahead from its commands (prediction) and its own bolts appear the
// moment it fires. Its commands carry how far behind it sees others (`lag`): the host's sim rewinds targets by
// that much for its bolts, so a hit on its screen is a hit.
import type { Game } from '../game/campaign';
import { fly } from '../sim/flight';
import { wrapA } from '../sim/math';
import { gunSpec, shipCmd, STEP } from '../sim/step';
import { firstInLine, hullValue, isCapital, isPod, PART_PAD, subPos } from '../sim/targets';
import { GUN_PORTS, HULL_PEN, SCOOP, SHIPS } from '../sim/tuning';
import type { Command, Loadout, Ship, Shot, SimEvent } from '../sim/types';
import { byId } from '../sim/world';
import { grow, type Link, type Msg, patch, sendFast, unpackEvents } from './protocol';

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
  /**
   * own ship: a correction from the server is drawn away gradually: the gap to where it was drawn shrinks to this
   * share each frame (0.82: mostly gone in ~8 frames), unless it's over snapDist m (then it jumps)
   */
  settle: 0.82,
  snapDist: 150,
  /** the same for its heading (rad): a correction larger than this turns at once */
  snapTurn: 0.8,
  /** decoded snapshots a guest keeps to draw from */
  buffer: 24,
};

export interface GuestHooks {
  /** we opened a game: its code, to give the others */
  room?(code: string): void;
  /** before launch: who's in the room (callsigns in joining order; names[0] is the host), which is us, the mission */
  lobby?(names: string[], you: number, mission?: string): void;
  /** a game started (or we joined one), flying the pilot with this callsign */
  welcome(name: string): void;
  refuse(why: string): void;
  closed(): void;
}

interface Snap { t: number; g: Game; at: number }

export class GuestNet {
  /** our pilot's callsign (players[].name), once a game has started */
  name = '';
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
  /** own ship: drawn this far (m) from its predicted spot while a correction settles */
  private offX = 0;
  private offY = 0;
  /** and this far (rad) from its predicted heading (a choppy link made the nose snap up to ~20 deg) */
  private offA = 0;
  private local: Shot[] = [];
  private lcd = 0;

  /** `code`: the game to join; none opens a new one (`{ mission }`: a co-op mission instead of the endless dogfight). */
  constructor(private link: Link, build: string, loadout: Loadout, hooks: GuestHooks, code?: string | { mission?: string }, private now: () => number = () => Date.now()) {
    link.onMsg((m: Msg) => {
      if (m.t === 'room') hooks.room?.(m.code);
      else if (m.t === 'lobby') hooks.lobby?.(m.names, m.you, m.mission);
      else if (m.t === 'welcome') { this.name = m.name; hooks.welcome(m.name); }
      else if (m.t === 'refuse') hooks.refuse(m.why);
      else if (m.t === 'snap') this.snapIn(m);
      else if (m.t === 'ev') this.evQ.push({ at: m.at, ev: unpackEvents(m.ev) });
      else if (m.t === 'pong') { const rtt = this.now() - m.at; this.ping = this.ping ? this.ping * 0.7 + rtt * 0.3 : rtt; }
    });
    link.onClose(() => hooks.closed());
    link.send({ t: 'hello', build, loadout, ...(typeof code === 'string' ? { code } : code?.mission ? { mission: code.mission } : {}) });
  }

  /** Host: launch the game with whoever has joined. */
  launch(): void { this.link.send({ t: 'launch' }); }

  /** Fly again, after a game ended (anyone in the room can). */
  again(): void { this.link.send({ t: 'again' }); }

  private myId(g: Game): number { return g.players?.find((p) => p.name === this.name)?.id ?? -1; }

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
    this.pending = this.pending.filter((p) => p.s > this.ack);
    const s = byId(g.world, this.myId(g));
    if (!s) { this.me = undefined; return; }
    const me: Ship = structuredClone(s);
    // the same rules as the server's step (a pod only steers): what we draw is what it will do
    if (me.tow === undefined) for (const p of this.pending) { fly(me, shipCmd(me, p.c), g.world.planet, STEP); me.dcd = (me.dcd ?? 0) - STEP; }
    // a target we picked counts at once (the server has it a round trip later; aim assists follow it meanwhile)
    for (const p of this.pending) if (p.c.tgt !== undefined) me.tgt = p.c.tgt;
    const was = this.me;
    // towed: we follow the tug as it's drawn (in the past), not the server's newer spot, or it would tug back and forth
    if (me.tow !== undefined && was && was.id === me.id && was.tow === me.tow) { me.x = was.x; me.y = was.y; me.a = was.a; }
    else if (was && was.id === me.id) {
      // keep drawing it where it was; the gap closes over the next frames (frame())
      const ox = was.x + this.offX - me.x, oy = was.y + this.offY - me.y;
      if (Math.hypot(ox, oy) < NET.snapDist) { this.offX = ox; this.offY = oy; } else this.offX = this.offY = 0;
      const oa = wrapA(was.a + this.offA - me.a);
      this.offA = Math.abs(oa) < NET.snapTurn ? oa : 0;
    } else this.offX = this.offY = this.offA = 0;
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
    if (!nw || !this.name) return undefined;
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
    const myId = this.myId(game);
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
      if (cmd.tgt !== undefined) this.me.tgt = cmd.tgt;
      if (this.me.tow === undefined) { fly(this.me, shipCmd(this.me, cmd), w.planet, dt); this.me.dcd = (this.me.dcd ?? 0) - dt; }
      else {
        // towed: follow the tug as drawn, the way the sim reels it onto the line (pods.ts)
        const tug = ships.find((s) => s.id === this.me!.tow), me = this.me;
        if (tug) {
          const back = SHIPS[tug.kind].r + SCOOP.back, k = Math.min(1, SCOOP.reel * dt);
          me.x += (tug.x - Math.cos(tug.a) * back - me.x) * k; me.y += (tug.y - Math.sin(tug.a) * back - me.y) * k;
          me.vx = tug.vx; me.vy = tug.vy; me.a = tug.a;
        }
      }
      this.fire(cmd, ships, ev, dt);
      this.offX *= NET.settle; this.offY *= NET.settle; this.offA *= NET.settle;
      ships.push({ ...structuredClone(this.me), x: this.me.x + this.offX, y: this.me.y + this.offY, a: wrapA(this.me.a + this.offA) });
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
      return !ships.some((s) => s.team !== m.team && !isPod(s) && (isCapital(s) ? hullValue(s, m.x, m.y) < 1 && this.stops(s, m, dt) : (s.x - m.x) ** 2 + (s.y - m.y) ** 2 < (SHIPS[s.kind].r + 2) ** 2));
    });
    this.lcd -= dt;
    if (!cmd.fire || isPod(me) || this.lcd > 0) return;
    const G = gunSpec(me);
    if (me.wep < G.cost) return;
    const fx = Math.cos(me.a), fy = Math.sin(me.a), sc = SHIPS[me.kind].r / 15, port = GUN_PORTS[me.kind];
    const ox = port ? port[0] : 10 * sc, oy = (me.gi++ % 2 ? 1 : -1) * (port ? port[1] : 5 * sc);
    const x = me.x + this.offX + fx * ox - fy * oy, y = me.y + this.offY + fy * ox + fx * oy;
    for (let i = 0; i < G.n; i++) {
      const a = me.a + (G.n > 1 ? (i / (G.n - 1) - 0.5) * G.spread * 2 : 0);
      this.local.push({ k: 'b', x, y, vx: me.vx + Math.cos(a) * G.speed, vy: me.vy + Math.sin(a) * G.speed, team: me.team, o: me.id, dmg: G.dmg, life: G.life, tg: -1, ...(me.gun && me.gun !== 'pulse' ? { wp: me.gun } : {}) });
    }
    me.wep -= G.cost;
    this.lcd = G.cd;
    ev.push({ t: 'fire', x, y, id: me.id, team: me.team, ...(me.gun ? { gun: me.gun } : {}) });
  }

  /** Does this bolt of ours, over a capital's deck, strike now? (The server's rule, sim/step.ts: on to the first part in line.) */
  private stops(s: Ship, m: Shot, dt: number): boolean {
    m.pen = (m.pen ?? 0) + Math.hypot(m.vx - s.vx, m.vy - s.vy) * dt;
    const part = firstInLine(s, m, m.life);
    if (!part) return m.pen >= HULL_PEN.bolt;
    const [x, y] = subPos(s, part);
    return (x - m.x) ** 2 + (y - m.y) ** 2 < (part.r + PART_PAD) ** 2;
  }

  close(): void { this.link.close(); }
}
