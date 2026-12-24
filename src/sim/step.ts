import { collideHulls, collideRocks, hasLive, hitCapital, hitRock, hurt, moveRocks, runBay, runSystems } from './capital';
import { fly } from './flight';
import { runPods } from './pods';
import { runJump } from './jump';
import { cl, rnd, wrapA } from './math';
import { firstInLine, hullValue, isCapital, isPod, jumping, PART_PAD, subAlive, targetOf } from './targets';
import { maxHull } from './world';
import { ACE, DODGE, FLAK, FLARE, GUN, GUN_PORTS, GUNS, HULL_PEN, LAG_COMP, MISSILE, MISSILES, SHIELD, SHIELDGEN, SHIPS, WEAPON_REGEN } from './tuning';
import type { Command, Ship, Shot, SimEvent, World } from './types';

/** What a ship can do with a command: an escape pod only steers (towed, it just follows its tug: runPods). */
export const shipCmd = (s: Ship, c: Command): Command =>
  isPod(s) ? (s.tow !== undefined ? {} : { turn: c.turn, thrust: c.thrust, strafe: c.strafe }) : c;

/** The gun a ship fires: its loadout gun (player), else its class gun as a pulse bolt. */
export function gunSpec(s: Ship): { dmg: number; cd: number; cost: number; speed: number; life: number; n: number; spread: number } {
  if (s.gun) return GUNS[s.gun];
  const k = SHIPS[s.kind];
  return { dmg: k.dmg, cd: k.gunCd, cost: GUN.cost, speed: GUN.speed, life: GUN.life, n: 1, spread: 0 };
}
/** Missile flight/launch numbers by weapon id (unset = the classic seeker, from MISSILE). */
export function mslSpec(id?: string): { dmg: number; n: number; speed: number; accel: number; turn: number; life: number; cd: number; launch: number } {
  if (id && id in MISSILES) return MISSILES[id as keyof typeof MISSILES];
  return { dmg: MISSILE.dmg, n: 1, speed: MISSILE.speed, accel: MISSILE.accel, turn: MISSILE.turn, life: MISSILE.life, cd: MISSILE.cooldown, launch: MISSILE.launch };
}
export const lockTime = (s: Ship): number => (s.msl ? MISSILES[s.msl].lock : MISSILE.lockTime);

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
/**
 * Where a dodge actually goes. Pilots: always straight left or right of the nose, the side they're steering to; steering
 * neither way, against a sideways slide if there is one, else the other side from last time. AI ships pick a direction
 * themselves (across the bolt); along a fast flight path it is thrown off to one side (`DODGE`).
 */
export function dodgeAngle(s: Ship, want: number, cruise: number): number {
  if (!s.ai) {
    const lean = Math.sin(want - s.a), slide = s.vy * Math.cos(s.a) - s.vx * Math.sin(s.a);
    s.dside = Math.abs(lean) > DODGE.lean ? Math.sign(lean) : Math.abs(slide) > cruise * DODGE.slide ? -Math.sign(slide) : -(s.dside ?? -1);
    return s.a + (s.dside * Math.PI) / 2;
  }
  const sp = Math.hypot(s.vx, s.vy);
  if (sp < cruise * DODGE.sideAt) return want;
  const va = Math.atan2(s.vy, s.vx), off = wrapA(want - va);
  if (Math.cos(off) < DODGE.cone) return want;
  const side = Math.abs(off) > 0.05 ? Math.sign(off) : -(s.dside ?? -1);
  s.dside = side;
  return va + side * DODGE.sideAngle;
}

/** A flak shell: bursts when its fuse runs out or an enemy fighter comes within FLAK.fuse; hurts every enemy fighter near the burst. */
function flakShell(w: World, m: Shot, ev: SimEvent[]): void {
  let burst = m.life <= 0;
  if (!burst) for (const s of w.ships) {
    if (s.dead || s.team === m.team || isPod(s) || isCapital(s)) continue;
    if ((s.x - m.x) ** 2 + (s.y - m.y) ** 2 < FLAK.fuse ** 2) { burst = true; break; }
  }
  if (!burst) return;
  m.life = 0;
  ev.push({ t: 'flak', x: m.x, y: m.y });
  for (const s of w.ships) {
    if (s.dead || s.team === m.team || isPod(s) || isCapital(s)) continue;
    const d = Math.hypot(s.x - m.x, s.y - m.y);
    if (d < FLAK.burst) hurt(s, m.dmg * (1 - (0.6 * d) / FLAK.burst), m.o, ev, { x: s.x, y: s.y });
  }
}

