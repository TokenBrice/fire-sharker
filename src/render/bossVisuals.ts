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
}

export interface BossTrackRutSpec {
  /** Logical X offset from boss center `(bx, by)`. */
  readonly offsetX: number;
  /** Logical Y offset below boss center where the rut starts trailing. */
  readonly startOffsetY: number;
  /** Track rut width in logical px. */
  readonly widthPx: number;
  /** Maximum rut trail length in logical px. */
  readonly maxLengthPx: number;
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

export interface BossVisualSpec {
  readonly bossId: string;
  readonly sectorId: BiomeSectorId;
  /** `'ground'` renders on `L2a_GroundAndBoss`; `'air'` renders on `L3_AirBoss` (first child of `L3_AirUnits`). */
  readonly layer: AltitudeLayer;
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
}

// ─────────────────────────────────────────────────────────────────────────────
// Sector 1 — Siege-Tank Colossus (`boss_s1_colossus`)
// ─────────────────────────────────────────────────────────────────────────────

const BOSS_S1_TREAD_FRAMES: readonly SpriteId[] = [
  'boss_s1_treads_0',
  'boss_s1_treads_1',
  'boss_s1_treads_2',
  'boss_s1_treads_3',
];

const BOSS_S1_SCAR_TIERS: readonly [SpriteId, SpriteId, SpriteId] = [
  'boss_s1_hull_scar_1',
  'boss_s1_hull_scar_2',
  'boss_s1_hull_scar_3',
];

export const BOSS_S1_CHAIN_BLAST_POINTS: readonly (readonly [number, number])[] = [
  [-34, -8],
  [-30, 12],
  [-24, -16],
  [-20, 14],
  [-14, -4],
  [-10, 16],
  [-4, -14],
  [2, 8],
  [8, -12],
  [14, 14],
  [19, -4],
  [24, 15],
  [29, -15],
  [34, 6],
];

/**
 * Sector 1 Siege-Tank Colossus visual specification.
 *
 * Uses tight-cropped single-side treads (`34×144` 2× → placed at `±49.5, 0` with right mirrored)
 * and tight-cropped half-hull battle scars (`82×136` 2× → placed at `±20.5, +1` with right mirrored)
 * for 100% pixel-identical S1 appearance while fitting Sector 1 Pack cleanly inside `1024×512`.
 */
export const BOSS_S1_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_s1_colossus',
  sectorId: 'sec_1_emerald_foothills',
  layer: 'ground',
  hullSpriteId: 'boss_s1_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_s1_hulk_split',
  animatedLayers: [
    {
      frames: BOSS_S1_TREAD_FRAMES,
      offsetX: -49.5,
      offsetY: 0,
      mirrorX: false,
      tickShift: 2,
      placement: 'under_hull',
    },
    {
      frames: BOSS_S1_TREAD_FRAMES,
      offsetX: 49.5,
      offsetY: 0,
      mirrorX: true,
      tickShift: 2,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: BOSS_S1_SCAR_TIERS,
      offsetX: -20.5,
      offsetY: 1,
      mirrorX: false,
    },
    {
      tierSprites: BOSS_S1_SCAR_TIERS,
      offsetX: 20.5,
      offsetY: 1,
      mirrorX: true,
    },
  ],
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
      offsetX: -24,
      offsetY: 14,
      liveSpriteId: 'boss_s1_turret_fl',
      wreckedSpriteId: 'boss_s1_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s1_colossus_turret_fr',
      armorGroup: 0,
      offsetX: 23,
      offsetY: 14,
      liveSpriteId: 'boss_s1_turret_fr',
      wreckedSpriteId: 'boss_s1_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s1_colossus_turret_rl',
      armorGroup: 0,
      offsetX: -24,
      offsetY: -16,
      liveSpriteId: 'boss_s1_turret_rl',
      wreckedSpriteId: 'boss_s1_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s1_colossus_turret_rr',
      armorGroup: 0,
      offsetX: 23,
      offsetY: -16,
      liveSpriteId: 'boss_s1_turret_rr',
      wreckedSpriteId: 'boss_s1_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [
    {
      spriteId: 'boss_s1_hull',
      offsetX: 0,
      offsetY: 0,
      alphaScale: 0.9,
    },
  ],
  trackRuts: [
    { offsetX: -48, startOffsetY: 24, widthPx: 20, maxLengthPx: 180 },
    { offsetX: 48, startOffsetY: 24, widthPx: 20, maxLengthPx: 180 },
  ],
  arcSocketOffsets: [
    [-24, 14],
    [23, 14],
    [-24, -16],
    [23, -16],
  ],
  chainBlastPoints: BOSS_S1_CHAIN_BLAST_POINTS,
  lungeExhaust: {
    minPhaseIndex: 2,
    warningTicks: 48,
    nozzleOffsets: [
      [-26, -34],
      [26, -34],
    ],
    glowColor: FX.fireOrange,
    coreColor: FX.fireYellow,
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Sector 2 — Azure Armada Dreadnought Battleship (`boss_s2_dreadnought`, 260×160 2×)
// ─────────────────────────────────────────────────────────────────────────────

const BOSS_S2_WAKE_FRAMES: readonly SpriteId[] = [
  'boss_s2_wake_0',
  'boss_s2_wake_1',
  'boss_s2_wake_2',
  'boss_s2_wake_3',
];

const BOSS_S2_SCAR_TIERS: readonly [SpriteId, SpriteId, SpriteId] = [
  'boss_s2_hull_scar_1',
  'boss_s2_hull_scar_2',
  'boss_s2_hull_scar_3',
];

export const BOSS_S2_CHAIN_BLAST_POINTS: readonly (readonly [number, number])[] = [
  [-48, -10],
  [-42, 16],
  [-36, -18],
  [-28, 20],
  [-20, -22],
  [-12, 12],
  [-4, -14],
  [4, 14],
  [12, -16],
  [20, -22],
  [28, 18],
  [36, -16],
  [42, 16],
  [48, -8],
];

export const BOSS_S2_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_s2_dreadnought',
  sectorId: 'sec_2_azure_armada',
  layer: 'ground',
  hullSpriteId: 'boss_s2_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_s2_hulk_split',
  animatedLayers: [
    {
      frames: BOSS_S2_WAKE_FRAMES,
      offsetX: -54,
      offsetY: 4,
      mirrorX: false,
      tickShift: 2,
      placement: 'under_hull',
    },
    {
      frames: BOSS_S2_WAKE_FRAMES,
      offsetX: 54,
      offsetY: 4,
      mirrorX: true,
      tickShift: 2,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: BOSS_S2_SCAR_TIERS,
      offsetX: -22,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: BOSS_S2_SCAR_TIERS,
      offsetX: 22,
      offsetY: 0,
      mirrorX: true,
    },
  ],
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
      offsetX: -36,
      offsetY: 18,
      liveSpriteId: 'boss_s2_turret_fl',
      wreckedSpriteId: 'boss_s2_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s2_dreadnought_turret_fr',
      armorGroup: 0,
      offsetX: 36,
      offsetY: 18,
      liveSpriteId: 'boss_s2_turret_fr',
      wreckedSpriteId: 'boss_s2_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s2_dreadnought_turret_rl',
      armorGroup: 0,
      offsetX: -38,
      offsetY: -16,
      liveSpriteId: 'boss_s2_turret_rl',
      wreckedSpriteId: 'boss_s2_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s2_dreadnought_turret_rr',
      armorGroup: 0,
      offsetX: 38,
      offsetY: -16,
      liveSpriteId: 'boss_s2_turret_rr',
      wreckedSpriteId: 'boss_s2_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s2_dreadnought_aa_l',
      armorGroup: 0,
      offsetX: -18,
      offsetY: -22,
      liveSpriteId: 'boss_s2_aa_l',
      wreckedSpriteId: 'boss_s2_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s2_dreadnought_aa_r',
      armorGroup: 0,
      offsetX: 18,
      offsetY: -22,
      liveSpriteId: 'boss_s2_aa_r',
      wreckedSpriteId: 'boss_s2_turret_wreck_1',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [
    {
      spriteId: 'boss_s2_hull',
      offsetX: 0,
      offsetY: 0,
      alphaScale: 0.85,
    },
  ],
  trackRuts: [],
  arcSocketOffsets: [
    [-36, 18],
    [36, 18],
    [-38, -16],
    [38, -16],
    [-18, -22],
    [18, -22],
  ],
  chainBlastPoints: BOSS_S2_CHAIN_BLAST_POINTS,
};

