import type {
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossPartPose,
  BossVisualSpec,
} from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';

const sid = (id: string): SpriteId => id as SpriteId;
const ID = 'boss_s9_aegis_monolith';
const CORE_ID = 'boss_s9_aegis_monolith_core';
const HULK_AGE = 82;

/** Vault damage spots [x, y, radius, tier, shape, angle] across the 96x92 obsidian reactor keep. */
export const S9_DAMAGE = [
  [-28, -28, 6, 1, 'crater', 0.35],
  [30, 22, 6, 1, 'streak', -0.42],
  [26, -26, 8, 2, 'breach', -0.28],
  [-24, 30, 8, 2, 'crater', 0.65],
  [-36, -8, 9, 3, 'breach', 0.15],
  [22, 32, 9, 3, 'streak', -0.58],
  [0, 22, 8, 3, 'breach', 0.0],
  [34, -12, 8, 3, 'crater', -0.75],
] as const;

export const S9_FISSURES: readonly (readonly (readonly [number, number])[])[] = [
  [[-38, -26], [-28, -18], [-18, -12], [-10, -6]],
  [[10, 12], [18, 20], [26, 28], [32, 36]],
];

/** Beveled corner hydraulic clamp beacons on the 96x92 reactor vault. */
export const S9_BEACONS = [[-38, -36], [38, -36], [-36, 36], [36, 36]] as const;
export const S9_FRACTURE_SLOPE = -0.38;

/** Twin upper reactor exhaust conduits on the 96x92 vault crown. */
const VAULT_STACKS = [[-18, -42], [18, -42]] as const;

const CARRIAGES = [
  { partId: 'boss_s9_carriage_l', side: -1, fallbackX: -74, fallbackY: 12 },
  { partId: 'boss_s9_carriage_r', side: 1, fallbackX: 74, fallbackY: 12 },
] as const;

const PORTCULLIS_LEAVES = [
  { partId: 'boss_s9_portcullis_l', fallbackX: -36, fallbackY: 44 },
  { partId: 'boss_s9_portcullis_c', fallbackX: 0, fallbackY: 46 },
  { partId: 'boss_s9_portcullis_r', fallbackX: 36, fallbackY: 44 },
] as const;

const SPOTLIGHTS = [
  { partId: 'boss_s9_spotlight_l', side: -1, fallbackX: -52, fallbackY: -26 },
  { partId: 'boss_s9_spotlight_r', side: 1, fallbackX: 52, fallbackY: -26 },
] as const;

const parts: BossVisualSpec['parts'] = [
  ...SPOTLIGHTS.map((sp) => ({
    partId: sp.partId,
    armorGroup: 0,
    offsetX: sp.fallbackX,
    offsetY: sp.fallbackY,
    aimsAtPlayer: false,
    hideWhenWrecked: true,
    liveSpriteId: sid('v8b_s9_spotlight_live'),
    wreckedSpriteId: sid('v8b_s9_spotlight_wreck'),
  })),
  ...CARRIAGES.map((c) => ({
    partId: c.partId,
    armorGroup: 0,
    offsetX: c.fallbackX,
    offsetY: c.fallbackY,
    aimsAtPlayer: false,
    hideWhenWrecked: true,
    liveSpriteId: sid('v8b_s9_rail_carriage'),
    wreckedSpriteId: sid('v8b_s9_rail_carriage_wreck'),
  })),
  ...PORTCULLIS_LEAVES.map((leaf) => ({
    partId: leaf.partId,
    armorGroup: 0,
    offsetX: leaf.fallbackX,
    offsetY: leaf.fallbackY,
    aimsAtPlayer: false,
    hideWhenWrecked: true,
    liveSpriteId: sid('v8b_s9_portcullis_leaf_open'),
    wreckedSpriteId: sid('v8b_s9_portcullis_leaf_wreck'),
  })),
];

const cores: BossVisualSpec['cores'] = [
  {
    corePartId: CORE_ID,
    armorGroup: 0,
    offsetX: 0,
    offsetY: 0,
    lockedSpriteId: sid('v8b_s9_piston_core_0'),
    baySpriteId: sid('v8b_s9_piston_core_1'),
    exposedSpriteId: sid('v8b_s9_piston_core_2'),
    coreLightRgb: [1.0, 0.72, 0.24],
    coreLightRadius2x: 136,
    coreLightIntensity: 0.6,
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
    id: sid(`v8b_s9_${name}`),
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
  if (opts?.flashPartId !== undefined) sprite.flashPartId = opts.flashPartId;
  out.push(sprite);
}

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
  layer: BossOverlayLayer = 'top',
  alpha = 1,
): void {
  const k = big ? (Math.floor(time / 3) + seed) & 3 : mod(Math.floor(time / 3) + seed, 6);
  pushSprite(out, 'glow_amber', x, y - 4, layer, { alpha: (big ? 0.48 : 0.34) * alpha, additive: true });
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
  const glowName = kind === 'cyan' ? 'glow_cyan' : kind === 'red' ? 'glow_red' : 'glow_amber';
  pushSprite(out, glowName, x, y, 'top', { alpha: 0.38 * glowScale, additive: true });
}

