/**
 * Fire Sharker v1.0 — Data-Driven Boss Visual Specification Registry (`bossVisuals.ts`).
 *
 * Pure data + registry (ZERO PixiJS, ZERO DOM — safe for headless Vitest).
 * Eliminates 100% of `boss_s1_colossus` hardcoding across `renderer.ts`, `livingWorld.ts`,
 * and `atmosphereLightFilter.ts`, and supports:
 *  - Single-core ground/sea bosses (S1–S3, S5) on `L2a_GroundAndBoss`
 *  - Dual-core ground bosses (S4 Twin-Hull Leviathan) with per-core shutters & dynamic lights
 *  - Airborne bosses (S6 Otakebi) on `L3_AirBoss` (first child of `L3_AirUnits`) casting
 *    non-overlapping `shadowParts` onto `L2b_AirShadows`
 *  - Tight-cropped split L/R strips (`mirrorX: true`) for treads, wakes, and battle scars
 *    so each Sector Pack fits comfortably inside `1024×512`.
 */
import type { AltitudeLayer } from '@content/types';
import type { BiomeSectorId } from './biomes';
import { FX, V03_LIVING, V04_PRESENTATION } from './palette';
import type { SpriteId } from './sprites/proceduralBakery';

export interface BossAnimatedLayerSpec {
  /** Animation frame sprite IDs cycled by `(tick >> frameShift) % frames.length`. */
  readonly frames: readonly SpriteId[];
  /** Logical X/Y offset from boss center `(bx, by)`. */
  readonly offsetX: number;
  readonly offsetY: number;
  /** Mirror horizontally (`scale.x = -scale`) for tight-cropped L/R strips. */
  readonly mirrorX?: boolean;
  /** Bit-shift cadence on `world.tick` (default `2` → 4 ticks/frame). */
  readonly tickShift?: number;
  /** Render under hull (treads/wakes) or over hull (rotors/vents). */
  readonly placement?: 'under_hull' | 'over_hull';
  /** Optional boss part ID: gates rendering on that part being alive & tracks its live position. */
  readonly partId?: string;
}

export interface BossScarLayerSpec {
  /** Sprite IDs for scar tiers 1, 2, 3 (indexed by `scarTier - 1`). */
  readonly tierSprites: readonly [SpriteId, SpriteId, SpriteId];
  /** Logical X/Y offset from boss center `(bx, by)`. */
  readonly offsetX: number;
  readonly offsetY: number;
  /** Mirror horizontally (`scale.x = -scale`) for tight-cropped half-hull scar strips. */
  readonly mirrorX?: boolean;
}

export interface BossShutterVisualSpec {
  readonly leftSpriteId: SpriteId;
  readonly rightSpriteId: SpriteId;
  /** Half-width of the bay pocket in logical px (S1 = 14 → ±28 render px). */
  readonly pocketHalfWPx: number;
  /** Maximum visible shutter height in native 2× px (S1 = 48). */
  readonly maxVisibleH2x: number;
  /** Fraction of shutter width retracted at `openT = 1` (S1 = 0.78). */
  readonly retractFactor: number;
}

export interface BossCoreVisualSpec {
  /** Matching `BossPartDef.id` in `src/content/bosses.ts`. */
  readonly corePartId: string;
  /** Armor group guarding this core (`0` default; S4 has groups `0` & `1`). */
  readonly armorGroup: number;
  /** Optional 0-based `BossPartDef.activeFromPhase` (dormant until `boss.phaseIndex >= activeFromPhase`). */
  readonly activeFromPhase?: number;
  /** Logical X/Y offset from boss center `(bx, by)`. */
  readonly offsetX: number;
  readonly offsetY: number;
  /** Sprite drawn while core is sealed (`openT <= 0.01`). */
  readonly lockedSpriteId: SpriteId;
  /** Sprite drawn while shutters are sliding open (`0.01 < openT < 0.99`). */
  readonly baySpriteId: SpriteId;
  /** Sprite drawn once core is fully exposed (`openT >= 0.99`). */
  readonly exposedSpriteId: SpriteId;
  /** Optional twin sliding blast shutters retracting over `baySpriteId`. */
  readonly shutter?: BossShutterVisualSpec;
  /** Normalized `[r, g, b]` reactor light color for `AtmosphereLightFilter`. */
  readonly coreLightRgb: readonly [number, number, number];
  /** Dynamic light radius in native 2× render pixels. */
  readonly coreLightRadius2x: number;
  /** Peak dynamic light intensity before `openT * pulse * flashScale`. */
  readonly coreLightIntensity: number;
  /** Whether this core emits a telegraph ring before core attacks. */
  readonly emitsTelegraph: boolean;
}

export interface BossPartVisualSpec {
  /** Matching `BossPartDef.id` in `src/content/bosses.ts`. */
  readonly partId: string;
  /** Armor group this hardpoint belongs to. */
  readonly armorGroup: number;
  /** Optional 0-based `BossPartDef.activeFromPhase` (dormant until `boss.phaseIndex >= activeFromPhase`). */
  readonly activeFromPhase?: number;
  /** Logical X/Y offset from boss center `(bx, by)`. */
  readonly offsetX: number;
  readonly offsetY: number;
  /** Intact live sprite ID. */
  readonly liveSpriteId: SpriteId;
  /** Destroyed socket wreck sprite ID. */
  readonly wreckedSpriteId: SpriteId;
  /** Rotate sprite toward nearest pilot when alive (default `true`). */
  readonly aimsAtPlayer?: boolean;
  /** Optional continuous rotation speed (rad/tick) when alive (e.g. C10 Quad-Rotor). */
  readonly spinRadPerTick?: number;
  /** Skip drawing `wreckedSpriteId` after destruction (e.g. airborne wing bombers / independent escorts). */
  readonly hideWhenWrecked?: boolean;
}

