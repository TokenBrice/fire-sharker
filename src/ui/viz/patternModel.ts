// Fire Sharker v0.7 — pure, deterministic 5-weapon 6-level pattern mini-emitter for `ShotPatternPreview`.
//
// Reads the REAL `WEAPONS` table (+ the run's Overhaul `upgradeMask`, via `WEAPON_UPGRADES` params) and reuses the sim's integer angle LUTs + `fanOffset`,
// so the preview geometry matches the shipped v0.6 emitters (authentic full-fan patterns, zero FOCUS narrowing):
//   - wpn_spread : Flattened full-fan ballistic storm (equal power across every lane; point-blank bosses for full-fan burst)
//   - wpn_flame  : Solar Gold-Orange Shark Torch with per-tier growing hard range wall (170 -> 260 px)
//   - wpn_beam   : Monumental hollow-rail Emerald Prism Laser (6 -> 20 px core + flanking rails)
//   - wpn_seeker : Auto-swarm Volt-Seeker barrage (8-tick outward Macross wing-pod launch bloom + Cruise Seekers + curved contrails)
//   - wpn_flamer : 1989 Fire Shark Flamer (static 0° center core + continuous back-and-forth triangle-wave flanks)
//
// Zero DOM, zero React — unit-tested for reach & kinematic parity across all 5 weapons & 6 levels.
import {
  getWeaponTier,
  type ProjectileEmitterDef,
  type WeaponId,
  type WeaponLevel,
  type WeaponTierDef,
} from '@content/types';
import { WEAPONS } from '@content/weapons';
import {
  UPGRADE_MASK_ALL,
  upgradeForBit,
  type UpgradeFamilyIndex,
  type WeaponUpgradeDef,
  type WeaponUpgradeId,
} from '@content/weaponUpgrades';
import {
  FX_SCALE,
  MAX_WEAPON_LEVEL,
  PLAYFIELD_H_FX,
  PLAYFIELD_H_PX,
  PLAYFIELD_W_PX,
  SHARK_FIRE_MAX_EDGE_FX,
} from '@sim/constants';
import { ANGLE_UP, divTrunc, fanOffset, fxCos, fxMul, fxSin } from '@sim/math/fixed';

/**
 * Deterministic integer remap of a Fire Shark Flamer sweep tick across a period change (e.g. Lv 3
 * `120` → Lv 4 `150`) preserving normalized phase + sweep direction. Mirrors the v0.6 sim helper
 * (the v0.7 sim no longer exports it; the preview keeps its own copy).
 */
export function remapFlamerSweepTick(tick: number, prevPeriod: number, nextPeriod: number): number {
  if (prevPeriod <= 0 || nextPeriod <= 0 || prevPeriod === nextPeriod) return tick;
  const prevPhase = ((tick % prevPeriod) + prevPeriod) % prevPeriod;
  return divTrunc(prevPhase * nextPeriod + (prevPeriod >> 1), prevPeriod) % nextPeriod;
}

// ─────────────────────────────────────────────────────────────────────────────
// Overhaul preview layer: N1 FUSE · N2 ANCHOR · N3 ORBIT · Capstone surges
// ─────────────────────────────────────────────────────────────────────────────

/** Overhaul primitive signature tags shown on Flight Deck / Refit Bay preview cards. */
export type OverhaulTag = 'N1_FUSE' | 'N2_ANCHOR' | 'N3_ORBIT' | 'CAPSTONE';
/** N1 `FUSE` visual variants (burst / airburst / cluster nodes, plume & split fans, MIRV, supernova). */
export type FuseVariant = 'flak_burst' | 'airburst' | 'cluster' | 'plasma_bolt' | 'prism_split' | 'mirv' | 'supernova';
/** N2 `ANCHOR` visual variants (pulsing hazard zones). */
export type AnchorVariant = 'slag' | 'tesla' | 'beacon' | 'flare';
/** N3 `ORBIT` visual variants (ring track + orbiter pips). */
export type OrbitVariant = 'blades' | 'aegis' | 'escort' | 'whirls';
/** Capstone surges with a dedicated full-field signature. */
export type CapstoneSurge = 'sunspear' | 'rail_cannon' | 'dragon_breath' | 'breach_cannon' | 'mirv_circus';

interface CardVisual {
  readonly fuse?: FuseVariant;
  readonly anchor?: AnchorVariant;
  readonly orbit?: OrbitVariant;
  readonly surge?: CapstoneSurge;
}

/**
 * Card → preview signature table. Every `primitive: 'fuse' | 'anchor' | 'orbit'` card maps to the
 * matching N1/N2/N3 signature (checked in `tests/render/overhaulPreview.test.ts`); 5 Capstones carry
 * a dedicated surge (Sunspear lance, Rail Cannon slug, Dragon Breath wall, Breach Cannon cone, MIRV circus).
 */
export const OVERHAUL_CARD_VISUALS: Readonly<Partial<Record<WeaponUpgradeId, CardVisual>>> = {
  wu_spread_flak_1: { fuse: 'flak_burst' },
  wu_spread_flak_2: { fuse: 'airburst' },
  wu_spread_flak_3: { fuse: 'cluster' },
  wu_spread_buckshot_3: { surge: 'breach_cannon' },
  wu_spread_ricochet_3: { orbit: 'blades' },
  wu_flame_napalm_2: { anchor: 'slag' },
  wu_flame_napalm_3: { anchor: 'slag' },
  wu_flame_backdraft_3: { orbit: 'aegis' },
  wu_flame_lance_2: { fuse: 'plasma_bolt' },
  wu_flame_lance_3: { fuse: 'plasma_bolt', surge: 'sunspear' },
  wu_beam_rail_3: { surge: 'rail_cannon' },
  wu_beam_arc_3: { anchor: 'tesla' },
  wu_beam_refr_2: { fuse: 'prism_split' },
  wu_beam_refr_3: { fuse: 'prism_split' },
  wu_seeker_macross_3: { fuse: 'mirv', surge: 'mirv_circus' },
  wu_seeker_breach_3: { anchor: 'beacon' },
  wu_seeker_salvo_3: { orbit: 'escort' },
  wu_flamer_hydra_3: { orbit: 'whirls' },
  wu_flamer_nova_2: { fuse: 'supernova' },
  wu_flamer_nova_3: { fuse: 'supernova', anchor: 'flare' },
  wu_flamer_dragon_3: { surge: 'dragon_breath' },
};

/** The 3 bits (`ranks I..III`) of Overhaul family `familyIndex` inside a `u16` `upgradeMask`. */
export function familyBitsMask(familyIndex: number): number {
  return 0b111 << (familyIndex * 3);
}

export interface OverhaulFamilyPick {
  readonly familyIndex: UpgradeFamilyIndex;
  /** Highest owned rank of the family (Overhaul params are cumulative per rank). */
  readonly card: WeaponUpgradeDef;
}

/** Highest owned card per family, in family order (bits outside `0..8` are ignored). */
export function overhaulFamilyPicks(weaponId: WeaponId, upgradeMask: number): readonly OverhaulFamilyPick[] {
  const mask = upgradeMask & UPGRADE_MASK_ALL;
  const out: OverhaulFamilyPick[] = [];
  for (let fi = 0; fi < 3; fi++) {
    for (let rank = 3; rank >= 1; rank--) {
      const bit = fi * 3 + rank - 1;
      if ((mask & (1 << bit)) === 0) continue;
      const card = upgradeForBit(weaponId, bit);
      if (card !== null) out.push({ familyIndex: fi as UpgradeFamilyIndex, card });
      break;
    }
  }
  return out;
}

/** Preview-only on-hit flourishes derived from owned Overhaul cards (visual approximation). */
export type PreviewBehavior =
  | { readonly kind: 'burn' }
  | { readonly kind: 'splash' }
  | { readonly kind: 'arc' }
  | { readonly kind: 'shrapnel'; readonly count: number; readonly spreadAng: number }
  | { readonly kind: 'pierce'; readonly extraTargets: number };

/**
 * Map an Overhaul `upgradeMask` (bits 0..8) to preview on-hit behaviours for `weaponId`. Reads the highest
 * owned rank per family only (rank params are cumulative); N1 `FUSE` children are drawn by the fuse layer.
 */
export function previewBehaviorsForMask(weaponId: WeaponId, upgradeMask: number): readonly PreviewBehavior[] {
  const out: PreviewBehavior[] = [];
  for (const { card } of overhaulFamilyPicks(weaponId, upgradeMask)) {
    const prm = card.params;
    if ((prm.pierceBonus ?? 0) > 0) out.push({ kind: 'pierce', extraTargets: prm.pierceBonus ?? 0 });
    if ((prm.burnDpsSub ?? 0) > 0) out.push({ kind: 'burn' });
    if ((prm.splashRadiusFx ?? 0) > 0) out.push({ kind: 'splash' });
    if ((prm.arcHops ?? 0) > 0) out.push({ kind: 'arc' });
    if ((prm.childCount ?? 0) > 0 && OVERHAUL_CARD_VISUALS[card.id]?.fuse === undefined) {
      out.push({ kind: 'shrapnel', count: Math.min(5, prm.childCount ?? 0), spreadAng: prm.childSpreadAng ?? 24 });
    }
  }
  return out;
}

