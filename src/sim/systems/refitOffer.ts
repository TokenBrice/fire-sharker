/**
 * Fire Sharker v0.7 — Deterministic Refit Bay engine (IMPLEMENTATION_PLAN_V0.7 §1.4–1.5, §2.2–2.4, §3.1).
 *
 * Dark-launched in Wave 1.2 Seat 1C: nothing outside the Phase 1 file lists imports this module yet.
 *
 *   - Overhaul offers are deterministic (0 RNG, 0 rerolls): the next rank (`I → II → III`) of every
 *     unexhausted family; a family holding its Rank III Capstone is omitted (2-card offer, `pick_2` rejected).
 *   - Module offers draw from an independent per-pilot PRNG sub-stream keyed by
 *     `(runSeed, pickIndex, slotIndex, pilot, moduleRerollCount)` through `@sim/math/rng`, excluding equipped
 *     and chassis-ineligible modules (Wasp hides all Warheads, Bulwark hides Heavy Plating). Cards come from
 *     distinct categories, an empty build's first offer leads with an Active, and an offer never shows 2 Actives.
 *   - A Refit Bay is a per-pilot stepper (`[overhaul] → [module] → [crate_module]`). Picking an Active while one is
 *     held replaces it in place; any other pick with all 6 bays full enters an inline SWAP. Both atomically clamp
 *     held shields/bombs without touching running cooldowns.
 *   - Every invalid `DraftCommand` is rejected with ZERO state mutation (replay-safe).
 *
 * Structural views (`RefitPilotView` / `RefitWorldView`) are subsets of the Wave 3.1A `PlayerState` /
 * `WorldState` so the cut-over satisfies them directly. Content tables arrive through the registry-shaped
 * `V07RefitTables` argument (type-only content imports), keeping `CONTENT_HASH` the only sim content surface.
 * Pure integer logic — zero floats, zero `Math.*`, zero raw `/`.
 */
import type { DoctrineKitDef, DoctrineKitId } from '@content/doctrineKits';
import type { SystemModuleCategory, SystemModuleDef, SystemModuleId } from '@content/systemModules';
import type { WeaponId } from '@content/types';
import type {
  DraftAction,
  DraftCommand,
  PilotRefitState,
  PilotStatBlock,
  PracticeBuildSnapshot,
  RefitOfferState,
  RefitSlotKind,
  V07CampaignMode,
  V07PilotStatTables,
} from '@content/v07SimTypes';
import type { WeaponPlaneDef } from '@content/weaponPlanes';
import type { WeaponUpgradeDef, WeaponUpgradeId } from '@content/weaponUpgrades';
import { clampInt, minInt } from '@sim/math/fixed';
import { LOOT_RNG_SALT, createRng, hash32, nextInt } from '@sim/math/rng';
import { MAX_SHIELD_CHARGES_V4 } from '@sim/state/pilotStats';
import type { PilotStatus } from '@sim/state/world';
import { clampPilotResourcesToStats, derivePilotStats, modulesByOrdinal, rebaseModuleResources } from '@sim/systems/pilotStatsMut';

/* ------------------------------------------------------------------ */
/* Tuning constants (parity pinned against @content/* in refitOffer.test.ts) */
/* ------------------------------------------------------------------ */

/** Module Bays per pilot (a pick with every bay full enters the inline SWAP). Mirrors `MAX_SYSTEM_MODULES`. */
export const MAX_MODULE_BAYS = 6;
/** Equipped Actives per pilot. Mirrors `MAX_ACTIVE_MODULES`. */
export const MAX_ACTIVE_MODULES = 1;
/** Module cards per offer on Threat 0–4. */
export const MODULE_OFFER_COUNT = 3;
/** Module cards per offer on Threat 5 (build scarcity). */
export const MODULE_OFFER_COUNT_THREAT_5 = 2;
export const THREAT_RANK_5 = 5;
/** Per-pilot Module reroll ceiling (`1` at launch + `+1` per Boss Full Dismantle). */
export const MAX_MODULE_REROLLS = 3;
/** Overhaul families per weapon. */
export const OVERHAUL_FAMILIES = 3;
/** Ranks per Overhaul family. */
export const OVERHAUL_RANKS = 3;

