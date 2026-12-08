// Recorded voice lines are found by a hash of the exact spoken text (after {control} names are filled in
// for the device), so a changed line simply has no recording until scripts/voice.py records it.
export const VOICED = new Set(['Instructor Venn']);

export function voiceKey(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
