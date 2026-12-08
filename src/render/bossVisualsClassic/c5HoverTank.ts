import type { BossVisualSpec } from '../bossVisuals';
import { makeChainBlastPoints } from './shared';

// Stage 5 — Silver-Periwinkle Angular Hover-Tank w/ Sliding Pods (`boss_c5_hover_tank`, 104×84 logical / 208×168 2×)
export const BOSS_C5_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c5_hover_tank',
  sectorId: 'classic_s5',
  layer: 'ground',
  hullSpriteId: 'boss_c5_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c5_hulk_split',
  animatedLayers: [
    {
      frames: ['boss_c5_thruster_0', 'boss_c5_thruster_1'],
      offsetX: -24,
      offsetY: 40,
      mirrorX: false,
      tickShift: 1,
      placement: 'under_hull',
    },
    {
      frames: ['boss_c5_thruster_0', 'boss_c5_thruster_1'],
      offsetX: 24,
      offsetY: 40,
      mirrorX: true,
      tickShift: 1,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: ['boss_c5_hull_scar_1', 'boss_c5_hull_scar_2', 'boss_c5_hull_scar_3'],
      offsetX: -19,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c5_hull_scar_1', 'boss_c5_hull_scar_2', 'boss_c5_hull_scar_3'],
      offsetX: 19,
      offsetY: 0,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c5_hover_tank_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 2,
      lockedSpriteId: 'boss_c5_core_locked',
      baySpriteId: 'boss_c5_core_bay',
      exposedSpriteId: 'boss_c5_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c5_shutter_left',
        rightSpriteId: 'boss_c5_shutter_right',
        pocketHalfWPx: 12,
        maxVisibleH2x: 48,
        retractFactor: 0.78,
      },
      coreLightRgb: [0.32, 0.72, 1.0],
      coreLightRadius2x: 112,
      coreLightIntensity: 0.44,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c5_hover_tank_pod_l',
      armorGroup: 0,
      offsetX: -28,
      offsetY: 4,
      liveSpriteId: 'boss_c5_pod_l',
      wreckedSpriteId: 'boss_c5_turret_wreck',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_c5_hover_tank_pod_r',
      armorGroup: 0,
      offsetX: 28,
      offsetY: 4,
      liveSpriteId: 'boss_c5_pod_r',
      wreckedSpriteId: 'boss_c5_turret_wreck_1',
      aimsAtPlayer: false,
    },
  ],
  shadowParts: [{ spriteId: 'boss_c5_hull', offsetX: 0, offsetY: 0, alphaScale: 0.88 }],
  trackRuts: [],
  arcSocketOffsets: [
    [-28, 4],
    [28, 4],
    [0, 2],
  ],
  chainBlastPoints: makeChainBlastPoints(44, 34),
};
