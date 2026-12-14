// Fire Sharker — Core Sector 5 boss table (per-sector split of the Core V2 barrel; the S5 lane owns this file in Waves 2–3).
// Rebuilt in Core V2 Wave 3 (D-079 / D-080 / D-083 / D-084) as the CRYO SPIRE on Boss Rig v2 — a grounded reactor spire
// ringed by three orbiting shot-blocking Frost Mirrors, a Cryo-Pump that regrows them, a Blizzard Turbine and a Window
// Counter-Lance Emitter that answers every open firing window ("the window shoots back"):
//   P1 (100–65%) Frost-Mirror Ring — one revolution every 205 t; each mirror flashes a refracted glint as it sweeps the
//     bottom window, the inner Counter-Lance ring turns AGAINST the mirrors and answers with a telegraphed frost lance and
//     cryo_zone chill patches, and every shattered mirror regrows 9 s later while the Cryo-Pump (pylon_l) lives.
//   P2 (65–30%)  Cryo Gale — the Blizzard Turbine (pylon_r) spawns LIVE with the phase; alternating arctic crosswinds
//     (<= 80 fx/t, 54 t telegraph) push its drifting cryo-mine drones across the lane, the turbine <-> counter-lance
//     tether sweeps the right flank and the T4 crossfire arms.
//   P3 (30–0%)   Blizzard Overdrive — faster alternating gusts, radial frost-burst spirals and the triple T4 crossfire while
//     the stripped spire melts down.
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
} from '../../sim/constants';
import type {
  BossDef,
  BossPartDef,
  BossPartId,
  BossTetherAttackDef,
  BossTrackPointDef,
  BossWindEventDef,
  EnemyAttackDef,
} from '../types';

/* ------------------------------------------------------------------ */
/* Part ids (locked: `BossPartId` and the S5 render rig)                */
/* ------------------------------------------------------------------ */

const CORE_ID: BossPartId = 'boss_s5_cryo_carrier_core';
const MIRROR_FL: BossPartId = 'boss_s5_cryo_carrier_turret_fl';
const MIRROR_FR: BossPartId = 'boss_s5_cryo_carrier_turret_fr';
const MIRROR_RL: BossPartId = 'boss_s5_cryo_carrier_turret_rl';
const COUNTER_LANCE_ID: BossPartId = 'boss_s5_cryo_carrier_turret_rr';
const PUMP_ID: BossPartId = 'boss_s5_cryo_carrier_pylon_l';
const TURBINE_ID: BossPartId = 'boss_s5_cryo_carrier_pylon_r';
const ALL_HARDPOINT_IDS: readonly BossPartId[] = [MIRROR_FL, MIRROR_FR, MIRROR_RL, COUNTER_LANCE_ID, PUMP_ID, TURBINE_ID];
/** Phase 1 live parts: the ring and the Cryo-Pump (the Blizzard Turbine is staged to Phase 2). */
const P1_HARDPOINT_IDS: readonly BossPartId[] = [MIRROR_FL, MIRROR_FR, MIRROR_RL, COUNTER_LANCE_ID, PUMP_ID];

/**
 * HP pool (the v0.7 TTK envelope pins S5 at 20_400 HP solo raw = 2_040_000 SubHp with a 3.5 % bomb cap of 71_400):
 * the reactor keeps the legacy 11_600 HP core-only pool, each frost mirror and the counter-lance emitter carry 1_400 HP,
 * the Cryo-Pump is the softest hardpoint at 1_300 HP (the snipe-first key to the ring) and the Blizzard Turbine the
 * sturdiest at 1_900 HP. A regrown mirror returns at 65 % (910 HP), so re-shattering one is never a second slog.
 */
const CORE_HP_SUB = 1_160_000; // 11_600 HP
const MIRROR_HP_SUB = 140_000; // 1_400 HP per frost mirror
const COUNTER_LANCE_HP_SUB = 140_000; // 1_400 HP
const PUMP_HP_SUB = 130_000; // 1_300 HP
const TURBINE_HP_SUB = 190_000; // 1_900 HP

/**
 * Frost-mirror ring: 56 px about the spire, one revolution every 205 t (≈ 5 Angle1024 per tick). The three mirrors sit a
 * third of a ring apart, so the firing windows rotate: a mirror covers the spire column only while it sweeps the bottom arc.
 * The Counter-Lance Emitter rides the inner 44 px ring (start angle 170) at the same angular speed but the OPPOSITE
 * direction (Wave 3F), so it meets every mirror head-on twice per lap: the window it defends alternates instead of
 * riding one fixed gap, and the inner ring visibly counter-rotates against the mirrors.
 * Mirrors and emitter share the reactor's armor group: the spire is x4 armored until the whole ring is down, and a
 * mirror the Cryo-Pump regrows re-armors it — so the pump, not the mirrors, is the real key to the core.
 */
