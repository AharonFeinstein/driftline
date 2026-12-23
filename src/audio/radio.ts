// Radio voice-overs: a recorded line (public/voice/<key>.m4a, made by scripts/voice.py) played through a
// cockpit-radio chain: band-limited, a nasal metallic ring, quantised "digital" crunch, faint static and
// crackle behind it, a squelch to open, and a closing beep after which the static cuts out.
import { VOICES, voiceKey } from './voiceKey';

declare global { interface Window { __DRIFTLINE_VOICE?: Record<string, string> } }

export const RADIO = {
  /** speech band (Hz) and the metallic peak */
  low: 380, high: 3300, ring: 1750, ringGain: 9,
  /** comb filter: short delay with feedback = the tinny metal-can resonance */
  combMs: 2.4, combFb: 0.42, combMix: 0.45,
  /** quantisation steps of the crunch curve (fewer = crunchier) and drive into it */
  steps: 26, drive: 1.9,
  /** static bed and crackle levels */
  hiss: 0.016, crackle: 0.05,
  voice: 0.95,
  beepHz: 1320, beepSecs: 0.11, beep: 0.06,
  /** at most this many lines wait to play; older ones are dropped */
  queue: 2,
};

/** Recordings fetched ahead for this mission, still compressed (~25 KB each; unpacked they'd be ~30 times that). */
const bytes = new Map<string, Promise<ArrayBuffer | null>>();
let waiting: string[] = [], fetching = 0;
/** how many are fetched ahead at once */
const AHEAD = 4;

function fetchLine(key: string, priority: 'low' | 'high'): Promise<ArrayBuffer | null> {
  const inline = window.__DRIFTLINE_VOICE?.[key];
  if (inline) return Promise.resolve(Uint8Array.from(atob(inline), (c) => c.charCodeAt(0)).buffer);
  return fetch(`./voice/${key}.m4a`, { priority } as RequestInit).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
}

/** Fetch these recordings in the background, in this order, and let go of any others. A line not here is fetched when it's said. */
export function keepVoices(keys: string[]): void {
  if (window.__DRIFTLINE_VOICE) return; // the single-file build has them all
  const keep = new Set(keys);
  for (const k of bytes.keys()) if (!keep.has(k)) bytes.delete(k);
  waiting = [...keep].filter((k) => !bytes.has(k));
  pump();
}
function pump(): void {
  while (fetching < AHEAD && waiting.length) {
    const key = waiting.shift()!, p = fetchLine(key, 'low');
    bytes.set(key, p);
    fetching++;
    void p.then((b) => { if (!b && bytes.get(key) === p) bytes.delete(key); fetching--; pump(); });
  }
}
/** How many recordings are held (`?perf`). */
export const voiceStats = (): string => `${bytes.size}`;

export class Radio {
  /** unpacked lines: only those waiting to be said */
  private cache = new Map<string, Promise<AudioBuffer | null>>();
  private queue: string[] = [];
  private busy = false;
  private live: { stop: () => void } | null = null;
  private crunch: Float32Array | null = null;

  constructor(private ac: AudioContext, private out: AudioNode, private noise: AudioBuffer) {}

  private load(key: string): Promise<AudioBuffer | null> {
    let p = this.cache.get(key);
    if (!p) {
      // (a copy: decoding uses the bytes up)
      p = (bytes.get(key) ?? fetchLine(key, 'high')).then((b) => (b ? this.ac.decodeAudioData(b.slice(0)) : null)).catch(() => null);
      this.cache.set(key, p);
    }
    return p;
  }

  /** Queue a line (the exact text as shown). Lines without a recording are skipped silently. */
  say(who: string, text: string): void {
    const key = voiceKey(who, text);
    void this.load(key); // start fetching/decoding now
    this.queue.push((VOICES[who]?.plain ? '!' : '') + key);
    while (this.queue.length > RADIO.queue) this.cache.delete(this.queue.shift()!.replace('!', ''));
    if (!this.busy) void this.next();
  }

  /** Test hook: decode a line's recording and play it; resolves with what happened. */
  async probe(who: string, text: string): Promise<string> {
    const b = await this.load(voiceKey(who, text));
    if (!b) return 'missing';
    this.say(who, text);
    return `ok ${b.duration.toFixed(1)}s`;
  }

  /** A line is playing, loading or waiting its turn. */
  get speaking(): boolean {
    return this.busy || this.queue.length > 0;
  }

  /** Cut everything (pause, menu, mute). */
  stop(): void {
    this.queue = [];
    this.cache.clear();
    this.live?.stop();
    this.live = null;
    this.busy = false;
  }

  private async next(): Promise<void> {
    const item = this.queue.shift();
    if (!item) { this.busy = false; return; }
    this.busy = true;
    const plain = item.startsWith('!'), key = plain ? item.slice(1) : item;
    const buf = await this.load(key);
    this.cache.delete(key);
    if (!this.busy) return; // stopped while loading
    if (!buf) { void this.next(); return; }
    const end = plain ? this.playPlain(buf) : this.play(buf);
    setTimeout(() => { if (this.busy) void this.next(); }, end * 1000 + 250);
  }

