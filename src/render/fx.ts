// Cosmetic particles. Never part of the sim: built from sim events on each client.
import { TAU } from '../sim/math';
import { SHIPS } from '../sim/tuning';
import type { SimEvent, World } from '../sim/types';
import { C, drawGlow } from './draw';
import { toScreen, type View } from './view';

interface P {
  kind: 'spark' | 'smoke' | 'ring' | 'flash';
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  grow: number;
  c: string;
}

const MAX = 1400;

export class Fx {
  list: P[] = [];

  add(p: Omit<P, 'max'> & { max?: number }): void {
    this.list.push({ ...p, max: p.max ?? p.life });
    if (this.list.length > MAX) this.list.splice(0, this.list.length - MAX);
  }

  sparks(x: number, y: number, n: number, c: string, speed: number, life: number, vx = 0, vy = 0, size = 3): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = Math.random() * speed;
      this.add({ kind: 'spark', x, y, vx: vx * 0.5 + Math.cos(a) * v, vy: vy * 0.5 + Math.sin(a) * v, life: life * (0.4 + Math.random() * 0.6), size: size * (0.6 + Math.random() * 0.8), grow: 0, c });
    }
  }

  smoke(x: number, y: number, n: number, vx: number, vy: number, size: number, life: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = Math.random() * 40;
      this.add({ kind: 'smoke', x, y, vx: vx * 0.3 + Math.cos(a) * v, vy: vy * 0.3 + Math.sin(a) * v, life: life * (0.6 + Math.random() * 0.4), size: size * (0.6 + Math.random() * 0.6), grow: size * 1.2, c: '' });
    }
  }

  fromEvents(ev: SimEvent[], pid: number, v: View): void {
    for (const e of ev) {
      switch (e.t) {
        case 'fire':
          this.add({ kind: 'flash', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.06, size: 10, grow: 0, c: e.team ? C.ho : C.fr });
          break;
        case 'hit':
          this.sparks(e.x, e.y, 8, '#ffb36b', 180, 0.45);
          if (e.id === pid) v.cam.shake = Math.min(10, v.cam.shake + e.dmg * 0.4);
          break;
        case 'shd':
          this.add({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.22, size: 10, grow: 50, c: C.shield });
          if (e.id === pid) v.cam.shake = Math.min(6, v.cam.shake + e.dmg * 0.15);
          break;
        case 'bump':
          this.sparks(e.x, e.y, 14, '#ffd9a0', 160, 0.5);
          if (e.id === pid) v.cam.shake = Math.min(12, v.cam.shake + e.v * 0.05);
          break;
        case 'boom': {
          const r = SHIPS[e.kind].r;
          this.add({ kind: 'flash', x: e.x, y: e.y, vx: e.vx * 0.3, vy: e.vy * 0.3, life: 0.35, size: r * 5, grow: 0, c: '#ffcf8a' });
          this.sparks(e.x, e.y, 26 + r, '#ffcf8a', 280, 1.1, e.vx, e.vy, 3.5);
          this.sparks(e.x, e.y, 10, '#ffffff', 140, 0.5, e.vx, e.vy, 2.5);
          this.smoke(e.x, e.y, 10 + (r >> 1), e.vx, e.vy, r * 0.9, 1.8);
          this.add({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.6, size: r, grow: 240, c: e.team ? '#ff7a5c' : C.fr });
          const p = v.cam;
          p.shake = Math.min(14, p.shake + (e.id === pid ? 14 : 3));
          break;
        }
        case 'dodge': {
          const bx = -Math.cos(e.a), by = -Math.sin(e.a);
          for (let i = 0; i < 12; i++) {
            const sp = 120 + Math.random() * 200, j = (Math.random() - 0.5) * 0.8;
            this.add({ kind: 'spark', x: e.x, y: e.y, vx: (bx * Math.cos(j) - by * Math.sin(j)) * sp, vy: (by * Math.cos(j) + bx * Math.sin(j)) * sp, life: 0.35, size: 3, grow: 0, c: '#bfe8ff' });
          }
          this.add({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.25, size: 12, grow: 70, c: '#bfe8ff' });
          break;
        }
        case 'cm':
          this.sparks(e.x, e.y, 16, '#fff2b0', 220, 0.9, 0, 0, 4);
          break;
        case 'pop':
          this.add({ kind: 'flash', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.2, size: 40, grow: 0, c: C.mg });
          this.sparks(e.x, e.y, 10, '#ff8fc6', 140, 0.5);
          break;
      }
    }
  }

  /** Continuous emitters: missile smoke and thruster puffs. */
  emit(w: World): void {
    for (const m of w.shots) if (m.k === 'm') this.smoke(m.x, m.y, 1, 0, 0, 3, 0.7);
    for (const s of w.ships) {
      const fx = Math.cos(s.a), fy = Math.sin(s.a), r = SHIPS[s.kind].r;
      if (s.tf < -0.1 && Math.random() < -s.tf) {
        for (const side of [-1, 1]) this.add({ kind: 'spark', x: s.x + fx * r * 0.7 - fy * side * r * 0.4, y: s.y + fy * r * 0.7 + fx * side * r * 0.4, vx: s.vx + fx * 160, vy: s.vy + fy * 160, life: 0.18, size: 2.5, grow: 0, c: '#bfe8ff' });
      }
      if (Math.abs(s.ts) > 0.1 && Math.random() < Math.abs(s.ts)) {
        const side = s.ts > 0 ? -1 : 1;
        this.add({ kind: 'spark', x: s.x - fy * side * r * 0.6, y: s.y + fx * side * r * 0.6, vx: s.vx - fy * side * 150, vy: s.vy + fx * side * 150, life: 0.16, size: 2.5, grow: 0, c: '#bfe8ff' });
      }
    }
  }

  draw(v: View, dt: number): void {
    const ctx = v.ctx, z = v.cam.z;
    // smoke first, normal blending
    for (const p of this.list) {
      if (p.kind !== 'smoke') continue;
      const a = p.life / p.max, [x, y] = toScreen(v, p.x, p.y);
      ctx.fillStyle = `rgba(70,74,86,${a * 0.35})`;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1, (p.size + p.grow * (1 - a)) * z), 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.list) {
      if (p.kind === 'smoke') continue;
      const a = p.life / p.max, [x, y] = toScreen(v, p.x, p.y);
      if (p.kind === 'ring') {
        ctx.strokeStyle = p.c;
        ctx.globalAlpha = a;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, (p.size + p.grow * (1 - a)) * z, 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else drawGlow(ctx, p.c, x, y, Math.max(2, p.size * z * (p.kind === 'flash' ? 1 : 1.6)), p.kind === 'flash' ? a : a * 0.9);
    }
    ctx.globalCompositeOperation = 'source-over';
    if (dt > 0) {
      for (const p of this.list) {
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const drag = p.kind === 'smoke' ? 0.97 : 0.985;
        p.vx *= drag;
        p.vy *= drag;
      }
      this.list = this.list.filter((p) => p.life > 0);
    }
  }
}
