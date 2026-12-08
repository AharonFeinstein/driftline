// Mission scripting. A mission is plain data: spawn groups, objectives, and triggers
// ("when this condition holds, do these actions"). The engine below evaluates triggers each step.
// Mission *state* lives in Game.mission (JSON); the definition is looked up by id.
import { subAlive } from '../sim/targets';
import type { ShipKind, SubKind, Team, WingOrder, World } from '../sim/types';
import { makeAce, spawnShip } from '../sim/world';

export interface SpawnSpec {
  kind: ShipKind;
  team: Team;
  name: string;
  x: number;
  y: number;
  /** heading, radians */
  a: number;
  group?: string;
  route?: [number, number][];
  speed?: number;
  /** wingman slot (-1 left, 1 right) for friendly fighters */
  slot?: number;
  mode?: WingOrder;
  /** controlled by AI (default true except the player) */
  ai?: boolean;
  player?: boolean;
  /** follow a group from behind and stay out of the fight (e.g. the carrier) */
  trail?: string;
  trailDist?: number;
  /** training: hull never drops below this */
  minHull?: number;
  /** a named enemy ace (tougher, dodges, breaks off when beaten) */
  ace?: boolean;
}

/** Things the player does that a tutorial can wait for (counted per mission, see `did`). */
export type Act = 'dodge' | 'missile' | 'flare' | 'boost' | 'bay' | 'order' | 'kill' | 'target' | 'beamWarn';

export type Cond =
  | { t: 'time'; at: number }
  | { t: 'dead'; name: string }
  | { t: 'subDown'; ship: string; kind: SubKind }
  | { t: 'arrived'; group: string; atLeast: number }
  | { t: 'lost'; group: string; atLeast: number }
  /** no ships of the group left in space (all arrived or destroyed) */
  | { t: 'groupGone'; group: string }
  | { t: 'all'; of: Cond[] }
  | { t: 'any'; of: Cond[] }
  | { t: 'not'; of: Cond }
  /** the player is within r of a point */
  | { t: 'near'; x: number; y: number; r: number }
  /** the player is within r of a named ship's point (ox, oy in its own frame) */
  | { t: 'nearShip'; name: string; ox?: number; oy?: number; r: number }
  /** the player did something at least n times (default 1) since the last `stage` */
  | { t: 'did'; what: Act; n?: number }
  /** the player is moving slower than this (m/s) */
  | { t: 'slow'; below: number }
  /** a flag was set at least `secs` ago (default 0) */
  | { t: 'flag'; name: string; secs?: number };

export type Action =
  | { t: 'say'; who: string; text: string; delay?: number }
  | { t: 'spawn'; group: string }
  | { t: 'objective'; id: string; state: ObjectiveState }
  | { t: 'win'; text: string }
  | { t: 'lose'; text: string }
  /** a nav point the HUD shows (omit x/y to clear it) */
  | { t: 'nav'; x?: number; y?: number; r?: number; label?: string }
  /** set a flag (time-stamped) */
  | { t: 'flag'; name: string }
  /** start a tutorial step: logs the time (for the debrief), sets flag `name`, resets the `did` counts, clears the hint */
  | { t: 'stage'; name: string }
  /**
   * Show which control to use: the phone button flashes, keyboard/controller get a pulsing key label by the
   * ship. `n` + `act`: show progress ("1 / 2"). `secs`: a short flash over the step's own hint. No ctl: clear.
   */
  | { t: 'hint'; ctl?: string; n?: number; act?: Act; secs?: number };

export interface Trigger {
  when: Cond;
  do: Action[];
}

export type ObjectiveState = 'open' | 'done' | 'failed';

export interface MissionDef {
  id: string;
  title: string;
  /** shown on the briefing card, one paragraph per entry */
  briefing: string[];
  objectives: { id: string; text: string; kind: 'primary' | 'secondary' | 'bonus' }[];
  /** named spawn groups; 'start' is spawned at launch */
  groups: Record<string, SpawnSpec[]>;
  triggers: Trigger[];
  /** ends the mission as a loss if the player dies */
  losePlayerText: string;
  /** main-menu grouping and one-line description */
  menu: { group: 'Training' | 'Missions'; blurb: string };
  /** training: the debrief shows step times and accuracy (for tuning) */
  training?: boolean;
}

