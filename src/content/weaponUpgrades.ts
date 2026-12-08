// Fire Sharker v0.7 — Build-Defining Weapon Overhauls (IMPLEMENTATION_PLAN_V0.7 §2.2).
//
// 45 cards = 5 weapons × 3 firing families × 3 ranks (I → II → III Capstone), stored per pilot in a
// `u16` local bitmask: `bit = familyIndex * 3 + (rank - 1)` (`0..8`). Offers are deterministic (0 RNG):
// the next rank of every unexhausted family. 5 picks with ≤ 1 Capstone → 12 distinct end builds/plane.
//
// `bossDpsDeltaBps` is each card's declared NET single-target boss ΔDPS (verified empirically in 4C/4D
// across all 60 legal builds); `params` carries every structured integer tuning value 1B consumes.
// Pure integer data — zero floats, zero `Math.*`, zero raw `/`.
import type { WeaponId } from './types';

export type UpgradeRank = 1 | 2 | 3;
export type UpgradeFamilyIndex = 0 | 1 | 2;

export type WeaponUpgradeFamilyId =
  | 'spread_flak'
  | 'spread_buckshot'
  | 'spread_ricochet'
  | 'flame_napalm'
  | 'flame_backdraft'
  | 'flame_lance'
  | 'beam_rail'
  | 'beam_arc'
  | 'beam_refr'
  | 'seeker_macross'
  | 'seeker_breach'
  | 'seeker_salvo'
  | 'flamer_hydra'
  | 'flamer_nova'
  | 'flamer_dragon';

export type WeaponUpgradeId =
  | 'wu_spread_flak_1'
  | 'wu_spread_flak_2'
  | 'wu_spread_flak_3'
  | 'wu_spread_buckshot_1'
  | 'wu_spread_buckshot_2'
  | 'wu_spread_buckshot_3'
  | 'wu_spread_ricochet_1'
  | 'wu_spread_ricochet_2'
  | 'wu_spread_ricochet_3'
  | 'wu_flame_napalm_1'
  | 'wu_flame_napalm_2'
  | 'wu_flame_napalm_3'
  | 'wu_flame_backdraft_1'
  | 'wu_flame_backdraft_2'
  | 'wu_flame_backdraft_3'
  | 'wu_flame_lance_1'
  | 'wu_flame_lance_2'
  | 'wu_flame_lance_3'
  | 'wu_beam_rail_1'
  | 'wu_beam_rail_2'
  | 'wu_beam_rail_3'
  | 'wu_beam_arc_1'
  | 'wu_beam_arc_2'
  | 'wu_beam_arc_3'
  | 'wu_beam_refr_1'
  | 'wu_beam_refr_2'
  | 'wu_beam_refr_3'
  | 'wu_seeker_macross_1'
  | 'wu_seeker_macross_2'
  | 'wu_seeker_macross_3'
  | 'wu_seeker_breach_1'
  | 'wu_seeker_breach_2'
  | 'wu_seeker_breach_3'
  | 'wu_seeker_salvo_1'
  | 'wu_seeker_salvo_2'
  | 'wu_seeker_salvo_3'
  | 'wu_flamer_hydra_1'
  | 'wu_flamer_hydra_2'
  | 'wu_flamer_hydra_3'
  | 'wu_flamer_nova_1'
  | 'wu_flamer_nova_2'
  | 'wu_flamer_nova_3'
  | 'wu_flamer_dragon_1'
  | 'wu_flamer_dragon_2'
  | 'wu_flamer_dragon_3';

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
  /** Destroys destructible enemy ordnance (missiles/mines/rockets); never standard bullets. */
  readonly cutsOrdnance?: boolean;
  /** Per-tick, per-pilot proc limit. */
  readonly procsPerTick?: number;
  /** Signed change to outer nozzle pairs (Sunspear trades −1 pair for L4 budget). */
  readonly nozzlePairDelta?: number;
}

export interface WeaponUpgradeFamilyDef {
  readonly id: WeaponUpgradeFamilyId;
  readonly weaponId: WeaponId;
  readonly familyIndex: UpgradeFamilyIndex;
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
  /** Declared net single-target boss ΔDPS (bps). */
  readonly bossDpsDeltaBps: number;
  readonly primitive: OverhaulPrimitive;
  readonly params: OverhaulParams;
}

