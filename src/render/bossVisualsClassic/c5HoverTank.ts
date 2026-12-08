import type { BossVisualSpec } from '../bossVisuals';
import { makeChainBlastPoints } from './shared';

// Stage 5 — Faceted Diamond-Prow Stealth Hover-Fortress (`boss_c5_hover_tank`, 122×134 logical / 244×268 2×)
// with wide-sliding curved wing-shields (`±34 -> ±62` logical) revealing spinning twin-turbine engine bays.
//
// Draw order (renderer): under_hull plumes -> hull -> shadows -> over_hull turbines -> scars -> pods -> core.
// The spinning turbine layer therefore sits beneath the closed wing-shields and is physically revealed as the
// pods glide outward; mirrored L/R layers give counter-rotating twin intakes.
export const BOSS_C5_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c5_hover_tank',
  sectorId: 'classic_s5',
  layer: 'ground',
  hullSpriteId: 'boss_c5_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c5_hulk_split',
  animatedLayers: [
    // Cobalt-cyan undercarriage hover-jet plumes beneath the engine bays
    {
      frames: ['boss_c5_thruster_0', 'boss_c5_thruster_1'],
      offsetX: -38,
      offsetY: 50,
      mirrorX: false,
      tickShift: 1,
      placement: 'under_hull',
    },
    {
      frames: ['boss_c5_thruster_0', 'boss_c5_thruster_1'],
      offsetX: 38,
      offsetY: 50,
      mirrorX: true,
      tickShift: 1,
      placement: 'under_hull',
    },
    // Spinning twin intake turbines inside the recessed flank engine bays (revealed as the shields slide out)
    {
      frames: ['boss_c5_turbine_thruster_0', 'boss_c5_turbine_thruster_1', 'boss_c5_turbine_thruster_2'],
      offsetX: -38,
      offsetY: 3,
      mirrorX: false,
      tickShift: 1,
      placement: 'over_hull',
    },
    {
      frames: ['boss_c5_turbine_thruster_0', 'boss_c5_turbine_thruster_1', 'boss_c5_turbine_thruster_2'],
      offsetX: 38,
      offsetY: 3,
      mirrorX: true,
      tickShift: 1,
      placement: 'over_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: ['boss_c5_hull_scar_1', 'boss_c5_hull_scar_2', 'boss_c5_hull_scar_3'],
      offsetX: -22,
      offsetY: 2,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c5_hull_scar_1', 'boss_c5_hull_scar_2', 'boss_c5_hull_scar_3'],
      offsetX: 22,
      offsetY: 2,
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
        pocketHalfWPx: 14,
        maxVisibleH2x: 52,
        retractFactor: 0.8,
      },
      coreLightRgb: [0.3, 0.74, 1.0],
      coreLightRadius2x: 124,
      coreLightIntensity: 0.48,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c5_hover_tank_pod_l',
      armorGroup: 0,
      offsetX: -34,
      offsetY: 4,
      liveSpriteId: 'boss_c5_pod_l',
      wreckedSpriteId: 'boss_c5_turret_wreck',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_c5_hover_tank_pod_r',
      armorGroup: 0,
      offsetX: 34,
      offsetY: 4,
      liveSpriteId: 'boss_c5_pod_r',
      wreckedSpriteId: 'boss_c5_turret_wreck_1',
      aimsAtPlayer: false,
    },
  ],
  shadowParts: [
    { spriteId: 'boss_c5_hull', offsetX: 0, offsetY: 0, alphaScale: 0.88 },
    // Live part-bound shadows track each wing-shield as it glides and vanish when the pod is destroyed
    { spriteId: 'boss_c5_pod_l', offsetX: -34, offsetY: 4, alphaScale: 0.8, partId: 'boss_c5_hover_tank_pod_l' },
    { spriteId: 'boss_c5_pod_r', offsetX: 34, offsetY: 4, alphaScale: 0.8, partId: 'boss_c5_hover_tank_pod_r' },
  ],
  trackRuts: [],
  arcSocketOffsets: [
    [-34, 4],
    [34, 4],
    [0, 2],
    [-38, -18],
    [38, -18],
  ],
  chainBlastPoints: makeChainBlastPoints(54, 50),
};
