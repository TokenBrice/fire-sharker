import { h01, mod, spriteWriter } from './overlay';
import type {
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossPartVisualSpec,
  BossVisualSpec,
} from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';

const sid = (id: string): SpriteId => id as SpriteId;
const ID = 'boss_s8_storm_kraken';
const CORE_ID = `${ID}_core`;
const HULK_AGE = 82;

type KrakenArmKind = 'lasher' | 'grappler' | 'siphon';

interface KrakenArmSpec {
  readonly partId: string;
  readonly kind: KrakenArmKind;
  readonly side: -1 | 1;
  /** Mantle shoulder socket `[x, y]` in logical px relative to boss origin. */
  readonly shoulderX: number;
  readonly shoulderY: number;
  /** Default live claw tip `[x, y]` when live `partInfo` is unavailable. */
  readonly tipX: number;
  readonly tipY: number;
}

/** Mantle vertical offset shifting the painted eye socket (+22 on sprite) directly onto the live (0, 0) sim core. */
const MANTLE_OFFSET_Y = -22;

/** Exact locked Tempest Maw 6-tentacle articulated arm rig (shoulder sockets shifted with mantle + inboard grapplers). */
export const S8_TENTACLE_ARMS: readonly KrakenArmSpec[] = [
  { partId: 'boss_s8_arm_lasher_l', kind: 'lasher', side: -1, shoulderX: -38, shoulderY: 12 + MANTLE_OFFSET_Y, tipX: -76, tipY: 56 },
  { partId: 'boss_s8_arm_lasher_r', kind: 'lasher', side: 1, shoulderX: 38, shoulderY: 12 + MANTLE_OFFSET_Y, tipX: 76, tipY: 56 },
  { partId: 'boss_s8_arm_grappler_l', kind: 'grappler', side: -1, shoulderX: -28, shoulderY: 28 + MANTLE_OFFSET_Y, tipX: -84, tipY: 74 },
  { partId: 'boss_s8_arm_grappler_r', kind: 'grappler', side: 1, shoulderX: 28, shoulderY: 28 + MANTLE_OFFSET_Y, tipX: 84, tipY: 74 },
  { partId: 'boss_s8_arm_siphon_l', kind: 'siphon', side: -1, shoulderX: -30, shoulderY: 42 + MANTLE_OFFSET_Y, tipX: -54, tipY: 88 },
  { partId: 'boss_s8_arm_siphon_r', kind: 'siphon', side: 1, shoulderX: 30, shoulderY: 42 + MANTLE_OFFSET_Y, tipX: 54, tipY: 88 },
];

/** Eye-lens aperture aligns directly with the live (0, 0) sim core once the mantle sits at `hullOffsetY: -22`. */
const EYE_OFFSET_X = 0;
const EYE_OFFSET_Y = 0;

/** Dorsal Tesla crown anchor & brass prong glow points on `v8b_s8_kraken_mantle` (shifted by `MANTLE_OFFSET_Y`). */
const CROWN_Y = -48 + MANTLE_OFFSET_Y;
const CROWN_PRONGS: readonly (readonly [number, number])[] = [
  [-22, -48 + MANTLE_OFFSET_Y],
  [0, -56 + MANTLE_OFFSET_Y],
  [22, -48 + MANTLE_OFFSET_Y],
];

/** Mantle carapace telemetry lamps `[x, y]` (shifted by `MANTLE_OFFSET_Y`). */
const MANTLE_LAMPS: readonly (readonly [number, number])[] = [
  [-26, -34 + MANTLE_OFFSET_Y],
  [26, -34 + MANTLE_OFFSET_Y],
  [-40, -10 + MANTLE_OFFSET_Y],
  [40, -10 + MANTLE_OFFSET_Y],
];

/** Battle scar emitter anchors `[x, y, radius, tier]` aligned to `v8b_s8_dmg_1..3` at `hullOffsetY: -22`. */
export const S8_MANTLE_SCARS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-20, -14 + MANTLE_OFFSET_Y, 6, 1],
  [24, -10 + MANTLE_OFFSET_Y, 6, 1],
  [-26, 12 + MANTLE_OFFSET_Y, 7, 2],
  [26, 16 + MANTLE_OFFSET_Y, 7, 2],
  [-16, -32 + MANTLE_OFFSET_Y, 8, 3],
  [14, 34 + MANTLE_OFFSET_Y, 8, 3],
  [0, -18 + MANTLE_OFFSET_Y, 8, 3],
];