export interface FuseSpec {
  readonly variant: FuseVariant;
  readonly familyIndex: number;
  readonly card: WeaponUpgradeDef;
}
export interface AnchorSpec {
  readonly variant: AnchorVariant;
  readonly familyIndex: number;
  readonly card: WeaponUpgradeDef;
  readonly radiusPx: number;
  readonly lifeTicks: number;
  readonly cap: number;
  readonly pulseTicks: number;
  readonly mergePx: number;
  /** Wildfire Furnace burn-leap radius (`0` = none). */
  readonly leapPx: number;
}
export interface OrbitSpec {
  readonly variant: OrbitVariant;
  readonly familyIndex: number;
  readonly card: WeaponUpgradeDef;
  readonly radiusPx: number;
  readonly cap: number;
  /** Angle1024 per tick. */
  readonly angVelAng: number;
}
export interface SurgeSpec {
  readonly surge: CapstoneSurge;
  readonly familyIndex: number;
  readonly card: WeaponUpgradeDef;
}
export interface ExtraLaneSpec {
  readonly familyIndex: number;
  readonly count: number;
  /** Flank offset (Angle1024) when the card defines one (Refraction Prism / Kaleidoscope). */
  readonly flankAng: number;
}

/** Resolved preview geometry of an Overhaul build (pure; zero RNG). */
export interface OverhaulPreviewSpec {
  readonly weaponId: WeaponId;
  readonly mask: number;
  readonly picks: readonly OverhaulFamilyPick[];
  /** Cone width multiplier (`10_000` = unchanged; Jet Lance `5_000`, Breach Cannon `7_800`). */
  readonly coneBps: number;
  /** Projectile speed multiplier (`10_000` = unchanged). */
  readonly speedBps: number;
  /** Family that reshaped the base volley (cone / speed), or `-1`. */
  readonly reshapeFamily: number;
  readonly extraLanes: ExtraLaneSpec | null;
  readonly wallBounces: { readonly familyIndex: number; readonly count: number } | null;
  readonly fuse: FuseSpec | null;
  readonly anchor: AnchorSpec | null;
  readonly orbit: OrbitSpec | null;
  readonly surge: SurgeSpec | null;
}

const BPS = 10_000;
const pxOfFx = (v: number): number => v / FX_SCALE;

/** Resolve the preview-only Overhaul geometry for `weaponId` + `upgradeMask` (mask `0` = identity). */
export function overhaulPreviewSpec(weaponId: WeaponId, upgradeMask: number): OverhaulPreviewSpec {
  const picks = overhaulFamilyPicks(weaponId, upgradeMask);
  let coneBps = BPS;
  let speedBps = BPS;
  let reshapeFamily = -1;
  let extraLanes: ExtraLaneSpec | null = null;
  let wallBounces: OverhaulPreviewSpec['wallBounces'] = null;
  let fuse: FuseSpec | null = null;
  let anchor: AnchorSpec | null = null;
  let orbit: OrbitSpec | null = null;
  let surge: SurgeSpec | null = null;
  for (const { familyIndex, card } of picks) {
    const prm = card.params;
    const vis = OVERHAUL_CARD_VISUALS[card.id];
    if (prm.coneBps !== undefined && prm.coneBps !== BPS) {
      coneBps = prm.coneBps;
      reshapeFamily = familyIndex;
    }
    if (prm.speedBps !== undefined && prm.speedBps !== BPS) {
      speedBps = prm.speedBps;
      reshapeFamily = familyIndex;
    }
    if ((prm.extraProjectiles ?? 0) > 0) {
      extraLanes = { familyIndex, count: prm.extraProjectiles ?? 0, flankAng: prm.flankAng ?? 0 };
    }
    if ((prm.wallBounces ?? 0) > 0) wallBounces = { familyIndex, count: prm.wallBounces ?? 0 };
    if (vis?.fuse !== undefined) fuse = { variant: vis.fuse, familyIndex, card };
    if (vis?.anchor !== undefined) {
      anchor = {
        variant: vis.anchor,
        familyIndex,
        card,
        radiusPx: pxOfFx(prm.anchorRadiusFx ?? 5_120),
        lifeTicks: prm.anchorTicks ?? 60,
        cap: prm.anchorCap ?? 4,
        pulseTicks: Math.max(1, prm.anchorPulseTicks ?? 15),
        mergePx: pxOfFx(prm.mergeRadiusFx ?? 4_096),
        leapPx: vis.anchor === 'slag' ? pxOfFx(prm.secondaryRadiusFx ?? 0) : 0,
      };
    }
    if (vis?.orbit !== undefined) {
      orbit = {
        variant: vis.orbit,
        familyIndex,
        card,
        radiusPx: pxOfFx(prm.orbitRadiusFx ?? 6_144),
        cap: prm.orbitCap ?? 6,
        angVelAng: prm.orbitAngVelAng ?? 12,
      };
    }
    if (vis?.surge !== undefined) surge = { surge: vis.surge, familyIndex, card };
  }
  return {
    weaponId,
    mask: upgradeMask & UPGRADE_MASK_ALL,
    picks,
    coneBps,
    speedBps,
    reshapeFamily,
    extraLanes,
    wallBounces,
    fuse,
    anchor,
    orbit,
    surge,
  };
}

export interface OverhaulSignature {
  readonly tag: OverhaulTag;
  readonly variant: FuseVariant | AnchorVariant | OrbitVariant | CapstoneSurge;
  readonly cardId: WeaponUpgradeId;
  readonly familyIndex: number;
  readonly isCapstone: boolean;
  /** Upper-case card label, e.g. `N1 FUSE · AIRBURST`. */
  readonly label: string;
  /** Compact ≤ 17-char chip label for 180 px preview cards (`≥ 11 px` font), e.g. `N1 AIRBURST`. */
  readonly short: string;
}

const TAG_SHORT: Readonly<Record<OverhaulTag, string>> = { N1_FUSE: 'N1', N2_ANCHOR: 'N2', N3_ORBIT: 'N3', CAPSTONE: 'CAP' };

const TAG_LABEL: Readonly<Record<OverhaulTag, string>> = {
  N1_FUSE: 'N1 FUSE',
  N2_ANCHOR: 'N2 ANCHOR',
  N3_ORBIT: 'N3 ORBIT',
  CAPSTONE: 'CAPSTONE',
};

const VARIANT_LABEL: Readonly<Record<OverhaulSignature['variant'], string>> = {
  flak_burst: 'BURST',
  airburst: 'AIRBURST',
  cluster: 'CLUSTER',
  plasma_bolt: 'PLUME ORB',
  prism_split: 'SPLIT',
  mirv: 'MIRV',
  supernova: 'SUPERNOVA',
  slag: 'SLAG',
  tesla: 'TESLA',
  beacon: 'BEACON',
  flare: 'FLARE',
  blades: 'BLADES',
  aegis: 'AEGIS RING',
  escort: 'ESCORT',
  whirls: 'WHIRLS',
  sunspear: 'SUNSPEAR',
  rail_cannon: 'RAIL CANNON',
  dragon_breath: 'DRAGON BREATH',
  breach_cannon: 'BREACH CANNON',
  mirv_circus: 'MIRV CIRCUS',
};

const signature = (tag: OverhaulTag, variant: OverhaulSignature['variant'], s: { familyIndex: number; card: WeaponUpgradeDef }): OverhaulSignature => ({
  tag,
  variant,
  cardId: s.card.id,
  familyIndex: s.familyIndex,
  isCapstone: s.card.isCapstone,
  label: `${TAG_LABEL[tag]} · ${VARIANT_LABEL[variant]}`,
  short: `${TAG_SHORT[tag]} ${VARIANT_LABEL[variant]}`,
});

/** N1 / N2 / N3 / Capstone signatures carried by a build (ordered N1 → N2 → N3 → CAPSTONE). */
export function overhaulSignatures(weaponId: WeaponId, upgradeMask: number): readonly OverhaulSignature[] {
  const spec = overhaulPreviewSpec(weaponId, upgradeMask);
  const out: OverhaulSignature[] = [];
  if (spec.fuse) out.push(signature('N1_FUSE', spec.fuse.variant, spec.fuse));
  if (spec.anchor) out.push(signature('N2_ANCHOR', spec.anchor.variant, spec.anchor));
  if (spec.orbit) out.push(signature('N3_ORBIT', spec.orbit.variant, spec.orbit));
  if (spec.surge) out.push(signature('CAPSTONE', spec.surge.surge, spec.surge));
  return out;
}

/**
 * Visual feature classes of preview entities. The before/after ghost highlights an entity only when its
 * feature actually differs between the base and preview builds (a rank II → III step that keeps the same
 * lanes never re-highlights them).
 */
export const OVERHAUL_FEATURE = {
  /** Base volley lanes reshaped by an Overhaul (cone / speed / wall bounces). */
  lanes: 1,
  /** Extra Overhaul lanes (outer darts, flank beams, extra micros, ember darts). */
  extra: 2,
  /** N1 `FUSE` orbs, children & detonation nodes. */
  fuse: 4,
  /** N2 `ANCHOR` zones, plants, bolts & leaps. */
  anchor: 8,
  /** N3 `ORBIT` ring track & orbiters. */
  orbit: 16,
  /** Capstone surges (Sunspear, Rail Cannon, Dragon Breath, Breach Cannon band). */
  surge: 32,
  /** On-hit flourishes (shrapnel, splash, arc chains, burns). */
  behavior: 64,
} as const;

const behaviorKey = (weaponId: WeaponId, mask: number): string => JSON.stringify(previewBehaviorsForMask(weaponId, mask));

