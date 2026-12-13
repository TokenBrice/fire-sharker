// Fire Sharker — Core Sector 8 enemy tables (Wave 2 S8 Stage/Enemies lane owns this file).
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division.
//
// Tempest Trench bespoke roster (`assets/sprites/core-s8-units/MAPPING.md`). Every mechanic rides the Core V2
// stage primitives in `src/sim/systems/stageMechanics.ts`; nothing here needs a per-attack `emitters` list, so
// every volley leaves the hull centre (Origin-Readability Law).
import { ENEMY_BULLET_FAST_FX, ENEMY_BULLET_MED_FX, ENEMY_BULLET_SLOW_FX } from '../../sim/constants';
import type { EnemyDef } from '../types';

export const CORE_S8_ENEMIES = {
  /**
   * Breach / Submerged attack submarine (D-083 primitive 1). One 324 t cycle: 108 t surfaced → 60 t dive-ripple
   * telegraph → 96 t intangible → 60 t surfacing sonar. `phaseOffsetTicks` starts every hull submerged, so a pack
   * arrives as wakes, pings for 60 t and then breaches firing. The attack clock only runs while targetable (228 t
   * per cycle), so the torpedo fan lands once per surfacing. `heavy_rocket` is the slow destructible torpedo round.
   */
  enemy_abyssal_sub: {
    id: 'enemy_abyssal_sub', layer: 'ground', surface: 'sea', maxHpSub: 18_000, armorBps: 1_000,
    hitboxRadiusFx: 4_096, moveSpeedFx: 96, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 14_000, score: 700, explosionSize: 'large', tags: ['armor'],
    submerge: { surfaceTicks: 108, telegraphTicks: 60, submergedTicks: 96, phaseOffsetTicks: 168 },
    attacks: [
      { pattern: 'aimed', cooldownTicks: 228, firstShotDelayTicks: 40, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 3, spreadAng: 72, bulletRadiusFx: 512, grazeEligible: true,
        ordnanceKind: 'heavy_rocket' },
      // D-084 T4: the breach also throws an 8-way pressure ring.
      { pattern: 'radial', cooldownTicks: 324, firstShotDelayTicks: 60, rangeFx: 61_440,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 448, grazeEligible: true,
        minThreatRank: 4 },
    ],
  },
  /**
   * Twin storm-arc pylon (D-083 primitive 2). Spawns in pairs on one `sine` leg: each hull spans the fence to its
   * live partner inside 144 px — 60 t charge telegraph, then a 90 t dual-source beam. Killing either endpoint
   * snaps it (`cancelBeamsForSource`). Without a partner the fence clock parks and it only spits arc needles.
   */
  enemy_arc_link_pylon: {
    id: 'enemy_arc_link_pylon', layer: 'air', maxHpSub: 12_000, armorBps: 500,
    hitboxRadiusFx: 2_560, moveSpeedFx: 224, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 10_000, score: 500, explosionSize: 'medium', tags: ['aerial'],
    linkFence: { maxRangeFx: 36_864 },
    attacks: [
      { pattern: 'beam', cooldownTicks: 210, firstShotDelayTicks: 70, rangeFx: 36_864,
        bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
        isBeam: true, bindToSource: true, linkFence: true, telegraphTicks: 60, durationTicks: 90,
        threatTelegraph: { fromThreatRank: 5, bps: 7_000 } },
      { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 45, rangeFx: 81_920,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },
  /** Drifting cyclone generator: one crisp 8-way squall ring every 150 t, anchored on the nearest pilot. */
  enemy_squall_vortex_pod: {
    id: 'enemy_squall_vortex_pod', layer: 'air', maxHpSub: 15_000, armorBps: 500,
    hitboxRadiusFx: 3_072, moveSpeedFx: 224, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 12_000, score: 600, explosionSize: 'medium', tags: ['aerial'],
    attacks: [
      { pattern: 'radial', cooldownTicks: 150, firstShotDelayTicks: 60, rangeFx: 76_800,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 512, grazeEligible: true },
    ],
  },
  /**
   * Armored rig shield-relay turret (D-083 primitive 3): 65% damage reduction for its 2 nearest non-boss allies
   * inside 72 px. Breaking the projector drops the shield and freezes every recipient's attack clock for 45 t.
   */
  enemy_aegis_rig_projector: {
    id: 'enemy_aegis_rig_projector', layer: 'ground', maxHpSub: 18_000, armorBps: 1_000,
    hitboxRadiusFx: 3_584, moveSpeedFx: 0, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 16_000, score: 750, explosionSize: 'medium', tags: ['structure'],
    shieldRelay: { drBps: 6_500, radiusFx: 18_432, maxAllies: 2, staggerTicks: 45 },
    attacks: [
      { pattern: 'aimed', cooldownTicks: 165, firstShotDelayTicks: 70, rangeFx: 76_800,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },
  /**
   * Storm-charge buoy (D-083 primitive 7): pops into an `arc_discharge` — 12,000 SubHp of chain lightning through
   * up to 4 nearby units, 160 px per hop — wherever it dies, so a cluster of buoys and escorts detonates in a
   * cascade. Left alone it vents a 6-way static ring every 240 t.
   */
  enemy_storm_buoy: {
    id: 'enemy_storm_buoy', layer: 'ground', surface: 'sea', maxHpSub: 8_000, armorBps: 0,
    hitboxRadiusFx: 2_304, moveSpeedFx: 32, contactDamageSub: 100, bonusScore: 2,
    capacitorValue: 9_000, score: 400, explosionSize: 'medium', medalCount: 2,
    onDeathTrigger: 'arc_discharge', tags: ['structure'],
    attacks: [
      { pattern: 'radial', cooldownTicks: 240, firstShotDelayTicks: 150, rangeFx: 61_440,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 6, spreadAng: 1_024, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },
  /**
   * S8 mid-boss "Hydro-Carrier": a diving carrier (360 t cycle: 150 t surfaced → 60 t dive ripple → 90 t
   * intangible → 60 t sonar). `sea_drift` + `isMiniBoss` brakes it mid-screen for a 390 t kill window; the stage
   * script launches a Storm-Skiff squadron from the trench at each surfacing. 330,000 SubHp (2.9 s analytic par
   * TTK at Spread Lv 6, well inside the 12 s mini-boss ceiling) lets a mid-skill pilot see the full submerge →
   * resurface lap before it dies, so the age-360 re-surface squadron launches instead of being cancelled by death.
   */
  enemy_hydro_carrier: {
    id: 'enemy_hydro_carrier', layer: 'ground', surface: 'sea', maxHpSub: 330_000, armorBps: 2_000,
    hitboxRadiusFx: 6_144, moveSpeedFx: 64, contactDamageSub: 300, bonusScore: 5,
    capacitorValue: 45_000, score: 4_000, explosionSize: 'large', medalCount: 4,
    submerge: { surfaceTicks: 150, telegraphTicks: 60, submergedTicks: 90 }, tags: ['armor'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 180, firstShotDelayTicks: 50, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 5, spreadAng: 128, bulletRadiusFx: 512, grazeEligible: true,
        ordnanceKind: 'heavy_rocket' },
      { pattern: 'aimed', cooldownTicks: 95, firstShotDelayTicks: 30, rangeFx: 81_920,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 3, spreadAng: 36, bulletRadiusFx: 384, grazeEligible: true },
      // D-084 T4: a 12-way depth-charge ring while surfaced.
      { pattern: 'radial', cooldownTicks: 300, firstShotDelayTicks: 120, rangeFx: 76_800,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 12, spreadAng: 1_024, bulletRadiusFx: 512, grazeEligible: true,
        minThreatRank: 4 },
    ],
  },
  /** Banked storm-skiff interceptor: fast spline flyers throwing paired needle bursts on their live legs. */
  enemy_storm_skiff: {
    id: 'enemy_storm_skiff', layer: 'air', maxHpSub: 9_000, armorBps: 0,
    hitboxRadiusFx: 3_072, moveSpeedFx: 384, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 8_000, score: 400, explosionSize: 'small', tags: ['aerial'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 110, firstShotDelayTicks: 30, rangeFx: 76_800,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 2, spreadAng: 24, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },
} as const satisfies Record<string, EnemyDef>;