  private crunchCurve(): Float32Array {
    if (!this.crunch) {
      const n = 2048, c = new Float32Array(n), q = RADIO.steps;
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * 2 - 1, y = Math.tanh(x * RADIO.drive);
        c[i] = Math.round(y * q) / q;
      }
      this.crunch = c;
    }
    return this.crunch;
  }

  /** Narration: the clean voice with a touch of warmth, no radio effects. */
  private playPlain(buf: AudioBuffer): number {
    const ac = this.ac, t0 = ac.currentTime + 0.05;
    const src = ac.createBufferSource(); src.buffer = buf;
    const lo = ac.createBiquadFilter(); lo.type = 'lowshelf'; lo.frequency.value = 220; lo.gain.value = 2.5;
    const vol = ac.createGain(); vol.gain.value = 1.1;
    src.connect(lo).connect(vol).connect(this.out);
    src.start(t0);
    this.live = { stop: () => { try { src.stop(); } catch { /* already stopped */ } } };
    return buf.duration + 0.05;
  }

  /** Play one line now; returns how long until it's over (s). */
  private play(buf: AudioBuffer): number {
    const ac = this.ac, R = RADIO, t0 = ac.currentTime + 0.03;
    const vStart = t0 + 0.14, vEnd = vStart + buf.duration, beepAt = vEnd + 0.06, cut = beepAt + R.beepSecs;
    const bus = ac.createGain(); bus.gain.value = 1; bus.connect(this.out);
    const nodes: AudioScheduledSourceNode[] = [];

    // voice chain
    const src = ac.createBufferSource(); src.buffer = buf;
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = R.low; hp.Q.value = 0.8;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = R.high; lp.Q.value = 1.1;
    const ring = ac.createBiquadFilter(); ring.type = 'peaking'; ring.frequency.value = R.ring; ring.gain.value = R.ringGain; ring.Q.value = 3;
    const crush = ac.createWaveShaper(); crush.curve = this.crunchCurve() as Float32Array<ArrayBuffer>; crush.oversample = 'none';
    const dry = ac.createGain(); dry.gain.value = 1 - R.combMix * 0.5;
    const comb = ac.createDelay(0.05); comb.delayTime.value = R.combMs / 1000;
    const fb = ac.createGain(); fb.gain.value = R.combFb;
    const wet = ac.createGain(); wet.gain.value = R.combMix;
    const vol = ac.createGain(); vol.gain.value = R.voice;
    const post = ac.createBiquadFilter(); post.type = 'highpass'; post.frequency.value = 300;
    src.connect(hp).connect(lp).connect(ring).connect(crush);
    crush.connect(dry).connect(vol);
    crush.connect(comb); comb.connect(fb).connect(comb); comb.connect(wet).connect(vol);
    vol.connect(post).connect(bus);
    src.start(vStart);
    nodes.push(src);

    // static bed: band of hiss, on from the squelch until the beep ends, then cut dead
    const hiss = ac.createBufferSource(); hiss.buffer = this.noise; hiss.loop = true;
    const hb = ac.createBiquadFilter(); hb.type = 'bandpass'; hb.frequency.value = 1900; hb.Q.value = 0.6;
    const hg = ac.createGain();
    hg.gain.setValueAtTime(0, t0);
    hg.gain.linearRampToValueAtTime(R.hiss * 4, t0 + 0.015); // squelch
    hg.gain.exponentialRampToValueAtTime(R.hiss, t0 + 0.12);
    hg.gain.setValueAtTime(R.hiss, cut);
    hg.gain.setValueAtTime(0, cut + 0.001);
    hiss.connect(hb).connect(hg).connect(bus);
    hiss.start(t0, Math.random()); hiss.stop(cut + 0.05);
    nodes.push(hiss);

    // crackle: brief random pops in the high band
    const cr = ac.createBufferSource(); cr.buffer = this.noise; cr.loop = true;
    const ch = ac.createBiquadFilter(); ch.type = 'highpass'; ch.frequency.value = 4500;
    const cg = ac.createGain(); cg.gain.setValueAtTime(0, t0);
    for (let t = t0 + 0.05; t < cut - 0.02; t += 0.06 + Math.random() * 0.28) {
      cg.gain.setValueAtTime(R.crackle * (0.4 + Math.random()), t);
      cg.gain.setValueAtTime(0, t + 0.004 + Math.random() * 0.008);
    }
    cg.gain.setValueAtTime(0, cut);
    cr.connect(ch).connect(cg).connect(bus);
    cr.start(t0, Math.random()); cr.stop(cut + 0.05);
    nodes.push(cr);

    // closing beep
    const bo = ac.createOscillator(); bo.type = 'square'; bo.frequency.value = R.beepHz;
    const bl = ac.createBiquadFilter(); bl.type = 'lowpass'; bl.frequency.value = 2600;
    const bg = ac.createGain();
    bg.gain.setValueAtTime(0, beepAt);
    bg.gain.linearRampToValueAtTime(R.beep, beepAt + 0.005);
    bg.gain.setValueAtTime(R.beep, cut - 0.005);
    bg.gain.linearRampToValueAtTime(0, cut);
    bo.connect(bl).connect(bg).connect(bus);
    bo.start(beepAt); bo.stop(cut + 0.02);
    nodes.push(bo);

    const stop = () => {
      bus.gain.cancelScheduledValues(ac.currentTime);
      bus.gain.setValueAtTime(0, ac.currentTime);
      for (const n of nodes) { try { n.stop(); } catch { /* not started yet */ } }
      setTimeout(() => bus.disconnect(), 100);
    };
    this.live = { stop };
    setTimeout(() => { if (this.live?.stop === stop) this.live = null; bus.disconnect(); }, (cut - ac.currentTime) * 1000 + 200);
    return cut - ac.currentTime;
  }
}
