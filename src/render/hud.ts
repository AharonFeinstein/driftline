// Cockpit HUD: comms, target, ship status, power, radar, and in-world markers.
import type { Game } from '../game/campaign';
import { CONTROL } from '../game/campaign';
import { cl, dist, lead, TAU } from '../sim/math';
import { DODGE, GUN, MISSILE, SHIPS } from '../sim/tuning';
import type { Ship } from '../sim/types';
import { byId } from '../sim/world';
import { bar, C, panel, txt, wrapText } from './draw';
import { toScreen, type View } from './view';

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

export function drawMarkers(v: View, g: Game, p: Ship): void {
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

  const t = byId(w, p.tgt);
  if (!t) return;
  const [tx, ty] = toScreen(v, t.x, t.y), r = (SHIPS[t.kind].r * 1.35 + 10) * z + 4, col = t.team ? C.ho : C.fr;
  if (tx > -r && tx < W + r && ty > -r && ty < H + r) {
    bracket(ctx, tx, ty, r, col);
    if (dist(p, t) < 1100) {
      const L = lead(p, t, GUN.speed), [lx, ly] = toScreen(v, L.x, L.y);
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
      ctx.beginPath(); ctx.arc(tx, ty, r + 8, -Math.PI / 2, -Math.PI / 2 + (TAU * p.lock) / MISSILE.lockTime); ctx.stroke();
      if (p.lock >= MISSILE.lockTime) txt(ctx, 'Locked', tx, ty + r + 24, C.mg, 13, 'center');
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

export function drawHUD(v: View, g: Game, p: Ship, inputMode: string): void {
  // short landscape phones: draw the HUD smaller so it doesn't cover the fight
  const sc = v.H < 520 ? 0.72 : 1;
  v.ctx.save();
  v.ctx.scale(sc, sc);
  drawPanels(v, g, p, inputMode, v.W / sc, v.H / sc);
  v.ctx.restore();
}

function drawPanels(v: View, g: Game, p: Ship, inputMode: string, W: number, H: number): void {
  const ctx = v.ctx, w = g.world, narrow = W < 700, bp = v.touch ? TOUCH_PAD_H : 0;

  // comms, top left
  const cw = narrow ? W - 32 : Math.min(440, W * 0.4);
  const msgs = g.comms.filter((m) => w.t >= m.t && w.t - m.t < COMMS_SECONDS).slice(narrow ? -3 : -5);
  let commsBottom = 16;
  if (msgs.length) {
    const lines = msgs.map((m) => ({ m, l: wrapText(ctx, m.text, cw - 24, 14) }));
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
  panel(ctx, tx, ty, tw, 40);
  txt(ctx, `Wave ${g.wave}`, tx + 14, ty + 26, C.ink, 15);
  txt(ctx, `${g.score}`, tx + tw - 14, ty + 26, C.ink, 15, 'right');
  ty += 48;
  const t = byId(w, p.tgt);
  if (t) {
    const k = SHIPS[t.kind], col = t.team ? C.ho : C.fr;
    panel(ctx, tx, ty, tw, 104);
    txt(ctx, t.name, tx + 14, ty + 24, col, 15);
    txt(ctx, k.cls, tx + 14, ty + 42, C.ink2, 13, 'left', 500);
    txt(ctx, `${Math.round(dist(p, t))} m`, tx + tw - 14, ty + 24, C.ink, 13, 'right');
    bar(ctx, tx + 14, ty + 66, 90, t.hull / k.hull, col, 'Hull', Math.ceil(t.hull));
    bar(ctx, tx + 14, ty + 88, 90, t.shield / k.shield, C.shield, 'Shield', Math.ceil(t.shield));
  }

  // status, bottom left
  const k = SHIPS[p.kind], bw = narrow ? 64 : 110, sx = 16, sh = 168, sy = H - bp - sh - 16;
  const ex = sx + Math.max(58 + bw + 44, 180), sw = ex - sx + 98;
  panel(ctx, sx, sy, sw, sh);
  bar(ctx, sx + 12, sy + 26, bw, p.hull / k.hull, p.hull < 40 ? C.ho : C.fr, 'Hull', Math.ceil(p.hull));
  bar(ctx, sx + 12, sy + 46, bw, p.shield / k.shield, C.shield, 'Shield', Math.ceil(p.shield));
  bar(ctx, sx + 12, sy + 66, bw, p.wep / 100, C.wep, 'Guns', Math.round(p.wep));
  bar(ctx, sx + 12, sy + 86, bw, p.ab / 100, C.eng, 'Burner', Math.round(p.ab));
  txt(ctx, `Missiles ${p.mis}   Flares ${p.cms}`, sx + 12, sy + 112, C.ink, 13);
  txt(ctx, p.assist ? 'Assist on' : 'Newtonian', sx + 12, sy + 132, p.assist ? C.fr : C.mg, 13);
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
  const R = narrow ? 52 : 78, rx = W - 16 - R, ry = H - bp - 16 - R, RANGE = 3000;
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
  for (const s of w.ships) {
    if (s.id === g.pid) continue;
    const [x, y] = rp(s.x, s.y);
    ctx.fillStyle = s.team ? C.ho : C.fr;
    ctx.fillRect(x - 2, y - 2, 4, 4);
    if (s.id === p.tgt) { ctx.strokeStyle = C.ink; ctx.strokeRect(x - 4, y - 4, 8, 8); }
  }
  for (const m of w.shots) if (m.k === 'm') { const [x, y] = rp(m.x, m.y); ctx.fillStyle = C.mg; ctx.fillRect(x - 1, y - 1, 2, 2); }
  ctx.save();
  ctx.translate(rx, ry);
  ctx.rotate(p.a);
  ctx.fillStyle = C.ink;
  ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, -4); ctx.lineTo(-4, 4); ctx.fill();
  ctx.restore();

  // warnings
  if (w.shots.some((m) => m.k === 'm' && m.tg === g.pid) && Math.floor(performance.now() / 250) % 2)
    txt(ctx, 'Missile inbound. Flares on X', W / 2, narrow ? H - bp - 200 : 80, C.mg, 16, 'center');
  if (g.waveT > 0) txt(ctx, `Next wave in ${Math.ceil(g.waveT)}`, W / 2, H / 2 - 90, C.ink, 16, 'center');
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
