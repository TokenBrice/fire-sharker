// Fire Sharker v0.4 — Hades-Style In-Run Buildcraft Registries:
//   - 5 Sponsors (Inferno, Volt, Ballistics, Swarm, Aegis)
//   - 25 Core Boons (Rank 1..5, Common 1.0x / Rare 1.3x / Heroic 1.6x, zero drawbacks)
//   - 6 Cross-Sponsor Duo Synergies
//   - 15 Weapon Hammer #1s (Post-S1 Boss geometry transforms, <= 1.35x single-target)
//   - 15 Weapon Hammer #2s (Post-S4 Boss apex mutators)
//
// Pure content data: zero DOM, zero Math.*, zero external imports.

import type {
  ActiveBoonEntry,
  ActiveHammerEntry,
  BoonId,
  BoonRarity,
  CoreBoonId,
  DuoBoonId,
  Hammer1Id,
  Hammer2Id,
  HammerId,
  SponsorId,
  WeaponId,
} from './types';

/* ------------------------------------------------------------------ */
/* Sponsors                                                            */
/* ------------------------------------------------------------------ */

export interface SponsorDef {
  readonly id: SponsorId;
  readonly name: string;
  readonly shortName: string;
  readonly tagline: string;
  /** UI accent token (Aegis in-world VFX stays strictly Electric Cobalt H <= 225 deg). */
  readonly uiAccentHex: string;
  readonly worldAccentHex: string;
}

export const SPONSOR_ORDER: readonly SponsorId[] = [
  'inferno',
  'volt',
  'ballistics',
  'swarm',
  'aegis',
] as const;

export const SPONSORS: Readonly<Record<SponsorId, SponsorDef>> = {
  inferno: {
    id: 'inferno',
    name: 'INFERNO',
    shortName: 'INF',
    tagline: 'Thermal burns, napalm area denial & cryo purge.',
    uiAccentHex: '#f57c24',
    worldAccentHex: '#f57c24',
  },
  volt: {
    id: 'volt',
    name: 'VOLT',
    shortName: 'VLT',
    tagline: 'Graze momentum, Capacitor surge & forked arc chains.',
    uiAccentHex: '#3fd6f0',
    worldAccentHex: '#3fd6f0',
  },
  ballistics: {
    id: 'ballistics',
    name: 'BALLISTICS',
    shortName: 'BAL',
    tagline: 'Armor shred, hardpoint bounties, EMP bombs & quickdraw.',
    uiAccentHex: '#d8b44c',
    worldAccentHex: '#d8b44c',
  },
  swarm: {
    id: 'swarm',
    name: 'SWARM',
    shortName: 'SWM',
    tagline: 'Autonomous wingman pods, micro-missiles & Swarm Overclock.',
    uiAccentHex: '#2ee58d',
    worldAccentHex: '#2ee58d',
  },
  aegis: {
    id: 'aegis',
    name: 'AEGIS',
    shortName: 'AEG',
    tagline: 'Shield defense, pickup magnet & optional Afterburner dash.',
    uiAccentHex: '#8d7bf6',
    worldAccentHex: '#3c8cf0',
  },
} as const;

/** Rarity scalar in basis points (10_000 = 1.0x). */
export const BOON_RARITY_MULT_BPS: Readonly<Record<BoonRarity, number>> = {
  common: 10_000,
  rare: 13_000,
  heroic: 16_000,
  duo: 10_000,
} as const;

/* ------------------------------------------------------------------ */
/* Core Boons (25) & Duo Synergies (6)                                 */
/* ------------------------------------------------------------------ */

export interface BoonDef {
  readonly id: BoonId;
  readonly name: string;
  readonly description: string;
  readonly sponsorId: SponsorId;
  /** Non-null only for the 6 cross-sponsor Duo Boons. */
  readonly duoSponsors: readonly [SponsorId, SponsorId] | null;
  readonly isDuo: boolean;
  readonly maxRank: 1 | 5;
  /** Integer primary effect scale per rank (1..5 for Core Boons, 1 for Duos). */
  readonly valuesByRank: readonly number[];
  readonly tags: readonly string[];
  // Safety literals: Boons never break survival invariants.
  readonly grantsShieldCharge: false;
  readonly bypassesCapacitorFloor: false;
  readonly grantsExtraLife: false;
  readonly erasesStandardBullets: false;
}

const SAFE_BOON_LITERALS = {
  grantsShieldCharge: false,
  bypassesCapacitorFloor: false,
  grantsExtraLife: false,
  erasesStandardBullets: false,
} as const;

export const CORE_BOON_ORDER: readonly CoreBoonId[] = [
  // Inferno
  'boon_inferno_napalm_barrage',
  'boon_inferno_cinder_shots',
  'boon_inferno_scorched_detonation',
  'boon_inferno_thermal_purge',
  'boon_inferno_blazing_overdrive',
  // Volt
  'boon_volt_graze_siphon',
  'boon_volt_kill_surge',
  'boon_volt_static_arc',
  'boon_volt_graze_radar',
  'boon_volt_supercharge',
  // Ballistics
  'boon_ballistics_armor_breaker',
  'boon_ballistics_dismantle_payday',
  'boon_ballistics_bomb_shrapnel',
  'boon_ballistics_salvage_emp',
  'boon_ballistics_quickdraw_shockwave',
  // Swarm
  'boon_swarm_flank_turrets',
  'boon_swarm_micro_missile',
  'boon_swarm_point_defense',
  'boon_swarm_wingman_sync',
  'boon_swarm_focus_overclock',
  // Aegis
  'boon_aegis_reinforced_cell',
  'boon_aegis_shielded_ram',
  'boon_aegis_medal_tractor',
  'boon_aegis_emergency_bulwark',
  'boon_aegis_afterburner_thrusters',
] as const;