const RING_RADIUS_FX = 14_336; // 56 px
const RING_PERIOD_TICKS = 205;
const EMITTER_RADIUS_FX = 11_264; // 44 px
const EMITTER_START_ANG = 170;

/**
 * Ring-clock alignment. The orbit reads `elapsedTicks` (one behind the AI tick), so a mirror starting at `startAng`
 * first reaches the bottom of its ring (Angle1024 256) on AI tick 52 / 189 / 121 (start angles 0 / 341 / 682).
 * Every ring attack re-arms on the 205 t period, so each volley stays locked to the bottom pass (the Threat cooldown
 * scaling only quickens the cadence from there).
 */
const GLINT_TICK_FL = 52;
const GLINT_TICK_FR = 189;
const GLINT_TICK_RL = 121;
/** The emitter opens its lance telegraph 54 t (its authored warning) before its bottom pass, so the lance goes live in the window. */
const LANCE_TELEGRAPH_TICKS = 54;
/**
 * Counter-rotating from 170 (≈ 5 Angle1024 per tick backward), the emitter first reaches the bottom (256) on AI tick
 * 188, then every 205 t. Its lance telegraph opens 54 t earlier (tick 134), while the emitter is still on the left
 * flank, and the live lance lands exactly on the bottom pass (188, 393, 598, ...) — the same lock the co-rotating
 * ring had on tick 223, re-derived for the reversed direction.
 */
const LANCE_FIRST_SHOT_TICK = 134;

/** Wing pylons hang off two fold-rail shoulders 68 px out and 20 px below the spire axis, canted 22.5° up and outward. */
const WING_X_FX = 17_408; // 68 px
const WING_Y_FX = 5_120; // 20 px
/** Folded (swept aft / down) end of each wing rail: 58 px out, 31 px down, still clear of the 56 px mirror ring. */
const WING_FOLD_X_FX = 14_848; // 58 px
const WING_FOLD_Y_FX = 7_936; // 31 px
/** Wing fold actuation: 30 fx per tick along the rail (about 127 t per leg, a 4.2 s fold / unfold cycle). */
const WING_FOLD_SPEED_FX = 30;

/** D-084 T5: beam / zone telegraphs tighten to 60 % from Threat 5 (never below the 24 t sim floor). */
const T5_TELEGRAPH = { bps: 6_000 } as const;

/* ------------------------------------------------------------------ */
/* Attacks                                                             */
/* ------------------------------------------------------------------ */

/** Frost-mirror glint: a 3-way refracted diamond fan, flashed as the mirror sweeps the bottom firing window. */
const MIRROR_GLINT: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: RING_PERIOD_TICKS, firstShotDelayTicks: GLINT_TICK_FL, rangeFx: 92_160,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true,
};

/**
 * "The window shoots back": a crisp telegraphed frost lance straight down the open gap. It is bound to the orbiting
 * emitter, so its warning line rides the window in and the live lance sweeps on with it for 24 t.
 */
const WINDOW_LANCE: EnemyAttackDef = {
  pattern: 'rail_line', cooldownTicks: RING_PERIOD_TICKS, firstShotDelayTicks: LANCE_FIRST_SHOT_TICK, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: LANCE_TELEGRAPH_TICKS, durationTicks: 24,
  threatTelegraph: T5_TELEGRAPH,
};

/** Chill patch: a non-lethal cryo_zone dropped under the emitter's lane (one live patch per emitter). */
const CHILL_PATCH: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 300, firstShotDelayTicks: 90, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 0, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 768, grazeEligible: false,
  zoneKind: 'cryo_zone', zoneShape: 'circle', zoneRadiusFx: 9_216,
  zoneTelegraphTicks: 48, zoneDurationTicks: 180,
};

/** Cryo-Pump coolant bleed: a slow 3-orb spray from the left wing. */
const PUMP_VENT: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 240, firstShotDelayTicks: 80, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 3, spreadAng: 96, bulletRadiusFx: 512, grazeEligible: true,
};

