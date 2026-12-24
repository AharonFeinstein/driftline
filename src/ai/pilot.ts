// AI pilots produce the same Command a human would. They keep their memory on the ship
// (ev, evA, jit, tgt, mode, wp), so it serialises with the world.
import { commandForVelocity, turnToward } from '../sim/flight';
import { cl, dist, lead, rnd, wrapA } from '../sim/math';
import { hitR, isCapital, isHauler, isPod, jumping, subAlive, targetOf, type Target } from '../sim/targets';
import { ACE, AVOID, BEAM, CLEAR, CONVOY, FLIGHT, DODGE, ESCORT, DODGERS, ENEMY_AI, FORM, GUN, GUNSHIP_AI, HUNT, RAIDER_SCREEN, RESCUE, ROUTE, SHIPS, STANDOFF, WARSHIP, WING_AUTO, WING_CAPITAL } from '../sim/tuning';
import type { Command, Ship, World } from '../sim/types';
import { maxHull, nearestHostile } from '../sim/world';
import { lockTime } from '../sim/step';
import { bayPos } from '../sim/capital';

/** Hold a slot behind and beside the leader, matching its velocity. */
export function formUp(s: Ship, leader: Ship): Command {
  const fx = Math.cos(leader.a), fy = Math.sin(leader.a);
  // slots further out sit further back too: a chevron (a bigger wing doesn't stack up in one line)
  const ox = -FORM.back * Math.max(1, Math.abs(s.slot)), oy = FORM.side * (s.slot || 1);
  const tx = leader.x + fx * ox - fy * oy, ty = leader.y + fy * ox + fx * oy;
  const ex = tx - s.x, ey = ty - s.y, e = Math.hypot(ex, ey);
  // a faster leader (yours is, flat out or boosting) isn't left to run off: match the speed, and some more to catch up
  const cruise = SHIPS[s.kind].cruise, lv = Math.hypot(leader.vx, leader.vy), top = Math.max(cruise, lv > cruise * 0.8 ? lv + FORM.catchUp : 0);
  let vx = leader.vx + ex * FORM.gain, vy = leader.vy + ey * FORM.gain;
  const v = Math.hypot(vx, vy);
  if (v > top) { vx *= top / v; vy *= top / v; }
  const face = e > 250 ? Math.atan2(vy, vx) : leader.a, pace = top / cruise;
  return { turn: turnToward(s, face), ...commandForVelocity(s, vx, vy, pace), ab: e > 700 || (!!leader.abOn && pace > FLIGHT.afterburner.speed), ...(pace > 1 ? { pace } : {}) };
}

/**
 * The ship leading a V-formation group: its front-most live member (largest `vee` x, then nearest the centre line)
 * that can still fly (one with its engines shot out drifts and is left behind).
 */
export function convoyLead(w: World, group: string): Ship | undefined {
  let best: Ship | undefined;
  for (const o of w.ships) {
    if (o.dead || o.group !== group || !o.vee || o.jout !== undefined || crippled(o)) continue;
    if (!best || o.vee[0] > best.vee![0] || (o.vee[0] === best.vee![0] && Math.abs(o.vee[1]) < Math.abs(best.vee![1]))) best = o;
  }
  return best;
}

/** A ship whose engines are all shot out: dead in space (step.ts). */
const crippled = (s: Ship): boolean => !!s.subs?.some((x) => x.kind === 'engine') && !s.subs.some((x) => x.kind === 'engine' && x.hp > 0);

/**
 * A convoy ship in V formation: the lead flies the route; the others hold their slot relative to it (the slots
 * keep their shape when the lead is lost: the next one forward takes over the route from where it was).
 */
export function convoyThink(w: World, s: Ship): Command {
  const L = convoyLead(w, s.group!);
  if (!L || L === s) return s.route ? followRoute(s).cmd : {};
  s.wp = L.wp;
  const c = Math.cos(L.a), n = Math.sin(L.a), ox = s.vee![0] - L.vee![0], oy = s.vee![1] - L.vee![1];
  const tx = L.x + c * ox - n * oy, ty = L.y + n * ox + c * oy, ex = tx - s.x, ey = ty - s.y, e = Math.hypot(ex, ey);
  let vx = L.vx + ex * CONVOY.gain, vy = L.vy + ey * CONVOY.gain;
  const cap = SHIPS[s.kind].cruise * CONVOY.catchUp, v = Math.hypot(vx, vy);
  if (v > cap) { vx *= cap / v; vy *= cap / v; }
  const face = e > 300 && v > 10 ? Math.atan2(vy, vx) : L.a;
  return { turn: turnToward(s, face), ...commandForVelocity(s, vx, vy) };
}

