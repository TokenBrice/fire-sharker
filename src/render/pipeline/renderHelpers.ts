/**
 * Pure geometry, sprite-lookup and transform helpers shared by every render pass, including the enemy sprite tables.
 * `tools/simsize/enemyHitGeometry.mjs` and `tools/spritegen/genStagePacks.mjs` parse `ENEMY_SPRITES` and
 * `ENEMY_SPLIT_TURRETS` from this file: move them together.
 */
import type { WeaponId } from '@content/types';
import { FX_SCALE } from '@sim/constants';
import type { EnemySlot } from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';
import type { SubsurfaceCueMode } from '../hazardCues';
import { WEAPON } from '../palette';
import type { SpriteAtlas } from '../sprites/atlas';
import type { SpriteId } from '../sprites/proceduralBakery';
import { type V8UnitRig, V8_UNIT_RIGS, v8Frame } from '../sprites/v8Packs';
import type { PixiRenderer } from '../renderer';

/** Cached `${base}_d00`..`${base}_d15` sprite ids (zero per-frame template string allocations). */
const DIR_FRAME_ID_CACHE = new Map<string, readonly SpriteId[]>();

export function getDirFrameId(base: string, idx: number): SpriteId {
  let list = DIR_FRAME_ID_CACHE.get(base);
  if (!list) {
    const arr: SpriteId[] = new Array(16);
    for (let i = 0; i < 16; i++) arr[i] = `${base}_d${v8Frame(i)}` as SpriteId;
    DIR_FRAME_ID_CACHE.set(base, arr);
    list = arr;
  }
  return list[idx]!;
}

