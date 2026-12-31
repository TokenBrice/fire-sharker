import { MAP_COLS, SEA_FRAMES, SEA_ZONE, SPECIAL_BASE, TILE, resolveSea, seaVariant, type SeaFx } from './geometry';

// Azure Armada. Mid-light cyans fall too close to magenta under deuteranopia.
// Jump straight from turquoise to an occasional pale crest. Leave white to the wake and glints.
export const AZURE_LIGHT = [
  0x051431, 0x071b3c, 0x081c4a, 0x09295c, 0x0e2c6c, 0x0b4084,
  0x0c5085, 0x0c5e87, 0x0d6b87, 0x0e7581, 0x108078, 0x8cdbd6,
] as const;

// Tempest Trench (Core S8). Storm-slate navy swells with turquoise backwash and cold seafoam crests.
// Seven steps reuse the tileset's own sea colours, so the stage stays within its 48 terrain colours.
export const TEMPEST_LIGHT = [
  0x050e1c, 0x071322, 0x091d31, 0x0b263d, 0x0d3347, 0x103c54,
  0x104659, 0x165768, 0x1a6170, 0x20727b, 0x2b777a, 0x9cd9d4,
] as const;

// Baked light levels (hex), one sample per tile corner, north to south. The long
// broken sun lane crosses the map edges and wraps vertically over 640 px, out of
// phase with the 48 px weave. Keep a quiet channel between the two lit shoulders.
const SWELL = [
  '443345566777654444',
  '556677888776543334',
  '677788898765432334',
  '777777887765433333',
  '677777888665433333',
  '567889988765444444',
  '4679aa987765555666',
  '678aa9887655554455',
  '99aa98776655443344',
  '89a987765555444444',
  '799887654444555555',
  '799876654445566666',
  '799876555555556665',
  '799876555555555555',
  '798766544444444444',
  '877654333222223333',
  '766544333233333333',
  '655434333333344444',
  '554444444334445444',
  '554455554445555444',
  '654555555555444443',
  '544455555544433334',
  '444444445544332334',
  '444433444544333345',
  '543333344554434567',
  '433333333333333679',
  '322333222211113579',
  '222233322222224689',
  '222223333444456799',
  '222222334445567998',
  '322211223345678997',
  '332211122345678876',
  '443322222356788765',
  '544433333456887654',
  '333344344467887654',
  '223344455567877654',
  '122334445667876654',
  '122223346788876554',
  '222222457888765443',
  '222334678987654333',
];

// The maritime Classic kits share the same weave codes. Reuse their own
// midnight, deep, shelf and foam ramps, with different phases of the swell.
// Index 0 is unused. The remaining authored zones (reef, shallows, quay,
// coast, shadow) bypass this pass completely.
const CLASSIC_SEAS: Readonly<Record<string, number>> = {
  classic_s2: 96, classic_s3: 256, classic_s5: 432, classic_s8: 544,
};

export function stageSeaLight(sectorId: string, palette: Uint32Array, existing?: SeaLight | null): SeaLight | null {
  if (sectorId === 'sec_2_azure_armada') return existing ?? new SeaLight(AZURE_LIGHT);
  if (sectorId === 'sec_8_tempest_trench') return existing ?? new SeaLight(TEMPEST_LIGHT, 192, 1);
  const phase = CLASSIC_SEAS[sectorId];
  if (phase === undefined) return null;
  const rgb = (index: number) => {
    const abgr = palette[index]!;
    return ((abgr & 0xff) << 16) | (abgr & 0xff00) | ((abgr >>> 16) & 0xff);
  };
  const ramp = [
    rgb(2), rgb(3), rgb(3), rgb(4), rgb(4), rgb(5),
    rgb(6), rgb(6), rgb(7), rgb(10), rgb(11), rgb(12),
  ] as const;
  if (!existing) return new SeaLight(ramp, phase, 1);
  existing.setRamp(ramp);
  return existing;
}

const WIDTH = MAP_COLS * TILE;
const HEIGHT = SWELL.length * TILE;
const DEEP = SPECIAL_BASE + SEA_ZONE.DEEP;
const DARK = SPECIAL_BASE + SEA_ZONE.DARK;

/** CPU bytes held by the `SeaLight` that `stageSeaLight` builds for `sectorId` (0 without one). */
export function stageSeaLightBytes(sectorId: string): number {
  const azure = sectorId === 'sec_2_azure_armada';
  if (!azure && sectorId !== 'sec_8_tempest_trench' && CLASSIC_SEAS[sectorId] === undefined) return 0;
  return (azure ? WIDTH : WIDTH >> 1) * HEIGHT + HEIGHT + 32 * 16 * 4; // levels, drift, colours
}

