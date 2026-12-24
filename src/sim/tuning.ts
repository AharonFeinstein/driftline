// Every feel and balance number lives here. Units: world units (~metres), seconds, radians.
import type { ShipKind, SubKind } from './types';

/**
 * Pace of the fight (owner, 2026-12-16: "slowdown the pace just a little to make it easier to navigate and
 * aim"). Fighter speeds and thrust, bolt, turret-bolt and missile speeds and the dodge kick are multiplied by
 * this; turn rates are not, so you turn just as fast while everything crosses the screen slower. Shot lifetimes
 * are divided by it, so ranges stay the same. Capital ships and haulers keep their speeds (mission timing).
 */
export const PACE = 0.85;
/**
 * Easier kills (same request: "easier to destroy enemies, and their subsystems"): the Heron's
 * guns, enemy fighters' hull and shield, enemy capital parts' hp and enemy capital hulls. Enemy guns unchanged.
 */
export const KILL = { gun: 1.25, enemyFighter: 0.8, part: 0.65, enemyCapital: 0.85 };

export interface ShipClass {
  /** collision radius */
  r: number;
  hull: number;
  shield: number;
  /** speed flight assist holds at full stick */
  cruise: number;
  /** thruster accelerations: main engine, retro, lateral */
  fwd: number;
  rev: number;
  side: number;
  /** max turn rate and how fast it is reached */
  maxTurn: number;
  angAcc: number;
  gunCd: number;
  dmg: number;
  mis: number;
  cms: number;
  pts: number;
  cls: string;
  /** hull outline, nose pointing +x */
  path: string;
  /** capital ships: hull is an ellipse len x wid (collisions, hits), and the parts it carries */
  len?: number;
  wid?: number;
  subs?: SubSpec[];
}

export interface SubSpec {
  kind: SubKind;
  name: string;
  ox: number;
  oy: number;
  r: number;
  hp: number;
}

/** Capital hulls are authored small and scaled up here (owner asked for bigger capital ships). */
export const CAPITAL_SCALE = { destroyer: 2.6, carrier: 2.8, freighter: 1.6, station: 2.4, transport: 2, bastion: 2.6 };
/** Multiply every coordinate in an SVG path (M/L/Z polygons only). */
export const scalePath = (path: string, k: number): string => path.replace(/-?\d+(\.\d+)?/g, (n) => String(+(Number(n) * k).toFixed(1)));
/** Parts move out with the hull; their size grows a bit less so they stay a precise target. */
const scaleSubs = (subs: SubSpec[], k: number, hpK = 1): SubSpec[] =>
  subs.map((p) => ({ ...p, ox: Math.round(p.ox * k), oy: Math.round(p.oy * k), r: Math.round(p.r * (1 + (k - 1) * 0.45)), hp: Math.round(p.hp * 1.15 * hpK) }));

const DESTROYER_SUBS: SubSpec[] = [
  { kind: 'beam', name: 'Beam cannon', ox: 178, oy: 0, r: 24, hp: 450 },
  { kind: 'turret', name: 'Turret 1', ox: 95, oy: -40, r: 17, hp: 220 },
  { kind: 'turret', name: 'Turret 2', ox: 95, oy: 40, r: 17, hp: 220 },
  { kind: 'turret', name: 'Turret 3', ox: -70, oy: -46, r: 17, hp: 220 },
  { kind: 'turret', name: 'Turret 4', ox: -70, oy: 46, r: 17, hp: 220 },
  { kind: 'shieldgen', name: 'Shield generator', ox: 10, oy: 0, r: 24, hp: 400 },
  { kind: 'engine', name: 'Engines', ox: -192, oy: 0, r: 32, hp: 500 },
];
const STATION_SUBS: SubSpec[] = [
  { kind: 'mast', name: 'Sensor mast', ox: 55, oy: -55, r: 26, hp: 380 },
  { kind: 'shieldgen', name: 'Shield generator', ox: -55, oy: 55, r: 24, hp: 400 },
  { kind: 'turret', name: 'Turret 1', ox: 112, oy: 0, r: 17, hp: 220 },
  { kind: 'turret', name: 'Turret 2', ox: -112, oy: 0, r: 17, hp: 220 },
  { kind: 'turret', name: 'Turret 3', ox: 0, oy: 112, r: 17, hp: 220 },
  { kind: 'turret', name: 'Turret 4', ox: 0, oy: -112, r: 17, hp: 220 },
];
// positions fit the carrier sprite (render/sprites/carrier.webp): runway down the centre line (+-66 m),
// island on the -y side amidships, engine banks either side of the open stern
const CARRIER_SUBS: SubSpec[] = [
  { kind: 'turret', name: 'Turret 1', ox: 160, oy: -52, r: 17, hp: 260 },
  { kind: 'turret', name: 'Turret 2', ox: 160, oy: 52, r: 17, hp: 260 },
  { kind: 'turret', name: 'Turret 3', ox: -90, oy: -54, r: 17, hp: 260 },
  { kind: 'engine', name: 'Port engines', ox: -238, oy: -49, r: 12, hp: 350 },
  { kind: 'engine', name: 'Starboard engines', ox: -238, oy: 49, r: 12, hp: 350 },
]

