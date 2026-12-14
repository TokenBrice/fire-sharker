// Fire Sharker — Core Sector 6 boss table (per-sector split of the Core V2 barrel; one file per sector).
// Split verbatim from `src/content/bosses/coreS1toS6.ts` (Core V2 Wave 0, D-079/D-080) so no two lanes ever share a file.
// Wave 3 (D-079 / D-080 / D-084): rebuilt on Boss Rig v2 as the 3-BODY TRANSFORMING SKY-BATTLESHIP — two giant wing
// assemblies ride bodies 1 / 2 clamped to the central fuselage by twin wing-dock tethers, break loose onto independent
// flanking orbits casting a cross-screen wing-pincer tether, and the bare fuselage folds into a jet interceptor that
// overtakes the pilot from below. The 7 `BossPartId`s are locked (NB3 pack, art-bible suite, dossiers).
// Wave 3F (Council 3): the four wing parts are STAGED to Phase 2 (`activeFromPhase: 1`). Phase 1 is the full-wingspan
// fortress held by the two dock clamps alone, so the wings can never be stripped while docked and the Wing-Drone
// Separation always plays with four fresh wing parts (it was skipping 91 / 179 probe runs because dead wings satisfied
// the Phase 2 gate on entry). The Phase 1 / 3 attrition kit is retuned in the same pass (see the attack table).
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
  BossPartDef,
  BossPartId,
  BossPresenceCycleDef,
  BossTetherAttackDef,
  EnemyAttackDef,
} from '../types';

/* ------------------------------------------------------------------ */
/* Part ids (locked: `BossPartId`, the S6 NB3 pack and the k6 render rig) */
/* ------------------------------------------------------------------ */

const CORE_ID: BossPartId = 'boss_s6_otakebi_core';
const WING_FL_ID: BossPartId = 'boss_s6_otakebi_wing_fl';
const WING_FR_ID: BossPartId = 'boss_s6_otakebi_wing_fr';
const WING_RL_ID: BossPartId = 'boss_s6_otakebi_wing_rl';
const WING_RR_ID: BossPartId = 'boss_s6_otakebi_wing_rr';
const PYLON_L_ID: BossPartId = 'boss_s6_otakebi_pylon_l';
const PYLON_R_ID: BossPartId = 'boss_s6_otakebi_pylon_r';

const WING_DRONE_PART_IDS: readonly BossPartId[] = [WING_FL_ID, WING_FR_ID, WING_RL_ID, WING_RR_ID];
const PYLON_PART_IDS: readonly BossPartId[] = [PYLON_L_ID, PYLON_R_ID];

/**
 * HP pool (`v07TtkEnvelope` pins S6 at 24_800 HP solo raw = 2_480_000 SubHp, 3.5 % bomb cap 86_800): the core
 * keeps the 1_240_000 pool, the 4 wing parts 1_600 HP each and the 2 pylons 3_000 HP each. `parts_destroyed` gates
 * the phases: the pylons are the Phase 1 gate, the four wings (staged to Phase 2) the Phase 2 gate, so the core only
 * unfolds (never armored) once both dock clamps and all four wing parts are gone.
 */
const CORE_HP_SUB = 1_240_000; // 12_400 HP
const WING_HP_SUB = 160_000; // 1_600 HP per wing part
const PYLON_HP_SUB = 300_000; // 3_000 HP per dorsal thruster pylon

/** D-084 T5: attack telegraphs tighten to 60 % from Threat 5 (floored at the 24 t sim floor). */
const T5_TELEGRAPH = { bps: 6_000 } as const;
/** D-084 T5: tether telegraphs shorten by 20 t from Threat 5 (floored at the 24 t sim floor). */
const T5_TETHER_TIGHTEN = { deltaTicks: 20 } as const;

