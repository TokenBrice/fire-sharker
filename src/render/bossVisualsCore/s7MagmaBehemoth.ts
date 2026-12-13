import type {
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossVisualSpec,
} from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';

const sid = (id: string): SpriteId => id as SpriteId;
const ID = 'boss_s7_magma_behemoth';
const HULK_AGE = 82;

/** Damage spots [x, y, radius, tier, shape, angle] shared with tools/spritegen/units/bossS7/behemoth.ts. */
export const S7_DAMAGE = [
  [-24, -44, 6, 1, 'crater', -0.4],
  [66, 30, 6, 1, 'streak', 0.7],
  [-50, 4, 8, 2, 'breach', -0.25],
  [28, -42, 8, 2, 'crater', 0.55],
  [6, 52, 9, 3, 'breach', 0.12],
  [-70, -32, 9, 3, 'streak', -0.65],
  [62, -6, 8, 3, 'breach', 0.42],
  [-38, 42, 8, 3, 'crater', -0.85],
] as const;

export const S7_FISSURES: readonly (readonly (readonly [number, number])[])[] = [
  [[-64, -22], [-46, -12], [-28, -20], [-14, -8]],
  [[58, 12], [44, 24], [26, 32], [12, 46], [4, 62]],
];

export const S7_TRACKS = [[-86, -41], [86, -41], [-86, 41], [86, 41]] as const;
export const S7_GRATES = [[-21, -51], [21, -51], [-12, 42], [12, 42]] as const;
export const S7_BEACONS = [[-77, 41], [77, 41]] as const;
export const S7_FRACTURE_SLOPE = -0.58;

const parts = (['turret_fl', 'turret_fr', 'kiln_l', 'kiln_r'] as const).map((name, i) => ({
  partId: `${ID}_${name}`,
  armorGroup: 0,
  aimsAtPlayer: i < 2,
  offsetX: (i < 2 ? 34 : 44) * (i % 2 ? 1 : -1),
  offsetY: i < 2 ? 22 : -14,
  liveSpriteId: sid(`v8b_s7_${name}`),
  wreckedSpriteId: sid(`v8b_s7_turret_wreck_${i % 2}`),
}));

function h01(n: number): number {
  let v = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d);
  v ^= v >>> 15;
  v = Math.imul(v, 0x165667b1);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}
const mod = (a: number, n: number): number => ((a % n) + n) % n;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

function pushSprite(
  out: BossOverlaySprite[],
  name: string,
  x: number,
  y: number,
  layer: BossOverlayLayer,
  alpha = 1,
  additive = false,
  tint = 0xffffff,
): void {
  out.push({
    id: sid(`v8b_s7_${name}`),
    x: Math.round(x),
    y: Math.round(y),
    layer,
    alpha: clamp01(alpha),
    additive,
    tint,
  });
}

