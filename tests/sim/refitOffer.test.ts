/**
 * Fire Sharker v0.7 — Phase 1 Wave 1.2 Seat 1C Refit Bay engine verification (IMPLEMENTATION_PLAN_V0.7 §1.4–1.5, §2.2–2.4, §3.1).
 *
 *   - deterministic 0-RNG Overhaul offers + the exact 12 reachable 5-pick end builds per plane (60) through
 *     `applyDraftCommand`, exhausted-family 2-card offer rejecting `pick_2` without mutation,
 *   - deterministic per-pilot Module sub-stream (no duplicates, equipped / chassis-ineligible excluded, T5 2 cards),
 *   - Core Schedule B & Classic 10-stage cadence (deferred crates, Arcade Pure),
 *   - 6-bay inline SWAP (atomic shield clamps, cooldowns untouched, cancel / skip), single Active slot
 *     (in-place Active replacement), distinct-category offers and the first-offer Active lead (Refit v2 §5),
 *   - E1 per-pilot reroll isolation + Full Dismantle team credit, co-op `DownedBeacon` / `SittingOut` rules,
 *   - exhaustive R3 survival sweep over every legal (≤ 6 bays, ≤ 1 Active) module subset for all 5 planes,
 *   - Doctrine Kit & Boss Practice tick-0 injection + integer purity of the engine module (wired live in Wave 3.1A:
 *     `state/world.ts`, `systems/boss.ts` and `systems/progression.ts` all import the engine).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  CLASSIC_REFIT_SCHEDULE,
  CORE_REFIT_SCHEDULE,
  PAR_BUILD_BY_SECTOR,
  effectiveParModuleCount,
} from '@content/draftSchedule';
import { THREAT_RANKS } from '@content/threatRanks';
import { DOCTRINE_KIT_ORDER, DOCTRINE_KITS, resolveKitAtPar, type DoctrineKitId } from '@content/doctrineKits';
import {
  MAX_SYSTEM_MODULES,
  SYS_FLAG,
  SYSTEM_MODULE_ORDER,
  SYSTEM_MODULES,
  isModuleEligibleForPlane,
  moduleMaskOf,
  type SystemModuleId,
} from '@content/systemModules';
import type { WeaponId } from '@content/types';
import type { DraftAction, DraftCommand, RefitOfferState, RefitSlotKind } from '@content/v07SimTypes';
import { WEAPON_PLANE_ORDER, WEAPON_PLANES } from '@content/weaponPlanes';
import {
  MAX_CAPSTONES_PER_RUN,
  MAX_OVERHAUL_PICKS,
  WEAPON_UPGRADES,
  WEAPON_UPGRADES_BY_WEAPON,
  capstoneCount,
  hasUpgradeBit,
  isLegalUpgradeMask,
  nextRankInFamily,
  upgradeBit,
  upgradeCount,
  type WeaponUpgradeId,
} from '@content/weaponUpgrades';
import { MAX_CAPACITOR_BONUS_BPS } from '@sim/constants';
import {
  MAX_GRAZE_RADIUS_FX,
  MAX_MOVE_SPEED_FX,
  MAX_SHIELD_CHARGES_V4,
  MAX_TRACTOR_RADIUS_FX,
  MIN_CAPACITOR_BONUS_BPS,
  MIN_SHATTER_LOCKOUT_TICKS,
  createDefaultPilotStatBlock,
  effectiveBombStockCap,
} from '@sim/state/pilotStats';
import type { PilotStatus } from '@sim/state/world';
import { derivePilotStats } from '@sim/systems/pilotStatsMut';
import {
  MAX_ACTIVE_MODULES,
  MAX_MODULE_BAYS,
  MAX_MODULE_REROLLS,
  MODULE_OFFER_COUNT,
  MODULE_OFFER_COUNT_THREAT_5,
  applyDoctrineKitToPilot,
  applyDraftCommand,
  applyPracticeSnapshotToPilot,
  buildModuleOffer,
  buildOverhaulOffer,
  createEmptyPilotRefitState,
  createEmptyRefitOfferState,
  effectiveParModuleCountForThreat,
  grantFullDismantleReroll,
  installPilotModules,
  isPilotRefitEligible,
  moduleOfferCountForThreat,
  openImmediateCrateOffer,
  openRefitOffer,
  type RefitPilotView,
  type V07RefitTables,
} from '@sim/systems/refitOffer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const SYSTEM_MODULE_ORDINALS: Readonly<Record<SystemModuleId, number>> = Object.fromEntries(
  SYSTEM_MODULE_ORDER.map((id, ordinal) => [id, ordinal]),
) as Record<SystemModuleId, number>;

/**
 * `buildModuleOffer(0x5eed, 1, 1, 0, 0, <plane>, 0, 3)` — pins the per-pilot sub-stream.
 * Modules 20–23 widen each eligible pool without moving ordinals 0..18.
 */
const GOLDEN_OFFERS: Readonly<Record<WeaponId, readonly SystemModuleId[]>> = {
  wpn_seeker: ['sys_active_hijack', 'sys_hull_ram_prow', 'sys_focus_knife_edge'],
  wpn_beam: ['sys_active_hijack', 'sys_hull_ram_prow', 'sys_tac_sabot_core'],
  wpn_spread: ['sys_active_hijack', 'sys_hull_ram_prow', 'sys_tac_sabot_core'],
  wpn_flamer: ['sys_active_hijack', 'sys_hull_ram_prow', 'sys_tac_sabot_core'],
  wpn_flame: ['sys_active_hijack', 'sys_warhead_demolition', 'sys_tac_sabot_core'],
  wpn_chakram: ['sys_active_hijack', 'sys_hull_ram_prow', 'sys_tac_sabot_core'],
};

/* ------------------------------------------------------------------ */
/* Registry-shaped tables (type-only content surface for the engine)   */
/* ------------------------------------------------------------------ */

const TABLES: V07RefitTables = {
  weaponPlanes: WEAPON_PLANES,
  weaponUpgrades: WEAPON_UPGRADES,
  systemModules: SYSTEM_MODULES,
  draftSchedule: { core: CORE_REFIT_SCHEDULE, classic: CLASSIC_REFIT_SCHEDULE, parBuildBySector: PAR_BUILD_BY_SECTOR },
  doctrineKits: DOCTRINE_KITS,
  threatRanks: THREAT_RANKS,
};

/* ------------------------------------------------------------------ */
/* Test world                                                          */
/* ------------------------------------------------------------------ */

interface TestPilot extends RefitPilotView {
  /** Extra cooldown fields: the engine must never touch them during a SWAP. */
  chargeMintCooldownTicks: number;
  capacitorLockoutTicks: number;
}

interface TestWorld {
  readonly runSeed: number;
  readonly rules: { readonly arcadePure: boolean };
  readonly players: [TestPilot, TestPilot];
  refitOffer: RefitOfferState;
}

interface PilotInit {
  readonly active?: boolean;
  readonly status?: PilotStatus;
  readonly upgradeMask?: number;
  readonly modules?: readonly SystemModuleId[];
  readonly moduleRerollsRemaining?: number;
}

function makePilot(pilot: 0 | 1, weaponId: WeaponId, init: PilotInit = {}): TestPilot {
  const plane = WEAPON_PLANES[weaponId];
  const modules = [...(init.modules ?? [])];
  const mask = moduleMaskOf(modules);
  const p: TestPilot = {
    pilot,
    active: init.active ?? true,
    status: init.status ?? 'Alive',
    weaponId,
    upgradeMask: init.upgradeMask ?? 0,
    modules,
    moduleMask: mask,
    moduleRerollsRemaining: init.moduleRerollsRemaining ?? 1,
    shieldCharges: plane.startShieldCharges,
    bombs: plane.startBombs,
    combatStats: createDefaultPilotStatBlock(weaponId, TABLES),
    chargeMintCooldownTicks: 0,
    capacitorLockoutTicks: 0,
  };
  derivePilotStats(p.combatStats, weaponId, mask, TABLES);
  p.shieldCharges = Math.min(p.shieldCharges, p.combatStats.maxShieldCharges);
  p.bombs = Math.min(p.bombs, p.combatStats.maxBombs);
  return p;
}

function makeWorld(p1: TestPilot, p2: TestPilot | null, init: { runSeed?: number; arcadePure?: boolean } = {}): TestWorld {
  return {
    runSeed: init.runSeed ?? 1234,
    rules: { arcadePure: init.arcadePure ?? false },
    players: [p1, p2 ?? makePilot(1, 'wpn_beam', { active: false, status: 'SittingOut' })],
    refitOffer: createEmptyRefitOfferState(),
  };
}

function cmd(pilot: 0 | 1, action: DraftAction): DraftCommand {
  return { atTick: 0, pilot, action };
}

function pickAction(index: number): DraftAction {
  return (['pick_0', 'pick_1', 'pick_2'] as const)[index] as DraftAction;
}

/** Applies `action` expecting rejection and a byte-identical world afterwards. */
function expectRejected(world: TestWorld, command: DraftCommand, threatRank = 0): void {
  const before = structuredClone(world);
  expect(applyDraftCommand(world, command, threatRank, TABLES)).toBe(false);
  expect(world).toEqual(before);
}

function eligibleModules(weaponId: WeaponId): SystemModuleId[] {
  return SYSTEM_MODULE_ORDER.filter((id) => isModuleEligibleForPlane(id, weaponId));
}

function isActive(id: SystemModuleId): boolean {
  return SYSTEM_MODULES[id].category === 'active';
}

/** A legal full build: Afterburner plus the first 5 eligible non-Active modules not in `exclude`. */
function fullBay(weaponId: WeaponId, exclude: readonly SystemModuleId[] = []): SystemModuleId[] {
  const passives = eligibleModules(weaponId).filter((id) => !isActive(id) && !exclude.includes(id));
  return ['sys_active_afterburner', ...passives.slice(0, MAX_MODULE_BAYS - 1)];
}

/** Index of the first non-Active card on the offer (every 3-card offer has ≥ 2). */
function firstPassiveIndex(options: readonly SystemModuleId[]): number {
  const idx = options.findIndex((id) => !isActive(id));
  expect(idx).toBeGreaterThanOrEqual(0);
  return idx;
}

/** Resolves the pilot's current slot: pick_0 on Overhaul steps, the first non-Active card on Module steps. */
function resolveSlot(world: TestWorld, pilot: 0 | 1): void {
  const st = world.refitOffer.pilots[pilot];
  const index = st.slotQueue[st.slotIndex] === 'overhaul' ? 0 : firstPassiveIndex(st.moduleOptions);
  expect(applyDraftCommand(world, cmd(pilot, pickAction(index)), 0, TABLES)).toBe(true);
}

/** Puts `pilot` on a bay whose first slot is `queue[0]`, populated exactly like the engine does on open. */
function openSyntheticSlot(world: TestWorld, pilot: 0 | 1, queue: readonly RefitSlotKind[]): void {
  const p = world.players[pilot];
  const st = world.refitOffer.pilots[pilot];
  st.slotQueue = [...queue];
  st.slotIndex = 0;
  st.overhaulOptions = [];
  st.moduleOptions = [];
  st.moduleRerollCount = 0;
  st.pendingSwapModuleId = null;
  world.refitOffer.pickIndex += 1;
  world.refitOffer.active = true;
  const slot = queue[0];
  if (slot === 'overhaul') st.overhaulOptions = buildOverhaulOffer(p.weaponId, p.upgradeMask, TABLES);
  else if (slot !== undefined) st.moduleOptions = buildModuleOffer(world.runSeed, world.refitOffer.pickIndex, 0, pilot, 0, p.weaponId, p.moduleMask, MODULE_OFFER_COUNT, TABLES);
}