/**
 * Core under-pass dip (`boss.elapsedTicks`, Phase 3 only — the core is dormant before it): 6.33 s live, a 40 t
 * dive telegraph, 1 s intangible beneath the pilot's altitude layer, a 40 t surfacing sonar. The interceptor
 * slips under the pilot untouchable and harmless for a beat, then climbs back onto the air layer. Wave 3F: the lap
 * is 480 t (was 580 t) so it matches the ~490 t Phase 3 waypoint circuit — the dip recurs at the same cadence as the
 * overtake loop instead of sliding through it, which keeps the under-pass readable.
 */
const UNDERPASS_DIP: BossPresenceCycleDef = {
  surfaceTicks: 380,
  warningTicks: 40,
  submergedTicks: 60,
};

/* ------------------------------------------------------------------ */
/* Attacks                                                             */
/* ------------------------------------------------------------------ */

/** D-084 T3: flak-wing burst fired where a wing or pylon tears off and explodes. */
const BREAK_FLAK_BURST: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 0, firstShotDelayTicks: 0, rangeFx: 92_160,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 448, grazeEligible: true,
};

/** Forward wing shield battery: a 3-way aimed diamond fan (online once the wing-drone has detached). */
function wingShieldFan(firstShotDelayTicks: number): EnemyAttackDef {
  return {
    pattern: 'aimed', cooldownTicks: 160, firstShotDelayTicks, rangeFx: 92_160,
    bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
    bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true,
  };
}

/** Rear thruster cannon: a fast twin-needle volley (online once the wing-drone has detached). */
function wingCannonVolley(firstShotDelayTicks: number): EnemyAttackDef {
  return {
    pattern: 'aimed', cooldownTicks: 180, firstShotDelayTicks, rangeFx: 92_160,
    bulletShape: 'needle', bulletDamageSub: 120, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
    bulletCount: 2, spreadAng: 36, bulletRadiusFx: 448, grazeEligible: true,
  };
}

/**
 * Dorsal pylon sweeping sky-curtain: a telegraphed beam that sweeps across the sky while the pylon lives. Wave 3F:
 * a 54 t telegraph (was 48), a 30 t live sweep (was 42) and a 310 t cooldown (was 240), with the two pylons' opening
 * shots staggered by half a cycle (110 t / 265 t) so the port and starboard curtains never trap the pilot together.
 */
function pylonSkyCurtain(beamAngVelAng: number, firstShotDelayTicks: number): EnemyAttackDef {
  return {
    pattern: 'beam', cooldownTicks: 310, firstShotDelayTicks, rangeFx: 92_160,
    bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
    bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
    isBeam: true, bindToSource: true, beamAngVelAng,
    beamLengthFx: 69_120, telegraphTicks: 54, durationTicks: 30,
  };
}

/** Phase 1 bomb-bay sky-curtain: 7 slow orbs poured straight down the fuselage column. */
const FORTRESS_CURTAIN: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 175, firstShotDelayTicks: 140, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 7, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true,
};

/** Phase 2 fuselage nose fan: a 5-way aimed diamond fan while the fuselage darts between the wing-drones. */
const JET_FAN: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 70, rangeFx: 92_160,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true,
};

/**
 * D-084 T4: phase-exclusive twin jet-overdrive cross-lance volley (never fires below Threat 4). Wave 3F: a 280 t
 * cooldown, a 240 t opening delay and medium-speed needles (was 240 / 200 / fast), so the fuselage no longer snipes
 * a pilot point-blank at 36 px the moment it darts into range.
 */
const JET_CROSS_LANCE_VOLLEY: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 280, firstShotDelayTicks: 240, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 120, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 4, spreadAng: 160, bulletRadiusFx: 448, grazeEligible: true,
  minThreatRank: 4,
};

/** Phase 3 upward-angled jet-overdrive fan: a 5-way aimed fan thrown up from beneath the pilot (Wave 3F: 7 shots / 140 t -> 5 / 180 t). */
const OVERDRIVE_FAN: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 180, firstShotDelayTicks: 90, rangeFx: 92_160,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 5, spreadAng: 112, bulletRadiusFx: 448, grazeEligible: true,
};

