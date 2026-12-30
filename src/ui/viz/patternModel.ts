// Fire Sharker v0.9 — pure, deterministic 6-weapon 6-level pattern mini-emitter for `ShotPatternPreview`.
//
// Reads the REAL `WEAPONS` table (+ the run's Overhaul `upgradeMask`, via `WEAPON_UPGRADES` params) and reuses the sim's integer angle LUTs + `fanOffset`,
// so the preview geometry matches the shipped emitters (authentic full-fan patterns, zero FOCUS narrowing):
//   - wpn_spread  : Flattened full-fan ballistic storm (equal power across every lane; point-blank bosses for full-fan burst)
//   - wpn_flame   : Gunmetal-Brass Breach Flak Cannon with strict per-tier hard flak wall (150 -> 180 px, 42%–50% cap)
//   - wpn_beam    : Monumental hollow-rail Emerald Prism Laser (6 -> 20 px core + flanking rails)
//   - wpn_seeker  : Volt Wing-Pods — weaving plane + hull twin cannon + 1..4 trailing counter-swiveling wing-pods (zero homing)
//   - wpn_flamer  : 1989 Fire Shark Flamer (static 0° center core + continuous back-and-forth triangle-wave flanks)
//   - wpn_chakram : Kinetic Chakram — spinning Electric Cobalt-Steel piercing boomerang discs with apex hover & catch return
//
// Zero DOM, zero React — unit-tested for reach & kinematic parity across all 6 weapons & 6 levels.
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
import { previewModeledMask } from './overhauls/index';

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
export type AnchorVariant = 'slag' | 'tesla' | 'beacon' | 'flare' | 'vortex';
/** N3 `ORBIT` visual variants (ring track + orbiter pips). */
export type OrbitVariant = 'blades' | 'aegis' | 'escort' | 'whirls' | 'relay';
/** Capstone surges with a dedicated full-field signature. */
export type CapstoneSurge = 'rail_cannon' | 'dragon_breath' | 'breach_cannon' | 'mirv_circus';

interface CardVisual {
  readonly fuse?: FuseVariant;
  readonly anchor?: AnchorVariant;
  readonly orbit?: OrbitVariant;
  readonly surge?: CapstoneSurge;
}

/**
 * Card → preview signature table. Every `primitive: 'fuse' | 'anchor' | 'orbit'` card maps to the
 * matching N1/N2/N3 signature (checked in `tests/render/overhaulPreview.test.ts`); 5 Capstones carry
 * a dedicated surge (Rail Cannon slug, Dragon Breath wall, Breach Cannon cone, MIRV circus).
 */
