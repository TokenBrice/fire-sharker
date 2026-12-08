import type { BossVisualSpec } from '../bossVisuals';
import { makeChainBlastPoints } from './shared';

// Stage 9 — Glacier Ice-Hovercraft Squadron (`boss_c9_hovercraft_trio`, `$58` ×3, `boss_s9.png`):
// THREE separate ornate oval crimson / gold / emerald ice-hovercraft, ZERO connecting bridge.
//   Command hull `boss_c9_hull` 176×236 (2×) = 88×118 logical, centred on the boss.
//   Escorts `boss_c9_escort_l/r` 140×196 (2×) = 70×98 logical, independent live parts at (±72, +14)
//   gliding on opposing 2D raised-cosine hover arcs, each with its own part-bound wake & ground shadow.
const ESCORT_L = 'boss_c9_hovercraft_trio_escort_l';
const ESCORT_R = 'boss_c9_hovercraft_trio_escort_r';
const WAKE_FRAMES = ['boss_c9_wake_0', 'boss_c9_wake_1'] as const;

export const BOSS_C9_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c9_hovercraft_trio',
  sectorId: 'classic_s9',
  layer: 'ground',
  hullSpriteId: 'boss_c9_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c9_hulk_split',
  animatedLayers: [
    // Command hovercraft snow-spray cushion wake hugging both flanks of the oval skirt
    { frames: WAKE_FRAMES, offsetX: -39, offsetY: 0, mirrorX: false, tickShift: 2, placement: 'under_hull' },
    { frames: WAKE_FRAMES, offsetX: 39, offsetY: 0, mirrorX: true, tickShift: 2, placement: 'under_hull' },
    // Escort hovercraft wakes ride their live gliding part & vanish when that escort is shot down
    { frames: WAKE_FRAMES, offsetX: -31, offsetY: 0, mirrorX: false, tickShift: 2, placement: 'under_hull', partId: ESCORT_L },
    { frames: WAKE_FRAMES, offsetX: 31, offsetY: 0, mirrorX: true, tickShift: 2, placement: 'under_hull', partId: ESCORT_L },
    { frames: WAKE_FRAMES, offsetX: -31, offsetY: 0, mirrorX: false, tickShift: 2, placement: 'under_hull', partId: ESCORT_R },
    { frames: WAKE_FRAMES, offsetX: 31, offsetY: 0, mirrorX: true, tickShift: 2, placement: 'under_hull', partId: ESCORT_R },
  ],
  scarLayers: [
    {
      tierSprites: ['boss_c9_hull_scar_1', 'boss_c9_hull_scar_2', 'boss_c9_hull_scar_3'],
      offsetX: -18,
      offsetY: 2,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c9_hull_scar_1', 'boss_c9_hull_scar_2', 'boss_c9_hull_scar_3'],
      offsetX: 18,
      offsetY: 2,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c9_hovercraft_trio_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 6,
      lockedSpriteId: 'boss_c9_core_locked',
      baySpriteId: 'boss_c9_core_bay',
      exposedSpriteId: 'boss_c9_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c9_shutter_left',
        rightSpriteId: 'boss_c9_shutter_right',
        pocketHalfWPx: 12,
        maxVisibleH2x: 48,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.68, 0.2],
      coreLightRadius2x: 118,
      coreLightIntensity: 0.46,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: ESCORT_L,
      armorGroup: 0,
      offsetX: -72,
      offsetY: 14,
      liveSpriteId: 'boss_c9_escort_l',
      wreckedSpriteId: 'boss_c9_turret_wreck',
      aimsAtPlayer: false,
      hideWhenWrecked: true,
    },
    {
      partId: ESCORT_R,
      armorGroup: 0,
      offsetX: 72,
      offsetY: 14,
      liveSpriteId: 'boss_c9_escort_r',
      wreckedSpriteId: 'boss_c9_turret_wreck_1',
      aimsAtPlayer: false,
      hideWhenWrecked: true,
    },
    {
      partId: 'boss_c9_hovercraft_trio_gun_l',
      armorGroup: 0,
      offsetX: -22,
      offsetY: -30,
      liveSpriteId: 'boss_c9_gun_l',
      wreckedSpriteId: 'boss_c9_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c9_hovercraft_trio_gun_r',
      armorGroup: 0,
      offsetX: 22,
      offsetY: -30,
      liveSpriteId: 'boss_c9_gun_r',
      wreckedSpriteId: 'boss_c9_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [
    { spriteId: 'boss_c9_hull', offsetX: 0, offsetY: 0, alphaScale: 0.88 },
    { spriteId: 'boss_c9_escort_l', offsetX: -72, offsetY: 14, alphaScale: 0.84, partId: ESCORT_L },
    { spriteId: 'boss_c9_escort_r', offsetX: 72, offsetY: 14, alphaScale: 0.84, partId: ESCORT_R },
  ],
  trackRuts: [],
  arcSocketOffsets: [
    [-72, 14],
    [72, 14],
    [-22, -30],
    [22, -30],
  ],
  chainBlastPoints: makeChainBlastPoints(40, 52),
};
