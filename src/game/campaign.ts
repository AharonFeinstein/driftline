// Game rules on top of the sim: modes (mission / skirmish), the player's wing, waves, story lines,
// scoring, resupply, convoy arrivals. Plain data only, so it can be snapshotted and run on a server.
import { think, followRoute } from '../ai/pilot';
import { rnd, TAU } from '../sim/math';
import { step } from '../sim/step';
import { maxMissiles } from '../sim/capital';
import { DEFAULT_LOADOUT, MISSILES, SHIPS } from '../sim/tuning';
import type { Command, Loadout, Ship, SimEvent, World } from '../sim/types';
import { byId, createWorld, makeAce, nearestHostile, spawnShip } from '../sim/world';
import { check, newMissionState, placeRocks, spawnGroup, type Act, type MissionState } from './mission';
import { MISSIONS } from './missions';

export interface Msg {
  who: string;
  text: string;
  /** world time it appears */
  t: number;
}

export type Mode = 'mission' | 'skirmish';

export interface Game {
  mode: Mode;
  world: World;
  pid: number;
  wave: number;
  waveT: number;
  score: number;
  over: boolean;
  comms: Msg[];
  mission?: MissionState;
}

export const CONTROL = 'Halcyon Control';
export const WINGMEN = ['Lark', 'Vane'] as const;
const WAVE_LINES = [
  'Kestrel, Ashen Reach raiders are hitting the ore lanes over Thessaly. Clear them out.',
  'More raiders dropping in from the outer belt. Vectoring them to you.',
  'Heavy signature. That is a bomber, Kestrel. Lock it up and use your missiles.',
  'They are committing everything they have left. Hold the lane.',
  'Ace on the board: that is Vesk. Everything they have, Kestrel. Hold on.',
];
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

export const player = (g: Game): Ship | undefined => byId(g.world, g.pid);
export const missionDef = (g: Game) => (g.mission ? MISSIONS[g.mission.id] : undefined);

export function say(g: Game, who: string, text: string, delay = 0): void {
  g.comms.push({ who, text, t: g.world.t + delay });
  if (g.comms.length > 12) g.comms.shift();
}

export function spawnWave(g: Game, n: number, base?: number, d0 = 1600): void {
  const w = g.world, p = player(g);
  const cx = p ? p.x : 0, cy = p ? p.y : 0;
  const raiders = Math.min(2 + n, 7), bombers = n >= 3 ? Math.floor((n - 1) / 2) : 0;
  const b = base ?? rnd(w) * TAU;
  for (let i = 0; i < raiders + bombers; i++) {
    const a = b + (rnd(w) - 0.5) * 0.9, d = d0 + rnd(w) * 300;
    let x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
    const pd = Math.hypot(x - w.planet.x, y - w.planet.y), R = w.planet.r + 200;
    if (pd < R) { x = w.planet.x + ((x - w.planet.x) * R) / pd; y = w.planet.y + ((y - w.planet.y) * R) / pd; }
    const bomber = i >= raiders, intc = !bomber && n >= 2 && i < Math.floor(n / 2);
    spawnShip(w, bomber ? 'bomber' : intc ? 'interceptor' : 'raider', 1, x, y, Math.atan2(cy - y, cx - x), bomber ? `Bomber ${i - raiders + 1}` : intc ? `Interceptor ${i + 1}` : `Raider ${i + 1}`);
  }
  const extra = (kind: 'gunship' | 'interceptor', name: string, da: number) => {
    const a = b + da, x = cx + Math.cos(a) * (d0 + 600), y = cy + Math.sin(a) * (d0 + 600);
    return spawnShip(w, kind, 1, x, y, Math.atan2(cy - y, cx - x), name);
  };
  if (n >= 4) extra('gunship', 'Lancer', 0.5);
  if (n === 5) makeAce(extra('interceptor', ACE_NAME, -0.4));
  say(g, CONTROL, WAVE_LINES[n - 1] ?? `Wave ${n} inbound. ${raiders + bombers} contacts.`);
}

function spawnWingman(g: Game, name: string, x: number, y: number, a: number): Ship {
  const s = spawnShip(g.world, 'wing', 0, x, y, a, name);
  s.ai = true;
  s.slot = name === 'Lark' ? -1 : 1;
  return s;
}

