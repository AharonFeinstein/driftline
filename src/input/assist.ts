// Phone pilot assists: auto-target, auto-fire, one-tap missiles, auto-flares. Client-side helpers that
// only produce Command fields (tgt, fire, missile, cm, gimbal), so they work the same over the network.
import { lead, wrapA } from '../sim/math';
import { isCapital, targetOf } from '../sim/targets';
import { GIMBAL } from '../sim/tuning';
import type { Command, Ship, World } from '../sim/types';
import { gunSpec } from '../sim/step';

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
  /** auto-fire: off for now (owner); when on, fires within this fraction of gun range */
  autoFire: false,
  fireRange: 0.85,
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
}

export const newAssist = (): AssistState => ({ next: 0, armed: 0 });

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
  c.gimbal = true;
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
  // auto-fire: target in gun range and inside the gimbal cone
  if (t) {
    const G = gunSpec(p), L = lead(p, t, G.speed), off = Math.abs(wrapA(Math.atan2(L.y - p.y, L.x - p.x) - p.a));
    const d = Math.hypot(t.x - p.x, t.y - p.y) - (t.sub ? 0 : t.r);
    if (ASSIST.autoFire && off < GIMBAL.cone && d < G.speed * G.life * ASSIST.fireRange) c.fire = true;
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

