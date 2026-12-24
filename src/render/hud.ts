// Cockpit HUD: comms, target, ship status, power, radar, and in-world markers.
import type { Game } from '../game/campaign';
import { missionDef } from '../game/campaign';
import { CONTROL } from '../game/chatter';
import { firstInLine, isCapital, isHauler, targetOf, type Target } from '../sim/targets';
import { cl, dist, lead, TAU } from '../sim/math';
import { type Box, clearSpot, inside, overlaps } from './edge';
import { BEAM, DODGE, SHIPS } from '../sim/tuning';
import { maxHull } from '../sim/world';
import { bayPos } from '../sim/capital';
import type { Ship } from '../sim/types';
import { bar, C, HUD_FONT, panel, txt, wrapText } from './draw';
import { deviceOf, prompt, type Device } from '../ui/prompts';
import { toScreen, type View } from './view';
import { gunSpec, lockTime } from '../sim/step';
import { convoyLead } from '../ai/pilot';

const COMMS_SECONDS = 14;
/** A new target: its bracket closes in from this many times its size over `NEW_TARGET_S` seconds. */
const NEW_TARGET_GROW = 2.6, NEW_TARGET_S = 0.45;
let lastTgt: number | undefined, tgtSince = 0;
const TOUCH_PAD_H = 150;
/** The cards on screen this frame (CSS px), so markers keep clear of them. */
let cards: Box[] = [], cardScale = 1;
const cover = (x: number, y: number, w: number, h: number): void => { cards.push({ x: x * cardScale, y: y * cardScale, w: w * cardScale, h: h * cardScale }); };
/** a HUD card: a panel that markers keep clear of */
function card(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void { panel(ctx, x, y, w, h); cover(x, y, w, h); }

/** The bracket turns this colour and weight when bolts fired now would hit the target. */
const ON_TARGET = { col: '#f4fbff', width: 3 };

/** Bolts fired now along the nose would meet the target (its lead point is on the line of fire, in range; a capital's part: no other part is in the way). */
export function onTarget(p: Ship, t: Target): boolean {
  const G = gunSpec(p), L = lead(p, t, G.speed), dx = L.x - p.x, dy = L.y - p.y;
  const ca = Math.cos(p.a), sa = Math.sin(p.a), along = dx * ca + dy * sa;
  if (t.sub) return firstInLine(t.ship, { x: p.x, y: p.y, vx: p.vx + ca * G.speed, vy: p.vy + sa * G.speed }, G.life)?.id === t.id;
  return along > 0 && along < G.speed * G.life && Math.abs(dy * ca - dx * sa) < t.r + 4;
}

function bracket(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, col: string, width = 1.5): void {
  const c = Math.max(5, r * 0.4);
  ctx.strokeStyle = col;
  ctx.lineWidth = width;
  ctx.beginPath();
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.moveTo(x + sx * r, y + sy * (r - c));
    ctx.lineTo(x + sx * r, y + sy * r);
    ctx.lineTo(x + sx * (r - c), y + sy * r);
  }
  ctx.stroke();
}

/** An arrowhead pointing along `a`: long, with a notched tail, so its direction reads at a glance. */
function arrow(ctx: CanvasRenderingContext2D, x: number, y: number, a: number, col: string, k: number): void {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(a); ctx.scale(k, k);
  ctx.fillStyle = col;
  ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-11, -8); ctx.lineTo(-6, 0); ctx.lineTo(-11, 8); ctx.fill();
  ctx.restore();
}

/** Bracket radius around a target, in world units. */
function markerR(t: Target): number {
  if (t.sub) return t.sub.r + 8;
  if (isCapital(t.ship)) return SHIPS[t.ship.kind].wid! / 2 + 24;
  return SHIPS[t.ship.kind].r * 1.35 + 10;
}

/** Name for the target panel and off-screen arrow. */
export const targetName = (t: Target): string => (t.sub ? `${t.ship.name}: ${t.sub.name}` : t.ship.name);

