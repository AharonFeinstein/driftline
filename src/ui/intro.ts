// The intro, played in the game engine: one live scene per narrated panel (src/game/story.ts), run by the real
// simulation (bolts, beams, damage and explosions are the game's own) and drawn by the real renderer, over
// scenery from render/cine.ts. Ships in the intro fly on rails (`Rail`: a position for every moment) so each shot
// is framed the same every time, and beats are timed to the recorded narration.
import { think } from '../ai/pilot';
import { TAU } from '../sim/math';
import { STEP, step } from '../sim/step';
import { isCapital } from '../sim/targets';
import { SHIPS } from '../sim/tuning';
import type { Command, Rock, Ship, ShipKind, SimEvent, Team, World } from '../sim/types';
import { createWorld, spawnShip } from '../sim/world';
import { type GateLook, drawBigGate, drawCurrent, drawCutter, drawGateSpill, drawSky, drawStone, drawTrail, drawWave, scatter, type Sky, warmGate } from '../render/cine';
import { drawGlow, HUD_FONT } from '../render/draw';
import type { Fx } from '../render/fx';
import { drawBeams, drawDust, drawPlanet, drawRocks, drawShip, drawShots, drawSpace, drawVignette, showLabels } from '../render/scene';
import { toScreen, updateCamera, type View } from '../render/view';

/** Where a ship is at time `t` of its scene. Heading follows the path unless given. */
interface Pose { x: number; y: number; a?: number; tf?: number; ab?: boolean }
interface Rail { s: Ship; at: (t: number) => Pose; fire?: (t: number) => boolean; tgt?: number }

export interface Cine {
  scene: number;
  w: World;
  /** seconds since the scene started, and how long it runs */
  t: number;
  dur: number;
  acc: number;
  rails: Rail[];
  /** things still to happen */
  queue: { at: number; make: (c: Cine) => void }[];
  /** sounds for the ears only (nothing drawn): gates opening and failing. Emptied by whoever plays them. */
  cues: SimEvent[];
  /** `door`: ships come out of it (so does any gate with a current): nothing of them shows until they pass its face */
  gates: (GateLook & { on: (t: number) => number; current?: number; door?: boolean })[];
  /** engine trails: recent engine positions per fighter */
  trails: Map<number, [number, number][]>;
  /** asteroids with a vein of driftstone (scenery: drawn, not in the sim) */
  stones: { x: number; y: number; r: number; seed: number }[];
  /** where the camera started this shot (the sky and far planet slide against it) */
  ref?: { shot: number; x: number; y: number };
}

/** Scene lengths (s): the narration plus room for the picture to land. The recorded lines run 8.7, 8.2, 15.2, 16.2, 12.3, 10. */
export const SCENE_SECS = [12, 11.5, 21.2, 19, 14, 16.2];
/** Scene 2 is three shots: the gates going dark, raiders on a hauler, the Cinderfall arriving ("the whole border is burning"). */
const CUTS = [10, 13.1];
/** Scene 3 is two: the new battle carriers, then the Halcyon ("Instead, you got the Halcyon"). */
const POSTED = 7.2;
const cutsOf = (scene: number): number[] => (scene === 2 ? CUTS : scene === 3 ? [POSTED] : []);
/** Scene 5: the thing in the ring pulses every `every` s from `from`; its wave runs out at `speed` m/s. Title at `title`. */
const PULSE = { from: 1.3, every: 2.6, speed: 720, title: 10.3 };
const FADE = { in: 0.7, out: 0.6, cut: 0.22 };

const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
/** 0 before `from`, 1 after `to`, eased between. */
const ramp = (t: number, from: number, to: number) => ease((t - from) / (to - from));
const find = (c: Cine, n: string) => c.w.ships.find((s) => s.name === n && !s.dead);
const shotOf = (c: Cine) => cutsOf(c.scene).filter((x) => c.t >= x).length;

/** A point fixed to a ship: `f` ahead, `r` to its right. */
const on = (s: { x: number; y: number; a: number }, f: number, r: number): [number, number] =>
  [s.x + Math.cos(s.a) * f - Math.sin(s.a) * r, s.y + Math.sin(s.a) * f + Math.cos(s.a) * r];

