// Fire Sharker v0.2 — English UI string table (names + short tactical descriptions).
// Pure data: no DOM globals, no logic. Keys mirror the content ids in ./types.

import type {
  AirframeId,
  BlueprintId,
  BoonId,
  BossId,
  EvolutionId,
  HammerId,
  MirrorNodeId,
  ModuleId,
  RetrofitId,
  SectorId,
  SponsorId,
  WeaponId,
} from './types';
import { BOONS, HAMMERS, SPONSORS } from './boons';
import { DOCTRINE_KIT_ORDER, DOCTRINE_KITS, type DoctrineKitId } from './doctrineKits';
import { MIRROR_NODES } from './mirror';
import type { ThreatRank } from './threatRanks';
import { WEAPON_PLANE_ORDER, WEAPON_PLANES } from './weaponPlanes';

interface Entry {
  readonly name: string;
  readonly desc: string;
}

export const STRINGS_EN = {
  airframes: {
    chassis_balanced: {
      name: 'MK-I Fire Shark',
      desc: 'Starter chassis. Balanced speed and Precision Dodge, 1 starting / 2 max bombs, 1 shield charge.',
    },
    chassis_interceptor: {
      name: 'Valkyrie',
      desc: 'Fastest chassis. +15% gauge charge rate. Standard bomb bay (1 starting / 2 max).',
    },
    chassis_gunship: {
      name: 'Ironclad',
      desc: 'Heavy gunship. 2 starting bombs, 3 max. Built for bomb-centric sorties.',
    },
    chassis_phantom: {
      name: 'Phantom Experimental',
      desc: 'Agile prototype with an expanded +6 px graze sensor. Hard 1-shield / gauge cap applies.',
    },
  } satisfies Record<AirframeId, Entry>,

  // v0.7 Flight Deck — the five weapon-bound aircraft (`WEAPON_PLANE_ORDER`; picking a weapon IS picking a plane).
  weaponPlanes: Object.fromEntries(
    WEAPON_PLANE_ORDER.map((id) => [
      id,
      {
        name: `${WEAPON_PLANES[id].code} ${WEAPON_PLANES[id].callsign}`,
        desc: `${WEAPON_PLANES[id].pillarLabel}. ${WEAPON_PLANES[id].ruleTitle}: ${WEAPON_PLANES[id].ruleSummary}`,
      },
    ]),
  ) as Record<WeaponId, Entry>,

  weapons: {
    wpn_beam: {
      name: 'Emerald Prism Laser',
      desc: 'Supersonic 14 px/t hollow-rail laser (1–5 lanes, infinite non-boss core pierce, 0% falloff, 176–980 DPS). Precision Dodge (FOCUS) never narrows the lanes.',
    },
    wpn_flame: {
      name: 'Shark Plasma Torch',
      desc: 'Cobalt plasma wall growing 170–260 px (1–9 nozzles, 1–5 pierce, 25% close armor-melt, 200–1,200 close DPS). Precision Dodge (FOCUS) never compresses the cone.',
    },
    wpn_spread: {
      name: 'Cyan Storm Fan',
      desc: '3-class ballistic fan (3–17 shots across a 15°–57° fan, Lv 1–6, 200–1,236.75 DPS, every pellet >= 0.90x center damage). Precision Dodge (FOCUS) never chokes the fan.',
    },
    wpn_seeker: {
      name: 'Volt-Seeker Swarm',
      desc: '100% homing wing-pod swarm (2–16 missiles/salvo with Twin Heavy Cruise Seekers, 126–687 DPS, on-screen lock-on at y >= 36 px, 8t launch coast). NO BOMB BAY (0/0): bomb pickups convert to Score, Salvage & Shield charge.',
    },
    wpn_flamer: {
      name: 'Fire Shark Flamer',
      desc: '1989 scarlet inferno: static center flames + 120° continuous counter-sweeping flanks (1–6 streams, 190–1,080 DPS). Precision Dodge (FOCUS) never compresses the sweep.',
    },
  } satisfies Record<WeaponId, Entry>,

  evolutions: {
    evol_flame_backdraft: {
      name: 'Backdraft',
      desc: 'Shark Fire plumes break destructible ordnance (missiles, mines, heavy rockets).',
    },
    evol_flame_napalm: {
      name: 'Napalm Carpet',
      desc: 'Spawns ground-only napalm zones (24/36/48/60 HP/s, 3 s, non-stacking). 0 boss damage. -10% direct.',
    },
    evol_spread_flak: {
      name: 'Flak',
      desc: 'Pellets burst into 3 shrapnel in a 34-degree cone on impact (<=12% total). -5% direct damage.',
    },
    evol_spread_buckshot: {
      name: 'Point-Blank Buckshot',
      desc: 'Close-range <=72 px burst (+5% direct, steep outer falloff), 16 px splash, and +0.5% gauge on airborne kills <=144 px.',
    },
    evol_beam_pierce: {
      name: 'Pierce',
      desc: 'Prism laser pierces 2 extra targets at 12% post-pierce damage each. -5% direct damage.',
    },
    evol_beam_arc: {
      name: 'Arc-Chain Laser',
      desc: 'Chains to 2 targets within 56 px for 6% each (<=12% total/shot, <=1 boss part). -5% direct damage.',
    },
  } satisfies Record<EvolutionId, Entry>,

  modules: {
    mod_shield_graze_siphon: {
      name: 'Graze Siphon',
      desc: 'Shield Core. +25%/+35%/+50% graze gauge. Military: +25% overflow bomb frags. Prototype: +15% graze momentum (-5% speed).',
    },
    mod_shield_reinforced_cell: {
      name: 'Reinforced Cell',
      desc: 'Shield Core. Shorter shatter lockout & ordnance-clearing pulse. Prototype: +1 max charge (max 2) at -40% recharge.',
    },
    mod_shield_kill_surge: {
      name: 'Kill Surge',
      desc: 'Shield Core. +25% kill gauge; Military adds +35% kills & medals; Prototype +50% + chain grace (-50% graze gauge).',
    },
    mod_wing_point_defense: {
      name: 'Point Defense',
      desc: 'Wingman. Autocannon intercepts destructible ordnance only (80 px, 45 t cooldown).',
    },
    mod_wing_flank_turrets: {
      name: 'Flank Turrets',
      desc: 'Wingman. Twin angled pods (120 SubHp / 12t); Military tracks air targets; Prototype 3-dart fan (-5% speed). 0 boss damage.',
    },
    mod_wing_micro_missile: {
      name: 'Micro-Missile',
      desc: 'Wingman. Homing missiles re-aimed every 6t (2x600 / 60t); Military targets ground; Prototype 4 missiles (-1 max bomb). 0 boss damage.',
    },
    mod_ord_salvage_emp: {
      name: 'Salvage EMP',
      desc: 'Ordnance. Smart Bomb converts up to 50 enemy bullets into Salvage (0 Capacitor). Prototype: 2 Salvage/bullet, 60% boss bomb cap.',
    },
    mod_ord_napalm_barrage: {
      name: 'Napalm Barrage',
      desc: 'Ordnance. Smart Bomb deploys 4/6 spaced ground-only napalm zones (40 HP/s, 3s/4s, 0 boss damage). Prototype: 60% boss bomb cap.',
    },
    mod_avio_afterburner: {
      name: 'Afterburner',
      desc: 'Avionics. High-speed dash with no i-frames (10t / 14t Prototype).',
    },
    mod_avio_power_retention: {
      name: 'Power Retention',
      desc: 'Avionics. First death per Act retains weapon tier (+50%/+100% P progress; Prototype drops 1 P shard at -10% gauge).',
    },
    mod_avio_medal_tractor: {
      name: 'Medal Tractor',
      desc: 'Avionics. Expands pickup pull radius: 36 px medals / 48 px + bombs / 64 px + P icons (-1 max bomb). Chain-neutral.',
    },
    mod_avio_drone_focus: {
      name: 'Drone Focus',
      desc: 'Avionics. Active (15s CD): 2x Wingman cadence for 3s/4s/5s; Military locks Flank Turrets; Prototype resets CD (-10% gauge).',
    },
  } satisfies Record<ModuleId, Entry>,

  moduleTiers: {
    standard: 'Standard',
    military: 'Military',
    prototype: 'Prototype',
  },

  blueprints: {
    bp_mod_shield_graze_siphon: { name: 'Blueprint: Graze Siphon', desc: 'Unlocks the Graze Siphon Shield Core (Standard tier).' },
    bp_mod_shield_reinforced_cell: { name: 'Blueprint: Reinforced Cell', desc: 'Unlocks the Reinforced Cell Shield Core (Standard tier).' },
    bp_mod_shield_kill_surge: { name: 'Blueprint: Kill Surge', desc: 'Unlocks the Kill Surge Shield Core (Standard tier).' },
    bp_mod_wing_point_defense: { name: 'Blueprint: Point Defense', desc: 'Unlocks the Point Defense Wingman (Standard tier).' },
    bp_mod_wing_flank_turrets: { name: 'Blueprint: Flank Turrets', desc: 'Unlocks the Flank Turrets Wingman (Standard tier).' },
    bp_mod_wing_micro_missile: { name: 'Blueprint: Micro-Missile', desc: 'Unlocks the Micro-Missile Wingman (Standard tier).' },
    bp_mod_ord_salvage_emp: { name: 'Blueprint: Salvage EMP', desc: 'Unlocks the Salvage EMP Ordnance module (Standard tier).' },
    bp_mod_ord_napalm_barrage: { name: 'Blueprint: Napalm Barrage', desc: 'Unlocks the Napalm Barrage Ordnance module (Standard tier).' },
    bp_mod_avio_afterburner: { name: 'Blueprint: Afterburner', desc: 'Unlocks the Afterburner Avionics module (Standard tier).' },
    bp_mod_avio_power_retention: { name: 'Blueprint: Power Retention', desc: 'Unlocks the Power Retention Avionics module (Standard tier).' },
    bp_mod_avio_medal_tractor: { name: 'Blueprint: Medal Tractor', desc: 'Unlocks the Medal Tractor Avionics module (Standard tier).' },
    bp_mod_avio_drone_focus: { name: 'Blueprint: Drone Focus', desc: 'Unlocks the Drone Focus Avionics module (Standard tier).' },
    bp_proto_shield_graze_siphon: { name: 'Prototype BP: Graze Siphon', desc: 'Unlocks the Tech Lv 3 Prototype tier for Graze Siphon.' },
    bp_proto_shield_reinforced_cell: { name: 'Prototype BP: Reinforced Cell', desc: 'Unlocks the Tech Lv 3 Prototype tier for Reinforced Cell.' },
    bp_proto_shield_kill_surge: { name: 'Prototype BP: Kill Surge', desc: 'Unlocks the Tech Lv 3 Prototype tier for Kill Surge.' },
    bp_proto_wing_point_defense: { name: 'Prototype BP: Point Defense', desc: 'Unlocks the Tech Lv 3 Prototype tier for Point Defense.' },
    bp_proto_wing_flank_turrets: { name: 'Prototype BP: Flank Turrets', desc: 'Unlocks the Tech Lv 3 Prototype tier for Flank Turrets.' },
    bp_proto_wing_micro_missile: { name: 'Prototype BP: Micro-Missile', desc: 'Unlocks the Tech Lv 3 Prototype tier for Micro-Missile.' },
    bp_proto_ord_salvage_emp: { name: 'Prototype BP: Salvage EMP', desc: 'Unlocks the Tech Lv 3 Prototype tier for Salvage EMP.' },
    bp_proto_ord_napalm_barrage: { name: 'Prototype BP: Napalm Barrage', desc: 'Unlocks the Tech Lv 3 Prototype tier for Napalm Barrage.' },
    bp_proto_avio_afterburner: { name: 'Prototype BP: Afterburner Dash', desc: 'Unlocks the Tech Lv 3 Prototype tier for Afterburner Dash.' },
    bp_proto_avio_power_retention: { name: 'Prototype BP: Power Retention', desc: 'Unlocks the Tech Lv 3 Prototype tier for Power Retention.' },
    bp_proto_avio_medal_tractor: { name: 'Prototype BP: Medal Tractor', desc: 'Unlocks the Tech Lv 3 Prototype tier for Medal Tractor.' },
    bp_proto_avio_drone_focus: { name: 'Prototype BP: Drone Focus', desc: 'Unlocks the Tech Lv 3 Prototype tier for Drone Focus.' },
    bp_evol_flame_napalm: { name: 'Blueprint: Napalm Carpet', desc: 'Unlocks the Napalm Carpet evolution for Shark Fire.' },
    bp_evol_spread_buckshot: { name: 'Blueprint: Point-Blank Buckshot', desc: 'Unlocks the Point-Blank Buckshot evolution for the Chevron Fan.' },
    bp_evol_beam_arc: { name: 'Blueprint: Arc-Chain Laser', desc: 'Unlocks the Arc-Chain Laser evolution for the Emerald Prism Beam.' },
    bp_chassis_interceptor: { name: 'Blueprint: Valkyrie', desc: 'Act I Boss blueprint. Unlocks the Valkyrie Interceptor airframe.' },
    bp_chassis_gunship: { name: 'Blueprint: Ironclad', desc: 'Act II Boss blueprint. Unlocks the Ironclad Gunship airframe.' },
    bp_chassis_phantom: { name: 'Blueprint: Phantom', desc: 'Act III Boss blueprint. Unlocks the Phantom Experimental airframe.' },
  } satisfies Record<BlueprintId, Entry>,

  retrofits: {
    rf_armor_breaker: { name: 'Armor Breaker', desc: '+20% damage against armored targets.' },
    rf_medal_magnet: { name: 'Medal Magnet', desc: '+150% pickup radius. Medals fly to you.' },
    rf_graze_overcharge: { name: 'Graze Overcharge', desc: '+25% capacitor gauge from every graze.' },
    rf_bomb_shrapnel: { name: 'Bomb Shrapnel', desc: 'Bombs scatter 8 shrapnel at 25% damage each.' },
    rf_graze_radar: { name: 'Graze Radar', desc: '+125% graze radius. Easier grazes, more capacitor.' },
    rf_flame_cinder_burst: { name: 'Cinder Burst', desc: 'Shark Fire: +15% damage.' },
    rf_spread_choke: { name: 'Choke', desc: 'Chevron Fan: +15% damage.' },
    rf_beam_harmonic: { name: 'Harmonic', desc: 'Emerald Prism Beam: +15% damage.' },
    rf_swap_shockwave: { name: 'Swap Shockwave', desc: 'Swapping weapons emits a 50 px shockwave (15 HP).' },
    rf_swap_quickdraw: { name: 'Swap Quickdraw', desc: 'Weapon swap ramp time halved (clamped >= 6t).' },
    rf_wingman_sync: { name: 'Wingman Sync', desc: 'Wingman effectiveness +20%.' },
    rf_napalm_linger: { name: 'Napalm Linger', desc: 'Napalm zones and burns persist +1.0 s longer.' },
    rf_backdraft_shrapnel: { name: 'Backdraft Shrapnel', desc: 'Intercepting destructible ordnance emits 3 shrapnel shards.' },
    rf_flak_fuse: { name: 'Flak Fuse', desc: 'Flak bursts fire +2 extra shrapnel at +15% shrapnel damage.' },
    rf_buckshot_point: { name: 'Point-Blank Choke', desc: 'Buckshot deals +15% burst damage within 72 px.' },
    rf_rail_overpierce: { name: 'Rail Overpierce', desc: 'Pierce lasers penetrate +2 additional non-boss targets.' },
    rf_arc_extra_hop: { name: 'Arc Overcharge', desc: 'Arc-Chain hops to +1 extra non-boss target.' },
    rf_emp_overclock: { name: 'EMP Overclock', desc: '+1 Salvage per converted bullet (within the 50-bullet cap).' },
    rf_afterburner_wake: { name: 'Afterburner Wake', desc: 'Afterburner leaves a scorching ground-only jet wake.' },
    rf_dismantle_specialist: { name: 'Dismantle Specialist', desc: '+25% Salvage payout from destroyed boss hardpoints (0 DPS).' },
    rf_coop_tether: { name: 'Rescue Tether', desc: 'Extends Co-op Rescue Beacon lifetime from 4.0 s to 5.0 s.' },
  } satisfies Record<RetrofitId, Entry>,

  sectors: {
    sec_1_emerald_foothills: { name: 'Emerald Foothills', desc: 'Sector 1. Act I (1.0x Salvage). Boss: S-1 Colossus.' },
    sec_2_azure_armada: { name: 'Azure Armada', desc: 'Sector 2. Act I (1.0x Salvage). Boss: S-2 Dreadnought Battleship.' },
    sec_3_foundry_rail: { name: 'Foundry Rail Corridor', desc: 'Sector 3. Act II (1.3x Salvage). Boss: S-3 Armored Rail-Fortress.' },
    sec_4_scorched_dune: { name: 'Scorched Dune Bastion', desc: 'Sector 4. Act II (1.3x Salvage). Boss: S-4 Twin-Hull Leviathan.' },
    sec_5_frostbound_perimeter: { name: 'Frostbound Perimeter', desc: 'Sector 5. Act III (1.6x Salvage). Boss: S-5 Cryo-Carrier Vanguard.' },
    sec_6_sky_citadel: { name: 'Sky Citadel "Otakebi"', desc: 'Sector 6. Act III (1.6x Salvage). Boss: S-6 Airborne Otakebi.' },
  } satisfies Record<SectorId, Entry>,

  bosses: {
    boss_s1_colossus: {
      name: 'S-1 Colossus',
      desc: 'Four-turret land dreadnought. Strip the turrets, then the exposed core. 90 s timeout.',
    },
    boss_s2_dreadnought: {
      name: 'S-2 Dreadnought',
      desc: 'Six-hardpoint ocean battleship. Clear deck turrets and AA batteries to crack the citadel. 90 s timeout.',
    },
    boss_s3_rail_fortress: {
      name: 'S-3 Rail-Fortress',
      desc: 'Three-track armored juggernaut with longitudinal railgun beams. Dismantle all 4 rail turrets. 85 s timeout.',
    },
    boss_s4_twin_leviathan: {
      name: 'S-4 Twin-Hull Leviathan',
      desc: 'Dual-core desert dreadnought with independent hull armor groups and crossfire beams. 90 s timeout.',
    },
    boss_s5_cryo_carrier: {
      name: 'S-5 Cryo-Carrier',
      desc: 'Glacial fortress carrier deploying stationary crystal-mine lattices and radial curtains. 85 s timeout.',
    },
    boss_s6_otakebi: {
      name: 'S-6 Airborne Otakebi',
      desc: 'Three-stage airborne command dreadnought. Strip outer wings, then plasma pylons, then expose the core. 90 s timeout.',
    },
    boss_c2_gantry: {
      name: 'Harbor Gantry Crawler',
      desc: 'Armored twin-legged industrial gantry fortress straddling the harbor docks with 5-way aimed heavy cannons.',
    },
    boss_c3_battleship: {
      name: 'Emerald Dreadnought',
      desc: 'Screen-spanning multi-turret sea battleship armed with rotary corner flak nests and dual 5-way bridge cannons.',
    },
    boss_c4_rail_dome: {
      name: 'Rail Siege Dome',
      desc: 'Domed twin-track rail cannon fortress firing a rotating 2-arm opposite-pair spiral barrage.',
    },
    boss_c5_hover_tank: {
      name: 'Vanguard Hover-Tank',
      desc: 'Lavender armored command hover-tank with detaching sliding wing pods and twin forward cannons.',
    },
    boss_c6_super_bomber: {
      name: 'Dune Camo Super-Bomber',
      desc: 'Playfield-wide airborne flying-wing strategic bomber unleashing breathing 3-pair mirrored spreads.',
    },
    boss_c7_bomber_trio: {
      name: 'Silver Heavy Bomber Wing',
      desc: 'Silver-and-yellow twin-engine bomber wing saturating the canal sky with waving mirrored curtains.',
    },
    boss_c8_carrier: {
      name: 'Reef Supercarrier',
      desc: 'Maroon-deck aircraft carrier with pop-up circular turret hatches and a 24-shot full-360° core spiral.',
    },
    boss_c9_hovercraft_trio: {
      name: 'Glacier Hovercraft Trio',
      desc: 'Crimson-and-emerald armored ice-hovercraft squadron firing sweeping V-fans from four hull cannons.',
    },
    boss_c10_mega_fortress: {
      name: 'Citadel Mega Fortress',
      desc: 'Colossal citadel juggernaut armed with a 16-bullet quad scissor-sweep turret and dual-axis reactor core.',
    },
  } satisfies Record<BossId, Entry>,

  hud: {
    score: 'SCORE',
    highScore: 'HI-SCORE',
    salvage: 'SALVAGE',
    medals: 'MEDALS',
    lives: 'SHIPS',
    bombs: 'BOMBS',
    power: 'POWER',
    shield: 'SHIELD',
    capacitor: 'GAUGE CHARGE',
    graze: 'GRAZE',
    chain: 'CHAIN',
    sector: 'SECTOR',
    act: 'ACT',
    bossTimer: 'TIME',
    swap: 'SWAP',
    retrofits: 'RETROFITS',
    fragments: 'FRAGMENTS',
    player1: '1P',
    player2: '2P',
    ready: 'READY',
    stageClear: 'SECTOR CLEAR',
    extend: 'EXTEND',
    shieldLost: 'SHIELD DOWN',
    shieldReady: 'SHIELD READY',
    fragmentGain: 'FRAGMENT +1',
    blueprintComplete: 'BLUEPRINT COMPLETE',
  } satisfies Record<string, string>,

  pause: {
    title: 'PAUSED',
    resume: 'RESUME',
    restart: 'RESTART SORTIE',
    options: 'OPTIONS',
    controls: 'CONTROLS',
    loadout: 'LOADOUT',
    activeRetrofits: 'ACTIVE RETROFITS',
    quitToHangar: 'QUIT TO HANGAR',
    confirmQuit: 'Quit? Sortie progress will be lost.',
    confirmRestart: 'Restart? Current sortie progress will be lost.',
    yes: 'YES',
    no: 'NO',
    player2PauseHint: 'Pause is shared by both players.',
  } satisfies Record<string, string>,

  debrief: {
    title: 'DEBRIEF',
    sectorClear: 'SECTOR CLEAR',
    shotDown: 'SHOT DOWN',
    timeout: 'BOSS TIMEOUT',
    score: 'SCORE',
    salvageEarned: 'SALVAGE EARNED',
    noHitBonus: 'NO-HIT BONUS',
    grazeCount: 'GRAZES',
    maxChain: 'MAX CHAIN',
    bombsUsed: 'BOMBS USED',
    fullDismantleBonus: 'FULL DISMANTLE BONUS',
    blueprintFragment: 'BLUEPRINT FRAGMENT',
    blueprintComplete: 'BLUEPRINT COMPLETE',
    retrofitAcquired: 'RETROFIT ACQUIRED',
    xp: 'XP',
    continue: 'CONTINUE',
    retrySector: 'RETRY SECTOR',
    returnToHangar: 'RETURN TO HANGAR',
  } satisfies Record<string, string>,

  // v0.7 pure-arcade Score Debrief (Arcade Pure pays Score only — no Salvage, no Blueprints).
  arcadeDebrief: {
    title: 'SCORE DEBRIEF',
    subtitle: 'ARCADE PURE SORTIE REPORT',
    score: 'SCORE',
    scoreEarned: 'SCORE EARNED',
    bestScore: 'BEST SCORE',
    newRecord: 'NEW PERSONAL BEST',
    medals: 'MEDALS',
    medalBonus: 'MEDAL BONUS',
    grazeCount: 'GRAZES',
    grazeBonus: 'GRAZE BONUS',
    maxChain: 'MAX CHAIN',
    chainBonus: 'CHAIN BONUS',
    bombsUsed: 'BOMBS USED',
    noHitBonus: 'NO-HIT BONUS',
    bossDismantle: 'BOSS FULL DISMANTLE',
    threatRank: 'THREAT RANK',
    threatBonus: 'THREAT BONUS',
    badgeEarned: 'THREAT BADGE EARNED',
    badgeCount: 'BADGES',
    scoreOnly: 'Arcade Pure pays Score only. No Salvage, no Blueprints, no Refit Bays.',
    continue: 'CONTINUE',
    retrySector: 'RETRY SECTOR',
    returnToHangar: 'RETURN TO HANGAR',
  } satisfies Record<string, string>,

  hangar: {
    title: 'HANGAR',
    salvage: 'SALVAGE',
    airframe: 'AIRFRAME',
    primaryWeapon: 'PRIMARY',
    secondaryWeapon: 'SECONDARY',
    evolution: 'EVOLUTION',
    shieldCore: 'SHIELD CORE',
    wingman: 'WINGMAN',
    ordnance: 'ORDNANCE',
    avionics: 'AVIONICS',
    tier: 'LEVEL',
    drawback: 'DRAWBACK',
    cost: 'COST',
    equipped: 'EQUIPPED',
    locked: 'LOCKED',
    requiresBlueprint: 'REQUIRES BLUEPRINT',
    fragments: 'FRAGMENTS',
    notEnoughSalvage: 'NOT ENOUGH SALVAGE',
    none: 'NONE',
    launch: 'LAUNCH',
    back: 'BACK',
    selectSector: 'SELECT SECTOR',
    blueprintArchive: 'BLUEPRINT ARCHIVE',
  } satisfies Record<string, string>,

  // v0.7 Flight Deck (1P/2P weapon-bound aircraft select, Doctrine Kits, My Last Build, Arcade Pure).
  flightDeck: {
    title: 'FLIGHT DECK',
    subtitle: 'PICK YOUR PLANE — THE WEAPON IS THE AIRCRAFT',
    player1: '1P AIRCRAFT',
    player2: '2P AIRCRAFT',
    solo: 'SOLO',
    coop: '2P CO-OP',
    swapInputs: 'SWAP P1/P2 INPUTS',
    swapInputsHint: 'Swap P1/P2 INPUTS',
    swapInputsDone: 'P1/P2 INPUTS SWAPPED',
    pillar: 'PILLAR',
    chassisRule: 'CHASSIS RULE',
    hitbox: 'HITBOX',
    speed: 'SPEED',
    focus: 'FOCUS',
    graze: 'GRAZE',
    bombs: 'BOMBS',
    shields: 'SHIELDS',
    capRate: 'CAP RATE',
    doctrineKit: 'DOCTRINE KIT',
    doctrineKitNone: 'NO KIT — BUILD FROM SCRATCH',
    doctrineKitHint: 'Curated 5-Overhaul / 8-Module preset injected at tick 0 (0 launch modals).',
    myLastBuild: 'MY LAST BUILD',
    myLastBuildHint: 'Reuse the last Boss Practice build recorded for this aircraft.',
    myLastBuildEmpty: 'No Boss Practice build on record for this aircraft yet.',
    arcadePure: 'ARCADE PURE',
    arcadePureOn: 'ARCADE PURE: ON',
    arcadePureOff: 'ARCADE PURE: OFF',
    arcadePureHint: 'No Overhauls, no System Modules, no Refit Bays — P-levels only. Boss HP scaled to 85%.',
    ready: 'READY',
    waiting: 'WAITING',
    locked: 'LOCKED',
    confirm: 'CONFIRM',
    back: 'BACK',
    launch: 'LAUNCH',
  } satisfies Record<string, string>,

  // v0.7 Refit Bay (per-pilot stepper: Overhaul -> Module -> Crate Module; 9th+ Module enters an inline SWAP).
  refitBay: {
    title: 'REFIT BAY',
    subtitle: 'POST-BOSS REFIT',
    player1: '1P REFIT',
    player2: '2P REFIT',
    step: 'STEP',
    stepOverhaul: 'OVERHAUL',
    stepModule: 'SYSTEM MODULE',
    stepCrateModule: 'CRATE MODULE',
    pickOverhaul: 'PICK AN OVERHAUL',
    pickModule: 'PICK A SYSTEM MODULE',
    pickCrateModule: 'ZEPPELIN CRATE — PICK A SYSTEM MODULE',
    rank: 'RANK',
    capstone: 'CAPSTONE',
    maxRank: 'MAX RANK',
    bossDps: 'BOSS DPS',
    installed: 'INSTALLED',
    equipped: 'EQUIPPED',
    requiresBombBay: 'REQUIRES A BOMB BAY',
    requiresShieldRoom: 'REQUIRES SHIELD ROOM',
    incompatible: 'NOT COMPATIBLE WITH THIS AIRCRAFT',
    noOffer: 'NOTHING TO OFFER',
    swapTitle: 'MODULE BAYS FULL — SWAP',
    swapPrompt: 'All 8 Module Bays are equipped. Pick an installed module to remove.',
    swapOut: 'SWAP OUT',
    swapKeep: 'KEEP CURRENT MODULES',
    swapHint: 'Held shields and bombs are clamped to the new limits; running cooldowns are preserved.',
    reroll: 'REROLL',
    rerollsLeft: 'REROLLS LEFT',
    noRerolls: 'NO REROLLS LEFT',
    rerollHint: '1 reroll at launch, +1 per Boss Full Dismantle (max 3).',
    waitingOther: 'Waiting for the other pilot',
    bothReady: 'BOTH PILOTS READY',
    confirm: 'CONFIRM',
    back: 'BACK',
    continue: 'CONTINUE',
  } satisfies Record<string, string>,

  warnings: {
    sharedKeyboard2P: '2P ON ONE KEYBOARD: KEY GHOSTING MAY DROP INPUTS ON SOME BOARDS. A SECOND GAMEPAD IS RECOMMENDED.',
    memoryStorage: 'STORAGE UNAVAILABLE: PROGRESS WILL NOT BE SAVED THIS SESSION.',
    gamepadAudioUnlock: 'PRESS KEY / CLICK TO ENABLE AUDIO',
  } satisfies Record<string, string>,

  sponsors: Object.fromEntries(
    (Object.keys(SPONSORS) as SponsorId[]).map((id) => [
      id,
      { name: SPONSORS[id].name, desc: SPONSORS[id].tagline },
    ]),
  ) as Record<SponsorId, Entry>,

  boons: Object.fromEntries(
    (Object.keys(BOONS) as BoonId[]).map((id) => [
      id,
      { name: BOONS[id].name, desc: BOONS[id].description },
    ]),
  ) as Record<BoonId, Entry>,

  hammers: Object.fromEntries(
    (Object.keys(HAMMERS) as HammerId[]).map((id) => [
      id,
      { name: HAMMERS[id].name, desc: HAMMERS[id].description },
    ]),
  ) as Record<HammerId, Entry>,

  // v0.7 Doctrine Kits — 15 curated family presets (5 planes x 3 Overhaul families), in `DOCTRINE_KIT_ORDER`.
  doctrineKits: Object.fromEntries(
    DOCTRINE_KIT_ORDER.map((id) => [
      id,
      { name: DOCTRINE_KITS[id].name, desc: `${DOCTRINE_KITS[id].tagline} (${WEAPON_PLANES[DOCTRINE_KITS[id].weaponId].callsign})` },
    ]),
  ) as Record<DoctrineKitId, Entry>,

  mirror: Object.fromEntries(
    (Object.keys(MIRROR_NODES) as MirrorNodeId[]).map((id) => [
      id,
      { name: MIRROR_NODES[id].name, desc: MIRROR_NODES[id].description },
    ]),
  ) as Record<MirrorNodeId, Entry>,

  bossSubtitles: {
    boss_s1_colossus: 'IRONCLAD SIEGE CHARGER',
    boss_s2_dreadnought: 'NAVAL FLEET SUMMONER',
    boss_s3_rail_fortress: 'TRACK-SWITCH RAIL FORTRESS',
    boss_s4_twin_leviathan: 'TWIN-HULL DREADNOUGHT',
    boss_s5_cryo_carrier: 'CRYO-DEBUFFER CARRIER',
    boss_s6_otakebi: 'AIRBORNE SKY CITADEL',
    boss_c2_gantry: 'ARMORED GANTRY CRAWLER',
    boss_c3_battleship: 'EMERALD SEA BATTLESHIP',
    boss_c4_rail_dome: 'DOMED RAIL CANNON FORTRESS',
    boss_c5_hover_tank: 'SLIDING-POD HOVER-TANK',
    boss_c6_super_bomber: 'PLAYFIELD-WIDE SUPER-BOMBER',
    boss_c7_bomber_trio: 'SILVER TWIN-ENGINE BOMBER WING',
    boss_c8_carrier: 'SUPERCARRIER ARMADA',
    boss_c9_hovercraft_trio: 'GLACIER HOVERCRAFT SQUADRON',
    boss_c10_mega_fortress: 'CITADEL MEGA FORTRESS TANK',
  } satisfies Record<BossId, string>,

  sectorActs: {
    sec_1_emerald_foothills: 'ACT I // SECTOR 01',
    sec_2_azure_armada: 'ACT I // SECTOR 02',
    sec_3_foundry_rail: 'ACT II // SECTOR 03',
    sec_4_scorched_dune: 'ACT II // SECTOR 04',
    sec_5_frostbound_perimeter: 'ACT III // SECTOR 05',
    sec_6_sky_citadel: 'ACT III // SECTOR 06',
  } satisfies Record<SectorId, string>,

  // v0.7 Threat 30-badge grid (5 aircraft x Threat Ranks 0..5 = 30 cells; one full-campaign clear per cell).
  threatBadges: {
    title: 'THREAT CLEAR BADGES',
    subtitle: 'FULL-CAMPAIGN CLEARS PER AIRCRAFT',
    grid: '5 AIRCRAFT x 6 THREAT RANKS',
    badgeCount: 'BADGES',
    badgeCountOf: '/30',
    empty: 'NO THREAT CLEARS ON RECORD',
    emptyHint: 'Beat the final boss on any Threat Rank to light your first badge.',
    locked: 'THREAT RANKS LOCKED',
    lockedHint: 'Defeat S-6 Airborne Otakebi to unlock Threat Rank selection.',
    legend: 'Each cell is one aircraft at one Threat Rank. Clearing rank K lights ranks 0 to K.',
    highestRank: 'HIGHEST CLEARED',
    threatSelect: 'SELECT THREAT RANK',
    threatSelectHint: 'Higher ranks add boss HP, bullet speed and shorter attack cooldowns.',
    cratesDisabled: 'Zeppelin module crates disabled',
    narrowOffers: '2-card module offers',
    revenge: 'Revenge bullets',
  } satisfies Record<string, string>,

  threatRankShort: {
    0: 'T0',
    1: 'T1',
    2: 'T2',
    3: 'T3',
    4: 'T4',
    5: 'T5',
  } satisfies Record<ThreatRank, string>,

  miniBosses: {
    sec_1_emerald_foothills: 'VANGUARD COMMAND GUNSHIP',
    sec_2_azure_armada: 'ARMADA FLAGSHIP DESTROYER',
    sec_3_foundry_rail: 'FURNACE SIEGE LOCOMOTIVE',
    sec_4_scorched_dune: 'MIRAGE COMMAND ACE',
    sec_5_frostbound_perimeter: 'GLACIER COMMAND GUNSHIP',
    sec_6_sky_citadel: 'CITADEL AEGIS WING LEADER',
  } satisfies Record<SectorId, string>,
};
