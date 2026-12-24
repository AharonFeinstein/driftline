// Game rules on top of the sim: modes (mission / skirmish), the player's wing, waves, story lines,
// scoring, resupply, convoy arrivals. Plain data only, so it can be snapshotted and run on a server.
import { convoyLead, think, followRoute } from '../ai/pilot';
import { rnd, TAU } from '../sim/math';
import { step } from '../sim/step';
import { bayPos, maxMissiles } from '../sim/capital';
import { closestTarget, isCapital, isHauler, isPod } from '../sim/targets';
import { jumpOut } from '../sim/jump';
import { COOP, DEFAULT_LOADOUT, MISSILES, OPENING, RESCUE, SHIPS } from '../sim/tuning';
import type { Command, Loadout, Ship, SimEvent, World } from '../sim/types';
import { byId, createWorld, makeAce, spawnShip } from '../sim/world';
import { check, newMissionState, placeRocks, spawnGroup, type Act, type MissionDef, type MissionState } from './mission';
import { MISSIONS } from './missions';
import { ACE_DOWN, ACE_FLEE, ACE_NAME, aceEscaped, BAY_LINE, beamWarning, chance, CONTROL, HAULER_BREACH, KILL_LINES, MISSILE_WARNING, named, OPENING_LINE, ORDER_REPLIES, pick, together, WAVE_LINES, WING_KILL_LINES, WINGMEN, wingDownLine, wingGoneLine } from './chatter';

export interface Msg {
  who: string;
  text: string;
  /** world time it appears */
  t: number;
  /** radio talk (mission action `chat`): how long the line takes (s); dropped if an instruction is due before it begins */
  chat?: number;
}

export type Mode = 'mission' | 'skirmish' | 'coop';

/** A human pilot in co-op: their callsign, the ship they fly now (a fighter or their escape pod), loadout. */
export interface Pilot { name: string; id: number; loadout: Loadout; downs: number }

export interface Game {
  mode: Mode;
  world: World;
  pid: number;
  wave: number;
  waveT: number;
  /** skirmish/co-op opening: wave 1 comes in from this heading (rad) and distance (m), after `waveT` s */
  open?: { a: number; d: number };
  score: number;
  over: boolean;
  comms: Msg[];
  mission?: MissionState;
  /** co-op: every human pilot, host first (`pid` follows the host's). Absent in single-player. */
  players?: Pilot[];
  /** co-op: who was in the wing when it was last shared out between the pilots (splitWing) */
  wingKey?: string;
  /** single player: pod rescues left (RESCUE.count; a wingman brings the downed player home) */
  rescues?: number;
  /** single player: the loadout, for a relaunch after a rescue */
  loadout?: Loadout;
  /** co-op: why it ended */
  endText?: string;
}


export const player = (g: Game): Ship | undefined => byId(g.world, g.pid);
/** Human pilots' ships that are flying (not in a pod): the single player, or every co-op pilot. */
export const flying = (g: Game): Ship[] =>
  (g.players ? g.players.map((p) => byId(g.world, p.id)) : [player(g)]).filter((s): s is Ship => !!s && !isPod(s));
export const missionDef = (g: Game) => (g.mission ? MISSIONS[g.mission.id] : undefined);

export function say(g: Game, who: string, text: string, delay = 0): void {
  g.comms.push({ who, text, t: g.world.t + delay });
  if (g.comms.length > 12) g.comms.shift();
}

/** World time the radio talk (`chat` lines) is over, those still to come included; now if there is none. */
export const chatEnd = (g: Game): number => g.comms.reduce((t, m) => (m.chat ? Math.max(t, m.t + m.chat) : t), g.world.t);