const NOT_AN_INDEX = -1;
/** Overhauls a whole campaign can pick, and Rank III Capstones that fit in them. */
const MAX_OVERHAUL_PICKS = 5;
const MAX_CAPSTONES = 1;

const PICK_INDEX: Readonly<Record<string, number>> = { pick_0: 0, pick_1: 1, pick_2: 2 };
const SWAP_INDEX: Readonly<Record<string, number>> = {
  swap_0: 0,
  swap_1: 1,
  swap_2: 2,
  swap_3: 3,
  swap_4: 4,
  swap_5: 5,
};

/* ------------------------------------------------------------------ */
/* Registry-shaped table view                                          */
/* ------------------------------------------------------------------ */

/** Structural subset of `RefitScheduleEntry` the engine reads (both Core and Classic schedules satisfy it). */
export interface V07RefitScheduleEntry {
  readonly sectorIndex: number;
  readonly postBossSlots: readonly RefitSlotKind[];
  readonly deferCrateToPostBoss: boolean;
}

/** Structural subset of `ParBuild` the engine and the tick-0 Doctrine Kit injection read. */
export interface V07ParBuild {
  readonly parOverhaulCount: number;
  readonly parModuleCount: number;
}

export interface V07DraftScheduleTables {
  readonly core: readonly V07RefitScheduleEntry[];
  readonly classic: readonly V07RefitScheduleEntry[];
  /** Core S1–S10 par builds entering each sector (index = sectorIndex). */
  readonly parBuildBySector: readonly V07ParBuild[];
}

export interface V07RefitTables extends V07PilotStatTables {
  readonly weaponUpgrades: Readonly<Record<WeaponUpgradeId, WeaponUpgradeDef>>;
  readonly draftSchedule: V07DraftScheduleTables;
  readonly doctrineKits: Readonly<Record<DoctrineKitId, DoctrineKitDef>>;
  readonly threatRanks?: readonly { readonly zeppelinCratesEnabled: boolean; readonly moduleOfferCount?: number }[];
}

/* ------------------------------------------------------------------ */
/* Structural pilot / world views (Wave 3.1A states satisfy directly)  */
/* ------------------------------------------------------------------ */

/**
 * Per-pilot fields the Refit Bay reads and writes. `PlayerState` (v6) carries every field with the same
 * mutability, so no adapter is needed at the cut-over.
 */
export interface RefitPilotView {
  readonly pilot: 0 | 1;
  readonly active: boolean;
  readonly status: PilotStatus;
  readonly weaponId: WeaponId;
  /** `u16` Overhaul bitmask (`bits 0..8`). */
  upgradeMask: number;
  /** Equipped System Modules (`length ≤ MAX_MODULE_BAYS`). */
  modules: SystemModuleId[];
  /** `u32` module mask (`1 << ordinal`). */
  moduleMask: number;
  moduleRerollsRemaining: number;
  shieldCharges: number;
  bombs: number;
  /** Stasis Field gauge (filled when the Module is installed; optional for stat-only views). */
  stasisGauge?: number;
  /** Live Phantom Echo / Hijack wingman, dropped when their Active is swapped out (optional for stat-only views). */
  echoTicks?: number;
  wingmanActive?: boolean;
  /** Resolved stat block (rewritten by `derivePilotStats` on every module change). */
  combatStats: PilotStatBlock;
}

/** World fields the Refit Bay reads and writes (`WorldState` satisfies it directly). */
export interface RefitWorldView {
  readonly runSeed: number;
  readonly rules: { readonly arcadePure: boolean };
  readonly players: readonly [RefitPilotView, RefitPilotView];
  refitOffer: RefitOfferState;
}

/* ------------------------------------------------------------------ */
/* Empty states                                                        */
/* ------------------------------------------------------------------ */

export function createEmptyPilotRefitState(): PilotRefitState {
  return {
    slotQueue: [],
    slotIndex: 0,
    overhaulOptions: [],
    moduleOptions: [],
    moduleRerollCount: 0,
    pendingSwapModuleId: null,
  };
}

export function createEmptyRefitOfferState(): RefitOfferState {
  return {
    active: false,
    deferredCrateCount: 0,
    sectorIndex: 0,
    pickIndex: 0,
    pilots: [createEmptyPilotRefitState(), createEmptyPilotRefitState()],
  };
}

