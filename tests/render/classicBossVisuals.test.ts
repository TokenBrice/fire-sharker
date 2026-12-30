/**
 * Fire Sharker — Classic 10-Stage Boss Visual Spec & Runtime Contract Audit.
 *
 * Verifies:
 *  1. All 9 Classic `BossVisualSpec` entries (`boss_c2_gantry`..`boss_c10_mega_fortress`) are
 *     registered in `getBossVisualSpec` & `getBossVisualSpecForSector`, have 100% distinct
 *     `hullSpriteId`s (ZERO reuse of Core `boss_s1..boss_s6` hulls), match the exact canonical
 *     part ID + logical `(offsetX, offsetY)` + `armorGroup` contract, and align with `CLASSIC_BOSSES[id]`.
 *  2. `pixelFont` defines `&` and EVERY non-space character in `CLASSIC_STAGE_META`,
 *     `SECTOR_BANNER_META`, and `BOSS_BANNER_SUBTITLES` (zero blank holes).
 *  3. `armorGroup` parity & single-core shutter opening on C3 Battleship and C10 Mega-Fortress
 *     while `armorGroup: 1` parts remain alive.
 *  4. Live boss-relative tracking for C5 sliding pod telegraphs and C9 orbiting core dynamic light.
 *  5. `enemy_classic_heavy_tank_husk` living-world husk wiring, Stage 1 no-end-boss Victory Dance
 *     fly-off & `AREA SECURED` clear banner, and C8 carrier deck hatch shutter cue & steam vents.
 */
import { describe, expect, it, vi } from 'vitest';
import { CLASSIC_STAGE_META } from '@content/classic';
import { CLASSIC_BOSSES, type ClassicBossId } from '@content/classic/classicBosses';
import { RENDER_SCALE } from '@content/display';
import { CONTENT_REGISTRY } from '@content/registry';
import type { AltitudeLayer, BossPartId, ClassicSectorId } from '@content/types';
import { createV07WorldInit } from '../sim/bots/campaignBots';
import { FX_SCALE, SECTOR_CLEAR_GRACE_TICKS } from '@sim/constants';
import { pushEvent } from '@sim/state/events';
import { allocBossEnemy, allocEnemy, freeSlot } from '@sim/state/pools';
import { createWorldState } from '@sim/state/world';
import { BOSS_BANNER_SUBTITLES, SECTOR_BANNER_META } from '@content/bannerCopy';
import { ArcadeBannerSystem } from '@render/arcadeBanners';
import {
  type BossOverlaySprite,
  BOSS_C2_VISUAL_SPEC,
  BOSS_C3_VISUAL_SPEC,
  BOSS_C4_VISUAL_SPEC,
  BOSS_C5_VISUAL_SPEC,
  BOSS_C6_VISUAL_SPEC,
  BOSS_C7_VISUAL_SPEC,
  resetBossOverlayStates,
  BOSS_C8_VISUAL_SPEC,
  BOSS_C9_VISUAL_SPEC,
  BOSS_C10_VISUAL_SPEC,
  BOSS_S1_VISUAL_SPEC,
  BOSS_S2_VISUAL_SPEC,
  BOSS_S3_VISUAL_SPEC,
  BOSS_S4_VISUAL_SPEC,
  BOSS_S5_VISUAL_SPEC,
  BOSS_S6_VISUAL_SPEC,
  getBossVisualSpec,
  getBossVisualSpecForSector,
  resolveBossPartVisualState,
} from '@render/bossVisuals';
import { v8C8LiftDepth } from '@render/bossVisualsClassic/c8Carrier';
import { resetV8C9OverlayMemo } from '@render/bossVisualsClassic/c9HovercraftTrio';
import { BOSS_SHUTTER_ANIM_TICKS, huskKindForEnemyId } from '@render/livingWorld';
import { hasGlyph, measureText, rasterizeText } from '@render/pixelFont';
import { PixiRenderer } from '@render/renderer';
import { MAX_DYNAMIC_LIGHTS, SharedLightBuffer, packDynamicLights } from '@render/shaders/atmosphereLightFilter';
import type { SpriteId } from '@render/sprites/proceduralBakery';
import { VfxSystem } from '@render/vfx';
import { VictoryDanceController, isInBossVictoryGrace } from '@render/victoryDance';

it('keeps all 19 BossDefs in step with their visual spec, because boot code reads only the BossDef', () => {
  const defs = Object.values(CONTENT_REGISTRY.bosses);
  expect(defs).toHaveLength(19);
  for (const def of defs) {
    const spec = getBossVisualSpec(def.id)!;
    const armorGroups = Object.fromEntries(def.parts.map((p) => [p.id, p.armorGroup]));
    expect(def.layer, def.id).toBe(spec.layer);
    expect(def.parts.filter((p) => p.role === 'core').map((p) => p.id).sort(), def.id)
      .toEqual(spec.cores.map((c) => c.corePartId).sort());
    for (const core of spec.cores) expect(armorGroups[core.corePartId], core.corePartId).toBe(core.armorGroup);
  }
});

it('keeps the static Classic banner copy equal to CLASSIC_STAGE_META', () => {
  for (const m of CLASSIC_STAGE_META) expect(SECTOR_BANNER_META[m.sectorId]!.title, m.sectorId).toBe(m.displayName.toUpperCase());
});

