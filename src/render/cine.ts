// Scenery painted for the intro (ui/intro.ts): nebula backdrops, the big jump gate seen at an angle, driftline
// currents, driftstone crystals, engine trails, energy waves. The slow parts are painted once into offscreen
// canvases; only light is drawn live.
import { TAU } from '../sim/math';
import { drawGlow } from './draw';
import { artOf, watchArt } from './art';
import { toScreen, type View } from './view';

type RGB = [number, number, number];

/** Deterministic random numbers for scenery (scenes must look the same every time). */
export function scatter(seed: number): () => number {
  let h = seed >>> 0;
  return () => ((h = (Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9) >>> 0) / 4294967296);
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

// ------------------------------------------------------------------ noise
function lattice(ix: number, iy: number, s: number): number {
  let h = (ix * 374761393 + iy * 668265263 + s * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth value noise; `wrap` repeats it every `wrap` cells in x (for textures bent round a circle). */
function noise(x: number, y: number, s: number, wrap = 0): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), m = (i: number) => (wrap ? ((i % wrap) + wrap) % wrap : i);
  const a = lattice(m(ix), iy, s), b = lattice(m(ix + 1), iy, s), c = lattice(m(ix), iy + 1, s), d = lattice(m(ix + 1), iy + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, s: number, oct: number, wrap = 0): number {
  let v = 0, a = 0.5;
  for (let i = 0; i < oct; i++) { v += a * noise(x, y, s + i, wrap); x *= 2; y *= 2; wrap *= 2; a *= 0.5; }
  return v;
}

// ------------------------------------------------------------------ backdrop
/** Nebula colours: the cloud, its bright crests, and a second gas mixed in. */
const SKIES = {
  drift: { a: [26, 58, 120], b: [130, 190, 255], c: [80, 36, 120], seed: 3 },
  ice: { a: [16, 60, 92], b: [120, 215, 235], c: [40, 44, 110], seed: 17 },
  ember: { a: [92, 24, 20], b: [255, 150, 90], c: [58, 20, 62], seed: 29 },
  deep: { a: [10, 62, 74], b: [110, 240, 235], c: [58, 26, 96], seed: 41 },
} satisfies Record<string, { a: RGB; b: RGB; c: RGB; seed: number }>;
export type Sky = keyof typeof SKIES;

const skies = new Map<Sky, HTMLCanvasElement>();
function skyArt(k: Sky): HTMLCanvasElement {
  const hit = skies.get(k);
  if (hit) return hit;
  const S = SKIES[k], w = 384, h = 216, [cv, ctx] = canvas(w, h), im = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / 62, v = y / 62;
    // noise lightly bent by noise: banks of gas with ragged, brighter crests and dark lanes between
    const q = fbm(u * 0.7, v * 0.7, S.seed, 3), r = fbm(u + 1.5 * q, v + 1.5 * q + 9.2, S.seed + 11, 6), g = fbm(u * 0.55 + 7, v * 0.55 + q, S.seed + 23, 4);
    const cloud = Math.max(0, r - 0.4) * 2.1, crest = cloud * cloud * 1.5, gas = Math.max(0, g - 0.44) * 1.6;
    const i = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) im.data[i + c] = Math.min(255, [3, 4, 9][c] + S.a[c] * cloud * 0.75 + S.b[c] * crest * 0.34 + S.c[c] * gas * 0.7);
    im.data[i + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  skies.set(k, cv);
  return cv;
}

const BRIGHT = (() => { const r = scatter(5); return Array.from({ length: 26 }, () => ({ x: r(), y: r(), s: 0.5 + r() * r(), warm: r() < 0.3, tw: r() * TAU })); })();

/** Nebula, then a few big stars with glints, both sliding slower than the scene. Goes over drawSpace's black. */
export function drawSky(v: View, k: Sky, dx: number, dy: number, t: number): void {
  const { ctx, W, H } = v, s = Math.max(W / 384, H / 216) * 1.3, w = 384 * s, h = 216 * s;
  const lim = (d: number, room: number) => Math.max(-room, Math.min(room, d));
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(skyArt(k), (W - w) / 2 - lim(dx * 0.03, (w - W) / 2), (H - h) / 2 - lim(dy * 0.03, (h - H) / 2), w, h);
  for (const b of BRIGHT) {
    const x = (((b.x * W - dx * 0.05) % W) + W) % W, y = (((b.y * H - dy * 0.05) % H) + H) % H, tw = 0.75 + 0.25 * Math.sin(t * 1.7 + b.tw), L = 9 * b.s * tw;
    drawGlow(ctx, b.warm ? '#ffd9b0' : '#cfe2ff', x, y, 7 * b.s, 0.8 * tw);
    ctx.strokeStyle = `rgba(215,230,255,${0.3 * b.s * tw})`;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x - L, y); ctx.lineTo(x + L, y); ctx.moveTo(x, y - L); ctx.lineTo(x, y + L); ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
}

// ------------------------------------------------------------------ the jump gate
/**
 * A gate in the intro: two armoured horned crescents (sprites/gate.webp) facing each other across the ships' path,
 * holding open a curtain of light (kin to the game's jump rifts); ships come out through the curtain. `r`: half its
 * height (m). `power` 0 (dead) .. 1 (open).
 */
export interface GateLook { x: number; y: number; r: number; hot?: boolean; power: number }
/** Where things sit on the gate art, as fractions of its width/height: the curtain's line, and the four horn tips. */
const GATE = { seam: 0.545, tips: [[0.36, 0.484], [0.7, 0.484], [0.36, 0.516], [0.7, 0.516]] as const, curtainW: 0.25, curtainH: 0.66 };

let deadGate: HTMLCanvasElement | undefined;
watchArt((name, freed) => { if (freed && name === 'gate') deadGate = undefined; });
/** The gate with its power out: the same art, in the dark. */
function deadArt(im: HTMLImageElement): HTMLCanvasElement {
  if (deadGate) return deadGate;
  const [cv, ctx] = canvas(im.width, im.height);
  ctx.drawImage(im, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(5,8,16,.62)';
  ctx.fillRect(0, 0, cv.width, cv.height);
  return (deadGate = cv);
}

const curtains = new Map<boolean, HTMLCanvasElement>();
/** The open gate's light (on black, drawn additively): a standing curtain of threads round a white-hot seam. */
function curtainArt(hot: boolean): HTMLCanvasElement {
  const hit = curtains.get(hot);
  if (hit) return hit;
  const w = 256, h = 512, [cv, ctx] = canvas(w, h), im = ctx.createImageData(w, h), lo: RGB = hot ? [205, 48, 22] : [34, 98, 220], hi: RGB = hot ? [255, 205, 140] : [195, 238, 255];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = (y - h / 2) / (h / 2), lens = Math.sqrt(Math.max(0, 1 - v * v)) * (0.88 + 0.12 * noise(y / 26, 3, 7)), d = Math.abs((x - w / 2) / (w / 2)), i = (y * w + x) * 4;
    im.data[i + 3] = 255;
    if (d >= lens) continue;
    const e = d / lens, bend = (fbm(x / 60, y / 90, 55, 3) - 0.5) * 26;
    const thread = fbm((x + bend) / 9, y / 120, 61, 4), n = Math.max(0, thread - 0.36) * 2.4, fine = Math.max(0, thread - 0.58) * 4;
    const edge = Math.min(1, (1 - e) * 3.2), seam = Math.exp(-e * e * 60) * (0.7 + 0.3 * noise(y / 18, 1, 9)), body = Math.exp(-e * e * 2.4);
    for (let c = 0; c < 3; c++) im.data[i + c] = Math.min(255, edge * (lo[c] * (0.2 + n) * body * 1.15 + hi[c] * (fine * 0.55 * body + seam)));
  }
  ctx.putImageData(im, 0, 0);
  curtains.set(hot, cv);
  return cv;
}

/** Paint a gate's art now (a slow moment), so it doesn't cost a frame when the gate opens. */
export function warmGate(hot: boolean): void { const im = artOf('gate'); if (im) deadArt(im); curtainArt(hot); }

export function drawBigGate(v: View, g: GateLook, t: number): void {
  const im = artOf('gate');
  if (!im) return;
  const { ctx } = v, z = v.cam.z, [x, y] = toScreen(v, g.x, g.y), R = g.r * z, p = g.power, col = g.hot ? '#ff7a4a' : '#6fb4ff';
  if (x < -R * 3 || x > v.W + R * 3 || y < -R * 3 || y > v.H + R * 3) return;
  const h = R * 2, w = (h * im.width) / im.height, x0 = x - w * GATE.seam, y0 = y - R;
  if (p > 0) { ctx.globalCompositeOperation = 'lighter'; drawGlow(ctx, col, x, y, R * 1.6, 0.3 * p); ctx.globalCompositeOperation = 'source-over'; }
  ctx.drawImage(deadArt(im), x0, y0, w, h);
  if (p <= 0) return;
  ctx.globalAlpha = p;
  ctx.drawImage(im, x0, y0, w, h);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'lighter';
  // the curtain: two layers breathing against each other; it opens from the seam
  const cur = curtainArt(!!g.hot), H = R * GATE.curtainH;
  for (const [k, a, sp] of [[1, 0.95, 1.9], [0.8, 0.5, -2.7]] as const) {
    const cw = R * GATE.curtainW * k * (0.15 + 0.85 * p) * (1 + 0.05 * Math.sin(t * sp));
    ctx.save();
    ctx.translate(x, y); ctx.scale(sp < 0 ? -1 : 1, 1);
    ctx.globalAlpha = Math.min(1, a * p * (0.92 + 0.08 * Math.sin(t * 13 * k)));
    ctx.drawImage(cur, -cw, -H, cw * 2, H * 2);
    ctx.restore();
  }
  // its light on the machine: hot horn tips, and a wash over the inner faces at both ends
  for (const [u, q] of GATE.tips) drawGlow(ctx, col, x0 + u * w, y0 + q * h, R * 0.11 * (0.9 + 0.1 * Math.sin(t * 9 + u * 7)), 0.9 * p);
  for (const side of [-1, 1]) drawGlow(ctx, col, x, y + side * H * 0.96, R * 0.3, 0.55 * p);
  ctx.globalCompositeOperation = 'source-over';
}

/** Light spilling over a hull where it comes through the curtain. */
export function drawGateSpill(v: View, g: GateLook, halfWid: number, y: number): void {
  const { ctx } = v, [sx, sy] = toScreen(v, g.x, y), h = halfWid * v.cam.z;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(sx, sy); ctx.scale(0.4, 1);
  drawGlow(ctx, g.hot ? '#ff9a60' : '#9fd4ff', 0, 0, h * 1.9, 0.9);
  ctx.restore();
}

// ------------------------------------------------------------------ driftline currents
const STRANDS = (() => {
  const r = scatter(123);
  return Array.from({ length: 30 }, (_, i) => ({ off: (r() - 0.5) * 2, amp: 0.3 + r() * 0.9, k: 0.7 + r() * 0.8, ph: r() * TAU, sp: 0.4 + r() * 0.7, main: i < 5, a: 0.35 + r() * 0.65 }));
})();

/** The current pouring out of a gate toward +x: soft bands of light, fine threads, and sparks racing along them. */
export function drawCurrent(v: View, g: GateLook, width: number, t: number): void {
  if (g.power <= 0) return;
  const { ctx, W } = v, z = v.cam.z, rgb = g.hot ? '255,120,75' : '105,170,255', pale = g.hot ? '255,205,170' : '205,232,255';
  const x0 = Math.max(g.x, v.cam.x - W / 2 / z - 100), x1 = v.cam.x + W / 2 / z + 100;
  if (x1 <= x0) return;
  const yAt = (s: (typeof STRANDS)[number], x: number): number => {
    const d = x - g.x, open = 0.45 + 0.55 * Math.min(1, d / 1600);
    return g.y + s.off * width * open + Math.sin((d / 620) * s.k - t * s.sp + s.ph) * width * 0.3 * s.amp * Math.min(1, d / 700) + Math.sin((d / 230) * s.k - t * s.sp * 1.9 + s.ph * 2) * width * 0.05;
  };
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
  const dxs = (x1 - x0) / 44, [gx] = toScreen(v, g.x, 0);
  // fades in just past the gate's face
  const paint = (c: string, a: number) => { const gr = ctx.createLinearGradient(gx, 0, gx + 260 * z, 0); gr.addColorStop(0, `rgba(${c},0)`); gr.addColorStop(1, `rgba(${c},${a})`); return gr; };
  for (const s of STRANDS) {
    ctx.beginPath();
    for (let i = 0; i <= 44; i++) { const x = x0 + i * dxs, [sx, sy] = toScreen(v, x, yAt(s, x)); if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy); }
    if (s.main) for (let q = 0; q < 5; q++) { ctx.lineWidth = width * (0.7 - q * 0.135) * z; ctx.strokeStyle = `rgba(${rgb},${0.034 * g.power})`; ctx.stroke(); } // layers = a soft edge; one flat colour each (a gradient this faint shows as stripes)
    ctx.lineWidth = Math.max(0.8, 2.2 * z); ctx.strokeStyle = paint(pale, 0.2 * s.a * g.power); ctx.stroke();
  }
  // sparks: long thin streaks lying along their thread, brightest at the front
  STRANDS.forEach((s, n) => {
    for (let m = 0; m < 5; m++) {
      const x = g.x + ((m * 1130 + n * 271 + t * (520 + 360 * s.a)) % 5650), L = 110 + 190 * s.a;
      if (x < x0 || x - L > x1) continue;
      const [ax, ay] = toScreen(v, x, yAt(s, x)), [bx, by] = toScreen(v, x - L, yAt(s, x - L)), a = Math.min(1, (x - g.x) / 400) * g.power * (0.35 + 0.65 * s.a);
      const gr = ctx.createLinearGradient(bx, by, ax, ay);
      gr.addColorStop(0, `rgba(${rgb},0)`); gr.addColorStop(0.8, `rgba(${pale},${0.5 * a})`); gr.addColorStop(1, `rgba(${pale},${0.85 * a})`);
      ctx.strokeStyle = gr; ctx.lineWidth = Math.max(0.8, (1.2 + 1.4 * s.a) * z);
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ax, ay); ctx.stroke();
    }
  });
  ctx.globalCompositeOperation = 'source-over';
}

