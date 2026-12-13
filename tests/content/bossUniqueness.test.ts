/**
 * Fire Sharker — Core V2 Anti-Slop Laws contract (D-079; `docs/plans/core-v2-ambitious-overhaul.md` §2).
 *
 * Automated gate against "core + 4 turrets" boss slop across the 10 Core bosses (`S1–S10`):
 *   Law 1 — Topology          no two checked bosses share a causal rig / mechanic / consequence signature
 *   Law 2 — Consequence       every destructible part owns a sim-backed arena or state effect that dies with it
 *   Law 3 — Axis              >= 2 rig-backed attack origins other than `hull_center` (declared origins are verified)
 *   Law 4 — Silhouette Shift  >= 1 declared silhouette shift, each backed by real rig structure
 *   Law 5 — Identity          a unique, non-empty `signature` verb tag
 *   Law 6 — D-084 Threat      every checked Core boss authors >= 1 Threat 3–5 mechanical escalation hook
 *
 * `validateBossAntiSlop`, `validateBossThreatEscalation`, `computeBossTopologyHash`, `findTopologyCollisions`,
 * `findSignatureCollisions` and `isBossAntiSlopChecked` are exported for sibling suites and the Wave 2–3 boss lanes.
 * A Core boss is exempt only while it sits in `PENDING_OVERHAUL_ALLOWLIST` AND declares no `antiSlop`; declaring
 * `antiSlop` opts any boss (Classic included) into Laws 1–5 (Law 6 is Core-only).
 *
 * Law 2 / Law 3 / Law 4 accept a declared kind only when the boss rig contains the structure the sim actually reads
 * for it (`CONSEQUENCE_BACKING` / `ORIGIN_BACKING` / `SILHOUETTE_BACKING` spell out every mapping). Bare
 * `armorGroup` gating never suffices by itself: a "core + 4 armored turrets" boss whose every consequence is a group
 * shared with the core, or whose only silhouette shift is `shed_armor`, is still slop. The synthetic pair below is the
 * reference: it exercises a backed example of every consequence and silhouette kind.
 */
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import { CLASSIC_BOSSES } from '@content/classic/classicBosses';
import { CLASSIC_SECTORS, CLASSIC_SECTOR_ORDER } from '@content/classic';
import { ENEMIES } from '@content/enemies';
import type {
  AttackOriginKind,
  BossAntiSlopDef,
  BossBodyDef,
  BossDef,
  BossId,
  BossPartDef,
  BossPartId,
  BossPartRole,
  BossPhaseDef,
  BossTetherAttackDef,
  BreakConsequenceKind,
  EnemyAttackDef,
  SilhouetteShiftKind,
} from '@content/types';
import { ENEMY_BULLET_MED_FX } from '@sim/constants';

/* ------------------------------------------------------------------ */
/* Scope: the 10 Core bosses, the Wave 0 pending allowlist & Classic   */
/* ------------------------------------------------------------------ */

export const CORE_BOSS_IDS: readonly BossId[] = [
  'boss_s1_colossus',
  'boss_s2_dreadnought',
  'boss_s3_rail_fortress',
  'boss_s4_twin_leviathan',
  'boss_s5_cryo_carrier',
  'boss_s6_otakebi',
  'boss_s7_magma_behemoth',
  'boss_s8_storm_kraken',
  'boss_s9_aegis_monolith',
  'boss_s10_crimson_sovereign',
];

/**
 * Wave 0: no Core boss is rewritten yet, so all 10 wait here. Wave 2 (S7–S10) and Wave 3 (S1–S6) remove their boss
 * from this set in the same change that lands `antiSlop` on it. Wave 2A removed S7–S9 (Obsidian Ouroboros, Tempest Maw,
 * The Gatekeeper); S10 leaves with its 3-form rebuild. Never add an id back without an owner decision.
 */
export const PENDING_OVERHAUL_ALLOWLIST: ReadonlySet<BossId> = new Set<BossId>([
  'boss_s1_colossus',
  'boss_s2_dreadnought',
  'boss_s3_rail_fortress',
  'boss_s4_twin_leviathan',
  'boss_s5_cryo_carrier',
  'boss_s6_otakebi',
  'boss_s10_crimson_sovereign',
]);

function isCoreBossId(id: BossId): boolean {
  return CORE_BOSS_IDS.includes(id);
}

/** A boss is checked when it declares `antiSlop` or is a Core boss outside the pending allowlist. */
export function isBossAntiSlopChecked(boss: BossDef, allowlist: ReadonlySet<BossId> = PENDING_OVERHAUL_ALLOWLIST): boolean {
  return boss.antiSlop !== undefined || (isCoreBossId(boss.id) && !allowlist.has(boss.id));
}

/* ------------------------------------------------------------------ */
/* Rig facts: the causal structures every Law reads                    */
/* ------------------------------------------------------------------ */

interface BossRigFacts {
  /** `phases` plus `enragePhases`. */
  readonly phases: readonly BossPhaseDef[];
  /** Root body + `bodies[]`. */
  readonly bodyCount: number;
  /** Sequential forms (1 when the boss has none). */
  readonly formCount: number;
  readonly motionKinds: readonly string[];
  readonly poseKinds: readonly string[];
  readonly mechanicFlags: readonly string[];
  /** Endpoints of every phase `tetherAttack` / `tethers[]` edge. */
  readonly tetherParts: ReadonlySet<BossPartId>;
  /** Parts gating a `summons[]` entry through `requiresPartId`. */
  readonly summonParts: ReadonlySet<BossPartId>;
  /** Parts feeding another part's `regrow.parentPartId`. */
  readonly regrowPumps: ReadonlySet<BossPartId>;
  /** Parts listed in a phase `partShutterCycle` group. */
  readonly shutterParts: ReadonlySet<BossPartId>;
  /** Non-core parts sharing an `armorGroup` with a core (the core stays armored while they live). */
  readonly coreGuards: ReadonlySet<BossPartId>;
  /** Bodies a phase `bodyDetach` switches to independent motion. */
  readonly detachedBodies: readonly BossBodyDef[];
  /** Any part or core attack placing a telegraphed arena zone. */
  readonly hasZoneAttack: boolean;
}

function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort();
}

function phaseTetherEdges(phase: BossPhaseDef): readonly BossTetherAttackDef[] {
  return [...(phase.tetherAttack === undefined ? [] : [phase.tetherAttack]), ...(phase.tethers ?? [])];
}