/** Feature bits whose preview geometry differs between two specs of the same weapon. */
export function overhaulFeatureDiff(base: OverhaulPreviewSpec, prev: OverhaulPreviewSpec): number {
  const F = OVERHAUL_FEATURE;
  let out = 0;
  if (
    base.coneBps !== prev.coneBps ||
    base.speedBps !== prev.speedBps ||
    (base.wallBounces?.count ?? 0) !== (prev.wallBounces?.count ?? 0)
  ) {
    out |= F.lanes;
  }
  if ((base.extraLanes?.count ?? 0) !== (prev.extraLanes?.count ?? 0) || (base.extraLanes?.flankAng ?? 0) !== (prev.extraLanes?.flankAng ?? 0)) {
    out |= F.extra;
  }
  if (base.fuse?.variant !== prev.fuse?.variant || (base.fuse !== null && prev.fuse !== null && base.fuse.card.params.everyNth !== prev.fuse.card.params.everyNth)) {
    out |= F.fuse;
  }
  if (
    base.anchor?.variant !== prev.anchor?.variant ||
    base.anchor?.radiusPx !== prev.anchor?.radiusPx ||
    base.anchor?.leapPx !== prev.anchor?.leapPx
  ) {
    out |= F.anchor;
  }
  if (base.orbit?.variant !== prev.orbit?.variant) out |= F.orbit;
  if (base.surge?.surge !== prev.surge?.surge) out |= F.surge;
  if (behaviorKey(base.weaponId, base.mask) !== behaviorKey(prev.weaponId, prev.mask)) out |= F.behavior;
  return out;
}

export interface OverhaulDelta {
  /** Bits present in `previewMask` but not in `baseMask`. */
  readonly addedMask: number;
  /** `OVERHAUL_FEATURE` bits whose preview geometry changes (drives the before/after highlight). */
  readonly newFeatures: number;
  /** Bit `fi` set when family `fi`'s highest owned rank differs between base and preview. */
  readonly changedFamilies: number;
  /** Preview cards (highest rank per family) whose family changed. */
  readonly addedCards: readonly WeaponUpgradeDef[];
  /** Signatures present in the preview build but not (same tag + variant) in the base build. */
  readonly addedSignatures: readonly OverhaulSignature[];
}

/** Before/after diff of two Overhaul masks for the ghost comparison (`baseMask` → `previewMask`). */
export function overhaulDelta(weaponId: WeaponId, baseMask: number, previewMask: number): OverhaulDelta {
  const base = baseMask & UPGRADE_MASK_ALL;
  const prev = previewMask & UPGRADE_MASK_ALL;
  const basePicks = overhaulFamilyPicks(weaponId, base);
  let changedFamilies = 0;
  const addedCards: WeaponUpgradeDef[] = [];
  for (const pick of overhaulFamilyPicks(weaponId, prev)) {
    const was = basePicks.find((b) => b.familyIndex === pick.familyIndex);
    if (was?.card.id === pick.card.id) continue;
    changedFamilies |= 1 << pick.familyIndex;
    addedCards.push(pick.card);
  }
  const baseSigs = overhaulSignatures(weaponId, base);
  const addedSignatures = overhaulSignatures(weaponId, prev).filter(
    (s) => !baseSigs.some((b) => b.tag === s.tag && b.variant === s.variant),
  );
  const newFeatures = changedFamilies === 0 ? 0 : overhaulFeatureDiff(overhaulPreviewSpec(weaponId, base), overhaulPreviewSpec(weaponId, prev));
  return { addedMask: prev & ~base, newFeatures, changedFamilies, addedCards, addedSignatures };
}

/** Rail Cannon first slug tick (phased so the 76..92-tick long-exposure still catches the slug mid-flight). */
export const RAIL_CANNON_FIRST_TICK = 76;
/** Dragon Breath first surge tick (phased so the furnace wall is live right after the prewarm). */
export const DRAGON_BREATH_FIRST_TICK = 48;
/** Dragon Breath locked-forward tendril half-angle (Angle1024). */
const DRAGON_LOCK_ANG = 10;
/** Orbiters spin up one pip every N ticks until `orbitCap`. */
const ORBIT_SPAWN_TICKS = 6;
const FUSE_CHILD_MAX_AGE = 12;
const DEFAULT_SUB_SHOT_CAP = 24;
/** Breach Cannon close-range surge band (`closeRangeFx` 24_576 = 96 px). */
export const BREACH_SURGE_PX = 96;

export type PreviewLevel = WeaponLevel;
export const PREVIEW_LEVELS: readonly PreviewLevel[] = [1, 2, 3, 4, 5, 6];

/** Preview viewport: 1/3 of the 270×360 playfield → 90×120 logical px (drawn at integer 2×). */
export const PREVIEW_DIV = 3;
export const PREVIEW_W = PLAYFIELD_W_PX / PREVIEW_DIV;
export const PREVIEW_H = PLAYFIELD_H_PX / PREVIEW_DIV;

/** Player muzzle position in playfield px (bottom-centre, typical low hold). */
export const PREVIEW_PLAYER_X = PLAYFIELD_W_PX / 2;
export const PREVIEW_PLAYER_Y = 330;
/** Dummy target row (playfield px) — inside Lv 4–6 Shark Torch's 228–260 px reach. */
export const PREVIEW_TARGET_Y = 108;
export const PREVIEW_TARGET_XS: readonly number[] = [51, 93, 135, 177, 219];
export const PREVIEW_TARGET_R = 9;

/** Matches sim `SEEKER_WING_POD_OFFSET_X_FX = 3_072` (±12 px lateral wing-pod launch). */
const SEEKER_WING_POD_OFFSET_PX = 12;
/** Matches sim `SEEKER_LAUNCH_COAST_TICKS = 8` (0.13 s free outward Macross bloom arc before homing engages). */
export const SEEKER_LAUNCH_COAST_TICKS = 8;
/** Matches sim `SEEKER_BASE_TURN_ANG = 22` (Angle1024/tick). */
export const SEEKER_MAX_TURN_RAD = (22 / 1024) * Math.PI * 2;
/** Matches sim terminal snap `+12 Ang/t` at `age >= 16`. */
const SEEKER_TERMINAL_SNAP_AGE = 16;
const SEEKER_TERMINAL_SNAP_RAD = (12 / 1024) * Math.PI * 2;
const SEEKER_TRAIL_MAX = 8;
const ANGLE_MASK = 1023;

const clampLevel = (level: number): PreviewLevel =>
  level <= 1 ? 1 : level >= MAX_WEAPON_LEVEL ? MAX_WEAPON_LEVEL : (Math.floor(level) as PreviewLevel);

// ─────────────────────────────────────────────────────────────────────────────
// Exact deterministic 1989 Fire Shark Flamer triangle-wave sweep kinematics
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Pure integer constant-speed triangle-wave sweep offset from `ANGLE_UP` (zero resets).
 * Matches `computeFlamerSweepOffsetAng` in `src/sim/systems/weapons.ts` 1:1.
 */
export function computeFlamerSweepOffsetAng(
  tier: WeaponTierDef,
  emitter: ProjectileEmitterDef,
  flamerTick: number,
): number {
  const period = tier.sweepPeriodTicks ?? 0;
  if (period <= 0) return emitter.sweepStartAng ?? 0;
  const half = period >> 1;
  const phase = emitter.sweepPhaseTicks ?? 0;
  const p = (((flamerTick + phase) % period) + period) % period;
  const tri = p < half ? p : period - p; // continuous 0 -> half -> 0
  const a0 = emitter.sweepStartAng ?? 0;
  const a1 = emitter.sweepEndAng ?? a0;
  return a0 + divTrunc(tri * (a1 - a0), Math.max(1, half));
}

// ─────────────────────────────────────────────────────────────────────────────
// Static profile (reach / power / control)
// ─────────────────────────────────────────────────────────────────────────────

export interface WeaponReach {
  /** Max travel in playfield px. */
  readonly px: number;
  /** Integer percent of the 360 px playfield height. */
  readonly pct: number;
}

/**
 * Effective reach: the longest emitter range, clipped by per-tier `hardRangeCapFx`
 * (or weapon-level max reach when `level` is omitted).
 * For `wpn_flame`, stepping Lv 1..6 extends the hard wall from `170 px → 260 px`.
 */
export function weaponReach(id: WeaponId, level?: number): WeaponReach {
  const def = WEAPONS[id];
  let rangeFx = 0;
  let cap = def.hardRangeCapFx ?? 0;
  if (level !== undefined) {
    const tier = getWeaponTier(def, clampLevel(level));
    for (const e of tier.emitters) rangeFx = Math.max(rangeFx, e.rangeFx);
    cap = tier.hardRangeCapFx ?? def.hardRangeCapFx ?? 0;
  } else {
    for (const tier of def.tiers) {
      for (const e of tier.emitters) rangeFx = Math.max(rangeFx, e.rangeFx);
    }
  }
  if (cap > 0) rangeFx = Math.min(rangeFx, cap);
  if (id === 'wpn_flame') rangeFx = Math.min(rangeFx, SHARK_FIRE_MAX_EDGE_FX);
  rangeFx = Math.min(rangeFx, PLAYFIELD_H_FX);
  return { px: Math.round(rangeFx / FX_SCALE), pct: Math.floor((rangeFx * 100) / PLAYFIELD_H_FX) };
}

/** Damage multiplier (0..1) at `distPx` from the muzzle. */
export function falloffAt(id: WeaponId, distPx: number): number {
  const f = WEAPONS[id].falloff;
  const d = distPx * FX_SCALE;
  if (d <= f.nearFx || f.farFx <= f.nearFx) return 1;
  const far = f.farBps / 10_000;
  if (d >= f.farFx) return far;
  return 1 + ((far - 1) * (d - f.nearFx)) / (f.farFx - f.nearFx);
}