/** Runtime safety rail on total Overhaul boss-DPS scaling (`1.45×`). */
export const OVERHAUL_BOSS_BUDGET_BPS = 14_500;
/** Overhaul picks per full run (Core S1–S5 / Classic odd stages 1/3/5/7/9). */
export const MAX_OVERHAUL_PICKS = 5;
export const MAX_CAPSTONES_PER_RUN = 1;
export const UPGRADE_FAMILIES_PER_WEAPON = 3;
export const UPGRADE_RANKS_PER_FAMILY = 3;
/** Bits `0..8` populated. */
export const UPGRADE_MASK_ALL = 0x1ff;
/** Capstone bits (rank III of each family): 2, 5, 8. */
export const UPGRADE_CAPSTONE_MASK = 0b100_100_100;

/* FUSE_MODE bit literals (kept local so content stays dependency-free; mirrored in `v07SimTypes.ts`). */
const PROXY = 1;
const TIMER = 2;
const RANGE_END = 4;
const ON_HIT = 8;

type FamilySeed = {
  readonly key: string;
  readonly name: string;
  readonly summary: string;
  readonly cards: readonly [CardSeed, CardSeed, CardSeed];
};
type CardSeed = {
  readonly title: string;
  readonly subtitle: string;
  readonly summary: string;
  readonly bossDpsDeltaBps: number;
  readonly primitive: OverhaulPrimitive;
  readonly params: OverhaulParams;
};