/* ------------------------------------------------------------------ */
/* Eligibility                                                         */
/* ------------------------------------------------------------------ */

/** `Alive`, `PendingDeathbomb` and `DownedBeacon` pilots participate; `SittingOut` / `Eliminated` / inactive forfeit. */
export function isPilotRefitEligible(p: RefitPilotView): boolean {
  return p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb' || p.status === 'DownedBeacon');
}

/**
 * Module cards per offer at `threatRank`: the Threat table's hashed `moduleOfferCount` (rank clamped into the table),
 * or `3` on T0–T4 and `2` on T5 for tables that carry none.
 */
export function moduleOfferCountForThreat(threatRank: number, tables?: Pick<V07RefitTables, 'threatRanks'>): number {
  const ranks = tables?.threatRanks;
  const authored = ranks === undefined ? undefined : ranks[clampInt(threatRank, 0, ranks.length - 1)]?.moduleOfferCount;
  if (authored !== undefined) return authored;
  return threatRank >= THREAT_RANK_5 ? MODULE_OFFER_COUNT_THREAT_5 : MODULE_OFFER_COUNT;
}

/** Chassis eligibility: Wasp (`maxBombs === 0`) hides all Warheads; Bulwark (`maxShieldCharges === 2`) hides Heavy Plating. */
function isModuleEligible(def: SystemModuleDef, plane: WeaponPlaneDef): boolean {
  switch (def.eligibility) {
    case 'requires_bomb_bay':
      return plane.maxBombs > 0;
    case 'requires_shield_room':
      return plane.maxShieldCharges < MAX_SHIELD_CHARGES_V4;
    default:
      return true;
  }
}

/* ------------------------------------------------------------------ */
/* One-time table indexes (per immutable tables object; later lookups allocate nothing) */
/* ------------------------------------------------------------------ */

const upgradeBitIndexCache = new WeakMap<V07RefitTables['weaponUpgrades'], Readonly<Record<WeaponId, readonly WeaponUpgradeDef[]>>>();

/** Per-weapon Overhaul defs ordered by bit (`index === bit`). */
function upgradesByBit(tables: V07RefitTables): Readonly<Record<WeaponId, readonly WeaponUpgradeDef[]>> {
  let index = upgradeBitIndexCache.get(tables.weaponUpgrades);
  if (index === undefined) {
    const byWeapon: Record<WeaponId, WeaponUpgradeDef[]> = {
      wpn_seeker: [],
      wpn_beam: [],
      wpn_spread: [],
      wpn_flamer: [],
      wpn_flame: [],
      wpn_chakram: [],
    };
    for (const key in tables.weaponUpgrades) {
      const def = tables.weaponUpgrades[key as WeaponUpgradeId];
      byWeapon[def.weaponId][def.bit] = def;
    }
    index = byWeapon;
    upgradeBitIndexCache.set(tables.weaponUpgrades, index);
  }
  return index;
}

/* ------------------------------------------------------------------ */
/* Offers                                                              */
/* ------------------------------------------------------------------ */

/**
 * Deterministic Overhaul offer (0 RNG): the next unowned rank of every family that has not reached its
 * Rank III Capstone. Fresh mask → 3 cards; one exhausted family → 2 cards (exhausted family omitted).
 */
export function buildOverhaulOffer(weaponId: WeaponId, upgradeMask: number, tables: V07RefitTables): WeaponUpgradeId[] {
  const byBit = upgradesByBit(tables)[weaponId];
  const out: WeaponUpgradeId[] = [];
  for (let family = 0; family < OVERHAUL_FAMILIES; family++) {
    const base = family * OVERHAUL_RANKS;
    if ((upgradeMask & (1 << (base + OVERHAUL_RANKS - 1))) !== 0) continue;
    for (let rank = 1; rank <= OVERHAUL_RANKS; rank++) {
      const bit = base + (rank - 1);
      if ((upgradeMask & (1 << bit)) !== 0) continue;
      const def = byBit[bit];
      if (def !== undefined) out.push(def.id);
      break;
    }
  }
  return out;
}

/** Index of the pilot's equipped Active in `modules` (`-1` when none). */
export function heldActiveIndex(modules: readonly SystemModuleId[], tables: Pick<V07RefitTables, 'systemModules'>): number {
  for (let i = 0; i < modules.length; i++) {
    if (tables.systemModules[modules[i] as SystemModuleId].category === 'active') return i;
  }
  return NOT_AN_INDEX;
}

