// Fire Sharker — pure Flight Deck model: focus items and zones, sortie locks, focus retention and the launch
// request. No React, no DOM (unit-tested in tests/ui/flightDeckModel.test.ts).
import type { CampaignMode, StartSortieOptions } from '@app/hudStore';
import type { BossId, WeaponId } from '@content/types';
import type { ProfileSaveV4 } from '@content/saveTypes';
import { STRINGS_EN } from '@content/strings.en';
import { THREAT_RANKS } from '@content/threatRanks';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { DOCTRINE_KITS, DOCTRINE_KIT_ORDER, type DoctrineKitId } from '@content/doctrineKits';
import { DROP_IN_ACTS, isDropInActUnlocked, type DropInActNumber } from '@content/profileAccess';
import { nearestEnabledIndex, type ZoneLinks } from '../nav/spatial';
import { ROMAN } from '../format';

/** The six Flight Deck focus zones (2P vertical strip order). */
export const TITLE_ZONES: ZoneLinks = {
  top: { down: 'mode' },
  mode: { up: 'top', down: 'campaign' },
  campaign: { up: 'mode', down: 'submode' },
  submode: { up: 'campaign', down: 'deck' },
  deck: { up: 'submode', down: 'launch' },
  launch: { up: 'deck' },
};

/** Solo Flight Deck focus zones: adds horizontal `mode <-> campaign` links matching the 2-col strip layout. */
export const TITLE_ZONES_SOLO: ZoneLinks = {
  ...TITLE_ZONES,
  mode: { up: 'top', right: 'campaign', down: 'campaign' },
  campaign: { up: 'mode', left: 'mode', down: 'submode' },
};

export type FlightDeckKind = 'campaign' | 'drop_in' | 'boss_practice';

export const SORTIE_KINDS: readonly { readonly kind: FlightDeckKind; readonly label: string }[] = [
  { kind: 'campaign', label: 'CAMPAIGN' },
  { kind: 'drop_in', label: 'DROP-IN' },
  { kind: 'boss_practice', label: 'BOSS PRACTICE' },
];

export const DECK_COUNT = WEAPON_PLANE_ORDER.length;

/** Deck index of a plane (the first one when unknown). */
export const deckIndexOf = (weaponId: WeaponId): number => Math.max(0, WEAPON_PLANE_ORDER.indexOf(weaponId));

/** The 3 Doctrine Kits of a plane, in catalogue order. */
export function kitsForPlane(weaponId: WeaponId): readonly DoctrineKitId[] {
  return DOCTRINE_KIT_ORDER.filter((id) => DOCTRINE_KITS[id].weaponId === weaponId);
}

/** Cycle a plane's kit selection by `step` (wraps). */
export function cycleKit(weaponId: WeaponId, current: DoctrineKitId | undefined, step: -1 | 1): DoctrineKitId {
  const kits = kitsForPlane(weaponId);
  const idx = current !== undefined ? kits.indexOf(current) : -1;
  const base = idx < 0 ? 0 : idx;
  return kits[(base + step + kits.length) % kits.length] as DoctrineKitId;
}

export function bossName(id: BossId): string {
  return (STRINGS_EN.bosses as Readonly<Record<string, { readonly name: string }>>)[id]?.name ?? id;
}

/* ------------------------------------------------------------------ */
/* Sortie derivation                                                   */
/* ------------------------------------------------------------------ */

/** The selected sortie kind when it is one the Flight Deck offers, else the campaign. */
export function flightDeckKind(kind: string): FlightDeckKind {
  return kind === 'drop_in' || kind === 'boss_practice' ? kind : 'campaign';
}

/** Drop-In always flies the Core campaign, whatever the campaign strip shows. */
export function effectiveCampaign(kind: FlightDeckKind, campaignMode: CampaignMode): CampaignMode {
  return kind === 'drop_in' ? 'core' : campaignMode;
}

export const dropInActDef = (act: DropInActNumber) => DROP_IN_ACTS.find((d) => d.act === act) ?? DROP_IN_ACTS[0]!;

/** Why the selected sortie cannot launch, or `null` when it is unlocked. */
export function sortieLockReason(
  profile: ProfileSaveV4,
  kind: FlightDeckKind,
  act: DropInActNumber,
  practiceBoss: BossId | null,
): string | null {
  if (kind === 'drop_in' && !isDropInActUnlocked(profile, act)) {
    const req = dropInActDef(act).requiresBossId;
    return `ACT ${ROMAN[act]} LOCKED · CLEAR ${req !== null ? bossName(req).toUpperCase() : 'THE PREVIOUS ACT'}`;
  }
  return kind === 'boss_practice' && practiceBoss === null ? 'BOSS PRACTICE LOCKED · REACH ANY BOSS' : null;
}

