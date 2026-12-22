// The intro's music: slow synthesised pads, one mood per scene (ui/intro.ts), with a few timed notes on top.
// Kept low and dark so the narrator stays clear above it. Everything is scheduled when the scene starts.

/** Note numbers (MIDI). `pulse`: soft low beats per second. `bells`: [seconds, note]. `hits`: deep booms at. */
interface Mood { pad: number[]; bass: number; bright: number; pulse?: { rate: number; from: number; to: number }; bells?: [number, number][]; hits?: number[] }
const MOODS: Mood[] = [
  // the driftlines: open and wide
  { pad: [50, 57, 62, 66, 69], bass: 38, bright: 900, bells: [[1.2, 78], [3.4, 81], [5.6, 76], [8.6, 74]] },
  // the Republic: brighter, a step up
  { pad: [55, 62, 66, 71, 74], bass: 43, bright: 1300, bells: [[2.2, 83], [4.4, 78], [6.4, 86], [8.4, 81]] },
  // the Ashen Reach: a low minor cluster; a beat starts with the raiders
  { pad: [48, 51, 55, 60], bass: 36, bright: 520, pulse: { rate: 2.6, from: 10, to: 20.5 }, hits: [7.6, 8.3, 9, 13.1] },
  // your posting: rising bells over the new carriers, falling ones over the Halcyon (from 7.2 s)
  { pad: [46, 53, 58, 62, 69], bass: 34, bright: 1000, bells: [[1.4, 77], [3.4, 81], [5.4, 86], [7.8, 81], [10, 77], [12.2, 74], [14.6, 70]] },
  // Kestrel: the chase
  { pad: [50, 57, 60, 65], bass: 38, bright: 1100, pulse: { rate: 3.4, from: 4.8, to: 13.3 }, hits: [7.7] },
  // the answer: a cold interval, a bell on every pulse, the title on a deep note
  { pad: [50, 57, 61, 68], bass: 38, bright: 700, bells: [[1.3, 85], [3.9, 85], [6.5, 85], [9.1, 85], [11.4, 73]], hits: [1.3, 10.3] },
];
const LEVEL = { all: 0.5, pad: 0.05, bass: 0.13, bell: 0.05, beat: 0.2, hit: 0.5 };
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);

export class Score {
  private live: GainNode | null = null;

  /** `lite`: phones get one oscillator per note instead of two. */
  constructor(private ac: AudioContext, private out: AudioNode, private verb: AudioNode, private lite: boolean) {}

  /** Start scene `i`'s music, `secs` long; the last scene's fades out under it. */
  play(i: number, secs: number): void {
    this.stop(1.2);
    const M = MOODS[i];
    if (!M) return;
    const { ac } = this, t = ac.currentTime + 0.05, end = t + secs, bus = ac.createGain(), wet = ac.createGain();
    bus.gain.value = LEVEL.all; wet.gain.value = 0.6;
    bus.connect(this.out); bus.connect(wet).connect(this.verb);
    this.live = bus;
    const osc = (type: OscillatorType, f: number, to: AudioNode, a: number, b: number, detune = 0): OscillatorNode => {
      const o = ac.createOscillator();
      o.type = type; o.frequency.value = f; o.detune.value = detune;
      o.connect(to); o.start(a); o.stop(b);
      return o;
    };
    const env = (to: AudioNode, a: number, peak: number, up: number, dur: number): GainNode => {
      const g = ac.createGain();
      g.gain.setValueAtTime(0, a);
      g.gain.linearRampToValueAtTime(peak, a + up);
      g.gain.exponentialRampToValueAtTime(1e-4, a + dur);
      g.connect(to);
      return g;
    };

    // the pad: swells in, opens a little toward the middle, and is gone just after the scene
    const lp = ac.createBiquadFilter(), pg = ac.createGain();
    lp.type = 'lowpass'; lp.Q.value = 0.6;
    lp.frequency.setValueAtTime(M.bright * 0.45, t);
    lp.frequency.linearRampToValueAtTime(M.bright, t + secs * 0.6);
    lp.frequency.linearRampToValueAtTime(M.bright * 0.5, end);
    pg.gain.setValueAtTime(0, t);
    pg.gain.linearRampToValueAtTime(1, t + 2);
    pg.gain.setValueAtTime(1, end - 1);
    pg.gain.linearRampToValueAtTime(0, end + 1);
    lp.connect(pg).connect(bus);
    const voice = ac.createGain(); voice.gain.value = LEVEL.pad; voice.connect(lp);
    for (const n of M.pad) for (const d of this.lite ? [0] : [-6, 6]) osc('sawtooth', hz(n), voice, t, end + 1.1, d);
    const bass = ac.createGain(); bass.gain.value = LEVEL.bass; bass.connect(pg);
    osc('sine', hz(M.bass), bass, t, end + 1.1);

    for (const [at, n] of M.bells ?? []) {
      const g = env(bus, t + at, LEVEL.bell, 0.01, 2.6);
      osc('sine', hz(n), g, t + at, t + at + 2.7);
      osc('sine', hz(n) * 2.01, env(bus, t + at, LEVEL.bell * 0.3, 0.01, 1.2), t + at, t + at + 1.3);
    }
    if (M.pulse) for (let at = M.pulse.from, k = 0; at < M.pulse.to; at += 1 / M.pulse.rate, k++) {
      const g = env(bus, t + at, LEVEL.beat * (k % 4 === 0 ? 1 : 0.55), 0.008, 0.26), o = osc('sine', 88, g, t + at, t + at + 0.3);
      o.frequency.setValueAtTime(88, t + at);
      o.frequency.exponentialRampToValueAtTime(44, t + at + 0.16);
    }
    for (const at of M.hits ?? []) {
      const g = env(bus, t + at, LEVEL.hit, 0.012, 2.4), o = osc('sine', 72, g, t + at, t + at + 2.5);
      o.frequency.setValueAtTime(72, t + at);
      o.frequency.exponentialRampToValueAtTime(30, t + at + 1.4);
    }
    setTimeout(() => { bus.disconnect(); wet.disconnect(); if (this.live === bus) this.live = null; }, (secs + 3.5) * 1000);
  }

  stop(fade = 0.6): void {
    const g = this.live;
    if (!g) return;
    this.live = null;
    g.gain.setTargetAtTime(0, this.ac.currentTime, fade / 3);
  }
}
