// Cockpit HUD: comms, target, ship status, power, radar, and in-world markers.
import type { Game } from '../game/campaign';
import { CONTROL, missionDef } from '../game/campaign';
import { isCapital, targetOf, type Target } from '../sim/targets';
import { cl, dist, lead, TAU } from '../sim/math';
import { BEAM, DODGE, SHIPS } from '../sim/tuning';
import { maxHull } from '../sim/world';
import type { Ship, World } from '../sim/types';
import { AUTO, orderLabel, orderTarget, type Order } from '../input/autopilot';
import { bar, C, panel, txt, wrapText } from './draw';
import { deviceOf, prompt, type Device } from '../ui/prompts';
import { toScreen, type View } from './view';
import { gunSpec, lockTime } from '../sim/step';

const COMMS_SECONDS = 14;
const TOUCH_PAD_H = 150;

function bracket(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, col: string): void {
  const c = Math.max(5, r * 0.4);
  ctx.strokeStyle = col;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.moveTo(x + sx * r, y + sy * (r - c));
    ctx.lineTo(x + sx * r, y + sy * r);
    ctx.lineTo(x + sx * (r - c), y + sy * r);
  }
  ctx.stroke();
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
function drawNav(v: View, g: Game, p: Ship): void {
  const n = g.mission?.nav;
  if (!n) return;
  const ctx = v.ctx, [sx, sy] = toScreen(v, n.x, n.y), m = 46, d = Math.hypot(n.x - p.x, n.y - p.y);
  const dist = d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`;
  if (sx > m && sx < v.W - m && sy > m && sy < v.H - m) {
    const pulse = 0.6 + 0.4 * Math.sin(performance.now() / 260);
    ctx.strokeStyle = `rgba(110,170,255,${0.45 + 0.4 * pulse})`;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.arc(sx, sy, n.r * v.cam.z, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    txt(ctx, `${n.label} · ${dist}`, sx, sy - n.r * v.cam.z - 10, C.control, 13, 'center');
    return;
  }
  const cx = v.W / 2, cy = v.H / 2, a = Math.atan2(sy - cy, sx - cx);
  const r = Math.min((v.W / 2 - m) / Math.abs(Math.cos(a) || 1e-6), (v.H / 2 - m) / Math.abs(Math.sin(a) || 1e-6));
  const ax = cx + Math.cos(a) * r, ay = cy + Math.sin(a) * r;
  ctx.save(); ctx.translate(ax, ay); ctx.rotate(a);
  ctx.fillStyle = C.control;
  ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -10); ctx.lineTo(-8, 10); ctx.fill();
  ctx.restore();
  txt(ctx, `${n.label} · ${dist}`, ax - Math.cos(a) * 34, ay - Math.sin(a) * 24 + 4, C.control, 12, 'center');
}

export function drawMarkers(v: View, g: Game, p: Ship): void {
  drawNav(v, g, p);
  const { ctx, W, H } = v, z = v.cam.z, w = g.world;
  const bp = v.touch ? TOUCH_PAD_H : 0;
  const [px, py] = toScreen(v, p.x, p.y);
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
    bracket(ctx, tx, ty, r, col);
    if (dist(p, t) < 1100) {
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
  } else {
    // edge arrow toward an off-screen target
    const a = Math.atan2(ty - py, tx - px), m = 40;
    const kx = Math.cos(a) > 0 ? (W - m - px) / Math.cos(a) : (m - px) / Math.cos(a);
    const ky = Math.sin(a) > 0 ? (H - bp - m - py) / Math.sin(a) : (m + 60 - py) / Math.sin(a);
    const k = Math.min(Math.abs(kx), Math.abs(ky));
    const qx = cl(px + Math.cos(a) * k, m, W - m), qy = cl(py + Math.sin(a) * k, m, H - bp - m);
    ctx.save();
    ctx.translate(qx, qy);
    ctx.rotate(a);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-6, -8); ctx.lineTo(-6, 8); ctx.fill();
    ctx.restore();
    txt(ctx, `${Math.round(dist(p, t))} m`, qx, qy + 24, col, 13, 'center');
  }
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

export function drawHUD(v: View, g: Game, p: Ship, inputMode: string): void {
  const dev = deviceOf(inputMode, v.touch);
  if (v.touch) { drawCompact(v, g, p, dev); return; }
  // short landscape phones: draw the HUD smaller so it doesn't cover the fight
  const sc = v.H < 520 ? 0.72 : 1;
  v.ctx.save();
  v.ctx.scale(sc, sc);
  drawPanels(v, g, p, inputMode, v.W / sc, v.H / sc, dev);
  v.ctx.restore();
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
    panel(ctx, 16, 16, cw, h);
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
    panel(ctx, tx, ty, tw, h);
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
    panel(ctx, tx, ty, tw, 40);
    txt(ctx, def ? def.title : `Wave ${g.wave}`, tx + 14, ty + 26, C.ink, 15);
    txt(ctx, `${g.score}`, tx + tw - 14, ty + 26, C.ink, 15, 'right');
    ty += 48;
  }
  const t = targetOf(w, p.tgt);
  if (t) drawTargetPanel(ctx, p, t, tx, ty, tw);

  // status, bottom left
  const k = SHIPS[p.kind], bw = narrow ? 64 : 110, sx = 16, sh = 168, sy = H - bp - sh - 16;
  const ex = sx + Math.max(58 + bw + 44, 180), sw = ex - sx + 98;
  panel(ctx, sx, sy, sw, sh);
  bar(ctx, sx + 12, sy + 26, bw, p.hull / k.hull, p.hull < 40 ? C.ho : C.fr, 'Hull', Math.ceil(p.hull));
  bar(ctx, sx + 12, sy + 46, bw, p.shield / k.shield, C.shield, 'Shield', Math.ceil(p.shield));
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

  // warnings
  if (w.shots.some((m) => m.k === 'm' && m.tg === g.pid) && Math.floor(performance.now() / 250) % 2)
    txt(ctx, 'Missile inbound. Flares on X', W / 2, narrow ? H - bp - 200 : 80, C.mg, 16, 'center');
  const beam = beamThreat(g, p);
  if (beam && Math.floor(performance.now() / (beam === 2 ? 120 : 220)) % 2)
    txt(ctx, beam === 2 ? 'BEAM FIRING: GET CLEAR' : 'Beam charging on your line: move!', W / 2, narrow ? H - bp - 226 : 106, '#ff5050', 17, 'center');
  if (g.waveT > 0) txt(ctx, `Next wave in ${Math.ceil(g.waveT)}`, W / 2, H / 2 - 90, C.ink, 16, 'center');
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
    const [x, y] = rp(s.x, s.y), big = isCapital(s), hs = big ? (s.kind === 'freighter' ? 3 : 5) : 2;
    ctx.fillStyle = s.team ? C.ho : s.kind === 'freighter' ? '#ffd27a' : C.fr;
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
 * Phone HUD: thin and out of the way of both thumbs. Comms (2 lines) top left, status strip top centre
 * (under the pause button), radar and a one-line objective top right, a short target card under it.
 */
function drawCompact(v: View, g: Game, p: Ship, dev: Device): void {
  const ctx = v.ctx, w = g.world, W = v.W, H = v.H, k = SHIPS[p.kind];
  const tall = H > W; // portrait: status + objective beside the radar, comms full width under them
  const R = 40, rx = W - 12 - R, ry = 12 + R;
  // layout
  const sw = tall ? Math.min(220, rx - R - 10 - 62) : 190, sx = tall ? 62 : W / 2 - sw / 2, sy = tall ? 10 : 46;
  const ow = tall ? rx - R - 10 - 10 : 170, ox = tall ? 10 : rx - R - 10 - ow, oy = tall ? 66 : 12;
  const cx0 = 10, cw = tall ? W - 20 : Math.min(340, W * 0.36);
  // objective (measured first: in portrait comms go under it)
  const def = missionDef(g), m = g.mission;
  const obj = def && m ? def.objectives.find((o) => o.kind === 'primary' && m.objectives[o.id] !== 'done') ?? def.objectives.find((o) => m.objectives[o.id] === 'open') : undefined;
  const head = obj ? obj.text : def ? def.title : `Wave ${g.wave}`;
  const ol = wrapText(ctx, head, ow - 16, 11).slice(0, 2);
  const oh = 14 + ol.length * 14;
  const cy0 = tall ? Math.max(oy + oh, ry + R) + 8 : 10;
  // comms
  const msgs = g.comms.filter((m) => w.t >= m.t && w.t - m.t < COMMS_SECONDS).slice(-2);
  let commsBottom = cy0;
  if (msgs.length) {
    const lines = msgs.map((m) => ({ m, l: wrapText(ctx, prompt(m.text, dev), cw - 18, 12).slice(0, tall ? 4 : 3) }));
    const h = lines.reduce((a, o) => a + 15 + o.l.length * 15, 0) + 8;
    panel(ctx, cx0, cy0, cw, h);
    commsBottom = cy0 + h;
    let cy = cy0 + 10;
    for (const { m, l } of lines) {
      const col = m.who === CONTROL ? C.control : m.who === 'Warning' ? C.mg : m.who === 'System' ? C.ink2 : C.fr;
      txt(ctx, m.who, cx0 + 9, cy + 6, col, 11);
      cy += 15;
      for (const s of l) { txt(ctx, s, cx0 + 9, cy + 6, C.ink, 12, 'left', 500); cy += 15; }
    }
  }
  // status strip
  panel(ctx, sx, sy, sw, 50);
  const thin = (y: number, f: number, col: string, label: string) => {
    txt(ctx, label, sx + 10, y + 5, C.ink2, 10);
    ctx.fillStyle = 'rgba(216,230,240,.12)'; ctx.fillRect(sx + 50, y, sw - 60, 5);
    ctx.fillStyle = col; ctx.fillRect(sx + 50, y, (sw - 60) * Math.max(0, Math.min(1, f)), 5);
  };
  thin(sy + 10, p.hull / k.hull, p.hull < 40 ? C.ho : C.fr, 'Hull');
  thin(sy + 22, p.shield / k.shield, C.shield, 'Shield');
  const dcd = p.dcd ?? 0, canDodge = dcd <= 0 && p.ab >= DODGE.cost;
  txt(ctx, `M ${p.mis}  F ${p.cms}  ${canDodge ? 'Dodge ✓' : 'Dodge …'}`, sx + 10, sy + 42, C.ink2, 10);
  // radar + objective
  drawRadar(ctx, g, p, rx, ry, R);
  panel(ctx, ox, oy, ow, oh);
  ol.forEach((s, i) => txt(ctx, s, ox + 8, oy + 14 + i * 14, C.ink, 11, 'left', 500));
  // target card
  const t = targetOf(w, p.tgt);
  if (t) {
    const s = t.ship, col = t.team ? C.ho : C.fr, ty = tall ? commsBottom + 8 : ry + R + 8, tw = 150, tx = W - 12 - tw;
    panel(ctx, tx, ty, tw, 40);
    txt(ctx, t.sub ? `${t.sub.name} · ${s.name}` : s.name, tx + 8, ty + 15, col, 11);
    txt(ctx, `${Math.round(dist(p, t))} m`, tx + tw - 8, ty + 15, C.ink2, 10, 'right');
    const f = t.sub ? t.sub.hp / t.sub.max : s.hull / maxHull(s);
    ctx.fillStyle = 'rgba(216,230,240,.12)'; ctx.fillRect(tx + 8, ty + 26, tw - 16, 5);
    ctx.fillStyle = col; ctx.fillRect(tx + 8, ty + 26, (tw - 16) * Math.max(0, f), 5);
  }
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
  if (g.waveT > 0) txt(ctx, `Next wave in ${Math.ceil(g.waveT)}`, W / 2, y + 2 * (size + 8), C.ink, size, 'center');
}

/** Where the convoy is heading, if any ship is on a route. */
export function jumpGate(g: Game): [number, number] | undefined {
  const s = g.world.ships.find((x) => x.route && x.group);
  return s ? s.route![s.route!.length - 1] : undefined;
}

const PART_STATE: Record<string, string> = { turret: 'Turret', engine: 'Engines', beam: 'Beam', shieldgen: 'Shield gen', mast: 'Sensor mast' };

function drawTargetPanel(ctx: CanvasRenderingContext2D, p: Ship, t: Target, tx: number, ty: number, tw: number): void {
  const s = t.ship, k = SHIPS[s.kind], col = t.team ? C.ho : C.fr;
  const parts = !t.sub && s.subs ? s.subs : [];
  const h = t.sub ? 84 : parts.length ? 110 + Math.ceil(parts.length / 2) * 17 : 104;
  panel(ctx, tx, ty, tw, h);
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
    if (gen) txt(ctx, gen.hp > 0 ? 'Shield gen up: hull takes ¼ damage' : 'Shield generator down', tx + 14, ty + 88, gen.hp > 0 ? C.shield : C.ink2, 11, 'left', 500);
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

/** Click-to-command: a ping where you clicked, the order's marker, a line from your ship, and a label. */
export function drawOrder(v: View, w: World, p: Ship, o: Order | undefined, ping?: { x: number; y: number; t: number }): void {
  const { ctx } = v, z = v.cam.z, now = performance.now();
  if (ping && now - ping.t < 600) {
    const u = (now - ping.t) / 600, [x, y] = toScreen(v, ping.x, ping.y);
    ctx.strokeStyle = `rgba(63,224,192,${0.8 * (1 - u)})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 8 + u * 34, 0, TAU); ctx.stroke();
  }
  if (!o) return;
  const t = orderTarget(w, o), enemy = o.k === 'attack';
  const col = enemy ? C.ho : C.fr;
  let wx: number, wy: number, r: number;
  if (t) { wx = t.x; wy = t.y; r = Math.max(14, (t.sub ? t.r : t.r) * z + 8); }
  else if (o.k === 'move' || o.k === 'hold') { wx = o.x; wy = o.y; r = o.k === 'hold' ? AUTO.holdR * z : 16 + Math.sin(now / 180) * 3; }
  else return;
  const [x, y] = toScreen(v, wx, wy), [px, py] = toScreen(v, p.x, p.y);
  ctx.save();
  // a faint dashed line from your ship
  ctx.setLineDash([4, 8]);
  ctx.lineDashOffset = -now / 40;
  ctx.strokeStyle = enemy ? 'rgba(255,90,70,.35)' : 'rgba(63,224,192,.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke();
  ctx.setLineDash(o.k === 'hold' ? [6, 10] : []);
  ctx.strokeStyle = col;
  ctx.globalAlpha = o.k === 'hold' ? 0.4 : 0.85;
  ctx.lineWidth = 2;
  if (o.k === 'move' || o.k === 'hold') {
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 0.85;
    ctx.beginPath(); ctx.moveTo(x - 9, y); ctx.lineTo(x - 3, y); ctx.moveTo(x + 3, y); ctx.lineTo(x + 9, y); ctx.moveTo(x, y - 9); ctx.lineTo(x, y - 3); ctx.moveTo(x, y + 3); ctx.lineTo(x, y + 9); ctx.stroke();
  } else {
    // corner brackets round the target
    const k = r * 0.45;
    ctx.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      ctx.moveTo(x + sx * r, y + sy * (r - k)); ctx.lineTo(x + sx * r, y + sy * r); ctx.lineTo(x + sx * (r - k), y + sy * r);
    }
    ctx.stroke();
  }
  ctx.restore();
  txt(ctx, orderLabel(w, o), px, py + (SHIPS[p.kind].r + 34) * z + 14, enemy ? 'rgba(255,140,120,.9)' : 'rgba(120,240,210,.9)', 12, 'center');
}
