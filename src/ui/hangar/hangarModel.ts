// Fire Sharker v0.4 — pure 3-Tab Mirror Hangar view-model rules (no React, no DOM; unit-tested).
//
// Reads strictly from `SquadronSaveV3` & `MirrorHudNode[]`. Zero retired XP/Rank/Tech-Tier/
// Fragments/Blueprints/Evolutions/Modules/Presets logic.
import type { HangarTabId, MirrorHudNode } from '@app/hudStore';
import type { AirframeId, LiveryId, MirrorNodeId, WeaponId } from '@content/types';
import type { PilotLoadoutV3, SquadronSaveV3 } from '@content/saveTypes';
import type { KnownContractId } from '@content/contracts';
import { AIRFRAMES, AIRFRAME_SALVAGE_COSTS } from '@content/airframes';
import { MIRROR_NODES, MIRROR_NODE_ORDER } from '@content/mirror';
import { MAX_SHIELD_CHARGES_CAP, formatCount } from '../format';
import { craftableNow, type ProgressSaveV3 } from '../progressModel';

export const AIRFRAME_ORDER: readonly AirframeId[] = [
  'chassis_balanced',
  'chassis_interceptor',
  'chassis_gunship',
  'chassis_phantom',
];

/** Anything the live Inspector can describe in the 3-Tab Mirror Hangar. */
export type HangarSubject =
  | { readonly kind: 'airframe'; readonly id: AirframeId }
  | { readonly kind: 'weapon'; readonly id: WeaponId | null; readonly hardpoint: 'primary' | 'secondary' }
  | { readonly kind: 'mirror'; readonly id: MirrorNodeId }
  | { readonly kind: 'livery'; readonly id: LiveryId }
  | { readonly kind: 'contract'; readonly id: KnownContractId };

/** Stable focus key matching `CraftableEntry.focusId` from `progressModel`. */
export function subjectFocusId(s: HangarSubject): string {
  switch (s.kind) {
    case 'airframe':
    case 'mirror':
      return s.id;
    case 'weapon':
      return `${s.hardpoint}-${s.id ?? 'none'}`;
    case 'livery':
      return `livery-${s.id}`;
    case 'contract':
      return `contract-${s.id}`;
  }
}

export const sameSubject = (a: HangarSubject | null, b: HangarSubject | null): boolean =>
  a === b || (a !== null && b !== null && a.kind === b.kind && subjectFocusId(a) === subjectFocusId(b));

/**
 * Patch that mounts `weaponId` as Primary. The same weapon can never sit in both
 * hardpoints, so a collision swaps Primary <-> Secondary cleanly.
 */
export function primaryWeaponPatch(l: PilotLoadoutV3, weaponId: WeaponId): Partial<PilotLoadoutV3> {
  if (l.primaryWeaponId === weaponId) return {};
  if (l.secondaryWeaponId === weaponId) {
    return {
      primaryWeaponId: weaponId,
      secondaryWeaponId: l.primaryWeaponId,
    };
  }
  return { primaryWeaponId: weaponId };
}

/** Patch that mounts `weaponId` (or nothing) as Secondary; refuses to duplicate Primary. */
export function secondaryWeaponPatch(l: PilotLoadoutV3, weaponId: WeaponId | null): Partial<PilotLoadoutV3> {
  if (weaponId === l.secondaryWeaponId || weaponId === l.primaryWeaponId) return {};
  return { secondaryWeaponId: weaponId };
}

/** Display-only mirror of Airframe + Mirror of Night rank stats (no @sim import). */
export interface ShipStats {
  readonly moveSpeedFx: number;
  readonly focusSpeedFx: number;
  readonly maxShieldCharges: number;
  readonly startingBombs: number;
  readonly maxBombs: number;
  readonly swapRampTicks: number;
  readonly capacitorRateBonusBps: number;
}

const THRUSTER_BONUS_BPS = [0, 600, 1_200] as const;