/** Phase 3 telegraphed sky-lance: twin fixed lances locked on the pilot's position (D-084 T5 tightened). */
const SKY_LANCE: EnemyAttackDef = {
  pattern: 'beam', cooldownTicks: 300, firstShotDelayTicks: 120, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 2, spreadAng: 48, bulletRadiusFx: 1_024, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 54, durationTicks: 40,
  threatTelegraph: T5_TELEGRAPH,
};

/** Phase 3 overdrive spiral: a rotating 4-arm exhaust spiral from the climbing interceptor. */
const OVERDRIVE_SPIRAL: EnemyAttackDef = {
  pattern: 'spiral', cooldownTicks: 64, firstShotDelayTicks: 60, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 4, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true,
  spiralAngPerTick: 13, spiralDir: 1,
};

/* ------------------------------------------------------------------ */
/* Tethers                                                             */
/* ------------------------------------------------------------------ */

/**
 * Wing-dock tethers (Phase 1): each dorsal pylon is an energy clamp, and the two clamps share one spine conduit
 * (pylon <-> pylon) across the fuselage while both stand. Wave 3F staged the wing parts to Phase 2, so the former
 * pylon -> rear-cannon conduit could no longer ignite in Phase 1; the spine conduit keeps the clamp live. Both pylons
 * dying snaps the conduit: the wings detach.
 */
const DOCK_TETHER_SPINE: BossTetherAttackDef = {
  partAId: PYLON_L_ID, partBId: PYLON_R_ID, damageSub: 150, widthFx: 768, telegraphTicks: 48, durationTicks: 36, cooldownTicks: 320,
};

/**
 * Wing-pincer tether (Phase 2): the two detached thruster cannons span the arena through the fuselage. The sim arms a
 * tether's opening cast at `cooldownTicks / 3` (100 t here); with the wing parts staged to Phase 2 both cannons are
 * always alive to cast it, so every Phase 2 now shows the cross-screen pincer.
 */
const WING_PINCER: BossTetherAttackDef = {
  partAId: WING_RL_ID, partBId: WING_RR_ID, damageSub: 150, widthFx: 1_024,
  telegraphTicks: 56, durationTicks: 100, cooldownTicks: 300,
  threatTelegraph: T5_TETHER_TIGHTEN,
};

/* ------------------------------------------------------------------ */
/* Parts                                                               */
/* ------------------------------------------------------------------ */

/**
 * Wing-drone geometry: body 1 rides (-51, -1) px and body 2 (+51, -1) px off the fuselage. Each rear thruster
 * cannon is the drone's shoulder mount and each forward wing shield is hinged on it (`joint`), so the shield swings
 * with the drone's facing: tucked into the swept formation while docked, sweeping through every angle on patrol.
 * Part-level offsets stay the fuselage sockets (NB3 render rig parity); the live pose is body-relative.
 * All four wing parts are staged to Phase 2 (`activeFromPhase: 1`, Wave 3F): dormant and untouchable while docked,
 * spawned live at full HP the moment both dock clamps break.
 */
const WING_DRONE_SOCKET_X_FX = 13_056; // 51 px
const WING_DRONE_SOCKET_Y_FX = -256; // -1 px
const CANNON_PIVOT_X_FX = 256; // 1 px inboard of the drone shoulder
const CANNON_PIVOT_Y_FX = -4_352; // 17 px above it
const SHIELD_HINGE_X_FX = 512; // 2 px inboard of the cannon (mirrored per drone)
const SHIELD_HINGE_Y_FX = 8_704; // 34 px below it

function wingCannon(id: BossPartId, bodyIndex: 1 | 2, offsetXFx: number, pivotX: number, firstShotDelayTicks: number): BossPartDef {
  return {
    id, role: 'turret', armorGroup: 0, activeFromPhase: 1, maxHpSub: WING_HP_SUB, armorBps: 0,
    hitboxRadiusFx: 2_816, offsetXFx, offsetYFx: -4_608, contactDamageSub: 200,
    scoreReward: 2, capacitorValue: 30_000,
    bodyIndex,
    pose: { kind: 'mount', offsetXFx: pivotX, offsetYFx: CANNON_PIVOT_Y_FX },
    attacks: [wingCannonVolley(firstShotDelayTicks)],
    onBreakRevenge: { attack: BREAK_FLAK_BURST },
  };
}

