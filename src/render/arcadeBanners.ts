/**
 * Fire Sharker v0.4 — Headless Arcade Banners State Machine (`WARNING!`, `CAUTION`, `SECTOR START`,
 * `BOSS PHASE`, `SECTOR CLEAR`).
 *
 * Pure deterministic presentation state (ZERO PixiJS, ZERO DOM — safe for headless Vitest).
 * Hosted on `VfxSystem` so `PixiRenderer` renders crisp 1×/2× `pixelFont` headlines & scrolling
 * hazard chevron tapes with `0 B` extra atlas VRAM.
 *
 * Strict Layer & Readability Contract (IMPLEMENTATION_PLAN_V0.4.md §2.5, §5.3):
 *  - Live-combat banners (`sector_start`, `miniboss`, `boss_phase`) render strictly on
 *    `L5_ExplosionsPickups` (under `L6_EnemyBullets` & `L7_PlayerHitboxes`).
 *  - Zero-bullet ceremonial banners (`boss_warning`, `sector_clear`) render on `L8_InWorldHUD`
 *    in the upper-mid band leaving `y ∈ [180..360]` completely unobstructed.
 *  - `reducedFlash === true` disables ALL strobe / blink / pulse flashing (`blinkVisible = true`,
 *    `flashPulse = 0`).
 *  - Every color strictly references audited `V04_PRESENTATION` tokens (zero magenta/violet!).
 */
import type { BossId, SectorId } from '@content/types';
import { SECTOR_CLEAR_GRACE_TICKS } from '@sim/constants';
import type { SimEvent } from '@sim/state/events';
import type { WorldState } from '@sim/state/world';
import { V04_PRESENTATION, type RenderLayerId } from './palette';

export type ArcadeBannerKind =
  | 'sector_start'
  | 'miniboss'
  | 'boss_warning'
  | 'boss_phase'
  | 'sector_clear';

export type BannerLayer = Extract<RenderLayerId, 'L5_ExplosionsPickups' | 'L8_InWorldHUD'>;

export const SECTOR_START_TICKS = 135;
export const MINIBOSS_BANNER_TICKS = 90;
export const BOSS_WARNING_TICKS = 120;
export const BOSS_PHASE_TICKS = 48;
export const SECTOR_CLEAR_BANNER_TICKS = SECTOR_CLEAR_GRACE_TICKS; // 180

export interface ActiveBannerView {
  readonly kind: ArcadeBannerKind;
  readonly layer: BannerLayer;
  /** Logical Y band `[yTop, yBottom]` on the `270×360` playfield. */
  readonly yTop: number;
  readonly yBottom: number;
  readonly ageTicks: number;
  readonly maxTicks: number;
  readonly alpha: number;
  /** Small top label (e.g. `ACT I // SECTOR 02`, `WARNING! WARNING! WARNING!`). */
  readonly kicker: string;
  readonly kickerColor: number;
  /** Main headline text (`WARNING!`, `AZURE ARMADA`, `SECTOR 01 CLEAR`, etc.). */
  readonly headline: string;
  /** Integer pixel-font display multiplier (`1` or `2` for crisp 2× headlines). */
  readonly headlineScale: 1 | 2;
  readonly headlineColor: number;
  /** Secondary subtitle / codename / bonus badge line. */
  readonly subtitle: string;
  readonly subtitleColor: number;
  /** Whether counter-scrolling hazard chevron tapes flank top & bottom edges. */
  readonly hasChevrons: boolean;
  readonly chevronPrimaryColor: number;
  readonly chevronSecondaryColor: number;
  /** Deterministic horizontal scroll offset (logical px) for chevron tapes (0 when `reducedFlash`). */
  readonly chevronOffsetPx: number;
  /** Background band fill & border. */
  readonly bgColor: number;
  readonly borderColor: number;
  /** Always `true` when `reducedFlash` is enabled; never strobes! */
  readonly blinkVisible: boolean;
  /** Subtle pulse intensity `[0, 1]` (`0` when `reducedFlash` is enabled). */
  readonly flashPulse: number;
  /**
   * v0.8 (task h1): draw as floating stencil text (no full-width band) via
   * `drawV8FloatBanner`. `slideX` / `kickerSlideX` are logical-px horizontal offsets of the headline block
   * and the kicker (they enter from opposite sides and leave the same way). Absent when the flag is off.
   */
  readonly floating?: boolean;
  readonly slideX?: number;
  readonly kickerSlideX?: number;
}

/** Ticks a v0.8 floating banner takes to slide in / out. */
export const V8_BANNER_SLIDE_TICKS = 12;

function slideOffset(age: number, max: number, travel: number): number {
  const tIn = Math.min(1, age / V8_BANNER_SLIDE_TICKS);
  const tOut = Math.min(1, Math.max(0, (max - age) / V8_BANNER_SLIDE_TICKS));
  if (tIn < 1) return -Math.round(travel * (1 - tIn) ** 3);
  if (tOut < 1) return Math.round(travel * (1 - tOut) ** 3);
  return 0;
}

/**
 * v0.8 floating-stencil variant of a banner view (flag-gated by the caller): warm kicker colour instead of
 * sector cyan, slide offsets for the combat banners (sector start / caution / phase). Ceremonial banners
 * (`boss_warning`, `sector_clear`) keep their own fades and stay put.
 */
