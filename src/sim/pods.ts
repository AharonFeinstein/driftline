// Escape pods. A downed player ejects in a pod (game rules spawn it); a wingmate who is a player (single player:
// the AI wingman sent for it) flies slowly over it to scoop it up, tows it, and lands on a friendly carrier's runway to deliver it (`rescue`):
// the game then relaunches that player in a new ship.
import { isCapital, isPod } from './targets';
import { SCOOP, SHIPS } from './tuning';
import type { Ship, SimEvent, World } from './types';

/** Tow, scoop and deliver pods. Runs after the carriers' runways have flagged who has landed (`inBay`). */
export function runPods(w: World, ev: SimEvent[], dt: number): void {
  for (const pod of w.ships) {
    if (pod.dead || !isPod(pod)) continue;
    let tug = pod.tow !== undefined ? w.ships.find((s) => s.id === pod.tow && !s.dead) : undefined;
    if (!tug) {
      pod.tow = undefined;
      tug = w.ships.find((s) => canScoop(w, s, pod));
      if (!tug) continue;
      pod.tow = tug.id;
      ev.push({ t: 'scoop', x: pod.x, y: pod.y, id: pod.id, by: tug.id });
    }
    // trail behind the tug on its line, at its speed; reeled in from where it was scooped
    const back = SHIPS[tug.kind].r + SCOOP.back, k = Math.min(1, SCOOP.reel * dt);
    const tx = tug.x - Math.cos(tug.a) * back, ty = tug.y - Math.sin(tug.a) * back;
    pod.x += tug.vx * dt + (tx - pod.x - tug.vx * dt) * k;
    pod.y += tug.vy * dt + (ty - pod.y - tug.vy * dt) * k;
    pod.vx = tug.vx;
    pod.vy = tug.vy;
    pod.a = tug.a;
    pod.va = 0;
    if (tug.inBay) {
      pod.dead = true;
      ev.push({ t: 'rescue', x: pod.x, y: pod.y, id: pod.id, by: tug.id });
    }
  }
}

/**
 * A player's ship (or the AI wingman sent for this pod: `rescue`; not a pod or capital), not already towing,
 * slow and close enough to the pod.
 */
function canScoop(w: World, s: Ship, pod: Ship): boolean {
  if (s.dead || (s.ai && s.rescue !== pod.id) || s.team !== pod.team || isPod(s) || isCapital(s)) return false;
  if (w.ships.some((o) => o.tow === s.id)) return false;
  const reach = SCOOP.reach + SHIPS[s.kind].r;
  return (s.x - pod.x) ** 2 + (s.y - pod.y) ** 2 < reach * reach && Math.hypot(s.vx - pod.vx, s.vy - pod.vy) < SCOOP.maxRel;
}
