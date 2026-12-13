// Fire Sharker — Core Sector 9 enemy tables (Wave 2 S9 Stage/Enemies lane owns this file).
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division.
//
// "Iron Bastion — Fortress Infiltration & Trench Siege" bespoke roster (NB3 `core-s9-units`):
//   Outer perimeter   rail_mortar_wagon · mirror_escort · bastille_drone · rail_hound · searchlight_tower
//   Trench infrastructure   conduit_relay · bastion_aegis_projector · blast_door_l / blast_door_r
//   Mid-boss "Ironwake" 5-car siege train   ironwake_loco (lead) · ironwake_coupler · ironwake_armor ·
//   ironwake_flak · ironwake_cannon
import { ENEMY_BULLET_MED_FX, ENEMY_BULLET_SLOW_FX } from '../../sim/constants';
import type { EnemyAttackDef, EnemyDef } from '../types';

/**
 * Searchlight sniper rail shared by the deck towers and the Ironwake headlamp: fired by `stepSearchlights` at
 * the pilot's snapshotted lock position (never by the attack clock — both carriers park it on a 9_999t timer).
 * 36t dashed line, then an 18t live lane.
 */
const SEARCHLIGHT_RAIL = {
  pattern: 'rail_line', cooldownTicks: 9_999, firstShotDelayTicks: 9_999, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 896, grazeEligible: true,
  isBeam: true, telegraphTicks: 36, durationTicks: 18,
} as const satisfies EnemyAttackDef;

/** Twin 4 px siege lasers, 270 px long (bound to the emitter; 45t charge, then the live lane). */
const SIEGE_RAIL = {
  pattern: 'rail_line', cooldownTicks: 240, firstShotDelayTicks: 110, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 2, spreadAng: 28, bulletRadiusFx: 1_024, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 45, durationTicks: 30,
} as const satisfies EnemyAttackDef;

