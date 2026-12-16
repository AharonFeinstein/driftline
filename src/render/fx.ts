// Cosmetic particles. Never part of the sim: built from sim events on each client.
import { TAU } from '../sim/math';
import { SHIPS } from '../sim/tuning';
import type { Ship, SimEvent, World } from '../sim/types';
import { addBreach, addScar, liveryOf, ROCK_ART_FIT, SHIP_ART_SCALE } from './scene';
import { damageSprite, rockSprite, shipSprite } from './shipArt';
import { blob, chunk, pebble, shatter, type Fragment } from './wreck';
import { C, drawGlow } from './draw';
import { toScreen, type View } from './view';
import { maxHull } from '../sim/world';

interface P {
  /** debris: a spinning shard; arc: a shield ripple segment centred on angle `a` */
  kind: 'spark' | 'smoke' | 'ring' | 'flash' | 'debris' | 'arc';
  a?: number;
  spin?: number;
  /** follow this ship (shield ripples stay on the ship) */
  ship?: Ship;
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

/** A tumbling piece of a ship (a cut of its sprite). */
interface Chunk {
  f: Fragment;
  /** draw scale: fighters are drawn bigger than their hit radius */
  sc: number;
  x: number; y: number; vx: number; vy: number;
  a: number; spin: number;
  life: number; max: number;
  /** how much it burns (smoke/sparks per second) */
  burn: number;
}
const MAX_CHUNKS = 90;

/** Capital hull lost per plating chunk breaking away (fraction of max hull). */
const CHUNK_EVERY = 0.1;

export class Fx {
  list: P[] = [];
  chunks: Chunk[] = [];
  /** last hull fraction seen per ship, to break pieces off as damage builds */
  private seen = new Map<number, number>();

  reset(): void { this.list = []; this.chunks = []; this.seen.clear(); }

  /** Launch a fragment cut from a ship at (x, y, a). */
  private fling(f: Fragment, sc: number, x: number, y: number, a: number, vx: number, vy: number, kick: number, life: number, burn: number): void {
    const c = Math.cos(a), n = Math.sin(a), ox = (f.cx * c - f.cy * n) * sc, oy = (f.cx * n + f.cy * c) * sc;
    const d = Math.hypot(ox, oy) || 1, k = kick * (0.6 + Math.random() * 0.8);
    this.chunks.push({
      f, sc, x: x + ox, y: y + oy,
      vx: vx + (ox / d) * k + (Math.random() - 0.5) * kick * 0.4,
      vy: vy + (oy / d) * k + (Math.random() - 0.5) * kick * 0.4,
      a, spin: (Math.random() - 0.5) * (sc > 1 ? 6 : 0.5), life, max: life, burn,
    });
    if (this.chunks.length > MAX_CHUNKS) this.chunks.splice(0, this.chunks.length - MAX_CHUNKS);
  }

  /** A ship breaks apart: its sprite in jagged burning pieces. */
  private breakUp(s: { kind: Ship['kind']; team: number; id: number }, x: number, y: number, a: number, vx: number, vy: number, pid: number): void {
    const k = SHIPS[s.kind], big = k.len !== undefined;
    // a dying ship breaks up from its battle-damaged art when it has some
    const sp = damageSprite(s.kind, s.id) ?? shipSprite(s.kind, liveryOf(s, pid), s.id), sc = big ? 1 : SHIP_ART_SCALE;
    for (const f of shatter(sp, big ? 7 : 4 + Math.floor(Math.random() * 2))) {
      this.fling(f, sc, x, y, a, vx, vy, big ? 22 : 150, big ? 9 + Math.random() * 4 : 1.6 + Math.random() * 1.4, big ? 6 : 10);
    }
  }

