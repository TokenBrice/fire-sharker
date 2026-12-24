// @vitest-environment jsdom
// Wave B verification: 45 bespoke Overhaul icons, 23 System Module icons, 4 Debrief Award Stamps
// (manifests, SHA-256 parity, binary alpha, 0 forbidden magenta, and React DOM wiring).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DebriefSummarySnapshot, GameActions } from '@app/hudStore';
import { SYSTEM_MODULE_ORDER, moduleMaskOf, type SystemModuleId } from '@content/systemModules';
import { WEAPON_FAMILIES_BY_WEAPON, WEAPON_UPGRADES, type WeaponUpgradeId } from '@content/weaponUpgrades';
import type { RefitOfferState } from '@content/v07SimTypes';
import { DraftPickerOverlay } from '@ui/overlays/DraftPickerOverlay';
import { DebriefOverlay } from '@ui/overlays/DebriefOverlay';
import {
  DEBRIEF_STAMP_ICONS,
  REFIT_MODULE_ICON_LEGACY_ID,
  REFIT_MODULE_ICONS,
  REFIT_MODULE_MINI_ICONS,
  REFIT_OVERHAUL_ICONS,
  debriefEarnedStamps,
} from '@ui/overlays/refitIcons';
import { previewPilotStats } from '@ui/overlays/refitModel';
import { createHudFixture } from './hudFixture';

const ROOT = resolve(process.cwd());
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
    campaignMode: 'classic',
    runKind: 'campaign',
    arcadePure: false,
    threatRank: 0,
    sortieSelection: { kind: 'campaign', threatRank: 0 },
    tick: 3600,
    score: 1000,
    finalStateHash: 0x12345678,
    bossDefeated: true,
    bossTimedOut: false,
    bossFullDismantled: false,
    sectorNoHit: false,
    trueClear: false,
    hasReplay: false,
    sectorId: 'classic_s2',
    sectorIndex: 1,
    sectorName: 'Swamp & Harbor Base',
    kills: 12,
    grazes: 4,
    maxMedalChainBps: 2000,
    peakWeaponLevel: 4,
    fullDismantles: 0,
    bossesCleared: ['boss_c2_gantry'],
    weapons: ['wpn_flamer', null],
    builds: [{ pilot: 0, weaponId: 'wpn_flamer', weaponLevel: 4, upgradeMask: 0, overhauls: [], modules: [] }],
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

