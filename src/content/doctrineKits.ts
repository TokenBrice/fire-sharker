// Fire Sharker v0.7 — Doctrine Kits (IMPLEMENTATION_PLAN_V0.7 §1.1, §2.4).
//
// 15 curated family presets (`kit_<weapon>_<family>`, 5 planes × 3 families) injected at tick 0 for
// Drop-In & Boss Practice (0 tick-0 modals). Each kit takes its signature family to Rank III (1 Capstone)
// plus 2 ranks in complementary families (5 legal picks in a legal order), and lists 8 chassis-legal
// System Modules in priority order. `resolveKitAtPar` truncates both lists to the sector's par counts.
// Pure integer data — zero floats, zero `Math.*`, zero raw `/`.
import type { WeaponId } from './types';
import { moduleMaskBit, type SystemModuleId } from './systemModules';
import type { UpgradeFamilyIndex } from './weaponUpgrades';

export type DoctrineKitId =
  | 'kit_seeker_macross'
  | 'kit_seeker_breach'
  | 'kit_seeker_salvo'
  | 'kit_beam_rail'
  | 'kit_beam_arc'
  | 'kit_beam_refr'
  | 'kit_spread_flak'
  | 'kit_spread_buckshot'
  | 'kit_spread_ricochet'
  | 'kit_flamer_hydra'
  | 'kit_flamer_nova'
  | 'kit_flamer_dragon'
  | 'kit_flame_napalm'
  | 'kit_flame_backdraft'
  | 'kit_flame_lance';

export interface DoctrineKitDef {
  readonly id: DoctrineKitId;
  readonly weaponId: WeaponId;
  /** Signature family taken to Rank III. */
  readonly familyIndex: UpgradeFamilyIndex;
  readonly name: string;
  readonly tagline: string;
  /** Ordered 5 Overhaul bits; every prefix is a legal mask (ranks contiguous, ≤ 1 Capstone). */
  readonly overhaulBitOrder: readonly [number, number, number, number, number];
  /** Ordered 8 distinct chassis-legal System Modules. */
  readonly moduleOrder: readonly SystemModuleId[];
}

/* Bit shorthands: family F rank R → bit F*3 + R-1. */
const F0R1 = 0;
const F0R2 = 1;
const F0R3 = 2;
const F1R1 = 3;
const F1R2 = 4;
const F1R3 = 5;
const F2R1 = 6;
const F2R2 = 7;
const F2R3 = 8;

export const DOCTRINE_KIT_ORDER: readonly DoctrineKitId[] = [
  'kit_seeker_macross',
  'kit_seeker_breach',
  'kit_seeker_salvo',
  'kit_beam_rail',
  'kit_beam_arc',
  'kit_beam_refr',
  'kit_spread_flak',
  'kit_spread_buckshot',
  'kit_spread_ricochet',
  'kit_flamer_hydra',
  'kit_flamer_nova',
  'kit_flamer_dragon',
  'kit_flame_napalm',
  'kit_flame_backdraft',
  'kit_flame_lance',
];