export const ENEMY_SPRITES: Readonly<Partial<Record<string, SpriteId>>> = {
  // Sector 1 + Universal
  enemy_infantry_squad: 'enemy_infantry',
  enemy_light_tank: 'enemy_tank_light',
  enemy_heavy_tank: 'enemy_tank_heavy',
  enemy_shutter_bunker: 'enemy_bunker_closed',
  enemy_aa_turret: 'enemy_aa_turret',
  enemy_fuel_depot: 'enemy_fuel_depot',
  enemy_bomb_depot: 'enemy_bomb_depot',
  enemy_supply_convoy_truck: 'enemy_supply_convoy',
  enemy_scout_fighter: 'enemy_fighter_scout',
  enemy_flank_interceptor: 'enemy_flank_interceptor',
  enemy_missile_corvette: 'enemy_missile_corvette',
  enemy_heavy_gunship: 'enemy_heavy_gunship',
  enemy_red_blimp: 'blimp_red_carrier',
  enemy_retrofit_zeppelin: 'zeppelin_retrofit',
  enemy_boss_drone: 'enemy_boss_drone',
  // Sector 2 — Azure Armada
  enemy_gunboat: 'enemy_gunboat',
  enemy_destroyer: 'enemy_destroyer',
  enemy_sea_convoy: 'enemy_sea_convoy',
  enemy_torpedo_bomber: 'enemy_torpedo_bomber',
  enemy_coastal_battery: 'enemy_coastal_battery',
  enemy_carrier_ace: 'enemy_carrier_ace',
  // Sector 3 — Foundry Rail Corridor
  enemy_rail_locomotive: 'enemy_rail_locomotive',
  enemy_rail_flak_car: 'enemy_rail_flak_car',
  enemy_rail_cannon_car: 'enemy_rail_cannon_car',
  enemy_heavy_crawler: 'enemy_heavy_crawler',
  enemy_slag_minelayer: 'enemy_slag_minelayer',
  enemy_foundry_interceptor: 'enemy_foundry_interceptor',
  // Sector 4 — Scorched Dune Bastion
  enemy_desert_shutter_bunker: 'enemy_desert_bunker_closed',
  enemy_desert_convoy: 'enemy_desert_convoy',
  enemy_dune_skimmer: 'enemy_dune_skimmer',
  enemy_mirage_ace: 'enemy_mirage_ace',
  enemy_rocket_battery: 'enemy_rocket_battery',
  // Sector 5 — Frostbound Perimeter
  enemy_radar_spire: 'enemy_radar_spire',
  enemy_turret_grid_node: 'enemy_turret_grid_node',
  enemy_cryo_interceptor: 'enemy_cryo_interceptor',
  enemy_glacier_gunship: 'enemy_glacier_gunship',
  enemy_cryo_mine_drone: 'enemy_cryo_mine_drone',
  // Sector 6 — Sky Citadel "Otakebi"
  enemy_sky_frigate: 'enemy_sky_frigate',
  enemy_citadel_flak_turret: 'enemy_citadel_flak_turret',
  enemy_aegis_ace: 'enemy_aegis_ace',
  enemy_citadel_rail_drone: 'enemy_citadel_rail_drone',
  // v0.6 Toaplan Heavy Set-Piece Vehicles & Destructible Landmarks (baked 2× Core sprites)
  enemy_heavy_landship: 'enemy_heavy_landship',
  enemy_heavy_cruiser: 'enemy_heavy_cruiser',
  enemy_super_bomber: 'enemy_super_bomber',
  enemy_heavy_turret: 'enemy_heavy_turret',
  enemy_destructible_hangar: 'enemy_destructible_hangar',
  enemy_destructible_bridge: 'enemy_destructible_bridge',
  enemy_classic_heavy_tank: 'enemy_classic_heavy_tank',
  // Core V2 Sector 7 — Volcanic Caldera (`core-s7-units`)
  enemy_caldera_phalanx: 'enemy_caldera_phalanx',
  enemy_slag_burrower: 'enemy_slag_burrower',
  enemy_cinder_kamikaze: 'enemy_cinder_kamikaze',
  enemy_pyro_cluster_pod: 'enemy_pyro_cluster_pod',
  enemy_slag_valve: 'enemy_slag_valve',
  enemy_ignis_drill_head: 'enemy_ignis_drill_head',
  enemy_ignis_drill_seg: 'enemy_ignis_drill_seg',
  // Core V2 Sector 8 — Tempest Trench (`core-s8-units`)
  enemy_abyssal_sub: 'v8u_s8_abyssal_sub',
  enemy_arc_link_pylon: 'v8u_s8_arc_link_pylon',
  enemy_squall_vortex_pod: 'v8u_s8_squall_vortex_pod_0',
  enemy_aegis_rig_projector: 'v8u_s8_aegis_rig_projector',
  enemy_storm_buoy: 'v8u_s8_storm_buoy_0',
  enemy_hydro_carrier: 'v8u_s8_hydro_carrier',
  enemy_storm_skiff: 'v8u_s8_storm_skiff_b0',
  // Core V2 Sector 9 — Iron Bastion (`core-s9-units`)
  enemy_rail_mortar_wagon: 'v8u_s9_rail_mortar_wagon',
  enemy_mirror_escort: 'v8u_s9_mirror_escort',
  enemy_bastille_drone: 'v8u_s9_bastille_drone',
  enemy_rail_hound: 'v8u_s9_rail_hound',
  enemy_searchlight_tower: 'v8u_s9_searchlight_tower',
  enemy_conduit_relay: 'v8u_s9_conduit_relay',
  enemy_bastion_aegis_projector: 'v8u_s9_aegis_projector_0',
  enemy_blast_door_l: 'v8u_s9_blast_door_l',
  enemy_blast_door_r: 'v8u_s9_blast_door_r',
  enemy_ironwake_loco: 'v8u_s9_ironwake_loco',
  enemy_ironwake_armor: 'v8u_s9_ironwake_armor',
  enemy_ironwake_flak: 'v8u_s9_ironwake_flak',
  enemy_ironwake_cannon: 'v8u_s9_ironwake_cannon',
  enemy_ironwake_coupler: 'v8u_s9_coupler',
  // Core V2 Sector 10 — Apex Overlord (`core-s10-units`)
  enemy_sovereign_royal_guard: 'v8u_s10_royal_guard_b0',
  enemy_sovereign_prism_relay: 'v8u_s10_prism_relay_0',
  enemy_sovereign_catapult_silo: 'v8u_s10_catapult_silo_closed',
  enemy_sovereign_aegis_warden: 'v8u_s10_aegis_warden',
  enemy_sovereign_warden_shield: 'v8u_s10_warden_shield',
  enemy_triarchy_ace: 'v8u_s10_triarchy_ace_b0',
  enemy_deck_supercannon: 'v8u_s10_deck_supercannon_closed',
};