/** Swap-removes a uniform draw from `pool` (`pool.length > 0`). */
function drawFrom(pool: SystemModuleDef[], rng: ReturnType<typeof createRng>): SystemModuleDef {
  const idx = nextInt(rng, pool.length);
  const def = pool[idx] as SystemModuleDef;
  pool[idx] = pool[pool.length - 1] as SystemModuleDef;
  pool.pop();
  return def;
}

/**
 * Deterministic Module offer from the per-pilot sub-stream `(runSeed, pickIndex, slotIndex, pilot, rerollCount)`
 * over the chassis-eligible, not-yet-equipped modules (ordinal-order pool, swap-remove draws):
 *   1. an empty build (`equippedMask === 0`, the pilot's first Module offer) leads with a uniform Active;
 *   2. the remaining cards draw uniformly from categories not yet on the offer;
 *   3. when fewer categories are left than cards, the leftover pool fills the offer (still ≤ 1 Active).
 * `offerCount` cards (`3` on T0–T4, `2` on T5), fewer only when the pool is smaller.
 */
export function buildModuleOffer(
  runSeed: number,
  pickIndex: number,
  slotIndex: number,
  pilot: 0 | 1,
  rerollCount: number,
  weaponId: WeaponId,
  equippedMask: number,
  offerCount: number,
  tables: V07RefitTables,
): SystemModuleId[] {
  const plane = tables.weaponPlanes[weaponId];
  const pool: SystemModuleDef[] = [];
  for (const def of modulesByOrdinal(tables.systemModules)) {
    if (def === undefined) continue;
    if ((equippedMask & (1 << def.ordinal)) !== 0) continue;
    if (!isModuleEligible(def, plane)) continue;
    pool.push(def);
  }
  const rng = createRng(hash32(runSeed, pickIndex, slotIndex, pilot, rerollCount), LOOT_RNG_SALT);
  const picked: SystemModuleId[] = [];
  const usedCategories: SystemModuleCategory[] = [];
  const take = (def: SystemModuleDef): void => {
    picked.push(def.id);
    usedCategories.push(def.category);
  };
  if (equippedMask === 0 && offerCount > 0) {
    const actives = pool.filter((def) => def.category === 'active');
    if (actives.length > 0) {
      const def = drawFrom(actives, rng);
      pool.splice(pool.indexOf(def), 1);
      take(def);
    }
  }
  while (picked.length < offerCount) {
    const fresh = pool.filter((def) => !usedCategories.includes(def.category));
    if (fresh.length === 0) break;
    const def = drawFrom(fresh, rng);
    pool.splice(pool.indexOf(def), 1);
    take(def);
  }
  if (picked.length < offerCount) {
    const leftovers = pool.filter((def) => def.category !== 'active' || !usedCategories.includes('active'));
    while (picked.length < offerCount && leftovers.length > 0) take(drawFrom(leftovers, rng));
  }
  return picked;
}

/* ------------------------------------------------------------------ */
/* Module installation                                                 */
/* ------------------------------------------------------------------ */

/** Recompute `moduleMask` from the equipped list, re-derive stats and clamp held shields/bombs (cooldowns untouched). */
function deriveEquipped(pilot: RefitPilotView, tables: V07RefitTables): void {
  let mask = 0;
  for (const id of pilot.modules) mask |= 1 << tables.systemModules[id].ordinal;
  applyModuleMask(pilot, mask, tables);
}

function applyModuleMask(pilot: RefitPilotView, mask: number, tables: V07RefitTables): void {
  pilot.moduleMask = mask >>> 0;
  const prevFlags = pilot.combatStats.systemFlags;
  derivePilotStats(pilot.combatStats, pilot.weaponId, pilot.moduleMask, tables);
  rebaseModuleResources(pilot, prevFlags);
  clampPilotResourcesToStats(pilot);
}

/**
 * Replace the pilot's Module Bays with `modules` (first `MAX_MODULE_BAYS` distinct known ids, first Active only),
 * re-derive stats and clamp held resources. Used by tick-0 injection (Doctrine Kit / Practice snapshot).
 */
