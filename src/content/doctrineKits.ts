// Fire Sharker v0.7 — Doctrine Kits (IMPLEMENTATION_PLAN_V0.7 §1.1, §2.4).
//
// 15 curated family presets (`kit_<weapon>_<familyKey>`, 5 planes × 3 families, Refit v2 §7) injected at tick 0
// for Drop-In & Boss Practice (0 tick-0 modals). Each kit takes its signature (primary) family to Rank III
// (1 Capstone) plus 2 ranks of its secondary family in the order primary I, primary II, secondary I, primary III,
// secondary II, and lists 6 chassis-legal System Modules in priority order (an Active first).
// `resolveKitAtPar` truncates both lists to the sector's par counts.
// Pure integer data — zero floats, zero `Math.*`, zero raw `/`.
import type { WeaponId } from './types';
import { moduleMaskBit, type SystemModuleId } from './systemModules';
import type { UpgradeFamilyIndex } from './weaponUpgrades';

export type DoctrineKitId =
  | 'kit_seeker_vector'
  | 'kit_seeker_whip'
  | 'kit_seeker_escort'
  | 'kit_beam_rail'
  | 'kit_beam_refr'
  | 'kit_beam_arc'
  | 'kit_spread_buckshot'
  | 'kit_spread_slipstream'
  | 'kit_spread_flak'
  | 'kit_flame_lance'
  | 'kit_flame_napalm'
  | 'kit_flame_backdraft'
  | 'kit_flamer_dragon'
  | 'kit_flamer_hydra'
  | 'kit_flamer_nova'
  | 'kit_chakram_sawlance'
  | 'kit_chakram_slingshot'
  | 'kit_chakram_aegis';

export interface DoctrineKitDef {
  readonly id: DoctrineKitId;
  readonly weaponId: WeaponId;
  /** Signature family taken to Rank III. */
  readonly familyIndex: UpgradeFamilyIndex;
  readonly name: string;
  readonly tagline: string;
  /** Ordered 5 Overhaul bits; every prefix is a legal mask (ranks contiguous, ≤ 1 Capstone). */
  readonly overhaulBitOrder: readonly [number, number, number, number, number];
  /** Ordered 6 distinct chassis-legal System Modules (the Active first). */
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
  'kit_seeker_vector',
  'kit_seeker_whip',
  'kit_seeker_escort',
  'kit_beam_rail',
  'kit_beam_refr',
  'kit_beam_arc',
  'kit_spread_buckshot',
  'kit_spread_slipstream',
  'kit_spread_flak',
  'kit_flame_lance',
  'kit_flame_napalm',
  'kit_flame_backdraft',
  'kit_flamer_dragon',
  'kit_flamer_hydra',
  'kit_flamer_nova',
  'kit_chakram_sawlance',
  'kit_chakram_slingshot',
  'kit_chakram_aegis',
];

