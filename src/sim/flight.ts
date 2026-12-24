// Flight model. Pure: changes only the ship passed in, so the HUD can run it ahead
// on a copy to draw the predicted path.
import { cl, wrapA } from './math';
import { AGILE, DODGE, FLIGHT, SHIPS } from './tuning';
import type { Command, Planet, Ship } from './types';

/**
 * Gravity acceleration at a point. The planet is below the plane of play (ships fly over it), so over
 * its disc the pull eases linearly to zero at the centre instead of spiking.
 */
export function gravity(P: Planet, x: number, y: number): [number, number] {
  const dx = P.x - x, dy = P.y - y, d2 = dx * dx + dy * dy;
  if (P.gm === 0 || d2 < 1) return [0, 0];
  const d = Math.sqrt(d2), g = d >= P.r ? P.gm / d2 : (P.gm * d) / (P.r * P.r * P.r);
  return [(dx / d) * g, (dy / d) * g];
}

/**
 * Advance one ship by dt.
 * - Rotation is rate-commanded with angular acceleration: the ship has weight, never snaps.
 * - Assist on: stick = wanted velocity in the ship's frame (cruise speed at full stick, zero when
 *   released). Thrusters chase it, gravity included, each capped by its own strength.
 * - Assist off: stick = raw thruster output. No hidden damping; only a high structural speed limit.
 */
/** Turn rate and angular acceleration right now (engine power, phone handling). */
function turnStats(s: Ship): { maxTurn: number; angAcc: number } {
  const k = SHIPS[s.kind], ag = !!s.agile;
  return { maxTurn: k.maxTurn * (0.85 + 0.15 * (s.ets[2] / 4)) * (ag ? AGILE.turn : 1), angAcc: k.angAcc * (ag ? AGILE.angAcc : 1) };
}

export function fly(s: Ship, c: Command, P: Planet, dt: number): void {
  const k = SHIPS[s.kind];
  const fe = s.ets[2] / 4;
  s.agile = !!c.agile;

  const { maxTurn, angAcc } = turnStats(s);
  const wantVa = cl(c.turn ?? 0, -1, 1) * maxTurn;
  const step = angAcc * dt;
  s.va += cl(wantVa - s.va, -step, step);
  s.a = wrapA(s.a + s.va * dt);

  const fx = Math.cos(s.a), fy = Math.sin(s.a);
  const th = cl(c.thrust ?? 0, -1, 1), st = cl(c.strafe ?? 0, -1, 1);
  const eng = (0.7 + 0.3 * fe) * FLIGHT.thrustScale * (s.agile ? AGILE.accel : 1);
  let fwd = k.fwd * eng, rev = k.rev * eng, side = k.side * eng, cruise = k.cruise * (0.8 + 0.2 * fe);
  const AB = FLIGHT.afterburner;
  // afterburner boosts whichever way the pilot is pushing
  const ab = !!c.ab && s.ab > (s.abOn ? 1 : AB.relight) && (th !== 0 || st !== 0);
  if (ab) { fwd *= AB.accel; rev *= AB.accel; side *= AB.accel; cruise *= AB.speed; s.ab -= AB.burn * dt; }
  else s.ab = Math.min(100, s.ab + AB.regen * dt);
  if (s.assist && c.pace && c.pace > 1) {
    cruise = Math.max(cruise, k.cruise * c.pace);
    fwd *= c.pace; rev *= c.pace; side *= c.pace;
  }

  // capital ships hold station against gravity (their station-keeping drives aren't modelled; their
  // manoeuvring thrust is far weaker than Thessaly's pull near the surface, so they'd be captured)
  const [gx, gy] = k.len !== undefined ? [0, 0] : gravity(P, s.x, s.y);
  let af: number, al: number;
  // over a carrier deck, velocities (and so braking and assist) are measured against the carrier
  const rvx = s.vx - (s.deckV?.[0] ?? 0), rvy = s.vy - (s.deckV?.[1] ?? 0);
  const vf = rvx * fx + rvy * fy, vl = -rvx * fy + rvy * fx;
  const gf = gx * fx + gy * fy, gl = -gx * fy + gy * fx;
  if (s.assist) {
    const wantF = th > 0 ? th * cruise : th * cruise * FLIGHT.assistReverse;
    const wantL = st * cruise * FLIGHT.assistStrafe;
    af = cl((wantF - vf) * FLIGHT.assistGain - gf, -rev, fwd);
    al = cl((wantL - vl) * FLIGHT.assistGain - gl, -side, side);
  } else if (s.agile) {
    // phones and mouse: the same thrusters and slide, but the stick (cursor) asks for a speed (AGILE). A dodge gets to throw the ship first
    const N = FLIGHT.newtonian, top = k.cruise * FLIGHT.structural * (ab ? AB.speed : 1);
    fwd *= N.thrust; rev *= N.thrust; side *= N.thrust;
    const thrown = DODGE.cooldown - (s.dcd ?? 0) < DODGE.over;
    af = cl((th * top * (th < 0 ? FLIGHT.assistReverse : 1) - vf) * AGILE.chase, -rev, fwd);
    al = cl((st * top * FLIGHT.assistStrafe - vl) * (thrown ? AGILE.thrown : AGILE.side), -side, side);
  } else {
    // softened Newtonian: raw thrust; sideways slides settle unless you're strafing; a little drag along the nose
    const N = FLIGHT.newtonian;
    fwd *= N.thrust; rev *= N.thrust; side *= N.thrust;
    af = th !== 0 ? (th > 0 ? th * fwd : th * rev) : cl(-vf * N.drag, -rev, fwd);
    al = st !== 0 ? st * side : cl(-vl * N.slip, -side, side);
  }
  s.tf = af >= 0 ? af / fwd : af / rev;
  if (s.agile && !s.assist && th > 0) s.tf = Math.max(s.tf, th * 0.6); // holding speed: the engine stays lit
  s.ts = al / side;
  s.abOn = ab;

  s.vx += (fx * af - fy * al + gx) * dt;
  s.vy += (fy * af + fx * al + gy) * dt;
  if (!s.assist) {
    // a dodge may go over the limit for a moment, or at speed it would be clipped away
    const since = DODGE.cooldown - (s.dcd ?? 0), over = since < DODGE.over ? DODGE.speed * (1 - Math.max(0, since) / DODGE.over) : 0;
    const lim = k.cruise * FLIGHT.structural * (ab ? AB.speed : 1) + over, sp = Math.hypot(s.vx, s.vy);
    if (sp > lim) { s.vx *= lim / sp; s.vy *= lim / sp; }
  }
  s.x += s.vx * dt;
  s.y += s.vy * dt;
}

