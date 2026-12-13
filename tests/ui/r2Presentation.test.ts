// @vitest-environment jsdom
// Fire Sharker (Round 2 Shard R2-1C) — Tests for M2-style 16:9 cabinet bezel murals,
// illustrated Victory / Game Over debrief ending plates, and all 16 Boss WARNING! tactical dossiers.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DebriefSummarySnapshot, GameActions } from '@app/hudStore';
import type { BossId } from '@content/types';
import { CombatFrame } from '@ui/hud/CombatFrame';
import { BOSS_DOSSIER_URLS, type BossDossierId } from '@ui/hud/V8WingCabinet';
import { DEBRIEF_ENDING_URLS, DebriefOverlay } from '@ui/overlays/DebriefOverlay';
import { createHudFixture } from './hudFixture';

const ROOT = resolve(process.cwd());
const UI_DIR = resolve(ROOT, 'assets/ui');
const R2_CSS = readFileSync(resolve(ROOT, 'src/ui/styles/r2Presentation.css'), 'utf8');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function sha256File(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function decodePng(filePath: string): { width: number; height: number; data: Uint8Array } {
  const buf = readFileSync(filePath);
  let width = 0, height = 0, colorType = 6;
  const idats: Buffer[] = [];
  let off = 8;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const payload = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = payload.readUInt32BE(0);
      height = payload.readUInt32BE(4);
      colorType = payload[9]!;
    } else if (type === 'IDAT') idats.push(payload);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idats));
  const recon = new Uint8Array(height * stride);
  const paeth = (a: number, b: number, c: number): number => {
    const p = a + b - c;
    const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[rowIn + x]!;
      const left = x >= bpp ? recon[rowOut + x - bpp]! : 0;
      const up = y > 0 ? recon[rowOut - stride + x]! : 0;
      const upLeft = y > 0 && x >= bpp ? recon[rowOut - stride + x - bpp]! : 0;
      let out = val;
      if (filter === 1) out = (val + left) & 255;
      else if (filter === 2) out = (val + up) & 255;
      else if (filter === 3) out = (val + ((left + up) >> 1)) & 255;
      else if (filter === 4) out = (val + paeth(left, up, upLeft)) & 255;
      recon[rowOut + x] = out;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = recon[i * bpp]!;
    data[i * 4 + 1] = recon[i * bpp + 1]!;
    data[i * 4 + 2] = recon[i * bpp + 2]!;
    data[i * 4 + 3] = bpp === 4 ? recon[i * bpp + 3]! : 255;
  }
  return { width, height, data };
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function isForbiddenMagenta(r: number, g: number, b: number): boolean {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  if (h < 0) h += 360;
  const s = max === 0 ? 0 : d / max;
  return h >= 280 && h <= 340 && s > 0.55 && max > 0.55;
}

function inspectImage(filePath: string) {
  const img = decodePng(filePath);
  const colors = new Set<string>();
  let semiAlpha = 0;
  let magenta = 0;
  let sum709 = 0;
  let sum601 = 0;
  const total = img.width * img.height;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const r = img.data[o]!, g = img.data[o + 1]!, b = img.data[o + 2]!, a = img.data[o + 3]!;
    if (a !== 0 && a !== 255) semiAlpha++;
    if (a === 255) {
      colors.add(rgbToHex(r, g, b));
      if (isForbiddenMagenta(r, g, b)) magenta++;
      sum709 += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      sum601 += (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    }
  }
  return {
    ...img,
    uniqueColors: colors.size,
    colors,
    semiAlpha,
    magenta,
    meanLuma709: sum709 / total,
    meanLuma601: sum601 / total,
  };
}

function loadTitlePalette(): Set<string> {
  const raw = JSON.parse(readFileSync(resolve(UI_DIR, 'title/palette.json'), 'utf8')) as {
    groups: Record<string, string[]>;
  };
  const set = new Set<string>();
  for (const list of Object.values(raw.groups)) {
    for (const h of list) set.add(h.toLowerCase());
  }
  return set;
}

function loadUnitsPalette(): Set<string> {
  const raw = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/units.json'), 'utf8')) as Record<string, unknown>;
  const set = new Set<string>(['#0b0d1a']);
  for (const v of Object.values(raw)) {
    if (Array.isArray(v)) for (const h of v) if (typeof h === 'string') set.add(h.toLowerCase());
  }
  return set;
}