export function v8FloatingBanner(view: ActiveBannerView): ActiveBannerView {
  const slides = view.kind === 'sector_start' || view.kind === 'miniboss' || view.kind === 'boss_phase';
  const travel = 280;
  const slideX = slides ? slideOffset(view.ageTicks, view.maxTicks, travel) : 0;
  return {
    ...view,
    floating: true,
    kickerColor: view.kickerColor === V04_PRESENTATION.sectorCyan ? V04_PRESENTATION.clearCream : view.kickerColor,
    chevronPrimaryColor: view.chevronPrimaryColor === V04_PRESENTATION.sectorCyan ? V04_PRESENTATION.sectorGold : view.chevronPrimaryColor,
    borderColor: view.borderColor === V04_PRESENTATION.sectorCyan ? V04_PRESENTATION.sectorGold : view.borderColor,
    slideX,
    kickerSlideX: -slideX,
  };
}

interface SectorBannerMeta {
  readonly kicker: string;
  readonly title: string;
  readonly clearTitle: string;
}

export const SECTOR_BANNER_META: Readonly<Record<string, SectorBannerMeta>> = {
  sec_1_emerald_foothills: {
    kicker: 'ACT I // SECTOR 01',
    title: 'EMERALD FOOTHILLS',
    clearTitle: 'SECTOR 01 CLEAR',
  },
  sec_2_azure_armada: {
    kicker: 'ACT I // SECTOR 02',
    title: 'AZURE ARMADA',
    clearTitle: 'SECTOR 02 CLEAR',
  },
  sec_3_foundry_rail: {
    kicker: 'ACT II // SECTOR 03',
    title: 'FOUNDRY RAIL',
    clearTitle: 'SECTOR 03 CLEAR',
  },
  sec_4_scorched_dune: {
    kicker: 'ACT II // SECTOR 04',
    title: 'SCORCHED DUNE',
    clearTitle: 'SECTOR 04 CLEAR',
  },
  sec_5_frostbound: {
    kicker: 'ACT III // SECTOR 05',
    title: 'FROSTBOUND PERIMETER',
    clearTitle: 'SECTOR 05 CLEAR',
  },
  sec_5_frostbound_perimeter: {
    kicker: 'ACT III // SECTOR 05',
    title: 'FROSTBOUND PERIMETER',
    clearTitle: 'SECTOR 05 CLEAR',
  },
  sec_6_sky_citadel: {
    kicker: 'ACT III // SECTOR 06',
    title: 'SKY CITADEL "OTAKEBI"',
    clearTitle: 'SECTOR 06 CLEAR',
  },
  sec_7_volcanic_caldera: {
    kicker: 'ACT IV // SECTOR 07',
    title: 'VOLCANIC CALDERA',
    clearTitle: 'SECTOR 07 CLEAR',
  },
  sec_8_tempest_trench: {
    kicker: 'ACT IV // SECTOR 08',
    title: 'TEMPEST TRENCH',
    clearTitle: 'SECTOR 08 CLEAR',
  },
  sec_9_iron_bastion: {
    kicker: 'ACT V // SECTOR 09',
    title: 'IRON BASTION',
    clearTitle: 'SECTOR 09 CLEAR',
  },
  sec_10_apex_overlord: {
    kicker: 'ACT V // SECTOR 10',
    title: 'APEX OVERLORD',
    clearTitle: 'SECTOR 10 CLEAR',
  },
  classic_s1: {
    kicker: 'CLASSIC // STAGE 01',
    title: 'AIRBASE ASSAULT',
    clearTitle: 'STAGE 01 CLEAR',
  },
  classic_s2: {
    kicker: 'CLASSIC // STAGE 02',
    title: 'SWAMP & HARBOR BASE',
    clearTitle: 'STAGE 02 CLEAR',
  },
  classic_s3: {
    kicker: 'CLASSIC // STAGE 03',
    title: 'AZURE ARCHIPELAGO',
    clearTitle: 'STAGE 03 CLEAR',
  },
  classic_s4: {
    kicker: 'CLASSIC // STAGE 04',
    title: 'CHASM & RAIL YARDS',
    clearTitle: 'STAGE 04 CLEAR',
  },
  classic_s5: {
    kicker: 'CLASSIC // STAGE 05',
    title: 'OLIVE MILITARY COMPLEX',
    clearTitle: 'STAGE 05 CLEAR',
  },
  classic_s6: {
    kicker: 'CLASSIC // STAGE 06',
    title: 'DUNES & TRENCH MAZE',
    clearTitle: 'STAGE 06 CLEAR',
  },
  classic_s7: {
    kicker: 'CLASSIC // STAGE 07',
    title: 'METROPOLIS & CANAL',
    clearTitle: 'STAGE 07 CLEAR',
  },
  classic_s8: {
    kicker: 'CLASSIC // STAGE 08',
    title: 'REEF ARMADA',
    clearTitle: 'STAGE 08 CLEAR',
  },
  classic_s9: {
    kicker: 'CLASSIC // STAGE 09',
    title: 'GLACIER & PIPELINES',
    clearTitle: 'STAGE 09 CLEAR',
  },
  classic_s10: {
    kicker: 'CLASSIC // STAGE 10',
    title: 'CITADEL STRONGHOLD',
    clearTitle: 'STAGE 10 CLEAR',
  },
};

