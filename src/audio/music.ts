// Background music: the owner's four tracks (made in Suno; cut and compressed by scripts/music.py). Loading must never
// get in the game's way: nothing is fetched until the player has tapped into the game (the intro's track: while the
// title card waits), one track at a time at low priority, the one needed next first. Until a track is ready the
// one before it plays on (or nothing). The service worker keeps them, so each downloads once.
import type { Mood } from './mood';
import tracks from './music/tracks.json';

export type Track = Mood | 'intro';
const URLS: Record<Track, string> = {
  intro: new URL('./music/intro.m4a', import.meta.url).href,
  calm: new URL('./music/calm.m4a', import.meta.url).href,
  battle: new URL('./music/battle.m4a', import.meta.url).href,
  boss: new URL('./music/boss.m4a', import.meta.url).href,
};
/** Loudness per track, under the voices and guns. `duck`: under someone speaking. `aside`: behind a card (pause, debrief, menu). */
const LEVEL: Record<Track, number> = { intro: 0.42, calm: 0.3, battle: 0.32, boss: 0.32 };
const DUCK = 0.5, ASIDE = 0.6;
/** Fade in (s) of each track; whatever played before fades out over `OUT`. */
const FADE_IN: Record<Track, number> = { intro: 0.8, calm: 4, battle: 0.8, boss: 1.2 };
const FADE_OUT = { up: 1.6, down: 4 };
/** Music volume steps (pause card), 0 = off; step 3 is as mixed. */
export const VOLUME = [0, 0.4, 0.7, 1, 1.4, 1.9];
const BEAT = 60 / 140;
/** decoded sample rate: the tracks have little up high, and a minute and a half at 48 kHz would take 35 MB of memory */
const RATE = { full: 32000, lite: 24000 };

const bytes = new Map<Track, Promise<ArrayBuffer | null>>();
/** Download a track (once). Failing is fine: no music; asked again later, it tries again. */
function fetchTrack(t: Track): Promise<ArrayBuffer | null> {
  let p = bytes.get(t);
  if (!p) {
    p = fetch(URLS[t], { priority: 'low' } as RequestInit).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
    bytes.set(t, p);
  }
  return p;
}
/** The player asked their browser to save data: play without music. */
const saveData = (): boolean => !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
/** Fetch the intro's track ahead of its first scene (while the title card waits for a tap). */
export function prefetchIntro(): void { if (!saveData()) void fetchTrack('intro'); }

interface Playing { track: Track; src: AudioBufferSourceNode; g: GainNode; /** context time at which position 0 played (or would have) */ zero: number }

export class Music {
  volume = 3;
  private buf = new Map<Track, AudioBuffer>();
  private busy = false;
  private failed = new Map<Track, number>();
  private now: Playing | null = null;
  private bus: GainNode;
  private level = -1;
  /** where the calm track was when a fight broke in */
  private calmAt = 0;
  /** the intro's own clock: context time at which it started */
  private introZero: number | null = null;

  constructor(private ac: AudioContext, out: AudioNode, private lite: boolean) {
    this.bus = ac.createGain();
    this.bus.gain.value = 0;
    this.bus.connect(out);
    // the game's frames stop when the page is hidden, so update() can't do this one
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.bus.gain.setTargetAtTime(0, ac.currentTime, 0.1); this.level = -1; } });
  }

  /** The intro is at second `at` (each scene says so when it starts; Next jumps ahead). Undefined: it's over. */
  intro(at?: number): void {
    if (at === undefined) { this.introZero = null; return; }
    const zero = this.ac.currentTime - at;
    if (this.introZero !== null && Math.abs(zero - this.introZero) < 0.35) return; // on time: let it run
    this.introZero = zero;
    if (this.now?.track === 'intro') this.play('intro');
  }

  /** Every frame: what should be playing. `off`: silent (muted, or the page is hidden). */
  update(mood: Mood, o: { off: boolean; speaking: boolean; aside: boolean }): void {
    const { ac } = this, t = ac.currentTime, want: Track = this.introZero !== null ? 'intro' : mood;
    const off = o.off || !VOLUME[this.volume];
    const level = off ? 0 : VOLUME[this.volume] * (o.speaking ? DUCK : 1) * (o.aside && want !== 'intro' ? ASIDE : 1);
    if (level !== this.level) { this.bus.gain.setTargetAtTime(level, t, level < this.level ? 0.12 : 0.5); this.level = level; }
    if (off) return;
    this.load(want);
    if (this.now?.track !== want && this.buf.has(want)) this.play(want);
    else if (this.introZero === null && this.now?.track === 'intro') this.end(this.now, 1.2); // skipped, and nothing to follow it yet
  }

  /** What's playing and what's in memory (?perf, tests). */
  stats(): string { return `${this.now?.track ?? '-'} [${[...this.buf.keys()].join(' ')}]`; }

  /** Get tracks ready one at a time: the one wanted now, then what usually comes next. */
  private load(want: Track): void {
    if (this.busy || saveData()) return;
    const order: Track[] = want === 'intro' ? ['intro', 'calm'] : [want, 'calm', 'battle', 'boss'];
    const next = order.find((x) => !this.buf.has(x) && (this.failed.get(x) ?? -99) < this.ac.currentTime - 30);
    if (!next) return;
    this.busy = true;
    // OfflineAudioContext only to pick the sample rate; decoding runs off the main thread
    void fetchTrack(next).then((b) => (b ? new OfflineAudioContext(2, 1, this.lite ? RATE.lite : RATE.full).decodeAudioData(b) : null)).catch(() => null)
      .then((b) => {
        bytes.delete(next); // decoding used the bytes up
        if (b) this.buf.set(next, b); else this.failed.set(next, this.ac.currentTime);
        this.busy = false;
      });
  }

  private play(track: Track): void {
    const { ac } = this, b = this.buf.get(track)!, old = this.now, src = ac.createBufferSource(), g = ac.createGain();
    src.buffer = b;
    let when = ac.currentTime + 0.03, from = 0;
    if (track === 'intro') {
      from = when - (this.introZero ?? when);
      if (from >= b.duration) return;
    } else {
      const len = tracks.loop[track];
      src.loop = true; src.loopStart = tracks.pad; src.loopEnd = tracks.pad + len;
      from = track === 'calm' ? this.calmAt : 0;
      if (old && old.track !== 'intro') when += BEAT - ((when - old.zero) % BEAT); // come in on the beat
    }
    src.connect(g).connect(this.bus);
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(LEVEL[track], when + FADE_IN[track]);
    src.start(when, from + (track === 'intro' ? 0 : tracks.pad));
    this.now = { track, src, g, zero: when - from };
    src.onended = () => { g.disconnect(); if (this.now?.src === src) this.now = null; };
    if (old) this.end(old, track === 'calm' ? FADE_OUT.down : track === 'intro' ? 0.8 : FADE_OUT.up);
  }

  private end(p: Playing, secs: number): void {
    const t = this.ac.currentTime;
    // back on a whole beat, so the calm track picks up where it was without losing the beat
    if (p.track === 'calm') this.calmAt = (Math.floor((t - p.zero) / (BEAT * 4)) * BEAT * 4) % tracks.loop.calm;
    if (p.track === 'intro' && this.introZero === null) this.buf.delete('intro'); // played once: give the memory back
    const v = p.g.gain.value;
    p.g.gain.cancelScheduledValues(t);
    p.g.gain.setValueAtTime(v, t); // from wherever its fade-in had got to
    p.g.gain.setTargetAtTime(0, t, secs / 3);
    p.src.stop(t + secs * 1.6);
    if (this.now === p) this.now = null;
  }
}
