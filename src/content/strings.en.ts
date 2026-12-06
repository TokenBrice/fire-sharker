// Fire Sharker v0.2 — English UI string table (names + short tactical descriptions).
// Pure data: no DOM globals, no logic. Keys mirror the content ids in ./types.

import type {
  AirframeId,
  BlueprintId,
  BossId,
  EvolutionId,
  ModuleId,
  RetrofitId,
  SectorId,
  WeaponId,
} from './types';

interface Entry {
  readonly name: string;
  readonly desc: string;
}

export const STRINGS_EN = {
  airframes: {
    chassis_balanced: {
      name: 'MK-I Fire Shark',
      desc: 'Starter chassis. Balanced speed and focus, 2 bombs, 1 shield charge.',
    },
    chassis_interceptor: {
      name: 'Valkyrie',
      desc: 'Fastest chassis. +15% gauge charge rate. Standard ordnance.',
    },
    chassis_gunship: {
      name: 'Ironclad',
      desc: 'Heavy gunship. 3 starting bombs, 6 max. Built for bomb-centric sorties.',
    },
    chassis_phantom: {
      name: 'Phantom Experimental',
      desc: 'Agile prototype with a fast 10-tick weapon swap. Hard shield/gauge lock applies.',
    },
  } satisfies Record<AirframeId, Entry>,

  weapons: {
    wpn_beam: {
      name: 'Emerald Prism Beam',
      desc: 'Continuous 360 px prism laser with innate pierce. 260/380/500/660 DPS, full damage at any range.',
    },
    wpn_flame: {
      name: 'Shark Fire',
      desc: '250 px multi-plume torrent (3–6 plumes) with close sear and innate pierce. 276–684 close DPS.',
    },
    wpn_spread: {
      name: 'Cyan Chevron Fan',
      desc: 'Full-screen 3-to-9-way chevron fan. 260–732 close DPS, 75% at range for wide crowd control.',
    },
  } satisfies Record<WeaponId, Entry>,

  evolutions: {
    evol_flame_backdraft: {
      name: 'Backdraft',
      desc: 'Shark Fire plumes break destructible ordnance (missiles, mines, heavy rockets).',
    },
    evol_flame_napalm: {
      name: 'Napalm',
      desc: 'Plumes ignite targets: 24/36/48/60 HP/s for 3 s. -10% direct damage.',
    },
    evol_spread_flak: {
      name: 'Flak',
      desc: 'Pellets burst into 3 shrapnel in a 34-degree cone at 35% damage on impact.',
    },
    evol_spread_buckshot: {
      name: 'Buckshot',
      desc: 'Pellets splash (16 px) for 30% damage to nearby targets. +5% single-target damage.',
    },
    evol_beam_pierce: {
      name: 'Pierce',
      desc: 'Prism laser pierces through 2 extra targets at full damage.',
    },
    evol_beam_arc: {
      name: 'Arc',
      desc: 'Hits chain to 2 targets within 56 px for 35% damage. -5% direct damage.',
    },
  } satisfies Record<EvolutionId, Entry>,

  modules: {
    mod_shield_graze_siphon: {
      name: 'Graze Siphon',
      desc: 'Shield Core. Each graze feeds 1500 gauge units toward the next shield charge.',
    },
    mod_shield_reinforced_cell: {
      name: 'Reinforced Cell',
      desc: 'Shield Core. Shorter shatter lockout & ordnance-clearing pulse. Prototype: +1 max charge (max 2) at -40% recharge.',
    },
    mod_wing_point_defense: {
      name: 'Point Defense',
      desc: 'Wingman. Autocannon intercepts destructible ordnance only (80 px, 45 t cooldown).',
    },
    mod_ord_salvage_emp: {
      name: 'Salvage EMP',
      desc: 'Ordnance. Smart Bomb converts up to 50 enemy bullets into Salvage (0 Capacitor). Prototype: 2 Salvage/bullet, 60% boss bomb cap.',
    },
    mod_avio_afterburner: {
      name: 'Afterburner',
      desc: 'Avionics. 10-tick 3.2x dash with no i-frames. 300 t cooldown.',
    },
    mod_avio_power_retention: {
      name: 'Power Retention',
      desc: 'Avionics. Keeps part of a lost weapon tier on the first death each Act.',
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
    bp_mod_wing_point_defense: { name: 'Blueprint: Point Defense', desc: 'Unlocks the Point Defense Wingman (Standard tier).' },
    bp_mod_ord_salvage_emp: { name: 'Blueprint: Salvage EMP', desc: 'Unlocks the Salvage EMP Ordnance module (Standard tier).' },
    bp_mod_avio_afterburner: { name: 'Blueprint: Afterburner', desc: 'Unlocks the Afterburner Avionics module (Standard tier).' },
    bp_mod_avio_power_retention: { name: 'Blueprint: Power Retention', desc: 'Unlocks the Power Retention Avionics module (Standard tier).' },
    bp_evol_flame_napalm: { name: 'Blueprint: Napalm', desc: 'Unlocks the Napalm evolution for Shark Fire.' },
    bp_evol_spread_buckshot: { name: 'Blueprint: Buckshot', desc: 'Unlocks the Buckshot evolution for the Chevron Fan.' },
    bp_evol_beam_arc: { name: 'Blueprint: Arc', desc: 'Unlocks the Arc evolution for the Emerald Prism Beam.' },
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
    rf_swap_quickdraw: { name: 'Swap Quickdraw', desc: 'Weapon swap ramp time halved.' },
    rf_wingman_sync: { name: 'Wingman Sync', desc: 'Wingman effectiveness +20%.' },
  } satisfies Record<RetrofitId, Entry>,

  sectors: {
    sec_1_emerald_foothills: { name: 'Emerald Foothills', desc: 'Sector 1. Tech level 1. Boss: S-1 Colossus.' },
  } satisfies Record<SectorId, Entry>,

  bosses: {
    boss_s1_colossus: {
      name: 'S-1 Colossus',
      desc: 'Four-turret land dreadnought. Strip the turrets, then the exposed core. 90 s timeout.',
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

  warnings: {
    sharedKeyboard2P: '2P ON ONE KEYBOARD: KEY GHOSTING MAY DROP INPUTS ON SOME BOARDS. A SECOND GAMEPAD IS RECOMMENDED.',
    memoryStorage: 'STORAGE UNAVAILABLE: PROGRESS WILL NOT BE SAVED THIS SESSION.',
    gamepadAudioUnlock: 'PRESS KEY / CLICK TO ENABLE AUDIO',
  } satisfies Record<string, string>,
};
