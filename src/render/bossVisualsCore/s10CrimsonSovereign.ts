import type {
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossPartPose,
  BossVisualSpec,
} from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';

const sid = (id: string): SpriteId => id as SpriteId;
/** Empty sprite id: skips renderer's single-form static hull/part/core passes so Form 0/1/2 never bleed into each other. */
const NO_STATIC_SPRITE = '' as SpriteId;
const ID = 'boss_s10_crimson_sovereign';
const HULK_AGE = 82;

// ── Locked 3-Form Part IDs (matching src/content/types.ts) ───────────────────────────────────────────────────────
const F0_CORE_ID = 'boss_s10_crimson_sovereign_core';
const F0_PROW_LANCE_ID = 'boss_s10_prow_lance';
const F0_BROADSIDES = [
  { partId: 'boss_s10_broadside_fl', fallbackX: -54, fallbackY: 42 },
  { partId: 'boss_s10_broadside_fr', fallbackX: 54, fallbackY: 42 },
  { partId: 'boss_s10_broadside_rl', fallbackX: -54, fallbackY: -39 },
  { partId: 'boss_s10_broadside_rr', fallbackX: 54, fallbackY: -39 },
] as const;
const F0_NACELLES = [
  { partId: 'boss_s10_nacelle_l', side: -1, fallbackX: -76, fallbackY: -152 },
  { partId: 'boss_s10_nacelle_r', side: 1, fallbackX: 76, fallbackY: -152 },
] as const;

const F1_CORE_ID = 'boss_s10_aegis_core';
const F1_PRISM_IDS = [
  'boss_s10_prism_0',
  'boss_s10_prism_1',
  'boss_s10_prism_2',
  'boss_s10_prism_3',
  'boss_s10_prism_4',
  'boss_s10_prism_5',
] as const;

const F2_CORE_ID = 'boss_s10_sovereign_ace';
const F2_FINS = [
  { partId: 'boss_s10_ace_fin_l', side: -1, fallbackX: -36, fallbackY: -8 },
  { partId: 'boss_s10_ace_fin_r', side: 1, fallbackX: 36, fallbackY: -8 },
] as const;

/** Damage spots [x, y, radius, tier, shape, angle] across the 220x200 mid dreadnought deck. */
export const S10_DAMAGE = [
  [-86, -18, 6, 1, 'streak', -0.45],
  [24, 34, 7, 1, 'crater', 0.3],
  [-44, -40, 9, 2, 'breach', 0.42],
  [80, 0, 8, 2, 'streak', -0.52],
  [0, -48, 9, 3, 'breach', 0.0],
  [-20, 42, 9, 3, 'crater', -0.68],
  [46, -36, 9, 3, 'breach', -0.35],
  [-74, 8, 9, 3, 'streak', 0.58],
  [66, 22, 8, 3, 'crater', 0.4],
] as const;

export const S10_FISSURES: readonly (readonly (readonly [number, number])[])[] = [
  [[-104, -22], [-86, -12], [-66, -4], [-46, 6]],
  [[14, -68], [8, -50], [16, -34], [6, -18]],
  [[96, -16], [78, 2], [58, 16], [36, 30]],
];

export const S10_PIVOT = [97, -4] as const;
export const S10_BOOMS = [[-24, -292], [24, -292]] as const;
export const S10_SHADOW = [28, 60] as const;
export const S10_BEACONS = [[-98, -28], [98, -28], [0, -252], [0, 266]] as const;
export const S10_FRACTURE_SLOPE = 0.52;

const STERN_NOZZLES = [[-24, -292], [24, -292], [-68, -264], [68, -264]] as const;

const parts: BossVisualSpec['parts'] = [
  ...F0_BROADSIDES.map((b) => ({
    partId: b.partId,
    armorGroup: 0,
    activeFromPhase: 0,
    offsetX: b.fallbackX,
    offsetY: b.fallbackY,
    aimsAtPlayer: false,
    hideWhenWrecked: true,
    liveSpriteId: NO_STATIC_SPRITE,
    wreckedSpriteId: NO_STATIC_SPRITE,
  })),
  {
    partId: F0_PROW_LANCE_ID,
    armorGroup: 0,
    activeFromPhase: 0,
    offsetX: 0,
    offsetY: 148,
    aimsAtPlayer: false,
    hideWhenWrecked: true,
    liveSpriteId: NO_STATIC_SPRITE,
    wreckedSpriteId: NO_STATIC_SPRITE,
  },
  ...F0_NACELLES.map((n) => ({
    partId: n.partId,
    armorGroup: 0,
    activeFromPhase: 0,
    offsetX: n.fallbackX,
    offsetY: n.fallbackY,
    aimsAtPlayer: false,
    hideWhenWrecked: true,
    liveSpriteId: NO_STATIC_SPRITE,
    wreckedSpriteId: NO_STATIC_SPRITE,
  })),
  ...F1_PRISM_IDS.map((partId, k) => {
    const ang = (k / 6) * Math.PI * 2;
    return {
      partId,
      armorGroup: 0,
      activeFromPhase: 1,
      offsetX: Math.round(Math.cos(ang) * 68),
      offsetY: Math.round(Math.sin(ang) * 68),
      aimsAtPlayer: false,
      hideWhenWrecked: true,
      liveSpriteId: NO_STATIC_SPRITE,
      wreckedSpriteId: NO_STATIC_SPRITE,
    };
  }),
  ...F2_FINS.map((f) => ({
    partId: f.partId,
    armorGroup: 0,
    activeFromPhase: 2,
    offsetX: f.fallbackX,
    offsetY: f.fallbackY,
    aimsAtPlayer: false,
    hideWhenWrecked: true,
    liveSpriteId: NO_STATIC_SPRITE,
    wreckedSpriteId: NO_STATIC_SPRITE,
  })),
];

