import { describe, expect, it } from 'vitest';
import { aimHelp, assist, ASSIST, newAssist, pickTarget } from '../src/input/assist';
import { cl } from '../src/sim/math';
import { CONVERGE } from '../src/sim/tuning';
import { STEP, step } from '../src/sim/step';
import type { Command, Shot } from '../src/sim/types';
import { createWorld, spawnShip } from '../src/sim/world';

const arena = () => { const w = createWorld(); w.planet.gm = 0; w.planet.x = 1e6; return w; };

describe('gun convergence', () => {
  const bolts = (w: ReturnType<typeof arena>, id: number) => w.shots.filter((s: Shot) => s.o === id);
  it('the two wing guns angle in so their bolts cross on the nose line at the target range', () => {
    for (const range of [300, 700]) {
      const w = arena();
      const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me'); p.ai = false;
      const t = spawnShip(w, 'raider', 1, range, 0, 0, 'them'); t.ai = false;
      p.tgt = t.id;
      for (let i = 0; i < 40 && bolts(w, p.id).length < 2; i++) step(w, { [p.id]: { fire: true } }, STEP);
      const [a, b] = bolts(w, p.id);
      // where each bolt's line crosses y = 0 (the nose line), measured from the ship
      const cross = (s: Shot) => s.x - (s.y * s.vx) / s.vy;
      expect(Math.sign(a.y)).not.toBe(Math.sign(b.y)); // one from each wing
      for (const s of [a, b]) expect(Math.abs(cross(s) - range)).toBeLessThan(range * 0.1);
    }
  });
  it('with no target ahead they meet at the default range, still along the nose', () => {
    const w = arena();
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me'); p.ai = false;
    step(w, { [p.id]: { fire: true } }, STEP);
    const b = bolts(w, p.id)[0];
    expect(Math.abs(Math.atan2(b.vy, b.vx))).toBeLessThan(0.05);
    expect(Math.abs(b.x - (b.y * b.vx) / b.vy - CONVERGE.dist)).toBeLessThan(60);
  });
});