// convoy transport: one small turret on the spine, the shield generator amidships, the engine block at the stern
const TRANSPORT_SUBS: SubSpec[] = [
  { kind: 'turret', name: 'Turret', ox: 38, oy: 0, r: 12, hp: 170 },
  { kind: 'engine', name: 'Engines', ox: -80, oy: 0, r: 17, hp: 300 },
];
// Bastion-class battle carrier (the Caldan Republic's modern fleet): a spinal beam, four flak batteries for fighters,
// four point-defence turrets, the shield generator and two engine banks
const BASTION_SUBS: SubSpec[] = [
  { kind: 'beam', name: 'Beam cannon', ox: 205, oy: 0, r: 22, hp: 520 },
  { kind: 'flak', name: 'Flak 1', ox: 120, oy: -56, r: 16, hp: 280 },
  { kind: 'flak', name: 'Flak 2', ox: 120, oy: 56, r: 16, hp: 280 },
  { kind: 'flak', name: 'Flak 3', ox: -70, oy: -72, r: 16, hp: 280 },
  { kind: 'flak', name: 'Flak 4', ox: -70, oy: 72, r: 16, hp: 280 },
  { kind: 'turret', name: 'Turret 1', ox: 40, oy: -66, r: 14, hp: 230 },
  { kind: 'turret', name: 'Turret 2', ox: 40, oy: 66, r: 14, hp: 230 },
  { kind: 'turret', name: 'Turret 3', ox: -160, oy: -62, r: 14, hp: 230 },
  { kind: 'turret', name: 'Turret 4', ox: -160, oy: 62, r: 14, hp: 230 },
  { kind: 'shieldgen', name: 'Shield generator', ox: -30, oy: 0, r: 22, hp: 520 },
  { kind: 'engine', name: 'Port engines', ox: -246, oy: -36, r: 16, hp: 460 },
  { kind: 'engine', name: 'Starboard engines', ox: -246, oy: 36, r: 16, hp: 460 },
];

/** Player: Heron interceptor. Forward canards, twin tail fins, long nose. */
const HERON = 'M27 0L15-3 9-9 4-9 3-4-6-5-11-15-17-15-14-5-18-3-18 3-14 5-17 15-11 15-6 5 3 4 4 9 9 9 15 3Z';

const KITE = 'M24 0L10-3 2-4-4-13-11-13-9-4-12-3-12 3-9 4-11 13-4 13 2 4 10 3Z';

