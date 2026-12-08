// Every feel and balance number lives here. Units: world units (~metres), seconds, radians.
import type { ShipKind } from './types';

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
}

/** Player: Heron interceptor. Forward canards, twin tail fins, long nose. */
const HERON = 'M27 0L15-3 9-9 4-9 3-4-6-5-11-15-17-15-14-5-18-3-18 3-14 5-17 15-11 15-6 5 3 4 4 9 9 9 15 3Z';

const KITE = 'M24 0L10-3 2-4-4-13-11-13-9-4-12-3-12 3-9 4-11 13-4 13 2 4 10 3Z';

export const SHIPS: Record<ShipKind, ShipClass> = {
  fighter: { r: 15, hull: 120, shield: 80, cruise: 370, fwd: 320, rev: 290, side: 300, maxTurn: 4.6, angAcc: 30, gunCd: 0.12, dmg: 9, mis: 8, cms: 6, pts: 0, cls: 'Heron interceptor', path: HERON },
  wing: { r: 15, hull: 110, shield: 70, cruise: 340, fwd: 300, rev: 250, side: 250, maxTurn: 3.0, angAcc: 13, gunCd: 0.14, dmg: 8, mis: 4, cms: 3, pts: 0, cls: 'Kite fighter', path: KITE },
  raider: { r: 14, hull: 70, shield: 30, cruise: 330, fwd: 290, rev: 200, side: 180, maxTurn: 3.0, angAcc: 12, gunCd: 0.2, dmg: 6, mis: 0, cms: 1, pts: 100, cls: 'Ashen raider', path: 'M21 0L7-3-1-11-10-12-7-4-11 0-7 4-10 12-1 11 7 3Z' },
  bomber: { r: 22, hull: 200, shield: 80, cruise: 240, fwd: 170, rev: 130, side: 100, maxTurn: 1.7, angAcc: 5, gunCd: 0.32, dmg: 12, mis: 4, cms: 2, pts: 300, cls: 'Ashen bomber', path: 'M23 0L12-8 2-9-10-20-22-14-19-6-23 0-19 6-22 14-10 20 2 9 12 8Z' },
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
  planetBounce: 0.6,
  planetDamage: 0.25,
};

export const GUN = { speed: 950, life: 0.9, cost: 3 };
export const MISSILE = { dmg: 55, life: 6, speed: 640, accel: 520, turn: 3.4, launch: 160, lockTime: 1.2, lockRange: 1500, lockCone: 0.35, cooldown: 0.8 };
/** Quick burst of velocity; assist then brakes you back to the speed you asked for. Costs boost fuel. */
export const DODGE = { speed: 380, cooldown: 1.6, cost: 15 };
export const FLARE = { cooldown: 1, spoof: 0.75 };
export const SHIELD = { delay: 1.5, regen: 9 };
export const WEAPON_REGEN = 16;