describe('phone aim help', () => {
  const setup = (ty: number) => {
    const w = arena();
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me'); p.ai = false;
    const t = spawnShip(w, 'raider', 1, 500, ty, 0, 'them'); t.ai = false; t.vy = 200; // crossing downward
    p.tgt = t.id;
    return { w, p, t };
  };
  const at = (x: number, y: number): [number, number] => { const d = Math.hypot(x, y); return [x / d, y / d]; };
  it('stick on the target: the nose turns to its lead point (ahead of it), not at it', () => {
    const { w, p, t } = setup(0);
    const st = newAssist(), c: Command = {};
    for (let i = 0; i < 90; i++) { aimHelp(st, w, p, c, at(t.x - p.x, t.y - p.y), { snap: 3, friction: 0 }); p.va = 0; p.a += cl(c.turn ?? 0, -1, 1) * 0.05; }
    expect(st.snapped).toBe(true);
    expect(p.a).toBeGreaterThan(0.05); // led below the target, which is moving down
  });
  it('with snap off, or the stick pointing well away, the nose goes where the stick points', () => {
    for (const [snap, dir] of [[0, 0], [3, 0.6]] as const) {
      const { w, p } = setup(0);
      const st = newAssist(), c: Command = {};
      for (let i = 0; i < 120; i++) { aimHelp(st, w, p, c, [Math.cos(dir), Math.sin(dir)], { snap, friction: 0 }); p.a += cl(c.turn ?? 0, -1, 1) * 0.05; }
      expect(st.snapped).toBe(false);
      expect(Math.abs(p.a - dir)).toBeLessThan(0.03);
    }
  });
  it('stick let go: a target just off the nose is snapped onto (sit still and fire); one well off is left alone', () => {
    for (const [ty, snaps] of [[30, true], [300, false]] as const) {
      const { w, p, t } = setup(ty); t.vy = 0;
      const st = newAssist(), c: Command = {};
      for (let i = 0; i < 90; i++) { aimHelp(st, w, p, c, [0, 0], { snap: 3, friction: 0 }); p.a += cl(c.turn ?? 0, -1, 1) * 0.05; }
      const ta = Math.atan2(t.y - p.y, t.x - p.x);
      if (snaps) expect(Math.abs(p.a - ta)).toBeLessThan(0.01);
      else expect(p.a).toBe(0);
    }
  });
  it('stays snapped on a fast crossing target even when its lead is outside the zone around the target', () => {
    const { w, p, t } = setup(0); t.vy = 320;
    const st = newAssist(), c: Command = {};
    for (let i = 0; i < 60; i++) { aimHelp(st, w, p, c, at(t.x - p.x, t.y - p.y), { snap: 3, friction: 0 }); p.a += cl(c.turn ?? 0, -1, 1) * 0.05; }
    for (let i = 0; i < 60; i++) { aimHelp(st, w, p, c, [0, 0], { snap: 3, friction: 0 }); p.a += cl(c.turn ?? 0, -1, 1) * 0.05; }
    expect(st.snapped).toBe(true);
  });
  it('never snaps onto a whole capital ship', () => {
    const w = arena();
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me'); p.ai = false;
    const d = spawnShip(w, 'destroyer', 1, 600, 0, 0, 'them'); d.ai = false; d.vy = 100;
    p.tgt = d.id;
    const st = newAssist(), c: Command = {};
    aimHelp(st, w, p, c, [1, 0], { snap: 5, friction: 0 });
    expect(st.snapped).toBe(false);
  });
  it('steadies small thumb wobble; friction steadies it more near the target', () => {
    const wobble = (friction: number) => {
      const { w, p, t } = setup(0); t.vy = 0;
      const st = newAssist(), c: Command = {};
      let worst = 0;
      for (let i = 0; i < 120; i++) {
        const j = (i % 2 ? 1 : -1) * 0.01; // thumb trembling +-0.6 deg each frame
        aimHelp(st, w, p, c, [Math.cos(j), Math.sin(j)], { snap: 0, friction });
        if (i > 20) worst = Math.max(worst, Math.abs(st.aimA!));
      }
      return worst;
    };
    expect(wobble(0)).toBeLessThan(0.006);
    expect(wobble(5)).toBeLessThan(wobble(0) * 0.6);
  });
  it('a thumb sweeping round is followed with about a frame of lag (only a still thumb is smoothed)', () => {
    const { w, p } = setup(0);
    const st = newAssist(), c: Command = {};
    let a = 1;
    for (let i = 0; i < 60; i++) { a += 0.02; aimHelp(st, w, p, c, [Math.cos(a), Math.sin(a)], { snap: 0, friction: 0 }); }
    expect(Math.abs(a - st.aimA!)).toBeLessThan(0.03);
  });
  it('a big flick of the stick is followed at once', () => {
    const { w, p } = setup(0);
    const st = newAssist(), c: Command = {};
    aimHelp(st, w, p, c, [1, 0], { snap: 3, friction: 5 });
    aimHelp(st, w, p, c, [0, -1], { snap: 3, friction: 5 });
    expect(st.aimA).toBeCloseTo(-Math.PI / 2, 5);
  });
});

