// Capital-ship subsystems, drawn as hardware in the ship's local frame (world units; the caller has
// translated/rotated/scaled the context): armoured turrets with twin barrels, a beam emitter with coil
// bands and a charging lens, a hex-patterned shield dome, an engine nozzle bank. Damage builds up as
// scorching, cracks and flickering embers; a destroyed part is a charred, jagged crater with a broken stub.
// Cosmetic only (randomness here is Math.random / seeded by part id, never the sim's).
import { TAU } from '../sim/math';
import { BEAM } from '../sim/tuning';
import type { Ship, SimEvent, SubKind, Subsystem, World } from '../sim/types';
import { artOf, watchArt } from './art';

/**
 * Draw a generated part sprite centred on the part, `h` tall (world units; its round base is the full
 * height, so h = base diameter). False if the sprite isn't loaded: draw the procedural part instead.
 */
function sprite(ctx: CanvasRenderingContext2D, name: string, h: number): number | false {
  const im = artOf(name);
  if (!im) return false;
  const w = (h * im.width) / im.height;
  ctx.drawImage(im, -w / 2, -h / 2, w, h);
  return w / 2;
}

/** deterministic noise per part, so cracks and craters keep their shape frame to frame */
const hash = (a: number, b: number) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };

/** when each part was last hit (ms, performance.now), for the white hit outline */
const lastHit = new Map<string, number>();
const key = (s: Ship, p: Subsystem) => `${s.id}:${p.id}`;

/** Note which part a hit landed on (nearest part to the impact), for the hit flash. */
export function notePartHits(ev: SimEvent[], w: World): void {
  const now = performance.now();
  for (const e of ev) {
    if (e.t !== 'hit') continue;
    const s = w.ships.find((o) => o.id === e.id);
    if (!s?.subs) continue;
    const c = Math.cos(s.a), n = Math.sin(s.a), dx = e.x - s.x, dy = e.y - s.y;
    const lx = dx * c + dy * n, ly = -dx * n + dy * c;
    for (const p of s.subs) if (Math.hypot(lx - p.ox, ly - p.oy) < p.r * 1.3) { lastHit.set(key(s, p), now); break; }
  }
}

interface Pal { base: string; base2: string; body: string; body2: string; trim: string; dark: string; light: string }
const PAL: Record<'enemy' | 'friend', Pal> = {
  enemy: { base: '#33292c', base2: '#524145', body: '#6e454b', body2: '#a2606a', trim: '#ff7a5c', dark: '#160d0f', light: 'rgba(255,190,170,.35)' },
  friend: { base: '#2a333c', base2: '#45535f', body: '#5b7186', body2: '#8ea8c0', trim: '#7fe0d0', dark: '#0d1318', light: 'rgba(190,230,255,.35)' },
};

function poly(ctx: CanvasRenderingContext2D, pts: [number, number][]): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

/** octagonal armoured mount with bolts */
function mount(ctx: CanvasRenderingContext2D, r: number, P: Pal, lw: number): void {
  const pts: [number, number][] = [];
  for (let i = 0; i < 8; i++) { const a = (i + 0.5) * TAU / 8; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
  const g = ctx.createLinearGradient(-r, -r, r, r);
  g.addColorStop(0, P.base2); g.addColorStop(1, P.base);
  ctx.fillStyle = g; poly(ctx, pts); ctx.fill();
  ctx.strokeStyle = P.dark; ctx.lineWidth = lw * 2; ctx.stroke();
  ctx.strokeStyle = P.light; ctx.lineWidth = lw; 
  ctx.beginPath(); ctx.arc(0, 0, r * 0.78, Math.PI * 1.05, Math.PI * 1.75); ctx.stroke();
  ctx.fillStyle = P.dark;
  for (let i = 0; i < 8; i++) { const a = i * TAU / 8; ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.84, Math.sin(a) * r * 0.84, r * 0.045, 0, TAU); ctx.fill(); }
}

