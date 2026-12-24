// Turn device state into the player's Command. The sim never sees devices.
//
// Schemes:
// - simple (default with a mouse): the ship flies toward the cursor, faster the further away it is, and brakes with the
//   cursor close to it (MOUSE_STICK), like the phone stick. While a move key is held the keys fly instead and the mouse
//   only aims: W forward along the nose, S back, A/D strafe left/right. Without a mouse, A/D turn instead.
//   (Owner: "W should mean forward in the direction the ship is facing.")
//   The gamepad stays twin-stick: left stick moves on screen, right stick aims.
// - classic (phones, or N): ship-relative. W/S thrust, A/D turn, Q/E strafe.
import { commandForVelocity, turnToward } from '../sim/flight';
import { cl } from '../sim/math';
import { MOUSE_STICK, SHIPS, TOUCH_STICK } from '../sim/tuning';
import type { Command, Ship } from '../sim/types';
import { keys, pad, ptr, STICK_DEAD, STICK_R, touch } from './devices';

export type Scheme = 'simple' | 'classic';

/** Below this stick/key strength the ship doesn't turn to face its movement. */
const FACE_MOVE = 0.35;

/** Holding any of these takes over from mouse flying. */
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

/** Touch: below this stick throw the nose holds its heading (above it, the nose follows the stick). */
export const TOUCH_FACE = 0.12;

/**
 * Phone Move stick: the speed (0-1 of cruise) for a push `m` (0-1, as touch.mx/my give it after the dead zone).
 * None in the turn-only ring, then a curve up to cruise at the edge (TOUCH_STICK).
 */
export function touchSpeed(m: number): number {
  const px = (STICK_DEAD + m * (1 - STICK_DEAD)) * STICK_R;
  const k = (px - TOUCH_STICK.turnOnly) / (STICK_R - TOUCH_STICK.turnOnly);
  return k <= 0 ? 0 : Math.min(1, k) ** TOUCH_STICK.curve;
}

/** Mouse flying: the speed (0-1 of cruise) for a cursor `d` px from the ship on screen (MOUSE_STICK). */
export function mouseSpeed(d: number): number {
  const M = MOUSE_STICK, k = (d - M.turnOnly) / (M.full - M.turnOnly);
  return k <= 0 ? 0 : Math.min(1, k) ** M.curve;
}

export function inputMode(scheme: Scheme): string {
  if (pad.active) return 'Controller';
  if (touch.active) return 'Touch';
  if (scheme === 'classic') return 'Classic keys';
  return ptr.on ? 'Mouse + keys' : 'Keys';
}

/** True when the nose is steered toward an angle (mouse/stick), not by a held turn key. */
export function aimSteered(scheme: Scheme): boolean {
  return pad.active || touch.active || (scheme === 'simple' && ptr.on);
}

/**
 * Held controls -> command. `shipScreen` is the ship's position on screen, for mouse aim.
 * `dodge`: a dodge was pressed since the last step. This passes on the way you're steering; the sim throws the ship left
 * or right of the nose by it (step.ts dodgeAngle).
 * Phones: the nose follows the Move stick; input/assist.ts `aimHelp` then refines the turn (steadier, snaps on target).
 */
export function buildCommand(p: Ship, shipScreen: [number, number], scheme: Scheme, dodge = false): Command {
  const k = keys;
  const c: Command = {
    fire: !!k.Space || ptr.b[0],
    missile: !!k.KeyF || ptr.b[2],
    ab: !!(k.ShiftLeft || k.ShiftRight),
  };
  let mx = 0, my = 0;
  let aim: number | undefined;
  /** how much of the stick's push becomes speed (phones: less for a short push, see touchSpeed) */
  let speed = 1;

  if (scheme === 'simple' && ptr.on) {
    const dx = ptr.x - shipScreen[0], dy = ptr.y - shipScreen[1], d = Math.hypot(dx, dy);
    aim = d > MOUSE_STICK.hold ? Math.atan2(dy, dx) : p.a;
    let f = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
    let sd = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    const m = Math.hypot(f, sd);
    // a controller or touch screen in use flies the ship itself: a mouse left lying there mustn't
    const mouse = !pad.active && !touch.active;
    if (mouse) c.agile = true;
    if (mouse && !MOVE_KEYS.some((x) => k[x])) {
      // the cursor is the stick; boost is always flat out
      const v = c.ab && d > MOUSE_STICK.hold ? 1 : mouseSpeed(d);
      mx = Math.cos(aim) * v; my = Math.sin(aim) * v;
    } else {
      // ship-relative keys -> a wanted direction in the world
      if (m > 1) { f /= m; sd /= m; }
      const ca = Math.cos(p.a), sa = Math.sin(p.a);
      mx = f * ca - sd * sa;
      my = f * sa + sd * ca;
    }
  } else if (scheme === 'simple') {
    // no mouse: W/S thrust, A/D turn
    c.turn = cl((k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0), -1, 1);
    c.thrust = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
  } else {
    c.turn = cl((k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0), -1, 1);
    c.thrust = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
    c.strafe = (k.KeyE ? 1 : 0) - (k.KeyQ ? 1 : 0);
  }

  if (pad.active) {
    if (pad.mx || pad.my) { mx = pad.mx; my = pad.my; }
    if (pad.aim) aim = pad.aimA;
    c.fire ||= pad.fire;
    c.missile ||= pad.mis;
    c.ab ||= pad.ab;
  }

  if (touch.active) {
    if (touch.mx || touch.my) { mx = touch.mx; my = touch.my; }
    // the nose always points where the stick points (phone handling makes it come round fast)
    const tm = Math.hypot(mx, my);
    if (tm > TOUCH_FACE) aim = Math.atan2(my, mx);
    if (tm > 0) speed = touchSpeed(tm) / tm;
    c.agile = true;
  }

  if (aimSteered(scheme)) {
    const m = Math.hypot(mx, my);
    if (aim === undefined && m > FACE_MOVE) aim = Math.atan2(my, mx);
    c.turn = aim === undefined ? 0 : turnToward(p, aim);
    const v = SHIPS[p.kind].cruise * speed;
    if (m > 0) Object.assign(c, commandForVelocity(p, mx * v, my * v));
    else { c.thrust = 0; c.strafe = 0; }
    if (dodge) c.dodge = m > 0.1 ? Math.atan2(my, mx) : p.a;
  } else if (dodge) {
    const th = c.thrust ?? 0, st = c.strafe ?? 0;
    c.dodge = th || st ? p.a + Math.atan2(st, th) : p.a;
  }
  return c;
}
