// Mission 1: escort three ore haulers past an Ashen Reach destroyer to the jump gate.
import type { MissionDef, SpawnSpec } from '../mission';

const CONTROL = 'Halcyon Control';
const GATE: [number, number] = [3700, -900];
const ROUTE: [number, number][] = [[-900, 1250], [900, 800], [2600, -250], GATE];
const DESTROYER = 'Cinderfall';

const raider = (n: number, x: number, y: number, a: number): SpawnSpec => ({ kind: 'raider', team: 1, name: `Raider ${n}`, x, y, a });
const bomber = (n: number, x: number, y: number, a: number): SpawnSpec => ({ kind: 'bomber', team: 1, name: `Bomber ${n}`, x, y, a });
const interceptor = (n: number, x: number, y: number, a: number): SpawnSpec => ({ kind: 'interceptor', team: 1, name: `Interceptor ${n}`, x, y, a });
const ACE = 'Vesk';

export const ORE_LANE: MissionDef = {
  id: 'ore-lane',
  title: 'Ore Lane',
  menu: { group: 'Missions', blurb: 'Escort a convoy past an enemy destroyer' },
  briefing: [
    'Three ore haulers are running the lane from the Thessaly mines to the jump gate. An Ashen Reach destroyer, the Cinderfall, has parked across their path.',
    'Your wing flies escort. The carrier Halcyon follows the convoy but keeps out of the destroyer\'s reach: come in over her stern onto the runway and slow down on the deck to repair and rearm.',
    "Cinderfall's beam cannon can cut a hauler in half. When you see its red warning line, the beam fires a few seconds later. Knock the cannon out, or keep the haulers moving through.",
  ],
  objectives: [
    { id: 'convoy', text: 'Get at least 2 of 3 ore haulers to the jump gate', kind: 'primary' },
    { id: 'beam', text: "Knock out Cinderfall's beam cannon", kind: 'secondary' },
    { id: 'kill', text: 'Destroy the Cinderfall', kind: 'bonus' },
  ],
  groups: {
    start: [
      { kind: 'carrier', team: 0, name: 'Halcyon', x: -3850, y: 2650, a: -0.45, trail: 'convoy', trailDist: 2600 },
      { kind: 'fighter', team: 0, name: 'Kestrel', x: -2150, y: 1350, a: -0.3, player: true },
      { kind: 'wing', team: 0, name: 'Lark', x: -2230, y: 1270, a: -0.3, slot: -1 },
      { kind: 'wing', team: 0, name: 'Vane', x: -2210, y: 1440, a: -0.3, slot: 1 },
      { kind: 'freighter', team: 0, name: 'Hauler Tamsin', x: -2350, y: 1600, a: -0.3, group: 'convoy', route: ROUTE, speed: 70 },
      { kind: 'freighter', team: 0, name: 'Hauler Brack', x: -2720, y: 1810, a: -0.3, group: 'convoy', route: ROUTE, speed: 70 },
      { kind: 'freighter', team: 0, name: 'Hauler Oriel', x: -3090, y: 2020, a: -0.3, group: 'convoy', route: ROUTE, speed: 70 },
      { kind: 'destroyer', team: 1, name: DESTROYER, x: 1950, y: -800, a: 2.6 },
    ],
    first: [raider(1, 1300, -250, 2.6), raider(2, 1350, -100, 2.6), interceptor(1, 1200, -400, 2.6)],
    strike: [bomber(1, 200, -1500, 1.6), bomber(2, 350, -1550, 1.6), raider(4, 250, -1400, 1.6)],
    lance: [{ kind: 'gunship', team: 1, name: 'Lancer', x: 2400, y: -1900, a: 2.4 }],
    late: [raider(6, 3000, 200, 3.0), interceptor(2, 3150, 300, 3.0), { kind: 'interceptor', team: 1, name: ACE, x: 3100, y: 50, a: 3.0, ace: true }],
  },
  triggers: [
    { when: { t: 'time', at: 0 }, do: [{ t: 'say', who: CONTROL, text: 'Convoy is moving. Kestrel, stay close to the haulers. Cinderfall is ahead, past Thessaly.' }] },
    { when: { t: 'time', at: 25 }, do: [{ t: 'spawn', group: 'first' }, { t: 'say', who: CONTROL, text: 'Cinderfall is launching fighters. Three raiders, coming at the convoy.' }] },
    { when: { t: 'time', at: 55 }, do: [{ t: 'spawn', group: 'strike' }, { t: 'say', who: CONTROL, text: 'Bombers from the north, going for the haulers. Lock them up.' }] },
    { when: { t: 'time', at: 75 }, do: [{ t: 'spawn', group: 'lance' }, { t: 'say', who: CONTROL, text: 'Gunship to the north-east. It hangs back and throws missiles. Flares ready, then close in on it.' }] },
    { when: { t: 'time', at: 95 }, do: [{ t: 'spawn', group: 'late' }, { t: 'say', who: CONTROL, text: 'More fighters at the gate, and one of them is Vesk. Their ace. Watch yourself.' },
      { t: 'say', who: ACE, text: 'Halcyon\'s little escort. Let us see how you fly, Kestrel.', delay: 4 }] },
    { when: { t: 'subDown', ship: DESTROYER, kind: 'beam' }, do: [{ t: 'objective', id: 'beam', state: 'done' }, { t: 'say', who: CONTROL, text: "Cinderfall's beam is down. The haulers can breathe." }] },
    { when: { t: 'subDown', ship: DESTROYER, kind: 'engine' }, do: [{ t: 'say', who: 'Lark', text: 'Her engines are gone! Cinderfall is dead in space!' }] },
    { when: { t: 'subDown', ship: DESTROYER, kind: 'shieldgen' }, do: [{ t: 'say', who: 'Vane', text: "Shield generator's down! Hit her now, with everything!" }] },
    { when: { t: 'dead', name: DESTROYER }, do: [{ t: 'objective', id: 'kill', state: 'done' }, { t: 'objective', id: 'beam', state: 'done' }, { t: 'say', who: CONTROL, text: 'Cinderfall is breaking up. Outstanding, Kestrel.' }] },
    { when: { t: 'lost', group: 'convoy', atLeast: 1 }, do: [{ t: 'say', who: CONTROL, text: 'We lost a hauler. Two more to protect, Kestrel. We cannot lose another.' }] },
    { when: { t: 'arrived', group: 'convoy', atLeast: 1 }, do: [{ t: 'say', who: CONTROL, text: 'First hauler is through the gate.' }] },
    { when: { t: 'lost', group: 'convoy', atLeast: 2 }, do: [{ t: 'objective', id: 'convoy', state: 'failed' }, { t: 'lose', text: 'Two haulers destroyed. The ore run has failed.' }] },
    { when: { t: 'all', of: [{ t: 'groupGone', group: 'convoy' }, { t: 'arrived', group: 'convoy', atLeast: 2 }] }, do: [{ t: 'objective', id: 'convoy', state: 'done' }, { t: 'win', text: 'The convoy made the jump. The mines stay open.' }] },
  ],
  losePlayerText: 'Kestrel is down. Without escort, the convoy turned back.',
};

