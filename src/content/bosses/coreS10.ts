// Fire Sharker — Core Sector 10 boss table (per-sector split of the Core V2 barrel; the S10 lane owns this file in Waves 2–3).
// Wave 2B (D-079 / D-080 / D-082 / D-084): rebuilt from scratch as the 3-FORM CRIMSON SOVEREIGN on Boss Rig v2 `forms[]`
// (31,200 HP shared across three sequential HP pools; only the final form's core ends the fight):
//   Form 0 (36.9 %) SCROLLING DREADNOUGHT FLAGSHIP — a 600 px three-section stratosphere flagship heaving bow-to-stern between
//     a low pass (bow siege lance in reach) and a high pass, root capped at 110 px so the bow never plunges onto the pilot's
//     safe zone. Four broadside batteries glide fore-and-aft on articulated deck gun-tracks (never static mounts), shutter-cycle
//     in diagonal pairs to armor the Bridge Tower and bridge two deck plasma arcs; the forward pair fences shots off the tower.
//     The prow lance fires a T5-tightened fixed-south rail, and each nacelle catapults Royal Guards until it is shot out.
//   Form 1 (35.3 %) PEELING AEGIS CORE — the carapace shatters into six orbiting Royal Prism satellites on a rotating
//     hexagonal ring (60° spacing on a 73 x 28 px orbit). Adjacent prisms carry the six hex `tethers[]` edges (a rotating
//     laser fence; breaking a prism snaps both of its edges) and ripple 2-hop refraction bursts around the ring, plus a
//     Threat-4 extra refraction volley.
//   Form 2 (27.8 %) SOVEREIGN ACE MECH — a rival ace on `duel_ai`: lagged strafe, telegraphed dashed feints, 36 t ×3 punish
//     windows, a 120° crescent blade sweep and bespoke MIRROR-SHOT volleys keyed to all five player planes. Two shot-blocking
//     wing-fins orbit the ace behind a royal guard tether; break both for the clean punish windows.
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_FAST_FX,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
} from '../../sim/constants';
import type { BossDef, BossPartDef, BossPartId, BossTrackPointDef, BossTetherAttackDef, EnemyAttackDef } from '../types';

const FULL_FIELD_FX = 92_160;
const FULL_COLUMN_FX = 69_120;

/* ------------------------------------------------------------------ */
/* Locked part ids (`BossPartId` and the S10 Crimson Sovereign rig)     */
/* ------------------------------------------------------------------ */

const FLAGSHIP_CORE_ID: BossPartId = 'boss_s10_crimson_sovereign_core';
const BROADSIDE_FL: BossPartId = 'boss_s10_broadside_fl';
const BROADSIDE_FR: BossPartId = 'boss_s10_broadside_fr';
const BROADSIDE_RL: BossPartId = 'boss_s10_broadside_rl';
const BROADSIDE_RR: BossPartId = 'boss_s10_broadside_rr';
const PROW_LANCE_ID: BossPartId = 'boss_s10_prow_lance';
const NACELLE_L_ID: BossPartId = 'boss_s10_nacelle_l';
const NACELLE_R_ID: BossPartId = 'boss_s10_nacelle_r';

const AEGIS_CORE_ID: BossPartId = 'boss_s10_aegis_core';
const PRISM_0: BossPartId = 'boss_s10_prism_0';
const PRISM_1: BossPartId = 'boss_s10_prism_1';
const PRISM_2: BossPartId = 'boss_s10_prism_2';
const PRISM_3: BossPartId = 'boss_s10_prism_3';
const PRISM_4: BossPartId = 'boss_s10_prism_4';
const PRISM_5: BossPartId = 'boss_s10_prism_5';

const ACE_CORE_ID: BossPartId = 'boss_s10_sovereign_ace';
const FIN_L_ID: BossPartId = 'boss_s10_ace_fin_l';
const FIN_R_ID: BossPartId = 'boss_s10_ace_fin_r';

const FORM0_HARDPOINT_IDS: readonly BossPartId[] = [BROADSIDE_FL, BROADSIDE_FR, BROADSIDE_RL, BROADSIDE_RR, PROW_LANCE_ID, NACELLE_L_ID, NACELLE_R_ID];
const PRISM_IDS: readonly BossPartId[] = [PRISM_0, PRISM_1, PRISM_2, PRISM_3, PRISM_4, PRISM_5];
const FIN_IDS: readonly BossPartId[] = [FIN_L_ID, FIN_R_ID];