/** Blizzard Turbine burst: an 8-way slow orb ring flung off the right wing. */
const TURBINE_BURST: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 240, firstShotDelayTicks: 140, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 512, grazeEligible: true,
};

/** D-084 T3: frost-shard burst fired where a mirror or a pylon shatters (Threat >= 3). */
const FROST_SHARD_BURST: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 0, firstShotDelayTicks: 0, rangeFx: 92_160,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true,
};

/** Phase 1 reactor pulse: an 8-way slow orb ring from the spire. */
const REACTOR_PULSE: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 210, firstShotDelayTicks: 135, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 512, grazeEligible: true,
};

/** Phase 2 rotating frost spiral from the spire. */
const CRYO_SPIRAL: EnemyAttackDef = {
  pattern: 'spiral', cooldownTicks: 58, firstShotDelayTicks: 120, rangeFx: 92_160,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 4, spreadAng: 256, bulletRadiusFx: 448, grazeEligible: true,
  spiralAngPerTick: 6, spiralDir: 1,
};

/** Launched braking Cryo-Mines (stopping near y ≈ 190 px). */
const BRAKING_CRYO_MINES: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 210, firstShotDelayTicks: 100, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 3, spreadAng: 144, bulletRadiusFx: 768, grazeEligible: true,
  ordnanceKind: 'mine', brakeAfterTicks: 58,
};

/** D-084 T4: twin cryo-lance crossfire in a 56° V down the flanks (never fires below Threat 4). */
const T4_CROSSFIRE_LANCES: EnemyAttackDef = {
  pattern: 'rail_line', cooldownTicks: 270, firstShotDelayTicks: 120, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 2, spreadAng: 160, bulletRadiusFx: 1_024, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 54, durationTicks: 30,
  minThreatRank: 4, threatTelegraph: T5_TELEGRAPH,
};

/** Phase 3 Blizzard Overdrive: a faster counter-rotating frost-burst spiral. */
const FROST_BURST_SPIRAL: EnemyAttackDef = {
  pattern: 'spiral', cooldownTicks: 48, firstShotDelayTicks: 95, rangeFx: 92_160,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 5, spreadAng: 204, bulletRadiusFx: 448, grazeEligible: true,
  spiralAngPerTick: 11, spiralDir: -1,
};

/** Phase 3 radial frost burst from the melting spire. */
const RADIAL_FROST_BURST: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 150, firstShotDelayTicks: 60, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 10, spreadAng: 1_024, bulletRadiusFx: 512, grazeEligible: true,
};

/** D-084 T4: triple cryo-lance crossfire — a 90° fan from straight down to both lower corners (never fires below Threat 4). */
const T4_TRIPLE_CROSSFIRE: EnemyAttackDef = {
  pattern: 'rail_line', cooldownTicks: 240, firstShotDelayTicks: 90, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 3, spreadAng: 256, bulletRadiusFx: 1_024, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 54, durationTicks: 30,
  minThreatRank: 4, threatTelegraph: T5_TELEGRAPH,
};

/* ------------------------------------------------------------------ */
/* Ring rig                                                            */
/* ------------------------------------------------------------------ */

/**
 * Legacy locked sockets (`offsetXFx` / `offsetYFx`, px): the v0.8 S5 render rig and its art-bible pin read them, so they
 * stay exactly where the crawler-carrier rebuild left them. Every non-core part below is a Boss Rig v2 pose part, so the
 * sim never places a part from these fields — the pose owns the live placement.
 */
interface LegacySocket {
  readonly xFx: number;
  readonly yFx: number;
}

const SOCKET_FL: LegacySocket = { xFx: -8_704, yFx: 4_608 }; // (-34, 18)
const SOCKET_FR: LegacySocket = { xFx: 8_704, yFx: 4_608 }; // (34, 18)
const SOCKET_RL: LegacySocket = { xFx: -8_704, yFx: -4_608 }; // (-34, -18)
const SOCKET_RR: LegacySocket = { xFx: 8_704, yFx: -4_608 }; // (34, -18)

/**
 * Frost mirror: a shot-blocking orbiter that regrows from the Cryo-Pump 9 s after shattering (Wave 3F: 360 t -> 540 t,
 * which cut the T4 Flamer regrowth tail from 94.6 s to 69.0 s and the T0 tail from 57.4 s to 42.7 s in the Council 3
 * probe). It stops every player shot that reaches it — only the Prism Lancer Rail Cannon slug walks straight through
 * with its budget intact (D-072 / D-083).
 */
