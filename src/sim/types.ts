// Plain, JSON-serialisable simulation state. No DOM, no classes, no functions:
// the same world can run in the browser, in a Web Worker or on a Node server.

export type Team = 0 | 1;
export type ShipKind = 'fighter' | 'wing' | 'raider' | 'bomber' | 'interceptor' | 'gunship' | 'destroyer' | 'carrier' | 'freighter' | 'station' | 'pod' | 'transport' | 'bastion';
export type GunId = 'pulse' | 'flak' | 'rail' | 'ion';
export type MslId = 'seeker' | 'swarm' | 'torpedo';
export interface Loadout { gun: GunId; msl: MslId }
/**
 * Wing orders. auto (default): wingmen pick their own fights; attack: your target until it dies, then auto;
 * form: on your wing; disable: go for a capital's engines; turrets: strip its guns.
 */
export type WingOrder = 'auto' | 'attack' | 'form' | 'disable' | 'turrets';
export type SubKind = 'engine' | 'turret' | 'beam' | 'shieldgen' | 'mast' | 'flak';

/** A part of a capital ship that can be targeted and destroyed on its own. */
export interface Subsystem {
  /** unique across the world (shares the ship id counter), so it can be a target id */
  id: number;
  kind: SubKind;
  name: string;
  /** position in the ship's frame (nose +x) */
  ox: number;
  oy: number;
  r: number;
  hp: number;
  max: number;
  /** turret/beam aim, world radians */
  a: number;
  cd: number;
  tgt: number;
  /** beam state: 0 idle, 1 charging, 2 firing; stT = time left in that state */
  st: number;
  stT: number;
}

export interface Vec {
  x: number;
  y: number;
}

export interface Body extends Vec {
  vx: number;
  vy: number;
}

export interface Ship extends Body {
  id: number;
  kind: ShipKind;
  team: Team;
  name: string;
  /** heading (radians) and angular velocity (radians/s) */
  a: number;
  va: number;
  hull: number;
  shield: number;
  /** weapon energy and afterburner fuel, 0..100 */
  wep: number;
  ab: number;
  /** cooldowns: guns, missiles, countermeasures */
  cd: number;
  mcd: number;
  cmcd: number;
  /** which gun fires next */
  gi: number;
  /** dodge cooldown (optional so older snapshots still load) */
  dcd?: number;
  /** side the last along-the-path dodge was thrown (1 right of the velocity, -1 left) */
  dside?: number;
  /** flying with phone / mouse handling this step (set from Command.agile) */
  agile?: boolean;
  /** training: the hull never drops below this (the ship can't be destroyed) */
  minHull?: number;
  mis: number;
  cms: number;
  /** missile lock progress in seconds */
  lock: number;
  /** player loadout (AI ships leave these unset: class gun, seeker missiles) */
  gun?: GunId;
  msl?: MslId;
  /** named enemy ace: dodges, aims better, retreats when beaten */
  ace?: boolean;
  /** hull multiplier for a one-off sturdier ship (mission data) */
  hm?: number;
  /** what an AI wingman goes back to when an ordered target is gone (default 'auto') */
  rest?: WingOrder;
  /** its shots do this share of their damage (training rounds) */
  soft?: number;
  /** flying off the field (an ace breaking away); removed once far enough */
  fleeing?: boolean;
  /** current target id, -1 for none */
  tgt: number;
  /** power split in twelfths: shields, weapons, engines */
  ets: [number, number, number];
  assist: boolean;
  /** seconds since last hit */
  hitT: number;
  /** thruster output this step, -1..1, ship frame (rendering only) */
  tf: number;
  ts: number;
  abOn: boolean;
  // AI memory
  ai: boolean;
  mode: WingOrder;
  ev: number;
  evA: number;
  jit: number;
  slot: number;
  dead?: boolean;
  // capital ships, convoys, scripted movers (all optional so older snapshots load)
  subs?: Subsystem[];
  /** waypoints to follow, and the speed to do it at */
  route?: [number, number][];
  wp?: number;
  routeSpeed?: number;
  /** mission group, e.g. 'convoy' */
  group?: string;
  /** warship AI: which way it circles its target (+1/-1), seconds until it may switch, and its home point */
  orbit?: number;
  orbitT?: number;
  home?: [number, number];
  /** follow this mission group from behind (support ships like the carrier), at this distance */
  trail?: string;
  trailDist?: number;
  /** escape pod: id of the friendly ship towing it (scooped up, to be carried onto a carrier's runway) */
  tow?: number;
  /** co-op: how far behind (s) this pilot sees other ships (from Command.lag); copied onto its bolts */
  lag?: number;
  /** landed on a friendly carrier's runway this step (repairing) */
  inBay?: boolean;
  /** world time it was last being repaired there */
  bayT?: number;
  /** co-op: the callsign of the pilot this AI fighter flies with and takes orders from (unset: the whole team's) */
  wingOf?: string;
  /** single player: the id of the player's pod this AI wingman is bringing home (pods.ts lets it scoop) */
  rescue?: number;
  /** over this friendly carrier's runway, and its velocity (retro braking matches it) */
  deck?: number;
  deckV?: [number, number];
  /**
   * Jumping in (> 0: seconds left; it races in along its heading and stops at `jt`) or out (`jout`: seconds since it
   * started leaving; gone at JUMP.time). Untouchable and silent meanwhile.
   */
  jump?: number;
  jt?: [number, number];
  jout?: number;
  /** a convoy in V formation: this ship's slot (m behind, m beside) in the leader's frame; the front-most live one leads */
  vee?: [number, number];
  /** escort fighter: guards this mission group (its lead ship is its leader) instead of the human pilot */
  escort?: string;
  /** a raid on a convoy (Breakwater): this enemy goes for the haulers, or for the escort fighters; either way they spread out (HUNT) */
  hunt?: 'convoy' | 'escorts';
}

