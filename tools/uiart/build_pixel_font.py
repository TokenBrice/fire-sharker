#!/usr/bin/env python3
"""Fire Sharker v0.8 (tasks h1 + a6) — builds the bundled HUD pixel fonts from the game's own glyphs.

Outputs (committed, no network fonts):
  assets/ui/fonts/SharkerPixel-Regular.woff2   5x7 (1 px stems, 6 px advance, 100 u/px -> 10k px sizes)
  assets/ui/fonts/SharkerPixel-Heavy.woff2     5x7 bold (2 px stems, 7 px advance, 100 u/px -> 10k px sizes)
  assets/ui/fonts/SharkerPixel-Compact.woff2   4x5 proportional arcade HUD micro-font (125 u/px -> 8k px sizes)

Metrics:
  Regular / Heavy: 1 glyph px = 100 font units (UPM 1000) -> font-size 10 * var(--px) = exact var(--px) px/dot.
  Compact:         1 glyph px = 125 font units (UPM 1000) -> font-size  8 * var(--px) = exact var(--px) px/dot
                   (16px @ 720p, 24px @ 1080p, 32px @ 1440p — always >= 11px and locked to the pixel grid!).

Requires fontTools + brotli:  python3 tools/uiart/build_pixel_font.py
"""
import re
import sys
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'src/render/pixelFont.ts'
OUT = ROOT / 'assets/ui/fonts'

# Extra 5x7 glyphs for Regular & Heavy (covers every symbol appearing in UI / content strings).
EXTRA_5X7 = {
    ',': '.....|.....|.....|.....|.##..|..#..|.#...',
    ';': '.....|.##..|.##..|.....|.##..|..#..|.#...',
    '(': '...#.|..#..|.#...|.#...|.#...|..#..|...#.',
    ')': '.#...|..#..|...#.|...#.|...#.|..#..|.#...',
    '[': '.###.|.#...|.#...|.#...|.#...|.#...|.###.',
    ']': '.###.|...#.|...#.|...#.|...#.|...#.|.###.',
    '{': '..##.|.#...|.#...|#....|.#...|.#...|..##.',
    '}': '.##..|...#.|...#.|....#|...#.|...#.|.##..',
    '|': '..#..|..#..|..#..|..#..|..#..|..#..|..#..',
    '\\': '#....|.#...|.#...|..#..|...#.|...#.|....#',
    '^': '..#..|.#.#.|#...#|.....|.....|.....|.....',
    '~': '.....|.....|.#.#.|#.#.#|.....|.....|.....',
    '?': '.###.|#...#|....#|...#.|..#..|.....|..#..',
    '#': '.#.#.|.#.#.|#####|.#.#.|#####|.#.#.|.#.#.',
    '<': '...#.|..#..|.#...|#....|.#...|..#..|...#.',
    '>': '.#...|..#..|...#.|....#|...#.|..#..|.#...',
    '=': '.....|.....|#####|.....|#####|.....|.....',
    '_': '.....|.....|.....|.....|.....|.....|#####',
    '*': '.....|#.#.#|.###.|#####|.###.|#.#.#|.....',
    '$': '..#..|.####|#.#..|.###.|..#.#|####.|..#..',
    '@': '.###.|#...#|#.###|#.#.#|#.###|#....|.###.',
    '·': '.....|.....|.....|..#..|.....|.....|.....',
    '•': '.....|.....|.##..|.##..|.....|.....|.....',
    '×': '.....|#...#|.#.#.|..#..|.#.#.|#...#|.....',
    '—': '.....|.....|.....|#####|.....|.....|.....',
    '–': '.....|.....|.....|.###.|.....|.....|.....',
    '−': '.....|.....|.....|#####|.....|.....|.....',
    '°': '.###.|.#.#.|.###.|.....|.....|.....|.....',
    '±': '..#..|#####|..#..|.....|#####|.....|.....',
    '≤': '...#.|..#..|.#...|..#..|...#.|#####|.....',
    '≥': '.#...|..#..|...#.|..#..|.#...|#####|.....',
    '…': '.....|.....|.....|.....|.....|.....|#.#.#',
    '★': '..#..|..#..|#####|.###.|.#.#.|#...#|.....',
    '▶': '#....|##...|###..|####.|###..|##...|#....',
    '◄': '....#|...##|..###|.####|..###|...##|....#',
    '►': '#....|##...|###..|####.|###..|##...|#....',
    '▲': '.....|..#..|.###.|#####|.....|.....|.....',
    '▼': '.....|.....|#####|.###.|..#..|.....|.....',
    '→': '.....|..#..|...#.|#####|...#.|..#..|.....',
    '←': '.....|..#..|.#...|#####|.#...|..#..|.....',
    '↑': '..#..|.###.|#.#.#|..#..|..#..|..#..|..#..',
    '↓': '..#..|..#..|..#..|..#..|#.#.#|.###.|..#..',
    '⚠': '..#..|..#..|.#.#.|.#.#.|#...#|#####|.....',
    '\u2018': '..#..|.#...|.....|.....|.....|.....|.....',
    '\u2019': '..#..|..#..|.#...|.....|.....|.....|.....',
    '\u201c': '.#.#.|#.#..|.....|.....|.....|.....|.....',
    '\u201d': '.#.#.|.#.#.|.....|.....|.....|.....|.....',
    '─': '.....|.....|.....|#####|.....|.....|.....',
}