const ALL_15_BOSS_IDS: readonly BossId[] = [
  'boss_s1_colossus',
  'boss_s2_dreadnought',
  'boss_s3_rail_fortress',
  'boss_s4_twin_leviathan',
  'boss_s5_cryo_carrier',
  'boss_s6_otakebi',
  'boss_s7_magma_behemoth',
  'boss_s8_storm_kraken',
  'boss_s9_aegis_monolith',
  'boss_s10_crimson_sovereign',
  'boss_c2_gantry',
  'boss_c3_battleship',
  'boss_c4_rail_dome',
  'boss_c5_hover_tank',
  'boss_c6_super_bomber',
  'boss_c7_bomber_trio',
  'boss_c8_carrier',
  'boss_c9_hovercraft_trio',
  'boss_c10_mega_fortress',
];

const ALL_16_DOSSIER_IDS: readonly BossDossierId[] = [...ALL_15_BOSS_IDS, 'boss_c1_heavy_tank'];

const mounted: { root: Root; el: HTMLElement }[] = [];
function mount(node: React.ReactElement): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => { root.render(node); });
  mounted.push({ root, el });
  return el;
}

function mockActions(): GameActions {
  return {
    startSortie: vi.fn(),
    resumeCheckpoint: vi.fn(),
    discardCheckpoint: vi.fn(),
    setCoopMode: vi.fn(),
    setCampaignMode: vi.fn(),
    setArcadePureDefault: vi.fn(),
    swapCoopInputSources: vi.fn(),
    dismissUpgradeNotice: vi.fn(),
    playUiCue: vi.fn(),
    setSetting: vi.fn(),
    resetSettings: vi.fn(),
    setPaused: vi.fn(),
    toggleFullscreen: vi.fn(),
    retrySectorLoad: vi.fn(),
    continueWithDegradedAssets: vi.fn(),
    openTitle: vi.fn(),
    restartSortie: vi.fn(),
    downloadReplay: vi.fn(),
  } as unknown as GameActions;
}

function makeDebrief(patch: Partial<DebriefSummarySnapshot> = {}): DebriefSummarySnapshot {
  return {
    outcome: 'victory',
    mode: 'solo',
    campaignMode: 'core',
    runKind: 'campaign',
    arcadePure: false,
    threatRank: 0,
    sortieSelection: { kind: 'campaign', threatRank: 0 },
    tick: 3600,
    score: 42_000,
    finalStateHash: 0x12345678,
    bossDefeated: true,
    bossTimedOut: false,
    bossFullDismantled: true,
    sectorNoHit: true,
    trueClear: false,
    hasReplay: false,
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    sectorName: 'Emerald Foothills',
    kills: 87,
    grazes: 140,
    maxMedalChainBps: 12_500,
    peakWeaponLevel: 6,
    fullDismantles: 1,
    bossesCleared: ['boss_s1_colossus'],
    weapons: ['wpn_flamer', null],
    builds: [{ pilot: 0, weaponId: 'wpn_flamer', weaponLevel: 6, upgradeMask: 0, overhauls: [], modules: [] }],
    highScoreRank: 1,
    highScores: [],
    sectorClearTicks: [],
    bestSectorTicks: null,
    campaignTicks: null,
    bestCampaignTicks: null,
    threatBadgesLit: 1,
    newThreatBadge: false,
    rewardsBanked: true,
    ...patch,
  };
}

afterEach(() => {
  while (mounted.length > 0) {
    const m = mounted.pop()!;
    act(() => { m.root.unmount(); });
    m.el.remove();
  }
});