export const DUO_BOON_ORDER: readonly DuoBoonId[] = [
  'duo_plasma_storm',
  'duo_cinder_drones',
  'duo_tempest_capacitor',
  'duo_barrage_protocol',
  'duo_thermobaric_payload',
  'duo_vanguard_breaker',
] as const;

export const BOON_ORDER: readonly BoonId[] = [...CORE_BOON_ORDER, ...DUO_BOON_ORDER] as const;

export const BOONS: Readonly<Record<BoonId, BoonDef>> = {
  // ── INFERNO (5) ──
  boon_inferno_napalm_barrage: {
    id: 'boon_inferno_napalm_barrage',
    name: 'Napalm Barrage',
    description: 'Smart Bombs lay 4–6 ground napalm burn zones (0 boss damage).',
    sponsorId: 'inferno',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [4, 4, 5, 5, 6],
    tags: ['inferno', 'bomb', 'burn'],
    ...SAFE_BOON_LITERALS,
  },
  boon_inferno_cinder_shots: {
    id: 'boon_inferno_cinder_shots',
    name: 'Cinder Shots',
    description: 'Primary & secondary hits ignite foes for 20–44 HP/s burn DoT.',
    sponsorId: 'inferno',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [2_000, 2_600, 3_200, 3_800, 4_400],
    tags: ['inferno', 'burn', 'weapon'],
    ...SAFE_BOON_LITERALS,
  },
  boon_inferno_scorched_detonation: {
    id: 'boon_inferno_scorched_detonation',
    name: 'Scorched Detonation',
    description: 'Burning enemies detonate in a 28 px blast on death.',
    sponsorId: 'inferno',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [1_800, 2_200, 2_600, 3_000, 3_400],
    tags: ['inferno', 'burn', 'kill'],
    ...SAFE_BOON_LITERALS,
  },
  boon_inferno_thermal_purge: {
    id: 'boon_inferno_thermal_purge',
    name: 'Thermal Purge',
    description: 'Kills and Smart Bombs immediately melt Cryo chill and emit a flare pulse.',
    sponsorId: 'inferno',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [1_000, 1_200, 1_400, 1_600, 1_800],
    tags: ['inferno', 'cryo_cleanse', 'kill'],
    ...SAFE_BOON_LITERALS,
  },
  boon_inferno_blazing_overdrive: {
    id: 'boon_inferno_blazing_overdrive',
    name: 'Blazing Overdrive',
    description: '+6%–18% weapon fire cadence while holding a kill streak.',
    sponsorId: 'inferno',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [600, 900, 1_200, 1_500, 1_800],
    tags: ['inferno', 'cadence', 'weapon'],
    ...SAFE_BOON_LITERALS,
  },

  // ── VOLT (5) ──
  boon_volt_graze_siphon: {
    id: 'boon_volt_graze_siphon',
    name: 'Graze Siphon',
    description: '+20%–50% Capacitor charge from grazes plus an arc spark.',
    sponsorId: 'volt',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [2_000, 2_750, 3_500, 4_250, 5_000],
    tags: ['volt', 'graze', 'capacitor'],
    ...SAFE_BOON_LITERALS,
  },
  boon_volt_kill_surge: {
    id: 'boon_volt_kill_surge',
    name: 'Kill Surge',
    description: '+20%–50% Capacitor charge from kills and medals.',
    sponsorId: 'volt',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [2_000, 2_750, 3_500, 4_250, 5_000],
    tags: ['volt', 'kill', 'capacitor'],
    ...SAFE_BOON_LITERALS,
  },
  boon_volt_static_arc: {
    id: 'boon_volt_static_arc',
    name: 'Static Arc',
    description: 'Every 6th shot forks a lightning bolt (shared 6-bolt cap, <= 12% boss cap).',
    sponsorId: 'volt',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [600, 750, 900, 1_050, 1_200],
    tags: ['volt', 'arc', 'weapon'],
    ...SAFE_BOON_LITERALS,
  },
  boon_volt_graze_radar: {
    id: 'boon_volt_graze_radar',
    name: 'Graze Radar',
    description: 'Expands graze ring radius by +4 to +10 px.',
    sponsorId: 'volt',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [1_024, 1_408, 1_792, 2_176, 2_560],
    tags: ['volt', 'graze'],
    ...SAFE_BOON_LITERALS,
  },
  boon_volt_supercharge: {
    id: 'boon_volt_supercharge',
    name: 'Supercharge',
    description: '+10%–22% weapon damage while at least 1 Shield Charge is active.',
    sponsorId: 'volt',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [1_000, 1_300, 1_600, 1_900, 2_200],
    tags: ['volt', 'shield', 'weapon'],
    ...SAFE_BOON_LITERALS,
  },

  // ── BALLISTICS (5) ──
  boon_ballistics_armor_breaker: {
    id: 'boon_ballistics_armor_breaker',
    name: 'Armor Breaker',
    description: 'Shreds 25%–65% of enemy armor reduction (never bypasses boss core armor lock).',
    sponsorId: 'ballistics',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [2_500, 3_500, 4_500, 5_500, 6_500],
    tags: ['ballistics', 'armor_shred'],
    ...SAFE_BOON_LITERALS,
  },
  boon_ballistics_dismantle_payday: {
    id: 'boon_ballistics_dismantle_payday',
    name: 'Dismantle Payday',
    description: '+10%–22% damage vs non-core boss hardpoints and +30% hardpoint Salvage.',
    sponsorId: 'ballistics',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [1_000, 1_300, 1_600, 1_900, 2_200],
    tags: ['ballistics', 'hardpoint', 'salvage'],
    ...SAFE_BOON_LITERALS,
  },
  boon_ballistics_bomb_shrapnel: {
    id: 'boon_ballistics_bomb_shrapnel',
    name: 'Bomb Shrapnel',
    description: 'Smart Bombs burst into radial shrapnel shards (non-boss targets).',
    sponsorId: 'ballistics',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [8, 10, 12, 14, 16],
    tags: ['ballistics', 'bomb', 'shrapnel'],
    ...SAFE_BOON_LITERALS,
  },
  boon_ballistics_salvage_emp: {
    id: 'boon_ballistics_salvage_emp',
    name: 'Salvage EMP',
    description: 'Smart Bombs convert up to 50 erased bullets/ordnance into Salvage (0 Capacitor).',
    sponsorId: 'ballistics',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [1, 2, 2, 3, 3],
    tags: ['ballistics', 'bomb', 'salvage'],
    ...SAFE_BOON_LITERALS,
  },
  boon_ballistics_quickdraw_shockwave: {
    id: 'boon_ballistics_quickdraw_shockwave',
    name: 'Concussion Shockwave',
    description: 'Smart Bombs and every 6th graze emit a clearing 50 px shockwave (6 s shared ICD).',
    sponsorId: 'ballistics',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [1_200, 1_500, 1_800, 2_100, 2_400],
    tags: ['ballistics', 'bomb', 'graze'],
    ...SAFE_BOON_LITERALS,
  },

  // ── SWARM (5) ──
  boon_swarm_flank_turrets: {
    id: 'boon_swarm_flank_turrets',
    name: 'Flank Turrets',
    description: 'Deploys twin auto-tracking flank pods at +/-15,+8 px (Swarm boss dmg <= 10%).',
    sponsorId: 'swarm',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [1_000, 1_200, 1_400, 1_600, 1_800],
    tags: ['swarm', 'pod'],
    ...SAFE_BOON_LITERALS,
  },
  boon_swarm_micro_missile: {
    id: 'boon_swarm_micro_missile',
    name: 'Micro-Missile Pod',
    description: 'Launches homing micro-missile salvoes from +/-22,+12 px wing pods.',
    sponsorId: 'swarm',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [2, 2, 3, 3, 4],
    tags: ['swarm', 'pod', 'homing'],
    ...SAFE_BOON_LITERALS,
  },
  boon_swarm_point_defense: {
    id: 'boon_swarm_point_defense',
    name: 'Point-Defense Drone',
    description: 'Trailing escort drone intercepts destructible missiles, mines & heavy rockets.',
    sponsorId: 'swarm',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [45, 39, 33, 27, 22],
    tags: ['swarm', 'pod', 'ordnance_defense'],
    ...SAFE_BOON_LITERALS,
  },
  boon_swarm_wingman_sync: {
    id: 'boon_swarm_wingman_sync',
    name: 'Wingman Sync',
    description: '+15%–45% Swarm pod fire cadence and damage (capped inside 10% boss ceiling).',
    sponsorId: 'swarm',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [1_500, 2_250, 3_000, 3_750, 4_500],
    tags: ['swarm', 'pod_buff'],
    ...SAFE_BOON_LITERALS,
  },
  boon_swarm_focus_overclock: {
    id: 'boon_swarm_focus_overclock',
    name: 'Swarm Overclock',
    description: 'Overclocks active Swarm pods to 1.20x–1.50x cadence while firing (scales with rank & rarity, capped <= 1.50x, no extra key).',
    sponsorId: 'swarm',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    // 1.20x -> 1.30x by rank; Rare / Heroic add +0.10x / +0.20x in getBoonEffectiveValue (hard-capped <= 1.50x).
    valuesByRank: [12_000, 12_250, 12_500, 12_750, 13_000],
    tags: ['swarm', 'pod_buff', 'cadence'],
    ...SAFE_BOON_LITERALS,
  },

  // ── AEGIS (5) ──
  boon_aegis_reinforced_cell: {
    id: 'boon_aegis_reinforced_cell',
    name: 'Reinforced Cell',
    description: 'Reduces shield-shatter Capacitor lockout down to a 120t floor and clears ordnance within 36 px.',
    sponsorId: 'aegis',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [165, 150, 140, 130, 120],
    tags: ['aegis', 'shield'],
    ...SAFE_BOON_LITERALS,
  },
  boon_aegis_shielded_ram: {
    id: 'boon_aegis_shielded_ram',
    name: 'Shielded Ram',
    description: 'While shielded, hull contact pushes and damages light airborne foes (0 Capacitor).',
    sponsorId: 'aegis',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [1_500, 2_000, 2_500, 3_000, 3_500],
    tags: ['aegis', 'shield', 'ram'],
    ...SAFE_BOON_LITERALS,
  },
  boon_aegis_medal_tractor: {
    id: 'boon_aegis_medal_tractor',
    name: 'Medal Tractor',
    description: 'Expands pickup magnet radius to 36–68 px for medals, power icons, and bombs.',
    sponsorId: 'aegis',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [9_216, 11_264, 13_312, 15_360, 17_408],
    tags: ['aegis', 'magnet'],
    ...SAFE_BOON_LITERALS,
  },
  boon_aegis_emergency_bulwark: {
    id: 'boon_aegis_emergency_bulwark',
    name: 'Emergency Bulwark',
    description: '+25%–60% Capacitor recharge while down to 1 reserve life (respects shield caps).',
    sponsorId: 'aegis',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [2_500, 3_375, 4_250, 5_125, 6_000],
    tags: ['aegis', 'capacitor'],
    ...SAFE_BOON_LITERALS,
  },
  boon_aegis_afterburner_thrusters: {
    id: 'boon_aegis_afterburner_thrusters',
    name: 'Afterburner Thrusters',
    description: 'Optional ACTIVE-key micro-dash with swept collision and zero i-frames.',
    sponsorId: 'aegis',
    duoSponsors: null,
    isDuo: false,
    maxRank: 5,
    valuesByRank: [240, 210, 180, 150, 120],
    tags: ['aegis', 'active_dash'],
    ...SAFE_BOON_LITERALS,
  },

  // ── 6 CROSS-SPONSOR DUO SYNERGIES ──
  duo_plasma_storm: {
    id: 'duo_plasma_storm',
    name: 'Plasma Storm',
    description: 'DUO (Inferno x Volt): Volt lightning arcs detonate burning enemies.',
    sponsorId: 'inferno',
    duoSponsors: ['inferno', 'volt'],
    isDuo: true,
    maxRank: 1,
    valuesByRank: [2_500],
    tags: ['duo', 'inferno', 'volt'],
    ...SAFE_BOON_LITERALS,
  },
  duo_cinder_drones: {
    id: 'duo_cinder_drones',
    name: 'Cinder Drones',
    description: 'DUO (Inferno x Swarm): Swarm wingman pods ignite targets with Inferno burn DoT.',
    sponsorId: 'inferno',
    duoSponsors: ['inferno', 'swarm'],
    isDuo: true,
    maxRank: 1,
    valuesByRank: [1_800],
    tags: ['duo', 'inferno', 'swarm'],
    ...SAFE_BOON_LITERALS,
  },
  duo_tempest_capacitor: {
    id: 'duo_tempest_capacitor',
    name: 'Tempest Capacitor',
    description: 'DUO (Volt x Aegis): Shield Shatter unleashes an ordnance-clearing Volt chain and queues +25% Capacitor when lockout ends.',
    sponsorId: 'volt',
    duoSponsors: ['volt', 'aegis'],
    isDuo: true,
    maxRank: 1,
    valuesByRank: [2_500],
    tags: ['duo', 'volt', 'aegis'],
    ...SAFE_BOON_LITERALS,
  },
  duo_barrage_protocol: {
    id: 'duo_barrage_protocol',
    name: 'Barrage Protocol',
    description: 'DUO (Ballistics x Swarm): Smart Bombs and every 6th graze fire a triple Swarm salvo (6 s shared ICD).',
    sponsorId: 'ballistics',
    duoSponsors: ['ballistics', 'swarm'],
    isDuo: true,
    maxRank: 1,
    valuesByRank: [3],
    tags: ['duo', 'ballistics', 'swarm'],
    ...SAFE_BOON_LITERALS,
  },
  duo_thermobaric_payload: {
    id: 'duo_thermobaric_payload',
    name: 'Thermobaric Payload',
    description: 'DUO (Ballistics x Inferno): Bomb Shrapnel ignites mini-napalm puddles on impact.',
    sponsorId: 'ballistics',
    duoSponsors: ['ballistics', 'inferno'],
    isDuo: true,
    maxRank: 1,
    valuesByRank: [120],
    tags: ['duo', 'ballistics', 'inferno'],
    ...SAFE_BOON_LITERALS,
  },
  duo_vanguard_breaker: {
    id: 'duo_vanguard_breaker',
    name: 'Vanguard Breaker',
    description: 'DUO (Aegis x Ballistics): While shielded, +15% hardpoint damage and +25% enemy armor shred.',
    sponsorId: 'aegis',
    duoSponsors: ['aegis', 'ballistics'],
    isDuo: true,
    maxRank: 1,
    valuesByRank: [1_500],
    tags: ['duo', 'aegis', 'ballistics'],
    ...SAFE_BOON_LITERALS,
  },
} as const;

