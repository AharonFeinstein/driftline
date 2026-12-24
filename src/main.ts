// Boot and the fixed-step loop. Wires devices -> command -> game -> renderer/audio.
import './style.css';
import { chatEnd, type Game, type Mode, missionDef, newGame, player, say, tickGame } from './game/campaign';
import { netDebug } from './app/netDebug';
import { Perf } from './app/perf';
import { connect } from './net/client';
import { cleanCode } from './net/protocol';
import { GuestNet } from './net/session';
import { qrSvg } from './ui/qr';
import { canScan, scanQR } from './ui/scan';
import { hostileTargets, isCapital, targetOf } from './sim/targets';
import { aimSteered, buildCommand, inputMode, type Scheme } from './input/command';
import { aimHelp, ASSIST, assist, newAssist, pressTarget } from './input/assist';
import { attachKeyboard, attachPointer, attachSticks, attachTouch, keys, pad, pollGamepad, ptr, touch } from './input/devices';
import { predictPath } from './sim/flight';
import { STEP } from './sim/step';
import type { Command, Ship, SimEvent } from './sim/types';
import { type ArtLoad, artStats, keepArt, loadArt } from './render/art';
import { Fx } from './render/fx';
import { gameArt, introArt } from './render/needs';
import { Smooth } from './render/smooth';
import { notePartHits } from './render/parts';
import { drawCrosshair, drawHUD, drawMarkers, jumpGate } from './render/hud';
import { clearScars, drawBays, drawTows, drawBeams, drawDust, drawGate, drawPlanet, drawPrediction, drawRocks, drawShip, drawShots, drawSpace, drawVignette } from './render/scene';
import { CAPITAL_FRAME, createView, toScreen, updateCamera, zoomBy } from './render/view';
import { DEFAULT_LOADOUT, SHIPS } from './sim/tuning';
import { Sound } from './audio/sound';
import { chatterLines, missionLines } from './audio/lines';
import { keepVoices, voiceStats } from './audio/radio';
import { VOICED, voiceKey } from './audio/voiceKey';
import { type Brief, type LoadoutPick, Overlay, type TrainingReport } from './ui/overlay';
import type { MissionDef } from './game/mission';
import { MISSION_LIST, MISSIONS } from './game/missions';
import { INTRO, NARRATOR } from './game/story';
import { together } from './game/chatter';
import { prefetchIntro } from './audio/music';
import { type Cine, hear, makeScene, renderCine, SCENE_SECS, stepScene } from './ui/intro';
import { deviceOf, prompt } from './ui/prompts';
import { drawHint, tutorialHint } from './ui/tutorialHint';
import { contextButtons, drawSticks } from './ui/touchPad';
import * as save from './app/save';
import { installShotHook } from './app/shotHook';
import { tidyOffline } from './app/offline';
import { watchForUpdate } from './app/update';

declare global {
  interface Window {
    claude?: { hot?: { snapshot?: (fn: () => unknown) => void; ready?: (fn: (d: unknown) => void) => void; data?: unknown } };
  }
}

/** Seconds of predicted path drawn ahead of the player's ship. */
const PREDICT_SECONDS = 2.5;

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const view = createView(el<HTMLCanvasElement>('c'));
const overlay = new Overlay(el('ov'), el('ovb'));
const fx = new Fx();
/** ships and shots drawn between game steps (120 Hz screens) */
const smooth = new Smooth();
/** where the player's ship was last drawn on screen: the mouse aims from there */
let drawnAt: [number, number] | undefined;
const sound = new Sound();
sound.lite = view.touch; // phones: bigger audio buffers, fewer sounds at once
/** frame timing: `?perf` meter; phones lower the render scale when frames run slow */
const perf = new Perf(view);
// `?mute`: start silent (automated test windows; M toggles it as usual)
if (new URLSearchParams(location.search).has('mute')) sound.muted = true;