function put(c: Cine, kind: ShipKind, team: Team, name: string, at: Rail['at'], more: Partial<Rail> = {}): Ship {
  const p = at(c.t), s = spawnShip(c.w, kind, team, p.x, p.y, p.a ?? 0, name);
  s.ai = false;
  for (const x of s.subs ?? []) x.cd = 1e6; // capital guns hold fire unless the scene says so
  const r = { s, at, ...more };
  c.rails.push(r);
  ride(r, c.t);
  return s;
}

/** Put a railed ship where it belongs now, moving the way its path does. */
function ride(r: Rail, t: number): void {
  const { s } = r, p = r.at(t), q = r.at(t - STEP);
  s.x = p.x; s.y = p.y;
  s.vx = (p.x - q.x) / STEP; s.vy = (p.y - q.y) / STEP;
  s.a = p.a ?? Math.atan2(s.vy, s.vx);
  s.va = 0;
  s.tf = p.tf ?? 0.8; s.ts = 0; s.abOn = !!p.ab;
}

/** A point on Thessaly's rings as they are drawn (a tipped, flattened circle: scene.ts PLANET_ART). */
function ringAt(th: number, d: number): [number, number] {
  const x = Math.cos(th) * d, y = Math.sin(th) * d * 0.34, c = Math.cos(-0.32), n = Math.sin(-0.32);
  return [x * c - y * n, x * n + y * c];
}
const MINE = ringAt(0.62, 2250), SEAM: [number, number] = [MINE[0] + 330, MINE[1] + 30];
const DARK_Y = -40000, RAID_Y = 40000, FRONT_Y = -40000;
const KESTREL = (t: number): [number, number] => [300 * t, 95 * Math.sin(t * 0.55)];
const kestrelA = (t: number) => Math.atan2(95 * 0.55 * Math.cos(t * 0.55), 300);