export interface MissionState {
  id: string;
  status: 'active' | 'won' | 'lost';
  endText: string;
  objectives: Record<string, ObjectiveState>;
  /** which triggers have fired (each fires once) */
  fired: boolean[];
  /** per group: ships that reached the end of their route, and ships destroyed */
  arrived: Record<string, number>;
  lost: Record<string, number>;
  dead: string[];
  kills: number;
  /** tutorial support */
  flags: Record<string, number>;
  count: Partial<Record<Act, number>>;
  base: Partial<Record<Act, number>>;
  nav?: { x: number; y: number; r: number; label: string };
  /** steps started: name and time */
  log: { name: string; t: number }[];
  /** tutorial: the control to point out now (see the `hint` action), and a short-lived one over it */
  hint?: { ctl: string; n?: number; act?: Act };
  flash?: { ctl: string; until: number };
  /** for tuning: player shots, hits, damage taken */
  stats: { shots: number; hits: number; taken: number };
}

export function newMissionState(def: MissionDef): MissionState {
  return {
    id: def.id, status: 'active', endText: '',
    objectives: Object.fromEntries(def.objectives.map((o) => [o.id, 'open' as ObjectiveState])),
    fired: def.triggers.map(() => false), arrived: {}, lost: {}, dead: [], kills: 0,
    flags: {}, count: {}, base: {}, log: [], stats: { shots: 0, hits: 0, taken: 0 },
  };
}

/** Spawn a group. Returns the player's ship id if the group contains the player. */
export function spawnGroup(w: World, specs: SpawnSpec[]): number | undefined {
  let pid: number | undefined;
  for (const p of specs) {
    const s = spawnShip(w, p.kind, p.team, p.x, p.y, p.a, p.name);
    s.ai = p.player ? false : p.ai ?? true;
    if (p.group) s.group = p.group;
    if (p.route) { s.route = p.route.map(([x, y]) => [x, y]); s.wp = 0; }
    if (p.speed !== undefined) s.routeSpeed = p.speed;
    if (p.slot !== undefined) s.slot = p.slot;
    if (p.mode) s.mode = p.mode;
    if (p.trail) { s.trail = p.trail; s.trailDist = p.trailDist ?? 1200; }
    if (p.minHull !== undefined) s.minHull = p.minHull;
    if (p.ace) makeAce(s);
    if (p.player) { pid = s.id; s.assist = false; } // the player's one flight mode (AI pilots keep assist)
  }
  return pid;
}

export function check(c: Cond, w: World, m: MissionState, pid = -1): boolean {
  const p = w.ships.find((s) => s.id === pid);
  switch (c.t) {
    case 'time': return w.t >= c.at;
    case 'dead': return m.dead.includes(c.name);
    case 'subDown': {
      const s = w.ships.find((x) => x.name === c.ship);
      if (!s) return m.dead.includes(c.ship);
      const parts = s.subs?.filter((x) => x.kind === c.kind) ?? [];
      return parts.length > 0 && parts.every((x) => !subAlive(x));
    }
    case 'arrived': return (m.arrived[c.group] ?? 0) >= c.atLeast;
    case 'lost': return (m.lost[c.group] ?? 0) >= c.atLeast;
    case 'groupGone': return !w.ships.some((s) => s.group === c.group);
    case 'all': return c.of.every((x) => check(x, w, m, pid));
    case 'any': return c.of.some((x) => check(x, w, m, pid));
    case 'not': return !check(c.of, w, m, pid);
    case 'near': return !!p && Math.hypot(p.x - c.x, p.y - c.y) < c.r;
    case 'nearShip': {
      const s = w.ships.find((x) => x.name === c.name);
      if (!p || !s) return false;
      const co = Math.cos(s.a), si = Math.sin(s.a), x = s.x + (c.ox ?? 0) * co - (c.oy ?? 0) * si, y = s.y + (c.ox ?? 0) * si + (c.oy ?? 0) * co;
      return Math.hypot(p.x - x, p.y - y) < c.r;
    }
    case 'did': return (m.count[c.what] ?? 0) - (m.base[c.what] ?? 0) >= (c.n ?? 1);
    case 'slow': return !!p && Math.hypot(p.vx, p.vy) < c.below;
    case 'flag': return m.flags[c.name] !== undefined && w.t - m.flags[c.name] >= (c.secs ?? 0);
  }
}