describe('Wave B Refit Bay & Debrief NB3 assets', () => {
  it('ships 54 unique 28x28 Weapon Overhaul icons matching manifest SHA-256, binary alpha, and 0 forbidden magenta', () => {
    const manifest = JSON.parse(readFileSync(resolve(ROOT, 'assets/ui/refit/overhauls.manifest.json'), 'utf8')) as {
      icons: Array<{ id: string; output: string; width: number; height: number; outputSha256: string; forbiddenMagenta: number; semiAlphaPixels: number }>;
    };
    const ALL_UPGRADE_IDS = Object.keys(WEAPON_UPGRADES) as WeaponUpgradeId[];
    expect(manifest.icons.length).toBe(54);
    expect(new Set(manifest.icons.map((x) => x.id)).size).toBe(54);
    expect(new Set(manifest.icons.map((x) => x.outputSha256)).size).toBe(54);
    expect(new Set(Object.values(REFIT_OVERHAUL_ICONS)).size).toBe(54);
    // Refit v2: card ids moved while the art did not; every card maps 1:1 onto a manifest icon (closest existing art).
    const artIds = new Set<string>();

    for (const id of ALL_UPGRADE_IDS) {
      const art = /overhaul_(wu_[a-z0-9_]+)\.png/.exec(REFIT_OVERHAUL_ICONS[id])?.[1];
      expect(art, `${id} icon url`).toBeDefined();
      artIds.add(art!);
      const entry = manifest.icons.find((x) => x.id === art);
      expect(entry, `manifest entry for ${id} (art ${art})`).toBeDefined();
      const abs = resolve(ROOT, entry!.output);
      expect(sha256File(abs), `${id} SHA-256`).toBe(entry!.outputSha256);
      const im = decodePng(abs);
      expect(im.width).toBe(28);
      expect(im.height).toBe(28);
      let semi = 0, mag = 0;
      for (let i = 0; i < im.width * im.height; i++) {
        const a = im.data[i * 4 + 3]!;
        if (a !== 0 && a !== 255) semi++;
        if (a === 255 && isForbiddenMagenta(im.data[i * 4]!, im.data[i * 4 + 1]!, im.data[i * 4 + 2]!)) mag++;
      }
      expect(semi, `${id} semi-alpha`).toBe(0);
      expect(mag, `${id} magenta`).toBe(0);
    }
    expect(artIds.size).toBe(54);
  });

  it('maps the 23 Refit v2 Modules onto 23 distinct 28x28 + 16x16 icons matching manifest SHA-256, binary alpha, and 0 forbidden magenta', () => {
    const manifest = JSON.parse(readFileSync(resolve(ROOT, 'assets/ui/refit/modules.manifest.json'), 'utf8')) as {
      modules: Array<{ id: string; output: string; width: number; height: number; outputSha256: string; miniOutput: string; miniWidth: number; miniHeight: number; miniSha256: string }>;
    };
    expect(manifest.modules.length).toBe(23);
    expect(SYSTEM_MODULE_ORDER).toHaveLength(23);
    expect(Object.keys(REFIT_MODULE_ICON_LEGACY_ID).sort()).toEqual([...SYSTEM_MODULE_ORDER].sort());
    expect(new Set(Object.values(REFIT_MODULE_ICON_LEGACY_ID)).size).toBe(23);
    expect(new Set(Object.values(REFIT_MODULE_ICONS)).size).toBe(23);
    expect(new Set(Object.values(REFIT_MODULE_MINI_ICONS)).size).toBe(23);
    expect([...new Set(Object.values(REFIT_MODULE_ICON_LEGACY_ID))].sort()).toEqual(manifest.modules.map((x) => x.id).sort());
    // balance-v5: Vector Thrusters keeps its own v0.7 art on both the card and the SWAP drawer mini.
    expect(REFIT_MODULE_ICON_LEGACY_ID.sys_hull_vector_thrusters).toBe('sys_thruster_overdrive');
    expect(REFIT_MODULE_ICONS.sys_hull_vector_thrusters).toContain('mod_sys_thruster_overdrive.png');
    expect(REFIT_MODULE_MINI_ICONS.sys_hull_vector_thrusters).toContain('mod_mini_sys_thruster_overdrive.png');

    for (const [ordinal, id, bezelTheme] of [
      [18, 'sys_tac_sabot_core', 'utility'],
      [19, 'sys_focus_dive_planes', 'thrusters'],
      [20, 'sys_focus_flywheel', 'utility'],
      [21, 'sys_hull_breakaway', 'aegis'],
      [22, 'sys_warhead_reserve_pump', 'ordnance'],
    ] as const) {
      expect(REFIT_MODULE_ICON_LEGACY_ID[id]).toBe(id);
      expect(manifest.modules[ordinal]).toMatchObject({ id, ordinal, bezelTheme });
    }

    for (const id of SYSTEM_MODULE_ORDER) {
      const legacy = REFIT_MODULE_ICON_LEGACY_ID[id];
      const entry = manifest.modules.find((x) => x.id === legacy);
      expect(entry, `manifest entry for ${id} → ${legacy}`).toBeDefined();
      for (const [rel, expectedSha, expectedDim, url, prefix] of [
        [entry!.output, entry!.outputSha256, 28, REFIT_MODULE_ICONS[id], `mod_${legacy}.png`],
        [entry!.miniOutput, entry!.miniSha256, 16, REFIT_MODULE_MINI_ICONS[id], `mod_mini_${legacy}.png`],
      ] as const) {
        const abs = resolve(ROOT, rel);
        expect(sha256File(abs), `${rel} SHA-256`).toBe(expectedSha);
        const im = decodePng(abs);
        expect(im.width).toBe(expectedDim);
        expect(im.height).toBe(expectedDim);
        let semi = 0, mag = 0;
        for (let i = 0; i < im.width * im.height; i++) {
          const a = im.data[i * 4 + 3]!;
          if (a !== 0 && a !== 255) semi++;
          if (a === 255 && isForbiddenMagenta(im.data[i * 4]!, im.data[i * 4 + 1]!, im.data[i * 4 + 2]!)) mag++;
        }
        expect(semi, `${rel} semi-alpha`).toBe(0);
        expect(mag, `${rel} magenta`).toBe(0);
        expect(url).toContain(prefix);
      }
    }
  });

  it('ships 4 unique 36x36 Debrief Award Stamps matching manifest SHA-256, binary alpha, and 0 forbidden magenta', () => {
    const manifest = JSON.parse(readFileSync(resolve(ROOT, 'assets/ui/debrief/stamps.manifest.json'), 'utf8')) as {
      stamps: Array<{ kind: 'victory' | 'full_dismantle' | 'no_hit' | 'threat'; output: string; width: number; height: number; outputSha256: string }>;
    };
    expect(manifest.stamps.length).toBe(4);
    expect(new Set(manifest.stamps.map((x) => x.kind)).size).toBe(4);
    expect(new Set(manifest.stamps.map((x) => x.outputSha256)).size).toBe(4);

    for (const entry of manifest.stamps) {
      const abs = resolve(ROOT, entry.output);
      expect(sha256File(abs), `${entry.kind} SHA-256`).toBe(entry.outputSha256);
      const im = decodePng(abs);
      expect(im.width).toBe(36);
      expect(im.height).toBe(36);
      let semi = 0, mag = 0, opaque = 0;
      for (let i = 0; i < im.width * im.height; i++) {
        const a = im.data[i * 4 + 3]!;
        if (a !== 0 && a !== 255) semi++;
        if (a === 255) {
          opaque++;
          if (isForbiddenMagenta(im.data[i * 4]!, im.data[i * 4 + 1]!, im.data[i * 4 + 2]!)) mag++;
        }
      }
      expect(opaque).toBeGreaterThan(200);
      expect(semi, `${entry.kind} semi-alpha`).toBe(0);
      expect(mag, `${entry.kind} magenta`).toBe(0);
      expect(DEBRIEF_STAMP_ICONS[entry.kind]).toContain(`stamp_${entry.kind}.png`);
    }
  });
});