const NOISE_WIDTH = WIDTH / 4 + 1; // finest ripple spans four columns
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// Streaks run across the swell. The y period divides HEIGHT, even at the wrap.
function ripple(noise: Uint8Array, x: number, y: number, period: number): number {
  const i = Math.floor(x), j = Math.floor(y);
  const a = (j & (period - 1)) * NOISE_WIDTH + i;
  const b = ((j + 1) & (period - 1)) * NOISE_WIDTH + i;
  return lerp(lerp(noise[a]!, noise[a + 1]!, x - i), lerp(noise[b]!, noise[b + 1]!, x - i), y - j) / 255 - 0.5;
}

/** Expand the small light map once. No extra textures or per-tick noise sampling. */
export class SeaLight {
  private readonly levels: Uint8Array;
  private readonly stride: number;
  private readonly phaseRows: number;
  private readonly xShift: 0 | 1;
  private readonly drift = new Int8Array(HEIGHT);
  // Half-step light level × authored palette code (standard deep/dark ramps use 2..8).
  private readonly colours = new Uint32Array(32 * 16);

  constructor(ramp: readonly number[] & { length: 12 }, phaseRows = 0, xShift: 0 | 1 = 0) {
    this.phaseRows = phaseRows;
    this.xShift = xShift;
    // Classic kits (especially C5) need the smaller light map to fit the stage RAM cap.
    // Pair horizontal light samples, keeping the weave, foam and animation at 1×.
    this.stride = WIDTH >> xShift;
    this.levels = new Uint8Array(this.stride * HEIGHT);
    this.setRamp(ramp);
    const noise = new Uint8Array(NOISE_WIDTH * 256);
    for (let i = 0; i < noise.length; i++) noise[i] = seaVariant(i % NOISE_WIDTH, Math.floor(i / NOISE_WIDTH)) >>> 24;
    const rows = SWELL.map(row => Uint8Array.from(row, c => parseInt(c, 16)));
    for (let y = 0; y < HEIGHT; y++) {
      const j = Math.floor(y / TILE);
      const a = rows[j]!, b = rows[(j + 1) % rows.length]!;
      const phase = y * Math.PI * 2 / HEIGHT;
      this.drift[y] = Math.round(8 * Math.sin(3 * phase) + 2 * Math.sin(8 * phase) + 1.5 * Math.sin(15 * phase));
      for (let x = 0; x < WIDTH; x += 1 << xShift) {
        const i = Math.floor(x / TILE), f = x / TILE - i;
        const light = lerp(lerp(a[i]!, a[i + 1]!, f), lerp(b[i]!, b[i + 1]!, f), y / TILE - j);
        const v = y + x * 0.34;
        const wave = ripple(noise, x / 13, v / 5, 128) + 0.52 * ripple(noise, x / 4, v / 2.5, 256);
        const strength = Math.min(1, Math.abs(x - WIDTH / 2) / 80);
        const level = light + wave * (1.1 + 1.4 * strength) - (1 - strength) * 0.7;
        this.levels[y * this.stride + (x >> xShift)] = Math.max(0, Math.round(level * 2));
      }
    }
  }

  setRamp(ramp: readonly number[] & { length: 12 }): void {
    // The animated weave supplies half-steps of relief. Only lift a crest
    // through a lit swell, with the rarest ticks catching light further out.
    for (let level = 0; level < 32; level++) {
      for (let weave = 0; weave < 16; weave++) {
        const crest = (weave === 7 && level >= 19) || (weave === 8 && level >= 11);
        const shade = Math.min(10, Math.max(0, (level + weave - 4) >> 1));
        const c = ramp[crest ? 11 : shade]!;
        this.colours[level * 16 + weave] = 0xff000000 | ((c & 255) << 16) | (c & 0xff00) | (c >>> 16);
      }
    }
  }

  paintRow(sea: SeaFx, pal: Uint32Array, line: Uint8Array, wy: number, frame: number, px: Uint32Array, dst: number): void {
    const row = (((this.phaseRows - wy) % HEIGHT) + HEIGHT) % HEIGHT;
    const wind = this.drift[row]!, offset = row * this.stride;
    // Same block layout as resolveSea. The variant hash, frame and row are
    // constant across each run of open water within one weave block.
    const { size, variants, patterns } = sea;
    const by = Math.floor(-wy / size);
    const localY = -wy - by * size;
    const zoneStride = variants * SEA_FRAMES * size * size;
    for (let x = 0; x < WIDTH;) {
      const bx = Math.floor((x + wind) / size);
      const variant = seaVariant(bx, by) % variants;
      const start = bx * size - wind;
      const base = ((variant * SEA_FRAMES + frame) * size + localY) * size - start;
      const end = Math.min(WIDTH, start + size);
      for (; x < end; x++) {
        const code = line[x]!;
        if (code === DEEP || code === DARK) {
          const weave = patterns[base + x + (code - DEEP) * zoneStride]!;
          px[dst + x] = this.colours[this.levels[offset + (x >> this.xShift)]! * 16 + weave]!;
        } else {
          px[dst + x] = code >= SPECIAL_BASE ? pal[resolveSea(sea, code, x, wy, frame)]! : 0;
        }
      }
    }
  }
}