// ─────────────────────────────────────────────────────────────────────────────
// Sector 3 — Armored Rail-Fortress (`boss_s3_rail_fortress`, 240×170 2×)
// ─────────────────────────────────────────────────────────────────────────────

const BOSS_S3_BOGIE_FRAMES: readonly SpriteId[] = [
  'boss_s3_bogie_0',
  'boss_s3_bogie_1',
  'boss_s3_bogie_2',
  'boss_s3_bogie_3',
];

const BOSS_S3_SCAR_TIERS: readonly [SpriteId, SpriteId, SpriteId] = [
  'boss_s3_hull_scar_1',
  'boss_s3_hull_scar_2',
  'boss_s3_hull_scar_3',
];

export const BOSS_S3_CHAIN_BLAST_POINTS: readonly (readonly [number, number])[] = [
  [-40, -18],
  [-34, 18],
  [-28, -22],
  [-22, 22],
  [-16, -6],
  [-10, 18],
  [-4, -18],
  [4, 12],
  [10, -16],
  [16, 20],
  [22, -6],
  [28, 20],
  [34, -20],
  [40, 14],
];

export const BOSS_S3_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_s3_rail_fortress',
  sectorId: 'sec_3_foundry_rail',
  layer: 'ground',
  hullSpriteId: 'boss_s3_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_s3_hulk_split',
  animatedLayers: [
    {
      frames: BOSS_S3_BOGIE_FRAMES,
      offsetX: -52,
      offsetY: 0,
      mirrorX: false,
      tickShift: 2,
      placement: 'under_hull',
    },
    {
      frames: BOSS_S3_BOGIE_FRAMES,
      offsetX: 52,
      offsetY: 0,
      mirrorX: true,
      tickShift: 2,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: BOSS_S3_SCAR_TIERS,
      offsetX: -21,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: BOSS_S3_SCAR_TIERS,
      offsetX: 21,
      offsetY: 0,
      mirrorX: true,
    },
  ],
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
      offsetX: -28,
      offsetY: 20,
      liveSpriteId: 'boss_s3_turret_fl',
      wreckedSpriteId: 'boss_s3_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s3_rail_fortress_turret_fr',
      armorGroup: 0,
      offsetX: 28,
      offsetY: 20,
      liveSpriteId: 'boss_s3_turret_fr',
      wreckedSpriteId: 'boss_s3_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s3_rail_fortress_turret_rl',
      armorGroup: 0,
      offsetX: -28,
      offsetY: -20,
      liveSpriteId: 'boss_s3_turret_rl',
      wreckedSpriteId: 'boss_s3_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s3_rail_fortress_turret_rr',
      armorGroup: 0,
      offsetX: 28,
      offsetY: -20,
      liveSpriteId: 'boss_s3_turret_rr',
      wreckedSpriteId: 'boss_s3_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [
    {
      spriteId: 'boss_s3_hull',
      offsetX: 0,
      offsetY: 0,
      alphaScale: 0.9,
    },
  ],
  trackRuts: [],
  arcSocketOffsets: [
    [-28, 20],
    [28, 20],
    [-28, -20],
    [28, -20],
  ],
  chainBlastPoints: BOSS_S3_CHAIN_BLAST_POINTS,
  turretShutterCue: {
    minPhaseIndex: 1,
    closedTint: 0x6f757c,
    ventColor: V03_LIVING.steamMid,
    steamJetLengthPx: 18,
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Sector 4 — Twin-Hull Desert Leviathan (`boss_s4_twin_leviathan`, 260×150 2×)
// ─────────────────────────────────────────────────────────────────────────────

const BOSS_S4_TREAD_FRAMES: readonly SpriteId[] = [
  'boss_s4_treads_0',
  'boss_s4_treads_1',
  'boss_s4_treads_2',
  'boss_s4_treads_3',
];

const BOSS_S4_SCAR_TIERS: readonly [SpriteId, SpriteId, SpriteId] = [
  'boss_s4_hull_scar_1',
  'boss_s4_hull_scar_2',
  'boss_s4_hull_scar_3',
];

export const BOSS_S4_CHAIN_BLAST_POINTS: readonly (readonly [number, number])[] = [
  [-50, -16],
  [-46, 18],
  [-38, -20],
  [-34, 4],
  [-26, 18],
  [-14, -8],
  [-4, 10],
  [4, -10],
  [14, 8],
  [26, -18],
  [34, 4],
  [38, 20],
  [46, -18],
  [50, 14],
];

export const BOSS_S4_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_s4_twin_leviathan',
  sectorId: 'sec_4_scorched_dune',
  layer: 'ground',
  hullSpriteId: 'boss_s4_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_s4_hulk_split',
  animatedLayers: [
    {
      frames: BOSS_S4_TREAD_FRAMES,
      offsetX: -55,
      offsetY: 0,
      mirrorX: false,
      tickShift: 2,
      placement: 'under_hull',
    },
    {
      frames: BOSS_S4_TREAD_FRAMES,
      offsetX: 55,
      offsetY: 0,
      mirrorX: true,
      tickShift: 2,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: BOSS_S4_SCAR_TIERS,
      offsetX: -22,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: BOSS_S4_SCAR_TIERS,
      offsetX: 22,
      offsetY: 0,
      mirrorX: true,
    },
  ],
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
      offsetX: -46,
      offsetY: 18,
      liveSpriteId: 'boss_s4_turret_fl',
      wreckedSpriteId: 'boss_s4_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s4_twin_leviathan_turret_rl',
      armorGroup: 0,
      offsetX: -46,
      offsetY: -18,
      liveSpriteId: 'boss_s4_turret_rl',
      wreckedSpriteId: 'boss_s4_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s4_twin_leviathan_turret_fr',
      armorGroup: 1,
      offsetX: 46,
      offsetY: 18,
      liveSpriteId: 'boss_s4_turret_fr',
      wreckedSpriteId: 'boss_s4_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s4_twin_leviathan_turret_rr',
      armorGroup: 1,
      offsetX: 46,
      offsetY: -18,
      liveSpriteId: 'boss_s4_turret_rr',
      wreckedSpriteId: 'boss_s4_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [
    {
      spriteId: 'boss_s4_hull',
      offsetX: 0,
      offsetY: 0,
      alphaScale: 0.88,
    },
  ],
  trackRuts: [
    { offsetX: -54, startOffsetY: 22, widthPx: 20, maxLengthPx: 160 },
    { offsetX: 54, startOffsetY: 22, widthPx: 20, maxLengthPx: 160 },
  ],
  arcSocketOffsets: [
    [-46, 18],
    [-46, -18],
    [46, 18],
    [46, -18],
    [-34, 0],
    [34, 0],
  ],
  chainBlastPoints: BOSS_S4_CHAIN_BLAST_POINTS,
  enragePalette: {
    leftSurvivorRgb: [1.0, 0.52, 0.16],
    rightSurvivorRgb: [1.0, 0.78, 0.24],
    auraColor: V04_PRESENTATION.phaseAmber,
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Sector 5 — Cryo-Carrier Vanguard (`boss_s5_cryo_carrier`, 240×160 2×, ground)
// ─────────────────────────────────────────────────────────────────────────────

const BOSS_S5_TREAD_FRAMES: readonly SpriteId[] = [
  'boss_s5_treads_0',
  'boss_s5_treads_1',
  'boss_s5_treads_2',
  'boss_s5_treads_3',
];

const BOSS_S5_SCAR_TIERS: readonly [SpriteId, SpriteId, SpriteId] = [
  'boss_s5_hull_scar_1',
  'boss_s5_hull_scar_2',
  'boss_s5_hull_scar_3',
];

export const BOSS_S5_CHAIN_BLAST_POINTS: readonly (readonly [number, number])[] = [
  [-44, -14],
  [-36, 18],
  [-32, -20],
  [-24, 16],
  [-18, -22],
  [-10, 12],
  [-4, -14],
  [4, 14],
  [10, -16],
  [18, -22],
  [24, 16],
  [32, -18],
  [36, 18],
  [44, -10],
];

export const BOSS_S5_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_s5_cryo_carrier',
  sectorId: 'sec_5_frostbound_perimeter',
  layer: 'ground',
  hullSpriteId: 'boss_s5_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_s5_hulk_split',
  animatedLayers: [
    {
      frames: BOSS_S5_TREAD_FRAMES,
      offsetX: -48,
      offsetY: 0,
      mirrorX: false,
      tickShift: 2,
      placement: 'under_hull',
    },
    {
      frames: BOSS_S5_TREAD_FRAMES,
      offsetX: 48,
      offsetY: 0,
      mirrorX: true,
      tickShift: 2,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: BOSS_S5_SCAR_TIERS,
      offsetX: -21,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: BOSS_S5_SCAR_TIERS,
      offsetX: 21,
      offsetY: 0,
      mirrorX: true,
    },
  ],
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
      offsetX: -34,
      offsetY: 18,
      liveSpriteId: 'boss_s5_turret_fl',
      wreckedSpriteId: 'boss_s5_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s5_cryo_carrier_turret_fr',
      armorGroup: 0,
      offsetX: 34,
      offsetY: 18,
      liveSpriteId: 'boss_s5_turret_fr',
      wreckedSpriteId: 'boss_s5_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s5_cryo_carrier_turret_rl',
      armorGroup: 0,
      offsetX: -34,
      offsetY: -18,
      liveSpriteId: 'boss_s5_turret_rl',
      wreckedSpriteId: 'boss_s5_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s5_cryo_carrier_turret_rr',
      armorGroup: 0,
      offsetX: 34,
      offsetY: -18,
      liveSpriteId: 'boss_s5_turret_rr',
      wreckedSpriteId: 'boss_s5_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s5_cryo_carrier_pylon_l',
      armorGroup: 0,
      offsetX: -18,
      offsetY: -22,
      liveSpriteId: 'boss_s5_pylon_l',
      wreckedSpriteId: 'boss_s5_turret_wreck',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_s5_cryo_carrier_pylon_r',
      armorGroup: 0,
      offsetX: 18,
      offsetY: -22,
      liveSpriteId: 'boss_s5_pylon_r',
      wreckedSpriteId: 'boss_s5_turret_wreck_1',
      aimsAtPlayer: false,
    },
  ],
  shadowParts: [
    {
      spriteId: 'boss_s5_hull',
      offsetX: 0,
      offsetY: 0,
      alphaScale: 0.88,
    },
  ],
  trackRuts: [
    { offsetX: -48, startOffsetY: 24, widthPx: 18, maxLengthPx: 168 },
    { offsetX: 48, startOffsetY: 24, widthPx: 18, maxLengthPx: 168 },
  ],
  arcSocketOffsets: [
    [-34, 18],
    [34, 18],
    [-34, -18],
    [34, -18],
    [-18, -22],
    [18, -22],
  ],
  chainBlastPoints: BOSS_S5_CHAIN_BLAST_POINTS,
  cryoAura: {
    emitterPartIds: ['boss_s5_cryo_carrier_pylon_l', 'boss_s5_cryo_carrier_pylon_r'],
    mistColor: V04_PRESENTATION.cryoRing,
    windStreakColor: V04_PRESENTATION.windStreak,
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Sector 6 — Otakebi Aerial Command Core (`boss_s6_otakebi`, 280×180 2×, AIRBORNE on L3_AirBoss!)
// ─────────────────────────────────────────────────────────────────────────────

const BOSS_S6_THRUSTER_FRAMES: readonly SpriteId[] = [
  'boss_s6_thruster_0',
  'boss_s6_thruster_1',
  'boss_s6_thruster_2',
  'boss_s6_thruster_3',
];

const BOSS_S6_SCAR_TIERS: readonly [SpriteId, SpriteId, SpriteId] = [
  'boss_s6_hull_scar_1',
  'boss_s6_hull_scar_2',
  'boss_s6_hull_scar_3',
];

export const BOSS_S6_CHAIN_BLAST_POINTS: readonly (readonly [number, number])[] = [
  [-56, -14],
  [-52, 16],
  [-44, -20],
  [-34, 14],
  [-26, 6],
  [-16, -18],
  [-6, 12],
  [6, -12],
  [16, 18],
  [26, 6],
  [34, -16],
  [44, 18],
  [52, -18],
  [56, 14],
];

export const BOSS_S6_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_s6_otakebi',
  sectorId: 'sec_6_sky_citadel',
  layer: 'air',
  hullSpriteId: 'boss_s6_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_s6_hulk_split',
  animatedLayers: [
    {
      frames: BOSS_S6_THRUSTER_FRAMES,
      offsetX: -24,
      offsetY: -54,
      mirrorX: false,
      tickShift: 1,
      placement: 'under_hull',
    },
    {
      frames: BOSS_S6_THRUSTER_FRAMES,
      offsetX: 24,
      offsetY: -54,
      mirrorX: true,
      tickShift: 1,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: BOSS_S6_SCAR_TIERS,
      offsetX: -24,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: BOSS_S6_SCAR_TIERS,
      offsetX: 24,
      offsetY: 0,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_s6_otakebi_core',
      armorGroup: 0,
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
    // Phase 1 (`activeFromPhase: 0`): 4 outer wing batteries
    {
      partId: 'boss_s6_otakebi_wing_fl',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: -52,
      offsetY: 16,
      liveSpriteId: 'boss_s6_wing_fl',
      wreckedSpriteId: 'boss_s6_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s6_otakebi_wing_fr',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: 52,
      offsetY: 16,
      liveSpriteId: 'boss_s6_wing_fr',
      wreckedSpriteId: 'boss_s6_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s6_otakebi_wing_rl',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: -50,
      offsetY: -18,
      liveSpriteId: 'boss_s6_wing_rl',
      wreckedSpriteId: 'boss_s6_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_s6_otakebi_wing_rr',
      armorGroup: 0,
      activeFromPhase: 0,
      offsetX: 50,
      offsetY: -18,
      liveSpriteId: 'boss_s6_wing_rr',
      wreckedSpriteId: 'boss_s6_turret_wreck',
      aimsAtPlayer: true,
    },
    // Phase 2 (`activeFromPhase: 1`): 2 inner unfolding plasma pylons
    {
      partId: 'boss_s6_otakebi_pylon_l',
      armorGroup: 0,
      activeFromPhase: 1,
      offsetX: -26,
      offsetY: 6,
      liveSpriteId: 'boss_s6_pylon_l',
      wreckedSpriteId: 'boss_s6_turret_wreck',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_s6_otakebi_pylon_r',
      armorGroup: 0,
      activeFromPhase: 1,
      offsetX: 26,
      offsetY: 6,
      liveSpriteId: 'boss_s6_pylon_r',
      wreckedSpriteId: 'boss_s6_turret_wreck_1',
      aimsAtPlayer: false,
    },
  ],
  shadowParts: [
    {
      spriteId: 'boss_s6_hull',
      offsetX: 0,
      offsetY: 0,
      alphaScale: 0.85,
    },
  ],
  trackRuts: [],
  arcSocketOffsets: [
    [-52, 16],
    [52, 16],
    [-50, -18],
    [50, -18],
    [-26, 6],
    [26, 6],
  ],
  chainBlastPoints: BOSS_S6_CHAIN_BLAST_POINTS,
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

// ─────────────────────────────────────────────────────────────────────────────
// Classic 10-Stage Campaign — 9 Unique *Fire Shark* Bosses (`boss_c2`..`boss_c10`)
// Exact canonical part ID & logical offset contract (synced with Classic sim hitboxes)
// ─────────────────────────────────────────────────────────────────────────────

function makeChainBlastPoints(halfW: number, halfH: number): readonly (readonly [number, number])[] {
  const xs = [-0.82, -0.7, -0.58, -0.44, -0.32, -0.18, -0.06, 0.06, 0.18, 0.32, 0.44, 0.58, 0.7, 0.82];
  const ys = [-0.36, 0.44, -0.52, 0.38, -0.16, 0.46, -0.4, 0.34, -0.44, 0.46, -0.18, 0.42, -0.48, 0.32];
  return xs.map((fx, i) => [Math.round(fx * halfW), Math.round(ys[i]! * halfH)] as const);
}

// Stage 2 — Twin-Legged Gantry-Crawler Fortress (`boss_c2_gantry`, 112×88 logical / 224×176 2×)
export const BOSS_C2_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c2_gantry',
  sectorId: 'classic_s2',
  layer: 'ground',
  hullSpriteId: 'boss_c2_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c2_hulk_split',
  animatedLayers: [
    {
      frames: ['boss_c2_treads_0', 'boss_c2_treads_1'],
      offsetX: -50,
      offsetY: 4,
      mirrorX: false,
      tickShift: 2,
      placement: 'under_hull',
    },
    {
      frames: ['boss_c2_treads_0', 'boss_c2_treads_1'],
      offsetX: 50,
      offsetY: 4,
      mirrorX: true,
      tickShift: 2,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: ['boss_c2_hull_scar_1', 'boss_c2_hull_scar_2', 'boss_c2_hull_scar_3'],
      offsetX: -20,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c2_hull_scar_1', 'boss_c2_hull_scar_2', 'boss_c2_hull_scar_3'],
      offsetX: 20,
      offsetY: 0,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c2_gantry_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: -4,
      lockedSpriteId: 'boss_c2_core_locked',
      baySpriteId: 'boss_c2_core_bay',
      exposedSpriteId: 'boss_c2_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c2_shutter_left',
        rightSpriteId: 'boss_c2_shutter_right',
        pocketHalfWPx: 12,
        maxVisibleH2x: 44,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.64, 0.16],
      coreLightRadius2x: 108,
      coreLightIntensity: 0.42,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c2_gantry_turret_l',
      armorGroup: 0,
      offsetX: -32,
      offsetY: -16,
      liveSpriteId: 'boss_c2_turret_l',
      wreckedSpriteId: 'boss_c2_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c2_gantry_turret_r',
      armorGroup: 0,
      offsetX: 32,
      offsetY: -16,
      liveSpriteId: 'boss_c2_turret_r',
      wreckedSpriteId: 'boss_c2_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c2_gantry_tread_l',
      armorGroup: 0,
      offsetX: -40,
      offsetY: 20,
      liveSpriteId: 'boss_c2_tread_armor_l',
      wreckedSpriteId: 'boss_c2_turret_wreck_1',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_c2_gantry_tread_r',
      armorGroup: 0,
      offsetX: 40,
      offsetY: 20,
      liveSpriteId: 'boss_c2_tread_armor_r',
      wreckedSpriteId: 'boss_c2_turret_wreck',
      aimsAtPlayer: false,
    },
  ],
  shadowParts: [{ spriteId: 'boss_c2_hull', offsetX: 0, offsetY: 0, alphaScale: 0.9 }],
  trackRuts: [
    { offsetX: -46, startOffsetY: 38, widthPx: 18, maxLengthPx: 180 },
    { offsetX: 46, startOffsetY: 38, widthPx: 18, maxLengthPx: 180 },
  ],
  arcSocketOffsets: [
    [-32, -16],
    [32, -16],
    [-40, 20],
    [40, 20],
  ],
  chainBlastPoints: makeChainBlastPoints(48, 36),
};