export interface Shot extends Body {
  /** b: gun bolt, m: missile, t: capital turret bolt, f: flak shell (bursts at the end of its fuse or near a fighter) */
  k: 'b' | 'm' | 't' | 'f';
  /** how far it has flown over a capital hull (shots cross the deck a little before striking it) */
  pen?: number;
  team: Team;
  /** owner id */
  o: number;
  /** missiles only: a stable id (from world.nid), so a missile is the same one from snapshot to snapshot (its sound) */
  id?: number;
  dmg: number;
  life: number;
  /** weapon that fired it (damage multipliers, missile flight); unset = plain pulse bolt / seeker */
  wp?: GunId | MslId;
  /** missile target id, -1 for none; on a gun bolt, the capital part it was aimed at (it crosses the deck to it) */
  tg: number;
  /**
   * Lag compensation (co-op): seconds the shooter's view of other ships was behind. This bolt hits fighters where
   * they were that long ago (rewound along their velocity), i.e. where the shooter saw them.
   */
  lag?: number;
}

export interface Planet extends Vec {
  r: number;
  gm: number;
  name: string;
}

export interface World {
  t: number;
  seed: number;
  nid: number;
  ships: Ship[];
  shots: Shot[];
  planet: Planet;
  /** asteroids: round obstacles that ships bounce off and shots break on (cover) */
  rocks?: Rock[];
  /** asteroid fields: each drifts as a body (vx, vy); rocks leaving its disc re-enter on the far side */
  rockFields?: RockField[];
}

export interface Rock {
  x: number;
  y: number;
  r: number;
  /** shape seed for drawing */
  seed: number;
  /** drift after breaking off a bigger rock (coasts to a stop); absent = still */
  vx?: number;
  vy?: number;
  /** damage still to take before it breaks; set on the first hit (ROCK.hp by size) */
  hp?: number;
  /** index into World.rockFields: drifts with that field and wraps round inside it */
  f?: number;
}

export interface RockField {
  x: number;
  y: number;
  r: number;
  /** the field's drift (m/s) */
  vx: number;
  vy: number;
}

/** Everything a pilot (human, AI or network peer) can ask of a ship in one step. */
export interface Command {
  turn?: number;
  thrust?: number;
  strafe?: number;
  fire?: boolean;
  /** phone / mouse handling: faster turning and harder acceleration (AGILE in tuning.ts) */
  agile?: boolean;
  missile?: boolean;
  ab?: boolean;
  /** AI wingmen in formation: top speed and thrust as a multiple of their own, to stay with a faster leader (assist only) */
  pace?: number;
  /** countermeasures */
  cm?: boolean;
  tgt?: number;
  /** power: 0 shields, 1 weapons, 2 engines, 3 balance */
  ets?: 0 | 1 | 2 | 3;
  order?: WingOrder;
  /** dodge: world-space direction (radians) you're steering; a pilot is thrown left or right of the nose (dodgeAngle) */
  dodge?: number;
  /** network pilots: how far behind (s) they see other ships, for lag-compensated hits (capped: LAG_COMP) */
  lag?: number;
}

export type SimEvent =
  | { t: 'fire'; x: number; y: number; id: number; team: Team; gun?: string }
  | { t: 'flee' | 'escaped'; id: number; name: string }
  /** a shot broke on an asteroid */
  | { t: 'rock'; x: number; y: number }
  | { t: 'rockBreak'; x: number; y: number; r: number; seed: number; vx: number; vy: number }
  /** `beam`: a beam's continuous burn (a few points every step), not a single strike */
  /** ab: the share of the hit the shield stopped (0..1, absent = none); 'shd' when it stopped most of it */
  | { t: 'hit' | 'shd'; x: number; y: number; id: number; dmg: number; by?: number; ab?: number; beam?: true }
  | { t: 'boom'; x: number; y: number; vx: number; vy: number; a: number; id: number; kind: ShipKind; team: Team; name: string; by: number; group?: string }
  | { t: 'lock'; id: number }
  | { t: 'mis'; id: number; tg: number }
  | { t: 'cm'; x: number; y: number; id: number }
  | { t: 'pop'; x: number; y: number }
  | { t: 'order'; o: WingOrder; id: number }
  | { t: 'bump'; x: number; y: number; id: number; v: number }
  | { t: 'dodge'; x: number; y: number; id: number; a: number }
  | { t: 'subDown'; x: number; y: number; id: number; sub: number; kind: SubKind; name: string; ship: string; by: number }
  | { t: 'beam'; id: number; sub: number; phase: 'charge' | 'fire' }
  | { t: 'arrive'; x: number; y: number; id: number; name: string; group?: string }
  /** landed on a carrier's runway; `again`: back within BAY.quiet s of the last repair (no chime or radio line) */
  | { t: 'bay'; id: number; again?: boolean }
  /** an escape pod was scooped up (`by` tows it), or delivered onto a carrier's runway (`rescue`) */
  | { t: 'scoop' | 'rescue'; x: number; y: number; id: number; by: number }
  /** a flak shell burst */
  | { t: 'flak'; x: number; y: number }
  /** a ship jumping: `open` the rift where it will arrive, `in` it has arrived, `out` it starts leaving */
  | { t: 'jump'; phase: 'open' | 'in' | 'out'; x: number; y: number; a: number; id: number; kind: ShipKind; r: number };
