// Boot and the fixed-step loop. Wires devices -> command -> game -> renderer/audio.
import './style.css';
import { type Game, type Mode, missionDef, newGame, player, say, tickGame } from './game/campaign';
import { hostileTargets, isCapital, targetOf } from './sim/targets';
import { aimSteered, buildCommand, handFlying, inputMode, type Scheme } from './input/command';
import { autopilot, orderAt, type Order } from './input/autopilot';
import { ASSIST, assist, newAssist } from './input/assist';
import { attachKeyboard, attachPointer, attachSticks, attachTouch, clicks, keys, pad, pollGamepad, ptr, STICK_R, touch } from './input/devices';
import { lead } from './sim/math';
import { predictPath } from './sim/flight';
import { STEP } from './sim/step';
import { hitCapital } from './sim/capital';
import type { Command, Loadout, Ship, SimEvent } from './sim/types';
import { Fx } from './render/fx';
import { notePartHits } from './render/parts';
import { beamThreat, drawCrosshair, drawHUD, drawMarkers, drawOrder, jumpGate } from './render/hud';
import { clearScars, drawBays, drawBeams, drawDust, drawGate, drawPlanet, drawPrediction, drawRocks, drawShip, drawShots, drawSpace, drawVignette, showLabels } from './render/scene';
import { CAPITAL_FRAME, createView, toScreen, toWorld, updateCamera } from './render/view';
import { DEFAULT_LOADOUT, GUNS, MISSILES, SHIPS, UNLOCKS } from './sim/tuning';
import { Sound } from './audio/sound';
import { VOICED } from './audio/voiceKey';
import { type Brief, type LoadoutPick, Overlay, type TrainingReport } from './ui/overlay';
import { MISSION_LIST, MISSIONS } from './game/missions';
import { INTRO, NARRATOR } from './game/story';
import { type Cine, drawOver, drawUnder, isHero, makeScene, sceneCamera, sceneDrift, sceneGates, stepScene } from './ui/intro';
import { makeAce, spawnShip } from './sim/world';
import { deviceOf, hintLabel, prompt } from './ui/prompts';
import { gunSpec } from './sim/step';

declare global {
  interface Window {
    claude?: { hot?: { snapshot?: (fn: () => unknown) => void; ready?: (fn: (d: unknown) => void) => void; data?: unknown } };
  }
}

const BEST_KEY = 'driftline-best';
const DONE_KEY = 'driftline-done';
const RUNS_KEY = 'driftline-training-runs';
const PREDICT_SECONDS = 2.5;

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const view = createView(el<HTMLCanvasElement>('c'));
const overlay = new Overlay(el('ov'), el('ovb'));
const fx = new Fx();
const sound = new Sound();

let missionId = MISSION_LIST[0].id;
let game: Game = newGame('mission', undefined, missionId);
let running = false, started = false, overShown = false;
let scheme: Scheme = 'simple';
const helper = newAssist();
if (view.touch) document.body.classList.add('touch');
let pending: Command = {};
let dodgeReq = false;
let lastCmd: Command = {};
let best = 0;
try { best = Number(localStorage.getItem(BEST_KEY)) || 0; } catch { /* storage blocked */ }

const info = () => ({ mode: game.mode, wave: game.wave, score: game.score, best });

/** Which device the player is using, for control names in mission text. */
const device = () => deviceOf(inputMode(scheme), view.touch);

function doneSet(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]') as string[]); } catch { return new Set(); }
}

function brief(): Brief | undefined {
  const def = missionDef(game), m = game.mission;
  if (!def || !m) return undefined;
  return { title: def.title, training: def.training, paragraphs: def.briefing.map((p) => prompt(p, device())), objectives: def.objectives.map((o) => ({ text: o.text, kind: o.kind, state: m.objectives[o.id] })) };
}

function resume(): void {
  sound.start();
  overlay.hide();
  started = true;
  running = true;
  (document.activeElement as HTMLElement | null)?.blur?.();
}

function pause(): void {
  running = false;
  overlay.pause(info(), brief(), resume, menu);
}

function launch(mode: Mode, id = missionId): void {
  missionId = id;
  const train = mode === 'mission' && MISSIONS[id]?.training;
  game = newGame(mode, (Date.now() % 2147483646) + 1, id, train ? DEFAULT_LOADOUT : loadout(), { choice: choices[id], known: storyKnown() });
  fx.reset();
  clearScars();
  overShown = false;
  order = undefined;
  view.cam.init = false;
  resume();
}