export const DOCTRINE_KITS: Readonly<Record<DoctrineKitId, DoctrineKitDef>> = {
  /* ---- VX-5 Volt Wasp (no bomb bay: zero sys_ord_*) ---- */
  kit_seeker_macross: {
    id: 'kit_seeker_macross',
    weaponId: 'wpn_seeker',
    familyIndex: 0,
    name: 'Missile Circus',
    tagline: 'Saturate the sky with splitting micro-missiles.',
    overhaulBitOrder: [F0R1, F0R2, F2R1, F0R3, F2R2],
    moduleOrder: [
      'sys_cap_graze_radar',
      'sys_thruster_overdrive',
      'sys_cap_graze_siphon',
      'sys_aegis_quick_mint',
      'sys_util_medal_tractor',
      'sys_cap_kill_surge',
      'sys_aegis_fast_lockout',
      'sys_aegis_cell',
    ],
  },
  kit_seeker_breach: {
    id: 'kit_seeker_breach',
    weaponId: 'wpn_seeker',
    familyIndex: 1,
    name: 'Bunker Buster',
    tagline: 'Armor-shredding warheads and strike beacons.',
    overhaulBitOrder: [F1R1, F1R2, F0R1, F1R3, F2R1],
    moduleOrder: [
      'sys_cap_graze_radar',
      'sys_aegis_fast_lockout',
      'sys_util_ace_telemetry',
      'sys_thruster_overdrive',
      'sys_aegis_quick_mint',
      'sys_cap_kill_surge',
      'sys_util_point_defense',
      'sys_aegis_cell',
    ],
  },
  kit_seeker_salvo: {
    id: 'kit_seeker_salvo',
    weaponId: 'wpn_seeker',
    familyIndex: 2,
    name: 'Hornet Escort',
    tagline: 'Rapid ripple salvos under an orbiting drone ring.',
    overhaulBitOrder: [F2R1, F2R2, F0R1, F2R3, F0R2],
    moduleOrder: [
      'sys_thruster_overdrive',
      'sys_cap_graze_radar',
      'sys_thruster_afterburner',
      'sys_cap_graze_siphon',
      'sys_aegis_quick_mint',
      'sys_util_medal_tractor',
      'sys_cap_emergency_bulwark',
      'sys_aegis_cell',
    ],
  },
  /* ---- PL-7 Prism Lancer ---- */
  kit_beam_rail: {
    id: 'kit_beam_rail',
    weaponId: 'wpn_beam',
    familyIndex: 0,
    name: 'Railgunner',
    tagline: 'Lock on, ramp up, and fire the rail cannon.',
    overhaulBitOrder: [F0R1, F0R2, F2R1, F0R3, F2R2],
    moduleOrder: [
      'sys_cap_graze_siphon',
      'sys_aegis_quick_mint',
      'sys_aegis_cell',
      'sys_cap_graze_radar',
      'sys_ord_bay_expansion',
      'sys_aegis_fast_lockout',
      'sys_util_ace_telemetry',
      'sys_thruster_stabilizers',
    ],
  },
  kit_beam_arc: {
    id: 'kit_beam_arc',
    weaponId: 'wpn_beam',
    familyIndex: 1,
    name: 'Storm Caller',
    tagline: 'Chain lightning and Tesla pylons.',
    overhaulBitOrder: [F1R1, F1R2, F0R1, F1R3, F2R1],
    moduleOrder: [
      'sys_cap_kill_surge',
      'sys_aegis_quick_mint',
      'sys_cap_graze_radar',
      'sys_aegis_cell',
      'sys_ord_shrapnel_burst',
      'sys_util_medal_tractor',
      'sys_aegis_fast_lockout',
      'sys_thruster_overdrive',
    ],
  },
  kit_beam_refr: {
    id: 'kit_beam_refr',
    weaponId: 'wpn_beam',
    familyIndex: 2,
    name: 'Kaleidoscope',
    tagline: 'Fan the beam into a wall of splitting prisms.',
    overhaulBitOrder: [F2R1, F2R2, F1R1, F2R3, F1R2],
    moduleOrder: [
      'sys_cap_graze_siphon',
      'sys_cap_graze_radar',
      'sys_aegis_cell',
      'sys_aegis_quick_mint',
      'sys_ord_score_emp',
      'sys_util_medal_tractor',
      'sys_thruster_overdrive',
      'sys_aegis_fast_lockout',
    ],
  },
  /* ---- FS-2 Cyan Shrike ---- */
  kit_spread_flak: {
    id: 'kit_spread_flak',
    weaponId: 'wpn_spread',
    familyIndex: 0,
    name: 'Flak Curtain',
    tagline: 'Airburst flak clears whole formations.',
    overhaulBitOrder: [F0R1, F0R2, F2R1, F0R3, F2R2],
    moduleOrder: [
      'sys_thruster_overdrive',
      'sys_cap_kill_surge',
      'sys_aegis_cell',
      'sys_util_medal_tractor',
      'sys_aegis_quick_mint',
      'sys_ord_shrapnel_burst',
      'sys_cap_graze_radar',
      'sys_aegis_fast_lockout',
    ],
  },
  kit_spread_buckshot: {
    id: 'kit_spread_buckshot',
    weaponId: 'wpn_spread',
    familyIndex: 1,
    name: 'Breacher',
    tagline: 'Fly in close and unload the breach cannon.',
    overhaulBitOrder: [F1R1, F1R2, F0R1, F1R3, F2R1],
    moduleOrder: [
      'sys_aegis_shield_ram',
      'sys_thruster_afterburner',
      'sys_aegis_cell',
      'sys_cap_kill_surge',
      'sys_aegis_fast_lockout',
      'sys_thruster_overdrive',
      'sys_aegis_quick_mint',
      'sys_ord_bay_expansion',
    ],
  },
  kit_spread_ricochet: {
    id: 'kit_spread_ricochet',
    weaponId: 'wpn_spread',
    familyIndex: 2,
    name: 'Blade Dancer',
    tagline: 'Wall-banked fans and orbiting blades.',
    overhaulBitOrder: [F2R1, F2R2, F1R1, F2R3, F1R2],
    moduleOrder: [
      'sys_thruster_overdrive',
      'sys_cap_graze_radar',
      'sys_aegis_cell',
      'sys_cap_graze_siphon',
      'sys_thruster_stabilizers',
      'sys_aegis_quick_mint',
      'sys_util_medal_tractor',
      'sys_ord_score_emp',
    ],
  },
  /* ---- MK-I Fire Shark ---- */
  kit_flamer_hydra: {
    id: 'kit_flamer_hydra',
    weaponId: 'wpn_flamer',
    familyIndex: 0,
    name: 'Hydra Wing',
    tagline: 'Sweeping flank tendrils and fire-ring whirls.',
    overhaulBitOrder: [F0R1, F0R2, F1R1, F0R3, F1R2],
    moduleOrder: [
      'sys_ord_bay_expansion',
      'sys_ord_napalm_barrage',
      'sys_aegis_cell',
      'sys_cap_kill_surge',
      'sys_thruster_overdrive',
      'sys_aegis_quick_mint',
      'sys_util_medal_tractor',
      'sys_aegis_fast_lockout',
    ],
  },
  kit_flamer_nova: {
    id: 'kit_flamer_nova',
    weaponId: 'wpn_flamer',
    familyIndex: 1,
    name: 'Solar Crown',
    tagline: 'Supernova orbs and solar flare anchors.',
    overhaulBitOrder: [F1R1, F1R2, F2R1, F1R3, F0R1],
    moduleOrder: [
      'sys_ord_bay_expansion',
      'sys_ord_shrapnel_burst',
      'sys_aegis_cell',
      'sys_aegis_quick_mint',
      'sys_cap_kill_surge',
      'sys_ord_score_emp',
      'sys_thruster_stabilizers',
      'sys_util_point_defense',
    ],
  },
  kit_flamer_dragon: {
    id: 'kit_flamer_dragon',
    weaponId: 'wpn_flamer',
    familyIndex: 2,
    name: 'Dragon Rider',
    tagline: 'A fused white-hot core and the Dragon Breath furnace.',
    overhaulBitOrder: [F2R1, F2R2, F0R1, F2R3, F0R2],
    moduleOrder: [
      'sys_ord_bay_expansion',
      'sys_aegis_cell',
      'sys_ord_napalm_barrage',
      'sys_aegis_fast_lockout',
      'sys_cap_kill_surge',
      'sys_aegis_quick_mint',
      'sys_thruster_overdrive',
      'sys_util_ace_telemetry',
    ],
  },
  /* ---- HG-9 Torch Bulwark (dual aegis: zero sys_aegis_cell) ---- */
  kit_flame_napalm: {
    id: 'kit_flame_napalm',
    weaponId: 'wpn_flame',
    familyIndex: 0,
    name: 'Scorched Earth',
    tagline: 'Napalm carpets and wildfire anchors.',
    overhaulBitOrder: [F0R1, F0R2, F1R1, F0R3, F1R2],
    moduleOrder: [
      'sys_ord_napalm_barrage',
      'sys_thruster_overdrive',
      'sys_aegis_quick_mint',
      'sys_ord_bay_expansion',
      'sys_cap_kill_surge',
      'sys_aegis_fast_lockout',
      'sys_util_medal_tractor',
      'sys_thruster_stabilizers',
    ],
  },
  kit_flame_backdraft: {
    id: 'kit_flame_backdraft',
    weaponId: 'wpn_flame',
    familyIndex: 1,
    name: 'Iron Aegis',
    tagline: 'Burn enemy ordnance out of the sky.',
    overhaulBitOrder: [F1R1, F1R2, F0R1, F1R3, F2R1],
    moduleOrder: [
      'sys_aegis_shield_ram',
      'sys_aegis_fast_lockout',
      'sys_thruster_overdrive',
      'sys_aegis_quick_mint',
      'sys_util_point_defense',
      'sys_ord_bay_expansion',
      'sys_cap_emergency_bulwark',
      'sys_thruster_stabilizers',
    ],
  },
  kit_flame_lance: {
    id: 'kit_flame_lance',
    weaponId: 'wpn_flame',
    familyIndex: 2,
    name: 'Sunspear',
    tagline: 'A focused jet lance that spears the whole screen.',
    overhaulBitOrder: [F2R1, F2R2, F0R1, F2R3, F0R2],
    moduleOrder: [
      'sys_thruster_overdrive',
      'sys_aegis_quick_mint',
      'sys_cap_kill_surge',
      'sys_ord_bay_expansion',
      'sys_aegis_fast_lockout',
      'sys_ord_shrapnel_burst',
      'sys_thruster_stabilizers',
      'sys_util_ace_telemetry',
    ],
  },
};