/** Put the chosen guns and missiles on the player's ship (full missile load for that launcher). */
export function equip(s: Ship, l: Loadout): void {
  s.gun = l.gun;
  s.msl = l.msl;
  s.mis = MISSILES[l.msl].count;
}

/** Campaign context for a mission: the briefing pick and what earlier missions recorded. */
export interface StoryIn { choice?: string; known?: Record<string, string> }

export function newGame(mode: Mode = 'skirmish', seed?: number, missionId = 'ore-lane', loadout: Loadout = DEFAULT_LOADOUT, story: StoryIn = {}): Game {
  const world = createWorld(seed);
  if (mode === 'mission') {
    const def = MISSIONS[missionId];
    const ms = newMissionState(def);
    ms.known = { ...(story.known ?? {}) };
    if (def.choice) {
      const pick = def.choice.options.find((o) => o.id === story.choice)?.id ?? def.choice.options[0].id;
      ms.choice = pick;
      ms.story[def.choice.id] = pick;
    }
    if (def.planet) { world.planet.x = def.planet.x; world.planet.y = def.planet.y; }
    placeRocks(world, def);
    const g: Game = { mode, world, pid: -1, wave: 0, waveT: 0, score: 0, over: false, comms: [], mission: ms };
    g.pid = spawnGroup(world, def.groups.start) ?? -1;
    if (ms.choice && def.groups['start_' + ms.choice]) g.pid = spawnGroup(world, def.groups['start_' + ms.choice]) ?? g.pid;
    const p = player(g);
    if (p) equip(p, loadout);
    return g;
  }
  const a = -0.35;
  const p = spawnShip(world, 'fighter', 0, -950, 450, a, 'Kestrel');
  p.assist = false; // the player's one flight mode: softened Newtonian (AI pilots keep assist)
  equip(p, loadout);
  const g: Game = { mode, world, pid: p.id, wave: 1, waveT: 0, score: 0, over: false, comms: [] };
  spawnWingman(g, 'Lark', -1030, 380, a);
  spawnWingman(g, 'Vane', -1010, 540, a);
  spawnWave(g, 1, a, 780);
  return g;
}

function resupply(g: Game): void {
  const p = player(g);
  if (!p) return;
  const k = SHIPS[p.kind];
  p.mis = Math.min(maxMissiles(p), p.mis + Math.ceil(maxMissiles(p) / 2));
  p.cms = Math.min(k.cms, p.cms + 3);
  p.hull = Math.min(k.hull, p.hull + 30);
  const missing = WINGMEN.filter((n) => !g.world.ships.some((s) => s.name === n));
  missing.forEach((n, i) => {
    const s = spawnWingman(g, n, p.x - Math.cos(p.a) * 220, p.y - Math.sin(p.a) * 220 + (i ? 60 : -60), p.a);
    s.mode = 'form';
  });
  say(g, CONTROL, `Wave ${g.wave} clear. Rearming you: +4 missiles, +3 flares, hull patched.${missing.length ? ' Replacement wingmen launching.' : ''} Next contacts in five seconds.`);
}

// Radio chatter that can happen in any mission (exported so tests/voice.test.ts can list it for recording).
export const ACE_NAME = 'Vesk';
export const ACE_FLEE = 'Not today. This is not over, Kestrel.';
export const ACE_DOWN = 'Vesk is down! That was their ace, Kestrel. Outstanding.';
export const aceEscaped = (name: string) => `${name} broke off and jumped out. We will see that one again.`;
export const KILL_LINES = ['Good kill, Kestrel.', 'Confirmed kill. Keep it up.', 'Splash one for Kestrel.'];
export const WING_KILL_LINES = ['Splash one.', 'Got him.', 'That one is mine, Kestrel.', 'Scratch one raider.'];
export const wingDownLine = (name: string) => `${name} is down. Ejection confirmed, SAR is on the way.`;
export const HAULER_BREACH = 'Hull breach! We are breaking up!';
export const MISSILE_WARNING = 'Missile launch detected. Drop flares.';
export const beamWarning = (name: string) => `${name} is charging its beam. Watch for the red line.`;
export const BAY_LINE = 'You are in the bay. Hold still, patching you up.';
export const ORDER_REPLIES: Record<string, string[]> = {
  auto: ['Copy, picking our own fights.', 'Weapons free.', 'We will cover you, Kestrel.'],
  attack: ['Copy, engaging your target.', 'On it.', 'Moving to attack.'],
  form: ['Forming on your wing.', 'Copy, coming back.', 'On your wing, Kestrel.'],
  disable: ['Going for her engines.', 'Copy, disabling.', 'Engines it is.'],
  turrets: ['Stripping her guns.', 'Copy, hitting the turrets.', 'Going after the turrets.'],
};

