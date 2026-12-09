/**
 * Fire Sharker v0.7 — Render Atlas VRAM & 2P L4 Coverage Baselines (Wave 3.2G migration).
 *
 * Originally the Phase 0 Seat 0C characterization oracle pinned on tag `v07-base` (`18de4a9`); migrated
 * in Wave 3.2G to the live v0.7 Wave 3.1D render stack:
 *   - The runtime Core Atlas (`bakeCoreAtlasSprites`, what `PixiRenderer` mounts) is the contracted
 *     222-sprite `bakeCoreSprites` manifest PLUS the 50 weapon-bound planes (`plane_<shortKey>_p{1|2}_<bank>`,
 *     5 planes x 2 pilots x 5 banks, `layer: 'L3_AirUnits'`).
 *   - Wave 3.3 (`v07/p3h-contract`) deleted the 46 legacy airframe sprites (40 `airframe_*` + 6 `plane_p*`),
 *     the baked L7 `hitbox_p1/p2` / `graze_ring` sprites and `pickup_salvage`.
 *   - v0.8 merge (wave 3 m0): the pins moved to the v0.8 envelope (IMPLEMENTATION_PLAN_V0.8.md §4). The static
 *     manifest gains v0.8's 26 three-phase enemy-bullet strobe / high-contrast frames (`bullet_enemy_<orb|med|
 *     diamond|needle>[_hc]_1..3`, `bullet_enemy_med`, `bullet_enemy_med_hc`): 222 -> 248, + 50 planes = 298.
 *     Pack: Albedo `592 / 1024` + Silhouette `298 / 512` (53 unique shapes = 28 + 25; P1/P2 alpha masks dedupe
 *     50 sprites -> 25 shapes) + v0.8's decoupled 512x512 Core runtime Emissive page = exact 6.00 MB Core VRAM.
 *
 * Cursor Y is measured from the packed texture frames (see `shelfCursorY`): the shelf packer stacks
 * shelves strictly top-down, so `max(frame.y + frame.height + ATLAS_GUTTER_PX)` over every packed
 * frame on a page is exactly the packer's `nextShelfY` after its last shelf.
 *
 * The 2P Lv 6 coverage rows mirror the real-`stepWorld` harness in `tests/render/readability.test.ts`:
 * both pilots launched through `createV07WorldInit` (weapon-bound planes, registry-derived `combatStats`),
 * parked static in the canonical side-by-side firing lanes (x = 84 px / 186 px, y = 318 px),
 * `INPUT_BIT.FIRE` every tick, and the composed L4 footprint (real shots + muzzle flares + arc bolts)
 * rasterized every tick from t >= 20 once both columns are fully grown. Gate: the v0.8 opaque-core envelope
 * `<= 50.0%` (`<= 48,600 px`, `PLAYER_FIRE_MAX_COVERAGE_PX`) across all 5 mirror pairings (headline
 * `Bulwark+Bulwark`) + `Bulwark+Fire Shark`. The exact per-row pins are re-measured on the v0.8 shot / rim art
 * (v0.7 pinned `<= 35.0%` / `34,020 px` on its own art).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Legacy procedural bakery/render assertions run under the explicit ?v8art=0 opt-out (Phase 6 default flip).
beforeAll(() => vi.stubGlobal('location', { search: '?v8art=0' }));
afterAll(() => vi.unstubAllGlobals());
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
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { BANK_INDICES, PLANE_SPRITE_IDS, planeSpriteId } from '@render/sprites/bakery/weaponPlanes';

// Full runtime sprite set (identical to the readability harness) so shot/muzzle/arc-bolt sprites
// resolve exactly as they do in the live renderer.
const baked = bakeProceduralSprites();

/**
 * Core Atlas pins (`bakeCoreAtlasSprites`, the manifest `PixiRenderer` mounts), v0.8 envelope:
 * 248 `bakeCoreSprites` ids (v0.7's contracted 222 + v0.8's 26 bullet strobe frames) + 50 weapon-bound planes
 * = 298 sprites. v0.7 pinned 222 / 272 / Albedo cursor 576.
 */
const CORE_SPRITE_COUNT_V07 = 248;
const CORE_ATLAS_SPRITE_COUNT_V07 = 298;
const CORE_ALBEDO_CURSOR_Y_V07 = 592;
const CORE_SILHOUETTE_CURSOR_Y_V07 = 298;
/** Unique alpha shapes on the Core Silhouette page: 28 retained units + 25 planes (P1/P2 masks dedupe). */
const CORE_SILHOUETTE_UNIQUE_SHAPES_V07 = 53;
/** Sprite ids mapped onto those 53 unique shapes: 30 retained + 50 planes. */
const CORE_SILHOUETTE_SPRITE_MAPPINGS_V07 = 80;
/** Sprites retired by the Wave 3.3 contraction — none may survive in any Core manifest. */
const RETIRED_CORE_SPRITE = (id: string): boolean =>
  id.startsWith('airframe_') ||
  /^plane_p[12]_/.test(id) ||
  id === 'hitbox_p1' ||
  id === 'hitbox_p2' ||
  id === 'graze_ring' ||
  id === 'pickup_salvage';