export function shipStats(
  airframeId: AirframeId,
  mirrorRanks: Readonly<Partial<Record<MirrorNodeId, number>>> = {},
): ShipStats {
  const af = AIRFRAMES[airframeId];
  const thrusterRank = Math.max(0, Math.min(2, mirrorRanks.mirror_thrusters ?? 0));
  const thrusterBps = THRUSTER_BONUS_BPS[thrusterRank] ?? 0;
  const moveSpeedFx = Math.round((af.moveSpeedFx * (10_000 + thrusterBps)) / 10_000);
  const focusSpeedFx = Math.round((af.focusSpeedFx * (10_000 + thrusterBps)) / 10_000);

  const shieldRank = Math.max(0, Math.min(2, mirrorRanks.mirror_shield_cap ?? 0));
  const extraShield = shieldRank >= 2 ? 1 : 0;
  const maxShieldCharges =
    airframeId === 'chassis_phantom'
      ? 1
      : Math.max(1, Math.min(MAX_SHIELD_CHARGES_CAP, af.maxShieldCharges + extraShield));

  const ordnanceRank = Math.max(0, Math.min(2, mirrorRanks.mirror_ordnance_bay ?? 0));
  const startingBombs = af.startingBombs + ordnanceRank;
  const maxBombs = af.maxBombs + ordnanceRank;

  const capacitorRateBonusBps = airframeId === 'chassis_phantom' ? 0 : af.capacitorRateBonusBps;

  return {
    moveSpeedFx,
    focusSpeedFx,
    maxShieldCharges,
    startingBombs,
    maxBombs,
    swapRampTicks: af.swapRampTicks,
    capacitorRateBonusBps,
  };
}

export type StatKey = 'speed' | 'focus' | 'shields' | 'bombs' | 'swap' | 'gauge';

export interface StatRow {
  readonly key: StatKey;
  readonly label: string;
  /** Segment value (fractional; StatBar rounds). Higher is always better. */
  readonly value: number;
  readonly segments: number;
  readonly text: string;
}

const pxPerSecond = (fx: number): number => Math.round((fx * 60) / 256);

/** Human-readable stat rows (SPEED · FOCUS SPEED · SHIELDS · BOMBS · SWAP TIME · GAUGE CHARGE). */
export function shipStatRows(s: ShipStats): StatRow[] {
  const gaugePct = 100 + s.capacitorRateBonusBps / 100;
  return [
    { key: 'speed', label: 'SPEED', value: (s.moveSpeedFx / 860) * 12, segments: 12, text: `${pxPerSecond(s.moveSpeedFx)} PX/S` },
    { key: 'focus', label: 'FOCUS SPEED', value: (s.focusSpeedFx / 430) * 12, segments: 12, text: `${pxPerSecond(s.focusSpeedFx)} PX/S` },
    { key: 'shields', label: 'SHIELDS', value: s.maxShieldCharges, segments: MAX_SHIELD_CHARGES_CAP, text: `${s.maxShieldCharges} MAX` },
    { key: 'bombs', label: 'BOMBS', value: Math.min(8, s.maxBombs), segments: 8, text: `${s.startingBombs}/${s.maxBombs}` },
    { key: 'swap', label: 'SWAP TIME', value: 120 / Math.max(1, s.swapRampTicks), segments: 12, text: `${(s.swapRampTicks / 60).toFixed(2)}s` },
    { key: 'gauge', label: 'GAUGE CHARGE', value: gaugePct / 12.5, segments: 12, text: `${Math.round(gaugePct)}%` },
  ];
}

/** −1 worse · 0 same · +1 better (raw, before segment rounding). */
export function statDelta(cur: StatRow, next: StatRow | undefined): -1 | 0 | 1 {
  if (next === undefined) return 0;
  const d = next.value - cur.value;
  return Math.abs(d) < 1e-6 ? 0 : d > 0 ? 1 : -1;
}

export type RibbonTone = 'emerald' | 'cyan' | 'amber' | 'crimson' | 'violet' | 'off';

export interface Ribbon {
  readonly label: string;
  readonly tone: RibbonTone;
}

export type AirframeUnlockState = 'unlocked' | 'affordable' | 'locked';

export interface AirframeUnlockInfo {
  readonly state: AirframeUnlockState;
  readonly summary: string;
  readonly cost: number;
  readonly have: number;
  readonly short: number;
}

type AirframeSaveV3 = Pick<SquadronSaveV3, 'salvage' | 'unlockedAirframes'>;

/** Direct v0.4 single-currency Salvage airframe unlock info (zero Blueprint / Tech Tier gates). */
export function airframeUnlockInfo(save: AirframeSaveV3, id: AirframeId): AirframeUnlockInfo {
  const cost = AIRFRAME_SALVAGE_COSTS[id];
  const have = save.salvage;
  const short = Math.max(0, cost - have);
  const owned = save.unlockedAirframes.includes(id);
  const state: AirframeUnlockState = owned
    ? 'unlocked'
    : cost > 0 && have >= cost
      ? 'affordable'
      : 'locked';
  const summary = cost === 0 ? 'STARTER AIRFRAME' : `${formatCount(cost)} SALVAGE`;
  return { state, summary, cost, have, short };
}

