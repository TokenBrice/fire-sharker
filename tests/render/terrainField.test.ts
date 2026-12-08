import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { RENDER_H, RENDER_SCALE, RENDER_W } from '@content/display';
import { CONTENT_REGISTRY } from '@content/registry';
import { FX_SCALE } from '@sim/constants';
import { stepWorld } from '@sim/step';
import { BIOME_IDS, BIOME_THEMES, biomeForSector } from '@render/biomes';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  PLAYFIELD_H,
  PLAYFIELD_W,
  TERRAIN_LIMITS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  rgbToHsv,
} from '@render/palette';
import {
  APRON_TRANSITION_PX,
  BRIDGE_SPAN_H,
  BRIDGE_SPAN_W,
  RAIL_LEFT_X,
  RAIL_RIGHT_X,
  ROAD_HALF_WIDTH,
  Sector1TerrainField,
  apronBlend,
  getTerrainFieldForSector,
  registerTerrainFieldFactory,
  riverEnvelope,
  roadCenterX,
  screenYToWorldY,
  unregisterTerrainFieldFactory,
  worldYToScreenY,
} from '@render/terrain/sectorTerrainField';
import {
  BRIDGE_TEX_H,
  BRIDGE_TEX_W,
  CANOPY_TEX_SIZE,
  TerrainRibbon,
  WATER_BUF_H,
  bakeBridgeStampRgba,
  bakeCanopyStampRgba,
  paintDeepGorgeRgba,
  paintTerraceStripRgba,
  paintWaterRibbonRgba,
  resolveStampSpriteCandidates,
} from '@render/terrain/terrainRibbon';
import {
  S2_ISLAND_OFFSET_END_Y,
  S2_ISLAND_OFFSET_START_Y,
  S2_ISLAND_SEGMENTS,
  S2_LEFT_ISLAND_MAX_X,
  S2_LEFT_ISLAND_MIN_X,
  S2_RIGHT_ISLAND_MAX_X,
  S2_RIGHT_ISLAND_MIN_X,
  Sector2OceanField,
  sampleNavalLandmarkAtWorld,
} from '@render/terrain/sector2Ocean';
import {
  S3_RAIL_HALF_WIDTH,
  S3_RAIL_TRACK_CENTERS,
  S3_SLAG_LEFT_MAX_X,
  S3_SLAG_RIGHT_MIN_X,
  Sector3FoundryField,
} from '@render/terrain/sector3Foundry';
import {
  S4_CONVOY_ROAD_CENTERS,
  S4_OASIS_MAX_X,
  S4_OASIS_MIN_X,
  S4_OASIS_TRANSITION_PX,
  Sector4DuneField,
  oasisCenterX,
} from '@render/terrain/sector4Dune';
import { createHybridSpriteAtlas } from '@render/sprites/atlas';
import { bakeCoreSprites, bakeSectorPack } from '@render/sprites/proceduralBakery';
import {
  S5_CREVASSE_MAX_X,
  S5_CREVASSE_MIN_X,
  S5_LEFT_SHELF_MAX_X,
  S5_LEFT_SHELF_MIN_X,
  S5_RIGHT_SHELF_MAX_X,
  S5_RIGHT_SHELF_MIN_X,
  Sector5ArcticField,
  crevasseCenterX,
} from '@render/terrain/sector5Arctic';
import {
  S6_DECK_END_OFFSET_Y,
  S6_DECK_END_SEG,
  S6_DECK_MAX_X,
  S6_DECK_MIN_X,
  S6_DECK_START_OFFSET_Y,
  S6_DECK_START_SEG,
  Sector6SkyField,
} from '@render/terrain/sector6Sky';
import {
  isNonSolidSurface,
  type BridgeKind,
  type SurfaceKind,
  type TerrainBridgeAnchor,
  type TerrainCanopyStamp,
  type TerrainStamp,
} from '@render/terrain/types';
import {
  GOLDEN_REPLAY_SEED,
  SECTOR1_ONLY_STEP_OPTS,
  createSector1World,
  sector1BotInput,
  type Sector1BotStyle,
} from '../sim/bots/sector1Bots';
import { campaignBotInput, createCampaignWorld, pickRefitOfferForBot } from '../sim/bots/campaignBots';

const ALL_A11Y_MATRICES = [
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX] as const,
];

function auditTerrainRgbaBuffer(
  rgba: Uint8ClampedArray,
  label: string,
): { checkedPixels: number; violations: string[] } {
  const violations: string[] = [];
  let checkedPixels = 0;

  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3]!;
    if (a === 0) continue;
    checkedPixels += 1;

    const r = rgba[i]!;
    const g = rgba[i + 1]!;
    const b = rgba[i + 2]!;
    const hsv = rgbToHsv(r, g, b);

    if (hsv.s > TERRAIN_LIMITS.maxS + 1e-6 || hsv.v > TERRAIN_LIMITS.maxV + 1e-6) {
      if (violations.length < 10) {
        violations.push(
          `${label} px#${i / 4} rgb(${r},${g},${b}) S=${hsv.s.toFixed(3)} V=${hsv.v.toFixed(3)}`,
        );
      }
    }
    if (isInForbiddenBulletBand(r, g, b)) {
      if (violations.length < 10) {
        violations.push(`${label} px#${i / 4} rgb(${r},${g},${b}) raw forbidden`);
      }
    }
    for (const [mode, mat] of ALL_A11Y_MATRICES) {
      const [mr, mg, mb] = applyColorMatrix(mat, r, g, b, 255);
      if (isInForbiddenBulletBand(mr, mg, mb)) {
        if (violations.length < 10) {
          violations.push(`${label} px#${i / 4} rgb(${r},${g},${b}) post-${mode} forbidden`);
        }
      }
    }
  }
  return { checkedPixels, violations };
}

