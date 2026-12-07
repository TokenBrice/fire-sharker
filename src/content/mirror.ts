// Fire Sharker v0.4 — 10-node Mirror of Night Hangar Tech Tree (5,700 Salvage total across §4.3 node costs).
//
// Pure content data: zero DOM, zero Math.*, zero external imports.
// Zero Mirror DPS nodes: every node grants utility, survivability, economy, or buildcraft control.

import type { MirrorNodeId } from './types';

export interface MirrorNodeDef {
  readonly id: MirrorNodeId;
  readonly name: string;
  readonly shortName: string;
  readonly description: string;
  readonly maxRank: number;
  /** Salvage cost for each rank (length === maxRank). */
  readonly costs: readonly number[];
  /** Human-readable effect text per rank (index 0 = Rank 1). */
  readonly rankSummaries: readonly string[];
  /** Strictly zero DPS bonus — enforced by v0.4 architectural invariants. */
  readonly dpsBonusBps: 0;
}

export const MIRROR_NODE_ORDER: readonly MirrorNodeId[] = [
  'mirror_graze_collector',
  'mirror_reserve_hull',
  'mirror_shield_cap',
  'mirror_rerolls',
  'mirror_requisition',
  'mirror_duo_resonance',
  'mirror_vanguard_drop',
  'mirror_thrusters',
  'mirror_tractor_array',
  'mirror_ordnance_bay',
] as const;

export const MIRROR_NODES: Readonly<Record<MirrorNodeId, MirrorNodeDef>> = {
  mirror_graze_collector: {
    id: 'mirror_graze_collector',
    name: 'Graze Siphon Array',
    shortName: 'GRAZE SIPHON',
    description: 'Expand pilot graze sensor ring (+4 px) and boost Capacitor charge rate (+15%; Phantom shield lock applies).',
    maxRank: 1,
    costs: [150],
    rankSummaries: ['+4 px graze ring & +15% Capacitor rate'],
    dpsBonusBps: 0,
  },
  mirror_reserve_hull: {
    id: 'mirror_reserve_hull',
    name: 'Reserve Airframes',
    shortName: 'RESERVE HULL',
    description: 'Deploy into sorties with additional reserve lives (3 -> 4 -> 5).',
    maxRank: 2,
    costs: [200, 450],
    rankSummaries: ['+1 Starting Life (4 total)', '+2 Starting Lives (5 total)'],
    dpsBonusBps: 0,
  },
  mirror_shield_cap: {
    id: 'mirror_shield_cap',
    name: 'Aegis Capacitor Cell',
    shortName: 'SHIELD CAP',
    description: 'R1 reduces min shield-mint cooldown (40s -> 32s). R2 grants +1 Max Shield Charge (1 -> 2; Phantom locked 1).',
    maxRank: 2,
    costs: [250, 550],
    rankSummaries: ['Min shield recharge 40s -> 32s', '+1 Max Shield Charge (2 max; Phantom locked 1)'],
    dpsBonusBps: 0,
  },
  mirror_rerolls: {
    id: 'mirror_rerolls',
    name: 'Tactical Reroll Relay',
    shortName: 'REROLLS',
    description: 'Start each sortie with shared Sponsor Boon & Hammer draft rerolls.',
    maxRank: 3,
    costs: [150, 250, 400],
    rankSummaries: ['+1 shared Draft Reroll / sortie', '+2 shared Draft Rerolls / sortie', '+3 shared Draft Rerolls / sortie'],
    dpsBonusBps: 0,
  },
  mirror_requisition: {
    id: 'mirror_requisition',
    name: 'Priority Requisition',
    shortName: 'REQUISITION',
    description: 'Increase Rare and Heroic Sponsor Boon offer odds during in-run drafts.',
    maxRank: 3,
    costs: [150, 250, 400],
    rankSummaries: ['+10% Rare & Heroic Boon odds', '+20% Rare & Heroic Boon odds', '+30% Rare & Heroic Boon odds'],
    dpsBonusBps: 0,
  },
  mirror_duo_resonance: {
    id: 'mirror_duo_resonance',
    name: 'Duo Resonance Bus',
    shortName: 'DUO RESONANCE',
    description: 'Boost cross-Sponsor Duo Synergy offer odds when eligible.',
    maxRank: 2,
    costs: [200, 400],
    rankSummaries: ['+10% Duo Synergy offer odds', '+20% Duo Synergy offer odds'],
    dpsBonusBps: 0,
  },
  mirror_vanguard_drop: {
    id: 'mirror_vanguard_drop',
    name: 'Vanguard Drop Pod',
    shortName: 'VANGUARD DROP',
    description: 'Launch Campaign sorties with a Tick-0 Starter Sponsor Boon draft.',
    maxRank: 1,
    costs: [350],
    rankSummaries: ['Start Campaign with Tick-0 Sponsor Boon Draft'],
    dpsBonusBps: 0,
  },
  mirror_thrusters: {
    id: 'mirror_thrusters',
    name: 'Vectored Thrusters',
    shortName: 'THRUSTERS',
    description: 'Increase nimble base flight speed without altering controls.',
    maxRank: 2,
    costs: [150, 350],
    rankSummaries: ['+6% flight speed', '+12% flight speed'],
    dpsBonusBps: 0,
  },
  mirror_tractor_array: {
    id: 'mirror_tractor_array',
    name: 'Salvage Tractor Array',
    shortName: 'TRACTOR ARRAY',
    description: 'Expand passive pickup magnet radius (28 px -> 44 px) and sortie Salvage yield.',
    maxRank: 2,
    costs: [150, 300],
    rankSummaries: ['28 px magnet + +10% Salvage', '44 px magnet + +20% Salvage'],
    dpsBonusBps: 0,
  },
  mirror_ordnance_bay: {
    id: 'mirror_ordnance_bay',
    name: 'Expanded Ordnance Bay',
    shortName: 'ORDNANCE BAY',
    description: 'Expand the Smart Bomb bay: R1 adds +1 Max Smart Bomb, R2 adds +1 Starting Smart Bomb (0/0 on Volt-Seeker).',
    maxRank: 2,
    costs: [200, 400],
    rankSummaries: ['+1 Max Smart Bomb (2 -> 3 standard, 3 -> 4 Ironclad)', '+1 Starting Smart Bomb (2/3 standard, 3/4 Ironclad)'],
    dpsBonusBps: 0,
  },
} as const;

/** Exact total Salvage required to max all 10 Mirror nodes (150+650+800+800+800+600+350+500+450+600 = 5,700). */
export const MIRROR_TOTAL_SALVAGE_COST = 5_700 as const;

export function createDefaultMirrorRanks(): Record<MirrorNodeId, number> {
  return {
    mirror_graze_collector: 0,
    mirror_reserve_hull: 0,
    mirror_shield_cap: 0,
    mirror_rerolls: 0,
    mirror_requisition: 0,
    mirror_duo_resonance: 0,
    mirror_vanguard_drop: 0,
    mirror_thrusters: 0,
    mirror_tractor_array: 0,
    mirror_ordnance_bay: 0,
  };
}

export function isMirrorNodeId(value: unknown): value is MirrorNodeId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(MIRROR_NODES, value);
}

/** Returns the Salvage cost to buy the next rank of `nodeId`, or `null` if already maxed. */
export function getMirrorNodeCost(nodeId: MirrorNodeId, currentRank: number): number | null {
  const def = MIRROR_NODES[nodeId];
  if (currentRank < 0 || currentRank >= def.maxRank) return null;
  return def.costs[currentRank] ?? null;
}