function menu(): void {
  running = false;
  started = false;
  overlay.start(MISSION_LIST.map((m) => ({ id: m.id, title: m.title, blurb: m.menu.blurb, group: m.menu.group })), doneSet(), openBriefing, openSkirmish, () => playIntro(0));
}

/** The intro: narrated panels, shown once on a first visit (after a tap, so it can speak) and from the menu. */
const INTRO_KEY = 'driftline-intro';
let introOn = false, introTimer = 0, cine: Cine | undefined;
function seenIntro(): boolean { try { return !!localStorage.getItem(INTRO_KEY); } catch { return true; } }
function markIntro(): void { try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* storage blocked */ } }
function playIntro(i: number): void {
  sound.start();
  sound.hush();
  clearTimeout(introTimer);
  if (i >= INTRO.length) { introOn = false; cine = undefined; document.body.classList.remove('cine'); fx.reset(); clearScars(); view.cam.init = false; markIntro(); menu(); return; }
  introOn = true;
  cine = makeScene(i);
  document.body.classList.add('cine');
  fx.reset();
  clearScars();
  const p = INTRO[i];
  overlay.story(p.title, p.text, i, INTRO.length, () => playIntro(i + 1), () => playIntro(INTRO.length));
  sound.voice(NARRATOR, p.text);
  // move on by itself once the line has had time to be heard (about 14 characters a second)
  introTimer = window.setTimeout(() => playIntro(i + 1), 1800 + p.text.length * 62);
}

/** Campaign outcomes from finished missions (Vesk's fate, the approach you chose...), kept on this device. */
const STORY_KEY = 'driftline-story';
function storyKnown(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(STORY_KEY) ?? '{}') as Record<string, string>; } catch { return {}; }
}
/** The option picked on each mission's briefing card (this session). */
const choices: Record<string, string> = {};

/** Loadout: saved on this device; only gear unlocked by finished missions can be picked. */
const LOADOUT_KEY = 'driftline-loadout';
function unlocked(): Set<string> {
  const u = new Set<string>([DEFAULT_LOADOUT.gun, DEFAULT_LOADOUT.msl]);
  for (const id of doneSet()) for (const x of UNLOCKS[id] ?? []) u.add(x);
  return u;
}
function loadout(): Loadout {
  let l: Loadout = { ...DEFAULT_LOADOUT };
  try { l = { ...l, ...(JSON.parse(localStorage.getItem(LOADOUT_KEY) ?? '{}') as Partial<Loadout>) }; } catch { /* storage blocked */ }
  const u = unlocked();
  return { gun: u.has(l.gun) && l.gun in GUNS ? l.gun : DEFAULT_LOADOUT.gun, msl: u.has(l.msl) && l.msl in MISSILES ? l.msl : DEFAULT_LOADOUT.msl };
}
const UNLOCKED_BY: Record<string, string> = Object.fromEntries(Object.entries(UNLOCKS).flatMap(([id, xs]) => xs.map((x) => [x, MISSIONS[id]?.title ?? id])));
function loadoutPick(reopen: () => void): LoadoutPick {
  return { current: loadout(), unlocked: unlocked(), unlockedBy: UNLOCKED_BY, onChange: (l) => { try { localStorage.setItem(LOADOUT_KEY, JSON.stringify(l)); } catch { /* storage blocked */ } reopen(); } };
}

function openSkirmish(): void {
  running = false;
  started = false;
  overlay.briefing({ title: 'Skirmish', paragraphs: ['Endless waves of Ashen Reach fighters over Thessaly. Interceptors join from wave 2, a gunship from wave 4, and on wave 5 their ace, Vesk.'], objectives: [] },
    () => launch('skirmish'), menu, loadoutPick(openSkirmish));
}

function openBriefing(id: string): void {
  running = false;
  started = false;
  missionId = id;
  game = newGame('mission', undefined, id, DEFAULT_LOADOUT, { choice: choices[id], known: storyKnown() });
  view.cam.init = false;
  const def = MISSIONS[id], ch = def?.choice;
  const choice = ch ? { title: ch.title, options: ch.options, current: game.mission?.choice ?? ch.options[0].id, onChange: (c: string) => { choices[id] = c; openBriefing(id); } } : undefined;
  overlay.briefing(brief()!, () => launch('mission', id), menu, def?.training ? undefined : loadoutPick(() => openBriefing(id)), choice);
}