export function makeScene(i: number): Cine {
  const w = createWorld(11 + i);
  w.planet.gm = 0;
  w.planet.x = 1e7;
  const c: Cine = { scene: i, w, t: 0, dur: SCENE_SECS[i], acc: 0, rails: [], queue: [], cues: [], gates: [], trails: new Map(), stones: [] };
  const gate = (x: number, y: number, r: number, on: (t: number) => number, more: Partial<Cine['gates'][number]> = {}) => c.gates.push({ x, y, r, power: on(0), on, ...more });
  const boom = (x: number, y: number, phase: 'open' | 'in', kind: ShipKind, r: number): SimEvent => ({ t: 'jump', phase, x, y, a: 0, id: -1, kind, r });

  if (i === 0) {
    // riding the current, back up it to the gate it pours from, and the next hauler coming through
    gate(0, 0, 440, () => 1, { current: 330 });
    [[1750, -150, 150], [2380, 90, 165], [3050, -60, 150]].forEach(([x, y, v], k) =>
      put(c, 'freighter', 0, `Hauler ${k}`, (t) => ({ x: x + v * t, y: y + 26 * Math.sin(t * 0.5 + k) })));
    [[5.6, -40, 210], [8.6, 95, 210]].forEach(([at, y, v], k) => c.queue.push({ at, make: (c) => {
      put(c, 'freighter', 0, `Late ${k}`, (t) => ({ x: -130 + v * (t - at), y: y + 14 * Math.sin(t * 0.5) }));
      c.cues.push(boom(0, y, 'open', 'freighter', 122));
    } }));
  } else if (i === 1) {
    // a hauler cutting driftstone, then out to the whole field: Thessaly's rings
    w.planet.x = 0; w.planet.y = 0; w.planet.r = 1500;
    const r = scatter(7), rocks: Rock[] = [];
    const miners: [number, number, number][] = [[MINE[0], MINE[1], 0.09], [...ringAt(0.05, 2450), 1.2], [...ringAt(1.15, 2350), 2.6], [...ringAt(1.7, 2050), 2.9]];
    for (let k = 0; k < 330; k++) {
      const [x, y] = ringAt(-0.9 + r() * 3.6, 1790 + r() * 920), s = 7 + r() ** 3 * 58;
      if (miners.every(([mx, my], n) => Math.hypot(x - mx, y - my) > s + (n ? 170 : 250)) && Math.hypot(x - SEAM[0], y - SEAM[1]) > s + 150) (k % 11 === 0 && s > 9 ? c.stones : rocks).push({ x, y, r: s, seed: k + 1 });
    }
    w.rocks = rocks;
    miners.forEach(([x, y, a], k) => put(c, 'freighter', 0, k ? `Miner ${k}` : 'Miner', (t) => ({ x: x + Math.cos(a) * 3 * t, y: y + Math.sin(a) * 3 * t, a, tf: 0.1 })));
  } else if (i === 2) {
    // 1: the Reach's own gates, its fighters passing; then the gates fail, nearest last ("one by one its gates went dark")
    const dies = (at: number) => (t: number) => (t < at ? 1 : t < at + 0.7 ? (Math.sin(t * 61) > 0 ? 0.75 : 0.15) * (1 - (t - at) / 0.7) : 0);
    [[1290, -250, 130, 7.6], [820, -120, 210, 8.3], [0, 60, 400, 9]].forEach(([x, y, r, at]) => {
      gate(x, DARK_Y + y, r, dies(at), { door: x === 0 });
      c.queue.push({ at, make: (c) => { c.cues.push({ t: 'jump', phase: 'in', x, y: DARK_Y + y, a: 0, id: -1, kind: 'freighter', r: 122 }); } });
    });
    [[0, 0], [-110, -75], [-110, 75]].forEach(([dx, dy], k) => put(c, 'raider', 1, `Patrol ${k}`, (t) => ({ x: -300 + dx + 260 * t, y: DARK_Y + 40 + dy - 24 * t, tf: 0.9 })));
    // 2: raiders tear into a hauler ("spending its last fuel on raids")
    c.queue.push({ at: CUTS[0] - 0.1, make: (c) => {
      const T0 = CUTS[0], h = put(c, 'freighter', 0, 'Prey', (t) => ({ x: 75 * (t - T0), y: RAID_Y, a: 0.05 }));
      h.hull = 270;
      [[-1050, -330, 0.32, 0], [-1250, 300, -0.26, 0.25], [-1700, -120, 0.08, 0.5]].forEach(([x, y, a, wait], k) =>
        put(c, 'raider', 1, `Raider ${k}`, (t) => { const d = 520 * (t - T0 - wait * 0.4); return { x: x + Math.cos(a) * d, y: RAID_Y + y + Math.sin(a) * d, a, ab: true, tf: 1 }; },
          { tgt: h.id, fire: (t) => t > T0 + 0.35 + wait && t < T0 + 2.6 }));
    } });
    // 3: the Cinderfall comes through ("and the whole border is burning")
    gate(0, 0, 640, (t) => ramp(t, CUTS[1] - 0.3, CUTS[1] + 0.8), { hot: true, current: 420 });
    c.queue.push({ at: CUTS[1], make: (c) => {
      const T0 = CUTS[1], half = SHIPS.destroyer.len! / 2;
      const d = put(c, 'destroyer', 1, 'Cinderfall', (t) => ({ x: -half - 40 + 175 * (t - T0), y: 40, a: 0 }));
      const prey = put(c, 'freighter', 0, 'Prey 2', (t) => ({ x: 1720 + 60 * (t - T0), y: 400, a: 0.12 }));
      prey.hull = 150;
      const beam = d.subs!.find((x) => x.kind === 'beam')!;
      c.queue.push({ at: T0 + 1.9, make: () => { beam.tgt = prey.id; beam.cd = 0; } });
      for (let k = 0; k < 5; k++) {
        const at = T0 + 1.2 + k * 0.75, y = [-330, 400, -430, 300, -250][k];
        c.queue.push({ at, make: (c) => { put(c, k === 2 ? 'bomber' : 'raider', 1, `Escort ${k}`, (t) => ({ x: -40 + 330 * (t - at), y: y + (y > 0 ? 24 : -24) * (t - at), tf: 1 })); } });
      }
      c.cues.push(boom(0, 0, 'in', 'destroyer', SHIPS.destroyer.r));
    } });
  } else if (i === 3) {
    // 1: the posting every pilot wants: the Republic's new battle carriers on the front line, fighters sweeping past
    [[250, -60], [-780, -640], [-780, 560]].forEach(([x, y], k) => put(c, 'bastion', 0, `Front ${k}`, (t) => ({ x: x + 85 * t, y: FRONT_Y + y, a: 0, tf: 0.7 })));
    [[0.4, -330], [2.6, 250]].forEach(([at, y]) => [[0, 0], [-120, -80], [-120, 80]].forEach(([dx, dy], k) =>
      put(c, 'wing', 0, `Flight ${y} ${k}`, (t) => ({ x: -1750 + dx + 620 * (t - at), y: FRONT_Y + y + dy, tf: 1, ab: true }))));
    // 2: the one you got: the Halcyon, her deck all but empty, then out to the haulers she minds
    c.queue.push({ at: POSTED - 0.1, make: (c) => {
      const T0 = POSTED, a = -0.16;
      const where = (t: number) => ({ x: Math.cos(a) * 60 * (t - T0), y: Math.sin(a) * 60 * (t - T0), a });
      put(c, 'carrier', 0, 'Halcyon', (t) => ({ ...where(t), tf: 0.6 }));
      for (let k = 0; k < 3; k++) put(c, 'freighter', 0, `Hauler ${k}`, (t) => { const [x, y] = on(where(t), 1750 + k * 400, -520 + k * 90); return { x, y, a }; });
      for (let k = 0; k < 2; k++) {
        const at = T0 + 1.2 + k * 2.4, side = k % 2 ? 1 : -1;
        c.queue.push({ at, make: (c) => { put(c, 'wing', 0, `Wing ${k}`, (t) => {
          // a hard run down the deck, then off the bow and peeling out to one side
          const u = Math.max(0, t - at), run = u < 2.3 ? 95 * u * u : 95 * 2.3 * 2.3 + 437 * (u - 2.3), f = -520 + run, out = Math.max(0, f - 760);
          const [x, y] = on(where(t), f, side * (0.5 * out * out) / (out + 1100)), h = on(where(t), f + 5, side * (0.5 * (out + 5) ** 2) / (out + 1105));
          return { x, y, a: out > 0 ? Math.atan2(h[1] - y, h[0] - x) : a, tf: 1, ab: u < 3.2 };
        }); } });
      }
    } });
  } else if (i === 4) {
    // you; then Lark and Vane slide in on your wing as they're named; then Venn's training drones
    const k0 = put(c, 'fighter', 0, 'Kestrel', (t) => { const [x, y] = KESTREL(t); return { x, y, tf: 1, ab: t > 7.7 && t < 11.6 }; });
    const wing = (n: string, side: number, from: number) => put(c, 'wing', 0, n, (t) => {
      const u = ramp(t, from, from + 1.9), K = KESTREL(t), [x, y] = on({ x: K[0], y: K[1], a: kestrelA(t) }, lerp(-560, -82, u), side * lerp(330, 84, u) + side * ramp(t, 8, 10) * 25);
      return { x, y, a: kestrelA(t) - side * 0.35 * Math.sin(Math.PI * u) * (u < 1 ? 1 : 0), tf: 1, ab: u > 0 && u < 0.8 };
    });
    const lark = wing('Lark', -1, 2.6), vane = wing('Vane', 1, 3.2), T = 7.7;
    c.queue.push({ at: T, make: (c) => {
      const raid = (n: string, side: number) => put(c, 'raider', 1, n, (t) => {
        // cut across the nose from the side, then run for it straight ahead, jinking
        const u = ramp(t, T, T + 1.7), K = KESTREL(t), a = kestrelA(t);
        const [x, y] = on({ x: K[0], y: K[1], a }, lerp(620, side > 0 ? 330 : 420, u), side * lerp(-900, side > 0 ? 0 : 109, u) + 10 * Math.sin(t * 3 + side) * u);
        return { x, y, a: a + side * 1.0 * (1 - u), tf: 1, ab: true };
      });
      const r0 = raid('Drone 1', 1), r1 = raid('Drone 2', -1);
      r1.shield = 0; r1.hull = 30; // the wing's shots mostly miss a jinking ship: a few hits do it
      for (const r of c.rails) {
        if (r.s === k0) { r.tgt = r0.id; r.fire = (t) => t > T + 1.6 && !r0.dead; }
        if (r.s === lark) { r.tgt = r1.id; r.fire = (t) => t > T + 2.4 && !r1.dead; }
        if (r.s === vane) { r.tgt = r1.id; r.fire = (t) => t > T + 2.9 && !r1.dead; }
      }
    } });
  } else {
    // a giant driftstone crystal deep in the ring, pulsing: a signal running out into empty space
    const r = scatter(31), rocks: Rock[] = [];
    for (let k = 0; k < 130; k++) {
      const a = r() * TAU, d = 430 + r() * 1900, s = 12 + r() ** 2.4 * 120, x = Math.cos(a) * d, y = Math.sin(a) * d * 0.8;
      if (Math.hypot(x + 560, y - 300) > s + 190 && d > s + 420) rocks.push({ x, y, r: s, seed: 300 + k });
    }
    w.rocks = rocks;
    put(c, 'freighter', 0, 'Wren', (t) => ({ x: -640 + 9 * t, y: 345 - 5 * t, a: -0.5, tf: 0.15 }));
  }
  return c;
}