/**
 * HP pool (`v07TtkEnvelope` pins S10 at 31_200 HP solo raw = 3_120_000 SubHp across every core and part, with a
 * 3.5 % bomb cap of 109_200): Form 0 36.9 % (1_152_000), Form 1 35.3 % (1_100_000), Form 2 27.8 % (868_000) — the
 * finale's weight sits in the prism cage and the rival duel rather than the scrolling flagship.
 * `maxHpSub` stays the core-only pool (Σ cores) as on every Core boss.
 */
const FLAGSHIP_CORE_HP_SUB = 330_000; // 3_300 HP
const LANCE_HP_SUB = 100_000; // 1_000 HP
const FORE_BROADSIDE_HP_SUB = 110_000; // 1_100 HP per forward battery
const AFT_BROADSIDE_HP_SUB = 120_000; // 1_200 HP per aft battery
const NACELLE_HP_SUB = 131_000; // 1_310 HP per pod
const AEGIS_CORE_HP_SUB = 452_000; // 4_520 HP
const PRISM_HP_SUB = 108_000; // 1_080 HP per satellite
const ACE_CORE_HP_SUB = 590_000; // 5_900 HP
const FIN_HP_SUB = 139_000; // 1_390 HP per wing-fin

/** D-084 T5: the prow rail telegraph tightens to 60 % from Threat 5 (never below the 24 t sim floor). */
const T5_TELEGRAPH = { bps: 6_000 } as const;

/* ------------------------------------------------------------------ */
/* Form 0 — flagship attacks                                           */
/* ------------------------------------------------------------------ */

/** Broadside battery: a 16-dir aimed triple diamond fan from the turret mounts. */
const BROADSIDE_FAN: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 120, rangeFx: FULL_FIELD_FX,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 3, spreadAng: 52, bulletRadiusFx: 448, grazeEligible: true,
};

/** Prow Siege Lance: a fixed-south rail lance down the flagship centerline (the hull holds while it charges). */
const PROW_RAIL_LANCE: EnemyAttackDef = {
  pattern: 'rail_line', cooldownTicks: 300, firstShotDelayTicks: 110, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: FULL_COLUMN_FX, telegraphTicks: 54, durationTicks: 30,
  threatTelegraph: T5_TELEGRAPH,
};

/** Prow sniper bolt: a single fast heavy needle at the nearest pilot between rail charges. */
const PROW_SNIPER_BOLT: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 220, firstShotDelayTicks: 230, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: true,
};

/** Bridge Tower curtain: a slow 7-orb core curtain poured down the mid-deck. */
const BRIDGE_CURTAIN: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 170, firstShotDelayTicks: 135, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 7, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true,
};

/** Bridge Tower lance fan: a rarer 5-way aimed diamond salvo from the flag bridge (the curtain is the main pour). */
const BRIDGE_LANCE_FAN: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 250, firstShotDelayTicks: 200, rangeFx: FULL_FIELD_FX,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true,
};

/* ------------------------------------------------------------------ */
/* D-084 T3: part-break revenge (Threat >= 3)                          */
/* ------------------------------------------------------------------ */

/** Broadside / nacelle break: a slow 6-orb shrapnel ring where the mount blew. */
const BREAK_SHRAPNEL_RING: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 0, firstShotDelayTicks: 0, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 6, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true,
};

/** Prism / wing-fin break: an 8-needle glass-shard star thrown from the shattered satellite. */
const BREAK_SHARD_STAR: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 0, firstShotDelayTicks: 0, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true,
};

/* ------------------------------------------------------------------ */
/* Form 0 — parts                                                      */
/* ------------------------------------------------------------------ */

/** Barbette column x (the flank gun-tracks ride the deck shoulders at ±54 px, matching the drawn barbettes). */
const GUN_TRACK_X_FX = 13_824;
/**
 * Articulated deck gun-tracks (relative to the flagship root): each battery glides fore-and-aft along its own
 * rail at 0.75 px/t, starting at the midpoint. At the 56 px high pass the aft pair uses only the
 * lower 16 px of its groove so even its highest gun centre clears the 28 px boss bar.
 */
const FORE_RAIL: readonly BossTrackPointDef[] = [{ xFx: -GUN_TRACK_X_FX, yFx: 4_608 }, { xFx: -GUN_TRACK_X_FX, yFx: 16_896 }];
const AFT_RAIL: readonly BossTrackPointDef[] = [{ xFx: -GUN_TRACK_X_FX, yFx: -7_168 }, { xFx: -GUN_TRACK_X_FX, yFx: -3_072 }];
const RAIL_SPEED_FX = 192;
const FORE_SOCKET_OFFSET_FX = 6_144; // 18 -> 42 px
const AFT_SOCKET_OFFSET_FX = 2_048; // -28 -> -20 px

