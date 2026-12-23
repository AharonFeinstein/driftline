#!/usr/bin/env python
"""Record the radio voice lines (each speaker has its own voice, src/audio/voiceKey.ts VOICES) with Kokoro (Apache-2.0 model, runs locally).

  VOICE_LIST=1 npx vitest run tests/voice.test.ts        # writes scripts/voice-lines.json
  ~/kokoro-tts/.venv/bin/python scripts/voice.py          # records missing lines into public/voice/

Clean speech only: the radio sound (band-limit, metallic ring, crunch, static, closing beep) is added live
in the game (src/audio/sound.ts, Sound.radio), so it can be tuned without re-recording.
Removes recordings that are no longer in the list. Needs ffmpeg.
"""
import json, os, re, subprocess, sys, tempfile
import numpy as np, soundfile as sf
from kokoro import KPipeline

PAUSE = 0.16  # s of quiet before a pilot's name after a comma ("Good kill, Kestrel."); the voices often leave none
SR = 24000

def speak(pipe, l):
    """The line as audio, with the pause before each name topped up at the quietest moment just before it."""
    parts, cuts, off = [], [], 0
    for r in pipe(l['text'], voice=l['voice'], speed=l['speed']):
        toks = r.tokens or []
        for p, t in zip(toks, toks[1:]):
            if p.text == ',' and re.fullmatch('Kestrel|Wren|Merlin|Shrike', t.text) and t.start_ts is not None: cuts.append(off + int(t.start_ts * SR))
        parts.append(np.asarray(r.audio)); off += len(parts[-1])
    a, w = np.concatenate(parts), SR // 100
    for c in reversed(cuts):
        e = np.array([np.sqrt((a[j:j + w] ** 2).mean()) for j in range(0, len(a) - w, w)])
        quiet, lo, hi = e < e.max() * 10 ** (-32 / 20), max(0, c // w - 14), min(len(e), c // w + 5)
        k = m = n = lo + int(np.argmin(e[lo:hi]))
        while m > 0 and quiet[m - 1]: m -= 1
        while n + 1 < len(e) and quiet[n + 1]: n += 1
        add = int(PAUSE * SR) - (n - m + 1) * w * int(quiet[k])
        if add <= 0: continue
        cut, f = k * w + w // 2, int(0.012 * SR)  # fade out and in, so a cut through a sound doesn't click
        head, tail = a[:cut].copy(), a[cut:].copy()
        head[-f:] *= np.linspace(1, 0, f); tail[:f] *= np.linspace(0, 1, f)
        a = np.concatenate([head, np.zeros(add, a.dtype), tail])
    return a

root = os.path.join(os.path.dirname(__file__), '..')
lines = json.load(open(os.path.join(root, 'scripts', 'voice-lines.json')))
outdir = os.path.join(root, 'public', 'voice')
os.makedirs(outdir, exist_ok=True)
keep = {l['key'] for l in lines}
for f in os.listdir(outdir):
    if f.endswith('.m4a') and f[:-4] not in keep:
        os.remove(os.path.join(outdir, f)); print('removed', f)
# acted speakers are recorded by scripts/voice_acted.py; it copies their voices from a short clip made here
REFS = {
    'Lark': "Come on, stay with me! They're right behind us, and I am not losing this ship today. Ha! Did you see that? One down, and plenty more where that came from!",
    'Vane': "Watch your left! They're coming in fast, and there are too many of them. Hold on, I'm almost there. Yes! That's how it's done. Now, who's next?",
    'Kestrel': "I know this place. I grew up out here, and I never thought I'd be back. Wait, what was that? Something just came through, and it's heading our way! All right, I'm going in.",
}
acted = {l['who']: l['voice'] for l in lines if l.get('feel')}
for who, voice in acted.items():
    ref = os.path.expanduser(f'~/chatterbox-tts/ref-{who}.wav')
    if os.path.isdir(os.path.dirname(ref)) and not os.path.exists(ref):
        sf.write(ref, np.concatenate([np.asarray(r.audio) for r in KPipeline(lang_code=voice[0], repo_id='hexgrad/Kokoro-82M')(REFS[who], voice=voice, speed=1.05)]), SR)
if any(l.get('feel') and not os.path.exists(os.path.join(outdir, l['key'] + '.m4a')) for l in lines):
    print('acted lines missing: run ~/chatterbox-tts/.venv/bin/python scripts/voice_acted.py')
lines = [l for l in lines if not l.get('feel')]
todo = [l for l in lines if not os.path.exists(os.path.join(outdir, l['key'] + '.m4a'))]
if not todo: print('all', len(lines), 'lines recorded'); sys.exit(0)
pipes = {}  # one pipeline per language: the voice name's first letter (a = American, b = British English)
for i, l in enumerate(todo):
    lang = l['voice'][0]
    if lang not in pipes: pipes[lang] = KPipeline(lang_code=lang, repo_id='hexgrad/Kokoro-82M')
    audio = speak(pipes[lang], l)
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp: wav = tmp.name
    sf.write(wav, audio, SR)
    # mono AAC at 22 kHz: the radio filter tops out near 3.5 kHz, so this loses nothing audible
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', wav, '-af', 'loudnorm=I=-18:TP=-2', '-ar', '22050', '-ac', '1',
                    '-c:a', 'aac', '-b:a', '40k', os.path.join(outdir, l['key'] + '.m4a')], check=True)
    os.remove(wav)
    print(f'[{i + 1}/{len(todo)}] {l["who"]}: {l["text"]}')
