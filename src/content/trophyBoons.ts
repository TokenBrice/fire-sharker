// Fire Sharker — Boss Trophy Boons (Core V2, D-083).
//
// Six canonical NON-DPS boons, each auto-granted to every eligible pilot the moment its boss is Fully
// Dismantled (every hardpoint destroyed on or before the final core). A boon is one bit of
// `PlayerState.upgradeMask` at `9 + ordinal` (bits 9..14; bits 0..8 stay the Overhaul families), so it
// needs no Refit action, no new pause and no save-format change. Nothing here touches shot damage: every
// effect is economy, mobility or defense.
//
// Synergy Overclock (derived, never stored): a boon held together with any Rank-III Overhaul capstone
// runs at its overclock magnitude instead of the base one.
//
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import type { BossId } from './types';

export type TrophyBoonId =
  | 'trophy_iron_grit'
  | 'trophy_rail_feast'
  | 'trophy_kiln_heart'
  | 'trophy_sky_reef'
  | 'trophy_gatekeeper'
  | 'trophy_sovereign';

export type TrophyBoonEffectKind =
  /** Boss hardpoint kills pay extra Capacitor (bps of the part's value). */
  | 'hardpoint_capacitor'
  /** Every boss phase / form shift mints bomb fragments (bps of a full bomb). */
  | 'phase_bomb_fragments'
  /** Enemy bullets inside the pilot's thermal / slag zones slow to the boon's speed floor (50% base, 40% overclock). */
  | 'thermal_slow'
  /** Movement speed while any crosswind is active (bps of the chassis speed). */
  | 'wind_speed'
  /** Beam grazes pay extra Capacitor (bps of the graze credit). */
  | 'beam_graze_capacitor'
  /** Fatal hits negated per boss fight (count). */
  | 'fatal_guard';

export interface TrophyBoonDef {
  readonly id: TrophyBoonId;
  /** `upgradeMask` bit (`TROPHY_MASK_SHIFT + ordinal`, 9..14). */
  readonly bit: number;
  readonly label: string;
  readonly summary: string;
  readonly effect: TrophyBoonEffectKind;
  /** Magnitude without Synergy Overclock (bps, or a count for `fatal_guard`). */
  readonly value: number;
  /** Magnitude under Synergy Overclock. */
  readonly overclockValue: number;
  /** The boss(es) whose Full Dismantle grants this boon. */
  readonly sourceBossIds: readonly BossId[];
}

/** Ordinal order = bit order (`bit = 9 + index`). */
export const TROPHY_BOON_ORDER: readonly TrophyBoonId[] = [
  'trophy_iron_grit',
  'trophy_rail_feast',
  'trophy_kiln_heart',
  'trophy_sky_reef',
  'trophy_gatekeeper',
  'trophy_sovereign',
];

export const TROPHY_BOONS: Readonly<Record<TrophyBoonId, TrophyBoonDef>> = {
  trophy_iron_grit: {
    id: 'trophy_iron_grit',
    bit: 9,
    label: 'IRON GRIT',
    summary: 'Boss hardpoint kills pay +50% Capacitor',
    effect: 'hardpoint_capacitor',
    value: 15_000,
    overclockValue: 20_000,
    sourceBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought'],
  },
  trophy_rail_feast: {
    id: 'trophy_rail_feast',
    bit: 10,
    label: 'RAIL FEAST',
    summary: 'Boss phase shifts mint 25% of a bomb',
    effect: 'phase_bomb_fragments',
    value: 2_500,
    overclockValue: 5_000,
    sourceBossIds: ['boss_s3_rail_fortress', 'boss_s4_twin_leviathan', 'boss_s5_cryo_carrier'],
  },
  trophy_kiln_heart: {
    id: 'trophy_kiln_heart',
    bit: 11,
    label: 'KILN-HEART',
    summary: 'Your thermal zones slow enemy bullets',
    effect: 'thermal_slow',
    value: 5_000,
    overclockValue: 4_000,
    sourceBossIds: ['boss_s7_magma_behemoth'],
  },
  trophy_sky_reef: {
    id: 'trophy_sky_reef',
    bit: 12,
    label: 'SKY-REEF',
    summary: '+15% speed while a crosswind blows',
    effect: 'wind_speed',
    value: 11_500,
    overclockValue: 13_000,
    sourceBossIds: ['boss_s8_storm_kraken'],
  },
  trophy_gatekeeper: {
    id: 'trophy_gatekeeper',
    bit: 13,
    label: 'GATEKEEPER',
    summary: 'Beam grazes pay 2x Capacitor',
    effect: 'beam_graze_capacitor',
    value: 20_000,
    overclockValue: 30_000,
    sourceBossIds: ['boss_s6_otakebi'],
  },
  trophy_sovereign: {
    id: 'trophy_sovereign',
    bit: 14,
    label: 'SOVEREIGN',
    summary: 'Negates one fatal hit per boss',
    effect: 'fatal_guard',
    value: 1,
    overclockValue: 2,
    sourceBossIds: ['boss_s9_aegis_monolith', 'boss_s10_crimson_sovereign'],
  },
};

/** The boon a Fully Dismantled `bossId` grants, or `null` (Classic bosses and unlisted ids grant none). */
export function trophyBoonForBoss(bossId: BossId): TrophyBoonDef | null {
  for (const id of TROPHY_BOON_ORDER) {
    const def: TrophyBoonDef = TROPHY_BOONS[id];
    if (def.sourceBossIds.includes(bossId)) return def;
  }
  return null;
}