/** Advance a scene by real time (fixed sim steps). Returns the sim's events for effects and sound. */
export function stepScene(c: Cine, dt: number): SimEvent[] {
  c.acc += dt;
  const ev: SimEvent[] = [];
  while (c.acc >= STEP) {
    c.acc -= STEP;
    c.t += STEP;
    const due = c.queue.filter((q) => q.at <= c.t);
    c.queue = c.queue.filter((q) => q.at > c.t);
    for (const q of due) q.make(c); // may queue more
    const cmds: Record<number, Command> = {};
    for (const s of c.w.ships) if (s.ai) cmds[s.id] = think(c.w, s, undefined, STEP);
    for (const r of c.rails) if (r.fire?.(c.t)) { cmds[r.s.id] = { fire: true, tgt: r.tgt }; r.s.wep = 100; }
    ev.push(...step(c.w, cmds, STEP));
    for (const r of c.rails) if (!r.s.dead) ride(r, c.t);
    for (const g of c.gates) g.power = g.on(c.t);
    for (const s of c.w.ships) {
      if (isCapital(s) || s.dead) continue;
      const tr = c.trails.get(s.id) ?? [];
      tr.push(on(s, -SHIPS[s.kind].r * 1.1, 0));
      if (tr.length > 34) tr.shift();
      c.trails.set(s.id, tr);
    }
  }
  return ev;
}