/* ------------------------------------------------------------------ */
/* Weapon Hammers (15 Tier-1 + 15 Tier-2 = 30 total)                   */
/* ------------------------------------------------------------------ */

export interface HammerDef {
  readonly id: HammerId;
  readonly weaponId: WeaponId;
  readonly tier: 1 | 2;
  readonly name: string;
  readonly description: string;
  /** Direct single-target scalar in bps (Hammer #1 strictly <= 13_500 = 1.35x). */
  readonly singleTargetBps: number;
}

export const HAMMER1_ORDER: readonly Hammer1Id[] = [
  'ham1_spread_flak',
  'ham1_spread_buckshot',
  'ham1_spread_ricochet',
  'ham1_flame_napalm',
  'ham1_flame_backdraft',
  'ham1_flame_jet_lance',
  'ham1_beam_railbeam',
  'ham1_beam_arc',
  'ham1_beam_refraction',
  'ham1_seeker_macross',
  'ham1_seeker_breach',
  'ham1_seeker_salvo',
  'ham1_flamer_hydra_sweep',
  'ham1_flamer_crown_nova',
  'ham1_flamer_twin_core',
] as const;

export const HAMMER2_ORDER: readonly Hammer2Id[] = [
  'ham2_spread_overpressure',
  'ham2_spread_shrapnel_fuse',
  'ham2_spread_wide_sweep',
  'ham2_flame_napalm_linger',
  'ham2_flame_cinder_burst',
  'ham2_flame_wildfire',
  'ham2_beam_overpierce',
  'ham2_beam_resonance',
  'ham2_beam_prism_nova',
  'ham2_seeker_swarm_echo',
  'ham2_seeker_proximity_fuse',
  'ham2_seeker_focus_overclock',
  'ham2_flamer_scorch_trail',
  'ham2_flamer_dragon_focus',
  'ham2_flamer_solar_crown',
] as const;

