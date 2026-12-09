/**
 * Crisp 5×7 arcade pixel font for floating callouts (`+100`, `EXTEND!`, `BOSS WARNING`)
 * and the F3 coverage readout. Rasterized to straight-alpha RGBA on the CPU (zero
 * PixiJS / DOM), so callout pixels can be audited headlessly against the Palette Law.
 */

import { isV8ArtEnabled } from './v8art';

export const GLYPH_W = 5;
export const GLYPH_H = 7;
/** 1 px letter spacing + 1 px outline on every side. */
const ADVANCE = GLYPH_W + 1;
const PAD = 1;

/** Rows top → bottom, `#` = ink. Unknown characters render as blanks. */
const GLYPHS: Readonly<Record<string, string>> = {
  '0': '.###.|#...#|#..##|#.#.#|##..#|#...#|.###.',
  '1': '..#..|.##..|..#..|..#..|..#..|..#..|.###.',
  '2': '.###.|#...#|....#|...#.|..#..|.#...|#####',
  '3': '####.|....#|....#|.###.|....#|....#|####.',
  '4': '...#.|..##.|.#.#.|#..#.|#####|...#.|...#.',
  '5': '#####|#....|####.|....#|....#|#...#|.###.',
  '6': '..##.|.#...|#....|####.|#...#|#...#|.###.',
  '7': '#####|....#|...#.|..#..|.#...|.#...|.#...',
  '8': '.###.|#...#|#...#|.###.|#...#|#...#|.###.',
  '9': '.###.|#...#|#...#|.####|....#|...#.|.##..',
  A: '.###.|#...#|#...#|#####|#...#|#...#|#...#',
  B: '####.|#...#|#...#|####.|#...#|#...#|####.',
  C: '.###.|#...#|#....|#....|#....|#...#|.###.',
  D: '####.|#...#|#...#|#...#|#...#|#...#|####.',
  E: '#####|#....|#....|####.|#....|#....|#####',
  F: '#####|#....|#....|####.|#....|#....|#....',
  G: '.###.|#...#|#....|#.###|#...#|#...#|.####',
  H: '#...#|#...#|#...#|#####|#...#|#...#|#...#',
  I: '.###.|..#..|..#..|..#..|..#..|..#..|.###.',
  J: '..###|...#.|...#.|...#.|...#.|#..#.|.##..',
  K: '#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#',
  L: '#....|#....|#....|#....|#....|#....|#####',
  M: '#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#',
  N: '#...#|#...#|##..#|#.#.#|#..##|#...#|#...#',
  O: '.###.|#...#|#...#|#...#|#...#|#...#|.###.',
  P: '####.|#...#|#...#|####.|#....|#....|#....',
  Q: '.###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#',
  R: '####.|#...#|#...#|####.|#.#..|#..#.|#...#',
  S: '.####|#....|#....|.###.|....#|....#|####.',
  T: '#####|..#..|..#..|..#..|..#..|..#..|..#..',
  U: '#...#|#...#|#...#|#...#|#...#|#...#|.###.',
  V: '#...#|#...#|#...#|#...#|#...#|.#.#.|..#..',
  W: '#...#|#...#|#...#|#.#.#|#.#.#|#.#.#|.#.#.',
  X: '#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#',
  Y: '#...#|#...#|.#.#.|..#..|..#..|..#..|..#..',
  Z: '#####|....#|...#.|..#..|.#...|#....|#####',
  '+': '.....|..#..|..#..|#####|..#..|..#..|.....',
  '-': '.....|.....|.....|#####|.....|.....|.....',
  '!': '..#..|..#..|..#..|..#..|..#..|.....|..#..',
  '.': '.....|.....|.....|.....|.....|.##..|.##..',
  ':': '.....|.##..|.##..|.....|.##..|.##..|.....',
  '%': '##..#|##..#|...#.|..#..|.#...|#..##|#..##',
  '/': '....#|....#|...#.|..#..|.#...|#....|#....',
  '"': '.#.#.|.#.#.|.....|.....|.....|.....|.....',
  "'": '..#..|..#..|.....|.....|.....|.....|.....',
  '&': '.##..|#..#.|.##..|#.#.#|#..#.|#..#.|.###.',
  x: '.....|.....|#...#|.#.#.|..#..|.#.#.|#...#',
  ' ': '.....|.....|.....|.....|.....|.....|.....',
};

const GLYPH_BITS = new Map<string, Uint8Array>();
for (const [ch, rows] of Object.entries(GLYPHS)) {
  const bits = new Uint8Array(GLYPH_W * GLYPH_H);
  rows.split('|').forEach((row, y) => {
    for (let x = 0; x < GLYPH_W; x++) bits[y * GLYPH_W + x] = row[x] === '#' ? 1 : 0;
  });
  GLYPH_BITS.set(ch, bits);
}

/** True iff `ch` (or its uppercase form) has a defined 5×7 glyph in `GLYPHS`. */
export function hasGlyph(ch: string): boolean {
  return GLYPH_BITS.has(ch) || GLYPH_BITS.has(ch.toUpperCase());
}

