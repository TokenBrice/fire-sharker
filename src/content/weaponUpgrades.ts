// Fire Sharker Refit v2 — Build-Defining Weapon Overhauls (docs/plans/refit-v2.md §4.1, §6).
//
// 45 cards = 5 weapons × 3 families × 3 ranks (I → II → III Capstone), stored per pilot in a
// `u16` local bitmask: `bit = familyIndex * 3 + (rank - 1)` (`0..8`). Offers are deterministic (0 RNG):
// the next rank of every unexhausted family. 5 picks with ≤ 1 Capstone → 12 distinct end builds/plane.
// Family order is the grammar: 0 = FOCUS (owns focused fire), 1 = FLIGHT (unfocused fire / movement),
// 2 = ROLE (side system, co-op angle). Each weapon's card seeds live in `./overhauls/<weapon>.ts`; this
// module keeps the types, helpers and catalog assembly.
//
// Each card declares its NET single-target boss ΔDPS in two states (Overhauls v3, D-076): `bossFloorDeltaBps`
// with the card's condition unmet and `bossPeakDeltaBps` with it fully met. A build's boss calibration target is
// `BPS_ONE + Σ floor` at condition 0 and `BPS_ONE + Σ peak` at condition 10_000, interpolated linearly between
// (`overhaulBossTargetBps` in `src/sim/systems/weapons/shared.ts`). `params` carries every structured integer
// tuning value the weapon behaviors consume.
// Pure integer data — zero floats, zero `Math.*`, zero raw `/`.
import { BEAM_BOSS_TARGET_CEILING_BPS, BEAM_OVERHAUL_SEEDS } from './overhauls/beam';
import { CHAKRAM_BOSS_TARGET_CEILING_BPS, CHAKRAM_OVERHAUL_SEEDS } from './overhauls/chakram';
import { FLAME_BOSS_TARGET_CEILING_BPS, FLAME_OVERHAUL_SEEDS } from './overhauls/flame';
import { FLAMER_BOSS_TARGET_CEILING_BPS, FLAMER_OVERHAUL_SEEDS } from './overhauls/flamer';
import { SEEKER_BOSS_TARGET_CEILING_BPS, SEEKER_OVERHAUL_SEEDS } from './overhauls/seeker';
import { SPREAD_BOSS_TARGET_CEILING_BPS, SPREAD_OVERHAUL_SEEDS } from './overhauls/spread';
import type { WeaponId } from './types';

export type UpgradeRank = 1 | 2 | 3;
export type UpgradeFamilyIndex = 0 | 1 | 2;
/** Family grammar by index: 0 FOCUS, 1 FLIGHT, 2 ROLE. */
export type UpgradeFamilyKind = 'focus' | 'flight' | 'role';

export type WeaponUpgradeFamilyId =
  | 'spread_buckshot'
  | 'spread_slipstream'
  | 'spread_flak'
  | 'flame_lance'
  | 'flame_napalm'
  | 'flame_backdraft'
  | 'beam_rail'
  | 'beam_refr'
  | 'beam_arc'
  | 'seeker_vector'
  | 'seeker_whip'
  | 'seeker_escort'
  | 'flamer_dragon'
  | 'flamer_hydra'
  | 'flamer_nova'
  | 'chakram_sawlance'
  | 'chakram_slingshot'
  | 'chakram_aegis';

