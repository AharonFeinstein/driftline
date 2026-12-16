# Ship sprites: generated with Gemini from the concept sheets, keyed and packed for the game.
#
#   python scripts/sprites.py gen [name ...]   # Gemini -> shots/sprites-raw/<name>.png (needs GEMINI_API_KEY)
#   python scripts/sprites.py process          # raw -> src/render/sprites/<name>.webp (alpha, cropped)
#
# Needs Pillow (any venv: `python -m venv v && v/bin/pip install pillow`). Concept sheets are in
# shots/concepts/ (made with the same API, see docs/HISTORY.md). Every sprite faces +x (nose right),
# top-down, on flat magenta that `process` keys out. Capitals come without turrets, beam, dome or engines:
# the game draws those parts on top (render/parts.ts) where the sim has them.
import base64, json, os, sys, urllib.request, concurrent.futures as cf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'shots', 'sprites-raw')
OUT = os.path.join(ROOT, 'src', 'render', 'sprites')
MODEL = 'gemini-3-pro-image'

STYLE = (
    'Render ONE final top-down game sprite for an original 2D space game, based on the reference design. '
    'Style: polished chrome and brushed-metal surfaces with crisp specular highlights and realistic metallic '
    'reflections, sharp clean edges, high detail, like a high-end 3D render seen from directly above - NOT hand '
    'painted, no sketchy outlines, no cartoon ink lines. Keep the reference colour scheme as accents. '
    'Strict orthographic view looking straight down. The ship points EXACTLY to the RIGHT (nose at the right, '
    'stern at the left), centred, filling about 92% of the image width. Engines off: no exhaust flames, no '
    'glow plumes. Background: perfectly flat solid pure magenta #FF00FF everywhere, no gradient, no shadow, '
    'no stars. No text, no labels. '
)
BARE = (
    'Leave out ALL gun turrets, cannons, domes and engine nozzles: plain armoured deck plating where they were '
    '(the game draws those parts separately). '
)

# name: (concept sheet, which one, extra prompt, aspect ratio, size, output width px)
SPECS = {
    'fighter': ('heron', 'the MIDDLE ship of the three', 'A small single-seat interceptor: white chrome with amber accents, amber glass canopy.', '4:3', '1K', 360),
    'wing-0': ('kite', 'the LEFT ship of the three', 'A small wingman fighter: steel chrome with teal accents, teal glass canopy.', '4:3', '1K', 360),
    'wing-1': ('kite', 'the MIDDLE ship of the three', 'A small wingman fighter: steel chrome with teal accents, teal glass canopy.', '4:3', '1K', 360),
    'raider': ('ashen-fighters', 'the FIRST (leftmost) craft only, the small compact jagged raider made of stacked angular armour plates with short spiky fins (NOT the blade-winged interceptor next to it)', 'A small, compact, chunky arrowhead raider, no long wings or blades. Dark gunmetal chrome with oxblood red panels, ash-scorched patches and red glowing vents.', '4:3', '1K', 340),
    'interceptor': ('ashen-fighters', 'the SECOND craft, the slim interceptor with blade wings (it faces up in the sheet: turn it to face right)', 'Dark gunmetal chrome with oxblood red panels and red glowing vents.', '4:3', '1K', 340),
    'bomber': ('ashen-fighters', 'the THIRD craft, the heavy bomber with the missile belly (it faces up in the sheet: turn it to face right)', 'Dark gunmetal chrome with oxblood red panels and red glowing vents.', '4:3', '1K', 400),
    'gunship': ('ashen-fighters', 'the FOURTH craft, the long lancer gunship with the spinal cannon (it faces up in the sheet: turn it to face right)', 'Dark gunmetal chrome with oxblood red panels and red glowing vents.', '16:9', '1K', 480),
    'destroyer': ('pyre-destroyer', 'the destroyer', BARE + 'A long armoured warship hull, about 3.8 times as long as it is wide, wedge prow at the right with hazard chevrons. Dark iron chrome and oxblood red armour plates, small red and amber running lights.', '21:9', '2K', 2048),
    'carrier': ('haven-carrier', 'the carrier, turned around so the bow points right', BARE + 'A long carrier hull exactly 3 times as long as it is wide. A dark flight-deck runway runs straight down the exact centre line the FULL length of the hull, about a quarter of the hull width, with edge lights and stern threshold stripes; the stern end of the runway is open. A bridge island tower sits off to the top side of the runway, nowhere on it. Pale silver chrome and white with teal trim.', '21:9', '2K', 2048),
    'freighter-0': ('ore-hauler', 'the TOP hauler', BARE + 'A stubby industrial ore hauler about 3 times as long as wide: worn chrome with rust-orange and yellow hazard paint, ore containers, cockpit pod at the bow.', '21:9', '1K', 640),
    'freighter-1': ('ore-hauler', 'the MIDDLE hauler (it faces left in the sheet: turn it to face right)', BARE + 'A stubby industrial ore hauler about 3 times as long as wide: worn chrome with rust-orange and yellow hazard paint, ore containers, cockpit pod at the bow.', '21:9', '1K', 640),
    'freighter-2': ('ore-hauler', 'the BOTTOM hauler (it faces left in the sheet: turn it to face right)', BARE + 'A stubby industrial ore hauler about 3 times as long as wide: worn chrome with rust-orange and yellow hazard paint, ore containers, cockpit pod at the bow.', '21:9', '1K', 640),
    'station': ('listening-post', 'the station', BARE + 'A circular space station filling the image height: two armoured rings, eight spokes, dark core, a few sensor dishes on the rim. Dark iron chrome with oxblood red panels and red glowing seams. No thrusters.', '1:1', '2K', 1400),
}