export const HAMMER_ORDER: readonly HammerId[] = [...HAMMER1_ORDER, ...HAMMER2_ORDER] as const;

export const HAMMERS_TIER1: Readonly<Record<Hammer1Id, HammerDef>> = {
  ham1_spread_flak: {
    id: 'ham1_spread_flak',
    weaponId: 'wpn_spread',
    tier: 1,
    name: 'Flak Burst',
    description: 'Chevron impacts burst into 3 shrapnel darts in a forward cone.',
    singleTargetBps: 10_500,
  },
  ham1_spread_buckshot: {
    id: 'ham1_spread_buckshot',
    weaponId: 'wpn_spread',
    tier: 1,
    name: 'Point-Blank Buckshot',
    description: 'Tightens close-range punch (+15% <= 72 px) with 16 px splash.',
    singleTargetBps: 11_500,
  },
  ham1_spread_ricochet: {
    id: 'ham1_spread_ricochet',
    weaponId: 'wpn_spread',
    tier: 1,
    name: 'Wall-Bank Fan',
    description: 'Outer chevrons ricochet off playfield edges back across the screen.',
    singleTargetBps: 10_500,
  },
  ham1_flame_napalm: {
    id: 'ham1_flame_napalm',
    weaponId: 'wpn_flame',
    tier: 1,
    name: 'Napalm Carpet',
    description: 'Plumes ignite enemies with lingering burn DoT.',
    singleTargetBps: 10_000,
  },
  ham1_flame_backdraft: {
    id: 'ham1_flame_backdraft',
    weaponId: 'wpn_flame',
    tier: 1,
    name: 'Backdraft Ordnance-Cutter',
    description: 'Shark Fire plumes slice through destructible missiles, mines & rockets.',
    singleTargetBps: 11_000,
  },
  ham1_flame_jet_lance: {
    id: 'ham1_flame_jet_lance',
    weaponId: 'wpn_flame',
    tier: 1,
    name: 'Concentrated Jet Lance',
    description: 'Narrows plumes into a high-pressure supersonic lance (+1 pierce, respects tier cap).',
    singleTargetBps: 11_500,
  },
  ham1_beam_railbeam: {
    id: 'ham1_beam_railbeam',
    weaponId: 'wpn_beam',
    tier: 1,
    name: 'Overpierce Railbeam',
    description: 'Prism beams pierce +2 extra targets along the laser column.',
    singleTargetBps: 10_500,
  },
  ham1_beam_arc: {
    id: 'ham1_beam_arc',
    weaponId: 'wpn_beam',
    tier: 1,
    name: 'Arc-Chain Laser',
    description: 'Laser hits chain to nearby targets (<= 1 boss-part hop @ 12%).',
    singleTargetBps: 10_500,
  },
  ham1_beam_refraction: {
    id: 'ham1_beam_refraction',
    weaponId: 'wpn_beam',
    tier: 1,
    name: 'Refraction Prism',
    description: 'Adds two slim +/-7 deg flanking prism beams (always active, no FOCUS toggle).',
    singleTargetBps: 10_500,
  },
  ham1_seeker_macross: {
    id: 'ham1_seeker_macross',
    weaponId: 'wpn_seeker',
    tier: 1,
    name: 'Overlock Swarm',
    description: '+2 micro-seekers per volley with instant relock chain on target kill.',
    singleTargetBps: 10_500,
  },
  ham1_seeker_breach: {
    id: 'ham1_seeker_breach',
    weaponId: 'wpn_seeker',
    tier: 1,
    name: 'Hunter-Killer Breach',
    description: 'Heavy Cruise Seekers (every seeker at Lv 1–2) passively splash on impact and shred 25% enemy armor.',
    singleTargetBps: 11_500,
  },
  ham1_seeker_salvo: {
    id: 'ham1_seeker_salvo',
    weaponId: 'wpn_seeker',
    tier: 1,
    name: 'High-Agility Salvo',
    description: 'Staggered double-burst launch with +8 Ang/t extra turn authority.',
    singleTargetBps: 11_000,
  },
  ham1_flamer_hydra_sweep: {
    id: 'ham1_flamer_hydra_sweep',
    weaponId: 'wpn_flamer',
    tier: 1,
    name: 'Hydra Sweep',
    description: 'Accelerates side sweeps (+50% faster, +10 deg wider to 144 deg) and sheds trailing ember sparks.',
    singleTargetBps: 10_000,
  },
  ham1_flamer_crown_nova: {
    id: 'ham1_flamer_crown_nova',
    weaponId: 'wpn_flamer',
    tier: 1,
    name: 'Crown Nova',
    description: '+10% core flame damage and 26 px non-boss thermal splash blast on impact.',
    singleTargetBps: 11_000,
  },
  ham1_flamer_twin_core: {
    id: 'ham1_flamer_twin_core',
    weaponId: 'wpn_flamer',
    tier: 1,
    name: 'Dragon Core',
    description: 'Superheats static center flames (+18% core damage, +1 non-boss pierce, 20% armor pen).',
    singleTargetBps: 11_800,
  },
} as const;

