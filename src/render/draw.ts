// Shared colours and canvas helpers.
import { cl } from '../sim/math';

export const C = {
  bg: '#04060c',
  ink: '#d8e6f0',
  ink2: '#9fb3c4',
  fr: '#3fe0c0',
  ho: '#ff5a46',
  mg: '#ff4fa3',
  shield: '#8fd8ff',
  wep: '#ffd27a',
  eng: '#ff9b6a',
  control: '#8fb4ff',
};

export const HUD_FONT = '"Chakra Petch", system-ui, sans-serif';

export function txt(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, col: string, size = 14, al: CanvasTextAlign = 'left', wt = 600): void {
  ctx.font = `${wt} ${size}px ${HUD_FONT}`;
  ctx.fillStyle = col;
  ctx.textAlign = al;
  ctx.fillText(s, x, y);
}

export function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = 'rgba(6,10,20,.62)';
  ctx.strokeStyle = 'rgba(130,170,210,.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();
}

export function bar(ctx: CanvasRenderingContext2D, x: number, y: number, bw: number, f: number, col: string, label: string, val?: number | string): void {
  txt(ctx, label, x, y, C.ink2, 13);
  ctx.fillStyle = 'rgba(216,230,240,.12)';
  ctx.fillRect(x + 58, y - 9, bw, 8);
  ctx.fillStyle = col;
  ctx.fillRect(x + 58, y - 9, bw * cl(f, 0, 1), 8);
  if (val !== undefined) txt(ctx, String(val), x + 64 + bw, y, C.ink, 13);
}

export function wrapText(ctx: CanvasRenderingContext2D, s: string, maxW: number, size: number): string[] {
  ctx.font = `500 ${size}px Inter, system-ui, sans-serif`;
  const out: string[] = [];
  let line = '';
  for (const word of s.split(' ')) {
    const t = line ? `${line} ${word}` : word;
    if (ctx.measureText(t).width > maxW && line) { out.push(line); line = word; }
    else line = t;
  }
  if (line) out.push(line);
  return out;
}

/** Soft round glow sprite per colour, drawn with 'lighter' for light effects. */
const glows = new Map<string, HTMLCanvasElement>();
export function glow(color: string): HTMLCanvasElement {
  let g = glows.get(color);
  if (g) return g;
  g = document.createElement('canvas');
  g.width = g.height = 64;
  const x = g.getContext('2d')!;
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.18, color);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  glows.set(color, g);
  return g;
}

export function drawGlow(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, r: number, alpha = 1): void {
  ctx.globalAlpha = alpha;
  ctx.drawImage(glow(color), x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}
