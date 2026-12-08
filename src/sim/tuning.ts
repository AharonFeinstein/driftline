// Every feel and balance number lives here. Units: world units (~metres), seconds, radians.
import type { ShipKind, SubKind } from './types';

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
export const CAPITAL_SCALE = { destroyer: 2.6, carrier: 2.8, freighter: 1.6 };
/** Multiply every coordinate in an SVG path (M/L/Z polygons only). */
export const scalePath = (path: string, k: number): string => path.replace(/-?\d+(\.\d+)?/g, (n) => String(+(Number(n) * k).toFixed(1)));
/** Parts move out with the hull; their size grows a bit less so they stay a precise target. */
const scaleSubs = (subs: SubSpec[], k: number): SubSpec[] =>
  subs.map((p) => ({ ...p, ox: Math.round(p.ox * k), oy: Math.round(p.oy * k), r: Math.round(p.r * (1 + (k - 1) * 0.45)), hp: Math.round(p.hp * 1.15) }));

const DESTROYER_SUBS: SubSpec[] = [
  { kind: 'beam', name: 'Beam cannon', ox: 178, oy: 0, r: 24, hp: 450 },
  { kind: 'turret', name: 'Turret 1', ox: 95, oy: -40, r: 17, hp: 220 },
  { kind: 'turret', name: 'Turret 2', ox: 95, oy: 40, r: 17, hp: 220 },
  { kind: 'turret', name: 'Turret 3', ox: -70, oy: -46, r: 17, hp: 220 },
  { kind: 'turret', name: 'Turret 4', ox: -70, oy: 46, r: 17, hp: 220 },
  { kind: 'shieldgen', name: 'Shield generator', ox: 10, oy: 0, r: 24, hp: 400 },
  { kind: 'engine', name: 'Engines', ox: -192, oy: 0, r: 32, hp: 500 },
];
const CARRIER_SUBS: SubSpec[] = [
  { kind: 'turret', name: 'Turret 1', ox: 160, oy: -62, r: 17, hp: 260 },
  { kind: 'turret', name: 'Turret 2', ox: 160, oy: 62, r: 17, hp: 260 },
  { kind: 'turret', name: 'Turret 3', ox: -90, oy: -70, r: 17, hp: 260 },
  { kind: 'engine', name: 'Engines', ox: -245, oy: 0, r: 36, hp: 700 },
]

/** Player: Heron interceptor. Forward canards, twin tail fins, long nose. */
const HERON = 'M27 0L15-3 9-9 4-9 3-4-6-5-11-15-17-15-14-5-18-3-18 3-14 5-17 15-11 15-6 5 3 4 4 9 9 9 15 3Z';

const KITE = 'M24 0L10-3 2-4-4-13-11-13-9-4-12-3-12 3-9 4-11 13-4 13 2 4 10 3Z';

