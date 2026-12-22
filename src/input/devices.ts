// Raw device state, plus listeners that fill it. One-shot presses are sent to `onAction`
// as key codes (gamepad buttons are mapped onto the same codes).
import { SLIDE } from '../sim/tuning';

export const keys: Record<string, boolean> = {};
export const ptr = { x: 0, y: 0, on: false, b: [false, false, false] };
/** Left stick (move, already dead-zoned, length 0..1), right stick aim, buttons. */
export const pad = { active: false, mx: 0, my: 0, aim: false, aimA: 0, fire: false, mis: false, ab: false, prev: [] as boolean[] };

export type ActionFn = (code: string) => void;

/**
 * Touch move stick: appears where the left thumb lands (left half of the screen). `ox, oy` is where it
 * landed, `x, y` where it is now (CSS pixels). Screen-relative, like the controller's left stick.
 * Right-half touches are only taps (pick a target); `am` tracks one until it lifts.
 */
export interface Stick { id: number; ox: number; oy: number; x: number; y: number; t0: number }
export const touch = {
  /** a touch screen has been used: drive the ship from the sticks */
  active: false,
  mv: undefined as Stick | undefined,
  am: undefined as Stick | undefined,
  mx: 0, my: 0,
  /** Guns held and dragged: slide this way on screen (0-1 each, `SLIDE`) */
  sx: 0, sy: 0,
};
/** Stick throw in CSS pixels: dragging this far is full deflection. */
export const STICK_R = 64;
const STICK_DEAD = 0.12;

const GAME_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);