describe('Fire Sharker v0.3 WT1B — Sector1TerrainField & TerrainRibbon', () => {
  it('Zero Ground Units on Water Gate: 0 scroll_ground enemies ever sit over water in seeded Sector 1 runs', () => {
    const scenarios: readonly { seed: number; style: Sector1BotStyle }[] = [
      { seed: GOLDEN_REPLAY_SEED, style: 'baseline' },
      { seed: 7, style: 'baseline' },
      { seed: GOLDEN_REPLAY_SEED, style: 'mastered' },
    ];

    for (const { seed, style } of scenarios) {
      const world = createSector1World(seed, 'wpn_spread');
      const field = new Sector1TerrainField('sec_1_emerald_foothills');
      const groundSegmentsSeen = new Set<number>();
      let checkedEnemyTicks = 0;
      let checkedFuelDepotsOnWestFlank = 0;
      const waterOverlaps: string[] = [];

      // Step through the entire Sector 1 stage until boss segment (segIndex 7) + 180 ticks
      let bossTicks = 0;
      while ((world.phase === 'Playing' || world.phase === 'RefitOffer') && world.tick < 12_000) {
        if (world.phase === 'RefitOffer') {
          if (pickRefitOfferForBot(world).length === 0) throw new Error(`Refit Bay stuck at tick ${world.tick}`);
          continue;
        }
        stepWorld(world, sector1BotInput(style, world), 0, CONTENT_REGISTRY, SECTOR1_ONLY_STEP_OPTS);

        const scrollPx = world.timeline.totalScrollPxFx / FX_SCALE;
        field.observeTimeline(world.timeline.sectorId, world.timeline.segmentIndex, scrollPx);

        for (let i = 0; i < world.pools.enemies.length; i++) {
          const e = world.pools.enemies[i]!;
          if (!e.active || e.bossPartId !== null || e.path !== 'scroll_ground') continue;
          const sx = e.x / FX_SCALE;
          const sy = e.y / FX_SCALE;
          if (sy < 0 || sy > PLAYFIELD_H) continue;

          checkedEnemyTicks += 1;
          groundSegmentsSeen.add(world.timeline.segmentIndex);
          if (e.enemyId === 'enemy_fuel_depot' && sx < 45) {
            checkedFuelDepotsOnWestFlank += 1;
          }

          const surface = field.sampleSurface(sx, sy, scrollPx);
          if (surface === 'water') {
            if (waterOverlaps.length < 10) {
              waterOverlaps.push(
                `seed=${seed} style=${style} tick=${world.tick} seg=${world.timeline.segmentIndex} ` +
                  `${e.enemyId} at (${sx.toFixed(1)}, ${sy.toFixed(1)}) scroll=${scrollPx.toFixed(1)}`,
              );
            }
          }
        }

        if (world.timeline.segmentIndex >= 7) {
          bossTicks += 1;
          if (bossTicks >= 180) break;
        }
      }

      expect(waterOverlaps).toEqual([]);
      expect(checkedEnemyTicks).toBeGreaterThan(500);
      // Confirm we actually simulated through all 4 fixed ground segments (Seg 1, 3, 5, 7)
      expect(groundSegmentsSeen.has(0)).toBe(true);
      expect(groundSegmentsSeen.has(2)).toBe(true);
      expect(groundSegmentsSeen.has(4)).toBe(true);
      expect(groundSegmentsSeen.has(6)).toBe(true);
      // Confirm the leftmost fuel depots (x=40.5 in Seg 3 and x=27.0 in Seg 7) were tested!
      expect(checkedFuelDepotsOnWestFlank).toBeGreaterThan(0);
    }
  });

  it('Elastic-Seam Continuity Gate: visible world-Y points keep identical SurfaceKind across elastic transitions', () => {
    // Test early clear, timeout, and fractional ramp-overshoot transitions across Seg 2->3, 4->5, 6->7
    const cases = [
      { name: 'early clear', scrolls: [0, 720, 1_190, 1_790, 2_270, 2_990, 3_470] },
      { name: 'timeout', scrolls: [0, 720, 2_040, 2_640, 3_960, 4_680, 6_000] },
      { name: 'ramp overshoot', scrolls: [0, 720.25, 1_531.75, 2_131.75, 3_012.5, 3_732.5, 4_621.375] },
    ];

    for (const c of cases) {
      const field = new Sector1TerrainField('sec_1_emerald_foothills');
      field.observeTimeline('sec_1_emerald_foothills', 0, c.scrolls[0]!);

      for (let nextSeg = 1; nextSeg <= 6; nextSeg++) {
        const scrollPx = c.scrolls[nextSeg]!;
        // Capture full visible grid BEFORE segment index advances
        const before: SurfaceKind[] = [];
        for (let sy = 0; sy <= PLAYFIELD_H; sy += 6) {
          for (let sx = 0; sx < PLAYFIELD_W; sx += 9) {
            before.push(field.sampleSurface(sx, sy, scrollPx));
          }
        }
        const bridgesBefore: TerrainBridgeAnchor[] = [];
        field.queryBridgesInWorldYRange(scrollPx, scrollPx + PLAYFIELD_H, bridgesBefore);

        // Advance timeline to nextSeg at exact same scrollPx (elastic seam crossing!)
        field.observeTimeline('sec_1_emerald_foothills', nextSeg, scrollPx);

        // Re-sample exact same visible grid AFTER transition
        let idx = 0;
        for (let sy = 0; sy <= PLAYFIELD_H; sy += 6) {
          for (let sx = 0; sx < PLAYFIELD_W; sx += 9) {
            const after = field.sampleSurface(sx, sy, scrollPx);
            expect(
              after,
              `${c.name} seg->${nextSeg} at (${sx},${sy}) scroll=${scrollPx}`,
            ).toBe(before[idx]);
            idx += 1;
          }
        }

        // Visible bridges must neither vanish nor flip road<->rail across the seam
        const bridgesAfter: TerrainBridgeAnchor[] = [];
        field.queryBridgesInWorldYRange(scrollPx, scrollPx + PLAYFIELD_H, bridgesAfter);
        expect(bridgesAfter).toEqual(bridgesBefore);
      }
    }
  });

  it('pre-seeds concrete Fortress Apron immediately on direct Seg 7/8 jump at scrollPx === 0 or debug skip', () => {
    // 1. Direct entry into Seg 7 at scrollPx = 0
    const directField = new Sector1TerrainField('sec_1_emerald_foothills');
    directField.observeTimeline('sec_1_emerald_foothills', 6, 0);
    for (let sy = 0; sy <= PLAYFIELD_H; sy += 30) {
      for (let sx = 10; sx < PLAYFIELD_W; sx += 40) {
        expect(directField.sampleSurface(sx, sy, 0)).toBe('concrete');
      }
      expect(directField.apronBlendAt(screenYToWorldY(sy, 0))).toBe(1);
    }

    // 2. Mid-run debug skip from Seg 1 straight to Seg 8 (Boss)
    const skipField = new Sector1TerrainField('sec_1_emerald_foothills');
    skipField.observeTimeline('sec_1_emerald_foothills', 0, 120);
    expect(skipField.apronBlendAt(screenYToWorldY(180, 120))).toBe(0);
    skipField.observeTimeline('sec_1_emerald_foothills', 7, 120);
    expect(skipField.sampleSurface(30, 180, 120)).toBe('concrete');
    expect(skipField.sampleSurface(150, 180, 120)).toBe('concrete');

    // 3. Reset cleanly clears transitions
    skipField.reset();
    skipField.observeTimeline('sec_1_emerald_foothills', 0, 0);
    expect(skipField.apronBlendAt(screenYToWorldY(180, 0))).toBe(0);
    expect(skipField.getTransitions()).toHaveLength(1);
  });

  it('enforces river corridor bounds, road alignment, Seg 5–6 rail corridor, and Seg 7 smooth 90 px apron transition', () => {
    // River stays strictly in the west flank (< 40.5 px) and curves off-screen left during apron blend
    for (let wy = 0; wy <= 8_000; wy += 17) {
      const env = riverEnvelope(wy, 0);
      expect(env.active).toBe(true);
      expect(env.leftEdge).toBeGreaterThanOrEqual(2);
      expect(env.rightEdge).toBeLessThan(39.5);
      expect(env.halfWidth).toBeGreaterThanOrEqual(7.9);
      expect(env.halfWidth).toBeLessThanOrEqual(10.1);

      const envApron = riverEnvelope(wy, 1);
      expect(envApron.active).toBe(false);
      expect(envApron.rightEdge).toBeLessThan(0);

      // Supply road stays cleanly around x ∈ [132..172]
      const rcx = roadCenterX(wy);
      expect(rcx).toBeGreaterThanOrEqual(131.9);
      expect(rcx).toBeLessThanOrEqual(168.1);
    }

    // Apron blend helper smoothly transitions over exactly 90 px
    expect(apronBlend(999, 1000)).toBe(0);
    expect(apronBlend(1000, 1000)).toBe(0);
    expect(apronBlend(1045, 1000)).toBeCloseTo(0.5, 5);
    expect(apronBlend(1000 + APRON_TRANSITION_PX, 1000)).toBe(1);

    // Seg 5 rail corridor appears on east shoulder, then gives way to concrete in Seg 7
    const field = new Sector1TerrainField('sec_1_emerald_foothills');
    field.observeTimeline('sec_1_emerald_foothills', 0, 0);
    for (let seg = 1; seg <= 4; seg++) {
      field.observeTimeline('sec_1_emerald_foothills', seg, seg * 500);
    }
    const seg5TransitionY = 4 * 500 + PLAYFIELD_H; // 2360
    const railSampleScroll = seg5TransitionY + 120;
    const railScreenY = worldYToScreenY(seg5TransitionY + 80, railSampleScroll);
    expect(field.sampleSurface((RAIL_LEFT_X + RAIL_RIGHT_X) * 0.5, railScreenY, railSampleScroll)).toBe('rail');
    expect(field.sampleSurface(roadCenterX(seg5TransitionY + 80), railScreenY, railSampleScroll)).toBe('road');

    // Enter Seg 6 & Seg 7 -> concrete takes over 90 px past Seg 7 entry
    field.observeTimeline('sec_1_emerald_foothills', 5, 2800);
    field.observeTimeline('sec_1_emerald_foothills', 6, 3200);
    const seg7TransitionY = 3200 + PLAYFIELD_H;
    expect(field.sampleSurface(27, 0, seg7TransitionY + 150 - PLAYFIELD_H)).toBe('concrete');
  });

  it('produces deterministic steel bridges (road in Seg 2–3, rail in Seg 4–5) and strictly turf-placed organic canopies', () => {
    const fieldA = new Sector1TerrainField('sec_1_emerald_foothills');
    const fieldB = new Sector1TerrainField('sec_1_emerald_foothills');

    const timelineSteps: readonly [number, number][] = [
      [0, 0],
      [1, 720],
      [2, 1300],
      [3, 1900],
      [4, 2500],
      [5, 3200],
      [6, 3800],
    ];
    for (const [seg, scroll] of timelineSteps) {
      fieldA.observeTimeline('sec_1_emerald_foothills', seg, scroll);
      fieldB.observeTimeline('sec_1_emerald_foothills', seg, scroll);
    }

    const bridgesA: TerrainBridgeAnchor[] = [];
    const bridgesB: TerrainBridgeAnchor[] = [];
    fieldA.queryBridgesInWorldYRange(0, 4_500, bridgesA);
    fieldB.queryBridgesInWorldYRange(0, 4_500, bridgesB);

    expect(bridgesA).toEqual(bridgesB);
    expect(bridgesA.length).toBeGreaterThanOrEqual(6);

    const roadBridges = bridgesA.filter((b) => b.kind === 'road');
    const railBridges = bridgesA.filter((b) => b.kind === 'rail');
    expect(roadBridges.length).toBeGreaterThanOrEqual(2);
    expect(railBridges.length).toBeGreaterThanOrEqual(2);

    const seg7Start = 3800 + PLAYFIELD_H;
    for (const b of bridgesA) {
      expect(b.spanW).toBe(BRIDGE_SPAN_W);
      expect(b.spanW).toBe(38);
      expect(b.spanH).toBe(BRIDGE_SPAN_H);
      // Both west & east bridge abutments stay strictly inside x ∈ [0..PLAYFIELD_W]
      expect(b.centerX - b.spanW * 0.5).toBeGreaterThanOrEqual(0);
      expect(b.centerX + b.spanW * 0.5).toBeLessThanOrEqual(PLAYFIELD_W);
      expect(b.worldY).toBeLessThanOrEqual(seg7Start + BRIDGE_SPAN_H * 0.5);
      // Confirm findBridgeNear locates the bridge cleanly
      const scroll = b.worldY - 180;
      const found = fieldA.findBridgeNear(b.centerX, worldYToScreenY(b.worldY, scroll), scroll, 2);
      expect(found?.id).toBe(b.id);
      expect(fieldA.sampleSurface(b.centerX, worldYToScreenY(b.worldY, scroll), scroll)).toBe('bridge');
    }

    // Collapsed bridge surface sampling: open central channel -> 'water', surviving abutments -> 'bridge'
    const testBridge = bridgesA[0]!;
    const testScroll = testBridge.worldY - 180;
    const testScreenY = worldYToScreenY(testBridge.worldY, testScroll);
    const destroyedSet = new Set<number>([testBridge.id]);
    fieldA.setDestroyedBridges(destroyedSet);
    expect(fieldA.sampleSurface(testBridge.centerX, testScreenY, testScroll)).toBe('water');
    expect(
      fieldA.sampleSurface(testBridge.centerX - testBridge.spanW * 0.5 + 2, testScreenY, testScroll),
    ).toBe('bridge');
    expect(
      fieldA.sampleSurface(testBridge.centerX + testBridge.spanW * 0.5 - 2, testScreenY, testScroll),
    ).toBe('bridge');
    expect(
      fieldA.sampleSurface(testBridge.centerX + testBridge.spanW * 0.5 + 4, testScreenY, testScroll),
    ).toBe('turf');
    fieldA.setDestroyedBridges(null);
    expect(fieldA.sampleSurface(testBridge.centerX, testScreenY, testScroll)).toBe('bridge');

    // Canopies: deterministic, strictly on turf away from river/road/rail/apron
    const canopiesA: TerrainCanopyStamp[] = [];
    const canopiesB: TerrainCanopyStamp[] = [];
    fieldA.queryCanopiesInWorldYRange(0, 4_500, canopiesA);
    fieldB.queryCanopiesInWorldYRange(0, 4_500, canopiesB);

    expect(canopiesA).toEqual(canopiesB);
    expect(canopiesA.length).toBeGreaterThan(40);

    for (const c of canopiesA) {
      expect(c.radius).toBeGreaterThanOrEqual(7);
      expect(c.radius).toBeLessThanOrEqual(12);
      const env = riverEnvelope(c.worldY, 0);
      expect(c.x < env.cliffLeft - c.radius || c.x > env.cliffRight + c.radius).toBe(true);
      expect(Math.abs(c.x - roadCenterX(c.worldY))).toBeGreaterThan(ROAD_HALF_WIDTH + c.radius);
      // Never placed on concrete apron
      expect(fieldA.apronBlendAt(c.worldY)).toBeLessThan(0.2);
    }

    // Zero-GC reuse of caller's out array in queryCanopiesNear
    const nearOut: TerrainCanopyStamp[] = [];
    const first = canopiesA[0]!;
    const scroll = first.worldY - 180;
    const count = fieldA.queryCanopiesNear(first.x, worldYToScreenY(first.worldY, scroll), scroll, 16, nearOut);
    expect(count).toBeGreaterThanOrEqual(1);
    expect(nearOut.some((s) => s.id === first.id)).toBe(true);

    // Organic pine canopy texture is NOT a square block (corners are transparent!)
    const theme = biomeForSector('sec_1_emerald_foothills');
    const canopyRgba = bakeCanopyStampRgba(theme, 0, false, false);
    expect(canopyRgba[3]).toBe(0); // top-left corner transparent
    expect(canopyRgba[(CANOPY_TEX_SIZE - 1) * 4 + 3]).toBe(0); // top-right corner transparent
    const centerIdx = ((CANOPY_TEX_SIZE >> 1) * CANOPY_TEX_SIZE + (CANOPY_TEX_SIZE >> 1)) * 4;
    expect(canopyRgba[centerIdx + 3]).toBe(255); // center opaque
  });

  it('Palette Law Audit: every painted pixel in L0a/L0b/L0c/L0d across Seg 1, 3, 5, 7 obeys the v0.8 terrain law S<=0.90, V<=0.90 & 0 forbidden-band hits raw + 4 CVD/HC', () => {
    const theme = biomeForSector('sec_1_emerald_foothills');
    const field = new Sector1TerrainField('sec_1_emerald_foothills');

    // Record realistic progression through Seg 1, 3, 5 (rail), and 7 (concrete apron)
    field.observeTimeline('sec_1_emerald_foothills', 0, 0);
    field.observeTimeline('sec_1_emerald_foothills', 1, 720);
    field.observeTimeline('sec_1_emerald_foothills', 2, 1400);
    field.observeTimeline('sec_1_emerald_foothills', 3, 2000);
    field.observeTimeline('sec_1_emerald_foothills', 4, 2600); // rail starts at worldY = 2960
    field.observeTimeline('sec_1_emerald_foothills', 5, 3400);
    field.observeTimeline('sec_1_emerald_foothills', 6, 4000); // apron starts at worldY = 4360

    const stripH = 240; // 120 logical px per sampled strip × 540 wide = 129,600 px per strip!
    const stripBuf = new Uint8ClampedArray(RENDER_W * stripH * 4);

    const strips: readonly { label: string; minWorldRow2x: number }[] = [
      { label: 'Seg1_MeadowGorgeRoad', minWorldRow2x: 100 * RENDER_SCALE },
      { label: 'Seg3_BunkerConvoyRidge', minWorldRow2x: 1900 * RENDER_SCALE },
      { label: 'Seg5_DualTrackRailCorridor', minWorldRow2x: 3120 * RENDER_SCALE },
      { label: 'Seg7_ApronTransitionAndConcrete', minWorldRow2x: 4350 * RENDER_SCALE },
    ];

    for (const s of strips) {
      stripBuf.fill(0);
      paintTerraceStripRgba({
        out: stripBuf,
        width: RENDER_W,
        bufferHeight: stripH,
        minWorldRow2x: s.minWorldRow2x,
        maxWorldRow2x: s.minWorldRow2x + stripH - 1,
        field,
        theme,
        toroidal: false,
        premultiply: false,
      });
      const res = auditTerrainRgbaBuffer(stripBuf, s.label);
      expect(res.checkedPixels).toBeGreaterThan(100_000);
      expect(res.violations).toEqual([]);
    }

    // Audit L0a_DeepGorge & L0b_Water full 540×780 ribbons
    const gorgeBuf = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    paintDeepGorgeRgba(gorgeBuf, theme, false);
    const gorgeAudit = auditTerrainRgbaBuffer(gorgeBuf, 'L0a_DeepGorge');
    expect(gorgeAudit.checkedPixels).toBeGreaterThan(50_000);
    expect(gorgeAudit.violations).toEqual([]);

    const waterBuf = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    paintWaterRibbonRgba(waterBuf, theme, false);
    const waterAudit = auditTerrainRgbaBuffer(waterBuf, 'L0b_Water');
    expect(waterAudit.checkedPixels).toBeGreaterThan(50_000);
    expect(waterAudit.violations).toEqual([]);

    // Audit L0d pine canopy (intact + charred) & steel bridge (road/rail, intact + destroyed) stamps
    for (const variant of [0, 1] as const) {
      for (const charred of [false, true]) {
        const rgba = bakeCanopyStampRgba(theme, variant, charred, false);
        const res = auditTerrainRgbaBuffer(rgba, `L0d_Canopy_v${variant}_${charred ? 'char' : 'intact'}`);
        expect(res.checkedPixels).toBeGreaterThan(100);
        expect(res.violations).toEqual([]);
      }
    }
    for (const kind of ['road', 'rail'] as const) {
      for (const destroyed of [false, true]) {
        const rgba = bakeBridgeStampRgba(theme, kind, destroyed, false);
        expect(rgba.length).toBe(BRIDGE_TEX_W * BRIDGE_TEX_H * 4);
        const res = auditTerrainRgbaBuffer(rgba, `L0d_Bridge_${kind}_${destroyed ? 'ruin' : 'intact'}`);
        expect(res.checkedPixels).toBeGreaterThan(1_000);
        expect(res.violations).toEqual([]);
      }
    }
  });

  it('TerrainRibbon mounts the 4 canonical L0 child containers and scrolls cleanly without errors', () => {
    const parentL0 = new Container({ label: 'L0_Terrain' });
    const field = new Sector1TerrainField('sec_1_emerald_foothills');
    const theme = BIOME_THEMES.emerald_foothills;
    const ribbon = new TerrainRibbon(parentL0, field, theme);

    expect(parentL0.children.map((c) => c.label)).toEqual([
      'L0a_DeepGorge',
      'L0b_Water',
      'L0c_Terrace',
      'L0d_CanopyAndBridges',
    ]);

    const charred = new Set<number>([1]);
    const destroyed = new Set<number>([1]);

    // Scroll continuously across 120 frames (covering Seg 1 -> bridge -> canopies -> Seg 7 jump)
    for (let frame = 0; frame < 120; frame++) {
      const scrollPx = frame * 3;
      field.observeTimeline('sec_1_emerald_foothills', 0, scrollPx);
      ribbon.update({ scrollPx, charredCanopyIds: charred, destroyedBridgeIds: destroyed });
    }

    // Verify 0.78× parallax offset differs from 1.00× terrace offset
    expect(ribbon.waterContainer.children).toHaveLength(2);
    expect(ribbon.deepGorgeContainer.children).toHaveLength(2);
    expect(ribbon.terraceContainer.children).toHaveLength(2);

    // Swap biome theme and jump directly to Seg 7 concrete apron
    ribbon.setTheme(BIOME_THEMES.ocean_fleet);
    ribbon.setTheme(BIOME_THEMES.emerald_foothills);
    field.observeTimeline('sec_1_emerald_foothills', 6, 400);
    ribbon.update({ scrollPx: 400, charredCanopyIds: charred, destroyedBridgeIds: destroyed });

    ribbon.destroy();
  });

  it('P0 regression: production loop with interpolated ribbon updates (alpha 0.25/0.5/0.75) across Seg 1->Seg 7 never spuriously resets or flips visible river to concrete', () => {
    const parentL0 = new Container({ label: 'L0_Terrain' });
    const field = new Sector1TerrainField('sec_1_emerald_foothills');
    const ribbon = new TerrainRibbon(parentL0, field, BIOME_THEMES.emerald_foothills);

    const sectorId = 'sec_1_emerald_foothills' as const;
    const alphas = [0.25, 0.5, 0.75] as const;

    // Segment start scroll milestones (chosen so Seg 7 starts cleanly with river at screenY=200 clear of bridges:
    // bridges sit at 390 + k*420 -> 3750 & 4170; at scroll=3920, screenY=200 is worldY=4080, pure water!)
    const segBoundaries = [0, 720, 1_300, 1_900, 2_500, 3_200, 3_920];
    let prevScrollPx = 0;
    let settledScrollPx = 0;
    let segIdx = 0;
    let seg7Ticks = 0;

    field.observeTimeline(sectorId, 0, 0);
    expect(field.getLedgerRevision()).toBe(1);
    expect(field.wasLastTransitionJump()).toBe(false);

    // Step tick-by-tick through Seg 1 -> Seg 7 (plus 30 ticks into Seg 7)
    for (let tick = 1; tick <= 4_200; tick++) {
      prevScrollPx = settledScrollPx;
      // Vary scroll speed like fixed (1.0 px/t) vs elastic ramp (1.5 px/t)
      const stepPx = segIdx % 2 === 1 ? 1.5 : 1.0;
      settledScrollPx += stepPx;

      while (segIdx + 1 < segBoundaries.length && settledScrollPx >= segBoundaries[segIdx + 1]!) {
        segIdx += 1;
      }
      if (segIdx === 6) seg7Ticks += 1;

      // Per-tick settled timeline observation (as in PixiRenderer.onSimTick)
      field.observeTimeline(sectorId, segIdx, settledScrollPx);

      const expectedRevision = segIdx + 1;
      expect(field.getLedgerRevision()).toBe(expectedRevision);
      expect(field.wasLastTransitionJump()).toBe(false);

      // Interleaved sub-frame renders at alpha = 0.25, 0.5, 0.75
      for (const alpha of alphas) {
        const interpolatedScrollPx = prevScrollPx + (settledScrollPx - prevScrollPx) * alpha;

        // Defense-in-depth: even if observeTimeline is called with interpolated scrollPx,
        // jitter tolerance prevents spurious rewind/reset!
        field.observeTimeline(sectorId, segIdx, interpolatedScrollPx);
        ribbon.update({ scrollPx: interpolatedScrollPx });

        expect(field.getLedgerRevision()).toBe(expectedRevision);
        expect(field.wasLastTransitionJump()).toBe(false);

        // On Seg 7 transition tick and immediately after, a visible river point at screenY = 200
        // MUST stay 'water' (NEVER flip to 'concrete'!)
        if (segIdx === 6 && seg7Ticks <= 20) {
          const wy = screenYToWorldY(200, interpolatedScrollPx);
          const env = riverEnvelope(wy, 0);
          const surf = field.sampleSurface(env.centerX, 200, interpolatedScrollPx);
          expect(surf).not.toBe('concrete');
          expect(surf).toBe('water');
        }
      }

      if (seg7Ticks >= 30) break;
    }
    expect(segIdx).toBe(6);
    expect(seg7Ticks).toBe(30);

    // Genuine large rewind (e.g. sortie restart without explicit reset) still resets cleanly
    field.observeTimeline(sectorId, 0, 0);
    expect(field.getLedgerRevision()).toBeGreaterThan(segBoundaries.length);
    expect(field.getTransitions()).toHaveLength(1);

    ribbon.destroy();
  });

  it('P1 regression: same-scroll rewind from segmentIndex=7 @ scrollPx=0 back to segmentIndex=0 @ scrollPx=0 repaints all 388,800 pixels cleanly', () => {
    const sectorId = 'sec_1_emerald_foothills' as const;
    const theme = BIOME_THEMES.emerald_foothills;

    // Reference: fresh TerrainRibbon painted directly at segmentIndex=0, scrollPx=0
    const refParent = new Container({ label: 'L0_Terrain_ref' });
    const refField = new Sector1TerrainField(sectorId);
    const refRibbon = new TerrainRibbon(refParent, refField, theme);
    refField.observeTimeline(sectorId, 0, 0);
    refRibbon.update({ scrollPx: 0 });
    const expectedVisible = refRibbon.readVisibleTerraceRgba(0);
    expect(expectedVisible.length).toBe(RENDER_W * RENDER_H * 4); // 388,800 px × 4 bytes = 1,555,200 bytes

    // Target: start at segmentIndex=7 @ scrollPx=0 (concrete fortress apron)
    const parent = new Container({ label: 'L0_Terrain_rewind' });
    const field = new Sector1TerrainField(sectorId);
    const ribbon = new TerrainRibbon(parent, field, theme);
    field.observeTimeline(sectorId, 7, 0);
    ribbon.update({ scrollPx: 0 });

    // Sanity check: Seg 7 concrete viewport MUST differ substantially from Seg 0 meadow/river viewport
    const seg7Visible = ribbon.readVisibleTerraceRgba(0);
    let seg7DiffBytes = 0;
    for (let i = 0; i < expectedVisible.length; i++) {
      if (seg7Visible[i] !== expectedVisible[i]) seg7DiffBytes++;
    }
    expect(seg7DiffBytes).toBeGreaterThan(500_000);

    // Path A: explicit reset() + observeTimeline(sectorId, 0, 0) at the EXACT same scrollPx=0
    const genBefore = field.getResetGeneration();
    field.reset();
    field.observeTimeline(sectorId, 0, 0);
    expect(field.getResetGeneration()).toBe(genBefore + 1);
    expect(field.wasLastTransitionJump()).toBe(true);
    ribbon.update({ scrollPx: 0 });

    const afterExplicitReset = ribbon.readVisibleTerraceRgba(0);
    let explicitMismatches = 0;
    for (let i = 0; i < expectedVisible.length; i++) {
      if (afterExplicitReset[i] !== expectedVisible[i]) explicitMismatches++;
    }
    expect(explicitMismatches).toBe(0);

    // Path B: jump back to segmentIndex=7 @ scrollPx=0, then implicit rewind observeTimeline(sectorId, 0, 0)
    field.observeTimeline(sectorId, 7, 0);
    ribbon.update({ scrollPx: 0 });
    field.observeTimeline(sectorId, 0, 0);
    ribbon.update({ scrollPx: 0 });

    const afterImplicitRewind = ribbon.readVisibleTerraceRgba(0);
    let implicitMismatches = 0;
    for (let i = 0; i < expectedVisible.length; i++) {
      if (afterImplicitRewind[i] !== expectedVisible[i]) implicitMismatches++;
    }
    expect(implicitMismatches).toBe(0);

    refRibbon.destroy();
    ribbon.destroy();
  });

  it('WT1B generalized 6-biome backdrops, 5 BridgeKinds, BiomeTerrainField registry & TerrainRibbon.setFieldAndTheme()', () => {
    // 1. Audit all 6 BiomeThemeDef deep & water backdrops (Palette Law, iron_rail S<=0.44, distinct visual modes)
    const waterSnapshots: Uint8ClampedArray[] = [];
    for (const biomeId of BIOME_IDS) {
      const theme = BIOME_THEMES[biomeId];
      const deepBuf = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
      paintDeepGorgeRgba(deepBuf, theme, false);
      const deepAudit = auditTerrainRgbaBuffer(deepBuf, `L0a_${biomeId}`);
      expect(deepAudit.checkedPixels, `L0a_${biomeId}`).toBeGreaterThan(50_000);
      expect(deepAudit.violations, `L0a_${biomeId}`).toEqual([]);

      const waterBuf = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
      paintWaterRibbonRgba(waterBuf, theme, false);
      const waterAudit = auditTerrainRgbaBuffer(waterBuf, `L0b_${biomeId}`);
      expect(waterAudit.checkedPixels, `L0b_${biomeId}`).toBeGreaterThan(50_000);
      expect(waterAudit.violations, `L0b_${biomeId}`).toEqual([]);

      if (biomeId === 'iron_rail') {
        for (let i = 0; i < waterBuf.length; i += 4) {
          if (waterBuf[i + 3]! === 0) continue;
          const hsv = rgbToHsv(waterBuf[i]!, waterBuf[i + 1]!, waterBuf[i + 2]!);
          expect(hsv.s, 'iron_rail slag S <= 0.44').toBeLessThanOrEqual(0.44 + 1e-6);
        }
      }
      waterSnapshots.push(waterBuf);
    }
    // Every pair of biomes produces genuinely distinct water backdrop pixels
    for (let i = 0; i < waterSnapshots.length; i++) {
      for (let j = i + 1; j < waterSnapshots.length; j++) {
        let diff = 0;
        const a = waterSnapshots[i]!;
        const b = waterSnapshots[j]!;
        for (let k = 0; k < a.length; k += 16) {
          if (a[k] !== b[k] || a[k + 1] !== b[k + 1] || a[k + 2] !== b[k + 2]) diff++;
        }
        expect(diff, `${BIOME_IDS[i]} vs ${BIOME_IDS[j]} water backdrop`).toBeGreaterThan(500);
      }
    }

    // 2. Audit all 5 BridgeKinds (intact + destroyed) against 5-path Palette Law
    const allBridgeKinds: readonly BridgeKind[] = ['road', 'rail', 'sea_causeway', 'slag_gantry', 'ice_truss'];
    const s1Theme = BIOME_THEMES.emerald_foothills;
    for (const kind of allBridgeKinds) {
      for (const destroyed of [false, true]) {
        const rgba = bakeBridgeStampRgba(s1Theme, kind, destroyed, false);
        expect(rgba.length).toBe(BRIDGE_TEX_W * BRIDGE_TEX_H * 4);
        const res = auditTerrainRgbaBuffer(rgba, `Bridge_${kind}_${destroyed ? 'ruin' : 'intact'}`);
        expect(res.checkedPixels).toBeGreaterThan(500);
        expect(res.violations).toEqual([]);
      }
    }

    // 3. Field factory registry & TerrainRibbon.setFieldAndTheme() with synchronous initialScrollPx repaint
    const customSector = 'sec_2_azure_armada' as const;
    registerTerrainFieldFactory(customSector, (secId) => {
      const f = new Sector1TerrainField(secId);
      return f;
    });
    try {
      const fieldS1 = getTerrainFieldForSector('sec_1_emerald_foothills');
      const fieldS2 = getTerrainFieldForSector(customSector);
      expect(fieldS1.hasDecorativeTrain).toBe(true);
      expect(fieldS2.hasDecorativeTrain).toBe(false);
      expect(fieldS1.waterCorridorBounds2x()).not.toBeNull();
      expect(fieldS2.waterCorridorBounds2x()).toBeNull();

      const parentL0 = new Container({ label: 'L0_Terrain_swap' });
      const ribbon = new TerrainRibbon(parentL0, fieldS1, BIOME_THEMES.emerald_foothills);
      const s1Vram = ribbon.getVramBytes();
      expect(s1Vram).toBeGreaterThan(4 * 1024 * 1024);
      expect(s1Vram).toBeLessThan(6 * 1024 * 1024);

      const s1Sources = ribbon.getGpuSources();
      expect(s1Sources.length).toBeGreaterThanOrEqual(5);

      // Swap field + biome synchronously at initialScrollPx = 180
      ribbon.setFieldAndTheme(fieldS2, BIOME_THEMES.ocean_fleet, 180);
      const visibleAfterSwap = ribbon.readVisibleTerraceRgba(180);
      expect(visibleAfterSwap.length).toBe(RENDER_W * RENDER_H * 4);
      // Terrace pixels were painted cleanly (non-empty) and sources remain live
      let opaqueCount = 0;
      for (let i = 3; i < visibleAfterSwap.length; i += 4) {
        if (visibleAfterSwap[i]! > 0) opaqueCount++;
      }
      expect(opaqueCount).toBeGreaterThan(100_000);
      for (const src of ribbon.getGpuSources()) {
        expect(src.destroyed).toBe(false);
      }

      ribbon.destroy();
      for (const src of ribbon.getGpuSources()) {
        expect(src.destroyed).toBe(true);
      }
    } finally {
      unregisterTerrainFieldFactory(customSector);
    }
  });
});

