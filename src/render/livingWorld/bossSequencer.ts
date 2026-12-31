import { BOSSES } from '@content/bosses';
import type { AltitudeLayer, BossDef, BossId } from '@content/types';
import { BOSS_RESERVED_SLOTS, FX_SCALE, SECTOR_CLEAR_GRACE_TICKS } from '@sim/constants';
import type { SimEvent } from '@sim/state/events';
import type { EnemySlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import { BOSS_S1_CHAIN_BLAST_POINTS, getBossVisualSpec, type BossVisualSpec } from '../bossVisuals';
import { computeBossScarTier, computeSplitHulkAlpha } from '../bossVisualsCore/overlay';
import { FX, PLAYFIELD_H, PLAYFIELD_W, V03_LIVING } from '../palette';
import type { LivingWorldVfxSink } from './groundAftermath';

export type BossScarTier = 0 | 1 | 2 | 3;

export type BossWreckPhase = 'inactive' | 'seizure' | 'chain_detonation' | 'implosion' | 'split_hulk';

export interface BossCoreLivingState {
  readonly corePartId: string;
  readonly armorGroup: number;
  armorBroken: boolean;
  /** Retraction progress `[0..1]` for this core's blast shutter. */
  shutterOpenT: number;
  shutterAnimRemainingTicks: number;
  alive: boolean;
  uid: number;
}

export interface BossLivingState {
  bossId: string | null;
  layer: AltitudeLayer;
  armorBroken: boolean;
  /** Primary core retraction progress `[0..1]`; animated over 24 ticks by `boss_armor_broken`, steady-state derived from `world.boss`. */
  shutterOpenT: number;
  shutterAnimRemainingTicks: number;
  scarTier: BossScarTier;
  /** Per-core live state supporting both single-core (S1–S3/S5–S6) and dual-core (S4) bosses. */
  readonly cores: BossCoreLivingState[];
  /** Variable-length set of destroyed non-core hardpoint part IDs. */
  readonly wreckedPartIds: Set<string>;
  /** Backwards-compatible 4-slot view synced to the first 4 parts in `spec.parts`. */
  readonly wreckedSockets: [boolean, boolean, boolean, boolean];
  /** Live non-core hardpoint part IDs currently protected by a closed blast shutter (e.g. S3 Ph2+ turrets). */
  readonly shutteredPartIds: Set<string>;
  /** True while an S1-style boss with `lungeExhaust` metadata is in its 48t pre-surge warning or surging forward (`vy > 96`). */
  lungeExhaustActive: boolean;
  /** Remaining ticks of S1 pre-surge lunge exhaust warning (48t on `'charge_warn'` / `'charge_lunge_warning'`). */
  lungeWarningTicks: number;
  /** Last signed S5 crosswind cue direction (`-1` left, `0` none, `+1` right) used as fallback during telegraph if `windForceFx === 0`. */
  lastWindCueSign: -1 | 0 | 1;
  /** Active S6 jet-mode / overdrive visual tier (`0` = standard, `1` = Jet-Mode Ph2, `2` = Overdrive Ph3). */
  jetOverdriveTier: 0 | 1 | 2;
  /** Active boss enrage variant mirrored from `world.boss.enrageVariant` (e.g. S4 twin survivor). */
  enrageVariant: number;
  aliveHardpoints: number;
}

export interface BossWreckState {
  active: boolean;
  bossId: string | null;
  layer: AltitudeLayer;
  phase: BossWreckPhase;
  /** Sequencer age `0..SECTOR_CLEAR_GRACE_TICKS-1`, clocked strictly from `SECTOR_CLEAR_GRACE_TICKS - world.timeline.sectorClearGraceTicks`. */
  ageTicks: number;
  baseX: number;
  baseY: number;
  /** Current rendered anchor including seizure tremble (`0..12`) or downward drift (`82..179`). */
  x: number;
  y: number;
  /** Root keel rotation (`bodyAng1024[0]`) captured on defeat so rotated bosses (e.g. S2 broadside) do not snap upright. */
  rootAng1024: number;
  trembleX: number;
  trembleY: number;
  /** Smooth downward drift driven solely by sequencer ticks during `82..179` (independent of frozen `scrollPx`). */
  driftY: number;
  /** True during ticks `82..179` to reveal the split blackened hulk. */
  showSplitHulk: boolean;
  /** Smooth split-hulk alpha fadeout (`1` across `82..125`, linearly `1 → 0` across `125..155`, `0` for `>= 155`) under the 180t Victory Dance. */
  splitHulkAlpha: number;
  /** Separation gap (px) between port and starboard split hulk halves during `82..179`. */
  splitGapPx: number;
  fullDismantled: boolean;
  readonly wreckedPartIds: Set<string>;
  readonly wreckedSockets: [boolean, boolean, boolean, boolean];
  detonationsFired: number;
  implosionFired: boolean;
}

export const BOSS_SHUTTER_ANIM_TICKS = 24;
export const BOSS_LUNGE_WARNING_TICKS = 66;
export const BOSS_IMPLOSION_FLASH_CAP = 0.45;
export const BOSS_IMPLOSION_RING_INNER_R = 72;
export const BOSS_IMPLOSION_RING_OUTER_R = 110;

/** Fallback socket offsets used only when a defeated boss has no registered `BossVisualSpec`. */
const FALLBACK_ARC_OFFSETS: readonly (readonly [number, number])[] = [
  [-24, 14],
  [23, 14],
  [-24, -16],
  [23, -16],
];

/**
 * Default 14-point port→starboard sweeping multi-stage chain-detonation coordinates
 * (re-exported from `BOSS_S1_CHAIN_BLAST_POINTS` for backwards-compatible unit tests).
 */
export const BOSS_CHAIN_BLAST_POINTS: readonly (readonly [number, number])[] = BOSS_S1_CHAIN_BLAST_POINTS;

interface BossLiveSnapshot {
  valid: boolean;
  bossId: BossId | string | null;
  layer: AltitudeLayer;
  xPx: number;
  yPx: number;
  rootAng1024: number;
  wreckedPartIds: Set<string>;
  wreckedSockets: [boolean, boolean, boolean, boolean];
  fullDismantled: boolean;
}

function partActivationPhase(
  contentBossDef: BossDef | undefined,
  partId: string,
  specPhase: number | undefined,
): number {
  if (specPhase !== undefined) return specPhase;
  if (contentBossDef !== undefined) {
    for (let j = 0; j < contentBossDef.parts.length; j++) {
      const pDef = contentBossDef.parts[j]!;
      if (pDef.id === partId) return pDef.activeFromPhase ?? 0;
    }
  }
  return 0;
}

/** Tracks live boss parts, shutters and the 180-tick wreck sequence. */
export class BossSequencer {
  /** Live boss visual progression state (data-driven via `BossVisualSpec`). */
  readonly boss: BossLivingState = {
    bossId: null,
    layer: 'ground',
    armorBroken: false,
    shutterOpenT: 0,
    shutterAnimRemainingTicks: 0,
    scarTier: 0,
    cores: [],
    wreckedPartIds: new Set<string>(),
    wreckedSockets: [false, false, false, false],
    shutteredPartIds: new Set<string>(),
    lungeExhaustActive: false,
    lungeWarningTicks: 0,
    lastWindCueSign: 0,
    jetOverdriveTier: 0,
    enrageVariant: 0,
    aliveHardpoints: 0,
  };

  /** 0–179 tick Boss Wreck Actor & chain-detonation sequencer (with smooth split-hulk fadeout across 125..155). */
  readonly bossWreck: BossWreckState = {
    active: false,
    bossId: null,
    layer: 'ground',
    phase: 'inactive',
    ageTicks: 0,
    baseX: 0,
    baseY: 0,
    x: 0,
    y: 0,
    rootAng1024: 0,
    trembleX: 0,
    trembleY: 0,
    driftY: 0,
    showSplitHulk: false,
    splitHulkAlpha: 0,
    splitGapPx: 0,
    fullDismantled: false,
    wreckedPartIds: new Set<string>(),
    wreckedSockets: [false, false, false, false],
    detonationsFired: 0,
    implosionFired: false,
  };

  private readonly liveBossParts = new Map<string, Readonly<EnemySlot>>();
  private readonly prevShutteredPartIds = new Set<string>();

  private lastWreckAge = -1;
  private lungeExhaustLastEmitTick = -999;
  private fullDismantleBannerEmitted = false;
  private readonly lastLiveBoss: BossLiveSnapshot = {
    valid: false,
    bossId: null,
    layer: 'ground',
    xPx: PLAYFIELD_W * 0.5,
    yPx: 90,
    rootAng1024: 0,
    wreckedPartIds: new Set<string>(),
    wreckedSockets: [false, false, false, false],
    fullDismantled: false,
  };

  constructor(
    private readonly sink: LivingWorldVfxSink,
    private readonly smokeMaxAlpha: number,
  ) {}

  resetLiveParts(): void {
    this.liveBossParts.clear();
  }

  clearSectorAftermath(): void {
    this.boss.bossId = null;
    this.boss.layer = 'ground';
    this.boss.armorBroken = false;
    this.boss.shutterOpenT = 0;
    this.boss.shutterAnimRemainingTicks = 0;
    this.boss.scarTier = 0;
    this.boss.cores.length = 0;
    this.boss.wreckedPartIds.clear();
    this.boss.wreckedSockets[0] = false;
    this.boss.wreckedSockets[1] = false;
    this.boss.wreckedSockets[2] = false;
    this.boss.wreckedSockets[3] = false;
    this.boss.shutteredPartIds.clear();
    this.prevShutteredPartIds.clear();
    this.boss.lungeExhaustActive = false;
    this.boss.lungeWarningTicks = 0;
    this.boss.lastWindCueSign = 0;
    this.lungeExhaustLastEmitTick = -999;
    this.boss.jetOverdriveTier = 0;
    this.boss.enrageVariant = 0;
    this.boss.aliveHardpoints = 0;

    this.resetBossWreck();
    this.lastLiveBoss.valid = false;
    this.lastLiveBoss.bossId = null;
    this.lastLiveBoss.layer = 'ground';
    this.lastLiveBoss.rootAng1024 = 0;
    this.lastLiveBoss.wreckedPartIds.clear();
    this.lastLiveBoss.wreckedSockets[0] = false;
    this.lastLiveBoss.wreckedSockets[1] = false;
    this.lastLiveBoss.wreckedSockets[2] = false;
    this.lastLiveBoss.wreckedSockets[3] = false;
    this.lastLiveBoss.fullDismantled = false;
  }

  private resetBossWreck(): void {
    this.bossWreck.active = false;
    this.bossWreck.bossId = null;
    this.bossWreck.layer = 'ground';
    this.bossWreck.phase = 'inactive';
    this.bossWreck.ageTicks = 0;
    this.bossWreck.baseX = 0;
    this.bossWreck.baseY = 0;
    this.bossWreck.x = 0;
    this.bossWreck.y = 0;
    this.bossWreck.rootAng1024 = 0;
    this.bossWreck.trembleX = 0;
    this.bossWreck.trembleY = 0;
    this.bossWreck.driftY = 0;
    this.bossWreck.showSplitHulk = false;
    this.bossWreck.splitHulkAlpha = 0;
    this.bossWreck.splitGapPx = 0;
    this.bossWreck.fullDismantled = false;
    this.bossWreck.wreckedPartIds.clear();
    this.bossWreck.wreckedSockets[0] = false;
    this.bossWreck.wreckedSockets[1] = false;
    this.bossWreck.wreckedSockets[2] = false;
    this.bossWreck.wreckedSockets[3] = false;
    this.bossWreck.detonationsFired = 0;
    this.bossWreck.implosionFired = false;
    this.lastWreckAge = -1;
    this.fullDismantleBannerEmitted = false;
  }

  private srand(): number {
    return this.sink.rand() * 2 - 1;
  }

  /** Handle `boss_attack_cue` events (arms 48t pre-surge lunge exhaust on `'charge_warn'` / `'charge_lunge_warning'`). */
  handleBossAttackCue(e: Readonly<SimEvent>, world?: Readonly<WorldState>): void {
    if (e.kind === 'charge_warn' || e.kind === 'charge_lunge_warning') {
      const spec = getBossVisualSpec(world?.boss.bossId ?? this.boss.bossId);
      this.boss.lungeWarningTicks = spec?.lungeExhaust?.warningTicks ?? BOSS_LUNGE_WARNING_TICKS;
      this.boss.lungeExhaustActive = true;
    } else if (e.kind === 'charge_lunge') {
      // Keep 1-tick bridge into surge so `vy > 96` takes over with zero visual gap.
      this.boss.lungeWarningTicks = Math.min(this.boss.lungeWarningTicks, 1);
    }
  }

  /** Record the last signed S5 crosswind cue direction (`-1` left / `+1` right) as fallback during telegraph. */
  handleBossWindCue(e: Readonly<SimEvent>): void {
    if (e.value < 0 || e.kind === 'wind_left') {
      this.boss.lastWindCueSign = -1;
    } else if (e.value > 0 || e.kind === 'wind_right') {
      this.boss.lastWindCueSign = 1;
    }
  }

  /** Kick off the 24-tick sliding blast-shutter animation + twin horizontal pressurized steam jets. */
  handleBossArmorBroken(x: number, y: number, armorGroup?: number): void {
    this.boss.armorBroken = true;
    if (this.boss.cores.length > 0) {
      for (let i = 0; i < this.boss.cores.length; i++) {
        const c = this.boss.cores[i]!;
        if (armorGroup !== undefined && c.armorGroup !== armorGroup) continue;
        if (!c.armorBroken || c.shutterOpenT < 0.05) {
          c.armorBroken = true;
          c.shutterAnimRemainingTicks = BOSS_SHUTTER_ANIM_TICKS;
          c.shutterOpenT = 0;
        }
      }
      const primary = this.boss.cores[0]!;
      this.boss.shutterAnimRemainingTicks = primary.shutterAnimRemainingTicks;
      this.boss.shutterOpenT = primary.shutterOpenT;
    } else {
      this.boss.shutterAnimRemainingTicks = BOSS_SHUTTER_ANIM_TICKS;
      this.boss.shutterOpenT = 0;
    }
    // Twin horizontal pressurized steam jets venting from left & right shutter seams.
    this.sink.spawnSteamArc(
      'steam_jet',
      x - 10,
      y,
      x - 36,
      y,
      -1.8,
      -0.15,
      4,
      V03_LIVING.steamMid,
      V03_LIVING.steamLight,
      24,
    );
    this.sink.spawnSteamArc(
      'steam_jet',
      x + 10,
      y,
      x + 36,
      y,
      1.8,
      -0.15,
      4,
      V03_LIVING.steamMid,
      V03_LIVING.steamLight,
      24,
    );
  }

  /**
   * Handle `boss_defeated` event: replaces the legacy 4-burst handler so there are no
   * double explosions. Emits the conditional `FULL DISMANTLE!` banner and seeds the
   * 180-tick wreck sequencer (which is clocked from `sectorClearGraceTicks`).
   */
  handleBossDefeated(e: Readonly<SimEvent>, world: Readonly<WorldState> | undefined, x: number, y: number): void {
    const full = e.kind === 'full_dismantle' || (world?.boss.fullDismantled ?? false);
    if (full && !this.fullDismantleBannerEmitted) {
      this.fullDismantleBannerEmitted = true;
      this.sink.spawnCallout('FULL DISMANTLE!', FX.fireYellow, PLAYFIELD_W / 2, PLAYFIELD_H / 2 - 40, true);
    }
    // Capture coordinates immediately in case `world.boss` wasn't observed before defeat.
    if (!this.lastLiveBoss.valid) {
      this.lastLiveBoss.xPx = x;
      this.lastLiveBoss.yPx = y;
      this.lastLiveBoss.fullDismantled = full;
    } else {
      this.lastLiveBoss.fullDismantled = full || this.lastLiveBoss.fullDismantled;
    }
  }

  private syncBossCoresFromSpec(spec: BossVisualSpec | null): void {
    const desiredCount = spec ? spec.cores.length : 0;
    const needsRebuild =
      this.boss.cores.length !== desiredCount ||
      (spec !== null &&
        spec.cores.some((c, idx) => this.boss.cores[idx]?.corePartId !== c.corePartId));
    if (!needsRebuild) return;

    this.boss.cores.length = 0;
    if (spec) {
      for (let i = 0; i < spec.cores.length; i++) {
        const c = spec.cores[i]!;
        this.boss.cores.push({
          corePartId: c.corePartId,
          armorGroup: c.armorGroup,
          armorBroken: false,
          shutterOpenT: 0,
          shutterAnimRemainingTicks: 0,
          alive: true,
          uid: -1,
        });
      }
    }
  }

  observeBoss(world: Readonly<WorldState>, isFirstAttach: boolean, tickAdvanced: boolean): void {
    const b = world.boss;
    const spec = getBossVisualSpec(b.bossId);

    if (b.active && !b.defeated && !b.timedOut) {
      if (this.bossWreck.active) this.resetBossWreck();
      this.fullDismantleBannerEmitted = false;

      this.boss.bossId = b.bossId;
      this.boss.layer = spec?.layer ?? 'ground';
      this.syncBossCoresFromSpec(spec);

      // Scan live boss part slots `0..BOSS_RESERVED_SLOTS-1` once (zero heap allocations).
      let jetCoreHidden = false;
      this.liveBossParts.clear();
      const limit = Math.min(BOSS_RESERVED_SLOTS, world.pools.enemies.length);
      for (let i = 0; i < limit; i++) {
        const slot = world.pools.enemies[i]!;
        if (!slot.active || slot.bossPartId === null || slot.hpSub <= 0) continue;
        this.liveBossParts.set(slot.bossPartId, slot);
        if (spec?.jetOverdrive && slot.bossPartId === spec.cores[0]?.corePartId) {
          jetCoreHidden = slot.bossPresence === 1 || slot.bossPresence === 3;
        }
      }

      // Derive variable-length wreckedPartIds & backwards-compatible 4-slot wreckedSockets from `spec.parts`.
      // Dormant `activeFromPhase` staged parts (`activationPhase > b.phaseIndex`) are never marked wrecked.
      const contentBossDef: BossDef | undefined =
        b.bossId !== null && b.bossId in BOSSES ? BOSSES[b.bossId] : undefined;

      this.boss.wreckedPartIds.clear();
      let aliveCount = 0;
      if (spec) {
        for (let k = 0; k < spec.parts.length; k++) {
          const partSpec = spec.parts[k]!;
          const isAlive = this.liveBossParts.has(partSpec.partId);
          const isDormant =
            !isAlive && partActivationPhase(contentBossDef, partSpec.partId, partSpec.activeFromPhase) > b.phaseIndex;
          if (isAlive) {
            aliveCount++;
          } else if (!isDormant) {
            this.boss.wreckedPartIds.add(partSpec.partId);
          }
          if (k < 4) {
            this.boss.wreckedSockets[k] = !isAlive && !isDormant;
          }
        }
        for (let k = spec.parts.length; k < 4; k++) {
          this.boss.wreckedSockets[k] = false;
        }
      } else {
        for (let k = 0; k < 4; k++) this.boss.wreckedSockets[k] = false;
      }
      this.boss.aliveHardpoints = aliveCount;

      // Update per-core armor/shutter/alive states cleanly for single-core and multi-core bosses.
      const globalArmorBroken = b.totalHardpoints > 0 && b.destroyedHardpoints >= b.totalHardpoints;
      let anyCoreBroken = spec && this.boss.cores.length > 0 ? false : globalArmorBroken;
      if (spec && this.boss.cores.length > 0) {
        for (let c = 0; c < this.boss.cores.length; c++) {
          const coreState = this.boss.cores[c]!;
          const coreSpec = spec.cores[c]!;
          const liveUid = this.liveBossParts.get(coreSpec.corePartId)?.uid;
          if (liveUid !== undefined) {
            coreState.alive = true;
            coreState.uid = liveUid;
          } else if (spec.cores.length === 1 && b.coreHpSub > 0) {
            // Single-core bosses with a dormant core (e.g., S6 Otakebi Ph1–2) still have an
            // intact locked core that fires phase `coreAttacks` and emits pre-shot telegraphs.
            coreState.alive = true;
            coreState.uid = b.coreUid;
          } else {
            coreState.alive = false;
            coreState.uid = -1;
          }

          let groupParts = 0;
          let aliveGroupParts = 0;
          let dormantGroupParts = 0;
          let otherGroupParts = 0;
          for (let p = 0; p < spec.parts.length; p++) {
            const partSpec = spec.parts[p]!;
            if (partSpec.armorGroup !== coreSpec.armorGroup) {
              otherGroupParts++;
              continue;
            }
            const partAlive = this.liveBossParts.has(partSpec.partId);
            if (!partAlive && partActivationPhase(contentBossDef, partSpec.partId, partSpec.activeFromPhase) > b.phaseIndex) {
              dormantGroupParts++;
              continue;
            }
            groupParts++;
            if (partAlive) aliveGroupParts++;
          }
          // Spawned cores are guarded only by their currently spawned group (sim tick-start rules).
          // A dormant core such as Otakebi still waits for its staged guards.
          const waitingForGuards = liveUid === undefined && dormantGroupParts > 0;
          const useGroup = groupParts > 0 && (liveUid !== undefined || otherGroupParts > 0 || b.totalHardpoints === 0);
          const coreBroken = !waitingForGuards && (useGroup ? aliveGroupParts === 0 : globalArmorBroken);

          const wasBroken = coreState.armorBroken;
          coreState.armorBroken = coreBroken;
          if (coreBroken) {
            anyCoreBroken = true;
            if (!wasBroken && !isFirstAttach && coreState.shutterAnimRemainingTicks === 0 && coreState.shutterOpenT < 0.01) {
              // Start shutter slide automatically on multi-core group break if event did not target this group
              coreState.shutterAnimRemainingTicks = BOSS_SHUTTER_ANIM_TICKS;
              coreState.shutterOpenT = 0;
            }
            if (coreState.shutterAnimRemainingTicks > 0) {
              coreState.shutterOpenT = Math.min(1, 1 - coreState.shutterAnimRemainingTicks / BOSS_SHUTTER_ANIM_TICKS);
            } else {
              coreState.shutterOpenT = 1;
            }
          } else {
            coreState.shutterAnimRemainingTicks = 0;
            coreState.shutterOpenT = 0;
          }
        }
      }

      // Derive top-level `boss.armorBroken` & `boss.shutterOpenT` cleanly from `cores[0]`
      // when per-core states exist (never clobbering `cores[0]` with another group's timer).
      this.boss.armorBroken = anyCoreBroken;
      if (this.boss.cores.length > 0) {
        const primary = this.boss.cores[0]!;
        this.boss.shutterAnimRemainingTicks = primary.shutterAnimRemainingTicks;
        this.boss.shutterOpenT = primary.shutterOpenT;
      } else if (anyCoreBroken) {
        if (this.boss.shutterAnimRemainingTicks > 0) {
          this.boss.shutterOpenT = Math.min(1, 1 - this.boss.shutterAnimRemainingTicks / BOSS_SHUTTER_ANIM_TICKS);
        } else {
          this.boss.shutterOpenT = 1;
        }
      } else {
        this.boss.shutterAnimRemainingTicks = 0;
        this.boss.shutterOpenT = 0;
      }

      this.boss.scarTier = computeBossScarTier(b.coreHpSub, b.coreMaxHpSub);
      this.boss.enrageVariant = b.enrageVariant;
      if (b.windForceFx !== 0) {
        this.boss.lastWindCueSign = b.windForceFx < 0 ? -1 : 1;
      } else if (b.windTelegraphTicks === 0 && b.windActiveTicks === 0) {
        this.boss.lastWindCueSign = 0;
      }

      // v0.4 Boss visual cues: S3 turret shutter steam vents, S1 charge-lunge 48t warning + surge exhaust,
      // S5 cryo pylon mist aura & S6 jet-mode overdrive
      const bxPx = b.x / FX_SCALE;
      const byPx = b.y / FX_SCALE;
      this.boss.shutteredPartIds.clear();
      if (spec) {
        const shutterCue = spec.turretShutterCue;
        for (let k = 0; k < spec.parts.length; k++) {
          const pSpec = spec.parts[k]!;
          const slot = this.liveBossParts.get(pSpec.partId);
          const isShuttered = slot?.shutterOpen === false;
          if (isShuttered) {
            this.boss.shutteredPartIds.add(pSpec.partId);
          }
          if (
            shutterCue &&
            b.phaseIndex >= shutterCue.minPhaseIndex &&
            !isFirstAttach &&
            tickAdvanced &&
            world.hitStopTicks === 0 &&
            slot
          ) {
            const wasShuttered = this.prevShutteredPartIds.has(pSpec.partId);
            if (isShuttered !== wasShuttered) {
              const sideSign = pSpec.offsetX < 0 ? -1 : 1;
              const sx = slot.x / FX_SCALE;
              const sy = slot.y / FX_SCALE;
              this.sink.spawnSteamArc(
                'steam_jet',
                sx,
                sy,
                sx + sideSign * shutterCue.steamJetLengthPx,
                sy,
                sideSign * 1.1,
                -0.1,
                3,
                shutterCue.ventColor,
                V03_LIVING.steamLight,
                14,
              );
            }
          }
        }
        this.prevShutteredPartIds.clear();
        for (const pid of this.boss.shutteredPartIds) this.prevShutteredPartIds.add(pid);

        const lungeSpec = spec.lungeExhaust;
        const activePhaseDef = contentBossDef?.phases[b.phaseIndex];
        const inSimChargeWarn =
          activePhaseDef?.motion?.kind === 'charge_lunge' && b.motionState.waypointIndex === 1;
        const lungeActive = Boolean(
          lungeSpec &&
            b.phaseIndex >= lungeSpec.minPhaseIndex &&
            (this.boss.lungeWarningTicks > 0 || inSimChargeWarn || b.vy > 96),
        );
        this.boss.lungeExhaustActive = lungeActive;
        if (lungeActive && lungeSpec && tickAdvanced && world.hitStopTicks === 0) {
          if (world.tick % 3 === 0 || world.tick - this.lungeExhaustLastEmitTick >= 3) {
            this.lungeExhaustLastEmitTick = world.tick;
            for (let n = 0; n < lungeSpec.nozzleOffsets.length; n++) {
              const [ox, oy] = lungeSpec.nozzleOffsets[n]!;
              const nx = bxPx + ox;
              const ny = byPx + oy;
              this.sink.spawnSparks(nx, ny, 3, 1.8, 12, false, lungeSpec.glowColor, lungeSpec.coreColor);
              this.sink.spawnSmokePuff(
                nx,
                ny,
                this.srand() * 0.25,
                -0.85,
                7,
                0.32,
                V03_LIVING.smokeMid,
                20,
                null,
              );
            }
          }
        } else if (!lungeActive) {
          this.lungeExhaustLastEmitTick = -999;
        }

        const cryoAura = spec.cryoAura;
        if (cryoAura && tickAdvanced && world.hitStopTicks === 0 && world.tick % 6 === 0) {
          for (let eIdx = 0; eIdx < cryoAura.emitterPartIds.length; eIdx++) {
            const emitterPartId = cryoAura.emitterPartIds[eIdx]!;
            const emitter = this.liveBossParts.get(emitterPartId);
            if (!emitter) continue;
            const px = emitter.x / FX_SCALE;
            const py = emitter.y / FX_SCALE;
            const sideSign = emitter.x < b.x ? -1 : 1;
            this.sink.spawnSmokePuff(
              px + this.srand() * 3,
              py + this.srand() * 2,
              sideSign * 0.35 + this.srand() * 0.15,
              -0.45 - this.sink.rand() * 0.2,
              6,
              0.22,
              cryoAura.mistColor,
              18,
              null,
            );
            this.sink.spawnSparks(
              px,
              py,
              1,
              0.7,
              14,
              false,
              cryoAura.mistColor,
              cryoAura.windStreakColor,
            );
          }
        }

        const jetSpec = spec.jetOverdrive;
        const jetTier: 0 | 1 | 2 = jetSpec
          ? b.phaseIndex >= jetSpec.overdrivePhaseIndex
            ? 2
            : b.phaseIndex >= jetSpec.jetPhaseIndex
              ? 1
              : 0
          : 0;
        this.boss.jetOverdriveTier = jetTier;
        if (jetSpec && !jetCoreHidden && jetTier >= 1 && tickAdvanced && world.hitStopTicks === 0 && world.tick % (jetTier === 2 ? 3 : 5) === 0) {
          for (let n = 0; n < jetSpec.afterburnerOffsets.length; n++) {
            const [ox, oy] = jetSpec.afterburnerOffsets[n]!;
            this.sink.spawnSparks(
              bxPx + ox,
              byPx + oy,
              jetTier === 2 ? 3 : 2,
              2.1,
              10,
              false,
              V03_LIVING.arcOuter,
              V03_LIVING.arcCore,
            );
          }
        }
      } else {
        this.prevShutteredPartIds.clear();
        this.boss.lungeExhaustActive = false;
        this.boss.lungeWarningTicks = 0;
        this.lungeExhaustLastEmitTick = -999;
        this.boss.jetOverdriveTier = 0;
      }

      // Capture last live articulation snapshot for seamless defeat transition even if event dropped.
      this.lastLiveBoss.valid = true;
      this.lastLiveBoss.bossId = b.bossId;
      this.lastLiveBoss.layer = this.boss.layer;
      this.lastLiveBoss.xPx = bxPx;
      this.lastLiveBoss.yPx = byPx;
      this.lastLiveBoss.rootAng1024 = b.bodyAng1024?.[0] ?? 0;
      this.lastLiveBoss.wreckedPartIds.clear();
      for (const pid of this.boss.wreckedPartIds) this.lastLiveBoss.wreckedPartIds.add(pid);
      this.lastLiveBoss.wreckedSockets[0] = this.boss.wreckedSockets[0];
      this.lastLiveBoss.wreckedSockets[1] = this.boss.wreckedSockets[1];
      this.lastLiveBoss.wreckedSockets[2] = this.boss.wreckedSockets[2];
      this.lastLiveBoss.wreckedSockets[3] = this.boss.wreckedSockets[3];
      this.lastLiveBoss.fullDismantled = b.fullDismantled;
      return;
    }

    // Boss no longer active -> clear live lunge/wind cues cleanly.
    this.boss.lungeExhaustActive = false;
    this.boss.lungeWarningTicks = 0;
    this.boss.lastWindCueSign = 0;
    this.lungeExhaustLastEmitTick = -999;

    // Defeated boss → clock the 0–119 tick Boss Wreck Actor strictly from `sectorClearGraceTicks`.
    if (b.defeated && !b.timedOut && world.timeline.sectorClearGraceTicks > 0) {
      const age = Math.max(
        0,
        Math.min(SECTOR_CLEAR_GRACE_TICKS - 1, SECTOR_CLEAR_GRACE_TICKS - world.timeline.sectorClearGraceTicks),
      );
      if (!this.bossWreck.active) {
        const wreckBossId = this.lastLiveBoss.valid && this.lastLiveBoss.bossId ? this.lastLiveBoss.bossId : b.bossId;
        const wreckSpec = getBossVisualSpec(wreckBossId);
        const baseX = this.lastLiveBoss.valid ? this.lastLiveBoss.xPx : b.x / FX_SCALE;
        const baseY = this.lastLiveBoss.valid ? this.lastLiveBoss.yPx : b.y / FX_SCALE;
        const liveRootAng = b.bodyAng1024?.[0] ?? 0;
        const rootAng1024 =
          this.lastLiveBoss.valid && liveRootAng === 0 ? this.lastLiveBoss.rootAng1024 : liveRootAng;
        const fullDismantled = b.fullDismantled || this.lastLiveBoss.fullDismantled;
        this.bossWreck.active = true;
        this.bossWreck.bossId = wreckBossId;
        this.bossWreck.layer = wreckSpec?.layer ?? this.lastLiveBoss.layer;
        this.bossWreck.baseX = baseX;
        this.bossWreck.baseY = baseY;
        this.bossWreck.x = baseX;
        this.bossWreck.y = baseY;
        this.bossWreck.rootAng1024 = rootAng1024;
        this.bossWreck.fullDismantled = fullDismantled;
        this.bossWreck.wreckedPartIds.clear();
        if (fullDismantled && wreckSpec) {
          for (const p of wreckSpec.parts) this.bossWreck.wreckedPartIds.add(p.partId);
        } else {
          for (const pid of this.lastLiveBoss.wreckedPartIds) this.bossWreck.wreckedPartIds.add(pid);
        }
        for (let k = 0; k < 4; k++) {
          this.bossWreck.wreckedSockets[k] = fullDismantled ? true : this.lastLiveBoss.wreckedSockets[k]!;
        }
        const blastLen = wreckSpec && wreckSpec.chainBlastPoints.length > 0
          ? wreckSpec.chainBlastPoints.length
          : BOSS_CHAIN_BLAST_POINTS.length;
        if (isFirstAttach && age > 0) {
          this.bossWreck.detonationsFired =
            age < 12 ? 0 : Math.min(blastLen, Math.floor((age - 12) / 4) + 1);
          this.bossWreck.implosionFired = age >= 68;
          this.lastWreckAge = age;
          this.fullDismantleBannerEmitted = fullDismantled;
        } else {
          this.lastWreckAge = -1;
          if (fullDismantled && !this.fullDismantleBannerEmitted) {
            this.fullDismantleBannerEmitted = true;
            this.sink.spawnCallout('FULL DISMANTLE!', FX.fireYellow, PLAYFIELD_W / 2, PLAYFIELD_H / 2 - 40, true);
          }
        }
      }

      this.advanceBossWreckToAge(age);
      return;
    }

    // Clear wreck state once boss is no longer defeated (e.g., advanced to next sector).
    if (!b.defeated && this.bossWreck.active) {
      this.resetBossWreck();
    }
  }

  private advanceBossWreckToAge(targetAge: number): void {
    const w = this.bossWreck;
    // Process any newly reached integer sequencer ages strictly once (hit-stop / pause safe!).
    for (let age = this.lastWreckAge + 1; age <= targetAge; age++) {
      this.triggerBossWreckTick(age);
    }
    if (targetAge > this.lastWreckAge) {
      this.lastWreckAge = targetAge;
    }

    w.ageTicks = targetAge;
    w.splitHulkAlpha = computeSplitHulkAlpha(targetAge);
    if (targetAge < 12) {
      w.phase = 'seizure';
      w.showSplitHulk = false;
      w.driftY = 0;
      w.splitGapPx = 0;
      w.trembleX = (targetAge & 1) === 0 ? -1 : 1;
      w.trembleY = ((targetAge >> 1) & 1) === 0 ? -1 : 1;
      w.x = w.baseX + w.trembleX;
      w.y = w.baseY + w.trembleY;
    } else if (targetAge < 68) {
      w.phase = 'chain_detonation';
      w.showSplitHulk = false;
      w.driftY = 0;
      w.splitGapPx = 0;
      const blastTick = (targetAge - 12) % 4 === 0 && targetAge <= 64;
      w.trembleX = blastTick ? ((targetAge & 4) === 0 ? -1 : 1) : 0;
      w.trembleY = blastTick ? -1 : 0;
      w.x = w.baseX + w.trembleX;
      w.y = w.baseY + w.trembleY;
    } else if (targetAge < 82) {
      w.phase = 'implosion';
      w.showSplitHulk = false;
      w.driftY = 0;
      w.splitGapPx = 0;
      w.trembleX = 0;
      w.trembleY = 0;
      w.x = w.baseX;
      w.y = w.baseY;
    } else {
      const hulkTicks = targetAge - 82;
      w.phase = 'split_hulk';
      w.showSplitHulk = true;
      w.trembleX = 0;
      w.trembleY = 0;
      w.driftY = hulkTicks * 0.65;
      w.splitGapPx = Math.min(14, 2 + hulkTicks * 0.35);
      w.x = w.baseX;
      w.y = w.baseY + w.driftY;
    }
  }

  private triggerBossWreckTick(age: number): void {
    const w = this.bossWreck;
    const bx = w.baseX;
    const by = w.baseY;
    const spec = getBossVisualSpec(w.bossId);
    const arcOffsets =
      spec && spec.arcSocketOffsets.length > 0 ? spec.arcSocketOffsets : FALLBACK_ARC_OFFSETS;
    const blastPoints =
      spec && spec.chainBlastPoints.length > 0 ? spec.chainBlastPoints : BOSS_CHAIN_BLAST_POINTS;

    // Ticks 0–12: seizure tremble + blue electrical arcs across sockets.
    if (age < 12) {
      if (age % 2 === 0) {
        const len = arcOffsets.length;
        const sA = arcOffsets[(age >> 1) % len]!;
        const sB = arcOffsets[((age >> 1) + 1) % len]!;
        this.sink.spawnSteamArc(
          'electric_arc',
          bx + sA[0],
          by + sA[1],
          bx + sB[0],
          by + sB[1],
          0,
          0,
          2,
          V03_LIVING.arcOuter,
          V03_LIVING.arcCore,
          6,
        );
        this.sink.spawnSteamArc(
          'electric_arc',
          bx,
          by,
          bx + sA[0],
          by + sA[1],
          0,
          0,
          2,
          V03_LIVING.arcOuter,
          V03_LIVING.arcCore,
          5,
        );
        this.sink.addShake(0.06);
      }
      return;
    }

    // Ticks 12–68: 14-point port→starboard sweeping multi-stage detonations + armor plates + micro-shake.
    if (age < 68) {
      const offset = age - 12;
      if (offset % 4 === 0) {
        const blastIdx = offset / 4;
        const pt = blastPoints[blastIdx];
        if (pt) {
          const ex = bx + pt[0];
          const ey = by + pt[1];
          w.detonationsFired++;
          this.sink.spawnExplosion(blastIdx % 3 === 0 ? 'large' : 'medium', ex, ey, 0, null, 1);
          for (let d = 0; d < 2; d++) {
            const ang = this.sink.rand() * Math.PI * 2;
            const spd = 1.4 + this.sink.rand() * 1.4;
            this.sink.spawnDebris(
              'armor_plate',
              ex,
              ey,
              Math.cos(ang) * spd,
              Math.sin(ang) * spd,
              this.srand() * 0.3,
              32 + Math.round(this.sink.rand() * 14),
              V03_LIVING.huskRim,
              null,
              1,
            );
          }
          this.sink.spawnSmokePuff(
            ex,
            ey,
            this.srand() * 0.25,
            -0.3 - this.sink.rand() * 0.2,
            10 + Math.round(this.sink.rand() * 4),
            0.34,
            V03_LIVING.smokeMid,
            30,
            null,
          );
          this.sink.addShake(0.14);
        }
      }
      return;
    }

    // Ticks 68–82: white-gold reactor implosion + dual shockwave rings (72 px & 110 px) + controlled flash.
    if (age === 68 && !w.implosionFired) {
      w.implosionFired = true;
      this.sink.spawnExplosion('large', bx, by, 0, null, 1.5);
      this.sink.spawnSparks(bx, by, 24, 3.0, 26, false, FX.fireYellow, FX.flashCream);
      this.sink.spawnBossShockwaveRing(bx, by, BOSS_IMPLOSION_RING_INNER_R, 18, FX.flashCream, 0);
      this.sink.spawnBossShockwaveRing(bx, by, BOSS_IMPLOSION_RING_OUTER_R, 24, FX.ringWarm, 3);
      this.sink.triggerControlledFlash(BOSS_IMPLOSION_FLASH_CAP);
      this.sink.addShake(0.55);
      for (let d = 0; d < 6; d++) {
        const ang = (d * Math.PI) / 3 + this.srand() * 0.25;
        const spd = 1.8 + this.sink.rand() * 1.4;
        this.sink.spawnDebris(
          d % 2 === 0 ? 'armor_plate' : 'hull_shard',
          bx,
          by,
          Math.cos(ang) * spd,
          Math.sin(ang) * spd,
          this.srand() * 0.35,
          38 + Math.round(this.sink.rand() * 12),
          V03_LIVING.huskRim,
          null,
          1,
        );
      }
      return;
    }

    if (age > 68 && age < 82) {
      if (age % 3 === 0) {
        const s = arcOffsets[age % arcOffsets.length]!;
        this.sink.spawnSteamArc(
          'electric_arc',
          bx,
          by,
          bx + s[0] * 0.8,
          by + s[1] * 0.8,
          0,
          0,
          1.5,
          V03_LIVING.arcOuter,
          V03_LIVING.arcCore,
          4,
        );
      }
      return;
    }

    // Ticks 82–138: split blackened hulk drifting smoothly downward, emitting lazy dark smoke
    // attenuated by `splitHulkAlpha` (stops cleanly before Mach fly-off at age 140..175!).
    if (age >= 82 && age < 138 && (age - 82) % 4 === 0) {
      const fadeAlpha = computeSplitHulkAlpha(age);
      if (fadeAlpha <= 0.05) return;
      const driftY = (age - 82) * 0.65;
      const gap = Math.min(14, 2 + (age - 82) * 0.35);
      const side = ((age - 82) & 4) === 0 ? -1 : 1;
      this.sink.spawnSmokePuff(
        bx + side * (gap + 8) + this.srand() * 4,
        by + driftY + this.srand() * 4,
        this.srand() * 0.2,
        -0.35 - this.sink.rand() * 0.2,
        10 + Math.round(this.sink.rand() * 4),
        Math.min(this.smokeMaxAlpha, 0.55 * fadeAlpha),
        V03_LIVING.smokeDeep,
        32,
        null,
      );
    }
  }

  step(): void {
    // Advance 24-tick boss blast-shutter slide animation (per-core, then derive top-level).
    if (this.boss.cores.length > 0) {
      for (let i = 0; i < this.boss.cores.length; i++) {
        const c = this.boss.cores[i]!;
        if (c.shutterAnimRemainingTicks > 0) {
          c.shutterAnimRemainingTicks--;
          c.shutterOpenT = Math.min(1, 1 - c.shutterAnimRemainingTicks / BOSS_SHUTTER_ANIM_TICKS);
        } else if (c.armorBroken) {
          c.shutterOpenT = 1;
        }
      }
      const primary = this.boss.cores[0]!;
      this.boss.shutterAnimRemainingTicks = primary.shutterAnimRemainingTicks;
      this.boss.shutterOpenT = primary.shutterOpenT;
    } else if (this.boss.shutterAnimRemainingTicks > 0) {
      this.boss.shutterAnimRemainingTicks--;
      this.boss.shutterOpenT = Math.min(1, 1 - this.boss.shutterAnimRemainingTicks / BOSS_SHUTTER_ANIM_TICKS);
    } else if (this.boss.armorBroken) {
      this.boss.shutterOpenT = 1;
    }

    // Decay S1 pre-surge lunge exhaust warning countdown (48t).
    if (this.boss.lungeWarningTicks > 0) {
      this.boss.lungeWarningTicks--;
      if (this.boss.lungeWarningTicks === 0) {
        this.boss.lungeExhaustActive = false;
      }
    }
  }
}