export type WeaponUpgradeId =
  | 'wu_spread_buckshot_1'
  | 'wu_spread_buckshot_2'
  | 'wu_spread_buckshot_3'
  | 'wu_spread_slipstream_1'
  | 'wu_spread_slipstream_2'
  | 'wu_spread_slipstream_3'
  | 'wu_spread_flak_1'
  | 'wu_spread_flak_2'
  | 'wu_spread_flak_3'
  | 'wu_flame_lance_1'
  | 'wu_flame_lance_2'
  | 'wu_flame_lance_3'
  | 'wu_flame_napalm_1'
  | 'wu_flame_napalm_2'
  | 'wu_flame_napalm_3'
  | 'wu_flame_backdraft_1'
  | 'wu_flame_backdraft_2'
  | 'wu_flame_backdraft_3'
  | 'wu_beam_rail_1'
  | 'wu_beam_rail_2'
  | 'wu_beam_rail_3'
  | 'wu_beam_refr_1'
  | 'wu_beam_refr_2'
  | 'wu_beam_refr_3'
  | 'wu_beam_arc_1'
  | 'wu_beam_arc_2'
  | 'wu_beam_arc_3'
  | 'wu_seeker_vector_1'
  | 'wu_seeker_vector_2'
  | 'wu_seeker_vector_3'
  | 'wu_seeker_whip_1'
  | 'wu_seeker_whip_2'
  | 'wu_seeker_whip_3'
  | 'wu_seeker_escort_1'
  | 'wu_seeker_escort_2'
  | 'wu_seeker_escort_3'
  | 'wu_flamer_dragon_1'
  | 'wu_flamer_dragon_2'
  | 'wu_flamer_dragon_3'
  | 'wu_flamer_hydra_1'
  | 'wu_flamer_hydra_2'
  | 'wu_flamer_hydra_3'
  | 'wu_flamer_nova_1'
  | 'wu_flamer_nova_2'
  | 'wu_flamer_nova_3'
  | 'wu_chakram_sawlance_1'
  | 'wu_chakram_sawlance_2'
  | 'wu_chakram_sawlance_3'
  | 'wu_chakram_slingshot_1'
  | 'wu_chakram_slingshot_2'
  | 'wu_chakram_slingshot_3'
  | 'wu_chakram_aegis_1'
  | 'wu_chakram_aegis_2'
  | 'wu_chakram_aegis_3';

/** Shot primitive a card introduces (mirrors `SHOT_BEHAVIOR` in `v07SimTypes.ts`: 0/1/2/3). */
export type OverhaulPrimitive = 'standard' | 'fuse' | 'anchor' | 'orbit';

/**
 * Structured integer tuning for 1B weapon behaviors (all optional; absent = not applicable).
 * Units follow the suffix: Fx (Q24.8), Ticks (60 Hz), Bps (10_000 = 1.0×), Ang (Angle1024), Sub (HP ×100).
 */
