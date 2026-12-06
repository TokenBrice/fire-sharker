// Fire Sharker v1.0 — full 12-module & 18-blueprint content tables.
// Units: *Fx = Q24.8 (256 = 1 px) · *Sub = SubHp ×100 · *Bps = 10_000 = 1.00× · ticks @ 60 Hz.
// Tiers are behavioral (Standard / Military / Prototype), never pure stat ladders.
// `drawbacks` are module-level in the schema but apply ONLY while the Prototype tier is equipped.

import { PICKUP_PULL_MASK, type BlueprintDef, type BlueprintId, type ModuleDef, type ModuleId } from './types';

const PROTO_ORDNANCE_BOSS_CAP_SUB = 36_000;

export const MODULES: Readonly<Record<ModuleId, ModuleDef>> = {
  /* ---------------------------------------------------------------- */
  /* Shield Core (3 modules)                                          */
  /* ---------------------------------------------------------------- */

  // Shield Core — grazes feed the shield-charge gauge (+25% / +35% + overflow / +50% + momentum).
  mod_shield_graze_siphon: {
    id: 'mod_shield_graze_siphon',
    slot: 'shield_core',
    tiers: [
      {
        tier: 'standard',
        techTier: 1,
        salvageCost: 100,
        blueprintId: 'bp_mod_shield_graze_siphon',
        effect: { kind: 'graze_siphon', gaugeUnits: 750 },
        behavior: {
          kind: 'graze_siphon',
          grazeBonusBps: 2_500,
          overflowFragBonusBps: 0,
          grazeMomentumBonusBps: 0,
          gaugeUnits: 750,
        },
      },
      {
        tier: 'military',
        techTier: 1,
        salvageCost: 240,
        blueprintId: null,
        effect: { kind: 'graze_siphon', gaugeUnits: 1_050 },
        behavior: {
          kind: 'graze_siphon',
          grazeBonusBps: 3_500,
          overflowFragBonusBps: 2_500,
          grazeMomentumBonusBps: 0,
          gaugeUnits: 1_050,
        },
      },
      {
        tier: 'prototype',
        techTier: 3,
        salvageCost: 420,
        blueprintId: null,
        effect: { kind: 'graze_siphon', gaugeUnits: 1_500 },
        behavior: {
          kind: 'graze_siphon',
          grazeBonusBps: 5_000,
          overflowFragBonusBps: 2_500,
          grazeMomentumBonusBps: 1_500,
          gaugeUnits: 1_500,
        },
      },
    ],
    drawbacks: [{ kind: 'move_speed_bps', bps: -500 }],
    tags: ['has_shield_core'],
  },

  // Shield Core — behavioral shatter protection; Prototype adds +1 max charge (max 2) at -40% recharge.
  mod_shield_reinforced_cell: {
    id: 'mod_shield_reinforced_cell',
    slot: 'shield_core',
    tiers: [
      {
        tier: 'standard',
        techTier: 2,
        salvageCost: 120,
        blueprintId: 'bp_mod_shield_reinforced_cell',
        effect: { kind: 'reinforced_cell', extraCharges: 0, shatterLockoutTicks: 144, clearsOrdnance: true, ramBoost: false },
        behavior: { kind: 'reinforced_cell', extraCharges: 0, shatterLockoutTicks: 144, clearsOrdnance: true, ramBoost: false },
      },
      {
        tier: 'military',
        techTier: 2,
        salvageCost: 260,
        blueprintId: null,
        effect: { kind: 'reinforced_cell', extraCharges: 0, shatterLockoutTicks: 126, clearsOrdnance: true, ramBoost: true },
        behavior: { kind: 'reinforced_cell', extraCharges: 0, shatterLockoutTicks: 126, clearsOrdnance: true, ramBoost: true },
      },
      {
        tier: 'prototype',
        techTier: 3,
        salvageCost: 440,
        blueprintId: null,
        effect: { kind: 'reinforced_cell', extraCharges: 1, shatterLockoutTicks: 180, clearsOrdnance: true, ramBoost: true },
        behavior: { kind: 'reinforced_cell', extraCharges: 1, shatterLockoutTicks: 180, clearsOrdnance: true, ramBoost: true },
      },
    ],
    drawbacks: [{ kind: 'capacitor_rate_bps', bps: -4_000 }],
    tags: ['has_shield_core'],
  },

  // Shield Core — kill & medal Capacitor surge; Prototype refreshes Medal Chain decay grace at -50% graze Capacitor.
  mod_shield_kill_surge: {
    id: 'mod_shield_kill_surge',
    slot: 'shield_core',
    tiers: [
      {
        tier: 'standard',
        techTier: 1,
        salvageCost: 100,
        blueprintId: 'bp_mod_shield_kill_surge',
        effect: { kind: 'graze_siphon', gaugeUnits: 750 },
        behavior: {
          kind: 'kill_surge',
          killBonusBps: 2_500,
          medalBonusBps: 0,
          refreshesChainGrace: false,
          grazeCapacitorPenaltyBps: 0,
        },
      },
      {
        tier: 'military',
        techTier: 1,
        salvageCost: 240,
        blueprintId: null,
        effect: { kind: 'graze_siphon', gaugeUnits: 1_050 },
        behavior: {
          kind: 'kill_surge',
          killBonusBps: 3_500,
          medalBonusBps: 3_500,
          refreshesChainGrace: false,
          grazeCapacitorPenaltyBps: 0,
        },
      },
      {
        tier: 'prototype',
        techTier: 3,
        salvageCost: 420,
        blueprintId: null,
        effect: { kind: 'graze_siphon', gaugeUnits: 1_500 },
        behavior: {
          kind: 'kill_surge',
          killBonusBps: 5_000,
          medalBonusBps: 5_000,
          refreshesChainGrace: true,
          grazeCapacitorPenaltyBps: -5_000,
        },
      },
    ],
    drawbacks: [],
    tags: ['has_shield_core'],
  },

  /* ---------------------------------------------------------------- */
  /* Wingman (3 modules)                                              */
  /* ---------------------------------------------------------------- */

  // Wingman — intercepts Destructible Ordnance ONLY (never standard bullets).
  mod_wing_point_defense: {
    id: 'mod_wing_point_defense',
    slot: 'wingman',
    tiers: [
      {
        tier: 'standard',
        techTier: 1,
        salvageCost: 100,
        blueprintId: 'bp_mod_wing_point_defense',
        effect: { kind: 'point_defense', cooldownTicks: 45, rangeFx: 20_480 },
        behavior: { kind: 'point_defense', cooldownTicks: 45, rangeFx: 20_480 },
      },
      {
        tier: 'military',
        techTier: 1,
        salvageCost: 240,
        blueprintId: null,
        effect: { kind: 'point_defense', cooldownTicks: 30, rangeFx: 20_480 },
        behavior: { kind: 'point_defense', cooldownTicks: 30, rangeFx: 20_480 },
      },
      {
        tier: 'prototype',
        techTier: 3,
        salvageCost: 420,
        blueprintId: null,
        effect: { kind: 'point_defense', cooldownTicks: 20, rangeFx: 25_600 },
        behavior: { kind: 'point_defense', cooldownTicks: 20, rangeFx: 25_600 },
      },
    ],
    drawbacks: [{ kind: 'avionics_cooldown_ticks', ticks: 60 }],
    tags: ['has_wingman'],
  },

  // Wingman — twin flank pods (±20 px, ±64 Ang, 120 SubHp / 12t); 0 boss-part damage, never intercepts bullets.
  mod_wing_flank_turrets: {
    id: 'mod_wing_flank_turrets',
    slot: 'wingman',
    tiers: [
      {
        tier: 'standard',
        techTier: 1,
        salvageCost: 120,
        blueprintId: 'bp_mod_wing_flank_turrets',
        effect: { kind: 'point_defense', cooldownTicks: 12, rangeFx: 16_384 },
        behavior: {
          kind: 'flank_turrets',
          damageSub: 120,
          cooldownTicks: 12,
          dartsPerPod: 1,
          tracksAirborneRadiusFx: 0,
        },
      },
      {
        tier: 'military',
        techTier: 2,
        salvageCost: 260,
        blueprintId: null,
        effect: { kind: 'point_defense', cooldownTicks: 12, rangeFx: 16_384 },
        behavior: {
          kind: 'flank_turrets',
          damageSub: 120,
          cooldownTicks: 12,
          dartsPerPod: 1,
          tracksAirborneRadiusFx: 16_384, // 64 px
        },
      },
      {
        tier: 'prototype',
        techTier: 3,
        salvageCost: 440,
        blueprintId: null,
        effect: { kind: 'point_defense', cooldownTicks: 12, rangeFx: 16_384 },
        behavior: {
          kind: 'flank_turrets',
          damageSub: 120,
          cooldownTicks: 12,
          dartsPerPod: 3,
          tracksAirborneRadiusFx: 16_384,
        },
      },
    ],
    drawbacks: [{ kind: 'move_speed_bps', bps: -500 }],
    tags: ['has_wingman'],
  },

  // Wingman — homing micro-missiles re-aimed every 6t (2 × 600 SubHp / 60t); 0 boss-part damage, never intercepts bullets.
  mod_wing_micro_missile: {
    id: 'mod_wing_micro_missile',
    slot: 'wingman',
    tiers: [
      {
        tier: 'standard',
        techTier: 2,
        salvageCost: 140,
        blueprintId: 'bp_mod_wing_micro_missile',
        effect: { kind: 'point_defense', cooldownTicks: 60, rangeFx: 46_080 },
        behavior: {
          kind: 'micro_missile',
          missileCount: 2,
          damageSub: 600,
          cooldownTicks: 60,
          retargetTicks: 6,
          targetsGround: false,
        },
      },
      {
        tier: 'military',
        techTier: 2,
        salvageCost: 280,
        blueprintId: null,
        effect: { kind: 'point_defense', cooldownTicks: 60, rangeFx: 46_080 },
        behavior: {
          kind: 'micro_missile',
          missileCount: 2,
          damageSub: 600,
          cooldownTicks: 60,
          retargetTicks: 6,
          targetsGround: true,
        },
      },
      {
        tier: 'prototype',
        techTier: 3,
        salvageCost: 460,
        blueprintId: null,
        effect: { kind: 'point_defense', cooldownTicks: 60, rangeFx: 46_080 },
        behavior: {
          kind: 'micro_missile',
          missileCount: 4,
          damageSub: 600,
          cooldownTicks: 60,
          retargetTicks: 6,
          targetsGround: true,
        },
      },
    ],
    drawbacks: [{ kind: 'max_bombs', delta: -1 }],
    tags: ['has_wingman'],
  },

  /* ---------------------------------------------------------------- */
  /* Ordnance (2 modules)                                             */
  /* ---------------------------------------------------------------- */

  // Ordnance — Smart Bomb EMP converts up to 50 bullets (hard cap across ALL 3 tiers; 0 Capacitor during bomb i-frames).
  // Prototype cuts bombBossDamageCapSub to 36_000 (60%).
  mod_ord_salvage_emp: {
    id: 'mod_ord_salvage_emp',
    slot: 'ordnance',
    tiers: [
      {
        tier: 'standard',
        techTier: 2,
        salvageCost: 120,
        blueprintId: 'bp_mod_ord_salvage_emp',
        effect: { kind: 'salvage_emp', bulletCap: 50, salvagePerBullet: 1, ordnanceSalvage: 0 },
        behavior: { kind: 'salvage_emp', bulletCap: 50, salvagePerBullet: 1, ordnanceSalvage: 0 },
      },
      {
        tier: 'military',
        techTier: 2,
        salvageCost: 260,
        blueprintId: null,
        effect: { kind: 'salvage_emp', bulletCap: 50, salvagePerBullet: 1, ordnanceSalvage: 3 },
        behavior: { kind: 'salvage_emp', bulletCap: 50, salvagePerBullet: 1, ordnanceSalvage: 3 },
      },
      {
        tier: 'prototype',
        techTier: 3,
        salvageCost: 460,
        blueprintId: null,
        effect: { kind: 'salvage_emp', bulletCap: 50, salvagePerBullet: 2, ordnanceSalvage: 3 },
        behavior: {
          kind: 'salvage_emp',
          bulletCap: 50,
          salvagePerBullet: 2,
          ordnanceSalvage: 3,
          bombBossDamageCapSub: PROTO_ORDNANCE_BOSS_CAP_SUB,
        },
      },
    ],
    drawbacks: [],
    tags: ['has_ordnance_mod'],
  },

  // Ordnance — Smart Bomb deploys spaced ground-only napalm_zone hazards (r=24px, 40 HP/s, 180t/240t; 0 boss-part damage).
  // Prototype cuts bombBossDamageCapSub to 36_000 (60%).
  mod_ord_napalm_barrage: {
    id: 'mod_ord_napalm_barrage',
    slot: 'ordnance',
    tiers: [
      {
        tier: 'standard',
        techTier: 2,
        salvageCost: 140,
        blueprintId: 'bp_mod_ord_napalm_barrage',
        effect: { kind: 'salvage_emp', bulletCap: 0, salvagePerBullet: 0, ordnanceSalvage: 0 },
        behavior: {
          kind: 'napalm_barrage',
          zoneCount: 4,
          radiusFx: 6_144, // 24 px
          dpsSub: 4_000, // 40 HP/s
          durationTicks: 180,
        },
      },
      {
        tier: 'military',
        techTier: 2,
        salvageCost: 280,
        blueprintId: null,
        effect: { kind: 'salvage_emp', bulletCap: 0, salvagePerBullet: 0, ordnanceSalvage: 0 },
        behavior: {
          kind: 'napalm_barrage',
          zoneCount: 6,
          radiusFx: 6_144,
          dpsSub: 4_000,
          durationTicks: 180,
        },
      },
      {
        tier: 'prototype',
        techTier: 3,
        salvageCost: 460,
        blueprintId: null,
        effect: { kind: 'salvage_emp', bulletCap: 0, salvagePerBullet: 0, ordnanceSalvage: 0 },
        behavior: {
          kind: 'napalm_barrage',
          zoneCount: 6,
          radiusFx: 6_144,
          dpsSub: 4_000,
          durationTicks: 240,
          bombBossDamageCapSub: PROTO_ORDNANCE_BOSS_CAP_SUB,
        },
      },
    ],
    drawbacks: [],
    tags: ['has_ordnance_mod'],
  },

  /* ---------------------------------------------------------------- */
  /* Avionics (4 modules)                                             */
  /* ---------------------------------------------------------------- */

  // Avionics — 10-tick 3.2x dash (2048 Fx/t = 3.2 x MK-I 640) with ZERO i-frames.
  mod_avio_afterburner: {
    id: 'mod_avio_afterburner',
    slot: 'avionics',
    tiers: [
      {
        tier: 'standard',
        techTier: 2,
        salvageCost: 100,
        blueprintId: 'bp_mod_avio_afterburner',
        effect: { kind: 'afterburner', dashTicks: 10, speedFx: 2048, cooldownTicks: 300 },
        behavior: { kind: 'afterburner', dashTicks: 10, speedFx: 2048, cooldownTicks: 300 },
      },
      {
        tier: 'military',
        techTier: 2,
        salvageCost: 240,
        blueprintId: null,
        effect: { kind: 'afterburner', dashTicks: 10, speedFx: 2048, cooldownTicks: 240 },
        behavior: { kind: 'afterburner', dashTicks: 10, speedFx: 2048, cooldownTicks: 240 },
      },
      {
        tier: 'prototype',
        techTier: 3,
        salvageCost: 420,
        blueprintId: null,
        effect: { kind: 'afterburner', dashTicks: 14, speedFx: 2304, cooldownTicks: 300 },
        behavior: { kind: 'afterburner', dashTicks: 14, speedFx: 2304, cooldownTicks: 300 },
      },
    ],
    drawbacks: [{ kind: 'max_bombs', delta: -1 }],
    tags: ['has_active_avionics'],
  },

  // Avionics — retains weapon tier / P sub-progress on the first death each Act.
  mod_avio_power_retention: {
    id: 'mod_avio_power_retention',
    slot: 'avionics',
    tiers: [
      {
        tier: 'standard',
        techTier: 2,
        salvageCost: 140,
        blueprintId: 'bp_mod_avio_power_retention',
        effect: { kind: 'power_retention', retentionBps: 5_000 },
        behavior: { kind: 'power_retention', tier: 1, subProgressRetentionBps: 0, dropsRecoveryShard: false },
      },
      {
        tier: 'military',
        techTier: 2,
        salvageCost: 280,
        blueprintId: null,
        effect: { kind: 'power_retention', retentionBps: 7_500 },
        behavior: { kind: 'power_retention', tier: 2, subProgressRetentionBps: 5_000, dropsRecoveryShard: false },
      },
      {
        tier: 'prototype',
        techTier: 3,
        salvageCost: 460,
        blueprintId: null,
        effect: { kind: 'power_retention', retentionBps: 10_000 },
        behavior: { kind: 'power_retention', tier: 3, subProgressRetentionBps: 10_000, dropsRecoveryShard: true },
      },
    ],
    drawbacks: [{ kind: 'capacitor_rate_bps', bps: -1_000 }],
    tags: ['has_active_avionics'],
  },

  // Avionics passive — expands pickup tractor (36 px medals / 48 px + bombs / 64 px + P icons); chain-neutral (max with rf_medal_magnet).
  mod_avio_medal_tractor: {
    id: 'mod_avio_medal_tractor',
    slot: 'avionics',
    tiers: [
      {
        tier: 'standard',
        techTier: 1,
        salvageCost: 100,
        blueprintId: 'bp_mod_avio_medal_tractor',
        effect: { kind: 'power_retention', retentionBps: 3_600 },
        behavior: {
          kind: 'medal_tractor',
          radiusFx: 9_216, // 36 px
          pullMask: PICKUP_PULL_MASK.MEDAL,
        },
      },
      {
        tier: 'military',
        techTier: 2,
        salvageCost: 240,
        blueprintId: null,
        effect: { kind: 'power_retention', retentionBps: 4_800 },
        behavior: {
          kind: 'medal_tractor',
          radiusFx: 12_288, // 48 px
          pullMask: PICKUP_PULL_MASK.MEDAL | PICKUP_PULL_MASK.BOMB,
        },
      },
      {
        tier: 'prototype',
        techTier: 3,
        salvageCost: 420,
        blueprintId: null,
        effect: { kind: 'power_retention', retentionBps: 6_400 },
        behavior: {
          kind: 'medal_tractor',
          radiusFx: 16_384, // 64 px
          pullMask: PICKUP_PULL_MASK.MEDAL | PICKUP_PULL_MASK.BOMB | PICKUP_PULL_MASK.POWER,
        },
      },
    ],
    drawbacks: [{ kind: 'max_bombs', delta: -1 }],
    tags: ['has_active_avionics'],
  },

  // Avionics active — 2x Wingman fire/intercept cadence for 180t / 240t (+lock forward) / 300t (+CD reset); 900t cooldown.
  mod_avio_drone_focus: {
    id: 'mod_avio_drone_focus',
    slot: 'avionics',
    tiers: [
      {
        tier: 'standard',
        techTier: 2,
        salvageCost: 120,
        blueprintId: 'bp_mod_avio_drone_focus',
        effect: { kind: 'afterburner', dashTicks: 180, speedFx: 1280, cooldownTicks: 900 },
        behavior: {
          kind: 'drone_focus',
          durationTicks: 180,
          cooldownTicks: 900,
          locksFlankForward: false,
          resetsWingmanCooldown: false,
        },
      },
      {
        tier: 'military',
        techTier: 2,
        salvageCost: 260,
        blueprintId: null,
        effect: { kind: 'afterburner', dashTicks: 240, speedFx: 1280, cooldownTicks: 900 },
        behavior: {
          kind: 'drone_focus',
          durationTicks: 240,
          cooldownTicks: 900,
          locksFlankForward: true,
          resetsWingmanCooldown: false,
        },
      },
      {
        tier: 'prototype',
        techTier: 3,
        salvageCost: 440,
        blueprintId: null,
        effect: { kind: 'afterburner', dashTicks: 300, speedFx: 1280, cooldownTicks: 900 },
        behavior: {
          kind: 'drone_focus',
          durationTicks: 300,
          cooldownTicks: 900,
          locksFlankForward: true,
          resetsWingmanCooldown: true,
        },
      },
    ],
    drawbacks: [{ kind: 'capacitor_rate_bps', bps: -1_000 }],
    tags: ['has_active_avionics'],
  },
};