function isPartHidden(s: Readonly<BossOverlayState>, partId: string): boolean {
  const p = s.partPresence?.(partId) ?? 0;
  return p === 1 || p === 3;
}

/** Resolve live or last-live part offset so moving rail carriages, leaves & spotlights never snap on death. */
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

/**
 * Pure, stateless Boss Rig v2 living overlay for S-9 "THE GATEKEEPER" (`boss_s9_aegis_monolith`):
 *  - Recessed 96x92 obsidian-and-gold Piston Reactor Vault (`v8b_s9_reactor_vault`) with animated
 *    3-stage pulsing piston core (`v8b_s9_piston_core_0..2`) + `v8b_s9_corona`/`v8b_s9_heat` overdrive glow
 *  - Live-tracked Side-Trench Rail Carriages (`boss_s9_carriage_l/r`): ground shadow (`v8b_s9_carriage_shadow`),
 *    carriage hull + HP-tiered damage scars (`v8b_s9_rail_carriage_dmg_1..2`) + animated bogie rail sparks
 *    (`v8b_s9_rail_spark_0..3`) + hit-flash (`flashPartId`), swapping to smoking wreck at `lastPartOffset`
 *  - 3-Leaf Armored Portcullis (`boss_s9_portcullis_l/c/r`): closed/open leaf switching via `partShutterOpen`,
 *    hit-flash (`flashPartId`), swapping to shattered sparking wreck on break
 *  - Parabolic Spotlight Emitters (`boss_s9_spotlight_l/r`): live lens glint (`v8b_s9_glow_amber`) + hit-flash
 *    or sparking shattered housing (`v8b_s9_spotlight_wreck`)
 *  - Cracking bastion collapse defeat sequence with tumbling `piece_bastion_l/r`, `piece_portcullis`, and vault fires
 */