describe('R2-1C assets: bezels, debrief endings, and 16 boss dossier portraits', () => {
  it('ships 4 dark 184x360 arcade bezel murals with <= 28 colors, mean luminance <= 0.18, 0 semi-alpha, 0 magenta', () => {
    const manifest = JSON.parse(readFileSync(resolve(UI_DIR, 'bezel/bezel.manifest.json'), 'utf8')) as {
      dimensions: { width: number; height: number };
      maxColors: number;
      maxMeanLuminance: number;
      bezels: Array<{ id: string; output: string; source: string; outputSha256: string }>;
    };
    expect(manifest.dimensions).toEqual({ width: 184, height: 360 });
    expect(manifest.bezels.map((b) => b.id).sort()).toEqual([
      'bezel_classic_left',
      'bezel_classic_right',
      'bezel_core_left',
      'bezel_core_right',
    ]);
    expect(new Set(manifest.bezels.map((b) => b.outputSha256)).size).toBe(4);

    for (const entry of manifest.bezels) {
      expect(existsSync(resolve(ROOT, entry.source)), `${entry.id} source exists`).toBe(true);
      const info = inspectImage(resolve(ROOT, entry.output));
      expect(info.width).toBe(184);
      expect(info.height).toBe(360);
      expect(info.semiAlpha).toBe(0);
      expect(info.magenta).toBe(0);
      expect(info.uniqueColors).toBeLessThanOrEqual(28);
      expect(info.meanLuma709, `${entry.id} luma709`).toBeLessThanOrEqual(0.18);
      expect(info.meanLuma601, `${entry.id} luma601`).toBeLessThanOrEqual(0.18);
    }
  });

  it('ships 240x68 Victory & Game Over ending plates locked strictly to title palette.json (<= 36 colors, 0 magenta)', () => {
    const titlePalette = loadTitlePalette();
    const manifest = JSON.parse(readFileSync(resolve(UI_DIR, 'debrief/endings.manifest.json'), 'utf8')) as {
      dimensions: { width: number; height: number };
      endings: Array<{ id: string; output: string; source: string; outputSha256: string }>;
    };
    expect(manifest.dimensions).toEqual({ width: 240, height: 68 });
    expect(manifest.endings.map((e) => e.id).sort()).toEqual(['ending_gameover', 'ending_victory']);
    expect(new Set(manifest.endings.map((e) => e.outputSha256)).size).toBe(2);

    for (const entry of manifest.endings) {
      expect(existsSync(resolve(ROOT, entry.source)), `${entry.id} source exists`).toBe(true);
      const info = inspectImage(resolve(ROOT, entry.output));
      expect(info.width).toBe(240);
      expect(info.height).toBe(68);
      expect(info.semiAlpha).toBe(0);
      expect(info.magenta).toBe(0);
      expect(info.uniqueColors).toBeLessThanOrEqual(36);
      for (const hex of info.colors) {
        expect(titlePalette.has(hex), `${entry.id} color ${hex} in title palette`).toBe(true);
      }
    }
  });

  it('ships all 20 bespoke 64x40 boss tactical dossier portraits locked strictly to units.json (<= 24 colors, #0b0d1a border)', () => {
    const unitsPalette = loadUnitsPalette();
    const manifest = JSON.parse(readFileSync(resolve(UI_DIR, 'bosses/dossiers.manifest.json'), 'utf8')) as {
      dimensions: { width: number; height: number };
      count: number;
      dossiers: Array<{
        bossId: string;
        output: string;
        source: string;
        sourceSha256: string;
        outputSha256: string;
        orphans: number;
        tinyCompFrac: number;
        tinyPxFrac: number;
      }>;
    };
    expect(manifest.dimensions).toEqual({ width: 64, height: 40 });
    expect(manifest.count).toBe(20);
    expect(manifest.dossiers.map((d) => d.bossId).sort()).toEqual([...ALL_16_DOSSIER_IDS].sort());
    expect(new Set(manifest.dossiers.map((d) => d.outputSha256)).size).toBe(20);

    for (const entry of manifest.dossiers) {
      const sourcePath = resolve(ROOT, entry.source);
      const outputPath = resolve(ROOT, entry.output);
      expect(existsSync(sourcePath), `${entry.bossId} source exists`).toBe(true);
      expect(sha256File(sourcePath), `${entry.bossId} sourceSha256 matches disk`).toBe(entry.sourceSha256);
      expect(sha256File(outputPath), `${entry.bossId} outputSha256 matches disk`).toBe(entry.outputSha256);
      expect(entry.orphans, `${entry.bossId} orphans`).toBe(0);
      expect(entry.tinyCompFrac, `${entry.bossId} tinyCompFrac <= 0.35`).toBeLessThanOrEqual(0.35);
      expect(entry.tinyPxFrac, `${entry.bossId} tinyPxFrac <= 0.08`).toBeLessThanOrEqual(0.08);
      const info = inspectImage(outputPath);
      expect(info.width).toBe(64);
      expect(info.height).toBe(40);
      expect(info.semiAlpha).toBe(0);
      expect(info.magenta).toBe(0);
      expect(info.uniqueColors).toBeLessThanOrEqual(24);
      for (const hex of info.colors) {
        expect(unitsPalette.has(hex), `${entry.bossId} color ${hex} in units.json`).toBe(true);
      }
      // Crisp 1px #0b0d1a outer border on all 4 corners
      for (const [x, y] of [[0, 0], [63, 0], [0, 39], [63, 39]] as const) {
        const o = (y * info.width + x) * 4;
        expect([info.data[o], info.data[o + 1], info.data[o + 2]]).toEqual([0x0b, 0x0d, 0x1a]);
      }
    }
  });
});