const cores: BossVisualSpec['cores'] = [
  {
    corePartId: F0_CORE_ID,
    armorGroup: 0,
    offsetX: 0,
    offsetY: -18,
    lockedSpriteId: NO_STATIC_SPRITE,
    baySpriteId: NO_STATIC_SPRITE,
    exposedSpriteId: NO_STATIC_SPRITE,
    coreLightRgb: [1.0, 0.62, 0.22],
    coreLightRadius2x: 164,
    coreLightIntensity: 0.58,
    emitsTelegraph: true,
  },
  {
    corePartId: F1_CORE_ID,
    armorGroup: 0,
    offsetX: 0,
    offsetY: 0,
    lockedSpriteId: NO_STATIC_SPRITE,
    baySpriteId: NO_STATIC_SPRITE,
    exposedSpriteId: NO_STATIC_SPRITE,
    coreLightRgb: [1.0, 0.78, 0.26],
    coreLightRadius2x: 156,
    coreLightIntensity: 0.66,
    emitsTelegraph: true,
  },
  {
    corePartId: F2_CORE_ID,
    armorGroup: 0,
    offsetX: 0,
    offsetY: 0,
    lockedSpriteId: NO_STATIC_SPRITE,
    baySpriteId: NO_STATIC_SPRITE,
    exposedSpriteId: NO_STATIC_SPRITE,
    coreLightRgb: [1.0, 0.48, 0.2],
    coreLightRadius2x: 132,
    coreLightIntensity: 0.62,
    emitsTelegraph: true,
  },
];

function h01(n: number): number {
  let v = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d);
  v ^= v >>> 15;
  v = Math.imul(v, 0x165667b1);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

const mod = (a: number, n: number): number => ((a % n) + n) % n;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

interface SpriteOpts {
  readonly alpha?: number;
  readonly additive?: boolean;
  readonly tint?: number;
  readonly rotation?: number;
  readonly scaleX?: number;
  readonly scaleY?: number;
  readonly dir16Base?: string;
  readonly dir8Base?: string;
  readonly flashPartId?: string;
}

function pushSprite(
  out: BossOverlaySprite[],
  name: string,
  x: number,
  y: number,
  layer: BossOverlayLayer,
  opts?: SpriteOpts,
): void {
  const sprite: BossOverlaySprite = {
    id: sid(`v8b_s10_${name}`),
    x: Math.round(x),
    y: Math.round(y),
    layer,
    alpha: clamp01(opts?.alpha ?? 1),
    additive: opts?.additive ?? false,
    tint: opts?.tint ?? 0xffffff,
  };
  if (opts?.rotation !== undefined) sprite.rotation = opts.rotation;
  if (opts?.scaleX !== undefined) sprite.scaleX = opts.scaleX;
  if (opts?.scaleY !== undefined) sprite.scaleY = opts.scaleY;
  if (opts?.dir16Base !== undefined) sprite.dir16Base = opts.dir16Base;
  if (opts?.dir8Base !== undefined) sprite.dir8Base = opts.dir8Base;
  if (opts?.flashPartId !== undefined) sprite.flashPartId = opts.flashPartId;
  out.push(sprite);
}

function emitTrail(
  out: BossOverlaySprite[],
  prefix: 'smoke' | 'soot' | 'bigsoot',
  x: number,
  y: number,
  time: number,
  count: number,
  ticksPer: number,
  seed: number,
  alpha: number,
  speed: number,
  layer: BossOverlayLayer = 'over',
): void {
  const frames = 6;
  const life = frames * ticksPer;
  for (let i = 0; i < count; i++) {
    const raw = time + (i * life) / count + seed * 7;
    const age = mod(raw, life);
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor(raw / life) * 13);
    pushSprite(
      out,
      `${prefix}_${k}`,
      x + (j - 0.5) * 3 + age * 0.06,
      y - age * speed,
      layer,
      { alpha: alpha * (k >= frames - 2 ? 0.68 : 1) },
    );
  }
}

function emitFire(
  out: BossOverlaySprite[],
  x: number,
  y: number,
  time: number,
  seed: number,
  big: boolean,
  layer: BossOverlayLayer = 'over',
  alpha = 1,
): void {
  const k = big ? (Math.floor(time / 3) + seed) & 3 : mod(Math.floor(time / 3) + seed, 6);
  pushSprite(out, 'glow_amber', x, y - 5, 'top', { alpha: (big ? 0.48 : 0.34) * alpha, additive: true });
  pushSprite(out, `${big ? 'blaze' : 'fire'}_${k}`, x, y, layer, { alpha });
}

function emitLamp(
  out: BossOverlaySprite[],
  kind: 'red' | 'amber' | 'cyan' | 'white',
  x: number,
  y: number,
  on: boolean,
  glowScale = 1,
): void {
  if (!on) {
    pushSprite(out, 'lamp_off', x, y, 'top');
    return;
  }
  pushSprite(out, `lamp_${kind}_on`, x, y, 'top');
  const glowName = kind === 'red' ? 'glow_red' : kind === 'cyan' ? 'glow_cyan' : 'glow_amber';
  pushSprite(out, glowName, x, y, 'top', { alpha: 0.38 * glowScale, additive: true });
}

function isPartHidden(s: Readonly<BossOverlayState>, partId: string): boolean {
  const p = s.partPresence?.(partId) ?? 0;
  return p === 1 || p === 3;
}

function partOffset(
  s: Readonly<BossOverlayState>,
  partId: string,
  fallbackX: number,
  fallbackY: number,
): readonly [number, number] {
  const info = s.partInfo?.(partId);
  if (info && Number.isFinite(info.dx) && Number.isFinite(info.dy)) {
    return [info.dx, info.dy];
  }
  if (s.partPose) {
    const pose: BossPartPose = { dx: fallbackX, dy: fallbackY, hpSub: 0 };
    if (s.partPose(partId, pose)) return [pose.dx, pose.dy];
  }
  const last = s.lastPartOffset?.(partId);
  if (last && Number.isFinite(last[0]) && Number.isFinite(last[1])) {
    return last;
  }
  return [fallbackX, fallbackY];
}

function resolveFormIndex(s: Readonly<BossOverlayState>): 0 | 1 | 2 {
  if (s.formIndex !== undefined) {
    if (s.formIndex >= 2) return 2;
    if (s.formIndex === 1) return 1;
    return 0;
  }
  if (s.partAlive(F2_CORE_ID)) return 2;
  if (s.partAlive(F1_CORE_ID)) return 1;
  return 0;
}

