// Fire Sharker v0.1 — English UI string table (names + short tactical descriptions).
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
      desc: 'Fastest chassis. +15% capacitor recharge. No extra ordnance.',
    },
    chassis_gunship: {
      name: 'Ironclad',
      desc: 'Slowest chassis. 3 starting bombs, 6 max. Built for bomb-centric runs.',
    },
    chassis_phantom: {
      name: 'Phantom Experimental',
      desc: 'Fast chassis with a 10-tick swap ramp. Experimental: a hard loadout lock applies.',
    },
  } satisfies Record<AirframeId, Entry>,

  weapons: {
    wpn_beam: {
      name: 'Emerald Twin Helical',
      desc: 'Twin helical bolts, 12 shots/s. 240/360/480/600 DPS. Full damage at any range (360 px).',
    },
    wpn_flame: {
      name: 'Shark Fire Tapered Plumes',
      desc: 'Tapered plume, 15 shots/s. 210/300/420/510 DPS. Short range (151 px), wide coverage.',
    },
    wpn_spread: {
      name: 'Cyan Chevron Fan',
      desc: 'Chevron fan, 10 shots/s. 260-660 DPS point blank, 120-360 at range. 75% damage past 240 px.',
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
      desc: 'Helical bolts pierce through 2 extra targets at full damage.',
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
      desc: 'Shield Core. +25% charge HP. Prototype: +1 max charge but -40% recharge rate.',
    },
    mod_wing_point_defense: {
      name: 'Point Defense',
      desc: 'Wingman. Autocannon intercepts destructible ordnance only (80 px, 45 t cooldown).',
    },
    mod_ord_salvage_emp: {
      name: 'Salvage EMP',
      desc: 'Ordnance. EMP clears up to 50 standard bullets. Prototype: boss bomb damage capped at 60%.',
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
    bp_evol_beam_arc: { name: 'Blueprint: Arc', desc: 'Unlocks the Arc evolution for the Twin Helical.' },
  } satisfies Record<BlueprintId, Entry>,

  retrofits: {
    rf_armor_breaker: { name: 'Armor Breaker', desc: '+20% damage against armored targets.' },
    rf_medal_magnet: { name: 'Medal Magnet', desc: '+150% pickup radius. Medals fly to you.' },
    rf_graze_overcharge: { name: 'Graze Overcharge', desc: '+25% capacitor gauge from every graze.' },
    rf_bomb_shrapnel: { name: 'Bomb Shrapnel', desc: 'Bombs scatter 8 shrapnel at 25% damage each.' },
    rf_graze_radar: { name: 'Graze Radar', desc: '+125% graze radius. Easier grazes, more capacitor.' },
    rf_flame_cinder_burst: { name: 'Cinder Burst', desc: 'Shark Fire: +15% damage.' },
    rf_spread_choke: { name: 'Choke', desc: 'Chevron Fan: +15% damage.' },
    rf_beam_harmonic: { name: 'Harmonic', desc: 'Twin Helical: +15% damage.' },
    rf_swap_shockwave: { name: 'Swap Shockwave', desc: 'Swapping weapons emits a 50 px shockwave (15 HP).' },
    rf_swap_quickdraw: { name: 'Swap Quickdraw', desc: 'Weapon swap ramp time halved.' },
    rf_wingman_sync: { name: 'Wingman Sync', desc: 'Wingman effectiveness +20%.' },
  } satisfies Record<RetrofitId, Entry>,

  sectors: {
    sec_1_emerald_foothills: { name: 'Emerald Foothills', desc: 'Sector 1. Tech tier 1. Boss: S-1 Colossus.' },
    sec_2_test_fixture: { name: 'Test Fixture', desc: 'Internal test sector. Not part of the campaign.' },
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
    capacitor: 'CAPACITOR',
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
    tier: 'TIER',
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
    gamepadAudioUnlock: 'PRESS ANY GAMEPAD BUTTON TO ENABLE AUDIO.',
  } satisfies Record<string, string>,
};