export interface OverhaulParams {
  /** `FUSE_MODE` bitmask (`PROXY=1 | TIMER=2 | RANGE_END=4 | ON_HIT=8`). */
  readonly fuseMode?: number;
  /** N1 proximity trigger radius (non-boss enemies only). */
  readonly fuseTriggerRadiusFx?: number;
  /** N1 timer trigger. */
  readonly fuseTicks?: number;
  /** Child shots spawned per fuse trigger / kill burst (`genDepth = 1`, `0` boss damage unless noted). */
  readonly childCount?: number;
  /** Angular separation of split children. */
  readonly childSpreadAng?: number;
  /** Per-pilot cap on live sub-shots from this card (overflow flies unsplit deterministically). */
  readonly subShotCap?: number;
  /** Primary projectile keeps hitting boss parts normally after a non-boss fuse trigger. */
  readonly primaryContinuesToBoss?: boolean;
  /** Non-boss area radius (splash / blast / pool / shock-wake). */
  readonly splashRadiusFx?: number;
  /** Secondary area radius (burn leap / heavy cruise blast). */
  readonly secondaryRadiusFx?: number;
  /** Close-range gate measured from the shot origin. */
  readonly closeRangeFx?: number;
  /** Absolute travel range for a range-end trigger / burst. */
  readonly rangeFx?: number;
  /** Minimum / maximum distance band covered by a timer trigger. */
  readonly rangeMinFx?: number;
  readonly rangeMaxFx?: number;
  /** Extra pierce granted (non-boss unless noted). */
  readonly pierceBonus?: number;
  /** Side-wall bounces. */
  readonly wallBounces?: number;
  /** Extra `tierTotalDmgSub`-normalized projectiles per volley. */
  readonly extraProjectiles?: number;
  /** D-076: Focus Rank I can credit focused boss hits up to this share of a full tier volley, capped by actual convergence. */
  readonly convergeRefBps?: number;
  /** Cone width multiplier vs base pattern. */
  readonly coneBps?: number;
  /** Projectile speed multiplier. */
  readonly speedBps?: number;
  /** Fire cadence bonus (via `cadenceAccumBps`). */
  readonly cadenceBonusBps?: number;
  /** Far-distance damage falloff (`0` = none). */
  readonly farFalloffBps?: number;
  /** Fires on every Nth volley / micro / hit. */
  readonly everyNth?: number;
  /** Fires every N ticks. */
  readonly periodTicks?: number;
  /** Active duration in ticks. */
  readonly durationTicks?: number;
  /** Flank angle offset (Angle1024; 1024 = 360°). */
  readonly flankAng?: number;
  /** Additional sweep arc (Angle1024). */
  readonly sweepArcBonusAng?: number;
  /** Seeker turn-rate bonus (Angle1024 per tick). */
  readonly turnRateBonusAng?: number;
  /** Seeker launch coast override. */
  readonly coastTicks?: number;
  /** Beam core width bonus. */
  readonly coreWidthBonusFx?: number;
  /** Target-lock damage ramp ceiling. */
  readonly rampMaxBps?: number;
  /** Projectile speed (absolute). */
  readonly projectileSpeedFx?: number;
  /** Arc-chain hop count / hop range / boss hop limits. */
  readonly arcHops?: number;
  readonly arcRangeFx?: number;
  readonly arcBossHopsMax?: number;
  readonly arcBossHopBps?: number;
  /** Dedicated per-tick arc bolt budget. */
  readonly arcBoltsPerTick?: number;
  /** Fraction of `e.armorBps` shredded / penetrated. */
  readonly armorPenBps?: number;
  /** Non-boss burn DoT (SubHp per second). */
  readonly burnDpsSub?: number;
  /** Non-boss burn duration. */
  readonly burnTicks?: number;
  /** N2 anchor lifetime / radius / per-pilot cap / pulse interval. */
  readonly anchorTicks?: number;
  readonly anchorRadiusFx?: number;
  readonly anchorCap?: number;
  readonly anchorPulseTicks?: number;
  /** N2 16 px merge-refresh radius. */
  readonly mergeRadiusFx?: number;
  /** N3 orbit radius / per-pilot cap / angular velocity. */
  readonly orbitRadiusFx?: number;
  readonly orbitCap?: number;
  readonly orbitAngVelAng?: number;
  /** Optional contact reset interval (omitted keeps the hit list) and collision radius (default 3 px). */
  readonly orbitRearmTicks?: number;
  readonly orbitHitRadiusFx?: number;
  /** Destroys destructible enemy ordnance (missiles/mines/rockets); never standard bullets. */
  readonly cutsOrdnance?: boolean;
  /** Per-tick, per-pilot proc limit. */
  readonly procsPerTick?: number;
  /** Signed change to outer nozzle pairs (Sunspear trades −1 pair for L4 budget). */
  readonly nozzlePairDelta?: number;
  /* ---- Refit v2 superset (W1; W2 seats reuse these before asking for new fields) ---- */
  /** Absolute fan width while the card's mode is active (Choke 15° = 43). */
  readonly coneAng?: number;
  /** Max lean of a steered fan / beam / sweep driven by `steerBps` (Angle1024). */
  readonly steerMaxAng?: number;
  /** Reach multiplier (range / lane life). */
  readonly reachBps?: number;
  /** Flat reach bonus per step and its ceiling. */
  readonly reachBonusFx?: number;
  readonly reachBonusMaxFx?: number;
  /** Distance-banded damage: `nearDamageBps` inside `nearRangeFx`, `farDamageBps` beyond `farRangeFx` (from the shot origin). */
  readonly nearRangeFx?: number;
  readonly nearDamageBps?: number;
  readonly farRangeFx?: number;
  readonly farDamageBps?: number;
  /**
   * Close-range ramp (balance-v5): `nearPeakBps` within `nearInnerFx`, falling linearly to `nearDamageBps` at
   * `nearRangeFx`, then to ×1.00 at `nearOuterFx`. Never below the old step (`nearDamageBps` inside `nearRangeFx`).
   */
  readonly nearInnerFx?: number;
  readonly nearPeakBps?: number;
  readonly nearOuterFx?: number;
  /** Damage multiplier after a wall bounce. */
  readonly bounceDamageBps?: number;
  /** Unbroken Focus (`focusHoldTicks`) / standing-still (`stillHoldTicks`) thresholds. */
  readonly focusHoldTicks?: number;
  readonly stillHoldTicks?: number;
  /** JAM duration and fire-rate scale (0 = no fire, 5_000 = half rate); boss parts follow the §4.3 rule. */
  readonly jamTicks?: number;
  readonly jamScaleBps?: number;
  /** MARK / beacon duration. */
  readonly markTicks?: number;
  /** Guidance reticle distance ahead of the pilot and its held-Focus ceiling. */
  readonly reticleRangeFx?: number;
  readonly reticleMaxRangeFx?: number;
  /** Ordnance-intercept radius around either pilot. */
  readonly interceptRangeFx?: number;
  /** Loiter offset ahead of the pilot (Picket Line). */
  readonly loiterOffsetFx?: number;
  /** Partner proximity gate (co-op cards). */
  readonly partnerRangeFx?: number;
  /** Orbiters handed to the partner while inside `partnerRangeFx`. */
  readonly partnerOrbitCount?: number;
  /** Ray count of a co-op refraction fan. */
  readonly partnerFanCount?: number;
  /** Orbit radius ceiling (speed-scaled or partner-widened rings). */
  readonly orbitRadiusMaxFx?: number;
  /** Slow-field scale on enemy bullets (floored at 4_000 by the sim). */
  readonly slowScaleBps?: number;
  /** Half-width of a damaging link / wall segment. */
  readonly linkWidthFx?: number;
  /** Pickup pull radius (Solar Flare). */
  readonly pullRadiusFx?: number;
  /** Bomb-fragment gain multiplier (Recycler). */
  readonly fragmentBps?: number;
  /** Hits ground units too (arcs / links). */
  readonly hitsGround?: boolean;
  /** Cut missiles / rockets fly back at their launcher (`reflectOrdnance`). */
  readonly reflectsOrdnance?: boolean;
  /** The only card allowed to hit the core through live hardpoints (Rail Cannon, §4.4). */
  readonly bypassHardpointShield?: boolean;
}

