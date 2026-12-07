/**
 * Fire Sharker v0.5 — Native 2× Hi-Bit Five-Weapon Arsenal & Impact FX Sprite Bakery
 * (`L4_PlayerFire`, `L5_ExplosionsPickups`, and `L0_Terrain` L2c ambient particles).
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` typed-array bakery safe for headless Vitest.
 *
 * Palette Law & Readability Contract:
 *  - Exclusively samples audited constants from `src/render/palette.ts` (`WEAPON`, `POWER`, `FX`, `ENEMY`, `TERRAIN_S1`, `V03_LIVING`).
 *  - Zero forbidden-band (`H 275°–345°, S > 0.25, V > 0.30`) pixels raw AND across all 4 CVD/HC matrices (`min margin >= 17°`).
 *  - Shark Plasma Torch (`wpn_flame`): Oxy-Cobalt blue-hot plasma progression Lv 1..6 (`20×26` → `38×48`),
 *    true `alpha=0` lacy hollow-eddy cutouts (target fill `[0.42, 0.46]` on Lv 4–6), alt flicker frames for Lv 3..6,
 *    Backdraft gold-rimmed sear variants, 3-orb apex crowns (`shot_flame_tip_*` & `shot_flame_tip_hi_*`), and `shot_flame_lance`.
 *  - Emerald Prism Beam (`wpn_beam`): Monumental hollow-rail super-cannon (`12×52` → `40×74`, 20 px logical core at Lv 6)
 *    with true `alpha=0` transparent channels separating the incandescent core spine from outer emerald prism rails on Lv 3..6,
 *    plus `shot_beam_lv6_alt`, `shot_beam_overpierce`, `shot_beam_wing`, `shot_beam_wing_hi`, `shot_beam_rail`, `shot_beam_arc`.
 *  - Cyan Storm Fan (`wpn_spread`): Upscaled winged plasma spears (`16×20` → `36×42`), swept side chevrons (`10×14` → `22×30`),
 *    horizon crescents (`shot_spread_crescent_lo/hi`), and white-gold overpressure chevron (`shot_spread_hot`).
 *  - Volt-Seeker Swarm (`wpn_seeker`): Upscaled delta-wing homing missiles (`12×18` → `22×30`), twin Heavy Cruise Seekers
 *    (`shot_seeker_cruise_lo/hi`), and gold-tipped `shot_seeker_breach`.
 *  - 1989 Fire Shark Flamer (`wpn_flamer`): 4 width classes × 4 scalloped billowing scarlet-orange-white flame ribbons
 *    (`alpha=0` deeply pinched S-wave waists, fill `[0.50, 0.55]`), 3-sphere boiling fireball crowns (`lo/hi/super`),
 *    wingtip ignition bulbs, and dedicated `shot_flamer_spark` (`10×12`) trailing ember dart.
 *  - 15 Tiered Muzzles (`_t1/_t2/_t3`, `L4_PlayerFire`, anchor `[0.5, 1]`) & 11 Weapon Target-Burn / Impact Coronas (`L5`, 0 L4 cost).
 */
import { ENEMY, FX, POWER, TERRAIN_S1, V03_LIVING, WEAPON } from '../../palette';
import { Px2x, bayer4, clamp, hash2d, type BakedSprite2x, type MaterialRamp } from './px2x';

type Tier = 1 | 2 | 3 | 4 | 5 | 6;
type MuzzleTier = 1 | 2 | 3;

const FL = WEAPON.flame;
const BD = WEAPON.backdraft;
const BM = WEAPON.beam;
const SP = WEAPON.spread;
const SK = WEAPON.seeker;
const FM = WEAPON.flamer;

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

function pickDither(ramp: MaterialRamp, t: number, x: number, y: number, dither = 0.22): number {
  const last = ramp.length - 1;
  if (last <= 0) return ramp[0] ?? 0;
  const pos = clamp(t, 0, 1) * last;
  const lo = Math.floor(pos);
  const hi = Math.min(last, lo + 1);
  const frac = pos - lo;
  const thr = 0.5 + (bayer4(x, y) - 0.5) * dither;
  return ramp[frac > thr ? hi : lo]!;
}

// ─────────────────────────────────────────────────────────────────────────────
// Reusable module-level scratch buffers for flame/flamer edge-depth baking
// ─────────────────────────────────────────────────────────────────────────────

let scratchMask = new Uint8Array(0);
let scratchUField = new Float32Array(0);
let scratchExterior = new Uint8Array(0);
let scratchQueue = new Int32Array(0);
let scratchDepth = new Uint8Array(0);

function ensureFlameScratch(total: number): void {
  if (scratchMask.length < total) {
    scratchMask = new Uint8Array(total);
    scratchUField = new Float32Array(total);
    scratchExterior = new Uint8Array(total);
    scratchQueue = new Int32Array(total);
    scratchDepth = new Uint8Array(total);
  }
}

/**
 * Compute pixel distance from the EXTERIOR transparent background (flood-filled from canvas border)
 * so dark contours ONLY ring the outer silhouette and NEVER outline internal lacy `alpha=0` holes!
 *
 * Values: `0` = transparent, `1` = exterior border, `2` = second-ring outer shell, `3` = interior.
 */
function computeEdgeDepth(mask: Uint8Array, w: number, h: number): Uint8Array {
  const total = w * h;
  ensureFlameScratch(total);
  const exterior = scratchExterior;
  const queue = scratchQueue;
  const depth = scratchDepth;
  exterior.fill(0, 0, total);
  depth.fill(0, 0, total);
  let head = 0;
  let tail = 0;

  for (let x = 0; x < w; x++) {
    if (mask[x] === 0 && exterior[x] === 0) {
      exterior[x] = 1;
      queue[tail++] = x;
    }
    const bot = (h - 1) * w + x;
    if (mask[bot] === 0 && exterior[bot] === 0) {
      exterior[bot] = 1;
      queue[tail++] = bot;
    }
  }
  for (let y = 1; y < h - 1; y++) {
    const left = y * w;
    if (mask[left] === 0 && exterior[left] === 0) {
      exterior[left] = 1;
      queue[tail++] = left;
    }
    const right = left + w - 1;
    if (mask[right] === 0 && exterior[right] === 0) {
      exterior[right] = 1;
      queue[tail++] = right;
    }
  }

  while (head < tail) {
    const cur = queue[head++]!;
    const cx = cur % w;
    const cy = (cur - cx) / w;
    if (cx > 0) {
      const ni = cur - 1;
      if (mask[ni] === 0 && exterior[ni] === 0) {
        exterior[ni] = 1;
        queue[tail++] = ni;
      }
    }
    if (cx + 1 < w) {
      const ni = cur + 1;
      if (mask[ni] === 0 && exterior[ni] === 0) {
        exterior[ni] = 1;
        queue[tail++] = ni;
      }
    }
    if (cy > 0) {
      const ni = cur - w;
      if (mask[ni] === 0 && exterior[ni] === 0) {
        exterior[ni] = 1;
        queue[tail++] = ni;
      }
    }
    if (cy + 1 < h) {
      const ni = cur + w;
      if (mask[ni] === 0 && exterior[ni] === 0) {
        exterior[ni] = 1;
        queue[tail++] = ni;
      }
    }
  }

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const yEdge = y === 0 || y === h - 1;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (mask[i] === 0) continue;
      const border4 =
        yEdge ||
        x === 0 ||
        x === w - 1 ||
        exterior[i - 1] === 1 ||
        exterior[i + 1] === 1 ||
        exterior[i - w] === 1 ||
        exterior[i + w] === 1;
      depth[i] = border4 ? 1 : 3;
    }
  }
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      if (depth[i] !== 3) continue;
      if (depth[i - 1] === 1 || depth[i + 1] === 1 || depth[i - w] === 1 || depth[i + w] === 1) {
        depth[i] = 2;
      }
    }
  }
  return depth;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Shark Plasma Torch (Oxy-Cobalt Blue-Hot Plasma, 6 Distinct Tier Ramps, Lacy Cutouts)
// ─────────────────────────────────────────────────────────────────────────────

/** Distinct 6-tier Oxy-Cobalt plasma progression: deep cobalt → bright arc-blue → white-hot core. */
const FLAME_RAMPS: Readonly<Record<Tier, MaterialRamp>> = {
  1: [FL.outer, FL.outer, FL.mid, FL.mid, FL.bright, FL.core],
  2: [FL.outer, FL.mid, FL.mid, FL.bright, FL.core, FL.core],
  3: [FL.outer, FL.mid, FL.bright, FL.bright, FL.core, FL.hot],
  4: [FL.outer, FL.mid, FL.bright, FL.core, FL.core, FL.hot],
  5: [FL.mid, FL.bright, FL.bright, FL.core, FL.hot, FL.hot],
  6: [FL.mid, FL.bright, FL.core, FL.core, FL.hot, FL.hot],
};

/** Backdraft Hammer ramps: vivid cobalt plasma interior framed by blazing solar-gold rim sear. */
const BACKDRAFT_RAMPS: Readonly<Record<Tier, MaterialRamp>> = {
  1: [BD.outer, BD.mid, FL.bright, BD.core],
  2: [BD.outer, BD.mid, FL.bright, BD.core, BD.core],
  3: [BD.outer, BD.mid, FL.bright, FL.core, BD.core, BD.white],
  4: [BD.mid, FL.bright, FL.core, BD.core, BD.white],
  5: [BD.mid, FL.bright, BD.core, BD.core, BD.white],
  6: [FL.bright, FL.core, BD.core, BD.white, BD.white],
};

const FLAME_HEAT_BOOST: Readonly<Record<Tier, number>> = {
  1: 0.94,
  2: 1.0,
  3: 1.06,
  4: 1.12,
  5: 1.18,
  6: 1.24,
};

function paintFlamePlume2x(px: Px2x, level: Tier, seed: number, backdraft: boolean): void {
  const w = px.w;
  const h = px.h;
  const total = w * h;
  ensureFlameScratch(total);
  const mask = scratchMask;
  const uField = scratchUField;
  mask.fill(0, 0, total);

  // Calibrated lacy hollow-eddy cutouts: crisp alpha=0 plasma curls targeting fill ~0.42–0.46 on Lv 4–6
  const lacyThresh =
    level === 1 ? 0.4 : level === 2 ? 0.35 : level === 3 ? 0.3 : level === 4 ? 0.24 : level === 5 ? 0.2 : 0.16;
  const head = (0.285 * (h - 5)) / h;
  const invHead = 1 / head;
  const invTail = 1 / (1 - head);
  const tailPow = level >= 4 ? 1.0 : 0.88;
  const halfWBase = w * 0.48 - 0.35;
  const halfWCenter = w * 0.5;
  const seed19 = seed * 1.9;
  const seed17 = seed * 1.7;
  const seed23 = seed * 2.3;
  const seed09 = seed * 0.9;
  const seed31 = seed * 3.1;
  const seed14 = seed * 1.4;
  const noiseSeed = seed * 31 + level * 7;

  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h;
    let env: number;
    if (t < head) {
      const k = (head - t) * invHead;
      env = Math.sqrt(Math.max(0, 1 - k * k));
    } else {
      env = Math.pow(Math.max(0, (1 - t) * invTail), tailPow);
    }
    const scallop = 1 + 0.095 * Math.sin(t * 20 + seed19) * Math.sin(t * Math.PI);
    const hw = halfWBase * env * scallop;
    if (hw < 0.75) continue;

    const invHw = 1 / hw;
    const centerShift = halfWCenter + Math.sin(t * 9.5 + seed17) * 0.065 * t * w;
    const inLacyBand = t > 0.18 && t < 0.91;
    const waveAPos = inLacyBand ? Math.sin(t * 21 + 1.35 + seed23) * 0.55 : 0;
    const waveANeg = inLacyBand ? Math.sin(t * 21 - 1.35 + seed23) * 0.55 : 0;
    const t95Seed = -t * 9.5 + seed09;
    const inNotchBand = t > 0.68 && Math.sin(seed31 + t * 13) > -0.45;
    const notchMaxU = inNotchBand ? 0.44 * ((t - 0.68) / 0.32) : -1;
    const row = y * w;

    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - centerShift;
      const u = Math.abs(dx) * invHw;
      if (u > 1) continue;
      // Crisper lacy hollow-eddy cutouts: true alpha=0 negative-space plasma curls (fill ~0.42–0.46 on Lv 4–6)
      if (inLacyBand && u > 0.2 && u < 0.9) {
        const eddy = (dx >= 0 ? waveAPos : waveANeg) + Math.cos(u * 9.6 + t95Seed) * 0.45;
        if (eddy > lacyThresh) continue;
      }
      if (inNotchBand && u < notchMaxU) continue;
      const i = row + x;
      mask[i] = 1;
      uField[i] = u;
    }
  }

  const depth = computeEdgeDepth(mask, w, h);
  const ramp = backdraft ? BACKDRAFT_RAMPS[level] : FLAME_RAMPS[level];
  const boost = FLAME_HEAT_BOOST[level];
  const backdraftRimT = level >= 3 ? 0.72 : 0.62;

  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h;
    const row = y * w;
    const tHeat = 1.15 - t * 0.84;
    const tSwirl = t * 15 + seed14;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (mask[i] === 0) continue;
      const d = depth[i]!;
      const u = uField[i]!;

      if (backdraft) {
        if (d === 1) {
          px.set(x, y, t > backdraftRimT ? FL.deep : BD.rimDark, 255);
          continue;
        }
        if (d === 2 || u > 0.78) {
          const rimCol = t < 0.34 ? BD.core : t > 0.74 ? BD.rimDark : BD.rim;
          px.set(x, y, rimCol, 255);
          px.setEmissive(x, y, rimCol, t < 0.34 ? 220 : 175);
          continue;
        }
      } else {
        if (d === 1) {
          px.set(x, y, FL.deep, 255);
          continue;
        }
        if (d === 2 && (t > 0.32 || u > 0.84)) {
          px.set(x, y, t > 0.64 ? FL.deep : FL.outer, 255);
          continue;
        }
      }

      const swirl = Math.sin(tSwirl - u * 5.5) * 0.08;
      const noise = (hash2d(x, y, noiseSeed) - 0.5) * 0.12;
      const radial = Math.pow(Math.max(0, 1 - u * 0.86), 1.12);
      const heat = radial * tHeat + swirl + noise;
      const scaledHeat = heat * boost - 0.05;
      const c = pickDither(ramp, scaledHeat, x, y, 0.24);
      px.set(x, y, c, 255);

      if (scaledHeat > 0.52) {
        px.setEmissive(x, y, c, Math.round(clamp((scaledHeat - 0.44) * 280, 80, 245)));
      }
    }
  }

  // Solar-gold plasma sear crest licks along leading top rim (Lv 4..6 base & Backdraft Lv 3..6)
  const drawGoldCrest = backdraft ? level >= 3 : level >= 4;
  if (drawGoldCrest) {
    const capY = Math.ceil(h * (level >= 6 ? 0.24 : 0.19));
    for (let y = 0; y < capY; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        if (depth[i] === 1 && (y === 0 || mask[i - w] === 0)) {
          const hi = ((x + y + seed) & 2) === 0;
          const col = hi ? BD.core : FL.crest;
          px.set(x, y, col, 255);
          px.setEmissive(x, y, col, 235);
        } else if (
          (backdraft || level >= 5) &&
          depth[i] === 2 &&
          y > 1 &&
          mask[i - w * 2] === 0 &&
          x > 3 &&
          x < w - 4
        ) {
          px.set(x, y, FL.crest, 255);
          px.setEmissive(x, y, FL.crest, 195);
        }
      }
    }
  }
}

