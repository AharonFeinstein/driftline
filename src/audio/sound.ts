// Synthesised sound, built from sim events. Filtered noise and sine sweeps rather than
// raw square waves, so it sounds less like a chiptune.
import type { Shot, SimEvent, World } from '../sim/types';
import { SHIPS } from '../sim/tuning';
import { byId } from '../sim/world';
import { Radio } from './radio';
import { type MoodState, nextMood } from './mood';
import { Music } from './music';

const HEAR = 1000;

/**
 * How much sound may run at once. Phones (`lite`) get far less: on a budget phone the audio thread can't keep up
 * with a big battle and the sound breaks up (owner: a Galaxy A17 garbled where a Pixel 9 was fine).
 */
const BUDGET = {
  full: { guns: 28, fx: 40, engines: 4, missiles: 6, verb: 0.9 },
  lite: { guns: 10, fx: 14, engines: 2, missiles: 3, verb: 0.45 },
};

export class Sound {
  ac: AudioContext | null = null;
  out: GainNode | null = null;
  muted = false;
  private noiseBuf: AudioBuffer | null = null;
  /** shared short room/space reverb that gun tails feed into */
  private verb: GainNode | null = null;
  private shaper: WaveShaperNode | null = null;
  /** live gun voices, to cap the cost when everyone is firing */
  private voices = 0;
  /** radio voice-overs (the instructor) */
  private radio: Radio | null = null;
  private music: Music | null = null;
  private mood: MoodState = { mood: 'calm', until: 0 };
  /** music volume step 0-5 (pause card) */
  musicLevel = 3;
  /** phones: bigger audio buffers and a smaller sound budget (set before the first start()) */
  lite = false;
  private get budget() { return this.lite ? BUDGET.lite : BUDGET.full; }
  /** live short effects (impacts, explosions), capped like the guns */
  private fxLive = 0;
  /** what the game wants: once started, keep the context running (phones suspend it on interruptions) */
  private wanted = false;

  /** live voices (the ?perf meter) */
  stats(): { guns: number; fx: number; engines: number; missiles: number } {
    return { guns: this.voices, fx: this.fxLive, engines: this.engines.size, missiles: this.missiles.size };
  }