# Crisp 3x5 / 4x5 proportional arcade micro-pixel font (5 art px cap height; exact 125 u/px).
# Compact 3-px standard letterforms (4 art px advance) ensure dense Flight Deck, HUD, Refit & Pause
# labels fit completely with zero truncation while staying locked 1:1 to the viewport --px grid.
COMPACT_4X5 = {
    'A': '.#.|#.#|###|#.#|#.#',
    'B': '##.|#.#|##.|#.#|##.',
    'C': '.##|#..|#..|#..|.##',
    'D': '##.|#.#|#.#|#.#|##.',
    'E': '###|#..|##.|#..|###',
    'F': '###|#..|##.|#..|#..',
    'G': '.###|#...|#.##|#..#|.###',
    'H': '#.#|#.#|###|#.#|#.#',
    'I': '###|.#.|.#.|.#.|###',
    'J': '..#|..#|..#|#.#|.#.',
    'K': '#.#|#.#|##.|#.#|#.#',
    'L': '#..|#..|#..|#..|###',
    'M': '#...#|##.##|#.#.#|#...#|#...#',
    'N': '#..#|##.#|#.##|#..#|#..#',
    'O': '.#.|#.#|#.#|#.#|.#.',
    'P': '###|#.#|###|#..|#..',
    'Q': '.##.|#..#|#..#|#.##|.##.#',
    'R': '###.|#..#|###.|#.#.|#..#',
    'S': '.##|#..|.#.|..#|##.',
    'T': '###|.#.|.#.|.#.|.#.',
    'U': '#.#|#.#|#.#|#.#|###',
    'V': '#.#|#.#|#.#|#.#|.#.',
    'W': '#...#|#...#|#.#.#|##.##|#...#',
    'X': '#.#|#.#|.#.|#.#|#.#',
    'Y': '#.#|#.#|.#.|.#.|.#.',
    'Z': '###|..#|.#.|#..|###',
    '0': '###|#.#|#.#|#.#|###',
    '1': '.#.|##.|.#.|.#.|###',
    '2': '###|..#|###|#..|###',
    '3': '###|..#|.##|..#|###',
    '4': '#.#|#.#|###|..#|..#',
    '5': '###|#..|###|..#|###',
    '6': '###|#..|###|#.#|###',
    '7': '###|..#|..#|.#.|.#.',
    '8': '###|#.#|###|#.#|###',
    '9': '###|#.#|###|..#|###',
    '!': '#|#|#|.|#',
    '"': '#.#|#.#|...|...|...',
    '#': '.#.#.|#####|.#.#.|#####|.#.#.',
    '$': '.##|#..|.#.|..#|##.',
    '%': '#.#|..#|.#.|#..|#.#',
    '&': '.#..|#.#.|.##.|#..#|.##.#',
    "'": '#|#|.|.|.',
    '(': '.#|#.|#.|#.|.#',
    ')': '#.|.#|.#|.#|#.',
    '*': '.#.|###|.#.|...|...',
    '+': '...|.#.|###|.#.|...',
    ',': '..|..|..|.#|#.',
    '-': '...|...|###|...|...',
    '.': '.|.|.|.|#',
    '/': '..#|..#|.#.|#..|#..',
    ':': '.|#|.|#|.',
    ';': '..|.#|..|.#|#.',
    '<': '..#|.#.|#..|.#.|..#',
    '=': '...|###|...|###|...',
    '>': '#..|.#.|..#|.#.|#..',
    '?': '###|..#|.#.|...|.#.',
    '@': '.##.|#.##|#.##|#...|.##.',
    '[': '##|#.|#.|#.|##',
    '\\': '#..|#..|.#.|..#|..#',
    ']': '##|.#|.#|.#|##',
    '^': '.#.|#.#|...|...|...',
    '_': '...|...|...|...|###',
    '{': '.##|.#.|#..|.#.|.##',
    '|': '#|#|#|#|#',
    '}': '##.|.#.|..#|.#.|##.',
    '~': '....|.#.#|#.#.|....|....',
    '·': '.|.|#|.|.',
    '•': '..|##|##|..|..',
    '×': '...|#.#|.#.|#.#|...',
    '—': '...|...|###|...|...',
    '–': '...|...|###|...|...',
    '−': '...|...|###|...|...',
    '°': '##|##|..|..|..',
    '±': '.#.|###|.#.|...|###',
    '≤': '..#|.#.|#..|.#.|###',
    '≥': '#..|.#.|..#|.#.|###',
    '…': '.....|.....|.....|.....|#.#.#',
    '★': '..#..|#####|.###.|.#.#.|#...#',
    '▶': '#..|##.|###|##.|#..',
    '◄': '..#|.##|###|.##|..#',
    '►': '#..|##.|###|##.|#..',
    '▲': '..#..|.#.#.|#####|.....|.....',
    '▼': '.....|.....|#####|.#.#.|..#..',
    '→': '..#.|...#|####|...#|..#.',
    '←': '.#..|#...|####|#...|.#..',
    '↑': '.#.|###|.#.|.#.|.#.',
    '↓': '.#.|.#.|.#.|###|.#.',
    '⚠': '..#..|.#.#.|.#.#.|#...#|#####',
    '\u2018': '.#|#.|..|..|..',
    '\u2019': '#.|.#|..|..|..',
    '\u201c': '#.#|#.#|...|...|...',
    '\u201d': '#.#|#.#|...|...|...',
    '─': '...|...|###|...|...',
}


