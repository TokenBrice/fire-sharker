// @vitest-environment jsdom
/**
 * c1 (v0.8 D12) — CRT / scanline present pass: headless shader unit tests (ZERO WebGL context).
 *
 * Mirrors `CRT_PRESENT_FRAG` through `evalCrtPixel` (as `waterFilter` / `atmosphereLightFilter` are mirrored
 * in `shaders.test.ts`) and asserts: scanline period keyed to the 360 logical rows at 3×/4×/6×, mean light
 * preserved, `'off'` = identity, the 3× eligibility gate, and the GLSL ES 3.00 contract (no chromaGate).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { CRT_MIN_LOGICAL_SCALE } from '@content/display';
import { PixiRenderer, readCrtModeOverride } from '@render/renderer';
import { CHROMA_GATE_GLSL } from '@render/shaders/chromaGate';
import {
  CRT_PRESENT_FRAG,
  CrtPresentFilter,
  crtLogicalScale,
  crtPresentParams,
  crtScaleEligible,
  evalCrtPixel,
} from '@render/shaders/crtPresentFilter';

type Rgb = readonly [number, number, number];
const luma = (c: Rgb): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** Shade a uniform `destW × destH` frame of colour `c` and return the mean output colour. */
function meanOfUniformFrame(mode: 'scanlines' | 'crt', c: Rgb, destW: number, destH: number, x0 = 0, x1 = destW, y0 = 0, y1 = destH): [number, number, number] {
  const p = crtPresentParams(mode, destH);
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const o = evalCrtPixel(p, c, x, y, destW, destH);
      sum[0]! += o[0];
      sum[1]! += o[1];
      sum[2]! += o[2];
      n++;
    }
  }
  return [sum[0]! / n, sum[1]! / n, sum[2]! / n];
}

/** Dim-row pattern of one column (true = dimmer than the brightest row of its logical row). */
function rowPattern(mode: 'scanlines' | 'crt', k: number, rows: number): string {
  const destH = 360 * k;
  const p = crtPresentParams(mode, destH);
  const vals: number[] = [];
  for (let y = 0; y < rows; y++) vals.push(evalCrtPixel(p, [0.5, 0.5, 0.5], Math.floor((270 * k) / 2), Math.floor(destH / 2) + y, 270 * k, destH)[1]);
  const max = Math.max(...vals);
  return vals.map((v) => (v < max - 1e-6 ? 'd' : 'L')).join('');
}