export const SHIPS: Record<ShipKind, ShipClass> = {
  fighter: { r: 15, hull: 120, shield: 80, cruise: 370, fwd: 320, rev: 290, side: 300, maxTurn: 4.6, angAcc: 30, gunCd: 0.12, dmg: 9, mis: 8, cms: 6, pts: 0, cls: 'Heron interceptor', path: HERON },
  wing: { r: 15, hull: 110, shield: 70, cruise: 340, fwd: 300, rev: 250, side: 250, maxTurn: 3.0, angAcc: 13, gunCd: 0.14, dmg: 8, mis: 4, cms: 3, pts: 0, cls: 'Kite fighter', path: KITE },
  raider: { r: 14, hull: 82, shield: 34, cruise: 340, fwd: 300, rev: 210, side: 190, maxTurn: 3.3, angAcc: 14, gunCd: 0.18, dmg: 7, mis: 2, cms: 1, pts: 100, cls: 'Ashen raider', path: 'M21 0L7-3-1-11-10-12-7-4-11 0-7 4-10 12-1 11 7 3Z' },
  destroyer: { r: Math.round(215 * CAPITAL_SCALE.destroyer), len: Math.round(430 * CAPITAL_SCALE.destroyer), wid: Math.round(112 * CAPITAL_SCALE.destroyer), hull: 3400, shield: 1100, cruise: 50, fwd: 14, rev: 10, side: 5, maxTurn: 0.1, angAcc: 0.07, gunCd: 99, dmg: 0, mis: 0, cms: 0, pts: 2000, cls: 'Pyre-class destroyer', subs: scaleSubs(DESTROYER_SUBS, CAPITAL_SCALE.destroyer, KILL.part),
    path: scalePath('M215 0L160-26 120-30 70-50-30-56-150-52-205-38-215-20-215 20-205 38-150 52-30 56 70 50 120 30 160 26Z', CAPITAL_SCALE.destroyer) },
  carrier: { r: Math.round(265 * CAPITAL_SCALE.carrier), len: Math.round(530 * CAPITAL_SCALE.carrier), wid: Math.round(111 * CAPITAL_SCALE.carrier), hull: 6000, shield: 0, cruise: 90, fwd: 16, rev: 12, side: 6, maxTurn: 0.12, angAcc: 0.08, gunCd: 99, dmg: 0, mis: 0, cms: 0, pts: 0, cls: 'Haven-class carrier', subs: scaleSubs(CARRIER_SUBS, CAPITAL_SCALE.carrier),
    path: scalePath('M265 0L230-40 150-80-200-88-265-60-265 60-200 88 150 80 230 40Z', CAPITAL_SCALE.carrier) },
  freighter: { r: 122, len: 243, wid: 83, hull: 1600, shield: 0, cruise: 70, fwd: 18, rev: 14, side: 8, maxTurn: 0.3, angAcc: 0.25, gunCd: 99, dmg: 0, mis: 0, cms: 0, pts: 0, cls: 'Ore hauler',
    path: scalePath('M76 0L62-18 30-26-60-26-76-18-76 18-60 26 30 26 62 18Z', CAPITAL_SCALE.freighter) },
  transport: { r: Math.round(92 * CAPITAL_SCALE.transport), len: Math.round(184 * CAPITAL_SCALE.transport), wid: Math.round(54 * CAPITAL_SCALE.transport), hull: 1700, shield: 0, cruise: 85, fwd: 20, rev: 16, side: 10, maxTurn: 0.28, angAcc: 0.22, gunCd: 99, dmg: 0, mis: 0, cms: 0, pts: 0, cls: 'Wayfarer transport', subs: scaleSubs(TRANSPORT_SUBS, CAPITAL_SCALE.transport),
    path: scalePath('M92 0L76-15 44-25-62-27-92-17-92 17-62 27 44 25 76 15Z', CAPITAL_SCALE.transport) },
  bastion: { r: Math.round(262 * CAPITAL_SCALE.bastion), len: Math.round(524 * CAPITAL_SCALE.bastion), wid: Math.round(213 * CAPITAL_SCALE.bastion), hull: 7500, shield: 2600, cruise: 60, fwd: 14, rev: 12, side: 6, maxTurn: 0.1, angAcc: 0.07, gunCd: 99, dmg: 0, mis: 0, cms: 0, pts: 0, cls: 'Bastion-class battle carrier', subs: scaleSubs(BASTION_SUBS, CAPITAL_SCALE.bastion),
    path: scalePath('M262 0L222-46 120-84-180-90-262-64-262 64-180 90 120 84 222 46Z', CAPITAL_SCALE.bastion) },
  // listening post: a slowly turning octagonal hub; stationary (no thrust)
  station: { r: Math.round(150 * CAPITAL_SCALE.station), len: Math.round(300 * CAPITAL_SCALE.station), wid: Math.round(300 * CAPITAL_SCALE.station), hull: 2400, shield: 900, cruise: 0, fwd: 0, rev: 0, side: 0, maxTurn: 0.03, angAcc: 0.02, gunCd: 99, dmg: 0, mis: 0, cms: 0, pts: 2500, cls: 'Ashen listening post', subs: scaleSubs(STATION_SUBS, CAPITAL_SCALE.station, KILL.part),
    path: scalePath('M139 57L57 139L-57 139L-139 57L-139 -57L-57 -139L57 -139L139 -57Z', CAPITAL_SCALE.station) },
  interceptor: { r: 13, hull: 60, shield: 36, cruise: 420, fwd: 360, rev: 280, side: 280, maxTurn: 4.4, angAcc: 22, gunCd: 0.15, dmg: 6, mis: 0, cms: 2, pts: 150, cls: 'Ashen interceptor', path: 'M22 0L10-3 4-6-2-14-8-15-5-5-12-3-12 3-5 5-8 15-2 14 4 6 10 3Z' },
  gunship: { r: 28, hull: 320, shield: 130, cruise: 210, fwd: 150, rev: 120, side: 100, maxTurn: 1.3, angAcc: 3.5, gunCd: 0.35, dmg: 10, mis: 14, cms: 3, pts: 400, cls: 'Ashen lancer gunship', path: 'M30 0L22-7 10-9 6-22-6-24-10-12-24-12-30-6-30 6-24 12-10 12-6 24 6 22 10 9 22 7Z' },
  // co-op: a downed player's escape pod. Can't be destroyed or targeted; steers a little; a wingmate tows it home
  pod: { r: 8, hull: 40, shield: 0, cruise: 70, fwd: 45, rev: 40, side: 35, maxTurn: 2.4, angAcc: 8, gunCd: 99, dmg: 0, mis: 0, cms: 0, pts: 0, cls: 'Escape pod', path: 'M9 0L6-5-6-6-9-3-9 3-6 6 6 5Z' },
  bomber: { r: 22, hull: 230, shield: 92, cruise: 250, fwd: 180, rev: 140, side: 110, maxTurn: 1.85, angAcc: 5.5, gunCd: 0.3, dmg: 14, mis: 4, cms: 2, pts: 300, cls: 'Ashen bomber', path: 'M23 0L12-8 2-9-10-20-22-14-19-6-23 0-19 6-22 14-10 20 2 9 12 8Z' },
};
// pace and kill-speed factors (PACE, KILL above), applied once here so every reader sees the same numbers
/**
 * Shields are graded (owner, 2026-12-16: "the higher shield strength, the less percent of weapons make it
 * through"): a hit drains the shield by its full damage, and the shield stops `(shield/max) ** curve` of it; the
 * rest reaches the hull. So the first shots on a fresh shield all splash off it, and as it drains more and more
 * gets through. Fighter shields are `scale` times their old size, so a fight lasts a little less long than with
 * the old all-or-nothing shields (1.5 would be even; 1.25 keeps kills a bit easier).
 */
