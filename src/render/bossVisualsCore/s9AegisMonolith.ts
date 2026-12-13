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
const HULK_AGE = 82;

/** Damage spots [x, y, radius, tier, shape, angle] shared with tools/spritegen/units/bossS9/monolith.ts. */
export const S9_DAMAGE = [
  [-42, -52, 6, 1, 'crater', 0.35],
  [68, 28, 6, 1, 'streak', -0.42],
  [40, -46, 8, 2, 'breach', -0.28],
  [-32, 48, 8, 2, 'crater', 0.65],
  [-68, -22, 9, 3, 'breach', 0.15],
  [36, 44, 9, 3, 'streak', -0.58],
  [0, 22, 8, 3, 'breach', 0.0],
  [66, -34, 8, 3, 'crater', -0.75],
] as const;

export const S9_FISSURES: readonly (readonly (readonly [number, number])[])[] = [
  [[-66, -42], [-52, -32], [-38, -24], [-22, -14]],
  [[14, 18], [26, 30], [34, 46], [42, 60]],
];

export const S9_BEACONS = [[-52, -56], [52, -56], [-40, 56], [40, 56]] as const;
export const S9_FRACTURE_SLOPE = -0.38;

/** Locked S9 Boss Socket Coordinates: core_l/r (±27, 0), pod_l/r (±44, +14), turret_rl/rr (±54, -18). */
const sockets = [
  ['pod_l', -44, 14],
  ['pod_r', 44, 14],
  ['turret_rl', -54, -18],
  ['turret_rr', 54, -18],
] as const;

// Rear bastion turrets (turret_rl / turret_rr) fire fixed south rail-lines: aimsAtPlayer = false.
const parts = sockets.map(([name, offsetX, offsetY], i) => ({
  partId: `${ID}_${name}`,
  armorGroup: i % 2,
  offsetX,
  offsetY,
  aimsAtPlayer: i < 2,
  liveSpriteId: sid(`v8b_s9_${name}`),
  wreckedSpriteId: sid(`v8b_s9_${i < 2 ? 'pod' : 'turret'}_wreck_${i % 2}`),
}));