/** Four spline interpolation parameters along each shoulder->tip quadratic tentacle chain. */
const LINK_STEPS: readonly number[] = [0.16, 0.38, 0.62, 0.84];

// ── Retained legacy geometry constants (imported by `tools/spritegen/units/bossS8/kraken.ts` & dossier/art-bible tools) ──

export const S8_DAMAGE = [
  [-80, 6, 6, 1, 'streak', 0.45],
  [52, -50, 6, 1, 'crater', -0.5],
  [-46, -42, 8, 2, 'breach', 0.3],
  [76, 22, 8, 2, 'streak', -0.62],
  [-58, 46, 9, 3, 'breach', 0.78],
  [8, -32, 9, 3, 'crater', -0.22],
  [74, -28, 9, 3, 'breach', -0.45],
  [-74, -36, 7, 3, 'streak', 0.35],
] as const;

export const S8_FISSURES: readonly (readonly (readonly [number, number])[])[] = [
  [[62, -62], [74, -46], [84, -28], [94, -12]],
  [[-42, 32], [-52, 46], [-56, 62]],
];

export const S8_BEACONS = [[-94, -44], [94, -44], [-53, 54], [53, 54]] as const;
export const S8_MASTS = [[-79, -66], [79, -66]] as const;
export const S8_RADAR = [0, -46] as const;
export const S8_FRACTURE_SLOPE = 0.44;

// ── BossVisualSpec parts table (exact locked Tempest Maw arm IDs, verbatim manifest sprite IDs) ──

function clawSpriteFor(kind: KrakenArmKind): SpriteId {
  if (kind === 'lasher') return sid('v8b_s8_claw_lasher');
  if (kind === 'grappler') return sid('v8b_s8_claw_grappler_open');
  return sid('v8b_s8_claw_siphon');
}

const parts: readonly BossPartVisualSpec[] = S8_TENTACLE_ARMS.map((arm): BossPartVisualSpec => ({
  partId: arm.partId,
  armorGroup: 0,
  offsetX: arm.tipX,
  offsetY: arm.tipY,
  liveSpriteId: clawSpriteFor(arm.kind),
  wreckedSpriteId: sid('v8b_s8_stump_wreck'),
  aimsAtPlayer: false,
  hideWhenWrecked: true,
}));

// ── Deterministic stateless overlay helpers (zero module-level mutable state) ──

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

const pushSprite = spriteWriter('v8b_s8_');

function emitPuffs(
  out: BossOverlaySprite[],
  prefix: 'smoke' | 'soot' | 'bigsoot',
  x: number,
  y: number,
  time: number,
  count: number,
  ticksPer: number,
  seed: number,
  layer: BossOverlayLayer,
  alpha: number,
  rise: number,
  drift: number,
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
      x + age * drift + (j - 0.5) * 4,
      y - age * rise,
      layer,
      alpha * (k >= frames - 2 ? 0.68 : 1),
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
  layer: BossOverlayLayer = 'top',
  alpha = 1,
): void {
  const k = mod(Math.floor(time / 3) + seed, 6);
  pushSprite(out, 'glow_amber', x, y - 4, layer, (big ? 0.48 : 0.32) * alpha, true, 0xffffff, {
    scaleX: big ? 1.25 : 1,
    scaleY: big ? 1.25 : 1,
  });
  pushSprite(out, `fire_${k}`, x, y, layer, alpha, false, 0xffffff, {
    scaleX: big ? 1.2 : 1,
    scaleY: big ? 1.25 : 1,
  });
}

function emitLamp(
  out: BossOverlaySprite[],
  kind: 'cyan' | 'red' | 'amber',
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
  const glowName = kind === 'cyan' ? 'glow_cyan' : kind === 'red' ? 'glow_red' : 'glow_amber';
  pushSprite(out, glowName, x, y, 'top', 0.38 * glowScale, true);
}

