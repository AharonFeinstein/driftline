// AI pilots produce the same Command a human would. They keep their memory on the ship
// (ev, evA, jit, tgt, mode), so it serialises with the world.
import { commandForVelocity, turnToward } from '../sim/flight';
import { cl, dist, lead, rnd, wrapA } from '../sim/math';
import { GUN, MISSILE, SHIPS } from '../sim/tuning';
import type { Command, Ship, World } from '../sim/types';
import { byId, nearestHostile } from '../sim/world';

const FORM = { back: 70, side: 75, gain: 1.6, near: 60 };

/** Hold a slot behind and beside the leader, matching its velocity. */
export function formUp(s: Ship, lead: Ship): Command {
  const fx = Math.cos(lead.a), fy = Math.sin(lead.a);
  const ox = -FORM.back, oy = FORM.side * (s.slot || 1);
  const tx = lead.x + fx * ox - fy * oy, ty = lead.y + fy * ox + fx * oy;
  const ex = tx - s.x, ey = ty - s.y, e = Math.hypot(ex, ey);
  const cruise = SHIPS[s.kind].cruise;
  let vx = lead.vx + ex * FORM.gain, vy = lead.vy + ey * FORM.gain;
  const v = Math.hypot(vx, vy);
  if (v > cruise) { vx *= cruise / v; vy *= cruise / v; }
  const face = e > 250 ? Math.atan2(vy, vx) : lead.a;
  return { turn: turnToward(s, face), ...commandForVelocity(s, vx, vy), ab: e > 700 };
}

export function think(w: World, s: Ship, leader: Ship | undefined, dt: number): Command {
  const c: Command = {};
  for (const m of w.shots) {
    if (m.k === 'm' && m.tg === s.id && (m.x - s.x) ** 2 + (m.y - s.y) ** 2 < 250 ** 2 && rnd(w) < 0.05) c.cm = true;
  }
  const friendlyWing = !!leader && s.team === leader.team;
  if (friendlyWing && s.mode === 'form') return { ...formUp(s, leader!), cm: c.cm };

  let t = byId(w, s.tgt);
  if (!t || t.team === s.team) {
    t = nearestHostile(w, s);
    s.tgt = t ? t.id : -1;
  }
  if (!t) return friendlyWing ? formUp(s, leader!) : c;

  const d = dist(s, t);
  if (s.ev > 0) {
    s.ev -= dt;
    return { ...c, turn: turnToward(s, s.evA), thrust: 1, ab: s.ev > 0.6 };
  }
  if (d < 160 && rnd(w) < 0.04) { s.ev = 1 + rnd(w); s.evA = s.a + (rnd(w) < 0.5 ? 1.7 : -1.7); }
  if (s.hitT < 0.02 && rnd(w) < 0.12) { s.ev = 0.8; s.evA = s.a + (rnd(w) < 0.5 ? 2 : -2); }
  if (rnd(w) < 0.02) s.jit = (rnd(w) - 0.5) * 0.12;

  const L = lead(s, t, GUN.speed);
  const aim = Math.atan2(L.y - s.y, L.x - s.x) + s.jit;
  const da = Math.abs(wrapA(aim - s.a));
  c.turn = turnToward(s, aim);
  c.thrust = da < 1.3 ? (d < 260 ? 0.25 : 1) : 0.4;
  c.ab = d > 1100 && da < 0.4;
  c.fire = da < 0.08 && d < 820;
  c.missile = s.lock >= MISSILE.lockTime && rnd(w) < 0.006;
  c.strafe = d < 500 ? cl(Math.sin(w.t * 0.9 + s.id) * 0.6, -1, 1) : 0;
  return c;
}
