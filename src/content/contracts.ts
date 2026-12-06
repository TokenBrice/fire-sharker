/**
 * Fire Sharker v1.0 — Challenge Contracts (Endgame Salvage Sink).
 *
 * Pure content data: zero DOM, zero Math.*, zero external imports.
 *  - 8 deterministic contracts priced 150–600 Salvage (charged once at arm, non-refundable).
 *  - Stays armed across failed sorties; cleared (`armedId -> null`) on completion.
 *  - Rewards are strictly cosmetic Squadron Liveries & Badges — zero combat power.
 *  - Evaluated strictly inside `src/sim/` ONLY when `rules.rewardsEnabled === true`.
 */
import type { LiveryId } from './types';

export type KnownContractId =
  | 'contract_ghost_flight'
  | 'contract_surgical_dismantle'
  | 'contract_speed_blitz'
  | 'contract_graze_master'
  | 'contract_purist_run'
  | 'contract_threat3_conqueror'
  | 'contract_iron_armada'
  | 'contract_ace_collector';

export interface ContractDef {
  readonly id: KnownContractId;
  readonly name: string;
  readonly description: string;
  readonly entryFeeSalvage: number;
  readonly rewardBadgeId: string;
  readonly rewardBadgeName: string;
  readonly rewardLiveryId: LiveryId | null;
}

export const CONTRACT_ORDER: readonly KnownContractId[] = [
  'contract_ghost_flight',
  'contract_surgical_dismantle',
  'contract_speed_blitz',
  'contract_graze_master',
  'contract_purist_run',
  'contract_threat3_conqueror',
  'contract_iron_armada',
  'contract_ace_collector',
] as const;

export const CONTRACTS: Readonly<Record<KnownContractId, ContractDef>> = {
  contract_ghost_flight: {
    id: 'contract_ghost_flight',
    name: 'Ghost Flight',
    description: 'Clear Sector 2 or later with zero hits taken (no shield shatter, no death).',
    entryFeeSalvage: 300,
    rewardBadgeId: 'badge_ghost_flight',
    rewardBadgeName: 'PHANTOM WINGS',
    rewardLiveryId: 'livery_graphite',
  },
  contract_surgical_dismantle: {
    id: 'contract_surgical_dismantle',
    name: 'Surgical Dismantle',
    description: 'Achieve a Full Dismantle on an Act Boss (Sector 2, 4, or 6).',
    entryFeeSalvage: 250,
    rewardBadgeId: 'badge_surgical_dismantle',
    rewardBadgeName: 'SURGEON OF STEEL',
    rewardLiveryId: null,
  },
  contract_speed_blitz: {
    id: 'contract_speed_blitz',
    name: 'Speed Blitz',
    description: 'Defeat the Sector 2 Boss in 20,000 ticks or fewer (<= 5:33).',
    entryFeeSalvage: 200,
    rewardBadgeId: 'badge_speed_blitz',
    rewardBadgeName: 'AFTERBURN ACE',
    rewardLiveryId: null,
  },
  contract_graze_master: {
    id: 'contract_graze_master',
    name: 'Graze Master',
    description: 'Score at least 250 grazes with a single individual pilot in one sortie.',
    entryFeeSalvage: 150,
    rewardBadgeId: 'badge_graze_master',
    rewardBadgeName: 'RAZOR EDGE',
    rewardLiveryId: null,
  },
  contract_purist_run: {
    id: 'contract_purist_run',
    name: 'Purist Run',
    description: 'Clear Sectors 1–6 in MK-I Fire Shark with zero modules and zero evolutions (mandatory retrofits exempt).',
    entryFeeSalvage: 400,
    rewardBadgeId: 'badge_purist_run',
    rewardBadgeName: 'IRON PURIST',
    rewardLiveryId: null,
  },
  contract_threat3_conqueror: {
    id: 'contract_threat3_conqueror',
    name: 'Threat III Conqueror',
    description: 'Defeat the Sector 6 Boss in Campaign at Threat Rank 3 or higher.',
    entryFeeSalvage: 600,
    rewardBadgeId: 'badge_threat3_conqueror',
    rewardBadgeName: 'OTAKEBI SLAYER',
    rewardLiveryId: 'livery_otakebi_gold',
  },
  contract_iron_armada: {
    id: 'contract_iron_armada',
    name: 'Iron Armada',
    description: 'Clear Act I (Sectors 1–2) without deploying a single Smart Bomb.',
    entryFeeSalvage: 250,
    rewardBadgeId: 'badge_iron_armada',
    rewardBadgeName: 'NO-BOMB VANGUARD',
    rewardLiveryId: null,
  },
  contract_ace_collector: {
    id: 'contract_ace_collector',
    name: 'Ace Collector',
    description: 'Hold maximum x2.5 Medal Chain through a Boss defeat.',
    entryFeeSalvage: 200,
    rewardBadgeId: 'badge_ace_collector',
    rewardBadgeName: 'GOLDEN CHAIN',
    rewardLiveryId: null,
  },
};

export function isKnownContractId(value: unknown): value is KnownContractId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CONTRACTS, value);
}

export function getContractDef(contractId: string): ContractDef | undefined {
  return isKnownContractId(contractId) ? CONTRACTS[contractId] : undefined;
}
