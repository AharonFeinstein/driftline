# Ship sprites: generated with Gemini from the concept sheets, keyed and packed for the game.
#
#   python scripts/sprites.py gen [name ...]   # Gemini -> shots/sprites-raw/<name>.png (needs GEMINI_API_KEY)
#   python scripts/sprites.py gen scenery      # every intro gate / driftstone design (SCENERY), to pick from
#   python scripts/sprites.py process [name ...]  # raw -> src/render/sprites/<name>.webp (alpha, cropped)
#   (part-* sprites are the capital subsystems; they use the hull renders as style reference)
#
# Needs Pillow (any venv: `python -m venv v && v/bin/pip install pillow`). Concept sheets are in
# shots/concepts/ (made with the same API, see docs/HISTORY.md). Every sprite faces +x (nose right),
# top-down, on flat magenta that `process` keys out. Capitals come without turrets, beam, dome or engines:
# the game draws those parts on top (render/parts.ts) where the sim has them.
import base64, getpass, json, os, sys, urllib.request, concurrent.futures as cf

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
    # new Compact ships (Breakwater): no concept sheet; `raw:<name>` uses an existing render as the style reference
    'transport': ('raw:carrier', 'same navy', BARE + 'Photoreal 3D render like the reference, NOT a drawing: no outlines, no sketch lines. Draw a DIFFERENT, NEW ship: a sleek modern cargo transport about 3.4 times as long as it is wide. A pointed armoured bow with a small glass cockpit, a long spine carrying six rectangular cargo containers in two neat rows, a slimmer tapered stern with an open flat engine deck. Pale silver-white chrome with teal trim stripes and small amber running lights.', '21:9', '1K', 720),
    'bastion': ('raw:carrier', 'same navy', BARE + 'Draw a DIFFERENT, NEW ship: a large modern battle carrier, newer and more advanced than the reference, about 2.9 times as long as it is wide. A long armoured wedge hull with a sharp prow, crisp angular layered armour plates, a raised command block on the centre line amidships, two long recessed launch-bay slots along the flanks, flat empty armoured pads where turrets will mount. Clean white and silver chrome with glowing teal seams and thin gold trim, small white running lights.', '21:9', '2K', 2048),
    'station': ('listening-post', 'the station', BARE + 'A circular space station filling the image height: two armoured rings, eight spokes, dark core, a few sensor dishes on the rim. Dark iron chrome with oxblood red panels and red glowing seams. No thrusters.', '1:1', '2K', 1400),
}

# Capital subsystems (render/parts.ts draws them over the hull, rotates turrets/beam/dish to aim, and adds
# damage, glow and wreck on top). Style reference: the hull they sit on (shots/sprites-raw/<ref>.png).
# `process` centres each on its pivot: the round base, found as the tallest stretch of the image.
PART = (
    'Render ONE single game sprite of a ship-mounted part, matching the style and colours of the attached '
    'ship: polished chrome and brushed metal, crisp specular highlights, high detail, like a 3D render seen '
    'from directly above - NOT hand painted, no ink outlines. Strict orthographic top-down view, centred, '
    'filling about 90% of the image. Background: perfectly flat solid pure magenta #FF00FF, no shadow, no '
    'glow on the background. No text. '
)
PARTS = {
    'part-turret-enemy': ('destroyer', 'A heavy gun turret: a round armoured octagonal base ring with bolts, a sloped armoured housing on it, and twin long gun barrels pointing EXACTLY to the RIGHT. Dark gunmetal chrome with oxblood red panels and a thin glowing orange trim line. The base is the widest part; the barrels are thin.', '16:9', 256),
    'part-turret-friend': ('carrier', 'A gun turret: a round armoured octagonal base ring with bolts, a sloped armoured housing on it, and twin long gun barrels pointing EXACTLY to the RIGHT. Silver chrome with teal panels and a thin teal trim line. The base is the widest part; the barrels are thin.', '16:9', 256),
    'part-beam': ('destroyer', 'A beam cannon emitter turret: a round armoured octagonal base ring, a long heavy emitter housing with coil bands, ending in ONE thick barrel with a lens at the tip pointing EXACTLY to the RIGHT. Dark gunmetal chrome with oxblood red panels, faint red glow in the coil bands. The base is the widest part.', '16:9', 300),
    'part-shieldgen': ('destroyer', 'A shield generator: a round glass dome with a glowing pale-blue hexagonal energy lattice inside, set in a round armoured chrome ring with bolts. Perfectly circular.', '1:1', 256),
    'part-mast': ('station', 'A sensor mast: a round armoured base ring with a rotating radar dish on top whose curved bowl and feed arm face EXACTLY to the RIGHT, a small red beacon light in the middle. Dark gunmetal chrome with oxblood red accents. Circular footprint.', '1:1', 256),
    'part-flak': ('bastion', 'A flak battery turret: a round armoured octagonal base ring with bolts, a squat wide armoured housing on it with FOUR short thick parallel gun barrels side by side pointing EXACTLY to the RIGHT. Silver-white chrome with teal panels and a thin gold trim line. The base is the widest part.', '16:9', 240),
    'part-beam-friend': ('bastion', 'A beam cannon emitter turret: a round armoured octagonal base ring, a long heavy emitter housing with coil bands, ending in ONE thick barrel with a lens at the tip pointing EXACTLY to the RIGHT. Silver-white chrome with teal panels, the coil bands glowing bright cyan. The base is the widest part.', '16:9', 300),
    'part-engines': ('destroyer', 'A bank of three large rocket engine nozzles side by side in a vertical row, their bell mouths opening EXACTLY to the LEFT, mounted in one armoured rectangular housing taller than it is wide. Dark gunmetal chrome with oxblood red panels, the nozzle throats dark (engines off).', '3:4', 256),
}

