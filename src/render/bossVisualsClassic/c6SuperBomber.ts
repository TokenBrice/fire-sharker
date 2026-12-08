import type { BossVisualSpec } from '../bossVisuals';

// Stage 6 — Colossal Edge-to-Edge Cruciform Camo Super-Bomber (`boss_c6_super_bomber`, 248×166 logical / 496×332 2×).
// Ground truth `boss_s6.png`: long tapered fuselage (glazed nose +Y toward the player, rust tail & cruciform
// tailplane -Y), playfield-wide camo wings with 4 armoured engine nacelles and 4 rotary wing cannons.
// Every part offset & armorGroup mirrors `BOSS_C6_SUPER_BOMBER` 1:1.
export const BOSS_C6_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c6_super_bomber',
  sectorId: 'classic_s6',
  layer: 'air',
  hullSpriteId: 'boss_c6_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c6_hulk_split',
  // Twin-nozzle afterburner plumes trailing (-Y) behind each wing's 2 nacelle exhausts (hull x 44/116 → logical -102/-66).
  animatedLayers: [
    {
      frames: ['boss_c6_thruster_0', 'boss_c6_thruster_1'],
      offsetX: -84,
      offsetY: -50,
      mirrorX: false,
      tickShift: 1,
      placement: 'under_hull',
    },
    {
      frames: ['boss_c6_thruster_0', 'boss_c6_thruster_1'],
      offsetX: 84,
      offsetY: -50,
      mirrorX: true,
      tickShift: 1,
      placement: 'under_hull',
    },
  ],
  // Compact mirrored half-wing battle scars (132×136 2×), masked to the wing silhouette at bake time.
  scarLayers: [
    {
      tierSprites: ['boss_c6_hull_scar_1', 'boss_c6_hull_scar_2', 'boss_c6_hull_scar_3'],
      offsetX: -56,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c6_hull_scar_1', 'boss_c6_hull_scar_2', 'boss_c6_hull_scar_3'],
      offsetX: 56,
      offsetY: 0,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c6_super_bomber_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 10,
      lockedSpriteId: 'boss_c6_core_locked',
      baySpriteId: 'boss_c6_core_bay',
      exposedSpriteId: 'boss_c6_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c6_shutter_left',
        rightSpriteId: 'boss_c6_shutter_right',
        pocketHalfWPx: 11,
        maxVisibleH2x: 40,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.62, 0.18],
      coreLightRadius2x: 132,
      coreLightIntensity: 0.46,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c6_super_bomber_wing_fl',
      armorGroup: 0,
      offsetX: -84,
      offsetY: 14,
      liveSpriteId: 'boss_c6_wing_gun_f',
      wreckedSpriteId: 'boss_c6_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c6_super_bomber_wing_fr',
      armorGroup: 0,
      offsetX: 84,
      offsetY: 14,
      liveSpriteId: 'boss_c6_wing_gun_f',
      wreckedSpriteId: 'boss_c6_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c6_super_bomber_wing_rl',
      armorGroup: 0,
      offsetX: -48,
      offsetY: -16,
      liveSpriteId: 'boss_c6_wing_gun_r',
      wreckedSpriteId: 'boss_c6_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c6_super_bomber_wing_rr',
      armorGroup: 0,
      offsetX: 48,
      offsetY: -16,
      liveSpriteId: 'boss_c6_wing_gun_r',
      wreckedSpriteId: 'boss_c6_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  // Crisp cruciform airplane shadow gliding over the scorched desert below.
  shadowParts: [{ spriteId: 'boss_c6_hull', offsetX: 0, offsetY: 0, alphaScale: 0.8 }],
  trackRuts: [],
  arcSocketOffsets: [
    [-84, 14],
    [84, 14],
    [-48, -16],
    [48, -16],
  ],
  // Chain blasts ripple along both wings, the 4 nacelles and down the fuselage from tail to nose.
  chainBlastPoints: [
    [-112, -2],
    [-102, 10],
    [-88, -12],
    [-66, 18],
    [-58, -6],
    [-30, 12],
    [0, -62],
    [0, -30],
    [-6, 2],
    [6, 34],
    [0, 62],
    [30, -8],
    [58, 14],
    [66, -14],
    [88, 8],
    [102, -10],
    [112, 4],
  ],
};