export function attachKeyboard(onAction: ActionFn, onEnter: () => boolean): void {
  addEventListener('keydown', (e) => {
    if (e.code === 'Enter' && onEnter()) { e.preventDefault(); return; }
    // typing in a card's text box (the co-op code): letters are text there, not game keys
    if (e.target instanceof HTMLInputElement) return;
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

/** The wing menu closes itself after this long. */
const MENU_SECONDS = 5;
let menuTimer: ReturnType<typeof setTimeout> | undefined;
let slide: { m: HTMLElement; from: HTMLElement; id: number; moved: boolean } | undefined;
function closeMenu(m: Element): void {
  m.classList.remove('open');
  for (const x of m.querySelectorAll('button')) x.classList.remove('sel');
  document.querySelector(`[data-menu="${m.id}"]`)?.classList.remove('open');
  clearTimeout(menuTimer);
}
function optionAt(m: HTMLElement, x: number, y: number): HTMLButtonElement | undefined {
  for (const o of m.querySelectorAll<HTMLButtonElement>('button')) {
    const r = o.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return o;
  }
  return undefined;
}

/** The Guns thumb being dragged to slide: where it landed. */
let drag: { id: number; x: number; y: number } | undefined;

export function attachTouch(root: HTMLElement, onAction: ActionFn): void {
  for (const b of root.querySelectorAll<HTMLButtonElement>('button')) {
    const k = b.dataset.k, t = b.dataset.t, menu = b.dataset.menu;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      touch.active = true;
      b.classList.add('on');
      if (k) keys[k] = true;
      if (b.dataset.slide !== undefined) { drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; try { b.setPointerCapture(e.pointerId); } catch { /* ok */ } }
      if (t) onAction(t);
      if (menu) {
        const m = document.getElementById(menu)!;
        const open = !m.classList.contains('open');
        m.classList.toggle('open', open); b.classList.toggle('open', open);
        clearTimeout(menuTimer);
        if (open) { menuTimer = setTimeout(() => closeMenu(m), MENU_SECONDS * 1000); slide = { m, from: b, id: e.pointerId, moved: false }; try { b.setPointerCapture(e.pointerId); } catch { /* ok */ } }
      } else if (b.closest('.menu')) closeMenu(b.closest('.menu')!);
    });
    // Guns: drag the thumb to slide the ship (nothing for the first `SLIDE.dead` px, full at `SLIDE.full`)
    if (b.dataset.slide !== undefined) b.addEventListener('pointermove', (e) => {
      if (drag?.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y, d = Math.hypot(dx, dy);
      const m = Math.min(1, Math.max(0, (d - SLIDE.dead) / (SLIDE.full - SLIDE.dead)));
      touch.sx = d > 0 ? (dx / d) * m : 0; touch.sy = d > 0 ? (dy / d) * m : 0;
    });
    // slide from the menu button onto an order and let go to give it
    b.addEventListener('pointermove', (e) => {
      if (!slide || slide.from !== b || slide.id !== e.pointerId) return;
      const o = optionAt(slide.m, e.clientX, e.clientY);
      for (const x of slide.m.querySelectorAll('button')) x.classList.toggle('sel', x === o);
      if (o) slide.moved = true;
    });
    b.addEventListener('pointerup', (e) => {
      if (!slide || slide.from !== b || slide.id !== e.pointerId) return;
      const o = optionAt(slide.m, e.clientX, e.clientY), m = slide.m;
      slide = undefined;
      if (o?.dataset.t) { onAction(o.dataset.t); closeMenu(m); }
      // released elsewhere after sliding: close; a plain tap leaves it open for a second tap
      else if (m.querySelector('.sel')) closeMenu(m);
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) {
      b.addEventListener(ev, (e) => {
        b.classList.remove('on');
        if (k) keys[k] = false;
        if (drag?.id === (e as PointerEvent).pointerId) { drag = undefined; touch.sx = touch.sy = 0; }
      });
    }
  }
}

/** DualSense (standard mapping) buttons -> the same key codes the keyboard uses. */
const PAD_MAP: Record<number, string> = { 4: 'KeyR', 1: 'Dodge', 3: 'KeyT', 2: 'KeyX', 12: 'Digit1', 14: 'Digit2', 15: 'Digit3', 13: 'Digit4', 10: 'KeyC', 11: 'KeyV', 9: 'KeyP', 8: 'KeyB', 17: 'KeyG' };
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

/** Floating twin sticks on the canvas. `onTap(x, y)`: a quick tap without dragging (used to pick a target). */
/** Two fingers put down together (this close in time, neither yet moved this far) pinch to zoom instead of steering. */
const PINCH = { together: 300, still: 20 };

/**
 * Touch: the floating move stick (left half), taps to target (right half), and a two-finger pinch to zoom
 * (`onZoom(times, done)`: the change since the last call; `done` when the fingers lift).
 */
export function attachSticks(cv: HTMLCanvasElement, onTap: (x: number, y: number) => void, onZoom: (k: number, done: boolean) => void = () => {}): void {
  // every finger on the canvas, and the pinch (if two came down together)
  const down = new Map<number, Stick>();
  let pinch: { a: number; b: number; d: number } | undefined;
  /** fingers of a pinch that ended: ignored until lifted (the one left on the glass mustn't start steering) */
  const spent = new Set<number>();
  const gap = (a: Stick, b: Stick) => Math.hypot(a.x - b.x, a.y - b.y);
  const update = () => {
    const m = touch.mv;
    touch.mx = touch.my = 0;
    if (m) {
      const dx = (m.x - m.ox) / STICK_R, dy = (m.y - m.oy) / STICK_R, d = Math.hypot(dx, dy);
      if (d > STICK_DEAD) { const k = Math.min(1, (d - STICK_DEAD) / (1 - STICK_DEAD)) / d; touch.mx = dx * k; touch.my = dy * k; }
    }
  };
  cv.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    e.preventDefault();
    touch.active = true;
    const st: Stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY, t0: performance.now() };
    try { cv.setPointerCapture(e.pointerId); } catch { /* ok */ }
    const other = [...down.values()].find((o) => !spent.has(o.id));
    down.set(e.pointerId, st);
    if (!pinch && other && st.t0 - other.t0 < PINCH.together && gap(other, { ...other, x: other.ox, y: other.oy }) < PINCH.still) {
      // a pinch: whatever the first finger started (stick, tap) is cancelled
      pinch = { a: other.id, b: st.id, d: Math.max(1, gap(other, st)) };
      if (touch.mv?.id === other.id) touch.mv = undefined;
      if (touch.am?.id === other.id) touch.am = undefined;
      update();
      return;
    }
    if (pinch) return;
    // move stick: left half (landscape) or lower half (portrait, stick sits in the middle); elsewhere taps only
    // (target), tracked as `am` until lifted
    const moveZone = innerHeight > innerWidth ? e.clientY > innerHeight * 0.5 : e.clientX < innerWidth / 2;
    if (moveZone) { if (!touch.mv) touch.mv = st; }
    else if (!touch.am) touch.am = st;
    update();
  });
  cv.addEventListener('pointermove', (e) => {
    const f = down.get(e.pointerId);
    if (f) { f.x = e.clientX; f.y = e.clientY; }
    if (pinch && (e.pointerId === pinch.a || e.pointerId === pinch.b)) {
      const a = down.get(pinch.a), b = down.get(pinch.b);
      if (a && b) { const d = Math.max(1, gap(a, b)); onZoom(d / pinch.d, false); pinch.d = d; }
      return;
    }
    for (const st of [touch.mv, touch.am]) if (st && st.id === e.pointerId) { st.x = e.clientX; st.y = e.clientY; }
    update();
  });
  const end = (e: PointerEvent) => {
    down.delete(e.pointerId);
    spent.delete(e.pointerId);
    if (pinch && (e.pointerId === pinch.a || e.pointerId === pinch.b)) {
      const rest = e.pointerId === pinch.a ? pinch.b : pinch.a;
      if (down.has(rest)) spent.add(rest);
      pinch = undefined;
      onZoom(1, true);
      return;
    }
    const a = touch.am;
    if (a && a.id === e.pointerId) {
      if (performance.now() - a.t0 < 250 && Math.hypot(a.x - a.ox, a.y - a.oy) < 14) onTap(a.ox, a.oy);
      touch.am = undefined;
    }
    if (touch.mv && touch.mv.id === e.pointerId) touch.mv = undefined;
    update();
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
}