function computeRigFacts(boss: BossDef): BossRigFacts {
  const phases = [...boss.phases, ...(boss.enragePhases ?? [])];
  const bodies = boss.bodies ?? [];
  const tetherParts = new Set<BossPartId>();
  const summonParts = new Set<BossPartId>();
  const shutterParts = new Set<BossPartId>();
  const detachedBodies: BossBodyDef[] = [];
  const flags: string[] = [];
  for (const phase of phases) {
    const edges = phaseTetherEdges(phase);
    if (edges.length > 0) flags.push('tether');
    if (edges.length >= 2) flags.push('multi-tether');
    for (const edge of edges) {
      tetherParts.add(edge.partAId);
      tetherParts.add(edge.partBId);
    }
    for (const summon of phase.summons ?? []) {
      if (summon.requiresPartId !== undefined) summonParts.add(summon.requiresPartId);
    }
    const shutter = phase.partShutterCycle;
    if (shutter !== undefined) {
      flags.push('shutter');
      for (const id of shutter.groupA) shutterParts.add(id);
      for (const id of shutter.groupB) shutterParts.add(id);
    }
    for (const index of phase.bodyDetach ?? []) {
      const body = bodies[index - 1];
      if (index >= 1 && body !== undefined && !detachedBodies.includes(body)) detachedBodies.push(body);
    }
    if (phase.windEvent !== undefined) flags.push('wind');
    if ((phase.summons?.length ?? 0) > 0) flags.push('summon');
    if (phase.duel !== undefined) flags.push('duel');
    if ((phase.solidWalls?.length ?? 0) > 0) flags.push('solidWalls');
  }
  if (boss.parts.some((part) => part.presence !== undefined)) flags.push('presenceCycle');
  if (boss.parts.some((part) => part.grabOrdnance !== undefined)) flags.push('grabOrdnance');
  if (boss.parts.some((part) => part.regrow !== undefined)) flags.push('regrow');
  if (boss.parts.some((part) => part.blocksShots === true)) flags.push('blocksShots');
  const coreGroups = new Set(boss.parts.filter((part) => part.role === 'core').map((part) => part.armorGroup));
  const coreGuards = new Set<BossPartId>(
    boss.parts.filter((part) => part.role !== 'core' && coreGroups.has(part.armorGroup)).map((part) => part.id),
  );
  if (coreGuards.size > 0) flags.push('guardsCore');
  const hasZoneAttack =
    boss.parts.some((part) => part.attacks.some((attack) => attack.zoneKind !== undefined)) ||
    phases.some((phase) => phase.coreAttacks.some((attack) => attack.zoneKind !== undefined));
  return {
    phases,
    bodyCount: 1 + bodies.length,
    formCount: boss.forms === undefined || boss.forms.length === 0 ? 1 : boss.forms.length,
    motionKinds: sortedUnique([
      boss.motion.kind,
      ...phases.flatMap((phase) => (phase.motion === undefined ? [] : [phase.motion.kind])),
    ]),
    poseKinds: sortedUnique(boss.parts.flatMap((part) => (part.pose === undefined ? [] : [part.pose.kind]))),
    mechanicFlags: sortedUnique(flags),
    tetherParts,
    summonParts,
    regrowPumps: new Set(boss.parts.flatMap((part) => (part.regrow === undefined ? [] : [part.regrow.parentPartId]))),
    shutterParts,
    coreGuards,
    detachedBodies,
    hasZoneAttack,
  };
}

/**
 * True when the part rides a body (`bodyIndex >= 1`) that the phase detaches while the part is active: the phase
 * event belongs to that independent section's rig, not to a flag any active part could claim.
 */
function onDetachedBodyInPhase(part: BossPartDef, facts: BossRigFacts, holds: (phase: BossPhaseDef) => boolean): boolean {
  const bodyIndex = part.bodyIndex;
  if (bodyIndex === undefined || bodyIndex < 1) return false;
  return facts.phases.some(
    (phase) => phase.activePartIds.includes(part.id) && (phase.bodyDetach ?? []).includes(bodyIndex) && holds(phase),
  );
}

/* ------------------------------------------------------------------ */
/* Law 1 — Topology                                                    */
/* ------------------------------------------------------------------ */

/**
 * Canonical causal topology signature: id-independent and order-independent, so two bosses match only when they are
 * the same causal machine under different names. Fields: motion kinds (root + per phase), body count, form count,
 * pose kinds, mechanic flags and the declared break-consequence set.
 */
export function computeBossTopologyHash(boss: BossDef): string {
  const facts = computeRigFacts(boss);
  const consequences = sortedUnique(Object.values(boss.antiSlop?.consequences ?? {}).flat());
  return [
    `motion=${facts.motionKinds.join('+')}`,
    `bodies=${String(facts.bodyCount)}`,
    `forms=${String(facts.formCount)}`,
    `poses=${facts.poseKinds.join('+')}`,
    `mech=${facts.mechanicFlags.join('+')}`,
    `cons=${consequences.join('+')}`,
  ].join('|');
}

export interface AntiSlopCollision {
  readonly key: string;
  readonly bossIds: readonly BossId[];
}

