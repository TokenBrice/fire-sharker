// Fire Sharker v0.6 — Unique Classic 10-Stage Campaign Bosses (Stages 2–10; Stage 1 has 2 mini-bosses & no end boss).
//
// Each boss follows its own decoded 68K handler from the 1990 Mega Drive ROM (`BOSS_TBL` records,
// RE report `spawns/REPORT.md` §3), mapped onto Fire Sharker's `BossDef` attack vocabulary:
//   - ROM "aimed big-bullet fan"      -> `aimed` with `bulletCount` + `spreadAng` (total fan width, 1024 = 360°)
//   - ROM "straight-down volley"      -> `curtain` (fan centred on `ANGLE_DOWN`)
//   - ROM "rotating arms / stream"    -> `spiral` (`spreadAng` = angle between arms, rotates per encounter tick)
//   - ROM "N-shot ring"               -> `radial` (`spreadAng` = total arc, evenly split across `bulletCount`)
//   - ROM "rail cannon"               -> bound `rail_line` beam with a readable telegraph
// Part ids & logical offsets are locked with the 2× boss sprites (`offsetFx = offsetPx * 256`).
//
// Tuning targets: 25–50 s TTK at Starter Lv 2–6, generous 120 s (`7_200` tick) timeouts, every pattern
// telegraphed by a `firstShotDelayTicks` lead-in and gapped wide enough to dodge at cruise speed.
//
// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_FAST_FX,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
} from '../../sim/constants';
import { divTrunc } from '../../sim/math/fixed';
import type {
  BossDef,
  BossId,
  BossMotionDef,
  BossPartDef,
  BossPartRole,
  BossPhaseDef,
  BossPartId,
  EnemyAttackDef,
  EnemyAttackPattern,
  EnemyBulletShape,
  SpawnEventDef,
} from '../types';

export type ClassicBossId =
  | 'boss_c2_gantry'
  | 'boss_c3_battleship'
  | 'boss_c4_rail_dome'
  | 'boss_c5_hover_tank'
  | 'boss_c6_super_bomber'
  | 'boss_c7_bomber_trio'
  | 'boss_c8_carrier'
  | 'boss_c9_hovercraft_trio'
  | 'boss_c10_mega_fortress';

/** Canonical 90 s Classic boss timeout (inside `bossBudgets` 4_500..5_400 band, with 35–60 s safety margin). */
export const CLASSIC_BOSS_TIMEOUT_TICKS = 5_400;
/** Classic boss HP pacing scale (80% of raw table so every boss clears briskly in 25–52 s with zero timeouts). */
const CLASSIC_BOSS_HP_PACING_NUM = 8;
const CLASSIC_BOSS_HP_PACING_DEN = 10;

/** One logical px in Q24.8 fixed point. */
const PX = 256;
const RANGE_FX = 92_160;

/* ------------------------------------------------------------------ */
/* Compact integer builders                                            */
/* ------------------------------------------------------------------ */

interface AttackOpts {
  readonly cd: number;
  readonly delay: number;
  readonly count: number;
  readonly spread: number;
  readonly speed?: number;
  readonly shape?: EnemyBulletShape;
  readonly radius?: number;
  readonly damage?: number;
  readonly spiralAng?: number;
  readonly spiralDir?: 1 | -1;
}

function atk(pattern: EnemyAttackPattern, o: AttackOpts): EnemyAttackDef {
  const base: EnemyAttackDef = {
    pattern,
    cooldownTicks: o.cd,
    firstShotDelayTicks: o.delay,
    rangeFx: RANGE_FX,
    bulletShape: o.shape ?? 'orb',
    bulletDamageSub: o.damage ?? 100,
    bulletSpeedFx: o.speed ?? ENEMY_BULLET_MED_FX,
    bulletCount: o.count,
    spreadAng: o.spread,
    bulletRadiusFx: o.radius ?? 512,
    grazeEligible: true,
  };
  if (o.spiralAng === undefined && o.spiralDir === undefined) return base;
  return {
    ...base,
    ...(o.spiralAng !== undefined ? { spiralAngPerTick: o.spiralAng } : {}),
    ...(o.spiralDir !== undefined ? { spiralDir: o.spiralDir } : {}),
  };
}

/** Telegraphed, source-bound downward rail-cannon beam (`rail_line`). */
function railBeam(cd: number, delay: number, lengthPx: number): EnemyAttackDef {
  return {
    pattern: 'rail_line',
    cooldownTicks: cd,
    firstShotDelayTicks: delay,
    rangeFx: RANGE_FX,
    bulletShape: 'needle',
    bulletDamageSub: 150,
    bulletSpeedFx: 0,
    bulletCount: 1,
    spreadAng: 0,
    bulletRadiusFx: 1_024,
    grazeEligible: true,
    isBeam: true,
    bindToSource: true,
    beamLengthFx: lengthPx * PX,
    telegraphTicks: 54,
    durationTicks: 30,
  };
}