/** Capstone (Rank III) bits of families 0 / 1 / 2. */
export const DOCTRINE_CAPSTONE_BITS: readonly number[] = [F0R3, F1R3, F2R3];

export function getDoctrineKit(kitId: DoctrineKitId): DoctrineKitDef {
  return DOCTRINE_KITS[kitId];
}

export interface ResolvedDoctrineBuild {
  readonly kitId: DoctrineKitId;
  readonly weaponId: WeaponId;
  /** `u16` Overhaul mask from the first `parOverhaulCount` bits. */
  readonly upgradeMask: number;
  /** First `parModuleCount` modules in kit order. */
  readonly modules: readonly SystemModuleId[];
  readonly moduleMask: number;
}

/** Resolve a kit at par: first `parOverhaulCount` (0..5) Overhauls and first `parModuleCount` (0..8) Modules. */
export function resolveKitAtPar(kitId: DoctrineKitId, parOverhaulCount: number, parModuleCount: number): ResolvedDoctrineBuild {
  const kit = DOCTRINE_KITS[kitId];
  const nO = parOverhaulCount < 0 ? 0 : parOverhaulCount > 5 ? 5 : parOverhaulCount;
  const nM = parModuleCount < 0 ? 0 : parModuleCount > kit.moduleOrder.length ? kit.moduleOrder.length : parModuleCount;
  let upgradeMask = 0;
  for (let i = 0; i < nO; i++) upgradeMask |= 1 << (kit.overhaulBitOrder[i] as number);
  const modules = kit.moduleOrder.slice(0, nM);
  let moduleMask = 0;
  for (const m of modules) moduleMask |= moduleMaskBit(m);
  return { kitId, weaponId: kit.weaponId, upgradeMask, modules, moduleMask: moduleMask >>> 0 };
}
