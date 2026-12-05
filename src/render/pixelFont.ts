/**
 * Crisp 5×7 arcade pixel font for floating callouts (`+100`, `EXTEND!`, `BOSS WARNING`)
 * and the F3 coverage readout. Rasterized to straight-alpha RGBA on the CPU (zero
 * PixiJS / DOM), so callout pixels can be audited headlessly against the Palette Law.
 */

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

export interface RasterText {
  readonly width: number;
  readonly height: number;
  /** Straight-alpha RGBA8. */
  readonly rgba: Uint8ClampedArray;
}

export function measureText(text: string): { readonly width: number; readonly height: number } {
  const n = Math.max(1, text.length);
  return { width: n * ADVANCE - 1 + PAD * 2, height: GLYPH_H + PAD * 2 };
}

/** Rasterize `text` with a solid fill and a 1 px 8-neighbour dark outline (always crisp, no AA). */
export function rasterizeText(text: string, fill: number, outline: number): RasterText {
  const { width, height } = measureText(text);
  const rgba = new Uint8ClampedArray(width * height * 4);
  const ink = new Uint8Array(width * height);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? ' ';
    const bits = GLYPH_BITS.get(ch) ?? GLYPH_BITS.get(ch.toUpperCase());
    if (!bits) continue;
    const ox = PAD + i * ADVANCE;
    for (let y = 0; y < GLYPH_H; y++) {
      for (let x = 0; x < GLYPH_W; x++) {
        if (bits[y * GLYPH_W + x] === 1) ink[(PAD + y) * width + ox + x] = 1;
      }
    }
  }
  const put = (i: number, c: number): void => {
    rgba[i * 4] = (c >>> 16) & 0xff;
    rgba[i * 4 + 1] = (c >>> 8) & 0xff;
    rgba[i * 4 + 2] = c & 0xff;
    rgba[i * 4 + 3] = 255;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (ink[i] === 1) {
        put(i, fill);
        continue;
      }
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && ink[ny * width + nx] === 1) {
            near = true;
            break;
          }
        }
      }
      if (near) put(i, outline);
    }
  }
  return { width, height, rgba };
}
