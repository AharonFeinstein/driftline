import { fly } from './flight';
import { cl, rnd, wrapA } from './math';
import { DODGE, FLARE, FLIGHT, GUN, MISSILE, SHIELD, SHIPS, WEAPON_REGEN } from './tuning';
import type { Command, Ship, SimEvent, World } from './types';
import { byId } from './world';

export const STEP = 1 / 60;

export function shiftEts(s: Ship, i: 0 | 1 | 2 | 3): void {
  if (i === 3) { s.ets = [4, 4, 4]; return; }
  if (s.ets[i] >= 12) return;
  const others = ([0, 1, 2] as const).filter((j) => j !== i).sort((a, b) => s.ets[b] - s.ets[a]);
  s.ets[others[0]]--;
  s.ets[i]++;
}

export function hurt(s: Ship, dmg: number, src: number, ev: SimEvent[]): void {
  if (s.dead) return;
  s.hitT = 0;
  const absorbed = Math.min(s.shield, dmg);
  s.shield -= absorbed;
  const through = dmg - absorbed;
  s.hull -= through;
  ev.push({ t: through > 0 ? 'hit' : 'shd', x: s.x, y: s.y, id: s.id, dmg });
  if (s.hull <= 0) {
    s.dead = true;
    ev.push({ t: 'boom', x: s.x, y: s.y, vx: s.vx, vy: s.vy, id: s.id, kind: s.kind, team: s.team, name: s.name, by: src });
  }
}

/** Advance the whole world by dt. `cmds` maps ship id to that ship's command for this step. */
export function step(w: World, cmds: Record<number, Command>, dt: number): SimEvent[] {
  const ev: SimEvent[] = [];
  const P = w.planet;
  w.t += dt;

  for (const s of w.ships) {
    if (s.dead) continue;
    const k = SHIPS[s.kind], c = cmds[s.id] ?? {};
    if (c.tgt !== undefined) s.tgt = c.tgt;
    if (c.ta) s.assist = !s.assist;
    if (c.ets !== undefined) shiftEts(s, c.ets);
    if (c.dodge !== undefined && (s.dcd ?? 0) <= 0 && s.ab >= DODGE.cost) {
      s.vx += Math.cos(c.dodge) * DODGE.speed;
      s.vy += Math.sin(c.dodge) * DODGE.speed;
      s.dcd = DODGE.cooldown;
      s.ab -= DODGE.cost;
      ev.push({ t: 'dodge', x: s.x, y: s.y, id: s.id, a: c.dodge });
    }
    s.dcd = (s.dcd ?? 0) - dt;

    const impact = fly(s, c, P, dt);
    if (impact > 0) {
      ev.push({ t: 'bump', x: s.x, y: s.y, id: s.id, v: impact });
      hurt(s, impact * FLIGHT.planetDamage + 3, -1, ev);
      if (s.dead) continue;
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
      w.shots.push({ k: 'b', x, y, vx: s.vx + fx * GUN.speed, vy: s.vy + fy * GUN.speed, team: s.team, o: s.id, dmg: k.dmg, life: GUN.life, tg: -1 });
      s.wep -= GUN.cost;
      s.cd = k.gunCd;
      ev.push({ t: 'fire', x, y, id: s.id, team: s.team });
    }

    const t = byId(w, s.tgt);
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
        if (o.team !== s.team || !o.ai || o.dead) continue;
        o.mode = c.order;
        if (c.order === 'attack' && t && t.team !== s.team) o.tgt = t.id;
      }
      ev.push({ t: 'order', o: c.order, id: s.id });
    }
  }

  for (const m of w.shots) {
    m.life -= dt;
    if (m.k === 'm') {
      const t = m.tg >= 0 ? byId(w, m.tg) : undefined;
      let h = Math.atan2(m.vy, m.vx), sp = Math.hypot(m.vx, m.vy);
      if (t) h += cl(wrapA(Math.atan2(t.y - m.y, t.x - m.x) - h), -MISSILE.turn * dt, MISSILE.turn * dt);
      else m.tg = -1;
      sp = Math.min(MISSILE.speed, sp + MISSILE.accel * dt);
      m.vx = Math.cos(h) * sp;
      m.vy = Math.sin(h) * sp;
    }
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    if (Math.hypot(m.x - P.x, m.y - P.y) < P.r) m.life = 0;
    else {
      for (const s of w.ships) {
        if (s.dead || s.team === m.team) continue;
        const rr = SHIPS[s.kind].r + (m.k === 'm' ? 6 : 2);
        if ((s.x - m.x) ** 2 + (s.y - m.y) ** 2 < rr * rr) {
          hurt(s, m.dmg, m.o, ev);
          m.life = 0;
          break;
        }
      }
    }
    if (m.life <= 0 && m.k === 'm') ev.push({ t: 'pop', x: m.x, y: m.y });
  }

  w.shots = w.shots.filter((m) => m.life > 0);
  w.ships = w.ships.filter((s) => !s.dead);
  return ev;
}