/** Radio talk that hasn't begun: dropped, or (`carry`) put off until `carry` s after the line being said now. */
function hushChat(g: Game, carry?: number): void {
  const now = g.world.t, late = g.comms.filter((m) => m.chat && m.t > now);
  if (!late.length) return;
  g.comms = g.comms.filter((m) => !late.includes(m));
  if (carry === undefined) return;
  const shift = Math.max(0, chatEnd(g) + carry - late[0].t);
  for (const m of late) { m.t += shift; g.comms.push(m); }
}

export function spawnWave(g: Game, n: number, base?: number, d0 = 1600): void {
  const w = g.world, ps = flying(g);
  const cx = ps.length ? ps.reduce((a, s) => a + s.x, 0) / ps.length : 0, cy = ps.length ? ps.reduce((a, s) => a + s.y, 0) / ps.length : 0;
  const k = g.players ? 1 + COOP.perPilot * (g.players.length - 1) : 1;
  const raiders = Math.min(Math.round((2 + n) * k), Math.round(7 * k)), bombers = n >= 3 ? Math.floor(((n - 1) / 2) * k) : 0;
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
  const line = WAVE_LINES[n - 1];
  say(g, CONTROL, line ? named(line, g.players ? together(g.players.map((p) => p.name)) : 'Kestrel') : `Wave ${n} inbound. ${raiders + bombers} contacts.`);
}

/**
 * Who a radio line is said to (`{you}`): Kestrel in single-player; in co-op the pilot flying ship `id`, else the
 * pilot nearest to (x, y).
 */
function callsign(g: Game, id: number, x = 0, y = 0): string {
  if (!g.players) return 'Kestrel';
  const mine = g.players.find((p) => p.id === id);
  if (mine) return mine.name;
  let best = g.players[0].name, bd = Infinity;
  for (const p of g.players) {
    const s = byId(g.world, p.id);
    const d = s ? (s.x - x) ** 2 + (s.y - y) ** 2 : Infinity;
    if (d < bd) { bd = d; best = p.name; }
  }
  return best;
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
    if (!def.training) { g.rescues = RESCUE.count; g.loadout = loadout; }
    return g;
  }
  const a = -0.35;
  const p = spawnShip(world, 'fighter', 0, -950, 450, a, 'Kestrel');
  p.assist = false; // the player's one flight mode: softened Newtonian (AI pilots keep assist)
  equip(p, loadout);
  const g: Game = { mode, world, pid: p.id, wave: 0, waveT: OPENING.secs, open: { a, d: OPENING.soloD }, score: 0, over: false, comms: [], rescues: RESCUE.count, loadout };
  // Halcyon behind the start: repairs, and where a wingman brings your pod if you're shot down
  spawnShip(world, 'carrier', 0, -950 - Math.cos(a) * 1500, 450 - Math.sin(a) * 1500, a, COOP_CARRIER);
  spawnWingman(g, 'Lark', -1030, 380, a);
  spawnWingman(g, 'Vane', -1010, 540, a);
  say(g, CONTROL, named(OPENING_LINE, 'Kestrel'));
  return g;
}

/** Co-op callsigns, in joining order (one per COOP.maxPilots). */
export const COOP_NAMES = ['Kestrel', 'Wren', 'Merlin', 'Shrike'];
const COOP_CARRIER = 'Halcyon';

/**
 * Co-op endless dogfight: two to four players (plus Lark and Vane) launch from the carrier Halcyon into endless
 * waves. A downed pilot ejects; a wingmate scoops the pod up and lands it on Halcyon's runway to relaunch them.
 * Over when every pilot is in a pod, or Halcyon is lost.
 */