export interface BossShadowPartSpec {
  /** Sprite ID whose premultiplied white silhouette casts this shadow piece. */
  readonly spriteId: SpriteId;
  /** Logical X/Y offset from boss center `(bx, by)`. */
  readonly offsetX: number;
  readonly offsetY: number;
  readonly mirrorX?: boolean;
  /** Override shadow displacement in logical px (defaults to contact shadow for ground, air shadow for air). */
  readonly shadowDx?: number;
  readonly shadowDy?: number;
  /** Multiplier applied on top of layer shadow alpha (default `0.9`). */
  readonly alphaScale?: number;
  /** Optional boss part ID: gates shadow on that part being alive & tracks its live position. */
  readonly partId?: string;
}

export interface BossTrackRutSpec {
  /** Logical X offset from boss center `(bx, by)` (or owning body/part center when `bodyIndex`/`partId` is set). */
  readonly offsetX: number;
  /** Logical Y offset below boss center where the rut starts trailing. */
  readonly startOffsetY: number;
  /** Track rut width in logical px. */
  readonly widthPx: number;
  /** Maximum rut trail length in logical px. */
  readonly maxLengthPx: number;
  /** Optional detached rig body index (`0..3`) whose live pose anchors this rut. */
  readonly bodyIndex?: number;
  /** Optional boss part ID: gates the rut on that part being alive & surfaced (`bossPresence === 0`). */
  readonly partId?: string;
  /** Optional logical X bounds `[minX, maxX]` clamping the rut inside canyon/floor limits. */
  readonly clampX?: readonly [number, number];
}

/** v0.4 S1 Phase 3 charge-lunge rear exhaust flare styling. */
export interface BossLungeExhaustSpec {
  readonly minPhaseIndex: number;
  /** Pre-surge warning exhaust duration in sim ticks (48t on S1 Colossus). */
  readonly warningTicks: number;
  readonly nozzleOffsets: readonly (readonly [number, number])[];
  readonly glowColor: number;
  readonly coreColor: number;
}

/** v0.4 S3 Phase 2+ alternating Left/Right turret blast-shutter visual cue metadata. */
export interface BossTurretShutterCueSpec {
  readonly minPhaseIndex: number;
  /** Desaturated armor-plate tint applied while a turret's blast shutter is closed. */
  readonly closedTint: number;
  /** Pressurized steam-vent color emitted on shutter close/open transitions. */
  readonly ventColor: number;
  readonly steamJetLengthPx: number;
}

/** v0.4 S4 Twin-Hull survivor enrage lighting & aura overrides (`enrageVariant: 1 | 2`). */
export interface BossEnragePaletteSpec {
  readonly leftSurvivorRgb: readonly [number, number, number];
  readonly rightSurvivorRgb: readonly [number, number, number];
  readonly auraColor: number;
}

/** v0.4 S5 Cryo-Carrier arena debuff pylon & frost crosswind cue metadata. */
export interface BossCryoAuraSpec {
  readonly emitterPartIds: readonly string[];
  readonly mistColor: number;
  readonly windStreakColor: number;
}

/** v0.4 S6 Otakebi Phase 2 Wing-Break Jet-Mode & Phase 3 Core Overdrive metadata. */
export interface BossJetOverdriveSpec {
  readonly jetPhaseIndex: number;
  readonly overdrivePhaseIndex: number;
  readonly thrusterTickShift: number;
  readonly overdriveLightRgb: readonly [number, number, number];
  readonly overdriveLightIntensity: number;
  readonly afterburnerOffsets: readonly (readonly [number, number])[];
}

/** v0.8 render-only overlay layer: ground shadow (L1), under the hull, over the hull/scars, or on top of parts & cores. */
export type BossOverlayLayer = 'shadow' | 'under' | 'over' | 'top';

/** One overlay sprite, positioned in logical px relative to the boss origin. */
export interface BossOverlaySprite {
  id: SpriteId;
  x: number;
  y: number;
  layer: BossOverlayLayer;
  alpha: number;
  additive: boolean;
  tint: number;
  /** Optional clockwise rotation in radians (D-081 articulated rigs). */
  rotation?: number;
  /** Optional crisp pixel horizontal scale multiplier (default `1`, negative mirrors). */
  scaleX?: number;
  /** Optional crisp pixel vertical scale multiplier (default `1`, negative mirrors). */
  scaleY?: number;
  /**
   * Optional pre-lit 16-direction sprite base (`${dir16Base}_d${dd}` resolved via `v8DirIndex(16, rotation ?? 0)`).
   * When present in the atlas, draws the pre-lit directional frame at `rotation = 0` to preserve NW key light;
   * otherwise falls back to `id` with `rotation`.
   */
  dir16Base?: string;
  /**
   * Optional pre-lit 8-direction sprite base (`${dir8Base}_d${dd}` resolved via `v8DirIndex(8, rotation ?? 0)`).
   * When present in the atlas, draws the pre-lit directional frame at `rotation = 0` to preserve NW key light;
   * otherwise falls back to `id` with `rotation`.
   */
  dir8Base?: string;
  /**
   * Optional live boss part ID: when that part has an active hit-flash, composites the warm-ivory
   * silhouette flash over this overlay sprite using its resolved sprite ID and transform.
   */
  flashPartId?: string;
}

