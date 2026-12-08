/**
 * Fire Sharker v0.3 — Wave 2 WT2A Headless Craft, Palette Law, IoU & Shelf-Atlas Audit.
 *
 * Audits every native 2× sprite from:
 *  - `src/render/sprites/bakery/airframes.ts` (4 Hangar warbirds × P1/P2 × 5 banks + compat + prop/jet/pods/drones)
 *  - `src/render/sprites/bakery/enemies.ts` (14 ground enemies, 7 air enemies, 3 destructible ordnance)
 *  - `src/render/sprites/bakery/bossS1.ts` (20 Boss S1 Colossus sprites on L2_GroundUnits)
 *  - `src/render/sprites/atlas.ts` (2048×1024 shelf-packer, 1px gutter extrusion, safe single-frame override)
 */
import { describe, expect, it, vi } from 'vitest';
import { Assets, BufferImageSource, Rectangle, Texture, type Spritesheet } from 'pixi.js';
import { LIVERY_ORDER } from '@content/liveries';
import { CONTENT_REGISTRY } from '@content/registry';
import type { AirframeId, EnemyId, LiveryId } from '@content/types';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import { huskKindForEnemyId } from '@render/livingWorld';
import { ENEMY_SPLIT_TURRETS, ENEMY_SPRITES, SEA_WAKE_ENEMIES } from '@render/renderer';
import { appendArcBoltSamples, isFlameTipFrame } from '@render/vfx';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  ORDNANCE,
  applyColorMatrix,
  isInAmberBand,
  isInForbiddenBulletBand,
  rgbToHsv,
  type ColorMatrix,
} from '@render/palette';
import {
  BOSS_S1_VISUAL_SPEC,
  BOSS_S2_VISUAL_SPEC,
  BOSS_S3_VISUAL_SPEC,
  BOSS_S4_VISUAL_SPEC,
  BOSS_S5_VISUAL_SPEC,
  BOSS_S6_VISUAL_SPEC,
  getBossVisualSpec,
} from '@render/bossVisuals';
import {
  ATLAS_GUTTER_PX,
  ATLAS_PAGE_H,
  ATLAS_PAGE_W,
  CORE_EMISSIVE_PAGE_H,
  CORE_EMISSIVE_PAGE_W,
  EMISSIVE_PAGE_H,
  EMISSIVE_PAGE_W,
  LIVERY_CACHE_MAX_ENTRIES,
  SECTOR_ATLAS_PAGE_H,
  SECTOR_ATLAS_PAGE_W,
  SILHOUETTE_PAGE_H,
  SILHOUETTE_PAGE_W,
  ATLAS_VRAM_BUDGET_BYTES,
  SECTOR_ATLAS_VRAM_BUDGET_BYTES,
  createHybridSpriteAtlas,
  createPixiAtlas,
  loadAsepriteSheet,
  type SpriteId,
} from '@render/sprites/atlas';
import {
  CORE_SPRITE_IDS,
  FALLBACK_TILE_SPRITE_IDS,
  SECTOR_1_SPRITE_IDS,
  bakeCoreSprites,
  bakeSectorPack,
} from '@render/sprites/proceduralBakery';
import {
  AIRFRAME_PROPULSION,
  AIRFRAME_WING_POD_SOCKETS,
  BANK_TRANSFORMS,
  airframeSpriteId,
  bakeAirframeLivery2x,
  bakeAirframeSprites2x,
  bankSideScale,
  type BankIdx,
} from '@render/sprites/bakery/airframes';
import {
  BOSS_S1_CORE_CENTER_2X,
  BOSS_S1_SCAR_SIZE_2X,
  BOSS_S1_TREAD_SIZE_2X,
  BOSS_S1_TURRET_SOCKETS_2X,
  bakeBossS1Sprites2x,
} from '@render/sprites/bakery/bossS1';
import { bakeEnemySprites2x } from '@render/sprites/bakery/enemies';
import type { BakedSprite2x } from '@render/sprites/bakery/px2x';

const airframeMap = bakeAirframeSprites2x();
const enemyMap = bakeEnemySprites2x();
const bossMap = bakeBossS1Sprites2x();

const allUnitsMap = new Map<string, BakedSprite2x>([...airframeMap, ...enemyMap, ...bossMap]);
const allUnits = [...allUnitsMap.values()];

const AUDIT_MATRICES: readonly (readonly [string, ColorMatrix | null])[] = [
  ['raw', null],
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX],
];

function* opaquePixels(s: { readonly rgba: Uint8ClampedArray }): Generator<readonly [number, number, number, number, number]> {
  for (let i = 0; i < s.rgba.length; i += 4) {
    const a = s.rgba[i + 3]!;
    if (a > 0) yield [s.rgba[i]!, s.rgba[i + 1]!, s.rgba[i + 2]!, a, i >> 2];
  }
}

function silhouetteIoU(a: BakedSprite2x, b: BakedSprite2x): number {
  expect(a.width).toBe(b.width);
  expect(a.height).toBe(b.height);
  let inter = 0;
  let union = 0;
  for (let i = 0; i < a.width * a.height; i++) {
    const oa = a.rgba[i * 4 + 3]! > 0;
    const ob = b.rgba[i * 4 + 3]! > 0;
    if (oa && ob) inter++;
    if (oa || ob) union++;
  }
  return union === 0 ? 0 : inter / union;
}

