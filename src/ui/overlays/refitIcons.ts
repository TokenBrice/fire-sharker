// Fire Sharker — Static Vite-bundled pixel-art icon maps for Refit Bay (54 Overhauls + 23 Modules)
// and Debrief Award Stamps (4 commendation seals), built deterministically via
// tools/uiart/build_overhaul_icons.mjs and tools/uiart/build_module_icons.mjs.
import type { DebriefSummarySnapshot } from '@app/hudStore';
import type { SystemModuleId } from '@content/systemModules';
import type { TrophyBoonId } from '@content/trophyBoons';
import type { WeaponUpgradeId } from '@content/weaponUpgrades';
import { stageWord } from '../format';

/** All 54 28x28 Weapon Overhaul icons (6 planes x 3 families x 3 ranks). */
export const REFIT_OVERHAUL_ICONS: Readonly<Record<WeaponUpgradeId, string>> = {
  // Cyan Shrike (wpn_spread). Refit v2: Slipstream reuses the Ricochet art (Wall-Bank bounce); Buckshot / Flak keep theirs.
  wu_spread_flak_1: new URL('../../../assets/ui/refit/overhaul_wu_spread_flak_1.png', import.meta.url).href,
  wu_spread_flak_2: new URL('../../../assets/ui/refit/overhaul_wu_spread_flak_2.png', import.meta.url).href,
  wu_spread_flak_3: new URL('../../../assets/ui/refit/overhaul_wu_spread_flak_3.png', import.meta.url).href,
  wu_spread_buckshot_1: new URL('../../../assets/ui/refit/overhaul_wu_spread_buckshot_1.png', import.meta.url).href,
  wu_spread_buckshot_2: new URL('../../../assets/ui/refit/overhaul_wu_spread_buckshot_2.png', import.meta.url).href,
  wu_spread_buckshot_3: new URL('../../../assets/ui/refit/overhaul_wu_spread_buckshot_3.png', import.meta.url).href,
  wu_spread_slipstream_1: new URL('../../../assets/ui/refit/overhaul_wu_spread_ricochet_1.png', import.meta.url).href,
  wu_spread_slipstream_2: new URL('../../../assets/ui/refit/overhaul_wu_spread_ricochet_2.png', import.meta.url).href,
  wu_spread_slipstream_3: new URL('../../../assets/ui/refit/overhaul_wu_spread_ricochet_3.png', import.meta.url).href,
  // Torch Bulwark (wpn_flame)
  wu_flame_napalm_1: new URL('../../../assets/ui/refit/overhaul_wu_flame_napalm_1.png', import.meta.url).href,
  wu_flame_napalm_2: new URL('../../../assets/ui/refit/overhaul_wu_flame_napalm_2.png', import.meta.url).href,
  wu_flame_napalm_3: new URL('../../../assets/ui/refit/overhaul_wu_flame_napalm_3.png', import.meta.url).href,
  wu_flame_backdraft_1: new URL('../../../assets/ui/refit/overhaul_wu_flame_backdraft_1.png', import.meta.url).href,
  wu_flame_backdraft_2: new URL('../../../assets/ui/refit/overhaul_wu_flame_backdraft_2.png', import.meta.url).href,
  wu_flame_backdraft_3: new URL('../../../assets/ui/refit/overhaul_wu_flame_backdraft_3.png', import.meta.url).href,
  wu_flame_lance_1: new URL('../../../assets/ui/refit/overhaul_wu_flame_lance_1.png', import.meta.url).href,
  wu_flame_lance_2: new URL('../../../assets/ui/refit/overhaul_wu_flame_lance_2.png', import.meta.url).href,
  wu_flame_lance_3: new URL('../../../assets/ui/refit/overhaul_wu_flame_lance_3.png', import.meta.url).href,
  // Prism Lancer (wpn_beam)
  wu_beam_rail_1: new URL('../../../assets/ui/refit/overhaul_wu_beam_rail_1.png', import.meta.url).href,
  wu_beam_rail_2: new URL('../../../assets/ui/refit/overhaul_wu_beam_rail_2.png', import.meta.url).href,
  wu_beam_rail_3: new URL('../../../assets/ui/refit/overhaul_wu_beam_rail_3.png', import.meta.url).href,
  wu_beam_arc_1: new URL('../../../assets/ui/refit/overhaul_wu_beam_arc_1.png', import.meta.url).href,
  wu_beam_arc_2: new URL('../../../assets/ui/refit/overhaul_wu_beam_arc_2.png', import.meta.url).href,
  wu_beam_arc_3: new URL('../../../assets/ui/refit/overhaul_wu_beam_arc_3.png', import.meta.url).href,
  wu_beam_refr_1: new URL('../../../assets/ui/refit/overhaul_wu_beam_refr_1.png', import.meta.url).href,
  wu_beam_refr_2: new URL('../../../assets/ui/refit/overhaul_wu_beam_refr_2.png', import.meta.url).href,
  wu_beam_refr_3: new URL('../../../assets/ui/refit/overhaul_wu_beam_refr_3.png', import.meta.url).href,
  // Volt Wasp (wpn_seeker)
  // WAVE3A_WIRE: assets/ui/refit/overhaul_wu_seeker_{vector,whip,escort}_{1,2,3}.png
  wu_seeker_vector_1: new URL('../../../assets/ui/refit/overhaul_wu_seeker_breach_1.png', import.meta.url).href,
  wu_seeker_vector_2: new URL('../../../assets/ui/refit/overhaul_wu_seeker_breach_2.png', import.meta.url).href,
  wu_seeker_vector_3: new URL('../../../assets/ui/refit/overhaul_wu_seeker_breach_3.png', import.meta.url).href,
  wu_seeker_whip_1: new URL('../../../assets/ui/refit/overhaul_wu_seeker_macross_1.png', import.meta.url).href,
  wu_seeker_whip_2: new URL('../../../assets/ui/refit/overhaul_wu_seeker_macross_2.png', import.meta.url).href,
  wu_seeker_whip_3: new URL('../../../assets/ui/refit/overhaul_wu_seeker_macross_3.png', import.meta.url).href,
  wu_seeker_escort_1: new URL('../../../assets/ui/refit/overhaul_wu_seeker_salvo_1.png', import.meta.url).href,
  wu_seeker_escort_2: new URL('../../../assets/ui/refit/overhaul_wu_seeker_salvo_2.png', import.meta.url).href,
  wu_seeker_escort_3: new URL('../../../assets/ui/refit/overhaul_wu_seeker_salvo_3.png', import.meta.url).href,
  // MK-I Fire Shark (wpn_flamer)
  wu_flamer_hydra_1: new URL('../../../assets/ui/refit/overhaul_wu_flamer_hydra_1.png', import.meta.url).href,
  wu_flamer_hydra_2: new URL('../../../assets/ui/refit/overhaul_wu_flamer_hydra_2.png', import.meta.url).href,
  wu_flamer_hydra_3: new URL('../../../assets/ui/refit/overhaul_wu_flamer_hydra_3.png', import.meta.url).href,
  wu_flamer_nova_1: new URL('../../../assets/ui/refit/overhaul_wu_flamer_nova_1.png', import.meta.url).href,
  wu_flamer_nova_2: new URL('../../../assets/ui/refit/overhaul_wu_flamer_nova_2.png', import.meta.url).href,
  wu_flamer_nova_3: new URL('../../../assets/ui/refit/overhaul_wu_flamer_nova_3.png', import.meta.url).href,
  wu_flamer_dragon_1: new URL('../../../assets/ui/refit/overhaul_wu_flamer_dragon_1.png', import.meta.url).href,
  wu_flamer_dragon_2: new URL('../../../assets/ui/refit/overhaul_wu_flamer_dragon_2.png', import.meta.url).href,
  wu_flamer_dragon_3: new URL('../../../assets/ui/refit/overhaul_wu_flamer_dragon_3.png', import.meta.url).href,
  // Cobalt Glaive (wpn_chakram)
  // WAVE3A_WIRE: assets/ui/refit/overhaul_wu_chakram_{sawlance,slingshot,aegis}_{1,2,3}.png
  wu_chakram_sawlance_1: new URL('../../../assets/ui/refit/overhaul_wu_spread_buckshot_1.png', import.meta.url).href,
  wu_chakram_sawlance_2: new URL('../../../assets/ui/refit/overhaul_wu_spread_buckshot_2.png', import.meta.url).href,
  wu_chakram_sawlance_3: new URL('../../../assets/ui/refit/overhaul_wu_spread_buckshot_3.png', import.meta.url).href,
  wu_chakram_slingshot_1: new URL('../../../assets/ui/refit/overhaul_wu_spread_ricochet_1.png', import.meta.url).href,
  wu_chakram_slingshot_2: new URL('../../../assets/ui/refit/overhaul_wu_spread_ricochet_2.png', import.meta.url).href,
  wu_chakram_slingshot_3: new URL('../../../assets/ui/refit/overhaul_wu_spread_ricochet_3.png', import.meta.url).href,
  wu_chakram_aegis_1: new URL('../../../assets/ui/refit/overhaul_wu_spread_flak_1.png', import.meta.url).href,
  wu_chakram_aegis_2: new URL('../../../assets/ui/refit/overhaul_wu_spread_flak_2.png', import.meta.url).href,
  wu_chakram_aegis_3: new URL('../../../assets/ui/refit/overhaul_wu_spread_flak_3.png', import.meta.url).href,
};