/** Training: step times, accuracy and damage, kept on this device (last 30 runs) to compare while tuning. */
function trainingReport(): TrainingReport | undefined {
  const def = missionDef(game), m = game.mission;
  if (!def?.training || !m) return undefined;
  const end = game.world.t;
  const steps = m.log.map((s, i) => ({ name: s.name, secs: (m.log[i + 1]?.t ?? end) - s.t }));
  const r: TrainingReport = { device: inputMode(scheme), steps, accuracy: m.stats.shots ? m.stats.hits / m.stats.shots : undefined, taken: m.stats.taken, total: end };
  try {
    const runs = JSON.parse(localStorage.getItem(RUNS_KEY) ?? '[]') as unknown[];
    runs.push({ id: def.id, at: new Date().toISOString(), won: m.status === 'won', ...r });
    localStorage.setItem(RUNS_KEY, JSON.stringify(runs.slice(-30)));
  } catch { /* storage blocked */ }
  return r;
}

function action(code: string): void {
  if (code === 'KeyP' || code === 'Escape') {
    if (started && !game.over) { if (running) pause(); else resume(); }
    return;
  }
  if (code === 'KeyM') { sound.muted = !sound.muted; say(game, 'System', sound.muted ? 'Sound off.' : 'Sound on.'); return; }
  if (code === 'KeyN') {
    scheme = scheme === 'simple' ? 'classic' : scheme === 'classic' ? 'command' : 'simple';
    order = undefined;
    say(game, 'System', scheme === 'simple' ? 'Simple controls: mouse aims, W forward, A and D strafe.'
      : scheme === 'classic' ? 'Classic controls: W thrust, A and D turn, Q and E strafe.'
      : 'Click to command: click a spot, an enemy or a friendly. Space guns, F missile, W A S D to fly by hand.');
    return;
  }
  const p = player(game);
  if (!running || !p) return;
  if (code === 'MissileTap') { helper.armed = helper.armed > 0 ? 0 : ASSIST.armFor; return; }
  if (code === 'Dodge' || (code === 'KeyQ' && scheme !== 'classic') || code === 'ControlLeft' || code === 'ControlRight') { dodgeReq = true; return; }
  switch (code) {
    case 'KeyT': {
      const ids = hostileTargets(game.world, p);
      if (ids.length) pending.tgt = ids[(ids.indexOf(p.tgt) + 1) % ids.length];
      break;
    }
    case 'Digit1': pending.ets = 0; break;
    case 'Digit2': pending.ets = 1; break;
    case 'Digit3': pending.ets = 2; break;
    case 'Digit4': pending.ets = 3; break;
    case 'KeyC': pending.order = 'attack'; break;
    case 'KeyR': pending.order = 'auto'; break;
    case 'KeyV': pending.order = 'form'; break;
    case 'KeyB': pending.order = 'disable'; break;
    case 'KeyG': pending.order = 'turrets'; break;
    case 'KeyX': pending.cm = true; break;
  }
}

attachKeyboard(action, () => { if (overlay.open) { overlay.confirm(); return true; } return false; });
attachPointer(view.cv, action);
attachTouch(el('pad'), action);
// touch: a quick tap anywhere gives your ship an order (fly there / attack / escort)
attachSticks(view.cv, (x, y) => command(x, y));

/** Click-to-command (owner): the autopilot's current order, and a ping where it was given. */
let order: Order | undefined;
let ping: { x: number; y: number; t: number } | undefined;
function command(sx: number, sy: number): void {
  const p = player(game);
  if (!running || !p) return;
  const [x, y] = toWorld(view, sx, sy);
  order = orderAt(game.world, p, x, y, 60 / view.cam.z);
  ping = { x, y, t: performance.now() };
  if (order.k === 'attack') { pending.tgt = order.id; }
}