// Stage 3 — Emerald Multi-Turret Dreadnought Battleship (`boss_c3_battleship`, 148×104 logical / 296×208 2×)
export const BOSS_C3_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c3_battleship',
  sectorId: 'classic_s3',
  layer: 'ground',
  hullSpriteId: 'boss_c3_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c3_hulk_split',
  animatedLayers: [
    {
      frames: ['boss_c3_wake_0', 'boss_c3_wake_1'],
      offsetX: -72,
      offsetY: 4,
      mirrorX: false,
      tickShift: 2,
      placement: 'under_hull',
    },
    {
      frames: ['boss_c3_wake_0', 'boss_c3_wake_1'],
      offsetX: 72,
      offsetY: 4,
      mirrorX: true,
      tickShift: 2,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: ['boss_c3_hull_scar_1', 'boss_c3_hull_scar_2', 'boss_c3_hull_scar_3'],
      offsetX: -24,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c3_hull_scar_1', 'boss_c3_hull_scar_2', 'boss_c3_hull_scar_3'],
      offsetX: 24,
      offsetY: 0,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c3_battleship_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 4,
      lockedSpriteId: 'boss_c3_core_locked',
      baySpriteId: 'boss_c3_core_bay',
      exposedSpriteId: 'boss_c3_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c3_shutter_left',
        rightSpriteId: 'boss_c3_shutter_right',
        pocketHalfWPx: 12,
        maxVisibleH2x: 44,
        retractFactor: 0.78,
      },
      coreLightRgb: [0.28, 0.9, 1.0],
      coreLightRadius2x: 124,
      coreLightIntensity: 0.44,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c3_battleship_flak_fl',
      armorGroup: 0,
      offsetX: -48,
      offsetY: 26,
      liveSpriteId: 'boss_c3_flak_l',
      wreckedSpriteId: 'boss_c3_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c3_battleship_flak_fr',
      armorGroup: 0,
      offsetX: 48,
      offsetY: 26,
      liveSpriteId: 'boss_c3_flak_r',
      wreckedSpriteId: 'boss_c3_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c3_battleship_flak_rl',
      armorGroup: 0,
      offsetX: -48,
      offsetY: -26,
      liveSpriteId: 'boss_c3_flak_l',
      wreckedSpriteId: 'boss_c3_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c3_battleship_flak_rr',
      armorGroup: 0,
      offsetX: 48,
      offsetY: -26,
      liveSpriteId: 'boss_c3_flak_r',
      wreckedSpriteId: 'boss_c3_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c3_battleship_hatch',
      armorGroup: 1,
      offsetX: 0,
      offsetY: -24,
      liveSpriteId: 'boss_c3_hatch',
      wreckedSpriteId: 'boss_c3_turret_wreck',
      aimsAtPlayer: false,
    },
  ],
  shadowParts: [{ spriteId: 'boss_c3_hull', offsetX: 0, offsetY: 0, alphaScale: 0.85 }],
  trackRuts: [],
  arcSocketOffsets: [
    [-48, 26],
    [48, 26],
    [-48, -26],
    [48, -26],
    [0, -24],
  ],
  chainBlastPoints: makeChainBlastPoints(64, 44),
};

