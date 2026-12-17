// Co-op messages between the host (runs the game) and a guest (sends its commands, draws snapshots).
// Everything is plain JSON. A message link is anything that can carry these: WebRTC (peer.ts) or, in tests,
// an in-memory loopback.
import type { Game } from '../game/campaign';
import type { Command, Loadout, SimEvent } from '../sim/types';

export type Msg =
  /** guest -> host on connecting: its build (they must match) and chosen loadout */
  | { t: 'hello'; build: string; loadout: Loadout }
  /** host -> guest: you fly players[slot] */
  | { t: 'welcome'; slot: number }
  /** host -> guest: can't join (different build, game full) */
  | { t: 'refuse'; why: string }
  /** guest -> host: the command for one step, numbered */
  | { t: 'cmd'; s: number; c: Command }
  /** host -> guest: `d` = pack({ g, ev }): the whole game, slimmed, and the events since the last snapshot;
   *  `ack`: the last guest command applied */
  | { t: 'snap'; d: string; ack: number };

export interface Link {
  send(m: Msg): void;
  onMsg(fn: (m: Msg) => void): void;
  onClose(fn: () => void): void;
  close(): void;
  /** still sending earlier messages (the host skips a snapshot rather than queue it behind an old one) */
  busy?(): boolean;
}

/** Fields only the host's AI uses: left out of snapshots. */
const DROP = new Set(['ev', 'evA', 'jit', 'orbit', 'orbitT', 'home', 'route', 'wp', 'routeSpeed', 'trail', 'trailDist', 'dside']);
/** Numbers that need more than 0.1 precision: angles, times, thruster levels (-1..1). */
const FINE = new Set(['a', 'va', 't', 'tf', 'ts', 'evA']);
/**
 * Field names sent as short codes (half a snapshot was names). Codes start with a capital letter, which no game
 * field does, so a name missing from this list just goes through as it is. Append only: the order is the code.
 */
const KEYS = ['x', 'y', 'vx', 'vy', 'a', 'va', 'id', 'kind', 'team', 'name', 'hull', 'shield', 'wep', 'ab', 'cd', 'mcd',
  'cmcd', 'gi', 'dcd', 'agile', 'mis', 'cms', 'lock', 'tgt', 'ets', 'assist', 'hitT', 'tf', 'ts', 'abOn', 'ai', 'mode',
  'slot', 'gun', 'msl', 'minHull', 'subs', 'ox', 'oy', 'r', 'hp', 'max', 'cd', 'st', 'stT', 'k', 'o', 'tg', 'dmg', 'life',
  'wp', 'pen', 'deck', 'deckV', 'inBay', 'tow', 'ace', 'hm', 'fleeing', 'group', 'dead', 'by', 't', 'beam', 'phase', 'sub',
  'ship', 'who', 'text', 'seed', 'nid', 'ships', 'shots', 'planet', 'gm', 'players', 'loadout', 'downs', 'pid', 'wave',
  'waveT', 'score', 'over', 'comms', 'world', 'mode', 'endText', 'rocks', 'rockFields', 'f'];
const code = (i: number) => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : '');
const SHORT = new Map<string, string>(), LONG = new Map<string, string>();
KEYS.forEach((k, i) => { if (!SHORT.has(k)) { SHORT.set(k, code(i)); LONG.set(code(i), k); } });

/** Cooldowns run on below zero for ever; once done (<= 0) they're all the same to a guest: sent as 0. */
const CLOCKS = new Set(['cd', 'mcd', 'cmcd', 'dcd']);
const round = (k: string, v: number) => CLOCKS.has(k) && v <= 0 ? 0 : (Number.isInteger(v) ? v : FINE.has(k) ? Math.round(v * 1000) / 1000 : Math.round(v * 10) / 10);
/** Slim one value: objects get short names (AI fields dropped, numbers rounded by field), arrays recurse. */
function slim(v: unknown, k = ''): unknown {
  if (typeof v === 'number') return round(k, v);
  if (Array.isArray(v)) return v.map((x) => slim(x, k));
  if (!v || typeof v !== 'object') return v;
  const o: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(v)) {
    // false reads the same as absent everywhere in the game (no `=== false` on game data)
    if (val === undefined || val === false || DROP.has(key)) continue;
    o[SHORT.get(key) ?? key] = slim(val, key);
  }
  return o;
}
function grow(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(grow);
  if (!v || typeof v !== 'object') return v;
  const o: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(v)) o[LONG.get(key) ?? key] = grow(val);
  return o;
}

/** A snapshot as compact JSON: short field names, positions to 0.1, angles and times to 0.001, no AI memory. */
export function pack(x: { g: Game; ev: SimEvent[] }): string {
  // events go under `e`: `ev` is a dropped ship field
  return JSON.stringify({ g: slim(x.g), e: slim(x.ev) });
}
export function unpack(d: string): { g: Game; ev: SimEvent[] } {
  const x = JSON.parse(d) as { g: unknown; e: unknown };
  return { g: grow(x.g) as Game, ev: grow(x.e) as SimEvent[] };
}

/** Two linked ends in memory (tests). Messages go through JSON, and arrive when `flush()` is called. */
export function loopback(): { a: Link; b: Link; flush: () => void; jam: (on: boolean) => void } {
  let jammed = false;
  const queue: [number, string][] = [];
  const subs: ((m: Msg) => void)[][] = [[], []], closers: (() => void)[][] = [[], []];
  let open = true;
  const end = (me: number): Link => ({
    send: (m) => { if (open) queue.push([1 - me, JSON.stringify(m)]); },
    onMsg: (fn) => { subs[me].push(fn); },
    onClose: (fn) => { closers[me].push(fn); },
    close: () => { if (!open) return; open = false; closers.flat().forEach((f) => f()); },
    busy: () => jammed,
  });
  return {
    a: end(0), b: end(1), jam: (on) => { jammed = on; },
    flush: () => { while (queue.length) { const [to, s] = queue.shift()!; subs[to].forEach((f) => f(JSON.parse(s) as Msg)); } },
  };
}