/**
 * 2× Cobalt Plasma Apex Crown (`36×36` base / `40×40` gold-rimmed 3-orb high-tier):
 * open-cleft boiling plasma burst at the hard range wall.
 */
const FLAME_TIP_RAMP: MaterialRamp = [FL.outer, FL.mid, FL.bright, FL.bright, FL.core, FL.hot];

function paintFlameTip2x(px: Px2x, frame: 0 | 1, highTier: boolean): void {
  const w = px.w;
  const h = px.h;
  const total = w * h;
  ensureFlameScratch(total);
  const mask = scratchMask;
  const uField = scratchUField;
  mask.fill(0, 0, total);

  const cx = w * 0.5;
  const cy = h * 0.5;
  const wobble = frame === 0 ? 1 : -1;

  // Three boiling plasma orbs with distinct clefts so silhouette reads as a roaring crown
  const orbs: readonly (readonly [number, number, number])[] = highTier
    ? [
        [cx + wobble * 1.0, h * 0.31, w * 0.29],
        [w * 0.29, h * 0.62 - wobble * 0.8, w * 0.27],
        [w * 0.71, h * 0.62 + wobble * 0.8, w * 0.27],
      ]
    : [
        [cx + wobble * 0.8, h * 0.34, w * 0.3],
        [w * 0.31, h * 0.63 - wobble * 0.6, w * 0.27],
        [w * 0.69, h * 0.63 + wobble * 0.6, w * 0.27],
      ];

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let minU = 99;
      for (let k = 0; k < orbs.length; k++) {
        const [ox, oy, orad] = orbs[k]!;
        const dx = x + 0.5 - ox;
        const dy = y + 0.5 - oy;
        const ang = Math.atan2(dy, dx);
        const ripple = 1 + 0.09 * Math.sin(ang * 5 + frame * 1.9 + k * 2.1);
        const u = Math.hypot(dx, dy) / (orad * ripple);
        if (u < minU) minU = u;
      }
      if (minU > 1) continue;
      // Preserve crisp open clefts at bottom center and subtle lacy eddy pockets
      const dCenter = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / (w * 0.5);
      if (y > h * 0.78 && Math.abs(x + 0.5 - cx) < w * 0.14) continue;
      if (highTier && minU > 0.72 && dCenter > 0.42 && Math.sin(x * 0.7 + y * 0.6 + frame * 2.4) > 0.84) continue;
      const i = row + x;
      mask[i] = 1;
      uField[i] = minU;
    }
  }

  const depth = computeEdgeDepth(mask, w, h);
  const seed = (highTier ? 131 : 77) + frame * 13;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (mask[i] === 0) continue;
      const d = depth[i]!;
      const u = uField[i]!;

      if (d === 1) {
        px.set(x, y, highTier && y < h * 0.58 ? BD.rimDark : FL.deep, 255);
        continue;
      }
      if (highTier && d === 2) {
        const goldCol = y < h * 0.42 ? BD.core : FL.crest;
        px.set(x, y, goldCol, 255);
        px.setEmissive(x, y, goldCol, 215);
        continue;
      }
      if (!highTier && d === 2 && u > 0.78) {
        px.set(x, y, FL.outer, 255);
        continue;
      }

      const heat = Math.pow(Math.max(0, 1 - u * 0.86), 1.05) + (hash2d(x, y, seed) - 0.5) * 0.14;
      const c = pickDither(FLAME_TIP_RAMP, heat * (highTier ? 1.18 : 1.08) - 0.04, x, y, 0.22);
      px.set(x, y, c, 255);
      if (heat > 0.5) px.setEmissive(x, y, c, 225);
    }
  }
}

/**
 * Supersonic Oxy-Cobalt Jet Lance (`18×52`, `ham1_flame_jet_lance`):
 * needle-nosed cobalt plasma spear with twin gold-rimmed Mach shock collars.
 */
function paintFlameLance2x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;

  // Outer dark cobalt silhouette
  px.fillPoly(
    [
      [cx, 0.4],
      [cx + 6.4, 14],
      [cx + 4.8, h - 4],
      [cx, h - 0.5],
      [cx - 4.8, h - 4],
      [cx - 6.4, 14],
    ],
    FL.deep,
  );
  // Twin Mach shock-wing collars (upper & lower)
  for (const sy of [14, 30]) {
    px.fillPoly(
      [
        [cx, sy - 4.5],
        [w - 0.4, sy + 2.5],
        [w - 1.8, sy + 5.0],
        [cx, sy + 1.0],
        [1.8, sy + 5.0],
        [0.4, sy + 2.5],
      ],
      FL.deep,
    );
    px.fillPoly(
      [
        [cx, sy - 2.6],
        [w - 2.0, sy + 2.4],
        [cx, sy + 0.2],
        [2.0, sy + 2.4],
      ],
      sy === 14 ? FL.crest : FL.ring,
    );
  }
  // Mid cobalt plasma body
  px.fillPoly(
    [
      [cx, 2.2],
      [cx + 4.6, 14],
      [cx + 3.2, h - 6],
      [cx, h - 2.4],
      [cx - 3.2, h - 6],
      [cx - 4.6, 14],
    ],
    FL.outer,
  );
  px.fillPoly(
    [
      [cx, 3.6],
      [cx + 3.2, 14],
      [cx + 2.2, h - 8],
      [cx, h - 4.2],
      [cx - 2.2, h - 8],
      [cx - 3.2, 14],
    ],
    FL.bright,
  );
  // Incandescent core spine + solar-gold nose sear tip
  px.rect(cx - 2, 5, 4, h - 13, FL.core);
  px.rect(cx - 1, 2, 2, h - 9, FL.hot);
  px.rect(cx - 1, 1, 2, 2, BD.core);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if ((px.rgba[o + 3] ?? 0) === 0) continue;
      const hex = (px.rgba[o]! << 16) | (px.rgba[o + 1]! << 8) | px.rgba[o + 2]!;
      if (hex === FL.hot || hex === BD.core) px.setEmissive(x, y, hex, 255);
      else if (hex === FL.core || hex === FL.crest) px.setEmissive(x, y, hex, 210);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Emerald Prism Beam (Hollow-Rail Super-Cannon, true alpha=0 channels Lv 3..6)
// ─────────────────────────────────────────────────────────────────────────────

function liftBeamColor(c: number): number {
  if (c === BM.edge) return BM.dark;
  if (c === BM.dark) return BM.mid;
  if (c === BM.mid) return BM.core;
  if (c === BM.core) return BM.hot;
  return c;
}

/**
 * Paint a solid Emerald Prism Beam column (`Lv 1`, `Lv 2`, `wing`, `wing_hi`)
 * with 2 px `BM.edge` sheath, scrolling period-16 chevrons, and `#E8FFF0` plasma spine.
 */
function paintSolidBeam2x(px: Px2x, profile: readonly number[], isWing: boolean): void {
  const w = px.w;
  const h = px.h;
  const half = (w - 1) * 0.5;
  const rgba = px.rgba;

  const colBase = new Int32Array(w);
  const colLifted = new Int32Array(w);
  const colChevShift = new Int32Array(w);
  for (let x = 0; x < w; x++) {
    const base = profile[x] ?? BM.edge;
    const dist = Math.abs(x - half);
    colBase[x] = base;
    colLifted[x] = liftBeamColor(base);
    colChevShift[x] = Math.round(dist * 1.25);
  }

  for (let y = 0; y < h; y++) {
    const shimmer = !isWing && y % 8 === 3;
    let o = y * w * 4;
    for (let x = 0; x < w; x++) {
      let c = colBase[x]!;
      const isOuter = x < 2 || x >= w - 2;
      const chevPhase = mod(y - colChevShift[x]!, 16);
      const onCrest = chevPhase <= 1;

      if (!isOuter) {
        if (onCrest || (!isWing && chevPhase <= 2) || (shimmer && (x === 2 || x === w - 3))) {
          c = colLifted[x]!;
        }
      } else if ((x === 1 || x === w - 2) && onCrest && !isWing) {
        c = BM.dark;
      }

      rgba[o] = (c >>> 16) & 255;
      rgba[o + 1] = (c >>> 8) & 255;
      rgba[o + 2] = c & 255;
      rgba[o + 3] = 255;
      o += 4;
      if (c === BM.hot) px.setEmissive(x, y, BM.hot, 255);
      else if (c === BM.core) px.setEmissive(x, y, BM.core, 175);
    }
  }
}

interface HollowBeamSpec {
  /** Outer containment rail width on each side (px). */
  readonly railW: number;
  /** True `alpha=0` hollow channel width on each side (px). */
  readonly gapW: number;
  /** Phase offset in px (used for `shot_beam_lv6_alt` harmonic pulse). */
  readonly phaseY: number;
  /** Overpierce mode: pure white central filament + gold-charged outer rail nodes. */
  readonly overpierce: boolean;
}

/**
 * Monumental Hollow-Rail Emerald Prism Super-Cannon (Lv 3..6, `lv6_alt`, `overpierce`):
 * Central incandescent plasma core spine separated by TRUE `alpha=0` transparent channels
 * from sculpted outer emerald prism containment rails, bridged periodically by crisp chevron struts.
 */
function paintHollowRailBeam2x(px: Px2x, spec: HollowBeamSpec): void {
  const w = px.w;
  const h = px.h;
  const half = (w - 1) * 0.5;
  const { railW, gapW, phaseY, overpierce } = spec;
  const coreLeft = railW + gapW;
  const coreRight = w - 1 - railW - gapW;
  const coreHalf = Math.max(1, (coreRight - coreLeft) * 0.5);

  for (let y = 0; y < h; y++) {
    const py = mod(y + phaseY, 18);
    const bridgeRow = py === 7 || py === 8;
    const nodeRow = py >= 6 && py <= 9;
    const chevRow = mod(y + phaseY, 12);

    for (let x = 0; x < w; x++) {
      const dEdge = Math.min(x, w - 1 - x);
      const distCenter = Math.abs(x - half);

      if (dEdge < railW) {
        // Outer emerald prism containment rail
        let c: number;
        if (dEdge === 0 || dEdge === railW - 1) {
          c = nodeRow && dEdge === railW - 1 ? BM.mid : BM.edge;
        } else if (dEdge === 1) {
          c = nodeRow ? (overpierce ? POWER.gold : BM.core) : BM.dark;
        } else if (dEdge === railW - 2) {
          c = nodeRow ? (overpierce ? POWER.goldHi : BM.hot) : BM.mid;
        } else {
          c = nodeRow ? (overpierce ? POWER.goldHi : BM.core) : BM.mid;
        }
        px.set(x, y, c, 255);
        if (c === BM.hot || c === POWER.goldHi) px.setEmissive(x, y, c, 235);
        else if (c === BM.core || c === POWER.gold) px.setEmissive(x, y, c, 175);
      } else if (dEdge < railW + gapW) {
        // TRUE alpha=0 hollow-rail transparent channel (bridged only by crisp periodic energy lattice struts!)
        const gapPos = dEdge - railW;
        const chevBridge = mod(y + phaseY - gapPos * 2, 18);
        if (bridgeRow || (overpierce && chevBridge === 7)) {
          const c = gapPos === 0 || gapPos === gapW - 1 ? BM.mid : overpierce ? POWER.goldHi : BM.core;
          px.set(x, y, c, 255);
          px.setEmissive(x, y, c, 200);
        }
        // Otherwise stays alpha=0!
      } else {
        // Central incandescent plasma spine
        const u = distCenter / coreHalf;
        const chev = mod(y + phaseY - Math.round(distCenter * 1.4), 16);
        const onChevron = chev <= 2;
        let c: number;
        if (x === coreLeft || x === coreRight) {
          c = onChevron ? BM.dark : BM.edge;
        } else if (u > 0.72) {
          c = onChevron ? BM.mid : BM.dark;
        } else if (u > 0.44) {
          c = onChevron ? BM.core : BM.mid;
        } else if (u > 0.2) {
          c = onChevron || chevRow <= 1 ? BM.hot : BM.core;
        } else {
          c = overpierce || (onChevron && w >= 40) ? FX.flashWhite : BM.hot;
        }
        px.set(x, y, c, 255);
        if (c === FX.flashWhite || c === BM.hot) px.setEmissive(x, y, c, 255);
        else if (c === BM.core) px.setEmissive(x, y, BM.core, 190);
      }
    }
  }
}

