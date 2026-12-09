#!/usr/bin/env python3
"""Fire Sharker v0.8 (task h1) — builds the bundled HUD pixel fonts from the game's own 5x7 glyphs.

Source of truth for A-Z / 0-9 / punctuation is `src/render/pixelFont.ts` (the in-playfield callout font),
so the DOM HUD and the canvas callouts share one letterform. A few extra glyphs the HUD needs
(brackets, middle dot, multiply sign, arrows) are drawn here in the same 5x7 grid.

Outputs (committed, no network fonts):
  assets/ui/fonts/SharkerPixel-Regular.woff2   1 px stems, 6 px advance
  assets/ui/fonts/SharkerPixel-Heavy.woff2     2 px stems, 7 px advance (stencil headings, big numerals)

Metrics: 1 glyph pixel = 100 font units, unitsPerEm 1000, so font-size 10k px renders k-px crisp pixels
(20px -> 2 px pixels, 30px -> 3 px). Requires fontTools + brotli:  python3 tools/uiart/build_pixel_font.py
"""
import re
import sys
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'src/render/pixelFont.ts'
OUT = ROOT / 'assets/ui/fonts'
PX = 100
W, H = 5, 7

EXTRA = {
    ',': '.....|.....|.....|.....|.##..|..#..|.#...',
    ';': '.....|.##..|.##..|.....|.##..|..#..|.#...',
    '(': '...#.|..#..|.#...|.#...|.#...|..#..|...#.',
    ')': '.#...|..#..|...#.|...#.|...#.|..#..|.#...',
    '[': '.###.|.#...|.#...|.#...|.#...|.#...|.###.',
    ']': '.###.|...#.|...#.|...#.|...#.|...#.|.###.',
    '?': '.###.|#...#|....#|...#.|..#..|.....|..#..',
    '#': '.#.#.|.#.#.|#####|.#.#.|#####|.#.#.|.#.#.',
    '<': '...#.|..#..|.#...|#....|.#...|..#..|...#.',
    '>': '.#...|..#..|...#.|....#|...#.|..#..|.#...',
    '=': '.....|.....|#####|.....|#####|.....|.....',
    '_': '.....|.....|.....|.....|.....|.....|#####',
    '*': '.....|#.#.#|.###.|#####|.###.|#.#.#|.....',
    '$': '..#..|.####|#.#..|.###.|..#.#|####.|..#..',
    '@': '.###.|#...#|#.###|#.#.#|#.###|#....|.###.',
    '·': '.....|.....|.....|..#..|.....|.....|.....',  # middle dot
    '×': '.....|#...#|.#.#.|..#..|.#.#.|#...#|.....',  # multiply
    '—': '.....|.....|.....|#####|.....|.....|.....',  # em dash
    '–': '.....|.....|.....|.###.|.....|.....|.....',  # en dash
    '−': '.....|.....|.....|#####|.....|.....|.....',  # minus
    '◄': '....#|...##|..###|.####|..###|...##|....#',  # left pointer
    '►': '#....|##...|###..|####.|###..|##...|#....',  # right pointer
    '▲': '.....|..#..|.###.|#####|.....|.....|.....',
    '▼': '.....|.....|#####|.###.|..#..|.....|.....',
    '→': '.....|..#..|...#.|#####|...#.|..#..|.....',
    '←': '.....|..#..|.#...|#####|.#...|..#..|.....',
    '↑': '..#..|.###.|#.#.#|..#..|..#..|..#..|..#..',
    '↓': '..#..|..#..|..#..|..#..|#.#.#|.###.|..#..',
}


def load_glyphs():
    text = SRC.read_text()
    body = text[text.index('const GLYPHS'):text.index('};', text.index('const GLYPHS'))]
    glyphs = {}
    for m in re.finditer(r"^\s*(?:'(.)'|\"(.)\"|([A-Za-z]))\s*:\s*'([.#|]+)'", body, re.M):
        ch = m.group(1) or m.group(2) or m.group(3)
        glyphs[ch] = m.group(4)
    glyphs.update(EXTRA)
    return glyphs