# Edits of an existing render (shots/sprites-raw/<ref>.png): same ship, one change. Output replaces <name>.
EDITS = {
    'fighter': ('fighter-v1', 'Edit the attached game sprite. Keep the ship EXACTLY the same: same shape, size, position, '
                'colours, chrome style, nose pointing right, same flat magenta background. Only add two slim, clearly visible '
                'gun cannons, one on each side at the wing roots next to the fuselage, pointing forward to the right. '
                'They are SHORT: they stick out only a little beyond the wing root leading edge, and their muzzles end '
                'well BEHIND the canopy, far back from the nose. Dark gunmetal with a small amber ring at each muzzle.'),
}

# Battle-damaged hulls: an edit of the intact render. `process` gives them the intact silhouette and crop,
# so the game can show damage through holes and scorch marks exactly in place (render/scene.ts drawDamage).
DAMAGED = ['destroyer', 'carrier', 'freighter-0', 'freighter-1', 'freighter-2', 'station', 'transport', 'bastion']
DMG = ('Edit the attached game sprite: show the SAME ship heavily battle-damaged. Keep the silhouette, size, '
       'position and orientation EXACTLY identical, every outer edge in the same place, and keep the flat magenta '
       'background. Inside the hull outline only: blasted and missing armour plates, torn holes showing dark '
       'interior decks and twisted girders, black soot and scorch burns, a few holes with molten glowing orange '
       'edges, scratched bare metal. Spread the damage over the whole hull. Same polished chrome render style, '
       'not hand painted.')

# Asteroids (no reference image). Round-ish so the sim's collision circle matches; scene.ts drawRocks picks
# one per rock by seed and rotates it, so the lighting is soft and the shape fills the square frame.
ROCK = ('Render ONE single small asteroid as a game sprite for an original 2D space game, seen from directly above, '
        'centred, filling most of a SQUARE frame, on a perfectly flat solid pure magenta (#FF00FF) background with no '
        'shadow, no glow and no other objects. It must look like a real ASTEROID, NOT a moon or planet: an irregular, '
        'lumpy, NON-spherical chunk of rock with an uneven broken outline, fractured faces, sharp ridges and chipped '
        'edges, NO big round craters. Photoreal high-detail 3D render, harsh light from the upper left with deep '
        'shadows in the hollows, NOT hand painted, no outlines. ')
ROCKS = {
    'rock-0': 'Dark charcoal basalt, an elongated potato shape about twice as long as wide, rough gritty surface.',
    'rock-1': 'Rusty brown iron-nickel rock, an angular wedge with big flat fractured facets and a chipped corner.',
    'rock-2': 'Pale grey stone, a lumpy peanut shape made of two fused lobes, pitted and gritty.',
    'rock-3': 'Dark grey rock, a jagged irregular chunk with a few thin cracks glowing faint icy blue mineral veins.',
    'rock-4': 'Blocky dark slate-grey shard with layered strata and sharp broken faces, irregular outline.',
    'rock-5': 'Brown-grey rubble-pile asteroid of clumped boulders and gravel, irregular lumpy outline.',
}

