// Phones: two fingers put down together pinch to zoom (and don't steer); one thumb still steers and taps target.
import { beforeAll, describe, expect, it } from 'vitest';
import { attachSticks, touch } from '../src/input/devices';
import { CAMERA, zoomBy, type View } from '../src/render/view';

beforeAll(() => { Object.assign(globalThis, { innerWidth: 800, innerHeight: 400 }); });

function finger(cv: EventTarget, type: string, id: number, x: number, y: number) {
  cv.dispatchEvent(Object.assign(new Event(type), { pointerId: id, clientX: x, clientY: y, pointerType: 'touch' }));
}
function pad() {
  const cv = new EventTarget() as unknown as HTMLCanvasElement;
  const zooms: number[] = [], taps: number[][] = [];
  let total = 1, done = 0;
  attachSticks(cv, (x, y) => taps.push([x, y]), (k, end) => { total *= k; zooms.push(k); if (end) done++; });
  return { cv, zooms, taps, total: () => total, done: () => done };
}

describe('pinch to zoom', () => {
  it('two fingers spreading zoom in by how far they spread, and steer nothing', () => {
    const p = pad();
    finger(p.cv, 'pointerdown', 1, 300, 200); // left half: would be the move stick
    finger(p.cv, 'pointerdown', 2, 400, 200);
    expect(touch.mv).toBeUndefined();
    for (let i = 1; i <= 10; i++) { finger(p.cv, 'pointermove', 1, 300 - i * 5, 200); finger(p.cv, 'pointermove', 2, 400 + i * 5, 200); }
    expect(p.total()).toBeCloseTo(200 / 100, 5);
    expect(touch.mx).toBe(0);
    finger(p.cv, 'pointerup', 2, 450, 200);
    expect(p.done()).toBe(1);
    // the finger left on the glass doesn't start steering
    finger(p.cv, 'pointermove', 1, 200, 200);
    expect(touch.mv).toBeUndefined();
    finger(p.cv, 'pointerup', 1, 200, 200);
  });

  it('a thumb already on the stick plus a tap on the right is not a pinch', () => {
    const p = pad();
    finger(p.cv, 'pointerdown', 3, 200, 300);
    finger(p.cv, 'pointermove', 3, 240, 300); // steering
    expect(touch.mx).toBeGreaterThan(0);
    finger(p.cv, 'pointerdown', 4, 650, 150);
    finger(p.cv, 'pointerup', 4, 650, 150);
    expect(p.taps).toEqual([[650, 150]]);
    expect(p.zooms).toEqual([]);
    expect(touch.mv?.id).toBe(3);
    finger(p.cv, 'pointerup', 3, 240, 300);
  });

  it('the zoom stays within its limits and applies at once', () => {
    const v = { cam: { z: 1, user: 1 } } as unknown as View;
    zoomBy(v, 1.5);
    expect(v.cam.user).toBe(1.5);
    expect(v.cam.z).toBe(1.5);
    zoomBy(v, 100);
    expect(v.cam.user).toBe(CAMERA.userMax);
    zoomBy(v, 0.0001);
    expect(v.cam.user).toBe(CAMERA.userMin);
  });
});
