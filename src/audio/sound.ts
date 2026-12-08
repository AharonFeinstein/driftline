// Synthesised sound, built from sim events. Filtered noise and sine sweeps rather than
// raw square waves, so it sounds less like a chiptune.
import type { SimEvent, World } from '../sim/types';
import { byId } from '../sim/world';

const HEAR = 1000;

export class Sound {
  ac: AudioContext | null = null;
  out: GainNode | null = null;
  muted = false;
  private noiseBuf: AudioBuffer | null = null;

  /** Must be called from a user gesture. */
  start(): void {
    try {
      if (!this.ac) {
        this.ac = new AudioContext();
        this.out = this.ac.createGain();
        this.out.gain.value = 0.8;
        const comp = this.ac.createDynamicsCompressor();
        this.out.connect(comp).connect(this.ac.destination);
        const n = this.ac.sampleRate;
        this.noiseBuf = this.ac.createBuffer(1, n, n);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      }
      void this.ac.resume();
    } catch { /* no audio available */ }
  }

  private ok(): boolean {
    return !!this.ac && !!this.out && !this.muted;
  }

  tone(f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'sine'): void {
    if (!this.ok()) return;
    const ac = this.ac!, t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(1e-4, t + dur);
    o.connect(g).connect(this.out!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  noise(dur: number, vol: number, f0: number, f1: number, q = 0.8): void {
    if (!this.ok() || !this.noiseBuf) return;
    const ac = this.ac!, t = ac.currentTime, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = this.noiseBuf;
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(1e-4, t + dur);
    s.connect(f).connect(g).connect(this.out!);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.02);
  }

  fromEvents(ev: SimEvent[], w: World, pid: number): void {
    if (!this.ok()) return;
    const p = byId(w, pid);
    const near = (x: number, y: number) => (p ? Math.max(0, 1 - Math.hypot(x - p.x, y - p.y) / HEAR) : 0.3);
    for (const e of ev) {
      switch (e.t) {
        case 'fire': {
          const mine = e.id === pid, v = mine ? 1 : near(e.x, e.y) * 0.4;
          if (v < 0.05 || (!mine && Math.random() > 0.5)) break;
          this.tone(e.team ? 520 : 900, e.team ? 140 : 260, 0.09, 0.05 * v);
          this.noise(0.06, 0.05 * v, 3200, 900, 1.2);
          break;
        }
        case 'hit':
          if (e.id === pid) { this.noise(0.18, 0.2, 900, 200); this.tone(120, 50, 0.2, 0.08); }
          break;
        case 'shd':
          if (e.id === pid) this.noise(0.12, 0.08, 2400, 1200, 3);
          break;
        case 'boom': {
          const v = e.id === pid ? 1 : Math.max(0.15, near(e.x, e.y));
          this.noise(0.9, 0.35 * v, 600, 60, 0.5);
          this.tone(90, 30, 0.7, 0.18 * v);
          break;
        }
        case 'lock':
          if (e.id === pid) { this.tone(1320, 1320, 0.08, 0.04); setTimeout(() => this.tone(1760, 1760, 0.1, 0.04), 90); }
          break;
        case 'mis':
          if (e.id === pid) this.noise(0.5, 0.12, 400, 2400, 0.6);
          if (e.tg === pid) { this.tone(880, 880, 0.12, 0.05, 'triangle'); setTimeout(() => this.tone(880, 880, 0.12, 0.05, 'triangle'), 180); }
          break;
        case 'cm':
          if (e.id === pid) this.noise(0.3, 0.1, 5000, 1500, 1);
          break;
        case 'dodge':
          if (e.id === pid) { this.noise(0.28, 0.16, 600, 3800, 0.7); this.tone(220, 520, 0.2, 0.04); }
          break;
        case 'bump':
          if (e.id === pid) this.noise(0.25, 0.25, 300, 80);
          break;
      }
    }
  }
}