interface PartOpts {
  readonly armorGroup?: number;
  readonly armorBps?: number;
  readonly radiusPx?: number;
  readonly salvage?: number;
  readonly fragments?: number;
  readonly slidePx?: number;
  readonly slidePeriodTicks?: number;
  readonly activeFromPhase?: number;
}

function part(
  id: BossPartId,
  role: BossPartRole,
  offsetXPx: number,
  offsetYPx: number,
  maxHpSub: number,
  attacks: readonly EnemyAttackDef[],
  o: PartOpts = {},
): BossPartDef {
  const isCore = role === 'core';
  const def: BossPartDef = {
    id,
    role,
    armorGroup: o.armorGroup ?? 0,
    maxHpSub,
    armorBps: o.armorBps ?? 0,
    hitboxRadiusFx: (o.radiusPx ?? (isCore ? 16 : 11)) * PX,
    offsetXFx: offsetXPx * PX,
    offsetYFx: offsetYPx * PX,
    contactDamageSub: isCore ? 300 : 200,
    salvageReward: o.salvage ?? (isCore ? 18 : 2),
    fragmentProgress: o.fragments ?? (isCore ? 0 : 20),
    capacitorValue: isCore ? 70_000 : 24_000,
    attacks,
  };
  if (o.slidePx === undefined && o.activeFromPhase === undefined) return def;
  return {
    ...def,
    ...(o.slidePx !== undefined
      ? { slideOffsetXFx: o.slidePx * PX, slidePeriodTicks: o.slidePeriodTicks ?? 240 }
      : {}),
    ...(o.activeFromPhase !== undefined ? { activeFromPhase: o.activeFromPhase } : {}),
  };
}

/** Phase-2 recovery power carrier (one guaranteed P per boss, matching the Core boss convention). */
function powerBlimp(atTick: number, xFracBps: number): SpawnEventDef {
  return {
    atTick,
    enemyId: 'enemy_red_blimp',
    count: 1,
    spacingTicks: 0,
    xFracBps,
    xStepBps: 0,
    entryOffsetFx: 4_096,
    hpScaleBps: 10_000,
    path: 'hover_then_leave',
    guaranteedDrop: 'power',
  };
}

interface ClassicBossOpts {
  readonly id: ClassicBossId;
  readonly layer: 'ground' | 'air';
  readonly maxHpSub: number;
  readonly extendOnDefeat: boolean;
  readonly motion: BossMotionDef;
  readonly hoverYPx: number;
  readonly parts: readonly BossPartDef[];
  readonly phases: readonly BossPhaseDef[];
  readonly salvageReward: number;
  readonly hullHalfWPx?: number;
  readonly hullHalfHPx?: number;
}

function classicBoss(o: ClassicBossOpts): BossDef {
  const pacedMaxHp = divTrunc(o.maxHpSub * CLASSIC_BOSS_HP_PACING_NUM, CLASSIC_BOSS_HP_PACING_DEN);
  const pacedParts: readonly BossPartDef[] = o.parts.map((p) => ({
    ...p,
    maxHpSub: divTrunc(p.maxHpSub * CLASSIC_BOSS_HP_PACING_NUM, CLASSIC_BOSS_HP_PACING_DEN),
  }));
  const def: BossDef = {
    id: o.id,
    layer: o.layer,
    maxHpSub: pacedMaxHp,
    coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
    coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
    timeoutTicks: CLASSIC_BOSS_TIMEOUT_TICKS,
    bombDamageCapSub: divTrunc(pacedMaxHp * 35, 1_000),
    extendOnDefeat: o.extendOnDefeat,
    motion: o.motion,
    phaseTrigger: 'core_hp',
    entrySpeedFx: 384,
    hoverYFx: o.hoverYPx * PX,
    contactDamageSub: 300,
    parts: pacedParts,
    phases: o.phases,
    pointBlankHazard: null,
    salvageReward: o.salvageReward,
    timeoutSalvageReward: divTrunc(o.salvageReward, 2),
    firstClearBlueprintId: 'bp_mod_shield_graze_siphon',
    duplicateBlueprintSalvage: 16,
    fullDismantleBonusSalvage: 10,
    fullDismantleFragmentProgress: 60,
    phaseAddSalvageCap: 4,
  };
  if (o.hullHalfWPx === undefined || o.hullHalfHPx === undefined) return def;
  return { ...def, hullContactBox: { halfW: o.hullHalfWPx * PX, halfH: o.hullHalfHPx * PX } };
}

/* ------------------------------------------------------------------ */
/* Stage 2 — Iron Gantry Crawler (`$60` body + `$44` core, `$B710`)    */
/* ------------------------------------------------------------------ */

const C2_TURRETS: readonly BossPartId[] = ['boss_c2_gantry_turret_l', 'boss_c2_gantry_turret_r'];
const C2_TREADS: readonly BossPartId[] = ['boss_c2_gantry_tread_l', 'boss_c2_gantry_tread_r'];