const FAMILY_SEEDS: Readonly<Record<WeaponId, readonly [FamilySeed, FamilySeed, FamilySeed]>> = {
  wpn_spread: [
    {
      key: 'flak',
      name: 'FLAK',
      summary: 'Pellets burst into non-boss flak shards.',
      cards: [
        {
          title: 'Flak Burst',
          subtitle: 'Impact shards',
          summary: 'Pellet impacts burst into 3 non-boss flak shards.',
          bossDpsDeltaBps: 500,
          primitive: 'fuse',
          params: { fuseMode: ON_HIT, childCount: 3, childSpreadAng: 24 },
        },
        {
          title: 'Airburst Fuse',
          subtitle: 'Proximity flak',
          summary: 'Pellets airburst within 18 px of non-boss foes into 3 shards; the pellet still flies on to hit bosses.',
          bossDpsDeltaBps: 500,
          primitive: 'fuse',
          params: {
            fuseMode: PROXY | ON_HIT,
            fuseTriggerRadiusFx: 4_608,
            childCount: 3,
            childSpreadAng: 24,
            primaryContinuesToBoss: true,
          },
        },
        {
          title: 'Cluster Barrage',
          subtitle: 'Timed cluster blasts',
          summary: 'Pellets also detonate after 26 ticks (182–234 px) in a 16 px non-boss blast.',
          bossDpsDeltaBps: 800,
          primitive: 'fuse',
          params: {
            fuseMode: PROXY | TIMER | ON_HIT,
            fuseTriggerRadiusFx: 4_608,
            fuseTicks: 26,
            rangeMinFx: 46_592,
            rangeMaxFx: 59_904,
            splashRadiusFx: 4_096,
            childCount: 3,
            childSpreadAng: 24,
            primaryContinuesToBoss: true,
          },
        },
      ],
    },
    {
      key: 'buckshot',
      name: 'BUCKSHOT',
      summary: 'Brutal close-range spread.',
      cards: [
        {
          title: 'Point-Blank Buckshot',
          subtitle: 'Close splash',
          summary: 'Pellets within 72 px add a 16 px non-boss splash.',
          bossDpsDeltaBps: 600,
          primitive: 'standard',
          params: { closeRangeFx: 18_432, splashRadiusFx: 4_096 },
        },
        {
          title: 'Overpressure Core',
          subtitle: 'Inner-lane pierce',
          summary: 'Inner pellet lanes gain +1 non-boss pierce.',
          bossDpsDeltaBps: 600,
          primitive: 'standard',
          params: { closeRangeFx: 18_432, splashRadiusFx: 4_096, pierceBonus: 1 },
        },
        {
          title: 'Breach Cannon',
          subtitle: 'Tight close surge',
          summary: 'Cone tightens to 78%; pellets surge within 96 px.',
          bossDpsDeltaBps: 1_000,
          primitive: 'standard',
          params: { closeRangeFx: 24_576, splashRadiusFx: 4_096, pierceBonus: 1, coneBps: 7_800 },
        },
      ],
    },
    {
      key: 'ricochet',
      name: 'RICOCHET',
      summary: 'Pellets bank off the playfield walls.',
      cards: [
        {
          title: 'Wall-Bank Fan',
          subtitle: 'Side-wall bounce',
          summary: 'Pellets bounce once off the side walls.',
          bossDpsDeltaBps: 400,
          primitive: 'standard',
          params: { wallBounces: 1 },
        },
        {
          title: 'Wide Sweep',
          subtitle: 'Outer darts',
          summary: '+2 outer darts; no far-range falloff.',
          bossDpsDeltaBps: 600,
          primitive: 'standard',
          params: { wallBounces: 1, extraProjectiles: 2, farFalloffBps: 0 },
        },
        {
          title: 'Blade Escort',
          subtitle: 'Orbit blades',
          summary: '2 wall bounces + up to 6 orbiting 22 px blades that cut ordnance and non-boss foes.',
          bossDpsDeltaBps: 700,
          primitive: 'orbit',
          params: {
            wallBounces: 2,
            extraProjectiles: 2,
            farFalloffBps: 0,
            orbitRadiusFx: 5_632,
            orbitCap: 6,
            orbitAngVelAng: 12,
          },
        },
      ],
    },
  ],
  wpn_flame: [
    {
      key: 'napalm',
      name: 'NAPALM',
      summary: 'Lingering fire pools and anchored slag.',
      cards: [
        {
          title: 'Napalm Carpet',
          subtitle: 'Burn pools',
          summary: 'Flames ignite non-boss foes and leave 16 px air+ground burn pools.',
          bossDpsDeltaBps: 400,
          primitive: 'standard',
          params: { splashRadiusFx: 4_096, burnDpsSub: 2_400, burnTicks: 90 },
        },
        {
          title: 'Anchored Slag',
          subtitle: 'Range-end anchors',
          summary: 'Flames plant a 20 px slag anchor for 90 ticks at range end (max 4, 16 px merge-refresh).',
          bossDpsDeltaBps: 500,
          primitive: 'anchor',
          params: {
            fuseMode: RANGE_END,
            splashRadiusFx: 4_096,
            burnDpsSub: 2_400,
            burnTicks: 90,
            anchorTicks: 90,
            anchorRadiusFx: 5_120,
            anchorCap: 4,
            anchorPulseTicks: 15,
            mergeRadiusFx: 4_096,
          },
        },
        {
          title: 'Wildfire Furnace',
          subtitle: 'Leaping wildfire',
          summary: 'Anchors grow to 24 px and leap burns to foes within 44 px.',
          bossDpsDeltaBps: 900,
          primitive: 'anchor',
          params: {
            fuseMode: RANGE_END,
            splashRadiusFx: 4_096,
            burnDpsSub: 2_400,
            burnTicks: 90,
            anchorTicks: 90,
            anchorRadiusFx: 6_144,
            anchorCap: 4,
            anchorPulseTicks: 15,
            mergeRadiusFx: 4_096,
            secondaryRadiusFx: 11_264,
          },
        },
      ],
    },
    {
      key: 'backdraft',
      name: 'BACKDRAFT',
      summary: 'Flames cut enemy ordnance out of the sky.',
      cards: [
        {
          title: 'Ordnance Cutter',
          subtitle: 'Cuts ordnance',
          summary: 'Flames destroy missiles, mines and rockets (never standard bullets).',
          bossDpsDeltaBps: 500,
          primitive: 'standard',
          params: { cutsOrdnance: true },
        },
        {
          title: 'Cinder Burst',
          subtitle: 'Kill shard ring',
          summary: 'Kills within 128 px and cut ordnance burst into a 6-shard ring.',
          bossDpsDeltaBps: 600,
          primitive: 'standard',
          params: { cutsOrdnance: true, closeRangeFx: 32_768, childCount: 6 },
        },
        {
          title: 'Thermal Aegis Ring',
          subtitle: 'Orbiting cutters',
          summary: 'Up to 6 orbiting 24 px flame cutters destroy ordnance and burn non-boss foes.',
          bossDpsDeltaBps: 800,
          primitive: 'orbit',
          params: {
            cutsOrdnance: true,
            closeRangeFx: 32_768,
            childCount: 6,
            orbitRadiusFx: 6_144,
            orbitCap: 6,
            orbitAngVelAng: 10,
          },
        },
      ],
    },
    {
      key: 'lance',
      name: 'LANCE',
      summary: 'Focused, piercing flame jets.',
      cards: [
        {
          title: 'Jet Lance',
          subtitle: 'Focused jet',
          summary: 'Cone narrows to 50%, flames fly 1.25× faster with +1 pierce.',
          bossDpsDeltaBps: 600,
          primitive: 'standard',
          params: { coneBps: 5_000, speedBps: 12_500, pierceBonus: 1 },
        },
        {
          title: 'Plasma Bolt',
          subtitle: 'Plume orb',
          summary: 'Every 4th volley fires a long orb that bursts at 290 px into a 7-plume ring.',
          bossDpsDeltaBps: 600,
          primitive: 'fuse',
          params: {
            coneBps: 5_000,
            speedBps: 12_500,
            pierceBonus: 1,
            everyNth: 4,
            fuseMode: RANGE_END | ON_HIT,
            rangeFx: 74_240,
            childCount: 7,
          },
        },
        {
          title: 'Sunspear',
          subtitle: 'Capstone — full-screen jet',
          summary: 'The center jet extends into a full-screen piercing spear; trades one outer nozzle pair.',
          bossDpsDeltaBps: 1_000,
          primitive: 'fuse',
          params: {
            coneBps: 5_000,
            speedBps: 12_500,
            pierceBonus: 1,
            everyNth: 4,
            fuseMode: RANGE_END | ON_HIT,
            rangeFx: 74_240,
            childCount: 7,
            nozzlePairDelta: -1,
          },
        },
      ],
    },
  ],
  wpn_beam: [
    {
      key: 'rail',
      name: 'RAILBEAM',
      summary: 'Heavier, piercing rail core.',
      cards: [
        {
          title: 'Shock-Rail',
          subtitle: 'Wider piercing core',
          summary: '+2 px core width, +2 rail pierce, and a 14 px non-boss shock-wake.',
          bossDpsDeltaBps: 600,
          primitive: 'standard',
          params: { coreWidthBonusFx: 512, pierceBonus: 2, splashRadiusFx: 3_584 },
        },
        {
          title: 'Harmonic Lock',
          subtitle: 'Sustained ramp',
          summary: 'Holding one target ramps damage (+8% max); every 20 lock hits fires a wave pulse.',
          bossDpsDeltaBps: 800,
          primitive: 'standard',
          params: { coreWidthBonusFx: 512, pierceBonus: 2, splashRadiusFx: 3_584, rampMaxBps: 800, everyNth: 20 },
        },
        {
          title: 'Rail Cannon',
          subtitle: 'Capstone — lance slug',
          summary: 'Every 90 ticks fires a supersonic 28 px/tick heavy lance slug.',
          bossDpsDeltaBps: 800,
          primitive: 'standard',
          params: {
            coreWidthBonusFx: 512,
            pierceBonus: 2,
            splashRadiusFx: 3_584,
            rampMaxBps: 800,
            everyNth: 20,
            periodTicks: 90,
            projectileSpeedFx: 7_168,
          },
        },
      ],
    },
    {
      key: 'arc',
      name: 'ARC',
      summary: 'Chain lightning between targets.',
      cards: [
        {
          title: 'Arc-Chain Laser',
          subtitle: 'Chain hops',
          summary: 'Hits chain 2 hops within 56 px (≤ 1 boss hop at 12%).',
          bossDpsDeltaBps: 500,
          primitive: 'standard',
          params: { arcHops: 2, arcRangeFx: 14_336, arcBossHopsMax: 1, arcBossHopBps: 1_200 },
        },
        {
          title: 'Prism Nova',
          subtitle: 'Kill sparks',
          summary: '+1 non-boss hop; kills throw 4-way sparks.',
          bossDpsDeltaBps: 500,
          primitive: 'standard',
          params: { arcHops: 3, arcRangeFx: 14_336, arcBossHopsMax: 1, arcBossHopBps: 1_200, childCount: 4 },
        },
        {
          title: 'Tesla Pylon',
          subtitle: 'Capstone — arc pylons',
          summary: 'Every 10th hit plants a 48 px Tesla pylon for 75 ticks (max 4, 4 bolts/tick).',
          bossDpsDeltaBps: 800,
          primitive: 'anchor',
          params: {
            arcHops: 3,
            arcRangeFx: 14_336,
            arcBossHopsMax: 1,
            arcBossHopBps: 1_200,
            childCount: 4,
            everyNth: 10,
            anchorTicks: 75,
            anchorRadiusFx: 12_288,
            anchorCap: 4,
            anchorPulseTicks: 15,
            mergeRadiusFx: 4_096,
            arcBoltsPerTick: 4,
          },
        },
      ],
    },
    {
      key: 'refr',
      name: 'REFRACTION',
      summary: 'Split the beam into flanking prisms.',
      cards: [
        {
          title: 'Refraction Prism',
          subtitle: 'Flank beams',
          summary: 'Adds ±7° flank beams (damage-normalized).',
          bossDpsDeltaBps: 500,
          primitive: 'standard',
          params: { flankAng: 20, extraProjectiles: 2 },
        },
        {
          title: 'Prism Split',
          subtitle: 'On-hit split',
          summary: 'Beam hits split 2 ways at ±18° into non-boss rays (max 16).',
          bossDpsDeltaBps: 600,
          primitive: 'fuse',
          params: { flankAng: 20, extraProjectiles: 2, fuseMode: ON_HIT, childCount: 2, childSpreadAng: 51, subShotCap: 16 },
        },
        {
          title: 'Kaleidoscope Array',
          subtitle: 'Capstone — wide flanks',
          summary: 'Flanks widen to ±14° (non-boss) and split rays pierce.',
          bossDpsDeltaBps: 800,
          primitive: 'fuse',
          params: {
            flankAng: 40,
            extraProjectiles: 2,
            fuseMode: ON_HIT,
            childCount: 2,
            childSpreadAng: 51,
            subShotCap: 16,
            pierceBonus: 1,
          },
        },
      ],
    },
  ],
  wpn_seeker: [
    {
      key: 'macross',
      name: 'MACROSS',
      summary: 'Swarm the sky with micro-missiles.',
      cards: [
        {
          title: 'Overlock Swarm',
          subtitle: 'Extra micros',
          summary: '+2 micro-missiles (damage-normalized); instant relock on kill.',
          bossDpsDeltaBps: 500,
          primitive: 'standard',
          params: { extraProjectiles: 2 },
        },
        {
          title: 'Swarm Echo',
          subtitle: 'Rebound seekers',
          summary: 'Kills launch a free rebound seeker.',
          bossDpsDeltaBps: 500,
          primitive: 'standard',
          params: { extraProjectiles: 2, childCount: 1 },
        },
        {
          title: 'MIRV Circus',
          subtitle: 'Capstone — proximity MIRV',
          summary: 'Cruise missiles (every 4th micro at Lv 1–2) split 3 ways within 32 px (max 32).',
          bossDpsDeltaBps: 900,
          primitive: 'fuse',
          params: {
            extraProjectiles: 2,
            fuseMode: PROXY,
            fuseTriggerRadiusFx: 8_192,
            childCount: 3,
            childSpreadAng: 40,
            subShotCap: 32,
            everyNth: 4,
          },
        },
      ],
    },
    {
      key: 'breach',
      name: 'BREACH',
      summary: 'Armor-shredding warheads.',
      cards: [
        {
          title: 'Hunter-Killer Breach',
          subtitle: 'Armor shred',
          summary: 'Cruise missiles (every 4th micro at Lv 1–2) shred 25% armor with an 18 px non-boss splash.',
          bossDpsDeltaBps: 600,
          primitive: 'standard',
          params: { armorPenBps: 2_500, splashRadiusFx: 4_608, everyNth: 4 },
        },
        {
          title: 'Detonator Payload',
          subtitle: 'Heavier warheads',
          summary: '+20% missile speed; micros gain a 14 px splash, Cruise a 26 px heavy blast.',
          bossDpsDeltaBps: 600,
          primitive: 'standard',
          params: { armorPenBps: 2_500, splashRadiusFx: 3_584, secondaryRadiusFx: 6_656, everyNth: 4, speedBps: 12_000 },
        },
        {
          title: 'Breach Beacon',
          subtitle: 'Capstone — strike beacons',
          summary: 'Breach impacts plant a 24 px beacon for 45 ticks (max 4, 16 px merge-refresh).',
          bossDpsDeltaBps: 1_000,
          primitive: 'anchor',
          params: {
            armorPenBps: 2_500,
            splashRadiusFx: 3_584,
            secondaryRadiusFx: 6_656,
            everyNth: 4,
            speedBps: 12_000,
            fuseMode: ON_HIT,
            anchorTicks: 45,
            anchorRadiusFx: 6_144,
            anchorCap: 4,
            anchorPulseTicks: 15,
            mergeRadiusFx: 4_096,
          },
        },
      ],
    },
    {
      key: 'salvo',
      name: 'SALVO',
      summary: 'Faster, tighter launch cadence.',
      cards: [
        {
          title: 'High-Agility Salvo',
          subtitle: 'Staggered burst',
          summary: 'Staggered bursts turn +8 Ang/tick sharper with a 5-tick launch coast.',
          bossDpsDeltaBps: 500,
          primitive: 'standard',
          params: { turnRateBonusAng: 8, coastTicks: 5 },
        },
        {
          title: 'Ripple Overclock',
          subtitle: 'Ripple fire',
          summary: 'Alternating left/right micro ripple: +6% cadence.',
          bossDpsDeltaBps: 600,
          primitive: 'standard',
          params: { turnRateBonusAng: 8, coastTicks: 5, cadenceBonusBps: 600 },
        },
        {
          title: 'Wasp Escort Ring',
          subtitle: 'Capstone — orbit drones',
          summary: '+12% total cadence and up to 6 orbiting 24 px escort drones.',
          bossDpsDeltaBps: 600,
          primitive: 'orbit',
          params: {
            turnRateBonusAng: 8,
            coastTicks: 5,
            cadenceBonusBps: 1_200,
            orbitRadiusFx: 6_144,
            orbitCap: 6,
            orbitAngVelAng: 12,
          },
        },
      ],
    },
  ],
  wpn_flamer: [
    {
      key: 'hydra',
      name: 'HYDRA',
      summary: 'Sweeping flank tendrils.',
      cards: [
        {
          title: 'Hydra Sweep',
          subtitle: 'Faster sweep',
          summary: 'Adds a sweeping pair at Lv 1–2; at Lv 3–6 sweeps in 100 ticks with +10° arc and ember darts.',
          bossDpsDeltaBps: 400,
          primitive: 'standard',
          params: { periodTicks: 100, sweepArcBonusAng: 28, extraProjectiles: 2 },
        },
        {
          title: 'Scorch Trail',
          subtitle: 'Igniting flanks',
          summary: 'Sweeping flanks and darts ignite non-boss foes for 24 HP/s.',
          bossDpsDeltaBps: 500,
          primitive: 'standard',
          params: { periodTicks: 100, sweepArcBonusAng: 28, extraProjectiles: 2, burnDpsSub: 2_400, burnTicks: 90 },
        },
        {
          title: 'Fire-Ring Whirls',
          subtitle: 'Capstone — orbit fireballs',
          summary: 'Flanks gain +1 pierce; up to 6 orbiting 28 px fireballs.',
          bossDpsDeltaBps: 800,
          primitive: 'orbit',
          params: {
            periodTicks: 100,
            sweepArcBonusAng: 28,
            extraProjectiles: 2,
            burnDpsSub: 2_400,
            burnTicks: 90,
            pierceBonus: 1,
            orbitRadiusFx: 7_168,
            orbitCap: 6,
            orbitAngVelAng: 10,
          },
        },
      ],
    },
    {
      key: 'nova',
      name: 'NOVA',
      summary: 'Explosive crown cores.',
      cards: [
        {
          title: 'Crown Nova',
          subtitle: 'Core splash',
          summary: 'Core hits add a 26 px non-boss splash (1/tick).',
          bossDpsDeltaBps: 500,
          primitive: 'standard',
          params: { splashRadiusFx: 6_656, procsPerTick: 1 },
        },
        {
          title: 'Supernova Crown',
          subtitle: 'Splitting orb',
          summary: 'Every 8th volley fires an oversized orb that splits 4 ways after 22 ticks or on impact.',
          bossDpsDeltaBps: 600,
          primitive: 'fuse',
          params: {
            splashRadiusFx: 6_656,
            procsPerTick: 1,
            everyNth: 8,
            fuseMode: TIMER | ON_HIT,
            fuseTicks: 22,
            childCount: 4,
            childSpreadAng: 256,
          },
        },
        {
          title: 'Solar Flare Anchor',
          subtitle: 'Capstone — solar anchors',
          summary: 'Every 6th volley plants a 26 px solar anchor for 60 ticks (max 4, 16 px merge-refresh).',
          bossDpsDeltaBps: 800,
          primitive: 'anchor',
          params: {
            splashRadiusFx: 6_656,
            procsPerTick: 1,
            everyNth: 6,
            fuseMode: TIMER | ON_HIT,
            fuseTicks: 22,
            childCount: 4,
            childSpreadAng: 256,
            anchorTicks: 60,
            anchorRadiusFx: 6_656,
            anchorCap: 4,
            anchorPulseTicks: 15,
            mergeRadiusFx: 4_096,
          },
        },
      ],
    },
    {
      key: 'dragon',
      name: 'DRAGON',
      summary: 'Fused white-hot dragon core.',
      cards: [
        {
          title: 'Dragon Core',
          subtitle: 'Armor-piercing core',
          summary: 'Core gains +1 pierce and 20% armor penetration.',
          bossDpsDeltaBps: 600,
          primitive: 'standard',
          params: { pierceBonus: 1, armorPenBps: 2_000 },
        },
        {
          title: 'Dragon Lance',
          subtitle: 'Fused beam',
          summary: 'Twin cores fuse into a wide white-hot beam with a ≤ 120 px bonus.',
          bossDpsDeltaBps: 600,
          primitive: 'standard',
          params: { pierceBonus: 1, armorPenBps: 2_000, closeRangeFx: 30_720 },
        },
        {
          title: 'Dragon Breath',
          subtitle: 'Capstone — furnace wall',
          summary: 'Every 5 s all tendrils lock forward for 1.2 s into a surging furnace wall.',
          bossDpsDeltaBps: 1_000,
          primitive: 'standard',
          params: { pierceBonus: 1, armorPenBps: 2_000, closeRangeFx: 30_720, periodTicks: 300, durationTicks: 72 },
        },
      ],
    },
  ],
};

