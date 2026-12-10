/**
 * Destructible ordnance (mine, missile, heavy rocket) must read over every stage background.
 *
 * Owner playtest: the Core S2 Dreadnought's sea mines vanished into the dark Prussian/cobalt sea, because the
 * hull ramp sat at the sea's own lightness and hue and its selective rim was dark on every side.
 *
 * Headless model of what the renderer draws (renderer.ts, "Destructible Ordnance"): the baked 1× sprite on top
 * of an outline pass (the same sprite tinted `RUNTIME_COLORS.ordnanceOutline`, offset by 1 logical px in the
 * four cardinal directions at `ORDNANCE_OUTLINE_ALPHA`). Backgrounds are every colour of every stage palette in
 * `assets/palettes/` (Classic 1–10, Core 1–6), which the stage tiles are painted from.
 *
 * The measure is two-tone: against any background, the ordnance footprint (sprite + outline) must hold a clear
 * number of pixels that differ from it by OKLab ΔE ≥ `EDGE_DELTA_E`, measured per pixel of sprite area, so the
 * round reads either by its light gunmetal body (over dark sea) or by its dark contour (over sand, snow, foam and
 * pale decks).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hexToRgb, isInAmberBand, isInForbiddenBulletBand, rgbToHsv } from '@render/palette';
import { ORDNANCE_OUTLINE_ALPHA, ORDNANCE_OUTLINE_OFFSETS, RUNTIME_COLORS } from '@render/vfx';
import { V8_ORDNANCE_IDS } from '@render/sprites/bakery/v8Fx';
import { bakeProceduralSprites, type RawBakedSprite } from '@render/sprites/proceduralBakery';

type Rgb = readonly [number, number, number];

/** OKLab ×100 distance at which two flat patches read as different colours, not shades of one (cf. bulletContrast). */
const EDGE_DELTA_E = 20;
/** Minimum contrasting footprint pixels per sprite pixel over every stage-palette colour. */
const MIN_READABLE_SHARE_ANY_STAGE = 0.5;
/** Core S2 open sea (the owner's report): a stricter floor. */
const MIN_READABLE_SHARE_S2_SEA = 0.7;

const ROOT = resolve(__dirname, '../..');
const PALETTE_DIR = resolve(ROOT, 'assets/palettes');

function collectHex(node: unknown, out: string[]): void {
  if (typeof node === 'string') {
    if (/^#[0-9a-fA-F]{6}$/.test(node)) out.push(node);
  } else if (Array.isArray(node)) {
    for (const v of node) collectHex(v, out);
  } else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) if (k !== 'note' && k !== 'stage') collectHex(v, out);
  }
}

const stagePalettes: (readonly [string, readonly Rgb[]])[] = readdirSync(PALETTE_DIR)
  .filter((f) => /^(classic|core)_s\d+\.json$/.test(f))
  .sort()
  .map((f) => {
    const hex: string[] = [];
    collectHex(JSON.parse(readFileSync(resolve(PALETTE_DIR, f), 'utf8')), hex);
    return [f.replace('.json', ''), [...new Set(hex.map((h) => h.toLowerCase()))].map((h) => hexToRgb(Number.parseInt(h.slice(1), 16)))] as const;
  });

const S2_SEA: readonly Rgb[] = (
  JSON.parse(readFileSync(resolve(PALETTE_DIR, 'core_s2.json'), 'utf8')) as { sea: string[] }
).sea.map((h) => hexToRgb(Number.parseInt(h.slice(1), 16)));

const srgbToLinear = (c: number): number => {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};
function oklab([r8, g8, b8]: Rgb): Rgb {
  const r = srgbToLinear(r8);
  const g = srgbToLinear(g8);
  const b = srgbToLinear(b8);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s),
    100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s),
    100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s),
  ];
}
const deltaE = (a: Rgb, b: Rgb): number => {
  const p = oklab(a);
  const q = oklab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};
const mix = (top: Rgb, alpha: number, bg: Rgb): Rgb => [
  Math.round(top[0] * alpha + bg[0] * (1 - alpha)),
  Math.round(top[1] * alpha + bg[1] * (1 - alpha)),
  Math.round(top[2] * alpha + bg[2] * (1 - alpha)),
];

const baked = bakeProceduralSprites({ includeNormals: false });
const ordnance: RawBakedSprite[] = Object.values(V8_ORDNANCE_IDS).map((id) => {
  const s = baked.get(id);
  if (!s) throw new Error(`missing ${id}`);
  return s;
});