it('draws every boss phase headline on the canvas banner without blank glyphs or overflow', () => {
  const banners = new ArcadeBannerSystem();
  for (const { id } of Object.values(CONTENT_REGISTRY.bosses)) {
    for (const [phase, enrage] of [[1, 0], [2, 0], [1, 1], [1, 2]] as const) {
      banners.triggerBossPhase(id, phase, enrage, '');
      const { headline } = banners.getLayerBanner('L5_ExplosionsPickups', false)!;
      expect([...headline].filter((ch) => ch !== ' ' && !hasGlyph(ch)), headline).toEqual([]);
      expect(measureText(headline).width, headline).toBeLessThanOrEqual(270);
    }
  }
});

it('uses scaled C9 escort health and preserves the 18-tick spin delay across consecutive wreck frames', () => {
  const draw = (age: number) => {
    const out: BossOverlaySprite[] = [];
    BOSS_C9_VISUAL_SPEC.overlay!({
      tick: 100 + age, time: 100.5 + age, phaseIndex: 0, scarTier: 0, entryTicksLeft: age < 0 ? 1 : 0,
      wreckAge: age, x: 135, y: 100, partAlive: () => age < 0,
      partInfo: () => ({ dx: -80, dy: 18, hpFrac: 0.25 }),
      partPose: (_, pose) => { pose.hpSub = 168_000; return true; },
    }, out);
    return out.map((o) => String(o.id));
  };
  expect(draw(-1)).toContain('v8b_c9_edmg_a_2');
  for (let age = 0; age < 58; age++) {
    const ids = draw(age);
    expect(ids.some((id) => id.startsWith('v8b_c9_spin_a_')), String(age)).toBe(age >= 18);
  }
  expect(draw(58)).toContain('v8b_c9_ewreck_a');
});

it.each([
  'boss_c2_gantry',
  'boss_c3_battleship',
  'boss_c4_rail_dome',
  'boss_c6_super_bomber',
  'boss_c7_bomber_trio',
  'boss_c8_carrier',
  'boss_c9_hovercraft_trio',
  'boss_c10_mega_fortress',
] as const)(
  'fades all %s wreck fires with the split hulk', (bossId) => {
    for (const age of [120, 140, 155]) {
      const out: BossOverlaySprite[] = [];
      getBossVisualSpec(bossId)!.overlay!({
        tick: 500 + age, time: 500.25 + age, phaseIndex: 0, scarTier: 3, entryTicksLeft: 0,
        wreckAge: age, x: 135, y: 100, partAlive: () => false,
      }, out);
      const fires = out.filter((o) => /_(big)?fire_/.test(o.id) && o.alpha > 0);
      if (age === 155) expect(fires).toHaveLength(0);
      else {
        expect(fires.length).toBeGreaterThan(0);
        expect(fires.every((o) => o.alpha === (age === 140 ? 0.5 : 1))).toBe(true);
      }
    }
  },
);

it('R2-Neon #3 & #4: C6 fades/clears breakup pieces & impacts at age 140/155, and C4 owns hulk shadow & guards trestle/wreck_sil on fade > 0', () => {
  // C6: impact blasts fade to 0.5 at age 140, and zero sprites linger past age 155
  const c6Mid: BossOverlaySprite[] = [];
  BOSS_C6_VISUAL_SPEC.overlay!({
    tick: 640, time: 640.25, phaseIndex: 0, scarTier: 3, entryTicksLeft: 0,
    wreckAge: 140, x: 135, y: 100, partAlive: () => false,
  }, c6Mid);
  const impactsMid = c6Mid.filter((o) => String(o.id).startsWith('v8b_c6_impact_'));
  expect(impactsMid.length).toBeGreaterThan(0);
  expect(impactsMid.every((o) => o.alpha === 0.5)).toBe(true);

  const c6Done: BossOverlaySprite[] = [];
  BOSS_C6_VISUAL_SPEC.overlay!({
    tick: 655, time: 655.25, phaseIndex: 0, scarTier: 3, entryTicksLeft: 0,
    wreckAge: 155, x: 135, y: 100, partAlive: () => false,
  }, c6Done);
  expect(c6Done).toHaveLength(0);

  // C4: owns its own hulk shadow (`v8b_c4_wreck_sil`) and emits zero trestles/silhouettes once fade <= 0 (age 155)
  expect(BOSS_C4_VISUAL_SPEC.hulkOverlayOwnsShadow).toBe(true);
  const c4Done: BossOverlaySprite[] = [];
  BOSS_C4_VISUAL_SPEC.overlay!({
    tick: 655, time: 655.25, phaseIndex: 0, scarTier: 3, entryTicksLeft: 0,
    wreckAge: 155, x: 135, y: 100, partAlive: () => false,
  }, c4Done);
  expect(c4Done.some((o) => String(o.id).startsWith('v8b_c4_trestle') || o.id === 'v8b_c4_wreck_sil')).toBe(false);
  expect(c4Done).toHaveLength(0);
});

