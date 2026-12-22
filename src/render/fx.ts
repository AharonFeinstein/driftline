// Cosmetic particles. Never part of the sim: built from sim events on each client.
import { TAU } from '../sim/math';
import { FLAK, JUMP, SHIPS } from '../sim/tuning';
import type { Ship, SimEvent, World } from '../sim/types';
import { addBreach, addHit, addScar, liveryOf, riftAt, SHIP_ART_SCALE } from './scene';
import { damageSprite, rockSprite, shipSprite } from './shipArt';
import { blob, chunk, pebble, shatter, type Fragment } from './wreck';
import { C, drawGlow } from './draw';
import { clearRolls, startRoll, stepRolls } from './roll';
import { toScreen, type View } from './view';
import { maxHull } from '../sim/world';

interface P {
  /**
   * debris: a spinning shard; fire: a solid fireball blob (white-hot, then yellow, orange, dull red) that reads
   * on bright hull metal where an additive glow washes out; shield: a ship's shield shell lighting up where a shot
   * struck it (`shieldHit`)
   */
  kind: 'spark' | 'smoke' | 'ring' | 'flash' | 'debris' | 'fire' | 'shield' | 'rift';
  /** shield: the struck point on the shell and the shell's half-axes, in the ship's frame (m) */
  hx?: number;
  hy?: number;
  sa?: number;
  sb?: number;
  /** shield: a capital's shell traced round its hull art (else an ellipse/circle of half-axes sa, sb) */
  shell?: Shell;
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

