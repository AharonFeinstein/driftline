// Training missions. Short, one skill per step, and your wingmen can't be destroyed (minHull); you can. Each step is a
// `stage`, so the debrief can show how long each took: that's what we tune the controls against.
// Control names in braces ({dodge}, {fire}...) are filled in for the player's device (src/ui/prompts.ts).
import { BAY as BAY_SPEC, SHIPS } from '../../sim/tuning';
import { CONTROL, named } from '../chatter';
import type { ChatLine, Cond, MissionDef, SpawnSpec } from '../mission';

const COACH = 'Instructor Venn';
/** shot down in training: the coach calls it, then the debrief offers another go */
const DOWN = { who: COACH, text: "Kestrel, you're down. That one would have killed you out there. Shake it off and fly it again." };
// training: your wingmen can't be shot down (the lessons need them); you can die (owner, 2026-12-16)
const TOUGH = 25;

const kestrel = (x: number, y: number, a: number): SpawnSpec => ({ kind: 'fighter', team: 0, name: 'Kestrel', x, y, a, player: true });
/** a line of radio talk (Action `chat`): `secs` is its recording plus 0.8 s for the radio's squelch and beep and a breath (tests/voice.test.ts checks it) */
const line = (who: string, secs: number, text: string): ChatLine => ({ who, text, secs });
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

