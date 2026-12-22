// Phone pilot assists: auto-target, auto-fire, one-tap missiles, auto-flares, aim help. Client-side helpers
// that only produce Command fields (tgt, fire, missile, cm, turn), so they work the same over the network.
import { turnToward } from '../sim/flight';
import { lead, wrapA } from '../sim/math';
import { isCapital, isPod, targetOf, type Target } from '../sim/targets';
import { AIM_HELP } from '../sim/tuning';
import type { Command, Ship, World } from '../sim/types';
import { gunSpec } from '../sim/step';
import { TOUCH_FACE } from './command';

export const ASSIST = {
  /** auto-target: only enemies this close */
  range: 2600,
  /** how much being off to the side counts against a target (per radian off your heading) */
  sidePenalty: 1.2,
  /** auto-target only picks enemies within this angle of the way you're heading (rad, ~60 deg) */
  cone: 1.05,
  /** capital ships count as this much further away (fighters first) */
  capitalPenalty: 1500,
  /** re-check the auto target this often (s); switch only if the new one is this much better */
  every: 0.8,
  better: 0.7,
  /** auto-fire: off for now (owner); when on, fires within this fraction of gun range and this angle (rad) */
  autoFire: false,
  fireRange: 0.85,
  fireCone: 0.1,
  /** one-tap missile stays armed this long waiting for a lock (s) */
  armFor: 8,
  /** auto-flare when a missile aimed at you is this close (m) */
  flareAt: 380,
};

export interface AssistState {
  /** a target the pilot picked by hand: kept until it dies */
  manual?: number;
  /** seconds until the next auto-target check */
  next: number;
  /** seconds a tapped missile stays armed */
  armed: number;
  /** aim help: the steadied stick angle, and whether the nose is snapped onto the target's lead */
  aimA?: number;
  snapped?: boolean;
}

export const newAssist = (): AssistState => ({ next: 0, armed: 0 });

/** The pilot's aim-help levels, 0 (off) to 5 (pause card, saved). */
export interface AimLevels { snap: number; friction: number }
export const AIM_LEVEL_MAX = 5;

function score(p: Ship, heading: number, t: { x: number; y: number }, capital: boolean): number {
  const d = Math.hypot(t.x - p.x, t.y - p.y), off = Math.abs(wrapA(Math.atan2(t.y - p.y, t.x - p.x) - heading));
  return d * (1 + off * ASSIST.sidePenalty) + (capital ? ASSIST.capitalPenalty : 0);
}

/** The best enemy ship to fight: close, ahead (within `ASSIST.cone`), fighters before capital ships. */
export function pickTarget(w: World, p: Ship, heading: number): number | undefined {
  let best: number | undefined, bs = Infinity;
  for (const s of w.ships) {
    if (s.dead || s.team === p.team || Math.hypot(s.x - p.x, s.y - p.y) > ASSIST.range) continue;
    if (Math.abs(wrapA(Math.atan2(s.y - p.y, s.x - p.x) - heading)) > ASSIST.cone) continue;
    const v = score(p, heading, s, isCapital(s));
    if (v < bs) { bs = v; best = s.id; }
  }
  return best;
}

/**
 * Fill in the assisted parts of a phone pilot's command. `heading`: the way the pilot is steering
 * (stick direction, or the nose). `hold`: Guns is held: keep the target (don't switch mid-burst). Call once per
 * sim step.
 */
export function assist(st: AssistState, w: World, p: Ship, c: Command, heading: number, dt: number, hold = false): void {
  // target: keep a hand-picked one while it lives; otherwise pick the best and re-check now and then
  if (st.manual !== undefined && !targetOf(w, st.manual)) st.manual = undefined;
  st.next -= dt;
  const cur = targetOf(w, p.tgt);
  if (st.manual === undefined && (!cur || (st.next <= 0 && !hold))) {
    st.next = ASSIST.every;
    const best = pickTarget(w, p, heading);
    if (best !== undefined && best !== p.tgt) {
      const b = targetOf(w, best)!;
      if (!cur || score(p, heading, b, isCapital(b.ship)) < score(p, heading, cur, isCapital(cur.ship)) * ASSIST.better) c.tgt = best;
    }
  }
  const t = targetOf(w, c.tgt ?? p.tgt);
  // auto-fire (off): target in gun range and nearly on the nose
  if (t) {
    const G = gunSpec(p), L = lead(p, t, G.speed), off = Math.abs(wrapA(Math.atan2(L.y - p.y, L.x - p.x) - p.a));
    const d = Math.hypot(t.x - p.x, t.y - p.y) - (t.sub ? 0 : t.r);
    if (ASSIST.autoFire && off < ASSIST.fireCone && d < G.speed * G.life * ASSIST.fireRange) c.fire = true;
  }
  // one-tap missile: hold the trigger for it until it launches (the sim fires once locked)
  if (st.armed > 0) {
    st.armed -= dt;
    if (t && p.mis > 0) c.missile = true;
    else st.armed = 0;
  }
  // auto-flares
  if (p.cms > 0 && w.shots.some((m) => m.k === 'm' && m.tg === p.id && Math.hypot(m.x - p.x, m.y - p.y) < ASSIST.flareAt)) c.cm = true;
}