/** Always-present code-painted Core sprite drawn as a hazard-striped box when any sprite id cannot resolve. */
export const MISSING_SPRITE_PLACEHOLDER_ID: SpriteId = 'sprite_missing_placeholder';

/**
 * Total enemy sprite resolver: returns `primary` if present in `atlas`, otherwise falls back to
 * the always-present code-painted hazard-striped placeholder (`MISSING_SPRITE_PLACEHOLDER_ID`).
 * Dead legacy procedural id fallbacks were removed in Phase 6.
 */
export function resolveAvailableEnemySprite(
  atlas: Pick<SpriteAtlas, 'has'>,
  primary: SpriteId,
): SpriteId {
  return atlas.has(primary) ? primary : MISSING_SPRITE_PLACEHOLDER_ID;
}

/** `[base, hot]` per-weapon tints for N2 anchors & N1 fuse pips (audited palette tokens). */
export const ANCHOR_COLORS: Readonly<Record<WeaponId, readonly [number, number]>> = {
  wpn_flame: [WEAPON.flame.outer, WEAPON.flame.bright],
  wpn_flamer: [WEAPON.flamer.mid, WEAPON.flamer.hot],
  wpn_beam: [WEAPON.beam.mid, WEAPON.beam.core],
  wpn_seeker: [WEAPON.seeker.bright, WEAPON.seeker.core],
  wpn_spread: [WEAPON.spread.bright, WEAPON.spread.core],
  wpn_chakram: [WEAPON.chakram.bright, WEAPON.chakram.hot],
};

/** Desert shutter bunker sprite per shutter pose (`shutterBunkerPose`). */
export const DESERT_BUNKER_POSES = {
  closed: 'enemy_desert_bunker_closed',
  half: 'enemy_desert_bunker_half',
  open: 'enemy_desert_bunker_open',
} as const;

export interface SplitTurretSpec {
  readonly id: SpriteId;
  /** Local turret ring offset along hull forward (+Y) in logical px. */
  readonly offsetY: number;
}

export const ENEMY_SPLIT_TURRETS: Readonly<Partial<Record<string, SplitTurretSpec>>> = {
  enemy_light_tank: { id: 'enemy_tank_light_turret', offsetY: 0.5 },
  enemy_heavy_tank: { id: 'enemy_tank_heavy_turret', offsetY: 0.5 },
  enemy_aa_turret: { id: 'enemy_aa_turret_gun', offsetY: 0 },
  enemy_destroyer: { id: 'enemy_destroyer_turret', offsetY: 7.5 },
  enemy_coastal_battery: { id: 'enemy_coastal_battery_gun', offsetY: 0 },
  enemy_rail_flak_car: { id: 'enemy_rail_flak_turret', offsetY: 0 },
  enemy_rail_cannon_car: { id: 'enemy_rail_cannon_turret', offsetY: 0.5 },
  enemy_heavy_crawler: { id: 'enemy_heavy_crawler_turret', offsetY: 0.5 },
  enemy_rocket_battery: { id: 'enemy_rocket_battery_pod', offsetY: 0 },
  enemy_turret_grid_node: { id: 'enemy_turret_grid_node_gun', offsetY: 0 },
  enemy_citadel_flak_turret: { id: 'enemy_citadel_flak_turret_gun', offsetY: 0 },
};

/** Tight ground-unit / Boss Colossus contact shadow offset (logical px). */
export const CONTACT_SHADOW_OFFSET_X = 3;
export const CONTACT_SHADOW_OFFSET_Y = 4;
/** Airborne enemy & player cast shadow offset onto L2b_AirShadows (logical px). */
export const AIR_SHADOW_OFFSET_X = 22;
export const AIR_SHADOW_OFFSET_Y = 26;
/** Pre-baked silhouette shadow alpha (pure black at 0.62, v0.8 §3.1: solid air shadows 0.60–0.70). */
export const AIR_SHADOW_ALPHA = 0.62;

export const QUARTER_TURN = Math.PI / 2;
export const TWO_PI = Math.PI * 2;
const DIR16 = TWO_PI / 16;

export function quantize16(rad: number): number {
  return Math.round(rad / DIR16) * DIR16;
}

