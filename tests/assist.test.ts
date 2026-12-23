import { describe, expect, it } from 'vitest';
import { aimHelp, assist, ASSIST, newAssist, pressTarget } from '../src/input/assist';
import { closestTarget } from '../src/sim/targets';
import { cl } from '../src/sim/math';
import { STEP, step } from '../src/sim/step';
import type { Command, Shot } from '../src/sim/types';
import { createWorld, spawnShip } from '../src/sim/world';

const arena = () => { const w = createWorld(); w.planet.gm = 0; w.planet.x = 1e6; return w; };

describe('wing guns', () => {
  const bolts = (w: ReturnType<typeof arena>, id: number) => w.shots.filter((s: Shot) => s.o === id);
  it('fire straight along the nose, side by side, whatever is targeted', () => {
    const w = arena();
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me'); p.ai = false;
    const t = spawnShip(w, 'raider', 1, 400, 60, 0, 'them'); t.ai = false;
    p.tgt = t.id;
    for (let i = 0; i < 40 && bolts(w, p.id).length < 2; i++) step(w, { [p.id]: { fire: true } }, STEP);
    const [a, b] = bolts(w, p.id);
    expect(a.y).toBeCloseTo(-b.y, 6); // one from each wing
    for (const s of [a, b]) expect(s.vy).toBeCloseTo(0, 6);
  });
  it('both hit even the smallest fighter dead ahead', () => {
    const w = arena();
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me'); p.ai = false;
    const t = spawnShip(w, 'interceptor', 1, 500, 0, 0, 'them'); t.ai = false;
    let hits = 0;
    for (let i = 0; i < 90; i++) hits += step(w, { [p.id]: { fire: bolts(w, p.id).length + hits < 2 && i < 40 } }, STEP).filter((e) => (e.t === 'hit' || e.t === 'shd') && e.id === t.id).length;
    expect(hits).toBe(2);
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
  it('auto-targets the closest enemy, whichever way it is, fighters before a capital ship', () => {
    const w = arena();
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me');
    spawnShip(w, 'raider', 1, 900, 0, 0, 'ahead');
    const behind = spawnShip(w, 'raider', 1, -600, 0, 0, 'behind');
    spawnShip(w, 'destroyer', 1, 0, 500, 0, 'big');
    expect(closestTarget(w, p)).toBe(behind.id);
  });

  it('Target steps outward from the closest, never back, and what it picks is kept; when that dies, the closest comes next', () => {
    const w = arena(), p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me'), st = newAssist();
    const e = [300, 500, 700, 900].map((x, i) => spawnShip(w, 'raider', 1, x, 0, 0, `r${i}`));
    spawnShip(w, 'destroyer', 1, 0, 600, 0, 'big');
    const press = () => { p.tgt = pressTarget(st, w, p)!; return p.tgt; };
    expect([press(), press()]).toEqual([e[0].id, e[1].id]);
    e[0].x = 800; e[2].x = 250; // they swap about: still one it hasn't been to
    expect(press()).toBe(e[2].id);
    expect(press()).toBe(e[3].id);
    st.manual = p.tgt;
    for (let i = 0; i < 90; i++) { const c: Command = {}; assist(st, w, p, c, STEP); expect(c.tgt).toBeUndefined(); }
    e[3].dead = true; w.ships = w.ships.filter((s) => !s.dead);
    const c: Command = {}; assist(st, w, p, c, STEP);
    expect(c.tgt).toBe(e[2].id);
    w.t += ASSIST.again + 1; p.tgt = e[1].id;
    expect(press()).toBe(e[2].id); // after a pause: the closest again
  });

  it('with only a capital ship about, Target steps through her parts in order; a dead part hands on to the closest live one', () => {
    const w = arena(), p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me'), st = newAssist(), d = spawnShip(w, 'destroyer', 1, 900, 0, 0, 'big');
    const got = d.subs!.map(() => { w.t += 10; return (p.tgt = pressTarget(st, w, p)!); });
    expect(got).toEqual([d.id, ...d.subs!.slice(0, -1).map((x) => x.id)]);
    p.tgt = d.subs![1].id; d.subs![1].hp = 0;
    const next = closestTarget(w, p);
    expect(d.subs!.some((x) => x.id === next && x.hp > 0)).toBe(true);
  });

  it('while Guns is locked on a target it keeps it, even when a better one comes along', () => {
    const w = arena();
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me');
    const far = spawnShip(w, 'raider', 1, 1500, 0, 0, 'far');
    p.tgt = far.id;
    spawnShip(w, 'raider', 1, 300, 0, 0, 'near'); // much better: close, dead ahead
    const st = newAssist();
    for (let i = 0; i < 120; i++) { const c: Command = {}; assist(st, w, p, c, STEP, true); expect(c.tgt).toBeUndefined(); }
    const c: Command = {};
    for (let i = 0; i < 120 && c.tgt === undefined; i++) assist(st, w, p, c, STEP, false);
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
    assist(st, w, p, c, STEP);
    expect(c.tgt).toBeUndefined(); // kept the hand-picked one
    expect(c.fire).toBeFalsy(); // 2 km: out of gun range
    st.manual = undefined; st.next = 0;
    const c2: Command = {};
    assist(st, w, p, c2, STEP);
    expect(c2.tgt).toBe(near.id);
    p.tgt = near.id;
    const c3: Command = {};
    w.shots.push({ k: 'm', x: 200, y: 0, vx: -500, vy: 0, team: 1, o: near.id, dmg: 55, life: 3, tg: p.id });
    assist(st, w, p, c3, STEP);
    expect(c3.fire).toBeFalsy(); // auto-fire is off for now (owner)
    expect(c3.cm).toBe(true);
    ASSIST.autoFire = true;
    const c4: Command = {};
    assist(st, w, p, c4, STEP);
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
      assist(st, w, p, c, STEP);
      for (const e of step(w, { [p.id]: c }, STEP)) if (e.t === 'mis' && e.id === p.id) launched = true;
    }
    expect(launched).toBe(true);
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

describe('wingmen keep clear of you', () => {
  it('a wingman whose attack run crosses over you goes round, and still gets to its target', async () => {
    const { think } = await import('../src/ai/pilot'); const { step } = await import('../src/sim/step');
    const run = (human: boolean) => {
      const w = arena();
      const me = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me'); me.ai = !human; me.assist = false;
      const l = spawnShip(w, 'wing', 0, -700, 5, 0, 'Lark'); l.mode = 'attack';
      const foe = spawnShip(w, 'raider', 1, 1200, 0, 0, 'foe'); foe.ai = false; foe.hull = 1e6; me.tgt = foe.id;
      let close = Infinity, reach = Infinity;
      for (let i = 0; i < 240; i++) {
        step(w, { [l.id]: think(w, l, me, STEP) }, STEP);
        close = Math.min(close, Math.hypot(l.x - me.x, l.y - me.y)); reach = Math.min(reach, Math.hypot(l.x - foe.x, l.y - foe.y));
      }
      return { close, reach };
    };
    const r = run(true), straight = run(false);
    expect(straight.close).toBeLessThan(40); // another AI ship: straight over it
    expect(r.close).toBeGreaterThan(60);
    expect(r.reach).toBeLessThan(straight.reach + 150);
  });
});
