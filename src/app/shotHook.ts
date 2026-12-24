// Screenshot/test hook, only with ?shot in the URL (scripts/shot.mjs drives it). Never on in normal play.
// Exposes window.__driftline; see CLAUDE.md "Commands" for the matching `npm run shot` flags.
import { type Game, newCoop, newGame, player, tickGame } from '../game/campaign';
import { hostileTargets } from '../sim/targets';
import { STEP } from '../sim/step';
import { hitCapital, hurt } from '../sim/capital';
import { DEFAULT_LOADOUT, SHIPS } from '../sim/tuning';
import type { Command, SimEvent } from '../sim/types';
import { makeAce, spawnShip } from '../sim/world';
import type { Fx } from '../render/fx';
import type { View } from '../render/view';
import { ageScars } from '../render/scene';
import { allArt, loadArt } from '../render/art';
import type { Sound } from '../audio/sound';
import { MISSIONS } from '../game/missions';
import { spawnGroup } from '../game/mission';
import { convoyLead } from '../ai/pilot';

/** What the hook needs from main.ts (which owns the game loop state). */
export interface ShotHost {
  game(): Game;
  setGame(g: Game, missionId?: string): void;
  view: View;
  fx: Fx;
  sound: Sound;
  /** hide the overlay and mark the game started, as if the player pressed Launch */
  begin(): void;
  /** the command the predicted-path line uses */
  setLastCmd(c: Command): void;
  render(): void;
  /** show intro panel i, advanced `secs` seconds */
  intro(i: number, secs: number): void;
  brief(id: string): void;
  /** open the pause card */
  pause(): void;
}