export function newCoop(seed: number | undefined, loadouts: Loadout[], missionId?: string): Game {
  const def = missionId ? MISSIONS[missionId] : undefined;
  if (def?.coop) return coopMission(seed, loadouts, def);
  const world = createWorld(seed);
  const a = -0.35, ca = Math.cos(a), sa = Math.sin(a);
  const cx = -2300, cy = 950;
  spawnShip(world, 'carrier', 0, cx, cy, a, COOP_CARRIER);
  // the pilots start just off the carrier's bow, side by side; the AI wing behind them
  const at = (fwd: number, side: number): [number, number] => [cx + ca * fwd - sa * side, cy + sa * fwd + ca * side];
  const n = Math.min(loadouts.length, COOP.maxPilots);
  const players: Pilot[] = loadouts.slice(0, n).map((l, i) => {
    const [x, y] = at(1000, (i - (n - 1) / 2) * COOP.spacing);
    const s = spawnShip(world, 'fighter', 0, x, y, a, COOP_NAMES[i]);
    s.assist = false;
    s.ai = false;
    equip(s, l);
    return { name: COOP_NAMES[i], id: s.id, loadout: l, downs: 0 };
  });
  const g: Game = { mode: 'coop', world, pid: players[0].id, wave: 0, waveT: OPENING.secs, open: { a, d: OPENING.coopD }, score: 0, over: false, comms: [], players };
  spawnWingman(g, 'Lark', ...at(900, -160), a);
  spawnWingman(g, 'Vane', ...at(900, 160), a);
  say(g, CONTROL, named(OPENING_LINE, together(players.map((p) => p.name))));
  return g;
}

/**
 * A co-op mission (MissionDef.coop): the mission's own ships, with the human pilots side by side where its player
 * would start. Waves grow with the team (SpawnSpec.minPilots).
 */
function coopMission(seed: number | undefined, loadouts: Loadout[], def: MissionDef): Game {
  const world = createWorld(seed);
  if (def.planet) { world.planet.x = def.planet.x; world.planet.y = def.planet.y; }
  placeRocks(world, def);
  const n = Math.min(loadouts.length, COOP.maxPilots), me = def.groups.start.find((p) => p.player)!;
  const ca = Math.cos(me.a), sa = Math.sin(me.a);
  const ev: SimEvent[] = [];
  spawnGroup(world, def.groups.start, { pilots: n, noPlayer: true, ev });
  const players: Pilot[] = loadouts.slice(0, n).map((l, i) => {
    const side = (i - (n - 1) / 2) * COOP.spacing;
    const s = spawnShip(world, 'fighter', 0, me.x - sa * side, me.y + ca * side, me.a, COOP_NAMES[i]);
    s.assist = false;
    s.ai = false;
    equip(s, l);
    return { name: COOP_NAMES[i], id: s.id, loadout: l, downs: 0 };
  });
  return { mode: 'coop', world, pid: players[0].id, wave: 0, waveT: 0, score: 0, over: false, comms: [], players, mission: newMissionState(def) };
}

