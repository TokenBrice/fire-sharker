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

export interface BossVisualSpec {
  readonly bossId: string;
  readonly sectorId: BiomeSectorId;
  /** `'ground'` renders on `L2a_GroundAndBoss`; `'air'` renders on `L3_AirBoss` (first child of `L3_AirUnits`). */
  readonly layer: AltitudeLayer;
  readonly hullSpriteId: SpriteId;
  readonly hullOffsetX: number;
  readonly hullOffsetY: number;
  /** Split blackened hulk sprite revealed during ticks `82..119` of the defeat sequence. */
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
};

// ─────────────────────────────────────────────────────────────────────────────
// Registry API (extensible by Wave 3B/4B S2–S6 bosses & unit tests)
// ─────────────────────────────────────────────────────────────────────────────

const BOSS_VISUAL_REGISTRY = new Map<string, BossVisualSpec>([
  [BOSS_S1_VISUAL_SPEC.bossId, BOSS_S1_VISUAL_SPEC],
]);

/** Register (or replace) a data-driven `BossVisualSpec`. */
export function registerBossVisualSpec(spec: BossVisualSpec): void {
  BOSS_VISUAL_REGISTRY.set(spec.bossId, spec);
}

/** Unregister a custom `BossVisualSpec` (primarily for test cleanup; restores S1 if removed). */
export function unregisterBossVisualSpec(bossId: string): void {
  if (bossId === BOSS_S1_VISUAL_SPEC.bossId) {
    BOSS_VISUAL_REGISTRY.set(BOSS_S1_VISUAL_SPEC.bossId, BOSS_S1_VISUAL_SPEC);
    return;
  }
  BOSS_VISUAL_REGISTRY.delete(bossId);
}

/** Look up the `BossVisualSpec` for a boss ID, or `null` if unregistered. */
export function getBossVisualSpec(bossId: string | null | undefined): BossVisualSpec | null {
  if (!bossId) return null;
  return BOSS_VISUAL_REGISTRY.get(bossId) ?? null;
}

/** Look up the `BossVisualSpec` associated with a campaign sector ID (used during `prepareSector`). */
export function getBossVisualSpecForSector(sectorId: BiomeSectorId | (string & {})): BossVisualSpec | null {
  for (const spec of BOSS_VISUAL_REGISTRY.values()) {
    if (spec.sectorId === sectorId) return spec;
  }
  return null;
}

/** List all registered boss visual IDs. */
export function getRegisteredBossVisualIds(): readonly string[] {
  return [...BOSS_VISUAL_REGISTRY.keys()];
}