/** The mission's nav point: a pulsing ring in space, or an arrow at the screen edge with its distance. */
/** Co-op: where to go now. Towing a pod: the carrier's runway. A wingmate in a pod: go get them. In one: your rescuer. */
function coopNav(g: Game, p: Ship): { x: number; y: number; r: number; label: string } | undefined {
  if (!g.players) return undefined;
  const w = g.world;
  if (p.kind === 'pod') {
    const tug = p.tow !== undefined ? w.ships.find((s) => s.id === p.tow) : undefined;
    if (tug) return undefined;
    const mate = g.players.map((pl) => w.ships.find((s) => s.id === pl.id)).find((s) => s && s.id !== p.id && s.kind !== 'pod');
    return mate ? { x: mate.x, y: mate.y, r: 40, label: `${mate.name} (your ride)` } : undefined;
  }
  const towing = w.ships.find((s) => s.kind === 'pod' && s.tow === p.id);
  const c = w.ships.find((s) => s.kind === 'carrier' && s.team === p.team);
  if (towing && c) { const [x, y] = bayPos(c); return { x, y, r: 70, label: `Land on ${c.name}` }; }
  const pod = w.ships.find((s) => s.kind === 'pod' && s.team === p.team && s.tow === undefined);
  return pod ? { x: pod.x, y: pod.y, r: 40, label: `Scoop up ${pod.name}` } : undefined;
}