function emitPuffs(
  out: BossOverlaySprite[],
  prefix: string,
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

function emitLamp(
  out: BossOverlaySprite[],
  kind: 'amber' | 'red',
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
  pushSprite(out, kind === 'red' ? 'glow_red' : 'glow_amber', x, y, 'top', 0.36 * glowScale, true);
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
  const k = (Math.floor(time / 3) + seed) & 3;
  pushSprite(out, 'glow_amber', x, y - 4, layer, (big ? 0.48 : 0.32) * alpha, true);
  pushSprite(out, `${big ? 'blaze' : 'fire'}_${k}`, x, y, layer, alpha);
}

/**
 * Bespoke living overlay for S-7 Caldera Behemoth:
 *  - Tread ash plumes at y=+63 (heavy on entry and Phase 3)
 *  - 2 amber blink lamps at rear grates (±21, -51) + 2 red corner-pod beacons (±77, +41)
 *  - Stack exhaust soot/bigsoot scaling with scarTier
 *  - Phase 1 shutter warning lights, Phase 2 blazing kiln pour animation (±44, -14),
 *    Phase 3 3-frame magma-crack hull fissure overlay
 *  - Defeat breakup with 3 detached chunks (piece_pod_l, piece_pod_r, piece_kiln), scorch, sparks & debris
 */
export function v8S7Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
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

  // Ground contact shadow (leads slightly down-screen during entrance).
  if (!hulk) {
    const lead = entering ? Math.min(26, Math.round(s.entryTicksLeft * 0.22)) : 0;
    pushSprite(out, 'shadow', 10, 12 + lead, 'shadow', 0.9 * fade);
  }

  // Tread ash kicked up behind the lower tracks at y=+63.
  if (!dead) {
    const heavy = entering || phase >= 2;
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      emitPuffs(out, 'ash', side * 86, 63, t, heavy ? 3 : 2, heavy ? 5 : 7, 5 + i, 'under', heavy ? 0.62 : 0.36, -0.45, side * 0.14);
    }
  } else if (hulk) {
    pushSprite(out, 'scorch_0', -34, 18, 'under', 0.85 * fade);
    pushSprite(out, 'scorch_1', 42, -20, 'under', 0.82 * fade);
  }

  if (!dead) {
    // Rear furnace grates: glowing heat, rising embers, and stack soot scaling with scarTier.
    for (let i = 0; i < S7_GRATES.length; i++) {
      const [gx, gy] = S7_GRATES[i]!;
      const heatAlpha = (phase >= 2 ? 0.46 : phase >= 1 ? 0.38 : 0.28) + 0.14 * Math.sin(t / 8 + gx);
      pushSprite(out, 'heat', gx, gy, 'over', heatAlpha, true);
      const eAge = mod(t + i * 9 + 42, 32);
      pushSprite(out, 'ember', gx + Math.sin(eAge / 4 + i) * 4, gy - eAge * 0.68, 'over', 1 - eAge / 32, true);
      if (i < 2) {
        // Rear upper grates (±21, -51) vent exhaust plumes that darken as scarTier climbs.
        const plumeKind = tier >= 2 || phase >= 2 ? 'bigsoot' : tier >= 1 ? 'soot' : 'smoke';
        emitPuffs(out, plumeKind, gx + (i ? 2 : -2), gy - 5, t, phase >= 2 ? 4 : 3, 6, 11 + i, 'over', 0.82, 0.42, 0.18);
      }
    }

    // 2 amber blink lamps at rear grates (±21, -51) + 2 red beacons on corner pods.
    const fast = entering || phase >= 2;
    const grateBlink = fast ? (tick % 14) < 7 : (tick % 40) < 12;
    emitLamp(out, 'amber', -21, -51, grateBlink, phase >= 1 ? 1.3 : 1);
    emitLamp(out, 'amber', 21, -51, fast ? !grateBlink : ((tick + 20) % 40) < 12, phase >= 1 ? 1.3 : 1);
    for (let i = 0; i < S7_BEACONS.length; i++) {
      const [bx, by] = S7_BEACONS[i]!;
      const on = ((tick + i * 16) % (phase >= 1 ? 24 : 44)) < 10;
      emitLamp(out, 'red', bx, by, on, phase >= 1 ? 1.3 : 1);
    }

    // Phase 3 (phaseIndex >= 2): 3-frame molten magma-crack fissure overlay across the hull.
    if (phase >= 2) {
      const fk = Math.floor(t / 5) % 3;
      pushSprite(out, `fissure_${fk}`, 0, 0, 'over', 0.82 + 0.18 * Math.sin(t / 5), true);
    }

    // Hardpoints: shutter warning lights (Phase 1+), blazing kiln pour animation (Phase 2+), and wreck fires.
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]!;
      const { partId, offsetX: px, offsetY: py } = p;
      if (!s.partAlive(partId)) {
        emitFire(out, px, py, t, 30 + i, i >= 2, 'top');
        emitPuffs(out, 'soot', px + 2, py - 6, t, 2, 7, 40 + i, 'top', 0.82, 0.34, 0.16);
      } else if (s.partShutterOpen?.(partId) === false) {
        pushSprite(out, 'cover', px, py, 'top');
        // Phase 1+ shutter warning blink light on sealed armor cover.
        emitLamp(out, 'amber', px, py - 8, ((tick + i * 8) % 20) < 10, 1.1);
      } else if (!p.aimsAtPlayer) {
        // Kilns at (±44, -14): synchronized 4-frame magma pour pulse (intensified in Phase 2+).
        const pourWindow = (tick + (px < 0 ? 0 : 90)) % 180;
        const pouring = phase >= 1 || pourWindow < 72;
        if (pouring) {
          const pk = (Math.floor(t / 4) + i) & 3;
          pushSprite(out, `pour_${pk}`, px, py + 4, 'top', phase >= 1 ? 0.96 : 0.72);
          pushSprite(out, 'heat', px, py, 'top', (phase >= 1 ? 0.56 : 0.36) + 0.16 * Math.sin(t / 5 + px), true);
        } else {
          pushSprite(out, 'heat', px, py, 'top', 0.28 + 0.12 * Math.sin(t / 7 + px), true);
        }
      }
    }

    // Central caldera reactor core breathing light.
    pushSprite(out, 'heat', 0, 0, 'top', (phase >= 2 ? 0.36 : 0.22) + 0.1 * Math.sin(t / 6), true);

    // Progressive hull scar smoke / soot / fires.
    for (let i = 0; i < S7_DAMAGE.length; i++) {
      const [dx, dy, r, k] = S7_DAMAGE[i]!;
      if (k > tier) continue;
      if (k === 3) emitFire(out, dx, dy, t, 60 + i, r >= 8, 'over');
      if (k >= 2) emitPuffs(out, 'soot', dx + 2, dy - 4, t, 2, 7, 70 + i, 'over', 0.78, 0.32, 0.16);
      else emitPuffs(out, 'smoke', dx, dy - 2, t, 2, 6, 80 + i, 'over', 0.52, 0.36, 0.12);
    }
  } else {
    // Defeat sequence & hull breakup (3 detached wreck chunks: piece_pod_l, piece_pod_r, piece_kiln).
    if (hulk) {
      const u = age - HULK_AGE;
      const drift = Math.min(34, u * 0.58);
      pushSprite(out, 'piece_pod_l', -82 - drift * 0.85, 36 + drift * 0.42, 'under', fade);
      pushSprite(out, 'piece_pod_r', 82 + drift * 0.8, -36 - drift * 0.35, 'under', fade);
      pushSprite(out, 'piece_kiln', -42 - drift * 0.45, -18 - drift * 0.55, 'over', fade);
      emitFire(out, -82 - drift * 0.6, 34 + drift * 0.3, t, 91, false, 'over', fade);
      emitFire(out, 80 + drift * 0.6, -34 - drift * 0.25, t, 92, false, 'over', fade);
    }
    for (let i = 0; i < S7_DAMAGE.length; i++) {
      const [dx, dy] = S7_DAMAGE[i]!;
      if (age < i * 4) continue;
      emitFire(out, dx, dy, t, 100 + i, i % 2 === 0, 'top', fade);
      if (i % 2 === 0) emitPuffs(out, 'bigsoot', dx + 3, dy - 8, t, 2, 7, 110 + i, 'top', 0.88 * fade, 0.36, 0.2);
    }
    const cyc = Math.floor(t / 5);
    if (h01(cyc + 77) < 0.65) {
      pushSprite(
        out,
        `spark_${mod(Math.floor(t / 3), 3)}`,
        (h01(cyc * 9) - 0.5) * 165,
        (h01(cyc * 11) - 0.5) * 125,
        'top',
        fade,
      );
    }
    if (h01(cyc + 31) < 0.55) {
      pushSprite(
        out,
        `debris_${mod(cyc, 4)}`,
        (h01(cyc * 3) - 0.5) * 210,
        (h01(cyc * 5) - 0.5) * 160,
        'under',
        fade,
      );
    }
  }
}

