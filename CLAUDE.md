# Driftline

An original top-down Newtonian space sim for the web: Solar Winds-style open systems and story crossed
with FreeSpace 2-style wingmen, capital ships and subsystem combat. Co-op multiplayer is the main
multiplayer goal; dogfighting (PvP) is a secondary mode. Single-player must always work with no server.
Everything must stay original: names, ships, factions, story, art, sound.

## Start here (every session)

1. Read `STATUS.md` (imported below): what's built, owner decisions, what's next. Before re-tuning or
   re-adding something, `grep -n -i <topic> docs/HISTORY.md`: it records what was tried and why.
2. Open only the files the change needs (see Layout and Recipes); `grep` for names.
3. Run `npm run verify` after every change; for anything visual, `npm run build && npm run shot -- ...` and
   look at the PNG with the Read tool.
4. Update `STATUS.md` at the end of the task (short: replace stale lines, keep under ~100 lines; the
   details and numbers go in `docs/HISTORY.md`). **Don't commit or push**: the owner decides.

## Commands

- `npm run dev`: Vite dev server with hot reload. `scripts/dev.sh` is the same without npm staying open (about half the memory).
- `npm run verify`: `tsc --noEmit` + Vitest (`tests/`, well under a second).
- `npm run balance`: headless mission runs over seeds with the player idle and invulnerable
  (`tests/balance.run.ts`; env `BAL_MISSION=lifeline BAL_SEEDS=12 BAL_SECS=300`, `skirmish` reports the
  wave). Run it after any combat/AI tuning and quote the result in STATUS.md.
- `npm run build`: type-check, Vite build to `dist/`, then `scripts/inline.mjs` packs it into one file,
  `dist-single/index.html`. That file was the claude.ai artifact (no longer updated).
- `npm run shot -- [--name N] [--seconds S] [--cmd '{"thrust":1,"fire":true}'] [--phone] [--start]`:
  screenshot of the built game in macOS WebKit (`scripts/wkshot.swift`, compiled once to `scripts/.bin/`).
  Writes `shots/<name>.png` and prints a JSON summary. It opens the page with `?shot`, which exposes
  `window.__driftline` (`run(seconds, cmd)`, `draw()`, `info()`, `place(x,y,a)`, `skirmish()`); that hook is off
  in normal play. `--place x,y,a` moves the player first (e.g. next to the destroyer); `--skirmish 1` for waves; `--coop start|pod|scoop|tow` for co-op (no network); `--kill Name1,Name2` destroys ships (break-up shots); `--zoom Z` holds the camera zoom (whole-planet shots); `--strafe Name,passes,noShield,bolts,coolMs` walks gun hits down a capital's hull (damage shots);
  `--sound 1` runs 4 s of combat with Web Audio on first (catches audio runtime errors; nobody listens).
- **The claude.ai artifact** (slug `a418fb71-ad09-4734-9cd0-17778ce8aaac`) is no longer updated (owner,
  2026-12-16): push to GitHub only. If asked to publish it again: `npm run build`, then `publish_files`
  `dist-single/index.html` as `index.html`. The menu and pause card show `build <commit count>`
  (`__VERSION__`, vite.config.ts; `+` = uncommitted changes), checkable against `git rev-list --count HEAD`.
- `prototype/index.html`: the original single-file prototype, kept for reference only.
- **Web app**: pushing to `main` on GitHub (`AharonFeinstein/driftline`, public) runs
  `.github/workflows/pages.yml` (verify, build, deploy the co-op server, then `dist/` to Pages):
  https://aharonfeinstein.github.io/driftline/ . `public/` holds the install files (manifest, `sw.js`
  offline cache, icons); `src/main.ts` registers the worker except inside a frame (the claude.ai artifact).