export const BOSS_BANNER_SUBTITLES: Readonly<Record<BossId, string>> = {
  boss_s1_colossus: 'COLOSSUS // SIEGE CHARGER',
  boss_s2_dreadnought: 'AZURE DREADNOUGHT // CARRIER',
  boss_s3_rail_fortress: 'RAIL-FORTRESS // SIEGE TRAIN',
  boss_s4_twin_leviathan: 'TWIN-HULL LEVIATHAN',
  boss_s5_cryo_carrier: 'CRYO-CARRIER VANGUARD',
  boss_s6_otakebi: 'OTAKEBI // AERIAL CITADEL',
  boss_s7_magma_behemoth: 'MAGMA BEHEMOTH // CALDERA WALKER',
  boss_s8_storm_kraken: 'STORM KRAKEN // TEMPEST DREADNOUGHT',
  boss_s9_aegis_monolith: 'AEGIS MONOLITH // SHIELD FORTRESS',
  boss_s10_crimson_sovereign: 'CRIMSON SOVEREIGN // STRATOSPHERE COMMAND',
  boss_c2_gantry: 'HARBOR GANTRY CRAWLER',
  boss_c3_battleship: 'EMERALD SEA BATTLESHIP',
  boss_c4_rail_dome: 'RAIL SIEGE DOME FORTRESS',
  boss_c5_hover_tank: 'SLIDING-POD HOVER-TANK',
  boss_c6_super_bomber: 'DUNE CAMO SUPER-BOMBER',
  boss_c7_bomber_trio: 'SILVER HEAVY BOMBER WING',
  boss_c8_carrier: 'REEF SUPERCARRIER ARMADA',
  boss_c9_hovercraft_trio: 'GLACIER HOVERCRAFT TRIO',
  boss_c10_mega_fortress: 'CITADEL MEGA FORTRESS',
};

export const SECTOR_MINI_BOSS_BANNER_SUBTITLE: Readonly<Partial<Record<SectorId, string>>> = {
  sec_1_emerald_foothills: 'IRON VANGUARD GUNSHIP',
  sec_2_azure_armada: 'ARMADA COMMAND DESTROYER',
  sec_3_foundry_rail: 'ARMORED SIEGE LOCOMOTIVE',
  sec_4_scorched_dune: 'DUNE FORTRESS GUNSHIP',
  sec_5_frostbound_perimeter: 'PERMAFROST INTERCEPTOR',
  sec_6_sky_citadel: 'CITADEL ESCORT FRIGATE',
  sec_7_volcanic_caldera: 'CALDERA SIEGE LANDSHIP',
  sec_8_tempest_trench: 'TEMPEST COMMAND CRUISER',
  sec_9_iron_bastion: 'BASTION ARMORED LOCOMOTIVE',
  sec_10_apex_overlord: 'SOVEREIGN VANGUARD FRIGATE',
};

export const MINI_BOSS_BANNER_SUBTITLE: Readonly<Record<string, string>> = {
  enemy_heavy_gunship: 'IRON VANGUARD GUNSHIP',
  enemy_destroyer: 'ARMADA COMMAND DESTROYER',
  enemy_rail_locomotive: 'ARMORED SIEGE LOCOMOTIVE',
  enemy_rocket_battery: 'DUNE ROCKET COMMAND',
  enemy_glacier_gunship: 'PERMAFROST INTERCEPTOR',
  enemy_sky_frigate: 'CITADEL ESCORT FRIGATE',
  enemy_classic_heavy_tank: 'HEAVY SUPER-TANK',
  enemy_heavy_cruiser: 'ARMADA HEAVY CRUISER',
  enemy_heavy_landship: 'SIEGE LANDSHIP',
  enemy_heavy_crawler: 'ARMORED HEAVY CRAWLER',
  enemy_super_bomber: 'STRATEGIC SUPER-BOMBER',
  enemy_torpedo_bomber: 'TORPEDO COMMAND BOMBER',
  enemy_foundry_gunship: 'FOUNDRY ASSAULT GUNSHIP',
  enemy_aegis_ace: 'AEGIS COMMAND ACE',
};

/**
 * Map a raw elite / mini-boss enemy id (e.g. `enemy_classic_heavy_tank`) to a proper arcade
 * callsign so banners never display raw code identifiers like `ENEMY CLASSIC HEAVY TANK`.
 */
export function miniBossBannerSubtitle(kind: string, sectorId?: SectorId | string): string {
  const trimmed = kind.trim();
  const sectorKey = sectorId as SectorId | undefined;
  if (sectorKey !== undefined && trimmed === 'enemy_heavy_gunship') {
    const bySector = SECTOR_MINI_BOSS_BANNER_SUBTITLE[sectorKey];
    if (bySector !== undefined) return bySector;
  }
  if (trimmed.length === 0) {
    if (sectorKey !== undefined && SECTOR_MINI_BOSS_BANNER_SUBTITLE[sectorKey] !== undefined) {
      return SECTOR_MINI_BOSS_BANNER_SUBTITLE[sectorKey]!;
    }
    return 'ARMORED COMMANDER';
  }
  const mapped = MINI_BOSS_BANNER_SUBTITLE[trimmed];
  if (mapped !== undefined) return mapped;
  // Already a human callsign (not an `enemy_*` id): preserve uppercase.
  if (!trimmed.startsWith('enemy_')) {
    return trimmed.toUpperCase();
  }
  const humanized = trimmed.replace(/^enemy_/, '').replace(/_/g, ' ').toUpperCase();
  return humanized.length > 0 ? humanized : 'ARMORED COMMANDER';
}

