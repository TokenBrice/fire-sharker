// Fire Sharker — Core Sector 9 enemy tables (Wave 2 S9 Stage/Enemies lane owns this file).
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division.
import type { EnemyDef } from '../types';

export const CORE_S9_ENEMIES = {
  enemy_rail_mortar_wagon: {
    id: 'enemy_rail_mortar_wagon', layer: 'ground', maxHpSub: 22_000, armorBps: 1_500,
    hitboxRadiusFx: 3_840, moveSpeedFx: 64, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 16_000, score: 800, explosionSize: 'large', tags: ['armor'], attacks: [],
  },
  enemy_mirror_escort: {
    id: 'enemy_mirror_escort', layer: 'air', maxHpSub: 12_000, armorBps: 1_000,
    hitboxRadiusFx: 2_816, moveSpeedFx: 320, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 11_000, score: 550, explosionSize: 'medium', tags: ['aerial'], attacks: [],
  },
  enemy_bastille_drone: {
    id: 'enemy_bastille_drone', layer: 'air', maxHpSub: 18_000, armorBps: 1_500,
    hitboxRadiusFx: 3_328, moveSpeedFx: 224, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 14_000, score: 700, explosionSize: 'medium', tags: ['aerial'], attacks: [],
  },
  enemy_rail_hound: {
    id: 'enemy_rail_hound', layer: 'ground', maxHpSub: 11_000, armorBps: 500,
    hitboxRadiusFx: 2_816, moveSpeedFx: 256, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 9_500, score: 450, explosionSize: 'small', tags: ['armor'], attacks: [],
  },
  enemy_searchlight_tower: {
    id: 'enemy_searchlight_tower', layer: 'ground', maxHpSub: 14_000, armorBps: 1_000,
    hitboxRadiusFx: 3_328, moveSpeedFx: 0, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 12_000, score: 600, explosionSize: 'medium', tags: ['structure'], attacks: [],
  },
  enemy_conduit_relay: {
    id: 'enemy_conduit_relay', layer: 'ground', maxHpSub: 10_000, armorBps: 500,
    hitboxRadiusFx: 2_816, moveSpeedFx: 0, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 10_000, score: 500, explosionSize: 'medium', tags: ['structure'], attacks: [],
  },
  enemy_bastion_aegis_projector: {
    id: 'enemy_bastion_aegis_projector', layer: 'ground', maxHpSub: 18_000, armorBps: 1_000,
    hitboxRadiusFx: 3_328, moveSpeedFx: 0, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 15_000, score: 750, explosionSize: 'medium', tags: ['structure'], attacks: [],
  },
  enemy_blast_door_l: {
    id: 'enemy_blast_door_l', layer: 'ground', maxHpSub: 32_000, armorBps: 2_500,
    hitboxRadiusFx: 5_120, moveSpeedFx: 0, contactDamageSub: 250, bonusScore: 2,
    capacitorValue: 18_000, score: 900, explosionSize: 'large', tags: ['structure'], attacks: [],
  },
  enemy_blast_door_r: {
    id: 'enemy_blast_door_r', layer: 'ground', maxHpSub: 32_000, armorBps: 2_500,
    hitboxRadiusFx: 5_120, moveSpeedFx: 0, contactDamageSub: 250, bonusScore: 2,
    capacitorValue: 18_000, score: 900, explosionSize: 'large', tags: ['structure'], attacks: [],
  },
  enemy_ironwake_loco: {
    id: 'enemy_ironwake_loco', layer: 'ground', maxHpSub: 105_000, armorBps: 2_000,
    hitboxRadiusFx: 5_120, moveSpeedFx: 64, contactDamageSub: 300, bonusScore: 5,
    capacitorValue: 45_000, score: 4_200, explosionSize: 'large', tags: ['armor'], attacks: [],
  },
  enemy_ironwake_armor: {
    id: 'enemy_ironwake_armor', layer: 'ground', maxHpSub: 36_000, armorBps: 2_000,
    hitboxRadiusFx: 4_096, moveSpeedFx: 64, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 18_000, score: 1_100, explosionSize: 'large', tags: ['armor'], attacks: [],
  },
  enemy_ironwake_flak: {
    id: 'enemy_ironwake_flak', layer: 'ground', maxHpSub: 30_000, armorBps: 1_500,
    hitboxRadiusFx: 4_096, moveSpeedFx: 64, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 16_000, score: 1_000, explosionSize: 'large', tags: ['armor'], attacks: [],
  },
  enemy_ironwake_cannon: {
    id: 'enemy_ironwake_cannon', layer: 'ground', maxHpSub: 34_000, armorBps: 1_500,
    hitboxRadiusFx: 4_352, moveSpeedFx: 64, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 18_000, score: 1_200, explosionSize: 'large', tags: ['armor'], attacks: [],
  },
  enemy_ironwake_coupler: {
    id: 'enemy_ironwake_coupler', layer: 'ground', maxHpSub: 12_000, armorBps: 500,
    hitboxRadiusFx: 2_048, moveSpeedFx: 64, contactDamageSub: 100, bonusScore: 2,
    capacitorValue: 10_000, score: 600, explosionSize: 'small', tags: ['structure'], attacks: [],
  },
} as const satisfies Record<string, EnemyDef>;
