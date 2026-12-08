import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VOICED, voiceKey } from '../src/audio/voiceKey';
import { MISSION_LIST } from '../src/game/missions';
import { type Device, prompt } from '../src/ui/prompts';

/** Every voiced line, as spoken on each device. */
export function voiceLines(): { key: string; text: string }[] {
  const out = new Map<string, string>();
  for (const m of MISSION_LIST) for (const tr of m.triggers) for (const a of tr.do) {
    if (a.t !== 'say' || !VOICED.has(a.who)) continue;
    for (const dev of ['keys', 'touch', 'pad'] as Device[]) { const t = prompt(a.text, dev); out.set(voiceKey(t), t); }
  }
  return [...out].map(([key, text]) => ({ key, text }));
}

describe('voice-overs', () => {
  const lines = voiceLines();
  // VOICE_LIST=1 npx vitest run tests/voice.test.ts  -> scripts/voice-lines.json for scripts/voice.py
  if (process.env.VOICE_LIST) writeFileSync('scripts/voice-lines.json', JSON.stringify(lines, null, 1));

  it('every instructor line has a recording (run scripts/voice.py after changing one)', () => {
    const missing = lines.filter((l) => !existsSync(`public/voice/${l.key}.m4a`)).map((l) => l.text);
    expect(missing).toEqual([]);
  });
  it('no stale recordings are left behind', () => {
    const keys = new Set(lines.map((l) => l.key));
    expect(readdirSync('public/voice').filter((f) => f.endsWith('.m4a') && !keys.has(f.slice(0, -4)))).toEqual([]);
  });
});
