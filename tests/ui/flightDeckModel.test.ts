import { describe, expect, it } from 'vitest';
import { createDefaultProfileV4 } from '@platform/storageV4';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import {
  DECK_COUNT,
  TITLE_ZONES,
  buildFlightDeckItems,
  buildSortieOptions,
  effectiveCampaign,
  indexAfterVanish,
  kitsForPlane,
  sortieLockReason,
  zoneOfItem,
  type FlightDeckItemsInput,
  type SortieRequest,
} from '@ui/overlays/flightDeckModel';

const items = (patch: Partial<FlightDeckItemsInput> = {}): string[] =>
  buildFlightDeckItems({
    coop: false, hasCheckpoint: false, hasNotice: false, hasOnline: false,
    kind: 'campaign', arcadePure: false, showThreatPicker: true, hasPracticeBoss: false, ...patch,
  });
const sub = (keys: readonly string[]): string[] => keys.filter((k) => k.startsWith('sub:'));

describe('buildFlightDeckItems', () => {
  it('puts the deck first and gives every item a unique key in a linked zone', () => {
    for (const kind of ['campaign', 'drop_in', 'boss_practice'] as const) {
      const keys = items({ kind, coop: true, hasCheckpoint: true, hasNotice: true, hasOnline: true, hasPracticeBoss: true });
      expect(keys.slice(0, DECK_COUNT)).toEqual(WEAPON_PLANE_ORDER.map((id) => `deck:${id}`));
      expect(new Set(keys).size).toBe(keys.length);
      for (const key of keys) expect(TITLE_ZONES, key).toHaveProperty(zoneOfItem(key));
    }
  });

  it('lists only the submode items the sortie shows', () => {
    expect(sub(items({ showThreatPicker: false }))).toEqual(['sub:arcade']);
    expect(sub(items({ kind: 'drop_in', arcadePure: true }))).toEqual(['sub:arcade', ...[1, 2, 3, 4, 5].map((a) => `sub:act:${a}`)]);
    const kits = ['sub:kit:0', 'sub:kit:1', 'sub:kit:2'];
    expect(sub(items({ kind: 'boss_practice' }))).toEqual(['sub:arcade', ...kits]);
    expect(sub(items({ kind: 'boss_practice', hasPracticeBoss: true }))).toEqual(['sub:arcade', 'sub:boss', 'sub:phase', 'sub:lastbuild', ...kits]);
    expect(sub(items({ kind: 'boss_practice', hasPracticeBoss: true, arcadePure: true }))).toEqual(['sub:arcade', 'sub:boss', 'sub:phase']);
  });
});

describe('indexAfterVanish', () => {
  const open = { launchBlocked: false, resumeBlocked: false, maxThreat: 5 };
  const landing = (keys: readonly string[], zone: string, coop: boolean, locks = open): string | undefined =>
    keys[indexAfterVanish(keys, zone, keys.length - 1, coop, locks, 2)];

  it('stays in the zone, skipping blocked items', () => {
    expect(landing(items(), 'submode', false)).toBe('sub:arcade');
    expect(landing(items({ coop: true }), 'launch', true)).toBe('launch:ready');
    const withCheckpoint = items({ hasCheckpoint: true });
    expect(landing(withCheckpoint, 'launch', false)).toBe('launch:resume');
    expect(landing(withCheckpoint, 'launch', false, { ...open, resumeBlocked: true })).toBe('launch:go');
    expect(landing(withCheckpoint, 'launch', false, { ...open, resumeBlocked: true, launchBlocked: true })).toBe('launch:discard');
    expect(landing(items(), 'top', false)).toBe('top:controls');
  });

  it('falls back to the selected plane when nothing in the zone can take the cursor', () => {
    expect(landing(items(), 'launch', false, { ...open, launchBlocked: true })).toBe(`deck:${WEAPON_PLANE_ORDER[2]}`);
  });
});

describe('sortie locks and launch request', () => {
  it('explains a locked act or empty Boss Practice, and never locks the campaign', () => {
    const profile = createDefaultProfileV4();
    expect(sortieLockReason(profile, 'campaign', 5, null)).toBeNull();
    expect(sortieLockReason(profile, 'drop_in', 1, null)).toBeNull();
    expect(sortieLockReason(profile, 'drop_in', 2, null)).toMatch(/^ACT II LOCKED · CLEAR ./);
    expect(sortieLockReason(profile, 'boss_practice', 1, null)).toBe('BOSS PRACTICE LOCKED · REACH ANY BOSS');
  });

  const request = (patch: Partial<SortieRequest>) =>
    buildSortieOptions({
      weapons: ['wpn_beam', null], campaignMode: 'classic', kind: 'campaign', arcadePure: false, threatRank: 3,
      kitFor: (_player, id) => kitsForPlane(id)[0]!, useLastBuild: true, practiceBoss: null, practicePhase: 2, dropInAct: 1, ...patch,
    });

  it('drops the options that do not belong to the sortie kind', () => {
    expect(request({})).toEqual({
      weapons: ['wpn_beam', null], mode: 'solo', campaignMode: 'classic', runKind: 'campaign',
      arcadePure: false, threatRank: 3, doctrineKits: [null, null], useLastBuild: false,
    });
    expect(effectiveCampaign('drop_in', 'classic')).toBe('core');
    const dropIn = request({ kind: 'drop_in', weapons: ['wpn_beam', 'wpn_flamer'] });
    expect(dropIn).toMatchObject({ mode: 'coop', campaignMode: 'core', threatRank: 0, useLastBuild: false });
    expect(dropIn.startSectorId).toBeDefined();
    expect(dropIn.doctrineKits).toEqual([kitsForPlane('wpn_beam')[0], kitsForPlane('wpn_flamer')[0]]);
    expect(request({ kind: 'boss_practice', arcadePure: true })).toMatchObject({ doctrineKits: [null, null], useLastBuild: false });
  });
});
