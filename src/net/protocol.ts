// Co-op messages between the game server (runs the game: room.ts, server/main.ts) and each player (sends its
// commands, draws snapshots: session.ts). Everything is plain JSON. A message link is anything that can carry
// these: a WebSocket plus a WebRTC data channel (client.ts, server/main.ts) or, in tests, an in-memory loopback.
// Two lanes: `send` is reliable and ordered (joining, events); `sendFast` may drop or reorder (commands,
// snapshots, pings), so nothing ever waits behind a lost packet.
import type { Command, Loadout, SimEvent } from '../sim/types';

export type Msg =
  /** player -> server on connecting: its build (they must match), loadout, and the code of the game to join
   *  (none: open a new game, of co-op `mission` if given, else the endless dogfight) */
  | { t: 'hello'; build: string; loadout: Loadout; code?: string; mission?: string }
  /** server -> player who opened a game: its code, to give the others */
  | { t: 'room'; code: string }
  /**
   * server -> everyone in a room that hasn't launched yet, whenever someone comes or goes: the callsigns in joining
   * order (the first is the host, who launches), which one is you, the game's code and its mission (none: endless)
   */
  | { t: 'lobby'; code: string; names: string[]; you: number; mission?: string }
  /** host -> server: launch the game with whoever is in the room */
  | { t: 'launch' }
  /** server -> player: a game started (or you joined one); you fly the pilot with this callsign */
  | { t: 'welcome'; name: string }
  /** server -> player: can't join (different build, no such game, full) */
  | { t: 'refuse'; why: string }
  /** player -> server: fly again (after a game ends) */
  | { t: 'again' }
  /**
   * guest -> host (fast): its newest commands, `c[i]` numbered `s - (c.length - 1) + i` (the last few again, so a
   * lost packet loses nothing); `ack`: newest snapshot it has decoded (the host's next diff starts from it)
   */
  | { t: 'cmd'; s: number; c: Command[]; ack: number }
  /**
   * host -> guest (fast): snapshot `n` of the game. `d` = diff from snapshot `b` (0: `d` is the whole thing),
   * see `diff`/`patch`, over `slim(game)`. `ack`: the last guest command applied.
   */
  | { t: 'snap'; n: number; b: number; d: string; ack: number }
  /** host -> guest (reliable): the events of the steps up to world time `at` */
  | { t: 'ev'; at: number; ev: string }
  /** round trip timing (fast): guest sends ping, host echoes pong */
  | { t: 'ping' | 'pong'; at: number };

export interface Link {
  send(m: Msg): void;
  /** may drop or reorder; falls back to `send` where there's no such lane */
  sendFast?(m: Msg): void;
  onMsg(fn: (m: Msg) => void): void;
  onClose(fn: () => void): void;
  close(): void;
  /** still sending earlier messages (the host skips a snapshot rather than queue it behind an old one) */
  busy?(): boolean;
  /** 'direct' or 'relay' once known (which network path the link took) */
  route?(): string | undefined;
}
export const sendFast = (l: Link, m: Msg): void => (l.sendFast ? l.sendFast(m) : l.send(m));

