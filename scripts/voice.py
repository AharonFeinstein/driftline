#!/usr/bin/env python
"""Record the radio voice lines (each speaker has its own voice, src/audio/voiceKey.ts VOICES) with Kokoro (Apache-2.0 model, runs locally).

  VOICE_LIST=1 npx vitest run tests/voice.test.ts        # writes scripts/voice-lines.json
  ~/kokoro-tts/.venv/bin/python scripts/voice.py          # records missing lines into public/voice/

Clean speech only: the radio sound (band-limit, metallic ring, crunch, static, closing beep) is added live
in the game (src/audio/sound.ts, Sound.radio), so it can be tuned without re-recording.
Removes recordings that are no longer in the list. Needs ffmpeg.
"""
import json, os, subprocess, sys, tempfile
import numpy as np, soundfile as sf
from kokoro import KPipeline

root = os.path.join(os.path.dirname(__file__), '..')
lines = json.load(open(os.path.join(root, 'scripts', 'voice-lines.json')))
outdir = os.path.join(root, 'public', 'voice')
os.makedirs(outdir, exist_ok=True)
keep = {l['key'] for l in lines}
for f in os.listdir(outdir):
    if f.endswith('.m4a') and f[:-4] not in keep:
        os.remove(os.path.join(outdir, f)); print('removed', f)
todo = [l for l in lines if not os.path.exists(os.path.join(outdir, l['key'] + '.m4a'))]
if not todo: print('all', len(lines), 'lines recorded'); sys.exit(0)
pipes = {}  # one pipeline per language: the voice name's first letter (a = American, b = British English)
for i, l in enumerate(todo):
    lang = l['voice'][0]
    if lang not in pipes: pipes[lang] = KPipeline(lang_code=lang, repo_id='hexgrad/Kokoro-82M')
    audio = np.concatenate([a for _, _, a in pipes[lang](l['text'], voice=l['voice'], speed=l['speed'])])
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp: wav = tmp.name
    sf.write(wav, audio, 24000)
    # mono AAC at 22 kHz: the radio filter tops out near 3.5 kHz, so this loses nothing audible
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', wav, '-af', 'loudnorm=I=-18:TP=-2', '-ar', '22050', '-ac', '1',
                    '-c:a', 'aac', '-b:a', '40k', os.path.join(outdir, l['key'] + '.m4a')], check=True)
    os.remove(wav)
    print(f'[{i + 1}/{len(todo)}] {l["who"]}: {l["text"]}')
