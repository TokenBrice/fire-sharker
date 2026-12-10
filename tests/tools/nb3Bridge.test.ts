import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyNb3BossPack } from '../../tools/artgen/bosses/apply_nb3_boss.mjs';
import { applyNb3UnitPack, listNb3UnitPacks } from '../../tools/artgen/apply_nb3_pack.mjs';
import { buildPaletteEntries, hexToRgb } from '../../tools/artgen/clean.mjs';
import {
  auditAsset,
  castDepthFieldShadow,
  chromaSalientSnap,
  eliminateAllOrphans,
  extractDiffScarOverlay,
  floodKeyBackground,
  fuseTrackLBossHull,
  quiltSeamlessTile,
  recolorSpriteByRamps,
  snapSeamlessPalette,
  wrapRivetedBezel,
  type RgbaImg,
} from '../../tools/artgen/nb3.mjs';

function makeImg(w: number, h: number, fillHex: string | null = null): RgbaImg {
  const data = new Uint8Array(w * h * 4);
  if (fillHex) {
    const [r, g, b] = hexToRgb(fillHex);
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = r;
      data[i * 4 + 1] = g;
      data[i * 4 + 2] = b;
      data[i * 4 + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

function fillRect(img: RgbaImg, x0: number, y0: number, rw: number, rh: number, hexStr: string): void {
  const [r, g, b] = hexToRgb(hexStr);
  for (let y = y0; y < y0 + rh; y++) {
    for (let x = x0; x < x0 + rw; x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      const o = (y * img.width + x) * 4;
      img.data[o] = r;
      img.data[o + 1] = g;
      img.data[o + 2] = b;
      img.data[o + 3] = 255;
    }
  }
}

describe('tools/artgen/nb3.mjs deterministic pixel-art bridge', () => {
  const PAL = buildPaletteEntries([
    '#0b0d1a',
    '#120f0d',
    '#38445a',
    '#62728a',
    '#93a4b8',
    '#d0dce8',
    '#08e8dc',
    '#f89828',
    '#ffd652',
    '#b8202a',
  ]);

  it('floodKeyBackground strips border background while preserving identical dark pixels sealed inside', () => {
    const im = makeImg(16, 16, '#0b0d1a');
    fillRect(im, 3, 3, 10, 10, '#93a4b8');
    fillRect(im, 6, 6, 4, 4, '#0b0d1a');
    const keyed = floodKeyBackground(im, { tol: 12 });
    expect(keyed.data[3]).toBe(0);
    expect(keyed.data[(7 * 16 + 7) * 4 + 3]).toBe(255);
  });

  it('chromaSalientSnap preserves thin glowing cyan lines instead of averaging them into grey', () => {
    const hi = makeImg(48, 48, '#120f0d');
    fillRect(hi, 23, 8, 2, 32, '#08e8dc');
    const snapped = chromaSalientSnap(hi, 12, 12, PAL, { chromaWeight: 2.2, zeroOrphans: false });
    const st = auditAsset(snapped);
    expect(st.colors).toContain('#08e8dc');
    expect(st.forbiddenMagenta).toBe(0);
    expect(st.semiAlphaPixels).toBe(0);
  });

  it('eliminateAllOrphans removes 100% of 4-connected orphans including 1px diagonal lines', () => {
    const im = makeImg(16, 16, '#62728a');
    // 1px diagonal line has 0 orthogonal (4-connected) same-colour neighbours
    for (let i = 2; i < 14; i++) fillRect(im, i, i, 1, 1, '#f89828');
    fillRect(im, 12, 3, 1, 1, '#b8202a');
    const clean = eliminateAllOrphans(im);
    expect(auditAsset(clean).orphans).toBe(0);
  });

  it('fuseTrackLBossHull falls back to Track L pixels on NB3 coverage gaps (never leaks bg/black)', () => {
    const trackL = makeImg(24, 24, null);
    fillRect(trackL, 4, 4, 16, 16, '#62728a');
    // NB3 covers only a smaller interior box over bright green background (#2a8a3a)
    const nb3 = makeImg(48, 48, '#2a8a3a');
    fillRect(nb3, 16, 16, 16, 16, '#93a4b8');
    const res = fuseTrackLBossHull(trackL, nb3, PAL, { bgTol: 36, maxColors: 16 });
    expect(res.orphans).toBe(0);
    // Corner inside Track L but outside NB3 box (6,6) must remain Track L #62728a (not bg or black)
    const o = (6 * 24 + 6) * 4;
    expect([res.img.data[o], res.img.data[o + 1], res.img.data[o + 2]]).toEqual(hexToRgb('#62728a'));
  });

  it('wrapRivetedBezel produces exact +4px binary-alpha cabinet icons across ranks 1..3', () => {
    const inner = makeImg(24, 24, '#38445a');
    fillRect(inner, 6, 6, 12, 12, '#f89828');
    for (const rank of [1, 2, 3] as const) {
      const framed = wrapRivetedBezel(inner, { theme: 'steel', rank });
      const st = auditAsset(framed);
      expect(framed.width).toBe(28);
      expect(framed.height).toBe(28);
      expect(st.semiAlphaPixels).toBe(0);
      expect(st.forbiddenMagenta).toBe(0);
    }
  });

  it('fuseTrackLBossHull locks Track L silhouette, preserves outer boundary, hits 0 orphans, and reports IoU', () => {
    const trackL = makeImg(32, 32, null);
    fillRect(trackL, 4, 4, 24, 24, '#62728a');
    fillRect(trackL, 4, 4, 24, 1, '#d0dce8');
    fillRect(trackL, 4, 27, 24, 1, '#0b0d1a');

    const nb3 = makeImg(64, 64, '#0b0d1a');
    fillRect(nb3, 8, 8, 48, 48, '#93a4b8');
    fillRect(nb3, 18, 18, 28, 28, '#38445a');

    const res = fuseTrackLBossHull(trackL, nb3, PAL, { bgSeedRgb: [11, 13, 26], maxColors: 16 });
    expect(res.rawIoU).toBeGreaterThanOrEqual(0.95);
    expect(res.orphans).toBe(0);
    expect(res.semiAlphaPixels).toBe(0);
    expect(res.forbiddenMagenta).toBe(0);
    expect(res.img.data[3]).toBe(0);
    const o = (4 * 32 + 4) * 4;
    expect([res.img.data[o], res.img.data[o + 1], res.img.data[o + 2]]).toEqual(hexToRgb('#d0dce8'));
  });

  it('extractDiffScarOverlay isolates surgical battle-damage craters and suppresses undamaged zones', () => {
    const mask = makeImg(32, 32, null);
    fillRect(mask, 4, 4, 24, 24, '#62728a');
    const clean = makeImg(32, 32, null);
    fillRect(clean, 4, 4, 24, 24, '#62728a');

    const dmg = makeImg(64, 64, '#0b0d1a');
    fillRect(dmg, 8, 8, 48, 48, '#62728a');
    fillRect(dmg, 24, 24, 16, 16, '#0b0d1a');
    fillRect(dmg, 28, 28, 8, 8, '#f89828');

    const scar = extractDiffScarOverlay(clean, dmg, mask, PAL);
    expect(scar.opaquePixels).toBeGreaterThan(20);
    expect(scar.opaquePixels).toBeLessThan(120);
    expect(scar.semiAlphaPixels).toBe(0);
    expect(scar.forbiddenMagenta).toBe(0);
    expect(scar.img.data[(6 * 32 + 6) * 4 + 3]).toBe(0);
  });

  it('castDepthFieldShadow casts longer 45-deg SE shadows from tall depth peaks than low ledges', () => {
    // Tall tower at (2..7, 2..7), low shed at (2..7, 12..17) — after trim (x0=2,y0=2):
    // tower occupies (0..5, 0..5), shed occupies (0..5, 10..15).
    const body = makeImg(20, 20, null);
    fillRect(body, 2, 2, 6, 6, '#93a4b8');
    fillRect(body, 2, 12, 6, 6, '#62728a');
    const depth = makeImg(20, 20, '#000000');
    fillRect(depth, 2, 2, 6, 6, '#ffffff');
    fillRect(depth, 2, 12, 6, 6, '#202020');

    const shadowed = castDepthFieldShadow(body, depth, { maxShadowLen: 8, minShadowLen: 2 });
    // Tower corner (5,5) casts 8px SE to (13,13), so (11,11) has shadow alpha 150
    const tallShadowAlpha = shadowed.data[(11 * shadowed.width + 11) * 4 + 3];
    // Low shed corner (5,15) only casts 2px SE to (7,17), so (11,17) has no shadow (alpha 0)
    const lowFarShadowAlpha = shadowed.data[(17 * shadowed.width + 11) * 4 + 3];
    expect(tallShadowAlpha).toBe(150);
    expect(lowFarShadowAlpha).toBe(0);
  });

  it('quiltSeamlessTile + snapSeamlessPalette creates a 0-orphan opaque palette-locked seamless tile', () => {
    const raw = makeImg(80, 80, '#38445a');
    fillRect(raw, 10, 10, 28, 28, '#62728a');
    fillRect(raw, 42, 36, 22, 24, '#93a4b8');
    const q = quiltSeamlessTile(raw, 48, 48);
    expect(q.width).toBe(48);
    expect(q.height).toBe(48);
    const snapped = snapSeamlessPalette(raw, 48, 48, PAL, { overlap: 12 });
    expect(snapped.width).toBe(48);
    expect(snapped.height).toBe(48);
    expect(snapped.semiAlphaPixels).toBe(0);
    expect(snapped.forbiddenMagenta).toBe(0);
    expect(snapped.orphans).toBe(0);
  });

  it('recolorSpriteByRamps preserves exact 0-pixel alpha mask parity', () => {
    const p1 = makeImg(12, 12, null);
    fillRect(p1, 2, 2, 8, 8, '#b8202a');
    fillRect(p1, 4, 4, 4, 4, '#f89828');
    const p2 = recolorSpriteByRamps(p1, { '#b8202a': '#93a4b8', '#f89828': '#08e8dc' });
    let alphaDiff = 0;
    for (let i = 0; i < 144; i++) {
      if ((p1.data[i * 4 + 3]! > 0) !== (p2.data[i * 4 + 3]! > 0)) alphaDiff++;
    }
    expect(alphaDiff).toBe(0);
    expect(auditAsset(p2).colors.sort()).toEqual(['#08e8dc', '#93a4b8']);
  });

  it('all 16 NB3 boss packs pass deterministic apply_nb3_boss --check byte-for-byte', () => {
    const spritesDir = resolve(__dirname, '../../assets/sprites');
    const nb3BossPacks = readdirSync(spritesDir)
      .filter((d) => d.endsWith('-boss') && existsSync(resolve(spritesDir, d, 'nb3_sources')))
      .sort();
    expect(nb3BossPacks.length).toBe(16);
    for (const pack of nb3BossPacks) {
      const res = applyNb3BossPack(pack, { checkOnly: true });
      expect(res.applied.length, `${pack} overlays`).toBeGreaterThanOrEqual(4);
      expect(res.machineColors, `${pack} machine colors`).toBeLessThanOrEqual(32);
    }
  });

  it('all NB3 unit packs pass deterministic apply_nb3_pack --check byte-for-byte', () => {
    for (const pack of listNb3UnitPacks()) {
      const res = applyNb3UnitPack(pack, { checkOnly: true });
      expect(res.applied.length, `${pack} unit overlays`).toBeGreaterThan(0);
    }
  });
});