/** Aim help works on enemy fighters and picked parts in gun range, never a whole capital (strafe that). */
function aimable(p: Ship, t: Target | undefined): t is Target {
  if (!t || t.team === p.team || isPod(t.ship) || (isCapital(t.ship) && !t.sub)) return false;
  const G = gunSpec(p);
  return Math.hypot(t.x - p.x, t.y - p.y) < G.speed * G.life;
}

/** Half-angle (rad) of the snap zone around a target at `level` (0 = none): its size plus `snapPad` m per level. */
export function snapZone(p: Ship, t: Target, level: number): number {
  if (level <= 0) return 0;
  const d = Math.max(1, Math.hypot(t.x - p.x, t.y - p.y));
  return Math.min(AIM_HELP.snapMax, Math.max(level * AIM_HELP.snapMin, Math.atan((t.r + level * AIM_HELP.snapPad) / d)));
}

/**
 * Phone aim help (after buildCommand and assist): the nose still only goes where the Move stick points, but the
 * stick angle is steadied, held a little on target (friction), and if it points at the target (or at its lead
 * point) the nose aims at the lead point instead (snap) so the bolts meet it. With the stick let go, the nose is the
 * pointer: a target that is nearly on the nose is still snapped onto, so you can sit still and fire. Sets `c.turn`.
 * See AIM_HELP in tuning.ts.
 */
export function aimHelp(st: AssistState, w: World, p: Ship, c: Command, stick: [number, number], lv: AimLevels): void {
  const t = targetOf(w, c.tgt ?? p.tgt), on = aimable(p, t) ? t : undefined;
  const ta = on ? Math.atan2(on.y - p.y, on.x - p.x) : 0;
  const la = on ? (() => { const L = lead(p, on, gunSpec(p).speed); return Math.atan2(L.y - p.y, L.x - p.x); })() : 0;
  /** snapped onto the target if `pointer` is within the zone of it or of its lead point */
  const snap = (pointer: number): boolean => {
    const zone = on ? snapZone(p, on, lv.snap) : 0;
    const off = Math.min(Math.abs(wrapA(pointer - ta)), Math.abs(wrapA(pointer - la)));
    return (st.snapped = zone > 0 && off < zone * (st.snapped ? AIM_HELP.snapKeep : 1));
  };
  if (Math.hypot(stick[0], stick[1]) <= TOUCH_FACE) {
    // stick let go: the nose holds, unless the target is nearly on it
    st.aimA = undefined;
    if (snap(p.a)) c.turn = turnToward(p, la);
    return;
  }
  const raw = Math.atan2(stick[1], stick[0]);
  // steady: small moves smoothed, big ones straight through; friction slows small moves near the target
  if (st.aimA === undefined) st.aimA = raw;
  const d = wrapA(raw - st.aimA);
  if (Math.abs(d) > AIM_HELP.jump) st.aimA = raw;
  else {
    // a still thumb is smoothed (jitter), a moving one followed: full follow at `moving` rad per step
    let k = AIM_HELP.steady + (1 - AIM_HELP.steady) * Math.min(1, Math.abs(d) / AIM_HELP.moving);
    if (on && lv.friction > 0) {
      const fz = AIM_HELP.frictionZone * snapZone(p, on, lv.snap > 0 ? lv.snap : AIM_HELP.snap);
      if (Math.abs(wrapA(raw - ta)) < fz && Math.abs(d) < fz) k *= Math.max(0.1, 1 - lv.friction * AIM_HELP.frictionPer);
    }
    st.aimA = wrapA(st.aimA + d * k);
  }
  c.turn = turnToward(p, snap(st.aimA) ? la : st.aimA);
}
