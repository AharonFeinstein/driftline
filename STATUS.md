# Status

The living "where are we" file, loaded into every session: keep it under ~100 lines. Update it at the end
of every task: replace stale lines here and put the detail (numbers tried, why) in `docs/HISTORY.md`.

_Last updated: 2026-12-24 (mouse flying on desktop; loading by mission; Flight school and Live fire stories)_

## Where the game is

Vite + TypeScript. Menu: Intro story (top) / Training (3) / Missions (Ore Lane, Lifeline, Listening Post, Breakwater) / Skirmish / Co-op (host picks Endless or Breakwater), plus a
narrated intro played as live engine scenes. Published as an installable web app on GitHub Pages; an "Update to build N" button shows on any card when a newer build is out (`app/update.ts`, `version.json`). The claude.ai artifact
(slug `a418fb71-...`) is no longer updated (owner, 2026-12-16); the post-push republish hook is removed.

- **Intro** (`ui/intro.ts`, ~94 s, 6 scenes): real sim and renderer, ships on rails, beats timed to the narration, a scripted
  camera; scenery in `render/cine.ts` (Gemini gate and driftstone, painted sky and currents); sound effects and its own music track; ends on the title.
- **Story**: you fly for the Caldan Republic ("the Republic"; its people are Caldonians, owner's word), two hundred star systems. The Ashen Reach is the rival
  nation it stopped selling driftstone to after a border war. The Republic's new battle carriers hold the front; you hoped for one and got the Halcyon, an old
  carrier in the quietest posting there is, Thessaly's asteroid belt. People built the gates; the thing in the ring is a giant driftstone crystal sending a signal,
  nobody knows to whom (HISTORY "The Caldan Republic"). Breakwater still brings Vesk back if killed in Ore Lane.
- **Flight**: one mode, softened Newtonian (`FLIGHT.newtonian`); Heron interceptor; boost, dodge
  (`DODGE`; always straight left or right of the nose, the side you steer to, the same throw however hard you're manoeuvring); predicted path line; dust + parallax for motion cues. AI flies the assist controller.
- **Smooth motion** (`render/smooth.ts`): the game steps at 60 Hz; every frame draws ships, shots and rocks moved on by the time
  since the last step, so 120 Hz screens don't show a double image. Drawing only: the world is put back exactly.
- **Dodge = barrel roll** (`render/roll.ts`, `ROLL`): every fighter that dodges rolls once toward that side (0.6 s), with wingtip
  trails; drawing only. The camera hangs back (`DODGE_CAM`) so you see the ship slide across. Owner to judge speed and look.
- **Finding yourself** (owner: lost track of the ship when wingmen cross over): own ship drawn on top (no ring round it: owner
  didn't like it), friendlies over you fade and drop their name (`OVER`), and AI wingmen go round human pilots (`CLEAR`, pilot.ts `clearPilots`).
- **HUD markers** (hud.ts `drawNav`, `drawTargetArrow`; `render/edge.ts`): drawn last, on top of the cards, and arrows slide in to
  stay clear of them (`cover()` lists the cards each frame).
- **Controls**: pinch / mouse wheel zoom (saved). Simple default: the ship flies toward the cursor like the phone stick (`MOUSE_STICK`: close = brake, further = faster, 240 px = full; Shift = flat out; phone handling `AGILE`; owner: "it works well"),
  and a held W/S/A/D takes over (along the nose / strafe) while the mouse only aims; classic on N; DualSense;
  phones: floating Move stick (nose follows it; first 20 px only turn, then it's a throttle: push = share of top speed, old momentum braked away: `TOUCH_STICK`, `AGILE`) + Guns/Missile; no slide, no gimbal. Aim help (`AIM_HELP`, input/assist.ts
  `aimHelp`): steadied stick; stick (or, let go, the nose) on the target snaps the nose to its lead point; friction on target; levels 0-5 for
  snap (default 3) and friction (default 0, off) on the phone pause card; only a still thumb is smoothed. Target bracket goes bright white when bolts fired now would
  hit (all devices); lead marker desktop only. Wing guns fire straight, side by side (owner prefers it to converging). Target button (all
  devices): the closest enemy, then the next one out each press (`nextTarget`; alone with a capital, her parts in order). When a target dies the closest is
  next, whichever way it is; the phone never switches while firing or off a hand-picked target.
- **Combat**: 4 guns, 3 missile types (loadouts, unlocks per mission), locks, flares, shields, power routing.
  Pace 15% slower than before (`PACE`, turn rates unchanged); kills easier (`KILL`: Heron guns +25%, enemies weaker).
  Shields are graded (`SHIELD_LEAK`): the fuller the shield the more of a hit it stops; hits light the shell up
  (fx `shieldHit`), and blasts on the hull take over as it drains.
- **Wing**: Lark and Vane, Auto by default (`WING_AUTO`); orders attack / form / disable / turrets / auto.
  Single player: shot down, you eject and a wingman brings your pod to Halcyon, twice a game (`RESCUE`; not
  training). Co-op: the AI wing splits evenly between pilots (`wingOf`), each part takes its own pilot's orders.
- **Capitals**: destroyer, carrier (stop on its runway, from any side, to repair: `BAY`; chime and deck line stay quiet for 10 s after a repair, `BAY.quiet`), haulers, station; targetable subsystems, beam, turrets,
  fighters fly over hulls (no bumps); shield generator feeds a real shield that collapses when it dies (`SHIELDGEN`); shots cross the deck (`HULL_PEN`); breakable-ship visuals; camera pulls back near capitals.
  Subsystem hits also hurt the hull (`SUB_BLEED`). A pilot's bolts fly on to the first live part
  in line and in range (`firstInLine`), else hit the plating where they land (`HULL_PEN`); the damaged art shows through wounds at the real hit spots and plates blow out as
  the hull drops (scene.ts `addHit`), so a strafing run leaves a torn line.
- **Asteroids** (`ROCK`): jagged generated rocks with a sunlit edge; each field drifts
  slowly as one (rocks wrap round inside it); glancing scrapes slide with no damage; rocks up to 140 m break into smaller pieces
  under fire (under 30 m = harmless dust); the path line turns red before a hard hit.
- **Enemies**: raider, bomber, interceptor (dodges), lancer gunship, ace Vesk (flees at 30%).
- **Missions**: data in `src/game/missions/`; story outcomes carry between missions (`driftline-story`).
- **Breakwater** (`missions/breakwater.ts`, co-op or solo): escort 5 Wayfarer transports (turret, engines; no shield)
  flying a V (`Ship.vee`; a lead lost or crippled hands over) ~23 km: open space (3 waves), a still asteroid field
  with a clear lane (2), open space (2). Waves come in as 2-4 groups from different sides and share their targets out (`Ship.hunt`, `HUNT`): bombers and half
  the raiders go for the transports, the rest for the escort. 13 allied fighters (Lark, Vane, Rook 1-5, Talon 1-6); after each cleared wave Halcyon relaunches
  those who ejected in time (`COOP.eject` 50%), the rest are gone for good. Waves come 20 s after the last is beaten; the convoy holds at the field edges if
  needed. Wave 7 is a huge alert ("contacts inbound"); as it arrives one battle carrier (Resolute) jumps in side on between it and the convoy and
  lays a wall of flak (`FLAK`, `wallAt`); the transports stop behind her until every enemy is gone, then leave through rifts she opens. Win if
  any transport arrives. At most 4 enemies hunt one pilot
  (`HUNT.onPilot`), the rest go for the transports. Tuned up twice, then wave 6 eased 21 -> 19 ships (owner stuck there, 2026-12-22; it tips fast from easy to
  unwinnable, see HISTORY); owner to judge.
- **Jumping** (owner): gates link the stars; a ship with a jump drive can make short jumps inside a system by itself (raiders, Vesk, carriers); haulers have no
  drive and need a gate or a carrier's rift. Drawn as a tear the ship slides out of (`fx.ts drawRift`, `scene.ts riftAt`).
- **Ship art**: generated sprites (`src/render/sprites/*.webp`, `scripts/sprites.py`: Gemini from concept sheets
  in `shots/concepts/`, magenta keyed); 2 Kite and 3 hauler variants by ship id; painter is the fallback.
  Subsystems too (`part-*.webp`). Capitals/haulers have Gemini damaged hulls (`*-dmg.webp`) shown through
  wounds and breaches and used for break-up slabs; fighters' damage, glow and fire stay code. Heron fires from
  its two wing-root barrels (`GUN_PORTS`). Asteroids and Thessaly (storm giant; rings drawn in perspective, passing behind and in front) are generated too.
- **Co-op (POC)**: our game server runs every co-op game (DigitalOcean Frankfurt, see CLAUDE.md; `server/`,
  `src/net/room.ts`). Host picks Endless or Breakwater, gets a 5-char code + QR of a `?join=CODE` link; up to 4 pilots
  join with it into a lobby (everyone sees who's in; the host presses Launch, alone is fine; later pilots drop in) (Kestrel, Wren, Merlin, Shrike; waves +50% per extra pilot). Anyone may leave (their ship joins the
  wing) or relaunch an ended game; a hidden tab no longer freezes anyone. Players connect by WebSocket (wss, IP
  certificate) plus a WebRTC data channel to the server for commands/snapshots (lossy, commands repeated);
  snapshots as changes (~2 KB, ~40 KB/s). Others drawn ~0.1 s in the past between real snapshots, own ship and
  bolts at once, lag-compensated hits (`LAG_COMP`). Everyone sees "ping N ms · fast/fallback" (top centre).
  Scripted two-window demo: ~0-2 visible jerks per 30 s at full speed (`?netdebug` meter, `?mute`).
  A downed pilot ejects in a pod; a wingmate scoops it and lands on Halcyon's runway to relaunch them.
  Names: host Kestrel, then Wren, Merlin, Shrike; a "You are Wren" banner at start and "You're Wren" by the
  ping. Radio lines say `{you}` (chatter.ts `named()`): the pilot who did it, or every pilot for wave calls;
  voiced per callsign.
- **Radio talk** (mission action `chat`): timed lines that never start over an instruction; what is left waits behind it or is dropped. The end card waits for
  talk after a win; fire skips it. Wingmen in formation match a faster leader (`FORM.catchUp`).
- **Audio**: synth sound from SimEvents; recorded voices through a radio chain (212 lines; a short pause before a pilot's name). Kokoro, except Lark, Vane and Kestrel: acted with Chatterbox
  (`VOICES.feel`, `scripts/voice_acted.py`), each with their own lines (Lark excitable, Vane dry).
- **Music** (`audio/music.ts`, `mood.ts`): the owner's four Suno tracks: intro (cut to its scenes), calm, battle (enemy fighters near), boss (capital ship or ace
  near); they change on the beat, dip under voices, volume 0-5 on the pause card. 3.2 MB, never part of the page load: fetched one at a time after the first tap.
- **Loading** (`render/art.ts`, `render/needs.ts`, `audio/lines.ts`, `app/offline.ts`): the script is ~0.1 MB; each picture and voice line is its own file. A briefing fetches that mission's
  pictures (0.2-1.2 MB, worked out from its ships), then its lines; Launch shows a bar if pictures are late. Opening the next mission frees what it doesn't use (`?perf` shows it). The intro
  loads a scene ahead. Old builds' files leave the offline copy. Not offline: a mission never opened.
- **Balance (`npm run balance`, idle invulnerable player)**: Ore Lane 11/16 wins (always loses a hauler; same with guns converging or not);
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
- Wing guns don't converge ("liked it better when the two lasers didnt converge", 2026-12-22). A dodge always moves you left or right.

## Next

0. Owner watches the new intro with sound (new story lines, "Your posting" scene, new music; phone smoothness). Then judge the in-game music: levels, when battle/boss start, loop joins by ear. Missions still use the old circle gate (`drawGate`); the
   intro's Gemini gate (`sprites/gate.webp`) could replace it.
0. Working through the training missions with the owner. Flight school legs ~2x longer (4 / 5 / 7 / 6.7 / 4 km, 2026-12-22): owner to
   fly it. Then Live fire and Capital ships; read the debrief times/accuracy and tune.
0. Flight school story: "ok for now", owner will want to tweak it more later (2026-12-24; script in `docs/STORY-PLAN.md`). Live fire story built 2026-12-24, not pushed; owner to fly and listen (wing holds formation, one aggressor at a time, softer
   rounds: HISTORY "Live fire story"). Then a line or two for Hauler Oriel (Kestrel's mother) in Ore Lane, and Capital ships' story (its phone line about parts makes no sense): text to the owner first.
0. Loading, later: fetch the next mission while flying this one; a "download everything" button for offline play.
1. Owner feel notes on flight (turn rate, braking, cruise, camera) -> `tuning.ts` / `CAMERA`.
2. Ore Lane fun/winnable? Then campaign missions 3-4 (Vesk's wolfpack, the Cinderfall returns), using
   the `approach`/`alarm` story keys.
3. Co-op: owner plays Breakwater (difficulty, pacing, the jump-in) and Endless on phones with 3-4 players.
   Then: rejoin after a dropped connection, more than 4 pilots, the other missions in co-op.

5. Later (owner): try opt-in tilt-to-slide on phones (stick steers the nose, tilt slides; calibrate at start).
4. On hold (owner): `dev` branch + second site and dev co-op server; plan in docs/HISTORY.md ("dev and main").

## Engineering backlog (from the 2026-12-16 review)

- `render/hud.ts` (411 lines) and `render/scene.ts` (499) and `audio/sound.ts` (531) are the next big
  files; split by concern if a change gets awkward (e.g. hud: panels / radar / markers / compact).
- Skirmish wave lines are not voiced.

## Known issues

- Real DualSense not tried yet. Phone audio: budget/latency/auto-resume added for a garbling Galaxy A17;
  owner to recheck by ear.
- Co-op wave 1 may still be harsh once it arrives (5 s calm opening now, `OPENING`); owner to judge.
- Co-op: missiles appear after a round trip (bolts are local). A dropped connection can't rejoin its ship.
  The Metered relay account is unused (owner may close it).
- `?shot` WebKit screenshots don't run requestAnimationFrame; `__driftline.run()` steps the sim itself.