export const SHIELD_LEAK = { curve: 0.5, scale: 1.25 };
for (const [kind, k] of Object.entries(SHIPS) as [ShipKind, ShipClass][]) {
  if (k.len === undefined) { k.cruise *= PACE; k.fwd *= PACE; k.rev *= PACE; k.side *= PACE; }
  if (kind === 'fighter') k.dmg *= KILL.gun; // the Heron only: wingmen keep theirs, so missions still need you
  if (kind === 'raider' || kind === 'interceptor' || kind === 'gunship' || kind === 'bomber') {
    k.hull = Math.round(k.hull * KILL.enemyFighter); k.shield = Math.round(k.shield * KILL.enemyFighter);
  }
  if (kind === 'destroyer' || kind === 'station') k.hull = Math.round(k.hull * KILL.enemyCapital);
  else k.shield = Math.round(k.shield * SHIELD_LEAK.scale);
}

export const FLIGHT = {
  /** how hard assist chases the wanted velocity (1/s); thrusters still cap the result */
  assistGain: 7,
  /** multiplies every ship's fwd/rev/side thrust. 2 = half the slide distance of 1 (owner asked for 50% less drift) */
  thrustScale: 2,
  /** assist: top speed backwards and sideways, as a fraction of cruise (forward is fastest) */
  assistReverse: 0.85,
  assistStrafe: 0.9,
  /** Newtonian top speed as a multiple of cruise (structural limit) */
  structural: 1.8,
  // relight: once boost runs dry it needs this much back before it lights again (held at empty it flickered
  // on and off ~12 times a second, and each one replayed the ignition sound)
  afterburner: { speed: 1.7, accel: 2.0, burn: 28, regen: 7, relight: 15 },
  /**
   * Assist off is a softened Newtonian (owner: liked assist off, but pure Newtonian was too hard to control).
   * Thrust is raw, but when you aren't strafing, sideways sliding dies away at `slip` (1/s), so after a turn
   * the ship settles into the way its nose points; with the stick centred, the retro thrusters brake
   * speed along the nose at `drag` (1/s). Both 0 = pure Newtonian. Owner: needed to be easier to stop when
   * the stick comes back to centre: drag 0.08 took ~20 s / 6.6 km from top speed; 1.5 takes ~2.4 s / <500 m
   * (assist: 0.7 s / 118 m). Then (owner: one flight mode only, and 10% easier to move around) slip, drag and
   * thrust (`thrust`, a multiplier on all three thrusters) each went up 10%.
   */
  newtonian: { slip: 1.54, drag: 1.65, thrust: 1.1 },
};

export const GUN = { speed: 950 * PACE, life: 0.9 / PACE, cost: 3 };
/**
 * Where bolts leave the hull: [forward, side] in metres from the ship's centre, alternating left/right.
 * Matched to the barrels on the ship's sprite (render/sprites; measured from the raw render). Kinds not
 * listed fire from (10, +-5) x their size (r / 15). Both guns fire straight along the nose, side by side (angled in to
 * cross at the target for a while; owner: "liked it better when the two lasers didnt converge").
 */
export const GUN_PORTS: Partial<Record<ShipKind, [number, number]>> = { fighter: [16, 14] };
/**
 * Phone and mouse handling (Command.agile): the nose follows the stick (or the cursor), so it has to come round fast.
 * Multiplies max turn rate, angular acceleration and thruster acceleration.
 * The stick is a throttle there: how far it's pushed is the share of top speed the ship goes for, and `chase` (1/s) is how
 * hard the thrusters go for it along the nose, and `side` across it (`thrown` just after a dodge, so it isn't cancelled), old momentum included. As raw thrust (before), a light push after a turn left the ship
 * flying the old way at full speed for as long as it was held (owner: "i find myself flying out of the field").
 */