const BEAM_SOLID_PROFILES: Readonly<Record<'wing' | 'wing_hi' | 1 | 2, readonly number[]>> = {
  // 8 px (4 px logical) slim flanking rail
  wing: [BM.edge, BM.dark, BM.mid, BM.hot, BM.hot, BM.mid, BM.dark, BM.edge],
  // 10 px (5 px logical) high-tier flanking rail
  wing_hi: [BM.edge, BM.edge, BM.dark, BM.mid, BM.hot, BM.hot, BM.mid, BM.dark, BM.edge, BM.edge],
  // 12 px (6 px logical) Lv 1 single razor
  1: [BM.edge, BM.edge, BM.dark, BM.mid, BM.core, BM.hot, BM.hot, BM.core, BM.mid, BM.dark, BM.edge, BM.edge],
  // 14 px (7 px logical) Lv 2 twin prism
  2: [
    BM.edge, BM.edge,
    BM.dark, BM.mid,
    BM.core, BM.core,
    BM.hot, BM.hot,
    BM.core, BM.core,
    BM.mid, BM.dark,
    BM.edge, BM.edge,
  ],
};

/**
 * Pierce-evolution electromagnetic rail (`18×92`, tiling across `72 px` pitch with period-24 collars).
 * Retained intact for `ham1_beam_railbeam` (`wpn_beam`).
 */
function paintBeamRail2x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;

  for (let y = 0; y < h; y++) {
    const p24 = mod(y, 24);
    const collarCore = p24 === 11 || p24 === 12;
    const collarRim = p24 === 10 || p24 === 13;

    for (let x = 0; x < w; x++) {
      const d = Math.abs(x + 0.5 - cx);
      let c: number;
      if (d >= cx - 2) {
        c = collarCore && d < cx - 1 ? BM.mid : BM.edge;
      } else if (d < 2) {
        c = BM.hot;
      } else if (d < 4) {
        c = collarCore ? BM.hot : BM.core;
      } else if (d < 5.5) {
        c = collarCore ? BM.core : collarRim ? BM.mid : BM.dark;
      } else {
        c = collarCore ? BM.mid : collarRim ? BM.dark : BM.edge;
      }
      px.set(x, y, c, 255);
      if (c === BM.hot) px.setEmissive(x, y, BM.hot, 255);
      else if (c === BM.core) px.setEmissive(x, y, BM.core, 185);
    }
  }
}

/** Crackling emerald chain-lightning arc (`12×32`). */
function paintBeamArc2x(px: Px2x): void {
  const spine: readonly (readonly [number, number])[] = [
    [6, 1],
    [3, 6],
    [8, 12],
    [3, 18],
    [8, 24],
    [5, 30],
  ];
  const fork: readonly (readonly [number, number])[] = [
    [8, 12],
    [10, 15],
    [9, 18],
  ];

  for (let i = 0; i < spine.length - 1; i++) {
    const [x0, y0] = spine[i]!;
    const [x1, y1] = spine[i + 1]!;
    px.line(x0, y0, x1, y1, BM.dark, 255, 5);
  }
  for (let i = 0; i < fork.length - 1; i++) {
    const [x0, y0] = fork[i]!;
    const [x1, y1] = fork[i + 1]!;
    px.line(x0, y0, x1, y1, BM.dark, 255, 3);
  }
  px.outline(BM.edge, 1, false);

  for (let i = 0; i < spine.length - 1; i++) {
    const [x0, y0] = spine[i]!;
    const [x1, y1] = spine[i + 1]!;
    px.line(x0, y0, x1, y1, BM.mid, 255, 3);
  }
  for (let i = 0; i < fork.length - 1; i++) {
    const [x0, y0] = fork[i]!;
    const [x1, y1] = fork[i + 1]!;
    px.line(x0, y0, x1, y1, BM.core, 255, 1);
  }
  for (let i = 0; i < spine.length - 1; i++) {
    const [x0, y0] = spine[i]!;
    const [x1, y1] = spine[i + 1]!;
    px.line(x0, y0, x1, y1, BM.hot, 255, 2);
  }

  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const o = (y * px.w + x) * 4;
      if ((px.rgba[o + 3] ?? 0) === 0) continue;
      const hex = (px.rgba[o]! << 16) | (px.rgba[o + 1]! << 8) | px.rgba[o + 2]!;
      if (hex === BM.hot) px.setEmissive(x, y, BM.hot, 255);
      else if (hex === BM.core) px.setEmissive(x, y, BM.core, 190);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Cyan Storm Fan (Upscaled Winged Spears, Swept Side Chevrons, Horizon Crescents, Hot Spear)
// ─────────────────────────────────────────────────────────────────────────────

function applySpreadEmissive(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if ((px.rgba[o + 3] ?? 0) === 0) continue;
      const hex = (px.rgba[o]! << 16) | (px.rgba[o + 1]! << 8) | px.rgba[o + 2]!;
      if (hex === FX.flashWhite || hex === POWER.goldHi) px.setEmissive(x, y, hex, 255);
      else if (hex === SP.core || hex === POWER.gold) px.setEmissive(x, y, hex, 215);
      else if (hex === SP.bright) px.setEmissive(x, y, SP.bright, 125);
    }
  }
}

/**
 * Sculpted winged plasma spear (`16×20` → `36×42`) with true `alpha=0` trailing swallowtail cutouts
 * and wing vents on Lv 4..6 so silhouettes look dramatic while keeping `L4` coverage lean!
 */
function paintSpreadSpear2x(px: Px2x, level: Tier, overpressure = false): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const wingY = h * (level >= 4 ? 0.44 : 0.48);
  const tipY = h * (level >= 5 ? 0.84 : 0.82);
  const innerX = w * (level >= 5 ? 0.16 : 0.18);
  const innerY = h * 0.64;
  const tailX = w * (level >= 4 ? 0.14 : 0.11);
  const tailY = h - 1.2;
  const notchY = h * (level >= 4 ? 0.74 : 0.8);

  const deepC = overpressure ? POWER.goldDeep : SP.deep;
  const darkC = overpressure ? POWER.gold : SP.dark;
  const brightC = overpressure ? POWER.goldHi : SP.bright;
  const coreC = overpressure ? FX.flashCream : SP.core;

  // Swept winged spear silhouette (deep swallowtail notch leaves crisp alpha=0 negative space)
  px.fillPoly(
    [
      [cx, 0.4],
      [w - 0.5, wingY],
      [w - 2.0, tipY],
      [cx + innerX, innerY],
      [cx + tailX, tailY],
      [cx, notchY],
      [cx - tailX, tailY],
      [cx - innerX, innerY],
      [2.0, tipY],
      [0.5, wingY],
    ],
    deepC,
  );
  px.fillPoly(
    [
      [cx, 2.2],
      [w - 2.5, wingY + 0.4],
      [w - 3.8, tipY - 2.4],
      [cx + innerX - 0.8, innerY - 2.0],
      [cx + tailX - 0.8, tailY - 2.6],
      [cx, notchY - 2.2],
      [cx - tailX + 0.8, tailY - 2.6],
      [cx - innerX + 0.8, innerY - 2.0],
      [3.8, tipY - 2.4],
      [2.5, wingY + 0.4],
    ],
    darkC,
  );
  // Secondary swept energy blade facets
  px.fillPoly(
    [
      [cx, 3.2],
      [w - 4.4, wingY + 0.2],
      [w - 5.4, tipY - 5.2],
      [cx + innerX - 0.6, h * 0.52],
      [cx, h * 0.7],
      [cx - innerX + 0.6, h * 0.52],
      [5.4, tipY - 5.2],
      [4.4, wingY + 0.2],
    ],
    brightC,
  );
  // Central plasma core diamond
  px.fillPoly(
    [
      [cx, 3.8],
      [cx + Math.max(2.2, w * 0.17), h * 0.4],
      [cx, h * 0.62],
      [cx - Math.max(2.2, w * 0.17), h * 0.4],
    ],
    coreC,
  );
  // Incandescent white arrowhead tip
  px.fillPoly(
    [
      [cx, 1.8],
      [cx + Math.max(1.6, w * 0.1), h * 0.26],
      [cx, h * 0.38],
      [cx - Math.max(1.6, w * 0.1), h * 0.26],
    ],
    FX.flashWhite,
  );

  // True alpha=0 aerodynamic wing-slot cutouts on Lv 4..6 & overpressure (leaner L4 coverage + crisp silhouette!)
  if (level >= 4) {
    const slotW = level >= 6 ? 3 : 2;
    const slotH = level >= 6 ? 6 : 4;
    const slotY = Math.round(h * 0.52);
    const slotDx = Math.round(w * 0.24);
    for (let sy = 0; sy < slotH; sy++) {
      for (let sx = 0; sx < slotW; sx++) {
        const lx = Math.round(cx - slotDx - sx);
        const rx = Math.round(cx + slotDx + sx - 1);
        const py = slotY + sy;
        if (lx > 2 && lx < w - 3 && py > 4 && py < h - 4) {
          const ol = (py * w + lx) * 4;
          px.rgba[ol + 3] = 0;
        }
        if (rx > 2 && rx < w - 3 && py > 4 && py < h - 4) {
          const or = (py * w + rx) * 4;
          px.rgba[or + 3] = 0;
        }
      }
    }
  }

  applySpreadEmissive(px);
}

/** Crisp swept side chevron (`10×14` → `22×30`, rotated along velocity in Wave 2A). */
function paintSpreadSide2x(px: Px2x, level: Tier): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const wingY = h * 0.45;
  const tipY = h - 1.2;
  const notchY = h * 0.72;

  px.fillPoly(
    [
      [cx, 0.4],
      [w - 0.5, wingY],
      [w - 1.6, tipY],
      [cx + w * 0.14, notchY],
      [cx, h * 0.88],
      [cx - w * 0.14, notchY],
      [1.6, tipY],
      [0.5, wingY],
    ],
    SP.deep,
  );
  px.fillPoly(
    [
      [cx, 2.2],
      [w - 2.3, wingY + 0.4],
      [w - 3.2, tipY - 2.4],
      [cx + w * 0.11, notchY - 1.8],
      [cx, h * 0.74],
      [cx - w * 0.11, notchY - 1.8],
      [3.2, tipY - 2.4],
      [2.3, wingY + 0.4],
    ],
    SP.dark,
  );
  px.fillPoly(
    [
      [cx, 3.0],
      [w - 3.6, wingY + 0.2],
      [cx + w * 0.1, h * 0.54],
      [cx, h * 0.68],
      [cx - w * 0.1, h * 0.54],
      [3.6, wingY + 0.2],
    ],
    SP.bright,
  );
  px.fillPoly(
    [
      [cx, 3.2],
      [cx + Math.max(1.5, w * 0.16), h * 0.42],
      [cx, h * 0.58],
      [cx - Math.max(1.5, w * 0.16), h * 0.42],
    ],
    SP.core,
  );
  px.rect(Math.round(cx - 1), 2, 2, level >= 4 ? 5 : 3, FX.flashWhite);
  applySpreadEmissive(px);
}

/** Swept horizon plasma crescent (`18×14` lo / `24×18` hi) with true `alpha=0` concave inner bay. */
function paintSpreadCrescent2x(px: Px2x, highTier: boolean): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const outerRx = w * 0.48;
  const outerRy = h * 0.92;
  const outerCy = h * 0.96;
  const innerRx = w * 0.41;
  const innerRy = h * (highTier ? 0.64 : 0.6);
  const innerCy = h * (highTier ? 1.06 : 1.04);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ox = (x + 0.5 - cx) / outerRx;
      const oy = (y + 0.5 - outerCy) / outerRy;
      const od = ox * ox + oy * oy;
      if (od > 1) continue;

      const ix = (x + 0.5 - cx) / innerRx;
      const iy = (y + 0.5 - innerCy) / innerRy;
      const id = ix * ix + iy * iy;
      if (id < 1) continue;

      // Crisp 1 px dark teal outline along outer and inner crescent arcs
      const nearOuter = od > 0.8;
      const nearInner = id < 1.18;
      let c: number;
      if (nearOuter || nearInner) {
        c = SP.deep;
      } else if (od < 0.56 && Math.abs(ox) < 0.55) {
        c = FX.flashWhite;
      } else if (Math.abs(ox) < 0.72 && od < 0.7) {
        c = SP.core;
      } else if (od < 0.76) {
        c = SP.bright;
      } else {
        c = SP.dark;
      }
      px.set(x, y, c, 255);
    }
  }
  applySpreadEmissive(px);
}

/** 10×10 cyan shrapnel burst pellet (`ham1_spread_flak`). */
function paintSpreadFlak2x(px: Px2x): void {
  const c = 5;
  px.fillPoly(
    [
      [c, 0.5],
      [6.8, 3.2],
      [9.5, c],
      [6.8, 6.8],
      [c, 9.5],
      [3.2, 6.8],
      [0.5, c],
      [3.2, 3.2],
    ],
    SP.deep,
  );
  px.fillPoly(
    [
      [c, 1.8],
      [6.4, 3.8],
      [8.2, c],
      [6.4, 6.2],
      [c, 8.2],
      [3.6, 6.2],
      [1.8, c],
      [3.6, 3.8],
    ],
    SP.bright,
  );
  px.rect(3, 3, 4, 4, SP.core);
  px.rect(4, 4, 2, 2, FX.flashWhite);
  px.setEmissive(4, 4, FX.flashWhite, 255);
  px.setEmissive(5, 4, FX.flashWhite, 255);
  px.setEmissive(4, 5, FX.flashWhite, 255);
  px.setEmissive(5, 5, FX.flashWhite, 255);
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Volt-Seeker Swarm (Upscaled Delta-Wing Missiles, Heavy Cruise Seekers, Breach Warhead)
// ─────────────────────────────────────────────────────────────────────────────

function applySeekerEmissive(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if ((px.rgba[o + 3] ?? 0) === 0) continue;
      const hex = (px.rgba[o]! << 16) | (px.rgba[o + 1]! << 8) | px.rgba[o + 2]!;
      if (hex === SK.hot || hex === FX.flashWhite || hex === POWER.goldHi) px.setEmissive(x, y, hex, 255);
      else if (hex === SK.core || hex === POWER.gold) px.setEmissive(x, y, hex, 205);
    }
  }
}

