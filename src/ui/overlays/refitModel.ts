// Fire Sharker v0.7 — Combined Refit Bay view model & deterministic height budget
// (IMPLEMENTATION_PLAN_V0.7 §3.3 / Phase 1D).
//
// Pure, DOM-free: maps `RefitOfferState` + per-pilot build state into renderable 1P / 2P view models for
// `DraftPickerOverlay`, and computes the exact vertical geometry of every step (normal card mode and the
// 306 px inline 2×3 SWAP drawer). `REFIT_LAYOUT_PX` is the single source of truth: `refitBay.css` pins the
// same pixel heights through `--rb-*` custom properties, and `tests/ui/refitBay.test.ts` proves parity plus
// the 2P `≤ 512 px` standard / `≤ 572 px` hard budget at 1280×720.
import { createDefaultPilotStatBlock } from '@sim/state/pilotStats';
import { clampInt, scaleBps } from '@sim/math/fixed';
import type { PilotStatus } from '@sim/state/world';
import type { WeaponId } from '@content/types';
import type { PilotStatBlock, RefitOfferState, RefitSlotKind, PilotRefitState } from '@content/v07SimTypes';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import {
  MAX_OVERHAUL_PICKS, WEAPON_FAMILIES_BY_WEAPON, WEAPON_UPGRADES, upgradeCount,
  type OverhaulPrimitive, type UpgradeRank, type WeaponUpgradeFamilyId, type WeaponUpgradeId,
} from '@content/weaponUpgrades';
import {
  MAX_BOMBS_V4,
  MAX_CAPACITOR_BONUS_BPS,
  MAX_GRAZE_RADIUS_FX,
  MAX_MOVE_SPEED_FX,
  MAX_SHIELD_CHARGES_V4,
  MAX_SYSTEM_MODULES,
  MAX_TRACTOR_RADIUS_FX,
  MIN_CAPACITOR_BONUS_BPS,
  MIN_SHATTER_LOCKOUT_TICKS,
  SYSTEM_MODULES,
  SYS_FLAG,
  isActiveModule,
  type SystemModuleCategory,
  type SystemModuleId,
} from '@content/systemModules';
import {
  MAX_REFIT_CARDS,
  SWAP_BAY_COUNT,
  buildCardsPaneNav,
  buildInertPaneNav,
  buildSwapPaneNav,
  type PaneNavModel,
} from '../nav/coopNav';

/* ------------------------------------------------------------------ */
/* Inputs                                                              */
/* ------------------------------------------------------------------ */

/** Per-pilot build state the Refit Bay reads (structural subset of the v0.7 `PlayerState`). */
export interface RefitPilotInput {
  readonly weaponId: WeaponId;
  readonly upgradeMask: number;
  readonly modules: readonly SystemModuleId[];
  readonly moduleMask: number;
  readonly moduleRerollsRemaining: number;
  readonly status: PilotStatus;
  readonly combatStats: Readonly<PilotStatBlock>;
  /** Held inventory (drives the SWAP resource-clamp warning). Defaults to `0`. */
  readonly shieldCharges?: number;
  readonly bombs?: number;
}

/* ------------------------------------------------------------------ */
/* View models                                                         */
/* ------------------------------------------------------------------ */

export type RefitMode = 'solo' | 'coop';
export type RefitStepState = 'done' | 'active' | 'todo';

export const STEP_LABEL: Readonly<Record<RefitSlotKind, string>> = {
  overhaul: 'OVERHAUL',
  module: 'MODULE',
  crate_module: 'CRATE',
};

export const MODULE_CATEGORY_LABEL: Readonly<Record<SystemModuleCategory, string>> = {
  active: 'ACTIVE',
  focus: 'FOCUS',
  hull: 'HULL',
  warhead: 'WARHEAD',
  tactical: 'TACTICAL',
};

export const PRIMITIVE_LABEL: Readonly<Record<OverhaulPrimitive, string>> = {
  standard: 'TUNE',
  fuse: 'FUSE',
  anchor: 'ANCHOR',
  orbit: 'ORBIT',
};

const RANK_NUMERAL: Readonly<Record<UpgradeRank, string>> = { 1: 'I', 2: 'II', 3: 'III' };

export interface StepperStepView {
  readonly kind: RefitSlotKind;
  /** 1-based position in the stepper. */
  readonly number: number;
  readonly label: string;
  readonly state: RefitStepState;
  /** Pilots currently resolving this step. */
  readonly activeFor: readonly ('p1' | 'p2')[];
}

export type StatKey = 'speed' | 'graze' | 'shield' | 'bombs' | 'capRate' | 'tractor';

