// Fire Sharker — Core Sector 4 boss table (per-sector split of the Core V2 barrel; one file per sector).
// Split verbatim from `src/content/bosses/coreS1toS6.ts` (Core V2 Wave 0, D-079/D-080) so no two lanes ever share a file.
// Wave 3 (D-079 / D-080 / D-084): rebuilt on Boss Rig v2 as the ASYMMETRIC HAMMER & HARPOON SAND-SHARKS — two
// independent bodies with contrasting predator roles, never mirrored twins:
//   Body 0 — THE HAMMER (left, armorGroup 0): heavy subterranean bruiser. Core, shot-blocking prow jaw and seismic
//     dune-mortar vent share one sand-dive `presence` cycle; the head and vent breach into the air layer, every
//     breach throws a sand-shock ring and the vent stamps sandshock `mortar_zone` landing rings.
//   Body 1 — THE HARPOON (right, armorGroup 1, `bodyIndex: 1`): agile flanker that never dives. The core snipes
//     harpoon lances, the harpoon turret throws `returnAfterTicks` boomerang harpoons and the catapult summons
//     dune skimmers (`requiresPartId`) while anchoring the dune-lance tethers.
//   P1 (100–55%)  Hammer dives & breaches behind its shot-blocking prow while the Harpoon flanks with its gun; a
//                 surfaced Hammer ignites the core-to-core desert plasma tether and the prow<->gun upper dune-lance.
//                 The mortar vent and the catapult are staged (`activeFromPhase: 1`): they spawn live with Phase 2.
//   P2 (55–0%)    `bodyDetach: [1]`: the vent and catapult break out onto their hulls and the Harpoon breaks
//                 formation into orbit cross-sweeps that drag the twin dune-lances (vent<->catapult,
//                 prow<->harpoon gun) across the arena while the Hammer's breach cadence accelerates.
//   Surviving-twin enrage (Ornstein & Smough): Harpoon Overdrive (boomerang crossfire + flanking dashes) when the
//     Hammer dies first, Hammer Rampage (rapid seismic breaches + sandstorm curtains) when the Harpoon dies first.
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_FAST_FX,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
} from '../../sim/constants';
import type {
  BossDef,
  BossPartId,
  BossPresenceCycleDef,
  BossSummonDef,
  BossTetherAttackDef,
  EnemyAttackDef,
} from '../types';

/* ------------------------------------------------------------------ */
/* Part ids (locked: `BossPartId`, the S4 render rig sockets and the   */
/* `sectors2to4` / `originReadability` armorGroup + surviving-core pins) */
/* ------------------------------------------------------------------ */

const HAMMER_CORE_ID: BossPartId = 'boss_s4_twin_leviathan_core_l';
const HAMMER_PROW_ID: BossPartId = 'boss_s4_twin_leviathan_turret_fl';
const HAMMER_VENT_ID: BossPartId = 'boss_s4_twin_leviathan_turret_rl';
const HARPOON_CORE_ID: BossPartId = 'boss_s4_twin_leviathan_core_r';
const HARPOON_GUN_ID: BossPartId = 'boss_s4_twin_leviathan_turret_fr';
const HARPOON_CATAPULT_ID: BossPartId = 'boss_s4_twin_leviathan_turret_rr';

/**
 * HP pool: `v07TtkEnvelope` pins S4 at 16_200 HP solo raw (core + parts = 1_620_000 SubHp), `sectors2to4` pins both
 * cores at 5_100 HP and the smart-bomb cap at 3.5 % of the pool (56_700). The 6_000 HP of turrets is split
 * asymmetrically: the Hammer's prow jaw and mortar vent are the sturdier pair (3_300 HP), the Harpoon's gun and
 * catapult the frailer pair (2_700 HP), so stripping the Heavy side always takes longer than the Agile side.
 * D-082 Wave 3B dive-tempo pass: the two UPPER turrets (vent / catapult) sit behind their core's hit circle when
 * engaged from below, so shots meant for them while the core is armored land at ×0.25 — their share is trimmed to
 * a 1_900 HP breaching pair while the cleanly reachable prow / gun carry the weight, so the sand-dive never
 * becomes a damage stall.
 */
const CORE_HP_SUB = 510_000; // 5_100 HP per core
const HAMMER_PROW_HP_SUB = 280_000; // 2_800 HP
const HAMMER_VENT_HP_SUB = 50_000; // 500 HP
const HARPOON_GUN_HP_SUB = 220_000; // 2_200 HP
const HARPOON_CATAPULT_HP_SUB = 50_000; // 500 HP

