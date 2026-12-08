/**
 * In-run progression wiring (v0.7): the deterministic Refit Bay lifecycle around the
 * `refitOffer` engine — opening the post-boss / post-stage bay on sector advance, the
 * immediate Core S6 crate offer, Zeppelin crate deferral / vacuum, and the replay-safe
 * `DraftCommand` application. Zero Hangar, zero Retrofits, zero Boons/Hammers.
 */
import type { ContentRegistry } from '@content/types';
import type { DraftCommand, RefitSlotKind } from '@content/v07SimTypes';
import { pushEvent } from '@sim/state/events';
import type { PlayerState, WorldState } from '@sim/state/world';
import {
  applyDraftCommand,
  openImmediateCrateOffer,
  openRefitOffer,
} from './refitOffer';

/**
 * @deprecated Legacy V1–V3 launch fixture bridge: resolves a `PilotLoadout`-shaped object to
 * its weapon (= plane). Kept ONLY until Wave 3.2D migrates the last test fixture to
 * `WorldInitOptions.weapons`; v0.7 launches pass `weapons` directly.
 */
export interface LegacyLaunchLoadout {
  readonly primaryWeaponId: PlayerState['weaponId'];
}

/** @deprecated See `LegacyLaunchLoadout`. */
export function resolvePlayerLoadout(loadout: LegacyLaunchLoadout): LegacyLaunchLoadout {
  return { primaryWeaponId: loadout.primaryWeaponId };
}

/** Active campaign's Refit schedule entry for `sectorIndex` (Core 6 / Classic 10), or `null` when none is authored. */
export function refitScheduleEntryFor(
  registry: ContentRegistry,
  campaignMode: 'core' | 'classic',
  sectorIndex: number,
): { readonly postBossSlots: readonly RefitSlotKind[]; readonly deferCrateToPostBoss: boolean } | null {
  const schedule = campaignMode === 'core' ? registry.draftSchedule.core : registry.draftSchedule.classic;
  for (const entry of schedule) {
    if (entry.sectorIndex === sectorIndex) return entry;
  }
  return null;
}

function announceRefitOpened(world: WorldState): void {
  pushEvent(world.events, 'retrofit_offer_opened', world.tick);
}

/** Defers a collected Zeppelin crate into the current stage's post-boss Refit Bay (max 1). */
export function deferCrateToRefit(world: WorldState): void {
  world.refitOffer.deferredCrateCount = 1;
}

/**
 * Resolves a crate pickup for the active sector: Core S1–S5 / Classic C1–C9 defer it into the
 * post-boss bay; Core S6 (and any stage with `deferCrateToPostBoss: false`) opens the Refit Bay
 * immediately. During the Victory Dance grace a crate always defers (never interrupt the dance).
 * Arcade Pure never opens a bay. Returns `true` when the world entered `'RefitOffer'`.
 */
export function resolveCratePickup(world: WorldState, registry: ContentRegistry, inVictoryGrace: boolean): boolean {
  if (world.rules.arcadePure) return false;
  const entry = refitScheduleEntryFor(registry, world.rules.campaignMode, world.timeline.sectorIndex);
  if (inVictoryGrace || entry === null || entry.deferCrateToPostBoss) {
    deferCrateToRefit(world);
    return false;
  }
  if (!openImmediateCrateOffer(world, world.timeline.sectorIndex, world.rules.threatRank, world.rules.arcadePure, registry)) {
    return false;
  }
  world.phase = 'RefitOffer';
  announceRefitOpened(world);
  return true;
}

/**
 * Opens the combined post-boss / post-stage Refit Bay for the just-cleared `sectorIndex`
 * (`postBossSlots` + `'crate_module'` when a crate was deferred, collected or auto-vacuumed).
 * Returns `true` when the world entered `'RefitOffer'` (Arcade Pure and empty schedules stay out).
 */
export function openSectorRefitOffer(world: WorldState, registry: ContentRegistry, sectorIndex: number): boolean {
  if (!openRefitOffer(world, sectorIndex, world.rules.campaignMode, world.rules.threatRank, world.rules.arcadePure, registry)) {
    return false;
  }
  world.phase = 'RefitOffer';
  announceRefitOpened(world);
  return true;
}

/**
 * Applies one replay-recorded `DraftCommand` to the active Refit Bay. Every invalid command is
 * rejected with zero mutation. Once no pilot has a slot left the bay closes and the world
 * resumes `'Playing'`.
 */
export function applyDraftCommandToWorld(world: WorldState, cmd: DraftCommand, registry: ContentRegistry): boolean {
  if (world.phase !== 'RefitOffer' || !world.refitOffer.active) return false;
  if (!applyDraftCommand(world, cmd, world.rules.threatRank, registry)) return false;
  const ev = pushEvent(world.events, 'retrofit_selected', world.tick, cmd.pilot);
  if (ev !== null) ev.kind = cmd.action;
  if (!world.refitOffer.active) world.phase = 'Playing';
  return true;
}
