// Fire Sharker v1.0 — full 21-card Field Retrofit (in-run pick) content table.
// Units: *Fx = Q24.8 (256 = 1 px) · *Sub = SubHp ×100 · *Bps = 10_000 = 1.00×.
// Every entry carries all four safety literals as `false` and `maxStacks: 1`.

import type { RetrofitDef, RetrofitId } from './types';

const SAFETY = {
  maxStacks: 1,
  grantsShieldCharge: false,
  bypassesCapacitorFloor: false,
  grantsExtraLife: false,
  erasesStandardBullets: false,
} as const;

export const RETROFITS: Readonly<Record<RetrofitId, RetrofitDef>> = {
  // Universal — always in the pick pool.
  rf_armor_breaker: {
    id: 'rf_armor_breaker',
    weight: 100,
    ...SAFETY,
    requires: [],
    effect: { kind: 'armor_break', bps: 2_000 },
  },
  rf_medal_magnet: {
    id: 'rf_medal_magnet',
    weight: 100,
    ...SAFETY,
    requires: [],
    effect: { kind: 'pickup_magnet', radiusBps: 15_000 },
  },
  rf_graze_overcharge: {
    id: 'rf_graze_overcharge',
    weight: 100,
    ...SAFETY,
    requires: [],
    effect: { kind: 'graze_overcharge', gaugeBps: 2_500 },
  },
  rf_bomb_shrapnel: {
    id: 'rf_bomb_shrapnel',
    weight: 100,
    ...SAFETY,
    requires: [],
    effect: { kind: 'bomb_shrapnel', count: 8, damageBps: 2_500 },
  },
  rf_graze_radar: {
    id: 'rf_graze_radar',
    weight: 100,
    ...SAFETY,
    requires: [],
    effect: { kind: 'graze_radar', radiusBps: 12_500 },
  },

  // Weapon / hardpoint / wingman gated.
  rf_flame_cinder_burst: {
    id: 'rf_flame_cinder_burst',
    weight: 100,
    ...SAFETY,
    requires: ['wpn_flame'],
    effect: { kind: 'weapon_bonus', weaponId: 'wpn_flame', bps: 1_500 },
  },
  rf_spread_choke: {
    id: 'rf_spread_choke',
    weight: 100,
    ...SAFETY,
    requires: ['wpn_spread'],
    effect: { kind: 'weapon_bonus', weaponId: 'wpn_spread', bps: 1_500 },
  },
  rf_beam_harmonic: {
    id: 'rf_beam_harmonic',
    weight: 100,
    ...SAFETY,
    requires: ['wpn_beam'],
    effect: { kind: 'weapon_bonus', weaponId: 'wpn_beam', bps: 1_500 },
  },
  rf_swap_shockwave: {
    id: 'rf_swap_shockwave',
    weight: 100,
    ...SAFETY,
    requires: ['has_secondary'],
    effect: { kind: 'swap_shockwave', radiusFx: 12_800, damageSub: 1_500 },
  },
  rf_swap_quickdraw: {
    id: 'rf_swap_quickdraw',
    weight: 100,
    ...SAFETY,
    requires: ['has_secondary'],
    effect: { kind: 'swap_quickdraw', rampDeltaBps: -5_000 },
  },
  rf_wingman_sync: {
    id: 'rf_wingman_sync',
    weight: 100,
    ...SAFETY,
    requires: ['has_wingman'],
    effect: { kind: 'wingman_sync', bps: 2_000 },
  },

  // Evolution-gated (6 specialized cards).
  rf_napalm_linger: {
    id: 'rf_napalm_linger',
    weight: 100,
    ...SAFETY,
    requires: ['evol_flame_napalm'],
    effect: { kind: 'weapon_bonus', weaponId: 'wpn_flame', bps: 0 },
    behavior: { kind: 'napalm_linger', extraDurationTicks: 60 },
  },
  rf_backdraft_shrapnel: {
    id: 'rf_backdraft_shrapnel',
    weight: 100,
    ...SAFETY,
    requires: ['evol_flame_backdraft'],
    effect: { kind: 'weapon_bonus', weaponId: 'wpn_flame', bps: 0 },
    behavior: { kind: 'backdraft_shrapnel', count: 3, damageSub: 900, spreadAng: 96 },
  },
  rf_flak_fuse: {
    id: 'rf_flak_fuse',
    weight: 100,
    ...SAFETY,
    requires: ['evol_spread_flak'],
    effect: { kind: 'weapon_bonus', weaponId: 'wpn_spread', bps: 0 },
    behavior: { kind: 'flak_fuse', extraShards: 2, bonusDamageBps: 1_500 },
  },
  rf_buckshot_point: {
    id: 'rf_buckshot_point',
    weight: 100,
    ...SAFETY,
    requires: ['evol_spread_buckshot'],
    effect: { kind: 'weapon_bonus', weaponId: 'wpn_spread', bps: 0 },
    behavior: { kind: 'buckshot_point', closeRangeFx: 18_432, closeDamageBps: 1_500 },
  },
  rf_rail_overpierce: {
    id: 'rf_rail_overpierce',
    weight: 100,
    ...SAFETY,
    requires: ['evol_beam_pierce'],
    effect: { kind: 'weapon_bonus', weaponId: 'wpn_beam', bps: 0 },
    behavior: { kind: 'rail_overpierce', extraPierce: 2 },
  },
  rf_arc_extra_hop: {
    id: 'rf_arc_extra_hop',
    weight: 100,
    ...SAFETY,
    requires: ['evol_beam_arc'],
    effect: { kind: 'weapon_bonus', weaponId: 'wpn_beam', bps: 0 },
    behavior: { kind: 'arc_extra_hop', extraTargets: 1 },
  },

  // Specific-module & Co-op gated.
  rf_emp_overclock: {
    id: 'rf_emp_overclock',
    weight: 100,
    ...SAFETY,
    requires: ['has_ordnance_mod'],
    requiresModuleId: 'mod_ord_salvage_emp',
    effect: { kind: 'pickup_magnet', radiusBps: 0 },
    behavior: { kind: 'emp_overclock', extraSalvagePerBullet: 1 },
  },
  rf_afterburner_wake: {
    id: 'rf_afterburner_wake',
    weight: 100,
    ...SAFETY,
    requires: ['has_active_avionics'],
    requiresModuleId: 'mod_avio_afterburner',
    effect: { kind: 'swap_shockwave', radiusFx: 5_120, damageSub: 2_400 },
    behavior: { kind: 'afterburner_wake', radiusFx: 5_120, dpsSub: 2_400, durationTicks: 90 },
  },
  rf_dismantle_specialist: {
    id: 'rf_dismantle_specialist',
    weight: 80,
    ...SAFETY,
    requires: [],
    effect: { kind: 'pickup_magnet', radiusBps: 0 },
    behavior: { kind: 'dismantle_specialist', hardpointSalvageBps: 2_500 },
  },
  rf_coop_tether: {
    id: 'rf_coop_tether',
    weight: 100,
    ...SAFETY,
    requires: ['mode_coop'],
    effect: { kind: 'pickup_magnet', radiusBps: 0 },
    behavior: { kind: 'coop_tether', beaconTicks: 300 },
  },
};
