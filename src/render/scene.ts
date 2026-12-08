// The world: space, planet, shots, ships with visible thrusters, and the predicted path.
import { TAU } from '../sim/math';
import { SHIPS } from '../sim/tuning';
import type { Planet, Ship, ShipKind, World } from '../sim/types';
import { C, drawGlow, txt } from './draw';
import { toScreen, type View } from './view';

/** Ships are drawn larger than their collision radius so heading reads at a glance. */
export const SHIP_ART_SCALE = 1.35;

const PATHS = Object.fromEntries(Object.entries(SHIPS).map(([k, s]) => [k, new Path2D(s.path)])) as Record<ShipKind, Path2D>;

let seed = 7;
const sr = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const STARS = [0.05, 0.12, 0.26].map((p, i) =>
  Array.from({ length: 140 - i * 40 }, () => ({ x: sr(), y: sr(), b: 0.25 + sr() * 0.75, s: 0.6 + i * 0.5 + sr() * 0.5, tw: sr() * TAU, p })));
const NEBULAE: [number, number, number, string][] = [
  [2600, -1900, 1000, 'rgba(150,60,190,.20)'],
  [-2300, 1600, 1100, 'rgba(30,130,150,.16)'],
  [600, 2600, 800, 'rgba(200,70,110,.10)'],
];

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
  txt(ctx, P.name, x, y + r + 26, 'rgba(169,184,242,.7)', 13, 'center');
}

export function drawShots(v: View, w: World): void {
  const ctx = v.ctx, z = v.cam.z;
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (const m of w.shots) {
    const [x, y] = toScreen(v, m.x, m.y);
    if (x < -40 || y < -40 || x > v.W + 40 || y > v.H + 40) continue;
    if (m.k === 'b') {
      const sp = Math.hypot(m.vx, m.vy), l = 26 * z, ex = x - (m.vx / sp) * l, ey = y - (m.vy / sp) * l;
      ctx.strokeStyle = m.team ? 'rgba(255,90,70,.35)' : 'rgba(63,224,192,.35)';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = m.team ? '#ffd0c4' : '#d8fff6';
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
    } else {
      drawGlow(ctx, C.mg, x, y, 12);
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(x, y, 2, 0, TAU); ctx.fill();
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}

export function drawShip(v: View, s: Ship, isPlayer: boolean): void {
  const { ctx } = v, k = SHIPS[s.kind], z = v.cam.z;
  const [x, y] = toScreen(v, s.x, s.y);
  if (x < -90 || y < -90 || x > v.W + 90 || y > v.H + 90) return;
  const sc = k.r / 15, team = s.team ? C.ho : C.fr;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(s.a);
  ctx.scale(z * SHIP_ART_SCALE, z * SHIP_ART_SCALE);
  // main engine: always a faint idle glow, flame scales with thrust
  const bx = -k.r * 0.8;
  ctx.globalCompositeOperation = 'lighter';
  const tf = Math.max(0, s.tf);
  drawGlow(ctx, s.abOn ? '#ffb070' : '#6fd8ff', bx, 0, (6 + tf * 10 + (s.abOn ? 10 : 0)) * sc, 0.35 + tf * 0.5);
  if (tf > 0.02) {
    const L = (s.abOn ? 46 : 22) * tf * sc * (0.85 + Math.random() * 0.3);
    const g = ctx.createLinearGradient(bx, 0, bx - L, 0);
    g.addColorStop(0, s.abOn ? 'rgba(255,240,220,.95)' : 'rgba(190,250,255,.9)');
    g.addColorStop(1, 'rgba(60,140,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(bx, -4 * sc); ctx.lineTo(bx - L, 0); ctx.lineTo(bx, 4 * sc); ctx.fill();
  }
  // retro jets at the nose, lateral jets at the sides
  if (s.tf < -0.05) for (const side of [-1, 1]) drawGlow(ctx, '#bfe8ff', k.r * 0.75, side * k.r * 0.4, 5 * sc * (0.5 - s.tf), 0.8);
  if (Math.abs(s.ts) > 0.05) drawGlow(ctx, '#bfe8ff', 0, (s.ts > 0 ? -1 : 1) * k.r * 0.6, 5 * sc * (0.5 + Math.abs(s.ts)), 0.8);
  ctx.globalCompositeOperation = 'source-over';
  // hull: shaded body, team edge, spine, canopy
  const path = PATHS[s.kind];
  // three liveries: player (white hull, amber trim), wingmen (steel, teal), enemies (oxblood, red)
  const [c0, c1, c2, edge] = isPlayer ? ['#ffffff', '#b9c6d4', '#3b4656', '#ffd27a'] : s.team ? ['#8a5a58', '#3a1f24', '#1a0d12', team] : ['#9fb2c4', '#3e4d60', '#141c28', team];
  const g = ctx.createLinearGradient(-k.r * 0.3, -k.r, k.r * 0.3, k.r);
  g.addColorStop(0, c0);
  g.addColorStop(0.55, c1);
  g.addColorStop(1, c2);
  ctx.fillStyle = g;
  ctx.fill(path);
  ctx.lineWidth = (isPlayer ? 1.8 : 1.3) / (z * SHIP_ART_SCALE);
  ctx.strokeStyle = edge;
  ctx.stroke(path);
  if (isPlayer) {
    // amber trim stripes on the wings
    ctx.strokeStyle = 'rgba(255,190,90,.85)';
    ctx.lineWidth = 2 / (z * SHIP_ART_SCALE);
    ctx.beginPath();
    for (const side of [-1, 1]) { ctx.moveTo(-6, side * 6); ctx.lineTo(-13, side * 13); }
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,.18)';
  ctx.beginPath(); ctx.moveTo(k.r * 0.9, 0); ctx.lineTo(-k.r * 0.7, 0); ctx.stroke();
  ctx.fillStyle = isPlayer ? '#ffcf70' : s.team ? '#ffb09f' : '#d4f8ff';
  ctx.beginPath(); ctx.ellipse(k.r * 0.3, 0, k.r * 0.22, k.r * 0.1, 0, 0, TAU); ctx.fill();
  ctx.restore();
  if (s.hitT < 0.3 && s.shield > 0) {
    ctx.strokeStyle = `rgba(143,216,255,${(1 - s.hitT / 0.3) * 0.7})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, (k.r * SHIP_ART_SCALE + 8) * z, 0, TAU); ctx.stroke();
  }
  if (s.team === 0 && !isPlayer) txt(ctx, s.name + (s.mode === 'form' ? ' (on wing)' : ''), x, y - (k.r * SHIP_ART_SCALE + 16) * z, C.fr, 13, 'center');
}

/** Dotted path: where the ship will be over the next seconds if the pilot keeps doing this. */
export function drawPrediction(v: View, pts: { x: number; y: number }[], assist: boolean): void {
  const ctx = v.ctx;
  const col = assist ? '143,180,255' : '255,79,163';
  for (let i = 2; i < pts.length; i += 3) {
    const [x, y] = toScreen(v, pts[i].x, pts[i].y), a = 1 - i / pts.length;
    ctx.fillStyle = `rgba(${col},${0.15 + a * 0.5})`;
    ctx.beginPath();
    ctx.arc(x, y, i % 60 === 59 ? 3 : 1.6, 0, TAU);
    ctx.fill();
  }
}

export function drawVignette(v: View): void {
  const { ctx, W, H } = v;
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}
