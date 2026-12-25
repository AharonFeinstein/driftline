# Driftline design history

The full change log that used to live in STATUS.md, moved here on 2026-12-16 so it no longer loads into
every session. Append-only: when a STATUS.md line goes stale, move the detail here. Search it with grep
(e.g. `grep -n -i "beam" docs/HISTORY.md`) before re-tuning something, to see what was tried.

## Where the game was (snapshot 2026-12-16)

Playable flight-and-combat slice plus the first capital-ship mission, in Vite + TypeScript.
Main menu: **Mission: Ore Lane** (briefing -> mission -> debrief) or **Skirmish** (the endless waves).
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
- **Controls ("simple", default with a mouse)**: mouse aims; keys are ship-relative (owner: "W should mean
  forward in the direction the ship is facing"): W forward along the nose, S back, A/D strafe; without a
  mouse A/D turn. (Was screen-relative WASD before.)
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
- **Capital ships** (branch `capital-ships`): ellipse hulls you bounce off (`HULL_BUMP`), targetable
  subsystems (T cycles ships, then each capital's live parts). Pyre-class destroyer: 4 turrets, beam
  cannon, shield generator (hull takes 1/4 damage while it stands), engines (destroyed -> dead in space).
  Capitals were made bigger (owner asked): destroyer 817 m, carrier 954 m, haulers 243 m (`CAPITAL_SCALE`
  scales the authored paths and part offsets). Haven-class carrier Halcyon with a repair bay behind the stern (slow down inside: hull, shield, burner,
  a missile + flare every 2 s). Ore haulers follow routes and jump out at the gate.
  Beam: 3.5 s charge with a red dashed warning line that tracks its target, then 2 s of 170 dps dragged
  slowly after it, 15 s cooldown. Turrets: 4 dmg / 0.7 s, 1000 m. Haulers 1600 hull. Numbers: `TURRET`, `BEAM`, `SHIELDGEN`,
  `BAY` in tuning.ts; layouts in `DESTROYER_SUBS` / `CARRIER_SUBS`.
- **Hitting untargeted parts** (owner asked): top-down, a shot over a capital is above its deck. Bolts
  fly up to 110 m across the hull (`HULL_PEN`; missiles 60 m) and strike the first live part they pass
  over, else the plating. Before, shots stopped at the hull edge, so interior parts (shield generator)
  were unreachable unless a missile was locked on them. Comms say "Cinderfall: turret 2 destroyed." when
  you knock one out.
- **Wing orders**: C attack my target, V form, **B disable** (engines), **G turrets** (each wingman takes a
  different part). Wingmen on their own fight fighters only; raiders screen escorts before haulers;
  bombers go for big ships.
- **One flight mode** (owner: "i dont want assist mode, just one flight mode, but make it 10% easier to
  move around"). The player always flies the softened Newtonian model: raw thrust (x1.1,
  `FLIGHT.newtonian.thrust`); when you aren't strafing, sideways slides die away at `slip` 1.54/s; with the
  stick centred the retro thrusters brake at `drag` 1.65/s (from top speed: ~2.2 s, under 500 m). No toggle:
  Z, the phone Assist button, L1 and the Command `ta` field are gone. AI pilots still fly with the assist
  controller internally (`Ship.assist`), which nobody sees. History: pure Newtonian was too hard; a 3-mode
  "Drift" version was built and removed (owner wanted one mode); drag 0.08 -> 1.5 (owner: hard to stop when
  centring the stick) -> 1.65. Flight school's assist step became "Brake": stop inside marker 4.
- **Engine sound** (owner: "sound effects for moving"): `Sound.engineMix()` keeps one engine voice for the
  player and the 4 nearest fighters within 1.4 km. Owner: first version (saw drone + roar) "sounds too
  much like a car, not futuristic impulse"; now: sine sub hum, a glassy whine (two sines 1.6% apart for
  shimmer + a fifth, 5.5 Hz tremolo) that climbs with thrust (`Ship.tf`) and a lot with boost, a high
  plasma rush, an airy hiss for lateral/retro jets; a little reverb. Others quieter, panned, enemies lower.
  Boost ignition: sub drop + rising shimmer. Dodge: pop + falling whoosh + thump. Not heard.
- **Training missions** (owner: "start with tutorial missions, use them to test and fine tune"):
  `src/game/missions/training.ts`. 1 Flight school (markers: move, turn, boost; dodge x2; stop on a marker;
  land in the carrier bay), 2 Live fire (3 drones; heavy drone by missile; dogfight with 2 aggressors
  + wingmen), 3 Capital ships (Old Ember hulk: shield gen, turrets via wing order, beam, engines). You
  can't die in training (`minHull` 25). Main menu lists Training / Missions / Skirmish; the next unfinished
  one is highlighted; finished ones get a tick (localStorage `driftline-done`). Debrief after training
  shows each step's time, gun accuracy and damage taken, and keeps the last 30 runs in localStorage
  (`driftline-training-runs`) to compare while tuning. Scripted pilot finishes Flight school in ~54 s.
  Mission engine additions: conds `near`, `nearShip`, `did` (player acts since the last stage), `slow`,
  `flag`, `not`; actions `nav` (HUD nav marker), `flag`, `stage`. Mission text uses `{dodge}`-style
  control names filled per device (`src/ui/prompts.ts`). Hit events now carry `by`.
- **Enemies toughened** (owner, after the controls rework: "way better now, just a bit too easy"):
  raider hull 70->82, shield 30->34, dmg 6->7, fire 0.2->0.18 s, turn 3.0->3.3 (angAcc 12->14), a little
  faster; bomber hull 200->230, shield 80->92, dmg 12->14, fire 0.32->0.30 s, turn 1.7->1.85. Ore Lane with
  an idle invulnerable player (8 seeds): still all wins, but a hauler is lost in 7/8 (was 3/8). Training
  aggressors are raiders too, so they're a bit tougher (you still can't die in training).
- **Mission scripting** (`src/game/mission.ts`): a mission is data: spawn groups, objectives, triggers
  (`time`, `dead`, `subDown`, `arrived`, `lost`, `groupGone`, `all`/`any` -> `say`, `spawn`, `objective`,
  `win`, `lose`). State is JSON in `Game.mission`.
- **Ore Lane**: escort 3 haulers past the Cinderfall to the jump gate; need 2 of 3. 3 raiders at 25 s,
  2 bombers + 1 raider at 55 s, 2 raiders at the gate at 95 s. Secondary: knock out the beam. Bonus: kill her.
  Ships moved apart for the bigger hulls. Balance (idle invulnerable player, 8 seeds, haulers 1600):
  wingmen win every time, sometimes losing a hauler. Owner found the first version **too hard**; eased (haulers 1400 -> 1600, beam 230 -> 170 dps and
  11 -> 15 s cooldown, turrets 5/0.6 s -> 4/0.7 s, 2 fewer raiders). Balance check (sim, player idle and
  invulnerable, 6 seeds): wingmen alone win every time but always lose one hauler, finishing ~108 s.
  At hauler hull 2000 nothing is ever lost (too easy).
- **Camera** near a hostile capital (`CAPITAL_FRAME` in view.ts): leans toward the nearest stretch of hull
  and pulls back at most to 0.8x the normal zoom (`maxPullback`). The hull deliberately runs off-screen:
  owner said zooming out further made the ship "seem less impressive".
- **HUD**: objectives panel (mission), target panel shows subsystem armour or the capital's part list,
  beam-on-your-line warning, jump gate and bigger capital marks on the radar.
- **Ship art** (owner: "more detail on all the ships, textures"): `src/render/shipArt.ts` paints each
  (kind, livery) once into an offscreen canvas: shaded hull, bevel, plating grid, panel lines, greebles,
  lit windows, livery stripes / hazard chevrons, canopy glint, nav lights, nozzles; carrier deck with lights
  and "04", destroyer prow armour and "CF-11", hauler ore containers and cab. Capitals show scorch marks
  and fires as their hull drops. Live parts (engines, turrets, beam) are drawn on top.
- **Carrier follows the convoy** (owner: "carrier should come along but stay out of combat"): `trail` on
  a ship (mission SpawnSpec `trail`/`trailDist`) makes it hang 2.6 km behind the group, and never closer
  to a hostile warship than beam range + `STANDOFF.extra` (900 m) + half its length; it slides around
  that edge. Carrier cruise raised to 90. At 1.3 km trailing it sat in the dogfight lane and the wingmen
  kept steering around its hull: convoy lost 6/6 idle runs; at 2.6 km it wins 6/6 like before.
- **AI avoidance**: AI pilots steer around the planet and capital hulls (before, wingmen often died
  crashing into Thessaly, which cost the convoy).
- **Gun sound** (owner: "much better sound effects for the guns"): layered synth in `Sound.gun()`: click,
  falling saw/square zap through a closing low-pass and saturation, sine thump, noise tail into a shared
  reverb; ±4% pitch variation, stereo pan by position, alternating barrels; enemy lower/grittier, capital
  turrets a heavy boom. Then made deeper/bassier (owner asked): zap 620->70 Hz, low-pass 2600->180 Hz,
  louder longer thump (95 Hz), plus a sub sine (~52 Hz). Not checked by ear (no audio in the screenshot harness).
