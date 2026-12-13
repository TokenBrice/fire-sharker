// Fire Sharker — Core Sector 8 enemy tables (Wave 2 S8 Stage/Enemies lane owns this file).
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division.
import type { EnemyDef } from '../types';

export const CORE_S8_ENEMIES = {
  enemy_abyssal_sub: {
    id: 'enemy_abyssal_sub', layer: 'ground', surface: 'sea', maxHpSub: 18_000, armorBps: 1_000,
    hitboxRadiusFx: 4_096, moveSpeedFx: 96, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 14_000, score: 700, explosionSize: 'large', tags: ['armor'], attacks: [],
  },
  enemy_arc_link_pylon: {
    id: 'enemy_arc_link_pylon', layer: 'air', maxHpSub: 12_000, armorBps: 500,
    hitboxRadiusFx: 2_560, moveSpeedFx: 192, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 10_000, score: 500, explosionSize: 'medium', tags: ['aerial'], attacks: [],
  },
  enemy_squall_vortex_pod: {
    id: 'enemy_squall_vortex_pod', layer: 'air', maxHpSub: 15_000, armorBps: 500,
    hitboxRadiusFx: 3_072, moveSpeedFx: 160, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 12_000, score: 600, explosionSize: 'medium', tags: ['aerial'], attacks: [],
  },
  enemy_aegis_rig_projector: {
    id: 'enemy_aegis_rig_projector', layer: 'ground', maxHpSub: 18_000, armorBps: 1_000,
    hitboxRadiusFx: 3_584, moveSpeedFx: 0, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 16_000, score: 750, explosionSize: 'medium', tags: ['structure'], attacks: [],
  },
  enemy_storm_buoy: {
    id: 'enemy_storm_buoy', layer: 'ground', surface: 'sea', maxHpSub: 8_000, armorBps: 0,
    hitboxRadiusFx: 2_304, moveSpeedFx: 32, contactDamageSub: 100, bonusScore: 2,
    capacitorValue: 9_000, score: 400, explosionSize: 'medium', tags: ['structure'], attacks: [],
  },
  enemy_hydro_carrier: {
    id: 'enemy_hydro_carrier', layer: 'ground', surface: 'sea', maxHpSub: 110_000, armorBps: 2_000,
    hitboxRadiusFx: 6_144, moveSpeedFx: 64, contactDamageSub: 300, bonusScore: 5,
    capacitorValue: 45_000, score: 4_000, explosionSize: 'large', tags: ['armor'], attacks: [],
  },
  enemy_storm_skiff: {
    id: 'enemy_storm_skiff', layer: 'air', maxHpSub: 9_500, armorBps: 0,
    hitboxRadiusFx: 3_072, moveSpeedFx: 384, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 8_000, score: 400, explosionSize: 'small', tags: ['aerial'], attacks: [],
  },
} as const satisfies Record<string, EnemyDef>;