/** The ordnance as drawn over a flat `bg`: every footprint pixel (sprite over outline over bg). */
function composite(s: RawBakedSprite, bg: Rgb): Rgb[] {
  const { width: w, height: h, rgba } = s;
  const alphaAt = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? 0 : rgba[(y * w + x) * 4 + 3]! / 255);
  const outline = hexToRgb(RUNTIME_COLORS.ordnanceOutline.color);
  const out: Rgb[] = [];
  for (let y = -1; y <= h; y++) {
    for (let x = -1; x <= w; x++) {
      let ol = 0;
      for (const [dx, dy] of ORDNANCE_OUTLINE_OFFSETS) ol = Math.max(ol, alphaAt(x - dx, y - dy));
      const a = alphaAt(x, y);
      if (a === 0 && ol === 0) continue;
      let c = ol > 0 ? mix(outline, ol * ORDNANCE_OUTLINE_ALPHA, bg) : bg;
      if (a > 0) {
        const i = (y * w + x) * 4;
        c = mix([rgba[i]!, rgba[i + 1]!, rgba[i + 2]!], a, c);
      }
      out.push(c);
    }
  }
  return out;
}

/**
 * Contrasting footprint pixels (ΔE >= EDGE_DELTA_E from `bg`) per opaque sprite pixel. Counted against the sprite's
 * own area, so the outline ring adds readable pixels over pale ground and is simply invisible (not a penalty) over
 * dark sea, where the light body has to carry the round.
 */
function readableShare(s: RawBakedSprite, bg: Rgb): number {
  let n = 0;
  for (const c of composite(s, bg)) if (deltaE(c, bg) >= EDGE_DELTA_E) n++;
  let area = 0;
  for (let i = 3; i < s.rgba.length; i += 4) if (s.rgba[i]! > 0) area++;
  return n / area;
}

const hex = (c: Rgb): string => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

describe('destructible ordnance reads over every stage background', () => {
  it('loads all 16 stage palettes and the Core S2 sea', () => {
    expect(stagePalettes.length).toBe(16);
    expect(S2_SEA.length).toBeGreaterThanOrEqual(10);
  });

  it('outline pass: a dark, non-magenta, non-amber 1 px cardinal contour', () => {
    expect([...ORDNANCE_OUTLINE_OFFSETS].map(([dx, dy]) => `${dx},${dy}`).sort()).toEqual(['-1,0', '0,-1', '0,1', '1,0']);
    expect(ORDNANCE_OUTLINE_ALPHA).toBe(1);
    const [r, g, b] = hexToRgb(RUNTIME_COLORS.ordnanceOutline.color);
    expect(RUNTIME_COLORS.ordnanceOutline.layer).toBe('L5_ExplosionsPickups');
    expect(rgbToHsv(r, g, b).v).toBeLessThanOrEqual(0.15);
    expect(isInForbiddenBulletBand(r, g, b)).toBe(false);
    expect(isInAmberBand(r, g, b)).toBe(false);
  });

  it.each(ordnance.map((s) => [s.id, s] as const))(
    `%s keeps >= ${MIN_READABLE_SHARE_S2_SEA} contrasting px per sprite px at OKLab ΔE >= ${EDGE_DELTA_E} over every Core S2 sea colour`,
    (_id, s) => {
      for (const bg of S2_SEA) {
        expect(readableShare(s, bg), `${s.id} over ${hex(bg)}`).toBeGreaterThanOrEqual(MIN_READABLE_SHARE_S2_SEA);
      }
    },
  );

  it.each(ordnance.map((s) => [s.id, s] as const))(
    `%s keeps >= ${MIN_READABLE_SHARE_ANY_STAGE} contrasting px per sprite px at OKLab ΔE >= ${EDGE_DELTA_E} over every stage-palette colour`,
    (_id, s) => {
      let worst = Infinity;
      let worstDesc = '';
      for (const [stage, colours] of stagePalettes) {
        for (const bg of colours) {
          const share = readableShare(s, bg);
          if (share < worst) {
            worst = share;
            worstDesc = `${stage} ${hex(bg)}`;
          }
        }
      }
      expect(worst, `${s.id} worst background: ${worstDesc}`).toBeGreaterThanOrEqual(MIN_READABLE_SHARE_ANY_STAGE);
    },
  );

  it('mine body is a light gunmetal mass over the dark sea, not a sea-lightness disc', () => {
    // Median OKLab L of the mine's opaque pixels must clear the S2 sea's dominant mid-tones (#0e2c6c, #164292) by 25.
    const mine = baked.get(V8_ORDNANCE_IDS.mine)!;
    const ls: number[] = [];
    for (let i = 0; i < mine.rgba.length; i += 4) {
      if (mine.rgba[i + 3]! === 0) continue;
      ls.push(oklab([mine.rgba[i]!, mine.rgba[i + 1]!, mine.rgba[i + 2]!])[0]);
    }
    ls.sort((a, b) => a - b);
    const median = ls[ls.length >> 1]!;
    expect(median).toBeGreaterThanOrEqual(oklab(hexToRgb(0x164292))[0] + 25);
  });
});