/** Upscaled sleek Volt-Lime delta-wing homing missile (`12×18` → `22×30`). */
function paintSeekerMissile2x(px: Px2x, level: Tier): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const finY = h * 0.54;
  const tailY = h - 1.4;
  const waist = Math.max(2.2, w * 0.22);

  // Dark olive-lime outer delta silhouette
  px.fillPoly(
    [
      [cx, 0.4],
      [cx + waist + 0.8, h * 0.34],
      [w - 0.5, finY],
      [w - 1.4, tailY],
      [cx + waist * 0.75, h * 0.78],
      [cx, h - 0.6],
      [cx - waist * 0.75, h * 0.78],
      [1.4, tailY],
      [0.5, finY],
      [cx - waist - 0.8, h * 0.34],
    ],
    SK.deep,
  );
  // Swept volt-lime fuselage & delta stabilizer wings
  px.fillPoly(
    [
      [cx, 2.0],
      [cx + waist, h * 0.36],
      [w - 2.2, finY + 0.5],
      [w - 2.8, tailY - 2.2],
      [cx + waist * 0.55, h * 0.7],
      [cx, h - 3.0],
      [cx - waist * 0.55, h * 0.7],
      [2.8, tailY - 2.2],
      [2.2, finY + 0.5],
      [cx - waist, h * 0.36],
    ],
    SK.dark,
  );
  // Bright volt-lime dorsal spine & wing leading edges
  px.fillPoly(
    [
      [cx, 2.6],
      [cx + waist * 0.9, h * 0.44],
      [w - 3.6, finY + 1.4],
      [cx + waist * 0.45, h * 0.68],
      [cx, h - 4.0],
      [cx - waist * 0.45, h * 0.68],
      [3.6, finY + 1.4],
      [cx - waist * 0.9, h * 0.44],
    ],
    SK.bright,
  );
  // Luminous core & incandescent seeker warhead nose
  px.fillPoly(
    [
      [cx, 3.0],
      [cx + Math.max(1.6, waist * 0.55), h * 0.44],
      [cx, h * 0.66],
      [cx - Math.max(1.6, waist * 0.55), h * 0.44],
    ],
    SK.core,
  );
  px.rect(Math.round(cx - 1), 2, 2, level >= 4 ? 5 : 3, SK.hot);
  // Rear plasma thruster flare
  px.rect(Math.round(cx - 1), h - 3, 2, 2, level >= 5 ? FX.flashWhite : SK.hot);

  applySeekerEmissive(px);
}

/** Heavy Cruise Seeker (`18×28` lo / `24×36` hi): armored twin-fin cruiser with canards & dual thruster vents. */
function paintSeekerCruise2x(px: Px2x, highTier: boolean): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const bodyW = highTier ? 5.2 : 4.0;

  // Forward canard winglets
  px.fillPoly(
    [
      [cx, h * 0.16],
      [w - 2.4, h * 0.32],
      [w - 3.2, h * 0.4],
      [cx, h * 0.3],
      [3.2, h * 0.4],
      [2.4, h * 0.32],
    ],
    SK.deep,
  );
  // Swept heavy main delta wings
  px.fillPoly(
    [
      [cx, h * 0.4],
      [w - 0.5, h * 0.64],
      [w - 1.6, h - 2.6],
      [cx + bodyW * 0.7, h * 0.8],
      [cx - bodyW * 0.7, h * 0.8],
      [1.6, h - 2.6],
      [0.5, h * 0.64],
    ],
    SK.deep,
  );
  // Main armored cruise fuselage
  px.fillPoly(
    [
      [cx, 0.5],
      [cx + bodyW, h * 0.24],
      [cx + bodyW, h - 3.0],
      [cx + bodyW * 0.5, h - 0.6],
      [cx - bodyW * 0.5, h - 0.6],
      [cx - bodyW, h - 3.0],
      [cx - bodyW, h * 0.24],
    ],
    SK.deep,
  );
  // Inner wing fills
  px.fillPoly(
    [
      [cx, h * 0.44],
      [w - 2.4, h * 0.65],
      [w - 3.2, h - 4.6],
      [cx + bodyW * 0.5, h * 0.74],
      [cx - bodyW * 0.5, h * 0.74],
      [3.2, h - 4.6],
      [2.4, h * 0.65],
    ],
    SK.dark,
  );
  // Armored steel-lime body plating + twin volt-lime energy conduits
  px.fillPoly(
    [
      [cx, 2.2],
      [cx + bodyW - 1.4, h * 0.26],
      [cx + bodyW - 1.4, h - 4.6],
      [cx - bodyW + 1.4, h - 4.6],
      [cx - bodyW + 1.4, h * 0.26],
    ],
    SK.bright,
  );
  px.rect(Math.round(cx - 2), Math.round(h * 0.22), 4, Math.round(h * 0.52), SK.core);
  // Incandescent warhead nose cone
  px.fillPoly(
    [
      [cx, 2.0],
      [cx + 2.4, h * 0.22],
      [cx, h * 0.3],
      [cx - 2.4, h * 0.22],
    ],
    highTier ? FX.flashWhite : SK.hot,
  );
  // Twin thruster exhaust glow
  px.rect(Math.round(cx - 3), h - 3, 2, 2, SK.hot);
  px.rect(Math.round(cx + 1), h - 3, 2, 2, SK.hot);

  applySeekerEmissive(px);
}

/** Gold-tipped Armor-Breach Warhead (`20×30`, `ham1_seeker_breach`). */
function paintSeekerBreach2x(px: Px2x): void {
  const cx = px.w * 0.5;

  // Heavy delta body in volt-lime
  paintSeekerMissile2x(px, 5);
  // Heavy gold armor-piercing bunker-buster nose cap
  px.fillPoly(
    [
      [cx, 0.4],
      [cx + 5.2, 10.2],
      [cx + 3.4, 12.6],
      [cx, 10.6],
      [cx - 3.4, 12.6],
      [cx - 5.2, 10.2],
    ],
    POWER.goldDeep,
  );
  px.fillPoly(
    [
      [cx, 1.8],
      [cx + 3.6, 9.6],
      [cx, 9.2],
      [cx - 3.6, 9.6],
    ],
    POWER.gold,
  );
  px.fillPoly(
    [
      [cx, 2.4],
      [cx + 2.0, 7.6],
      [cx, 8.2],
      [cx - 2.0, 7.6],
    ],
    POWER.goldHi,
  );
  px.rect(Math.round(cx - 1), 2, 2, 4, FX.flashWhite);
  applySeekerEmissive(px);
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. 1989 Fire Shark Flamer (Scalloped Billowing Ribbons, 3-Orb Crowns, Ignition Bulbs)
// ─────────────────────────────────────────────────────────────────────────────

const FLAMER_RAMP: MaterialRamp = [FM.deep, FM.outer, FM.mid, FM.mid, FM.core, FM.hot, FM.white];

/**
 * 1989 Toaplan Fire Shark billowing flame ribbon segment (`16×72`, `18×74`, `20×72`, `22×74`):
 *  - Organic scalloped billowing silhouette with deeper S-wave `alpha=0` pinched waists (`fill ∈ [0.50, 0.55]`).
 *  - 4 animation frames (`frame = 0..3`) scrolling billows & lateral sway continuously upward.
 *  - 1 px `FM.crust` (`0x520b05`) dark contour strictly safe under `HIGH_CONTRAST_MATRIX` (`V <= 0.27`).
 */
function paintFlamerRibbon2x(px: Px2x, frame: 0 | 1 | 2 | 3, widthClass: 0 | 1 | 2 | 3): void {
  const w = px.w;
  const h = px.h;
  const total = w * h;
  ensureFlameScratch(total);
  const mask = scratchMask;
  const uField = scratchUField;
  mask.fill(0, 0, total);

  const cx = w * 0.5;
  const phase = frame * Math.PI * 0.5;
  const maxHalfW = w * 0.5 - 0.35;
  const seed = 41 + widthClass * 19 + frame * 7;

  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h; // 0 = top (leading), 1 = bottom (trailing)
    // Gentle top/bottom rounded taper so chained segments overlap smoothly without flat seams
    const capEnv =
      t < 0.1
        ? Math.sqrt(Math.max(0, 1 - Math.pow((0.1 - t) / 0.1, 2)))
        : t > 0.9
          ? Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.9) / 0.1, 2)))
          : 1.0;

    // 3.5 billowing fireball lobes with deeper S-wave true alpha=0 pinched waists (calibrated fill in [0.50, 0.55])
    const sWave = Math.abs(Math.sin(t * Math.PI * 3.5 + phase));
    const billow = 0.2 + 0.8 * Math.pow(sWave, 1.72);
    // Subtle lateral liquid-fire undulation
    const sway = Math.sin(t * Math.PI * 2.0 + phase) * (w * 0.085);
    const hw = maxHalfW * capEnv * billow;
    if (hw < 0.75) continue;

    const invHw = 1 / hw;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - (cx + sway);
      const u = Math.abs(dx) * invHw;
      if (u > 1) continue;
      // Carve deeper organic scalloped notch bites at pinched waists for authentic 1989 boiling flame silhouette
      if (billow < 0.58 && u > 0.72) continue;
      const i = row + x;
      mask[i] = 1;
      uField[i] = u;
    }
  }

  const depth = computeEdgeDepth(mask, w, h);

  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h;
    const row = y * w;
    const billowHeat = 0.92 + 0.16 * Math.abs(Math.sin(t * Math.PI * 3.5 + phase));
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (mask[i] === 0) continue;
      const d = depth[i]!;
      const u = uField[i]!;

      if (d === 1) {
        px.set(x, y, FM.crust, 255);
        continue;
      }
      if (d === 2 && u > 0.78) {
        px.set(x, y, FM.deep, 255);
        continue;
      }

      const swirl = Math.sin(t * 24 + phase - u * 4.2) * 0.07;
      const noise = (hash2d(x, y, seed) - 0.5) * 0.1;
      const radial = Math.pow(Math.max(0, 1 - u * 0.85), 1.05);
      const heat = radial * billowHeat * (1.04 + widthClass * 0.04) + swirl + noise;
      const c = pickDither(FLAMER_RAMP, heat - 0.04, x, y, 0.22);
      px.set(x, y, c, 255);
      if (heat > 0.56) {
        px.setEmissive(x, y, c, Math.round(clamp((heat - 0.48) * 290, 80, 250)));
      }
    }
  }
}

/**
 * 1989 Fire Shark boiling 3-sphere fireball tip crown (`30×30` lo, `40×40` hi, `46×46` solar supernova):
 * Three overlapping roaring fireball orbs with distinct open `alpha=0` clefts between them.
 */
function paintFlamerCrown2x(px: Px2x, frame: 0 | 1, variant: 'lo' | 'hi' | 'super'): void {
  const w = px.w;
  const h = px.h;
  const total = w * h;
  ensureFlameScratch(total);
  const mask = scratchMask;
  const uField = scratchUField;
  mask.fill(0, 0, total);

  const cx = w * 0.5;
  const wob = frame === 0 ? 1 : -1;
  const isSuper = variant === 'super';
  const rScale = isSuper ? 0.3 : variant === 'hi' ? 0.29 : 0.285;

  // Classic 3-orb Fire Shark fireball cluster: apex sphere + left/right boiling shoulder spheres
  const orbs: readonly (readonly [number, number, number])[] = [
    [cx + wob * 0.9, h * 0.31, w * rScale],
    [w * 0.29, h * 0.63 - wob * 0.8, w * (rScale - 0.015)],
    [w * 0.71, h * 0.63 + wob * 0.8, w * (rScale - 0.015)],
  ];

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let minU = 99;
      for (let k = 0; k < orbs.length; k++) {
        const [ox, oy, orad] = orbs[k]!;
        const dx = x + 0.5 - ox;
        const dy = y + 0.5 - oy;
        const ang = Math.atan2(dy, dx);
        const tongueFreq = isSuper ? 7 : 5;
        const ripple = 1 + (isSuper ? 0.12 : 0.085) * Math.sin(ang * tongueFreq + frame * 1.8 + k * 2.2);
        const u = Math.hypot(dx, dy) / (orad * ripple);
        if (u < minU) minU = u;
      }
      if (minU > 1) continue;
      // Preserve open bottom cleft between lower two spheres
      if (y > h * 0.8 && Math.abs(x + 0.5 - cx) < w * 0.15) continue;
      const i = row + x;
      mask[i] = 1;
      uField[i] = minU;
    }
  }

  const depth = computeEdgeDepth(mask, w, h);
  const seed = (isSuper ? 211 : variant === 'hi' ? 149 : 83) + frame * 17;
  const ramp: MaterialRamp = isSuper
    ? [FM.outer, FM.mid, FM.core, FM.hot, FM.white, FX.flashWhite]
    : [FM.deep, FM.outer, FM.mid, FM.core, FM.hot, FM.white];

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (mask[i] === 0) continue;
      const d = depth[i]!;
      const u = uField[i]!;

      if (d === 1) {
        px.set(x, y, FM.crust, 255);
        continue;
      }
      if (d === 2 && u > 0.78) {
        px.set(x, y, isSuper ? FM.outer : FM.deep, 255);
        continue;
      }

      const heat = Math.pow(Math.max(0, 1 - u * 0.85), 1.0) * (isSuper ? 1.24 : variant === 'hi' ? 1.14 : 1.06) +
        (hash2d(x, y, seed) - 0.5) * 0.12;
      const c = pickDither(ramp, heat - 0.04, x, y, 0.22);
      px.set(x, y, c, 255);
      if (heat > 0.52) px.setEmissive(x, y, c, 235);
    }
  }
}

