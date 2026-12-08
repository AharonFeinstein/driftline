// Control names in mission text: "{dodge}" becomes "Q", "Dodge" or "Circle" depending on the device.
export type Device = 'keys' | 'touch' | 'pad';

const NAMES: Record<string, Record<Device, string>> = {
  move: { keys: 'W A S D', touch: 'Drag the left stick', pad: 'The left stick' },
  aim: { keys: 'Move the mouse', touch: 'Point the stick that way', pad: 'The right stick' },
  fire: { keys: 'Left click', touch: 'Hold Guns', pad: 'R2' },
  missile: { keys: 'hold right click', touch: 'tap Missile (it fires once locked)', pad: 'hold R1' },
  strafe: { keys: 'A and D slide you sideways while the mouse aims', touch: 'hold Guns, and the stick slides you any way while the nose stays on target', pad: 'the left stick moves you while the right stick aims' },
  boost: { keys: 'Shift', touch: 'Boost', pad: 'L2' },
  dodge: { keys: 'Q', touch: 'Dodge', pad: 'Circle' },
  flare: { keys: 'X', touch: 'Flare (they also drop by themselves)', pad: 'Square' },
  target: { keys: 'T', touch: 'Tapping a part', pad: 'Triangle' },
  attack: { keys: 'C', touch: 'Wing, then Attack my target', pad: 'L3' },
  turrets: { keys: 'G', touch: 'Wing, then Hit turrets', pad: 'the touchpad' },
  form: { keys: 'V', touch: 'Wing, then Form on me', pad: 'R3' },
};

/** The device from the HUD's input-mode label (and whether this is a touch screen). */
export function deviceOf(inputMode: string, touchScreen: boolean): Device {
  if (inputMode === 'Controller') return 'pad';
  if (inputMode === 'Touch' || touchScreen) return 'touch';
  return 'keys';
}

/** Fill in {control} names. The first letter is capitalised at the start of a sentence. */
export function prompt(text: string, dev: Device): string {
  return text.replace(/\{(\w+)\}/g, (all, k: string, at: number) => {
    const n = NAMES[k]?.[dev];
    if (!n) return all;
    const start = at === 0 || /[.:!?]\s*$/.test(text.slice(0, at));
    return start ? n[0].toUpperCase() + n.slice(1) : n;
  });
}