function measureTonalDepth(s: BakedSprite2x): { readonly steps: number; readonly delta: number } {
  const steps = new Set<number>();
  let minV = 1;
  let maxV = 0;
  for (const [r, g, b] of opaquePixels(s)) {
    const v = rgbToHsv(r, g, b).v;
    steps.add(Math.round(v * 100));
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  return { steps: steps.size, delta: maxV - minV };
}

function wingHalfSpan(s: BakedSprite2x, side: 'left' | 'right'): number {
  const cx = s.width / 2;
  let maxDist = 0;
  for (let y = 0; y < s.height; y++) {
    for (let x = 0; x < s.width; x++) {
      if (s.rgba[(y * s.width + x) * 4 + 3]! === 0) continue;
      if (side === 'left' && x < cx) maxDist = Math.max(maxDist, cx - x);
      if (side === 'right' && x >= cx) maxDist = Math.max(maxDist, x + 1 - cx);
    }
  }
  return maxDist;
}

describe('Wave 2 WT2A — Native 2× Airframes, Enemies, Boss S1 & Shelf-Packed Atlas', () => {
  it('bakes complete manifests with exact 2× dimensions, layers, anchors & determinism', () => {
    // 1. Airframes: 40 chassis×pilot×bank + 6 compat + 3 prop + 3 afterburner + 3 wing pods + 3 drones = 58
    expect(airframeMap.size).toBe(58);
    const chassisIds: readonly AirframeId[] = [
      'chassis_balanced',
      'chassis_interceptor',
      'chassis_gunship',
      'chassis_phantom',
    ];
    const banks: readonly BankIdx[] = [-2, -1, 0, 1, 2];
    for (const cid of chassisIds) {
      expect(AIRFRAME_WING_POD_SOCKETS[cid]).toHaveLength(2);
      expect(AIRFRAME_PROPULSION[cid].offsets.length).toBeGreaterThanOrEqual(1);
      for (const pilot of [0, 1] as const) {
        for (const b of banks) {
          const id = airframeSpriteId(cid, pilot, b);
          const sp = airframeMap.get(id);
          expect(sp, id).toBeDefined();
          expect([sp!.width, sp!.height, sp!.pixelScale, sp!.layer], id).toEqual([40, 44, 2, 'L3_AirUnits']);
        }
      }
    }
    // Backward-compatible plane_p{1,2}_{center,left,right} match balanced b0/bm2/bp2 pixel-for-pixel
    for (const [compat, src] of [
      ['plane_p1_center', 'airframe_balanced_p1_b0'],
      ['plane_p1_left', 'airframe_balanced_p1_bm2'],
      ['plane_p1_right', 'airframe_balanced_p1_bp2'],
      ['plane_p2_center', 'airframe_balanced_p2_b0'],
      ['plane_p2_left', 'airframe_balanced_p2_bm2'],
      ['plane_p2_right', 'airframe_balanced_p2_bp2'],
    ] as const) {
      expect(Buffer.from(airframeMap.get(compat)!.rgba).equals(Buffer.from(airframeMap.get(src)!.rgba)), compat).toBe(
        true,
      );
    }

    // Auxiliary propulsion, wing pods & 2× wingman drones
    const expectedAirframeAux: Readonly<Record<string, readonly [number, number]>> = {
      fx_prop_blur_0: [16, 4],
      fx_prop_blur_1: [16, 4],
      fx_prop_blur_2: [16, 4],
      fx_afterburner_0: [12, 16],
      fx_afterburner_1: [12, 16],
      fx_afterburner_2: [12, 16],
      wing_pod_lv2: [6, 10],
      wing_pod_lv3: [6, 10],
      wing_pod_lv4: [6, 10],
      drone_flank: [20, 20],
      drone_micro_missile: [20, 20],
      drone_point_defense: [20, 20],
    };
    for (const [id, [w, h]] of Object.entries(expectedAirframeAux)) {
      const sp = airframeMap.get(id);
      expect(sp, id).toBeDefined();
      expect([sp!.width, sp!.height, sp!.pixelScale, sp!.layer], id).toEqual([w, h, 2, 'L3_AirUnits']);
    }

    // 2. Enemies & Ordnance: 14 ground + 7 air + 3 ordnance = 24
    expect(enemyMap.size).toBe(24);
    const expectedEnemies: Readonly<Record<string, readonly [number, number, string]>> = {
      enemy_infantry: [16, 16, 'L2_GroundUnits'],
      enemy_infantry_1: [16, 16, 'L2_GroundUnits'],
      enemy_tank_light: [36, 40, 'L2_GroundUnits'],
      enemy_tank_light_turret: [24, 30, 'L2_GroundUnits'],
      enemy_tank_heavy: [48, 56, 'L2_GroundUnits'],
      enemy_tank_heavy_turret: [32, 40, 'L2_GroundUnits'],
      enemy_bunker_closed: [44, 44, 'L2_GroundUnits'],
      enemy_bunker_half: [44, 44, 'L2_GroundUnits'],
      enemy_bunker_open: [44, 44, 'L2_GroundUnits'],
      enemy_aa_turret: [32, 32, 'L2_GroundUnits'],
      enemy_aa_turret_gun: [24, 28, 'L2_GroundUnits'],
      enemy_fuel_depot: [36, 36, 'L2_GroundUnits'],
      enemy_bomb_depot: [40, 40, 'L2_GroundUnits'],
      enemy_supply_convoy: [40, 68, 'L2_GroundUnits'],
      enemy_fighter_scout: [32, 32, 'L3_AirUnits'],
      enemy_flank_interceptor: [36, 36, 'L3_AirUnits'],
      enemy_missile_corvette: [48, 44, 'L3_AirUnits'],
      enemy_heavy_gunship: [60, 52, 'L3_AirUnits'],
      enemy_boss_drone: [24, 24, 'L3_AirUnits'],
      blimp_red_carrier: [52, 88, 'L3_AirUnits'],
      zeppelin_retrofit: [72, 108, 'L3_AirUnits'],
      ordnance_missile: [16, 32, 'L5_ExplosionsPickups'],
      ordnance_mine: [28, 28, 'L5_ExplosionsPickups'],
      ordnance_heavy_rocket: [24, 40, 'L5_ExplosionsPickups'],
    };
    for (const [id, [w, h, layer]] of Object.entries(expectedEnemies)) {
      const sp = enemyMap.get(id);
      expect(sp, id).toBeDefined();
      expect([sp!.width, sp!.height, sp!.pixelScale, sp!.layer], id).toEqual([w, h, 2, layer]);
    }

    // 3. Boss S1 Colossus: 20 sprites, ALL on L2_GroundUnits
    expect(bossMap.size).toBe(20);
    expect(BOSS_S1_CORE_CENTER_2X).toEqual([116, 76]);
    expect(BOSS_S1_TURRET_SOCKETS_2X).toEqual({
      fl: [68, 104],
      fr: [162, 104],
      rl: [68, 44],
      rr: [162, 44],
    });
    const expectedBoss: Readonly<Record<string, readonly [number, number]>> = {
      boss_s1_hull: [232, 152],
      boss_s1_treads_0: BOSS_S1_TREAD_SIZE_2X,
      boss_s1_treads_1: BOSS_S1_TREAD_SIZE_2X,
      boss_s1_treads_2: BOSS_S1_TREAD_SIZE_2X,
      boss_s1_treads_3: BOSS_S1_TREAD_SIZE_2X,
      boss_s1_hull_scar_1: BOSS_S1_SCAR_SIZE_2X,
      boss_s1_hull_scar_2: BOSS_S1_SCAR_SIZE_2X,
      boss_s1_hull_scar_3: BOSS_S1_SCAR_SIZE_2X,
      boss_s1_hulk_split: [232, 152],
      boss_s1_turret_fl: [36, 36],
      boss_s1_turret_fr: [36, 36],
      boss_s1_turret_rl: [40, 40],
      boss_s1_turret_rr: [40, 40],
      boss_s1_turret_wreck: [36, 36],
      boss_s1_turret_wreck_1: [36, 36],
      boss_s1_core_bay: [64, 56],
      boss_s1_shutter_left: [28, 48],
      boss_s1_shutter_right: [28, 48],
      boss_s1_core_locked: [64, 56],
      boss_s1_core_exposed: [64, 56],
    };
    expect(BOSS_S1_TREAD_SIZE_2X).toEqual([34, 144]);
    expect(BOSS_S1_SCAR_SIZE_2X).toEqual([82, 136]);
    for (const [id, [w, h]] of Object.entries(expectedBoss)) {
      const sp = bossMap.get(id);
      expect(sp, id).toBeDefined();
      expect([sp!.width, sp!.height, sp!.pixelScale, sp!.layer], id).toEqual([w, h, 2, 'L2_GroundUnits']);
    }

    // Determinism & buffer integrity across all 101 sprites
    const again = new Map<string, BakedSprite2x>([
      ...bakeAirframeSprites2x(),
      ...bakeEnemySprites2x(),
      ...bakeBossS1Sprites2x(),
    ]);
    for (const s of allUnits) {
      const expectedBytes = s.width * s.height * 4;
      expect(s.rgba.length, s.id).toBe(expectedBytes);
      expect([...opaquePixels(s)].length, `${s.id} empty`).toBeGreaterThan(0);
      expect(s.anchorX, s.id).toBeGreaterThanOrEqual(0);
      expect(s.anchorX, s.id).toBeLessThanOrEqual(1);
      expect(s.anchorY, s.id).toBeGreaterThanOrEqual(0);
      expect(s.anchorY, s.id).toBeLessThanOrEqual(1);
      if (s.normalRgba) expect(s.normalRgba.length, `${s.id} normalRgba`).toBe(expectedBytes);
      if (s.emissiveRgba) expect(s.emissiveRgba.length, `${s.id} emissiveRgba`).toBe(expectedBytes);
      expect(Buffer.from(again.get(s.id)!.rgba).equals(Buffer.from(s.rgba)), `${s.id} deterministic`).toBe(true);
    }
  });

  it('obeys the Toaplan Palette Law: 0 forbidden-band pixels raw + all 4 CVD/HC matrices across every unit sprite', () => {
    for (const [label, matrix] of AUDIT_MATRICES) {
      const bad: string[] = [];
      for (const s of allUnits) {
        let count = 0;
        let sample = '';
        for (const [r0, g0, b0, a0, idx] of opaquePixels(s)) {
          const [r, g, b] = matrix ? applyColorMatrix(matrix, r0, g0, b0, a0) : [r0, g0, b0];
          if (isInForbiddenBulletBand(r, g, b)) {
            count++;
            if (!sample) sample = ` (${idx % s.width},${Math.floor(idx / s.width)}) rgb(${r},${g},${b})`;
          }
        }
        if (count > 0) bad.push(`${s.id}[${label}]: ${count}px${sample}`);
      }
      expect(bad, `forbidden-band leaks under ${label}`).toEqual([]);
    }
  });

  it('guarantees distinct silhouettes (pairwise IoU < 0.70) across all 4 Hangar airframes (b0) and foreshortened banking', () => {
    const chassisIds: readonly AirframeId[] = [
      'chassis_balanced',
      'chassis_interceptor',
      'chassis_gunship',
      'chassis_phantom',
    ];
    for (const pilot of [0, 1] as const) {
      for (let i = 0; i < chassisIds.length; i++) {
        for (let j = i + 1; j < chassisIds.length; j++) {
          const a = airframeMap.get(airframeSpriteId(chassisIds[i]!, pilot, 0))!;
          const b = airframeMap.get(airframeSpriteId(chassisIds[j]!, pilot, 0))!;
          const iou = silhouetteIoU(a, b);
          expect(iou, `IoU(${a.id}, ${b.id}) = ${iou.toFixed(3)}`).toBeLessThan(0.7);
        }
      }
    }

    // Banking foreshortening check: bm2 narrows left wing, bp2 narrows right wing
    for (const cid of chassisIds) {
      const b0 = airframeMap.get(airframeSpriteId(cid, 0, 0))!;
      const bm2 = airframeMap.get(airframeSpriteId(cid, 0, -2))!;
      const bp2 = airframeMap.get(airframeSpriteId(cid, 0, 2))!;
      expect(wingHalfSpan(bm2, 'left'), `${cid} bm2 left foreshorten`).toBeLessThan(wingHalfSpan(b0, 'left'));
      expect(wingHalfSpan(bp2, 'right'), `${cid} bp2 right foreshorten`).toBeLessThan(wingHalfSpan(b0, 'right'));
    }
  });

  it('passes anti-flatness craft gate (>= 4 brightness steps AND >= 0.12 value delta) on every 2× airframe, enemy, and Boss hull', () => {
    const craftSprites: BakedSprite2x[] = [
      // All 40 airframes + 6 compat + 2 drones
      ...[...airframeMap.values()].filter(
        (s) => s.id.startsWith('airframe_') || s.id.startsWith('plane_') || s.id.startsWith('drone_'),
      ),
      // All 24 enemies & ordnance
      ...enemyMap.values(),
      // Boss hull, treads, wreck, turrets, core bay, shutters, compat cores
      ...[...bossMap.values()].filter((s) => !s.id.startsWith('boss_s1_hull_scar_')),
    ];

    for (const s of craftSprites) {
      const { steps, delta } = measureTonalDepth(s);
      expect(steps, `${s.id} brightness steps`).toBeGreaterThanOrEqual(4);
      expect(delta, `${s.id} lit-vs-shadow delta`).toBeGreaterThanOrEqual(0.12);
    }
  });

  it('enforces strict Destructible Ordnance rules (L5, 0 magenta, 0 amber, >= 8 ice-white warhead px)', () => {
    for (const id of ['ordnance_missile', 'ordnance_mine', 'ordnance_heavy_rocket'] as const) {
      const sp = enemyMap.get(id)!;
      expect(sp.layer).toBe('L5_ExplosionsPickups');
      let iceWhite = 0;
      let amber = 0;
      let magenta = 0;
      for (const [r, g, b] of opaquePixels(sp)) {
        if (isInForbiddenBulletBand(r, g, b)) magenta++;
        if (isInAmberBand(r, g, b)) amber++;
        const hex = (r << 16) | (g << 8) | b;
        if (hex === ORDNANCE.warhead || hex === ORDNANCE.warheadFlash) iceWhite++;
      }
      expect(magenta, `${id} magenta`).toBe(0);
      expect(amber, `${id} amber`).toBe(0);
      expect(iceWhite, `${id} ice-white warhead px`).toBeGreaterThanOrEqual(8);
      expect(sp.emissiveRgba?.length, `${id} emissive`).toBe(sp.width * sp.height * 4);
    }
  });

  it('bakes valid normalRgba and emissiveRgba sidecar maps on unit sprites', () => {
    const checkHasEmissive = (id: string) => {
      const sp = allUnitsMap.get(id)!;
      expect(sp.emissiveRgba, `${id} emissiveRgba`).toBeDefined();
      let lit = 0;
      for (let i = 3; i < sp.emissiveRgba!.length; i += 4) {
        if (sp.emissiveRgba![i]! > 0) lit++;
      }
      expect(lit, `${id} emissive px`).toBeGreaterThan(0);
    };

    for (const id of [
      'airframe_balanced_p1_b0',
      'airframe_interceptor_p2_b0',
      'airframe_gunship_p1_b0',
      'airframe_phantom_p2_b0',
      'fx_afterburner_1',
      'wing_pod_lv4',
      'drone_flank',
      'drone_micro_missile',
      'drone_point_defense',
      'enemy_boss_drone',
      'boss_s1_hull',
      'boss_s1_core_bay',
      'boss_s1_core_exposed',
      'boss_s1_hulk_split',
    ]) {
      checkHasEmissive(id);
    }

    // Check normal map has non-default tangent vectors on shaded units
    for (const id of ['airframe_balanced_p1_b0', 'enemy_tank_heavy', 'boss_s1_hull', 'boss_s1_turret_fl']) {
      const sp = allUnitsMap.get(id)!;
      expect(sp.normalRgba, `${id} normalRgba`).toBeDefined();
      let varied = 0;
      for (let i = 0; i < sp.width * sp.height; i++) {
        if (sp.rgba[i * 4 + 3]! === 0) continue;
        if (sp.normalRgba![i * 4]! !== 128 || sp.normalRgba![i * 4 + 1]! !== 128) varied++;
      }
      expect(varied, `${id} varied normal vectors`).toBeGreaterThan(50);
    }
  });

  it('shelf-packs into right-sized pages with decoupled emissive sheet, >= 1px extruded gutters, and keeps sibling frames intact on single-frame override()', () => {
    const atlas = createPixiAtlas(allUnitsMap);
    expect(atlas.ids.length).toBe(allUnitsMap.size);
    // Should pack all 101 sprites into 1 albedo (1024×1024) + 1 normal (1024×1024) + 1 decoupled emissive (512×512) page!
    expect(atlas.pageSources.length).toBeGreaterThanOrEqual(3);
    for (const src of atlas.pageSources) {
      expect(src.destroyed).toBe(false);
      if (src.label.includes('emissive')) {
        expect([src.width, src.height]).toEqual([512, 512]);
      } else {
        expect([src.width, src.height]).toEqual([ATLAS_PAGE_W, ATLAS_PAGE_H]);
      }
    }

    // Verify paired textures, pixelScale, and >= 1px non-overlapping gutters on shared page
    const targetId = 'airframe_balanced_p1_b0' as SpriteId;
    const siblingId = 'airframe_gunship_p1_b0' as SpriteId;
    const bossId = 'boss_s1_hull' as SpriteId;

    const targetBefore = atlas.entry(targetId);
    const siblingBefore = atlas.entry(siblingId);
    const bossEntry = atlas.entry(bossId);

    expect(targetBefore.pixelScale).toBe(2);
    expect(targetBefore.normalTexture).not.toBeNull();
    expect(targetBefore.emissiveTexture).not.toBeNull();
    expect(siblingBefore.texture.source).toBe(targetBefore.texture.source);
    expect(bossEntry.texture.source).toBe(targetBefore.texture.source);

    // Every packed frame sits inset by >= ATLAS_GUTTER_PX with non-overlapping padded boxes
    const boxes: Array<{ id: string; x0: number; y0: number; x1: number; y1: number; src: unknown }> = [];
    for (const id of atlas.ids) {
      const e = atlas.entry(id);
      const f = e.texture.frame;
      expect(f.x).toBeGreaterThanOrEqual(ATLAS_GUTTER_PX);
      expect(f.y).toBeGreaterThanOrEqual(ATLAS_GUTTER_PX);
      expect(f.x + f.width + ATLAS_GUTTER_PX).toBeLessThanOrEqual(e.texture.source.width);
      expect(f.y + f.height + ATLAS_GUTTER_PX).toBeLessThanOrEqual(e.texture.source.height);
      boxes.push({
        id,
        x0: f.x - ATLAS_GUTTER_PX,
        y0: f.y - ATLAS_GUTTER_PX,
        x1: f.x + f.width + ATLAS_GUTTER_PX,
        y1: f.y + f.height + ATLAS_GUTTER_PX,
        src: e.texture.source,
      });
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        if (a.src !== b.src) continue;
        const overlap = a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
        expect(overlap, `gutter overlap ${a.id} vs ${b.id}`).toBe(false);
      }
    }

    // Verify 1px edge-extrusion gutter copies edge pixels cleanly on an opaque-edged sprite (boss_s1_shutter_left)
    const shutterEntry = atlas.entry('boss_s1_shutter_left' as SpriteId);
    const sf = shutterEntry.texture.frame;
    const pageBuf = (shutterEntry.texture.source as BufferImageSource).resource as Uint8ClampedArray;
    const pageW = shutterEntry.texture.source.width;
    const insideOff = (sf.y * pageW + sf.x) * 4;
    const topGutterOff = ((sf.y - 1) * pageW + sf.x) * 4;
    const leftGutterOff = (sf.y * pageW + (sf.x - 1)) * 4;
    const cornerGutterOff = ((sf.y - 1) * pageW + (sf.x - 1)) * 4;
    expect(pageBuf[insideOff + 3]).toBeGreaterThan(0);
    expect([...pageBuf.slice(topGutterOff, topGutterOff + 4)]).toEqual([...pageBuf.slice(insideOff, insideOff + 4)]);
    expect([...pageBuf.slice(leftGutterOff, leftGutterOff + 4)]).toEqual([...pageBuf.slice(insideOff, insideOff + 4)]);
    expect([...pageBuf.slice(cornerGutterOff, cornerGutterOff + 4)]).toEqual([
      ...pageBuf.slice(insideOff, insideOff + 4),
    ]);

    // Single-frame override() safety: replacing targetId MUST NOT destroy shared shelf page or sibling frames!
    const customSource1 = new BufferImageSource({
      resource: new Uint8ClampedArray(40 * 44 * 4).fill(255),
      width: 40,
      height: 44,
      format: 'rgba8unorm',
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'nearest',
    });
    const customTex1 = new Texture({ source: customSource1, label: 'override:1' });
    const sharedAlbedoSource = targetBefore.texture.source;
    const sharedNormalSource = targetBefore.normalTexture!.source;
    const sharedEmissiveSource = targetBefore.emissiveTexture!.source;

    atlas.override(targetId, customTex1, { pixelScale: 2 });

    expect(atlas.get(targetId)).toBe(customTex1);
    expect(atlas.entry(targetId).origin).toBe('aseprite');
    expect(targetBefore.texture.destroyed).toBe(true);
    // Shared shelf sources MUST remain 100% live!
    expect(sharedAlbedoSource.destroyed).toBe(false);
    expect(sharedNormalSource.destroyed).toBe(false);
    expect(sharedEmissiveSource.destroyed).toBe(false);
    // Every sibling frame on the same page MUST remain 100% intact & drawable!
    const siblingAfter = atlas.entry(siblingId);
    expect(siblingAfter.texture.destroyed).toBe(false);
    expect(siblingAfter.texture.source.destroyed).toBe(false);
    expect(siblingAfter.normalTexture!.destroyed).toBe(false);
    expect(siblingAfter.normalTexture!.source.destroyed).toBe(false);
    expect(siblingAfter.emissiveTexture!.destroyed).toBe(false);
    expect(siblingAfter.emissiveTexture!.source.destroyed).toBe(false);

    // Overriding the unshared override a second time DOES destroy customSource1 cleanly
    const customSource2 = new BufferImageSource({
      resource: new Uint8ClampedArray(40 * 44 * 4).fill(200),
      width: 40,
      height: 44,
      format: 'rgba8unorm',
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'nearest',
    });
    const customTex2 = new Texture({ source: customSource2, label: 'override:2' });
    atlas.override(targetId, customTex2, { pixelScale: 2 });

    expect(customTex1.destroyed).toBe(true);
    expect(customSource1.destroyed).toBe(true);
    expect(customTex2.destroyed).toBe(false);
    expect(customSource2.destroyed).toBe(false);
    expect(sharedAlbedoSource.destroyed).toBe(false);

    // Destroying the atlas cleans up every unique shared page source and remaining unshared overrides
    atlas.destroy();
    expect(sharedAlbedoSource.destroyed).toBe(true);
    expect(sharedNormalSource.destroyed).toBe(true);
    expect(sharedEmissiveSource.destroyed).toBe(true);
    expect(customSource2.destroyed).toBe(true);
    expect(() => atlas.entry(siblingId)).toThrow();
  });

  it('preserves ownsSource: false external Textures/sources via atlas-local wrappers and destroys shared ownsSource: true sources cleanly', async () => {
    const atlas = createPixiAtlas(allUnitsMap);
    const idA = 'airframe_balanced_p1_b0' as SpriteId;
    const idB = 'airframe_gunship_p1_b0' as SpriteId;
    const idC = 'airframe_interceptor_p1_b0' as SpriteId;
    const idD = 'airframe_phantom_p1_b0' as SpriteId;

    // 1. ownsSource: false wraps incoming Textures so override() and destroy() NEVER destroy external Textures or sources
    const extSrc = new BufferImageSource({
      resource: new Uint8ClampedArray(64 * 64 * 4).fill(255),
      width: 64,
      height: 64,
      format: 'rgba8unorm',
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'nearest',
    });
    const extNormSrc = new BufferImageSource({
      resource: new Uint8ClampedArray(64 * 64 * 4).fill(128),
      width: 64,
      height: 64,
      format: 'rgba8unorm',
      alphaMode: 'no-premultiply-alpha',
      scaleMode: 'nearest',
    });
    const extTex = new Texture({
      source: extSrc,
      frame: new Rectangle(4, 4, 40, 44),
      orig: new Rectangle(0, 0, 40, 44),
      trim: new Rectangle(0, 0, 40, 44),
      rotate: 0,
      label: 'ext:albedo',
    });
    const extNorm = new Texture({
      source: extNormSrc,
      frame: new Rectangle(8, 8, 40, 44),
      orig: new Rectangle(0, 0, 40, 44),
      trim: new Rectangle(0, 0, 40, 44),
      rotate: 0,
      label: 'ext:normal',
    });

    atlas.override(idA, extTex, { normalTexture: extNorm, pixelScale: 2, ownsSource: false });
    const entryA = atlas.entry(idA);
    // Wrapped in atlas-local Texture instances sharing the underlying source & frame metadata
    expect(entryA.texture).not.toBe(extTex);
    expect(entryA.texture.source).toBe(extSrc);
    expect([entryA.texture.frame.x, entryA.texture.frame.y, entryA.texture.frame.width, entryA.texture.frame.height]).toEqual([4, 4, 40, 44]);
    expect(entryA.normalTexture).not.toBe(extNorm);
    expect(entryA.normalTexture!.source).toBe(extNormSrc);

    // 2. Multi-frame shared ownsSource: true source stays alive when one frame is replaced and IS destroyed on atlas.destroy()
    const ownedSharedSrc = new BufferImageSource({
      resource: new Uint8ClampedArray(128 * 64 * 4).fill(220),
      width: 128,
      height: 64,
      format: 'rgba8unorm',
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'nearest',
    });
    const ownedFrame1 = new Texture({ source: ownedSharedSrc, frame: new Rectangle(0, 0, 40, 44), label: 'owned:1' });
    const ownedFrame2 = new Texture({ source: ownedSharedSrc, frame: new Rectangle(44, 0, 40, 44), label: 'owned:2' });
    atlas.override(idB, ownedFrame1, { pixelScale: 2, ownsSource: true });
    atlas.override(idC, ownedFrame2, { pixelScale: 2, ownsSource: true });

    // Overriding idB with a different source keeps ownedSharedSrc alive while idC still references it
    const ownedSoloSrc = new BufferImageSource({
      resource: new Uint8ClampedArray(40 * 44 * 4).fill(180),
      width: 40,
      height: 44,
      format: 'rgba8unorm',
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'nearest',
    });
    const ownedSoloTex = new Texture({ source: ownedSoloSrc, label: 'owned:solo' });
    atlas.override(idB, ownedSoloTex, { pixelScale: 2, ownsSource: true });
    expect(ownedFrame1.destroyed).toBe(true);
    expect(ownedSharedSrc.destroyed).toBe(false);
    expect(ownedFrame2.destroyed).toBe(false);

    // 3. loadAsepriteSheet validates paired normal/emissive sidecars (skips mismatched dimensions/rotate/trim safely)
    const goodSidecar = new Texture({
      source: extNormSrc,
      frame: new Rectangle(0, 0, 40, 44),
      orig: new Rectangle(0, 0, 40, 44),
      rotate: 0,
    });
    const badSidecar = new Texture({
      source: extNormSrc,
      frame: new Rectangle(0, 0, 32, 32), // mismatched dimensions!
      orig: new Rectangle(0, 0, 32, 32),
      rotate: 0,
    });
    const sheetAlbedo = new Texture({
      source: extSrc,
      frame: new Rectangle(0, 0, 40, 44),
      orig: new Rectangle(0, 0, 40, 44),
      rotate: 0,
    });
    const loadSpy = vi.spyOn(Assets, 'load').mockImplementation((async (url: string) => {
      if (url === 'albedo.json') {
        return { textureSource: extSrc, textures: { [`${idD}.png`]: sheetAlbedo } } as unknown as Spritesheet;
      }
      if (url === 'normal.json') {
        return { textureSource: extNormSrc, textures: { [`${idD}.png`]: goodSidecar } } as unknown as Spritesheet;
      }
      return { textureSource: extNormSrc, textures: { [`${idD}.png`]: badSidecar } } as unknown as Spritesheet;
    }) as typeof Assets.load);
    try {
      const replaced = await loadAsepriteSheet(atlas, 'albedo.json', {
        normalJsonUrl: 'normal.json',
        emissiveJsonUrl: 'emissive.json',
        pixelScale: 2,
      });
      expect(replaced).toEqual([idD]);
      expect(atlas.entry(idD).normalTexture).not.toBeNull();
      expect(atlas.entry(idD).emissiveTexture).toBeNull(); // mismatched sidecar safely skipped!
    } finally {
      loadSpy.mockRestore();
    }

    // Destroying atlas destroys owned wrappers & ownedSharedSrc/ownedSoloSrc, but NEVER external Textures/sources
    atlas.destroy();
    expect(ownedSharedSrc.destroyed).toBe(true);
    expect(ownedSoloSrc.destroyed).toBe(true);
    expect(extTex.destroyed).toBe(false);
    expect(extSrc.destroyed).toBe(false);
    expect(extNorm.destroyed).toBe(false);
    expect(extNormSrc.destroyed).toBe(false);
    expect(sheetAlbedo.destroyed).toBe(false);
    expect(goodSidecar.destroyed).toBe(false);

    // Cleanup test-owned external fixtures
    extTex.destroy(false);
    extNorm.destroy(false);
    sheetAlbedo.destroy(false);
    goodSidecar.destroy(false);
    badSidecar.destroy(false);
    extSrc.destroy();
    extNormSrc.destroy();
  });

  it('aligns propulsion offsets onto opaque b0 nacelle/nozzle pixels, keeps Gunship nacelles symmetric & twin props non-overlapping, and keeps Boss hull outer track cutouts transparent', () => {
    // 1. Exported BANK_TRANSFORMS & bankSideScale stay consistent
    expect(bankSideScale(-1, 0)).toBe(1);
    expect(bankSideScale(1, 0)).toBe(1);
    expect(bankSideScale(-1, -2)).toBe(BANK_TRANSFORMS[-2].leftScale);
    expect(bankSideScale(1, 2)).toBe(BANK_TRANSFORMS[2].rightScale);

    // 2. Every airframe's propulsion offset lands on or adjacent to (<= 1px) opaque pixels on b0
    const chassisIds: readonly AirframeId[] = [
      'chassis_balanced',
      'chassis_interceptor',
      'chassis_gunship',
      'chassis_phantom',
    ];
    for (const cid of chassisIds) {
      const b0 = airframeMap.get(airframeSpriteId(cid, 0, 0))!;
      const spec = AIRFRAME_PROPULSION[cid];
      for (const [ox, oy] of spec.offsets) {
        const px = Math.round(b0.width * b0.anchorX - 0.5 + ox * b0.pixelScale);
        const py = Math.round(b0.height * b0.anchorY - 0.5 + oy * b0.pixelScale);
        let hits = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const x = px + dx;
            const y = py + dy;
            if (x >= 0 && x < b0.width && y >= 0 && y < b0.height && b0.rgba[(y * b0.width + x) * 4 + 3]! > 0) {
              hits++;
            }
          }
        }
        expect(hits, `${cid} propulsion offset [${ox}, ${oy}] -> (${px}, ${py})`).toBeGreaterThan(0);
      }
    }

    // 3. Gunship twin nacelles & nose bay on b0 are strictly symmetric around CX = 19.5 (x vs 39 - x)
    const gunshipB0 = airframeMap.get('airframe_gunship_p1_b0')!;
    for (let y = 9; y <= 16; y++) {
      for (let x = 0; x < 20; x++) {
        const aL = gunshipB0.rgba[(y * gunshipB0.width + x) * 4 + 3]! > 0;
        const aR = gunshipB0.rgba[(y * gunshipB0.width + (39 - x)) * 4 + 3]! > 0;
        expect(aL, `gunship forward symmetry at (${x}, ${y}) vs (${39 - x}, ${y})`).toBe(aR);
      }
    }
    for (let y = 9; y <= 29; y++) {
      for (let x = 8; x <= 13; x++) {
        const aL = gunshipB0.rgba[(y * gunshipB0.width + x) * 4 + 3]! > 0;
        const aR = gunshipB0.rgba[(y * gunshipB0.width + (39 - x)) * 4 + 3]! > 0;
        expect(aL, `gunship nacelle body symmetry at (${x}, ${y}) vs (${39 - x}, ${y})`).toBe(aR);
      }
    }

    // 4. Twin 16×4 prop discs on chassis_gunship have ZERO horizontal overlap and stay inside 39px wingspan
    const prop = airframeMap.get('fx_prop_blur_0')!;
    expect([prop.width, prop.height]).toEqual([16, 4]);
    const [leftOff, rightOff] = AIRFRAME_PROPULSION.chassis_gunship.offsets;
    const leftCenter2x = leftOff![0] * 2;
    const rightCenter2x = rightOff![0] * 2;
    const halfPropW = prop.width * 0.5;
    expect(leftCenter2x + halfPropW).toBeLessThan(rightCenter2x - halfPropW); // clean gap, zero overlap!
    expect(rightCenter2x + halfPropW - (leftCenter2x - halfPropW)).toBeLessThanOrEqual(39);

    // 5. Boss Colossus hull leaves outer track cutouts (x = 0..31 and x = 200..231) 100% transparent,
    //    while tight-cropped 34×144 treads sit cleanly underneath at BOSS_S1_VISUAL_SPEC offsets (±49.5, 0) mirrored.
    const bossHull = bossMap.get('boss_s1_hull')!;
    let cutoutOpaque = 0;
    for (let y = 0; y < bossHull.height; y++) {
      for (let x = 0; x < bossHull.width; x++) {
        if (x <= 31 || x >= 200) {
          if (bossHull.rgba[(y * bossHull.width + x) * 4 + 3]! > 0) cutoutOpaque++;
        }
      }
    }
    expect(cutoutOpaque).toBe(0);

    const treads0 = bossMap.get('boss_s1_treads_0')!;
    expect([treads0.width, treads0.height]).toEqual([34, 144]);
    let treadMinX = treads0.width;
    let treadMaxX = -1;
    for (let y = 0; y < treads0.height; y++) {
      for (let x = 0; x < treads0.width; x++) {
        if (treads0.rgba[(y * treads0.width + x) * 4 + 3]! === 0) continue;
        if (x < treadMinX) treadMinX = x;
        if (x > treadMaxX) treadMaxX = x;
      }
    }
    expect(treadMinX).toBe(0);
    expect(treadMaxX).toBe(33); // full 34px tight strip

    // Verify BOSS_S1_VISUAL_SPEC animatedLayers map the left & mirrored right strips to exact x = 0..33 & 198..231
    expect(BOSS_S1_VISUAL_SPEC.animatedLayers).toHaveLength(2);
    const [leftTreadSpec, rightTreadSpec] = BOSS_S1_VISUAL_SPEC.animatedLayers;
    const hullCenterX2x = bossHull.width * bossHull.anchorX; // 116
    const leftTreadCenter2x = hullCenterX2x + leftTreadSpec!.offsetX * 2; // 17
    const rightTreadCenter2x = hullCenterX2x + rightTreadSpec!.offsetX * 2; // 215
    expect(leftTreadCenter2x - treads0.width / 2).toBe(0);
    expect(leftTreadCenter2x + treads0.width / 2 - 1).toBe(33);
    expect(rightTreadCenter2x - treads0.width / 2).toBe(198);
    expect(rightTreadCenter2x + treads0.width / 2 - 1).toBe(231);
    expect(leftTreadSpec!.mirrorX).toBeFalsy();
    expect(rightTreadSpec!.mirrorX).toBe(true);
  });

  it('WT1B Hybrid Core + Sector Atlas: omits normals/fallback tiles at runtime, dedupes P1/P2 silhouettes, fits <= 64 MB VRAM & guards cold vs warm bakeCoreSprites CPU time', () => {
    // Guard BOTH cold (first invocation in test, includes V8 parallel TurboFan JIT threads)
    // AND warm (steady-state post-JIT) bakeCoreSprites CPU times cleanly!
    const coldCpu0 = process.cpuUsage();
    const coldCoreBaked = bakeCoreSprites({ includeNormals: false });
    const coldCpuDelta = process.cpuUsage(coldCpu0);
    const coldBakeCpuMs = (coldCpuDelta.user + coldCpuDelta.system) / 1000;

    // Warm V8 TurboFan JIT once more, then measure steady-state warm bake CPU time
    bakeCoreSprites({ includeNormals: false });
    const warmCpu0 = process.cpuUsage();
    const coreBaked = bakeCoreSprites({ includeNormals: false });
    const warmCpuDelta = process.cpuUsage(warmCpu0);
    const warmBakeCpuMs = (warmCpuDelta.user + warmCpuDelta.system) / 1000;

    // CPU-time budgets for the 246-sprite Core Atlas (expanded from 180 sprites in v0.5):
    // cold allows headroom for parallel V8 TurboFan compilation threads under multi-worker Vitest;
    // warm stays at 150 ms because the 3rd invocation (first measured post-warmup call) still spikes
    // to ~103 ms during TurboFan tier-up over 246 2× sprites before settling to ~27–57 ms.
    expect(coldCoreBaked.size).toBe(CORE_SPRITE_IDS.length);
    expect(coldBakeCpuMs, `cold bakeCoreSprites CPU ${coldBakeCpuMs.toFixed(1)} ms`).toBeLessThan(650);
    expect(warmBakeCpuMs, `warm bakeCoreSprites CPU ${warmBakeCpuMs.toFixed(1)} ms`).toBeLessThan(150);
    expect(coreBaked.size).toBe(CORE_SPRITE_IDS.length);
    // v0.5 high-tier airframe wing pods live in Core at exact 8×12 / 10×14 with 0 silhouette VRAM
    expect([coreBaked.get('wing_pod_lv5')?.width, coreBaked.get('wing_pod_lv5')?.height]).toEqual([8, 12]);
    expect([coreBaked.get('wing_pod_lv6')?.width, coreBaked.get('wing_pod_lv6')?.height]).toEqual([10, 14]);
    for (const tileId of FALLBACK_TILE_SPRITE_IDS) {
      expect(coreBaked.has(tileId), `${tileId} excluded from Core`).toBe(false);
    }
    for (const sp of coreBaked.values()) {
      expect(sp.normalRgba, `${sp.id} runtime normal omitted`).toBeUndefined();
    }

    // Opt-in includeNormals: true still produces varied normal maps for unit audits
    const coreWithNormals = bakeCoreSprites({ includeNormals: true });
    expect(coreWithNormals.get('airframe_balanced_p1_b0')?.normalRgba).toBeDefined();
    const s1WithNormals = bakeSectorPack('sec_1_emerald_foothills', { includeNormals: true });
    expect(s1WithNormals.get('boss_s1_hull')?.normalRgba).toBeDefined();

    // Runtime Hybrid Atlas + Sector 1 Pack
    const hybrid = createHybridSpriteAtlas(coreBaked, { includeNormals: false });
    const s1Baked = bakeSectorPack('sec_1_emerald_foothills', { includeNormals: false });
    expect(s1Baked.size).toBe(SECTOR_1_SPRITE_IDS.length);
    for (const sp of s1Baked.values()) {
      expect(sp.normalRgba, `${sp.id} runtime normal omitted`).toBeUndefined();
    }

    hybrid.mountSectorPack('sec_1_emerald_foothills', s1Baked);

    // Verify exact page counts & right-sized dimensions:
    // Core Albedo 1024×1024 (4 MB) + Core Silhouette 512×512 (1 MB)
    // S1 Albedo 1024×512 (2 MB) + S1 Silhouette 512×512 (1 MB) + S1 Runtime Emissive 256×256 (0.25 MB)
    const coreSources = hybrid.getCoreGpuSources();
    const sectorSources = hybrid.getSectorGpuSources();
    expect(coreSources.filter((s) => s.label.includes('albedo')).map((s) => [s.width, s.height])).toEqual([
      [ATLAS_PAGE_W, ATLAS_PAGE_H],
    ]);
    expect(coreSources.filter((s) => s.label.includes('silhouette')).map((s) => [s.width, s.height])).toEqual([
      [SILHOUETTE_PAGE_W, SILHOUETTE_PAGE_H],
    ]);
    expect(coreSources.filter((s) => s.label.includes('normal'))).toHaveLength(0);
    expect(coreSources.filter((s) => s.label.includes('emissive')).map((s) => [s.width, s.height])).toEqual([
      [CORE_EMISSIVE_PAGE_W, CORE_EMISSIVE_PAGE_H],
    ]);

    expect(sectorSources.filter((s) => s.label.includes('albedo')).map((s) => [s.width, s.height])).toEqual([
      [SECTOR_ATLAS_PAGE_W, SECTOR_ATLAS_PAGE_H],
    ]);
    expect(sectorSources.filter((s) => s.label.includes('silhouette')).map((s) => [s.width, s.height])).toEqual([
      [SILHOUETTE_PAGE_W, SILHOUETTE_PAGE_H],
    ]);
    expect(sectorSources.filter((s) => s.label.includes('emissive')).map((s) => [s.width, s.height])).toEqual([
      [EMISSIVE_PAGE_W, EMISSIVE_PAGE_H],
    ]);
    expect(sectorSources.filter((s) => s.label.includes('normal'))).toHaveLength(0);

    // P1/P2 airframe silhouette deduplication shares exact silhouette frame rects
    const p1Sil = hybrid.silhouette('airframe_balanced_p1_b0');
    const p2Sil = hybrid.silhouette('airframe_balanced_p2_b0');
    const compatP1Sil = hybrid.silhouette('plane_p1_center');
    expect(p1Sil).not.toBeNull();
    expect(p2Sil).not.toBeNull();
    expect(compatP1Sil).not.toBeNull();
    expect(p1Sil!.source).toBe(p2Sil!.source);
    expect([p1Sil!.frame.x, p1Sil!.frame.y, p1Sil!.frame.width, p1Sil!.frame.height]).toEqual([
      p2Sil!.frame.x,
      p2Sil!.frame.y,
      p2Sil!.frame.width,
      p2Sil!.frame.height,
    ]);
    expect([p1Sil!.frame.x, p1Sil!.frame.y]).toEqual([compatP1Sil!.frame.x, compatP1Sil!.frame.y]);
    expect(hybrid.coreSilhouetteUniqueCount).toBeLessThan(hybrid.coreSilhouetteSpriteCount);
    // v0.5 gate: wing_pod_lv5 & wing_pod_lv6 are excluded from the Silhouette Atlas (0 B silhouette VRAM)
    expect(hybrid.has('wing_pod_lv5')).toBe(true);
    expect(hybrid.has('wing_pod_lv6')).toBe(true);
    expect(hybrid.silhouette('wing_pod_lv5')).toBeNull();
    expect(hybrid.silhouette('wing_pod_lv6')).toBeNull();

    // Runtime emissive sheets pack boss cores + core weapon cores, muzzles, explosion flashes, coronas & afterburners
    expect(hybrid.entry('boss_s1_core_bay').emissiveTexture).not.toBeNull();
    expect(hybrid.entry('boss_s1_core_exposed').emissiveTexture).not.toBeNull();
    expect(hybrid.entry('shot_flame_lv6').emissiveTexture).not.toBeNull();
    expect(hybrid.entry('fx_muzzle_flame_t3').emissiveTexture).not.toBeNull();
    expect(hybrid.entry('fx_explosion_sm_0').emissiveTexture).not.toBeNull();
    expect(hybrid.entry('fx_afterburner_1').emissiveTexture).not.toBeNull();
    expect(hybrid.entry('airframe_balanced_p1_b0').emissiveTexture).toBeNull();

    // v0.8 §4 envelope: sector pack <= 24 MB, Sprite/Atlas VRAM <= 64 MB (ceilings, not exact bytes)
    expect(hybrid.coreVramBytes).toBe(6 * 1024 * 1024);
    expect(hybrid.sectorVramBytes).toBeLessThanOrEqual(SECTOR_ATLAS_VRAM_BUDGET_BYTES);
    expect(hybrid.atlasVramBytes).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);

    // Unmounting Sector Pack destroys ONLY Sector BufferImageSources, leaving Core 100% live
    hybrid.unmountSectorPack();
    for (const src of sectorSources) expect(src.destroyed, src.label).toBe(true);
    for (const src of coreSources) expect(src.destroyed, src.label).toBe(false);
    expect(hybrid.has('boss_s1_hull')).toBe(false);
    expect(hybrid.has('airframe_balanced_p1_b0')).toBe(true);
    expect(hybrid.sectorVramBytes).toBe(0);

    hybrid.destroy();
    for (const src of coreSources) expect(src.destroyed, src.label).toBe(true);
  });

  it('WT2B Lazy 8-Livery Bakery & LRU-8 GPU Cache: < 5 ms bake, < 300 KB VRAM, Core Silhouette reuse & strict eviction teardown', () => {
    const coreBaked = bakeCoreSprites({ includeNormals: false });
    const s1Baked = bakeSectorPack('sec_1_emerald_foothills', { includeNormals: false });
    const hybrid = createHybridSpriteAtlas(coreBaked, { includeNormals: false });
    hybrid.mountSectorPack('sec_1_emerald_foothills', s1Baked);

    // Startup: 0 lazy liveries eagerly baked!
    expect(hybrid.liveryCacheSize).toBe(0);
    expect(hybrid.liveryVramBytes).toBe(0);
    expect(hybrid.liveryCacheMaxEntries).toBe(LIVERY_CACHE_MAX_ENTRIES);
    expect(LIVERY_CACHE_MAX_ENTRIES).toBe(8);

    // Warm JIT once on bakeAirframeLivery2x, then time a single lazy 5-bank CPU bake (< 5 ms)
    bakeAirframeLivery2x('chassis_balanced', 'livery_cobalt', false, { includeNormals: false });
    const cpu0 = process.cpuUsage();
    const lazyFrames = bakeAirframeLivery2x('chassis_interceptor', 'livery_otakebi_gold', true, {
      includeNormals: false,
    });
    const cpuDelta = process.cpuUsage(cpu0);
    const lazyCpuMs = (cpuDelta.user + cpuDelta.system) / 1000;
    expect(lazyCpuMs).toBeLessThan(5);
    for (const bank of [-2, -1, 0, 1, 2] as const) {
      expect([lazyFrames[bank].width, lazyFrames[bank].height]).toEqual([40, 44]);
      expect(lazyFrames[bank].normalRgba).toBeUndefined();
    }

    // Track eviction callback ordering: callback MUST fire BEFORE evicted BufferImageSource is destroyed!
    const evictedEvents: Array<{ key: string; destroyedAtCallback: boolean; source: BufferImageSource }> = [];
    hybrid.setLiveryEvictCallback((info) => {
      evictedEvents.push({
        key: info.key,
        destroyedAtCallback: info.source.destroyed,
        source: info.source,
      });
    });

    // Populate all 8 LRU slots across the 8 Squadron Liveries
    const entrySources = new Map<LiveryId, BufferImageSource>();
    for (const liv of LIVERY_ORDER) {
      const tex = hybrid.getLiveryTexture('chassis_balanced', liv, 0, false);
      expect(tex.destroyed).toBe(false);
      expect([tex.frame.width, tex.frame.height]).toEqual([40, 44]);
      entrySources.set(liv, tex.source as BufferImageSource);
    }
    expect(hybrid.liveryCacheSize).toBe(8);
    expect(evictedEvents).toHaveLength(0);
    // Strict < 300 KB total LRU-8 VRAM & total Sprite/Atlas VRAM <= 64 MB (v0.8 §4)!
    expect(hybrid.liveryVramBytes).toBeGreaterThan(0);
    expect(hybrid.liveryVramBytes).toBeLessThan(300 * 1024);
    expect(hybrid.liveryVramBytes).toBeLessThan(300_000);
    expect(hybrid.atlasVramBytes).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);

    // Core Silhouette reuse: zero extra silhouette sources created; shadows reuse Core Silhouette frames
    const silCountBefore = hybrid.getCoreGpuSources().filter((s) => s.label.includes('silhouette')).length;
    expect(silCountBefore).toBe(1);
    expect(hybrid.silhouette(airframeSpriteId('chassis_balanced', 0, 0))).not.toBeNull();
    expect(hybrid.silhouette('drone_micro_missile')).not.toBeNull();

    // Refresh LRU order of the 1st livery (`livery_crimson`) so the 2nd (`livery_amber`) becomes LRU!
    const refreshed = hybrid.getLiveryTexture('chassis_balanced', 'livery_crimson', 2, false);
    expect(refreshed.source).toBe(entrySources.get('livery_crimson'));
    expect(evictedEvents).toHaveLength(0);

    // Inserting a 9th distinct entry (P2 contrast trim) MUST evict `livery_amber` strictly in teardown order
    const ninthTex = hybrid.getLiveryTexture('chassis_balanced', 'livery_crimson', 0, true);
    expect(ninthTex.destroyed).toBe(false);
    expect(hybrid.liveryCacheSize).toBe(8);
    expect(hybrid.liveryVramBytes).toBeLessThan(300 * 1024);
    expect(evictedEvents).toHaveLength(1);
    expect(evictedEvents[0]!.key).toBe('chassis_balanced|livery_amber|std');
    expect(evictedEvents[0]!.destroyedAtCallback).toBe(false);
    expect(evictedEvents[0]!.source.destroyed).toBe(true);
    expect(entrySources.get('livery_crimson')!.destroyed).toBe(false);

    // Destroying hybrid atlas cleans up every remaining livery BufferImageSource
    const remainingLiverySources = hybrid.getLiveryGpuSources();
    expect(remainingLiverySources).toHaveLength(8);
    hybrid.destroy();
    for (const src of remainingLiverySources) {
      expect(src.destroyed, src.label).toBe(true);
    }
  });

  it('WT3B S2–S4 Sector Packs each fit inside 1024×512 Albedo, 512×512 Silhouette, 256×256 Emissive (<= 64 MB Atlas VRAM) & match locked boss specs', () => {
    const coreBaked = bakeCoreSprites({ includeNormals: false });
    const hybrid = createHybridSpriteAtlas(coreBaked, { includeNormals: false });
    try {
      const sectors = [
        {
          sectorId: 'sec_2_azure_armada' as const,
          spec: BOSS_S2_VISUAL_SPEC,
          expectedBossDims: [260, 160] as const,
          expectedCoreIds: ['boss_s2_dreadnought_core'],
          expectedParts: [
            ['boss_s2_dreadnought_turret_fl', -36, 18, 0],
            ['boss_s2_dreadnought_turret_fr', 36, 18, 0],
            ['boss_s2_dreadnought_turret_rl', -38, -16, 0],
            ['boss_s2_dreadnought_turret_rr', 38, -16, 0],
            ['boss_s2_dreadnought_aa_l', -18, -22, 0],
            ['boss_s2_dreadnought_aa_r', 18, -22, 0],
          ] as const,
        },
        {
          sectorId: 'sec_3_foundry_rail' as const,
          spec: BOSS_S3_VISUAL_SPEC,
          expectedBossDims: [240, 170] as const,
          expectedCoreIds: ['boss_s3_rail_fortress_core'],
          expectedParts: [
            ['boss_s3_rail_fortress_turret_fl', -28, 20, 0],
            ['boss_s3_rail_fortress_turret_fr', 28, 20, 0],
            ['boss_s3_rail_fortress_turret_rl', -28, -20, 0],
            ['boss_s3_rail_fortress_turret_rr', 28, -20, 0],
          ] as const,
        },
        {
          sectorId: 'sec_4_scorched_dune' as const,
          spec: BOSS_S4_VISUAL_SPEC,
          expectedBossDims: [260, 150] as const,
          expectedCoreIds: ['boss_s4_twin_leviathan_core_l', 'boss_s4_twin_leviathan_core_r'],
          expectedParts: [
            ['boss_s4_twin_leviathan_turret_fl', -46, 18, 0],
            ['boss_s4_twin_leviathan_turret_rl', -46, -18, 0],
            ['boss_s4_twin_leviathan_turret_fr', 46, 18, 1],
            ['boss_s4_twin_leviathan_turret_rr', 46, -18, 1],
          ] as const,
        },
      ];

      for (const { sectorId, spec, expectedBossDims, expectedCoreIds, expectedParts } of sectors) {
        const pack = bakeSectorPack(sectorId, { includeNormals: false });
        // 1. Audit every sprite in pack for 0 forbidden-band hits across raw + 4 CVD/HC matrices
        for (const sprite of pack.values()) {
          expect(sprite.pixelScale, sprite.id).toBe(2);
          for (const [label, mat] of AUDIT_MATRICES) {
            for (const [r0, g0, b0, a0] of opaquePixels(sprite)) {
              const [r, g, b] = mat ? applyColorMatrix(mat, r0, g0, b0, a0) : [r0, g0, b0];
              expect(isInForbiddenBulletBand(r, g, b), `${sprite.id} (${label})`).toBe(false);
            }
          }
        }

        // 2. Mount pack into HybridSpriteAtlas and verify exact page sizes & <= 64 MB Atlas VRAM
        hybrid.mountSectorPack(sectorId, pack);
        const sources = hybrid.getSectorGpuSources();
        const albedoPages = sources.filter((s) => s.label.includes('albedo'));
        const silPages = sources.filter((s) => s.label.includes('silhouette'));
        const emPages = sources.filter((s) => s.label.includes('emissive'));

        expect(albedoPages, `${sectorId} albedo page count`).toHaveLength(1);
        expect([albedoPages[0]!.width, albedoPages[0]!.height], `${sectorId} albedo dims`).toEqual([
          SECTOR_ATLAS_PAGE_W,
          SECTOR_ATLAS_PAGE_H,
        ]);
        expect(silPages, `${sectorId} silhouette page count`).toHaveLength(1);
        expect([silPages[0]!.width, silPages[0]!.height], `${sectorId} silhouette dims`).toEqual([
          SILHOUETTE_PAGE_W,
          SILHOUETTE_PAGE_H,
        ]);
        expect(emPages, `${sectorId} emissive page count`).toHaveLength(1);
        expect([emPages[0]!.width, emPages[0]!.height], `${sectorId} emissive dims`).toEqual([
          EMISSIVE_PAGE_W,
          EMISSIVE_PAGE_H,
        ]);

        expect(hybrid.sectorVramBytes, `${sectorId} sector VRAM`).toBeLessThanOrEqual(SECTOR_ATLAS_VRAM_BUDGET_BYTES);
        expect(hybrid.atlasVramBytes, `${sectorId} active atlas VRAM`).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);

        // 3. Verify locked boss dimensions, runtime emissives & exact BossPartId offsets
        const hull = hybrid.entry(spec.hullSpriteId);
        expect([hull.width, hull.height], spec.bossId).toEqual(expectedBossDims);
        expect(spec.cores.map((c) => c.corePartId)).toEqual(expectedCoreIds);
        for (const core of spec.cores) {
          expect(hybrid.entry(core.baySpriteId).emissiveTexture, `${spec.bossId} bay emissive`).not.toBeNull();
          expect(hybrid.entry(core.exposedSpriteId).emissiveTexture, `${spec.bossId} exposed emissive`).not.toBeNull();
        }
        expect(spec.parts.map((p) => [p.partId, p.offsetX, p.offsetY, p.armorGroup])).toEqual(expectedParts);
      }
    } finally {
      hybrid.destroy();
    }
  });

  it('P0-1 Exhaustive Cross-Sector Sprite Invariant: EVERY enemy & BossVisualSpec sprite in S1–S6 sectors + boss add-waves resolves inside Core ∪ SectorPack', () => {
    const coreBaked = bakeCoreSprites({ includeNormals: false });
    const hybrid = createHybridSpriteAtlas(coreBaked, { includeNormals: false });
    try {
      for (const sectorId of CONTENT_REGISTRY.sectorOrder) {
        const sectorDef = CONTENT_REGISTRY.sectors[sectorId];
        const pack = bakeSectorPack(sectorId, { includeNormals: false });
        hybrid.mountSectorPack(sectorId, pack);

        // Verify Core + mounted sector pack stays within exact page & <= 64 MB Atlas VRAM budget (v0.8 §4)
        expect(hybrid.coreVramBytes, `${sectorId} Core VRAM`).toBe(6 * 1024 * 1024);
        expect(hybrid.atlasVramBytes, `${sectorId} active Atlas VRAM`).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);

        const available = new Set<string>([...coreBaked.keys(), ...pack.keys()]);
        const spawnedEnemies = new Set<EnemyId>();

        for (const seg of sectorDef.segments) {
          if (seg.kind === 'fixed_set_piece') {
            for (const ev of seg.events) spawnedEnemies.add(ev.enemyId);
          } else if (seg.kind === 'elastic_transit') {
            for (const sw of [...seg.fillerSubWaves, seg.finalSubWave]) {
              for (const v of sw.variants) {
                for (const ev of v.events) spawnedEnemies.add(ev.enemyId);
              }
            }
          } else if (seg.kind === 'boss') {
            const bossDef = CONTENT_REGISTRY.bosses[seg.bossId];
            for (const phase of bossDef.phases) {
              for (const ev of phase.spawnEvents) spawnedEnemies.add(ev.enemyId);
            }
          }
        }
        if (sectorDef.bossId !== null) {
          for (const phase of CONTENT_REGISTRY.bosses[sectorDef.bossId].phases) {
            for (const ev of phase.spawnEvents) spawnedEnemies.add(ev.enemyId);
          }
        }

        expect(spawnedEnemies.size, `${sectorId} spawned enemy count`).toBeGreaterThan(0);

        for (const enemyId of spawnedEnemies) {
          const baseSprite = ENEMY_SPRITES[enemyId];
          expect(baseSprite, `${sectorId}: ENEMY_SPRITES[${enemyId}] defined`).toBeDefined();
          expect(available.has(baseSprite!), `${sectorId}: ${enemyId} -> ${baseSprite} in Core ∪ Pack`).toBe(true);
          expect(hybrid.has(baseSprite!), `${sectorId}: hybrid.has(${baseSprite})`).toBe(true);

          if (enemyId === 'enemy_shutter_bunker') {
            for (const poseId of ['enemy_bunker_closed', 'enemy_bunker_half', 'enemy_bunker_open'] as const) {
              expect(available.has(poseId), `${sectorId}: ${poseId}`).toBe(true);
            }
          }
          if (enemyId === 'enemy_desert_shutter_bunker') {
            for (const poseId of [
              'enemy_desert_bunker_closed',
              'enemy_desert_bunker_half',
              'enemy_desert_bunker_open',
            ] as const) {
              expect(available.has(poseId), `${sectorId}: ${poseId}`).toBe(true);
            }
          }
          if (enemyId === 'enemy_infantry_squad') {
            expect(available.has('enemy_infantry_1'), `${sectorId}: enemy_infantry_1`).toBe(true);
          }

          const splitTurret = ENEMY_SPLIT_TURRETS[enemyId];
          if (splitTurret) {
            expect(
              available.has(splitTurret.id),
              `${sectorId}: ${enemyId} split turret ${splitTurret.id} in Core ∪ Pack`,
            ).toBe(true);
            expect(hybrid.has(splitTurret.id), `${sectorId}: hybrid.has(${splitTurret.id})`).toBe(true);
          }

          if (SEA_WAKE_ENEMIES.has(enemyId)) {
            expect(available.has('fx_sea_wake_0'), `${sectorId}: ${enemyId} fx_sea_wake_0`).toBe(true);
            expect(available.has('fx_sea_wake_1'), `${sectorId}: ${enemyId} fx_sea_wake_1`).toBe(true);
          }

          const enemyDef = CONTENT_REGISTRY.enemies[enemyId];
          if (enemyDef.layer === 'ground') {
            const huskKind = huskKindForEnemyId(enemyId);
            if (huskKind !== 'none') {
              expect(
                available.has(huskKind),
                `${sectorId}: ground ${enemyId} husk ${huskKind} in Core ∪ Pack`,
              ).toBe(true);
              expect(hybrid.has(huskKind), `${sectorId}: hybrid.has(${huskKind})`).toBe(true);
            }
          }
        }

        // Assert every BossVisualSpec sprite ID resolves inside Core ∪ SectorPack for S1–S6!
        if (sectorDef.bossId !== null) {
          const bossSpec = getBossVisualSpec(sectorDef.bossId);
          expect(bossSpec, `${sectorId}: BossVisualSpec defined`).toBeDefined();
          const bossSpriteIds: SpriteId[] = [
            bossSpec!.hullSpriteId,
            bossSpec!.splitHulkSpriteId,
            ...bossSpec!.animatedLayers.flatMap((l) => [...l.frames]),
            ...bossSpec!.scarLayers.flatMap((s) => [...s.tierSprites]),
            ...bossSpec!.cores.flatMap((c) => [
              c.lockedSpriteId,
              c.baySpriteId,
              c.exposedSpriteId,
              ...(c.shutter ? [c.shutter.leftSpriteId, c.shutter.rightSpriteId] : []),
            ]),
            ...bossSpec!.parts.flatMap((p) => [p.liveSpriteId, p.wreckedSpriteId]),
            ...bossSpec!.shadowParts.map((s) => s.spriteId),
          ];
          for (const spId of bossSpriteIds) {
            expect(available.has(spId), `${sectorId}: boss sprite ${spId} in Core ∪ Pack`).toBe(true);
            expect(hybrid.has(spId), `${sectorId}: hybrid.has(${spId})`).toBe(true);
          }
        }
      }
    } finally {
      hybrid.destroy();
    }
  });

  it('P0-2 vfx.ts Core metadata queries (isFlameTipFrame / appendArcBoltSamples) stay strictly O(1) Core-only without baking S1–S6 sector packs', () => {
    // Ensure Core metadata is warm (as at renderer boot), then verify zero-spike calls
    bakeCoreSprites({ includeNormals: false });
    const sample = {
      spriteId: 'shot_flame_lv4' as SpriteId,
      pilot: 0 as const,
      x: 135,
      y: 100,
      scaleX: 1,
      scaleY: 1,
      minTop: 95,
      maxBottom: null,
    };
    const t0 = performance.now();
    const isTip = isFlameTipFrame(sample);
    const out: Parameters<typeof appendArcBoltSamples>[1] = [];
    appendArcBoltSamples(
      {
        arcBolts: [
          {
            active: true,
            pilot: 0,
            fromX: 100,
            fromY: 120,
            toX: 140,
            toY: 80,
            ageTicks: 0,
            maxTicks: 4,
            flip: false,
          },
        ],
      },
      out,
    );
    const elapsedMs = performance.now() - t0;
    expect(typeof isTip).toBe('boolean');
    expect(out).toHaveLength(1);
    expect(out[0]!.spriteId).toBe('fx_arc_bolt');
    expect(elapsedMs).toBeLessThan(5);
  });

  it('WT4B S5–S6 Sector Packs each fit inside 1024×512 Albedo, 512×512 Silhouette, 256×256 Emissive (<= 64 MB Atlas VRAM), pass 5-path Palette Law & match locked boss/enemy contracts', () => {
    const coreBaked = bakeCoreSprites({ includeNormals: false });
    const hybrid = createHybridSpriteAtlas(coreBaked, { includeNormals: false });
    try {
      const sectors = [
        {
          sectorId: 'sec_5_frostbound_perimeter' as const,
          spec: BOSS_S5_VISUAL_SPEC,
          expectedLayer: 'ground' as const,
          expectedBossDims: [240, 160] as const,
          expectedCoreIds: ['boss_s5_cryo_carrier_core'],
          expectedParts: [
            ['boss_s5_cryo_carrier_turret_fl', -34, 18, 0, undefined],
            ['boss_s5_cryo_carrier_turret_fr', 34, 18, 0, undefined],
            ['boss_s5_cryo_carrier_turret_rl', -34, -18, 0, undefined],
            ['boss_s5_cryo_carrier_turret_rr', 34, -18, 0, undefined],
            ['boss_s5_cryo_carrier_pylon_l', -18, -22, 0, undefined],
            ['boss_s5_cryo_carrier_pylon_r', 18, -22, 0, undefined],
          ] as const,
          enemies: [
            'enemy_radar_spire',
            'enemy_turret_grid_node',
            'enemy_cryo_interceptor',
            'enemy_glacier_gunship',
            'enemy_cryo_mine_drone',
          ] as const,
          splitTurrets: ['enemy_turret_grid_node'] as const,
          husks: [
            ['enemy_radar_spire', 'husk_radar_spire'],
            ['enemy_turret_grid_node', 'husk_turret_grid'],
          ] as const,
        },
        {
          sectorId: 'sec_6_sky_citadel' as const,
          spec: BOSS_S6_VISUAL_SPEC,
          expectedLayer: 'air' as const,
          expectedBossDims: [280, 180] as const,
          expectedCoreIds: ['boss_s6_otakebi_core'],
          expectedParts: [
            ['boss_s6_otakebi_wing_fl', -52, 16, 0, 0],
            ['boss_s6_otakebi_wing_fr', 52, 16, 0, 0],
            ['boss_s6_otakebi_wing_rl', -50, -18, 0, 0],
            ['boss_s6_otakebi_wing_rr', 50, -18, 0, 0],
            ['boss_s6_otakebi_pylon_l', -26, 6, 0, 1],
            ['boss_s6_otakebi_pylon_r', 26, 6, 0, 1],
          ] as const,
          enemies: [
            'enemy_sky_frigate',
            'enemy_citadel_flak_turret',
            'enemy_aegis_ace',
            'enemy_citadel_rail_drone',
          ] as const,
          splitTurrets: ['enemy_citadel_flak_turret'] as const,
          husks: [['enemy_citadel_flak_turret', 'husk_citadel_flak']] as const,
        },
      ];

      for (const {
        sectorId,
        spec,
        expectedLayer,
        expectedBossDims,
        expectedCoreIds,
        expectedParts,
        enemies,
        splitTurrets,
        husks,
      } of sectors) {
        const pack = bakeSectorPack(sectorId, { includeNormals: false });

        // 1. Audit every sprite in S5 & S6 pack for 0 forbidden-band hits raw + all 4 CVD/HC matrices
        for (const sprite of pack.values()) {
          expect(sprite.pixelScale, sprite.id).toBe(2);
          for (const [label, mat] of AUDIT_MATRICES) {
            for (const [r0, g0, b0, a0] of opaquePixels(sprite)) {
              const [r, g, b] = mat ? applyColorMatrix(mat, r0, g0, b0, a0) : [r0, g0, b0];
              expect(isInForbiddenBulletBand(r, g, b), `${sprite.id} (${label})`).toBe(false);
            }
          }
        }

        // 2. Mount pack into HybridSpriteAtlas & assert exact page sizes + <= 64 MB Atlas VRAM
        hybrid.mountSectorPack(sectorId, pack);
        const sources = hybrid.getSectorGpuSources();
        const albedoPages = sources.filter((s) => s.label.includes('albedo'));
        const silPages = sources.filter((s) => s.label.includes('silhouette'));
        const emPages = sources.filter((s) => s.label.includes('emissive'));

        expect(albedoPages, `${sectorId} albedo pages`).toHaveLength(1);
        expect([albedoPages[0]!.width, albedoPages[0]!.height], `${sectorId} albedo dims`).toEqual([
          SECTOR_ATLAS_PAGE_W,
          SECTOR_ATLAS_PAGE_H,
        ]);
        expect(silPages, `${sectorId} silhouette pages`).toHaveLength(1);
        expect([silPages[0]!.width, silPages[0]!.height], `${sectorId} silhouette dims`).toEqual([
          SILHOUETTE_PAGE_W,
          SILHOUETTE_PAGE_H,
        ]);
        expect(emPages, `${sectorId} emissive pages`).toHaveLength(1);
        expect([emPages[0]!.width, emPages[0]!.height], `${sectorId} emissive dims`).toEqual([
          EMISSIVE_PAGE_W,
          EMISSIVE_PAGE_H,
        ]);

        expect(hybrid.sectorVramBytes, `${sectorId} sector VRAM`).toBeLessThanOrEqual(SECTOR_ATLAS_VRAM_BUDGET_BYTES);
        expect(hybrid.atlasVramBytes, `${sectorId} active atlas VRAM`).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);

        // 3. Verify locked boss layer, dimensions, runtime emissives & exact BossPartId offsets
        expect(spec.layer).toBe(expectedLayer);
        const hull = hybrid.entry(spec.hullSpriteId);
        expect([hull.width, hull.height], spec.bossId).toEqual(expectedBossDims);
        const splitHulk = hybrid.entry(spec.splitHulkSpriteId);
        expect([splitHulk.width, splitHulk.height], `${spec.bossId} split hulk`).toEqual(expectedBossDims);
        expect(spec.cores.map((c) => c.corePartId)).toEqual(expectedCoreIds);
        for (const core of spec.cores) {
          expect(hybrid.entry(core.baySpriteId).emissiveTexture, `${spec.bossId} bay emissive`).not.toBeNull();
          expect(hybrid.entry(core.exposedSpriteId).emissiveTexture, `${spec.bossId} exposed emissive`).not.toBeNull();
        }
        expect(spec.parts.map((p) => [p.partId, p.offsetX, p.offsetY, p.armorGroup, p.activeFromPhase])).toEqual(
          expectedParts,
        );
        // Boss shadow silhouette must exist in SilhouetteAtlas for every shadowPart
        expect(spec.shadowParts.length).toBeGreaterThanOrEqual(1);
        for (const sp of spec.shadowParts) {
          expect(hybrid.silhouette(sp.spriteId), `${spec.bossId} shadow silhouette ${sp.spriteId}`).not.toBeNull();
        }

        // 4. Verify all S5/S6 enemies, split turrets & ground/deck husks resolve cleanly
        for (const enemyId of enemies) {
          const spriteId = ENEMY_SPRITES[enemyId];
          expect(spriteId, `ENEMY_SPRITES[${enemyId}]`).toBeDefined();
          expect(hybrid.has(spriteId!), `${sectorId}: hybrid.has(${spriteId})`).toBe(true);
        }
        for (const enemyId of splitTurrets) {
          const turret = ENEMY_SPLIT_TURRETS[enemyId];
          expect(turret, `ENEMY_SPLIT_TURRETS[${enemyId}]`).toBeDefined();
          expect(hybrid.has(turret!.id), `${sectorId}: hybrid.has(${turret!.id})`).toBe(true);
        }
        for (const [enemyId, expectedHusk] of husks) {
          expect(huskKindForEnemyId(enemyId)).toBe(expectedHusk);
          expect(hybrid.has(expectedHusk), `${sectorId}: hybrid.has(${expectedHusk})`).toBe(true);
        }
      }
    } finally {
      hybrid.destroy();
    }
  });

  it('WT2B Biome L0d Props pack across Core + S2–S6 inside the v0.8 sector budget (0 silhouettes, 0 emissives, sectorVramBytes <= 24 MB)', () => {
    const coreBaked = bakeCoreSprites({ includeNormals: false });
    const hybrid = createHybridSpriteAtlas(coreBaked, { includeNormals: false });
    try {
      expect(hybrid.coreVramBytes).toBe(6 * 1024 * 1024);
      // Shared S2/S4 palm props live in Core Albedo with 0 silhouette & 0 emissive
      for (const id of ['prop_s2_palm_0', 'prop_s2_palm_1', 'prop_s2_palm_char'] as const) {
        expect(hybrid.has(id), id).toBe(true);
        expect(hybrid.silhouette(id), `${id} no silhouette`).toBeNull();
        expect(hybrid.entry(id).emissiveTexture, `${id} no emissive`).toBeNull();
      }

      const sectorProps: readonly (readonly [
        'sec_2_azure_armada' | 'sec_3_foundry_rail' | 'sec_4_scorched_dune' | 'sec_5_frostbound_perimeter' | 'sec_6_sky_citadel',
        readonly SpriteId[],
      ])[] = [
        ['sec_2_azure_armada', ['prop_rock_0', 'prop_rock_1', 's2_wave_glint_0', 's2_wave_glint_1']],
        ['sec_3_foundry_rail', ['prop_s3_gantry_0', 'prop_s3_gantry_1', 'prop_s3_vat_0', 'prop_s3_vat_1']],
        ['sec_4_scorched_dune', ['prop_s4_ruin_0', 'prop_s4_ruin_1']],
        ['sec_5_frostbound_perimeter', ['prop_s5_ice_spire_0', 'prop_s5_ice_spire_1', 'prop_s5_ice_spire_shatter']],
        ['sec_6_sky_citadel', ['prop_s6_pylon_0', 'prop_s6_pylon_1', 'prop_s6_arch_0', 'prop_s6_arch_1']],
      ];

      for (const [sectorId, propIds] of sectorProps) {
        const pack = bakeSectorPack(sectorId, { includeNormals: false });
        hybrid.mountSectorPack(sectorId, pack);
        expect(hybrid.sectorVramBytes, `${sectorId} sector VRAM <= 24 MB`).toBeLessThanOrEqual(SECTOR_ATLAS_VRAM_BUDGET_BYTES);
        expect(hybrid.atlasVramBytes, `${sectorId} <= 64 MB Atlas`).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);
        for (const id of propIds) {
          expect(pack.has(id), `${sectorId} pack has ${id}`).toBe(true);
          expect(hybrid.has(id), `${sectorId} hybrid has ${id}`).toBe(true);
          expect(hybrid.silhouette(id), `${id} no silhouette`).toBeNull();
          expect(hybrid.entry(id).emissiveTexture, `${id} no emissive`).toBeNull();
        }
      }
    } finally {
      hybrid.destroy();
    }
  });
});