function drawNav(v: View, g: Game, p: Ship): void {
  // co-op rescues (towing, a pod to pick up) come before the mission's own nav point
  const n = coopNav(g, p) ?? g.mission?.nav;
  if (!n) return;
  const ctx = v.ctx, [sx, sy] = toScreen(v, n.x, n.y), m = 46, d = Math.hypot(n.x - p.x, n.y - p.y);
  const dist = d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`;
  const onScreen = sx > m && sx < v.W - m && sy > m && sy < v.H - m, label = `${n.label} · ${dist}`;
  if (onScreen) {
    const pulse = 0.6 + 0.4 * Math.sin(performance.now() / 260), R = n.r * v.cam.z;
    ctx.strokeStyle = `rgba(110,170,255,${0.45 + 0.4 * pulse})`;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.arc(sx, sy, R, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    if (!cards.some((c) => inside(sx, sy, c))) {
      // the label goes above the ring, or below it if a card is there
      const up = !cards.some((c) => overlaps({ x: sx - 70, y: sy - R - 24, w: 140, h: 18 }, c));
      txt(ctx, label, sx, up ? sy - R - 10 : sy + R + 20, C.control, 13, 'center');
      return;
    }
  }
  // off screen, or behind a card: an arrow toward it
  const cx = v.W / 2, cy = v.H / 2, a = Math.atan2(sy - cy, sx - cx), c = Math.cos(a), k = Math.sin(a);
  const rim = Math.min((v.W / 2 - m) / Math.abs(c || 1e-6), (v.H / 2 - m) / Math.abs(k || 1e-6));
  ctx.font = `600 12px ${HUD_FONT}`;
  const lw = ctx.measureText(label).width / 2 + 2;
  // the label sits behind the arrow, clear of it
  const labelAt = (x: number, y: number): [number, number] => [x - c * (lw + 20), y - k * 24];
  const [ax, ay] = clearSpot(cx, cy, a, onScreen ? Math.min(rim, Math.hypot(sx - cx, sy - cy)) : rim, cards, (x, y) => {
    const [lx, ly] = labelAt(x, y), x0 = Math.min(x - 16, lx - lw), y0 = Math.min(y - 16, ly - 9);
    return { x: x0, y: y0, w: Math.max(x + 16, lx + lw) - x0, h: Math.max(y + 16, ly + 8) - y0 };
  });
  arrow(ctx, ax, ay, a, C.control, 1.15);
  const [lx, ly] = labelAt(ax, ay);
  txt(ctx, label, lx, ly + 4, C.control, 12, 'center');
}

/** "Wave 3", or "Launch" during the calm opening (skirmish and co-op; the countdown is by the ship). */
const waveLabel = (g: Game): string => g.wave ? `Wave ${g.wave}` : 'Launch';

/** Markers in space round the fight (under the HUD): the gun reticle, the target's bracket, lead and lock. */
export function drawMarkers(v: View, g: Game, p: Ship, dev: Device): void {
  const { ctx, W, H } = v, z = v.cam.z, w = g.world;
  // gun reticle ahead of the nose
  const [rx, ry] = toScreen(v, p.x + Math.cos(p.a) * 260, p.y + Math.sin(p.a) * 260);
  ctx.strokeStyle = 'rgba(216,230,240,.45)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(rx + a * 2, ry + b * 2); ctx.lineTo(rx + a * 7, ry + b * 7); }
  ctx.stroke();

  const t = targetOf(w, p.tgt);
  if (!t) return;
  const [tx, ty] = toScreen(v, t.x, t.y), r = markerR(t) * z + 4, col = t.team ? C.ho : C.fr;
  if (tx > -r && tx < W + r && ty > -r && ty < H + r) {
    // a new target: the bracket snaps in from wide so you see it change
    const now = performance.now() / 1000;
    if (p.tgt !== lastTgt) { lastTgt = p.tgt; tgtSince = now; }
    const k = Math.min(1, (now - tgtSince) / NEW_TARGET_S);
    if (k < 1) { ctx.globalAlpha = 1 - k; bracket(ctx, tx, ty, r * (1 + (NEW_TARGET_GROW - 1) * (1 - k) ** 2), col); ctx.globalAlpha = 1; }
    const hit = t.team !== p.team && onTarget(p, t);
    bracket(ctx, tx, ty, r, hit ? ON_TARGET.col : col, hit ? ON_TARGET.width : 1.5);
    // lead marker (not with touch controls: their aim help leads for you and the marker was clutter)
    if (dev !== 'touch' && dist(p, t) < 1100) {
      const L = lead(p, t, gunSpec(p).speed), [lx, ly] = toScreen(v, L.x, L.y);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(lx, ly, 6, 0, TAU); ctx.stroke();
      ctx.setLineDash([2, 4]);
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(lx, ly); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (p.lock > 0) {
      ctx.strokeStyle = C.mg;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(tx, ty, r + 8, -Math.PI / 2, -Math.PI / 2 + (TAU * p.lock) / lockTime(p)); ctx.stroke();
      if (p.lock >= lockTime(p)) txt(ctx, 'Locked', tx, ty + r + 24, C.mg, 13, 'center');
    }
  }
}

/** Arrow at the screen edge toward an off-screen target. */
function drawTargetArrow(v: View, g: Game, p: Ship): void {
  const { ctx, W, H } = v, t = targetOf(g.world, p.tgt);
  if (!t) return;
  const [tx, ty] = toScreen(v, t.x, t.y), r = markerR(t) * v.cam.z + 4;
  if (tx > -r && tx < W + r && ty > -r && ty < H + r) return;
  const [px, py] = toScreen(v, p.x, p.y), col = t.team ? C.ho : C.fr, bp = v.touch && H > W ? TOUCH_PAD_H : 0; // (held sideways the buttons only take the corners: coverPad)
  const a = Math.atan2(ty - py, tx - px), m = 40;
  const kx = Math.cos(a) > 0 ? (W - m - px) / Math.cos(a) : (m - px) / Math.cos(a);
  const ky = Math.sin(a) > 0 ? (H - bp - m - py) / Math.sin(a) : (m + 60 - py) / Math.sin(a);
  const [x, y] = clearSpot(px, py, a, Math.min(Math.abs(kx), Math.abs(ky)), cards, (x, y) => ({ x: x - 26, y: y - 12, w: 52, h: 40 }));
  const qx = cl(x, m, W - m), qy = cl(y, m, H - bp - m);
  arrow(ctx, qx, qy, a, col, 1);
  txt(ctx, `${Math.round(dist(p, t))} m`, qx, qy + 24, col, 13, 'center');
}

/** Is the player in the path of a hostile beam that is charging or firing? */
export function beamThreat(g: Game, p: Ship): 0 | 1 | 2 {
  let worst: 0 | 1 | 2 = 0;
  for (const s of g.world.ships) {
    if (s.team === p.team) continue;
    for (const b of s.subs ?? []) {
      if (b.kind !== 'beam' || b.hp <= 0 || b.st === 0) continue;
      const c = Math.cos(s.a), n = Math.sin(s.a), bx = s.x + c * b.ox - n * b.oy, by = s.y + n * b.ox + c * b.oy;
      const dx = p.x - bx, dy = p.y - by, ca = Math.cos(b.a), sa = Math.sin(b.a), along = dx * ca + dy * sa;
      if (along < 0 || along > BEAM.range) continue;
      if (Math.abs(-dx * sa + dy * ca) < 160) worst = Math.max(worst, b.st) as 0 | 1 | 2;
    }
  }
  return worst;
}

let pad: Box | undefined, padFor = '';
/** The phone's buttons, bottom right, are a card too: arrows stay clear of them. Measured again when the screen changes. */
function coverPad(v: View): void {
  const key = `${v.W}x${v.H}`;
  if (padFor !== key) {
    const b = document.querySelector('#pad .acts')?.getBoundingClientRect();
    if (!b?.width) return; // not showing yet
    pad = { x: b.x, y: b.y, w: b.width, h: b.height };
    padFor = key;
  }
  if (pad) cards.push(pad);
}

export function drawHUD(v: View, g: Game, p: Ship, inputMode: string): void {
  const dev = deviceOf(inputMode, v.touch);
  cards = [];
  cardScale = 1;
  drawAlert(v, g);
  if (v.touch) { drawCompact(v, g, p, dev); coverPad(v); drawTargetArrow(v, g, p); drawNav(v, g, p); return; }
  // short landscape phones: draw the HUD smaller so it doesn't cover the fight
  const sc = v.H < 520 ? 0.72 : 1;
  cardScale = sc;
  v.ctx.save();
  v.ctx.scale(sc, sc);
  drawPanels(v, g, p, inputMode, v.W / sc, v.H / sc, dev);
  v.ctx.restore();
  // last, on top of the cards (and clear of them): where to go must never be hidden
  drawTargetArrow(v, g, p);
  drawNav(v, g, p);
}

function drawPanels(v: View, g: Game, p: Ship, inputMode: string, W: number, H: number, dev: Device): void {
  const ctx = v.ctx, w = g.world, narrow = W < 700, bp = v.touch ? TOUCH_PAD_H : 0;

  // comms, top left
  const cw = narrow ? W - 32 : Math.min(440, W * 0.4);
  const msgs = g.comms.filter((m) => w.t >= m.t && w.t - m.t < COMMS_SECONDS).slice(narrow ? -3 : -5);
  let commsBottom = 16;
  if (msgs.length) {
    const lines = msgs.map((m) => ({ m, l: wrapText(ctx, prompt(m.text, dev), cw - 24, 14) }));
    const h = lines.reduce((a, o) => a + 20 + o.l.length * 19, 0) + 10;
    card(ctx, 16, 16, cw, h);
    let cy = 30;
    for (const { m, l } of lines) {
      const col = m.who === CONTROL ? C.control : m.who === 'Warning' ? C.mg : m.who === 'System' ? C.ink2 : C.fr;
      txt(ctx, m.who, 28, cy + 8, col, 13);
      cy += 20;
      for (const s of l) { txt(ctx, s, 28, cy + 8, C.ink, 14, 'left', 500); cy += 19; }
    }
    commsBottom = 16 + h;
  }

  // wave, score and target, top right
  const tw = 210, tx = W - 16 - tw;
  let ty = narrow ? commsBottom + 10 : 16;
  const def = missionDef(g), m = g.mission;
  if (def && m && !narrow) {
    const lines = def.objectives.map((o) => ({ o, l: wrapText(ctx, o.text, tw - 40, 13) }));
    const h = 40 + lines.reduce((a, x) => a + x.l.length * 17 + 4, 0);
    card(ctx, tx, ty, tw, h);
    txt(ctx, def.title, tx + 14, ty + 24, C.ink, 15);
    txt(ctx, `${g.score}`, tx + tw - 14, ty + 24, C.ink, 15, 'right');
    let oy = ty + 46;
    for (const { o, l } of lines) {
      const st = m.objectives[o.id], col = st === 'done' ? C.fr : st === 'failed' ? C.ho : o.kind === 'primary' ? C.ink : C.ink2;
      txt(ctx, st === 'done' ? '✓' : st === 'failed' ? '✕' : o.kind === 'primary' ? '●' : '○', tx + 14, oy, col, 13);
      for (const s of l) { txt(ctx, s, tx + 30, oy, col, 13, 'left', 500); oy += 17; }
      oy += 4;
    }
    ty += h + 8;
  } else {
    card(ctx, tx, ty, tw, 40);
    txt(ctx, def ? def.title : waveLabel(g), tx + 14, ty + 26, C.ink, 15);
    txt(ctx, `${g.score}`, tx + tw - 14, ty + 26, C.ink, 15, 'right');
    ty += 48;
  }
  const t = targetOf(w, p.tgt);
  if (t) drawTargetPanel(ctx, p, t, tx, ty, tw);

  // status, bottom left
  const k = SHIPS[p.kind], bw = narrow ? 64 : 110, sx = 16, sh = 168, sy = H - bp - sh - 16;
  const ex = sx + Math.max(58 + bw + 44, 180), sw = ex - sx + 98;
  card(ctx, sx, sy, sw, sh);
  bar(ctx, sx + 12, sy + 26, bw, p.hull / k.hull, p.hull < 40 ? C.ho : C.fr, 'Hull', Math.ceil(p.hull));
  bar(ctx, sx + 12, sy + 46, bw, k.shield ? p.shield / k.shield : 0, C.shield, 'Shield', Math.ceil(p.shield));
  bar(ctx, sx + 12, sy + 66, bw, p.wep / 100, C.wep, 'Guns', Math.round(p.wep));
  bar(ctx, sx + 12, sy + 86, bw, p.ab / 100, C.eng, 'Burner', Math.round(p.ab));
  txt(ctx, `Missiles ${p.mis}   Flares ${p.cms}`, sx + 12, sy + 112, C.ink, 13);
  const dcd = p.dcd ?? 0, canDodge = dcd <= 0 && p.ab >= DODGE.cost;
  txt(ctx, canDodge ? 'Dodge ready' : dcd > 0 ? `Dodge ${dcd.toFixed(1)}` : 'Dodge: low fuel', sx + 100, sy + 132, canDodge ? C.ink : C.ink2, 13);
  txt(ctx, `${Math.round(Math.hypot(p.vx, p.vy))} m/s`, sx + 12, sy + 152, C.ink2, 13);
  txt(ctx, inputMode, sx + 90, sy + 152, C.ink2, 13);
  (['Shd', 'Wpn', 'Eng'] as const).forEach((label, i) => {
    const x = ex + i * 32;
    for (let j = 0; j < 12; j++) {
      ctx.fillStyle = j < p.ets[i] ? [C.shield, C.wep, C.eng][i] : 'rgba(216,230,240,.1)';
      ctx.fillRect(x, sy + 122 - j * 9, 16, 6);
    }
    txt(ctx, label, x + 8, sy + 146, C.ink2, 13, 'center');
  });

  // radar, bottom right
  const R = narrow ? 52 : 78;
  drawRadar(ctx, g, p, W - 16 - R, H - bp - 16 - R, R);
  cover(W - 16 - 2 * R, H - bp - 16 - 2 * R, 2 * R, 2 * R);

  // warnings
  if (w.shots.some((m) => m.k === 'm' && m.tg === g.pid) && Math.floor(performance.now() / 250) % 2)
    txt(ctx, 'Missile inbound. Flares on X', W / 2, narrow ? H - bp - 200 : 80, C.mg, 16, 'center');
  const beam = beamThreat(g, p);
  if (beam && Math.floor(performance.now() / (beam === 2 ? 120 : 220)) % 2)
    txt(ctx, beam === 2 ? 'BEAM FIRING: GET CLEAR' : 'Beam charging on your line: move!', W / 2, narrow ? H - bp - 226 : 106, '#ff5050', 17, 'center');
  if (g.waveT > 0) txt(ctx, `${g.wave ? 'Next' : 'First'} wave in ${Math.ceil(g.waveT)}`, W / 2, H / 2 - 90, C.ink, 16, 'center');
}

function drawRadar(ctx: CanvasRenderingContext2D, g: Game, p: Ship, rx: number, ry: number, R: number): void {
  const RANGE = g.mode === 'mission' ? 4500 : 3000, w = g.world;
  ctx.fillStyle = 'rgba(6,10,20,.62)';
  ctx.strokeStyle = 'rgba(130,170,210,.25)';
  ctx.beginPath(); ctx.arc(rx, ry, R, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(rx, ry, R / 2, 0, TAU); ctx.stroke();
  const rp = (x: number, y: number): [number, number] => {
    let dx = ((x - p.x) / RANGE) * R, dy = ((y - p.y) / RANGE) * R;
    const d = Math.hypot(dx, dy);
    if (d > R - 3) { dx *= (R - 3) / d; dy *= (R - 3) / d; }
    return [rx + dx, ry + dy];
  };
  const P = w.planet, [plx, ply] = rp(P.x, P.y);
  ctx.fillStyle = 'rgba(100,120,220,.45)';
  ctx.beginPath(); ctx.arc(plx, ply, Math.max(3, (P.r / RANGE) * R), 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(150,140,130,.5)';
  for (const rk of w.rocks ?? []) {
    if (Math.hypot(rk.x - p.x, rk.y - p.y) > RANGE) continue;
    const [ax, ay] = rp(rk.x, rk.y);
    ctx.beginPath(); ctx.arc(ax, ay, Math.max(1.2, (rk.r / RANGE) * R), 0, TAU); ctx.fill();
  }
  const gate = jumpGate(g);
  if (gate) {
    const [gx, gy] = rp(gate[0], gate[1]);
    ctx.strokeStyle = C.control;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(gx, gy, 4, 0, TAU); ctx.stroke();
  }
  for (const s of w.ships) {
    if (s.id === g.pid) continue;
    const [x, y] = rp(s.x, s.y), big = isCapital(s), hs = big ? (isHauler(s) ? 3 : 5) : 2;
    ctx.fillStyle = s.team ? C.ho : isHauler(s) ? '#ffd27a' : C.fr;
    ctx.fillRect(x - hs, y - hs * (big ? 0.6 : 1), hs * 2, hs * 2 * (big ? 0.6 : 1));
    if (s.id === p.tgt || s.subs?.some((x) => x.id === p.tgt)) { ctx.strokeStyle = C.ink; ctx.strokeRect(x - hs - 2, y - hs - 2, hs * 2 + 4, hs * 2 + 4); }
  }
  for (const m of w.shots) if (m.k === 'm') { const [x, y] = rp(m.x, m.y); ctx.fillStyle = C.mg; ctx.fillRect(x - 1, y - 1, 2, 2); }
  ctx.save();
  ctx.translate(rx, ry);
  ctx.rotate(p.a);
  ctx.fillStyle = C.ink;
  ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, -4); ctx.lineTo(-4, 4); ctx.fill();
  ctx.restore();

}

/**
 * Phone HUD (owner: "cleaner on mobile, more visible play area"): no boxes, small and in the corners.
 * Top left: the newest comms line on a faint scrim. Top centre: hull and shield as two thin bars under
 * the pause button. Top right: a small radar, the objective in one line under it, then the target.
 * Missile / flare counts and dodge readiness live on their buttons (main.ts contextButtons).
 */
function drawCompact(v: View, g: Game, p: Ship, dev: Device): void {
  const ctx = v.ctx, w = g.world, W = v.W, H = v.H, k = SHIPS[p.kind];
  const R = 32, rx = W - 12 - R, ry = 10 + R;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.9)';
  ctx.shadowBlur = 4;
  // comms: the newest line only, fading out
  const m = g.comms.filter((m) => w.t >= m.t && w.t - m.t < COMMS_SECONDS).at(-1);
  if (m) {
    const cw = Math.min(300, W * 0.34), l = wrapText(ctx, prompt(m.text, dev), cw - 16, 12).slice(0, 3);
    const h = 26 + l.length * 15, fade = Math.min(1, (COMMS_SECONDS - (w.t - m.t)) / 1.5);
    ctx.globalAlpha = fade;
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(4,8,16,.42)';
    ctx.beginPath(); ctx.roundRect(8, 8, cw, h, 8); ctx.fill();
    cover(8, 8, cw, h);
    ctx.shadowBlur = 4;
    const col = m.who === CONTROL ? C.control : m.who === 'Warning' ? C.mg : m.who === 'System' ? C.ink2 : C.fr;
    txt(ctx, m.who, 16, 22, col, 10);
    l.forEach((s, i) => txt(ctx, s, 16, 38 + i * 15, C.ink, 12, 'left', 500));
    ctx.globalAlpha = 1;
  }
  // hull and shield: a letter on the left, the bar, the percent on the right (hull turns red when low);
  // missiles and flares left under them
  const bw = 120, bx = W / 2 - bw / 2, by = 44;
  const bar = (y: number, letter: string, f: number, col: string) => {
    const c = Math.max(0, Math.min(1, f));
    txt(ctx, letter, bx - 7, y + 5, col, 12, 'right');
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(216,230,240,.16)'; ctx.fillRect(bx, y, bw, 6);
    ctx.fillStyle = col; ctx.fillRect(bx, y, bw * c, 6);
    ctx.shadowBlur = 4;
    txt(ctx, `${Math.round(c * 100)}%`, bx + bw + 7, y + 5, col, 11, 'left');
  };
  const low = p.hull / k.hull < 0.35;
  bar(by, 'H', p.hull / k.hull, low ? C.ho : C.fr);
  bar(by + 13, 'S', k.shield ? p.shield / k.shield : 0, C.shield);
  txt(ctx, `Missiles ${p.mis}   Flares ${p.cms}`, W / 2, by + 34, p.mis ? '#ffc27a' : C.ho, 11, 'center', 600);
  // radar, objective under it, then the target
  ctx.shadowBlur = 0;
  drawRadar(ctx, g, p, rx, ry, R);
  ctx.shadowBlur = 4;
  const def = missionDef(g), ms = g.mission;
  const obj = def && ms ? def.objectives.find((o) => o.kind === 'primary' && ms.objectives[o.id] !== 'done') ?? def.objectives.find((o) => ms.objectives[o.id] === 'open') : undefined;
  const head = obj ? obj.text : def ? def.title : waveLabel(g);
  let y = ry + R + 16;
  for (const s of wrapText(ctx, head, 170, 11).slice(0, 2)) { txt(ctx, s, W - 12, y, C.ink2, 11, 'right', 500); y += 14; }
  cover(W - 182, 0, 182, y - 6); // radar and objective
  const t = targetOf(w, p.tgt);
  if (t) {
    const s = t.ship, col = t.team ? C.ho : C.fr, tw = 130, tx = W - 12 - tw, ty = y + 6;
    cover(tx, y - 6, tw + 12, 34);
    txt(ctx, t.sub ? `${t.sub.name} · ${s.name}` : s.name, W - 12, ty, col, 11, 'right');
    txt(ctx, `${Math.round(dist(p, t))} m`, tx, ty + 14, C.ink2, 10);
    const f = t.sub ? t.sub.hp / t.sub.max : s.hull / maxHull(s);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(216,230,240,.14)'; ctx.fillRect(tx + 44, ty + 9, tw - 44, 3);
    ctx.fillStyle = col; ctx.fillRect(tx + 44, ty + 9, (tw - 44) * Math.max(0, f), 3);
  }
  ctx.restore();
  drawGuides(v, g, p);
  drawWarnings(ctx, g, p, W, H * 0.3, 14);
}

/** Arrows at the screen edge to the convoy, the jump gate and the carrier, when they're off screen. */
function drawGuides(v: View, g: Game, p: Ship): void {
  const w = g.world, guides: [number, number, string, string][] = [];
  const convoy = w.ships.filter((s) => s.group === 'convoy' && !s.dead);
  if (convoy.length) guides.push([convoy.reduce((a, s) => a + s.x, 0) / convoy.length, convoy.reduce((a, s) => a + s.y, 0) / convoy.length, '#ffd27a', 'Convoy']);
  const gate = jumpGate(g);
  if (gate) guides.push([gate[0], gate[1], C.control, 'Gate']);
  const home = w.ships.find((s) => s.kind === 'carrier' && s.team === p.team && !s.dead);
  if (home && p.hull < SHIPS[p.kind].hull * 0.5) guides.push([home.x, home.y, C.fr, 'Repair']);
  const ctx = v.ctx, m = 44, cx = v.W / 2, cy = v.H / 2;
  for (const [x, y, col, label] of guides) {
    const [sx, sy] = toScreen(v, x, y);
    if (sx > m && sx < v.W - m && sy > m && sy < v.H - m) continue;
    const a = Math.atan2(sy - cy, sx - cx), kx = (v.W / 2 - m) / Math.abs(Math.cos(a) || 1e-6), ky = (v.H / 2 - m) / Math.abs(Math.sin(a) || 1e-6);
    const r = Math.min(kx, ky), ax = cx + Math.cos(a) * r, ay = cy + Math.sin(a) * r;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(a);
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.85;
    ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-6, -7); ctx.lineTo(-6, 7); ctx.fill();
    ctx.restore();
    const d = Math.hypot(x - p.x, y - p.y);
    txt(ctx, `${label} ${d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m'}`, ax - Math.cos(a) * 22, ay - Math.sin(a) * 18 + 4, col, 11, 'center');
  }
}

