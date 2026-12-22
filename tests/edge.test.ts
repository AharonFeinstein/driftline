import { describe, expect, it } from 'vitest';
import { type Box, clearSpot, overlaps } from '../src/render/edge';

describe('arrows to off-screen markers', () => {
  const W = 1512, H = 860, size = (x: number, y: number): Box => ({ x: x - 60, y: y - 16, w: 120, h: 32 });
  // comms top left, objectives top right, status bottom left, radar bottom right
  const cards: Box[] = [{ x: 16, y: 16, w: 440, h: 180 }, { x: 1286, y: 16, w: 210, h: 230 }, { x: 16, y: 676, w: 310, h: 168 }, { x: 1340, y: 688, w: 156, h: 156 }];
  const rim = (a: number) => Math.min((W / 2 - 46) / Math.abs(Math.cos(a) || 1e-6), (H / 2 - 46) / Math.abs(Math.sin(a) || 1e-6));

  it('are never on a card, whichever way the marker is', () => {
    for (let a = -Math.PI; a < Math.PI; a += 0.01) {
      const [x, y] = clearSpot(W / 2, H / 2, a, rim(a), cards, size);
      for (const c of cards) expect(overlaps(size(x, y), c), `angle ${a.toFixed(2)}`).toBe(false);
      expect(Math.abs(Math.sin(Math.atan2(y - H / 2, x - W / 2) - a))).toBeLessThan(1e-6); // still points the same way
    }
  });
  it('stay at the edge when nothing is in the way', () => {
    const [x, y] = clearSpot(W / 2, H / 2, 0, rim(0), cards, size);
    expect([Math.round(x), Math.round(y)]).toEqual([W - 46, H / 2]);
  });
});
