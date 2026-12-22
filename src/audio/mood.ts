// Which music suits the moment: calm flying, a dogfight, or something big (a capital ship, a station, Vesk).
import { isCapital } from '../sim/targets';
import type { World } from '../sim/types';

export type Mood = 'calm' | 'battle' | 'boss';
/** `near`: enemies this close (m) start it. `hold`: it plays on this long (s) after the last of them, so it doesn't flicker. */
export const MOOD: Record<'battle' | 'boss', { near: number; hold: number }> = { battle: { near: 2600, hold: 7 }, boss: { near: 3800, hold: 10 } };
export interface MoodState { mood: Mood; until: number }

/** What's near the pilot now. Practice drones that don't fight don't count; a capital ship always does. */
export function around(w: World, pid: number): Mood | undefined {
  const p = w.ships.find((s) => s.id === pid);
  if (!p) return undefined;
  let mood: Mood = 'calm';
  for (const s of w.ships) {
    if (s.dead || s.team === p.team) continue;
    const d = Math.hypot(s.x - p.x, s.y - p.y), big = isCapital(s);
    if ((big || s.ace) && d < MOOD.boss.near) return 'boss';
    if (!big && s.ai && d < MOOD.battle.near) mood = 'battle';
  }
  return mood;
}

/** The next mood at time `now` (s, any steady clock). Goes up at once, comes down after the hold. */
export function nextMood(m: MoodState, w: World, pid: number, now: number): MoodState {
  const a = around(w, pid) ?? m.mood, rank = { calm: 0, battle: 1, boss: 2 };
  if (a !== 'calm' && rank[a] >= rank[m.mood]) return { mood: a, until: now + MOOD[a].hold };
  if (now < m.until) return m;
  return a === 'calm' ? { mood: 'calm', until: 0 } : { mood: a, until: now + MOOD[a].hold };
}