describe('c1 — CRT / scanline present pass', () => {
  it('scanline period matches the logical-row scale: 3× = 2 lit + 1 dim, 4× = 3 + 1, 6× = 4 + 2', () => {
    // Rows start at destH/2, which is a logical-row boundary for every whole scale.
    expect(rowPattern('scanlines', 3, 9)).toBe('LLdLLdLLd');
    expect(rowPattern('scanlines', 4, 8)).toBe('LLLdLLLd');
    expect(rowPattern('scanlines', 6, 12)).toBe('LLLLddLLLLdd');
    expect(rowPattern('crt', 3, 6)).toBe('LLdLLd');
    expect(crtPresentParams('scanlines', 1080)).toMatchObject({ mode: 1, k: 3, dimRows: 1 });
    expect(crtPresentParams('scanlines', 1440)).toMatchObject({ mode: 1, k: 4, dimRows: 1 });
    expect(crtPresentParams('crt', 2160)).toMatchObject({ mode: 2, k: 6, dimRows: 2 });
    // Exactly one scanline per logical row over the whole 1080-row frame.
    const p = crtPresentParams('scanlines', 1080);
    let dimCount = 0;
    for (let y = 0; y < 1080; y++) if (evalCrtPixel(p, [0.5, 0.5, 0.5], 0, y, 810, 1080)[0] < 0.5) dimCount++;
    expect(dimCount).toBe(360);
  });

  it('splits dim-row coverage across fractional pixel boundaries without changing mean light', () => {
    for (const height of [1079, 1260, 1367, 1656]) {
      const params = crtPresentParams('scanlines', height);
      const rows = Array.from({ length: height }, (_, y) => evalCrtPixel(params, [0.4, 0.95, 1], 0, y, 960, height));
      if (height === 1260) {
        expect(rows[2]![0]).toBeCloseTo((rows[0]![0] + 0.2) / 2, 10);
        expect(rows[3]).toEqual(rows[2]);
      }
      for (const [i, c] of [0.4, 0.95, 1].entries()) {
        expect(rows.reduce((sum, row) => sum + row[i]!, 0) / height).toBeCloseTo(c, 9);
      }
    }
  });

  it("'scanlines' preserves mean light per channel for every value (spill-over keeps whites flat)", () => {
    for (const k of [3, 4, 6]) {
      for (const c of [[0.1, 0.1, 0.1], [0.5, 0.5, 0.5], [0.85, 0.3, 0.6], [1, 1, 1], [1, 0, 1]] as Rgb[]) {
        // A 12-row band covers whole logical rows at every k.
        const m = meanOfUniformFrame('scanlines', c, 30, 360 * k, 0, 30, 0, 12 * k);
        for (let i = 0; i < 3; i++) expect(Math.abs(m[i]! - c[i]!)).toBeLessThan(1e-6);
      }
    }
    // Pure white shows no dark gaps; dim rows of mid grey sit well below lit rows.
    const pw = crtPresentParams('scanlines', 1080);
    expect(evalCrtPixel(pw, [1, 1, 1], 0, 2, 810, 1080)).toEqual([1, 1, 1]);
    const lit = evalCrtPixel(pw, [0.4, 0.4, 0.4], 0, 0, 810, 1080)[0];
    const dim = evalCrtPixel(pw, [0.4, 0.4, 0.4], 0, 2, 810, 1080)[0];
    expect(dim / lit).toBeLessThan(0.5);
  });

  it("'crt' keeps mean luminance within a few percent (grille gain-compensated, gentle vignette)", () => {
    for (const k of [3, 4]) {
      const W = 270 * k;
      const H = 360 * k;
      for (const c of [[0.3, 0.3, 0.3], [0.5, 0.45, 0.35], [0.2, 0.5, 0.25]] as Rgb[]) {
        // Centre band (no vignette to speak of): within 1%.
        const centre = meanOfUniformFrame('crt', c, W, H, W / 2 - 3 * k, W / 2 + 3 * k, H / 2, H / 2 + 6 * k);
        expect(Math.abs(luma(centre) / luma(c) - 1)).toBeLessThan(0.01);
      }
      // Whole frame, sampled every 3rd column triad and logical row: vignette costs ≤ 3%.
      const p = crtPresentParams('crt', H);
      let sum = 0;
      let n = 0;
      for (let y = 0; y < H; y += 1) {
        for (let x = 0; x < W; x += 7) {
          for (let t = 0; t < 3; t++) sum += luma(evalCrtPixel(p, [0.5, 0.5, 0.5], x + t, y, W, H));
          n += 3;
        }
      }
      expect(sum / n / 0.5).toBeGreaterThan(0.97);
      expect(sum / n / 0.5).toBeLessThanOrEqual(1.0001);
    }
  });

  it("'crt' grille averages to neutral per triad and bloom only adds light near bright pixels", () => {
    const p = crtPresentParams('crt', 1080);
    const c: Rgb = [0.4, 0.4, 0.4];
    const triad = [0, 1, 2].map((x) => evalCrtPixel(p, c, 405 + x, 540, 810, 1080));
    expect(triad[0]![0]).toBeGreaterThan(triad[0]![1]); // R column favours red
    const avg = [0, 1, 2].map((i) => (triad[0]![i]! + triad[1]![i]! + triad[2]![i]!) / 3);
    expect(Math.abs(avg[0]! - avg[1]!)).toBeLessThan(1e-6);
    expect(Math.abs(avg[1]! - avg[2]!)).toBeLessThan(1e-6);
    const plain = evalCrtPixel(p, c, 405, 540, 810, 1080);
    const bloomed = evalCrtPixel(p, c, 405, 540, 810, 1080, [0.38, 0.38, 0.38]);
    expect(bloomed[1]).toBeGreaterThan(plain[1]);
    expect(bloomed[1] - plain[1]).toBeLessThan(0.12);
  });

  it("'off' is the identity (and never selects the CRT shader)", () => {
    const p = crtPresentParams('off', 1080);
    expect(p.mode).toBe(0);
    for (const c of [[0, 0, 0], [0.33, 0.66, 0.99], [1, 0, 1]] as Rgb[]) {
      for (const [x, y] of [[0, 0], [1, 2], [404, 539], [809, 1079]] as const) {
        expect(evalCrtPixel(p, c, x, y, 810, 1080)).toEqual([...c]);
      }
    }
  });

  it('is only eligible at ≥ 3 screen px per logical px', () => {
    expect(CRT_MIN_LOGICAL_SCALE).toBe(3);
    expect(crtScaleEligible(crtLogicalScale(810, 1080))).toBe(true); // 1080p 3×
    expect(crtScaleEligible(crtLogicalScale(1080, 1440))).toBe(true); // 1440p 4×
    expect(crtScaleEligible(crtLogicalScale(1620, 2160))).toBe(true); // 2160p 6×
    expect(crtScaleEligible(crtLogicalScale(756, 1008))).toBe(false); // windowed 1080p 2.8×
    expect(crtScaleEligible(crtLogicalScale(540, 720))).toBe(false); // 2×
    expect(crtScaleEligible(crtLogicalScale(600, 800))).toBe(false); // Steam Deck
    expect(crtScaleEligible(crtLogicalScale(809, 1079))).toBe(true); // well rounding
    expect(crtScaleEligible(crtLogicalScale(0, 0))).toBe(false);
  });

  it('GLSL ES 3.00 contract: keys rows to uLogicalSize, NO chromaGate', () => {
    expect(CRT_PRESENT_FRAG.startsWith('#version 300 es')).toBe(true);
    for (const u of ['uCrtParams', 'uLogicalSize', 'uSourceSize', 'uDestSize', 'uInputClamp']) expect(CRT_PRESENT_FRAG).toContain(u);
    expect(CRT_PRESENT_FRAG).not.toContain(CHROMA_GATE_GLSL.trim().slice(0, 40));
    expect(CRT_PRESENT_FRAG).not.toMatch(/chromaGate/);
    expect(CRT_PRESENT_FRAG).not.toMatch(/NaN|Infinity/);
  });

  it('matches Slim portrait logical rows for scanlines, eligibility, and uLogicalSize[1]', () => {
    // Slim 1208 px raster -> 604 logical rows; at 3× scale dest is 810×1812.
    const logicalH = 604;
    const destW = 810;
    const destH = logicalH * 3;
    expect(crtLogicalScale(destW, destH, 270, logicalH)).toBeCloseTo(3, 6);
    expect(crtScaleEligible(crtLogicalScale(destW, destH, 270, logicalH))).toBe(true);
    expect(crtScaleEligible(crtLogicalScale(756, Math.round(logicalH * 2.8), 270, logicalH))).toBe(false);

    const p = crtPresentParams('scanlines', destH, logicalH);
    expect(p).toMatchObject({ mode: 1, k: 3, dimRows: 1 });
    let dimCount = 0;
    let sum = 0;
    for (let y = 0; y < destH; y++) {
      const v = evalCrtPixel(p, [0.5, 0.5, 0.5], 0, y, destW, destH)[0];
      if (v < 0.5) dimCount++;
      sum += v;
    }
    expect(dimCount).toBe(logicalH);
    expect(sum / destH).toBeCloseTo(0.5, 6);

    const filter = new CrtPresentFilter();
    try {
      filter.configure(540, 1208, destW, destH, p, logicalH);
      const u = (filter as unknown as { crtUniforms: { uniforms: { uLogicalSize: Float32Array; uCrtParams: Float32Array } } }).crtUniforms.uniforms;
      expect(u.uLogicalSize[0]).toBe(270);
      expect(u.uLogicalSize[1]).toBe(logicalH);
      expect(u.uCrtParams[1]).toBe(3);
    } finally {
      filter.destroy();
    }
  });

  it('re-runs applyCanvasPresentation once when CRT shader probe fails on an exact integer display', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const priv = renderer as unknown as {
        settings: { crtMode?: string; graphicsQuality?: string; displayScaleMode?: string };
        sceneRT: object | null;
        sharpBilinearFilter: { setSizes(sw: number, sh: number, dw: number, dh: number): void } | null;
        presentSprite: { filters: unknown };
        crtShaderFailed: boolean;
        crtActive: boolean;
        presentPassActive: boolean;
        applyCanvasPresentation(canvas: HTMLCanvasElement, devW: number, devH: number, dpr: number): void;
      };
      priv.settings = { ...priv.settings, crtMode: 'crt', graphicsQuality: 'high', displayScaleMode: 'auto' };
      priv.sceneRT = { destroy: () => {} };
      priv.sharpBilinearFilter = { setSizes: () => {}, setSourceTexture: () => {}, destroy: () => {} } as unknown as typeof priv.sharpBilinearFilter;
      const canvas = document.createElement('canvas');
      // 1080×1440 is an exact 2× backbuffer integer multiple: CRT forces present pass, probe fails (no GL),
      // and the single retry falls cleanly back to the crisp pixelated integer snap path.
      priv.applyCanvasPresentation(canvas, 1080, 1440, 1);
      expect(priv.crtShaderFailed).toBe(true);
      expect(priv.crtActive).toBe(false);
      expect(priv.presentPassActive).toBe(false);
      expect(canvas.style.imageRendering).toBe('pixelated');
      priv.sceneRT = null;
      priv.sharpBilinearFilter = null;
    } finally {
      renderer.dispose();
    }
  });

  describe('?crt= query override', () => {
    afterEach(() => {
      window.history.replaceState(null, '', '/');
    });

    it('honours ?crt= override for valid modes and ignores bogus values', () => {
      window.history.replaceState(null, '', '/?crt=crt');
      expect(readCrtModeOverride()).toBe('crt');
      window.history.replaceState(null, '', '/?crt=scanlines');
      expect(readCrtModeOverride()).toBe('scanlines');
      window.history.replaceState(null, '', '/?crt=off');
      expect(readCrtModeOverride()).toBe('off');
      window.history.replaceState(null, '', '/?crt=bogus');
      expect(readCrtModeOverride()).toBeNull();
    });
  });
});

