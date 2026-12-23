// Capital ships: subsystems, damage routing, turrets, the beam cannon, hull collisions, repair bay.
import { cl, lead, rnd, wrapA } from './math';
import { BAY, BEAM, FLAK, HULL_BUMP, MISSILES, ROCK, SHIELD_LEAK, SHIPS, SUB_BLEED, TURRET, WEAPON_FX, type SubSpec } from './tuning';
import { hitR, hullValue, isCapital, isPod, jumping, PART_PAD, subAlive, subPos, targetOf } from './targets';
import type { Rock, Ship, SimEvent, Subsystem, World } from './types';

/**
 * Damage to a ship's hull/shield. `at` is where it landed (for effects). Shields are graded (SHIELD_LEAK): the hit
 * drains the shield, which stops a share of it that shrinks as it drains; the rest goes on to the hull.
 */
export function hurt(s: Ship, dmg: number, src: number, ev: SimEvent[], at?: { x: number; y: number }, wp?: string, quiet = false): void {
  if (s.dead || jumping(s)) return;
  s.hitT = 0;
  // weapon multipliers (ion strips shields, barely scratches hull): the shield drains by dmg*shield
  const fx = wp ? WEAPON_FX[wp] : undefined, ds = dmg * (fx?.shield ?? 1), max = SHIPS[s.kind].shield;
  const f = max > 0 ? Math.min(1, s.shield / max) : 0;
  const absorbed = Math.min(s.shield, ds);
  s.shield -= absorbed;
  // the share it stops: by its strength before the hit, and only as much as it actually had left to give
  const block = f > 0 && ds > 0 ? f ** SHIELD_LEAK.curve * (absorbed / ds) : 0;
  const through = dmg * (1 - block) * (fx?.hull ?? 1);
  s.hull -= through;
  if (s.minHull !== undefined) s.hull = Math.max(s.minHull, s.hull);
  // quiet: a knock-on of a hit already reported (no second spark, sound or accuracy count)
  if (!quiet) {
    ev.push({ t: block > 0.5 ? 'shd' : 'hit', x: at?.x ?? s.x, y: at?.y ?? s.y, id: s.id, dmg, by: src, ...(block > 0 ? { ab: Math.round(block * 100) / 100 } : {}), ...(wp === 'beam' ? { beam: true as const } : {}) });
  }
  if (s.hull <= 0) {
    s.dead = true;
    ev.push({ t: 'boom', x: s.x, y: s.y, vx: s.vx, vy: s.vy, a: s.a, id: s.id, kind: s.kind, team: s.team, name: s.name, by: src, group: s.group });
  }
}

export function makeSubs(w: World, specs: SubSpec[] | undefined, a: number): Subsystem[] | undefined {
  return specs?.map((p) => ({ id: w.nid++, kind: p.kind, name: p.name, ox: p.ox, oy: p.oy, r: p.r, hp: p.hp, max: p.hp, a, cd: 1 + (w.nid % 5) * 0.3, tgt: -1, st: 0, stT: 0 }));
}

export const hasLive = (s: Ship, kind: Subsystem['kind']): boolean => !!s.subs?.some((x) => x.kind === kind && subAlive(x));

function damageSub(s: Ship, sub: Subsystem, dmg: number, src: number, ev: SimEvent[]): void {
  const [x, y] = subPos(s, sub);
  sub.hp -= dmg;
  ev.push({ t: 'hit', x, y, id: s.id, dmg, by: src });
  if (sub.hp <= 0) {
    sub.hp = 0;
    ev.push({ t: 'subDown', x, y, id: s.id, sub: sub.id, kind: sub.kind, name: sub.name, ship: s.name, by: src });
  }
}

/** Route a hit at (x, y) on a capital: a live subsystem under it takes it, else the hull (through its shield). */
export function hitCapital(s: Ship, x: number, y: number, dmg: number, src: number, ev: SimEvent[], wp?: string): void {
  const fx = wp ? WEAPON_FX[wp] : undefined;
  for (const sub of s.subs ?? []) {
    if (!subAlive(sub)) continue;
    const [sx, sy] = subPos(s, sub);
    if ((sx - x) ** 2 + (sy - y) ** 2 < (sub.r + PART_PAD) ** 2) {
      const d = dmg * (fx?.part ?? 1);
      damageSub(s, sub, d, src, ev);
      hurt(s, d * SUB_BLEED, src, ev, { x, y }, undefined, true);
      return;
    }
  }
  hurt(s, dmg * (fx?.plate ?? 1), src, ev, { x, y });
}