describe('phone assists', () => {
  it('auto-targets the enemy ahead over a closer one behind', () => {
    const w = arena();
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me');
    const ahead = spawnShip(w, 'raider', 1, 900, 0, 0, 'ahead');
    spawnShip(w, 'raider', 1, -600, 0, 0, 'behind');
    expect(pickTarget(w, p, 0)).toBe(ahead.id);
  });

  it('while Guns is locked on a target it keeps it, even when a better one comes along', () => {
    const w = arena();
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me');
    const far = spawnShip(w, 'raider', 1, 1500, 0, 0, 'far');
    p.tgt = far.id;
    spawnShip(w, 'raider', 1, 300, 0, 0, 'near'); // much better: close, dead ahead
    const st = newAssist();
    for (let i = 0; i < 120; i++) { const c: Command = {}; assist(st, w, p, c, 0, STEP, true); expect(c.tgt).toBeUndefined(); }
    const c: Command = {};
    for (let i = 0; i < 120 && c.tgt === undefined; i++) assist(st, w, p, c, 0, STEP, false);
    expect(c.tgt).not.toBe(far.id); // let go: it switches
    expect(c.tgt).toBeDefined();
  });

  it('keeps a hand-picked target, auto-fires only when switched on, and drops flares for a close missile', () => {
    const w = arena();
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me');
    const near = spawnShip(w, 'raider', 1, 500, 0, 0, 'near');
    const picked = spawnShip(w, 'raider', 1, 2000, 0, 0, 'picked');
    const st = newAssist();
    st.manual = picked.id; p.tgt = picked.id;
    const c: Command = {};
    assist(st, w, p, c, 0, STEP);
    expect(c.tgt).toBeUndefined(); // kept the hand-picked one
    expect(c.fire).toBeFalsy(); // 2 km: out of gun range
    st.manual = undefined; st.next = 0;
    const c2: Command = {};
    assist(st, w, p, c2, 0, STEP);
    expect(c2.tgt).toBe(near.id);
    p.tgt = near.id;
    const c3: Command = {};
    w.shots.push({ k: 'm', x: 200, y: 0, vx: -500, vy: 0, team: 1, o: near.id, dmg: 55, life: 3, tg: p.id });
    assist(st, w, p, c3, 0, STEP);
    expect(c3.fire).toBeFalsy(); // auto-fire is off for now (owner)
    expect(c3.cm).toBe(true);
    ASSIST.autoFire = true;
    const c4: Command = {};
    assist(st, w, p, c4, 0, STEP);
    ASSIST.autoFire = false;
    expect(c4.fire).toBe(true); // in the cone and range, when switched on
  });

  it('one-tap missile launches once the lock completes', () => {
    const w = arena();
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me'); p.ai = false;
    const t = spawnShip(w, 'raider', 1, 900, 0, 0, 'them'); t.ai = false;
    p.tgt = t.id;
    const st = newAssist(); st.armed = ASSIST.armFor; st.manual = t.id;
    let launched = false;
    for (let i = 0; i < 120 && !launched; i++) {
      const c: Command = {};
      assist(st, w, p, c, 0, STEP);
      for (const e of step(w, { [p.id]: c }, STEP)) if (e.t === 'mis' && e.id === p.id) launched = true;
    }
    expect(launched).toBe(true);
  });
});

describe('auto-target', () => {
  it('auto-target only picks enemies ahead of where you are heading', () => {
    const w = arena();
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me');
    spawnShip(w, 'raider', 1, 0, 400, 0, 'beside'); // 90 deg off
    expect(pickTarget(w, p, 0)).toBeUndefined();
    const ahead = spawnShip(w, 'raider', 1, 2000, 900, 0, 'ahead'); // ~24 deg off, far
    expect(pickTarget(w, p, 0)).toBe(ahead.id);
    expect(pickTarget(w, p, Math.PI / 2)).not.toBe(ahead.id); // steering toward the one beside
  });
});

describe('on-target bracket', () => {
  it('lights when bolts fired now would meet the target (leading it), not when aimed straight at a crossing one', async () => {
    const { onTarget } = await import('../src/render/hud');
    const { targetOf } = await import('../src/sim/targets');
    const { lead } = await import('../src/sim/math');
    const { gunSpec } = await import('../src/sim/step');
    const w = arena();
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me'); p.ai = false;
    const t = spawnShip(w, 'raider', 1, 500, 0, 0, 'them'); t.ai = false; t.vy = 250;
    const tg = targetOf(w, t.id)!;
    expect(onTarget(p, tg)).toBe(false); // straight at it: the bolts arrive after it has moved on
    const L = lead(p, tg, gunSpec(p).speed); p.a = Math.atan2(L.y, L.x);
    expect(onTarget(p, tg)).toBe(true);
  });
});