export const OVERHAUL_CARD_VISUALS: Readonly<Partial<Record<WeaponUpgradeId, CardVisual>>> = {
  // Covers every `primitive: 'fuse' | 'anchor' | 'orbit'` card modeled by its weapon preview hook.
  wu_flame_napalm_2: { anchor: 'slag' },
  wu_flame_napalm_3: { anchor: 'slag' },
  wu_flame_backdraft_3: { orbit: 'aegis' },
  wu_seeker_escort_3: { orbit: 'escort' },
  wu_chakram_aegis_2: { anchor: 'vortex' },
  wu_chakram_aegis_3: { orbit: 'relay' },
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
 * owned rank per family for legacy weapons, and resolves cumulative owned ranks for Roster v2 weapons
 * (`wpn_seeker`, `wpn_chakram`) whose Rank I effects persist at Rank II/III in the sim.
 */
export function previewBehaviorsForMask(weaponId: WeaponId, upgradeMask: number): readonly PreviewBehavior[] {
  const out: PreviewBehavior[] = [];
  const modeledMask = previewModeledMask(weaponId, upgradeMask);
  if (weaponId === 'wpn_seeker' || weaponId === 'wpn_chakram') {
    let pierceBonus = 0;
    let hasBurn = false;
    let hasSplash = false;
    let hasArc = false;
    for (let fi = 0; fi < 3; fi++) {
      for (let rank = 1; rank <= 3; rank++) {
        const bit = fi * 3 + rank - 1;
        if ((modeledMask & (1 << bit)) === 0) continue;
        const card = upgradeForBit(weaponId, bit);
        if (card === null) continue;
        const prm = card.params;
        if ((prm.pierceBonus ?? 0) > 0) pierceBonus += prm.pierceBonus ?? 0;
        if ((prm.burnDpsSub ?? 0) > 0) hasBurn = true;
        if ((prm.splashRadiusFx ?? 0) > 0) hasSplash = true;
        if ((prm.arcHops ?? 0) > 0) hasArc = true;
      }
    }
    if (pierceBonus > 0) out.push({ kind: 'pierce', extraTargets: pierceBonus });
    if (hasBurn) out.push({ kind: 'burn' });
    if (hasSplash) out.push({ kind: 'splash' });
    if (hasArc) out.push({ kind: 'arc' });
    return out;
  }
  for (const { card } of overhaulFamilyPicks(weaponId, modeledMask)) {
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
  /** Extra outer sweep arc (Angle1024) of the Fire Shark flank tendrils (`0` = the tier sweep). */
  readonly sweepArcBonusAng: number;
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
  // Refit v2: geometry comes from the cards the weapon's preview hook models.
  const modeledMask = previewModeledMask(weaponId, upgradeMask);
  const modeledPicks = overhaulFamilyPicks(weaponId, modeledMask);
  let coneBps = BPS;
  let speedBps = BPS;
  let reshapeFamily = -1;
  let extraLanes: ExtraLaneSpec | null = null;
  let wallBounces: OverhaulPreviewSpec['wallBounces'] = null;
  let sweepArcBonusAng = 0;
  let fuse: FuseSpec | null = null;
  let anchor: AnchorSpec | null = null;
  let orbit: OrbitSpec | null = null;
  let surge: SurgeSpec | null = null;
  if (weaponId === 'wpn_seeker' || weaponId === 'wpn_chakram') {
    // Roster v2 weapons inherit lower-rank params cumulatively in sim (`ownedRank >= 1`).
    // Chakram `speedBps` params are return-only or catch-conditional (never blanket outbound speed boosts).
    for (let fi = 0; fi < 3; fi++) {
      for (let rank = 1; rank <= 3; rank++) {
        const bit = fi * 3 + rank - 1;
        if ((modeledMask & (1 << bit)) === 0) continue;
        const card = upgradeForBit(weaponId, bit);
        if (card === null) continue;
        const prm = card.params;
        if (prm.coneBps !== undefined && prm.coneBps !== BPS) {
          coneBps = prm.coneBps;
          reshapeFamily = fi;
        }
        if (weaponId === 'wpn_seeker' && prm.speedBps !== undefined && prm.speedBps !== BPS) {
          speedBps = prm.speedBps;
          reshapeFamily = fi;
        }
        if ((prm.extraProjectiles ?? 0) > 0) {
          extraLanes = { familyIndex: fi, count: prm.extraProjectiles ?? 0, flankAng: prm.flankAng ?? 0 };
        }
        if ((prm.wallBounces ?? 0) > 0) wallBounces = { familyIndex: fi, count: prm.wallBounces ?? 0 };
        sweepArcBonusAng += prm.sweepArcBonusAng ?? 0;
      }
    }
  } else {
    for (const { familyIndex, card } of modeledPicks) {
      const prm = card.params;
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
      sweepArcBonusAng += prm.sweepArcBonusAng ?? 0;
    }
  }
  // Collect primitive visuals across all owned modeled ranks (e.g. Chakram AEGIS II vortex anchor + AEGIS III relay orbit).
  for (let fi = 0; fi < 3; fi++) {
    for (let rank = 1; rank <= 3; rank++) {
      const bit = fi * 3 + rank - 1;
      if ((modeledMask & (1 << bit)) === 0) continue;
      const card = upgradeForBit(weaponId, bit);
      if (card === null) continue;
      const prm = card.params;
      const vis = OVERHAUL_CARD_VISUALS[card.id];
      if (vis?.fuse !== undefined) fuse = { variant: vis.fuse, familyIndex: fi, card };
      if (vis?.anchor !== undefined) {
        anchor = {
          variant: vis.anchor,
          familyIndex: fi,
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
          familyIndex: fi,
          card,
          radiusPx: pxOfFx(prm.orbitRadiusFx ?? 6_144),
          cap: prm.orbitCap ?? 6,
          angVelAng: prm.orbitAngVelAng ?? 12,
        };
      }
      if (vis?.surge !== undefined) surge = { surge: vis.surge, familyIndex: fi, card };
    }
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
    sweepArcBonusAng,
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
  slag: 'DROP MINE',
  tesla: 'TESLA',
  beacon: 'BEACON',
  flare: 'FLARE',
  vortex: 'VORTEX',
  blades: 'BLADES',
  aegis: 'AEGIS RING',
  escort: 'ESCORT',
  whirls: 'WHIRLS',
  relay: 'RELAY',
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
  /** Capstone surges (Rail Cannon, Dragon Breath, Breach Cannon band). */
  surge: 32,
  /** On-hit flourishes (shrapnel, splash, arc chains, burns). */
  behavior: 64,
} as const;

const behaviorKey = (weaponId: WeaponId, mask: number): string => JSON.stringify(previewBehaviorsForMask(weaponId, mask));

const rankOfFamily = (picks: readonly OverhaulFamilyPick[], fi: number): number =>
  picks.find((p) => p.familyIndex === fi)?.card.rank ?? 0;

/** Feature bits whose preview geometry differs between two specs of the same weapon. */
export function overhaulFeatureDiff(base: OverhaulPreviewSpec, prev: OverhaulPreviewSpec): number {
  const F = OVERHAUL_FEATURE;
  let out = 0;
  if (
    base.coneBps !== prev.coneBps ||
    base.speedBps !== prev.speedBps ||
    (base.wallBounces?.count ?? 0) !== (prev.wallBounces?.count ?? 0) ||
    base.sweepArcBonusAng !== prev.sweepArcBonusAng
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
  if (base.weaponId === 'wpn_seeker') {
    const b0 = rankOfFamily(base.picks, 0);
    const p0 = rankOfFamily(prev.picks, 0);
    const b1 = rankOfFamily(base.picks, 1);
    const p1 = rankOfFamily(prev.picks, 1);
    const b2 = rankOfFamily(base.picks, 2);
    const p2 = rankOfFamily(prev.picks, 2);
    if (b0 !== p0) {
      if (p0 >= 3 && b0 < 3) out |= F.surge;
      else out |= F.lanes;
    }
    if (b1 !== p1) {
      if (p1 === 1 || b1 === 0) out |= F.lanes;
      if (p1 >= 2) out |= F.behavior;
    }
    if (b2 !== p2) {
      if (p2 === 1 && b2 === 0) out |= F.behavior;
      if (p2 === 2 && b2 < 2) out |= F.surge;
    }
  } else if (base.weaponId === 'wpn_flame') {
    const b0 = rankOfFamily(base.picks, 0);
    const p0 = rankOfFamily(prev.picks, 0);
    const b1 = rankOfFamily(base.picks, 1);
    const p1 = rankOfFamily(prev.picks, 1);
    const b2 = rankOfFamily(base.picks, 2);
    const p2 = rankOfFamily(prev.picks, 2);
    if (b0 !== p0 && p0 >= 2) out |= F.behavior;
    if (b1 !== p1) {
      if (p1 >= 1 && b1 === 0) out |= F.lanes | F.behavior;
      if (p1 >= 3 && b1 < 3) out |= F.anchor;
    }
    if (b2 !== p2 && p2 >= 1 && p2 < 3) out |= F.behavior;
  } else if (base.weaponId === 'wpn_chakram') {
    const b0 = rankOfFamily(base.picks, 0);
    const p0 = rankOfFamily(prev.picks, 0);
    const b1 = rankOfFamily(base.picks, 1);
    const p1 = rankOfFamily(prev.picks, 1);
    const b2 = rankOfFamily(base.picks, 2);
    const p2 = rankOfFamily(prev.picks, 2);
    if (b0 !== p0) {
      if (p0 >= 3 && b0 < 3) out |= F.surge;
      else if (p0 >= 2 && b0 < 2) out |= F.behavior;
      else out |= F.lanes;
    }
    if (b1 !== p1) out |= F.lanes;
    if (b2 !== p2 && p2 >= 1 && b2 === 0) out |= F.behavior;
  }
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
/** Half-width of a beam core in preview px, from the shot's real hit radius. */
export const beamCoreHalfWidth = (radiusPx: number): number => Math.max(1, Math.round(radiusPx / PREVIEW_DIV));
/** Outbound flight of a disc: whole steps plus one clipped step, so it reaches its exact range (sim `initChakramOutbound`). */
function chakramOutbound(rangeFx: number, speedFx: number): { readonly ticks: number; readonly remPx: number } {
  const speed = Math.max(1, speedFx);
  const full = Math.trunc(rangeFx / speed);
  const remFx = rangeFx - full * speed;
  return { ticks: Math.max(1, remFx > 0 ? full + 1 : full), remPx: remFx / FX_SCALE };
}
export const PREVIEW_W = PLAYFIELD_W_PX / PREVIEW_DIV;
export const PREVIEW_H = PLAYFIELD_H_PX / PREVIEW_DIV;

/** Player muzzle position in playfield px (bottom-centre, typical low hold). */
export const PREVIEW_PLAYER_X = PLAYFIELD_W_PX / 2;
export const PREVIEW_PLAYER_Y = 330;
/** Dummy target row (playfield px) — inside standard weapons' reach (`wpn_flame` uses its own 150–180 px wall row). */
export const PREVIEW_TARGET_Y = 108;
export const PREVIEW_TARGET_XS: readonly number[] = [51, 93, 135, 177, 219];
export const PREVIEW_TARGET_R = 9;

/** Hull twin cannon horizontal offset for Volt Wing-Pods (±6 px, matching sim `HULL_TWIN_OFFSET_X_FX`). */
export const WASP_HULL_TWIN_OFFSET_PX = 6;
/** Base Volt Wing-Pods unfocused counter-swivel ceiling (±25° = ±72 Angle1024; ±36° = ±102 with Pendulum Whip). */
export const WASP_BASE_SWIVEL_ANG = 72;
export const WASP_WHIP_SWIVEL_ANG = 102;
/** Base return steering in rad/tick (matches sim `CHAKRAM_BASE_RETURN_TURN_ANG = 0` pure ballistic return to apex spot; Curve Pull adds 4 Ang/t above `plane.y - 52 px`). */
export const CHAKRAM_RETURN_TURN_RAD = 0;
const CHAKRAM_CURVE_TURN_BONUS_RAD = (4 / 1024) * Math.PI * 2;
const CHAKRAM_RETURN_COMMIT_DY_PX = 52;
const CHAKRAM_BASE_RETURN_SPEED_PX = 8.5;
const CHAKRAM_CATCH_RADIUS_PX = 18;
const CHAKRAM_TRAIL_MAX = 7;
const ANGLE_MASK = 1023;

const clampLevel = (level: number): PreviewLevel =>
  level <= 1 ? 1 : level >= MAX_WEAPON_LEVEL ? MAX_WEAPON_LEVEL : (Math.floor(level) as PreviewLevel);

// ─────────────────────────────────────────────────────────────────────────────
// Exact deterministic 1989 Fire Shark Flamer triangle-wave sweep kinematics
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Pure integer constant-speed triangle-wave sweep offset from `ANGLE_UP` (zero resets).
 * Matches `computeFlamerSweepOffsetAng` in `src/sim/systems/weapons.ts` 1:1; `arcBonusAng` widens the outer end like
 * the sim volley's `sweepArcBonusAng` (an Overhaul's wider sweep).
 */
export function computeFlamerSweepOffsetAng(
  tier: WeaponTierDef,
  emitter: ProjectileEmitterDef,
  flamerTick: number,
  arcBonusAng = 0,
): number {
  const period = tier.sweepPeriodTicks ?? 0;
  if (period <= 0) return emitter.sweepStartAng ?? 0;
  const half = period >> 1;
  const phase = emitter.sweepPhaseTicks ?? 0;
  const p = (((flamerTick + phase) % period) + period) % period;
  const tri = p < half ? p : period - p; // continuous 0 -> half -> 0
  const a0 = emitter.sweepStartAng ?? 0;
  const a1 = (emitter.sweepEndAng ?? a0) + arcBonusAng;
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
 * For `wpn_flame`, stepping Lv 1..6 extends the hard flak wall from `150 px → 180 px` (42%–50%, never stretched by Focus).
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
  readonly isWingPod: boolean;
  readonly isFlamerSweep: boolean;
}

const WASP_POD_RAY_OFFSETS: readonly number[] = [-10, 10, -20, 20];

function raysOf(id: WeaponId, level: number): readonly ShotRay[] {
  const tier = getWeaponTier(WEAPONS[id], clampLevel(level));
  const out: ShotRay[] = [];
  tier.emitters.forEach((e) => {
    const isWingPod = id === 'wpn_seeker' && (e.shotClass ?? 0) === 2;
    const sweepSide = e.sweepSide ?? 0;
    const isFlamerSweep = id === 'wpn_flamer' && sweepSide !== 0;
    for (let i = 0; i < e.count; i++) {
      const ang = isFlamerSweep
        ? (ANGLE_UP + sweepSide * (e.sweepEndAng ?? e.sweepStartAng ?? 0)) & ANGLE_MASK
        : (ANGLE_UP + fanOffset(e.spreadAng, e.count, i)) & ANGLE_MASK;
      const vx = fxMul(fxCos(ang), e.speedFx);
      const vy = fxMul(fxSin(ang), e.speedFx);
      let offsetPx = (e.offsetXFx ?? 0) / FX_SCALE;
      let slope = vy === 0 ? 0 : vx / -vy;
      if (id === 'wpn_seeker') {
        if ((e.shotClass ?? 0) === 1 && e.count === 2) {
          offsetPx = i === 0 ? -WASP_HULL_TWIN_OFFSET_PX : WASP_HULL_TWIN_OFFSET_PX;
        } else if (isWingPod) {
          const podIdx = Math.max(0, Math.min(3, e.tendrilIdx ?? 0));
          offsetPx = WASP_POD_RAY_OFFSETS[podIdx]! + (e.count === 2 ? (i === 0 ? -3 : 3) : 0);
          slope = (podIdx & 1) === 0 ? -0.14 : 0.14;
        }
      }
      out.push({
        offsetPx,
        slope,
        radiusPx: e.hitboxRadiusFx / FX_SCALE,
        damageSub: e.damageSub,
        pierce: e.pierce,
        isWingPod,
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
    if (r.isWingPod) {
      // Trailing wing-pods can be locked onto the boss lane during Focus.
      sub += r.damageSub * 0.85;
      continue;
    }
    const lateral = r.offsetPx + r.slope * probePx;
    if (Math.abs(lateral) <= POWER_TARGET_HALF_W + r.radiusPx) {
      sub += r.damageSub;
    } else if (id === 'wpn_chakram') {
      // Flank chakrams curve back toward the pilot through the central boss corridor (55% return slice).
      sub += r.damageSub * 0.55;
    }
  }
  return (sub * falloffAt(id, probePx) * 60) / Math.max(1, tier.cooldownTicks) / 100;
}

/** Crowd control: swath width at mid-screen × reach share × pierce/swivel bonus (dimensionless). */
export function controlScore(id: WeaponId, level: number): number {
  const lv = clampLevel(level);
  const rays = raysOf(id, lv);
  if (rays.length === 0) return 0;
  const reach = weaponReach(id, lv);
  const d = Math.min(CONTROL_PROBE_PX, reach.px);
  let lo = Infinity;
  let hi = -Infinity;
  let pierce = 0;
  let podCount = 0;
  for (const r of rays) {
    const x = r.offsetPx + r.slope * d;
    lo = Math.min(lo, x - r.radiusPx);
    hi = Math.max(hi, x + r.radiusPx);
    pierce += Math.min(4, r.pierce);
    if (r.isWingPod) podCount += 1;
  }
  const width = Math.min(PLAYFIELD_W_PX, hi - lo);
  const swivelBoost = podCount > 0 ? 1.15 : 1;
  return width * (reach.pct / 100) * (1 + (0.6 * pierce) / rays.length) * swivelBoost;
}

const ALL_WEAPONS: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer', 'wpn_chakram'];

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
  | 'seeker_hull'
  | 'seeker_pod'
  | 'flamer_core'
  | 'flamer_sweep'
  | 'chakram_disc'
  | 'chakram_glaive'
  | 'shrapnel'
  /** N1 `FUSE` child (flak shard / split ray / plume / MIRV / supernova fragment; `genDepth = 1`, never re-fuses). */
  | 'fuse_child'
  /** N1 `FUSE` primary orb (Plasma Bolt / Supernova Crown) carrying a blinking fuse pip. */
  | 'fuse_orb'
  /** Rail Cannon Capstone supersonic lance slug (28 px/tick). */
  | 'rail_slug'
  /** Extra Overhaul lane dart (Wide Sweep outer darts / Hydra ember darts). */
  | 'overhaul_dart';

export interface PreviewPod {
  readonly x: number;
  readonly y: number;
  readonly aimAng: number;
  readonly snapped: boolean;
}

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
  /** Unmodified tier emitter speed (px/t), used for Chakram return speed independent of outbound catch surge. */
  readonly baseSpeed: number;
  /** True when the shot was emitted during a focused preview window (sim `firedFocused` parity). */
  readonly firedFocused: boolean;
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
  /** Remaining side-wall bounces (Ricochet / Ricochet Slingshot). */
  bounces: number;
  /** Boomerang phase for `wpn_chakram` (`0` outbound → `1` apex hover → `2` return). */
  returnPhase: 0 | 1 | 2;
  /** Phase timer for `wpn_chakram` (outbound apex ticks → hover ticks → return ticks). */
  apexTicks: number;
  /** Chakram: length of the final outbound step when range is not a whole number of steps (`0` = full step). */
  outboundRemPx?: number;
  /** Carrier flag for N1 fuse / breach warheads. */
  readonly carrier: boolean;
}

export type PreviewSparkKind =
  | 'hit'
  | 'splash'
  | 'arc'
  | 'burn'
  | 'flamer_boil'
  /** Iron Bastion (`wpn_flame`) hard-wall flak airburst detonation ring at 150–180 px. */
  | 'flak_wall'
  /** Kinetic Chakram catch glint at the ship. */
  | 'catch_glint'
  /** Apex Saw grinding sparks at chakram apex. */
  | 'saw_spark'
  /** Brake Snap volt shockwave ring on pod snap. */
  | 'snap_burst'
  /** Pod Cutters ordnance-cutting spark around pods. */
  | 'cutter_zap'
  /** Blade Parry / Ricochet Slingshot gleam on returning/bouncing discs. */
  | 'parry_flash'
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

const WASP_SNAP_OFFSETS: readonly (readonly [number, number])[] = [
  [-10, -10],
  [10, -10],
  [-20, -4],
  [20, -4],
];
/** Crossfire Lattice horizontal cross offset (matches sim `LATTICE_CROSS_OFFSET_FX = 2_048` = 8 px). */
const WASP_LATTICE_CROSS_PX = 8;
/** Vertical pod trail lag compressed to 6 px (sim uses 12 px) so all 4 pods stay above the 360 px preview edge at PREVIEW_PLAYER_Y = 330. */
const WASP_PREVIEW_POD_LAG_PX = 6;
const WASP_RETICLE_RANGE_PX = 160;
const WASP_WEAVE_AMP_PX = 28;
const FLAME_WEAVE_AMP_PX = 52;
const FLAME_WEAVE_ANG_STEP = 6;
const FLAME_STRAFE_LEAN_MAX_ANG = 51;
const FLAME_SMOKE_RADIUS_PX = 30;
const CHAKRAM_WEAVE_AMP_PX = 20;
const CHAKRAM_CURVE_WEAVE_AMP_PX = 26;
const CHAKRAM_WEAVE_ANG_STEP = 10;
/** Ceiling that forces the apex (matches sim `CHAKRAM_APEX_TOP_Y_FX = 3_072`). */
const CHAKRAM_APEX_TOP_Y_PX = 12;
/** Base apex hover pause (matches sim `CHAKRAM_DEFAULT_HOVER_TICKS = 3`). */
const CHAKRAM_DEFAULT_HOVER_TICKS = 3;
/** Apex Saw focused hover duration (matches sim `SAWLANCE II` = 21 ticks). */
const CHAKRAM_SAW_HOVER_TICKS = 21;
/** Earliest return tick eligible for a pilot catch (matches sim `CHAKRAM_MIN_RETURN_CATCH_TICKS = 3`). */
const CHAKRAM_MIN_RETURN_CATCH_TICKS = 3;
/** Base `kinetic_catch` Kinetic Tempo hold (`120t` base / `180t` with Catch Chain, up to 5 stacks). */
const CHAKRAM_CATCH_SURGE_TICKS = 120;
const CHAKRAM_TEMPO_MAX_STACKS = 5;
const CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS = 200;
const CHAKRAM_TEMPO_SPEED_PER_STACK_BPS = 400;
const CHAKRAM_TEMPO_GAIN_COOLDOWN_TICKS = 10;
const CHAKRAM_TEMPO_MISS_COOLDOWN_TICKS = 10;
const CHAKRAM_TEMPO_DECAY_STEP_TICKS = 24;
const CHAKRAM_MISS_CATCH_GRACE_BASE_TICKS = 18;
const CHAKRAM_MISS_CATCH_GRACE_CHAIN_TICKS = 30;
const CHAKRAM_GUILLOTINE_RANGE_PX = 310;
const CHAKRAM_GUILLOTINE_RADIUS_PX = 12;
/** Alternating focused/unfocused showcase window when a build owns both FOCUS and FLIGHT families. */
const MIXED_FOCUS_WINDOW_TICKS = 60;

export class PatternSim {
  readonly weaponId: WeaponId;
  readonly level: PreviewLevel;
  readonly reach: WeaponReach;
  /** Per-tier hard range wall in px (`0` = no hard wall; `wpn_flame` grows 150 -> 180 px, 42%–50% max). */
  readonly hardRangeCapPx: number;
  /** Resolved Overhaul preview geometry (identity for `upgradeMask = 0`). */
  readonly spec: OverhaulPreviewSpec;
  readonly shots: PreviewShot[] = [];
  readonly sparks: PreviewSpark[] = [];
  readonly targets: PreviewTarget[];
  /** Live N2 anchors (≤ `spec.anchor.cap`). */
  readonly anchors: PreviewAnchor[] = [];
  /** Active Volt Wing-Pods (`1..4`, populated for `wpn_seeker`). */
  readonly pods: PreviewPod[] = [];
  /** Current preview plane position (weaves for `wpn_seeker`, `wpn_chakram` & `wpn_flame` BARRAGE, stationary for others). */
  playerX = PREVIEW_PLAYER_X;
  readonly playerY = PREVIEW_PLAYER_Y;
  /** Owned family ranks for `wpn_flame` `[FLAK WALL, BARRAGE, BASTION]` (0..3). */
  readonly flameRanks: readonly [number, number, number];
  /** Owned family ranks for `wpn_seeker` `[VECTOR, WHIP, ESCORT]` (0..3). */
  readonly seekerRanks: readonly [number, number, number];
  /** Owned family ranks for `wpn_chakram` `[SAWLANCE, SLINGSHOT, AEGIS]` (0..3). */
  readonly chakramRanks: readonly [number, number, number];
  /** Live Kinetic Tempo / Catch Chain stacks (`0..5`, `wpn_chakram`). */
  catchChainStacks = 0;
  /** Spun-up N3 orbiter count (ramps to `spec.orbit.cap`). */
  orbitCount = 0;
  tick = 0;
  private _flamerTick = 0;
  private volleyCount = 0;
  private beamHits = 0;
  private fireTimer = 0;
  private cadenceAccumBps = 0;
  private brakeSnapTicks = 0;
  private catchSurgeTicks = 0;
  private catchChainTicks = 0;
  private lastTempoGainPlusOne = 0;
  private lastTempoMissPlusOne = 0;
  private lastCatchAnyPlusOne = 0;
  private weaveSteer = 0;
  private flameWeaveTicks = 0;
  private flameMineCharge = 0;
  private waspFocusLockedOffsets: { dx: number; dy: number; aimAng: number }[] | null = null;
  private readonly flameMaxHalfSpreadAng: number;
  private readonly tier: WeaponTierDef;
  private readonly emitters: readonly ProjectileEmitterDef[];
  private readonly cooldown: number;
  private readonly behaviors: readonly PreviewBehavior[];
  private readonly extraPierce: number;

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
    let maxHalf = 0;
    for (const em of this.emitters) {
      if (em.spreadAng > 0 && em.count > 1) {
        const half = em.spreadAng >> 1;
        if (half > maxHalf) maxHalf = half;
      }
    }
    this.flameMaxHalfSpreadAng = maxHalf;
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
    const targetY =
      cfg.weaponId === 'wpn_flame' && this.hardRangeCapPx > 0
        ? Math.max(PREVIEW_TARGET_Y, Math.min(PREVIEW_PLAYER_Y - 40, PREVIEW_PLAYER_Y - Math.max(40, this.hardRangeCapPx - 25)))
        : PREVIEW_TARGET_Y;
    this.targets = PREVIEW_TARGET_XS.map((x) => ({ x, y: targetY, flash: 0, burn: 0 }));
    const r0 = rankOfFamily(this.spec.picks, 0);
    const r1 = rankOfFamily(this.spec.picks, 1);
    const r2 = rankOfFamily(this.spec.picks, 2);
    this.flameRanks = cfg.weaponId === 'wpn_flame' ? [r0, r1, r2] : [0, 0, 0];
    this.seekerRanks = cfg.weaponId === 'wpn_seeker' ? [r0, r1, r2] : [0, 0, 0];
    this.chakramRanks = cfg.weaponId === 'wpn_chakram' ? [r0, r1, r2] : [0, 0, 0];
    this.syncPlaneAndPods(0);
  }

  /** Rolling Barrage (`wpn_flame` BARRAGE III): consecutive flak-curtain links bridging planted Drop Mines. */
  get ironCurtainLinks(): readonly { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number }[] {
    if (this.weaponId !== 'wpn_flame' || this.flameRanks[1] < 3 || this.anchors.length < 2) return [];
    const out: { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number }[] = [];
    for (let i = 1; i < this.anchors.length; i++) {
      const a = this.anchors[i - 1]!;
      const b = this.anchors[i]!;
      out.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    }
    return out;
  }

  /** Dragon Breath Capstone: every `periodTicks` all tendrils lock forward for `durationTicks`. */
  get surgeActive(): boolean {
    const sg = this.spec.surge;
    if (sg?.surge !== 'dragon_breath' || this.tick < DRAGON_BREATH_FIRST_TICK) return false;
    const period = Math.max(1, sg.card.params.periodTicks ?? 300);
    return (this.tick - DRAGON_BREATH_FIRST_TICK) % period < (sg.card.params.durationTicks ?? 72);
  }

  /**
   * Whether the preview is currently in its focused showcase window (for `wpn_flame` / `wpn_seeker` / `wpn_chakram`).
   * Pure FOCUS builds stay focused; pure FLIGHT builds stay unfocused; mixed FOCUS+FLIGHT builds alternate
   * 60-tick focused and 60-tick unfocused windows so mutually exclusive sim behaviors never overlap.
   */
  isFocusedPreview(t: number = this.tick): boolean {
    if (this.weaponId === 'wpn_flame') {
      const r0 = this.flameRanks[0];
      const r1 = this.flameRanks[1];
      if (r0 <= 0) return false;
      if (r1 <= 0) return true;
      return (t % (MIXED_FOCUS_WINDOW_TICKS * 2)) < MIXED_FOCUS_WINDOW_TICKS;
    }
    if (this.weaponId === 'wpn_seeker') {
      const r0 = this.seekerRanks[0];
      const r1 = this.seekerRanks[1];
      if (r0 <= 0) return false;
      if (r1 <= 0) return true;
      return (t % (MIXED_FOCUS_WINDOW_TICKS * 2)) < MIXED_FOCUS_WINDOW_TICKS;
    }
    if (this.weaponId === 'wpn_chakram') {
      const r0 = this.chakramRanks[0];
      const r1 = this.chakramRanks[1];
      if (r0 <= 0) return false;
      if (r1 <= 0) return true;
      return (t % (MIXED_FOCUS_WINDOW_TICKS * 2)) < MIXED_FOCUS_WINDOW_TICKS;
    }
    return false;
  }

  /** Focus Array (`wpn_seeker` VECTOR III): periodic forward volt array links from pods to focal reticle. */
  get focusArrayActive(): boolean {
    return this.weaponId === 'wpn_seeker' && this.seekerRanks[0] >= 3 && this.isFocusedPreview(this.tick) && (this.tick % 96) >= 20 && (this.tick % 96) < 78;
  }

  /** Volt Overdrive (`wpn_seeker` WHIP III): periodic graze-overdrive surge window. */
  get overdriveActive(): boolean {
    return this.weaponId === 'wpn_seeker' && this.seekerRanks[1] >= 3 && (this.tick % 72) >= 16 && (this.tick % 72) < 62;
  }

  /** Static Screen (`wpn_seeker` ESCORT II+): static slow-tether links bridging consecutive pods. */
  get staticScreenActive(): boolean {
    return this.weaponId === 'wpn_seeker' && this.seekerRanks[2] >= 2;
  }

  /** Pincer Lock (`wpn_seeker` VECTOR I+): focal reticle Y coordinate in playfield px when focused, else `null`. */
  get pincerReticleY(): number | null {
    return this.weaponId === 'wpn_seeker' && this.seekerRanks[0] >= 1 && this.isFocusedPreview(this.tick)
      ? PREVIEW_PLAYER_Y - WASP_RETICLE_RANGE_PX
      : null;
  }

  /** Rail Cannon charge glint `0..1` over the 18 ticks before each slug (0 when idle / not owned). */
  get railCharge(): number {
    const sg = this.spec.surge;
    if (sg?.surge !== 'rail_cannon') return 0;
    const period = Math.max(1, sg.card.params.periodTicks ?? 90);
    const until = this.tick < RAIL_CANNON_FIRST_TICK ? RAIL_CANNON_FIRST_TICK - this.tick : (period - ((this.tick - RAIL_CANNON_FIRST_TICK) % period)) % period;
    return until > 0 && until <= 18 ? 1 - until / 18 : 0;
  }

  /** N3 orbiter positions around the ship (playfield px). */
  orbiters(): readonly PreviewOrbiter[] {
    const o = this.spec.orbit;
    if (o === null || this.orbitCount <= 0) return [];
    const out: PreviewOrbiter[] = [];
    const step = Math.trunc(1024 / Math.max(1, o.cap));
    for (let k = 0; k < this.orbitCount; k++) {
      const ang = (this.tick * o.angVelAng + k * step) & ANGLE_MASK;
      out.push({
        x: this.playerX + (fxCos(ang) * o.radiusPx) / FX_SCALE,
        y: this.playerY + (fxSin(ang) * o.radiusPx) / FX_SCALE,
        ang,
      });
    }
    return out;
  }

  /** Update weaving plane position and `1..4` trailing Volt Wing-Pods for `t`. */
  private syncPlaneAndPods(t: number): void {
    if (this.weaponId === 'wpn_seeker') {
      const prevPlayerX = this.playerX;
      const weaveAng = (t * 8) & ANGLE_MASK;
      this.playerX = PREVIEW_PLAYER_X + (fxSin(weaveAng) * WASP_WEAVE_AMP_PX) / FX_SCALE;
      const steer = fxCos(weaveAng) / FX_SCALE;
      this.weaveSteer = steer;
      const podCount = Math.min(this.level, 4);
      const focusedNow = this.isFocusedPreview(t);
      const snapped = !focusedNow && this.brakeSnapTicks > 0;
      const maxSwivel = this.seekerRanks[1] >= 1 ? WASP_WHIP_SWIVEL_ANG : WASP_BASE_SWIVEL_ANG;
      const focusY = PREVIEW_PLAYER_Y - WASP_RETICLE_RANGE_PX;
      if (focusedNow) {
        // D-097 Option 1 Focus Lock: freeze relative pod offsets & base swivel angles, translating rigidly with the plane.
        if (this.waspFocusLockedOffsets === null || this.waspFocusLockedOffsets.length !== podCount) {
          this.waspFocusLockedOffsets =
            this.pods.length === podCount
              ? this.pods.map((pod) => ({
                  dx: pod.x - prevPlayerX,
                  dy: pod.y - PREVIEW_PLAYER_Y,
                  aimAng: pod.aimAng,
                }))
              : Array.from({ length: podCount }, (_, k) => ({
                  dx: 0,
                  dy: (k + 1) * WASP_PREVIEW_POD_LAG_PX,
                  aimAng: ANGLE_UP,
                }));
        }
        this.pods.length = 0;
        for (let k = 0; k < podCount; k++) {
          const locked = this.waspFocusLockedOffsets[k]!;
          const px = Math.max(4, Math.min(PLAYFIELD_W_PX - 4, this.playerX + locked.dx));
          const py = PREVIEW_PLAYER_Y + locked.dy;
          let aimAng = locked.aimAng;
          if (this.seekerRanks[0] >= 1) {
            let tx = this.playerX;
            if (this.seekerRanks[0] >= 2) {
              if (podCount >= 4) tx += k === 2 ? -WASP_LATTICE_CROSS_PX : k === 3 ? WASP_LATTICE_CROSS_PX : 0;
              else if (podCount === 3) tx += k === 1 ? -WASP_LATTICE_CROSS_PX : k === 2 ? WASP_LATTICE_CROSS_PX : 0;
              else if (podCount === 2) tx += k === 0 ? -WASP_LATTICE_CROSS_PX / 2 : WASP_LATTICE_CROSS_PX / 2;
            }
            aimAng = headingAng(tx - px, focusY - py);
          }
          this.pods.push({ x: px, y: py, aimAng, snapped: false });
        }
        return;
      }
      this.waspFocusLockedOffsets = null;
      this.pods.length = 0;
      for (let k = 0; k < podCount; k++) {
        let px: number;
        let py: number;
        if (snapped) {
          const [ox, oy] = podCount === 1 ? [0, -12] : WASP_SNAP_OFFSETS[k]!;
          px = this.playerX + ox;
          py = PREVIEW_PLAYER_Y + oy;
        } else {
          const tLag = Math.max(0, t - (k + 1) * 7);
          const lagAng = (tLag * 8) & ANGLE_MASK;
          px = PREVIEW_PLAYER_X + (fxSin(lagAng) * WASP_WEAVE_AMP_PX) / FX_SCALE;
          py = PREVIEW_PLAYER_Y + (k + 1) * WASP_PREVIEW_POD_LAG_PX;
        }
        const aimAng = snapped ? ANGLE_UP : (ANGLE_UP - Math.round(steer * maxSwivel)) & ANGLE_MASK;
        this.pods.push({ x: px, y: py, aimAng, snapped });
      }
      return;
    }
    if (this.weaponId === 'wpn_chakram') {
      const focusedNow = this.isFocusedPreview(t);
      const maxStep = focusedNow ? 1.85 : 3.5;
      const amp = this.chakramRanks[1] >= 1 ? CHAKRAM_CURVE_WEAVE_AMP_PX : CHAKRAM_WEAVE_AMP_PX;
      const weaveAng = (t * CHAKRAM_WEAVE_ANG_STEP) & ANGLE_MASK;
      let wantX = PREVIEW_PLAYER_X + (fxSin(weaveAng) * amp) / FX_SCALE;
      // Smoothly glide at capped ship speed toward the nearest descending returning core disc's projected catch X
      // so the preview demonstrates catching returning discs cleanly without altering disc ballistics.
      let bestDistY = Infinity;
      for (const s of this.shots) {
        if (s.kind !== 'chakram_disc' && s.kind !== 'chakram_glaive') continue;
        if (s.returnPhase !== 2 || (s.shotClass > 1 && s.shotClass !== 4) || s.vy <= 0.5) continue;
        const dy = this.playerY - s.y;
        if (dy < -4 || dy > 140) continue;
        if (dy < bestDistY) {
          bestDistY = dy;
          const projX = s.x + (s.vx * Math.max(0, dy)) / s.vy;
          wantX = Math.max(48, Math.min(PLAYFIELD_W_PX - 48, projX));
        }
      }
      const prevX = this.playerX;
      const dx = Math.max(-maxStep, Math.min(maxStep, wantX - prevX));
      this.playerX = t === 0 ? PREVIEW_PLAYER_X : prevX + dx;
      this.weaveSteer =
        t === 0 ? 1 : Math.abs(dx) > 0.05 ? Math.max(-1, Math.min(1, dx / maxStep)) : fxCos(weaveAng) / FX_SCALE;
      this.pods.length = 0;
      return;
    }
    if (this.weaponId === 'wpn_flame' && this.flameRanks[1] >= 1) {
      if (!this.isFocusedPreview(t)) {
        const weaveAng = (this.flameWeaveTicks * FLAME_WEAVE_ANG_STEP) & ANGLE_MASK;
        this.playerX = PREVIEW_PLAYER_X + (fxSin(weaveAng) * FLAME_WEAVE_AMP_PX) / FX_SCALE;
        this.weaveSteer = fxCos(weaveAng) / FX_SCALE;
      } else {
        this.weaveSteer = 0;
      }
      this.pods.length = 0;
      return;
    }
    this.playerX = PREVIEW_PLAYER_X;
    this.weaveSteer = 0;
    this.pods.length = 0;
  }

  /** Fractional fire-cadence accumulator matching sim `applyOverhaulCadence` (bps remainder carried across volleys). */
  private applyCadenceBps(baseCooldown: number, cadenceBonusBps: number): number {
    if (cadenceBonusBps <= 0) {
      this.cadenceAccumBps = 0;
      return Math.max(1, baseCooldown);
    }
    const savedBps = divTrunc(baseCooldown * cadenceBonusBps * BPS, BPS + cadenceBonusBps);
    const accum = this.cadenceAccumBps + savedBps;
    const wholeSaved = divTrunc(accum, BPS);
    this.cadenceAccumBps = accum - wholeSaved * BPS;
    return Math.max(1, baseCooldown - wholeSaved);
  }

  private effectiveCooldown(): number {
    if (this.weaponId === 'wpn_seeker' && this.overdriveActive) {
      return this.applyCadenceBps(this.cooldown, 1_500);
    }
    if (this.weaponId === 'wpn_flame' && this.flameRanks[1] >= 1 && !this.isFocusedPreview(this.tick)) {
      return this.applyCadenceBps(this.cooldown, 1_500);
    }
    if (this.weaponId === 'wpn_chakram' && this.catchChainStacks > 0) {
      const baseBonus = this.catchChainStacks * CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS;
      const chainBonus = this.chakramRanks[1] >= 2 ? divTrunc(1_200 * this.catchChainStacks, CHAKRAM_TEMPO_MAX_STACKS) : 0;
      return this.applyCadenceBps(this.cooldown, baseBonus + chainBonus);
    }
    this.cadenceAccumBps = 0;
    return this.cooldown;
  }

  /** Advance one 60 Hz tick. */
  step(): void {
    this.syncPlaneAndPods(this.tick);
    if (this.fireTimer <= 0) {
      this.fire();
      this.fireTimer = this.effectiveCooldown();
    }
    this.fireTimer--;
    this.fireRailCannon();
    this.stepWeaponOverhauls();
    if (this.weaponId === 'wpn_flame' && this.flameRanks[1] >= 1 && !this.isFocusedPreview(this.tick)) {
      this.flameWeaveTicks++;
    }
    this.tick++;

    if (this.brakeSnapTicks > 0) this.brakeSnapTicks--;
    if (this.catchSurgeTicks > 0) this.catchSurgeTicks--;
    if (this.catchChainStacks > 0) {
      if (this.catchChainTicks > 0) {
        this.catchChainTicks--;
      }
      if (this.catchChainTicks <= 0) {
        this.catchChainStacks--;
        this.catchChainTicks = this.catchChainStacks > 0 ? CHAKRAM_TEMPO_DECAY_STEP_TICKS : 0;
        if (this.catchChainStacks === 0) this.catchSurgeTicks = 0;
      }
    } else if (this.catchChainTicks > 0) {
      this.catchChainTicks = 0;
    }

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
      if (s.kind === 'chakram_disc' || s.kind === 'chakram_glaive') {
        const dead = this.stepChakramShot(s);
        if (dead) this.shots.splice(i, 1);
        continue;
      }
      if (s.kind === 'rail_slug') {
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
      let pinnedAtCap = false;
      if (!exempt && this.hardRangeCapPx > 0 && PREVIEW_PLAYER_Y - s.y >= this.hardRangeCapPx) {
        s.y = PREVIEW_PLAYER_Y - this.hardRangeCapPx;
        pinnedAtCap = true;
      }
      const rangeEnd = pinnedAtCap || s.age > s.maxAge;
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

  /** Periodic preview procs for Iron Bastion BARRAGE II/III & BASTION I–II and Wasp WHIP II/III & ESCORT I. */
  private stepWeaponOverhauls(): void {
    if (this.weaponId === 'wpn_flame') {
      if (this.flameRanks[1] >= 2 && !this.isFocusedPreview(this.tick)) {
        this.flameMineCharge++;
        const minePeriod = Math.max(1, this.spec.anchor?.card.params.periodTicks ?? 60);
        if (this.flameMineCharge >= minePeriod) {
          this.flameMineCharge = 0;
          const wallY = this.hardRangeCapPx > 0 ? PREVIEW_PLAYER_Y - this.hardRangeCapPx : PREVIEW_TARGET_Y;
          const mineR = this.spec.anchor?.radiusPx ?? 24;
          this.plantAnchor(this.playerX, wallY + mineR, true);
        }
      }
      if (this.flameRanks[2] >= 1) {
        const period = this.flameRanks[2] >= 2 ? 45 : 60;
        if (this.tick > 0 && this.tick % period === 0) {
          this.sparks.push({
            x: this.playerX,
            y: this.playerY,
            x2: this.playerX,
            y2: this.playerY,
            age: 0,
            kind: 'flak_wall',
            family: 2,
            feature: OVERHAUL_FEATURE.behavior,
            r: 96,
          });
        }
      }
      return;
    }
    if (this.weaponId !== 'wpn_seeker' || this.pods.length === 0) return;
    // WHIP II Brake Snap: at each unfocused weave reversal apex, snap trailing pods forward with a volt burst.
    if (this.seekerRanks[1] >= 2 && !this.isFocusedPreview(this.tick) && this.tick > 0 && (this.tick & 63) === 32) {
      this.brakeSnapTicks = 12;
      this.syncPlaneAndPods(this.tick);
      for (const pod of this.pods) {
        this.sparks.push({ x: pod.x, y: pod.y, x2: pod.x, y2: pod.y, age: 0, kind: 'snap_burst', family: 1, feature: OVERHAUL_FEATURE.behavior, r: 16 });
      }
    }
    // WHIP III Volt Overdrive: discharge jagged volt arcs from pods toward targets during overdrive window.
    if (this.overdriveActive && this.tick % 12 === 0) {
      const pod = this.pods[(this.tick / 12) % this.pods.length]!;
      let nearest = this.targets[0]!;
      let bestD2 = Infinity;
      for (const t of this.targets) {
        const dx = t.x - pod.x;
        const dy = t.y - pod.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) {
          bestD2 = d2;
          nearest = t;
        }
      }
      nearest.flash = Math.max(nearest.flash, 3);
      this.sparks.push({ x: pod.x, y: pod.y, x2: nearest.x, y2: nearest.y, age: 0, kind: 'arc', family: 1, feature: OVERHAUL_FEATURE.behavior });
    }
    // ESCORT I Pod Cutters: periodic ordnance-cutting zaps around trailing pods.
    if (this.seekerRanks[2] >= 1 && this.tick % 14 === 6) {
      const pod = this.pods[Math.floor(this.tick / 14) % this.pods.length]!;
      const side = ((this.tick / 14) & 1) === 0 ? -1 : 1;
      this.sparks.push({
        x: pod.x,
        y: pod.y,
        x2: pod.x + side * 16,
        y2: pod.y - 12,
        age: 0,
        kind: 'cutter_zap',
        family: 2,
        feature: OVERHAUL_FEATURE.behavior,
      });
    }
  }

  /** Two-phase Kinetic Chakram boomerang kinematics (`0` outbound → `1` apex hover → `2` return & catch). */
  private stepChakramShot(s: PreviewShot): boolean {
    s.trail.push({ x: s.x, y: s.y });
    if (s.trail.length > CHAKRAM_TRAIL_MAX) s.trail.shift();

    if (s.returnPhase === 0) {
      const rem = s.outboundRemPx ?? 0;
      const step = rem > 0 && s.age + 1 >= s.apexTicks ? rem / Math.max(1e-6, Math.hypot(s.vx, s.vy)) : 1;
      s.x += s.vx * step;
      s.y += s.vy * step;
      s.age++;
      if (s.bounces > 0 && (s.x < 4 || s.x > PLAYFIELD_W_PX - 4)) {
        s.x = s.x < 4 ? 8 - s.x : 2 * (PLAYFIELD_W_PX - 4) - s.x;
        s.vx = -s.vx;
        s.bounces--;
        this.sparks.push({ x: s.x, y: s.y, x2: s.x, y2: s.y, age: 0, kind: 'parry_flash', family: 1, feature: OVERHAUL_FEATURE.lanes });
      }
      this.collide(s);
      if (s.age >= s.apexTicks || s.y <= CHAKRAM_APEX_TOP_Y_PX) {
        s.returnPhase = 1;
        s.vx = 0;
        s.vy = 0;
        s.apexTicks = s.firedFocused && this.chakramRanks[0] >= 2 ? CHAKRAM_SAW_HOVER_TICKS : CHAKRAM_DEFAULT_HOVER_TICKS;
        if (this.spec.anchor?.variant === 'vortex') {
          this.plantAnchor(s.x, s.y);
        }
      }
      return false;
    }

    if (s.returnPhase === 1) {
      s.age++;
      s.apexTicks--;
      if (s.firedFocused && this.chakramRanks[0] >= 2 && s.apexTicks % 5 === 0) {
        this.sparks.push({ x: s.x, y: s.y, x2: s.x, y2: s.y, age: 0, kind: 'saw_spark', family: 0, feature: OVERHAUL_FEATURE.behavior });
      }
      if (s.apexTicks <= 0) {
        s.returnPhase = 2;
        s.apexTicks = 0;
        s.hit.clear();
        const bankBonus = this.chakramRanks[1] >= 3 && s.bounces < (this.spec.wallBounces?.count ?? 0) ? 1.2 : 1;
        const lanceBonus = s.firedFocused && this.chakramRanks[0] >= 1 ? 1.15 : 1;
        // Return speed scales from the base 8.5 px/t return speed (matching sim `computeReturnSpeedFx`), aimed straight at the pilot's apex spot.
        const retSpeed = CHAKRAM_BASE_RETURN_SPEED_PX * lanceBonus * bankBonus;
        const wantAng = Math.atan2(this.playerY - s.y, this.playerX - s.x);
        s.vx = Math.cos(wantAng) * retSpeed;
        s.vy = Math.sin(wantAng) * retSpeed;
      }
      return false;
    }

    // Phase 2: pure ballistic return to apex spot (Curve Pull adds gentle 4 Ang/t upper-half arc above `playerY - 52 px`, zero U-turns).
    s.age++;
    s.apexTicks++;
    const turnLimit = CHAKRAM_RETURN_TURN_RAD + (this.chakramRanks[1] >= 1 ? CHAKRAM_CURVE_TURN_BONUS_RAD : 0);
    if (turnLimit > 0 && s.vy > 0 && s.y < this.playerY - CHAKRAM_RETURN_COMMIT_DY_PX) {
      const curSpeed = Math.hypot(s.vx, s.vy) || CHAKRAM_BASE_RETURN_SPEED_PX;
      const curAng = Math.atan2(s.vy, s.vx);
      const wantAng = Math.atan2(this.playerY - s.y, this.playerX - s.x);
      const delta = normalizeAngleDiff(wantAng - curAng);
      const nextAng = curAng + Math.max(-turnLimit, Math.min(turnLimit, delta));
      if (Math.sin(nextAng) > 0) {
        s.vx = Math.cos(nextAng) * curSpeed;
        s.vy = Math.sin(nextAng) * curSpeed;
      }
    }
    s.x += s.vx;
    s.y += s.vy;
    this.collide(s);

    if (this.chakramRanks[2] >= 1 && s.apexTicks % 8 === 4) {
      this.sparks.push({ x: s.x, y: s.y, x2: s.x, y2: s.y, age: 0, kind: 'parry_flash', family: 2, feature: OVERHAUL_FEATURE.behavior });
    }

    if (s.apexTicks >= CHAKRAM_MIN_RETURN_CATCH_TICKS) {
      const dx = s.x - this.playerX;
      const dy = s.y - this.playerY;
      if (dx * dx + dy * dy <= CHAKRAM_CATCH_RADIUS_PX * CHAKRAM_CATCH_RADIUS_PX) {
        this.sparks.push({
          x: this.playerX,
          y: this.playerY,
          x2: this.playerX,
          y2: this.playerY,
          age: 0,
          kind: 'catch_glint',
          feature: OVERHAUL_FEATURE.lanes,
        });
        if (s.shotClass <= 1 || s.shotClass === 4) {
          const holdTicks = this.chakramRanks[1] >= 2 ? 180 : CHAKRAM_CATCH_SURGE_TICKS;
          this.catchSurgeTicks = holdTicks;
          this.catchChainTicks = holdTicks;
          this.lastCatchAnyPlusOne = this.tick + 1;
          if (
            this.lastTempoGainPlusOne === 0 ||
            this.tick - (this.lastTempoGainPlusOne - 1) >= CHAKRAM_TEMPO_GAIN_COOLDOWN_TICKS
          ) {
            this.lastTempoGainPlusOne = this.tick + 1;
            this.catchChainStacks = Math.min(CHAKRAM_TEMPO_MAX_STACKS, this.catchChainStacks + 1);
          }
        }
        return true;
      }
    }

    const offscreen = s.y > PLAYFIELD_H_PX + 8 || s.x < -8 || s.x > PLAYFIELD_W_PX + 8;
    if (offscreen) {
      this.handleChakramCoreMiss(s);
      return true;
    }
    return s.age > s.maxAge;
  }

  /** Missed returning core disc drops `-1` Kinetic Tempo stack (10t miss rate limit; 30t Catch Chain grace). */
  private handleChakramCoreMiss(s: PreviewShot): void {
    if (s.shotClass > 1 && s.shotClass !== 4) return;
    if (this.catchChainStacks <= 0) return;
    const grace = this.chakramRanks[1] >= 2 ? CHAKRAM_MISS_CATCH_GRACE_CHAIN_TICKS : CHAKRAM_MISS_CATCH_GRACE_BASE_TICKS;
    if (grace > 0 && this.lastCatchAnyPlusOne > 0 && this.tick - (this.lastCatchAnyPlusOne - 1) < grace) return;
    if (this.lastTempoMissPlusOne > 0 && this.tick - (this.lastTempoMissPlusOne - 1) < CHAKRAM_TEMPO_MISS_COOLDOWN_TICKS) return;
    this.lastTempoMissPlusOne = this.tick + 1;
    this.catchChainStacks = Math.max(0, this.catchChainStacks - 1);
    if (this.catchChainStacks === 0) {
      this.catchChainTicks = 0;
      this.catchSurgeTicks = 0;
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

    const focusedNow = this.isFocusedPreview(this.tick);
    // Kinetic Chakram SAWLANCE III: every 3rd focused throw fuses core emitters into a Grand Glaive.
    const isGuillotineVolley = this.weaponId === 'wpn_chakram' && focusedNow && this.chakramRanks[0] >= 3 && volley % 3 === 2;
    let emittedGuillotineCore = false;

    this.emitters.forEach((e, lane) => {
      let speedBps: number;
      if (this.weaponId === 'wpn_chakram') {
        // Outbound Chakram throws start at 10_000 bps (11 px/t) and accelerate with live Kinetic Tempo / Catch Chain stacks.
        speedBps = BPS + this.catchChainStacks * CHAKRAM_TEMPO_SPEED_PER_STACK_BPS;
        if (this.chakramRanks[1] >= 2 && this.catchChainStacks > 0) {
          speedBps = Math.max(speedBps, BPS + divTrunc(3_000 * this.catchChainStacks, CHAKRAM_TEMPO_MAX_STACKS));
        }
      } else {
        speedBps = spec.speedBps;
      }
      const speedFx = speedBps === BPS ? e.speedFx : divTrunc(e.speedFx * speedBps, BPS);
      const effectiveConeBps =
        this.weaponId === 'wpn_chakram'
          ? focusedNow && this.chakramRanks[0] >= 1
            ? spec.coneBps
            : BPS
          : this.weaponId === 'wpn_flame'
            ? focusedNow && this.flameRanks[0] >= 1
              ? spec.coneBps
              : BPS
            : spec.coneBps;
      const spreadAng = effectiveConeBps === BPS ? e.spreadAng : divTrunc(e.spreadAng * effectiveConeBps, BPS);
      const effectiveRangeFx = capFx > 0 ? Math.min(e.rangeFx, capFx) : e.rangeFx;
      const maxAge = Math.max(
        1,
        capFx > 0
          ? Math.ceil(effectiveRangeFx / Math.max(1, speedFx))
          : Math.trunc(effectiveRangeFx / Math.max(1, speedFx)),
      );
      const speedPx = speedFx / FX_SCALE;
      const baseSpeedPx = e.speedFx / FX_SCALE;
      const halfCount = e.count >> 1;
      const sweepSide: -1 | 0 | 1 = e.sweepSide ?? 0;
      const radiusPx = e.hitboxRadiusFx / FX_SCALE;
      const shotClass = e.shotClass ?? 0;

      if (this.weaponId === 'wpn_chakram' && isGuillotineVolley && shotClass <= 1) {
        if (emittedGuillotineCore) return;
        emittedGuillotineCore = true;
        const { ticks: gApexTicks, remPx: outboundRemPx } = chakramOutbound(CHAKRAM_GUILLOTINE_RANGE_PX * FX_SCALE, speedFx);
        this.shots.push(
          this.baseShot({
            x: this.playerX,
            y: this.playerY - e.muzzleOffsetFx / FX_SCALE,
            vx: 0,
            vy: -speedPx,
            speed: speedPx,
            baseSpeed: baseSpeedPx,
            firedFocused: focusedNow,
            maxAge: gApexTicks + 140,
            radius: CHAKRAM_GUILLOTINE_RADIUS_PX,
            kind: 'chakram_glaive',
            family: 0,
            feature: OVERHAUL_FEATURE.surge,
            shotClass: 4,
            pierce: 99,
            bounces,
            returnPhase: 0,
            apexTicks: gApexTicks,
            outboundRemPx,
          }),
        );
        return;
      }

      for (let i = 0; i < e.count; i++) {
        let ang: number;
        let kind: PreviewShotKind;
        let tendrilIdx = -1;
        let x = this.playerX + (e.offsetXFx ?? 0) / FX_SCALE;
        let y = this.playerY - e.muzzleOffsetFx / FX_SCALE;
        let pierce = e.pierce + this.extraPierce;
        let shotMaxAge = maxAge;
        let apexTicks = 0;
        let outboundRemPx = 0;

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
          let offsetAng = fanOffset(spreadAng, e.count, i);
          if (!focusedNow && this.flameRanks[1] >= 1 && e.spreadAng !== 0 && this.flameMaxHalfSpreadAng > 0) {
            const leanAng = Math.round(this.weaveSteer * FLAME_STRAFE_LEAN_MAX_ANG);
            // Match sim `recoilStrafeLeanAng` (flame.ts:735-740): strafe-side-only proportional lean.
            if (leanAng !== 0 && offsetAng !== 0 && (offsetAng > 0) === (leanAng > 0)) {
              offsetAng += divTrunc(leanAng * Math.abs(offsetAng), this.flameMaxHalfSpreadAng);
            }
          }
          ang = (ANGLE_UP + offsetAng) & ANGLE_MASK;
          kind = 'flame';
        } else if (this.weaponId === 'wpn_beam') {
          ang = (ANGLE_UP + fanOffset(spreadAng, e.count, i)) & ANGLE_MASK;
          kind = 'beam';
        } else if (this.weaponId === 'wpn_seeker') {
          if (shotClass === 1) {
            ang = ANGLE_UP;
            kind = 'seeker_hull';
            x = this.playerX + (e.count === 2 ? (i < halfCount ? -WASP_HULL_TWIN_OFFSET_PX : WASP_HULL_TWIN_OFFSET_PX) : (e.offsetXFx ?? 0) / FX_SCALE);
          } else {
            const podIdx = e.tendrilIdx ?? 0;
            const pod = this.pods[podIdx];
            if (pod === undefined) continue;
            tendrilIdx = podIdx;
            ang = pod.aimAng;
            kind = 'seeker_pod';
            x = pod.x;
            y = pod.y;
            if (e.count === 2) {
              const sign = i === 0 ? -1 : 1;
              x += (-fxSin(ang) * sign * 3) / FX_SCALE;
              y += (fxCos(ang) * sign * 3) / FX_SCALE;
            }
          }
        } else if (this.weaponId === 'wpn_chakram') {
          let offsetAng = fanOffset(spreadAng, e.count, i);
          if (!focusedNow && this.chakramRanks[1] >= 1) {
            const skew = Math.round(this.weaveSteer * 128);
            if (shotClass <= 1 && this.level <= 2) offsetAng += Math.trunc(skew / 4);
            else if (shotClass > 1 && offsetAng !== 0 && (offsetAng > 0) === (skew > 0)) {
              offsetAng += shotClass === 2 && this.level >= 5 ? Math.trunc(skew / 2) : skew;
            }
          }
          ang = (ANGLE_UP + offsetAng) & ANGLE_MASK;
          kind = 'chakram_disc';
          ({ ticks: apexTicks, remPx: outboundRemPx } = chakramOutbound(e.rangeFx, speedFx));
          shotMaxAge = apexTicks + 140;
          pierce = 99;
        } else {
          // 1989 Fire Shark Flamer: static 0° center core + continuous back-and-forth side sweeps (zero resets!)
          tendrilIdx = e.tendrilIdx ?? lane;
          if (sweepSide === 0) {
            ang = ANGLE_UP;
            kind = 'flamer_core';
          } else {
            // Dragon Breath Capstone: every flank tendril locks forward into one surging furnace wall.
            const offAng = dragonLock ? DRAGON_LOCK_ANG : computeFlamerSweepOffsetAng(this.tier, e, flamerTickForVolley, this.spec.sweepArcBonusAng);
            ang = (ANGLE_UP + sweepSide * offAng) & ANGLE_MASK;
            kind = 'flamer_sweep';
          }
        }

        const family =
          dragonLock && kind === 'flamer_sweep'
            ? (spec.surge?.familyIndex ?? -1)
            : bounces > 0 && (this.weaponId === 'wpn_spread' || this.weaponId === 'wpn_chakram')
              ? bounceFamily
              : spec.reshapeFamily;

        this.shots.push({
          x,
          y,
          vx: fxMul(fxCos(ang), speedFx) / FX_SCALE,
          vy: fxMul(fxSin(ang), speedFx) / FX_SCALE,
          speed: speedPx,
          baseSpeed: baseSpeedPx,
          firedFocused: focusedNow,
          age: 0,
          maxAge: shotMaxAge,
          radius: radiusPx,
          kind,
          lane,
          shotClass,
          tendrilIdx,
          sweepSide,
          pierce,
          homingTargetIdx: -1,
          trail: [],
          hit: new Set<number>(),
          family,
          feature: dragonLock && kind === 'flamer_sweep' ? OVERHAUL_FEATURE.surge : OVERHAUL_FEATURE.lanes,
          fused: false,
          bounces: this.weaponId === 'wpn_spread' || this.weaponId === 'wpn_chakram' ? bounces : 0,
          returnPhase: 0,
          apexTicks,
          outboundRemPx,
          carrier: false,
        });
      }
    });

    this.fireExtraLanes();
    this.fireFuseOrb(volley);
    if (this.weaponId === 'wpn_flame' && focusedNow && this.flameRanks[0] >= 3) {
      const wallY = this.hardRangeCapPx > 0 ? PREVIEW_PLAYER_Y - this.hardRangeCapPx : PREVIEW_TARGET_Y;
      this.sparks.push({
        x: this.playerX,
        y: wallY + FLAME_SMOKE_RADIUS_PX,
        x2: this.playerX,
        y2: wallY + FLAME_SMOKE_RADIUS_PX,
        age: 0,
        kind: 'plume',
        family: 0,
        feature: OVERHAUL_FEATURE.behavior,
        r: FLAME_SMOKE_RADIUS_PX,
      });
    }
    if (this.weaponId === 'wpn_flamer') {
      this._flamerTick += this.cooldown;
    }
  }

  private baseShot(
    over: Pick<PreviewShot, 'x' | 'y' | 'vx' | 'vy' | 'speed' | 'maxAge' | 'radius' | 'kind' | 'family' | 'feature'> &
      Partial<Pick<PreviewShot, 'baseSpeed' | 'firedFocused' | 'pierce' | 'homingTargetIdx' | 'shotClass' | 'carrier' | 'hit' | 'fused' | 'bounces' | 'returnPhase' | 'apexTicks' | 'outboundRemPx'>>,
  ): PreviewShot {
    return {
      baseSpeed: over.speed,
      firedFocused: false,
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
      returnPhase: 0,
      apexTicks: 0,
      carrier: false,
      ...over,
    };
  }

  /** Extra Overhaul lanes: Wide Sweep outer darts, Refraction flank beams, Hydra ember darts. */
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
      const x = this.playerX;
      if (this.weaponId === 'wpn_beam') {
        off = ex.flankAng > 0 ? ex.flankAng : 20;
        kind = 'beam';
        shotClass = 2;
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
          y: this.playerY - e0.muzzleOffsetFx / FX_SCALE,
          vx: fxMul(fxCos(ang), speedFx) / FX_SCALE,
          vy: fxMul(fxSin(ang), speedFx) / FX_SCALE,
          speed: speedPx,
          maxAge: Math.max(1, Math.trunc(rangeFx / Math.max(1, speedFx))),
          radius: kind === 'beam' ? 3 : Math.max(1, e0.hitboxRadiusFx / FX_SCALE - 1),
          kind,
          family: ex.familyIndex,
          feature: OVERHAUL_FEATURE.extra,
          shotClass,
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

  /** Range-end triggers: fuse orbs burst into plume rings; Iron Bastion shells detonate into flak airbursts at the 150–180 px wall. */
  private onRangeEnd(s: PreviewShot): void {
    if (s.kind === 'fuse_orb') {
      this.detonateOrb(s);
      return;
    }
    if (s.kind === 'flame') {
      const wallY = this.hardRangeCapPx > 0 ? Math.max(s.y, PREVIEW_PLAYER_Y - this.hardRangeCapPx) : s.y;
      const craterR = this.flameRanks[1] >= 1 ? 22 : 10;
      this.sparks.push({ x: s.x, y: wallY, x2: s.x, y2: wallY, age: 0, kind: 'flak_wall', family: s.family, feature: s.feature, r: craterR });
      if (this.flameRanks[1] >= 1) {
        this.sparks.push({ x: s.x, y: wallY, x2: s.x, y2: wallY, age: 0, kind: 'splash', family: 1, feature: OVERHAUL_FEATURE.behavior });
      }
      return;
    }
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

  /** N2 plant with merge-refresh and per-pilot cap (optionally recycling the oldest anchor on overflow). */
  private plantAnchor(x: number, y: number, recycleOldest = false): void {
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
    if (this.anchors.length >= an.cap) {
      if (!recycleOldest) return;
      this.anchors.shift();
    }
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
    // Rolling Barrage (`wpn_flame` BARRAGE III): render flak-curtain links bridging consecutive Drop Mines.
    if (this.weaponId === 'wpn_flame' && this.flameRanks[1] >= 3 && this.anchors.length >= 2 && this.tick % 4 === 0) {
      for (let i = 1; i < this.anchors.length; i++) {
        const a = this.anchors[i - 1]!;
        const b = this.anchors[i]!;
        this.sparks.push({ x: a.x, y: a.y, x2: b.x, y2: b.y, age: 0, kind: 'leap', family: 1, feature: OVERHAUL_FEATURE.anchor });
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

  /** On-hit N1 / N2 / weapon hooks (flak shards, prism split, Tesla pylon every 10th hit, Concussion shove wave). */
  private onHitOverhaul(s: PreviewShot, ti: number): void {
    const t = this.targets[ti]!;
    if (this.weaponId === 'wpn_flame' && s.firedFocused && this.flameRanks[0] >= 2) {
      this.sparks.push({
        x: t.x,
        y: t.y,
        x2: t.x,
        y2: t.y - 24,
        age: 0,
        kind: 'flak_wall',
        family: 0,
        feature: OVERHAUL_FEATURE.behavior,
        r: 14,
      });
    }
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
              baseSpeed: speed,
              firedFocused: false,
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
              returnPhase: 0,
              apexTicks: 0,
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
