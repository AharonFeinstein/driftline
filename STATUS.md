# Status

The living "where are we" file, loaded into every session: keep it under ~100 lines. Update it at the end
of every task: replace stale lines here and put the detail (numbers tried, why) in `docs/HISTORY.md`.

_Last updated: 2026-12-17 (co-op netcode: lossy lane, changes-only snapshots, interpolation, lag compensation)_

## Where the game is

Vite + TypeScript. Menu: Training (3) / Missions (Ore Lane, Lifeline, Listening Post) / Skirmish / Co-op, plus a
narrated intro played as live engine scenes. Published as an installable web app on GitHub Pages. The claude.ai artifact
(slug `a418fb71-...`) is no longer updated (owner, 2026-12-16); the post-push republish hook is removed.

- **Flight**: one mode, softened Newtonian (`FLIGHT.newtonian`); Heron interceptor; boost, dodge
  (`DODGE`; along a fast path it throws you ~77 deg off to one side); predicted path line; dust + parallax for motion cues. AI flies the assist controller.
- **Controls**: simple (mouse aims, W/S along the nose, A/D strafe) default; classic on N; DualSense;
  phones: floating Move stick + Guns/Missile, hold Guns to strafe-lock (nose turns to the target at 0.55x
  rate, `STRAFE_LOCK`), gimbal 18 deg, phone assists (`src/input/assist.ts`).
- **Combat**: 4 guns, 3 missile types (loadouts, unlocks per mission), locks, flares, shields, power routing.
  Pace 15% slower than before (`PACE`, turn rates unchanged); kills easier (`KILL`: Heron guns +25%, enemies weaker).
  Shields are graded (`SHIELD_LEAK`): the fuller the shield the more of a hit it stops; hits light the shell up
  (fx `shieldHit`), and blasts on the hull take over as it drains.
- **Wing**: Lark and Vane, Auto by default (`WING_AUTO`); orders attack / form / disable / turrets / auto.
- **Capitals**: destroyer, carrier (fly onto its runway to repair: `BAY`), haulers, station; targetable subsystems, beam, turrets,
  fighters fly over hulls (no bumps); shield generator feeds a real shield that collapses when it dies (`SHIELDGEN`); shots cross the deck (`HULL_PEN`); breakable-ship visuals; camera pulls back near capitals.
  Subsystem hits also hurt the hull (`SUB_BLEED`). Bolts hit the plating where they land unless fired at a
  targeted part (`HULL_PEN`); the damaged art shows through wounds at the real hit spots and plates blow out as
  the hull drops (scene.ts `addHit`), so a strafing run leaves a torn line.
- **Asteroids** (`ROCK`): jagged generated rocks with a sunlit edge; each field drifts
  slowly as one (rocks wrap round inside it); glancing scrapes slide with no damage; rocks up to 140 m break into smaller pieces
  under fire (under 30 m = harmless dust); the path line turns red before a hard hit.
- **Enemies**: raider, bomber, interceptor (dodges), lancer gunship, ace Vesk (flees at 30%).
- **Missions**: data in `src/game/missions/`; story outcomes carry between missions (`driftline-story`).
- **Ship art**: generated sprites (`src/render/sprites/*.webp`, `scripts/sprites.py`: Gemini from concept sheets
  in `shots/concepts/`, magenta keyed); 2 Kite and 3 hauler variants by ship id; painter is the fallback.
  Subsystems too (`part-*.webp`). Capitals/haulers have Gemini damaged hulls (`*-dmg.webp`) shown through
  wounds and breaches and used for break-up slabs; fighters' damage, glow and fire stay code. Heron fires from
  its two wing-root barrels (`GUN_PORTS`). Asteroids and Thessaly (storm giant; rings drawn in perspective, passing behind and in front) are generated too.