def gen(name: str) -> str:
    ref, which, extra, aspect, size, _ = SPECS[name]
    img = open(os.path.join(ROOT, 'shots', 'concepts', ref + '.jpg'), 'rb').read()
    body = {
        'contents': [{'parts': [
            {'inline_data': {'mime_type': 'image/jpeg', 'data': base64.b64encode(img).decode()}},
            {'text': STYLE + f'Reference design: {which} in the attached concept sheet. ' + extra},
        ]}],
        'generationConfig': {'responseModalities': ['IMAGE'], 'imageConfig': {'aspectRatio': aspect, 'imageSize': size}},
    }
    req = urllib.request.Request(
        f'https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent', data=json.dumps(body).encode(),
        headers={'x-goog-api-key': os.environ['GEMINI_API_KEY'], 'Content-Type': 'application/json'})
    try:
        d = json.load(urllib.request.urlopen(req, timeout=300))
        for part in d['candidates'][0]['content']['parts']:
            if 'inlineData' in part:
                os.makedirs(RAW, exist_ok=True)
                open(os.path.join(RAW, name + '.png'), 'wb').write(base64.b64decode(part['inlineData']['data']))
                return f'{name}: ok'
        return f'{name}: no image {json.dumps(d)[:300]}'
    except Exception as e:  # report and carry on with the others
        return f'{name}: error {e} {getattr(e, "read", lambda: b"")()[:300]!r}'


def process(name: str) -> str:
    from PIL import Image
    src = Image.open(os.path.join(RAW, name + '.png')).convert('RGB')
    w, h = src.size
    px = src.load()
    out = Image.new('RGBA', (w, h))
    op = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            # magenta-ness: red and blue both high above green
            m = min(r, b) - g
            a = 255 if m < 60 else 0 if m > 150 else int(255 * (150 - m) / 90)
            if a < 255 and a > 0:  # despill the fringe toward neutral
                k = min(r, b) - g
                r, b = r - k * (255 - a) // 255, b - k * (255 - a) // 255
            op[x, y] = (r, g, b, a)
    box = out.getbbox()
    out = out.crop(box)
    ow = SPECS[name][5]
    out = out.resize((ow, max(1, round(out.height * ow / out.width))), Image.LANCZOS)
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name + '.webp')
    out.save(path, 'WEBP', quality=82, method=6)
    return f'{name}: {out.width}x{out.height} {os.path.getsize(path) // 1024} KB'


if __name__ == '__main__':
    cmd, names = sys.argv[1], sys.argv[2:] or list(SPECS)
    if cmd == 'gen':
        with cf.ThreadPoolExecutor(5) as ex:
            for r in ex.map(gen, names): print(r, flush=True)
    else:
        for n in names: print(process(n), flush=True)