function frostMirror(id: BossPartId, socket: LegacySocket, startAng: number, glintTick: number): BossPartDef {
  return {
    id, role: 'hardpoint', armorGroup: 0, maxHpSub: MIRROR_HP_SUB, armorBps: 0,
    hitboxRadiusFx: 3_584, offsetXFx: socket.xFx, offsetYFx: socket.yFx, contactDamageSub: 200,
    scoreReward: 2, capacitorValue: 30_000,
    attacks: [{ ...MIRROR_GLINT, firstShotDelayTicks: glintTick }],
    blocksShots: true,
    pose: {
      kind: 'orbit', parentId: CORE_ID, offsetXFx: 0, offsetYFx: 0,
      rxFx: RING_RADIUS_FX, ryFx: RING_RADIUS_FX, startAng, periodTicks: RING_PERIOD_TICKS, dir: 1,
    },
    regrow: { parentPartId: PUMP_ID, delayTicks: 540, hpBps: 6_500 },
    onBreakRevenge: { minThreatRank: 3, attack: FROST_SHARD_BURST },
  };
}

/**
 * Window Counter-Lance Emitter: the inner ring turning AGAINST the mirrors (`dir: -1`) on the same 205 t clock, so it
 * crosses every mirror head-on and answers with a frost lance down the window plus a cryo_zone chill patch.
 */
const COUNTER_LANCE: BossPartDef = {
  id: COUNTER_LANCE_ID, role: 'hardpoint', armorGroup: 0, activeFromPhase: 0, maxHpSub: COUNTER_LANCE_HP_SUB, armorBps: 0,
  hitboxRadiusFx: 3_072, offsetXFx: SOCKET_RR.xFx, offsetYFx: SOCKET_RR.yFx, contactDamageSub: 200,
  scoreReward: 2, capacitorValue: 30_000,
  attacks: [WINDOW_LANCE, CHILL_PATCH],
  pose: {
    kind: 'orbit', parentId: CORE_ID, offsetXFx: 0, offsetYFx: 0,
    rxFx: EMITTER_RADIUS_FX, ryFx: EMITTER_RADIUS_FX,
    startAng: EMITTER_START_ANG, periodTicks: RING_PERIOD_TICKS, dir: -1,
  },
  onBreakRevenge: { minThreatRank: 3, attack: FROST_SHARD_BURST },
};

/**
 * Wing pylons ride hull-relative fold rails (`track_path`, ping-pong) instead of a static `joint`, so each wing really
 * sweeps between its spread shoulder (68 px out) and its folded stop (58 px out, 11 px lower) every ~4 s — the
 * wing fold is a live actuation, not a pose flag (Wave 3F). The rails stay clear of the 56 px mirror ring, so the
 * Cryo-Pump stays cleanly targetable at the left flank: snipe it first and the frost mirrors stop regrowing for
 * a clean Full Dismantle sweep. The Cryo-Pump sits outside the reactor's armor group (it is the wing, not the shield);
 * the Blizzard Turbine shares the reactor's group and spawns LIVE with Phase 2 (Wave 3F), so once the ring is down
 * the exposed spire takes damage and Phase 2 / 3 arrive while the pump still regrows mirrors and the turbine, now a
 * second armor key, launches cryo-mine drones.
 */
function wingPylon(
  id: BossPartId,
  side: -1 | 1,
  armorGroup: number,
  activeFromPhase: number,
  maxHpSub: number,
  attacks: readonly EnemyAttackDef[],
): BossPartDef {
  const rail: readonly BossTrackPointDef[] = [
    { xFx: side * WING_X_FX, yFx: WING_Y_FX },
    { xFx: side * WING_FOLD_X_FX, yFx: WING_FOLD_Y_FX },
  ];
  return {
    id, role: 'hardpoint', armorGroup, activeFromPhase, maxHpSub, armorBps: 0,
    hitboxRadiusFx: 2_304, offsetXFx: side * 4_608, offsetYFx: -5_632, contactDamageSub: 150,
    scoreReward: 2, capacitorValue: 22_000,
    attacks,
    pose: { kind: 'track_path', offsetXFx: 0, offsetYFx: 0, points: rail, speedFx: WING_FOLD_SPEED_FX, oscillate: true },
    onBreakRevenge: { minThreatRank: 3, attack: FROST_SHARD_BURST },
  };
}

/**
 * Central Cryo Spire Reactor: armored (x4) at every tick start on which a ring part (a frost mirror or the
 * counter-lance emitter) still stands, so shattering the whole ring opens it until the Cryo-Pump regrows a mirror.
 */