function sectorMeta(sectorId: SectorId | string): SectorBannerMeta {
  return (
    SECTOR_BANNER_META[sectorId] ?? {
      kicker: 'SORTIE // SECTOR 01',
      title: 'EMERALD FOOTHILLS',
      clearTitle: 'SECTOR 01 CLEAR',
    }
  );
}

function bossSubtitle(bossId: BossId | null): string {
  if (bossId && bossId in BOSS_BANNER_SUBTITLES) return BOSS_BANNER_SUBTITLES[bossId];
  return 'HOSTILE COMMAND UNIT';
}

function phaseCueTitle(bossId: BossId | null, phaseIndex: number, enrageVariant: number, kind: string): string {
  if (kind === 'solar_lance' || (bossId === 'boss_s4_twin_leviathan' && enrageVariant === 1)) {
    return 'SOLAR LANCE OVERCLOCK';
  }
  if (kind === 'sandstorm' || (bossId === 'boss_s4_twin_leviathan' && enrageVariant === 2)) {
    return 'SANDSTORM BARRAGE';
  }
  if (bossId === 'boss_s6_otakebi') {
    if (phaseIndex === 1) return 'PHASE 2 // JET-MODE ENGAGED';
    if (phaseIndex >= 2) return 'PHASE 3 // CORE OVERDRIVE';
  }
  if (bossId === 'boss_s1_colossus' && phaseIndex >= 2) return 'PHASE 3 // SIEGE CHARGE';
  if (bossId === 'boss_s3_rail_fortress' && phaseIndex >= 1) return `PHASE ${phaseIndex + 1} // BLAST SHUTTERS`;
  if (bossId === 'boss_s5_cryo_carrier' && phaseIndex >= 1) return `PHASE ${phaseIndex + 1} // CRYO GALE`;
  if (bossId === 'boss_s7_magma_behemoth') {
    if (phaseIndex === 1) return 'PHASE 2 // CALDERA ERUPTION';
    if (phaseIndex >= 2) return 'PHASE 3 // MELTDOWN CORE';
  }
  if (bossId === 'boss_s8_storm_kraken') {
    if (phaseIndex === 1) return 'PHASE 2 // MAELSTROM SURGE';
    if (phaseIndex >= 2) return 'PHASE 3 // EYE OF THE STORM';
  }
  if (bossId === 'boss_s9_aegis_monolith') {
    if (phaseIndex === 1) return 'PHASE 2 // AEGIS ROTATION';
    if (phaseIndex >= 2) return 'PHASE 3 // PRISM OVERCHARGE';
  }
  if (bossId === 'boss_s10_crimson_sovereign') {
    if (phaseIndex === 1) return 'PHASE 2 // IMPERIAL CANOPY';
    if (phaseIndex === 2) return 'PHASE 3 // SOVEREIGN LANCE';
    if (phaseIndex >= 3) return 'FINAL PHASE // APEX OVERDRIVE';
  }
  return `PHASE ${Math.max(2, phaseIndex + 1)} ENGAGED`;
}

interface InternalBannerSlot {
  active: boolean;
  kind: ArcadeBannerKind;
  layer: BannerLayer;
  ageTicks: number;
  maxTicks: number;
  kicker: string;
  headline: string;
  subtitle: string;
  sectorId: string;
  bossId: BossId | null;
  fullDismantled: boolean;
  noHitValid: boolean;
  timedOut: boolean;
}

/** True iff at least one active enemy projectile/beam/ordnance exists on the playfield. */
export function hasActiveEnemyBullets(world: Readonly<WorldState>): boolean {
  const bullets = world.pools.enemyBullets;
  for (let i = 0; i < bullets.length; i++) {
    if (bullets[i]!.active) return true;
  }
  return false;
}

function emptySlot(layer: BannerLayer): InternalBannerSlot {
  return {
    active: false,
    kind: layer === 'L8_InWorldHUD' ? 'boss_warning' : 'sector_start',
    layer,
    ageTicks: 0,
    maxTicks: 1,
    kicker: '',
    headline: '',
    subtitle: '',
    sectorId: 'sec_1_emerald_foothills',
    bossId: null,
    fullDismantled: false,
    noHitValid: false,
    timedOut: false,
  };
}

/**
 * Pure headless arcade banner controller hosting two independent non-colliding slots:
 *  - `l5Slot`: live-combat banners (`sector_start`, `miniboss`, `boss_phase`) on `L5_ExplosionsPickups`.
 *  - `l8Slot`: zero-bullet ceremonial banners (`boss_warning`, `sector_clear`) on `L8_InWorldHUD`.
 */
export class ArcadeBannerSystem {
  private readonly l5Slot: InternalBannerSlot = emptySlot('L5_ExplosionsPickups');
  private readonly l8Slot: InternalBannerSlot = emptySlot('L8_InWorldHUD');
  private lastAnnouncedSectorKey = '';
  private lastBossEntryActive = false;
  private lastClearGraceActive = false;
  private liveEnemyBulletsPresent = false;

  reset(): void {
    this.l5Slot.active = false;
    this.l5Slot.bossId = null;
    this.l8Slot.active = false;
    this.l8Slot.bossId = null;
    this.lastAnnouncedSectorKey = '';
    this.lastBossEntryActive = false;
    this.lastClearGraceActive = false;
    this.liveEnemyBulletsPresent = false;
  }

