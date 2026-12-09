// The intro, played in the game engine: one live scene per narrated panel (src/game/story.ts), run by the
// real simulation (ships fly routes, turrets and the beam fire on their own) and drawn by the real renderer,
// with a scripted camera and a few cinematic extras (driftline currents, jump flashes, the ring signal).
import { think } from '../ai/pilot';
import { TAU } from '../sim/math';
import { STEP, step } from '../sim/step';
import { SHIPS } from '../sim/tuning';
import type { Rock, Ship, ShipKind, SimEvent, Team, World } from '../sim/types';
import { createWorld, spawnShip } from '../sim/world';
import { drawGlow } from '../render/draw';
import { toScreen, type View } from '../render/view';

export interface Cine {
  scene: number;
  w: World;
  /** seconds since the scene started */
  t: number;
  acc: number;
  /** jump-in flashes: where and when */
  flashes: { x: number; y: number; t: number; big?: boolean }[];
  /** timed spawns still to happen */
  queue: { at: number; make: (c: Cine) => void }[];
  /** ship the camera follows (by name), if any */
  follow?: string;
}

const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;

/** A quiet world: the planet parked far away (or placed by the scene), no gravity. */
function quietWorld(seed: number): World {
  const w = createWorld(seed);
  w.planet.gm = 0;
  w.planet.x = 1e7;
  return w;
}

/** An AI ship already moving along its route. */
function flyer(w: World, kind: ShipKind, team: Team, x: number, y: number, a: number, name: string, route: [number, number][], speed: number): Ship {
  const s = spawnShip(w, kind, team, x, y, a, name);
  s.ai = true;
  s.route = route;
  s.wp = 0;
  s.routeSpeed = speed;
  s.vx = Math.cos(a) * speed;
  s.vy = Math.sin(a) * speed;
  return s;
}

/** Deterministic scatter for scenery (not the sim's rnd: scenes must look the same every time). */
function scatter(seed: number) {
  let h = seed >>> 0;
  return () => ((h = (Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9) >>> 0) / 4294967296);
}

const GATE1: [number, number] = [0, 0];
const GATE3: [number, number] = [-2700, 150];
const SIGNAL: [number, number] = [0, 0];
const ANSWER_GATE: [number, number] = [2900, -1500];

