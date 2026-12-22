// The barrel roll a fighter does when it dodges. Drawing only: the ship's flight, aim and hits don't change.
// The hull is a flat top-down picture, so it's given a thickness (fat along the middle, thin at the wings) and turned
// about its nose-tail line in thin slices: you see its flank, then a darker belly, then the top again.
import type { View } from './view';
import { toScreen } from './view';

export const ROLL = {
  /** seconds for the full turn */
  time: 0.6,
  /** hull thickness and how wide the thick middle is, then the wings' own thickness (shares of the half-span) */
  thick: 0.3, body: 0.3, wing: 0.035,
  /** how much bigger things get coming up toward you (per half-span), and the whole ship's lift mid-roll */
  depth: 0.28, lift: 0.1,
  /** the body's side: how much of the picture's middle it's painted from, and how dark */
  flank: 0.26, flankShade: 0.35,
  slices: 56,
  /** darkness of surfaces turned away, the extra on the belly, and the flash as the top catches the light */
  shade: 0.6, belly: 0.3, glint: 0.4,
  /** wingtip trails: seconds they last */
  trail: 0.4,
};

interface Roll { t: number; dir: number; tips: { t: number; x: number; y: number; x2: number; y2: number; near: number }[] }
const rolls = new Map<number, Roll>();

/** `dir`: 1 rolls to the ship's right, -1 to its left. */
export function startRoll(id: number, dir: number): void { rolls.set(id, { t: 0, dir, tips: [] }); }
export function clearRolls(): void { rolls.clear(); }
export function stepRolls(dt: number): void {
  for (const [id, r] of rolls) if ((r.t += dt) > ROLL.time + ROLL.trail) rolls.delete(id);
}

/** Angle turned `t` seconds in (0..2 pi): it whips round at once and settles gently at the end. */
export function rollAngle(t: number): number {
  const u = Math.max(0, Math.min(1, t / ROLL.time));
  return Math.PI * 2 * (0.4 * u * u * (3 - 2 * u) + 0.6 * (1 - (1 - u) ** 2));
}

/** The roll a ship is in, if any: its angle, side, and size (it lifts toward you a little). */
export function rollOf(id: number): { a: number; dir: number; size: number } | undefined {
  const r = rolls.get(id);
  return r && r.t < ROLL.time ? { a: rollAngle(r.t), dir: r.dir, size: 1 + ROLL.lift * Math.sin((Math.PI * r.t) / ROLL.time) } : undefined;
}

export interface Slice { /** across the picture, -1..1 (left to right wing) */ s0: number; s1: number; /** where it lands across the ship, in half-spans */ y0: number; y1: number; /** size (nearer = bigger) */ k: number; belly: boolean; /** 1 = faces you, 0 = edge on */ face: number }

/** The slices of hull you can see at roll angle `a`, far ones first. */
export function rollSlices(a: number, dir: number, n = ROLL.slices): Slice[] {
  const c = Math.cos(a), s = Math.sin(a) * dir, out: (Slice & { z: number })[] = [];
  const h = (y: number) => ROLL.wing + ROLL.thick * Math.exp(-((y / ROLL.body) ** 2));
  const at = (y: number, side: number) => {
    const z = h(y) * side, up = z * c - y * s, k = 1 + up * ROLL.depth;
    return { y: (y * c + z * s) * k, up, k };
  };
  for (const side of [1, -1]) for (let i = 0; i < n; i++) {
    const s0 = -1 + (2 * i) / n, s1 = s0 + 2 / n, p = at(s0, side), q = at(s1, side), face = (q.y - p.y) * side;
    if (face <= 1e-6) continue; // turned away
    out.push({ s0, s1, y0: p.y, y1: q.y, k: (p.k + q.k) / 2, belly: side < 0, face: Math.min(1, face / Math.hypot(s1 - s0, h(s1) - h(s0))), z: p.up + q.up });
  }
  return out.sort((u, v) => u.z - v.z);
}

let pad: HTMLCanvasElement | undefined;
const flats = new WeakMap<HTMLCanvasElement, { dark: HTMLCanvasElement; light: HTMLCanvasElement }>();
/** the picture's outline in black and in white, to darken or light up a slice of it */
function flat(img: HTMLCanvasElement): { dark: HTMLCanvasElement; light: HTMLCanvasElement } {
  let f = flats.get(img);
  if (f) return f;
  const fill = (col: string) => {
    const c = document.createElement('canvas'), g = c.getContext('2d')!;
    c.width = img.width; c.height = img.height;
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = col; g.fillRect(0, 0, c.width, c.height);
    return c;
  };
  f = { dark: fill('#04060c'), light: fill('#eaf6ff') };
  flats.set(img, f);
  return f;
}

