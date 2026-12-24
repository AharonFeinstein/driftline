// Mission scripting. A mission is plain data: spawn groups, objectives, and triggers
// ("when this condition holds, do these actions"). The engine below evaluates triggers each step.
// Mission *state* lives in Game.mission (JSON); the definition is looked up by id.
import { rnd } from '../sim/math';
import { subAlive } from '../sim/targets';
import type { ShipKind, SimEvent, SubKind, Team, WingOrder, World } from '../sim/types';
import { jumpIn } from '../sim/jump';
import { freshSeed } from '../sim/capital';
import { convoyLead } from '../ai/pilot';
import { ROCK } from '../sim/tuning';
import { makeAce, maxHull, spawnShip } from '../sim/world';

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
  /** what it goes back to when an ordered target is gone (default 'auto') */
  rest?: WingOrder;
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
  /** scale this ship's hull (e.g. a sturdier survey ship) */
  hullMult?: number;
  /** its shots do this share of their damage (training rounds) */
  soft?: number;
  /** convoy V formation slot (m behind, m beside the lead): see Ship.vee */
  vee?: [number, number];
  /** escort fighter guarding this group (Ship.escort) */
  escort?: string;
  /** what an enemy in a raid goes for (Ship.hunt) */
  hunt?: 'convoy' | 'escorts';
  /** arrives by jumping in (a rift opens, then it races in) */
  jump?: boolean;
  /** only spawned with at least this many human pilots (co-op waves grow with the team) */
  minPilots?: number;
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
  | { t: 'flag'; name: string; secs?: number }
  /** the option picked on the briefing card (see MissionDef.choice) */
  | { t: 'choice'; is: string }
  /** an outcome carried over from an earlier mission (see the `story` action) */
  | { t: 'story'; key: string; is: string }
  /** a named ship is below this fraction of its hull */
  | { t: 'hullBelow'; name: string; frac: number }
  /** a V-formation group's lead has passed this many waypoints of its route */
  | { t: 'wp'; group: string; atLeast: number }
  /** fewer than `than` ships of the group are left in space (a wave is as good as beaten) */
  | { t: 'fewer'; group: string; than: number }
  /** any ship of team `team` (default the enemy, 1), or of group `of`, is within r of the group's lead */
  | { t: 'hostileNear'; group: string; r: number; team?: number; of?: string };

export interface ChatLine { who: string; text: string; secs: number }