export function installPilotModules(pilot: RefitPilotView, modules: readonly SystemModuleId[], tables: V07RefitTables): void {
  // The caller may pass the pilot's own list, which the reset below would empty.
  const requested = [...modules];
  pilot.modules.length = 0;
  let mask = 0;
  let actives = 0;
  for (const id of requested) {
    if (pilot.modules.length >= MAX_MODULE_BAYS) break;
    if (!Object.hasOwn(tables.systemModules, id)) continue;
    const def = tables.systemModules[id];
    const bit = 1 << def.ordinal;
    if ((mask & bit) !== 0) continue;
    if (def.category === 'active') {
      if (actives >= MAX_ACTIVE_MODULES) continue;
      actives += 1;
    }
    mask |= bit;
    pilot.modules.push(id);
  }
  applyModuleMask(pilot, mask, tables);
}

/* ------------------------------------------------------------------ */
/* Refit Bay stepper                                                   */
/* ------------------------------------------------------------------ */

function resetPilotRefitState(st: PilotRefitState, queue: readonly RefitSlotKind[]): void {
  st.slotQueue = [...queue];
  st.slotIndex = 0;
  st.overhaulOptions = [];
  st.moduleOptions = [];
  st.moduleRerollCount = 0;
  st.pendingSwapModuleId = null;
}

/** (Re)build the options for the pilot's active slot; a benched / finished pilot (`slotIndex >= length`) gets none. */
function populateSlotOptions(world: RefitWorldView, pilot: 0 | 1, threatRank: number, tables: V07RefitTables): void {
  const offer = world.refitOffer;
  const p = world.players[pilot];
  const st = offer.pilots[pilot];
  st.overhaulOptions = [];
  st.moduleOptions = [];
  st.moduleRerollCount = 0;
  st.pendingSwapModuleId = null;
  const slot = st.slotQueue[st.slotIndex];
  if (slot === 'overhaul') {
    st.overhaulOptions = buildOverhaulOffer(p.weaponId, p.upgradeMask, tables);
  } else if (slot === 'module' || slot === 'crate_module') {
    st.moduleOptions = buildModuleOffer(
      world.runSeed,
      offer.pickIndex,
      st.slotIndex,
      pilot,
      0,
      p.weaponId,
      p.moduleMask,
      moduleOfferCountForThreat(threatRank, tables),
      tables,
    );
  }
}

function bayComplete(offer: RefitOfferState): boolean {
  return offer.pilots[0].slotIndex >= offer.pilots[0].slotQueue.length && offer.pilots[1].slotIndex >= offer.pilots[1].slotQueue.length;
}

/** Advance the pilot to its next slot (populating its options) and auto-close the bay once nobody has slots left. */
function advanceSlot(world: RefitWorldView, pilot: 0 | 1, threatRank: number, tables: V07RefitTables): void {
  const offer = world.refitOffer;
  const st = offer.pilots[pilot];
  st.slotIndex += 1;
  if (st.slotIndex >= st.slotQueue.length) {
    st.overhaulOptions = [];
    st.moduleOptions = [];
    st.pendingSwapModuleId = null;
  } else {
    populateSlotOptions(world, pilot, threatRank, tables);
  }
  if (bayComplete(offer)) offer.active = false;
}

/**
 * Open a bay with the per-pilot `queues`: eligible pilots receive the full queue with their first slot
 * populated; benched / inactive pilots auto-confirm with an empty queue. Consumes any deferred crate and
 * bumps `pickIndex` (the Module RNG sub-stream key). Returns `false` (bay closed) when nobody participates.
 */
function openBay(
  world: RefitWorldView,
  sectorIndex: number,
  queues: readonly [readonly RefitSlotKind[], readonly RefitSlotKind[]],
  threatRank: number,
  tables: V07RefitTables,
): boolean {
  const offer = world.refitOffer;
  // A bay already resolving its commands is never clobbered (the sim is paused in `RefitOffer`).
  if (offer.active) return false;
  offer.sectorIndex = sectorIndex;
  offer.pickIndex += 1;
  offer.deferredCrateCount = 0;
  let participating = false;
  for (const pilot of [0, 1] as const) {
    const st = offer.pilots[pilot];
    if (queues[pilot].length > 0 && isPilotRefitEligible(world.players[pilot])) {
      resetPilotRefitState(st, queues[pilot]);
      populateSlotOptions(world, pilot, threatRank, tables);
      participating = true;
    } else {
      resetPilotRefitState(st, []);
    }
  }
  offer.active = participating;
  return participating;
}