/** Count what the player does, for tutorial `did` conditions and the training debrief. */
function countActs(g: Game, ev: SimEvent[], cmd: Command, dt: number): void {
  const m = g.mission, p = player(g);
  if (!m) return;
  const add = (a: Act, n = 1) => { m.count[a] = (m.count[a] ?? 0) + n; };
  for (const e of ev) {
    if (e.t === 'fire' && e.id === g.pid) m.stats.shots++;
    else if ((e.t === 'hit' || e.t === 'shd') && e.by === g.pid) m.stats.hits++;
    if ((e.t === 'hit' || e.t === 'shd') && e.id === g.pid) m.stats.taken += e.dmg;
    if (e.t === 'dodge' && e.id === g.pid) add('dodge');
    else if (e.t === 'mis' && e.id === g.pid) add('missile');
    else if (e.t === 'cm' && e.id === g.pid) add('flare');
    else if (e.t === 'bay' && e.id === g.pid) add('bay');
    else if (e.t === 'order' && e.id === g.pid) add('order');
    else if (e.t === 'boom' && e.by === g.pid && e.team === 1) add('kill');
    else if (e.t === 'beam' && e.phase === 'charge') add('beamWarn');
  }
  if (cmd.tgt !== undefined) add('target');
  if (p?.abOn) add('boost', dt);
}

function applyRules(g: Game, ev: SimEvent[]): void {
  const w = g.world, m = g.mission;
  for (const e of ev) {
    if (e.t === 'boom') {
      if (m) {
        m.dead.push(e.name);
        if (e.group) m.lost[e.group] = (m.lost[e.group] ?? 0) + 1;
      }
      if (e.team === 1) {
        g.score += SHIPS[e.kind].pts * (e.name === ACE_NAME ? 4 : 1);
        if (e.name === ACE_NAME) { say(g, CONTROL, ACE_DOWN); if (m) m.story.vesk = 'dead'; }
        if (m) m.kills++;
        const killer = w.ships.find((s) => s.id === e.by);
        if (e.by === g.pid) { if (Math.random() < 0.45) say(g, CONTROL, pick(KILL_LINES)); }
        else if (killer && killer.team === 0 && killer.ai && !killer.route && Math.random() < 0.6) say(g, killer.name, pick(WING_KILL_LINES));
      } else if (e.id === g.pid) {
        g.over = true;
        if (m && m.status === 'active') { m.status = 'lost'; m.endText = missionDef(g)!.losePlayerText; }
      } else if (e.kind === 'wing') say(g, CONTROL, wingDownLine(e.name));
      else if (e.kind === 'freighter') say(g, e.name, HAULER_BREACH);
    } else if (e.t === 'flee') say(g, e.name, ACE_FLEE);
    else if (e.t === 'escaped') { say(g, CONTROL, aceEscaped(e.name)); if (m) { m.dead.push(e.name); if (e.name === ACE_NAME) m.story.vesk = 'escaped'; } }
    else if (e.t === 'subDown' && e.by === g.pid) {
      g.score += 250;
      say(g, 'System', `${e.ship}: ${e.name.toLowerCase()} destroyed.`);
    }
    else if (e.t === 'mis' && e.tg === g.pid) say(g, 'Warning', MISSILE_WARNING);
    else if (e.t === 'beam' && e.phase === 'charge') {
      const tgt = w.ships.find((s) => s.subs?.some((x) => x.id === e.sub));
      if (tgt && tgt.team === 1) say(g, 'Warning', beamWarning(tgt.name));
    } else if (e.t === 'bay' && e.id === g.pid) say(g, 'Halcyon deck', BAY_LINE);
    else if (e.t === 'arrive') {
      if (m && e.group) m.arrived[e.group] = (m.arrived[e.group] ?? 0) + 1;
      g.score += 500;
    } else if (e.t === 'order' && e.id === g.pid) {
      w.ships.filter((s) => s.team === 0 && s.ai && !s.route && s.kind === 'wing').forEach((s, i) =>
        say(g, s.name, pick(ORDER_REPLIES[e.o]), 0.3 + i * 0.7));
    }
  }
}

