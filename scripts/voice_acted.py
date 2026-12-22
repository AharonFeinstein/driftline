#!/usr/bin/env python
"""Record the acted lines (speakers with `feel` in src/audio/voiceKey.ts VOICES: Lark and Vane) with Chatterbox, which can
put feeling into a line (Kokoro can't). MIT model, runs locally; the voices are copied from the Kokoro ones, so each
wingman stays the same person.

  VOICE_LIST=1 npx vitest run tests/voice.test.ts                 # writes scripts/voice-lines.json
  ~/kokoro-tts/.venv/bin/python scripts/voice.py                  # all other lines, and the reference clips this needs
  ~/chatterbox-tts/.venv/bin/python scripts/voice_acted.py        # missing acted lines (~10 min for 60; one at a time, it fills the GPU)

Set up once: python3.12 -m venv ~/chatterbox-tts/.venv, pip install chatterbox-tts==0.1.7 "setuptools<81".
Every line is recorded several times. A take counts only if a speech recogniser (Whisper) hears the right words in it;
of those, the one with the most movement in its pitch that still sounds like the wingman is kept.
"""
import difflib, json, os, re, subprocess, sys, tempfile
import librosa, numpy as np, soundfile as sf, torch
from chatterbox.tts import ChatterboxTTS
from transformers import pipeline

TAKES, MOST = 3, 8     # takes per line; how many to try when none of them has the right words
PAUSE = 0.16           # s of quiet before a pilot's name after a comma (as scripts/voice.py)
REF = os.path.expanduser('~/chatterbox-tts/ref-%s.wav')
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
out = lambda l: os.path.join(root, 'public', 'voice', l['key'] + '.m4a')
lines = [l for l in json.load(open(os.path.join(root, 'scripts', 'voice-lines.json'))) if l.get('feel')]
todo = [l for l in lines if not os.path.exists(out(l))]
if not todo: print('all', len(lines), 'acted lines recorded'); sys.exit(0)

tts = ChatterboxTTS.from_pretrained('mps')
asr = pipeline('automatic-speech-recognition', 'openai/whisper-small.en', device='cpu')
SR = tts.sr
plain = lambda t: re.sub(r'[^a-z]', '', t.lower().replace('wren', 'ren'))
embed = lambda a: tts.ve.embeds_from_wavs([librosa.resample(a, orig_sr=SR, target_sr=16000)], sample_rate=16000).mean(0)
who_is, conds = {}, {}

def trim(a):
    a, _ = librosa.effects.trim(a, top_db=38)
    f = int(0.01 * SR); a = a.copy(); a[:f] *= np.linspace(0, 1, f); a[-f:] *= np.linspace(1, 0, f)
    return a

def name_pause(a, words):
    """A short quiet before the pilot's name, at the quietest moment near where the recogniser hears it start."""
    names = [w for w in words[1:] if re.fullmatch(r'\W*(kestrel|w?ren|merlin|shrike)\W*', w['text'].lower()) and w['timestamp'][0]]
    for w in reversed(names):
        c, n = int(w['timestamp'][0] * SR), SR // 100
        e = np.array([np.sqrt((a[j:j + n] ** 2).mean()) for j in range(0, len(a) - n, n)])
        lo, hi = max(0, c // n - 14), min(len(e), c // n + 8)
        if hi <= lo: continue
        quiet, k = e < e.max() * 10 ** (-32 / 20), lo + int(np.argmin(e[lo:hi])); i = j = k
        while i > 0 and quiet[i - 1]: i -= 1
        while j + 1 < len(e) and quiet[j + 1]: j += 1
        add = int(PAUSE * SR) - (j - i + 1) * n * int(quiet[k])
        if add <= 0: continue
        cut, f = k * n + n // 2, int(0.012 * SR); head, tail = a[:cut].copy(), a[cut:].copy()
        head[-f:] *= np.linspace(1, 0, f); tail[:f] *= np.linspace(0, 1, f)
        a = np.concatenate([head, np.zeros(add, a.dtype), tail])
    return a

for i, l in enumerate(todo):
    who, ref = l['who'], REF % l['who']
    if who not in who_is:
        tts.prepare_conditionals(ref, exaggeration=l['feel'])
        who_is[who], conds[who] = embed(librosa.load(ref, sr=SR)[0]), tts.conds
    tts.conds = conds[who]  # the copied voice, prepared once
    good, heard = [], []
    for take in range(MOST):
        if take >= TAKES and good: break
        torch.manual_seed(100 + take)
        # shouted lines get more; each take a little different
        ex = l['feel'] + (0.25 if '!' in l['text'] else 0) + (take % 3 - 1) * 0.12
        a = trim(tts.generate(l['text'], exaggeration=ex, cfg_weight=0.35).squeeze().cpu().numpy())
        r = asr({'raw': librosa.resample(a, orig_sr=SR, target_sr=16000), 'sampling_rate': 16000}, return_timestamps='word')
        match = difflib.SequenceMatcher(None, plain(l['text']), plain(r['text'])).ratio(); heard.append(r['text'].strip())
        rate = len(l['text']) / (len(a) / SR)
        if match < 0.9 or not 6 < rate < 26: continue
        f0, v, _ = librosa.pyin(a.astype(float), fmin=65, fmax=520, sr=SR, frame_length=1024); f = f0[v]
        st = 12 * np.log2(f / np.median(f)) if len(f) > 8 else np.zeros(1)
        move = min(14.0, float(np.percentile(st, 90) - np.percentile(st, 10)))
        e = embed(a); same = float(e @ who_is[who] / np.linalg.norm(e) / np.linalg.norm(who_is[who]))
        if same < 0.78 or move < 3: continue  # a croak, or someone else
        good.append((move / 14 + 2.5 * same, move, same, a, r['chunks']))
    if not good: print(f'!! {who}: {l["text"]} | no good take, heard: {heard}', flush=True); continue
    _, move, same, a, words = max(good, key=lambda g: g[0])
    if re.search(r', (Kestrel|Wren|Merlin|Shrike)\b', l['text']): a = name_pause(a, words)
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp: wav = tmp.name
    sf.write(wav, a, SR)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', wav, '-af', 'loudnorm=I=-18:TP=-2', '-ar', '22050', '-ac', '1',
                    '-c:a', 'aac', '-b:a', '40k', out(l)], check=True)
    os.remove(wav)
    print(f'[{i + 1}/{len(todo)}] {who}: {l["text"]} | {len(good)}/{len(heard)} takes good, pitch moves {move:.0f} semitones, same voice {same:.2f}', flush=True)
