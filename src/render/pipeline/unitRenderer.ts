/**
 * Unit passes on L2/L3: enemies, freight train, contrails, player planes, Wing-Pod poses and the takeoff overpass.
 */
import { Texture } from 'pixi.js';
import { RENDER_SCALE } from '@content/display';
import { ENEMIES } from '@content/enemies';
import { PLANE_HULLS } from '@content/planeHulls';
import { CONTENT_REGISTRY } from '@content/registry';
import { SYS_FLAG } from '@content/systemModules';
import { type SectorTakeoffIntroDef, type WeaponId, resolveSectorDef } from '@content/types';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { FX_SCALE } from '@sim/constants';
import { type PilotStatsView, hasSystemFlag } from '@sim/state/pilotStats';
import type { EnemySlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import type { BossOverlayLayer } from '../bossVisuals';
import { type V8C1Sprite, V8_C1_ENEMY_ID, v8C1Overlay } from '../bossVisualsClassic/c1MiniBoss';
import { drawSubmergedRippleCue } from '../hazardCues';
import { CONTRAIL_DRIFT_PX, shutterBunkerPose } from '../livingWorld';
import { HUD, PLAYFIELD_H, V03_LIVING } from '../palette';
import type { V8EnemyPartRead } from '../simGeometry';
import type { SpriteAtlas } from '../sprites/atlas';
import {
  V8_AFTERBURNER_IDS, V8_BOW_WAKE_IDS, V8_STERN_WAKE_IDS, V8_WASP_POD_IDS, V8_WASP_POD_MUZZLE_IDS, V8_WING_POD_IDS,
} from '../sprites/bakery/v8Fx';
import {
  type BankIdx, PLANE_PROPULSION, PLANE_WING_POD_SOCKETS, bankSideScale, planeBankMask, planeSpriteId,
} from '../sprites/bakery/weaponPlanes';
import type { SpriteId } from '../sprites/proceduralBakery';
import { V7_JET_EXHAUST, v7JetExhaustFrame } from '../sprites/v7PlanesJets';
import { V8_UNIT_RIGS, v8DirIndex, v8Frame } from '../sprites/v8Packs';
import { type JetAttachments, v8JetAttachments, v8PlaneRig } from '../sprites/v8PlaneRigs';
import { worldYToScreenY } from '../terrain/sectorTerrainField';
import { WASP_MUZZLE_DY } from '../v8BeamSeeker';
import { ORDNANCE_OUTLINE_OFFSETS, ROTATING_ENEMIES, RUNTIME_COLORS, VfxSystem } from '../vfx';
import {
  AIR_SHADOW_ALPHA, AIR_SHADOW_OFFSET_X, AIR_SHADOW_OFFSET_Y, CONTACT_SHADOW_OFFSET_X, CONTACT_SHADOW_OFFSET_Y,
  DESERT_BUNKER_POSES, ENEMY_SPLIT_TURRETS, ENEMY_SPRITES, MISSING_SPRITE_PLACEHOLDER_ID, QUARTER_TURN, TWO_PI,
  enemyBank, enemyPropFrame, faceVelocity, fx, interpEnemyX, interpEnemyY, interpScrollPx, isDrawnPilot, nearestPlayer,
  pilotPoses, positionAlpha, quantize16, resolveAvailableEnemySprite, resolveSubsurfaceCueMode,
} from './renderHelpers';
import {
  type SpritePool, clearGraphicsIfNonEmpty, flashTexture, gfxFill, overlayFlash, place, placeDir, placeShadow,
  safeAtlasEntry, shadowTexture, spritePixelScale, warnMissingSpriteOnce,
} from './spritePool';
import type { PixiRenderer } from '../renderer';

// Reusable hot-path stroke/fill styles & Graphics helpers (zero per-frame GC allocations)
const POD_LINK_STROKE = { width: RENDER_SCALE, color: 0, alpha: 0.2 };
const POD_CHEVRON_STROKE = { width: 1.5 * RENDER_SCALE, color: 0, alpha: 0.68 };

/** Resolve live stance and shutter frames only when the stage pack supplies them. */
export function enemyStateSprite(
  atlas: Pick<SpriteAtlas, 'has'>,
  en: Readonly<EnemySlot>,
  tick: number,
  enemies?: readonly EnemySlot[],
): SpriteId {
  const base = ENEMY_SPRITES[en.enemyId ?? ''] ?? 'enemy_tank_light';
  let variant: SpriteId | undefined;
  switch (en.enemyId) {
    case 'enemy_slag_burrower':
      if (en.submergedState === 2) variant = 'v8u_s7_slag_burrower_emerge';
      break;
    case 'enemy_slag_valve':
      if (en.maxHpSub > 0 && en.hpSub * 2 <= en.maxHpSub) variant = 'v8u_s7_slag_valve_open';
      break;
    case 'enemy_arc_link_pylon':
      if (en.linkPartnerEnemyUid >= 0) variant = 'v8u_s8_arc_link_pylon_charged';
      break;
    case 'enemy_aegis_rig_projector':
      if (!enemies) break;
      for (let i = 0; i < enemies.length; i++) {
        const ally = enemies[i]!;
        if (ally.active && ally.shieldedByUid === en.uid) {
          variant = 'v8u_s8_aegis_rig_projector_active';
          break;
        }
      }
      break;
    case 'enemy_abyssal_sub':
      if (en.submergedState === 2) variant = 'v8u_s8_abyssal_sub_surface';
      else if (en.submergedState === 1) variant = 'v8u_s8_abyssal_sub_submerged';
      break;
    case 'enemy_hydro_carrier':
      if (en.submergedState === 1) variant = 'v8u_s8_hydro_carrier_submerged';
      break;
    case 'enemy_bastille_drone':
      if (en.stanceTicks <= 0) variant = 'v8u_s9_bastille_drone_unlocked';
      break;
    case 'enemy_rail_hound':
      if (Math.abs(en.vx) >= 64) variant = 'v8u_s9_rail_hound_hop';
      break;
    case 'enemy_sovereign_royal_guard':
      if (en.vx * en.vx + en.vy * en.vy >= 600 * 600) variant = 'v8u_s10_royal_guard_dash';
      break;
    case 'enemy_sovereign_catapult_silo':
      if (en.shutterOpen) variant = 'v8u_s10_catapult_silo_open';
      break;
    case 'enemy_deck_supercannon':
      if (en.shutterOpen) variant = 'v8u_s10_deck_supercannon_open';
      break;
    case 'enemy_caldera_phalanx':
      if (en.stanceTicks > 0) variant = 'v8u_s7_caldera_phalanx_open';
      break;
    case 'enemy_mirror_escort': {
      // One counter per stance. The spent mirror vents even if the stance timer is still running.
      const def = ENEMIES[en.enemyId];
      const spent = tick - en.lastReflectTick < (def.directionalArmor?.stanceHoldTicks ?? 30);
      if (en.stanceTicks > 0 && !spent) variant = 'v8u_s9_mirror_escort_reflect';
      else if (spent || (en.attackTimers[0] ?? 0) > def.attacks[0]!.firstShotDelayTicks) variant = 'v8u_s9_mirror_escort_vent';
      break;
    }
  }
  return variant && atlas.has(variant) ? variant : base;
}

/** Optional authored state overlay composited over an enemy's hull (e.g. S10 Triarchy Binder halo crest). */
export function enemyOverlaySprite(
  atlas: Pick<SpriteAtlas, 'has'>,
  en: Readonly<EnemySlot>,
): SpriteId | null {
  if (
    en.enemyId === 'enemy_triarchy_ace' &&
    (en.splinePathKey === 'custom:11' ||
      en.splinePathKey === 'triarchy_binder' ||
      (Math.abs(en.vx) >= 512 && Math.abs(en.vy) <= 256)) &&
    atlas.has('v8u_s10_triarchy_ace_binder_crest')
  ) {
    return 'v8u_s10_triarchy_ace_binder_crest';
  }
  return null;
}

/** Sea surface vessels that emit animated V-shaped bow/stern wake ripples. */
export const SEA_WAKE_ENEMIES: ReadonlySet<string> = new Set<string>([
  'enemy_gunboat',
  'enemy_destroyer',
  'enemy_sea_convoy',
  'enemy_abyssal_sub',
  'enemy_hydro_carrier',
]);

/** Victory/takeoff tail afterburner socket for prop planes (just aft of each plane's tail, logical px). */
const PROP_TAIL_JET_OFFSETS: Readonly<Record<WeaponId, readonly (readonly [number, number])[]>> = Object.freeze(
  Object.fromEntries(
    WEAPON_PLANE_ORDER.map((w) => [w, Object.freeze([Object.freeze([0, (PLANE_HULLS[w].size2x[1] >> 2) - 1] as const)])]),
  ) as Record<WeaponId, readonly (readonly [number, number])[]>,
);

// Last, mask the overlapping mint silhouettes under a translucent hull to preserve its livery.
const PILOT_RIM_OFFSETS = [...ORDNANCE_OUTLINE_OFFSETS, [0, 0]] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Ship wingtip power lights (L3, zero L4 coverage cost)
// ─────────────────────────────────────────────────────────────────────────────

export interface WingtipPip {
  /** Offset from the ship sprite anchor (playfield px, integer). */
  readonly dx: number;
  readonly dy: number;
  /** Pip width in px (Lv 4 gold wing lights are 2 px wide). */
  readonly w: 1 | 2;
  readonly gold: boolean;
}

interface BankWingPipRow {
  /** Left tip pip `dx` (logical px); right tip rightmost logical px (`tipR` shifts left by `w - 1` for Lv 4). */
  readonly tipL: number;
  readonly tipR: number;
  readonly innerL: number;
  readonly innerR: number;
}

interface PlaneWingPipSpec {
  readonly dy: number;
  readonly banks: Readonly<Record<BankIdx, BankWingPipRow>>;
}

const EMPTY_WINGTIP_PIPS: readonly WingtipPip[] = Object.freeze([]);
const BANK_INDICES: readonly BankIdx[] = [-2, -1, 0, 1, 2];

/** True when the full native 2×2 block of logical pixel `(lx, ly)` is opaque hull on a centre-anchored plane mask. */
function planeMaskSolid(mask: ReturnType<typeof planeBankMask>, lx: number, ly: number, w = 1): boolean {
  const cx = mask.w >> 1;
  const cy = mask.h >> 1;
  for (let k = 0; k < w; k++) {
    const x0 = cx + (lx + k) * 2;
    const y0 = cy + ly * 2;
    if (x0 < 0 || y0 < 0 || x0 + 1 >= mask.w || y0 + 1 >= mask.h) return false;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        if (mask.data[(y0 + dy) * mask.w + x0 + dx] !== 1) return false;
      }
    }
  }
  return true;
}