// Stage 4 — Domed Olive-Brown Rail Cannon Fortress (`boss_c4_rail_dome`, 108×92 logical / 216×184 2×)
export const BOSS_C4_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c4_rail_dome',
  sectorId: 'classic_s4',
  layer: 'ground',
  hullSpriteId: 'boss_c4_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c4_hulk_split',
  animatedLayers: [
    {
      frames: ['boss_c4_bogie_0', 'boss_c4_bogie_1'],
      offsetX: -48,
      offsetY: 2,
      mirrorX: false,
      tickShift: 2,
      placement: 'under_hull',
    },
    {
      frames: ['boss_c4_bogie_0', 'boss_c4_bogie_1'],
      offsetX: 48,
      offsetY: 2,
      mirrorX: true,
      tickShift: 2,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: ['boss_c4_hull_scar_1', 'boss_c4_hull_scar_2', 'boss_c4_hull_scar_3'],
      offsetX: -19,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c4_hull_scar_1', 'boss_c4_hull_scar_2', 'boss_c4_hull_scar_3'],
      offsetX: 19,
      offsetY: 0,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c4_rail_dome_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: -2,
      lockedSpriteId: 'boss_c4_core_locked',
      baySpriteId: 'boss_c4_core_bay',
      exposedSpriteId: 'boss_c4_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c4_shutter_left',
        rightSpriteId: 'boss_c4_shutter_right',
        pocketHalfWPx: 13,
        maxVisibleH2x: 50,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.54, 0.16],
      coreLightRadius2x: 114,
      coreLightIntensity: 0.44,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c4_rail_dome_armor_l',
      armorGroup: 0,
      offsetX: -34,
      offsetY: -14,
      liveSpriteId: 'boss_c4_armor_l',
      wreckedSpriteId: 'boss_c4_turret_wreck',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_c4_rail_dome_armor_r',
      armorGroup: 0,
      offsetX: 34,
      offsetY: -14,
      liveSpriteId: 'boss_c4_armor_r',
      wreckedSpriteId: 'boss_c4_turret_wreck_1',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_c4_rail_dome_cannon_l',
      armorGroup: 0,
      offsetX: -26,
      offsetY: 24,
      liveSpriteId: 'boss_c4_cannon_l',
      wreckedSpriteId: 'boss_c4_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c4_rail_dome_cannon_r',
      armorGroup: 0,
      offsetX: 26,
      offsetY: 24,
      liveSpriteId: 'boss_c4_cannon_r',
      wreckedSpriteId: 'boss_c4_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [{ spriteId: 'boss_c4_hull', offsetX: 0, offsetY: 0, alphaScale: 0.9 }],
  trackRuts: [],
  arcSocketOffsets: [
    [-34, -14],
    [34, -14],
    [-26, 24],
    [26, 24],
  ],
  chainBlastPoints: makeChainBlastPoints(46, 38),
};