/** Emit concentric expanding sonar ping rings (`v8b_s8_sonar_ring_0..2`) during diving/surfacing. */
function emitSonarRings(
  out: BossOverlaySprite[],
  x: number,
  y: number,
  time: number,
  warning: boolean,
  seed: number,
  fade: number,
): void {
  const mantle = seed === 0;
  const ringCount = warning || mantle ? 3 : 2;
  const period = warning ? 36 : 48;
  for (let r = 0; r < ringCount; r++) {
    const phaseU = mod(time + r * (period / ringCount) + seed * 9, period) / period;
    const frame = Math.min(2, Math.floor(phaseU * 3));
    const scale = mantle ? 1 + phaseU * 1.4 : (warning ? 0.85 : 0.72) + phaseU * (warning ? 0.75 : 0.55);
    const alpha = (1 - phaseU * 0.65) * (warning ? 0.94 : mantle ? 0.88 : 0.72) * fade;
    pushSprite(out, `sonar_ring_${frame}`, x, y, 'under', alpha, true, 0xffffff, {
      scaleX: scale,
      scaleY: scale,
    });
  }
  const pingPulse = 0.44 + 0.3 * Math.sin(time * (warning ? 0.34 : 0.2) + seed);
  pushSprite(out, 'glow_cyan', x, y, 'under', pingPulse * fade, true, 0xffffff, {
    scaleX: warning ? 1.4 : 1.1,
    scaleY: warning ? 1.4 : 1.1,
  });
}

/**
 * Draw one 4-link curved quadratic-spline articulated tentacle chain from mantle shoulder socket
 * `(sx, sy)` to live claw tip `(tx, ty)`, with pre-lit 16-dir links (`dir16Base: 'v8b_s8_tentacle_link'`),
 * armored brass knuckle mid-joint, bespoke claw tip, sea shadows, and per-arm hit-flash (`flashPartId`).
 */