export const HAMMERS_TIER2: Readonly<Record<Hammer2Id, HammerDef>> = {
  ham2_spread_overpressure: {
    id: 'ham2_spread_overpressure',
    weaponId: 'wpn_spread',
    tier: 2,
    name: 'Overpressure Core',
    description: '+20% impact damage and +1 non-boss pierce on inner-cone lanes.',
    singleTargetBps: 12_000,
  },
  ham2_spread_shrapnel_fuse: {
    id: 'ham2_spread_shrapnel_fuse',
    weaponId: 'wpn_spread',
    tier: 2,
    name: 'Shrapnel Fuse',
    description: 'Chevron hits burst 2 non-boss micro-splinters.',
    singleTargetBps: 10_500,
  },
  ham2_spread_wide_sweep: {
    id: 'ham2_spread_wide_sweep',
    weaponId: 'wpn_spread',
    tier: 2,
    name: 'Wide Sweep',
    description: '+2 flanking darts and 100% outer-range damage retention.',
    singleTargetBps: 11_000,
  },
  ham2_flame_napalm_linger: {
    id: 'ham2_flame_napalm_linger',
    weaponId: 'wpn_flame',
    tier: 2,
    name: 'Lingering Napalm',
    description: '+50% burn/napalm duration & radius; impacts drop compact molten slag patches.',
    singleTargetBps: 11_000,
  },
  ham2_flame_cinder_burst: {
    id: 'ham2_flame_cinder_burst',
    weaponId: 'wpn_flame',
    tier: 2,
    name: 'Cinder Burst',
    description: 'Close-range kills erupt into a radial ember ring.',
    singleTargetBps: 10_500,
  },
  ham2_flame_wildfire: {
    id: 'ham2_flame_wildfire',
    weaponId: 'wpn_flame',
    tier: 2,
    name: 'Wildfire',
    description: '+18% Shark Fire damage vs burning foes; hits arc burn to nearest foe within 44 px.',
    singleTargetBps: 11_800,
  },
  ham2_beam_overpierce: {
    id: 'ham2_beam_overpierce',
    weaponId: 'wpn_beam',
    tier: 2,
    name: 'Apex Overpierce',
    description: '+2 non-boss pierce targets and +15% width-safe core beam damage.',
    singleTargetBps: 11_500,
  },
  ham2_beam_resonance: {
    id: 'ham2_beam_resonance',
    weaponId: 'wpn_beam',
    tier: 2,
    name: 'Harmonic Resonance',
    description: 'Sustained laser hits on the same target ramp +4%/s up to +24%.',
    singleTargetBps: 12_000,
  },
  ham2_beam_prism_nova: {
    id: 'ham2_beam_prism_nova',
    weaponId: 'wpn_beam',
    tier: 2,
    name: 'Prism Nova',
    description: 'Beam kills emit 4-way non-boss micro-sparks.',
    singleTargetBps: 10_500,
  },
  ham2_seeker_swarm_echo: {
    id: 'ham2_seeker_swarm_echo',
    weaponId: 'wpn_seeker',
    tier: 2,
    name: 'Swarm Echo',
    description: 'Killed targets spawn 1 free rebound seeker missile.',
    singleTargetBps: 10_500,
  },
  ham2_seeker_proximity_fuse: {
    id: 'ham2_seeker_proximity_fuse',
    weaponId: 'wpn_seeker',
    tier: 2,
    name: 'Proximity Fuse',
    description: '+25% seeker flight speed and 18 px AoE detonation.',
    singleTargetBps: 11_500,
  },
  ham2_seeker_focus_overclock: {
    id: 'ham2_seeker_focus_overclock',
    weaponId: 'wpn_seeker',
    tier: 2,
    name: 'Volley Overclock',
    description: 'Passive +16% seeker fire cadence on every volley (no FOCUS hold).',
    singleTargetBps: 11_600,
  },
  ham2_flamer_scorch_trail: {
    id: 'ham2_flamer_scorch_trail',
    weaponId: 'wpn_flamer',
    tier: 2,
    name: 'Scorch Trail',
    description: 'Sweeping flank streams ignite non-boss foes with 24 HP/s Inferno burn (3 s).',
    singleTargetBps: 10_500,
  },
  ham2_flamer_dragon_focus: {
    id: 'ham2_flamer_dragon_focus',
    weaponId: 'wpn_flamer',
    tier: 2,
    name: 'Point-Blank Dragon Core',
    description: 'Static center flames deal +22% damage within 120 px of the nose and burn white-hot.',
    singleTargetBps: 12_200,
  },
  ham2_flamer_solar_crown: {
    id: 'ham2_flamer_solar_crown',
    weaponId: 'wpn_flamer',
    tier: 2,
    name: 'Supernova Crown',
    description: 'Every 8th volley launches oversized piercing 3-orb solar fireballs with 30% non-boss splash.',
    singleTargetBps: 11_000,
  },
} as const;