// Stage 5 — Silver-Periwinkle Angular Hover-Tank w/ Sliding Pods (`boss_c5_hover_tank`, 104×84 logical / 208×168 2×)
export const BOSS_C5_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c5_hover_tank',
  sectorId: 'classic_s5',
  layer: 'ground',
  hullSpriteId: 'boss_c5_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c5_hulk_split',
  animatedLayers: [
    {
      frames: ['boss_c5_thruster_0', 'boss_c5_thruster_1'],
      offsetX: -24,
      offsetY: 40,
      mirrorX: false,
      tickShift: 1,
      placement: 'under_hull',
    },
    {
      frames: ['boss_c5_thruster_0', 'boss_c5_thruster_1'],
      offsetX: 24,
      offsetY: 40,
      mirrorX: true,
      tickShift: 1,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: ['boss_c5_hull_scar_1', 'boss_c5_hull_scar_2', 'boss_c5_hull_scar_3'],
      offsetX: -19,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c5_hull_scar_1', 'boss_c5_hull_scar_2', 'boss_c5_hull_scar_3'],
      offsetX: 19,
      offsetY: 0,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c5_hover_tank_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 2,
      lockedSpriteId: 'boss_c5_core_locked',
      baySpriteId: 'boss_c5_core_bay',
      exposedSpriteId: 'boss_c5_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c5_shutter_left',
        rightSpriteId: 'boss_c5_shutter_right',
        pocketHalfWPx: 12,
        maxVisibleH2x: 48,
        retractFactor: 0.78,
      },
      coreLightRgb: [0.32, 0.72, 1.0],
      coreLightRadius2x: 112,
      coreLightIntensity: 0.44,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c5_hover_tank_pod_l',
      armorGroup: 0,
      offsetX: -28,
      offsetY: 4,
      liveSpriteId: 'boss_c5_pod_l',
      wreckedSpriteId: 'boss_c5_turret_wreck',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_c5_hover_tank_pod_r',
      armorGroup: 0,
      offsetX: 28,
      offsetY: 4,
      liveSpriteId: 'boss_c5_pod_r',
      wreckedSpriteId: 'boss_c5_turret_wreck_1',
      aimsAtPlayer: false,
    },
  ],
  shadowParts: [{ spriteId: 'boss_c5_hull', offsetX: 0, offsetY: 0, alphaScale: 0.88 }],
  trackRuts: [],
  arcSocketOffsets: [
    [-28, 4],
    [28, 4],
    [0, 2],
  ],
  chainBlastPoints: makeChainBlastPoints(44, 34),
};