export const AGILE = { turn: 1.8, angAcc: 2.2, accel: 1.5, chase: 7, side: 3, thrown: 0.6 };
/** Closest target (targets.ts): a capital ship counts as this much further away (m), so fighters come first; Target steps through fighters this close (m) before anything else. */
export const TARGETING = { capital: 1500, near: 2600 };
export const MISSILE = { dmg: 55, life: 6 / PACE, speed: 640 * PACE, accel: 520 * PACE, turn: 3.4, launch: 160 * PACE, lockTime: 1.2, lockRange: 1500, lockCone: 0.35, cooldown: 0.8 };
/** Capital-ship systems. */
export const TURRET = { range: 1150, speed: 760 * PACE, life: 1.45 / PACE, dmg: 4, cooldown: 0.7, turn: 2.2, cone: 0.12 };
export const BEAM = {
  range: 2000,
  /** charge: the warning line tracks the target; fire: the beam drags slowly after it */
  charge: 3.5, fire: 2, cooldown: 15,
  chargeTrack: 0.35, fireTrack: 0.07,
  dps: 170, width: 16,
};
/**
 * Flak batteries (Bastion carriers): shells fused to burst at the lead point of the fighter they're aimed at (or
 * when one passes within `fuse` m), hurting every enemy fighter within `burst` m: `dmg` at the centre, less
 * further out. Fired fast and scattered (`spread` rad either side, `depth` = share of the range short or long), so the
 * bursts make a rolling wall in space (owner: "battlestar galactica style"): `wallShare` of the shells, and all of them
 * while the enemy is still out of range (inside `wallFrom` m), go to that wall, `wallAt` m out toward the enemy and
 * `wallSpread` rad either side; the rest are aimed at fighters.
 */
export const FLAK = { range: 1800, speed: 640 * PACE, cooldown: 0.12, turn: 1.8, cone: 0.16, burst: 120, dmg: 36, fuse: 70, spread: 0.13, depth: 0.14, wallFrom: 4200, wallAt: 760, wallSpread: 0.55, wallShare: 0.5 };
/**
 * Jumps (owner: the fleet's arrival "should be cool"): a ship jumping in races in along its heading from `dist`
 * m back, braking hard, and stops on its spot after `time` s; a rift opens there first. Jumping out takes
 * `outTime` s, accelerating away.
 */
export const JUMP = { time: 2.2, dist: 6000, outTime: 1.8, arriveSpeed: 40 };
/**
 * Convoy in V formation: followers chase their slot at `gain` (1/s), up to `catchUp` x their cruise. Transports'
 * guns and the escort leash (`escortLeash` m from the lead transport) for escort fighters.
 */
export const CONVOY = { gain: 0.35, catchUp: 1.3 };
/** Escort fighters (Ship.escort) form up this far round the convoy lead when there's nothing to fight. */
export const ESCORT = { radius: 520, gain: 1.2 };

/**
 * Capitals with a shield generator carry a real shield (shield values in SHIPS) that recharges while the
 * generator stands; once it's destroyed the shield collapses at `collapse` per second and never comes back.
 */
export const SHIELDGEN = { regen: 25, delay: 3, collapse: 400 };
/**
 * A hit on a capital's subsystem also hurts the hull behind it: this fraction of the part's damage (through its
 * shield, like any hit), so knocking out parts visibly wrecks the ship too.
 */
export const SUB_BLEED = 0.5;
/**
 * Carrier flight deck. Friendly fighters fly onto the runway from the stern (or off the bow): over the deck
 * the hull doesn't bump them, the runway edges do. Slow down (relative to the carrier) on the painted
 * landing stretch to land: repair, refuel, rearm. Over the deck, retro braking matches the carrier's speed.
 * halfW: runway half-width for the ship's centre (m). land: landing stretch as fractions of the half-length
 * (stern -1 .. bow 1). ox/oy: the touchdown spot (nav markers point here). quiet: landing again within this
 * many seconds of the last repair plays no chime or radio line.
 */
export const BAY = {
  halfW: 52, land: [-0.92, 0.6] as const, maxRelSpeed: 110,
  ox: -Math.round(265 * CAPITAL_SCALE.carrier * 0.7), oy: 0,
  hull: 20, shield: 40, rearmEvery: 2, quiet: 10,
};
/** Lag compensation: the most a network pilot's bolts may rewind their targets (s). Fighters only. */
export const LAG_COMP = { max: 0.3 };
/**
 * Co-op escape pods. A player (not an AI) flying within `reach` m of a pod at under `maxRel` m/s relative
 * scoops it up; it trails `back` m behind on a tow line and is delivered when the tug lands on the carrier's
 * runway (BAY). `reel`: how fast (1/s) a just-scooped pod is pulled onto the line (no jump on pickup).
 */
export const SCOOP = { reach: 40, maxRel: 160, back: 34, reel: 8 };
/**
 * Single player: a downed player ejects and a wingman brings the pod home to the carrier, `count` times a game
 * (owner: twice; not in training). The rescuer closes at `minSpeed` + `approach` x distance (m/s) relative to
 * the pod, then the runway, so it arrives slowly enough to scoop and to land.
 */