export function v8S9Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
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
  const entryLead = entering ? Math.min(20, Math.round(s.entryTicksLeft * 0.18)) : 0;

  // Vault contact shadow (suppressed once split-hulk wreck takes over)
  if (!hulk && !isPartHidden(s, CORE_ID)) {
    pushSprite(out, 'shadow', 10, 12 + entryLead, 'shadow', { alpha: 0.9 * fade });
  }
  if (hulk) {
    pushSprite(out, 'scorch_0', -28, 16, 'under', { alpha: 0.85 * fade });
    pushSprite(out, 'scorch_1', 30, -14, 'under', { alpha: 0.82 * fade });
  }

  if (!dead) {
    let leavesAlive = 0;
    for (let i = 0; i < PORTCULLIS_LEAVES.length; i++) {
      if (s.partAlive(PORTCULLIS_LEAVES[i]!.partId)) leavesAlive++;
    }
    let carriagesAlive = 0;
    for (let i = 0; i < CARRIAGES.length; i++) {
      if (s.partAlive(CARRIAGES[i]!.partId)) carriagesAlive++;
    }

    const coreAlive = s.partAlive(CORE_ID);
    const coreInfo = s.partInfo?.(CORE_ID);
    const coreHpFrac = coreInfo?.hpFrac ?? 1;
    const [cx, cy] = partOffset(s, CORE_ID, 0, 0);
    const exposed = leavesAlive === 0 || phase >= 2 || coreHpFrac < 0.7;
    const pulse = 0.5 + 0.5 * Math.sin(t / (exposed ? 4 : 7));

    // ── Animated 3-stage Piston Reactor Core (`v8b_s9_piston_core_0..2`)
    if (coreAlive && !isPartHidden(s, CORE_ID)) {
      let pistonStage: 0 | 1 | 2;
      if (exposed) {
        const cycle = [1, 2, 2, 1] as const;
        pistonStage = cycle[(tick >> 2) & 3]!;
      } else if (leavesAlive < 3 || phase >= 1) {
        const cycle = [0, 1, 2, 1] as const;
        pistonStage = cycle[(tick >> 3) & 3]!;
      } else {
        pistonStage = (tick % 72) < 20 ? 1 : 0;
      }
      pushSprite(out, `piston_core_${pistonStage}`, cx, cy, 'top', { flashPartId: CORE_ID });
      if (exposed) {
        pushSprite(out, 'corona', cx, cy, 'top', { alpha: 0.44 + 0.3 * pulse, additive: true });
        pushSprite(out, 'heat', cx, cy, 'top', { alpha: 0.36 + 0.24 * (1 - pulse), additive: true });
      } else if (pistonStage >= 1) {
        pushSprite(out, 'heat', cx, cy, 'top', { alpha: 0.24 + 0.16 * pulse, additive: true });
      }
    } else if (!coreAlive) {
      emitFire(out, cx, cy, t, 11, true, 'top');
      emitPuffs(out, 'bigsoot', cx + 2, cy - 8, t, 2, 7, 13, 'top', 0.88, 0.36, 0.18);
    }

    // ── Side-Trench Rail Carriages (`boss_s9_carriage_l`, `boss_s9_carriage_r`)
    for (let i = 0; i < CARRIAGES.length; i++) {
      const c = CARRIAGES[i]!;
      const [px, py] = partOffset(s, c.partId, c.fallbackX, c.fallbackY);
      const alive = s.partAlive(c.partId);
      if (alive) {
        if (isPartHidden(s, c.partId)) continue;
        const info = s.partInfo?.(c.partId);
        const hpFrac = info?.hpFrac ?? 1;
        pushSprite(out, 'carriage_shadow', px + 8, py + 10 + entryLead, 'shadow', { alpha: 0.84 });
        pushSprite(out, 'rail_carriage', px, py, 'top', { flashPartId: c.partId });
        if (hpFrac <= 0.38) {
          pushSprite(out, 'rail_carriage_dmg_2', px, py, 'top');
          emitPuffs(out, 'soot', px + c.side * 3, py - 8, t, 2, 7, 21 + i, 'top', 0.78, 0.32, c.side * 0.14);
          if (((tick + i * 7) % 14) < 5) {
            pushSprite(out, `spark_${mod((tick >> 1) + i, 3)}`, px, py + 4, 'top', { alpha: 0.9, additive: true });
          }
        } else if (hpFrac <= 0.72) {
          pushSprite(out, 'rail_carriage_dmg_1', px, py, 'top');
          emitPuffs(out, 'smoke', px + c.side * 2, py - 6, t, 1, 7, 25 + i, 'top', 0.56, 0.34, c.side * 0.1);
        }
        // Capacitor coil shimmer + animated wheel-rail contact sparks along both bogies
        pushSprite(out, 'glow_cyan', px, py - 4, 'top', {
          alpha: 0.24 + 0.18 * Math.sin(t / 5 + i * 2),
          additive: true,
        });
        const sk = ((tick >> 1) + i * 2) & 3;
        const gliding = Math.abs(py - c.fallbackY) > 1.5 || phase >= 1 || ((tick + i * 9) % 16) < 10;
        if (gliding) {
          pushSprite(out, `rail_spark_${sk}`, px + c.side * 15, py + 18, 'top', { alpha: 0.92, additive: true });
          pushSprite(out, `rail_spark_${(sk + 2) & 3}`, px + c.side * 15, py - 18, 'top', { alpha: 0.78, additive: true });
        }
      } else {
        pushSprite(out, 'rail_carriage_wreck', px, py, 'over');
        emitFire(out, px, py - 2, t, 31 + i, true, 'top');
        emitPuffs(out, 'soot', px + 2, py - 10, t, 3, 7, 35 + i, 'top', 0.84, 0.36, 0.16);
      }
    }

    // ── 3-Leaf Armored Portcullis (`boss_s9_portcullis_l/c/r`)
    for (let i = 0; i < PORTCULLIS_LEAVES.length; i++) {
      const leaf = PORTCULLIS_LEAVES[i]!;
      const [px, py] = partOffset(s, leaf.partId, leaf.fallbackX, leaf.fallbackY);
      const alive = s.partAlive(leaf.partId);
      if (alive) {
        if (isPartHidden(s, leaf.partId)) continue;
        const info = s.partInfo?.(leaf.partId);
        const hpFrac = info?.hpFrac ?? 1;
        const open = s.partShutterOpen ? s.partShutterOpen(leaf.partId) : false;
        // Portcullis leaf sprites are 48 px wide; `scaleX: 0.72` (~34.6 px) prevents overlap at ±36 px spacing.
        pushSprite(out, 'portcullis_leaf_closed', px + 6, py + 8 + entryLead, 'shadow', {
          alpha: 0.72,
          scaleX: 0.72,
        });
        pushSprite(out, open ? 'portcullis_leaf_open' : 'portcullis_leaf_closed', px, py, 'top', {
          scaleX: 0.72,
          flashPartId: leaf.partId,
        });
        const blink = ((tick + i * 7) % (open ? 14 : 32)) < (open ? 7 : 10);
        emitLamp(out, open ? 'cyan' : 'amber', px, py - 11, blink, open ? 1.25 : 0.9);
        if (hpFrac <= 0.5 && ((tick + i * 5) % 12) < 4) {
          pushSprite(out, `spark_${mod((tick >> 1) + i, 3)}`, px + (i - 1) * 6, py, 'top', { alpha: 0.88, additive: true });
        }
      } else {
        pushSprite(out, 'portcullis_leaf_wreck', px, py, 'over', { scaleX: 0.72 });
        if (((tick + i * 11) % 18) < 8) {
          pushSprite(out, `spark_${mod((tick >> 1) + i, 3)}`, px, py - 2, 'top', { alpha: 0.9, additive: true });
        }
        emitFire(out, px, py + 2, t, 41 + i, false, 'top', 0.9);
        emitPuffs(out, 'soot', px + 1, py - 6, t, 2, 7, 45 + i, 'top', 0.78, 0.34, 0.14);
      }
    }

    // ── Parabolic Spotlight Emitters (`boss_s9_spotlight_l`, `boss_s9_spotlight_r`)
    for (let i = 0; i < SPOTLIGHTS.length; i++) {
      const sp = SPOTLIGHTS[i]!;
      const [px, py] = partOffset(s, sp.partId, sp.fallbackX, sp.fallbackY);
      const alive = s.partAlive(sp.partId);
      if (alive) {
        if (isPartHidden(s, sp.partId)) continue;
        pushSprite(out, 'spotlight_live', px + 5, py + 6 + entryLead, 'shadow', { alpha: 0.78 });
        pushSprite(out, 'spotlight_live', px, py, 'top', { flashPartId: sp.partId });
        const glint = 0.36 + 0.22 * (0.5 + 0.5 * Math.sin(t / 4 + i * Math.PI));
        pushSprite(out, 'glow_amber', px, py, 'top', { alpha: glint, additive: true });
        pushSprite(out, 'lamp_white_on', px, py, 'top', { alpha: 0.55 });
      } else {
        pushSprite(out, 'spotlight_wreck', px, py, 'over');
        if (((tick + i * 9) % 20) < 6) {
          pushSprite(out, `spark_${mod((tick >> 1) + i, 3)}`, px, py, 'top', { alpha: 0.86, additive: true });
        }
        emitPuffs(out, 'smoke', px, py - 4, t, 1, 7, 51 + i, 'top', 0.58, 0.32, sp.side * 0.1);
      }
    }

    // ── Vault Exhaust Conduits & Corner Bastion Warning Beacons
    const alarm = exposed || carriagesAlive === 0;
    for (let i = 0; i < VAULT_STACKS.length; i++) {
      const [sx, sy] = VAULT_STACKS[i]!;
      const plume = tier >= 2 || alarm ? 'soot' : 'smoke';
      emitPuffs(out, plume, sx, sy, t, tier >= 2 ? 3 : 2, 7, 55 + i, 'over', tier >= 2 ? 0.78 : 0.54, 0.36, 0.14);
    }
    for (let i = 0; i < S9_BEACONS.length; i++) {
      const [bx, by] = S9_BEACONS[i]!;
      const on = ((tick + i * 9) % (alarm ? 14 : 34)) < (alarm ? 7 : 12);
      const kind = alarm ? 'red' : bx < 0 ? 'amber' : 'cyan';
      emitLamp(out, kind, bx, by, on, alarm ? 1.35 : 1);
    }

    // ── Progressive Vault Damage Smoke / Soot / Fires
    for (let i = 0; i < S9_DAMAGE.length; i++) {
      const [dx, dy, r, k] = S9_DAMAGE[i]!;
      if (k > tier) continue;
      if (k === 3) emitFire(out, dx, dy, t, 60 + i, r >= 9, 'over');
      if (k >= 2) emitPuffs(out, 'soot', dx + 2, dy - 4, t, 2, 7, 70 + i, 'over', 0.78, 0.34, 0.16);
      else emitPuffs(out, 'smoke', dx, dy - 2, t, 2, 6, 80 + i, 'over', 0.54, 0.36, 0.12);
    }
  } else {
    // ── Defeat Sequence: Cracking Bastion Collapse, Tumbling Chunks & Roaring Vault Fires
    if (hulk) {
      const u = age - HULK_AGE;
      const drift = Math.min(34, u * 0.56);
      const lx = -38 - drift * 0.76;
      const ly = -14 - drift * 0.24;
      const rx = 38 + drift * 0.76;
      const ry = 10 + drift * 0.3;
      const px = drift * 0.14;
      const py = 36 + drift * 0.62;
      const rotL = -Math.min(0.45, u * 0.012);
      const rotR = Math.min(0.45, u * 0.012);
      const rotP = Math.min(0.55, u * 0.016);

      pushSprite(out, 'piece_bastion_l', lx + 9, ly + 11, 'shadow', { alpha: 0.78 * fade, rotation: rotL });
      pushSprite(out, 'piece_bastion_r', rx + 9, ry + 11, 'shadow', { alpha: 0.78 * fade, rotation: rotR });
      pushSprite(out, 'piece_portcullis', px + 7, py + 9, 'shadow', { alpha: 0.72 * fade, rotation: rotP });

      pushSprite(out, 'piece_bastion_l', lx, ly, 'under', { alpha: fade, rotation: rotL });
      pushSprite(out, 'piece_bastion_r', rx, ry, 'under', { alpha: fade, rotation: rotR });
      pushSprite(out, 'piece_portcullis', px, py, 'over', { alpha: fade, rotation: rotP });

      emitFire(out, lx + 4, ly + 4, t, 87, false, 'over', fade);
      emitFire(out, rx - 4, ry - 4, t, 88, false, 'over', fade);
      emitFire(out, px, py, t, 89, false, 'top', fade);
    } else {
      // Pre-split vault collapse: flaring unstable piston core & sparking side rails
      const k = (tick >> 1) & 3;
      pushSprite(out, 'corona', 0, 0, 'top', { alpha: (0.65 + 0.3 * Math.sin(t / 2)) * fade, additive: true });
      pushSprite(out, `rail_spark_${k}`, -44, 6, 'top', { alpha: 0.9 * fade, additive: true });
      pushSprite(out, `rail_spark_${(k + 2) & 3}`, 44, -6, 'top', { alpha: 0.9 * fade, additive: true });
    }

    for (let i = 0; i < S9_DAMAGE.length; i++) {
      const [dx, dy] = S9_DAMAGE[i]!;
      if (age < i * 4) continue;
      emitFire(out, dx, dy, t, 95 + i, i % 2 === 0, 'top', fade);
      if (i % 2 === 0) emitPuffs(out, 'bigsoot', dx + 3, dy - 8, t, 2, 7, 105 + i, 'top', 0.88 * fade, 0.36, 0.2);
    }
    const cyc = Math.floor(t / 5);
    if (h01(cyc + 77) < 0.7) {
      pushSprite(
        out,
        `spark_${mod(Math.floor(t / 3), 3)}`,
        (h01(cyc * 9) - 0.5) * 145,
        (h01(cyc * 11) - 0.5) * 115,
        'top',
        { alpha: fade, additive: true },
      );
    }
    if (h01(cyc + 31) < 0.6) {
      pushSprite(
        out,
        `debris_${mod(cyc, 4)}`,
        (h01(cyc * 3) - 0.5) * 185,
        (h01(cyc * 5) - 0.5) * 140,
        'under',
        { alpha: fade },
      );
    }
  }
}