export type Action =
  | { t: 'say'; who: string; text: string; delay?: number }
  /**
   * Radio talk that must never get in the way of an instruction: one line after another, starting `after` s from now
   * (and after any talk still going). `secs`: how long the line takes to say. Lines not yet begun when the next `stage`
   * starts (or on `hush`) are dropped, or with `carry` wait that long (s) for the instruction to be said.
   */
  | { t: 'chat'; lines: ChatLine[]; after?: number }
  | { t: 'hush'; carry?: number }
  /**
   * Spawn a group. `rel`: place it relative to the lead ship of this group (or a ship of this name): the specs'
   * x is metres ahead of it, y metres to its left (+) / right, a is the heading relative to its own.
   */
  | { t: 'spawn'; group: string; rel?: string }
  /** set the cruising speed of a group's ships on their route (0: all stop, hold position) */
  | { t: 'speed'; group: string; speed: number }
  /** replacements: every AI fighter of the start group that's been lost launches again from this carrier's runway */
  | { t: 'relaunch'; from: string }
  /** the AI wing goes over to this order by itself (the pilot can still order otherwise) */
  | { t: 'wing'; mode: WingOrder }
  /** every ship of the group jumps out (each counts as arrived) */
  | { t: 'jumpOut'; group: string }
  /** a big HUD warning, with the count and distance of `group`'s ships from `from`'s lead (clear: no text) */
  | { t: 'alert'; text?: string; group?: string; from?: string }
  | { t: 'objective'; id: string; state: ObjectiveState }
  | { t: 'win'; text: string }
  | { t: 'lose'; text: string }
  /** a nav point the HUD shows (omit x/y to clear it) */
  | { t: 'nav'; x?: number; y?: number; r?: number; label?: string }
  /** set a flag (time-stamped) */
  | { t: 'flag'; name: string }
  /** start a tutorial step: logs the time (for the debrief), sets flag `name`, resets the `did` counts, clears the hint */
  | { t: 'stage'; name: string; /** what to do with talk left over (see `chat`) */ carry?: number }
  /**
   * Show which control to use: the phone button flashes, keyboard/controller get a pulsing key label by the
   * ship. `n` + `act`: show progress ("1 / 2"). `secs`: a short flash over the step's own hint. No ctl: clear.
   */
  | { t: 'hint'; ctl?: string; n?: number; act?: Act; secs?: number }
  /** record an outcome for later missions (kept on the device) */
  | { t: 'story'; key: string; value: string }
  /** send a named ship along a route (e.g. a crippled ship whose engines come back) */
  | { t: 'route'; name: string; route: [number, number][]; speed?: number };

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
  /** said over the radio when the player is shot down (voiced) */
  losePlayerSay?: { who: string; text: string };
  /** main-menu grouping and one-line description */
  menu: { group: 'Training' | 'Missions'; blurb: string };
  /** also offered as a co-op mission (the host picks it); its player spec is where the pilots start */
  coop?: boolean;
  /** training: the debrief shows step times and accuracy (for tuning) */
  training?: boolean;
  /** asteroid fields: `n` rocks of radius min..max scattered in a disc, kept clear of `clear` points */
  rocks?: { x: number; y: number; r: number; n: number; min: number; max: number; clear?: [number, number, number][]; drift?: number }[];
  /** move the planet for this mission */
  planet?: { x: number; y: number };
  /**
   * A decision on the briefing card. The pick spawns group `start_<option id>` next to `start`, can be
   * tested with the `choice` condition, and is remembered as story key `<id>`.
   */
  choice?: { id: string; title: string; options: { id: string; label: string; blurb: string }[] };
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
  /** AI wingmen who didn't eject in time: the carrier can't relaunch them (`relaunch`) */
  gone?: string[];
  kills: number;
  /** tutorial support */
  flags: Record<string, number>;
  count: Partial<Record<Act, number>>;
  base: Partial<Record<Act, number>>;
  nav?: { x: number; y: number; r: number; label: string };
  /** a HUD warning (Action alert) */
  alert?: { text: string; group?: string; from?: string };
  /** steps started: name and time */
  log: { name: string; t: number }[];
  /** tutorial: the control to point out now (see the `hint` action), and a short-lived one over it */
  hint?: { ctl: string; n?: number; act?: Act };
  flash?: { ctl: string; until: number };
  /** for tuning: player shots, hits, damage taken */
  stats: { shots: number; hits: number; taken: number };
  /** the briefing pick, outcomes from earlier missions, and outcomes this mission records */
  choice?: string;
  known: Record<string, string>;
  story: Record<string, string>;
}

export function newMissionState(def: MissionDef): MissionState {
  return {
    id: def.id, status: 'active', endText: '',
    objectives: Object.fromEntries(def.objectives.map((o) => [o.id, 'open' as ObjectiveState])),
    fired: def.triggers.map(() => false), arrived: {}, lost: {}, dead: [], kills: 0,
    flags: {}, count: {}, base: {}, log: [], stats: { shots: 0, hits: 0, taken: 0 }, known: {}, story: {},
  };
}

export interface SpawnOpts {
  /** human pilots in the game (specs with a higher `minPilots` are left out) */
  pilots?: number;
  /** place the specs in this frame (x ahead along a, y beside), see the `spawn` action's `rel` */
  frame?: { x: number; y: number; a: number };
  /** where jump events go */
  ev?: SimEvent[];
  /** leave out the player spec (co-op spawns its pilots itself) */
  noPlayer?: boolean;
}