/** The scripted camera: what it looks at, and the zoom on a 1280 x 760 screen. */
function sceneCamera(c: Cine): { x: number; y: number; z: number } {
  const t = c.t;
  switch (c.scene) {
    case 0: { const u = ramp(t, 0.6, 7.6); return { x: lerp(2350, 640, u) - 14 * Math.max(0, t - 7), y: 0, z: lerp(1.05, 0.68, u) }; }
    case 1: { const u = ramp(t, 1.7, 8.2); return { x: lerp(MINE[0] + 130, 560, u), y: lerp(MINE[1] + 5, 60, u) + 5 * t, z: 1.35 * (0.212 / 1.35) ** u }; }
    case 2: {
      if (t < CUTS[0]) return { x: 560 + 4 * t, y: DARK_Y - 30, z: 0.65 + 0.005 * t };
      if (t < CUTS[1]) { const u = t - CUTS[0]; return { x: 75 * u + 30, y: RAID_Y, z: 1.3 - 0.09 * u }; }
      const u = ramp(t, CUTS[1], CUTS[1] + 7);
      return { x: lerp(300, 960, u), y: lerp(20, 110, u), z: lerp(0.74, 0.47, u) };
    }
    case 3: {
      if (t < POSTED) return { x: -60 + 60 * t, y: FRONT_Y - 20, z: 0.5 - 0.013 * t };
      const s = find(c, 'Halcyon')!, u = ramp(t, POSTED + 1.6, POSTED + 9), [x, y] = on(s, lerp(-210, 830, u), lerp(10, -110, u));
      return { x, y, z: 1.55 * (0.37 / 1.55) ** u };
    }
    case 4: {
      const [x, y] = KESTREL(t), u = ramp(t, 2.2, 4.6), f = ramp(t, 7.2, 9);
      return { x: x + lerp(lerp(25, -25, u), 150, f), y: y * 0.85 + 24 * (u - f), z: lerp(lerp(3.6, 2.3, u), 1.55, f) };
    }
    default: { const u = ramp(t, 0.5, 9); return { x: lerp(-330, 60, u), y: lerp(60, -10, u), z: lerp(0.95, 0.6, u) }; }
  }
}

