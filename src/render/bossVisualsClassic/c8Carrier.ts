import type { BossAnimatedLayerSpec, BossVisualSpec } from '../bossVisuals';
import { V03_LIVING } from '../palette';
import { makeChainBlastPoints } from './shared';

const C8_WAKE_FRAMES = ['boss_c8_wake_0', 'boss_c8_wake_1'] as const;

/** Tall frothy catamaran bow-wake (+Y) & stern-wake (−Y) strips streaming past both outer hulls. */
const C8_WAKES: readonly BossAnimatedLayerSpec[] = [
  { frames: C8_WAKE_FRAMES, offsetX: -75, offsetY: 46, mirrorX: false, tickShift: 2, placement: 'under_hull' },
  { frames: C8_WAKE_FRAMES, offsetX: 75, offsetY: 46, mirrorX: true, tickShift: 2, placement: 'under_hull' },
  { frames: C8_WAKE_FRAMES, offsetX: -74, offsetY: -50, mirrorX: false, tickShift: 3, placement: 'under_hull' },
  { frames: C8_WAKE_FRAMES, offsetX: 74, offsetY: -50, mirrorX: true, tickShift: 3, placement: 'under_hull' },
];

const C8_SCAR_TIERS = ['boss_c8_hull_scar_1', 'boss_c8_hull_scar_2', 'boss_c8_hull_scar_3'] as const;

// Stage 8 — Gigantic Vertical Twin-Deck Catamaran Supercarrier (`boss_c8_carrier`, 148×208 logical / 296×416 2×)
// Ground truth `boss_s8.png`: twin maroon runways, olive-khaki chevron island spine, trefoil stern (−Y),
// tapered catamaran bow ramps (+Y), 4 pop-up silo hatches (`$52–$55`) at (±46, ±58), spiral core `$4A` at (0, +2).
export const BOSS_C8_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c8_carrier',
  sectorId: 'classic_s8',
  layer: 'ground',
  hullSpriteId: 'boss_c8_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c8_hulk_split',
  animatedLayers: C8_WAKES,
  scarLayers: [
    { tierSprites: C8_SCAR_TIERS, offsetX: -46, offsetY: 0, mirrorX: false },
    { tierSprites: C8_SCAR_TIERS, offsetX: 46, offsetY: 0, mirrorX: true },
  ],
  cores: [
    {
      corePartId: 'boss_c8_carrier_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 2,
      lockedSpriteId: 'boss_c8_core_locked',
      baySpriteId: 'boss_c8_core_bay',
      exposedSpriteId: 'boss_c8_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c8_shutter_left',
        rightSpriteId: 'boss_c8_shutter_right',
        pocketHalfWPx: 13,
        maxVisibleH2x: 46,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.58, 0.16],
      coreLightRadius2x: 132,
      coreLightIntensity: 0.5,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c8_carrier_hatch_fl',
      armorGroup: 0,
      offsetX: -46,
      offsetY: 58,
      liveSpriteId: 'boss_c8_hatch_l',
      wreckedSpriteId: 'boss_c8_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c8_carrier_hatch_fr',
      armorGroup: 0,
      offsetX: 46,
      offsetY: 58,
      liveSpriteId: 'boss_c8_hatch_r',
      wreckedSpriteId: 'boss_c8_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c8_carrier_hatch_rl',
      armorGroup: 0,
      offsetX: -46,
      offsetY: -58,
      liveSpriteId: 'boss_c8_hatch_l',
      wreckedSpriteId: 'boss_c8_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c8_carrier_hatch_rr',
      armorGroup: 0,
      offsetX: 46,
      offsetY: -58,
      liveSpriteId: 'boss_c8_hatch_r',
      wreckedSpriteId: 'boss_c8_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [{ spriteId: 'boss_c8_hull', offsetX: 0, offsetY: 0, alphaScale: 0.86 }],
  trackRuts: [],
  arcSocketOffsets: [
    [-46, 58],
    [46, 58],
    [-46, -58],
    [46, -58],
  ],
  chainBlastPoints: makeChainBlastPoints(66, 96),
  turretShutterCue: {
    minPhaseIndex: 0,
    closedTint: 0x6f757c,
    ventColor: V03_LIVING.steamMid,
    steamJetLengthPx: 20,
  },
};
