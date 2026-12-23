// Recorded voice lines are found by a hash of the speaker and the exact spoken text (after {control} names
// are filled in for the device), so a changed line simply has no recording until scripts/voice.py records it.

/**
 * Who speaks over the radio, and with which Kokoro voice (scripts/voice.py). Anyone else stays text-only. `feel`: acted
 * with feeling, by a model that can (scripts/voice_acted.py; owner: "there isnt enough emotion in the wingmen dialog"):
 * how much, 0.5 = plain, 1 = a lot; lines with a "!" get more.
 */
export const VOICES: Record<string, { voice: string; speed?: number; plain?: boolean; feel?: number }> = {
  // the intro: a clean narrator, not over the radio
  Narrator: { voice: 'bf_emma', speed: 0.95, plain: true },
  Wren: { voice: 'af_sarah' },
  'Instructor Venn': { voice: 'af_heart' },
  'Halcyon Control': { voice: 'bm_george' },
  'Halcyon deck': { voice: 'bm_lewis' },
  Lark: { voice: 'am_michael', feel: 0.75 },
  Vane: { voice: 'af_bella', feel: 0.65 },
  // the player, in Flight school (owner: a man's voice)
  Kestrel: { voice: 'am_fenrir', feel: 0.6 },
  'Hauler Tamsin': { voice: 'am_adam' },
  'Hauler Brack': { voice: 'bm_daniel' },
  'Hauler Oriel': { voice: 'bf_isabella' },
  Warning: { voice: 'af_nova', speed: 1.12 },
  Vesk: { voice: 'bm_fable', speed: 0.95 },
  // Breakwater: the captain of the Caldan carrier Resolute
  Resolute: { voice: 'am_onyx', speed: 0.95 },
};
export const VOICED = new Set(Object.keys(VOICES));

/**
 * A pilot spoken to by name after a comma ("Good kill, Kestrel."): the voices run straight through that comma, so
 * scripts/voice.py puts a short pause there (`PAUSE`). The mark in the key gave those recordings new file names, since
 * browsers keep the old ones.
 */
const ADDRESSED = /, (Kestrel|Wren|Merlin|Shrike)\b/;

export function voiceKey(who: string, text: string): string {
  const s = who + '\n' + text + (ADDRESSED.test(text) ? '\npause' : '') + (VOICES[who]?.feel ? '\nacted' : '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