/**
 * Broadside battery on an articulated deck rail (the port column glides fore, the starboard column aft, so the
 * deck visibly breathes). The diagonal pairs shutter-cycle as armor groups A / B; the forward pair also fences
 * shots off the Bridge Tower until it is broken.
 */
function broadside(
  id: BossPartId,
  offsetXFx: number,
  offsetYFx: number,
  firstShotDelayTicks: number,
  rail: readonly BossTrackPointDef[],
  trackOffsetFx: number,
  speedFx: number,
  maxHpSub: number,
  blocksShots: boolean,
): BossPartDef {
  const starboard = offsetXFx > 0;
  return {
    id, role: 'turret', armorGroup: 0, activeFromPhase: 0, maxHpSub, armorBps: 0,
    hitboxRadiusFx: 4_608, offsetXFx, offsetYFx, contactDamageSub: 200,
    scoreReward: 3, capacitorValue: 30_000, blocksShots,
    pose: {
      kind: 'track_path', offsetXFx: 0, offsetYFx: 0,
      points: starboard ? rail.map((p) => ({ xFx: -p.xFx, yFx: p.yFx })) : rail,
      speedFx, trackOffsetFx, oscillate: true,
    },
    attacks: [{ ...BROADSIDE_FAN, firstShotDelayTicks }],
    onBreakRevenge: { minThreatRank: 3, attack: BREAK_SHRAPNEL_RING },
  };
}

/**
 * At the high pass the 72 px pods span y 32..104, clear of the 28 px boss bar. The 50 px
 * lateral gap to each gun track clears the half-widths of the pod (22 px) and turret (26 px).
 */
const NACELLE_SOCKET_X_FX = 26_624; // 104 px
const NACELLE_SOCKET_Y_FX = 3_072; // 12 px

/** Armored catapult nacelle: launches Royal Guards from the flight deck while it lives. */
function nacelle(id: BossPartId, offsetXFx: number): BossPartDef {
  return {
    id, role: 'hardpoint', armorGroup: 0, activeFromPhase: 0, maxHpSub: NACELLE_HP_SUB, armorBps: 0,
    hitboxRadiusFx: 4_608, offsetXFx, offsetYFx: NACELLE_SOCKET_Y_FX, contactDamageSub: 200,
    scoreReward: 3, capacitorValue: 28_000,
    attacks: [],
    onBreakRevenge: { minThreatRank: 3, attack: BREAK_SHRAPNEL_RING },
  };
}

/** Form 0 deck plasma arc: each broadside pair is linked across the deck while both its batteries stand (T5 tightens 48 t -> 24 t). */
function deckArc(partAId: BossPartId, partBId: BossPartId, cooldownTicks: number): BossTetherAttackDef {
  return {
    partAId, partBId, damageSub: 150, widthFx: 1_280,
    telegraphTicks: 48, durationTicks: 60, cooldownTicks,
    threatTelegraph: { deltaTicks: 24 },
  };
}

/* ------------------------------------------------------------------ */
/* Form 1 — Peeling Aegis Core & Royal Prism satellites                */
/* ------------------------------------------------------------------ */

/**
 * Prism orbit: the satellites ride a 73 x 28 px ellipse about the aegis core (the hexagon's orbital plane seen
 * from the pilot's perspective). The 28 px semi-minor axis keeps every satellite's chase standpoint below the core:
 * a pilot tracking the top satellite holds at +17 px, never locked behind the 13 px core where no upward shot lands.
 */
const PRISM_ORBIT_RX_FX = 18_688;
const PRISM_ORBIT_RY_FX = 7_168;
/** One slow lap of the ring every 8 s (<= 0.95 px/t, so a lagging pilot still leads the satellites). */
const PRISM_ORBIT_PERIOD_TICKS = 480;

/** Aegis fan: a 5-way aimed diamond salvo from the reactor behind the shell. */
const AEGIS_FAN: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 170, firstShotDelayTicks: 60, rangeFx: FULL_FIELD_FX,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true,
};

/** Aegis spiral: a counter-rotating 3-orb trickle from the peeling core. */
const AEGIS_SPIRAL: EnemyAttackDef = {
  pattern: 'spiral', cooldownTicks: 70, firstShotDelayTicks: 95, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 3, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true,
  spiralAngPerTick: 12, spiralDir: -1,
};