export interface MirrorActivePerk {
  readonly id: MirrorNodeId | 'contract_purist_run';
  readonly label: string;
  readonly tone: 'cyan' | 'emerald' | 'amber' | 'crimson';
}

export interface MirrorPerksContext {
  readonly airframeId?: AirframeId;
  readonly armedContractId?: string | null;
}

/** Compact active Mirror perks for the Hangar left-bay summary strip. */
export function mirrorActivePerks(
  mirrorRanks: Readonly<Partial<Record<MirrorNodeId, number>>>,
  ctx?: MirrorPerksContext,
): readonly MirrorActivePerk[] {
  if (ctx?.armedContractId === 'contract_purist_run') {
    return [{ id: 'contract_purist_run', label: 'PURIST RUN · MIRROR OFF · MK-I ENFORCED', tone: 'amber' }];
  }

  const out: MirrorActivePerk[] = [];
  const r = (id: MirrorNodeId): number => Math.max(0, mirrorRanks[id] ?? 0);

  if (r('mirror_dual_hardpoint') >= 1) out.push({ id: 'mirror_dual_hardpoint', label: 'DUAL MOUNT', tone: 'cyan' });
  if (r('mirror_reserve_hull') > 0) out.push({ id: 'mirror_reserve_hull', label: `+${r('mirror_reserve_hull')} LIVES`, tone: 'emerald' });
  if (r('mirror_shield_cap') === 1) out.push({ id: 'mirror_shield_cap', label: 'SHIELD 32s CD', tone: 'cyan' });
  else if (r('mirror_shield_cap') >= 2) {
    if (ctx?.airframeId === 'chassis_phantom') {
      out.push({ id: 'mirror_shield_cap', label: '1 MAX SHIELD (PHANTOM CAP)', tone: 'amber' });
    } else {
      out.push({ id: 'mirror_shield_cap', label: '2 MAX SHIELDS', tone: 'emerald' });
    }
  }
  if (r('mirror_rerolls') > 0) out.push({ id: 'mirror_rerolls', label: `+${r('mirror_rerolls')} REROLLS`, tone: 'amber' });
  if (r('mirror_requisition') > 0) out.push({ id: 'mirror_requisition', label: `+${r('mirror_requisition') * 10}% RARE`, tone: 'amber' });
  if (r('mirror_duo_resonance') > 0) out.push({ id: 'mirror_duo_resonance', label: `+${r('mirror_duo_resonance') * 10}% DUO`, tone: 'amber' });
  if (r('mirror_vanguard_drop') >= 1) out.push({ id: 'mirror_vanguard_drop', label: 'T0 BOON DROP', tone: 'amber' });
  if (r('mirror_thrusters') > 0) out.push({ id: 'mirror_thrusters', label: `+${r('mirror_thrusters') * 6}% SPEED`, tone: 'cyan' });
  if (r('mirror_tractor_array') > 0) {
    const rad = r('mirror_tractor_array') >= 2 ? 44 : 28;
    out.push({ id: 'mirror_tractor_array', label: `MAG ${rad}px +${r('mirror_tractor_array') * 10}%`, tone: 'emerald' });
  }
  if (r('mirror_ordnance_bay') > 0) out.push({ id: 'mirror_ordnance_bay', label: `+${r('mirror_ordnance_bay')} BOMBS`, tone: 'amber' });

  return out;
}

/** Total invested Mirror ranks vs maximum possible across all 10 Mirror nodes. */
export function mirrorRankTotals(mirrorRanks: Readonly<Partial<Record<MirrorNodeId, number>>>): {
  readonly invested: number;
  readonly max: number;
} {
  let invested = 0;
  let max = 0;
  for (const id of MIRROR_NODE_ORDER) {
    const def = MIRROR_NODES[id];
    invested += Math.max(0, Math.min(def.maxRank, mirrorRanks[id] ?? 0));
    max += def.maxRank;
  }
  return { invested, max };
}

/**
 * Live "READY" badge counts per Hangar tab computed strictly from `saveV3` & `mirrorNodes`.
 */
export function readyCountByTab(
  saveV3: ProgressSaveV3,
  mirrorNodes?: readonly MirrorHudNode[],
): Readonly<Record<HangarTabId, number>> {
  const out: Record<HangarTabId, number> = {
    loadout: 0,
    tech_tree: 0,
    squadron: 0,
  };
  for (const e of craftableNow(saveV3, mirrorNodes)) {
    out[e.tab] += 1;
  }
  return out;
}

/** Salvage still missing for a purchase (0 when affordable). */
export const salvageShort = (save: Pick<SquadronSaveV3, 'salvage'>, cost: number): number =>
  Math.max(0, cost - save.salvage);