// Stage 6 — Playfield-Wide Airborne Flying-Wing Super-Bomber (`boss_c6_super_bomber`, 224×96 logical / 448×192 2×)
export const BOSS_C6_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c6_super_bomber',
  sectorId: 'classic_s6',
  layer: 'air',
  hullSpriteId: 'boss_c6_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c6_hulk_split',
  animatedLayers: [
    {
      frames: ['boss_c6_thruster_0', 'boss_c6_thruster_1'],
      offsetX: -64,
      offsetY: -34,
      mirrorX: false,
      tickShift: 1,
      placement: 'under_hull',
    },
    {
      frames: ['boss_c6_thruster_0', 'boss_c6_thruster_1'],
      offsetX: 64,
      offsetY: -34,
      mirrorX: true,
      tickShift: 1,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: ['boss_c6_hull_scar_1', 'boss_c6_hull_scar_2', 'boss_c6_hull_scar_3'],
      offsetX: -34,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c6_hull_scar_1', 'boss_c6_hull_scar_2', 'boss_c6_hull_scar_3'],
      offsetX: 34,
      offsetY: 0,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c6_super_bomber_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 6,
      lockedSpriteId: 'boss_c6_core_locked',
      baySpriteId: 'boss_c6_core_bay',
      exposedSpriteId: 'boss_c6_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c6_shutter_left',
        rightSpriteId: 'boss_c6_shutter_right',
        pocketHalfWPx: 11,
        maxVisibleH2x: 40,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.62, 0.18],
      coreLightRadius2x: 124,
      coreLightIntensity: 0.44,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c6_super_bomber_wing_fl',
      armorGroup: 0,
      offsetX: -74,
      offsetY: 14,
      liveSpriteId: 'boss_c6_wing_gun_f',
      wreckedSpriteId: 'boss_c6_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c6_super_bomber_wing_fr',
      armorGroup: 0,
      offsetX: 74,
      offsetY: 14,
      liveSpriteId: 'boss_c6_wing_gun_f',
      wreckedSpriteId: 'boss_c6_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c6_super_bomber_wing_rl',
      armorGroup: 0,
      offsetX: -42,
      offsetY: -16,
      liveSpriteId: 'boss_c6_wing_gun_r',
      wreckedSpriteId: 'boss_c6_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c6_super_bomber_wing_rr',
      armorGroup: 0,
      offsetX: 42,
      offsetY: -16,
      liveSpriteId: 'boss_c6_wing_gun_r',
      wreckedSpriteId: 'boss_c6_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [{ spriteId: 'boss_c6_hull', offsetX: 0, offsetY: 0, alphaScale: 0.84 }],
  trackRuts: [],
  arcSocketOffsets: [
    [-74, 14],
    [74, 14],
    [-42, -16],
    [42, -16],
  ],
  chainBlastPoints: makeChainBlastPoints(96, 36),
};