const CORE: BossPartDef = {
  id: CORE_ID, role: 'core', armorGroup: 0, maxHpSub: CORE_HP_SUB, armorBps: 0,
  hitboxRadiusFx: 4_096, offsetXFx: 0, offsetYFx: 0, contactDamageSub: 300,
  scoreReward: 18, capacitorValue: 80_000,
  attacks: [],
};

/* ------------------------------------------------------------------ */
/* Phase rig: gales, the pump tether and the turbine launch            */
/* ------------------------------------------------------------------ */

/** Phase 2 Arctic Gale: alternating crosswind every 300 t (<= 80 fx/t, 54 t telegraph; T5 tightens by 24 t). */
const ARCTIC_GALE: BossWindEventDef = {
  intervalTicks: 300,
  telegraphTicks: 54,
  durationTicks: 150,
  forceFx: 80,
  alternating: true,
  threatTelegraph: { deltaTicks: 24 },
};

/** Phase 3 Blizzard Gale: the same gust on a faster 240 t cadence (T5 tightens 54 t -> the 24 t floor). */
const BLIZZARD_GALE: BossWindEventDef = {
  intervalTicks: 240,
  telegraphTicks: 54,
  durationTicks: 150,
  forceFx: 80,
  alternating: true,
  threatTelegraph: { deltaTicks: 30 },
};

/**
 * Freezing plasma tether (Phase 2 / 3): anchored on the live Blizzard Turbine and the orbiting Window Counter-Lance,
 * so the beam sweeps the right flank and the lower window like a windmill while both stand (Wave 3F: the former
 * pump <-> turbine strut went dark whenever the turbine had been stripped in Phase 1; the turbine now spawns live with
 * Phase 2, and breaking the counter-lance is what silences this edge).
 */
function turbineTether(cooldownTicks: number, telegraphTicks: number): BossTetherAttackDef {
  return {
    partAId: TURBINE_ID, partBId: COUNTER_LANCE_ID, damageSub: 150, widthFx: 1_024,
    telegraphTicks, durationTicks: 90, cooldownTicks,
    threatTelegraph: { deltaTicks: 24 },
  };
}

/** Blizzard Turbine launch: cryo-mine drones stream off the right wing while the turbine lives. */
const CRYO_MINE_LAUNCH = {
  enemyId: 'enemy_cryo_mine_drone', count: 2, path: 'strafe_h', hpScaleBps: 10_000,
  intervalTicks: 420, initialDelayTicks: 120, maxAlive: 2, phaseAddScoreCap: 6,
  requiresPartId: TURBINE_ID, spawnFromPart: true,
} as const;

/* ------------------------------------------------------------------ */
/* Sector 5 Boss: CRYO SPIRE (20,400 HP, Orbiting Frost-Mirror Ring)   */
/* ------------------------------------------------------------------ */

