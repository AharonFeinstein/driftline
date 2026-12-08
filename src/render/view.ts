import { cl } from '../sim/math';
import type { Ship } from '../sim/types';

export interface Camera {
  x: number;
  y: number;
  z: number;
  /** smoothed speed used for zoom, so zoom never pumps */
  sp: number;
  shake: number;
  ox: number;
  oy: number;
  init: boolean;
}

export interface View {
  cv: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  touch: boolean;
  cam: Camera;
}

export const CAMERA = { lookAhead: 0.18, follow: 3, zoomFollow: 0.6, speedFollow: 1.2, baseDiv: 720, minZoom: 0.72, zoomPerSpeed: 1 / 2200, shakeDecay: 6 };

export function createView(cv: HTMLCanvasElement): View {
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');
  const v: View = { cv, ctx, W: 0, H: 0, touch: matchMedia('(pointer:coarse)').matches, cam: { x: 0, y: 0, z: 1, sp: 0, shake: 0, ox: 0, oy: 0, init: false } };
  const resize = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    v.W = innerWidth; v.H = innerHeight;
    cv.width = v.W * dpr; cv.height = v.H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  addEventListener('resize', resize);
  resize();
  return v;
}

export const toScreen = (v: View, x: number, y: number): [number, number] => [
  (x - v.cam.x) * v.cam.z + v.W / 2 + v.cam.ox,
  (y - v.cam.y) * v.cam.z + v.H / 2 + v.cam.oy,
];

export function updateCamera(v: View, p: Ship | undefined, dt: number): void {
  const c = v.cam;
  c.shake = Math.max(0, c.shake - c.shake * CAMERA.shakeDecay * dt - dt);
  c.ox = (Math.random() - 0.5) * c.shake * 2;
  c.oy = (Math.random() - 0.5) * c.shake * 2;
  if (!p) return;
  const base = cl(Math.min(v.W, v.H) / CAMERA.baseDiv, 0.55, 1.3);
  const sp = Math.hypot(p.vx, p.vy);
  c.sp += (sp - c.sp) * Math.min(1, dt * CAMERA.speedFollow);
  const tx = p.x + p.vx * CAMERA.lookAhead, ty = p.y + p.vy * CAMERA.lookAhead;
  const zt = base * cl(1.05 - c.sp * CAMERA.zoomPerSpeed, CAMERA.minZoom, 1.05);
  if (!c.init) { c.x = tx; c.y = ty; c.z = zt; c.init = true; }
  const f = Math.min(1, dt * CAMERA.follow);
  c.x += (tx - c.x) * f;
  c.y += (ty - c.y) * f;
  c.z += (zt - c.z) * Math.min(1, dt * CAMERA.zoomFollow);
}