export const HAMMERS: Readonly<Record<HammerId, HammerDef>> = {
  ...HAMMERS_TIER1,
  ...HAMMERS_TIER2,
} as const;

export function getHammersForWeapon(weaponId: WeaponId, tier: 1 | 2): readonly HammerDef[] {
  const order = tier === 1 ? HAMMER1_ORDER : HAMMER2_ORDER;
  const out: HammerDef[] = [];
  for (const id of order) {
    const def = HAMMERS[id];
    if (def.weaponId === weaponId) out.push(def);
  }
  return out;
}

export function isBoonId(value: unknown): value is BoonId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(BOONS, value);
}

export function isHammerId(value: unknown): value is HammerId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(HAMMERS, value);
}

const INVERSE_COOLDOWN_BOONS: Readonly<Record<string, number>> = {
  boon_swarm_point_defense: 15,
  boon_aegis_reinforced_cell: 120,
  boon_aegis_afterburner_thrusters: 90,
};

/** Hard Heroic rarity scaling ceilings so utility/cadence Boons never break playfield geometry or pacing. */
const MAX_MEDAL_TRACTOR_FX = 19_456; // 76 px
const MAX_GRAZE_RADAR_FX = 3_072; // 12 px
const MAX_SWARM_OVERCLOCK_BPS = 15_000; // 1.50x
/** `boon_swarm_focus_overclock` adds a flat cadence bonus per rarity on top of its rank ladder (1.20x -> 1.30x). */
const SWARM_OVERCLOCK_RARITY_ADD_BPS: Readonly<Partial<Record<BoonRarity, number>>> = {
  rare: 1_000,
  heroic: 2_000,
};

