# Status

The living "where are we" file. Update it at the end of every task; replace stale lines, keep it short.

_Last updated: 2026-12-08_

## Where the game is

Playable flight-and-combat slice, ported from the single-file prototype to Vite + TypeScript.
Published as a private claude.ai artifact: slug `a418fb71-ad09-4734-9cd0-17778ce8aaac`
(publish `dist-single/index.html` as `index.html`).

- **Flight v2**: angular inertia; assist is a velocity-hold flight computer (cruise at full stick, brakes
  when released, cancels gravity); Newtonian mode is raw thrust with a structural speed limit. Afterburner.
  Planet with gravity and bounce damage.
- **Readability**: predicted-path line (2.5 s, a bigger dot each second; blue with assist, magenta in
  Newtonian), visible main engine / retro / lateral thrusters, ships drawn 1.35x their hit radius with a
  long nose, calmer camera (smoothed speed zoom, small look-ahead), screen shake on hits.
- **Combat**: twin guns with lead indicator, missile lock (hold the nose on target 1.2 s), homing missiles,
  flares, shields that recharge, power routing (shields/weapons/engines in twelfths).
- **Wing**: Lark and Vane fight on their own; orders attack-my-target / form-on-me; replaced after a wave.
- **Waves**: raiders, bombers from wave 3, resupply between waves, comms story lines (Halcyon Control vs
  the Ashen Reach, over the ice giant Thessaly).
- **Controls ("simple", default with a mouse)**: move and aim are separate, shooter-style. W A S D move
  up/left/down/right on screen whatever the facing; mouse aims (no mouse: ship faces its movement);
  left click/Space guns, right click/F missile, Shift boost (any direction). DualSense uses the same model
  (left stick move + throttle, right stick aim). "Classic" ship-relative keys (W thrust, A/D turn, Q/E
  strafe) on N, and the default on phones (touch buttons). Logic in `src/input/command.ts`.
- **Movement gap narrowed**: backwards/sideways top speed 80%/85% of forward, side/retro thrust 250.
- **Motion cues** (owner: movement was hard to see away from the planet, no reference point): world-fixed
  space dust that streaks with speed (owner: "dust is good") and stronger star parallax. A nav grid was
  tried and removed (owner: "grid not so much").
- **Drift halved** (owner asked for 50% less): `FLIGHT.thrustScale` 2 doubles all thrusters, assistGain 7.
  Assist stop from cruise 237 m -> 117 m (0.9 s); Newtonian braking from top speed 744 m -> 369 m.
  Numbers in `MOTION_CUES` in `src/render/scene.ts`.
- **Agility** (owner: needs to maneuver quickly to avoid and flank): player flies a Heron interceptor
  (cruise 370, turn 4.6 rad/s, angAcc 30 vs raider 3.0 / 12), sideways/back 90%/85% of cruise.
  **Dodge** (Q simple, Ctrl classic, Circle, touch button): +380 m/s burst the way you're moving, 1.6 s
  cooldown, 15 boost fuel; HUD shows ready/cooldown. `DODGE` in tuning.ts. AI doesn't dodge yet.
- **Player livery** (owner: player should look different from wingmen): white hull, amber edge and wing
  stripes, amber canopy, Heron silhouette (canards + twin fins). Wingmen: steel/teal Kite. Enemies: oxblood/red.
- **Look and sound**: glow sprites, smoke, flashes, vignette; filtered-noise synth sound.

## Owner feedback

- First prototype felt "cheap, old-school arcade" and the ship's movement was hard to predict.
  Flight v2 was "better", but movement should be simpler: "think Fortnite controls for moving and
  aiming". Simple scheme above is the response; **not yet played by the owner**.
- Wants: mouse control, PS5 controller (left stick move incl. throttle, right stick aim). Done; real
  DualSense not tested yet (the artifact's sandboxed frame may block the Gamepad API; `npm run dev` works).
- Co-op is the multiplayer focus, dogfighting second.

## Next

1. Owner plays flight v2 and gives feel notes (turn rate, braking, cruise speed, camera). Tune in
   `src/sim/tuning.ts` / `CAMERA`.
2. Capital ships (FreeSpace part): friendly carrier + enemy destroyer, targetable subsystems (engines,
   turrets, beam cannon, shield generator), turret AI, telegraphed beam, new wing orders (disable, protect),
   first scripted mission with briefing/debrief.
3. Two-player co-op over the network (authoritative server reusing `src/sim`, client prediction).

## Known issues

- An off-screen target arrow can sit under the comms panel.
- The `?shot` WebKit screenshots don't run requestAnimationFrame; `__driftline.run()` steps the sim itself.
