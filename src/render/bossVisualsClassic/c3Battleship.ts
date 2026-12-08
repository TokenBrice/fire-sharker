import type { BossVisualSpec } from '../bossVisuals';
import { makeChainBlastPoints } from './shared';

// Stage 3 — Gargantuan Vertical Emerald Sea-Fortress Dreadnought (`boss_c3_battleship`, 148×208 logical / 296×416 2×).
// Ground truth: 1990 Fire Shark `boss_s3.png`. Stern cannon-bridge at the top (-Y), bow cutwater at the bottom (+Y).
// Part offsets mirror `BOSS_C3_BATTLESHIP` (`src/content/classic/bosses/c3Battleship.ts`) 1:1.
export const BOSS_C3_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c3_battleship',
  sectorId: 'classic_s3',
  layer: 'ground',
  hullSpriteId: 'boss_c3_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c3_hulk_split',
  animatedLayers: [
    // Tall frothy port & starboard wakes: crest hugs the flank at the bow and fans out toward the stern.
    {
      frames: ['boss_c3_wake_0', 'boss_c3_wake_1'],
      offsetX: -82,
      offsetY: 0,
      mirrorX: false,
      tickShift: 2,
      placement: 'under_hull',
    },
    {
      frames: ['boss_c3_wake_0', 'boss_c3_wake_1'],
      offsetX: 82,
      offsetY: 0,
      mirrorX: true,
      tickShift: 2,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: ['boss_c3_hull_scar_1', 'boss_c3_hull_scar_2', 'boss_c3_hull_scar_3'],
      offsetX: -24,
      offsetY: 4,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c3_hull_scar_1', 'boss_c3_hull_scar_2', 'boss_c3_hull_scar_3'],
      offsetX: 24,
      offsetY: 4,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c3_battleship_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 12,
      lockedSpriteId: 'boss_c3_core_locked',
      baySpriteId: 'boss_c3_core_bay',
      exposedSpriteId: 'boss_c3_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c3_shutter_left',
        rightSpriteId: 'boss_c3_shutter_right',
        pocketHalfWPx: 12,
        maxVisibleH2x: 44,
        retractFactor: 0.78,
      },
      coreLightRgb: [0.28, 0.9, 1.0],
      coreLightRadius2x: 140,
      coreLightIntensity: 0.48,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c3_battleship_flak_fl',
      armorGroup: 0,
      offsetX: -50,
      offsetY: 58,
      liveSpriteId: 'boss_c3_flak_l',
      wreckedSpriteId: 'boss_c3_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c3_battleship_flak_fr',
      armorGroup: 0,
      offsetX: 50,
      offsetY: 58,
      liveSpriteId: 'boss_c3_flak_r',
      wreckedSpriteId: 'boss_c3_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c3_battleship_flak_rl',
      armorGroup: 0,
      offsetX: -50,
      offsetY: -58,
      liveSpriteId: 'boss_c3_flak_l',
      wreckedSpriteId: 'boss_c3_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c3_battleship_flak_rr',
      armorGroup: 0,
      offsetX: 50,
      offsetY: -58,
      liveSpriteId: 'boss_c3_flak_r',
      wreckedSpriteId: 'boss_c3_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c3_battleship_hatch',
      armorGroup: 1,
      offsetX: 0,
      offsetY: -56,
      liveSpriteId: 'boss_c3_hatch',
      wreckedSpriteId: 'boss_c3_turret_wreck',
      aimsAtPlayer: false,
    },
  ],
  shadowParts: [{ spriteId: 'boss_c3_hull', offsetX: 0, offsetY: 0, alphaScale: 0.85 }],
  trackRuts: [],
  arcSocketOffsets: [
    [-50, 58],
    [50, 58],
    [-50, -58],
    [50, -58],
    [0, -56],
  ],
  chainBlastPoints: makeChainBlastPoints(64, 160),
};