function emitTentacleChain(
  out: BossOverlaySprite[],
  arm: KrakenArmSpec,
  armIdx: number,
  tx: number,
  ty: number,
  time: number,
  tick: number,
  phase: number,
  holdingMine: boolean,
  fade: number,
): void {
  const sx = arm.shoulderX;
  const sy = arm.shoulderY;
  const vx = tx - sx;
  const vy = ty - sy;
  const dist = Math.hypot(vx, vy) || 1;

  // Outward perpendicular normal bulging cleanly away from the mantle centerline.
  let nx = -vy / dist;
  let ny = vx / dist;
  if (nx * arm.side < 0) {
    nx = -nx;
    ny = -ny;
  }

  const waveSpeed = phase >= 2 ? 0.11 : 0.068;
  const distDamp = clamp01(dist / 24);
  const waveAmp = (phase >= 2 ? 10 : 6) * distDamp;
  const baseBulge = dist < 24 ? dist * 0.28 : Math.min(34, Math.max(12, dist * 0.32));
  const bulge = baseBulge + Math.sin(time * waveSpeed + armIdx * 1.4) * waveAmp;

  const p1x = (sx + tx) * 0.5 + nx * bulge;
  const p1y = (sy + ty) * 0.5 + ny * bulge;

  // 4 pre-lit 16-dir tentacle links along quadratic Bezier P0 -> P1 -> P2:
  // inner 2 links tuck beneath the armored mantle rim (`'under'`); outer 2 rise cleanly onto `'over'`.
  for (let k = 0; k < LINK_STEPS.length; k++) {
    const u = LINK_STEPS[k]!;
    const inv = 1 - u;
    const lx = inv * inv * sx + 2 * inv * u * p1x + u * u * tx;
    const ly = inv * inv * sy + 2 * inv * u * p1y + u * u * ty;
    const dxdt = 2 * inv * (p1x - sx) + 2 * u * (tx - p1x);
    const dydt = 2 * inv * (p1y - sy) + 2 * u * (ty - p1y);
    const linkRot = Math.atan2(dydt, dxdt) - Math.PI / 2;
    const linkLayer: BossOverlayLayer = k < 2 ? 'under' : 'over';

    pushSprite(out, 'tentacle_link_d08', lx + 5, ly + 7, 'shadow', 0.56 * fade, false, 0xffffff, {
      dir16Base: 'v8b_s8_tentacle_link',
      rotation: linkRot,
    });
    pushSprite(out, 'tentacle_link_d08', lx, ly, linkLayer, fade, false, 0xffffff, {
      dir16Base: 'v8b_s8_tentacle_link',
      rotation: linkRot,
      flashPartId: arm.partId,
    });
  }

  // Armored brass elbow knuckle at quadratic midpoint u = 0.5 (scaled to 0.7× and suppressed when compressed < 24 px).
  if (dist >= 24) {
    const kx = 0.25 * sx + 0.5 * p1x + 0.25 * tx;
    const ky = 0.25 * sy + 0.5 * p1y + 0.25 * ty;
    pushSprite(out, 'tentacle_knuckle', kx + 5, ky + 7, 'shadow', 0.6 * fade, false, 0xffffff, {
      scaleX: 0.7,
      scaleY: 0.7,
    });
    pushSprite(out, 'tentacle_knuckle', kx, ky, 'over', fade, false, 0xffffff, {
      scaleX: 0.7,
      scaleY: 0.7,
      flashPartId: arm.partId,
    });
  }

  // Bespoke tip claw oriented along end tangent (P2 - P1).
  const clawRot = Math.atan2(ty - p1y, tx - p1x) - Math.PI / 2;
  let clawName: string;
  if (arm.kind === 'lasher') {
    clawName = 'claw_lasher';
  } else if (arm.kind === 'grappler') {
    clawName = holdingMine ? 'claw_grappler_closed' : 'claw_grappler_open';
  } else {
    clawName = 'claw_siphon';
  }

  pushSprite(out, clawName, tx + 5, ty + 7, 'shadow', 0.62 * fade, false, 0xffffff, {
    rotation: clawRot,
  });
  pushSprite(out, clawName, tx, ty, 'over', fade, false, 0xffffff, {
    rotation: clawRot,
    flashPartId: arm.partId,
  });

  // Subtle weapon-role atmospheric glint at active claw tips.
  if (arm.kind === 'siphon') {
    const siphonPulse = 0.36 + 0.24 * Math.sin(time * 0.24 + armIdx);
    pushSprite(out, 'glow_cyan', tx, ty, 'top', siphonPulse * fade, true, 0xffffff, {
      scaleX: phase >= 2 ? 1.35 : 1.05,
      scaleY: phase >= 2 ? 1.35 : 1.05,
    });
  } else if (arm.kind === 'lasher' && phase >= 1 && ((tick + armIdx * 7) % 24) < 8) {
    pushSprite(out, `spark_${mod(Math.floor(time / 2) + armIdx, 3)}`, tx, ty, 'top', 0.85 * fade, true);
  }
}

/**
 * Bespoke living 16-bit articulated overlay for S-8 Tempest Maw (`boss_s8_storm_kraken`):
 *  - Abyssal storm bow-wake (`v8b_s8_surge_foam_0..3`) beneath hull & soft sea shadows
 *  - Crackling dorsal Tesla crown (`v8b_s8_tesla_crown_0..3`), P3 Maelstrom storm arcs (`v8b_s8_storm_arc_0..3`),
 *    and concentric expanding sonar rings (`v8b_s8_sonar_ring_0..2`) during diving/surfacing (`presence === 2 | 3`)
 *  - 6 sweeping 4-link curved tentacle chains (`v8b_s8_tentacle_base`, `dir16Base: 'v8b_s8_tentacle_link'`,
 *    `v8b_s8_tentacle_knuckle`, bespoke Lasher/Grappler/Siphon claws + `flashPartId`), plus sparking severed
 *    stumps (`v8b_s8_stump_wreck` + sparks + soot) at the shoulder sockets when an arm is severed
 *  - Defeat mantle breakup with tumbling `v8b_s8_piece_mantle_l/r` & `v8b_s8_piece_crown`, rising steam & fire
 */