/**
 * Convert sim `Angle1024` (`0 = East`, `256 = South`, `512 = West`, `768 = North`)
 * into Pixi clockwise radians for south-authored sprites (`0 = South`).
 */
function angle1024ToRad(ang1024: number): number {
  return ((ang1024 & 1023) / 1024) * Math.PI * 2 - Math.PI / 2;
}

/** Form 0: 600 px 3-Section Stratosphere Dreadnought Flagship (`dread_stern` + `dread_mid` + `dread_bow`). */
function renderForm0Dreadnought(
  s: Readonly<BossOverlayState>,
  out: BossOverlaySprite[],
  sdx: number,
  sdy: number,
  entryFrac: number,
): void {
  const t = s.time;
  const tick = s.tick;
  const tier = s.scarTier;
  const phase = s.phaseIndex;
  const entering = s.entryTicksLeft > 0;
  const boost = entering || phase >= 1;

  // Full 600 px cloud-deck shadow (2 px section overlap matches seamless deck seam)
  pushSprite(out, 'dread_stern', sdx, -198 + sdy, 'shadow', { alpha: 0.78 });
  pushSprite(out, 'shadow', sdx, sdy, 'shadow', { alpha: 0.88 });
  pushSprite(out, 'dread_bow', sdx, 198 + sdy, 'shadow', { alpha: 0.78 });

  // Stern engine exhausts, afterburners, slipstream contrails & stratospheric cloud wisps
  for (let i = 0; i < STERN_NOZZLES.length; i++) {
    const [nx, ny] = STERN_NOZZLES[i]!;
    const k = (tick + i * 2) & 3;
    const isOuter = i >= 2;
    pushSprite(out, `${boost ? 'afterburner' : 'thruster'}_${k}`, nx, ny, 'under', {
      alpha: isOuter ? 0.84 : 0.96,
      scaleX: isOuter ? 0.85 : 1.15,
      scaleY: isOuter ? 0.85 : 1.15,
    });
    pushSprite(out, boost ? 'heat' : 'corona', nx, ny - 6, 'under', {
      alpha: 0.36 + k * 0.08,
      additive: true,
    });
  }
  for (const side of [-1, 1] as const) {
    pushSprite(out, `trail_${(tick >> 1) & 3}`, side * 94, -226, 'under', { alpha: entering ? 0.72 : 0.44 });
    pushSprite(out, `trail_${((tick >> 1) + 2) & 3}`, side * 104, -64, 'under', { alpha: 0.34 });
    const puffAge = mod(t + (side > 0 ? 24 : 0), 48);
    const ck = Math.min(3, Math.floor(puffAge / 12));
    pushSprite(out, `cloud_${ck}`, side * 78, -120 - puffAge * 0.9, 'under', { alpha: 0.34 * (1 - puffAge / 48) });
  }

  // Seamless 3-piece flagship deck (2 px overlap at ±198 eliminates any 1 px gap seam)
  pushSprite(out, 'dread_stern', 0, -198, 'under');
  pushSprite(out, 'dread_mid', 0, 0, 'under');
  pushSprite(out, 'dread_bow', 0, 198, 'under');

  // Progressive flagship damage scars & overdrive heat veins
  if (tier >= 1) {
    const scarIdx = Math.min(3, tier);
    pushSprite(out, `dmg_${scarIdx}`, 0, 0, 'over');
  }
  if (phase >= 1 || tier >= 2) {
    const vk = Math.floor(t / 4) % 3;
    pushSprite(out, `overdrive_veins_${vk}`, 0, 0, 'over', {
      alpha: (phase >= 1 ? 0.72 : 0.46) + 0.16 * Math.sin(t / 4),
      additive: true,
    });
  }

  // Entry cloud bank parting as the flagship descends into combat altitude
  if (entering && entryFrac > 0.28) {
    const a = clamp01((entryFrac - 0.28) / 0.36);
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + 0.4;
      const spread = 1 + (1 - entryFrac) * 1.6;
      pushSprite(
        out,
        `cloud_${3 - (i % 3)}`,
        Math.cos(ang) * (44 + (i % 3) * 26) * spread,
        Math.sin(ang) * (34 + (i % 2) * 24) * spread + 12,
        'top',
        { alpha: a * 0.76 },
      );
    }
  }

  // The sliding guns and their carriages share the same pivot, including the last pose of a wreck.
  for (let i = 0; i < F0_BROADSIDES.length; i++) {
    const b = F0_BROADSIDES[i]!;
    const live = s.partAlive(b.partId);
    if (live && isPartHidden(s, b.partId)) continue;
    const [px, py] = partOffset(s, b.partId, b.fallbackX, b.fallbackY);
    const drawY = py + 2;
    // Reuse the closed armoured collar and two shutter leaves as a deck plate with parallel runners.
    // Cast its contact shadow on the deck itself, above the hull and below the plate.
    pushSprite(out, 'core_locked', px + 2, drawY + 3, 'over', { tint: 0x000000, alpha: 0.52, scaleX: 1.2 });
    pushSprite(out, 'core_locked', px, drawY, 'over', { tint: 0x8999ac, scaleX: 1.2 });
    pushSprite(out, 'shutter_l', px - 14, drawY, 'over', { tint: 0xb4bfcc, scaleX: 0.5 });
    pushSprite(out, 'shutter_r', px + 14, drawY, 'over', { tint: 0xb4bfcc, scaleX: 0.5 });
    if (live) {
      const rawAng = s.partAngle1024?.(b.partId) ?? 0;
      let aimRot = rawAng !== 0 ? angle1024ToRad(rawAng) : 0;
      if (s.targetDx !== undefined && s.targetDy !== undefined) {
        aimRot = Math.atan2(s.targetDy - drawY, s.targetDx - px) - Math.PI / 2;
      }
      pushSprite(out, 'broadside_turret_d08', px, drawY, 'top', {
        dir16Base: 'v8b_s10_broadside_turret',
        rotation: aimRot,
        flashPartId: b.partId,
      });
    } else {
      pushSprite(out, 'broadside_turret_wreck', px, drawY, 'top');
      emitFire(out, px, drawY, t, 20 + i, i < 2, 'top');
      emitTrail(out, 'soot', px + 1, drawY - 6, t, 2, 7, 30 + i, 0.82, 1.1, 'top');
    }
  }

  // Prow Siege Lance (`boss_s10_prow_lance`)
  {
    const [px, py] = partOffset(s, F0_PROW_LANCE_ID, 0, 148);
    if (s.partAlive(F0_PROW_LANCE_ID)) {
      if (!isPartHidden(s, F0_PROW_LANCE_ID)) {
        pushSprite(out, 'broadside_lance_live', px, py, 'top', { flashPartId: F0_PROW_LANCE_ID });
        pushSprite(out, 'heat', px, py + 14, 'top', {
          alpha: 0.28 + 0.22 * (0.5 + 0.5 * Math.sin(t / 5)),
          additive: true,
        });
      }
    } else {
      pushSprite(out, 'broadside_lance_wreck', px, py, 'over');
      emitFire(out, px, py, t, 26, true, 'top');
      emitTrail(out, 'soot', px, py - 6, t, 2, 7, 36, 0.84, 1.1, 'top');
    }
  }

  // Twin Armored Nacelle Pods (`boss_s10_nacelle_l`, `boss_s10_nacelle_r`)
  for (let i = 0; i < F0_NACELLES.length; i++) {
    const n = F0_NACELLES[i]!;
    const [px, py] = partOffset(s, n.partId, n.fallbackX, n.fallbackY);
    if (s.partAlive(n.partId)) {
      if (isPartHidden(s, n.partId)) continue;
      const k = (tick + i * 2) & 3;
      pushSprite(out, `${boost ? 'afterburner' : 'thruster'}_${k}`, px, py - 34, 'over', { alpha: 0.92 });
      pushSprite(out, 'nacelle_pod_live', px, py, 'top', { flashPartId: n.partId });
      pushSprite(out, 'glow_cyan', px, py + 16, 'top', {
        alpha: 0.28 + 0.16 * Math.sin(t / 6 + i * 2),
        additive: true,
      });
    } else {
      pushSprite(out, 'nacelle_pod_wreck', px, py, 'over');
      emitFire(out, px, py, t, 28 + i, true, 'top');
      emitTrail(out, 'bigsoot', px + n.side * 2, py - 10, t, 3, 7, 38 + i, 0.86, 1.2, 'top');
    }
  }

  // Command Bridge Tower Core (`boss_s10_crimson_sovereign_core`)
  {
    const [bx, by] = partOffset(s, F0_CORE_ID, 0, -18);
    if (s.partAlive(F0_CORE_ID)) {
      if (!isPartHidden(s, F0_CORE_ID)) {
        pushSprite(out, 'bridge_tower_live', bx, by, 'top', { flashPartId: F0_CORE_ID });
        pushSprite(out, 'heat', bx, by - 4, 'top', {
          alpha: 0.22 + 0.16 * (0.5 + 0.5 * Math.sin(t / 6)),
          additive: true,
        });
      }
    } else {
      pushSprite(out, 'bridge_tower_wreck', bx, by, 'over');
      emitFire(out, bx, by, t, 40, true, 'top');
      emitTrail(out, 'bigsoot', bx, by - 8, t, 3, 7, 42, 0.88, 1.15, 'top');
    }
  }

  // Flagship navigation beacons
  for (let i = 0; i < S10_BEACONS.length; i++) {
    const [lx, ly] = S10_BEACONS[i]!;
    const on = entering ? ((tick + i * 5) % 12) < 6 : ((tick + i * 14) % 44) < 12;
    emitLamp(out, i === 3 ? 'white' : i === 2 ? 'amber' : 'red', lx, ly, on, entering ? 1.4 : 1);
  }

  // Progressive hull battle smoke / soot / fires
  for (let i = 0; i < S10_DAMAGE.length; i++) {
    const [dxPos, dyPos, r, k] = S10_DAMAGE[i]!;
    if (k > tier) continue;
    if (k === 3) emitFire(out, dxPos, dyPos, t, 50 + i, r >= 9, 'over');
    if (k >= 2) emitTrail(out, 'soot', dxPos + 2, dyPos - 4, t, 2, 7, 60 + i, 0.78, 1.15, 'over');
    else emitTrail(out, 'smoke', dxPos, dyPos - 2, t, 2, 6, 70 + i, 0.54, 1.05, 'over');
  }
}