/**
 * The first 18 Modules reuse v0.7 icons. Later Modules use their own ids for both sizes.
 * Keep the URL tables below as static literals for Vite.
 */
export const REFIT_MODULE_ICON_LEGACY_ID: Readonly<Record<SystemModuleId, string>> = {
  sys_active_afterburner: 'sys_thruster_afterburner',
  sys_active_echo: 'sys_ord_score_emp',
  sys_active_stasis: 'sys_aegis_quick_mint',
  sys_active_hijack: 'sys_cap_kill_surge',
  sys_focus_strafe_rails: 'sys_thruster_stabilizers',
  sys_focus_knife_edge: 'sys_cap_graze_radar',
  sys_focus_tractor: 'sys_util_medal_tractor',
  sys_hull_heavy_plating: 'sys_aegis_cell',
  sys_hull_reactive_armor: 'sys_aegis_fast_lockout',
  sys_hull_ram_prow: 'sys_aegis_shield_ram',
  sys_hull_graze_battery: 'sys_cap_graze_siphon',
  sys_warhead_carpet_run: 'sys_ord_napalm_barrage',
  sys_warhead_split_charges: 'sys_ord_bay_expansion',
  sys_warhead_demolition: 'sys_ord_shrapnel_burst',
  sys_tac_point_defense: 'sys_util_point_defense',
  sys_tac_salvage_rig: 'sys_cap_emergency_bulwark',
  sys_tac_gold_rush: 'sys_util_ace_telemetry',
  sys_hull_vector_thrusters: 'sys_thruster_overdrive',
  sys_tac_sabot_core: 'sys_tac_sabot_core',
  sys_focus_dive_planes: 'sys_focus_dive_planes',
  sys_focus_flywheel: 'sys_focus_flywheel',
  sys_hull_breakaway: 'sys_hull_breakaway',
  sys_warhead_reserve_pump: 'sys_warhead_reserve_pump',
};

