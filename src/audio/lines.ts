// Every recorded line, by where it can be said: a mission's own, and the chatter any mission can produce. Used to fetch
// a mission's lines ahead (main.ts) and to list what needs recording (tests/voice.test.ts).
import { ACE_DOWN, ACE_FLEE, ACE_NAME, aceEscaped, BAY_LINE, beamWarning, CONTROL, HAULER_BREACH, KILL_LINES, MISSILE_WARNING, named, ORDER_REPLIES, WING_KILL_LINES, wingDownLine, wingGoneLine, WINGMEN } from '../game/chatter';
import type { MissionDef } from '../game/mission';

/** who, and the words (control names like {dodge} still to be filled in: ui/prompts.ts) */
export type Line = [who: string, text: string];

/** A mission's script, in the order it's written. */
export function missionLines(def: MissionDef): Line[] {
  const out: Line[] = [];
  for (const tr of def.triggers) for (const a of tr.do) {
    if (a.t === 'say') out.push([a.who, a.text]);
    else if (a.t === 'chat') for (const l of a.lines) out.push([l.who, l.text]);
  }
  if (def.losePlayerSay) out.push([def.losePlayerSay.who, def.losePlayerSay.text]);
  return out;
}

/** Lines any mission can say (campaign.ts), spoken to each of these pilots. */
export function chatterLines(pilots: string[]): Line[] {
  const out: Line[] = [], toEach = (who: string, t: string) => { for (const you of pilots) out.push([who, named(t, you)]); };
  for (const t of KILL_LINES) toEach(CONTROL, t);
  for (const n of WINGMEN) out.push([CONTROL, wingDownLine(n)], [CONTROL, wingGoneLine(n)]);
  for (const n of WINGMEN) for (const t of [...WING_KILL_LINES[n], ...Object.values(ORDER_REPLIES[n]).flat()]) toEach(n, t);
  for (const n of ['Hauler Tamsin', 'Hauler Brack', 'Hauler Oriel', 'Wren']) out.push([n, HAULER_BREACH]);
  toEach(CONTROL, ACE_DOWN);
  toEach(ACE_NAME, ACE_FLEE);
  out.push([CONTROL, aceEscaped(ACE_NAME)]);
  out.push(['Warning', MISSILE_WARNING], ['Warning', beamWarning('Cinderfall')], ['Warning', beamWarning('Old Ember')], ['Halcyon deck', BAY_LINE]);
  return out;
}
