import type { Body, Vec } from './types';

export const TAU = Math.PI * 2;

export const cl = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

export const wrapA = (a: number): number => {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
};

/** Seeded RNG kept in the world, so a run replays identically from the same commands. */
export const rnd = (w: { seed: number }): number => (w.seed = (w.seed * 16807) % 2147483647) / 2147483647;

export const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Where to aim so a projectile of speed `sp` (added to the shooter's velocity) meets the target. */
export function lead(s: Body, t: Body, sp: number): Vec {
  const rx = t.x - s.x, ry = t.y - s.y, vx = t.vx - s.vx, vy = t.vy - s.vy;
  const a = vx * vx + vy * vy - sp * sp, b = 2 * (rx * vx + ry * vy), c = rx * rx + ry * ry;
  const D = b * b - 4 * a * c;
  let tt = 0;
  if (D >= 0 && Math.abs(a) > 1e-6) {
    const r1 = (-b - Math.sqrt(D)) / (2 * a), r2 = (-b + Math.sqrt(D)) / (2 * a);
    tt = Math.min(r1 > 0 ? r1 : 1e9, r2 > 0 ? r2 : 1e9);
    if (tt > 1e8) tt = 0;
  }
  return { x: t.x + vx * tt, y: t.y + vy * tt };
}