/**
 * Pure integer Boon value lookup applying rank (1..maxRank) and rarity scalar (`1.0x / 1.3x / 1.6x`).
 * Inverse cooldown Boons scale downward with rarity while honoring hard survival floors
 * (e.g. Reinforced Cell lockout >= 120t).
 */
export function getBoonEffectiveValue(boonId: BoonId, rank: number, rarity: BoonRarity): number {
  const def = BOONS[boonId];
  const idx = rank <= 1 ? 0 : rank >= def.valuesByRank.length ? def.valuesByRank.length - 1 : rank - 1;
  const base = def.valuesByRank[idx] ?? def.valuesByRank[0] ?? 0;
  if (def.isDuo || rarity === 'common' || rarity === 'duo') return base;
  const multBps = BOON_RARITY_MULT_BPS[rarity];
  const floor = INVERSE_COOLDOWN_BOONS[boonId];
  if (floor !== undefined) {
    // Inverse scaling: Rare (1.3x) -> ~85% cooldown, Heroic (1.6x) -> ~75% cooldown, clamped >= floor.
    const invBps = rarity === 'heroic' ? 7_500 : 8_500;
    const scaled = ((base * invBps) - ((base * invBps) % 10_000)) / 10_000;
    return scaled < floor ? floor : scaled;
  }
  // Discrete count Boons scale gently so Napalm Barrage stays 4..6 and Micro-Missile stays 2..5.
  if (boonId === 'boon_inferno_napalm_barrage') {
    const bonus = rarity === 'heroic' ? 1 : 0;
    const v = base + bonus;
    return v > 6 ? 6 : v;
  }
  if (boonId === 'boon_swarm_micro_missile') {
    const bonus = rarity === 'heroic' ? 1 : 0;
    return base + bonus;
  }
  if (boonId === 'boon_ballistics_salvage_emp') {
    const bonus = rarity === 'heroic' ? 1 : 0;
    return base + bonus;
  }
  if (boonId === 'boon_swarm_focus_overclock') {
    // Swarm Overclock: rank ladder 1.20x -> 1.30x plus Rare / Heroic +0.10x / +0.20x (R1 1.20x / 1.30x / 1.40x, R5 1.30x / 1.40x / 1.50x), hard-capped <= 1.50x.
    const v = base + (SWARM_OVERCLOCK_RARITY_ADD_BPS[rarity] ?? 0);
    return v > MAX_SWARM_OVERCLOCK_BPS ? MAX_SWARM_OVERCLOCK_BPS : v;
  }
  const prod = base * multBps;
  const res = (prod - (prod % 10_000)) / 10_000;
  if (boonId === 'boon_aegis_medal_tractor') {
    return res > MAX_MEDAL_TRACTOR_FX ? MAX_MEDAL_TRACTOR_FX : res;
  }
  if (boonId === 'boon_volt_graze_radar') {
    return res > MAX_GRAZE_RADAR_FX ? MAX_GRAZE_RADAR_FX : res;
  }
  return res;
}

/** Returns all Duo Boon IDs eligible for a pilot owning `ownedSponsors` and `ownedBoonIds`. */
export function getEligibleDuoIds(
  ownedSponsors: ReadonlySet<SponsorId>,
  ownedBoonIds: ReadonlySet<BoonId>,
): DuoBoonId[] {
  const out: DuoBoonId[] = [];
  for (const id of DUO_BOON_ORDER) {
    if (ownedBoonIds.has(id)) continue;
    const def = BOONS[id];
    if (def.duoSponsors === null) continue;
    if (ownedSponsors.has(def.duoSponsors[0]) && ownedSponsors.has(def.duoSponsors[1])) {
      out.push(id);
    }
  }
  return out;
}

/** Bitmask over `PlayerShotSlot.hammerFlags` for all 30 Weapon Hammers + v0.4 Swarm Boon shots. */
export const HAMMER_FLAG = {
  SPREAD_FLAK: 1 << 0,
  SPREAD_BUCKSHOT: 1 << 1,
  SPREAD_RICOCHET: 1 << 2,
  SPREAD_OVERPRESSURE: 1 << 3,
  SPREAD_SHRAPNEL_FUSE: 1 << 4,
  SPREAD_WIDE_SWEEP: 1 << 5,
  FLAME_NAPALM: 1 << 6,
  FLAME_BACKDRAFT: 1 << 7,
  FLAME_JET_LANCE: 1 << 8,
  FLAME_NAPALM_LINGER: 1 << 9,
  FLAME_CINDER_BURST: 1 << 10,
  FLAME_WILDFIRE: 1 << 11,
  BEAM_RAILBEAM: 1 << 12,
  BEAM_ARC: 1 << 13,
  BEAM_REFRACTION: 1 << 14,
  BEAM_OVERPIERCE: 1 << 15,
  BEAM_RESONANCE: 1 << 16,
  BEAM_PRISM_NOVA: 1 << 17,
  SEEKER_MACROSS: 1 << 18,
  SEEKER_BREACH: 1 << 19,
  SEEKER_SALVO: 1 << 20,
  SEEKER_SWARM_ECHO: 1 << 21,
  SEEKER_PROXIMITY_FUSE: 1 << 22,
  SEEKER_FOCUS_OVERCLOCK: 1 << 23,
  FLAMER_HYDRA_SWEEP: 1 << 24,
  FLAMER_CROWN_NOVA: 1 << 25,
  FLAMER_TWIN_CORE: 1 << 26,
  FLAMER_SCORCH_TRAIL: 1 << 27,
  FLAMER_DRAGON_FOCUS: 1 << 28,
  FLAMER_SOLAR_CROWN: 1 << 29,
  SWARM_BOON_SHOT: 1 << 30,
  /** Tagged on every 6th weapon volley when Volt `boon_volt_static_arc` is active. */
  STATIC_ARC_VOLLEY: 1 << 31,
} as const;