def load_glyphs_5x7():
    text = SRC.read_text()
    body = text[text.index('const GLYPHS'):text.index('};', text.index('const GLYPHS'))]
    glyphs = {}
    for m in re.finditer(r"^\s*(?:'(.)'|\"(.)\"|([A-Za-z]))\s*:\s*'([.#|]+)'", body, re.M):
        ch = m.group(1) or m.group(2) or m.group(3)
        glyphs[ch] = m.group(4)
    glyphs.update(EXTRA_5X7)
    return glyphs


def grid(rows, heavy):
    cells = set()
    lines = rows.split('|')
    for y, row in enumerate(lines):
        for x, c in enumerate(row):
            if c == '#':
                cells.add((x, y))
                if heavy:
                    cells.add((x + 1, y))
    return cells


def trace(cells, height_px):
    """Boundary of a pixel set as clockwise (TrueType outer) contours in grid units, y up."""
    edges = {}
    def add(a, b):
        if (b, a) in edges:
            del edges[(b, a)]
        else:
            edges[(a, b)] = True
    for (x, gy) in cells:
        y = height_px - 1 - gy  # font y up; baseline at bottom of the cell
        p0, p1, p2, p3 = (x, y), (x, y + 1), (x + 1, y + 1), (x + 1, y)
        add(p0, p1); add(p1, p2); add(p2, p3); add(p3, p0)
    out = {}
    for (a, b) in edges:
        out.setdefault(a, []).append(b)
    contours = []
    while out:
        start = next(iter(out))
        contour = [start]
        prev = None
        cur = start
        while True:
            nexts = out[cur]
            if len(nexts) > 1 and prev is not None:
                dx, dy = cur[0] - prev[0], cur[1] - prev[1]
                right = (cur[0] + dy, cur[1] - dx)
                nxt = right if right in nexts else nexts[0]
            else:
                nxt = nexts[0]
            nexts.remove(nxt)
            if not nexts:
                del out[cur]
            prev, cur = cur, nxt
            if cur == start:
                break
            contour.append(cur)
        simple = []
        n = len(contour)
        for i in range(n):
            a, b, c = contour[i - 1], contour[i], contour[(i + 1) % n]
            if (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) != 0:
                simple.append(b)
        contours.append(simple)
    return contours


