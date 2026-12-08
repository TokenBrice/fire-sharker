import type { BossVisualSpec } from '../bossVisuals';
import { makeChainBlastPoints } from './shared';

// Stage 7 — Polished-Silver & Yellow Twin-Prop Heavy Bomber Squadron (`boss_c7_bomber_trio`, `boss_s7.png`).
// Lead command bomber 168×144 logical (336×288 2×) + two full 74×68 logical (148×136 2×) wing bombers
// weaving in V-formation at (±76, −22). Wingmen carry part-bound airplane shadows & prop discs and are
// hidden cleanly when shot down (zero floating mid-air craters).
export const BOSS_C7_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c7_bomber_trio',
  sectorId: 'classic_s7',
  layer: 'air',
  hullSpriteId: 'boss_c7_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c7_hulk_split',
  animatedLayers: [
    // Lead bomber twin propeller blur discs right on the spinners.
    {
      frames: ['boss_c7_thruster_0', 'boss_c7_thruster_1'],
      offsetX: -48,
      offsetY: 48,
      mirrorX: false,
      tickShift: 1,
      placement: 'over_hull',
    },
    {
      frames: ['boss_c7_thruster_1', 'boss_c7_thruster_0'],
      offsetX: 48,
      offsetY: 48,
      mirrorX: true,
      tickShift: 1,
      placement: 'over_hull',
    },
    // Wing bomber prop discs: bound to the weaving wingman's live position, hidden when it is shot down.
    {
      frames: ['boss_c7_thruster_2', 'boss_c7_thruster_3'],
      offsetX: -21,
      offsetY: 21,
      mirrorX: false,
      tickShift: 1,
      placement: 'over_hull',
      partId: 'boss_c7_bomber_trio_wing_l',
    },
    {
      frames: ['boss_c7_thruster_3', 'boss_c7_thruster_2'],
      offsetX: 21,
      offsetY: 21,
      mirrorX: true,
      tickShift: 1,
      placement: 'over_hull',
      partId: 'boss_c7_bomber_trio_wing_l',
    },
    {
      frames: ['boss_c7_thruster_3', 'boss_c7_thruster_2'],
      offsetX: -21,
      offsetY: 21,
      mirrorX: false,
      tickShift: 1,
      placement: 'over_hull',
      partId: 'boss_c7_bomber_trio_wing_r',
    },
    {
      frames: ['boss_c7_thruster_2', 'boss_c7_thruster_3'],
      offsetX: 21,
      offsetY: 21,
      mirrorX: true,
      tickShift: 1,
      placement: 'over_hull',
      partId: 'boss_c7_bomber_trio_wing_r',
    },
  ],
  // Hull-masked mirrored half-hull strips (88×140 2×) over wing root, glove, nacelle & fuselage.
  scarLayers: [
    {
      tierSprites: ['boss_c7_hull_scar_1', 'boss_c7_hull_scar_2', 'boss_c7_hull_scar_3'],
      offsetX: -24,
      offsetY: 4,
      mirrorX: true,
    },
    {
      tierSprites: ['boss_c7_hull_scar_1', 'boss_c7_hull_scar_2', 'boss_c7_hull_scar_3'],
      offsetX: 24,
      offsetY: 4,
      mirrorX: false,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c7_bomber_trio_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 6,
      lockedSpriteId: 'boss_c7_core_locked',
      baySpriteId: 'boss_c7_core_bay',
      exposedSpriteId: 'boss_c7_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c7_shutter_left',
        rightSpriteId: 'boss_c7_shutter_right',
        pocketHalfWPx: 11,
        maxVisibleH2x: 40,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.82, 0.28],
      coreLightRadius2x: 120,
      coreLightIntensity: 0.44,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c7_bomber_trio_wing_l',
      armorGroup: 0,
      offsetX: -76,
      offsetY: -22,
      liveSpriteId: 'boss_c7_wing_l',
      wreckedSpriteId: 'boss_c7_turret_wreck',
      aimsAtPlayer: false,
      hideWhenWrecked: true,
    },
    {
      partId: 'boss_c7_bomber_trio_wing_r',
      armorGroup: 0,
      offsetX: 76,
      offsetY: -22,
      liveSpriteId: 'boss_c7_wing_r',
      wreckedSpriteId: 'boss_c7_turret_wreck_1',
      aimsAtPlayer: false,
      hideWhenWrecked: true,
    },
    {
      partId: 'boss_c7_bomber_trio_turret_l',
      armorGroup: 0,
      offsetX: -24,
      offsetY: 34,
      liveSpriteId: 'boss_c7_turret_l',
      wreckedSpriteId: 'boss_c7_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c7_bomber_trio_turret_r',
      armorGroup: 0,
      offsetX: 24,
      offsetY: 34,
      liveSpriteId: 'boss_c7_turret_r',
      wreckedSpriteId: 'boss_c7_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  // Razor-sharp airplane shadows: lead hull + one per wing bomber tracking its live weave.
  shadowParts: [
    { spriteId: 'boss_c7_hull', offsetX: 0, offsetY: 0, alphaScale: 0.84 },
    { spriteId: 'boss_c7_wing_l', offsetX: -76, offsetY: -22, alphaScale: 0.84, partId: 'boss_c7_bomber_trio_wing_l' },
    { spriteId: 'boss_c7_wing_r', offsetX: 76, offsetY: -22, alphaScale: 0.84, partId: 'boss_c7_bomber_trio_wing_r' },
  ],
  trackRuts: [],
  arcSocketOffsets: [
    [-76, -22],
    [76, -22],
    [-24, 34],
    [24, 34],
  ],
  chainBlastPoints: makeChainBlastPoints(80, 40),
};