  /** Clear sector-scoped live banners on sector transition without leaking stale alerts. */
  clearSector(): void {
    this.l5Slot.active = false;
    this.l5Slot.bossId = null;
    this.l8Slot.active = false;
    this.l8Slot.bossId = null;
    this.lastBossEntryActive = false;
    this.lastClearGraceActive = false;
    this.liveEnemyBulletsPresent = false;
  }

  triggerSectorStart(sectorId: SectorId | string): void {
    const meta = sectorMeta(sectorId);
    const s = this.l5Slot;
    s.active = true;
    s.kind = 'sector_start';
    s.layer = 'L5_ExplosionsPickups';
    s.ageTicks = 0;
    s.maxTicks = SECTOR_START_TICKS;
    s.kicker = meta.kicker;
    s.headline = meta.title;
    s.subtitle = '';
    s.sectorId = sectorId;
  }

  triggerMiniBoss(subtitle = 'ARMORED COMMANDER', sectorId?: SectorId | string): void {
    const resolvedSubtitle = miniBossBannerSubtitle(subtitle, sectorId);
    const s = this.l5Slot;
    // Deduplicate back-to-back triggers for the same active elite banner (no reset/double fire).
    if (s.active && s.kind === 'miniboss' && s.subtitle === resolvedSubtitle) return;
    s.active = true;
    s.kind = 'miniboss';
    s.layer = 'L5_ExplosionsPickups';
    s.ageTicks = 0;
    s.maxTicks = MINIBOSS_BANNER_TICKS;
    s.kicker = 'ALERT';
    s.headline = 'CAUTION // ELITE UNIT';
    s.subtitle = resolvedSubtitle;
  }

  triggerBossWarning(bossId: BossId | null, durationTicks = BOSS_WARNING_TICKS): void {
    // Dismiss any lingering L5 banner so WARNING! commands the entry sequence cleanly.
    this.l5Slot.active = false;
    const s = this.l8Slot;
    s.active = true;
    s.kind = 'boss_warning';
    s.layer = 'L8_InWorldHUD';
    s.ageTicks = 0;
    s.maxTicks = Math.max(1, Math.trunc(durationTicks));
    s.kicker = 'WARNING! WARNING! WARNING!';
    s.headline = 'WARNING!';
    s.subtitle = bossSubtitle(bossId);
    s.bossId = bossId;
    s.timedOut = false;
  }

  triggerBossPhase(bossId: BossId | null, phaseIndex: number, enrageVariant = 0, kind = ''): void {
    const s = this.l5Slot;
    s.active = true;
    s.kind = 'boss_phase';
    s.layer = 'L5_ExplosionsPickups';
    s.ageTicks = 0;
    s.maxTicks = BOSS_PHASE_TICKS;
    s.kicker = enrageVariant > 0 ? 'BOSS ENRAGE' : 'PHASE SHIFT';
    s.headline = phaseCueTitle(bossId, phaseIndex, enrageVariant, kind);
    s.subtitle = '';
    s.bossId = bossId;
  }

  triggerSectorClear(
    sectorId: SectorId | string,
    fullDismantled: boolean,
    noHitValid: boolean,
    initialAgeTicks = 0,
    timedOut = false,
    bossId?: BossId | null,
  ): void {
    this.l5Slot.active = false;
    const meta = sectorMeta(sectorId);
    const s = this.l8Slot;
    if (bossId !== undefined) s.bossId = bossId;
    const effectiveFullDismantled = !timedOut && fullDismantled;
    const effectiveNoHit = !timedOut && noHitValid;
    s.active = true;
    s.kind = 'sector_clear';
    s.layer = 'L8_InWorldHUD';
    s.ageTicks = Math.max(0, initialAgeTicks);
    s.maxTicks = SECTOR_CLEAR_BANNER_TICKS;
    s.kicker = timedOut
      ? 'TIME UP // TARGET ESCAPED'
      : s.bossId === null
        ? 'AREA SECURED'
        : 'TARGET DESTROYED';
    s.headline = meta.clearTitle;
    s.subtitle = timedOut
      ? 'TARGET ESCAPED'
      : effectiveFullDismantled && effectiveNoHit
        ? 'FULL DISMANTLE! + NO-HIT BONUS'
        : effectiveFullDismantled
          ? 'FULL DISMANTLE!'
          : effectiveNoHit
            ? 'NO-HIT BONUS'
            : '';
    s.sectorId = sectorId;
    s.fullDismantled = effectiveFullDismantled;
    s.noHitValid = effectiveNoHit;
    s.timedOut = timedOut;
  }