export interface StatDeltaView {
  readonly key: StatKey;
  readonly label: string;
  readonly segments: number;
  /** Current / previewed value in segments (already clamped to `0..segments`). */
  readonly value: number;
  readonly preview: number;
  /** Signed readout, e.g. `+1`, `-15%`, `+5%`. */
  readonly deltaText: string;
  readonly sign: 1 | -1;
}

export interface OverhaulCardView {
  readonly kind: 'overhaul';
  readonly id: WeaponUpgradeId;
  readonly familyBadge: string;
  readonly rank: UpgradeRank;
  readonly rankNumeral: string;
  /** Pip states for ranks I..III. */
  readonly pips: readonly [boolean, boolean, boolean];
  readonly isCapstone: boolean;
  readonly title: string;
  readonly subtitle: string;
  /** Firing transformation summary. */
  readonly summary: string;
  readonly nextRank: string | null;
  readonly primitiveLabel: string;
}

export interface ModuleCardView {
  readonly kind: 'module';
  readonly id: SystemModuleId;
  readonly category: SystemModuleCategory;
  readonly categoryBadge: string;
  readonly title: string;
  readonly summary: string;
  /** Clamped post-equip `combatStats` deltas (non-zero only, ≤ `MAX_STAT_ROWS`). */
  readonly stats: readonly StatDeltaView[];
  /** Name of the held Active this card replaces in place (Active cards only; `null` otherwise). */
  readonly replaces: string | null;
  readonly pairingWarning: string | null;
}

export type RefitCardView = OverhaulCardView | ModuleCardView;

export interface RerollView {
  readonly remaining: number;
  readonly enabled: boolean;
  readonly label: string;
}

export interface SwapBayView {
  readonly bay: number;
  readonly moduleId: SystemModuleId | null;
  readonly title: string;
  readonly categoryBadge: string;
  /** Stats lost (clamped) when this bay is replaced by the incoming module. */
  readonly stats: readonly StatDeltaView[];
  /** Held-resource clamp warning, e.g. `DROPS 1 HELD SHIELD`. */
  readonly clampWarning: string | null;
  /** Post-swap solo pairing warning (remaining 5 bays + incoming candidate). */
  readonly pairingWarning: string | null;
}

export type RefitPaneView =
  | {
      readonly kind: 'cards';
      readonly step: RefitSlotKind;
      readonly cards: readonly RefitCardView[];
      /** `null` on Overhaul steps (Reroll hidden). */
      readonly reroll: RerollView | null;
    }
  | {
      readonly kind: 'swap';
      readonly step: RefitSlotKind;
      readonly incoming: ModuleCardView;
      readonly bays: readonly SwapBayView[];
    }
  | { readonly kind: 'ready' }
  | { readonly kind: 'benched'; readonly status: 'SittingOut' | 'Eliminated' };

export interface RefitPilotView {
  readonly pilot: 0 | 1;
  readonly slot: 'p1' | 'p2';
  readonly tag: 'P1' | 'P2';
  readonly planeName: string;
  /** `STEP 2/3` style progress (`null` when benched). */
  readonly progress: string | null;
  readonly bays: string;
  readonly pane: RefitPaneView;
  readonly nav: PaneNavModel;
}

export interface RefitBayView {
  readonly layout: RefitMode;
  readonly mode: RefitMode;
  readonly title: string;
  readonly steps: readonly StepperStepView[];
  readonly pilots: readonly RefitPilotView[];
  /** Exactly one co-op pilot finished while the other still picks. */
  readonly waiting: boolean;
  readonly heightPx: number;
}

/* ------------------------------------------------------------------ */
/* Stat preview (UI mirror of the sim derivation; display-only)         */
/* ------------------------------------------------------------------ */

/** Derive the stat block a module list would produce (mirror of `derivePilotStats`; integer math). */
export function previewPilotStats(weaponId: WeaponId, modules: readonly SystemModuleId[]): PilotStatBlock {
  const plane = WEAPON_PLANES[weaponId];
  let shield = 0;
  let lockout = 0;
  let move = 0;
  let tractor = 0;
  let flags = 0;
  for (const id of modules) {
    const d = SYSTEM_MODULES[id];
    shield += d.maxShieldChargesDelta;
    lockout += d.shatterLockoutDeltaTicks;
    move += d.moveSpeedBonusBps;
    tractor = Math.max(tractor, d.tractorRadiusFx);
    flags |= d.flags;
  }
  const base = createDefaultPilotStatBlock(weaponId, { weaponPlanes: WEAPON_PLANES });
  const moveFx = Math.min(plane.moveSpeedFx + scaleBps(plane.moveSpeedFx, move), MAX_MOVE_SPEED_FX) & ~1;
  return {
    ...base,
    moveSpeedFx: moveFx,
    focusSpeedFx: moveFx >> 1,
    maxShieldCharges: clampInt(base.maxShieldCharges + shield, 0, MAX_SHIELD_CHARGES_V4),
    shatterLockoutTicks: Math.max(base.shatterLockoutTicks + lockout, MIN_SHATTER_LOCKOUT_TICKS),
    tractorRadiusFx: Math.min(tractor, MAX_TRACTOR_RADIUS_FX),
    systemFlags: flags,
  };
}