export const BOSS_S7_VISUAL_SPEC: BossVisualSpec = {
  bossId: ID,
  sectorId: 'sec_7_volcanic_caldera' as BossVisualSpec['sectorId'],
  layer: 'ground',
  hullSpriteId: sid('v8b_s7_hull'),
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: sid('v8b_s7_wreck'),
  animatedLayers: S7_TRACKS.map(([offsetX, offsetY]) => ({
    offsetX,
    offsetY,
    mirrorX: false,
    placement: 'under_hull',
    tickShift: 1,
    frames: [0, 1, 2, 3, 4, 5, 6, 7].map((k) => sid(`v8b_s7_tread_${k}`)),
  })),
  scarLayers: [{ tierSprites: [sid('v8b_s7_dmg_1'), sid('v8b_s7_dmg_2'), sid('v8b_s7_dmg_3')], offsetX: 0, offsetY: 0 }],
  cores: [{
    corePartId: `${ID}_core`,
    armorGroup: 0,
    offsetX: 0,
    offsetY: 0,
    lockedSpriteId: sid('v8b_s7_core_locked'),
    baySpriteId: sid('v8b_s7_core_bay'),
    exposedSpriteId: sid('v8b_s7_core_exposed'),
    shutter: {
      leftSpriteId: sid('v8b_s7_shutter_l'),
      rightSpriteId: sid('v8b_s7_shutter_r'),
      pocketHalfWPx: 15,
      maxVisibleH2x: 56,
      retractFactor: 0.84,
    },
    coreLightRgb: [1, 0.56, 0.16],
    coreLightRadius2x: 148,
    coreLightIntensity: 0.58,
    emitsTelegraph: true,
  }],
  parts,
  shadowParts: [],
  overlayDrawsShutteredParts: true,
  trackRuts: [-86, 86].map((offsetX) => ({ offsetX, startOffsetY: 63, widthPx: 26, maxLengthPx: 56 })),
  arcSocketOffsets: [[0, 0], [-34, 22], [34, 22], [-44, -14], [44, -14]],
  chainBlastPoints: [
    [-84, -42], [-82, 36], [-54, -16], [-38, 24], [-24, -50], [-14, 46], [0, -26],
    [10, 44], [24, -52], [34, 22], [48, -16], [82, 40], [86, -38], [0, 0],
  ],
  overlay: v8S7Overlay,
  hulkWhole: true,
};