/**
 * Hammer sand-dive cycle (`boss.elapsedTicks`, shared by the Hammer core, prow and vent so the whole shark dives):
 * 5.7 s surfaced, a 42 t dive ripple, 0.67 s intangible beneath the dunes, then a 42 t surfacing sonar (464 t per lap).
 * Only the 40 t submerged span is untouchable (8.6 % of the lap; D-082 Wave 3B tempo kept the dive a dramatic beat,
 * and Wave 3F trimmed 60 t -> 40 t so the T5 Spread mean TTK keeps a strict margin under the 82 s line); the Harpoon
 * never dives, so the fight always has a live target. While the Hammer is under, its plasma tether and dune-lances
 * stay dark (both endpoints must be surfaced).
 */
const HAMMER_DIVE_CYCLE: BossPresenceCycleDef = { surfaceTicks: 340, warningTicks: 42, submergedTicks: 40 };

/** D-084 T5: tether / lance telegraphs tighten to half length from Threat 5 (never below the 24 t sim floor). */
const T5_TELEGRAPH = { bps: 5_000 } as const;

/* ------------------------------------------------------------------ */
/* Hammer attacks                                                      */
/* ------------------------------------------------------------------ */

/** D-084 T3 sand-shard burst: every fin / turret break answers with an 8-way shard ring at Threat 3+. */
const SAND_SHARD_BURST: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 1, firstShotDelayTicks: 0, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
  bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true,
};

/** Seismic sandshock: a telegraphed 16 px landing ring under the pilot -> detonation blast + 8-orb radial burst (T5: 84 t -> 42 t). */
function sandshockRing(cooldownTicks: number, firstShotDelayTicks: number): EnemyAttackDef {
  return {
    pattern: 'curtain', cooldownTicks, firstShotDelayTicks, rangeFx: 92_160,
    bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: 0,
    bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: false,
    ordnanceKind: 'heavy_rocket', zoneKind: 'mortar_zone', zoneShape: 'circle', zoneRadiusFx: 4_096,
    zoneTelegraphTicks: 84, zoneDurationTicks: 12, threatTelegraph: T5_TELEGRAPH,
  };
}

/** Hammer vent: one landing ring under the pilot every 6 s while the shark is surfaced. */
const VENT_SANDSHOCK: EnemyAttackDef = sandshockRing(360, 150);
/** P2 hull breach: the dunes under the pilot erupt from the Hammer's wake, submerged or not. */
const SEISMIC_BREACH_RING: EnemyAttackDef = sandshockRing(480, 110);
/** Hammer Rampage breach: the wake stamps a ring every 380 t on top of the vent's. */
const RAMPAGE_BREACH_RING: EnemyAttackDef = sandshockRing(380, 60);

/* ------------------------------------------------------------------ */
/* Harpoon attacks                                                     */
/* ------------------------------------------------------------------ */

/** Harpoon lance: a telegraphed aimed beam from the sniper core (T5: 50 t -> 25 t). */
const HARPOON_LANCE: EnemyAttackDef = {
  pattern: 'beam', cooldownTicks: 230, firstShotDelayTicks: 170, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 50, durationTicks: 26,
  threatTelegraph: T5_TELEGRAPH,
};

/** D-084 T4 cross-dune harpoon lance: a twin aimed lance that only exists from Threat 4 (P2 / enrage). */
const T4_CROSS_DUNE_LANCE: EnemyAttackDef = {
  pattern: 'beam', cooldownTicks: 250, firstShotDelayTicks: 80, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 2, spreadAng: 72, bulletRadiusFx: 1_024, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 30,
  minThreatRank: 4, threatTelegraph: T5_TELEGRAPH,
};

/** Harpoon Overdrive crossfire: a fast 5-shot fan that homes back on its launch point after 168 px. */
const OVERDRIVE_CROSSFIRE: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 105, firstShotDelayTicks: 60, rangeFx: 92_160,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
  bulletCount: 5, spreadAng: 84, bulletRadiusFx: 448, grazeEligible: true, returnAfterTicks: 56,
};

