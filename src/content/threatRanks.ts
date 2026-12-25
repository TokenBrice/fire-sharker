/**
 * Fire Sharker v1.0 — Loop 2+ / Threat Ranks Table (Ranks 0..5).
 *
 * Pure content data: zero DOM, zero Math.*, zero external imports.
 * Unlocked on first Campaign Sector 10 defeat (legacy pre-expansion S6 saves grandfathered via `legacyThreatUnlocked`); selectable on new Campaign launches.
 */

export type ThreatRank = 0 | 1 | 2 | 3 | 4 | 5;

export const MAX_THREAT_RANK: ThreatRank = 5;

export interface ThreatRankDef {
  readonly rank: ThreatRank;
  readonly label: string;
  readonly subtitle: string;
  /** Boss HP scale applied after co-op 1.8x (10_000 = 1.00x -> 11_500 = 1.15x; v0.7 §2.4 recast, capped <= 1.15x). */
  readonly bossHpBps: number;
  /** Enemy/boss attack cooldown scale (10_000 = 1.00x -> 7_800 = 0.78x, floored at 1t). */
  readonly attackCooldownBps: number;
  /** Sortie multiplier ceiling (30_000 = 3.0x -> 45_000 = 4.5x). */
  readonly sortieMultCapBps: number;
  /** Graze momentum ceiling (15_000 = 1.5x -> 20_000 = 2.0x). */
  readonly grazeMomentumMaxBps: number;
  /** Close-range-safe revenge bullets enabled at Threat Rank >= 2. */
  readonly revengeBullets: boolean;
  /** v0.7 standard enemy bullet speed scale (10_000 = 1.00x -> 11_500 = 1.15x); gated on plain bullets only (§2.4). */
  readonly bulletSpeedBps: number;
  /** Armored Zeppelin module crates drop at this rank (enabled across Threat 0–5; Arcade Pure still converts crates to `medal_cache`). */
  readonly zeppelinCratesEnabled: boolean;
  /** v0.7 Module cards offered per Refit Bay slot (Threat 5 narrows the offer to 2). */
  readonly moduleOfferCount: 2 | 3;
}

export const THREAT_RANKS: readonly [
  ThreatRankDef,
  ThreatRankDef,
  ThreatRankDef,
  ThreatRankDef,
  ThreatRankDef,
  ThreatRankDef,
] = [
  {
    rank: 0,
    label: 'THREAT 0',
    subtitle: 'LOOP 1',
    bossHpBps: 10_000,
    attackCooldownBps: 10_000,
    sortieMultCapBps: 30_000,
    grazeMomentumMaxBps: 15_000,
    revengeBullets: false,
    bulletSpeedBps: 10_000,
    zeppelinCratesEnabled: true,
    moduleOfferCount: 3,
  },
  {
    rank: 1,
    label: 'THREAT 1',
    subtitle: 'HARDENED FRONT',
    bossHpBps: 10_300,
    attackCooldownBps: 9_500,
    sortieMultCapBps: 33_000,
    grazeMomentumMaxBps: 16_000,
    revengeBullets: false,
    bulletSpeedBps: 10_300,
    zeppelinCratesEnabled: true,
    moduleOfferCount: 3,
  },
  {
    rank: 2,
    label: 'THREAT 2',
    subtitle: 'REVENGE PROTOCOL',
    bossHpBps: 10_600,
    attackCooldownBps: 9_000,
    sortieMultCapBps: 36_000,
    grazeMomentumMaxBps: 17_000,
    revengeBullets: true,
    bulletSpeedBps: 10_600,
    zeppelinCratesEnabled: true,
    moduleOfferCount: 3,
  },
  {
    rank: 3,
    label: 'THREAT 3',
    subtitle: 'IRON CRUCIBLE',
    bossHpBps: 10_900,
    attackCooldownBps: 8_600,
    sortieMultCapBps: 39_000,
    grazeMomentumMaxBps: 18_000,
    revengeBullets: true,
    bulletSpeedBps: 10_900,
    zeppelinCratesEnabled: true,
    moduleOfferCount: 3,
  },
  {
    rank: 4,
    label: 'THREAT 4',
    subtitle: 'SCORCHED SKY',
    bossHpBps: 11_200,
    attackCooldownBps: 8_200,
    sortieMultCapBps: 42_000,
    grazeMomentumMaxBps: 19_000,
    revengeBullets: true,
    bulletSpeedBps: 11_200,
    zeppelinCratesEnabled: true,
    moduleOfferCount: 3,
  },
  {
    rank: 5,
    label: 'THREAT 5',
    subtitle: 'ACE OVERDRIVE',
    bossHpBps: 11_500,
    attackCooldownBps: 7_800,
    sortieMultCapBps: 45_000,
    grazeMomentumMaxBps: 20_000,
    revengeBullets: true,
    bulletSpeedBps: 11_500,
    zeppelinCratesEnabled: true,
    moduleOfferCount: 2,
  },
];

/** Returns the clamped Threat Rank definition (`0..5`). */
export function getThreatRankDef(rank: number): ThreatRankDef {
  if (!Number.isFinite(rank) || rank <= 0) return THREAT_RANKS[0];
  const intRank = rank - (rank % 1);
  if (intRank >= MAX_THREAT_RANK) return THREAT_RANKS[MAX_THREAT_RANK];
  return THREAT_RANKS[intRank as ThreatRank];
}