/** Co-op: pilots eject into pods; a delivered pod relaunches its pilot from the carrier; the end. */
function coopRules(g: Game, ev: SimEvent[]): void {
  const w = g.world, pls = g.players!;
  for (const e of ev) {
    const pl = 'id' in e ? pls.find((p) => p.id === e.id) : undefined;
    if (e.t === 'boom' && pl) {
      const pod = spawnShip(w, 'pod', 0, e.x, e.y, e.a, pl.name);
      pod.ai = false;
      pod.assist = false;
      pod.minHull = pod.hull;
      pod.vx = e.vx * 0.5;
      pod.vy = e.vy * 0.5;
      pl.id = pod.id;
      pl.downs++;
      const mate = pls.find((p) => p !== pl && !isPod(byId(w, p.id) ?? pod));
      say(g, 'System', mate ? `${pl.name} ejected. ${mate.name}: scoop up the pod and land it on ${COOP_CARRIER}.` : `${pl.name} ejected.`);
    } else if (e.t === 'boom' && e.kind === 'carrier' && e.team === 0 && !g.mission) {
      g.over = true;
      g.endText = `${e.name} is lost. The raiders reached wave ${g.wave}.`;
    } else if (e.t === 'scoop') {
      const who = pls.find((p) => p.id === e.id), by = pls.find((p) => p.id === e.by);
      if (who && by) say(g, 'System', `${by.name} has ${who.name}'s pod in tow. Land on ${COOP_CARRIER}'s runway.`);
    } else if (e.t === 'rescue') {
      const who = pls.find((p) => p.id === e.id), c = w.ships.find((s) => s.kind === 'carrier' && s.team === 0 && !s.dead);
      if (!who || !c) continue;
      who.id = launchPilot(g, who.name, who.loadout).id;
      say(g, 'System', `${who.name} is back aboard ${COOP_CARRIER}. Relaunching in a fresh Heron.`);
    }
  }
  g.pid = pls[0].id;
  if (!g.over && pls.every((p) => { const s = byId(w, p.id); return !s || isPod(s); })) {
    g.over = true;
    if (g.mission) {
      g.mission.status = 'lost';
      g.endText = g.mission.endText = `${pls.length > 2 ? 'Every pilot is in a pod' : pls.length === 2 ? 'Both pilots are in their pods' : 'You\'re in your pod'}. ${missionDef(g)!.losePlayerText}`;
      return;
    }
    g.endText = `${pls.length > 2 ? 'Every pilot is in a pod' : pls.length === 2 ? 'Both pilots are in their pods' : 'You\'re in your pod'}. ${COOP_CARRIER} sends a recovery boat. The raiders reached wave ${g.wave}.`;
  }
}

/**
 * Single player shot down with rescues left, a carrier and a wingman to send: eject in a pod (it can't be hurt) and
 * send the nearest wingman for it. Returns false when that can't happen (the game ends as before).
 */
function ejectSolo(g: Game, e: Extract<SimEvent, { t: 'boom' }>): boolean {
  const w = g.world;
  if (!g.rescues || !w.ships.some((s) => s.kind === 'carrier' && s.team === 0 && !s.dead)) return false;
  const tug = rescuer(g, e.x, e.y);
  if (!tug) return false;
  const pod = spawnShip(w, 'pod', 0, e.x, e.y, e.a, e.name);
  pod.ai = false; pod.assist = false; pod.minHull = pod.hull;
  pod.vx = e.vx * 0.5; pod.vy = e.vy * 0.5;
  g.pid = pod.id;
  g.rescues--;
  tug.rescue = pod.id;
  say(g, 'System', `${e.name} ejected. ${tug.name} is coming for your pod: hold tight.`);
  return true;
}