/** An escort fighter with nothing to fight: a station round the convoy lead (spread by slot), matching its speed. */
export function escortUp(s: Ship, leader: Ship): Command {
  const a = leader.a + (s.slot || 1) * 0.9, r = ESCORT.radius + Math.abs(s.slot) * 40;
  const tx = leader.x + Math.cos(a) * r, ty = leader.y + Math.sin(a) * r, ex = tx - s.x, ey = ty - s.y, e = Math.hypot(ex, ey);
  const cruise = SHIPS[s.kind].cruise;
  let vx = leader.vx + ex * ESCORT.gain, vy = leader.vy + ey * ESCORT.gain;
  const v = Math.hypot(vx, vy);
  if (v > cruise) { vx *= cruise / v; vy *= cruise / v; }
  return { turn: turnToward(s, e > 200 ? Math.atan2(vy, vx) : leader.a), ...commandForVelocity(s, vx, vy), ab: e > 1200 };
}

/** Follow `route` at `routeSpeed`; hold position once past the last waypoint. Returns true at the end. */
export function followRoute(s: Ship): { cmd: Command; done: boolean } {
  const route = s.route!;
  let i = s.wp ?? 0;
  while (i < route.length && Math.hypot(route[i][0] - s.x, route[i][1] - s.y) < ROUTE.reach) i++;
  s.wp = i;
  if (i >= route.length) return { cmd: { turn: 0 }, done: true };
  const [tx, ty] = route[i], a = Math.atan2(ty - s.y, tx - s.x), sp = s.routeSpeed ?? SHIPS[s.kind].cruise;
  return { cmd: { turn: turnToward(s, a), ...commandForVelocity(s, Math.cos(a) * sp, Math.sin(a) * sp) }, done: false };
}