const BOSS_C2_GANTRY = classicBoss({
  id: 'boss_c2_gantry',
  layer: 'ground',
  maxHpSub: 420_000,
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 10_240, periodTicks: 540 },
  hoverYPx: 92,
  salvageReward: 16,
  hullHalfWPx: 48,
  hullHalfHPx: 28,
  parts: [
    part('boss_c2_gantry_core', 'core', 0, -4, 420_000, [], { radiusPx: 15 }),
    // Twin gantry turrets: 3-way aimed big-orb fans (staggered so the volleys alternate L/R).
    part('boss_c2_gantry_turret_l', 'turret', -32, -16, 70_000, [
      atk('aimed', { cd: 150, delay: 120, count: 3, spread: 96 }),
    ]),
    part('boss_c2_gantry_turret_r', 'turret', 32, -16, 70_000, [
      atk('aimed', { cd: 150, delay: 195, count: 3, spread: 96 }),
    ]),
    // ROM mid-class `$42`: twin big bullets straight down from the tread pods.
    part('boss_c2_gantry_tread_l', 'hardpoint', -40, 20, 80_000, [
      atk('curtain', { cd: 110, delay: 90, count: 2, spread: 32, speed: ENEMY_BULLET_SLOW_FX, radius: 640 }),
    ], { radiusPx: 12 }),
    part('boss_c2_gantry_tread_r', 'hardpoint', 40, 20, 80_000, [
      atk('curtain', { cd: 110, delay: 145, count: 2, spread: 32, speed: ENEMY_BULLET_SLOW_FX, radius: 640 }),
    ], { radiusPx: 12 }),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // `$B710`: 5-way aimed big-orb fan every rank_timer_B.
      coreAttacks: [atk('aimed', { cd: 130, delay: 100, count: 5, spread: 192, radius: 640 })],
      activePartIds: [...C2_TURRETS, ...C2_TREADS],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      motion: { kind: 'patrol_sine', amplitudeFx: 14_336, periodTicks: 420 },
      coreAttacks: [
        atk('aimed', { cd: 110, delay: 60, count: 5, spread: 192, radius: 640 }),
        atk('aimed', { cd: 170, delay: 140, count: 5, spread: 320, speed: ENEMY_BULLET_SLOW_FX, shape: 'diamond', radius: 448 }),
      ],
      activePartIds: [...C2_TURRETS, ...C2_TREADS],
      spawnEvents: [powerBlimp(60, 2_200)],
      summons: [
        {
          enemyId: 'enemy_light_tank', count: 1, path: 'straight', hpScaleBps: 10_000,
          intervalTicks: 300, initialDelayTicks: 120, maxAlive: 2, phaseAddSalvageCap: 4,
          requiresPartId: 'boss_c2_gantry_tread_l', spawnFromPart: true,
        },
        {
          enemyId: 'enemy_rocket_battery', count: 1, path: 'straight', hpScaleBps: 10_000,
          intervalTicks: 360, initialDelayTicks: 240, maxAlive: 1, phaseAddSalvageCap: 4,
          requiresPartId: 'boss_c2_gantry_tread_r', spawnFromPart: true,
        },
      ],
    },
  ],
});

/* ------------------------------------------------------------------ */
/* Stage 3 — Emerald Dreadnought (`$4B` core + `$4C` pods + `$41`)     */
/* ------------------------------------------------------------------ */

const C3_FLAK: readonly BossPartId[] = [
  'boss_c3_battleship_flak_fl',
  'boss_c3_battleship_flak_fr',
  'boss_c3_battleship_flak_rl',
  'boss_c3_battleship_flak_rr',
];

const BOSS_C3_BATTLESHIP = classicBoss({
  id: 'boss_c3_battleship',
  layer: 'ground',
  maxHpSub: 500_000,
  extendOnDefeat: true,
  motion: { kind: 'patrol_sine', amplitudeFx: 8_192, periodTicks: 720 },
  hoverYPx: 96,
  salvageReward: 18,
  hullHalfWPx: 56,
  hullHalfHPx: 36,
  parts: [
    part('boss_c3_battleship_core', 'core', 0, 4, 500_000, [], { radiusPx: 16 }),
    // 4 corner rotary flak nests: alternating aimed 3-bursts (front pair, then rear pair).
    part('boss_c3_battleship_flak_fl', 'turret', -48, 26, 60_000, [
      atk('aimed', { cd: 160, delay: 100, count: 3, spread: 72, shape: 'diamond', radius: 448 }),
    ]),
    part('boss_c3_battleship_flak_fr', 'turret', 48, 26, 60_000, [
      atk('aimed', { cd: 160, delay: 140, count: 3, spread: 72, shape: 'diamond', radius: 448 }),
    ]),
    part('boss_c3_battleship_flak_rl', 'turret', -48, -26, 60_000, [
      atk('aimed', { cd: 160, delay: 180, count: 3, spread: 72, shape: 'diamond', radius: 448 }),
    ]),
    part('boss_c3_battleship_flak_rr', 'turret', 48, -26, 60_000, [
      atk('aimed', { cd: 160, delay: 220, count: 3, spread: 72, shape: 'diamond', radius: 448 }),
    ]),
    // Armoured deck launcher hatch: slow 6-orb downward barrage. It sits directly behind the core (which
    // soaks frontal fire), so it uses its own armorGroup and never keeps the core armoured.
    part('boss_c3_battleship_hatch', 'hardpoint', 0, -24, 90_000, [
      atk('curtain', { cd: 200, delay: 160, count: 6, spread: 320, speed: ENEMY_BULLET_SLOW_FX, radius: 576 }),
    ], { radiusPx: 13, armorBps: 1_000, armorGroup: 1 }),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // `$BC28` (Phase 1): a single 5-way aimed fan per `$E0` cycle.
      coreAttacks: [atk('aimed', { cd: 224, delay: 120, count: 5, spread: 160, radius: 640 })],
      activePartIds: [...C3_FLAK, 'boss_c3_battleship_hatch'],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_500,
      motion: { kind: 'patrol_sine', amplitudeFx: 12_288, periodTicks: 600 },
      // `$BC28` (Phase 2): two 5-way aimed fans per cycle (wide + narrow) for crossing lanes.
      coreAttacks: [
        atk('aimed', { cd: 224, delay: 60, count: 5, spread: 160, radius: 640 }),
        atk('aimed', { cd: 224, delay: 100, count: 5, spread: 288, speed: ENEMY_BULLET_SLOW_FX, radius: 640 }),
      ],
      activePartIds: [...C3_FLAK, 'boss_c3_battleship_hatch'],
      spawnEvents: [powerBlimp(60, 7_800)],
    },
  ],
});

