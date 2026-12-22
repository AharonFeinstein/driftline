// Training missions. Short, one skill per step, and your wingmen can't be destroyed (minHull); you can. Each step is a
// `stage`, so the debrief can show how long each took: that's what we tune the controls against.
// Control names in braces ({dodge}, {fire}...) are filled in for the player's device (src/ui/prompts.ts).
import { BAY as BAY_SPEC, SHIPS } from '../../sim/tuning';
import type { MissionDef, SpawnSpec } from '../mission';

const COACH = 'Instructor Venn';
/** shot down in training: the coach calls it, then the debrief offers another go */
const DOWN = { who: COACH, text: "Kestrel, you're down. That one would have killed you out there. Shake it off and fly it again." };
// training: your wingmen can't be shot down (the lessons need them); you can die (owner, 2026-12-16)
const TOUGH = 25;

const kestrel = (x: number, y: number, a: number): SpawnSpec => ({ kind: 'fighter', team: 0, name: 'Kestrel', x, y, a, player: true });
const wing = (x: number, y: number, a: number): SpawnSpec[] => [
  { kind: 'wing', team: 0, name: 'Lark', x: x - 80, y: y - 80, a, slot: -1, minHull: TOUGH },
  { kind: 'wing', team: 0, name: 'Vane', x: x - 80, y: y + 80, a, slot: 1, minHull: TOUGH },
];

// ---------------------------------------------------------------- 1. Flight school
// the bow stays where it was when the carrier grew; the touchdown spot is BAY.ox behind the centre (carrier faces +x)
const CARRIER: [number, number] = [-3723 - SHIPS.carrier.len! / 2, 2600];
const BAY_AT: [number, number] = [CARRIER[0] + BAY_SPEC.ox, CARRIER[1]];
// marker legs: each step must outlast the coach's line about it at full speed (~550 m/s). Owner, twice: "distances not far
// enough", "too close, too quick". ~4 km, ~5 km back, ~7 km (boost, past Thessaly; the fuel burns
// for most of it, as the coach says), ~6.7 km back, then ~4 km to the runway
const A: [number, number] = [650, 2600];
const B: [number, number] = [-3700, 200];
const C: [number, number] = [3100, -1700];
const D: [number, number] = [-3600, -900];

