import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VOICES, voiceKey } from '../src/audio/voiceKey';
import { chatterLines, type Line, missionLines } from '../src/audio/lines';
import { COOP_NAMES } from '../src/game/campaign';
import { MISSION_LIST } from '../src/game/missions';
import { INTRO, NARRATOR } from '../src/game/story';
import { type Device, prompt } from '../src/ui/prompts';

/** Every voiced line, as spoken on each device: mission scripts plus the chatter campaign.ts can say (audio/lines.ts), and the intro. */
export function voiceLines(): { key: string; who: string; voice: string; speed: number; feel?: number; text: string }[] {
  const said: Line[] = [...MISSION_LIST.flatMap(missionLines), ...chatterLines(COOP_NAMES), ...INTRO.map((p): Line => [NARRATOR, p.text])];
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
  it('radio talk (`chat`) allows each line the time its recording takes', () => {
    // length of an .m4a from its header (mvhd box, version 0)
    const secs = (key: string) => { const b = readFileSync(`public/voice/${key}.m4a`), i = b.indexOf('mvhd'); return b.readUInt32BE(i + 20) / b.readUInt32BE(i + 16); };
    for (const m of MISSION_LIST) for (const tr of m.triggers) for (const a of tr.do) if (a.t === 'chat') for (const l of a.lines) {
      const over = l.secs - secs(voiceKey(l.who, l.text));
      expect(over, l.text).toBeGreaterThan(0.6);
      expect(over, l.text).toBeLessThan(1.2);
    }
  });
  it('no stale recordings are left behind', () => {
    const keys = new Set(lines.map((l) => l.key));
    expect(readdirSync('public/voice').filter((f) => f.endsWith('.m4a') && !keys.has(f.slice(0, -4)))).toEqual([]);
  });
});