export const SHIPS: Record<ShipKind, ShipClass> = {
  fighter: { r: 15, hull: 120, shield: 80, cruise: 370, fwd: 320, rev: 290, side: 300, maxTurn: 4.6, angAcc: 30, gunCd: 0.12, dmg: 9, mis: 8, cms: 6, pts: 0, cls: 'Heron interceptor', path: HERON },
  wing: { r: 15, hull: 110, shield: 70, cruise: 340, fwd: 300, rev: 250, side: 250, maxTurn: 3.0, angAcc: 13, gunCd: 0.14, dmg: 8, mis: 4, cms: 3, pts: 0, cls: 'Kite fighter', path: KITE },
  raider: { r: 14, hull: 82, shield: 34, cruise: 340, fwd: 300, rev: 210, side: 190, maxTurn: 3.3, angAcc: 14, gunCd: 0.18, dmg: 7, mis: 2, cms: 1, pts: 100, cls: 'Ashen raider', path: 'M21 0L7-3-1-11-10-12-7-4-11 0-7 4-10 12-1 11 7 3Z' },
  destroyer: { r: Math.round(215 * CAPITAL_SCALE.destroyer), len: Math.round(430 * CAPITAL_SCALE.destroyer), wid: Math.round(112 * CAPITAL_SCALE.destroyer), hull: 3400, shield: 0, cruise: 50, fwd: 14, rev: 10, side: 5, maxTurn: 0.1, angAcc: 0.07, gunCd: 99, dmg: 0, mis: 0, cms: 0, pts: 2000, cls: 'Pyre-class destroyer', subs: scaleSubs(DESTROYER_SUBS, CAPITAL_SCALE.destroyer),
    path: scalePath('M215 0L160-26 120-30 70-50-30-56-150-52-205-38-215-20-215 20-205 38-150 52-30 56 70 50 120 30 160 26Z', CAPITAL_SCALE.destroyer) },
  carrier: { r: Math.round(265 * CAPITAL_SCALE.carrier), len: Math.round(530 * CAPITAL_SCALE.carrier), wid: Math.round(176 * CAPITAL_SCALE.carrier), hull: 6000, shield: 0, cruise: 90, fwd: 16, rev: 12, side: 6, maxTurn: 0.12, angAcc: 0.08, gunCd: 99, dmg: 0, mis: 0, cms: 0, pts: 0, cls: 'Haven-class carrier', subs: scaleSubs(CARRIER_SUBS, CAPITAL_SCALE.carrier),
    path: scalePath('M265 0L230-40 150-80-200-88-265-60-265 60-200 88 150 80 230 40Z', CAPITAL_SCALE.carrier) },
  freighter: { r: 122, len: 243, wid: 83, hull: 1600, shield: 0, cruise: 70, fwd: 18, rev: 14, side: 8, maxTurn: 0.3, angAcc: 0.25, gunCd: 99, dmg: 0, mis: 0, cms: 0, pts: 0, cls: 'Ore hauler',
    path: scalePath('M76 0L62-18 30-26-60-26-76-18-76 18-60 26 30 26 62 18Z', CAPITAL_SCALE.freighter) },
  bomber: { r: 22, hull: 230, shield: 92, cruise: 250, fwd: 180, rev: 140, side: 110, maxTurn: 1.85, angAcc: 5.5, gunCd: 0.3, dmg: 14, mis: 4, cms: 2, pts: 300, cls: 'Ashen bomber', path: 'M23 0L12-8 2-9-10-20-22-14-19-6-23 0-19 6-22 14-10 20 2 9 12 8Z' },
};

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
  afterburner: { speed: 1.7, accel: 2.0, burn: 28, regen: 7 },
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

export const GUN = { speed: 950, life: 0.9, cost: 3 };
/** Gimballed guns (phones): how far off the nose bolts may angle to meet the target (rad). */
export const GIMBAL = { cone: 0.4 };
/**
 * Phone handling (Command.agile): on a phone the nose follows the stick, so it has to come round fast.
 * Multiplies max turn rate, angular acceleration and thruster acceleration.
 */
export const AGILE = { turn: 1.8, angAcc: 2.2, accel: 1.5 };
export const MISSILE = { dmg: 55, life: 6, speed: 640, accel: 520, turn: 3.4, launch: 160, lockTime: 1.2, lockRange: 1500, lockCone: 0.35, cooldown: 0.8 };
/** Capital-ship systems. */
export const TURRET = { range: 1150, speed: 760, life: 1.45, dmg: 4, cooldown: 0.7, turn: 2.2, cone: 0.12 };
export const BEAM = {
  range: 2000,
  /** charge: the warning line tracks the target; fire: the beam drags slowly after it */
  charge: 3.5, fire: 2, cooldown: 15,
  chargeTrack: 0.35, fireTrack: 0.07,
  dps: 170, width: 16,
};
/** While a shield generator stands, hull damage is multiplied by this. */
export const SHIELDGEN = { factor: 0.25 };
/** Carrier repair bay, behind the stern. */
export const BAY = { ox: -Math.round(265 * CAPITAL_SCALE.carrier + 143), oy: 0, r: 140, maxRelSpeed: 150, hull: 20, shield: 40, rearmEvery: 2 };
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
 * This lets you hit parts you haven't targeted, including ones in the middle like the shield generator.
 */
export const HULL_PEN = { bolt: 160, missile: 60 };

/** Fighters bouncing off capital hulls. */
export const HULL_BUMP = { bounce: 0.4, dmgPerSpeed: 0.12, minDmgSpeed: 60 };

/** Quick burst of velocity; assist then brakes you back to the speed you asked for. Costs boost fuel. */
export const DODGE = { speed: 380, cooldown: 1.6, cost: 15 };
export const FLARE = { cooldown: 1, spoof: 0.75 };
export const SHIELD = { delay: 1.5, regen: 9 };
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
