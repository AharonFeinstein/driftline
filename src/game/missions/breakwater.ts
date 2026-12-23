// Breakwater (co-op, and single-player): escort five transports in V formation across open space, through an
// asteroid field and on to the rendezvous, where a huge Ashen wave closes in and one of the Republic's battle carriers jumps in between.
// How jumping works (owner: "maybe smaller distances can jump alone"): gates link the stars; a ship with a jump drive can
// also make short jumps on its own inside a system (raiders, Vesk, the battle carriers). Haulers have no drive: they
// need a gate, or a battle carrier to open a rift for them. That's why they go to Breakwater, and how they leave.
// Owner's design (2026-12-17): 3 waves in open space (growing), 2 in the field, 1 more in open space, then the
// big one with the rescue; at least 20 s of flying after each wave is beaten; 10-15 allied fighters (names, no
// voices); win while any transport makes the jump.
import type { Cond, MissionDef, SpawnSpec, Trigger } from '../mission';
import type { ShipKind } from '../../sim/types';

const CONTROL = 'Halcyon Control';
const FLEET = 'Resolute';
const ACE = 'Vesk';
/** convoy cruising speed (m/s) */
const SPEED = 55;
/** seconds of flying after a wave is beaten before the next one comes in */
const GAP = 20;

const START: [number, number] = [-12000, 0];
// route waypoints; index 3 is the field edge, 7 the far side of the field, 9 the rendezvous
const ROUTE: [number, number][] = [
  [-10500, -200], [-8000, -800], [-4600, -350], [-2100, 0],
  [-300, 750], [1500, -250], [3300, 450], [5100, 100],
  [8500, -550], [11600, -200],
];
const FIELD_IN = 4, FIELD_OUT = 8;
const RENDEZVOUS = ROUTE[ROUTE.length - 1];

/** Clear circles along the lane through the field (the V is ~1.6 km wide), every 300 m. */
function lane(from: number, to: number, r: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = from; i < to; i++) {
    const [ax, ay] = ROUTE[i], [bx, by] = ROUTE[i + 1], n = Math.ceil(Math.hypot(bx - ax, by - ay) / 300);
    for (let k = 0; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, r]);
  }
  return out;
}

const TRANSPORTS = ['Transport Ilsa', 'Transport Corran', 'Transport Mirel', 'Transport Tavi', 'Transport Senna'];
/** Rook flight (flies with the players) and Talon flight (guards the transports): one callsign each. */
const ROOK = ['Rook', 'Jackdaw', 'Raven', 'Magpie', 'Crow'];
const TALON = ['Tern', 'Petrel', 'Gannet', 'Skua', 'Fulmar', 'Auk'];

// V: the lead, then two each side, each row 300 m further back (owner: closer together; ~390 m between
// neighbours, a transport is 368 m long)
const VEE: [number, number][] = [[0, 0], [-300, -250], [-300, 250], [-600, -500], [-600, 500]];

/** allied fighters here are veterans: sturdier than Kite wingmen elsewhere, but they can be worn down now that some are lost for good (was 1.7) */
const ALLY_HULL = 1.25;
const rel = (x: number, y: number): [number, number] => [START[0] + x, START[1] + y];
const ally = (kind: ShipKind, name: string, x: number, y: number, more: Partial<SpawnSpec> = {}): SpawnSpec =>
  ({ kind, team: 0, name, x: rel(x, y)[0], y: rel(x, y)[1], a: 0, hullMult: ALLY_HULL, ...more });

/**
 * An enemy wave. It comes in as separate groups from several sides at once (`from`: where, relative to the convoy lead: x m
 * ahead, y m to starboard; owner: "spread the ships on the incoming waves out more, so they are flanking more"), the ships
 * dealt out between them, each group loose. Bombers and every other raider go for the transports, the rest for the
 * escort, and they share their targets out (Ship.hunt). `n`: ships of each kind for one pilot; `more`: extra ships
 * for 2, 3 and 4 pilots (each extra is a raider unless listed).
 */