export function makeScene(i: number): Cine {
  const c: Cine = { scene: i, w: quietWorld(11 + i), t: 0, acc: 0, flashes: [], queue: [] };
  const w = c.w;
  if (i === 0) {
    // the driftlines: haulers ride a current out of a gate
    for (let k = 0; k < 4; k++) {
      c.queue.push({ at: 0.6 + k * 2.4, make: (c) => {
        const y = (k % 2 ? 1 : -1) * (60 + k * 40);
        flyer(c.w, 'freighter', 0, GATE1[0] + 40, GATE1[1] + y, 0, `Hauler ${k}`, [[9000, y * 1.6]], 150 + k * 10);
        c.flashes.push({ x: GATE1[0] + 40, y: GATE1[1] + y, t: c.t, big: true });
      } });
    }
  } else if (i === 1) {
    // Thessaly and its rings, haulers working the ore lanes
    w.planet.x = 0; w.planet.y = 0; w.planet.r = 1500;
    const r = scatter(7), rocks: Rock[] = [];
    for (let k = 0; k < 160; k++) {
      const a = -0.9 + r() * 2.6, d = 2350 + r() * 700, s = 18 + r() * r() * 110;
      rocks.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r: s, seed: k + 1 });
    }
    w.rocks = rocks;
    for (let k = 0; k < 3; k++) {
      const d = 2700 + (k - 1) * 120, route: [number, number][] = [];
      for (let a = -0.7 + k * 0.25; a < 1.8; a += 0.12) route.push([Math.cos(a) * d, Math.sin(a) * d]);
      const a0 = -0.7 + k * 0.25;
      flyer(w, 'freighter', 0, route[0][0], route[0][1], a0 + Math.PI / 2, `Hauler ${k}`, route.slice(1), 90);
    }
  } else if (i === 2) {
    // the Ashen Reach comes through the gate: a destroyer, its fighters, and a hauler in the way
    const d = flyer(w, 'destroyer', 1, -1500, 150, 0, 'Cinderfall', [[9000, 150]], 55);
    for (const s of d.subs ?? []) s.cd = s.kind === 'beam' ? 0.5 : 0.8;
    c.flashes.push({ x: -1500, y: 150, t: 0, big: true });
    const wingY = [-520, -380, 380, 520];
    wingY.forEach((y, k) => flyer(w, k % 3 ? 'raider' : 'bomber', 1, -1300 - k * 60, 150 + y, 0, `Raider ${k}`, [[9000, 150 + y]], 55));
    for (let k = 0; k < 4; k++) {
      c.queue.push({ at: 1.4 + k * 1.3, make: (c) => {
        const y = 150 + (k - 1.5) * 160;
        flyer(c.w, 'raider', 1, GATE3[0], y, 0, `Late ${k}`, [[9000, y + (k - 1.5) * 300]], 330);
        c.flashes.push({ x: GATE3[0], y, t: c.t });
      } });
    }
    const h = flyer(w, 'freighter', 0, 900, 900, 0.15, 'Hauler', [[9000, 2000]], 35);
    h.hull = 260;
  } else if (i === 3) {
    // the Halcyon: one old carrier, launching her fighters to cover a convoy
    const a = -0.18;
    const car = flyer(w, 'carrier', 0, 0, 0, a, 'Halcyon', [[Math.cos(a) * 20000, Math.sin(a) * 20000]], 70);
    const len = SHIPS.carrier.len!;
    for (let k = 0; k < 3; k++) flyer(w, 'freighter', 0, 2600 + k * 380, -900 - k * 120 + 300, a, `Hauler ${k}`, [[Math.cos(a) * 20000 + k * 300, Math.sin(a) * 20000]], 70);
    for (let k = 0; k < 6; k++) {
      c.queue.push({ at: 1.2 + k * 1.1, make: (c) => {
        const bx = car.x + Math.cos(car.a) * len * 0.42, by = car.y + Math.sin(car.a) * len * 0.42;
        const side = k % 2 ? 1 : -1, out = car.a + side * (0.35 + (k >> 1) * 0.12);
        flyer(c.w, 'wing', 0, bx, by, car.a, `Wing ${k}`, [[bx + Math.cos(out) * 1500, by + Math.sin(out) * 1500], [bx + Math.cos(car.a) * 9000, by + Math.sin(car.a) * 9000 + side * 900]], 320);
      } });
    }
  } else if (i === 4) {
    // Kestrel and her wing, flying an S through open space
    const route: [number, number][] = [[1400, -320], [2800, 260], [4200, -240], [5600, 180], [7000, -100], [9000, 0]];
    flyer(w, 'fighter', 0, 0, 0, -0.2, 'Kestrel', route, 280);
    flyer(w, 'wing', 0, -150, -110, -0.2, 'Lark', route.map(([x, y]) => [x - 150, y - 110]), 280);
    flyer(w, 'wing', 0, -150, 110, -0.2, 'Vane', route.map(([x, y]) => [x - 150, y + 110]), 280);
    c.follow = 'Kestrel';
    c.queue.push({ at: 5.5, make: (c) => {
      for (let k = 0; k < 2; k++) flyer(c.w, 'raider', 1, 4400, -900 + k * 90, 2.2, `Raider ${k}`, [[-2000, 2400 + k * 90]], 420);
    } });
  } else {
    // something deep in the ring answers the gates
    w.planet.x = -5200; w.planet.y = 4200; w.planet.r = 2600;
    const r = scatter(31), rocks: Rock[] = [];
    for (let k = 0; k < 110; k++) {
      const a = r() * TAU, d = 650 + r() * 2600, s = 25 + r() * r() * 160;
      rocks.push({ x: SIGNAL[0] + Math.cos(a) * d, y: SIGNAL[1] + Math.sin(a) * d, r: s, seed: 300 + k });
    }
    w.rocks = rocks.filter((k) => Math.hypot(k.x + 620, k.y - 420) > k.r + 180);
    const wren = flyer(w, 'freighter', 0, -780, 520, -0.6, 'Wren', [[-620, 420]], 20);
    wren.routeSpeed = 12;
  }
  return c;
}

/** Advance a scene by real time (fixed sim steps). Returns the sim's events for effects. */
export function stepScene(c: Cine, dt: number): SimEvent[] {
  c.acc += dt;
  const ev: SimEvent[] = [];
  while (c.acc >= STEP) {
    c.acc -= STEP;
    c.t += STEP;
    for (const q of c.queue.filter((q) => q.at <= c.t)) q.make(c);
    c.queue = c.queue.filter((q) => q.at > c.t);
    const cmds: Record<number, ReturnType<typeof think>> = {};
    for (const s of c.w.ships) if (s.ai) cmds[s.id] = think(c.w, s, undefined, STEP);
    ev.push(...step(c.w, cmds, STEP));
  }
  return ev;
}