/** The nearest wingman free to fetch a pod (no ships on a route; an escort only when there's nobody else). */
function rescuer(g: Game, x: number, y: number): Ship | undefined {
  let best: Ship | undefined, bd = Infinity;
  for (const s of g.world.ships) {
    if (s.team !== 0 || !s.ai || s.dead || s.kind !== 'wing' || s.route) continue;
    const d = Math.hypot(s.x - x, s.y - y) + (s.escort ? 1e6 : 0);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}

/** Single player in a pod: keep a wingman on the way (another if one is lost), and relaunch when it lands. */
function rescueRules(g: Game, ev: SimEvent[]): void {
  const w = g.world, pod = byId(w, g.pid);
  for (const e of ev) {
    if (e.t === 'scoop' && e.id === g.pid) {
      const by = byId(w, e.by);
      say(g, 'System', `${by?.name ?? 'Your wingman'} has your pod in tow. Heading for ${COOP_CARRIER}.`);
    } else if (e.t === 'rescue' && e.id === g.pid) {
      for (const s of w.ships) if (s.rescue === e.id) s.rescue = undefined;
      const s = launchPilot(g, pod?.name ?? 'Kestrel', g.loadout ?? DEFAULT_LOADOUT);
      g.pid = s.id;
      const left = g.rescues ?? 0;
      say(g, 'System', `Back aboard ${COOP_CARRIER}. Relaunching in a fresh Heron. ${left ? `${left === 1 ? 'One more rescue' : `${left} more rescues`} left.` : 'That was the last rescue: if you go down again, it is over.'}`);
      return;
    }
  }
  if (g.over || !pod || !isPod(pod) || pod.tow !== undefined || w.ships.some((s) => s.rescue === pod.id && !s.dead)) return;
  const tug = rescuer(g, pod.x, pod.y);
  if (tug) { tug.rescue = pod.id; say(g, 'System', `${tug.name} is coming for your pod.`); return; }
  // nobody left to send
  g.over = true;
  const m = g.mission;
  if (m && m.status === 'active') { m.status = 'lost'; m.endText = `No one was left to bring you home. ${missionDef(g)!.losePlayerText}`; }
  else g.endText = 'No one was left to bring you home.';
}

/** AI fighters that fly with the pilots (not escorts, convoys or capitals): co-op splits these between pilots. */
const freeWing = (s: Ship): boolean => s.team === 0 && s.ai && !s.dead && !s.escort && !s.route && !s.vee && !isCapital(s) && !isPod(s);

/**
 * Co-op: share the AI wing out between the pilots, evenly, keeping who flies with whom where it can (a new pilot
 * takes some from the biggest wing; a pilot who leaves hands theirs on). Each pilot's wing gets its own formation
 * slots (-1, 1, -2, 2...), and takes only that pilot's orders (step.ts).
 */
function splitWing(g: Game): void {
  const w = g.world, names = g.players!.map((p) => p.name), wing = w.ships.filter(freeWing);
  const key = `${names.join(',')}|${wing.map((s) => s.id).join(',')}`;
  if (key === g.wingKey) return;
  g.wingKey = key;
  const of = new Map(names.map((n) => [n, wing.filter((s) => s.wingOf === n)]));
  const smallest = () => names.reduce((a, b) => (of.get(b)!.length < of.get(a)!.length ? b : a));
  const largest = () => names.reduce((a, b) => (of.get(b)!.length > of.get(a)!.length ? b : a));
  for (const s of wing) if (!s.wingOf || !of.has(s.wingOf)) { const n = smallest(); s.wingOf = n; of.get(n)!.push(s); }
  while (of.get(largest())!.length - of.get(smallest())!.length > 1) {
    const from = of.get(largest())!, s = from.sort((a, b) => a.id - b.id).pop()!, n = smallest();
    s.wingOf = n; of.get(n)!.push(s);
  }
  for (const list of of.values()) list.sort((a, b) => a.id - b.id).forEach((s, k) => { s.slot = (k % 2 ? 1 : -1) * (1 + Math.floor(k / 2)); });
}

/** Relaunch a pilot's fighter from the carrier's runway (or beside the first pilot if the carrier is gone). */
function launchPilot(g: Game, name: string, l: Loadout): Ship {
  const w = g.world, c = w.ships.find((s) => s.kind === 'carrier' && s.team === 0 && !s.dead);
  const near = flying(g)[0];
  let x = near ? near.x - 120 : 0, y = near ? near.y : 0, a = near?.a ?? 0, vx = 0, vy = 0;
  if (c) {
    const [bx, by] = bayPos(c);
    x = bx + Math.cos(c.a) * COOP.launchAhead; y = by + Math.sin(c.a) * COOP.launchAhead; a = c.a; vx = c.vx; vy = c.vy;
  }
  const s = spawnShip(w, 'fighter', 0, x, y, a, name);
  s.assist = false;
  s.ai = false;
  s.vx = vx; s.vy = vy;
  equip(s, l);
  return s;
}

/** Co-op: a pilot joins a game already under way; they launch from the carrier. Returns their slot. */
export function joinPilot(g: Game, l: Loadout): number {
  const slot = g.players!.length, taken = new Set(g.players!.map((p) => p.name));
  const name = COOP_NAMES.find((n) => !taken.has(n)) ?? `Pilot ${slot + 1}`;
  const s = launchPilot(g, name, l);
  g.players!.push({ name, id: s.id, loadout: l, downs: 0 });
  say(g, 'System', `${name} is launching from ${COOP_CARRIER}.`);
  return slot;
}

/** Co-op: a pilot left the game. Their fighter flies on as an AI wingman; their pod is picked up off-screen. */
export function dropPilot(g: Game, i: number): void {
  const pl = g.players?.[i];
  if (!pl || g.players!.length < 2) return;
  const s = byId(g.world, pl.id);
  if (s && isPod(s)) s.dead = true;
  else if (s) { s.ai = true; s.assist = true; s.mode = 'auto'; s.slot = 2; }
  g.players!.splice(i, 1);
  g.pid = g.players![0].id;
  g.world.ships = g.world.ships.filter((o) => !o.dead);
  say(g, 'System', `${pl.name} has left. ${s && !isPod(s) ? 'Their ship flies on with the wing.' : ''}`.trim());
}

function resupply(g: Game): void {
  const ps = flying(g), p = ps[0];
  if (!p) return;
  for (const s of ps) {
    const k = SHIPS[s.kind];
    s.mis = Math.min(maxMissiles(s), s.mis + Math.ceil(maxMissiles(s) / 2));
    s.cms = Math.min(k.cms, s.cms + 3);
    s.hull = Math.min(k.hull, s.hull + 30);
  }
  const missing = WINGMEN.filter((n) => !g.world.ships.some((s) => s.name === n));
  missing.forEach((n, i) => {
    const s = spawnWingman(g, n, p.x - Math.cos(p.a) * 220, p.y - Math.sin(p.a) * 220 + (i ? 60 : -60), p.a);
    s.mode = 'form';
  });
  say(g, CONTROL, `Wave ${g.wave} clear. Rearming you: +4 missiles, +3 flares, hull patched.${missing.length ? ' Replacement wingmen launching.' : ''} Next contacts in five seconds.`);
}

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

/** Does this mission send lost fighters out again (the `relaunch` action)? */
const relaunches = (def: MissionDef | undefined): boolean => !!def?.triggers.some((tr) => tr.do.some((a) => a.t === 'relaunch'));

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
        const killer = w.ships.find((s) => s.id === e.by), you = callsign(g, e.by, killer?.x, killer?.y);
        if (e.name === ACE_NAME) { say(g, CONTROL, named(ACE_DOWN, you)); if (m) m.story.vesk = 'dead'; }
        if (m) m.kills++;
        if (e.by === g.pid || g.players?.some((pl) => pl.id === e.by)) { if (chance(w, e.id, 0.45)) say(g, CONTROL, named(pick(w, e.id, KILL_LINES), you)); }
        else if (killer && killer.team === 0 && killer.ai && (WINGMEN as readonly string[]).includes(killer.name) && chance(w, e.id, 0.6)) say(g, killer.name, named(pick(w, e.id, WING_KILL_LINES[killer.name as keyof typeof WING_KILL_LINES]), you));
      } else if (g.players?.some((pl) => pl.id === e.id)) {
        // co-op: the pilot ejects (coopRules)
      } else if (e.id === g.pid && ejectSolo(g, e)) {
        // single player: ejected; a wingman is on the way (rescueRules)
      } else if (e.id === g.pid) {
        g.over = true;
        hushChat(g);
        if (m && m.status === 'active') {
          const def = missionDef(g)!;
          m.status = 'lost'; m.endText = def.losePlayerText;
          if (def.losePlayerSay) say(g, def.losePlayerSay.who, def.losePlayerSay.text, 0.8);
        }
      } else if (e.kind === 'wing') {
        // where the carrier relaunches lost fighters, only those who ejected in time come back
        const gone = !!m && relaunches(missionDef(g)) && !chance(w, e.id, COOP.eject);
        if (gone) (m.gone ??= []).push(e.name);
        say(g, CONTROL, gone ? wingGoneLine(e.name) : wingDownLine(e.name));
      }
      else if (isHauler(e)) say(g, e.name, HAULER_BREACH);
    } else if (e.t === 'flee') { const ace = byId(w, e.id); say(g, e.name, named(ACE_FLEE, callsign(g, -1, ace?.x, ace?.y))); }
    else if (e.t === 'escaped') { say(g, CONTROL, aceEscaped(e.name)); if (m) { m.dead.push(e.name); if (e.name === ACE_NAME) m.story.vesk = 'escaped'; } }
    else if (e.t === 'subDown' && e.by === g.pid) {
      g.score += 250;
      say(g, 'System', `${e.ship}: ${e.name.toLowerCase()} destroyed.`);
    }
    else if (e.t === 'mis' && e.tg === g.pid && !g.players) say(g, 'Warning', MISSILE_WARNING);
    else if (e.t === 'beam' && e.phase === 'charge') {
      const tgt = w.ships.find((s) => s.subs?.some((x) => x.id === e.sub));
      if (tgt && tgt.team === 1) say(g, 'Warning', beamWarning(tgt.name));
    } else if (e.t === 'bay' && e.id === g.pid && !e.again) say(g, 'Halcyon deck', BAY_LINE);
    else if (e.t === 'arrive') {
      if (m && e.group) m.arrived[e.group] = (m.arrived[e.group] ?? 0) + 1;
      g.score += 500;
    } else if (e.t === 'order' && (e.id === g.pid || g.players?.some((pl) => pl.id === e.id))) {
      const you = callsign(g, e.id);
      const by = w.ships.find((s) => s.id === e.id)?.name;
      w.ships.filter((s) => s.team === 0 && s.ai && !s.route && s.kind === 'wing' && (WINGMEN as readonly string[]).includes(s.name) && (s.wingOf === undefined || s.wingOf === by)).forEach((s, i) =>
        say(g, s.name, named(pick(w, s.id, ORDER_REPLIES[s.name as keyof typeof ORDER_REPLIES][e.o]), you), 0.3 + i * 0.7));
    }
  }
}