/** Active campaign's Refit schedule entry for `sectorIndex` (0-based within its campaign), or `null` when none is authored. */
export function refitScheduleEntryFor(
  tables: Pick<V07RefitTables, 'draftSchedule'>,
  campaignMode: V07CampaignMode,
  sectorIndex: number,
): V07RefitScheduleEntry | null {
  const schedule = campaignMode === 'core' ? tables.draftSchedule.core : tables.draftSchedule.classic;
  for (const entry of schedule) {
    if (entry.sectorIndex === sectorIndex) return entry;
  }
  return null;
}

/**
 * Open the post-boss / post-stage Refit Bay for `sectorIndex` (0-based within its campaign).
 * `slotQueue = postBossSlots + ('crate_module' when a crate was deferred into this bay)`. Returns `false`
 * without opening in Arcade Pure or when the schedule has nothing to open (Core S9/S10 or Classic C10). A stage that
 * never defers a crate drops a deferred one here, so it cannot leak into a later bay.
 */
export function openRefitOffer(
  world: RefitWorldView,
  sectorIndex: number,
  campaignMode: V07CampaignMode,
  threatRank: number,
  arcadePure: boolean,
  tables: V07RefitTables,
): boolean {
  if (arcadePure) return false;
  const entry = refitScheduleEntryFor(tables, campaignMode, sectorIndex);
  if (entry === null) return false;
  const queue: RefitSlotKind[] = [...entry.postBossSlots];
  if (!entry.deferCrateToPostBoss) {
    if (!world.refitOffer.active) world.refitOffer.deferredCrateCount = 0;
  } else if (world.refitOffer.deferredCrateCount === 1) {
    queue.push('crate_module');
  }
  if (queue.length === 0) return false;
  return openBay(world, sectorIndex, [queue, queue], threatRank, tables);
}

/**
 * Open an immediate crate-only bay (`['crate_module']`) for schedules such as Core S9/S10.
 * Core S6 defers its crate to the post-boss bay. Arcade Pure returns `false` without mutation.
 */
export function openImmediateCrateOffer(
  world: RefitWorldView,
  sectorIndex: number,
  threatRank: number,
  arcadePure: boolean,
  tables: V07RefitTables,
): boolean {
  if (arcadePure) return false;
  return openBay(world, sectorIndex, [['crate_module'], ['crate_module']], threatRank, tables);
}

function pickIndexOf(action: DraftAction): number {
  return Object.hasOwn(PICK_INDEX, action) ? (PICK_INDEX[action] as number) : NOT_AN_INDEX;
}

function swapIndexOf(action: DraftAction): number {
  return Object.hasOwn(SWAP_INDEX, action) ? (SWAP_INDEX[action] as number) : NOT_AN_INDEX;
}

/**
 * Apply a `DraftCommand` for one pilot. Every rejection returns `false` with ZERO state mutation:
 * out-of-range `pick_0..2` (2-card T5 offer, exhausted-family Overhaul offer), `reroll` on Overhaul steps /
 * without rerolls / inside a SWAP, `swap_*` outside a SWAP, and any command for an unknown, benched or finished pilot.
 * An Overhaul step with no card left (every family at its Capstone) resolves as a skip on `pick_0`, and so does an
 * empty Module offer once the pilot has no reroll left.
 * The bay auto-closes once every participating pilot has consumed its `slotQueue`.
 */