export interface RasterText {
  readonly width: number;
  readonly height: number;
  /** Straight-alpha RGBA8. */
  readonly rgba: Uint8ClampedArray;
}

/**
 * v0.8 (task h1, `?v8art=1`): shaded two-tone lettering. Glyph rows 0..SHADE_SPLIT-1 take a lifted tint of
 * the fill, the rest a deepened tint, and a 1 px dark drop edge sits below-right of the outline (one key
 * light top-left), so callouts and banners read on every terrain. Flag off: the flat v0.4 raster, unchanged.
 */
export const V8_SHADE_SPLIT = 3;
const V8_DROP = 1;
const V8_DROP_COLOR = 0x0b0d1a;

function mixRgb(c: number, target: number, t: number): number {
  const r = Math.round(((c >>> 16) & 0xff) + ((((target >>> 16) & 0xff) - ((c >>> 16) & 0xff)) * t));
  const g = Math.round(((c >>> 8) & 0xff) + ((((target >>> 8) & 0xff) - ((c >>> 8) & 0xff)) * t));
  const b = Math.round((c & 0xff) + (((target & 0xff) - (c & 0xff)) * t));
  return (r << 16) | (g << 8) | b;
}

/** Light / dark tones of the v0.8 two-tone treatment for a fill colour (hue kept, value split). */
export function v8ShadeTones(fill: number): { readonly hi: number; readonly lo: number } {
  return { hi: mixRgb(fill, 0xfffaf0, 0.38), lo: mixRgb(fill, 0x2a1408, 0.22) };
}

export function measureText(text: string, scale = 1, shaded = isV8ArtEnabled()): { readonly width: number; readonly height: number } {
  const s = Math.max(1, Math.floor(scale));
  const n = Math.max(1, text.length);
  const drop = shaded ? V8_DROP : 0;
  return { width: (n * ADVANCE - 1 + PAD * 2 + drop) * s, height: (GLYPH_H + PAD * 2 + drop) * s };
}

/**
 * Rasterize `text` with a solid fill and a 1 px (in base glyph space) 8-neighbour dark outline
 * (always crisp, no AA). Pass `scale = RENDER_SCALE` (2) for native 540×720 callouts.
 */
export function rasterizeText(text: string, fill: number, outline: number, scale = 1, shaded = isV8ArtEnabled()): RasterText {
  const s = Math.max(1, Math.floor(scale));
  const base = measureText(text, 1, shaded);
  const tones = shaded ? v8ShadeTones(fill) : null;
  const bw = base.width;
  const bh = base.height;
  const width = bw * s;
  const height = bh * s;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const ink = new Uint8Array(bw * bh);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? ' ';
    const bits = GLYPH_BITS.get(ch) ?? GLYPH_BITS.get(ch.toUpperCase());
    if (!bits) continue;
    const ox = PAD + i * ADVANCE;
    for (let y = 0; y < GLYPH_H; y++) {
      for (let x = 0; x < GLYPH_W; x++) {
        if (bits[y * GLYPH_W + x] === 1) ink[(PAD + y) * bw + ox + x] = 1;
      }
    }
  }
  const putBlock = (bx: number, by: number, c: number): void => {
    const r = (c >>> 16) & 0xff;
    const g = (c >>> 8) & 0xff;
    const b = c & 0xff;
    const x0 = bx * s;
    const y0 = by * s;
    for (let sy = 0; sy < s; sy++) {
      const rowOff = (y0 + sy) * width + x0;
      for (let sx = 0; sx < s; sx++) {
        const idx = (rowOff + sx) * 4;
        rgba[idx] = r;
        rgba[idx + 1] = g;
        rgba[idx + 2] = b;
        rgba[idx + 3] = 255;
      }
    }
  };
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const i = y * bw + x;
      if (ink[i] === 1) {
        putBlock(x, y, tones === null ? fill : y - PAD < V8_SHADE_SPLIT ? tones.hi : tones.lo);
        continue;
      }
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < bw && ny < bh && ink[ny * bw + nx] === 1) {
            near = true;
            break;
          }
        }
      }
      if (near) {
        putBlock(x, y, outline);
        continue;
      }
      // v0.8 drop edge: empty pixel whose upper-left neighbour is outline/ink (offset copy of the silhouette).
      if (tones !== null && x >= V8_DROP && y >= V8_DROP) {
        const ux = x - V8_DROP;
        const uy = y - V8_DROP;
        let shadowed = false;
        for (let dy = -1; dy <= 1 && !shadowed; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = ux + dx;
            const ny = uy + dy;
            if (nx >= 0 && ny >= 0 && nx < bw && ny < bh && ink[ny * bw + nx] === 1) {
              shadowed = true;
              break;
            }
          }
        }
        if (shadowed) putBlock(x, y, V8_DROP_COLOR);
      }
    }
  }
  return { width, height, rgba };
}