export interface SortieRequest {
  readonly weapons: readonly [WeaponId, WeaponId | null];
  readonly campaignMode: CampaignMode;
  readonly kind: FlightDeckKind;
  readonly arcadePure: boolean;
  readonly threatRank: number;
  readonly kitFor: (player: 'p1' | 'p2', weaponId: WeaponId) => DoctrineKitId;
  readonly useLastBuild: boolean;
  readonly practiceBoss: BossId | null;
  readonly practicePhase: 1 | 2 | 3;
  readonly dropInAct: DropInActNumber;
}

/** The launch request. Options that do not apply to the sortie kind are reset, never passed through. */
export function buildSortieOptions(r: SortieRequest): StartSortieOptions {
  const [w1, w2] = r.weapons;
  const kits = !r.arcadePure && r.kind !== 'campaign';
  return {
    weapons: r.weapons,
    mode: w2 === null ? 'solo' : 'coop',
    campaignMode: effectiveCampaign(r.kind, r.campaignMode),
    runKind: r.kind,
    arcadePure: r.arcadePure,
    threatRank: r.kind === 'campaign' ? r.threatRank : 0,
    doctrineKits: kits ? [r.kitFor('p1', w1), w2 !== null ? r.kitFor('p2', w2) : null] : [null, null],
    useLastBuild: r.kind === 'boss_practice' && !r.arcadePure && r.useLastBuild,
    ...(r.kind === 'boss_practice' && r.practiceBoss !== null
      ? { practiceBossId: r.practiceBoss, practicePhase: r.practicePhase }
      : {}),
    ...(r.kind === 'drop_in' ? { startSectorId: dropInActDef(r.dropInAct).sectorId } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* Focus items                                                         */
/* ------------------------------------------------------------------ */

export interface FlightDeckItemsInput {
  readonly coop: boolean;
  readonly hasCheckpoint: boolean;
  readonly hasNotice: boolean;
  readonly hasOnline: boolean;
  readonly kind: FlightDeckKind;
  readonly arcadePure: boolean;
  readonly showThreatPicker: boolean;
  readonly hasPracticeBoss: boolean;
}

/** Keys of every focusable item, in cursor order. The deck comes first, so a card's index is its deck index. */
export function buildFlightDeckItems(i: FlightDeckItemsInput): string[] {
  const keys = WEAPON_PLANE_ORDER.map((id) => `deck:${id}`);
  if (i.coop) keys.push('launch:ready', 'launch:swap');
  keys.push('launch:go');
  if (i.hasCheckpoint) keys.push('launch:resume', 'launch:discard');
  if (i.hasNotice) keys.push('top:notice');
  if (i.hasOnline) keys.push('top:online');
  keys.push('top:options', 'top:controls', 'mode:toggle');
  for (const k of SORTIE_KINDS) keys.push(`mode:${k.kind}`);
  keys.push('campaign:core', 'campaign:classic', 'sub:arcade');
  if (i.kind === 'campaign') {
    if (i.showThreatPicker) for (const def of THREAT_RANKS) keys.push(`sub:threat:${def.rank}`);
  } else if (i.kind === 'drop_in') {
    for (const def of DROP_IN_ACTS) keys.push(`sub:act:${def.act}`);
  } else if (i.hasPracticeBoss) {
    keys.push('sub:boss', 'sub:phase');
    if (!i.arcadePure) keys.push('sub:lastbuild');
  }
  if (!i.arcadePure && i.kind !== 'campaign') keys.push('sub:kit:0', 'sub:kit:1', 'sub:kit:2');
  return keys;
}

/** Focus zone of an item key (`sub:*` items live in the `submode` zone). */
export function zoneOfItem(key: string): string {
  const prefix = key.split(':')[0] ?? '';
  return prefix === 'sub' ? 'submode' : prefix;
}

export interface ItemLocks {
  readonly launchBlocked: boolean;
  readonly resumeBlocked: boolean;
  readonly maxThreat: number;
}

function isItemBlocked(key: string, locks: ItemLocks): boolean {
  if (key === 'launch:go') return locks.launchBlocked;
  if (key === 'launch:resume') return locks.resumeBlocked;
  return key.startsWith('sub:threat:') && Number(key.slice('sub:threat:'.length)) > locks.maxThreat;
}

/** Where the cursor goes when its item left the list: same zone if anything there can take it, else `deckIndex`. */
export function indexAfterVanish(
  keys: readonly string[],
  zone: string,
  focusedIndex: number,
  coop: boolean,
  locks: ItemLocks,
  deckIndex: number,
): number {
  const preferred =
    zone === 'submode' ? ['sub:arcade'] : zone !== 'launch' ? [] : coop ? ['launch:ready'] : ['launch:resume', 'launch:go'];
  for (const key of preferred) if (keys.includes(key) && !isItemBlocked(key, locks)) return keys.indexOf(key);
  return nearestEnabledIndex(focusedIndex, keys.length, (i) => zoneOfItem(keys[i]!) !== zone || isItemBlocked(keys[i]!, locks)) ?? deckIndex;
}
