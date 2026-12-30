// @vitest-environment jsdom
// Fire Sharker v0.8 (task p6, wave 7) — Flag-gating, palette-safety, and focus-order tests
// for HUD wing cabinet hardware (#18), Flight Deck header REACH tags (#12), Refit Bay 2× icons (§5.5),
// and Debrief pilot plane sprites (§5.6).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DebriefSummarySnapshot } from '@app/hudStore';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { WEAPON_FAMILIES_BY_WEAPON } from '@content/weaponUpgrades';
import type { RefitOfferState } from '@content/v07SimTypes';
import { CombatFrame } from '@ui/hud/CombatFrame';
import { WING_PLAQUE_URLS } from '@ui/hud/V8WingCabinet';
import { v8DeckPortraitUrl } from '@ui/overlays/V8TitleStage';
import { WeaponSelectOverlay } from '@ui/overlays/WeaponSelectOverlay';
import { DraftPickerOverlay } from '@ui/overlays/DraftPickerOverlay';
import { DebriefOverlay } from '@ui/overlays/DebriefOverlay';
import { previewPilotStats } from '@ui/overlays/refitModel';
import { createDebriefFixture, createHudFixture, createMockActions, createPilotHudFixture } from './hudFixture';
import { decodePng, isForbiddenMagenta } from './pngTestUtil';

const ROOT = resolve(process.cwd());
const UI_ASSETS = resolve(ROOT, 'assets/ui');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function srgbToOklab(r8: number, g8: number, b8: number): readonly [number, number, number] {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const r = lin(r8), g = lin(g8), b = lin(b8);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

const mounted: { root: Root; el: HTMLElement }[] = [];
function mount(node: React.ReactElement): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => { root.render(node); });
  mounted.push({ root, el });
  return el;
}

function makeRefitOffer(): RefitOfferState {
  const overhaulOptions = [0, 1, 2].map((f) => WEAPON_FAMILIES_BY_WEAPON.wpn_flamer[f]!.cards[0]);
  return {
    active: true,
    deferredCrateCount: 1,
    sectorIndex: 1,
    pickIndex: 1,
    pilots: [
      {
        slotQueue: ['overhaul', 'module', 'crate_module'],
        slotIndex: 0,
        overhaulOptions,
        moduleOptions: [],
        moduleRerollCount: 0,
        pendingSwapModuleId: null,
      },
      {
        slotQueue: [],
        slotIndex: 0,
        overhaulOptions: [],
        moduleOptions: [],
        moduleRerollCount: 0,
        pendingSwapModuleId: null,
      },
    ],
  };
}

const makeCoopDebrief = (): DebriefSummarySnapshot =>
  createDebriefFixture({
    mode: 'coop',
    campaignMode: 'classic',
    hasReplay: false,
    sectorId: 'classic_s2',
    sectorIndex: 1,
    sectorName: 'Swamp & Harbor Base',
    bossesCleared: ['boss_c2_gantry'],
    weapons: ['wpn_flamer', 'wpn_spread'],
    builds: [
      { pilot: 0, weaponId: 'wpn_flamer', weaponLevel: 4, upgradeMask: 0, overhauls: [], modules: [] },
      { pilot: 1, weaponId: 'wpn_spread', weaponLevel: 4, upgradeMask: 0, overhauls: [], modules: [] },
    ],
    highScores: [],
    sectorClearTicks: [],
    bestSectorTicks: null,
    threatBadgesLit: 1,
  });

afterEach(() => {
  while (mounted.length > 0) {
    const m = mounted.pop()!;
    act(() => { m.root.unmount(); });
    m.el.remove();
  }
  window.history.replaceState({}, '', '/');
});