/** Pilots flying in this game (co-op team size; 1 in single-player): mission waves grow with it. */
const pilots = (g: Game): number => g.players?.length ?? 1;

function runMission(g: Game, ev: SimEvent[]): void {
  const m = g.mission!, def = missionDef(g)!, w = g.world;
  def.triggers.forEach((tr, i) => {
    if (m.fired[i] || m.status !== 'active' || !check(tr.when, w, m, g.pid)) return;
    m.fired[i] = true;
    for (const a of tr.do) {
      if (a.t === 'say') say(g, a.who, a.text, a.delay ?? 0);
      else if (a.t === 'chat') {
        let at = Math.max(chatEnd(g), w.t + (a.after ?? 0));
        for (const l of a.lines) { say(g, l.who, l.text, at - w.t); g.comms[g.comms.length - 1].chat = l.secs; at += l.secs; }
      }
      else if (a.t === 'hush') hushChat(g, a.carry);
      else if (a.t === 'spawn') {
        const ref = a.rel ? convoyLead(w, a.rel) ?? w.ships.find((s) => s.name === a.rel && !s.dead) : undefined;
        spawnGroup(w, def.groups[a.group] ?? [], { pilots: pilots(g), ev, frame: ref ? { x: ref.x, y: ref.y, a: ref.a } : undefined });
      }
      else if (a.t === 'relaunch') {
        const c = w.ships.find((s) => s.name === a.from && !s.dead);
        if (!c) continue;
        const [bx, by] = bayPos(c), lost = def.groups.start.filter((p) => p.kind === 'wing' && !p.player && !m.gone?.includes(p.name) && !w.ships.some((s) => s.name === p.name));
        lost.forEach((p, i) => {
          spawnGroup(w, [{ ...p, x: bx + Math.cos(c.a) * (COOP.launchAhead + i * 90), y: by + Math.sin(c.a) * (COOP.launchAhead + i * 90), a: c.a }]);
          const s = w.ships[w.ships.length - 1];
          s.vx = c.vx; s.vy = c.vy;
        });
      }
      else if (a.t === 'speed') for (const s of w.ships) { if (s.group === a.group) s.routeSpeed = a.speed; }
      else if (a.t === 'wing') for (const s of w.ships) { if (s.team === 0 && s.ai && s.kind === 'wing' && !s.escort) s.mode = s.rest = a.mode; }
      else if (a.t === 'jumpOut') for (const s of w.ships) { if (s.group === a.group) jumpOut(s, ev); }
      else if (a.t === 'alert') m.alert = a.text ? { text: a.text, group: a.group, from: a.from } : undefined;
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
      else if (a.t === 'stage') { m.flags[a.name] = w.t; m.base = { ...m.count }; m.log.push({ name: a.name, t: w.t }); m.hint = undefined; hushChat(g, a.carry); }
      else if (a.t === 'win' || a.t === 'lose') {
        m.status = a.t === 'win' ? 'won' : 'lost';
        m.endText = a.text;
        if (a.t === 'win') g.score += 1000;
      }
    }
  });
  if (m.status !== 'active') { g.over = true; if (g.players) g.endText = m.endText; }
}

