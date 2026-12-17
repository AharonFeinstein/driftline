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
  /** host -> guest: the whole game, the events since the last snapshot, and the last guest command applied */
  | { t: 'snap'; g: Game; ev: SimEvent[]; ack: number };

export interface Link {
  send(m: Msg): void;
  onMsg(fn: (m: Msg) => void): void;
  onClose(fn: () => void): void;
  close(): void;
}

/** Two linked ends in memory (tests). Messages go through JSON, and arrive when `flush()` is called. */
export function loopback(): { a: Link; b: Link; flush: () => void } {
  const queue: [number, string][] = [];
  const subs: ((m: Msg) => void)[][] = [[], []], closers: (() => void)[][] = [[], []];
  let open = true;
  const end = (me: number): Link => ({
    send: (m) => { if (open) queue.push([1 - me, JSON.stringify(m)]); },
    onMsg: (fn) => { subs[me].push(fn); },
    onClose: (fn) => { closers[me].push(fn); },
    close: () => { if (!open) return; open = false; closers.flat().forEach((f) => f()); },
  });
  return {
    a: end(0), b: end(1),
    flush: () => { while (queue.length) { const [to, s] = queue.shift()!; subs[to].forEach((f) => f(JSON.parse(s) as Msg)); } },
  };
}