let missionId = MISSION_LIST[0].id;
let game: Game = newGame('mission', undefined, missionId);
let running = false, started = false, overShown = false;
/** The end card, once the game is over: shown at `at` (ms) or later, once the radio is quiet. */
let overPending: { at: number; show: () => void } | undefined;
/**
 * End card timing (ms): at least `delay` after the win/loss, then when the radio is done, but never past `maxWait` more.
 * A mission can end on some radio talk (`chat` lines): the card waits for all of it, unless the pilot presses fire (`skipTalk`).
 */
const OVER = { delay: 3000, maxWait: 15000 };
let scheme: Scheme = 'simple';
const helper = newAssist();
if (view.touch) document.body.classList.add('touch');
/** the pilot skipped the talk after the end (a fresh press of fire, not one held since before) */
let skipTalk = false, fireHeld = true;
const talkLeft = () => !!overPending && !guestNet && chatEnd(game) > game.world.t;
let pending: Command = {};
let dodgeReq = false;
let lastCmd: Command = {};
let best = save.loadBest();

const info = () => ({ mode: game.mode, wave: game.wave, score: game.score, best, end: game.endText });

/** Which device the player is using, for control names in mission text. */
const device = () => deviceOf(inputMode(scheme), view.touch);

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

/** Phone aim help levels (pause card, saved on this device). */
const aimLevels = save.loadAim();
const aimPick = () => touch.active && !pad.active ? { levels: aimLevels, onChange: save.saveAim } : undefined;

sound.musicLevel = save.loadMusic();
const musicPick = () => ({ level: sound.musicLevel, onChange: (v: number) => { sound.musicLevel = v; save.saveMusic(v); } });

function pause(): void {
  if (game.mode !== 'coop') running = false; // co-op never stops: the other pilot is still flying
  overlay.pause(info(), brief(), resume, menu, musicPick(), aimPick());
}

// ------------------------------------------------------------------ loading: each mission fetches what it needs
/** `show`: how long (ms) a wait goes unremarked; `most`: fly anyway after this (late pictures appear as they arrive). */
const LOADING = { show: 150, most: 20000 };
/** counts loads and waits, so a newer one (or going back) calls off the one before */
let loadNo = 0, waitNo = 0;