// ------------------------------------------------------------------ driftstone
/** Driftstone art: the giant cluster in the ring, an asteroid split open on a vein of it, a loose chunk. */
export type Stone = 'spire' | 'driftstone' | 'shard';

/** Draw driftstone of radius `r` (m); `glow` (0..1+) is how hard the light inside it burns. */
export function drawStone(v: View, kind: Stone, x: number, y: number, r: number, rot: number, glow: number): void {
  const im = artOf(kind);
  if (!im) return;
  const { ctx } = v, [sx, sy] = toScreen(v, x, y), R = r * v.cam.z;
  if (sx < -R * 3 || sx > v.W + R * 3 || sy < -R * 3 || sy > v.H + R * 3) return;
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(ctx, '#58d8f0', sx, sy, R * 1.9, (kind === 'driftstone' ? 0.1 : 0.22) + 0.3 * Math.min(1, glow));
  ctx.globalCompositeOperation = 'source-over';
  ctx.save();
  ctx.translate(sx, sy); ctx.rotate(rot);
  ctx.drawImage(im, -R, -R, R * 2, R * 2);
  if (glow > 0.02) { // added onto itself: the lit veins flare, the dark stone barely moves
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, glow * (kind === 'driftstone' ? 0.45 : 0.85));
    ctx.drawImage(im, -R, -R, R * 2, R * 2);
  }
  ctx.restore();
  if (kind === 'spire') { ctx.globalCompositeOperation = 'lighter'; drawGlow(ctx, '#c8ffff', sx, sy, R * (0.25 + 0.4 * glow), Math.min(1, glow * 0.8)); }
  ctx.globalCompositeOperation = 'source-over';
}