/**
 * Derive per-plane, per-bank wing pip rows straight from the `PLANE_HULLS` bank masks: the pip row is
 * the widest fully-opaque logical wing row, tips sit on its outermost 2-px-solid columns and inner pips
 * halfway in (clear of `PLANE_WING_POD_SOCKETS` when the pod shares the row), so every native 2×2 pixel
 * of every Lv 2–6 pip lands on opaque hull art across all 5 banks.
 */
function derivePlaneWingPipSpec(weaponId: WeaponId): PlaneWingPipSpec {
  const hull = PLANE_HULLS[weaponId];
  const b0 = planeBankMask(weaponId, 0);
  const halfH = (hull.size2x[1] >> 2) - 1;
  let bestDy = 0;
  let bestSpan = -1;
  for (let ly = -halfH; ly <= halfH; ly++) {
    let l = 0;
    while (planeMaskSolid(b0, l - 1, ly, 2)) l--;
    let r = -1;
    while (planeMaskSolid(b0, r + 1, ly, 2)) r++;
    const span = r - l;
    if (span > bestSpan) {
      bestSpan = span;
      bestDy = ly;
    }
  }
  const pod = PLANE_WING_POD_SOCKETS[weaponId][1];
  const podShareRow = Math.abs(pod[1] - bestDy) < 2;
  const banks = {} as Record<BankIdx, BankWingPipRow>;
  for (const bank of BANK_INDICES) {
    const m = planeBankMask(weaponId, bank);
    let tipL = 0;
    while (planeMaskSolid(m, tipL - 1, bestDy, 2)) tipL--;
    // The hard-right Lancer frame cuts one pixel inside the analytic port wing.
    if (weaponId === 'wpn_beam' && bank === 2) tipL++;
    let tipR = -1;
    while (planeMaskSolid(m, tipR, bestDy, 2)) tipR++;
    const podL = Math.round(-Math.abs(pod[0]) * bankSideScale(-1, bank));
    const podR = Math.round(Math.abs(pod[0]) * bankSideScale(1, bank));
    const pickInner = (tip: number, side: -1 | 1, podX: number): number => {
      // Narrow wing rows (Volt Wasp) have no room for a separate inner light: stack it on the tip.
      if (tipR - tipL < 8) return tip;
      const target = Math.round(tip * 0.5);
      for (let d = 0; d <= Math.abs(tip); d++) {
        for (const c of [target + d, target - d]) {
          if (side < 0 ? c <= tip + 1 || c > -1 : c >= tip - 1 || c < 1) continue;
          if (podShareRow && Math.abs(c - podX) <= 1) continue;
          if (planeMaskSolid(m, side < 0 ? c : c - 1, bestDy, 2)) return c;
        }
      }
      return side < 0 ? Math.min(-1, tip + 1) : Math.max(1, tip - 1);
    };
    banks[bank] = { tipL, tipR, innerL: pickInner(tipL, -1, podL), innerR: pickInner(tipR, 1, podR) };
  }
  return { dy: bestDy, banks };
}

type WingtipPipBankTable = Readonly<Record<BankIdx, Readonly<Record<2 | 3 | 4 | 5 | 6, readonly WingtipPip[]>>>>;

function buildWingtipPipTable(): Readonly<Record<WeaponId, WingtipPipBankTable>> {
  const table = {} as Record<WeaponId, WingtipPipBankTable>;
  for (const weaponId of WEAPON_PLANE_ORDER) {
    const spec = derivePlaneWingPipSpec(weaponId);
    const perBank = {} as Record<BankIdx, Readonly<Record<2 | 3 | 4 | 5 | 6, readonly WingtipPip[]>>>;
    for (const bank of BANK_INDICES) {
      const row = spec.banks[bank];
      const lv2: readonly WingtipPip[] = Object.freeze([
        Object.freeze({ dx: row.tipL, dy: spec.dy, w: 1 as const, gold: false }),
        Object.freeze({ dx: row.tipR, dy: spec.dy, w: 1 as const, gold: false }),
      ]);
      const lv3: readonly WingtipPip[] = Object.freeze([
        Object.freeze({ dx: row.tipL, dy: spec.dy, w: 1 as const, gold: false }),
        Object.freeze({ dx: row.tipR, dy: spec.dy, w: 1 as const, gold: false }),
        Object.freeze({ dx: row.innerL, dy: spec.dy, w: 1 as const, gold: false }),
        Object.freeze({ dx: row.innerR, dy: spec.dy, w: 1 as const, gold: false }),
      ]);
      const lv4: readonly WingtipPip[] = Object.freeze([
        Object.freeze({ dx: row.tipL, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.tipR - 1, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.innerL, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.innerR - 1, dy: spec.dy, w: 2 as const, gold: true }),
      ]);
      const lv5: readonly WingtipPip[] = Object.freeze([
        Object.freeze({ dx: row.tipL, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.tipR - 1, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.innerL, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.innerR - 1, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: -1, dy: spec.dy - 2, w: 2 as const, gold: false }),
      ]);
      const lv6: readonly WingtipPip[] = Object.freeze([
        Object.freeze({ dx: row.tipL, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.tipR - 1, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.innerL, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: row.innerR - 1, dy: spec.dy, w: 2 as const, gold: true }),
        Object.freeze({ dx: -2, dy: spec.dy - 2, w: 1 as const, gold: true }),
        Object.freeze({ dx: 1, dy: spec.dy - 2, w: 1 as const, gold: true }),
      ]);
      perBank[bank] = Object.freeze({ 2: lv2, 3: lv3, 4: lv4, 5: lv5, 6: lv6 });
    }
    table[weaponId] = Object.freeze(perBank);
  }
  return Object.freeze(table);
}

/** Module-load precomputed per-plane wingtip pip lookup table (zero per-frame allocation). */
const WINGTIP_PIP_TABLE: Readonly<Record<WeaponId, WingtipPipBankTable>> = buildWingtipPipTable();

/**
 * Wingtip energy pips for a weapon level: Lv 1 none, Lv 2 two tip lights, Lv 3 four lights
 * (tips + inner), Lv 4 four 2 px gold wings, Lv 5 five luminous pips (4 gold + central overdrive),
 * Lv 6 six gold-tipped luminous pips. `bank`: negative = left wing low, positive = right wing low.
 */
export function wingtipPips(
  weaponLevel: number,
  bank: BankIdx = 0,
  weaponId: WeaponId = 'wpn_flamer',
): readonly WingtipPip[] {
  if (weaponLevel <= 1) return EMPTY_WINGTIP_PIPS;
  const tier: 2 | 3 | 4 | 5 | 6 =
    weaponLevel >= 6 ? 6 : weaponLevel === 5 ? 5 : weaponLevel === 4 ? 4 : weaponLevel === 3 ? 3 : 2;
  return WINGTIP_PIP_TABLE[weaponId][bank][tier];
}

/** Socketed wing weapon pod sprite for weapon levels Lv 2..6 (`null` at Lv 1). */
export function wingPodSpriteId(weaponLevel: number): SpriteId | null {
  if (weaponLevel < 2) return null;
  const podLv = Math.max(2, Math.min(6, Math.trunc(weaponLevel))) as 2 | 3 | 4 | 5 | 6;
  return V8_WING_POD_IDS[podLv];
}

/** Classic Stage 1 foreground hangar blast wall overpass bounds (logical px, cols 2..17, rows 0..2). */
export const TAKEOFF_OVERPASS_X = 27;
export const TAKEOFF_OVERPASS_Y = 312;
export const TAKEOFF_OVERPASS_W = 216;
export const TAKEOFF_OVERPASS_H = 48;
export const TAKEOFF_OVERPASS_MAX_SCROLL_PX = 72;
/** Player tarmac scale & tight landing-gear shadow offset before liftoff climb. */
export const TAKEOFF_TARMAC_SCALE = 0.76;
export const TAKEOFF_TARMAC_SHADOW_OFFSET_X = 2;
export const TAKEOFF_TARMAC_SHADOW_OFFSET_Y = 3;

export interface TakeoffVisualState {
  readonly inTakeoff: boolean;
  readonly climbT: number;
  readonly playerScale: number;
  readonly shadowOffsetX: number;
  readonly shadowOffsetY: number;
  readonly afterburnerScale: number;
  readonly afterburnerAlpha: number;
  readonly overpassVisible: boolean;
  readonly overpassY: number;
}

const IDLE_TAKEOFF_STATE: TakeoffVisualState = Object.freeze({
  inTakeoff: false,
  climbT: 1,
  playerScale: 1,
  shadowOffsetX: AIR_SHADOW_OFFSET_X,
  shadowOffsetY: AIR_SHADOW_OFFSET_Y,
  afterburnerScale: 1,
  afterburnerAlpha: 1,
  overpassVisible: false,
  overpassY: TAKEOFF_OVERPASS_Y,
});

/**
 * Pure headless computation of Stage 1 runway takeoff climb scale (`0.76× -> 1.00×`),
 * shadow separation (`(2, 3) -> (AIR_SHADOW_OFFSET_X, AIR_SHADOW_OFFSET_Y)`),
 * afterburner warm-up, and foreground hangar blast wall overpass position (`y = 312 + localScrollPx`).
 */