function findCollisions(bosses: readonly BossDef[], keyOf: (boss: BossDef) => string | null): AntiSlopCollision[] {
  const groups = new Map<string, BossId[]>();
  for (const boss of bosses) {
    const key = keyOf(boss);
    if (key === null) continue;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [boss.id]);
    else group.push(boss.id);
  }
  return [...groups.entries()]
    .filter(([, bossIds]) => bossIds.length > 1)
    .map(([key, bossIds]) => ({ key, bossIds }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** Law 1: bosses sharing a topology signature. */
export function findTopologyCollisions(bosses: readonly BossDef[]): AntiSlopCollision[] {
  return findCollisions(bosses, computeBossTopologyHash);
}

/** Law 5: bosses declaring the same (trimmed) signature. Bosses without `antiSlop` are skipped. */
export function findSignatureCollisions(bosses: readonly BossDef[]): AntiSlopCollision[] {
  return findCollisions(bosses, (boss) => boss.antiSlop?.signature.trim() ?? null);
}

/* ------------------------------------------------------------------ */
/* Law 2 — Consequence: every declared effect needs sim backing        */
/* ------------------------------------------------------------------ */

interface ConsequenceBacking {
  /** The rig structure the sim reads to produce the effect (used in the failure message). */
  readonly what: string;
  readonly backed: (part: BossPartDef, facts: BossRigFacts) => boolean;
}

const CONSEQUENCE_BACKING: Readonly<Record<BreakConsequenceKind, ConsequenceBacking>> = {
  shot_block: { what: '`blocksShots: true` on the part', backed: (part) => part.blocksShots === true },
  tether: {
    what: 'a phase `tetherAttack` / `tethers[]` edge listing the part as an endpoint',
    backed: (part, facts) => facts.tetherParts.has(part.id),
  },
  wind: {
    what: 'a `windEvent` phase that detaches the body the part is mounted on (the squall is that section\'s rig, not a phase flag)',
    backed: (part, facts) => onDetachedBodyInPhase(part, facts, (phase) => phase.windEvent !== undefined),
  },
  spotlight: {
    what: 'a part-gated summon of a `searchlight` unit, or a telegraphed lock-on `rail_line` of its own',
    backed: (part, facts) =>
      part.attacks.some((attack) => attack.pattern === 'rail_line' && attack.isBeam === true && (attack.telegraphTicks ?? 0) > 0) ||
      facts.phases.some((phase) =>
        (phase.summons ?? []).some(
          (summon) => summon.requiresPartId === part.id && ENEMIES[summon.enemyId].searchlight !== undefined,
        ),
      ),
  },
  summon: {
    what: 'a phase `summons[]` entry gated on the part through `requiresPartId`',
    backed: (part, facts) => facts.summonParts.has(part.id),
  },
  mine_grab: { what: '`grabOrdnance` on the part', backed: (part) => part.grabOrdnance !== undefined },
  armor_shell: {
    what: 'a `partShutterCycle` group, an `armorGroup` shared with a core, or a `presence` cycle on the part',
    backed: (part, facts) => facts.shutterParts.has(part.id) || facts.coreGuards.has(part.id) || part.presence !== undefined,
  },
  limb_sweep: { what: "`pose.kind: 'arc_limb'` on the part", backed: (part) => part.pose?.kind === 'arc_limb' },
  prism_link: {
    what: 'a tether edge endpoint or `pose.kind: \'orbit\'` on the part',
    backed: (part, facts) => facts.tetherParts.has(part.id) || part.pose?.kind === 'orbit',
  },
  rail_carriage: { what: "`pose.kind: 'track_path'` on the part", backed: (part) => part.pose?.kind === 'track_path' },
  regrow_pump: {
    what: 'another part regrowing from it through `regrow.parentPartId`',
    backed: (part, facts) => facts.regrowPumps.has(part.id),
  },
  breach: {
    what: 'a `presence` cycle lifted into the air layer by `layerOverride`',
    backed: (part) => part.presence !== undefined && part.layerOverride !== undefined,
  },
  wall: {
    what: 'a directional `guard` arc on the part, or a `solidWalls` phase that detaches the body the part is mounted on',
    backed: (part, facts) =>
      part.guard !== undefined || onDetachedBodyInPhase(part, facts, (phase) => (phase.solidWalls?.length ?? 0) > 0),
  },
  guard: {
    what: 'an `armorGroup` shared with a core, or a directional `guard` arc',
    backed: (part, facts) => facts.coreGuards.has(part.id) || part.guard !== undefined,
  },
  chain: { what: "`pose.kind: 'chain_follow'` on the part", backed: (part) => part.pose?.kind === 'chain_follow' },
  ammo_tender: {
    what: 'an `ordnanceKind` / mortar attack of its own, or parts regrowing from it through `regrow.parentPartId`',
    backed: (part, facts) =>
      part.attacks.some((attack) => attack.ordnanceKind !== undefined || attack.zoneKind === 'mortar_zone') ||
      facts.regrowPumps.has(part.id),
  },
  orbiter: { what: "`pose.kind: 'orbit'` on the part", backed: (part) => part.pose?.kind === 'orbit' },
};

/** A `guard` / `armor_shell` backed ONLY by an `armorGroup` shared with a core: armor gating, not a consequence. */
function isBareArmorGroupConsequence(part: BossPartDef, kind: BreakConsequenceKind, facts: BossRigFacts): boolean {
  if (kind === 'guard') return part.guard === undefined && facts.coreGuards.has(part.id);
  if (kind === 'armor_shell') {
    return !facts.shutterParts.has(part.id) && part.presence === undefined && facts.coreGuards.has(part.id);
  }
  return false;
}

function validateConsequences(boss: BossDef, antiSlop: BossAntiSlopDef, facts: BossRigFacts): string[] {
  const violations: string[] = [];
  const partIds = new Set(boss.parts.map((part) => part.id));
  for (const part of boss.parts) {
    const kinds = antiSlop.consequences[part.id] ?? [];
    if (kinds.length === 0) {
      // Cores are the kill target, not an optional part: only non-core parts (turrets, hardpoints) must own an effect.
      if (part.role !== 'core') {
        violations.push(
          `[Law 2/Consequence] ${boss.id}: destructible part ${part.id} (${part.role}) declares no break consequence; "break = just less DPS" is slop`,
        );
      }
      continue;
    }
    for (const kind of kinds) {
      if (!CONSEQUENCE_BACKING[kind].backed(part, facts)) {
        violations.push(
          `[Law 2/Consequence] ${boss.id}: ${part.id} declares '${kind}' with no sim backing: expected ${CONSEQUENCE_BACKING[kind].what}`,
        );
      }
    }
  }
  for (const partId of Object.keys(antiSlop.consequences)) {
    if (!partIds.has(partId as BossPartId)) {
      violations.push(`[Law 2/Consequence] ${boss.id}: consequence key '${partId}' is not a part of this boss`);
    }
  }
  const declared = boss.parts.flatMap((part) => (antiSlop.consequences[part.id] ?? []).map((kind) => ({ part, kind })));
  if (declared.length > 0 && declared.every(({ part, kind }) => isBareArmorGroupConsequence(part, kind, facts))) {
    violations.push(
      `[Law 2/Consequence] ${boss.id}: every break consequence is bare \`armorGroup\` gating (guard / armor_shell backed only by a group shared with the core); "core + armored turrets" is slop, add a consequence that genuinely dies with a part`,
    );
  }
  return violations;
}

/* ------------------------------------------------------------------ */
/* Law 3 — Axis: declared origins + rig-derived origins                */
/* ------------------------------------------------------------------ */

const LIMB_POSES: ReadonlySet<string> = new Set(['arc_limb', 'chain_follow']);
const INDEPENDENT_PART_POSES: ReadonlySet<string> = new Set(['orbit', 'path', 'track_path']);

interface OriginBacking {
  /** The rig structure that produces the origin (used in the failure message). */
  readonly what: string;
  readonly backed: (boss: BossDef, facts: BossRigFacts) => boolean;
}

/** Every attack origin and the rig structure that must produce it; declared origins are never trusted on their own. */
const ORIGIN_BACKING: Readonly<Record<AttackOriginKind, OriginBacking>> = {
  hull_center: { what: 'the root hull', backed: () => true },
  limb: {
    what: "a `arc_limb` / `chain_follow` pose on a part",
    backed: (boss) => boss.parts.some((part) => LIMB_POSES.has(part.pose?.kind ?? '')),
  },
  part: {
    what: "an `orbit` / `path` / `track_path` pose on a part",
    backed: (boss) => boss.parts.some((part) => INDEPENDENT_PART_POSES.has(part.pose?.kind ?? '')),
  },
  body: { what: 'a phase `bodyDetach`', backed: (_boss, facts) => facts.detachedBodies.length > 0 },
  arena_hazard: {
    what: 'a `windEvent` phase or a telegraphed zone attack',
    backed: (_boss, facts) => facts.mechanicFlags.includes('wind') || facts.hasZoneAttack,
  },
  below_player: {
    what: 'a part with a `presence` submerge cycle or a `layerOverride` ground-to-air strike',
    backed: (boss) => boss.parts.some((part) => part.presence !== undefined || part.layerOverride !== undefined),
  },
  locked_past_position: { what: 'a `duel_ai` phase', backed: (_boss, facts) => facts.mechanicFlags.includes('duel') },
  summon: { what: 'a phase `summons[]` entry', backed: (_boss, facts) => facts.mechanicFlags.includes('summon') },
  tether: { what: 'a phase `tetherAttack` / `tethers[]` edge', backed: (_boss, facts) => facts.tetherParts.size > 0 },
  wall: { what: 'a phase with `solidWalls`', backed: (_boss, facts) => facts.mechanicFlags.includes('solidWalls') },
};

/** Origins the rig produces on its own; mounted turrets on the root hull derive nothing (they are `hull_center`). */
function deriveAttackOrigins(boss: BossDef, facts: BossRigFacts): ReadonlySet<AttackOriginKind> {
  return new Set<AttackOriginKind>(
    (Object.keys(ORIGIN_BACKING) as AttackOriginKind[]).filter((origin) => ORIGIN_BACKING[origin].backed(boss, facts)),
  );
}

function validateOrigins(boss: BossDef, antiSlop: BossAntiSlopDef, facts: BossRigFacts): string[] {
  const violations: string[] = [];
  for (const origin of new Set(antiSlop.origins)) {
    if (origin !== 'hull_center' && !ORIGIN_BACKING[origin].backed(boss, facts)) {
      violations.push(
        `[Law 3/Axis] ${boss.id}: declares '${origin}' with no rig backing: expected ${ORIGIN_BACKING[origin].what}`,
      );
    }
  }
  const offHull = [...deriveAttackOrigins(boss, facts)].filter((origin) => origin !== 'hull_center').sort();
  if (offHull.length < 2) {
    violations.push(
      `[Law 3/Axis] ${boss.id}: only ${String(offHull.length)} rig-backed attack origin(s) other than hull_center [${offHull.join(', ')}]; needs >= 2 (independently moving limbs/craft, arena hazards, below the player, locked past positions)`,
    );
  }
  return violations;
}

/* ------------------------------------------------------------------ */
/* Law 4 — Silhouette Shift: every declared shift needs sim backing    */
/* ------------------------------------------------------------------ */

interface SilhouetteBacking {
  readonly what: string;
  readonly backed: (boss: BossDef, facts: BossRigFacts) => boolean;
}

function splitAcrossBodies(boss: BossDef): boolean {
  const coreBodies = new Set(boss.parts.filter((part) => part.role === 'core').map((part) => part.bodyIndex ?? 0));
  return coreBodies.size >= 2;
}

function collapsesAcrossForms(forms: NonNullable<BossDef['forms']>): boolean {
  return forms.some((form, index) => index > 0 && form.partIds.length < (forms[index - 1]?.partIds.length ?? 0));
}

/**
 * Rig structures that physically transform the silhouette. Armor gating alone is not a transformation: a
 * "core + 4 armored turrets" boss never changes shape, whatever `armorGroup` its turrets sit in.
 */
function hasStructuralTransformation(boss: BossDef, facts: BossRigFacts): boolean {
  return (
    facts.detachedBodies.length > 0 ||
    facts.formCount >= 2 ||
    facts.mechanicFlags.includes('presenceCycle') ||
    facts.poseKinds.some((kind) => kind !== 'mount') ||
    facts.mechanicFlags.includes('duel') ||
    (boss.bodies ?? []).some((body) => body.turnRateAng > 0)
  );
}

const SILHOUETTE_BACKING: Readonly<Record<SilhouetteShiftKind, SilhouetteBacking>> = {
  detach: {
    what: 'a phase `bodyDetach`, a `track_path` runaway part, or a `spawnFromPart` summon',
    backed: (boss, facts) =>
      facts.detachedBodies.length > 0 ||
      boss.parts.some((part) => part.pose?.kind === 'track_path') ||
      facts.phases.some((phase) => (phase.summons ?? []).some((summon) => summon.spawnFromPart === true)),
  },
  turn: {
    what: 'a detached body that turns (`turnRateAng > 0`, or `orbit_root` facing its travel direction)',
    backed: (_boss, facts) => facts.detachedBodies.some((body) => body.mode === 'orbit_root' || body.turnRateAng > 0),
  },
  burrow: {
    what: 'a part with a `presence` submerge cycle',
    backed: (boss) => boss.parts.some((part) => part.presence !== undefined),
  },
  breach: {
    what: 'a part with a `presence` cycle lifted into the air layer by `layerOverride`',
    backed: (boss) => boss.parts.some((part) => part.presence !== undefined && part.layerOverride !== undefined),
  },
  shed_armor: {
    what: 'a non-core part sharing an `armorGroup` with a core AND a genuine structural transformation (`bodies[]` + `bodyDetach`, >= 2 `forms`, a `presence` cycle, a non-mount articulated pose, `duel_ai`, or a turning hull)',
    backed: (boss, facts) => facts.coreGuards.size > 0 && hasStructuralTransformation(boss, facts),
  },
  split: { what: '>= 2 core parts mounted on distinct bodies', backed: splitAcrossBodies },
  collapse: {
    what: 'a `chain_follow` chain (dead segments recompact) or a later form with fewer parts than the one before',
    backed: (boss) => boss.parts.some((part) => part.pose?.kind === 'chain_follow') || collapsesAcrossForms(boss.forms ?? []),
  },
  form_swap: { what: '>= 2 sequential `forms`', backed: (_boss, facts) => facts.formCount >= 2 },
  fold: {
    what: 'a `joint` or `path` articulated pose',
    backed: (boss) => boss.parts.some((part) => part.pose?.kind === 'joint' || part.pose?.kind === 'path'),
  },
};

function validateSilhouetteShifts(boss: BossDef, antiSlop: BossAntiSlopDef, facts: BossRigFacts): string[] {
  if (antiSlop.silhouetteShifts.length === 0) {
    return [
      `[Law 4/Silhouette] ${boss.id}: declares no silhouette shift; every boss must physically transform (detach, turn, burrow, breach, shed armor, split, collapse, form swap or fold)`,
    ];
  }
  return antiSlop.silhouetteShifts.flatMap((kind) =>
    SILHOUETTE_BACKING[kind].backed(boss, facts)
      ? []
      : [`[Law 4/Silhouette] ${boss.id}: declares '${kind}' with no sim backing: expected ${SILHOUETTE_BACKING[kind].what}`],
  );
}

/* ------------------------------------------------------------------ */
/* Law 6 — D-084: Threat 3–5 escalate through mechanical verbs        */
/* ------------------------------------------------------------------ */

/**
 * Law 6 (Core bosses only): at least one Threat 3–5 mechanical escalation hook — a part-break revenge, a
 * `minThreatRank >= 4` attack or a `threatTelegraph` tightening. Classic bosses that opt into `antiSlop` are exempt.
 */
export function validateBossThreatEscalation(boss: BossDef): string[] {
  if (!isCoreBossId(boss.id) || boss.antiSlop === undefined) return [];
  const attacks = [
    ...boss.parts.flatMap((part) => part.attacks),
    ...[...boss.phases, ...(boss.enragePhases ?? [])].flatMap((phase) => phase.coreAttacks),
  ];
  const hook =
    boss.parts.some((part) => part.onBreakRevenge !== undefined) ||
    attacks.some((attack) => (attack.minThreatRank ?? 0) >= 4) ||
    attacks.some((attack) => attack.threatTelegraph !== undefined);
  return hook
    ? []
    : [
        `[Law 6/D-084] ${boss.id}: no Threat 3-5 mechanical escalation hook (onBreakRevenge on a part, a minThreatRank >= 4 attack, or threatTelegraph tightening); Threat must escalate through verbs, not HP`,
      ];
}

/* ------------------------------------------------------------------ */
/* Laws 2–6 per boss                                                   */
/* ------------------------------------------------------------------ */

/**
 * Returns every Law 2–6 violation of `boss` (empty = compliant). Law 1 is cross-boss: feed the checked bosses to
 * `findTopologyCollisions`; `findSignatureCollisions` covers the cross-boss half of Law 5.
 */
export function validateBossAntiSlop(boss: BossDef): string[] {
  const antiSlop = boss.antiSlop;
  if (antiSlop === undefined) {
    return [`[D-079] ${boss.id}: declares no \`antiSlop\` metadata; signature, silhouetteShifts, consequences and origins are all missing`];
  }
  const facts = computeRigFacts(boss);
  const violations = [...validateConsequences(boss, antiSlop, facts), ...validateOrigins(boss, antiSlop, facts)];
  violations.push(...validateSilhouetteShifts(boss, antiSlop, facts));
  violations.push(...validateBossThreatEscalation(boss));
  if (antiSlop.signature.trim().length === 0) {
    violations.push(`[Law 5/Identity] ${boss.id}: signature must be a non-empty verb tag shown within 3 s of Phase 1`);
  }
  return violations;
}

/* ------------------------------------------------------------------ */
/* Synthetic Boss Rig v2 fixtures                                      */
/* ------------------------------------------------------------------ */

const AIMED_VOLLEY: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 130, rangeFx: 92_160,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 3, spreadAng: 52, bulletRadiusFx: 448, grazeEligible: true,
};

const LOCKON_RAIL: EnemyAttackDef = {
  pattern: 'rail_line', cooldownTicks: 225, firstShotDelayTicks: 120, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_152, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 50, durationTicks: 30,
};

const MORTAR_ROUND: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 215, firstShotDelayTicks: 140, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: false,
  ordnanceKind: 'heavy_rocket', zoneKind: 'mortar_zone', zoneShape: 'circle', zoneRadiusFx: 5_120,
  zoneTelegraphTicks: 54, zoneDurationTicks: 12,
};