function wingShield(
  id: BossPartId,
  bodyIndex: 1 | 2,
  hingeParentId: BossPartId,
  offsetXFx: number,
  hingeX: number,
  firstShotDelayTicks: number,
): BossPartDef {
  return {
    id, role: 'turret', armorGroup: 0, activeFromPhase: 1, maxHpSub: WING_HP_SUB, armorBps: 0,
    hitboxRadiusFx: 2_816, offsetXFx, offsetYFx: 4_096, contactDamageSub: 200,
    scoreReward: 2, capacitorValue: 30_000,
    bodyIndex,
    // Forward wing shield: stops every non-Rail-Cannon shot here, even a piercing slug.
    blocksShots: true,
    pose: { kind: 'joint', parentId: hingeParentId, offsetXFx: hingeX, offsetYFx: SHIELD_HINGE_Y_FX },
    attacks: [wingShieldFan(firstShotDelayTicks)],
    onBreakRevenge: { attack: BREAK_FLAK_BURST },
  };
}

const WING_RL: BossPartDef = wingCannon(WING_RL_ID, 1, -12_800, CANNON_PIVOT_X_FX, 150);
const WING_RR: BossPartDef = wingCannon(WING_RR_ID, 2, 12_800, -CANNON_PIVOT_X_FX, 270);
const WING_FL: BossPartDef = wingShield(WING_FL_ID, 1, WING_RL_ID, -13_312, -SHIELD_HINGE_X_FX, 135);
const WING_FR: BossPartDef = wingShield(WING_FR_ID, 2, WING_RR_ID, 13_312, SHIELD_HINGE_X_FX, 195);

/** Dorsal thruster pylon: the wing-dock clamp. While it lives it launches citadel rail-drones and sweeps a sky-curtain. */
function pylon(id: BossPartId, offsetXFx: number, beamAngVelAng: number, firstShotDelayTicks: number): BossPartDef {
  return {
    id, role: 'hardpoint', armorGroup: 0, activeFromPhase: 0, maxHpSub: PYLON_HP_SUB, armorBps: 0,
    hitboxRadiusFx: 2_816, offsetXFx, offsetYFx: 1_536, contactDamageSub: 250,
    scoreReward: 2, capacitorValue: 40_000,
    attacks: [pylonSkyCurtain(beamAngVelAng, firstShotDelayTicks)],
    onBreakRevenge: { attack: BREAK_FLAK_BURST },
  };
}

const PYLON_L: BossPartDef = pylon(PYLON_L_ID, -6_656, 2, 110);
const PYLON_R: BossPartDef = pylon(PYLON_R_ID, 6_656, -2, 265);

/** Central Command Core: folded inside the fuselage until every wing and pylon is gone (never armored). */
const CORE: BossPartDef = {
  id: CORE_ID, role: 'core', armorGroup: 0, activeFromPhase: 2, maxHpSub: CORE_HP_SUB, armorBps: 0,
  hitboxRadiusFx: 4_096, offsetXFx: 0, offsetYFx: 0, contactDamageSub: 300,
  scoreReward: 20, capacitorValue: 90_000,
  attacks: [],
  presence: UNDERPASS_DIP,
};

/* ------------------------------------------------------------------ */
/* Sector 6 Boss: Airborne Otakebi (24,800 HP, 3-Body Transforming Sky-Battleship) */
/* ------------------------------------------------------------------ */