export const CORE_S9_ENEMIES = {
  /** Armored rail artillery: lobbed shells brake out and linger as armed, shootable mines along the track. */
  enemy_rail_mortar_wagon: {
    id: 'enemy_rail_mortar_wagon', layer: 'ground', surface: 'land', maxHpSub: 26_000, armorBps: 1_500,
    hitboxRadiusFx: 3_840, moveSpeedFx: 64, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 16_000, score: 800, explosionSize: 'large', medalCount: 1, tags: ['armor'],
    attacks: [
      { pattern: 'curtain', cooldownTicks: 170, firstShotDelayTicks: 70, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 2, spreadAng: 64, bulletRadiusFx: 896, grazeEligible: true,
        ordnanceKind: 'mine', brakeAfterTicks: 42 },
      { pattern: 'aimed', cooldownTicks: 240, firstShotDelayTicks: 125, rangeFx: 92_160,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },
  /**
   * Chrome interceptor. From 36t before its burst the mirror stance stands for 42t and answers frontal fire from
   * beyond 48 px with one counter needle per stance — flank it or rush it point-blank, then punish the amber vent.
   */
  enemy_mirror_escort: {
    id: 'enemy_mirror_escort', layer: 'air', maxHpSub: 8_000, armorBps: 1_000,
    hitboxRadiusFx: 2_816, moveSpeedFx: 384, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 11_000, score: 550, explosionSize: 'medium', tags: ['aerial'],
    directionalArmor: {
      drBps: 8_000, halfAngleAng: 170, stanceAttackIndex: 0, stanceLeadTicks: 36, stanceHoldTicks: 42,
      reflector: true, reflectorMinRangeFx: 12_288,
      reflectAttack: { pattern: 'aimed', cooldownTicks: 60, firstShotDelayTicks: 0, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 384, grazeEligible: true },
    },
    attacks: [
      { pattern: 'aimed', cooldownTicks: 195, firstShotDelayTicks: 60, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 2, spreadAng: 28, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },
  /** Broad slab-armored flying shield-wall: the prow soaks 80% of frontal fire while its burst charges, then vents. */
  enemy_bastille_drone: {
    id: 'enemy_bastille_drone', layer: 'air', maxHpSub: 12_000, armorBps: 1_500,
    hitboxRadiusFx: 3_328, moveSpeedFx: 256, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 14_000, score: 700, explosionSize: 'medium', tags: ['aerial'],
    directionalArmor: { drBps: 8_000, halfAngleAng: 170, stanceAttackIndex: 0, stanceLeadTicks: 48, stanceHoldTicks: 66 },
    attacks: [
      { pattern: 'aimed', cooldownTicks: 190, firstShotDelayTicks: 55, rangeFx: 92_160,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 3, spreadAng: 56, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },
  /** Low six-wheel rail skimmer: sprints the steel lanes on `custom:7..11` splines, bursting between hops. */
  enemy_rail_hound: {
    id: 'enemy_rail_hound', layer: 'ground', surface: 'land', maxHpSub: 8_000, armorBps: 500,
    hitboxRadiusFx: 2_816, moveSpeedFx: 384, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 9_500, score: 450, explosionSize: 'small', tags: ['armor'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 165, firstShotDelayTicks: 30, rangeFx: 81_920,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 2, spreadAng: 24, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },
  /**
   * Deck-edge tower: a non-lethal pale-gold cone sweeps a triangle wave around straight down. A pilot held in it
   * for 45t is sniped at that snapshotted position. The cone dies with the tower.
   */
  enemy_searchlight_tower: {
    id: 'enemy_searchlight_tower', layer: 'ground', surface: 'land', maxHpSub: 10_000, armorBps: 1_000,
    hitboxRadiusFx: 3_328, moveSpeedFx: 0, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 12_000, score: 600, explosionSize: 'medium', tags: ['structure'],
    searchlight: { halfAngleAng: 48, sweepAngVelAng: 2, sweepHalfAng: 80, lockTicks: 45, railAttackIndex: 0 },
    attacks: [SEARCHLIGHT_RAIL],
  },
  /**
   * Destructible copper power junction. It feeds the trench defenses (65% relay DR on its 2 nearest allies) and
   * its overload shatters every live stage blast door / laser gate, dropping each one's hidden Medal Cache.
   */
  enemy_conduit_relay: {
    id: 'enemy_conduit_relay', layer: 'ground', surface: 'land', maxHpSub: 8_000, armorBps: 500,
    hitboxRadiusFx: 2_816, moveSpeedFx: 0, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 10_000, score: 500, explosionSize: 'medium', medalCount: 2, tags: ['structure'],
    shieldRelay: { drBps: 6_500, radiusFx: 19_456, maxAllies: 2, staggerTicks: 45 },
    onDeathTrigger: 'shatter_door',
    attacks: [],
  },
  /** Fortress shield-relay dish: 65% DR on its 2 nearest defenders inside 160 px; breaking it staggers them 45t. */
  enemy_bastion_aegis_projector: {
    id: 'enemy_bastion_aegis_projector', layer: 'ground', surface: 'land', maxHpSub: 15_000, armorBps: 1_000,
    hitboxRadiusFx: 3_328, moveSpeedFx: 0, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 15_000, score: 750, explosionSize: 'medium', tags: ['structure'],
    shieldRelay: { drBps: 6_500, radiusFx: 40_960, maxAllies: 2, staggerTicks: 45 },
    attacks: [
      { pattern: 'radial', cooldownTicks: 230, firstShotDelayTicks: 90, rangeFx: 76_800,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },
  /** Heavy riveted gate leaf (port half): a sieging laser fence rakes below it; brute force also trips the gate shatter. */
  enemy_blast_door_l: {
    id: 'enemy_blast_door_l', layer: 'ground', surface: 'land', maxHpSub: 26_000, armorBps: 2_500,
    hitboxRadiusFx: 5_120, moveSpeedFx: 0, contactDamageSub: 250, bonusScore: 2,
    capacitorValue: 18_000, score: 900, explosionSize: 'large', medalCount: 1, tags: ['structure'],
    onDeathTrigger: 'shatter_door',
    attacks: [
      { pattern: 'rail_line', cooldownTicks: 215, firstShotDelayTicks: 95, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 896, grazeEligible: true,
        isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 45, durationTicks: 36 },
    ],
  },
  /** Heavy riveted gate leaf (starboard half): mirrors `_l`, its laser fence offset half a cycle. */
  enemy_blast_door_r: {
    id: 'enemy_blast_door_r', layer: 'ground', surface: 'land', maxHpSub: 26_000, armorBps: 2_500,
    hitboxRadiusFx: 5_120, moveSpeedFx: 0, contactDamageSub: 250, bonusScore: 2,
    capacitorValue: 18_000, score: 900, explosionSize: 'large', medalCount: 1, tags: ['structure'],
    onDeathTrigger: 'shatter_door',
    attacks: [
      { pattern: 'rail_line', cooldownTicks: 215, firstShotDelayTicks: 205, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 896, grazeEligible: true,
        isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 45, durationTicks: 36 },
    ],
  },
  /**
   * "Ironwake" lead locomotive (sector mini-boss). Halts with the convoy on the center rail (`custom:0`); its
   * sweeping headlamp locks a pilot for the same 36t sniper rail the deck towers use. The riveted prow plate
   * unfolds 26t before every flak curtain and holds 26t past it (80% frontal DR): a frontal assault during the
   * flash is wasted, so strip the couplers and cars in the vent windows or cross the arc.
   */
  enemy_ironwake_loco: {
    id: 'enemy_ironwake_loco', layer: 'ground', surface: 'land', maxHpSub: 308_000, armorBps: 2_500,
    hitboxRadiusFx: 5_120, moveSpeedFx: 400, contactDamageSub: 300, bonusScore: 5,
    capacitorValue: 45_000, score: 4_200, explosionSize: 'large', medalCount: 3, tags: ['armor'],
    directionalArmor: { drBps: 8_000, halfAngleAng: 170, stanceAttackIndex: 0, stanceLeadTicks: 26, stanceHoldTicks: 26 },
    searchlight: { halfAngleAng: 64, sweepAngVelAng: 2, sweepHalfAng: 60, lockTicks: 45, railAttackIndex: 2 },
    attacks: [
      { pattern: 'curtain', cooldownTicks: 150, firstShotDelayTicks: 70, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 5, spreadAng: 170, bulletRadiusFx: 512, grazeEligible: true },
      { pattern: 'aimed', cooldownTicks: 240, firstShotDelayTicks: 125, rangeFx: 92_160,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
      SEARCHLIGHT_RAIL,
    ],
  },
  /** Heavy sloped convoy car: 80% frontal plate while its burst charges — strip it in the vent window. */
  enemy_ironwake_armor: {
    id: 'enemy_ironwake_armor', layer: 'ground', surface: 'land', maxHpSub: 56_000, armorBps: 2_000,
    hitboxRadiusFx: 4_096, moveSpeedFx: 400, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 18_000, score: 1_100, explosionSize: 'large', tags: ['armor'],
    directionalArmor: { drBps: 8_000, halfAngleAng: 170, stanceAttackIndex: 0, stanceLeadTicks: 50, stanceHoldTicks: 64 },
    attacks: [
      { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 70, rangeFx: 92_160,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 3, spreadAng: 56, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },
  /** Twin-turret rotary flak railcar: a slow ring of flak, then a faster needle ring on an offset clock. */
  enemy_ironwake_flak: {
    id: 'enemy_ironwake_flak', layer: 'ground', surface: 'land', maxHpSub: 46_000, armorBps: 1_500,
    hitboxRadiusFx: 4_096, moveSpeedFx: 400, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 16_000, score: 1_000, explosionSize: 'large', tags: ['armor'],
    attacks: [
      { pattern: 'radial', cooldownTicks: 180, firstShotDelayTicks: 60, rangeFx: 76_800,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 10, spreadAng: 1_024, bulletRadiusFx: 448, grazeEligible: true },
      { pattern: 'radial', cooldownTicks: 135, firstShotDelayTicks: 128, rangeFx: 76_800,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 6, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },
  /** Heavy dual-rail siege cannon railcar: two 270 px siege lasers walk the lane in front of the convoy. */
  enemy_ironwake_cannon: {
    id: 'enemy_ironwake_cannon', layer: 'ground', surface: 'land', maxHpSub: 52_000, armorBps: 1_500,
    hitboxRadiusFx: 4_352, moveSpeedFx: 400, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 18_000, score: 1_200, explosionSize: 'large', tags: ['armor'],
    attacks: [SIEGE_RAIL],
  },
  /**
   * Forged knuckle coupler between two cars: a shield-relay projector feeding the car behind it (65% DR inside
   * 26.25 px — the car ahead sits at 27.5 px, out of reach). Snapping it staggers that car 45t and pays out.
   */
  enemy_ironwake_coupler: {
    id: 'enemy_ironwake_coupler', layer: 'ground', surface: 'land', maxHpSub: 14_000, armorBps: 500,
    hitboxRadiusFx: 2_048, moveSpeedFx: 400, contactDamageSub: 100, bonusScore: 2,
    capacitorValue: 12_000, score: 600, explosionSize: 'small', medalCount: 1, tags: ['structure'],
    shieldRelay: { drBps: 6_500, radiusFx: 6_720, maxAllies: 2, staggerTicks: 45 },
    attacks: [],
  },
} as const satisfies Record<string, EnemyDef>;