/**
 * Exact shelf-pack cursor (`nextShelfY`) of a packed page, derived from the packed frames:
 * every frame is inset by `ATLAS_GUTTER_PX` inside its shelf, so the bottom-most blit row of the
 * last shelf is `frame.y + frame.height + ATLAS_GUTTER_PX`.
 */
function shelfCursorY(frames: Iterable<Rectangle>): number {
  let cursorY = 0;
  for (const f of frames) cursorY = Math.max(cursorY, f.y + f.height + ATLAS_GUTTER_PX);
  return cursorY;
}

// ─────────────────────────────────────────────────────────────────────────────
// Core Atlas VRAM & shelf-pack (Wave 3.3 contracted)
// ─────────────────────────────────────────────────────────────────────────────

function expectExactSixMbCore(hybrid: ReturnType<typeof createHybridSpriteAtlas>): void {
  const coreSources = hybrid.getCoreGpuSources();
  const albedoPages = coreSources.filter((s) => s.label.includes('albedo'));
  const silhouettePages = coreSources.filter((s) => s.label.includes('silhouette'));
  const emissivePages = coreSources.filter((s) => s.label.includes('emissive'));
  // Exactly ONE albedo page + ONE silhouette page + ONE v0.8 runtime emissive page — a second page of any
  // would break the exact 6.00 MB Core (no normal pages at runtime).
  expect(albedoPages).toHaveLength(1);
  expect([albedoPages[0]!.width, albedoPages[0]!.height]).toEqual([1024, 1024]);
  expect(silhouettePages).toHaveLength(1);
  expect([silhouettePages[0]!.width, silhouettePages[0]!.height]).toEqual([SILHOUETTE_PAGE_W, SILHOUETTE_PAGE_H]);
  expect(coreSources.filter((s) => s.label.includes('normal'))).toHaveLength(0);
  expect(emissivePages).toHaveLength(1);
  expect([emissivePages[0]!.width, emissivePages[0]!.height]).toEqual([CORE_EMISSIVE_PAGE_W, CORE_EMISSIVE_PAGE_H]);
  // 1024*1024*4 (albedo) + 512*512*4 (silhouette) + 512*512*4 (emissive) = 6,291,456 bytes (v0.7: 5.00 MB, no emissive).
  expect(hybrid.coreVramBytes).toBe(6 * 1024 * 1024);
  expect(hybrid.coreVramBytes).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);
}

