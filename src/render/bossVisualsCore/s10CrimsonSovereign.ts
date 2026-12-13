import type {
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossVisualSpec,
} from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';

const sid = (id: string): SpriteId => id as SpriteId;
const ID = 'boss_s10_crimson_sovereign';
const HULK_AGE = 82;

/** Damage spots [x, y, radius, tier, shape, angle] shared with tools/spritegen/units/bossS10/sovereign.ts. */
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
export const S10_BOOMS = [[-48, -54], [48, -54]] as const;
export const S10_SHADOW = [28, 60] as const;
export const S10_BEACONS = [[-98, -28], [98, -28], [0, -68], [0, 66]] as const;
export const S10_FRACTURE_SLOPE = 0.52;

const sockets = [
  ['wing_fl', -58, 18],
  ['wing_fr', 58, 18],
  ['wing_rl', -54, -20],
  ['wing_rr', 54, -20],
  ['pylon_l', -28, 6],
  ['pylon_r', 28, 6],
] as const;

// Rear wing rail-mounts (wing_rl / wing_rr) fire fixed south beams: aimsAtPlayer = false.
const parts = sockets.map(([name, offsetX, offsetY], i) => ({
  partId: `${ID}_${name}`,
  armorGroup: 0,
  activeFromPhase: i < 4 ? 0 : 1,
  offsetX,
  offsetY,
  aimsAtPlayer: i < 2,
  liveSpriteId: sid(`v8b_s10_${name}`),
  wreckedSpriteId: sid(i < 4 ? `v8b_s10_turret_wreck_${i % 2}` : `v8b_s10_pylon_wreck_${i === 4 ? 'l' : 'r'}`),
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
    id: sid(`v8b_s10_${name}`),
    x: Math.round(x),
    y: Math.round(y),
    layer,
    alpha: clamp01(alpha),
    additive,
    tint,
  });
}

function emitTrail(
  out: BossOverlaySprite[],
  prefix: string,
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
  layer: BossOverlayLayer = 'over',
  alpha = 1,
): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  pushSprite(out, 'glow_amber', x, y - 5, 'top', (big ? 0.48 : 0.32) * alpha, true);
  pushSprite(out, `${big ? 'blaze' : 'fire'}_${k}`, x, y, layer, alpha);
}

function emitLamp(
  out: BossOverlaySprite[],
  kind: 'red' | 'amber' | 'white',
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
  const glowName = kind === 'red' ? 'glow_red' : 'glow_amber';
  pushSprite(out, glowName, x, y, 'top', 0.38 * glowScale, true);
}

/**
 * Pure, stateless living overlay for S-10 Crimson Sovereign (ZERO module-level mutable state!):
 *  - Dynamic variable-geometry outer wings driven purely from (phaseIndex, tick, wreckAge)
 *  - 4-frame unfolding pylon animation on phaseIndex >= 1 at (±28, +6)
 *  - Crimson overdrive heat-vein lines across the hull in phaseIndex >= 2
 *  - Stratospheric cloud puffs on entry, thruster slipstream condensation, and death cloud-deck plunge
 *  - 4-frame falling command crown (piece_crown_0..3) + detached fins & outer wings with closing shadows
 *  - Deck beacons, contrails, battle smoke/soot/bigsoot, scorch, sparks & hull debris
 */