export const RESCUE = { count: 2, approach: 0.8, minSpeed: 25 };
/**
 * Co-op: `perPilot`: each pilot after the first makes the waves this much bigger (2 pilots x1.5, 4 x2.5).
 * `maxPilots`: players in one game. `launchAhead`: a relaunched fighter starts this far up the runway from the
 * touchdown spot. `spacing`: m between pilots side by side at the start.
 * `eject`: in a mission that relaunches its lost fighters (Breakwater), the chance that an AI pilot got out in time; the rest
 * are gone for good.
 */
export const COOP = { eject: 0.5, perPilot: 0.5, maxPilots: 4, launchAhead: 120, spacing: 140 };

/**
 * Skirmish and co-op start calm (owner: "at least 5 seconds when starting to get orientated before first wave
 * comes in"): wave 1 jumps in `secs` after launch, `soloD` / `coopD` m ahead of the launch heading.
 */
export const OPENING = { secs: 5, soloD: 780, coopD: 900 };
/**
 * Hostile warships manoeuvre: close on their target to `range`, circle it (switching direction now and
 * then), swing the bow onto it while the beam charges and fires, and never stray more than `leash` from
 * where they started (so a mission's geometry holds).
 */
export const WARSHIP = { range: 1150, orbit: 0.55, switchMin: 20, switchMax: 40, leash: 1700, gain: 0.08 };

/** Support ships (the carrier) keep this far from any hostile warship: past its beam, plus a margin. */
export const STANDOFF = { extra: 900 };

/**
 * Top-down, a shot over a capital's hull is flying above its deck: it travels up to this far across the
 * hull and strikes the first subsystem it passes over, or the hull plating if there's none in the way.
 * Plain bolts strike the plating close to where they land (`bolt`), so a strafing run walks its hits down
 * the hull. Bolts fired at a targeted part (`aimed`) fly on across the deck to reach it, even one in the
 * middle like the shield generator.
 * A pilot's own bolts (not the AI's) do better: with a live part in line and in range they fly on over the deck, however
 * far, and hit the first one (owner: "if you are lined up with a subsystem and guns are in range, it should hit whatever
 * system is first in line"). With none in line they strike the plating as above, so strafing still tears up the hull.
 */
export const HULL_PEN = { bolt: 40, aimed: 160, missile: 60 };

/** Fighters bouncing off capital hulls. */
export const HULL_BUMP = { bounce: 0.4, dmgPerSpeed: 0.12, minDmgSpeed: 60 };

/**
 * Asteroids. Hits shallower than `glance` (normal speed / impact speed; 0.45 ~ 27 deg) slide along the rock
 * with no bounce or damage; steeper ones bounce and hurt like HULL_BUMP. Any team's bolts and missiles chip
 * rocks of radius <= maxBreakR: hp = hp100 * (r / 100)^2. A broken rock splits into 2-3 pieces of `split` x
 * its radius, thrown out at `splitSpeed` m/s and slowed by `drag` /s; pieces under `minR` are dust (gone
 * from the sim: they don't collide or stop shots).
 */
export const ROCK = {
  glance: 0.45, hp100: 400, maxBreakR: 140, split: 0.55, minR: 30, splitSpeed: 30, drag: 0.6,
  /** a field drifts as one at `drift` m/s (direction by seed), each rock +- up to `driftVar` m/s of its own */
  drift: 4, driftVar: 1.2,
};

/**
 * Quick burst of velocity; assist then brakes you back to the speed you asked for. Costs boost fuel.
 * Pilots always go left or right of the nose (owner: "it also needs to move the player left or right"): steering more than
 * `lean` (sine) to a side picks it, else it goes against a sideways slide faster than `slide` x cruise, else it alternates.
 * The throw is the same whatever the ship was doing (owner: "if im manuevring alot when i push q, its sideways effect seems
 * minimized"): a slide the other way is stopped first, and the speed limit is raised by the throw, easing back over `over` s.
 * AI ships: a dodge along a fast flight path would only hit the speed limit, so above `sideAt` x cruise and within
 * `cone` (cos of the angle) of the velocity it is thrown `sideAngle` rad off the path instead (owner: "it
 * should still throw you a bit to one side or the other"); the side follows the stick, else alternates.
 */
export const DODGE = { speed: 380 * PACE, cooldown: 1.6, cost: 15, sideAt: 0.6, cone: 0.7, sideAngle: 1.35, lean: 0.2, slide: 0.3, over: 0.7 };
export const FLARE = { cooldown: 1, spoof: 0.75 };
export const SHIELD = { delay: 1.5, regen: 9 * SHIELD_LEAK.scale };
export const WEAPON_REGEN = 16;

/**
 * Enemy pilots (owner: "the time it takes to destroy enemies is ok, but they should be better at fighting
 * back"): steadier aim, open fire a little earlier and from a wider cone, and use missiles. Measured in a
 * scripted 1v2 duel: damage they deal per second +~50%, time to kill them unchanged. (Dodging bolts and
 * harder strafing were tried: both made them much slower to kill, so they're out.)
 * Friendly wingmen keep the older numbers (jitter 0.12, missile 0.006, range 820, cone 0.08).
 */