def grid(rows, heavy):
    cells = set()
    for y, row in enumerate(rows.split('|')):
        for x, c in enumerate(row):
            if c == '#':
                cells.add((x, y))
                if heavy:
                    cells.add((x + 1, y))
    return cells


def trace(cells):
    """Boundary of a pixel set as clockwise (TrueType outer) contours in grid units, y up."""
    edges = {}
    def add(a, b):
        if (b, a) in edges:
            del edges[(b, a)]
        else:
            edges[(a, b)] = True
    for (x, gy) in cells:
        y = H - 1 - gy  # font y up; baseline at bottom of the 7-row cell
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
                # Diagonal touch: keep the turn that hugs the current pixel (rightmost turn, clockwise outline).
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
        # drop collinear points
        simple = []
        n = len(contour)
        for i in range(n):
            a, b, c = contour[i - 1], contour[i], contour[(i + 1) % n]
            if (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) != 0:
                simple.append(b)
        contours.append(simple)
    return contours


def build(heavy):
    glyphs = load_glyphs()
    advance = (W + 1 + (1 if heavy else 0)) * PX
    order = ['.notdef', 'space']
    cmap = {32: 'space'}
    shapes = {}
    for ch, rows in sorted(glyphs.items()):
        if ch == ' ':
            continue
        name = f'uni{ord(ch):04X}'
        order.append(name)
        cmap[ord(ch)] = name
        shapes[name] = trace(grid(rows, heavy))
    # Lowercase letters reuse the capitals (the HUD is all caps; keeps stray lowercase legible).
    for c in range(ord('a'), ord('z') + 1):
        if chr(c) not in glyphs and f'uni{c - 32:04X}' in shapes:
            cmap[c] = f'uni{c - 32:04X}'
    cmap[0xA0] = 'space'

    family = 'Sharker Pixel'
    style = 'Heavy' if heavy else 'Regular'
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    pen_glyphs = {}
    for name in order:
        pen = TTGlyphPen(None)
        if name == '.notdef':
            for (x0, y0, x1, y1) in [(0, 0, W * PX, H * PX)]:
                pen.moveTo((x0, y0)); pen.lineTo((x0, y1)); pen.lineTo((x1, y1)); pen.lineTo((x1, y0)); pen.closePath()
                pen.moveTo((PX, PX)); pen.lineTo((x1 - PX, PX)); pen.lineTo((x1 - PX, y1 - PX)); pen.lineTo((PX, y1 - PX)); pen.closePath()
        for contour in shapes.get(name, []):
            pts = [(x * PX, y * PX) for (x, y) in contour]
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
        metrics[name] = (advance, getattr(g, 'xMin', 0))
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=800, descent=-200)
    fb.setupNameTable({
        'familyName': family,
        'styleName': style,
        'uniqueFontIdentifier': f'FireSharker:{family}-{style}:2026',
        'fullName': f'{family} {style}',
        'psName': f'SharkerPixel-{style}',
        'version': 'Version 1.000',
        'copyright': 'Fire Sharker project, 5x7 glyphs from src/render/pixelFont.ts',
        'licenseDescription': 'Original Fire Sharker project font; same licence as the game source (see assets/ui/fonts/README.md)',
    })
    fb.setupOS2(sTypoAscender=800, sTypoDescender=-200, sTypoLineGap=0, usWinAscent=800, usWinDescent=200,
                sxHeight=700, sCapHeight=700, usWeightClass=800 if heavy else 400, achVendID='FSHK')
    fb.setupPost(isFixedPitch=1)
    fb.setupMaxp()
    fb.setupHead(unitsPerEm=1000, fontRevision=1.0)
    OUT.mkdir(parents=True, exist_ok=True)
    fb.font.flavor = 'woff2'
    path = OUT / f'SharkerPixel-{style}.woff2'
    fb.save(str(path))
    print(path.relative_to(ROOT), path.stat().st_size, 'bytes,', len(order), 'glyphs')


if __name__ == '__main__':
    build(False)
    build(True)
    sys.exit(0)