function drawWarnings(ctx: CanvasRenderingContext2D, g: Game, p: Ship, W: number, y: number, size: number): void {
  const w = g.world;
  if (w.shots.some((m) => m.k === 'm' && m.tg === g.pid) && Math.floor(performance.now() / 250) % 2)
    txt(ctx, 'Missile inbound: flare!', W / 2, y, C.mg, size, 'center');
  const beam = beamThreat(g, p);
  if (beam && Math.floor(performance.now() / (beam === 2 ? 120 : 220)) % 2)
    txt(ctx, beam === 2 ? 'BEAM FIRING: GET CLEAR' : 'Beam charging on your line: move!', W / 2, y + size + 8, '#ff5050', size + 1, 'center');
  if (g.waveT > 0) txt(ctx, `${g.wave ? 'Next' : 'First'} wave in ${Math.ceil(g.waveT)}`, W / 2, y + 2 * (size + 8), C.ink, size, 'center');
}

/**
 * A mission alert (Action alert): big blinking red text near the top, with how many of the group there are and how
 * far the nearest is from the convoy, so you can watch them close in.
 */
function drawAlert(v: View, g: Game): void {
  const a = g.mission?.alert;
  if (!a) return;
  const w = g.world, ctx = v.ctx, ships = a.group ? w.ships.filter((s) => s.group === a.group && !s.dead) : [];
  const from = a.from ? convoyLead(w, a.from) : undefined;
  let d = Infinity;
  if (from) for (const s of ships) d = Math.min(d, Math.hypot(s.x - from.x, s.y - from.y));
  const blink = 0.6 + 0.4 * Math.sin(performance.now() / 150), y = v.touch ? 58 : 84, size = v.touch ? 17 : 22;
  txt(ctx, a.text.toUpperCase(), v.W / 2, y, `rgba(255,86,70,${blink})`, size, 'center');
  if (ships.length) txt(ctx, `${ships.length} contacts${d < Infinity ? ` · ${(d / 1000).toFixed(1)} km` : ''}`, v.W / 2, y + size + 6, '#ffb0a0', size - 5, 'center');
}

