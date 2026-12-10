// Fire Sharker — Static Vite-bundled pixel-art icon maps for Refit Bay (45 Overhauls + 18 Modules)
// and Debrief Award Stamps (4 commendation seals), built deterministically via Nano Banana 3 +
// tools/uiart/build_overhaul_icons.mjs and tools/uiart/build_module_icons.mjs.
import type { DebriefSummarySnapshot } from '@app/hudStore';
import type { SystemModuleId } from '@content/systemModules';
import type { WeaponUpgradeId } from '@content/weaponUpgrades';
import { stageWord } from '../format';

/** All 45 28x28 Weapon Overhaul icons (5 planes x 3 families x 3 ranks; Refit v2 IDs mapped onto the closest existing art). */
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
  // Volt Wasp (wpn_seeker). Refit v2 closest-art remap until bespoke icons land:
  //   Guidance (Laser Guidance / Long Lock / Designator Beacon) -> old Breach art (beacon at rank 3);
  //   Static (Graze Lock / Counter-Battery / Lightning Rod) -> old Macross art (lock-on volley);
  //   Escort (Interceptor Micros / Picket Line / Escort Ring) -> old Salvo art (micro swarm).
  wu_seeker_guidance_1: new URL('../../../assets/ui/refit/overhaul_wu_seeker_breach_1.png', import.meta.url).href,
  wu_seeker_guidance_2: new URL('../../../assets/ui/refit/overhaul_wu_seeker_breach_2.png', import.meta.url).href,
  wu_seeker_guidance_3: new URL('../../../assets/ui/refit/overhaul_wu_seeker_breach_3.png', import.meta.url).href,
  wu_seeker_static_1: new URL('../../../assets/ui/refit/overhaul_wu_seeker_macross_1.png', import.meta.url).href,
  wu_seeker_static_2: new URL('../../../assets/ui/refit/overhaul_wu_seeker_macross_2.png', import.meta.url).href,
  wu_seeker_static_3: new URL('../../../assets/ui/refit/overhaul_wu_seeker_macross_3.png', import.meta.url).href,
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
};

/** All 18 bespoke 28x28 System Module icons (5 riveted category bezels). */
export const REFIT_MODULE_ICONS: Readonly<Record<SystemModuleId, string>> = {
  sys_aegis_cell: new URL('../../../assets/ui/refit/mod_sys_aegis_cell.png', import.meta.url).href,
  sys_aegis_quick_mint: new URL('../../../assets/ui/refit/mod_sys_aegis_quick_mint.png', import.meta.url).href,
  sys_aegis_shield_ram: new URL('../../../assets/ui/refit/mod_sys_aegis_shield_ram.png', import.meta.url).href,
  sys_aegis_fast_lockout: new URL('../../../assets/ui/refit/mod_sys_aegis_fast_lockout.png', import.meta.url).href,
  sys_thruster_afterburner: new URL('../../../assets/ui/refit/mod_sys_thruster_afterburner.png', import.meta.url).href,
  sys_thruster_overdrive: new URL('../../../assets/ui/refit/mod_sys_thruster_overdrive.png', import.meta.url).href,
  sys_thruster_stabilizers: new URL('../../../assets/ui/refit/mod_sys_thruster_stabilizers.png', import.meta.url).href,
  sys_ord_bay_expansion: new URL('../../../assets/ui/refit/mod_sys_ord_bay_expansion.png', import.meta.url).href,
  sys_ord_napalm_barrage: new URL('../../../assets/ui/refit/mod_sys_ord_napalm_barrage.png', import.meta.url).href,
  sys_ord_shrapnel_burst: new URL('../../../assets/ui/refit/mod_sys_ord_shrapnel_burst.png', import.meta.url).href,
  sys_ord_score_emp: new URL('../../../assets/ui/refit/mod_sys_ord_score_emp.png', import.meta.url).href,
  sys_cap_graze_radar: new URL('../../../assets/ui/refit/mod_sys_cap_graze_radar.png', import.meta.url).href,
  sys_cap_graze_siphon: new URL('../../../assets/ui/refit/mod_sys_cap_graze_siphon.png', import.meta.url).href,
  sys_cap_kill_surge: new URL('../../../assets/ui/refit/mod_sys_cap_kill_surge.png', import.meta.url).href,
  sys_cap_emergency_bulwark: new URL('../../../assets/ui/refit/mod_sys_cap_emergency_bulwark.png', import.meta.url).href,
  sys_util_medal_tractor: new URL('../../../assets/ui/refit/mod_sys_util_medal_tractor.png', import.meta.url).href,
  sys_util_point_defense: new URL('../../../assets/ui/refit/mod_sys_util_point_defense.png', import.meta.url).href,
  sys_util_ace_telemetry: new URL('../../../assets/ui/refit/mod_sys_util_ace_telemetry.png', import.meta.url).href,
};