/** Hammer Rampage sandstorm: counter-rotating slow torrents from the roaring wake. */
const RAMPAGE_SANDSTORM_ORBS: EnemyAttackDef = {
  pattern: 'spiral', cooldownTicks: 46, firstShotDelayTicks: 45, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 4, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true,
  spiralAngPerTick: 11, spiralDir: 1,
};

const RAMPAGE_SANDSTORM_NEEDLES: EnemyAttackDef = {
  pattern: 'spiral', cooldownTicks: 54, firstShotDelayTicks: 70, rangeFx: 92_160,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 4, spreadAng: 256, bulletRadiusFx: 448, grazeEligible: true,
  spiralAngPerTick: 11, spiralDir: -1,
};

/* ------------------------------------------------------------------ */
/* Tethers & summons                                                   */
/* ------------------------------------------------------------------ */

/** P1 desert plasma tether: core to core; it can only ignite while the Hammer is surfaced (T5: 48 t -> 24 t). */
const PLASMA_TETHER: BossTetherAttackDef = {
  partAId: HAMMER_CORE_ID, partBId: HARPOON_CORE_ID,
  damageSub: 150, widthFx: 1_792, telegraphTicks: 48, durationTicks: 72, cooldownTicks: 240,
  threatTelegraph: { deltaTicks: 24 },
};

/** Lower dune-lance (Phase 2): Hammer vent <-> Harpoon catapult, both staged to spawn live with the phase; the orbiting Harpoon drags it across the arena. */
const DUNE_LANCE_LOWER: BossTetherAttackDef = {
  partAId: HAMMER_VENT_ID, partBId: HARPOON_CATAPULT_ID,
  damageSub: 150, widthFx: 1_792, telegraphTicks: 48, durationTicks: 60, cooldownTicks: 220,
  threatTelegraph: { deltaTicks: 24 },
};

/** Upper dune-lance (both phases): Hammer prow <-> Harpoon gun; breaking the shot-blocking prow or the gun snaps it. */
const DUNE_LANCE_UPPER: BossTetherAttackDef = {
  partAId: HAMMER_PROW_ID, partBId: HARPOON_GUN_ID,
  damageSub: 150, widthFx: 1_408, telegraphTicks: 44, durationTicks: 54, cooldownTicks: 290,
  threatTelegraph: { deltaTicks: 20 },
};

/** Desert escort catapult: launches a dune-skimmer wing from the live catapult, so breaking it ends the escorts. */
function duneSkimmerWing(intervalTicks: number, initialDelayTicks: number): BossSummonDef {
  return {
    enemyId: 'enemy_dune_skimmer', count: 2, path: 'strafe_h', hpScaleBps: 10_000,
    intervalTicks, initialDelayTicks, maxAlive: 2, phaseAddScoreCap: 6,
    requiresPartId: HARPOON_CATAPULT_ID, spawnFromPart: true,
  };
}

