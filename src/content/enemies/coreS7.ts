// Fire Sharker — Core Sector 7 enemy tables (Wave 2 S7 Stage/Enemies lane owns this file).
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division.
import type { EnemyDef } from '../types';

export const CORE_S7_ENEMIES = {
  enemy_caldera_phalanx: {
    id: 'enemy_caldera_phalanx', layer: 'ground', maxHpSub: 24_000, armorBps: 1_500,
    hitboxRadiusFx: 4_096, moveSpeedFx: 64, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 18_000, score: 900, explosionSize: 'large', tags: ['armor'], attacks: [],
  },
  enemy_slag_burrower: {
    id: 'enemy_slag_burrower', layer: 'ground', maxHpSub: 14_000, armorBps: 500,
    hitboxRadiusFx: 3_584, moveSpeedFx: 48, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 12_000, score: 550, explosionSize: 'medium', tags: ['armor'], attacks: [],
  },
  enemy_cinder_kamikaze: {
    id: 'enemy_cinder_kamikaze', layer: 'air', maxHpSub: 6_500, armorBps: 0,
    hitboxRadiusFx: 2_560, moveSpeedFx: 480, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 6_000, score: 300, explosionSize: 'small', tags: ['aerial'], attacks: [],
  },
  enemy_pyro_cluster_pod: {
    id: 'enemy_pyro_cluster_pod', layer: 'air', maxHpSub: 16_000, armorBps: 500,
    hitboxRadiusFx: 3_072, moveSpeedFx: 192, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 14_000, score: 650, explosionSize: 'medium', tags: ['aerial'], attacks: [],
  },
  enemy_slag_valve: {
    id: 'enemy_slag_valve', layer: 'ground', maxHpSub: 9_600, armorBps: 0,
    hitboxRadiusFx: 3_584, moveSpeedFx: 0, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 10_000, score: 450, explosionSize: 'large', tags: ['structure'], attacks: [],
  },
  enemy_ignis_drill_head: {
    id: 'enemy_ignis_drill_head', layer: 'ground', maxHpSub: 95_000, armorBps: 2_000,
    hitboxRadiusFx: 5_120, moveSpeedFx: 128, contactDamageSub: 300, bonusScore: 5,
    capacitorValue: 42_000, score: 3_500, explosionSize: 'large', tags: ['armor'], attacks: [],
  },
  enemy_ignis_drill_seg: {
    id: 'enemy_ignis_drill_seg', layer: 'ground', maxHpSub: 32_000, armorBps: 1_500,
    hitboxRadiusFx: 3_840, moveSpeedFx: 128, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 16_000, score: 1_000, explosionSize: 'medium', tags: ['armor'], attacks: [],
  },
} as const satisfies Record<string, EnemyDef>;