export function v8S8Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const hulk = dead && age >= HULK_AGE;
  const fade = dead ? clamp01((155 - age) / 30) : 1;
  if (fade <= 0) return;

  const entering = !dead && s.entryTicksLeft > 0;
  const tier = dead ? 3 : s.scarTier;
  const phase = s.phaseIndex;
  const corePresence = dead ? 0 : (s.hullPresence ?? s.partPresence?.(CORE_ID) ?? 0);
  const mantleVisible = !hulk && corePresence !== 1 && corePresence !== 3;

  // 1. Subsurface / Surfacing Sonar Dive concentric rings (`presence === 2 || 3`).
  if (!dead && (corePresence === 2 || corePresence === 3)) {
    if (corePresence === 3) {
      // Keep only the mantle shape below the surface, without the lit eye, scars or crown.
      pushSprite(out, 'kraken_mantle', 0, MANTLE_OFFSET_Y, 'under', 0.28, false, 0x1e4c63);
      const foam = (tick >> 2) & 3;
      pushSprite(out, `surge_foam_${foam}`, 0, 34 + MANTLE_OFFSET_Y, 'under', 0.62);
      pushSprite(out, `surge_foam_${(foam + 2) & 3}`, 0, -28 + MANTLE_OFFSET_Y, 'under', 0.42, false, 0xffffff, {
        scaleX: 0.88, scaleY: -0.68,
      });
      // Small air bubbles rise between the two foam crests.
      for (let i = 0; i < 6; i++) {
        const u = mod(t + i * 6, 36) / 36;
        const size = 0.16 + u * 0.18;
        pushSprite(out, 'sonar_ring_0', (i - 2.5) * 13 + 3 * Math.sin(t * 0.12 + i), 26 + MANTLE_OFFSET_Y - u * 54,
          'under', 0.7 * (1 - u), false, 0x9feaff, { scaleX: size, scaleY: size });
      }
    }
    emitSonarRings(out, 0, 8, t, corePresence === 2, 0, fade);
    if (corePresence === 2) {
      pushSprite(out, `surge_foam_${(tick >> 1) & 3}`, 0, 36 + MANTLE_OFFSET_Y, 'under', 0.84 * fade);
    }
  }

  // 2. Mantle sea shadow & pulsing ocean storm bow-wake (`layer: 'under'`).
  if (mantleVisible) {
    pushSprite(out, 'shadow', 6, 8 + MANTLE_OFFSET_Y, 'shadow', 0.68 * fade);
    const foamFrame = (tick >> 2) & 3;
    const foamAlpha = (entering || phase >= 2 ? 0.94 : 0.82) * fade;
    pushSprite(out, `surge_foam_${foamFrame}`, 0, 46 + MANTLE_OFFSET_Y, 'under', foamAlpha);
    pushSprite(out, `surge_foam_${(foamFrame + 2) & 3}`, 0, -44 + MANTLE_OFFSET_Y, 'under', 0.44 * fade, false, 0xffffff, {
      scaleX: 0.86,
      scaleY: -0.72,
    });
  }

  if (hulk) {
    pushSprite(out, 'scorch_0', -36, 12 + MANTLE_OFFSET_Y, 'under', 0.74 * fade);
    pushSprite(out, 'scorch_1', 38, -14 + MANTLE_OFFSET_Y, 'under', 0.72 * fade);
    pushSprite(out, `surge_foam_${(tick >> 2) & 3}`, 0, 44 + MANTLE_OFFSET_Y, 'under', 0.76 * fade);
  }

  if (!dead) {
    // 3. Multi-segment sweeping tentacle chains (all 6 arms).
    let liveArms = 0;
    for (let i = 0; i < S8_TENTACLE_ARMS.length; i++) {
      const arm = S8_TENTACLE_ARMS[i]!;
      const armAlive = s.partAlive(arm.partId);
      const armPresence = armAlive ? (s.partPresence?.(arm.partId) ?? corePresence) : corePresence;

      if (mantleVisible) {
        if (armAlive) {
          pushSprite(out, 'tentacle_base', arm.shoulderX, arm.shoulderY, 'under', fade, false, 0xffffff, {
            scaleX: 0.7,
            scaleY: 0.7,
            flashPartId: arm.partId,
          });
        } else {
          pushSprite(out, 'stump_wreck', arm.shoulderX, arm.shoulderY, 'over', fade);
          if (((tick + i * 7) % 14) < 6) {
            pushSprite(out, `spark_${mod(Math.floor(t / 3) + i, 3)}`, arm.shoulderX, arm.shoulderY, 'top', 0.92 * fade, true);
            pushSprite(out, 'glow_cyan', arm.shoulderX, arm.shoulderY, 'top', 0.45 * fade, true);
          }
          emitPuffs(out, 'soot', arm.shoulderX + arm.side * 2, arm.shoulderY - 5, t, 2, 7, 30 + i, 'top', 0.82 * fade, 0.34, arm.side * 0.14);
          if ((i & 1) === 0) {
            emitFire(out, arm.shoulderX, arm.shoulderY, t, 20 + i, false, 'top', 0.88 * fade);
          }
        }
      }

      if (!armAlive) continue;
      liveArms++;

      const info = s.partInfo?.(arm.partId) ?? null;
      const sweepX = arm.tipX + Math.sin(t * 0.055 + i * 1.1) * 10 * arm.side;
      const sweepY = arm.tipY + Math.cos(t * 0.045 + i * 0.9) * 8;
      const tx = info !== null ? info.dx : sweepX;
      const ty = info !== null ? info.dy : sweepY;

      if (armPresence === 2 || armPresence === 3) {
        emitSonarRings(out, tx, ty, t, armPresence === 2, i + 1, 0.82 * fade);
        if (armPresence === 3) continue;
      }
      if (armPresence === 1) continue;

      // Older overlay callers expose only the mechanical shutter pose.
      const holdingMine = s.partHoldingMine?.(arm.partId) ?? (s.partShutterOpen?.(arm.partId) === false);
      emitTentacleChain(out, arm, i, tx, ty, t, tick, phase, holdingMine, fade);
    }

    // 4. Mantle atmospheric FX (when surfaced / live).
    if (corePresence === 0) {
      // Dorsal Tesla crown crackling across brass prongs.
      const crownFrame = (tick >> 2) & 3;
      const crownAlpha = (phase >= 2 ? 0.98 : phase >= 1 ? 0.86 : 0.72) * fade;
      pushSprite(out, `tesla_crown_${crownFrame}`, 0, CROWN_Y, 'over', crownAlpha, true);
      for (let i = 0; i < CROWN_PRONGS.length; i++) {
        const [px, py] = CROWN_PRONGS[i]!;
        const glowA = (0.34 + 0.22 * Math.sin(t * 0.24 + i * 1.7)) * (phase >= 2 ? 1.2 : 1);
        pushSprite(out, 'glow_cyan', px, py, 'top', glowA * fade, true);
      }

      // P3 Maelstrom storm arcs (plus intermittent P2 surges).
      if (phase >= 2 || (phase >= 1 && (tick % 44) < 18)) {
        const ak = (tick >> 1) & 3;
        const arcAlpha = (phase >= 2 ? 0.94 : 0.72) * fade;
        pushSprite(out, `storm_arc_${ak}`, 0, -24 + MANTLE_OFFSET_Y, 'top', arcAlpha, true);
        if (phase >= 2) {
          pushSprite(out, `storm_arc_${(ak + 2) & 3}`, 0, 18 + MANTLE_OFFSET_Y, 'top', 0.84 * fade, true, 0xffffff, {
            rotation: Math.sin(t * 0.08) * 0.22,
          });
        }
      }

      // Eye-lens abyssal core glow (brightens when arms are severed or in P3 Maelstrom).
      const eyeIntensity = (liveArms === 0 || phase >= 2 ? 0.58 : 0.28) + 0.16 * Math.sin(t * 0.22);
      const eye = s.partInfo?.(CORE_ID);
      pushSprite(out, 'glow_cyan', eye?.dx ?? 0, eye?.dy ?? 0, 'top', eyeIntensity * fade, true, 0xffffff, {
        scaleX: liveArms === 0 || phase >= 2 ? 1.45 : 1.1,
        scaleY: liveArms === 0 || phase >= 2 ? 1.45 : 1.1,
      });

      // Carapace navigation & storm warning lamps.
      for (let i = 0; i < MANTLE_LAMPS.length; i++) {
        const [lx, ly] = MANTLE_LAMPS[i]!;
        const period = phase >= 2 ? 18 : 34;
        const on = ((tick + i * 9) % period) < (phase >= 2 ? 9 : 12);
        const kind = liveArms === 0 ? 'red' : i < 2 ? 'cyan' : 'amber';
        emitLamp(out, kind, lx, ly, on, phase >= 2 ? 1.3 : 1);
      }

      // Progressive mantle damage smoke, soot, fires & electrical shorts.
      for (let i = 0; i < S8_MANTLE_SCARS.length; i++) {
        const [dx, dy, r, k] = S8_MANTLE_SCARS[i]!;
        if (k > tier) continue;
        if (k === 3) {
          emitFire(out, dx, dy, t, 50 + i, r >= 8, 'over');
          if (((tick + i * 5) % 16) < 5) {
            pushSprite(out, `spark_${mod(Math.floor(t / 3) + i, 3)}`, dx, dy, 'top', 0.88, true);
          }
        }
        if (k >= 2) emitPuffs(out, 'soot', dx + 2, dy - 4, t, 2, 7, 60 + i, 'over', 0.78, 0.34, 0.16);
        else emitPuffs(out, 'smoke', dx, dy - 2, t, 2, 6, 70 + i, 'over', 0.54, 0.36, 0.12);
      }
    }
  } else {
    // 5. Defeat sequence: crackling mantle collapse, tumbling mantle/crown chunks, rising steam & fire!
    if (!hulk) {
      // Severe electrical overload crackling across the dying mantle before split breakup.
      const ak = (tick >> 1) & 3;
      pushSprite(out, `tesla_crown_${ak}`, 0, CROWN_Y, 'top', 0.9 * fade, true);
      if ((tick % 8) < 5) {
        pushSprite(out, `storm_arc_${(ak + 1) & 3}`, 0, -10 + MANTLE_OFFSET_Y, 'top', 0.88 * fade, true);
      }
      for (let i = 0; i < S8_TENTACLE_ARMS.length; i++) {
        const arm = S8_TENTACLE_ARMS[i]!;
        pushSprite(out, 'stump_wreck', arm.shoulderX, arm.shoulderY, 'over', fade);
        if (age >= i * 6) {
          emitPuffs(out, 'soot', arm.shoulderX, arm.shoulderY - 4, t, 1, 7, 80 + i, 'top', 0.78 * fade, 0.36, arm.side * 0.14);
        }
      }
    } else {
      const u = age - HULK_AGE;
      const drift = Math.min(38, u * 0.62);
      const mlX = -38 - drift * 0.86;
      const mlY = 14 + MANTLE_OFFSET_Y + drift * 0.44;
      const mlRot = -0.18 - u * 0.015;
      const mrX = 38 + drift * 0.82;
      const mrY = 10 + MANTLE_OFFSET_Y + drift * 0.48;
      const mrRot = 0.22 + u * 0.014;
      const crX = drift * 0.32;
      const crY = -44 + MANTLE_OFFSET_Y - drift * 0.56;
      const crRot = 0.15 + u * 0.018;

      pushSprite(out, 'piece_mantle_l', mlX + 6, mlY + 8, 'shadow', 0.62 * fade, false, 0xffffff, { rotation: mlRot });
      pushSprite(out, 'piece_mantle_r', mrX + 6, mrY + 8, 'shadow', 0.62 * fade, false, 0xffffff, { rotation: mrRot });
      pushSprite(out, 'piece_crown', crX + 6, crY + 8, 'shadow', 0.62 * fade, false, 0xffffff, { rotation: crRot });

      pushSprite(out, 'piece_mantle_l', mlX, mlY, 'under', fade, false, 0xffffff, { rotation: mlRot });
      pushSprite(out, 'piece_mantle_r', mrX, mrY, 'under', fade, false, 0xffffff, { rotation: mrRot });
      pushSprite(out, 'piece_crown', crX, crY, 'over', fade, false, 0xffffff, { rotation: crRot });

      // Rising ocean steam & breakup fire off tumbling mantle halves.
      emitPuffs(out, 'smoke', mlX, mlY - 6, t, 2, 6, 121, 'over', 0.68 * fade, 0.44, -0.12);
      emitPuffs(out, 'smoke', mrX, mrY - 6, t, 2, 6, 122, 'over', 0.68 * fade, 0.44, 0.12);
      emitFire(out, crX, crY, t, 123, false, 'top', fade);
    }

    for (let i = 0; i < S8_MANTLE_SCARS.length; i++) {
      const [dx, dy] = S8_MANTLE_SCARS[i]!;
      if (age < i * 4) continue;
      emitFire(out, dx, dy, t, 90 + i, (i & 1) === 0, 'top', fade);
      if ((i & 1) === 0) {
        emitPuffs(out, 'bigsoot', dx + 3, dy - 8, t, 2, 7, 100 + i, 'top', 0.86 * fade, 0.38, 0.2);
      } else {
        emitPuffs(out, 'smoke', dx - 2, dy - 6, t, 2, 6, 110 + i, 'over', 0.62 * fade, 0.44, -0.1);
      }
    }

    const cyc = Math.floor(t / 5);
    if (h01(cyc + 77) < 0.7) {
      pushSprite(
        out,
        `spark_${mod(Math.floor(t / 3), 3)}`,
        (h01(cyc * 9) - 0.5) * 130,
        (h01(cyc * 11) - 0.5) * 120,
        'top',
        fade,
        true,
      );
    }
    if (h01(cyc + 31) < 0.56) {
      pushSprite(
        out,
        `debris_${mod(cyc, 4)}`,
        (h01(cyc * 3) - 0.5) * 165,
        (h01(cyc * 5) - 0.5) * 145,
        'under',
        fade,
      );
    }
  }
}