describe('R2-1C UI wiring: bezels, boss dossiers, and debrief ending plates', () => {
  it('sets data-campaign on CombatFrame and binds integer-scaled pixelated bezel murals + scrim in r2Presentation.css', () => {
    for (const campaignMode of ['core', 'classic'] as const) {
      const snap = createHudFixture({ screen: 'combat', campaignMode });
      const el = mount(createElement(CombatFrame, { snapshot: snap, actions: mockActions(), canvasMountRef: createRef<HTMLDivElement>() }));
      const frame = el.querySelector('[data-testid="combat-frame"]');
      expect(frame?.getAttribute('data-campaign')).toBe(campaignMode);
    }
    expect(R2_CSS).toContain("bezel_core_left.png");
    expect(R2_CSS).toContain("bezel_core_right.png");
    expect(R2_CSS).toContain("bezel_classic_left.png");
    expect(R2_CSS).toContain("bezel_classic_right.png");
    expect(R2_CSS).toContain('calc(184 * var(--px)) calc(360 * var(--px))');
    expect(R2_CSS).toContain('image-rendering: pixelated');
    expect(R2_CSS).toContain('.fs-wing::before');
  });

  it('transforms the left-wing Tactical Scope into the active Boss Dossier for all 16 bosses with zero playfield obstruction', () => {
    // Idle: Tactical Scope shown, no dossier
    const idleSnap = createHudFixture({ screen: 'combat' });
    const idleEl = mount(createElement(CombatFrame, { snapshot: idleSnap, actions: mockActions(), canvasMountRef: createRef<HTMLDivElement>() }));
    expect(idleEl.querySelector('[data-testid="v8-boss-dossier"]')).toBeNull();
    expect(idleEl.querySelector('.fs-v8-radar-scope')).not.toBeNull();

    // All 15 BossIds active or during warningBannerTicks
    for (const bossId of ALL_15_BOSS_IDS) {
      const snap = createHudFixture({
        screen: 'combat',
        boss: { ...createHudFixture().boss, active: false, warningBannerTicks: 90, bossId },
      });
      const el = mount(createElement(CombatFrame, { snapshot: snap, actions: mockActions(), canvasMountRef: createRef<HTMLDivElement>() }));
      const leftWing = el.querySelector('.fs-wing-left');
      const playfieldFrame = el.querySelector('.fs-playfield-frame');
      const dossier = leftWing?.querySelector('[data-testid="v8-boss-dossier"]');
      expect(dossier, `${bossId} mounted in left wing`).not.toBeNull();
      expect(playfieldFrame?.querySelector('[data-testid="v8-boss-dossier"]')).toBeNull();
      expect(dossier?.getAttribute('data-boss-id')).toBe(bossId);
      expect(dossier?.getAttribute('data-warning')).toBe('true');
      const img = dossier?.querySelector('img.fs-r2-dossier-img') as HTMLImageElement | null;
      expect(img?.getAttribute('src')).toBe(BOSS_DOSSIER_URLS[bossId]);
      expect(img?.getAttribute('width')).toBe('64');
      expect(img?.getAttribute('height')).toBe('40');
      expect(el.querySelector('[data-testid="v8-wing-cabinet-left"]')?.querySelectorAll('button, a, [tabindex]').length).toBe(0);
    }

    // 16th boss: Classic Stage 1 Heavy Super-Tank mini-boss caution
    const c1Snap = createHudFixture({
      screen: 'combat',
      campaignMode: 'classic',
      sectorId: 'classic_s1',
      banner: { kind: 'miniboss_caution', headline: 'CAUTION // ELITE UNIT', ticksRemaining: 120, totalTicks: 150 },
    });
    const c1El = mount(createElement(CombatFrame, { snapshot: c1Snap, actions: mockActions(), canvasMountRef: createRef<HTMLDivElement>() }));
    const c1Dossier = c1El.querySelector('[data-testid="v8-boss-dossier"]');
    expect(c1Dossier?.getAttribute('data-boss-id')).toBe('boss_c1_heavy_tank');
    expect((c1Dossier?.querySelector('img.fs-r2-dossier-img') as HTMLImageElement | null)?.getAttribute('src')).toBe(
      BOSS_DOSSIER_URLS.boss_c1_heavy_tank,
    );

    // Exact --px integer portrait scaling and reducedFlash non-blinking CSS contract
    expect(R2_CSS).toContain('width: calc(64 * var(--px));');
    expect(R2_CSS).toContain('height: calc(40 * var(--px));');
    expect(R2_CSS).toMatch(/\[data-reduced-flash='on'\][\s\S]*animation:\s*none\s*!important/);
  });

  it('mounts Victory & Game Over 240x68 ending plates inside .fs-debrief-head with zero height addition and preserves Boss Practice 3-stamp layout', () => {
    const vicEl = mount(createElement(DebriefOverlay, {
      snapshot: createHudFixture({
        screen: 'combat',
        debrief: makeDebrief({
          outcome: 'victory',
          sortieSelection: { kind: 'boss_practice', bossId: 'boss_s1_colossus', phase: 1, weaponLevel: 6 },
          threatRank: 1,
          bossFullDismantled: true,
          sectorNoHit: true,
          builds: [{
            pilot: 0,
            weaponId: 'wpn_flamer',
            weaponLevel: 6,
            upgradeMask: 0,
            overhauls: ['wu_flamer_hydra_1', 'wu_flamer_hydra_2', 'wu_flamer_hydra_3', 'wu_flamer_nova_1', 'wu_flamer_dragon_1'],
            modules: [
              'sys_hull_heavy_plating',
              'sys_hull_ram_prow',
              'sys_active_afterburner',
              'sys_tac_salvage_rig',
              'sys_warhead_demolition',
              'sys_focus_knife_edge',
              'sys_warhead_split_charges',
              'sys_focus_tractor',
            ],
          }],
        }),
      }),
      actions: mockActions(),
    }));
    const vicPlate = vicEl.querySelector('[data-testid="debrief-ending-plate"]');
    expect(vicPlate?.getAttribute('data-ending')).toBe('victory');
    expect(vicPlate?.getAttribute('aria-hidden')).toBe('true');
    const vicImg = vicPlate?.querySelector('img.fs-r2-ending-art') as HTMLImageElement | null;
    expect(vicImg?.getAttribute('src')).toBe(DEBRIEF_ENDING_URLS.victory);
    expect(vicImg?.getAttribute('width')).toBe('240');
    expect(vicImg?.getAttribute('height')).toBe('68');
    expect(vicEl.querySelector('.fs-debrief-head.has-ending-art .fs-r2-ending-scrim')).not.toBeNull();
    expect(vicEl.querySelectorAll('[data-testid^="debrief-stamp-"]').length).toBeGreaterThanOrEqual(3);
    expect(vicEl.querySelectorAll('[data-testid="debrief-overhaul"], [data-testid="debrief-module"]').length).toBe(13);

    const goEl = mount(createElement(DebriefOverlay, {
      snapshot: createHudFixture({
        screen: 'combat',
        debrief: makeDebrief({ outcome: 'game_over', bossDefeated: false, bossFullDismantled: false, sectorNoHit: false }),
      }),
      actions: mockActions(),
    }));
    const goPlate = goEl.querySelector('[data-testid="debrief-ending-plate"]');
    expect(goPlate?.getAttribute('data-ending')).toBe('gameover');
    expect((goPlate?.querySelector('img.fs-r2-ending-art') as HTMLImageElement | null)?.getAttribute('src')).toBe(
      DEBRIEF_ENDING_URLS.gameover,
    );

    // Suppress crash plate on player-chosen abort or non-victory Boss Practice
    const abortEl = mount(createElement(DebriefOverlay, {
      snapshot: createHudFixture({
        screen: 'combat',
        debrief: makeDebrief({ outcome: 'abort', bossDefeated: false, bossFullDismantled: false, sectorNoHit: false }),
      }),
      actions: mockActions(),
    }));
    expect(abortEl.querySelector('[data-testid="debrief-ending-plate"]')).toBeNull();

    const practiceFailEl = mount(createElement(DebriefOverlay, {
      snapshot: createHudFixture({
        screen: 'combat',
        debrief: makeDebrief({
          outcome: 'game_over',
          sortieSelection: { kind: 'boss_practice', bossId: 'boss_s1_colossus', phase: 1, weaponLevel: 6 },
          bossDefeated: false,
          bossFullDismantled: false,
          sectorNoHit: false,
        }),
      }),
      actions: mockActions(),
    }));
    expect(practiceFailEl.querySelector('[data-testid="debrief-ending-plate"]')).toBeNull();

    // Zero-height-impact absolute backdrop + exact integer --px sizing CSS contract
    expect(R2_CSS).toMatch(/\.fs-r2-ending-plate\s*\{[^}]*position:\s*absolute/);
    expect(R2_CSS).toContain('width: calc(240 * var(--px));');
    expect(R2_CSS).toContain('height: calc(68 * var(--px));');
    expect(R2_CSS).toMatch(/\.fs-r2-ending-scrim\s*\{[^}]*linear-gradient/);
  });
});
