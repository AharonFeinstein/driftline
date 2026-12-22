// Smooth motion on any screen. The game steps at a fixed 60 Hz, but the screen may draw at 120 Hz (MacBooks) or just
// out of step with it, and the camera moves on every frame: a ship drawn where the last step left it shakes against
// the view (a blurry double image at speed). So each frame is drawn with everything carried on by the time since the
// last step, at the pace of that step. Drawing only: `during` puts the exact numbers back before the game steps on.
import { wrapA } from '../sim/math';
import { STEP } from '../sim/step';
import type { World } from '../sim/types';

/** Further than this in one step (m) is a teleport (respawn, a jump starting), not motion; a jump in peaks near 190. */
const TELEPORT = 250;

interface Pose { x: number; y: number; a: number; subs?: number[] }
/** where a ship was after the last step, and how far that step moved it */
interface Track { at: Pose; by: Pose }

export class Smooth {
  private tracks = new Map<number, Track>();
  private t = -1;

  /** After every game step: how far each ship moved in it. By id: co-op builds new ship objects every step. */
  note(w: World): void {
    if (w.t < this.t) this.tracks.clear(); // another game
    this.t = w.t;
    const next = new Map<number, Track>();
    for (const s of w.ships) {
      const at: Pose = { x: s.x, y: s.y, a: s.a, subs: s.subs?.map((p) => p.a) }, was = this.tracks.get(s.id)?.at;
      const by: Pose = !was ? { x: s.vx * STEP, y: s.vy * STEP, a: s.va * STEP }
        : { x: at.x - was.x, y: at.y - was.y, a: wrapA(at.a - was.a), subs: at.subs?.map((a, i) => wrapA(a - (was.subs?.[i] ?? a))) };
      if (Math.hypot(by.x, by.y) > TELEPORT) by.x = by.y = by.a = 0;
      next.set(s.id, { at, by });
    }
    this.tracks = next;
  }

  reset(): void { this.tracks.clear(); this.t = -1; }

  /** Run `draw` with ships and shots moved on by `lead` seconds (0..STEP) since the last step, then put them back. */
  during(w: World, lead: number, draw: () => void): void {
    const k = lead / STEP, ships = w.ships, shots = w.shots;
    const s0 = ships.map((s) => [s.x, s.y, s.a]), p0 = ships.map((s) => s.subs?.map((p) => p.a)), m0 = shots.map((m) => [m.x, m.y]);
    for (const s of ships) {
      const by = this.tracks.get(s.id)?.by;
      if (!by) continue;
      s.x += by.x * k; s.y += by.y * k; s.a += by.a * k;
      if (by.subs) s.subs?.forEach((p, i) => { p.a += (by.subs![i] ?? 0) * k; });
    }
    for (const m of shots) { m.x += m.vx * lead; m.y += m.vy * lead; }
    try { draw(); } finally {
      ships.forEach((s, i) => { [s.x, s.y, s.a] = s0[i]; s.subs?.forEach((p, j) => { p.a = p0[i]![j]; }); });
      shots.forEach((m, i) => { [m.x, m.y] = m0[i]; });
    }
  }
}
