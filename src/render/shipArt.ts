// Ship hulls, drawn once per (kind, livery, variant) into an offscreen canvas and reused every frame.
// Ships with a generated sprite (render/sprites/*.webp, made by scripts/sprites.py) use it; the procedural
// painter below is the fallback (and what shows for the few ms before the sprites decode).
// Live parts (engine flames, turrets, beam glow, damage) are drawn on top by scene.ts.
import { BAY, SHIPS } from '../sim/tuning';
import type { ShipKind } from '../sim/types';

export type Livery = 'player' | 'wing' | 'enemy' | 'friendlyCapital' | 'hauler';

export interface Sprite {
  img: HTMLCanvasElement;
  /** half extents in ship units (path coordinates) */
  ex: number;
  ey: number;
}

interface Palette {
  hi: string; mid: string; lo: string;
  edge: string; trim: string; accent: string; window: string; canopy: string;
}

const PALETTES: Record<Livery, Palette> = {
  player: { hi: '#ffffff', mid: '#c3cdd8', lo: '#46505e', edge: '#ffd27a', trim: '#ffb54a', accent: '#2a3240', window: '#ffe2a0', canopy: '#ffcf70' },
  wing: { hi: '#c4d2de', mid: '#6d7f92', lo: '#1c2633', edge: '#3fe0c0', trim: '#3fe0c0', accent: '#16202c', window: '#bff8ff', canopy: '#d4f8ff' },
  enemy: { hi: '#9c6e68', mid: '#4a2a2e', lo: '#160a0e', edge: '#ff5a46', trim: '#ff7a3a', accent: '#120709', window: '#ffb070', canopy: '#ffb09f' },
  friendlyCapital: { hi: '#b8c6d4', mid: '#5c6c7e', lo: '#18202c', edge: '#3fe0c0', trim: '#ffd27a', accent: '#121a24', window: '#ffe8b0', canopy: '#d4f8ff' },
  hauler: { hi: '#c2b494', mid: '#6c624e', lo: '#221d16', edge: '#3fe0c0', trim: '#e8a040', accent: '#1a1610', window: '#ffe0a0', canopy: '#d4f8ff' },
};

const cache = new Map<string, Sprite>();

// ------------------------------------------------------------------ generated sprites
// Inlined as data URLs (?inline) so the single-file build carries them.
const URLS = import.meta.glob('./sprites/*.webp', { eager: true, query: '?inline', import: 'default' }) as Record<string, string>;
const art = new Map<string, HTMLImageElement>();
/** Kinds drawn in several looks; a ship picks one by its id. */
const VARIANTS: Partial<Record<ShipKind, number>> = { wing: 2, freighter: 3 };
/**
 * Capital sprites: drawn at their own aspect, `len` long. `cy` is the image row (fraction of its height) on
 * the keel line when the image box isn't symmetric (the carrier's island sticks out on one side).
 */
const ART_FIT: Partial<Record<string, { cy: number }>> = { carrier: { cy: 389.5 / 711 } };

/** Resolves once every generated sprite has decoded (missing ones fall back to the painter). */
export const spritesReady: Promise<void> = typeof Image === 'undefined' ? Promise.resolve() : Promise.all(
  Object.entries(URLS).map(([path, url]) => new Promise<void>((done) => {
    const im = new Image(), name = path.slice(path.lastIndexOf('/') + 1, -5);
    im.onload = () => { art.set(name, im); cache.clear(); done(); };
    im.onerror = () => done();
    im.src = url;
  })),
).then(() => undefined);

/** A generated subsystem sprite (render/parts.ts), once decoded: 'part-turret-enemy', 'part-beam'... */
export const partArt = (name: string): HTMLImageElement | undefined => art.get(name);