describe('v0.8 UI polish assets (task p6)', () => {
  const NEW_ASSETS = [
    ['hazard.png', 16, 16],
    ['life-p2.png', 15, 14],
    ['wing-speaker.png', 144, 52],
    ['wing-avionics.png', 144, 58],
    ['wing-plaque-wpn_flamer.png', 144, 56],
    ['wing-plaque-wpn_spread.png', 144, 56],
    ['wing-plaque-wpn_beam.png', 144, 56],
    ['wing-plaque-wpn_seeker.png', 144, 56],
    ['wing-plaque-wpn_flame.png', 144, 56],
    ['wing-plaque-wpn_chakram.png', 144, 56],
  ] as const;

  it('has exact dimensions, opaque pixels, and zero forbidden magenta pixels', () => {
    for (const [name, w, h] of NEW_ASSETS) {
      const im = decodePng(resolve(UI_ASSETS, name));
      expect(im.width, `${name} width`).toBe(w);
      expect(im.height, `${name} height`).toBe(h);
      let opaque = 0, mag = 0;
      for (let i = 0; i < w * h; i++) {
        if (im.data[i * 4 + 3]! < 255) continue;
        opaque++;
        if (isForbiddenMagenta(im.data[i * 4]!, im.data[i * 4 + 1]!, im.data[i * 4 + 2]!)) mag++;
      }
      expect(opaque, `${name} opaque pixels`).toBeGreaterThan(20);
      expect(mag, `${name} forbidden magenta`).toBe(0);
    }
  });

  it('desaturates hazard.png stripes below 0.55 saturation so they do not compete with the playfield', () => {
    const im = decodePng(resolve(UI_ASSETS, 'hazard.png'));
    let maxSat = 0;
    for (let i = 0; i < im.width * im.height; i++) {
      const r = im.data[i * 4]! / 255, g = im.data[i * 4 + 1]! / 255, b = im.data[i * 4 + 2]! / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx > 0.35) maxSat = Math.max(maxSat, (mx - mn) / mx);
    }
    expect(maxSat).toBeLessThan(0.55);
  });

  it('ships bespoke 144x56 aircraft squadron plaques with binary alpha, #0b0d1a border, and valid manifest', () => {
    const manifest = JSON.parse(readFileSync(resolve(UI_ASSETS, 'wing-plaques.manifest.json'), 'utf8')) as {
      dimensions: { width: number; height: number };
      plaques: Array<{
        weaponId: string;
        output: string;
        width: number;
        height: number;
        forbiddenMagenta: number;
        semiAlphaPixels: number;
        outputSha256: string;
      }>;
    };
    const expectedWeapons = WEAPON_PLANE_ORDER;
    expect(manifest.dimensions).toEqual({ width: 144, height: 56 });
    expect(manifest.plaques.map((p) => p.weaponId).sort()).toEqual([...expectedWeapons].sort());
    expect(new Set(manifest.plaques.map((p) => p.outputSha256)).size).toBe(expectedWeapons.length);

    for (const weaponId of expectedWeapons) {
      const entry = manifest.plaques.find((p) => p.weaponId === weaponId);
      expect(entry?.forbiddenMagenta, `${weaponId} manifest magenta`).toBe(0);
      expect(entry?.semiAlphaPixels, `${weaponId} manifest semiAlpha`).toBe(0);
      const im = decodePng(resolve(UI_ASSETS, `wing-plaque-${weaponId}.png`));
      expect(im.width).toBe(144);
      expect(im.height).toBe(56);
      let semi = 0;
      for (let i = 0; i < im.width * im.height; i++) {
        const a = im.data[i * 4 + 3]!;
        if (a !== 255) semi++;
      }
      expect(semi, `${weaponId} full opaque binary alpha`).toBe(0);
      // Verify crisp 1px #0b0d1a outer cabinet border on all 4 edges
      const borderSamples: readonly (readonly [number, number])[] = [
        [0, 0], [143, 0], [0, 55], [143, 55], [72, 0], [72, 55], [0, 28], [143, 28],
      ];
      for (const [x, y] of borderSamples) {
        const o = (y * im.width + x) * 4;
        expect([im.data[o], im.data[o + 1], im.data[o + 2]], `${weaponId} border (${x},${y})`).toEqual([0x0b, 0x0d, 0x1a]);
      }
    }
  });

  it('renders every opaque row of each source plane extract cleanly inside its wing plaque bay without bottom clipping', () => {
    const BAY_X0 = 7, BAY_X1 = 89, BAY_Y0 = 6, BAY_Y1 = 49;
    const expectedWeapons = WEAPON_PLANE_ORDER;

    for (const weaponId of expectedWeapons) {
      const plane = decodePng(resolve(UI_ASSETS, `title/planes/${weaponId}_p1.png`));
      const plaque = decodePng(resolve(UI_ASSETS, `wing-plaque-${weaponId}.png`));

      let px0 = plane.width, py0 = plane.height, px1 = -1, py1 = -1;
      for (let y = 0; y < plane.height; y++) {
        for (let x = 0; x < plane.width; x++) {
          if (plane.data[(y * plane.width + x) * 4 + 3] === 255) {
            if (x < px0) px0 = x;
            if (y < py0) py0 = y;
            if (x > px1) px1 = x;
            if (y > py1) py1 = y;
          }
        }
      }
      const pw = px1 - px0 + 1;
      const ph = py1 - py0 + 1;
      const dstX = Math.round(48 - pw / 2);
      const dstY = Math.max(BAY_Y0, Math.min(BAY_Y1 - ph + 1, Math.floor(28 - ph / 2)));

      expect(dstX, `${weaponId} left bound inside bay`).toBeGreaterThanOrEqual(BAY_X0);
      expect(dstX + pw - 1, `${weaponId} right bound inside bay`).toBeLessThanOrEqual(BAY_X1);
      expect(dstY, `${weaponId} top bound inside bay`).toBeGreaterThanOrEqual(BAY_Y0);
      expect(dstY + ph - 1, `${weaponId} bottom bound inside bay (no clipping)`).toBeLessThanOrEqual(BAY_Y1);

      for (let y = 0; y < ph; y++) {
        let rowPixels = 0;
        let rowMatched = 0;
        for (let x = 0; x < pw; x++) {
          const si = ((py0 + y) * plane.width + (px0 + x)) * 4;
          if (plane.data[si + 3] !== 255) continue;
          rowPixels++;
          const di = ((dstY + y) * plaque.width + (dstX + x)) * 4;
          if (
            plaque.data[di] === plane.data[si]
            && plaque.data[di + 1] === plane.data[si + 1]
            && plaque.data[di + 2] === plane.data[si + 2]
          ) {
            rowMatched++;
          }
        }
        if (rowPixels > 0) {
          expect(rowMatched, `${weaponId} plaque preserves opaque row ${y}/${ph - 1} (dy=${dstY + y})`).toBe(rowPixels);
        }
      }
    }
  });

  it('ships bespoke 56x38 3/4 Flight Deck portraits (+ P2 recolors) locked to units.json with 0 semi-alpha, 0 magenta, 0 orphans', () => {
    const units = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/units.json'), 'utf8')) as Record<string, unknown>;
    const allowedHex = new Set<string>([(units.shared as { outline: string }).outline.toLowerCase()]);
    for (const v of Object.values(units)) if (Array.isArray(v)) for (const c of v as string[]) allowedHex.add(c.toLowerCase());

    const portraitsDir = resolve(UI_ASSETS, 'portraits');
    const manifest = JSON.parse(readFileSync(resolve(portraitsDir, 'portraits.manifest.json'), 'utf8')) as {
      dimensions: { width: number; height: number };
      maxColors: number;
      portraits: Array<{
        weaponId: string;
        p1: string;
        p2: string;
        width: number;
        height: number;
        p1Colors: number;
        p2Colors: number;
        semiAlphaPixels: number;
        forbiddenMagenta: number;
        orphans: number;
      }>;
    };
    const expectedWeapons = WEAPON_PLANE_ORDER;
    expect(manifest.dimensions).toEqual({ width: 56, height: 38 });
    expect(manifest.maxColors).toBeLessThanOrEqual(32);
    expect(manifest.portraits.map((p) => p.weaponId).sort()).toEqual([...expectedWeapons].sort());

    const toHex = (r: number, g: number, b: number) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
    for (const weaponId of expectedWeapons) {
      const entry = manifest.portraits.find((p) => p.weaponId === weaponId)!;
      expect(entry).toBeDefined();
      const im1 = decodePng(resolve(portraitsDir, entry.p1));
      const im2 = decodePng(resolve(portraitsDir, entry.p2));
      expect([im1.width, im1.height]).toEqual([56, 38]);
      expect([im2.width, im2.height]).toEqual([56, 38]);

      let alphaDiff = 0;
      let sumDe = 0, opaquePx = 0;
      for (let i = 0; i < 56 * 38; i++) {
        const o = i * 4;
        const a1 = im1.data[o + 3]! > 0;
        const a2 = im2.data[o + 3]! > 0;
        if (a1 !== a2) alphaDiff++;
        if (a1 && a2) {
          const lab1 = srgbToOklab(im1.data[o]!, im1.data[o + 1]!, im1.data[o + 2]!);
          const lab2 = srgbToOklab(im2.data[o]!, im2.data[o + 1]!, im2.data[o + 2]!);
          sumDe += Math.hypot(lab1[0] - lab2[0], lab1[1] - lab2[1], lab1[2] - lab2[2]) * 100;
          opaquePx++;
        }
      }
      expect(alphaDiff, `${weaponId} P1/P2 hangar alpha parity`).toBe(0);
      expect(sumDe / Math.max(1, opaquePx), `${weaponId} P1↔P2 portrait mean OKLab ΔE`).toBeGreaterThanOrEqual(9.0);

      for (const [label, im, forbidBlue] of [
        [entry.p1, im1, weaponId === 'wpn_flame'],
        [entry.p2, im2, false],
      ] as const) {
        const cols = new Set<string>();
        let semi = 0, mag = 0, orphans = 0;
        for (let y = 0; y < im.height; y++) {
          for (let x = 0; x < im.width; x++) {
            const o = (y * im.width + x) * 4;
            const a = im.data[o + 3]!;
            if (a === 0) continue;
            if (a !== 255) semi++;
            const r = im.data[o]!, g = im.data[o + 1]!, b = im.data[o + 2]!;
            const hx = toHex(r, g, b);
            cols.add(hx);
            if (isForbiddenMagenta(r, g, b)) mag++;
            if (forbidBlue) expect(b > r + 24 && b > g + 16, `${label} forbidden cobalt/blue ${hx}`).toBe(false);
            let same = false, opNb = 0;
            for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
              const nx = x + dx, ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= im.width || ny >= im.height) continue;
              const no = (ny * im.width + nx) * 4;
              if (im.data[no + 3]! === 0) continue;
              opNb++;
              if (im.data[no] === r && im.data[no + 1] === g && im.data[no + 2] === b) same = true;
            }
            if (!same && opNb > 0) orphans++;
          }
        }
        expect(cols.size, `${label} color count`).toBeLessThanOrEqual(32);
        expect([...cols].filter((c) => !allowedHex.has(c)), `${label} stray colors`).toEqual([]);
        expect(semi, `${label} semi-alpha`).toBe(0);
        expect(mag, `${label} magenta`).toBe(0);
        expect(orphans, `${label} 4-connected orphans`).toBe(0);
      }
    }
  });
});

