// Fire Sharker v1.0 — module & blueprint content tables.
// Units: *Fx = Q24.8 (256 = 1 px) · *Sub = SubHp ×100 · *Bps = 10_000 = 1.00× · ticks @ 60 Hz.
// Tiers are behavioral (Standard / Military / Prototype), never pure stat ladders.
// `drawbacks` are module-level in the schema but apply ONLY while the Prototype tier is equipped.

import type { BlueprintDef, BlueprintId, ModuleDef, ModuleId } from './types';

export const MODULES: Readonly<Record<ModuleId, ModuleDef>> = {
  // Shield Core — grazes feed the shield-charge gauge.
  mod_shield_graze_siphon: {
    id: 'mod_shield_graze_siphon',
    slot: 'shield_core',
    tiers: [
      { tier: 'standard', techTier: 1, salvageCost: 100, blueprintId: 'bp_mod_shield_graze_siphon', effect: { kind: 'graze_siphon', gaugeUnits: 1_500 } },
      { tier: 'military', techTier: 1, salvageCost: 240, blueprintId: null, effect: { kind: 'graze_siphon', gaugeUnits: 3_000 } },
      { tier: 'prototype', techTier: 3, salvageCost: 420, blueprintId: null, effect: { kind: 'graze_siphon', gaugeUnits: 5_000 } },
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
      },
      {
        tier: 'military',
        techTier: 2,
        salvageCost: 260,
        blueprintId: null,
        effect: { kind: 'reinforced_cell', extraCharges: 0, shatterLockoutTicks: 126, clearsOrdnance: true, ramBoost: true },
      },
      {
        tier: 'prototype',
        techTier: 3,
        salvageCost: 440,
        blueprintId: null,
        effect: { kind: 'reinforced_cell', extraCharges: 1, shatterLockoutTicks: 180, clearsOrdnance: true, ramBoost: true },
      },
    ],
    drawbacks: [{ kind: 'capacitor_rate_bps', bps: -4_000 }],
    tags: ['has_shield_core'],
  },

  // Wingman — intercepts Destructible Ordnance ONLY (never standard bullets).
  mod_wing_point_defense: {
    id: 'mod_wing_point_defense',
    slot: 'wingman',
    tiers: [
      { tier: 'standard', techTier: 1, salvageCost: 100, blueprintId: 'bp_mod_wing_point_defense', effect: { kind: 'point_defense', cooldownTicks: 45, rangeFx: 20_480 } },
      { tier: 'military', techTier: 1, salvageCost: 240, blueprintId: null, effect: { kind: 'point_defense', cooldownTicks: 30, rangeFx: 20_480 } },
      { tier: 'prototype', techTier: 3, salvageCost: 420, blueprintId: null, effect: { kind: 'point_defense', cooldownTicks: 20, rangeFx: 25_600 } },
    ],
    drawbacks: [{ kind: 'avionics_cooldown_ticks', ticks: 60 }],
    tags: ['has_wingman'],
  },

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
      },
      {
        tier: 'military',
        techTier: 2,
        salvageCost: 260,
        blueprintId: null,
        effect: { kind: 'salvage_emp', bulletCap: 50, salvagePerBullet: 1, ordnanceSalvage: 3 },
      },
      {
        tier: 'prototype',
        techTier: 3,
        salvageCost: 460,
        blueprintId: null,
        effect: { kind: 'salvage_emp', bulletCap: 50, salvagePerBullet: 2, ordnanceSalvage: 3 },
      },
    ],
    drawbacks: [],
    tags: ['has_ordnance_mod'],
  },

  // Avionics — 10-tick 3.2x dash (2048 Fx/t = 3.2 x MK-I 640) with ZERO i-frames.
  mod_avio_afterburner: {
    id: 'mod_avio_afterburner',
    slot: 'avionics',
    tiers: [
      { tier: 'standard', techTier: 2, salvageCost: 100, blueprintId: 'bp_mod_avio_afterburner', effect: { kind: 'afterburner', dashTicks: 10, speedFx: 2048, cooldownTicks: 300 } },
      { tier: 'military', techTier: 2, salvageCost: 240, blueprintId: null, effect: { kind: 'afterburner', dashTicks: 10, speedFx: 2048, cooldownTicks: 240 } },
      { tier: 'prototype', techTier: 3, salvageCost: 420, blueprintId: null, effect: { kind: 'afterburner', dashTicks: 14, speedFx: 2304, cooldownTicks: 300 } },
    ],
    drawbacks: [{ kind: 'max_bombs', delta: -1 }],
    tags: ['has_active_avionics'],
  },

  // Avionics — keeps weapon tier / sub-progress on the first death each Act.
  mod_avio_power_retention: {
    id: 'mod_avio_power_retention',
    slot: 'avionics',
    tiers: [
      { tier: 'standard', techTier: 2, salvageCost: 140, blueprintId: 'bp_mod_avio_power_retention', effect: { kind: 'power_retention', retentionBps: 5_000 } },
      { tier: 'military', techTier: 2, salvageCost: 280, blueprintId: null, effect: { kind: 'power_retention', retentionBps: 7_500 } },
      { tier: 'prototype', techTier: 3, salvageCost: 460, blueprintId: null, effect: { kind: 'power_retention', retentionBps: 10_000 } },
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
  bp_mod_wing_point_defense: {
    id: 'bp_mod_wing_point_defense',
    target: { kind: 'module', moduleId: 'mod_wing_point_defense', tier: 'standard' },
    techTier: 1,
    fragmentsRequired: 3,
  },
  bp_mod_ord_salvage_emp: {
    id: 'bp_mod_ord_salvage_emp',
    target: { kind: 'module', moduleId: 'mod_ord_salvage_emp', tier: 'standard' },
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