/** Max stat rows rendered per card (keeps the 2P card at a fixed 96 px). */
export const MAX_STAT_ROWS = 2;

interface StatSpec {
  readonly key: StatKey;
  readonly label: string;
  readonly segments: number;
  readonly toSeg: (s: Readonly<PilotStatBlock>) => number;
  readonly text: (from: Readonly<PilotStatBlock>, to: Readonly<PilotStatBlock>) => string;
  readonly raw: (s: Readonly<PilotStatBlock>) => number;
}

const signed = (n: number, suffix = ''): string => `${n > 0 ? '+' : ''}${n}${suffix}`;
const pct = (bps: number): string => signed(Math.round(bps / 100), '%');
const segOf = (v: number, max: number, segs: number): number => Math.max(0, Math.min(segs, Math.round((v * segs) / max)));

const STAT_SPECS: readonly StatSpec[] = [
  {
    key: 'shield',
    label: 'SHIELD',
    segments: MAX_SHIELD_CHARGES_V4,
    raw: (s) => s.maxShieldCharges,
    toSeg: (s) => s.maxShieldCharges,
    text: (a, b) => signed(b.maxShieldCharges - a.maxShieldCharges),
  },
  {
    key: 'bombs',
    label: 'BOMBS',
    segments: MAX_BOMBS_V4,
    raw: (s) => s.maxBombs,
    toSeg: (s) => s.maxBombs,
    text: (a, b) => signed(b.maxBombs - a.maxBombs),
  },
  {
    key: 'speed',
    label: 'SPEED',
    segments: 5,
    raw: (s) => s.moveSpeedFx,
    toSeg: (s) => segOf(s.moveSpeedFx, MAX_MOVE_SPEED_FX, 5),
    text: (a, b) => pct(Math.round(((b.moveSpeedFx - a.moveSpeedFx) * 10_000) / Math.max(1, a.moveSpeedFx))),
  },
  {
    key: 'capRate',
    label: 'CAP RATE',
    segments: 5,
    raw: (s) => s.capacitorRateBonusBps,
    toSeg: (s) => segOf(s.capacitorRateBonusBps - MIN_CAPACITOR_BONUS_BPS, MAX_CAPACITOR_BONUS_BPS - MIN_CAPACITOR_BONUS_BPS, 5),
    text: (a, b) => pct(b.capacitorRateBonusBps - a.capacitorRateBonusBps),
  },
  {
    key: 'graze',
    label: 'GRAZE',
    segments: 5,
    raw: (s) => s.grazeRadiusFx,
    toSeg: (s) => segOf(s.grazeRadiusFx, MAX_GRAZE_RADIUS_FX, 5),
    text: (a, b) => signed(Math.round((b.grazeRadiusFx - a.grazeRadiusFx) / 256), ' px'),
  },
  {
    key: 'tractor',
    label: 'MAGNET',
    segments: 5,
    raw: (s) => s.tractorRadiusFx,
    toSeg: (s) => segOf(s.tractorRadiusFx, MAX_TRACTOR_RADIUS_FX, 5),
    text: (a, b) => signed(Math.round((b.tractorRadiusFx - a.tractorRadiusFx) / 256), ' px'),
  },
];