/**
 * Fighters fly over capitals and haulers (owner, 2026-12-16: "should be able to just fly over them"): nothing
 * pushes them out. A friendly fighter over a carrier's runway is on its deck (for the repair bay).
 */
export function collideHulls(w: World, _ev: SimEvent[]): void {
  const carriers = w.ships.filter((s) => !s.dead && s.kind === 'carrier');
  for (const s of w.ships) {
    if (s.dead || isCapital(s)) continue;
    let deck: Ship | undefined;
    if (carriers.length) {
      const r = SHIPS[s.kind].r;
      for (const c of carriers) {
        if (Math.abs(s.x - c.x) > SHIPS[c.kind].r + r || Math.abs(s.y - c.y) > SHIPS[c.kind].r + r) continue;
        if (hullValue(c, s.x, s.y, r) < 1 && onRunway(s, c)) { deck = c; break; }
      }
    }
    s.deck = deck?.id;
    s.deckV = deck ? [deck.vx, deck.vy] : undefined;
  }
}

/** Carrier-local position of a point: lx along the keel (bow +), ly across it. */
function local(c: Ship, x: number, y: number): [number, number] {
  const cs = Math.cos(c.a), sn = Math.sin(c.a), dx = x - c.x, dy = y - c.y;
  return [dx * cs + dy * sn, -dx * sn + dy * cs];
}

/** A friendly fighter over a carrier's hull is on its runway when it's over the runway strip. */
function onRunway(s: Ship, c: Ship): boolean {
  if (c.team !== s.team) return false;
  return Math.abs(local(c, s.x, s.y)[1]) <= BAY.halfW;
}

/** Asteroids: ships (not capitals) are pushed out; shallow hits slide along the rock, steep ones bounce and hurt. */
export function collideRocks(w: World, ev: SimEvent[]): void {
  if (!w.rocks?.length) return;
  for (const s of w.ships) {
    if (s.dead || isCapital(s)) continue;
    const sr = SHIPS[s.kind].r;
    for (const r of w.rocks) {
      const dx = s.x - r.x, dy = s.y - r.y, R = r.r + sr, d2 = dx * dx + dy * dy;
      if (d2 >= R * R) continue;
      const d = Math.sqrt(d2) || 1, nx = dx / d, ny = dy / d;
      s.x = r.x + nx * R;
      s.y = r.y + ny * R;
      const [ux, uy] = rockVel(w, r), rvx = s.vx - ux, rvy = s.vy - uy, vn = rvx * nx + rvy * ny;
      if (vn >= 0) continue;
      if (-vn <= ROCK.glance * Math.hypot(rvx, rvy)) {
        // a scrape: lose only the speed into the rock and slide on along it
        s.vx -= vn * nx;
        s.vy -= vn * ny;
        if (-vn > 20) ev.push({ t: 'bump', x: s.x - nx * sr, y: s.y - ny * sr, id: s.id, v: -vn * 0.3 });
        continue;
      }
      s.vx -= (1 + HULL_BUMP.bounce) * vn * nx;
      s.vy -= (1 + HULL_BUMP.bounce) * vn * ny;
      ev.push({ t: 'bump', x: s.x, y: s.y, id: s.id, v: -vn });
      if (-vn > HULL_BUMP.minDmgSpeed) hurt(s, -vn * HULL_BUMP.dmgPerSpeed, -1, ev);
    }
  }
}

