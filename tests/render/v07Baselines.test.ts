/**
 * Fire Sharker v0.7 — Phase 0 Seat 0C: Render Atlas VRAM & 2P L4 Coverage Baselines.
 *
 * Characterization oracle pinned on tag `v07-base` (`18de4a9`, branch `weapon-streamlining`).
 * Phase 0 is strictly tests-only: this file makes ZERO edits under `src/` and simply records the
 * HEAD render-bakery numbers that later waves must respect.
 *
 * Atlas headroom context for Phase 3 (values below are the projection targets, NOT asserted here):
 *   - Wave 3.1D (`v07/p3d-render`) bakes the 50 new weapon-bound plane sprites ALONGSIDE the 46
 *     legacy airframe sprites (40 `airframe_*` + 6 `plane_p*`). Projected coexistence pack:
 *     Albedo `668 / 1024` + Silhouette `378 / 512` (73 unique shapes = 48 HEAD + 25 new planes,
 *     P1/P2 alpha masks dedupe 50 sprites -> 25 shapes). MUST still fit 1 page each so Core stays
 *     at exactly 5.00 MB.
 *   - Wave 3.3 (`v07/p3h-contract`) deletes the 46 legacy airframe sprites and lands the final
 *     contracted pack: Albedo `576 / 1024` + Silhouette `298 / 512` (53 unique shapes = 28 + 25).
 *
 * Cursor Y is measured from the packed texture frames (see `shelfCursorY`): the shelf packer stacks
 * shelves strictly top-down, so `max(frame.y + frame.height + ATLAS_GUTTER_PX)` over every packed
 * frame on a page is exactly the packer's `nextShelfY` after its last shelf. Headroom is therefore
 * `pageHeight - cursorY` of free vertical space (Albedo `1024 - 576 = 448 px`, Silhouette
 * `512 - 278 = 234 px` on `v07-base`).
 *
 * The 2P Lv 6 coverage rows mirror the real-`stepWorld` harness in `tests/render/readability.test.ts`
 * (`v0.5 2P Lv 6 L4_PlayerFire <= 35.0% gate across ALL 5 weapons`): both pilots parked static in
 * the canonical side-by-side firing lanes (x = 84 px / 186 px, y = 318 px), `INPUT_BIT.FIRE` every
 * tick, and the composed L4 footprint (real shots + muzzle flares + arc bolts) rasterized every
 * tick from t >= 20 once both columns are fully grown.
 */