/** Phone vibration on hits and kills (Android; iOS ignores it). */
let lastBuzz = 0;
function buzz(ev: SimEvent[]): void {
  if (!navigator.vibrate) return;
  const now = performance.now();
  for (const e of ev) {
    let ms = 0;
    if (e.t === 'boom' && e.id === game.pid) ms = 220;
    else if (e.t === 'boom' && e.by === game.pid) ms = 45;
    else if ((e.t === 'hit' || e.t === 'shd') && e.id === game.pid && e.dmg >= 4) ms = 22;
    if (ms && (ms > 40 || now - lastBuzz > 140)) { lastBuzz = now; try { navigator.vibrate(ms); } catch { /* not allowed here */ } return; }
  }
}

/** Show/hide and pulse the context buttons. */
/** The tutorial's current hint: a short flash wins over the step's own; with progress if it counts something. */
function tutorialHint(): { ctl: string; n?: number; done?: number } | undefined {
  const m = game.mission;
  if (!m || game.over || !started) return undefined;
  if (m.flash && game.world.t < m.flash.until) return { ctl: m.flash.ctl };
  if (!m.hint) return undefined;
  const { ctl, n, act } = m.hint;
  return { ctl, n, done: act ? (m.count[act] ?? 0) - (m.base[act] ?? 0) : undefined };
}

/** Phone buttons the hints point at. Stick controls light up the Move stick instead (drawSticks). */
const HINT_BUTTONS: Record<string, string[]> = {
  fire: ['#pad .fire'], strafe: ['#pad .fire'], missile: ['#pad .mis'], boost: ['#pad [data-k="ShiftLeft"]'],
  dodge: ['#bDodge'], flare: ['#bFlare'], target: ['#pad [data-t="KeyT"]'],
  attack: ['#pad [data-menu="wing"]', '#wing [data-t="KeyC"]'], turrets: ['#pad [data-menu="wing"]', '#wing [data-t="KeyG"]'],
};
const STICK_HINTS = new Set(['move', 'aim', 'brake']);

/** A pulsing key label under the player's ship: what to press for this step, and progress. */
function drawHint(p: Ship): void {
  const h = tutorialHint();
  const lab = h && hintLabel(h.ctl, device());
  if (!h || !lab) return;
  const ctx = view.ctx, [sx, sy] = toScreen(view, p.x, p.y);
  const pulse = 0.55 + 0.45 * Math.sin(performance.now() / 180);
  const prog = h.n ? `  ${Math.min(h.done ?? 0, h.n)} / ${h.n}` : '';
  if (lab.key === lab.what) lab.what = ''; // "Dodge  Dodge" on phones: the button name says it all
  ctx.save();
  ctx.font = '700 15px "Chakra Petch", sans-serif';
  const kw = ctx.measureText(lab.key).width + 18;
  ctx.font = '600 14px "Chakra Petch", sans-serif';
  const tw = ctx.measureText(lab.what + prog).width;
  const W = kw + tw + 18, x = sx - W / 2, y = sy + 54;
  ctx.fillStyle = 'rgba(8,14,26,.78)';
  ctx.strokeStyle = `rgba(255,190,90,${0.35 + 0.6 * pulse})`;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x, y, W, 30, 8); ctx.fill(); ctx.stroke();
  ctx.fillStyle = `rgba(255,190,90,${0.25 + 0.35 * pulse})`;
  ctx.beginPath(); ctx.roundRect(x + 5, y + 5, kw, 20, 5); ctx.fill();
  ctx.fillStyle = '#fff6e6'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.font = '700 15px "Chakra Petch", sans-serif';
  ctx.fillText(lab.key, x + 14, y + 15.5);
  ctx.font = '600 14px "Chakra Petch", sans-serif';
  ctx.fillStyle = '#e8eef6';
  ctx.fillText(lab.what + prog, x + kw + 12, y + 15.5);
  ctx.restore();
}