/** Read-only boss state handed to `BossVisualSpec.overlay` (render-side values only; never written back to the sim). */
export interface BossOverlayState {
  /** Select a live part frame for this composition only, preserving part placement and hit flashes. */
  setPartFrame?: (partId: string, frame: SpriteId) => void;
  /** Resolved hull presence: 0 live, 1 hidden, 2 warning, 3 submerged. */
  hullPresence?: number;
  /** Sim tick plus the interpolation alpha. */
  time: number;
  tick: number;
  phaseIndex: number;
  scarTier: number;
  /** Sim entry-glide ticks still to run (0 once the boss has settled). */
  entryTicksLeft: number;
  /** Defeat-sequence age in ticks (-1 while the boss is alive). */
  wreckAge: number;
  /** Boss x in logical px. */
  x: number;
  /** Whether a boss part is alive (always false during the defeat sequence). */
  partAlive: (partId: string) => boolean;
  // b7: optional live geometry for multi-airframe overlays (the Stage 7 bomber trio); absent on older call sites.
  /** b7: a live part's offset from the boss origin (logical px, sim position) and HP fraction; null when gone. */
  partInfo?: ((partId: string) => BossOverlayPartInfo | null) | undefined;
  /** b7: boss lateral velocity in logical px per tick (live pass only). */
  bossVx?: (() => number) | undefined;
  /** b8: whether a live boss part's sim shutter is open (false when shut or dead). Optional for older callers. */
  partShutterOpen?: (partId: string) => boolean;
  /** Whether a live grappler/claw boss part currently holds an ordnance bullet (e.g. S8 Storm Kraken). */
  partHoldingMine?: (partId: string) => boolean;
  // b9 (v0.8 C9 hovercraft trio): boss y and live part poses, for per-craft effects on independently gliding parts.
  /** Boss y in logical px (b9). */
  y?: number;
  /** Fill `out` with a live part's offset from the boss origin (logical px) and its HP; false when not alive (b9). */
  partPose?: (partId: string, out: BossPartPose) => boolean;
  /** Last observed live offset (logical px from boss origin) for parts that slide before death (e.g. S9 pods). */
  lastPartOffset?: (partId: string) => readonly [number, number] | null;
  // v0.8 b10: offset (logical px) from the boss origin to the nearest drawn pilot while the boss is live (undefined
  // when there is none; not refreshed during the defeat sequence, so overlays ignore it once `wreckAge >= 0`). The C10
  // searchlights find the player with it.
  targetDx?: number | undefined;
  targetDy?: number | undefined;
  // v8 Boss Rig v2 (D-080 / D-081): optional articulated rig pose, presence, multi-form & independent body readers.
  /** Live part joint/facing angle (`0..1023`, 0 when absent). */
  partAngle1024?: (partId: string) => number;
  /** Live part presence (`0=live`, `1=hidden`, `2=warning`, `3=submerged`; 0 when absent). */
  partPresence?: (partId: string) => number;
  /** Current 0-based multi-form index (`0` for single-form bosses). */
  formIndex?: number;
  /** Total form count (`1` for single-form bosses, `> 1` for transforming bosses like S10). */
  formCount?: number;
  /** Ticks elapsed in the current phase/form (`world.boss.phaseTicks`). */
  phaseTicks?: number;
  /** Active `duel_ai` state ordinal (`BOSS_DUEL_STATE`, `0` when inactive). */
  duelState?: number;
  /** Offset (logical px from boss origin) and Angle1024 heading `[dx, dy, ang1024]` of an independent boss body, or null. */
  bodyPose?: (bodyIndex: number) => readonly [number, number, number] | null;
  /**
   * Fill `out` with `[dx, dy]` logical px offset from the boss origin for the `chain_follow` trail ring sample
   * `sampleOffset` steps behind `trailHead` (`0` = newest sample). Returns `false` when unavailable or out of range.
   */
  trailPose?: (sampleOffset: number, out: [number, number]) => boolean;
}

/** b7: live geometry of one boss part handed to `BossOverlayState.partInfo`. */
export interface BossOverlayPartInfo {
  dx: number;
  dy: number;
  hpFrac: number;
}

/** b9: live pose of a boss part, relative to the boss origin (render-side copy; never written back). */
export interface BossPartPose {
  dx: number;
  dy: number;
  hpSub: number;
}

export interface BossVisualSpec {
  readonly bossId: string;
  readonly sectorId: BiomeSectorId;
  /** `'ground'` renders on `L2a_GroundAndBoss`; `'air'` renders on `L3_AirBoss` (first child of `L3_AirUnits`). */
  readonly layer: AltitudeLayer;
  /** Generic part, core and hull ripples default to on. Airborne underpasses can opt out. */
  readonly subsurfaceCue?: boolean;
  /** Positive opacity keeps the submerged hull and its attached layers visible (default hidden). */
  readonly submergedHullAlpha?: number;
  readonly submergedHullTint?: number;
  readonly submergedHullScale?: number;
  readonly hullSpriteId: SpriteId;
  readonly hullOffsetX: number;
  readonly hullOffsetY: number;
  /** Split blackened hulk sprite revealed during ticks `82..154` of the defeat sequence (fading across `125..155`). */
  readonly splitHulkSpriteId: SpriteId;
  /** Animated layers under/over the hull (split L/R treads, wakes, rotors). */
  readonly animatedLayers: readonly BossAnimatedLayerSpec[];
  /** Battle damage scar layers drawn per `scarTier` (`1..3`), supporting split mirrored strips. */
  readonly scarLayers: readonly BossScarLayerSpec[];
  /** One or more reactor cores (S1–S3/S5–S6 = 1 core; S4 = 2 cores). */
  readonly cores: readonly BossCoreVisualSpec[];
  /** Variable-length hardpoint/turret specs. */
  readonly parts: readonly BossPartVisualSpec[];
  /** Non-overlapping shadow silhouette pieces cast onto `L1` (ground) or `L2b_AirShadows` (air). */
  readonly shadowParts: readonly BossShadowPartSpec[];
  /** Ground track ruts trailing below moving ground bosses (empty for sea/air bosses). */
  readonly trackRuts: readonly BossTrackRutSpec[];
  /** Logical offsets used for seizure/implosion electric arcs in `LivingWorldSystem`. */
  readonly arcSocketOffsets: readonly (readonly [number, number])[];
  /** 14-point port→starboard multi-stage chain-detonation coordinates (ticks `12..64`). */
  readonly chainBlastPoints: readonly (readonly [number, number])[];
  /** Optional v0.4 S1 charge-lunge rear exhaust cue metadata. */
  readonly lungeExhaust?: BossLungeExhaustSpec;
  /** Optional v0.4 S3 alternating turret blast-shutter cue metadata. */
  readonly turretShutterCue?: BossTurretShutterCueSpec;
  /** Optional v0.4 S4 twin-hull survivor enrage lighting metadata. */
  readonly enragePalette?: BossEnragePaletteSpec;
  /** Optional v0.4 S5 cryo-pylon emitter & crosswind cue metadata. */
  readonly cryoAura?: BossCryoAuraSpec;
  /** Optional v0.4 S6 wing-break jet-mode & core overdrive styling metadata. */
  readonly jetOverdrive?: BossJetOverdriveSpec;
  /**
   * Optional v0.8 render-only overlay: appends animated sprites (moving machinery, smoke, fire, lamps, entrance cues)
   * to `out` for the current frame. Only consulted by the renderer when the hook is present (v0.8 art only).
   */
  readonly overlay?: ((s: Readonly<BossOverlayState>, out: BossOverlaySprite[]) => void) | undefined;
  /**
   * v0.8 b3: draw the split hulk whole (no left/right halves sliding apart) and keep calling `overlay` through the
   * split-hulk pass, for wrecks that are not symmetric about the keel (a broken, sinking ship).
   */
  readonly hulkWhole?: boolean | undefined;
  /**
   * When `hulkWhole` is true and `overlay` already emits its own wreck shadow, skip the renderer's default
   * split-hulk shadow stamp so shadows are never double-drawn (e.g. C6 Super-Bomber, C9 Hovercraft Trio).
   */
  readonly hulkOverlayOwnsShadow?: boolean | undefined;
  /**
   * b8: shut (shuttered) live parts are not drawn by the renderer (no grey tint plate); the spec's `overlay` draws
   * them instead (the Stage 8 carrier lowers its elevators into the hangar).
   */
  readonly overlayDrawsShutteredParts?: boolean | undefined;
  /**
   * Core V2: live non-core parts are rendered exclusively by `overlay` (e.g. articulated 16-dir segments, claws,
   * sliding carriages) while the renderer still draws armor-guard corner reticles cleanly without duplicating sprites.
   */
  readonly overlayDrawsLiveParts?: boolean | undefined;
}

