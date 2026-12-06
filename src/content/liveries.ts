/**
 * Fire Sharker v1.0 — Cosmetic Squadron Liveries (Endgame Salvage Sink & Contract Rewards).
 *
 * Pure content data (outside `ResolvedPilotLoadout` and `CONTENT_HASH` — strictly cosmetic,
 * zero combat/sim impact).
 *
 * Every livery satisfies:
 *  - Player Foreground Contrast Floor:
 *      outline V <= 0.14, main V >= 0.62, hi V >= 0.80, stripe V >= 0.88.
 *  - Toaplan Palette Law:
 *      0 pixels in the forbidden enemy-bullet hue band (H 275°–345°, S > 0.25, V > 0.30),
 *      both raw and under all 4 CVD/HC matrices (deuteranopia, protanopia, tritanopia, high_contrast).
 *  - Cobalt Naval keeps its blue ramp inside H ∈ [200°, 225°] for tritanopia safety.
 *  - `colorGroup` enables automatic high-contrast 2P co-op trim whenever P1 and P2 share a
 *    livery or color family.
 */
import type { ContractId, LiveryColorGroup, LiveryId } from './types';

export interface LiveryRamp {
  readonly outline: number;
  readonly deep: number;
  readonly dark: number;
  readonly main: number;
  readonly light: number;
  readonly hi: number;
  readonly stripe: number;
}

export interface LiveryDef {
  readonly id: LiveryId;
  readonly name: string;
  readonly description: string;
  readonly colorGroup: LiveryColorGroup;
  /** Salvage price in Hangar (`0` for starter defaults or contract-exclusive liveries). */
  readonly salvageCost: number;
  /** Optional Challenge Contract that grants this livery on completion. */
  readonly rewardContractId: ContractId | null;
  readonly defaultForPilot: 0 | 1 | null;
  readonly ramp: LiveryRamp;
}

export const LIVERY_ORDER: readonly LiveryId[] = [
  'livery_crimson',
  'livery_amber',
  'livery_olive',
  'livery_cobalt',
  'livery_ochre',
  'livery_arctic',
  'livery_graphite',
  'livery_otakebi_gold',
] as const;

export const LIVERIES: Readonly<Record<LiveryId, LiveryDef>> = {
  livery_crimson: {
    id: 'livery_crimson',
    name: 'CRIMSON CLASSIC',
    description: 'Standard P1 Fire Sharker scarlet enamel with ivory recognition stripes.',
    colorGroup: 'red',
    salvageCost: 0,
    rewardContractId: null,
    defaultForPilot: 0,
    ramp: {
      outline: 0x1c0605,
      deep: 0x5e0f0e,
      dark: 0x931c1b,
      main: 0xd92b2b,
      light: 0xf2584a,
      hi: 0xff9c84,
      stripe: 0xf4ead2,
    },
  },
  livery_amber: {
    id: 'livery_amber',
    name: 'AMBER ACE',
    description: 'Standard P2 squadron gold-amber lacquer with high-visibility cream trim.',
    colorGroup: 'gold',
    salvageCost: 0,
    rewardContractId: null,
    defaultForPilot: 1,
    ramp: {
      outline: 0x1e1203,
      deep: 0x5c3406,
      dark: 0x9c5e0e,
      main: 0xe89b1c,
      light: 0xf8c04a,
      hi: 0xffe596,
      stripe: 0xfff5d6,
    },
  },
  livery_olive: {
    id: 'livery_olive',
    name: 'OLIVE VANGUARD',
    description: 'High-contrast Emerald Foothills olive-lime airframe with parchment wing bands.',
    colorGroup: 'green',
    salvageCost: 400,
    rewardContractId: null,
    defaultForPilot: null,
    ramp: {
      outline: 0x0b1a0c,
      deep: 0x264b22,
      dark: 0x457536,
      main: 0x6ba84f,
      light: 0x94cb6f,
      hi: 0xcde89e,
      stripe: 0xf4e8c4,
    },
  },
  livery_cobalt: {
    id: 'livery_cobalt',
    name: 'COBALT NAVAL',
    description: 'Azure Armada cerulean interceptor trim calibrated for full color-blind clarity.',
    colorGroup: 'blue',
    salvageCost: 550,
    rewardContractId: null,
    defaultForPilot: null,
    ramp: {
      outline: 0x071420,
      deep: 0x143857,
      dark: 0x1e5c8c,
      main: 0x2f8ac4,
      light: 0x5cb3e3,
      hi: 0x9dd4f5,
      stripe: 0xf6f0dc,
    },
  },
  livery_ochre: {
    id: 'livery_ochre',
    name: 'OCHRE DESERT',
    description: 'Scorched Dune Bastion sun-baked ochre armor with bleached linen stripes.',
    colorGroup: 'gold',
    salvageCost: 500,
    rewardContractId: null,
    defaultForPilot: null,
    ramp: {
      outline: 0x1e1307,
      deep: 0x5d3915,
      dark: 0x945c22,
      main: 0xc98a38,
      light: 0xe4b15d,
      hi: 0xf5d694,
      stripe: 0xfaf2de,
    },
  },
  livery_arctic: {
    id: 'livery_arctic',
    name: 'ARCTIC SLATE',
    description: 'Frostbound Perimeter glacier-ice alloy with high-visibility rescue-amber bands.',
    colorGroup: 'slate',
    salvageCost: 700,
    rewardContractId: null,
    defaultForPilot: null,
    ramp: {
      outline: 0x0f1922,
      deep: 0x334b5c,
      dark: 0x59798e,
      main: 0x8eb4c9,
      light: 0xb7d4e5,
      hi: 0xdeeffa,
      stripe: 0xffb84d,
    },
  },
  livery_graphite: {
    id: 'livery_graphite',
    name: 'GRAPHITE STEALTH',
    description: 'Brushed titanium-graphite hull with vermilion tactical flash. Also earned via Ghost Flight.',
    colorGroup: 'slate',
    salvageCost: 900,
    rewardContractId: 'contract_ghost_flight',
    defaultForPilot: null,
    ramp: {
      outline: 0x101318,
      deep: 0x353e48,
      dark: 0x626f7c,
      main: 0x99a6b3,
      light: 0xbcc7d2,
      hi: 0xdce5ee,
      stripe: 0xff6b3d,
    },
  },
  livery_otakebi_gold: {
    id: 'livery_otakebi_gold',
    name: 'GOLD OTAKEBI VICTOR',
    description: 'Ceremonial Sky Citadel burnished gold plate with platinum victory chevron.',
    colorGroup: 'gold',
    salvageCost: 1200,
    rewardContractId: 'contract_threat3_conqueror',
    defaultForPilot: null,
    ramp: {
      outline: 0x1e1604,
      deep: 0x66490b,
      dark: 0xa67a16,
      main: 0xe5b82e,
      light: 0xf7d863,
      hi: 0xfff0a6,
      stripe: 0xf7faff,
    },
  },
};

export function isLiveryId(value: unknown): value is LiveryId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(LIVERIES, value);
}

/** True when P2 needs an auto-baked high-contrast wing-band/spine/canopy trim in 2P co-op. */
export function needsCoopLiveryContrastTrim(p1LiveryId: LiveryId, p2LiveryId: LiveryId): boolean {
  if (p1LiveryId === p2LiveryId) return true;
  const p1 = LIVERIES[p1LiveryId];
  const p2 = LIVERIES[p2LiveryId];
  return p1.colorGroup === p2.colorGroup;
}