/** Where the convoy is heading, if any ship is on a route. */
export function jumpGate(g: Game): [number, number] | undefined {
  // a convoy in V formation goes to a rendezvous, not a gate
  const s = g.world.ships.find((x) => x.route && x.group && !x.vee);
  return s ? s.route![s.route!.length - 1] : undefined;
}

const PART_STATE: Record<string, string> = { turret: 'Turret', engine: 'Engines', beam: 'Beam', shieldgen: 'Shield gen', mast: 'Sensor mast', flak: 'Flak' };

function drawTargetPanel(ctx: CanvasRenderingContext2D, p: Ship, t: Target, tx: number, ty: number, tw: number): void {
  const s = t.ship, k = SHIPS[s.kind], col = t.team ? C.ho : C.fr;
  const parts = !t.sub && s.subs ? s.subs : [];
  const h = t.sub ? 84 : parts.length ? 110 + Math.ceil(parts.length / 2) * 17 : 104;
  card(ctx, tx, ty, tw, h);
  txt(ctx, t.sub ? t.sub.name : s.name, tx + 14, ty + 24, col, 15);
  txt(ctx, t.sub ? `on ${s.name}` : s.ace ? `Ace · ${k.cls}` : k.cls, tx + 14, ty + 42, s.ace && !t.sub ? '#ffcf5a' : C.ink2, 13, 'left', 500);
  txt(ctx, `${Math.round(dist(p, t))} m`, tx + tw - 14, ty + 24, C.ink, 13, 'right');
  if (t.sub) {
    const b = t.sub;
    bar(ctx, tx + 14, ty + 66, 90, b.hp / b.max, col, 'Armor', Math.ceil(b.hp));
    if (b.kind === 'beam' && b.st) txt(ctx, b.st === 1 ? 'Charging' : 'Firing', tx + tw - 14, ty + 42, '#ff5050', 13, 'right');
    return;
  }
  bar(ctx, tx + 14, ty + 66, 90, s.hull / maxHull(s), col, 'Hull', Math.ceil(s.hull));
  if (parts.length) {
    const gen = parts.find((x) => x.kind === 'shieldgen');
    if (gen && (gen.hp > 0 || s.shield > 0)) bar(ctx, tx + 14, ty + 88, 90, k.shield ? s.shield / k.shield : 0, C.shield, gen.hp > 0 ? 'Shield' : 'Failing', Math.ceil(s.shield));
    else if (gen) txt(ctx, 'Shield generator down', tx + 14, ty + 88, C.ink2, 11, 'left', 500);
    parts.forEach((x, i) => {
      const px = tx + 14 + (i % 2) * 96, py = ty + 110 + Math.floor(i / 2) * 17, alive = x.hp > 0;
      ctx.fillStyle = alive ? col : 'rgba(216,230,240,.2)';
      ctx.fillRect(px, py - 8, 6, 6);
      txt(ctx, x.kind === 'turret' ? x.name : PART_STATE[x.kind], px + 11, py, alive ? C.ink : C.ink2, 12, 'left', 500);
    });
  } else bar(ctx, tx + 14, ty + 88, 90, k.shield ? s.shield / k.shield : 0, C.shield, 'Shield', Math.ceil(s.shield));
}

export function drawCrosshair(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.strokeStyle = C.fr;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, 9, 0, TAU);
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + a * 13, y + b * 13); ctx.lineTo(x + a * 19, y + b * 19); }
  ctx.stroke();
  ctx.fillStyle = C.fr;
  ctx.fillRect(x - 1, y - 1, 2, 2);
}