/** Form 1: Peeling Aegis Core (`aegis_core_shell_0..2`) + 6 Orbiting Royal Prism Satellites (`prism_0..5`). */
function renderForm1AegisCore(
  s: Readonly<BossOverlayState>,
  out: BossOverlaySprite[],
  sdx: number,
  sdy: number,
): void {
  const t = s.time;
  const tick = s.tick;
  const coreAlive = s.partAlive(F1_CORE_ID);
  const coreInfo = s.partInfo?.(F1_CORE_ID);
  const hpFrac = coreInfo?.hpFrac ?? 1;
  const [cx, cy] = partOffset(s, F1_CORE_ID, 0, 0);

  let prismsAlive = 0;
  for (let k = 0; k < F1_PRISM_IDS.length; k++) {
    if (s.partAlive(F1_PRISM_IDS[k]!)) prismsAlive++;
  }

  // Determine peel stage (0 -> 1 -> 2) & damage tier strictly from Form 1's own HP & prisms (zero Form 0 scar bleed)
  const shellStage: 0 | 1 | 2 =
    hpFrac <= 0.38 || prismsAlive === 0 ? 2 : hpFrac <= 0.72 || prismsAlive <= 3 ? 1 : 0;
  const dmgTier = hpFrac <= 0.32 ? 3 : hpFrac <= 0.62 ? 2 : hpFrac <= 0.88 ? 1 : 0;
  const pulse = 0.5 + 0.5 * Math.sin(t / (shellStage >= 2 ? 4 : 6));

  // Stratospheric clouds drifting below the Aegis Core
  for (let i = 0; i < 3; i++) {
    const puffAge = mod(t + i * 28, 84);
    const ck = Math.min(3, Math.floor(puffAge / 21));
    pushSprite(out, `cloud_${ck}`, (i - 1) * 58, 36 - puffAge * 0.9, 'under', {
      alpha: 0.28 * (1 - puffAge / 84),
    });
  }

  // Shedding flagship carapace plates (`piece_shell_0..3`) burst outward ONCE on Form 1 entry (`phaseTicks < 56`)
  const shedAge = s.phaseTicks;
  if (shedAge !== undefined && shedAge >= 0 && shedAge < 56) {
    const shedAlpha = clamp01(1 - shedAge / 56) * 0.92;
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2 + Math.PI / 4 + shedAge * 0.015;
      const dist = 34 + shedAge * 1.45;
      const sx = cx + Math.cos(ang) * dist;
      const sy = cy + Math.sin(ang) * dist;
      const rot = (k % 2 === 0 ? 1 : -1) * shedAge * 0.04;
      pushSprite(out, `piece_shell_${k}`, sx + sdx * 0.55, sy + sdy * 0.55, 'shadow', {
        alpha: 0.6 * shedAlpha,
        rotation: rot,
      });
      pushSprite(out, `piece_shell_${k}`, sx, sy, 'under', {
        alpha: shedAlpha,
        rotation: rot,
      });
    }
  }

  // Central Peeling Aegis Core + damage scars + overdrive veins + blazing inner reactor
  if (coreAlive && !isPartHidden(s, F1_CORE_ID)) {
    pushSprite(out, `aegis_core_shell_${shellStage}`, cx + sdx * 0.65, cy + sdy * 0.65, 'shadow', { alpha: 0.86 });
    pushSprite(out, `aegis_core_shell_${shellStage}`, cx, cy, 'over', { flashPartId: F1_CORE_ID });

    if (dmgTier >= 1) {
      pushSprite(out, `aegis_core_dmg_${dmgTier}`, cx, cy, 'over');
    }

    // Pulsing crimson-gold overdrive veins scaled cleanly onto the 92x88 core shell
    const vk = Math.floor(t / 4) % 3;
    pushSprite(out, `overdrive_veins_${vk}`, cx, cy, 'over', {
      alpha: (0.44 + shellStage * 0.16) + 0.16 * pulse,
      additive: true,
      scaleX: 0.54,
      scaleY: 0.54,
    });

    // Inner core heart (locked -> bay + parted shutters -> fully exposed blazing core)
    if (shellStage >= 2) {
      pushSprite(out, 'core_exposed', cx, cy, 'top', { flashPartId: F1_CORE_ID });
      pushSprite(out, 'heat', cx, cy, 'top', { alpha: 0.48 + 0.28 * pulse, additive: true });
      pushSprite(out, 'corona', cx, cy, 'top', { alpha: 0.34 + 0.24 * (1 - pulse), additive: true });
    } else if (shellStage === 1) {
      pushSprite(out, 'core_bay', cx, cy, 'top', { flashPartId: F1_CORE_ID });
      pushSprite(out, 'shutter_l', cx - 12, cy, 'top');
      pushSprite(out, 'shutter_r', cx + 12, cy, 'top');
      pushSprite(out, 'heat', cx, cy, 'top', { alpha: 0.32 + 0.18 * pulse, additive: true });
    } else {
      pushSprite(out, 'core_locked', cx, cy, 'top', { flashPartId: F1_CORE_ID });
      pushSprite(out, 'glow_amber', cx, cy, 'top', { alpha: 0.3 + 0.16 * pulse, additive: true });
    }

    if (dmgTier >= 2) {
      emitTrail(out, dmgTier >= 3 ? 'soot' : 'smoke', cx + 10, cy - 12, t, 2, 7, 71, 0.74, 1.0, 'top');
    }
    if (dmgTier >= 3) {
      emitFire(out, cx - 14, cy + 10, t, 73, false, 'top', 0.92);
    }
  } else if (!coreAlive) {
    pushSprite(out, 'aegis_core_wreck', cx, cy, 'over');
    emitFire(out, cx, cy, t, 75, true, 'top');
    emitTrail(out, 'bigsoot', cx, cy - 8, t, 3, 7, 77, 0.88, 1.1, 'top');
  }

  // 6 Orbiting Royal Prism Satellites (`boss_s10_prism_0..5`)
  for (let k = 0; k < F1_PRISM_IDS.length; k++) {
    const pid = F1_PRISM_IDS[k]!;
    const fallbackAng = (k / 6) * Math.PI * 2 + t * 0.025;
    const [px, py] = partOffset(s, pid, Math.cos(fallbackAng) * 68, Math.sin(fallbackAng) * 68);
    if (s.partAlive(pid)) {
      if (isPartHidden(s, pid)) continue;
      const frame = ((tick >> 2) + k) & 3;
      pushSprite(out, 'prism_sat_0', px + sdx * 0.58, py + sdy * 0.58, 'shadow', { alpha: 0.78 });
      pushSprite(out, `prism_sat_${frame}`, px, py, 'top', { flashPartId: pid });
      pushSprite(out, 'glow_amber', px, py, 'top', {
        alpha: 0.36 + 0.24 * (0.5 + 0.5 * Math.sin(t / 4 + k)),
        additive: true,
      });
      pushSprite(out, 'glow_cyan', px, py, 'top', {
        alpha: 0.18 + 0.12 * (0.5 + 0.5 * Math.cos(t / 5 + k)),
        additive: true,
      });
    } else {
      pushSprite(out, 'prism_sat_wreck', px, py, 'over', { alpha: 0.58, tint: 0xa0a6b2 });
      if (((tick + k * 7) % 18) < 6) {
        pushSprite(out, `spark_${mod((tick >> 1) + k, 3)}`, px, py, 'top', { alpha: 0.85, additive: true });
      }
      emitTrail(out, 'smoke', px, py - 4, t, 1, 7, 80 + k, 0.52, 0.9, 'over');
    }
  }
}

