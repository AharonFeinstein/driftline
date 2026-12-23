// Which pictures each mission, the endless modes and each intro scene draw, so they can be fetched ahead and the rest
// freed (art.ts). Worked out from the mission's own ships: a new mission needs nothing here.
import type { MissionDef } from '../game/mission';
import { SHIPS } from '../sim/tuning';
import type { ShipKind, Team } from '../sim/types';
import { allArt, isArt } from './art';
import { partSpriteName } from './parts';
import { hullNames } from './shipArt';

const PLANET = ['planet-thessaly', 'rings-thessaly'];
const ROCKS = allArt().filter((n) => n.startsWith('rock-'));

/** A ship's hull (every variant, and its battle-damaged version) and the parts on it. */
export function shipNeeds(kind: ShipKind, team: Team): string[] {
  const parts = (SHIPS[kind].subs ?? []).map((p) => partSpriteName(p.kind, team === 1) ?? '');
  return [...hullNames(kind).flatMap((n) => [n, n + '-dmg']), ...parts];
}
const list = (names: string[]) => [...new Set(names)].filter(isArt);

export function missionArt(def: MissionDef): string[] {
  const specs = Object.values(def.groups).flat();
  return list([...specs.flatMap((s) => shipNeeds(s.kind, s.team)), ...PLANET, ...(def.rocks ? ROCKS : [])]);
}

/** Skirmish and co-op Endless (campaign.ts spawnWave). */
export const ENDLESS: [ShipKind, Team][] = [['fighter', 0], ['wing', 0], ['carrier', 0], ['raider', 1], ['bomber', 1], ['interceptor', 1], ['gunship', 1]];
export const endlessArt = (): string[] => list([...ENDLESS.flatMap(([k, t]) => shipNeeds(k, t)), ...PLANET]);

/** What a game draws: its mission, or (none) the endless modes. */
export const gameArt = (def?: MissionDef): string[] => (def ? missionArt(def) : endlessArt());

/** The intro's scenes (ui/intro.ts), in order. */
const SCENES: { ships: [ShipKind, Team][]; more: string[] }[] = [
  { ships: [['freighter', 0]], more: ['gate'] },
  { ships: [['freighter', 0]], more: [...PLANET, ...ROCKS, 'driftstone', 'shard'] },
  { ships: [['freighter', 0], ['raider', 1], ['destroyer', 1], ['bomber', 1]], more: ['gate', ...PLANET] },
  { ships: [['bastion', 0], ['wing', 0], ['carrier', 0], ['freighter', 0]], more: PLANET },
  { ships: [['fighter', 0], ['wing', 0], ['raider', 1]], more: PLANET },
  { ships: [['freighter', 0]], more: [...PLANET, ...ROCKS, 'spire'] },
];
/** One scene's pictures, or (no scene) the whole intro's, the first scene's first. */
export const introArt = (scene?: number): string[] =>
  list((scene === undefined ? SCENES : [SCENES[scene]]).flatMap((s) => [...s.ships.flatMap(([k, t]) => shipNeeds(k, t)), ...s.more]));