// ─────────────────────────────────────────────────────────────────────────────
// Sector 1 — Siege-Tank Colossus (`boss_s1_colossus`)
// ─────────────────────────────────────────────────────────────────────────────

import { withCoreS1V8 } from './bossVisualsCore/s1Colossus';
import { withCoreS2V8 } from './bossVisualsCore/coreS2Fortress';
import { installCoreS3V8Art } from './bossVisualsCore/s3FoundryEngine';
import { withV8CoreS4 } from './bossVisualsCore/s4Leviathan';
import { withV8CoreS5 } from './bossVisualsCore/s5CryoCarrier';
import { k6InstallV8 as k6InstallS6V8 } from './bossVisualsCore/s6Otakebi';

/** Sector 1 Siege-Tank Colossus visual specification (v0.8 land-battleship rig). */
export const BOSS_S1_VISUAL_SPEC: BossVisualSpec = withCoreS1V8({
  bossId: 'boss_s1_colossus',
  sectorId: 'sec_1_emerald_foothills',
  layer: 'ground',
  hullSpriteId: 'boss_s1_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_s1_hulk_split',
  animatedLayers: [],
  scarLayers: [],
  cores: [
    {
      corePartId: 'boss_s1_colossus_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 0,
      lockedSpriteId: 'boss_s1_core_locked',
      baySpriteId: 'boss_s1_core_bay',
      exposedSpriteId: 'boss_s1_core_exposed',
      shutter: {
        leftSpriteId: 'boss_s1_shutter_left',
        rightSpriteId: 'boss_s1_shutter_right',
        pocketHalfWPx: 14,
        maxVisibleH2x: 48,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.62, 0.14],
      coreLightRadius2x: 110,
      coreLightIntensity: 0.42,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_s1_colossus_turret_fl',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: -24,
      offsetY: 14,
      liveSpriteId: 'boss_s1_turret_fl',
      wreckedSpriteId: 'boss_s1_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s1_colossus_turret_fr',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: 23,
      offsetY: 14,
      liveSpriteId: 'boss_s1_turret_fr',
      wreckedSpriteId: 'boss_s1_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s1_colossus_turret_rl',
      armorGroup: 0,
      activeFromPhase: 1,
      offsetX: -24,
      offsetY: -16,
      liveSpriteId: 'boss_s1_turret_rl',
      wreckedSpriteId: 'boss_s1_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s1_colossus_turret_rr',
      armorGroup: 0,
      activeFromPhase: 1,
      offsetX: 23,
      offsetY: -16,
      liveSpriteId: 'boss_s1_turret_rr',
      wreckedSpriteId: 'boss_s1_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [],
  trackRuts: [],
  arcSocketOffsets: [],
  chainBlastPoints: [],
  lungeExhaust: {
    minPhaseIndex: 1,
    warningTicks: 66,
    nozzleOffsets: [],
    glowColor: FX.fireOrange,
    coreColor: FX.fireYellow,
  },
});

export const BOSS_S1_CHAIN_BLAST_POINTS: readonly (readonly [number, number])[] = BOSS_S1_VISUAL_SPEC.chainBlastPoints;

// ─────────────────────────────────────────────────────────────────────────────
// Sector 2 — Azure Armada Dreadnought Battleship (`boss_s2_dreadnought`)
// ─────────────────────────────────────────────────────────────────────────────

export const BOSS_S2_VISUAL_SPEC: BossVisualSpec = withCoreS2V8({
  bossId: 'boss_s2_dreadnought',
  sectorId: 'sec_2_azure_armada',
  layer: 'ground',
  hullSpriteId: 'boss_s2_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_s2_hulk_split',
  animatedLayers: [],
  scarLayers: [],
  cores: [
    {
      corePartId: 'boss_s2_dreadnought_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 0,
      lockedSpriteId: 'boss_s2_core_locked',
      baySpriteId: 'boss_s2_core_bay',
      exposedSpriteId: 'boss_s2_core_exposed',
      shutter: {
        leftSpriteId: 'boss_s2_shutter_left',
        rightSpriteId: 'boss_s2_shutter_right',
        pocketHalfWPx: 14,
        maxVisibleH2x: 48,
        retractFactor: 0.78,
      },
      coreLightRgb: [0.35, 0.88, 1.0],
      coreLightRadius2x: 116,
      coreLightIntensity: 0.42,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_s2_dreadnought_turret_fl',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: -36,
      offsetY: 18,
      liveSpriteId: 'boss_s2_turret_fl',
      wreckedSpriteId: 'boss_s2_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s2_dreadnought_turret_fr',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: 36,
      offsetY: 18,
      liveSpriteId: 'boss_s2_turret_fr',
      wreckedSpriteId: 'boss_s2_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s2_dreadnought_turret_rl',
      armorGroup: 0,
      activeFromPhase: 1,
      offsetX: -38,
      offsetY: -16,
      liveSpriteId: 'boss_s2_turret_rl',
      wreckedSpriteId: 'boss_s2_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s2_dreadnought_turret_rr',
      armorGroup: 0,
      activeFromPhase: 1,
      offsetX: 38,
      offsetY: -16,
      liveSpriteId: 'boss_s2_turret_rr',
      wreckedSpriteId: 'boss_s2_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s2_dreadnought_aa_l',
      armorGroup: 0,
      activeFromPhase: 2,
      offsetX: -18,
      offsetY: -22,
      liveSpriteId: 'boss_s2_aa_l',
      wreckedSpriteId: 'boss_s2_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s2_dreadnought_aa_r',
      armorGroup: 0,
      activeFromPhase: 2,
      offsetX: 18,
      offsetY: -22,
      liveSpriteId: 'boss_s2_aa_r',
      wreckedSpriteId: 'boss_s2_turret_wreck_1',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [],
  trackRuts: [],
  arcSocketOffsets: [
    [-36, 18],
    [36, 18],
    [-38, -16],
    [38, -16],
    [-18, -22],
    [18, -22],
  ],
  chainBlastPoints: [],
});

// ─────────────────────────────────────────────────────────────────────────────
// Sector 3 — Armored Rail-Fortress (`boss_s3_rail_fortress`)
// ─────────────────────────────────────────────────────────────────────────────

export const BOSS_S3_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_s3_rail_fortress',
  sectorId: 'sec_3_foundry_rail',
  layer: 'ground',
  hullSpriteId: 'boss_s3_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_s3_hulk_split',
  animatedLayers: [],
  scarLayers: [],
  cores: [
    {
      corePartId: 'boss_s3_rail_fortress_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 0,
      lockedSpriteId: 'boss_s3_core_locked',
      baySpriteId: 'boss_s3_core_bay',
      exposedSpriteId: 'boss_s3_core_exposed',
      shutter: {
        leftSpriteId: 'boss_s3_shutter_left',
        rightSpriteId: 'boss_s3_shutter_right',
        pocketHalfWPx: 14,
        maxVisibleH2x: 48,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.56, 0.14],
      coreLightRadius2x: 118,
      coreLightIntensity: 0.44,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_s3_rail_fortress_turret_fl',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: -28,
      offsetY: 20,
      liveSpriteId: 'boss_s3_turret_fl',
      wreckedSpriteId: 'boss_s3_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s3_rail_fortress_turret_fr',
      armorGroup: 0,
      activeFromPhase: 1,
      offsetX: 28,
      offsetY: 20,
      liveSpriteId: 'boss_s3_turret_fr',
      wreckedSpriteId: 'boss_s3_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s3_rail_fortress_turret_rl',
      armorGroup: 0,
      activeFromPhase: 1,
      offsetX: -28,
      offsetY: -20,
      liveSpriteId: 'boss_s3_turret_rl',
      wreckedSpriteId: 'boss_s3_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s3_rail_fortress_turret_rr',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: 28,
      offsetY: -20,
      liveSpriteId: 'boss_s3_turret_rr',
      wreckedSpriteId: 'boss_s3_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [],
  trackRuts: [],
  arcSocketOffsets: [
    [-28, 20],
    [28, 20],
    [-28, -20],
    [28, -20],
  ],
  chainBlastPoints: [],
  turretShutterCue: {
    minPhaseIndex: 0,
    closedTint: 0x6f757c,
    ventColor: V03_LIVING.steamMid,
    steamJetLengthPx: 18,
  },
};
installCoreS3V8Art(BOSS_S3_VISUAL_SPEC);

// ─────────────────────────────────────────────────────────────────────────────
// Sector 4 — Twin-Hull Desert Leviathan (`boss_s4_twin_leviathan`)
// ─────────────────────────────────────────────────────────────────────────────

export const BOSS_S4_VISUAL_SPEC: BossVisualSpec = withV8CoreS4({
  bossId: 'boss_s4_twin_leviathan',
  sectorId: 'sec_4_scorched_dune',
  layer: 'ground',
  hullSpriteId: 'boss_s4_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_s4_hulk_split',
  animatedLayers: [],
  scarLayers: [],
  cores: [
    {
      corePartId: 'boss_s4_twin_leviathan_core_l',
      armorGroup: 0,
      offsetX: -34,
      offsetY: 0,
      lockedSpriteId: 'boss_s4_core_locked',
      baySpriteId: 'boss_s4_core_bay',
      exposedSpriteId: 'boss_s4_core_exposed',
      shutter: {
        leftSpriteId: 'boss_s4_shutter_left',
        rightSpriteId: 'boss_s4_shutter_right',
        pocketHalfWPx: 11,
        maxVisibleH2x: 40,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.72, 0.22],
      coreLightRadius2x: 96,
      coreLightIntensity: 0.4,
      emitsTelegraph: true,
    },
    {
      corePartId: 'boss_s4_twin_leviathan_core_r',
      armorGroup: 1,
      offsetX: 34,
      offsetY: 0,
      lockedSpriteId: 'boss_s4_core_locked',
      baySpriteId: 'boss_s4_core_bay',
      exposedSpriteId: 'boss_s4_core_exposed',
      shutter: {
        leftSpriteId: 'boss_s4_shutter_left',
        rightSpriteId: 'boss_s4_shutter_right',
        pocketHalfWPx: 11,
        maxVisibleH2x: 40,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.72, 0.22],
      coreLightRadius2x: 96,
      coreLightIntensity: 0.4,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_s4_twin_leviathan_turret_fl',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: -46,
      offsetY: 18,
      liveSpriteId: 'boss_s4_turret_fl',
      wreckedSpriteId: 'boss_s4_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s4_twin_leviathan_turret_rl',
      armorGroup: 0,
      activeFromPhase: 1,
      offsetX: -46,
      offsetY: -18,
      liveSpriteId: 'boss_s4_turret_rl',
      wreckedSpriteId: 'boss_s4_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s4_twin_leviathan_turret_fr',
      armorGroup: 1,
      activeFromPhase: 0,
      offsetX: 46,
      offsetY: 18,
      liveSpriteId: 'boss_s4_turret_fr',
      wreckedSpriteId: 'boss_s4_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s4_twin_leviathan_turret_rr',
      armorGroup: 1,
      activeFromPhase: 1,
      offsetX: 46,
      offsetY: -18,
      liveSpriteId: 'boss_s4_turret_rr',
      wreckedSpriteId: 'boss_s4_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [],
  trackRuts: [],
  arcSocketOffsets: [
    [-46, 18],
    [-46, -18],
    [46, 18],
    [46, -18],
    [-34, 0],
    [34, 0],
  ],
  chainBlastPoints: [],
  enragePalette: {
    leftSurvivorRgb: [1.0, 0.52, 0.16],
    rightSurvivorRgb: [1.0, 0.78, 0.24],
    auraColor: V04_PRESENTATION.phaseAmber,
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Sector 5 — Cryo-Carrier Vanguard (`boss_s5_cryo_carrier`, ground)
// ─────────────────────────────────────────────────────────────────────────────

export const BOSS_S5_VISUAL_SPEC: BossVisualSpec = withV8CoreS5({
  bossId: 'boss_s5_cryo_carrier',
  sectorId: 'sec_5_frostbound_perimeter',
  layer: 'ground',
  hullSpriteId: 'boss_s5_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_s5_hulk_split',
  animatedLayers: [],
  scarLayers: [],
  cores: [
    {
      corePartId: 'boss_s5_cryo_carrier_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 0,
      lockedSpriteId: 'boss_s5_core_locked',
      baySpriteId: 'boss_s5_core_bay',
      exposedSpriteId: 'boss_s5_core_exposed',
      shutter: {
        leftSpriteId: 'boss_s5_shutter_left',
        rightSpriteId: 'boss_s5_shutter_right',
        pocketHalfWPx: 13,
        maxVisibleH2x: 44,
        retractFactor: 0.78,
      },
      coreLightRgb: [0.28, 0.88, 1.0],
      coreLightRadius2x: 118,
      coreLightIntensity: 0.44,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_s5_cryo_carrier_turret_fl',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: -34,
      offsetY: 18,
      liveSpriteId: 'boss_s5_turret_fl',
      wreckedSpriteId: 'boss_s5_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s5_cryo_carrier_turret_fr',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: 34,
      offsetY: 18,
      liveSpriteId: 'boss_s5_turret_fr',
      wreckedSpriteId: 'boss_s5_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s5_cryo_carrier_turret_rl',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: -34,
      offsetY: -18,
      liveSpriteId: 'boss_s5_turret_rl',
      wreckedSpriteId: 'boss_s5_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s5_cryo_carrier_turret_rr',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: 34,
      offsetY: -18,
      liveSpriteId: 'boss_s5_turret_rr',
      wreckedSpriteId: 'boss_s5_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s5_cryo_carrier_pylon_l',
      armorGroup: 1,
      activeFromPhase: 0,
      offsetX: -18,
      offsetY: -22,
      liveSpriteId: 'boss_s5_pylon_l',
      wreckedSpriteId: 'boss_s5_turret_wreck',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_s5_cryo_carrier_pylon_r',
      armorGroup: 1,
      activeFromPhase: 1,
      offsetX: 18,
      offsetY: -22,
      liveSpriteId: 'boss_s5_pylon_r',
      wreckedSpriteId: 'boss_s5_turret_wreck_1',
      aimsAtPlayer: false,
    },
  ],
  shadowParts: [],
  trackRuts: [],
  arcSocketOffsets: [
    [-34, 18],
    [34, 18],
    [-34, -18],
    [34, -18],
    [-18, -22],
    [18, -22],
  ],
  chainBlastPoints: [],
  cryoAura: {
    emitterPartIds: ['boss_s5_cryo_carrier_pylon_l', 'boss_s5_cryo_carrier_pylon_r'],
    mistColor: V04_PRESENTATION.cryoRing,
    windStreakColor: V04_PRESENTATION.windStreak,
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Sector 6 — Otakebi Aerial Command Core (`boss_s6_otakebi`, AIRBORNE on L3_AirBoss!)
// ─────────────────────────────────────────────────────────────────────────────

export const BOSS_S6_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_s6_otakebi',
  sectorId: 'sec_6_sky_citadel',
  layer: 'air',
  hullSpriteId: 'boss_s6_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_s6_hulk_split',
  animatedLayers: [],
  scarLayers: [],
  cores: [
    {
      corePartId: 'boss_s6_otakebi_core',
      armorGroup: 0,
      activeFromPhase: 2,
      offsetX: 0,
      offsetY: 0,
      lockedSpriteId: 'boss_s6_core_locked',
      baySpriteId: 'boss_s6_core_bay',
      exposedSpriteId: 'boss_s6_core_exposed',
      shutter: {
        leftSpriteId: 'boss_s6_shutter_left',
        rightSpriteId: 'boss_s6_shutter_right',
        pocketHalfWPx: 13,
        maxVisibleH2x: 44,
        retractFactor: 0.78,
      },
      coreLightRgb: [0.68, 0.96, 1.0],
      coreLightRadius2x: 132,
      coreLightIntensity: 0.48,
      emitsTelegraph: true,
    },
  ],
  parts: [
    // Phase 2 (`activeFromPhase: 1`): 4 detached wing-drone batteries
    {
      partId: 'boss_s6_otakebi_wing_fl',
      armorGroup: 0,
      activeFromPhase: 1,
      offsetX: -52,
      offsetY: 16,
      liveSpriteId: 'boss_s6_wing_fl',
      wreckedSpriteId: 'boss_s6_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s6_otakebi_wing_fr',
      armorGroup: 0,
      activeFromPhase: 1,
      offsetX: 52,
      offsetY: 16,
      liveSpriteId: 'boss_s6_wing_fr',
      wreckedSpriteId: 'boss_s6_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s6_otakebi_wing_rl',
      armorGroup: 0,
      activeFromPhase: 1,
      offsetX: -50,
      offsetY: -18,
      liveSpriteId: 'boss_s6_wing_rl',
      wreckedSpriteId: 'boss_s6_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s6_otakebi_wing_rr',
      armorGroup: 0,
      activeFromPhase: 1,
      offsetX: 50,
      offsetY: -18,
      liveSpriteId: 'boss_s6_wing_rr',
      wreckedSpriteId: 'boss_s6_turret_wreck',
      aimsAtPlayer: true,
    },
    // Phase 1 (`activeFromPhase: 0`): 2 inner Sky-Fortress dock clamp pylons
    {
      partId: 'boss_s6_otakebi_pylon_l',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: -26,
      offsetY: 6,
      liveSpriteId: 'boss_s6_pylon_l',
      wreckedSpriteId: 'boss_s6_turret_wreck',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_s6_otakebi_pylon_r',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: 26,
      offsetY: 6,
      liveSpriteId: 'boss_s6_pylon_r',
      wreckedSpriteId: 'boss_s6_turret_wreck_1',
      aimsAtPlayer: false,
    },
  ],
  shadowParts: [],
  trackRuts: [],
  arcSocketOffsets: [
    [-52, 16],
    [52, 16],
    [-50, -18],
    [50, -18],
    [-26, 6],
    [26, 6],
  ],
  chainBlastPoints: [],
  jetOverdrive: {
    jetPhaseIndex: 1,
    overdrivePhaseIndex: 2,
    thrusterTickShift: 0,
    overdriveLightRgb: [0.46, 0.94, 1.0],
    overdriveLightIntensity: 0.62,
    afterburnerOffsets: [
      [-24, -56],
      [24, -56],
    ],
  },
};
k6InstallS6V8(BOSS_S6_VISUAL_SPEC);


import { BOSS_S7_VISUAL_SPEC } from './bossVisualsCore/s7MagmaBehemoth';
import { BOSS_S8_VISUAL_SPEC } from './bossVisualsCore/s8StormKraken';
import { BOSS_S9_VISUAL_SPEC } from './bossVisualsCore/s9AegisMonolith';
import { BOSS_S10_VISUAL_SPEC } from './bossVisualsCore/s10CrimsonSovereign';
import { v8C1Reset } from './bossVisualsClassic/c1MiniBoss';
import { BOSS_C2_VISUAL_SPEC } from './bossVisualsClassic/c2Gantry';
import { BOSS_C3_VISUAL_SPEC } from './bossVisualsClassic/c3Battleship';
import { BOSS_C4_VISUAL_SPEC } from './bossVisualsClassic/c4RailDome';
import { BOSS_C5_VISUAL_SPEC } from './bossVisualsClassic/c5HoverTank';
import { BOSS_C6_VISUAL_SPEC } from './bossVisualsClassic/c6SuperBomber';
import { BOSS_C7_VISUAL_SPEC, resetV8C7OverlayMemo } from './bossVisualsClassic/c7BomberTrio';
import { BOSS_C8_VISUAL_SPEC, resetV8C8OverlayMemo } from './bossVisualsClassic/c8Carrier';
import { BOSS_C9_VISUAL_SPEC, resetV8C9OverlayMemo } from './bossVisualsClassic/c9HovercraftTrio';
import { BOSS_C10_VISUAL_SPEC, resetV8C10OverlayMemo } from './bossVisualsClassic/c10MegaFortress';

export {
  BOSS_S7_VISUAL_SPEC,
  BOSS_S8_VISUAL_SPEC,
  BOSS_S9_VISUAL_SPEC,
  BOSS_S10_VISUAL_SPEC,
  BOSS_C2_VISUAL_SPEC,
  BOSS_C3_VISUAL_SPEC,
  BOSS_C4_VISUAL_SPEC,
  BOSS_C5_VISUAL_SPEC,
  BOSS_C6_VISUAL_SPEC,
  BOSS_C7_VISUAL_SPEC,
  BOSS_C8_VISUAL_SPEC,
  BOSS_C9_VISUAL_SPEC,
  BOSS_C10_VISUAL_SPEC,
};

// ─────────────────────────────────────────────────────────────────────────────
// Registry API (6 Core campaign bosses S1–S6 + 9 Classic bosses C2–C10)
// ─────────────────────────────────────────────────────────────────────────────

const BUILTIN_BOSS_VISUAL_SPECS: ReadonlyMap<string, BossVisualSpec> = new Map<string, BossVisualSpec>([
  [BOSS_S1_VISUAL_SPEC.bossId, BOSS_S1_VISUAL_SPEC],
  [BOSS_S2_VISUAL_SPEC.bossId, BOSS_S2_VISUAL_SPEC],
  [BOSS_S3_VISUAL_SPEC.bossId, BOSS_S3_VISUAL_SPEC],
  [BOSS_S4_VISUAL_SPEC.bossId, BOSS_S4_VISUAL_SPEC],
  [BOSS_S5_VISUAL_SPEC.bossId, BOSS_S5_VISUAL_SPEC],
  [BOSS_S6_VISUAL_SPEC.bossId, BOSS_S6_VISUAL_SPEC],
  [BOSS_S7_VISUAL_SPEC.bossId, BOSS_S7_VISUAL_SPEC],
  [BOSS_S8_VISUAL_SPEC.bossId, BOSS_S8_VISUAL_SPEC],
  [BOSS_S9_VISUAL_SPEC.bossId, BOSS_S9_VISUAL_SPEC],
  [BOSS_S10_VISUAL_SPEC.bossId, BOSS_S10_VISUAL_SPEC],
  [BOSS_C2_VISUAL_SPEC.bossId, BOSS_C2_VISUAL_SPEC],
  [BOSS_C3_VISUAL_SPEC.bossId, BOSS_C3_VISUAL_SPEC],
  [BOSS_C4_VISUAL_SPEC.bossId, BOSS_C4_VISUAL_SPEC],
  [BOSS_C5_VISUAL_SPEC.bossId, BOSS_C5_VISUAL_SPEC],
  [BOSS_C6_VISUAL_SPEC.bossId, BOSS_C6_VISUAL_SPEC],
  [BOSS_C7_VISUAL_SPEC.bossId, BOSS_C7_VISUAL_SPEC],
  [BOSS_C8_VISUAL_SPEC.bossId, BOSS_C8_VISUAL_SPEC],
  [BOSS_C9_VISUAL_SPEC.bossId, BOSS_C9_VISUAL_SPEC],
  [BOSS_C10_VISUAL_SPEC.bossId, BOSS_C10_VISUAL_SPEC],
]);

const BOSS_VISUAL_REGISTRY = new Map<string, BossVisualSpec>(BUILTIN_BOSS_VISUAL_SPECS);

export function resetBossOverlayStates(): void {
  v8C1Reset();
  resetV8C7OverlayMemo();
  resetV8C8OverlayMemo();
  resetV8C9OverlayMemo();
  resetV8C10OverlayMemo();
}

/** Register (or replace) a data-driven `BossVisualSpec`. */
export function registerBossVisualSpec(spec: BossVisualSpec): void {
  BOSS_VISUAL_REGISTRY.delete(spec.bossId);
  BOSS_VISUAL_REGISTRY.set(spec.bossId, spec);
}

/** Unregister a custom `BossVisualSpec` (restoring built-in S1–S6 specs if registered). */
export function unregisterBossVisualSpec(bossId: string): void {
  const builtin = BUILTIN_BOSS_VISUAL_SPECS.get(bossId);
  if (builtin) {
    BOSS_VISUAL_REGISTRY.set(bossId, builtin);
    return;
  }
  BOSS_VISUAL_REGISTRY.delete(bossId);
}

/** Look up the `BossVisualSpec` for a boss ID, or `null` if unregistered. */
export function getBossVisualSpec(bossId: string | null | undefined): BossVisualSpec | null {
  if (!bossId) return null;
  return BOSS_VISUAL_REGISTRY.get(bossId) ?? null;
}

/** Look up the `BossVisualSpec` associated with a campaign sector ID (prefers latest registered override). */
export function getBossVisualSpecForSector(sectorId: BiomeSectorId | (string & {})): BossVisualSpec | null {
  const normalized = sectorId === 'sec_5_frostbound' ? 'sec_5_frostbound_perimeter' : sectorId;
  let match: BossVisualSpec | null = null;
  for (const spec of BOSS_VISUAL_REGISTRY.values()) {
    if (spec.sectorId === normalized || spec.sectorId === sectorId) {
      match = spec;
    }
  }
  return match;
}

/** List all registered boss visual IDs. */
export function getRegisteredBossVisualIds(): readonly string[] {
  return [...BOSS_VISUAL_REGISTRY.keys()];
}

export type BossPartRenderVisualState = 'dormant' | 'wrecked' | 'shuttered' | 'live';

/** Resolve a boss hardpoint's visual state & tint (handles staged dormancy & S3 turret shutters). */
export function resolveBossPartVisualState(
  spec: BossVisualSpec,
  partId: string,
  phaseIndex: number,
  alive: boolean,
  shutterOpen = true,
): { readonly state: BossPartRenderVisualState; readonly tint: number } {
  const part = spec.parts.find((p) => p.partId === partId);
  const activationPhase = part?.activeFromPhase ?? 0;
  if (!alive) {
    return activationPhase > phaseIndex
      ? { state: 'dormant', tint: 0xffffff }
      : { state: 'wrecked', tint: 0xffffff };
  }
  if (!shutterOpen && spec.turretShutterCue && phaseIndex >= spec.turretShutterCue.minPhaseIndex) {
    return { state: 'shuttered', tint: spec.turretShutterCue.closedTint };
  }
  return { state: 'live', tint: 0xffffff };
}

/** Resolve phase/enrage-aware dynamic reactor core light color & intensity (S4 enrage & S6 Phase 2/3 jet overdrive). */
export function resolveBossCoreLightOverride(
  spec: BossVisualSpec,
  coreIndex: number,
  phaseIndex: number,
  enrageVariant = 0,
): { readonly rgb: readonly [number, number, number]; readonly intensity: number } {
  const core = spec.cores[coreIndex] ?? spec.cores[0];
  if (!core) return { rgb: [1, 1, 1], intensity: 0 };
  if (spec.jetOverdrive && phaseIndex >= spec.jetOverdrive.overdrivePhaseIndex) {
    return {
      rgb: spec.jetOverdrive.overdriveLightRgb,
      intensity: spec.jetOverdrive.overdriveLightIntensity,
    };
  }
  if (spec.jetOverdrive && phaseIndex >= spec.jetOverdrive.jetPhaseIndex) {
    return {
      rgb: [
        (core.coreLightRgb[0] + spec.jetOverdrive.overdriveLightRgb[0]) * 0.5,
        (core.coreLightRgb[1] + spec.jetOverdrive.overdriveLightRgb[1]) * 0.5,
        (core.coreLightRgb[2] + spec.jetOverdrive.overdriveLightRgb[2]) * 0.5,
      ],
      intensity: (core.coreLightIntensity + spec.jetOverdrive.overdriveLightIntensity) * 0.5,
    };
  }
  if (spec.enragePalette && enrageVariant > 0) {
    return {
      rgb: enrageVariant === 1 ? spec.enragePalette.rightSurvivorRgb : spec.enragePalette.leftSurvivorRgb,
      intensity: Math.min(0.65, core.coreLightIntensity * 1.35),
    };
  }
  return { rgb: core.coreLightRgb, intensity: core.coreLightIntensity };
}

/** Resolve thruster/animated layer cadence shift for S6 Wing-Break Jet-Mode / Core Overdrive. */
export function resolveBossThrusterTickShift(
  spec: BossVisualSpec,
  defaultTickShift: number,
  phaseIndex: number,
): number {
  if (spec.jetOverdrive && phaseIndex >= spec.jetOverdrive.jetPhaseIndex) {
    return spec.jetOverdrive.thrusterTickShift;
  }
  return defaultTickShift;
}

