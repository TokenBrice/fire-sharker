// @vitest-environment jsdom
// Fire Sharker v0.8 (task g9, D12) — Title screen art manifest hash, palette-lock, and flag-gating tests.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { PLANE_HULLS } from '@content/planeHulls';
import { WeaponSelectOverlay } from '@ui/overlays/WeaponSelectOverlay';
import { resetV8AttractSessionForTest } from '@ui/overlays/V8TitleStage';
import { createHudFixture, createMockActions } from './hudFixture';
import { decodePng, isForbiddenMagenta, rgbToHex } from './pngTestUtil';

const ROOT = resolve(process.cwd());
const TITLE_DIR = resolve(ROOT, 'assets/ui/title');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface ManifestEntry {
  readonly width: number;
  readonly height: number;
  readonly uniqueColors: number;
  readonly forbiddenMagenta: number;
  readonly sha256: string;
}

interface TitleManifest {
  readonly version: number;
  readonly task: string;
  readonly paletteLimit: number;
  readonly heroAndLogoUniqueColors: number;
  readonly heroAndLogoForbiddenMagenta: number;
  readonly assets: Record<string, ManifestEntry>;
}

const sha256 = (p: string): string => createHash('sha256').update(readFileSync(p)).digest('hex');

describe('v0.8 title screen art manifest & palette law (task g9)', () => {
  const manifest = JSON.parse(readFileSync(resolve(TITLE_DIR, 'manifest.json'), 'utf8')) as TitleManifest;
  const paletteJson = JSON.parse(readFileSync(resolve(TITLE_DIR, 'palette.json'), 'utf8')) as {
    readonly maxColors: number;
    readonly groups: Record<string, readonly string[]>;
  };
  /** Packed 24-bit RGB. */
  const allowedPalette = new Set(Object.values(paletteJson.groups).flat().map((h) => Number.parseInt(h.slice(1), 16)));

  it('pins every logo, hero key-art layer, and plane-select sprite with matching SHA-256 hashes', () => {
    const required = [
      'logo.png',
      'hero-sea.png',
      'hero-coast.png',
      'hero-smoke.png',
      'hero-planes.png',
      'hero-flame-0.png',
      'hero-flame-1.png',
      'hero-flame-2.png',
      ...WEAPON_PLANE_ORDER.flatMap((id) => [`planes/${id}_p1.png`, `planes/${id}_p2.png`]),
    ];
    for (const rel of required) {
      const entry = manifest.assets[rel];
      expect(entry, `manifest missing ${rel}`).toBeDefined();
      const filePath = resolve(TITLE_DIR, rel);
      expect(sha256(filePath), `SHA-256 mismatch for ${rel}`).toBe(entry!.sha256);
      const im = decodePng(filePath);
      expect(im.width, `${rel} width`).toBe(entry!.width);
      expect(im.height, `${rel} height`).toBe(entry!.height);
    }
  });

  it('locks hero key art + logo to <= 48 palette colours with zero forbidden magenta pixels', () => {
    expect(allowedPalette.size).toBeLessThanOrEqual(48);
    const heroAndLogo = [
      'logo.png',
      'hero-sea.png',
      'hero-coast.png',
      'hero-smoke.png',
      'hero-planes.png',
      'hero-flame-0.png',
      'hero-flame-1.png',
      'hero-flame-2.png',
    ];
    const used = new Set<number>();
    for (const rel of heroAndLogo) {
      const im = decodePng(resolve(TITLE_DIR, rel));
      // Every opaque pixel is checked; each colour keeps its first pixel index for the failure message.
      const firstPixel = new Map<number, number>();
      for (let i = 0; i < im.width * im.height; i++) {
        const o = i * 4;
        if (im.data[o + 3]! < 255) continue;
        const rgb = (im.data[o]! << 16) | (im.data[o + 1]! << 8) | im.data[o + 2]!;
        if (!firstPixel.has(rgb)) firstPixel.set(rgb, i);
      }
      const describePixel = ([rgb, i]: readonly [number, number]): string =>
        `${rgbToHex(rgb >> 16, (rgb >> 8) & 255, rgb & 255)} at (${i % im.width}, ${Math.floor(i / im.width)})`;
      const offPalette = [...firstPixel].filter(([rgb]) => !allowedPalette.has(rgb)).map(describePixel);
      const magenta = [...firstPixel].filter(([rgb]) => isForbiddenMagenta(rgb >> 16, (rgb >> 8) & 255, rgb & 255)).map(describePixel);
      expect(offPalette, `${rel} off-palette colours`).toEqual([]);
      expect(magenta, `${rel} forbidden magenta colours`).toEqual([]);
      for (const rgb of firstPixel.keys()) used.add(rgb);
    }
    expect(used.size).toBeLessThanOrEqual(48);
    expect(used.size).toBe(manifest.heroAndLogoUniqueColors);
    expect(manifest.heroAndLogoForbiddenMagenta).toBe(0);
  });

  it('has zero forbidden magenta pixels on extracted plane-select card sprites and strong same-plane P1↔P2 OKLab ΔE >= 10 across all 6 planes', () => {
    const unitsPalette = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/units.json'), 'utf8')) as {
      readonly shared: { readonly outline: string };
    };
    const outlineHex = unitsPalette.shared.outline.toLowerCase();
    const toLin = (c: number) => {
      const x = c / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    };
    const meanOklab = (im: { width: number; height: number; data: Uint8Array }): readonly [number, number, number] => {
      let L = 0, a = 0, b = 0, n = 0;
      for (let i = 0; i < im.width * im.height; i++) {
        if (im.data[i * 4 + 3]! < 255) continue;
        const r = im.data[i * 4]!, g = im.data[i * 4 + 1]!, bl = im.data[i * 4 + 2]!;
        if (rgbToHex(r, g, bl) === outlineHex) continue;
        const rl = toLin(r), gl = toLin(g), bll = toLin(bl);
        const l = Math.cbrt(0.4122214708 * rl + 0.5363325363 * gl + 0.0514459929 * bll);
        const m = Math.cbrt(0.2119034982 * rl + 0.6806995451 * gl + 0.1073969566 * bll);
        const s = Math.cbrt(0.0883024619 * rl + 0.2817188376 * gl + 0.6299787005 * bll);
        L += 100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s);
        a += 100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s);
        b += 100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s);
        n++;
      }
      return [L / n, a / n, b / n];
    };
    for (const id of WEAPON_PLANE_ORDER) {
      const labs: (readonly [number, number, number])[] = [];
      for (const livery of ['p1', 'p2'] as const) {
        const rel = `planes/${id}_${livery}.png`;
        const im = decodePng(resolve(TITLE_DIR, rel));
        let opaque = 0;
        let mag = 0;
        for (let i = 0; i < im.width * im.height; i++) {
          if (im.data[i * 4 + 3]! < 255) continue;
          opaque++;
          if (isForbiddenMagenta(im.data[i * 4]!, im.data[i * 4 + 1]!, im.data[i * 4 + 2]!)) mag++;
        }
        expect(opaque, `${rel} has opaque sprite pixels`).toBeGreaterThan(80);
        expect(mag, `${rel} forbidden magenta pixels`).toBe(0);
        labs.push(meanOklab(im));
      }
      const dE = Math.hypot(labs[0]![0] - labs[1]![0], labs[0]![1] - labs[1]![1], labs[0]![2] - labs[1]![2]);
      expect(dE, `${id} title extract P1<->P2 OKLab dE`).toBeGreaterThanOrEqual(10);
    }
  });

  it('aligns twin-nozzle jet extracts symmetrically to runtime neutral-bank V7_JET_EXHAUST offsets', async () => {
    const { V7_JET_EXHAUST } = await import('@render/sprites/v7PlanesJets');
    for (const weaponId of ['wpn_beam', 'wpn_spread', 'wpn_chakram'] as const) {
      const nozzles = V7_JET_EXHAUST[weaponId]!.nozzles[0];
      expect(nozzles).toHaveLength(2);
      const expectedSpan = nozzles[1]![0] - nozzles[0]![0];
      const im = decodePng(resolve(TITLE_DIR, `planes/${weaponId}_p1.png`));
      // Find lowest opaque row (the twin exhaust tips) and verify their horizontal spacing matches runtime nozzles
      let lastY = -1;
      for (let y = im.height - 1; y >= 0; y--) {
        for (let x = 0; x < im.width; x++) {
          if (im.data[(y * im.width + x) * 4 + 3] === 255) { lastY = y; break; }
        }
        if (lastY >= 0) break;
      }
      const tipXs: number[] = [];
      for (let x = 0; x < im.width; x++) {
        if (im.data[(lastY * im.width + x) * 4 + 3] === 255) tipXs.push(x);
      }
      expect(tipXs.length, `${weaponId} twin exhaust tips at row ${lastY}`).toBeGreaterThanOrEqual(2);
      expect(tipXs[tipXs.length - 1]! - tipXs[0]!, `${weaponId} exhaust tip span matches runtime nozzles`).toBe(expectedSpan);
    }
  });
});