function wave(id: string, from: [number, number][], n: Partial<Record<ShipKind, number>>, more: [number, number, number], extra: ShipKind[] = []): SpawnSpec[] {
  const out: SpawnSpec[] = [];
  const count: Record<string, number> = {};
  const add = (kind: ShipKind, minPilots: number) => {
    const i = out.length, [x, y] = from[i % from.length], k = Math.floor(i / from.length);
    const r = k ? 170 + 60 * k : 0, sx = x + Math.cos(k * 2.4) * r, sy = y + Math.sin(k * 2.4) * r;
    count[kind] = (count[kind] ?? 0) + 1;
    const label = kind === 'raider' ? 'Raider' : kind === 'bomber' ? 'Bomber' : kind === 'interceptor' ? 'Interceptor' : 'Lancer';
    const hunt = kind === 'bomber' || (kind === 'raider' && count[kind] % 2 === 0) ? 'convoy' : 'escorts';
    out.push({ kind, team: 1, name: `${label} ${id.slice(1)}-${count[kind]}`, x: Math.round(sx), y: Math.round(sy), a: Math.atan2(-y, -x), group: id, hunt, ...(minPilots > 1 ? { minPilots } : {}) });
  };
  for (const [kind, c] of Object.entries(n) as [ShipKind, number][]) for (let i = 0; i < c; i++) add(kind, 1);
  more.forEach((c, j) => { for (let i = 0; i < c; i++) add(extra[(i + j) % Math.max(1, extra.length)] ?? 'raider', j + 2); });
  return out;
}

/** wave `id` has come in and is down to its last two ships */
const beaten = (id: string): Cond => ({ t: 'all', of: [{ t: 'flag', name: 's' + id }, { t: 'fewer', group: id, than: 3 }] });
const after = (flag: string, secs = GAP): Cond => ({ t: 'flag', name: flag, secs });
const say = (who: string, text: string, delay?: number) => ({ t: 'say' as const, who, text, ...(delay ? { delay } : {}) });
/** bring in wave `id` (relative to the convoy lead) and remember that it came */
const comes = (id: string) => [{ t: 'spawn' as const, group: id, rel: 'convoy' }, { t: 'flag' as const, name: 's' + id }];
/** wave `id` beaten -> flag `c<id>` (once) */
const cleared = (id: string, line: string): Trigger => ({ when: beaten(id), do: [{ t: 'flag', name: 'c' + id }, { t: 'relaunch', from: 'Halcyon' }, say(CONTROL, line)] });