export function computeTakeoffVisualState(
  timeline: Readonly<
    Pick<
      WorldState['timeline'],
      'totalScrollPxFx' | 'sectorStartScrollPxFx' | 'takeoffTotalTicks' | 'takeoffTicksRemaining'
    >
  >,
  intro: SectorTakeoffIntroDef | undefined,
  localScrollPxOverride?: number,
): TakeoffVisualState {
  if (intro === undefined) return IDLE_TAKEOFF_STATE;
  const localScrollPx =
    localScrollPxOverride !== undefined
      ? localScrollPxOverride
      : fx(timeline.totalScrollPxFx - timeline.sectorStartScrollPxFx);
  const overpassVisible =
    localScrollPx >= -TAKEOFF_OVERPASS_H && localScrollPx < TAKEOFF_OVERPASS_MAX_SCROLL_PX;
  const overpassY = TAKEOFF_OVERPASS_Y + localScrollPx;
  if (timeline.takeoffTicksRemaining <= 0) {
    return {
      inTakeoff: false,
      climbT: 1,
      playerScale: 1,
      shadowOffsetX: AIR_SHADOW_OFFSET_X,
      shadowOffsetY: AIR_SHADOW_OFFSET_Y,
      afterburnerScale: 1,
      afterburnerAlpha: 1,
      overpassVisible,
      overpassY,
    };
  }
  const elapsed = timeline.takeoffTotalTicks - timeline.takeoffTicksRemaining;
  const climbSpan = Math.max(1, intro.liftoffEndTick - intro.liftoffStartTick);
  const rawT = (elapsed - intro.liftoffStartTick) / climbSpan;
  const climbT = rawT <= 0 ? 0 : rawT >= 1 ? 1 : rawT;
  return {
    inTakeoff: true,
    climbT,
    playerScale: TAKEOFF_TARMAC_SCALE + (1 - TAKEOFF_TARMAC_SCALE) * climbT,
    shadowOffsetX:
      TAKEOFF_TARMAC_SHADOW_OFFSET_X + (AIR_SHADOW_OFFSET_X - TAKEOFF_TARMAC_SHADOW_OFFSET_X) * climbT,
    shadowOffsetY:
      TAKEOFF_TARMAC_SHADOW_OFFSET_Y + (AIR_SHADOW_OFFSET_Y - TAKEOFF_TARMAC_SHADOW_OFFSET_Y) * climbT,
    afterburnerScale: 0.38 + 0.62 * climbT,
    afterburnerAlpha: 0.45 + 0.55 * climbT,
    overpassVisible,
    overpassY,
  };
}

/** Freight train car spacing (logical px) sized for 2× `train_loco` (32 logical H) + `train_flatcar_*` (28 logical H). */
const FREIGHT_LOCO_HALF_H = 16;
const FREIGHT_CAR_HALF_H = 14;
const FREIGHT_COUPLER_GAP = 3;
function freightCarWorldOffset(carIdx: number): number {
  if (carIdx <= 0) return 0;
  return FREIGHT_LOCO_HALF_H + FREIGHT_CAR_HALF_H + FREIGHT_COUPLER_GAP + (carIdx - 1) * (FREIGHT_CAR_HALF_H * 2 + FREIGHT_COUPLER_GAP);
}

export interface WingmanPodLayout {
  readonly kind: 'point_defense';
  readonly spriteId: SpriteId;
  /** Logical offsets `(dx, dy)` relative to the pilot's anchor. */
  readonly offsets: readonly (readonly [number, number])[];
}

const NO_WINGMAN_PODS: readonly WingmanPodLayout[] = Object.freeze([]);
/** The Point-Defense Drone System Module is the only live escort pod. */
const POINT_DEFENSE_PODS: readonly WingmanPodLayout[] = Object.freeze([
  { kind: 'point_defense', spriteId: 'drone_point_defense', offsets: [[0, 16]] },
]);

/**
 * Resolve the escort pod layouts for a v0.7 pilot: the `sys_tac_point_defense` System Module
 * (`SYS_FLAG.POINT_DEFENSE_DRONE`) mounts the `drone_point_defense` pod at `0,+16` (zero allocation).
 */
export function resolvePilotWingmanPods(p: Readonly<PilotStatsView>): readonly WingmanPodLayout[] {
  return hasSystemFlag(p, SYS_FLAG.POINT_DEFENSE_DRONE) ? POINT_DEFENSE_PODS : NO_WINGMAN_PODS;
}

/** Infantry squad trooper offsets (px) around the squad anchor. */
const INFANTRY_OFFSETS: readonly (readonly [number, number])[] = [
  [-5, 2],
  [5, 2],
  [0, -4],
];

// L2 / L3 enemies ──────────────────────────────────────────────────
export function drawEnemies(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
  clearGraphicsIfNonEmpty(ctx.subsurfaceGraphics);
  const gp = ctx.groundUnitPool;
  const gf = ctx.groundFlashPool;
  const ap = ctx.airUnitPool;
  const af = ctx.airFlashPool;
  const enemies = world.pools.enemies;
  const scrollSpeedFx = world.timeline.scrollSpeedFx;
  gp.begin();
  ap.begin();
  af.begin();
  // Pass 1: free enemies & parent carrier hulls (`parentEnemyUid < 0`)
  for (let i = 0; i < enemies.length; i++) {
    const en = enemies[i]!;
    if (!en.active || en.bossPartId !== null || en.enemyId === null || en.parentEnemyUid >= 0) continue;
    const ground = en.layer === 'ground';
    drawEnemy(ctx, world, en, alpha, scrollSpeedFx, atlas, ground, ground ? gp : ap, ground ? gf : af);
  }
  // Pass 2: linked mounted turrets (`parentEnemyUid >= 0`) strictly AFTER parent hulls so a turret
  // occupying a lower pool index never renders hidden underneath its carrier hull.
  for (let i = 0; i < enemies.length; i++) {
    const en = enemies[i]!;
    if (!en.active || en.bossPartId !== null || en.enemyId === null || en.parentEnemyUid < 0) continue;
    const ground = en.layer === 'ground';
    drawEnemy(ctx, world, en, alpha, scrollSpeedFx, atlas, ground, ground ? gp : ap, ground ? gf : af);
  }
  // Pass 3: 1–2 tick incandescent white death-silhouette flash for dying medium/large enemies before explosion
  {
    const scrollPx = ctx.scrollPxScratch;
    const peak = ctx.settings.reducedFlash ? 0.5 : 1.0;
    for (const df of ctx.vfx.deathFlashes) {
      if (!df.active) continue;
      const dy = df.groundAnchored ? VfxSystem.groundAnchoredY(df.y, df.scrollAtSpawnPx, scrollPx) : df.y;
      if (dy < -80 || dy > PLAYFIELD_H + 80) continue;
      const rawId: SpriteId = ENEMY_SPRITES[df.enemyId] ?? 'enemy_tank_light';
      const availId = resolveAvailableEnemySprite(atlas, rawId);
      if (availId === MISSING_SPRITE_PLACEHOLDER_ID && rawId !== MISSING_SPRITE_PLACEHOLDER_ID) {
        warnMissingSpriteOnce(ctx, rawId);
        continue;
      }
      const dirSet = ctx.v8Pack?.dirSets.get(availId);
      const targetId: SpriteId =
        dirSet !== undefined ? (`${dirSet.base}_d${v8Frame(v8DirIndex(dirSet.count, df.rotation))}` as SpriteId) : availId;
      const resolvedFlashId: SpriteId = atlas.has(targetId) ? targetId : availId;
      if (!atlas.has(resolvedFlashId)) continue;
      const tex = flashTexture(ctx, resolvedFlashId) ?? flashTexture(ctx, availId);
      if (!tex) continue;
      const entry = atlas.entry(resolvedFlashId);
      const sc = RENDER_SCALE / spritePixelScale(ctx, resolvedFlashId);
      const fPool = df.groundAnchored ? gf : af;
      const sp = fPool.next(tex);
      sp.anchor.set(entry.anchorX, entry.anchorY);
      sp.scale.set(sc, sc);
      sp.position.set(Math.round(df.x * RENDER_SCALE), Math.round(dy * RENDER_SCALE));
      sp.rotation = dirSet !== undefined ? 0 : df.rotation;
      sp.tint = 0xffffff;
      sp.alpha = peak * (df.ageTicks === 0 ? 1.0 : 0.78);
    }
  }
  gp.end();
  ap.end();
  af.end();
}