/** Hull sprites that paint their own engine nozzles where the engine subsystems sit. */
const ART_ENGINES = new Set<ShipKind>(['carrier', 'bastion', 'transport']);
/** True when a ship's hull sprite is showing and already shows its engines (parts.ts skips drawing them). */
export const artEngines = (kind: ShipKind, id = 0): boolean => ART_ENGINES.has(kind) && art.has(artName(kind, id));

const artName = (kind: ShipKind, id: number): string => {
  const n = VARIANTS[kind];
  return n ? `${kind}-${((id % n) + n) % n}` : kind;
};

function imageSprite(kind: ShipKind, name: string, im: HTMLImageElement): Sprite {
  const k = SHIPS[kind], capital = k.len !== undefined;
  // fighters: the art spans the hull path's length (nose to tail); capitals: the hull length
  let x0: number, x1: number;
  if (capital) { x0 = -k.len! / 2; x1 = k.len! / 2; }
  else { const xs = k.path.match(/-?\d+(\.\d+)?/g)!.map(Number).filter((_, i) => i % 2 === 0); x0 = Math.min(...xs); x1 = Math.max(...xs); }
  const L = x1 - x0, H = (L * im.height) / im.width, cy = ART_FIT[name]?.cy ?? 0.5;
  const top = -cy * H, bottom = top + H;
  const ex = Math.max(x1, -x0), ey = Math.max(-top, bottom);
  const res = Math.min(capital ? 1.6 : 6, (im.width / L) * 1.25);
  const img = document.createElement('canvas');
  img.width = Math.ceil(ex * 2 * res);
  img.height = Math.ceil(ey * 2 * res);
  const ctx = img.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(res, res);
  ctx.translate(ex, ey);
  ctx.drawImage(im, x0, top, L, H);
  return { img, ex, ey };
}

/** Small seeded RNG so each kind gets the same greebles every time. */
function rng(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function extents(path: string): [number, number] {
  const n = path.match(/-?\d+(\.\d+)?/g)!.map(Number);
  let ex = 0, ey = 0;
  for (let i = 0; i + 1 < n.length; i += 2) { ex = Math.max(ex, Math.abs(n[i])); ey = Math.max(ey, Math.abs(n[i + 1])); }
  return [ex, ey];
}

/**
 * The battle-damaged version of a ship's hull sprite (render/sprites/<name>-dmg.webp: same silhouette and
 * frame as the intact one), if it has one. scene.ts shows it through hits and breaches; wrecks use it.
 */
export function damageSprite(kind: ShipKind, id = 0): Sprite | undefined {
  const name = artName(kind, id), im = art.get(name + '-dmg');
  if (!im) return undefined;
  const key = 'art:' + name + '-dmg', hit = cache.get(key);
  if (hit) return hit;
  const sp = imageSprite(kind, name, im);
  cache.set(key, sp);
  return sp;
}

/**
 * Generated asteroid art (render/sprites/rock-N.webp), picked by the rock's seed; undefined until loaded.
 * `k`: the square image's side over the diameter of a circle with the rock's solid area, so drawing it
 * 2 r k wide makes the rock as big as its collision circle (irregular rocks poke out a little, dents in).
 */
export function rockArt(seed: number): { img: HTMLImageElement; k: number; rim: HTMLCanvasElement; lit: HTMLCanvasElement } | undefined {
  let n = 0;
  while (art.has('rock-' + n)) n++;
  if (!n) return undefined;
  const img = art.get('rock-' + (seed % n))!;
  let k = rockFit.get(img);
  if (k === undefined) {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let solid = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 128) solid++;
    k = solid ? img.width / (2 * Math.sqrt(solid / Math.PI)) : 1;
    rockFit.set(img, k);
    rockCanvas.set(img, c);
    rockRim.set(img, rimOf(img));
    rockLit.set(img, silhouette(img, RIM.lit));
  }
  return { img, k, rim: rockRim.get(img)!, lit: rockLit.get(img)! };
}

