// Phones: the render scale drops when frames run slow, steps back up when smooth, and holds if that didn't last.
import { beforeAll, describe, expect, it } from 'vitest';
import type { View } from '../src/render/view';

beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  g.location ??= { search: '' };
  g.document ??= { hidden: false };
});

function phone() {
  const v = { touch: true, res: 1, dpr: 2 } as unknown as View;
  v.resize = () => { v.dpr = 2 * v.res; };
  return v;
}
/** run `secs` of frames at `ms` per frame */
const run = (p: { frame(dt: number, active: boolean): void }, ms: number, secs: number, active = true) => {
  for (let t = 0; t < secs; t += ms / 1000) p.frame(ms / 1000, active);
};

describe('automatic render scale', () => {
  it('drops a step after ~2 s of slow frames, and keeps dropping while still slow', async () => {
    const { Perf } = await import('../src/app/perf');
    const v = phone(), p = new Perf(v);
    run(p, 16.7, 5);
    expect(v.res).toBe(1);
    run(p, 30, 4);
    expect(v.res).toBeLessThan(1);
    const first = v.res;
    run(p, 30, 8);
    expect(v.res).toBeLessThan(first);
  });

  it('tries a step back up after a long smooth stretch, and holds if that turns slow again', async () => {
    const { Perf } = await import('../src/app/perf');
    const v = phone(), p = new Perf(v);
    run(p, 30, 5);
    const low = v.res;
    run(p, 16, 30);
    expect(v.res).toBeGreaterThan(low);
    run(p, 30, 6); // too much: back down, and stays
    expect(v.res).toBe(low);
    run(p, 16, 60);
    expect(v.res).toBe(low);
  });

  it('leaves desktops and menus alone', async () => {
    const { Perf } = await import('../src/app/perf');
    const desk = { ...phone(), touch: false } as View, p = new Perf(desk);
    run(p, 40, 10);
    expect(desk.res).toBe(1);
    const v = phone(), q = new Perf(v);
    run(q, 40, 10, false);
    expect(v.res).toBe(1);
  });
});
