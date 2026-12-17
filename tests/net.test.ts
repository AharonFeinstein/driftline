import { describe, expect, it } from 'vitest';
import { dropPilot, newCoop, tickGame, type Game } from '../src/game/campaign';
import { loopback } from '../src/net/protocol';
import { coast, GuestNet, HostNet, NET } from '../src/net/session';
import { STEP } from '../src/sim/step';
import { DEFAULT_LOADOUT } from '../src/sim/tuning';
import type { Loadout } from '../src/sim/types';
import { byId } from '../src/sim/world';

const ION: Loadout = { gun: 'ion', msl: 'swarm' };

/** A host and a guest joined over an in-memory link. */
function session(guestBuild = 'b1') {
  const { a, b, flush } = loopback();
  const st: { game?: Game; joinedInHook?: boolean; left: boolean; welcomed: number; refused?: string; closed: boolean } = { left: false, welcomed: -1, closed: false };
  const host = new HostNet(a, 'b1', {
    join: (l) => { st.joinedInHook = host.joined; st.game = newCoop(5, [DEFAULT_LOADOUT, l]); host.flush(st.game); return 1; },
    leave: () => { st.left = true; if (st.game) dropPilot(st.game, 1); },
  });
  const guest = new GuestNet(b, guestBuild, ION, {
    welcome: (s) => { st.welcomed = s; },
    refuse: (why) => { st.refused = why; },
    closed: () => { st.closed = true; },
  });
  flush();
  /** one host step with the guest's command */
  const tick = () => { const g = st.game!; host.after(g, tickGame(g, {}, STEP, [host.next()])); };
  return { host, guest, flush, st, tick, a, b };
}

describe('co-op over a link', () => {
  it('joins with the guest loadout, and the guest flies its own ship from its commands', () => {
    const { guest, flush, st, tick } = session();
    expect(st.welcomed).toBe(1);
    // the host may start the game (and snapshot it) from inside the join hook: the guest counts as joined
    expect(st.joinedInHook).toBe(true);
    const g = st.game!, wren = byId(g.world, g.players![1].id)!;
    expect(wren.gun).toBe('ion');
    const x0 = wren.x, y0 = wren.y;
    for (let i = 0; i < 60; i++) { guest.send({ thrust: 1 }); flush(); tick(); flush(); }
    expect(Math.hypot(wren.x - x0, wren.y - y0)).toBeGreaterThan(50);
    // the guest sees itself as the player, and its predicted ship matches the host's
    const got = guest.take()!;
    expect(got.game.pid).toBe(g.players![1].id);
    const mine = byId(got.game.world, got.game.pid)!;
    expect(Math.hypot(mine.x - wren.x, mine.y - wren.y)).toBeLessThan(1);
    expect(guest.take()).toBeUndefined();
  });

  it('predicts the guest ship ahead through commands the host has not applied yet', () => {
    const { guest, flush, st, tick } = session();
    for (let i = 0; i < 30; i++) { guest.send({ thrust: 1 }); flush(); tick(); }
    flush();
    // three commands sent that the host hasn't stepped yet
    for (let i = 0; i < 3; i++) guest.send({ thrust: 1 });
    const behind = byId(st.game!.world, st.game!.players![1].id)!;
    const got = guest.take()!, mine = byId(got.game.world, got.game.pid)!;
    expect(Math.hypot(mine.x - behind.x, mine.y - behind.y)).toBeGreaterThan(0.5);
    // between snapshots the picture coasts on
    const x = mine.x;
    coast(got.game, { thrust: 1 });
    expect(mine.x).not.toBe(x);
  });

  it('never loses a one-shot action, even when commands pile up', () => {
    const { host, guest, flush } = session();
    guest.send({ thrust: 1, missile: true });
    for (let i = 0; i < NET.maxQueue + 3; i++) guest.send({ thrust: 1 });
    flush();
    expect(host.next().missile).toBe(true);
    // with nothing queued it keeps the held controls but not the press
    for (let i = 0; i < NET.maxQueue + 3; i++) expect(host.next().missile).toBeUndefined();
    guest.send({ thrust: 0.5, cm: true });
    flush();
    expect(host.next()).toMatchObject({ thrust: 0.5, cm: true });
    expect(host.next()).toEqual({ thrust: 0.5 });
  });

  it('turns a departed guest ship into an AI wingman', () => {
    const { st, a, guest } = session();
    const id = st.game!.players![1].id;
    a.close();
    expect(st.left).toBe(true);
    expect(st.game!.players).toHaveLength(1);
    expect(byId(st.game!.world, id)?.ai).toBe(true);
    expect(guest).toBeDefined();
  });

  it('refuses a guest on a different build', () => {
    const { st } = session('b2');
    expect(st.refused).toContain('b1');
    expect(st.game).toBeUndefined();
  });
});