/** Form 2: Crimson Sovereign Rival Ace Mech (`dir8Base: v8b_s10_ace` + dash + crescent slash + fin guards). */
function renderForm2AceMech(
  s: Readonly<BossOverlayState>,
  out: BossOverlaySprite[],
  sdx: number,
  sdy: number,
): void {
  const t = s.time;
  const tick = s.tick;
  const aceAlive = s.partAlive(F2_CORE_ID);
  const aceInfo = s.partInfo?.(F2_CORE_ID);
  const hpFrac = aceInfo?.hpFrac ?? 1;
  const [ax, ay] = partOffset(s, F2_CORE_ID, 0, 0);

  // Measure live lateral + trail velocity for dash silhouette & razor-sharp 33.75° feint dash orientation
  const vx = s.bossVx ? s.bossVx() : 0;
  let trailDx = 0;
  let trailDy = 0;
  let hasTrailVec = false;
  let speed = Math.abs(vx);
  if (s.trailPose) {
    const cur: [number, number] = [0, 0];
    const prev: [number, number] = [0, 0];
    if (s.trailPose(0, cur) && (s.trailPose(2, prev) || s.trailPose(1, prev))) {
      trailDx = cur[0] - prev[0];
      trailDy = cur[1] - prev[1];
      if (Math.hypot(trailDx, trailDy) > 0.5) {
        hasTrailVec = true;
      }
      if (s.trailPose(1, prev)) {
        const stepDist = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
        if (stepDist > speed) speed = stepDist;
      }
    }
  }
  const isDashing = s.duelState !== undefined ? s.duelState === 3 : (Math.abs(vx) >= 3.0 || speed >= 3.5);

  // Facing rotation: during `DASH` (`duelState === 3`), align strictly along the dash movement vector
  // (`trailPose` tangent or `bossVx` 4 px/tick dash vector) so 33.75° feint dashes look razor-sharp;
  // otherwise follow `partAngle1024` (with `Angle1024 - PI/2`) or player bearing.
  const rawAng = s.partAngle1024?.(F2_CORE_ID) ?? 0;
  let aceRot = 0;
  if (isDashing) {
    if (hasTrailVec) {
      aceRot = Math.atan2(trailDy, trailDx) - Math.PI / 2;
    } else if (Math.abs(vx) > 0.25) {
      const vySign = s.targetDy !== undefined && s.targetDy - ay < 0 ? -1 : 1;
      const vyEst = vySign * Math.sqrt(Math.max(0.25, 16 - vx * vx));
      aceRot = Math.atan2(vyEst, vx) - Math.PI / 2;
    } else if (rawAng !== 0) {
      aceRot = angle1024ToRad(rawAng);
    } else if (s.targetDx !== undefined && s.targetDy !== undefined) {
      aceRot = Math.atan2(s.targetDy - ay, s.targetDx - ax) - Math.PI / 2;
    }
  } else if (rawAng !== 0) {
    aceRot = angle1024ToRad(rawAng);
  } else if (s.targetDx !== undefined && s.targetDy !== undefined) {
    aceRot = Math.atan2(s.targetDy - ay, s.targetDx - ax) - Math.PI / 2;
  }

  // Unit vector pointing forward along `aceRot` (0 = south = (0, +1)) and right perpendicular
  const fwdX = -Math.sin(aceRot);
  const fwdY = Math.cos(aceRot);
  const rightX = Math.cos(aceRot);
  const rightY = Math.sin(aceRot);

  // Cloud-deck altitude wisps streaming swiftly beneath the supersonic duel
  for (let i = 0; i < 2; i++) {
    const puffAge = mod(t * 1.4 + i * 32, 64);
    const ck = Math.min(3, Math.floor(puffAge / 16));
    pushSprite(out, `cloud_${ck}`, (i === 0 ? -48 : 48), 28 - puffAge * 1.1, 'under', {
      alpha: 0.24 * (1 - puffAge / 64),
    });
  }

  if (aceAlive && !isPartHidden(s, F2_CORE_ID)) {
    // High-altitude crisp directional shadow
    if (isDashing) {
      pushSprite(out, 'ace_dash', ax + sdx * 0.55, ay + sdy * 0.55, 'shadow', {
        alpha: 0.82,
        rotation: aceRot,
      });
    } else {
      pushSprite(out, 'ace_d04', ax + sdx * 0.55, ay + sdy * 0.55, 'shadow', {
        alpha: 0.84,
        dir8Base: 'v8b_s10_ace',
        rotation: aceRot,
      });
    }

    // Twin wingtip slipstream contrails & blazing afterburner exhaust behind the Ace Mech
    const ak = (tick >> 1) & 3;
    const thrustX = ax - fwdX * 22;
    const thrustY = ay - fwdY * 22;
    pushSprite(out, `afterburner_${ak}`, thrustX, thrustY, 'under', {
      alpha: isDashing ? 1 : 0.9,
      rotation: aceRot,
      scaleX: isDashing ? 1.1 : 0.85,
      scaleY: isDashing ? 1.2 : 0.9,
    });
    pushSprite(out, isDashing ? 'corona' : 'heat', thrustX, thrustY, 'under', {
      alpha: isDashing ? 0.68 : 0.42,
      additive: true,
    });
    for (const side of [-1, 1] as const) {
      const wx = ax + rightX * (side * 16) - fwdX * 14;
      const wy = ay + rightY * (side * 16) - fwdY * 14;
      pushSprite(out, `trail_${(ak + (side > 0 ? 1 : 0)) & 3}`, wx, wy, 'under', {
        alpha: isDashing ? 0.78 : 0.48,
        rotation: aceRot,
      });
    }

    // Translucent speed afterimage during high-velocity dashes
    if (isDashing) {
      pushSprite(out, 'ace_dash', ax - fwdX * 12, ay - fwdY * 12, 'over', {
        alpha: 0.36,
        additive: true,
        tint: 0xff9a6a,
        rotation: aceRot,
      });
    }

    // Main Rival Ace Mech silhouette: `v8b_s10_ace_dash` on dash, pre-lit 8-dir `dir8Base: 'v8b_s10_ace'` otherwise
    if (isDashing) {
      pushSprite(out, 'ace_dash', ax, ay, 'top', {
        rotation: aceRot,
        flashPartId: F2_CORE_ID,
      });
    } else {
      pushSprite(out, 'ace_d04', ax, ay, 'top', {
        dir8Base: 'v8b_s10_ace',
        rotation: aceRot,
        flashPartId: F2_CORE_ID,
      });
    }

    // 120° Crescent Plasma Wing-Blade Sweep (`v8b_s10_ace_slash_0..2`):
    // Strictly gated on `BOSS_DUEL_STATE.CRESCENT` (`duelState === 5`) whenever `duelState` is provided.
    const slashActive = s.duelState !== undefined ? s.duelState === 5 : mod(tick, 42) < 9;
    if (slashActive) {
      const sk = s.duelState !== undefined ? mod(tick >> 1, 3) : Math.min(2, Math.floor(mod(tick, 42) / 3));
      pushSprite(out, `ace_slash_${sk}`, ax + fwdX * 14, ay + fwdY * 14, 'top', {
        alpha: 0.95,
        additive: true,
        rotation: aceRot,
      });
    }

    // Reactor overdrive pulse & battle distress smoke when Ace is low HP
    pushSprite(out, 'glow_amber', ax, ay, 'top', {
      alpha: 0.24 + 0.16 * (0.5 + 0.5 * Math.sin(t / 4)),
      additive: true,
    });
    if (hpFrac <= 0.45) {
      emitTrail(out, hpFrac <= 0.22 ? 'soot' : 'smoke', ax - fwdX * 6, ay - fwdY * 6, t, 2, 6, 91, 0.72, 1.0, 'over');
      if (((tick) % 10) < 4) {
        pushSprite(out, `spark_${mod(tick >> 1, 3)}`, ax + rightX * 8, ay + rightY * 8, 'top', {
          alpha: 0.88,
          additive: true,
        });
      }
    }
  } else if (!aceAlive) {
    pushSprite(out, 'ace_wreck', ax, ay, 'over');
    emitFire(out, ax, ay, t, 93, true, 'top');
  }

  // Orbiting Wing Fin Guards (`boss_s10_ace_fin_l`, `boss_s10_ace_fin_r`) using crisply scaled prism funnels
  for (let i = 0; i < F2_FINS.length; i++) {
    const f = F2_FINS[i]!;
    const bob = Math.sin(t / 10 + i * Math.PI) * 5;
    const [fx, fy] = partOffset(s, f.partId, ax + f.fallbackX, ay + f.fallbackY + bob);
    if (s.partAlive(f.partId)) {
      if (isPartHidden(s, f.partId)) continue;
      const pk = ((tick >> 1) + i * 2) & 3;
      pushSprite(out, 'prism_sat_0', fx + sdx * 0.5, fy + sdy * 0.5, 'shadow', {
        alpha: 0.72,
        scaleX: 0.75,
        scaleY: 0.75,
      });
      pushSprite(out, `trail_${pk}`, fx, fy - 10, 'under', {
        alpha: 0.44,
        scaleX: 0.7,
        scaleY: 0.55,
      });
      pushSprite(out, `prism_sat_${pk}`, fx, fy, 'top', {
        scaleX: 0.75,
        scaleY: 0.75,
        flashPartId: f.partId,
      });
      pushSprite(out, 'glow_cyan', fx, fy, 'top', {
        alpha: 0.34 + 0.2 * Math.sin(t / 4 + i * 2),
        additive: true,
      });
    } else {
      pushSprite(out, 'prism_sat_wreck', fx, fy, 'over', {
        alpha: 0.55,
        scaleX: 0.75,
        scaleY: 0.75,
        tint: 0x9aa0ae,
      });
      if (((tick + i * 7) % 16) < 5) {
        pushSprite(out, `spark_${mod((tick >> 1) + i, 3)}`, fx, fy, 'top', { alpha: 0.85, additive: true });
      }
    }
  }
}