export interface WeaponUpgradeFamilyDef {
  readonly id: WeaponUpgradeFamilyId;
  readonly weaponId: WeaponId;
  readonly familyIndex: UpgradeFamilyIndex;
  /** Family grammar (index 0 FOCUS, 1 FLIGHT, 2 ROLE). */
  readonly kind: UpgradeFamilyKind;
  /** Upper-case family badge, e.g. `FLAK`. */
  readonly name: string;
  readonly summary: string;
  /** Card IDs by rank (index 0 = rank I). */
  readonly cards: readonly [WeaponUpgradeId, WeaponUpgradeId, WeaponUpgradeId];
}

export interface WeaponUpgradeDef {
  readonly id: WeaponUpgradeId;
  readonly weaponId: WeaponId;
  readonly familyId: WeaponUpgradeFamilyId;
  readonly familyIndex: UpgradeFamilyIndex;
  readonly rank: UpgradeRank;
  /** `familyIndex * 3 + (rank - 1)`. */
  readonly bit: number;
  /** Rank III cards are Capstones (≤ 1 per run). */
  readonly isCapstone: boolean;
  readonly title: string;
  readonly subtitle: string;
  /** Concise mechanical summary shown on the Refit card. */
  readonly summary: string;
  /** Declared net single-target boss ΔDPS (bps, signed) with the card's condition unmet (condition 0). */
  readonly bossFloorDeltaBps: number;
  /** Declared net single-target boss ΔDPS (bps, signed) with the card's condition fully met (condition 10_000). */
  readonly bossPeakDeltaBps: number;
  /**
   * Weapon-wide ceiling (bps) on the build's boss calibration target, the same on all 9 cards of a weapon (from
   * `<W>_BOSS_TARGET_CEILING_BPS` in `./overhauls/<weapon>.ts`). At most `OVERHAUL_BOSS_BAND_MAX_BPS`.
   */
  readonly bossTargetCeilingBps: number;
  readonly primitive: OverhaulPrimitive;
  readonly params: OverhaulParams;
}

/** Runtime safety rail on total Overhaul boss-DPS scaling (`1.75×`, D-076). */
export const OVERHAUL_BOSS_BUDGET_BPS = 17_500;
/**
 * D-077 boss band per legal build, both condition states and both focus states: `[1.00×, 1.60×]` of the bare plane. No
 * card makes the plane weaker than the plain weapon, so every card's floor delta is ≥ 0 (Overhauls v4).
 */