export const FLIGHT_SCHOOL: MissionDef = {
  id: 'tut-flight',
  title: 'Training 1: Flight school',
  menu: { group: 'Training', blurb: 'Moving, turning, boosting, dodging, drifting, landing' },
  training: true,
  briefing: [
    'A quiet patch of space near the carrier Halcyon. Follow the blue nav markers; Instructor Venn talks you through each step.',
    'Nobody is shooting at you today. Take your time.',
  ],
  objectives: [
    { id: 'course', text: 'Fly the marker course', kind: 'primary' },
    { id: 'dodge', text: 'Dodge twice', kind: 'primary' },
    { id: 'newton', text: 'Stop on a marker', kind: 'primary' },
    { id: 'dock', text: 'Land on the Halcyon', kind: 'primary' },
  ],
  groups: {
    start: [
      { kind: 'carrier', team: 0, name: 'Halcyon', x: CARRIER[0], y: CARRIER[1], a: 0 },
      kestrel(-3350, 2600, 0),
    ],
  },
  triggers: [
    { when: { t: 'time', at: 0 }, do: [{ t: 'stage', name: 'Move' }, { t: 'nav', x: A[0], y: A[1], r: 130, label: 'Marker 1' },
      { t: 'hint', ctl: 'move' }, { t: 'say', who: COACH, text: 'Welcome to flight school, Kestrel. {move} to fly. Head for the blue marker.' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Move' }, { t: 'near', x: A[0], y: A[1], r: 130 }] }, do: [
      { t: 'stage', name: 'Turn' }, { t: 'nav', x: B[0], y: B[1], r: 130, label: 'Marker 2' },
      { t: 'hint', ctl: 'aim' }, { t: 'say', who: COACH, text: 'Good. The next marker is behind you. {aim} to bring the nose round.' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Turn' }, { t: 'near', x: B[0], y: B[1], r: 130 }] }, do: [
      { t: 'stage', name: 'Boost' }, { t: 'nav', x: C[0], y: C[1], r: 160, label: 'Marker 3' },
      { t: 'hint', ctl: 'boost' }, { t: 'say', who: COACH, text: 'A long leg now. Hold {boost} to burn most of the way.' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Boost' }, { t: 'near', x: C[0], y: C[1], r: 160 }] }, do: [
      { t: 'stage', name: 'Dodge' }, { t: 'nav' }, { t: 'objective', id: 'course', state: 'done' },
      { t: 'hint', ctl: 'dodge', n: 2, act: 'dodge' }, { t: 'say', who: COACH, text: '{dodge} throws you sideways out of trouble. It costs a little boost fuel. Dodge twice.' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Dodge' }, { t: 'did', what: 'dodge', n: 2 }] }, do: [
      { t: 'stage', name: 'Brake' }, { t: 'nav', x: D[0], y: D[1], r: 170, label: 'Marker 4' }, { t: 'objective', id: 'dodge', state: 'done' },
      { t: 'hint', ctl: 'brake' }, { t: 'say', who: COACH, text: 'Your ship keeps its momentum. {brake} and the retro thrusters brake you. Fly to the marker and come to a stop inside it.' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Brake' }, { t: 'near', x: D[0], y: D[1], r: 170 }, { t: 'slow', below: 40 }] }, do: [
      { t: 'stage', name: 'Land' }, { t: 'objective', id: 'newton', state: 'done' }, { t: 'nav', x: BAY_AT[0], y: BAY_AT[1], r: 120, label: 'Halcyon runway' },
      { t: 'say', who: COACH, text: 'Last one: land on the Halcyon. Line up behind her stern, follow the lights onto the runway and slow right down on the deck. That is where you repair and rearm in a fight.' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Land' }, { t: 'did', what: 'bay' }] }, do: [
      { t: 'objective', id: 'dock', state: 'done' }, { t: 'nav' },
      { t: 'say', who: COACH, text: 'Clean landing. That is flight school done, Kestrel.' },
      { t: 'win', text: 'Flight school complete. Next: live fire.' }] },
  ],
  losePlayerText: 'Training aborted: you were shot down.',
  losePlayerSay: DOWN,
};

// ---------------------------------------------------------------- 2. Live fire
const drone = (n: number, x: number, y: number): SpawnSpec => ({ kind: 'raider', team: 1, name: `Drone ${n}`, x, y, a: Math.PI, ai: false, group: 'drones' });

export const LIVE_FIRE: MissionDef = {
  id: 'tut-guns',
  title: 'Training 2: Live fire',
  menu: { group: 'Training', blurb: 'Guns, missiles, flares and your wingmen' },
  training: true,
  briefing: [
    'Target drones first, then two pilots from the aggressor squadron who shoot back with training rounds.',
    'Training rounds still hurt: take enough of them and you will have to fly it again.',
  ],
  objectives: [
    { id: 'drones', text: 'Shoot down 3 drones', kind: 'primary' },
    { id: 'missile', text: 'Kill the heavy drone with a missile', kind: 'primary' },
    { id: 'dogfight', text: 'Win the dogfight', kind: 'primary' },
  ],
  groups: {
    start: [kestrel(-2900, 2450, 0), drone(1, -2150, 2250), drone(2, -2050, 2480), drone(3, -2200, 2700)],
    heavy: [{ kind: 'bomber', team: 1, name: 'Heavy drone', x: -1000, y: 1750, a: Math.PI, ai: false, group: 'heavy' }],
    live: [
      { kind: 'raider', team: 1, name: 'Aggressor 1', x: 300, y: 900, a: 2.6, group: 'live' },
      { kind: 'raider', team: 1, name: 'Aggressor 2', x: 450, y: 1150, a: 2.6, group: 'live' },
    ],
    wing: wing(-1500, 2200, -0.5),
  },
  triggers: [
    { when: { t: 'time', at: 0 }, do: [{ t: 'stage', name: 'Guns' },
      { t: 'hint', ctl: 'fire' }, { t: 'say', who: COACH, text: 'Three drones ahead. Bolts take time to arrive, so aim at the small circle ahead of a moving target. {fire} to shoot.' }] },
    { when: { t: 'groupGone', group: 'drones' }, do: [
      { t: 'objective', id: 'drones', state: 'done' }, { t: 'spawn', group: 'heavy' }, { t: 'stage', name: 'Missile' },
      { t: 'hint', ctl: 'missile' }, { t: 'say', who: COACH, text: 'Heavy drone, further out and tougher. Missiles: keep it ahead of you until you see Locked, then {missile}.' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Missile' }, { t: 'dead', name: 'Heavy drone' }] }, do: [
      { t: 'objective', id: 'missile', state: 'done' }, { t: 'spawn', group: 'live' }, { t: 'spawn', group: 'wing' }, { t: 'stage', name: 'Dogfight' },
      { t: 'hint', ctl: 'strafe' }, { t: 'say', who: COACH, text: 'These two shoot back. Keep your guns on them while you slide out of their fire: {strafe}. Lark and Vane are with you: {attack} sends them after your target. If a missile comes at you, {flare}.' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Dogfight' }, { t: 'groupGone', group: 'live' }] }, do: [
      { t: 'objective', id: 'dogfight', state: 'done' },
      { t: 'say', who: COACH, text: 'Both down. Good shooting. That is live fire done.' },
      { t: 'win', text: 'Live fire complete. Next: taking apart a capital ship.' }] },
  ],
  losePlayerText: 'Training aborted: you were shot down.',
  losePlayerSay: DOWN,
};

// ---------------------------------------------------------------- 3. Capital ships
const HULK = 'Old Ember';

export const CAPITAL_DRILL: MissionDef = {
  id: 'tut-capital',
  title: 'Training 3: Capital ships',
  menu: { group: 'Training', blurb: 'Targeting parts, dodging the beam, wing orders' },
  training: true,
  briefing: [
    'The Old Ember is a retired Pyre-class destroyer the Reach left behind. Her guns still work. You will take her apart one system at a time.',
    "She can shoot you down, so watch your hull. The Halcyon's runway is behind you if you need repairs.",
  ],
  objectives: [
    { id: 'shieldgen', text: 'Destroy the shield generator', kind: 'primary' },
    { id: 'turrets', text: 'Destroy her turrets', kind: 'primary' },
    { id: 'beam', text: 'Destroy the beam cannon', kind: 'primary' },
    { id: 'engine', text: 'Destroy her engines', kind: 'primary' },
    { id: 'kill', text: 'Destroy the Old Ember', kind: 'primary' },
  ],
  groups: {
    start: [
      { kind: 'carrier', team: 0, name: 'Halcyon', x: -4700, y: 3000, a: -0.3 },
      kestrel(-3000, 2250, -0.4), ...wing(-3000, 2250, -0.4).map((x) => ({ ...x, mode: 'form' as const })),
      { kind: 'destroyer', team: 1, name: HULK, x: -800, y: 1000, a: 2.6, ai: false },
    ],
  },
  triggers: [
    { when: { t: 'time', at: 0 }, do: [{ t: 'stage', name: 'Shield generator' },
      { t: 'hint', ctl: 'target' }, { t: 'say', who: COACH, text: "Capital ships are taken apart, not shot down. {target} cycles through her parts. Start with the shield generator in the middle: while it stands, her shields keep coming back and stop most of what you throw. Lark and Vane hold formation until you give them orders." }] },
    { when: { t: 'did', what: 'beamWarn' }, do: [
      { t: 'hint', ctl: 'dodge', secs: 6 }, { t: 'say', who: COACH, text: 'Red line! That is her beam charging. Get off the line before it fires: {dodge}.' }] },
    { when: { t: 'subDown', ship: HULK, kind: 'shieldgen' }, do: [
      { t: 'objective', id: 'shieldgen', state: 'done' }, { t: 'stage', name: 'Turrets' },
      { t: 'hint', ctl: 'turrets' }, { t: 'say', who: COACH, text: 'Generator down. Now her turrets. Send your wing in with {turrets}.' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Turrets' }, { t: 'subDown', ship: HULK, kind: 'turret' }] }, do: [
      { t: 'objective', id: 'turrets', state: 'done' }, { t: 'stage', name: 'Beam' },
      { t: 'say', who: COACH, text: 'Her guns are quiet. Now the beam cannon at her bow.' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Beam' }, { t: 'subDown', ship: HULK, kind: 'beam' }] }, do: [
      { t: 'objective', id: 'beam', state: 'done' }, { t: 'stage', name: 'Engines' },
      { t: 'say', who: COACH, text: 'Last, her engines at the stern. No engines, no escape.' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Engines' }, { t: 'subDown', ship: HULK, kind: 'engine' }] }, do: [
      { t: 'objective', id: 'engine', state: 'done' }, { t: 'stage', name: 'Finish' },
      { t: 'say', who: COACH, text: 'She is toothless and dead in the water. Now finish her: everything you have on the hull. {attack} brings your wing in.' }] },
    // her wreck ends it whenever it happens (sink the hull early and the part objectives just stay open)
    { when: { t: 'dead', name: HULK }, do: [
      { t: 'objective', id: 'kill', state: 'done' },
      { t: 'say', who: COACH, text: 'And there she goes. You took a destroyer apart, Kestrel. Training complete.' },
      { t: 'win', text: 'The Old Ember is scrap. You are cleared for the Ore Lane.' }] },
  ],
  losePlayerText: 'Training aborted: you were shot down.',
  losePlayerSay: DOWN,
};