export const ENEMY_AI = {
  /** aim wobble (rad) */
  jitter: 0.05,
  /** chance per step (60/s) to launch once locked: ~one missile every 4 s of lock */
  missile: 0.004,
  /** strafe strength while close, and the ranges they strafe / open fire from */
  strafe: 0.6, strafeRange: 500, fireRange: 880,
  /** fire when the nose is this close to the lead point (rad) */
  fireCone: 0.12,
};

/**
 * Player guns (loadout screen). AI ships keep their class gun (`SHIPS[k].dmg`, `gunCd`, `GUN`).
 * `n` bolts per shot spread over `spread` rad. Damage multipliers by target live in `WEAPON_FX`.
 */
export const GUNS = {
  pulse: { name: 'Pulse laser', blurb: 'All-rounder. Fast, cheap on energy.', dmg: 9, cd: 0.12, cost: 3, speed: 950, life: 0.9, n: 1, spread: 0 },
  flak: { name: 'Scatter cannon', blurb: 'Four-bolt spread, short range. Shreds fighters up close.', dmg: 5, cd: 0.24, cost: 6, speed: 820, life: 0.5, n: 4, spread: 0.16 },
  rail: { name: 'Rail driver', blurb: 'Slow, very fast heavy slugs. Rewards careful aim.', dmg: 34, cd: 0.55, cost: 12, speed: 1750, life: 0.75, n: 1, spread: 0 },
  ion: { name: 'Ion cannon', blurb: 'Strips shields and wrecks ship parts; weak on bare hull.', dmg: 9, cd: 0.15, cost: 4, speed: 900, life: 0.9, n: 1, spread: 0 },
};
for (const g of Object.values(GUNS)) { g.dmg *= KILL.gun; g.speed *= PACE; g.life /= PACE; }
/** Player missiles. `n` per launch (swarm), `count` launches carried. */
export const MISSILES = {
  seeker: { name: 'Seeker', blurb: 'Reliable homing missile.', dmg: 55, n: 1, count: 8, lock: 1.2, speed: 640, accel: 520, turn: 3.4, life: 6, cd: 0.8, launch: 160 },
  swarm: { name: 'Swarm pod', blurb: 'Four small missiles at once, quick lock. Hard to flare.', dmg: 18, n: 4, count: 6, lock: 0.7, speed: 720, accel: 700, turn: 4.6, life: 3.2, cd: 1.2, launch: 200 },
  torpedo: { name: 'Breaker torpedo', blurb: 'Slow, long lock, huge hit. Made for warships.', dmg: 170, n: 1, count: 3, lock: 2.4, speed: 380, accel: 200, turn: 1.4, life: 11, cd: 2, launch: 120 },
};
for (const m of Object.values(MISSILES)) { m.speed *= PACE; m.accel *= PACE; m.launch *= PACE; m.life /= PACE; }
/** Damage multipliers: on shields, on fighter hull, on capital parts, on capital plating. */
export const WEAPON_FX: Partial<Record<string, { shield: number; hull: number; part: number; plate: number }>> = {
  ion: { shield: 2.2, hull: 0.35, part: 1.8, plate: 0.3 },
  rail: { shield: 0.8, hull: 1.2, part: 1, plate: 1 },
  torpedo: { shield: 1, hull: 1, part: 1.5, plate: 2.5 },
};
/** What each mission unlocks (ids from src/game/missions). Pulse + Seeker are always there. */
export const UNLOCKS: Record<string, string[]> = {
  'tut-guns': ['flak', 'swarm'],
  'tut-capital': ['ion', 'torpedo'],
  'ore-lane': ['rail'],
};
export const DEFAULT_LOADOUT = { gun: 'pulse', msl: 'seeker' } as const;

/** Enemy ace (named interceptor): tougher, dodges bolts, breaks off and escapes when hurt. */
export const ACE = { hullMult: 2.6, jitter: 0.02, dodgeChance: 0.5, fleeAt: 0.3, fleeDist: 6000 };
/** Interceptors read incoming bolts and dodge sideways (`ENEMY_AI` numbers for the rest). */
export const DODGERS = { miss: 2.2, look: 0.35, chance: 0.12 };
/** Gunships hang back at this range and lob missiles. */
export const GUNSHIP_AI = { standoff: 1100, missile: 0.008 };

// ---- AI pilots (src/ai/pilot.ts) ----
/** Wingman formation slot behind/beside the leader, how hard they chase it, and how much faster (m/s) than a fast leader they may go to catch up. */
export const FORM = { back: 70, side: 75, gain: 1.6, catchUp: 160 };
/** A waypoint counts as reached within this distance. */
export const ROUTE = { reach: 140 };
/**
 * Enemies with a `hunt` (Breakwater's waves) share their targets out: each one already on a target makes it look this
 * much further away (m), so they don't all pick the nearest ship (owner: "the enemies seem to concentrate on the player").
 * At most `onPilot` hunt one human pilot at a time: with the wingmen gone they'd all end up on you, so the rest go for the convoy.
 */