/** Start fetching what a mission (none: the endless modes) needs: its pictures, then its voice lines. */
function preload(def: MissionDef | undefined, pilots = ['Kestrel']): ArtLoad {
  const art = loadArt(gameArt(def)), no = ++loadNo;
  void art.ready.then(() => {
    if (no !== loadNo || sound.muted || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    keepVoices([...(def ? missionLines(def) : []), ...chatterLines(pilots)].filter(([who]) => VOICED.has(who)).map(([who, text]) => voiceKey(who, prompt(text, device()))));
  });
  return art;
}

/** Go on once these pictures are here; a wait long enough to notice shows a bar. */
function whenLoaded(art: ArtLoad, title: string, go: () => void): void {
  const no = ++waitNo, t0 = performance.now();
  if (!art.left) { go(); return; }
  let bar: ((share: number) => void) | undefined;
  const timer = setInterval(() => {
    const waited = performance.now() - t0;
    if (no !== waitNo) { clearInterval(timer); return; }
    if (!art.left || waited > LOADING.most) { clearInterval(timer); go(); return; }
    if (waited > LOADING.show) (bar ??= overlay.loading(title, menu))(1 - art.left / art.total);
  }, 50);
}

function launch(mode: Mode, id = missionId): void {
  if (mode === 'coop') { openCoop(); return; }
  sound.start(); // now, inside the tap: phones don't allow it later
  const def = mode === 'mission' ? MISSIONS[id] : undefined;
  whenLoaded(preload(def), def?.title ?? 'Skirmish', () => begin(mode, id));
}

function begin(mode: Mode, id: string): void {
  missionId = id;
  const train = mode === 'mission' && MISSIONS[id]?.training;
  game = newGame(mode, (Date.now() % 2147483646) + 1, id, train ? DEFAULT_LOADOUT : save.loadout(), { choice: choices[id], known: save.storyKnown() });
  fx.reset();
  clearScars();
  keepArt(gameArt(missionDef(game))); // the last mission's go
  overShown = false;
  overPending = undefined;
  view.cam.init = false;
  smooth.reset();
  drawnAt = undefined;
  resume();
}

function menu(): void {
  waitNo++;
  leaveNet();
  running = false;
  started = false;
  overPending = undefined;
  overlay.start(MISSION_LIST.map((m) => ({ id: m.id, title: m.title, blurb: m.menu.blurb, group: m.menu.group })), save.doneSet(), openBriefing, openSkirmish, () => playIntro(0), openCoop);
}

// ------------------------------------------------------------------ co-op (the game server runs it; see src/net)
let guestNet: GuestNet | undefined;
/** co-op: when this game started here (ms), for the "You are Wren" banner */
let youAt = 0;
/** `?netdebug`: per-frame smoothness numbers (app/netDebug.ts) */
const meter = netDebug();
/** set while we close links on purpose (no "connection lost" card) */
let leaving = false;
const coopUrl = (code: string) => `${location.origin}${location.pathname}?join=${code}`;

function leaveNet(): void {
  leaving = true;
  guestNet?.close();
  guestNet = undefined;
  leaving = false;
}

function openCoop(): void {
  leaveNet();
  running = false;
  started = false;
  overlay.coop(loadoutPick(openCoop), MISSION_LIST.filter((m) => m.coop).map((m) => ({ id: m.id, title: m.title, blurb: m.menu.blurb })), hostCoop, () => openJoin(''), menu);
}

function lost(): void {
  if (leaving) return;
  guestNet = undefined;
  running = false;
  overlay.message('Connection lost', 'The connection to the game server dropped.', 'Back', openCoop);
}

/** Open a game on the server: show its code (and QR) until a wingmate joins and it starts. */
function hostCoop(mission?: string): void {
  sound.start();
  const title = mission ? MISSIONS[mission].title : 'Endless';
  preload(mission ? MISSIONS[mission] : undefined);
  let code = '';
  const status = (what: string) => overlay.hosting(undefined, undefined, undefined, what, openCoop, title);
  status('Reaching the game server…');
  connect().then((link) => {
    status('Opening a game…');
    guestNet = new GuestNet(link, __NET_VERSION__, save.loadout(), {
      lobby: (names, you, m) => showLobby(code, names, you, m),
      room: (c) => { code = c; },
      welcome: () => {},
      refuse: (why) => { leaveNet(); status(why); },
      closed: lost,
    }, { mission });
  }).catch((e: Error) => status(e.message));
}

/**
 * In a co-op room before launch: who's in. The first in line hosts (shows the code, launches); if the host leaves,
 * whoever is next takes over. The others wait for them.
 */
function showLobby(code: string, names: string[], you: number, mission?: string): void {
  const net = guestNet;
  if (started || !net) return;
  const title = mission ? MISSIONS[mission]?.title ?? 'Co-op' : 'Endless';
  preload(mission ? MISSIONS[mission] : undefined, names);
  if (you === 0) { const url = coopUrl(code); overlay.hosting(code, qrSvg(url), url, 'Waiting for wingmates to join…', openCoop, title, names, () => net.launch()); }
  else overlay.waitingRoom(title, names, you, openCoop);
}

function openJoin(code: string, status = ''): void {
  leaveNet();
  running = false;
  started = false;
  overlay.joining(code, status, false, joinCoop, canScan() ? scanCoop : undefined, openCoop);
}

function joinCoop(typed: string): void {
  const code = cleanCode(typed);
  if (!code) { openJoin(typed, 'Codes are 5 letters and numbers.'); return; }
  sound.start();
  const show = (what: string) => overlay.joining(code, what, true, () => {}, undefined, () => openJoin(code));
  show('Reaching the game server…');
  connect().then((link) => {
    show('Joining…');
    guestNet = new GuestNet(link, __NET_VERSION__, save.loadout(), {
      lobby: (names, you, m) => showLobby(code, names, you, m),
      welcome: (name) => show(`You're ${name}. Launching…`),
      refuse: (why) => { leaveNet(); openJoin(code, why); },
      closed: lost,
    }, code);
  }).catch((e: Error) => openJoin(code, e.message));
}

function scanCoop(): void {
  let scan: ReturnType<typeof scanQR> | undefined;
  const video = overlay.scanning(() => { scan?.stop(); openJoin(''); });
  scan = scanQR(video);
  scan.result.then((text) => {
    const code = cleanCode(text);
    if (code) joinCoop(code);
    else openJoin('', 'That QR code isn\'t a Driftline game.');
  }).catch((e: Error) => { if (e.message !== 'stopped') openJoin('', 'Couldn\'t use the camera. Type the code instead.'); });
}

/** Co-op: for the first seconds of a game, who you are and who you fly with, big across the top of the screen. */
function youBanner(): void {
  const t = (performance.now() - youAt) / 1000, me = guestNet?.name;
  if (!me || t > 6) return;
  const ctx = view.ctx, y = view.H * (view.touch ? 0.24 : 0.2), big = view.touch ? 30 : 40;
  const others = (game.players ?? []).map((p) => p.name).filter((n) => n !== me);
  ctx.save();
  ctx.globalAlpha = Math.min(1, t * 3, 6 - t);
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0,0,0,.8)';
  ctx.shadowBlur = 12;
  ctx.font = `700 ${big}px "Chakra Petch", sans-serif`;
  ctx.fillStyle = '#7ef0d2';
  ctx.fillText(`You are ${me}`, view.W / 2, y);
  ctx.font = `600 ${view.touch ? 14 : 16}px "Chakra Petch", sans-serif`;
  ctx.fillStyle = 'rgba(216,230,240,.85)';
  ctx.fillText(`${others.length ? `Flying with ${together(others)}` : 'Flying alone'} · Lark and Vane on your wing`, view.W / 2, y + big * 0.8);
  ctx.restore();
}