/** The scripted camera for this moment of the scene. */
export function sceneCamera(c: Cine, touch: boolean): { x: number; y: number; z: number } {
  const t = c.t, k = touch ? 0.8 : 1;
  const find = (n: string) => c.w.ships.find((s) => s.name === n);
  switch (c.scene) {
    case 0: { const u = ease(t / 11); return { x: lerp(150, 1500, u), y: 0, z: k * lerp(0.95, 0.42, u) }; }
    case 1: { const a = lerp(-0.35, 0.75, ease(t / 13)); return { x: Math.cos(a) * 2500, y: Math.sin(a) * 2500, z: k * lerp(0.28, 0.4, ease(t / 13)) }; }
    case 2: {
      const d = find('Cinderfall'), u = ease(t / 14);
      return { x: (d?.x ?? 0) + lerp(-300, 700, u), y: lerp(150, 450, u), z: k * lerp(0.42, 0.3, u) };
    }
    case 3: {
      const car = find('Halcyon'), u = ease(t / 10);
      return { x: (car?.x ?? 0) + lerp(500, 1300, u), y: (car?.y ?? 0) + lerp(-60, -250, u), z: k * lerp(0.6, 0.28, u) };
    }
    case 4: {
      const s = find('Kestrel'), u = ease(t / 12);
      return { x: (s?.x ?? 0) + (s?.vx ?? 0) * 0.5, y: (s?.y ?? 0) + (s?.vy ?? 0) * 0.5, z: k * lerp(1.25, 0.8, u) };
    }
    default: { const u = ease(t / 9); return { x: lerp(-700, 0, u), y: lerp(500, 0, u), z: k * lerp(0.3, 0.75, u) }; }
  }
}

/** Velocity for the dust streaks: what the camera is riding along with. */
export function sceneDrift(c: Cine): { vx: number; vy: number } {
  const s = c.follow ? c.w.ships.find((x) => x.name === c.follow) : undefined;
  return s ? { vx: s.vx, vy: s.vy } : { vx: 0, vy: 0 };
}

/** Gates shown in this scene. */
export function sceneGates(c: Cine): [number, number][] {
  return c.scene === 0 ? [GATE1] : c.scene === 2 ? [GATE3] : c.scene === 5 ? [ANSWER_GATE] : [];
}

/** Ships the scene paints in the player's livery. */
export const isHero = (s: Ship) => s.name === 'Kestrel';

