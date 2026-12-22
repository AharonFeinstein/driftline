import { cl } from '../sim/math';
import { DODGE } from '../sim/tuning';
import type { Ship } from '../sim/types';

export interface Camera {
  x: number;
  y: number;
  z: number;
  /** screenshots only (?shot --zoom): hold the zoom here */
  fixZ?: number;
  /** the pilot's own zoom on top of the automatic one (pinch / mouse wheel; 1 = as designed) */
  user: number;
  /** smoothed speed used for zoom, so zoom never pumps */
  sp: number;
  shake: number;
  ox: number;
  oy: number;
  init: boolean;
  /** a dodge in progress: its direction, seconds since it began, and how far (m) the camera is hanging back */
  slide?: { a: number; t: number; off: number };
}

export interface View {
  cv: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  touch: boolean;
  cam: Camera;
  /** canvas pixels per CSS pixel now (the screen's density, capped at 2, times the phone's render scale) */
  dpr: number;
  /** phones: render scale 0..1 (app/perf.ts lowers it when frames run slow); apply with setRes */
  res: number;
  /** re-size the canvas (after `res` changes) */
  resize(): void;
}

/**
 * Near a capital ship the camera leans toward it and pulls back a little, so you can see what's shooting
 * at you. It deliberately doesn't fit the whole hull: letting it run off-screen keeps it feeling huge
 * (owner: zooming out further "makes its size seem less impressive"). `maxPullback` caps the zoom-out
 * as a fraction of the normal zoom.
 */
/** touchPullback: phones pull back further near a warship (owner asked for the zoom-out on mobile too). */
export const CAPITAL_FRAME = { range: 1300, lean: 0.2, margin: 1.15, maxPullback: 0.8, touchPullback: 0.6 };

/** touchDiv/touchMin: phone base zoom (a landscape phone is ~390 px tall, which at the desktop divisor sat
 *  on the 0.55 floor and showed as much space as a monitor on a tiny screen). */
/** portraitZoom: a tall phone only sees ~390 px across, so it zooms out further to show the sides. */
/** userMin/userMax: how far the pilot may zoom out / in by pinch or wheel, times the automatic zoom. */
export const CAMERA = { userMin: 0.5, userMax: 2, portraitZoom: 0.72, touchDiv: 400, touchMin: 0.95, lookAhead: 0.18, follow: 3, zoomFollow: 0.6, speedFollow: 1.2, baseDiv: 720, minZoom: 0.72, zoomPerSpeed: 1 / 2200, shakeDecay: 6 };

/**
 * A dodge moves the ship 100-170 m sideways, but a camera that keeps up hides it (the ship moved ~15 px on screen and seemed to
 * roll on the spot). So for `hold` seconds the camera stays behind by the distance thrown (at most `max` of the screen's
 * short side), then closes the gap at `back` (1/s).
 */
export const DODGE_CAM = { hold: 0.4, max: 0.2, back: 2.6 };

export function createView(cv: HTMLCanvasElement): View {
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');
  const v: View = { cv, ctx, W: 0, H: 0, touch: matchMedia('(pointer:coarse)').matches || new URLSearchParams(location.search).has('touch'), cam: { x: 0, y: 0, z: 1, user: 1, sp: 0, shake: 0, ox: 0, oy: 0, init: false }, dpr: 1, res: 1, resize: () => {} };
  v.resize = () => {
    // never below 1 canvas pixel per CSS pixel: under that it turns blurry
    const full = Math.min(2, devicePixelRatio || 1), dpr = Math.max(Math.min(1, full), full * v.res);
    v.dpr = dpr;
    v.W = innerWidth; v.H = innerHeight;
    cv.width = Math.round(v.W * dpr); cv.height = Math.round(v.H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  addEventListener('resize', v.resize);
  v.resize();
  return v;
}

/** The pilot zooms (pinch, wheel): times `k`, within CAMERA.userMin..userMax; it takes effect at once. */
export function zoomBy(v: View, k: number): void {
  const c = v.cam, z = cl(c.user * k, CAMERA.userMin, CAMERA.userMax);
  c.z *= z / c.user;
  c.user = z;
}

export const toScreen = (v: View, x: number, y: number): [number, number] => [
  (x - v.cam.x) * v.cam.z + v.W / 2 + v.cam.ox,
  (y - v.cam.y) * v.cam.z + v.H / 2 + v.cam.oy,
];

export function updateCamera(v: View, p: Ship | undefined, dt: number, focus?: { x: number; y: number; r: number }): void {
  const c = v.cam;
  c.shake = Math.max(0, c.shake - c.shake * CAMERA.shakeDecay * dt - dt);
  c.ox = (Math.random() - 0.5) * c.shake * 2;
  c.oy = (Math.random() - 0.5) * c.shake * 2;
  if (!p) return;
  // phones see a little more of the fight (small screen, thumbs over the corners)
  const m = Math.min(v.W, v.H);
  const base = (v.touch ? cl(m / CAMERA.touchDiv, CAMERA.touchMin, 1.3) : cl(m / CAMERA.baseDiv, 0.55, 1.3))
    * (v.touch && v.H > v.W ? CAMERA.portraitZoom : 1);
  const sp = Math.hypot(p.vx, p.vy);
  c.sp += (sp - c.sp) * Math.min(1, dt * CAMERA.speedFollow);
  let tx = p.x + p.vx * CAMERA.lookAhead, ty = p.y + p.vy * CAMERA.lookAhead;
  let zt = base * cl(1.05 - c.sp * CAMERA.zoomPerSpeed, CAMERA.minZoom, 1.05);
  if (focus) {
    const F = CAPITAL_FRAME;
    tx += (focus.x - tx) * F.lean;
    ty += (focus.y - ty) * F.lean;
    // fit both the player and the whole capital on screen
    const half = Math.min(v.W, v.H) / 2 * F.margin;
    const need = Math.max(Math.hypot(focus.x - tx, focus.y - ty) + focus.r, Math.hypot(p.x - tx, p.y - ty) + 60);
    zt = Math.min(zt, Math.max(zt * (v.touch ? F.touchPullback : F.maxPullback), half / need));
  }
  zt *= c.user;
  if (c.fixZ) zt = c.fixZ;
  if (c.slide) {
    const s = c.slide, dx = Math.cos(s.a), dy = Math.sin(s.a), side = Math.min(DODGE.speed, p.vx * dx + p.vy * dy), D = DODGE_CAM;
    s.t += dt;
    if (s.t < D.hold) s.off = Math.min(s.off + Math.max(0, side) * dt, (D.max * Math.min(v.W, v.H)) / c.z);
    else s.off -= s.off * Math.min(1, dt * D.back);
    // no looking ahead along the throw either
    const back = s.off + (s.t < D.hold ? Math.max(0, side) * CAMERA.lookAhead : 0);
    tx -= dx * back; ty -= dy * back;
    if (s.t > D.hold && s.off < 1) c.slide = undefined;
  }
  if (!c.init) { c.x = tx; c.y = ty; c.z = zt; c.init = true; }
  const f = Math.min(1, dt * CAMERA.follow);
  c.x += (tx - c.x) * f;
  c.y += (ty - c.y) * f;
  c.z += (zt - c.z) * Math.min(1, dt * CAMERA.zoomFollow);
}