interface ShotRay {
  readonly offsetPx: number;
  /** Lateral px gained per forward px (for sweeping Flamer sides, uses outer sweep ceiling). */
  readonly slope: number;
  readonly radiusPx: number;
  readonly damageSub: number;
  readonly pierce: number;
  readonly homing: boolean;
  readonly isFlamerSweep: boolean;
}

function raysOf(id: WeaponId, level: number): readonly ShotRay[] {
  const tier = getWeaponTier(WEAPONS[id], clampLevel(level));
  const out: ShotRay[] = [];
  tier.emitters.forEach((e) => {
    const homing = id === 'wpn_seeker';
    const sweepSide = e.sweepSide ?? 0;
    const isFlamerSweep = id === 'wpn_flamer' && sweepSide !== 0;
    for (let i = 0; i < e.count; i++) {
      const ang = isFlamerSweep
        ? (ANGLE_UP + sweepSide * (e.sweepEndAng ?? e.sweepStartAng ?? 0)) & ANGLE_MASK
        : (ANGLE_UP + fanOffset(e.spreadAng, e.count, i)) & ANGLE_MASK;
      const vx = fxMul(fxCos(ang), e.speedFx);
      const vy = fxMul(fxSin(ang), e.speedFx);
      out.push({
        offsetPx: (e.offsetXFx ?? 0) / FX_SCALE,
        slope: vy === 0 ? 0 : vx / -vy,
        radiusPx: e.hitboxRadiusFx / FX_SCALE,
        damageSub: e.damageSub,
        pierce: e.pierce,
        homing,
        isFlamerSweep,
      });
    }
  });
  return out;
}

const POWER_PROBE_PX = 96;
/** Classic Toaplan point-blank probe for flattened `wpn_spread` (full-fan burst up close). */
const SPREAD_POINT_BLANK_PROBE_PX = 48;
const POWER_TARGET_HALF_W = 14;
const CONTROL_PROBE_PX = 168;

/** Single-target DPS into one mid-close heavy target (HP/s, falloff applied; point-blank for Spread). */
export function powerScore(id: WeaponId, level: number): number {
  const lv = clampLevel(level);
  const tier = getWeaponTier(WEAPONS[id], lv);
  const reach = weaponReach(id, lv).px;
  const probePx = id === 'wpn_spread' ? SPREAD_POINT_BLANK_PROBE_PX : POWER_PROBE_PX;
  if (probePx > reach) return 0;
  let sub = 0;
  for (const r of raysOf(id, lv)) {
    if (r.isFlamerSweep) {
      // Sweeping flank tendrils periodically cross the central boss corridor (~28% duty cycle).
      sub += r.damageSub * 0.28;
      continue;
    }
    const lateral = r.offsetPx + r.slope * probePx;
    if (r.homing || Math.abs(lateral) <= POWER_TARGET_HALF_W + r.radiusPx) {
      sub += r.damageSub;
    }
  }
  return (sub * falloffAt(id, probePx) * 60) / Math.max(1, tier.cooldownTicks) / 100;
}

/** Crowd control: swath width at mid-screen × reach share × pierce/homing bonus (dimensionless). */
export function controlScore(id: WeaponId, level: number): number {
  const lv = clampLevel(level);
  const rays = raysOf(id, lv);
  if (rays.length === 0) return 0;
  const reach = weaponReach(id, lv);
  const d = Math.min(CONTROL_PROBE_PX, reach.px);
  let lo = Infinity;
  let hi = -Infinity;
  let pierce = 0;
  let homingCount = 0;
  for (const r of rays) {
    const x = r.offsetPx + r.slope * d;
    lo = Math.min(lo, x - r.radiusPx);
    hi = Math.max(hi, x + r.radiusPx);
    pierce += r.pierce;
    if (r.homing) homingCount += 1;
  }
  const width = Math.min(PLAYFIELD_W_PX, hi - lo);
  const homingBoost = homingCount > 0 ? 1.15 : 1;
  return width * (reach.pct / 100) * (1 + (0.6 * pierce) / rays.length) * homingBoost;
}

const ALL_WEAPONS: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'];

function maxOver(fn: (id: WeaponId, level: number) => number): number {
  let m = 0;
  for (const id of ALL_WEAPONS) for (const lv of PREVIEW_LEVELS) m = Math.max(m, fn(id, lv));
  return m;
}

let maxPower: number | null = null;
let maxControl: number | null = null;

const toBars = (v: number, max: number): number => (max <= 0 ? 1 : Math.max(1, Math.min(5, Math.round((v / max) * 5))));

export interface WeaponProfile {
  readonly weaponId: WeaponId;
  readonly level: PreviewLevel;
  readonly reach: WeaponReach;
  /** 1..5 segment bars. */
  readonly reachBars: number;
  readonly powerBars: number;
  readonly controlBars: number;
  readonly streams: number;
}

