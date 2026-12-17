// Co-op smoothness meter, on with `?netdebug` (tests and the owner; off in normal play). Every frame it compares
// how far each drawn ship moved with how far it moved the frame before: near 0 is smooth (even turning hard),
// metres are a visible jerk (a correction or a hitch). window.__net.stats() sums it up per kind of ship; .pos() gives positions now.
import type { Game } from '../game/campaign';
import type { Ship } from '../sim/types';

interface Acc { frames: number; sum: number; max: number; jerks: number; devs: number[] }
const fresh = (): Acc => ({ frames: 0, sum: 0, max: 0, jerks: 0, devs: [] });
/** a change in per-frame movement above this (m) counts as a visible jerk */
const JERK = 2;

export function netDebug(): ((g: Game, dt: number, extra: () => Record<string, unknown>) => void) | undefined {
  if (!new URLSearchParams(location.search).has('netdebug')) return undefined;
  let last = new Map<number, Ship>(), step = new Map<number, [number, number]>(), acc: Record<string, Acc> = {}, game: Game | undefined, info: () => Record<string, unknown> = () => ({});
  let log: unknown[] = [], frame = 0;
  const reset = () => { acc = { me: fresh(), mate: fresh(), ai: fresh() }; log = []; };
  reset();
  const names = (g: Game) => new Set((g.players ?? []).map((p) => p.name));
  (window as unknown as { __net: unknown }).__net = {
    reset,
    stats: () => Object.fromEntries([...Object.entries(acc).map(([k, a]) => {
      const d = [...a.devs].sort((x, y) => x - y);
      return [k, { frames: a.frames, mean: +(a.sum / Math.max(1, a.frames)).toFixed(3), p99: +(d[Math.floor(d.length * 0.99)] ?? 0).toFixed(2), max: +a.max.toFixed(2), jerks: a.jerks }];
    }), ['net', info()], ['log', log.slice(0, 40)]]),
    pos: () => Object.fromEntries((game?.world.ships ?? []).filter((s) => names(game!).has(s.name)).map((s) => [s.name, { x: Math.round(s.x), y: Math.round(s.y), v: Math.round(Math.hypot(s.vx, s.vy)), me: s.id === game!.pid }])),
  };
  return (g, dt, extra) => {
    game = g;
    frame++;
    info = extra;
    const pl = names(g), next = new Map<number, Ship>(), steps = new Map<number, [number, number]>();
    for (const s of g.world.ships) {
      next.set(s.id, s);
      const p = last.get(s.id);
      if (!p || s.kind === 'carrier') continue;
      const mx = s.x - p.x, my = s.y - p.y, q = step.get(s.id);
      steps.set(s.id, [mx, my]);
      if (!q) continue;
      const dev = Math.hypot(mx - q[0], my - q[1]);
      if (dev > 200) continue; // relaunched or respawned
      const a = acc[s.id === g.pid ? 'me' : pl.has(s.name) ? 'mate' : 'ai'];
      a.frames++; a.sum += dev; a.max = Math.max(a.max, dev); if (dev > JERK) {
        a.jerks++;
        if (log.length < 200 && a !== acc.ai) log.push({ f: frame, n: s.name, k: s.kind, dev: +dev.toFixed(1), dx: +(s.x - p.x).toFixed(1), dy: +(s.y - p.y).toFixed(1), vdt: +(Math.hypot(p.vx, p.vy) * dt).toFixed(1), t: +g.world.t.toFixed(3) });
      }
      a.devs.push(dev);
      if (a.devs.length > 20000) a.devs.shift();
    }
    last = new Map([...next].map(([id, s]) => [id, { ...s }]));
    step = steps;
  };
}
