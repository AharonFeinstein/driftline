import { describe, expect, it } from 'vitest';
import { newGame, player, tickGame } from '../src/game/campaign';
import { MISSION_LIST } from '../src/game/missions';
import { hurt } from '../src/sim/capital';
import { turnToward } from '../src/sim/flight';
import { STEP } from '../src/sim/step';
import { SHIPS } from '../src/sim/tuning';
import type { Command } from '../src/sim/types';
import { prompt } from '../src/ui/prompts';

describe('training missions', () => {
  it('are listed before Ore Lane', () => {
    expect(MISSION_LIST.map((m) => m.id)).toEqual(['tut-flight', 'tut-guns', 'tut-capital', 'ore-lane', 'lifeline', 'listening-post', 'breakwater']);
  });

  it('Flight school can be flown start to finish by a simple scripted pilot', () => {
    const g = newGame('mission', 3, 'tut-flight');
    const m = g.mission!;
    let dodged = 0, lined = false;
    const carrier = g.world.ships.find((s) => s.kind === 'carrier')!;
    for (let t = 0; t < 400 && !g.over; t += STEP) {
      const p = player(g)!, c: Command = {};
      const stage = m.log[m.log.length - 1]?.name;
      if (m.nav) {
        // landing: line up behind the stern first, then fly in along the runway
        const app = { x: carrier.x - SHIPS.carrier.len! / 2 - 500, y: carrier.y };
        if (stage === 'Land' && !lined && Math.hypot(app.x - p.x, app.y - p.y) < 120) lined = true;
        const to = stage === 'Land' && !lined ? app : m.nav;
        const dx = to.x - p.x, dy = to.y - p.y, d = Math.hypot(dx, dy);
        const sp = Math.min(SHIPS.fighter.cruise, d * 0.8) * (stage === 'Land' && lined ? 0.3 : 1);
        // fly by hand: thrust against the error between the velocity we want and the one we have
        const ex = (dx / d) * sp - p.vx, ey = (dy / d) * sp - p.vy, fx = Math.cos(p.a), fy = Math.sin(p.a);
        c.thrust = Math.max(-1, Math.min(1, (ex * fx + ey * fy) / 60));
        c.strafe = Math.max(-1, Math.min(1, (-ex * fy + ey * fx) / 60));
        c.turn = turnToward(p, Math.atan2(dy, dx));
        if (stage === 'Boost' && d > 600) c.ab = true;
      }
      if (stage === 'Dodge' && p.ab > 30 && (p.dcd ?? 0) <= 0 && dodged < 2) { c.dodge = p.a + Math.PI / 2; dodged++; }
      if (stage === 'Brake' && m.nav && Math.hypot(m.nav.x - p.x, m.nav.y - p.y) < 160) { delete c.thrust; delete c.strafe; } // let go: brake
      tickGame(g, c, STEP);
    }
    expect(m.status).toBe('won');
    expect(m.log.map((s) => s.name)).toEqual(['Move', 'Turn', 'Boost', 'Dodge', 'Brake', 'Land']);
    console.log('BOT ' + m.log.map((x, i) => `${x.name} ${((m.log[i + 1]?.t ?? g.world.t) - x.t).toFixed(1)}`).join(' | '));
    expect(g.world.t).toBeLessThan(150);
  });

  it('Flight school steps outlast what the coach says about them, even flat out', () => {
    const g = newGame('mission', 3, 'tut-flight'), m = g.mission!;
    let leg = 0, burnt = 0;
    for (let t = 0; t < 200 && !g.over && m.log.at(-1)?.name !== 'Land'; t += STEP) {
      const p = player(g)!, c: Command = {}, stage = m.log.at(-1)?.name;
      if (m.nav) {
        const dx = m.nav.x - p.x, dy = m.nav.y - p.y, d = Math.hypot(dx, dy);
        c.turn = turnToward(p, Math.atan2(dy, dx));
        c.thrust = stage === 'Brake' && d < 500 ? (d > 150 && Math.hypot(p.vx, p.vy) < 60 ? 0.5 : 0) : 1;
        if (stage === 'Boost') { const go = Math.hypot(p.vx, p.vy) * STEP; c.ab = true; leg += go; if (p.abOn) burnt += go; }
      }
      if (stage === 'Dodge' && (p.dcd ?? 0) <= 0) c.dodge = p.a + Math.PI / 2;
      tickGame(g, c, STEP);
    }
    const took = Object.fromEntries(m.log.slice(0, -1).map((x, i) => [x.name, m.log[i + 1].t - x.t]));
    console.log('FLAT OUT ' + JSON.stringify(took), 'boost burnt', (burnt / leg).toFixed(2));
    // seconds of speech in each step's line (the longest recording of the three devices)
    for (const [stage, talk] of [['Move', 5.8], ['Turn', 5.2], ['Boost', 3.9], ['Brake', 9.2]] as const) expect(took[stage], stage).toBeGreaterThan(talk);
    expect(burnt / leg).toBeGreaterThan(0.5); // "burn most of the way"
  });

  /** Flight school flown by a simple pilot at `cruise` m/s (or flat out): what was said and when, and how far the wingmen trailed. */
  function school(speed: number) {
    const g = newGame('mission', 3, 'tut-flight'), m = g.mission!, begun: { t: number; stage: string; who: string; text: string; chat?: number }[] = [], seen = new Set<object>();
    const wing = g.world.ships.filter((s) => s.kind === 'wing');
    let far = 0, near = Infinity, bumps = 0, sinceTurn = 0;
    const tick = (c: Command) => {
      for (const e of tickGame(g, c, STEP)) if (e.t === 'bump') bumps++;
      const p = player(g)!;
      sinceTurn = Math.abs(p.va) > 0.4 ? 0 : sinceTurn + STEP;
      for (const s of wing) { const d = Math.hypot(s.x - p.x, s.y - p.y); near = Math.min(near, d); if (sinceTurn > 4) far = Math.max(far, d); }
      for (const c of g.comms) if (!seen.has(c) && c.t <= g.world.t) { seen.add(c); begun.push({ t: g.world.t, stage: m.log.at(-1)!.name, who: c.who, text: c.text, chat: c.chat }); }
    };
    for (let t = 0; t < 300 && !g.over; t += STEP) {
      const p = player(g)!, c: Command = {}, stage = m.log.at(-1)?.name;
      if (m.nav) {
        const dx = m.nav.x - p.x, dy = m.nav.y - p.y, d = Math.hypot(dx, dy), v = Math.hypot(p.vx, p.vy);
        c.turn = turnToward(p, Math.atan2(dy, dx));
        const stop = (stage === 'Brake' && d < 500) || (stage === 'Land' && d < 450);
        c.thrust = stop ? (d > 25 && v < 60 ? 0.5 : 0) : v < speed ? 1 : 0.02;
        c.ab = stage === 'Boost' && speed > 500;
      }
      if (stage === 'Dodge' && (p.dcd ?? 0) <= 0) c.dodge = p.a + Math.PI / 2;
      tick(c);
    }
    for (let t = 0; t < 40; t += STEP) tick({});
    return { g, m, begun, far, near, bumps };
  }

  it('Flight school: the wingmen stay with you, even flat out, and never run into you', () => {
    for (const speed of [300, 1e9]) {
      const { m, far, near, bumps } = school(speed);
      console.log('WING', speed, 'furthest once settled', Math.round(far), 'closest', Math.round(near), 'bumps', bumps);
      expect(m.status).toBe('won');
      expect(far).toBeLessThan(500);
      expect(near).toBeGreaterThan(30);
      expect(bumps).toBe(0);
    }
  });

  it('Flight school: the talk never starts over an instruction, whatever is left when one is due is dropped', () => {
    for (const speed of [300, 1e9]) {
      const { begun } = school(speed);
      console.log('SAID ' + speed + '\n' + begun.map((b) => `${b.t.toFixed(1)} ${b.stage} ${b.who}: ${b.text}`).join('\n'));
      // seconds of speech in each instruction, by how it starts
      const secs: [string, number][] = [['Good. The next', 5.8], ['A long leg', 4.5], ['Last one', 8.4]];
      for (const b of begun) {
        const i = b.chat ? undefined : secs.find(([s]) => b.text.startsWith(s));
        if (i) expect(begun.filter((o) => o.chat && o.t > b.t && o.t < b.t + i[1]).map((o) => o.text), b.text).toEqual([]);
      }
      // one line of talk at a time
      const talk = begun.filter((b) => b.chat);
      talk.slice(1).forEach((b, i) => expect(b.t).toBeGreaterThanOrEqual(talk[i].t + talk[i].chat! - 0.05));
      // Kestrel's posting, the landing instruction and the whole of the ending are always heard
      const all = begun.map((b) => b.text);
      for (const s of ['I asked for the Resolute. Three times.', 'Last one: land on the Halcyon', 'has crossed the border', 'How soon can I fly?', 'Live fire is next']) expect(all.some((x) => x.includes(s)), s).toBe(true);
    }
  });

  /**
   * Live fire with the shooting done for the pilot: each target dies `slow` s after it can be shot at (the first drone sooner),
   * and the flight back to the wing is flown at `speed` m/s. What was said and when, and how the meeting went.
   */
  function liveFire(slow: number, speed: number) {
    const g = newGame('mission', 4, 'tut-guns'), m = g.mission!, said: { t: number; who: string; text: string; chat?: number }[] = [], seen = new Set<object>();
    const at = () => g.world.t - (m.log.at(-1)?.t ?? 0), wing = () => g.world.ships.filter((x) => x.kind === 'wing');
    const kill = (name: string) => { const x = g.world.ships.find((y) => y.name === name); if (x) { x.dead = true; m.dead.push(name); } };
    let arrived = 0, gap = Infinity; // (m, when the aggressors appear)
    for (let t = 0, end = Infinity; t < Math.min(200, end); t += STEP) {
      const p = player(g)!, c: Command = {}, stage = m.log.at(-1)?.name;
      p.hull = SHIPS.fighter.hull; // the aggressors' rounds aren't what this is about
      if (stage === 'Guns') { if (at() > slow * 0.6) kill('Drone 1'); if (at() > slow) { kill('Drone 2'); kill('Drone 3'); } }
      if (stage === 'Missile' && at() > Math.max(6, slow)) { // (a lock and the missile's flight take that long)
        kill('Heavy drone'); p.x = -1800; p.y = 2050; } // about where a missile is fired from
      if (stage === 'Dogfight' && at() > Math.max(8, slow)) { // (the quickest a good test pilot managed)
        kill('Aggressor 1'); kill('Aggressor 2'); }
      if (m.nav) {
        const dx = m.nav.x - p.x, dy = m.nav.y - p.y, d = Math.hypot(dx, dy), v = Math.hypot(p.vx, p.vy);
        c.turn = turnToward(p, Math.atan2(dy, dx));
        c.thrust = d < 200 ? 0 : v < speed ? 1 : 0.02;
        if (d < 250 && !arrived) arrived = g.world.t;
      }
      tickGame(g, c, STEP);
      if (m.flags.inbound === undefined || gap < Infinity) { /* not yet, or measured */ } else gap = Math.max(...wing().map((x) => Math.hypot(x.x - p.x, x.y - p.y)));
      if (g.over && end === Infinity) end = t + 45;
      for (const l of g.comms) if (!seen.has(l) && l.t <= g.world.t) { seen.add(l); said.push({ t: g.world.t, who: l.who, text: l.text, chat: l.chat }); }
    }
    return { m, said, gap, wait: (m.flags.inbound ?? NaN) - arrived };
  }

  it('Live fire: drones, the heavy drone, meeting the wing, the dogfight; the wing is with you when it starts', () => {
    for (const [slow, speed] of [[25, 300], [14, 1e9], [2, 1e9]]) {
      const { m, said, gap, wait } = liveFire(slow, speed);
      console.log(`LIVE ${slow} ${speed} wing ${Math.round(gap)} m off, waited ${wait.toFixed(1)} s\n` + said.map((b) => `${b.t.toFixed(1)} ${b.who}: ${b.text}`).join('\n'));
      expect(m.status).toBe('won');
      expect(m.log.map((x) => x.name)).toEqual(['Guns', 'Missile', 'Form up', 'Dogfight']);
      expect(gap).toBeLessThan(400);
      expect(wait).toBeLessThan(10);
      // talk never starts over a lesson, and what the story needs is always heard
      const secs: [string, number][] = [['Three drones', 8.4], ['Heavy drone', 8.4], ['Good kill. Lark', 4.4], ['These two', 12]];
      for (const b of said) {
        const i = b.chat ? undefined : secs.find(([x]) => b.text.startsWith(x));
        if (i) expect(said.filter((o) => o.chat && o.t > b.t && o.t < b.t + i[1]).map((o) => o.text), b.text).toEqual([]);
      }
      for (const x of ["My mother's ship", 'We lost the convoy', 'parked across the ore lane', 'one of them', 'piece by piece']) expect(said.some((b) => b.text.includes(x)), x).toBe(true);
    }
  });

  it('Live fire: the wing holds formation and lets you fight, until you are badly hurt', () => {
    const g = newGame('mission', 2, 'tut-guns'), m = g.mission!, run = (secs: number, c: Command = {}) => { for (let t = 0; t < secs; t += STEP) tickGame(g, c, STEP); };
    const wing = () => g.world.ships.filter((x) => x.kind === 'wing');
    run(0.5);
    for (const x of g.world.ships.filter((y) => y.group === 'drones')) x.dead = true;
    run(0.2);
    g.world.ships.find((x) => x.name === 'Heavy drone')!.dead = true;
    m.dead.push('Heavy drone');
    const p = player(g)!;
    run(0.2);
    p.x = m.nav!.x; p.y = m.nav!.y;
    let shots = 0;
    for (let t = 0; t < 32; t += STEP) {
      p.hull = SHIPS.fighter.hull;
      for (const e of tickGame(g, {}, STEP)) if (e.t === 'fire' && wing().some((x) => x.id === e.id)) shots++;
    }
    expect(m.log.at(-1)?.name).toBe('Dogfight');
    expect(shots).toBe(0);
    expect(wing().every((x) => x.mode === 'form')).toBe(true);
    // sent after one, they come back to formation once it's gone
    const [one] = g.world.ships.filter((x) => x.group === 'live');
    p.tgt = one.id;
    tickGame(g, { order: 'attack' }, STEP);
    expect(wing().every((x) => x.mode === 'attack')).toBe(true);
    one.dead = true;
    p.hull = SHIPS.fighter.hull;
    run(0.3);
    expect(wing().every((x) => x.mode === 'form')).toBe(true);
    p.hull = SHIPS.fighter.hull * 0.45;
    run(0.1);
    expect(wing().every((x) => x.mode === 'auto')).toBe(true);
    expect(g.comms.some((c) => c.who === 'Lark' && c.text.includes("got your back"))).toBe(true);
  });

  it('no lesson tells a phone about keys, the mouse or the aim circle, and every {control} has a name', () => {
    for (const m of MISSION_LIST) for (const tr of m.triggers) for (const a of tr.do) for (const text of a.t === 'say' ? [a.text] : a.t === 'chat' ? a.lines.map((l) => l.text) : []) {
      for (const dev of ['keys', 'touch', 'pad'] as const) expect(prompt(text, dev)).not.toMatch(/[{}]/);
      expect(prompt(text, 'touch')).not.toMatch(/click|mouse|circle|W A S D|\bpress\b|\b[RL][123]\b/i);
    }
  });

  it('the capital training only ends when the Old Ember is destroyed, not when her parts are', () => {
    const g = newGame('mission', 5, 'tut-capital'), m = g.mission!;
    const hulk = g.world.ships.find((s) => s.name === 'Old Ember')!;
    const run = (secs: number) => { for (let t = 0; t < secs; t += STEP) tickGame(g, {}, STEP); };
    for (const kind of ['shieldgen', 'turret', 'beam', 'engine'] as const) {
      for (const sub of hulk.subs!) if (sub.kind === kind) sub.hp = 0;
      run(0.3);
    }
    expect(m.objectives.engine).toBe('done');
    expect(m.status).toBe('active');
    // one huge bolt into her hull, through the game loop (deaths are seen from its events)
    g.world.shots.push({ k: 'b', x: hulk.x - 60, y: hulk.y, vx: 900, vy: 0, team: 0, o: player(g)!.id, dmg: 1e6, life: 1, tg: -1 });
    run(0.5);
    expect(hulk.dead).toBe(true);
    expect(m.status).toBe('won');
  });

  it('you can be shot down in training (the mission is lost), but your wingmen cannot', () => {
    const g = newGame('mission', 5, 'tut-capital');
    const p = player(g)!, lark = g.world.ships.find((s) => s.name === 'Lark')!;
    for (let i = 0; i < 50; i++) hurt(lark, 500, -1, []);
    expect(lark.dead).toBeFalsy();
    p.shield = 0; p.hull = 1;
    g.world.shots.push({ k: 'b', x: p.x, y: p.y, vx: 0, vy: 0, team: 1, o: -1, dmg: 50, life: 1, tg: -1 });
    tickGame(g, {}, STEP);
    expect(g.over).toBe(true);
    expect(g.mission!.status).toBe('lost');
    expect(g.mission!.endText).toBe('Training aborted: you were shot down.');
    // the coach calls it on the radio
    for (let i = 0; i < 60; i++) tickGame(g, {}, STEP);
    expect(g.comms.some((c) => c.who === 'Instructor Venn' && c.text.includes("you're down"))).toBe(true);
  });
});
