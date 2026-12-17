// Frame timing: an on-screen meter with `?perf` (owner's phones; off in normal play), and on phones an automatic
// render scale: when frames run slow (a budget phone in a big battle) the canvas drops to fewer pixels, which is
// the cheapest win on a weak graphics chip and barely visible on a small screen; when it runs smoothly again for
// a while it tries one step back up, and stays put if that was too much.
import type { View } from '../render/view';

/** Render scales a phone steps through (times the screen's density, which is capped at 2). */
const LEVELS = [1, 0.8, 0.65, 0.5];
/** frame time (ms, smoothed) above which it steps down, below which it may step up; seconds to wait */
const AUTO = { slow: 21, fast: 17.5, downAfter: 2, upAfter: 20, settle: 3, regret: 15 };

export interface PerfStats { [k: string]: string | number }

export class Perf {
  private frameMs = 16.7;
  private simMs = 0;
  private drawMs = 0;
  private level = 0;
  private slowFor = 0;
  private fastFor = 0;
  private cool = 0;
  private upAt = -1e9;
  private locked = false;
  private t = 0;
  readonly show = new URLSearchParams(location.search).has('perf');

  constructor(private view: View) {}

  /** Each animation frame: `dt` seconds since the last; `active`: a game is being flown (menus don't count). */
  frame(dt: number, active: boolean): void {
    if (dt <= 0 || dt >= 0.1 || document.hidden) return; // a tab switch or a hitch from loading, not the frame rate
    this.t += dt;
    this.frameMs += (dt * 1000 - this.frameMs) * 0.05;
    if (!this.view.touch || !active) return;
    // just changed: let it settle before judging the new scale (time counted meanwhile would be stale)
    if ((this.cool -= dt) > 0) { this.slowFor = this.fastFor = 0; return; }
    this.slowFor = this.frameMs > AUTO.slow ? this.slowFor + dt : 0;
    this.fastFor = this.frameMs < AUTO.fast ? this.fastFor + dt : 0;
    if (this.slowFor > AUTO.downAfter && this.level < LEVELS.length - 1) {
      if (this.t - this.upAt < AUTO.regret) this.locked = true; // stepping up didn't hold: stay at this level
      this.set(this.level + 1);
    } else if (!this.locked && this.fastFor > AUTO.upAfter && this.level > 0) {
      this.upAt = this.t;
      this.set(this.level - 1);
    }
  }

  private set(level: number): void {
    this.level = level;
    this.view.res = LEVELS[level];
    this.view.resize();
    this.cool = AUTO.settle;
    this.slowFor = this.fastFor = 0;
    this.frameMs = 16.7;
  }

  /** time one part of the frame (ms) */
  sim(ms: number): void { this.simMs += (ms - this.simMs) * 0.05; }
  draw(ms: number): void { this.drawMs += (ms - this.drawMs) * 0.05; }

  /** `?perf`: the numbers, top left under the comms panel. */
  paint(extra: PerfStats): void {
    if (!this.show) return;
    const v = this.view, ctx = v.ctx;
    const lines = [
      `${Math.round(1000 / this.frameMs)} fps  ${this.frameMs.toFixed(1)} ms/frame`,
      `game ${this.simMs.toFixed(1)} ms  draw ${this.drawMs.toFixed(1)} ms`,
      `pixels ${v.dpr.toFixed(2)}x (scale ${v.res}${this.locked ? ', held' : ''})  ${v.cv.width}x${v.cv.height}`,
      Object.entries(extra).map(([k, n]) => `${k} ${n}`).join('  '),
    ];
    ctx.save();
    ctx.font = '600 12px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'left';
    const y0 = v.H * 0.42;
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.fillRect(8, y0 - 14, 330, lines.length * 16 + 8);
    ctx.fillStyle = this.frameMs > AUTO.slow ? '#ff9a7a' : '#9fe8c0';
    lines.forEach((l, i) => ctx.fillText(l, 14, y0 + i * 16));
    ctx.restore();
  }
}
