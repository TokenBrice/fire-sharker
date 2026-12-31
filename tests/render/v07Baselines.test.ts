/**
 * The procedural Core atlas packs 522 sprites into 6 MiB. The maximum frame bottom
 * plus its gutter gives the shelf cursor because the packer stacks shelves top-down.
 * L4 coverage uses real co-op volleys, muzzle flares and arc bolts at fixed positions
 * for all six mirror pairings and Iron Bastion + Fire Shark.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Rectangle } from 'pixi.js';
import { createV07WorldInit } from '../sim/bots/campaignBots';
import { CONTENT_REGISTRY } from '@content/registry';
import type { WeaponId } from '@content/types';
import type { PracticeBuildSnapshot } from '@content/v07SimTypes';
import { PLAYER_FIRE_MAX_COVERAGE_PX, PLAYFIELD_H, PLAYFIELD_W } from '@render/palette';
import {
  VfxSystem,
  appendArcBoltSamples,
  appendMuzzleSamples,
  measurePlayerVfxCoverage,
  samplePlayerShots,
  type PlayerShotRenderSample,
} from '@render/vfx';
import {
  ATLAS_GUTTER_PX,
  ATLAS_VRAM_BUDGET_BYTES,
  CORE_EMISSIVE_PAGE_H,
  CORE_EMISSIVE_PAGE_W,
  SILHOUETTE_PAGE_H,
  SILHOUETTE_PAGE_W,
  createHybridSpriteAtlas,
} from '@render/sprites/atlas';
import {
  CORE_SPRITE_IDS,
  bakeCoreAtlasSprites,
  bakeCoreSprites,
  bakeProceduralSprites,
  type SpriteId,
} from '@render/sprites/proceduralBakery';
import { INPUT_BIT, createWorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { FX_SCALE } from '@sim/constants';
import { PLANE_SPRITE_IDS } from '@render/sprites/bakery/weaponPlanes';

// Full runtime code-painted Core sprite set (53 Core 2× + 469 v8Fx 1× = 522 sprites).
const baked = bakeProceduralSprites();

const CORE_SPRITE_COUNT_V08 = 522;
/** Sprites retired from the procedural Core bakery — none may survive in any Core manifest. */
const RETIRED_CORE_SPRITE = (id: string): boolean =>
  id.startsWith('airframe_') ||
  /^plane_p[12]_/.test(id) ||
  id === 'hitbox_p1' ||
  id === 'hitbox_p2' ||
  id === 'graze_ring' ||
  id === 'pickup_salvage' ||
  id === 'fx_emp_ring' ||
  id === 'fx_napalm_barrage_plume' ||
  /^(plane_chakram_|v8_shot_seeker_|v8_shot_flamer_thin_|v8_shot_torch_lance_)/.test(id);

function shelfCursorY(frames: Iterable<Rectangle>): number {
  let cursorY = 0;
  for (const f of frames) cursorY = Math.max(cursorY, f.y + f.height + ATLAS_GUTTER_PX);
  return cursorY;
}