/** The first snapshot of a game starts it on this side. */
function guestStart(): void {
  if (!guestNet || started) return;
  const s = guestNet.frame({});
  if (!s) return;
  game = s.game;
  missionId = '';
  preload(missionDef(game), game.players?.map((p) => p.name)); // joined a game already flying: nothing fetched yet
  fx.reset();
  clearScars();
  keepArt(gameArt(missionDef(game)));
  overShown = false;
  view.cam.init = false;
  smooth.reset();
  drawnAt = undefined;
  youAt = performance.now();
  resume();
}

/** The intro: narrated panels, shown once on a first visit (after a tap, so it can speak) and from the menu. */
let introOn = false, cine: Cine | undefined;
function playIntro(i: number): void {
  sound.start();
  if (i === 0) whenLoaded(loadArt(introArt(0)), 'Driftline', () => playScene(0));
  else playScene(i);
}
/** Fetch the narration of scene `i` and the one after it. */
function narrate(i: number): void {
  loadNo++; // a mission's lines still to be asked for would push these out
  if (!sound.muted) keepVoices(INTRO.slice(i, i + 2).map((p) => voiceKey(NARRATOR, p.text)));
}
function playScene(i: number): void {
  sound.hush();
  if (i >= INTRO.length) { sound.introMusic(); introOn = false; cine = undefined; document.body.classList.remove('cine'); fx.reset(); clearScars(); view.cam.init = false; save.markIntro(); keepArt(gameArt(missionDef(game))); menu(); return; }
  introOn = true;
  if (i + 1 < INTRO.length) loadArt(introArt(i + 1)); // the next scene's pictures (and words), while this one plays
  narrate(i);
  cine = makeScene(i);
  document.body.classList.add('cine');
  fx.reset();
  clearScars();
  const p = INTRO[i];
  overlay.story(p.title, p.text, i, INTRO.length, () => playIntro(i + 1), () => playIntro(INTRO.length));
  sound.introMusic(SCENE_SECS.slice(0, i).reduce((a, b) => a + b, 0));
  sound.voice(NARRATOR, p.text);
}