  /** Must be called from a user gesture. */
  start(): void {
    try {
      if (!this.ac) {
        // 'playback': bigger buffers, a little more latency, no crackle on slow phones
        this.ac = new AudioContext({ latencyHint: this.lite ? 'playback' : 'interactive' });
        // a phone call, a notification or the app going to the background can stop the context; start it again
        this.ac.onstatechange = () => this.revive();
        const wake = () => this.revive();
        for (const ev of ['pointerdown', 'touchend', 'keydown']) addEventListener(ev, wake, { passive: true });
        document.addEventListener('visibilitychange', wake);
        this.out = this.ac.createGain();
        this.out.gain.value = 0.8;
        const comp = this.ac.createDynamicsCompressor();
        this.out.connect(comp).connect(this.ac.destination);
        const n = this.ac.sampleRate;
        this.noiseBuf = this.ac.createBuffer(1, n, n);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
        // reverb: a decaying stereo noise impulse (~0.9 s), mixed in quietly
        const len = Math.floor(n * this.budget.verb), ir = this.ac.createBuffer(2, len, n);
        for (let c = 0; c < 2; c++) {
          const ch = ir.getChannelData(c);
          for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
        }
        const conv = this.ac.createConvolver();
        conv.buffer = ir;
        this.verb = this.ac.createGain();
        this.verb.gain.value = 0.32;
        this.verb.connect(conv).connect(this.out);
        // gentle saturation for the energy-weapon body
        this.shaper = this.ac.createWaveShaper();
        const curve = new Float32Array(1024);
        for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * 2.4); }
        this.shaper.curve = curve;
        this.radio = new Radio(this.ac, this.out, this.noiseBuf);
        this.music = new Music(this.ac, this.out, this.lite);
      }
      this.wanted = true;
      void this.ac.resume();
    } catch { /* no audio available */ }
  }

  /** The context stopped (or might have): resume it if the game wants sound and the page is visible. */
  private revive(): void {
    const ac = this.ac;
    if (!ac || !this.wanted || document.hidden || ac.state === 'running' || ac.state === 'closed') return;
    ac.resume().catch(() => { /* needs a tap: the listeners try again on the next one */ });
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

  /**
   * One gun shot, layered: a bright click (the "crack"), a pitched energy zap that drops fast,
   * a low thump for weight, and a filtered tail into the reverb. `heavy` is a capital turret.
   */
  gun(kind: 'player' | 'friend' | 'enemy' | 'heavy' | 'flak' | 'rail' | 'ion', vol: number, pan: number): void {
    if (!this.ok() || !this.noiseBuf || !this.room(this.voices, this.budget.guns, vol, vol >= 0.55)) return; // 0.55: your own guns
    const ac = this.ac!, t = ac.currentTime, out = this.out!;
    const v = 1 + (Math.random() - 0.5) * 0.08; // small pitch variation so rapid fire doesn't drone
    const P = {
      // owner: "deeper, bassier guns": low zap, dark filter, a big thump and a sub layer underneath
      player: { f0: 620, f1: 70, dur: 0.1, body: 'sawtooth', lp: 2600, thump: 95, click: 0.3, tail: 900, sub: 52, subVol: 0.55 },
      friend: { f0: 540, f1: 65, dur: 0.095, body: 'sawtooth', lp: 2200, thump: 90, click: 0.25, tail: 800, sub: 50, subVol: 0.4 },
      enemy: { f0: 380, f1: 45, dur: 0.11, body: 'square', lp: 1500, thump: 75, click: 0.3, tail: 600, sub: 44, subVol: 0.45 },
      // loadout guns: scatter = gritty chunky burst, rail = long hard crack with a deep slam, ion = buzzy fizz
      flak: { f0: 300, f1: 55, dur: 0.13, body: 'square', lp: 1800, thump: 85, click: 0.5, tail: 700, sub: 48, subVol: 0.6 },
      rail: { f0: 1400, f1: 40, dur: 0.22, body: 'sawtooth', lp: 4200, thump: 60, click: 0.7, tail: 1600, sub: 36, subVol: 0.9 },
      ion: { f0: 900, f1: 600, dur: 0.12, body: 'triangle', lp: 3600, thump: 120, click: 0.15, tail: 500, sub: 70, subVol: 0.3 },
      heavy: { f0: 200, f1: 30, dur: 0.28, body: 'square', lp: 900, thump: 55, click: 0.45, tail: 380, sub: 34, subVol: 0.8 },
    }[kind];
    const bus = ac.createGain(), pn = ac.createStereoPanner();
    pn.pan.value = Math.max(-0.9, Math.min(0.9, pan));
    bus.gain.value = vol;
    bus.connect(pn).connect(out);
    const send = ac.createGain();
    send.gain.value = kind === 'heavy' ? 0.9 : 0.5;
    bus.connect(send).connect(this.verb!);
    this.voices++;
    const end = t + P.dur * 3 + 0.05;
    setTimeout(() => { this.voices--; bus.disconnect(); send.disconnect(); }, (end - t) * 1000 + 60);

    // 1. click: 6 ms of high-passed noise
    const cs = ac.createBufferSource(), chp = ac.createBiquadFilter(), cg = ac.createGain();
    cs.buffer = this.noiseBuf;
    chp.type = 'highpass'; chp.frequency.value = 3500;
    cg.gain.setValueAtTime(P.click, t);
    cg.gain.exponentialRampToValueAtTime(1e-4, t + 0.012);
    cs.connect(chp).connect(cg).connect(bus);
    cs.start(t, Math.random() * 0.5); cs.stop(t + 0.02);

    // 2. body: a falling saw/square through a closing low-pass and soft saturation
    const o = ac.createOscillator(), lp = ac.createBiquadFilter(), og = ac.createGain();
    o.type = P.body as OscillatorType;
    o.frequency.setValueAtTime(P.f0 * v, t);
    o.frequency.exponentialRampToValueAtTime(P.f1 * v, t + P.dur);
    lp.type = 'lowpass'; lp.Q.value = 6;
    lp.frequency.setValueAtTime(P.lp, t);
    lp.frequency.exponentialRampToValueAtTime(180, t + P.dur * 1.4);
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime(0.26, t + 0.003);
    og.gain.exponentialRampToValueAtTime(1e-4, t + P.dur * 1.6);
    o.connect(lp).connect(this.shaper!).connect(og).connect(bus);
    o.start(t); o.stop(t + P.dur * 1.7);

    // 3. thump: a short sine drop that gives it weight
    const th = ac.createOscillator(), tg = ac.createGain();
    th.frequency.setValueAtTime(P.thump * v, t);
    th.frequency.exponentialRampToValueAtTime(P.thump * 0.35, t + P.dur * 1.2);
    tg.gain.setValueAtTime(kind === 'heavy' ? 0.95 : 0.75, t);
    tg.gain.exponentialRampToValueAtTime(1e-4, t + P.dur * 1.8);
    th.connect(tg).connect(bus);
    th.start(t); th.stop(t + P.dur * 1.9);

    // 3b. sub: a near-steady low sine you feel more than hear
    const so = ac.createOscillator(), sg = ac.createGain();
    so.frequency.setValueAtTime(P.sub * v, t);
    so.frequency.exponentialRampToValueAtTime(P.sub * 0.7, t + P.dur * 2);
    sg.gain.setValueAtTime(0, t);
    sg.gain.linearRampToValueAtTime(P.subVol, t + 0.006);
    sg.gain.exponentialRampToValueAtTime(1e-4, t + P.dur * 2.2);
    so.connect(sg).connect(bus);
    so.start(t); so.stop(t + P.dur * 2.3);

    // 4. tail: band-passed noise sweeping down, mostly heard through the reverb
    const ns = ac.createBufferSource(), bp = ac.createBiquadFilter(), ng = ac.createGain();
    ns.buffer = this.noiseBuf;
    bp.type = 'bandpass'; bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(P.tail, t);
    bp.frequency.exponentialRampToValueAtTime(P.tail * 0.25, t + P.dur * 2.5);
    ng.gain.setValueAtTime(0.12, t);
    ng.gain.exponentialRampToValueAtTime(1e-4, t + P.dur * 2.8);
    ns.connect(bp).connect(ng).connect(bus);
    ns.start(t, Math.random() * 0.5); ns.stop(t + P.dur * 3);
  }

  /** alternate left/right barrels on the player's twin guns */
  private barrel = 1;
  /** last time an impact of each kind played, to keep crowds of hits (and beams) from buzzing */
  private lastImpact: Record<string, number> = {};

  /** A short-lived output with pan and a reverb send; disconnects itself after `life` seconds. */
  private bus(vol: number, pan: number, wet: number, life: number): GainNode {
    const ac = this.ac!, g = ac.createGain(), pn = ac.createStereoPanner(), send = ac.createGain();
    this.fxLive++;
    g.gain.value = vol;
    pn.pan.value = Math.max(-0.9, Math.min(0.9, pan));
    send.gain.value = wet;
    g.connect(pn).connect(this.out!);
    g.connect(send).connect(this.verb!);
    setTimeout(() => { this.fxLive--; g.disconnect(); send.disconnect(); }, life * 1000 + 80);
    return g;
  }

  /** filtered noise into a node, with an attack/decay envelope */
  private burst(to: AudioNode, type: BiquadFilterType, f0: number, f1: number, q: number, peak: number, dur: number, delay = 0): void {
    const ac = this.ac!, t = ac.currentTime + delay, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = this.noiseBuf!;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(1e-4, t + dur);
    s.connect(f).connect(g).connect(to);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }

  /** a pitched sine/other drop into a node */
  private drop(to: AudioNode, type: OscillatorType, f0: number, f1: number, peak: number, dur: number, delay = 0): void {
    const ac = this.ac!, t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(18, f1), t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(1e-4, t + dur);
    o.connect(g).connect(to);
    o.start(t); o.stop(t + dur + 0.02);
  }

  /** Gun bolt on a hull: a crunch, a dull thud, and a short metallic ring (inharmonic partials). */
  /**
   * Room for another sound? The busier it gets, the louder (closer) a sound must be to get in: in a big battle
   * the far-off, faint ones you'd never pick out are dropped first. Your own (and must-hear) sounds always play.
   */
  private room(live: number, cap: number, vol: number, mine = false): boolean {
    if (mine) return true;
    if (live >= cap) return false;
    const busy = live / cap; // 0 empty .. 1 full
    return busy < 0.5 || vol > (busy - 0.5) * 1.2; // at 3/4 full it needs vol > 0.3, near full > 0.6
  }

  impactHull(vol: number, pan: number, mine: boolean): void {
    if (!this.room(this.fxLive, this.budget.fx, vol, mine)) return;
    const b = this.bus(vol, pan, 0.35, 0.6), r = 0.92 + Math.random() * 0.16;
    this.burst(b, 'bandpass', 2400 * r, 500, 1.4, 0.5, 0.09);
    this.drop(b, 'sine', 160 * r, 55, 0.7, 0.16);
    for (const [f, a] of [[1130, 0.08], [1870, 0.06], [2690, 0.045]]) this.drop(b, 'sine', f * r, f * r * 0.97, a, 0.22);
    if (mine) {
      // heard from inside the cockpit: muffled, heavy, close
      const m = this.bus(vol * 1.1, 0, 0.1, 0.5);
      this.burst(m, 'lowpass', 600, 120, 0.7, 0.6, 0.18);
      this.drop(m, 'sine', 90, 38, 0.9, 0.25);
    }
  }

  /** Gun bolt on a shield: an electric sizzle with a rising zing. */
  impactShield(vol: number, pan: number, mine: boolean): void {
    if (!this.room(this.fxLive, this.budget.fx, vol, mine)) return;
    const b = this.bus(vol, pan, 0.4, 0.5), r = 0.94 + Math.random() * 0.12;
    this.burst(b, 'highpass', 5200 * r, 2600, 0.8, 0.32, 0.12);
    this.drop(b, 'triangle', 700 * r, 1500 * r, 0.12, 0.1);
    this.drop(b, 'sine', 120, 70, mine ? 0.4 : 0.2, 0.12);
  }

  /** Missile (or other) explosion: crack, deep boom, rumbling tail into the reverb. `size` 1 = missile. */
  explosion(size: number, vol: number, pan: number): void {
    if (!this.room(this.fxLive, this.budget.fx, vol, size >= 3)) return; // capital-sized booms always play
    const d = 0.5 + size * 0.5, b = this.bus(vol, pan, 0.8, d * 2.2);
    this.burst(b, 'highpass', 3000, 1200, 0.7, 0.45, 0.05);
    this.burst(b, 'lowpass', 1600, 60, 0.9, 0.9, d * 1.3);
    this.drop(b, 'sine', 110, 28, 1.0, d * 1.1);
    this.drop(b, 'sine', 55, 24, 0.8, d * 1.6);
    this.burst(b, 'bandpass', 300, 60, 0.6, 0.35, d * 2, 0.04);
  }

  private impact(key: string, gap: number): boolean {
    const now = performance.now();
    if (now - (this.lastImpact[key] ?? 0) < gap) return false;
    this.lastImpact[key] = now;
    return true;
  }

  // ----- missiles in flight: one looping rocket voice per nearby missile -----
  // keyed by missile id: in co-op every frame's shots are fresh objects (keying by object restarted every voice)
  private missiles = new Map<number | Shot, { src: AudioBufferSourceNode; f: BiquadFilterNode; g: GainNode; pn: StereoPannerNode; rumble: OscillatorNode }>();

  /** Call every frame. Missiles near the player get a rocket hiss that pans, fades with distance, and rises in pitch as they close. */
  /**
   * Engine voices: one loop per ship (the player + the 4 nearest within 1.4 km). Main engine = a low
   * detuned saw drone + band-passed roar, both following thrust output (Ship.tf); lateral / retro jets =
   * a breathy hiss on |ts| and reverse thrust; afterburner adds a bright roar and lifts the pitch.
   */
  private engines = new Map<number, EngineVoice>();
  private abWas = false;

  /**
   * Impulse drive (owner: the first version sounded like a car). No saw drone: a pure sine sub hum, a glassy
   * whine (two sines a few Hz apart so it shimmers, through a gentle band-pass) that climbs with thrust,
   * and a smooth high plasma rush (band-passed noise). Jets are a soft airy hiss.
   */
  private engineVoice(): EngineVoice {
    const ac = this.ac!, t = ac.currentTime;
    const g = ac.createGain(), pn = ac.createStereoPanner();
    g.gain.value = 0;
    // sub hum
    const sub = ac.createOscillator(), sg = ac.createGain();
    sub.type = 'sine'; sub.frequency.value = 55; sg.gain.value = 0;
    sub.connect(sg).connect(g);
    // whine: two close sines (beating shimmer) + a fifth above, softly band-passed
    const o1 = ac.createOscillator(), o2 = ac.createOscillator(), o3 = ac.createOscillator();
    const lp = ac.createBiquadFilter(), dg = ac.createGain(), o3g = ac.createGain();
    o1.type = 'sine'; o2.type = 'sine'; o3.type = 'triangle';
    o1.frequency.value = 220; o2.frequency.value = 223.5; o3.frequency.value = 330;
    o3g.gain.value = 0.25;
    lp.type = 'bandpass'; lp.frequency.value = 300; lp.Q.value = 0.8; dg.gain.value = 0;
    o1.connect(lp); o2.connect(lp); o3.connect(o3g).connect(lp); lp.connect(dg).connect(g);
    // slow tremolo on the whine: a living, pulsing field rather than a motor
    const lfo = ac.createOscillator(), lg = ac.createGain();
    lfo.frequency.value = 5.5; lg.gain.value = 0.02; lfo.connect(lg).connect(dg.gain);
    // plasma rush: smooth band of high noise
    const roar = ac.createBufferSource(), bp = ac.createBiquadFilter(), rg = ac.createGain();
    roar.buffer = this.noiseBuf!; roar.loop = true;
    bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 1.4; rg.gain.value = 0;
    roar.connect(bp).connect(rg).connect(g);
    // jets: soft airy hiss
    const jet = ac.createBufferSource(), hp = ac.createBiquadFilter(), jg = ac.createGain();
    jet.buffer = this.noiseBuf!; jet.loop = true;
    hp.type = 'highpass'; hp.frequency.value = 4200; hp.Q.value = 0.5; jg.gain.value = 0;
    jet.connect(hp).connect(jg).connect(g);
    g.connect(pn).connect(this.out!);
    const g2 = ac.createGain(); g2.gain.value = 0.18; g.connect(g2).connect(this.verb!); // a little space
    for (const o of [sub, o1, o2, o3, lfo]) o.start(t);
    roar.start(t, Math.random()); jet.start(t, Math.random());
    return { g, pn, dg, rg, jg, sg, lp, bp, oscs: [sub, o1, o2, o3, lfo], srcs: [roar, jet], whine: [o1, o2, o3], sub };
  }

  private engineMix(w: World, pid: number): void {
    const ac = this.ac!, t = ac.currentTime, p = byId(w, pid);
    const live = new Set<number>();
    const ships = p ? [p, ...w.ships.filter((s) => s.id !== pid && !s.dead && !SHIPS[s.kind].len && Math.hypot(s.x - p.x, s.y - p.y) < 1400)
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y)).slice(0, this.budget.engines)] : [];
    for (const s of ships) {
      if (s.dead) continue;
      live.add(s.id);
      let v = this.engines.get(s.id);
      if (!v) { v = this.engineVoice(); this.engines.set(s.id, v); }
      const me = s.id === pid;
      const d = me ? 0 : Math.hypot(s.x - p!.x, s.y - p!.y);
      const fall = me ? 1 : Math.pow(1 - d / 1400, 2) * 0.35;
      const main = Math.max(0, s.tf), retro = Math.max(0, -s.tf), side = Math.abs(s.ts), ab = s.abOn ? 1 : 0;
      // whine pitch climbs with thrust (and a lot with boost); enemies sit lower
      const base = me ? 220 : s.team ? 165 : 247;
      const f = base * (1 + 0.6 * main + 0.9 * ab);
      v.g.gain.setTargetAtTime(fall * 0.5, t, 0.08);
      v.sg.gain.setTargetAtTime(0.1 + 0.12 * main + 0.1 * ab, t, 0.12);
      v.sub.frequency.setTargetAtTime(48 + 14 * main + 20 * ab, t, 0.2);
      v.dg.gain.setTargetAtTime(0.015 + 0.07 * main + 0.06 * ab, t, 0.12);
      v.whine[0].frequency.setTargetAtTime(f, t, 0.18);
      v.whine[1].frequency.setTargetAtTime(f * 1.016, t, 0.18);
      v.whine[2].frequency.setTargetAtTime(f * 1.5, t, 0.18);
      v.lp.frequency.setTargetAtTime(f * 1.2, t, 0.15);
      v.rg.gain.setTargetAtTime(0.01 + 0.09 * main + 0.22 * ab, t, 0.1);
      v.bp.frequency.setTargetAtTime(1400 + 1400 * main + 2200 * ab, t, 0.15);
      v.jg.gain.setTargetAtTime(0.07 * side + 0.06 * retro, t, 0.04);
      v.pn.pan.setTargetAtTime(me ? 0 : Math.max(-0.9, Math.min(0.9, (s.x - p!.x) / 800)), t, 0.05);
      // boost ignition: a soft sub drop and a rising shimmer as the drive kicks
      if (me && s.abOn && !this.abWas && this.impact('boost', 400)) {
        const b = this.bus(0.55, 0, 0.45, 1.2);
        this.drop(b, 'sine', 80, 34, 0.5, 0.4);
        this.drop(b, 'sine', 300, 1100, 0.18, 0.5);
        this.burst(b, 'bandpass', 900, 4200, 1.2, 0.3, 0.55);
      }
      if (me) this.abWas = s.abOn;
    }
    for (const [id, v] of this.engines) if (!live.has(id)) this.endEngine(id, v);
  }

  private endEngine(id: number, v: EngineVoice): void {
    const t = this.ac!.currentTime;
    v.g.gain.setTargetAtTime(0, t, 0.05);
    for (const n of [...v.oscs, ...v.srcs]) n.stop(t + 0.3);
    this.engines.delete(id);
  }

  /** Test hook (?shot): decode and play a voiced line. */
  voiceProbe(who: string, text: string): Promise<string> {
    return this.radio ? this.radio.probe(who, text) : Promise.resolve('no audio');
  }

  /** Cut any voice now (e.g. skipping an intro panel). */
  hush(): void {
    this.radio?.stop();
  }

  /** The intro's music, from second `at` of the intro; nothing = the intro is over. */
  introMusic(at?: number): void {
    this.music?.intro(at);
  }

  /** Every frame: the music follows the fight. `playing`: in a game that isn't over; `aside`: a card is up. */
  musicFor(w: World, pid: number, playing: boolean, aside: boolean): void {
    if (!this.music || !this.ac) return;
    if (!playing) this.mood = { mood: 'calm', until: 0 };
    else if (!aside) this.mood = nextMood(this.mood, w, pid, this.ac.currentTime);
    this.music.volume = this.musicLevel;
    this.music.update(this.mood.mood, { off: this.muted || document.hidden, speaking: this.talking(), aside });
  }

  /** What music is playing (the ?perf meter). */
  musicStats(): string { return this.music?.stats() ?? '-'; }

  /** The radio is still talking (or has a line queued). */
  talking(): boolean {
    return !!this.radio?.speaking;
  }

  /** Speak a comms line over the radio (only lines that have a recording make a sound). */
  voice(who: string, text: string): void {
    if (this.ok()) this.radio?.say(who, text);
  }

  update(w: World, pid: number, active: boolean, keepVoice = false): void {
    if (!this.ok() || !active) {
      if (!keepVoice) this.radio?.stop();
      this.stopMissiles();
      if (this.ac) for (const [id, v] of this.engines) this.endEngine(id, v);
      return;
    }
    this.engineMix(w, pid);
    const ac = this.ac!, t = ac.currentTime, p = byId(w, pid);
    const RANGE = 1600;
    const live = new Set<number | Shot>();
    if (p) {
      const near = w.shots.filter((m) => m.k === 'm' && Math.hypot(m.x - p.x, m.y - p.y) < RANGE)
        .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y)).slice(0, this.budget.missiles);
      for (const m of near) {
        const key = m.id ?? m;
        live.add(key);
        let v = this.missiles.get(key);
        if (!v) {
          const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), pn = ac.createStereoPanner();
          src.buffer = this.noiseBuf!; src.loop = true;
          f.type = 'bandpass'; f.Q.value = 1.6; f.frequency.value = 1200;
          g.gain.value = 0;
          const rumble = ac.createOscillator(), rg = ac.createGain();
          rumble.type = 'sawtooth'; rumble.frequency.value = 62; rg.gain.value = 0.25;
          const rl = ac.createBiquadFilter(); rl.type = 'lowpass'; rl.frequency.value = 260;
          src.connect(f).connect(g);
          rumble.connect(rl).connect(rg).connect(g);
          g.connect(pn).connect(this.out!);
          src.start(t, Math.random()); rumble.start(t);
          v = { src, f, g, pn, rumble };
          this.missiles.set(key, v);
        }
        const dx = m.x - p.x, dy = m.y - p.y, d = Math.hypot(dx, dy) || 1;
        const closing = -(dx * (m.vx - p.vx) + dy * (m.vy - p.vy)) / d; // + when approaching
        const atMe = m.tg === pid, mine = m.o === pid;
        const fall = Math.pow(1 - d / RANGE, 2);
        const vol = (atMe ? 0.5 : mine ? 0.3 : 0.22) * fall + (mine && d < 300 ? 0.15 : 0);
        v.g.gain.setTargetAtTime(vol, t, 0.04);
        v.f.frequency.setTargetAtTime(Math.max(400, 1300 * (1 + closing / 1400)), t, 0.05);
        v.rumble.frequency.setTargetAtTime(Math.max(35, 62 * (1 + closing / 1400)), t, 0.05);
        v.pn.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, dx / 800)), t, 0.05);
      }
    }
    for (const [m, v] of this.missiles) if (!live.has(m)) this.endMissile(m, v);
  }

  private endMissile(m: number | Shot, v: { src: AudioBufferSourceNode; g: GainNode; rumble: OscillatorNode }): void {
    const t = this.ac!.currentTime;
    v.g.gain.setTargetAtTime(0, t, 0.03);
    v.src.stop(t + 0.2); v.rumble.stop(t + 0.2);
    this.missiles.delete(m);
  }

  private stopMissiles(): void {
    if (!this.ac) { this.missiles.clear(); return; }
    for (const [m, v] of this.missiles) this.endMissile(m, v);
  }

  fromEvents(ev: SimEvent[], w: World, pid: number): void {
    if (!this.ok()) return;
    const p = byId(w, pid);
    const near = (x: number, y: number) => (p ? Math.max(0, 1 - Math.hypot(x - p.x, y - p.y) / HEAR) : 0.3);
    for (const e of ev) {
      switch (e.t) {
        case 'fire': {
          const mine = e.id === pid;
          const shooter = w.ships.find((s) => s.id === e.id);
          const heavy = !!shooter && SHIPS[shooter.kind].len !== undefined;
          const v = mine ? 0.55 : near(e.x, e.y) * (heavy ? 0.7 : 0.35);
          if (v < 0.03 || (!mine && !heavy && Math.random() > 0.6) || (e.gun === 'battery' && Math.random() > 0.3)) break;
          // pan by where the shot is relative to the player (screen x)
          const pan = mine ? (this.barrel = -this.barrel) * 0.12 : p ? (e.x - p.x) / 900 : 0;
          const g = mine && (e.gun === 'flak' || e.gun === 'rail' || e.gun === 'ion') ? e.gun : 'player';
          this.gun(mine ? g : heavy ? 'heavy' : e.team ? 'enemy' : 'friend', v, pan);
          break;
        }
        case 'hit': {
          // missiles are voiced by their explosion ('pop'); beams hit every step, so impacts are throttled
          if (e.dmg >= 40) break;
          const mine = e.id === pid, v = mine ? 0.7 : near(e.x, e.y) * 0.45;
          if (v < 0.04 || !this.impact(mine ? 'hullMe' : 'hull', mine ? 90 : 45)) break;
          this.impactHull(v, p ? (e.x - p.x) / 900 : 0, mine);
          break;
        }
        case 'subDown': {
          const v = e.by === pid ? 1 : Math.max(0.2, near(e.x, e.y));
          this.noise(0.7, 0.3 * v, 900, 80, 0.5);
          this.tone(160, 40, 0.5, 0.12 * v);
          break;
        }
        case 'beam': {
          const s = w.ships.find((x) => x.id === e.id);
          const v = s ? Math.max(0.25, near(s.x, s.y)) : 0.3;
          if (e.phase === 'charge') this.tone(90, 420, 2.8, 0.06 * v, 'sawtooth');
          else { this.noise(2.2, 0.22 * v, 1400, 300, 0.4); this.tone(70, 55, 2.2, 0.12 * v, 'sawtooth'); }
          break;
        }
        case 'arrive':
          this.tone(300, 1600, 0.6, 0.06);
          break;
        case 'flak': {
          // a rolling drumbeat of dull crumps: bursts are many, so spaced out, each a different size
          const v = near(e.x, e.y);
          if (v > 0.05 && this.impact('flak', 85)) this.explosion(0.4 + Math.random() * 0.5, (0.22 + Math.random() * 0.16) * v, p ? (e.x - p.x) / 900 : 0);
          break;
        }
        case 'jump': {
          // the rift: a rising charge; the arrival: a deep thunderclap you hear from anywhere
          const v = Math.max(0.45, near(e.x, e.y)), pan = p ? Math.max(-1, Math.min(1, (e.x - p.x) / 2500)) : 0;
          if (e.phase === 'open' || e.phase === 'out') { this.tone(60, 700, 1.4, 0.07 * v, 'sawtooth'); this.noise(1.4, 0.12 * v, 400, 3000, 0.6); }
          else {
            const b = this.bus(0.9 * v, pan, 0.6, 1.4);
            this.drop(b, 'sine', 110, 28, 1.6, 0.5);
            this.burst(b, 'lowpass', 2400, 120, 1.4, 0.5, 0.9);
            this.explosion(3, 0.5 * v, pan);
          }
          break;
        }
        case 'bay':
          if (e.id === pid && !e.again) { this.tone(660, 660, 0.1, 0.04); setTimeout(() => this.tone(990, 990, 0.14, 0.04), 120); }
          break;
        case 'shd': {
          if (e.dmg >= 40) break;
          const mine = e.id === pid, v = mine ? 0.6 : near(e.x, e.y) * 0.4;
          if (v < 0.04 || !this.impact(mine ? 'shdMe' : 'shd', mine ? 80 : 45)) break;
          this.impactShield(v, p ? (e.x - p.x) / 900 : 0, mine);
          break;
        }
        case 'pop': {
          const v = Math.max(0, 1 - (p ? Math.hypot(e.x - p.x, e.y - p.y) : 600) / 1800);
          if (v > 0.03) this.explosion(1, 0.85 * v, p ? (e.x - p.x) / 900 : 0);
          break;
        }
        case 'boom': {
          const big = SHIPS[e.kind].len !== undefined;
          const v = e.id === pid ? 1 : Math.max(big ? 0.4 : 0.15, near(e.x, e.y));
          this.explosion(big ? 4 : e.kind === 'bomber' ? 2 : 1.5, 0.9 * v, p ? (e.x - p.x) / 900 : 0);
          break;
        }
        case 'lock':
          if (e.id === pid) { this.tone(1320, 1320, 0.08, 0.04); setTimeout(() => this.tone(1760, 1760, 0.1, 0.04), 90); }
          break;
        case 'mis':
          if (e.id === pid) {
            // ignition: a thump, then a rising whoosh as the motor lights
            const b = this.bus(0.7, 0, 0.5, 1);
            this.drop(b, 'sine', 120, 45, 0.6, 0.18);
            this.burst(b, 'bandpass', 300, 2600, 0.9, 0.35, 0.55);
            this.burst(b, 'lowpass', 900, 150, 0.7, 0.3, 0.4, 0.03);
          }
          if (e.tg === pid) { this.tone(880, 880, 0.12, 0.05, 'triangle'); setTimeout(() => this.tone(880, 880, 0.12, 0.05, 'triangle'), 180); }
          break;
        case 'cm':
          if (e.id === pid) this.noise(0.3, 0.1, 5000, 1500, 1);
          break;
        case 'dodge':
          if (e.id === pid) {
            // thruster kick: sharp pop, a whoosh sweeping down, a low thump
            const b = this.bus(0.7, 0, 0.25, 0.7);
            this.burst(b, 'highpass', 3000, 1500, 0.7, 0.35, 0.06);
            this.burst(b, 'bandpass', 2600, 380, 1.1, 0.6, 0.38);
            this.drop(b, 'sine', 120, 45, 0.5, 0.25);
          }
          break;
        case 'bump':
          if (e.id === pid) this.noise(0.25, 0.25, 300, 80);
          break;
        case 'rockBreak': {
          // a dry stony crunch, bigger rocks deeper and longer
          const v = near(e.x, e.y);
          if (v > 0.02) this.noise(0.35 + e.r / 250, 0.45 * v, 260 - Math.min(150, e.r), 50);
          break;
        }
      }
    }
  }
}

interface EngineVoice {
  g: GainNode; pn: StereoPannerNode; dg: GainNode; rg: GainNode; jg: GainNode; sg: GainNode;
  lp: BiquadFilterNode; bp: BiquadFilterNode; sub: OscillatorNode; whine: OscillatorNode[];
  oscs: OscillatorNode[]; srcs: AudioBufferSourceNode[];
}