describe('v07 Wave 3.3 — contracted Core Atlas pack (5 weapon-bound planes, zero legacy airframes; v0.8 envelope)', () => {
  it('packs all 298 runtime Core sprites (248 + 50 planes) into 1 Albedo 1024x1024 + 1 Silhouette 512x512 + 1 Emissive 512x512 = exact 6.00 MB', () => {
    const core = bakeCoreAtlasSprites({ includeNormals: false });
    const hybrid = createHybridSpriteAtlas(core, { includeNormals: false });
    try {
      expect(core.size).toBe(CORE_ATLAS_SPRITE_COUNT_V07);
      expect(PLANE_SPRITE_IDS).toHaveLength(50);
      for (const id of PLANE_SPRITE_IDS) {
        expect(core.has(id), id).toBe(true);
        // Explicit L3 layer so the silhouette bakery dedups P1/P2 masks.
        expect(core.get(id)!.layer, id).toBe('L3_AirUnits');
      }
      for (const id of CORE_SPRITE_IDS) expect(core.has(id as SpriteId), id).toBe(true);
      expectExactSixMbCore(hybrid);
    } finally {
      hybrid.destroy();
    }
  });

  it('pins the exact cursor Y (592/1024 Albedo, 298/512 Silhouette) & 53 unique silhouette shapes', () => {
    const core = bakeCoreAtlasSprites({ includeNormals: false });
    const hybrid = createHybridSpriteAtlas(core, { includeNormals: false });
    try {
      const ids = [...core.keys()];
      const albedoCursorY = shelfCursorY(ids.map((id) => hybrid.entry(id).texture.frame));
      expect(albedoCursorY).toBe(CORE_ALBEDO_CURSOR_Y_V07);
      expect(albedoCursorY).toBeLessThanOrEqual(1024);

      const silhouetteFrames: Rectangle[] = [];
      for (const id of ids) {
        const tex = hybrid.silhouette(id);
        if (tex) silhouetteFrames.push(tex.frame);
      }
      const silhouetteCursorY = shelfCursorY(silhouetteFrames);
      expect(silhouetteCursorY).toBe(CORE_SILHOUETTE_CURSOR_Y_V07);
      expect(silhouetteCursorY).toBeLessThanOrEqual(512);

      expect(hybrid.coreSilhouetteUniqueCount).toBe(CORE_SILHOUETTE_UNIQUE_SHAPES_V07);
      expect(hybrid.coreSilhouetteSpriteCount).toBe(CORE_SILHOUETTE_SPRITE_MAPPINGS_V07);
      const distinctFrames = new Set(silhouetteFrames.map((f) => `${f.x},${f.y},${f.width},${f.height}`));
      expect(distinctFrames.size).toBe(CORE_SILHOUETTE_UNIQUE_SHAPES_V07);

      // Identical P1/P2 alpha masks: every plane bank shares ONE silhouette frame across pilots (50 -> 25 shapes).
      const planeFrames = new Set<string>();
      for (const weaponId of WEAPON_PLANE_ORDER) {
        for (const bank of BANK_INDICES) {
          const p1 = hybrid.silhouette(planeSpriteId(weaponId, 0, bank));
          const p2 = hybrid.silhouette(planeSpriteId(weaponId, 1, bank));
          expect(p1, `${weaponId} b${bank} P1 silhouette`).not.toBeNull();
          expect(p2?.frame, `${weaponId} b${bank} P1/P2 share mask`).toEqual(p1?.frame);
          planeFrames.add(`${p1!.frame.x},${p1!.frame.y},${p1!.frame.width},${p1!.frame.height}`);
        }
      }
      expect(planeFrames.size).toBe(25);
    } finally {
      hybrid.destroy();
    }
  });

  it('holds the static Core manifest at 248 sprites with zero retired airframe / plane_p* / L7 / salvage ids', () => {
    const core = bakeCoreSprites({ includeNormals: false });
    expect(core.size).toBe(CORE_SPRITE_COUNT_V07);
    expect(CORE_SPRITE_IDS).toHaveLength(CORE_SPRITE_COUNT_V07);
    expect(CORE_SPRITE_IDS.filter((id) => RETIRED_CORE_SPRITE(id))).toEqual([]);
    expect([...bakeCoreAtlasSprites({ includeNormals: false }).keys()].filter((id) => RETIRED_CORE_SPRITE(id))).toEqual([]);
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

/**
 * The 6 mandatory 2P Lv 6 rows: all 5 mirror pairings (headline `Bulwark+Bulwark`) plus the
 * `wpn_flame + wpn_flamer` (Torch Bulwark + Fire Shark) cross pairing. Each row is measured at base Lv 6
 * (mask 0) AND at every one of the 12 legal 5-pick Lv 6 Capstone builds (both pilots on the same build).
 * `baseMaxPx` / `rowMaxPx` are the exact measured worst-case composed L4 footprints (logical px), re-measured
 * on the v0.8 shot art (v0.7 pins, for reference: Shrike 20,239 / 23,996, Bulwark 27,025 / 27,363,
 * Lancer 21,153 / 26,714, Wasp 20,719 / 20,784, Fire Shark 19,928 / 21,207, Bulwark+Fire Shark 23,599 / 24,195).
 * Re-pinned at v0.8 §8 R1 and R2 (spawn lead-in, shifted early-tick spawns and split hit radii change live S1 targets
 * inside the 110-tick window; every build remains >16.5 pp under the 50.0% / 48,600 px ceiling).
 */
const COVERAGE_ROWS: readonly (readonly [
  label: string,
  p1Weapon: WeaponId,
  p2Weapon: WeaponId,
  baseMaxPx: number,
  rowMaxPx: number,
])[] = [
  ['Shrike+Shrike (wpn_spread mirror)', 'wpn_spread', 'wpn_spread', 20_380, 24_129],
  ['Bulwark+Bulwark (wpn_flame mirror)', 'wpn_flame', 'wpn_flame', 32_081, 32_469],
  ['Lancer+Lancer (wpn_beam mirror)', 'wpn_beam', 'wpn_beam', 23_225, 28_504],
  ['Wasp+Wasp (wpn_seeker mirror)', 'wpn_seeker', 'wpn_seeker', 20_390, 21_408],
  ['Fire Shark+Fire Shark (wpn_flamer mirror)', 'wpn_flamer', 'wpn_flamer', 27_343, 27_944],
  ['Bulwark+Fire Shark (wpn_flame + wpn_flamer)', 'wpn_flame', 'wpn_flamer', 29_958, 30_261],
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
      expect(Math.max(...results.map((r) => r.maxCoveredPx)), `${label} worst build`).toBe(rowMaxPx);
    },
    60_000,
  );

  it('headline worst case is Bulwark+Bulwark (wpn_flame mirror) at 32,469 px (33.40%) — 16.60 pp of headroom', () => {
    const worstOf = (p1: WeaponId, p2: WeaponId): number => Math.max(...measureRow(p1, p2).map((r) => r.maxCoveredPx));
    const headline = worstOf('wpn_flame', 'wpn_flame');
    expect(headline).toBe(32_469);
    expect(headline / (PLAYFIELD_W * PLAYFIELD_H)).toBeCloseTo(0.334, 3);
    // Every other mandatory row (incl. Bulwark+Fire Shark) sits strictly below the headline worst case.
    for (const [label, p1Weapon, p2Weapon] of COVERAGE_ROWS) {
      if (p1Weapon === 'wpn_flame' && p2Weapon === 'wpn_flame') continue;
      expect(worstOf(p1Weapon, p2Weapon), `${label} below headline`).toBeLessThan(headline);
    }
  }, 120_000);
});