it('Classic P2-D polish: C2/C5/C6/C7/C8/C9/C10 shadows, lamps, lift guard, breakup anchors & clock rewind', () => {
  expect(BOSS_C2_VISUAL_SPEC.hulkWhole).toBe(true);
  expect(BOSS_C6_VISUAL_SPEC.hulkOverlayOwnsShadow).toBe(true);
  expect(BOSS_C9_VISUAL_SPEC.hulkOverlayOwnsShadow).toBe(true);

  // C5 soft shadow lowered to 0.25
  const c5Out: BossOverlaySprite[] = [];
  BOSS_C5_VISUAL_SPEC.overlay!({
    tick: 40, time: 40.25, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135, y: 96,
    partAlive: () => true,
  }, c5Out);
  expect(c5Out.find((o) => o.id === 'v8b_c5_shadow_soft')!.alpha).toBe(0.25);

  // C6 white tail lamp moved to (0, -86)
  const c6Out: BossOverlaySprite[] = [];
  BOSS_C6_VISUAL_SPEC.overlay!({
    tick: 10, time: 10, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135, y: 96,
    partAlive: () => true,
  }, c6Out);
  expect(c6Out.some((o) => o.id === 'v8b_c6_lamp_white_on' && o.x === 0 && o.y === -86)).toBe(true);

  // C8 red mast beacon moved to (-75, -49) & v8C8LiftDepth stays deep when rem < 0
  const c8Out: BossOverlaySprite[] = [];
  BOSS_C8_VISUAL_SPEC.overlay!({
    tick: 4, time: 4, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135, y: 96,
    partAlive: () => true,
  }, c8Out);
  expect(c8Out.some((o) => o.id === 'v8b_c8_lamp_red_on' && o.x === -75 && o.y === -49)).toBe(true);
  const liftId = 'c8_overtime_lift_probe';
  expect(v8C8LiftDepth(liftId, true, 100, 0)).toBe(-1);
  expect(v8C8LiftDepth(liftId, false, 101, 0)).toBe(0);
  expect(v8C8LiftDepth(liftId, false, 101 + 500, 0)).toBe(3);

  // C7 anchors age < 18 shadow/bank and age = 18 break-up to live/lastPartOffset (no teleport back to ±76, -22)
  const c7Live: BossOverlaySprite[] = [];
  BOSS_C7_VISUAL_SPEC.overlay!({
    tick: 200, time: 200.5, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135,
    partAlive: () => true,
    partInfo: (id) => (id.endsWith('_wing_l') ? { dx: -95, dy: -4, hpFrac: 0.6 } : { dx: 92, dy: -6, hpFrac: 0.9 }),
    bossVx: () => 0.4,
  }, c7Live);
  const c7PreBreak: BossOverlaySprite[] = [];
  BOSS_C7_VISUAL_SPEC.overlay!({
    tick: 205, time: 205.5, phaseIndex: 0, scarTier: 3, entryTicksLeft: 0, wreckAge: 5, x: 135,
    partAlive: () => false,
    lastPartOffset: (id) => (id.endsWith('_wing_l') ? [-95, -4] : [92, -6]),
  }, c7PreBreak);
  expect(c7PreBreak.some((o) => o.id === 'v8b_c7_wl_t1_bp1' && o.layer === 'shadow' && o.x === -95 + 24 && o.y === -4 + 26)).toBe(true);

  // C9 anchors age = 18 spin-out to lastPartOffset, emits live hover shadow on 'shadow', and fades hulk scar/shadow
  resetV8C9OverlayMemo();
  const c9Live: BossOverlaySprite[] = [];
  BOSS_C9_VISUAL_SPEC.overlay!({
    tick: 300, time: 300.5, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135, y: 100,
    partAlive: () => true,
    partInfo: (id) => (id.endsWith('_escort_l') ? { dx: -96, dy: 34, hpFrac: 1 } : { dx: 96, dy: 34, hpFrac: 1 }),
  }, c9Live);
  expect(c9Live.some((o) => o.id === 'v8b_c9_hull' && o.layer === 'shadow')).toBe(true);
  expect(c9Live.some((o) => o.id === 'v8b_c9_escort_a' && o.layer === 'shadow')).toBe(true);
  const c9Spin: BossOverlaySprite[] = [];
  BOSS_C9_VISUAL_SPEC.overlay!({
    tick: 318, time: 318.5, phaseIndex: 0, scarTier: 3, entryTicksLeft: 0, wreckAge: 18, x: 135, y: 100,
    partAlive: () => false,
    lastPartOffset: (id) => (id.endsWith('_escort_l') ? [-96, 34] : [96, 34]),
  }, c9Spin);
  const spinA = c9Spin.find((o) => o.id.startsWith('v8b_c9_spin_a_') && o.layer === 'top')!;
  expect(Math.abs(spinA.x - -96)).toBeLessThanOrEqual(4);
  const c9HulkDone: BossOverlaySprite[] = [];
  BOSS_C9_VISUAL_SPEC.overlay!({
    tick: 455, time: 455.5, phaseIndex: 0, scarTier: 3, entryTicksLeft: 0, wreckAge: 155, x: 135, y: 100,
    partAlive: () => false,
  }, c9HulkDone);
  expect(c9HulkDone.some((o) => o.id === 'v8b_c9_scar_cmd' || o.id === 'v8b_c9_shadow_cmd')).toBe(false);

  // C10 resets entryEndTime on clock rewind and fades defeat masonry with split hulk alpha
  const c10Enter: BossOverlaySprite[] = [];
  BOSS_C10_VISUAL_SPEC.overlay!({
    tick: 5000, time: 5000, phaseIndex: 0, scarTier: 0, entryTicksLeft: 100, wreckAge: -1, x: 135,
    partAlive: () => true, targetDx: 0, targetDy: 160,
  }, c10Enter);
  const c10Rewind: BossOverlaySprite[] = [];
  BOSS_C10_VISUAL_SPEC.overlay!({
    tick: 50, time: 50, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135,
    partAlive: () => true, targetDx: 0, targetDy: 160,
  }, c10Rewind);
  // After clock rewind with entryTicksLeft = 0, searchlights are unlocked (no entrance pool lock)
  expect(c10Rewind.some((o) => o.id === 'v8b_c10_pool')).toBe(false);
  const c10FadeDone: BossOverlaySprite[] = [];
  BOSS_C10_VISUAL_SPEC.overlay!({
    tick: 700, time: 700, phaseIndex: 0, scarTier: 3, entryTicksLeft: 0, wreckAge: 155, x: 135,
    partAlive: () => false,
  }, c10FadeDone);
  expect(c10FadeDone.some((o) => o.id.startsWith('v8b_c10_masonry_') || o.id.startsWith('v8b_c10_fire_'))).toBe(false);
});