export function drawEnemy(
  ctx: PixiRenderer,
  world: Readonly<WorldState>,
  en: Readonly<EnemySlot>,
  timeAlpha: number,
  scrollSpeedFx: number,
  atlas: SpriteAtlas,
  ground: boolean,
  pool: SpritePool,
  flashPool: SpritePool,
): void {
  const enemyId = en.enemyId;
  if (enemyId === null) return;
  const enemyIdStr: string = enemyId;
  let id = enemyStateSprite(atlas, en, world.tick, world.pools.enemies);
  if (enemyIdStr === 'enemy_shutter_bunker' || enemyIdStr === 'enemy_desert_shutter_bunker') {
    const enemyDef = (ENEMIES as Readonly<Record<string, { readonly shutter?: unknown } | undefined>>)[enemyIdStr];
    const hasShutter = enemyDef?.shutter !== undefined || enemyIdStr === 'enemy_desert_shutter_bunker';
    const pose = shutterBunkerPose(en.attackTimers[0], en.shutterOpen, hasShutter);
    if (enemyIdStr === 'enemy_desert_shutter_bunker') {
      id = DESERT_BUNKER_POSES[pose];
    } else {
      id = pose === 'closed' ? 'enemy_bunker_closed' : pose === 'half' ? 'enemy_bunker_half' : 'enemy_bunker_open';
    }
  }
  const recoil = ctx.vfx.living.getRecoilOffset(en.uid);
  const rig = ctx.v8Pack ? V8_UNIT_RIGS[enemyIdStr] : undefined;
  const splitTurret = ENEMY_SPLIT_TURRETS[enemyIdStr] ?? (rig?.turret !== undefined ? { id: rig.turret, offsetY: 0 } : undefined);
  const hasSplitTurret = splitTurret !== undefined && atlas.has(splitTurret.id);
  // b1: v0.8 C1 mini-boss (assets/sprites/c1-boss): its gun recoils in the overlay, so the hull itself does not jolt.
  const v8C1 = ctx.v8Pack !== null && enemyIdStr === V8_C1_ENEMY_ID && atlas.has('v8b_c1_turret_d08');
  const motion = ctx.enemyMotion.sample(en, world.tick);
  const alpha = positionAlpha(ctx, world, timeAlpha);
  const baseX = interpEnemyX(en, alpha, motion) + (ground && !hasSplitTurret && !v8C1 ? recoil.x : 0);
  const baseY = interpEnemyY(en, scrollSpeedFx, alpha, motion) + (ground && !hasSplitTurret && !v8C1 ? recoil.y : 0);
  // Core V2 StageMechanics: submerged enemy ripple / sonar rings below surface (`submergedState === 1 | 2`)
  const subState = (en as Readonly<EnemySlot> & V8EnemyPartRead).submergedState ?? 0;
  if (subState === 1 || subState === 2) {
    const subRadius = Math.max(10, fx(en.radiusFx) || 12);
    drawSubmergedRippleCue(
      ctx.subsurfaceGraphics,
      baseX,
      baseY,
      subRadius,
      subState === 2 ? 'warning' : 'submerged',
      resolveSubsurfaceCueMode(world.timeline.sectorId),
      ctx.vfx.vfxTick,
      ctx.settings.reducedFlash,
    );
    if (subState === 1) {
      const baseSprite = ENEMY_SPRITES[enemyIdStr] ?? 'enemy_tank_light';
      if (id !== baseSprite && atlas.has(id)) {
        const subSp = place(ctx, pool, atlas, id, baseX, baseY);
        subSp.alpha = 0.78;
      }
      return;
    }
  }
  const rotation =
    enemyIdStr === 'enemy_heavy_turret'
      ? nearestPlayer(ctx, world, baseX, baseY)
        ? quantize16(faceVelocity(ctx.aimX - baseX, ctx.aimY - baseY))
        : 0
      : ROTATING_ENEMIES.has(enemyIdStr) && (en.vx !== 0 || en.vy !== 0)
        ? quantize16(faceVelocity(en.vx, en.vy))
        : 0;
  // a1: wire v8s_infantry_squad_0/1 (22x18 composite squad in s2-small)
  if (ctx.v8Pack !== null && enemyId === 'enemy_infantry_squad' && atlas.has('v8s_infantry_squad_0')) {
    const squadId = ((((world.tick >> 3) + en.uid) & 1) === 0 ? 'v8s_infantry_squad_0' : 'v8s_infantry_squad_1') as SpriteId;
    const s = place(ctx, pool, atlas, squadId, baseX, baseY);
    if (ground) placeShadow(ctx, ctx.contactShadowPool, squadId, s, CONTACT_SHADOW_OFFSET_X, CONTACT_SHADOW_OFFSET_Y, 0.85);
    overlayFlash(ctx, flashPool, squadId, s, en.uid);
    return;
  }
  // end a1
  if (enemyId === 'enemy_infantry_squad' && atlas.has('enemy_infantry')) {
    for (let idx = 0; idx < INFANTRY_OFFSETS.length; idx++) {
      const [ox, oy] = INFANTRY_OFFSETS[idx]!;
      const frameId: SpriteId = (((world.tick >> 3) + idx) & 1) === 0 ? 'enemy_infantry' : 'enemy_infantry_1';
      const s = place(ctx, pool, atlas, frameId, baseX + ox, baseY + oy);
      if (ground) placeShadow(ctx, ctx.contactShadowPool, frameId, s, CONTACT_SHADOW_OFFSET_X, CONTACT_SHADOW_OFFSET_Y, 0.85);
      overlayFlash(ctx, flashPool, frameId, s, en.uid);
    }
    return;
  }
  const requestedId: SpriteId = id;
  id = resolveAvailableEnemySprite(atlas, requestedId);
  if (id === MISSING_SPRITE_PLACEHOLDER_ID && requestedId !== MISSING_SPRITE_PLACEHOLDER_ID) {
    warnMissingSpriteOnce(ctx, requestedId);
    const enemyDef = (ENEMIES as Readonly<Record<string, { readonly hitboxRadiusFx?: number } | undefined>>)[enemyIdStr];
    const radiusPx = Math.max(8, Math.round(fx(en.radiusFx > 0 ? en.radiusFx : (enemyDef?.hitboxRadiusFx ?? 2_048))));
    const boxPx = radiusPx * 2;
    const s = place(ctx, pool, atlas, MISSING_SPRITE_PLACEHOLDER_ID, baseX, baseY);
    s.width = Math.round(boxPx * RENDER_SCALE);
    s.height = Math.round(boxPx * RENDER_SCALE);
    if (ground) {
      placeShadow(ctx, ctx.contactShadowPool, MISSING_SPRITE_PLACEHOLDER_ID, s, CONTACT_SHADOW_OFFSET_X, CONTACT_SHADOW_OFFSET_Y, 0.85);
    } else if (baseY >= -Math.min(8, radiusPx)) {
      placeShadow(ctx, ctx.airShadowPool, MISSING_SPRITE_PLACEHOLDER_ID, s, AIR_SHADOW_OFFSET_X, AIR_SHADOW_OFFSET_Y, 1);
    }
    overlayFlash(ctx, flashPool, MISSING_SPRITE_PLACEHOLDER_ID, s, en.uid);
    return;
  }
  // u4: v0.8 looping frame set (rig.pulse), e.g. the c-small mine drone's lamp pulse.
  if (rig?.pulse) {
    const frame = `${rig.pulse.base}${((world.tick >> rig.pulse.shift) + en.uid) % rig.pulse.count}` as SpriteId;
    if (atlas.has(frame)) id = frame;
  }
  if (ctx.v8Pack && en.parentEnemyUid >= 0 && drawV8LinkedTurret(ctx, world, en, alpha, scrollSpeedFx, id, atlas, pool, flashPool)) return;
  const shadows = ground ? ctx.contactShadowPool : ctx.airShadowPool;
  const firstPart = pool.count, firstShadow = shadows.count, firstFlash = flashPool.count;
  if (subState === 0 && ((ground && SEA_WAKE_ENEMIES.has(enemyIdStr)) || rig?.wakeY !== undefined)) {
    const wakeFrame = (world.tick >> 3) & 1;
    const v8Wake = atlas.has(V8_STERN_WAKE_IDS[0]);
    const wakeId: SpriteId = v8Wake
      ? V8_STERN_WAKE_IDS[wakeFrame]!
      : wakeFrame === 0
        ? 'fx_sea_wake_0'
        : 'fx_sea_wake_1';
    if (atlas.has(wakeId)) {
      const wakeOffsetY = rig?.wakeY ?? (enemyIdStr === 'enemy_destroyer' ? -22 : enemyIdStr === 'enemy_sea_convoy' ? -19 : -13);
      const wake =
        rig?.wakeY !== undefined
          ? place(ctx, pool, atlas, wakeId, baseX - Math.sin(rotation) * wakeOffsetY, baseY + Math.cos(rotation) * wakeOffsetY)
          : place(ctx, pool, atlas, wakeId, baseX, baseY + wakeOffsetY);
      wake.rotation = rotation;
      if (v8Wake && rig?.wakeScale !== undefined && rig.wakeScale !== 1) {
        wake.scale.set(wake.scale.x * rig.wakeScale, wake.scale.y * rig.wakeScale);
      }
      wake.alpha = v8Wake ? 0.92 : 0.85;
    }
    // v0.8 ship V-shaped foaming bow wake curling cleanly from the prow
    if (v8Wake && rig?.bowWakeY !== undefined && atlas.has(V8_BOW_WAKE_IDS[0])) {
      const bowId = V8_BOW_WAKE_IDS[wakeFrame]!;
      const bow = place(
        ctx,
        pool,
        atlas,
        bowId,
        baseX - Math.sin(rotation) * rig.bowWakeY,
        baseY + Math.cos(rotation) * rig.bowWakeY,
      );
      bow.rotation = rotation;
      if (rig.wakeScale !== undefined && rig.wakeScale !== 1) {
        bow.scale.set(bow.scale.x * rig.wakeScale, bow.scale.y * rig.wakeScale);
      }
      bow.alpha = 0.92;
    }
  }
  // b1: v0.8 C1 mini-boss render-only overlay (dust under the hull).
  const c1Overlay = v8C1 ? collectV8C1Overlay(ctx, world, en, timeAlpha, baseX, baseY) : null;
  if (c1Overlay) drawV8C1Layer(ctx, c1Overlay, 'under', pool, flashPool, atlas, baseX, baseY, en.uid);
  const bank = motion?.bank ?? (rig?.bank ? enemyBank(en.vx, rig.bank.minVx, 0) : 0);
  const hull = placeDir(ctx, pool, atlas, id, baseX, baseY, rotation, 0, rig, bank);
  const s = hull.s;
  id = hull.id;
  const shadowX = rig?.shadow?.[0] ?? CONTACT_SHADOW_OFFSET_X;
  const shadowY = rig?.shadow?.[1] ?? CONTACT_SHADOW_OFFSET_Y;
  const shadowAlpha = rig?.shadowAlpha ?? 0.85;
  if (ground) {
    placeShadow(ctx, ctx.contactShadowPool, id, s, shadowX, shadowY, shadowAlpha);
  } else {
    // Airborne enemy shadow on L2b_AirShadows: glides over terrain, tanks, and Boss Colossus.
    // Skip casting shadows while the owning air unit is still above the top playfield edge so
    // off-screen air units never project orphan shadows into the upper playfield before entering view.
    const enemyRadiusPx = en.radiusFx > 0 ? fx(en.radiusFx) : 8;
    if (baseY >= -Math.min(8, enemyRadiusPx)) {
      placeShadow(ctx, ctx.airShadowPool, id, s, AIR_SHADOW_OFFSET_X, AIR_SHADOW_OFFSET_Y, 1);
    }
  }
  overlayFlash(ctx, flashPool, id, s, en.uid);
  if (rig?.props) {
    const propId = enemyPropFrame(id, rig.props, world.tick, en.uid);
    if (propId && atlas.has(propId)) place(ctx, pool, atlas, propId, baseX, baseY);
  }
  const overlayId = enemyOverlaySprite(atlas, en);
  if (overlayId !== null) place(ctx, pool, atlas, overlayId, baseX, baseY);
  // b1: v0.8 C1 mini-boss overlay: treads, damage, turret shadow, then gun, turret and FX.
  if (c1Overlay) {
    drawV8C1Layer(ctx, c1Overlay, 'over', pool, flashPool, atlas, baseX, baseY, en.uid);
    drawV8C1Layer(ctx, c1Overlay, 'top', pool, flashPool, atlas, baseX, baseY, en.uid);
  }

  // Split rotating gun turret (tanks & AA emplacement): tracks nearest player & takes barrel recoil independently!
  // A v0.8 unit rig may move the ring or add rings (one turret per ring).
  if (hasSplitTurret && splitTurret) {
    const cosR = Math.cos(rotation);
    const sinR = Math.sin(rotation);
    const rings = rig?.turretRings;
    for (let r = 0; r < (rings ? rings.length : 1); r++) {
      const rx = rings ? rings[r]![0] : 0;
      const ry = rings ? rings[r]![1] : splitTurret.offsetY;
      const tx = baseX + cosR * rx - sinR * ry + recoil.x;
      const ty = baseY + sinR * rx + cosR * ry + recoil.y;
      const aim = nearestPlayer(ctx, world, tx, ty) ? quantize16(faceVelocity(ctx.aimX - tx, ctx.aimY - ty)) : rotation;
      const turret = placeDir(ctx, pool, atlas, splitTurret.id, tx, ty, aim, rotation);
      if (ground) {
        placeShadow(ctx, ctx.contactShadowPool, turret.id, turret.s, shadowX, shadowY, 0.72);
      }
      overlayFlash(ctx, flashPool, turret.id, turret.s, en.uid);
    }
  }
  const sy = ctx.root.scale.y;
  if (sy !== 1) {
    pool.alignAttachments(sy, firstPart, s.y);
    shadows.alignAttachments(sy, firstShadow, s.y);
    flashPool.alignAttachments(sy, firstFlash, s.y);
  }
}