const cores: BossVisualSpec['cores'] = ([-27, 27] as const).map((offsetX, armorGroup) => ({
  corePartId: `${ID}_core_${armorGroup ? 'r' : 'l'}`,
  armorGroup,
  offsetX,
  offsetY: 0,
  lockedSpriteId: sid('v8b_s9_core_locked'),
  baySpriteId: sid('v8b_s9_core_bay'),
  exposedSpriteId: sid('v8b_s9_core_exposed'),
  shutter: {
    leftSpriteId: sid('v8b_s9_shutter_l'),
    rightSpriteId: sid('v8b_s9_shutter_r'),
    pocketHalfWPx: 11,
    maxVisibleH2x: 40,
    retractFactor: 0.84,
  },
  coreLightRgb: armorGroup ? [0.46, 0.92, 1] : [1, 0.72, 0.28],
  coreLightRadius2x: 112,
  coreLightIntensity: 0.56,
  emitsTelegraph: true,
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
    id: sid(`v8b_s9_${name}`),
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
  pushSprite(out, 'glow_amber', x, y - 4, layer, (big ? 0.48 : 0.32) * alpha, true);
  pushSprite(out, `${big ? 'blaze' : 'fire'}_${k}`, x, y, layer, alpha);
}

function emitLamp(
  out: BossOverlaySprite[],
  kind: 'red' | 'amber' | 'cyan',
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

/** Resolve live or last-live part offset from ctx so sliding pod wrecks/fire never snap back. */
function partOffset(s: Readonly<BossOverlayState>, partId: string, fallbackX: number, fallbackY: number): readonly [number, number] {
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
 * Bespoke living overlay for S-9 Aegis Monolith:
 *  - Dedicated 54x14 6-frame plasma tether arc bridging -27..+27 when both cores live, pulsing on beam/tether windows
 *  - Sparking broken tether stub on the surviving core when one core dies
 *  - Sliding pod rail sparks & live-tracked wreck fire/soot (reads ctx partInfo so dead pod fire never snaps back)
 *  - Bastion beacon lamps, battle smoke/soot/bigsoot, scorch, debris & leaning ±6° bastion wreck chunks
 */
export function v8S9Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const hulk = dead && age >= HULK_AGE;
  const fade = dead ? clamp01((155 - age) / 30) : 1;
  if (fade <= 0) return;

  const tier = dead ? 3 : s.scarTier;
  const phase = s.phaseIndex;

  if (!hulk) {
    pushSprite(out, 'shadow', 13, 17, 'shadow', 0.94 * fade);
  }
  if (hulk) {
    pushSprite(out, 'scorch_0', -34, 14, 'under', 0.85 * fade);
    pushSprite(out, 'scorch_1', 36, -16, 'under', 0.82 * fade);
  }

  if (!dead) {
    const leftAlive = s.partAlive(cores[0]!.corePartId);
    const rightAlive = s.partAlive(cores[1]!.corePartId);
    const coupled = leftAlive && rightAlive;
    const pulse = 0.5 + 0.5 * Math.sin(t / (phase >= 2 ? 4 : 6));
    // Tether/beam intensity surges during periodic attack windows.
    const tetherCycle = phase >= 2 ? 190 : phase >= 1 ? 205 : 230;
    const surge = (tick % tetherCycle) < 120 ? 1 : 0.65;

    if (coupled) {
      // Dedicated 54x14 6-frame plasma tether arc bridging core_l (-27, 0) <-> core_r (+27, 0).
      const ak = Math.floor(t / 2) % 6;
      pushSprite(out, `arc_${ak}`, 0, 0, 'over', (0.64 + 0.36 * pulse) * surge, true);
      const travelX = mod(tick * 2, 54) - 27;
      pushSprite(out, 'heat', travelX, 0, 'over', 0.44 * surge, true);
      pushSprite(out, 'corona', -travelX, 0, 'over', 0.52 * surge, true);
    } else if (leftAlive || rightAlive) {
      // One core destroyed: render sparking broken tether stub whipping inward from the surviving core.
      const sk = (tick >> 1) & 3;
      if (leftAlive) {
        pushSprite(out, `stub_l_${sk}`, -14, 0, 'over', 0.88, true);
        pushSprite(out, `spark_${mod(tick >> 1, 3)}`, -6, Math.round(Math.sin(t / 3) * 4), 'top', 0.92, true);
      } else {
        pushSprite(out, `stub_r_${sk}`, 14, 0, 'over', 0.88, true);
        pushSprite(out, `spark_${mod(tick >> 1, 3)}`, 6, Math.round(Math.cos(t / 3) * 4), 'top', 0.92, true);
      }
    }

    // Core reactor blooms or burning core craters.
    for (let i = 0; i < cores.length; i++) {
      const c = cores[i]!;
      if (s.partAlive(c.corePartId)) {
        pushSprite(out, c.armorGroup ? 'corona' : 'heat', c.offsetX, 0, 'top', (coupled ? 0.24 : 0.44) + pulse * 0.22, true);
      } else {
        emitFire(out, c.offsetX, 0, t, 15 + i, true, 'top');
        emitPuffs(out, 'bigsoot', c.offsetX + (i ? 2 : -2), -6, t, 2, 7, 25 + i, 'top', 0.85, 0.36, 0.18);
      }
    }

    // Bastion beacon lamps (left keep amber, right keep cyan; alarm red when single-core enraged).
    for (let i = 0; i < S9_BEACONS.length; i++) {
      const [bx, by] = S9_BEACONS[i]!;
      const enraged = !coupled && (leftAlive || rightAlive);
      const on = ((tick + i * 9) % (enraged ? 16 : 36)) < (enraged ? 8 : 12);
      const kind = enraged ? 'red' : bx < 0 ? 'amber' : 'cyan';
      emitLamp(out, kind, bx, by, on, enraged ? 1.4 : 1);
    }

    // Hardpoints: read live/last-live offset from ctx so pod sparks AND pod wreck fire track the exact slide position.
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]!;
      const [px, py] = partOffset(s, p.partId, p.offsetX, p.offsetY);
      if (!s.partAlive(p.partId)) {
        emitFire(out, px, py, t, 35 + i, i < 2, 'top');
        emitPuffs(out, 'soot', px + 2, py - 6, t, 2, 7, 45 + i, 'top', 0.82, 0.34, 0.16);
      } else if (i < 2) {
        // Sliding pods (±44..±52, +14): electric rail contact sparks along the armored slide track.
        const k = (tick + p.armorGroup * 7) % 18;
        if (k < 8 || Math.abs(px - p.offsetX) > 1.5) {
          pushSprite(out, `rail_spark_${(k >> 1) & 3}`, px + Math.sign(px) * 10, py + 6, 'over', 0.88, true);
        }
      }
    }

    // Progressive hull damage smoke / soot / fires.
    for (let i = 0; i < S9_DAMAGE.length; i++) {
      const [dx, dy, r, k] = S9_DAMAGE[i]!;
      if (k > tier) continue;
      if (k === 3) emitFire(out, dx, dy, t, 60 + i, r >= 9, 'over');
      if (k >= 2) emitPuffs(out, 'soot', dx + 2, dy - 4, t, 2, 7, 70 + i, 'over', 0.78, 0.34, 0.16);
      else emitPuffs(out, 'smoke', dx, dy - 2, t, 2, 6, 80 + i, 'over', 0.54, 0.36, 0.12);
    }
  } else {
    // Defeat breakup: leaning bastion halves (±6°) + sheared central transformer bridge.
    if (hulk) {
      const u = age - HULK_AGE;
      const drift = Math.min(30, u * 0.52);
      pushSprite(out, 'piece_bastion_l', -42 - drift * 0.72, -16 - drift * 0.28, 'under', fade);
      pushSprite(out, 'piece_bastion_r', 42 + drift * 0.72, 12 + drift * 0.32, 'under', fade);
      pushSprite(out, 'piece_bridge', 0, -4 + drift * 0.42, 'over', fade);
    }
    for (let i = 0; i < S9_DAMAGE.length; i++) {
      const [dx, dy] = S9_DAMAGE[i]!;
      if (age < i * 4) continue;
      emitFire(out, dx, dy, t, 95 + i, i % 2 === 0, 'top', fade);
      if (i % 2 === 0) emitPuffs(out, 'bigsoot', dx + 3, dy - 8, t, 2, 7, 105 + i, 'top', 0.88 * fade, 0.36, 0.2);
    }
    const cyc = Math.floor(t / 5);
    if (h01(cyc + 77) < 0.65) {
      pushSprite(
        out,
        `spark_${mod(Math.floor(t / 3), 3)}`,
        (h01(cyc * 9) - 0.5) * 155,
        (h01(cyc * 11) - 0.5) * 125,
        'top',
        fade,
      );
    }
    if (h01(cyc + 31) < 0.55) {
      pushSprite(
        out,
        `debris_${mod(cyc, 4)}`,
        (h01(cyc * 3) - 0.5) * 195,
        (h01(cyc * 5) - 0.5) * 150,
        'under',
        fade,
      );
    }
  }
}

export const BOSS_S9_VISUAL_SPEC: BossVisualSpec = {
  bossId: ID,
  sectorId: 'sec_9_iron_bastion' as BossVisualSpec['sectorId'],
  layer: 'ground',
  hullSpriteId: sid('v8b_s9_hull'),
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: sid('v8b_s9_wreck'),
  animatedLayers: [],
  scarLayers: [{ tierSprites: [sid('v8b_s9_dmg_1'), sid('v8b_s9_dmg_2'), sid('v8b_s9_dmg_3')], offsetX: 0, offsetY: 0 }],
  cores,
  parts,
  shadowParts: [],
  trackRuts: [],
  arcSocketOffsets: [[-27, 0], [27, 0], ...sockets.map(([, x, y]) => [x, y] as const)],
  chainBlastPoints: [
    [-78, 14], [-64, -18], [-54, -18], [-44, 14], [-38, -48], [-27, 0], [-24, 44],
    [24, 44], [27, 0], [38, -48], [44, 14], [54, -18], [64, -18], [78, 14],
  ],
  overlay: v8S9Overlay,
  hulkWhole: true,
};