/** Refraction hop: a 4-needle refracted shard burst thrown from one satellite (2 hops per 5 s cycle). */
const PRISM_REFRACTION_HOP: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 300, firstShotDelayTicks: 90, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 4, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true,
};

/** D-084 T4: an extra 8-needle refraction volley per satellite, exclusive to Threat 4+. */
const T4_REFRACTION_VOLLEY: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 300, firstShotDelayTicks: 0, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
  bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true,
  minThreatRank: 4,
};

/**
 * Royal Prism satellite `hop` (0..5) on its locked 68 px hexagon socket (the render rig fallback). Every prism
 * refracts a 4-needle burst twice per 5 s cycle; `hop` staggers each ring by 24 t so the burst ripples around the
 * ring (hop 1 at 90 t, hop 2 at 210 t, the T4 volley between them at 150 t).
 */
function prism(id: BossPartId, socketXFx: number, socketYFx: number, startAng: number, hop: number): BossPartDef {
  return {
    id, role: 'hardpoint', armorGroup: 0, activeFromPhase: 1, maxHpSub: PRISM_HP_SUB, armorBps: 0,
    hitboxRadiusFx: 3_584, offsetXFx: socketXFx, offsetYFx: socketYFx, contactDamageSub: 150,
    scoreReward: 3, capacitorValue: 26_000,
    pose: {
      kind: 'orbit', offsetXFx: socketXFx, offsetYFx: socketYFx,
      rxFx: PRISM_ORBIT_RX_FX, ryFx: PRISM_ORBIT_RY_FX, startAng, periodTicks: PRISM_ORBIT_PERIOD_TICKS, dir: 1,
    },
    attacks: [
      { ...PRISM_REFRACTION_HOP, firstShotDelayTicks: 90 + hop * 24 },
      { ...PRISM_REFRACTION_HOP, firstShotDelayTicks: 210 + hop * 24 },
      { ...T4_REFRACTION_VOLLEY, firstShotDelayTicks: 150 + hop * 24 },
    ],
    onBreakRevenge: { minThreatRank: 3, attack: BREAK_SHARD_STAR },
  };
}

/** One hexagon edge: a dual-source laser tether between two adjacent satellites (T5 tightens 48 t -> 24 t). */
function hexEdge(partAId: BossPartId, partBId: BossPartId, cooldownTicks: number): BossTetherAttackDef {
  return {
    partAId, partBId, damageSub: 150, widthFx: 1_280,
    telegraphTicks: 48, durationTicks: 60, cooldownTicks,
    threatTelegraph: { deltaTicks: 24 },
  };
}

/* ------------------------------------------------------------------ */
/* Form 2 — Sovereign Ace Mech (`duel_ai`)                             */
/* ------------------------------------------------------------------ */

/** Ace chin gun: a light 3-needle fan that always lands mid-strafe (100 t into every 288 t duel cycle). */
const ACE_CHIN_GUN: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 288, firstShotDelayTicks: 100, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 3, spreadAng: 40, bulletRadiusFx: 384, grazeEligible: true,
};

/** Crescent reach: the claw is a sword, not a rail — it only threatens the pilot inside 100 px of the slash point. */
const ACE_SLASH_REACH_FX = 25_600;
/** Duel clock: STRAFE 150 t + TELEGRAPH 42 t + DASH 24 t + PUNISH 36 t = the finisher lands on tick 252, then every 288 t (36 t crescent hold). */
const DUEL_CYCLE_TICKS = 288;
const DUEL_FINISHER_TICK = 252;

/**
 * DUEL CRESCENT: a triple-blade claw (3 blades 32° apart) that starts 170° counter-clockwise of the target and sweeps
 * a 120° arc clockwise through the pilot's bearing in 112 t (3 Angle1024 per tick: ~1 px/t of blade travel at the
 * 50 px post-dash standoff of a close-charging pilot, so even a strafing Torch pilot stays ahead of the edge).
 */
const ACE_CRESCENT: EnemyAttackDef = {
  pattern: 'beam', cooldownTicks: 0, firstShotDelayTicks: 0, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 3, spreadAng: 64, bulletRadiusFx: 768, grazeEligible: true,
  isBeam: true, bindToSource: false, beamLengthFx: ACE_SLASH_REACH_FX, telegraphTicks: 24, durationTicks: 112,
};

