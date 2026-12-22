import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VOICES, voiceKey } from '../src/audio/voiceKey';
import { ACE_DOWN, ACE_FLEE, ACE_NAME, BAY_LINE, CONTROL, aceEscaped, HAULER_BREACH, KILL_LINES, MISSILE_WARNING, named, ORDER_REPLIES, WING_KILL_LINES, beamWarning, wingDownLine, wingGoneLine } from '../src/game/chatter';
import { COOP_NAMES } from '../src/game/campaign';
import { MISSION_LIST } from '../src/game/missions';
import { INTRO, NARRATOR } from '../src/game/story';
import { type Device, prompt } from '../src/ui/prompts';

/** Every voiced line, as spoken on each device: mission scripts plus the chatter campaign.ts can say. */
export function voiceLines(): { key: string; who: string; voice: string; speed: number; feel?: number; text: string }[] {
  const said: [string, string][] = [];
  // lines said to a pilot ({you}): once per callsign (Kestrel alone in single-player, any of them in co-op)
  const toEach = (who: string, t: string) => { for (const you of COOP_NAMES) said.push([who, named(t, you)]); };
  for (const m of MISSION_LIST) for (const tr of m.triggers) for (const a of tr.do) if (a.t === 'say') said.push([a.who, a.text]);
  for (const m of MISSION_LIST) if (m.losePlayerSay) said.push([m.losePlayerSay.who, m.losePlayerSay.text]);
  const wing = ['Lark', 'Vane'] as const;
  for (const t of KILL_LINES) toEach(CONTROL, t);
  for (const n of wing) said.push([CONTROL, wingDownLine(n)], [CONTROL, wingGoneLine(n)]);
  for (const n of wing) for (const t of [...WING_KILL_LINES[n], ...Object.values(ORDER_REPLIES[n]).flat()]) toEach(n, t);
  for (const n of ['Hauler Tamsin', 'Hauler Brack', 'Hauler Oriel', 'Wren']) said.push([n, HAULER_BREACH]);
  for (const p of INTRO) said.push([NARRATOR, p.text]);
  toEach(CONTROL, ACE_DOWN);
  toEach(ACE_NAME, ACE_FLEE);
  said.push([CONTROL, aceEscaped(ACE_NAME)]);
  said.push(['Warning', MISSILE_WARNING], ['Warning', beamWarning('Cinderfall')], ['Warning', beamWarning('Old Ember')], ['Halcyon deck', BAY_LINE]);
  const out = new Map<string, { key: string; who: string; voice: string; speed: number; feel?: number; text: string }>();
  for (const [who, raw] of said) {
    const v = VOICES[who];
    if (!v) continue;
    for (const dev of ['keys', 'touch', 'pad'] as Device[]) {
      const text = prompt(raw, dev), key = voiceKey(who, text);
      out.set(key, { key, who, voice: v.voice, speed: v.speed ?? 1.05, ...(v.feel ? { feel: v.feel } : {}), text });
    }
  }
  return [...out.values()];
}

describe('voice-overs', () => {
  const lines = voiceLines();
  // VOICE_LIST=1 npx vitest run tests/voice.test.ts  -> scripts/voice-lines.json for scripts/voice.py
  if (process.env.VOICE_LIST) writeFileSync('scripts/voice-lines.json', JSON.stringify(lines, null, 1));

  it('every voiced line has a recording (run scripts/voice.py after changing one)', () => {
    const missing = lines.filter((l) => !existsSync(`public/voice/${l.key}.m4a`)).map((l) => l.text);
    expect(missing).toEqual([]);
  });
  it('no stale recordings are left behind', () => {
    const keys = new Set(lines.map((l) => l.key));
    expect(readdirSync('public/voice').filter((f) => f.endsWith('.m4a') && !keys.has(f.slice(0, -4)))).toEqual([]);
  });
});