/** Rock rim colour and width (fraction of the image): a faint cool edge light so dark sides read on black. */
const RIM = { color: 'rgba(160,180,215,.16)', soft: 'rgba(160,180,215,.07)', w: 0.006, lit: 'rgba(225,232,245,.8)' };

/** The image's silhouette in one flat colour (the sunlit edge is this, nudged toward the light, under the rock). */
function silhouette(img: HTMLImageElement, col: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = col;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

/** The rock's silhouette grown by RIM.w all round (a padded canvas, centred like the image), filled RIM.color. */
function rimOf(img: HTMLImageElement): HTMLCanvasElement {
  const p = Math.ceil(img.width * RIM.w * 2) + 2, c = document.createElement('canvas');
  c.width = img.width + p * 2; c.height = img.height + p * 2;
  const g = c.getContext('2d')!;
  const ring = (rad: number, col: string) => {
    const t = document.createElement('canvas');
    t.width = c.width; t.height = c.height;
    const h = t.getContext('2d')!;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      h.drawImage(img, p + Math.cos(a) * rad, p + Math.sin(a) * rad);
    }
    h.globalCompositeOperation = 'source-in';
    h.fillStyle = col;
    h.fillRect(0, 0, t.width, t.height);
    g.drawImage(t, 0, 0);
  };
  ring(img.width * RIM.w * 2, RIM.soft);
  ring(img.width * RIM.w, RIM.color);
  return c;
}
const rockFit = new Map<HTMLImageElement, number>();
const rockCanvas = new Map<HTMLImageElement, HTMLCanvasElement>();
const rockRim = new Map<HTMLImageElement, HTMLCanvasElement>();
const rockLit = new Map<HTMLImageElement, HTMLCanvasElement>();

/** A rock's art as a Sprite `r` metres in radius (same size as drawRocks draws it), for cutting pebbles from. */
export function rockSprite(seed: number, r: number): Sprite | undefined {
  const a = rockArt(seed);
  return a && { img: rockCanvas.get(a.img)!, ex: r * a.k, ey: r * a.k };
}

/** A planet's generated art by name (render/sprites/planet-<name>.webp, rings-<name>.webp), if loaded. */
export function planetArt(name: string): { disc: HTMLImageElement; rings?: HTMLImageElement } | undefined {
  const n = name.toLowerCase(), disc = art.get('planet-' + n);
  return disc && { disc, rings: art.get('rings-' + n) };
}

/** The hull sprite for a ship: its generated art (variant picked by `id`), else the painted one. */
export function shipSprite(kind: ShipKind, livery: Livery, id = 0): Sprite {
  const name = artName(kind, id), im = art.get(name);
  const key = im ? 'art:' + name : kind + ':' + livery;
  const hit = cache.get(key);
  if (hit) return hit;
  if (im) {
    const sp = imageSprite(kind, name, im);
    cache.set(key, sp);
    return sp;
  }
  const k = SHIPS[kind], capital = k.len !== undefined;
  const [ex0, ey0] = extents(k.path);
  const pad = capital ? 6 : 2, ex = ex0 + pad, ey = ey0 + pad;
  // pixels per ship unit: fighters are tiny in units, so oversample them hard
  const res = capital ? (kind === 'freighter' ? 3 : 1.6) : 6;
  const img = document.createElement('canvas');
  img.width = Math.ceil(ex * 2 * res);
  img.height = Math.ceil(ey * 2 * res);
  const ctx = img.getContext('2d')!;
  ctx.scale(res, res);
  ctx.translate(ex, ey);
  const path = new Path2D(k.path), P = PALETTES[livery], u = 1 / res; // u = one pixel in ship units
  const rand = rng(kind.length * 7919 + livery.length * 104729 + 17);

  // 1. base hull: lit from the spine outward, darker toward the edges and stern
  ctx.save();
  ctx.clip(path);
  let g = ctx.createLinearGradient(0, -ey0, 0, ey0);
  g.addColorStop(0, P.mid); g.addColorStop(0.42, P.hi); g.addColorStop(0.58, P.mid); g.addColorStop(1, P.lo);
  ctx.fillStyle = g;
  ctx.fillRect(-ex, -ey, ex * 2, ey * 2);
  g = ctx.createLinearGradient(-ex0, 0, ex0, 0);
  g.addColorStop(0, 'rgba(0,0,0,.35)'); g.addColorStop(0.35, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(255,255,255,.08)');
  ctx.fillStyle = g;
  ctx.fillRect(-ex, -ey, ex * 2, ey * 2);

  if (capital) paintCapital(ctx, kind, P, ex0, ey0, u, rand);
  else paintFighter(ctx, kind, livery, P, ex0, ey0, u, rand);

  // 2. bevel: dark inner edge, then a thin light rim on the top side
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,.55)';
  ctx.lineWidth = (capital ? 10 : 2.4);
  ctx.stroke(path);
  ctx.restore();
  // 3. outline in team colour
  ctx.strokeStyle = P.edge;
  ctx.lineWidth = capital ? 2.2 : livery === 'player' ? 1.3 : 0.9;
  ctx.stroke(path);
  const sprite = { img, ex, ey };
  cache.set(key, sprite);
  return sprite;
}