export const BOSS_S6_OTAKEBI: BossDef = {
  id: 'boss_s6_otakebi',
  layer: 'air',
  maxHpSub: CORE_HP_SUB,
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 7_200,
  bombDamageCapSub: 86_800, // 3.5% of 24,800 HP
  extendOnDefeat: false,
  // Phase 1: the full wingspan sweeps the sky in one locked grand formation.
  motion: {
    kind: 'swoop_figure8',
    amplitudeXFx: 16_384, // 64 px (fuselage x 71..199 px; the wingtips stay inside the field)
    amplitudeYFx: 3_072, // 12 px
    periodTicks: 480,
  },
  phaseTrigger: 'parts_destroyed',
  hullContactBox: { halfW: 9_216, halfH: 5_632 }, // 36 x 22 logical px
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  // Wing-drones 1 (port) / 2 (starboard). Docked: swept 22.5 deg into the formation. Detached (Phase 2): each rides
  // a 72 x 64 px ellipse about the fuselage, port climbing the left edge and starboard descending the right edge,
  // facing its travel. `orbit_root` places a body by `boss.elapsedTicks`, so the phase is set for a clamp break ~800 t
  // after spawn (the usual Phase 1 length): 1024 * 800 / 6_144 = 133 -> port 512 - 133 = 379, starboard 0 - 133 = -142,
  // and an earlier or later break still ejects each drone outward onto its own flank instead of across the field.
  // Wave 3F: the horizontal radius shrinks 96 px -> 72 px (18_432 fx) so the port drone never pins at x = 0 against
  // the field edge (the fuselage lane is x 95..175 px, so the drones stay at x 23..247 px).
  bodies: [
    {
      offsetXFx: -WING_DRONE_SOCKET_X_FX, offsetYFx: WING_DRONE_SOCKET_Y_FX,
      turnRateAng: 6, speedFx: 256, mode: 'orbit_root',
      orbitRxFx: 18_432, orbitRyFx: 16_384, orbitPeriodTicks: 6_144, orbitStartAng: 379,
      turnAngle1024: -64, turnSpeedAng: 4,
    },
    {
      offsetXFx: WING_DRONE_SOCKET_X_FX, offsetYFx: WING_DRONE_SOCKET_Y_FX,
      turnRateAng: 6, speedFx: 256, mode: 'orbit_root',
      orbitRxFx: 18_432, orbitRyFx: 16_384, orbitPeriodTicks: 6_144, orbitStartAng: -142,
      turnAngle1024: 64, turnSpeedAng: 4,
    },
  ],
  parts: [WING_FL, WING_FR, WING_RL, WING_RR, PYLON_L, PYLON_R, CORE],
  phases: [
    {
      hpThresholdBps: 10_000,
      // Full-Wingspan Sky-Fortress: the wings are docked and dormant (their parts are staged to Phase 2) while the
      // pylons hold the spine clamp conduit, sweep sky-curtains and launch rail-drones. Both pylons dying snaps the
      // clamps and spawns the four wing parts live onto their detached bodies.
      coreAttacks: [FORTRESS_CURTAIN],
      activePartIds: PYLON_PART_IDS,
      tethers: [DOCK_TETHER_SPINE],
      summons: [
        // Wave 3F: one rail-drone per pylon on a 440 t cadence (was 2 alive / 360 t), so summoned rail beams never
        // stack on top of the pylons' own sky-curtains.
        { enemyId: 'enemy_citadel_rail_drone', count: 1, path: 'strafe_h', hpScaleBps: 10_000,
          intervalTicks: 440, initialDelayTicks: 150, maxAlive: 1, phaseAddScoreCap: 6,
          requiresPartId: PYLON_L_ID, spawnFromPart: true },
        { enemyId: 'enemy_citadel_rail_drone', count: 1, path: 'strafe_h', hpScaleBps: 10_000,
          intervalTicks: 440, initialDelayTicks: 330, maxAlive: 1, phaseAddScoreCap: 6,
          requiresPartId: PYLON_R_ID, spawnFromPart: true },
      ],
      spawnEvents: [
        { atTick: 600, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_ambush', coopOnly: true },
      ],
    },
    {
      hpThresholdBps: 6_500,
      // Wing-Drone Separation: the four staged wing parts spawn live at full HP as both wing assemblies physically
      // detach onto their flanking orbits, their shields and thruster cannons come online, and the cannons span the
      // wing-pincer tether while the fuselage darts between. The phase gate is these four parts, so it always plays.
      bodyDetach: [1, 2],
      motion: {
        kind: 'apex_weave',
        amplitudeXFx: 10_240, // 40 px (the fuselage lane sits between the two orbiting wing-drones)
        amplitudeYFx: 2_560, // 10 px
        periodTicks: 320,
        harmonic: 3,
      },
      coreAttacks: [JET_FAN, JET_CROSS_LANCE_VOLLEY],
      activePartIds: WING_DRONE_PART_IDS,
      tethers: [WING_PINCER],
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
        // 2 armored Aegis Ace Commanders escort the separating wing-drones.
        { atTick: 120, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 60,
          xFracBps: 2_400, xStepBps: 5_200, entryOffsetFx: 2_560, hpScaleBps: 25_000,
          path: 'ace_ambush' },
      ],
    },
    {
      hpThresholdBps: 3_000,
      // Folding Interceptor Overtake FROM BELOW: the bare fuselage loops a 676 px circuit — banking down the port
      // flank past y 240 px, under-passing the pilot's lane at y 292 px, climbing the starboard flank (the overtake)
      // and crossing back along the hover line. 1.5 px per tick, no teleports, 20 t dwell on each under-pass end.
      motion: {
        kind: 'waypoints',
        points: [
          { xFx: 30_720, yFx: 24_576, dwellTicks: 0 }, // (120, 96) px: hover line, port of centre
          { xFx: 18_432, yFx: 28_672, dwellTicks: 0 }, // (72, 112) px: bank into the port dive
          { xFx: 10_240, yFx: 40_960, dwellTicks: 0 }, // (40, 160) px
          { xFx: 8_192, yFx: 58_880, dwellTicks: 0 }, // (32, 230) px
          { xFx: 12_288, yFx: 72_192, dwellTicks: 0 }, // (48, 282) px
          { xFx: 18_432, yFx: 74_752, dwellTicks: 20 }, // (72, 292) px: below the pilot, port end
          { xFx: 50_688, yFx: 74_752, dwellTicks: 20 }, // (198, 292) px: under-pass sweep, starboard end
          { xFx: 56_832, yFx: 72_192, dwellTicks: 0 }, // (222, 282) px
          { xFx: 60_928, yFx: 58_880, dwellTicks: 0 }, // (238, 230) px
          { xFx: 58_880, yFx: 40_960, dwellTicks: 0 }, // (230, 160) px: climbing past the pilot
          { xFx: 50_688, yFx: 28_672, dwellTicks: 0 }, // (198, 112) px
          { xFx: 38_400, yFx: 24_576, dwellTicks: 0 }, // (150, 96) px: back on the hover line
        ],
        speedFx: 384, // 1.5 px per tick (90 px/s)
      },
      coreAttacks: [OVERDRIVE_FAN, SKY_LANCE, OVERDRIVE_SPIRAL, JET_CROSS_LANCE_VOLLEY],
      activePartIds: [CORE_ID],
      spawnEvents: [
        { atTick: 160, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 15_000,
          path: 'ace_ambush' },
        { atTick: 420, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 15_000,
          path: 'ace_ambush', coopOnly: true },
      ],
    },
  ],
  pointBlankHazard: null,
  scoreReward: 20,
  timeoutScoreReward: 10,
  fullDismantleBonusScore: 10,
  phaseAddScoreCap: 6,
  antiSlop: {
    signature: 'detaching_wing_drones_and_below_overtake',
    silhouetteShifts: ['detach', 'fold'],
    consequences: {
      [WING_FL_ID]: ['shot_block'],
      [WING_FR_ID]: ['shot_block'],
      [WING_RL_ID]: ['tether'],
      [WING_RR_ID]: ['tether'],
      [PYLON_L_ID]: ['summon', 'tether'],
      [PYLON_R_ID]: ['summon', 'tether'],
    },
    origins: ['hull_center', 'body', 'tether', 'summon', 'below_player'],
  },
};