/**
 * v0.8: a sim-linked turret pod (`enemy_heavy_turret` welded onto a landship or cruiser) drawn on the
 * enlarged hull's socket nearest its mount, from the rig's turret art. False when the parent has no rig sockets.
 */
function drawV8LinkedTurret(
  ctx: PixiRenderer,
  world: Readonly<WorldState>,
  en: Readonly<EnemySlot>,
  alpha: number,
  scrollSpeedFx: number,
  id: SpriteId,
  atlas: SpriteAtlas,
  pool: SpritePool,
  flashPool: SpritePool,
): boolean {
  let parent: Readonly<EnemySlot> | null = null;
  for (const p of world.pools.enemies) {
    if (p.active && p.uid === en.parentEnemyUid) {
      parent = p;
      break;
    }
  }
  const rig = parent?.enemyId ? V8_UNIT_RIGS[parent.enemyId] : undefined;
  if (!parent || !rig?.linkedSockets?.length) return false;
  const k = rig.linkedScale ?? 1;
  const mx = (en.mountOffsetXFx / FX_SCALE) * k;
  const my = (en.mountOffsetYFx / FX_SCALE) * k;
  let socket = rig.linkedSockets[0]!;
  for (const c of rig.linkedSockets) {
    if (Math.hypot(c[0] - mx, c[1] - my) < Math.hypot(socket[0] - mx, socket[1] - my)) socket = c;
  }
  const recoil = ctx.vfx.living.getRecoilOffset(en.uid);
  const motion = ctx.enemyMotion.sample(parent, world.tick);
  const tx = interpEnemyX(parent, alpha, motion) + socket[0] + recoil.x;
  const ty = interpEnemyY(parent, scrollSpeedFx, alpha, motion) + (socket[1] + recoil.y) / ctx.root.scale.y;
  const aim = nearestPlayer(ctx, world, tx, ty) ? quantize16(faceVelocity(ctx.aimX - tx, ctx.aimY - ty)) : 0;
  const turretId = rig.linkedTurret !== undefined && atlas.has(rig.linkedTurret) ? rig.linkedTurret : id;
  const turret = placeDir(ctx, pool, atlas, turretId, tx, ty, aim);
  const shadow = rig.shadow ?? [CONTACT_SHADOW_OFFSET_X, CONTACT_SHADOW_OFFSET_Y];
  placeShadow(ctx, ctx.contactShadowPool, turret.id, turret.s, shadow[0], shadow[1], 0.72);
  overlayFlash(ctx, flashPool, turret.id, turret.s, en.uid);
  return true;
}

function collectV8C1Overlay(ctx: PixiRenderer, world: Readonly<WorldState>, en: Readonly<EnemySlot>, alpha: number, x: number, y: number): readonly V8C1Sprite[] {
  const out = ctx.v8C1Out;
  out.length = 0;
  v8C1Overlay(
    {
      uid: en.uid,
      time: world.tick + alpha,
      hpFrac: en.maxHpSub > 0 ? en.hpSub / en.maxHpSub : 1,
      attackTimers: en.attackTimers,
      aimRotation: nearestPlayer(ctx, world, x, y) ? faceVelocity(ctx.aimX - x, ctx.aimY - y) : null,
      groundY: y - ctx.scrollPxScratch,
    },
    out,
  );
  return out;
}

function drawV8C1Layer(
  ctx: PixiRenderer,
  list: readonly V8C1Sprite[], layer: BossOverlayLayer, pool: SpritePool, flashPool: SpritePool, atlas: SpriteAtlas, bx: number, by: number, uid: number,
): void {
  for (let i = 0; i < list.length; i++) {
    const o = list[i]!;
    if (o.layer !== layer || !atlas.has(o.id)) continue;
    const s = place(ctx, pool, atlas, o.id, bx + o.x, by + o.y);
    s.alpha = o.alpha;
    s.tint = o.tint;
    if (o.additive) s.blendMode = 'add';
    if (o.flash) overlayFlash(ctx, flashPool, o.id, s, uid);
  }
}

/** L2a decorative 2× Armored Freight Train rolling through Sector 1 Seg 5–6 rail corridor. */
export function drawFreightTrain(ctx: PixiRenderer, atlas: SpriteAtlas): void {
  const g = ctx.trainGraphics;
  const pool = ctx.trainPool;
  clearGraphicsIfNonEmpty(g);
  pool.begin();
  const tr = ctx.vfx.living.train;
  if (!tr.active) {
    pool.end();
    return;
  }
  const scrollPx = ctx.scrollPxScratch;
  const cx = Math.round(tr.x * RENDER_SCALE);

  // Draw steel couplers strictly between adjacent cars (i = 0..cars-2; zero dangling bar behind caboose)
  for (let i = 0; i < tr.cars - 1; i++) {
    const syA = worldYToScreenY(tr.worldY + freightCarWorldOffset(i), scrollPx);
    const syB = worldYToScreenY(tr.worldY + freightCarWorldOffset(i + 1), scrollPx);
    if (syA < -48 && syB < -48) continue;
    if (syA > PLAYFIELD_H + 48 && syB > PLAYFIELD_H + 48) continue;
    const cyA = Math.round(syA * RENDER_SCALE);
    const cyB = Math.round(syB * RENDER_SCALE);
    const hhA = (i === 0 ? FREIGHT_LOCO_HALF_H : FREIGHT_CAR_HALF_H) * RENDER_SCALE;
    const hhB = FREIGHT_CAR_HALF_H * RENDER_SCALE;
    const couplerTop = cyB + hhB - 2;
    const couplerBot = cyA - hhA + 2;
    const couplerH = couplerBot - couplerTop;
    if (couplerH > 0) {
      g.rect(cx - 2, couplerTop, 4, couplerH).fill(gfxFill(V03_LIVING.huskRim, 0.95));
    }
  }

  for (let i = 0; i < tr.cars; i++) {
    const sy = worldYToScreenY(tr.worldY + freightCarWorldOffset(i), scrollPx);
    if (sy < -48 || sy > PLAYFIELD_H + 48) continue;
    const carId: SpriteId = i === 0 ? 'train_loco' : (i & 1) === 1 ? 'train_flatcar_0' : 'train_flatcar_1';
    const s = place(ctx, pool, atlas, carId, tr.x, sy);
    placeShadow(ctx, ctx.contactShadowPool, carId, s, CONTACT_SHADOW_OFFSET_X, CONTACT_SHADOW_OFFSET_Y, 0.82);
  }
  pool.fitActors(ctx.root.scale.y);
  pool.end();
}

/** L3a subtle muted cool-silver wingtip contrails (or bright golden helical ribbons during S6 Victory Salute & Mach Climb; zero GC). */
export function drawContrails(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number): void {
  const g = ctx.contrailGraphics;
  clearGraphicsIfNonEmpty(g);
  const dancePoses = pilotPoses(ctx, world, alpha);
  const rootRewind = 1 - positionAlpha(ctx, world, alpha);
  for (let pilot = 0; pilot < 2; pilot++) {
    const golden = dancePoses[pilot]!.goldenContrails;
    const color = golden ? RUNTIME_COLORS.victoryGold.color : V03_LIVING.contrail;
    const maxAlpha = golden ? 0.72 : 0.28;
    const pair = ctx.vfx.living.wingtipContrails(pilot as 0 | 1);
    const p = world.players[pilot]!;
    const rewind = golden ? 0 : 1 - alpha;
    const dx = golden ? 0 : fx(p.x - p.prevX) * rootRewind;
    const dy = golden ? 0 : fx(p.y - p.prevY) * rootRewind;
    for (let side = 0; side < 2; side++) {
      const ribbon = pair[side]!;
      if (ribbon.activeCount === 0) continue;
      const nodes = ribbon.nodes;
      for (let ni = 0; ni < nodes.length; ni++) {
        const node = nodes[ni]!;
        if (!node.active || node.alpha <= 0.01) continue;
        const life = 1 - node.ageTicks / Math.max(1, node.maxTicks);
        // The tick has already advanced the new node once. Keep its root on the interpolated
        // wingtip during a dash, then let the detached trail drift independently.
        const fresh = node.ageTicks === 1;
        const rx = Math.round((node.x - (fresh ? dx : 0)) * RENDER_SCALE);
        const ry = Math.round((node.y - (fresh ? dy : 0) - CONTRAIL_DRIFT_PX * rewind) * RENDER_SCALE);
        const r = Math.max(1.5, life * (golden ? 3.5 : 2.5));
        const a = Math.min(maxAlpha, node.alpha * (golden ? 1.8 : 1));
        g.circle(rx, ry, r).fill(gfxFill(color, a));
        if (golden && life > 0.25) {
          g.circle(rx, ry, Math.max(1, r * 0.48)).fill(
            gfxFill(RUNTIME_COLORS.victoryGoldHot.color, Math.min(0.85, a * 1.1)),
          );
        }
      }
    }
  }
}

/**
 * Build the cached procedural 2× concrete hangar blast wall overpass ONCE (`432×96` native 2× px,
 * spanning logical `x = 27..243`, `y = 312..360`). Uses Palette-Law-audited concrete stops and
 * leaves 100% transparent vertical grille slots between dark iron bars so the red player fighter
 * glints through as it taxis out onto the open runway! Zero extra texture VRAM (< 0.1 MB).
 */
