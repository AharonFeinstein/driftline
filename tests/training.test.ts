import { describe, expect, it } from 'vitest';
import { newGame, player, tickGame } from '../src/game/campaign';
import { MISSION_LIST } from '../src/game/missions';
import { hurt } from '../src/sim/capital';
import { turnToward } from '../src/sim/flight';
import { STEP } from '../src/sim/step';
import { SHIPS } from '../src/sim/tuning';
import type { Command } from '../src/sim/types';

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

  it('Live fire steps from drones to the heavy drone to the dogfight', () => {
    const g = newGame('mission', 4, 'tut-guns');
    const m = g.mission!;
    const run = (secs: number) => { for (let t = 0; t < secs && !g.over; t += STEP) tickGame(g, {}, STEP); };
    run(0.5);
    for (const s of g.world.ships.filter((x) => x.group === 'drones')) s.dead = true;
    run(0.2);
    expect(m.objectives.drones).toBe('done');
    expect(g.world.ships.some((s) => s.name === 'Heavy drone')).toBe(true);
    m.dead.push('Heavy drone');
    run(0.2);
    expect(m.objectives.missile).toBe('done');
    expect(g.world.ships.filter((s) => s.group === 'live')).toHaveLength(2);
    expect(g.world.ships.some((s) => s.name === 'Lark')).toBe(true);
    for (const s of g.world.ships.filter((x) => x.group === 'live')) s.dead = true;
    run(0.2);
    expect(m.status).toBe('won');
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
