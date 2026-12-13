// Fire Sharker — Core Sector 10 enemy tables (Wave 2 S10 Stage/Enemies lane owns this file).
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division.
import type { EnemyDef } from '../types';

export const CORE_S10_ENEMIES = {
  enemy_sovereign_royal_guard: {
    id: 'enemy_sovereign_royal_guard', layer: 'air', maxHpSub: 16_000, armorBps: 1_000,
    hitboxRadiusFx: 3_328, moveSpeedFx: 352, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 14_000, score: 750, explosionSize: 'medium', tags: ['aerial'], attacks: [],
  },
  enemy_sovereign_prism_relay: {
    id: 'enemy_sovereign_prism_relay', layer: 'air', maxHpSub: 14_000, armorBps: 500,
    hitboxRadiusFx: 2_816, moveSpeedFx: 224, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 13_000, score: 650, explosionSize: 'medium', tags: ['aerial'], attacks: [],
  },
  enemy_sovereign_catapult_silo: {
    id: 'enemy_sovereign_catapult_silo', layer: 'ground', maxHpSub: 26_000, armorBps: 1_500,
    hitboxRadiusFx: 4_352, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 18_000, score: 950, explosionSize: 'large', tags: ['structure'], attacks: [],
  },
  enemy_sovereign_aegis_warden: {
    id: 'enemy_sovereign_aegis_warden', layer: 'air', maxHpSub: 34_000, armorBps: 2_000,
    hitboxRadiusFx: 4_608, moveSpeedFx: 192, contactDamageSub: 200, bonusScore: 3,
    capacitorValue: 24_000, score: 1_400, explosionSize: 'large', tags: ['aerial'], attacks: [],
  },
  enemy_sovereign_warden_shield: {
    id: 'enemy_sovereign_warden_shield', layer: 'air', maxHpSub: 12_000, armorBps: 1_500,
    hitboxRadiusFx: 2_304, moveSpeedFx: 192, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 9_000, score: 450, explosionSize: 'small', tags: ['aerial'], attacks: [],
  },
  enemy_triarchy_ace: {
    id: 'enemy_triarchy_ace', layer: 'air', maxHpSub: 68_000, armorBps: 1_500,
    hitboxRadiusFx: 3_840, moveSpeedFx: 384, contactDamageSub: 250, bonusScore: 4,
    capacitorValue: 32_000, score: 2_800, explosionSize: 'large', tags: ['aerial'], attacks: [],
  },
  enemy_deck_supercannon: {
    id: 'enemy_deck_supercannon', layer: 'ground', maxHpSub: 42_000, armorBps: 2_000,
    hitboxRadiusFx: 5_120, moveSpeedFx: 0, contactDamageSub: 250, bonusScore: 3,
    capacitorValue: 26_000, score: 1_600, explosionSize: 'large', tags: ['structure'], attacks: [],
  },
} as const satisfies Record<string, EnemyDef>;
