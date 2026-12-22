import { describe, expect, it } from 'vitest';
import { assist, ASSIST, gunsAim, newAssist, newGuns, pickTarget } from '../src/input/assist';
import { STEP, step } from '../src/sim/step';
import type { Command, Shot } from '../src/sim/types';
import { createWorld, spawnShip } from '../src/sim/world';

const arena = () => { const w = createWorld(); w.planet.gm = 0; w.planet.x = 1e6; return w; };

describe('gimballed guns', () => {
  it('angle bolts onto a target a little off the nose, only with gimbal on', () => {
    for (const gimbal of [false, true]) {
      const w = arena();
      const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me'); p.ai = false;
      const t = spawnShip(w, 'raider', 1, 600, 120, 0, 'them'); t.ai = false;
      p.tgt = t.id;
      step(w, { [p.id]: { fire: true, gimbal } }, STEP);
      const b = w.shots.find((s: Shot) => s.o === p.id)!;
      const ang = Math.atan2(b.vy, b.vx);
      if (gimbal) expect(ang).toBeGreaterThan(0.15); // toward the target (~0.2 rad off)
      else expect(Math.abs(ang)).toBeLessThan(0.01);
    }
  });
  it('do not bend toward a target outside the cone', () => {
    const w = arena();
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me'); p.ai = false;
    const t = spawnShip(w, 'raider', 1, 300, 400, 0, 'them'); t.ai = false;
    p.tgt = t.id;
    step(w, { [p.id]: { fire: true, gimbal: true } }, STEP);
    const b = w.shots.find((s) => s.o === p.id)!;
    expect(Math.abs(Math.atan2(b.vy, b.vx))).toBeLessThan(0.01);
  });
  it('fire along the nose at a whole capital, but angle onto a picked part of it', () => {
    for (const pickPart of [false, true]) {
      const w = arena();
      const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me'); p.ai = false;
      const d = spawnShip(w, 'destroyer', 1, 1400, 250, 0, 'them'); d.ai = false;
      const part = d.subs!.find((x) => x.kind === 'shieldgen')!;
      p.tgt = pickPart ? part.id : d.id;
      step(w, { [p.id]: { fire: true, gimbal: true } }, STEP);
      const b = w.shots.find((s: Shot) => s.o === p.id)!;
      const ang = Math.atan2(b.vy, b.vx);
      if (pickPart) { expect(ang).toBeGreaterThan(0.1); expect(b.tg).toBe(part.id); }
      else { expect(Math.abs(ang)).toBeLessThan(0.01); expect(b.tg).toBe(-1); }
    }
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

describe('phone Guns: lock, chase or strafe', () => {
  const setup = (tx: number, ty: number) => {
    const w = arena();
    const p = spawnShip(w, 'fighter', 0, 0, 0, 0, 'me');
    const t = spawnShip(w, 'raider', 1, tx, ty, 0, 'them');
    p.tgt = t.id;
    return { w, p, t };
  };

  it('pressing Guns with the target well off the nose does not swing round to it: the stick steers', () => {
    const { w, p } = setup(-800, 300); // behind
    const g = newGuns();
    for (let i = 0; i < 30; i++) expect(gunsAim(g, w, p, true, 0, 0)).toEqual({ locked: false });
  });

  it('with the target near the nose: centred or sideways stick strafes (nose on target), toward it chases', () => {
    const { w, p } = setup(900, 250); // ~16 deg off
    const g = newGuns();
    const a = gunsAim(g, w, p, true, 0, 0);
    expect(a.locked).toBe(true);
    expect(a.aim!).toBeGreaterThan(0.1);
    expect(gunsAim(g, w, p, true, 0, 1).locked).toBe(true); // stick sideways (90 deg off the target): strafe
    expect(gunsAim(g, w, p, true, 1, 0.2)).toEqual({ locked: false }); // toward it: chase, stick steers
    // a little hysteresis: stays chasing at ~45 deg off the target, back to strafing past ~55
    const toT = a.aim!;
    expect(gunsAim(g, w, p, true, Math.cos(toT + 0.8), Math.sin(toT + 0.8)).locked).toBe(false);
    expect(gunsAim(g, w, p, true, Math.cos(toT + 1.1), Math.sin(toT + 1.1)).locked).toBe(true);
    expect(gunsAim(g, w, p, true, Math.cos(toT + 0.8), Math.sin(toT + 0.8)).locked).toBe(true);
  });

  it('a lock lasts the press: the target turning away keeps it; letting go and the target dying end it', () => {
    const { w, p, t } = setup(900, 0);
    const g = newGuns();
    expect(gunsAim(g, w, p, true, 0, 0).locked).toBe(true);
    t.x = -500; t.y = 400; // now behind you: still locked (you chose it)
    expect(gunsAim(g, w, p, true, 0, 0).locked).toBe(true);
    gunsAim(g, w, p, false, 0, 0);
    expect(gunsAim(g, w, p, true, 0, 0).locked).toBe(false); // new press, target behind: no lock
    t.x = 900; t.y = 0;
    gunsAim(g, w, p, false, 0, 0);
    expect(gunsAim(g, w, p, true, 0, 0).locked).toBe(true);
    t.dead = true;
    expect(gunsAim(g, w, p, true, 0, 0).locked).toBe(false);
  });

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