const SYNTH_SCALARS = {
  layer: 'ground',
  maxHpSub: 1_000_000,
  coopHpScaleBps: 18_000,
  coreArmorMultBps: 2_500,
  timeoutTicks: 7_200,
  bombDamageCapSub: 35_000,
  extendOnDefeat: false,
  phaseTrigger: 'core_hp',
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  pointBlankHazard: null,
  scoreReward: 20,
  timeoutScoreReward: 10,
  fullDismantleBonusScore: 10,
  phaseAddScoreCap: 6,
} as const satisfies Partial<BossDef>;

type SynthBossFields = Pick<BossDef, 'motion' | 'parts' | 'phases'> &
  Partial<Pick<BossDef, 'bodies' | 'forms' | 'antiSlop'>>;

function synthBoss(id: BossId, fields: SynthBossFields): BossDef {
  return Object.assign({}, SYNTH_SCALARS, { id }, fields);
}

function synthPart(id: BossPartId, role: BossPartRole, armorGroup: number, extras: Partial<BossPartDef> = {}): BossPartDef {
  return Object.assign(
    {
      id, role, armorGroup, maxHpSub: 300_000, armorBps: 0, hitboxRadiusFx: 3_072,
      offsetXFx: 0, offsetYFx: 0, contactDamageSub: 200, scoreReward: 2, capacitorValue: 34_000,
      attacks: [AIMED_VOLLEY],
    },
    extras,
  );
}