export const BOSS_S9_VISUAL_SPEC: BossVisualSpec = {
  bossId: ID,
  sectorId: 'sec_9_iron_bastion' as BossVisualSpec['sectorId'],
  layer: 'ground',
  hullSpriteId: sid('v8b_s9_reactor_vault'),
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: sid('v8b_s9_wreck'),
  animatedLayers: [],
  scarLayers: [{ tierSprites: [sid('v8b_s9_dmg_1'), sid('v8b_s9_dmg_2'), sid('v8b_s9_dmg_3')], offsetX: 0, offsetY: 0 }],
  cores,
  parts,
  shadowParts: [],
  trackRuts: [],
  arcSocketOffsets: [
    [0, 0],
    [-74, 12],
    [74, 12],
    [-36, 44],
    [0, 46],
    [36, 44],
    [-52, -26],
    [52, -26],
  ],
  chainBlastPoints: [
    [-74, 12], [-52, -26], [-36, 44], [-34, -20], [-26, 24], [-14, -36], [0, 46],
    [0, 0], [14, -36], [26, 24], [34, -20], [36, 44], [52, -26], [74, 12],
  ],
  overlay: v8S9Overlay,
  hulkWhole: true,
  overlayDrawsShutteredParts: true,
  overlayDrawsLiveParts: true,
};
