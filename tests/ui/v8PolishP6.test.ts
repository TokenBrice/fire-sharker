// @vitest-environment jsdom
// Fire Sharker v0.8 (task p6, wave 7) — Flag-gating, palette-safety, and focus-order tests
// for HUD wing cabinet hardware (#18), Flight Deck header REACH tags (#12), Refit Bay 2× icons (§5.5),
// and Debrief pilot plane sprites (§5.6).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DebriefSummarySnapshot, GameActions } from '@app/hudStore';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { WEAPON_FAMILIES_BY_WEAPON } from '@content/weaponUpgrades';
import type { RefitOfferState } from '@content/v07SimTypes';
import { CombatFrame } from '@ui/hud/CombatFrame';
import { WeaponSelectOverlay } from '@ui/overlays/WeaponSelectOverlay';
import { DraftPickerOverlay } from '@ui/overlays/DraftPickerOverlay';
import { DebriefOverlay } from '@ui/overlays/DebriefOverlay';
import { previewPilotStats } from '@ui/overlays/refitModel';
import { createHudFixture } from './hudFixture';

const ROOT = resolve(process.cwd());
const UI_ASSETS = resolve(ROOT, 'assets/ui');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
    openTitle: vi.fn(),
    restartSortie: vi.fn(),
    downloadReplay: vi.fn(),
  } as unknown as GameActions;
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

function makeDebrief(coop: boolean): DebriefSummarySnapshot {
  return {
    outcome: 'victory',
    mode: coop ? 'coop' : 'solo',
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
    bossFullDismantled: true,
    sectorNoHit: true,
    trueClear: false,
    hasReplay: false,
    sectorId: 'classic_s2',
    sectorIndex: 1,
    sectorName: 'Swamp & Harbor Base',
    kills: 12,
    grazes: 4,
    maxMedalChainBps: 2000,
    peakWeaponLevel: 4,
    fullDismantles: 1,
    bossesCleared: ['boss_c2_gantry'],
    weapons: coop ? ['wpn_flamer', 'wpn_spread'] : ['wpn_flamer', null],
    builds: coop
      ? [
          { pilot: 0, weaponId: 'wpn_flamer', weaponLevel: 4, upgradeMask: 0, overhauls: [], modules: [] },
          { pilot: 1, weaponId: 'wpn_spread', weaponLevel: 4, upgradeMask: 0, overhauls: [], modules: [] },
        ]
      : [{ pilot: 0, weaponId: 'wpn_flamer', weaponLevel: 4, upgradeMask: 0, overhauls: [], modules: [] }],
    highScoreRank: 1,
    highScores: [],
    sectorClearTicks: [],
    bestSectorTicks: null,
    campaignTicks: null,
    bestCampaignTicks: null,
    threatBadgesLit: 1,
    newThreatBadge: false,
    rewardsBanked: true,
  };
}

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
    ['wing-emblem.png', 144, 56],
    ['wing-speaker.png', 144, 52],
    ['wing-avionics.png', 144, 58],
    ['refit-fuse.png', 16, 16],
    ['refit-anchor.png', 16, 16],
    ['refit-orbit.png', 16, 16],
    ['refit-tune.png', 16, 16],
    ['refit-capstone.png', 16, 16],
    ['refit-cat-aegis.png', 16, 16],
    ['refit-cat-thrusters.png', 16, 16],
    ['refit-cat-ordnance.png', 16, 16],
    ['refit-cat-cap_graze.png', 16, 16],
    ['refit-cat-utility.png', 16, 16],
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
});

describe('v0.8 UI polish flag gating (task p6)', () => {
  it('opt-out (?v8art=0) leaves legacy CombatFrame, Flight Deck, Refit Bay, and Debrief DOM untouched', () => {
    window.history.replaceState({}, '', '/?v8art=0');
    const snap = createHudFixture({ screen: 'combat' });
    const frame = mount(createElement(CombatFrame, { snapshot: snap, actions: mockActions(), canvasMountRef: createRef<HTMLDivElement>() }));
    expect(frame.querySelector('[data-testid="v8-wing-cabinet-left"]')).toBeNull();
    expect(frame.querySelector('[data-testid="v8-wing-cabinet-right"]')).toBeNull();

    const fd = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions: mockActions() }));
    for (const id of WEAPON_PLANE_ORDER) {
      expect(fd.querySelector(`[data-testid="plane-reach-${id}"]`)).toBeNull();
    }

    const rb = mount(createElement(DraftPickerOverlay, {
      offer: makeRefitOffer(),
      pilots: [{ weaponId: 'wpn_flamer', upgradeMask: 0, modules: [], moduleMask: 0, moduleRerollsRemaining: 1, status: 'Alive', combatStats: previewPilotStats('wpn_flamer', []) }, null],
      onDraftAction: vi.fn(),
    }));
    expect(rb.querySelector('.fs-v8-rb-icon')).toBeNull();
    expect(rb.querySelector('.fs-v8-rb-delta')).toBeNull();

    const deb = mount(createElement(DebriefOverlay, { snapshot: createHudFixture({ debrief: makeDebrief(false) }), actions: mockActions() }));
    expect(deb.querySelector('.fs-v8-debrief-plane')).toBeNull();
  });

  it('default mounts wing cabinets, header REACH tags, Refit Bay icons, and Debrief plane sprites with zero focus drift', () => {
    window.history.replaceState({}, '', '/');
    const snap = createHudFixture({ screen: 'combat' });
    const frame = mount(createElement(CombatFrame, { snapshot: snap, actions: mockActions(), canvasMountRef: createRef<HTMLDivElement>() }));
    const leftCab = frame.querySelector('[data-testid="v8-wing-cabinet-left"]');
    const rightCab = frame.querySelector('[data-testid="v8-wing-cabinet-right"]');
    expect(leftCab?.getAttribute('aria-hidden')).toBe('true');
    expect(rightCab?.getAttribute('aria-hidden')).toBe('true');
    expect(leftCab?.querySelectorAll('button, a, [tabindex]').length).toBe(0);
    expect(rightCab?.querySelectorAll('button, a, [tabindex]').length).toBe(0);

    const fd = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions: mockActions() }));
    for (const id of WEAPON_PLANE_ORDER) {
      const rch = fd.querySelector(`[data-testid="plane-reach-${id}"]`);
      expect(rch?.textContent).toMatch(/^REACH \d+%$/);
    }

    const rb = mount(createElement(DraftPickerOverlay, {
      offer: makeRefitOffer(),
      pilots: [{ weaponId: 'wpn_flamer', upgradeMask: 0, modules: [], moduleMask: 0, moduleRerollsRemaining: 1, status: 'Alive', combatStats: previewPilotStats('wpn_flamer', []) }, null],
      onDraftAction: vi.fn(),
    }));
    expect(rb.querySelectorAll('.fs-v8-rb-icon').length).toBe(3);
    expect(rb.querySelectorAll('.fs-v8-rb-delta').length).toBe(3);

    const deb = mount(createElement(DebriefOverlay, { snapshot: createHudFixture({ mode: 'coop', debrief: makeDebrief(true) }), actions: mockActions() }));
    expect(deb.querySelectorAll('.fs-v8-debrief-plane').length).toBe(2);
  });
});