/** All 18 bespoke 16x16 System Module mini icons for the SWAP drawer (exact 2x/3x/4x integer scale at 720p/1080p/1440p). */
export const REFIT_MODULE_MINI_ICONS: Readonly<Record<SystemModuleId, string>> = {
  sys_aegis_cell: new URL('../../../assets/ui/refit/mod_mini_sys_aegis_cell.png', import.meta.url).href,
  sys_aegis_quick_mint: new URL('../../../assets/ui/refit/mod_mini_sys_aegis_quick_mint.png', import.meta.url).href,
  sys_aegis_shield_ram: new URL('../../../assets/ui/refit/mod_mini_sys_aegis_shield_ram.png', import.meta.url).href,
  sys_aegis_fast_lockout: new URL('../../../assets/ui/refit/mod_mini_sys_aegis_fast_lockout.png', import.meta.url).href,
  sys_thruster_afterburner: new URL('../../../assets/ui/refit/mod_mini_sys_thruster_afterburner.png', import.meta.url).href,
  sys_thruster_overdrive: new URL('../../../assets/ui/refit/mod_mini_sys_thruster_overdrive.png', import.meta.url).href,
  sys_thruster_stabilizers: new URL('../../../assets/ui/refit/mod_mini_sys_thruster_stabilizers.png', import.meta.url).href,
  sys_ord_bay_expansion: new URL('../../../assets/ui/refit/mod_mini_sys_ord_bay_expansion.png', import.meta.url).href,
  sys_ord_napalm_barrage: new URL('../../../assets/ui/refit/mod_mini_sys_ord_napalm_barrage.png', import.meta.url).href,
  sys_ord_shrapnel_burst: new URL('../../../assets/ui/refit/mod_mini_sys_ord_shrapnel_burst.png', import.meta.url).href,
  sys_ord_score_emp: new URL('../../../assets/ui/refit/mod_mini_sys_ord_score_emp.png', import.meta.url).href,
  sys_cap_graze_radar: new URL('../../../assets/ui/refit/mod_mini_sys_cap_graze_radar.png', import.meta.url).href,
  sys_cap_graze_siphon: new URL('../../../assets/ui/refit/mod_mini_sys_cap_graze_siphon.png', import.meta.url).href,
  sys_cap_kill_surge: new URL('../../../assets/ui/refit/mod_mini_sys_cap_kill_surge.png', import.meta.url).href,
  sys_cap_emergency_bulwark: new URL('../../../assets/ui/refit/mod_mini_sys_cap_emergency_bulwark.png', import.meta.url).href,
  sys_util_medal_tractor: new URL('../../../assets/ui/refit/mod_mini_sys_util_medal_tractor.png', import.meta.url).href,
  sys_util_point_defense: new URL('../../../assets/ui/refit/mod_mini_sys_util_point_defense.png', import.meta.url).href,
  sys_util_ace_telemetry: new URL('../../../assets/ui/refit/mod_mini_sys_util_ace_telemetry.png', import.meta.url).href,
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