/** Clamped, non-zero stat deltas between two resolved blocks (at most `limit` rows, spec order). */
export function statDeltas(from: Readonly<PilotStatBlock>, to: Readonly<PilotStatBlock>, limit = MAX_STAT_ROWS): StatDeltaView[] {
  const out: StatDeltaView[] = [];
  for (const spec of STAT_SPECS) {
    const diff = spec.raw(to) - spec.raw(from);
    if (diff === 0) continue;
    out.push({
      key: spec.key,
      label: spec.label,
      segments: spec.segments,
      value: Math.max(0, Math.min(spec.segments, spec.toSeg(from))),
      preview: Math.max(0, Math.min(spec.segments, spec.toSeg(to))),
      deltaText: spec.text(from, to),
      sign: diff > 0 ? 1 : -1,
    });
    if (out.length >= limit) break;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Card builders                                                       */
/* ------------------------------------------------------------------ */

// Pilot instructions for cards whose catalog text leads with a stat, a technical term or an
// ambiguous trigger. The simulation catalog and the other surfaces that use it stay unchanged.
const OVERHAUL_ACTIONS: Partial<Record<WeaponUpgradeId, string>> = {
  wu_spread_buckshot_1: 'Focus narrows the fan at any range (+80% up close). Release for the full fan.',
  wu_spread_buckshot_2: 'Choked hits gain +2 pierce, jam foes for 1.5 s and shred 25% armor. Shoves air within 96 px.',
  wu_spread_buckshot_3: 'Focus within 96 px for a ×3 piercing slug. Every 4th focused volley fires a 360 px ×2.5–4 shell.',
  wu_spread_slipstream_1: 'Free fire: strafe leans 35°, climb adds 60% speed and reach. Spears, inner chevrons +1 pierce.',
  wu_spread_slipstream_3: 'Fly faster to widen 6 blades ahead (48–96 px). Moving launches piercing crescents every 0.3 s.',
  wu_spread_flak_1: 'Pellets burst once within 24 px of stage foes or ordnance, hitting air and ground, then fly on.',
  wu_spread_flak_2: 'Bursts leave up to 6 smoke puffs (30 px) that burn, shred armor and slow bullets to 50% (3 slow in 2P).',
  wu_spread_flak_3: 'Pellets plant a 2.5 s flak storm: pulses shrapnel, cuts ordnance, slows bullets to 40%.',
  wu_flame_lance_1: 'Focus widens the flak arc 35%, adds +1 pierce and breaches 35% stage armor inside cap.',
  wu_flame_lance_2: 'Focused hits deal +35% stage damage, shove air back 24 px and jam foes for 0.6 s.',
  wu_flame_lance_3: 'Focused hits deal +75%, fracture kills into 38 px shrapnel and drop 50% slow smoke.',
  wu_flame_napalm_1: 'Moving adds +15% fire rate; strafing leans flak ±18°. Flak wall drops 28 px craters.',
  wu_flame_napalm_2: 'Moving while firing deploys a pulsing flak mine every 1 s (cap 4) that jams ground.',
  wu_flame_napalm_3: 'Drop mines link into a rolling flak curtain that slows enemy bullets to 50%.',
  wu_flame_backdraft_1: 'Pulse a 96 px flak shockwave every 1 s, bursting air and cutting ordnance.',
  wu_flame_backdraft_2: 'Shockwaves pulse every 0.75 s. Cut rockets and missiles reflect at their launcher.',
  wu_flame_backdraft_3: '6 orbiting flak shields intercept ordnance, shred close foes and jam guns.',
  wu_beam_rail_1: 'Focus to merge all lanes into one double-width rail (+40%). Release to cover the flanks.',
  wu_beam_rail_3: 'Hold Focus for 1 s of fire to send a ×4 slug through parts and core armor. Release pauses charging.',
  wu_beam_refr_1: 'Strafe without Focus to bend side beams up to 30° into the turn. The core beam stays straight.',
  wu_flamer_dragon_1: 'Focus fuses flanks into the core out to 360 px (+1 pierce, +40% stage damage).',
  wu_flamer_dragon_2: 'Fused lanes pierce 40% armor (+60% stage damage up close, +40% at 120 px, fading to 260 px).',
  wu_flamer_dragon_3: 'Hold Focus 1 s for a 1.5 s ×3 surge with a furnace wall 112 px ahead. Release pauses charge.',
  wu_flamer_hydra_1: 'Strafe to sweep flanks the other way in a 50% wider arc with +25% flank reach.',
  wu_flamer_hydra_3: 'Orbit 6 cutting fireballs that stream behind you and fire forward embers while moving.',
  wu_flamer_nova_1: 'Bomb for 6 s of full sweep, +50% damage and +1 pierce. Flames also cut ordnance.',
  wu_flamer_nova_2: 'White-Hot kills refill bomb parts 3× (max 1/window). Boss hits also charge bomb parts.',
};

// The next action in each family, indexed by the offered rank (I → II, II → III).
const NEXT_ACTION: Record<WeaponUpgradeFamilyId, readonly [string, string]> = {
  spread_buckshot: ['Jam, shred & +2 pierce', 'Fuse a breaching slug'],
  spread_slipstream: ['Bank shots off walls', 'Orbit cutting blades'],
  spread_flak: ['Slow & shred in flak', 'Unleash a flak storm'],
  flame_lance: ['Shove & jam on Focus', 'Shrapnel & slow smoke'],
  flame_napalm: ['Drop mines on the move', 'Link mines into curtain'],
  flame_backdraft: ['Reflect & pulse faster', 'Orbit six flak shields'],
  beam_rail: ['Jam a held target', 'Pierce core armor'],
  beam_refr: ['Split hits into rays', 'Bounce off walls'],
  beam_arc: ['Drop nodes on kills', 'Link nodes into a web'],
  seeker_vector: ['Strip armor on crossfire', 'Charge a forward volt array'],
  seeker_whip: ['Snap pods forward on brake', 'Graze to overdrive fire rate'],
  seeker_escort: ['Slow shots between pods', 'Orbit wingmate or solo cage'],
  flamer_dragon: ['Pierce armor & ramp damage', 'Charge a flame surge'],
  flamer_hydra: ['Leave a fire trail', 'Orbit six fireballs'],
  flamer_nova: ['Refill bombs on kills', 'Plant a sun with bombs'],
  chakram_sawlance: ['Hover & saw at apex', 'Hurl a grand glaive'],
  chakram_slingshot: ['Stack catch tempo', 'Bank discs off side walls'],
  chakram_aegis: ['Drop slow wake vortices', 'Relay blades or orbit guard'],
};

const MODULE_ACTIONS: Partial<Record<SystemModuleId, string>> = {
  sys_active_afterburner: 'Press Active to dash for 0.2 s. You can still take hits. Recharges in 2 s.',
  sys_active_echo: 'Press Active to drop a decoy for 3 s. It fires your weapon and draws aim. Recharges in 8 s.',
  sys_active_stasis: 'Press Active for a 3 s field slowing bullets to 40% within 56 px (2× graze). Recharges in 5 s.',
  sys_active_hijack: 'Press Active to capture light air within 80 px. It fights for 6 s, then rams. Recharges in 7 s.',
  sys_focus_strafe_rails: 'Focus to lock altitude and strafe at full speed.',
  sys_focus_knife_edge: 'Focus to shrink your graze ring to 8 px. Each graze pays triple.',
  sys_tac_salvage_rig: 'Kill aircraft or heavies to drop cells (×1.5 charge) for anyone. Kills give no direct charge.',
};

export function overhaulCardView(id: WeaponUpgradeId, upgradeMask = 0): OverhaulCardView {
  const def = WEAPON_UPGRADES[id];
  const family = familyBadgeOf(def.weaponId, def.familyIndex);
  return {
    kind: 'overhaul',
    id,
    familyBadge: family,
    rank: def.rank,
    rankNumeral: RANK_NUMERAL[def.rank],
    pips: [def.rank >= 1, def.rank >= 2, def.rank >= 3],
    isCapstone: def.isCapstone,
    title: def.title,
    subtitle: def.subtitle,
    summary: OVERHAUL_ACTIONS[id] ?? def.summary,
    nextRank: def.rank === 3 || upgradeCount(upgradeMask) + 1 >= MAX_OVERHAUL_PICKS
      ? null
      : NEXT_ACTION[def.familyId][def.rank - 1]!,
    primitiveLabel: PRIMITIVE_LABEL[def.primitive],
  };
}

function familyBadgeOf(weaponId: WeaponId, familyIndex: number): string {
  return WEAPON_FAMILIES_BY_WEAPON[weaponId][familyIndex]?.name ?? '';
}

export function soloPairingWarning(modules: readonly SystemModuleId[], mode: RefitMode): string | null {
  if (mode !== 'solo') return null;
  return modules.includes('sys_hull_graze_battery') && modules.includes('sys_tac_salvage_rig')
    ? 'Graze Battery blocks charge from Salvage Rig cells.'
    : null;
}

export function moduleCardView(id: SystemModuleId, pilot: RefitPilotInput, mode: RefitMode = 'solo'): ModuleCardView {
  const def = SYSTEM_MODULES[id];
  const base = pilot.combatStats;
  // An Active card replaces the held Active in place (no SWAP); any other card fills a bay or enters the SWAP.
  const heldActive = isActiveModule(id) ? pilot.modules.findIndex(isActiveModule) : -1;
  const full = heldActive < 0 && pilot.modules.length >= MAX_SYSTEM_MODULES;
  // Full bays: the preview shows the module's own contribution over the bare chassis (SWAP decides the loss).
  const next = heldActive >= 0 ? pilot.modules.map((m, i) => (i === heldActive ? id : m)) : [...pilot.modules, id];
  const after = full ? previewPilotStats(pilot.weaponId, [id]) : previewPilotStats(pilot.weaponId, next);
  const before = full ? previewPilotStats(pilot.weaponId, []) : base;
  const replaced = heldActive >= 0 ? pilot.modules[heldActive] : undefined;
  return {
    kind: 'module',
    id,
    category: def.category,
    categoryBadge: MODULE_CATEGORY_LABEL[def.category],
    title: def.name,
    summary: mode === 'solo' && id === 'sys_hull_graze_battery'
      ? 'Graze for triple charge. Only grazes fill your Capacitor.'
      : MODULE_ACTIONS[id] ?? def.summary,
    stats: statDeltas(before, after),
    replaces: replaced === undefined ? null : SYSTEM_MODULES[replaced].name,
    pairingWarning: soloPairingWarning(next, mode),
  };
}

/** SWAP bay tiles: what replacing bay `i` with `incoming` costs (stat loss + held-resource clamp + pairing). */
export function swapBayViews(pilot: RefitPilotInput, incoming: SystemModuleId, mode: RefitMode = 'solo'): SwapBayView[] {
  const out: SwapBayView[] = [];
  for (let bay = 0; bay < SWAP_BAY_COUNT; bay++) {
    const id = pilot.modules[bay] ?? null;
    if (id === null) {
      out.push({ bay, moduleId: null, title: 'EMPTY', categoryBadge: '—', stats: [], clampWarning: null, pairingWarning: null });
      continue;
    }
    const def = SYSTEM_MODULES[id];
    const next = pilot.modules.map((m, i) => (i === bay ? incoming : m));
    const after = previewPilotStats(pilot.weaponId, next);
    const before = pilot.combatStats;
    out.push({
      bay,
      moduleId: id,
      title: def.name,
      categoryBadge: MODULE_CATEGORY_LABEL[def.category],
      stats: swapBayHeadline(statDeltas(before, after, STAT_SPECS.length)),
      clampWarning: swapClampWarning(pilot, after),
      pairingWarning: soloPairingWarning(next, mode),
    });
  }
  return out;
}

/**
 * The one stat row a SWAP bay tile has room for. The incoming module's gain is identical on every tile, so
 * the tile leads with what replacing *this* bay costs (first negative delta); a bay whose removal costs
 * nothing measurable falls back to the shared gain.
 */
export function swapBayHeadline(deltas: readonly StatDeltaView[]): StatDeltaView[] {
  const loss = deltas.find((d) => d.sign < 0);
  const pick = loss ?? deltas[0];
  return pick === undefined ? [] : [pick];
}

/**
 * Held shields / bombs above the post-SWAP cap are clamped away. Mirrors the sim's `rebaseModuleResources` +
 * `clampPilotResourcesToStats`: `bombs` counts half-charges while Split Charges is fitted, so the loss is counted in
 * half-charges whenever Split Charges is fitted before or after the swap.
 */
export function swapClampWarning(pilot: RefitPilotInput, after: Readonly<PilotStatBlock>): string | null {
  const shields = pilot.shieldCharges ?? 0;
  const lostShield = Math.max(0, shields - after.maxShieldCharges);
  const hadSplit = (pilot.combatStats.systemFlags & SYS_FLAG.SPLIT_CHARGES) !== 0;
  const hasSplit = (after.systemFlags & SYS_FLAG.SPLIT_CHARGES) !== 0;
  const held = pilot.bombs ?? 0;
  const rebased = hasSplit && !hadSplit ? held * 2 : hadSplit && !hasSplit ? held >> 1 : held;
  const kept = Math.min(rebased, hasSplit ? after.maxBombs * 2 : after.maxBombs);
  const halves = hadSplit || hasSplit;
  const lostBombs = halves ? (hadSplit ? held : held * 2) - (hasSplit ? kept : kept * 2) : held - kept;
  const unit = halves ? 'HALF-CHARGE' : 'BOMB';
  if (lostShield > 0 && lostBombs > 0) return `DROPS ${lostShield} SHIELD + ${lostBombs} ${unit}`;
  if (lostShield > 0) return `DROPS ${lostShield} HELD SHIELD`;
  if (lostBombs > 0) return `DROPS ${lostBombs} HELD ${unit}${lostBombs > 1 ? 'S' : ''}`;
  return null;
}

/* ------------------------------------------------------------------ */
/* Pane / pilot / bay builders                                         */
/* ------------------------------------------------------------------ */

export function isBenchedStatus(status: PilotStatus): status is 'SittingOut' | 'Eliminated' {
  return status === 'SittingOut' || status === 'Eliminated';
}

export function isPilotDone(r: PilotRefitState): boolean {
  return r.slotIndex >= r.slotQueue.length;
}

export function buildPilotPane(
  r: PilotRefitState,
  pilot: RefitPilotInput,
  mode: RefitMode = 'solo',
): RefitPaneView {
  if (isBenchedStatus(pilot.status)) return { kind: 'benched', status: pilot.status };
  if (isPilotDone(r)) return { kind: 'ready' };
  const step = r.slotQueue[r.slotIndex]!;
  if (step !== 'overhaul' && r.pendingSwapModuleId !== null) {
    return { kind: 'swap', step, incoming: moduleCardView(r.pendingSwapModuleId, pilot, mode), bays: swapBayViews(pilot, r.pendingSwapModuleId, mode) };
  }
  if (step === 'overhaul') {
    const cards = r.overhaulOptions.slice(0, MAX_REFIT_CARDS).map((id) => overhaulCardView(id, pilot.upgradeMask));
    return { kind: 'cards', step, cards, reroll: null };
  }
  const remaining = Math.max(0, pilot.moduleRerollsRemaining);
  return {
    kind: 'cards',
    step,
    cards: r.moduleOptions.slice(0, MAX_REFIT_CARDS).map((id) => moduleCardView(id, pilot, mode)),
    reroll: { remaining, enabled: remaining > 0, label: `REROLL ×${remaining}` },
  };
}

export function paneNavKey(offer: Pick<RefitOfferState, 'pickIndex'>, r: PilotRefitState, kind: RefitPaneView['kind']): string {
  return `${offer.pickIndex}:${r.slotIndex}:${r.moduleRerollCount}:${r.pendingSwapModuleId ?? '-'}:${kind}`;
}

/** Coarse-pointer viewport class that `touchRefit.css` lays the panes out for (`null` = mouse layout). */
export type RefitTouchGrid = 'narrow' | 'wide' | null;

/** Rendered card / SWAP bay columns, matching `refitBay.css` and `touchRefit.css`. */
export function refitGridCols(mode: RefitMode, cardCount: number, touch: RefitTouchGrid): { readonly cards: number; readonly swap: number } {
  return {
    cards: mode === 'solo' && touch !== 'narrow' ? cardCount : 1,
    swap: touch === null || (touch === 'wide' && mode === 'solo') ? 3 : 2,
  };
}

export function paneNavModel(
  pane: RefitPaneView,
  mode: RefitMode,
  key: string,
  filledBays: number,
  touch: RefitTouchGrid = null,
): PaneNavModel {
  switch (pane.kind) {
    case 'cards':
      return buildCardsPaneNav(pane.cards.length, pane.reroll, refitGridCols(mode, pane.cards.length, touch).cards, key, pane.step === 'overhaul');
    case 'swap':
      return buildSwapPaneNav(filledBays, key, refitGridCols(mode, 0, touch).swap);
    case 'ready':
    case 'benched':
      return buildInertPaneNav(pane.kind, key);
  }
}

function stepperFor(offer: RefitOfferState, pilots: readonly (RefitPilotInput | null)[]): StepperStepView[] {
  const participants: { slot: 'p1' | 'p2'; r: PilotRefitState }[] = [];
  pilots.forEach((p, i) => {
    if (p !== null && !isBenchedStatus(p.status) && offer.pilots[i]!.slotQueue.length > 0) {
      participants.push({ slot: i === 0 ? 'p1' : 'p2', r: offer.pilots[i]! });
    }
  });
  const queue = participants.reduce<RefitSlotKind[]>((q, p) => (p.r.slotQueue.length > q.length ? p.r.slotQueue : q), []);
  return queue.map((kind, i) => {
    const activeFor = participants.filter((p) => p.r.slotIndex === i).map((p) => p.slot);
    const done = participants.length > 0 && participants.every((p) => p.r.slotIndex > i);
    return { kind, number: i + 1, label: STEP_LABEL[kind], state: done ? 'done' : activeFor.length > 0 ? 'active' : 'todo', activeFor };
  });
}

/** Build the full Refit Bay view. `pilots[1] === null` → 1P layout. */
export function buildRefitBayView(
  offer: RefitOfferState,
  pilots: readonly [RefitPilotInput, RefitPilotInput | null],
  localPilot?: 0 | 1,
  touch: RefitTouchGrid = null,
): RefitBayView {
  const mode: RefitMode = pilots[1] === null ? 'solo' : 'coop';
  // Online uses co-op rules and assignments but only the local pilot occupies the dialog.
  const layout = localPilot === undefined ? mode : 'solo';
  const views: RefitPilotView[] = [];
  pilots.forEach((p, i) => {
    if (p === null) return;
    const pilot = i as 0 | 1;
    const r = offer.pilots[pilot];
    const pane = buildPilotPane(r, p, mode);
    const plane = WEAPON_PLANES[p.weaponId];
    views.push({
      pilot,
      slot: pilot === 0 ? 'p1' : 'p2',
      tag: pilot === 0 ? 'P1' : 'P2',
      planeName: plane.displayName.toUpperCase(),
      progress: pane.kind === 'benched' || r.slotQueue.length === 0 ? null : `STEP ${Math.min(r.slotIndex + 1, r.slotQueue.length)}/${r.slotQueue.length}`,
      bays: `BAYS ${Math.min(p.modules.length, MAX_SYSTEM_MODULES)}/${MAX_SYSTEM_MODULES}`,
      pane,
      nav: paneNavModel(pane, layout, paneNavKey(offer, r, pane.kind), p.modules.length, touch),
    });
  });
  const kinds = views.map((v) => v.pane.kind);
  const waiting = mode === 'coop' && kinds.includes('ready') && kinds.some((k) => k === 'cards' || k === 'swap');
  return {
    mode,
    layout,
    title: 'REFIT BAY',
    steps: stepperFor(offer, pilots),
    pilots: views,
    waiting,
    heightPx: computeRefitBayHeightPx({
      mode: layout,
      panes: views.filter((v) => localPilot === undefined || v.pilot === localPilot).map((v) => paneLayoutOf(v.pane)),
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Deterministic pixel height budget                                    */
/* ------------------------------------------------------------------ */

/**
 * Fixed vertical geometry (px). Mirrored 1:1 by `--rb-*` custom properties in `refitBay.css`; every block
 * uses `height`/`flex: none` + `overflow: hidden`, so the rendered modal height equals this computation.
 */
export const REFIT_LAYOUT_PX = {
  /** Modal padding top + bottom (each). */
  modalPad: 12,
  /** Title + inline stepper row. */
  header: 40,
  /** Vertical gap between modal sections. */
  sectionGap: 8,
  /** Pilot pane head (tag, plane, progress, bays). */
  paneHead: 28,
  /** Gap between blocks inside a pane. */
  paneGap: 6,
  /** 2P stacked card height. */
  card2p: 96,
  /** 1P side-by-side card height. */
  card1p: 176,
  /** Gap between stacked cards. */
  cardGap: 6,
  /** Reroll row (Module / Crate steps only). */
  rerollRow: 30,
  /** Inline 2×3 SWAP drawer total height. */
  swapDrawer: 306,
  /** `READY — WAITING` / `BENCHED` banner. */
  banner: 64,
  /** Bottom input prompt line. */
  promptBar: 24,
} as const;

/** Inner SWAP drawer breakdown (sums to `REFIT_LAYOUT_PX.swapDrawer`). */
export const SWAP_DRAWER_PX = {
  pad: 8,
  incoming: 44,
  gap: 6,
  bayTile: 88,
  warn: 18,
  actions: 28,
} as const;

export function swapDrawerHeightPx(): number {
  const d = SWAP_DRAWER_PX;
  // pad · incoming · gap · 2 bay rows (+ row gap) · gap · warning line · gap · Cancel/Skip · pad
  return d.pad + d.incoming + d.gap + (2 * d.bayTile + d.gap) + d.gap + d.warn + d.gap + d.actions + d.pad;
}

export const REFIT_BUDGET_STANDARD_PX = 512;
export const REFIT_BUDGET_HARD_PX = 572;
export const REFIT_MIN_FONT_PX = 11;

export type RefitPaneLayout =
  | { readonly kind: 'cards'; readonly cardCount: number; readonly reroll: boolean }
  | { readonly kind: 'swap' }
  | { readonly kind: 'ready' }
  | { readonly kind: 'benched' };

export interface RefitLayoutInput {
  readonly mode: RefitMode;
  /** One per rendered pilot (1 in 1P, 2 in 2P). Panes sit side-by-side in 2P; the tallest wins. */
  readonly panes: readonly RefitPaneLayout[];
}

export function paneLayoutOf(pane: RefitPaneView): RefitPaneLayout {
  switch (pane.kind) {
    case 'cards':
      return { kind: 'cards', cardCount: pane.cards.length, reroll: pane.reroll !== null };
    case 'swap':
      return { kind: 'swap' };
    case 'ready':
      return { kind: 'ready' };
    case 'benched':
      return { kind: 'benched' };
  }
}

/** Height of one pilot pane body (head included). */
export function paneHeightPx(mode: RefitMode, pane: RefitPaneLayout): number {
  const L = REFIT_LAYOUT_PX;
  const head = L.paneHead + L.paneGap;
  switch (pane.kind) {
    case 'cards': {
      const n = Math.max(0, Math.min(MAX_REFIT_CARDS, pane.cardCount));
      if (n === 0 && !pane.reroll) return head + L.banner;
      // 1P lays cards side-by-side (one row); 2P stacks them (no dead 3rd slot when only 2 are offered).
      const cards = mode === 'solo' ? (n > 0 ? L.card1p : 0) : n * L.card2p + Math.max(0, n - 1) * L.cardGap;
      return head + cards + (pane.reroll ? L.paneGap + L.rerollRow : 0);
    }
    case 'swap':
      return head + L.swapDrawer;
    case 'ready':
    case 'benched':
      return head + L.banner;
  }
}

/** Exact modal height for a layout (`≤ 512 px` standard / `≤ 572 px` hard budget in 2P at 1280×720). */
export function computeRefitBayHeightPx(layout: RefitLayoutInput): number {
  const L = REFIT_LAYOUT_PX;
  const body = layout.panes.reduce((m, p) => Math.max(m, paneHeightPx(layout.mode, p)), 0);
  return 2 * L.modalPad + L.header + L.sectionGap + body + L.sectionGap + L.promptBar;
}