export const OVERHAUL_BOSS_BAND_MIN_BPS = 10_000;
export const OVERHAUL_BOSS_BAND_MAX_BPS = 16_000;
/** Overhaul picks per full run (Core S1–S5 / Classic odd stages 1/3/5/7/9). */
export const MAX_OVERHAUL_PICKS = 5;
export const MAX_CAPSTONES_PER_RUN = 1;
export const UPGRADE_FAMILIES_PER_WEAPON = 3;
export const UPGRADE_RANKS_PER_FAMILY = 3;
/** Bits `0..8` populated. */
export const UPGRADE_MASK_ALL = 0x1ff;
/** Capstone bits (rank III of each family): 2, 5, 8. */
export const UPGRADE_CAPSTONE_MASK = 0b100_100_100;

/** One card seed (`./overhauls/<weapon>.ts`); ids, bits and ranks are derived by the assembly. */
export interface OverhaulCardSeed {
  readonly title: string;
  readonly subtitle: string;
  readonly summary: string;
  /** Boss ΔDPS (bps, signed) with the card's condition unmet. Costs that cut boss damage make it negative. */
  readonly bossFloorDeltaBps: number;
  /** Boss ΔDPS (bps, signed) with the card's condition fully met. Equal to the floor for an unconditional card. */
  readonly bossPeakDeltaBps: number;
  readonly primitive: OverhaulPrimitive;
  readonly params: OverhaulParams;
}

/** One family seed: `key` builds `<weapon>_<key>` and the card ids. */
export interface OverhaulFamilySeed {
  readonly key: string;
  readonly name: string;
  readonly summary: string;
  readonly cards: readonly [OverhaulCardSeed, OverhaulCardSeed, OverhaulCardSeed];
}

/** Per-weapon seeds in grammar order: [FOCUS, FLIGHT, ROLE]. */
export type OverhaulFamilySeeds = readonly [OverhaulFamilySeed, OverhaulFamilySeed, OverhaulFamilySeed];

const FAMILY_SEEDS: Readonly<Record<WeaponId, OverhaulFamilySeeds>> = {
  wpn_spread: SPREAD_OVERHAUL_SEEDS,
  wpn_flame: FLAME_OVERHAUL_SEEDS,
  wpn_beam: BEAM_OVERHAUL_SEEDS,
  wpn_seeker: SEEKER_OVERHAUL_SEEDS,
  wpn_flamer: FLAMER_OVERHAUL_SEEDS,
  wpn_chakram: CHAKRAM_OVERHAUL_SEEDS,
};

/** Per-weapon ceiling on the build's boss calibration target (seat-owned, `./overhauls/<weapon>.ts`). */
export const OVERHAUL_BOSS_TARGET_CEILING_BPS: Readonly<Record<WeaponId, number>> = {
  wpn_spread: SPREAD_BOSS_TARGET_CEILING_BPS,
  wpn_flame: FLAME_BOSS_TARGET_CEILING_BPS,
  wpn_beam: BEAM_BOSS_TARGET_CEILING_BPS,
  wpn_seeker: SEEKER_BOSS_TARGET_CEILING_BPS,
  wpn_flamer: FLAMER_BOSS_TARGET_CEILING_BPS,
  wpn_chakram: CHAKRAM_BOSS_TARGET_CEILING_BPS,
};

/** Family grammar by index. */
export const UPGRADE_FAMILY_KINDS: readonly [UpgradeFamilyKind, UpgradeFamilyKind, UpgradeFamilyKind] = ['focus', 'flight', 'role'];

const WEAPON_KEY: Readonly<Record<WeaponId, string>> = {
  wpn_spread: 'spread',
  wpn_flame: 'flame',
  wpn_beam: 'beam',
  wpn_seeker: 'seeker',
  wpn_flamer: 'flamer',
  wpn_chakram: 'chakram',
};

/** Weapon order used when flattening the 54-card catalog. */
export const WEAPON_UPGRADE_WEAPON_ORDER: readonly WeaponId[] = [
  'wpn_spread',
  'wpn_flame',
  'wpn_beam',
  'wpn_seeker',
  'wpn_flamer',
  'wpn_chakram',
];