# Thessaly, a blue ice giant (story.ts), seen from directly above. The planet is keyed off magenta like the
# rocks; its rings are drawn on pure black and added with 'lighter' in the game (black adds nothing).
PLANETS = {
    'planet-thessaly': ('Render ONE planet for an original 2D space game, seen from directly above, a perfect circle '
                        'centred and filling most of a SQUARE frame, on a perfectly flat solid pure magenta (#FF00FF) '
                        'background with no stars, no glow outside the disc and nothing else. Lit from the UPPER LEFT: the '
                        'lower right third of the disc falls into deep night shadow with a soft terminator. Cinematic, '
                        'photoreal, high detail, dramatic. No rings. A deep sapphire ice giant wracked by violent storms: '
                        'huge spiralling cyclones, sharp turbulent cloud bands in cobalt, ultramarine and pale cyan, and on '
                        'the dark night side bright electric-blue lightning flickering inside the clouds. A glowing aurora '
                        'ring around the pole.', 768),
    # the jump rift (sim/jump.ts): drawn additively (on black), stretched along the arriving ship's heading
    'fx-rift': ('Render a glowing hyperspace jump rift for an original 2D space game, as a visual effect on a perfectly flat '
                'PURE BLACK (#000000) background everywhere, including all edges and corners. Centred in a SQUARE frame: a '
                'long thin horizontal tear in space, a blazing white-hot core line across the middle two thirds of the frame, '
                'wrapped in swirling electric-blue and pale cyan energy filaments and wisps that fade out towards the ends, a '
                'soft blue glow around it, a few thin lens-flare streaks. No stars, no planet, no frame, nothing else.', 768),
    'rings-thessaly': ('Render a flat planetary ring system for an original 2D space game, seen from directly above (face on), '
                       'as perfect concentric circles centred in a SQUARE frame. The background everywhere, including the '
                       'corners and edges, is perfectly flat PURE BLACK (#000000): no border, no frame, no vignette. The '
                       'middle third of the frame is empty black (where the planet sits). Bold icy rings: wide bright bands '
                       'of silver and pale blue with crisp sharp dark gaps and many fine ringlets, the outermost ring '
                       'reaching nearly to the frame edge. Photoreal. Nothing else: no planet, no stars.', 1024),
}


# Intro scenery (render/cine.ts): the jump gate, and driftstone from a small shard to the giant cluster in the ring.
# Several designs of each to pick from: `gen` only writes them to shots/sprites-raw/.
SCENE = ('Render ONE single object as a game sprite for an original 2D space game: photoreal, high-end 3D render, physically '
         'based materials, crisp fine detail, strong light from the upper left with deep shadows, NOT hand painted, no '
         'outlines, no cartoon look. Centred, nothing cropped. The background, including every gap and opening, is perfectly '
         'flat solid pure magenta (#FF00FF): no shadow, no glow, no stars on it. No text. No purple or pink on the object. ')
MEGA = ('Rich, believable megastructure detail at enormous scale: layered armour plating, recessed machinery, pipes, trusses, '
        'gantries, rows of tiny lit windows and docking lights that show how huge it is. ')
# keeps the layout guide's outline (asked for freely, Gemini kept the guide and built rings round it)
GATE_SKIN = ('Edit the attached image. It shows two separate grey shapes on magenta: the two halves of a colossal space gate. Re-render '
             'both as photoreal machinery. Keep their outlines, size and position the SAME, and make their ragged inner edges clean. Add '
             'NOTHING outside the two shapes: no ring, no frame, no struts, no extra objects. Every magenta area stays magenta. ' + MEGA)
GATE_FREE = ('A colossal space gate made of exactly TWO separate matching machines and nothing else, like a pair of open pincers: one hangs '
             'at the top of the frame, a heavy curved crescent whose two horns sweep down to sharp tips; the other is its mirror image at the '
             'bottom, horns sweeping up. Between them is a very large completely EMPTY gap, so their tips do not touch: magenta shows right '
             'across the image from left to right through the middle. Seen in three-quarter view, so each crescent is thick and solid, with '
             'its outer side visible on the left. The whole gate is tall and narrow and fits inside the frame with a margin all round. NOT a '
             'ring, no portal, no energy, no beam. ' + MEGA)
