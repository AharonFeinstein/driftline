// Game rules on top of the sim: the player's wing, waves, story lines, scoring, resupply.
// Plain data only, so it can be snapshotted and (later) run on a server.
import { think } from '../ai/pilot';
import { rnd, TAU } from '../sim/math';
import { step } from '../sim/step';
import { SHIPS } from '../sim/tuning';
import type { Command, Ship, SimEvent, World } from '../sim/types';
import { byId, createWorld, nearestHostile, spawnShip } from '../sim/world';

export interface Msg {
  who: string;
  text: string;
  /** world time it appears */
  t: number;
}

export interface Game {
  world: World;
  pid: number;
  wave: number;
  waveT: number;
  score: number;
  over: boolean;
  comms: Msg[];
}

export const CONTROL = 'Halcyon Control';
export const WINGMEN = ['Lark', 'Vane'] as const;
const WAVE_LINES = [
  'Kestrel, Ashen Reach raiders are hitting the ore lanes over Thessaly. Clear them out.',
  'More raiders dropping in from the outer belt. Vectoring them to you.',
  'Heavy signature. That is a bomber, Kestrel. Lock it up and use your missiles.',
  'They are committing everything they have left. Hold the lane.',
];
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

export const player = (g: Game): Ship | undefined => byId(g.world, g.pid);

export function say(g: Game, who: string, text: string, delay = 0): void {
  g.comms.push({ who, text, t: g.world.t + delay });
  if (g.comms.length > 12) g.comms.shift();
}

export function spawnWave(g: Game, n: number, base?: number, d0 = 1600): void {
  const w = g.world, p = player(g);
  const cx = p ? p.x : 0, cy = p ? p.y : 0;
  const raiders = Math.min(2 + n, 7), bombers = n >= 3 ? Math.floor((n - 1) / 2) : 0;
  const b = base ?? rnd(w) * TAU;
  for (let i = 0; i < raiders + bombers; i++) {
    const a = b + (rnd(w) - 0.5) * 0.9, d = d0 + rnd(w) * 300;
    let x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
    const pd = Math.hypot(x - w.planet.x, y - w.planet.y), R = w.planet.r + 200;
    if (pd < R) { x = w.planet.x + ((x - w.planet.x) * R) / pd; y = w.planet.y + ((y - w.planet.y) * R) / pd; }
    const bomber = i >= raiders;
    spawnShip(w, bomber ? 'bomber' : 'raider', 1, x, y, Math.atan2(cy - y, cx - x), bomber ? `Bomber ${i - raiders + 1}` : `Raider ${i + 1}`);
  }
  say(g, CONTROL, WAVE_LINES[n - 1] ?? `Wave ${n} inbound. ${raiders + bombers} contacts.`);
}

function spawnWingman(g: Game, name: string, x: number, y: number, a: number): Ship {
  const s = spawnShip(g.world, 'wing', 0, x, y, a, name);
  s.ai = true;
  s.slot = name === 'Lark' ? -1 : 1;
  return s;
}

export function newGame(seed?: number): Game {
  const world = createWorld(seed);
  const a = -0.35;
  const p = spawnShip(world, 'fighter', 0, -950, 450, a, 'Kestrel');
  const g: Game = { world, pid: p.id, wave: 1, waveT: 0, score: 0, over: false, comms: [] };
  spawnWingman(g, 'Lark', -1030, 380, a);
  spawnWingman(g, 'Vane', -1010, 540, a);
  spawnWave(g, 1, a, 780);
  return g;
}

function resupply(g: Game): void {
  const p = player(g);
  if (!p) return;
  const k = SHIPS[p.kind];
  p.mis = Math.min(k.mis, p.mis + 4);
  p.cms = Math.min(k.cms, p.cms + 3);
  p.hull = Math.min(k.hull, p.hull + 30);
  const missing = WINGMEN.filter((n) => !g.world.ships.some((s) => s.name === n));
  missing.forEach((n, i) => {
    const s = spawnWingman(g, n, p.x - Math.cos(p.a) * 220, p.y - Math.sin(p.a) * 220 + (i ? 60 : -60), p.a);
    s.mode = 'form';
  });
  say(g, CONTROL, `Wave ${g.wave} clear. Rearming you: +4 missiles, +3 flares, hull patched.${missing.length ? ' Replacement wingmen launching.' : ''} Next contacts in five seconds.`);
}

function applyRules(g: Game, ev: SimEvent[]): void {
  const w = g.world;
  for (const e of ev) {
    if (e.t === 'boom') {
      if (e.team === 1) {
        g.score += SHIPS[e.kind].pts;
        const killer = w.ships.find((s) => s.id === e.by);
        if (e.by === g.pid) { if (Math.random() < 0.45) say(g, CONTROL, pick(['Good kill, Kestrel.', 'Confirmed kill. Keep it up.', 'Splash one for Kestrel.'])); }
        else if (killer && killer.team === 0 && Math.random() < 0.6) say(g, killer.name, pick(['Splash one.', 'Got him.', 'That one is mine, Kestrel.', 'Scratch one raider.']));
      } else if (e.id === g.pid) g.over = true;
      else say(g, CONTROL, `${e.name} is down. Ejection confirmed, SAR is on the way.`);
    } else if (e.t === 'mis' && e.tg === g.pid) say(g, 'Warning', 'Missile launch detected. Flares on X.');
    else if (e.t === 'order' && e.id === g.pid) {
      w.ships.filter((s) => s.team === 0 && s.ai).forEach((s, i) =>
        say(g, s.name, e.o === 'attack' ? pick(['Copy, engaging your target.', 'On it.', 'Moving to attack.']) : pick(['Forming on your wing.', 'Copy, coming back.', 'On your wing, Kestrel.']), 0.3 + i * 0.7));
    }
  }
}

/** One fixed step of the whole game. The player's command comes from input (or the network). */
export function tickGame(g: Game, playerCmd: Command, dt: number): SimEvent[] {
  const w = g.world, p = player(g);
  const cmds: Record<number, Command> = {};
  if (p) {
    const cmd = { ...playerCmd };
    if (cmd.tgt === undefined && !byId(w, p.tgt)) {
      const n = nearestHostile(w, p);
      if (n) cmd.tgt = n.id;
    }
    cmds[p.id] = cmd;
  }
  for (const s of w.ships) if (s.ai) cmds[s.id] = think(w, s, p, dt);
  const ev = step(w, cmds, dt);
  applyRules(g, ev);
  if (!g.over && !w.ships.some((s) => s.team === 1)) {
    if (g.waveT <= 0) { g.waveT = 5; resupply(g); }
    else {
      g.waveT -= dt;
      if (g.waveT <= 0) { g.wave++; spawnWave(g, g.wave); }
    }
  }
  return ev;
}