/**
 * Pure, stateless Boss Rig v2 living overlay for S-10 3-Form Crimson Sovereign (`boss_s10_crimson_sovereign`):
 *  - **Form 0 (`formIndex === 0`):** 600 px 3-section Stratosphere Dreadnought (`dread_stern`/`dread_mid`/`dread_bow`),
 *    NB3 battle scars (`dmg_1..3`), `thruster`/`afterburner`/`cloud`, 16-dir crimson broadside turrets (`dir16Base`),
 *    prow lance, command bridge tower, and twin armored nacelles with `flashPartId` hit-flashes
 *  - **Form 1 (`formIndex === 1`):** Compact Peeling Aegis Core (`aegis_core_shell_0..2`, `aegis_core_dmg_1..3`,
 *    shedding `piece_shell_0..3`, pulsing `overdrive_veins_0..2`, `core_exposed`) + 6 orbiting 4-frame Royal Prism
 *    satellites (`prism_sat_0..3`) — ZERO Form 0 flagship hull bleed!
 *  - **Form 2 (`formIndex === 2`):** Compact Crimson Sovereign Rival Ace Mech using pre-lit 8-dir `dir8Base: 'v8b_s10_ace'`
 *    driven by `partAngle1024('boss_s10_sovereign_ace')`, switching to `v8b_s10_ace_dash` on high-velocity dashes,
 *    flashing 3-frame `v8b_s10_ace_slash_0..2` 120° crescent wing-blade sweeps, `afterburner`/`trail` exhaust, and
 *    crisply scaled orbiting fin guards — ZERO Form 0/1 hull bleed!
 *  - **Defeat Sequence:** Shattered `v8b_s10_ace_wreck` + tumbling 4-frame imperial crown (`piece_crown_0..3`) +
 *    spinning carapace shards (`piece_shell_0..3`) + stratosphere cloud plunge & finale explosions!
 */