export const HAMMER_ID_TO_FLAG: Readonly<Record<HammerId, number>> = {
  ham1_spread_flak: HAMMER_FLAG.SPREAD_FLAK,
  ham1_spread_buckshot: HAMMER_FLAG.SPREAD_BUCKSHOT,
  ham1_spread_ricochet: HAMMER_FLAG.SPREAD_RICOCHET,
  ham2_spread_overpressure: HAMMER_FLAG.SPREAD_OVERPRESSURE,
  ham2_spread_shrapnel_fuse: HAMMER_FLAG.SPREAD_SHRAPNEL_FUSE,
  ham2_spread_wide_sweep: HAMMER_FLAG.SPREAD_WIDE_SWEEP,
  ham1_flame_napalm: HAMMER_FLAG.FLAME_NAPALM,
  ham1_flame_backdraft: HAMMER_FLAG.FLAME_BACKDRAFT,
  ham1_flame_jet_lance: HAMMER_FLAG.FLAME_JET_LANCE,
  ham2_flame_napalm_linger: HAMMER_FLAG.FLAME_NAPALM_LINGER,
  ham2_flame_cinder_burst: HAMMER_FLAG.FLAME_CINDER_BURST,
  ham2_flame_wildfire: HAMMER_FLAG.FLAME_WILDFIRE,
  ham1_beam_railbeam: HAMMER_FLAG.BEAM_RAILBEAM,
  ham1_beam_arc: HAMMER_FLAG.BEAM_ARC,
  ham1_beam_refraction: HAMMER_FLAG.BEAM_REFRACTION,
  ham2_beam_overpierce: HAMMER_FLAG.BEAM_OVERPIERCE,
  ham2_beam_resonance: HAMMER_FLAG.BEAM_RESONANCE,
  ham2_beam_prism_nova: HAMMER_FLAG.BEAM_PRISM_NOVA,
  ham1_seeker_macross: HAMMER_FLAG.SEEKER_MACROSS,
  ham1_seeker_breach: HAMMER_FLAG.SEEKER_BREACH,
  ham1_seeker_salvo: HAMMER_FLAG.SEEKER_SALVO,
  ham2_seeker_swarm_echo: HAMMER_FLAG.SEEKER_SWARM_ECHO,
  ham2_seeker_proximity_fuse: HAMMER_FLAG.SEEKER_PROXIMITY_FUSE,
  ham2_seeker_focus_overclock: HAMMER_FLAG.SEEKER_FOCUS_OVERCLOCK,
  ham1_flamer_hydra_sweep: HAMMER_FLAG.FLAMER_HYDRA_SWEEP,
  ham1_flamer_crown_nova: HAMMER_FLAG.FLAMER_CROWN_NOVA,
  ham1_flamer_twin_core: HAMMER_FLAG.FLAMER_TWIN_CORE,
  ham2_flamer_scorch_trail: HAMMER_FLAG.FLAMER_SCORCH_TRAIL,
  ham2_flamer_dragon_focus: HAMMER_FLAG.FLAMER_DRAGON_FOCUS,
  ham2_flamer_solar_crown: HAMMER_FLAG.FLAMER_SOLAR_CROWN,
};

export function findActiveBoon(boons: readonly ActiveBoonEntry[], boonId: BoonId): ActiveBoonEntry | undefined {
  for (let i = 0; i < boons.length; i++) {
    const b = boons[i]!;
    if (b.boonId === boonId) return b;
  }
  return undefined;
}

export function hasActiveBoon(boons: readonly ActiveBoonEntry[], boonId: BoonId): boolean {
  return findActiveBoon(boons, boonId) !== undefined;
}

export function getActiveBoonValue(boons: readonly ActiveBoonEntry[], boonId: BoonId): number {
  const entry = findActiveBoon(boons, boonId);
  if (entry === undefined) return 0;
  return getBoonEffectiveValue(boonId, entry.rank, entry.rarity);
}

export function hasActiveHammer(
  hammers: readonly ActiveHammerEntry[],
  weaponId: WeaponId,
  hammerId: HammerId,
): boolean {
  for (let i = 0; i < hammers.length; i++) {
    const h = hammers[i]!;
    if (h.weaponId === weaponId && h.hammerId === hammerId) return true;
  }
  return false;
}

export function computeWeaponHammerFlags(hammers: readonly ActiveHammerEntry[], weaponId: WeaponId): number {
  let mask = 0;
  for (let i = 0; i < hammers.length; i++) {
    const h = hammers[i]!;
    if (h.weaponId === weaponId) {
      mask |= HAMMER_ID_TO_FLAG[h.hammerId];
    }
  }
  return mask;
}