/** Backdrop of each scene (and shot): sky, and Thessaly parked far off at a place on the screen (fractions of it). */
interface Back { sky: Sky; planet?: { x: number; y: number; r: number } }
function backOf(c: Cine): Back {
  switch (c.scene) {
    case 0: return { sky: 'drift' };
    case 1: return { sky: 'ice' };
    case 2: return shotOf(c) === 2 ? { sky: 'ember', planet: { x: 0.8, y: 0.9, r: 0.62 } } : { sky: 'ember' };
    case 3: return shotOf(c) === 0 ? { sky: 'ember' } : { sky: 'drift', planet: { x: 0.86, y: 0.12, r: 0.42 } };
    case 4: return { sky: 'ice', planet: { x: 0.45, y: 1.32, r: 0.95 } };
    default: return { sky: 'deep', planet: { x: 0.06, y: 1.05, r: 0.55 } };
  }
}

/** Draw the scene: the game's renderer over the painted scenery, no HUD or labels. */
export function renderCine(v: View, c: Cine, fx: Fx, now: number, dt: number): void {
  const { ctx, W, H } = v, w = c.w, t = c.t, look = sceneCamera(c), back = backOf(c), shot = shotOf(c);
  const k = Math.max(0.5, Math.min(2, Math.min(W / 1280, H / 640)));
  updateCamera(v, undefined, dt); // only decays shake
  v.cam.z = look.z * k; v.cam.x = look.x; v.cam.init = true;
  v.cam.y = look.y + (H * (H < 500 ? 0.12 : 0.07)) / v.cam.z; // the picture sits a little high, clear of the caption
  if (!c.ref) for (const g of c.gates) warmGate(!!g.hot); // first frame, still black
  if (!c.ref || c.ref.shot !== shot) c.ref = { shot, x: look.x, y: look.y };
  const dx = (look.x - c.ref.x) * v.cam.z, dy = (look.y - c.ref.y) * v.cam.z;
  if (back.planet) {
    const p = back.planet, P = w.planet, sx = p.x * W - dx * 0.045, sy = p.y * H - dy * 0.045;
    P.r = (p.r * H) / v.cam.z;
    P.x = v.cam.x + (sx - W / 2) / v.cam.z; P.y = v.cam.y + (sy - H / 2) / v.cam.z;
  }
  showLabels(false);
  drawSpace(v, now / 1000);
  drawSky(v, back.sky, dx, dy, now / 1000);
  drawPlanet(v, w.planet);
  const hero = find(c, 'Kestrel');
  drawDust(v, hero ?? { vx: 0, vy: 0 });
  for (const g of c.gates) if (g.current) drawCurrent(v, g, g.current, t);
  for (const g of c.gates) drawBigGate(v, g, t);
  // a ship still coming through a gate shows only what's past the gate's face, engine trail included
  const doorOf = (s: Ship) => c.gates.find((g) => (g.current || g.door) && Math.abs(s.y - g.y) < g.r);
  const pastDoor = (g: GateLook | undefined, draw: () => void): void => {
    if (!g) { draw(); return; }
    ctx.save(); ctx.beginPath(); ctx.rect(toScreen(v, g.x, 0)[0], 0, W * 2, H); ctx.clip();
    draw();
    ctx.restore();
  };
  for (const [id, pts] of c.trails) {
    const s = w.ships.find((o) => o.id === id && !o.dead);
    if (!s) { c.trails.delete(id); continue; }
    pastDoor(doorOf(s), () => drawTrail(v, pts, SHIPS[s.kind].r * 0.8, s.team ? '255,120,70' : s === hero ? '255,205,130' : '110,215,255'));
  }
  if (c.scene === 5) drawAnswer(v, c);
  drawRocks(v, w);
  if (c.scene === 1) drawMining(v, c);
  const ship = (s: Ship): void => {
    const door = doorOf(s), reach = SHIPS[s.kind].len ? SHIPS[s.kind].len! / 2 : SHIPS[s.kind].r;
    if (!door || s.x - reach > door.x) { drawShip(v, s, s === hero); return; }
    pastDoor(door, () => drawShip(v, s, false));
    if (s.x + reach > door.x) drawGateSpill(v, door, SHIPS[s.kind].wid ? SHIPS[s.kind].wid! / 2 : 30, s.y);
  };
  for (const s of w.ships) if (isCapital(s) && Math.abs(s.y - look.y) < 9000) ship(s);
  drawShots(v, w);
  for (const s of w.ships) if (!isCapital(s) && Math.abs(s.y - look.y) < 9000) ship(s);
  drawBeams(v, w);
  if (c.scene === 4) for (const [n, from, to] of TAGS) drawTag(v, find(c, n), n, Math.min(ramp(t, from, from + 0.5), 1 - ramp(t, to, to + 0.5)));
  fx.draw(v, dt);
  drawVignette(v);
  if (c.scene === 5) drawTitle(v, t);
  // fades: in, out, and a quick dip at each cut inside the scene
  let dark = Math.max(1 - t / FADE.in, (t - (c.dur - FADE.out)) / FADE.out);
  for (const at of cutsOf(c.scene)) dark = Math.max(dark, 1 - Math.abs(t - at) / FADE.cut);
  if (dark > 0) { ctx.fillStyle = `rgba(2,3,7,${Math.min(1, dark)})`; ctx.fillRect(0, 0, W, H); }
  showLabels(true);
}