function synthPhase(hpThresholdBps: number, activePartIds: readonly BossPartId[], extras: Partial<BossPhaseDef> = {}): BossPhaseDef {
  return Object.assign({ hpThresholdBps, coreAttacks: [], activePartIds, spawnEvents: [] }, extras);
}

function patchBoss(boss: BossDef, patch: Partial<BossDef>): BossDef {
  return Object.assign({}, boss, patch);
}

function patchAntiSlop(boss: BossDef, patch: Partial<BossAntiSlopDef>): BossDef {
  if (boss.antiSlop === undefined) throw new Error(`${boss.id} has no antiSlop to patch`);
  return Object.assign({}, boss, { antiSlop: Object.assign({}, boss.antiSlop, patch) });
}

/** Test-only part id: synthetic fixtures never borrow shipped `BossPartId` literals, so part-id renames cannot break this proof. */
function testPartId(id: string): BossPartId {
  return id as unknown as BossPartId;
}

const WYRM = {
  core: testPartId('test_wyrm_core'),
  seg0: testPartId('test_wyrm_seg0'),
  seg1: testPartId('test_wyrm_seg1'),
  seg2: testPartId('test_wyrm_seg2'),
  stinger: testPartId('test_wyrm_stinger'),
} as const;

/** Caldera drill-wyrm: breaching head, 3 `chain_follow` basalt segments, a mine-gripping maw and a tail core on a detached orbiting body. */
function syntheticDrillWyrm(): BossDef {
  const segment = (id: BossPartId, chainIndex: number, armorGroup: number, extras: Partial<BossPartDef> = {}): BossPartDef =>
    synthPart(id, 'hardpoint', armorGroup, {
      pose: { kind: 'chain_follow', offsetXFx: 0, offsetYFx: -2_048, chainIndex, segmentLenFx: 512 },
      ...extras,
    });
  const all = [WYRM.seg0, WYRM.seg1, WYRM.seg2, WYRM.stinger];
  return synthBoss('boss_s7_magma_behemoth', {
    motion: { kind: 'waypoints', points: [{ xFx: 34_560, yFx: 23_040, dwellTicks: 140 }], speedFx: 224 },
    bodies: [
      { offsetXFx: 0, offsetYFx: 6_144, turnRateAng: 6, speedFx: 96, mode: 'orbit_root', orbitRxFx: 12_288, orbitRyFx: 4_096, orbitPeriodTicks: 300 },
    ],
    parts: [
      synthPart(WYRM.core, 'core', 0, {
        maxHpSub: 1_440_000,
        attacks: [],
        presence: { surfaceTicks: 420, warningTicks: 48, submergedTicks: 180 },
        layerOverride: 'air',
      }),
      segment(WYRM.seg0, 0, 0),
      segment(WYRM.seg1, 1, 1),
      segment(WYRM.seg2, 2, 1, {
        grabOrdnance: { attack: MORTAR_ROUND, damageSub: 300, holdTicks: 180, cooldownTicks: 240 },
        onBreakRevenge: { attack: AIMED_VOLLEY },
      }),
      synthPart(WYRM.stinger, 'core', 0, {
        maxHpSub: 720_000,
        bodyIndex: 1,
        attacks: [LOCKON_RAIL],
        pose: { kind: 'arc_limb', parentId: WYRM.core, offsetXFx: 0, offsetYFx: 3_072, bulgeAng: 48, bulgePeriodTicks: 90, bulgePhaseStepAng: 64 },
      }),
    ],
    phases: [
      synthPhase(10_000, all, { partShutterCycle: { groupA: [WYRM.seg2], groupB: [WYRM.seg1], periodTicks: 120 } }),
      synthPhase(6_000, all, {
        bodyDetach: [1],
        windEvent: { intervalTicks: 300, telegraphTicks: 48, durationTicks: 120, forceFx: 80 },
        summons: [
          {
            enemyId: 'enemy_foundry_interceptor', count: 2, path: 'strafe_h', hpScaleBps: 10_000,
            intervalTicks: 420, initialDelayTicks: 0, maxAlive: 2, phaseAddScoreCap: 6,
            requiresPartId: WYRM.stinger, spawnFromPart: true,
          },
        ],
      }),
    ],
    antiSlop: {
      signature: 'caldera-drill-breach',
      silhouetteShifts: ['burrow', 'breach', 'collapse', 'split', 'detach'],
      consequences: {
        [WYRM.core]: ['breach'],
        [WYRM.seg0]: ['chain', 'guard'],
        [WYRM.seg1]: ['chain'],
        [WYRM.seg2]: ['chain', 'armor_shell', 'mine_grab'],
        [WYRM.stinger]: ['limb_sweep', 'summon', 'wind', 'spotlight'],
      },
      origins: ['hull_center', 'below_player'],
    },
  });
}

const PRISM = {
  core: testPartId('test_prism_core'),
  mirrorA: testPartId('test_prism_mirror_a'),
  mirrorB: testPartId('test_prism_mirror_b'),
  mirrorC: testPartId('test_prism_mirror_c'),
  shuttle: testPartId('test_prism_shuttle'),
  pump: testPartId('test_prism_pump'),
  relay: testPartId('test_prism_relay'),
} as const;

/** Orbiting prism cage: 3 shot-blocking mirrors regrown by a cryo pump, a folding guard relay on a detached body and a rail ammo shuttle. */
function syntheticPrismCage(): BossDef {
  const mirrors = [PRISM.mirrorA, PRISM.mirrorB, PRISM.mirrorC];
  const mirror = (id: BossPartId, startAng: number): BossPartDef =>
    synthPart(id, 'hardpoint', 1, {
      blocksShots: true,
      pose: { kind: 'orbit', offsetXFx: 0, offsetYFx: 0, rxFx: 16_000, ryFx: 5_000, startAng, periodTicks: 300, dir: 1 },
      regrow: { parentPartId: PRISM.pump, delayTicks: 360, hpBps: 10_000 },
    });
  const link = (partAId: BossPartId, partBId: BossPartId): BossTetherAttackDef => ({
    partAId, partBId, damageSub: 150, widthFx: 1_024, telegraphTicks: 40, durationTicks: 60, cooldownTicks: 240,
  });
  return synthBoss('boss_s8_storm_kraken', {
    motion: { kind: 'patrol_sine', amplitudeFx: 15_360, periodTicks: 416 },
    bodies: [
      { offsetXFx: 0, offsetYFx: -6_000, turnRateAng: 8, speedFx: 128, mode: 'orbit_root', orbitRxFx: 20_000, orbitRyFx: 8_000, orbitPeriodTicks: 360 },
    ],
    forms: [
      { phaseCount: 1, partIds: [PRISM.core, ...mirrors, PRISM.pump, PRISM.shuttle] },
      { phaseCount: 1, partIds: [PRISM.core, ...mirrors, PRISM.pump, PRISM.shuttle, PRISM.relay] },
    ],
    parts: [
      synthPart(PRISM.core, 'core', 0, { maxHpSub: 1_480_000, attacks: [] }),
      mirror(PRISM.mirrorA, 0),
      mirror(PRISM.mirrorB, 136),
      mirror(PRISM.mirrorC, 272),
      synthPart(PRISM.pump, 'hardpoint', 0),
      synthPart(PRISM.shuttle, 'hardpoint', 1, {
        attacks: [MORTAR_ROUND],
        pose: {
          kind: 'track_path', offsetXFx: 0, offsetYFx: 0,
          points: [{ xFx: -20_480, yFx: 0 }, { xFx: 20_480, yFx: 0 }],
          speedFx: 96, trackOffsetFx: 0, runawaySpeedFx: 256,
        },
      }),
      synthPart(PRISM.relay, 'hardpoint', 1, {
        bodyIndex: 1,
        pose: { kind: 'joint', parentId: PRISM.core, offsetXFx: 0, offsetYFx: -4_096, angle1024: 128 },
        guard: { kind: 'reflect', halfAngleAng: 96, cooldownTicks: 90 },
        onBreakRevenge: { attack: AIMED_VOLLEY },
      }),
    ],
    phases: [
      synthPhase(10_000, [...mirrors, PRISM.pump, PRISM.shuttle]),
      synthPhase(5_000, [...mirrors, PRISM.pump, PRISM.shuttle, PRISM.relay], {
        bodyDetach: [1],
        solidWalls: [{ id: 0, xFx: 46_080, yFx: 11_520, halfWFx: 1_024, halfHFx: 11_520, vxFx: 96 }],
        tethers: [link(PRISM.mirrorA, PRISM.mirrorB), link(PRISM.mirrorB, PRISM.mirrorC)],
      }),
    ],
    antiSlop: {
      signature: 'prism-cage-refraction',
      silhouetteShifts: ['form_swap', 'shed_armor', 'turn', 'fold'],
      consequences: {
        [PRISM.mirrorA]: ['orbiter', 'shot_block', 'prism_link'],
        [PRISM.mirrorB]: ['orbiter', 'shot_block', 'tether'],
        [PRISM.mirrorC]: ['orbiter', 'shot_block', 'prism_link'],
        [PRISM.pump]: ['regrow_pump', 'guard'],
        [PRISM.shuttle]: ['rail_carriage', 'ammo_tender'],
        [PRISM.relay]: ['guard', 'wall'],
      },
      origins: [],
    },
  });
}