export function applyDraftCommand(world: RefitWorldView, cmd: DraftCommand, threatRank: number, tables: V07RefitTables): boolean {
  const offer = world.refitOffer;
  if (!offer.active) return false;
  const pilot = cmd.pilot;
  if (pilot !== 0 && pilot !== 1) return false;
  const p = world.players[pilot];
  const st = offer.pilots[pilot];
  if (!isPilotRefitEligible(p) || st.slotIndex >= st.slotQueue.length) return false;
  const slot = st.slotQueue[st.slotIndex];
  const swapIdx = swapIndexOf(cmd.action);

  /* ---- inline SWAP (6 bays full): only swap_N / swap_cancel / swap_skip are legal ---- */
  if (st.pendingSwapModuleId !== null) {
    if (cmd.action === 'swap_cancel') {
      st.pendingSwapModuleId = null;
      return true;
    }
    if (cmd.action === 'swap_skip') {
      st.pendingSwapModuleId = null;
      advanceSlot(world, pilot, threatRank, tables);
      return true;
    }
    if (swapIdx < 0 || swapIdx >= p.modules.length) return false;
    p.modules[swapIdx] = st.pendingSwapModuleId;
    deriveEquipped(p, tables);
    st.pendingSwapModuleId = null;
    advanceSlot(world, pilot, threatRank, tables);
    return true;
  }

  if (swapIdx >= 0 || cmd.action === 'swap_cancel' || cmd.action === 'swap_skip') return false;

  /* ---- per-pilot Module reroll (regenerates only this pilot's cards) ---- */
  if (cmd.action === 'reroll') {
    if (slot !== 'module' && slot !== 'crate_module') return false;
    if (p.moduleRerollsRemaining <= 0) return false;
    p.moduleRerollsRemaining -= 1;
    st.moduleRerollCount += 1;
    st.moduleOptions = buildModuleOffer(
      world.runSeed,
      offer.pickIndex,
      st.slotIndex,
      pilot,
      st.moduleRerollCount,
      p.weaponId,
      p.moduleMask,
      moduleOfferCountForThreat(threatRank, tables),
      tables,
    );
    return true;
  }

  const index = pickIndexOf(cmd.action);
  if (index < 0) return false;

  /* ---- Overhaul pick: deterministic next rank, 0 RNG ---- */
  if (slot === 'overhaul') {
    const upgradeId = st.overhaulOptions[index];
    if (upgradeId === undefined) {
      // Every family already holds its Capstone (only reachable from a snapshot-fed mask): the step is
      // a clean skip so a bay can never stall on a card nobody can take.
      if (index === 0 && st.overhaulOptions.length === 0) {
        advanceSlot(world, pilot, threatRank, tables);
        return true;
      }
      return false;
    }
    p.upgradeMask |= 1 << tables.weaponUpgrades[upgradeId].bit;
    advanceSlot(world, pilot, threatRank, tables);
    return true;
  }

  /* ---- Module / crate pick: replace the held Active, install, or enter the inline SWAP when all 6 bays are full ---- */
  if (slot === 'module' || slot === 'crate_module') {
    const moduleId = st.moduleOptions[index];
    if (moduleId === undefined) {
      if (index === 0 && st.moduleOptions.length === 0 && p.moduleRerollsRemaining <= 0) {
        advanceSlot(world, pilot, threatRank, tables);
        return true;
      }
      return false;
    }
    const heldActive = tables.systemModules[moduleId].category === 'active' ? heldActiveIndex(p.modules, tables) : NOT_AN_INDEX;
    if (heldActive !== NOT_AN_INDEX) {
      p.modules[heldActive] = moduleId;
      deriveEquipped(p, tables);
      advanceSlot(world, pilot, threatRank, tables);
      return true;
    }
    if (p.modules.length < MAX_MODULE_BAYS) {
      p.modules.push(moduleId);
      deriveEquipped(p, tables);
      advanceSlot(world, pilot, threatRank, tables);
      return true;
    }
    st.pendingSwapModuleId = moduleId;
    return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Full Dismantle team credit                                          */
/* ------------------------------------------------------------------ */

/** `+1` Module reroll (cap `MAX_MODULE_REROLLS`) for every eligible pilot; `0` in Arcade Pure. */
export function grantFullDismantleReroll(world: RefitWorldView): void {
  if (world.rules.arcadePure) return;
  for (const p of world.players) {
    if (!isPilotRefitEligible(p)) continue;
    p.moduleRerollsRemaining = minInt(MAX_MODULE_REROLLS, p.moduleRerollsRemaining + 1);
  }
}

/* ------------------------------------------------------------------ */
/* Tick-0 injection (Drop-In Doctrine Kits / Boss Practice snapshot)   */
/* ------------------------------------------------------------------ */

/**
 * Par Module count for a Drop-In / Practice launch entering `sectorIndex` (0-based Core).
 * Zeppelin crates remain enabled across Threat 0–5 (D-096), so every shipped rank injects the full
 * par count (capped at `MAX_MODULE_BAYS`); if a Threat table disables crates at `threatRank`, clamp
 * to completed even-sector post-boss Module offers (`sectorIndex >> 1`).
 */
export function effectiveParModuleCountForThreat(sectorIndex: number, threatRank: number, tables: V07RefitTables): number {
  const list = tables.draftSchedule.parBuildBySector;
  if (list.length === 0) return 0;
  const idx = clampInt(sectorIndex, 0, list.length - 1);
  const par = minInt(list[idx]?.parModuleCount ?? 0, MAX_MODULE_BAYS);
  const ranks = tables.threatRanks;
  if (ranks !== undefined && ranks.length > 0) {
    const rankDef = ranks[clampInt(threatRank, 0, ranks.length - 1)];
    if (rankDef !== undefined && !rankDef.zeppelinCratesEnabled) {
      return minInt(par, idx >> 1);
    }
  }
  return par;
}

/**
 * Inject a Doctrine Kit at tick 0 (0 modals): first `parOverhaulCount` bits of `overhaulBitOrder` and the
 * first `parModuleCount` chassis-legal modules of `moduleOrder` (≤ 6). Returns `false` for an unknown kit.
 */
export function applyDoctrineKitToPilot(
  pilot: RefitPilotView,
  kitId: DoctrineKitId,
  parOverhaulCount: number,
  parModuleCount: number,
  tables: V07RefitTables,
): boolean {
  if (!Object.hasOwn(tables.doctrineKits, kitId)) return false;
  const kit = tables.doctrineKits[kitId];
  const nOverhauls = clampInt(parOverhaulCount, 0, kit.overhaulBitOrder.length);
  let mask = 0;
  for (let i = 0; i < nOverhauls; i++) mask |= 1 << (kit.overhaulBitOrder[i] as number);
  pilot.upgradeMask = mask;
  const plane = tables.weaponPlanes[pilot.weaponId];
  const modules: SystemModuleId[] = [];
  for (const id of kit.moduleOrder) {
    if (modules.length >= clampInt(parModuleCount, 0, MAX_MODULE_BAYS)) break;
    if (!isModuleEligible(tables.systemModules[id], plane)) continue;
    modules.push(id);
  }
  installPilotModules(pilot, modules, tables);
  return true;
}

/**
 * Caps an untrusted snapshot mask to what a campaign can hand out: Overhaul bits only, ranks contiguous inside each
 * family (a rank without its predecessor is dropped, never filled in), at most `MAX_CAPSTONES` Rank III Capstone and
 * `MAX_OVERHAUL_PICKS` picks (lowest bits kept first).
 */
function sanitizeOverhaulMask(rawMask: number): number {
  let mask = 0;
  let picks = 0;
  let capstones = 0;
  for (let i = 0; i < OVERHAUL_FAMILIES * OVERHAUL_RANKS && picks < MAX_OVERHAUL_PICKS; i++) {
    if ((rawMask & (1 << i)) === 0) continue;
    const rank = i % OVERHAUL_RANKS;
    if (rank > 0 && (mask & (1 << (i - 1))) === 0) continue;
    if (rank === OVERHAUL_RANKS - 1) {
      if (capstones >= MAX_CAPSTONES) continue;
      capstones += 1;
    }
    mask |= 1 << i;
    picks += 1;
  }
  return mask;
}

/** Inject a Boss Practice "My Last Build" snapshot at tick 0 (0 modals), filtering for chassis eligibility. */
export function applyPracticeSnapshotToPilot(pilot: RefitPilotView, snapshot: PracticeBuildSnapshot, tables: V07RefitTables): void {
  pilot.upgradeMask = sanitizeOverhaulMask(snapshot.upgradeMask);
  const plane = tables.weaponPlanes[pilot.weaponId];
  const eligible: SystemModuleId[] = [];
  for (const id of snapshot.modules) {
    // `installPilotModules` applies the 6-bay / 1-Active caps after the eligibility filter.
    if (!Object.hasOwn(tables.systemModules, id) || !isModuleEligible(tables.systemModules[id], plane)) continue;
    if (eligible.includes(id)) continue;
    eligible.push(id);
  }
  installPilotModules(pilot, eligible, tables);
}
