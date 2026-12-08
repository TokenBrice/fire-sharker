import type { BossVisualSpec } from '../bossVisuals';
import { isV8ArtEnabled } from '../v8art';
import { makeChainBlastPoints } from './shared';

// Stage 2 — Harbor Hollow-Arch Gantry-Crawler Fortress + forward Crimson Missile-Crawler
// (`boss_c2_gantry`, 160×144 logical / 320×288 2×; ground truth `boss_s2.png`).
// The hull's centre-bottom archway is TRUE transparency, so the harbor terrain scrolls beneath the gantry,
// and the outer caterpillar treads animate through open slots cut into both walking leg pylons.
export const BOSS_C2_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c2_gantry',
  sectorId: 'classic_s2',
  layer: 'ground',
  hullSpriteId: 'boss_c2_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c2_hulk_split',
  animatedLayers: [
    {
      frames: ['boss_c2_treads_0', 'boss_c2_treads_1'],
      offsetX: -70,
      offsetY: 34,
      mirrorX: false,
      tickShift: 2,
      placement: 'under_hull',
    },
    {
      frames: ['boss_c2_treads_0', 'boss_c2_treads_1'],
      offsetX: 70,
      offsetY: 34,
      mirrorX: true,
      tickShift: 2,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: ['boss_c2_hull_scar_1', 'boss_c2_hull_scar_2', 'boss_c2_hull_scar_3'],
      offsetX: -40,
      offsetY: -16,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c2_hull_scar_1', 'boss_c2_hull_scar_2', 'boss_c2_hull_scar_3'],
      offsetX: 40,
      offsetY: -16,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c2_gantry_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: -16,
      lockedSpriteId: 'boss_c2_core_locked',
      baySpriteId: 'boss_c2_core_bay',
      exposedSpriteId: 'boss_c2_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c2_shutter_left',
        rightSpriteId: 'boss_c2_shutter_right',
        pocketHalfWPx: 13,
        maxVisibleH2x: 48,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.64, 0.16],
      coreLightRadius2x: 120,
      coreLightIntensity: 0.46,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c2_gantry_turret_l',
      armorGroup: 0,
      offsetX: -52,
      offsetY: -30,
      liveSpriteId: 'boss_c2_turret_l',
      wreckedSpriteId: 'boss_c2_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c2_gantry_turret_r',
      armorGroup: 0,
      offsetX: 52,
      offsetY: -30,
      liveSpriteId: 'boss_c2_turret_r',
      wreckedSpriteId: 'boss_c2_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c2_gantry_tread_l',
      armorGroup: 0,
      offsetX: -52,
      offsetY: 42,
      liveSpriteId: 'boss_c2_tread_armor_l',
      wreckedSpriteId: 'boss_c2_turret_wreck_1',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_c2_gantry_tread_r',
      armorGroup: 0,
      offsetX: 52,
      offsetY: 42,
      liveSpriteId: 'boss_c2_tread_armor_r',
      wreckedSpriteId: 'boss_c2_turret_wreck',
      aimsAtPlayer: false,
    },
    {
      // Independent forward crimson missile-crawler: patrols the arch mouth and vanishes when destroyed.
      partId: 'boss_c2_gantry_crawler',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 72,
      liveSpriteId: 'boss_c2_crawler',
      wreckedSpriteId: 'boss_c2_turret_wreck',
      aimsAtPlayer: false,
      hideWhenWrecked: true,
    },
  ],
  shadowParts: [
    {
      spriteId: 'boss_c2_hull',
      offsetX: 0,
      offsetY: 0,
      alphaScale: 0.9,
      // v0.8 §3.1: tall harbour gantry casts a bold >= 6 px hard ground shadow when v8 art is active;
      // flag off matches CONTACT_SHADOW_OFFSET_{X,Y} (3, 4) byte-identically.
      get shadowDx(): number {
        return isV8ArtEnabled() ? 6 : 3;
      },
      get shadowDy(): number {
        return isV8ArtEnabled() ? 7 : 4;
      },
    },
    { spriteId: 'boss_c2_crawler', offsetX: 0, offsetY: 72, alphaScale: 0.85, partId: 'boss_c2_gantry_crawler' },
  ],
  trackRuts: [
    { offsetX: -70, startOffsetY: 68, widthPx: 12, maxLengthPx: 180 },
    { offsetX: 70, startOffsetY: 68, widthPx: 12, maxLengthPx: 180 },
  ],
  arcSocketOffsets: [
    [-52, -30],
    [52, -30],
    [-52, 42],
    [52, 42],
    [0, 72],
  ],
  chainBlastPoints: makeChainBlastPoints(76, 64),
};
