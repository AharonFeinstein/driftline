// The world: space, planet, shots, ships with visible thrusters, and the predicted path.
import { drawRolled, drawTipTrails, rollOf } from './roll';
import { cl, TAU } from '../sim/math';
import { rockVel } from '../sim/capital';
import { BAY, BEAM, ROCK, SHIPS } from '../sim/tuning';
import { isCapital, isHauler, subPos } from '../sim/targets';
import type { Planet, Rock, Ship, World } from '../sim/types';
import { C, drawGlow, txt } from './draw';
import { artEngines, damageSprite, planetArt, rockArt, shipSprite, type Livery, type Sprite } from './shipArt';
import { toScreen, type View } from './view';
import { drawParts } from './parts';
import { maxHull } from '../sim/world';

/** Ships are drawn larger than their collision radius so heading reads at a glance. */
export const SHIP_ART_SCALE = 1.35;

let seed = 7;
const sr = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const STARS = [0.05, 0.12, 0.26].map((p, i) =>
  Array.from({ length: 140 - i * 40 }, () => ({ x: sr(), y: sr(), b: 0.25 + sr() * 0.75, s: 0.6 + i * 0.5 + sr() * 0.5, tw: sr() * TAU, p })));
const NEBULAE: [number, number, number, string][] = [
  [2600, -1900, 1000, 'rgba(150,60,190,.20)'],
  [-2300, 1600, 1100, 'rgba(30,130,150,.16)'],
  [600, 2600, 800, 'rgba(200,70,110,.10)'],
];

/** Bolt looks by weapon. */
const BOLT_LOOK: Record<string, { len: number; w: number; glow: string; core: string }> = {
  pulse: { len: 26, w: 6, glow: 'rgba(63,224,192,.35)', core: '#d8fff6' },
  enemy: { len: 26, w: 6, glow: 'rgba(255,90,70,.35)', core: '#ffd0c4' },
  flak: { len: 12, w: 5, glow: 'rgba(255,180,70,.45)', core: '#fff0c8' },
  rail: { len: 70, w: 5, glow: 'rgba(220,235,255,.4)', core: '#ffffff' },
  ion: { len: 22, w: 8, glow: 'rgba(140,120,255,.45)', core: '#e6e0ff' },
};

/** Name labels on ships, the planet and gates (off for the cinematic intro). */
let labels = true;
export function showLabels(on: boolean): void { labels = on; }

export function drawSpace(v: View, t: number): void {
  const { ctx, W, H, cam } = v;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  for (const [nx, ny, r, c] of NEBULAE) {
    const x = W / 2 + (nx - cam.x) * 0.25 * cam.z, y = H / 2 + (ny - cam.y) * 0.25 * cam.z, R = r * Math.max(0.6, cam.z);
    const g = ctx.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, c);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  for (const layer of STARS) for (const s of layer) {
    const x = (((s.x * W - cam.x * s.p * cam.z) % W) + W) % W, y = (((s.y * H - cam.y * s.p * cam.z) % H) + H) % H;
    ctx.fillStyle = `rgba(220,232,255,${s.b * (0.85 + 0.15 * Math.sin(t * 1.3 + s.tw))})`;
    ctx.beginPath();
    ctx.arc(x, y, s.s * 0.6, 0, TAU);
    ctx.fill();
  }
}

/** World-fixed motion cues: without them open space gives no sense of speed or direction. */
export const MOTION_CUES = {
  dustTile: 520,
  dustPerTile: 16,
  /** streak length = speed x this (seconds of travel shown) */
  dustStreak: 0.05,
  dustAlpha: 0.5,
};

/** Integer hash -> 0..1, stable per tile so dust never moves or flickers. */
function hash(ix: number, iy: number, i: number): number {
  let h = (ix * 374761393 + iy * 668265263 + i * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Dust fixed in space. It streams past as you fly and stretches into streaks with speed. */
export function drawDust(v: View, vel: { vx: number; vy: number }): void {
  const { ctx, W, H, cam } = v, M = MOTION_CUES, T = M.dustTile;
  const x0 = cam.x - W / 2 / cam.z, x1 = cam.x + W / 2 / cam.z, y0 = cam.y - H / 2 / cam.z, y1 = cam.y + H / 2 / cam.z;
  const lx = vel.vx * M.dustStreak * cam.z, ly = vel.vy * M.dustStreak * cam.z, streak = Math.hypot(lx, ly) > 1.5;
  ctx.lineCap = 'round';
  for (let tx = Math.floor(x0 / T); tx <= Math.floor(x1 / T); tx++) {
    for (let ty = Math.floor(y0 / T); ty <= Math.floor(y1 / T); ty++) {
      for (let i = 0; i < M.dustPerTile; i++) {
        const wx = (tx + hash(tx, ty, i)) * T, wy = (ty + hash(ty, tx, i + 99)) * T, b = 0.35 + hash(tx, ty, i + 7) * 0.65;
        const [sx, sy] = toScreen(v, wx, wy);
        if (sx < -20 || sy < -20 || sx > W + 20 || sy > H + 20) continue;
        const a = M.dustAlpha * b;
        if (streak) {
          ctx.strokeStyle = `rgba(200,215,240,${a})`;
          ctx.lineWidth = 1.2 + b;
          ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - lx, sy - ly); ctx.stroke();
        } else {
          ctx.fillStyle = `rgba(200,215,240,${a})`;
          ctx.beginPath(); ctx.arc(sx, sy, 0.8 + b * 0.8, 0, TAU); ctx.fill();
        }
      }
    }
  }
}

/** Asteroid spin, rad/s for a 60 m rock (0.4-1x by seed; smaller rocks a bit faster, big ones slower). */
const ROCK_SPIN = 0.07;
/** Rocks fade over this many metres inside their field's rim (where they wrap round). */
const ROCK_FADE = 220;
/** Sunlit edge: how far (fraction of the drawn rock) its pale silhouette sits toward the light. */
const ROCK_LIT = 0.007;

/** Asteroid outlines (the fallback before the art loads): a lumpy polygon per rock, cached as unit offsets. */
const rockShape = new Map<number, { pts: [number, number][]; craters: [number, number, number][] }>();
function rockOf(seed: number) {
  let sh = rockShape.get(seed);
  if (!sh) {
    let h = seed * 2654435761 >>> 0;
    const r = () => ((h = (Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9) >>> 0) / 4294967296);
    const n = 13 + Math.floor(r() * 6), pts: [number, number][] = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU, d = 0.82 + r() * 0.3; pts.push([Math.cos(a) * d, Math.sin(a) * d]); }
    const craters: [number, number, number][] = [];
    for (let i = 0; i < 4 + Math.floor(r() * 4); i++) { const a = r() * TAU, d = r() * 0.6; craters.push([Math.cos(a) * d, Math.sin(a) * d, 0.08 + r() * 0.16]); }
    sh = { pts, craters };
    rockShape.set(seed, sh);
  }
  return sh;
}