  /** Consume sim events relevant to arcade banners (pure read-only on `world`). */
  ingestEvent(e: Readonly<SimEvent>, world?: Readonly<WorldState>): void {
    switch (e.type) {
      case 'miniboss_warning':
        this.triggerMiniBoss(e.kind, world?.timeline.sectorId);
        break;
      case 'boss_warning': {
        const bossId = world?.boss.bossId ?? null;
        const dur =
          world && world.boss.active && world.boss.entryRemainingTicks > 0
            ? world.boss.entryRemainingTicks
            : BOSS_WARNING_TICKS;
        this.triggerBossWarning(bossId, dur);
        break;
      }
      case 'boss_phase_shift': {
        const bossId = world?.boss.bossId ?? null;
        const phaseIndex = e.value > 0 ? e.value : (world?.boss.phaseIndex ?? 1);
        this.triggerBossPhase(bossId, phaseIndex, world?.boss.enrageVariant ?? 0, e.kind);
        break;
      }
      case 'boss_enrage': {
        const bossId = world?.boss.bossId ?? null;
        const variant = e.value > 0 ? e.value : (world?.boss.enrageVariant ?? 1);
        this.triggerBossPhase(bossId, world?.boss.phaseIndex ?? 1, variant, e.kind);
        break;
      }
      case 'boss_defeated': {
        const timedOut = e.kind === 'timeout' || (world?.boss.timedOut ?? false);
        if (timedOut) break;
        const sectorId = world?.timeline.sectorId ?? 'sec_1_emerald_foothills';
        const fullDismantled = e.kind === 'full_dismantle' || (world?.boss.fullDismantled ?? false);
        const noHit = world?.timeline.sectorNoHitValid ?? false;
        this.triggerSectorClear(sectorId, fullDismantled, noHit, 0, false, world?.boss.bossId);
        break;
      }
      case 'sector_cleared': {
        if (this.l8Slot.active && this.l8Slot.kind === 'sector_clear') break;
        const sectorId = world?.timeline.sectorId ?? 'sec_1_emerald_foothills';
        const timedOut = world?.boss.timedOut ?? false;
        const fullDismantled = !timedOut && (world?.boss.fullDismantled ?? false);
        const noHit = !timedOut && (world?.timeline.sectorNoHitValid ?? false);
        this.triggerSectorClear(sectorId, fullDismantled, noHit, 0, timedOut, world?.boss.bossId);
        break;
      }
      default:
        break;
    }
  }

  /** Observe live `WorldState` for Sector Start cards & boss entry / clear grace synchronization. */
  observeWorld(world: Readonly<WorldState>): void {
    const isBossPractice = world.rules.runKind === 'boss_practice';
    this.liveEnemyBulletsPresent = hasActiveEnemyBullets(world);

    // 1. Sector Start Title Card (skipped in Boss Practice!)
    const sectorKey = `${world.timeline.sectorIndex}:${world.timeline.sectorId}`;
    if (sectorKey !== this.lastAnnouncedSectorKey) {
      this.lastAnnouncedSectorKey = sectorKey;
      if (!isBossPractice && world.phase === 'Playing' && world.timeline.segmentIndex === 0 && world.timeline.segmentTick <= 15) {
        this.triggerSectorStart(world.timeline.sectorId);
      }
    }

    // 2. Sync Boss Entry WARNING! banner:
    //    - On mid-entry attachment, initialize remaining ticks strictly from `world.boss.entryRemainingTicks` (NEVER a fresh 120t!).
    //    - Keep remaining ticks bounded by `world.boss.entryRemainingTicks` while entry runs.
    //    - Immediately expire `boss_warning` the exact tick `world.boss.entryRemainingTicks === 0` (when boss is active or exited entry).
    const bossEntryNow = world.boss.active && world.boss.entryRemainingTicks > 0;
    if (bossEntryNow) {
      if (!this.lastBossEntryActive && (!this.l8Slot.active || this.l8Slot.kind !== 'boss_warning')) {
        this.triggerBossWarning(world.boss.bossId, world.boss.entryRemainingTicks);
      } else if (this.l8Slot.active && this.l8Slot.kind === 'boss_warning') {
        if (world.boss.bossId !== null) {
          this.l8Slot.bossId = world.boss.bossId;
          this.l8Slot.subtitle = bossSubtitle(world.boss.bossId);
        }
        const remaining = this.l8Slot.maxTicks - this.l8Slot.ageTicks;
        if (remaining > world.boss.entryRemainingTicks) {
          this.l8Slot.maxTicks = this.l8Slot.ageTicks + world.boss.entryRemainingTicks;
        }
      }
    } else if (
      this.l8Slot.active &&
      this.l8Slot.kind === 'boss_warning' &&
      ((world.boss.active && world.boss.entryRemainingTicks === 0) || this.lastBossEntryActive)
    ) {
      this.l8Slot.active = false;
    }
    this.lastBossEntryActive = bossEntryNow;

    // 3. Synchronize Sector Clear age strictly with `SECTOR_CLEAR_GRACE_TICKS - sectorClearGraceTicks`
    //    (renders neutral `TIME UP // TARGET ESCAPED` when `world.boss.timedOut === true`,
    //     or `AREA SECURED` on no-end-boss stages like Classic Stage 1 where `world.boss.bossId === null`!).
    const inClearGrace =
      world.timeline.sectorClearInvuln &&
      (world.boss.defeated || world.boss.timedOut || world.boss.bossId === null);
    if (inClearGrace) {
      const timedOut = world.boss.timedOut;
      const clearAge = Math.max(0, SECTOR_CLEAR_GRACE_TICKS - world.timeline.sectorClearGraceTicks);
      if (!this.lastClearGraceActive && (!this.l8Slot.active || this.l8Slot.kind !== 'sector_clear')) {
        this.triggerSectorClear(
          world.timeline.sectorId,
          !timedOut && world.boss.fullDismantled,
          !timedOut && world.timeline.sectorNoHitValid,
          clearAge,
          timedOut,
          world.boss.bossId,
        );
      } else if (this.l8Slot.active && this.l8Slot.kind === 'sector_clear') {
        this.l8Slot.ageTicks = clearAge;
        this.l8Slot.timedOut = timedOut;
        this.l8Slot.bossId = world.boss.bossId;
        this.l8Slot.fullDismantled = !timedOut && world.boss.fullDismantled;
        this.l8Slot.noHitValid = !timedOut && world.timeline.sectorNoHitValid;
        if (timedOut) {
          this.l8Slot.kicker = 'TIME UP // TARGET ESCAPED';
          this.l8Slot.subtitle = 'TARGET ESCAPED';
        } else {
          this.l8Slot.kicker = world.boss.bossId === null ? 'AREA SECURED' : 'TARGET DESTROYED';
        }
      }
    }
    this.lastClearGraceActive = inClearGrace;
  }