/** Spawn a group. Returns the player's ship id if the group contains the player. */
export function spawnGroup(w: World, specs: SpawnSpec[], o: SpawnOpts = {}): number | undefined {
  let pid: number | undefined;
  const F = o.frame, c = F ? Math.cos(F.a) : 1, n = F ? Math.sin(F.a) : 0;
  for (const p of specs) {
    if ((p.minPilots ?? 1) > (o.pilots ?? 1) || (p.player && o.noPlayer)) continue;
    const x = F ? F.x + c * p.x - n * p.y : p.x, y = F ? F.y + n * p.x + c * p.y : p.y;
    const s = spawnShip(w, p.kind, p.team, x, y, F ? F.a + p.a : p.a, p.name);
    s.ai = p.player ? false : p.ai ?? true;
    if (p.group) s.group = p.group;
    if (p.route) { s.route = p.route.map(([x, y]) => [x, y]); s.wp = 0; }
    if (p.speed !== undefined) s.routeSpeed = p.speed;
    if (p.slot !== undefined) s.slot = p.slot;
    if (p.mode) s.mode = p.mode;
    if (p.rest) s.rest = p.rest;
    if (p.trail) { s.trail = p.trail; s.trailDist = p.trailDist ?? 1200; }
    if (p.minHull !== undefined) s.minHull = p.minHull;
    if (p.ace) makeAce(s);
    if (p.hullMult) { s.hm = p.hullMult; s.hull = maxHull(s); }
    if (p.player) { pid = s.id; s.assist = false; } // the player's one flight mode (AI pilots keep assist)
    if (p.soft !== undefined) s.soft = p.soft;
    if (p.vee) s.vee = [p.vee[0], p.vee[1]];
    if (p.escort) s.escort = p.escort;
    if (p.hunt) s.hunt = p.hunt;
    if (p.jump) jumpIn(s, o.ev ?? []);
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
    case 'choice': return m.choice === c.is;
    case 'story': return (m.story[c.key] ?? m.known[c.key]) === c.is;
    case 'hullBelow': {
      const s = w.ships.find((x) => x.name === c.name);
      return !!s && s.hull < maxHull(s) * c.frac;
    }
    case 'wp': return (convoyLead(w, c.group)?.wp ?? 0) >= c.atLeast;
    case 'fewer': return w.ships.filter((s) => s.group === c.group && !s.dead).length < c.than;
    case 'hostileNear': {
      const L = convoyLead(w, c.group), team = c.team ?? 1;
      return !!L && w.ships.some((s) => (c.of ? s.group === c.of : s.team === team) && !s.dead && (s.x - L.x) ** 2 + (s.y - L.y) ** 2 < c.r * c.r);
    }
  }
}

/** Scatter a mission's asteroid fields (seeded, so the same game seed gives the same field). */
export function placeRocks(w: World, def: MissionDef): void {
  if (!def.rocks) return;
  const rocks = (w.rocks = w.rocks ?? []), fields = (w.rockFields = w.rockFields ?? []);
  for (const f of def.rocks) {
    const fi = fields.length, da = rnd(w) * Math.PI * 2, v = f.drift ?? ROCK.drift;
    fields.push({ x: f.x, y: f.y, r: f.r, vx: Math.cos(da) * v, vy: Math.sin(da) * v });
    for (let tries = 0, made = 0; made < f.n && tries < f.n * 30; tries++) {
      const a = rnd(w) * Math.PI * 2, d = Math.sqrt(rnd(w)) * f.r, r = f.min + rnd(w) * (f.max - f.min);
      const x = f.x + Math.cos(a) * d, y = f.y + Math.sin(a) * d;
      if (f.clear?.some(([cx, cy, cr]) => Math.hypot(x - cx, y - cy) < cr + r)) continue;
      if (rocks.some((o) => Math.hypot(x - o.x, y - o.y) < o.r + r + 60)) continue;
      rocks.push({ x: Math.round(x), y: Math.round(y), r: Math.round(r), seed: freshSeed(w, Math.floor(rnd(w) * 1e6)), f: fi });
      made++;
    }
  }
}