/* ------------------------------------------------------------------ */
/* Sector 4 Boss: Hammer & Harpoon Sand-Sharks (16,200 HP,             */
/* Sand-Dive, Dune-Lances & Surviving-Twin Enrage)                     */
/* ------------------------------------------------------------------ */
export const BOSS_S4_TWIN_LEVIATHAN: BossDef = {
  id: 'boss_s4_twin_leviathan',
  layer: 'ground',
  maxHpSub: 2 * CORE_HP_SUB,
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 7_200,
  bombDamageCapSub: 56_700, // 3.5% of 16,200 HP
  extendOnDefeat: false,
  // Root body = THE HAMMER: the formation's 32 px sweep (locked by `sectors2to4` / `originReadability`).
  motion: { kind: 'twin_orbit', amplitudeFx: 8_192, periodTicks: 512, separationFx: 0 },
  phaseTrigger: 'core_hp',
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  parts: [
    // Hammer (armorGroup 0): dives as one shark.
    {
      // Armored prow jaw: stops every non-Rail shot from the lower-left flank while the Hammer is surfaced.
      id: HAMMER_PROW_ID, role: 'turret', armorGroup: 0, activeFromPhase: 0, maxHpSub: HAMMER_PROW_HP_SUB, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -11_776, offsetYFx: 4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [],
      presence: HAMMER_DIVE_CYCLE,
      blocksShots: true,
      onBreakRevenge: { minThreatRank: 3, attack: SAND_SHARD_BURST },
    },
    {
      // Seismic dune-mortar vent: staged to Phase 2 (Wave 3F), where it spawns live beside the catapult so the
      // lower dune-lance always has both anchors. It breaches into the air layer and stamps sandshock rings.
      id: HAMMER_VENT_ID, role: 'turret', armorGroup: 0, activeFromPhase: 1, maxHpSub: HAMMER_VENT_HP_SUB, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -11_776, offsetYFx: -4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [VENT_SANDSHOCK],
      presence: HAMMER_DIVE_CYCLE,
      layerOverride: 'air',
      onBreakRevenge: { minThreatRank: 3, attack: SAND_SHARD_BURST },
    },
    // Harpoon (armorGroup 1, body 1): never dives.
    {
      // Harpoon gun: boomerang harpoons fly 147 px out, then home back on the muzzle and retire.
      id: HARPOON_GUN_ID, role: 'turret', armorGroup: 1, activeFromPhase: 0, maxHpSub: HARPOON_GUN_HP_SUB, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 11_776, offsetYFx: 4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 165, firstShotDelayTicks: 95, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true, returnAfterTicks: 70 },
      ],
      bodyIndex: 1,
      onBreakRevenge: { minThreatRank: 3, attack: SAND_SHARD_BURST },
    },
    {
      // Desert escort catapult: staged to Phase 2 (Wave 3F) beside the vent, so it always spawns live to lob sand
      // orbs, launch dune-skimmer wings and anchor the lower dune-lance.
      id: HARPOON_CATAPULT_ID, role: 'turret', armorGroup: 1, activeFromPhase: 1, maxHpSub: HARPOON_CATAPULT_HP_SUB, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 11_776, offsetYFx: -4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [
        { pattern: 'curtain', cooldownTicks: 200, firstShotDelayTicks: 240, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 3, spreadAng: 96, bulletRadiusFx: 512, grazeEligible: true },
      ],
      bodyIndex: 1,
      onBreakRevenge: { minThreatRank: 3, attack: SAND_SHARD_BURST },
    },
    {
      // Hammer core: sand-dives with its turrets and breaches into the air layer with a 12-way sand-shock ring.
      id: HAMMER_CORE_ID, role: 'core', armorGroup: 0, maxHpSub: CORE_HP_SUB, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -8_704, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 9, capacitorValue: 45_000,
      attacks: [
        { pattern: 'radial', cooldownTicks: 300, firstShotDelayTicks: 90, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 12, spreadAng: 1_024, bulletRadiusFx: 512, grazeEligible: true },
      ],
      presence: HAMMER_DIVE_CYCLE,
      layerOverride: 'air',
    },
    {
      // Harpoon core: the sniper twin; snipes harpoon lances and needle fans, and anchors the plasma tether.
      id: HARPOON_CORE_ID, role: 'core', armorGroup: 1, maxHpSub: CORE_HP_SUB, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 8_704, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 9, capacitorValue: 45_000,
      attacks: [
        HARPOON_LANCE,
        { pattern: 'aimed', cooldownTicks: 180, firstShotDelayTicks: 120, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 36, bulletRadiusFx: 448, grazeEligible: true },
      ],
      bodyIndex: 1,
    },
  ],
  // Body 1 — THE HARPOON: rides the formation on the root frame (its parts keep their locked hull sockets) until a
  // phase detaches it. Independent, it circles the Hammer on a 64 x 72 px ellipse every 800 t (about 0.4 px/t)
  // facing its travel direction, so the whole right-hand shark sweeps the arena perimeter nose-first. D-082 Wave 3B
  // tempo: the orbit stays a legible cross-sweep a pilot can track and punish (the former 96 x 20 px / 320 t lap
  // outran every lagging sight-line, so the detached shark became a chase instead of a target). Wave 3F: the
  // vertical radius grows 16 px -> 72 px (18_432 fx) so the detached shark actually crosses the pilot's lane
  // instead of skimming the hover line (it bottoms out 72 px under the root, still inside the field).
  bodies: [
    { offsetXFx: 0, offsetYFx: 0, turnRateAng: 6, speedFx: 256, mode: 'orbit_root',
      orbitRxFx: 16_384, orbitRyFx: 18_432, orbitPeriodTicks: 800, orbitStartAng: 0 },
  ],
  phases: [
    {
      // Phase 1 — Hammer & Harpoon (100%–55%): the prow and the gun are the only live turrets; the core-to-core
      // plasma tether and the prow<->gun upper dune-lance both ignite while the Hammer is surfaced. The vent and
      // catapult are dormant until Phase 2, so the catapult's dune-skimmer wing launches in Phase 2 only.
      hpThresholdBps: 10_000,
      coreAttacks: [],
      tetherAttack: PLASMA_TETHER,
      tethers: [DUNE_LANCE_UPPER],
      activePartIds: [HAMMER_PROW_ID, HARPOON_GUN_ID],
      summons: [],
      spawnEvents: [],
    },
    {
      // Phase 2 — Broken Formation (55%–0%): the vent and catapult spawn live, the Harpoon detaches into orbit
      // cross-sweeps dragging both dune-lances; the Hammer's wake joins the vent's sandshock cadence and the T4
      // cross-dune lance appears. D-082 Wave 3B tempo: the 48 px sweep runs a 600 t lap (about 0.5 px/t) so
      // straight shots still track it.
      hpThresholdBps: 5_500,
      motion: { kind: 'twin_orbit', amplitudeFx: 12_288, periodTicks: 600, separationFx: 0 },
      bodyDetach: [1],
      coreAttacks: [SEISMIC_BREACH_RING, T4_CROSS_DUNE_LANCE],
      tetherAttack: DUNE_LANCE_LOWER,
      tethers: [DUNE_LANCE_UPPER],
      activePartIds: [HAMMER_PROW_ID, HAMMER_VENT_ID, HARPOON_GUN_ID, HARPOON_CATAPULT_ID],
      summons: [duneSkimmerWing(360, 120)],
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
      ],
    },
  ],
  enragePhases: [
    // Hammer dies first -> HARPOON OVERDRIVE (variant 1): the survivor breaks formation and dashes between
    // waypoints while its orbit drags the harpoon gun through relentless boomerang crossfire. D-082 Wave 3B tempo:
    // the dashes run at 0.44 px/t with ~1.8 s dwells so the survivor is a target, never a chase.
    {
      survivingPartId: HARPOON_CORE_ID,
      variantIndex: 1,
      label: 'harpoon_overdrive',
      hpThresholdBps: 10_000,
      motion: {
        kind: 'waypoints',
        points: [
          { xFx: 20_480, yFx: 21_504, dwellTicks: 110 },
          { xFx: 48_640, yFx: 21_504, dwellTicks: 110 },
          { xFx: 34_560, yFx: 26_624, dwellTicks: 96 },
        ],
        speedFx: 112,
      },
      bodyDetach: [1],
      coreAttacks: [OVERDRIVE_CROSSFIRE, T4_CROSS_DUNE_LANCE],
      activePartIds: [HARPOON_GUN_ID, HARPOON_CATAPULT_ID],
      summons: [duneSkimmerWing(300, 90)],
      spawnEvents: [
        { atTick: 120, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h' },
      ],
    },
    // Harpoon dies first -> HAMMER RAMPAGE (variant 2): the survivor swoops on a figure-8, its wake stamps
    // sandshock rings on top of the vent's (a ring every ~3.4 s) and both sandstorm torrents roar from the breach.
    // D-082 Wave 3B tempo: the 60 px figure-8 runs an 800 t lap (about 0.5 px/t) so straight shots still track it.
    {
      survivingPartId: HAMMER_CORE_ID,
      variantIndex: 2,
      label: 'hammer_rampage',
      hpThresholdBps: 10_000,
      motion: { kind: 'swoop_figure8', amplitudeXFx: 15_360, amplitudeYFx: 2_560, periodTicks: 800 },
      coreAttacks: [RAMPAGE_SANDSTORM_ORBS, RAMPAGE_SANDSTORM_NEEDLES, RAMPAGE_BREACH_RING, T4_CROSS_DUNE_LANCE],
      activePartIds: [HAMMER_PROW_ID, HAMMER_VENT_ID],
      spawnEvents: [
        { atTick: 120, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_ambush' },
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
    signature: 'asymmetric_hammer_and_harpoon_sandsharks',
    silhouetteShifts: ['burrow', 'breach', 'detach'],
    consequences: {
      [HAMMER_PROW_ID]: ['shot_block', 'tether'],
      [HAMMER_VENT_ID]: ['tether', 'breach'],
      [HARPOON_GUN_ID]: ['tether'],
      [HARPOON_CATAPULT_ID]: ['tether', 'summon'],
    },
    origins: ['hull_center', 'below_player', 'body', 'tether', 'summon', 'arena_hazard'],
  },
};