import { describe, expect, it } from 'vitest';
import type { Rectangle } from 'pixi.js';
import { DEFAULT_RESOLVED_LOADOUT_EXTRAS } from '../sim/helpers/testRegistry';
import { CONTENT_REGISTRY } from '@content/registry';
import type { ResolvedPilotLoadout, WeaponId } from '@content/types';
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
  SILHOUETTE_PAGE_H,
  SILHOUETTE_PAGE_W,
  createHybridSpriteAtlas,
} from '@render/sprites/atlas';
import {
  CORE_SPRITE_IDS,
  bakeCoreSprites,
  bakeProceduralSprites,
  type SpriteId,
} from '@render/sprites/proceduralBakery';
import { INPUT_BIT, createWorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { FX_SCALE } from '@sim/constants';

// Full runtime sprite set (identical to the readability harness) so shot/muzzle/arc-bolt sprites
// resolve exactly as they do in the live renderer.
const baked = bakeProceduralSprites();

/** `v07-base` HEAD pins — the exact shelf-fill of the 272-sprite Core Atlas on `18de4a9`. */
const CORE_SPRITE_COUNT_V07_BASE = 272;
const CORE_ALBEDO_CURSOR_Y_V07_BASE = 576;
const CORE_SILHOUETTE_CURSOR_Y_V07_BASE = 278;
/** Unique alpha shapes physically packed on the Core Silhouette page (P1/P2 masks dedupe). */
const CORE_SILHOUETTE_UNIQUE_SHAPES_V07_BASE = 48;
/** Sprite ids mapped onto those 48 unique shapes (deduplicated aliases included). */
const CORE_SILHOUETTE_SPRITE_MAPPINGS_V07_BASE = 76;

const LOADOUT: ResolvedPilotLoadout = {
  ...DEFAULT_RESOLVED_LOADOUT_EXTRAS,
  airframeId: 'chassis_balanced',
  primaryWeaponId: 'wpn_flame',
  primaryEvolutionId: null,
  secondaryWeaponId: null,
  secondaryEvolutionId: null,
  shieldCore: null,
  wingman: null,
  ordnance: null,
  avionics: null,
  weaponMasteryBps: 0,
  verticalDpsBonusBps: 0,
  capacitorRateBonusBps: 0,
  maxShieldCharges: 1,
  startingBombs: 2,
  maxBombs: 5,
  moveSpeedFx: 640,
  focusSpeedFx: 320,
  swapRampTicks: 15,
  avionicsCooldownTicks: 0,
  bombBossDamageCapSub: 60_000,
  empBulletCap: 50,
  shatterLockoutTicks: 180,
  flags: 0,
};

function weaponLoadout(weaponId: WeaponId): ResolvedPilotLoadout {
  return { ...LOADOUT, primaryWeaponId: weaponId, primaryEvolutionId: null };
}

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
// Core Atlas VRAM & shelf-pack baseline
// ─────────────────────────────────────────────────────────────────────────────

describe('v07 Phase 0 Seat 0C — Core Atlas VRAM & shelf-pack baseline (v07-base)', () => {
  it('packs all 272 Core sprites into exactly 1 Albedo 1024x1024 + 1 Silhouette 512x512 page = 5.00 MB Core VRAM', () => {
    const core = bakeCoreSprites({ includeNormals: false });
    const hybrid = createHybridSpriteAtlas(core, { includeNormals: false });
    try {
      expect(core.size).toBe(CORE_SPRITE_COUNT_V07_BASE);
      expect(CORE_SPRITE_IDS).toHaveLength(CORE_SPRITE_COUNT_V07_BASE);

      const coreSources = hybrid.getCoreGpuSources();
      const albedoPages = coreSources.filter((s) => s.label.includes('albedo'));
      const silhouettePages = coreSources.filter((s) => s.label.includes('silhouette'));
      // Exactly ONE albedo page + ONE silhouette page — a second page of either would double Core VRAM
      // and break the exact 5.00 MB budget (no normal/emissive pages at runtime).
      expect(albedoPages).toHaveLength(1);
      expect([albedoPages[0]!.width, albedoPages[0]!.height]).toEqual([1024, 1024]);
      expect(silhouettePages).toHaveLength(1);
      expect([silhouettePages[0]!.width, silhouettePages[0]!.height]).toEqual([
        SILHOUETTE_PAGE_W,
        SILHOUETTE_PAGE_H,
      ]);
      expect(coreSources.filter((s) => s.label.includes('normal'))).toHaveLength(0);
      expect(coreSources.filter((s) => s.label.includes('emissive'))).toHaveLength(0);
      // 1024*1024*4 (albedo) + 512*512*4 (silhouette) = 4,194,304 + 1,048,576 = 5,242,880 bytes.
      expect(hybrid.coreVramBytes).toBe(5 * 1024 * 1024);
    } finally {
      hybrid.destroy();
    }
  });

  it('pins the exact v07-base shelf-pack cursor Y & silhouette shape counts (Phase 3 headroom reference)', () => {
    const core = bakeCoreSprites({ includeNormals: false });
    const hybrid = createHybridSpriteAtlas(core, { includeNormals: false });
    try {
      // ── Albedo: 272 sprites shelf-packed onto the single 1024x1024 page ──────────────────────────
      // HEAD consumes 576 of 1024 rows (56.25% full), leaving 448 px of vertical headroom.
      // Wave 3.1D coexistence projects 668/1024 (+50 planes, +46 legacy retained = 92 px more) and
      // Wave 3.3 contraction returns to 576/1024 — both MUST stay <= 1024 (1 page).
      const albedoCursorY = shelfCursorY(CORE_SPRITE_IDS.map((id) => hybrid.entry(id as SpriteId).texture.frame));
      expect(albedoCursorY).toBe(CORE_ALBEDO_CURSOR_Y_V07_BASE);
      expect(albedoCursorY).toBeLessThanOrEqual(1024);

      // ── Silhouette: deduplicated alpha shapes onto the single 512x512 page ───────────────────────
      // HEAD consumes 278 of 512 rows (54.30% full), leaving 234 px of vertical headroom.
      // 76 sprite ids (40 airframe_* + 6 plane_p* compat aliases + 30 unit sprites) collapse onto
      // 48 unique alpha shapes; P1/P2 airframes share identical masks so each chassis dedupes to
      // 5 bank shapes (4 chassis x 5 banks = 20 airframe shapes + 28 unit shapes = 48).
      // Wave 3.1D coexistence projects 378/512 (73 shapes = 48 + 25 new planes) and Wave 3.3
      // contraction lands 298/512 (53 shapes = 28 + 25) — both MUST stay <= 512 (1 page).
      const silhouetteFrames: Rectangle[] = [];
      for (const id of CORE_SPRITE_IDS) {
        const tex = hybrid.silhouette(id as SpriteId);
        if (tex) silhouetteFrames.push(tex.frame);
      }
      const silhouetteCursorY = shelfCursorY(silhouetteFrames);
      expect(silhouetteCursorY).toBe(CORE_SILHOUETTE_CURSOR_Y_V07_BASE);
      expect(silhouetteCursorY).toBeLessThanOrEqual(512);

      expect(hybrid.coreSilhouetteUniqueCount).toBe(CORE_SILHOUETTE_UNIQUE_SHAPES_V07_BASE);
      expect(hybrid.coreSilhouetteSpriteCount).toBe(CORE_SILHOUETTE_SPRITE_MAPPINGS_V07_BASE);
      // Cross-check: distinct packed frame rects == unique shapes (aliases share one frame).
      const distinctFrames = new Set(
        silhouetteFrames.map((f) => `${f.x},${f.y},${f.width},${f.height}`),
      );
      expect(distinctFrames.size).toBe(CORE_SILHOUETTE_UNIQUE_SHAPES_V07_BASE);
    } finally {
      hybrid.destroy();
    }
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

/** Real-`stepWorld` 2P Lv 6 coverage run, identical in shape to the readability v0.5 gate. */
function measure2pLv6Coverage(p1Weapon: WeaponId, p2Weapon: WeaponId): CoverageResult {
  const world = createWorldState({
    contentHash: 0,
    runSeed: 0x5500,
    mode: 'coop',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [weaponLoadout(p1Weapon), weaponLoadout(p2Weapon)],
    startWeaponLevel: 6,
    initialAutofire: [true, true],
    initialRerolls: [0, 0],
  });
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
 * The 6 mandatory 2P Lv 6 rows: all 5 mirror pairings plus the `wpn_flame + wpn_flamer`
 * (Torch Bulwark + Fire Shark) cross pairing. `expectedMaxPx` is the exact `v07-base` measured
 * worst-case composed L4 footprint in logical playfield pixels (union of alpha > 0 render px / 4).
 */
const COVERAGE_ROWS: readonly (readonly [
  label: string,
  p1Weapon: WeaponId,
  p2Weapon: WeaponId,
  expectedMaxPx: number,
])[] = [
  ['wpn_spread + wpn_spread', 'wpn_spread', 'wpn_spread', 20_239],
  ['wpn_flame + wpn_flame', 'wpn_flame', 'wpn_flame', 27_025],
  ['wpn_beam + wpn_beam', 'wpn_beam', 'wpn_beam', 21_506],
  ['wpn_seeker + wpn_seeker', 'wpn_seeker', 'wpn_seeker', 16_021],
  ['wpn_flamer + wpn_flamer', 'wpn_flamer', 'wpn_flamer', 19_928],
  ['wpn_flame + wpn_flamer', 'wpn_flame', 'wpn_flamer', 23_599],
];

describe('v07 Phase 0 Seat 0C — 2P Lv 6 L4_PlayerFire coverage baseline (v07-base)', () => {
  it('ceiling constants: 34,020 px == 35.0% of the 270x360 playfield (97,200 px)', () => {
    expect(PLAYFIELD_W * PLAYFIELD_H).toBe(97_200);
    expect(PLAYER_FIRE_MAX_COVERAGE_PX).toBe(34_020);
  });

  it.each(COVERAGE_ROWS)(
    '2P Lv 6 %s stays strictly below 35.0% (34,020 px)',
    (label, p1Weapon, p2Weapon, expectedMaxPx) => {
      const result = measure2pLv6Coverage(p1Weapon, p2Weapon);
      // Every row emits a substantial, fully-grown L4 footprint...
      expect(result.maxActiveSamples, label).toBeGreaterThan(20);
      // ...pins the exact v07-base worst-case footprint so Phase 3/4 can assert post-change headroom...
      expect(result.maxCoveredPx, label).toBe(expectedMaxPx);
      // ...and stays strictly under the hard 35.0% / 34,020 px readability ceiling.
      expect(result.maxCoveredPx, label).toBeLessThan(PLAYER_FIRE_MAX_COVERAGE_PX);
      expect(result.maxCoverageRatio, label).toBeLessThan(0.35);
    },
  );

  it('headline worst case is wpn_flame + wpn_flame (Torch Bulwark mirror) at 27.80% — 7.2 pp of headroom', () => {
    const worst = measure2pLv6Coverage('wpn_flame', 'wpn_flame');
    expect(worst.maxCoveredPx).toBe(27_025);
    expect(worst.maxCoverageRatio).toBeCloseTo(0.2780, 4);
    // Every other mandatory row sits strictly below the headline worst case.
    for (const [label, p1Weapon, p2Weapon] of COVERAGE_ROWS) {
      if (label === 'wpn_flame + wpn_flame') continue;
      const row = measure2pLv6Coverage(p1Weapon, p2Weapon);
      expect(row.maxCoveredPx, `${label} below headline`).toBeLessThan(worst.maxCoveredPx);
    }
  });
});