/**
 * D-084 T4: INTENSIFIED CRESCENT. Two shorter echo blades start 170° either side of the pilot's bearing on the duel
 * clock (armed on the finisher tick, 30 t telegraph) and sweep counter-clockwise at 2 Angle1024 per tick: the
 * clockwise claw and the counter-clockwise echo close on the pilot's bearing as a pincer inside 80 px of the slash
 * point. Never fires below Threat 4.
 */
const T4_ACE_CRESCENT_ECHO: EnemyAttackDef = {
  pattern: 'beam', cooldownTicks: DUEL_CYCLE_TICKS, firstShotDelayTicks: DUEL_FINISHER_TICK, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 2, spreadAng: 341, bulletRadiusFx: 768, grazeEligible: true,
  isBeam: true, bindToSource: false, beamLengthFx: 20_480, telegraphTicks: 30, durationTicks: 128,
  beamAngVelAng: -2, minThreatRank: 4,
};

/* MIRROR-SHOT volleys: the rival answers the LOCKED pilot with that plane's own signature pattern. */
/** Buckshot (`wpn_spread`): a 5-way diamond fan. */
const MIRROR_SPREAD: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 0, firstShotDelayTicks: 0, rangeFx: FULL_FIELD_FX,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true,
};

/** Iron Bastion (`wpn_flame`): a hard-hitting short-range breach flak cone (the shells burst out after 135 px). */
const MIRROR_FLAME: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 0, firstShotDelayTicks: 0, rangeFx: 34_560,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
  bulletCount: 3, spreadAng: 48, bulletRadiusFx: 640, grazeEligible: true,
};

/** Prism Lancer (`wpn_beam`): a telegraphed needle rail locked on the pilot's bearing. */
const MIRROR_BEAM: EnemyAttackDef = {
  pattern: 'beam', cooldownTicks: 0, firstShotDelayTicks: 0, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 768, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: FULL_COLUMN_FX, telegraphTicks: 30, durationTicks: 18,
};

/** Volt Wasp (`wpn_seeker`): a flanked non-homing wing-pod needle volley. */
const MIRROR_SEEKER: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 0, firstShotDelayTicks: 0, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
  bulletCount: 4, spreadAng: 64, bulletRadiusFx: 384, grazeEligible: true,
};

/** Cobalt Glaive (`wpn_chakram`): a diverging pair of returning boomerang blades. */
const MIRROR_CHAKRAM: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 0, firstShotDelayTicks: 0, rangeFx: FULL_FIELD_FX,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: 480,
  bulletCount: 2, spreadAng: 48, bulletRadiusFx: 640, grazeEligible: true,
  ordnanceKind: 'missile',
  returnAfterTicks: 28,
};

/** Dragon's Breath (`wpn_flamer`): a slow sweeping stream of fire orbs. */
const MIRROR_FLAMER: EnemyAttackDef = {
  pattern: 'spiral', cooldownTicks: 0, firstShotDelayTicks: 0, rangeFx: 61_440,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 3, spreadAng: 120, bulletRadiusFx: 640, grazeEligible: true,
  spiralAngPerTick: 11, spiralDir: 1,
};

/** Royal guard tether: a sweeping blade bar spun between the two wing-fins while both stand (T5: 44 t -> 24 t). */
const FIN_GUARD_TETHER: BossTetherAttackDef = {
  partAId: FIN_L_ID,
  partBId: FIN_R_ID,
  damageSub: 150,
  widthFx: 1_024,
  telegraphTicks: 44,
  durationTicks: 70,
  cooldownTicks: 260,
  threatTelegraph: { deltaTicks: 20 },
};

/** Wing-fin orbit: a tight 36 x 14 px ellipse around the ace, one lap every 2.5 s; the two fins ride opposite ends. */
const FIN_ORBIT_RX_FX = 9_216;
const FIN_ORBIT_RY_FX = 3_584;
const FIN_ORBIT_PERIOD_TICKS = 150;

/** D-084 T3: a slow 6-orb royal shard ring where a wing-fin shatters (gentler than the prism star: fins break at the wall). */
const FIN_BREAK_RING: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 0, firstShotDelayTicks: 0, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 6, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true,
};