/** Names shown ahead of ships (above or below, phones cut them off) in the Kestrel scene: [ship, from, to] (s). */
const TAGS: [string, number, number][] = [['Lark', 4.2, 7.5], ['Vane', 4.7, 7.5], ['Drone 1', 8.3, 13], ['Drone 2', 8.3, 13]];
function drawTag(v: View, s: Ship | undefined, name: string, alpha: number): void {
  if (!s || alpha <= 0) return;
  const { ctx } = v, [x, y] = toScreen(v, s.x, s.y), off = SHIPS[s.kind].r * 1.7 * v.cam.z;
  ctx.globalAlpha = alpha;
  ctx.font = `600 15px ${HUD_FONT}`;
  ctx.textAlign = 'left';
  ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 5;
  ctx.fillStyle = s.team ? '#ffb08a' : '#a8ecff';
  ctx.fillText(name, x + off, y + 5);
  ctx.shadowBlur = 0; ctx.globalAlpha = 1;
}

/** Cutting lasers, the glowing seam, and cut driftstone drifting to the hold. */
function drawMining(v: View, c: Cine): void {
  const t = c.t, m = find(c, 'Miner');
  for (const r of c.stones) drawStone(v, 'driftstone', r.x, r.y, r.r * 1.25, r.seed, 0.35 + 0.3 * Math.sin(t * 1.4 + r.seed));
  drawStone(v, 'driftstone', SEAM[0], SEAM[1], 118, 0.12 + t * 0.006, 0.4 + 0.25 * Math.sin(t * 2.1));
  if (!m) return;
  const [nx, ny] = on(m, 118, 0);
  for (let k = 0; k < 6; k++) { // chunks on their way in
    const u = (t * 0.16 + k / 6) % 1, side = Math.sin(k * 2.4) * 46;
    drawStone(v, 'shard', lerp(SEAM[0] - 95, nx + 10, u), lerp(SEAM[1] + side, ny + side * 0.2, u), 9 + (k % 3) * 3, t * 0.7 + k, 0.8 * Math.sin(Math.PI * u));
  }
  drawCutter(v, nx, ny, SEAM[0] - 72, SEAM[1] + 14 * Math.sin(t * 0.9));
}