def build_font(*, family, style, weight_class, filename, glyphs, px_units, height_px, ascent_px, descent_px,
               heavy=False, proportional=False, default_w_px=5):
    order = ['.notdef', 'space']
    cmap = {32: 'space'}
    shapes = {}
    advances = {'space': (2 if proportional else (default_w_px + 1 + (1 if heavy else 0))) * px_units}
    advances['.notdef'] = (default_w_px + 1) * px_units

    for ch, rows in sorted(glyphs.items()):
        if ch == ' ':
            continue
        name = f'uni{ord(ch):04X}'
        order.append(name)
        cmap[ord(ch)] = name
        cells = grid(rows, heavy)
        shapes[name] = trace(cells, height_px)
        if proportional:
            row_w = max(len(r) for r in rows.split('|'))
            advances[name] = (row_w + 1) * px_units
        else:
            advances[name] = (default_w_px + 1 + (1 if heavy else 0)) * px_units

    # Lowercase maps to capitals so mixed-case copy stays crisp arcade uppercase.
    for c in range(ord('a'), ord('z') + 1):
        if chr(c) not in glyphs and f'uni{c - 32:04X}' in shapes:
            cmap[c] = f'uni{c - 32:04X}'
    cmap[0xA0] = 'space'

    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    pen_glyphs = {}
    for name in order:
        pen = TTGlyphPen(None)
        if name == '.notdef':
            x1, y1 = default_w_px * px_units, height_px * px_units
            pen.moveTo((0, 0)); pen.lineTo((0, y1)); pen.lineTo((x1, y1)); pen.lineTo((x1, 0)); pen.closePath()
            pen.moveTo((px_units, px_units)); pen.lineTo((x1 - px_units, px_units)); pen.lineTo((x1 - px_units, y1 - px_units)); pen.lineTo((px_units, y1 - px_units)); pen.closePath()
        for contour in shapes.get(name, []):
            pts = [(x * px_units, y * px_units) for (x, y) in contour]
            pen.moveTo(pts[0])
            for p in pts[1:]:
                pen.lineTo(p)
            pen.closePath()
        pen_glyphs[name] = pen.glyph()
    fb.setupGlyf(pen_glyphs)
    metrics = {}
    glyf = fb.font['glyf']
    for name in order:
        g = glyf[name]
        g.recalcBounds(glyf)
        metrics[name] = (advances[name], getattr(g, 'xMin', 0))
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=ascent_px * px_units, descent=-descent_px * px_units)
    fb.setupNameTable({
        'familyName': family,
        'styleName': style,
        'uniqueFontIdentifier': f'FireSharker:{family}-{style}:2026',
        'fullName': f'{family} {style}',
        'psName': f'{family.replace(" ", "")}-{style}',
        'version': 'Version 2.000',
        'copyright': 'Fire Sharker project, pixel glyphs from src/render/pixelFont.ts',
        'licenseDescription': 'Original Fire Sharker project font; same licence as the game source (see assets/ui/fonts/README.md)',
    })
    fb.setupOS2(
        sTypoAscender=ascent_px * px_units,
        sTypoDescender=-descent_px * px_units,
        sTypoLineGap=0,
        usWinAscent=ascent_px * px_units,
        usWinDescent=descent_px * px_units,
        sxHeight=height_px * px_units,
        sCapHeight=height_px * px_units,
        usWeightClass=weight_class,
        achVendID='FSHK',
    )
    fb.setupPost(isFixedPitch=0 if proportional else 1)
    fb.setupMaxp()
    fb.setupHead(unitsPerEm=1000, fontRevision=2.0)
    OUT.mkdir(parents=True, exist_ok=True)
    fb.font.flavor = 'woff2'
    path = OUT / filename
    fb.save(str(path))
    print(path.relative_to(ROOT), path.stat().st_size, 'bytes,', len(order), 'glyphs')


if __name__ == '__main__':
    glyphs57 = load_glyphs_5x7()
    build_font(
        family='Sharker Pixel',
        style='Regular',
        weight_class=400,
        filename='SharkerPixel-Regular.woff2',
        glyphs=glyphs57,
        px_units=100,
        height_px=7,
        ascent_px=8,
        descent_px=2,
        heavy=False,
        proportional=False,
        default_w_px=5,
    )
    build_font(
        family='Sharker Pixel',
        style='Heavy',
        weight_class=800,
        filename='SharkerPixel-Heavy.woff2',
        glyphs=glyphs57,
        px_units=100,
        height_px=7,
        ascent_px=8,
        descent_px=2,
        heavy=True,
        proportional=False,
        default_w_px=5,
    )
    build_font(
        family='Sharker Pixel Compact',
        style='Regular',
        weight_class=400,
        filename='SharkerPixel-Compact.woff2',
        glyphs=COMPACT_4X5,
        px_units=125,
        height_px=5,
        ascent_px=6,
        descent_px=2,
        heavy=False,
        proportional=True,
        default_w_px=4,
    )
    sys.exit(0)
