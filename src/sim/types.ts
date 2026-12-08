// Plain, JSON-serialisable simulation state. No DOM, no classes, no functions:
// the same world can run in the browser, in a Web Worker or on a Node server.

export type Team = 0 | 1;
export type ShipKind = 'fighter' | 'wing' | 'raider' | 'bomber';
export type WingOrder = 'attack' | 'form';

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
  mis: number;
  cms: number;
  /** missile lock progress in seconds */
  lock: number;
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
}

export interface Shot extends Body {
  k: 'b' | 'm';
  team: Team;
  /** owner id */
  o: number;
  dmg: number;
  life: number;
  /** missile target id, -1 for none */
  tg: number;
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
}

/** Everything a pilot (human, AI or network peer) can ask of a ship in one step. */
export interface Command {
  turn?: number;
  thrust?: number;
  strafe?: number;
  fire?: boolean;
  missile?: boolean;
  ab?: boolean;
  /** countermeasures */
  cm?: boolean;
  tgt?: number;
  /** toggle flight assist */
  ta?: boolean;
  /** power: 0 shields, 1 weapons, 2 engines, 3 balance */
  ets?: 0 | 1 | 2 | 3;
  order?: WingOrder;
  /** dodge: world-space direction (radians) of a quick velocity burst */
  dodge?: number;
}

export type SimEvent =
  | { t: 'fire'; x: number; y: number; id: number; team: Team }
  | { t: 'hit' | 'shd'; x: number; y: number; id: number; dmg: number }
  | { t: 'boom'; x: number; y: number; vx: number; vy: number; id: number; kind: ShipKind; team: Team; name: string; by: number }
  | { t: 'lock'; id: number }
  | { t: 'mis'; id: number; tg: number }
  | { t: 'cm'; x: number; y: number; id: number }
  | { t: 'pop'; x: number; y: number }
  | { t: 'order'; o: WingOrder; id: number }
  | { t: 'bump'; x: number; y: number; id: number; v: number }
  | { t: 'dodge'; x: number; y: number; id: number; a: number };