function contextButtons(): void {
  if (!view.touch) return;
  const h = tutorialHint();
  const want = new Set(h ? HINT_BUTTONS[h.ctl] ?? [] : []);
  for (const sel of Object.values(HINT_BUTTONS).flat()) for (const b of document.querySelectorAll(sel)) b.classList.toggle('hint', want.has(sel));
  if (h?.ctl === 'flare') el('bFlare').classList.remove('hide');
  const p = player(game), w = game.world;
  const inbound = !!p && w.shots.some((m) => m.k === 'm' && m.tg === game.pid);
  el('bFlare').classList.toggle('hide', !inbound && h?.ctl !== 'flare');
  el('bDodge').classList.toggle('pulse', !!p && beamThreat(game, p) > 0);
  document.querySelector('#pad .mis')?.classList.toggle('armed', helper.armed > 0);
  // the Wing button names the order the wingmen are following
  const wm = w.ships.find((s) => s.ai && s.team === 0 && !s.dead && !SHIPS[s.kind].len)?.mode;
  const label = WING_LABEL[wm ?? ''] ?? '';
  const bw = el('bWing');
  if (bw.dataset.cur !== label) { bw.dataset.cur = label; bw.innerHTML = label ? `Wing<br><small>${label}</small>` : 'Wing'; }
  for (const o of document.querySelectorAll<HTMLElement>('#wing button')) o.classList.toggle('cur', o.dataset.o === wm);
}
const WING_LABEL: Record<string, string> = { auto: 'Auto', attack: 'Attack', form: 'Form', disable: 'Engines', turrets: 'Turrets' };

/** The thumbsticks: where each thumb landed and how far it has pushed; faint hints when not held. */
function drawSticks(): void {
  if (!view.touch || !started || game.over) return;
  const ctx = view.ctx;
  const h = tutorialHint(), lit = !!h && STICK_HINTS.has(h.ctl);
  const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 180);
  const one = (st: typeof touch.mv, hx: number, hy: number, label: string) => {
    const ox = st ? st.ox : hx, oy = st ? st.oy : hy;
    ctx.strokeStyle = lit ? `rgba(255,190,90,${0.4 + 0.5 * pulse})` : st ? 'rgba(216,230,240,.35)' : 'rgba(216,230,240,.12)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ox, oy, STICK_R, 0, Math.PI * 2); ctx.stroke();
    let kx = ox, ky = oy;
    if (st) {
      const dx = st.x - st.ox, dy = st.y - st.oy, d = Math.hypot(dx, dy), m = Math.min(d, STICK_R);
      if (d > 0) { kx = ox + (dx / d) * m; ky = oy + (dy / d) * m; }
    }
    ctx.fillStyle = st ? 'rgba(216,230,240,.35)' : 'rgba(216,230,240,.08)';
    ctx.beginPath(); ctx.arc(kx, ky, 22, 0, Math.PI * 2); ctx.fill();
    if (!st) { ctx.fillStyle = 'rgba(216,230,240,.3)'; ctx.font = '600 11px "Chakra Petch", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(label, ox, oy + STICK_R + 16); }
  };
  const tall = view.H > view.W;
  one(touch.mv, tall ? view.W * 0.5 : view.W * 0.15, tall ? view.H - 82 : view.H * 0.68, 'Move');
}
document.addEventListener('visibilitychange', () => { if (document.hidden && running) pause(); });

/** Phones: while Guns is held the nose stays on the target (or where it pointed), and the stick strafes. */
const STRAFE_LOCK = { range: 1800 };
let gunsHeading: number | undefined;
function strafeAim(p: Ship): number | undefined {
  if (!touch.active || pad.active || !keys.Space) { gunsHeading = undefined; return undefined; }
  const t = targetOf(game.world, p.tgt);
  if (t && Math.hypot(t.x - p.x, t.y - p.y) < STRAFE_LOCK.range) {
    const L = lead(p, t, gunSpec(p).speed);
    return (gunsHeading = Math.atan2(L.y - p.y, L.x - p.x));
  }
  return (gunsHeading ??= p.a);
}