function paintFighter(ctx: CanvasRenderingContext2D, kind: ShipKind, livery: Livery, P: Palette, ex: number, ey: number, u: number, rand: () => number): void {
  // panel lines: a spine, wing roots, and a few seams
  ctx.strokeStyle = 'rgba(0,0,0,.35)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(ex * 0.85, 0); ctx.lineTo(-ex * 0.75, 0);
  for (const s of [-1, 1]) {
    ctx.moveTo(ex * 0.25, s * ey * 0.18); ctx.lineTo(-ex * 0.55, s * ey * 0.22);
    ctx.moveTo(-ex * 0.05, s * ey * 0.22); ctx.lineTo(-ex * 0.35, s * ey * 0.85);
    ctx.moveTo(-ex * 0.3, s * ey * 0.25); ctx.lineTo(-ex * 0.6, s * ey * 0.8);
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.22)';
  ctx.lineWidth = 0.35;
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const x = ex * (0.5 - i * 0.28);
    ctx.moveTo(x, -ey * 0.16); ctx.lineTo(x, ey * 0.16);
  }
  ctx.stroke();
  // small surface details: hatches and vents
  for (let i = 0; i < 8; i++) {
    const x = (rand() - 0.6) * ex * 1.2, y = (rand() - 0.5) * ey * 1.1, w = 1 + rand() * 2.2, h = 0.6 + rand() * 1.2;
    ctx.fillStyle = rand() < 0.5 ? 'rgba(0,0,0,.28)' : 'rgba(255,255,255,.16)';
    ctx.fillRect(x, y, w, h);
  }
  // livery: stripes and nose
  ctx.fillStyle = P.accent;
  ctx.globalAlpha = 0.75;
  ctx.beginPath(); ctx.moveTo(ex, 0); ctx.lineTo(ex * 0.72, -ey * 0.1); ctx.lineTo(ex * 0.72, ey * 0.1); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = P.trim;
  if (livery === 'player') {
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (const s of [-1, 1]) { ctx.moveTo(-ex * 0.2, s * ey * 0.4); ctx.lineTo(-ex * 0.48, s * ey * 0.86); }
    ctx.stroke();
    ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(ex * 0.55, -ey * 0.12); ctx.lineTo(ex * 0.1, -ey * 0.12); ctx.moveTo(ex * 0.55, ey * 0.12); ctx.lineTo(ex * 0.1, ey * 0.12); ctx.stroke();
  } else if (livery === 'enemy') {
    // hazard chevrons on the wings
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
      const x = -ex * (0.15 + i * 0.2);
      ctx.moveTo(x, s * ey * 0.35); ctx.lineTo(x - ex * 0.08, s * ey * 0.6);
    }
    ctx.stroke();
  } else {
    ctx.lineWidth = 0.8;
    ctx.beginPath(); for (const s of [-1, 1]) { ctx.moveTo(-ex * 0.1, s * ey * 0.5); ctx.lineTo(-ex * 0.3, s * ey * 0.75); } ctx.stroke();
  }
  // engine nozzles at the stern
  ctx.fillStyle = '#0b0f16';
  const nz = kind === 'bomber' ? [-0.25, 0.25] : [-0.12, 0.12];
  for (const y of nz) ctx.fillRect(-ex * 0.98, y * ey * 2 - 1.2, 3, 2.4);
  // canopy with a glint
  const cx = ex * 0.3, cw = ex * 0.22, ch = Math.max(1.6, ey * 0.11);
  const cg = ctx.createLinearGradient(cx - cw, -ch, cx + cw, ch);
  cg.addColorStop(0, '#0c1420'); cg.addColorStop(0.55, P.canopy); cg.addColorStop(1, '#0c1420');
  ctx.fillStyle = cg;
  ctx.beginPath(); ctx.ellipse(cx, 0, cw, ch, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  ctx.beginPath(); ctx.ellipse(cx + cw * 0.35, -ch * 0.35, cw * 0.25, ch * 0.22, -0.3, 0, Math.PI * 2); ctx.fill();
  // nav lights on the wing tips (red port, green starboard)
  ctx.fillStyle = '#ff4040'; ctx.fillRect(-ex * 0.45, -ey * 0.95, 1.2, 1.2);
  ctx.fillStyle = '#40ff90'; ctx.fillRect(-ex * 0.45, ey * 0.95 - 1.2, 1.2, 1.2);
  void u;
}