const total = (ls: ChatLine[]): number => ls.reduce((t, l) => t + l.secs, 0);
const LAUNCH = [
  line(COACH, 4.8, 'Good morning, Kestrel. I hear you asked for a battle carrier.'),
  line('Kestrel', 3.3, 'I asked for the Resolute. Three times.'),
  line('Lark', 5.5, "Everybody asks for the Resolute! I'm Lark, on your left. That's Vane, on your right."),
  line('Vane', 4.3, "And you got the Halcyon. She's older than all of us put together."),
];
const PAINT = [line('Vane', 3.4, "Roll toward me again and I'm sending you the bill for the paint.")];
const ORE_LANE = [
  line('Lark', 4.9, "Nice stop! That's the ore lane out there. Quietest run in the Republic!"),
  line('Kestrel', 4.5, 'My family flies those haulers. I joined up to see anywhere else.'),
  line('Vane', 3.6, "I've seen anywhere else. You'll miss the quiet."),
  line(COACH, 4.3, "Quiet never lasts, Kestrel. That's why you're here."),
];
const ALARM = [
  line('Vane', 2.7, 'Not bad at all, for a hauler kid.'),
  line(CONTROL, 7.3, 'All pilots, the Reach destroyer Cinderfall has crossed the border. She is heading for the ore lane.'),
  line('Lark', 3.7, 'So much for the quietest run in the Republic!'),
  line('Kestrel', 3.8, 'My family is out on that lane. How soon can I fly?'),
  line(COACH, 3.9, 'As soon as you can shoot. Live fire is next.'),
];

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
      kestrel(-3350, 2600, 0), ...wing(-3350, 2600, 0).map((x) => ({ ...x, mode: 'form' as const })),
    ],
  },
  // the coach teaches; Lark, Vane and Kestrel talk in between (docs/STORY-PLAN.md), never over an instruction
  triggers: [
    { when: { t: 'time', at: 0 }, do: [{ t: 'stage', name: 'Move' }, { t: 'nav', x: A[0], y: A[1], r: 130, label: 'Marker 1' },
      { t: 'hint', ctl: 'move' }, { t: 'chat', lines: LAUNCH }] },
    // (already at the marker by then: no need to say it)
    { when: { t: 'all', of: [{ t: 'flag', name: 'Move', secs: total(LAUNCH) }, { t: 'not', of: { t: 'flag', name: 'Turn' } }] }, do: [
      { t: 'say', who: COACH, text: 'Welcome to flight school, Kestrel. {move} to fly. Head for the blue marker.' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Move' }, { t: 'near', x: A[0], y: A[1], r: 130 }] }, do: [
      { t: 'stage', name: 'Turn', carry: 5.8 }, { t: 'nav', x: B[0], y: B[1], r: 130, label: 'Marker 2' },
      { t: 'hint', ctl: 'aim' }, { t: 'say', who: COACH, text: 'Good. The next marker is behind you. {aim} to bring the nose round.' },
      { t: 'chat', after: 5.8, lines: [line('Lark', 6, "The Halcyon's not so bad! The coffee is terrible, but the gravity works. Mostly!")] }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Turn' }, { t: 'near', x: B[0], y: B[1], r: 130 }] }, do: [
      { t: 'stage', name: 'Boost' }, { t: 'nav', x: C[0], y: C[1], r: 160, label: 'Marker 3' },
      { t: 'hint', ctl: 'boost' }, { t: 'say', who: COACH, text: 'A long leg now. Hold {boost} to burn most of the way.' },
      { t: 'chat', after: 4.7, lines: [line('Lark', 4.1, 'Race you there, Kestrel! Loser cleans the launch deck!'), line('Vane', 3.3, 'Nobody has ever cleaned that launch deck.')] }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Boost' }, { t: 'near', x: C[0], y: C[1], r: 160 }] }, do: [
      { t: 'stage', name: 'Dodge' }, { t: 'nav' }, { t: 'objective', id: 'course', state: 'done' },
      { t: 'hint', ctl: 'dodge', n: 2, act: 'dodge' }, { t: 'say', who: COACH, text: '{dodge} throws you sideways out of trouble. It costs a little boost fuel. Dodge twice.' }] },
    // Vane's answer comes at once if the coach has finished, else after the next instruction
    { when: { t: 'all', of: [{ t: 'flag', name: 'Dodge', secs: 6.5 }, { t: 'did', what: 'dodge', n: 2 }, { t: 'not', of: { t: 'flag', name: 'Brake' } }] }, do: [
      { t: 'flag', name: 'paint' }, { t: 'chat', lines: PAINT }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Dodge' }, { t: 'did', what: 'dodge', n: 2 }] }, do: [
      { t: 'stage', name: 'Brake' }, { t: 'nav', x: D[0], y: D[1], r: 170, label: 'Marker 4' }, { t: 'objective', id: 'dodge', state: 'done' },
      { t: 'hint', ctl: 'brake' }, { t: 'say', who: COACH, text: 'Your ship keeps its momentum. {brake} and the retro thrusters brake you. Fly to the marker and come to a stop inside it.' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Brake' }, { t: 'not', of: { t: 'flag', name: 'paint' } }] }, do: [{ t: 'chat', after: 12.6, lines: PAINT }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Brake' }, { t: 'near', x: D[0], y: D[1], r: 170 }, { t: 'slow', below: 40 }] }, do: [
      { t: 'stage', name: 'Land' }, { t: 'objective', id: 'newton', state: 'done' }, { t: 'nav', x: BAY_AT[0], y: BAY_AT[1], r: 120, label: 'Halcyon runway' },
      { t: 'chat', lines: ORE_LANE }] },
    // the landing instruction: when they've finished talking, or when the pilot is well on the way
    { when: { t: 'all', of: [{ t: 'flag', name: 'Land' }, { t: 'any', of: [{ t: 'flag', name: 'Land', secs: total(ORE_LANE) }, { t: 'near', x: BAY_AT[0], y: BAY_AT[1], r: 1700 }] }] }, do: [
      { t: 'hush', carry: 8.5 }, { t: 'say', who: COACH, text: 'Last one: land on the Halcyon. Fly over her runway and come to a stop on it. That is where you repair and rearm in a fight.' }] },
    // won at once; the end card waits for the talk (main.ts), and the fire button skips it
    { when: { t: 'all', of: [{ t: 'flag', name: 'Land' }, { t: 'did', what: 'bay' }] }, do: [
      { t: 'hush' }, { t: 'objective', id: 'dock', state: 'done' }, { t: 'nav' },
      { t: 'say', who: COACH, text: 'Clean landing. That is flight school done, Kestrel.' },
      { t: 'chat', after: 9, lines: ALARM },
      { t: 'win', text: 'Flight school complete. Next: live fire.' }] },
  ],
  losePlayerText: 'Training aborted: you were shot down.',
  losePlayerSay: DOWN,
};