/** The motivating slop: one core plus plain mounted turrets, no rig mechanics. */
function slopBoss(
  id: BossId,
  coreId: BossPartId,
  turretIds: readonly BossPartId[],
  turretExtras: Partial<BossPartDef> = {},
): BossDef {
  const turrets = turretIds.map((turretId, index) =>
    synthPart(turretId, 'turret', 0, {
      offsetXFx: index % 2 === 0 ? -8_704 : 8_704,
      offsetYFx: index < 2 ? 5_632 : -5_632,
      ...turretExtras,
    }),
  );
  return synthBoss(id, {
    motion: { kind: 'patrol_sine', amplitudeFx: 15_360, periodTicks: 416 },
    parts: [synthPart(coreId, 'core', 0, { maxHpSub: 4_200_000, attacks: [] }), ...turrets],
    phases: [synthPhase(10_000, turretIds)],
  });
}

const SLOP_S1_CORE: BossPartId = testPartId('test_slop_s1_core');
const SLOP_S1_TURRET_IDS: readonly BossPartId[] = [
  testPartId('test_slop_s1_turret_fl'),
  testPartId('test_slop_s1_turret_fr'),
  testPartId('test_slop_s1_turret_rl'),
  testPartId('test_slop_s1_turret_rr'),
];

const SLOP_S1: BossDef = slopBoss('boss_s1_colossus', SLOP_S1_CORE, SLOP_S1_TURRET_IDS);

const SLOP_S5: BossDef = slopBoss('boss_s5_cryo_carrier', testPartId('test_slop_s5_core'), [
  testPartId('test_slop_s5_turret_fl'),
  testPartId('test_slop_s5_turret_fr'),
  testPartId('test_slop_s5_turret_rl'),
  testPartId('test_slop_s5_turret_rr'),
]);

/** `blocksShots: true` is the one consequence plain turrets can back without adding a rig-derived attack origin. */
function shotBlockingTurrets(turretIds: readonly BossPartId[]): BossAntiSlopDef['consequences'] {
  const consequences: Partial<Record<BossPartId, readonly BreakConsequenceKind[]>> = {};
  for (const id of turretIds) consequences[id] = ['shot_block'];
  return consequences;
}

/** Both `armorGroup`-backed kinds on every turret of the core's group: the "armored turrets" loophole. */
function bareArmorTurrets(turretIds: readonly BossPartId[]): BossAntiSlopDef['consequences'] {
  const consequences: Partial<Record<BossPartId, readonly BreakConsequenceKind[]>> = {};
  for (const id of turretIds) consequences[id] = ['guard', 'armor_shell'];
  return consequences;
}

/** A "core + 4 turrets" boss whose Laws 2, 4 and 6 are genuinely backed, so Law 3 is the only failure. */
function hullOnlySlop(): BossDef {
  return patchBoss(
    slopBoss('boss_s1_colossus', SLOP_S1_CORE, SLOP_S1_TURRET_IDS, {
      blocksShots: true,
      pose: { kind: 'joint', parentId: SLOP_S1_CORE, offsetXFx: 0, offsetYFx: 0, angle1024: 0 },
      onBreakRevenge: { attack: AIMED_VOLLEY },
    }),
    {
      antiSlop: {
        signature: 'plain-siege-platform',
        silhouetteShifts: ['fold'],
        consequences: shotBlockingTurrets(SLOP_S1_TURRET_IDS),
        origins: ['hull_center'],
      },
    },
  );
}

/* ------------------------------------------------------------------ */
/* Shipped content                                                     */
/* ------------------------------------------------------------------ */