export const BREAKWATER: MissionDef = {
  id: 'breakwater',
  title: 'Breakwater',
  coop: true,
  menu: { group: 'Missions', blurb: 'Escort five transports to the fleet rendezvous (co-op too)' },
  briefing: [
    'Five Wayfarer transports are carrying the last of the Thessaly driftstone stockpile to a fleet rendezvous at Breakwater, past the Corvin asteroid field. The Ashen Reach knows they are coming.',
    'Gates link the stars, but a ship with its own jump drive can make short jumps inside a system. That is how the raiders get in. Haulers have no drive: at Breakwater, a battle carrier will open rifts for them.',
    'They fly in a V, with Talon flight guarding them close and Rook flight flying with your wing. The Halcyon follows behind: land on her runway to repair, and bring any downed pilot\'s pod home on a tow line.',
    'The convoy will not enter the field, or leave it, while raiders are on it. Clear each wave and keep the transports moving. If even one transport reaches the rendezvous, the run is worth it.',
  ],
  objectives: [
    { id: 'convoy', text: 'Get the transports to the Breakwater rendezvous (at least one)', kind: 'primary' },
    { id: 'all', text: 'Every transport survives', kind: 'bonus' },
  ],
  planet: { x: -15500, y: 7500 },
  rocks: [{ x: 1500, y: 250, r: 3900, n: 230, min: 35, max: 260, drift: 0, clear: lane(FIELD_IN - 1, FIELD_OUT, 1150) }],
  groups: {
    start: [
      { kind: 'carrier', team: 0, name: 'Halcyon', x: START[0] - 3000, y: START[1] + 300, a: 0, trail: 'convoy', trailDist: 2600 },
      ...TRANSPORTS.map((name, i): SpawnSpec => ({ kind: 'transport', team: 0, name, x: START[0] + VEE[i][0], y: START[1] + VEE[i][1], a: 0, group: 'convoy', route: ROUTE, speed: SPEED, vee: VEE[i] })),
      { kind: 'fighter', team: 0, name: 'Kestrel', x: START[0] + 700, y: START[1], a: 0, player: true },
      ally('wing', 'Lark', 620, -90, { slot: -1 }),
      ally('wing', 'Vane', 620, 90, { slot: 1 }),
      // every pilot has their own callsign (owner); the flights are still Rook (with your wing) and Talon (on the transports)
      ...ROOK.map((n, j) => { const i = j + 1; return ally('wing', n, 520 - i * 40, (i % 2 ? -1 : 1) * (160 + i * 40), { slot: (i % 2 ? -1 : 1) * (1 + Math.ceil(i / 2)) }); }),
      ...TALON.map((n, j) => { const i = j + 1; return ally('wing', n, -300 - i * 60, (i % 2 ? -1 : 1) * 560, { escort: 'convoy', slot: (i % 2 ? -1 : 1) * Math.ceil(i / 2) }); }),
    ],
    // open space: three waves, each bigger
    w1: wave('w1', [[3300, -700], [900, -3100]], { raider: 8 }, [2, 1, 1]),
    w2: wave('w2', [[2700, 1900], [-1500, 2900]], { raider: 7, interceptor: 3 }, [2, 2, 1], ['raider', 'interceptor']),
    w3: wave('w3', [[3400, -300], [700, 3200], [700, -3200]], { bomber: 4, raider: 8, interceptor: 3 }, [3, 2, 2], ['bomber', 'raider', 'raider']),
    // the field: out of the rocks on both sides, ahead and behind, then from ahead and both flanks with Vesk
    w4: wave('w4', [[1500, -2000], [1300, 2100], [-1300, -2100], [-1500, 2000]], { bomber: 3, raider: 6, interceptor: 4 }, [3, 2, 2], ['raider', 'bomber', 'interceptor']),
    w5: [...wave('w5', [[2900, 300], [300, -2800], [300, 2800]], { bomber: 5, raider: 8, interceptor: 3, gunship: 2 }, [3, 2, 2], ['bomber', 'raider', 'interceptor']),
      { kind: 'interceptor', team: 1, name: ACE, x: 3200, y: 0, a: Math.PI, ace: true, group: 'w5' }],
    // open space again
    w6: wave('w6', [[3100, -1500], [2600, 2300], [-900, -3200], [-900, 3200]], { bomber: 5, raider: 8, interceptor: 4, gunship: 2 }, [4, 3, 3], ['raider', 'bomber', 'interceptor']),
    // the big one: far out ahead on a wide front, so it's seen coming for half a minute
    w7: wave('w7', [[9000, -3600], [9400, -1200], [9400, 1200], [9000, 3600]], { bomber: 9, raider: 18, interceptor: 6, gunship: 4 }, [6, 4, 4], ['raider', 'bomber', 'raider', 'interceptor']),
    // one battle carrier jumps in between the convoy and the wave, side on so every battery bears (owner: "just one carrier
    // jumps in between you and the approaching forces")
    fleet: [{ kind: 'bastion', team: 0, name: FLEET, x: 1450, y: 0, a: Math.PI / 2, group: 'fleet', jump: true }],
    // her own fighters, launched once she's here
    spears: [1, 2, 3, 4, 5, 6].map((i): SpawnSpec => ({ kind: 'wing', team: 0, name: `Spear ${i}`, x: 1450 + (i % 2 ? 120 : -120), y: 500 + Math.ceil(i / 2) * 130, a: Math.PI / 2, escort: 'convoy', slot: (i % 2 ? -1 : 1) * (3 + Math.ceil(i / 2)), hullMult: ALLY_HULL })),
  },
  triggers: [
    { when: { t: 'time', at: 0 }, do: [
      { t: 'nav', x: RENDEZVOUS[0], y: RENDEZVOUS[1], r: 900, label: 'Breakwater' },
      say(CONTROL, 'Convoy is moving. Five transports, all of them precious. Talon flight, stay on the transports. Everyone else, meet whatever comes.'),
      say('Lark', "Long way to Breakwater. Let's keep it boring, please.", 9)] },
    // ---- open space: three waves
    { when: { t: 'time', at: 14 }, do: [...comes('w1'), say(CONTROL, 'Contacts ahead and to port. Raiders, coming straight for the convoy.')] },
    cleared('w1', 'First wave is down. Keep the convoy moving.'),
    { when: after('cw1'), do: [...comes('w2'), say(CONTROL, 'More of them, starboard side. Interceptors in this group.')] },
    cleared('w2', 'Second wave scattered. Good flying.'),
    { when: after('cw2'), do: [...comes('w3'), say(CONTROL, 'Heavy signatures ahead. Bombers. They want the transports. Stop them before they get in close.'),
      say('Vane', 'Bombers first! Everyone, get on those bombers!', 5)] },
    cleared('w3', 'Third wave is beaten. The field is next.'),
    // the convoy won't go into the field with raiders on it
    { when: { t: 'all', of: [{ t: 'wp', group: 'convoy', atLeast: FIELD_IN - 1 }, { t: 'not', of: { t: 'flag', name: 'cw3' } }] }, do: [
      { t: 'speed', group: 'convoy', speed: 0 }, say(CONTROL, 'Convoy, all stop at the edge of the field. We go in when these raiders are gone.')] },
    { when: { t: 'flag', name: 'cw3' }, do: [{ t: 'speed', group: 'convoy', speed: SPEED }] },
    { when: { t: 'wp', group: 'convoy', atLeast: FIELD_IN }, do: [say(CONTROL, 'Convoy is in the field. Keep the V tight and watch the rocks. They could be hiding anywhere in here.')] },
    // ---- the field: two waves
    { when: { t: 'all', of: [after('cw3'), { t: 'wp', group: 'convoy', atLeast: FIELD_IN }] }, do: [...comes('w4'),
      say(CONTROL, 'Movement in the rocks, both sides! They were waiting for us.')] },
    cleared('w4', 'That ambush is broken. Halfway through the field.'),
    { when: after('cw4'), do: [...comes('w5'), say(CONTROL, 'Another group ahead, and one of them is Vesk. Their ace. Keep him off the transports.'),
      say(ACE, 'Five fat transports and a handful of fighters. This will not take long.', 5)] },
    cleared('w5', 'The field is clear. Push on.'),
    { when: { t: 'all', of: [{ t: 'wp', group: 'convoy', atLeast: FIELD_OUT }, { t: 'not', of: { t: 'flag', name: 'cw5' } }] }, do: [
      { t: 'speed', group: 'convoy', speed: 0 }, say(CONTROL, 'Convoy, hold at the edge of the field until the escort has dealt with these.')] },
    { when: { t: 'flag', name: 'cw5' }, do: [{ t: 'speed', group: 'convoy', speed: SPEED }] },
    { when: { t: 'wp', group: 'convoy', atLeast: FIELD_OUT }, do: [say(CONTROL, 'We are out of the rocks. Open space from here to Breakwater.')] },
    // ---- open space: one more wave, then the big one
    { when: { t: 'all', of: [after('cw5'), { t: 'wp', group: 'convoy', atLeast: FIELD_OUT }] }, do: [...comes('w6'),
      say(CONTROL, 'Big group on an intercept course. Gunships with them. This is a serious push.')] },
    cleared('w6', 'That wave is done. Breakwater is close now.'),
    { when: after('cw6', 6), do: [
      ...comes('w7'),
      { t: 'alert', text: 'Massive contact: hostiles inbound', group: 'w7', from: 'convoy' },
      say(CONTROL, 'Long-range contacts. A lot of them. Thirty plus, inbound on the convoy.'),
      say('Lark', "That's not a wave. That's everything they have!", 5),
      say('Vane', 'Control, tell me someone is coming!', 10),
      say(CONTROL, 'Working on it. Hold the convoy together. Every second counts.', 14)] },
    // just as they arrive: the carrier jumps in between; the convoy stops in her shelter
    { when: { t: 'all', of: [{ t: 'flag', name: 'cw6' }, { t: 'hostileNear', group: 'convoy', r: 2400, of: 'w7' }] }, do: [
      { t: 'spawn', group: 'fleet', rel: 'convoy' }, { t: 'flag', name: 'fleet' }, { t: 'alert' }, { t: 'speed', group: 'convoy', speed: 0 },
      say(FLEET, 'This is the Resolute. We are between you and them. All flak batteries, open fire.', 1.5),
      say(CONTROL, 'One of the new battle carriers! Convoy, all stop. Stay behind her.', 7)] },
    { when: after('fleet', 4), do: [{ t: 'spawn', group: 'spears', rel: 'convoy' }] },
    // they wait behind her until every last enemy is gone (owner)
    { when: { t: 'all', of: [after('fleet', 8), { t: 'groupGone', group: 'w6' }, { t: 'groupGone', group: 'w7' }] }, do: [{ t: 'jumpOut', group: 'convoy' }, { t: 'flag', name: 'out' },
      say(FLEET, 'Transports, we are opening rifts for you. Jump when ready. Good work, escort. The Republic owes you.')] },
    { when: after('out', 3), do: [{ t: 'objective', id: 'convoy', state: 'done' }, { t: 'win', text: 'The transports reached Breakwater. The driftstone is safe.' }] },
    // ---- losses
    { when: { t: 'lost', group: 'convoy', atLeast: 1 }, do: [say(CONTROL, 'We lost a transport. Close up the formation.'), { t: 'objective', id: 'all', state: 'failed' }] },
    { when: { t: 'lost', group: 'convoy', atLeast: 3 }, do: [say(CONTROL, 'Three transports gone. Protect the last two at any cost.')] },
    { when: { t: 'lost', group: 'convoy', atLeast: 4 }, do: [say(CONTROL, 'One transport left. Everything on that ship.')] },
    { when: { t: 'lost', group: 'convoy', atLeast: 5 }, do: [{ t: 'objective', id: 'convoy', state: 'failed' }, { t: 'lose', text: 'Every transport was destroyed. Breakwater waits for a convoy that will never come.' }] },
    { when: { t: 'all', of: [{ t: 'flag', name: 'out' }, { t: 'not', of: { t: 'lost', group: 'convoy', atLeast: 1 } }] }, do: [{ t: 'objective', id: 'all', state: 'done' }] },
  ],
  losePlayerText: 'Without its escort, the convoy was overrun.',
};