/* ------------------------------------------------------------------ */
/* Stage 4 — Rail-Dome Siege Battery (`$61` body + `$46` + `$45`)      */
/* ------------------------------------------------------------------ */

const C4_ARMOR: readonly BossPartId[] = ['boss_c4_rail_dome_armor_l', 'boss_c4_rail_dome_armor_r'];
const C4_CANNONS: readonly BossPartId[] = ['boss_c4_rail_dome_cannon_l', 'boss_c4_rail_dome_cannon_r'];

const BOSS_C4_RAIL_DOME = classicBoss({
  id: 'boss_c4_rail_dome',
  layer: 'ground',
  maxHpSub: 580_000,
  extendOnDefeat: false,
  motion: { kind: 'rail_traverse', trackXsFx: [96 * PX, 135 * PX, 174 * PX, 135 * PX], speedFx: 160, dwellTicks: 120 },
  hoverYPx: 94,
  salvageReward: 18,
  hullHalfWPx: 46,
  hullHalfHPx: 30,
  parts: [
    part('boss_c4_rail_dome_core', 'core', 0, -2, 580_000, [], { radiusPx: 16 }),
    // Dome armour shoulders: light aimed needle pairs.
    part('boss_c4_rail_dome_armor_l', 'hardpoint', -34, -14, 90_000, [
      atk('aimed', { cd: 140, delay: 150, count: 2, spread: 40, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ], { armorBps: 1_000, radiusPx: 12 }),
    part('boss_c4_rail_dome_armor_r', 'hardpoint', 34, -14, 90_000, [
      atk('aimed', { cd: 140, delay: 220, count: 2, spread: 40, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ], { armorBps: 1_000, radiusPx: 12 }),
    // Twin forward rail cannons: alternating telegraphed rail beams + aimed 3-shot salvos.
    part('boss_c4_rail_dome_cannon_l', 'turret', -26, 24, 75_000, [
      railBeam(300, 180, 240),
      atk('aimed', { cd: 120, delay: 90, count: 3, spread: 64, shape: 'diamond', radius: 448 }),
    ]),
    part('boss_c4_rail_dome_cannon_r', 'turret', 26, 24, 75_000, [
      railBeam(300, 330, 240),
      atk('aimed', { cd: 120, delay: 150, count: 3, spread: 64, shape: 'diamond', radius: 448 }),
    ]),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // `$BD54`: rotating 2-arm spiral, opposite pair every rank_timer_A.
      coreAttacks: [atk('spiral', { cd: 12, delay: 90, count: 2, spread: 512, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 3 })],
      activePartIds: [...C4_ARMOR, ...C4_CANNONS],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      motion: { kind: 'rail_traverse', trackXsFx: [84 * PX, 186 * PX], speedFx: 224, dwellTicks: 90 },
      coreAttacks: [
        atk('spiral', { cd: 10, delay: 60, count: 2, spread: 512, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 4 }),
        atk('spiral', { cd: 20, delay: 80, count: 2, spread: 512, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 4, spiralDir: -1, shape: 'diamond', radius: 448 }),
      ],
      activePartIds: [...C4_ARMOR, ...C4_CANNONS],
      spawnEvents: [powerBlimp(60, 2_200)],
    },
  ],
});

/* ------------------------------------------------------------------ */
/* Stage 5 — Strato-Rail Hover-Tank (`$4E` core + `$4F`/`$50` pods)    */
/* ------------------------------------------------------------------ */

const C5_PODS: readonly BossPartId[] = ['boss_c5_hover_tank_pod_l', 'boss_c5_hover_tank_pod_r'];

const BOSS_C5_HOVER_TANK = classicBoss({
  id: 'boss_c5_hover_tank',
  layer: 'ground',
  maxHpSub: 640_000,
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 12_288, periodTicks: 480 },
  hoverYPx: 90,
  salvageReward: 18,
  hullHalfWPx: 30,
  hullHalfHPx: 22,
  parts: [
    part('boss_c5_hover_tank_core', 'core', 0, 2, 640_000, [], { radiusPx: 16 }),
    // `$BE86`: pods lock at ±28 px, glide out to ±54 px, fire a wide 5-way aimed fan, retract.
    part('boss_c5_hover_tank_pod_l', 'turret', -28, 4, 110_000, [
      atk('aimed', { cd: 240, delay: 120, count: 5, spread: 192, radius: 640 }),
    ], { slidePx: -26, slidePeriodTicks: 240, radiusPx: 12 }),
    part('boss_c5_hover_tank_pod_r', 'turret', 28, 4, 110_000, [
      atk('aimed', { cd: 240, delay: 120, count: 5, spread: 192, radius: 640 }),
    ], { slidePx: 26, slidePeriodTicks: 240, radiusPx: 12 }),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // `$BDBC`: twin parallel downward piercing streams.
      coreAttacks: [
        atk('curtain', { cd: 18, delay: 90, count: 2, spread: 24, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
      ],
      activePartIds: [...C5_PODS],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      motion: { kind: 'patrol_sine', amplitudeFx: 16_384, periodTicks: 400, verticalAmpFx: 3_072 },
      coreAttacks: [
        atk('curtain', { cd: 14, delay: 60, count: 2, spread: 24, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
        atk('aimed', { cd: 160, delay: 100, count: 3, spread: 96, radius: 640 }),
      ],
      activePartIds: [...C5_PODS],
      spawnEvents: [powerBlimp(60, 7_800)],
    },
  ],
});

/* ------------------------------------------------------------------ */
/* Stage 6 — Desert Flying-Wing Super-Bomber (`$64` body + `$48`)      */
/* ------------------------------------------------------------------ */

const C6_OUTER: readonly BossPartId[] = ['boss_c6_super_bomber_wing_fl', 'boss_c6_super_bomber_wing_fr'];
const C6_INNER: readonly BossPartId[] = ['boss_c6_super_bomber_wing_rl', 'boss_c6_super_bomber_wing_rr'];

const BOSS_C6_SUPER_BOMBER = classicBoss({
  id: 'boss_c6_super_bomber',
  layer: 'air',
  maxHpSub: 700_000,
  extendOnDefeat: true,
  // Sweep across the playfield and hold at each station (playfield-wide flying wing).
  motion: {
    kind: 'waypoints',
    points: [
      { xFx: 135 * PX, yFx: 84 * PX, dwellTicks: 150 },
      { xFx: 108 * PX, yFx: 80 * PX, dwellTicks: 120 },
      { xFx: 162 * PX, yFx: 80 * PX, dwellTicks: 120 },
    ],
    speedFx: 192,
  },
  hoverYPx: 84,
  salvageReward: 20,
  hullHalfWPx: 70,
  hullHalfHPx: 20,
  parts: [
    part('boss_c6_super_bomber_core', 'core', 0, 6, 700_000, [], { radiusPx: 16 }),
    // `$B8D4`: 3 mirrored aimed pairs whose spread breathes [18,15,12,10…] — outer cannons wide, inner tight.
    part('boss_c6_super_bomber_wing_fl', 'turret', -74, 14, 80_000, [
      atk('aimed', { cd: 150, delay: 110, count: 2, spread: 112, shape: 'diamond', radius: 448 }),
    ]),
    part('boss_c6_super_bomber_wing_fr', 'turret', 74, 14, 80_000, [
      atk('aimed', { cd: 150, delay: 110, count: 2, spread: 112, shape: 'diamond', radius: 448 }),
    ]),
    part('boss_c6_super_bomber_wing_rl', 'turret', -42, -16, 80_000, [
      atk('aimed', { cd: 150, delay: 185, count: 2, spread: 56, shape: 'diamond', radius: 448 }),
    ]),
    part('boss_c6_super_bomber_wing_rr', 'turret', 42, -16, 80_000, [
      atk('aimed', { cd: 150, delay: 185, count: 2, spread: 56, shape: 'diamond', radius: 448 }),
    ]),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      coreAttacks: [atk('aimed', { cd: 150, delay: 150, count: 2, spread: 32, shape: 'diamond', radius: 448 })],
      activePartIds: [...C6_OUTER, ...C6_INNER],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      // Phase 2: belly carpet-bomb spreads (wide slow curtain) under the breathing aimed pairs.
      coreAttacks: [
        atk('aimed', { cd: 120, delay: 90, count: 2, spread: 32, shape: 'diamond', radius: 448 }),
        atk('curtain', { cd: 150, delay: 60, count: 7, spread: 384, speed: ENEMY_BULLET_SLOW_FX, radius: 640 }),
      ],
      activePartIds: [...C6_OUTER, ...C6_INNER],
      spawnEvents: [powerBlimp(60, 2_200)],
    },
  ],
});

/* ------------------------------------------------------------------ */
/* Stage 7 — Metropolis Heavy Bomber Wing (`$51` ×3, `$C034`)          */
/* ------------------------------------------------------------------ */

const C7_WINGS: readonly BossPartId[] = ['boss_c7_bomber_trio_wing_l', 'boss_c7_bomber_trio_wing_r'];
const C7_TURRETS: readonly BossPartId[] = ['boss_c7_bomber_trio_turret_l', 'boss_c7_bomber_trio_turret_r'];

const BOSS_C7_BOMBER_TRIO = classicBoss({
  id: 'boss_c7_bomber_trio',
  layer: 'air',
  maxHpSub: 760_000,
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 14_336, periodTicks: 600, verticalAmpFx: 4_096 },
  hoverYPx: 86,
  salvageReward: 20,
  hullHalfWPx: 64,
  hullHalfHPx: 22,
  parts: [
    part('boss_c7_bomber_trio_core', 'core', 0, 4, 760_000, [], { radiusPx: 16 }),
    // `$C0F6`: waving mirrored small-bullet curtains from the flanking wing bombers (counter-rotating).
    part('boss_c7_bomber_trio_wing_l', 'hardpoint', -58, -10, 90_000, [
      atk('spiral', { cd: 16, delay: 120, count: 3, spread: 48, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 2, shape: 'diamond', radius: 384 }),
    ], { radiusPx: 14 }),
    part('boss_c7_bomber_trio_wing_r', 'hardpoint', 58, -10, 90_000, [
      atk('spiral', { cd: 16, delay: 120, count: 3, spread: 48, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 2, spiralDir: -1, shape: 'diamond', radius: 384 }),
    ], { radiusPx: 14 }),
    // Twin defensive belly turrets: aimed double shots.
    part('boss_c7_bomber_trio_turret_l', 'turret', -24, 22, 70_000, [
      atk('aimed', { cd: 110, delay: 90, count: 2, spread: 40, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ]),
    part('boss_c7_bomber_trio_turret_r', 'turret', 24, 22, 70_000, [
      atk('aimed', { cd: 110, delay: 145, count: 2, spread: 40, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ]),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      coreAttacks: [atk('curtain', { cd: 140, delay: 120, count: 5, spread: 256, speed: ENEMY_BULLET_SLOW_FX })],
      activePartIds: [...C7_WINGS, ...C7_TURRETS],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      motion: { kind: 'patrol_sine', amplitudeFx: 18_432, periodTicks: 480, verticalAmpFx: 6_144 },
      coreAttacks: [
        atk('curtain', { cd: 120, delay: 60, count: 6, spread: 320, speed: ENEMY_BULLET_SLOW_FX }),
        atk('aimed', { cd: 150, delay: 100, count: 3, spread: 80, radius: 640 }),
      ],
      activePartIds: [...C7_WINGS, ...C7_TURRETS],
      spawnEvents: [powerBlimp(60, 7_800)],
    },
  ],
});

/* ------------------------------------------------------------------ */
/* Stage 8 — Reef Armada Supercarrier (`$4A` core + hatches `$52-$55`) */
/* ------------------------------------------------------------------ */

const C8_HATCH_A: readonly BossPartId[] = ['boss_c8_carrier_hatch_fl', 'boss_c8_carrier_hatch_rr'];
const C8_HATCH_B: readonly BossPartId[] = ['boss_c8_carrier_hatch_fr', 'boss_c8_carrier_hatch_rl'];
const C8_HATCHES: readonly BossPartId[] = [...C8_HATCH_A, ...C8_HATCH_B];

/** `$52`: a pop-up deck hatch turret opens, then fires a 5-way aimed fan. */
function c8Hatch(id: BossPartId, x: number, y: number, delay: number): BossPartDef {
  return part(id, 'turret', x, y, 50_000, [atk('aimed', { cd: 120, delay, count: 5, spread: 160, radius: 576 })]);
}

const BOSS_C8_CARRIER = classicBoss({
  id: 'boss_c8_carrier',
  layer: 'ground',
  maxHpSub: 820_000,
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 9_216, periodTicks: 660, verticalAmpFx: 2_048 },
  hoverYPx: 96,
  salvageReward: 22,
  hullHalfWPx: 56,
  hullHalfHPx: 36,
  parts: [
    part('boss_c8_carrier_core', 'core', 0, 0, 820_000, [], { radiusPx: 17 }),
    c8Hatch('boss_c8_carrier_hatch_fl', -46, 26, 100),
    c8Hatch('boss_c8_carrier_hatch_fr', 46, 26, 160),
    c8Hatch('boss_c8_carrier_hatch_rl', -46, -26, 160),
    c8Hatch('boss_c8_carrier_hatch_rr', 46, -26, 100),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // `$BFA4` (opening): a 12-shot ring per `$70` frames.
      coreAttacks: [atk('radial', { cd: 112, delay: 120, count: 12, spread: 1_024, speed: ENEMY_BULLET_SLOW_FX })],
      activePartIds: [...C8_HATCHES],
      spawnEvents: [],
      // Staggered pop-up hatches: diagonal pairs open 150 t, then swap.
      partShutterCycle: { groupA: C8_HATCH_A, groupB: C8_HATCH_B, periodTicks: 150, transitionTicks: 24 },
    },
    {
      hpThresholdBps: 5_000,
      // `$BFA4` full: the iconic 24-shot 22.5°-step spiral stream.
      coreAttacks: [
        atk('spiral', { cd: 6, delay: 60, count: 1, spread: 0, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 11, radius: 448 }),
        atk('radial', { cd: 160, delay: 120, count: 16, spread: 1_024, speed: ENEMY_BULLET_SLOW_FX, shape: 'diamond', radius: 448 }),
      ],
      activePartIds: [...C8_HATCHES],
      spawnEvents: [powerBlimp(60, 2_200)],
      partShutterCycle: { groupA: C8_HATCH_A, groupB: C8_HATCH_B, periodTicks: 120, transitionTicks: 24 },
    },
  ],
});

/* ------------------------------------------------------------------ */
/* Stage 9 — Glacier Ice-Hovercraft Trio (`$58` ×3, `$B778`)           */
/* ------------------------------------------------------------------ */

const C9_ESCORTS: readonly BossPartId[] = ['boss_c9_hovercraft_trio_escort_l', 'boss_c9_hovercraft_trio_escort_r'];
const C9_GUNS: readonly BossPartId[] = ['boss_c9_hovercraft_trio_gun_l', 'boss_c9_hovercraft_trio_gun_r'];

const BOSS_C9_HOVERCRAFT_TRIO = classicBoss({
  id: 'boss_c9_hovercraft_trio',
  layer: 'ground',
  maxHpSub: 880_000,
  extendOnDefeat: false,
  motion: { kind: 'twin_orbit', amplitudeFx: 6_144, periodTicks: 600, separationFx: 0 },
  hoverYPx: 92,
  salvageReward: 22,
  hullHalfWPx: 64,
  hullHalfHPx: 28,
  parts: [
    part('boss_c9_hovercraft_trio_core', 'core', 0, 2, 880_000, [], { radiusPx: 16 }),
    // Flanking crimson / emerald escorts: crisp 5-way V-sweep fans with smooth opposite lateral hover sway.
    part('boss_c9_hovercraft_trio_escort_l', 'hardpoint', -50, 16, 90_000, [
      atk('curtain', { cd: 150, delay: 110, count: 5, spread: 224, radius: 576 }),
    ], { armorGroup: 0, radiusPx: 14, slidePx: -10, slidePeriodTicks: 300 }),
    part('boss_c9_hovercraft_trio_escort_r', 'hardpoint', 50, 16, 90_000, [
      atk('curtain', { cd: 150, delay: 185, count: 5, spread: 224, radius: 576 }),
    ], { armorGroup: 0, radiusPx: 14, slidePx: 10, slidePeriodTicks: 300 }),
    // `$B856`: hull guns facing the player fire twin aimed shots.
    part('boss_c9_hovercraft_trio_gun_l', 'turret', -26, -22, 55_000, [
      atk('aimed', { cd: 100, delay: 90, count: 2, spread: 32, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ]),
    part('boss_c9_hovercraft_trio_gun_r', 'turret', 26, -22, 55_000, [
      atk('aimed', { cd: 100, delay: 140, count: 2, spread: 32, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ]),
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      coreAttacks: [atk('aimed', { cd: 150, delay: 130, count: 3, spread: 96, radius: 640 })],
      activePartIds: [...C9_ESCORTS, ...C9_GUNS],
      spawnEvents: [],
    },
    {
      hpThresholdBps: 5_000,
      // Phase 2: escorts break formation into an aggressive patrol; core adds a sweeping V-fan.
      motion: { kind: 'patrol_sine', amplitudeFx: 16_384, periodTicks: 420, verticalAmpFx: 3_072 },
      coreAttacks: [
        atk('aimed', { cd: 120, delay: 60, count: 3, spread: 96, radius: 640 }),
        atk('curtain', { cd: 140, delay: 110, count: 7, spread: 352, speed: ENEMY_BULLET_SLOW_FX, shape: 'diamond', radius: 448 }),
      ],
      activePartIds: [...C9_ESCORTS, ...C9_GUNS],
      spawnEvents: [powerBlimp(60, 7_800)],
    },
  ],
});

/* ------------------------------------------------------------------ */
/* Stage 10 — Citadel Juggernaut (`$65` + `$57` quad + `$56` core)     */
/* ------------------------------------------------------------------ */

const C10_QUAD: BossPartId = 'boss_c10_mega_fortress_quad';
const C10_BASTIONS: readonly BossPartId[] = [
  'boss_c10_mega_fortress_fl',
  'boss_c10_mega_fortress_fr',
  'boss_c10_mega_fortress_rl',
  'boss_c10_mega_fortress_rr',
];

/** Corner citadel bastion: heavy 3-way crossfire fan (`$C170` ±21 px emplacements). */
function c10Bastion(id: BossPartId, x: number, y: number, delay: number): BossPartDef {
  return part(id, 'hardpoint', x, y, 60_000, [
    atk('aimed', { cd: 170, delay, count: 3, spread: 128, radius: 640 }),
  ], { radiusPx: 12, armorBps: 500 });
}

const BOSS_C10_MEGA_FORTRESS = classicBoss({
  id: 'boss_c10_mega_fortress',
  layer: 'ground',
  maxHpSub: 1_050_000,
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 8_192, periodTicks: 720 },
  hoverYPx: 98,
  salvageReward: 30,
  hullHalfWPx: 72,
  hullHalfHPx: 38,
  parts: [
    part('boss_c10_mega_fortress_core', 'core', 0, 18, 1_050_000, [], { radiusPx: 17 }),
    // `$C250` quad-rotor turret (its rotating spiral / scissor sweep runs on the per-phase core channel below).
    // It sits behind the reactor core, so it uses its own armorGroup and never keeps the core armoured.
    part(C10_QUAD, 'turret', 0, -20, 140_000, [
      atk('aimed', { cd: 140, delay: 160, count: 4, spread: 96, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
    ], { radiusPx: 14, armorGroup: 1 }),
    c10Bastion('boss_c10_mega_fortress_fl', -62, 28, 100),
    c10Bastion('boss_c10_mega_fortress_fr', 62, 28, 185),
    c10Bastion('boss_c10_mega_fortress_rl', -62, -26, 270),
    c10Bastion('boss_c10_mega_fortress_rr', 62, -26, 355),
  ],
  phases: [
    {
      // Phase 1 (100–65 %): bastion crossfire + quad-rotor 4-arm rotating spiral.
      hpThresholdBps: 10_000,
      coreAttacks: [
        atk('spiral', { cd: 14, delay: 120, count: 4, spread: 256, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 3, shape: 'diamond', radius: 448 }),
      ],
      activePartIds: [C10_QUAD, ...C10_BASTIONS],
      spawnEvents: [],
    },
    {
      // Phase 2 (65–30 %): 16-bullet scissor sweep (ring + counter-rotating spiral) + aimed reactor pressure.
      hpThresholdBps: 6_500,
      motion: { kind: 'patrol_sine', amplitudeFx: 12_288, periodTicks: 600 },
      coreAttacks: [
        atk('radial', { cd: 150, delay: 90, count: 16, spread: 1_024, speed: ENEMY_BULLET_SLOW_FX }),
        atk('spiral', { cd: 18, delay: 60, count: 2, spread: 512, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 4, spiralDir: -1, shape: 'diamond', radius: 448 }),
        atk('aimed', { cd: 130, delay: 120, count: 4, spread: 96, radius: 640 }),
      ],
      activePartIds: [C10_QUAD, ...C10_BASTIONS],
      spawnEvents: [powerBlimp(60, 2_200)],
    },
    {
      // Phase 3 (< 30 %): reactor overdrive — offset dual-axis rings + aimed streams, gaps kept dodgeable.
      hpThresholdBps: 3_000,
      motion: { kind: 'patrol_sine', amplitudeFx: 16_384, periodTicks: 480, verticalAmpFx: 3_072 },
      coreAttacks: [
        atk('radial', { cd: 110, delay: 60, count: 12, spread: 1_024, speed: ENEMY_BULLET_SLOW_FX }),
        atk('spiral', { cd: 110, delay: 115, count: 12, spread: 85, speed: ENEMY_BULLET_SLOW_FX, spiralAng: 1, shape: 'diamond', radius: 448 }),
        atk('aimed', { cd: 90, delay: 90, count: 3, spread: 48, speed: ENEMY_BULLET_FAST_FX, shape: 'needle', radius: 384 }),
      ],
      activePartIds: [C10_QUAD, ...C10_BASTIONS],
      spawnEvents: [powerBlimp(60, 7_800)],
    },
  ],
});

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

export const CLASSIC_BOSSES: Readonly<Record<ClassicBossId, BossDef>> = {
  boss_c2_gantry: BOSS_C2_GANTRY,
  boss_c3_battleship: BOSS_C3_BATTLESHIP,
  boss_c4_rail_dome: BOSS_C4_RAIL_DOME,
  boss_c5_hover_tank: BOSS_C5_HOVER_TANK,
  boss_c6_super_bomber: BOSS_C6_SUPER_BOMBER,
  boss_c7_bomber_trio: BOSS_C7_BOMBER_TRIO,
  boss_c8_carrier: BOSS_C8_CARRIER,
  boss_c9_hovercraft_trio: BOSS_C9_HOVERCRAFT_TRIO,
  boss_c10_mega_fortress: BOSS_C10_MEGA_FORTRESS,
};

export function isClassicBossId(id: BossId): id is ClassicBossId {
  return id in CLASSIC_BOSSES;
}
