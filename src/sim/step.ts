import { collideHulls, hasLive, hitCapital, hurt, runBay, runSystems } from './capital';
import { fly } from './flight';
import { cl, lead, rnd, wrapA } from './math';
import { hullValue, isCapital, subAlive, targetOf } from './targets';
import { DODGE, FLARE, GIMBAL, GUN, HULL_PEN, MISSILE, SHIELD, SHIPS, WEAPON_REGEN } from './tuning';
import type { Command, Ship, SimEvent, World } from './types';

export { hurt } from './capital';
export const STEP = 1 / 60;

export function shiftEts(s: Ship, i: 0 | 1 | 2 | 3): void {
  if (i === 3) { s.ets = [4, 4, 4]; return; }
  if (s.ets[i] >= 12) return;
  const others = ([0, 1, 2] as const).filter((j) => j !== i).sort((a, b) => s.ets[b] - s.ets[a]);
  s.ets[others[0]]--;
  s.ets[i]++;
}

/** Advance the whole world by dt. `cmds` maps ship id to that ship's command for this step. */
export function step(w: World, cmds: Record<number, Command>, dt: number): SimEvent[] {
  const ev: SimEvent[] = [];
  const P = w.planet;
  w.t += dt;

  for (const s of w.ships) {
    if (s.dead) continue;
    const k = SHIPS[s.kind];
    let c = cmds[s.id] ?? {};
    if (c.tgt !== undefined) s.tgt = c.tgt;
    if (c.ets !== undefined) shiftEts(s, c.ets);
    if (c.dodge !== undefined && (s.dcd ?? 0) <= 0 && s.ab >= DODGE.cost) {
      s.vx += Math.cos(c.dodge) * DODGE.speed;
      s.vy += Math.sin(c.dodge) * DODGE.speed;
      s.dcd = DODGE.cooldown;
      s.ab -= DODGE.cost;
      ev.push({ t: 'dodge', x: s.x, y: s.y, id: s.id, a: c.dodge });
    }
    s.dcd = (s.dcd ?? 0) - dt;

    // a capital with its engines shot out is dead in space: no thrust, no turning, it just drifts
    if (s.subs?.some((x) => x.kind === 'engine') && !hasLive(s, 'engine')) { c = {}; s.assist = false; }

    fly(s, c, P, dt);

    if (s.subs) {
      runSystems(w, s, dt, ev);
      if (s.kind === 'carrier') runBay(w, s, dt, ev);
    }

    const fs = s.ets[0] / 4, fw = s.ets[1] / 4;
    s.hitT += dt;
    if (s.hitT > SHIELD.delay) s.shield = Math.min(k.shield, s.shield + SHIELD.regen * fs * dt);
    s.wep = Math.min(100, s.wep + WEAPON_REGEN * fw * dt);
    s.cd -= dt; s.mcd -= dt; s.cmcd -= dt;
    const fx = Math.cos(s.a), fy = Math.sin(s.a);

    if (c.fire && s.cd <= 0 && s.wep >= GUN.cost) {
      const sc = k.r / 15, oy = (s.gi++ % 2 ? 5 : -5) * sc, ox = 10 * sc;
      const x = s.x + fx * ox - fy * oy, y = s.y + fy * ox + fx * oy;
      let bx = fx, by = fy;
      if (c.gimbal) {
        const gt = targetOf(w, s.tgt);
        if (gt && gt.team !== s.team) {
          const L = lead(s, gt, GUN.speed), ga = Math.atan2(L.y - s.y, L.x - s.x);
          if (Math.abs(wrapA(ga - s.a)) < GIMBAL.cone) { bx = Math.cos(ga); by = Math.sin(ga); }
        }
      }
      w.shots.push({ k: 'b', x, y, vx: s.vx + bx * GUN.speed, vy: s.vy + by * GUN.speed, team: s.team, o: s.id, dmg: k.dmg, life: GUN.life, tg: -1 });
      s.wep -= GUN.cost;
      s.cd = k.gunCd;
      ev.push({ t: 'fire', x, y, id: s.id, team: s.team });
    }

    const t = targetOf(w, s.tgt);
    let inCone = false;
    if (t && t.team !== s.team && s.mis > 0) {
      const rx = t.x - s.x, ry = t.y - s.y;
      inCone = Math.hypot(rx, ry) < MISSILE.lockRange && Math.abs(wrapA(Math.atan2(ry, rx) - s.a)) < MISSILE.lockCone;
    }
    const wasLocked = s.lock >= MISSILE.lockTime;
    s.lock = inCone ? Math.min(MISSILE.lockTime, s.lock + dt) : Math.max(0, s.lock - dt * 2);
    if (!wasLocked && s.lock >= MISSILE.lockTime) ev.push({ t: 'lock', id: s.id });

    if (c.missile && t && s.mcd <= 0 && s.mis > 0 && s.lock >= MISSILE.lockTime) {
      w.shots.push({ k: 'm', x: s.x + fx * k.r, y: s.y + fy * k.r, vx: s.vx + fx * MISSILE.launch, vy: s.vy + fy * MISSILE.launch, team: s.team, o: s.id, tg: t.id, dmg: MISSILE.dmg, life: MISSILE.life });
      s.mis--;
      s.mcd = MISSILE.cooldown;
      ev.push({ t: 'mis', id: s.id, tg: t.id });
    }

    if (c.cm && s.cmcd <= 0 && s.cms > 0) {
      s.cms--;
      s.cmcd = FLARE.cooldown;
      for (const m of w.shots) if (m.k === 'm' && m.tg === s.id && rnd(w) < FLARE.spoof) m.tg = -1;
      ev.push({ t: 'cm', x: s.x, y: s.y, id: s.id });
    }

    if (c.order) {
      for (const o of w.ships) {
        if (o.team !== s.team || !o.ai || o.dead || isCapital(o) || o.route) continue;
        o.mode = c.order;
        if (c.order === 'attack') o.tgt = t && t.team !== s.team ? t.id : -1;
        if (c.order === 'auto') o.tgt = -1;
        if (c.order === 'disable' || c.order === 'turrets') o.tgt = -1; // the pilot picks the right part
      }
      ev.push({ t: 'order', o: c.order, id: s.id });
    }
  }

  collideHulls(w, ev);

  for (const m of w.shots) {
    m.life -= dt;
    if (m.k === 'm') {
      const t = m.tg >= 0 ? targetOf(w, m.tg) : undefined;
      let h = Math.atan2(m.vy, m.vx), sp = Math.hypot(m.vx, m.vy);
      if (t) h += cl(wrapA(Math.atan2(t.y - m.y, t.x - m.x) - h), -MISSILE.turn * dt, MISSILE.turn * dt);
      else m.tg = -1;
      sp = Math.min(MISSILE.speed, sp + MISSILE.accel * dt);
      m.vx = Math.cos(h) * sp;
      m.vy = Math.sin(h) * sp;
    }
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    {
      for (const s of w.ships) {
        if (s.dead || s.team === m.team) continue;
        const k = SHIPS[s.kind], pad = m.k === 'm' ? 6 : 2;
        if (k.len !== undefined) {
          if (Math.abs(s.x - m.x) > k.r + pad || Math.abs(s.y - m.y) > k.r + pad) continue;
          // a missile homing on a subsystem bursts on it even if it clips the hull edge first
          const sub = m.k === 'm' ? s.subs?.find((x) => x.id === m.tg && subAlive(x)) : undefined;
          const inside = hullValue(s, m.x, m.y, pad) < 1;
          if (sub) {
            const c = Math.cos(s.a), n = Math.sin(s.a), sx = s.x + c * sub.ox - n * sub.oy, sy = s.y + n * sub.ox + c * sub.oy;
            if ((sx - m.x) ** 2 + (sy - m.y) ** 2 > (sub.r + 12) ** 2 && !inside) continue;
            hitCapital(s, sx, sy, m.dmg, m.o, ev);
            m.life = 0;
            break;
          }
          if (!inside && !m.pen) continue;
          // over the deck: strike any live part under the shot, else fly on until the plating takes it
          const c = Math.cos(s.a), n = Math.sin(s.a);
          const under = s.subs?.some((x) => subAlive(x) && (s.x + c * x.ox - n * x.oy - m.x) ** 2 + (s.y + n * x.ox + c * x.oy - m.y) ** 2 < (x.r + 4) ** 2);
          m.pen = (m.pen ?? 0) + Math.hypot(m.vx - s.vx, m.vy - s.vy) * dt;
          if (under || !inside || m.pen >= (m.k === 'm' ? HULL_PEN.missile : HULL_PEN.bolt)) {
            hitCapital(s, m.x, m.y, m.dmg, m.o, ev);
            m.life = 0;
          }
          break;
        } else {
          const rr = k.r + pad;
          if ((s.x - m.x) ** 2 + (s.y - m.y) ** 2 < rr * rr) {
            hurt(s, m.dmg, m.o, ev);
            m.life = 0;
            break;
          }
        }
      }
    }
    if (m.life <= 0 && m.k === 'm') ev.push({ t: 'pop', x: m.x, y: m.y });
  }

  w.shots = w.shots.filter((m) => m.life > 0);
  w.ships = w.ships.filter((s) => !s.dead);
  return ev;
}
