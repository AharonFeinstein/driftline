#!/usr/bin/env python
"""Record the instructor's voice lines with Kokoro (Apache-2.0 model, runs locally).

  VOICE_LIST=1 npx vitest run tests/voice.test.ts        # writes scripts/voice-lines.json
  ~/kokoro-tts/.venv/bin/python scripts/voice.py          # records missing lines into public/voice/

Clean speech only: the radio sound (band-limit, metallic ring, crunch, static, closing beep) is added live
in the game (src/audio/sound.ts, Sound.radio), so it can be tuned without re-recording.
Removes recordings that are no longer in the list. Needs ffmpeg.
"""
import json, os, subprocess, sys, tempfile
import numpy as np, soundfile as sf
from kokoro import KPipeline

VOICE = os.environ.get('DRIFTLINE_VOICE', 'af_heart')
SPEED = float(os.environ.get('DRIFTLINE_VOICE_SPEED', '1.05'))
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
pipe = KPipeline(lang_code=VOICE[0], repo_id='hexgrad/Kokoro-82M')
for i, l in enumerate(todo):
    audio = np.concatenate([a for _, _, a in pipe(l['text'], voice=VOICE, speed=SPEED)])
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp: wav = tmp.name
    sf.write(wav, audio, 24000)
    # mono AAC at 22 kHz: the radio filter tops out near 3.5 kHz, so this loses nothing audible
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', wav, '-af', 'loudnorm=I=-18:TP=-2', '-ar', '22050', '-ac', '1',
                    '-c:a', 'aac', '-b:a', '40k', os.path.join(outdir, l['key'] + '.m4a')], check=True)
    os.remove(wav)
    print(f'[{i + 1}/{len(todo)}] {l["text"]}')