describe('v0.8 UI polish (task p6)', () => {
  it('mounts wing cabinets, header REACH tags, Refit Bay icons, and Debrief plane sprites with zero focus drift', () => {
    window.history.replaceState({}, '', '/');
    const snap = createHudFixture({ screen: 'combat' });
    const frame = mount(createElement(CombatFrame, { snapshot: snap, actions: createMockActions(), canvasMountRef: createRef<HTMLDivElement>() }));
    const leftCab = frame.querySelector('[data-testid="v8-wing-cabinet-left"]');
    const rightCab = frame.querySelector('[data-testid="v8-wing-cabinet-right"]');
    expect(leftCab?.getAttribute('aria-hidden')).toBe('true');
    expect(rightCab?.getAttribute('aria-hidden')).toBe('true');
    expect(leftCab?.querySelectorAll('button, a, [tabindex]').length).toBe(0);
    expect(rightCab?.querySelectorAll('button, a, [tabindex]').length).toBe(0);

    const fd = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions: createMockActions() }));
    for (const id of WEAPON_PLANE_ORDER) {
      const rch = fd.querySelector(`[data-testid="plane-reach-${id}"]`);
      expect(rch?.textContent).toMatch(/^REACH \d+%$/);
      const bay = fd.querySelector(`[data-testid="plane-sprite-${id}"]`);
      const portraitImg = bay?.querySelector('img.is-deck-portrait.is-primary') as HTMLImageElement | null;
      expect(portraitImg?.getAttribute('src')).toBe(v8DeckPortraitUrl(id, 'p1'));
      expect(portraitImg?.getAttribute('src')).toContain(`portrait_${id}.png`);
      expect(portraitImg?.getAttribute('width')).toBe('56');
      expect(portraitImg?.getAttribute('height')).toBe('38');
    }

    const rb = mount(createElement(DraftPickerOverlay, {
      offer: makeRefitOffer(),
      pilots: [{ weaponId: 'wpn_flamer', upgradeMask: 0, modules: [], moduleMask: 0, moduleRerollsRemaining: 1, status: 'Alive', combatStats: previewPilotStats('wpn_flamer', []) }, null],
      onDraftAction: vi.fn(),
    }));
    expect(rb.querySelectorAll('.fs-v8-rb-icon').length).toBe(3);
    expect(rb.querySelectorAll('.fs-v8-rb-delta').length).toBe(3);

    const deb = mount(createElement(DebriefOverlay, { snapshot: createHudFixture({ mode: 'coop', debrief: makeCoopDebrief() }), actions: createMockActions() }));
    expect(deb.querySelectorAll('.fs-v8-debrief-plane').length).toBe(2);
  });

  it('mounts the active aircraft bespoke Squadron Plaque and reacts live LEDs to capacitor & boss state', () => {
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const snap = createHudFixture({
        screen: 'combat',
        pilots: [
          createPilotHudFixture(0, { weaponId, capacitorPercent: 40, shieldCharges: 1 }),
          createPilotHudFixture(1),
        ],
      });
      const frame = mount(createElement(CombatFrame, { snapshot: snap, actions: createMockActions(), canvasMountRef: createRef<HTMLDivElement>() }));
      const leftCab = frame.querySelector('[data-testid="v8-wing-cabinet-left"]');
      const plaque = leftCab?.querySelector('[data-testid="v8-wing-plaque"]');
      const img = plaque?.querySelector('img.is-plaque') as HTMLImageElement | null;
      expect(plaque?.getAttribute('data-weapon')).toBe(weaponId);
      expect(plaque?.getAttribute('data-cap-ready')).toBe('false');
      expect(plaque?.getAttribute('data-boss-alert')).toBe('false');
      expect(img?.getAttribute('src')).toBe(WING_PLAQUE_URLS[weaponId]);
      expect(img?.getAttribute('src')).toContain(`wing-plaque-${weaponId}.png`);
      expect(img?.getAttribute('width')).toBe('144');
      expect(img?.getAttribute('height')).toBe('56');
      expect(leftCab?.querySelectorAll('button, a, [tabindex]').length).toBe(0);
    }

    const chargedBossSnap = createHudFixture({
      screen: 'combat',
      pilots: [
        createPilotHudFixture(0, { weaponId: 'wpn_beam', capacitorPercent: 100, shieldCharges: 1 }),
        createPilotHudFixture(1),
      ],
      boss: {
        ...createHudFixture().boss,
        active: true,
        bossId: 'boss_c2_gantry',
      },
    });
    const hotFrame = mount(createElement(CombatFrame, { snapshot: chargedBossSnap, actions: createMockActions(), canvasMountRef: createRef<HTMLDivElement>() }));
    const hotPlaque = hotFrame.querySelector('[data-testid="v8-wing-plaque"]');
    expect(hotPlaque?.getAttribute('data-weapon')).toBe('wpn_beam');
    expect(hotPlaque?.getAttribute('data-cap-ready')).toBe('true');
    expect(hotPlaque?.getAttribute('data-boss-alert')).toBe('true');
    expect(hotPlaque?.querySelector('.fs-v8-plaque-led.is-cap.is-on')).not.toBeNull();
    expect(hotPlaque?.querySelector('.fs-v8-plaque-led.is-shield.is-on')).not.toBeNull();
    expect(hotPlaque?.querySelector('.fs-v8-plaque-led.is-boss-led.is-alert')).not.toBeNull();

    // Capacitor lockout suppresses cap-ready even when capacitorPercent === 100
    const lockoutSnap = createHudFixture({
      screen: 'combat',
      pilots: [
        createPilotHudFixture(0, { weaponId: 'wpn_beam', capacitorPercent: 100, capacitorLockoutTicks: 90, shieldCharges: 0 }),
        createPilotHudFixture(1),
      ],
    });
    const lockoutFrame = mount(createElement(CombatFrame, { snapshot: lockoutSnap, actions: createMockActions(), canvasMountRef: createRef<HTMLDivElement>() }));
    const lockoutPlaque = lockoutFrame.querySelector('[data-testid="v8-wing-plaque"]');
    expect(lockoutPlaque?.getAttribute('data-cap-ready')).toBe('false');
    expect(lockoutPlaque?.querySelector('.fs-v8-plaque-led.is-cap.is-locked')).not.toBeNull();
  });
});