function runMission(g: Game): void {
  const m = g.mission!, def = missionDef(g)!, w = g.world;
  def.triggers.forEach((tr, i) => {
    if (m.fired[i] || m.status !== 'active' || !check(tr.when, w, m, g.pid)) return;
    m.fired[i] = true;
    for (const a of tr.do) {
      if (a.t === 'say') say(g, a.who, a.text, a.delay ?? 0);
      else if (a.t === 'spawn') spawnGroup(w, def.groups[a.group] ?? []);
      else if (a.t === 'objective') m.objectives[a.id] = a.state;
      else if (a.t === 'hint') {
        if (a.secs) m.flash = a.ctl ? { ctl: a.ctl, until: w.t + a.secs } : undefined;
        else m.hint = a.ctl ? { ctl: a.ctl, n: a.n, act: a.act } : undefined;
      }
      else if (a.t === 'nav') m.nav = a.x === undefined || a.y === undefined ? undefined : { x: a.x, y: a.y, r: a.r ?? 150, label: a.label ?? 'Nav' };
      else if (a.t === 'flag') m.flags[a.name] = w.t;
      else if (a.t === 'story') m.story[a.key] = a.value;
      else if (a.t === 'route') {
        const s = w.ships.find((x) => x.name === a.name);
        if (s) { s.route = a.route.map(([x, y]) => [x, y]); s.wp = 0; if (a.speed !== undefined) s.routeSpeed = a.speed; }
      }
      else if (a.t === 'stage') { m.flags[a.name] = w.t; m.base = { ...m.count }; m.log.push({ name: a.name, t: w.t }); m.hint = undefined; }
      else if (a.t === 'win' || a.t === 'lose') {
        m.status = a.t === 'win' ? 'won' : 'lost';
        m.endText = a.text;
        if (a.t === 'win') g.score += 1000;
      }
    }
  });
  if (m.status !== 'active') g.over = true;
}

/** One fixed step of the whole game. The player's command comes from input (or the network). */
export function tickGame(g: Game, playerCmd: Command, dt: number): SimEvent[] {
  const w = g.world, p = player(g);
  const cmds: Record<number, Command> = {};
  if (p) {
    const cmd = { ...playerCmd };
    if (cmd.tgt === undefined && !byId(w, p.tgt) && !w.ships.some((s) => s.subs?.some((x) => x.id === p.tgt && x.hp > 0))) {
      const n = nearestHostile(w, p);
      if (n) cmd.tgt = n.id;
    }
    cmds[p.id] = cmd;
  }
  for (const s of w.ships) if (s.ai) cmds[s.id] = think(w, s, p, dt);
  const ev = step(w, cmds, dt);

  // convoy ships that reach the end of their route jump out
  for (const s of w.ships) {
    if (s.group && s.route && followRoute(s).done) {
      s.dead = true;
      ev.push({ t: 'arrive', x: s.x, y: s.y, id: s.id, name: s.name, group: s.group });
    }
  }
  w.ships = w.ships.filter((s) => !s.dead);

  applyRules(g, ev);
  countActs(g, ev, playerCmd, dt);
  if (g.mode === 'mission') runMission(g);
  else if (!g.over && !w.ships.some((s) => s.team === 1)) {
    if (g.waveT <= 0) { g.waveT = 5; resupply(g); }
    else {
      g.waveT -= dt;
      if (g.waveT <= 0) { g.wave++; spawnWave(g, g.wave); }
    }
  }
  return ev;
}