describe('D-079 Anti-Slop Laws — shipped boss content', () => {
  const allBosses: readonly BossDef[] = Object.values(BOSSES);
  const checkedBosses = (): readonly BossDef[] => allBosses.filter((boss) => isBossAntiSlopChecked(boss));

  it('scopes the pending allowlist to existing Core boss ids only and keeps the Wave 2A bosses (S7–S9) out', () => {
    expect(CORE_BOSS_IDS).toHaveLength(10);
    // Subset, not equality: Wave 2 (S7–S10) and Wave 3 (S1–S6) shrink the allowlist without touching this gate.
    for (const id of PENDING_OVERHAUL_ALLOWLIST) {
      expect(isCoreBossId(id), `${id} must be a Core boss`).toBe(true);
      expect(BOSSES[id].id, `${id} must exist in BOSSES`).toBe(id);
    }
    // Wave 2A removed S7–S9: their shipped rigs are held to Laws 1–6 from here on.
    for (const id of ['boss_s7_magma_behemoth', 'boss_s8_storm_kraken', 'boss_s9_aegis_monolith'] as const) {
      expect(PENDING_OVERHAUL_ALLOWLIST.has(id), `${id} left the allowlist in Wave 2A`).toBe(false);
      expect(isBossAntiSlopChecked(BOSSES[id])).toBe(true);
    }
  });

  it('keeps every boss id distinct and valid: exactly the 10 Core + 9 Classic bosses', () => {
    expect(allBosses).toHaveLength(19);
    expect(new Set(allBosses.map((boss) => boss.id)).size).toBe(allBosses.length);
    for (const [key, boss] of Object.entries(BOSSES)) expect(boss.id, `BOSSES.${key}`).toBe(key);
    const classicIds = Object.values(CLASSIC_BOSSES).map((boss) => boss.id);
    for (const bossId of classicIds) expect(isCoreBossId(bossId), `${bossId} must not be a Core boss`).toBe(false);
    expect([...CORE_BOSS_IDS].sort()).toEqual(allBosses.filter((boss) => !classicIds.includes(boss.id)).map((boss) => boss.id).sort());
  });

  it('keeps the Classic boss ids (classic_s1..classic_s10) distinct and valid without requiring antiSlop', () => {
    expect(CLASSIC_SECTOR_ORDER).toEqual(['classic_s1', 'classic_s2', 'classic_s3', 'classic_s4', 'classic_s5', 'classic_s6', 'classic_s7', 'classic_s8', 'classic_s9', 'classic_s10']);
    // Stage 1 has two mini-bosses and no end boss; Stages 2–10 each own one unique Classic boss.
    expect(CLASSIC_SECTOR_ORDER.filter((id) => CLASSIC_SECTORS[id].bossId === null)).toEqual(['classic_s1']);
    const classicBossIds = CLASSIC_SECTOR_ORDER.flatMap((id) => {
      const bossId = CLASSIC_SECTORS[id].bossId;
      return bossId === null ? [] : [bossId];
    });
    expect(classicBossIds).toHaveLength(9);
    expect(new Set(classicBossIds).size).toBe(9);
    expect([...classicBossIds].sort()).toEqual(Object.keys(CLASSIC_BOSSES).sort());
    for (const boss of Object.values(CLASSIC_BOSSES)) {
      expect(BOSSES[boss.id], `${boss.id} must be bound in BOSSES`).toBe(boss);
      expect(isBossAntiSlopChecked(boss), `${boss.id} is only checked once it declares antiSlop`).toBe(boss.antiSlop !== undefined);
    }
  });

  it('Laws 2–6: every checked boss (outside the allowlist, or declaring antiSlop) is compliant', () => {
    const violations = checkedBosses().flatMap((boss) => validateBossAntiSlop(boss));
    expect(violations).toEqual([]);
  });

  it('Law 6 / D-084: every checked Core boss outside the allowlist defines a Threat 3-5 escalation hook', () => {
    const rewritten = checkedBosses().filter((boss) => isCoreBossId(boss.id) && !PENDING_OVERHAUL_ALLOWLIST.has(boss.id));
    expect(rewritten.flatMap((boss) => validateBossThreatEscalation(boss))).toEqual([]);
  });

  it('Law 1 (Topology): no two checked bosses share a causal topology signature', () => {
    expect(findTopologyCollisions(checkedBosses())).toEqual([]);
  });

  it('Law 5 (Identity): no two declared signatures collide', () => {
    expect(findSignatureCollisions(allBosses)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* Validator proof on synthetic Boss Rig v2 bosses                     */
/* ------------------------------------------------------------------ */

describe('D-079 Anti-Slop Laws — validator proof on synthetic Boss Rig v2 bosses', () => {
  it('checks a Core boss once it leaves the allowlist or declares antiSlop; Classic bosses opt in via antiSlop', () => {
    const minimal: BossAntiSlopDef = { signature: 'opt-in', silhouetteShifts: [], consequences: {}, origins: [] };
    // A still-pending Core boss (allowlisted, no `antiSlop` yet); S7–S9 left the allowlist in Wave 2A.
    const core = BOSSES.boss_s1_colossus;
    expect(isBossAntiSlopChecked(core)).toBe(false);
    expect(isBossAntiSlopChecked(core, new Set())).toBe(true);
    expect(isBossAntiSlopChecked(patchBoss(core, { antiSlop: minimal }))).toBe(true);
    const classic = BOSSES.boss_c10_mega_fortress;
    expect(isBossAntiSlopChecked(classic)).toBe(false);
    expect(isBossAntiSlopChecked(classic, new Set())).toBe(false);
    expect(isBossAntiSlopChecked(patchBoss(classic, { antiSlop: minimal }))).toBe(true);
  });

  it('passes two genuinely distinct Boss Rig v2 bosses: a burrowing drill-wyrm and an orbiting prism-form boss', () => {
    const wyrm = syntheticDrillWyrm();
    const prism = syntheticPrismCage();
    expect(validateBossAntiSlop(wyrm)).toEqual([]);
    expect(validateBossAntiSlop(prism)).toEqual([]);
    expect(computeBossTopologyHash(wyrm)).not.toBe(computeBossTopologyHash(prism));
    expect(findTopologyCollisions([wyrm, prism])).toEqual([]);
    expect(findSignatureCollisions([wyrm, prism])).toEqual([]);
  });

  it('keeps a backed example of every consequence and silhouette kind in the synthetic pair', () => {
    const pair = [syntheticDrillWyrm(), syntheticPrismCage()];
    const consequences = sortedUnique(pair.flatMap((boss) => Object.values(boss.antiSlop?.consequences ?? {}).flat()));
    expect(consequences).toEqual(sortedUnique(Object.keys(CONSEQUENCE_BACKING)));
    const shifts = sortedUnique(pair.flatMap((boss) => boss.antiSlop?.silhouetteShifts ?? []));
    expect(shifts).toEqual(sortedUnique(Object.keys(SILHOUETTE_BACKING)));
  });

  it('Law 1 (Topology): rejects "core + 4 plain turrets" repeated under different boss ids', () => {
    const collisions = findTopologyCollisions([SLOP_S1, SLOP_S5, syntheticDrillWyrm()]);
    expect(collisions).toHaveLength(1);
    expect(collisions[0]?.bossIds).toEqual(['boss_s1_colossus', 'boss_s5_cryo_carrier']);
    expect(collisions[0]?.key).toContain('motion=patrol_sine|bodies=1|forms=1|poses=|');
  });

  it('Law 1 (Topology): the signature ignores ids and declaration order but tracks rig changes', () => {
    const wyrm = syntheticDrillWyrm();
    const hash = computeBossTopologyHash(wyrm);
    const renamed = patchBoss(wyrm, { id: 'boss_s8_storm_kraken', parts: [...wyrm.parts].reverse(), phases: [...wyrm.phases].reverse() });
    expect(computeBossTopologyHash(renamed)).toBe(hash);
    const partIds = wyrm.parts.map((part) => part.id);
    const twoForms = patchBoss(wyrm, { forms: [{ phaseCount: 1, partIds }, { phaseCount: 1, partIds }] });
    expect(computeBossTopologyHash(twoForms)).not.toBe(hash);
    expect(computeBossTopologyHash(twoForms)).toContain('forms=2|');
    expect(hash).toBe(
      'motion=waypoints|bodies=2|forms=1|poses=arc_limb+chain_follow|mech=grabOrdnance+guardsCore+presenceCycle+shutter+summon+wind|cons=armor_shell+breach+chain+guard+limb_sweep+mine_grab+spotlight+summon+wind',
    );
  });

  it('Law 2 (Consequence): rejects a slop core + 4 plain turrets whose breaks are "just less DPS"', () => {
    const slop = patchBoss(SLOP_S1, {
      antiSlop: { signature: 'plain-siege-platform', silhouetteShifts: ['shed_armor'], consequences: {}, origins: ['hull_center'] },
    });
    // Every turret fails; the core (the kill target, not an optional part) is exempt from declaring one.
    expect(validateBossAntiSlop(slop).filter((violation) => violation.startsWith('[Law 2'))).toEqual(SLOP_S1_TURRET_IDS.map(
      (id) => `[Law 2/Consequence] boss_s1_colossus: destructible part ${id} (turret) declares no break consequence; "break = just less DPS" is slop`,
    ));
  });

  it('Law 2 (Consequence): rejects declared effects the rig does not back and consequence keys that are not parts', () => {
    const wyrm = syntheticDrillWyrm();
    const unbacked = patchAntiSlop(wyrm, {
      consequences: { ...wyrm.antiSlop?.consequences, [WYRM.seg1]: ['chain', 'tether'], [PRISM.core]: ['guard'] },
    });
    expect(validateBossAntiSlop(unbacked)).toEqual([
      `[Law 2/Consequence] boss_s7_magma_behemoth: ${WYRM.seg1} declares 'tether' with no sim backing: expected a phase \`tetherAttack\` / \`tethers[]\` edge listing the part as an endpoint`,
      `[Law 2/Consequence] boss_s7_magma_behemoth: consequence key '${PRISM.core}' is not a part of this boss`,
    ]);
  });

  it('Law 3 (Axis): rejects a boss whose only attack origin is hull_center', () => {
    // Shot-blocking turrets, a joint-pose fold and a part-break revenge keep Laws 2, 4 and 6 backed, so Law 3 is the only failure.
    const hullOnly = hullOnlySlop();
    expect(validateBossAntiSlop(hullOnly)).toEqual([
      '[Law 3/Axis] boss_s1_colossus: only 0 rig-backed attack origin(s) other than hull_center []; needs >= 2 (independently moving limbs/craft, arena hazards, below the player, locked past positions)',
    ]);
    // A single declared off-hull origin is not enough either — and an unbacked declaration is its own violation.
    const oneDeclared = patchAntiSlop(hullOnly, { origins: ['below_player'] });
    expect(validateBossAntiSlop(oneDeclared)).toEqual([
      '[Law 3/Axis] boss_s1_colossus: declares \'below_player\' with no rig backing: expected a part with a `presence` submerge cycle or a `layerOverride` ground-to-air strike',
      '[Law 3/Axis] boss_s1_colossus: only 0 rig-backed attack origin(s) other than hull_center []; needs >= 2 (independently moving limbs/craft, arena hazards, below the player, locked past positions)',
    ]);
  });

  it('Law 3 (Axis): never trusts unbacked origin strings — a plain hull-only boss declaring below_player + limb fails', () => {
    const liar = patchAntiSlop(hullOnlySlop(), { origins: ['below_player', 'limb'] });
    expect(validateBossAntiSlop(liar)).toEqual([
      '[Law 3/Axis] boss_s1_colossus: declares \'below_player\' with no rig backing: expected a part with a `presence` submerge cycle or a `layerOverride` ground-to-air strike',
      '[Law 3/Axis] boss_s1_colossus: declares \'limb\' with no rig backing: expected a `arc_limb` / `chain_follow` pose on a part',
      '[Law 3/Axis] boss_s1_colossus: only 0 rig-backed attack origin(s) other than hull_center []; needs >= 2 (independently moving limbs/craft, arena hazards, below the player, locked past positions)',
    ]);
  });

  it('Law 2 + Law 4: "core + 4 armorGroup turrets" claiming guard/armor_shell + shed_armor is still slop', () => {
    const armored = patchBoss(SLOP_S1, {
      antiSlop: {
        signature: 'armored-siege-platform',
        silhouetteShifts: ['shed_armor'],
        consequences: bareArmorTurrets(SLOP_S1_TURRET_IDS),
        origins: ['hull_center'],
      },
    });
    const violations = validateBossAntiSlop(armored);
    expect(violations.filter((violation) => violation.startsWith('[Law 2'))).toEqual([
      '[Law 2/Consequence] boss_s1_colossus: every break consequence is bare `armorGroup` gating (guard / armor_shell backed only by a group shared with the core); "core + armored turrets" is slop, add a consequence that genuinely dies with a part',
    ]);
    expect(violations.filter((violation) => violation.startsWith('[Law 4'))).toEqual([
      "[Law 4/Silhouette] boss_s1_colossus: declares 'shed_armor' with no sim backing: expected a non-core part sharing an `armorGroup` with a core AND a genuine structural transformation (`bodies[]` + `bodyDetach`, >= 2 `forms`, a `presence` cycle, a non-mount articulated pose, `duel_ai`, or a turning hull)",
    ]);
  });

  it('Law 3 (Axis): derives origins from the rig when none are declared', () => {
    const wyrm = syntheticDrillWyrm();
    // Rig-derived: chain/limb poses (`limb`), the part-gated summon (`summon`) and the wind event (`arena_hazard`).
    expect(validateBossAntiSlop(patchAntiSlop(wyrm, { origins: [] }))).toEqual([]);
    expect(validateBossAntiSlop(syntheticPrismCage())).toEqual([]);
  });

  it('Law 4 (Silhouette): rejects zero silhouette shifts and shift claims the rig does not back', () => {
    const wyrm = syntheticDrillWyrm();
    expect(validateBossAntiSlop(patchAntiSlop(wyrm, { silhouetteShifts: [] }))).toEqual([
      '[Law 4/Silhouette] boss_s7_magma_behemoth: declares no silhouette shift; every boss must physically transform (detach, turn, burrow, breach, shed armor, split, collapse, form swap or fold)',
    ]);
    expect(validateBossAntiSlop(patchAntiSlop(wyrm, { silhouetteShifts: ['fold'] }))).toEqual([
      "[Law 4/Silhouette] boss_s7_magma_behemoth: declares 'fold' with no sim backing: expected a `joint` or `path` articulated pose",
    ]);
  });

  it('Law 5 (Identity): rejects a missing declaration, a blank signature and duplicate signatures', () => {
    expect(validateBossAntiSlop(SLOP_S1)).toEqual([
      '[D-079] boss_s1_colossus: declares no `antiSlop` metadata; signature, silhouetteShifts, consequences and origins are all missing',
    ]);
    const wyrm = syntheticDrillWyrm();
    expect(validateBossAntiSlop(patchAntiSlop(wyrm, { signature: '   ' }))).toEqual([
      '[Law 5/Identity] boss_s7_magma_behemoth: signature must be a non-empty verb tag shown within 3 s of Phase 1',
    ]);
    const echo = patchAntiSlop(syntheticPrismCage(), { signature: ' caldera-drill-breach ' });
    expect(findSignatureCollisions([wyrm, echo])).toEqual([
      { key: 'caldera-drill-breach', bossIds: ['boss_s7_magma_behemoth', 'boss_s8_storm_kraken'] },
    ]);
  });

  it('Law 6 / D-084: requires a Threat 3-5 escalation hook on every checked Core boss', () => {
    const wyrm = syntheticDrillWyrm();
    expect(validateBossThreatEscalation(wyrm)).toEqual([]);
    expect(validateBossThreatEscalation(syntheticPrismCage())).toEqual([]);
    const stripped = patchBoss(wyrm, {
      parts: wyrm.parts.map((part) => {
        const { onBreakRevenge: _revenge, ...rest } = part;
        return rest;
      }),
    });
    expect(validateBossThreatEscalation(stripped)).toEqual([
      '[Law 6/D-084] boss_s7_magma_behemoth: no Threat 3-5 mechanical escalation hook (onBreakRevenge on a part, a minThreatRank >= 4 attack, or threatTelegraph tightening); Threat must escalate through verbs, not HP',
    ]);
    expect(validateBossAntiSlop(stripped)).toContain(
      '[Law 6/D-084] boss_s7_magma_behemoth: no Threat 3-5 mechanical escalation hook (onBreakRevenge on a part, a minThreatRank >= 4 attack, or threatTelegraph tightening); Threat must escalate through verbs, not HP',
    );
    // A T4 phase-exclusive attack or a T5 telegraph tightening each satisfies the law on their own.
    const withT4 = patchBoss(stripped, {
      parts: stripped.parts.map((part, index) => (index === 0 ? { ...part, attacks: [{ ...AIMED_VOLLEY, minThreatRank: 4 }] } : part)),
    });
    expect(validateBossThreatEscalation(withT4)).toEqual([]);
    const withT5 = patchBoss(stripped, {
      parts: stripped.parts.map((part, index) =>
        index === 0 ? { ...part, attacks: [{ ...AIMED_VOLLEY, threatTelegraph: { bps: 6_000 } }] } : part,
      ),
    });
    expect(validateBossThreatEscalation(withT5)).toEqual([]);
    // Law 6 is Core-only: a Classic boss that opts into antiSlop is not forced into a Threat hook.
    const classic = patchBoss(BOSSES.boss_c10_mega_fortress, {
      antiSlop: { signature: 'classic-opt-in', silhouetteShifts: [], consequences: {}, origins: [] },
    });
    expect(validateBossThreatEscalation(classic)).toEqual([]);
  });
});