/** The option picked on each mission's briefing card (this session). */
const choices: Record<string, string> = {};

function loadoutPick(reopen: () => void): LoadoutPick {
  return { current: save.loadout(), unlocked: save.unlocked(), unlockedBy: save.UNLOCKED_BY, onChange: (l) => { save.saveLoadout(l); reopen(); } };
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
  game = newGame('mission', undefined, id, DEFAULT_LOADOUT, { choice: choices[id], known: save.storyKnown() });
  view.cam.init = false;
  const def = MISSIONS[id], ch = def?.choice;
  preload(def);
  keepArt(gameArt(def)); // the picture behind the card is this mission's already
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
  save.logTrainingRun({ id: def.id, at: new Date().toISOString(), won: m.status === 'won', ...r });
  return r;
}

function action(code: string): void {
  if (code === 'KeyP' || code === 'Escape') {
    if (started && !game.over) { if (running && !overlay.open) pause(); else resume(); }
    return;
  }
  if (code === 'KeyM') { sound.muted = !sound.muted; say(game, 'System', sound.muted ? 'Sound off.' : 'Sound on.'); return; }
  if (code === 'KeyN') {
    scheme = scheme === 'simple' ? 'classic' : 'simple';
    say(game, 'System', scheme === 'simple' ? 'Simple controls: the ship follows the mouse, W A S D to slide while you aim.' : 'Classic controls: W thrust, A and D turn, Q and E strafe.');
    return;
  }
  const p = player(game);
  if (!running || !p) return;
  if (code === 'MissileTap') { helper.armed = helper.armed > 0 ? 0 : ASSIST.armFor; return; }
  if (code === 'Dodge' || (code === 'KeyQ' && scheme === 'simple') || code === 'ControlLeft' || code === 'ControlRight') { dodgeReq = true; return; }
  switch (code) {
    case 'KeyT': {
      const id = pressTarget(helper, game.world, p);
      if (id !== undefined) pending.tgt = id;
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
// touch: a quick tap on the right half targets the enemy (or capital part) nearest the tap
// the pilot's zoom: pinch (phones) or the mouse wheel, kept between visits
zoomBy(view, save.loadZoom());
const zoomed = (k: number, done: boolean) => { zoomBy(view, k); if (done) save.saveZoom(view.cam.user); };
view.cv.addEventListener('wheel', (e) => { e.preventDefault(); zoomed(Math.exp(-e.deltaY * 0.0015), true); }, { passive: false });
attachSticks(view.cv, (x, y) => {
  const p = player(game);
  if (!running || !p) return;
  let best: number | undefined, bd = 70;
  for (const id of hostileTargets(game.world, p)) {
    const t = targetOf(game.world, id);
    if (!t) continue;
    const [sx, sy] = toScreen(view, t.x, t.y), d = Math.hypot(sx - x, sy - y);
    if (d < bd) { bd = d; best = id; }
  }
  if (best !== undefined) pending.tgt = best;
}, zoomed);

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

document.addEventListener('visibilitychange', () => { if (document.hidden && running && game.mode !== 'coop') pause(); });

/** Phones: Guns is held (auto-target keeps its target meanwhile). */
const phoneGuns = () => touch.active && !pad.active && !!keys.Space;

function tick(): void {
  const p = player(game);
  const cmd: Command = p ? { ...buildCommand(p, drawnAt ?? toScreen(view, p.x, p.y), scheme, dodgeReq), ...pending } : {};
  if (pending.tgt !== undefined) helper.manual = pending.tgt; // tapped or the Target button: keep it
  if (p && touch.active && !pad.active) {
    assist(helper, game.world, p, cmd, STEP, phoneGuns());
    aimHelp(helper, game.world, p, cmd, [touch.mx, touch.my], aimLevels);
  }
  pending = {};
  dodgeReq = false;
  lastCmd = { ...cmd, dodge: undefined };
  if (talkLeft() && cmd.fire && !fireHeld) skipTalk = true;
  fireHeld = !!cmd.fire;
  let ev: SimEvent[];
  if (guestNet) {
    // co-op: send the command; draw the picture built from the server's snapshots (see net/session.ts)
    guestNet.send(cmd);
    const s = guestNet.frame(cmd);
    if (s) {
      if (overShown && !s.game.over) { overShown = false; overPending = undefined; overlay.hide(); fx.reset(); clearScars(); youAt = performance.now(); } // relaunched
      game = s.game;
      ev = s.ev;
      meter?.(game, STEP, () => ({ ping: Math.round(guestNet!.ping), route: guestNet!.route(), bytes: guestNet!.lastBytes }));
    } else ev = [];
  } else ev = tickGame(game, cmd, STEP);
  smooth.note(game.world);
  fx.fromEvents(ev, game.pid, view, game.world);
  notePartHits(ev, game.world);
  // shot down: cut whatever the radio was saying, so the call about it comes straight after
  if (ev.some((e) => e.t === 'boom' && e.id === game.pid)) sound.hush();
  sound.fromEvents(ev, game.world, game.pid);
  if (touch.active) {
    for (const e of ev) if (e.t === 'mis' && e.id === game.pid) helper.armed = 0;
    buzz(ev);
  }
  if (game.over && !overShown) {
    overShown = true;
    skipTalk = false;
    best = Math.max(best, game.score);
    save.saveBest(best);
    const m = game.mission, b = brief();
    const wasDone = !!m && save.doneSet().has(m.id);
    if (m?.status === 'won') { save.markDone(m.id); save.addStory(m.story); }
    const i = MISSION_LIST.findIndex((x) => x.id === m?.id), nextDef = i >= 0 ? MISSION_LIST[i + 1] : undefined;
    const fresh = m?.status === 'won' && !wasDone ? save.unlockNames(m.id) : [];
    const debrief = m && b ? { ...b, won: m.status === 'won', text: m.endText + (fresh.length ? ` Unlocked for your loadout: ${fresh.join(', ')}.` : ''), report: trainingReport(), next: nextDef?.title } : undefined;
    const mode = game.mode, id = missionId;
    if (guestNet) {
      // anyone can fly again (the whole room relaunches); the game keeps running meanwhile
      const net = guestNet;
      overPending = { at: performance.now() + OVER.delay, show: () => overlay.over(info(), debrief, () => { net.again(); overlay.message('Co-op over', 'Relaunching…', 'Leave', menu); }, menu) };
      return;
    }
    // the end card waits a few seconds, and for the radio to finish (the last line is the wrap-up)
    overPending = { at: performance.now() + OVER.delay, show: () => { running = false; overlay.over(info(), debrief, () => launch(mode, id), menu, nextDef ? () => openBriefing(nextDef.id) : undefined); } };
  }
}

let last = performance.now(), acc = 0;
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  pollGamepad(action, { open: () => overlay.open, confirm: () => overlay.confirm() }, (on) =>
    say(game, 'System', on ? 'Controller connected. Left stick moves, right stick aims, R2 guns.' : 'Controller disconnected.'));
  if (guestNet && !started) guestStart();
  perf.frame(dt, running && !overlay.open);
  if (running) {
    const t0 = performance.now();
    acc += dt;
    while (acc >= STEP) { tick(); acc -= STEP; }
    smooth.during(game.world, acc, () => fx.emit(game.world, game.pid));
    perf.sim(performance.now() - t0);
  }
  const t1 = performance.now();
  if (cine) {
    const ev = stepScene(cine, dt);
    fx.fromEvents(ev, -1, view, cine.w);
    fx.emit(cine.w, -1);
    renderCine(view, cine, fx, now, dt);
    hear(view, cine, ev, (e, w, id) => sound.fromEvents(e, w, id));
    if (cine.t >= cine.dur) playIntro(cine.scene + 1); // the picture leads: each scene moves on when it's done
  } else smooth.during(game.world, acc, () => render(now, dt));
  perf.draw(performance.now() - t1);
  if (perf.show) { const a = sound.stats(); perf.paint({ ships: game.world.ships.length, particles: fx.list.length, sounds: `${a.guns}g ${a.fx}fx ${a.engines}e ${a.missiles}m, music ${sound.musicStats()}, voice ${voiceStats()}`, art: artStats() }); }
  if (running) speakComms();
  if (overPending && running && talkLeft() && !skipTalk) overPending.at = Math.max(overPending.at, now);
  else if (overPending && running && (skipTalk || (now >= overPending.at && (!sound.talking() || now > overPending.at + OVER.maxWait)))) {
    const show = overPending.show;
    overPending = undefined;
    show();
  }
  sound.update(game.world, game.pid, running, introOn);
  sound.musicFor(game.world, game.pid, started && !game.over, !running || overlay.open);
  requestAnimationFrame(frame);
}

/** Voiced speakers' lines go out over the radio once each, when they appear on screen. */
const heard = new Set<string>();
function speakComms(): void {
  for (const m of game.comms) {
    // keyed by content: a co-op guest gets fresh copies of the same lines in every snapshot
    const key = `${m.t}|${m.who}|${m.text}`;
    if (heard.has(key) || game.world.t < m.t) continue;
    heard.add(key);
    if (heard.size > 200) heard.delete(heard.values().next().value!);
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
  drawnAt = p && toScreen(view, p.x, p.y);
  drawSpace(view, now / 1000);
  drawPlanet(view, w.planet);
  drawDust(view, p ?? { vx: 0, vy: 0 });
  if (p) {
    // With mouse or stick aim the turn command keeps changing, so predict with the nose held still.
    const aimed = aimSteered(scheme);
    drawPrediction(view, predictPath(p, aimed ? { ...lastCmd, turn: 0 } : lastCmd, w.planet, PREDICT_SECONDS), p.assist, w.rocks, SHIPS[p.kind].r);
  }
  drawRocks(view, w, acc);
  drawGate(view, jumpGate(game));
  // capitals under fighters, runway lights between
  for (const s of w.ships) if (isCapital(s)) drawShip(view, s, false);
  drawBays(view, w, game.pid);
  drawShots(view, w);
  if (game.players) drawTows(view, w);
  // your own ship last, so wingmen never cover it
  for (const s of w.ships) if (!isCapital(s) && s.id !== game.pid) drawShip(view, s, false, p);
  if (p) drawShip(view, p, true);
  drawBeams(view, w);
  fx.draw(view, running ? dt : 0);
  drawVignette(view);
  const hint = talkLeft() ? { ctl: 'skip' } : tutorialHint(game, started);
  if (p) { drawMarkers(view, game, p, device()); drawHUD(view, game, p, inputMode(scheme)); drawHint(view, p, hint, device()); }
  if (view.touch) {
    if (started && !game.over) drawSticks(view, hint);
    contextButtons(game, hint, helper.armed > 0);
  }
  // co-op: round trip to the game server, and the lane ('fast' data channel or 'fallback' WebSocket)
  if (guestNet && started) {
    const ms = Math.round(guestNet.ping), ctx = view.ctx;
    ctx.font = '600 12px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = ms > 250 ? '#ff7a6a' : ms > 120 ? '#ffc27a' : 'rgba(216,230,240,.6)';
    const route = guestNet.route();
    ctx.fillText(`${guestNet.name ? `You're ${guestNet.name} · ` : ''}ping ${ms} ms${route ? ` · ${route}` : ''}`, view.W / 2, view.touch ? 46 : 22);
    youBanner();
  }
  const aimOn = running && scheme === 'simple' && ptr.on && !pad.active;
  view.cv.classList.toggle('aim', aimOn);
  if (aimOn) drawCrosshair(view.ctx, ptr.x, ptr.y);
}

if (new URLSearchParams(location.search).has('shot')) {
  installShotHook({
    game: () => game,
    setGame(g, id) { game = g; if (id) missionId = id; },
    view, fx, sound,
    begin() { overlay.hide(); if (view.touch) touch.active = true; started = true; },
    setLastCmd(c) { lastCmd = c; },
    render: () => render(performance.now(), 0),
    intro(i, secs) {
      playIntro(i);
      if (!cine) return;
      for (let t = 0; t < secs - 1e-6; t += 1 / 30) { const ev = stepScene(cine, 1 / 30); fx.fromEvents(ev, -1, view, cine.w); fx.emit(cine.w, -1); fx.draw(view, 1 / 30); }
      renderCine(view, cine, fx, performance.now(), 0);
      // the caption fades in and out by the clock, which a screenshot doesn't wait for: show it while it would be up
      const cap = document.querySelector<HTMLElement>('.caption');
      if (cap && secs < parseFloat(cap.style.getPropertyValue('--hold'))) { cap.style.animation = 'none'; cap.style.opacity = '1'; }
    },
    brief: openBriefing,
    pause,
  });
}

window.claude?.hot?.snapshot?.(() => ({ game, best, build: __BUILD_ID__ }));
function boot(d: unknown): void {
  loadArt(gameArt(missionDef(game))); // behind the menu
  // only resume a save from this same build: an older save has older ships and rules baked into it
  const snap = d as { game?: Game; build?: string } | null;
  const saved = snap?.build === __BUILD_ID__ ? snap.game : undefined;
  // a co-op join link (the host's QR code): straight to the Join card, code filled in
  const joinCode = cleanCode(location.search);
  if (joinCode) history.replaceState(null, '', location.pathname);
  if (joinCode && !new URLSearchParams(location.search).has('shot')) { save.markIntro(); openJoin(joinCode); }
  else if (saved?.world && saved.mode && saved.mode !== 'coop') { game = saved; preload(missionDef(game)); if (saved.mission) missionId = saved.mission.id; started = true; overlay.pause(info(), brief(), resume, menu, musicPick(), aimPick()); }
  else if (!save.seenIntro() && !new URLSearchParams(location.search).has('shot')) { if (!sound.muted) prefetchIntro(); loadArt(introArt(0)); narrate(0); overlay.title(() => playIntro(0), () => { save.markIntro(); menu(); }); }
  else menu();
  requestAnimationFrame(frame);
}
if (window.claude?.hot?.ready) window.claude.hot.ready(boot);
else boot(window.claude?.hot?.data ?? null);

// Installable app (GitHub Pages): register the offline service worker. Skipped inside a frame (the claude.ai
// artifact), where there is no manifest or worker file to load.
if ('serviceWorker' in navigator && window.top === window && location.protocol !== 'file:' && !import.meta.env.DEV) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
  setTimeout(() => void tidyOffline(), 15000); // when the start-up rush is over
}
watchForUpdate();
// dev server: drop any offline worker and cache an earlier build left on this origin (it serves stale files)
if ('serviceWorker' in navigator && import.meta.env.DEV) {
  navigator.serviceWorker.getRegistrations().then((rs) => {
    if (!rs.length) return;
    Promise.all([...rs.map((r) => r.unregister()), caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k))))]).then(() => location.reload());
  }).catch(() => {});
}
