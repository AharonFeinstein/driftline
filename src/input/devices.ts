// Raw device state, plus listeners that fill it. One-shot presses are sent to `onAction`
// as key codes (gamepad buttons are mapped onto the same codes).

export const keys: Record<string, boolean> = {};
export const ptr = { x: 0, y: 0, on: false, b: [false, false, false] };
/** Left stick (move, already dead-zoned, length 0..1), right stick aim, buttons. */
export const pad = { active: false, mx: 0, my: 0, aim: false, aimA: 0, fire: false, mis: false, ab: false, prev: [] as boolean[] };

export type ActionFn = (code: string) => void;

const GAME_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);

export function attachKeyboard(onAction: ActionFn, onEnter: () => boolean): void {
  addEventListener('keydown', (e) => {
    if (e.code === 'Enter' && onEnter()) { e.preventDefault(); return; }
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    keys[e.code] = true;
    if (!e.repeat) onAction(e.code);
  });
  addEventListener('keyup', (e) => { keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; ptr.b = [false, false, false]; });
}

export function attachPointer(cv: HTMLCanvasElement, onAction: ActionFn): void {
  const move = (e: PointerEvent): boolean => {
    if (e.pointerType !== 'mouse') return false;
    ptr.x = e.clientX; ptr.y = e.clientY; ptr.on = true;
    return true;
  };
  cv.addEventListener('pointermove', move);
  cv.addEventListener('pointerdown', (e) => { if (move(e) && (e.button === 0 || e.button === 2)) ptr.b[e.button] = true; });
  addEventListener('pointerup', (e) => { if (e.button === 0 || e.button === 2) ptr.b[e.button] = false; });
  cv.addEventListener('pointerleave', () => { ptr.b = [false, false, false]; });
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  let last = 0;
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const n = performance.now();
    if (n - last > 180) { last = n; onAction('KeyT'); }
  }, { passive: false });
}

export function attachTouch(root: HTMLElement, onAction: ActionFn): void {
  for (const b of root.querySelectorAll<HTMLButtonElement>('button')) {
    const k = b.dataset.k, t = b.dataset.t;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      b.classList.add('on');
      if (k) keys[k] = true;
      if (t) onAction(t);
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) {
      b.addEventListener(ev, () => { b.classList.remove('on'); if (k) keys[k] = false; });
    }
  }
}

/** DualSense (standard mapping) buttons -> the same key codes the keyboard uses. */
const PAD_MAP: Record<number, string> = { 1: 'Dodge', 3: 'KeyT', 2: 'KeyX', 4: 'KeyZ', 12: 'Digit1', 14: 'Digit2', 15: 'Digit3', 13: 'Digit4', 10: 'KeyC', 11: 'KeyV', 9: 'KeyP' };
const DEAD = 0.18;

export function pollGamepad(onAction: ActionFn, menu: { open: () => boolean; confirm: () => void }, onConnect: (on: boolean) => void): void {
  let g: Gamepad | null | undefined;
  try { g = [...(navigator.getGamepads?.() ?? [])].find((x) => x && x.connected); } catch { return; }
  if (!g) { if (pad.active) { pad.active = false; onConnect(false); } return; }
  if (!pad.active) { pad.active = true; onConnect(true); }
  const btn = (i: number) => !!g!.buttons[i] && (g!.buttons[i].pressed || g!.buttons[i].value > 0.5);
  const val = (i: number) => g!.buttons[i]?.value ?? 0;

  const lx = g.axes[0] ?? 0, ly = g.axes[1] ?? 0, m = Math.hypot(lx, ly);
  const k = m < DEAD ? 0 : Math.min(1, (m - DEAD) / (1 - DEAD)) / m;
  pad.mx = lx * k; pad.my = ly * k;
  const rx = g.axes[2] ?? 0, ry = g.axes[3] ?? 0;
  pad.aim = Math.hypot(rx, ry) > 0.4;
  if (pad.aim) pad.aimA = Math.atan2(ry, rx);
  pad.fire = btn(7);
  pad.ab = btn(0) || val(6) > 0.5;
  pad.mis = btn(5);

  const edge = (i: number) => btn(i) && !pad.prev[i];
  if (menu.open()) { if (edge(0) || edge(9)) menu.confirm(); }
  else for (const i in PAD_MAP) if (edge(+i)) onAction(PAD_MAP[i]);
  pad.prev = g.buttons.map((_, i) => btn(i));
}