export function v8S10Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const split = dead && age >= HULK_AGE;
  const fade = dead ? clamp01((155 - age) / 30) : 1;
  if (fade <= 0) return;

  const phase = s.phaseIndex;
  const tier = dead ? 3 : s.scarTier;
  const entering = !dead && s.entryTicksLeft > 0;
  const jet = dead || phase >= 1;
  const overdrive = !dead && phase >= 2;

  // Pure wing-sweep state computed strictly from ctx (zero module-level state!).
  const sweepTable = [1, 2, 3, 2] as const;
  const sweep = !jet ? 0 : (dead || phase >= 2) ? 3 : sweepTable[(tick >> 4) & 3]!;

  // Cloud-deck altitude shadow sweeps in on entry and closes in as the Sovereign falls.
  const entryFrac = entering ? clamp01(s.entryTicksLeft / 120) : 0;
  const distance = dead ? 1 - 0.85 * clamp01(age / 136) : 1 + 3.0 * entryFrac * entryFrac;
  const bobX = dead ? 0 : Math.round(1.2 * Math.sin(t / 84));
  const bobY = dead ? 0 : Math.round(1.6 * Math.sin(t / 60 + 1));
  const dx = S10_SHADOW[0] * distance + bobX;
  const dy = S10_SHADOW[1] * distance + bobY;

  pushSprite(out, split ? 'wreck_shadow' : 'shadow', dx, dy, 'shadow', 0.92 * fade);

  // Outer variable-geometry wings + twin engine booms.
  for (let b = 0; b < S10_BOOMS.length; b++) {
    const [bx, by] = S10_BOOMS[b]!;
    const side = bx < 0 ? -1 : 1;
    const wingName = `wing_${side < 0 ? 'l' : 'r'}_${sweep}`;
    const k = (tick + (side > 0 ? 2 : 0)) & 3;
    const fall = Math.max(0, age - HULK_AGE);
    const wx = side * (S10_PIVOT[0] + 0.72 * fall);
    const wy = S10_PIVOT[1] + fall * fall * 0.032;
    const wingAlpha = clamp01(1 - fall / 54);

    if (wingAlpha > 0) {
      pushSprite(out, split ? wingName : `${wingName}_shadow`, wx + dx, wy + dy, 'shadow', 0.92 * wingAlpha);
      pushSprite(out, wingName, wx, wy, 'under', wingAlpha);
      if (split) emitFire(out, wx, wy - 8, t, 10 + b, true, 'under', wingAlpha);
    }

    if (dead) continue;

    // Wingtip contrails, stratospheric condensation puffs, cruise thrusters vs jet afterburners.
    pushSprite(out, `trail_${(tick >> 1) & 3}`, side * 96, -32, 'under', entering ? 0.72 : 0.44);
    pushSprite(out, `${jet ? 'afterburner' : 'thruster'}_${k}`, bx, by, 'under', 0.96);
    pushSprite(out, jet ? 'heat' : 'corona', bx, by - 5, 'under', 0.38 + k * 0.08, true);

    // Stratospheric thruster cloud wisps streaming aft off the twin nacelles.
    const puffAge = mod(t + b * 24, 48);
    const ck = Math.min(3, Math.floor(puffAge / 12));
    pushSprite(out, `cloud_${ck}`, bx + side * 6, by - 14 - puffAge * 0.65, 'under', 0.34 * (1 - puffAge / 48));

    if (overdrive) {
      pushSprite(out, `afterburner_${k}`, bx, by - 10, 'under', 0.56, true);
      pushSprite(out, 'heat', side * 14, -40, 'over', 0.54, true);
    }
  }

  if (!dead) {
    // Entry cloud bank parting as the Sovereign descends into combat altitude.
    if (entering && entryFrac > 0.3) {
      const a = clamp01((entryFrac - 0.3) / 0.35);
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + 0.4;
        const spread = 1 + (1 - entryFrac) * 1.5;
        pushSprite(
          out,
          `cloud_${3 - (i % 3)}`,
          Math.cos(ang) * (38 + (i % 3) * 24) * spread,
          Math.sin(ang) * (28 + (i % 2) * 18) * spread + 8,
          'top',
          a * 0.78,
        );
      }
    }

    // Phase 3 (phaseIndex >= 2): crimson overdrive heat-vein lines pulsing across the hull.
    if (overdrive) {
      const hk = Math.floor(t / 4) % 3;
      pushSprite(out, `heatvein_${hk}`, 0, 0, 'over', 0.84 + 0.16 * Math.sin(t / 4), true);
    }

    // Deck navigation beacons & sovereign crown strobe.
    for (let i = 0; i < S10_BEACONS.length; i++) {
      const [lx, ly] = S10_BEACONS[i]!;
      const fast = entering || overdrive;
      const on = fast ? ((tick + i * 5) % 12) < 6 : ((tick + i * 14) % 44) < 12;
      emitLamp(out, i === 3 ? 'white' : i === 2 ? 'amber' : 'red', lx, ly, on, overdrive ? 1.4 : 1);
    }

    // Hardpoints: unfolding 4-frame pylon animation in Phase 2+ and burning battery/pylon wrecks.
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]!;
      if (p.activeFromPhase > phase) continue;
      if (!s.partAlive(p.partId)) {
        emitFire(out, p.offsetX, p.offsetY, t, 20 + i, i < 2, 'top');
        emitTrail(out, 'soot', p.offsetX + 1, p.offsetY - 6, t, 2, 7, 30 + i, 0.82, 1.1, 'top');
      } else if (p.activeFromPhase >= 1) {
        // 4-frame unfolding pylon collar/emitter animation in phaseIndex >= 1.
        const uk = phase >= 2 ? 3 : ((tick >> 2) & 3);
        pushSprite(out, `pylon_unfold_${uk}`, p.offsetX, p.offsetY, 'over', 0.94);
        pushSprite(out, 'heat', p.offsetX, p.offsetY, 'top', 0.28 + 0.18 * Math.cos(t / 5 + p.offsetX), true);
      }
    }

    // Central Sovereign Apex Core glow.
    pushSprite(
      out,
      'heat',
      0,
      0,
      'top',
      (overdrive ? 0.44 : 0.2) + 0.14 * Math.cos(t / (overdrive ? 3 : 8)),
      true,
    );

    // Progressive hull damage smoke / soot / fires.
    for (let i = 0; i < S10_DAMAGE.length; i++) {
      const [dxPos, dyPos, r, k] = S10_DAMAGE[i]!;
      if (k > tier) continue;
      if (k === 3) emitFire(out, dxPos, dyPos, t, 50 + i, r >= 9, 'over');
      if (k >= 2) emitTrail(out, 'soot', dxPos + 2, dyPos - 4, t, 2, 7, 60 + i, 0.78, 1.15, 'over');
      else emitTrail(out, 'smoke', dxPos, dyPos - 2, t, 2, 6, 70 + i, 0.54, 1.05, 'over');
    }
  } else {
    // Death throes & breakup: 4-frame falling command crown (piece_crown_0..3) + sheared fins + cloud plunge.
    if (split) {
      const u = age - HULK_AGE;
      const sink = 56;
      const v = Math.min(u, sink);
      const cx = Math.round(v * 0.42);
      const cy = Math.round(-46 + v * 1.4 + v * v * 0.005);
      if (u < sink) {
        const g = 1 - u / sink;
        const ck = Math.min(3, Math.floor(u / 9));
        pushSprite(out, `piece_crown_${ck}`, cx + dx * g, cy + dy * g, 'shadow', 0.92 * fade);
        pushSprite(out, `piece_crown_${ck}`, cx, cy, 'over', fade);
        emitFire(out, cx, cy + 4, t, 85, true, 'over', fade);
        emitTrail(out, 'bigsoot', cx, cy - 8, t, 2, 6, 86, 0.88 * fade, 1.0, 'over');
      }
      // Detached swept tail fins shearing outward.
      const finFall = Math.min(48, u);
      const finAlpha = clamp01(1 - u / 52);
      if (finAlpha > 0) {
        pushSprite(out, 'piece_fin_l', -42 - finFall * 0.65, -56 + finFall * 0.9, 'under', finAlpha);
        pushSprite(out, 'piece_fin_r', 42 + finFall * 0.65, -56 + finFall * 0.9, 'under', finAlpha);
      }
      pushSprite(out, 'scorch_0', -28, 14, 'over', 0.75 * fade);
      pushSprite(out, 'scorch_1', 30, -18, 'over', 0.72 * fade);
      // Cloud deck swallows the falling Sovereign hulk.
      if (age > 106) {
        const w = clamp01((age - 106) / 20) * clamp01((168 - age) / 18);
        for (let c = 0; c < 6; c++) {
          pushSprite(out, `cloud_${c % 2 ? 3 : 2}`, (c - 2.5) * 24, 24 + (c % 2 ? -8 : 6), 'top', w);
        }
      }
    }

    for (let i = 0; i < S10_DAMAGE.length; i++) {
      const [dxPos, dyPos] = S10_DAMAGE[i]!;
      if (age < i * 4) continue;
      emitFire(out, dxPos, dyPos, t, 95 + i, i % 2 === 0, 'top', fade);
      if (i % 2 === 0) emitTrail(out, 'bigsoot', dxPos + 3, dyPos - 8, t, 2, 7, 105 + i, 0.88 * fade, 1.1, 'top');
    }
    const cyc = Math.floor(t / 5);
    if (h01(cyc + 77) < 0.65) {
      pushSprite(
        out,
        `spark_${mod(Math.floor(t / 3), 3)}`,
        (h01(cyc * 9) - 0.5) * 180,
        (h01(cyc * 11) - 0.5) * 135,
        'top',
        fade,
      );
    }
    if (h01(cyc + 31) < 0.6) {
      pushSprite(
        out,
        `debris_${mod(cyc, 4)}`,
        (h01(cyc * 3) - 0.5) * 220,
        (h01(cyc * 5) - 0.5) * 165,
        'under',
        fade,
      );
    }
  }
}

