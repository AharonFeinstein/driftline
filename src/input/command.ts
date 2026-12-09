// Turn device state into the player's Command. The sim never sees devices.
//
// Schemes:
// - simple (default with a mouse): the mouse aims, the keys move relative to the ship:
//   W forward along the nose, S back, A/D strafe left/right. Without a mouse, A/D turn instead.
//   (Owner: "W should mean forward in the direction the ship is facing.")
//   The gamepad stays twin-stick: left stick moves on screen, right stick aims.
// - classic (phones, or N): ship-relative. W/S thrust, A/D turn, Q/E strafe.
// - command (N): like simple, but the left mouse button gives your ship orders (autopilot.ts) instead of
//   firing: guns on Space, missile on F, right click hands control back.
import { commandForVelocity, turnToward } from '../sim/flight';
import { cl } from '../sim/math';
import { SHIPS } from '../sim/tuning';
import type { Command, Ship } from '../sim/types';
import { keys, pad, ptr, touch } from './devices';

export type Scheme = 'simple' | 'classic' | 'command';

/** Below this stick/key strength the ship doesn't turn to face its movement. */
const FACE_MOVE = 0.35;

/** Touch: below this stick throw the nose holds its heading (above it, the nose follows the stick). */
export const TOUCH_FACE = 0.12;

export function inputMode(scheme: Scheme): string {
  if (pad.active) return 'Controller';
  if (touch.active) return 'Touch';
  if (scheme === 'classic') return 'Classic keys';
  if (scheme === 'command') return 'Click to command';
  return ptr.on ? 'Mouse + keys' : 'Keys';
}

/** True when the nose is steered toward an angle (mouse/stick), not by a held turn key. */
export function aimSteered(scheme: Scheme): boolean {
  return pad.active || touch.active || (scheme !== 'classic' && ptr.on);
}

/**
 * Held controls -> command. `shipScreen` is the ship's position on screen, for mouse aim.
 * `dodge`: a dodge was pressed since the last step; it bursts the way you're moving
 * (or to the right of the nose if you're not moving).
 * `holdAim` (phones, while Guns is held): keep the nose on this angle, so the stick only moves the ship
 * and you can strafe and circle while shooting with one stick.
 */
export function buildCommand(p: Ship, shipScreen: [number, number], scheme: Scheme, dodge = false, holdAim?: number): Command {
  const k = keys;
  const c: Command = {
    fire: !!k.Space || (scheme !== 'command' && ptr.b[0]),
    missile: !!k.KeyF || (scheme !== 'command' && ptr.b[2]),
    ab: !!(k.ShiftLeft || k.ShiftRight),
  };
  let mx = 0, my = 0;
  let aim: number | undefined;

  if (scheme !== 'classic' && ptr.on) {
    // ship-relative keys -> a wanted direction in the world
    let f = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
    let sd = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    const m = Math.hypot(f, sd);
    if (m > 1) { f /= m; sd /= m; }
    const ca = Math.cos(p.a), sa = Math.sin(p.a);
    mx = f * ca - sd * sa;
    my = f * sa + sd * ca;
    aim = Math.atan2(ptr.y - shipScreen[1], ptr.x - shipScreen[0]);
  } else if (scheme !== 'classic') {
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
    // the nose always points where the stick points (phone handling makes it come round fast);
    // gimballed guns and auto-fire (assist.ts) do the fine aiming
    if (holdAim !== undefined) aim = holdAim;
    else if (Math.hypot(mx, my) > TOUCH_FACE) aim = Math.atan2(my, mx);
    c.agile = true;
  }

  if (aimSteered(scheme)) {
    const m = Math.hypot(mx, my);
    if (aim === undefined && m > FACE_MOVE) aim = Math.atan2(my, mx);
    c.turn = aim === undefined ? 0 : turnToward(p, aim);
    if (m > 0) {
      const cruise = SHIPS[p.kind].cruise;
      Object.assign(c, commandForVelocity(p, mx * cruise, my * cruise));
    } else { c.thrust = 0; c.strafe = 0; }
    if (dodge) c.dodge = m > 0.1 ? Math.atan2(my, mx) : p.a + Math.PI / 2;
  } else if (dodge) {
    const th = c.thrust ?? 0, st = c.strafe ?? 0;
    c.dodge = th || st ? p.a + Math.atan2(st, th) : p.a + Math.PI / 2;
  }
  return c;
}

/** The pilot is flying by hand right now (movement keys, a stick): hand flying cancels an autopilot order. */
export function handFlying(): boolean {
  const k = keys;
  return !!(k.KeyW || k.KeyA || k.KeyS || k.KeyD || k.ArrowUp || k.ArrowDown || k.ArrowLeft || k.ArrowRight || k.KeyQ || k.KeyE)
    || (pad.active && Math.hypot(pad.mx, pad.my) > 0.2)
    || (touch.active && Math.hypot(touch.mx, touch.my) > TOUCH_FACE);
}