/** The thing in the ring: a giant driftstone cluster. Every pulse runs out through the rocks and away. */
function drawAnswer(v: View, c: Cine): void {
  const { ctx } = v, z = v.cam.z, t = c.t, since = t - PULSE.from, beat = since < 0 ? 0 : Math.exp(-(since % PULSE.every) * 1.5);
  for (let n = 0; n <= Math.floor(since / PULSE.every); n++) {
    const age = since - n * PULSE.every, R = 120 + age * PULSE.speed;
    if (since < 0 || age > 3.4) continue;
    drawWave(v, 0, 0, R, 0.75 * (1 - age / 3.4));
    ctx.globalCompositeOperation = 'lighter';
    for (const r of c.w.rocks ?? []) { // rocks flare as it passes
      const d = Math.abs(Math.hypot(r.x, r.y) - R);
      if (d > 170) continue;
      const [x, y] = toScreen(v, r.x, r.y);
      drawGlow(ctx, '#7fe8ff', x, y, r.r * 2.1 * z, (1 - d / 170) * 0.8 * (1 - age / 3.4));
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  // the Wren's survey beam sweeping over it
  const wren = find(c, 'Wren');
  if (wren) {
    const [x, y] = toScreen(v, ...on(wren, 115, 0)), [tx, ty] = toScreen(v, 0, 0), a = Math.atan2(ty - y, tx - x) + 0.1 * Math.sin(t * 1.3), L = Math.hypot(tx - x, ty - y) * 1.15;
    const g = ctx.createRadialGradient(x, y, 0, x, y, L);
    g.addColorStop(0, 'rgba(140,255,220,.13)'); g.addColorStop(1, 'rgba(140,255,220,0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g;
    for (let h = 0.2; h > 0.01; h -= 0.024) { ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, L, a - h, a + h); ctx.closePath(); ctx.fill(); }
    ctx.globalCompositeOperation = 'source-over';
  }
  drawStone(v, 'spire', 0, 0, 285, t * 0.02, 0.05 + beat);
}

/** The game's name over the last shot. */
function drawTitle(v: View, t: number): void {
  const u = ramp(t, PULSE.title, PULSE.title + 1.4);
  if (u <= 0) return;
  const { ctx, W, H } = v, size = Math.min(W * 0.085, H * 0.19), word = 'DRIFTLINE', gap = size * lerp(0.62, 0.34, u);
  ctx.fillStyle = `rgba(2,4,9,${0.62 * u})`;
  ctx.fillRect(0, 0, W, H);
  ctx.font = `600 ${size}px ${HUD_FONT}`;
  ctx.textAlign = 'left';
  const ws = [...word].map((ch) => ctx.measureText(ch).width), total = ws.reduce((a, b) => a + b, 0) + gap * (word.length - 1);
  ctx.save();
  ctx.shadowColor = `rgba(90,220,255,${0.9 * u})`; ctx.shadowBlur = size * 0.35;
  ctx.fillStyle = `rgba(232,250,255,${u})`;
  let x = (W - total) / 2;
  [...word].forEach((ch, i) => { ctx.fillText(ch, x, H * 0.47); x += ws[i] + gap; });
  ctx.restore();
}

/** An ear at the camera: the sound code hears events relative to a ship, so give it an invisible one. */
let ear: Ship | undefined;
export function hear(v: View, c: Cine, ev: SimEvent[], play: (ev: SimEvent[], w: World, pid: number) => void): void {
  const all = [...ev, ...c.cues.splice(0)];
  if (!all.length) return;
  ear ??= spawnShip(createWorld(1), 'fighter', 0, 0, 0, 0, 'ear');
  ear.id = -7; ear.x = v.cam.x; ear.y = v.cam.y;
  // a wide shot sees further than a pilot hears: bring what's on screen within earshot
  const k = Math.min(1, v.cam.z * 0.8), e = ear;
  play(all.map((o) => ('x' in o ? { ...o, x: e.x + (o.x - e.x) * k, y: e.y + (o.y - e.y) * k } : o)), { ...c.w, ships: [...c.w.ships, e] }, e.id);
}