/** First violated survival cap for `pilot`, or null (plain comparisons so the exhaustive sweep stays fast). */
function capViolation(pilot: TestPilot, weaponId: WeaponId): string | null {
  const s = pilot.combatStats;
  const plane = WEAPON_PLANES[weaponId];
  if (s.hitboxRadiusFx !== plane.hitboxRadiusFx) return 'hitbox';
  if (s.maxShieldCharges > MAX_SHIELD_CHARGES_V4) return 'maxShieldCharges > 2';
  if (s.moveSpeedFx > MAX_MOVE_SPEED_FX || (s.moveSpeedFx & 1) !== 0) return 'moveSpeedFx cap / even';
  if (s.focusSpeedFx !== s.moveSpeedFx >> 1) return 'focus != exact 50%';
  if (s.grazeRadiusFx > MAX_GRAZE_RADIUS_FX) return 'grazeRadiusFx cap';
  if (s.shatterLockoutTicks < MIN_SHATTER_LOCKOUT_TICKS) return 'shatterLockout floor';
  if (s.capacitorRateBonusBps < MIN_CAPACITOR_BONUS_BPS || s.capacitorRateBonusBps > MAX_CAPACITOR_BONUS_BPS) return 'capacitor bonus band';
  if (s.tractorRadiusFx > MAX_TRACTOR_RADIUS_FX) return 'tractor cap';
  if (plane.maxBombs === 0 && (s.maxBombs !== 0 || pilot.bombs !== 0)) return 'Wasp bomb lock';
  if (s.maxBombs > (weaponId === 'wpn_flamer' ? 4 : 3)) return 'maxBombs ceiling';
  // Split Charges stores half-charges: its stock ceiling is twice the chassis bay.
  if (pilot.bombs > effectiveBombStockCap(pilot) || pilot.shieldCharges > s.maxShieldCharges) return 'held resources exceed max';
  if (pilot.moduleMask !== moduleMaskOf(pilot.modules)) return 'moduleMask mismatch';
  if (pilot.modules.length > MAX_MODULE_BAYS) return 'bay count';
  if (pilot.modules.filter(isActive).length > MAX_ACTIVE_MODULES) return 'active count';
  return null;
}

/** End masks reachable by 5 real `pick_N` Overhaul commands through the engine (single-slot bays). */
function engineReachableBuilds(weaponId: WeaponId): Set<number> {
  const builds = new Set<number>();
  const walk = (mask: number, depth: number): void => {
    const probe = makeWorld(makePilot(0, weaponId, { upgradeMask: mask }), null, { runSeed: 7 });
    openSyntheticSlot(probe, 0, ['overhaul']);
    const options = probe.refitOffer.pilots[0].overhaulOptions;
    for (let i = 0; i < options.length; i++) {
      const world = makeWorld(makePilot(0, weaponId, { upgradeMask: mask }), null, { runSeed: 7 });
      openSyntheticSlot(world, 0, ['overhaul']);
      expect(applyDraftCommand(world, cmd(0, pickAction(i)), 0, TABLES)).toBe(true);
      const nextMask = world.players[0].upgradeMask;
      if (depth + 1 === MAX_OVERHAUL_PICKS) builds.add(nextMask);
      else walk(nextMask, depth + 1);
    }
  };
  walk(0, 0);
  return builds;
}

/** Independent oracle: 5 mask steps through the content `nextRankInFamily` walker. */
function maskReachableBuilds(weaponId: WeaponId): Set<number> {
  const builds = new Set<number>();
  const walk = (mask: number, depth: number): void => {
    if (depth === MAX_OVERHAUL_PICKS) {
      builds.add(mask);
      return;
    }
    for (let family = 0; family < 3; family++) {
      const rank = nextRankInFamily(weaponId, family, mask);
      if (rank === null) continue;
      walk(mask | (1 << upgradeBit(family, rank)), depth + 1);
    }
  };
  walk(0, 0);
  return builds;
}

/* ------------------------------------------------------------------ */
/* Deterministic Overhaul offers (0 RNG)                               */
/* ------------------------------------------------------------------ */

describe('Refit Bay — deterministic Overhaul offers (0 RNG)', () => {
  it.each(WEAPON_PLANE_ORDER)('%s: fresh mask offers rank I of all 3 families in bit order 0, 3, 6', (weaponId) => {
    const byBit = WEAPON_UPGRADES_BY_WEAPON[weaponId];
    const offer = buildOverhaulOffer(weaponId, 0, TABLES);
    expect(offer).toEqual([byBit[0], byBit[3], byBit[6]]);
    expect(offer.map((id) => WEAPON_UPGRADES[id].rank)).toEqual([1, 1, 1]);
    expect(offer.map((id) => WEAPON_UPGRADES[id].familyIndex)).toEqual([0, 1, 2]);
  });

  it('walks ranks I → II → III deterministically, then omits the exhausted family (2-card offer, pick_2 rejected)', () => {
    const p1 = makePilot(0, 'wpn_beam');
    const world = makeWorld(p1, null, { runSeed: 99 });
    const seen: string[] = [];
    for (let pick = 0; pick < 3; pick++) {
      openSyntheticSlot(world, 0, ['overhaul']);
      const st = world.refitOffer.pilots[0];
      expect(st.overhaulOptions).toHaveLength(3);
      const chosen = st.overhaulOptions[0] as WeaponUpgradeId;
      expect(WEAPON_UPGRADES[chosen].familyIndex).toBe(0);
      expect(WEAPON_UPGRADES[chosen].rank).toBe(pick + 1);
      seen.push(chosen);
      expect(applyDraftCommand(world, cmd(0, 'pick_0'), 0, TABLES)).toBe(true);
      expect(hasUpgradeBit(p1.upgradeMask, WEAPON_UPGRADES[chosen].bit)).toBe(true);
      expect(upgradeCount(p1.upgradeMask)).toBe(pick + 1);
      // pick_N sets exactly the bit of overhaulOptions[N] and advances the stepper
      expect(st.slotIndex).toBe(1);
      expect(world.refitOffer.active).toBe(false);
      expectRejected(world, cmd(0, 'pick_0'));
    }
    expect(seen).toEqual(['wu_beam_rail_1', 'wu_beam_rail_2', 'wu_beam_rail_3']);
    expect(p1.upgradeMask).toBe(0b111);
    openSyntheticSlot(world, 0, ['overhaul']);
    const st = world.refitOffer.pilots[0];
    expect(st.overhaulOptions).toEqual(['wu_beam_refr_1', 'wu_beam_arc_1']);
    expectRejected(world, cmd(0, 'pick_2'));
    expectRejected(world, cmd(0, 'reroll'));
    expect(applyDraftCommand(world, cmd(0, 'pick_1'), 0, TABLES)).toBe(true);
    expect(hasUpgradeBit(p1.upgradeMask, 6)).toBe(true);
    expect(capstoneCount(p1.upgradeMask)).toBe(1);
  });

  it('is independent of the run seed and the pick counter (0 RNG) while Module cards are seed-keyed', () => {
    const a = makeWorld(makePilot(0, 'wpn_flamer'), null, { runSeed: 1 });
    const b = makeWorld(makePilot(0, 'wpn_flamer'), null, { runSeed: 2 });
    b.refitOffer.pickIndex = 9;
    a.refitOffer.deferredCrateCount = 1;
    b.refitOffer.deferredCrateCount = 1;
    expect(openRefitOffer(a, 2, 'core', 0, false, TABLES)).toBe(true);
    expect(openRefitOffer(b, 2, 'core', 0, false, TABLES)).toBe(true);
    expect(a.refitOffer.pilots[0].overhaulOptions).toEqual(b.refitOffer.pilots[0].overhaulOptions);
    // Advance both pilots to the Module slot: identical Overhaul, seed-keyed Module cards.
    expect(applyDraftCommand(a, cmd(0, 'pick_1'), 0, TABLES)).toBe(true);
    expect(applyDraftCommand(b, cmd(0, 'pick_1'), 0, TABLES)).toBe(true);
    expect(a.players[0].upgradeMask).toBe(b.players[0].upgradeMask);
    expect(a.refitOffer.pilots[0].moduleOptions).not.toEqual(b.refitOffer.pilots[0].moduleOptions);
    expect(a.refitOffer.pilots[0].moduleOptions).toEqual(buildModuleOffer(1, 1, 1, 0, 0, 'wpn_flamer', 0, MODULE_OFFER_COUNT, TABLES));
    expect(b.refitOffer.pilots[0].moduleOptions).toEqual(buildModuleOffer(2, 10, 1, 0, 0, 'wpn_flamer', 0, MODULE_OFFER_COUNT, TABLES));
  });

  it('reaches exactly 12 distinct legal 5-pick end builds per plane (72 total) through applyDraftCommand', () => {
    let total = 0;
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const engine = engineReachableBuilds(weaponId);
      const oracle = maskReachableBuilds(weaponId);
      expect(engine.size, weaponId).toBe(12);
      expect([...engine].sort((x, y) => x - y)).toEqual([...oracle].sort((x, y) => x - y));
      for (const mask of engine) {
        expect(isLegalUpgradeMask(mask)).toBe(true);
        expect(upgradeCount(mask)).toBe(5);
        expect(capstoneCount(mask)).toBeLessThanOrEqual(MAX_CAPSTONES_PER_RUN);
      }
      total += engine.size;
    }
    expect(total).toBe(72);
  });
});

/* ------------------------------------------------------------------ */
/* Deterministic Module offers                                         */
/* ------------------------------------------------------------------ */