export function installShotHook(h: ShotHost): void {
  let voiceProbe = '';
  /** co-op shots: draw as this pilot (players index) */
  let coopView = 0;
  const w = window as unknown as Record<string, unknown>;
  // what the WebKit helper waits for: every picture loaded, so a shot never catches one missing
  void loadArt(allArt()).ready.then(() => { w.GP = { state: true }; });
  const fxStep = (ev: SimEvent[]) => { const g = h.game(); h.fx.fromEvents(ev, g.pid, h.view, g.world); };
  w.__driftline = {
    game: () => h.game(),
    /** launch without sound and run the sim for `seconds` with a fixed player command */
    run(seconds: number, cmd: Command = {}) {
      h.begin();
      const g = h.game();
      for (let t = 0; t < seconds; t += STEP) {
        h.setLastCmd(cmd);
        fxStep(tickGame(g, cmd, STEP));
        if (g.players) g.pid = g.players[coopView]?.id ?? g.pid;
        h.fx.emit(g.world, g.pid);
        h.fx.draw(h.view, STEP);
      }
      h.view.cam.init = false;
      h.render();
    },
    draw: () => h.render(),
    /** open the pause card (on a touch page it shows the aim help levels) */
    pause: () => h.pause(),
    /** move the player (screenshots of a specific spot) */
    place(x: number, y: number, a = 0) { const p = player(h.game()); if (p) { p.x = x; p.y = y; p.a = a; p.vx = p.vy = 0; } },
    /** hold the camera zoom (whole-planet shots) */
    zoom(z: number) { h.view.cam.fixZ = z; },
    skirmish() { h.setGame(newGame('skirmish', 42)); },
    /** Breakwater's last wave, from its alert on (waves 1-6 skipped, the player can't die) */
    finale() {
      const g = h.game(), m = g.mission, def = m ? MISSIONS[m.id] : undefined, p = player(g);
      if (!m || !def) return;
      const last = def.triggers.findIndex((t) => t.do.some((a) => a.t === 'spawn' && a.group === 'w7'));
      for (let i = 0; i < last; i++) m.fired[i] = true;
      m.flags.cw6 = g.world.t - 60;
      if (p) p.minHull = p.hull;
    },
    /** spawn mission groups now, placed relative to the convoy lead like the mission's spawn actions (Breakwater) */
    group(names: string[]) {
      const g = h.game(), def = g.mission ? MISSIONS[g.mission.id] : undefined, L = convoyLead(g.world, 'convoy'), ev: SimEvent[] = [];
      if (!def) return;
      for (const n of names) spawnGroup(g.world, def.groups[n] ?? [], { ev, pilots: g.players?.length ?? 1, frame: L ? { x: L.x, y: L.y, a: L.a } : undefined });
      fxStep(ev);
    },
    /**
     * co-op (no network): 'start'; 'pod' (Wren shot down, seen from the pod); 'scoop' (seen from Kestrel);
     * 'tow' (Kestrel towing Wren's pod)
     */
    coop(stage = 'start') {
      const g = newCoop(42, [DEFAULT_LOADOUT, DEFAULT_LOADOUT]), w = g.world;
      coopView = stage === 'pod' ? 1 : 0;
      if (stage !== 'start') {
        const wren = w.ships.find((s) => s.id === g.players![1].id)!, k = w.ships.find((s) => s.id === g.players![0].id)!;
        wren.x = k.x + 260; wren.y = k.y - 60;
        w.shots.push({ k: 'b', x: wren.x, y: wren.y, vx: 0, vy: 0, team: 1, o: -1, dmg: 1e6, life: 1, tg: -1 });
        tickGame(g, {}, STEP);
        w.shots = w.shots.filter((m) => m.dmg < 1e6);
        if (stage === 'tow') {
          const pod = w.ships.find((s) => s.id === g.players![1].id)!;
          k.x = pod.x + 20; k.y = pod.y; k.vx = pod.vx; k.vy = pod.vy;
          for (let i = 0; i < 30; i++) tickGame(g, {}, STEP);
        }
      }
      h.setGame(g);
    },
    /** spawn enemies in front of the player for screenshots: 'interceptor', 'gunship', 'ace' */
    spawn(kinds: string[]) {
      const g = h.game(), p = player(g);
      if (!p) return;
      kinds.forEach((k, i) => {
        const a = p.a + (i - (kinds.length - 1) / 2) * 0.5, d = 380 + i * 40;
        const s = spawnShip(g.world, k === 'ace' ? 'interceptor' : (k as 'interceptor' | 'gunship'), 1, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, p.a + Math.PI, k === 'ace' ? 'Vesk' : k);
        if (k === 'ace') makeAce(s);
      });
    },
    /** show an intro panel */
    intro: (i: number, secs = 0) => h.intro(i, secs),
    /** show a mission's briefing card (with the loadout chooser) */
    brief: (id: string) => h.brief(id),
    mission(id: string, choice?: string) { h.setGame(newGame('mission', 42, id, DEFAULT_LOADOUT, { choice }), id); },
    /** batter a ship for damage screenshots: drop its hull to `frac` in steps, wreck `parts` subsystems */
    batter(name: string, frac: number, parts = 0, partHp = 1) {
      const g = h.game(), s = g.world.ships.find((o) => o.name === name);
      if (!s) return;
      for (const sub of s.subs ?? []) sub.hp = sub.max * partHp; // wear every part down (damage looks)
      for (let f = s.hull / SHIPS[s.kind].hull; f > frac; f -= 0.02) { s.hull = SHIPS[s.kind].hull * Math.max(frac, f - 0.02); h.fx.emit(g.world, g.pid); }
      const ev: SimEvent[] = [];
      for (const sub of (s.subs ?? []).filter((x) => x.kind === 'turret').slice(0, parts)) {
        const c = Math.cos(s.a), n = Math.sin(s.a);
        hitCapital(s, s.x + sub.ox * c - sub.oy * n, s.y + sub.ox * n + sub.oy * c, sub.hp + 1, g.pid, ev);
      }
      fxStep(ev);
    },
    /**
     * strafing runs for damage screenshots: `passes` lines of gun hits walked down the hull of ship `name`
     * through the normal hit path (shield generator knocked out first if `noShield`); the player is parked
     * beside it so it's on screen
     */
    strafe(name: string, passes = 1, noShield = 1, bolts = 50, coolMs = 0) {
      const g = h.game(), s = g.world.ships.find((o) => o.name === name), p = player(g);
      if (!s || !p) return;
      const k = SHIPS[s.kind], c = Math.cos(s.a), n = Math.sin(s.a), ev: SimEvent[] = [];
      p.x = s.x - n * (k.wid! / 2 + 160); p.y = s.y + c * (k.wid! / 2 + 160); p.a = s.a - Math.PI / 2; p.vx = p.vy = 0;
      if (noShield) for (const sub of s.subs ?? []) if (sub.kind === 'shieldgen') hitCapital(s, s.x + sub.ox * c - sub.oy * n, s.y + sub.ox * n + sub.oy * c, sub.hp + 1, g.pid, ev);
      fxStep(ev.splice(0));
      for (let i = 0; i < passes; i++) {
        const oy = (((i * 0.37 + 0.2) % 1) - 0.5) * k.wid! * 0.6, x0 = -k.len! * 0.42, x1 = k.len! * 0.42;
        for (let j = 0; j < bolts; j++) {
          const ox = x0 + (x1 - x0) * (j / bolts) + (Math.random() - 0.5) * 12, jy = oy + (Math.random() - 0.5) * 18;
          hitCapital(s, s.x + ox * c - jy * n, s.y + ox * n + jy * c, 11, g.pid, ev);
          fxStep(ev.splice(0));
          h.fx.draw(h.view, STEP * 6);
        }
      }
      if (coolMs) ageScars(coolMs);
    },
    /** destroy ships by name through the normal damage path (break-up screenshots) */
    kill(names: string[]) {
      const g = h.game(), ev: SimEvent[] = [];
      for (const s of g.world.ships.filter((o) => names.includes(o.name) && !o.dead)) hurt(s, s.hull + s.shield + 1e4, g.pid, ev);
      fxStep(ev);
    },
    /** audio smoke test: run the sim with sound on (no ears needed, it catches Web Audio errors) */
    soundTest(seconds = 4) {
      const g = h.game(), sound = h.sound;
      sound.start();
      sound.muted = false;
      for (let t = 0; t < seconds; t += STEP) {
        const p = player(g);
        const cmd: Command = { fire: true, missile: true, thrust: 0.3 };
        if (p) { const ids = hostileTargets(g.world, p); if (ids.length) cmd.tgt = ids[0]; }
        sound.fromEvents(tickGame(g, cmd, STEP), g.world, g.pid);
        sound.update(g.world, g.pid, true);
      }
      sound.voiceProbe('Instructor Venn', 'Welcome to flight school, Kestrel. Point the mouse to fly. Head for the blue marker.').then((r) => { voiceProbe = r; }, (e) => { voiceProbe = 'error ' + e; });
      return JSON.stringify({ audio: sound.ac?.state ?? 'none', missiles: g.world.shots.filter((m) => m.k === 'm').length });
    },
    info: () => {
      const g = h.game();
      return JSON.stringify({ voice: voiceProbe, t: +g.world.t.toFixed(2), mode: g.mode, mission: g.mission?.status, wave: g.wave, score: g.score, over: g.over, ships: g.world.ships.map((s) => `${s.name}:${Math.round(s.hull)}`) });
    },
  };
}
