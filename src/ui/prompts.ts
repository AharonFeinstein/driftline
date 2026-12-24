// Control names in mission text: "{dodge}" becomes "Q", "Dodge" or "Circle" depending on the device.
export type Device = 'keys' | 'touch' | 'pad';

const NAMES: Record<string, Record<Device, string>> = {
  move: { keys: 'Point the mouse', touch: 'Drag the left stick', pad: 'Use the left stick' },
  aim: { keys: 'Move the mouse', touch: 'Point the stick that way', pad: 'Use the right stick' },
  brake: { keys: 'Bring the cursor back to your ship', touch: 'Let go of the stick', pad: 'Let go of the left stick' },
  boost: { keys: 'Shift', touch: 'Boost', pad: 'L2' },
  dodge: { keys: 'Q', touch: 'Dodge', pad: 'Circle' },
  target: { keys: 'T', touch: 'Tapping a part', pad: 'Triangle' },
  attack: { keys: 'C', touch: 'Wing, then Attack my target', pad: 'L3' },
  turrets: { keys: 'G', touch: 'Wing, then Hit turrets', pad: 'the touchpad' },
  form: { keys: 'V', touch: 'Wing, then Form on me', pad: 'R3' },
  // whole lessons, where a phone works differently (its aim help leads the target, so there's no circle; a tapped missile
  // waits for its lock; flares drop by themselves)
  gunLesson: {
    keys: 'Bolts take time to arrive, so aim at the small circle ahead of a moving target. Left click to shoot.',
    touch: 'Point the stick at one and your nose lines up the shot. When its bracket turns white, hold Guns.',
    pad: 'Bolts take time to arrive, so aim at the small circle ahead of a moving target. R2 to shoot.',
  },
  missileLesson: {
    keys: 'Missiles: keep it ahead of you until you see Locked, then hold right click.',
    touch: 'Tap Missile, then keep the drone ahead of you. It launches by itself once it locks.',
    pad: 'Missiles: keep it ahead of you until you see Locked, then hold R1.',
  },
  fightLesson: {
    keys: 'Keep your guns on them and slide out of their fire with A and D. Lark and Vane are with you: press C to send them after your target. If a missile comes at you, press X to drop flares.',
    touch: 'When they fire at you, tap Dodge to jump clear. Lark and Vane are with you: tap Wing, then Attack my target. If a missile comes at you, your flares drop by themselves.',
    pad: 'Keep your guns on them and slide out of their fire with the left stick. Lark and Vane are with you: press L3 to send them after your target. If a missile comes at you, press Square to drop flares.',
  },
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

/** Short labels for the tutorial's pulsing hint (key + what it does), per device. */
const HINTS: Record<string, { keys: string; pad: string; touch: string; what: string }> = {
  move: { keys: 'Mouse', pad: 'Left stick', touch: 'Left stick', what: 'Fly' },
  aim: { keys: 'Mouse', pad: 'Right stick', touch: 'Left stick', what: 'Aim' },
  brake: { keys: 'Cursor to ship', pad: 'Let go', touch: 'Let go', what: 'Brake' },
  boost: { keys: 'Shift', pad: 'L2', touch: 'Boost', what: 'Boost' },
  dodge: { keys: 'Q', pad: 'Circle', touch: 'Dodge', what: 'Dodge' },
  fire: { keys: 'Left click', pad: 'R2', touch: 'Guns', what: 'Fire' },
  skip: { keys: 'Left click', pad: 'R2', touch: 'Guns', what: 'Continue' },
  missile: { keys: 'Hold right click', pad: 'Hold R1', touch: 'Missile', what: 'Missile' },
  strafe: { keys: 'A / D', pad: 'Left stick', touch: 'Dodge', what: 'Sidestep' },
  flare: { keys: 'X', pad: 'Square', touch: 'Flare', what: 'Flares' },
  target: { keys: 'T', pad: 'Triangle', touch: 'Tap a part', what: 'Target' },
  attack: { keys: 'C', pad: 'L3', touch: 'Wing', what: 'Wing: attack' },
  turrets: { keys: 'G', pad: 'Touchpad', touch: 'Wing', what: 'Wing: turrets' },
};
export function hintLabel(ctl: string, dev: Device): { key: string; what: string } | undefined {
  const h = HINTS[ctl];
  return h && { key: h[dev], what: h.what };
}
