// Everything the game keeps on this device (localStorage). Every read/write tolerates blocked storage.
import { AIM_HELP, DEFAULT_LOADOUT, GUNS, MISSILES, UNLOCKS } from '../sim/tuning';
import type { Loadout } from '../sim/types';
import { MISSIONS } from '../game/missions';

const KEY = {
  best: 'driftline-best',
  done: 'driftline-done',
  runs: 'driftline-training-runs',
  intro: 'driftline-intro',
  story: 'driftline-story',
  loadout: 'driftline-loadout',
  zoom: 'driftline-zoom',
  aim: 'driftline-aim',
  music: 'driftline-music',
} as const;

function read<T>(key: string, fallback: T): T {
  try {
    const s = localStorage.getItem(key);
    return s === null ? fallback : (JSON.parse(s) as T);
  } catch { return fallback; }
}
function write(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ }
}

/** The pilot's own camera zoom (pinch / wheel), 1 = as designed. */
export const loadZoom = (): number => Number(read<unknown>(KEY.zoom, 1)) || 1;
export const saveZoom = (z: number): void => write(KEY.zoom, Math.round(z * 1000) / 1000);

/** Phone aim help levels (0-5 each), set on the pause card. */
export function loadAim(): { snap: number; friction: number } {
  const a = read<{ snap?: unknown; friction?: unknown }>(KEY.aim, {});
  const lv = (v: unknown, d: number) => (typeof v === 'number' && v >= 0 && v <= 5 ? Math.round(v) : d);
  return { snap: lv(a?.snap, AIM_HELP.snap), friction: lv(a?.friction, AIM_HELP.friction) };
}
export const saveAim = (a: { snap: number; friction: number }): void => write(KEY.aim, a);

/** Music volume 0-5 (pause card), 3 = as mixed. */
export const loadMusic = (): number => { const v = read<unknown>(KEY.music, 3); return typeof v === 'number' && v >= 0 && v <= 5 ? Math.round(v) : 3; };
export const saveMusic = (v: number): void => write(KEY.music, v);

/** Best skirmish score. */
export const loadBest = (): number => Number(read<unknown>(KEY.best, 0)) || 0;
export const saveBest = (n: number): void => write(KEY.best, n);

/** Ids of missions won at least once. */
export const doneSet = (): Set<string> => new Set(read<string[]>(KEY.done, []));
export function markDone(id: string): void { const d = doneSet(); d.add(id); write(KEY.done, [...d]); }

/** Training runs (last 30), to compare step times while tuning. */
export function logTrainingRun(run: object): void {
  write(KEY.runs, [...read<unknown[]>(KEY.runs, []), run].slice(-30));
}

/** The intro has been seen (blocked storage counts as seen, so it doesn't replay every visit). */
export function seenIntro(): boolean { try { return !!localStorage.getItem(KEY.intro); } catch { return true; } }
export const markIntro = (): void => write(KEY.intro, 1);

/** Campaign outcomes from finished missions (Vesk's fate, the approach you chose...). */
export const storyKnown = (): Record<string, string> => read<Record<string, string>>(KEY.story, {});
export const addStory = (s: Record<string, string>): void => write(KEY.story, { ...storyKnown(), ...s });

/** Gear unlocked by finished missions (plus the defaults). */
export function unlocked(): Set<string> {
  const u = new Set<string>([DEFAULT_LOADOUT.gun, DEFAULT_LOADOUT.msl]);
  for (const id of doneSet()) for (const x of UNLOCKS[id] ?? []) u.add(x);
  return u;
}

/** The saved loadout, with anything not (or no longer) unlocked replaced by the default. */
export function loadout(): Loadout {
  const l: Loadout = { ...DEFAULT_LOADOUT, ...read<Partial<Loadout>>(KEY.loadout, {}) };
  const u = unlocked();
  return { gun: u.has(l.gun) && l.gun in GUNS ? l.gun : DEFAULT_LOADOUT.gun, msl: u.has(l.msl) && l.msl in MISSILES ? l.msl : DEFAULT_LOADOUT.msl };
}
export const saveLoadout = (l: Loadout): void => write(KEY.loadout, l);

/** Which mission unlocks each piece of gear, by mission title. */
export const UNLOCKED_BY: Record<string, string> = Object.fromEntries(
  Object.entries(UNLOCKS).flatMap(([id, xs]) => xs.map((x) => [x, MISSIONS[id]?.title ?? id])));

/** Display names of the gear a mission unlocks. */
export const unlockNames = (id: string): string[] =>
  (UNLOCKS[id] ?? []).map((x) => (x in GUNS ? GUNS[x as keyof typeof GUNS].name : MISSILES[x as keyof typeof MISSILES].name));