/**
 * Turn command that swings the nose to `angle` and stops there without overshooting,
 * given the ship's angular acceleration (used by mouse aim, right stick and AI).
 */
export function turnToward(s: Ship, angle: number): number {
  const da = wrapA(angle - s.a), m = Math.abs(da);
  const { maxTurn, angAcc } = turnStats(s);
  const rate = Math.min(maxTurn, (s.agile ? 10 : 6) * m, Math.sqrt(2 * angAcc * 0.8 * m));
  return cl((Math.sign(da) * rate) / maxTurn, -1, 1);
}

/** Thrust/strafe that ask assist for a world-space velocity (used by gamepad and AI formation). */
export function commandForVelocity(s: Ship, wvx: number, wvy: number, pace = 1): { thrust: number; strafe: number } {
  const top = SHIPS[s.kind].cruise * pace, fx = Math.cos(s.a), fy = Math.sin(s.a);
  const vf = wvx * fx + wvy * fy, vl = -wvx * fy + wvy * fx;
  return {
    thrust: cl(vf >= 0 ? vf / top : vf / (top * FLIGHT.assistReverse), -1, 1),
    strafe: cl(vl / (top * FLIGHT.assistStrafe), -1, 1),
  };
}

/** Run the flight model ahead on a copy of the ship: where it will be if the pilot keeps doing this. */
export function predictPath(s: Ship, c: Command, P: Planet, seconds: number, dt = 1 / 60): { x: number; y: number }[] {
  const g: Ship = { ...s, ets: [...s.ets] as [number, number, number] };
  const pts: { x: number; y: number }[] = [];
  for (let t = 0; t < seconds; t += dt) {
    fly(g, c, P, dt);
    g.dcd = (g.dcd ?? 0) - dt;
    pts.push({ x: g.x, y: g.y });
  }
  return pts;
}
