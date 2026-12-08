// Boot and the fixed-step loop. Wires devices -> command -> game -> renderer/audio.
import './style.css';
import { type Game, newGame, player, say, tickGame } from './game/campaign';
import { aimSteered, buildCommand, inputMode, type Scheme } from './input/command';
import { attachKeyboard, attachPointer, attachTouch, pad, pollGamepad, ptr } from './input/devices';
import { dist } from './sim/math';
import { predictPath } from './sim/flight';
import { STEP } from './sim/step';
import type { Command } from './sim/types';
import { Fx } from './render/fx';
import { drawCrosshair, drawHUD, drawMarkers } from './render/hud';
import { drawDust, drawPlanet, drawPrediction, drawShip, drawShots, drawSpace, drawVignette } from './render/scene';
import { createView, toScreen, updateCamera } from './render/view';
import { Sound } from './audio/sound';
import { Overlay } from './ui/overlay';

declare global {
  interface Window {
    claude?: { hot?: { snapshot?: (fn: () => unknown) => void; ready?: (fn: (d: unknown) => void) => void; data?: unknown } };
  }
}

const BEST_KEY = 'driftline-best';
const PREDICT_SECONDS = 2.5;

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const view = createView(el<HTMLCanvasElement>('c'));
const overlay = new Overlay(el('ov'), el('ovb'));
const fx = new Fx();
const sound = new Sound();

let game: Game = newGame();
let running = false, started = false, overShown = false;
let scheme: Scheme = view.touch ? 'classic' : 'simple';
let pending: Command = {};
let dodgeReq = false;
let lastCmd: Command = {};
let best = 0;
try { best = Number(localStorage.getItem(BEST_KEY)) || 0; } catch { /* storage blocked */ }

const info = () => ({ wave: game.wave, score: game.score, best });

function resume(): void {
  sound.start();
  overlay.hide();
  started = true;
  running = true;
  (document.activeElement as HTMLElement | null)?.blur?.();
}

function pause(): void {
  running = false;
  overlay.show('pause', info(), resume);
}

function relaunch(): void {
  game = newGame((Date.now() % 2147483646) + 1);
  fx.list = [];
  overShown = false;
  view.cam.init = false;
  resume();
}

function action(code: string): void {
  if (code === 'KeyP' || code === 'Escape') {
    if (started && !game.over) { if (running) pause(); else resume(); }
    return;
  }
  if (code === 'KeyM') { sound.muted = !sound.muted; say(game, 'System', sound.muted ? 'Sound off.' : 'Sound on.'); return; }
  if (code === 'KeyN') {
    scheme = scheme === 'simple' ? 'classic' : 'simple';
    say(game, 'System', scheme === 'simple' ? 'Simple controls: W A S D move on screen, mouse aims.' : 'Classic controls: W thrust, A and D turn, Q and E strafe.');
    return;
  }
  const p = player(game);
  if (!running || !p) return;
  if (code === 'Dodge' || (code === 'KeyQ' && scheme === 'simple') || code === 'ControlLeft' || code === 'ControlRight') { dodgeReq = true; return; }
  switch (code) {
    case 'KeyT': {
      const hostiles = game.world.ships.filter((s) => s.team !== p.team).sort((a, b) => dist(a, p) - dist(b, p));
      if (hostiles.length) pending.tgt = hostiles[(hostiles.findIndex((s) => s.id === p.tgt) + 1) % hostiles.length].id;
      break;
    }
    case 'KeyZ': pending.ta = true; say(game, 'System', p.assist ? 'Flight assist off. Pure Newtonian: only your thrusters move you.' : 'Flight assist on.'); break;
    case 'Digit1': pending.ets = 0; break;
    case 'Digit2': pending.ets = 1; break;
    case 'Digit3': pending.ets = 2; break;
    case 'Digit4': pending.ets = 3; break;
    case 'KeyC': pending.order = 'attack'; break;
    case 'KeyV': pending.order = 'form'; break;
    case 'KeyX': pending.cm = true; break;
  }
}