export function v8S10Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  const t = s.time;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const split = dead && age >= HULK_AGE;
  const fade = dead ? clamp01((155 - age) / 30) : 1;
  if (fade <= 0) return;

  const entering = !dead && s.entryTicksLeft > 0;
  const entryFrac = entering ? clamp01(s.entryTicksLeft / 120) : 0;
  const distance = dead ? 1 - 0.85 * clamp01(age / 136) : 1 + 2.4 * entryFrac * entryFrac;
  const bobX = dead ? 0 : Math.round(1.2 * Math.sin(t / 84));
  const bobY = dead ? 0 : Math.round(1.6 * Math.sin(t / 60 + 1));
  const sdx = S10_SHADOW[0] * distance + bobX;
  const sdy = S10_SHADOW[1] * distance + bobY;

  if (!dead) {
    const form = resolveFormIndex(s);
    if (form === 2) {
      renderForm2AceMech(s, out, sdx, sdy);
    } else if (form === 1) {
      renderForm1AegisCore(s, out, sdx, sdy);
    } else {
      renderForm0Dreadnought(s, out, sdx, sdy, entryFrac);
    }
    return;
  }

  // ── Finale Defeat Sequence: Shattered Ace Mech + Tumbling Imperial Crown + Finale Explosions
  if (!split) {
    const wreckTint = age >= 68 ? 0xfff0cc : 0xb8b2a8;
    pushSprite(out, 'ace_wreck', sdx * 0.55, sdy * 0.55, 'shadow', { alpha: 0.84 * fade });
    pushSprite(out, 'ace_wreck', 0, 0, 'over', { alpha: fade, tint: wreckTint });
    pushSprite(out, `overdrive_veins_${Math.floor(t / 3) % 3}`, 0, 0, 'top', {
      alpha: 0.62 * fade,
      additive: true,
      scaleX: 0.45,
      scaleY: 0.45,
    });
    pushSprite(out, 'corona', 0, 0, 'top', { alpha: (0.5 + 0.35 * Math.sin(t / 2)) * fade, additive: true });
  } else {
    const u = age - HULK_AGE;
    const sink = 58;
    const v = Math.min(u, sink);

    // 4-frame tumbling imperial crown (`piece_crown_0..3`) spiraling downward with closing shadow & blaze
    const cx = Math.round(v * 0.48);
    const cy = Math.round(-22 + v * 1.45 + v * v * 0.005);
    if (u < sink) {
      const g = 1 - u / sink;
      const ck = Math.min(3, Math.floor(u / 9));
      pushSprite(out, `piece_crown_${ck}`, cx + sdx * g * 0.7, cy + sdy * g * 0.7, 'shadow', { alpha: 0.9 * fade });
      pushSprite(out, `piece_crown_${ck}`, cx, cy, 'over', { alpha: fade });
      emitFire(out, cx, cy + 4, t, 85, true, 'over', fade);
      emitTrail(out, 'bigsoot', cx, cy - 8, t, 2, 6, 86, 0.88 * fade, 1.0, 'over');
    }

    // 4 spinning carapace shards (`piece_shell_0..3`) bursting outward
    const shardAlpha = clamp01(1 - u / 54) * fade;
    if (shardAlpha > 0) {
      for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI * 2 + 0.6;
        const dist = 16 + u * 1.35;
        const sx = Math.cos(ang) * dist;
        const sy = Math.sin(ang) * dist + u * 0.4;
        const rot = (k % 2 === 0 ? 1 : -1) * u * 0.05;
        pushSprite(out, `piece_shell_${k}`, sx + sdx * 0.4, sy + sdy * 0.4, 'shadow', {
          alpha: 0.65 * shardAlpha,
          rotation: rot,
        });
        pushSprite(out, `piece_shell_${k}`, sx, sy, 'under', {
          alpha: shardAlpha,
          rotation: rot,
        });
      }
    }

    pushSprite(out, 'scorch_0', -16, 10, 'over', { alpha: 0.75 * fade });
    pushSprite(out, 'scorch_1', 18, -12, 'over', { alpha: 0.72 * fade });

    // Cloud deck swallows the falling Sovereign hulk
    if (age > 106) {
      const w = clamp01((age - 106) / 20) * clamp01((168 - age) / 18);
      for (let c = 0; c < 6; c++) {
        pushSprite(out, `cloud_${c % 2 ? 3 : 2}`, (c - 2.5) * 20, 20 + (c % 2 ? -6 : 6), 'top', { alpha: w });
      }
    }
  }

  // Glorious finale chain fires, bigsoot plumes, electric sparks & flying debris
  const finaleSpots: readonly (readonly [number, number])[] = [
    [-22, -14], [24, -10], [-18, 18], [20, 16], [0, -24], [0, 22], [-34, 2], [34, -2],
  ];
  for (let i = 0; i < finaleSpots.length; i++) {
    const [fx, fy] = finaleSpots[i]!;
    if (age < i * 4) continue;
    emitFire(out, fx, fy, t, 95 + i, i % 2 === 0, 'top', fade);
    if (i % 2 === 0) emitTrail(out, 'bigsoot', fx + 3, fy - 8, t, 2, 7, 105 + i, 0.88 * fade, 1.1, 'top');
  }
  const cyc = Math.floor(t / 5);
  if (h01(cyc + 77) < 0.72) {
    pushSprite(
      out,
      `spark_${mod(Math.floor(t / 3), 3)}`,
      (h01(cyc * 9) - 0.5) * 110,
      (h01(cyc * 11) - 0.5) * 96,
      'top',
      { alpha: fade, additive: true },
    );
  }
  if (h01(cyc + 31) < 0.65) {
    pushSprite(
      out,
      `debris_${mod(cyc, 4)}`,
      (h01(cyc * 3) - 0.5) * 150,
      (h01(cyc * 5) - 0.5) * 125,
      'under',
      { alpha: fade },
    );
  }
}

