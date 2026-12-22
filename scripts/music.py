#!/usr/bin/env python
"""Cut and compress the music (made by the owner in Suno) into src/audio/music/*.m4a, which the game loads.

  ~/kokoro-tts/.venv/bin/python scripts/music.py     # needs numpy, soundfile, ffmpeg on macOS (aac_at encoder)

The originals are in music-src/ (not in git: 14 MB). All four are 140 (70) BPM in the same key.
- intro: edited to the scenes of ui/intro.ts. The song's own hush falls on the cut to the Halcyon, its drums come back
  with Kestrel, and its last chord lands on the title.
- loops: `cut` = (start, bars): both ends sound alike and sit on the beat; the end is crossfaded into what came just
  before the start. A little of the loop is repeated at both ends of the file (PAD), so the delay an AAC decoder adds
  can't put a gap in it (audio/music.ts loops inside the file).
"""
import json, os, subprocess, tempfile
import numpy as np, soundfile as sf

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC, OUT = os.path.join(ROOT, 'music-src'), os.path.join(ROOT, 'src', 'audio', 'music')
SR, RATE, PAD, BAR = 44100, '80k', 0.15, 60 / 140 * 4
LOOPS = {'calm': (20.39, 48, 1.7), 'battle': (11.72, 32, 0.43), 'boss': (47.27, 52, 0.43)}  # start s, bars, crossfade s
# intro: (from this second of the song, at this second of the intro, fade in s); each piece runs until the next has faded in
INTRO, INTRO_SECS = [(4.2, 0, 1.2), (144.11, 77.7, 0.6), (186.31, 82.2, 1.4)], 94.4

def load(name):
    with tempfile.TemporaryDirectory() as d:
        wav = os.path.join(d, 'a.wav')
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', os.path.join(SRC, name + '.mp3'), '-ar', str(SR), '-ac', '2', wav], check=True)
        return sf.read(wav)[0]

def save(name, x):
    os.makedirs(OUT, exist_ok=True)
    with tempfile.TemporaryDirectory() as d:
        wav = os.path.join(d, 'a.wav')
        sf.write(wav, np.clip(x, -1, 1), SR, subtype='PCM_16')
        out = os.path.join(OUT, name + '.m4a')
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', wav, '-c:a', 'aac_at', '-b:a', RATE, '-map_metadata', '-1', '-movflags', '+faststart', out], check=True)
    print(f'{name}: {len(x) / SR:.2f} s, {os.path.getsize(out) / 1024:.0f} KB')

def best_shift(x, s, e, reach=0.025):
    """Slide the end by up to 25 ms so the drums on both sides of the join coincide."""
    n, r, m = int(1.2 * SR), int(reach * SR), x.mean(1)
    a = m[s:s + n]
    return max(range(-r, r + 1, 4), key=lambda k: float(np.dot(a, m[e + k:e + k + n]) / (np.linalg.norm(m[e + k:e + k + n]) + 1e-9)))

secs = {}
for name, (start, bars, fade) in LOOPS.items():
    x = load(name); s = int(start * SR); e = int((start + bars * BAR) * SR)
    k = best_shift(x, s, e); e += k
    f = int(fade * SR); u = np.linspace(0, np.pi / 2, f)[:, None]
    loop = x[s:e].copy()
    loop[-f:] = loop[-f:] * np.cos(u) + x[s - f:s] * np.sin(u)
    p = int(PAD * SR)
    save(name, np.concatenate([loop[-p:], loop, loop[:p]]))
    secs[name] = round(len(loop) / SR, 5)
    print(f'  loop {secs[name]} s, end moved {k / SR * 1000:.1f} ms')

x = load('intro'); out = np.zeros((int(INTRO_SECS * SR), 2))
for i, (src, at, fade) in enumerate(INTRO):
    end = INTRO[i + 1][1] + INTRO[i + 1][2] if i + 1 < len(INTRO) else INTRO_SECS
    a, n = int(at * SR), int((end - at) * SR); seg = x[int(src * SR):int(src * SR) + n].copy(); n = len(seg)
    tail = INTRO[i + 1][2] if i + 1 < len(INTRO) else 1.0
    f, g = int(fade * SR), int(tail * SR)
    seg[:f] *= np.sin(np.linspace(0, np.pi / 2, f))[:, None]
    seg[-g:] *= np.cos(np.linspace(0, np.pi / 2, g))[:, None]
    out[a:a + n] += seg[:len(out) - a]
save('intro', out)
json.dump({'pad': PAD, 'loop': secs}, open(os.path.join(OUT, 'tracks.json'), 'w'), indent=1)