const RANKS: readonly UpgradeRank[] = [1, 2, 3];
const FAMILY_INDICES: readonly UpgradeFamilyIndex[] = [0, 1, 2];

function buildCatalog(): {
  upgrades: Record<string, WeaponUpgradeDef>;
  byWeapon: Record<string, WeaponUpgradeId[]>;
  families: Record<string, WeaponUpgradeFamilyDef[]>;
} {
  const upgrades: Record<string, WeaponUpgradeDef> = {};
  const byWeapon: Record<string, WeaponUpgradeId[]> = {};
  const families: Record<string, WeaponUpgradeFamilyDef[]> = {};
  for (const weaponId of WEAPON_UPGRADE_WEAPON_ORDER) {
    const wKey = WEAPON_KEY[weaponId];
    const seeds = FAMILY_SEEDS[weaponId];
    const ids: WeaponUpgradeId[] = [];
    const fams: WeaponUpgradeFamilyDef[] = [];
    for (const familyIndex of FAMILY_INDICES) {
      const fam = seeds[familyIndex];
      const familyId = `${wKey}_${fam.key}` as WeaponUpgradeFamilyId;
      const cardIds: WeaponUpgradeId[] = [];
      for (const rank of RANKS) {
        const seed = fam.cards[rank - 1] as OverhaulCardSeed;
        const id = `wu_${familyId}_${rank}` as WeaponUpgradeId;
        const bit = upgradeBit(familyIndex, rank);
        upgrades[id] = {
          id,
          weaponId,
          familyId,
          familyIndex,
          rank,
          bit,
          isCapstone: rank === 3,
          title: seed.title,
          subtitle: seed.subtitle,
          summary: seed.summary,
          bossFloorDeltaBps: seed.bossFloorDeltaBps,
          bossPeakDeltaBps: seed.bossPeakDeltaBps,
          bossTargetCeilingBps: OVERHAUL_BOSS_TARGET_CEILING_BPS[weaponId],
          primitive: seed.primitive,
          params: seed.params,
        };
        ids.push(id);
        cardIds.push(id);
      }
      fams.push({
        id: familyId,
        weaponId,
        familyIndex,
        kind: UPGRADE_FAMILY_KINDS[familyIndex],
        name: fam.name,
        summary: fam.summary,
        cards: [cardIds[0] as WeaponUpgradeId, cardIds[1] as WeaponUpgradeId, cardIds[2] as WeaponUpgradeId],
      });
    }
    byWeapon[weaponId] = ids;
    families[weaponId] = fams;
  }
  return { upgrades, byWeapon, families };
}

/** `bit = familyIndex * 3 + (rank - 1)` (`0..8`). */
export function upgradeBit(familyIndex: number, rank: number): number {
  return familyIndex * 3 + (rank - 1);
}

export function hasUpgradeBit(mask: number, bit: number): boolean {
  return (mask & (1 << bit)) !== 0;
}

const CATALOG = buildCatalog();

export const WEAPON_UPGRADES: Readonly<Record<WeaponUpgradeId, WeaponUpgradeDef>> = CATALOG.upgrades as Record<
  WeaponUpgradeId,
  WeaponUpgradeDef
>;

/** Per-weapon card IDs ordered by bit (index === bit). */
export const WEAPON_UPGRADES_BY_WEAPON: Readonly<Record<WeaponId, readonly WeaponUpgradeId[]>> = CATALOG.byWeapon as Record<
  WeaponId,
  readonly WeaponUpgradeId[]
>;

/** Per-weapon family definitions (index === familyIndex). */
export const WEAPON_FAMILIES_BY_WEAPON: Readonly<
  Record<WeaponId, readonly [WeaponUpgradeFamilyDef, WeaponUpgradeFamilyDef, WeaponUpgradeFamilyDef]>
> = CATALOG.families as unknown as Record<WeaponId, readonly [WeaponUpgradeFamilyDef, WeaponUpgradeFamilyDef, WeaponUpgradeFamilyDef]>;

export function getWeaponUpgrade(id: WeaponUpgradeId): WeaponUpgradeDef {
  return WEAPON_UPGRADES[id];
}

