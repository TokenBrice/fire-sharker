import type {
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossVisualSpec,
} from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';

const sid = (id: string): SpriteId => id as SpriteId;
const ID = 'boss_s8_storm_kraken';
const HULK_AGE = 82;

/** Damage spots [x, y, radius, tier, shape, angle] shared with tools/spritegen/units/bossS8/kraken.ts. */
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

const sockets = [
  ['turret_fl', -44, 24],
  ['turret_fr', 44, 24],
  ['turret_rl', -48, -18],
  ['turret_rr', 48, -18],
  ['catapult_l', -22, -24],
  ['catapult_r', 22, -24],
] as const;

// Rear batteries (turret_rl / turret_rr) fire fixed south curtains: aimsAtPlayer = false.
const parts = sockets.map(([name, offsetX, offsetY], i) => ({
  partId: `${ID}_${name}`,
  armorGroup: 0,
  offsetX,
  offsetY,
  aimsAtPlayer: i < 2,
  liveSpriteId: sid(`v8b_s8_${name.replace('catapult', 'cat')}`),
  wreckedSpriteId: sid(`v8b_s8_${i < 4 ? 'turret' : 'cat'}_wreck_${i % 2}`),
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
    id: sid(`v8b_s8_${name}`),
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
  pushSprite(out, 'glow_amber', x, y - 4, layer, (big ? 0.45 : 0.3) * alpha, true);
  pushSprite(out, `${big ? 'blaze' : 'fire'}_${k}`, x, y, layer, alpha);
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

/**
 * Bespoke living overlay for S-8 Tempest Supercarrier:
 *  - Twin hull ocean wakes + 4-frame bow spray/splash at (±53, 67)
 *  - 6-frame catapult launch steam drifting down the flight deck (y=-24..+20)
 *  - 4-frame storm arc lightning crackling between deck masts (±79, -66) from phaseIndex >= 1
 *  - 16-frame rotating radar dish (stalls & smokes at scarTier >= 3), deck warning lamps
 *  - Battle soot/bigsoot, scorch, sparks, debris & 3 sheared wreck chunks (piece_prow_l, piece_prow_r, piece_island)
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

  if (!hulk) {
    pushSprite(out, 'shadow', 5, 6, 'shadow', 0.64 * fade);
  }

  // Twin hull wakes & 4-frame bow spray/splash at (±53, 67).
  for (const side of [-1, 1] as const) {
    const churn = (tick >> 2) + (side > 0 ? 2 : 0);
    pushSprite(out, `wake_${churn & 3}`, side * 53, 67, 'under', 0.9 * fade);
    pushSprite(out, `wake_${(churn + 1) & 3}`, side * 66, -53, 'under', 0.54 * fade);
    if (!hulk) {
      pushSprite(out, `spray_${(tick >> 1) & 3}`, side * 53, 67, 'over', (entering ? 0.95 : 0.82) * fade);
    }
  }

  if (hulk) {
    pushSprite(out, 'scorch_0', -46, 10, 'under', 0.72 * fade);
    pushSprite(out, 'scorch_1', 48, -14, 'under', 0.72 * fade);
  }

  if (!dead) {
    // Rotating radar dish (jams and smokes once scarTier hits 3).
    const radarFrame = tier >= 3 ? 3 : ((tick >> 2) & 15);
    pushSprite(out, `radar_${radarFrame}`, S8_RADAR[0], S8_RADAR[1], 'over');
    if (tier >= 3) {
      emitPuffs(out, 'soot', S8_RADAR[0] + 2, S8_RADAR[1] - 4, t, 2, 7, 17, 'top', 0.8, 0.34, 0.16);
    }

    // 4-frame storm arc lightning crackling between the twin stern masts (±79, -66) from Phase 2+.
    if (phase >= 1) {
      const stormActive = phase >= 2 || (tick % 36) < 22;
      if (stormActive) {
        const ak = (tick >> 1) & 3;
        const arcAlpha = phase >= 2 ? 0.94 : 0.78;
        pushSprite(out, `storm_arc_${ak}`, 0, -66, 'top', arcAlpha, true);
        for (const [mx, my] of S8_MASTS) {
          pushSprite(out, 'glow_cyan', mx, my, 'top', 0.55, true);
        }
      }
    }

    // Deck warning beacons & mast lamps.
    for (let i = 0; i < S8_BEACONS.length; i++) {
      const [bx, by] = S8_BEACONS[i]!;
      const on = ((tick + (bx < 0 ? 18 : 0)) % (phase >= 1 ? 24 : 36)) < 11;
      if (on) {
        pushSprite(out, 'beacon', bx, by, 'over');
        pushSprite(out, 'corona', bx, by, 'over', 0.42, true);
      }
      emitLamp(out, i < 2 ? 'red' : 'cyan', bx, by, on, phase >= 2 ? 1.3 : 1);
    }

    // Hardpoints: catapult launch steam (6-frame) sweeping along deck y=-24..+20, and wreck fires.
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]!;
      if (!s.partAlive(p.partId)) {
        emitFire(out, p.offsetX, p.offsetY, t, 20 + i, i < 2, 'top');
        emitPuffs(out, 'soot', p.offsetX + 2, p.offsetY - 6, t, 2, 7, 30 + i, 'top', 0.82, 0.36, 0.18);
      } else if (i >= 4) {
        // Catapult bays (-22/-24 and +22/-24): 6-frame launch steam trailing south down deck y=-24..+20.
        const sx = p.offsetX < 0 ? -79 : 79;
        const steamBaseY = -24 + mod(t * 0.9 + (i - 4) * 22, 44);
        const sk = Math.min(5, Math.floor(mod(t + (i - 4) * 15, 36) / 6));
        pushSprite(out, `steam_${sk}`, sx, steamBaseY, 'over', 0.72 * (1 - sk / 8));
        emitPuffs(out, 'steam', p.offsetX, p.offsetY + 6, t, 2, 6, 40 + i, 'top', 0.65, -0.52, p.offsetX < 0 ? -0.1 : 0.1);
        if (s.partShutterOpen?.(p.partId) !== false) {
          const u = (tick + (p.offsetX < 0 ? 12 : 0)) % 24;
          pushSprite(out, 'beacon', p.offsetX, p.offsetY + 8 - u * 0.75, 'top', 1 - u / 32, true);
        }
      }
    }

    // Central core storm corona.
    pushSprite(out, 'corona', 0, 4, 'top', (phase >= 2 ? 0.36 : 0.22) + 0.1 * Math.cos(t / 6), true);

    // Progressive hull damage smoke / soot / fires.
    for (let i = 0; i < S8_DAMAGE.length; i++) {
      const [dx, dy, r, k] = S8_DAMAGE[i]!;
      if (k > tier) continue;
      if (k === 3) emitFire(out, dx, dy, t, 50 + i, r >= 9, 'over');
      if (k >= 2) emitPuffs(out, 'soot', dx + 2, dy - 4, t, 2, 7, 60 + i, 'over', 0.78, 0.34, 0.18);
      else emitPuffs(out, 'smoke', dx, dy - 2, t, 2, 6, 70 + i, 'over', 0.54, 0.36, 0.12);
    }
  } else {
    // Defeat breakup: sheared catamaran prows + toppled bridge island drifting in the swell.
    if (hulk) {
      const u = age - HULK_AGE;
      const drift = Math.min(36, u * 0.6);
      pushSprite(out, 'piece_prow_l', -56 - drift * 0.82, 52 + drift * 0.52, 'under', fade);
      pushSprite(out, 'piece_prow_r', 56 + drift * 0.78, 48 + drift * 0.45, 'under', fade);
      pushSprite(out, 'piece_island', 8 + drift * 0.4, -38 - drift * 0.48, 'over', fade);
      pushSprite(out, `spray_${(tick >> 1) & 3}`, -56 - drift * 0.7, 56 + drift * 0.4, 'over', 0.75 * fade);
      pushSprite(out, `spray_${((tick >> 1) + 2) & 3}`, 56 + drift * 0.7, 52 + drift * 0.35, 'over', 0.75 * fade);
    }
    for (let i = 0; i < S8_DAMAGE.length; i++) {
      const [dx, dy] = S8_DAMAGE[i]!;
      if (age < i * 4) continue;
      emitFire(out, dx, dy, t, 90 + i, i % 2 === 0, 'top', fade);
      if (i % 2 === 0) emitPuffs(out, 'bigsoot', dx + 3, dy - 8, t, 2, 7, 100 + i, 'top', 0.88 * fade, 0.36, 0.22);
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
        (h01(cyc * 3) - 0.5) * 205,
        (h01(cyc * 5) - 0.5) * 150,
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
  hullSpriteId: sid('v8b_s8_hull'),
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: sid('v8b_s8_wreck'),
  animatedLayers: [],
  scarLayers: [{ tierSprites: [sid('v8b_s8_dmg_1'), sid('v8b_s8_dmg_2'), sid('v8b_s8_dmg_3')], offsetX: 0, offsetY: 0 }],
  cores: [{
    corePartId: `${ID}_core`,
    armorGroup: 0,
    offsetX: 0,
    offsetY: 4,
    lockedSpriteId: sid('v8b_s8_core_locked'),
    baySpriteId: sid('v8b_s8_core_bay'),
    exposedSpriteId: sid('v8b_s8_core_exposed'),
    shutter: {
      leftSpriteId: sid('v8b_s8_shutter_l'),
      rightSpriteId: sid('v8b_s8_shutter_r'),
      pocketHalfWPx: 14,
      maxVisibleH2x: 52,
      retractFactor: 0.82,
    },
    coreLightRgb: [0.46, 0.90, 1],
    coreLightRadius2x: 142,
    coreLightIntensity: 0.58,
    emitsTelegraph: true,
  }],
  parts,
  shadowParts: [],
  trackRuts: [],
  arcSocketOffsets: [[0, 4], ...sockets.map(([, x, y]) => [x, y] as const)],
  chainBlastPoints: [
    [-82, -42], [-70, 25], [-54, 52], [-48, -18], [-44, 24], [-22, -24], [0, -46],
    [22, -24], [44, 24], [48, -18], [54, 52], [70, 25], [82, -42], [0, 4],
  ],
  overlay: v8S8Overlay,
  hulkWhole: true,
};
