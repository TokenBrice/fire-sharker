// Fire Sharker v0.1 — module, blueprint & v0.1b slice content tables.
// Units: *Fx = Q24.8 (256 = 1 px) · *Sub = SubHp ×100 · *Bps = 10_000 = 1.00× · ticks @ 60 Hz.
// Tiers are behavioral (Standard / Military / Prototype), never pure stat ladders.
// `drawbacks` are module-level in the schema but apply ONLY while the Prototype tier is equipped.

import type { BlueprintDef, BlueprintId, EvolutionId, ModuleDef, ModuleId } from './types';

export const MODULES: Readonly<Record<ModuleId, ModuleDef>> = {
  // Shield Core — grazes feed the shield-charge gauge.
  mod_shield_graze_siphon: {
    id: 'mod_shield_graze_siphon',
    slot: 'shield_core',
    tiers: [
      { tier: 'standard', salvageCost: 100, blueprintId: 'bp_mod_shield_graze_siphon', effect: { kind: 'graze_siphon', gaugeUnits: 1_500 } },
      { tier: 'military', salvageCost: 240, blueprintId: null, effect: { kind: 'graze_siphon', gaugeUnits: 3_000 } },
      { tier: 'prototype', salvageCost: 420, blueprintId: null, effect: { kind: 'graze_siphon', gaugeUnits: 5_000 } },
    ],
    drawbacks: [{ kind: 'move_speed_bps', bps: -500 }],
    tags: ['has_shield_core'],
  },

  // Shield Core — tougher charges; Prototype adds +1 max charge at -40% recharge (PROTO_REINFORCED_PENALTY_BPS).
  mod_shield_reinforced_cell: {
    id: 'mod_shield_reinforced_cell',
    slot: 'shield_core',
    tiers: [
      { tier: 'standard', salvageCost: 120, blueprintId: 'bp_mod_shield_reinforced_cell', effect: { kind: 'reinforced_cell', extraCharges: 0, hpBps: 12_500 } },
      { tier: 'military', salvageCost: 260, blueprintId: null, effect: { kind: 'reinforced_cell', extraCharges: 0, hpBps: 15_000 } },
      { tier: 'prototype', salvageCost: 440, blueprintId: null, effect: { kind: 'reinforced_cell', extraCharges: 1, hpBps: 10_000 } },
    ],
    drawbacks: [{ kind: 'capacitor_rate_bps', bps: -4_000 }],
    tags: ['has_shield_core'],
  },

  // Wingman — intercepts Destructible Ordnance ONLY (never standard bullets).
  mod_wing_point_defense: {
    id: 'mod_wing_point_defense',
    slot: 'wingman',
    tiers: [
      { tier: 'standard', salvageCost: 100, blueprintId: 'bp_mod_wing_point_defense', effect: { kind: 'point_defense', cooldownTicks: 45, rangeFx: 20_480 } },
      { tier: 'military', salvageCost: 240, blueprintId: null, effect: { kind: 'point_defense', cooldownTicks: 30, rangeFx: 20_480 } },
      { tier: 'prototype', salvageCost: 420, blueprintId: null, effect: { kind: 'point_defense', cooldownTicks: 20, rangeFx: 25_600 } },
    ],
    drawbacks: [{ kind: 'avionics_cooldown_ticks', ticks: 60 }],
    tags: ['has_wingman'],
  },

  // Ordnance — EMP clears standard bullets. Prototype is flagged in resolvePlayerLoadout
  // (LOADOUT_FLAG.SALVAGE_EMP + prototype tier) to cut bombBossDamageCapSub to 36_000 (60%).
  mod_ord_salvage_emp: {
    id: 'mod_ord_salvage_emp',
    slot: 'ordnance',
    tiers: [
      { tier: 'standard', salvageCost: 120, blueprintId: 'bp_mod_ord_salvage_emp', effect: { kind: 'salvage_emp', radiusFx: 24_576, bulletCap: 50, cooldownTicks: 360 } },
      { tier: 'military', salvageCost: 260, blueprintId: null, effect: { kind: 'salvage_emp', radiusFx: 30_720, bulletCap: 60, cooldownTicks: 300 } },
      { tier: 'prototype', salvageCost: 460, blueprintId: null, effect: { kind: 'salvage_emp', radiusFx: 36_864, bulletCap: 75, cooldownTicks: 240 } },
    ],
    drawbacks: [],
    tags: ['has_ordnance_mod'],
  },

  // Avionics — 10-tick 3.2x dash (2048 Fx/t = 3.2 x MK-I 640) with ZERO i-frames.
  mod_avio_afterburner: {
    id: 'mod_avio_afterburner',
    slot: 'avionics',
    tiers: [
      { tier: 'standard', salvageCost: 100, blueprintId: 'bp_mod_avio_afterburner', effect: { kind: 'afterburner', dashTicks: 10, speedFx: 2048, cooldownTicks: 300 } },
      { tier: 'military', salvageCost: 240, blueprintId: null, effect: { kind: 'afterburner', dashTicks: 10, speedFx: 2048, cooldownTicks: 240 } },
      { tier: 'prototype', salvageCost: 420, blueprintId: null, effect: { kind: 'afterburner', dashTicks: 14, speedFx: 2304, cooldownTicks: 300 } },
    ],
    drawbacks: [{ kind: 'max_bombs', delta: -1 }],
    tags: ['has_active_avionics'],
  },

  // Avionics — keeps retentionBps of the weapon tier that would be lost on the first death per Act.
  mod_avio_power_retention: {
    id: 'mod_avio_power_retention',
    slot: 'avionics',
    tiers: [
      { tier: 'standard', salvageCost: 140, blueprintId: 'bp_mod_avio_power_retention', effect: { kind: 'power_retention', retentionBps: 5_000 } },
      { tier: 'military', salvageCost: 280, blueprintId: null, effect: { kind: 'power_retention', retentionBps: 7_500 } },
      { tier: 'prototype', salvageCost: 460, blueprintId: null, effect: { kind: 'power_retention', retentionBps: 10_000 } },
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
};

/** v0.1b slice toggle: secondary weapon slot is unlocked. */
export const SLICE_UNLOCK_SECONDARY: boolean = true;

/** Evolutions exposed by v0.1b UI filtering (tech tier 1, no blueprint gate). */
export const V01B_PLAYABLE_EVOLUTIONS: ReadonlySet<EvolutionId> = new Set<EvolutionId>([
  'evol_flame_backdraft',
  'evol_spread_flak',
  'evol_beam_pierce',
]);

/** Modules exposed by v0.1b UI filtering. */
export const V01B_PLAYABLE_MODULES: ReadonlySet<ModuleId> = new Set<ModuleId>([
  'mod_shield_graze_siphon',
  'mod_wing_point_defense',
]);
