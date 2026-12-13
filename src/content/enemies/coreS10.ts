// Fire Sharker — Core Sector 10 enemy tables (Wave 2 S10 Stage/Enemies lane owns this file).
// "Apex Overlord — Stratosphere Ascent, Flagship Deck & Inner Reactor Trench" bespoke roster
// (`assets/sprites/core-s10-units/MAPPING.md`). Every mechanic rides the Core V2 stage primitives in
// `src/sim/systems/stageMechanics.ts` (returning ordnance, linked fences, shield relays, directional armor,
// shutters, T4 `minThreatRank`, T5 `threatTelegraph`); nothing here needs a per-attack `emitters` list, so
// every volley leaves the hull centre (Origin-Readability Law).
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division.
import { ENEMY_BULLET_FAST_FX, ENEMY_BULLET_MED_FX, ENEMY_BULLET_SLOW_FX } from '../../sim/constants';
import type { EnemyAttackDef, EnemyDef } from '../types';

/**
 * Golden-amber prism fence (D-083 primitive 2): the relay spans a dual-source beam to its live partner inside
 * 144 px — 54 t charge telegraph, then a 90 t live fence. Killing either endpoint snaps it
 * (`cancelBeamsForSource`). T5 tightens the charge to 37 t.
 */
const PRISM_FENCE = {
  pattern: 'beam', cooldownTicks: 240, firstShotDelayTicks: 60, rangeFx: 36_864,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
  isBeam: true, bindToSource: true, linkFence: true, telegraphTicks: 54, durationTicks: 90,
  threatTelegraph: { fromThreatRank: 5, bps: 7_000 },
} as const satisfies EnemyAttackDef;

/**
 * Dorsal rail sweep: a 270 px battleship lance bound to the turret, sweeping 42 deg across the deck over its
 * 40 t live window (48 t dashed telegraph). T5 tightens the telegraph to the 24 t floor.
 */
const DORSAL_RAIL_SWEEP = {
  pattern: 'rail_line', cooldownTicks: 240, firstShotDelayTicks: 50, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, beamAngVelAng: 3, telegraphTicks: 48, durationTicks: 40,
  threatTelegraph: { fromThreatRank: 5, bps: 5_000 },
} as const satisfies EnemyAttackDef;