export const BOSS_S5_CRYO_CARRIER: BossDef = {
  id: 'boss_s5_cryo_carrier',
  layer: 'ground',
  maxHpSub: CORE_HP_SUB,
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 7_200,
  bombDamageCapSub: 71_400, // 3.5% of 20,400 HP
  extendOnDefeat: false,
  motion: {
    kind: 'waypoints',
    // Constrain boss.x strictly inside [129, 141] px (33_024..36_096 fx) and y inside [78, 122] px
    // (19_968..31_232 fx) so twin treads cleanly straddle S5's central glacial crevasse at ALL ticks.
    points: [
      { xFx: 34_560, yFx: 23_040, dwellTicks: 150 },
      { xFx: 33_024, yFx: 20_480, dwellTicks: 150 },
      { xFx: 34_560, yFx: 27_648, dwellTicks: 150 },
      { xFx: 36_096, yFx: 20_480, dwellTicks: 150 },
    ],
    speedFx: 192,
  },
  phaseTrigger: 'core_hp',
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  // Part order = declaration order: the ring (3 mirrors + the emitter), both wing pylons, then the spire core.
  parts: [
    frostMirror(MIRROR_FL, SOCKET_FL, 0, GLINT_TICK_FL),
    frostMirror(MIRROR_FR, SOCKET_FR, 341, GLINT_TICK_FR),
    frostMirror(MIRROR_RL, SOCKET_RL, 682, GLINT_TICK_RL),
    COUNTER_LANCE,
    // CRYO-PUMP (left wing, armorGroup 1, live from Phase 1): owns `regrow` for all three frost mirrors — the
    // softest hardpoint, so snipe it first.
    wingPylon(PUMP_ID, -1, 1, 0, PUMP_HP_SUB, [PUMP_VENT]),
    // BLIZZARD TURBINE (right wing, armorGroup 1, live from Phase 2): spawns LIVE with the Cryo Gale and powers the
    // cryo-mine drone launches (`CRYO_MINE_LAUNCH`) + gale tether without re-armoring the core x4 (keeps T0 TTK ~37 s).
    wingPylon(TURBINE_ID, 1, 1, 1, TURBINE_HP_SUB, [TURBINE_BURST]),
    CORE,
  ],
  phases: [
    {
      // Phase 1 (100%–65%): Frost-Mirror Ring — slow rotating ring, Cryo-Pump active, rhythmic window lances and chill
      // patches. The Blizzard Turbine is dormant until Phase 2 (it would otherwise be a static P1 wing target).
      hpThresholdBps: 10_000,
      coreAttacks: [REACTOR_PULSE],
      activePartIds: P1_HARDPOINT_IDS,
      spawnEvents: [
        { atTick: 600, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_loop', coopOnly: true },
      ],
    },
    {
      // Phase 2 (65%–30%): Cryo Gale — alternating crosswinds, the ring sweeps faster, the Blizzard Turbine spawns live
      // and casts the turbine <-> counter-lance tether, it launches cryo-mine drones and the T4 crossfire arms.
      hpThresholdBps: 6_500,
      motion: { kind: 'patrol_sine', amplitudeFx: 1_536, periodTicks: 300 },
      windEvent: ARCTIC_GALE,
      coreAttacks: [CRYO_SPIRAL, BRAKING_CRYO_MINES, T4_CROSSFIRE_LANCES],
      activePartIds: ALL_HARDPOINT_IDS,
      tethers: [turbineTether(300, 54)],
      summons: [CRYO_MINE_LAUNCH],
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
        { atTick: 320, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 35,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_loop', minThreatRank: 1 },
      ],
    },
    {
      // Phase 3 (30%–0%): Blizzard Overdrive — faster alternating gusts, radial frost-burst spirals and the
      // triple T4 crossfire while the exposed spire races to melt down.
      hpThresholdBps: 3_000,
      motion: { kind: 'swoop_figure8', amplitudeXFx: 1_536, amplitudeYFx: 3_072, periodTicks: 360 },
      windEvent: BLIZZARD_GALE,
      coreAttacks: [FROST_BURST_SPIRAL, RADIAL_FROST_BURST, T4_TRIPLE_CROSSFIRE],
      activePartIds: ALL_HARDPOINT_IDS,
      tethers: [turbineTether(240, 48)],
      summons: [CRYO_MINE_LAUNCH],
      spawnEvents: [
        { atTick: 120, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 30,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_loop' },
        { atTick: 420, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_loop', coopOnly: true },
      ],
    },
  ],
  pointBlankHazard: {
    triggerRadiusFx: 9_728,
    warningRadiusFx: 9_728,
    burnRadiusFx: 6_144,
    warningTicks: 45,
    burnTicks: 30,
    orbCount: 8,
    orbDamageSub: 100,
    orbSpeedFx: 512,
    cooldownTicks: 120,
    grazeEligible: false,
  },
  scoreReward: 18,
  timeoutScoreReward: 9,
  fullDismantleBonusScore: 10,
  phaseAddScoreCap: 6,
  antiSlop: {
    signature: 'orbiting_frost_mirrors_and_cryo_pump',
    // The wings fold along live `track_path` rails and the inner ring counter-rotates; the silhouette law backs `fold`
    // only with a `joint` / `path` pose (the sim `joint` is static and `path` is world-space), so the fold is not
    // declared here — `shed_armor` is the backed, declared shift.
    silhouetteShifts: ['shed_armor'],
    consequences: {
      [MIRROR_FL]: ['shot_block', 'orbiter'],
      [MIRROR_FR]: ['shot_block', 'orbiter'],
      [MIRROR_RL]: ['shot_block', 'orbiter'],
      [COUNTER_LANCE_ID]: ['orbiter', 'guard', 'tether'],
      [PUMP_ID]: ['regrow_pump'],
      [TURBINE_ID]: ['summon', 'tether'],
    },
    origins: ['hull_center', 'part', 'arena_hazard', 'summon', 'tether'],
  },
};
