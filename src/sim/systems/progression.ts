/**
 * In-run progression wiring (v0.7): the deterministic Refit Bay lifecycle around the
 * `refitOffer` engine — opening the post-boss / post-stage bay on sector advance, the
 * immediate Core S9/S10 crate offer, Zeppelin crate deferral / vacuum, and the replay-safe
 * `DraftCommand` application. Zero meta-progression.
 */
import type { BossId, ContentRegistry } from '@content/types';
import type { DraftCommand, RefitSlotKind } from '@content/v07SimTypes';
import { pushEvent } from '@sim/state/events';
import type { WorldState } from '@sim/state/world';
import { clampMedalChainToCap } from './economy';
import {
  applyDraftCommand,
  openImmediateCrateOffer,
  openRefitOffer,
} from './refitOffer';

/**
 * Core V2 (D-083): a Full Dismantle auto-grants the boss's Trophy Boon to every pilot still in the sortie — one
 * `upgradeMask` bit (9..14), no Refit action, no pause and no change to shot damage. Returns the granted bit
 * (0 when the boss grants none, e.g. a Classic boss).
 */
export function grantFullDismantleTrophies(world: WorldState, registry: ContentRegistry, bossId: BossId): number {
  let granted = 0;
  for (const def of Object.values(registry.trophyBoons)) {
    if (!def.sourceBossIds.includes(bossId)) continue;
    for (const p of world.players) {
      if (!p.active || p.status === 'SittingOut' || p.status === 'Eliminated') continue;
      p.upgradeMask |= 1 << def.bit;
    }
    granted = def.bit;
  }
  return granted;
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
 * Core S1–S8 (including S6) and Classic C1–C9 defer a crate to the post-boss bay.
 * Core S9/S10 and Classic C10 open it immediately (`deferCrateToPostBoss: false`).
 * During the Victory Dance grace a crate always defers (never interrupt the dance).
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
 * rejected with zero mutation, including one stamped for another tick. Once no pilot has a slot
 * left the bay closes, the shared medal chain settles under the new builds' cap and the world
 * resumes `'Playing'`.
 */
export function applyDraftCommandToWorld(world: WorldState, cmd: DraftCommand, registry: ContentRegistry): boolean {
  if (world.phase !== 'RefitOffer' || !world.refitOffer.active || cmd.atTick !== world.tick) return false;
  if (!applyDraftCommand(world, cmd, world.rules.threatRank, registry)) return false;
  const ev = pushEvent(world.events, 'retrofit_selected', world.tick, cmd.pilot);
  if (ev !== null) ev.kind = cmd.action;
  if (!world.refitOffer.active) {
    // Only on close: mid-bay, the partner may still pick the Gold Rush this pilot just swapped out.
    clampMedalChainToCap(world);
    world.phase = 'Playing';
  }
  return true;
}