/** Glowing Fire Shark wingtip ignition fireball bulb (`24×24`, `fx_flamer_bulb_0..1`). */
function paintFlamerBulb2x(px: Px2x, frame: 0 | 1): void {
  const w = px.w;
  const h = px.h;
  const total = w * h;
  ensureFlameScratch(total);
  const mask = scratchMask;
  const uField = scratchUField;
  mask.fill(0, 0, total);

  const cx = w * 0.5;
  const cy = h * 0.52;
  const baseR = w * (frame === 0 ? 0.42 : 0.45);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const ang = Math.atan2(dy, dx);
      // Upward-licking ignition flare lobes
      const upBoost = dy < 0 ? 1.14 : 0.94;
      const ripple = (1 + 0.12 * Math.sin(ang * 5 + frame * 2.1)) * upBoost;
      const u = Math.hypot(dx, dy) / (baseR * ripple);
      if (u > 1) continue;
      const i = row + x;
      mask[i] = 1;
      uField[i] = u;
    }
  }

  const depth = computeEdgeDepth(mask, w, h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (mask[i] === 0) continue;
      const d = depth[i]!;
      const u = uField[i]!;
      if (d === 1) {
        px.set(x, y, FM.crust, 255);
        continue;
      }
      const heat = Math.pow(Math.max(0, 1 - u * 0.86), 1.05) * 1.16 + (hash2d(x, y, 59 + frame * 11) - 0.5) * 0.1;
      const c = pickDither(FLAMER_RAMP, heat - 0.04, x, y, 0.2);
      px.set(x, y, c, 255);
      if (heat > 0.5) px.setEmissive(x, y, c, 240);
    }
  }
}

/**
 * Dedicated `shot_flamer_spark` (`10×12`, `L4_PlayerFire`):
 * Scarlet-gold glowing ember dart shed along flanking sweep arcs by `ham1_flamer_hydra_sweep`.
 * Uses `FM.crust` (`0x520b05`) dark contour + scarlet-orange-gold core for 0 forbidden magenta across all 5 CVD/HC paths.
 */
function paintFlamerSpark2x(px: Px2x): void {
  const cx = 5;
  // Tapered teardrop-spear ember silhouette (1 px HC-safe FM.crust rim)
  px.fillPoly(
    [
      [cx, 0.5],
      [8.4, 4.4],
      [7.2, 8.2],
      [cx, 11.4],
      [2.8, 8.2],
      [1.6, 4.4],
    ],
    FM.crust,
  );
  // Scarlet-orange ember mantle
  px.fillPoly(
    [
      [cx, 1.8],
      [7.1, 4.6],
      [6.1, 7.8],
      [cx, 10.0],
      [3.9, 7.8],
      [2.9, 4.6],
    ],
    FM.mid,
  );
  // Glowing molten-gold ember core
  px.fillPoly(
    [
      [cx, 2.5],
      [6.2, 4.8],
      [cx, 8.4],
      [3.8, 4.8],
    ],
    FM.core,
  );
  // Incandescent solar-gold / cream leading hotspot
  px.rect(4, 3, 2, 3, FM.hot, 255);
  px.rect(4, 3, 2, 2, FM.white, 255);
  for (let y = 3; y <= 6; y++) {
    for (let x = 4; x <= 5; x++) {
      const col = y <= 4 ? FM.white : y === 5 ? FM.hot : FM.core;
      px.setEmissive(x, y, col, y <= 4 ? 255 : y === 5 ? 235 : 195);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Wingman Compact Shots & L4 Arc-Chain Bolt
// ─────────────────────────────────────────────────────────────────────────────

function paintWingmanDart2x(px: Px2x): void {
  const cx = 4;
  px.fillPoly(
    [
      [cx, 0.4],
      [7.4, 6.4],
      [6.2, 11.2],
      [cx, 8.8],
      [1.8, 11.2],
      [0.6, 6.4],
    ],
    SP.deep,
  );
  px.fillPoly(
    [
      [cx, 1.8],
      [6.2, 6.5],
      [cx, 7.6],
      [1.8, 6.5],
    ],
    SP.bright,
  );
  px.rect(3, 2, 2, 3, FX.flashWhite);
  px.rect(3, 5, 2, 2, SP.core);
  px.setEmissive(3, 2, FX.flashWhite, 255);
  px.setEmissive(4, 2, FX.flashWhite, 255);
  px.setEmissive(3, 3, FX.flashWhite, 240);
  px.setEmissive(4, 3, FX.flashWhite, 240);
  px.setEmissive(3, 5, SP.core, 190);
  px.setEmissive(4, 5, SP.core, 190);
}

function paintWingmanMissile2x(px: Px2x): void {
  px.fillPoly(
    [
      [1, 8.5],
      [9, 8.5],
      [9.4, 10.6],
      [0.6, 10.6],
    ],
    ENEMY.steelDark,
  );
  px.rect(3, 3, 4, 7, ENEMY.steel, 255);
  px.rect(3, 3, 2, 6, ENEMY.steelLight, 255);
  px.rect(6, 4, 1, 5, ENEMY.steelDeep, 255);
  px.fillPoly(
    [
      [5, 0.5],
      [7.2, 3.4],
      [2.8, 3.4],
    ],
    POWER.gold,
  );
  px.rect(4, 1, 2, 2, FX.flashWhite);
  px.outline(ENEMY.outline, 1, false);
  // Warm fiery thruster exhaust (using Flamer orange-gold tokens)
  px.rect(4, 10, 2, 1, FM.hot, 255);
  px.rect(4, 11, 2, 1, FM.core, 235);
  px.setEmissive(4, 1, FX.flashWhite, 240);
  px.setEmissive(5, 1, FX.flashWhite, 240);
  px.setEmissive(4, 10, FM.hot, 235);
  px.setEmissive(5, 10, FM.hot, 235);
}

function paintArcBolt2x(px: Px2x): void {
  const spine: readonly (readonly [number, number])[] = [
    [5, 0],
    [2, 5],
    [7, 11],
    [2, 17],
    [7, 23],
    [4, 28],
    [5, 31],
  ];
  const fork: readonly (readonly [number, number])[] = [
    [7, 11],
    [9, 14],
    [8, 17],
  ];
  for (let i = 0; i < spine.length - 1; i++) {
    const [x0, y0] = spine[i]!;
    const [x1, y1] = spine[i + 1]!;
    px.line(x0, y0, x1, y1, BM.dark, 255, 3);
  }
  for (let i = 0; i < fork.length - 1; i++) {
    const [x0, y0] = fork[i]!;
    const [x1, y1] = fork[i + 1]!;
    px.line(x0, y0, x1, y1, BM.dark, 255, 2);
  }
  px.outline(BM.edge, 1, false);
  for (let i = 0; i < spine.length - 1; i++) {
    const [x0, y0] = spine[i]!;
    const [x1, y1] = spine[i + 1]!;
    px.line(x0, y0, x1, y1, BM.mid, 255, 2);
  }
  for (let i = 0; i < fork.length - 1; i++) {
    const [x0, y0] = fork[i]!;
    const [x1, y1] = fork[i + 1]!;
    px.line(x0, y0, x1, y1, BM.core, 255, 1);
  }
  for (let i = 0; i < spine.length - 1; i++) {
    const [x0, y0] = spine[i]!;
    const [x1, y1] = spine[i + 1]!;
    px.line(x0, y0, x1, y1, BM.hot, 255, 1);
  }
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const o = (y * px.w + x) * 4;
      if ((px.rgba[o + 3] ?? 0) === 0) continue;
      const hex = (px.rgba[o]! << 16) | (px.rgba[o + 1]! << 8) | px.rgba[o + 2]!;
      if (hex === BM.hot) px.setEmissive(x, y, BM.hot, 255);
      else if (hex === BM.core) px.setEmissive(x, y, BM.core, 200);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. 15 Tiered Muzzle Flares (`_t1/_t2/_t3`, L4_PlayerFire, anchor [0.5, 1])
// ─────────────────────────────────────────────────────────────────────────────

function paintMuzzleSpreadTier2x(px: Px2x, tier: MuzzleTier): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;

  // Escalating splayed cyan fan blast wings + central plasma spike
  px.fillPoly(
    [
      [0.8, h * 0.14],
      [w * 0.28, h * 0.44],
      [cx, 0.6],
      [w * 0.72, h * 0.44],
      [w - 0.8, h * 0.14],
      [w * 0.84, h * 0.76],
      [cx + w * 0.16, h - 0.4],
      [cx - w * 0.16, h - 0.4],
      [w * 0.16, h * 0.76],
    ],
    SP.deep,
  );
  px.fillPoly(
    [
      [2.6, h * 0.24],
      [w * 0.31, h * 0.5],
      [cx, 2.4],
      [w * 0.69, h * 0.5],
      [w - 2.6, h * 0.24],
      [w * 0.78, h * 0.72],
      [cx + w * 0.12, h - 1.2],
      [cx - w * 0.12, h - 1.2],
      [w * 0.22, h * 0.72],
    ],
    SP.bright,
  );
  px.fillPoly(
    [
      [cx, h * 0.28],
      [cx + w * 0.2, h * 0.64],
      [cx + w * 0.1, h - 1.2],
      [cx - w * 0.1, h - 1.2],
      [cx - w * 0.2, h * 0.64],
    ],
    SP.core,
  );
  // Tier 2–3 horizontal crescent shockwave flash bar
  if (tier >= 2) {
    const barY = Math.round(h * 0.64);
    px.rect(Math.round(w * 0.14), barY, Math.round(w * 0.72), tier === 3 ? 3 : 2, SP.core);
  }
  const coreW = tier === 3 ? 8 : tier === 2 ? 6 : 4;
  const coreH = tier === 3 ? 6 : tier === 2 ? 5 : 4;
  px.rect(Math.round(cx - coreW * 0.5), h - coreH - 1, coreW, coreH, FX.flashWhite);
  applySpreadEmissive(px);
}

function paintMuzzleFlameTier2x(px: Px2x, tier: MuzzleTier): void {
  const w = px.w;
  const h = px.h;
  const total = w * h;
  ensureFlameScratch(total);
  const mask = scratchMask;
  mask.fill(0, 0, total);
  const cx = w * 0.5;
  const tongueFreq = tier === 3 ? 0.52 : tier === 2 ? 0.65 : 0.82;

  for (let y = 0; y < h; y++) {
    const t = 1 - (y + 0.5) / h; // 0 = nose base, 1 = flaring tips
    const hw = (w * 0.5 - 0.5) * (0.34 + 0.66 * Math.sin(clamp(t * 1.32, 0, 1) * Math.PI * 0.68));
    for (let x = 0; x < w; x++) {
      const dx = Math.abs(x + 0.5 - cx);
      if (dx > hw) continue;
      if (t > 0.56) {
        const tongue = Math.abs(Math.sin((x + 0.5) * tongueFreq + tier));
        if (t > 0.56 + 0.42 * tongue) continue;
      }
      mask[y * w + x] = 1;
    }
  }

  const depth = computeEdgeDepth(mask, w, h);
  const ramp: MaterialRamp =
    tier === 3
      ? [FL.outer, FL.mid, FL.bright, FL.core, FL.hot, FL.hot]
      : tier === 2
        ? [FL.outer, FL.mid, FL.bright, FL.core, FL.hot]
        : [FL.outer, FL.mid, FL.bright, FL.core];

  for (let y = 0; y < h; y++) {
    const t = 1 - (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (mask[i] === 0) continue;
      if (depth[i] === 1) {
        px.set(x, y, tier === 3 && t > 0.68 ? FL.crest : FL.deep, 255);
        continue;
      }
      const u = Math.abs(x + 0.5 - cx) / Math.max(1, w * 0.46);
      const heat = (1 - u * 0.84) * (1.28 - t * 0.72);
      const c = pickDither(ramp, heat, x, y, 0.2);
      px.set(x, y, c, 255);
      if (heat > 0.5) px.setEmissive(x, y, c, 235);
    }
  }
  // Tier 3 solar-gold ionized sear sparks flanking the cobalt furnace blast
  if (tier === 3) {
    for (const [sx, sy] of [
      [4, 8],
      [w - 6, 8],
      [9, 4],
      [w - 11, 4],
    ] as const) {
      px.rect(sx, sy, 2, 2, FL.crest, 255);
      px.setEmissive(sx, sy, FL.crest, 230);
    }
  }
}

function paintMuzzleBeamTier2x(px: Px2x, tier: MuzzleTier): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;

  // Focused prism funnel + tier-escalating horizontal harmonic halo wings
  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h; // 0 = top (meets beam), 1 = nose emitter
    const topHalf = tier === 3 ? 6.5 : tier === 2 ? 4.5 : 3.2;
    const hw = topHalf + (w * 0.44 - topHalf) * Math.pow(t, 1.45);
    const ring = y >= h - Math.round(h * 0.34) && y <= h - Math.round(h * 0.22);
    for (let x = 0; x < w; x++) {
      const d = Math.abs(x + 0.5 - cx);
      if (d > hw) continue;
      const u = d / hw;
      let c: number;
      if (d >= hw - 1.6) c = BM.edge;
      else if (u > 0.62) c = ring ? BM.mid : BM.dark;
      else if (u > 0.38) c = ring ? BM.core : BM.mid;
      else if (u > 0.18) c = ring ? BM.hot : BM.core;
      else c = tier === 3 ? FX.flashWhite : BM.hot;
      px.set(x, y, c, 255);
      if (c === BM.hot || c === FX.flashWhite) px.setEmissive(x, y, c, 255);
      else if (c === BM.core) px.setEmissive(x, y, BM.core, 190);
    }
  }

  // Tier 2–3 emerald prism containment forks flanking emitter
  if (tier >= 2) {
    const forkY = h - 4;
    px.rect(1, forkY - 2, w - 2, 4, BM.edge);
    px.rect(2, forkY - 1, w - 4, 2, tier === 3 ? BM.hot : BM.core);
    if (tier === 3) {
      // Twin outer rail-discharge prongs
      px.rect(2, Math.round(h * 0.34), 3, Math.round(h * 0.52), BM.edge);
      px.rect(3, Math.round(h * 0.38), 1, Math.round(h * 0.44), BM.core);
      px.rect(w - 5, Math.round(h * 0.34), 3, Math.round(h * 0.52), BM.edge);
      px.rect(w - 4, Math.round(h * 0.38), 1, Math.round(h * 0.44), BM.core);
    }
  }
}

function paintMuzzleSeekerTier2x(px: Px2x, tier: MuzzleTier): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;

  // Dual lateral wing-pod launch plumes + central exhaust star
  px.fillPoly(
    [
      [1.0, h * 0.18],
      [w * 0.32, h * 0.44],
      [cx, 0.8],
      [w * 0.68, h * 0.44],
      [w - 1.0, h * 0.18],
      [w * 0.86, h * 0.72],
      [cx + w * 0.16, h - 0.5],
      [cx - w * 0.16, h - 0.5],
      [w * 0.14, h * 0.72],
    ],
    SK.deep,
  );
  px.fillPoly(
    [
      [2.8, h * 0.28],
      [w * 0.34, h * 0.5],
      [cx, 2.6],
      [w * 0.66, h * 0.5],
      [w - 2.8, h * 0.28],
      [w * 0.8, h * 0.68],
      [cx + w * 0.12, h - 1.4],
      [cx - w * 0.12, h - 1.4],
      [w * 0.2, h * 0.68],
    ],
    SK.bright,
  );
  const coreW = tier === 3 ? 10 : tier === 2 ? 7 : 4;
  px.rect(Math.round(cx - coreW * 0.5), h - 6, coreW, 5, SK.core);
  px.rect(Math.round(cx - coreW * 0.25), h - 5, Math.max(2, Math.round(coreW * 0.5)), 4, SK.hot);
  if (tier === 3) {
    // Wing-pod twin ignition hotspots
    px.rect(4, Math.round(h * 0.46), 4, 4, SK.hot);
    px.rect(w - 8, Math.round(h * 0.46), 4, 4, SK.hot);
  }
  applySeekerEmissive(px);
}