- **Co-op (POC)**: Host gets a 5-char code + QR of a `?join=CODE` link; Join types it (or scans: Android Chrome
  only; iPhone uses the camera app on the link). PeerJS public broker + WebRTC peer to peer (`src/net/`); host
  runs the game. Commands/snapshots/pings go on a lossy data channel (no waiting on lost packets; commands
  repeated), snapshots as changes from one the guest confirmed (~2 KB, ~40 KB/s), events reliably. Guest draws
  others ~0.1 s in the past between real snapshots, its own ship and bolts at once; its bolts hit where it saw
  the target (lag compensation, `LAG_COMP`). Guest sees "ping N ms · direct/relay". Kestrel + Wren +
  Lark/Vane off the carrier Halcyon, waves x1.5; a downed pilot ejects in a pod, the other scoops it (fly slowly
  over it) and lands on Halcyon's runway to relaunch them; over when both are in pods or Halcyon falls.
- **Audio**: synth sound from SimEvents; recorded Kokoro voices through a radio chain (96 lines).
- **Balance (`npm run balance`, idle invulnerable player)**: Ore Lane 12/16 wins (always loses a hauler);
  Lifeline 5/12.

## Owner decisions (don't undo without asking)

- One flight mode, no assist toggle ("just one flight mode, 10% easier to move around").
- Keys are ship-relative ("W should mean forward in the direction the ship is facing").
- Space dust yes, nav grid no. Planet is flown over (no collision). Phones are landscape only (portrait
  dropped; its layout code is unused). No click/tap-to-command autopilot (removed: "doesn't work well").
- You can die in training (owner, 2026-12-16; wingmen there still can't be shot down).
- Guns never auto-fire on phones (`ASSIST.autoFire` off). The nose follows the phone stick. Phone guns angle
  only at fighters and picked parts, never at a whole capital (strafe it).
- Phones: camera closer than desktop (`CAMERA.touchDiv`/`touchMin`; "zoomed out too much on mobile", three times).
- Capitals stay big and run off-screen; don't zoom out to fit them ("seems less impressive").
- Wingmen default to Auto and should "generally be doing the right thing".
- Enemies die faster now (`KILL`, 2026-12-16; earlier "kill time is right" superseded) but still fight back
  hard (`ENEMY_AI`); wingmen weren't boosted so missions still need the player.
- Engine sound should be "futuristic impulse", not a car. Guns deep and bassy.
- Everything original; co-op is the multiplayer goal, PvP second.

## Next

0. Owner plays the training missions (desktop + phone) and reads the debrief times/accuracy; tune.
1. Owner feel notes on flight (turn rate, braking, cruise, camera) -> `tuning.ts` / `CAMERA`.
2. Ore Lane fun/winnable? Then campaign missions 3-4 (Vesk's wolfpack, the Cinderfall returns), using
   the `approach`/`alarm` story keys.
3. Co-op: owner tries the new netcode on two devices and reports ping + direct/relay + feel. For 3+ players:
   a server on the owner's DigitalOcean (Node running src/sim + server-side WebRTC, `node-datachannel`; needs
   owner OK for the dependency and a droplet), see HISTORY. Co-op HUD polish; watch the relay's monthly usage.

## Engineering backlog (from the 2026-12-16 review)

- `render/hud.ts` (411 lines) and `render/scene.ts` (499) and `audio/sound.ts` (531) are the next big
  files; split by concern if a change gets awkward (e.g. hud: panels / radar / markers / compact).
- Mission data files have 200-325 char lines; reflow when touching them.
- Skirmish wave lines are not voiced.

## Known issues

- An off-screen target arrow can sit under the comms panel.
- Real phone and real DualSense not tried yet. Audio never checked by ear.
- Co-op: if the host's tab is hidden the game freezes for both (browsers stop its frames). Networks that block a
  direct link use the Metered TURN relay (owner's free account, 20 GB/month; login from repo secrets
  DRIFTLINE_RELAY_USER/PASS at build time, `.env.local` locally; `?relay` forces it for tests).
  Guest missiles still appear after a round trip (bolts are local). ~40 KB/s in a fight (~140 MB/hour if relayed).
- `?shot` WebKit screenshots don't run requestAnimationFrame; `__driftline.run()` steps the sim itself.