export const BOSS_S10_VISUAL_SPEC: BossVisualSpec = {
  bossId: ID,
  sectorId: 'sec_10_apex_overlord' as BossVisualSpec['sectorId'],
  layer: 'air',
  hullSpriteId: NO_STATIC_SPRITE,
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: sid('v8b_s10_ace_wreck'),
  animatedLayers: [],
  scarLayers: [],
  cores,
  parts,
  shadowParts: [],
  trackRuts: [],
  arcSocketOffsets: [
    [0, 0],
    [-54, 42],
    [54, 42],
    [-54, -39],
    [54, -39],
    [0, 148],
    [-76, -152],
    [76, -152],
  ],
  chainBlastPoints: [
    [-34, -18], [34, -18], [-28, 16], [28, 16], [-18, -26], [18, -26], [-24, 0],
    [24, 0], [-14, 24], [14, 24], [0, -30], [0, 28], [-10, -8], [0, 0],
  ],
  jetOverdrive: {
    jetPhaseIndex: 1,
    overdrivePhaseIndex: 2,
    thrusterTickShift: 0,
    overdriveLightRgb: [1, 0.54, 0.2],
    overdriveLightIntensity: 0.66,
    afterburnerOffsets: S10_BOOMS,
  },
  overlay: v8S10Overlay,
  hulkWhole: true,
};