function tick(): void {
  const p = player(game);
  // mouse clicks in click-to-command: left gives an order, right hands control back
  for (const c of clicks.splice(0)) if (scheme === 'command' && running) { if (c.b === 0) command(c.x, c.y); else order = undefined; }
  if (order && (!p || handFlying())) order = undefined;
  let base = p ? buildCommand(p, toScreen(view, p.x, p.y), scheme, dodgeReq, order ? undefined : strafeAim(p)) : {};
  if (p && order) {
    const r = autopilot(game.world, p, order);
    order = r.order;
    // the autopilot flies and shoots guns; missiles, flares, dodge, boost and extra trigger stay yours
    base = { ...base, thrust: r.cmd.thrust, strafe: r.cmd.strafe, turn: r.cmd.turn, ab: base.ab || r.cmd.ab, fire: base.fire || r.cmd.fire, tgt: r.cmd.tgt !== p.tgt ? r.cmd.tgt : undefined };
  }
  const cmd: Command = { ...base, ...pending };
  if (pending.tgt !== undefined) helper.manual = pending.tgt; // tapped or "Next target": keep it
  if (p && touch.active && !pad.active) {
    const heading = Math.hypot(touch.mx, touch.my) > 0.35 ? Math.atan2(touch.my, touch.mx) : p.a;
    assist(helper, game.world, p, cmd, heading, STEP);
  }
  pending = {};
  dodgeReq = false;
  lastCmd = { ...cmd, dodge: undefined };
  const ev = tickGame(game, cmd, STEP);
  fx.fromEvents(ev, game.pid, view, game.world);
  notePartHits(ev, game.world);
  sound.fromEvents(ev, game.world, game.pid);
  if (touch.active) {
    for (const e of ev) if (e.t === 'mis' && e.id === game.pid) helper.armed = 0;
    buzz(ev);
  }
  if (game.over && !overShown) {
    overShown = true;
    best = Math.max(best, game.score);
    try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* storage blocked */ }
    const m = game.mission, b = brief();
    const wasDone = !!m && doneSet().has(m.id);
    if (m?.status === 'won') {
      const d = doneSet(); d.add(m.id);
      try { localStorage.setItem(DONE_KEY, JSON.stringify([...d])); localStorage.setItem(STORY_KEY, JSON.stringify({ ...storyKnown(), ...m.story })); } catch { /* storage blocked */ }
    }
    const i = MISSION_LIST.findIndex((x) => x.id === m?.id), nextDef = i >= 0 ? MISSION_LIST[i + 1] : undefined;
    const fresh = m?.status === 'won' && !wasDone ? (UNLOCKS[m.id] ?? []).map((x) => (x in GUNS ? GUNS[x as keyof typeof GUNS].name : MISSILES[x as keyof typeof MISSILES].name)) : [];
    const debrief = m && b ? { ...b, won: m.status === 'won', text: m.endText + (fresh.length ? ` Unlocked for your loadout: ${fresh.join(', ')}.` : ''), report: trainingReport(), next: nextDef?.title } : undefined;
    const mode = game.mode, id = missionId;
    setTimeout(() => { running = false; overlay.over(info(), debrief, () => launch(mode, id), menu, nextDef ? () => openBriefing(nextDef.id) : undefined); }, 1600);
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
    fx.emit(game.world, game.pid);
  }
  if (cine) {
    const ev = stepScene(cine, dt);
    fx.fromEvents(ev, -1, view, cine.w);
    fx.emit(cine.w, -1);
    renderCine(cine, now, dt);
  } else render(now, dt);
  if (running) speakComms();
  sound.update(game.world, game.pid, running, introOn);
  requestAnimationFrame(frame);
}

/** Voiced speakers' lines go out over the radio once each, when they appear on screen. */
const heard = new WeakSet<object>();
function speakComms(): void {
  for (const m of game.comms) {
    if (heard.has(m) || game.world.t < m.t) continue;
    heard.add(m);
    if (VOICED.has(m.who) && game.world.t - m.t < 2) sound.voice(m.who, prompt(m.text, device()));
  }
}

/** Nearest warship (enemy, or our own carrier; not haulers) within framing range, for the camera to keep in view. */
function capitalFocus(p: Ship): { x: number; y: number; r: number } | undefined {
  let best: { x: number; y: number; r: number } | undefined, bd: number = CAPITAL_FRAME.range;
  for (const s of game.world.ships) {
    if (!isCapital(s) || s.kind === 'freighter' || (s.team === p.team && s.kind !== 'carrier')) continue;
    // frame the stretch of hull nearest the player, not the whole ship (big capitals would zoom far out)
    const k = SHIPS[s.kind], ca = Math.cos(s.a), sa = Math.sin(s.a);
    const along = Math.max(-k.len! * 0.3, Math.min(k.len! * 0.3, (p.x - s.x) * ca + (p.y - s.y) * sa));
    const fx = s.x + ca * along, fy = s.y + sa * along, r = k.wid! / 2 + k.len! * 0.2;
    const d = Math.hypot(fx - p.x, fy - p.y) - r;
    if (d < bd) { bd = d; best = { x: fx, y: fy, r }; }
  }
  return best;
}

