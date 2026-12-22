// Campaign 2: a survey ship crippled in Thessaly's ring field. Hold off the Reach while her engines restart,
// then bring her home through the rocks. Asteroids stop bolts: use them as cover.
import type { MissionDef, SpawnSpec } from '../mission';

const CONTROL = 'Halcyon Control';
const WREN = 'Wren';
const WREN_AT: [number, number] = [4200, 1100];
const HOME: [number, number][] = [[3400, 1450], [2500, 1850], [1400, 2300], [200, 2700], [-700, 2950]];
const raider = (n: number, x: number, y: number, a: number): SpawnSpec => ({ kind: 'raider', team: 1, name: `Raider ${n}`, x, y, a });
const interceptor = (n: number, x: number, y: number, a: number): SpawnSpec => ({ kind: 'interceptor', team: 1, name: `Interceptor ${n}`, x, y, a });
const bomber = (n: number, x: number, y: number, a: number): SpawnSpec => ({ kind: 'bomber', team: 1, name: `Bomber ${n}`, x, y, a });
const found = (secs: number) => ({ t: 'flag' as const, name: 'found', secs });

export const LIFELINE: MissionDef = {
  id: 'lifeline',
  title: 'Lifeline',
  menu: { group: 'Missions', blurb: 'Rescue a crippled survey ship in the ring field' },
  briefing: [
    "The survey ship Wren went quiet inside Thessaly's ring field six hours ago. Her last message: engines down, Reach fighters close.",
    'Find her, hold off whatever comes while her crew gets the engines lit, then bring her back to the Halcyon.',
    'The rocks stop bolts as well as ships. Use them for cover, and mind your speed: hitting one hurts.',
  ],
  objectives: [
    { id: 'hold', text: "Protect the Wren while her engines restart", kind: 'primary' },
    { id: 'wren', text: 'Bring the Wren home to the Halcyon', kind: 'primary' },
    { id: 'harrow', text: 'Destroy the gunship Harrow', kind: 'secondary' },
    { id: 'unscathed', text: "Keep the Wren's hull above half", kind: 'bonus' },
  ],
  rocks: [{ x: 4000, y: 1100, r: 2300, n: 60, min: 40, max: 170, clear: [[...WREN_AT, 450], ...HOME.map(([x, y]): [number, number, number] => [x, y, 300]), [2300, 2300, 300]] }],
  groups: {
    start: [
      { kind: 'carrier', team: 0, name: 'Halcyon', x: -2100, y: 3400, a: -0.4 },
      { kind: 'fighter', team: 0, name: 'Kestrel', x: 2300, y: 2300, a: -0.4, player: true },
      { kind: 'wing', team: 0, name: 'Lark', x: 2220, y: 2230, a: -0.4, slot: -1 },
      { kind: 'wing', team: 0, name: 'Vane', x: 2240, y: 2400, a: -0.4, slot: 1 },
      { kind: 'freighter', team: 0, name: WREN, x: WREN_AT[0], y: WREN_AT[1], a: Math.PI, group: 'wren', hullMult: 2 },
    ],
    w1: [raider(1, 6400, 300, Math.PI), raider(2, 6500, 500, Math.PI), interceptor(3, 6300, 100, Math.PI)],
    w2: [interceptor(1, 5600, -1300, 2.3), interceptor(2, 5800, -1200, 2.3), raider(4, 5700, -1450, 2.3)],
    w3: [bomber(1, 6600, 1900, Math.PI), bomber(2, 6700, 2100, Math.PI), raider(5, 6500, 2000, Math.PI)],
    ambush: [{ kind: 'gunship', team: 1, name: 'Harrow', x: 1500, y: 500, a: 1.2 }, raider(6, 1400, 650, 1.2), raider(7, 1650, 450, 1.2)],
  },
  triggers: [
    { when: { t: 'time', at: 0 }, do: [{ t: 'nav', x: WREN_AT[0], y: WREN_AT[1], r: 500, label: 'Wren' },
      { t: 'say', who: CONTROL, text: "Wren's beacon is deep in the field, Kestrel. Rocks stop bolts as well as ships: use them. Find her and keep her alive." }] },
    { when: { t: 'any', of: [{ t: 'nearShip', name: WREN, r: 1100 }, { t: 'time', at: 45 }] }, do: [{ t: 'flag', name: 'found' }, { t: 'nav' },
      { t: 'say', who: WREN, text: 'Halcyon fighters! Thank the gates. Our engines are cooked. Give us ninety seconds to get them lit.' }] },
    { when: found(6), do: [{ t: 'spawn', group: 'w1' }, { t: 'say', who: CONTROL, text: 'Raiders, coming in from the far side of the field.' }] },
    { when: found(35), do: [{ t: 'spawn', group: 'w2' }, { t: 'say', who: WREN, text: 'They followed us in. Same ships that jumped us at the survey site.' }] },
    { when: found(60), do: [{ t: 'spawn', group: 'w3' }, { t: 'say', who: CONTROL, text: 'Bombers, and they want the Wren. Stop them.' }] },
    { when: found(90), do: [{ t: 'objective', id: 'hold', state: 'done' }, { t: 'route', name: WREN, route: HOME, speed: 85 }, { t: 'nav', x: HOME[4][0], y: HOME[4][1], r: 400, label: 'Halcyon' },
      { t: 'say', who: WREN, text: 'Engines are lit! Heading for the Halcyon. Stay with us, Kestrel.' }] },
    { when: found(100), do: [{ t: 'spawn', group: 'ambush' }, { t: 'say', who: CONTROL, text: 'Gunship Harrow, coming round the field to cut you off.' }] },
    { when: found(125), do: [{ t: 'say', who: WREN, text: 'Halcyon, we found something in the ring. A driftstone crystal, bigger than any ship. It lit up when we scanned it, and then the Reach was on us.' },
      { t: 'say', who: CONTROL, text: 'Save it for the debrief, Wren. Just fly.', delay: 9 }] },
    { when: { t: 'dead', name: 'Harrow' }, do: [{ t: 'objective', id: 'harrow', state: 'done' }, { t: 'say', who: 'Lark', text: 'Harrow is scrap! Oh, nice shooting!' }] },
    { when: { t: 'hullBelow', name: WREN, frac: 0.5 }, do: [{ t: 'objective', id: 'unscathed', state: 'failed' }, { t: 'flag', name: 'scraped' },
      { t: 'say', who: WREN, text: "We're taking a beating out here! We can't take much more." }] },
    { when: { t: 'dead', name: WREN }, do: [{ t: 'objective', id: 'wren', state: 'failed' }, { t: 'lose', text: 'The Wren is gone, and her survey crew with her.' }] },
    { when: { t: 'all', of: [{ t: 'arrived', group: 'wren', atLeast: 1 }, { t: 'not', of: { t: 'flag', name: 'scraped' } }] }, do: [{ t: 'objective', id: 'unscathed', state: 'done' }] },
    { when: { t: 'arrived', group: 'wren', atLeast: 1 }, do: [{ t: 'objective', id: 'wren', state: 'done' }, { t: 'story', key: 'wren', value: 'saved' },
      { t: 'win', text: 'The Wren is aboard the Halcyon, and so is whatever her crew found in the ring.' }] },
  ],
  losePlayerText: 'Kestrel is down. Alone in the rocks, the Wren went silent again.',
};