/** Card owning `bit` for `weaponId` (`null` when out of range). */
export function upgradeForBit(weaponId: WeaponId, bit: number): WeaponUpgradeDef | null {
  const id = WEAPON_UPGRADES_BY_WEAPON[weaponId][bit];
  return id === undefined ? null : WEAPON_UPGRADES[id];
}

/** Ranks currently owned in a family (`0..3`; assumes contiguous ranks as enforced by the refit engine). */
export function familyRank(familyIndex: number, mask: number): 0 | 1 | 2 | 3 {
  if (hasUpgradeBit(mask, upgradeBit(familyIndex, 3))) return 3;
  if (hasUpgradeBit(mask, upgradeBit(familyIndex, 2))) return 2;
  if (hasUpgradeBit(mask, upgradeBit(familyIndex, 1))) return 1;
  return 0;
}

/**
 * Next rank offered in a family (deterministic, 0 RNG): the first unowned rank, or `null` when the family
 * is exhausted (Rank III owned) or `familyIndex` is not a valid family of `weaponId`.
 */
export function nextRankInFamily(weaponId: WeaponId, familyIndex: number, mask: number): UpgradeRank | null {
  const families = WEAPON_FAMILIES_BY_WEAPON[weaponId];
  if (families[familyIndex] === undefined) return null;
  const owned = familyRank(familyIndex, mask);
  return owned >= 3 ? null : ((owned + 1) as UpgradeRank);
}

/** Next card offered in a family, or `null` when exhausted. */
export function nextUpgradeInFamily(weaponId: WeaponId, familyIndex: number, mask: number): WeaponUpgradeDef | null {
  const rank = nextRankInFamily(weaponId, familyIndex, mask);
  return rank === null ? null : upgradeForBit(weaponId, upgradeBit(familyIndex, rank));
}

/** Popcount of the 9 Overhaul bits. */
export function upgradeCount(mask: number): number {
  let n = 0;
  for (let bit = 0; bit < 9; bit++) if (hasUpgradeBit(mask, bit)) n++;
  return n;
}

export function capstoneCount(mask: number): number {
  return upgradeCount(mask & UPGRADE_CAPSTONE_MASK);
}

/**
 * Legal Overhaul mask: bits only in `0..8`, ranks contiguous inside each family (III ⇒ II ⇒ I),
 * `≤ MAX_OVERHAUL_PICKS` picks and `≤ MAX_CAPSTONES_PER_RUN` Capstones.
 */
export function isLegalUpgradeMask(mask: number): boolean {
  // Compared before any bitwise test: `2 ** 32` would wrap to 0 there.
  if (!Number.isInteger(mask) || mask < 0 || mask > UPGRADE_MASK_ALL) return false;
  for (let f = 0; f < 3; f++) {
    const r1 = hasUpgradeBit(mask, upgradeBit(f, 1));
    const r2 = hasUpgradeBit(mask, upgradeBit(f, 2));
    const r3 = hasUpgradeBit(mask, upgradeBit(f, 3));
    if ((r2 && !r1) || (r3 && !r2)) return false;
  }
  return upgradeCount(mask) <= MAX_OVERHAUL_PICKS && capstoneCount(mask) <= MAX_CAPSTONES_PER_RUN;
}

/** Sum of declared `bossFloorDeltaBps` across owned cards (the build's boss ΔDPS with every condition unmet). */
export function declaredBossFloorDeltaBps(weaponId: WeaponId, mask: number): number {
  let sum = 0;
  for (let bit = 0; bit < 9; bit++) {
    if (!hasUpgradeBit(mask, bit)) continue;
    const def = upgradeForBit(weaponId, bit);
    if (def !== null) sum += def.bossFloorDeltaBps;
  }
  return sum;
}

/** Sum of declared `bossPeakDeltaBps` across owned cards (the build's boss ΔDPS with every condition fully met). */
export function declaredBossPeakDeltaBps(weaponId: WeaponId, mask: number): number {
  let sum = 0;
  for (let bit = 0; bit < 9; bit++) {
    if (!hasUpgradeBit(mask, bit)) continue;
    const def = upgradeForBit(weaponId, bit);
    if (def !== null) sum += def.bossPeakDeltaBps;
  }
  return sum;
}
