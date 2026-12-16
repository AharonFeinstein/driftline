// Breakable ships (cosmetic only): cut a ship's painted sprite into jagged pieces that tumble away,
// and punch plating chunks out of capital hulls. Nothing here touches the sim.
import { TAU } from '../sim/math';
import type { Sprite } from './shipArt';

/** A piece of a ship's sprite, in ship units. (cx, cy) is its centre; the image covers (bx, by, bw, bh). */
export interface Fragment {
  img: HTMLCanvasElement;
  cx: number;
  cy: number;
  bx: number;
  by: number;
  bw: number;
  bh: number;
}

type Pt = [number, number];

/** A jagged line from a to b: `n` inner points pushed sideways by up to `jag` of its length. */
function jagged(a: Pt, b: Pt, n: number, jag: number): Pt[] {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  const out: Pt[] = [a];
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 1) + (Math.random() - 0.5) * 0.12, o = (Math.random() - 0.5) * 2 * jag * L;
    out.push([a[0] + dx * t + nx * o, a[1] + dy * t + ny * o]);
  }
  out.push(b);
  return out;
}

/** Paint the part of the sprite inside `poly` (ship units) into its own canvas, charred, with glowing cut edges. */
function cut(sp: Sprite, poly: Pt[], hot: number): Fragment | undefined {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, sx = 0, sy = 0;
  for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  x0 = Math.max(x0, -sp.ex); y0 = Math.max(y0, -sp.ey); x1 = Math.min(x1, sp.ex); y1 = Math.min(y1, sp.ey);
  if (x1 - x0 < 1 || y1 - y0 < 1) return undefined;
  const ppu = sp.img.width / (sp.ex * 2); // sprite pixels per ship unit
  const img = document.createElement('canvas');
  img.width = Math.max(2, Math.ceil((x1 - x0) * ppu));
  img.height = Math.max(2, Math.ceil((y1 - y0) * ppu));
  const g = img.getContext('2d')!;
  g.scale(ppu, ppu);
  g.translate(-x0, -y0);
  g.beginPath();
  poly.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.save();
  g.clip();
  g.drawImage(sp.img, -sp.ex, -sp.ey, sp.ex * 2, sp.ey * 2);
  g.restore();
  // only the opaque (hull) pixels from here on; hot < 0 = cold stone (no scorch, no glowing edge)
  if (hot >= 0) {
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgba(25,14,8,.28)';
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.strokeStyle = `rgba(255,${90 + hot * 40},40,${0.3 + hot * 0.25})`;
    g.lineWidth = Math.max(0.8, (x1 - x0) * 0.018);
    g.stroke();
  }
  // centre of the opaque area, roughly: the polygon's mean, clamped into the box
  for (const [x, y] of poly) { sx += x; sy += y; }
  const cx = Math.min(x1, Math.max(x0, sx / poly.length)), cy = Math.min(y1, Math.max(y0, sy / poly.length));
  return { img, cx, cy, bx: x0, by: y0, bw: x1 - x0, bh: y1 - y0 };
}

/** Break a whole sprite into `n` jagged wedges around a point near its middle. */
export function shatter(sp: Sprite, n: number): Fragment[] {
  const R = Math.hypot(sp.ex, sp.ey) * 1.2;
  const c: Pt = [(Math.random() - 0.5) * sp.ex * 0.4, (Math.random() - 0.5) * sp.ey * 0.4];
  const base = Math.random() * TAU, angs: number[] = [];
  for (let i = 0; i < n; i++) angs.push(base + (i + 0.5 + (Math.random() - 0.5) * 0.6) * (TAU / n));
  // each cut is shared by the two pieces either side, so they fit back together
  const cuts = angs.map((a) => jagged(c, [c[0] + Math.cos(a) * R, c[1] + Math.sin(a) * R], 4, 0.12));
  const out: Fragment[] = [];
  for (let i = 0; i < n; i++) {
    const a0 = angs[i], a1 = angs[(i + 1) % n] + (i === n - 1 ? TAU : 0);
    const poly: Pt[] = [...cuts[i]];
    for (let k = 1; k < 4; k++) { const a = a0 + ((a1 - a0) * k) / 4; poly.push([c[0] + Math.cos(a) * R, c[1] + Math.sin(a) * R]); }
    poly.push(...cuts[(i + 1) % n].slice().reverse());
    const f = cut(sp, poly, 1);
    if (f) out.push(f);
  }
  return out;
}

/** A jagged roughly-round outline of radius r around (x, y), in ship units. */
export function blob(x: number, y: number, r: number, points = 9): Pt[] {
  const out: Pt[] = [], a0 = Math.random() * TAU;
  for (let i = 0; i < points; i++) {
    const a = a0 + (i / points) * TAU, rr = r * (0.55 + Math.random() * 0.6);
    out.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
  }
  return out;
}

/** A cold piece of rock with outline `poly` (a broken asteroid's pebbles). */
export function pebble(sp: Sprite, poly: Pt[]): Fragment | undefined {
  return cut(sp, poly, -1);
}

/** Cut a plating chunk with outline `poly` out of a sprite (the piece that flies off). */
export function chunk(sp: Sprite, poly: Pt[]): Fragment | undefined {
  return cut(sp, poly, 0.6);
}