function turret(ctx: CanvasRenderingContext2D, p: Subsystem, la: number, P: Pal, lw: number, beam: boolean, heat: number, enemy: boolean): void {
  const r = p.r;
  // generated sprite: the whole turret turns; the beam's lens still glows at the barrel tip as it charges
  ctx.save(); ctx.rotate(la);
  const tip = sprite(ctx, partSpriteName(p.kind, enemy)!, r * 1.9);
  if (tip !== false) {
    if (beam && heat > 0) {
      ctx.globalCompositeOperation = 'lighter';
      const x = tip * 0.96, lr = r * (0.2 + heat * 0.25), lg = ctx.createRadialGradient(x, 0, 0, x, 0, lr * 3);
      if (enemy) { lg.addColorStop(0, `rgba(255,${180 - heat * 120},${150 - heat * 110},${0.5 + heat * 0.5})`); lg.addColorStop(1, 'rgba(255,40,40,0)'); }
      else { lg.addColorStop(0, `rgba(${200 - heat * 120},255,255,${0.5 + heat * 0.5})`); lg.addColorStop(1, 'rgba(40,220,255,0)'); }
      ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(x, 0, lr * 3, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
    return;
  }
  ctx.restore();
  mount(ctx, r * 0.95, P, lw);
  ctx.save();
  ctx.rotate(la);
  if (beam) {
    // emitter: long housing, coil bands, barrel and a lens that glows as it charges
    const g = ctx.createLinearGradient(0, -r * 0.5, 0, r * 0.5);
    g.addColorStop(0, P.body2); g.addColorStop(0.5, P.body); g.addColorStop(1, P.base);
    ctx.fillStyle = P.dark; ctx.fillRect(r * 0.3, -r * 0.17, r * 1.75, r * 0.34);
    ctx.fillStyle = g; poly(ctx, [[-r * 0.75, -r * 0.48], [r * 0.45, -r * 0.48], [r * 0.7, -r * 0.3], [r * 0.7, r * 0.3], [r * 0.45, r * 0.48], [-r * 0.75, r * 0.48]]); ctx.fill();
    ctx.strokeStyle = P.dark; ctx.lineWidth = lw * 2.4; ctx.stroke();
    ctx.globalAlpha = 0.7; ctx.strokeStyle = P.trim; ctx.lineWidth = lw * 1.1; ctx.stroke(); ctx.globalAlpha = 1;
    ctx.fillStyle = P.base2;
    for (let i = 0; i < 4; i++) ctx.fillRect(r * (0.85 + i * 0.28), -r * 0.24, r * 0.12, r * 0.48);
    ctx.globalCompositeOperation = 'lighter';
    const lr = r * (0.2 + heat * 0.25), lg = ctx.createRadialGradient(r * 2.05, 0, 0, r * 2.05, 0, lr * 3);
    lg.addColorStop(0, `rgba(255,${180 - heat * 120},${150 - heat * 110},${0.5 + heat * 0.5})`); lg.addColorStop(1, 'rgba(255,40,40,0)');
    ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(r * 2.05, 0, lr * 3, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  } else {
    // twin barrels, then a sloped housing over them
    ctx.fillStyle = P.dark;
    for (const y of [-0.2, 0.2]) ctx.fillRect(r * 0.2, y * r - r * 0.08, r * 1.45, r * 0.16);
    ctx.fillStyle = P.base2;
    for (const y of [-0.2, 0.2]) ctx.fillRect(r * 1.5, y * r - r * 0.1, r * 0.2, r * 0.2);
    const g = ctx.createLinearGradient(0, -r * 0.55, 0, r * 0.55);
    g.addColorStop(0, P.body2); g.addColorStop(0.55, P.body); g.addColorStop(1, P.base);
    ctx.fillStyle = g;
    poly(ctx, [[-r * 0.55, -r * 0.5], [r * 0.25, -r * 0.5], [r * 0.6, -r * 0.28], [r * 0.6, r * 0.28], [r * 0.25, r * 0.5], [-r * 0.55, r * 0.5], [-r * 0.7, 0]]);
    ctx.fill(); ctx.strokeStyle = P.dark; ctx.lineWidth = lw * 2.4; ctx.stroke();
    ctx.globalAlpha = 0.7; ctx.strokeStyle = P.trim; ctx.lineWidth = lw * 1.1; ctx.stroke(); ctx.globalAlpha = 1; // team trim
    ctx.fillStyle = P.dark; ctx.beginPath(); ctx.arc(-r * 0.12, 0, r * 0.16, 0, TAU); ctx.fill(); // hatch
    ctx.strokeStyle = P.light; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(-r * 0.45, -r * 0.4); ctx.lineTo(r * 0.2, -r * 0.4); ctx.stroke();
  }
  ctx.restore();
}

function shieldGen(ctx: CanvasRenderingContext2D, p: Subsystem, P: Pal, lw: number, f: number, now: number): void {
  const r = p.r;
  const flicker = f < 0.5 ? 0.55 + 0.45 * Math.sin(now / 37 + p.id) * Math.sin(now / 91) : 1;
  const pulse = 0.5 + 0.5 * Math.sin(now / 420 + p.id);
  if (sprite(ctx, 'part-shieldgen', r * 1.96) !== false) {
    // a damaged dome flickers dark; the field ring breathes either way
    if (flicker < 1) { ctx.fillStyle = `rgba(4,10,20,${(1 - flicker) * 0.8})`; ctx.beginPath(); ctx.arc(0, 0, r * 0.7, 0, TAU); ctx.fill(); }
    ctx.strokeStyle = `rgba(160,230,255,${(0.25 + 0.35 * pulse) * flicker})`; ctx.lineWidth = lw * 2;
    ctx.beginPath(); ctx.arc(0, 0, r * (1.0 + 0.08 * pulse), 0, TAU); ctx.stroke();
    return;
  }
  mount(ctx, r * 0.98, P, lw);
  const g = ctx.createRadialGradient(-r * 0.2, -r * 0.2, r * 0.05, 0, 0, r * 0.75);
  g.addColorStop(0, `rgba(200,245,255,${0.9 * flicker})`); g.addColorStop(0.45, `rgba(80,170,230,${0.85 * flicker})`); g.addColorStop(1, 'rgba(20,50,90,.95)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, TAU); ctx.fill();
  // hex lattice on the dome
  ctx.save(); ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, TAU); ctx.clip();
  ctx.strokeStyle = `rgba(190,240,255,${0.35 * flicker})`; ctx.lineWidth = lw;
  const h = r * 0.2;
  for (let q = -4; q <= 4; q++) for (let w = -4; w <= 4; w++) {
    const cx = (q + (w % 2 ? 0.5 : 0)) * h * 1.732, cy = w * h * 1.5;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + Math.PI / 6; const x = cx + Math.cos(a) * h, y = cy + Math.sin(a) * h; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.closePath(); ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = `rgba(160,230,255,${(0.25 + 0.35 * pulse) * flicker})`; ctx.lineWidth = lw * 2;
  ctx.beginPath(); ctx.arc(0, 0, r * (0.78 + 0.08 * pulse), 0, TAU); ctx.stroke();
}

function engines(ctx: CanvasRenderingContext2D, p: Subsystem, P: Pal, lw: number, enemy: boolean): void {
  const r = p.r;
  if (sprite(ctx, 'part-engines', r * 2.1) !== false) return;
  const g = ctx.createLinearGradient(-r * 0.5, 0, r * 0.5, 0);
  g.addColorStop(0, P.base); g.addColorStop(1, P.base2);
  ctx.fillStyle = g; ctx.fillRect(-r * 0.45, -r * 1.05, r * 0.9, r * 2.1);
  ctx.strokeStyle = P.dark; ctx.lineWidth = lw * 2; ctx.strokeRect(-r * 0.45, -r * 1.05, r * 0.9, r * 2.1);
  for (const y of [-0.66, 0, 0.66]) {
    // nozzle bell opening backwards
    ctx.fillStyle = P.body;
    poly(ctx, [[r * 0.05, y * r - r * 0.2], [-r * 0.55, y * r - r * 0.3], [-r * 0.55, y * r + r * 0.3], [r * 0.05, y * r + r * 0.2]]); ctx.fill();
    ctx.strokeStyle = P.dark; ctx.lineWidth = lw * 1.4; ctx.stroke();
    const ng = ctx.createRadialGradient(-r * 0.55, y * r, 0, -r * 0.55, y * r, r * 0.3);
    ng.addColorStop(0, enemy ? 'rgba(255,200,140,.95)' : 'rgba(200,240,255,.95)'); ng.addColorStop(1, enemy ? 'rgba(255,110,50,0)' : 'rgba(90,200,255,0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = ng; ctx.beginPath(); ctx.arc(-r * 0.55, y * r, r * 0.3, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
}

/** Scorch, cracks and embers that build up as the part loses armour (f = hp fraction). */
function wear(ctx: CanvasRenderingContext2D, p: Subsystem, f: number, lw: number, now: number): void {
  const dmg = 1 - f, r = p.r;
  if (dmg < 0.08) return;
  const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.05);
  sg.addColorStop(0, `rgba(10,6,4,${0.15 + dmg * 0.55})`); sg.addColorStop(1, 'rgba(10,6,4,0)');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(0, 0, r * 1.05, 0, TAU); ctx.fill();
  ctx.strokeStyle = `rgba(12,8,6,${0.5 + dmg * 0.4})`; ctx.lineWidth = lw * 1.3;
  const cracks = Math.ceil(dmg * 6);
  for (let i = 0; i < cracks; i++) {
    let a = hash(p.id, i) * TAU, x = Math.cos(a) * r * 0.15, y = Math.sin(a) * r * 0.15;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let j = 1; j <= 3; j++) { a += (hash(p.id, i * 7 + j) - 0.5) * 1.1; x += Math.cos(a) * r * 0.28; y += Math.sin(a) * r * 0.28; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  if (dmg > 0.45) {
    ctx.globalCompositeOperation = 'lighter';
    const n = Math.ceil((dmg - 0.4) * 8);
    for (let i = 0; i < n; i++) {
      const fl = 0.5 + 0.5 * Math.sin(now / (60 + 40 * hash(p.id, i + 50)) + i * 3);
      const a = hash(p.id, i + 20) * TAU, d = r * (0.2 + 0.6 * hash(p.id, i + 30));
      ctx.fillStyle = `rgba(255,${140 + 60 * fl},60,${0.35 + 0.55 * fl})`;
      ctx.beginPath(); ctx.arc(Math.cos(a) * d, Math.sin(a) * d, r * (0.04 + 0.04 * fl), 0, TAU); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}

/** Sensor mast: a dish on a mount, sweeping round, with a blinking beacon. */
function mast(ctx: CanvasRenderingContext2D, p: Subsystem, P: Pal, lw: number, now: number): void {
  const r = p.r;
  const a = now / 1400 + p.id;
  ctx.save(); ctx.rotate(a);
  const art = sprite(ctx, 'part-mast', r * 1.96) !== false;
  ctx.restore();
  if (!art) mount(ctx, r * 0.98, P, lw);
  ctx.save(); ctx.rotate(a);
  if (art) ctx.globalAlpha = 0; // the sprite has its own dish: skip the drawn one (restore() resets alpha)
  // dish: a shallow bowl and its feed arm
  ctx.fillStyle = P.body; ctx.strokeStyle = P.dark; ctx.lineWidth = lw * 1.5;
  ctx.beginPath(); ctx.ellipse(r * 0.1, 0, r * 0.32, r * 0.8, 0, -Math.PI / 2, Math.PI / 2); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = P.body2;
  ctx.beginPath(); ctx.ellipse(r * 0.1, 0, r * 0.16, r * 0.62, 0, -Math.PI / 2, Math.PI / 2); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = P.trim; ctx.lineWidth = lw * 1.8;
  ctx.beginPath(); ctx.moveTo(r * 0.1, 0); ctx.lineTo(r * 0.78, 0); ctx.stroke();
  ctx.restore();
  const on = Math.sin(now / 160 + p.id) > 0.3;
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = on ? 'rgba(255,90,70,.95)' : 'rgba(255,90,70,.25)';
  ctx.beginPath(); ctx.arc(0, 0, r * 0.14, 0, TAU); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}

/** The sprite a part is drawn with (turret/beam/shield gen/engines/mast), or undefined when it has none. */
export function partSpriteName(kind: SubKind, enemy: boolean): string | undefined {
  return kind === 'turret' ? (enemy ? 'part-turret-enemy' : 'part-turret-friend') : kind === 'beam' ? (enemy ? 'part-beam' : 'part-beam-friend')
    : kind === 'flak' ? 'part-flak'
    : kind === 'shieldgen' ? 'part-shieldgen' : kind === 'engine' ? 'part-engines' : kind === 'mast' ? 'part-mast' : undefined;
}
/** Charred copies of the part sprites (dark, sooty, a little red heat left), made once each. */
const charred = new Map<string, HTMLCanvasElement>();
watchArt((name, freed) => { if (freed) charred.delete(name); });
function charredArt(name: string): HTMLCanvasElement | undefined {
  const hit = charred.get(name);
  if (hit) return hit;
  const im = artOf(name);
  if (!im) return undefined;
  const c = document.createElement('canvas');
  c.width = im.width; c.height = im.height;
  const x = c.getContext('2d')!;
  x.drawImage(im, 0, 0);
  x.globalCompositeOperation = 'source-atop';
  x.fillStyle = 'rgba(18,11,8,.78)';
  x.fillRect(0, 0, c.width, c.height);
  charred.set(name, c);
  return c;
}

/**
 * A destroyed part: its own sprite, charred and knocked askew, in soft soot with dying embers. The hull round it
 * already shows the damaged art through the breach the blast tore (fx blowOut), so no drawn crater or outline
 * (owner: the flat dark hexagons "don't look good").
 */
function wreck(ctx: CanvasRenderingContext2D, p: Subsystem, la: number, lw: number, now: number, enemy: boolean, skipSprite: boolean): void {
  const r = p.r, name = skipSprite ? undefined : partSpriteName(p.kind, enemy), im = name ? charredArt(name) : undefined;
  if (im || skipSprite) {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.5);
    g.addColorStop(0, 'rgba(8,5,4,.75)'); g.addColorStop(0.6, 'rgba(14,9,6,.4)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r * 1.5, 0, TAU); ctx.fill();
    if (im) {
      const h = r * (p.kind === 'engine' ? 2.1 : 1.9), w = (h * im.width) / im.height;
      ctx.save();
      ctx.rotate((p.kind === 'turret' || p.kind === 'beam' || p.kind === 'flak' ? la : 0) + (hash(p.id, 5) - 0.5) * 0.9);
      ctx.translate((hash(p.id, 6) - 0.5) * r * 0.25, (hash(p.id, 7) - 0.5) * r * 0.25);
      ctx.drawImage(im, -w / 2, -h / 2, w * 0.92, h * 0.92);
      ctx.restore();
    }
    embers(ctx, p, r, now);
    return;
  }
  const pts: [number, number][] = [];
  for (let i = 0; i < 11; i++) { const a = i * TAU / 11, d = r * (0.7 + 0.35 * hash(p.id, i + 90)); pts.push([Math.cos(a) * d, Math.sin(a) * d]); }
  const g = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 1.05);
  g.addColorStop(0, '#050303'); g.addColorStop(0.7, '#1a100c'); g.addColorStop(1, 'rgba(60,34,22,.9)');
  ctx.fillStyle = g; poly(ctx, pts); ctx.fill();
  ctx.strokeStyle = 'rgba(30,18,12,.95)'; ctx.lineWidth = lw * 2.4; ctx.stroke();
  // a hot, cooling rim
  ctx.strokeStyle = `rgba(255,120,50,${0.18 + 0.12 * Math.sin(now / 300 + p.id)})`; ctx.lineWidth = lw * 1.2; ctx.stroke();
  if (p.kind === 'turret' || p.kind === 'beam' || p.kind === 'flak') {
    // what's left of a barrel, bent off its line
    ctx.save(); ctx.rotate(la + (hash(p.id, 5) - 0.5) * 1.4);
    ctx.fillStyle = '#241a18'; ctx.fillRect(r * 0.05, -r * 0.08, r * (0.5 + 0.4 * hash(p.id, 6)), r * 0.16);
    ctx.restore();
  }
  embers(ctx, p, r, now);
}

/** A few flickering embers in a wrecked part. */
function embers(ctx: CanvasRenderingContext2D, p: Subsystem, r: number, now: number): void {
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 5; i++) {
    const fl = 0.5 + 0.5 * Math.sin(now / (90 + 60 * hash(p.id, i + 60)) + i * 2);
    const a = hash(p.id, i + 70) * TAU, d = r * 0.5 * hash(p.id, i + 80);
    ctx.fillStyle = `rgba(255,${110 + 70 * fl},40,${0.25 + 0.5 * fl})`;
    ctx.beginPath(); ctx.arc(Math.cos(a) * d, Math.sin(a) * d, r * 0.06, 0, TAU); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
}

/** Draw every part of a capital ship. Context: ship-local frame, scaled by the camera zoom `z`. */
/** `artEngines`: the hull sprite already shows the engine nozzles, so only damage and hits are drawn there. */
export function drawParts(ctx: CanvasRenderingContext2D, s: Ship, enemy: boolean, z: number, artEngines = false): void {
  const P = PAL[enemy ? 'enemy' : 'friend'], lw = 1 / z, now = performance.now();
  for (const p of s.subs ?? []) {
    const la = p.a - s.a, f = Math.max(0, p.hp / p.max);
    ctx.save();
    ctx.translate(p.ox, p.oy);
    if (p.hp <= 0) { wreck(ctx, p, la, lw, now, enemy, p.kind === 'engine' && artEngines); ctx.restore(); continue; }
    if (p.kind === 'turret' || p.kind === 'beam' || p.kind === 'flak') {
      const heat = p.kind === 'beam' ? (p.st === 1 ? 1 - p.stT / BEAM.charge : p.st === 2 ? 1 : 0) : 0;
      turret(ctx, p, la, P, lw, p.kind === 'beam', heat, enemy);
    } else if (p.kind === 'shieldgen') shieldGen(ctx, p, P, lw, f, now);
    else if (p.kind === 'mast') mast(ctx, p, P, lw, now);
    else if (!artEngines) engines(ctx, p, P, lw, enemy);
    wear(ctx, p, f, lw, now);
    // hit: a brief white outline
    const since = now - (lastHit.get(key(s, p)) ?? -1e9);
    if (since < 140) {
      ctx.strokeStyle = `rgba(255,250,235,${0.85 * (1 - since / 140)})`; ctx.lineWidth = lw * 2.5;
      ctx.beginPath(); ctx.arc(0, 0, p.r * 0.98, 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }
}