/** Shot-blocking royal wing-fin on its locked socket (left: -36 px, right: +36 px). */
function fin(id: BossPartId, offsetXFx: number, startAng: 0 | 512): BossPartDef {
  return {
    id, role: 'hardpoint', armorGroup: 0, activeFromPhase: 2, maxHpSub: FIN_HP_SUB, armorBps: 0,
    hitboxRadiusFx: 3_328, offsetXFx, offsetYFx: -2_048, contactDamageSub: 200,
    scoreReward: 4, capacitorValue: 30_000, blocksShots: true,
    pose: {
      kind: 'orbit', offsetXFx, offsetYFx: -2_048,
      rxFx: FIN_ORBIT_RX_FX, ryFx: FIN_ORBIT_RY_FX, startAng, periodTicks: FIN_ORBIT_PERIOD_TICKS, dir: 1,
    },
    attacks: [],
    onBreakRevenge: { minThreatRank: 3, attack: FIN_BREAK_RING },
  };
}

/* ------------------------------------------------------------------ */
/* Sector 10 Final Boss: 3-FORM CRIMSON SOVEREIGN (31,200 HP)          */
/* ------------------------------------------------------------------ */
export const BOSS_S10_CRIMSON_SOVEREIGN: BossDef = {
  id: 'boss_s10_crimson_sovereign',
  layer: 'air',
  maxHpSub: 1_372_000, // core-only pool: 3_300 (Bridge Tower) + 4_520 (Aegis Core) + 5_900 (Sovereign Ace)
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 7_200, // (12, 110) s TTK ceiling (D-082): 120 s hard stop
  bombDamageCapSub: 109_200, // 3.5% of 31,200 HP across all three forms
  extendOnDefeat: false,
  // Fallback root motion (Form 1 also authors it per phase): a gentle mid-field patrol.
  motion: { kind: 'patrol_sine', amplitudeFx: 8_192, periodTicks: 420 },
  phaseTrigger: 'parts_destroyed',
  // No root hull box: every section owns its own contact circle (Bridge Tower r 17 px, Aegis Core r 13 px, Ace r 16 px),
  // so a Torch pilot holding the nacelle standoff line (root + 12 px) never scrapes an invisible center fuselage.
  entrySpeedFx: 384,
  hoverYFx: 28_160, // 110 px entry / low-pass ceiling: the bow never heaves past y 410 px into the pilot's safe zone
  contactDamageSub: 300,
  parts: [
    /* ---- Form 0: Scrolling Dreadnought Flagship ---- */
    {
      // Command Bridge Tower: x4 armored while any broadside battery / deck mount stands (armorGroup 0).
      id: FLAGSHIP_CORE_ID, role: 'core', armorGroup: 0, activeFromPhase: 0, maxHpSub: FLAGSHIP_CORE_HP_SUB, armorBps: 0,
      hitboxRadiusFx: 4_352, offsetXFx: 0, offsetYFx: -4_608, contactDamageSub: 300,
      scoreReward: 12, capacitorValue: 90_000,
      attacks: [],
    },
    broadside(BROADSIDE_FL, -13_824, 10_752, 120, FORE_RAIL, FORE_SOCKET_OFFSET_FX, RAIL_SPEED_FX, FORE_BROADSIDE_HP_SUB, true),
    broadside(BROADSIDE_FR, 13_824, 10_752, 195, FORE_RAIL, FORE_SOCKET_OFFSET_FX, -RAIL_SPEED_FX, FORE_BROADSIDE_HP_SUB, true),
    broadside(BROADSIDE_RL, -13_824, -5_120, 157, AFT_RAIL, AFT_SOCKET_OFFSET_FX, RAIL_SPEED_FX, AFT_BROADSIDE_HP_SUB, false),
    broadside(BROADSIDE_RR, 13_824, -5_120, 232, AFT_RAIL, AFT_SOCKET_OFFSET_FX, -RAIL_SPEED_FX, AFT_BROADSIDE_HP_SUB, false),
    {
      // Prow Siege Lance: the bow mount at +148 px, closest to the pilot.
      id: PROW_LANCE_ID, role: 'hardpoint', armorGroup: 0, activeFromPhase: 0, maxHpSub: LANCE_HP_SUB, armorBps: 0,
      hitboxRadiusFx: 3_584, offsetXFx: 0, offsetYFx: 37_888, contactDamageSub: 250,
      scoreReward: 4, capacitorValue: 34_000,
      attacks: [PROW_RAIL_LANCE, PROW_SNIPER_BOLT],
      onBreakRevenge: { minThreatRank: 3, attack: BREAK_SHRAPNEL_RING },
    },
    nacelle(NACELLE_L_ID, -NACELLE_SOCKET_X_FX),
    nacelle(NACELLE_R_ID, NACELLE_SOCKET_X_FX),
    /* ---- Form 1: Peeling Aegis Core + 6 Royal Prism satellites ---- */
    {
      // Peeling Aegis Core: x4 armored while any prism satellite stands (the shell peels as they break).
      id: AEGIS_CORE_ID, role: 'core', armorGroup: 0, activeFromPhase: 1, maxHpSub: AEGIS_CORE_HP_SUB, armorBps: 0,
      hitboxRadiusFx: 3_328, offsetXFx: 0, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 10, capacitorValue: 70_000,
      attacks: [],
    },
    prism(PRISM_0, 17_408, 0, 0, 0),
    prism(PRISM_1, 8_704, 15_104, 171, 1),
    prism(PRISM_2, -8_704, 15_104, 341, 2),
    prism(PRISM_3, -17_408, 0, 512, 3),
    prism(PRISM_4, -8_704, -15_104, 683, 4),
    prism(PRISM_5, 8_704, -15_104, 853, 5),
    /* ---- Form 2: Crimson Sovereign Rival Ace Mech ---- */
    {
      // Sovereign Ace: x4 armored while a wing-fin stands; `duel_ai` drives the root body.
      id: ACE_CORE_ID, role: 'core', armorGroup: 0, activeFromPhase: 2, maxHpSub: ACE_CORE_HP_SUB, armorBps: 0,
      hitboxRadiusFx: 4_096, offsetXFx: 0, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 12, capacitorValue: 90_000,
      attacks: [ACE_CHIN_GUN, T4_ACE_CRESCENT_ECHO],
    },
    fin(FIN_L_ID, -9_216, 512),
    fin(FIN_R_ID, 9_216, 0),
  ],
  phases: [
    {
      // Form 0 (phaseStart 0): Scroll Pass — the flagship heaves between a low pass (bow lance at 258 px, in every
      // pilot's reach) and a high pass (bow lance at 204 px; the nacelles sit at 68 px), at 1 px/t, so the
      // deck is stripped bow-to-stern. The root never comes down past 110 px: the 300 px bow section bottoms out
      // at 410 px instead of plunging to 466 px over the pilot's safe zone.
      hpThresholdBps: 10_000,
      motion: {
        kind: 'waypoints',
        points: [
          { xFx: 34_560, yFx: 28_160, dwellTicks: 150 }, // (135, 110) low pass
          { xFx: 35_840, yFx: 14_336, dwellTicks: 180 }, // (140, 56) high pass
          { xFx: 33_280, yFx: 28_160, dwellTicks: 150 }, // (130, 110) low pass
          { xFx: 34_560, yFx: 14_336, dwellTicks: 180 }, // (135, 56) high pass
        ],
        speedFx: 256,
      },
      // Armor groups: the diagonal battery pairs alternate opening (dead-group bypass opens the survivors for good).
      partShutterCycle: { groupA: [BROADSIDE_FL, BROADSIDE_RR], groupB: [BROADSIDE_FR, BROADSIDE_RL], periodTicks: 150 },
      coreAttacks: [BRIDGE_CURTAIN, BRIDGE_LANCE_FAN],
      activePartIds: FORM0_HARDPOINT_IDS,
      spawnEvents: [],
      // Deck plasma arcs: each broadside pair is bridged across the deck while both batteries stand, so every
      // broken battery snaps its arc (the forward pair is also the shot fence over the Bridge Tower).
      tethers: [
        deckArc(BROADSIDE_FL, BROADSIDE_FR, 300),
        deckArc(BROADSIDE_RL, BROADSIDE_RR, 360),
      ],
      // Flight-deck catapults: each nacelle launches a Royal Guard every 5 s until it is shot out.
      summons: [
        { enemyId: 'enemy_sovereign_royal_guard', count: 1, path: 'dive', hpScaleBps: 10_000,
          intervalTicks: 300, initialDelayTicks: 120, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: NACELLE_L_ID, spawnFromPart: true },
        { enemyId: 'enemy_sovereign_royal_guard', count: 1, path: 'dive', hpScaleBps: 10_000,
          intervalTicks: 300, initialDelayTicks: 270, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: NACELLE_R_ID, spawnFromPart: true },
      ],
    },
    {
      // Form 1 (phaseStart 1): Prism Cage — the hexagon patrols the mid-field while its six tether edges ignite in
      // sequence (a laser fence drawing around the ring) and the satellites ripple refraction bursts.
      hpThresholdBps: 6_500,
      motion: { kind: 'patrol_sine', amplitudeFx: 8_192, periodTicks: 420 },
      coreAttacks: [AEGIS_FAN, AEGIS_SPIRAL],
      activePartIds: PRISM_IDS,
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
      ],
      tethers: [
        hexEdge(PRISM_0, PRISM_1, 330),
        hexEdge(PRISM_1, PRISM_2, 350),
        hexEdge(PRISM_2, PRISM_3, 370),
        hexEdge(PRISM_3, PRISM_4, 390),
        hexEdge(PRISM_4, PRISM_5, 410),
        hexEdge(PRISM_5, PRISM_0, 430),
      ],
    },
    {
      // Form 2 (phaseStart 2): Sovereign Duel — the ace shadows the pilot's position 24 t ago, then telegraphed dashes
      // (every 3rd a 33.75° feint), a 36 t ×3 punish window (bait the feint and the payoff is a third of a form),
      // the crescent claw + mirror shot, and back to the strafe.
      hpThresholdBps: 3_000,
      coreAttacks: [],
      activePartIds: FIN_IDS,
      spawnEvents: [],
      tetherAttack: FIN_GUARD_TETHER,
      duel: {
        strafeSpeedFx: 384,
        lagTicks: 24,
        hoverYFx: 22_016, // 86 px duel line
        strafeTicks: 150,
        telegraphTicks: 42,
        dashSpeedFx: 1_024,
        dashTicks: 24, // 96 px along the locked line: the slash point lands ~90 px short of a mid-field pilot
        feintEvery: 3,
        feintAngleAng: 96,
        punishTicks: 36,
        punishDamageMult: 3,
        crescent: ACE_CRESCENT,
        mirrorShots: {
          wpn_spread: MIRROR_SPREAD,
          wpn_flame: MIRROR_FLAME,
          wpn_beam: MIRROR_BEAM,
          wpn_seeker: MIRROR_SEEKER,
          wpn_flamer: MIRROR_FLAMER,
          wpn_chakram: MIRROR_CHAKRAM,
        },
        threatTelegraph: { deltaTicks: 18 }, // D-084 T5: dash telegraph 42 t -> 24 t
      },
    },
  ],
  // (c) Sequential forms: each form owns exactly one phase and its own part set; the spent form's parts leave with it.
  forms: [
    { phaseCount: 1, partIds: [FLAGSHIP_CORE_ID, ...FORM0_HARDPOINT_IDS], label: 'Stratosphere Dreadnought' },
    { phaseCount: 1, partIds: [AEGIS_CORE_ID, ...PRISM_IDS], label: 'Peeling Aegis Core' },
    { phaseCount: 1, partIds: [ACE_CORE_ID, ...FIN_IDS], label: 'Sovereign Ace' },
  ],
  pointBlankHazard: null,
  scoreReward: 30,
  timeoutScoreReward: 15,
  fullDismantleBonusScore: 15,
  phaseAddScoreCap: 6,
  antiSlop: {
    signature: 'three_form_dreadnought_prism_rival_duel',
    silhouetteShifts: ['form_swap', 'shed_armor'],
    consequences: {
      [BROADSIDE_FL]: ['armor_shell', 'guard', 'tether', 'shot_block'],
      [BROADSIDE_FR]: ['armor_shell', 'guard', 'tether', 'shot_block'],
      [BROADSIDE_RL]: ['armor_shell', 'guard', 'tether'],
      [BROADSIDE_RR]: ['armor_shell', 'guard', 'tether'],
      [PROW_LANCE_ID]: ['spotlight', 'guard'],
      [NACELLE_L_ID]: ['summon', 'guard'],
      [NACELLE_R_ID]: ['summon', 'guard'],
      [PRISM_0]: ['orbiter', 'prism_link', 'tether', 'guard'],
      [PRISM_1]: ['orbiter', 'prism_link', 'tether', 'guard'],
      [PRISM_2]: ['orbiter', 'prism_link', 'tether', 'guard'],
      [PRISM_3]: ['orbiter', 'prism_link', 'tether', 'guard'],
      [PRISM_4]: ['orbiter', 'prism_link', 'tether', 'guard'],
      [PRISM_5]: ['orbiter', 'prism_link', 'tether', 'guard'],
      [FIN_L_ID]: ['orbiter', 'shot_block', 'tether', 'guard'],
      [FIN_R_ID]: ['orbiter', 'shot_block', 'tether', 'guard'],
    },
    origins: ['hull_center', 'part', 'tether', 'summon', 'locked_past_position'],
  },
};