function ensureTakeoffOverpassGraphics(ctx: PixiRenderer): void {
  if (ctx.takeoffOverpassBuilt) return;
  ctx.takeoffOverpassBuilt = true;
  const g = ctx.takeoffOverpassGraphics;
  g.clear();

  const SEAM = 0x1b1e20;
  const DARK = 0x282c2e;
  const MID = 0x353a3c;
  const LIGHT = 0x454b4d;
  const BEVEL = 0x585f61;
  const SHADOW = 0x10181b;
  const W = TAKEOFF_OVERPASS_W * RENDER_SCALE; // 432 native 2× px
  const BAY_W = 12 * RENDER_SCALE; // 24 native 2× px (18 exact bays across 432 px)

  // 1. Upper cornice rail (logical y = 312..328 -> local 2× y = 0..31)
  g.rect(0, 0, W, 32).fill(MID);
  g.rect(0, 0, W, 2).fill(SEAM);
  g.rect(0, 2, W, 2).fill(BEVEL);

  // Ribbed concrete parapet with vertical buttress ribs every 12 logical px (24 native 2× px)
  for (let bx = 0; bx < W; bx += BAY_W) {
    // Recessed fluted concrete bay between buttress ribs
    g.rect(bx + 6, 4, BAY_W - 6, 2).fill(SEAM);
    g.rect(bx + 6, 6, BAY_W - 6, 16).fill(DARK);
    g.rect(bx + 6, 22, BAY_W - 6, 2).fill(LIGHT);
    // Raised vertical buttress rib with crisp NW highlight & SE shadow
    g.rect(bx, 4, 1, 20).fill(SEAM);
    g.rect(bx + 1, 4, 2, 20).fill(BEVEL);
    g.rect(bx + 3, 4, 2, 20).fill(LIGHT);
    g.rect(bx + 5, 4, 1, 20).fill(DARK);
  }
  g.rect(W - 2, 4, 2, 20).fill(SEAM);

  // Projecting horizontal concrete cornice ledge (y = 24..31)
  g.rect(0, 24, W, 2).fill(BEVEL);
  g.rect(0, 26, W, 3).fill(LIGHT);
  g.rect(0, 29, W, 2).fill(DARK);
  g.rect(0, 31, W, 1).fill(SEAM);

  // 2. Lower grille bay (logical y = 328..350 -> local 2× y = 32..75):
  //    solid concrete pillars framing TRANSPARENT vertical rectangular steel grille slots!
  for (let bx = 0; bx < W; bx += BAY_W) {
    // Solid concrete support pillar (10 native 2× px wide)
    g.rect(bx, 32, 1, 44).fill(SEAM);
    g.rect(bx + 1, 32, 2, 44).fill(BEVEL);
    g.rect(bx + 3, 32, 4, 44).fill(LIGHT);
    g.rect(bx + 7, 32, 2, 44).fill(MID);
    g.rect(bx + 9, 32, 1, 44).fill(DARK);
    g.rect(bx + 1, 32, 8, 2).fill(DARK);
    g.rect(bx + 1, 74, 8, 2).fill(SEAM);

    // Transparent grille opening (bx + 10 .. bx + 24): NO background fill so fighter glints through!
    g.rect(bx + 10, 32, BAY_W - 10, 3).fill({ color: SHADOW, alpha: 0.7 });
    // Three thin dark vertical iron bars leaving four crisp transparent vertical slots per bay
    for (const barOff of [12, 16, 20]) {
      g.rect(bx + barOff, 32, 1, 44).fill(DARK);
      g.rect(bx + barOff + 1, 32, 1, 44).fill(SEAM);
    }
    // Subtle horizontal iron tie-bar across mid-bay
    g.rect(bx + 10, 52, BAY_W - 10, 2).fill(SEAM);
  }
  g.rect(W - 2, 32, 2, 44).fill(SEAM);

  // 3. Lower dark ribbed concrete hangar mouth apron (logical y = 350..360 -> local 2× y = 76..95)
  g.rect(0, 76, W, 2).fill(SEAM);
  g.rect(0, 78, W, 2).fill(MID);
  g.rect(0, 80, W, 2).fill(DARK);
  g.rect(0, 82, W, 14).fill(DARK);
  for (let bx = 0; bx < W; bx += BAY_W) {
    g.rect(bx, 82, 1, 14).fill(SEAM);
    g.rect(bx + 1, 82, 1, 14).fill(LIGHT);
    g.rect(bx + 2, 82, 4, 14).fill(MID);
    g.rect(bx + 6, 82, BAY_W - 6, 2).fill(SHADOW);
    g.rect(bx + 6, 84, BAY_W - 6, 12).fill(SEAM);
  }
  g.rect(W - 2, 82, 2, 14).fill(SEAM);
}