attachKeyboard(action, () => { if (overlay.open) { overlay.confirm(); return true; } return false; });
attachPointer(view.cv, action);
attachTouch(el('pad'), action);
document.addEventListener('visibilitychange', () => { if (document.hidden && running) pause(); });

function tick(): void {
  const p = player(game);
  const cmd: Command = p ? { ...buildCommand(p, toScreen(view, p.x, p.y), scheme, dodgeReq), ...pending } : {};
  pending = {};
  dodgeReq = false;
  lastCmd = { ...cmd, dodge: undefined };
  const ev = tickGame(game, cmd, STEP);
  fx.fromEvents(ev, game.pid, view);
  sound.fromEvents(ev, game.world, game.pid);
  if (game.over && !overShown) {
    overShown = true;
    best = Math.max(best, game.score);
    try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* storage blocked */ }
    setTimeout(() => { running = false; overlay.show('over', info(), relaunch); }, 1600);
  }
}

let last = performance.now(), acc = 0;
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  pollGamepad(action, { open: () => overlay.open, confirm: () => overlay.confirm() }, (on) =>
    say(game, 'System', on ? 'Controller connected. Left stick moves, right stick aims, R2 guns.' : 'Controller disconnected.'));
  if (running) {
    acc += dt;
    while (acc >= STEP) { tick(); acc -= STEP; }
    fx.emit(game.world);
  }
  render(now, dt);
  requestAnimationFrame(frame);
}

function render(now: number, dt: number): void {
  const p = player(game), w = game.world;
  updateCamera(view, p, dt);
  drawSpace(view, now / 1000);
  drawPlanet(view, w.planet);
  drawDust(view, p ?? { vx: 0, vy: 0 });
  if (p) {
    // With mouse or stick aim the turn command keeps changing, so predict with the nose held still.
    const aimed = aimSteered(scheme);
    drawPrediction(view, predictPath(p, aimed ? { ...lastCmd, turn: 0 } : lastCmd, w.planet, PREDICT_SECONDS), p.assist);
  }
  drawShots(view, w);
  for (const s of w.ships) drawShip(view, s, s.id === game.pid);
  fx.draw(view, running ? dt : 0);
  drawVignette(view);
  if (p) { drawMarkers(view, game, p); drawHUD(view, game, p, inputMode(scheme)); }
  const aimOn = running && scheme === 'simple' && ptr.on && !pad.active;
  view.cv.classList.toggle('aim', aimOn);
  if (aimOn) drawCrosshair(view.ctx, ptr.x, ptr.y);
}

// Screenshot/test hook, only with ?shot in the URL (scripts/shot.mjs). Never on in normal play.
if (new URLSearchParams(location.search).has('shot')) {
  const w = window as unknown as Record<string, unknown>;
  w.GP = { state: true }; // what the WebKit helper waits for
  w.__driftline = {
    game: () => game,
    /** launch without sound and run the sim for `seconds` with a fixed player command */
    run(seconds: number, cmd: Command = {}) {
      overlay.hide();
      started = true;
      for (let t = 0; t < seconds; t += STEP) {
        lastCmd = cmd;
        const ev = tickGame(game, cmd, STEP);
        fx.fromEvents(ev, game.pid, view);
        fx.emit(game.world);
        fx.draw(view, STEP);
      }
      view.cam.init = false;
      render(performance.now(), 0);
    },
    draw: () => render(performance.now(), 0),
    info: () => JSON.stringify({ t: +game.world.t.toFixed(2), wave: game.wave, score: game.score, over: game.over, ships: game.world.ships.map((s) => `${s.name}:${Math.round(s.hull)}`) }),
  };
}

window.claude?.hot?.snapshot?.(() => ({ game, best }));
function boot(d: unknown): void {
  const saved = (d as { game?: Game } | null)?.game;
  if (saved?.world) { game = saved; started = true; overlay.show('pause', info(), resume); }
  else overlay.show('start', info(), resume);
  requestAnimationFrame(frame);
}
if (window.claude?.hot?.ready) window.claude.hot.ready(boot);
else boot(window.claude?.hot?.data ?? null);
