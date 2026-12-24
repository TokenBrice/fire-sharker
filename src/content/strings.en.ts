// Fire Sharker v0.2 — English UI string table (names + short tactical descriptions).
// Pure data: no DOM globals, no logic. Keys mirror the content ids in ./types.

import type { BossId, SectorId, WeaponId } from './types';
import { DOCTRINE_KIT_ORDER, DOCTRINE_KITS, type DoctrineKitId } from './doctrineKits';
import type { ThreatRank } from './threatRanks';
import { WEAPON_PLANE_ORDER, WEAPON_PLANES } from './weaponPlanes';

interface Entry {
  readonly name: string;
  readonly desc: string;
}

export const STRINGS_EN = {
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
      desc: 'Supersonic 14 px/t hollow-rail laser (1–5 lanes, infinite non-boss core pierce, 0% falloff, 194–1,078 DPS). Precision Dodge (FOCUS) never narrows the lanes.',
    },
    wpn_flame: {
      name: 'Breach Flak Cannon',
      desc: 'Heavy close-quarters flak howitzer hard-capped at 115–180 px (3–9 shells, 1–4 pierce, 300–1,755 close DPS, 80% edge falloff). Base FOCUS keeps the cone wide; Shaped Charge tightens the cone and strips 35% stage armor without extending range.',
    },
    wpn_spread: {
      name: 'Cyan Storm Fan',
      desc: '3-class ballistic fan (3–17 shots across a 15°–57° fan, Lv 1–6, 230–1,423 DPS, every pellet >= 0.90x center damage). With Choke, FOCUS narrows the fan at any range.',
    },
    wpn_seeker: {
      name: 'Volt Wing-Pods',
      desc: 'Hull twin cannon plus 1–4 trailing swivel wing-pods (204–1,170 DPS, 0% falloff, 360 px reach). Focus locks pod formation for micro-dodging. NO BOMB BAY (0/0): bomb pickups convert to Score & Capacitor.',
    },
    wpn_flamer: {
      name: 'Fire Shark Flamer',
      desc: '1989 scarlet inferno: static center flames + 120° continuous counter-sweeping flanks (3–6 streams, 219–1,366 DPS). Precision Dodge (FOCUS) never compresses the sweep.',
    },
    wpn_chakram: {
      name: 'Kinetic Chakram',
      desc: 'One-pass piercing boomerang blades (1–6 discs, 180–1,056 cold / 248–1,452 max Tempo DPS, 45% outbound / 55% return). Returning blades rebound ±28 px off-axis leading your strafe; catch core blades to stack Kinetic Tempo (up to +25% dmg, +10% rate, +20% speed) + Capacitor & Score; dropped cores lose Tempo.',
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

  // v0.7 pure-arcade Score Debrief (Arcade Pure pays Score only).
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
    scoreOnly: 'Arcade Pure pays Score only. No Refit Bays, no Overhauls, no Modules.',
    continue: 'CONTINUE',
    retrySector: 'RETRY SECTOR',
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
    doctrineKitHint: 'Curated 5-Overhaul / 6-Module preset injected at tick 0 (0 launch modals).',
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

  // v0.7 Refit Bay (per-pilot stepper: Overhaul -> Module -> Crate Module; a 7th Module enters an inline SWAP, a new Active replaces the held one).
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
    swapPrompt: 'All 6 Module Bays are equipped. Pick an installed module to remove.',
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

  // v0.7 Doctrine Kits — 15 curated family presets (5 planes x 3 Overhaul families), in `DOCTRINE_KIT_ORDER`.
  doctrineKits: Object.fromEntries(
    DOCTRINE_KIT_ORDER.map((id) => [
      id,
      { name: DOCTRINE_KITS[id].name, desc: `${DOCTRINE_KITS[id].tagline} (${WEAPON_PLANES[DOCTRINE_KITS[id].weaponId].callsign})` },
    ]),
  ) as Record<DoctrineKitId, Entry>,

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

  sectorActs: {
    sec_1_emerald_foothills: 'ACT I // SECTOR 01',
    sec_2_azure_armada: 'ACT I // SECTOR 02',
    sec_3_foundry_rail: 'ACT II // SECTOR 03',
    sec_4_scorched_dune: 'ACT II // SECTOR 04',
    sec_5_frostbound_perimeter: 'ACT III // SECTOR 05',
    sec_6_sky_citadel: 'ACT III // SECTOR 06',
    sec_7_volcanic_caldera: 'ACT IV // SECTOR 07',
    sec_8_tempest_trench: 'ACT IV // SECTOR 08',
    sec_9_iron_bastion: 'ACT V // SECTOR 09',
    sec_10_apex_overlord: 'ACT V // SECTOR 10',
  } satisfies Record<SectorId, string>,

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
    sec_7_volcanic_caldera: 'CALDERA SIEGE GUNSHIP',
    sec_8_tempest_trench: 'TEMPEST FLAGSHIP CRUISER',
    sec_9_iron_bastion: 'BASTION ARMORED RAIL TRAIN',
    sec_10_apex_overlord: 'SOVEREIGN ESCORT FRIGATE',
  } satisfies Record<SectorId, string>,
};
