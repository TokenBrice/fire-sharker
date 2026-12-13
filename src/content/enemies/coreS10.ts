// Fire Sharker — Core Sector 10 enemy tables (per-sector split of the Core V2 enemy barrel; the S10 lane owns this file in Waves 2–3).
// Empty placeholder: `src/content/enemies.ts` already spreads this table into `BASE_ENEMIES`, so a lane adds its S10 enemies
// here and never edits the barrel. Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division.
import type { EnemyDef, EnemyId } from '../types';

export const CORE_S10_ENEMIES: Readonly<Partial<Record<EnemyId, EnemyDef>>> = {};