export const HUNT = { crowd: 1100, onPilot: 4 };
/** Raiders go after any escort fighter within this range before attacking haulers. */
export const RAIDER_SCREEN = 1800;
/**
 * Wingmen on their own, with no fighters left to fight, follow the leader's lead against an enemy warship:
 * once the leader is within `leaderNear` of it, they take it apart: guns (turrets, beam) first, then the
 * shield generator, then the engines, each wingman on a different part. (Left to themselves they'd leave a
 * convoy between fighter waves and die to the turrets: Ore Lane was lost 8/8 that way.)
 */
export const WING_CAPITAL = { range: 5000, order: [['turret', 'beam'], ['shieldgen', 'mast'], ['engine']] as const, minHull: 0.45, minShield: 0.5, leaderNear: 2500 };
/**
 * Wingmen on auto (owner: by default they should "generally be doing the right thing"): fight whatever
 * threatens the group most. Score = closeness to them and to the leader, plus big bonuses for an enemy
 * attacking a friendly warship or hauler (bombers on the convoy), for one on the leader's tail, and for
 * bombers. Enemies far from the leader that aren't attacking anyone of ours are left alone (stay escort).
 */
export const WING_AUTO = { leash: 3500, protect: 1500, onLeader: 800, bomber: 400, leaderWeight: 0.5, rethink: 0.01, retreatHull: 0.35 };
/** Look ahead this far (s) and keep this margin (m) from capital hulls. */
export const AVOID = { ahead: 0.9, margin: 70 };
/**
 * Wingmen keep clear of the human pilots (owner: "i loose track of which ship is mine ... when wingmen are crossing over you
 * back and forth"): one that will pass within `r` m of a pilot in the next `ahead` s slides out of the way, up to `push` x
 * cruise, still aiming where it was. Flying formation (its slot is ~100 m off) the distance is `form`.
 */
export const CLEAR = { r: 140, form: 90, ahead: 1.2, push: 1.3 };

// ---- Phone input (input/command.ts, input/assist.ts aimHelp) ----
/**
 * Phone Move stick, speed against push (owner, 2026-12-22: "make it easier to allow turning with less forward
 * movement"). Within `turnOnly` px of where the thumb landed the nose turns but the ship doesn't speed up; past it
 * the speed rises as ((push - turnOnly) / (edge - turnOnly)) ^ `curve`, reaching top speed at the stick edge (STICK_R).
 * `curve` was 2 while the stick was raw thrust (any push got to top speed in the end); as a throttle it can be nearly even.
 */
export const TOUCH_STICK = { turnOnly: 20, curve: 1.1 };
/**
 * Mouse flying (owner, 2026-12-24: "make the ship move as the player moves mouse, so its more like on mobile"): the cursor is
 * the stick and the ship its centre, in CSS px on screen. Closer than `hold` the nose keeps its heading (it would spin round a
 * cursor lying on the ship); up to `turnOnly` the ship turns but brakes to a stop; from there the speed rises to full at `full`.
 */
export const MOUSE_STICK = { hold: 18, turnOnly: 60, full: 240, curve: 1.1 };
/**
 * Phone aim help (owner, 2026-12-22: replaced the Guns slide and gimballed guns). The nose still only goes where
 * the stick points; these make a thumb precise. The pilot sets `snap` and `friction` levels 0-5 on the pause card.
 * - steady: only a nearly still thumb is smoothed (`steady` of the change per step, for jitter); the faster the
 *   thumb moves, the less: at `moving` rad per step or more it is followed exactly (owner: "the stick is less
 *   responsive" with plain smoothing). Moves bigger than `jump` per step always pass straight through.
 * - snap: if the stick points at the target (an enemy fighter or a picked part, in gun range), within its size
 *   plus `snapPad` m per level (at least `snapMin` rad per level, for far targets), the nose aims at the lead
 *   point instead, so bolts meet it. Pointing at the lead point counts too, and with the stick let go the nose is
 *   the pointer. Stays on until `snapKeep` x the zone away (no flicker); never wider than `snapMax` rad.
 * - friction: within `frictionZone` x the snap zone (or the same size around the target when snap is 0), small
 *   stick moves are followed `frictionPer` less per level, so the aim holds on target.
 */
export const AIM_HELP = {
  steady: 0.4, moving: 0.03, jump: 0.3,
  snapPad: 20, snapMin: 0.012, snapKeep: 1.25, snapMax: 0.35,
  frictionZone: 2, frictionPer: 0.15,
  /** defaults for the pause-card levels (0 = off) */
  snap: 3, friction: 0,
};
