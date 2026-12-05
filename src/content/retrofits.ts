// Fire Sharker v0.1 — retrofit (in-run pick) content table.
// Units: *Fx = Q24.8 (256 = 1 px) · *Sub = SubHp ×100 · *Bps = 10_000 = 1.00×.
// Every entry carries all four safety literals as `false`.

import type { RetrofitDef, RetrofitId } from './types';

const SAFETY = {
  maxStacks: 1,
  grantsShieldCharge: false,
  bypassesCapacitorFloor: false,
  grantsExtraLife: false,
  erasesStandardBullets: false,
} as const;

export const RETROFITS: Readonly<Record<RetrofitId, RetrofitDef>> = {
  // Universal (v0.1a) — always in the pick pool.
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

  // Loadout-gated.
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
};
