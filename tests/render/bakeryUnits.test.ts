/**
 * Fire Sharker v0.3 — Wave 2 WT2A Headless Craft, Palette Law, IoU & Shelf-Atlas Audit.
 *
 * Audits every native 2× sprite from:
 *  - `src/render/sprites/bakery/airframes.ts` (4 Hangar warbirds × P1/P2 × 5 banks + compat + prop/jet/pods/drones)
 *  - `src/render/sprites/bakery/enemies.ts` (14 ground enemies, 7 air enemies, 3 destructible ordnance)
 *  - `src/render/sprites/bakery/bossS1.ts` (20 Boss S1 Colossus sprites on L2_GroundUnits)
 *  - `src/render/sprites/atlas.ts` (2048×1024 shelf-packer, 1px gutter extrusion, safe single-frame override)
 */
import { describe, expect, it } from 'vitest';
import { BufferImageSource, Texture } from 'pixi.js';
import type { AirframeId } from '@content/types';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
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
  ATLAS_GUTTER_PX,
  ATLAS_PAGE_H,
  ATLAS_PAGE_W,
  createPixiAtlas,
  type SpriteId,
} from '@render/sprites/atlas';
import {
  AIRFRAME_PROPULSION,
  AIRFRAME_WING_POD_SOCKETS,
  airframeSpriteId,
  bakeAirframeSprites2x,
  type BankIdx,
} from '@render/sprites/bakery/airframes';
import {
  BOSS_S1_CORE_CENTER_2X,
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

function* opaquePixels(s: BakedSprite2x): Generator<readonly [number, number, number, number, number]> {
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
    // 1. Airframes: 40 chassis×pilot×bank + 6 compat + 3 prop + 3 afterburner + 3 wing pods + 2 drones = 57
    expect(airframeMap.size).toBe(57);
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
      fx_prop_blur_0: [28, 6],
      fx_prop_blur_1: [28, 6],
      fx_prop_blur_2: [28, 6],
      fx_afterburner_0: [12, 16],
      fx_afterburner_1: [12, 16],
      fx_afterburner_2: [12, 16],
      wing_pod_lv2: [6, 10],
      wing_pod_lv3: [6, 10],
      wing_pod_lv4: [6, 10],
      drone_flank: [20, 20],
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
      boss_s1_treads_0: [232, 152],
      boss_s1_treads_1: [232, 152],
      boss_s1_treads_2: [232, 152],
      boss_s1_treads_3: [232, 152],
      boss_s1_hull_scar_1: [232, 152],
      boss_s1_hull_scar_2: [232, 152],
      boss_s1_hull_scar_3: [232, 152],
      boss_s1_hulk_split: [232, 152],
      boss_s1_turret_fl: [36, 36],
      boss_s1_turret_fr: [36, 36],
      boss_s1_turret_rl: [40, 40],
      boss_s1_turret_rr: [40, 40],
      boss_s1_turret_wreck: [36, 36],
      boss_s1_turret_wreck_1: [36, 36],
      boss_s1_core_bay: [64, 56],
      boss_s1_shutter_left: [32, 56],
      boss_s1_shutter_right: [32, 56],
      boss_s1_core_locked: [64, 56],
      boss_s1_core_exposed: [64, 56],
    };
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

  it('shelf-packs into shared 2048×1024 pages with >= 1px extruded gutters and keeps sibling frames intact on single-frame override()', () => {
    const atlas = createPixiAtlas(allUnitsMap);
    expect(atlas.ids.length).toBe(allUnitsMap.size);
    // Should pack all 101 sprites into 1 albedo + 1 normal + 1 emissive page (3 shared sources total!)
    expect(atlas.pageSources.length).toBeGreaterThanOrEqual(3);
    for (const src of atlas.pageSources) {
      expect(src.width).toBe(ATLAS_PAGE_W);
      expect(src.height).toBe(ATLAS_PAGE_H);
      expect(src.destroyed).toBe(false);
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
});