- **Impact and missile sound** (owner asked): hull hits = crunch + thud + inharmonic metallic ring (plus a
  muffled cockpit thud when it's you); shield hits = high sizzle + rising zing; missile 'pop' and ship
  'boom' = layered explosion (crack, low-passed blast, two sine drops, rumble into reverb; capital booms
  are 4x size). Missiles in flight: one looping rocket voice each (band-passed noise + low saw rumble) for
  the 6 nearest within 1.6 km, panned, fading with distance, pitch rising as it closes; missiles aimed at
  you are loudest. Launch = thump + rising whoosh. Impacts throttled (45-90 ms) so beams/crowds don't buzz.
  `Sound.update()` runs every frame from main.ts.
- **Destroyer manoeuvres** (owner: "should manoeuvre some, not stay stationary"): `warship()` in pilot.ts
  closes to 1150 m of the nearest big hostile, circles it (switching direction every 20-40 s), swings the
  bow onto its beam target while charging/firing, routes round the planet, leashed 1700 m from its start
  (`WARSHIP` in tuning.ts). Capitals are exempt from gravity (station-keeping): its thrust couldn't beat
  Thessaly's pull and it crashed. Balance (8 idle seeds): all wins, 3 haulers in 5, 2 in 3.
- **Saves are per build** (owner saw the carrier not follow): the claude hot snapshot restored a game saved
  by an older build, whose carrier had no `trail`. Snapshots now carry `__BUILD_ID__` (vite define) and an
  older save is ignored.
- **Impact visuals** (owner: "more graphical damage on impacts"): hits scale with damage: flash, sparks,
  spinning debris shards (some glowing hot), smoke. Shield hits ripple an arc on the shield bubble facing
  the shot. Capital hulls keep up to 60 scorch scars where they were hit (molten glow cooling to a dark burn,
  stored in the ship's frame in scene.ts `addScar`). Fighters past half damage trail smoke; past 3/4 they burn.
- **Planet is flown over** (owner: "planet can be flown over, not impactable"): no collision, no bump
  damage, shots pass over it, AI no longer steers round it. Gravity eases to zero over the disc (was
  1/r^2 all the way in, which would fling ships crossing the centre).
- **Breakable ships** (owner: "more realistic damage, pieces of models break off"), `src/render/wreck.ts`,
  cosmetic only: destroyed ships shatter into jagged pieces cut from their own sprite (fighters 4-5,
  capitals 7) that tumble away burning; capitals shed a plating slab every 10% hull lost and when a part
  is destroyed, leaving a permanent dark breach with a cooling hot rim; fighters lose a chip at half hull.
  `?shot` hook `batter(name, frac, parts)` / `--batter Cinderfall,0.45,2` for screenshots.
- **Phone controls** (owner: left joystick = movement, right = two buttons, guns and missiles): a floating
  move stick on the left half (screen-relative, throttle by throw; the ship faces the way it moves). Big
  Guns and Missile buttons bottom-right; small Next target / Wing (orders menu) / Flare / Dodge / Boost
  above them; II and Assist top centre. Portrait shows "turn your phone sideways". `?touch` forces touch
  mode; `npm run shot -- --phone` uses it. **Not tried on a real phone yet.**
- **Hold Guns to strafe (phones)** (owner: "need a way to move and strafe, with just the one movement
  joystick"): while the Guns button is held, the nose locks on the target's lead point (within 1.8 km;
  otherwise it holds the heading it had) and the stick only moves the ship, so you can strafe, back off
  and circle while shooting. Release and the nose follows the stick again. `strafeAim()` in main.ts ->
  `buildCommand(..., holdAim)`. Live fire's dogfight line teaches it (`{strafe}` prompt).
- **Phone assists** (owner picked all 8): `src/input/assist.ts`, client-side, only fills Command fields:
  auto-target (nearest enemy ahead, fighters before capitals; a tapped / Next-target pick sticks until it
  dies), **the nose always follows the stick** (owner: "ship should always aim the way the joystick is pointing
  (or spin quickly) and manoeuvre quickly"; a combat-lock version that held the nose on the target was
  replaced), with **phone handling** (sim `Command.agile`: turn x1.8, angular accel x2.2, thrust x1.5,
  `AGILE` in tuning.ts), hostile bolts drawn 1.6x on phones, **gimballed guns**
  (sim: `Command.gimbal`, bolts angle up to `GIMBAL.cone` 0.4 rad onto the lead point; phones only),
  auto-fire (**switched off for now**, owner: "stop guns from auto-firing"; `ASSIST.autoFire`), one-tap missile (armed 8 s, fires when locked), auto-flares
  at 380 m. Context buttons: Flare only shows with a missile inbound, Dodge pulses on beam threat. Phone
  camera 0.78x zoom (`CAMERA.touchZoom`). Edge arrows to convoy, gate, and the carrier when hull < 50%.
  Vibration on hits/kills (Android only).
- **Look and sound**: glow sprites, smoke, flashes, vignette; filtered-noise synth sound.

- **Tutorial hints** (owner: "make tutorial more intuitive, flashing dodge button"): mission action
  `hint {ctl, n?, act?, secs?}` (state `m.hint`, short `m.flash`); every training step names its control.
  Phones: that button flashes amber (`#pad .hint`), stick steps light the Move ring. Keyboard/controller:
  a pulsing key label under the ship ("Q  Dodge 1 / 2"). Labels per device in `hintLabel()` (prompts.ts).
- **Radio voice-overs** (owner: TTS filtered like a radio: metallic, digitally crunchy, faint static,
  closing beep, static cuts out): the instructor's lines are recorded with the owner's local Kokoro
  (`~/kokoro-tts`, voice af_heart, Apache-2.0) by `scripts/voice.py` into `public/voice/<hash>.m4a`, one
  per device wording (36 lines, 1.3 MB). `tests/voice.test.ts` fails if a line has no recording or a stale
  one is left (`VOICE_LIST=1 npx vitest run tests/voice.test.ts` then `~/kokoro-tts/.venv/bin/python
  scripts/voice.py`). Played by `src/audio/radio.ts` (`RADIO` numbers): band-pass 380-3300 Hz, peaking
  ring at 1750 Hz, 2.4 ms comb (tinny), quantised tanh crunch, band of hiss + crackle pops, squelch open,
  1320 Hz closing beep then the static cuts dead. Queued (max 2 waiting). Single-file build embeds the
  clips as base64 (`window.__DRIFTLINE_VOICE`). Only 'Instructor Venn' is voiced (`VOICED`).
- **Wingmen vs warships** (owner: "wing mates should also automatically attack capital ships, right now
  they just sit there"): with no enemy fighters left they follow your lead: once you're within 2.5 km of a
  warship they take it apart (turrets/beam, then shield gen, then engines, one part each), if hull > 45%
  and shields >= 50%, else they regroup. They dodge a beam charging at them / firing through them.
  Left alone they'd abandon the convoy and die to turrets (Ore Lane lost 8/8). Ore Lane idle: 7/8 wins.
  Training 3: wing holds formation until ordered (instructor says so).
- **Capital subsystems redrawn** (owner: circles and their damage "don't look good"): `src/render/parts.ts`.
  Turrets: octagonal armoured mount, sloped housing with team trim, twin barrels. Beam: emitter with coil
  bands and a lens that glows as it charges. Shield gen: hex-lattice dome, flickers when damaged. Engines:
  nozzle bank. Wear builds up (scorch, cracks, embers; smoke under 40%); a hit flashes a white outline.
  Destroyed: charred jagged crater, bent barrel stub, embers (was a big glowing blob). Part blasts are
  smaller (flash 120->75, ring grow 200->120).
- **Wing orders on phones** (owner: "wingman menu not easy in either mode"): a 2x2 panel of big labelled
  buttons (Attack / Form up / Engines / Turrets). Press Wing and slide onto an order and let go, or tap
  Wing then tap an order; closes itself after 5 s. The Wing button shows the current order. Landscape:
  panel sits left of the thumb buttons (doesn't cover the HUD); portrait: centred above them.
  `npm run shot -- --wing` opens it.
- **Voices for the escort mission** (owner asked): every speaker has its own Kokoro voice (`VOICES` in
  src/audio/voiceKey.ts): Control bm_george, deck bm_lewis, Lark am_michael, Vane af_bella, haulers
  am_adam / bm_daniel / bf_isabella, Warning af_nova (fast), instructor af_heart. Keys hash speaker + text.
  Recorded: all mission lines plus the chatter campaign.ts can say (kill calls, order replies, wing down,
  hauler breach, warnings, bay) - exported constants there, listed by tests/voice.test.ts. 96 lines, 2.3 MB.
  Skirmish wave lines are not voiced (text only). Missile warning now reads "Drop flares." (all devices).
- **Wingmen on Auto by default** (owner: "should by default be on auto and generally be doing the right
  thing"): new order `auto` (R / L1 / Wing menu). They score enemies (`WING_AUTO` in pilot.ts): close to
  them and to you, big bonus for one attacking a friendly warship or hauler, for one on your tail, for
  bombers; ignore enemies >3.5 km from you that aren't attacking us; re-think every ~1.7 s; fall back on
  you below 35% hull; with no fighters left, take the warship apart (as before). "Attack" now means your
  target until it dies, then back to Auto. Ore Lane, idle invulnerable player, 12 seeds: 10/12 wins and
  3 wingmen lost (was 9/12 and 5).
- **Camera frames the Halcyon too**: the capital zoom-out works for our own carrier, not only enemy warships.
- **Phone zoom and bigger destroyers** (owner: "zoomed out too much in general on mobile, and Old Ember
  is not big enough"): `CAMERA.touchZoom` 0.78 -> 0.95. `CAPITAL_SCALE.destroyer` 1.9 -> 2.6 (1118 m; Old
  Ember and Cinderfall are both Pyre-class). `HULL_PEN.bolt` 110 -> 160 so a bolt still reaches the
  shield generator mid-deck. Ore Lane idle (invulnerable player, 12 seeds): 10/12 wins.
- **Flight School legs longer** (owner: "distances not far enough in 1st tutorial"): ~1.4 km, ~1.9 km,
  ~5 km boost leg, ~4 km back to marker 4, ~2.6 km to the bay. Scripted pilot: ~67 s (was ~54 s).
- **Intro and campaign start** (owner: "need some intro story before first mission too"; campaign
  missions 1-2 of the plan):
  - Intro: `src/game/story.ts` (6 narrated panels: the driftlines, Thessaly's driftstone, the Ashen Reach's
    dark gates, the Halcyon, Kestrel, and something in the rings answering the gates). First visit shows
    a title card (its tap lets audio play), then the panels; Next/Enter, Skip, auto-advance; menu button
    "The story so far" replays it (`driftline-intro`). Narrator bf_emma, played clean (`VOICES.plain`, no radio chain).
  - **Intro animated in the engine** (owner: "intro story needs animation using game engine"):
    `src/ui/intro.ts` builds one live World per panel (real sim + AI routes + renderer, scripted camera,
    no HUD/labels; captions in a bottom bar over it). 0 haulers ride glowing driftline currents out of a
    gate; 1 haulers in Thessaly's rings, driftstone glints; 2 the Cinderfall and raiders jump in on a red
    current, its beam firing; 3 the Halcyon launches fighters over a convoy; 4 Kestrel (player livery) +
    Lark and Vane fly an S, raiders cross; 5 a dark crystal spire in the ring pulses, a gate answers, the
    Wren's scan reaches it. Shot hook `--intro N --seconds S`.
  - Story outcomes: mission action `story {key,value}`, cond `story {key,is}`; saved on a win to
    `driftline-story` and passed into later missions. Recorded so far: `vesk` (dead / escaped, Ore Lane),
    `wren` (saved), `approach` (quiet / loud), `alarm` (yes / no), `post` (destroyed).
  - Briefing choice: `MissionDef.choice` -> buttons on the briefing card; spawns group `start_<option>`;
    cond `choice`. Also new: cond `hullBelow`, action `route` (send a ship off), SpawnSpec `hullMult` (`Ship.hm`,
    used by `maxHull`), `MissionDef.rocks` / `planet`.
  - Asteroids (`World.rocks`): ships bounce off (like hull bumps), shots break on them (cover, 'rock'
    event sparks), AI steers past, seeded fields per mission, grey radar dots, lumpy cratered rocks.
  - **Lifeline**: the survey ship Wren (2x hull) crippled in a ring field; hold 90 s while her engines
    restart (raiders, interceptors, bombers), then escort her home past the gunship Harrow. Idle player
    parked by the Wren: 5/6 wins.
  - **Listening Post**: destroy Watchpost Sere (new `station` class: hub with 4 turrets, shield gen and a
    new `mast` part). Approach on the briefing: quiet (you + Vane in the rocks; once spotted, 20 s to kill
    the mast) or loud (full wing + defenders, 45 s). Mast alive at the deadline -> help (gunship Bastion
    + fighters), and Vesk returns if he escaped Ore Lane. Can't be won idle (you must kill the station).
  - tests/campaign.test.ts. Shot hooks: `--intro N`, `--mission id --choice quiet`.
  - Not yet: campaign missions 3-4 (Vesk's wolfpack, the Cinderfall returns), using `approach`/`alarm`.
- **Loadouts and new enemies** (owner picked "2 and 3" from the fun list):
  - Guns (`GUNS` in tuning.ts): Pulse laser (default), Scatter cannon (4-bolt spread, short), Rail driver
    (slow heavy fast slug), Ion cannon (`WEAPON_FX.ion`: shields x2.2, hull x0.35, ship parts x1.8).
  - Missiles (`MISSILES`): Seeker x8 (default), Swarm pod x6 (4 small missiles per launch, quick lock),
    Breaker torpedo x3 (long lock, 170 dmg, plating x2.5).
  - Chosen on the briefing card (not training) and the new Skirmish card; saved on the device
    (`driftline-loadout`). Unlocks (`UNLOCKS`): Live fire -> scatter + swarm, Capital ships -> ion +
    torpedo, Ore Lane -> rail. Debrief names what a first win unlocked. AI ships keep their class guns.
  - Each gun has its own bolt look and sound; torpedo = fat orange glow, swarm = small darts.
  - Enemies: Ashen interceptor (fast, dodges bolts it sees coming: `DODGERS`), Ashen lancer gunship
    (tough, holds ~1.1 km off and lobs missiles: `GUNSHIP_AI`); both hunt the escort fighters, not haulers
    (when they went for haulers Ore Lane was lost 11/12). Ace Vesk (interceptor, `ACE`: 2.6x hull,
    near-perfect aim, dodges a lot; breaks off at 30% hull and jumps out unless you finish him; gold name
    + ring; voiced, bm_fable). Ore Lane: interceptor in the first wave, gunship at 75 s, Vesk + an
    interceptor at 95 s. Skirmish: interceptors from wave 2, gunship from 4, Vesk on 5.
  - Ore Lane idle invulnerable player, 12 seeds: 8/12 wins (was 10/12) - the player's help now matters.
  - tests/weapons.test.ts. Screenshot hooks: `--brief ore-lane [--unlockAll]`, `--spawn interceptor,ace,gunship`.
- **Enemies fight back harder** (owner: kill time is fine, "they should be better at fighting back"):
  `ENEMY_AI` in tuning.ts. Steadier aim (jitter 0.12 -> 0.05), open fire at 880 m (was 820) from a wider
  cone, raiders carry 2 missiles (~one per 4 s of lock). Scripted 1v2 duel: their damage per second +~50%,
  time to kill them unchanged. Tried and dropped: bolt-dodging and harder strafing (both made them much
  slower to kill). An idle player in skirmish now dies in ~20 s (was ~50 s). Ore Lane, idle but
  invulnerable player: 7/8 wins (unchanged). Wingmen keep the old numbers.
- **Click / tap to command removed** (owner: "doesn't work well"): the autopilot (commit 2ba82b9) was
  reverted. A tap on phones targets the enemy / capital part nearest it again; desktop N toggles simple /
  classic only.
- **Cleaner phone HUD** (owner: "UI cleaner on mobile so there is more visible play area"): `drawCompact`
  in hud.ts has no boxes: only the newest comms line on a faint scrim (fades out), hull/shield as two thin
  unlabelled bars under the pause button, smaller radar (R 32) with the objective and target as plain
  text under it. Missile/flare counts are on their buttons; Dodge dims while not ready. Buttons smaller
  and more see-through (Guns 104 -> 88, Missile 84 -> 70, small 48 -> 42; "Next target" -> "Target").
  The resting Move ring hides after the stick is first used (unless a tutorial step lights it).
- **Portrait tried and dropped** (owner: "portrait doesn't work, forget it"): phones are landscape only again
  ("Turn your phone sideways" screen, manifest orientation landscape). The portrait HUD/thumb layout code
  is still there but unused (`tall` in hud.ts drawCompact, portrait media rules in style.css).
- **Halcyon bigger** (owner asked): `CAPITAL_SCALE.carrier` 1.8 -> 2.8 (1484 m long); `BAY.ox` follows the
  hull. Flight School keeps its bow where it was. Ore Lane idle (invulnerable player): 6/8 wins.
- **Capital zoom-out on phones** (owner: "on mobile there should also be the zoom out on capital ship"):
  an absolute zoom floor stopped it on phones (their base zoom was already below it). Now relative:
  `CAPITAL_FRAME.touchPullback` 0.6 (desktop `maxPullback` 0.8).
- **Installable web app** (owner: Install did nothing on Chrome mobile; the artifact runs in a frame
  on claude.ai, so Chrome only sees claude.ai): public repo `AharonFeinstein/driftline`, GitHub Pages at
  https://aharonfeinstein.github.io/driftline/ via `.github/workflows/pages.yml` on push to `main`.
  Manifest (fullscreen, landscape), `sw.js` (page network-first, assets cache-first), icons drawn by a
  script (Heron on a teal ring). The artifact is still published too.

## Owner feedback

- First prototype felt "cheap, old-school arcade" and the ship's movement was hard to predict.
  Flight v2 was "better", but movement should be simpler: "think Fortnite controls for moving and
  aiming". Simple scheme above is the response; **not yet played by the owner**.
- Wants mobile play: twin-stick touch built, waiting on a real-phone try.
- Wants: mouse control, PS5 controller (left stick move incl. throttle, right stick aim). Done; real
  DualSense not tested yet (the artifact's sandboxed frame may block the Gamepad API; `npm run dev` works).
- Co-op is the multiplayer focus, dogfighting second.

## Next

0. Owner plays the three training missions (desktop and phone) and reads the step times / accuracy in
   the debrief; tune controls and difficulty from that.
1. Owner plays flight v2 and gives feel notes (turn rate, braking, cruise speed, camera). Tune in
   `src/sim/tuning.ts` / `CAMERA`.
2. Owner plays Ore Lane: is it winnable and fun? Tune beam/turret/hauler numbers and spawn timings.
   Not yet: "protect" wing order, AI dodging, capital-vs-capital fire, a second mission.
3. Two-player co-op over the network (authoritative server reusing `src/sim`, client prediction).

## Known issues

- An off-screen target arrow can sit under the comms panel.
- The `?shot` WebKit screenshots don't run requestAnimationFrame; `__driftline.run()` steps the sim itself.
- **Phone camera closer, sideways dodge at speed** (owner: "zoomed out too much on mobile, also boost doesnt
  work visually when moving forward fast, it should still throw you a bit to one side or the other"). A
  landscape phone (~390 px tall) sat on the 0.55 zoom floor (x0.95 = 0.52), seeing as much space as a
  monitor. Phones now use `cl(H / CAMERA.touchDiv 520, touchMin 0.72, 1.3)`: ~0.75 on a 390 px phone (~44%
  closer). Dodge: forward at the structural limit (666 m/s) a forward dodge was clipped away. Now if speed >
  `DODGE.sideAt` 0.6 x cruise and the dodge is within ~45 deg (`cone` 0.7) of the velocity, it goes
  `sideAngle` 1.35 rad off the path, side from the stick lean else alternating (`Ship.dside`).
  `dodgeAngle()` in step.ts. Ore Lane idle 8 seeds: 6/8 (unchanged).
- **Phone auto-aim softer** (owner: "the auto-aim auto-turn towards enemies is too high, should be lowered a
  bit"). Holding Guns locked the nose on the target's lead point at full turn rate; now capped at
  `STRAFE_LOCK.turn` 0.55 x turn rate (main.ts clamps `Command.turn` while locked; fly() ramps to it, so no
  overshoot). Gimbal cone `GIMBAL.cone` 0.4 -> 0.32 rad (23 -> 18 deg off the nose).
- **Carrier runway landing** (owner: "much cooler if you could actually land on the runway of the carrier
  instead of a circle behind it"): the repair ring is gone. A friendly fighter that meets the Halcyon's hull
  inside the runway (|ly| <= `BAY.halfW` 52 m) is over the deck (`Ship.deck`): no hull bump, the runway
  edges hold it instead (bounce like `HULL_BUMP`), and it can leave off the stern or the bow. Over the
  deck, retro braking and assist work relative to the carrier (`Ship.deckV`, flight.ts), so letting go of
  the stick parks you on a moving carrier. Landed = on the painted stretch (`BAY.land` -0.92..0.6 of the
  half-length) under 110 m/s relative (was 150 in the ring): same repair/rearm. Enemies still bump. The
  single stern engine block sat on the runway: now port/starboard engine banks (350 hp each; both must
  die to stop her). Art: full-length runway, threshold bars, touchdown blocks; sequenced approach chevrons
  behind the stern, landing stretch outline, label; fighters cast a shadow on the deck. Training coach line
  and the deck's "landed" line re-recorded; the scripted test pilot lines up behind the stern first.
  Ore Lane idle: 6/8 wins (unchanged).
- **Generated ship art** (owner: "use gemini to mock up some revamped ideas", then "I like all of them...
  a bit more chrome-like and less hand painted"): concept sheets via the Gemini API (`gemini-3-pro-image`,
  key in the owner's shell) -> `shots/concepts/` (not in git). `scripts/sprites.py gen` sends each sheet
  back with a "polished chrome, not hand painted, nose right, flat magenta background" prompt per ship
  (capitals without turrets/dome/beam: the game draws those parts), `process` keys the magenta, crops and
  writes WebP (13 sprites, 750 KB; inlined as data URLs with `?inline`). Raw renders in
  `shots/sprites-raw/`. Fighters span their hull path's length; capitals their `len`, at the art's own
  aspect (`ART_FIT.cy` for the carrier, whose island makes the image lopsided). Variants: Lark/Vane get the
  two Kites, the three haulers three looks (by ship id). Parts skip their engine body where the sprite
  has nozzles; engine glow sits at the engine subsystems. The raider came out as a copy of the interceptor
  on the first try; regenerated with "NOT the blade-winged one".
  Carrier art is slimmer: `wid` 493 -> 311 m, engines at the painted nozzles (ox -238, oy +-49), runway
  matches `BAY.halfW` 52. Moving its turrets inward (oy +-38) dropped Ore Lane idle from 11/16 to 6/16
  wins (the turrets cover the convoy less); at the hull edge (oy +-52, turret 3 on the island) 10/16.
  Checked with the new `--kill` shot flag (`__driftline.kill`): break-up and torn plates cut the generated
  art like the painted hulls (fx `shatter`/`chunk` only need the sprite canvas). Subsystems (turrets, beam,
  dome, mast, engine boxes) are still drawn by `render/parts.ts`, not generated.
- **Generated subsystems** (owner: "redo the turrets etc"): `part-*` entries in scripts/sprites.py, each
  generated with its hull render as style reference: Ashen and Halcyon turrets, beam emitter, shield dome,
  sensor dish, engine bank (16 KB each or less). `process` pads each image so the round base (tallest
  stretch) is the centre = pivot. parts.ts draws the sprite at base diameter 1.9-2.1 r, rotating whole
  turrets/beam/dish; on top the beam's charge glow sits at the barrel tip, a hit dome flickers dark, the
  field ring breathes, the mast beacon blinks; wear, hit flash and wreck craters are unchanged. The carrier
  still skips its engine boxes (its hull sprite has nozzles there: `ART_ENGINES`); the destroyer shows the
  engine bank as its target.
- **Phone camera closer again** (owner: "make zoom even more on mobile", third time): `CAMERA.touchDiv`
  520 -> 400, `touchMin` 0.72 -> 0.95: a 390 px landscape phone goes from ~0.75 to ~0.97 zoom (~30% closer).
  The capital pull-back (`CAPITAL_FRAME.touchPullback` 0.6) is unchanged.
- **Gun ports** (owner: "can the players guns come out of a visible gun port?"): bolts used to leave from
  (10, +-5) m, inside the fuselage of the new art. Gemini edited the Heron render (`EDITS` in sprites.py;
  old render kept as `fighter-v1.png`) to add two wing-root cannons; their muzzles measured at (35, +-7) m
  -> `GUN_PORTS.fighter` in tuning.ts, used by step.ts (other kinds unchanged, so AI fire is the same). The
  muzzle flash now moves with the ship so it stays on the barrel tip at speed. Test in weapons.test.ts.
- **Shorter gun barrels** (owner: "the players gun ports come out too much, they are almost in line with the
  nose"): Heron re-edited with short wing-root cannons ending well behind the canopy (old renders kept as
  `fighter-v1/v2.png`); muzzles measured at (16, +-14) m -> `GUN_PORTS.fighter`.
- **Gemini damaged hulls**: `<name>-dmg.webp` for destroyer, carrier, 3 haulers, station (`DAMAGED` in
  sprites.py: an edit of the intact render; `process` forces the intact silhouette/crop so it lines up, and
  magenta left in holes becomes dark interior). scene.ts `woundLayer()` shows the damaged art through soft
  seeded blotches (more as hull drops) and every breach, cached per ship until the wounds change; breaches
  keep only a cooling rim. Break-up slabs (fx.ts) cut from the damaged art. Fighters keep the code damage.
- Artifact republishing stopped (owner, 2026-12-16): push to Pages only.
- **Gemini asteroids**: six `rock-N.webp` (text-only prompts, `ROCKS` in sprites.py: basalt, rust iron, pale
  cratered, blue-veined driftstone, slate strata, rubble pile), round so the collision circle fits; drawn
  at 1.06x the rock diameter, picked by seed, still slowly rotating (scene.ts `drawRocks`; old lumpy polygon
  is the fallback). Gemini drew rock-1's background a darker magenta close to rust: a distance key turned
  the rock green, so rocks are keyed by flood-filling the background from the corners instead.
- **Subsystem hits hurt the hull** (owner: auto-target puts you on subsystems, "so only those were being
  damaged ... the main ship takes damage too ... damage should show up as health goes down"): `SUB_BLEED`
  0.5 of each part hit also goes to the hull (x0.25 while the shield gen is up), quietly (`hurt(..., quiet)`:
  no second hit event, so accuracy stats and sparks count once). Hull visuals already follow hull fraction.
  Ore Lane balance unchanged (10/16).
- **Asteroids reworked** (owner: navigating the rocks "a bit too hard"; wanted glancing hits + shootable rocks
  that break smaller, tiny ones not colliding). `ROCK` in tuning.ts:
  - Scrapes: impact steeper than `glance` 0.45 (normal/impact speed, ~27 deg) bounces and hurts as before;
    shallower just loses the speed into the rock and slides on (small spark bump, no damage).
  - Breaking: any team's bolts/missiles chip rocks up to `maxBreakR` 140 m (bigger = permanent cover/
    landmarks); hp 400 x (r/100)^2 (a 57 m rock: ~2 s of Heron fire). Splits into 2-3 pieces at 0.55 r,
    thrown at 30 m/s, coasting to a stop (`drag` 0.6, `moveRocks`); under `minR` 30 m they leave the sim
    (no collision, no cover). Pieces keep the parent's art (seed step 720720). `rockBreak` event: fx dust,
    grit and pebbles cut from the rock art (`pebble()` in wreck.ts), stony crunch in sound.ts.
  - Path warning: if the predicted path would hit a rock hard (same glance rule), the line turns red up to
    the impact with an X and a pulsing arc on the rock (scene.ts `pathCrash`). Scrapes aren't flagged.
  - Balance: Lifeline 6/12 -> 9/12 (idle player; broken cover helps the wing). Listening Post 0/12 both
    (needs the player). Lanes through the fields not done yet.
- **Asteroids, round 2** (owner: "look too much like moons ... they should move around slowly"): new
  Gemini rocks prompted as irregular, non-spherical, fractured chunks with no round craters (old renders in
  `shots/sprites-raw/rocks-v1/`). The game measures each sprite's solid area on load and draws it so that
  area matches the collision circle (`rockArt().k`; tips poke out a little, dents dip in). Every rock now
  wanders on a slow seeded ellipse round its spot (`ROCK.wander` 70 m, `wanderT` ~50 s: up to ~9 m/s;
  integer hash, deterministic) and spins faster (`ROCK_SPIN` 0.12 rad/s max); collisions use the rock's
  velocity (`rockVel`). Fields stay put; `placeRocks` leaves `wander` extra room round clear points and
  between rocks (a slightly thinner field). Lifeline balance 7/12 (was 9/12 before the re-spacing; noisy).
- **Asteroids, round 3** (owner: "edges need more definition ... move smoother and in a way that makes sense,
  now they can rotate in different directions"): the circling wander is gone. Each field (`World.rockFields`,
  made in `placeRocks`) drifts as one body at `ROCK.drift` 4 m/s in a seeded direction; each rock adds up to
  `driftVar` 1.2 m/s of its own, constant (straight, steady motion). A rock leaving its field's disc is
  mirrored back along the drift to the far rim; the renderer fades rocks over the last 220 m inside the rim
  (`ROCK_FADE`) so it never pops. All rocks spin the same way, 0.4-1x `ROCK_SPIN` 0.07 rad/s, slower when
  big. Edges: a first try (uniform pale halo all round) looked like stickers; now the rock's silhouette in
  pale light sits under it nudged toward a fixed screen light (upper left, `ROCK_LIT`), giving a thin
  sunlit edge, plus a faint halo (`RIM` in shipArt.ts). Lifeline 7/12.
- **Rock spin judder** (owner: "rotation still looks choppy"): the sim steps at a fixed 60 Hz and the render
  drew the last step, so frames with 0 or 2 steps (any display not locked to 60 Hz, or rAF jitter) made
  the slow spin stutter. `drawRocks(v, w, lead)` now draws rocks moved and turned on by the leftover
  accumulator time (main.ts passes `acc`); cosmetic only. Ships/shots still draw the last step (same judder,
  less visible); full render interpolation would fix that too.
- **Training endings** (owner: capital training "should only end after the ship is completely destroyed";
  in all training missions the victory card "delayed by a few seconds, and only after the audio saying
  they completed finishes"): tut-capital gets a last step (engines down -> "finish her", objective `kill`);
  the Old Ember's death wins at any stage (sinking her early can't strand the mission). Each training win
  now has a spoken coach wrap-up (recorded). main.ts: the end card (all modes) waits `OVER.delay` 3 s, then
  until `sound.talking()` (radio playing/queued) is false, capped at +15 s; cancelled on relaunch/menu.
  Before: a fixed 1.6 s timer.
- **Phone HUD** (owner: "need better shields and hull indicator on mobile ... letters S and H on one side and
  percent on the other ... cant see missile quantity"): hull/shield bars 6 px (were 3) with H / S left and
  percent right, hull red under 35%; "Missiles N  Flares N" under them; the Missile button's count is 17 px
  bold amber (was 10 px at 75% opacity).
- **Thessaly by Gemini** (`PLANETS` in sprites.py): the disc (blue ice giant lit from the upper left, keyed
  off magenta like the rocks) and its rings on pure black, middle blanked (`RING_HOLE`), drawn additively
  ('lighter': black adds nothing) at 0.38 alpha, 1/0.27 planet radii across; thin atmosphere glow between.
  The painted planet is the fallback. It reads a bit like Neptune (dark storm spot); regenerate if unwanted.
- **Thessaly redone, rings in perspective** (owner: "doesn't look cool enough, give me a few options", then "option a,
  but can the rings be drawn at a 3d perspective"): four Gemini options (storm giant, cracked glowing ice, iridescent
  violet/gold, dark crescent with glowing rings; sheet in `shots/planet-options.jpg`, not committed). Owner picked A,
  the storm giant (cyclones, polar aurora, lightning on the night side). Its rings were regenerated on clean black.
  The rings are now a flattened ellipse (`PLANET_ART.ringSquash` 0.34, tipped by `ringTilt` -0.32): the far half is
  drawn before the planet, the near half after it, with a soft dark band (`ringShade` 0.35) where they cross the disc.
  Old Thessaly renders kept in `shots/sprites-raw/thessaly-v1/`. New screenshot flag `--zoom Z` holds the camera zoom
  (`Camera.fixZ`) for whole-planet shots.
- **Easier kills, slower pace, strafing that shows** (owner: "easier to destroy enemies, and their subsystems and
  maybe slowdown the pace just a little"; "much more satisfying visual when strafing a capital ship ... it autoaims
  to subsystems so much"; "better representation of damage, shouldn't be too many sparks"; hit markers, part
  callouts and kill flashes were offered and declined for now):
  - `PACE` 0.85 (tuning.ts): fighter cruise/thrust, bolt, turret-bolt and missile speeds, missile accel/launch and
    the dodge kick x0.85, shot lifetimes /0.85 (same ranges), Thessaly's pull x0.85. Turn rates unchanged.
    Capitals and haulers keep their speeds (mission timing).
  - `KILL`: the Heron's guns x1.25; enemy fighters' hull and shield x0.8; destroyer/station parts' hp x0.65 and
    hulls x0.85. Wingmen's guns were boosted too at first: idle-player Ore Lane went 10/16 -> 15/16 and Lifeline
    7/12 -> 11/12 (missions won themselves), so only the Heron's guns are boosted: Ore Lane 10/16, Lifeline 6/12.
  - Aiming: why strafing felt flat. Phone gimbal angled every bolt at the capital's centre (or a tapped part), and
    bolts slid 160 m over the deck into the first part they crossed, so the hull rarely showed a hit. Now gimbal
    only angles at fighters and picked parts (at a whole capital, bolts go along the nose); bolts strike the plating
    within `HULL_PEN.bolt` 40 m unless fired at a targeted part (`Shot.tg` = that part, `HULL_PEN.aimed` 160 m).
  - Damage art: the damaged hull now shows through wounds at the real hit spots (scene.ts `addHit`): hits near a
    wound deepen it and it grows with sqrt(damage), so a strafing run leaves a torn line and a held burst digs a
    crater; every 2.5% of max hull lost to hits a plate blows out at the latest hit (`HULL_WOUND`). Seeded blotches
    only cover hull lost without a seen hit (part knock-on, beams). Capital hits: small flash, 2 sparks, a short
    ember (0.9 s); breach rims lost their drawn outline. Screenshot flag `--strafe Name,passes,noShield,bolts,coolMs`.
  - Follow-up (owner: "we still need to see impact flashes, explosions ... just not so much you couldn't see what
    was happening"; flung plating chunks were "the worst looking part"): capital hits get a clear flash again
    (18 + 1.3 x dmg), 4 sparks, an occasional puff. Plate blow-outs and part kills are a breach plus a small
    explosion (flash, shock ring, sparks, shrapnel, smoke) with no sprite chunk flung off (`fx.blowOut`, was
    `tearPlate`); the random edge plates every `CHUNK_EVERY` only remain for capitals without damage art.
  - Follow-up 2 (owner: "i dont see the flashes and explosions, make it better"): they were additive glows, which
    wash out over the bright chrome hulls. New `fire` particle (fx.ts): a solid fireball blob, normal blending,
    white-hot -> yellow -> orange -> dull red, swelling as it burns, with an additive halo while young; `fireball()`
    clusters them. Capital hits: a white-hot burst (10 + 0.7 x dmg, ~0.25 s) plus a bigger flash; blow-outs and part
    kills: an 8-blob fireball (r x 1.6); capital death: a fireball at each of the 7 blasts; fighter death: a
    6-blob fireball (r x 1.6) and fewer sparks (sparks roughly halved everywhere).
  - Follow-up 3 (owner: no impact shown for most of the player's laser hits on a capital; "if its shields blocking
    it, there should be some graphical indication"; destroyed parts' flat dark hexagons "don't look good"):
    with the shield generator up a bolt reached the hull as ~3 damage, and fx treated any hit under 6 as a beam
    tick (2 sparks). Beam ticks are now flagged (`hit` event `beam: true`, from `hurt(..., 'beam')`); every other
    hit gets a full impact, sized from at least 9 damage. On a shielded capital a hit shows the field instead: a
    blue flare and ripple at the impact and a `bubble` particle (the field as an ellipse round the hull, bright
    arc where struck, one per ship, refreshed by each hit). Part-kill blasts were too big (white blobs over half
    the ship): blowOut's fireball/flash now sized from min(r, 26), the extra 75 flash on subDown removed.
    Destroyed parts (parts.ts `wreck`) are their own sprite charred (cached dark copy), knocked askew, in soft
    soot with embers, over the breach the blast tore; the drawn crater + outline is only the no-art fallback.
  - Follow-up 4 (owner: "the impacts should look like little explosions, not the white circle effect"; "should be
    able to die in training"): bolt impacts (capital plating and fighters) are now a 3-blob `fireball`, a small
    orange glow, a few sparks and a smoke puff; the white `flash` discs are gone (shielded hits: a small blue glow
    and ripple ring). Training: the player's `minHull` 25 floor is removed (dying aborts the mission, "Training
    aborted."); wingmen keep it so the lessons that need them still work. Test in tests/training.test.ts.
  - Follow-up 5 (owner: "some variety in what the impact blasts look like"): `fx.blast()` picks one of five kinds
    per hit, with size jittered 0.75-1.25x: pop (fire cluster, 32%), jet (fire and sparks thrown one way, 22%),
    flare (one hot blob, spit of sparks, 18%), crump (dull blob, dark smoke, shrapnel, 18%), big pop with a small
    shock ring (10%). Used for capital plating and fighter hull hits.
  - Follow-up 6 (owner: "i dont see the changes locally"): Training 3 starts with the shield generator up, and
    shielded hits still used the old look (pale blue ring = another white circle, no blast), so the new blasts
    never showed there. Shielded hits now get a `blast()` too (smaller) with a blue glint, plus the field bubble.
    Dev builds also unregister any offline service worker / caches left on the origin by an earlier build.
- **Graded shields, Star Trek-style shield hits, fly over capitals** (2026-12-16). Owner: "the higher shield
  strength, the less percent of weapons make it through the shields, so initial shots will usually graphically
  show shield hit, but as keep shooting and shields go down more and more actually hit hull and explode"; "make
  the impact graphics of hitting the shield more obvious, star trek like"; "the whole idea of impacting capital
  ships or transport etc doesnt make sense, should be able to just fly over them". Both rules for capitals and
  fighters (owner's pick).
  - `hurt()`: a hit drains the shield by its full damage; the shield stops `(shield/max) ** 0.5` of it
    (`SHIELD_LEAK.curve`), the rest reaches the hull. Kill damage becomes hull + 2/3 shield, so fighter shields
    went up x1.25 (`SHIELD_LEAK.scale`; 1.5 would be even, but then skirmish wave 1 took >90 s) and kills stay a
    little easier. Hit events carry `ab` (share stopped); `shd` when over half.
  - Capitals: the old flat 1/4 hull damage while the generator stands is gone. Destroyer 1100 / station 900
    shield, recharging 25/s after 3 s while the generator stands; once it's destroyed the shield collapses at
    400/s and never returns. Subsystems still take full damage (the generator stays shootable); the hull
    knock-on goes through the shield. Target panel shows a Shield bar ("Failing" while it collapses).
  - fx: `shieldHit()` lights the shell (ellipse hugging a capital's hull + 30 m, circle round a fighter) from the
    struck point: glow, hex lattice, ripple ring, rim highlight, white core; normal blending (additive vanished
    on chrome). Each hit shows the shield with strength `ab` and bursts on the hull with chance 1-ab, so blasts
    take over as the shield drains. Old `arc`/`bubble`/fighter shield circle removed.
  - Fly over: `collideHulls` no longer pushes fighters out of capitals/haulers (no bumps); a friendly fighter over
    a carrier's runway strip is on its deck (repair bay), and the runway edges no longer hold you. AI no longer
    steers round hulls. Training 3's coach line re-voiced ("her shields keep coming back and stop most of what
    you throw").
  - Balance (idle invulnerable player): Ore Lane 12/16 (was 10), Lifeline 5/12 (was 6).
- **Shot down in training** (owner: "should be some audio that makes sense and shortly after the debrief popup
  with retry option"): `MissionDef.losePlayerSay` is said 0.8 s after the player dies (training: Instructor Venn,
  "Kestrel, you're down. That one would have killed you out there. Shake it off and fly it again."), and main.ts
  cuts the radio queue on the player's death so it plays straight away. The end card already waits 3 s and for the
  radio, and its "Fly it again" button retries; card text now "Training aborted: you were shot down.".
- **Shield shell follows the hull** (owner: "should match the shape of the capital ship more precisely, ... looks
  weird especially at the aft"): fx `shellOf()` traces each capital sprite's silhouette once (alpha > 90, 160 polar
  bins from the centre, max-grown over +-3 bins, smoothed, +22 m) into a star polygon; shield hits clip to it,
  light its rim and land on it along the line from the centre. Fighters keep a circle. The old flat ellipse that
  scene.ts drew round a shielded capital when hit is gone.
- **Co-op endless dogfight, proof of concept** (2026-12-17; owner: "user to choose host or join ... short alpha
  numeric code ... on mobile can use qr code"; signalling: PeerJS public broker, owner's pick; QR: own encoder;
  downed player: "other player needs to scoop up their eject pod and bring back to carrier, then they relaunch").
  - Model: host-authoritative. The host's browser runs `tickGame` with `others` = the guest's commands
    (`HostNet.next()`: one queued command per step, max 4 queued, one-shot fields merged so a missile/flare/target
    press is never lost; nothing queued = last held controls). Snapshot = the whole `Game` JSON + events since the
    last one, every 3 steps (20 Hz). Guest (`GuestNet`) sends a numbered command every step; on a snapshot it sets
    `pid` to its own ship and replays its unacknowledged commands through `fly()` (prediction); between snapshots
    `coast()` moves everything on its velocity. Lockstep was rejected: `Math.sin`/`atan2` can differ between
    Safari and Chrome. Radio lines are keyed by content on the guest (each snapshot brings fresh objects).
  - Link (`net/peer.ts`): WebRTC data channel, `serialization: 'raw'`, our own JSON chunking at 15 000 chars, a
    1 s ping and an 8 s dead-link timeout. Peer id `driftline-coop-<CODE>`, 5 chars from 23456789ABCDEFGHJKMNPQRSTUVWXYZ.
    PeerJS is bundled statically (a lazy chunk broke the single-file build). Builds must match (`__BUILD_ID__`).
  - Rules (`campaign.ts` `newCoop`/`coopRules`): Kestrel (host) and Wren (guest) launch off Halcyon's bow with Lark
    and Vane; waves x1.5 (`COOP.waveMult`) centred on the flying pilots. A downed pilot ejects into a `pod` ship
    (can't die: minHull; untargetable and shots pass it: `isPod`; steers weakly). A player ship (not AI) within
    40 m + r at under 160 m/s relative scoops it (`SCOOP`, `sim/pods.ts`); it trails on a tow line and is
    delivered when the tug lands in the bay (`rescue` event): the pilot relaunches 120 m up the runway. Over when
    every pilot is in a pod, or Halcyon dies. A guest who leaves: their fighter becomes an AI wingman; a guest
    who rejoins launches from the carrier (`joinPilot`). Co-op never pauses (Esc shows the card, the game runs).
  - Join UI: Co-op card (loadout, Host / Join). Host shows the code, a QR of `<page>?join=CODE` and the link; the
    QR opens the game with the code filled in (phone camera app, iOS and Android). In-game Scan only where
    `BarcodeDetector` exists (Chrome on Android). QR encoder (`ui/qr.ts`, byte mode, level M, v1-6) checked by
    decoding with macOS CoreImage (5 strings incl. the join URLs, 100-byte max).
  - Verified: tests (coop.test.ts, net.test.ts over a loopback link), screenshots (`--coop start|pod|scoop|tow`),
    and two real WebKit windows joined through the public broker (code typed, both launched, guest flew and
    fought, ejections and radio synced on both). Found there: the host started the game before marking the guest
    joined, so the guest had no ship (fixed; regression test).
- **Co-op joining on real devices** (owner: phone "stuck on connecting", then an error with the right code and
  both online). Cause: no direct WebRTC link between the devices, and no relay. Free no-signup relays are gone
  (Open Relay's shared `openrelayproject` login and freeturn.net didn't answer a raw TURN Allocate; Google STUN
  did, so not our network). Added the owner's Metered Open Relay account (TURN on 80/443, UDP/TCP/TLS; `?relay`
  forces relay-only) and checked a full two-window game through it. Also: the host now listens from the moment a
  connection exists (a guest's hello could arrive before the host saw its side open and be lost), the Join card
  shows each step, a failed ICE check says so within seconds, and a connected-but-silent host times out (12 s).
  The relay login is not in the repo (owner asked): vite.config.ts reads DRIFTLINE_RELAY_USER/PASS from the
  environment (GitHub repo secrets in pages.yml, set with `gh secret set`; `.env.local` locally, gitignored) into
  `__RELAY__`; without them the build simply has no TURN server. It is still readable in the deployed page.
- **Guest lag** (owner on real devices: host fine; guest "very lagged, at first it seems they cant shoot at all,
  then ... the weapons are coming out of empty space where the ship used to be"). Measured: whole-Game JSON
  snapshots averaged 9.3 KB (max 15 KB) at 20 Hz = 182 KB/s; on a reliable, ordered channel a slow link queued
  them, so the guest fell further and further behind. Own bolts came from the host's (old) position of the ship
  while the ship itself was drawn predicted ahead. Fixes:
  - The host holds a snapshot back while the link still has >12 KB waiting (`Link.busy`, data channel
    `bufferedAmount` + PeerJS buffer), then sends the newest with all events since; never a queue.
  - `pack()`: AI-only fields dropped, numbers to 0.1 (angles/times/thrust 0.001), spent cooldowns 0, `false`
    left out, field names as 1-2 char codes (`KEYS`, append only). 9.3 -> 5.0 KB average (98 KB/s).
  - Guest: its own bolts move with its predicted ship; ships start each snapshot halfway back to where they were
    drawn (`NET.blend`, jump past 150 m), so corrections glide; ping shown top centre (command sent -> seen).
- **Co-op netcode, step 1** (owner after build 32: "better, but not great ... host and joiner had same level of
  issue, ping seemed to vary from <100 to >400 ... what would be BEST solution ... eventually more than 2
  players"; chose "do step 1", and asked DigitalOcean vs Cloudflare for a later server). The standard fast-game
  methods, still peer to peer:
  - Two lanes (`Link.send` reliable/ordered for joining and events; `Link.sendFast` on a second, negotiated data
    channel `{ordered: false, maxRetransmits: 0}`, id 100, for commands, snapshots and pings), so nothing waits
    behind a lost packet. Command packets repeat the last 6 commands (`NET.redundancy`); every other packet
    dropped in a test still gives >90% of the clean run's speed.
  - Snapshots numbered and sent as changes (`diff`/`patch`, ships patched by id) from the newest snapshot the
    guest confirmed (its `ack` in command packets); a whole one when none is confirmed. 2-minute fight: 4.6 KB
    whole -> 2.0 KB average change (peak 3.7 KB) = ~40 KB/s (was ~100). Events go separately, reliably, stamped
    with world time.
  - Guest draws others `NET.interp` 0.1 s + 2x measured jitter (max 0.35 s) behind the newest snapshot, between
    two real snapshots: no extrapolation, so uneven delivery doesn't show. Its own ship stays predicted, its own
    bolts are spawned locally the moment it fires (the host's copies and fire sounds hidden), and events about
    itself play at once; the rest play at their time on the drawn clock.
  - Lag compensation: `Command.lag` (s the guest sees others behind, incl. the round trip) -> `Ship.lag` ->
    `Shot.lag`; a bolt hits a fighter where it was that long ago (rewound along its velocity, cap `LAG_COMP.max`
    0.3 s; capitals unchanged, they're big and slow). Test in coop.test.ts.
  - Ping now a real round trip on the fast lane (ping/pong every 0.5 s), shown with the route: "direct" or
    "relay" (from the WebRTC selected candidate pair's types).
  - Two-window check through the real broker, direct and forced relay: joined, played, "ping 170 ms · relay",
    bolts from the guns. (The direct run ended early: idle host + guest flying straight into wave 1 at x1.5 can both
    be down inside 15 s; same with and without lag compensation on the same seeds.)
  - Server comparison for 3+ players (step 2): DigitalOcean droplet ($4-6/month, one region, full Node) can run
    the sim with server-side WebRTC (`node-datachannel`), i.e. keep this lossy lane; Cloudflare Durable Objects
    are near players and free to start but WebSocket only (TCP: a lost packet holds up the rest) and bill wall
    time while a game ticks (free tier ~28 game-hours a day). Recommendation: DigitalOcean.
- **Co-op on our own game server** (owner after step 1: "it still doesnt work good ... if we use digital ocean can
  we drop the 2 free services"; chose a bare IP over a free sslip.io name or a domain; "yes do it all").
  - DigitalOcean (owner's account, `doctl` logged in by the owner with `--access-token "$(pbpaste)"`): droplet
    `driftline` s-1vcpu-1gb ($6/mo; the $4 512 MB one risks running out of memory on npm installs) in fra1 (closest
    to the owner's time zone), Ubuntu 24.04, reserved IP 146.190.176.144, cloud firewall (22, 80, 443 tcp; 40000-40199
    udp), new key `~/.ssh/driftline_ed25519`. Node 22, swap 1 GB, certbot 5.12 (snap) with a Let's Encrypt IP
    certificate (shortlived profile, ~6.5 days; IP certs GA since 2026-01; no email given), renewal hook copies it
    for the service user and sends HUP (server swaps certificates without dropping games).
  - The server (`server/main.ts`, bundled by vite.server.config.ts with node-datachannel external): its own small
    WebSocket implementation (no `ws` package), one WebRTC data channel per player (negotiated id 1, unordered, no
    resends; offer from the browser over the WebSocket), and the rooms from `src/net/room.ts` (Lobby/Room/Seat,
    DOM-free, tested over loopback links) stepped at 60 Hz. Everything also works over the WebSocket alone
    ("fallback"). No STUN/TURN: the server has a public address. PeerJS and the Metered relay are gone.
  - Every player is now a client (GuestNet, tracked by callsign since slots shift when someone leaves); the opener
    just gets the code. Up to 4 pilots (`COOP.maxPilots`, names Kestrel, Wren, Merlin, Shrike; `COOP.perPilot` 0.5
    more wave per extra pilot), anyone can leave (incl. the opener) or relaunch.
  - Version check: `__NET_VERSION__` = hash of src/sim, ai, game, net and server/ (scripts/netver.mjs) instead of
    the per-build id, so UI-only pushes don't need a server deploy; the server bundle carries no build number, so
    `deploy.sh` restarts only when it really changed.
  - Checked: 119 tests; two WebKit windows through a local server ("ping 2 ms · fast") and through the droplet from
    the owner's Mac ("ping 64 ms · fast"), no page errors. CI deploy (a forced-command deploy key in GitHub
    secrets) was held back for the owner's OK; deploy is `scripts/deploy-server.sh` for now.
- **Co-op demo by script** (owner: "demo it yourself with the two window, and move the players around"). Two WebKit
  windows through the droplet, classic keys scripted for 30 s, `?netdebug` meter (app/netDebug.ts: per drawn ship,
  the change in per-frame movement; > 2 m = a visible jerk) and `?mute` (owner: test sound "annoying").
  - Found and fixed: own escape pod predicted as a fighter (now `shipCmd()` shared with step.ts); a scooped pod
    snapped up to ~70 m onto the tow line (now reeled in, `SCOOP.reel`); own towed pod tugged back and forth
    (follows the tug as drawn); own-ship corrections snapped halfway at once (now drawn away over ~8 frames,
    `NET.settle`). An early meter that used stored velocity overcounted towed pods (they swing round a turning tug).
  - After: weaving at 566 m/s for 30 s, own ship 0-2 jerks / 1920 frames, the other pilot 0-1, ping 72-78 ms
    "fast", snapshots ~1.3-2 KB. The other pilot is drawn ~0.19 s behind (interpolation delay + one way).
  - Note: scripted pilots flying straight at wave 1 were both down in 5-10 s; co-op wave 1 (x1.5, 900 m out at
    launch) may be harsh for real players too.
- **Co-op names** (owner: "both players are kestrel?", then "make the lines use the right name, and make it
  clear to player when he starts who he is"). Callsigns were already right (host Kestrel, joiners Wren...),
  but the radio called everyone Kestrel. Lines now carry `{you}` (chatter.ts `named()`/`together()`): kill and
  ace-down calls name the pilot who scored, order replies the pilot who gave the order, Vesk's taunt and a
  wingman's "That one is mine" the nearest pilot, wave calls every pilot ("Kestrel and Wren, ..."). Single-player
  is unchanged (Kestrel). 30 new Kokoro recordings (each named line x Wren/Merlin/Shrike). Wingman orders now
  get replies from any co-op pilot, not just the first. In game: "You are Wren / Flying with Kestrel" banner
  for 6 s at start and relaunch, "You're Wren · ping..." line; host card says "You'll fly as Kestrel".
- **Server deployed by CI** (owner OK, 2026-12-17; asked whether the server should be its own repo: no, it is two
  files around the same sim/game code and must ship in step with the page). A new ed25519 key whose line in the
  droplet's root authorized_keys is `command="/opt/driftline/deploy.sh",restrict` (checked: asking it for a shell
  runs the install script instead); private half only in the repo secret `DRIFTLINE_DEPLOY_KEY`. pages.yml deploys
  the server after verify/build and before the page; a failed server deploy stops the page deploy. Removed the
  relay leftovers (repo secrets DRIFTLINE_RELAY_USER/PASS, `.env.local`).
- **Calm opening** (owner: "need there to be at least 5 seconds when starting to get orientated before first wave
  comes in"). Skirmish and co-op start at wave 0 with `OPENING.secs` 5 on the wave timer; wave 1 then jumps in
  ahead of the launch heading (`Game.open`, 780 m solo / 900 m co-op as before), so first contact is ~7-8 s in.
  Control: "You are clear of the deck, {you}. Get your bearings: raiders inbound." HUD: "Launch" top right,
  "First wave in N" by the ship.


## 2026-12-17: Breakwater (convoy escort; co-op host picks the mission)

Owner: "escort 5 transports in v formation... open space, asteroid field, open space... 3 + 2 + 2 waves... at least 20
seconds between waves... 10-15 AI allied fighters, names only". Then the station became "3 friendly capital ships
(modern ones) that jump in", with tension: "huge wave of enemies detected incoming, but just as they arrive the
carriers jump in hooray". Win "as long as any transports make it"; carriers' wow is "their own turrets and/or beams
and/or flak cannons"; "use gemini to draw things"; solo too. "lets not worry about how hard it is... id rather test
that myself": waves are first guesses (w1 ~6 ships up to w7 ~33, + minPilots extras per extra pilot).

- New sim: `sim/jump.ts` (jump in from JUMP.dist behind, 1.6 s, can't be hurt mid-jump; jump out -> 'arrive'),
  flak shells (`Shot.k 'f'`, proximity/time fuse, area damage to enemy fighters; `FLAK`), V-formation convoys
  (`Ship.vee`, `convoyThink`, lead = front-most ship with engines; `CONVOY`), escorts (`Ship.escort`, `ESCORT`).
- Ships: `transport` (Wayfarer, CAPITAL_SCALE 2) and `bastion` (Bastion battle carrier, 2.6; wid matched to the sprite).
  Gemini sprites + damaged hulls, `part-flak`, `part-beam-friend`, `fx-rift` (scripts/sprites.py).
- Mission engine: conds `wp`, `fewer`, `hostileNear {of}`; actions `spawn {rel}`, `speed`, `relaunch`, `jumpOut`,
  `alert` (HUD blinking contact count); SpawnSpec `vee/escort/jump/minPilots`; `MissionDef.coop`.
- Co-op: hello carries `mission`; Room runs `newCoop(seed, loadouts, mission)`; host card offers Endless / missions.
- Snapshots: arrays keyed by id or rock `seed` (unique via `freshSeed`), order sent only when it changes; still
  fields don't drift. Rock diffs went from ~12 KB to ~0; Breakwater with 2-4 pilots ~3.5-4.5 KB/snapshot.
- Perf (this Mac): 159 ships 0.26 ms/step; Breakwater peak ~55 ships 0.16-0.37 ms/step.
- Headless runs with AI stand-ins for the players mostly lose (seed 4 solo won at 392 s); the flow test in
  tests/breakwater.test.ts makes the transports and player unkillable and checks order, gaps, fleet, win.
- Wing slots past 1 sit further back (chevron), so big wings don't stack in one line.
- Co-op lobby (owner: the game started the moment a 2nd pilot joined, so a 3rd/4th missed the start): a room
  waits until its host launches (`launch` msg); everyone gets `lobby` (callsigns in joining order, the mission) on
  every join/leave; if the host leaves first, the next in line hosts. Launching alone works; late pilots still drop in.

## Planned, on hold (owner, 2026-12-17): dev and main, two sites

Owner: "two public sites, and two branches? dev and main, so we can test new changes on dev before merging, and
maybe a way for an installed app on mobile to switch between the two". Then "lets hold off on dev for now, but save
plan". The plan, as agreed in outline:

- Branch `dev` from `main`. Approved pushes go to `dev`; the owner says "merge" to put `dev` into `main`.
- Pages has one site per repo: the workflow (on a push to either branch) checks out and builds both and deploys
  `main` at /driftline/ and `dev` at /driftline/dev/ (`base: './'` already makes the build path-independent).
- A second co-op server for dev on the same droplet (systemd unit `driftline-dev`, own wss port and UDP range,
  firewall opened), deployed from `dev`; the page picks its server by build (`SERVER` in src/net/client.ts). Needed
  because a page only joins a server of its own `__NET_VERSION__`.
- Installed apps: a dev manifest ("Driftline Dev", orange DEV icon badge, own id/scope /driftline/dev/), so both can be
  installed with separate saves; plus a hidden in-app switch (tap the build number 5 times: "Switch to dev build" /
  "Back to stable"). Menu shows "DEV build N" and a DEV tag in game.
- Fix public/sw.js first: its activate step deletes every other cache on the origin, so stable and dev would wipe each
  other's offline cache; delete only its own old versions (shared prefix per build).
- Update CLAUDE.md: push to `dev` by default.

## 2026-12-17: phone audio (owner: Pixel 9 sound stopped once then came back; Galaxy A17 often garbled)

- Boost held past empty flickered on/off ~12 times a second (fuel crossing 1 each frame); each one replayed the
  1.2 s ignition sound and pulsed the thrust. Now `afterburner.relight` 15: once dry it waits until refilled.
- Co-op: missile voices were keyed by Shot object, and a guest's shots are new objects every frame, so every
  missile's voice was rebuilt each frame (dozens of overlapping voices). Missiles now carry `id` (world.nid).
- Busiest second of Breakwater near the player: ~57 shots, 33 impacts, 16 explosions. Phones (`Sound.lite`) now
  use `latencyHint: 'playback'` (bigger buffers), a shorter reverb and a budget (`BUDGET` in sound.ts: 10 gun
  voices, 14 short effects, 2 other engines, 3 missiles); own hits and big/close booms always play.
  Owner: "realistically can't hear it all anyway": past half the budget a sound must be louder (closer) to get in
  (`room()`), so faint far-off sounds drop first; own guns/hits and capital booms always play.
- Audio stopping: the context is resumed on its statechange, on page visible, and on the next tap/key.
- Performance (owner asked for more, beyond audio): `?perf` meter (app/perf.ts: fps, ms per frame, game vs draw
  time, canvas pixels, ships, particles, live sounds). Phones lower the render scale automatically (`LEVELS`
  1/0.8/0.65/0.5 of the capped 2x density, never under 1x) after ~2 s under ~48 fps, try one step up after 20 s
  smooth, and hold if that dropped again within 15 s. Measured here: Breakwater server step ~0.23 ms, a player's
  per-frame network work ~0.2 ms, so drawing is the suspect on budget phones. Not done yet (owner to send ?perf
  numbers from the Galaxy first): lower particle cap on phones, background drawn once, cull tiny/off-screen detail.

## 2026-12-17: rescues in single player, split co-op wings, co-op aiming, pinch zoom

Owner: "allow wingmen to bring players eject pod back twice in single player", "all wingmen should have unique
names", "in co-op, the ai wings should split and form up on each player", "transports should be closer together",
"is the auto-aim feature somehow affected by co-op? ship is turning in unexpected ways", "pinch/spread to zoom".
- Single player (missions except training, and skirmish): shot down with rescues left (`RESCUE.count` 2), you eject;
  the nearest free wingman (`Ship.rescue`) scoops the pod (pods.ts lets that AI scoop) and lands it on Halcyon's
  runway (pilot.ts `rescueThink`); you relaunch from the deck. Another wingman is sent if the first dies; none left
  = over. Skirmish now has Halcyon 1.5 km behind the start. Timed: 9-25 s from eject to relaunch per mission.
- Breakwater: Rook flight = Rook, Jackdaw, Raven, Magpie, Crow; Talon flight = Tern, Petrel, Gannet, Skua, Fulmar,
  Auk (were numbered). V slots 300 m back / 250 m out per row (were 420/380).
- Co-op: the free AI wing (not escorts/convoy) is shared evenly between pilots (`Ship.wingOf`, `splitWing`, kept
  stable; a joiner takes some from the biggest wing), forms on its own pilot (falls back to the first flying one
  while theirs is in a pod) and takes only that pilot's orders; only their own wingmen answer.
- Co-op aiming: on a choppy link (30% of steps delivered late) the own ship's heading snapped up to ~20 deg when the
  server's correction arrived (positions were eased, headings weren't). Headings now ease in too (`offA`,
  `NET.snapTurn`); test: worst per-frame jump < 5 deg. Own target changes count at once locally (prediction applies
  pending `tgt`), and phone auto-target doesn't switch while Guns is locked on a target (it swung the nose).
- Pinch (two fingers down together) or mouse wheel zooms, `CAMERA.userMin/userMax` 0.5-2x on top of the automatic
  zoom, saved (`driftline-zoom`).

## 2026-12-22: phone aiming felt like it wasn't yours

Owner: "the auto-target auto-turning makes it feel a bit like you are not really in control, and the turning lock
while firing (to allow strafing) is good on one hand but ... user wants to keep firing while chasing or aiming".
Cause: holding Guns locked the nose on whatever auto-target had picked, anywhere around you (0.55x turn rate),
and the stick then only slid the ship.
- The lock engages at the press only if the target's aim point is within `STRAFE_LOCK.grab` (0.7 rad, ~40 deg) of
  the nose; otherwise Guns just fires and the stick steers. A lock lasts the press (ends on release or kill).
- While locked, the stick picks: within `chaseIn` (0.7) of the target = chase (nose follows the stick, gimbal
  aims); past `chaseOut` (0.95) or centred = strafe (nose on the target). `gunsAim()` in assist.ts.
- Auto-target only picks within `ASSIST.cone` (1.05 rad, ~60 deg) of the steering direction and never switches
  while Guns is held. A new target's bracket closes in from 2.6x size (hud.ts) so the change is visible.
- Not done: an "aim help" strength setting; tilt to slide (owner's idea, unsure; see the chat of this date).
- Same day, owner: "at times it seems that it turns my ship 180 degrees around". A lock lasted the whole press, so
  a target flying past dragged the nose round (simulated: 179 deg with the stick pushed forward). The lock now lets
  go once the aim point is over `STRAFE_LOCK.release` (1.2 rad, ~70 deg) off the nose, until the next press.
- Same day, owner: "still a bit weird, plus a bit harder to hit enemy ... no auto-turning or auto-strafing. Instead
  the firing button when held also works as a joystick to slide". The Guns lock (`STRAFE_LOCK`, `gunsAim`) is gone:
  holding Guns and dragging the thumb slides the ship that way on screen (any direction, chosen over the ship's
  left/right since the camera doesn't rotate), `SLIDE` dead 15 px, full at 60 px, 0.8x cruise, added to the Move
  stick's wanted velocity; the nose only ever follows the Move stick. Gimbal widened 18 -> 24 deg (0.32 -> 0.42) to
  make up for no lock. Coach line re-recorded. Next idea (owner): targeting modes (e.g. nearest fighter).

### Slide and gimbal dropped; aim help instead (2026-12-22, later)
Owner: the Guns drag-slide was "still not GREAT"; dropped sliding on phones. Wanted easier lining up that doesn't feel
fake, without the gun swivel; the lead marker "really wasnt all that useful, usually i was just trying to line up with
the actual target". Built (all in `AIM_HELP`, input/assist.ts `aimHelp`, client-side, only sets `Command.turn`):
- steady: small stick moves follow at 0.4 per step, moves over 0.3 rad per step pass straight through.
- snap: stick within the target's radius + 20 m per level (angle, max 0.35 rad) aims the nose at the lead point;
  stays snapped to 1.25x the zone. Only enemy fighters / picked parts in gun range, never a whole capital or pod.
- friction (owner least sure of it): within 2x the snap zone, small moves follow 15% less per level.
- levels 0-5 for snap (default 3) and friction (default 2), saved (`driftline-aim`), on the phone pause card just above
  Resume; the phone buttons now hide while any card is up (they covered its buttons).
- bracket goes white and thicker when bolts fired now would hit (`onTarget` in hud.ts, all devices); lead marker hidden
  on phones.
- gun convergence (sim, `CONVERGE`): the Heron's two wing guns angle in to cross at the target's range (enemy within
  0.5 rad of the nose and in gun range) or 450 m; mirrored by the co-op guest (`portAngle`).
- removed: `SLIDE`, `GIMBAL`, `Command.gimbal`. Training's `{strafe}` on phones is now "tap Dodge to jump sideways"
  (re-recorded). Balance unchanged by convergence: Ore Lane 10/16, Lifeline 5/12 both before and after.
- also: a pod's HUD shield read NaN% (0/0); fixed. `npm run shot -- --pause` opens the pause card.

### Update button for the installed app (2026-12-22)
Owner wanted an easier way to update from the phone. The installed app often resumes from the background instead of
reloading, so it kept an old build. The build now writes `version.json` ({id, version}; vite.config.ts) and the page
checks it 3 s after opening, on coming back to the front, and every 5 min (`app/update.ts`; skipped in dev, file:// and
frames). A different id shows "Update to build N" at the top of any card (menu, pause, debrief), hidden in flight so a
reload never drops a game; a tap reloads (the page is network-first in sw.js; sw.js never caches version.json).

### Snap with the stick let go (2026-12-22)
Owner: "just barely missing target, and not moving at all and it wasnt turning me at all". Snap only ran while the
stick was pushed; with it let go the nose just held. Now with the stick let go the nose is the pointer: a target whose
centre or lead point is within the snap zone of the nose gets snapped onto (nose turns to the lead and keeps tracking
while it stays in the zone). Pointing at the lead point also counts with the stick pushed (before, a fast crosser whose
lead was outside the zone around its centre dropped the snap). Far targets get at least `snapMin` 0.012 rad per level
(level 3: ~2 deg).

### Stick felt less responsive (2026-12-22)
Owner: "in general i feel like the stick is less responsive". The steady filter followed every stick change at 0.4 per
step (about 5 frames to settle) and friction (default 2) slowed it further near the target. Now only a nearly still
thumb is smoothed: k = 0.4 rising to 1 as the change reaches `moving` 0.03 rad per step (a sweeping thumb lags about a
frame, ~1 deg). Friction default 0 (off; the owner was least sure of it), still on the pause card.

### Phone stick: turn with less forward movement (2026-12-22)
Owner: "how can we make it easier to allow turning with less forward movement, right now its not so easy". Speed used
to rise linearly from the 8 px dead zone (20 px = 22% cruise) while the nose only turned from ~15 px. Now
(`TOUCH_STICK`, command.ts `touchSpeed`): no speed within 20 px of where the thumb landed (the nose still turns from
~15 px), then ((px - 20) / 44)^2 to cruise at 64 px: 32 px 7%, 40 px 21%, 48 px 40%, 56 px 67%. Gamepad unchanged.


### Intro movie rebuilt (2026-12-22)
Owner: "the graphics got better when we added the gemini ships, but alot of the rest of it is not great". Found: the gate was two
thin circles, driftlines flat tubes, the thing in the ring a plain hexagon, empty black behind most shots, tiny fighters, a caption
bar over the action, and no sound at all (scene events never reached sound.ts). Same story text, so no re-recording. Now:
- Ships ride `Rail`s (a position for every moment) so framing never varies; guns, beam, damage and explosions are still the sim's.
  `tests/intro.test.ts` checks the scripted kills still land (weapon/hull tuning can break them).
- Scenes: up the current to the gate as a hauler comes through; a hauler cutting driftstone, out to all of Thessaly (rocks sit on the
  rings as drawn, `ringAt`); three shots (gates fail one by one / raiders on a hauler / the Cinderfall comes through and beams a
  hauler); fighters launching down Halcyon's runway; Kestrel close up, wing slides in, first kills; the crystal pulses, title.
- **Story lines rewritten** (owner went through them scene by scene: "'ashen reach' is not something thats clear, is that an area, a faction", "same
  with lark and vane", "'answered' seems weird"). The world, decided here: the player's nation is the **Compact**, and Thessaly belongs to it. The
  **Ashen Reach** is the rival nation across the border. There is enough driftstone; the Compact stopped selling it to the Reach after a border war
  three years ago, so the Reach's gates went dark and its fleet raids on its last fuel. **People built the gates** (owner: if they are of known
  build, "its weird they would mysteriously react to the pulsing"). The thing in the ring is a giant driftstone crystal, pulsing like a signal,
  and nobody knows to where or to whom (why the Reach listens to the deep ring). Dropped: it lighting dead gates. Ships can also jump without a gate (rifts), so never say "only" a gate can. The Halcyon is introduced as "an old Compact
  carrier" (owner: "do we know what the halcyon is?"; a line on fighters launching from her deck was cut: "not needed"). Kestrel scene: the two
  kills are training drones, with name tags on Lark, Vane and the drones. Scenes 3 and 6 are longer (intro ~87 s). Lifeline: "A driftstone crystal, bigger than any ship. It lit up when
  we scanned it". Training briefings no longer say you can't be shot down.
- **Gate and driftstone art by Gemini** (owner: "the gates themselves and the driftstone are the worst looking part"; both were code-painted
  first). `SCENERY` / `PICKS` in sprites.py: `gate`, `spire` (the thing in the ring), `driftstone` (asteroid with a vein), `shard`. The key is in
  the owner's `~/.zshrc`, which tool shells don't load: `zsh -ic 'export GEMINI_API_KEY; python3 scripts/sprites.py gen <name>'`. Given a layout
  picture, Gemini kept it and built rings round it; a plain description of two separate crescents worked (gate-c), then a second edit put it on
  magenta. Other designs are in `shots/sprites-raw/` (spire-b, driftstone-b).
- Gate shape, before that art: first try (a clamped ring round a blue whirlpool) looked like Stargate, dropped (keep it original). Now two armoured
  crescents holding open a curtain of light; ships are clipped at the curtain so they really come out of it.
- Captions fade out once read; small Next/Skip in the corner. Scenes advance on scene time (`SCENE_SECS`), not a timer.
- Music: synth pads, one mood per scene (`audio/score.ts`), one oscillator per note on phones.
- Checked in Chromium at 1280x760: 60 fps in every scene, no errors, output peak about 0.8. Not heard by ear; not run on a real phone.

## Smooth motion on desktop (2026-12-22)

- Owner: "choppier on desktop than on mobile", "it has this blurry choppy look" (the game, not the intro). Measured in Chromium on the owner's
  MacBook (120 Hz, 3024x1726): steady 120 fps, ~1.5 ms of drawing per frame, so not slow. But the sim steps at 60 Hz, so exactly half the frames
  moved no ship while the camera moved every frame: at ~550 m/s the player's ship shook ~17 device px on every frame (a double image). 60 Hz phones hardly show it.
- `render/smooth.ts`: after each step `note()` records how far every ship moved and turned (turrets too); each frame `during()` draws the world
  carried on by `acc` at that pace, then restores the exact numbers (test). Carried forward rather than blended from the step before, so it adds
  no control delay. More than 250 m in a step counts as a teleport. Rocks already did this (`lead`); they now also hold still on pause.
  The mouse aims from where the ship was last drawn. Shake after: 0 px median in calm flight, only the camera shake from hits is left.
- Not changed: engine particles are emitted per frame and their drag is per frame, so trails differ a little between 60 and 120 Hz.
- Owner, after trying it on the MacBook: "its fixed".

## Flight school legs longer again (2026-12-22)

- Owner: "the waypoints are too close, its too quick" (second time; the first doubling was in "Flight School legs longer"). Flat out (~550 m/s) the
  old legs took 2.7 / 5.1 / 7.4 / 9.5 s (move, turn, boost, brake) while the coach's lines run 5.8 / 5.2 / 3.9 / 9.2 s, so she was still explaining one step
  as the next began. Now ~4 / 5 / 7 / 6.7 km and ~4 km to the runway: 7.3 / 10.2 / 11.1 / 14.4 s flat out. Scripted (cruise speed) pilot: ~60 -> ~97 s.
- The boost leg was tried at 9 km: a full tank only covers about half, so "burn most of the way" stopped being true; 7 km keeps it (54%).
- A test flies it flat out and checks each step lasts longer than its spoken line.

## Markers stay on top of the HUD cards (2026-12-22)

- Owner: "the marker needs to stay on top, now it gets hidden ... behind the card on the top right when dialog is happening". The nav marker and the
  off-screen target arrow were drawn before the panels. Now both come last, and `clearSpot` (render/edge.ts) slides an arrow in along its own
  direction until it and its label clear every card (comms, objectives, target, status, radar; the phone's comms line and top-right block).
  A marker on screen but behind a card gets its ring on top plus an arrow beside the card. Only a window too small for any clear spot overlaps.
- The arrowhead was nearly equilateral (you couldn't tell which way it pointed) and the label printed over it: longer notched head, label behind it.

## Dodge barrel roll (2026-12-22)

- Owner: "can we have dodge do an animated barrel roll?". `render/roll.ts`, started by the `dodge` SimEvent (so enemies, Vesk and co-op pilots do it
  too), toward the side the dodge throws the ship. Cosmetic: flight, hits and gun aim are untouched.
- The art is one flat top-down picture. Squashing it alone looks like a card flipping, so the hull gets a thickness profile (fat middle, thin wings)
  and is turned in 56 slices with perspective, a darker belly and a glint. Edge on, the wings are see-through and the hull first split in two; a
  flank painted from the picture's middle now fills it. Built on a scratch canvas in whole pixel rows so no seams show.
- 0.6 s of the 1.6 s cooldown, fast at the start and settling at the end. Wingtip trails (0.4 s) draw the corkscrew; round line ends beaded, so butt ends.
- **Dodge moves you left or right** (owner: "it also needs to move the player left or right when it roles"). Two causes, measured. A dodge went the way
  you were steering, so W + dodge from rest moved 0 m sideways. And at speed it did throw the ship ~100 m aside, but the camera kept up, so it shifted
  ~15 px on screen. Now a pilot's dodge is always 90 deg off the nose (`dodgeAngle`): the side steered to, else against a sideways slide, else
  alternating; AI ships keep their old rule (across the bolt). `DODGE_CAM` (view.ts) holds the camera back 0.4 s, then closes at 2.6/s:
  ~75 px at full speed, ~120 px when slow (desktop), ~60-95 px on phones. The kick itself is the same strength.
- **Guns no longer converge** (owner: "i think i liked it better when the two lasers didnt converge"): `CONVERGE` and `portAngle` removed (sim and co-op
  guest). Bolts leave +-14 m and stay there: dead on, both hit even an interceptor (13 m + 2 m margin); a little off, one does. Balance with the
  idle player unchanged: Ore Lane 10/16, Lifeline 5/12.
- **Dodge while manoeuvring** (owner: "if im manuevring alot when i push q, its sideways effect seems minimized"). The throw was added to the ship's velocity,
  so measured against not dodging, 0.4 s later: straight 72 m; strafing right + dodge right 0 m (all of it over the speed limit); W+D 30 m; just after
  switching sides or a flick turn ~0 m net (it only cancelled the slide). Now a slide the other way is stopped first and the speed limit is raised by the
  throw, easing back over `DODGE.over` 0.7 s: 91-280 m in every case, 98-215 px on screen. Pilots only; AI dodges as before.

## The Caldan Republic (2026-12-22)

- Owner: "it doesnt make sense that the compact only has the halcyon defending thessaly, also i dont like the name the compact". Name: "the republic, stuff like
  that", then "Caldan Republic, caldonians i like that" (a quick web search found no game faction called that; not a trademark check). Turned down: the big
  carriers can't enter the rings. Owner's own answer: "lets make the scale bigger, and then you were hoping to be assigned to the new fancy ships but instead
  were assigned to a halcyon, an old carrier in a boring sector of the asteroid belt".
- So: two hundred star systems, the whole border burning, the new carriers on the front, and Thessaly is a backwater (no longer "the richest seam ever found").
  Breakwater's Bastion carriers are those new ships. 7 lines re-recorded (5 narrator, 2 Resolute).
- Intro scene 4 is "Your posting", 19 s in two shots: three Bastions with fighters, then on "Instead, you got the Halcyon" (`POSTED` 7.2 s) her deck with
  two launches (was six) and the haulers. Music for it rises, then falls. Checked in screenshots, desktop and phone; not heard by ear.

## Music (2026-12-22)

- Owner made four tracks in Suno (prompts in one key and at 70/140 BPM so they mix) and asked: "how can we make it slow down the games loading and deploy
  process as little as possible?" Replaces the synth pads (`score.ts`, removed); the game itself had no music before.
- Size: originals 14 MB (kept in `music-src/`, not in git) -> 3.2 MB AAC 80 kb/s (`scripts/music.py`): intro 94 s, calm 82 s, battle 55 s, boss 89 s.
- Loading: separate files, never in the script or `dist-single/` (so that build has no music); nothing before the page has loaded; the intro's track while the
  title card waits, the rest after the first tap, one at a time, low priority; cached by the service worker under hashed names. Data-saver browsers and `?mute`
  get none. Decoded at 32 kHz (24 on phones) to save memory. Not in the net version, so a music change never restarts the co-op server.
- Intro cut: the song from 4.2 s fits as it is up to Kestrel (its hush falls on the Halcyon, drums return with Kestrel), then its later hush, then the last
  chord on the title (88 s). Next/Skip jump the music along.
- Checked in headless Chromium: load order (also at 4 Mbit/s), scene sync within 0.1 s, calm -> battle -> boss -> calm, volume, pause. Loop joins measured (no
  more abrupt than the beats around them). Not heard by ear, not run on a phone.
- Menu: "The story so far" moved from Free play to the top and renamed "Intro story" (owner).

## Lined-up shots reach capital parts (2026-12-22)

- Owner: "easier to hit subsystems, like especially the shield generator, you need to be almost on top of it ... if you are lined up with a subsystem and guns
  are in range, it should hit whatever system is first in line". Cause: over the deck a bolt flew 40 m (160 m at a picked part) before striking plating, but the
  destroyer is 1118 m long with the generator in the middle: untargeted, it couldn't be hit from any angle tried at 150-750 m; picked, not from bow or stern
  until ~150 m (station: most angles).
- Now a pilot's bolt with a live part on its line within its remaining flight goes on to the first one (`targets.ts firstInLine`). AI pilots keep the old rule
  (balance unchanged: 10/16, 5/12). With no part in line it still strikes plating at 40 m, so strafing keeps tearing the hull. Co-op draws own bolts by the same
  rule (they used to vanish at the hull's edge). The white bracket on a part means it's first in line.

## A pause before "Kestrel" (2026-12-22)

- Owner: "sometimes in dialog, there needs to be a comma before kestrel". The commas were written; the voices left 0-70 ms there in most lines. Other punctuation
  didn't help every voice. `scripts/voice.py` now tops the gap up to 160 ms at the quietest spot before the name; 48 lines re-recorded under new keys
  (`voiceKey.ts`, so browsers don't keep the old files). Measured, not heard by ear.

## Breakwater harder and spread out (2026-12-22)

- Owner: "its too easy, but also the enemies seems to concertate on the player, lets spread the ships on the incoming waves out more, so they are flanking more,
  and lets remove the shield generators from the transports. also lets stop having killed wingmen always come back, lets have a percentage that eject in time".
- Measured with a bot flying the Heron (wingman AI, 1 km ahead of the convoy as a player does), 8 seeds, before: up to 10 enemies on the player at once, 3+ for
  16-31 s; 14% of targeting on the convoy; no transport lost before wave 7; 13/13 wingmen after every wave. Cause: every enemy but the bombers picks the
  nearest fighter, each wave was one ball ahead, and the player is out in front.
- Now: 2-4 groups per wave from different sides; `HUNT.crowd` 1100 m per comrade already on a target; bombers and every other raider after the transports. Most
  on the player at once 2-3 (rarely more), ~5% of targeting on the player, ~37% on the convoy. Transports: no generator, shield 520 -> 0.
- Spread out alone made it easier (8/8 wins, no losses), so waves grew (solo 4/6/8/9/11/13/33 -> 7/9/14/12/18/20/36) and allies' extra hull went 1.7 -> 1.4. It tips
  fast: hull 1.1 with 8/12/17/19.. = 0/8; 1.7 with +15% waves = 1/6; as shipped 6/9, 0-2 transports lost.
- Ejecting: 50% by a deterministic roll at death (`m.gone`). Lark and Vane never die in the story: their failed roll is "Ejected, but hurt. They will not fly
  again today." (2 lines recorded). Only where the mission relaunches fighters; elsewhere nothing changed. Escorts now fetch the player's pod when no
  other wingman is left.
- Owner after playing it: "its better, still a bit too easy... only lost one wingman. tweak it a little and push". Second step: one more raider in every wave
  (solo 8/10/15/13/19/21/37), allies' extra hull 1.4 -> 1.25. The plain bot is weaker than the owner, so it was also run with its gun damage x3 / x6 and slow
  hull repair (6 seeds each): before 6/6 and 6/6 wins; now 3/6 and 6/6, wingmen shot down 5-14 (x6). One step further (hull 1.15, 2-4 more ships in most waves) = 0/6
  at both strengths. Plain bot now 1/9 (was 7/9 in the same run).

## Breakwater's finale, jumps and acted wingmen (2026-12-22)

- Owner: "just one carrier jumps in between you and the approaching forces, and can we make its flak cannons have a sort of battlestart galactica style effect?";
  "the transports shoudl wait behind the capital ship until enemies are cleared". Resolute alone, 1450 m ahead of the lead, side on; Meridian and Steadfast are gone.
  Batteries fire every 0.12 s (was 0.5, three ships): half the shells are aimed, half (all of them while the enemy is out of range) go to a wall 760 m out, 0.55 rad
  either side. First try had the wall 1350 m out: off screen. Each burst crackles with 3-5 smaller pops and leaves soft smoke 2-3 s. Convoy speed 0 when she
  arrives; it leaves when w6 and w7 are entirely gone (was: 2 left). Strong bot 6/6, finale 30-48 s, she takes ~no hull damage.
- "how do the transports jump away without jumpgates", then "maybe smaller distances can jump alone?": that's the rule now (briefing, and Resolute's last line).
- "a better jumping in effect its weird": the old rift was drawn across the middle of the arrived ship, with a stretched ghost. Now a tear off the stern; the hull is
  clipped to what's through it, lit near it, and it snaps shut. JUMP.time 1.6 -> 2.2 s.
- "there isnt enough emotion in the wingmen dialog recordings": Kokoro has no emotion control. Chatterbox (MIT, `~/chatterbox-tts`) copies the same two voices with an
  exaggeration setting; 3-8 takes a line, kept only if Whisper hears the right words, then the most pitch movement that still sounds like them. Both wingmen used to
  say identical lines; now each has their own. Its recordings carry an inaudible Perth watermark.

### Losing your ship, the phone stick, and targeting (2026-12-22)
Owner: "sometimes when battle is very busy with wingmen, i loose track of which ship is mine", then "the issue is when wingmen are crossing over you
back and forth"; "we need alter the joystick movement as sometime i find myself flying out of the field, i guess because its not moving forward as much
as i expect"; "target button should target next closest target and auto target the next closest after that".
- **Wingmen crossing**: they steered round rocks and hulls but never round you. `clearPilots` (`CLEAR`): one that will pass within 140 m in the next 1.2 s
  slides round, aim unchanged (90 m in formation, whose slot is ~100 m off). Breakwater bot, 4 seeds: crossings 22 -> 7 a minute, a wingman over you
  8.5% -> 1.3% of battle time, enemies down 132 both. Drawing: white ring + nose pointer (`OWN`), own ship last, friendlies within 130 m fade to 35% and
  lose their label (`OVER`).
- **Stick**: it was raw thrust, so any steady push ended at top speed (566 m/s) and a light push after a turn barely touched the old momentum: full
  speed, turn 90 deg with a 30 px push = still flying 72 deg off after 4 s, 2.2 km wide. Now a throttle (`AGILE.chase` 7 along the nose, `side` 3 across):
  the same turn is on course in 1.2 s, 211 m wide; full push 1.55 -> 0.73 s, 557 -> 247 m. Top speed unchanged; 32 px holds 136 m/s, 40 px 238, 48 px 344
  (after 0.5 s: 34 -> 133, 96 -> 231, 188 -> 328). `TOUCH_STICK.curve` 2 -> 1.1. Just after a dodge the side braking is `thrown` 0.6 so the throw survives:
  straight 89 -> 114 m, but mid-turn 131 -> 119, 210 -> 183, 257 -> 210. Keys, mouse and gamepad unchanged.
- **Targeting**: `closestTarget` (fighters first, capitals count 1500 m further; a dead part hands on to the closest live part of the same ship) replaces the
  phone's ahead-only cone, which is safe now that nothing turns the nose toward a target far off it. `nextTarget`/`pressTarget`: outward from the closest,
  skipping ones just seen; 3 s without a press starts over.
- Test trap: `spawnShip` gives the AI's assist controller; a test of the player's flight must set `assist = false` (two phone tests weren't).
- Balance: Ore Lane 11/16 (was 10), Lifeline 5/12; Breakwater bot (K=2, 12 seeds) 5 wins, build 57 4.

### Breakwater wave 6 eased (2026-12-22)
Owner: "im having trouble getting through the second to last wave". The bot (K=2, 12 seeds) agreed: 5 of 12 got through, 6 of the 7 losses in wave 6. By then
most wingmen are gone for good, so every enemy hunting the escort (`hunt: 'escorts'`) landed on the player (up to 11 at once). `HUNT.onPilot` 4: past
that they go for the transports. Alone it stopped the pile-up (11 -> 4-5) but still 5 of 12; with wave 6 at 19 ships (bomber 6 -> 5, raider 9 -> 8) 8 of 12;
at 17 ships also 8, so 19 it is. Waves 1-5 and 7 unchanged.

### No ring round your ship (2026-12-23)
Owner: "i dont like the circle around the players ship". The white ring, nose pointer and glow (`drawOwnMark`, build 58 only) are gone. Kept: own ship drawn last,
friendlies over it fade (`OVER`), wingmen go round it (`CLEAR`).

## Runway wording and a quieter deck crew (2026-12-23)

- Owner: "since you dont technically need to enter the runway from behind, we should change it to just come to a stop on the runway". Changed the runway label
  and the Ore Lane briefing. Venn's Flight school landing line is changed in `docs/STORY-PLAN.md` only: it is voiced, and that script waits for approval.
- Owner: the repair audio plays too often, "it should not play again until lets say 10 seconds has passed". Every drift off the landing stretch (or over
  `BAY.maxRelSpeed`) and back counted as a new landing. The `bay` event now carries `again` within `BAY.quiet` (10 s) of the last moment of repair
  (`Ship.bayT`, not sent to guests); the chime and the deck line skip those. Repairs and the tutorial's landing step still count every landing.

## Flight school story (2026-12-23)

- Script in `docs/STORY-PLAN.md`. Owner: dropped the used-callsign idea; Kestrel speaks, a man's voice (`am_fenrir`: median 128 Hz against Lark's 109; acted).
  18 lines recorded.
- Mission action `chat`: lines one after another, each with its length (`secs` = recording + 0.8 s; voice.test.ts checks). A stage starting drops lines not yet
  begun, or with `carry` puts them behind the instruction (marker 1; the landing instruction). A line being said is finished, never cut off.
- First plan was "flying off skips the talk". Not done: the hint says fly, so nearly everyone would have lost the opening. The talk goes on until the next
  instruction is due. The landing instruction comes after the marker 4 talk or 1.7 km from the runway (2.4 km lost Kestrel's family line at 300 m/s).
  Flat out (7 s legs) Vane's "And you got the Halcyon" and most of the marker 4 talk are still dropped.
- The landing wins at once (progress saved, step times right); the end card waits for the talk (~33 s after landing) or a fresh press of fire.
- Wingmen in formation: speed limit = the leader's + `FORM.catchUp` 160 m/s (`Command.pace`, AI only; it scales thrust too). Were 1-3 km behind flat out; now
  within 140 m, never nearer than 59 m. Balance, idle player: Ore Lane 11/16 (was 10), Lifeline 5/12 (same).
- Checked: tests, and the built page flown in headless Chromium (skip and full wait). Not heard by ear.

## Loading by mission (2026-12-24)

Owner: "how do we keep the game from taking too long to load ... only loads what it needs when it needs it", "also clean up levels that arent currently being played".

- Before: all 44 pictures were data URLs inside the script (2.8 MB compressed, downloaded again on every update, ~80 MB unpacked, never freed); every voice line heard stayed unpacked in memory; the offline cache kept every old build's files.
- Now each picture is a hashed file (`render/art.ts`). `needs.ts` works out a mission's pictures from its spawn groups: Flight school 0.48 MB, Live fire 0.24, Capital ships 0.83, Ore Lane 1.12, Lifeline 0.87, Listening Post 1.20,
  Breakwater 1.19, endless 0.55. Script ~0.1 MB compressed. The intro loads one scene ahead, pictures and narration.
- A picture that's drawn but not loaded is fetched on the spot, with the painted stand-in shown meanwhile. Launch waits for pictures only (bar after 0.15 s, flies anyway after 20 s); voice lines come after them, compressed
  (~25 KB each), and are unpacked only while waiting to be said.
- Freed when the next briefing opens (or a skirmish, co-op game or replay starts), not at the menu: the last mission is still drawn behind it. `?perf` in headless Chromium: Breakwater 39 MB, then Flight school 20 MB.
- Offline: `scripts/files.mjs` lists the build's files; the page (`app/offline.ts`, 15 s after loading) deletes our cached files that aren't listed, only if the list is this same build's and the start page has been renewed.
- 1.6 Mbit/s test: menu in 2.2 s; Breakwater launched at once flew after 6.9 s with the bar. A page left open across a deploy can miss a picture that changed (painted stand-in until it's updated).
- `fx-rift.webp` isn't used by anything (the jump tear is drawn in code); it's no longer downloaded.

## Live fire story (2026-12-24)

- Script in `docs/STORY-PLAN.md`, approved by the owner. Hauler Oriel is Kestrel's mother's ship (Ore Lane still needs a line from her, and one if she is lost).
- Lessons worded per device (owner: "right click is only desktop and mobile currently has the aim ahead circle disabled", "it should adapt based on if on mobile or desktop"): whole
  sentences in `ui/prompts.ts` (`gunLesson`, `missileLesson`, `fightLesson`). The aim circle now shows with a controller on a phone too, since that lesson mentions it. A test keeps keys, mouse and circle out of phone lines.
- New step "Form up": ~4 km back to a marker where Lark and Vane join you; the aggressors appear on Vane's last line. Waiting there: ~4 s at 300 m/s, ~8 s flat out.
- Owner: "the wingmen should mainly stay back and let you do it". Before, they won the dogfight alone in 9-33 s with the player idle. Now they hold formation (mode `form`), go in when ordered (then back to formation, `Ship.rest`), or by themselves when Kestrel is under
  half hull (action `wing`).
- With them holding back, two aggressors at once shot down even a good test pilot (10 of 12). So the second starts ~3.5 km further out (arrives ~13 s later) and their rounds do 45% damage (`soft`). Test pilots, 16 seeds:
  clumsy aim 16/16 wins in 20-39 s, mostly own kills; good aim 16/16 in 13-22 s, both kills; idle loses 15/16.
- Phone arrow to an off-screen target sat on your own ship when the target was below you: it kept clear of a 150 px strip along the bottom. Sideways it now only avoids the buttons' real box (hud.ts `coverPad`).

## Mouse flying (2026-12-24)

Owner: "on desktop lets make the ship move as the player moves mouse, so its more like on mobile".
- Before: the mouse only aimed; W A S D moved. Now the cursor is the phone stick with the ship as its centre (`MOUSE_STICK`, `mouseSpeed`): under 18 px the nose
  holds, up to 60 px it turns but brakes to a stop, then faster up to full at 240 px. Phone handling (`AGILE`: turning 1.8x, speed as a throttle) for mouse players, keys too.
- W A S D kept: while one is held they fly as before (ship-relative) and the mouse only aims, so strafing and backing off while shooting still work.
- Boost is always flat out toward the cursor (a phone's boost keeps the stick's share).
- The mouse is ignored as a stick with a controller or touch in use. The window losing focus counts as no mouse, so the ship brakes.
- The camera moves the ship on screen as it speeds up, which changes the cursor distance: simulated at 1000x600 to 1920x1080, it settles with no wobble (at most 3.5 m/s drift late on).
- Venn's keyboard lines for flying and braking re-recorded ("Point the mouse", "Bring the cursor back to your ship"). Classic (N) players hear these too.
- Checked: tests, and the built page flown with real mouse events in headless Chromium. Owner flew it: "it works well". No balance run: AI and missions unchanged.

## Dev server memory (2026-12-25)

Owner: any ideas so the local server takes less memory, without removing features or making anything worse.
- `scripts/dev.sh` starts Vite directly with small-memory Node settings; `npm run dev` runs the same script, but npm itself stays open (~36 MB).
- Measured on throwaway copies, all 65 source files loaded, then 40 edits, two runs each: Vite 89-99 MB before, 67 MB after. Start 160 / 165 ms, full load 44 / 60 ms, an edit showing 4 / 4-5 ms.
- The 512 MB heap cap is far off: the highest peak seen was 118 MB.
- Not worth it: watching fewer folders (no real difference). Serving the build (48 MB) loses hot reload.