/** Game codes: 5 characters with no look-alikes (no 0/O, 1/I/L). */
export const CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LEN = 5;
export const newCode = (rand: () => number): string => Array.from({ length: CODE_LEN }, () => CODE_CHARS[Math.floor(rand() * CODE_CHARS.length)]).join('');
/** What a player typed (or a scanned link with ?join=CODE) as a code, or undefined. */
export function cleanCode(text: string): string | undefined {
  const m = /[?&]join=([^&#]+)/.exec(text);
  const c = (m ? decodeURIComponent(m[1]) : text).toUpperCase().replace(/[^0-9A-Z]/g, '');
  return c.length === CODE_LEN && [...c].every((ch) => CODE_CHARS.includes(ch)) ? c : undefined;
}

/** Fields only the host's AI uses: left out of snapshots. */
const DROP = new Set(['ev', 'evA', 'jit', 'orbit', 'orbitT', 'home', 'route', 'wp', 'routeSpeed', 'trail', 'trailDist', 'dside', 'hunt', 'bayT', 'soft', 'rest']);
/** Numbers that need more than 0.1 precision: angles, times, thruster levels (-1..1). */
const FINE = new Set(['a', 'va', 't', 'tf', 'ts', 'at', 'lag']);
/**
 * Field names sent as short codes (half a snapshot was names). Codes start with a capital letter, which no game
 * field does, so a name missing from this list just goes through as it is. Append only: the order is the code.
 */
const KEYS = ['x', 'y', 'vx', 'vy', 'a', 'va', 'id', 'kind', 'team', 'name', 'hull', 'shield', 'wep', 'ab', 'cd', 'mcd',
  'cmcd', 'gi', 'dcd', 'agile', 'mis', 'cms', 'lock', 'tgt', 'ets', 'assist', 'hitT', 'tf', 'ts', 'abOn', 'ai', 'mode',
  'slot', 'gun', 'msl', 'minHull', 'subs', 'ox', 'oy', 'r', 'hp', 'max', 'cd', 'st', 'stT', 'k', 'o', 'tg', 'dmg', 'life',
  'wp', 'pen', 'deck', 'deckV', 'inBay', 'tow', 'ace', 'hm', 'fleeing', 'group', 'dead', 'by', 't', 'beam', 'phase', 'sub',
  'ship', 'who', 'text', 'seed', 'nid', 'ships', 'shots', 'planet', 'gm', 'players', 'loadout', 'downs', 'pid', 'wave',
  'waveT', 'score', 'over', 'comms', 'world', 'mode', 'endText', 'rocks', 'rockFields', 'f', 'lag'];
const code = (i: number) => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : '');
const SHORT = new Map<string, string>(), LONG = new Map<string, string>();
KEYS.forEach((k, i) => { if (!SHORT.has(k)) { SHORT.set(k, code(i)); LONG.set(code(i), k); } });
const ID = SHORT.get('id')!;
/** Asteroids have no id; each has its own shape seed (unique, see hitRock), which keys them instead. */
const SEED = SHORT.get('seed')!;

/** Cooldowns run on below zero for ever; once done (<= 0) they're all the same to a guest: sent as 0. */
const CLOCKS = new Set(['cd', 'mcd', 'cmcd', 'dcd']);
const round = (k: string, v: number) => (CLOCKS.has(k) && v <= 0 ? 0 : k === 'hitT' ? Math.min(10, Math.round(v * 10) / 10)
  : Number.isInteger(v) ? v : FINE.has(k) ? Math.round(v * 1000) / 1000 : Math.round(v * 10) / 10) || 0; // || 0: no -0

/** Slim a value for the wire: short names, AI fields dropped, numbers rounded by field, `false` left out. */
export function slim(v: unknown, k = ''): unknown {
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
/** Back from the wire: long names. */
export function grow(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(grow);
  if (!v || typeof v !== 'object') return v;
  const o: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(v)) o[LONG.get(key) ?? key] = grow(val);
  return o;
}

/** Events for the wire (slimmed JSON), and back. */
export const packEvents = (ev: SimEvent[]): string => JSON.stringify(slim(ev));
export const unpackEvents = (s: string): SimEvent[] => grow(JSON.parse(s)) as SimEvent[];

// ------------------------------------------------------------------ changes only
// A diff turns `a` into `b`. A plain value (or array) replaces. An object patch is { "~": {key: diff}, "-": [gone] }.
// Arrays of objects with an id (ships, subsystems, pilots) patch by id: { "#": [ids in order], "~": {id: diff} },
// where an id new to the array carries the whole object. Asteroids key by their seed instead ("k": the key's code).
// So one rock chipped or broken doesn't resend the whole field.
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const SAME = Symbol('same');
/** The field an array of objects is keyed by (id, or a rock's seed), or undefined for a plain array. */
function keyOf(v: unknown): string | undefined {
  if (!Array.isArray(v) || !v.length || !v.every(isObj)) return undefined;
  for (const k of [ID, SEED]) if (v.every((x) => typeof (x as Record<string, unknown>)[k] === 'number')) return k;
  return undefined;
}

function d(a: unknown, b: unknown): unknown {
  if (a === b) return SAME;
  if (isObj(a) && isObj(b)) {
    const ch: Record<string, unknown> = {}, gone: string[] = [];
    let any = false;
    for (const k of Object.keys(b)) { const x = d(a[k], b[k]); if (x !== SAME) { ch[k] = x; any = true; } }
    for (const k of Object.keys(a)) if (!(k in b)) { gone.push(k); any = true; }
    if (!any) return SAME;
    const p: Record<string, unknown> = { '~': ch };
    if (gone.length) p['-'] = gone;
    return p;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const K = keyOf(b);
    if (K && keyOf(a) === K) {
      const A = a as Record<string, unknown>[], B = b as Record<string, unknown>[];
      const old = new Map(A.map((x) => [x[K] as number, x]));
      const ids = B.map((x) => x[K] as number), ch: Record<string, unknown> = {};
      const moved = ids.length !== A.length || ids.some((id, i) => A[i][K] !== id);
      let any = moved;
      for (const x of B) {
        const o = old.get(x[K] as number), y = o ? d(o, x) : x;
        if (y !== SAME) { ch[String(x[K])] = y; any = true; }
      }
      // "#": the new order, or 0 when it's the same as before (a big asteroid field's order is long)
      return any ? { '#': moved ? ids : 0, '~': ch, ...(K !== ID ? { k: K } : {}) } : SAME;
    }
    if (a.length === b.length && a.every((x, i) => d(x, b[i]) === SAME)) return SAME;
    return b;
  }
  return b;
}
/** The changes that turn `a` into `b` (both slimmed trees), as a value for `patch`. */
export const diff = (a: unknown, b: unknown): unknown => { const x = d(a, b); return x === SAME ? { '~': {} } : x; };

/** Apply a diff to `a` (not changed) and return the result. */
export function patch(a: unknown, p: unknown): unknown {
  if (!isObj(p)) return p; // plain value or array: replaces
  if ('#' in p && (Array.isArray(p['#']) || p['#'] === 0)) {
    const K = typeof p.k === 'string' ? p.k : ID;
    const prev = (Array.isArray(a) ? a : []).filter(isObj), old = new Map(prev.map((x) => [x[K] as number, x]));
    const ch = p['~'] as Record<string, unknown>;
    return (Array.isArray(p['#']) ? (p['#'] as number[]) : prev.map((x) => x[K] as number)).map((id) => (String(id) in ch ? patch(old.get(id), ch[String(id)]) : old.get(id)));
  }
  if (!('~' in p)) return p; // a whole object (only inside keyed arrays and as replacements)
  const out: Record<string, unknown> = isObj(a) ? { ...a } : {};
  for (const [k, v] of Object.entries(p['~'] as Record<string, unknown>)) out[k] = patch(out[k], v);
  for (const k of (p['-'] as string[] | undefined) ?? []) delete out[k];
  return out;
}

/** Two linked ends in memory (tests). Messages go through JSON and arrive on `flush()`; `lossy` drops fast ones. */
export function loopback(): { a: Link; b: Link; flush: () => void; jam: (on: boolean) => void; lossy: (every: number) => void } {
  let jammed = false, dropEvery = 0, n = 0;
  const queue: [number, string][] = [];
  const subs: ((m: Msg) => void)[][] = [[], []], closers: (() => void)[][] = [[], []];
  let open = true;
  const end = (me: number): Link => ({
    send: (m) => { if (open) queue.push([1 - me, JSON.stringify(m)]); },
    sendFast: (m) => { if (open && !(dropEvery && ++n % dropEvery === 0)) queue.push([1 - me, JSON.stringify(m)]); },
    onMsg: (fn) => { subs[me].push(fn); },
    onClose: (fn) => { closers[me].push(fn); },
    close: () => { if (!open) return; open = false; closers.flat().forEach((f) => f()); },
    busy: () => jammed,
    route: () => 'direct',
  });
  return {
    a: end(0), b: end(1), jam: (on) => { jammed = on; }, lossy: (every) => { dropEvery = every; },
    flush: () => { while (queue.length) { const [to, s] = queue.shift()!; subs[to].forEach((f) => f(JSON.parse(s) as Msg)); } },
  };
}

