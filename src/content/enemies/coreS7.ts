// Fire Sharker — Core Sector 7 enemy tables (Wave 2 S7 Stage/Enemies lane owns this file).
// "Volcanic Caldera — Tectonic Breach" bespoke roster, built on the StageMechanics v8 primitives
// (`directionalArmor`, `submerge`, `splitOnDeath`, `onDeathTrigger`, T4 `minThreatRank`, T5 `threatTelegraph`).
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division.
import { ENEMY_BULLET_FAST_FX, ENEMY_BULLET_MED_FX, ENEMY_BULLET_SLOW_FX } from '../../sim/constants';
import type { EnemyDef } from '../types';

export const CORE_S7_ENEMIES = {
  // Heavy hex-tread basalt mech. Frontal ±60° prow shield (80% DR) unfolds 48t before its ram volley and holds
  // through the 48t committed ram; the 72t recovery (cooldown 169 - 48 - 49) is the flank / unload window. The
  // first shield comes up 11t after spawn so a fresh phalanx is never a free kill.
  // The stance faces the nearest pilot when it unfolds, so every plane can cross the arc during the telegraph.
  enemy_caldera_phalanx: {
    id: 'enemy_caldera_phalanx', layer: 'ground', surface: 'land', maxHpSub: 24_000, armorBps: 1_500,
    hitboxRadiusFx: 4_096, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 18_000, score: 900, explosionSize: 'large', tags: ['armor'],
    directionalArmor: {
      drBps: 8_000, halfAngleAng: 170, stanceAttackIndex: 0, stanceLeadTicks: 48, stanceHoldTicks: 96,
    },
    attacks: [
      // Committed ram: a tight 3-slug fan at the pilot's position when the charge lands.
      { pattern: 'aimed', cooldownTicks: 169, firstShotDelayTicks: 60, rangeFx: 92_160,
        bulletShape: 'diamond', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 3, spreadAng: 72, bulletRadiusFx: 512, grazeEligible: true },
      // T4+ wrinkle: the dorsal vents add a 7-orb flare fan half a second after the ram.
      { pattern: 'curtain', cooldownTicks: 169, firstShotDelayTicks: 90, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 7, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true, minThreatRank: 4 },
    ],
  },

  // Magma ambusher. Breach cycle (348t): 108t surfaced lobbing molten bursts -> 60t dive ripple ->
  // 120t intangible under the basalt -> 60t surfacing sonar. The phase offset makes a fresh burrower arrive
  // already under the crust, surface mid-screen on its sonar telegraph, fire, and re-burrow.
  enemy_slag_burrower: {
    id: 'enemy_slag_burrower', layer: 'ground', surface: 'land', maxHpSub: 14_000, armorBps: 500,
    hitboxRadiusFx: 3_584, moveSpeedFx: 0, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 12_000, score: 550, explosionSize: 'medium', tags: ['armor'],
    submerge: { surfaceTicks: 108, telegraphTicks: 60, submergedTicks: 120, phaseOffsetTicks: 168 },
    attacks: [
      // Lobbed molten burst: three slow orbs fanned around the pilot.
      { pattern: 'curtain', cooldownTicks: 54, firstShotDelayTicks: 30, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 3, spreadAng: 120, bulletRadiusFx: 512, grazeEligible: true },
      // T4+ wrinkle: a tracked magma geyser lance fired on the dive ripple; T5 tightens its 40t telegraph
      // to the 24t floor.
      { pattern: 'beam', cooldownTicks: 220, firstShotDelayTicks: 150, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
        isBeam: true, bindToSource: true, beamLengthFx: 61_440, telegraphTicks: 40, durationTicks: 24,
        threatTelegraph: { bps: 6_000 }, minThreatRank: 4 },
    ],
  },

  // Swift flare dart. Sweeping spline dives (16-dir art) whose flare rounds boomerang back to the launch point.
  enemy_cinder_kamikaze: {
    id: 'enemy_cinder_kamikaze', layer: 'air', maxHpSub: 6_500, armorBps: 0,
    hitboxRadiusFx: 2_560, moveSpeedFx: 480, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 6_000, score: 300, explosionSize: 'small', tags: ['aerial'],
    attacks: [
      // Flare volley: two diamonds fly ~88 px out, then swing home to the launch point.
      { pattern: 'aimed', cooldownTicks: 96, firstShotDelayTicks: 24, rangeFx: 92_160,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 2, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true, returnAfterTicks: 42 },
      // T4+ wrinkle: a faster 3-way needle fan with a shorter return leg.
      { pattern: 'aimed', cooldownTicks: 128, firstShotDelayTicks: 64, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 3, spreadAng: 96, bulletRadiusFx: 384, grazeEligible: true, returnAfterTicks: 30, minThreatRank: 4 },
    ],
  },

  // Floating slag mine-pod. Death releases 4 braking ember bomblets that settle inside one 44 px chain radius:
  // shoot one and the chain detonation clears the whole cluster.
  enemy_pyro_cluster_pod: {
    id: 'enemy_pyro_cluster_pod', layer: 'air', maxHpSub: 36_000, armorBps: 500,
    hitboxRadiusFx: 3_072, moveSpeedFx: 192, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 14_000, score: 650, explosionSize: 'medium', tags: ['aerial'],
    splitOnDeath: {
      count: 4, spreadAng: 1_024, speedFx: 128, brakeAfterTicks: 16, chainRadiusFx: 11_264,
      damageSub: 150, radiusFx: 1_280, maxAgeTicks: 240,
    },
    attacks: [
      // Slag glob: a slow, shootable mine lobbed at the pilot.
      { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 60, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: true, ordnanceKind: 'mine' },
      // T4+ wrinkle: a pressure-burst curtain under the glob.
      { pattern: 'curtain', cooldownTicks: 180, firstShotDelayTicks: 110, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 5, spreadAng: 200, bulletRadiusFx: 512, grazeEligible: true, minThreatRank: 4 },
    ],
  },

  // Destructible basalt cooling valve. Bursting it fires a Slag Surge where it stood: a 30t telegraph +
  // 90t live magma column that wipes every ground unit in its lane, doubling per kill (up to x8).
  enemy_slag_valve: {
    id: 'enemy_slag_valve', layer: 'ground', surface: 'land', maxHpSub: 9_600, armorBps: 0,
    hitboxRadiusFx: 3_584, moveSpeedFx: 0, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 10_000, score: 450, explosionSize: 'large', medalCount: 2,
    tags: ['structure'], onDeathTrigger: 'slag_surge', attacks: [],
  },

  // S7 mid-boss "Ignis Drill" head: the twin-auger boring body of the articulated convoy (custom spline).
  // Elite body: 5.4 s par TTK at Spread Lv6 once scaled 1.28x (~9 s for the whole convoy); the trailing
  // segments below form the rest of the worm.
  enemy_ignis_drill_head: {
    id: 'enemy_ignis_drill_head', layer: 'ground', surface: 'land', maxHpSub: 480_000, armorBps: 2_000,
    hitboxRadiusFx: 5_120, moveSpeedFx: 128, contactDamageSub: 300, bonusScore: 5,
    capacitorValue: 42_000, score: 3_500, explosionSize: 'large', tags: ['armor'],
    attacks: [
      // Magma fan: 5-orb curtain ahead of the bore.
      { pattern: 'curtain', cooldownTicks: 120, firstShotDelayTicks: 90, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 5, spreadAng: 160, bulletRadiusFx: 512, grazeEligible: true },
      // T4+ wrinkle: a bore-aligned fissure lance bound to the hull; T5 tightens 48t to the 24t floor.
      { pattern: 'rail_line', cooldownTicks: 200, firstShotDelayTicks: 150, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
        isBeam: true, bindToSource: true, beamLengthFx: 61_440, telegraphTicks: 48, durationTicks: 30,
        threatTelegraph: { bps: 5_000 }, minThreatRank: 4 },
    ],
  },

  // Ignis Drill body segment: rides the same convoy spline behind the head, fanning magma and seeding
  // fissure mines along the bore line. Its cruise speed must equal the head's so the convoy keeps its spacing.
  enemy_ignis_drill_seg: {
    id: 'enemy_ignis_drill_seg', layer: 'ground', surface: 'land', maxHpSub: 96_000, armorBps: 1_500,
    hitboxRadiusFx: 3_840, moveSpeedFx: 128, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 16_000, score: 1_000, explosionSize: 'medium', tags: ['armor'],
    attacks: [
      { pattern: 'curtain', cooldownTicks: 132, firstShotDelayTicks: 120, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 5, spreadAng: 144, bulletRadiusFx: 512, grazeEligible: true },
      // Fissure mine: a stationary shootable mine left on the bore line.
      { pattern: 'curtain', cooldownTicks: 210, firstShotDelayTicks: 150, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: 0,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 768, grazeEligible: true, ordnanceKind: 'mine' },
      // T4+ wrinkle: an 8-way pressure burst from the dorsal valve.
      { pattern: 'radial', cooldownTicks: 240, firstShotDelayTicks: 200, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 512, grazeEligible: true, minThreatRank: 4 },
    ],
  },
} as const satisfies Record<string, EnemyDef>;
