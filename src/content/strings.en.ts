// Fire Sharker v0.2 — English UI string table (names + short tactical descriptions).
// Pure data: no DOM globals, no logic. Keys mirror the content ids in ./types.

import type { BossId, SectorId, WeaponId } from './types';

interface Entry {
  readonly name: string;
  readonly desc: string;
}

export const STRINGS_EN = {
  weapons: {
    wpn_beam: {
      name: 'Emerald Prism Laser',
      desc: 'Supersonic 14 px/t hollow-rail laser (1–5 lanes, infinite non-boss core pierce, 0% falloff, 194–1,078 DPS). Precision Dodge (FOCUS) never narrows the lanes.',
    },
    wpn_flame: {
      name: 'Breach Flak Cannon',
      desc: 'Heavy close-quarters flak howitzer hard-capped at 150–180 px (3–9 shells, 1–4 pierce, 264–1,545 close DPS, 80% edge falloff). Airburst Wall widens the focused arc 35% and strips 35% stage armor without extending range.',
    },
    wpn_spread: {
      name: 'Cyan Storm Fan',
      desc: '3-class ballistic fan (3–17 shots across a 12°–57° fan, Lv 1–6, 230–1,423 DPS, every pellet >= 0.90x center damage). With Choke, FOCUS narrows the fan at any range.',
    },
    wpn_seeker: {
      name: 'Volt Wing-Pods',
      desc: 'Hull twin cannon plus 1–4 trailing swivel wing-pods (240–1,200 DPS, 0% falloff, 360 px reach). Focus locks pod formation for micro-dodging. NO BOMB BAY (0/0): bomb pickups convert to Score & Capacitor.',
    },
    wpn_flamer: {
      name: 'Fire Shark Flamer',
      desc: '1989 scarlet inferno: static center flames + 120° continuous counter-sweeping flanks (3–6 streams, 219–1,366 DPS). Precision Dodge (FOCUS) never compresses the sweep.',
    },
    wpn_chakram: {
      name: 'Kinetic Chakram',
      desc: 'One-pass piercing boomerang blades (1–6 discs, 180–1,056 cold / 248–1,452 max Tempo DPS, 45% outbound / 55% return). Blades return straight to your apex position; catch core blades within 18 px to stack Kinetic Tempo (up to +25% dmg, +10% rate, +20% speed for 2 s) + Capacitor & Score; dropped cores lose Tempo.',
    },
  } satisfies Record<WeaponId, Entry>,

  sectors: {
    sec_1_emerald_foothills: { name: 'Emerald Foothills', desc: 'Sector 1. Act I. Boss: S-1 Colossus.' },
    sec_2_azure_armada: { name: 'Azure Armada', desc: 'Sector 2. Act I. Boss: S-2 Dreadnought Battleship.' },
    sec_3_foundry_rail: { name: 'Foundry Rail Corridor', desc: 'Sector 3. Act II. Boss: S-3 Armored Rail-Fortress.' },
    sec_4_scorched_dune: { name: 'Scorched Dune Bastion', desc: 'Sector 4. Act II. Boss: S-4 Twin-Hull Leviathan.' },
    sec_5_frostbound_perimeter: { name: 'Frostbound Perimeter', desc: 'Sector 5. Act III. Boss: S-5 Cryo-Carrier Vanguard.' },
    sec_6_sky_citadel: { name: 'Sky Citadel "Otakebi"', desc: 'Sector 6. Act III. Boss: S-6 Airborne Otakebi.' },
    sec_7_volcanic_caldera: { name: 'Volcanic Caldera', desc: 'Sector 7. Act IV. Boss: S-7 Obsidian Ouroboros.' },
    sec_8_tempest_trench: { name: 'Tempest Trench', desc: 'Sector 8. Act IV. Boss: S-8 Tempest Maw.' },
    sec_9_iron_bastion: { name: 'Iron Bastion', desc: 'Sector 9. Act V. Boss: S-9 The Gatekeeper.' },
    sec_10_apex_overlord: { name: 'Apex Overlord', desc: 'Sector 10. Act V Finale. Boss: S-10 Crimson Sovereign.' },
  } satisfies Record<SectorId, Entry>,

  bosses: {
    boss_s1_colossus: {
      name: 'S-1 Colossus',
      desc: 'Dual-body siege tractor: counter-phased shot-blocking plows guard the boiler while a peeking rear ammo tender feeds rockets and detaches onto an independent flanking rail sweep in Phase 2.',
    },
    boss_s2_dreadnought: {
      name: 'S-2 Dreadnought',
      desc: 'Turning naval flagship: opens bow-on behind shot-blocking glacis turrets and deck catapults, then pivots 90° into starboard and port broadsides with linked arc tethers and braking torpedoes.',
    },
    boss_s3_rail_fortress: {
      name: 'S-3 Rail-Fortress',
      desc: 'Articulated four-car curving siege train: a shot-blocking lead prow, slag crucible wagon, blast-shuttered railgun car and caboose coupler race twin switch rails powering cross-track arc tethers.',
    },
    boss_s4_twin_leviathan: {
      name: 'S-4 Twin-Hull Leviathan',
      desc: 'Asymmetric Hammer and Harpoon desert sand-sharks: a burrowing prow-jaw bruiser paired with a flanking boomerang-harpoon sniper that breaks formation in Phase 2 and enrages on partner death.',
    },
    boss_s5_cryo_carrier: {
      name: 'S-5 Cryo-Carrier',
      desc: 'Grounded cryo spire ringed by three orbiting shot-blocking frost mirrors that regrow while the Cryo-Pump stands, a counter-lance emitter firing down open windows and a blizzard turbine.',
    },
    boss_s6_otakebi: {
      name: 'S-6 Airborne Otakebi',
      desc: 'Three-body transforming sky-fortress: twin wing-drones detach into flanking pincer orbits in Phase 2 before the central fuselage folds into a supersonic interceptor overtaking from below in Phase 3.',
    },
    boss_s7_magma_behemoth: {
      name: 'S-7 Obsidian Ouroboros',
      desc: 'Articulated caldera drill-wyrm: one armored drill head, eight shutter-cycled basalt segments and a tail stinger that burrow and breach on a shared dive cycle.',
    },
    boss_s8_storm_kraken: {
      name: 'S-8 Tempest Maw',
      desc: 'Abyssal mechanical kraken: lasher, grappler and siphon tentacles hurl brine needles, grip storm mines and dive on sonar warnings into the Maelstrom Eye.',
    },
    boss_s9_aegis_monolith: {
      name: 'S-9 The Gatekeeper',
      desc: 'Arena-spanning modular rail bastion: three shot-blocking portcullis leaves armor the Piston Reactor Vault while friendly-fire spotlight rails and trench carriages sweep sliding blast walls.',
    },
    boss_s10_crimson_sovereign: {
      name: 'S-10 Crimson Sovereign',
      desc: 'Three-form stratosphere flagship: strip the broadside dreadnought, shatter the six-Royal-Prism Aegis ring, then duel the Sovereign Ace and its two shot-blocking wing-fins.',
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
    player1: '1P',
    player2: '2P',
    ready: 'READY',
    stageClear: 'SECTOR CLEAR',
    extend: 'EXTEND',
    shieldLost: 'SHIELD DOWN',
    shieldReady: 'SHIELD READY',
  } satisfies Record<string, string>,

  pause: {
    title: 'PAUSED',
    resume: 'RESUME',
    restart: 'RESTART SORTIE',
    options: 'OPTIONS',
    controls: 'CONTROLS',
    loadout: 'LOADOUT',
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
    noHitBonus: 'NO-HIT BONUS',
    grazeCount: 'GRAZES',
    maxChain: 'MAX CHAIN',
    bombsUsed: 'BOMBS USED',
    fullDismantleBonus: 'FULL DISMANTLE BONUS',
    continue: 'CONTINUE',
    retrySector: 'RETRY SECTOR',
  } satisfies Record<string, string>,

  warnings: {
    sharedKeyboard2P: '2P ON ONE KEYBOARD: KEY GHOSTING MAY DROP INPUTS ON SOME BOARDS. A SECOND GAMEPAD IS RECOMMENDED.',
    memoryStorage: 'STORAGE UNAVAILABLE: PROGRESS WILL NOT BE SAVED THIS SESSION.',
    gamepadAudioUnlock: 'PRESS KEY / CLICK TO ENABLE AUDIO',
  } satisfies Record<string, string>,

  bossSubtitles: {
    boss_s1_colossus: 'SIEGE TRACTOR & AMMO TENDER',
    boss_s2_dreadnought: 'BROADSIDE NAVAL FLAGSHIP',
    boss_s3_rail_fortress: 'ARTICULATED 4-CAR SIEGE TRAIN',
    boss_s4_twin_leviathan: 'HAMMER & HARPOON SAND-SHARKS',
    boss_s5_cryo_carrier: 'FROST-MIRROR CRYO SPIRE',
    boss_s6_otakebi: 'TRANSFORMING SKY-FORTRESS',
    boss_s7_magma_behemoth: 'S-7 OBSIDIAN OUROBOROS',
    boss_s8_storm_kraken: 'S-8 TEMPEST MAW',
    boss_s9_aegis_monolith: 'S-9 THE GATEKEEPER',
    boss_s10_crimson_sovereign: 'S-10 CRIMSON SOVEREIGN',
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

  // Roster v2 Threat 36-badge grid (6 aircraft x Threat Ranks 0..5 = 36 cells; one full-campaign clear per cell).
  threatBadges: {
    title: 'THREAT CLEAR BADGES',
    subtitle: 'FULL-CAMPAIGN CLEARS PER AIRCRAFT',
    grid: '6 AIRCRAFT x 6 THREAT RANKS',
    badgeCount: 'BADGES',
    badgeCountOf: '/36',
    empty: 'NO THREAT CLEARS ON RECORD',
    emptyHint: 'Beat the final boss on any Threat Rank to light your first badge.',
    locked: 'THREAT RANKS LOCKED',
    lockedHint: 'Defeat S-10 Crimson Sovereign to unlock Threat Rank selection.',
    legend: 'Each cell is one aircraft at one Threat Rank. Clearing rank K lights ranks 0 to K.',
    highestRank: 'HIGHEST CLEARED',
    threatSelect: 'SELECT THREAT RANK',
    threatSelectHint: 'Higher ranks add boss HP, bullet speed and shorter attack cooldowns.',
    narrowOffers: '2-card module offers',
    revenge: 'Revenge bullets',
  } satisfies Record<string, string>,
};