/** 23 System Module icons (28x28, 5 riveted category bezels). */
export const REFIT_MODULE_ICONS: Readonly<Record<SystemModuleId, string>> = {
  sys_active_afterburner: new URL('../../../assets/ui/refit/mod_sys_thruster_afterburner.png', import.meta.url).href,
  sys_active_echo: new URL('../../../assets/ui/refit/mod_sys_ord_score_emp.png', import.meta.url).href,
  sys_active_stasis: new URL('../../../assets/ui/refit/mod_sys_aegis_quick_mint.png', import.meta.url).href,
  sys_active_hijack: new URL('../../../assets/ui/refit/mod_sys_cap_kill_surge.png', import.meta.url).href,
  sys_focus_strafe_rails: new URL('../../../assets/ui/refit/mod_sys_thruster_stabilizers.png', import.meta.url).href,
  sys_focus_knife_edge: new URL('../../../assets/ui/refit/mod_sys_cap_graze_radar.png', import.meta.url).href,
  sys_focus_tractor: new URL('../../../assets/ui/refit/mod_sys_util_medal_tractor.png', import.meta.url).href,
  sys_hull_heavy_plating: new URL('../../../assets/ui/refit/mod_sys_aegis_cell.png', import.meta.url).href,
  sys_hull_reactive_armor: new URL('../../../assets/ui/refit/mod_sys_aegis_fast_lockout.png', import.meta.url).href,
  sys_hull_ram_prow: new URL('../../../assets/ui/refit/mod_sys_aegis_shield_ram.png', import.meta.url).href,
  sys_hull_graze_battery: new URL('../../../assets/ui/refit/mod_sys_cap_graze_siphon.png', import.meta.url).href,
  sys_warhead_carpet_run: new URL('../../../assets/ui/refit/mod_sys_ord_napalm_barrage.png', import.meta.url).href,
  sys_warhead_split_charges: new URL('../../../assets/ui/refit/mod_sys_ord_bay_expansion.png', import.meta.url).href,
  sys_warhead_demolition: new URL('../../../assets/ui/refit/mod_sys_ord_shrapnel_burst.png', import.meta.url).href,
  sys_tac_point_defense: new URL('../../../assets/ui/refit/mod_sys_util_point_defense.png', import.meta.url).href,
  sys_tac_salvage_rig: new URL('../../../assets/ui/refit/mod_sys_cap_emergency_bulwark.png', import.meta.url).href,
  sys_tac_gold_rush: new URL('../../../assets/ui/refit/mod_sys_util_ace_telemetry.png', import.meta.url).href,
  sys_hull_vector_thrusters: new URL('../../../assets/ui/refit/mod_sys_thruster_overdrive.png', import.meta.url).href,
  sys_tac_sabot_core: new URL('../../../assets/ui/refit/mod_sys_tac_sabot_core.png', import.meta.url).href,
  sys_focus_dive_planes: new URL('../../../assets/ui/refit/mod_sys_focus_dive_planes.png', import.meta.url).href,
  sys_focus_flywheel: new URL('../../../assets/ui/refit/mod_sys_focus_flywheel.png', import.meta.url).href,
  sys_hull_breakaway: new URL('../../../assets/ui/refit/mod_sys_hull_breakaway.png', import.meta.url).href,
  sys_warhead_reserve_pump: new URL('../../../assets/ui/refit/mod_sys_warhead_reserve_pump.png', import.meta.url).href,
};