  /** Advance active banner timers by 1 cosmetic tick. */
  step(): void {
    for (const slot of [this.l5Slot, this.l8Slot]) {
      if (!slot.active) continue;
      slot.ageTicks++;
      if (slot.ageTicks >= slot.maxTicks) {
        slot.active = false;
      }
    }
  }

  /** True while a `boss_warning` banner is active (whether currently on L8 or demoted to L5). */
  isBossWarningActive(): boolean {
    return this.l8Slot.active && this.l8Slot.kind === 'boss_warning';
  }

  /**
   * Build the view for a specific layer (`L5_ExplosionsPickups` or `L8_InWorldHUD`), or `null` if inactive.
   * Whenever live enemy bullets are present (`hasLiveBullets ?? this.liveEnemyBulletsPresent`),
   * `boss_warning` is strictly demoted to `L5_ExplosionsPickups` (under `L6_EnemyBullets` & `L7_PlayerHitboxes`)
   * and promoted to `L8_InWorldHUD` ONLY when the playfield is genuinely bullet-clear.
   */
  getLayerBanner(
    layer: BannerLayer,
    reducedFlash: boolean,
    hasLiveBullets?: boolean,
  ): ActiveBannerView | null {
    const bulletsPresent = hasLiveBullets ?? this.liveEnemyBulletsPresent;
    const warningDemotedToL5 =
      this.l8Slot.active && this.l8Slot.kind === 'boss_warning' && bulletsPresent;

    let view: ActiveBannerView | null;
    if (layer === 'L8_InWorldHUD') {
      view = !this.l8Slot.active || warningDemotedToL5 ? null : this.buildView(this.l8Slot, reducedFlash, 'L8_InWorldHUD');
    } else if (warningDemotedToL5) {
      view = this.buildView(this.l8Slot, reducedFlash, 'L5_ExplosionsPickups');
    } else {
      view = this.l5Slot.active ? this.buildView(this.l5Slot, reducedFlash, 'L5_ExplosionsPickups') : null;
    }
    return view !== null ? v8FloatingBanner(view) : null;
  }

  /** Convenience helper returning the highest-priority active banner (L8 takes priority over L5). */
  getPrimaryBanner(reducedFlash: boolean, hasLiveBullets?: boolean): ActiveBannerView | null {
    return (
      this.getLayerBanner('L8_InWorldHUD', reducedFlash, hasLiveBullets) ??
      this.getLayerBanner('L5_ExplosionsPickups', reducedFlash, hasLiveBullets)
    );
  }