// ── DOM flag-gating tests ──────────────────────────────────────────────────────────────────────────────────
const mounted: { root: Root; el: HTMLElement }[] = [];

function mount(node: React.ReactElement): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => {
    root.render(node);
  });
  mounted.push({ root, el });
  return el;
}

afterEach(() => {
  while (mounted.length > 0) {
    const m = mounted.pop()!;
    act(() => {
      m.root.unmount();
    });
    m.el.remove();
  }
  resetV8AttractSessionForTest();
  window.history.replaceState({}, '', '/');
});

describe('v0.8 title screen & attract flow (tasks g9 + q1)', () => {
  it('default lands directly on Flight Deck under test harnesses with hero art, logo, launch brief, and all 6 plane sprite bays while preserving testids and focus indices', () => {
    window.history.replaceState({}, '', '/');
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions: createMockActions() }));
    expect(c.querySelector('[data-testid="v8-attract-screen"]')).toBeNull();
    expect(c.querySelector('[data-testid="v8-title-hero"]')).not.toBeNull();
    expect(c.querySelector('[data-testid="v8-title-logo"]')).not.toBeNull();
    expect(c.querySelector('[data-testid="v8-launch-brief"]')?.textContent).toContain('SECTORS');
    for (const id of WEAPON_PLANE_ORDER) {
      expect(c.querySelector(`[data-testid="plane-sprite-${id}"]`)?.getAttribute('data-pilot-scheme')).toBe('p1');
      expect(c.querySelector(`[data-testid="schematic-${id}"]`)?.getAttribute('data-plane')).toBe(PLANE_HULLS[id].shortKey);
    }
    const navIndices = [...c.querySelectorAll<HTMLElement>('[data-nav-index]')]
      .map((n) => Number(n.getAttribute('data-nav-index')))
      .sort((a, b) => a - b);
    expect(navIndices).toEqual(Array.from({ length: navIndices.length }, (_, i) => i));
  });

  it('default with attract (?attract=1) renders full-screen attract curtain with PRESS START and dismisses cleanly on confirm input without triggering sortie launch', () => {
    window.history.replaceState({}, '', '/?attract=1');
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions }));
    expect(c.querySelector('[data-testid="v8-attract-screen"]')).not.toBeNull();
    expect(c.querySelector('[data-testid="v8-attract-logo"]')).not.toBeNull();
    expect(c.querySelector('[data-testid="v8-attract-press-start"]')?.textContent).toBe('PRESS START');

    // Confirm keypress dismisses the attract curtain cleanly without leaking into Flight Deck launch
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(c.querySelector('[data-testid="v8-attract-screen"]')).toBeNull();
    expect(c.querySelector('[data-testid="flight-deck"]')).not.toBeNull();
    expect(actions.playUiCue).toHaveBeenCalledWith('ui_confirm');
    expect(actions.startSortie).not.toHaveBeenCalled();

    // Focus indices remain contiguous once Flight Deck is shown
    const navIndices = [...c.querySelectorAll<HTMLElement>('[data-nav-index]')]
      .map((n) => Number(n.getAttribute('data-nav-index')))
      .sort((a, b) => a - b);
    expect(navIndices).toEqual(Array.from({ length: navIndices.length }, (_, i) => i));
  });

  it('default in 2P co-op renders P2 wingman paint scheme on P2-focused plane card', () => {
    window.history.replaceState({}, '', '/');
    const snap = createHudFixture({
      mode: 'coop',
      profileV4: {
        ...createHudFixture().profileV4,
        lastP1Weapon: 'wpn_flamer',
        lastP2Weapon: 'wpn_beam',
      },
    });
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: snap, actions: createMockActions() }));
    expect(c.querySelector('[data-testid="plane-sprite-wpn_flamer"]')?.getAttribute('data-pilot-scheme')).toBe('p1');
    expect(c.querySelector('[data-testid="plane-sprite-wpn_beam"]')?.getAttribute('data-pilot-scheme')).toBe('p2');
  });
});
