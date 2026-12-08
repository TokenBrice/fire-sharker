// Fire Sharker v0.6 — Unique Classic 10-Stage Campaign Bosses Registry (Stages 2–10).
// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import type { BossDef, BossId } from '../types';
import { CLASSIC_BOSS_TIMEOUT_TICKS, type ClassicBossId } from './bosses/shared';
import { BOSS_C2_GANTRY } from './bosses/c2Gantry';
import { BOSS_C3_BATTLESHIP } from './bosses/c3Battleship';
import { BOSS_C4_RAIL_DOME } from './bosses/c4RailDome';
import { BOSS_C5_HOVER_TANK } from './bosses/c5HoverTank';
import { BOSS_C6_SUPER_BOMBER } from './bosses/c6SuperBomber';
import { BOSS_C7_BOMBER_TRIO } from './bosses/c7BomberTrio';
import { BOSS_C8_CARRIER } from './bosses/c8Carrier';
import { BOSS_C9_HOVERCRAFT_TRIO } from './bosses/c9HovercraftTrio';
import { BOSS_C10_MEGA_FORTRESS } from './bosses/c10MegaFortress';

export { CLASSIC_BOSS_TIMEOUT_TICKS, type ClassicBossId };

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