const CLASSIC_STAGE_IDS: readonly ClassicSectorId[] = [
  'classic_s1',
  'classic_s2',
  'classic_s3',
  'classic_s4',
  'classic_s5',
  'classic_s6',
  'classic_s7',
  'classic_s8',
  'classic_s9',
  'classic_s10',
];

interface CanonicalClassicBossContract {
  readonly bossId: ClassicBossId;
  readonly sectorId: ClassicSectorId;
  readonly layer: AltitudeLayer;
}

const CANONICAL_CLASSIC_BOSSES: readonly CanonicalClassicBossContract[] = [
  { bossId: 'boss_c2_gantry', sectorId: 'classic_s2', layer: 'ground' },
  { bossId: 'boss_c3_battleship', sectorId: 'classic_s3', layer: 'ground' },
  { bossId: 'boss_c4_rail_dome', sectorId: 'classic_s4', layer: 'ground' },
  { bossId: 'boss_c5_hover_tank', sectorId: 'classic_s5', layer: 'ground' },
  { bossId: 'boss_c6_super_bomber', sectorId: 'classic_s6', layer: 'air' },
  { bossId: 'boss_c7_bomber_trio', sectorId: 'classic_s7', layer: 'air' },
  { bossId: 'boss_c8_carrier', sectorId: 'classic_s8', layer: 'ground' },
  { bossId: 'boss_c9_hovercraft_trio', sectorId: 'classic_s9', layer: 'ground' },
  { bossId: 'boss_c10_mega_fortress', sectorId: 'classic_s10', layer: 'ground' },
];

function makeTestWorld(sectorId: ClassicSectorId = 'classic_s1') {
  return createWorldState({
    ...createV07WorldInit({
      contentHash: 1,
      seed: 9001,
      mode: 'solo',
      sectorId,
      weapons: ['wpn_spread', null],
      startWeaponLevel: 2,
      initialAutofire: [false, false],
    }),
    sectorIndex: CLASSIC_STAGE_IDS.indexOf(sectorId),
  });
}