/** A shell of light running outward: thin bright front, long soft wake behind it. */
export function drawWave(v: View, x: number, y: number, r: number, alpha: number, rgb = '120,235,255'): void {
  const { ctx } = v, [sx, sy] = toScreen(v, x, y), R = r * v.cam.z;
  if (alpha <= 0 || R < 2) return;
  const g = ctx.createRadialGradient(sx, sy, R * 0.55, sx, sy, R);
  g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(0.8, `rgba(${rgb},${alpha * 0.16})`); g.addColorStop(0.965, `rgba(${rgb},${alpha * 0.55})`); g.addColorStop(0.985, `rgba(235,255,255,${alpha})`); g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(sx, sy, R, 0, TAU); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}

/** A glowing engine trail through past positions (oldest first), tapering away. */
export function drawTrail(v: View, pts: [number, number][], wid: number, rgb: string): void {
  if (pts.length < 3) return;
  const { ctx } = v, z = v.cam.z, n = pts.length;
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'butt';
  for (let i = 1; i < n; i++) {
    const u = i / n, [ax, ay] = toScreen(v, ...pts[i - 1]), [bx, by] = toScreen(v, ...pts[i]);
    for (const [w, a] of [[1, 0.16], [0.35, 0.4]] as const) {
      ctx.strokeStyle = `rgba(${rgb},${a * u * u})`; ctx.lineWidth = Math.max(0.6, wid * w * z * (0.3 + 0.7 * u));
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}

/** A mining laser from (x0, y0) to (x1, y1), spitting sparks where it bites. */
export function drawCutter(v: View, x0: number, y0: number, x1: number, y1: number): void {
  const { ctx } = v, z = v.cam.z, [ax, ay] = toScreen(v, x0, y0), [bx, by] = toScreen(v, x1, y1), f = 0.75 + Math.random() * 0.25;
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (const [w, c] of [[14, 'rgba(255,170,70,.14)'], [5, 'rgba(255,200,120,.45)'], [1.8, 'rgba(255,250,230,.95)']] as const) {
    ctx.strokeStyle = c; ctx.lineWidth = Math.max(1, w * z * f);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  }
  drawGlow(ctx, '#ffb860', bx, by, 48 * z * f, 0.95);
  const back = Math.atan2(ay - by, ax - bx);
  for (let i = 0; i < 9; i++) {
    const a = back + (Math.random() - 0.5) * 2.4, d = (18 + Math.random() * 70) * z, e = d + (8 + Math.random() * 16) * z;
    ctx.strokeStyle = `rgba(255,215,150,${Math.random()})`; ctx.lineWidth = Math.max(0.8, 1.8 * z);
    ctx.beginPath(); ctx.moveTo(bx + Math.cos(a) * d, by + Math.sin(a) * d); ctx.lineTo(bx + Math.cos(a) * e, by + Math.sin(a) * e); ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
}