  reset(): void { this.list = []; this.pops = []; this.chunks = []; this.seen.clear(); clearRolls(); }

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
    const sp = rockSprite(seed, r);
    if (!sp) return;
    const n = 5 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, d = Math.random() * r * 0.6, pr = r * (0.16 + Math.random() * 0.14);
      const f = pebble(sp, blob(Math.cos(a) * d, Math.sin(a) * d, pr, 7));
      if (f) this.fling(f, 1, x, y, 0, vx, vy, 40 + r * 0.4, 3 + Math.random() * 3, 0);
    }
  }

  /**
   * A plate blows out of a capital at ship-frame (ux, uy): a breach in the hull (the damaged art shows through it)
   * and a small explosion. No sprite chunk flies off: the damage on the hull tells the story (owner: the flung
   * chunks were "the worst looking part").
   */
  private blowOut(s: Ship, ux: number, uy: number, r: number): void {
    addBreach(s, blob(ux, uy, r));
    const c = Math.cos(s.a), n = Math.sin(s.a), wx = s.x + ux * c - uy * n, wy = s.y + ux * n + uy * c;
    // sized to the blast, not the breach: a solid fireball you can see, but the ship stays readable round it
    const b = Math.min(r, 26);
    this.fireball(wx, wy, b * 1.3, 7, 0.75, s.vx, s.vy);
    this.add({ kind: 'flash', x: wx, y: wy, vx: s.vx, vy: s.vy, life: 0.22, size: b * 2.6, grow: 0, c: '#ffd08a' });
    this.add({ kind: 'ring', x: wx, y: wy, vx: s.vx, vy: s.vy, life: 0.35, size: b * 0.4, grow: b * 3.5, c: '#ffb07a' });
    this.sparks(wx, wy, 10, '#ffcf8a', 200, 0.7, s.vx, s.vy, 2.6);
    this.debris(wx, wy, 4, 150, s.vx, s.vy, 4);
    this.smoke(wx, wy, 3 + Math.round(r / 10), s.vx, s.vy, r * 0.8, 2.2);
  }
  add(p: Omit<P, 'max'> & { max?: number }): void {
    this.list.push({ ...p, max: p.max ?? p.life });
    if (this.list.length > MAX) this.list.splice(0, this.list.length - MAX);
  }

  /**
   * A small impact blast of size `b`, picked at random from a few kinds so hits vary: a fire pop, a jet of fire
   * thrown one way, a hot flare that spits sparks, a smoky crump with shrapnel, and now and then a bigger pop with a
   * little shock ring. Size jitters too.
   */
  blast(x: number, y: number, b: number, k: number, vx: number, vy: number): void {
    const r = Math.random(), sz = b * (0.75 + Math.random() * 0.5), life = 0.32 + k * 0.1;
    this.add({ kind: 'flash', x, y, vx, vy, life: 0.07, size: sz * 1.6, grow: 0, c: '#ff9a50' });
    if (r < 0.32) { // pop: a tight cluster of fire
      this.fireball(x, y, sz, 3, life, vx, vy);
      this.sparks(x, y, 3, '#ffb36b', 170, 0.4, vx, vy, 2.4);
    } else if (r < 0.54) { // jet: fire thrown out one way, sparks with it
      const a = Math.random() * TAU, c = Math.cos(a), n = Math.sin(a);
      for (let i = 0; i < 4; i++) {
        const d = sz * i * 0.55, sp = 40 + i * 30;
        this.add({ kind: 'fire', x: x + c * d, y: y + n * d, vx: vx + c * sp, vy: vy + n * sp, life: life * (1 - i * 0.15), size: sz * (0.75 - i * 0.13), grow: sz * 0.4, c: '' });
      }
      for (let i = 0; i < 4; i++) {
        const sa = a + (Math.random() - 0.5) * 0.7, v = 150 + Math.random() * 120;
        this.add({ kind: 'spark', x, y, vx: vx * 0.5 + Math.cos(sa) * v, vy: vy * 0.5 + Math.sin(sa) * v, life: 0.35, size: 2.4, grow: 0, c: '#ffc27a' });
      }
    } else if (r < 0.72) { // flare: one hot blob, a spit of sparks
      this.add({ kind: 'fire', x, y, vx, vy, life: life * 0.8, size: sz * 0.8, grow: sz * 0.5, c: '' });
      this.sparks(x, y, 7, '#ffd29a', 230, 0.45, vx, vy, 2.2);
    } else if (r < 0.9) { // crump: a dull blob, dark smoke and shrapnel
      this.fireball(x, y, sz * 0.8, 2, life * 0.8, vx, vy);
      this.smoke(x, y, 2, vx, vy, sz * 0.9, 1.3);
      this.debris(x, y, 2, 130, vx, vy, 3);
    } else { // now and then a bigger pop with a little shock ring
      this.fireball(x, y, sz * 1.35, 4, life * 1.2, vx, vy);
      this.add({ kind: 'ring', x, y, vx, vy, life: 0.25, size: sz * 0.3, grow: sz * 2.6, c: '#ffb07a' });
      this.smoke(x, y, 1, vx, vy, sz, 1.1);
    }
  }

  /** flak going off a moment later round a burst (s from now), so a barrage crackles instead of popping once per shell */
  private pops: { t: number; x: number; y: number; r: number }[] = [];

  /** One flak burst: a hard white-gold flash, a fireball that's gone in a blink, and dirty smoke that hangs there. */
  private flakPop(x: number, y: number, r: number, smoke: boolean): void {
    this.add({ kind: 'flash', x, y, vx: 0, vy: 0, life: 0.13, size: r * 3.4, grow: 0, c: '#ffe2a6' });
    this.add({ kind: 'fire', x, y, vx: 0, vy: 0, life: 0.26 + Math.random() * 0.14, size: r * 0.7, grow: r * 0.9, c: '' });
    if (!smoke) return;
    this.sparks(x, y, 5, '#ffb45c', 330, 0.35, 0, 0, 2.4);
    const a = Math.random() * TAU;
    this.add({ kind: 'smoke', x, y, vx: Math.cos(a) * 12, vy: Math.sin(a) * 12, life: 2 + Math.random() * 1.2, size: r * 0.8, grow: r * 1.7, c: 'flak' });
  }

  /** A fireball: `n` solid fire blobs clustered round (x, y), carried along at (vx, vy). */
  fireball(x: number, y: number, size: number, n: number, life: number, vx = 0, vy = 0): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, d = i ? size * (0.3 + Math.random() * 0.7) : 0, sp = 10 + Math.random() * size * 0.6;
      this.add({ kind: 'fire', x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: vx + Math.cos(a) * sp, vy: vy + Math.sin(a) * sp,
        life: life * (0.6 + Math.random() * 0.5), size: size * (i ? 0.45 + Math.random() * 0.35 : 0.7), grow: size * 0.6, c: '' });
    }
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

  /**
   * Visual weight of a hit scales with its damage. Shields are graded (SHIELD_LEAK): `ab` is the share the shield
   * stopped. That much shows as the shield shell lighting up; the rest as a blast on the hull. So the first shots
   * on a fresh shield splash off it, and as it drains more and more of them burst on the plating.
   */
  private impact(e: { x: number; y: number; id: number; dmg: number; ab?: number; beam?: true }, w: World | undefined, pid: number, v: View): void {
    const ship = w?.ships.find((s) => s.id === e.id);
    // a beam burns every step for a few points: keep those light
    const k = Math.max(0.35, Math.min(1, e.dmg / 20)), dot = !!e.beam, ab = e.ab ?? 0, thru = 1 - ab;
    const vx = ship?.vx ?? 0, vy = ship?.vy ?? 0;
    if (ship && ab > 0.05 && (!dot || Math.random() < 0.2)) this.shieldHit(ship, e.x, e.y, ab, dot ? 0.6 : 1);
    const burst = !dot && Math.random() < thru;
    if (ship && SHIPS[ship.kind].len !== undefined) {
      // capital plating: the hit shows as damage on the hull (scene.ts addHit), not a shower of sparks
      const blow = e.dmg * thru > 0.3 ? addHit(ship, e.x, e.y, e.dmg * thru) : undefined;
      if (burst) {
        // a little explosion on the plating (one of several kinds, so a burst of hits never looks stamped out)
        this.blast(e.x, e.y, (7 + Math.max(9, e.dmg) * 0.35) * (0.7 + 0.3 * thru), k, vx, vy);
        addScar(ship, e.x, e.y, (7 + e.dmg * 0.6) * (0.5 + 0.5 * thru));
      } else if (dot && Math.random() < 0.06 * thru) addScar(ship, e.x, e.y, 10 + Math.random() * 8);
      if (blow) this.blowOut(ship, blow[0], blow[1], 15 + Math.random() * 12);
      return;
    }
    if (dot) {
      if (Math.random() < thru) this.sparks(e.x, e.y, 2, '#ffd0a0', 220, 0.35, vx, vy, 2.5);
      if (Math.random() < 0.15 * thru) this.smoke(e.x, e.y, 1, vx, vy, 10, 0.9);
    } else if (burst) {
      // fighters: a small explosion on the hull too (no white disc)
      this.blast(e.x, e.y, 5 + e.dmg * 0.3, k, vx, vy);
      this.debris(e.x, e.y, 1 + Math.round(k * 3), 140 + k * 120, vx, vy, 3 + k * 3);
      this.smoke(e.x, e.y, 1 + Math.round(k * 2), vx, vy, 8 + k * 10, 1.1);
    }
    if (e.id === pid) v.cam.shake = Math.min(10, v.cam.shake + e.dmg * (0.15 + 0.25 * thru));
  }

  /**
   * A shot splashing off a shield: the shell round the ship (an ellipse hugging a capital's hull, a circle round a
   * fighter) lights up from the struck point, with a hex lattice glowing through it and a ripple running out
   * across it. `str` (0..1) is how much of the hit the shield stopped.
   */
  shieldHit(ship: Ship, x: number, y: number, str: number, life = 1): void {
    const K = SHIPS[ship.kind], cap = K.len !== undefined, shell = cap ? shellOf(ship) : undefined;
    const sa = cap ? K.len! / 2 + 30 : K.r * SHIP_ART_SCALE + 8, sb = cap ? K.wid! / 2 + 30 : sa;
    const c = Math.cos(ship.a), n = Math.sin(ship.a), dx = x - ship.x, dy = y - ship.y;
    let lx = dx * c + dy * n, ly = -dx * n + dy * c;
    if (shell) { // onto the traced shell, along the line from the ship's centre
      const an = Math.atan2(ly, lx), rr = shellR(shell, an);
      lx = Math.cos(an) * rr; ly = Math.sin(an) * rr;
    } else {
      const e = Math.hypot(lx / sa, ly / sb);
      if (e < 1e-3) { lx = sa; ly = 0; } else { lx /= e; ly /= e; } // onto the shell
    }
    // a few at once per ship at most: a stream of hits keeps the newest
    const mine = this.list.filter((p) => p.kind === 'shield' && p.ship === ship);
    if (mine.length >= (cap ? 5 : 3)) mine[0].life = 0;
    this.add({ kind: 'shield', x: ship.x, y: ship.y, vx: 0, vy: 0, life: 0.55 * life, size: Math.min(1, 0.35 + str * 0.75), grow: 0, c: '', ship, hx: lx, hy: ly, sa, sb, shell });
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
        case 'shd':
          this.impact(e, w, pid, v);
          break;
        case 'bump':
          this.sparks(e.x, e.y, 14, '#ffd9a0', 160, 0.5);
          if (e.id === pid) v.cam.shake = Math.min(12, v.cam.shake + e.v * 0.05);
          break;
        case 'subDown': {
          const s = w?.ships.find((o) => o.name === e.ship && !o.dead);
          if (s) {
            const c = Math.cos(s.a), n = Math.sin(s.a), dx = e.x - s.x, dy = e.y - s.y;
            this.blowOut(s, dx * c + dy * n, -dx * n + dy * c, 34 + Math.random() * 16);
          }
          // the blast itself is blowOut's; just sparks and lingering smoke on top
          this.sparks(e.x, e.y, 12, '#ffcf8a', 240, 0.9, 0, 0, 2.6);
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
              this.fireball(x, y, 55 + Math.random() * 35, 7, 1.1, e.vx, e.vy);
              this.sparks(x, y, 12, '#ffcf8a', 300, 1.4, e.vx, e.vy, 3.5);
              this.smoke(x, y, 8, e.vx, e.vy, 50, 2.6);
            }
            this.add({ kind: 'flash', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.7, size: len * 1.3, grow: 0, c: '#ffe2b0' });
            this.add({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 1.2, size: len * 0.3, grow: 600, c: e.team ? '#ff7a5c' : C.fr });
            v.cam.shake = Math.min(18, v.cam.shake + 12);
            break;
          }
          const r = SHIPS[e.kind].r;
          this.fireball(e.x, e.y, r * 1.6, 6, 0.6, e.vx * 0.5, e.vy * 0.5);
          this.add({ kind: 'flash', x: e.x, y: e.y, vx: e.vx * 0.3, vy: e.vy * 0.3, life: 0.35, size: r * 6, grow: 0, c: '#ffcf8a' });
          this.sparks(e.x, e.y, 14 + (r >> 1), '#ffcf8a', 280, 1.1, e.vx, e.vy, 3.5);
          this.smoke(e.x, e.y, 10 + (r >> 1), e.vx, e.vy, r * 0.9, 1.8);
          this.add({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.6, size: r, grow: 240, c: e.team ? '#ff7a5c' : C.fr });
          const p = v.cam;
          p.shake = Math.min(14, p.shake + (e.id === pid ? 14 : 3));
          break;
        }
        case 'dodge': {
          // the ship rolls toward the side it's thrown to
          const sh = w?.ships.find((o) => o.id === e.id);
          if (e.id === pid) v.cam.slide = { a: e.a, t: 0, off: 0 };
          if (sh) startRoll(e.id, Math.sin(e.a - sh.a) < 0 ? -1 : 1);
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
        case 'fire':
          if (e.gun === 'battery') this.add({ kind: 'flash', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.08, size: 46, grow: 0, c: '#ffcf80' });
          break;
        case 'flak': {
          // the shell, then a handful of smaller pops crackling round it (inside the radius it really hurts)
          this.flakPop(e.x, e.y, 34 + Math.random() * 22, true);
          for (let i = 0, n = 3 + Math.floor(Math.random() * 3); i < n; i++) {
            const a = Math.random() * TAU, d = FLAK.burst * (0.35 + Math.random() * 0.6);
            this.pops.push({ t: 0.05 + Math.random() * 0.3, x: e.x + Math.cos(a) * d, y: e.y + Math.sin(a) * d, r: 16 + Math.random() * 14 });
          }
          break;
        }
        case 'jump': {
          const len = SHIPS[e.kind].len ?? e.r * 4, wid = SHIPS[e.kind].wid ?? e.r * 2;
          // the tear stands off the ship's stern (coming in) or bow (going out); the ship slides through it (scene.ts
          // drawCapital). Intro cues (no ship) are where they say they are.
          const into = e.phase === 'out', off = e.id >= 0 ? riftAt(e.kind, into) : 0, c = Math.cos(e.a), n = Math.sin(e.a), rx = e.x + c * off, ry = e.y + n * off;
          if (e.phase === 'open' || into) {
            this.add({ kind: 'rift', x: rx, y: ry, vx: 0, vy: 0, life: (into ? JUMP.outTime : JUMP.time) + RIFT.close, size: Math.max(wid * 0.72, 110), grow: into ? -1 : 1, c: '', a: e.a + Math.PI / 2 });
          } else {
            // through: the tear snaps shut behind it with a crack of light and a shock ring
            this.add({ kind: 'flash', x: rx, y: ry, vx: 0, vy: 0, life: 0.45, size: wid * 1.5, grow: 0, c: '#cfeaff' });
            this.add({ kind: 'ring', x: rx, y: ry, vx: 0, vy: 0, life: 1.1, size: wid * 0.3, grow: len * 1.2, c: '#9fd8ff' });
            this.add({ kind: 'ring', x: rx, y: ry, vx: 0, vy: 0, life: 0.6, size: wid * 0.2, grow: len * 0.6, c: '#ffffff' });
            // sparks thrown forward along the hull
            for (let i = 0; i < 46; i++) {
              const side = (Math.random() - 0.5) * wid * 1.2, sp = 150 + Math.random() * 750;
              this.add({ kind: 'spark', x: rx - n * side, y: ry + c * side, vx: c * sp - n * side * 0.4, vy: n * sp + c * side * 0.4, life: 0.4 + Math.random() * 0.8, size: 3 + Math.random() * 4, grow: 0, c: '#bfe8ff' });
            }
            v.cam.shake = Math.min(16, v.cam.shake + 8);
          }
          break;
        }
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
        // painted capitals (no damage art, so no hit wounds): every CHUNK_EVERY of hull lost, a plate blows out
        if (!damageSprite(s.kind, s.id) && Math.floor(frac / CHUNK_EVERY) < Math.floor(last / CHUNK_EVERY) && frac > 0) {
          const t = Math.random() * TAU, along = Math.cos(t) * k.len * 0.4, side = Math.sin(t) * k.wid! * 0.38;
          this.blowOut(s, along, side, 26 + Math.random() * 22);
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
      if (p.c) { // flak smoke
        const r = Math.max(1, (p.size + p.grow * (1 - a)) * z) * 1.5;
        ctx.globalAlpha = Math.min(1, a * 1.2) * 0.8; ctx.drawImage(puff(), x - r, y - r, r * 2, r * 2); ctx.globalAlpha = 1;
        continue;
      }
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
    // fireballs: solid, normal blending, colour by age, swelling as they burn out
    for (const p of this.list) {
      if (p.kind !== 'fire') continue;
      const a = p.life / p.max, [x, y] = toScreen(v, p.x, p.y), r = Math.max(1.5, (p.size + p.grow * (1 - a)) * z);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const core = a > 0.75 ? '255,250,225' : a > 0.5 ? '255,214,120' : a > 0.25 ? '255,140,50' : '170,60,30';
      g.addColorStop(0, `rgba(${core},${Math.min(1, a * 1.8)})`);
      g.addColorStop(0.55, `rgba(255,${a > 0.5 ? 150 : 90},40,${a * 0.85})`);
      g.addColorStop(1, 'rgba(120,40,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.list) {
      if (p.kind === 'smoke') continue;
      if (p.kind === 'fire') { // a hot halo round each fireball while it's young
        const a = p.life / p.max;
        if (a > 0.4) { const [x, y] = toScreen(v, p.x, p.y); drawGlow(ctx, '#ff9a40', x, y, (p.size + p.grow * (1 - a)) * z * 2.2, (a - 0.4) * 0.9); }
        continue;
      }
      if (p.kind === 'shield' && p.ship) {
        drawShieldHit(ctx, v, p, z);
        continue;
      }
      if (p.kind === 'rift') { drawRift(ctx, v, p, z); continue; }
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
      stepRolls(dt);
      for (const q of this.pops) if ((q.t -= dt) <= 0) this.flakPop(q.x, q.y, q.r, false);
      this.pops = this.pops.filter((q) => q.t > 0);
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

/** A capital's shield shell: its hull silhouette (from the art), grown outwards and smoothed, as a star polygon. */
interface Shell { path: Path2D; r: Float32Array; big: number }
const SHELL = { bins: 160, pad: 22, minAlpha: 90 };
const shells = new WeakMap<object, Shell>();

/** Jump tears: s to rip open and to snap shut; `flick`: how often the lightning along it changes (1/s). */
const RIFT = { open: 0.28, close: 0.45, flick: 22 };

/**
 * A jump tear, seen edge on: a slit of white light across the ship's path, as wide as the ship, with lightning crawling
 * along it, a blue haze round it and light spilling out ahead. It rips open from a point and snaps shut to one. `p.size`:
 * half its width (m); `p.grow`: which way the light spills (1 = the ship's heading). Additive.
 */
function drawRift(ctx: CanvasRenderingContext2D, v: View, p: P, z: number): void {
  const [x, y] = toScreen(v, p.x, p.y), age = p.max - p.life;
  const open = Math.min(1, age / RIFT.open), shut = Math.min(1, p.life / RIFT.close), wide = (1 - (1 - open) ** 3) * shut * shut;
  const L = p.size * z * wide, thick = p.size * z * 0.09 * (0.8 + 0.2 * Math.sin(age * 47)) * (0.4 + 0.6 * shut), hot = shut < 1 ? 1.25 : 1;
  if (p.size * z < 2) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(p.a ?? 0);
  // haze
  ctx.save(); ctx.scale(1, 0.42); drawGlow(ctx, '#3f8dff', 0, 0, L * 1.55 + thick, 0.6); ctx.restore();
  // light spilling out of it, ahead of the ship (local -y is its heading)
  if (L > 1) {
    const f = -p.grow;
    ctx.save();
    ctx.beginPath(); ctx.rect(-L * 3, f > 0 ? 0 : -L * 3, L * 6, L * 3); ctx.clip();
    ctx.scale(1, 1.25);
    drawGlow(ctx, '#4f9dff', 0, 0, L * 1.5, 0.55);
    ctx.restore();
  }
  // the slit: a blue lens, a white one inside
  for (const [k, c] of [[2.1, 'rgba(70,150,255,.5)'], [1, 'rgba(170,220,255,.9)'], [0.5, '#ffffff']] as const) {
    const h = thick * k * hot * 2;
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.moveTo(-L * 1.06, 0); ctx.quadraticCurveTo(0, -h, L * 1.06, 0); ctx.quadraticCurveTo(0, h, -L * 1.06, 0); ctx.fill();
  }
  // lightning along it
  const tick = Math.floor(age * RIFT.flick), rand = (i: number) => { const q = Math.sin((tick * 37 + i) * 12.9898) * 43758.5453; return q - Math.floor(q); };
  ctx.lineJoin = 'round';
  for (let b = 0; b < 4; b++) {
    ctx.strokeStyle = b % 2 ? 'rgba(190,230,255,.8)' : 'rgba(110,180,255,.7)';
    ctx.lineWidth = Math.max(0.8, thick * 0.16);
    ctx.beginPath();
    for (let i = 0; i <= 12; i++) {
      const u = i / 12, arch = Math.sin(u * Math.PI), yy = (rand(b * 50 + i) - 0.5) * thick * 6 * arch;
      if (i) ctx.lineTo((u * 2 - 1) * L * 1.08, yy); else ctx.moveTo(-L * 1.08, 0);
    }
    ctx.stroke();
  }
  drawGlow(ctx, '#e8f6ff', 0, 0, (thick * 5 + L * 0.35) * (shut < 1 ? 1.3 : 1), 0.75 * Math.min(1, shut * 1.5));
  ctx.restore();
}

/** A soft, lumpy puff of flak smoke (painted once), so the smoke hanging in a barrage isn't a field of discs. */
let puffArt: HTMLCanvasElement | undefined;
function puff(): HTMLCanvasElement {
  if (puffArt) return puffArt;
  const cv = document.createElement('canvas'); cv.width = cv.height = 96;
  const cx = cv.getContext('2d')!;
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4, d = i ? 9 + (i % 4) * 5 : 0, r = 24 - (i % 3) * 4, x = 48 + Math.cos(a) * d, y = 48 + Math.sin(a) * d, g = cx.createRadialGradient(x, y, 0, x, y, r);
    const l = 130 + (i % 4) * 14;
    g.addColorStop(0, `rgba(${l + 22},${l},${l - 24},.42)`); g.addColorStop(1, `rgba(${l + 22},${l},${l - 24},0)`);
    cx.fillStyle = g; cx.fillRect(0, 0, 96, 96);
  }
  return (puffArt = cv);
}

/** The traced shell for a capital's current hull sprite (traced once per sprite, cached). */
function shellOf(ship: Ship): Shell | undefined {
  const sp = shipSprite(ship.kind, liveryOf(ship, -1), ship.id), hit = shells.get(sp);
  if (hit) return hit;
  const W = 240, H = Math.max(8, Math.round((W * sp.ey) / sp.ex));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  if (!cx) return undefined;
  cx.drawImage(sp.img, 0, 0, W, H);
  let data: Uint8ClampedArray;
  try { data = cx.getImageData(0, 0, W, H).data; } catch { return undefined; }
  const n = SHELL.bins, r = new Float32Array(n);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    if (data[(j * W + i) * 4 + 3] < SHELL.minAlpha) continue;
    const x = ((i + 0.5) / W) * 2 * sp.ex - sp.ex, y = ((j + 0.5) / H) * 2 * sp.ey - sp.ey;
    const b = Math.floor(((Math.atan2(y, x) + Math.PI) / TAU) * n) % n, d = Math.hypot(x, y);
    if (d > r[b]) r[b] = d;
  }
  if (!r.some((v) => v > 0)) return undefined;
  // grow round each bin's neighbours (so the shell clears the hull's corners), then smooth, then pad
  const grown = new Float32Array(n), out = new Float32Array(n);
  for (let b = 0; b < n; b++) { let m = 0; for (let k = -3; k <= 3; k++) m = Math.max(m, r[(b + k + n) % n]); grown[b] = m; }
  for (let b = 0; b < n; b++) { let t = 0; for (let k = -3; k <= 3; k++) t += grown[(b + k + n) % n]; out[b] = t / 7 + SHELL.pad; }
  const path = new Path2D();
  for (let b = 0; b < n; b++) {
    const an = ((b + 0.5) / n) * TAU - Math.PI;
    if (b) path.lineTo(Math.cos(an) * out[b], Math.sin(an) * out[b]); else path.moveTo(Math.cos(an) * out[b], Math.sin(an) * out[b]);
  }
  path.closePath();
  const sh = { path, r: out, big: Math.max(...out) };
  shells.set(sp, sh);
  return sh;
}

/** The shell's radius at angle `an` (ship frame), between bins. */
function shellR(sh: Shell, an: number): number {
  const n = sh.r.length, f = ((an + Math.PI) / TAU) * n - 0.5, b = Math.floor(f), t = f - b;
  return sh.r[(b + n) % n] * (1 - t) + sh.r[(b + 1 + n) % n] * t;
}

/**
 * The shield shell lighting up (Star Trek-like): a glow spreading from the struck point across the shell, a
 * hex lattice showing through it, a ripple ring running outwards and the shell's rim catching the light; all in
 * the ship's frame, clipped to the shell, so it rides along and turns with the ship.
 */
function drawShieldHit(ctx: CanvasRenderingContext2D, v: View, p: P, z: number): void {
  const ship = p.ship!, t = 1 - p.life / p.max, a = (1 - t) * p.size, px = 1 / z; // px: one screen pixel, in m
  const sh = p.shell, hx = p.hx!, hy = p.hy!, big = sh ? sh.big : Math.max(p.sa!, p.sb!);
  const R = Math.min(big * 1.2, (0.25 + t * 0.9) * Math.max(big * 0.55, 60));
  if (R * z < 1) return;
  const [x, y] = toScreen(v, ship.x, ship.y);
  const shellPath = (): void => { ctx.beginPath(); ctx.ellipse(0, 0, p.sa!, p.sb!, 0, 0, TAU); };
  ctx.save();
  ctx.translate(x, y); ctx.rotate(ship.a); ctx.scale(z, z);
  ctx.save();
  if (sh) ctx.clip(sh.path); else { shellPath(); ctx.clip(); }
  // normal blending: an additive glow vanishes on the bright chrome hulls
  // the glow, brightest at the struck point
  const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, R);
  g.addColorStop(0, `rgba(215,245,255,${0.75 * a})`);
  g.addColorStop(0.18, `rgba(120,200,255,${0.45 * a})`);
  g.addColorStop(0.6, `rgba(60,130,255,${0.14 * a})`);
  g.addColorStop(1, 'rgba(40,90,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(hx - R, hy - R, 2 * R, 2 * R);
  // hex lattice, fading out with the glow
  const hs = big > 100 ? 20 : 4.5;
  if (hs * z > 3 && hs * 3 < R * 2) {
    const lg = ctx.createRadialGradient(hx, hy, 0, hx, hy, R * 0.9);
    lg.addColorStop(0, `rgba(190,235,255,${0.8 * a})`);
    lg.addColorStop(1, 'rgba(120,190,255,0)');
    ctx.strokeStyle = lg; ctx.lineWidth = Math.max(0.7 * px, hs * 0.07);
    ctx.beginPath();
    const w = hs * Math.sqrt(3), rows = Math.ceil(R / (hs * 1.5)) + 1, cols = Math.ceil(R / w) + 1;
    const r0 = Math.round(hy / (hs * 1.5)), c0 = Math.round(hx / w);
    for (let r = r0 - rows; r <= r0 + rows; r++) {
      const cy = r * hs * 1.5, off = (r & 1) * w / 2;
      for (let q = c0 - cols; q <= c0 + cols; q++) {
        const cx = q * w + off;
        if ((cx - hx) ** 2 + (cy - hy) ** 2 > R * R) continue;
        for (let i = 0; i < 6; i++) {
          const an = Math.PI / 6 + (i * Math.PI) / 3, qx = cx + Math.cos(an) * hs, qy = cy + Math.sin(an) * hs;
          if (i === 0) ctx.moveTo(qx, qy); else ctx.lineTo(qx, qy);
        }
        ctx.closePath();
      }
    }
    ctx.stroke();
  }
  // the ripple running out across the shell
  ctx.strokeStyle = `rgba(200,240,255,${0.7 * a})`;
  ctx.lineWidth = Math.max(1.2 * px, 3 * (1 - t));
  ctx.beginPath(); ctx.arc(hx, hy, R * 0.85, 0, TAU); ctx.stroke();
  // white-hot core
  const cr = Math.max(6 * px, 18 * (1 - t * 0.5));
  const cg = ctx.createRadialGradient(hx, hy, 0, hx, hy, cr);
  cg.addColorStop(0, `rgba(255,255,255,${0.9 * a})`);
  cg.addColorStop(1, 'rgba(160,220,255,0)');
  ctx.fillStyle = cg;
  ctx.fillRect(hx - cr, hy - cr, 2 * cr, 2 * cr);
  ctx.restore();
  // the shell's rim catching the light near the struck point
  const rg = ctx.createRadialGradient(hx, hy, 0, hx, hy, R * 1.3);
  rg.addColorStop(0, `rgba(200,240,255,${0.9 * a})`);
  rg.addColorStop(1, 'rgba(100,180,255,0)');
  ctx.strokeStyle = rg; ctx.lineWidth = Math.max(1.5 * px, 2.5);
  ctx.lineJoin = 'round';
  if (sh) ctx.stroke(sh.path); else { shellPath(); ctx.stroke(); }
  ctx.restore();
}