describe('Wave 3 WT3B — Dedicated S2–S4 BiomeTerrainFields, Zero-Spawn-Surface-Mismatch & Palette Law Audits', () => {
  it('registers dedicated BiomeTerrainField factories for S1, S2, S3, and S4 in getTerrainFieldForSector()', () => {
    const f1 = getTerrainFieldForSector('sec_1_emerald_foothills');
    const f2 = getTerrainFieldForSector('sec_2_azure_armada');
    const f3 = getTerrainFieldForSector('sec_3_foundry_rail');
    const f4 = getTerrainFieldForSector('sec_4_scorched_dune');

    expect(f1).toBeInstanceOf(Sector1TerrainField);
    expect(f2).toBeInstanceOf(Sector2OceanField);
    expect(f3).toBeInstanceOf(Sector3FoundryField);
    expect(f4).toBeInstanceOf(Sector4DuneField);

    expect(f1.hasDecorativeTrain).toBe(true);
    expect(f2.hasDecorativeTrain).toBe(false);
    expect(f3.hasDecorativeTrain).toBe(false);
    expect(f4.hasDecorativeTrain).toBe(false);
  });

  it('S2 Azure Armada (ocean_fleet): transitionWorldY-anchored islands on segs 1,3,5, open sea [88..182] always water, sea_causeway P1-2, elastic continuity & Palette Law', () => {
    const theme = BIOME_THEMES.ocean_fleet;
    expect(theme.hasDestructibleBridges).toBe(true);
    expect(theme.waterKillGeysers).toBe(true);

    // Randomized elastic-transit scroll lengths across 3 distinct pacing profiles
    const profiles = [
      [0, 520, 1_180, 1_790, 2_510, 3_080, 3_760, 4_420],
      [0, 845.5, 1_912.25, 2_605, 3_880.75, 4_620, 5_490.5, 6_210],
      [0, 390, 910, 1_440, 2_120, 2_890, 3_600, 4_250],
    ];

    for (const scrolls of profiles) {
      const field = new Sector2OceanField('sec_2_azure_armada');
      expect(field.waterCorridorBounds2x()).toBeNull();
      expect(field.supportedBridgeKinds).toEqual(['sea_causeway']);

      field.observeTimeline('sec_2_azure_armada', 0, scrolls[0]!);

      for (let seg = 1; seg <= 7; seg++) {
        const scrollPx = scrolls[seg]!;
        // Capture full visible grid BEFORE segment advance to prove zero elastic-seam popping
        const before: SurfaceKind[] = [];
        for (let sy = 0; sy <= PLAYFIELD_H; sy += 12) {
          for (let sx = 0; sx < PLAYFIELD_W; sx += 15) {
            before.push(field.sampleSurface(sx, sy, scrollPx));
          }
        }
        field.observeTimeline('sec_2_azure_armada', seg, scrollPx);
        let idx = 0;
        for (let sy = 0; sy <= PLAYFIELD_H; sy += 12) {
          for (let sx = 0; sx < PLAYFIELD_W; sx += 15) {
            expect(field.sampleSurface(sx, sy, scrollPx), `S2 elastic seam seg=${seg} (${sx},${sy})`).toBe(before[idx]);
            idx++;
          }
        }

        const transitionWorldY = scrollPx + PLAYFIELD_H;

        // Open sea shipping lane [88..182] is ALWAYS 'water' across all worldY
        for (let wyOff = 0; wyOff <= 320; wyOff += 16) {
          const wy = transitionWorldY + wyOff;
          for (let sx = 88; sx <= 182; sx += 6) {
            expect(field.sampleSurfaceAtWorld(sx, wy), `S2 sea lane seg=${seg} x=${sx} wy=${wy}`).toBe('water');
          }
        }

        // Island segments 1, 3, 5 anchor coastal land strictly at [18..72] & [198..252], +30..+240 past transitionWorldY
        if (S2_ISLAND_SEGMENTS.has(seg)) {
          for (let wyOff = S2_ISLAND_OFFSET_START_Y; wyOff <= S2_ISLAND_OFFSET_END_Y; wyOff += 15) {
            const wy = transitionWorldY + wyOff;
            for (const sx of [S2_LEFT_ISLAND_MIN_X, 30, 44, 58, S2_LEFT_ISLAND_MAX_X, S2_RIGHT_ISLAND_MIN_X, 212, 226, 240, S2_RIGHT_ISLAND_MAX_X]) {
              const surf = field.sampleSurfaceAtWorld(sx, wy);
              expect(isNonSolidSurface(surf), `S2 island solid seg=${seg} x=${sx} off=${wyOff} got=${surf}`).toBe(false);
            }
          }
        }
      }

      // Wave 1 Seat 3 P1-2: sea_causeway bridges intact -> 'bridge', destroyed center -> 'water'
      const bridges: TerrainBridgeAnchor[] = [];
      field.queryBridgesInWorldYRange(0, 2_000, bridges);
      expect(bridges.length).toBeGreaterThan(0);
      const b = bridges[0]!;
      expect(b.kind).toBe('sea_causeway');
      expect(b.centerX + b.spanW * 0.5 < 88 || b.centerX - b.spanW * 0.5 > 182).toBe(true);
      expect(field.sampleSurfaceAtWorld(b.centerX, b.worldY)).toBe('bridge');
      field.setDestroyedBridges(new Set([b.id]));
      expect(field.sampleSurfaceAtWorld(b.centerX, b.worldY)).toBe('water');
      expect(field.sampleSurfaceAtWorld(b.centerX - b.spanW * 0.42, b.worldY)).toBe('bridge');
    }

    // Palette Law audit on S2 L0a / L0b / L0c (covering both open ocean & coastal islands)
    const field = new Sector2OceanField('sec_2_azure_armada');
    field.observeTimeline('sec_2_azure_armada', 1, 0);
    const deep = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    const water = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    const terrace = new Uint8ClampedArray(RENDER_W * RENDER_H * 4);
    field.paintDeepBackdrop(deep, theme, false);
    field.paintWaterBackdrop(water, theme, false);
    paintTerraceStripRgba({
      out: terrace,
      width: RENDER_W,
      bufferHeight: RENDER_H,
      minWorldRow2x: 0,
      maxWorldRow2x: RENDER_H - 1,
      field,
      theme,
      premultiply: false,
    });
    expect(auditTerrainRgbaBuffer(deep, 'S2_L0a').violations).toEqual([]);
    expect(auditTerrainRgbaBuffer(water, 'S2_L0b').violations).toEqual([]);
    const tAudit = auditTerrainRgbaBuffer(terrace, 'S2_L0c');
    expect(tAudit.checkedPixels).toBeGreaterThan(20_000);
    expect(tAudit.violations).toEqual([]);
  });

  it('S3 Foundry Rail (iron_rail): 3 rail tracks {68,135,202}, dual slag troughs [0..34]/[236..270], land [44..226], slag_gantry P1-2 & slag S<=0.44', () => {
    const theme = BIOME_THEMES.iron_rail;
    const field = new Sector3FoundryField('sec_3_foundry_rail');
    expect(field.supportedBridgeKinds).toEqual(['slag_gantry']);
    const bounds = field.waterCorridorBounds2x();
    expect(bounds).not.toBeNull();
    expect(bounds!.minX2x).toBe(0);
    expect(bounds!.maxX2x).toBe(RENDER_W);

    field.observeTimeline('sec_3_foundry_rail', 0, 0);
    for (let seg = 1; seg <= 7; seg++) {
      field.observeTimeline('sec_3_foundry_rail', seg, seg * 537.5);
    }

    // 1. All 3 rail tracks {68, 135, 202} (±8 px) ALWAYS return 'rail' across all worldY
    for (let wy = 0; wy <= 5_000; wy += 23) {
      for (const cx of S3_RAIL_TRACK_CENTERS) {
        for (const dx of [-S3_RAIL_HALF_WIDTH, -4, 0, 4, S3_RAIL_HALF_WIDTH]) {
          expect(field.sampleSurfaceAtWorld(cx + dx, wy), `S3 rail x=${cx + dx} wy=${wy}`).toBe('rail');
        }
      }
      // 2. Non-rail land corridor [44..226] NEVER returns 'slag' or 'water'
      for (let sx = 44; sx <= 226; sx += 7) {
        const surf = field.sampleSurfaceAtWorld(sx, wy);
        expect(surf, `S3 land x=${sx} wy=${wy}`).not.toBe('slag');
        expect(surf, `S3 land x=${sx} wy=${wy}`).not.toBe('water');
      }
      // 3. Dual side slag troughs [0..34] & [236..270] return 'slag' (or 'bridge' on an intact slag_gantry)
      for (const sx of [2, 16, S3_SLAG_LEFT_MAX_X, S3_SLAG_RIGHT_MIN_X, 254, 268]) {
        const surf = field.sampleSurfaceAtWorld(sx, wy);
        const onBridge = field.findBridgeNear(sx, worldYToScreenY(wy, 0), 0, 0) !== null;
        expect(surf, `S3 slag x=${sx} wy=${wy}`).toBe(onBridge ? 'bridge' : 'slag');
      }
    }

    // 4. Wave 1 Seat 3 P1-2: slag_gantry intact -> 'bridge', destroyed center -> 'slag'
    const gantries: TerrainBridgeAnchor[] = [];
    field.queryBridgesInWorldYRange(0, 2_000, gantries);
    expect(gantries.length).toBeGreaterThanOrEqual(2);
    const g0 = gantries[0]!;
    expect(g0.kind).toBe('slag_gantry');
    expect(field.sampleSurfaceAtWorld(g0.centerX, g0.worldY)).toBe('bridge');
    field.setDestroyedBridges(new Set([g0.id]));
    expect(field.sampleSurfaceAtWorld(g0.centerX, g0.worldY)).toBe('slag');
    expect(field.sampleSurfaceAtWorld(g0.centerX - g0.spanW * 0.42, g0.worldY)).toBe('bridge');

    // 5. Palette Law audit on S3 L0a / L0b / L0c + strict slag S <= 0.44
    const deep = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    const water = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    const terrace = new Uint8ClampedArray(RENDER_W * RENDER_H * 4);
    field.paintDeepBackdrop(deep, theme, false);
    field.paintWaterBackdrop(water, theme, false);
    paintTerraceStripRgba({
      out: terrace,
      width: RENDER_W,
      bufferHeight: RENDER_H,
      minWorldRow2x: 0,
      maxWorldRow2x: RENDER_H - 1,
      field,
      theme,
      premultiply: false,
    });
    expect(auditTerrainRgbaBuffer(deep, 'S3_L0a').violations).toEqual([]);
    expect(auditTerrainRgbaBuffer(water, 'S3_L0b').violations).toEqual([]);
    expect(auditTerrainRgbaBuffer(terrace, 'S3_L0c').violations).toEqual([]);
    for (let i = 0; i < water.length; i += 4) {
      if (water[i + 3]! === 0) continue;
      expect(rgbToHsv(water[i]!, water[i + 1]!, water[i + 2]!).s).toBeLessThanOrEqual(0.44 + 1e-6);
    }
  });

  it('S4 Scorched Dune (sun_canyon): oasis corridor [114..156] on segs 1..4, null on dry 0,5,6,7, flanks [28..98]/[172..242] never water, elastic continuity & Palette Law', () => {
    const theme = BIOME_THEMES.sun_canyon;
    const profiles = [
      [0, 480, 1_040, 1_610, 2_240, 2_890, 3_520, 4_180],
      [0, 725.5, 1_510.25, 2_390, 3_115.75, 4_020, 4_810.5, 5_640],
    ];

    for (const scrolls of profiles) {
      const field = new Sector4DuneField('sec_4_scorched_dune');
      field.observeTimeline('sec_4_scorched_dune', 0, scrolls[0]!);
      expect(field.waterCorridorBounds2x()).toBeNull();
      // Dry segment 0 has zero water anywhere
      for (let sx = 0; sx < PLAYFIELD_W; sx += 9) {
        expect(field.sampleSurface(sx, 180, scrolls[0]!)).not.toBe('water');
      }

      for (let seg = 1; seg <= 7; seg++) {
        const scrollPx = scrolls[seg]!;
        const before: SurfaceKind[] = [];
        for (let sy = 0; sy <= PLAYFIELD_H; sy += 12) {
          for (let sx = 0; sx < PLAYFIELD_W; sx += 15) {
            before.push(field.sampleSurface(sx, sy, scrollPx));
          }
        }
        field.observeTimeline('sec_4_scorched_dune', seg, scrollPx);
        let idx = 0;
        for (let sy = 0; sy <= PLAYFIELD_H; sy += 12) {
          for (let sx = 0; sx < PLAYFIELD_W; sx += 15) {
            expect(field.sampleSurface(sx, sy, scrollPx), `S4 elastic seam seg=${seg} (${sx},${sy})`).toBe(before[idx]);
            idx++;
          }
        }

        if (seg >= 1 && seg <= 4) {
          expect(field.waterCorridorBounds2x()).toEqual({
            minX2x: S4_OASIS_MIN_X * RENDER_SCALE,
            maxX2x: S4_OASIS_MAX_X * RENDER_SCALE,
          });
          // Well past oasis transition, central oasis centerline is 'water' (or 'bridge' on a crossing)
          const wy = scrollPx + PLAYFIELD_H + S4_OASIS_TRANSITION_PX + 80;
          const cx = oasisCenterX(wy);
          expect(cx).toBeGreaterThanOrEqual(S4_OASIS_MIN_X);
          expect(cx).toBeLessThanOrEqual(S4_OASIS_MAX_X);
          const midSurf = field.sampleSurfaceAtWorld(cx, wy);
          expect(midSurf === 'water' || midSurf === 'bridge').toBe(true);
        } else {
          // Dry bastion segments 5, 6, 7 return null corridor bounds & zero water once past transition
          expect(field.waterCorridorBounds2x()).toBeNull();
          const dryWy = scrollPx + PLAYFIELD_H + S4_OASIS_TRANSITION_PX + 80;
          for (let sx = 0; sx < PLAYFIELD_W; sx += 9) {
            expect(field.sampleSurfaceAtWorld(sx, dryWy), `S4 dry bastion seg=${seg} x=${sx}`).not.toBe('water');
          }
        }

        // Land flanks [28..98] & [172..242] NEVER return 'water' on ANY segment
        for (let wyOff = 0; wyOff <= 280; wyOff += 20) {
          const wy = scrollPx + PLAYFIELD_H + wyOff;
          for (let sx = 28; sx <= 98; sx += 7) {
            expect(field.sampleSurfaceAtWorld(sx, wy), `S4 west flank seg=${seg} x=${sx}`).not.toBe('water');
          }
          for (let sx = 172; sx <= 242; sx += 7) {
            expect(field.sampleSurfaceAtWorld(sx, wy), `S4 east flank seg=${seg} x=${sx}`).not.toBe('water');
          }
        }
      }
    }

    // Palette Law audit on S4 L0a / L0b (full width covering central oasis!) / L0c across oasis + bastion
    const field = new Sector4DuneField('sec_4_scorched_dune');
    field.observeTimeline('sec_4_scorched_dune', 1, 0);
    const deep = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    const water = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    const terrace = new Uint8ClampedArray(RENDER_W * RENDER_H * 4);
    field.paintDeepBackdrop(deep, theme, false);
    field.paintWaterBackdrop(water, theme, false);
    // Confirm central oasis column (x2x = 270) is actually painted in L0b!
    const centerAlpha = water[(100 * RENDER_W + 270) * 4 + 3]!;
    expect(centerAlpha).toBeGreaterThan(200);

    paintTerraceStripRgba({
      out: terrace,
      width: RENDER_W,
      bufferHeight: RENDER_H,
      minWorldRow2x: 0,
      maxWorldRow2x: RENDER_H - 1,
      field,
      theme,
      premultiply: false,
    });
    expect(auditTerrainRgbaBuffer(deep, 'S4_L0a').violations).toEqual([]);
    expect(auditTerrainRgbaBuffer(water, 'S4_L0b').violations).toEqual([]);
    expect(auditTerrainRgbaBuffer(terrace, 'S4_L0c').violations).toEqual([]);
  });

  it('P0-5 S4 1-Frame Water Corridor Glitch Regression: waterSpriteA/B & gorgeSpriteA/B snap to x === 0 immediately on the Seg 4 -> 5 transition frame', () => {
    const parentL0 = new Container({ label: 'L0_Terrain_S4_corridor' });
    const field = new Sector4DuneField('sec_4_scorched_dune');
    const ribbon = new TerrainRibbon(parentL0, field, BIOME_THEMES.sun_canyon);
    try {
      // Advance smoothly from Seg 0 -> Seg 4 (oasis corridor active: minX2x = 228)
      field.observeTimeline('sec_4_scorched_dune', 0, 0);
      ribbon.update({ scrollPx: 0 });
      expect(ribbon.waterContainer.children[0]!.position.x).toBe(0);

      field.observeTimeline('sec_4_scorched_dune', 1, 500);
      ribbon.update({ scrollPx: 500 });
      expect(ribbon.waterContainer.children[0]!.position.x).toBe(S4_OASIS_MIN_X * RENDER_SCALE);

      field.observeTimeline('sec_4_scorched_dune', 4, 2_200);
      ribbon.update({ scrollPx: 2_200 });
      expect(ribbon.waterContainer.children[0]!.position.x).toBe(228);
      expect(ribbon.waterContainer.children[1]!.position.x).toBe(228);

      // Exact Seg 4 -> 5 transition frame: waterCorridorBounds2x() drops to null -> position.x MUST be 0 on THIS VERY FRAME!
      field.observeTimeline('sec_4_scorched_dune', 5, 2_800);
      ribbon.update({ scrollPx: 2_800 });
      expect(ribbon.waterContainer.children[0]!.position.x).toBe(0);
      expect(ribbon.waterContainer.children[1]!.position.x).toBe(0);
      expect(ribbon.deepGorgeContainer.children[0]!.position.x).toBe(0);
      expect(ribbon.deepGorgeContainer.children[1]!.position.x).toBe(0);
      expect(field.getBastionStartWorldY()).toBe(2_800 + PLAYFIELD_H);
    } finally {
      ribbon.destroy();
    }
  });

  it('P0-5 S2 scrollPx = 450 (and 438) Elastic-Seam Bridge Continuity & S4 0.3 px Bridge Sliver Continuity', () => {
    // 1. S2 Azure Armada: visible sea_causeway at worldY = 810 MUST NOT pop when Seg 0 -> 1 hits at scrollPx = 450 or 438!
    for (const seamScroll of [438, 450]) {
      const field = new Sector2OceanField('sec_2_azure_armada');
      field.observeTimeline('sec_2_azure_armada', 0, 0);

      const bridgesBefore: TerrainBridgeAnchor[] = [];
      field.queryBridgesInWorldYRange(seamScroll - BRIDGE_SPAN_H, seamScroll + PLAYFIELD_H + BRIDGE_SPAN_H, bridgesBefore);
      const visibleBefore = bridgesBefore.filter(
        (b) => b.worldY + b.spanH * 0.5 >= seamScroll && b.worldY - b.spanH * 0.5 <= seamScroll + PLAYFIELD_H,
      );
      expect(visibleBefore.some((b) => b.worldY === 810), `S2 scroll=${seamScroll} has visible bridge at 810`).toBe(true);

      const stampsBeforeAll: TerrainStamp[] = [];
      field.queryCanopiesInWorldYRange(seamScroll - 36, seamScroll + PLAYFIELD_H + 36, stampsBeforeAll);
      const visibleStampIdsBefore = stampsBeforeAll
        .filter((s) => s.worldY + s.radius >= seamScroll && s.worldY - s.radius <= seamScroll + PLAYFIELD_H)
        .map((s) => s.id)
        .sort((a, b) => a - b);
      expect(visibleStampIdsBefore, `S2 scroll=${seamScroll} includes radar tower 40001`).toContain(40_001);

      const gridBefore: SurfaceKind[] = [];
      for (let sy = 0; sy <= PLAYFIELD_H; sy += 6) {
        for (let sx = 0; sx < PLAYFIELD_W; sx += 9) {
          gridBefore.push(field.sampleSurface(sx, sy, seamScroll));
        }
      }

      // Cross Seg 0 -> 1 elastic seam at exact seamScroll
      field.observeTimeline('sec_2_azure_armada', 1, seamScroll);

      const bridgesAfter: TerrainBridgeAnchor[] = [];
      field.queryBridgesInWorldYRange(seamScroll - BRIDGE_SPAN_H, seamScroll + PLAYFIELD_H + BRIDGE_SPAN_H, bridgesAfter);
      const visibleAfter = bridgesAfter.filter(
        (b) => b.worldY + b.spanH * 0.5 >= seamScroll && b.worldY - b.spanH * 0.5 <= seamScroll + PLAYFIELD_H,
      );
      expect(visibleAfter, `S2 scroll=${seamScroll} visible bridges preserved`).toEqual(visibleBefore);

      const stampsAfterAll: TerrainStamp[] = [];
      field.queryCanopiesInWorldYRange(seamScroll - 36, seamScroll + PLAYFIELD_H + 36, stampsAfterAll);
      const visibleStampIdsAfter = stampsAfterAll
        .filter((s) => s.worldY + s.radius >= seamScroll && s.worldY - s.radius <= seamScroll + PLAYFIELD_H)
        .map((s) => s.id)
        .sort((a, b) => a - b);
      expect(visibleStampIdsAfter, `S2 scroll=${seamScroll} visible stamp IDs preserved across Seg 0->1`).toEqual(
        visibleStampIdsBefore,
      );

      let idx = 0;
      for (let sy = 0; sy <= PLAYFIELD_H; sy += 6) {
        for (let sx = 0; sx < PLAYFIELD_W; sx += 9) {
          expect(field.sampleSurface(sx, sy, seamScroll), `S2 scroll=${seamScroll} (${sx},${sy})`).toBe(gridBefore[idx]);
          idx++;
        }
      }
    }

    // 2. S4 Scorched Dune: a bridge whose south edge sits 0.3 px below bastionStartWorldY MUST NOT pop across Seg 4 -> 5!
    // Slot 3 bridge sits at worldY = 390 + 3 * 420 = 1650 (south edge = 1638).
    // At scrollPx = 1638.3 - 360 = 1278.3, bastionStartWorldY = 1638.3 -> south edge 1638 is 0.3 px inside viewport!
    const s4 = new Sector4DuneField('sec_4_scorched_dune');
    s4.observeTimeline('sec_4_scorched_dune', 0, 0);
    s4.observeTimeline('sec_4_scorched_dune', 1, 200);
    s4.observeTimeline('sec_4_scorched_dune', 2, 500);
    s4.observeTimeline('sec_4_scorched_dune', 3, 800);
    s4.observeTimeline('sec_4_scorched_dune', 4, 1100);
    const sliverScroll = 1278.3;
    const s4Before: TerrainBridgeAnchor[] = [];
    s4.queryBridgesInWorldYRange(sliverScroll - BRIDGE_SPAN_H, sliverScroll + PLAYFIELD_H + BRIDGE_SPAN_H, s4Before);
    const s4VisibleBefore = s4Before.filter(
      (b) => b.worldY + b.spanH * 0.5 >= sliverScroll && b.worldY - b.spanH * 0.5 <= sliverScroll + PLAYFIELD_H,
    );
    expect(s4VisibleBefore.some((b) => b.worldY === 1650)).toBe(true);
    const surfBefore = s4.sampleSurfaceAtWorld(oasisCenterX(1650), 1638);
    expect(surfBefore).toBe('bridge');

    s4.observeTimeline('sec_4_scorched_dune', 5, sliverScroll);

    const s4After: TerrainBridgeAnchor[] = [];
    s4.queryBridgesInWorldYRange(sliverScroll - BRIDGE_SPAN_H, sliverScroll + PLAYFIELD_H + BRIDGE_SPAN_H, s4After);
    const s4VisibleAfter = s4After.filter(
      (b) => b.worldY + b.spanH * 0.5 >= sliverScroll && b.worldY - b.spanH * 0.5 <= sliverScroll + PLAYFIELD_H,
    );
    expect(s4VisibleAfter).toEqual(s4VisibleBefore);
    expect(s4.sampleSurfaceAtWorld(oasisCenterX(1650), 1638)).toBe('bridge');
  });

  it('P0-5 / WT4-Rem P0-3 & P1-3 Real-Sim S2–S6 Zero-Spawn-Surface-Mismatch & S5 Cryo-Carrier Tread Gate: 0 ground/sea/rail/slag/oasis/crevasse/deck mismatches across live stepped runs', () => {
    const S2_SEA_VESSELS = new Set([
      'enemy_gunboat',
      'enemy_destroyer',
      'enemy_sea_convoy',
      'enemy_heavy_cruiser',
    ]);
    const S3_RAIL_UNITS = new Set(['enemy_rail_locomotive', 'enemy_rail_flak_car', 'enemy_rail_cannon_car']);

    const runs: readonly {
      readonly sectorId:
        | 'sec_2_azure_armada'
        | 'sec_3_foundry_rail'
        | 'sec_4_scorched_dune'
        | 'sec_5_frostbound_perimeter'
        | 'sec_6_sky_citadel';
      readonly seed: number;
      readonly style: 'baseline' | 'mastered';
    }[] = [
      { sectorId: 'sec_2_azure_armada', seed: 20260301, style: 'baseline' },
      { sectorId: 'sec_2_azure_armada', seed: 9091, style: 'mastered' },
      { sectorId: 'sec_3_foundry_rail', seed: 20260301, style: 'baseline' },
      { sectorId: 'sec_3_foundry_rail', seed: 4242, style: 'mastered' },
      { sectorId: 'sec_4_scorched_dune', seed: 20260301, style: 'baseline' },
      { sectorId: 'sec_4_scorched_dune', seed: 7777, style: 'mastered' },
      { sectorId: 'sec_5_frostbound_perimeter', seed: 20260301, style: 'baseline' },
      { sectorId: 'sec_5_frostbound_perimeter', seed: 5050, style: 'mastered' },
      { sectorId: 'sec_6_sky_citadel', seed: 20260301, style: 'baseline' },
      { sectorId: 'sec_6_sky_citadel', seed: 6060, style: 'mastered' },
    ];

    for (const run of runs) {
      const startSectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(run.sectorId);
      const world = createCampaignWorld({
        style: run.style,
        seed: run.seed,
        startSectorId: run.sectorId,
        maxSectorIndex: startSectorIndex,
        p1WeaponId: 'wpn_spread',
      });
      const field = getTerrainFieldForSector(run.sectorId);
      const mismatches: string[] = [];
      const treadWaterSamples: string[] = [];
      let checkedEnemyTicks = 0;
      let checkedTreadSamples = 0;
      let bossTicks = 0;

      while ((world.phase === 'Playing' || world.phase === 'RefitOffer') && world.tick < 20_000) {
        if (world.phase === 'RefitOffer') {
          if (pickRefitOfferForBot(world).length === 0) throw new Error(`Refit Bay stuck at tick ${world.tick}`);
          continue;
        }
        const p1Input = campaignBotInput(run.style, world, 0);
        stepWorld(world, p1Input, 0, CONTENT_REGISTRY, { maxSectorIndex: startSectorIndex });

        const scrollPx = world.timeline.totalScrollPxFx / FX_SCALE;
        field.observeTimeline(world.timeline.sectorId, world.timeline.segmentIndex, scrollPx);

        for (let i = 0; i < world.pools.enemies.length; i++) {
          const e = world.pools.enemies[i]!;
          if (!e.active || e.bossPartId !== null || e.enemyId === null) continue;
          const def = CONTENT_REGISTRY.enemies[e.enemyId];
          if (def.layer !== 'ground') continue;
          const sx = e.x / FX_SCALE;
          const sy = e.y / FX_SCALE;
          if (sy < 0 || sy > PLAYFIELD_H) continue;

          checkedEnemyTicks += 1;
          const surf = field.sampleSurface(sx, sy, scrollPx);
          let bad = false;

          if (run.sectorId === 'sec_2_azure_armada') {
            const parent =
              e.parentEnemyUid >= 0
                ? world.pools.enemies.find((p) => p.active && p.uid === e.parentEnemyUid)
                : undefined;
            const effectiveId = parent?.enemyId ?? e.enemyId;
            if (S2_SEA_VESSELS.has(effectiveId)) {
              bad = surf !== 'water';
            } else {
              bad = isNonSolidSurface(surf);
            }
          } else if (run.sectorId === 'sec_3_foundry_rail') {
            if (S3_RAIL_UNITS.has(e.enemyId)) {
              bad = surf !== 'rail';
            } else {
              bad = isNonSolidSurface(surf);
            }
          } else if (run.sectorId === 'sec_4_scorched_dune' || run.sectorId === 'sec_5_frostbound_perimeter') {
            bad = isNonSolidSurface(surf);
          } else if (run.sectorId === 'sec_6_sky_citadel') {
            bad = surf !== 'deck';
          }

          if (bad && mismatches.length < 10) {
            mismatches.push(
              `${run.sectorId} seed=${run.seed} style=${run.style} tick=${world.tick} seg=${world.timeline.segmentIndex} ` +
                `${e.enemyId} at (${sx.toFixed(1)}, ${sy.toFixed(1)}) scroll=${scrollPx.toFixed(1)} surf=${surf}`,
            );
          }
        }

        // WT4-Rem P0-3: Verify S5 Cryo-Carrier twin treads (offset ±48 px, half-width 9 px, height ±36 px)
        // NEVER sample 'water' across the entire entry and boss patrol fight!
        if (run.sectorId === 'sec_5_frostbound_perimeter' && world.boss.active && world.boss.bossId === 'boss_s5_cryo_carrier') {
          const bx = world.boss.x / FX_SCALE;
          const by = world.boss.y / FX_SCALE;
          for (const treadCenterOff of [-48, 48] as const) {
            for (const dx of [-9, 0, 9] as const) {
              for (const dy of [-36, 0, 36] as const) {
                const tx = bx + treadCenterOff + dx;
                const ty = by + dy;
                if (ty < 0 || ty > PLAYFIELD_H) continue;
                checkedTreadSamples += 1;
                const surf = field.sampleSurface(tx, ty, scrollPx);
                if (surf === 'water' && treadWaterSamples.length < 10) {
                  treadWaterSamples.push(
                    `seed=${run.seed} style=${run.style} tick=${world.tick} boss=(${bx.toFixed(1)},${by.toFixed(1)}) tread=(${tx.toFixed(1)},${ty.toFixed(1)}) surf=${surf}`,
                  );
                }
              }
            }
          }
        }

        if (world.timeline.segmentIndex >= 7) {
          bossTicks += 1;
          // On S5 run through the full boss fight (or >= 1,500 boss ticks) to cover full waypoint cycle;
          // on S2–S4 & S6 verify >= 120 boss ticks.
          const targetBossTicks = run.sectorId === 'sec_5_frostbound_perimeter' ? 1_500 : 120;
          if (bossTicks >= targetBossTicks) break;
        }
      }

      expect(mismatches, `${run.sectorId} (${run.style}) surface mismatches`).toEqual([]);
      expect(checkedEnemyTicks, `${run.sectorId} (${run.style}) checked ground/sea enemy ticks`).toBeGreaterThan(200);
      if (run.sectorId === 'sec_5_frostbound_perimeter') {
        expect(checkedTreadSamples, `S5 (${run.style}) Cryo-Carrier tread samples`).toBeGreaterThan(5_000);
        expect(treadWaterSamples, `S5 (${run.style}) Cryo-Carrier tread water samples`).toEqual([]);
      }
    }
  });
});