export const BOSS_S10_VISUAL_SPEC: BossVisualSpec = {
  bossId: ID,
  sectorId: 'sec_10_apex_overlord' as BossVisualSpec['sectorId'],
  layer: 'air',
  hullSpriteId: sid('v8b_s10_hull'),
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: sid('v8b_s10_wreck'),
  animatedLayers: [],
  scarLayers: [{ tierSprites: [sid('v8b_s10_dmg_1'), sid('v8b_s10_dmg_2'), sid('v8b_s10_dmg_3')], offsetX: 0, offsetY: 0 }],
  cores: [{
    corePartId: `${ID}_core`,
    armorGroup: 0,
    offsetX: 0,
    offsetY: 0,
    lockedSpriteId: sid('v8b_s10_core_locked'),
    baySpriteId: sid('v8b_s10_core_bay'),
    exposedSpriteId: sid('v8b_s10_core_exposed'),
    shutter: {
      leftSpriteId: sid('v8b_s10_shutter_l'),
      rightSpriteId: sid('v8b_s10_shutter_r'),
      pocketHalfWPx: 16,
      maxVisibleH2x: 60,
      retractFactor: 0.84,
    },
    coreLightRgb: [1, 0.68, 0.24],
    coreLightRadius2x: 172,
    coreLightIntensity: 0.6,
    emitsTelegraph: true,
  }],
  parts,
  shadowParts: [],
  trackRuts: [],
  arcSocketOffsets: [[0, 0], ...sockets.map(([, x, y]) => [x, y] as const)],
  chainBlastPoints: [
    [-92, -16], [92, -16], [-58, 18], [58, 18], [-54, -20], [54, -20], [-48, -46],
    [48, -46], [-28, 6], [28, 6], [0, 52], [0, -34], [0, -58], [0, 0],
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