/**
 * Fire Shark Flamer tiered muzzles (`24×18`, `40×28`, `56×36`).
 * `tier === 3` (`fx_muzzle_flamer_t3`, `56×36`) paints the iconic 1989 Fire Shark
 * **twin glowing wing-root fireball ignition bulbs** flanking the blazing central furnace!
 */
function paintMuzzleFlamerTier2x(px: Px2x, tier: MuzzleTier): void {
  const w = px.w;
  const h = px.h;
  const total = w * h;
  ensureFlameScratch(total);
  const mask = scratchMask;
  const uField = scratchUField;
  mask.fill(0, 0, total);
  const cx = w * 0.5;

  if (tier < 3) {
    // Tier 1 & 2: billowing scarlet-orange-gold ignition crown
    const orbs: readonly (readonly [number, number, number])[] =
      tier === 1
        ? [
            [cx, h * 0.46, w * 0.34],
            [w * 0.28, h * 0.72, w * 0.22],
            [w * 0.72, h * 0.72, w * 0.22],
          ]
        : [
            [cx, h * 0.42, w * 0.3],
            [w * 0.26, h * 0.66, w * 0.24],
            [w * 0.74, h * 0.66, w * 0.24],
          ];
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let minU = 99;
        for (let k = 0; k < orbs.length; k++) {
          const [ox, oy, orad] = orbs[k]!;
          const dx = x + 0.5 - ox;
          const dy = y + 0.5 - oy;
          const ang = Math.atan2(dy, dx);
          const ripple = 1 + 0.1 * Math.sin(ang * 5 + tier + k * 2.0);
          const u = Math.hypot(dx, dy) / (orad * ripple);
          if (u < minU) minU = u;
        }
        if (minU > 1) continue;
        mask[row + x] = 1;
        uField[row + x] = minU;
      }
    }
  } else {
    // Tier 3 (`56×36`): Blazing central twin-furnace plume + ICONIC twin glowing wing-root fireball ignition bulbs!
    const orbs: readonly (readonly [number, number, number])[] = [
      // Central blazing furnace crown
      [cx, h * 0.36, 13.5],
      [cx - 6.5, h * 0.64, 10.5],
      [cx + 6.5, h * 0.64, 10.5],
      // Iconic Left & Right wing-root fireball ignition bulbs!
      [9.5, h * 0.64, 8.8],
      [w - 9.5, h * 0.64, 8.8],
    ];
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let minU = 99;
        for (let k = 0; k < orbs.length; k++) {
          const [ox, oy, orad] = orbs[k]!;
          const dx = x + 0.5 - ox;
          const dy = y + 0.5 - oy;
          const ang = Math.atan2(dy, dx);
          const ripple = 1 + 0.1 * Math.sin(ang * 5 + k * 1.9);
          const u = Math.hypot(dx, dy) / (orad * ripple);
          if (u < minU) minU = u;
        }
        if (minU > 1) continue;
        mask[row + x] = 1;
        uField[row + x] = minU;
      }
    }
  }

  const depth = computeEdgeDepth(mask, w, h);
  const ramp: MaterialRamp =
    tier === 3
      ? [FM.deep, FM.outer, FM.mid, FM.core, FM.hot, FM.white, FX.flashWhite]
      : [FM.deep, FM.outer, FM.mid, FM.core, FM.hot, FM.white];

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (mask[i] === 0) continue;
      if (depth[i] === 1) {
        px.set(x, y, FM.crust, 255);
        continue;
      }
      const u = uField[i]!;
      const heat = Math.pow(Math.max(0, 1 - u * 0.85), 1.0) * (1.06 + tier * 0.06) +
        (hash2d(x, y, 91 + tier * 13) - 0.5) * 0.1;
      const c = pickDither(ramp, heat - 0.04, x, y, 0.2);
      px.set(x, y, c, 255);
      if (heat > 0.52) px.setEmissive(x, y, c, 240);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 8. 11 L5 Weapon Target-Burn / Impact Coronas (`0` L4 coverage cost!) + Beam Splash
// ─────────────────────────────────────────────────────────────────────────────

/**
 * `fx_flamer_burn_0..2` (`42×42`, `L5_ExplosionsPickups`):
 * Iconic boiling crimson-orange-white boss-hull fireball cap (3 animated turbulent frames).
 */
function paintFlamerBurnCap2x(px: Px2x, frame: 0 | 1 | 2): void {
  const w = px.w;
  const h = px.h;
  const total = w * h;
  ensureFlameScratch(total);
  const mask = scratchMask;
  const uField = scratchUField;
  mask.fill(0, 0, total);

  const cx = w * 0.5;
  const cy = h * 0.5;
  const phase = frame * ((Math.PI * 2) / 3);
  const orbs: readonly (readonly [number, number, number])[] = [
    [cx + Math.cos(phase) * 2.2, cy - 5.5 + Math.sin(phase) * 1.6, 11.2],
    [cx - 8.2 + Math.cos(phase + 2.1) * 1.8, cy + 4.5 + Math.sin(phase + 2.1) * 1.5, 10.6],
    [cx + 8.2 + Math.cos(phase + 4.2) * 1.8, cy + 4.5 + Math.sin(phase + 4.2) * 1.5, 10.6],
    [cx, cy + 1.0, 9.5],
  ];

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let minU = 99;
      for (let k = 0; k < orbs.length; k++) {
        const [ox, oy, orad] = orbs[k]!;
        const dx = x + 0.5 - ox;
        const dy = y + 0.5 - oy;
        const ang = Math.atan2(dy, dx);
        const ripple = 1 + 0.11 * Math.sin(ang * 6 + phase + k * 1.7);
        const u = Math.hypot(dx, dy) / (orad * ripple);
        if (u < minU) minU = u;
      }
      if (minU > 1) continue;
      mask[row + x] = 1;
      uField[row + x] = minU;
    }
  }

  const depth = computeEdgeDepth(mask, w, h);
  const ramp: MaterialRamp = [FM.deep, FM.outer, FM.mid, FM.core, FM.hot, FM.white, FX.flashWhite];
  const seed = 163 + frame * 23;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (mask[i] === 0) continue;
      if (depth[i] === 1) {
        px.set(x, y, FM.crust, 255);
        continue;
      }
      const u = uField[i]!;
      const heat = Math.pow(Math.max(0, 1 - u * 0.82), 1.0) * 1.18 + (hash2d(x, y, seed) - 0.5) * 0.14;
      const c = pickDither(ramp, heat - 0.04, x, y, 0.22);
      px.set(x, y, c, 255);
      if (heat > 0.54) px.setEmissive(x, y, c, 240);
    }
  }

  // Orbiting hot ember sparks around the boiling boss-hull burn cap
  for (let s = 0; s < 6; s++) {
    const a = phase + s * (Math.PI / 3);
    const sx = Math.round(cx + Math.cos(a) * 17.5);
    const sy = Math.round(cy + Math.sin(a) * 17.5);
    if (sx >= 1 && sx < w - 2 && sy >= 1 && sy < h - 2) {
      px.rect(sx, sy, 2, 2, (s & 1) === 0 ? FM.hot : FM.core, 255);
      px.setEmissive(sx, sy, FM.hot, 220);
    }
  }
}

/** `fx_beam_corona_0..1` (`36×36`, `L5_ExplosionsPickups`): Emerald plasma cut-corona. */
function paintBeamCorona2x(px: Px2x, frame: 0 | 1): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const rot = frame === 0 ? 0 : Math.PI / 8;

  // Radiating 8-ray emerald plasma weld flare
  for (let k = 0; k < 8; k++) {
    const a = rot + k * (Math.PI / 4);
    const len = (k & 1) === 0 ? 15.5 : 11.0;
    const x1 = cx + Math.cos(a) * len;
    const y1 = cy + Math.sin(a) * len;
    px.line(cx, cy, x1, y1, BM.dark, 255, (k & 1) === 0 ? 4 : 3);
  }
  px.outline(BM.edge, 1, false);
  for (let k = 0; k < 8; k++) {
    const a = rot + k * (Math.PI / 4);
    const len = (k & 1) === 0 ? 14.5 : 9.8;
    px.line(cx, cy, cx + Math.cos(a) * len, cy + Math.sin(a) * len, BM.mid, 255, 2);
  }
  // Horizontal molten cut-seam bar across impact point
  const barW = frame === 0 ? 24 : 28;
  px.rect(Math.round(cx - barW * 0.5), Math.round(cy - 2), barW, 4, BM.core);
  px.rect(Math.round(cx - barW * 0.35), Math.round(cy - 1), Math.round(barW * 0.7), 2, BM.hot);
  // Incandescent center diamond
  px.fillPoly(
    [
      [cx, cy - 6.5],
      [cx + 6.5, cy],
      [cx, cy + 6.5],
      [cx - 6.5, cy],
    ],
    BM.hot,
  );
  px.rect(Math.round(cx - 2), Math.round(cy - 2), 4, 4, FX.flashWhite);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if ((px.rgba[o + 3] ?? 0) === 0) continue;
      const hex = (px.rgba[o]! << 16) | (px.rgba[o + 1]! << 8) | px.rgba[o + 2]!;
      if (hex === FX.flashWhite || hex === BM.hot) px.setEmissive(x, y, hex, 255);
      else if (hex === BM.core) px.setEmissive(x, y, BM.core, 200);
    }
  }
}

/** `fx_flame_sear_0..1` (`36×36`, `L5_ExplosionsPickups`): Cobalt-white thermal ring + gold sear sparks. */
function paintFlameSear2x(px: Px2x, frame: 0 | 1): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const rInner = frame === 0 ? 6.5 : 9.2;
  const rOuter = frame === 0 ? 14.5 : 16.4;

  // Cobalt-white thermal shock ring
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const ripple = Math.sin(ang * 6 + frame * 2.0) * 1.1;
      const dr = d + ripple;
      if (dr < rInner || dr > rOuter) continue;
      const u = (dr - rInner) / Math.max(1, rOuter - rInner);
      let c: number;
      if (u > 0.84) c = FL.deep;
      else if (u > 0.62) c = FL.outer;
      else if (u > 0.36) c = FL.bright;
      else if (u > 0.16) c = FL.core;
      else c = FL.hot;
      px.set(x, y, c, 255);
      if (c === FL.hot || c === FL.core) px.setEmissive(x, y, c, 235);
    }
  }
  // Frame 0 incandescent cobalt core flash
  if (frame === 0) {
    px.fillPoly(
      [
        [cx, cy - 5.5],
        [cx + 5.5, cy],
        [cx, cy + 5.5],
        [cx - 5.5, cy],
      ],
      FL.hot,
    );
  }
  // Crackling solar-gold sear sparks (`FL.crest` / `BD.core`)
  for (let k = 0; k < 8; k++) {
    const a = frame * 0.39 + k * (Math.PI / 4);
    const r0 = frame === 0 ? 10.5 : 12.2;
    const r1 = frame === 0 ? 15.8 : 17.2;
    px.line(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, FL.crest, 255, 2);
    const tx = Math.round(cx + Math.cos(a) * r1);
    const ty = Math.round(cy + Math.sin(a) * r1);
    if (tx >= 0 && tx < w && ty >= 0 && ty < h) {
      px.set(tx, ty, BD.core, 255);
      px.setEmissive(tx, ty, BD.core, 240);
    }
  }
}