function paintCapital(ctx: CanvasRenderingContext2D, kind: ShipKind, P: Palette, ex: number, ey: number, u: number, rand: () => number): void {
  // armour plates: a grid of slightly different tones so the hull reads as built, not flat
  const pw = kind === 'freighter' ? 22 : 34, ph = kind === 'freighter' ? 14 : 22;
  for (let x = -ex; x < ex; x += pw) {
    for (let y = -ey; y < ey; y += ph) {
      const t = rand();
      ctx.fillStyle = t < 0.33 ? 'rgba(255,255,255,.05)' : t < 0.66 ? 'rgba(0,0,0,.08)' : 'rgba(0,0,0,0)';
      ctx.fillRect(x + (Math.floor(y / ph) % 2) * pw * 0.5, y, pw, ph);
    }
  }
  ctx.strokeStyle = 'rgba(0,0,0,.35)';
  ctx.lineWidth = 1.2 * u * 1.6;
  ctx.beginPath();
  for (let y = -ey; y < ey; y += ph) { ctx.moveTo(-ex, y); ctx.lineTo(ex, y); }
  for (let x = -ex; x < ex; x += pw) for (let y = -ey; y < ey; y += ph) { const ox = x + (Math.floor(y / ph) % 2) * pw * 0.5; ctx.moveTo(ox, y); ctx.lineTo(ox, y + ph); }
  ctx.stroke();

  // raised spine running bow to stern
  const sg = ctx.createLinearGradient(0, -ey * 0.16, 0, ey * 0.16);
  sg.addColorStop(0, 'rgba(0,0,0,.25)'); sg.addColorStop(0.5, 'rgba(255,255,255,.14)'); sg.addColorStop(1, 'rgba(0,0,0,.35)');
  ctx.fillStyle = sg;
  ctx.fillRect(-ex * 0.92, -ey * 0.14, ex * 1.75, ey * 0.28);

  if (kind === 'carrier') {
    // flight deck: a runway the full length of the ship (BAY.halfW is where a fighter's centre may go),
    // threshold bars at the stern, touchdown blocks, centre line, edge lights, numbers at the bow
    const hw = BAY.halfW + 10, l0 = BAY.land[0] * ex, l1 = BAY.land[1] * ex;
    ctx.fillStyle = 'rgba(8,12,18,.88)';
    ctx.fillRect(-ex - 10, -hw, ex * 2 + 20, hw * 2);
    ctx.fillStyle = 'rgba(255,255,255,.035)';
    ctx.fillRect(l0, -hw, l1 - l0, hw * 2);
    ctx.fillStyle = 'rgba(235,240,245,.6)';
    for (let i = 0; i < 6; i++) { const y = -hw + 8 + i * ((hw * 2 - 16) / 6); ctx.fillRect(l0 - 8, y + 2, 30, (hw * 2 - 16) / 6 - 5); }
    for (const sy of [-1, 1]) for (let i = 0; i < 3; i++) ctx.fillRect(l0 + 70 + i * 40, sy > 0 ? 12 : -12 - 14, 26, 14);
    ctx.strokeStyle = 'rgba(255,210,120,.7)';
    ctx.lineWidth = 3;
    ctx.setLineDash([26, 20]);
    ctx.beginPath(); ctx.moveTo(l0 + 200, 0); ctx.lineTo(ex * 0.85, 0); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255,255,255,.25)';
    ctx.lineWidth = 2;
    ctx.beginPath(); for (const sy of [-1, 1]) { ctx.moveTo(-ex - 10, sy * (hw - 4)); ctx.lineTo(ex + 10, sy * (hw - 4)); } ctx.stroke();
    for (let x = -ex + 10; x < ex; x += 30) for (const sy of [-1, 1]) {
      const inLand = x >= l0 && x <= l1;
      ctx.fillStyle = sy < 0 ? `rgba(120,255,220,${inLand ? 0.95 : 0.5})` : `rgba(255,220,140,${inLand ? 0.95 : 0.5})`;
      ctx.fillRect(x, sy * hw - 2, 4, 4);
    }
    ctx.save();
    ctx.translate(ex * 0.72, 0);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.font = `700 ${hw * 0.9}px "Chakra Petch", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('04', 0, 0);
    ctx.restore();
    // island (bridge tower) off to one side
    ctx.fillStyle = P.lo;
    ctx.fillRect(-ex * 0.1, -ey * 0.62, ex * 0.32, ey * 0.24);
    ctx.fillStyle = P.mid;
    ctx.fillRect(-ex * 0.06, -ey * 0.6, ex * 0.24, ey * 0.12);
  }
  if (kind === 'destroyer') {
    // armoured prow plates with warning chevrons, and a dorsal weapons ridge
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.beginPath(); ctx.moveTo(ex, 0); ctx.lineTo(ex * 0.62, -ey * 0.5); ctx.lineTo(ex * 0.5, -ey * 0.5); ctx.lineTo(ex * 0.5, ey * 0.5); ctx.lineTo(ex * 0.62, ey * 0.5); ctx.fill();
    ctx.strokeStyle = P.trim;
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) { const x = ex * (0.3 - i * 0.07); ctx.moveTo(x, -ey * 0.75); ctx.lineTo(x - ex * 0.04, -ey * 0.55); ctx.moveTo(x, ey * 0.75); ctx.lineTo(x - ex * 0.04, ey * 0.55); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.font = `700 ${ey * 0.28}px "Chakra Petch", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.save(); ctx.translate(-ex * 0.5, 0); ctx.rotate(Math.PI / 2); ctx.fillText('CF-11', 0, 0); ctx.restore();
  }
  if (kind === 'station') {
    // hub: two armoured rings, eight spokes, docking lights, a dark core and its code
    const R = Math.min(ex, ey);
    ctx.strokeStyle = 'rgba(0,0,0,.45)';
    ctx.lineWidth = R * 0.07;
    for (const f of [0.78, 0.46]) { ctx.beginPath(); ctx.arc(0, 0, R * f, 0, Math.PI * 2); ctx.stroke(); }
    ctx.strokeStyle = P.trim;
    ctx.lineWidth = R * 0.018;
    for (const f of [0.78, 0.46]) { ctx.beginPath(); ctx.arc(0, 0, R * f, 0, Math.PI * 2); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(0,0,0,.35)';
    ctx.lineWidth = R * 0.05;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; ctx.moveTo(Math.cos(a) * R * 0.46, Math.sin(a) * R * 0.46); ctx.lineTo(Math.cos(a) * R * 0.9, Math.sin(a) * R * 0.9); }
    ctx.stroke();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ctx.fillStyle = i % 3 ? 'rgba(255,120,90,.85)' : 'rgba(255,220,160,.9)';
      ctx.fillRect(Math.cos(a) * R * 0.93 - 3, Math.sin(a) * R * 0.93 - 3, 6, 6);
    }
    const cg = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.3);
    cg.addColorStop(0, 'rgba(10,8,12,.95)'); cg.addColorStop(1, 'rgba(10,8,12,.2)');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(0, 0, R * 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.font = `700 ${R * 0.14}px "Chakra Petch", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LP-3', 0, R * 0.62);
  }
  if (kind === 'freighter') {
    // ore containers in two rows, each with ribs and a rust tint
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) {
      const x = -ex * 0.72 + i * ex * 0.3, y = s > 0 ? ey * 0.08 : -ey * 0.72, w = ex * 0.26, h = ey * 0.64;
      const hue = [`rgba(200,140,70,.9)`, `rgba(170,110,60,.9)`, `rgba(120,140,150,.9)`][Math.floor(rand() * 3)];
      ctx.fillStyle = hue;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = 'rgba(0,0,0,.4)';
      ctx.lineWidth = 1;
      ctx.beginPath(); for (let r = 1; r < 4; r++) { ctx.moveTo(x + (w * r) / 4, y); ctx.lineTo(x + (w * r) / 4, y + h); } ctx.stroke();
      ctx.strokeRect(x, y, w, h);
    }
    // cab at the bow
    ctx.fillStyle = P.mid;
    ctx.fillRect(ex * 0.55, -ey * 0.35, ex * 0.25, ey * 0.7);
    ctx.fillStyle = P.window;
    for (let i = 0; i < 4; i++) ctx.fillRect(ex * 0.74, -ey * 0.28 + i * ey * 0.16, 2.5, ey * 0.09);
  }

  // greebles: vents, antennas, hatches scattered along the hull
  const nG = kind === 'freighter' ? 18 : 70;
  for (let i = 0; i < nG; i++) {
    const x = (rand() * 2 - 1) * ex * 0.9, y = (rand() * 2 - 1) * ey * 0.85, w = 4 + rand() * 12, h = 3 + rand() * 7;
    ctx.fillStyle = rand() < 0.55 ? 'rgba(0,0,0,.32)' : 'rgba(255,255,255,.12)';
    ctx.fillRect(x, y, w, h);
  }
  // lit windows along both flanks
  ctx.fillStyle = P.window;
  const step = kind === 'freighter' ? 9 : 7;
  for (let x = -ex * 0.85; x < ex * 0.8; x += step) for (const s of [-1, 1]) {
    if (rand() < 0.35) continue;
    ctx.globalAlpha = 0.5 + rand() * 0.5;
    ctx.fillRect(x, s * ey * 0.82 - 1, 3, 2);
  }
  ctx.globalAlpha = 1;
  // stern engine housings
  ctx.fillStyle = '#0a0e14';
  for (const y of kind === 'freighter' ? [0] : [-0.32, 0, 0.32]) ctx.fillRect(-ex * 0.995, y * ey - ey * 0.1, ex * 0.06, ey * 0.2);
}