  /** A rock bursts: a puff of dust, grit, and pebbles cut from its own art that tumble off and fade. */
  private rockBreak(x: number, y: number, r: number, seed: number, vx: number, vy: number): void {
    this.smoke(x, y, 3 + Math.round(r / 20), vx, vy, r * 0.3, 1.6);
    this.debris(x, y, 10 + Math.round(r / 6), 90 + r, vx, vy, 4);
    this.sparks(x, y, 10, '#e8d8c0', 160, 0.5, vx, vy, 2.5);
    const sp = rockSprite(seed, r, ROCK_ART_FIT);
    if (!sp) return;
    const n = 5 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, d = Math.random() * r * 0.6, pr = r * (0.16 + Math.random() * 0.14);
      const f = pebble(sp, blob(Math.cos(a) * d, Math.sin(a) * d, pr, 7));
      if (f) this.fling(f, 1, x, y, 0, vx, vy, 40 + r * 0.4, 3 + Math.random() * 3, 0);
    }
  }

  /** A plating chunk tears off a capital at ship-frame (ux, uy), leaving a breach. */
  private tearPlate(s: Ship, ux: number, uy: number, r: number, pid: number): void {
    const poly = blob(ux, uy, r);
    const f = chunk(shipSprite(s.kind, liveryOf(s, pid), s.id), poly);
    addBreach(s, poly);
    if (!f) return;
    this.fling(f, 1, s.x, s.y, s.a, s.vx, s.vy, 45, 7 + Math.random() * 3, 5);
    const c = Math.cos(s.a), n = Math.sin(s.a), wx = s.x + ux * c - uy * n, wy = s.y + ux * n + uy * c;
    this.add({ kind: 'flash', x: wx, y: wy, vx: 0, vy: 0, life: 0.3, size: r * 3, grow: 0, c: '#ffcf8a' });
    this.sparks(wx, wy, 18, '#ffcf8a', 220, 1, s.vx, s.vy, 3);
    this.debris(wx, wy, 6, 160, s.vx, s.vy, 6);
    this.smoke(wx, wy, 6, s.vx, s.vy, 24, 2);
  }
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

