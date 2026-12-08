// Evidence backdrop for the C8 boss build: the approved Stage 2 dark navy sea weave (tools/tilegen/stage/sea.mjs,
// candidate A, `harbourNavy` ramp) tiled into a playfield-sized image with a couple of darker deep patches.
// Only used for studies and contact sheets (the Stage 3 evidence backdrop imports a tile generator that has moved).

// @ts-expect-error untyped .mjs tile generator
import { PAT, VARIANTS, buildPatterns, rolesFromRamp } from '../../../tilegen/stage/sea.mjs';
// @ts-expect-error untyped .mjs tile generator
import { SEA_RAMPS } from '../../../tilegen/stage/seaRamps.mjs';
import { SEA_FRAMES, SEA_ZONE } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { newImg, type Img } from '../bossC3/compose.ts';

let cache: { pat: Uint8Array; rgb: number[][] } | null = null;

export function seaImage(w = 270, h = 360, frame = 0, scrollY = 0): Img {
  if (!cache) {
    const ramp = SEA_RAMPS.harbourNavy as string[];
    const pat = buildPatterns(rolesFromRamp(ramp.map((_, i) => i + 1)), 'A') as Uint8Array;
    const rgb = [[0, 0, 0], ...ramp.map((c) => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; })];
    cache = { pat, rgb };
  }
  const { pat, rgb } = cache;
  const P = PAT as number, V = VARIANTS as number;
  const img = newImg(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const wy = y - scrollY;
    const bx = Math.floor(x / P), by = Math.floor(wy / P);
    const v = (((bx * 7 + by * 13) % V) + V) % V;
    const deep = Math.hypot((x - 40) / 1.3, wy - 300) < 48 || Math.hypot(x - 236, (wy - 60) / 1.6) < 34;
    const zone = deep ? SEA_ZONE.DARK : SEA_ZONE.DEEP;
    const code = pat[((zone * V + v) * SEA_FRAMES + (frame % SEA_FRAMES)) * P * P + (((wy % P) + P) % P) * P + (x % P)]!;
    const c = rgb[code] ?? [0, 0, 0];
    img.data.set([c[0]!, c[1]!, c[2]!, 255], (y * w + x) * 4);
  }
  return img;
}