// Stage 7 — Silver-and-Gold Heavy Bomber Command Wing Trio (`boss_c7_bomber_trio`, 164×92 logical / 328×184 2×)
export const BOSS_C7_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c7_bomber_trio',
  sectorId: 'classic_s7',
  layer: 'air',
  hullSpriteId: 'boss_c7_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c7_hulk_split',
  animatedLayers: [
    {
      frames: ['boss_c7_thruster_0', 'boss_c7_thruster_1'],
      offsetX: -24,
      offsetY: -18,
      mirrorX: false,
      tickShift: 1,
      placement: 'under_hull',
    },
    {
      frames: ['boss_c7_thruster_0', 'boss_c7_thruster_1'],
      offsetX: 24,
      offsetY: -18,
      mirrorX: true,
      tickShift: 1,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: ['boss_c7_hull_scar_1', 'boss_c7_hull_scar_2', 'boss_c7_hull_scar_3'],
      offsetX: -25,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c7_hull_scar_1', 'boss_c7_hull_scar_2', 'boss_c7_hull_scar_3'],
      offsetX: 25,
      offsetY: 0,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c7_bomber_trio_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 4,
      lockedSpriteId: 'boss_c7_core_locked',
      baySpriteId: 'boss_c7_core_bay',
      exposedSpriteId: 'boss_c7_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c7_shutter_left',
        rightSpriteId: 'boss_c7_shutter_right',
        pocketHalfWPx: 11,
        maxVisibleH2x: 40,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.82, 0.28],
      coreLightRadius2x: 120,
      coreLightIntensity: 0.44,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c7_bomber_trio_wing_l',
      armorGroup: 0,
      offsetX: -58,
      offsetY: -10,
      liveSpriteId: 'boss_c7_wing_l',
      wreckedSpriteId: 'boss_c7_turret_wreck',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_c7_bomber_trio_wing_r',
      armorGroup: 0,
      offsetX: 58,
      offsetY: -10,
      liveSpriteId: 'boss_c7_wing_r',
      wreckedSpriteId: 'boss_c7_turret_wreck_1',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_c7_bomber_trio_turret_l',
      armorGroup: 0,
      offsetX: -24,
      offsetY: 22,
      liveSpriteId: 'boss_c7_turret_l',
      wreckedSpriteId: 'boss_c7_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c7_bomber_trio_turret_r',
      armorGroup: 0,
      offsetX: 24,
      offsetY: 22,
      liveSpriteId: 'boss_c7_turret_r',
      wreckedSpriteId: 'boss_c7_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [{ spriteId: 'boss_c7_hull', offsetX: 0, offsetY: 0, alphaScale: 0.84 }],
  trackRuts: [],
  arcSocketOffsets: [
    [-58, -10],
    [58, -10],
    [-24, 22],
    [24, 22],
  ],
  chainBlastPoints: makeChainBlastPoints(72, 36),
};

// Stage 8 — Maroon & Charcoal Twin-Runway Supercarrier (`boss_c8_carrier`, 168×108 logical / 336×216 2×)
export const BOSS_C8_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c8_carrier',
  sectorId: 'classic_s8',
  layer: 'ground',
  hullSpriteId: 'boss_c8_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c8_hulk_split',
  animatedLayers: [
    {
      frames: ['boss_c8_wake_0', 'boss_c8_wake_1'],
      offsetX: -82,
      offsetY: 2,
      mirrorX: false,
      tickShift: 2,
      placement: 'under_hull',
    },
    {
      frames: ['boss_c8_wake_0', 'boss_c8_wake_1'],
      offsetX: 82,
      offsetY: 2,
      mirrorX: true,
      tickShift: 2,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: ['boss_c8_hull_scar_1', 'boss_c8_hull_scar_2', 'boss_c8_hull_scar_3'],
      offsetX: -26,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c8_hull_scar_1', 'boss_c8_hull_scar_2', 'boss_c8_hull_scar_3'],
      offsetX: 26,
      offsetY: 0,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c8_carrier_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 0,
      lockedSpriteId: 'boss_c8_core_locked',
      baySpriteId: 'boss_c8_core_bay',
      exposedSpriteId: 'boss_c8_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c8_shutter_left',
        rightSpriteId: 'boss_c8_shutter_right',
        pocketHalfWPx: 13,
        maxVisibleH2x: 48,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.58, 0.16],
      coreLightRadius2x: 126,
      coreLightIntensity: 0.46,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c8_carrier_hatch_fl',
      armorGroup: 0,
      offsetX: -46,
      offsetY: 26,
      liveSpriteId: 'boss_c8_hatch_l',
      wreckedSpriteId: 'boss_c8_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c8_carrier_hatch_fr',
      armorGroup: 0,
      offsetX: 46,
      offsetY: 26,
      liveSpriteId: 'boss_c8_hatch_r',
      wreckedSpriteId: 'boss_c8_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c8_carrier_hatch_rl',
      armorGroup: 0,
      offsetX: -46,
      offsetY: -26,
      liveSpriteId: 'boss_c8_hatch_l',
      wreckedSpriteId: 'boss_c8_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c8_carrier_hatch_rr',
      armorGroup: 0,
      offsetX: 46,
      offsetY: -26,
      liveSpriteId: 'boss_c8_hatch_r',
      wreckedSpriteId: 'boss_c8_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [{ spriteId: 'boss_c8_hull', offsetX: 0, offsetY: 0, alphaScale: 0.86 }],
  trackRuts: [],
  arcSocketOffsets: [
    [-46, 26],
    [46, 26],
    [-46, -26],
    [46, -26],
  ],
  chainBlastPoints: makeChainBlastPoints(72, 46),
  turretShutterCue: {
    minPhaseIndex: 0,
    closedTint: 0x6f757c,
    ventColor: V03_LIVING.steamMid,
    steamJetLengthPx: 18,
  },
};