// L3d players ──────────────────────────────────────────────────────
export function drawPlayers(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
  const pool = ctx.playerPool;
  pool.begin();
  clearGraphicsIfNonEmpty(ctx.podLinkGraphics);
  ctx.framePods.fill(undefined);
  ctx.shipDrawn[0] = false;
  ctx.shipDrawn[1] = false;
  const propFrame = (ctx.vfx.vfxTick >> 1) % 3;
  const dancePoses = pilotPoses(ctx, world, alpha);
  const takeoffIntro = resolveSectorDef(CONTENT_REGISTRY, world.timeline.sectorId).takeoffIntro;
  const totalScrollPx =
    ctx.hasScrollSample && world.tick === ctx.lastScrollTick
      ? ctx.prevActualScrollPx + (ctx.currActualScrollPx - ctx.prevActualScrollPx) * alpha
      : interpScrollPx(world.timeline, alpha);
  const localScrollPx = totalScrollPx - fx(world.timeline.sectorStartScrollPxFx);
  const takeoff = world.timeline.takeoffTicksRemaining <= 0 && localScrollPx >= TAKEOFF_OVERPASS_MAX_SCROLL_PX
    ? IDLE_TAKEOFF_STATE
    : computeTakeoffVisualState(world.timeline, takeoffIntro, localScrollPx);
  if (takeoff.overpassVisible) {
    ensureTakeoffOverpassGraphics(ctx);
    ctx.takeoffOverpassGraphics.visible = true;
    ctx.takeoffOverpassGraphics.position.set(
      TAKEOFF_OVERPASS_X * RENDER_SCALE,
      Math.round(takeoff.overpassY * RENDER_SCALE),
    );
  } else {
    ctx.takeoffOverpassGraphics.visible = false;
  }

  for (const p of world.players) {
    if (!isDrawnPilot(p)) continue;
    const pose = dancePoses[p.pilot]!;
    if (pose.overrideActive && !pose.visible) continue;
    const x = pose.overrideActive ? pose.x : fx(p.prevX + (p.x - p.prevX) * alpha);
    const y = pose.overrideActive ? pose.y : fx(p.prevY + (p.y - p.prevY) * alpha);
    const firstSprite = pool.count;
    const firstShadow = ctx.airShadowPool.count;
    ctx.shipX[p.pilot] = x;
    ctx.shipY[p.pilot] = y;
    ctx.shipDrawn[p.pilot] = true;
    const bank5: BankIdx = pose.overrideActive ? pose.bankIdx : ctx.vfx.living.pilotBankIndex(p.pilot);
    const weaponId = p.weaponId;
    // Both liveries share the same attach points on their respective bank frames.
    const id: SpriteId = planeSpriteId(weaponId, p.pilot, bank5);
    const rig = ctx.v8Pack?.aliases.has(id) ? v8PlaneRig(weaponId) : undefined;
    const propRig = rig && 'props' in rig ? rig : undefined;
    const socketScale = propRig?.socketScale ?? 1;
    const inTakeoff = !pose.overrideActive && takeoff.inTakeoff;
    const unitScale = inTakeoff ? takeoff.playerScale : 1;
    const nose = rig && 'banks' in rig ? rig.banks[bank5].nose : undefined;
    const muzzle = ctx.jetMuzzles[p.pilot]!;
    muzzle.active = !!nose;
    if (nose) {
      muzzle.x = x + nose[0] * pose.scaleX * unitScale;
      muzzle.y = y + (weaponId === 'wpn_seeker' ? -WASP_MUZZLE_DY : nose[1]) * unitScale;
    }
    const isInvuln = !pose.overrideActive && !inTakeoff && p.iFrames > 0;
    const dim = isInvuln && (ctx.settings.reducedFlash || ((world.tick >> 2) & 1) === 1);
    const unitAlpha = dim ? 0.65 : 1;

    // Point-Defense Drone escort pod (`sys_tac_point_defense`, 0,+16): glows while the drone is armed
    const wingmanLayouts = resolvePilotWingmanPods(p);
    if (wingmanLayouts.length > 0) {
      const focusActive = p.droneCooldownTicks <= 0;
      const focusPulse = focusActive
        ? ctx.settings.reducedFlash
          ? 0.5
          : 0.5 + 0.5 * Math.sin((ctx.vfx.vfxTick * 2 * Math.PI) / 14)
        : 0;
      for (let lIdx = 0; lIdx < wingmanLayouts.length; lIdx++) {
        const wingmanLayout = wingmanLayouts[lIdx]!;
        const pod = wingmanLayout.spriteId;
        for (let wIdx = 0; wIdx < wingmanLayout.offsets.length; wIdx++) {
          const [ox, oy] = wingmanLayout.offsets[wIdx]!;
          const bob = Math.round(Math.sin(((world.tick + p.pilot * 20 + (lIdx * 2 + wIdx) * 15) * 2 * Math.PI) / 60));
          const pxPod = x + ox * unitScale;
          const pyPod = y + (oy + bob) * unitScale;
          if (focusActive) {
            const glowSil = flashTexture(ctx, pod);
            if (glowSil) {
              const gPod = pool.next(glowSil);
              const podSc = (RENDER_SCALE / spritePixelScale(ctx, pod)) * 1.18 * unitScale;
              gPod.anchor.set(0.5, 0.5);
              gPod.scale.set(podSc, podSc);
              gPod.position.set(Math.round(pxPod * RENDER_SCALE), Math.round(pyPod * RENDER_SCALE));
              gPod.tint = RUNTIME_COLORS.droneFocusGlow.color;
              gPod.blendMode = 'add';
              gPod.alpha = (0.24 + 0.18 * focusPulse) * unitAlpha;
            }
          }
          const d = place(ctx, pool, atlas, pod, pxPod, pyPod);
          if (unitScale !== 1) d.scale.set(d.scale.x * unitScale, d.scale.y * unitScale);
          if (unitAlpha < 1) d.alpha = unitAlpha;
          placeShadow(
            ctx,
            ctx.airShadowPool,
            pod,
            d,
            inTakeoff ? takeoff.shadowOffsetX : AIR_SHADOW_OFFSET_X,
            inTakeoff ? takeoff.shadowOffsetY : AIR_SHADOW_OFFSET_Y,
            unitAlpha * pose.shadowAlpha,
          );
        }
      }
    }

    // Jet afterburners render beneath the fuselage nozzle before the hull (boosted on Victory Squat/Mach Climb, warmed up during Takeoff!)
    const prop = PLANE_PROPULSION[weaponId];
    // Afterburner dash (`sys_active_afterburner`): every nozzle flares hot for the dash window
    const abScale = !pose.overrideActive && p.dashTicksRemaining > 0 ? Math.max(1.6, pose.afterburnerScale) : pose.afterburnerScale;
    const v7Jet = nose ? V7_JET_EXHAUST[weaponId] : undefined;
    if ((prop.kind === 'jet' || abScale > 1.2) && !v7Jet) {
      const jetId: SpriteId = V8_AFTERBURNER_IDS[propFrame]!;
      const jetEntry = safeAtlasEntry(ctx, atlas, jetId);
      if (!jetEntry) continue;
      const offsets = prop.kind === 'jet' ? prop.offsets : PROP_TAIL_JET_OFFSETS[weaponId];
      const jetTakeoffScaleX = inTakeoff ? 0.65 + 0.35 * takeoff.climbT : 1;
      const jetTakeoffScaleY = inTakeoff ? takeoff.afterburnerScale : 1;
      const jetTakeoffAlpha = inTakeoff ? takeoff.afterburnerAlpha : 1;
      for (const [ox, oy] of offsets) {
        const sx = ox === 0 ? 0 : ox * bankSideScale(ox < 0 ? -1 : 1, bank5);
        const jet = place(ctx, pool, atlas, jetId, x + sx * unitScale, y + oy * unitScale);
        if (abScale !== 1 || inTakeoff) {
          jet.scale.set(
            jet.scale.x * Math.min(1.5, abScale) * jetTakeoffScaleX,
            jet.scale.y * abScale * jetTakeoffScaleY,
          );
        }
        jet.alpha = 0.96 * unitAlpha * jetTakeoffAlpha;
        if (jetEntry.emissiveTexture) {
          const jetGlow = pool.next(jetEntry.emissiveTexture);
          jetGlow.anchor.copyFrom(jet.anchor);
          jetGlow.position.copyFrom(jet.position);
          jetGlow.scale.copyFrom(jet.scale);
          jetGlow.blendMode = 'add';
          jetGlow.alpha = (ctx.settings.reducedFlash ? 0.32 : 0.72) * unitAlpha * jetTakeoffAlpha;
        }
      }
    }

    // p1 (v7-planes-jets): the jets' 1× hulls (pack `replaces`) get their own afterburner flicker
    // at the nozzles of the bank frame drawn; drawn before the hull so the plume starts under the nozzle. The v0.7
    // plume above sits inside the larger hull and stays hidden.
    if (v7Jet && atlas.has(`${v7Jet.base}0`)) {
      const exId = v7JetExhaustFrame(v7Jet, ctx.vfx.vfxTick, p.pilot) as SpriteId;
      const exScaleY = (inTakeoff ? takeoff.afterburnerScale : 1) * abScale;
      const exAlpha = (inTakeoff ? takeoff.afterburnerAlpha : 1) * unitAlpha;
      for (const [ox, oy] of v7Jet.nozzles[bank5]) {
        const ex = place(ctx, pool, atlas, exId, x + ox * pose.scaleX * unitScale, y + oy * unitScale);
        ex.scale.set(ex.scale.x * unitScale, ex.scale.y * unitScale * exScaleY);
        ex.alpha = exAlpha;
      }
    }
    // end p1
    // 5-angle banked v0.8 1× player hull + Core Silhouette air shadow
    const drawId: SpriteId = atlas.has(id) ? id : atlas.has('plane_flamer_p1_b0') ? 'plane_flamer_p1_b0' : 'drone_flank';
    // A steady mint contour hugs the banked hull. Keep shields, Focus and true-scale core on L7.
    const rim = isInvuln ? flashTexture(ctx, drawId) : null;
    if (rim) {
      const e = atlas.entry(drawId);
      const scale = RENDER_SCALE / spritePixelScale(ctx, drawId);
      for (const [dx, dy] of PILOT_RIM_OFFSETS) {
        const center = dx === 0 && dy === 0;
        if (center && !dim) continue;
        const edge = pool.next(rim);
        edge.anchor.set(e.anchorX, e.anchorY);
        edge.scale.set(scale, scale);
        edge.position.set(Math.round((x + dx) * RENDER_SCALE), Math.round((y + dy) * RENDER_SCALE));
        edge.tint = center ? HUD.pipOutline : RUNTIME_COLORS.wingPip.color;
        edge.alpha = 0.78;
      }
    }
    const s = place(ctx, pool, atlas, drawId, x, y);
    s.scale.set(s.scale.x * pose.scaleX * unitScale, s.scale.y * unitScale);
    if (unitAlpha < 1) s.alpha = unitAlpha;
    const shTex = shadowTexture(ctx, drawId);
    if (shTex && pose.shadowAlpha > 0.01) {
      const sh = ctx.airShadowPool.next(shTex);
      const shadowDx = inTakeoff ? takeoff.shadowOffsetX : AIR_SHADOW_OFFSET_X * pose.shadowScale;
      const shadowDy = inTakeoff ? takeoff.shadowOffsetY : AIR_SHADOW_OFFSET_Y * pose.shadowScale;
      sh.anchor.copyFrom(s.anchor);
      sh.position.set(
        s.position.x + Math.round(shadowDx * RENDER_SCALE),
        s.position.y + Math.round(shadowDy * RENDER_SCALE),
      );
      sh.rotation = s.rotation;
      sh.scale.set(s.scale.x * pose.shadowScale, s.scale.y * pose.shadowScale);
      sh.tint = 0x000000;
      sh.alpha = AIR_SHADOW_ALPHA * unitAlpha * pose.shadowAlpha;
    }

    // Socketed wing weapon pods at Lv 2..6 (foreshortened cleanly with roll angle & takeoff scale).
    // VX-5 Volt Wasp (`wpn_seeker`) deploys 1..4 active trailing Wing-Pods after hull fitActors so each pod
    // fits around its own world Y under slim portrait scaling.
    const podId = weaponId === 'wpn_seeker' ? null : wingPodSpriteId(p.weaponLevel);
    if (podId !== null) {
      const sockets = PLANE_WING_POD_SOCKETS[weaponId];
      for (const [ox, oy] of sockets) {
        const sx = ox * socketScale * bankSideScale(ox < 0 ? -1 : 1, bank5) * pose.scaleX * unitScale;
        const pod = place(ctx, pool, atlas, podId, x + sx, y + oy * unitScale);
        pod.scale.set(pod.scale.x * pose.scaleX * unitScale, pod.scale.y * unitScale);
        if (unitAlpha < 1) pod.alpha = unitAlpha;
      }
    }

    // Propeller discs render over the nose / nacelle spinners (foreshortened horizontally on banks)
    const rigPropId = propRig ? `${propRig.propBase}${(ctx.vfx.vfxTick >> 1) % propRig.propFrames}` : null;
    if (prop.kind === 'prop' && propRig && rigPropId && atlas.has(rigPropId)) {
      const discScaleX = (bankSideScale(-1, bank5) + bankSideScale(1, bank5)) * 0.5;
      for (const [ox, oy] of propRig.props[bank5]) {
        const disc = place(ctx, pool, atlas, rigPropId, x + ox * pose.scaleX * unitScale, y + oy * unitScale);
        disc.scale.set(disc.scale.x * discScaleX * pose.scaleX * unitScale, disc.scale.y * unitScale);
        if (unitAlpha < 1) disc.alpha = unitAlpha;
      }
    }

    const jetTips = rig && 'banks' in rig ? v8JetAttachments(weaponId, bank5) : undefined;
    drawWingtipPips(
      ctx,
      pool,
      p.weaponLevel,
      bank5,
      weaponId,
      s.position.x,
      s.position.y,
      unitAlpha,
      pose.scaleX * unitScale * (propRig?.pipScale ?? socketScale), // p2
      unitScale,
      jetTips,
    );

    // S5 Cryo-zone pale frost rim on chilled pilots (`p.chillTicks > 0`)
    if (p.chillTicks > 0) {
      const frostSil = flashTexture(ctx, drawId);
      if (frostSil) {
        const fr = pool.next(frostSil);
        const frostPulse = ctx.settings.reducedFlash ? 0.5 : 0.5 + 0.5 * Math.sin((ctx.vfx.vfxTick * 2 * Math.PI) / 18);
        fr.anchor.copyFrom(s.anchor);
        fr.position.copyFrom(s.position);
        fr.scale.set(s.scale.x * 1.08, s.scale.y * 1.08);
        fr.tint = RUNTIME_COLORS.cryoFrost.color;
        fr.alpha = (0.24 + 0.16 * frostPulse) * unitAlpha;
      }
    }

    // Level-up white silhouette flash (6 ticks, reduced-flash aware).
    const fa = ctx.vfx.pilotFlashAlpha(p.pilot);
    if (fa > 0) {
      const t = flashTexture(ctx, drawId);
      if (t) {
        const f = pool.next(t);
        f.anchor.copyFrom(s.anchor);
        f.position.copyFrom(s.position);
        f.scale.copyFrom(s.scale);
        f.alpha = fa;
      }
    }
    pool.fitActors(ctx.root.scale.y, firstSprite, y * RENDER_SCALE);
    ctx.airShadowPool.fitActors(ctx.root.scale.y, firstShadow, y * RENDER_SCALE);

    // Roster v2 VX-5 Volt Wasp: 1..4 active trailing Wing-Pods (`min(weaponLevel, 4)`) on L3d_Players.
    // Rendered outside the hull fitActors pass so each pod, muzzle flash and shadow fits around its own world Y.
    if (weaponId === 'wpn_seeker' && p.status === 'Alive' && !pose.overrideActive && !inTakeoff && atlas.has(V8_WASP_POD_IDS[0])) {
      const podCount = Math.min(4, Math.max(1, p.weaponLevel));
      const podSpriteId = V8_WASP_POD_IDS[(ctx.vfx.vfxTick >> 2) & 3]!;
      const podMuzzle = ctx.vfx.muzzles[p.pilot];
      const podMuzzleId = podMuzzle.active && podMuzzle.kind === 'seeker' ? V8_WASP_POD_MUZZLE_IDS[(ctx.vfx.vfxTick >> 1) % 3]! : null;
      const pi = p.pilot;
      const prevXArr = ctx.podPrevX[pi];
      const prevYArr = ctx.podPrevY[pi];
      const positions = ctx.podPositions[pi];
      ctx.framePods[pi] = positions;
      const interpX = positions.x;
      const interpY = positions.y;
      const sampled = ctx.podInterpTick[pi] === world.tick;
      const hullDx = x - fx(p.x);
      const hullDy = y - fx(p.y);
      for (let k = 0; k < podCount; k++) {
        const curX = sampled ? ctx.podCurrX[pi][k]! : fx(p.podPosX[k] ?? 0);
        const curY = sampled ? ctx.podCurrY[pi][k]! : fx(p.podPosY[k] ?? 0);
        if (curX === 0 && curY === 0) {
          interpX[k] = x;
          interpY[k] = y + (k + 1) * 12;
        } else if (p.focused) {
          // Focus Lock holds pod offsets rigid to the hull: carry hull interpolation offset directly.
          interpX[k] = Math.max(4, Math.min(266, curX + hullDx));
          interpY[k] = curY + hullDy;
        } else {
          const pxPrev = sampled ? prevXArr[k]! : curX;
          const pyPrev = sampled ? prevYArr[k]! : curY;
          const jumpSq = (curX - pxPrev) * (curX - pxPrev) + (curY - pyPrev) * (curY - pyPrev);
          if (jumpSq > 48 * 48) {
            interpX[k] = curX;
            interpY[k] = curY;
          } else {
            interpX[k] = pxPrev + (curX - pxPrev) * alpha;
            interpY[k] = pyPrev + (curY - pyPrev) * alpha;
          }
        }
      }

      const gLinks = ctx.podLinkGraphics;
      const invSy = 1 / ctx.root.scale.y;
      let prevLinkX = x;
      let prevLinkY = y;
      // Pass 1: batch translucent pod-trail links (`ship -> pod 0 -> ...`)
      for (let k = 0; k < podCount; k++) {
        const podX = interpX[k]!;
        const podY = interpY[k]!;
        gLinks
          .moveTo(prevLinkX * RENDER_SCALE, prevLinkY * RENDER_SCALE)
          .lineTo(podX * RENDER_SCALE, podY * RENDER_SCALE);
        prevLinkX = podX;
        prevLinkY = podY;
      }
      POD_LINK_STROKE.color = p.focused ? RUNTIME_COLORS.sparkSeekerHot.color : RUNTIME_COLORS.sparkSeeker.color;
      POD_LINK_STROKE.alpha = (p.focused ? 0.36 : 0.2) * unitAlpha;
      gLinks.stroke(POD_LINK_STROKE);
      // Pass 2: batch Focus Lock chevrons rotated by aimRad (Slim Y-compensated) + bottom-edge pip when podY > 356
      let drewChevrons = false;
      if (p.focused) {
        const cr = 7 * RENDER_SCALE;
        for (let k = 0; k < podCount; k++) {
          const podX = interpX[k]!;
          const podY = interpY[k]!;
          const aimRad = ((p.podAimAng[k] ?? 768) / 1024) * TWO_PI + QUARTER_TURN;
          const fxDir = Math.sin(aimRad);
          const fyDir = -Math.cos(aimRad);
          const rxDir = Math.cos(aimRad);
          const ryDir = Math.sin(aimRad);
          const cx = podX * RENDER_SCALE;
          const cy = podY * RENDER_SCALE;
          const lx = cx + (-rxDir * cr + fxDir * cr * 0.35);
          const ly = cy + (-ryDir * cr + fyDir * cr * 0.35) * invSy;
          const tx = cx + fxDir * cr;
          const ty = cy + fyDir * cr * invSy;
          const rxp = cx + (rxDir * cr + fxDir * cr * 0.35);
          const ryp = cy + (ryDir * cr + fyDir * cr * 0.35) * invSy;
          gLinks.moveTo(lx, ly).lineTo(tx, ty).lineTo(rxp, ryp);
          drewChevrons = true;
        }
      }
      for (let k = 0; k < podCount; k++) {
        const podY = interpY[k]!;
        if (podY <= 356) continue;
        const pipX = Math.max(6, Math.min(264, interpX[k]!)) * RENDER_SCALE;
        const pipY = 357 * RENDER_SCALE;
        const pipW = 3 * RENDER_SCALE;
        const pipH = 3 * RENDER_SCALE * invSy;
        gLinks
          .moveTo(pipX - pipW, pipY)
          .lineTo(pipX, pipY - pipH)
          .lineTo(pipX + pipW, pipY);
        drewChevrons = true;
      }
      if (drewChevrons) {
        POD_CHEVRON_STROKE.color = p.focused ? RUNTIME_COLORS.sparkSeekerHot.color : RUNTIME_COLORS.sparkSeeker.color;
        POD_CHEVRON_STROKE.alpha = 0.68 * unitAlpha;
        gLinks.stroke(POD_CHEVRON_STROKE);
      }
      // Pass 3: place each pod, shadow and muzzle flash fitted around the pod's own world Y
      for (let k = 0; k < podCount; k++) {
        const podX = interpX[k]!;
        const podY = interpY[k]!;
        const aimRad = ((p.podAimAng[k] ?? 768) / 1024) * TWO_PI + QUARTER_TURN;
        const podFirstSprite = pool.count;
        const podFirstShadow = ctx.airShadowPool.count;
        const podSp = place(ctx, pool, atlas, podSpriteId, podX, podY);
        podSp.rotation = aimRad;
        if (unitAlpha < 1) podSp.alpha = unitAlpha;
        placeShadow(
          ctx,
          ctx.airShadowPool,
          podSpriteId,
          podSp,
          AIR_SHADOW_OFFSET_X,
          AIR_SHADOW_OFFSET_Y,
          unitAlpha * pose.shadowAlpha,
        );
        if (podMuzzleId !== null && atlas.has(podMuzzleId)) {
          const mx = podX + Math.sin(aimRad) * 5;
          const my = podY - Math.cos(aimRad) * 5;
          const mp = place(ctx, pool, atlas, podMuzzleId, mx, my);
          mp.rotation = aimRad;
          mp.alpha = 0.9 * unitAlpha;
        }
        const podAnchorY = podY * RENDER_SCALE;
        pool.fitActors(ctx.root.scale.y, podFirstSprite, podAnchorY);
        ctx.airShadowPool.fitActors(ctx.root.scale.y, podFirstShadow, podAnchorY);
      }
    }
  }
  pool.end();
}