export const BLUEPRINTS: Readonly<Record<BlueprintId, BlueprintDef>> = {
  bp_mod_shield_graze_siphon: {
    id: 'bp_mod_shield_graze_siphon',
    target: { kind: 'module', moduleId: 'mod_shield_graze_siphon', tier: 'standard' },
    techTier: 1,
    fragmentsRequired: 3,
  },
  bp_mod_shield_reinforced_cell: {
    id: 'bp_mod_shield_reinforced_cell',
    target: { kind: 'module', moduleId: 'mod_shield_reinforced_cell', tier: 'standard' },
    techTier: 2,
    fragmentsRequired: 3,
  },
  bp_mod_shield_kill_surge: {
    id: 'bp_mod_shield_kill_surge',
    target: { kind: 'module', moduleId: 'mod_shield_kill_surge', tier: 'standard' },
    techTier: 1,
    fragmentsRequired: 3,
  },
  bp_mod_wing_point_defense: {
    id: 'bp_mod_wing_point_defense',
    target: { kind: 'module', moduleId: 'mod_wing_point_defense', tier: 'standard' },
    techTier: 1,
    fragmentsRequired: 3,
  },
  bp_mod_wing_flank_turrets: {
    id: 'bp_mod_wing_flank_turrets',
    target: { kind: 'module', moduleId: 'mod_wing_flank_turrets', tier: 'standard' },
    techTier: 1,
    fragmentsRequired: 3,
  },
  bp_mod_wing_micro_missile: {
    id: 'bp_mod_wing_micro_missile',
    target: { kind: 'module', moduleId: 'mod_wing_micro_missile', tier: 'standard' },
    techTier: 2,
    fragmentsRequired: 3,
  },
  bp_mod_ord_salvage_emp: {
    id: 'bp_mod_ord_salvage_emp',
    target: { kind: 'module', moduleId: 'mod_ord_salvage_emp', tier: 'standard' },
    techTier: 2,
    fragmentsRequired: 3,
  },
  bp_mod_ord_napalm_barrage: {
    id: 'bp_mod_ord_napalm_barrage',
    target: { kind: 'module', moduleId: 'mod_ord_napalm_barrage', tier: 'standard' },
    techTier: 2,
    fragmentsRequired: 3,
  },
  bp_mod_avio_afterburner: {
    id: 'bp_mod_avio_afterburner',
    target: { kind: 'module', moduleId: 'mod_avio_afterburner', tier: 'standard' },
    techTier: 2,
    fragmentsRequired: 3,
  },
  bp_mod_avio_power_retention: {
    id: 'bp_mod_avio_power_retention',
    target: { kind: 'module', moduleId: 'mod_avio_power_retention', tier: 'standard' },
    techTier: 2,
    fragmentsRequired: 3,
  },
  bp_mod_avio_medal_tractor: {
    id: 'bp_mod_avio_medal_tractor',
    target: { kind: 'module', moduleId: 'mod_avio_medal_tractor', tier: 'standard' },
    techTier: 1,
    fragmentsRequired: 3,
  },
  bp_mod_avio_drone_focus: {
    id: 'bp_mod_avio_drone_focus',
    target: { kind: 'module', moduleId: 'mod_avio_drone_focus', tier: 'standard' },
    techTier: 2,
    fragmentsRequired: 3,
  },
  bp_evol_flame_napalm: {
    id: 'bp_evol_flame_napalm',
    target: { kind: 'evolution', evolutionId: 'evol_flame_napalm' },
    techTier: 2,
    fragmentsRequired: 3,
  },
  bp_evol_spread_buckshot: {
    id: 'bp_evol_spread_buckshot',
    target: { kind: 'evolution', evolutionId: 'evol_spread_buckshot' },
    techTier: 2,
    fragmentsRequired: 3,
  },
  bp_evol_beam_arc: {
    id: 'bp_evol_beam_arc',
    target: { kind: 'evolution', evolutionId: 'evol_beam_arc' },
    techTier: 2,
    fragmentsRequired: 3,
  },
  bp_chassis_interceptor: {
    id: 'bp_chassis_interceptor',
    target: { kind: 'airframe', airframeId: 'chassis_interceptor' },
    techTier: 2,
    fragmentsRequired: 3,
  },
  bp_chassis_gunship: {
    id: 'bp_chassis_gunship',
    target: { kind: 'airframe', airframeId: 'chassis_gunship' },
    techTier: 3,
    fragmentsRequired: 3,
  },
  bp_chassis_phantom: {
    id: 'bp_chassis_phantom',
    target: { kind: 'airframe', airframeId: 'chassis_phantom' },
    techTier: 3,
    fragmentsRequired: 3,
  },
};