describe('Classic Fire Shark 10-Stage Boss Visual Specs & Runtime Contracts', () => {
  it('registers all 9 unique Classic BossVisualSpecs with distinct hulls (zero reuse of Core S1–S6) and exact canonical part IDs, offsets & CLASSIC_BOSSES parity', () => {
    const coreHulls = new Set<SpriteId>([
      BOSS_S1_VISUAL_SPEC.hullSpriteId,
      BOSS_S2_VISUAL_SPEC.hullSpriteId,
      BOSS_S3_VISUAL_SPEC.hullSpriteId,
      BOSS_S4_VISUAL_SPEC.hullSpriteId,
      BOSS_S5_VISUAL_SPEC.hullSpriteId,
      BOSS_S6_VISUAL_SPEC.hullSpriteId,
    ]);
    const classicHulls = new Set<SpriteId>();

    expect(getBossVisualSpecForSector('classic_s1')).toBeNull();

    for (const contract of CANONICAL_CLASSIC_BOSSES) {
      const spec = getBossVisualSpec(contract.bossId);
      expect(spec, `${contract.bossId} registered`).not.toBeNull();
      expect(getBossVisualSpecForSector(contract.sectorId), `${contract.sectorId} lookup`).toBe(spec);
      expect(spec!.sectorId).toBe(contract.sectorId);
      expect(spec!.layer).toBe(contract.layer);

      // Distinct hullSpriteId — zero reuse of Core S1–S6 hulls or sibling Classic hulls!
      expect(coreHulls.has(spec!.hullSpriteId), `${contract.bossId} must not reuse Core hull`).toBe(false);
      expect(classicHulls.has(spec!.hullSpriteId), `${contract.bossId} unique Classic hull`).toBe(false);
      classicHulls.add(spec!.hullSpriteId);

      // Core + Parts exact bidirectional 1:1 parity against `CLASSIC_BOSSES[id]`
      expect(spec!.cores).toHaveLength(1);
      expect(spec!.parts.length, `${contract.bossId} has destructible parts`).toBeGreaterThanOrEqual(2);

      const bossDef = CLASSIC_BOSSES[contract.bossId];
      expect(bossDef, `CLASSIC_BOSSES[${contract.bossId}]`).toBeDefined();
      expect(bossDef.layer, `${contract.bossId} layer parity`).toBe(spec!.layer);
      const defPartMap = new Map(bossDef.parts.map((p) => [p.id, p]));
      const defCore = defPartMap.get(spec!.cores[0]!.corePartId as BossPartId);
      expect(defCore, `${contract.bossId} core in CLASSIC_BOSSES`).toBeDefined();
      expect(defCore!.role, `${contract.bossId} core role`).toBe('core');
      expect(defCore!.offsetXFx / FX_SCALE, `${defCore!.id} offsetX`).toBe(spec!.cores[0]!.offsetX);
      expect(defCore!.offsetYFx / FX_SCALE, `${defCore!.id} offsetY`).toBe(spec!.cores[0]!.offsetY);
      expect(defCore!.armorGroup, `${defCore!.id} armorGroup`).toBe(spec!.cores[0]!.armorGroup);

      const nonCoreDefs = bossDef.parts.filter((p) => p.role !== 'core');
      expect(spec!.parts.length, `${contract.bossId} visual/sim part count parity`).toBe(nonCoreDefs.length);
      for (const p of spec!.parts) {
        const defPart = defPartMap.get(p.partId as BossPartId);
        expect(defPart, `${contract.bossId}: ${p.partId} in CLASSIC_BOSSES.parts`).toBeDefined();
        expect(defPart!.offsetXFx / FX_SCALE, `${p.partId} offsetX`).toBe(p.offsetX);
        expect(defPart!.offsetYFx / FX_SCALE, `${p.partId} offsetY`).toBe(p.offsetY);
        expect(defPart!.armorGroup, `${p.partId} armorGroup`).toBe(p.armorGroup);
      }
    }
    expect(classicHulls.size).toBe(9);
  });

  it('P1-3: pixelFont defines "&" and EVERY non-space character in CLASSIC_STAGE_META, arcadeBanners titles/kickers, and BOSS_BANNER_SUBTITLES (zero blank holes)', () => {
    expect(hasGlyph('&')).toBe(true);
    const ampRaster = rasterizeText('&', 0xffffff, 0x000000, 1);
    let ampInkPx = 0;
    for (let i = 0; i < ampRaster.rgba.length; i += 4) {
      if (ampRaster.rgba[i + 3] === 255 && (ampRaster.rgba[i]! > 0 || ampRaster.rgba[i + 1]! > 0 || ampRaster.rgba[i + 2]! > 0)) ampInkPx++;
    }
    expect(ampInkPx).toBeGreaterThanOrEqual(12);

    const classicSectors = CONTENT_REGISTRY.classicSectors!;
    const stringsToAudit: readonly (readonly [string, string])[] = [
      ...CLASSIC_STAGE_META.map((m) => [`CLASSIC_STAGE_META[${m.sectorId}].displayName`, m.displayName] as const),
      ...CLASSIC_STAGE_IDS.flatMap((id) => {
        const s = classicSectors[id];
        return [
          [`classicSectors[${id}].displayName`, s.displayName ?? ''] as const,
          [`classicSectors[${id}].actLabel`, s.actLabel ?? ''] as const,
        ];
      }),
      ...Object.entries(SECTOR_BANNER_META).flatMap(([id, meta]) => [
        [`SECTOR_BANNER_META[${id}].kicker`, meta.kicker] as const,
        [`SECTOR_BANNER_META[${id}].title`, meta.title] as const,
        [`SECTOR_BANNER_META[${id}].clearTitle`, meta.clearTitle] as const,
      ]),
      ...Object.entries(BOSS_BANNER_SUBTITLES).map(([id, sub]) => [`BOSS_BANNER_SUBTITLES[${id}]`, sub] as const),
      ['clear_no_boss', 'AREA SECURED'] as const,
      ['clear_boss', 'TARGET DESTROYED'] as const,
      ['clear_timeout', 'TIME UP // TARGET ESCAPED'] as const,
      ['clear_bonus', 'FULL DISMANTLE! + NO-HIT BONUS'] as const,
      ['warning_kicker', 'WARNING! WARNING! WARNING!'] as const,
      ['miniboss', 'CAUTION // ELITE UNIT'] as const,
    ];

    const missing: string[] = [];
    for (const [label, text] of stringsToAudit) {
      for (const ch of text) {
        if (ch === ' ') continue;
        if (!hasGlyph(ch)) {
          missing.push(`${label}: '${ch}' in "${text}"`);
          continue;
        }
        const r = rasterizeText(ch, 0xffffff, 0x000000, 1);
        let ink = 0;
        for (let i = 0; i < r.rgba.length; i += 4) {
          if (r.rgba[i + 3] === 255 && (r.rgba[i]! > 0 || r.rgba[i + 1]! > 0 || r.rgba[i + 2]! > 0)) ink++;
        }
        if (ink === 0) missing.push(`${label}: blank glyph '${ch}' in "${text}"`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('P1-4: matches armorGroup on C3 hatch & C10 quad (=1) and opens single-core shutter in livingWorld.ts as soon as armorGroup 0 parts die while armorGroup 1 stays alive', () => {
    const c3Hatch = BOSS_C3_VISUAL_SPEC.parts.find((p) => p.partId === 'boss_c3_battleship_hatch')!;
    const c10Quad = BOSS_C10_VISUAL_SPEC.parts.find((p) => p.partId === 'boss_c10_mega_fortress_quad')!;
    const c9EscortR = BOSS_C9_VISUAL_SPEC.parts.find((p) => p.partId === 'boss_c9_hovercraft_trio_escort_r')!;
    expect(c3Hatch.armorGroup).toBe(1);
    expect(c10Quad.armorGroup).toBe(1);
    expect(c9EscortR.armorGroup).toBe(0);

    // Exact armorGroup parity against CLASSIC_BOSSES for EVERY part & core across ALL 9 Classic bosses
    for (const bossDef of Object.values(CLASSIC_BOSSES)) {
      const visualSpec = getBossVisualSpec(bossDef.id)!;
      for (const coreSpec of visualSpec.cores) {
        const simCore = bossDef.parts.find((p) => p.id === coreSpec.corePartId)!;
        expect(coreSpec.armorGroup, `${bossDef.id} core ${coreSpec.corePartId} armorGroup`).toBe(simCore.armorGroup);
      }
      for (const partSpec of visualSpec.parts) {
        const simPart = bossDef.parts.find((p) => p.id === partSpec.partId)!;
        expect(partSpec.armorGroup, `${bossDef.id} part ${partSpec.partId} armorGroup`).toBe(simPart.armorGroup);
      }
    }

    // Verify single-core shutter opening on BOTH C3 Battleship and C10 Mega-Fortress while armorGroup 1 remains alive
    for (const [sectorId, spec] of [
      ['classic_s3', BOSS_C3_VISUAL_SPEC],
      ['classic_s10', BOSS_C10_VISUAL_SPEC],
    ] as const) {
      const world = makeTestWorld(sectorId);
      world.tick = 1;
      world.boss.active = true;
      world.boss.bossId = spec.bossId as typeof world.boss.bossId;
      world.boss.x = 135 * FX_SCALE;
      world.boss.y = 96 * FX_SCALE;
      world.boss.coreHpSub = 500_000;
      world.boss.coreMaxHpSub = 500_000;
      world.boss.totalHardpoints = spec.parts.length;
      world.boss.destroyedHardpoints = 0;

      const coreIdx = allocBossEnemy(world);
      const coreSlot = world.pools.enemies[coreIdx]!;
      coreSlot.bossPartId = spec.cores[0]!.corePartId as typeof coreSlot.bossPartId;
      coreSlot.x = world.boss.x + spec.cores[0]!.offsetX * FX_SCALE;
      coreSlot.y = world.boss.y + spec.cores[0]!.offsetY * FX_SCALE;
      coreSlot.hpSub = 500_000;
      coreSlot.maxHpSub = 500_000;
      world.boss.coreUid = coreSlot.uid;

      const group0Indices: number[] = [];
      for (const p of spec.parts) {
        const idx = allocBossEnemy(world);
        const slot = world.pools.enemies[idx]!;
        slot.bossPartId = p.partId as typeof slot.bossPartId;
        slot.x = world.boss.x + p.offsetX * FX_SCALE;
        slot.y = world.boss.y + p.offsetY * FX_SCALE;
        slot.hpSub = 60_000;
        slot.maxHpSub = 60_000;
        if (p.armorGroup === 0) group0Indices.push(idx);
      }

      const vfx = new VfxSystem(world.runSeed);
      vfx.observeWorld(world);
      expect(vfx.living.boss.cores[0]!.armorBroken, `${spec.bossId} sealed initially`).toBe(false);
      expect(vfx.living.boss.shutterOpenT, `${spec.bossId} shutter closed initially`).toBe(0);

      // Destroy ONLY armorGroup: 0 parts — leave the armorGroup: 1 hatch/quad ALIVE!
      for (const idx of group0Indices) freeSlot(world.pools.enemies, idx);
      world.boss.destroyedHardpoints = group0Indices.length; // 4 < 5 (globalArmorBroken is FALSE!)
      world.tick = 2;
      vfx.observeWorld(world);

      expect(vfx.living.boss.cores[0]!.armorBroken, `${spec.bossId} core opens with group 1 alive`).toBe(true);
      expect(vfx.living.boss.armorBroken, `${spec.bossId} top-level armorBroken`).toBe(true);
      for (let t = 0; t < BOSS_SHUTTER_ANIM_TICKS; t++) vfx.step();
      expect(vfx.living.boss.shutterOpenT, `${spec.bossId} shutter fully open`).toBe(1);
    }
  });

  it('P1-5 & P1-2 (render): tracks live boss-relative coordinates for sliding pod telegraphs & orbiting core dynamic light', () => {
    // 1. Stage 5 sliding pod telegraph MUST track live ±54 px pod position, not static ±28 px!
    const r5 = new PixiRenderer({ latencyMarker: false });
    try {
      r5.mountRuntimeResources({ initialSectorId: 'classic_s5' });
      const priv5 = r5 as unknown as {
        shipDrawn: [boolean, boolean];
        telegraphGraphics: { circle(x: number, y: number, r: number): unknown };
        drawTelegraphs(w: ReturnType<typeof makeTestWorld>, alpha: number): void;
      };

      const w5 = makeTestWorld('classic_s5');
      w5.tick = 120;
      w5.players[0]!.x = 135 * FX_SCALE;
      w5.players[0]!.y = 280 * FX_SCALE;
      w5.boss.active = true;
      w5.boss.bossId = 'boss_c5_hover_tank';
      w5.boss.x = 135 * FX_SCALE;
      w5.boss.y = 90 * FX_SCALE;
      w5.boss.entryRemainingTicks = 0;
      w5.boss.attackTimers = [99];

      const c5PodL = CLASSIC_BOSSES.boss_c5_hover_tank.parts.find((p) => p.id === 'boss_c5_hover_tank_pod_l')!;
      const staticPodOffsetX = c5PodL.offsetXFx / FX_SCALE;
      const staticPodOffsetY = c5PodL.offsetYFx / FX_SCALE;
      const livePodOffsetX = staticPodOffsetX + ((c5PodL.slideOffsetXFx ?? -26 * FX_SCALE) / FX_SCALE);
      const podIdx = allocBossEnemy(w5);
      const podSlot = w5.pools.enemies[podIdx]!;
      podSlot.bossPartId = 'boss_c5_hover_tank_pod_l';
      podSlot.layer = 'ground';
      podSlot.x = (135 + livePodOffsetX) * FX_SCALE; // peak lateral extension!
      podSlot.y = (90 + staticPodOffsetY) * FX_SCALE;
      podSlot.hpSub = 100_000;
      podSlot.maxHpSub = 100_000;
      podSlot.attackTimers = [6]; // inside TELEGRAPH_WINDOW_TICKS

      priv5.shipDrawn = [true, false];
      const circleCenters: [number, number][] = [];
      const origCircle = priv5.telegraphGraphics.circle.bind(priv5.telegraphGraphics);
      const circleSpy = vi.spyOn(priv5.telegraphGraphics, 'circle').mockImplementation((x: number, y: number, r: number) => {
        circleCenters.push([x, y]);
        return origCircle(x, y, r);
      });
      priv5.drawTelegraphs(w5, 1);
      circleSpy.mockRestore();

      const expectedPodX = (135 + livePodOffsetX) * RENDER_SCALE;
      const expectedPodY = (90 + staticPodOffsetY) * RENDER_SCALE;
      const staticPodX = (135 + staticPodOffsetX) * RENDER_SCALE;
      expect(circleCenters.some(([cx, cy]) => cx === expectedPodX && cy === expectedPodY)).toBe(true);
      expect(circleCenters.some(([cx]) => cx === staticPodX)).toBe(false);
    } finally {
      r5.dispose();
    }

    // 2. Stage 9 orbiting core dynamic light (`packDynamicLights`) tracks live core slot!
    const w9 = makeTestWorld('classic_s9');
    w9.tick = 150;
    w9.boss.active = true;
    w9.boss.bossId = 'boss_c9_hovercraft_trio';
    w9.boss.x = 135 * FX_SCALE;
    w9.boss.y = 92 * FX_SCALE;
    w9.boss.totalHardpoints = 4;
    w9.boss.destroyedHardpoints = 4;
    w9.boss.coreHpSub = 500_000;
    w9.boss.coreMaxHpSub = 500_000;

    const coreIdx = allocBossEnemy(w9);
    const coreSlot = w9.pools.enemies[coreIdx]!;
    coreSlot.bossPartId = 'boss_c9_hovercraft_trio_core';
    coreSlot.layer = 'ground';
    coreSlot.x = (135 + 18) * FX_SCALE; // orbited +18 px X, -7 px Y from boss center
    coreSlot.y = (92 - 7) * FX_SCALE;
    coreSlot.hpSub = 500_000;
    coreSlot.maxHpSub = 500_000;
    w9.boss.coreUid = coreSlot.uid;

    const lightBuf = new SharedLightBuffer();
    const lightCount = packDynamicLights(lightBuf, {
      world: w9,
      explosions: [],
      scrollPx: 0,
      vfxTick: 6,
      bossShutterOpenT: 1,
      alpha: 1,
      shakeXPx: 0,
      shakeYPx: 0,
      maxLights: MAX_DYNAMIC_LIGHTS,
      reducedFlash: false,
    });
    expect(lightCount).toBe(1);
    expect(lightBuf.posRad[0]).toBe((135 + 18) * RENDER_SCALE);
    expect(lightBuf.posRad[1]).toBe((92 - 7) * RENDER_SCALE);

    // When core slot is dead/absent, packDynamicLights falls back cleanly to static coreSpec offset
    freeSlot(w9.pools.enemies, coreIdx);
    const fallbackCount = packDynamicLights(lightBuf, {
      world: w9,
      explosions: [],
      scrollPx: 0,
      vfxTick: 6,
      bossShutterOpenT: 1,
      alpha: 1,
      shakeXPx: 0,
      shakeYPx: 0,
      maxLights: MAX_DYNAMIC_LIGHTS,
      reducedFlash: false,
    });
    expect(fallbackCount).toBe(1);
    expect(lightBuf.posRad[0]).toBe((135 + BOSS_C9_VISUAL_SPEC.cores[0]!.offsetX) * RENDER_SCALE);
    expect(lightBuf.posRad[1]).toBe((92 + BOSS_C9_VISUAL_SPEC.cores[0]!.offsetY) * RENDER_SCALE);
  });

  it('P1-6: wires enemy_classic_heavy_tank_husk into livingWorld.ts on destruction', () => {
    expect(huskKindForEnemyId('enemy_classic_heavy_tank')).toBe('enemy_classic_heavy_tank_husk');

    const world = makeTestWorld('classic_s1');
    world.tick = 10;
    const vfx = new VfxSystem(world.runSeed);

    const idx = allocEnemy(world);
    const slot = world.pools.enemies[idx]!;
    slot.enemyId = 'enemy_classic_heavy_tank';
    slot.layer = 'ground';
    slot.path = 'rail';
    slot.x = 140 * FX_SCALE;
    slot.y = 120 * FX_SCALE;
    slot.vx = 0;
    slot.vy = 0;
    slot.hpSub = 100_000;
    slot.maxHpSub = 100_000;
    vfx.observeWorld(world);

    freeSlot(world.pools.enemies, idx);
    world.tick = 11;
    const ev = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
    ev.xFx = 140 * FX_SCALE;
    ev.yFx = 120 * FX_SCALE;
    ev.kind = 'ground';
    ev.size = 'large';
    vfx.ingestEvents(world.events, world);

    const tankHusk = vfx.living.husks.find((h) => h.active && h.kind === 'enemy_classic_heavy_tank_husk');
    expect(tankHusk).toBeDefined();
  });

  it('P1-7 & Seat 1 P1-2: activates Stage 1 no-end-boss Victory Dance fly-off and displays AREA SECURED clear banner', () => {
    const world = makeTestWorld('classic_s1');
    world.timeline.sectorClearInvuln = true;
    world.boss.bossId = null;
    world.boss.defeated = false;
    world.boss.timedOut = false;

    expect(isInBossVictoryGrace(world)).toBe(true);

    const dance = new VictoryDanceController();
    const banners = new ArcadeBannerSystem();

    // Phase A (age 24): AREA SECURED instead of TARGET DESTROYED
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 24;
    dance.observeWorld(world);
    banners.observeWorld(world);
    const phaseA = banners.getLayerBanner('L8_InWorldHUD', false);
    expect(phaseA).not.toBeNull();
    expect(phaseA!.kind).toBe('sector_clear');
    expect(phaseA!.headline).toBe('AREA SECURED');

    // Phase B (age 101): STAGE 01 CLEAR + plane aligned in canonical formation
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 68;
    dance.observeWorld(world);
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 101;
    dance.observeWorld(world);
    banners.observeWorld(world);
    const [p0Align] = dance.sample(world, 0);
    expect(p0Align.overrideActive).toBe(true);
    expect(p0Align.phase).toBe('formation_align');
    const phaseB = banners.getLayerBanner('L8_InWorldHUD', false);
    expect(phaseB).not.toBeNull();
    expect(phaseB!.headline).toBe('STAGE 01 CLEAR');

    // Mach climb off-screen at age 176 -> sky_breath
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 176;
    const [p0Exit] = dance.sample(world, 0);
    expect(p0Exit.phase).toBe('sky_breath');
    expect(p0Exit.visible).toBe(false);
  });

  it('P2-1: C8 carrier deck hatch shutter cue reports shuttered & emits steam vents on Phase 1 hatch toggle', () => {
    expect(BOSS_C8_VISUAL_SPEC.turretShutterCue).toBeDefined();
    expect(resolveBossPartVisualState(BOSS_C8_VISUAL_SPEC, 'boss_c8_carrier_hatch_fl', 0, true, false)).toEqual({
      state: 'shuttered',
      tint: BOSS_C8_VISUAL_SPEC.turretShutterCue!.closedTint,
    });
    const w8 = makeTestWorld('classic_s8');
    w8.tick = 1;
    w8.boss.active = true;
    w8.boss.bossId = 'boss_c8_carrier';
    w8.boss.phaseIndex = 0;
    w8.boss.x = 135 * FX_SCALE;
    w8.boss.y = 96 * FX_SCALE;
    const hIdx = allocBossEnemy(w8);
    const hatch = w8.pools.enemies[hIdx]!;
    hatch.bossPartId = 'boss_c8_carrier_hatch_fl';
    hatch.hpSub = 50_000;
    hatch.maxHpSub = 50_000;
    hatch.shutterOpen = true;

    const vfx8 = new VfxSystem(w8.runSeed);
    vfx8.observeWorld(w8);
    expect(vfx8.living.boss.shutteredPartIds.has('boss_c8_carrier_hatch_fl')).toBe(false);
    hatch.shutterOpen = false;
    w8.tick = 2;
    vfx8.observeWorld(w8);
    expect(vfx8.living.boss.shutteredPartIds.has('boss_c8_carrier_hatch_fl')).toBe(true);
    expect(vfx8.steamArcs.some((a) => a.active && a.kind === 'steam_jet')).toBe(true);
  });
});

it('isolates retained Classic overlay lists and selects C7 wing frames without mutating the spec', () => {
  resetBossOverlayStates();
  const spec = BOSS_C7_VISUAL_SPEC;
  const part = spec.parts[0]!;
  const live = part.liveSpriteId;
  const frames = new Map<string, string>();
  const state = {
    tick: 50, time: 50.5, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1,
    x: 135, y: 96, partAlive: () => true, bossVx: () => 2,
    partInfo: () => ({ dx: -80, dy: -12, hpFrac: 0.35 }),
    setPartFrame: (id: string, frame: string) => frames.set(id, frame),
  };
  const first: BossOverlaySprite[] = [];
  spec.overlay!(state, first);
  expect(frames.get(part.partId)).toBe('v8b_c7_wl_t2_bp1');
  expect(part.liveSpriteId).toBe(live);
  const copy = first.map(sprite => ({ ...sprite }));
  const second: BossOverlaySprite[] = [];
  spec.overlay!({ ...state, time: 90, tick: 90, wreckAge: 32 }, second);
  expect(first).toEqual(copy);
  expect(second[0]).not.toBe(first[0]);
  resetBossOverlayStates();
});