/** 23 System Module mini icons (16x16) for the SWAP drawer (exact 2x/3x/4x integer scale at 720p/1080p/1440p). */
export const REFIT_MODULE_MINI_ICONS: Readonly<Record<SystemModuleId, string>> = {
  sys_active_afterburner: new URL('../../../assets/ui/refit/mod_mini_sys_thruster_afterburner.png', import.meta.url).href,
  sys_active_echo: new URL('../../../assets/ui/refit/mod_mini_sys_ord_score_emp.png', import.meta.url).href,
  sys_active_stasis: new URL('../../../assets/ui/refit/mod_mini_sys_aegis_quick_mint.png', import.meta.url).href,
  sys_active_hijack: new URL('../../../assets/ui/refit/mod_mini_sys_cap_kill_surge.png', import.meta.url).href,
  sys_focus_strafe_rails: new URL('../../../assets/ui/refit/mod_mini_sys_thruster_stabilizers.png', import.meta.url).href,
  sys_focus_knife_edge: new URL('../../../assets/ui/refit/mod_mini_sys_cap_graze_radar.png', import.meta.url).href,
  sys_focus_tractor: new URL('../../../assets/ui/refit/mod_mini_sys_util_medal_tractor.png', import.meta.url).href,
  sys_hull_heavy_plating: new URL('../../../assets/ui/refit/mod_mini_sys_aegis_cell.png', import.meta.url).href,
  sys_hull_reactive_armor: new URL('../../../assets/ui/refit/mod_mini_sys_aegis_fast_lockout.png', import.meta.url).href,
  sys_hull_ram_prow: new URL('../../../assets/ui/refit/mod_mini_sys_aegis_shield_ram.png', import.meta.url).href,
  sys_hull_graze_battery: new URL('../../../assets/ui/refit/mod_mini_sys_cap_graze_siphon.png', import.meta.url).href,
  sys_warhead_carpet_run: new URL('../../../assets/ui/refit/mod_mini_sys_ord_napalm_barrage.png', import.meta.url).href,
  sys_warhead_split_charges: new URL('../../../assets/ui/refit/mod_mini_sys_ord_bay_expansion.png', import.meta.url).href,
  sys_warhead_demolition: new URL('../../../assets/ui/refit/mod_mini_sys_ord_shrapnel_burst.png', import.meta.url).href,
  sys_tac_point_defense: new URL('../../../assets/ui/refit/mod_mini_sys_util_point_defense.png', import.meta.url).href,
  sys_tac_salvage_rig: new URL('../../../assets/ui/refit/mod_mini_sys_cap_emergency_bulwark.png', import.meta.url).href,
  sys_tac_gold_rush: new URL('../../../assets/ui/refit/mod_mini_sys_util_ace_telemetry.png', import.meta.url).href,
  sys_hull_vector_thrusters: new URL('../../../assets/ui/refit/mod_mini_sys_thruster_overdrive.png', import.meta.url).href,
  sys_tac_sabot_core: new URL('../../../assets/ui/refit/mod_mini_sys_tac_sabot_core.png', import.meta.url).href,
  sys_focus_dive_planes: new URL('../../../assets/ui/refit/mod_mini_sys_focus_dive_planes.png', import.meta.url).href,
  sys_focus_flywheel: new URL('../../../assets/ui/refit/mod_mini_sys_focus_flywheel.png', import.meta.url).href,
  sys_hull_breakaway: new URL('../../../assets/ui/refit/mod_mini_sys_hull_breakaway.png', import.meta.url).href,
  sys_warhead_reserve_pump: new URL('../../../assets/ui/refit/mod_mini_sys_warhead_reserve_pump.png', import.meta.url).href,
};