/** `fx_spread_hit_0..1` (`26×26`, `L5_ExplosionsPickups`): Cyan kinetic cross-burst. */
function paintSpreadHit2x(px: Px2x, frame: 0 | 1): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const len = frame === 0 ? 10.5 : 11.8;
  const diag = frame === 0 ? 7.0 : 9.4;

  // Cardinal + diagonal kinetic blades
  px.line(cx - len, cy, cx + len, cy, SP.dark, 255, 4);
  px.line(cx, cy - len, cx, cy + len, SP.dark, 255, 4);
  px.line(cx - diag, cy - diag, cx + diag, cy + diag, SP.dark, 255, 3);
  px.line(cx + diag, cy - diag, cx - diag, cy + diag, SP.dark, 255, 3);
  px.outline(SP.deep, 1, false);

  px.line(cx - len + 1, cy, cx + len - 1, cy, SP.bright, 255, 2);
  px.line(cx, cy - len + 1, cx, cy + len - 1, SP.bright, 255, 2);
  px.line(cx - diag + 1, cy - diag + 1, cx + diag - 1, cy + diag - 1, SP.core, 255, 2);
  px.line(cx + diag - 1, cy - diag + 1, cx - diag + 1, cy + diag - 1, SP.core, 255, 2);

  if (frame === 0) {
    px.fillPoly(
      [
        [cx, cy - 4.5],
        [cx + 4.5, cy],
        [cx, cy + 4.5],
        [cx - 4.5, cy],
      ],
      FX.flashWhite,
    );
  } else {
    px.rect(Math.round(cx - 2), Math.round(cy - 2), 4, 4, SP.core);
  }
  applySpreadEmissive(px);
}

/** `fx_seeker_pop_0..1` (`28×28`, `L5_ExplosionsPickups`): Volt-lime starburst pop. */
function paintSeekerPop2x(px: Px2x, frame: 0 | 1): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const cy = h * 0.5;

  if (frame === 0) {
    // Tight punchy 6-point volt-lime detonation starburst
    for (let k = 0; k < 6; k++) {
      const a = k * (Math.PI / 3);
      px.line(cx, cy, cx + Math.cos(a) * 11.5, cy + Math.sin(a) * 11.5, SK.dark, 255, 4);
    }
    px.outline(SK.deep, 1, false);
    for (let k = 0; k < 6; k++) {
      const a = k * (Math.PI / 3);
      px.line(cx, cy, cx + Math.cos(a) * 10.5, cy + Math.sin(a) * 10.5, SK.bright, 255, 2);
    }
    px.fillPoly(
      [
        [cx, cy - 5.2],
        [cx + 5.2, cy],
        [cx, cy + 5.2],
        [cx - 5.2, cy],
      ],
      SK.core,
    );
    px.rect(Math.round(cx - 2), Math.round(cy - 2), 4, 4, SK.hot);
  } else {
    // Expanding ruptured volt-lime shock ring + scattered micro-sparks
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const d = Math.hypot(dx, dy);
        if (d < 7.2 || d > 12.2) continue;
        const ang = Math.atan2(dy, dx);
        if (Math.abs(Math.sin(ang * 3)) < 0.28) continue;
        const c = d > 11.0 ? SK.deep : d > 9.4 ? SK.bright : SK.core;
        px.set(x, y, c, 255);
      }
    }
    for (let k = 0; k < 6; k++) {
      const a = 0.5 + k * (Math.PI / 3);
      const sx = Math.round(cx + Math.cos(a) * 11.2);
      const sy = Math.round(cy + Math.sin(a) * 11.2);
      if (sx >= 1 && sx < w - 2 && sy >= 1 && sy < h - 2) {
        px.rect(sx, sy, 2, 2, SK.hot, 255);
      }
    }
  }
  applySeekerEmissive(px);
}

/** 14×14 molten emerald-white starburst where a beam lane burns a target (`L5`, 3 frames). */
function paintBeamSplash2x(px: Px2x, frame: 0 | 1 | 2): void {
  const cx = 7;
  const cy = 7;

  if (frame === 0) {
    px.fillPoly(
      [
        [cx, 0.8],
        [9.2, 4.8],
        [13.2, cy],
        [9.2, 9.2],
        [cx, 13.2],
        [4.8, 9.2],
        [0.8, cy],
        [4.8, 4.8],
      ],
      BM.mid,
    );
    px.outline(BM.edge, 1, false);
    px.fillPoly(
      [
        [cx, 2.2],
        [8.5, 5.5],
        [11.8, cy],
        [8.5, 8.5],
        [cx, 11.8],
        [5.5, 8.5],
        [2.2, cy],
        [5.5, 5.5],
      ],
      BM.core,
    );
    px.rect(5, 5, 4, 4, BM.hot);
    px.rect(6, 6, 2, 2, FX.flashWhite);
  } else if (frame === 1) {
    px.line(1, 1, 12, 12, BM.mid, 255, 2);
    px.line(12, 1, 1, 12, BM.mid, 255, 2);
    px.line(cx, 1, cx, 12, BM.core, 255, 2);
    px.line(1, cy, 12, cy, BM.core, 255, 2);
    px.outline(BM.edge, 1, false);
    px.fillPoly(
      [
        [cx, 3],
        [10.2, cy],
        [cx, 11],
        [3.8, cy],
      ],
      BM.hot,
    );
    px.rect(6, 6, 2, 2, FX.flashWhite);
  } else {
    for (let y = 0; y < 14; y++) {
      for (let x = 0; x < 14; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const d = Math.hypot(dx, dy);
        if (d < 3.4 || d > 6.4) continue;
        const ang = Math.atan2(dy, dx);
        if (Math.abs(Math.sin(ang * 2)) < 0.22) continue;
        const c = d > 5.4 ? BM.edge : d > 4.4 ? BM.mid : BM.core;
        px.set(x, y, c, 255);
      }
    }
    for (const [sx, sy] of [
      [2, 2],
      [11, 2],
      [2, 11],
      [11, 11],
      [6, 3],
      [7, 10],
    ] as const) {
      px.set(sx, sy, BM.hot, 255);
    }
  }

  for (let y = 0; y < 14; y++) {
    for (let x = 0; x < 14; x++) {
      const o = (y * 14 + x) * 4;
      if ((px.rgba[o + 3] ?? 0) === 0) continue;
      const hex = (px.rgba[o]! << 16) | (px.rgba[o + 1]! << 8) | px.rgba[o + 2]!;
      if (hex === FX.flashWhite || hex === BM.hot) px.setEmissive(x, y, hex, 255);
      else if (hex === BM.core) px.setEmissive(x, y, BM.core, 190);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 9. Compact L2c Biome Ambient Particles (Core Albedo, 0 B extra VRAM, 0 silhouettes)
// ─────────────────────────────────────────────────────────────────────────────

function paintL2cSeaSpray2x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cy = h * 0.5;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w * 0.5) / (w * 0.48);
      const dy = (y + 0.5 - cy) / (h * 0.42);
      const d = dx * dx + dy * dy;
      if (d > 1) continue;
      const n = hash2d(x >> 1, y >> 1, 19);
      const a = Math.round((1 - d) * (130 + n * 75));
      if (a < 28) continue;
      const hex = d < 0.35 ? V03_LIVING.geyserFoam : V03_LIVING.geyserMid;
      px.set(x, y, hex, a);
    }
  }
}

function paintL2cEmber2x(px: Px2x): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d > 5.2) continue;
      // Warm orange-gold foundry ember (using Flamer palette so S3 foundry embers stay warm)
      if (d < 1.8) px.set(x, y, FM.hot, 240);
      else if (d < 3.4) px.set(x, y, FM.core, 190);
      else px.set(x, y, FM.mid, 110);
    }
  }
}

function paintL2cDustStreak2x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cy = h * 0.5;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w * 0.5) / (w * 0.49);
      const dy = (y + 0.5 - cy + Math.sin(x * 0.14) * 1.4) / (h * 0.34);
      const d = dx * dx + dy * dy;
      if (d > 1) continue;
      const a = Math.round((1 - d) * 155);
      if (a < 24) continue;
      px.set(x, y, d < 0.4 ? ENEMY.tanLight : ENEMY.tan, a);
    }
  }
}

function paintL2cSnowMote2x(px: Px2x): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;
  px.line(2, 2, 13, 13, TERRAIN_S1.cloudWispShade, 165, 2);
  px.line(13, 2, 2, 13, TERRAIN_S1.cloudWispShade, 165, 2);
  px.line(cx, 1, cx, 14, TERRAIN_S1.cloudWisp, 210, 2);
  px.line(1, cy, 14, cy, TERRAIN_S1.cloudWisp, 210, 2);
  px.rect(6, 6, 4, 4, TERRAIN_S1.cloudWisp, 235);
}

function paintL2cMachCirrus2x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cy = h * 0.5;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w * 0.5) / (w * 0.49);
      const dy = (y + 0.5 - cy + Math.sin(x * 0.09) * 1.8) / (h * 0.36);
      const d = dx * dx + dy * dy;
      if (d > 1) continue;
      const a = Math.round((1 - d) * 165);
      if (a < 22) continue;
      px.set(x, y, d < 0.35 ? TERRAIN_S1.cloudWisp : TERRAIN_S1.cloudWispShade, a);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Public 2× Weapon & L2c Ambient Bakery Entrypoint
// ─────────────────────────────────────────────────────────────────────────────

function bake(
  out: Map<string, BakedSprite2x>,
  id: string,
  w: number,
  h: number,
  layer: BakedSprite2x['layer'],
  paint: (px: Px2x) => void,
  anchorX = 0.5,
  anchorY = 0.5,
): void {
  const px = new Px2x(w, h, false);
  paint(px);
  out.set(id, px.finalize(id, layer, anchorX, anchorY, 2, false));
}