/** Nearest hostile capital ship (for bombers, and for wing orders aimed at capitals). */
function nearestCapital(w: World, s: Ship, includeHaulers: boolean): Ship | undefined {
  let best: Ship | undefined, bd = Infinity;
  for (const o of w.ships) {
    if (o.dead || o.team === s.team || !isCapital(o)) continue;
    if (jumping(o) || (!includeHaulers && isHauler(o))) continue;
    const d = dist(o, s);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

/** Nearest hostile fighter within range (raiders hunt escorts before haulers). */
function nearestFighter(w: World, s: Ship, range: number): Ship | undefined {
  let best: Ship | undefined, bd = range;
  for (const o of w.ships) {
    if (o.dead || o.team === s.team || isCapital(o) || isPod(o)) continue;
    const d = dist(o, s);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

/** Pick the part a wingman should attack for a 'disable' or 'turrets' order. */
function partFor(w: World, s: Ship, leader: Ship | undefined, mode: 'disable' | 'turrets'): number {
  const lt = leader ? targetOf(w, leader.tgt) : undefined;
  const cap = lt && lt.team !== s.team && isCapital(lt.ship) && lt.ship.subs ? lt.ship : nearestCapital(w, s, false);
  if (!cap?.subs) return -1;
  const kinds = mode === 'disable' ? ['engine'] : ['turret', 'beam'];
  const parts = cap.subs.filter((x) => subAlive(x) && kinds.includes(x.kind));
  if (!parts.length) return -1;
  // spread the wing out: each wingman takes a different part where there is more than one
  return parts[(s.slot > 0 ? 1 : 0) % parts.length].id;
}

/** Healthy enough to take on a warship's guns; otherwise regroup on the leader while shields recharge. */
const fitForCapital = (s: Ship) => s.hull > maxHull(s) * WING_CAPITAL.minHull && s.shield >= SHIPS[s.kind].shield * WING_CAPITAL.minShield;
function warshipPart(w: World, s: Ship, leader: Ship): Target | undefined {
  const cap = nearestCapital(w, leader, false);
  if (!cap?.subs || dist(cap, s) > WING_CAPITAL.range || dist(cap, leader) - hitR(cap) > WING_CAPITAL.leaderNear) return undefined;
  for (const kinds of WING_CAPITAL.order) {
    const parts = cap.subs.filter((x) => subAlive(x) && (kinds as readonly string[]).includes(x.kind));
    if (parts.length) return targetOf(w, parts[(s.slot > 0 ? 1 : 0) % parts.length].id);
  }
  return targetOf(w, cap.id);
}

/** A hostile beam is charging or firing along a line through this ship: which way to break (radians), or undefined. */
function beamDodge(w: World, s: Ship): number | undefined {
  for (const o of w.ships) {
    if (o.dead || o.team === s.team) continue;
    for (const b of o.subs ?? []) {
      if (b.kind !== 'beam' || !subAlive(b) || b.st === 0) continue;
      const c = Math.cos(o.a), n = Math.sin(o.a), bx = o.x + c * b.ox - n * b.oy, by = o.y + n * b.ox + c * b.oy;
      const dx = s.x - bx, dy = s.y - by, ca = Math.cos(b.a), sa = Math.sin(b.a), along = dx * ca + dy * sa;
      if (along < 0 || along > BEAM.range) continue;
      const side = -dx * sa + dy * ca;
      // charging at me, or firing right through me
      if ((b.st === 1 && b.tgt === s.id) || (b.st === 2 && Math.abs(side) < 160)) return b.a + (side >= 0 ? Math.PI / 2 : -Math.PI / 2);
    }
  }
  return undefined;
}

/** For an enemy with a `hunt`: the nearest ship it's after, counting each comrade already on one as extra distance. */
function sharedPrey(w: World, s: Ship): Ship | undefined {
  const on = new Map<number, number>();
  for (const e of w.ships) if (e !== s && !e.dead && e.team === s.team && e.tgt >= 0) on.set(e.tgt, (on.get(e.tgt) ?? 0) + 1);
  const pick = (convoy: boolean): Ship | undefined => {
    let best: Ship | undefined, bd = Infinity;
    for (const o of w.ships) {
      if (o.dead || o.team === s.team || isPod(o) || jumping(o) || (convoy ? !isHauler(o) : isCapital(o))) continue;
      const n = on.get(o.id) ?? 0;
      if (!o.ai && o.kind === 'fighter' && n >= HUNT.onPilot) continue; // enough on that pilot
      const d = dist(o, s) + n * HUNT.crowd;
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  };
  return pick(s.hunt === 'convoy') ?? pick(true);
}

function bestThreat(w: World, s: Ship, leader: Ship): Ship | undefined {
  const A = WING_AUTO;
  let best: Ship | undefined, bs = -Infinity;
  for (const e of w.ships) {
    if (e.dead || e.team === s.team || isCapital(e)) continue;
    const victim = w.ships.find((o) => o.id === e.tgt && o.team === s.team);
    const onOurs = !!victim && isCapital(victim), onLeader = e.tgt === leader.id;
    const dl = dist(e, leader);
    if (dl > A.leash && !onOurs) continue;
    const score = -dist(e, s) - dl * A.leaderWeight + (onOurs ? A.protect : 0) + (onLeader ? A.onLeader : 0) + (e.kind === 'bomber' ? A.bomber : 0);
    if (score > bs) { bs = score; best = e; }
  }
  return best;
}

function chooseTarget(w: World, s: Ship, leader: Ship | undefined): Target | undefined {
  let t = targetOf(w, s.tgt);
  const ours = !!leader && s.team === leader.team;
  if (ours && s.mode === 'attack' && !(t && t.team !== s.team)) s.mode = s.rest ?? 'auto'; // ordered target is gone
  if (t && t.team !== s.team && !(ours && s.mode === 'auto')) return t;
  if (s.mode === 'disable' || s.mode === 'turrets') {
    const id = partFor(w, s, leader, s.mode);
    if (id >= 0) { s.tgt = id; return targetOf(w, id); }
    s.mode = s.rest ?? 'auto';
  }
  if (ours && s.mode === 'auto') {
    // badly hurt: fall back on the leader until shields and hull look better
    if (s.hull < SHIPS[s.kind].hull * WING_AUTO.retreatHull) { s.tgt = -1; return undefined; }
    const threat = bestThreat(w, s, leader!);
    // keep the current fighter target for a while (no twitching), but drop a warship part when fighters show up
    if (t && t.team !== s.team && !t.sub && !isCapital(t.ship) && (!threat || rnd(w) > WING_AUTO.rethink)) return t;
    if (threat) { s.tgt = threat.id; return targetOf(w, threat.id); }
  }
  // bombers hunt big ships; raiders screen escorts before going for haulers; our wingmen fight fighters
  // first, then take the nearest enemy warship apart part by part (owner: they "just sit there")
  if (s.team === leader?.team && !nearestFighter(w, s, Infinity)) {
    const part = fitForCapital(s) ? warshipPart(w, s, leader!) : undefined;
    s.tgt = part ? part.id : -1;
    return part;
  }
  const pick = (s.hunt && sharedPrey(w, s)) || (s.kind === 'bomber' ? nearestCapital(w, s, true) ?? nearestHostile(w, s)
    : s.kind === 'raider' ? nearestFighter(w, s, RAIDER_SCREEN) ?? nearestHostile(w, s)
    // gunships and interceptors hunt the escort fighters, not the haulers
    : s.kind === 'gunship' || s.kind === 'interceptor' ? nearestFighter(w, s, Infinity) ?? nearestHostile(w, s)
    : s.team === leader?.team ? nearestFighter(w, s, Infinity)
    : nearestHostile(w, s));
  s.tgt = pick ? pick.id : -1;
  t = pick ? targetOf(w, pick.id) : undefined;
  return t;
}

/** A wingman about to cross over a human pilot of its side slides round them instead (CLEAR); its aim and guns don't change. */
function clearPilots(w: World, s: Ship, c: Command): Command {
  const R = c.fire === undefined && s.ev <= 0 ? CLEAR.form : CLEAR.r; // (only a fighting pilot sets fire)
  let px = 0, py = 0;
  for (const o of w.ships) {
    if (o.ai || o === s || o.dead || o.team !== s.team || o.kind !== 'fighter') continue;
    const x = s.x - o.x, y = s.y - o.y, vx = s.vx - o.vx, vy = s.vy - o.vy, vv = vx * vx + vy * vy;
    const t = vv > 1 ? cl(-(x * vx + y * vy) / vv, 0, CLEAR.ahead) : 0; // when it passes closest
    let mx = x + vx * t, my = y + vy * t, m = Math.hypot(mx, my);
    if (m >= R) continue;
    const k = 1 - m / R;
    if (m < 5) { const v = Math.sqrt(vv) || 1; mx = -vy / v; my = vx / v; m = 1; } // dead on: to one side
    px += (mx / m) * k; py += (my / m) * k;
  }
  if (!px && !py) return c;
  const cr = SHIPS[s.kind].cruise, top = cr * (c.pace ?? 1), fx = Math.cos(s.a), fy = Math.sin(s.a);
  const f = (c.thrust ?? 0) * top, l = (c.strafe ?? 0) * top * FLIGHT.assistStrafe;
  const p = CLEAR.push * cr * 2; // half way in already gets the full push
  const n = Math.hypot(px, py), g = Math.min(p * n, CLEAR.push * cr) / n;
  return { ...c, ...commandForVelocity(s, fx * f - fy * l + px * g, fy * f + fx * l + py * g, c.pace) };
}

/** If the ship is about to fly into a capital hull, steer the velocity out and away from it. */
function avoidHulls(w: World, s: Ship, c: Command): Command {
  const r = SHIPS[s.kind].r + AVOID.margin;
  const px = s.x + s.vx * AVOID.ahead, py = s.y + s.vy * AVOID.ahead;
  // asteroids: if we're headed into one, slide past it on the side we're already on
  for (const o of w.rocks ?? []) {
    const R = o.r + r;
    if (Math.min((px - o.x) ** 2 + (py - o.y) ** 2, (s.x - o.x) ** 2 + (s.y - o.y) ** 2) >= R * R) continue;
    const dx = s.x - o.x, dy = s.y - o.y, d = Math.hypot(dx, dy) || 1;
    const vx = s.vx, vy = s.vy, side = Math.sign(dx * vy - dy * vx) || 1;
    const nx = dx / d, ny = dy / d, tx = -ny * side, ty = nx * side; // outward + along the rim
    const sp = SHIPS[s.kind].cruise * 0.8;
    return { ...c, ...commandForVelocity(s, (nx * 0.6 + tx * 0.8) * sp, (ny * 0.6 + ty * 0.8) * sp), ab: false };
  }
  return c;
}

/**
 * Support ship: hang back behind a group (e.g. the carrier behind the convoy), and never come within
 * beam range (plus a margin) of a hostile warship; slide around that edge instead of pushing in.
 */
export function followTrail(w: World, s: Ship): Command {
  const group = w.ships.filter((o) => o.group === s.trail && !o.dead);
  const k = SHIPS[s.kind];
  let tx = s.x, ty = s.y;
  if (group.length) {
    let cx = 0, cy = 0, vx = 0, vy = 0;
    for (const o of group) { cx += o.x; cy += o.y; vx += o.vx; vy += o.vy; }
    cx /= group.length; cy /= group.length;
    // "behind" = against the group's travel; if they're stopped, behind relative to us
    const v = Math.hypot(vx, vy);
    const bx = v > 1 ? -vx / v : (s.x - cx) / (Math.hypot(s.x - cx, s.y - cy) || 1);
    const by = v > 1 ? -vy / v : (s.y - cy) / (Math.hypot(s.x - cx, s.y - cy) || 1);
    tx = cx + bx * (s.trailDist ?? 1200);
    ty = cy + by * (s.trailDist ?? 1200);
  }
  const keep = BEAM.range + STANDOFF.extra + k.len! / 2;
  for (const o of w.ships) {
    if (o.dead || o.team === s.team || !isCapital(o) || isHauler(o)) continue;
    const dx = tx - o.x, dy = ty - o.y, d = Math.hypot(dx, dy) || 1;
    if (d < keep) { tx = o.x + (dx / d) * keep; ty = o.y + (dy / d) * keep; }
    // if we're already too close, back straight out
    const sd = Math.hypot(s.x - o.x, s.y - o.y) || 1;
    if (sd < keep) { tx = o.x + ((s.x - o.x) / sd) * (keep + 200); ty = o.y + ((s.y - o.y) / sd) * (keep + 200); }
  }
  const ex = tx - s.x, ey = ty - s.y, e = Math.hypot(ex, ey);
  const sp = Math.min(k.cruise, e * 0.25);
  const wvx = e > 1 ? (ex / e) * sp : 0, wvy = e > 1 ? (ey / e) * sp : 0;
  return { turn: sp > 15 ? turnToward(s, Math.atan2(wvy, wvx)) : 0, ...commandForVelocity(s, wvx, wvy) };
}

/** A hostile warship (the destroyer): close in, circle the convoy, point the bow when the beam fires. */
export function warship(w: World, s: Ship): Command {
  const k = SHIPS[s.kind], W = WARSHIP;
  s.home ??= [s.x, s.y];
  s.orbit ??= rnd(w) < 0.5 ? 1 : -1;
  s.orbitT = (s.orbitT ?? W.switchMin + rnd(w) * (W.switchMax - W.switchMin)) - 1 / 60;
  if (s.orbitT <= 0) { s.orbit = -s.orbit; s.orbitT = W.switchMin + rnd(w) * (W.switchMax - W.switchMin); }
  // what to fight: the nearest big hostile (haulers, carrier), else the nearest hostile at all
  let foe: Ship | undefined, fd = Infinity;
  for (const o of w.ships) {
    if (o.dead || o.team === s.team || isPod(o)) continue;
    const d = dist(o, s) - (isCapital(o) ? 0 : 1500);
    if (d < fd) { fd = d; foe = o; }
  }
  let tx = s.home[0], ty = s.home[1];
  if (foe) {
    // a point at fighting range from the foe, rotated round it by the orbit direction
    const a = Math.atan2(s.y - foe.y, s.x - foe.x) + s.orbit * W.orbit;
    tx = foe.x + Math.cos(a) * W.range;
    ty = foe.y + Math.sin(a) * W.range;
  }
  // leash to home
  const hx = tx - s.home[0], hy = ty - s.home[1], hd = Math.hypot(hx, hy);
  if (hd > W.leash) { tx = s.home[0] + (hx / hd) * W.leash; ty = s.home[1] + (hy / hd) * W.leash; }
  const ex = tx - s.x, ey = ty - s.y, e = Math.hypot(ex, ey);
  const sp = Math.min(k.cruise, e * W.gain);
  const vx = e > 1 ? (ex / e) * sp : 0, vy = e > 1 ? (ey / e) * sp : 0;
  // facing: bow onto the beam's target while it charges/fires, else along the way it's going
  const beam = s.subs?.find((x) => x.kind === 'beam' && subAlive(x));
  const bt = beam && beam.st > 0 ? targetOf(w, beam.tgt) : undefined;
  const face = bt ? Math.atan2(bt.y - s.y, bt.x - s.x) : sp > 8 ? Math.atan2(vy, vx) : foe ? Math.atan2(foe.y - s.y, foe.x - s.x) : s.a;
  return { turn: turnToward(s, face), ...commandForVelocity(s, vx, vy) };
}

export function think(w: World, s: Ship, leader: Ship | undefined, dt: number): Command {
  if (s.rescue !== undefined) { const c = rescueThink(w, s); if (c) return c; }
  if (s.vee && s.group) return convoyThink(w, s);
  if (s.route) return followRoute(s).cmd;
  if (s.trail) return followTrail(w, s);
  if (s.kind === 'station') return { turn: 1 }; // a listening post just turns slowly
  if (isCapital(s)) return s.subs?.some((x) => x.kind === 'beam' || x.kind === 'turret') && s.team !== leader?.team ? warship(w, s) : {};
  if (s.fleeing) return flee(w, s);
  return avoidHulls(w, s, clearPilots(w, s, fighterThink(w, s, leader, dt)));
}

/**
 * Single player: fetching the downed player's pod (scooped by flying slowly over it, pods.ts), then landing it on
 * the carrier's runway. Closes fast from afar and slowly near, matching the pod's (then the carrier's) velocity.
 */
function rescueThink(w: World, s: Ship): Command | undefined {
  const pod = w.ships.find((o) => o.id === s.rescue && !o.dead);
  if (!pod) { s.rescue = undefined; return undefined; }
  let tx = pod.x, ty = pod.y, bvx = pod.vx, bvy = pod.vy, face: number | undefined;
  if (pod.tow === s.id) {
    const c = w.ships.find((o) => o.kind === 'carrier' && o.team === s.team && !o.dead);
    if (!c) return undefined;
    [tx, ty] = bayPos(c); bvx = c.vx; bvy = c.vy; face = c.a;
  }
  const ex = tx - s.x, ey = ty - s.y, e = Math.hypot(ex, ey) || 1;
  const sp = Math.min(SHIPS[s.kind].cruise, RESCUE.minSpeed + e * RESCUE.approach);
  const vx = bvx + (ex / e) * sp, vy = bvy + (ey / e) * sp;
  return { turn: turnToward(s, e < 150 && face !== undefined ? face : Math.atan2(ey, ex)), ...commandForVelocity(s, vx, vy), ab: e > 1500 };
}

/** An ace breaking off: full burn away from the fight; step.ts drops it once it's far enough. */
function flee(w: World, s: Ship): Command {
  let cx = 0, cy = 0, n = 0;
  for (const o of w.ships) if (!o.dead && o.team !== s.team) { cx += o.x; cy += o.y; n++; }
  const away = n ? Math.atan2(s.y - cy / n, s.x - cx / n) : s.a;
  return { turn: turnToward(s, away), thrust: 1, ab: true };
}

/** A hostile bolt about to pass close to this ship (for dodging), or undefined. */
function incoming(w: World, s: Ship): { vx: number; vy: number } | undefined {
  const r = SHIPS[s.kind].r * DODGERS.miss;
  for (const m of w.shots) {
    if (m.k !== 'b' || m.team === s.team) continue;
    const rx = m.x - s.x, ry = m.y - s.y, vx = m.vx - s.vx, vy = m.vy - s.vy, vv = vx * vx + vy * vy;
    if (vv < 1) continue;
    const tc = -(rx * vx + ry * vy) / vv; // time of closest approach
    if (tc < 0 || tc > DODGERS.look) continue;
    if (Math.hypot(rx + vx * tc, ry + vy * tc) < r) return m;
  }
  return undefined;
}

function fighterThink(w: World, s: Ship, leader: Ship | undefined, dt: number): Command {
  const c: Command = {};
  for (const m of w.shots) {
    if (m.k === 'm' && m.tg === s.id && (m.x - s.x) ** 2 + (m.y - s.y) ** 2 < 250 ** 2 && rnd(w) < 0.05) c.cm = true;
  }
  const friendlyWing = !!leader && s.team === leader.team;
  // get off a charging/firing beam's line (wingmen read the red warning line like the player does)
  if (s.ev <= 0) { const br = beamDodge(w, s); if (br !== undefined) { s.ev = 1.3; s.evA = br; } }
  if (friendlyWing && s.mode === 'form' && s.ev <= 0) return { ...(s.escort ? escortUp(s, leader!) : formUp(s, leader!)), cm: c.cm };

  const t = chooseTarget(w, s, leader);
  if (!t) return friendlyWing ? (s.escort ? escortUp(s, leader!) : formUp(s, leader!)) : c;

  // against a capital hull, "close" means close to its surface, not its centre
  const standoff = t.sub ? 0 : isCapital(t.ship) ? hitR(t.ship) : 0;
  const d = dist(s, t) - standoff;
  if (s.ev > 0) {
    s.ev -= dt;
    return { ...c, turn: turnToward(s, s.evA), thrust: 1, ab: s.ev > 0.6 };
  }
  const foe = !friendlyWing;
  if (d < 160 && rnd(w) < 0.04) { s.ev = 1 + rnd(w); s.evA = s.a + (rnd(w) < 0.5 ? 1.7 : -1.7); }
  if (s.hitT < 0.02 && rnd(w) < 0.12) { s.ev = 0.8; s.evA = s.a + (rnd(w) < 0.5 ? 2 : -2); }
  if (rnd(w) < 0.02) s.jit = (rnd(w) - 0.5) * (s.ace ? ACE.jitter : foe ? ENEMY_AI.jitter : 0.12);
  // interceptors and aces read incoming bolts and dodge sideways out of their path
  if (foe && (s.kind === 'interceptor' || s.ace) && (s.dcd ?? 0) <= 0 && s.ab >= DODGE.cost) {
    const bolt = incoming(w, s);
    if (bolt && rnd(w) < (s.ace ? ACE.dodgeChance : DODGERS.chance)) c.dodge = Math.atan2(bolt.vy, bolt.vx) + (rnd(w) < 0.5 ? Math.PI / 2 : -Math.PI / 2);
  }

  const L = lead(s, t, GUN.speed);
  const aim = Math.atan2(L.y - s.y, L.x - s.x) + s.jit;
  const da = Math.abs(wrapA(aim - s.a));
  c.turn = turnToward(s, aim);
  c.thrust = da < 1.3 ? (d < 260 ? 0.25 : 1) : 0.4;
  c.ab = d > 1100 && da < 0.4;
  c.fire = da < (foe ? ENEMY_AI.fireCone : 0.08) + Math.min(0.3, t.r / Math.max(60, d)) && d < (foe ? ENEMY_AI.fireRange : 820);
  c.missile = s.lock >= lockTime(s) && rnd(w) < (s.kind === 'gunship' ? GUNSHIP_AI.missile : foe ? ENEMY_AI.missile : 0.006);
  const sr = foe ? ENEMY_AI.strafeRange : 500, sa = foe ? ENEMY_AI.strafe : 0.6;
  c.strafe = d < sr ? cl(Math.sin(w.t * 0.9 + s.id) * sa, -1, 1) : 0;
  // gunships keep their distance and let missiles do the work
  if (s.kind === 'gunship') { c.thrust = d < GUNSHIP_AI.standoff * 0.8 ? -0.6 : d > GUNSHIP_AI.standoff * 1.2 ? 0.7 : 0; c.ab = false; }
  return c;
}