/** Draw a hull sprite (half-size `ex` x `ey`, nose +x, centred on the origin) turned to roll angle `a`. */
export function drawRolled(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, ex: number, ey: number, a: number, dir: number): void {
  // built upright on a scratch canvas in whole pixel rows, so no seams show between slices once it's rotated
  const M = 1.4, w = img.width, h = img.height, W = Math.ceil(w * M), H = Math.ceil(h * M), { dark, light } = flat(img);
  pad ??= document.createElement('canvas');
  if (pad.width < W || pad.height < H) { pad.width = Math.max(pad.width, W); pad.height = Math.max(pad.height, H); }
  const g = pad.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  // the body's side, behind everything: edge on, the wings are thin and see-through, and this is what fills the middle
  const deep = (ROLL.thick + ROLL.wing) * Math.abs(Math.sin(a)) * h, fy = h * (0.5 - ROLL.flank / 2), fh = h * ROLL.flank;
  if (deep >= 2) for (const [src, alpha] of [[img, 1], [dark, ROLL.flankShade]] as const) {
    g.globalAlpha = alpha;
    g.drawImage(src, 0, fy, w, fh, (W - w) / 2, (H - deep) / 2, w, deep);
  }
  for (const s of rollSlices(a, dir)) {
    const top = Math.round(H / 2 + (Math.min(s.y0, s.y1) * h) / 2), bot = Math.round(H / 2 + (Math.max(s.y0, s.y1) * h) / 2);
    if (bot <= top) continue;
    const sy = ((s.s0 + 1) / 2) * h, sh = ((s.s1 - s.s0) / 2) * h, dw = w * s.k, dx = (W - dw) / 2, flip = s.y1 < s.y0;
    const put = (src: HTMLCanvasElement, alpha: number) => {
      if (alpha <= 0.01) return;
      g.globalAlpha = alpha;
      if (!flip) { g.drawImage(src, 0, sy, w, sh, dx, top, dw, bot - top); return; }
      g.save(); g.translate(0, top + bot); g.scale(1, -1);
      g.drawImage(src, 0, sy, w, sh, dx, top, dw, bot - top);
      g.restore();
    };
    put(img, 1);
    put(dark, Math.min(0.85, ROLL.shade * (1 - s.face) + (s.belly ? ROLL.belly : 0)));
    if (!s.belly && a > 0.05) put(light, ROLL.glint * Math.exp(-(((s.face - 0.8) / 0.1) ** 2)));
  }
  g.globalAlpha = 1;
  ctx.drawImage(pad, 0, 0, W, H, -ex * M, -ey * M, ex * 2 * M, ey * 2 * M);
}

/** The corkscrew the wingtips leave behind; `span`: metres from the middle to a wingtip. Call before the hull. */
export function drawTipTrails(v: View, id: number, x: number, y: number, heading: number, span: number, back: number): void {
  const r = rolls.get(id);
  if (!r) return;
  if (r.t < ROLL.time && r.tips.at(-1)?.t !== r.t) {
    const a = rollAngle(r.t), o = span * Math.cos(a), c = Math.cos(heading), n = Math.sin(heading), bx = x - c * back, by = y - n * back;
    r.tips.push({ t: r.t, x: bx - n * o, y: by + c * o, x2: bx + n * o, y2: by - c * o, near: -Math.sin(a) * r.dir });
  }
  const ctx = v.ctx;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'butt'; // round ends overlap and bead where the pieces meet
  for (let i = 1; i < r.tips.length; i++) {
    const p = r.tips[i - 1], q = r.tips[i], f = 1 - (r.t - q.t) / ROLL.trail;
    if (f <= 0) continue;
    for (const side of [1, -1]) {
      const near = 1 + 0.6 * q.near * side; // the wing coming over the top leaves the brighter trail
      const [x0, y0] = side > 0 ? toScreen(v, p.x, p.y) : toScreen(v, p.x2, p.y2), [x1, y1] = side > 0 ? toScreen(v, q.x, q.y) : toScreen(v, q.x2, q.y2);
      ctx.strokeStyle = `rgba(170,225,255,${(0.34 * f * near).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.6, 1.3 * (0.4 + 0.6 * f) * near * v.cam.z);
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }
  }
  ctx.restore();
}