describe('v0.8 Phase 6 — contracted code-painted Core Atlas pack (zero legacy enemies/planes/2× shots)', () => {
  it('packs all 522 runtime code-painted Core sprites into 6.00 MiB (1 Albedo + 1 Silhouette + 1 Emissive, 0 Normals)', () => {
    const core = bakeCoreAtlasSprites();
    const hybrid = createHybridSpriteAtlas(core);
    try {
      expect(core.size).toBe(CORE_SPRITE_COUNT_V08);
      for (const id of CORE_SPRITE_IDS) expect(core.has(id as SpriteId), id).toBe(true);
      const coreSources = hybrid.getCoreGpuSources();
      const albedoPages = coreSources.filter((s) => s.label.includes('albedo'));
      const silhouettePages = coreSources.filter((s) => s.label.includes('silhouette'));
      const emissivePages = coreSources.filter((s) => s.label.includes('emissive'));
      expect(albedoPages).toHaveLength(1);
      expect([albedoPages[0]!.width, albedoPages[0]!.height]).toEqual([1024, 1024]);
      expect(silhouettePages).toHaveLength(1);
      expect([silhouettePages[0]!.width, silhouettePages[0]!.height]).toEqual([SILHOUETTE_PAGE_W, SILHOUETTE_PAGE_H]);
      expect(coreSources.filter((s) => s.label.includes('normal'))).toHaveLength(0);
      expect(emissivePages).toHaveLength(1);
      for (const ep of emissivePages) {
        expect([ep.width, ep.height]).toEqual([CORE_EMISSIVE_PAGE_W, CORE_EMISSIVE_PAGE_H]);
      }
      expect(hybrid.coreVramBytes).toBe(6 * 1024 * 1024);
      expect(hybrid.coreVramBytes).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);

      const ids = [...core.keys()];
      expect(shelfCursorY(ids.map((id) => hybrid.entry(id).texture.frame))).toBeLessThanOrEqual(1024);
      const silFrames: Rectangle[] = [];
      for (const id of ids) {
        const tex = hybrid.silhouette(id);
        if (tex) silFrames.push(tex.frame);
      }
      expect(shelfCursorY(silFrames)).toBeLessThanOrEqual(512);
    } finally {
      hybrid.destroy();
    }
  });

  it('maps all 60 weapon-bound plane sprites via committed v7-planes-{jets,props} packs and keeps zero retired Core ids', () => {
    const root = resolve(__dirname, '../..');
    const replaced = new Set<string>();
    for (const dir of ['v7-planes-jets', 'v7-planes-props'] as const) {
      const m = JSON.parse(readFileSync(resolve(root, 'assets/sprites', dir, 'manifest.json'), 'utf8')) as {
        sprites: { replaces?: string }[];
      };
      for (const s of m.sprites) if (s.replaces) replaced.add(s.replaces);
    }
    const core = bakeCoreSprites();
    expect(PLANE_SPRITE_IDS).toHaveLength(60);
    for (const id of PLANE_SPRITE_IDS) expect(replaced.has(id), id).toBe(true);

    expect(core.size).toBe(CORE_SPRITE_COUNT_V08);
    expect(CORE_SPRITE_IDS).toHaveLength(53);
    expect(CORE_SPRITE_IDS.filter((id) => RETIRED_CORE_SPRITE(id))).toEqual([]);
    expect([...bakeCoreAtlasSprites().keys()].filter((id) => RETIRED_CORE_SPRITE(id))).toEqual([]);
    expect([...baked.keys()].filter((id) => RETIRED_CORE_SPRITE(id))).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2P Lv 6 L4_PlayerFire coverage baseline
// ─────────────────────────────────────────────────────────────────────────────

interface CoverageResult {
  readonly maxCoveredPx: number;
  readonly maxCoverageRatio: number;
  readonly maxActiveSamples: number;
}

/** The 12 legal 5-pick Overhaul builds per plane (`<= 1` Capstone): family rank allocations summing to 5. */
const LEGAL_RANK_ALLOCATIONS: readonly (readonly [number, number, number])[] = [
  [3, 2, 0], [3, 0, 2], [2, 3, 0], [0, 3, 2], [2, 0, 3], [0, 2, 3],
  [3, 1, 1], [1, 3, 1], [1, 1, 3],
  [2, 2, 1], [2, 1, 2], [1, 2, 2],
];

/** `upgradeMask` for per-family ranks (`bit = familyIndex * 3 + (rank - 1)`, ranks are cumulative). */
function upgradeMaskFor(ranks: readonly [number, number, number]): number {
  let mask = 0;
  for (let f = 0; f < 3; f++) for (let r = 1; r <= ranks[f]!; r++) mask |= 1 << (f * 3 + r - 1);
  return mask;
}

/** Base Lv 6 (mask 0) followed by every legal Lv 6 Capstone build. */
const LV6_BUILD_MASKS: readonly number[] = [0, ...LEGAL_RANK_ALLOCATIONS.map(upgradeMaskFor)];

/** Real-`stepWorld` 2P Lv 6 coverage run, identical in shape to the readability v0.5 gate. */
function measure2pLv6Coverage(p1Weapon: WeaponId, p2Weapon: WeaponId, p1Mask = 0, p2Mask = 0): CoverageResult {
  const snapshot = (weaponId: WeaponId, upgradeMask: number): PracticeBuildSnapshot | null =>
    upgradeMask === 0 ? null : { weaponId, weaponLevel: 6, upgradeMask, modules: [] };
  const world = createWorldState({
    ...createV07WorldInit({
      contentHash: 0,
      seed: 0x5500,
      mode: 'coop',
      sectorId: 'sec_1_emerald_foothills',
      weapons: [p1Weapon, p2Weapon],
      registry: CONTENT_REGISTRY,
      startWeaponLevel: 6,
      initialAutofire: [true, true],
      practiceSnapshot: [snapshot(p1Weapon, p1Mask), snapshot(p2Weapon, p2Mask)],
    }),
    sectorIndex: 0,
  });
  expect(world.players[0]!.upgradeMask).toBe(p1Mask);
  expect(world.players[1]!.upgradeMask).toBe(p2Mask);
  world.players[0]!.x = world.players[0]!.prevX = 84 * FX_SCALE;
  world.players[0]!.y = world.players[0]!.prevY = 318 * FX_SCALE;
  world.players[1]!.x = world.players[1]!.prevX = 186 * FX_SCALE;
  world.players[1]!.y = world.players[1]!.prevY = 318 * FX_SCALE;
  for (const p of world.players) {
    p.weaponLevel = 6;
    p.iFrames = 999;
  }

  const vfx = new VfxSystem(0x5500);
  const samples: PlayerShotRenderSample[] = [];
  let maxCoveredPx = 0;
  let maxCoverageRatio = 0;
  let maxActiveSamples = 0;

  for (let t = 0; t < 110; t++) {
    // Keep both pilots parked static & invulnerable while real stepWorld fires Lv 6 volleys.
    world.players[0]!.x = 84 * FX_SCALE;
    world.players[0]!.y = 318 * FX_SCALE;
    world.players[1]!.x = 186 * FX_SCALE;
    world.players[1]!.y = 318 * FX_SCALE;
    stepWorld(world, INPUT_BIT.FIRE, INPUT_BIT.FIRE, CONTENT_REGISTRY);
    vfx.ingestEvents(world.events, world);
    vfx.observeWorld(world);
    vfx.step();

    samplePlayerShots(world.pools.playerShots, 1, samples, world.players);
    appendMuzzleSamples(vfx, world, 1, samples);
    appendArcBoltSamples(vfx, samples);

    // t >= 20: both shot columns are fully grown to the top of the playfield (worst-case frame).
    if (t >= 20) {
      const cov = measurePlayerVfxCoverage(samples, baked);
      maxCoveredPx = Math.max(maxCoveredPx, cov.coveredPx);
      maxCoverageRatio = Math.max(maxCoverageRatio, cov.coverageRatio);
      maxActiveSamples = Math.max(maxActiveSamples, samples.length);
      expect(cov.coveredPx, `${p1Weapon}+${p2Weapon} tick ${t}`).toBeLessThanOrEqual(
        PLAYER_FIRE_MAX_COVERAGE_PX,
      );
      expect(cov.withinBudget, `${p1Weapon}+${p2Weapon} tick ${t}`).toBe(true);
    }
  }
  return { maxCoveredPx, maxCoverageRatio, maxActiveSamples };
}

// Pin the plain Lv 6 footprint and the worst across base plus the 12 legal shared builds.
// Rotated shots use the drawn placement (rounded centre, `minTop` and `maxBottom` clips), not the raw sample.
const COVERAGE_ROWS: readonly (readonly [
  label: string,
  p1Weapon: WeaponId,
  p2Weapon: WeaponId,
  baseMaxPx: number,
  rowMaxPx: number,
])[] = [
  ['Shrike+Shrike (wpn_spread mirror)', 'wpn_spread', 'wpn_spread', 13_773, 15_132],
  ['Iron Bastion+Iron Bastion (wpn_flame mirror)', 'wpn_flame', 'wpn_flame', 3_792, 4_731],
  ['Lancer+Lancer (wpn_beam mirror)', 'wpn_beam', 'wpn_beam', 21_052, 22_321],
  ['Wasp+Wasp (wpn_seeker mirror)', 'wpn_seeker', 'wpn_seeker', 3_580, 3_920],
  ['Fire Shark+Fire Shark (wpn_flamer mirror)', 'wpn_flamer', 'wpn_flamer', 30_585, 35_097],
  ['Cobalt Glaive+Cobalt Glaive (wpn_chakram mirror)', 'wpn_chakram', 'wpn_chakram', 4_948, 5_791],
  ['Iron Bastion+Fire Shark (wpn_flame + wpn_flamer)', 'wpn_flame', 'wpn_flamer', 17_543, 20_310],
];

const rowCache = new Map<string, readonly CoverageResult[]>();
/** Every build of a row (`LV6_BUILD_MASKS` order), memoized so the headline test reuses the row runs. */
function measureRow(p1Weapon: WeaponId, p2Weapon: WeaponId): readonly CoverageResult[] {
  const key = `${p1Weapon}+${p2Weapon}`;
  let rows = rowCache.get(key);
  if (!rows) {
    rows = LV6_BUILD_MASKS.map((mask) => measure2pLv6Coverage(p1Weapon, p2Weapon, mask, mask));
    rowCache.set(key, rows);
  }
  return rows;
}

describe('v07 Wave 3.2G — 2P Lv 6 (+ Capstone) L4_PlayerFire coverage gate (v0.8 envelope <= 50.0%)', () => {
  it('ceiling constants: 48,600 px == 50.0% of the 270x360 playfield (97,200 px) — v0.8 §4 (v0.7: 34,020 px / 35.0%)', () => {
    expect(PLAYFIELD_W * PLAYFIELD_H).toBe(97_200);
    expect(PLAYER_FIRE_MAX_COVERAGE_PX).toBe(48_600);
  });

  it('enumerates exactly the 12 legal 5-pick builds (<= 1 Capstone) per plane', () => {
    const masks = LV6_BUILD_MASKS.slice(1);
    expect(new Set(masks).size).toBe(12);
    for (const mask of masks) {
      let bits = 0;
      for (let b = 0; b < 9; b++) if (mask & (1 << b)) bits++;
      expect(bits).toBe(5);
      // Capstone bits 2, 5, 8 (rank III of each family): at most one per run.
      const capstones = [2, 5, 8].filter((b) => (mask & (1 << b)) !== 0).length;
      expect(capstones).toBeLessThanOrEqual(1);
    }
  });

  it.each(COVERAGE_ROWS)(
    '2P Lv 6 %s stays strictly below 50.0% (48,600 px) across base + all 12 Capstone builds',
    (label, p1Weapon, p2Weapon, baseMaxPx, rowMaxPx) => {
      const results = measureRow(p1Weapon, p2Weapon);
      expect(results).toHaveLength(LV6_BUILD_MASKS.length);
      for (const [i, result] of results.entries()) {
        const tag = `${label} mask 0b${LV6_BUILD_MASKS[i]!.toString(2)}`;
        // Every build emits a substantial, fully-grown L4 footprint...
        expect(result.maxActiveSamples, tag).toBeGreaterThan(20);
        // ...and stays strictly under the hard v0.8 50.0% / 48,600 px opaque-core readability ceiling.
        expect(result.maxCoveredPx, tag).toBeLessThan(PLAYER_FIRE_MAX_COVERAGE_PX);
        expect(result.maxCoverageRatio, tag).toBeLessThan(0.5);
      }
      // Exact pins: plain Lv 6 and the worst Capstone build of the row.
      expect(results[0]!.maxCoveredPx, `${label} base`).toBe(baseMaxPx);
      const capstoneWorst = Math.max(...results.slice(1).map((r) => r.maxCoveredPx));
      expect(capstoneWorst, `${label} emits a real Lv 6 footprint`).toBeGreaterThan(3_000);
      expect(Math.max(results[0]!.maxCoveredPx, capstoneWorst), `${label} worst build`).toBe(rowMaxPx);
    },
    60_000,
  );

  // v0.9 f1: was Lancer+Lancer at 27,239 px (28.02%) until the Fire Shark flanks were drawn at their hit diameter.
  it('headline worst case is Fire Shark+Fire Shark (wpn_flamer mirror) at 35,097 px (36.11%) — 13.89 pp of headroom', () => {
    const worstOf = (p1: WeaponId, p2: WeaponId): number => Math.max(...measureRow(p1, p2).map((r) => r.maxCoveredPx));
    const headline = worstOf('wpn_flamer', 'wpn_flamer');
    expect(headline).toBe(35_097);
    expect(headline / (PLAYFIELD_W * PLAYFIELD_H)).toBeCloseTo(0.3611, 3);
    // Every other mandatory row sits strictly below the headline worst case.
    for (const [label, p1Weapon, p2Weapon] of COVERAGE_ROWS) {
      if (p1Weapon === 'wpn_flamer' && p2Weapon === 'wpn_flamer') continue;
      expect(worstOf(p1Weapon, p2Weapon), `${label} below headline`).toBeLessThan(headline);
    }
  }, 120_000);
});