/** Crisp glowing wingtip power lights on L3 (Lv 2: 2, Lv 3: 4, Lv 4: gold wings), scaled 2× and foreshortened with roll `scaleX`. */
function drawWingtipPips(
  ctx: PixiRenderer,
  pool: SpritePool,
  weaponLevel: number,
  bank: BankIdx,
  weaponId: WeaponId,
  xRenderPx: number,
  yRenderPx: number,
  unitAlpha: number,
  scaleX = 1,
  scaleY = 1,
  jetTips?: JetAttachments,
): void {
  if (weaponLevel <= 1) return;
  const pulse = ctx.settings.reducedFlash ? 0.5 : 0.5 + 0.5 * Math.sin((ctx.vfx.vfxTick * 2 * Math.PI) / 24);
  const hot = pulse > 0.7;
  const absScaleX = Math.abs(scaleX);
  const alpha = (0.75 + 0.25 * pulse) * unitAlpha;
  const placePip = (dx: number, dy: number, w: number, gold: boolean): void => {
    const s = pool.next(Texture.WHITE);
    s.anchor.set(0, 0);
    const dxScaled = (scaleX < 0 ? dx + w : dx) * scaleX;
    s.position.set(
      xRenderPx + Math.round(dxScaled * RENDER_SCALE),
      yRenderPx + Math.round(dy * scaleY * RENDER_SCALE),
    );
    s.width = Math.max(1, Math.round(w * absScaleX * RENDER_SCALE));
    s.height = Math.max(1, Math.round(scaleY * RENDER_SCALE));
    s.tint = gold
      ? hot
        ? RUNTIME_COLORS.wingGoldHi.color
        : RUNTIME_COLORS.wingGold.color
      : hot
        ? RUNTIME_COLORS.wingPipHi.color
        : RUNTIME_COLORS.wingPip.color;
    s.alpha = alpha;
  };
  if (jetTips) {
    const tipL = Math.floor(jetTips.left[0]);
    const tipLy = jetTips.left[1] - 1;
    const tipR = Math.floor(jetTips.right[0]);
    const tipRy = jetTips.right[1] - 1;
    const w = weaponLevel >= 4 ? 2 : 1;
    const gold = weaponLevel >= 4;
    placePip(tipL, tipLy, w, gold);
    placePip(tipR - (w - 1), tipRy, w, gold);
    if (weaponLevel >= 3) {
      const innerL = Math.round(tipL * 0.55);
      const innerR = Math.round(tipR * 0.55) - (w - 1);
      placePip(innerL, tipLy, w, gold);
      placePip(innerR, tipRy, w, gold);
    }
    if (weaponLevel === 5) {
      placePip(Math.round(jetTips.nose[0]) - 1, Math.min(tipLy, tipRy) - 2, 2, false);
    } else if (weaponLevel >= 6) {
      placePip(Math.round(jetTips.nose[0]) - 2, Math.min(tipLy, tipRy) - 2, 1, true);
      placePip(Math.round(jetTips.nose[0]) + 1, Math.min(tipLy, tipRy) - 2, 1, true);
    }
    return;
  }
  const pips = wingtipPips(weaponLevel, bank, weaponId);
  for (const pip of pips) placePip(pip.dx, pip.dy, pip.w, pip.gold);
}

/** Single authority for Volt Wasp Wing-Pod interpolation: call exactly once per sim tick (`onSimTick`). */
export function observePodPoses(ctx: PixiRenderer, world: Readonly<WorldState>): void {
  for (const p of world.players) {
    const pi = p.pilot;
    if (!p.active || p.weaponId !== 'wpn_seeker' || p.status !== 'Alive') {
      ctx.podInterpTick[pi] = -1;
      continue;
    }
    const consecutive = ctx.podInterpTick[pi] >= 0 && ctx.podInterpTick[pi] === world.tick - 1;
    const currX = ctx.podCurrX[pi], currY = ctx.podCurrY[pi];
    for (let k = 0; k < 4; k++) {
      const x = fx(p.podPosX[k] ?? 0), y = fx(p.podPosY[k] ?? 0);
      const valid = consecutive && (currX[k] !== 0 || currY[k] !== 0);
      ctx.podPrevX[pi][k] = valid ? currX[k]! : x;
      ctx.podPrevY[pi][k] = valid ? currY[k]! : y;
      currX[k] = x;
      currY[k] = y;
    }
    ctx.podInterpTick[pi] = world.tick;
  }
}