// Stage 9 — Crimson & Emerald Ice-Hovercraft Command Trio (`boss_c9_hovercraft_trio`, 128×92 logical / 256×184 2×)
export const BOSS_C9_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c9_hovercraft_trio',
  sectorId: 'classic_s9',
  layer: 'ground',
  hullSpriteId: 'boss_c9_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c9_hulk_split',
  animatedLayers: [
    {
      frames: ['boss_c9_wake_0', 'boss_c9_wake_1'],
      offsetX: -40,
      offsetY: 2,
      mirrorX: false,
      tickShift: 1,
      placement: 'under_hull',
    },
    {
      frames: ['boss_c9_wake_0', 'boss_c9_wake_1'],
      offsetX: 40,
      offsetY: 2,
      mirrorX: true,
      tickShift: 1,
      placement: 'under_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: ['boss_c9_hull_scar_1', 'boss_c9_hull_scar_2', 'boss_c9_hull_scar_3'],
      offsetX: -22,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c9_hull_scar_1', 'boss_c9_hull_scar_2', 'boss_c9_hull_scar_3'],
      offsetX: 22,
      offsetY: 0,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c9_hovercraft_trio_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 2,
      lockedSpriteId: 'boss_c9_core_locked',
      baySpriteId: 'boss_c9_core_bay',
      exposedSpriteId: 'boss_c9_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c9_shutter_left',
        rightSpriteId: 'boss_c9_shutter_right',
        pocketHalfWPx: 12,
        maxVisibleH2x: 48,
        retractFactor: 0.78,
      },
      coreLightRgb: [1.0, 0.68, 0.2],
      coreLightRadius2x: 122,
      coreLightIntensity: 0.46,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c9_hovercraft_trio_escort_l',
      armorGroup: 0,
      offsetX: -50,
      offsetY: 16,
      liveSpriteId: 'boss_c9_escort_l',
      wreckedSpriteId: 'boss_c9_turret_wreck',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_c9_hovercraft_trio_escort_r',
      armorGroup: 0,
      offsetX: 50,
      offsetY: 16,
      liveSpriteId: 'boss_c9_escort_r',
      wreckedSpriteId: 'boss_c9_turret_wreck_1',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_c9_hovercraft_trio_gun_l',
      armorGroup: 0,
      offsetX: -26,
      offsetY: -22,
      liveSpriteId: 'boss_c9_gun_l',
      wreckedSpriteId: 'boss_c9_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c9_hovercraft_trio_gun_r',
      armorGroup: 0,
      offsetX: 26,
      offsetY: -22,
      liveSpriteId: 'boss_c9_gun_r',
      wreckedSpriteId: 'boss_c9_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [{ spriteId: 'boss_c9_hull', offsetX: 0, offsetY: 0, alphaScale: 0.88 }],
  trackRuts: [],
  arcSocketOffsets: [
    [-50, 16],
    [50, 16],
    [-26, -22],
    [26, -22],
  ],
  chainBlastPoints: makeChainBlastPoints(56, 38),
};

// Stage 10 — Gunmetal & Crimson Citadel Juggernaut Mega-Fortress (`boss_c10_mega_fortress`, 180×116 logical / 360×232 2×)
export const BOSS_C10_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c10_mega_fortress',
  sectorId: 'classic_s10',
  layer: 'ground',
  hullSpriteId: 'boss_c10_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c10_hulk_split',
  animatedLayers: [
    {
      frames: ['boss_c10_thruster_0', 'boss_c10_thruster_1'],
      offsetX: 0,
      offsetY: -20,
      mirrorX: false,
      tickShift: 1,
      placement: 'over_hull',
    },
  ],
  scarLayers: [
    {
      tierSprites: ['boss_c10_hull_scar_1', 'boss_c10_hull_scar_2', 'boss_c10_hull_scar_3'],
      offsetX: -27,
      offsetY: 0,
      mirrorX: false,
    },
    {
      tierSprites: ['boss_c10_hull_scar_1', 'boss_c10_hull_scar_2', 'boss_c10_hull_scar_3'],
      offsetX: 27,
      offsetY: 0,
      mirrorX: true,
    },
  ],
  cores: [
    {
      corePartId: 'boss_c10_mega_fortress_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 18,
      lockedSpriteId: 'boss_c10_core_locked',
      baySpriteId: 'boss_c10_core_bay',
      exposedSpriteId: 'boss_c10_core_exposed',
      shutter: {
        leftSpriteId: 'boss_c10_shutter_left',
        rightSpriteId: 'boss_c10_shutter_right',
        pocketHalfWPx: 13,
        maxVisibleH2x: 48,
        retractFactor: 0.78,
      },
      coreLightRgb: [0.36, 0.96, 0.48],
      coreLightRadius2x: 136,
      coreLightIntensity: 0.5,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_c10_mega_fortress_quad',
      armorGroup: 1,
      offsetX: 0,
      offsetY: -20,
      liveSpriteId: 'boss_c10_quad',
      wreckedSpriteId: 'boss_c10_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c10_mega_fortress_fl',
      armorGroup: 0,
      offsetX: -62,
      offsetY: 28,
      liveSpriteId: 'boss_c10_bastion_f',
      wreckedSpriteId: 'boss_c10_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c10_mega_fortress_fr',
      armorGroup: 0,
      offsetX: 62,
      offsetY: 28,
      liveSpriteId: 'boss_c10_bastion_f',
      wreckedSpriteId: 'boss_c10_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c10_mega_fortress_rl',
      armorGroup: 0,
      offsetX: -62,
      offsetY: -26,
      liveSpriteId: 'boss_c10_bastion_r',
      wreckedSpriteId: 'boss_c10_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c10_mega_fortress_rr',
      armorGroup: 0,
      offsetX: 62,
      offsetY: -26,
      liveSpriteId: 'boss_c10_bastion_r',
      wreckedSpriteId: 'boss_c10_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  shadowParts: [{ spriteId: 'boss_c10_hull', offsetX: 0, offsetY: 0, alphaScale: 0.9 }],
  trackRuts: [],
  arcSocketOffsets: [
    [0, -20],
    [-62, 28],
    [62, 28],
    [-62, -26],
    [62, -26],
  ],
  chainBlastPoints: makeChainBlastPoints(78, 48),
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

/** Register (or replace) a data-driven `BossVisualSpec`. */
export function registerBossVisualSpec(spec: BossVisualSpec): void {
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