/** Extras under the ships: driftline currents, the ring signal. */
export function drawUnder(v: View, c: Cine): void {
  const { ctx } = v, z = v.cam.z, t = c.t;
  if (c.scene === 0 || c.scene === 2) {
    // the current: luminous ribbons flowing out of the gate, with motes riding them
    const g = c.scene === 0 ? GATE1 : GATE3, hot = c.scene === 2;
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 5; k++) {
      const off = (k - 2) * 140, amp = 90 + k * 25, ph = k * 1.3;
      const yAt = (x: number) => g[1] + off * (0.3 + Math.min(1, (x - g[0]) / 4000)) + Math.sin((x - g[0]) / 900 - t * 0.6 + ph) * amp * Math.min(1, (x - g[0]) / 1500);
      ctx.strokeStyle = hot ? `rgba(255,110,80,${0.07 + k * 0.012})` : `rgba(120,180,255,${0.08 + k * 0.015})`;
      ctx.lineWidth = Math.max(2, 46 * z);
      ctx.beginPath();
      for (let x = g[0]; x < g[0] + 9000; x += 120) {
        const [sx, sy] = toScreen(v, x, yAt(x));
        if (x === g[0]) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.lineWidth = Math.max(1, 6 * z);
      ctx.strokeStyle = hot ? 'rgba(255,170,140,.10)' : 'rgba(190,225,255,.12)';
      ctx.stroke();
      for (let m = 0; m < 14; m++) {
        const x = g[0] + (((m * 650 + t * (260 + k * 40)) % 9000));
        const [sx, sy] = toScreen(v, x, yAt(x));
        drawGlow(ctx, hot ? '#ffb090' : '#bfe0ff', sx, sy, Math.max(2, 14 * z), 0.6);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  if (c.scene === 5) drawSignal(v, c);
}

/** Extras over the ships: jump flashes, ore glints, and a fade in from black. */
export function drawOver(v: View, c: Cine): void {
  const { ctx } = v, z = v.cam.z;
  ctx.globalCompositeOperation = 'lighter';
  for (const f of c.flashes) {
    const age = c.t - f.t;
    if (age < 0 || age > 1.4) continue;
    const [x, y] = toScreen(v, f.x, f.y), big = f.big ? 2.2 : 1;
    drawGlow(ctx, '#cfe4ff', x, y, (60 + age * 260) * z * big, Math.max(0, 1 - age / 1.4));
    ctx.strokeStyle = `rgba(200,225,255,${Math.max(0, 0.8 - age * 0.6)})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, (30 + age * 520) * z * big, 0, TAU); ctx.stroke();
  }
  if (c.scene === 1) {
    // driftstone: a few rocks glint blue as the light catches them
    for (const r of c.w.rocks ?? []) {
      if (r.seed % 7) continue;
      const tw = Math.max(0, Math.sin(c.t * 1.3 + r.seed));
      if (tw < 0.6) continue;
      const [x, y] = toScreen(v, r.x, r.y);
      drawGlow(ctx, '#7fe8ff', x + r.r * 0.3 * z, y - r.r * 0.2 * z, Math.max(3, r.r * 0.5 * z), (tw - 0.6) * 2);
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  const fade = Math.max(0, 1 - c.t / 0.9);
  if (fade > 0) { ctx.fillStyle = `rgba(4,6,12,${fade})`; ctx.fillRect(0, 0, v.W, v.H); }
}

/** The thing in the ring: a dark crystalline spire with glowing seams; every pulse goes out to the gate, which answers. */
const PULSE = 2.6;
function drawSignal(v: View, c: Cine): void {
  const { ctx } = v, z = v.cam.z, t = c.t;
  const [x, y] = toScreen(v, SIGNAL[0], SIGNAL[1]);
  const R = 170 * z, beat = (t % PULSE) / PULSE;
  // pulses: rings racing out toward the gate
  ctx.globalCompositeOperation = 'lighter';
  for (let n = 0; n < 3; n++) {
    const age = ((t - n * PULSE) % (PULSE * 3)) / (PULSE * 3);
    if (t < n * PULSE) continue;
    ctx.strokeStyle = `rgba(150,240,255,${0.5 * (1 - age)})`;
    ctx.lineWidth = Math.max(1.5, 10 * z * (1 - age));
    ctx.beginPath(); ctx.arc(x, y, R + age * 3600 * z, 0, TAU); ctx.stroke();
  }
  drawGlow(ctx, '#8ff0ff', x, y, R * (2.2 + beat * 0.8), 0.35 + 0.4 * (1 - beat));
  // the gate answers when a pulse reaches it
  const dist = Math.hypot(ANSWER_GATE[0] - SIGNAL[0], ANSWER_GATE[1] - SIGNAL[1]);
  const arrive = (dist / 3600) * PULSE * 3, since = ((t - arrive) % PULSE + PULSE) % PULSE;
  if (t > arrive) {
    const [gx, gy] = toScreen(v, ANSWER_GATE[0], ANSWER_GATE[1]);
    drawGlow(ctx, '#bfffff', gx, gy, 300 * z * (1 + since), Math.max(0, 1 - since * 1.2));
  }
  // the Wren's scan, reaching for it
  const wren = c.w.ships.find((s) => s.name === 'Wren');
  if (wren) {
    const [wx, wy] = toScreen(v, wren.x, wren.y);
    ctx.strokeStyle = `rgba(120,255,220,${0.25 + 0.2 * Math.sin(t * 5)})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = -t * 60;
    ctx.beginPath(); ctx.moveTo(wx, wy); ctx.lineTo(x, y); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.globalCompositeOperation = 'source-over';
  // the spire: a dark six-sided crystal, seams lit from inside
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(t * 0.05);
  const pts: [number, number][] = [];
  for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU, d = k % 2 ? R * 0.78 : R; pts.push([Math.cos(a) * d, Math.sin(a) * d]); }
  ctx.beginPath();
  pts.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.closePath();
  const g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, R * 0.1, 0, 0, R);
  g.addColorStop(0, '#1d2a33'); g.addColorStop(1, '#05080b');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = `rgba(140,240,255,${0.45 + 0.5 * (1 - beat)})`;
  ctx.lineWidth = Math.max(1, 3 * z);
  ctx.stroke();
  ctx.beginPath();
  for (const [px, py] of pts) { ctx.moveTo(0, 0); ctx.lineTo(px, py); }
  ctx.strokeStyle = `rgba(140,240,255,${0.2 + 0.4 * (1 - beat)})`;
  ctx.stroke();
  ctx.restore();
}
