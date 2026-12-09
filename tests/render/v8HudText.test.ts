// v0.8 task h1 (D12): flag-gated shaded pixel lettering, floating banner views and the UI skin switch.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { measureText, rasterizeText, v8ShadeTones, V8_SHADE_SPLIT } from '@render/pixelFont';
import { ArcadeBannerSystem, V8_BANNER_SLIDE_TICKS, v8FloatingBanner } from '@render/arcadeBanners';
import { V04_PRESENTATION } from '@render/palette';
import { isV8UiEnabled, applyV8UiRootClass, V8_UI_ROOT_CLASS } from '../../src/ui/v8ui';

const px = (r: { width: number; rgba: Uint8ClampedArray }, x: number, y: number): number => {
  const i = (y * r.width + x) * 4;
  return r.rgba[i + 3] === 0 ? -1 : (r.rgba[i]! << 16) | (r.rgba[i + 1]! << 8) | r.rgba[i + 2]!;
};

describe('v0.8 shaded pixel font (h1)', () => {
  it('flag off keeps the flat v0.4 raster byte-for-byte', () => {
    const flat = rasterizeText('SCORE 100', 0xffd24a, 0x0b0d1a, 2, false);
    expect(flat.width).toBe(measureText('SCORE 100', 2, false).width);
    const colours = new Set<number>();
    for (let y = 0; y < flat.height; y++) for (let x = 0; x < flat.width; x++) colours.add(px(flat, x, y));
    expect([...colours].sort()).toEqual([-1, 0x0b0d1a, 0xffd24a].sort());
  });

  it('shaded raster: lifted top rows, deepened lower rows, 1 px drop edge', () => {
    const fill = 0xffd24a;
    const r = rasterizeText('E', fill, 0x2a1a12, 1, true);
    const tones = v8ShadeTones(fill);
    expect(r.width).toBe(measureText('E', 1, false).width + 1);
    expect(r.height).toBe(measureText('E', 1, false).height + 1);
    // 'E' row 0 is a full bar: glyph pixel (1+0, 1+0) is the lifted tone; row 6 bar the deepened tone.
    expect(px(r, 1, 1)).toBe(tones.hi);
    expect(px(r, 1, 1 + V8_SHADE_SPLIT)).toBe(tones.lo);
    expect(px(r, 1, 7)).toBe(tones.lo);
    // bottom-right corner beyond the outline is the drop edge
    expect(px(r, r.width - 1, r.height - 1)).toBe(0x0b0d1a);
    // top-left corner beyond the outline stays empty (light from the top-left)
    expect(px(r, 0, 0)).toBe(0x2a1a12);
  });

  it('tones keep the hue family and never wander into the reserved magenta band', () => {
    for (const c of [0xffd24a, 0xfff4c8, 0xd8321e, 0xf0be26, 0xff9a1f]) {
      for (const t of Object.values(v8ShadeTones(c))) {
        const r = (t >> 16) / 255, g = ((t >> 8) & 255) / 255, b = (t & 255) / 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        let h = 0;
        if (max !== min) h = max === r ? (60 * ((g - b) / (max - min)) + 360) % 360 : max === g ? 60 * ((b - r) / (max - min)) + 120 : 60 * ((r - g) / (max - min)) + 240;
        expect(h >= 280 && h <= 340 && (max - min) / max > 0.55 && max > 0.55).toBe(false);
      }
    }
  });
});

describe('v0.8 floating banners (h1)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sector start slides in from the left, holds, and leaves; kicker mirrors it; cyan becomes cream', () => {
    const sys = new ArcadeBannerSystem();
    sys.triggerSectorStart('classic_s2');
    // Default (v8art on): floating banner is active
    const defView = sys.getLayerBanner('L5_ExplosionsPickups', false, false)!;
    expect(defView.floating).toBe(true);
    // Explicit legacy opt-out (?v8art=0): base non-floating banner
    vi.stubGlobal('location', { search: '?v8art=0' });
    const base = sys.getLayerBanner('L5_ExplosionsPickups', false, false)!;
    expect(base.floating).toBeUndefined();
    const v0 = v8FloatingBanner(base);
    expect(v0.floating).toBe(true);
    expect(v0.slideX).toBeLessThan(0);
    expect(v0.kickerSlideX).toBe(-v0.slideX!);
    expect(v0.kickerColor).toBe(V04_PRESENTATION.clearCream);
    expect(v8FloatingBanner({ ...base, ageTicks: V8_BANNER_SLIDE_TICKS + 5 }).slideX).toBe(0);
    expect(v8FloatingBanner({ ...base, ageTicks: base.maxTicks - 2 }).slideX).toBeGreaterThan(0);
  });

  it('boss warning stays put (no slide) under the floating style', () => {
    const sys = new ArcadeBannerSystem();
    sys.triggerBossWarning('boss_c2_gantry');
    const v = v8FloatingBanner(sys.getLayerBanner('L8_InWorldHUD', false, false)!);
    expect(v.slideX).toBe(0);
    expect(v.hasChevrons).toBe(true);
  });
});

describe('v0.8 UI skin switch (h1)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('defaults on and opts out only with ?v8art=0', () => {
    expect(isV8UiEnabled('?v8art=1')).toBe(true);
    expect(isV8UiEnabled('')).toBe(true);
    expect(isV8UiEnabled(null)).toBe(true);
    expect(isV8UiEnabled('?v8art=0')).toBe(false);
  });
  it('toggles the root class (on by default, off under ?v8art=0)', () => {
    const classes = new Set<string>();
    const fake = { classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)) } } as unknown as Element;
    applyV8UiRootClass(fake);
    expect(classes.has(V8_UI_ROOT_CLASS)).toBe(true);
    vi.stubGlobal('location', { search: '?v8art=0' });
    applyV8UiRootClass(fake);
    expect(classes.has(V8_UI_ROOT_CLASS)).toBe(false);
  });
});