- **Co-op game server**: DigitalOcean droplet `driftline` (fra1, $6/mo, owner's account; `doctl` is logged in),
  reserved IP 146.190.176.144, `ssh driftline` (key `~/.ssh/driftline_ed25519`). Runs `server/main.ts` as the
  systemd unit `driftline` (wss on 443 with a Let's Encrypt IP certificate that certbot renews every few days,
  WebRTC UDP 40000-40199); `curl https://146.190.176.144/health`. Deployed by CI on every push to `main`
  (secret `DRIFTLINE_DEPLOY_KEY`, a key the droplet only lets run `/opt/driftline/deploy.sh`), before the page;
  by hand: `scripts/deploy-server.sh` (restarts only if the bundle changed). The page only joins a server with the
  same `__NET_VERSION__` (hash of src/sim, ai, game, net and server/: `scripts/netver.mjs`), so don't deploy the
  server by hand ahead of a push unless you push right after (live co-op refuses to join in between).
  `npm run server` runs one locally (ws://localhost:8787, what dev builds use); `?server=URL` points a page at one.
  Page options for tests: `?mute` (silent; the owner finds test windows' sound annoying), `?netdebug`
  (`window.__net.stats()`: per-frame jerks of each drawn ship, ping, lane). `?perf`: fps / game / draw ms, render scale, live
  sounds on screen (app/perf.ts; phones also lower the render scale on their own when slow).
  Rebuilding the droplet: `server/deploy/setup.sh`, then a new CI key and host key (see its header).

## Layout

```
src/sim/          THE SIMULATION. Pure TypeScript, no DOM. Must stay runnable in Node (server, tests).
  types.ts        World, Ship, Shot, Command, SimEvent. All plain JSON-serialisable data.
  tuning.ts       every feel/balance number: SHIPS (classes, paths, subsystem layouts), FLIGHT, GUN, MISSILE,
                  TURRET, BEAM, BAY, DODGE, loadouts (GUNS, MISSILES, WEAPON_FX, UNLOCKS), ENEMY_AI, ACE,
                  AI pilots (FORM, WING_AUTO, WING_CAPITAL, AVOID...), phone AIM_HELP
  flight.ts       fly(), turnToward(), commandForVelocity(), predictPath(), gravity()
  step.ts         step(world, cmds, dt) -> SimEvent[]: weapons, locks, missiles, flares, orders, damage
  capital.ts      subsystems, hit routing (shield gen), turrets, beam, hull/rock bumps, repair bay
  pods.ts         co-op escape pods: scoop, tow, deliver to the carrier
  jump.ts         ships jumping in (rift, race in, can't be hurt) and out (-> 'arrive')
  targets.ts      targetOf(id) -> ship OR subsystem with world position; isCapital, hullValue
  world.ts        createWorld, spawnShip, makeAce, maxHull, byId, nearestHostile
  math.ts         cl, wrapA, seeded rnd (in world.seed), dist, lead
src/net/          co-op: protocol.ts (messages, diffs, codes, loopback link), room.ts (server side: Lobby/Room/
                  Seat, DOM-free), session.ts (player side GuestNet: interpolation, prediction), client.ts
                  (browser link: WebSocket + WebRTC data channel to the server)
server/           the co-op game server (Node; main.ts, ws.ts; deploy/), built by vite.server.config.ts
src/ai/pilot.ts   think() / formUp() / warship() / followRoute(): AI returns the same Command a human does
src/game/         GAME RULES over the sim (also DOM-free, deterministic)
  campaign.ts     Game state, newGame, tickGame(), modes (mission/skirmish), waves, scoring, applyRules
  chatter.ts      radio lines any mission can say (voiced) + deterministic pick/chance for them
  mission.ts      MissionDef: spawn groups, objectives, triggers (condition -> actions), check()
  missions/       mission data (training.ts, oreLane.ts, lifeline.ts, listeningPost.ts, breakwater.ts: co-op
                  convoy escort, `coop: true` = the co-op host can pick it); index.ts = menu order
  story.ts        intro panels
src/input/        devices.ts (keyboard, mouse, touch, DualSense), command.ts (devices -> Command),
                  assist.ts (phone assists: auto-target, one-tap missile, auto-flares)
src/render/       view.ts (canvas, camera, CAMERA), scene.ts (space, planet, ships, shots, scars, BOLT_LOOK),
                  shipArt.ts (sprite painting per kind/livery), parts.ts (capital subsystems), wreck.ts
                  (break-up), fx.ts (particles from SimEvents), cine.ts (intro scenery: gate, currents, sky, crystals), hud.ts (panels, radar, markers, phone HUD)
                  smooth.ts (ships/shots drawn between 60 Hz steps, for 120 Hz screens), edge.ts (arrows clear of HUD cards),
                  roll.ts (dodge barrel roll), art.ts (pictures: fetched and freed), needs.ts (which pictures each mission draws)
src/audio/        sound.ts (synth from SimEvents), music.ts (background tracks: loading, loops, fades), mood.ts (calm / battle / boss), music/ (cut tracks), radio.ts (voice chain), voiceKey.ts (VOICES per speaker), lines.ts (every voiced line)
src/ui/           overlay.ts (menu/briefing/pause/debrief/co-op cards), qr.ts (QR encoder), scan.ts (camera QR), intro.ts (live intro scenes),
                  prompts.ts ({dodge}-style control names per device), tutorialHint.ts, touchPad.ts (phone buttons)
src/app/          save.ts (ALL localStorage), offline.ts (clears old builds' cached files), shotHook.ts (?shot window.__driftline for screenshots)
src/main.ts       boot, menu flow, fixed 60 Hz loop: input -> tickGame -> fx/sound/render
public/voice/     recorded lines (<hash>.m4a, scripts/voice.py with local Kokoro)
tests/            *.test.ts run by verify; balance.run.ts by `npm run balance`
docs/HISTORY.md   full design log (what was tried, owner quotes, balance numbers over time)
scripts/          inline.mjs (single-file build), shot.mjs + wkshot.swift (screenshots), voice.py, music.py (cuts the owner's Suno tracks from music-src/, not in git)
```

## Recipes (where each kind of change goes)

- **New mission**: a `MissionDef` in `src/game/missions/<name>.ts`, add it to `MISSION_LIST` in
  `missions/index.ts`; new conditions/actions go in `mission.ts` (`check()`) and `runMission()` in
  campaign.ts. Optional `UNLOCKS` entry. Add a test in `tests/campaign.test.ts`; check `npm run balance`.
  Every `say` and `chat` line is voiced: see Voice lines. Story talk is `chat` (each line with its length), instructions are `say`.
- **New ship class**: `ShipKind` in types.ts, entry in `SHIPS` (tuning.ts; capitals also `CAPITAL_SCALE`,
  a subsystem layout), art in `render/shipArt.ts` (per-kind branches), AI branch in `ai/pilot.ts` `think()`.
- **New picture**: `src/render/sprites/<name>.webp`, drawn with `artOf(name)` (fetched on demand, may be undefined: draw something else). Ships, their `-dmg` and parts are fetched
  ahead by themselves; anything else (a planet, scenery) goes in `render/needs.ts` (`tests/loading.test.ts` fails if it's nowhere).
- **New gun / missile**: `GunId`/`MslId` (types.ts), `GUNS`/`MISSILES` (+ `WEAPON_FX`, `UNLOCKS`) in
  tuning.ts, bolt look `BOLT_LOOK` in scene.ts, sound in `Sound.gun()` / fromEvents. Test in weapons.test.ts.
- **New SimEvent**: add to the union in types.ts, push it in the sim, react in `render/fx.ts`,
  `audio/sound.ts`, and game rules in `campaign.ts` `applyRules()` / `countActs()` (tutorial `did` acts).
- **New player action**: a `Command` field (types.ts), set from `input/command.ts` or `main.ts` `action()`,
  applied in `sim/step.ts`. Never edit ship state from the UI.
- **Voice lines**: changing any voiced text (mission `say`, chatter.ts, story.ts) makes
  `tests/voice.test.ts` fail until re-recorded: `VOICE_LIST=1 npx vitest run tests/voice.test.ts` then
  `~/kokoro-tts/.venv/bin/python scripts/voice.py`, and for Lark, Vane and Kestrel (`feel` in VOICES) `~/chatterbox-tts/.venv/bin/python scripts/voice_acted.py`
  (owner's machine). New speaker -> `VOICES` in voiceKey.ts.
- **Music**: put the original in `music-src/`, set its cut in `scripts/music.py`, run it with `~/kokoro-tts/.venv/bin/python`; levels and fades
  are at the top of `audio/music.ts`, when each plays in `audio/mood.ts`. The intro's track is cut to `SCENE_SECS` (ui/intro.ts).
- **Saved data**: only through `src/app/save.ts`.
- **Screenshot hooks**: add to `src/app/shotHook.ts` and a flag in `scripts/shot.mjs`. Mission ids:
  `tut-flight`, `tut-guns`, `tut-capital`, `ore-lane`, `lifeline`, `listening-post`, `breakwater`
  (`--group fleet,w7` spawns Breakwater groups around the convoy, `--finale 1` skips to its last wave).

## Architecture rules (they keep multiplayer cheap)

1. **The sim and game rules (`src/sim`, `src/ai`, `src/game`) never touch the DOM, input devices, audio or
   `Math.random`.** Randomness uses `rnd(world)` (sim) or `chance`/`pick` in chatter.ts (cosmetic lines,
   so they don't shift the sim's RNG). Same seed + same commands = same Game (tests for both).
2. **Everything a pilot can do is a `Command`.** Keyboard, mouse, gamepad, AI and (later) network peers all
   produce Commands. One-shot actions (target, assist toggle, power, orders, flares) are Command fields,
   never direct state edits from the UI.
3. **World and Game are plain JSON.** No classes, Maps or functions in them. They snapshot, replay and
   will go over the network as-is (there is a round-trip test).
4. **Presentation reacts to `SimEvent`s** (fx, sound, screen shake). Cosmetics may use `Math.random`.
5. **Feel numbers live in `src/sim/tuning.ts`** (camera numbers in `render/view.ts` `CAMERA`, look/sound
   numbers may sit at the top of their render/audio file), not inline.
6. New mechanics get a test in `tests/`.

## Flight model (owner cares about this: it must feel weighty and predictable, not arcade)

- Rotation has angular acceleration (`angAcc`) and a max rate; it never snaps. Use `turnToward()` for any
  aim-at-angle control so the nose stops without overshooting.
- The player has one flight mode (owner's call): softened Newtonian. Stick = raw thrust; sideways slides
  die away and, with the stick centred, retro thrusters brake (`FLIGHT.newtonian`); structural speed limit.
  No assist toggle for players. On phones the same thrusters fly it, but the Move stick is a throttle: how far it's pushed is
  the share of top speed the ship goes for, and old momentum is braked away (`AGILE.chase`/`side`). The mouse flies the same way: the
  cursor is the stick and the ship its centre (`MOUSE_STICK`); held W A S D take over.
- AI pilots fly with the assist controller (`Ship.assist`): stick = wanted velocity in the ship frame,
  thrusters chase it, gravity included, each capped by its own strength (`fwd`, `rev`, `side`).
- The HUD draws `predictPath()` (where you'll be in 2.5 s if you keep doing this) and the thrusters that
  are actually firing. Keep both truthful if the flight model changes.

## Rules

- Ask before adding npm dependencies. Current: node-datachannel (game server's WebRTC, owner-approved
  2026-12-17; server only); dev: vite, typescript, vitest.
- Don't commit or push; the owner reviews. Don't republish the artifact unless asked.
- Keep everything original.

@STATUS.md