export const CORE_S10_ENEMIES = {
  /**
   * Crimson elite lancer. Swoops across the stratosphere on fast dash / weave splines and throws a boomerang
   * lance: ~176 px out at medium speed, then straight home to the launch point (it retires on arrival), so the
   * lane it left is threatened twice. T4+ adds a tight 3-way needle burst on a second clock.
   */
  enemy_sovereign_royal_guard: {
    id: 'enemy_sovereign_royal_guard', layer: 'air', maxHpSub: 11_000, armorBps: 1_000,
    hitboxRadiusFx: 3_328, moveSpeedFx: 352, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 10_000, score: 500, explosionSize: 'medium', tags: ['aerial'],
    attacks: [
      // Boomerang lance: one exact-aimed needle, 84 t out and 84 t back (one per swoop).
      { pattern: 'aimed', cooldownTicks: 300, firstShotDelayTicks: 24, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: true, returnAfterTicks: 84 },
      // D-084 T4: the wing pairs add a fast 3-way burst between lances (a 5-way fan overdosed the T5 flight lines).
      { pattern: 'aimed', cooldownTicks: 210, firstShotDelayTicks: 110, rangeFx: 92_160,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 3, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true, minThreatRank: 4 },
    ],
  },
  /**
   * Orbiting armored crystal relay (D-083 primitive 2). Spawns in pairs on one flight path: each crystal spans the prism
   * fence to its live partner inside 144 px (the stage script flies them as a descending pair or as a crystal
   * orbit). Without a partner in range the fence clock parks and it only spits prism shards.
   */
  enemy_sovereign_prism_relay: {
    id: 'enemy_sovereign_prism_relay', layer: 'air', maxHpSub: 24_000, armorBps: 1_000,
    hitboxRadiusFx: 2_816, moveSpeedFx: 224, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 12_000, score: 600, explosionSize: 'medium', tags: ['aerial'],
    linkFence: { maxRangeFx: 36_864 },
    attacks: [
      PRISM_FENCE,
      { pattern: 'aimed', cooldownTicks: 180, firstShotDelayTicks: 50, rangeFx: 81_920,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 2, spreadAng: 36, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },
  /**
   * Flagship deck launcher. Shutter-armored: the silo stays closed (shots deflect) for 120 t, then opens its bay
   * for 150 t to lob a pair of catapult shells that brake out ~96 px downrange and linger as armed,
   * shootable mines — break it inside an open window. T4+ adds a 7-orb canister spread on the same open clock.
   */
  enemy_sovereign_catapult_silo: {
    id: 'enemy_sovereign_catapult_silo', layer: 'ground', surface: 'land', maxHpSub: 24_000, armorBps: 1_500,
    hitboxRadiusFx: 4_352, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 16_000, score: 600, explosionSize: 'large', tags: ['structure'],
    shutter: { openTicks: 150, closedTicks: 120 },
    attacks: [
      { pattern: 'aimed', cooldownTicks: 210, firstShotDelayTicks: 40, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 2, spreadAng: 48, bulletRadiusFx: 640, grazeEligible: true,
        ordnanceKind: 'mine', brakeAfterTicks: 44 },
      // D-084 T4: a wide canister spread half a second after the catapult lob.
      { pattern: 'curtain', cooldownTicks: 240, firstShotDelayTicks: 100, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 7, spreadAng: 220, bulletRadiusFx: 512, grazeEligible: true, minThreatRank: 4 },
    ],
  },
  /**
   * Heavy royal gunship (D-083 primitive 3): parks at the hold line and projects a 65% damage-reduction shield
   * onto its 2 nearest escorts inside 100 px. Breaking the projector drops the shield and freezes every
   * recipient's attack clock for 45 t. Its own guns answer with two sweeping flak curtains on offset clocks;
   * T4+ adds a 10-way pressure ring.
   */
  enemy_sovereign_aegis_warden: {
    id: 'enemy_sovereign_aegis_warden', layer: 'air', maxHpSub: 32_000, armorBps: 2_000,
    hitboxRadiusFx: 4_608, moveSpeedFx: 192, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 20_000, score: 1_000, explosionSize: 'large', tags: ['aerial'],
    shieldRelay: { drBps: 6_500, radiusFx: 25_600, maxAllies: 2, staggerTicks: 45 },
    attacks: [
      { pattern: 'curtain', cooldownTicks: 190, firstShotDelayTicks: 60, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 7, spreadAng: 200, bulletRadiusFx: 512, grazeEligible: true },
      { pattern: 'curtain', cooldownTicks: 165, firstShotDelayTicks: 125, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 5, spreadAng: 120, bulletRadiusFx: 384, grazeEligible: true },
      // D-084 T4: a 10-way ring while the shield is up.
      { pattern: 'radial', cooldownTicks: 270, firstShotDelayTicks: 150, rangeFx: 76_800,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 10, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true, minThreatRank: 4 },
    ],
  },
  /**
   * Escort shield pod (D-083 primitive 4). Flies flanking its Aegis Warden: from 40 t before its needle volley
   * until 80 t after, a frontal +-60 deg prow plate soaks 80% of incoming fire and faces the nearest pilot when
   * it unfolds — cross the arc or strip it in the vent window between volleys.
   */
  enemy_sovereign_warden_shield: {
    id: 'enemy_sovereign_warden_shield', layer: 'air', maxHpSub: 7_000, armorBps: 1_500,
    hitboxRadiusFx: 2_304, moveSpeedFx: 192, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 6_000, score: 300, explosionSize: 'small', tags: ['aerial'],
    directionalArmor: { drBps: 8_000, halfAngleAng: 170, stanceAttackIndex: 0, stanceLeadTicks: 40, stanceHoldTicks: 80 },
    attacks: [
      { pattern: 'aimed', cooldownTicks: 165, firstShotDelayTicks: 50, rangeFx: 81_920,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 2, spreadAng: 28, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },
  /**
   * "The Crimson Triarchy" ace (sector mid-boss). One shared hull, three role splines flown as a coordinated
   * elite flight: the Lancer dives, the Vesper spirals, the Binder strafes a crossfire lane, and each ace cycles
   * through all three roles (the `TRIARCHY_*_PATH` splines in `sector10.ts`). Weapons are live on every leg, so a
   * boomerang lance pair, a flak curtain and a T4+ 12-way ring keep coming through every role; the ~11 s flight
   * (673 t of spline) is the kill window — break all three before they fly off.
   */
  enemy_triarchy_ace: {
    id: 'enemy_triarchy_ace', layer: 'air', maxHpSub: 84_000, armorBps: 1_500,
    hitboxRadiusFx: 3_840, moveSpeedFx: 384, contactDamageSub: 250, bonusScore: 5,
    capacitorValue: 32_000, score: 3_000, explosionSize: 'large', medalCount: 3, tags: ['aerial'],
    attacks: [
      // Twin ace lances: ~120 px out at lance speed, then home to the launch point.
      { pattern: 'aimed', cooldownTicks: 180, firstShotDelayTicks: 30, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 2, spreadAng: 36, bulletRadiusFx: 512, grazeEligible: true, returnAfterTicks: 40 },
      { pattern: 'curtain', cooldownTicks: 210, firstShotDelayTicks: 70, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 5, spreadAng: 200, bulletRadiusFx: 512, grazeEligible: true },
      // D-084 T4: a 12-way ring on a slow third clock.
      { pattern: 'radial', cooldownTicks: 240, firstShotDelayTicks: 110, rangeFx: 76_800,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 12, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true, minThreatRank: 4 },
    ],
  },
  /**
   * Massive dorsal battleship turret. Shutter-armored like the silo (120 t closed / 150 t open): each open
   * window fires one telegraphed dorsal rail sweep across the deck, then an aimed 4-shell cluster. T5 tightens
   * the sweep telegraph to the 24 t floor; T4+ adds a canister curtain late in the window.
   */
  enemy_deck_supercannon: {
    id: 'enemy_deck_supercannon', layer: 'ground', surface: 'land', maxHpSub: 36_000, armorBps: 2_000,
    hitboxRadiusFx: 5_120, moveSpeedFx: 0, contactDamageSub: 250, bonusScore: 2,
    capacitorValue: 22_000, score: 1_000, explosionSize: 'large', tags: ['structure'],
    shutter: { openTicks: 150, closedTicks: 120 },
    attacks: [
      DORSAL_RAIL_SWEEP,
      { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 100, rangeFx: 92_160,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 4, spreadAng: 64, bulletRadiusFx: 448, grazeEligible: true },
      // D-084 T4: a canister curtain before the shutter drops.
      { pattern: 'curtain', cooldownTicks: 210, firstShotDelayTicks: 130, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 7, spreadAng: 200, bulletRadiusFx: 512, grazeEligible: true, minThreatRank: 4 },
    ],
  },
} as const satisfies Record<string, EnemyDef>;