describe('Wave B UI wiring (Refit Bay & Debrief)', () => {
  it('renders bespoke per-upgrade Overhaul icons, per-module icons, and SWAP drawer bay icons', () => {
    const overhaulOpts = [0, 1, 2].map((f) => WEAPON_FAMILIES_BY_WEAPON.wpn_beam[f]!.cards[2]);
    const overhaulOffer: RefitOfferState = {
      active: true,
      deferredCrateCount: 0,
      sectorIndex: 3,
      pickIndex: 3,
      pilots: [
        { slotQueue: ['overhaul', 'module'], slotIndex: 0, overhaulOptions: overhaulOpts, moduleOptions: [], moduleRerollCount: 0, pendingSwapModuleId: null },
        { slotQueue: [], slotIndex: 0, overhaulOptions: [], moduleOptions: [], moduleRerollCount: 0, pendingSwapModuleId: null },
      ],
    };
    const pilot = {
      weaponId: 'wpn_beam' as const,
      upgradeMask: 0,
      modules: [] as readonly SystemModuleId[],
      moduleMask: 0,
      moduleRerollsRemaining: 1,
      status: 'Alive' as const,
      combatStats: previewPilotStats('wpn_beam', []),
    };
    const ov = mount(createElement(DraftPickerOverlay, { offer: overhaulOffer, pilots: [pilot, null], onDraftAction: vi.fn() }));
    const ovImgs = Array.from(ov.querySelectorAll('.fs-v8-rb-icon > img')) as HTMLImageElement[];
    expect(ovImgs.map((i) => i.getAttribute('data-icon-id'))).toEqual(overhaulOpts);
    ovImgs.forEach((img, idx) => {
      expect(img.getAttribute('src')).toContain(`overhaul_${overhaulOpts[idx]}.png`);
      expect(img.getAttribute('width')).toBe('28');
      expect(img.getAttribute('height')).toBe('28');
    });

    const modOpts: SystemModuleId[] = ['sys_hull_heavy_plating', 'sys_active_afterburner', 'sys_focus_knife_edge'];
    const modOffer: RefitOfferState = {
      ...overhaulOffer,
      pilots: [
        { slotQueue: ['overhaul', 'module'], slotIndex: 1, overhaulOptions: [], moduleOptions: modOpts, moduleRerollCount: 0, pendingSwapModuleId: null },
        overhaulOffer.pilots[1],
      ],
    };
    const mv = mount(createElement(DraftPickerOverlay, { offer: modOffer, pilots: [pilot, null], onDraftAction: vi.fn() }));
    const mvImgs = Array.from(mv.querySelectorAll('.fs-v8-rb-icon > img')) as HTMLImageElement[];
    expect(mvImgs.map((i) => i.getAttribute('data-icon-id'))).toEqual(modOpts);
    mvImgs.forEach((img, idx) => expect(img.getAttribute('src')).toContain(`mod_${REFIT_MODULE_ICON_LEGACY_ID[modOpts[idx]!]}.png`));

    const fullMods: SystemModuleId[] = ['sys_active_afterburner', 'sys_focus_strafe_rails', 'sys_focus_knife_edge', 'sys_focus_tractor', 'sys_hull_heavy_plating', 'sys_hull_reactive_armor'];
    const incoming: SystemModuleId = 'sys_tac_gold_rush';
    const swapOffer: RefitOfferState = {
      ...overhaulOffer,
      pilots: [
        { slotQueue: ['overhaul', 'module'], slotIndex: 1, overhaulOptions: [], moduleOptions: [incoming, 'sys_warhead_split_charges', 'sys_tac_point_defense'], moduleRerollCount: 0, pendingSwapModuleId: incoming },
        overhaulOffer.pilots[1],
      ],
    };
    const fullPilot = { ...pilot, modules: fullMods, moduleMask: moduleMaskOf(fullMods), combatStats: previewPilotStats('wpn_beam', fullMods) };
    const sv = mount(createElement(DraftPickerOverlay, { offer: swapOffer, pilots: [fullPilot, null], onDraftAction: vi.fn() }));
    const inImg = sv.querySelector('.fs-v8-rb-swap-icon > img') as HTMLImageElement | null;
    expect(inImg?.getAttribute('data-icon-id')).toBe(incoming);
    expect(inImg?.getAttribute('src')).toContain(`mod_mini_${REFIT_MODULE_ICON_LEGACY_ID[incoming]}.png`);
    expect(inImg?.getAttribute('width')).toBe('16');
    expect(inImg?.getAttribute('height')).toBe('16');
    const bayImgs = Array.from(sv.querySelectorAll('.fs-v8-rb-bay-icon')) as HTMLImageElement[];
    expect(bayImgs.length).toBe(6);
    expect(bayImgs.map((i) => i.getAttribute('data-icon-id'))).toEqual(fullMods);
    bayImgs.forEach((img, idx) => expect(img.getAttribute('src')).toContain(`mod_mini_${REFIT_MODULE_ICON_LEGACY_ID[fullMods[idx]!]}.png`));

    // Partial SWAP (empty bay renders no icon)
    const partialMods = fullMods.slice(0, 5);
    const partialPilot = { ...pilot, modules: partialMods, moduleMask: moduleMaskOf(partialMods), combatStats: previewPilotStats('wpn_beam', partialMods) };
    const psv = mount(createElement(DraftPickerOverlay, { offer: swapOffer, pilots: [partialPilot, null], onDraftAction: vi.fn() }));
    expect(psv.querySelectorAll('.fs-v8-rb-bay-icon').length).toBe(5);
  });

  it('renders earned 36x36 commendation stamps in Debrief header on victories and hides stamps on defeat/abort', () => {
    const allEarned = makeDebrief({
      outcome: 'victory',
      trueClear: true,
      bossFullDismantled: true,
      fullDismantles: 1,
      sectorNoHit: true,
      threatRank: 3,
      newThreatBadge: true,
    });
    expect(debriefEarnedStamps(allEarned).map((s) => [s.kind, s.label])).toEqual([
      ['victory', 'CAMPAIGN CLEAR'],
      ['full_dismantle', 'FULL DISMANTLE'],
      ['no_hit', 'STAGE NO-HIT'],
      ['threat', 'NEW THREAT BADGE'],
    ]);
    const el = mount(createElement(DebriefOverlay, { snapshot: createHudFixture({ debrief: allEarned }), actions: mockActions() }));
    const stampsBox = el.querySelector('[data-testid="debrief-stamps"]');
    expect(stampsBox?.getAttribute('role')).toBe('list');
    expect(stampsBox?.querySelectorAll('button, a, [tabindex]').length).toBe(0);
    for (const kind of ['victory', 'full_dismantle', 'no_hit', 'threat'] as const) {
      const img = el.querySelector(`[data-testid="debrief-stamp-${kind}"] > img`) as HTMLImageElement | null;
      expect(img?.getAttribute('src')).toContain(`stamp_${kind}.png`);
      expect(img?.getAttribute('width')).toBe('36');
      expect(img?.getAttribute('height')).toBe('36');
      expect(img?.getAttribute('alt')).toBeTruthy();
    }

    const practiceClear = makeDebrief({
      outcome: 'victory',
      campaignMode: 'core',
      sortieSelection: { kind: 'boss_practice', bossId: 'boss_c2_gantry', phase: 1, weaponLevel: 4 },
      sectorNoHit: true,
      threatRank: 0,
    });
    expect(debriefEarnedStamps(practiceClear).map((s) => [s.kind, s.label])).toEqual([
      ['victory', 'PRACTICE CLEAR'],
      ['no_hit', 'SECTOR NO-HIT'],
    ]);

    const threatNoBadge = makeDebrief({
      outcome: 'victory',
      threatRank: 4,
      newThreatBadge: false,
    });
    expect(debriefEarnedStamps(threatNoBadge).map((s) => [s.kind, s.label])).toEqual([
      ['victory', 'MISSION CLEAR'],
      ['threat', 'THREAT 4 CLEAR'],
    ]);

    const lost = makeDebrief({
      outcome: 'game_over',
      bossDefeated: false,
      bossFullDismantled: false,
      fullDismantles: 1,
      sectorNoHit: true,
      threatRank: 2,
      newThreatBadge: true,
    });
    expect(debriefEarnedStamps(lost)).toEqual([]);
    const elLost = mount(createElement(DebriefOverlay, { snapshot: createHudFixture({ debrief: lost }), actions: mockActions() }));
    expect(elLost.querySelector('[data-testid="debrief-stamps"]')).toBeNull();

    const aborted = makeDebrief({ outcome: 'abort', fullDismantles: 1, sectorNoHit: true });
    expect(debriefEarnedStamps(aborted)).toEqual([]);
  });
});
