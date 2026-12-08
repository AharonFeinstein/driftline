// Campaign 3: strike the Reach listening post that watches Thessaly's deep ring. Pick the approach on the
// briefing card: quietly through the rocks (kill the sensor mast before it calls for help) or straight in.
import type { MissionDef, SpawnSpec } from '../mission';

const CONTROL = 'Halcyon Control';
const POST = 'Watchpost Sere';
const AT: [number, number] = [3000, -2400];
const raider = (n: number, x: number, y: number, a: number): SpawnSpec => ({ kind: 'raider', team: 1, name: `Raider ${n}`, x, y, a });
const interceptor = (n: number, x: number, y: number, a: number): SpawnSpec => ({ kind: 'interceptor', team: 1, name: `Interceptor ${n}`, x, y, a });
const alarm = { t: 'flag' as const, name: 'alarm' };
const quiet = { t: 'choice' as const, is: 'quiet' };
const loud = { t: 'choice' as const, is: 'loud' };
const mastDown = { t: 'subDown' as const, ship: POST, kind: 'mast' as const };

export const LISTENING_POST: MissionDef = {
  id: 'listening-post',
  title: 'Listening Post',
  menu: { group: 'Missions', blurb: 'Strike the Reach station watching the deep ring' },
  briefing: [
    "The Wren's crew say the Reach have a listening post, Watchpost Sere, pointed straight at the deep ring. Whatever they are hearing down there, they want it to themselves.",
    'Destroy the station. Its sensor mast is the turning dish: if it is still up when they see you, it calls for help.',
    'How you go in is up to you.',
  ],
  choice: {
    id: 'approach', title: 'Approach',
    options: [
      { id: 'quiet', label: 'Through the rings', blurb: 'You and Vane slip in behind the rocks. Kill the mast fast once they spot you.' },
      { id: 'loud', label: 'Straight in', blurb: 'Full wing, head on. They see you coming and will call for help.' },
    ],
  },
  objectives: [
    { id: 'station', text: 'Destroy Watchpost Sere', kind: 'primary' },
    { id: 'mast', text: 'Knock out the sensor mast before it calls for help', kind: 'secondary' },
  ],
  rocks: [{ x: 1500, y: -1200, r: 1500, n: 40, min: 40, max: 150, clear: [[...AT, 1000], [900, -700, 260]] }],
  groups: {
    start: [
      { kind: 'carrier', team: 0, name: 'Halcyon', x: -3800, y: 2400, a: -0.6 },
      { kind: 'station', team: 1, name: POST, x: AT[0], y: AT[1], a: 0, ai: true },
    ],
    start_quiet: [
      { kind: 'fighter', team: 0, name: 'Kestrel', x: 900, y: -700, a: -0.7, player: true },
      { kind: 'wing', team: 0, name: 'Vane', x: 820, y: -630, a: -0.7, slot: 1 },
    ],
    start_loud: [
      { kind: 'fighter', team: 0, name: 'Kestrel', x: -900, y: 300, a: -0.6, player: true },
      { kind: 'wing', team: 0, name: 'Lark', x: -980, y: 230, a: -0.6, slot: -1 },
      { kind: 'wing', team: 0, name: 'Vane', x: -960, y: 400, a: -0.6, slot: 1 },
      raider(1, 2300, -1700, 2.4), raider(2, 2450, -1600, 2.4), interceptor(1, 2200, -1850, 2.4), interceptor(2, 2600, -1750, 2.4),
    ],
    guard: [raider(3, 2500, -1900, 2.4), raider(4, 2650, -1800, 2.4)],
    help: [{ kind: 'gunship', team: 1, name: 'Bastion', x: 5200, y: -3600, a: 2.5 }, raider(5, 5000, -3400, 2.5), raider(6, 5300, -3300, 2.5), interceptor(3, 5100, -3700, 2.5)],
    vesk: [{ kind: 'interceptor', team: 1, name: 'Vesk', x: 5400, y: -3500, a: 2.5, ace: true }],
  },
  triggers: [
    { when: quiet, do: [{ t: 'nav', x: AT[0], y: AT[1], r: 480, label: POST },
      { t: 'say', who: CONTROL, text: 'Quiet as you can, Kestrel. The rocks hide you from their sensors. Get close, and kill the mast the moment they see you.' }] },
    { when: loud, do: [{ t: 'nav', x: AT[0], y: AT[1], r: 480, label: POST }, { t: 'flag', name: 'spotted' },
      { t: 'say', who: CONTROL, text: 'Straight down their throat. They have already seen you, so the uplink is warming up. Kill that mast, fast.' }] },
    { when: { t: 'all', of: [quiet, { t: 'any', of: [{ t: 'nearShip', name: POST, r: 1500 }, { t: 'time', at: 150 }] }] }, do: [{ t: 'flag', name: 'spotted' }, { t: 'spawn', group: 'guard' },
      { t: 'say', who: CONTROL, text: 'They have seen you. Their uplink is warming up: twenty seconds to kill that mast.' }] },
    { when: { t: 'all', of: [{ t: 'not', of: mastDown }, { t: 'any', of: [{ t: 'all', of: [quiet, { t: 'flag', name: 'spotted', secs: 20 }] }, { t: 'all', of: [loud, { t: 'flag', name: 'spotted', secs: 45 }] }] }] },
      do: [{ t: 'flag', name: 'alarm' }, { t: 'objective', id: 'mast', state: 'failed' }, { t: 'story', key: 'alarm', value: 'yes' },
        { t: 'say', who: CONTROL, text: 'Their signal is out. Reach ships will be on you in thirty seconds.' }] },
    { when: { t: 'all', of: [mastDown, { t: 'not', of: alarm }] }, do: [{ t: 'objective', id: 'mast', state: 'done' }, { t: 'story', key: 'alarm', value: 'no' },
      { t: 'say', who: CONTROL, text: 'Mast is down. They never got a word out.' }] },
    { when: { t: 'flag', name: 'alarm', secs: 30 }, do: [{ t: 'spawn', group: 'help' }, { t: 'say', who: CONTROL, text: 'Reach ships jumping in. A gunship and fighters.' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'alarm', secs: 34 }, { t: 'story', key: 'vesk', is: 'escaped' }] }, do: [{ t: 'spawn', group: 'vesk' },
      { t: 'say', who: 'Vesk', text: 'Kestrel. I told you this was not over.' }] },
    { when: { t: 'dead', name: POST }, do: [{ t: 'objective', id: 'station', state: 'done' }, { t: 'story', key: 'post', value: 'destroyed' },
      { t: 'win', text: 'Watchpost Sere is gone. Whatever is down in the ring, the Reach is not listening to it from here any more.' }] },
  ],
  losePlayerText: 'Kestrel is down. Watchpost Sere keeps listening.',
};