export const DOCTRINE_KITS: Readonly<Record<DoctrineKitId, DoctrineKitDef>> = {
  /* ---- VX-5 Volt Wasp (no bomb bay: zero sys_warhead_*) ---- */
  kit_seeker_vector: {
    id: 'kit_seeker_vector',
    weaponId: 'wpn_seeker',
    familyIndex: 0,
    name: 'Vector Wing',
    tagline: 'Focus trailing pods into a converging pincer lattice.',
    overhaulBitOrder: [F0R1, F0R2, F1R1, F0R3, F1R2],
    moduleOrder: [
      'sys_active_echo',
      'sys_focus_strafe_rails',
      'sys_focus_knife_edge',
      'sys_hull_heavy_plating',
      'sys_tac_point_defense',
      'sys_focus_tractor',
    ],
  },
  kit_seeker_whip: {
    id: 'kit_seeker_whip',
    weaponId: 'wpn_seeker',
    familyIndex: 1,
    name: 'Whip Lash',
    tagline: 'Swing trailing pods wide and snap them on brakes.',
    overhaulBitOrder: [F1R1, F1R2, F0R1, F1R3, F0R2],
    moduleOrder: [
      'sys_active_stasis',
      'sys_focus_knife_edge',
      'sys_hull_graze_battery',
      'sys_focus_strafe_rails',
      'sys_tac_point_defense',
      'sys_hull_heavy_plating',
    ],
  },
  kit_seeker_escort: {
    id: 'kit_seeker_escort',
    weaponId: 'wpn_seeker',
    familyIndex: 2,
    name: 'Static Escort',
    tagline: 'Link wing-pods to cut ordnance and shield your wingmate.',
    overhaulBitOrder: [F2R1, F2R2, F0R1, F2R3, F0R2],
    moduleOrder: [
      'sys_active_echo',
      'sys_tac_point_defense',
      'sys_hull_reactive_armor',
      'sys_focus_tractor',
      'sys_tac_salvage_rig',
      'sys_hull_heavy_plating',
    ],
  },
  /* ---- PL-7 Prism Lancer ---- */
  kit_beam_rail: {
    id: 'kit_beam_rail',
    weaponId: 'wpn_beam',
    familyIndex: 0,
    name: 'Pin & Pierce',
    tagline: 'Fuse the lanes into one rail and pin the core.',
    overhaulBitOrder: [F0R1, F0R2, F1R1, F0R3, F1R2],
    moduleOrder: [
      'sys_active_echo',
      'sys_focus_strafe_rails',
      'sys_warhead_demolition',
      'sys_warhead_split_charges',
      'sys_focus_knife_edge',
      'sys_hull_heavy_plating',
    ],
  },
  kit_beam_refr: {
    id: 'kit_beam_refr',
    weaponId: 'wpn_beam',
    familyIndex: 1,
    name: 'Prism Sweeper',
    tagline: 'Bend the prism across the screen as you strafe.',
    overhaulBitOrder: [F1R1, F1R2, F0R1, F1R3, F0R2],
    moduleOrder: [
      'sys_active_afterburner',
      'sys_focus_strafe_rails',
      'sys_hull_reactive_armor',
      'sys_tac_gold_rush',
      'sys_focus_tractor',
      'sys_hull_heavy_plating',
    ],
  },
  kit_beam_arc: {
    id: 'kit_beam_arc',
    weaponId: 'wpn_beam',
    familyIndex: 2,
    name: 'Tesla Weaver',
    tagline: 'Arc lightning between pilots and Tesla nodes.',
    overhaulBitOrder: [F2R1, F2R2, F1R1, F2R3, F1R2],
    moduleOrder: [
      'sys_active_hijack',
      'sys_tac_point_defense',
      'sys_tac_salvage_rig',
      'sys_tac_gold_rush',
      'sys_focus_tractor',
      'sys_hull_reactive_armor',
    ],
  },
  /* ---- FS-2 Cyan Shrike ---- */
  kit_spread_buckshot: {
    id: 'kit_spread_buckshot',
    weaponId: 'wpn_spread',
    familyIndex: 0,
    name: 'Knife Fighter',
    tagline: 'Choke the fan and fight at point-blank range.',
    overhaulBitOrder: [F0R1, F0R2, F1R1, F0R3, F1R2],
    moduleOrder: [
      'sys_active_afterburner',
      'sys_hull_ram_prow',
      'sys_hull_heavy_plating',
      'sys_tac_gold_rush',
      'sys_warhead_split_charges',
      'sys_focus_tractor',
    ],
  },
  kit_spread_slipstream: {
    id: 'kit_spread_slipstream',
    weaponId: 'wpn_spread',
    familyIndex: 1,
    name: 'Slipstream Ace',
    tagline: 'Skew the fan with your strafe and bank shots off the walls.',
    overhaulBitOrder: [F1R1, F1R2, F0R1, F1R3, F0R2],
    moduleOrder: [
      'sys_active_afterburner',
      'sys_focus_strafe_rails',
      'sys_focus_knife_edge',
      'sys_hull_ram_prow',
      'sys_warhead_carpet_run',
      'sys_tac_salvage_rig',
    ],
  },
  kit_spread_flak: {
    id: 'kit_spread_flak',
    weaponId: 'wpn_spread',
    familyIndex: 2,
    name: 'Flak Wing',
    tagline: 'Airburst pellets that shred incoming ordnance.',
    overhaulBitOrder: [F2R1, F2R2, F1R1, F2R3, F1R2],
    moduleOrder: [
      'sys_active_stasis',
      'sys_tac_point_defense',
      'sys_warhead_carpet_run',
      'sys_focus_knife_edge',
      'sys_hull_reactive_armor',
      'sys_tac_salvage_rig',
    ],
  },
  /* ---- HG-9 Iron Bastion (2 native shields: no Heavy Plating) ---- */
  kit_flame_lance: {
    id: 'kit_flame_lance',
    weaponId: 'wpn_flame',
    familyIndex: 0,
    name: 'Bunker Buster',
    tagline: 'Widen the Flak Wall under Focus to shove, jam and drop bullet-slowing smoke.',
    overhaulBitOrder: [F0R1, F0R2, F1R1, F0R3, F1R2],
    moduleOrder: [
      'sys_active_echo',
      'sys_focus_strafe_rails',
      'sys_warhead_demolition',
      'sys_hull_reactive_armor',
      'sys_hull_ram_prow',
      'sys_tac_salvage_rig',
    ],
  },
  kit_flame_napalm: {
    id: 'kit_flame_napalm',
    weaponId: 'wpn_flame',
    familyIndex: 1,
    name: 'Rolling Barrage',
    tagline: 'Keep moving for faster strafed flak, trailing Drop Mines and a Rolling Barrage curtain.',
    overhaulBitOrder: [F1R1, F1R2, F0R1, F1R3, F0R2],
    moduleOrder: [
      'sys_active_stasis',
      'sys_focus_strafe_rails',
      'sys_warhead_demolition',
      'sys_warhead_carpet_run',
      'sys_hull_reactive_armor',
      'sys_focus_tractor',
    ],
  },
  kit_flame_backdraft: {
    id: 'kit_flame_backdraft',
    weaponId: 'wpn_flame',
    familyIndex: 2,
    name: 'Flak Bastion',
    tagline: 'Intercept enemy rockets at close range and send them home.',
    overhaulBitOrder: [F2R1, F2R2, F0R1, F2R3, F0R2],
    moduleOrder: [
      'sys_active_hijack',
      'sys_hull_reactive_armor',
      'sys_hull_ram_prow',
      'sys_tac_point_defense',
      'sys_warhead_carpet_run',
      'sys_focus_tractor',
    ],
  },
  /* ---- MK-I Fire Shark ---- */
  kit_flamer_dragon: {
    id: 'kit_flamer_dragon',
    weaponId: 'wpn_flamer',
    familyIndex: 0,
    name: 'Dragon Rider',
    tagline: 'Fuse the flanks into a furnace core under Focus.',
    overhaulBitOrder: [F0R1, F0R2, F1R1, F0R3, F1R2],
    moduleOrder: [
      'sys_active_stasis',
      'sys_focus_knife_edge',
      'sys_focus_strafe_rails',
      'sys_hull_graze_battery',
      'sys_hull_reactive_armor',
      'sys_tac_point_defense',
    ],
  },
  kit_flamer_hydra: {
    id: 'kit_flamer_hydra',
    weaponId: 'wpn_flamer',
    familyIndex: 1,
    name: 'Hydra Weaver',
    tagline: 'Weave to sweep the flanks across the screen.',
    overhaulBitOrder: [F1R1, F1R2, F0R1, F1R3, F0R2],
    moduleOrder: [
      'sys_active_afterburner',
      'sys_hull_ram_prow',
      'sys_hull_heavy_plating',
      'sys_focus_knife_edge',
      'sys_warhead_split_charges',
      'sys_focus_tractor',
    ],
  },
  kit_flamer_nova: {
    id: 'kit_flamer_nova',
    weaponId: 'wpn_flamer',
    familyIndex: 2,
    name: 'Firebomber',
    tagline: 'Bomb to set your flames white-hot.',
    overhaulBitOrder: [F2R1, F2R2, F1R1, F2R3, F1R2],
    moduleOrder: [
      'sys_active_afterburner',
      'sys_warhead_carpet_run',
      'sys_warhead_split_charges',
      'sys_warhead_demolition',
      'sys_tac_salvage_rig',
      'sys_tac_gold_rush',
    ],
  },
  /* ---- KX-6 Cobalt Glaive ---- */
  kit_chakram_sawlance: {
    id: 'kit_chakram_sawlance',
    weaponId: 'wpn_chakram',
    familyIndex: 0,
    name: 'Saw Lance',
    tagline: 'Hold Focus to saw targets and strip stage armor.',
    overhaulBitOrder: [F0R1, F0R2, F1R1, F0R3, F1R2],
    moduleOrder: [
      'sys_active_echo',
      'sys_focus_strafe_rails',
      'sys_focus_knife_edge',
      'sys_warhead_demolition',
      'sys_hull_heavy_plating',
      'sys_focus_tractor',
    ],
  },
  kit_chakram_slingshot: {
    id: 'kit_chakram_slingshot',
    weaponId: 'wpn_chakram',
    familyIndex: 1,
    name: 'Boomerang Ace',
    tagline: 'Curve throws, chain catches and bank off side walls.',
    overhaulBitOrder: [F1R1, F1R2, F0R1, F1R3, F0R2],
    moduleOrder: [
      'sys_active_afterburner',
      'sys_focus_strafe_rails',
      'sys_hull_vector_thrusters',
      'sys_focus_knife_edge',
      'sys_warhead_split_charges',
      'sys_tac_gold_rush',
    ],
  },
  kit_chakram_aegis: {
    id: 'kit_chakram_aegis',
    weaponId: 'wpn_chakram',
    familyIndex: 2,
    name: 'Relay Guard',
    tagline: 'Parry ordnance, drop wake vortices and relay blades.',
    overhaulBitOrder: [F2R1, F2R2, F1R1, F2R3, F1R2],
    moduleOrder: [
      'sys_active_stasis',
      'sys_tac_point_defense',
      'sys_hull_reactive_armor',
      'sys_warhead_carpet_run',
      'sys_focus_tractor',
      'sys_hull_heavy_plating',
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

/** Resolve a kit at par: first `parOverhaulCount` (0..5) Overhauls and first `parModuleCount` (0..6) Modules. */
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