/** Rotation for a sprite authored facing DOWN (+y) to face the given velocity. */
export function faceVelocity(vx: number, vy: number): number {
  return Math.atan2(vy, vx) - QUARTER_TURN;
}

/** Wrap an angle into `(-π, π]`. */
export function wrapAngle(rad: number): number {
  let a = rad % TWO_PI;
  if (a <= -Math.PI) a += TWO_PI;
  else if (a > Math.PI) a -= TWO_PI;
  return a;
}

/** Select lava-crack glow for volcanic/caldera/foundry sectors vs crisp water/sonar ripples elsewhere. */
export function resolveSubsurfaceCueMode(sectorId: string): SubsurfaceCueMode {
  return sectorId.includes('volcan') || sectorId.includes('caldera') || sectorId.includes('foundry')
    ? 'lava'
    : 'water';
}

/**
 * Boss turret barrel rotation toward a target `(dx, dy)` px away. The barrel is authored
 * pointing DOWN (rest = `π/2` world angle), so the aim is taken relative to that rest
 * direction, wrapped into `(-π, π]` FIRST and only then quantized + clamped to the
 * `±π/2` traverse arc. A target above the turret therefore pins the barrel to the nearer
 * side stop instead of snapping it backwards across the arc.
 */
export function turretBarrelRotation(dx: number, dy: number, fullCircle = false): number {
  const rel = wrapAngle(Math.atan2(dy, dx) - QUARTER_TURN);
  // Only authored full-circle sets can traverse past the mechanical stops.
  return fullCircle ? quantize16(rel) : Math.max(-QUARTER_TURN, Math.min(QUARTER_TURN, quantize16(rel)));
}

export function fx(v: number): number {
  return v / FX_SCALE;
}

/**
 * Interpolated terrain scroll (px) for a frame at `alpha` between the previous and the
 * current tick. `L0_Terrain`, `L1_GroundFX` decals and ground-anchored explosions all use
 * this SAME value so nothing slides against the terrain at 120/144 Hz.
 */
export function interpScrollPx(timeline: Readonly<Pick<WorldState['timeline'], 'totalScrollPxFx' | 'scrollSpeedFx'>>, alpha: number): number {
  return fx(timeline.totalScrollPxFx - timeline.scrollSpeedFx * (1 - alpha));
}

export type EnemyBank = -1 | 0 | 1;

interface EnemyMotion {
  uid: number;
  tick: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  bank: EnemyBank;
}

/** Enter at the authored threshold (24 fx/tick), release below two thirds (16 fx/tick). */
export function enemyBank(vx: number, minVx: number, previous: EnemyBank): EnemyBank {
  if (Math.abs(vx) >= minVx) return vx > 0 ? 1 : -1;
  return vx * previous * 3 >= minVx * 2 ? previous : 0;
}

/**
 * One reusable sample per pool slot. Ships drift independently of vx, and both rail and sea
 * mini-bosses can brake or hold despite a nonzero scroll speed. Observe settled positions once
 * per sim tick so high-refresh draws and secondary passes all see the same displacement and bank.
 */
export class EnemyMotionHistory {
  private readonly slots = new WeakMap<Readonly<EnemySlot>, EnemyMotion>();

  observe(world: Readonly<WorldState>): void {
    for (const en of world.pools.enemies) {
      if (!en.active || en.enemyId === null || en.bossPartId !== null) continue;
      const bank = V8_UNIT_RIGS[en.enemyId]?.bank;
      if (!bank && en.layer !== 'ground') continue;
      let m = this.slots.get(en);
      if (!m) {
        m = { uid: -1, tick: -1, x: 0, y: 0, dx: 0, dy: 0, bank: 0 };
        this.slots.set(en, m);
      }
      if (m.uid === en.uid && m.tick === world.tick) continue;
      const consecutive = m.uid === en.uid && m.tick + 1 === world.tick;
      m.dx = consecutive ? en.x - m.x : 0;
      m.dy = consecutive ? en.y - m.y : 0;
      m.bank = bank ? enemyBank(en.vx, bank.minVx, consecutive ? m.bank : 0) : 0;
      m.x = en.x;
      m.y = en.y;
      m.tick = world.tick;
      m.uid = en.uid;
    }
  }

