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

// Full runtime code-painted Core sprite set (55 Core 2× + 671 v8Fx 1× = 726 sprites)
const baked = bakeProceduralSprites();

const CORE_SPRITE_COUNT_V08 = 726;
/** Sprites retired from the procedural Core bakery — none may survive in any Core manifest. */
const RETIRED_CORE_SPRITE = (id: string): boolean =>
  id.startsWith('airframe_') ||
  /^plane_p[12]_/.test(id) ||
  id === 'hitbox_p1' ||
  id === 'hitbox_p2' ||
  id === 'graze_ring' ||
  id === 'pickup_salvage';

function shelfCursorY(frames: Iterable<Rectangle>): number {
  let cursorY = 0;
  for (const f of frames) cursorY = Math.max(cursorY, f.y + f.height + ATLAS_GUTTER_PX);
  return cursorY;
}

describe('v0.8 Phase 6 — contracted code-painted Core Atlas pack (zero legacy enemies/planes/2× shots)', () => {
  it('packs all 726 runtime code-painted Core sprites into <= 8.00 MB (1 Albedo + 1 Silhouette + 2 Emissive, 0 Normals)', () => {
    const core = bakeCoreAtlasSprites({ includeNormals: false });
    const hybrid = createHybridSpriteAtlas(core, { includeNormals: false });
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
      expect(emissivePages).toHaveLength(2);
      for (const ep of emissivePages) {
        expect([ep.width, ep.height]).toEqual([CORE_EMISSIVE_PAGE_W, CORE_EMISSIVE_PAGE_H]);
      }
      expect(hybrid.coreVramBytes).toBe(7 * 1024 * 1024);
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

  it('maps all 50 weapon-bound plane sprites via committed v7-planes-{jets,props} packs and keeps zero retired Core ids', () => {
    const root = resolve(__dirname, '../..');
    const replaced = new Set<string>();
    for (const dir of ['v7-planes-jets', 'v7-planes-props'] as const) {
      const m = JSON.parse(readFileSync(resolve(root, 'assets/sprites', dir, 'manifest.json'), 'utf8')) as {
        sprites: { replaces?: string }[];
      };
      for (const s of m.sprites) if (s.replaces) replaced.add(s.replaces);
    }
    expect(PLANE_SPRITE_IDS).toHaveLength(50);
    for (const id of PLANE_SPRITE_IDS) expect(replaced.has(id), id).toBe(true);

    const core = bakeCoreSprites({ includeNormals: false });
    expect(core.size).toBe(CORE_SPRITE_COUNT_V08);
    expect(CORE_SPRITE_IDS).toHaveLength(55);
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
 * inside the 110-tick window; every build remains >16.5 pp under the 50.0% / 48,600 px ceiling), and at Wave 12
 * (2026-12-09: softened Core S1 seg0 opening HP 0.6x + inward lanes changes enemy survival inside ticks 0..109), and at
 * the v0.9 b1 re-freeze (e1 tighter Lv 4–6 Shrike fan: 15,171 / 17,955 -> 13,726 / 16,823; e2 Fire Shark wide flames:
 * 21,704 / 23,759 -> 19,826 / 23,049 and Bulwark+Fire Shark 18,327 / 19,877 -> 17,313 / 19,610), and at the v0.9 c1
 * re-freeze (Fire Shark flanks reach 210–230 px: 19,826 / 23,049 -> 21,384 / 24,585 and Bulwark+Fire Shark
 * 17,313 / 19,610 -> 18,030 / 20,008; still >24 pp under the 48,600 px ceiling), and at the v0.9 f1 re-freeze (Fire
 * Shark flanks drawn at their 16–18 px hit diameter instead of ~7 px: 21,384 / 24,585 -> 32,421 / 35,300 and
 * Bulwark+Fire Shark 18,030 / 20,008 -> 23,694 / 25,235; the Fire Shark mirror becomes the headline worst case,
 * 13.68 pp under the ceiling), and at Refit v2 W2 (new Capstone builds; base pins unchanged; worst builds: Shrike
 * 16,823 -> 15,064, Bulwark 15,992 -> 16,003, Lancer 27,239 -> 22,641, Wasp 9,467 -> 8,458, Fire Shark 35,300 -> 32,926,
 * Bulwark+Fire Shark 25,235 -> 24,339; the Fire Shark mirror stays the headline, 16.13 pp under the ceiling), and at
 * Overhauls v3 W8b (Shrike Slipstream Blades orbit 22–64 px with speed: worst Shrike build 15,064 -> 15,083; PL-7
 * two-bounce Mirror Walls and re-splitting prism rays: Lancer worst build 22,641 -> 22,671; Volt Wasp Escort Ring
 * builds with 2 escort micros per salvo and up to 10 picket micros: Wasp 8,458 -> 8,971 px = 9.23%, base unchanged;
 * Fire Shark: no unfocused, unbombed card widens a lane and Hydra's wider sweep leaves the playfield sooner, so every
 * Fire Shark build sits at or below base: Fire Shark 32,926 -> 32,421, Bulwark+Fire Shark 24,339 -> 23,694, both now
 * the base pin; Torch Bulwark: the −15% Scorched Earth reach and −25% Aegis Ring cone leave every Capstone build at or
 * under the plain Lv 6 footprint, Bulwark 16,003 -> 14,605 = base; the Fire Shark mirror stays the headline, 16.64 pp
 * under the ceiling), and at Overhauls v4 W10a (Torch Bulwark: Scorched Earth's −15% reach and the Aegis Ring's −25%
 * cone are gone, so Napalm / Aegis builds reach full length again: worst Bulwark build 14,605 -> 16,045 (16.5%), worst
 * Bulwark+Fire Shark build 23,694 -> 23,703; bases unchanged; the Fire Shark mirror stays the headline. PL-7: the
 * parked, unfocused pilots lose Strafe Prism's still −20%, so every worst build (all own REFR I) kills the S1 opener
 * sooner and fewer lanes split into prism rays: Lancer worst build 22,671 -> 22,638).
 */
const COVERAGE_ROWS: readonly (readonly [
  label: string,
  p1Weapon: WeaponId,
  p2Weapon: WeaponId,
  baseMaxPx: number,
  rowMaxPx: number,
])[] = [
  // W3 P1–P7 orbit/rearm/choke rework: Shrike 15,083 -> 15,079, Bulwark 16,053 -> 15,802, Wasp 8,843 -> 8,993, Bulwark+Fire Shark 23,430 -> 23,428.
  // Phase 2 visual polish: `torchGoutFrame` 3-frame animation fix (`(uid * 3) % 3` always-zero bug) updates Bulwark (14,605/15,802 -> 14,717/15,909)
  // and Bulwark+Fire Shark (23,428/26,319 -> 23,481/26,360); Volt Wasp launch clearance (`WASP_MUZZLE_DY` / `waspLaunchLift`) updates Wasp (7,766/8,993 -> 7,852/8,878).
  ['Shrike+Shrike (wpn_spread mirror)', 'wpn_spread', 'wpn_spread', 13_726, 15_079],
  ['Bulwark+Bulwark (wpn_flame mirror)', 'wpn_flame', 'wpn_flame', 14_717, 15_909],
  // The taller Lancer muzzle clips the beam at the actual nose (17 px), removing hull overlap.
  // Phase 1 pre-release hardening (spawn lead-in final-tick guard): Lancer worst build 22,279 -> 22,321 (22.96%, >27 pp below 50% ceiling).
  ['Lancer+Lancer (wpn_beam mirror)', 'wpn_beam', 'wpn_beam', 21_052, 22_321],
  // Overhauls v4: worst build (Escort Ring + GUIDANCE I–II) 8,971 → 8,826 px. Guided missiles now home on past the
  // reticle and Lightning Rod's marked-only homing is gone, so more of the swarm converges instead of flying on.
  // Overhauls v4 W10d: 8,826 → 8,804 px. A missile released at the reticle turns straight onto its target instead of
  // circling it, and the escort micros (interceptors, pickets) fly on top of the full salvo as extra non-boss micros.
  // Escort Ring now spreads drones evenly from spawn, reducing overlap in the worst build.
  // Core S1 seg0 opener shifted to atTick=48 post-takeoff breather: Wasp worst build 8,882 → 8,843 px.
  ['Wasp+Wasp (wpn_seeker mirror)', 'wpn_seeker', 'wpn_seeker', 7_852, 8_878],
  // Plane-parity W2B: Hydra +25% flank reach raises Fire Shark mirror worst build 31,951 -> 36,587 (37.64%) and Bulwark+Fire Shark 23,428 -> 26,319 (bases unchanged; still >12.3 pp below 48,600 ceiling).
  ['Fire Shark+Fire Shark (wpn_flamer mirror)', 'wpn_flamer', 'wpn_flamer', 31_951, 36_587],
  ['Bulwark+Fire Shark (wpn_flame + wpn_flamer)', 'wpn_flame', 'wpn_flamer', 23_481, 26_360],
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

  // v0.9 f1: was Lancer+Lancer at 27,239 px (28.02%) until the Fire Shark flanks were drawn at their hit diameter.
  it('headline worst case is Fire Shark+Fire Shark (wpn_flamer mirror) at 36,587 px (37.64%) — 12.36 pp of headroom', () => {
    const worstOf = (p1: WeaponId, p2: WeaponId): number => Math.max(...measureRow(p1, p2).map((r) => r.maxCoveredPx));
    const headline = worstOf('wpn_flamer', 'wpn_flamer');
    expect(headline).toBe(36_587);
    expect(headline / (PLAYFIELD_W * PLAYFIELD_H)).toBeCloseTo(0.3764, 3);
    // Every other mandatory row sits strictly below the headline worst case.
    for (const [label, p1Weapon, p2Weapon] of COVERAGE_ROWS) {
      if (p1Weapon === 'wpn_flamer' && p2Weapon === 'wpn_flamer') continue;
      expect(worstOf(p1Weapon, p2Weapon), `${label} below headline`).toBeLessThan(headline);
    }
  }, 120_000);
});