export function step(w: World, cmds: Record<number, Command>, dt: number): SimEvent[] {
  const ev: SimEvent[] = [];
  const P = w.planet;
  w.t += dt;

  for (const s of w.ships) {
    if (s.dead) continue;
    if (runJump(s, dt, ev)) continue;
    const k = SHIPS[s.kind];
    let c = cmds[s.id] ?? {};
    c = shipCmd(s, c);
    if (c.tgt !== undefined) s.tgt = c.tgt;
    if (c.lag !== undefined) s.lag = cl(c.lag, 0, LAG_COMP.max);
    if (c.ets !== undefined) shiftEts(s, c.ets);
    if (c.dodge !== undefined && (s.dcd ?? 0) <= 0 && s.ab >= DODGE.cost) {
      const a = dodgeAngle(s, c.dodge, k.cruise);
      const ca = Math.cos(a), sa = Math.sin(a), along = s.vx * ca + s.vy * sa;
      // a pilot already sliding the other way is stopped first, so the throw is never spent just cancelling the slide
      const kick = DODGE.speed + (s.ai ? 0 : Math.max(0, -along));
      s.vx += ca * kick;
      s.vy += sa * kick;
      s.dcd = DODGE.cooldown;
      s.ab -= DODGE.cost;
      ev.push({ t: 'dodge', x: s.x, y: s.y, id: s.id, a });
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
    if (s.subs?.some((x) => x.kind === 'shieldgen')) {
      // a capital's shield lives on its generator: recharges while it stands, collapses once it's gone
      if (!hasLive(s, 'shieldgen')) s.shield = Math.max(0, s.shield - SHIELDGEN.collapse * dt);
      else if (s.hitT > SHIELDGEN.delay) s.shield = Math.min(k.shield, s.shield + SHIELDGEN.regen * dt);
    } else if (s.hitT > SHIELD.delay) s.shield = Math.min(k.shield, s.shield + SHIELD.regen * fs * dt);
    s.wep = Math.min(100, s.wep + WEAPON_REGEN * fw * dt);
    s.cd -= dt; s.mcd -= dt; s.cmcd -= dt;
    const fx = Math.cos(s.a), fy = Math.sin(s.a);

    const G = gunSpec(s);
    if (c.fire && s.cd <= 0 && s.wep >= G.cost) {
      const sc = k.r / 15, port = GUN_PORTS[s.kind];
      const ox = port ? port[0] : 10 * sc, oy = (s.gi++ % 2 ? 1 : -1) * (port ? port[1] : 5 * sc);
      const x = s.x + fx * ox - fy * oy, y = s.y + fy * ox + fx * oy;
      const gt = targetOf(w, s.tgt), aimed = gt && gt.team !== s.team && gt.sub ? gt.id : -1;
      for (let i = 0; i < G.n; i++) {
        const a = s.a + (G.n > 1 ? (i / (G.n - 1) - 0.5) * G.spread * 2 + (rnd(w) - 0.5) * G.spread * 0.3 : 0);
        w.shots.push({ k: 'b', x, y, vx: s.vx + Math.cos(a) * G.speed, vy: s.vy + Math.sin(a) * G.speed, team: s.team, o: s.id, dmg: G.dmg * (s.soft ?? 1), life: G.life, tg: aimed, ...(s.gun && s.gun !== 'pulse' ? { wp: s.gun } : {}), ...(s.lag ? { lag: s.lag } : {}) });
      }
      s.wep -= G.cost;
      s.cd = G.cd;
      ev.push({ t: 'fire', x, y, id: s.id, team: s.team, ...(s.gun ? { gun: s.gun } : {}) });
    }

    const t = targetOf(w, s.tgt);
    let inCone = false;
    if (t && t.team !== s.team && s.mis > 0) {
      const rx = t.x - s.x, ry = t.y - s.y;
      inCone = Math.hypot(rx, ry) < MISSILE.lockRange && Math.abs(wrapA(Math.atan2(ry, rx) - s.a)) < MISSILE.lockCone;
    }
    const M = mslSpec(s.msl), lockT = lockTime(s);
    const wasLocked = s.lock >= lockT;
    s.lock = inCone ? Math.min(lockT, s.lock + dt) : Math.max(0, s.lock - dt * 2);
    if (!wasLocked && s.lock >= lockT) ev.push({ t: 'lock', id: s.id });

    if (c.missile && t && s.mcd <= 0 && s.mis > 0 && s.lock >= lockT) {
      for (let i = 0; i < M.n; i++) {
        const a = s.a + (M.n > 1 ? (i / (M.n - 1) - 0.5) * 1.2 : 0); // a swarm fans out, then curls in
        w.shots.push({ k: 'm', id: w.nid++, x: s.x + fx * k.r, y: s.y + fy * k.r, vx: s.vx + Math.cos(a) * M.launch, vy: s.vy + Math.sin(a) * M.launch, team: s.team, o: s.id, tg: t.id, dmg: M.dmg * (s.soft ?? 1), life: M.life, ...(s.msl && s.msl !== 'seeker' ? { wp: s.msl } : {}) });
      }
      s.mis--;
      s.mcd = M.cd;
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
        if (o.team !== s.team || !o.ai || o.dead || isCapital(o) || o.route || o.escort) continue;
        if (o.wingOf !== undefined && o.wingOf !== s.name) continue; // co-op: only your own wing
        o.mode = c.order;
        if (c.order === 'attack') o.tgt = t && t.team !== s.team ? t.id : -1;
        if (c.order === 'auto') o.tgt = -1;
        if (c.order === 'disable' || c.order === 'turrets') o.tgt = -1; // the pilot picks the right part
      }
      ev.push({ t: 'order', o: c.order, id: s.id });
    }
  }

  collideHulls(w, ev);
  runPods(w, ev, dt);
  moveRocks(w, dt);
  collideRocks(w, ev);

  const pilots = new Set(w.ships.filter((s) => !s.ai).map((s) => s.id));
  for (const m of w.shots) {
    m.life -= dt;
    if (m.k === 'm') {
      const t = m.tg >= 0 ? targetOf(w, m.tg) : undefined;
      let h = Math.atan2(m.vy, m.vx), sp = Math.hypot(m.vx, m.vy);
      const M = mslSpec(m.wp);
      if (t) h += cl(wrapA(Math.atan2(t.y - m.y, t.x - m.x) - h), -M.turn * dt, M.turn * dt);
      else m.tg = -1;
      sp = Math.min(M.speed, sp + M.accel * dt);
      m.vx = Math.cos(h) * sp;
      m.vy = Math.sin(h) * sp;
    }
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    if (m.k === 'f') { flakShell(w, m, ev); continue; }
    const ri = w.rocks && m.life > 0 ? w.rocks.findIndex((r) => (r.x - m.x) ** 2 + (r.y - m.y) ** 2 < r.r * r.r) : -1;
    if (ri >= 0) {
      m.life = 0;
      ev.push({ t: 'rock', x: m.x, y: m.y });
      hitRock(w, ri, m.dmg, ev);
    } else {
      for (const s of w.ships) {
        if (s.dead || s.team === m.team || isPod(s) || jumping(s)) continue;
        const k = SHIPS[s.kind], pad = m.k === 'm' ? 6 : 2;
        if (k.len !== undefined) {
          if (Math.abs(s.x - m.x) > k.r + pad || Math.abs(s.y - m.y) > k.r + pad) continue;
          // a missile homing on a subsystem bursts on it even if it clips the hull edge first
          const sub = m.k === 'm' ? s.subs?.find((x) => x.id === m.tg && subAlive(x)) : undefined;
          const inside = hullValue(s, m.x, m.y, pad) < 1;
          if (sub) {
            const c = Math.cos(s.a), n = Math.sin(s.a), sx = s.x + c * sub.ox - n * sub.oy, sy = s.y + n * sub.ox + c * sub.oy;
            if ((sx - m.x) ** 2 + (sy - m.y) ** 2 > (sub.r + 12) ** 2 && !inside) continue;
            hitCapital(s, sx, sy, m.dmg, m.o, ev, m.wp);
            m.life = 0;
            break;
          }
          if (!inside && !m.pen) continue;
          // over the deck: strike any live part under the shot, else fly on until the plating takes it
          const c = Math.cos(s.a), n = Math.sin(s.a);
          const under = s.subs?.some((x) => subAlive(x) && (s.x + c * x.ox - n * x.oy - m.x) ** 2 + (s.y + n * x.ox + c * x.oy - m.y) ** 2 < (x.r + PART_PAD) ** 2);
          const lined = !under && m.k === 'b' && pilots.has(m.o) && firstInLine(s, m, m.life) !== undefined;
          m.pen = (m.pen ?? 0) + Math.hypot(m.vx - s.vx, m.vy - s.vy) * dt;
          if (under || (!lined && (!inside || m.pen >= (m.k === 'm' ? HULL_PEN.missile : m.tg >= 0 ? HULL_PEN.aimed : HULL_PEN.bolt)))) {
            hitCapital(s, m.x, m.y, m.dmg, m.o, ev, m.wp);
            m.life = 0;
          }
          break;
        } else {
          // a lag-compensated bolt meets the fighter where its shooter saw it (rewound along its velocity)
          const rr = k.r + pad, sx = m.lag ? s.x - s.vx * m.lag : s.x, sy = m.lag ? s.y - s.vy * m.lag : s.y;
          if ((sx - m.x) ** 2 + (sy - m.y) ** 2 < rr * rr) {
            hurt(s, m.dmg, m.o, ev, undefined, m.wp);
            m.life = 0;
            break;
          }
        }
      }
    }
    if (m.life <= 0 && m.k === 'm') ev.push({ t: 'pop', x: m.x, y: m.y });
  }

  // an ace breaks off when beaten (fleeing) and is gone once far from everyone
  for (const s of w.ships) {
    if (!s.ace || s.dead) continue;
    if (!s.fleeing && s.hull < maxHull(s) * ACE.fleeAt) { s.fleeing = true; ev.push({ t: 'flee', id: s.id, name: s.name }); }
    if (s.fleeing && !w.ships.some((o) => !o.dead && o.team !== s.team && Math.hypot(o.x - s.x, o.y - s.y) < ACE.fleeDist)) { s.dead = true; ev.push({ t: 'escaped', id: s.id, name: s.name }); }
  }
  w.shots = w.shots.filter((m) => m.life > 0);
  w.ships = w.ships.filter((s) => !s.dead);
  return ev;
}
