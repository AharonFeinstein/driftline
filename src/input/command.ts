// Turn device state into the player's Command. The sim never sees devices.
//
// Schemes:
// - simple (default with a mouse): move and aim are separate, like a third-person shooter.
//   W A S D move up/left/down/right on screen whatever way the ship faces; the mouse aims
//   (no mouse: the ship faces where it is moving). Same model as the gamepad's twin sticks.
// - classic (phones, or N): ship-relative. W/S thrust, A/D turn, Q/E strafe.
import { commandForVelocity, turnToward } from '../sim/flight';
import { cl } from '../sim/math';
import { SHIPS } from '../sim/tuning';
import type { Command, Ship } from '../sim/types';
import { keys, pad, ptr } from './devices';

export type Scheme = 'simple' | 'classic';

/** Below this stick/key strength the ship doesn't turn to face its movement. */
const FACE_MOVE = 0.35;

export function inputMode(scheme: Scheme): string {
  if (pad.active) return 'Controller';
  if (scheme === 'classic') return 'Classic keys';
  return ptr.on ? 'Mouse + keys' : 'Keys';
}

/** True when the nose is steered toward an angle (mouse/stick), not by a held turn key. */
export function aimSteered(scheme: Scheme): boolean {
  return pad.active || scheme === 'simple';
}

/**
 * Held controls -> command. `shipScreen` is the ship's position on screen, for mouse aim.
 * `dodge`: a dodge was pressed since the last step; it bursts the way you're moving
 * (or to the right of the nose if you're not moving).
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

  if (scheme === 'simple') {
    mx = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    my = (k.KeyS || k.ArrowDown ? 1 : 0) - (k.KeyW || k.ArrowUp ? 1 : 0);
    const m = Math.hypot(mx, my);
    if (m > 1) { mx /= m; my /= m; }
    if (ptr.on) aim = Math.atan2(ptr.y - shipScreen[1], ptr.x - shipScreen[0]);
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