/**
 * `lead`: seconds since the last sim step. The sim steps at a fixed 60 Hz but frames don't line up with it
 * (some frames get no step, some two), so rocks are drawn moved and turned on by `lead` to stay smooth.
 * Ships and shots get the same from render/smooth.ts.
 */
export function drawRocks(v: View, w: World, lead = 0): void {
  const { ctx, W, H } = v, z = v.cam.z, t = w.t + lead;
  for (const rk of w.rocks ?? []) {
    const [vx, vy] = rockVel(w, rk);
    const [x, y] = toScreen(v, rk.x + vx * lead, rk.y + vy * lead), r = rk.r * z;
    if (x + r < 0 || x - r > W || y + r < 0 || y - r > H) continue;
    // all spin the same way, slowly; big rocks slower
    const spin = ROCK_SPIN * (0.4 + 0.6 * (((rk.seed >> 3) % 97) / 96)) * Math.min(1.5, Math.sqrt(60 / rk.r));
    const sh = rockOf(rk.seed), rot = rk.seed * 0.7 + t * spin;
    // near its field's rim a rock fades, so drifting out and back in on the far side never pops
    const f = rk.f !== undefined ? w.rockFields?.[rk.f] : undefined;
    const fade = f ? Math.max(0, Math.min(1, (f.r - Math.hypot(rk.x - f.x, rk.y - f.y)) / ROCK_FADE + 0.15)) : 1;
    if (fade <= 0) continue;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(x, y);
    const ra = rockArt(rk.seed);
    if (ra) {
      // generated art, sized so the rock's area matches its collision circle. Edge definition: the rock's
      // silhouette in pale light, nudged toward the light (upper left, fixed on screen while the rock spins),
      // shows as a thin sunlit edge; a whisper of a halo all round keeps the shadow side off the black.
      const d = r * 2 * ra.k, dr = d * (ra.rim.width / ra.img.width), o = Math.max(1, d * ROCK_LIT);
      ctx.save(); ctx.translate(-o, -o); ctx.rotate(rot); ctx.drawImage(ra.lit, -d / 2, -d / 2, d, d); ctx.restore();
      ctx.rotate(rot);
      ctx.drawImage(ra.rim, -dr / 2, -dr / 2, dr, dr);
      ctx.drawImage(ra.img, -d / 2, -d / 2, d, d);
      ctx.restore();
      continue;
    }
    ctx.rotate(rot);
    ctx.beginPath();
    sh.pts.forEach(([px, py], i) => (i ? ctx.lineTo(px * r, py * r) : ctx.moveTo(px * r, py * r)));
    ctx.closePath();
    const g = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r * 1.1);
    g.addColorStop(0, '#6f675f'); g.addColorStop(0.55, '#3d3732'); g.addColorStop(1, '#16130f');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.6)';
    ctx.lineWidth = Math.max(1, r * 0.03);
    ctx.stroke();
    for (const [cx, cy, cr] of sh.craters) {
      ctx.fillStyle = 'rgba(0,0,0,.28)';
      ctx.beginPath(); ctx.arc(cx * r, cy * r, cr * r, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,240,220,.08)';
      ctx.lineWidth = Math.max(0.5, cr * r * 0.2);
      ctx.beginPath(); ctx.arc(cx * r, cy * r, cr * r, Math.PI * 0.9, Math.PI * 1.7); ctx.stroke();
    }
    ctx.restore();
  }
}

/**
 * Planet art: the rings image is drawn `1/ringHole` planet radii across (its middle `ringHole` of the frame is
 * blank, under the planet; scripts/sprites.py RING_HOLE is 0.31, a little more so there's a dark gap), added
 * at `ringAlpha`, turned `ringTilt`.
 */
// rings in perspective: a flattened ellipse (squash) tipped by ringTilt; the far half goes behind the planet,
// the near half in front of it, with a soft band of shadow where the near rings cross the disc
const PLANET_ART = { ringHole: 0.27, ringAlpha: 0.5, ringTilt: -0.32, ringSquash: 0.34, ringShade: 0.35 };