  private buildView(
    slot: Readonly<InternalBannerSlot>,
    reducedFlash: boolean,
    effectiveLayer: BannerLayer,
  ): ActiveBannerView | null {
    const age = slot.ageTicks;
    const max = Math.max(1, slot.maxTicks);
    const fadeIn = Math.min(1, (age + 1) / 10);
    const fadeOut = Math.min(1, Math.max(0, (max - age) / 14));
    const baseAlpha = Math.min(fadeIn, fadeOut);
    const pulse = reducedFlash ? 0 : 0.5 + 0.5 * Math.sin((age * 2 * Math.PI) / 16);

    switch (slot.kind) {
      case 'sector_start':
        return {
          kind: 'sector_start',
          layer: 'L5_ExplosionsPickups',
          yTop: 56,
          yBottom: 96,
          ageTicks: age,
          maxTicks: max,
          alpha: baseAlpha,
          kicker: slot.kicker,
          kickerColor: V04_PRESENTATION.sectorCyan,
          headline: slot.headline,
          headlineScale: 2,
          headlineColor: V04_PRESENTATION.sectorGold,
          subtitle: slot.subtitle,
          subtitleColor: V04_PRESENTATION.clearCream,
          hasChevrons: false,
          chevronPrimaryColor: V04_PRESENTATION.sectorCyan,
          chevronSecondaryColor: V04_PRESENTATION.bannerBg,
          chevronOffsetPx: 0,
          bgColor: V04_PRESENTATION.bannerBg,
          borderColor: V04_PRESENTATION.sectorCyan,
          blinkVisible: true,
          flashPulse: 0,
        };

      case 'miniboss':
        return {
          kind: 'miniboss',
          layer: 'L5_ExplosionsPickups',
          yTop: 34,
          yBottom: 74,
          ageTicks: age,
          maxTicks: max,
          alpha: baseAlpha,
          kicker: '',
          kickerColor: V04_PRESENTATION.cautionAmber,
          headline: slot.headline,
          headlineScale: 1,
          headlineColor: V04_PRESENTATION.cautionAmber,
          subtitle: slot.subtitle,
          subtitleColor: V04_PRESENTATION.warningText,
          hasChevrons: true,
          chevronPrimaryColor: V04_PRESENTATION.cautionAmber,
          chevronSecondaryColor: V04_PRESENTATION.cautionDark,
          chevronOffsetPx: reducedFlash ? 0 : (age * 2) % 16,
          bgColor: V04_PRESENTATION.cautionDark,
          borderColor: V04_PRESENTATION.cautionAmber,
          blinkVisible: true,
          flashPulse: pulse,
        };

      case 'boss_warning':
        return {
          kind: 'boss_warning',
          layer: effectiveLayer,
          yTop: 98,
          yBottom: 174,
          ageTicks: age,
          maxTicks: max,
          alpha: baseAlpha,
          kicker: slot.kicker,
          kickerColor: V04_PRESENTATION.warningAmber,
          headline: slot.headline,
          headlineScale: 2,
          headlineColor: V04_PRESENTATION.warningVermilion,
          subtitle: slot.subtitle,
          subtitleColor: V04_PRESENTATION.warningText,
          hasChevrons: true,
          chevronPrimaryColor: V04_PRESENTATION.warningVermilion,
          chevronSecondaryColor: V04_PRESENTATION.warningAmber,
          chevronOffsetPx: reducedFlash ? 0 : (age * 2) % 16,
          bgColor: V04_PRESENTATION.bannerBg,
          borderColor: V04_PRESENTATION.warningVermilion,
          // Strictly zero blink/strobe when reducedFlash === true!
          blinkVisible: reducedFlash ? true : ((age >> 3) & 1) === 0 || age < 16,
          flashPulse: pulse,
        };

      case 'boss_phase':
        return {
          kind: 'boss_phase',
          layer: 'L5_ExplosionsPickups',
          yTop: 32,
          yBottom: 54,
          ageTicks: age,
          maxTicks: max,
          alpha: baseAlpha,
          kicker: slot.kicker,
          kickerColor: V04_PRESENTATION.warningAmber,
          headline: slot.headline,
          headlineScale: 1,
          headlineColor: V04_PRESENTATION.phaseAmber,
          subtitle: '',
          subtitleColor: V04_PRESENTATION.warningText,
          hasChevrons: false,
          chevronPrimaryColor: V04_PRESENTATION.phaseAmber,
          chevronSecondaryColor: V04_PRESENTATION.bannerBg,
          chevronOffsetPx: 0,
          bgColor: V04_PRESENTATION.bannerBg,
          borderColor: V04_PRESENTATION.phaseAmber,
          blinkVisible: true,
          flashPulse: pulse * 0.5,
        };

      case 'sector_clear': {
        // Phase A (age 12..62): TARGET DESTROYED (or TIME UP // TARGET ESCAPED on boss timeout!)
        // Phase B (age 76..176): 2× SECTOR 0X CLEAR + FULL DISMANTLE! / NO-HIT BONUS (or TARGET ESCAPED on timeout)
        if (age < 12 || (age > 62 && age < 76) || age > 176) return null;
        if (age <= 62) {
          const localAlpha = Math.min(1, (age - 11) / 6, (63 - age) / 8);
          const accent = slot.timedOut ? V04_PRESENTATION.clearCream : V04_PRESENTATION.clearGold;
          const border = slot.timedOut ? V04_PRESENTATION.bannerBorder : V04_PRESENTATION.clearGold;
          return {
            kind: 'sector_clear',
            layer: 'L8_InWorldHUD',
            yTop: 108,
            yBottom: 142,
            ageTicks: age,
            maxTicks: max,
            alpha: Math.max(0, localAlpha),
            kicker: '',
            kickerColor: accent,
            headline: slot.timedOut
              ? 'TIME UP // TARGET ESCAPED'
              : slot.bossId === null
                ? 'AREA SECURED'
                : 'TARGET DESTROYED',
            headlineScale: 1,
            headlineColor: accent,
            subtitle: '',
            subtitleColor: V04_PRESENTATION.clearCream,
            hasChevrons: false,
            chevronPrimaryColor: accent,
            chevronSecondaryColor: V04_PRESENTATION.bannerBg,
            chevronOffsetPx: 0,
            bgColor: V04_PRESENTATION.bannerBg,
            borderColor: border,
            blinkVisible: true,
            flashPulse: 0,
          };
        }
        const localAlpha = Math.min(1, (age - 75) / 8, (177 - age) / 10);
        const accent = slot.timedOut ? V04_PRESENTATION.clearCream : V04_PRESENTATION.clearGold;
        const border = slot.timedOut ? V04_PRESENTATION.bannerBorder : V04_PRESENTATION.clearGold;
        return {
          kind: 'sector_clear',
          layer: 'L8_InWorldHUD',
          yTop: 96,
          yBottom: 162,
          ageTicks: age,
          maxTicks: max,
          alpha: Math.max(0, localAlpha),
          kicker: slot.timedOut ? 'SORTIE COMPLETE' : 'MISSION ACCOMPLISHED',
          kickerColor: accent,
          headline: slot.headline,
          headlineScale: 2,
          headlineColor: V04_PRESENTATION.clearCream,
          subtitle: slot.timedOut ? 'TARGET ESCAPED' : slot.subtitle,
          subtitleColor: accent,
          hasChevrons: false,
          chevronPrimaryColor: accent,
          chevronSecondaryColor: V04_PRESENTATION.bannerBg,
          chevronOffsetPx: 0,
          bgColor: V04_PRESENTATION.bannerBg,
          borderColor: border,
          blinkVisible: true,
          flashPulse: 0,
        };
      }
    }
  }
}