function render(now: number, dt: number): void {
  const p = player(game), w = game.world;
  updateCamera(view, p, dt, p ? capitalFocus(p) : undefined);
  drawSpace(view, now / 1000);
  drawPlanet(view, w.planet);
  drawDust(view, p ?? { vx: 0, vy: 0 });
  if (p) {
    // With mouse or stick aim the turn command keeps changing, so predict with the nose held still.
    const aimed = aimSteered(scheme);
    drawPrediction(view, predictPath(p, aimed ? { ...lastCmd, turn: 0 } : lastCmd, w.planet, PREDICT_SECONDS), p.assist);
  }
  drawRocks(view, w);
  drawGate(view, jumpGate(game));
  drawBays(view, w, game.pid);
  // capitals under fighters
  for (const s of w.ships) if (isCapital(s)) drawShip(view, s, false);
  drawShots(view, w);
  for (const s of w.ships) if (!isCapital(s)) drawShip(view, s, s.id === game.pid);
  drawBeams(view, w);
  fx.draw(view, running ? dt : 0);
  drawVignette(view);
  if (p) { drawMarkers(view, game, p); drawHUD(view, game, p, inputMode(scheme)); drawHint(p); }
  drawSticks();
  contextButtons();
  const aimOn = running && scheme === 'simple' && ptr.on && !pad.active;
  if (running && p) drawOrder(view, w, p, order, ping);
  view.cv.classList.toggle('aim', aimOn);
  if (aimOn) drawCrosshair(view.ctx, ptr.x, ptr.y);
}

/** The intro's live scene: the real renderer, a scripted camera, no HUD or labels. */
function renderCine(c: Cine, now: number, dt: number): void {
  const w = c.w, cam = sceneCamera(c, view.touch);
  updateCamera(view, undefined, dt); // only decays shake
  view.cam.x = cam.x; view.cam.y = cam.y; view.cam.z = cam.z; view.cam.init = true;
  showLabels(false);
  drawSpace(view, now / 1000);
  drawPlanet(view, w.planet);
  drawDust(view, sceneDrift(c));
  drawUnder(view, c);
  drawRocks(view, w);
  for (const g of sceneGates(c)) drawGate(view, g);
  for (const s of w.ships) if (isCapital(s)) drawShip(view, s, false);
  drawShots(view, w);
  for (const s of w.ships) if (!isCapital(s)) drawShip(view, s, isHero(s));
  drawBeams(view, w);
  fx.draw(view, dt);
  drawOver(view, c);
  drawVignette(view);
  showLabels(true);
}