describe('Wave 4 WT4B — Dedicated S5 Arctic & S6 Sky Citadel BiomeTerrainFields, v0.8 Ivory Snow & Zero-Spawn-Surface-Mismatch Audits', () => {
  it('registers dedicated BiomeTerrainField factories for S5 (including sec_5_frostbound alias) and S6 in getTerrainFieldForSector()', () => {
    const f5 = getTerrainFieldForSector('sec_5_frostbound_perimeter');
    const f5Alias = getTerrainFieldForSector('sec_5_frostbound');
    const f6 = getTerrainFieldForSector('sec_6_sky_citadel');

    expect(f5).toBeInstanceOf(Sector5ArcticField);
    expect(f5Alias).toBeInstanceOf(Sector5ArcticField);
    expect(f6).toBeInstanceOf(Sector6SkyField);

    expect(f5.hasDecorativeTrain).toBe(false);
    expect(f5Alias.hasDecorativeTrain).toBe(false);
    expect(f6.hasDecorativeTrain).toBe(false);
  });

  it('S5 Frostbound Perimeter (arctic_citadel): ivory snow flats (v0.8 probe), crevasse [112..158] water, shelves [20..102]/[168..250] solid ice/concrete, ice_truss bridge & Palette Law', () => {
    const theme = BIOME_THEMES.arctic_citadel;
    expect(theme.waterMode).toBe('ice');
    expect(theme.hasDestructibleBridges).toBe(true);

    const profiles = [
      [0, 560, 1_180, 1_840, 2_490, 3_150, 3_810, 4_480],
      [0, 740.25, 1_620.5, 2_390, 3_320.75, 4_110, 4_980.5, 5_740],
      [0, 420, 960, 1_510, 2_080, 2_760, 3_420, 4_060],
    ];

    for (const scrolls of profiles) {
      const field = new Sector5ArcticField('sec_5_frostbound_perimeter');
      expect(field.hasDecorativeTrain).toBe(false);
      expect(field.supportedBridgeKinds).toEqual(['ice_truss']);
      expect(field.waterCorridorBounds2x()).toEqual({ minX2x: 224, maxX2x: 316 });

      field.observeTimeline('sec_5_frostbound_perimeter', 0, scrolls[0]!);

      for (let seg = 1; seg <= 7; seg++) {
        const scrollPx = scrolls[seg]!;
        const before: SurfaceKind[] = [];
        for (let sy = 0; sy <= PLAYFIELD_H; sy += 12) {
          for (let sx = 0; sx < PLAYFIELD_W; sx += 15) {
            before.push(field.sampleSurface(sx, sy, scrollPx));
          }
        }
        field.observeTimeline('sec_5_frostbound_perimeter', seg, scrollPx);
        let idx = 0;
        for (let sy = 0; sy <= PLAYFIELD_H; sy += 12) {
          for (let sx = 0; sx < PLAYFIELD_W; sx += 15) {
            expect(field.sampleSurface(sx, sy, scrollPx), `S5 elastic seam seg=${seg} (${sx},${sy})`).toBe(before[idx]);
            idx++;
          }
        }
      }

      // Flanking shelves [20..102] & [168..250] (including all S5 ground spawn lanes [32..96] & [174..238])
      // MUST ALWAYS return solid `'ice'` or `'concrete'` (NEVER water!)
      for (let wy = 0; wy <= 5_400; wy += 23) {
        for (const sx of [S5_LEFT_SHELF_MIN_X, 32, 64, 96, S5_LEFT_SHELF_MAX_X, S5_RIGHT_SHELF_MIN_X, 174, 206, 238, S5_RIGHT_SHELF_MAX_X]) {
          const surf = field.sampleSurfaceAtWorld(sx, wy);
          expect(surf === 'ice' || surf === 'concrete', `S5 shelf x=${sx} wy=${wy} got=${surf}`).toBe(true);
        }
        // Central crevasse centerline strictly inside [112..158] returns 'water' (or 'bridge' on ice_truss spans)
        const cx = crevasseCenterX(wy);
        expect(cx).toBeGreaterThan(S5_CREVASSE_MIN_X);
        expect(cx).toBeLessThan(S5_CREVASSE_MAX_X);
        const cSurf = field.sampleSurfaceAtWorld(cx, wy);
        expect(cSurf === 'water' || cSurf === 'bridge', `S5 crevasse center wy=${wy} got=${cSurf}`).toBe(true);
      }

      // Destructible ice_truss bridge intact -> 'bridge', destroyed center -> 'water', abutments -> 'bridge'
      const bridges: TerrainBridgeAnchor[] = [];
      field.queryBridgesInWorldYRange(0, 2_000, bridges);
      expect(bridges.length).toBeGreaterThan(0);
      const b = bridges[0]!;
      expect(b.kind).toBe('ice_truss');
      expect(field.sampleSurfaceAtWorld(b.centerX, b.worldY)).toBe('bridge');
      field.setDestroyedBridges(new Set([b.id]));
      expect(field.sampleSurfaceAtWorld(b.centerX, b.worldY)).toBe('water');
      expect(field.sampleSurfaceAtWorld(b.centerX - b.spanW * 0.42, b.worldY)).toBe('bridge');
    }

    // Palette Law + S5 ivory snow flats audit across L0a / L0b / L0c (early snow flats + late citadel pads)
    const field = new Sector5ArcticField('sec_5_frostbound_perimeter');
    field.observeTimeline('sec_5_frostbound_perimeter', 0, 0);
    const deep = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    const water = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    const terrace = new Uint8ClampedArray(RENDER_W * RENDER_H * 4);
    field.paintDeepBackdrop(deep, theme, false);
    field.paintWaterBackdrop(water, theme, false);
    paintTerraceStripRgba({
      out: terrace,
      width: RENDER_W,
      bufferHeight: RENDER_H,
      minWorldRow2x: 0,
      maxWorldRow2x: RENDER_H - 1,
      field,
      theme,
      premultiply: false,
    });
    expect(auditTerrainRgbaBuffer(deep, 'S5_L0a').violations).toEqual([]);
    expect(auditTerrainRgbaBuffer(water, 'S5_L0b').violations).toEqual([]);
    const tAudit = auditTerrainRgbaBuffer(terrace, 'S5_L0c_snow');
    expect(tAudit.checkedPixels).toBeGreaterThan(200_000);
    expect(tAudit.violations).toEqual([]);

    // v0.8 probe (plan §6 step 0.4): shelves [20..102] & [168..250] are cool ivory snow (V >= 0.72) with
    // blue shadows; every pixel obeys the terrain law and every tinted snow pixel (V >= 0.5, i.e. not the
    // dark pipeline hardware) stays cool (H 180°–240°).
    let snowChecked = 0;
    let snowBright = 0;
    let minSnowV = 1;
    for (let row = 0; row < RENDER_H; row++) {
      for (let px = 0; px < RENDER_W; px++) {
        const lx = (px + 0.5) / RENDER_SCALE;
        const onShelf =
          (lx >= S5_LEFT_SHELF_MIN_X && lx <= S5_LEFT_SHELF_MAX_X) ||
          (lx >= S5_RIGHT_SHELF_MIN_X && lx <= S5_RIGHT_SHELF_MAX_X);
        if (!onShelf) continue;
        const idx = (row * RENDER_W + px) * 4;
        const a = terrace[idx + 3]!;
        expect(a).toBe(255);
        const hsv = rgbToHsv(terrace[idx]!, terrace[idx + 1]!, terrace[idx + 2]!);
        if (hsv.v < minSnowV) minSnowV = hsv.v;
        if (hsv.v >= 0.72) snowBright++;
        expect(hsv.v, `S5 snow flat px(${px},${row}) V`).toBeGreaterThanOrEqual(0.14 - 1e-6);
        expect(hsv.v, `S5 snow flat px(${px},${row}) V`).toBeLessThanOrEqual(TERRAIN_LIMITS.maxV + 1e-6);
        expect(hsv.s, `S5 snow flat px(${px},${row}) S`).toBeLessThanOrEqual(TERRAIN_LIMITS.maxS + 1e-6);
        if (hsv.s > 0.15 && hsv.v >= 0.5) {
          expect(hsv.h, `S5 snow flat px(${px},${row}) cool shadow H`).toBeGreaterThanOrEqual(180);
          expect(hsv.h, `S5 snow flat px(${px},${row}) cool shadow H`).toBeLessThanOrEqual(240);
        }
        snowChecked++;
      }
    }
    expect(snowChecked).toBeGreaterThan(150_000);
    expect(snowBright / snowChecked, 'S5 shelves are mostly bright snow (V >= 0.72)').toBeGreaterThan(0.6);
    expect(minSnowV).toBeLessThan(0.25); // crisp cast sastrugi & pipeline shadows active!

    // Also audit Seg 6 armored arctic perimeter concrete pads
    field.observeTimeline('sec_5_frostbound_perimeter', 6, 0);
    paintTerraceStripRgba({
      out: terrace,
      width: RENDER_W,
      bufferHeight: RENDER_H,
      minWorldRow2x: 0,
      maxWorldRow2x: RENDER_H - 1,
      field,
      theme,
      premultiply: false,
    });
    expect(auditTerrainRgbaBuffer(terrace, 'S5_L0c_citadel').violations).toEqual([]);
  });

  it('S6 Sky Citadel (sky_armada): dual-depth sky, seg 0..1 & 6..7 cloud_abyss (alpha 0), seg 2..5 transitionWorldY-anchored deck [28..242], elastic continuity & Palette Law', () => {
    const theme = BIOME_THEMES.sky_armada;
    expect(theme.deepBackdropParallaxRatio).toBe(0.55);
    expect(theme.waterParallaxRatio).toBe(0.65);
    expect(theme.waterMode).toBe('cloud_sea');
    expect(theme.hasDestructibleBridges).toBe(false);

    const profiles = [
      [0, 520, 1_140, 1_860, 2_540, 3_210, 3_920, 4_600],
      [0, 780.5, 1_690.25, 2_480, 3_410.75, 4_290, 5_120.5, 5_900],
      [0, 410, 890, 1_470, 2_090, 2_720, 3_360, 4_010],
    ];

    for (const scrolls of profiles) {
      const field = new Sector6SkyField('sec_6_sky_citadel');
      expect(field.hasDecorativeTrain).toBe(false);
      expect(field.supportedBridgeKinds).toEqual([]);
      expect(field.waterCorridorBounds2x()).toBeNull();

      field.observeTimeline('sec_6_sky_citadel', 0, scrolls[0]!);

      let seg2TransY = 0;
      let segEndTransY = 0;
      let seg6ScrollPx = 0;

      for (let seg = 1; seg <= 7; seg++) {
        const scrollPx = scrolls[seg]!;
        const before: SurfaceKind[] = [];
        for (let sy = 0; sy <= PLAYFIELD_H; sy += 12) {
          for (let sx = 0; sx < PLAYFIELD_W; sx += 15) {
            before.push(field.sampleSurface(sx, sy, scrollPx));
          }
        }
        field.observeTimeline('sec_6_sky_citadel', seg, scrollPx);
        let idx = 0;
        for (let sy = 0; sy <= PLAYFIELD_H; sy += 12) {
          for (let sx = 0; sx < PLAYFIELD_W; sx += 15) {
            expect(field.sampleSurface(sx, sy, scrollPx), `S6 elastic seam seg=${seg} (${sx},${sy})`).toBe(before[idx]);
            idx++;
          }
        }

        if (seg === S6_DECK_START_SEG) seg2TransY = scrollPx + PLAYFIELD_H;
        if (seg === S6_DECK_END_SEG) segEndTransY = scrollPx + PLAYFIELD_H;
        if (seg === 6) seg6ScrollPx = scrollPx;
      }

      expect(field.getDeckStartWorldY()).toBe(seg2TransY + S6_DECK_START_OFFSET_Y);
      expect(field.getDeckEndWorldY()).toBe(segEndTransY + S6_DECK_END_OFFSET_Y);

      // Seg 0..1 (below seg2TransY + 40): pure 'cloud_abyss' everywhere
      for (let wy = 0; wy < seg2TransY + S6_DECK_START_OFFSET_Y; wy += 47) {
        for (const sx of [10, 28, 48, 135, 222, 242, 260]) {
          expect(field.sampleSurfaceAtWorld(sx, wy), `S6 seg0..1 x=${sx} wy=${wy}`).toBe('cloud_abyss');
        }
      }

      // Seg 2..4 through Seg 5 stern anchor: 'deck' strictly inside [28..242], 'cloud_abyss' outside!
      for (let wy = seg2TransY + S6_DECK_START_OFFSET_Y; wy <= segEndTransY + S6_DECK_END_OFFSET_Y; wy += 53) {
        for (const sx of [S6_DECK_MIN_X, 48, 90, 135, 180, 222, S6_DECK_MAX_X]) {
          expect(field.sampleSurfaceAtWorld(sx, wy), `S6 deck inside x=${sx} wy=${wy}`).toBe('deck');
        }
        for (const sx of [0, 12, 27, 243, 258, 269]) {
          expect(field.sampleSurfaceAtWorld(sx, wy), `S6 deck outside x=${sx} wy=${wy}`).toBe('cloud_abyss');
        }
      }

      // First campaign Seg 6 frame: 0 opaque L0c pixels & 0 visible stamps inside [seg6ScrollPx, seg6ScrollPx + PLAYFIELD_H]!
      const seg6FrameBuf = new Uint8ClampedArray(RENDER_W * RENDER_H * 4);
      const seg6MinRow2x = Math.round(seg6ScrollPx * RENDER_SCALE);
      paintTerraceStripRgba({
        out: seg6FrameBuf,
        width: RENDER_W,
        bufferHeight: RENDER_H,
        minWorldRow2x: seg6MinRow2x,
        maxWorldRow2x: seg6MinRow2x + RENDER_H - 1,
        field,
        theme,
        premultiply: false,
      });
      let seg6OpaquePixels = 0;
      for (let i = 3; i < seg6FrameBuf.length; i += 4) {
        if (seg6FrameBuf[i]! > 0) seg6OpaquePixels++;
      }
      expect(seg6OpaquePixels, 'S6 first Seg 6 frame has 0 non-transparent L0c pixels').toBe(0);

      const seg6Stamps: TerrainStamp[] = [];
      field.queryCanopiesInWorldYRange(seg6ScrollPx - 36, seg6ScrollPx + PLAYFIELD_H + 36, seg6Stamps);
      const seg6VisibleStamps = seg6Stamps.filter(
        (s) => s.worldY + s.radius >= seg6ScrollPx && s.worldY - s.radius <= seg6ScrollPx + PLAYFIELD_H,
      );
      expect(seg6VisibleStamps, 'S6 first Seg 6 frame has 0 visible props').toHaveLength(0);

      // Seg 6..7 (strictly above segEndTransY + S6_DECK_END_OFFSET_Y): pure 'cloud_abyss' everywhere!
      for (let wy = segEndTransY + S6_DECK_END_OFFSET_Y + 1; wy <= segEndTransY + 900; wy += 43) {
        for (const sx of [10, 48, 135, 222, 260]) {
          expect(field.sampleSurfaceAtWorld(sx, wy), `S6 seg6..7 x=${sx} wy=${wy}`).toBe('cloud_abyss');
        }
      }

      const bridges: TerrainBridgeAnchor[] = [];
      expect(field.queryBridgesInWorldYRange(0, 6_000, bridges)).toBe(0);
    }

    // Verify L0c_Terrace alpha === 0 everywhere on seg 0..1 AND on direct Boss Practice jump to seg 7
    const abyssField = new Sector6SkyField('sec_6_sky_citadel');
    abyssField.observeTimeline('sec_6_sky_citadel', 0, 0);
    const abyssTerrace = new Uint8ClampedArray(RENDER_W * RENDER_H * 4);
    paintTerraceStripRgba({
      out: abyssTerrace,
      width: RENDER_W,
      bufferHeight: RENDER_H,
      minWorldRow2x: 0,
      maxWorldRow2x: RENDER_H - 1,
      field: abyssField,
      theme,
      premultiply: false,
    });
    for (let i = 3; i < abyssTerrace.length; i += 4) {
      expect(abyssTerrace[i]).toBe(0);
    }

    const bossPracticeField = new Sector6SkyField('sec_6_sky_citadel');
    bossPracticeField.observeTimeline('sec_6_sky_citadel', 7, 0);
    expect(bossPracticeField.sampleSurface(135, 180, 0)).toBe('cloud_abyss');
    paintTerraceStripRgba({
      out: abyssTerrace,
      width: RENDER_W,
      bufferHeight: RENDER_H,
      minWorldRow2x: 0,
      maxWorldRow2x: RENDER_H - 1,
      field: bossPracticeField,
      theme,
      premultiply: false,
    });
    for (let i = 3; i < abyssTerrace.length; i += 4) {
      expect(abyssTerrace[i]).toBe(0);
    }

    // Palette Law audit on S6 L0a / L0b / L0c (covering full fortress deck + prow/stern caps)
    const deckField = new Sector6SkyField('sec_6_sky_citadel');
    deckField.observeTimeline('sec_6_sky_citadel', 0, 0);
    deckField.observeTimeline('sec_6_sky_citadel', 1, 100);
    deckField.observeTimeline('sec_6_sky_citadel', 2, 200); // deckStart = 200 + 360 + 40 = 600
    deckField.observeTimeline('sec_6_sky_citadel', 3, 400);
    deckField.observeTimeline('sec_6_sky_citadel', 4, 500);
    deckField.observeTimeline('sec_6_sky_citadel', 5, 550);
    deckField.observeTimeline('sec_6_sky_citadel', 6, 580); // deckEnd = 580 + 360 = 940

    const deep = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    const water = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    const deckTerrace = new Uint8ClampedArray(RENDER_W * RENDER_H * 4);
    deckField.paintDeepBackdrop(deep, theme, false);
    deckField.paintWaterBackdrop(water, theme, false);
    paintTerraceStripRgba({
      out: deckTerrace,
      width: RENDER_W,
      bufferHeight: RENDER_H,
      minWorldRow2x: 1_160, // wy = 580 (covers prow taper, full deck body, and stern taper!)
      maxWorldRow2x: 1_160 + RENDER_H - 1,
      field: deckField,
      theme,
      premultiply: false,
    });
    expect(auditTerrainRgbaBuffer(deep, 'S6_L0a').violations).toEqual([]);
    expect(auditTerrainRgbaBuffer(water, 'S6_L0b').violations).toEqual([]);
    const dAudit = auditTerrainRgbaBuffer(deckTerrace, 'S6_L0c_deck');
    expect(dAudit.checkedPixels).toBeGreaterThan(150_000);
    expect(dAudit.violations).toEqual([]);
  });

  it('WT2B S2–S6 Visual Overhaul: anchored S2 causeways & distinct islands, 3-Act S3 foundry, S4 convoy roads, non-pine biome L0d stamps & HybridSpriteAtlas binding', () => {
    // 1. S2 Azure Armada: EVERY sea_causeway has solid anchor piers on both ends, zero overlap with [88..182],
    //    and Seg 1 vs Seg 3 vs Seg 5 coastal islands are visually differentiated!
    const s2 = new Sector2OceanField('sec_2_azure_armada');
    s2.observeTimeline('sec_2_azure_armada', 0, 0);
    const s2Bridges: TerrainBridgeAnchor[] = [];
    s2.queryBridgesInWorldYRange(0, 2_000, s2Bridges);
    expect(s2Bridges.length).toBeGreaterThanOrEqual(4);
    for (const b of s2Bridges) {
      const westEnd = b.centerX - b.spanW * 0.5;
      const eastEnd = b.centerX + b.spanW * 0.5;
      expect(sampleNavalLandmarkAtWorld(westEnd + 1, b.worldY), `S2 bridge ${b.id} west anchor`).not.toBeNull();
      expect(sampleNavalLandmarkAtWorld(eastEnd - 1, b.worldY), `S2 bridge ${b.id} east anchor`).not.toBeNull();
      // Destroyed bridge center stays strictly open 'water'
      expect(sampleNavalLandmarkAtWorld(b.centerX, b.worldY), `S2 bridge ${b.id} center clear`).toBeNull();
    }
    for (let wy = 0; wy <= 2_400; wy += 19) {
      for (let x = 88; x <= 182; x += 6) {
        expect(sampleNavalLandmarkAtWorld(x, wy), `S2 shipping lane x=${x} wy=${wy}`).toBeNull();
      }
    }

    // Visually compare S2 Seg 1 (volcanic fuel tanks) vs Seg 3 (naval drydock) vs Seg 5 (sea-fortress)
    const renderS2Island = (seg: 1 | 3 | 5): Uint8ClampedArray => {
      const f = new Sector2OceanField('sec_2_azure_armada');
      f.observeTimeline('sec_2_azure_armada', seg, 0);
      const buf = new Uint8ClampedArray(RENDER_W * RENDER_H * 4);
      paintTerraceStripRgba({
        out: buf,
        width: RENDER_W,
        bufferHeight: RENDER_H,
        minWorldRow2x: 0,
        maxWorldRow2x: RENDER_H - 1,
        field: f,
        theme: BIOME_THEMES.ocean_fleet,
        premultiply: false,
      });
      expect(auditTerrainRgbaBuffer(buf, `S2_seg${seg}`).violations).toEqual([]);
      return buf;
    };
    const s2Seg1 = renderS2Island(1);
    const s2Seg3 = renderS2Island(3);
    const s2Seg5 = renderS2Island(5);
    const diffPx = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
      let d = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) d++;
      }
      return d;
    };
    expect(diffPx(s2Seg1, s2Seg3)).toBeGreaterThan(20_000);
    expect(diffPx(s2Seg3, s2Seg5)).toBeGreaterThan(20_000);
    expect(diffPx(s2Seg1, s2Seg5)).toBeGreaterThan(20_000);

    // 2. S3 Foundry: 3-Act progression (Seg 0 Yard vs Seg 3 Smelter Core vs Seg 6 Fortress Deck) passes Palette Law & differs visibly
    const renderS3Act = (seg: 0 | 3 | 6): Uint8ClampedArray => {
      const f = new Sector3FoundryField('sec_3_foundry_rail');
      f.observeTimeline('sec_3_foundry_rail', seg, 200);
      const buf = new Uint8ClampedArray(RENDER_W * RENDER_H * 4);
      paintTerraceStripRgba({
        out: buf,
        width: RENDER_W,
        bufferHeight: RENDER_H,
        minWorldRow2x: 400,
        maxWorldRow2x: 400 + RENDER_H - 1,
        field: f,
        theme: BIOME_THEMES.iron_rail,
        premultiply: false,
      });
      expect(auditTerrainRgbaBuffer(buf, `S3_seg${seg}`).violations).toEqual([]);
      return buf;
    };
    const s3Act1 = renderS3Act(0);
    const s3Act2 = renderS3Act(3);
    const s3Act3 = renderS3Act(6);
    expect(diffPx(s3Act1, s3Act2)).toBeGreaterThan(15_000);
    expect(diffPx(s3Act2, s3Act3)).toBeGreaterThan(40_000);

    // 3. S4 Dune: twin supply convoy roads at x = 68 & 202 return 'road' (solid!), bastion Seg 6 airstrip passes Palette Law
    const s4 = new Sector4DuneField('sec_4_scorched_dune');
    s4.observeTimeline('sec_4_scorched_dune', 0, 0);
    for (const rx of S4_CONVOY_ROAD_CENTERS) {
      expect(s4.sampleSurfaceAtWorld(rx, 180)).toBe('road');
    }
    const s4Bastion = new Sector4DuneField('sec_4_scorched_dune');
    s4Bastion.observeTimeline('sec_4_scorched_dune', 6, 0);
    const s4Buf = new Uint8ClampedArray(RENDER_W * RENDER_H * 4);
    paintTerraceStripRgba({
      out: s4Buf,
      width: RENDER_W,
      bufferHeight: RENDER_H,
      minWorldRow2x: 0,
      maxWorldRow2x: RENDER_H - 1,
      field: s4Bastion,
      theme: BIOME_THEMES.sun_canyon,
      premultiply: false,
    });
    expect(auditTerrainRgbaBuffer(s4Buf, 'S4_airstrip_seg6').violations).toEqual([]);

    // 4. S2–S6 non-pine L0d stamps bind cleanly against REAL HybridSpriteAtlas packs (0 pine fallback, 0 missing sprites!)
    const coreBaked = bakeCoreSprites({ includeNormals: false });
    const hybrid = createHybridSpriteAtlas(coreBaked, { includeNormals: false });
    try {
      const checks: readonly {
        readonly sectorId:
          | 'sec_2_azure_armada'
          | 'sec_3_foundry_rail'
          | 'sec_4_scorched_dune'
          | 'sec_5_frostbound_perimeter'
          | 'sec_6_sky_citadel';
        readonly expectedKinds: readonly string[];
        readonly setup: (f: ReturnType<typeof getTerrainFieldForSector>) => void;
      }[] = [
        {
          sectorId: 'sec_2_azure_armada',
          expectedKinds: ['island_palm', 'rock'],
          setup: (f) => f.observeTimeline('sec_2_azure_armada', 1, 0),
        },
        {
          sectorId: 'sec_3_foundry_rail',
          expectedKinds: ['foundry_gantry', 'foundry_vat'],
          setup: (f) => f.observeTimeline('sec_3_foundry_rail', 2, 0),
        },
        {
          sectorId: 'sec_4_scorched_dune',
          expectedKinds: ['island_palm', 'desert_ruin'],
          setup: (f) => f.observeTimeline('sec_4_scorched_dune', 2, 0),
        },
        {
          sectorId: 'sec_5_frostbound_perimeter',
          expectedKinds: ['ice_spire'],
          setup: (f) => f.observeTimeline('sec_5_frostbound_perimeter', 1, 0),
        },
        {
          sectorId: 'sec_6_sky_citadel',
          expectedKinds: ['deck_pylon', 'aerial_arch'],
          setup: (f) => f.observeTimeline('sec_6_sky_citadel', 3, 0),
        },
      ];

      for (const { sectorId, expectedKinds, setup } of checks) {
        hybrid.mountSectorPack(sectorId, bakeSectorPack(sectorId, { includeNormals: false }));
        const field = getTerrainFieldForSector(sectorId);
        setup(field);
        const stamps: TerrainStamp[] = [];
        field.queryCanopiesInWorldYRange(0, 600, stamps);
        expect(stamps.length, `${sectorId} emits L0d props`).toBeGreaterThan(0);

        const kindsFound = new Set<string>();
        for (const st of stamps) {
          expect(st.kind, `${sectorId} stamp ${st.id} must not be S1 pine canopy`).toBeDefined();
          expect(st.kind).not.toBe('canopy');
          kindsFound.add(st.kind!);
          for (const charred of [false, true] as const) {
            const cands = resolveStampSpriteCandidates(st.kind, st.variant, charred);
            expect(cands, `${sectorId} ${st.kind} candidates`).not.toBeNull();
            expect(
              cands!.some((id) => hybrid.has(id)),
              `${sectorId} ${st.kind} (charred=${charred}) resolves in HybridSpriteAtlas`,
            ).toBe(true);
          }
        }
        for (const k of expectedKinds) {
          expect(kindsFound.has(k), `${sectorId} emits stamp.kind=${k}`).toBe(true);
        }
      }

      // S6 Seg 0..1 & Seg 6..7 (Boss Practice) MUST emit 0 L0d stamps over open cloud_abyss!
      const s6Empty = new Sector6SkyField('sec_6_sky_citadel');
      s6Empty.observeTimeline('sec_6_sky_citadel', 7, 0);
      const s6Stamps: TerrainStamp[] = [];
      expect(s6Empty.queryCanopiesInWorldYRange(0, 1_000, s6Stamps)).toBe(0);
    } finally {
      hybrid.destroy();
    }
  });

  it('WT2-Rem-Render P0-4 & P0-5: real campaign S6 Seg 5->6 first frame has 0 opaque L0c pixels & 0 visible stamps, and S3 Seg 3 furnace grates strictly obey V <= 0.45 across all 5 display paths', () => {
    // 1. P0-4: Real stepped campaign runs of Sector 6 (baseline & mastered) through Seg 5 -> Seg 6 transition
    const s6Theme = BIOME_THEMES.sky_armada;
    const s6Runs: readonly { readonly seed: number; readonly style: 'baseline' | 'mastered' }[] = [
      { seed: 20260301, style: 'baseline' },
      { seed: 6060, style: 'mastered' },
    ];
    for (const run of s6Runs) {
      const startSectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf('sec_6_sky_citadel');
      const world = createCampaignWorld({
        style: run.style,
        seed: run.seed,
        startSectorId: 'sec_6_sky_citadel',
        maxSectorIndex: startSectorIndex,
        p1WeaponId: 'wpn_spread',
      });
      const field = new Sector6SkyField('sec_6_sky_citadel');
      const parentL0 = new Container({ label: `L0_S6_seg5_6_${run.style}` });
      const ribbon = new TerrainRibbon(parentL0, field, s6Theme);
      let checkedSeg6FirstFrame = false;
      try {
        while ((world.phase === 'Playing' || world.phase === 'RefitOffer') && world.tick < 20_000) {
          if (world.phase === 'RefitOffer') {
            if (pickRefitOfferForBot(world).length === 0) throw new Error(`Refit Bay stuck at tick ${world.tick}`);
            continue;
          }
          const p1Input = campaignBotInput(run.style, world, 0);
          stepWorld(world, p1Input, 0, CONTENT_REGISTRY, { maxSectorIndex: startSectorIndex });
          const scrollPx = world.timeline.totalScrollPxFx / FX_SCALE;
          field.observeTimeline(world.timeline.sectorId, world.timeline.segmentIndex, scrollPx);
          if (world.timeline.segmentIndex === 6 && !checkedSeg6FirstFrame) {
            ribbon.update({ scrollPx });
            const visibleRgba = ribbon.readVisibleTerraceRgba(scrollPx);
            let nonTransparent = 0;
            for (let i = 3; i < visibleRgba.length; i += 4) {
              if (visibleRgba[i]! > 0) nonTransparent++;
            }
            expect(nonTransparent, `S6 (${run.style}) first Seg 6 frame opaque L0c pixels`).toBe(0);

            const stamps: TerrainStamp[] = [];
            field.queryCanopiesInWorldYRange(scrollPx - 36, scrollPx + PLAYFIELD_H + 36, stamps);
            const visibleStamps = stamps.filter(
              (s) => s.worldY + s.radius >= scrollPx && s.worldY - s.radius <= scrollPx + PLAYFIELD_H,
            );
            expect(visibleStamps, `S6 (${run.style}) first Seg 6 frame visible L0d stamps`).toHaveLength(0);
            checkedSeg6FirstFrame = true;
            break;
          }
        }
      } finally {
        ribbon.destroy();
      }
      expect(checkedSeg6FirstFrame, `S6 (${run.style}) reached Seg 6`).toBe(true);
    }

    // 2. P0-5: Feature-specific S3 Seg 3 furnace-grate V <= 0.45 & 0 forbidden-band hits across all 5 display paths
    const s3Theme = BIOME_THEMES.iron_rail;
    const s3Field = new Sector3FoundryField('sec_3_foundry_rail');
    s3Field.observeTimeline('sec_3_foundry_rail', 3, 200);
    const minRow2x = 400; // wy = 200..560
    const s3Buf = new Uint8ClampedArray(RENDER_W * RENDER_H * 4);
    paintTerraceStripRgba({
      out: s3Buf,
      width: RENDER_W,
      bufferHeight: RENDER_H,
      minWorldRow2x: minRow2x,
      maxWorldRow2x: minRow2x + RENDER_H - 1,
      field: s3Field,
      theme: s3Theme,
      premultiply: false,
    });
    let gratePixelsChecked = 0;
    let maxGrateV = 0;
    for (let row = 0; row < RENDER_H; row++) {
      const worldRow2x = minRow2x + (RENDER_H - 1 - row);
      const wy = (worldRow2x + 0.5) / RENDER_SCALE;
      const furnacePeriodY = ((wy % 96) + 96) % 96;
      if (furnacePeriodY < 24 || furnacePeriodY > 68) continue;
      for (let px = 0; px < RENDER_W; px++) {
        const lx = (px + 0.5) / RENDER_SCALE;
        const inPitX = (lx >= 84 && lx <= 118) || (lx >= 152 && lx <= 186);
        if (!inPitX) continue;
        const idx = (row * RENDER_W + px) * 4;
        const r = s3Buf[idx]!;
        const g = s3Buf[idx + 1]!;
        const b = s3Buf[idx + 2]!;
        expect(s3Buf[idx + 3]).toBe(255);
        const hsv = rgbToHsv(r, g, b);
        if (hsv.v > maxGrateV) maxGrateV = hsv.v;
        expect(hsv.v, `S3 Seg 3 furnace grate px(${px},${row}) V <= 0.45`).toBeLessThanOrEqual(0.45 + 1e-6);
        expect(hsv.s, `S3 Seg 3 furnace grate px(${px},${row}) S <= 0.43`).toBeLessThanOrEqual(0.43 + 1e-6);
        expect(isInForbiddenBulletBand(r, g, b), `S3 grate raw forbidden`).toBe(false);
        for (const [mName, matrix] of ALL_A11Y_MATRICES) {
          const [mr, mg, mb] = applyColorMatrix(matrix, r, g, b, 255);
          expect(isInForbiddenBulletBand(mr, mg, mb), `S3 grate ${mName} forbidden`).toBe(false);
        }
        gratePixelsChecked++;
      }
    }
    expect(gratePixelsChecked).toBeGreaterThan(20_000);
    expect(maxGrateV).toBeLessThanOrEqual(0.45 + 1e-6);
  });
});