  sample(en: Readonly<EnemySlot>, tick: number): Readonly<EnemyMotion> | undefined {
    const m = this.slots.get(en);
    return m?.uid === en.uid && m.tick === tick ? m : undefined;
  }
}

/** A direction frame is already canonical. A plain hull may still be its legacy atlas alias. */
export function enemyHullFrame(
  id: SpriteId, aliases: ReadonlyMap<string, string>, rig: V8UnitRig, bank: EnemyBank, atlas: Pick<SpriteAtlas, 'has'>,
): SpriteId {
  const frame = aliases.get(id) ?? id;
  if (rig.bank && frame === rig.bank.from && bank !== 0) {
    const rolled = `${rig.bank.base}${bank > 0 ? 'bp1' : 'bm1'}`;
    if (atlas.has(rolled)) return rolled;
  }
  return frame;
}

export function enemyPropFrame(id: SpriteId, props: NonNullable<V8UnitRig['props']>, tick: number, uid: number): SpriteId | null {
  if (!id.startsWith(props.base)) return null;
  return `${props.overlay}${id.slice(props.base.length)}_${((tick >> props.shift) + uid) % props.count}`;
}

/** Interpolate in fixed-point space, falling back to normal path motion before the first observation. */
export function interpEnemyX(en: Readonly<Pick<EnemySlot, 'x' | 'vx'>>, alpha: number, motion?: Readonly<EnemyMotion>): number {
  return fx(en.x - (motion?.dx ?? en.vx) * (1 - alpha));
}

export function interpEnemyY(
  en: Readonly<Pick<EnemySlot, 'y' | 'vy' | 'path'>>, scrollSpeedFx: number, alpha: number, motion?: Readonly<EnemyMotion>,
): number {
  const dy = motion?.dy ?? (en.path === 'scroll_ground' ? scrollSpeedFx
    : en.path === 'rail' ? scrollSpeedFx + en.vy
    : en.path === 'sea_drift' ? scrollSpeedFx + Math.trunc(en.vy / 2)
    : en.vy);
  return fx(en.y - dy * (1 - alpha));
}

/** Interpolated, pixel-snapped boss anchor (shared by the hull, turrets and the thermal flak ring). */
export function interpBossCoord(pos: number, vel: number, alpha: number): number {
  return Math.round(fx(pos - vel * (1 - alpha)));
}

export const TRANSPARENT_CLEAR: [number, number, number, number] = [0, 0, 0, 0];
export const OPAQUE_BLACK_CLEAR: [number, number, number, number] = [0, 0, 0, 1];

export interface RenderFrameInput {
  readonly world: Readonly<WorldState>;
  /** Interpolation factor `[0, 1]` between the previous and current sim tick. */
  readonly alpha: number;
  /** True on the first frame presenting a tick that consumed a new input edge. */
  readonly inputFrame?: boolean;
  /** Refit v2: bit `p` set when pilot `p` is played on this screen (default both: solo / local co-op). */
  readonly localPilotMask?: number;
}

export function isDrawnPilot(p: Readonly<PlayerState>): boolean {
  return p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb');
}

// ───────────────────────────── frame ─────────────────────────────

/** Settle world positions on impact, keeping the sub-tick clock for decorative animation. */
export function positionAlpha(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number): number {
  return world.hitStopTicks > 0 || world.tick === ctx.finalHitStopTick ? 1 : alpha;
}

export function pilotPoses(ctx: PixiRenderer, world: Readonly<WorldState>, alpha: number) {
  // Choreography samples forward from the current tick, unlike velocity interpolation.
  return ctx.vfx.victoryDance.sample(world, world.tick === ctx.finalHitStopTick ? 0 : alpha);
}

/** Nearest drawn pilot to `(x, y)` → `aimX/aimY` scratch (no allocation). */
export function nearestPlayer(ctx: PixiRenderer, world: Readonly<WorldState>, x: number, y: number): boolean {
  let found = false;
  let bestD = Infinity;
  for (const p of world.players) {
    if (!isDrawnPilot(p)) continue;
    const px = fx(p.x);
    const py = fx(p.y);
    const d = (px - x) ** 2 + (py - y) ** 2;
    if (d < bestD) {
      bestD = d;
      ctx.aimX = px;
      ctx.aimY = py;
      found = true;
    }
  }
  return found;
}