  /** Shrapnel: short spinning shards, some still glowing hot. */
  debris(x: number, y: number, n: number, speed: number, vx = 0, vy = 0, size = 4): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, s = speed * (0.3 + Math.random() * 0.7);
      this.add({ kind: 'debris', x, y, vx: vx * 0.6 + Math.cos(a) * s, vy: vy * 0.6 + Math.sin(a) * s, life: 0.5 + Math.random() * 0.9, size: size * (0.5 + Math.random()), grow: 0, c: Math.random() < 0.4 ? '#ffb070' : '#59606c', a: Math.random() * TAU, spin: (Math.random() - 0.5) * 18 });
    }
  }

  /** Visual weight of a hit scales with its damage. */
  private impact(e: { x: number; y: number; id: number; dmg: number }, w: World | undefined, pid: number, v: View): void {
    const ship = w?.ships.find((s) => s.id === e.id);
    const k = Math.min(1, e.dmg / 20), dot = e.dmg < 6; // beams hit every step for a few points: keep those light
    const vx = ship?.vx ?? 0, vy = ship?.vy ?? 0;
    if (dot) {
      this.sparks(e.x, e.y, 2, '#ffd0a0', 220, 0.35, vx, vy, 2.5);
      if (Math.random() < 0.15) this.smoke(e.x, e.y, 1, vx, vy, 10, 0.9);
      if (ship && SHIPS[ship.kind].len !== undefined && Math.random() < 0.06) addScar(ship, e.x, e.y, 10 + Math.random() * 8);
    } else {
      this.add({ kind: 'flash', x: e.x, y: e.y, vx: vx * 0.5, vy: vy * 0.5, life: 0.09 + k * 0.06, size: 16 + e.dmg * 1.2, grow: 0, c: '#fff0d0' });
      this.sparks(e.x, e.y, 6 + Math.round(e.dmg * 0.6), '#ffb36b', 200 + k * 160, 0.5, vx, vy, 2.6);
      this.sparks(e.x, e.y, 3, '#ffffff', 120, 0.2, vx, vy, 2);
      this.debris(e.x, e.y, 1 + Math.round(k * 3), 140 + k * 120, vx, vy, 3 + k * 3);
      this.smoke(e.x, e.y, 1 + Math.round(k * 2), vx, vy, 8 + k * 10, 1.1);
      if (ship && SHIPS[ship.kind].len !== undefined) addScar(ship, e.x, e.y, 8 + e.dmg * 0.9);
    }
    if (e.id === pid) v.cam.shake = Math.min(10, v.cam.shake + e.dmg * 0.4);
  }

  fromEvents(ev: SimEvent[], pid: number, v: View, w?: World): void {
    for (const e of ev) {
      switch (e.t) {
        case 'fire':
        {
          // muzzle flash rides with the ship, so it stays on the barrel tip at speed
          const sh = w?.ships.find((o) => o.id === e.id);
          this.add({ kind: 'flash', x: e.x, y: e.y, vx: sh?.vx ?? 0, vy: sh?.vy ?? 0, life: 0.06, size: 10, grow: 0, c: e.team ? C.ho : C.fr });
        }
          break;
        case 'hit':
          this.impact(e, w, pid, v);
          break;
        case 'shd': {
          // a ripple across the face of the shield bubble that took it, plus a spit of blue sparks
          const ship = w?.ships.find((s) => s.id === e.id);
          if (ship) {
            const a = Math.atan2(e.y - ship.y, e.x - ship.x), R = SHIPS[ship.kind].r * SHIP_ART_SCALE + 8;
            this.add({ kind: 'arc', x: ship.x, y: ship.y, vx: 0, vy: 0, life: 0.35, size: R, grow: 6, c: C.shield, a, ship });
            this.add({ kind: 'arc', x: ship.x, y: ship.y, vx: 0, vy: 0, life: 0.22, size: R + 3, grow: 10, c: '#e8f8ff', a, ship });
          } else this.add({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.22, size: 10, grow: 50, c: C.shield });
          this.sparks(e.x, e.y, 5, '#bfe8ff', 160, 0.3, ship?.vx ?? 0, ship?.vy ?? 0, 2.2);
          if (e.id === pid) v.cam.shake = Math.min(6, v.cam.shake + e.dmg * 0.15);
          break;
        }
        case 'bump':
          this.sparks(e.x, e.y, 14, '#ffd9a0', 160, 0.5);
          if (e.id === pid) v.cam.shake = Math.min(12, v.cam.shake + e.v * 0.05);
          break;
        case 'subDown': {
          const s = w?.ships.find((o) => o.name === e.ship && !o.dead);
          if (s) {
            const c = Math.cos(s.a), n = Math.sin(s.a), dx = e.x - s.x, dy = e.y - s.y;
            this.tearPlate(s, dx * c + dy * n, -dx * n + dy * c, 34 + Math.random() * 16, pid);
          }
          // a tight blast: flash, a fast small shock ring, sparks and lingering smoke (no screen-filling rings)
          this.add({ kind: 'flash', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.3, size: 75, grow: 0, c: '#ffcf8a' });
          this.sparks(e.x, e.y, 34, '#ffcf8a', 240, 0.9, 0, 0, 2.6);
          this.smoke(e.x, e.y, 18, 0, 0, 26, 2.6);
          this.add({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.35, size: 14, grow: 120, c: '#ffb07a' });
          v.cam.shake = Math.min(10, v.cam.shake + (e.by === pid ? 6 : 2));
          break;
        }
        case 'arrive':
          this.add({ kind: 'flash', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.5, size: 260, grow: 0, c: '#bcd6ff' });
          this.add({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.8, size: 60, grow: 400, c: '#bcd6ff' });
          break;
        case 'boom': {
          this.breakUp(e, e.x, e.y, e.a, e.vx, e.vy, pid);
          this.seen.delete(e.id);
          if (SHIPS[e.kind].len) {
            // capital ships: a chain of blasts along the hull, then one big flash
            const len = SHIPS[e.kind].len!;
            for (let i = 0; i < 7; i++) {
              const o = (Math.random() - 0.5) * len, a = Math.random() * 6.283, d = Math.random() * len * 0.15;
              const x = e.x + o * Math.cos(a) + d, y = e.y + o * Math.sin(a) + d;
              this.sparks(x, y, 24, '#ffcf8a', 300, 1.4, e.vx, e.vy, 3.5);
              this.smoke(x, y, 8, e.vx, e.vy, 50, 2.6);
            }
            this.add({ kind: 'flash', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.7, size: len * 1.3, grow: 0, c: '#ffe2b0' });
            this.add({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 1.2, size: len * 0.3, grow: 600, c: e.team ? '#ff7a5c' : C.fr });
            v.cam.shake = Math.min(18, v.cam.shake + 12);
            break;
          }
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
        case 'rockBreak':
          this.rockBreak(e.x, e.y, e.r, e.seed, e.vx, e.vy);
          break;
        case 'rock':
          this.sparks(e.x, e.y, 5, '#d8c8b0', 90, 0.35);
          this.add({ kind: 'flash', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.12, size: 14, grow: 0, c: '#ffe8c8' });
          break;
        case 'pop':
          this.add({ kind: 'flash', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.2, size: 40, grow: 0, c: C.mg });
          this.sparks(e.x, e.y, 10, '#ff8fc6', 140, 0.5);
          break;
      }
    }
  }

  /** Continuous emitters: missile smoke and thruster puffs. */
  emit(w: World, pid = -1): void {
    for (const s of w.ships) {
      const k = SHIPS[s.kind], frac = Math.max(0, s.hull / maxHull(s)), last = this.seen.get(s.id) ?? 1;
      if (k.len !== undefined) {
        // every CHUNK_EVERY of hull lost, a slab of plating tears away near the hull's edge
        if (Math.floor(frac / CHUNK_EVERY) < Math.floor(last / CHUNK_EVERY) && frac > 0) {
          const t = Math.random() * TAU, along = Math.cos(t) * k.len * 0.4, side = Math.sin(t) * k.wid! * 0.38;
          this.tearPlate(s, along, side, 26 + Math.random() * 22, pid);
        }
      } else if (last > 0.5 && frac <= 0.5 && frac > 0) {
        // a fighter at half hull sheds a piece: a small chip off its sprite spins away
        const sp = shipSprite(s.kind, liveryOf(s, pid), s.id), side = Math.random() < 0.5 ? -1 : 1;
        const f = chunk(sp, blob(-sp.ex * 0.2, side * sp.ey * 0.6, sp.ey * 0.35, 7));
        if (f) this.fling(f, SHIP_ART_SCALE, s.x, s.y, s.a, s.vx, s.vy, 120, 1.4, 8);
        this.sparks(s.x, s.y, 12, '#ffb36b', 220, 0.6, s.vx, s.vy, 2.6);
      }
      this.seen.set(s.id, frac);
    }
    for (const m of w.shots) if (m.k === 'm') this.smoke(m.x, m.y, 1, 0, 0, 3, 0.7);
    // badly damaged parts smoke (destroyed ones too, thinning out)
    for (const s of w.ships) for (const p of s.subs ?? []) {
      const f = p.hp / p.max;
      if (f < 0.4 && Math.random() < (f <= 0 ? 0.08 : 0.18)) {
        const c = Math.cos(s.a), n = Math.sin(s.a);
        this.smoke(s.x + p.ox * c - p.oy * n, s.y + p.ox * n + p.oy * c, 1, s.vx, s.vy, p.r * 0.35, 1.8);
      }
    }
    for (const s of w.ships) {
      const fx = Math.cos(s.a), fy = Math.sin(s.a), r = SHIPS[s.kind].r;
      const k = SHIPS[s.kind];
      if (k.len === undefined) {
        const hurt = 1 - s.hull / maxHull(s);
        // past half damage a fighter trails smoke; past three quarters it's burning
        if (hurt > 0.5 && Math.random() < hurt * 0.6) this.smoke(s.x - fx * r * 0.5, s.y - fy * r * 0.5, 1, s.vx * 0.5, s.vy * 0.5, 4 + hurt * 5, 1.2);
        if (hurt > 0.75 && Math.random() < 0.5) this.add({ kind: 'spark', x: s.x + (Math.random() - 0.5) * r, y: s.y + (Math.random() - 0.5) * r, vx: s.vx * 0.7, vy: s.vy * 0.7, life: 0.3, size: 3.5, grow: 0, c: '#ff8a3a' });
      }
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
    for (const c of this.chunks) {
      const [x, y] = toScreen(v, c.x, c.y), f = c.f, s = z * c.sc;
      if (x < -400 || y < -400 || x > v.W + 400 || y > v.H + 400) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(c.a);
      ctx.scale(s, s);
      ctx.globalAlpha = Math.min(1, c.life / 0.8);
      ctx.drawImage(f.img, f.bx - f.cx, f.by - f.cy, f.bw, f.bh);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (dt > 0) {
      for (const c of this.chunks) {
        c.life -= dt; c.x += c.vx * dt; c.y += c.vy * dt; c.a += c.spin * dt;
        // burning pieces trail smoke and the odd spark, dying down as they cool
        const heat = c.life / c.max;
        if (Math.random() < c.burn * heat * dt) this.smoke(c.x, c.y, 1, c.vx, c.vy, 6 + c.f.bw * c.sc * 0.12, 1.2);
        if (Math.random() < c.burn * heat * dt * 0.8) this.add({ kind: 'spark', x: c.x, y: c.y, vx: c.vx, vy: c.vy, life: 0.3, size: 3, grow: 0, c: '#ff8a3a' });
      }
      this.chunks = this.chunks.filter((c) => c.life > 0);
    }
    // smoke first, normal blending
    for (const p of this.list) {
      if (p.kind !== 'smoke') continue;
      const a = p.life / p.max, [x, y] = toScreen(v, p.x, p.y);
      ctx.fillStyle = `rgba(70,74,86,${a * 0.35})`;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1, (p.size + p.grow * (1 - a)) * z), 0, TAU);
      ctx.fill();
    }
    // debris: dark shards (normal blending), hot ones get a glow below
    for (const p of this.list) {
      if (p.kind !== 'debris') continue;
      const a = p.life / p.max, [x, y] = toScreen(v, p.x, p.y), L = Math.max(1.5, p.size * z);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(p.a ?? 0);
      ctx.globalAlpha = Math.min(1, a * 1.6);
      ctx.fillStyle = p.c;
      ctx.beginPath(); ctx.moveTo(L, 0); ctx.lineTo(-L * 0.6, L * 0.45); ctx.lineTo(-L * 0.3, -L * 0.5); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.list) {
      if (p.kind === 'smoke') continue;
      if (p.kind === 'arc') {
        const a = p.life / p.max, sx = p.ship ? p.ship.x : p.x, sy = p.ship ? p.ship.y : p.y, [x, y] = toScreen(v, sx, sy);
        ctx.strokeStyle = p.c;
        ctx.globalAlpha = a;
        ctx.lineWidth = 3 * a + 1;
        ctx.beginPath(); ctx.arc(x, y, (p.size + p.grow * (1 - a)) * z, (p.a ?? 0) - 0.75, (p.a ?? 0) + 0.75); ctx.stroke();
        ctx.globalAlpha = 1;
        continue;
      }
      if (p.kind === 'debris' && p.c !== '#ffb070') continue;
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
        if (p.spin) p.a = (p.a ?? 0) + p.spin * dt;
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