STONE = ('Driftstone: a dark smoky blue-black mineral, translucent like obsidian and deep glacier ice, with razor-sharp natural '
         'crystal faces, internal fractures, and cold cyan light glowing from deep INSIDE the stone. The glow stays inside it. ')
SCENERY = {
    'gate-a': ('gate-layout', GATE_SKIN + 'Weathered gunmetal and pale silver armour, amber hazard lights, heavy industrial.', '1:1', '2K'),
    'gate-b': ('gate-layout', GATE_SKIN + 'Dark graphite with polished chrome edges, exposed copper induction coils along the inner curve, small cool white lights.', '1:1', '2K'),
    'gate-c': (None, GATE_FREE + 'Weathered gunmetal and pale silver armour, amber hazard lights, heavy industrial, emitter spikes along the inner curves.', '9:16', '2K'),
    'gate-d': (None, GATE_FREE + 'Dark graphite with polished chrome edges, exposed copper induction coils along the inner curves, small cool white lights.', '9:16', '2K'),
    # gate-c came out on dark red: the same picture on a background that can be keyed
    'gate-c-key': ('raw:gate-c', 'Edit the attached image. Keep the two machines EXACTLY the same: same shape, size, position, colours, lighting and detail. Only replace the whole dark background, including the openings inside the crescents and the gap between them, with perfectly flat solid pure magenta (#FF00FF). No glow, no shadow, no gradient on it, no red tint left on the machines.', '9:16', '2K'),
    'spire-a': (None, SCENE + STONE + 'A gigantic ancient crystal formation floating in space, seen from directly above: long uneven blades bursting out from a dense core, varied lengths, asymmetrical, smaller crystals crowding their roots, clearly natural yet unsettling.', '1:1', '2K'),
    'spire-b': (None, SCENE + STONE + 'A gigantic alien monolith floating in space, seen from above at a slight angle: one enormous fractured crystal shard, split by deep glowing cracks, with broken slabs hovering close around it.', '1:1', '2K'),
    'driftstone-a': (None, SCENE + STONE + 'An irregular, rough grey asteroid split open along one side, a thick vein of driftstone crystals growing out of the fissure. Most of it is plain rock. No round craters.', '1:1', '1K'),
    'driftstone-b': (None, SCENE + STONE + 'An irregular, rough dark asteroid with several dense clusters of short driftstone crystals half buried in its surface, like a cut geode. Most of it is plain rock. No round craters.', '1:1', '1K'),
    'shard': (None, SCENE + STONE + 'One small freshly broken chunk of driftstone, compact, a few sharp crystals on a rough broken base.', '1:1', '1K'),
}

# the designs in the game: sprite name -> (SCENERY design, output width px)
PICKS = {'gate': ('gate-c-key', 720), 'spire': ('spire-a', 1200), 'driftstone': ('driftstone-a', 512), 'shard': ('shard', 160)}