/** Normalized 1..5 REACH / POWER / CONTROL bars (relative to the strongest Lv 6 weapon). */
export function weaponProfile(id: WeaponId, level: number): WeaponProfile {
  maxPower ??= maxOver(powerScore);
  maxControl ??= maxOver(controlScore);
  const lv = clampLevel(level);
  const reach = weaponReach(id, lv);
  return {
    weaponId: id,
    level: lv,
    reach,
    reachBars: Math.max(1, Math.min(5, Math.round(reach.pct / 20))),
    powerBars: toBars(powerScore(id, lv), maxPower),
    controlBars: toBars(controlScore(id, lv), maxControl),
    streams: raysOf(id, lv).length,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Looping mini-emitter
// ─────────────────────────────────────────────────────────────────────────────

export type PreviewShotKind =
  | 'spread_spear'
  | 'spread_chevron'
  | 'spread_crescent'
  | 'flame'
  | 'beam'
  | 'seeker_homing'
  | 'seeker_cruise'
  | 'flamer_core'
  | 'flamer_sweep'
  | 'shrapnel'
  /** N1 `FUSE` child (flak shard / split ray / plume / MIRV / supernova fragment; `genDepth = 1`, never re-fuses). */
  | 'fuse_child'
  /** N1 `FUSE` primary orb (Plasma Bolt / Supernova Crown) carrying a blinking fuse pip. */
  | 'fuse_orb'
  /** Rail Cannon Capstone supersonic lance slug (28 px/tick). */
  | 'rail_slug'
  /** Extra Overhaul lane dart (Wide Sweep outer darts / Hydra ember darts). */
  | 'overhaul_dart';

export interface TrailPoint {
  readonly x: number;
  readonly y: number;
}

export interface PreviewShot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  readonly speed: number;
  age: number;
  readonly maxAge: number;
  readonly radius: number;
  readonly kind: PreviewShotKind;
  /** Emitter index (0 = centre / heaviest lane). */
  readonly lane: number;
  /** Emitter shotClass (spread 1=spear/2=chevron/3=crescent, beam 1=core/2=rail/3=wing, seeker 3=cruise). */
  readonly shotClass: number;
  /** Fire Shark Flamer tendril index (0..5), or -1 for other weapons. */
  readonly tendrilIdx: number;
  /** Fire Shark Flamer sweep side (-1 = port, 0 = static 0° center, +1 = starboard). */
  readonly sweepSide: -1 | 0 | 1;
  pierce: number;
  readonly homingTargetIdx: number;
  /** Recent positions for seeker curved vapor contrails. */
  readonly trail: TrailPoint[];
  readonly hit: Set<number>;
  /** Overhaul family (`0..2`) that produced / reshaped this shot, or `-1` for the base volley. */
  readonly family: number;
  /** `OVERHAUL_FEATURE` class of this shot (base lanes are `lanes`). */
  readonly feature: number;
  /** N1 fuse already triggered (airburst primaries keep flying; children never re-fuse). */
  fused: boolean;
  /** Remaining side-wall bounces (Ricochet family). */
  bounces: number;
  /** Seeker Cruise / breach warhead carrier (MIRV split & Breach Beacon source). */
  readonly carrier: boolean;
}

export type PreviewSparkKind =
  | 'hit'
  | 'splash'
  | 'arc'
  | 'burn'
  | 'flamer_boil'
  /** N1 fuse detonation node (burst star). */
  | 'fuse_pop'
  /** N1 timed cluster blast ring. */
  | 'cluster_blast'
  /** N1 range-end plume ring (Plasma Bolt / Supernova). */
  | 'plume'
  /** N2 anchor plant flash. */
  | 'anchor_plant'
  /** N2 Tesla pylon bolt (`x,y` → `x2,y2`). */
  | 'tesla'
  /** N2 Wildfire burn leap (`x,y` → `x2,y2`). */
  | 'leap';

export interface PreviewSpark {
  readonly x: number;
  readonly y: number;
  readonly x2: number;
  readonly y2: number;
  age: number;
  readonly kind: PreviewSparkKind;
  /** Overhaul family that produced the spark (`-1` = base hit). */
  readonly family?: number;
  /** `OVERHAUL_FEATURE` class of the spark (inherits the shot's feature for hits). */
  readonly feature?: number;
  /** Ring radius (playfield px) for blast / plume sparks. */
  readonly r?: number;
}

export interface PreviewTarget {
  readonly x: number;
  readonly y: number;
  flash: number;
  burn: number;
}

/** N2 `ANCHOR` hazard planted on the preview field. */
export interface PreviewAnchor {
  x: number;
  y: number;
  readonly r: number;
  age: number;
  life: number;
  readonly variant: AnchorVariant;
  readonly family: number;
}

/** N3 `ORBIT` satellite position (playfield px) + its Angle1024 phase. */
export interface PreviewOrbiter {
  readonly x: number;
  readonly y: number;
  readonly ang: number;
}

export interface PatternSimConfig {
  readonly weaponId: WeaponId;
  readonly level: number;
  /** Owned Overhaul bits (`0..0x1ff`); drives preview-only N1/N2/N3/Capstone signatures & on-hit flourishes. */
  readonly upgradeMask?: number;
  /** Optional starting sweep tick for `wpn_flamer` so tier rebuilds preserve continuous triangle-wave phase. */
  readonly initialFlamerTick?: number;
}

/**
 * Compute the `initialFlamerTick` needed so advancing a fresh `wpn_flamer` `PatternSim` by
 * `prewarmTicks` lands on `targetFlamerTick` (remapped via `remapFlamerSweepTick` when
 * transitioning between tiers with different `sweepPeriodTicks`, e.g. Lv 3 `120` → Lv 4 `150`)
 * with zero phase discontinuity across tier changes.
 */
export function flamerInitialTickForPrewarm(
  level: number,
  targetFlamerTick: number,
  prewarmTicks: number,
  prevLevel?: number,
): number {
  const nextTier = getWeaponTier(WEAPONS.wpn_flamer, clampLevel(level));
  const prevPeriod =
    prevLevel !== undefined ? (getWeaponTier(WEAPONS.wpn_flamer, clampLevel(prevLevel)).sweepPeriodTicks ?? 0) : 0;
  const nextPeriod = nextTier.sweepPeriodTicks ?? 0;
  const alignedTargetTick =
    prevPeriod > 0 && nextPeriod > 0 && prevPeriod !== nextPeriod
      ? remapFlamerSweepTick(targetFlamerTick, prevPeriod, nextPeriod)
      : targetFlamerTick;
  const cooldown = Math.max(1, nextTier.cooldownTicks);
  const volleys = Math.ceil(Math.max(0, prewarmTicks) / cooldown);
  return alignedTargetTick - volleys * cooldown;
}

export const SPARK_LIFE = 10;
const OFFSCREEN_PAD = 12;

function normalizeAngleDiff(diff: number): number {
  let d = diff;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Angle1024 heading of a velocity vector. */
const headingAng = (vx: number, vy: number): number =>
  Math.round((Math.atan2(vy, vx) * 1024) / (Math.PI * 2)) & ANGLE_MASK;

export class PatternSim {
  readonly weaponId: WeaponId;
  readonly level: PreviewLevel;
  readonly reach: WeaponReach;
  /** Per-tier hard range wall in px (`0` = no hard wall; `wpn_flame` grows 170 -> 260 px). */
  readonly hardRangeCapPx: number;
  /** Resolved Overhaul preview geometry (identity for `upgradeMask = 0`). */
  readonly spec: OverhaulPreviewSpec;
  readonly shots: PreviewShot[] = [];
  readonly sparks: PreviewSpark[] = [];
  readonly targets: PreviewTarget[];
  /** Live N2 anchors (≤ `spec.anchor.cap`). */
  readonly anchors: PreviewAnchor[] = [];
  /** Spun-up N3 orbiter count (ramps to `spec.orbit.cap`). */
  orbitCount = 0;
  tick = 0;
  private _flamerTick = 0;
  private seekerTargetCursor = 0;
  private volleyCount = 0;
  private seekerLaunches = 0;
  private beamHits = 0;
  private carrierHits = 0;
  private readonly tier: WeaponTierDef;
  private readonly emitters: readonly ProjectileEmitterDef[];
  private readonly cooldown: number;
  private readonly behaviors: readonly PreviewBehavior[];
  private readonly extraPierce: number;
  /** Lane dropped by Sunspear (`nozzlePairDelta: -1` → widest outer nozzle pair), or `-1`. */
  private readonly droppedLane: number;
  /** Tier has a dedicated Cruise emitter (`shotClass 3`); otherwise every 4th micro is the carrier. */
  private readonly hasCruiseLane: boolean;

  /** Current monotonic Fire Shark Flamer sweep tick (advances by `cooldown` per volley). */
  get flamerTick(): number {
    return this._flamerTick;
  }

  constructor(cfg: PatternSimConfig) {
    this.weaponId = cfg.weaponId;
    this.level = clampLevel(cfg.level);
    const def = WEAPONS[cfg.weaponId];
    this.tier = getWeaponTier(def, this.level);
    this.emitters = this.tier.emitters;
    this.cooldown = Math.max(1, this.tier.cooldownTicks);
    this._flamerTick = cfg.weaponId === 'wpn_flamer' && cfg.initialFlamerTick !== undefined ? cfg.initialFlamerTick : 0;
    this.spec = overhaulPreviewSpec(cfg.weaponId, cfg.upgradeMask ?? 0);
    this.behaviors = previewBehaviorsForMask(cfg.weaponId, cfg.upgradeMask ?? 0);
    let extra = 0;
    for (const b of this.behaviors) if (b.kind === 'pierce') extra += b.extraTargets;
    this.extraPierce = extra;
    const tierCapFx = this.tier.hardRangeCapFx ?? def.hardRangeCapFx ?? 0;
    this.hardRangeCapPx = tierCapFx > 0 ? Math.round(tierCapFx / FX_SCALE) : 0;
    this.reach = weaponReach(cfg.weaponId, this.level);
    this.targets = PREVIEW_TARGET_XS.map((x) => ({ x, y: PREVIEW_TARGET_Y, flash: 0, burn: 0 }));
    let dropped = -1;
    if (this.spec.surge?.surge === 'sunspear' && (this.spec.surge.card.params.nozzlePairDelta ?? 0) < 0) {
      let widest = 0;
      this.emitters.forEach((e, lane) => {
        if (e.count === 2 && e.spreadAng > widest) {
          widest = e.spreadAng;
          dropped = lane;
        }
      });
    }
    this.droppedLane = dropped;
    this.hasCruiseLane = this.emitters.some((e) => (e.shotClass ?? 0) === 3);
  }

  /** Sunspear Capstone: full-screen piercing center lance is live. */
  get sunspear(): boolean {
    return this.spec.surge?.surge === 'sunspear';
  }

  /** Dragon Breath Capstone: every `periodTicks` all tendrils lock forward for `durationTicks`. */
  get surgeActive(): boolean {
    const sg = this.spec.surge;
    if (sg?.surge !== 'dragon_breath' || this.tick < DRAGON_BREATH_FIRST_TICK) return false;
    const period = Math.max(1, sg.card.params.periodTicks ?? 300);
    return (this.tick - DRAGON_BREATH_FIRST_TICK) % period < (sg.card.params.durationTicks ?? 72);
  }

  /** Rail Cannon charge glint `0..1` over the 18 ticks before each slug (0 when idle / not owned). */
  get railCharge(): number {
    const sg = this.spec.surge;
    if (sg?.surge !== 'rail_cannon') return 0;
    const period = Math.max(1, sg.card.params.periodTicks ?? 90);
    const until = this.tick < RAIL_CANNON_FIRST_TICK ? RAIL_CANNON_FIRST_TICK - this.tick : (period - ((this.tick - RAIL_CANNON_FIRST_TICK) % period)) % period;
    return until > 0 && until <= 18 ? 1 - until / 18 : 0;
  }

  /** N3 orbiter positions around the muzzle-row ship (playfield px). */
  orbiters(): readonly PreviewOrbiter[] {
    const o = this.spec.orbit;
    if (o === null || this.orbitCount <= 0) return [];
    const out: PreviewOrbiter[] = [];
    const step = Math.trunc(1024 / Math.max(1, o.cap));
    for (let k = 0; k < this.orbitCount; k++) {
      const ang = (this.tick * o.angVelAng + k * step) & ANGLE_MASK;
      out.push({
        x: PREVIEW_PLAYER_X + (fxCos(ang) * o.radiusPx) / FX_SCALE,
        y: PREVIEW_PLAYER_Y + (fxSin(ang) * o.radiusPx) / FX_SCALE,
        ang,
      });
    }
    return out;
  }

  /** Advance one 60 Hz tick. */
  step(): void {
    if (this.tick % this.cooldown === 0) this.fire();
    this.fireRailCannon();
    this.tick++;

    const orbit = this.spec.orbit;
    if (orbit !== null && this.orbitCount < orbit.cap && this.tick % ORBIT_SPAWN_TICKS === 0) this.orbitCount++;

    for (const t of this.targets) {
      if (t.flash > 0) t.flash--;
      if (t.burn > 0) t.burn--;
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i]!;
      sp.age++;
      if (sp.age >= SPARK_LIFE) this.sparks.splice(i, 1);
    }
    this.stepAnchors();

    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]!;
      const isSeeker = s.kind === 'seeker_homing' || s.kind === 'seeker_cruise';
      if (isSeeker) {
        s.trail.push({ x: s.x, y: s.y });
        if (s.trail.length > SEEKER_TRAIL_MAX) s.trail.shift();
        // v0.6 Macross launch bloom: coast freely along wing-pod launch angle for 8t before homing engages.
        if (s.age >= SEEKER_LAUNCH_COAST_TICKS && s.homingTargetIdx >= 0) {
          const target = this.targets[s.homingTargetIdx];
          if (target !== undefined && !s.hit.has(s.homingTargetIdx)) {
            const curAng = Math.atan2(s.vy, s.vx);
            const wantAng = Math.atan2(target.y - s.y, target.x - s.x);
            const delta = normalizeAngleDiff(wantAng - curAng);
            const turnLimit =
              SEEKER_MAX_TURN_RAD + (s.age >= SEEKER_TERMINAL_SNAP_AGE ? SEEKER_TERMINAL_SNAP_RAD : 0);
            const stepAng = Math.max(-turnLimit, Math.min(turnLimit, delta));
            const nextAng = curAng + stepAng;
            s.vx = Math.cos(nextAng) * s.speed;
            s.vy = Math.sin(nextAng) * s.speed;
          }
        }
      } else if (s.kind === 'rail_slug') {
        s.trail.push({ x: s.x, y: s.y });
        if (s.trail.length > 3) s.trail.shift();
      }
      s.x += s.vx;
      s.y += s.vy;
      s.age++;
      if (s.bounces > 0 && (s.x < 0 || s.x > PLAYFIELD_W_PX)) {
        // Ricochet: bank off the side wall.
        s.x = s.x < 0 ? -s.x : 2 * PLAYFIELD_W_PX - s.x;
        s.vx = -s.vx;
        s.bounces--;
      }
      const exempt = s.kind === 'fuse_orb' || s.kind === 'rail_slug' || s.kind === 'fuse_child';
      const rangeEnd =
        s.age > s.maxAge || (!exempt && this.hardRangeCapPx > 0 && PREVIEW_PLAYER_Y - s.y > this.hardRangeCapPx);
      let dead =
        rangeEnd ||
        s.y < -OFFSCREEN_PAD ||
        s.x < -OFFSCREEN_PAD ||
        s.x > PLAYFIELD_W_PX + OFFSCREEN_PAD;
      if (!dead) dead = this.stepFuse(s);
      if (!dead) dead = this.collide(s);
      else if (rangeEnd) this.onRangeEnd(s);
      if (dead) this.shots.splice(i, 1);
    }
  }

  /** Run `n` ticks. */
  advance(n: number): this {
    for (let i = 0; i < n; i++) this.step();
    return this;
  }

  private fire(): void {
    const flamerTickForVolley = this._flamerTick;
    const capFx = this.hardRangeCapPx > 0 ? this.hardRangeCapPx * FX_SCALE : 0;
    const spec = this.spec;
    const volley = this.volleyCount++;
    const dragonLock = this.surgeActive;
    const bounces = spec.wallBounces?.count ?? 0;
    const bounceFamily = spec.wallBounces?.familyIndex ?? -1;

    this.emitters.forEach((e, lane) => {
      if (lane === this.droppedLane) return;
      const speedFx = spec.speedBps === BPS ? e.speedFx : divTrunc(e.speedFx * spec.speedBps, BPS);
      const spreadAng = spec.coneBps === BPS ? e.spreadAng : divTrunc(e.spreadAng * spec.coneBps, BPS);
      const effectiveRangeFx = capFx > 0 ? Math.min(e.rangeFx, capFx) : e.rangeFx;
      const maxAge = Math.max(1, Math.trunc(effectiveRangeFx / Math.max(1, speedFx)));
      const speedPx = speedFx / FX_SCALE;
      const halfCount = e.count >> 1;
      const sweepSide: -1 | 0 | 1 = e.sweepSide ?? 0;
      const radiusPx = e.hitboxRadiusFx / FX_SCALE;

      for (let i = 0; i < e.count; i++) {
        let ang: number;
        let kind: PreviewShotKind;
        let homingTargetIdx = -1;
        let tendrilIdx = -1;
        let carrier = false;
        const shotClass = e.shotClass ?? 0;

        if (this.weaponId === 'wpn_spread') {
          ang = (ANGLE_UP + fanOffset(spreadAng, e.count, i)) & ANGLE_MASK;
          // Match sim & renderer shotClass mapping: 1 = Heavy Spear, 2 = Razor Chevron, 3 = Horizon Crescent.
          kind =
            shotClass === 1
              ? 'spread_spear'
              : shotClass === 3
                ? 'spread_crescent'
                : 'spread_chevron';
        } else if (this.weaponId === 'wpn_flame') {
          ang = (ANGLE_UP + fanOffset(spreadAng, e.count, i)) & ANGLE_MASK;
          kind = 'flame';
        } else if (this.weaponId === 'wpn_beam') {
          ang = (ANGLE_UP + fanOffset(spreadAng, e.count, i)) & ANGLE_MASK;
          kind = 'beam';
        } else if (this.weaponId === 'wpn_seeker') {
          ang = (ANGLE_UP + fanOffset(spreadAng, e.count, i)) & ANGLE_MASK;
          kind = shotClass === 3 ? 'seeker_cruise' : 'seeker_homing';
          homingTargetIdx = this.seekerTargetCursor % this.targets.length;
          this.seekerTargetCursor++;
          carrier = shotClass === 3 || (!this.hasCruiseLane && this.seekerLaunches % 4 === 3);
          this.seekerLaunches++;
        } else {
          // 1989 Fire Shark Flamer: static 0° center core + continuous back-and-forth side sweeps (zero resets!)
          tendrilIdx = e.tendrilIdx ?? lane;
          if (sweepSide === 0) {
            ang = ANGLE_UP;
            kind = 'flamer_core';
          } else {
            // Dragon Breath Capstone: every flank tendril locks forward into one surging furnace wall.
            const offAng = dragonLock ? DRAGON_LOCK_ANG : computeFlamerSweepOffsetAng(this.tier, e, flamerTickForVolley);
            ang = (ANGLE_UP + sweepSide * offAng) & ANGLE_MASK;
            kind = 'flamer_sweep';
          }
        }

        const launchOffsetPx =
          this.weaponId === 'wpn_seeker' && e.count >= 2
            ? i < halfCount
              ? -SEEKER_WING_POD_OFFSET_PX
              : SEEKER_WING_POD_OFFSET_PX
            : (e.offsetXFx ?? 0) / FX_SCALE;

        const x = PREVIEW_PLAYER_X + launchOffsetPx;
        const y = PREVIEW_PLAYER_Y - e.muzzleOffsetFx / FX_SCALE;
        const family =
          dragonLock && kind === 'flamer_sweep'
            ? (spec.surge?.familyIndex ?? -1)
            : bounces > 0 && this.weaponId === 'wpn_spread'
              ? bounceFamily
              : spec.reshapeFamily;

        this.shots.push({
          x,
          y,
          vx: fxMul(fxCos(ang), speedFx) / FX_SCALE,
          vy: fxMul(fxSin(ang), speedFx) / FX_SCALE,
          speed: speedPx,
          age: 0,
          maxAge,
          radius: radiusPx,
          kind,
          lane,
          shotClass,
          tendrilIdx,
          sweepSide,
          pierce: e.pierce + this.extraPierce,
          homingTargetIdx,
          trail: [],
          hit: new Set<number>(),
          family,
          feature: dragonLock && kind === 'flamer_sweep' ? OVERHAUL_FEATURE.surge : OVERHAUL_FEATURE.lanes,
          fused: false,
          bounces: this.weaponId === 'wpn_spread' ? bounces : 0,
          carrier,
        });
      }
    });

    this.fireExtraLanes();
    this.fireFuseOrb(volley);
    if (this.sunspear) {
      // Full-screen piercing lance: every volley scorches every target inside the center column.
      for (const t of this.targets) {
        if (Math.abs(t.x - PREVIEW_PLAYER_X) > PREVIEW_TARGET_R + 3) continue;
        t.flash = 4;
        this.sparks.push({
          x: t.x,
          y: t.y + PREVIEW_TARGET_R,
          x2: t.x,
          y2: t.y,
          age: 0,
          kind: 'hit',
          family: this.spec.surge?.familyIndex ?? -1,
          feature: OVERHAUL_FEATURE.surge,
        });
      }
    }

    if (this.weaponId === 'wpn_flamer') {
      this._flamerTick += this.cooldown;
    }
  }

  private baseShot(
    over: Pick<PreviewShot, 'x' | 'y' | 'vx' | 'vy' | 'speed' | 'maxAge' | 'radius' | 'kind' | 'family' | 'feature'> &
      Partial<Pick<PreviewShot, 'pierce' | 'homingTargetIdx' | 'shotClass' | 'carrier' | 'hit' | 'fused'>>,
  ): PreviewShot {
    return {
      age: 0,
      lane: 98,
      shotClass: 0,
      tendrilIdx: -1,
      sweepSide: 0,
      pierce: 0,
      homingTargetIdx: -1,
      trail: [],
      hit: new Set<number>(),
      fused: false,
      bounces: 0,
      carrier: false,
      ...over,
    };
  }

  /** Extra Overhaul lanes: Wide Sweep outer darts, Refraction flank beams, Overlock micros, Hydra ember darts. */
  private fireExtraLanes(): void {
    const ex = this.spec.extraLanes;
    if (ex === null) return;
    const e0 = this.emitters[0];
    if (e0 === undefined) return;
    const speedFx = this.spec.speedBps === BPS ? e0.speedFx : divTrunc(e0.speedFx * this.spec.speedBps, BPS);
    const speedPx = speedFx / FX_SCALE;
    let widest = 0;
    for (const e of this.emitters) widest = Math.max(widest, divTrunc(e.spreadAng * this.spec.coneBps, BPS));
    for (let k = 0; k < Math.min(4, ex.count); k++) {
      const side = k % 2 === 0 ? -1 : 1;
      let off: number;
      let kind: PreviewShotKind = 'overhaul_dart';
      let shotClass = 0;
      let homingTargetIdx = -1;
      let x = PREVIEW_PLAYER_X;
      if (this.weaponId === 'wpn_beam') {
        off = ex.flankAng > 0 ? ex.flankAng : 20;
        kind = 'beam';
        shotClass = 2;
      } else if (this.weaponId === 'wpn_seeker') {
        off = 40;
        kind = 'seeker_homing';
        homingTargetIdx = this.seekerTargetCursor % this.targets.length;
        this.seekerTargetCursor++;
        this.seekerLaunches++;
        x += side * SEEKER_WING_POD_OFFSET_PX;
      } else if (this.weaponId === 'wpn_flamer') {
        off = 48;
      } else {
        off = (widest >> 1) + 20;
      }
      const ang = (ANGLE_UP + side * off) & ANGLE_MASK;
      const rangeFx = Math.min(e0.rangeFx, this.hardRangeCapPx > 0 ? this.hardRangeCapPx * FX_SCALE : e0.rangeFx);
      this.shots.push(
        this.baseShot({
          x,
          y: PREVIEW_PLAYER_Y - e0.muzzleOffsetFx / FX_SCALE,
          vx: fxMul(fxCos(ang), speedFx) / FX_SCALE,
          vy: fxMul(fxSin(ang), speedFx) / FX_SCALE,
          speed: speedPx,
          maxAge: Math.max(1, Math.trunc(rangeFx / Math.max(1, speedFx))),
          radius: kind === 'beam' ? 3 : Math.max(1, e0.hitboxRadiusFx / FX_SCALE - 1),
          kind,
          family: ex.familyIndex,
          feature: OVERHAUL_FEATURE.extra,
          shotClass,
          homingTargetIdx,
          pierce: e0.pierce,
        }),
      );
    }
  }

  /** N1 fuse orbs: Plasma Bolt (every 4th volley, bursts at 290 px) & Supernova Crown (every 8th / 6th volley). */
  private fireFuseOrb(volley: number): void {
    const fz = this.spec.fuse;
    if (fz === null || (fz.variant !== 'plasma_bolt' && fz.variant !== 'supernova')) return;
    const prm = fz.card.params;
    const nth = Math.max(1, prm.everyNth ?? 4);
    if (volley % nth !== nth - 1) return;
    const e0 = this.emitters[0];
    if (e0 === undefined) return;
    const speedFx = this.spec.speedBps === BPS ? e0.speedFx : divTrunc(e0.speedFx * this.spec.speedBps, BPS);
    const maxAge =
      fz.variant === 'plasma_bolt'
        ? Math.max(1, Math.trunc((prm.rangeFx ?? 74_240) / Math.max(1, speedFx)))
        : Math.max(1, prm.fuseTicks ?? 22);
    this.shots.push(
      this.baseShot({
        x: PREVIEW_PLAYER_X,
        y: PREVIEW_PLAYER_Y - e0.muzzleOffsetFx / FX_SCALE,
        vx: 0,
        vy: -speedFx / FX_SCALE,
        speed: speedFx / FX_SCALE,
        maxAge,
        radius: 4,
        kind: 'fuse_orb',
        family: fz.familyIndex,
        feature: OVERHAUL_FEATURE.fuse,
      }),
    );
  }

  /** Rail Cannon Capstone: a supersonic 28 px/tick lance slug every `periodTicks`. */
  private fireRailCannon(): void {
    const sg = this.spec.surge;
    if (sg?.surge !== 'rail_cannon' || this.tick < RAIL_CANNON_FIRST_TICK) return;
    const period = Math.max(1, sg.card.params.periodTicks ?? 90);
    if ((this.tick - RAIL_CANNON_FIRST_TICK) % period !== 0) return;
    const speed = (sg.card.params.projectileSpeedFx ?? 7_168) / FX_SCALE;
    this.shots.push(
      this.baseShot({
        x: PREVIEW_PLAYER_X,
        y: PREVIEW_PLAYER_Y - 8,
        vx: 0,
        vy: -speed,
        speed,
        maxAge: Math.ceil(PLAYFIELD_H_PX / speed) + 1,
        radius: 3,
        kind: 'rail_slug',
        family: sg.familyIndex,
        feature: OVERHAUL_FEATURE.surge,
        pierce: 99,
      }),
    );
  }

  private liveFuseChildren(): number {
    let n = 0;
    for (const s of this.shots) if (s.kind === 'fuse_child') n++;
    return n;
  }

  /** Spawn `count` N1 children fanned `spreadAng` around `heading` (`genDepth = 1`: never re-fuse). */
  private spawnChildren(from: PreviewShot, count: number, spreadAng: number, heading: number, speed: number, maxAge: number, skip?: number): void {
    const fz = this.spec.fuse;
    const cap = fz?.card.params.subShotCap ?? DEFAULT_SUB_SHOT_CAP;
    let live = this.liveFuseChildren();
    for (let i = 0; i < count && live < cap; i++, live++) {
      const ang = (heading + fanOffset(spreadAng, count, i)) & ANGLE_MASK;
      this.shots.push(
        this.baseShot({
          x: from.x,
          y: from.y,
          vx: (fxCos(ang) * speed) / FX_SCALE,
          vy: (fxSin(ang) * speed) / FX_SCALE,
          speed,
          maxAge,
          radius: 1,
          kind: 'fuse_child',
          family: fz?.familyIndex ?? from.family,
          feature: OVERHAUL_FEATURE.fuse,
          hit: new Set<number>(skip !== undefined ? [skip] : []),
          fused: true,
        }),
      );
    }
  }

  /** In-flight N1 triggers (proximity airburst / MIRV, timed cluster). Returns true when the shot is consumed. */
  private stepFuse(s: PreviewShot): boolean {
    const fz = this.spec.fuse;
    if (fz === null || s.fused) return false;
    const prm = fz.card.params;
    const pellet = this.weaponId === 'wpn_spread' && (s.kind.startsWith('spread_') || s.kind === 'overhaul_dart');
    if (pellet && (fz.variant === 'airburst' || fz.variant === 'cluster')) {
      const trig = (prm.fuseTriggerRadiusFx ?? 4_608) / FX_SCALE + PREVIEW_TARGET_R;
      for (let ti = 0; ti < this.targets.length; ti++) {
        if (s.hit.has(ti)) continue;
        const t = this.targets[ti]!;
        const dx = s.x - t.x;
        const dy = s.y - t.y;
        if (dx * dx + dy * dy > trig * trig || dy < 0) continue;
        s.fused = true;
        this.sparks.push({ x: s.x, y: s.y, x2: s.x, y2: s.y, age: 0, kind: 'fuse_pop', family: fz.familyIndex, feature: OVERHAUL_FEATURE.fuse });
        this.spawnChildren(s, prm.childCount ?? 3, prm.childSpreadAng ?? 24, headingAng(s.vx, s.vy), s.speed, FUSE_CHILD_MAX_AGE);
        return false; // primary keeps flying on to the boss line
      }
      if (fz.variant === 'cluster' && s.age >= (prm.fuseTicks ?? 26)) {
        s.fused = true;
        const r = (prm.splashRadiusFx ?? 4_096) / FX_SCALE;
        this.sparks.push({ x: s.x, y: s.y, x2: s.x, y2: s.y, age: 0, kind: 'cluster_blast', family: fz.familyIndex, feature: OVERHAUL_FEATURE.fuse, r });
        this.spawnChildren(s, prm.childCount ?? 3, prm.childSpreadAng ?? 24, headingAng(s.vx, s.vy), s.speed * 0.75, FUSE_CHILD_MAX_AGE >> 1);
        return true;
      }
      return false;
    }
    if (fz.variant === 'mirv' && s.carrier && s.homingTargetIdx >= 0) {
      const t = this.targets[s.homingTargetIdx];
      if (t === undefined || s.hit.has(s.homingTargetIdx)) return false;
      const trig = (prm.fuseTriggerRadiusFx ?? 8_192) / FX_SCALE + PREVIEW_TARGET_R;
      const dx = t.x - s.x;
      const dy = t.y - s.y;
      if (dx * dx + dy * dy > trig * trig) return false;
      s.fused = true;
      this.sparks.push({ x: s.x, y: s.y, x2: s.x, y2: s.y, age: 0, kind: 'fuse_pop', family: fz.familyIndex, feature: OVERHAUL_FEATURE.fuse });
      this.spawnChildren(s, prm.childCount ?? 3, prm.childSpreadAng ?? 40, headingAng(dx, dy), Math.max(3, s.speed), FUSE_CHILD_MAX_AGE);
      return true;
    }
    return false;
  }

  /** Range-end triggers: fuse orbs burst into plume rings; Anchored Slag plants at the flame's range end. */
  private onRangeEnd(s: PreviewShot): void {
    if (s.kind === 'fuse_orb') {
      this.detonateOrb(s);
      return;
    }
    const an = this.spec.anchor;
    if (an?.variant === 'slag' && s.kind === 'flame') this.plantAnchor(s.x, s.y);
  }

  private detonateOrb(s: PreviewShot): void {
    const fz = this.spec.fuse;
    if (fz === null || s.fused) return;
    s.fused = true;
    const prm = fz.card.params;
    if (fz.variant === 'plasma_bolt') {
      const n = Math.max(1, prm.childCount ?? 7);
      this.sparks.push({ x: s.x, y: s.y, x2: s.x, y2: s.y, age: 0, kind: 'plume', family: fz.familyIndex, feature: OVERHAUL_FEATURE.fuse, r: 14 });
      // 7-plume ring: evenly around the full turn.
      this.spawnChildren(s, n, Math.trunc((1024 * (n - 1)) / n), ANGLE_UP, 2, FUSE_CHILD_MAX_AGE);
    } else {
      this.sparks.push({ x: s.x, y: s.y, x2: s.x, y2: s.y, age: 0, kind: 'fuse_pop', family: fz.familyIndex, feature: OVERHAUL_FEATURE.fuse });
      this.spawnChildren(s, prm.childCount ?? 4, prm.childSpreadAng ?? 256, ANGLE_UP, Math.max(2.5, s.speed), FUSE_CHILD_MAX_AGE);
      if (this.spec.anchor?.variant === 'flare') this.plantAnchor(s.x, s.y);
    }
  }

  /** N2 plant with 16 px merge-refresh and per-pilot cap (overflow is dropped deterministically). */
  private plantAnchor(x: number, y: number): void {
    const an = this.spec.anchor;
    if (an === null) return;
    for (const a of this.anchors) {
      const dx = a.x - x;
      const dy = a.y - y;
      if (dx * dx + dy * dy <= an.mergePx * an.mergePx) {
        a.life = an.lifeTicks;
        return;
      }
    }
    if (this.anchors.length >= an.cap) return;
    this.anchors.push({ x, y, r: an.radiusPx, age: 0, life: an.lifeTicks, variant: an.variant, family: an.familyIndex });
    this.sparks.push({ x, y, x2: x, y2: y, age: 0, kind: 'anchor_plant', family: an.familyIndex, feature: OVERHAUL_FEATURE.anchor, r: an.radiusPx });
  }

  private stepAnchors(): void {
    const an = this.spec.anchor;
    if (an === null) return;
    for (let i = this.anchors.length - 1; i >= 0; i--) {
      const a = this.anchors[i]!;
      a.age++;
      a.life--;
      if (a.life <= 0) {
        this.anchors.splice(i, 1);
        continue;
      }
      if (a.age % an.pulseTicks !== 0) continue;
      // Pulse: scorch every target inside the zone (Tesla throws bolts; Wildfire leaps further).
      let bolts = 0;
      for (const t of this.targets) {
        const dx = t.x - a.x;
        const dy = t.y - a.y;
        const d2 = dx * dx + dy * dy;
        const reach = a.r + PREVIEW_TARGET_R;
        if (d2 <= reach * reach) {
          t.flash = Math.max(t.flash, 2);
          if (a.variant === 'slag' || a.variant === 'flare') t.burn = Math.max(t.burn, 20);
          if (a.variant === 'tesla' && bolts < (an.card.params.arcBoltsPerTick ?? 4)) {
            bolts++;
            this.sparks.push({ x: a.x, y: a.y, x2: t.x, y2: t.y, age: 0, kind: 'tesla', family: a.family, feature: OVERHAUL_FEATURE.anchor });
          }
        } else if (an.leapPx > 0 && d2 <= (an.leapPx + PREVIEW_TARGET_R) ** 2) {
          t.burn = Math.max(t.burn, 20);
          this.sparks.push({ x: a.x, y: a.y, x2: t.x, y2: t.y, age: 0, kind: 'leap', family: a.family, feature: OVERHAUL_FEATURE.anchor });
        }
      }
    }
  }

  /** Returns true when the shot is consumed. */
  private collide(s: PreviewShot): boolean {
    for (let ti = 0; ti < this.targets.length; ti++) {
      if (s.hit.has(ti)) continue;
      const t = this.targets[ti]!;
      const dx = s.x - t.x;
      const dy = s.y - t.y;
      const rr = PREVIEW_TARGET_R + s.radius;
      if (dx * dx + dy * dy > rr * rr) continue;
      s.hit.add(ti);
      t.flash = 4;
      if (s.kind === 'flamer_core' || s.kind === 'flamer_sweep') {
        t.burn = 14;
        this.sparks.push({ x: s.x, y: t.y + PREVIEW_TARGET_R, x2: t.x, y2: t.y, age: 0, kind: 'flamer_boil', feature: s.feature });
      } else {
        this.sparks.push({ x: s.x, y: t.y + PREVIEW_TARGET_R, x2: s.x, y2: t.y, age: 0, kind: 'hit', feature: s.feature });
      }
      if (s.kind === 'fuse_orb') {
        this.detonateOrb(s);
        return true;
      }
      const derived = s.kind === 'shrapnel' || s.kind === 'fuse_child';
      if (!derived) {
        this.applyBehaviors(s, ti);
        this.onHitOverhaul(s, ti);
      }
      if (s.pierce > 0) {
        s.pierce--;
        continue;
      }
      return true;
    }
    return false;
  }

  /** On-hit N1 / N2 hooks (flak shards, prism split, Tesla pylon every 10th hit, Breach Beacon impacts). */
  private onHitOverhaul(s: PreviewShot, ti: number): void {
    const t = this.targets[ti]!;
    const fz = this.spec.fuse;
    if (fz !== null && !s.fused) {
      const prm = fz.card.params;
      const pellet = this.weaponId === 'wpn_spread' && (s.kind.startsWith('spread_') || s.kind === 'overhaul_dart');
      if (pellet && (fz.variant === 'flak_burst' || fz.variant === 'airburst' || fz.variant === 'cluster')) {
        s.fused = true;
        this.sparks.push({ x: s.x, y: t.y + PREVIEW_TARGET_R, x2: s.x, y2: t.y, age: 0, kind: 'fuse_pop', family: fz.familyIndex, feature: OVERHAUL_FEATURE.fuse });
        this.spawnChildren(s, prm.childCount ?? 3, prm.childSpreadAng ?? 24, headingAng(s.vx, s.vy), s.speed, FUSE_CHILD_MAX_AGE, ti);
      } else if (fz.variant === 'prism_split' && s.kind === 'beam') {
        this.sparks.push({ x: s.x, y: t.y + PREVIEW_TARGET_R, x2: s.x, y2: t.y, age: 0, kind: 'fuse_pop', family: fz.familyIndex, feature: OVERHAUL_FEATURE.fuse });
        this.spawnChildren(s, prm.childCount ?? 2, prm.childSpreadAng ?? 51, headingAng(s.vx, s.vy), s.speed * 0.5, FUSE_CHILD_MAX_AGE, ti);
      }
    }
    const an = this.spec.anchor;
    if (an === null) return;
    if (an.variant === 'tesla' && s.kind === 'beam') {
      this.beamHits++;
      if (this.beamHits % Math.max(1, an.card.params.everyNth ?? 10) === 0) this.plantAnchor(t.x, t.y);
    } else if (an.variant === 'beacon' && (s.kind === 'seeker_homing' || s.kind === 'seeker_cruise')) {
      this.carrierHits++;
      if (s.carrier || this.carrierHits % Math.max(1, an.card.params.everyNth ?? 4) === 0) this.plantAnchor(t.x, t.y);
    }
  }

  private applyBehaviors(s: PreviewShot, ti: number): void {
    const t = this.targets[ti]!;
    for (const b of this.behaviors) {
      switch (b.kind) {
        case 'burn':
          t.burn = 30;
          break;
        case 'splash':
          this.sparks.push({ x: t.x, y: t.y, x2: t.x, y2: t.y, age: 0, kind: 'splash', feature: OVERHAUL_FEATURE.behavior });
          break;
        case 'arc': {
          const n = this.targets[ti + 1] ?? this.targets[ti - 1];
          if (n) this.sparks.push({ x: t.x, y: t.y, x2: n.x, y2: n.y, age: 0, kind: 'arc', feature: OVERHAUL_FEATURE.behavior });
          break;
        }
        case 'shrapnel':
          for (let i = 0; i < b.count; i++) {
            const ang = (ANGLE_UP + fanOffset(b.spreadAng, b.count, i)) & ANGLE_MASK;
            const speed = Math.hypot(s.vx, s.vy);
            this.shots.push({
              x: s.x,
              y: t.y - PREVIEW_TARGET_R,
              vx: (fxCos(ang) / FX_SCALE) * speed,
              vy: (fxSin(ang) / FX_SCALE) * speed,
              speed,
              age: 0,
              maxAge: 12,
              radius: 1,
              kind: 'shrapnel',
              lane: 99,
              shotClass: 0,
              tendrilIdx: -1,
              sweepSide: 0,
              pierce: 0,
              homingTargetIdx: -1,
              trail: [],
              hit: new Set<number>([ti]),
              family: s.family,
              feature: OVERHAUL_FEATURE.behavior,
              fused: true,
              bounces: 0,
              carrier: false,
            });
          }
          break;
        case 'pierce':
          break;
      }
    }
  }
}

/** Shot positions (playfield px) of a fresh sim after `ticks` ticks — deterministic snapshot for tests / stills. */
export function patternFrameAt(
  cfg: PatternSimConfig,
  ticks: number,
): readonly {
  readonly x: number;
  readonly y: number;
  readonly kind: PreviewShotKind;
  readonly tendrilIdx: number;
  readonly sweepSide: -1 | 0 | 1;
}[] {
  const sim = new PatternSim(cfg).advance(ticks);
  return sim.shots.map((s) => ({
    x: s.x,
    y: s.y,
    kind: s.kind,
    tendrilIdx: s.tendrilIdx,
    sweepSide: s.sweepSide,
  }));
}

/** Furthest travel (px above the muzzle) any shot reaches in `ticks` — reach parity check. */
export function simulatedReachPx(cfg: PatternSimConfig, ticks = 90): number {
  const sim = new PatternSim(cfg);
  let top = 0;
  for (let i = 0; i < ticks; i++) {
    sim.step();
    for (const s of sim.shots) if (s.kind !== 'shrapnel' && s.kind !== 'fuse_child') top = Math.max(top, PREVIEW_PLAYER_Y - s.y);
  }
  return top;
}