export const BOSS_S8_VISUAL_SPEC: BossVisualSpec = {
  bossId: ID,
  sectorId: 'sec_8_tempest_trench' as BossVisualSpec['sectorId'],
  layer: 'ground',
  hullSpriteId: sid('v8b_s8_kraken_mantle'),
  hullOffsetX: 0,
  hullOffsetY: MANTLE_OFFSET_Y,
  splitHulkSpriteId: sid('v8b_s8_wreck'),
  animatedLayers: [],
  scarLayers: [
    {
      tierSprites: [sid('v8b_s8_dmg_1'), sid('v8b_s8_dmg_2'), sid('v8b_s8_dmg_3')],
      offsetX: 0,
      offsetY: MANTLE_OFFSET_Y,
    },
  ],
  cores: [
    {
      corePartId: CORE_ID,
      armorGroup: 0,
      offsetX: EYE_OFFSET_X,
      offsetY: EYE_OFFSET_Y,
      lockedSpriteId: sid('v8b_s8_eye_closed'),
      baySpriteId: sid('v8b_s8_eye_closed'),
      exposedSpriteId: sid('v8b_s8_eye_open'),
      coreLightRgb: [0.22, 0.88, 1.0],
      coreLightRadius2x: 152,
      coreLightIntensity: 0.62,
      emitsTelegraph: true,
    },
  ],
  parts,
  shadowParts: [],
  trackRuts: [],
  arcSocketOffsets: [
    [EYE_OFFSET_X, EYE_OFFSET_Y],
    ...S8_TENTACLE_ARMS.map((arm) => [arm.shoulderX, arm.shoulderY] as const),
  ],
  chainBlastPoints: [
    [-28, 6],
    [-38, -10],
    [-30, 20],
    [-26, -56],
    [-16, -70],
    [0, -70],
    [16, -70],
    [26, -56],
    [38, -10],
    [28, 6],
    [30, 20],
    [-16, -6],
    [16, -6],
    [EYE_OFFSET_X, EYE_OFFSET_Y],
  ],
  overlay: v8S8Overlay,
  hulkWhole: true,
  overlayDrawsLiveParts: true,
};