let voiceProbe = '';
// Screenshot/test hook, only with ?shot in the URL (scripts/shot.mjs). Never on in normal play.
if (new URLSearchParams(location.search).has('shot')) {
  const w = window as unknown as Record<string, unknown>;
  w.GP = { state: true }; // what the WebKit helper waits for
  w.__driftline = {
    game: () => game,
    /** launch without sound and run the sim for `seconds` with a fixed player command */
    run(seconds: number, cmd: Command = {}) {
      overlay.hide();
      if (view.touch) touch.active = true;
      started = true;
      for (let t = 0; t < seconds; t += STEP) {
        lastCmd = cmd;
        const ev = tickGame(game, cmd, STEP);
        fx.fromEvents(ev, game.pid, view, game.world);
        fx.emit(game.world, game.pid);
        fx.draw(view, STEP);
      }
      view.cam.init = false;
      render(performance.now(), 0);
    },
    draw: () => render(performance.now(), 0),
    /** give the player an order at world (x, y), as a click there would */
    order(x: number, y: number) { render(performance.now(), 0); const [sx, sy] = toScreen(view, x, y); running = true; command(sx, sy); render(performance.now(), 0); },
    /** move the player (screenshots of a specific spot) */
    place(x: number, y: number, a = 0) { const p = player(game); if (p) { p.x = x; p.y = y; p.a = a; p.vx = p.vy = 0; } },
    skirmish() { game = newGame('skirmish', 42); },
    /** spawn enemies in front of the player for screenshots: 'interceptor', 'gunship', 'ace' */
    spawn(kinds: string[]) {
      const p = player(game);
      if (!p) return;
      kinds.forEach((k, i) => {
        const a = p.a + (i - (kinds.length - 1) / 2) * 0.5, d = 380 + i * 40;
        const s = spawnShip(game.world, k === 'ace' ? 'interceptor' : (k as 'interceptor' | 'gunship'), 1, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, p.a + Math.PI, k === 'ace' ? 'Vesk' : k);
        if (k === 'ace') makeAce(s);
      });
    },
    /** show an intro panel */
    intro(i: number, secs = 0) {
      playIntro(i); clearTimeout(introTimer);
      if (!cine) return;
      for (let t = 0; t < secs; t += 0.1) { const ev = stepScene(cine, 0.1); fx.fromEvents(ev, -1, view, cine.w); fx.emit(cine.w, -1); fx.draw(view, 0.1); }
      renderCine(cine, performance.now(), 0);
    },
    /** show a mission's briefing card (with the loadout chooser) */
    brief(id: string) { openBriefing(id); },
    mission(id: string, choice?: string) { missionId = id; game = newGame('mission', 42, id, DEFAULT_LOADOUT, { choice }); },
    /** batter a ship for damage screenshots: drop its hull to `frac` in steps, wreck `parts` subsystems */
    batter(name: string, frac: number, parts = 0, partHp = 1) {
      const s = game.world.ships.find((o) => o.name === name);
      if (!s) return;
      for (const sub of s.subs ?? []) sub.hp = sub.max * partHp; // wear every part down (damage looks)
      for (let f = s.hull / SHIPS[s.kind].hull; f > frac; f -= 0.02) { s.hull = SHIPS[s.kind].hull * Math.max(frac, f - 0.02); fx.emit(game.world, game.pid); }
      const ev: SimEvent[] = [];
      for (const sub of (s.subs ?? []).filter((x) => x.kind === 'turret').slice(0, parts)) {
        const c = Math.cos(s.a), n = Math.sin(s.a);
        hitCapital(s, s.x + sub.ox * c - sub.oy * n, s.y + sub.ox * n + sub.oy * c, sub.hp + 1, game.pid, ev);
      }
      fx.fromEvents(ev, game.pid, view, game.world);
    },
    /** audio smoke test: run the sim with sound on (no ears needed, it catches Web Audio errors) */
    soundTest(seconds = 4) {
      sound.start();
      sound.muted = false;
      for (let t = 0; t < seconds; t += STEP) {
        const p = player(game);
        const cmd: Command = { fire: true, missile: true, thrust: 0.3 };
        if (p) { const ids = hostileTargets(game.world, p); if (ids.length) cmd.tgt = ids[0]; }
        const ev = tickGame(game, cmd, STEP);
        sound.fromEvents(ev, game.world, game.pid);
        sound.update(game.world, game.pid, true);
      }
      sound.voiceProbe('Instructor Venn', 'Welcome to flight school, Kestrel. W A S D to fly. Head for the blue marker.').then((r) => { voiceProbe = r; }, (e) => { voiceProbe = 'error ' + e; });
      return JSON.stringify({ audio: sound.ac?.state ?? 'none', missiles: game.world.shots.filter((m) => m.k === 'm').length });
    },
    info: () => JSON.stringify({ voice: voiceProbe, t: +game.world.t.toFixed(2), mode: game.mode, mission: game.mission?.status, wave: game.wave, score: game.score, over: game.over, ships: game.world.ships.map((s) => `${s.name}:${Math.round(s.hull)}`) }),
  };
}

window.claude?.hot?.snapshot?.(() => ({ game, best, build: __BUILD_ID__ }));
function boot(d: unknown): void {
  // only resume a save from this same build: an older save has older ships and rules baked into it
  const snap = d as { game?: Game; build?: string } | null;
  const saved = snap?.build === __BUILD_ID__ ? snap.game : undefined;
  if (saved?.world && saved.mode) { game = saved; if (saved.mission) missionId = saved.mission.id; started = true; overlay.pause(info(), brief(), resume, menu); }
  else if (!seenIntro() && !new URLSearchParams(location.search).has('shot')) overlay.title(() => playIntro(0), () => { markIntro(); menu(); });
  else menu();
  requestAnimationFrame(frame);
}
if (window.claude?.hot?.ready) window.claude.hot.ready(boot);
else boot(window.claude?.hot?.data ?? null);

// Installable app (GitHub Pages): register the offline service worker. Skipped inside a frame (the claude.ai
// artifact), where there is no manifest or worker file to load.
if ('serviceWorker' in navigator && window.top === window && location.protocol !== 'file:' && !import.meta.env.DEV) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
