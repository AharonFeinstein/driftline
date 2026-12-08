// Flight model. Pure: changes only the ship passed in, so the HUD can run it ahead
// on a copy to draw the predicted path.
import { cl, wrapA } from './math';
import { FLIGHT, SHIPS } from './tuning';
import type { Command, Planet, Ship } from './types';

/** Gravity acceleration at a point. */
export function gravity(P: Planet, x: number, y: number): [number, number] {
  const dx = P.x - x, dy = P.y - y, d2 = dx * dx + dy * dy;
  if (P.gm === 0 || d2 < 1) return [0, 0];
  const d = Math.sqrt(d2), g = P.gm / d2;
  return [(dx / d) * g, (dy / d) * g];
}

/**
 * Advance one ship by dt.
 * - Rotation is rate-commanded with angular acceleration: the ship has weight, never snaps.
 * - Assist on: stick = wanted velocity in the ship's frame (cruise speed at full stick, zero when
 *   released). Thrusters chase it, gravity included, each capped by its own strength.
 * - Assist off: stick = raw thruster output. No hidden damping; only a high structural speed limit.
 * Returns the impact speed if the ship hit the planet this step, else 0.
 */
export function fly(s: Ship, c: Command, P: Planet, dt: number): number {
  const k = SHIPS[s.kind];
  const fe = s.ets[2] / 4;

  const maxTurn = k.maxTurn * (0.85 + 0.15 * fe);
  const wantVa = cl(c.turn ?? 0, -1, 1) * maxTurn;
  const step = k.angAcc * dt;
  s.va += cl(wantVa - s.va, -step, step);
  s.a = wrapA(s.a + s.va * dt);

  const fx = Math.cos(s.a), fy = Math.sin(s.a);
  const th = cl(c.thrust ?? 0, -1, 1), st = cl(c.strafe ?? 0, -1, 1);
  const eng = (0.7 + 0.3 * fe) * FLIGHT.thrustScale;
  let fwd = k.fwd * eng, rev = k.rev * eng, side = k.side * eng, cruise = k.cruise * (0.8 + 0.2 * fe);
  const AB = FLIGHT.afterburner;
  // afterburner boosts whichever way the pilot is pushing
  const ab = !!c.ab && s.ab > 1 && (th !== 0 || st !== 0);
  if (ab) { fwd *= AB.accel; rev *= AB.accel; side *= AB.accel; cruise *= AB.speed; s.ab -= AB.burn * dt; }
  else s.ab = Math.min(100, s.ab + AB.regen * dt);

  const [gx, gy] = gravity(P, s.x, s.y);
  let af: number, al: number;
  if (s.assist) {
    const wantF = th > 0 ? th * cruise : th * cruise * FLIGHT.assistReverse;
    const wantL = st * cruise * FLIGHT.assistStrafe;
    const vf = s.vx * fx + s.vy * fy, vl = -s.vx * fy + s.vy * fx;
    const gf = gx * fx + gy * fy, gl = -gx * fy + gy * fx;
    af = cl((wantF - vf) * FLIGHT.assistGain - gf, -rev, fwd);
    al = cl((wantL - vl) * FLIGHT.assistGain - gl, -side, side);
  } else {
    af = th > 0 ? th * fwd : th * rev;
    al = st * side;
  }
  s.tf = af >= 0 ? af / fwd : af / rev;
  s.ts = al / side;
  s.abOn = ab;

  s.vx += (fx * af - fy * al + gx) * dt;
  s.vy += (fy * af + fx * al + gy) * dt;
  if (!s.assist) {
    const lim = k.cruise * FLIGHT.structural * (ab ? AB.speed : 1), sp = Math.hypot(s.vx, s.vy);
    if (sp > lim) { s.vx *= lim / sp; s.vy *= lim / sp; }
  }
  s.x += s.vx * dt;
  s.y += s.vy * dt;

  const pd = Math.hypot(s.x - P.x, s.y - P.y), R = P.r + k.r;
  if (pd < R) {
    const nx = (s.x - P.x) / pd, ny = (s.y - P.y) / pd, vn = s.vx * nx + s.vy * ny;
    s.x = P.x + nx * R;
    s.y = P.y + ny * R;
    if (vn < 0) {
      s.vx -= (1 + FLIGHT.planetBounce) * vn * nx;
      s.vy -= (1 + FLIGHT.planetBounce) * vn * ny;
      return -vn;
    }
  }
  return 0;
}

/**
 * Turn command that swings the nose to `angle` and stops there without overshooting,
 * given the ship's angular acceleration (used by mouse aim, right stick and AI).
 */
export function turnToward(s: Ship, angle: number): number {
  const k = SHIPS[s.kind], da = wrapA(angle - s.a), m = Math.abs(da);
  const maxTurn = k.maxTurn * (0.85 + 0.15 * (s.ets[2] / 4));
  const rate = Math.min(maxTurn, 6 * m, Math.sqrt(2 * k.angAcc * 0.8 * m));
  return cl((Math.sign(da) * rate) / maxTurn, -1, 1);
}

/** Thrust/strafe that ask assist for a world-space velocity (used by gamepad and AI formation). */
export function commandForVelocity(s: Ship, wvx: number, wvy: number): { thrust: number; strafe: number } {
  const k = SHIPS[s.kind], fx = Math.cos(s.a), fy = Math.sin(s.a);
  const vf = wvx * fx + wvy * fy, vl = -wvx * fy + wvy * fx;
  return {
    thrust: cl(vf >= 0 ? vf / k.cruise : vf / (k.cruise * FLIGHT.assistReverse), -1, 1),
    strafe: cl(vl / (k.cruise * FLIGHT.assistStrafe), -1, 1),
  };
}

/** Run the flight model ahead on a copy of the ship: where it will be if the pilot keeps doing this. */
export function predictPath(s: Ship, c: Command, P: Planet, seconds: number, dt = 1 / 60): { x: number; y: number }[] {
  const g: Ship = { ...s, ets: [...s.ets] as [number, number, number] };
  const pts: { x: number; y: number }[] = [];
  for (let t = 0; t < seconds; t += dt) {
    if (fly(g, c, P, dt) > 0) break;
    pts.push({ x: g.x, y: g.y });
  }
  return pts;
}