export function drawPlanet(v: View, P: Planet): void {
  const { ctx, W, H } = v;
  const [x, y] = toScreen(v, P.x, P.y), r = P.r * v.cam.z;
  if (x + r * 3 < 0 || x - r * 3 > W || y + r * 3 < 0 || y - r * 3 > H) return;
  ctx.setLineDash([4, 10]);
  ctx.strokeStyle = 'rgba(143,180,255,.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(x, y, r * 2.4, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  const pa = planetArt(P.name);
  if (pa) {
    // generated art: rings added on (their black adds nothing), a thin cold atmosphere, then the disc
    const S = r / PLANET_ART.ringHole;
    // half of the ring plane: far = -1 (behind the planet), near = +1 (in front)
    const ringHalf = (side: number): void => {
      if (!pa.rings) return;
      ctx.save();
      ctx.translate(x, y); ctx.rotate(PLANET_ART.ringTilt); ctx.scale(1, PLANET_ART.ringSquash);
      ctx.beginPath(); ctx.rect(-S, side < 0 ? -S : 0, 2 * S, S); ctx.clip();
      if (side > 0) {
        // the near rings dim the planet behind them: the ring band (an ellipse annulus) over the disc
        ctx.save();
        ctx.beginPath(); ctx.arc(0, 0, S * 0.5, 0, TAU); ctx.arc(0, 0, S * 0.3, 0, TAU, true); ctx.clip();
        ctx.scale(1, 1 / PLANET_ART.ringSquash);
        ctx.globalAlpha = PLANET_ART.ringShade; ctx.fillStyle = '#02040a';
        ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
        ctx.restore();
      }
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = PLANET_ART.ringAlpha;
      ctx.drawImage(pa.rings, -S / 2, -S / 2, S, S);
      ctx.restore();
    };
    ringHalf(-1);
    const ga = ctx.createRadialGradient(x, y, r * 0.96, x, y, r * 1.12);
    ga.addColorStop(0, 'rgba(140,200,255,.35)');
    ga.addColorStop(1, 'rgba(140,200,255,0)');
    ctx.fillStyle = ga;
    ctx.beginPath(); ctx.arc(x, y, r * 1.12, 0, TAU); ctx.fill();
    ctx.drawImage(pa.disc, x - r, y - r, 2 * r, 2 * r);
    ringHalf(1);
    if (labels) txt(ctx, P.name, x, y + r + 26, 'rgba(169,184,242,.7)', 13, 'center');
    return;
  }
  let g = ctx.createRadialGradient(x, y, r * 0.92, x, y, r * 1.25);
  g.addColorStop(0, 'rgba(120,170,255,.38)');
  g.addColorStop(1, 'rgba(120,170,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.25, 0, TAU);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.clip();
  g = ctx.createRadialGradient(x - r * 0.45, y - r * 0.45, r * 0.05, x, y, r * 1.05);
  g.addColorStop(0, '#b4c2f6');
  g.addColorStop(0.45, '#4a5bb0');
  g.addColorStop(1, '#141a46');
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  ctx.translate(x, y);
  ctx.rotate(-0.35);
  for (let i = -6; i <= 6; i++) {
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,.055)' : 'rgba(20,10,60,.12)';
    ctx.fillRect(-r, i * r * 0.15, 2 * r, r * (0.04 + 0.035 * ((i * 7 + 11) % 3)));
  }
  ctx.rotate(0.35);
  g = ctx.createRadialGradient(r * 0.55, r * 0.55, r * 0.2, r * 0.3, r * 0.3, r * 1.5);
  g.addColorStop(0, 'rgba(4,6,12,.88)');
  g.addColorStop(0.6, 'rgba(4,6,12,.35)');
  g.addColorStop(1, 'rgba(4,6,12,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-r, -r, 2 * r, 2 * r);
  ctx.restore();
  if (labels) txt(ctx, P.name, x, y + r + 26, 'rgba(169,184,242,.7)', 13, 'center');
}

export function drawShots(v: View, w: World): void {
  const ctx = v.ctx, z = v.cam.z;
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (const m of w.shots) {
    const [x, y] = toScreen(v, m.x, m.y);
    if (x < -40 || y < -40 || x > v.W + 40 || y > v.H + 40) continue;
    if (m.k === 'f') {
      // flak shell: an amber tracer, long enough that a battery's fire reads as a stream
      const sp = Math.hypot(m.vx, m.vy), l = 26 * z, ex = x - (m.vx / sp) * l, ey = y - (m.vy / sp) * l;
      ctx.strokeStyle = 'rgba(255,190,90,.55)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = '#fff0c8'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
    } else if (m.k === 't') {
      const sp = Math.hypot(m.vx, m.vy), l = 18 * z, ex = x - (m.vx / sp) * l, ey = y - (m.vy / sp) * l;
      const col = m.team ? '255,150,60' : '120,220,255';
      ctx.strokeStyle = `rgba(${col},.4)`;
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = m.team ? '#ffe0b0' : '#e0f8ff';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
    } else if (m.k === 'b') {
      // on phones the view is zoomed out: draw hostile bolts bigger so they're easy to see and dodge
      const big = v.touch && m.team ? 1.6 : 1;
      // loadout guns look different: scatter short and amber, rail a long white streak, ion violet-blue
      const B = BOLT_LOOK[m.wp ?? ''] ?? (m.team ? BOLT_LOOK.enemy : BOLT_LOOK.pulse);
      const sp = Math.hypot(m.vx, m.vy), l = B.len * z * big, ex = x - (m.vx / sp) * l, ey = y - (m.vy / sp) * l;
      ctx.strokeStyle = m.team && big > 1 ? 'rgba(255,90,70,.5)' : B.glow;
      ctx.lineWidth = B.w * big;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = B.core;
      ctx.lineWidth = B.w * 0.3 * big;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
    } else {
      const r = m.wp === 'torpedo' ? 2.2 : m.wp === 'swarm' ? 0.6 : 1; // torpedo: fat glow; swarm: small darts
      drawGlow(ctx, m.wp === 'torpedo' ? '#ff8a3d' : C.mg, x, y, 12 * r);
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(x, y, 2 * r, 0, TAU); ctx.fill();
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}

const shadows: Partial<Record<Ship['kind'], Path2D>> = {};
const shadowPath = (k: Ship['kind']): Path2D => (shadows[k] ??= new Path2D(SHIPS[k].path));

export function drawShip(v: View, s: Ship, isPlayer: boolean, own?: Ship): void {
  if (isCapital(s)) { drawCapital(v, s); return; }
  const { ctx } = v, k = SHIPS[s.kind], z = v.cam.z;
  const [x, y] = toScreen(v, s.x, s.y);
  if (x < -90 || y < -90 || x > v.W + 90 || y > v.H + 90) return;
  const sc = k.r / 15;
  // a friendly passing over your own ship is see-through and drops its name, so you don't lose yourself
  const over = own && s.team === own.team ? cl(1 - (Math.hypot(s.x - own.x, s.y - own.y) - OVER.full) / (OVER.start - OVER.full), 0, 1) : 0;
  // dodging: a barrel roll (roll.ts), with the wingtips' trails under it
  const roll = rollOf(s.id), size = z * SHIP_ART_SCALE * (roll?.size ?? 1), flat = roll ? Math.cos(roll.a) : 1;
  drawTipTrails(v, s.id, s.x, s.y, s.a, k.r * SHIP_ART_SCALE * 0.85, k.r * 0.4);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(s.a);
  ctx.scale(size, size);
  const seen = 1 - over * (1 - OVER.alpha);
  // over a carrier deck: a shadow on the runway, closer under the ship once it has landed
  if (s.deck !== undefined) {
    const off = (s.inBay ? 2.5 : 7) / SHIP_ART_SCALE, c = Math.cos(-s.a), n = Math.sin(-s.a);
    ctx.save();
    ctx.translate(off * c - off * n, off * n + off * c);
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.fill(shadowPath(s.kind));
    ctx.restore();
  }
  // main engine: always a faint idle glow, flame scales with thrust
  const bx = -k.r * 0.8;
  ctx.globalCompositeOperation = 'lighter';
  const tf = Math.max(0, s.tf);
  drawGlow(ctx, s.abOn ? '#ffb070' : '#6fd8ff', bx, 0, (6 + tf * 10 + (s.abOn ? 10 : 0)) * sc, (0.35 + tf * 0.5) * seen);
  ctx.globalAlpha = seen; // (drawGlow resets it)
  if (tf > 0.02) {
    const L = (s.abOn ? 46 : 22) * tf * sc * (0.85 + Math.random() * 0.3);
    const g = ctx.createLinearGradient(bx, 0, bx - L, 0);
    g.addColorStop(0, s.abOn ? 'rgba(255,240,220,.95)' : 'rgba(190,250,255,.9)');
    g.addColorStop(1, 'rgba(60,140,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(bx, -4 * sc); ctx.lineTo(bx - L, 0); ctx.lineTo(bx, 4 * sc); ctx.fill();
  }
  // retro jets at the nose, lateral jets at the sides
  if (s.tf < -0.05) for (const side of [-1, 1]) drawGlow(ctx, '#bfe8ff', k.r * 0.75, side * k.r * 0.4 * flat, 5 * sc * (0.5 - s.tf), 0.8);
  if (Math.abs(s.ts) > 0.05) drawGlow(ctx, '#bfe8ff', 0, (s.ts > 0 ? -1 : 1) * k.r * 0.6 * flat, 5 * sc * (0.5 + Math.abs(s.ts)), 0.8);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = seen;
  // hull: the cached detailed sprite (see shipArt.ts): player, wingman or enemy livery
  const sp = shipSprite(s.kind, isPlayer ? 'player' : s.team ? 'enemy' : 'wing', s.id);
  if (roll) drawRolled(ctx, sp.img, sp.ex, sp.ey, roll.a, roll.dir);
  else ctx.drawImage(sp.img, -sp.ex, -sp.ey, sp.ex * 2, sp.ey * 2);
  ctx.globalAlpha = 1;
  // damaged fighters trail sparks from a hull breach
  if (s.hull < k.hull * 0.35 && Math.random() < 0.5) drawGlow(ctx, '#ff9a50', -k.r * 0.2, (Math.random() - 0.5) * k.r, 3 * sc, 0.8);
  ctx.restore();
  // (shield hits light the shell up in fx.ts shieldHit)
  if (labels && s.team === 0 && !isPlayer && !over) txt(ctx, s.name + (s.mode === 'form' ? ' (on wing)' : ''), x, y - (k.r * SHIP_ART_SCALE + 16) * z, C.fr, 13, 'center');
  // the enemy ace is always named, in gold, so you know who you're dueling
  if (s.ace) {
    txt(ctx, `★ ${s.name}${s.fleeing ? ' (breaking off)' : ''}`, x, y - (k.r * SHIP_ART_SCALE + 16) * z, '#ffcf5a', 13, 'center');
    ctx.strokeStyle = 'rgba(255,207,90,.55)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, (k.r * SHIP_ART_SCALE + 6) * z, 0, Math.PI * 2); ctx.stroke();
  }
}

/** Friendlies fade from `start` m of your ship down to `alpha` at `full` m. */
const OVER = { start: 130, full: 60, alpha: 0.35 };
/** Your own ship's marker: base strength, what a crowd adds, within `near` m; smallest radius on screen (px). */
const OWN = { base: 0.3, crowd: 0.65, near: 500, full: 3, min: 24, col: '255,255,255' };
let ownK = -1; // not drawn yet
/**
 * A white ring with a pointer at the nose, under your own ship (owner: "when battle is very busy with wingmen, i loose track
 * of which ship is mine"). Faint when you're alone, bright with other fighters around. Nothing else in the game wears it.
 */
export function drawOwnMark(v: View, w: World, p: Ship, dt: number): void {
  let n = 0;
  for (const s of w.ships) if (s !== p && !s.dead && !isCapital(s) && Math.hypot(s.x - p.x, s.y - p.y) < OWN.near) n++;
  const want = OWN.base + OWN.crowd * Math.min(1, n / OWN.full);
  ownK = ownK < 0 ? want : ownK + (want - ownK) * Math.min(1, dt * 4);
  const { ctx } = v, [x, y] = toScreen(v, p.x, p.y), r = Math.max(OWN.min, (SHIPS[p.kind].r * SHIP_ART_SCALE + 9) * v.cam.z);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(p.a);
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(ctx, '#bfe4ff', 0, 0, r * 1.9, ownK * 0.4);
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = `rgba(${OWN.col},${ownK})`; ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, r, 0.3, Math.PI * 2 - 0.3); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(r + 9, 0); ctx.lineTo(r - 1, -6); ctx.lineTo(r - 1, 6); ctx.fill();
  ctx.restore();
}

/** Dotted path: where the ship will be over the next seconds if the pilot keeps doing this. */
/**
 * Where the path first runs into a rock hard enough to bounce and hurt (a scrape is harmless, so it isn't
 * flagged): the point index and the rock, else undefined. Same rule as the sim (capital.ts collideRocks).
 */
function pathCrash(pts: { x: number; y: number }[], rocks: Rock[], shipR: number): { i: number; rock: Rock } | undefined {
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    for (const rock of rocks) {
      const dx = p.x - rock.x, dy = p.y - rock.y, R = rock.r + shipR;
      if (dx * dx + dy * dy >= R * R) continue;
      const vx = p.x - pts[i - 1].x, vy = p.y - pts[i - 1].y, d = Math.hypot(dx, dy) || 1, sp = Math.hypot(vx, vy) || 1;
      if (-(vx * dx + vy * dy) / d <= ROCK.glance * sp) return undefined; // it would only scrape
      return { i, rock };
    }
  }
  return undefined;
}

export function drawPrediction(v: View, pts: { x: number; y: number }[], assist: boolean, rocks: Rock[] = [], shipR = 15): void {
  const ctx = v.ctx;
  const col = assist ? '143,180,255' : '255,79,163';
  const crash = rocks.length ? pathCrash(pts, rocks, shipR) : undefined;
  const end = crash ? crash.i : pts.length;
  for (let i = 2; i < end; i += 3) {
    const [x, y] = toScreen(v, pts[i].x, pts[i].y), a = 1 - i / pts.length;
    // heading for a crash: the line runs red
    ctx.fillStyle = crash ? `rgba(255,70,50,${0.35 + a * 0.55})` : `rgba(${col},${0.15 + a * 0.5})`;
    ctx.beginPath();
    ctx.arc(x, y, crash ? 2.2 : i % 60 === 59 ? 3 : 1.6, 0, TAU);
    ctx.fill();
  }
  if (!crash) return;
  // the impact point and the rim of the rock it hits, pulsing
  const pulse = 0.6 + 0.4 * Math.sin(performance.now() / 110);
  const [ix, iy] = toScreen(v, pts[crash.i].x, pts[crash.i].y), [rx, ry] = toScreen(v, crash.rock.x, crash.rock.y);
  const rr = crash.rock.r * v.cam.z, a0 = Math.atan2(iy - ry, ix - rx);
  ctx.strokeStyle = `rgba(255,70,50,${0.85 * pulse})`;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(rx, ry, rr + 4, a0 - 0.6, a0 + 0.6); ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(ix - 6, iy - 6); ctx.lineTo(ix + 6, iy + 6); ctx.moveTo(ix + 6, iy - 6); ctx.lineTo(ix - 6, iy + 6); ctx.stroke();
}

export function drawVignette(v: View): void {
  const { ctx, W, H } = v;
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/** Where a jumping capital's tear stands, m along its heading from the spot it arrives at (or leaves from): just off the stern, or the bow. */
export const riftAt = (kind: Ship['kind'], into: boolean): number => (SHIPS[kind].len ?? 0) * (into ? 0.62 : -0.53);

/** Capital ships and haulers: drawn at true scale (their path is in world units), parts on top. */
function drawCapital(v: View, s: Ship): void {
  const { ctx } = v, k = SHIPS[s.kind], z = v.cam.z;
  const [x, y] = toScreen(v, s.x, s.y), R = (k.r + 60) * z;
  if (x < -R || y < -R || x > v.W + R || y > v.H + R) return;
  const enemy = s.team === 1, len = k.len!, wid = k.wid!;
  const enginesUp = !s.subs?.some((p) => p.kind === 'engine') || s.subs.some((p) => p.kind === 'engine' && p.hp > 0);
  // mid-jump (sim/jump.ts): the ship slides out of a tear in space (or into one), and only the part on this side shows.
  // `cut`: where the tear crosses the hull, m along it from the middle (fx.ts draws the tear at the same spot)
  const into = s.jout !== undefined, jumps = (into || (s.jump ?? 0) > 0) && !!s.jt;
  const cut = jumps ? (s.jt![0] - s.x) * Math.cos(s.a) + (s.jt![1] - s.y) * Math.sin(s.a) + riftAt(s.kind, into) : 0;
  if (jumps && (into ? cut < -len / 2 : cut > len / 2)) return; // all of it is on the other side
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(s.a);
  ctx.scale(z, z);
  if (jumps) {
    ctx.beginPath();
    if (into) ctx.rect(cut - len * 2, -wid * 2, len * 2, wid * 4); else ctx.rect(cut, -wid * 2, len * 2, wid * 4);
    ctx.clip();
  }
  // engine glow at the stern
  if (enginesUp && s.kind !== 'station') {
    ctx.globalCompositeOperation = 'lighter';
    // behind each live engine subsystem (or the stern when the ship has none)
    const eng = s.subs?.filter((p) => p.kind === 'engine' && p.hp > 0) ?? [];
    const at: [number, number][] = eng.length ? eng.map((p) => [p.ox - p.r * 0.6, p.oy]) : (s.kind === 'freighter' ? [0] : [-0.22 * wid, 0.22 * wid]).map((oy) => [-len / 2, oy]);
    const gw = eng.length ? Math.max(...eng.map((p) => p.r)) * 2.2 : wid * 0.32;
    for (const [ox, oy] of at) drawGlow(ctx, enemy ? '#ff8a4a' : '#6fd8ff', ox, oy, gw, 0.55);
    ctx.globalCompositeOperation = 'source-over';
  }
  // hull: cached detailed sprite, then battle damage that builds up as the hull drops
  const livery: Livery = enemy ? 'enemy' : s.kind === 'freighter' ? 'hauler' : 'friendlyCapital';
  const sp = shipSprite(s.kind, livery, s.id);
  ctx.drawImage(sp.img, -sp.ex, -sp.ey, sp.ex * 2, sp.ey * 2);
  if (jumps) {
    // lit by the tear: the plating nearest to it burns white
    ctx.globalCompositeOperation = 'lighter';
    for (const reach of [0.42, 0.37, 0.32, 0.27, 0.22, 0.17, 0.12, 0.08, 0.04]) {
      ctx.save();
      ctx.beginPath(); ctx.rect(into ? cut - len * reach : cut, -wid * 2, len * reach, wid * 4); ctx.clip();
      ctx.globalAlpha = 0.17;
      ctx.drawImage(sp.img, -sp.ex, -sp.ey, sp.ex * 2, sp.ey * 2);
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  drawDamage(ctx, s, len, wid);
  drawScars(ctx, s);
  drawParts(ctx, s, enemy, z, artEngines(s.kind, s.id));
  // the hull shield shimmer while a shield generator stands and the ship is being hit
  // (shield hits light up a shell traced round the hull: fx.ts shieldHit)
  ctx.restore();
  const label = `${s.name}${isHauler(s) ? '' : ' · ' + k.cls}`;
  // above the hull whatever its heading: half the projected height plus a gap
  const halfH = Math.abs(Math.sin(s.a)) * len / 2 + Math.abs(Math.cos(s.a)) * wid / 2;
  if (labels && !jumps) txt(ctx, label, x, y - halfH * z - 14, enemy ? C.ho : C.fr, 13, 'center');
}

/** Beams: a red warning line while charging, then the beam itself. Drawn above ships. */
export function drawBeams(v: View, w: World): void {
  const { ctx } = v, z = v.cam.z, now = performance.now();
  for (const s of w.ships) for (const p of s.subs ?? []) {
    if (p.kind !== 'beam' || p.hp <= 0 || p.st === 0) continue;
    const [wx, wy] = subPos(s, p);
    const [x0, y0] = toScreen(v, wx, wy);
    const [x1, y1] = toScreen(v, wx + Math.cos(p.a) * BEAM.range, wy + Math.sin(p.a) * BEAM.range);
    ctx.lineCap = 'round';
    if (p.st === 1) {
      const f = 1 - p.stT / BEAM.charge, blink = 0.55 + 0.45 * Math.sin(now / (110 - f * 70));
      ctx.setLineDash([14, 10]);
      ctx.lineDashOffset = -now / 20;
      ctx.strokeStyle = `rgba(255,60,60,${(0.25 + f * 0.55) * blink})`;
      ctx.lineWidth = 1.5 + f * 2.5;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.globalCompositeOperation = 'lighter';
      const flick = 0.85 + Math.random() * 0.15;
      for (const [wd, col] of [[BEAM.width * 3, 'rgba(255,60,40,.18)'], [BEAM.width * 1.3, 'rgba(255,110,80,.45)'], [BEAM.width * 0.45, 'rgba(255,240,220,.95)']] as const) {
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1.5, wd * z * flick);
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
    }
  }
}

/**
 * Friendly carriers' runways (drawn over the hull, under fighters): sequenced approach lights running in
 * from behind the stern, the landing stretch outlined (bright while you're on the deck), and a label.
 */
/** Co-op tow lines: a taut cable from each towed escape pod to its tug, and a blinking beacon on loose pods. */
export function drawTows(v: View, w: World): void {
  const { ctx } = v, z = v.cam.z, blink = Math.floor(performance.now() / 400) % 2 === 0;
  for (const p of w.ships) {
    if (p.kind !== 'pod' || p.dead) continue;
    const [px, py] = toScreen(v, p.x, p.y);
    const tug = p.tow !== undefined ? w.ships.find((s) => s.id === p.tow) : undefined;
    if (tug) {
      const r = SHIPS[tug.kind].r, [tx, ty] = toScreen(v, tug.x - Math.cos(tug.a) * r * 0.8, tug.y - Math.sin(tug.a) * r * 0.8);
      ctx.strokeStyle = 'rgba(200,215,230,.75)';
      ctx.lineWidth = Math.max(1, 1.5 * z);
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(tx, ty); ctx.stroke();
    } else if (blink) {
      drawGlow(ctx, '#ffbe5a', px, py, 16 * Math.max(z, 0.6), 0.8);
    }
  }
}

export function drawBays(v: View, w: World, pid: number): void {
  const { ctx } = v, z = v.cam.z, t = performance.now() / 1000;
  const me = w.ships.find((o) => o.id === pid);
  for (const s of w.ships) {
    if (s.kind !== 'carrier' || s.dead || s.team !== me?.team) continue;
    const A = SHIPS[s.kind].len! / 2, [x, y] = toScreen(v, s.x, s.y);
    if (Math.hypot(x - v.W / 2, y - v.H / 2) > (A + 1200) * z + Math.hypot(v.W, v.H) / 2) continue;
    const onDeck = me.deck === s.id, landed = !!me.inBay;
    const l0 = BAY.land[0] * A, l1 = BAY.land[1] * A, hw = BAY.halfW + 10;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(s.a);
    ctx.scale(z, z);
    // approach lights: pairs of chevrons behind the stern, a pulse running toward the deck
    ctx.globalCompositeOperation = 'lighter';
    const n = 9, gap = 90;
    for (let i = 0; i < n; i++) {
      const lx = -A - 40 - (n - 1 - i) * gap, ph = ((t * 1.6 - (n - 1 - i) / n) % 1 + 1) % 1;
      const a = 0.18 + Math.max(0, 1 - ph * 5) * 0.7;
      ctx.strokeStyle = `rgba(63,224,192,${a})`;
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(lx - 22, -hw * 0.75); ctx.lineTo(lx + 8, 0); ctx.lineTo(lx - 22, hw * 0.75); ctx.stroke();
    }
    // the landing stretch
    ctx.strokeStyle = landed ? 'rgba(63,224,192,.85)' : onDeck ? 'rgba(63,224,192,.6)' : 'rgba(63,224,192,.28)';
    ctx.lineWidth = (landed ? 3 : 2) / z;
    ctx.setLineDash([14 / z, 10 / z]);
    ctx.lineDashOffset = -t * 40 / z;
    ctx.strokeRect(l0, -hw, l1 - l0, hw * 2);
    ctx.setLineDash([]);
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
    // label beside the threshold, upright whatever the carrier's heading
    const c = Math.cos(s.a), sn = Math.sin(s.a), lx = -A - 260, ly = hw + 45;
    const tx = x + (lx * c - ly * sn) * z, ty = y + (lx * sn + ly * c) * z;
    const label = landed ? 'LANDED · REPAIRING' : onDeck ? 'ON DECK · slow down to land' : 'RUNWAY · fly in from the stern';
    txt(ctx, label, tx, ty, C.fr, 12, 'center');
  }
}

/** The jump gate the convoy is heading for. */
export function drawGate(v: View, gate: [number, number] | undefined): void {
  if (!gate) return;
  const { ctx } = v, z = v.cam.z, [x, y] = toScreen(v, gate[0], gate[1]), r = 150 * z;
  if (x < -r * 2 || y < -r * 2 || x > v.W + r * 2 || y > v.H + r * 2) return;
  const t = performance.now() / 1000;
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(ctx, '#7fb0ff', x, y, r * 1.1, 0.35);
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = 'rgba(160,200,255,.8)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
  ctx.setLineDash([6, 12]);
  ctx.lineDashOffset = t * 30;
  ctx.strokeStyle = 'rgba(160,200,255,.45)';
  ctx.beginPath(); ctx.arc(x, y, r * 0.75, 0, TAU); ctx.stroke();
  ctx.setLineDash([]);
  if (labels) txt(ctx, 'Jump gate', x, y + r + 18, 'rgba(169,200,255,.85)', 13, 'center');
}

// ----- where a capital has actually been hit: the damaged hull art shows through these wounds -----
interface Wound { x: number; y: number; d: number }
interface HitMap { list: Wound[]; dmg: number; blow: number; v: number }
const hitMaps = new Map<number, HitMap>();
/**
 * Hull wounds from real hits (ship units). A hit near an existing wound deepens it and the wound grows with the
 * square root of its damage, so a strafing run leaves a torn line and a held burst digs a crater. Every
 * `blowEvery` of max hull lost to hits, a plate blows out where the latest shot landed.
 */
const HULL_WOUND = { merge: 26, base: 12, grow: 4.2, max: 0.2, blowEvery: 0.025, cap: 90, rebuildMs: 110 };
const woundR = (w: Wound, wid: number): number => Math.min(wid * HULL_WOUND.max, HULL_WOUND.base + HULL_WOUND.grow * Math.sqrt(w.d));

/** Record a hull hit on a capital at world (x, y). Returns the ship-frame spot when a plate should blow out there. */
export function addHit(s: Ship, x: number, y: number, dmg: number): [number, number] | undefined {
  const c = Math.cos(s.a), n = Math.sin(s.a), dx = x - s.x, dy = y - s.y, ux = dx * c + dy * n, uy = -dx * n + dy * c;
  const wid = SHIPS[s.kind].wid ?? 100;
  let h = hitMaps.get(s.id);
  if (!h) { h = { list: [], dmg: 0, blow: 0, v: 0 }; hitMaps.set(s.id, h); }
  let best: Wound | undefined, bd = Infinity;
  for (const w of h.list) { const d = (w.x - ux) ** 2 + (w.y - uy) ** 2; if (d < bd) { bd = d; best = w; } }
  if (best && (Math.sqrt(bd) < Math.max(HULL_WOUND.merge, woundR(best, wid) * 0.75) || h.list.length >= HULL_WOUND.cap)) {
    // deepen it, and creep it a little toward the new hit
    const k = dmg / (best.d + dmg);
    best.x += (ux - best.x) * k * 0.5; best.y += (uy - best.y) * k * 0.5; best.d += dmg;
  } else h.list.push({ x: ux, y: uy, d: dmg });
  h.dmg += dmg; h.blow += dmg; h.v++;
  if (h.blow < maxHull(s) * HULL_WOUND.blowEvery) return undefined;
  h.blow = 0;
  return [ux, uy];
}

/** Per ship: the damaged hull art cut to its current wounds, rebuilt only when they change (and not every frame). */
const wounds = new Map<number, { key: string; img: HTMLCanvasElement; at: number }>();
/** Damage-mask resolution relative to the hull sprite (it is soft, so half is plenty). */
const WOUND_RES = 0.5;

/**
 * The damaged hull sprite seen through the ship's wounds: the real hit wounds, every breach where plating tore
 * away, and `n` seeded blotches for hull lost without a hit we saw (knock-on damage from parts, beams).
 */
function woundLayer(s: Ship, dmg: Sprite, n: number, len: number, wid: number): HTMLCanvasElement | undefined {
  const holes = (scars.get(s.id) ?? []).filter((sc) => sc.hole), hm = hitMaps.get(s.id);
  if (!n && !holes.length && !hm?.list.length) return undefined;
  const key = `${n}:${holes.length}:${hm?.v ?? 0}`, old = wounds.get(s.id), now = performance.now();
  if (old && (old.key === key || now - old.at < HULL_WOUND.rebuildMs)) return old.img;
  const W = Math.ceil(dmg.img.width * WOUND_RES), H = Math.ceil(dmg.img.height * WOUND_RES);
  const img = old?.img ?? document.createElement('canvas');
  img.width = W; img.height = H;
  const c = img.getContext('2d')!;
  c.setTransform(W / (dmg.ex * 2), 0, 0, H / (dmg.ey * 2), W / 2, H / 2); // ship units, origin at the centre
  const blot = (hx: number, hy: number, r: number): void => {
    const g = c.createRadialGradient(hx, hy, 0, hx, hy, r);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.55, 'rgba(0,0,0,.85)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.beginPath(); c.arc(hx, hy, r, 0, TAU); c.fill();
  };
  for (let i = 0; i < n; i++) {
    blot((hash(s.id, i, 1) - 0.5) * len * 0.8, (hash(i, s.id, 2) - 0.5) * wid * 0.7, wid * (0.08 + hash(s.id, i, 3) * 0.12) * 1.6);
  }
  // real wounds: a ragged cluster of blotches, not a clean circle
  (hm?.list ?? []).forEach((w, i) => {
    const r = woundR(w, wid);
    blot(w.x, w.y, r * 1.25);
    for (let j = 0; j < 3; j++) {
      const a = hash(i, j, 7) * TAU, d = r * (0.4 + hash(j, i, 8) * 0.5);
      blot(w.x + Math.cos(a) * d, w.y + Math.sin(a) * d, r * (0.45 + hash(i, j, 9) * 0.4));
    }
  });
  c.fillStyle = '#000';
  for (const h of holes) {
    c.beginPath(); h.hole!.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath();
    c.fill();
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-in';
  c.drawImage(dmg.img, 0, 0, W, H);
  c.globalCompositeOperation = 'source-over';
  wounds.set(s.id, { key, img, at: now });
  return img;
}

function drawDamage(ctx: CanvasRenderingContext2D, s: Ship, len: number, wid: number): void {
  const max = maxHull(s), hurt = 1 - s.hull / max;
  const n = Math.floor(hurt * 14);
  const now = performance.now();
  // generated damage art: show it through the wounds, then only the fires on top
  const dmg = damageSprite(s.kind, s.id);
  if (dmg) {
    const hm = hitMaps.get(s.id), unseen = Math.max(0, max - s.hull - (hm?.dmg ?? 0)) / max;
    const layer = woundLayer(s, dmg, Math.floor(unseen * 14), len, wid);
    if (layer) ctx.drawImage(layer, -dmg.ex, -dmg.ey, dmg.ex * 2, dmg.ey * 2);
    // the deepest wounds smoulder, more of them as the hull goes
    const burn = hm ? [...hm.list].sort((a, b) => b.d - a.d).slice(0, Math.floor(hurt * 10)) : [];
    if (burn.length) {
      ctx.globalCompositeOperation = 'lighter';
      burn.forEach((w, i) => drawGlow(ctx, '#ff7a30', w.x, w.y, woundR(w, wid) * (0.5 + 0.15 * Math.sin(now / 110 + i * 1.7)), 0.45));
      ctx.globalCompositeOperation = 'source-over';
    }
    return;
  }
  for (let i = 0; i < n; i++) {
    const hx = (hash(s.id, i, 1) - 0.5) * len * 0.8, hy = (hash(i, s.id, 2) - 0.5) * wid * 0.7, r = wid * (0.08 + hash(s.id, i, 3) * 0.12);
    const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, r);
    g.addColorStop(0, 'rgba(8,4,2,.85)');
    g.addColorStop(0.6, 'rgba(20,10,6,.5)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(hx, hy, r, 0, TAU); ctx.fill();
    // past half damage the worst breaches burn
    if (hurt > 0.5 && i % 3 === 0) {
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, '#ff7a30', hx, hy, r * (0.5 + 0.25 * Math.sin(now / 90 + i)), 0.7);
      ctx.globalCompositeOperation = 'source-over';
    }
  }
}

// ----- scorch scars on capital hulls: where they were hit, kept in the ship's own frame -----
interface Scar { x: number; y: number; r: number; t: number; hole?: [number, number][] }
const scars = new Map<number, Scar[]>();
const SCARS_PER_SHIP = 120;

/** Record a hit on a capital hull at world (x, y). It glows molten, then cools to a dark burn. */
export function addScar(s: Ship, x: number, y: number, r: number): void {
  const c = Math.cos(s.a), n = Math.sin(s.a), dx = x - s.x, dy = y - s.y;
  let list = scars.get(s.id);
  if (!list) { list = []; scars.set(s.id, list); }
  list.push({ x: dx * c + dy * n, y: -dx * n + dy * c, r, t: performance.now() });
  if (list.length > SCARS_PER_SHIP) list.shift();
}

/** A hole where a chunk of plating broke away: a dark jagged breach with a hot rim, in ship units. */
export function addBreach(s: Ship, hole: [number, number][]): void {
  let list = scars.get(s.id);
  if (!list) { list = []; scars.set(s.id, list); }
  let x = 0, y = 0;
  for (const p of hole) { x += p[0]; y += p[1]; }
  list.push({ x: x / hole.length, y: y / hole.length, r: 0, t: performance.now(), hole });
  if (list.length > SCARS_PER_SHIP) {
    const i = list.findIndex((sc) => !sc.hole); // keep breaches, drop old scorch marks first
    list.splice(i >= 0 ? i : 0, 1);
  }
}

/** Forget scars (new game). */
export function clearScars(): void { scars.clear(); wounds.clear(); hitMaps.clear(); }
/** Screenshots only: age every scar by `ms`, as if that much real time had passed (glows cool). */
export function ageScars(ms: number): void { for (const list of scars.values()) for (const sc of list) sc.t -= ms; }

function drawScars(ctx: CanvasRenderingContext2D, s: Ship): void {
  const list = scars.get(s.id);
  if (!list) return;
  const art = !!damageSprite(s.kind, s.id);
  const now = performance.now();
  for (const sc of list) {
    if (sc.hole) {
      const heat = Math.max(0, 1 - (now - sc.t) / 6000);
      ctx.beginPath();
      sc.hole.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      if (art) {
        // the damaged hull art shows through (drawDamage); only a fading glow from inside, no drawn outline
        if (heat > 0) { ctx.globalCompositeOperation = 'lighter'; drawGlow(ctx, '#ff6a28', sc.x, sc.y, 26, heat * 0.6); ctx.globalCompositeOperation = 'source-over'; }
        continue;
      }
      ctx.fillStyle = '#07060a';
      ctx.fill();
      ctx.strokeStyle = `rgba(255,${90 + heat * 70},40,${0.25 + heat * 0.5})`;
      ctx.lineWidth = 2;
      ctx.stroke();
      // exposed decks: a couple of girders across the hole
      ctx.strokeStyle = 'rgba(80,70,70,.8)';
      ctx.lineWidth = 2;
      const [ax, ay] = sc.hole[0], [bx, by] = sc.hole[Math.floor(sc.hole.length / 2)];
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      if (heat > 0) { ctx.globalCompositeOperation = 'lighter'; drawGlow(ctx, '#ff7a30', sc.x, sc.y, 30, heat * 0.7); ctx.globalCompositeOperation = 'source-over'; }
      continue;
    }
    // soot where it hit (lighter over generated art: the damaged hull underneath does the talking)
    const g = ctx.createRadialGradient(sc.x, sc.y, 0, sc.x, sc.y, sc.r);
    g.addColorStop(0, art ? 'rgba(10,6,4,.45)' : 'rgba(10,6,4,.8)');
    g.addColorStop(0.7, art ? 'rgba(20,12,8,.15)' : 'rgba(20,12,8,.35)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(sc.x, sc.y, sc.r, 0, TAU); ctx.fill();
    // a brief molten ember where the bolt struck, cooling fast
    const heat = 1 - (now - sc.t) / 900;
    if (heat > 0) {
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, '#ff6a28', sc.x, sc.y, sc.r * (0.35 + heat * 0.35), heat * 0.8);
      ctx.globalCompositeOperation = 'source-over';
    }
  }
}

/** The livery a ship is painted in (same rule as drawShip / drawCapital). */
export function liveryOf(s: { kind: Ship['kind']; team: number; id: number }, pid: number): Livery {
  if (SHIPS[s.kind].len !== undefined) return s.team === 1 ? 'enemy' : s.kind === 'freighter' ? 'hauler' : 'friendlyCapital';
  return s.id === pid ? 'player' : s.team ? 'enemy' : 'wing';
}