def gen(name: str) -> str:
    img = None
    if name in SCENERY:
        ref, prompt, aspect, size = SCENERY[name]
        if ref:
            raw = ref.startswith('raw:')
            path = os.path.join(RAW, ref[4:] + '.png') if raw else os.path.join(ROOT, 'shots', 'concepts', ref + '.png')
            img, mime, prompt = open(path, 'rb').read(), 'image/png', prompt if raw else SCENE + prompt
    elif name in PLANETS:
        prompt, aspect, size = PLANETS[name][0], '1:1', '2K'
    elif name in ROCKS:
        prompt, aspect, size = ROCK + ROCKS[name], '1:1', '1K'
    elif name.endswith('-dmg'):
        base = name[:-4]
        _, _, _, aspect, size, _ = SPECS[base]
        img, mime, prompt = open(os.path.join(RAW, base + '.png'), 'rb').read(), 'image/png', DMG
    elif name in EDITS:
        ref, prompt = EDITS[name]
        img, mime, aspect, size = open(os.path.join(RAW, ref + '.png'), 'rb').read(), 'image/png', '4:3', '1K'
    elif name in PARTS:
        ref, extra, aspect, _ = PARTS[name]
        img = open(os.path.join(RAW, ref + '.png'), 'rb').read()
        prompt, mime, size = PART + extra, 'image/png', '1K'
    else:
        ref, which, extra, aspect, size, _ = SPECS[name]
        if ref.startswith('raw:'):
            img, mime = open(os.path.join(RAW, ref[4:] + '.png'), 'rb').read(), 'image/png'
            prompt = STYLE.replace('based on the reference design', 'in the style of the attached ship') + 'The attached ship is a STYLE reference only (materials, render quality, colours, the same navy). ' + extra
        else:
            img = open(os.path.join(ROOT, 'shots', 'concepts', ref + '.jpg'), 'rb').read()
            prompt, mime = STYLE + f'Reference design: {which} in the attached concept sheet. ' + extra, 'image/jpeg'
    body = {
        'contents': [{'parts': ([{'inline_data': {'mime_type': mime, 'data': base64.b64encode(img).decode()}}] if img else [])
                      + [{'text': prompt}]}],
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


def key(src):
    """Magenta background -> alpha, with the fringe despilled."""
    from PIL import Image
    w, h = src.size
    px = src.load()
    out = Image.new('RGBA', (w, h))
    op = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            m = min(r, b) - g
            a = 255 if m < 60 else 0 if m > 150 else int(255 * (150 - m) / 90)
            if 0 < a < 255:
                r, b = r - m * (255 - a) // 255, b - m * (255 - a) // 255
            op[x, y] = (r, g, b, a)
    return out


RING_HOLE = 0.31  # rings: blank everything inside this fraction of the frame (the planet covers it)


def process(name: str) -> str:
    from PIL import Image
    if name in PICKS:
        design, ow = PICKS[name]
        out = key(Image.open(os.path.join(RAW, design + '.png')).convert('RGB'))
        out = out.crop(out.getchannel('A').point(lambda a: 255 if a > 40 else 0).getbbox())
        # magenta light the render picked up from its background: pull red and blue down to green (amber and cyan don't move)
        op = out.load()
        for y in range(out.height):
            for x in range(out.width):
                r, g, b, al = op[x, y]
                m = min(r, b) - g
                if m > 4: op[x, y] = (r - m + 4, g, b - m + 4, al)
        if name != 'gate':  # square, centred: these turn
            side = max(out.size)
            sq = Image.new('RGBA', (side, side))
            sq.paste(out, ((side - out.width) // 2, (side - out.height) // 2))
            out = sq
        out = out.resize((ow, max(1, round(out.height * ow / out.width))), Image.LANCZOS)
        path = os.path.join(OUT, name + '.webp')
        out.save(path, 'WEBP', quality=84, method=6)
        return f'{name}: {design} {out.width}x{out.height} {os.path.getsize(path) // 1024} KB'
    if name.startswith('fx-'):
        # effects stay on black (drawn additively); just size them
        src = Image.open(os.path.join(RAW, name + '.png')).convert('RGB')
        ow = PLANETS[name][1]
        m = round(min(src.size) * 0.03)  # Gemini framed it with a thin grey border: cut it off (it would add up)
        src = src.crop((m, m, src.width - m, src.height - m))
        out = src.resize((ow, round(src.height * ow / src.width)), Image.LANCZOS)
        path = os.path.join(OUT, name + '.webp')
        out.save(path, 'WEBP', quality=80, method=6)
        return f'{name}: {out.width}x{out.height} {os.path.getsize(path) // 1024} KB'
    if name.startswith('rings-'):
        # rings stay on black (drawn additively); blank the middle, soft edge
        from PIL import ImageDraw, ImageFilter
        src = Image.open(os.path.join(RAW, name + '.png')).convert('RGB')
        S = min(src.size)
        hole = Image.new('L', src.size, 255)
        d = ImageDraw.Draw(hole)
        c, rr = S / 2, S * RING_HOLE
        d.ellipse((c - rr, c - rr, c + rr, c + rr), fill=0)
        hole = hole.filter(ImageFilter.GaussianBlur(S * 0.004))
        out = Image.composite(src, Image.new('RGB', src.size, (0, 0, 0)), hole)
        ow = PLANETS[name][1]
        out = out.resize((ow, ow), Image.LANCZOS)
        path = os.path.join(OUT, name + '.webp')
        out.save(path, 'WEBP', quality=80, method=6)
        return f'{name}: {ow}x{ow} {os.path.getsize(path) // 1024} KB'
    if name.endswith('-dmg'):
        base = name[:-4]
        intact = key(Image.open(os.path.join(RAW, base + '.png')).convert('RGB'))
        dmg = Image.open(os.path.join(RAW, name + '.png')).convert('RGB').resize(intact.size, Image.LANCZOS)
        # magenta Gemini left inside the hull (see-through holes) becomes dark interior
        dk = key(dmg)
        dark = Image.new('RGBA', dmg.size, (9, 7, 9, 255))
        dmg = Image.alpha_composite(dark, dk)
        dmg.putalpha(intact.getchannel('A'))  # the intact silhouette, so it lines up exactly
        out = dmg.crop(intact.getbbox())
        ow = SPECS[base][5]
        out = out.resize((ow, max(1, round(out.height * ow / out.width))), Image.LANCZOS)
        path = os.path.join(OUT, name + '.webp')
        out.save(path, 'WEBP', quality=80, method=6)
        return f'{name}: {out.width}x{out.height} {os.path.getsize(path) // 1024} KB'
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
    if name in ROCKS or name in PLANETS:
        # rocks/planets: flood-fill the background from the corners (Gemini's magenta drifts darker, and rusty rock is
        # close to it), so only the outside is keyed and the rock's own colours are never touched
        from PIL import ImageFilter
        cs = [px[0, 0], px[w - 1, 0], px[0, h - 1], px[w - 1, h - 1]]
        bg = tuple(sorted(c[i] for c in cs)[1] for i in range(3))
        near = lambda c: sum((c[i] - bg[i]) ** 2 for i in range(3)) < 95 ** 2
        mask = Image.new('L', (w, h), 255)
        mp = mask.load()
        todo = [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]
        while todo:
            x, y = todo.pop()
            if mp[x, y] == 0 or not near(px[x, y]): continue
            mp[x, y] = 0
            if x > 0: todo.append((x - 1, y))
            if x < w - 1: todo.append((x + 1, y))
            if y > 0: todo.append((x, y - 1))
            if y < h - 1: todo.append((x, y + 1))
        mask = mask.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.2))
        out = src.convert('RGBA')
        out.putalpha(mask)
        op, ap = out.load(), mask.load()
        for y in range(h):  # despill the soft edge only
            for x in range(w):
                if 0 < ap[x, y] < 255:
                    r, g, b, a = op[x, y]
                    op[x, y] = (min(r, g + 30), g, min(b, g + 30), a)
    box = out.getbbox()
    out = out.crop(box)
    if name in PARTS and name != 'part-engines':
        # pivot = middle of the columns where the part is (nearly) as tall as it gets: the round base
        a = out.getchannel('A').load()
        hs = [sum(1 for y in range(out.height) if a[x, y] > 128) for x in range(out.width)]
        tall = [x for x, hh in enumerate(hs) if hh > 0.9 * max(hs)]
        cx = (tall[0] + tall[-1]) / 2
        half = max(cx, out.width - cx)
        padded = Image.new('RGBA', (round(half * 2), out.height))
        padded.paste(out, (round(half - cx), 0))
        out = padded
    if name in ROCKS or name in PLANETS:  # square, centred on the bounding box
        side = max(out.size)
        sq = Image.new('RGBA', (side, side))
        sq.paste(out, ((side - out.width) // 2, (side - out.height) // 2))
        out = sq
    ow = PLANETS[name][1] if name in PLANETS else 256 if name in ROCKS else PARTS[name][3] if name in PARTS else SPECS[name][5]
    out = out.resize((ow, max(1, round(out.height * ow / out.width))), Image.LANCZOS)
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name + '.webp')
    out.save(path, 'WEBP', quality=82, method=6)
    return f'{name}: {out.width}x{out.height} {os.path.getsize(path) // 1024} KB'


if __name__ == '__main__':
    cmd, names = sys.argv[1], sys.argv[2:] or list(SPECS) + list(PARTS) + [n + '-dmg' for n in DAMAGED] + list(ROCKS) + list(PLANETS)
    if names == ['scenery']: names = list(SCENERY)
    if cmd == 'gen':
        # not in the environment: ask, without showing or saving it
        if not os.environ.get('GEMINI_API_KEY'): os.environ['GEMINI_API_KEY'] = getpass.getpass('Gemini API key (hidden, not saved): ').strip()
        with cf.ThreadPoolExecutor(5) as ex:
            for r in ex.map(gen, names): print(r, flush=True)
    else:
        for n in names: print(process(n), flush=True)
