# Driftline

An original top-down Newtonian space sim for the web: Solar Winds-style open systems and story crossed
with FreeSpace 2-style wingmen, capital ships and subsystem combat. Co-op multiplayer is the main
multiplayer goal; dogfighting (PvP) is a secondary mode. Single-player must always work with no server.
Everything must stay original: names, ships, factions, story, art, sound.

## Start here (every session)

1. Read `STATUS.md` (imported below): what's built, owner feedback, what's next.
2. Open only the files the change needs (see Layout); `grep` for names.
3. Run `npm run verify` after every change; for anything visual, `npm run build && npm run shot -- ...` and
   look at the PNG with the Read tool.
4. Update `STATUS.md` at the end of the task. **Don't commit or push**: the owner decides.

## Commands

- `npm run dev`: Vite dev server with hot reload.
- `npm run verify`: `tsc --noEmit` + Vitest (`tests/`, well under a second).
- `npm run build`: type-check, Vite build to `dist/`, then `scripts/inline.mjs` packs it into one file,
  `dist-single/index.html`. That file is what gets published as the claude.ai artifact.
- `npm run shot -- [--name N] [--seconds S] [--cmd '{"thrust":1,"fire":true}'] [--phone] [--start]`:
  screenshot of the built game in macOS WebKit (`scripts/wkshot.swift`, compiled once to `scripts/.bin/`).
  Writes `shots/<name>.png` and prints a JSON summary. It opens the page with `?shot`, which exposes
  `window.__driftline` (`run(seconds, cmd)`, `draw()`, `info()`, `place(x,y,a)`, `skirmish()`); that hook is off
  in normal play. `--place x,y,a` moves the player first (e.g. next to the destroyer); `--skirmish 1` for waves;
  `--sound 1` runs 4 s of combat with Web Audio on first (catches audio runtime errors; nobody listens).
- `prototype/index.html`: the original single-file prototype, kept for reference only.
- **Web app**: pushing to `main` on GitHub (`AharonFeinstein/driftline`, public) runs
  `.github/workflows/pages.yml` (verify, build, deploy `dist/` to Pages):
  https://aharonfeinstein.github.io/driftline/ . `public/` holds the install files (manifest, `sw.js`
  offline cache, icons); `src/main.ts` registers the worker except inside a frame (the claude.ai artifact).

## Layout

```
src/sim/          THE SIMULATION. Pure TypeScript, no DOM. Must stay runnable in Node (server, tests).
  types.ts        World, Ship, Shot, Command, SimEvent. All plain JSON-serialisable data.
  tuning.ts       every feel/balance number: ship classes (SHIPS), FLIGHT, GUN, MISSILE, FLARE, SHIELD,
                  loadout weapons (GUNS, MISSILES, WEAPON_FX, UNLOCKS), ACE, ENEMY_AI
  flight.ts       flight model: fly(), turnToward(), commandForVelocity(), predictPath(), gravity()
  step.ts         step(world, cmds, dt) -> SimEvent[]: weapons, locks, missiles, flares, orders, damage
  capital.ts      capital ships: subsystems, hit routing (shield generator), turrets, beam, hull bumps, repair bay
  targets.ts      targetOf(id) -> ship OR subsystem with world position; isCapital, hullValue (ellipse hulls)
  world.ts        createWorld, spawnShip, byId, nearestHostile
  math.ts         cl, wrapA, seeded rnd (in world.seed), dist, lead
src/ai/pilot.ts   AI pilots: think() and formUp() return the same Command a human produces
src/game/campaign.ts  game rules over the sim: Game state, modes (mission/skirmish), waves, comms, scoring, tickGame()
src/game/mission.ts   mission scripting: MissionDef (spawn groups, objectives, triggers = condition -> actions), check()
src/game/missions/    mission data: training.ts (3 tutorials), oreLane.ts, lifeline.ts, listeningPost.ts; index.ts lists them in menu order.
src/game/story.ts     the narrated intro panels; src/ui/intro.ts plays each as a live engine scene
src/ui/prompts.ts     {dodge}-style control names in mission text, per device (keys / touch / pad)
src/input/assist.ts   phone assists (auto-target, auto-fire, one-tap missile, auto-flares)
src/input/autopilot.ts  click/tap orders for the player's ship (move/hold, attack, escort) -> Command
src/input/        devices.ts (keyboard, mouse, touch, DualSense polling), command.ts (devices -> Command)
src/render/       view.ts (canvas + camera), scene.ts (space, planet, ships, thrusters, shots, predicted path),
                  fx.ts (cosmetic particles from SimEvents), parts.ts (capital subsystems), hud.ts (comms, target, status, power, radar), draw.ts
src/audio/sound.ts  synthesised sound from SimEvents; radio.ts (voice-over radio chain), voiceKey.ts
public/voice/      recorded instructor lines (scripts/voice.py, Kokoro); tests/voice.test.ts keeps them in step
src/ui/overlay.ts   start / pause / game-over cards and the controls list
src/main.ts       boot, fixed 60 Hz loop, input -> tickGame -> fx/sound/render; claude hot snapshot; ?shot hook
tests/            flight.test.ts (feel), game.test.ts (determinism, locks, waves, formation), capital.test.ts
                  (subsystems, shield gen, turrets, beam, hull bumps, bay, Ore Lane mission), input.test.ts
scripts/          inline.mjs (single-file build), shot.mjs + wkshot.swift (screenshots)
```

## Architecture rules (they keep multiplayer cheap)

1. **The sim never touches the DOM, input devices, audio or `Math.random`.** Randomness uses `rnd(world)`.
   Same seed + same commands = same world (there is a test for this).
2. **Everything a pilot can do is a `Command`.** Keyboard, mouse, gamepad, AI and (later) network peers all
   produce Commands. One-shot actions (target, assist toggle, power, orders, flares) are Command fields,
   never direct state edits from the UI.
3. **World and Game are plain JSON.** No classes, Maps or functions in them. They snapshot, replay and
   will go over the network as-is (there is a round-trip test).
4. **Presentation reacts to `SimEvent`s** (fx, sound, screen shake). Cosmetics may use `Math.random`.
5. **Feel numbers live in `src/sim/tuning.ts`** (camera numbers in `render/view.ts` `CAMERA`), not inline.
6. New mechanics get a test in `tests/`.

## Flight model (owner cares about this: it must feel weighty and predictable, not arcade)

- Rotation has angular acceleration (`angAcc`) and a max rate; it never snaps. Use `turnToward()` for any
  aim-at-angle control so the nose stops without overshooting.
- The player has one flight mode (owner's call): softened Newtonian. Stick = raw thrust; sideways slides
  die away and, with the stick centred, retro thrusters brake (`FLIGHT.newtonian`); structural speed limit.
  No assist toggle for players.
- AI pilots fly with the assist controller (`Ship.assist`): stick = wanted velocity in the ship frame,
  thrusters chase it, gravity included, each capped by its own strength (`fwd`, `rev`, `side`).
- The HUD draws `predictPath()` (where you'll be in 2.5 s if you keep doing this) and the thrusters that
  are actually firing. Keep both truthful if the flight model changes.

## Rules

- Ask before adding npm dependencies. Current: vite, typescript, vitest (dev only).
- Don't commit or push; the owner reviews. Publishing the artifact is fine when asked.
- Keep everything original.

@STATUS.md