// ---------------------------------------------------------------- 2. Live fire
const drone = (n: number, x: number, y: number): SpawnSpec => ({ kind: 'raider', team: 1, name: `Drone ${n}`, x, y, a: Math.PI, ai: false, group: 'drones' });
/** back toward the Halcyon: Lark and Vane come from there and meet you here; then the aggressors, from the other side */
const MEET: [number, number] = [-5800, 2300];

const HURRY = [
  line(COACH, 4.5, 'You wanted to fly, Kestrel. Now show me you can shoot.'),
  line('Kestrel', 5.7, 'How long until that destroyer reaches the ore lane? My family is out there.'),
  line(COACH, 4, 'Long enough to teach you this once. Not twice.'),
];
const ONE_DOWN = [
  line('Lark', 5.2, "That's one! We're watching from the launch deck. Vane's pretending not to care!"),
  line('Vane', 2, "I'm not pretending."),
];
const LOCK = [line('Vane', 3.6, "Give it time to lock. I've flown with people who didn't.")];
const FAMILY = [
  line('Vane', 2.5, "Which hauler is your family's?"),
  line('Kestrel', 4.3, "The Oriel. My mother's ship. She has never missed a run."),
  line('Lark', 3.6, "Then she won't miss this one! We'll be right there with you!"),
  line('Vane', 5.6, "I flew escort on the border once. We lost the convoy. I'm not losing another."),
];
const BLOCKED = [
  line('Lark', 3.6, 'Did you see that, Vane? I said Kestrel could shoot!'),
  line('Vane', 2.3, 'You said it after the fight.'),
  line(CONTROL, 8.3, 'All pilots, the destroyer Cinderfall has parked across the ore lane. Her beam cannon can cut a hauler in half.'),
  line('Lark', 3.3, 'And there are three haulers due through there!'),
  line('Kestrel', 4.8, 'The Oriel is one of them. Can fighters even stop a ship that size?'),
  line(COACH, 7.4, "Yes, if you take her apart, piece by piece. We have an old destroyer out here to practise on. That's next."),
];
/** the aggressors' training rounds: share of the damage real ones do */
const ROUNDS = 0.45;
const FIRST_DRONE: Cond = { t: 'any', of: [1, 2, 3].map((n) => ({ t: 'dead', name: `Drone ${n}` })) };
/** how long the coach's instructions take to say, on the slowest device (s) */
const SAY = { guns: 8.5, missile: 8.5, meet: 5, won: 4.5 };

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
    { id: 'meet', text: 'Meet Lark and Vane at the marker', kind: 'primary' },
    { id: 'dogfight', text: 'Win the dogfight', kind: 'primary' },
  ],
  groups: {
    start: [kestrel(-2900, 2450, 0), drone(1, -2150, 2250), drone(2, -2050, 2480), drone(3, -2200, 2700)],
    heavy: [{ kind: 'bomber', team: 1, name: 'Heavy drone', x: -1000, y: 1750, a: Math.PI, ai: false, group: 'heavy' }],
    // one at a time: the second starts far enough out to arrive ~13 s after the first. Two at once, with the wing holding back,
    // shot down even a good pilot (HISTORY "Live fire story")
    live: [
      { kind: 'raider', team: 1, name: 'Aggressor 1', x: -3700, y: 1000, a: 2.58, group: 'live', soft: ROUNDS },
      { kind: 'raider', team: 1, name: 'Aggressor 2', x: -900, y: -600, a: 2.61, group: 'live', soft: ROUNDS },
    ],
    // flying in from the Halcyon, past the meeting point
    // they hold formation: this fight is yours (owner: "the wingmen should mainly stay back and let you do it")
    wing: wing(MEET[0] - 2500, MEET[1], 0).map((x) => ({ ...x, mode: 'form' as const, rest: 'form' as const })),
  },
  // the lessons ({gunLesson}...) are worded for the device in hand: ui/prompts.ts
  triggers: [
    { when: { t: 'time', at: 0 }, do: [{ t: 'stage', name: 'Guns' }, { t: 'hint', ctl: 'fire' }, { t: 'chat', lines: HURRY }] },
    // (one shot down already: no need to say how)
    { when: { t: 'all', of: [{ t: 'flag', name: 'Guns', secs: total(HURRY) }, { t: 'not', of: FIRST_DRONE }] }, do: [
      { t: 'flag', name: 'taught' }, { t: 'say', who: COACH, text: 'Three drones ahead. {gunLesson}' }] },
    { when: { t: 'all', of: [FIRST_DRONE, { t: 'any', of: [{ t: 'flag', name: 'taught', secs: SAY.guns }, { t: 'not', of: { t: 'flag', name: 'taught' } }] }] }, do: [
      { t: 'chat', lines: ONE_DOWN }] },
    { when: { t: 'groupGone', group: 'drones' }, do: [
      { t: 'objective', id: 'drones', state: 'done' }, { t: 'spawn', group: 'heavy' }, { t: 'stage', name: 'Missile' },
      { t: 'hint', ctl: 'missile' }, { t: 'say', who: COACH, text: 'Heavy drone, further out and tougher. {missileLesson}' },
      { t: 'chat', after: SAY.missile, lines: LOCK }] },
    // a breather: fly back to meet the wing, and talk
    { when: { t: 'all', of: [{ t: 'flag', name: 'Missile' }, { t: 'dead', name: 'Heavy drone' }] }, do: [
      { t: 'objective', id: 'missile', state: 'done' }, { t: 'spawn', group: 'wing' }, { t: 'stage', name: 'Form up' },
      { t: 'nav', x: MEET[0], y: MEET[1], r: 250, label: 'Lark and Vane' },
      { t: 'say', who: COACH, text: 'Good kill. Lark and Vane are launching. Join them at the marker.' },
      { t: 'chat', after: SAY.meet, lines: FAMILY }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'Form up' }, { t: 'near', x: MEET[0], y: MEET[1], r: 250 }] }, do: [{ t: 'flag', name: 'met' }] },
    // the aggressors come in on Vane's last line (they need a few seconds to get here), the lesson after it: whose ship the
    // Oriel is matters later, so that much is always heard
    { when: { t: 'all', of: [{ t: 'flag', name: 'met' }, { t: 'flag', name: 'Form up', secs: SAY.meet + total(FAMILY.slice(0, -1)) }] }, do: [
      { t: 'objective', id: 'meet', state: 'done' }, { t: 'spawn', group: 'live' }, { t: 'flag', name: 'inbound' }, { t: 'nav' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'inbound' }, { t: 'flag', name: 'Form up', secs: SAY.meet + total(FAMILY) }] }, do: [
      { t: 'stage', name: 'Dogfight' },
      { t: 'hint', ctl: 'strafe' }, { t: 'say', who: COACH, text: 'These two shoot back. {fightLesson}' }] },
    // badly hurt: they come in after all (a line that's already recorded: chatter.ts)
    { when: { t: 'all', of: [{ t: 'flag', name: 'inbound' }, { t: 'hullBelow', name: 'Kestrel', frac: 0.5 }] }, do: [
      { t: 'wing', mode: 'auto' }, { t: 'say', who: 'Lark', text: named("We've got your back, {you}!", 'Kestrel') }] },
    // won at once; the end card waits for the talk (main.ts), and the fire button skips it
    { when: { t: 'all', of: [{ t: 'flag', name: 'Dogfight' }, { t: 'groupGone', group: 'live' }] }, do: [
      { t: 'hush' }, { t: 'objective', id: 'dogfight', state: 'done' },
      { t: 'say', who: COACH, text: 'Both down. Good shooting. That is live fire done.' },
      { t: 'chat', after: SAY.won, lines: BLOCKED },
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