/**
 * 6 Boss Trophy Boon emblems (16x16, `#0b0d1a` rim) for the Refit Bay pane-head trophy chips, drawn at 16 CSS px like the
 * Module mini icons (1:1 at 1280x720; the bay's own scale applies above that). Built by tools/uiart/build_trophy_icons.mjs.
 */
export const REFIT_TROPHY_ICONS: Readonly<Record<TrophyBoonId, string>> = {
  trophy_iron_grit: new URL('../../../assets/ui/refit/trophy_iron_grit.png', import.meta.url).href,
  trophy_rail_feast: new URL('../../../assets/ui/refit/trophy_rail_feast.png', import.meta.url).href,
  trophy_kiln_heart: new URL('../../../assets/ui/refit/trophy_kiln_heart.png', import.meta.url).href,
  trophy_sky_reef: new URL('../../../assets/ui/refit/trophy_sky_reef.png', import.meta.url).href,
  trophy_gatekeeper: new URL('../../../assets/ui/refit/trophy_gatekeeper.png', import.meta.url).href,
  trophy_sovereign: new URL('../../../assets/ui/refit/trophy_sovereign.png', import.meta.url).href,
};

export type DebriefStampKind = 'victory' | 'full_dismantle' | 'no_hit' | 'threat';

export const DEBRIEF_STAMP_ICONS: Readonly<Record<DebriefStampKind, string>> = {
  victory: new URL('../../../assets/ui/debrief/stamp_victory.png', import.meta.url).href,
  full_dismantle: new URL('../../../assets/ui/debrief/stamp_full_dismantle.png', import.meta.url).href,
  no_hit: new URL('../../../assets/ui/debrief/stamp_no_hit.png', import.meta.url).href,
  threat: new URL('../../../assets/ui/debrief/stamp_threat.png', import.meta.url).href,
};

export interface DebriefStampView {
  readonly kind: DebriefStampKind;
  readonly label: string;
  readonly src: string;
}

/** Deterministic list of earned 36x36 commendation seals for the Debrief Sortie Report header (victories only). */
export function debriefEarnedStamps(d: DebriefSummarySnapshot): DebriefStampView[] {
  if (d.outcome !== 'victory') return [];
  const out: DebriefStampView[] = [
    {
      kind: 'victory',
      label: d.trueClear ? 'CAMPAIGN CLEAR' : d.sortieSelection.kind === 'boss_practice' ? 'PRACTICE CLEAR' : 'MISSION CLEAR',
      src: DEBRIEF_STAMP_ICONS.victory,
    },
  ];
  if (d.bossFullDismantled || d.fullDismantles > 0) {
    out.push({
      kind: 'full_dismantle',
      label: 'FULL DISMANTLE',
      src: DEBRIEF_STAMP_ICONS.full_dismantle,
    });
  }
  if (d.sectorNoHit) {
    out.push({
      kind: 'no_hit',
      label: `${stageWord(d.campaignMode)} NO-HIT`,
      src: DEBRIEF_STAMP_ICONS.no_hit,
    });
  }
  if (d.newThreatBadge || d.threatRank > 0) {
    out.push({
      kind: 'threat',
      label: d.newThreatBadge ? 'NEW THREAT BADGE' : `THREAT ${d.threatRank} CLEAR`,
      src: DEBRIEF_STAMP_ICONS.threat,
    });
  }
  return out;
}