/** 0..1 from a rock's seed and a salt (integer hash: the same on every engine, unlike Math.sin). */
function seedFrac(seed: number, salt: number): number {
  let h = Math.imul(seed ^ Math.imul(salt + 1, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A rock's own steady drift: its field's, plus a little of its own (by seed). */
function driftOf(w: World, r: Rock): [number, number] {
  const f = r.f !== undefined ? w.rockFields?.[r.f] : undefined;
  if (!f) return [0, 0];
  // a still field (drift 0) keeps its rocks still too (nothing to send over the network)
  const a = 2 * Math.PI * seedFrac(r.seed, 1), v = f.vx || f.vy ? ROCK.driftVar * seedFrac(r.seed, 2) : 0;
  return [f.vx + Math.cos(a) * v, f.vy + Math.sin(a) * v];
}

/** A rock's velocity right now: its steady drift plus any coasting from breaking off a bigger rock. */
export function rockVel(w: World, r: Rock): [number, number] {
  const [dx, dy] = driftOf(w, r);
  return [dx + (r.vx ?? 0), dy + (r.vy ?? 0)];
}

/**
 * Rocks drift steadily with their field; broken-off pieces also coast to a stop. A rock drifting out of its
 * field's disc comes back in on the far side (mirrored along the drift), so fields stay where missions put them
 * (the renderer fades rocks near the rim so this never pops).
 */
export function moveRocks(w: World, dt: number): void {
  const k = Math.exp(-ROCK.drag * dt);
  for (const r of w.rocks ?? []) {
    const [vx, vy] = rockVel(w, r);
    r.x += vx * dt;
    r.y += vy * dt;
    if (r.vx !== undefined && r.vy !== undefined) {
      r.vx *= k;
      r.vy *= k;
      if (Math.abs(r.vx) + Math.abs(r.vy) < 0.5) { delete r.vx; delete r.vy; }
    }
    const f = r.f !== undefined ? w.rockFields?.[r.f] : undefined;
    if (!f) continue;
    const ox = r.x - f.x, oy = r.y - f.y, sp = Math.hypot(f.vx, f.vy);
    if (ox * ox + oy * oy <= f.r * f.r || sp === 0 || ox * vx + oy * vy <= 0) continue;
    const ux = f.vx / sp, uy = f.vy / sp, along = ox * ux + oy * uy;
    if (along <= 0) continue;
    r.x -= 2 * along * ux;
    r.y -= 2 * along * uy;
  }
}

/** A shot strikes rock `i` for `dmg`: big rocks just stop it; smaller ones chip away and split when spent. */
export function hitRock(w: World, i: number, dmg: number, ev: SimEvent[]): void {
  const r = w.rocks![i];
  if (r.r > ROCK.maxBreakR) return;
  r.hp = (r.hp ?? ROCK.hp100 * (r.r / 100) ** 2) - dmg;
  if (r.hp > 0) return;
  w.rocks!.splice(i, 1);
  const [vx, vy] = rockVel(w, r);
  ev.push({ t: 'rockBreak', x: r.x, y: r.y, r: r.r, seed: r.seed, vx, vy });
  const cr = r.r * ROCK.split;
  if (cr < ROCK.minR) return;
  const n = 2 + (rnd(w) < 0.5 ? 1 : 0), a0 = rnd(w) * Math.PI * 2;
  for (let k = 0; k < n; k++) {
    const a = a0 + (k / n) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
    w.rocks!.push({
      x: r.x + c * r.r * 0.45, y: r.y + sn * r.r * 0.45, r: Math.round(cr), ...(r.f !== undefined ? { f: r.f } : {}),
      // a new shape/spin but the same stone: seeds step by 720720 (divisible by 1..16, the art count)
      seed: freshSeed(w, r.seed + 720720 * (1 + Math.floor(rnd(w) * 1000))),
      vx: (r.vx ?? 0) + c * ROCK.splitSpeed, vy: (r.vy ?? 0) + sn * ROCK.splitSpeed,
    });
  }
}

/** A rock seed no other rock has (seeds key the rocks in network snapshots); steps by 720720 to keep the art. */
export function freshSeed(w: World, seed: number): number {
  while (w.rocks?.some((o) => o.seed === seed)) seed += 720720;
  return seed;
}

/** Nearest hostile within range of a point. Capitals and haulers only when `big`. */
function nearestHostileTo(w: World, team: number, x: number, y: number, range: number, big: boolean, skip?: Set<number>): Ship | undefined {
  let best: Ship | undefined, bd = range;
  for (const o of w.ships) {
    if (o.dead || o.team === team || isCapital(o) !== big || isPod(o) || jumping(o) || skip?.has(o.id)) continue;
    const d = Math.hypot(o.x - x, o.y - y) - (big ? hitR(o) : 0);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

/** Turrets and beam: automatic weapons on a capital ship. */
export function runSystems(w: World, s: Ship, dt: number, ev: SimEvent[]): void {
  for (const sub of s.subs ?? []) {
    if (!subAlive(sub)) continue;
    const [sx, sy] = subPos(s, sub);
    sub.cd -= dt;
    if (sub.kind === 'turret') {
      let t = targetOf(w, sub.tgt);
      if (!t || t.sub || Math.hypot(t.x - sx, t.y - sy) > TURRET.range) {
        const n = nearestHostileTo(w, s.team, sx, sy, TURRET.range, false);
        sub.tgt = n ? n.id : -1;
        t = n ? targetOf(w, n.id) : undefined;
      }
      if (!t) continue;
      const L = lead({ x: sx, y: sy, vx: s.vx, vy: s.vy }, t, TURRET.speed);
      const want = Math.atan2(L.y - sy, L.x - sx);
      sub.a += cl(wrapA(want - sub.a), -TURRET.turn * dt, TURRET.turn * dt);
      if (sub.cd <= 0 && Math.abs(wrapA(want - sub.a)) < TURRET.cone) {
        sub.cd = TURRET.cooldown;
        const c = Math.cos(sub.a), n = Math.sin(sub.a);
        w.shots.push({ k: 't', x: sx + c * sub.r, y: sy + n * sub.r, vx: s.vx + c * TURRET.speed, vy: s.vy + n * TURRET.speed, team: s.team, o: s.id, dmg: TURRET.dmg, life: TURRET.life, tg: -1 });
        ev.push({ t: 'fire', x: sx, y: sy, id: s.id, team: s.team });
      }
    } else if (sub.kind === 'flak') {
      let t = targetOf(w, sub.tgt);
      if (!t || t.sub || Math.hypot(t.x - sx, t.y - sy) > FLAK.range) {
        // a target the ship's other batteries aren't on, if there is one: the wall gets wider
        const taken = new Set(s.subs!.filter((o) => o !== sub && o.kind === 'flak' && subAlive(o)).map((o) => o.tgt));
        const n = nearestHostileTo(w, s.team, sx, sy, FLAK.range, false, taken) ?? nearestHostileTo(w, s.team, sx, sy, FLAK.wallFrom, false);
        sub.tgt = n ? n.id : -1;
        t = n ? targetOf(w, n.id) : undefined;
      }
      if (!t) continue;
      const L = lead({ x: sx, y: sy, vx: s.vx, vy: s.vy }, t, FLAK.speed);
      const want = Math.atan2(L.y - sy, L.x - sx);
      sub.a += cl(wrapA(want - sub.a), -FLAK.turn * dt, FLAK.turn * dt);
      if (sub.cd <= 0 && Math.abs(wrapA(want - sub.a)) < FLAK.cone) {
        sub.cd = FLAK.cooldown * (0.8 + rnd(w) * 0.4);
        // scattered round the lead point, or along the wall, on a time fuse
        const wall = Math.hypot(t.x - sx, t.y - sy) > FLAK.range || rnd(w) < FLAK.wallShare;
        const a = sub.a + (rnd(w) * 2 - 1) * (wall ? FLAK.wallSpread : FLAK.spread), c = Math.cos(a), n = Math.sin(a);
        const far = wall ? FLAK.wallAt : Math.hypot(L.x - sx, L.y - sy), fuse = (far / FLAK.speed) * (1 + (rnd(w) * 2 - 1) * FLAK.depth);
        w.shots.push({ k: 'f', x: sx + c * sub.r, y: sy + n * sub.r, vx: s.vx + c * FLAK.speed, vy: s.vy + n * FLAK.speed, team: s.team, o: s.id, dmg: FLAK.dmg, life: fuse, tg: -1 });
        ev.push({ t: 'fire', x: sx + c * sub.r, y: sy + n * sub.r, id: s.id, team: s.team, gun: 'battery' });
      }
    } else if (sub.kind === 'beam') {
      runBeam(w, s, sub, sx, sy, dt, ev);
    }
  }
}

function runBeam(w: World, s: Ship, sub: Subsystem, sx: number, sy: number, dt: number, ev: SimEvent[]): void {
  const t = targetOf(w, sub.tgt);
  const track = (rate: number) => {
    if (!t) return;
    sub.a += cl(wrapA(Math.atan2(t.y - sy, t.x - sx) - sub.a), -rate * dt, rate * dt);
  };
  if (sub.st === 0) {
    if (sub.cd > 0) return;
    // prefer capitals and haulers, then fighters
    const n = nearestHostileTo(w, s.team, sx, sy, BEAM.range, true) ?? nearestHostileTo(w, s.team, sx, sy, BEAM.range * 0.7, false);
    if (!n) return;
    sub.tgt = n.id;
    sub.a = Math.atan2(n.y - sy, n.x - sx);
    sub.st = 1;
    sub.stT = BEAM.charge;
    ev.push({ t: 'beam', id: s.id, sub: sub.id, phase: 'charge' });
  } else if (sub.st === 1) {
    track(BEAM.chargeTrack);
    sub.stT -= dt;
    if (sub.stT <= 0) { sub.st = 2; sub.stT = BEAM.fire; ev.push({ t: 'beam', id: s.id, sub: sub.id, phase: 'fire' }); }
  } else {
    track(BEAM.fireTrack);
    const c = Math.cos(sub.a), n = Math.sin(sub.a);
    for (const o of w.ships) {
      if (o.dead || o.team === s.team) continue;
      // distance from the ship to the beam segment
      const px = o.x - sx, py = o.y - sy, along = cl(px * c + py * n, 0, BEAM.range);
      const d = Math.hypot(px - c * along, py - n * along);
      if (d < hitR(o) + BEAM.width / 2) hurt(o, BEAM.dps * dt, s.id, ev, { x: sx + c * along, y: sy + n * along }, 'beam');
    }
    sub.stT -= dt;
    if (sub.stT <= 0) { sub.st = 0; sub.cd = BEAM.cooldown; }
  }
}

/** World position of a carrier's touchdown spot on the runway. */
export const bayPos = (c: Ship): [number, number] => subPos(c, BAY);

/** Friendly fighters slowed down on a carrier's landing stretch have landed: repaired, refuelled, rearmed. */
export function runBay(w: World, c: Ship, dt: number, ev: SimEvent[]): void {
  const A = SHIPS[c.kind].len! / 2;
  for (const s of w.ships) {
    if (s.dead || s.team !== c.team || isCapital(s)) continue;
    const lx = s.deck === c.id ? local(c, s.x, s.y)[0] : NaN;
    const inside = lx >= BAY.land[0] * A && lx <= BAY.land[1] * A && Math.hypot(s.vx - c.vx, s.vy - c.vy) < BAY.maxRelSpeed;
    // drifting off the stretch and back on is the same landing: `again` keeps the deck crew from repeating themselves
    if (inside && !s.inBay) ev.push({ t: 'bay', id: s.id, ...(w.t - (s.bayT ?? -Infinity) < BAY.quiet ? { again: true } : {}) });
    s.inBay = inside;
    if (!inside) continue;
    s.bayT = w.t;
    const k = SHIPS[s.kind];
    s.hull = Math.min(k.hull, s.hull + BAY.hull * dt);
    s.shield = Math.min(k.shield, s.shield + BAY.shield * dt);
    s.ab = Math.min(100, s.ab + 30 * dt);
    // rearm one missile and one flare every few seconds, timed off world time so it stays deterministic
    if (Math.floor(w.t / BAY.rearmEvery) !== Math.floor((w.t - dt) / BAY.rearmEvery)) {
      s.mis = Math.min(maxMissiles(s), s.mis + 1);
      s.cms = Math.min(k.cms, s.cms + 1);
    }
  }
}

/** Missile launches a ship can carry: its loadout's count for the player, its class's otherwise. */
export const maxMissiles = (s: Ship): number => (s.msl ? MISSILES[s.msl].count : SHIPS[s.kind].mis);