export function bakeWeaponSprites2x(): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();

  // 1. Shark Plasma Torch (Oxy-Cobalt Lv 1..6 + alt flicker Lv 3..6 + Backdraft + Apex Crowns + Supersonic Lance)
  bake(out, 'shot_flame_lv1', 20, 26, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 1, 0, false));
  bake(out, 'shot_flame_lv2', 24, 30, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 2, 1, false));
  bake(out, 'shot_flame_lv3', 28, 34, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 3, 2, false));
  bake(out, 'shot_flame_lv3_alt', 28, 34, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 3, 6, false));
  bake(out, 'shot_flame_lv4', 32, 38, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 4, 3, false));
  bake(out, 'shot_flame_lv4_alt', 32, 38, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 4, 9, false));
  bake(out, 'shot_flame_lv5', 36, 44, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 5, 4, false));
  bake(out, 'shot_flame_lv5_alt', 36, 44, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 5, 11, false));
  bake(out, 'shot_flame_lv6', 38, 48, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 6, 7, false));
  bake(out, 'shot_flame_lv6_alt', 38, 48, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 6, 13, false));

  bake(out, 'shot_flame_backdraft_lv1', 20, 26, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 1, 5, true));
  bake(out, 'shot_flame_backdraft_lv2', 24, 30, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 2, 5, true));
  bake(out, 'shot_flame_backdraft_lv3', 28, 34, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 3, 5, true));
  bake(out, 'shot_flame_backdraft_lv4', 32, 38, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 4, 5, true));
  bake(out, 'shot_flame_backdraft_lv5', 36, 44, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 5, 5, true));
  bake(out, 'shot_flame_backdraft_lv6', 38, 48, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 6, 5, true));

  bake(out, 'shot_flame_tip_0', 36, 36, 'L4_PlayerFire', (px) => paintFlameTip2x(px, 0, false));
  bake(out, 'shot_flame_tip_1', 36, 36, 'L4_PlayerFire', (px) => paintFlameTip2x(px, 1, false));
  bake(out, 'shot_flame_tip_hi_0', 40, 40, 'L4_PlayerFire', (px) => paintFlameTip2x(px, 0, true));
  bake(out, 'shot_flame_tip_hi_1', 40, 40, 'L4_PlayerFire', (px) => paintFlameTip2x(px, 1, true));
  bake(out, 'shot_flame_lance', 18, 52, 'L4_PlayerFire', paintFlameLance2x);

  // 2. Emerald Prism Beam (Hollow-Rail Super-Cannon Lv 1..6 + lv6_alt + overpierce + wing + wing_hi + rail + arc)
  // 100 native px (50 px logical) guarantees seamless vertical overlap both stationary (42 px pitch)
  // and flying straight down at full speed (16.5 px/t × 3t = 49.5 px pitch).
  // Lv 6 logical bounding width: 20 + 2×5 (wing_hi) + 2×4 (wing) = 38 px <= 38 px.
  bake(out, 'shot_beam_lv1', 12, 100, 'L4_PlayerFire', (px) => paintSolidBeam2x(px, BEAM_SOLID_PROFILES[1], false));
  bake(out, 'shot_beam_lv2', 14, 100, 'L4_PlayerFire', (px) => paintSolidBeam2x(px, BEAM_SOLID_PROFILES[2], false));
  bake(out, 'shot_beam_lv3', 24, 100, 'L4_PlayerFire', (px) =>
    paintHollowRailBeam2x(px, { railW: 4, gapW: 2, phaseY: 0, overpierce: false }),
  );
  bake(out, 'shot_beam_lv4', 28, 100, 'L4_PlayerFire', (px) =>
    paintHollowRailBeam2x(px, { railW: 4, gapW: 3, phaseY: 0, overpierce: false }),
  );
  bake(out, 'shot_beam_lv5', 34, 100, 'L4_PlayerFire', (px) =>
    paintHollowRailBeam2x(px, { railW: 5, gapW: 3, phaseY: 0, overpierce: false }),
  );
  bake(out, 'shot_beam_lv6', 40, 100, 'L4_PlayerFire', (px) =>
    paintHollowRailBeam2x(px, { railW: 5, gapW: 4, phaseY: 0, overpierce: false }),
  );
  bake(out, 'shot_beam_lv6_alt', 40, 100, 'L4_PlayerFire', (px) =>
    paintHollowRailBeam2x(px, { railW: 5, gapW: 4, phaseY: 9, overpierce: false }),
  );
  bake(out, 'shot_beam_overpierce', 42, 100, 'L4_PlayerFire', (px) =>
    paintHollowRailBeam2x(px, { railW: 5, gapW: 4, phaseY: 0, overpierce: true }),
  );
  bake(out, 'shot_beam_wing', 8, 100, 'L4_PlayerFire', (px) => paintSolidBeam2x(px, BEAM_SOLID_PROFILES.wing, true));
  bake(out, 'shot_beam_wing_hi', 10, 100, 'L4_PlayerFire', (px) =>
    paintSolidBeam2x(px, BEAM_SOLID_PROFILES.wing_hi, false),
  );
  bake(out, 'shot_beam_rail', 18, 92, 'L4_PlayerFire', paintBeamRail2x);
  bake(out, 'shot_beam_arc', 12, 32, 'L4_PlayerFire', paintBeamArc2x);

  // 3. Cyan Storm Fan Spread (Upscaled Spears Lv 1..6, Swept Side Chevrons Lv 1..6, Crescents, Overpressure, Flak)
  bake(out, 'shot_spread_lv1', 16, 20, 'L4_PlayerFire', (px) => paintSpreadSpear2x(px, 1));
  bake(out, 'shot_spread_lv2', 20, 24, 'L4_PlayerFire', (px) => paintSpreadSpear2x(px, 2));
  bake(out, 'shot_spread_lv3', 24, 28, 'L4_PlayerFire', (px) => paintSpreadSpear2x(px, 3));
  bake(out, 'shot_spread_lv4', 28, 32, 'L4_PlayerFire', (px) => paintSpreadSpear2x(px, 4));
  bake(out, 'shot_spread_lv5', 32, 36, 'L4_PlayerFire', (px) => paintSpreadSpear2x(px, 5));
  bake(out, 'shot_spread_lv6', 36, 42, 'L4_PlayerFire', (px) => paintSpreadSpear2x(px, 6));
  bake(out, 'shot_spread_lv1_side', 10, 14, 'L4_PlayerFire', (px) => paintSpreadSide2x(px, 1));
  bake(out, 'shot_spread_lv2_side', 12, 18, 'L4_PlayerFire', (px) => paintSpreadSide2x(px, 2));
  bake(out, 'shot_spread_lv3_side', 14, 20, 'L4_PlayerFire', (px) => paintSpreadSide2x(px, 3));
  bake(out, 'shot_spread_lv4_side', 16, 24, 'L4_PlayerFire', (px) => paintSpreadSide2x(px, 4));
  bake(out, 'shot_spread_lv5_side', 20, 26, 'L4_PlayerFire', (px) => paintSpreadSide2x(px, 5));
  bake(out, 'shot_spread_lv6_side', 22, 30, 'L4_PlayerFire', (px) => paintSpreadSide2x(px, 6));
  bake(out, 'shot_spread_crescent_lo', 18, 14, 'L4_PlayerFire', (px) => paintSpreadCrescent2x(px, false));
  bake(out, 'shot_spread_crescent_hi', 24, 18, 'L4_PlayerFire', (px) => paintSpreadCrescent2x(px, true));
  bake(out, 'shot_spread_hot', 28, 34, 'L4_PlayerFire', (px) => paintSpreadSpear2x(px, 5, true));
  bake(out, 'shot_spread_flak', 10, 10, 'L4_PlayerFire', paintSpreadFlak2x);

  // 4. Volt-Seeker Swarm (100% Homing Delta-Wing Missiles Lv 1..6, Heavy Cruise Seekers, Armor-Breach Warhead)
  bake(out, 'shot_seeker_lv1', 12, 18, 'L4_PlayerFire', (px) => paintSeekerMissile2x(px, 1));
  bake(out, 'shot_seeker_lv2', 14, 20, 'L4_PlayerFire', (px) => paintSeekerMissile2x(px, 2));
  bake(out, 'shot_seeker_lv3', 16, 22, 'L4_PlayerFire', (px) => paintSeekerMissile2x(px, 3));
  bake(out, 'shot_seeker_lv4', 18, 24, 'L4_PlayerFire', (px) => paintSeekerMissile2x(px, 4));
  bake(out, 'shot_seeker_lv5', 20, 26, 'L4_PlayerFire', (px) => paintSeekerMissile2x(px, 5));
  bake(out, 'shot_seeker_lv6', 22, 30, 'L4_PlayerFire', (px) => paintSeekerMissile2x(px, 6));
  bake(out, 'shot_seeker_cruise_lo', 18, 28, 'L4_PlayerFire', (px) => paintSeekerCruise2x(px, false));
  bake(out, 'shot_seeker_cruise_hi', 24, 36, 'L4_PlayerFire', (px) => paintSeekerCruise2x(px, true));
  bake(out, 'shot_seeker_breach', 20, 30, 'L4_PlayerFire', paintSeekerBreach2x);

  // 5. 1989 Fire Shark Flamer (4 width classes × 4 frames + 3-orb crowns + wingtip ignition bulbs + trailing ember spark)
  for (const frame of [0, 1, 2, 3] as const) {
    bake(out, `shot_flamer_thin_${frame}`, 16, 72, 'L4_PlayerFire', (px) => paintFlamerRibbon2x(px, frame, 0));
    bake(out, `shot_flamer_med_${frame}`, 18, 74, 'L4_PlayerFire', (px) => paintFlamerRibbon2x(px, frame, 1));
    bake(out, `shot_flamer_wide_${frame}`, 20, 72, 'L4_PlayerFire', (px) => paintFlamerRibbon2x(px, frame, 2));
    bake(out, `shot_flamer_max_${frame}`, 22, 74, 'L4_PlayerFire', (px) => paintFlamerRibbon2x(px, frame, 3));
  }
  bake(out, 'shot_flamer_crown_lo_0', 30, 30, 'L4_PlayerFire', (px) => paintFlamerCrown2x(px, 0, 'lo'));
  bake(out, 'shot_flamer_crown_lo_1', 30, 30, 'L4_PlayerFire', (px) => paintFlamerCrown2x(px, 1, 'lo'));
  bake(out, 'shot_flamer_crown_hi_0', 40, 40, 'L4_PlayerFire', (px) => paintFlamerCrown2x(px, 0, 'hi'));
  bake(out, 'shot_flamer_crown_hi_1', 40, 40, 'L4_PlayerFire', (px) => paintFlamerCrown2x(px, 1, 'hi'));
  bake(out, 'shot_flamer_crown_super', 46, 46, 'L4_PlayerFire', (px) => paintFlamerCrown2x(px, 0, 'super'));
  bake(out, 'fx_flamer_bulb_0', 24, 24, 'L4_PlayerFire', (px) => paintFlamerBulb2x(px, 0));
  bake(out, 'fx_flamer_bulb_1', 24, 24, 'L4_PlayerFire', (px) => paintFlamerBulb2x(px, 1));
  bake(out, 'shot_flamer_spark', 10, 12, 'L4_PlayerFire', paintFlamerSpark2x);

  // 6. Wingman compact shots & L4 Arc-Chain bolt
  bake(out, 'shot_wingman_dart', 8, 12, 'L4_PlayerFire', paintWingmanDart2x);
  bake(out, 'shot_wingman_missile', 10, 12, 'L4_PlayerFire', paintWingmanMissile2x);
  bake(out, 'fx_arc_bolt', 10, 32, 'L4_PlayerFire', paintArcBolt2x);

  // 7. 15 Tiered Muzzles (L4_PlayerFire, anchor [0.5, 1])
  bake(out, 'fx_muzzle_spread_t1', 20, 14, 'L4_PlayerFire', (px) => paintMuzzleSpreadTier2x(px, 1), 0.5, 1);
  bake(out, 'fx_muzzle_spread_t2', 32, 22, 'L4_PlayerFire', (px) => paintMuzzleSpreadTier2x(px, 2), 0.5, 1);
  bake(out, 'fx_muzzle_spread_t3', 46, 30, 'L4_PlayerFire', (px) => paintMuzzleSpreadTier2x(px, 3), 0.5, 1);

  bake(out, 'fx_muzzle_flame_t1', 22, 16, 'L4_PlayerFire', (px) => paintMuzzleFlameTier2x(px, 1), 0.5, 1);
  bake(out, 'fx_muzzle_flame_t2', 36, 24, 'L4_PlayerFire', (px) => paintMuzzleFlameTier2x(px, 2), 0.5, 1);
  bake(out, 'fx_muzzle_flame_t3', 50, 34, 'L4_PlayerFire', (px) => paintMuzzleFlameTier2x(px, 3), 0.5, 1);

  bake(out, 'fx_muzzle_beam_t1', 20, 18, 'L4_PlayerFire', (px) => paintMuzzleBeamTier2x(px, 1), 0.5, 1);
  bake(out, 'fx_muzzle_beam_t2', 34, 26, 'L4_PlayerFire', (px) => paintMuzzleBeamTier2x(px, 2), 0.5, 1);
  bake(out, 'fx_muzzle_beam_t3', 48, 34, 'L4_PlayerFire', (px) => paintMuzzleBeamTier2x(px, 3), 0.5, 1);

  bake(out, 'fx_muzzle_seeker_t1', 20, 14, 'L4_PlayerFire', (px) => paintMuzzleSeekerTier2x(px, 1), 0.5, 1);
  bake(out, 'fx_muzzle_seeker_t2', 34, 22, 'L4_PlayerFire', (px) => paintMuzzleSeekerTier2x(px, 2), 0.5, 1);
  bake(out, 'fx_muzzle_seeker_t3', 48, 28, 'L4_PlayerFire', (px) => paintMuzzleSeekerTier2x(px, 3), 0.5, 1);

  bake(out, 'fx_muzzle_flamer_t1', 24, 18, 'L4_PlayerFire', (px) => paintMuzzleFlamerTier2x(px, 1), 0.5, 1);
  bake(out, 'fx_muzzle_flamer_t2', 40, 28, 'L4_PlayerFire', (px) => paintMuzzleFlamerTier2x(px, 2), 0.5, 1);
  bake(out, 'fx_muzzle_flamer_t3', 56, 36, 'L4_PlayerFire', (px) => paintMuzzleFlamerTier2x(px, 3), 0.5, 1);

  // 8. 11 L5 Weapon Target-Burn / Impact Coronas (`0` L4 coverage cost!) + Legacy Beam Splash
  bake(out, 'fx_flamer_burn_0', 42, 42, 'L5_ExplosionsPickups', (px) => paintFlamerBurnCap2x(px, 0));
  bake(out, 'fx_flamer_burn_1', 42, 42, 'L5_ExplosionsPickups', (px) => paintFlamerBurnCap2x(px, 1));
  bake(out, 'fx_flamer_burn_2', 42, 42, 'L5_ExplosionsPickups', (px) => paintFlamerBurnCap2x(px, 2));

  bake(out, 'fx_beam_corona_0', 36, 36, 'L5_ExplosionsPickups', (px) => paintBeamCorona2x(px, 0));
  bake(out, 'fx_beam_corona_1', 36, 36, 'L5_ExplosionsPickups', (px) => paintBeamCorona2x(px, 1));

  bake(out, 'fx_flame_sear_0', 36, 36, 'L5_ExplosionsPickups', (px) => paintFlameSear2x(px, 0));
  bake(out, 'fx_flame_sear_1', 36, 36, 'L5_ExplosionsPickups', (px) => paintFlameSear2x(px, 1));

  bake(out, 'fx_spread_hit_0', 26, 26, 'L5_ExplosionsPickups', (px) => paintSpreadHit2x(px, 0));
  bake(out, 'fx_spread_hit_1', 26, 26, 'L5_ExplosionsPickups', (px) => paintSpreadHit2x(px, 1));

  bake(out, 'fx_seeker_pop_0', 28, 28, 'L5_ExplosionsPickups', (px) => paintSeekerPop2x(px, 0));
  bake(out, 'fx_seeker_pop_1', 28, 28, 'L5_ExplosionsPickups', (px) => paintSeekerPop2x(px, 1));

  bake(out, 'fx_beam_splash_0', 14, 14, 'L5_ExplosionsPickups', (px) => paintBeamSplash2x(px, 0));
  bake(out, 'fx_beam_splash_1', 14, 14, 'L5_ExplosionsPickups', (px) => paintBeamSplash2x(px, 1));
  bake(out, 'fx_beam_splash_2', 14, 14, 'L5_ExplosionsPickups', (px) => paintBeamSplash2x(px, 2));

  // 9. Compact L2c Biome Ambient Particles (Core Albedo, layer L0_Terrain => 0 silhouette VRAM)
  bake(out, 'fx_l2c_sea_spray', 32, 16, 'L0_Terrain', paintL2cSeaSpray2x);
  bake(out, 'fx_l2c_ember', 12, 12, 'L0_Terrain', paintL2cEmber2x);
  bake(out, 'fx_l2c_dust_streak', 48, 12, 'L0_Terrain', paintL2cDustStreak2x);
  bake(out, 'fx_l2c_snow_mote', 16, 16, 'L0_Terrain', paintL2cSnowMote2x);
  bake(out, 'fx_l2c_mach_cirrus', 64, 20, 'L0_Terrain', paintL2cMachCirrus2x);

  return out;
}