/**
 * One fixed step of the whole game. The player's command comes from input; in co-op, `others[i]` is the
 * command of `players[i + 1]` (from the network).
 */
export function tickGame(g: Game, playerCmd: Command, dt: number, others: Command[] = []): SimEvent[] {
  const w = g.world, p = player(g);
  const cmds: Record<number, Command> = {};
  const give = (s: Ship | undefined, c: Command) => {
    if (!s) return;
    const cmd = { ...c };
    if (cmd.tgt === undefined && !isPod(s) && !byId(w, s.tgt) && !w.ships.some((o) => o.subs?.some((x) => x.id === s.tgt && x.hp > 0))) {
      const id = closestTarget(w, s);
      if (id !== undefined) cmd.tgt = id;
    }
    cmds[s.id] = cmd;
  };
  give(p, playerCmd);
  g.players?.slice(1).forEach((pl, i) => give(byId(w, pl.id), others[i] ?? {}));
  // wingmen form on their own pilot (co-op: the wing is split between the pilots), or the first who isn't in a pod
  const up = flying(g), lead = up[0] ?? p;
  if (g.players) splitWing(g);
  const pilotNamed = (n?: string) => (n === undefined ? undefined : up.find((s) => s.name === n));
  for (const s of w.ships) if (s.ai) cmds[s.id] = think(w, s, s.escort ? convoyLead(w, s.escort) ?? lead : pilotNamed(s.wingOf) ?? lead, dt);
  const ev = step(w, cmds, dt);

  // convoy ships that reach the end of their route jump out
  for (const s of w.ships) {
    if (s.group && s.route && !s.vee && followRoute(s).done) {
      s.dead = true;
      ev.push({ t: 'arrive', x: s.x, y: s.y, id: s.id, name: s.name, group: s.group });
    }
  }
  w.ships = w.ships.filter((s) => !s.dead);

  applyRules(g, ev);
  if (g.players) coopRules(g, ev);
  else if (g.rescues !== undefined) rescueRules(g, ev);
  countActs(g, ev, playerCmd, dt);
  if (g.mission) runMission(g, ev);
  else if (!g.over && !w.ships.some((s) => s.team === 1)) {
    if (g.waveT <= 0) { g.waveT = 5; resupply(g); }
    else {
      g.waveT -= dt;
      if (g.waveT <= 0) { g.wave++; spawnWave(g, g.wave, g.wave === 1 ? g.open?.a : undefined, g.wave === 1 ? g.open?.d : undefined); }
    }
  }
  return ev;
}
