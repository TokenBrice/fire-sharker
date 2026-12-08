import type { BossVisualSpec } from '../bossVisuals';
import { makeChainBlastPoints } from './shared';

// Stage 4 — Dual-Track Rail Siege Fortress (`boss_c4_rail_dome`, 100×154 logical / 200×308 2×)
// + independent right-track steel-emerald Armored Gun-Train Car (42×74 logical / 84×148 2×).
// Ground truth: `boss_s4.png` (1990 *Fire Shark*, `$61` body + `$46` armour + `$45` core, `$BD54`).
export const BOSS_C4_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c4_rail_dome',
  sectorId: 'classic_s4',
  layer: 'ground',
  hullSpriteId: 'boss_c4_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c4_hulk_split',
  animatedLayers: [
    // Heavy dark-steel rail bogies peeking out at the fortress waist & shoulders
    {
      frames: ['boss_c4_bogie_0', 'boss_c4_bogie_1'],
      offsetX: -44,
      offsetY: 4,
      mirrorX: false,
      tickShift: 2,
      placement: 'under_hull',
    },
    {
      frames: ['boss_c4_bogie_0', 'boss_c4_bogie_1'],
      offsetX: 44,
      offsetY: 4,
      mirrorX: true,
      tickShift: 2,
      placement: 'under_hull',
    },
    // Gun-train wheel trucks ride with the car on the right-hand track (hidden once the car is destroyed)
    {
      frames: ['boss_c4_gun_car_bogie_0', 'boss_c4_gun_car_bogie_1'],
      offsetX: 0,
      offsetY: 0,
      mirrorX: false,
      tickShift: 2,
      placement: 'under_hull',
      partId: 'boss_c4_rail_dome_gun_car',
    },
  ],
  scarLayers: [
    {
      tierSprites: ['boss_c4_hull_scar_1', 'boss_c4_hull_scar_2', 'boss_c4_hull_scar_3'],
      offsetX: -19,
      offsetY: 4,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c4_hull_scar_1', 'boss_c4_hull_scar_2', 'boss_c4_hull_scar_3'],
      offsetX: 19,
      offsetY: 4,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c4_rail_dome_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: -8,
      lockedSpriteId: 'boss_c4_core_locked',
      baySpriteId: 'boss_c4_core_bay',
      exposedSpriteId: 'boss_c4_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c4_shutter_left',
        rightSpriteId: 'boss_c4_shutter_right',
        pocketHalfWPx: 15,
        maxVisibleH2x: 60,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.54, 0.16],
      coreLightRadius2x: 128,
      coreLightIntensity: 0.46,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c4_rail_dome_armor_l',
      armorGroup: 0,
      offsetX: -36,
      offsetY: -10,
      liveSpriteId: 'boss_c4_armor_l',
      wreckedSpriteId: 'boss_c4_turret_wreck',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_c4_rail_dome_armor_r',
      armorGroup: 0,
      offsetX: 36,
      offsetY: -10,
      liveSpriteId: 'boss_c4_armor_r',
      wreckedSpriteId: 'boss_c4_turret_wreck_1',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_c4_rail_dome_cannon_l',
      armorGroup: 0,
      offsetX: -26,
      offsetY: 44,
      liveSpriteId: 'boss_c4_cannon_l',
      wreckedSpriteId: 'boss_c4_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c4_rail_dome_cannon_r',
      armorGroup: 0,
      offsetX: 26,
      offsetY: 44,
      liveSpriteId: 'boss_c4_cannon_r',
      wreckedSpriteId: 'boss_c4_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      // Independent right-track Gun-Train Car: glides up/down its own rail and vanishes cleanly when destroyed.
      partId: 'boss_c4_rail_dome_gun_car',
      armorGroup: 1,
      offsetX: 72,
      offsetY: 8,
      liveSpriteId: 'boss_c4_gun_car',
      wreckedSpriteId: 'boss_c4_turret_wreck',
      aimsAtPlayer: false,
      hideWhenWrecked: true,
    },
  ],
  shadowParts: [
    { spriteId: 'boss_c4_hull', offsetX: 0, offsetY: 0, alphaScale: 0.9 },
    { spriteId: 'boss_c4_gun_car', offsetX: 72, offsetY: 8, alphaScale: 0.85, partId: 'boss_c4_rail_dome_gun_car' },
  ],
  trackRuts: [],
  arcSocketOffsets: [
    [-36, -10],
    [36, -10],
    [-26, 44],
    [26, 44],
  ],
  chainBlastPoints: makeChainBlastPoints(48, 70),
};