const WEAPON_KEY: Readonly<Record<WeaponId, string>> = {
  wpn_spread: 'spread',
  wpn_flame: 'flame',
  wpn_beam: 'beam',
  wpn_seeker: 'seeker',
  wpn_flamer: 'flamer',
};

/** Weapon order used when flattening the 45-card catalog. */
export const WEAPON_UPGRADE_WEAPON_ORDER: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'];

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
        const seed = fam.cards[rank - 1] as CardSeed;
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
          bossDpsDeltaBps: seed.bossDpsDeltaBps,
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
  if (!Number.isInteger(mask) || mask < 0 || (mask & ~UPGRADE_MASK_ALL) !== 0) return false;
  for (let f = 0; f < 3; f++) {
    const r1 = hasUpgradeBit(mask, upgradeBit(f, 1));
    const r2 = hasUpgradeBit(mask, upgradeBit(f, 2));
    const r3 = hasUpgradeBit(mask, upgradeBit(f, 3));
    if ((r2 && !r1) || (r3 && !r2)) return false;
  }
  return upgradeCount(mask) <= MAX_OVERHAUL_PICKS && capstoneCount(mask) <= MAX_CAPSTONES_PER_RUN;
}

/** Sum of declared `bossDpsDeltaBps` across owned cards. */
export function declaredBossDpsDeltaBps(weaponId: WeaponId, mask: number): number {
  let sum = 0;
  for (let bit = 0; bit < 9; bit++) {
    if (!hasUpgradeBit(mask, bit)) continue;
    const def = upgradeForBit(weaponId, bit);
    if (def !== null) sum += def.bossDpsDeltaBps;
  }
  return sum;
}