describe('Refit Bay — deterministic Module offers', () => {
  it.each(WEAPON_PLANE_ORDER)('%s: excludes equipped + chassis-ineligible modules, zero duplicates, exact count', (weaponId) => {
    const eligible = eligibleModules(weaponId);
    for (let runSeed = 1; runSeed <= 40; runSeed++) {
      for (let slot = 0; slot < 3; slot++) {
        for (let reroll = 0; reroll < 3; reroll++) {
          const from = (runSeed + slot) % 5;
          const equipped = eligible.slice(from, from + 6);
          const offer = buildModuleOffer(runSeed, runSeed % 7, slot, 0, reroll, weaponId, moduleMaskOf(equipped), MODULE_OFFER_COUNT, TABLES);
          expect(offer).toHaveLength(3);
          expect(new Set(offer).size).toBe(3);
          expect(offer.every((id) => eligible.includes(id))).toBe(true);
          expect(offer.some((id) => equipped.includes(id))).toBe(false);
        }
      }
    }
  });

  it('Wasp never offers the 4 sys_warhead_* modules; Bulwark never offers sys_hull_heavy_plating', () => {
    for (let seed = 0; seed < 300; seed++) {
      const wasp = buildModuleOffer(seed, seed, 1, (seed & 1) as 0 | 1, seed % 3, 'wpn_seeker', 0, MODULE_OFFER_COUNT, TABLES);
      expect(wasp.some((id) => id.startsWith('sys_warhead_'))).toBe(false);
      const bulwark = buildModuleOffer(seed, seed, 1, (seed & 1) as 0 | 1, seed % 3, 'wpn_flame', 0, MODULE_OFFER_COUNT, TABLES);
      expect(bulwark.includes('sys_hull_heavy_plating')).toBe(false);
    }
    expect(eligibleModules('wpn_seeker').filter((id) => id.startsWith('sys_warhead_'))).toEqual([]);
    expect(eligibleModules('wpn_seeker')).toHaveLength(19);
    const allButPump = moduleMaskOf(SYSTEM_MODULE_ORDER.filter((id) => id !== 'sys_warhead_reserve_pump'));
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const offer = buildModuleOffer(5, 1, 1, 0, 0, weaponId, allButPump, MODULE_OFFER_COUNT, TABLES);
      expect(offer).toEqual(weaponId === 'wpn_seeker' ? [] : ['sys_warhead_reserve_pump']);
    }
    expect(eligibleModules('wpn_flame')).not.toContain('sys_hull_heavy_plating');
    expect(eligibleModules('wpn_flame')).toHaveLength(22);
    expect(eligibleModules('wpn_beam')).toHaveLength(23);
    // Vector Thrusters needs no bomb bay or shield room: every chassis sees it.
    for (const weaponId of WEAPON_PLANE_ORDER) expect(eligibleModules(weaponId)).toContain('sys_hull_vector_thrusters');
  });

  it('keys an independent sub-stream per (runSeed, pickIndex, slotIndex, pilot, rerollCount)', () => {
    const base = buildModuleOffer(100, 1, 1, 0, 0, 'wpn_beam', 0, MODULE_OFFER_COUNT, TABLES);
    expect(buildModuleOffer(100, 1, 1, 0, 0, 'wpn_beam', 0, MODULE_OFFER_COUNT, TABLES)).toEqual(base);
    const differs = (offers: SystemModuleId[][]): boolean => offers.some((o) => o.join() !== base.join());
    const seeds: SystemModuleId[][] = [];
    const picks: SystemModuleId[][] = [];
    const slots: SystemModuleId[][] = [];
    const rerolls: SystemModuleId[][] = [];
    for (let v = 0; v < 10; v++) {
      seeds.push(buildModuleOffer(101 + v, 1, 1, 0, 0, 'wpn_beam', 0, MODULE_OFFER_COUNT, TABLES));
      picks.push(buildModuleOffer(100, 2 + v, 1, 0, 0, 'wpn_beam', 0, MODULE_OFFER_COUNT, TABLES));
      slots.push(buildModuleOffer(100, 1, v === 0 ? 0 : v + 1, 0, 0, 'wpn_beam', 0, MODULE_OFFER_COUNT, TABLES));
      rerolls.push(buildModuleOffer(100, 1, 1, 0, 1 + v, 'wpn_beam', 0, MODULE_OFFER_COUNT, TABLES));
    }
    expect(differs(seeds)).toBe(true);
    expect(differs(picks)).toBe(true);
    expect(differs(slots)).toBe(true);
    expect(differs(rerolls)).toBe(true);
    expect(differs([buildModuleOffer(100, 1, 1, 1, 0, 'wpn_beam', 0, MODULE_OFFER_COUNT, TABLES)])).toBe(true);
    // Planes with identical eligible pools share the stream position (a pilot index is unique per run);
    // Bulwark's smaller pool (no Heavy Plating) yields different cards for the same key.
    expect(buildModuleOffer(100, 1, 1, 0, 0, 'wpn_flamer', 0, MODULE_OFFER_COUNT, TABLES)).toEqual(base);
    expect(buildModuleOffer(100, 1, 1, 0, 0, 'wpn_flame', 0, MODULE_OFFER_COUNT, TABLES)).not.toEqual(base);
  });

  it('caps the offer at the remaining pool size and at offerCount', () => {
    // Pure function: a mask may name more modules than 6 bays can hold.
    const beam = eligibleModules('wpn_beam');
    const lastTwo = beam.slice(-2);
    const fromTwo = buildModuleOffer(5, 1, 1, 0, 0, 'wpn_beam', moduleMaskOf(beam.slice(0, -2)), MODULE_OFFER_COUNT, TABLES);
    expect(fromTwo).toHaveLength(2);
    expect([...fromTwo].sort()).toEqual([...lastTwo].sort());
    expect(buildModuleOffer(5, 1, 1, 0, 0, 'wpn_beam', moduleMaskOf(beam), MODULE_OFFER_COUNT, TABLES)).toEqual([]);
    expect(buildModuleOffer(5, 1, 1, 0, 0, 'wpn_beam', 0, 0, TABLES)).toEqual([]);
  });

  it.each(WEAPON_PLANE_ORDER)('%s: pins golden offers per plane (sub-stream regression)', (weaponId) => {
    expect(buildModuleOffer(0x5eed, 1, 1, 0, 0, weaponId, 0, MODULE_OFFER_COUNT, TABLES)).toEqual(GOLDEN_OFFERS[weaponId]);
  });

  it('Threat 5 offers 2 cards inside the bay and rejects pick_2 without mutation', () => {
    expect(MODULE_OFFER_COUNT).toBe(3);
    expect(MODULE_OFFER_COUNT_THREAT_5).toBe(2);
    for (let threat = 0; threat <= 6; threat++) {
      expect(moduleOfferCountForThreat(threat)).toBe(threat >= 5 ? 2 : 3);
    }
    const world = makeWorld(makePilot(0, 'wpn_beam'), null, { runSeed: 21 });
    expect(openImmediateCrateOffer(world, 5, 5, false, TABLES)).toBe(true);
    const st = world.refitOffer.pilots[0];
    expect(st.moduleOptions).toHaveLength(2);
    expect(st.moduleOptions).toEqual(buildModuleOffer(21, 1, 0, 0, 0, 'wpn_beam', 0, MODULE_OFFER_COUNT_THREAT_5, TABLES));
    expectRejected(world, cmd(0, 'pick_2'), 5);
    expect(applyDraftCommand(world, cmd(0, 'reroll'), 5, TABLES)).toBe(true);
    expect(st.moduleOptions).toHaveLength(2);
    expect(st.moduleOptions).toEqual(buildModuleOffer(21, 1, 0, 0, 1, 'wpn_beam', 0, MODULE_OFFER_COUNT_THREAT_5, TABLES));
    const offered = st.moduleOptions[1] as SystemModuleId;
    expect(applyDraftCommand(world, cmd(0, 'pick_1'), 5, TABLES)).toBe(true);
    expect(world.players[0].modules).toEqual([offered]);
    expect(world.players[0].moduleMask).toBe(moduleMaskOf([offered]));
    expect(world.refitOffer.active).toBe(false);
    expectRejected(world, cmd(0, 'pick_0'), 5);
  });

  it('pick_N installs exactly moduleOptions[N], sets its mask bit and re-derives stats', () => {
    const world = makeWorld(makePilot(0, 'wpn_flamer'), null, { runSeed: 31 });
    expect(openImmediateCrateOffer(world, 5, 0, false, TABLES)).toBe(true);
    const st = world.refitOffer.pilots[0];
    const p1 = world.players[0];
    for (const index of [2, 0, 1]) {
      if (!world.refitOffer.active) expect(openImmediateCrateOffer(world, 5, 0, false, TABLES)).toBe(true);
      const offered = st.moduleOptions[index] as SystemModuleId;
      expect(offered).toBeDefined();
      expect(applyDraftCommand(world, cmd(0, pickAction(index)), 0, TABLES)).toBe(true);
      expect(p1.modules[p1.modules.length - 1]).toBe(offered);
      expect(p1.moduleMask & (1 << SYSTEM_MODULE_ORDINALS[offered])).not.toBe(0);
      expect(p1.combatStats).toEqual(derivePilotStats(createDefaultPilotStatBlock('wpn_flamer', TABLES), 'wpn_flamer', p1.moduleMask, TABLES));
      expect(capViolation(p1, 'wpn_flamer')).toBeNull();
      expect(world.refitOffer.active).toBe(false);
    }
    expect(p1.modules).toHaveLength(3);
  });

  it.each(WEAPON_PLANE_ORDER)('%s: offers Sabot Core and installs mask bit 18 beside Vector Thrusters', (weaponId) => {
    const pilot = makePilot(0, weaponId);
    const held = eligibleModules(weaponId).filter((id) => id !== 'sys_tac_sabot_core');
    expect(buildModuleOffer(5, 1, 1, 0, 0, weaponId, moduleMaskOf(held), MODULE_OFFER_COUNT, TABLES)).toEqual(['sys_tac_sabot_core']);
    installPilotModules(pilot, ['sys_hull_vector_thrusters', 'sys_tac_sabot_core'], TABLES);
    expect(pilot.moduleMask).toBe((1 << 17) | (1 << 18));
    expect(pilot.combatStats.systemFlags).toBe(SYS_FLAG.SABOT_CORE);
  });

  it('Vector Thrusters (ordinal 17) is offered on every chassis and installs as mask bit 17 with Focus at exactly 50%', () => {
    expect(SYSTEM_MODULE_ORDINALS.sys_hull_vector_thrusters).toBe(17);
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const p1 = makePilot(0, weaponId);
      installPilotModules(p1, ['sys_hull_vector_thrusters'], TABLES);
      expect(p1.moduleMask).toBe(1 << 17);
      const base = WEAPON_PLANES[weaponId].moveSpeedFx;
      const boosted = (base + Math.trunc(base / 10)) & ~1;
      expect([p1.combatStats.moveSpeedFx, p1.combatStats.focusSpeedFx], weaponId).toEqual([boosted, boosted >> 1]);
      expect(boosted, weaponId).toBeLessThanOrEqual(MAX_MOVE_SPEED_FX);
      expect(p1.combatStats.maxShieldCharges).toBe(WEAPON_PLANES[weaponId].maxShieldCharges);
      expect(p1.combatStats.systemFlags).toBe(0);
      expect(capViolation(p1, weaponId)).toBeNull();
      expect(eligibleModules(weaponId)).toContain('sys_hull_vector_thrusters');
      let offered = false;
      for (let seed = 0; seed < 400 && !offered; seed++) {
        offered = buildModuleOffer(seed, 1, 0, 0, 0, weaponId, 0, MODULE_OFFER_COUNT, TABLES).includes('sys_hull_vector_thrusters');
      }
      expect(offered, `${weaponId} offers Vector Thrusters`).toBe(true);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Core 10-sector cadence                                              */
/* ------------------------------------------------------------------ */

describe('Refit Bay — Core 10-sector cadence', () => {
  it('S1–S8 open once per sector, appending a deferred crate to the scheduled slots', () => {
    expect(CORE_REFIT_SCHEDULE).toHaveLength(10);
    for (let sector = 0; sector < 8; sector++) {
      const world = makeWorld(makePilot(0, 'wpn_beam'), null, { runSeed: 5 });
      world.refitOffer.pickIndex = 3;
      const slots = CORE_REFIT_SCHEDULE[sector]!.postBossSlots;
      const isOverhaul = slots[0] === 'overhaul';
      expect(openRefitOffer(world, sector, 'core', 0, false, TABLES)).toBe(true);
      const st = world.refitOffer.pilots[0];
      expect(world.refitOffer.active).toBe(true);
      expect(world.refitOffer.sectorIndex).toBe(sector);
      expect(world.refitOffer.pickIndex).toBe(4);
      expect(st.slotQueue).toEqual(slots);
      expect(st.slotIndex).toBe(0);
      expect(st.overhaulOptions).toEqual(isOverhaul ? buildOverhaulOffer('wpn_beam', 0, TABLES) : []);
      expect(st.moduleOptions.length).toBe(isOverhaul ? 0 : 3);
      expect(st.pendingSwapModuleId).toBeNull();
      expect(world.refitOffer.pilots[1].slotQueue).toEqual([]);
      for (const slot of slots) {
        expect(st.slotQueue[st.slotIndex]).toBe(slot);
        expect(applyDraftCommand(world, cmd(0, 'pick_0'), 0, TABLES)).toBe(true);
      }
      expect(world.refitOffer.active).toBe(false);
      world.refitOffer.deferredCrateCount = 1;
      expect(openRefitOffer(world, sector, 'core', 0, false, TABLES)).toBe(true);
      expect(st.slotQueue).toEqual([...slots, 'crate_module']);
      expect(world.refitOffer.deferredCrateCount).toBe(0);
      expect(world.refitOffer.pickIndex).toBe(5);
    }
  });

  it('S5 rolls each pilot’s second Overhaul from their first pick and waits for both pilots', () => {
    const p1 = makePilot(0, 'wpn_beam', { upgradeMask: 0b000_011_000 });
    const p2 = makePilot(1, 'wpn_spread', { upgradeMask: 0b000_000_011 });
    const world = makeWorld(p1, p2);
    expect(openRefitOffer(world, 4, 'core', 0, false, TABLES)).toBe(true);
    const [a, b] = world.refitOffer.pilots;
    expect(a.slotQueue).toEqual(['overhaul', 'overhaul']);
    expect(b.slotQueue).toEqual(a.slotQueue);
    expect(a.overhaulOptions[0]).toBe('wu_beam_rail_1');
    expect(applyDraftCommand(world, cmd(0, 'pick_0'), 0, TABLES)).toBe(true);
    expect([p1.upgradeMask, a.slotIndex, a.overhaulOptions[0]]).toEqual([0b000_011_001, 1, 'wu_beam_rail_2']);
    expect([b.slotIndex, b.overhaulOptions[1]]).toEqual([0, 'wu_spread_slipstream_1']);
    expect(applyDraftCommand(world, cmd(0, 'pick_0'), 0, TABLES)).toBe(true);
    expect(p1.upgradeMask).toBe(0b000_011_011);
    expect(world.refitOffer.active).toBe(true);
    expectRejected(world, cmd(0, 'pick_0'));
    expect(applyDraftCommand(world, cmd(1, 'pick_1'), 0, TABLES)).toBe(true);
    expect([p2.upgradeMask, b.slotIndex, b.overhaulOptions[1]]).toEqual([0b000_001_011, 1, 'wu_spread_slipstream_2']);
    expect(applyDraftCommand(world, cmd(1, 'pick_1'), 0, TABLES)).toBe(true);
    expect(p2.upgradeMask).toBe(0b000_011_011);
    expect(world.refitOffer.active).toBe(false);
    expect(world.refitOffer.pickIndex).toBe(1);
  });

  it('S9 and S10 open nothing post-boss, leaving the offer untouched', () => {
    const world = makeWorld(makePilot(0, 'wpn_beam'), makePilot(1, 'wpn_flame'));
    for (const sector of [8, 9, 10]) {
      expect(openRefitOffer(world, sector, 'core', 0, false, TABLES)).toBe(false);
      expect(world.refitOffer).toEqual(createEmptyRefitOfferState());
    }
  });

  it('an immediate crate opens on pickup', () => {
    const world = makeWorld(makePilot(0, 'wpn_beam'), makePilot(1, 'wpn_flame'), { runSeed: 9 });
    expect(openImmediateCrateOffer(world, 9, 0, false, TABLES)).toBe(true);
    expect(world.refitOffer.active).toBe(true);
    expect(world.refitOffer.sectorIndex).toBe(9);
    expect(world.refitOffer.pickIndex).toBe(1);
    expect(world.refitOffer.deferredCrateCount).toBe(0);
    for (const pilot of [0, 1] as const) {
      const st = world.refitOffer.pilots[pilot];
      expect(st.slotQueue).toEqual(['crate_module']);
      expect(st.overhaulOptions).toEqual([]);
      expect(st.moduleOptions).toHaveLength(3);
      // Each pilot draws from its own sub-stream on the same bay.
      expect(st.moduleOptions).toEqual(buildModuleOffer(9, 1, 0, pilot, 0, world.players[pilot].weaponId, 0, MODULE_OFFER_COUNT, TABLES));
    }
    expect(world.refitOffer.pilots[0].moduleOptions).not.toEqual(world.refitOffer.pilots[1].moduleOptions);
    const p1Offer = world.refitOffer.pilots[0].moduleOptions[0];
    const p2Offer = world.refitOffer.pilots[1].moduleOptions[2];
    expect(applyDraftCommand(world, cmd(0, 'pick_0'), 0, TABLES)).toBe(true);
    expect(world.players[0].modules).toEqual([p1Offer]);
    expect(world.refitOffer.active).toBe(true);
    expect(applyDraftCommand(world, cmd(1, 'pick_2'), 0, TABLES)).toBe(true);
    expect(world.players[1].modules).toEqual([p2Offer]);
    expect(world.refitOffer.active).toBe(false);
    for (const pilot of [0, 1] as const) {
      expect(world.refitOffer.pilots[pilot].slotIndex).toBe(1);
      expect(world.refitOffer.pilots[pilot].moduleOptions).toEqual([]);
    }
  });

  it('Arcade Pure never opens a bay and mutates nothing (deferred crate preserved)', () => {
    const world = makeWorld(makePilot(0, 'wpn_beam'), null, { runSeed: 9 });
    world.refitOffer.deferredCrateCount = 1;
    const before = structuredClone(world);
    expect(openRefitOffer(world, 0, 'core', 0, true, TABLES)).toBe(false);
    expect(openRefitOffer(world, 4, 'classic', 5, true, TABLES)).toBe(false);
    expect(openImmediateCrateOffer(world, 9, 0, true, TABLES)).toBe(false);
    expect(world).toEqual(before);
    expect(world.refitOffer.deferredCrateCount).toBe(1);
  });

  it('never clobbers a bay that is still resolving (open calls on an active bay are no-ops)', () => {
    const world = makeWorld(makePilot(0, 'wpn_beam'), null, { runSeed: 9 });
    expect(openRefitOffer(world, 0, 'core', 0, false, TABLES)).toBe(true);
    const before = structuredClone(world);
    expect(openRefitOffer(world, 1, 'core', 0, false, TABLES)).toBe(false);
    expect(openImmediateCrateOffer(world, 9, 0, false, TABLES)).toBe(false);
    expect(world).toEqual(before);
    expect(world.refitOffer.pickIndex).toBe(1);
  });

  it('walks S1–S8 with authored Zeppelin crates (S1/S4/S6/S8): 5 Overhauls, 6 bays filled, 7th+ non-Active picks enter the inline SWAP', () => {
    const p1 = makePilot(0, 'wpn_flamer');
    const world = makeWorld(p1, null, { runSeed: 77 });
    let swapsSkipped = 0;
    let moduleOffersSeen = 0;
    for (let sector = 0; sector < 8; sector++) {
      const entry = CORE_REFIT_SCHEDULE[sector]!;
      const hasCrate = entry.zeppelinCrateModule;
      world.refitOffer.deferredCrateCount = hasCrate ? 1 : 0;
      expect(openRefitOffer(world, sector, 'core', 0, false, TABLES)).toBe(true);
      const st = world.refitOffer.pilots[0];
      const expectedQueue: RefitSlotKind[] = [...entry.postBossSlots, ...(hasCrate ? (['crate_module'] as const) : [])];
      expect(st.slotQueue).toEqual(expectedQueue);
      expect(world.refitOffer.deferredCrateCount).toBe(0);
      for (let slot = 0; slot < expectedQueue.length; slot++) {
        if (expectedQueue[slot] === 'overhaul') {
          const picksBefore = upgradeCount(p1.upgradeMask);
          expect(applyDraftCommand(world, cmd(0, 'pick_0'), 0, TABLES)).toBe(true);
          expect(upgradeCount(p1.upgradeMask)).toBe(picksBefore + 1);
          expect(st.slotIndex).toBe(slot + 1);
          continue;
        }
        moduleOffersSeen += 1;
        const index = firstPassiveIndex(st.moduleOptions);
        const offered = st.moduleOptions[index];
        const baysFull = p1.modules.length >= MAX_MODULE_BAYS;
        expect(applyDraftCommand(world, cmd(0, pickAction(index)), 0, TABLES)).toBe(true);
        if (!baysFull) {
          expect(p1.modules[p1.modules.length - 1]).toBe(offered);
          expect(st.slotIndex).toBe(slot + 1);
          continue;
        }
        expect(st.pendingSwapModuleId).toBe(offered);
        expect(st.slotIndex).toBe(slot);
        if (moduleOffersSeen === 7) {
          expect(applyDraftCommand(world, cmd(0, 'swap_3'), 0, TABLES)).toBe(true);
          expect(p1.modules[3]).toBe(offered);
        } else {
          expect(applyDraftCommand(world, cmd(0, 'swap_skip'), 0, TABLES)).toBe(true);
          swapsSkipped += 1;
        }
        expect(st.pendingSwapModuleId).toBeNull();
        expect(st.slotIndex).toBe(slot + 1);
      }
      expect(p1.modules).toHaveLength(Math.min(MAX_MODULE_BAYS, moduleOffersSeen));
      expect(world.refitOffer.active).toBe(false);
      expect(capViolation(p1, 'wpn_flamer')).toBeNull();
    }
    expect(moduleOffersSeen).toBe(8);
    expect(swapsSkipped).toBe(1);
    expect(upgradeCount(p1.upgradeMask)).toBe(MAX_OVERHAUL_PICKS);
    expect(capstoneCount(p1.upgradeMask)).toBeLessThanOrEqual(MAX_CAPSTONES_PER_RUN);
    expect(isLegalUpgradeMask(p1.upgradeMask)).toBe(true);
    expect(world.refitOffer.pickIndex).toBe(8);
    expectRejected(world, cmd(0, 'pick_0'));
  });
});

/* ------------------------------------------------------------------ */
/* Classic 10-stage cadence                                            */
/* ------------------------------------------------------------------ */

describe('Refit Bay — Classic 10-stage cadence', () => {
  it('odd stages Overhaul (incl. no-boss C1), even stages Module, crates defer on C1–C9, C10 opens nothing', () => {
    expect(CLASSIC_REFIT_SCHEDULE).toHaveLength(10);
    expect(CLASSIC_REFIT_SCHEDULE[0]?.hasEndBoss).toBe(false);
    expect(CLASSIC_REFIT_SCHEDULE[0]?.refitTrigger).toBe('stage_cleared_cleanly');
    for (let stage = 0; stage < 10; stage++) {
      const world = makeWorld(makePilot(0, 'wpn_beam'), null, { runSeed: 4 });
      world.refitOffer.deferredCrateCount = 1;
      const before = structuredClone(world.refitOffer);
      const opened = openRefitOffer(world, stage, 'classic', 0, false, TABLES);
      if (stage === 9) {
        // C10 opens its crates immediately and has no post-boss bay: a stale deferred crate is dropped, nothing else moves.
        expect(opened).toBe(false);
        expect(world.refitOffer).toEqual({ ...before, deferredCrateCount: 0 });
        continue;
      }
      const overhaul = stage % 2 === 0;
      expect(opened).toBe(true);
      expect(world.refitOffer.pickIndex).toBe(1);
      expect(world.refitOffer.deferredCrateCount).toBe(0);
      const st = world.refitOffer.pilots[0];
      expect(st.slotQueue).toEqual(overhaul ? ['overhaul', 'crate_module'] : ['module', 'crate_module']);
      expect(st.overhaulOptions.length > 0).toBe(overhaul);
      expect(st.moduleOptions.length > 0).toBe(!overhaul);
      // Resolve the bay: one pick per slot.
      const expectedModules = overhaul ? 1 : 2;
      const expectedOverhauls = overhaul ? 1 : 0;
      while (world.refitOffer.active) resolveSlot(world, 0);
      expect(upgradeCount(world.players[0].upgradeMask)).toBe(expectedOverhauls);
      expect(world.players[0].modules).toHaveLength(expectedModules);
      expect(st.slotIndex).toBe(st.slotQueue.length);
    }
    // Without a caught crate only the schedule slot opens.
    const plain = makeWorld(makePilot(0, 'wpn_beam'), null);
    expect(openRefitOffer(plain, 1, 'classic', 0, false, TABLES)).toBe(true);
    expect(plain.refitOffer.pilots[0].slotQueue).toEqual(['module']);
  });
});

/* ------------------------------------------------------------------ */
/* 6-bay inline SWAP + the single Active slot                          */
/* ------------------------------------------------------------------ */

describe('Refit Bay — 6-bay inline SWAP', () => {
  it('a full bay enters SWAP on a non-Active pick without advancing; pick_* and reroll are rejected without mutation', () => {
    const full = fullBay('wpn_flamer');
    expect(full).toHaveLength(MAX_MODULE_BAYS);
    const p1 = makePilot(0, 'wpn_flamer', { modules: full });
    const world = makeWorld(p1, null, { runSeed: 3 });
    expect(openImmediateCrateOffer(world, 5, 0, false, TABLES)).toBe(true);
    const st = world.refitOffer.pilots[0];
    const index = firstPassiveIndex(st.moduleOptions);
    const offered = st.moduleOptions[index];
    expect(full).not.toContain(offered);
    expect(applyDraftCommand(world, cmd(0, pickAction(index)), 0, TABLES)).toBe(true);
    expect(st.pendingSwapModuleId).toBe(offered);
    expect(st.slotIndex).toBe(0);
    expect(p1.modules).toEqual(full);
    expect(world.refitOffer.active).toBe(true);
    expectRejected(world, cmd(0, 'pick_0'));
    expectRejected(world, cmd(0, 'pick_2'));
    expectRejected(world, cmd(0, 'reroll'));
    expect(p1.moduleRerollsRemaining).toBe(1);
    expect(st.pendingSwapModuleId).toBe(offered);
  });

  it('swap_N atomically clamps held shields and leaves running cooldowns untouched', () => {
    // Prism Lancer + Heavy Plating in bay 5 holding 2 charges; swapping the Plating out clamps to 1.
    const base = fullBay('wpn_beam', ['sys_hull_heavy_plating']).slice(0, MAX_MODULE_BAYS - 1);
    const p1 = makePilot(0, 'wpn_beam', { modules: [...base, 'sys_hull_heavy_plating'] });
    const world = makeWorld(p1, null, { runSeed: 3 });
    expect(p1.combatStats.maxShieldCharges).toBe(2);
    p1.shieldCharges = 2;
    p1.chargeMintCooldownTicks = 77;
    p1.capacitorLockoutTicks = 55;
    expect(openImmediateCrateOffer(world, 5, 0, false, TABLES)).toBe(true);
    const options = world.refitOffer.pilots[0].moduleOptions;
    const index = firstPassiveIndex(options);
    const incoming = options[index];
    expect(applyDraftCommand(world, cmd(0, pickAction(index)), 0, TABLES)).toBe(true);
    expect(applyDraftCommand(world, cmd(0, 'swap_5'), 0, TABLES)).toBe(true);
    expect(p1.modules).toHaveLength(MAX_MODULE_BAYS);
    expect(p1.modules[5]).toBe(incoming);
    expect(p1.modules.slice(0, 5)).toEqual(base);
    expect(p1.combatStats.maxShieldCharges).toBe(1);
    expect(p1.shieldCharges).toBe(1);
    expect(p1.chargeMintCooldownTicks).toBe(77);
    expect(p1.capacitorLockoutTicks).toBe(55);
    expect(p1.moduleMask).toBe(moduleMaskOf(p1.modules));
    expect(world.refitOffer.pilots[0].pendingSwapModuleId).toBeNull();
    expect(world.refitOffer.pilots[0].slotIndex).toBe(1);
    expect(world.refitOffer.active).toBe(false);
    expect(capViolation(p1, 'wpn_beam')).toBeNull();
  });

  it('swap_cancel returns to the cards without spending a reroll; swap_skip finishes the step cleanly', () => {
    const p1 = makePilot(0, 'wpn_spread', { modules: fullBay('wpn_spread') });
    const world = makeWorld(p1, null, { runSeed: 11 });
    world.refitOffer.deferredCrateCount = 1;
    // Even sector (S2, index 1) with a deferred crate opens ['module', 'crate_module'].
    expect(openRefitOffer(world, 1, 'core', 0, false, TABLES)).toBe(true);
    const st = world.refitOffer.pilots[0];
    expect(st.slotQueue[st.slotIndex]).toBe('module');
    const cards = [...st.moduleOptions];
    const passive = cards.map((id, i) => (isActive(id) ? -1 : i)).filter((i) => i >= 0);
    expect(passive.length).toBeGreaterThanOrEqual(2);
    const [first, second] = passive as [number, number];
    const rerolls = p1.moduleRerollsRemaining;
    expect(applyDraftCommand(world, cmd(0, pickAction(first)), 0, TABLES)).toBe(true);
    expect(st.pendingSwapModuleId).toBe(cards[first]);
    expect(applyDraftCommand(world, cmd(0, 'swap_cancel'), 0, TABLES)).toBe(true);
    expect(st.pendingSwapModuleId).toBeNull();
    expect(st.moduleOptions).toEqual(cards);
    expect(st.slotIndex).toBe(0);
    expect(p1.moduleRerollsRemaining).toBe(rerolls);
    expect(st.moduleRerollCount).toBe(0);
    expect(p1.modules).toHaveLength(MAX_MODULE_BAYS);
    // Re-enter on another card and skip: the step completes, bays unchanged.
    expect(applyDraftCommand(world, cmd(0, pickAction(second)), 0, TABLES)).toBe(true);
    expect(st.pendingSwapModuleId).toBe(cards[second]);
    const maskBefore = p1.moduleMask;
    expect(applyDraftCommand(world, cmd(0, 'swap_skip'), 0, TABLES)).toBe(true);
    expect(st.pendingSwapModuleId).toBeNull();
    expect(st.slotIndex).toBe(1);
    expect(st.slotQueue[st.slotIndex]).toBe('crate_module');
    expect(st.moduleOptions.length).toBeGreaterThan(0);
    expect(p1.moduleMask).toBe(maskBefore);
    expect(world.refitOffer.active).toBe(true);
    expect(applyDraftCommand(world, cmd(0, pickAction(firstPassiveIndex(st.moduleOptions))), 0, TABLES)).toBe(true);
    expect(applyDraftCommand(world, cmd(0, 'swap_skip'), 0, TABLES)).toBe(true);
    expect(world.refitOffer.active).toBe(false);
    expect(st.slotIndex).toBe(2);
    expect(st.overhaulOptions).toEqual([]);
    expect(st.moduleOptions).toEqual([]);
    expect(p1.moduleMask).toBe(maskBefore);
  });

  it('rejects swap_* outside a SWAP and unknown / out-of-range actions without mutation', () => {
    const world = makeWorld(makePilot(0, 'wpn_spread', { modules: fullBay('wpn_spread') }), null, { runSeed: 11 });
    expect(openImmediateCrateOffer(world, 5, 0, false, TABLES)).toBe(true);
    for (const action of ['swap_0', 'swap_5', 'swap_cancel', 'swap_skip'] as const) expectRejected(world, cmd(0, action));
    const index = firstPassiveIndex(world.refitOffer.pilots[0].moduleOptions);
    expect(applyDraftCommand(world, cmd(0, pickAction(index)), 0, TABLES)).toBe(true);
    // Bays 6 and 7 no longer exist (the DraftAction codes stay in the replay format and are rejected).
    expectRejected(world, cmd(0, 'swap_6'));
    expectRejected(world, cmd(0, 'swap_7'));
    expectRejected(world, cmd(0, 'swap_8' as DraftAction));
    expectRejected(world, cmd(0, 'bogus' as DraftAction));
    expect(world.refitOffer.pilots[0].pendingSwapModuleId).not.toBeNull();
  });
});

describe('Refit Bay — Active slot & category offers (Refit v2 §5)', () => {
  it('the first Module offer (empty build) leads with exactly one Active, every plane and seed', () => {
    for (const weaponId of WEAPON_PLANE_ORDER) {
      for (let seed = 0; seed < 120; seed++) {
        const offer = buildModuleOffer(seed, 1 + (seed % 5), seed % 3, (seed & 1) as 0 | 1, seed % 2, weaponId, 0, MODULE_OFFER_COUNT, TABLES);
        expect(offer).toHaveLength(3);
        expect(isActive(offer[0] as SystemModuleId)).toBe(true);
        expect(offer.filter(isActive)).toHaveLength(1);
      }
    }
    const t5 = buildModuleOffer(9, 1, 0, 0, 0, 'wpn_seeker', 0, MODULE_OFFER_COUNT_THREAT_5, TABLES);
    expect(t5).toHaveLength(2);
    expect(isActive(t5[0] as SystemModuleId)).toBe(true);
  });

  it('cards draw from distinct categories and never carry more than one Active', () => {
    const categories = (offer: readonly SystemModuleId[]): string[] => offer.map((id) => SYSTEM_MODULES[id].category);
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const eligible = eligibleModules(weaponId);
      for (let seed = 1; seed <= 200; seed++) {
        // Any pseudo-random held subset (≥ 1 module, so no forced Active lead).
        let mask = 0;
        for (let i = 0; i < eligible.length; i++) if (((seed * 2_654_435_761) >>> (i % 29)) % 3 === 0) mask |= 1 << SYSTEM_MODULE_ORDINALS[eligible[i] as SystemModuleId];
        if (mask === 0) mask = 1 << SYSTEM_MODULE_ORDINALS[eligible[0] as SystemModuleId];
        const offer = buildModuleOffer(seed, 2, 1, 0, 0, weaponId, mask, MODULE_OFFER_COUNT, TABLES);
        expect(offer.filter(isActive).length).toBeLessThanOrEqual(MAX_ACTIVE_MODULES);
        const pool = eligible.filter((id) => (mask & (1 << SYSTEM_MODULE_ORDINALS[id])) === 0);
        const poolCategories = new Set(pool.map((id) => SYSTEM_MODULES[id].category));
        // ≤ 1 Active: a pool of only Actives past the first can leave the offer short.
        const offerable = pool.filter((id) => !isActive(id)).length + (pool.some(isActive) ? 1 : 0);
        expect(offer).toHaveLength(Math.min(MODULE_OFFER_COUNT, offerable));
        const distinct = new Set(categories(offer)).size;
        expect(distinct).toBe(Math.min(offer.length, poolCategories.size));
      }
    }
  });

  it('falls back to repeated categories when fewer categories remain than cards (still ≤ 1 Active)', () => {
    const keep: SystemModuleId[] = ['sys_active_echo', 'sys_active_stasis', 'sys_hull_heavy_plating', 'sys_hull_reactive_armor', 'sys_hull_ram_prow', 'sys_hull_graze_battery', 'sys_hull_vector_thrusters'];
    const held = eligibleModules('wpn_beam').filter((id) => !keep.includes(id));
    for (let seed = 0; seed < 50; seed++) {
      const offer = buildModuleOffer(seed, 3, 1, 0, 0, 'wpn_beam', moduleMaskOf(held), MODULE_OFFER_COUNT, TABLES);
      expect(offer).toHaveLength(3);
      expect(new Set(offer).size).toBe(3);
      expect(offer.filter(isActive)).toHaveLength(1);
      expect(offer.filter((id) => SYSTEM_MODULES[id].category === 'hull')).toHaveLength(2);
    }
    // Only hull modules left: 3 hull cards.
    const hullOnly = eligibleModules('wpn_beam').filter((id) => SYSTEM_MODULES[id].category !== 'hull');
    const offer = buildModuleOffer(4, 3, 1, 0, 0, 'wpn_beam', moduleMaskOf(hullOnly), MODULE_OFFER_COUNT, TABLES);
    expect(offer.map((id) => SYSTEM_MODULES[id].category)).toEqual(['hull', 'hull', 'hull']);
  });

  it('picking an Active while holding one replaces it in place (no SWAP drawer), even with 6 bays full', () => {
    for (const fill of [2, MAX_MODULE_BAYS]) {
      let checked = false;
      for (let runSeed = 1; runSeed < 400 && !checked; runSeed++) {
        const modules = fullBay('wpn_flamer').slice(0, fill);
        const p1 = makePilot(0, 'wpn_flamer', { modules });
        p1.chargeMintCooldownTicks = 40;
        const world = makeWorld(p1, null, { runSeed });
        expect(openImmediateCrateOffer(world, 5, 0, false, TABLES)).toBe(true);
        const st = world.refitOffer.pilots[0];
        const index = st.moduleOptions.findIndex(isActive);
        if (index < 0) continue;
        const incoming = st.moduleOptions[index] as SystemModuleId;
        expect(incoming).not.toBe('sys_active_afterburner');
        expect(applyDraftCommand(world, cmd(0, pickAction(index)), 0, TABLES)).toBe(true);
        expect(st.pendingSwapModuleId).toBeNull();
        expect(p1.modules).toEqual([incoming, ...modules.slice(1)]);
        expect(p1.modules).toHaveLength(fill);
        expect(p1.moduleMask).toBe(moduleMaskOf(p1.modules));
        expect(p1.chargeMintCooldownTicks).toBe(40);
        expect(st.slotIndex).toBe(1);
        expect(world.refitOffer.active).toBe(false);
        expect(capViolation(p1, 'wpn_flamer')).toBeNull();
        checked = true;
      }
      expect(checked).toBe(true);
    }
  });

  it('an Active pick with no Active held installs into a free bay; at 6 passives it opens the SWAP drawer', () => {
    const passives = eligibleModules('wpn_beam').filter((id) => !isActive(id));
    for (const modules of [passives.slice(0, 2), passives.slice(0, MAX_MODULE_BAYS)]) {
      let checked = false;
      for (let runSeed = 1; runSeed < 400 && !checked; runSeed++) {
        const p1 = makePilot(0, 'wpn_beam', { modules });
        const world = makeWorld(p1, null, { runSeed });
        expect(openImmediateCrateOffer(world, 5, 0, false, TABLES)).toBe(true);
        const st = world.refitOffer.pilots[0];
        const index = st.moduleOptions.findIndex(isActive);
        if (index < 0) continue;
        const incoming = st.moduleOptions[index] as SystemModuleId;
        expect(applyDraftCommand(world, cmd(0, pickAction(index)), 0, TABLES)).toBe(true);
        if (modules.length < MAX_MODULE_BAYS) {
          expect(p1.modules).toEqual([...modules, incoming]);
        } else {
          expect(st.pendingSwapModuleId).toBe(incoming);
          expect(applyDraftCommand(world, cmd(0, 'swap_2'), 0, TABLES)).toBe(true);
          expect(p1.modules[2]).toBe(incoming);
        }
        expect(capViolation(p1, 'wpn_beam')).toBeNull();
        checked = true;
      }
      expect(checked).toBe(true);
    }
  });

  it('offers stay deterministic through openImmediateCrateOffer + reroll', () => {
    const run = (): SystemModuleId[][] => {
      const world = makeWorld(makePilot(0, 'wpn_spread', { modules: ['sys_active_afterburner'] }), null, { runSeed: 0xbeef });
      expect(openImmediateCrateOffer(world, 5, 0, false, TABLES)).toBe(true);
      const first = [...world.refitOffer.pilots[0].moduleOptions];
      expect(applyDraftCommand(world, cmd(0, 'reroll'), 0, TABLES)).toBe(true);
      return [first, [...world.refitOffer.pilots[0].moduleOptions]];
    };
    expect(run()).toEqual(run());
  });
});

/* ------------------------------------------------------------------ */
/* Per-pilot rerolls (E1)                                              */
/* ------------------------------------------------------------------ */

describe('Refit Bay — per-pilot rerolls (E1)', () => {
  it("P1 rerolling never changes P2's offer, reroll count or resources", () => {
    const p1 = makePilot(0, 'wpn_seeker');
    const p2 = makePilot(1, 'wpn_flame');
    const world = makeWorld(p1, p2, { runSeed: 42 });
    world.refitOffer.deferredCrateCount = 1;
    expect(openRefitOffer(world, 0, 'core', 0, false, TABLES)).toBe(true);
    expect(applyDraftCommand(world, cmd(0, 'pick_0'), 0, TABLES)).toBe(true);
    expect(applyDraftCommand(world, cmd(1, 'pick_0'), 0, TABLES)).toBe(true);
    const s1 = world.refitOffer.pilots[0];
    const s2 = world.refitOffer.pilots[1];
    expect(s1.slotIndex).toBe(1);
    expect(s2.slotIndex).toBe(1);
    const p1First = [...s1.moduleOptions];
    const p2Options = [...s2.moduleOptions];
    const p2Before = structuredClone(p2);
    expect(applyDraftCommand(world, cmd(0, 'reroll'), 0, TABLES)).toBe(true);
    expect(s1.moduleRerollCount).toBe(1);
    expect(p1.moduleRerollsRemaining).toBe(0);
    expect(s1.moduleOptions).not.toEqual(p1First);
    expect(s1.moduleOptions).toEqual(buildModuleOffer(42, 1, 1, 0, 1, 'wpn_seeker', 0, MODULE_OFFER_COUNT, TABLES));
    expect(s2.moduleOptions).toEqual(p2Options);
    expect(s2.moduleRerollCount).toBe(0);
    expect(p2).toEqual(p2Before);
    expect(p2.moduleRerollsRemaining).toBe(1);
    // No rerolls left → rejected without mutation.
    expectRejected(world, cmd(0, 'reroll'));
    // P2's own reroll is independent and leaves P1 alone.
    const p1Before = structuredClone(p1);
    const s1Options = [...s1.moduleOptions];
    expect(applyDraftCommand(world, cmd(1, 'reroll'), 0, TABLES)).toBe(true);
    expect(p2.moduleRerollsRemaining).toBe(0);
    expect(s2.moduleRerollCount).toBe(1);
    expect(s2.moduleOptions).toEqual(buildModuleOffer(42, 1, 1, 1, 1, 'wpn_flame', 0, MODULE_OFFER_COUNT, TABLES));
    expect(s1.moduleRerollCount).toBe(1);
    expect(s1.moduleOptions).toEqual(s1Options);
    expect(p1).toEqual(p1Before);
    // Both install their rerolled card and the bay closes.
    for (const pilot of [0, 1] as const) {
      const offered = world.refitOffer.pilots[pilot].moduleOptions[2];
      expect(applyDraftCommand(world, cmd(pilot, 'pick_2'), 0, TABLES)).toBe(true);
      expect(world.players[pilot].modules).toContain(offered);
    }
    expect(world.refitOffer.active).toBe(false);
  });

  it('reroll is rejected on Overhaul steps and at 0 remaining, without mutation', () => {
    const world = makeWorld(makePilot(0, 'wpn_beam'), null, { runSeed: 1 });
    world.refitOffer.deferredCrateCount = 1;
    expect(openRefitOffer(world, 0, 'core', 0, false, TABLES)).toBe(true);
    expectRejected(world, cmd(0, 'reroll'));
    expect(applyDraftCommand(world, cmd(0, 'pick_0'), 0, TABLES)).toBe(true);
    world.players[0].moduleRerollsRemaining = 0;
    expectRejected(world, cmd(0, 'reroll'));
    world.players[0].moduleRerollsRemaining = 1;
    expect(applyDraftCommand(world, cmd(0, 'reroll'), 0, TABLES)).toBe(true);
    const st = world.refitOffer.pilots[0];
    expect(st.moduleRerollCount).toBe(1);
    expect(st.moduleOptions).toHaveLength(3);
    expect(st.moduleOptions).toEqual(buildModuleOffer(1, world.refitOffer.pickIndex, 1, 0, 1, 'wpn_beam', 0, MODULE_OFFER_COUNT, TABLES));
    // rerollCount resets per slot: the crate slot starts fresh at 0.
    expect(applyDraftCommand(world, cmd(0, 'pick_0'), 0, TABLES)).toBe(true);
    expect(world.refitOffer.active).toBe(false);
  });

  it('Full Dismantle grants +1 team credit capped at 3; 0 in Arcade Pure or for benched pilots', () => {
    expect(MAX_MODULE_REROLLS).toBe(3);
    const p1 = makePilot(0, 'wpn_beam', { moduleRerollsRemaining: 1 });
    const p2 = makePilot(1, 'wpn_flame', { moduleRerollsRemaining: 0 });
    const world = makeWorld(p1, p2);
    grantFullDismantleReroll(world);
    expect([p1.moduleRerollsRemaining, p2.moduleRerollsRemaining]).toEqual([2, 1]);
    grantFullDismantleReroll(world);
    grantFullDismantleReroll(world);
    expect([p1.moduleRerollsRemaining, p2.moduleRerollsRemaining]).toEqual([3, 3]);
    grantFullDismantleReroll(world);
    expect([p1.moduleRerollsRemaining, p2.moduleRerollsRemaining]).toEqual([3, 3]);

    const d1 = makePilot(0, 'wpn_beam', { status: 'DownedBeacon', moduleRerollsRemaining: 0 });
    const d2 = makePilot(1, 'wpn_flame', { status: 'SittingOut', moduleRerollsRemaining: 0 });
    const w2 = makeWorld(d1, d2);
    grantFullDismantleReroll(w2);
    expect([d1.moduleRerollsRemaining, d2.moduleRerollsRemaining]).toEqual([1, 0]);

    const solo = makeWorld(makePilot(0, 'wpn_beam', { moduleRerollsRemaining: 0 }), null);
    grantFullDismantleReroll(solo);
    expect(solo.players[0].moduleRerollsRemaining).toBe(1);
    expect(solo.players[1].moduleRerollsRemaining).toBe(1);

    const pure = makeWorld(makePilot(0, 'wpn_beam', { moduleRerollsRemaining: 0 }), null, { arcadePure: true });
    grantFullDismantleReroll(pure);
    expect(pure.players[0].moduleRerollsRemaining).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* Co-op eligibility                                                   */
/* ------------------------------------------------------------------ */

describe('Refit Bay — co-op eligibility', () => {
  it.each(['DownedBeacon', 'PendingDeathbomb'] as const)('%s pilots receive the full slotQueue and can pick', (status) => {
    const p2 = makePilot(1, 'wpn_flame', { status });
    expect(isPilotRefitEligible(p2)).toBe(true);
    const world = makeWorld(makePilot(0, 'wpn_beam'), p2, { runSeed: 8 });
    world.refitOffer.deferredCrateCount = 1;
    expect(openRefitOffer(world, 0, 'core', 0, false, TABLES)).toBe(true);
    expect(world.refitOffer.pilots[1].slotQueue).toEqual(['overhaul', 'crate_module']);
    expect(world.refitOffer.pilots[1].overhaulOptions.length).toBeGreaterThan(0);
    expect(applyDraftCommand(world, cmd(1, 'pick_1'), 0, TABLES)).toBe(true);
    expect(upgradeCount(p2.upgradeMask)).toBe(1);
    expect(world.refitOffer.pilots[1].slotIndex).toBe(1);
    expect(world.refitOffer.active).toBe(true);
  });

  it.each(['SittingOut', 'Eliminated'] as const)('%s pilots auto-confirm with an empty slotQueue and forfeit every command', (status) => {
    const p2 = makePilot(1, 'wpn_flame', { status });
    expect(isPilotRefitEligible(p2)).toBe(false);
    const world = makeWorld(makePilot(0, 'wpn_beam'), p2, { runSeed: 8 });
    world.refitOffer.deferredCrateCount = 1;
    expect(openRefitOffer(world, 1, 'core', 0, false, TABLES)).toBe(true);
    const s2 = world.refitOffer.pilots[1];
    expect(s2.slotQueue).toEqual([]);
    expect(s2.slotIndex).toBe(0);
    expect(s2.overhaulOptions).toEqual([]);
    expect(s2.moduleOptions).toEqual([]);
    expect(s2.pendingSwapModuleId).toBeNull();
    for (const action of ['pick_0', 'pick_1', 'pick_2', 'reroll', 'swap_0', 'swap_cancel', 'swap_skip'] as const) {
      expectRejected(world, cmd(1, action));
    }
    // P1 resolves its two slots alone (module + crate_module); the bay closes without any phantom P2 command.
    for (let slot = 0; slot < 2; slot++) resolveSlot(world, 0);
    expect(world.refitOffer.active).toBe(false);
    expect(world.players[0].modules).toHaveLength(2);
    expect(p2.upgradeMask).toBe(0);
    expect(p2.modules).toEqual([]);
  });

  it('commands for an unknown pilot, an inherited action name or a pilot benched mid-offer are rejected without mutation', () => {
    const p2 = makePilot(1, 'wpn_flame');
    const world = makeWorld(makePilot(0, 'wpn_beam'), p2, { runSeed: 8 });
    expect(openRefitOffer(world, 0, 'core', 0, false, TABLES)).toBe(true);
    for (const pilot of [-1, 2, 0.5, '0', 'length', undefined]) expectRejected(world, cmd(pilot as 0, 'pick_0'));
    for (const action of ['constructor', 'toString', 'hasOwnProperty', '__proto__']) expectRejected(world, cmd(0, action as DraftAction));
    Object.assign(p2, { status: 'Eliminated' });
    expectRejected(world, cmd(1, 'pick_0'));
    Object.assign(p2, { status: 'Alive' });
    expect(applyDraftCommand(world, cmd(1, 'pick_0'), 0, TABLES)).toBe(true);
  });

  it('inactive P2 (solo) auto-confirms; a bay where nobody can participate does not open', () => {
    const world = makeWorld(makePilot(0, 'wpn_beam'), null);
    expect(world.players[1].active).toBe(false);
    expect(isPilotRefitEligible(world.players[1])).toBe(false);
    expect(openRefitOffer(world, 0, 'core', 0, false, TABLES)).toBe(true);
    expect(world.refitOffer.pilots[1].slotQueue).toEqual([]);
    expectRejected(world, cmd(1, 'pick_0'));
    expectRejected(world, cmd(1, 'reroll'));

    const benched = makeWorld(makePilot(0, 'wpn_beam', { status: 'SittingOut' }), makePilot(1, 'wpn_flame', { status: 'Eliminated' }));
    benched.refitOffer.deferredCrateCount = 1;
    expect(openRefitOffer(benched, 0, 'core', 0, false, TABLES)).toBe(false);
    expect(openImmediateCrateOffer(benched, 5, 0, false, TABLES)).toBe(false);
    expect(benched.refitOffer.active).toBe(false);
    expect(benched.refitOffer.pilots[0].slotQueue).toEqual([]);
    expect(benched.refitOffer.pilots[1].slotQueue).toEqual([]);
    expect(benched.refitOffer.pickIndex).toBe(2);
    expect(benched.refitOffer.deferredCrateCount).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* R3 survival sweep                                                   */
/* ------------------------------------------------------------------ */

describe('Refit Bay — R3 survival sweep (every legal eligible module subset: ≤ 6 bays, ≤ 1 Active)', () => {
  /** Σ_{k≤6} C(m,k) + 4·Σ_{k≤5} C(m,k) with m = eligible non-Active modules (4 Actives on every plane). */
  const EXPECTED_SUBSETS: Readonly<Record<WeaponId, number>> = {
    wpn_seeker: 29_725, // m = 15
    wpn_beam: 110_452, // m = 19
    wpn_spread: 110_452,
    wpn_flamer: 110_452,
    wpn_flame: 81_644, // m = 18
    wpn_chakram: 110_452, // m = 19
  };

  it.each(WEAPON_PLANE_ORDER)('%s: every legal eligible subset respects every survival cap', (weaponId) => {
    const eligible = eligibleModules(weaponId);
    const pilot = makePilot(0, weaponId);
    const modules: SystemModuleId[] = [];
    let subsets = 0;
    let fullBays = 0;

    // Each ascending prefix is a legal subset, including the empty loadout.
    function visit(start: number, actives: number): void {
      pilot.bombs = 5;
      pilot.shieldCharges = 2;
      installPilotModules(pilot, modules, TABLES);
      const violation = capViolation(pilot, weaponId);
      if (violation !== null) throw new Error(`${weaponId} [${modules.join(', ')}] → ${violation}`);
      if (pilot.modules.length !== modules.length || modules.some((id, i) => pilot.modules[i] !== id)) {
        throw new Error(`${weaponId} [${modules.join(', ')}] installed as [${pilot.modules.join(', ')}]`);
      }
      subsets++;
      if (modules.length === MAX_MODULE_BAYS) {
        fullBays++;
        return;
      }
      for (let i = start; i < eligible.length; i++) {
        const id = eligible[i]!;
        const nextActives = actives + (isActive(id) ? 1 : 0);
        if (nextActives > MAX_ACTIVE_MODULES) continue;
        modules.push(id);
        visit(i + 1, nextActives);
        modules.pop();
      }
    }
    visit(0, 0);
    expect(subsets).toBe(EXPECTED_SUBSETS[weaponId]);
    expect(fullBays).toBeGreaterThan(0);
  });

  it('pins Refit v2 worked examples through installPilotModules', () => {
    const plated = makePilot(0, 'wpn_spread', { modules: ['sys_hull_heavy_plating'] });
    expect([plated.combatStats.moveSpeedFx, plated.combatStats.focusSpeedFx]).toEqual([706, 353]);
    expect([plated.combatStats.maxShieldCharges, plated.shieldCharges]).toEqual([2, 1]);
    const base = createDefaultPilotStatBlock('wpn_beam', TABLES);
    const reactive = makePilot(0, 'wpn_beam', { modules: ['sys_hull_reactive_armor'] });
    expect(reactive.combatStats.shatterLockoutTicks).toBe(Math.max(MIN_SHATTER_LOCKOUT_TICKS, base.shatterLockoutTicks - 60));
    const tractor = makePilot(0, 'wpn_seeker', { modules: ['sys_focus_tractor'] });
    expect(tractor.combatStats.tractorRadiusFx).toBe(MAX_TRACTOR_RADIUS_FX);
    expect(MAX_TRACTOR_RADIUS_FX).toBe(24_576);
    const rails = makePilot(0, 'wpn_beam', { modules: ['sys_focus_strafe_rails', 'sys_focus_knife_edge'] });
    expect(rails.combatStats.moveSpeedFx).toBe(base.moveSpeedFx);
    expect(rails.combatStats.grazeRadiusFx).toBe(base.grazeRadiusFx);
    const wasp = makePilot(0, 'wpn_seeker');
    installPilotModules(wasp, SYSTEM_MODULE_ORDER, TABLES);
    expect([wasp.combatStats.maxBombs, wasp.bombs, wasp.combatStats.maxShieldCharges]).toEqual([0, 0, 2]);
    expect(wasp.combatStats.bombFragRateBonusBps).toBe(0);
    expect(wasp.modules).toEqual([
      'sys_active_afterburner',
      'sys_focus_strafe_rails',
      'sys_focus_knife_edge',
      'sys_focus_tractor',
      'sys_hull_heavy_plating',
      'sys_hull_reactive_armor',
    ]);
  });

  it('installPilotModules dedupes, keeps the first Active only and truncates to 6 bays', () => {
    const pilot = makePilot(0, 'wpn_beam', { modules: ['sys_tac_gold_rush'] });
    installPilotModules(pilot, ['sys_hull_heavy_plating', 'sys_hull_heavy_plating', 'sys_active_echo', 'sys_active_afterburner', ...eligibleModules('wpn_beam')], TABLES);
    expect(pilot.modules).toHaveLength(MAX_MODULE_BAYS);
    expect(new Set(pilot.modules).size).toBe(MAX_MODULE_BAYS);
    expect(pilot.modules.slice(0, 2)).toEqual(['sys_hull_heavy_plating', 'sys_active_echo']);
    expect(pilot.modules.filter(isActive)).toEqual(['sys_active_echo']);
    expect(pilot.moduleMask).toBe(moduleMaskOf(pilot.modules));
  });
});

/* ------------------------------------------------------------------ */
/* Tick-0 injection (Drop-In Doctrine Kits / Boss Practice snapshot)   */
/* ------------------------------------------------------------------ */

describe('Refit Bay — tick-0 injection', () => {
  it('effectiveParModuleCountForThreat mirrors the content helper across Threat 0–5 (D-096) and clamps if a custom rank disables crates', () => {
    expect(MAX_MODULE_BAYS).toBe(MAX_SYSTEM_MODULES);
    for (let sector = -1; sector <= 11; sector++) {
      for (let threat = 0; threat <= 6; threat++) {
        expect(effectiveParModuleCountForThreat(sector, threat, TABLES), `S${sector} T${threat}`).toBe(effectiveParModuleCount(sector, threat));
      }
    }
    expect(PAR_BUILD_BY_SECTOR.map((p) => p.parModuleCount)).toEqual([0, 1, 2, 2, 4, 4, 6, 6, 6, 6]); // Refit v2: capped at 6 bays
    for (const threat of [0, 3, 4, 5]) {
      expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((s) => effectiveParModuleCountForThreat(s, threat, TABLES)), `T${threat}`).toEqual([
        0, 1, 2, 2, 4, 4, 6, 6, 6, 6,
      ]);
    }
    // Custom Threat table with crates disabled still clamps to completed even-sector post-boss offers (idx >> 1).
    const disabledTables: V07RefitTables = {
      ...TABLES,
      threatRanks: THREAT_RANKS.map((r) => ({ ...r, zeppelinCratesEnabled: r.rank < 4 })),
    };
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((s) => effectiveParModuleCountForThreat(s, 5, disabledTables))).toEqual([
      0, 0, 1, 1, 2, 2, 3, 3, 4, 4,
    ]);
  });

  it.each(DOCTRINE_KIT_ORDER)('%s: injects the par build (mask, modules, derived stats) with 0 modals', (kitId) => {
    const kit = DOCTRINE_KITS[kitId];
    for (let nOverhauls = 0; nOverhauls <= 5; nOverhauls++) {
      for (let nModules = 0; nModules <= MAX_MODULE_BAYS; nModules++) {
        const pilot = makePilot(0, kit.weaponId, { upgradeMask: 0b111_111_111, modules: ['sys_tac_gold_rush'] });
        pilot.bombs = 3;
        pilot.shieldCharges = 2;
        const world = makeWorld(pilot, null);
        expect(applyDoctrineKitToPilot(pilot, kitId, nOverhauls, nModules, TABLES)).toBe(true);
        const resolved = resolveKitAtPar(kitId, nOverhauls, nModules);
        expect(pilot.upgradeMask).toBe(resolved.upgradeMask);
        expect(pilot.modules).toEqual([...resolved.modules]);
        expect(pilot.moduleMask).toBe(resolved.moduleMask);
        expect(isLegalUpgradeMask(pilot.upgradeMask)).toBe(true);
        expect(pilot.modules).toHaveLength(nModules);
        expect(pilot.combatStats).toEqual(derivePilotStats(createDefaultPilotStatBlock(kit.weaponId, TABLES), kit.weaponId, resolved.moduleMask, TABLES));
        expect(capViolation(pilot, kit.weaponId)).toBeNull();
        expect(world.refitOffer).toEqual(createEmptyRefitOfferState());
      }
    }
  });

  it('an unknown kit id is rejected without mutation', () => {
    const pilot = makePilot(0, 'wpn_beam', { upgradeMask: 1, modules: ['sys_hull_heavy_plating'] });
    const before = structuredClone(pilot);
    expect(applyDoctrineKitToPilot(pilot, 'kit_unknown' as DoctrineKitId, 3, 4, TABLES)).toBe(false);
    expect(pilot).toEqual(before);
  });

  it.each([
    [0b011_011_001, 0b011_011_001, 'a legal 5-pick build is kept'],
    [0b000_011_111, 0b000_011_111, 'a legal Capstone build is kept'],
    [0b101_101_101, 0b001_001_001, 'a Rank III without its Rank II is dropped'],
    [0b011_111_111, 0b000_011_111, 'only the first Capstone is kept'],
    [0b011_011_011, 0b001_011_011, 'only the first 5 picks are kept'],
    [0b111_111_111, 0b000_011_111, 'at most 5 picks and 1 Capstone'],
    [(0b111_111 << 9) | 0b1, 0b1, 'Trophy Boon bits never come from a snapshot'],
    [0xffff_0000 | 0b11, 0b11, 'bits outside the mask are dropped'],
  ])('a snapshot mask %i is sanitized to %i: %s', (raw, expected) => {
    const pilot = makePilot(0, 'wpn_flamer');
    applyPracticeSnapshotToPilot(pilot, { weaponId: 'wpn_flamer', weaponLevel: 4, upgradeMask: raw, modules: [] }, TABLES);
    expect(pilot.upgradeMask).toBe(expected);
    expect(upgradeCount(pilot.upgradeMask)).toBeLessThanOrEqual(5);
  });

  it('applyPracticeSnapshotToPilot installs the snapshot (≤ 6 bays, ≤ 1 Active) and re-derives stats with 0 modals', () => {
    const modules = eligibleModules('wpn_flamer').slice(0, 11);
    const installed: SystemModuleId[] = ['sys_active_afterburner', 'sys_focus_strafe_rails', 'sys_focus_knife_edge', 'sys_focus_tractor', 'sys_hull_heavy_plating', 'sys_hull_reactive_armor'];
    const pilot = makePilot(0, 'wpn_flamer', { upgradeMask: 1, modules: ['sys_tac_gold_rush'] });
    const world = makeWorld(pilot, null);
    applyPracticeSnapshotToPilot(pilot, { weaponId: 'wpn_flamer', weaponLevel: 4, upgradeMask: 0b011_011, modules }, TABLES);
    expect(pilot.upgradeMask).toBe(0b011_011);
    expect(pilot.modules).toEqual(installed);
    expect(pilot.moduleMask).toBe(moduleMaskOf(installed));
    expect(pilot.combatStats).toEqual(derivePilotStats(createDefaultPilotStatBlock('wpn_flamer', TABLES), 'wpn_flamer', pilot.moduleMask, TABLES));
    expect(world.refitOffer).toEqual(createEmptyRefitOfferState());
    applyPracticeSnapshotToPilot(pilot, { weaponId: 'wpn_flamer', weaponLevel: 2, upgradeMask: 0, modules: [] }, TABLES);
    expect(pilot.modules).toEqual([]);
    expect(pilot.moduleMask).toBe(0);
    expect(pilot.combatStats).toEqual(createDefaultPilotStatBlock('wpn_flamer', TABLES));
  });
});

/* ------------------------------------------------------------------ */
/* Empty states & integer purity                                       */
/* ------------------------------------------------------------------ */

describe('Refit Bay — empty states & integer purity', () => {
  it('empty states match the v07SimTypes contract', () => {
    expect(createEmptyPilotRefitState()).toEqual({
      slotQueue: [],
      slotIndex: 0,
      overhaulOptions: [],
      moduleOptions: [],
      moduleRerollCount: 0,
      pendingSwapModuleId: null,
    });
    const offer = createEmptyRefitOfferState();
    expect(offer).toEqual({
      active: false,
      deferredCrateCount: 0,
      sectorIndex: 0,
      pickIndex: 0,
      pilots: [createEmptyPilotRefitState(), createEmptyPilotRefitState()],
    });
    expect(offer.pilots[0]).not.toBe(offer.pilots[1]);
  });

  it('refitOffer.ts: zero Math.*, zero float literals, zero raw /, every @content import type-only', () => {
    const rel = 'src/sim/systems/refitOffer.ts';
    const code = readFileSync(path.join(ROOT, rel), 'utf8');
    const sf = ts.createSourceFile(rel, code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    const violations: string[] = [];
    const contentImports: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isNumericLiteral(node) && (node.text.includes('.') || /[eE]/.test(node.text))) violations.push(`float ${node.text}`);
      if (
        ts.isBinaryExpression(node) &&
        [
          ts.SyntaxKind.SlashToken,
          ts.SyntaxKind.SlashEqualsToken,
          ts.SyntaxKind.AsteriskAsteriskToken,
          ts.SyntaxKind.AsteriskAsteriskEqualsToken,
        ].includes(node.operatorToken.kind)
      ) {
        violations.push(`division ${node.getText(sf)}`);
      }
      if (ts.isIdentifier(node) && node.text === 'Math') violations.push('Math');
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text.startsWith('@content/')) {
        contentImports.push(node.moduleSpecifier.text);
        const clause = node.importClause;
        const typeOnly =
          clause?.isTypeOnly === true ||
          (clause?.namedBindings !== undefined &&
            ts.isNamedImports(clause.namedBindings) &&
            clause.namedBindings.elements.length > 0 &&
            clause.namedBindings.elements.every((el) => el.isTypeOnly));
        if (!typeOnly) violations.push(`value import ${node.moduleSpecifier.text}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    expect(violations).toEqual([]);
    expect(contentImports.sort()).toEqual(['@content/doctrineKits', '@content/systemModules', '@content/types', '@content/v07SimTypes', '@content/weaponPlanes', '@content/weaponUpgrades']);
  });
});

describe('Refit Bay — hostile and aliased inputs', () => {
  const HOSTILE = ['toString', 'sys_active_stasis', 'sys_active_echo'] as unknown as SystemModuleId[];

  it('an inherited property name is never a module, and at most one Active mounts', () => {
    const bySnapshot = makePilot(0, 'wpn_beam');
    applyPracticeSnapshotToPilot(bySnapshot, { weaponId: 'wpn_beam', weaponLevel: 4, upgradeMask: 0, modules: HOSTILE }, TABLES);
    const byInstall = makePilot(0, 'wpn_beam');
    installPilotModules(byInstall, HOSTILE, TABLES);
    for (const pilot of [bySnapshot, byInstall]) {
      expect(pilot.modules).toEqual(['sys_active_stasis']);
      expect(pilot.moduleMask).toBe(moduleMaskOf(['sys_active_stasis']));
    }
  });

  it("installPilotModules survives being handed the pilot's own module list", () => {
    const pilot = makePilot(0, 'wpn_beam', { modules: ['sys_hull_heavy_plating', 'sys_tac_gold_rush'] });
    const before = structuredClone(pilot);
    installPilotModules(pilot, pilot.modules, TABLES);
    expect(pilot).toEqual(before);
  });

  it('the Module card count comes from the Threat table handed in, not from a twin constant', () => {
    expect(moduleOfferCountForThreat(5, TABLES)).toBe(MODULE_OFFER_COUNT_THREAT_5);
    const tables: V07RefitTables = { ...TABLES, threatRanks: THREAT_RANKS.map((r, rank) => (rank === 5 ? { ...r, moduleOfferCount: 3 } : r)) };
    expect(moduleOfferCountForThreat(5, tables)).toBe(3);
    for (const [t, cards] of [[TABLES, 2], [tables, 3]] as const) {
      const world = makeWorld(makePilot(0, 'wpn_beam'), null);
      expect(openRefitOffer(world, 1, 'classic', 5, false, t)).toBe(true);
      expect(world.refitOffer.pilots[0].moduleOptions).toHaveLength(cards);
    }
  });

  it('an empty Module offer can always be left: with 0 rerolls, pick_0 skips the slot', () => {
    const world = makeWorld(makePilot(0, 'wpn_beam', { moduleRerollsRemaining: 0 }), null);
    openSyntheticSlot(world, 0, ['module']);
    world.refitOffer.pilots[0].moduleOptions = [];
    for (const action of ['pick_1', 'pick_2', 'reroll'] as const) expectRejected(world, cmd(0, action));
    const modules = [...world.players[0].modules];
    expect(applyDraftCommand(world, cmd(0, 'pick_0'), 0, TABLES)).toBe(true);
    expect(world.players[0].modules).toEqual(modules);
    expect(world.refitOffer.active).toBe(false);
  });
});

describe('Overhaul masks — a rank needs every rank below it', () => {
  it('any raw 9-bit mask sanitizes to a legal contiguous build, and a legal build is untouched', () => {
    let legal = 0;
    for (let raw = 0; raw < 512; raw++) {
      const pilot = makePilot(0, 'wpn_beam');
      applyPracticeSnapshotToPilot(pilot, { weaponId: 'wpn_beam', weaponLevel: 4, upgradeMask: raw, modules: [] }, TABLES);
      expect(isLegalUpgradeMask(pilot.upgradeMask), `raw ${raw}`).toBe(true);
      expect(pilot.upgradeMask & ~raw, `raw ${raw} gained a rank`).toBe(0);
      if (!isLegalUpgradeMask(raw)) continue;
      legal += 1;
      expect(pilot.upgradeMask).toBe(raw);
    }
    expect(legal).toBeGreaterThan(0);
  });

  it('isLegalUpgradeMask rejects gaps and everything outside bits 0..8', () => {
    for (const mask of [0b010, 0b101, 0b100_000_000, 512, 1 << 15, 2 ** 32, -1, 0.5, NaN]) expect(isLegalUpgradeMask(mask), String(mask)).toBe(false);
    for (const mask of [0, 0b1, 0b111, 0b011_011_001]) expect(isLegalUpgradeMask(mask), String(mask)).toBe(true);
  });
});
