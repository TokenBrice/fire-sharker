/**
 * Fire Sharker v0.3 — Native 2× Hi-Bit Weapon Trinity Sprite Bakery (`L4_PlayerFire` + `L5` beam splash).
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` typed-array bakery safe for headless Vitest.
 *
 * Palette Law & Readability Contract:
 *  - Exclusively samples audited constants from `src/render/palette.ts` (`WEAPON`, `FX`).
 *  - Zero forbidden-band (`H 275°–345°, S > 0.25, V > 0.30`) pixels raw AND across all 4 CVD/HC matrices.
 *  - Shark Fire plumes maintain crisp 1–2 px dark-seared `WEAPON.flame.deep` outer contours,
 *    incandescent interiors readable at 0.40 2P group alpha, lacy negative-space flame curls
 *    keeping fill ratio strictly within `[0.50, 0.62]`, and strictly monotonic Lv 1 → 4 growth.
 *  - Emerald Prism Beam segments tile seamlessly across the 72 px (36 logical px) shot pitch
 *    using period-24 px scrolling chevron energy bands and a razor-bright `#E8FFF0` plasma spine.
 *  - Spread chevrons carry 2 px dark teal contrast bevels (`WEAPON.spread.deep`) and pure-white
 *    leading arrowhead tips with strictly monotonic Lv 1 → 4 opaque pixel growth.
 */
import { ENEMY, FX, POWER, WEAPON } from '../../palette';
import { Px2x, bayer4, clamp, hash2d, type BakedSprite2x, type MaterialRamp } from './px2x';

type Tier = 1 | 2 | 3 | 4;

const FL = WEAPON.flame;
const BD = WEAPON.backdraft;
const BM = WEAPON.beam;
const SP = WEAPON.spread;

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
// Shark Fire (Native 2×: scalloped crest, 1–2 px dark-seared contour, lacy curls)
// ─────────────────────────────────────────────────────────────────────────────

const FLAME_RAMPS: Readonly<Record<Tier, MaterialRamp>> = {
  1: [FL.outer, FL.outer, FL.mid, FL.mid, FL.core, FL.hot],
  2: [FL.outer, FL.outer, FL.mid, FL.mid, FL.core, FL.hot],
  3: [FL.outer, FL.outer, FL.mid, FL.mid, FL.core, FL.hot, FL.white],
  4: [FL.outer, FL.outer, FL.mid, FL.mid, FL.core, FL.hot, FL.white],
};

const BACKDRAFT_RAMPS: Readonly<Record<Tier, MaterialRamp>> = {
  1: [FL.outer, BD.outer, FL.mid, BD.core, FL.hot],
  2: [BD.outer, BD.outer, FL.mid, BD.core, FL.hot],
  3: [BD.outer, BD.outer, FL.mid, FL.mid, BD.core, FL.hot, BD.white],
  4: [BD.outer, BD.outer, FL.mid, FL.mid, BD.core, FL.hot, BD.white],
};

const FLAME_HEAT_BOOST: Readonly<Record<Tier, number>> = {
  1: 1.0,
  2: 1.06,
  3: 1.12,
  4: 1.18,
};

/**
 * Evaluate a 2× Shark Fire plume silhouette with scalloped crest lobes and organic
 * internal lacy negative-space flame curls so fill ratio stays strictly in `[0.50, 0.62]`.
 *
 * Returns lateral distance `u ∈ [0, 1]` from the fiery spine, or `-1` if transparent.
 */
function evalFlameMask2x(
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
  lacyStrength: number,
): number {
  const t = (y + 0.5) / h; // 0 = leading crest (top), 1 = trailing tail (bottom)
  const head = (0.31 * (h - 8)) / h;

  let env: number;
  if (t < head) {
    const k = (head - t) / head;
    env = Math.sqrt(Math.max(0, 1 - k * k));
  } else {
    env = Math.pow(Math.max(0, (1 - t) / (1 - head)), 0.78);
  }

  // Scalloped flame crest ripples along the upper-to-mid flanks
  const scallop = 1 + 0.075 * Math.sin(t * 20 + seed * 1.9) * Math.sin(t * Math.PI);
  // Lively S-curve tongue sway toward the tail
  const sway = Math.sin(t * 9.5 + seed * 1.7) * 0.07 * t;
  const hw = (w * 0.5 - 0.35) * env * scallop;
  if (hw < 0.75) return -1;

  const dx = x + 0.5 - w * 0.5 - sway * w;
  const u = Math.abs(dx) / hw;
  if (u > 1) return -1;

  // Subtle lacy negative-space flame curls (organic rising eddy pockets in mid/lower flanks)
  if (lacyStrength > 0 && t > 0.36 && t < 0.88 && u > 0.34 && u < 0.82) {
    const side = dx >= 0 ? 1 : -1;
    const waveA = Math.sin(t * 22 + side * 1.35 + seed * 2.3);
    const waveB = Math.cos(u * 11.5 - t * 9.5 + seed * 0.9);
    const eddy = waveA * 0.55 + waveB * 0.45;
    if (eddy > 1 - lacyStrength) return -1;
  }

  // Forked flame wisp notch near the very bottom tail tip
  if (t > 0.82 && u < 0.22 * ((t - 0.82) / 0.18)) {
    const notchWave = Math.sin(seed * 3.1 + t * 14);
    if (notchWave > -0.15) return -1;
  }

  return u;
}

/**
 * Compute pixel distance from the EXTERIOR transparent background (flood-filled from the
 * canvas border) so dark-seared contours ONLY ring the outer silhouette and NEVER outline
 * internal lacy negative-space curl holes!
 *
 * Values: `0` = transparent, `1` = 4-connected exterior border, `2` = second-ring outer shell,
 * `3` = interior (including pixels adjacent to internal curl holes).
 */
function computeEdgeDepth(mask: Uint8Array, w: number, h: number): Uint8Array {
  const total = w * h;
  const exterior = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const enqueue = (idx: number): void => {
    if (mask[idx] === 0 && exterior[idx] === 0) {
      exterior[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    enqueue(x);
    enqueue((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y++) {
    enqueue(y * w);
    enqueue(y * w + (w - 1));
  }

  while (head < tail) {
    const cur = queue[head++]!;
    const cx = cur % w;
    const cy = (cur - cx) / w;
    if (cx > 0) enqueue(cur - 1);
    if (cx + 1 < w) enqueue(cur + 1);
    if (cy > 0) enqueue(cur - w);
    if (cy + 1 < h) enqueue(cur + w);
  }

  const depth = new Uint8Array(total);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (mask[i] === 0) continue;
      const border4 =
        x === 0 ||
        x === w - 1 ||
        y === 0 ||
        y === h - 1 ||
        exterior[i - 1] === 1 ||
        exterior[i + 1] === 1 ||
        exterior[i - w] === 1 ||
        exterior[i + w] === 1;
      depth[i] = border4 ? 1 : 3;
    }
  }
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (depth[i] !== 3) continue;
      if (depth[i - 1] === 1 || depth[i + 1] === 1 || depth[i - w] === 1 || depth[i + w] === 1) {
        depth[i] = 2;
      }
    }
  }
  return depth;
}

function paintFlamePlume2x(px: Px2x, level: Tier, seed: number, backdraft: boolean): void {
  const w = px.w;
  const h = px.h;
  const mask = new Uint8Array(w * h);
  const uField = new Float32Array(w * h);

  // Calibrated lacy curl strength per tier so every plume sits cleanly in [0.53, 0.59]
  const lacyStrength = level === 1 ? 0.14 : level === 2 ? 0.16 : level === 3 ? 0.17 : 0.16;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = evalFlameMask2x(x, y, w, h, seed, lacyStrength);
      if (u >= 0) {
        const i = y * w + x;
        mask[i] = 1;
        uField[i] = u;
      }
    }
  }

  const depth = computeEdgeDepth(mask, w, h);
  const ramp = backdraft ? BACKDRAFT_RAMPS[level] : FLAME_RAMPS[level];
  const boost = FLAME_HEAT_BOOST[level];

  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (mask[i] === 0) continue;
      const d = depth[i]!;
      const u = uField[i]!;

      if (backdraft) {
        // Backdraft: crisp 1 px dark-seared outer rim, then 2 px superheated golden halo,
        // then roaring incandescent core so it reads clearly from standard Shark Fire.
        if (d === 1) {
          const rimCol = t > (level >= 3 ? 0.68 : 0.58) ? FL.deep : BD.rimDark;
          px.set(x, y, rimCol, 255);
          continue;
        }
        if (d === 2 || u > 0.78) {
          const haloCol = t > 0.72 ? BD.rimDark : BD.rim;
          px.set(x, y, haloCol, 255);
          px.setEmissive(x, y, BD.rim, 160);
          continue;
        }
      } else {
        // Crisp 1–2 px dark-seared outer contour (`WEAPON.flame.deep`) for razor pop at 0.40 alpha
        if (d === 1) {
          px.set(x, y, FL.deep, 255);
          continue;
        }
        if (d === 2 && (t > 0.34 || u > 0.84)) {
          px.set(x, y, t > 0.62 ? FL.deep : FL.outer, 255);
          continue;
        }
      }

      // Incandescent flame interior with internal swirling heat ribs:
      // steep lateral falloff keeps FL.outer/FL.mid/BD.outer vivid orange-gold across ~55–65%
      // of the plume body while focusing FL.hot/FL.white into a crisp 15–20% inner plasma spine.
      const swirl = Math.sin(t * 15 - u * 5.5 + seed * 1.4) * 0.08;
      const noise = (hash2d(x, y, seed * 31 + level) - 0.5) * 0.12;
      const radial = Math.pow(Math.max(0, 1 - u * 0.88), 1.15);
      const heat = radial * (1.14 - t * 0.84) + swirl + noise;
      const scaledHeat = heat * boost - 0.05;
      const c = pickDither(ramp, scaledHeat, x, y, 0.24);
      px.set(x, y, c, 255);

      if (scaledHeat > 0.56) {
        px.setEmissive(x, y, c, Math.round(clamp((scaledHeat - 0.48) * 280, 70, 240)));
      }
    }
  }

  // Backdraft evolution signature 2 px cobalt plasma lick along the top leading crest
  // (strictly for Backdraft evolution; normal Shark Fire Lv 4 stays pure blazing orange-gold!)
  if (backdraft && level === 4) {
    const capY = Math.ceil(h * 0.22);
    for (let y = 0; y < capY; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (depth[i] === 1 && (y === 0 || mask[i - w] === 0)) {
          const hi = ((x + y) & 2) === 0;
          px.set(x, y, hi ? FL.cobaltHi : FL.cobalt, 255);
          px.setEmissive(x, y, FL.cobaltHi, 220);
        } else if (depth[i] === 2 && y > 1 && mask[i - w * 2] === 0 && x > 3 && x < w - 4) {
          px.set(x, y, FL.cobalt, 255);
          px.setEmissive(x, y, FL.cobalt, 180);
        }
      }
    }
  }
}

/**
 * 2× Range-cap burst-out (`32×32`): flared multi-tongue crown of incandescent fire with
 * dark-seared outer contour and internal lacy curls (`fill ∈ [0.50, 0.62]`).
 */
function paintFlameTip2x(px: Px2x, frame: 0 | 1): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const mask = new Uint8Array(w * h);
  const uField = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h; // 0 = crown top, 1 = tail base
    const halfW =
      t < 0.44
        ? (w * 0.5 - 0.4) * (0.56 + 0.44 * Math.sin((t / 0.44) * Math.PI * 0.5))
        : (w * 0.5 - 0.4) * Math.pow(Math.max(0, (1 - t) / 0.56), 0.85);
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) > halfW) continue;

      // Multi-tongue flame licks along the top crown
      if (t < 0.32) {
        const lobe = Math.abs(Math.sin((x + 0.5) * 0.62 + frame * 1.55));
        if (t < 0.31 * (1 - lobe * 0.96)) continue;
      }

      const u = Math.abs(dx) / Math.max(0.001, halfW);

      // Subtle lacy negative-space swirl pockets in lower flanks
      if (t > 0.42 && t < 0.82 && u > 0.38 && u < 0.84) {
        const eddy = Math.sin(t * 20 + (dx >= 0 ? 1.2 : -1.2) + frame * 2.1);
        if (eddy > 0.72) continue;
      }

      const i = y * w + x;
      mask[i] = 1;
      uField[i] = u;
    }
  }

  const depth = computeEdgeDepth(mask, w, h);
  const ramp: MaterialRamp = [FL.outer, FL.outer, FL.mid, FL.mid, FL.core, FL.hot, FL.white];

  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (mask[i] === 0) continue;
      const d = depth[i]!;
      const u = uField[i]!;

      if (d === 1) {
        px.set(x, y, FL.deep, 255);
        continue;
      }
      if (d === 2 && t > 0.45) {
        px.set(x, y, FL.outer, 255);
        continue;
      }

      const radial = Math.pow(Math.max(0, 1 - u * 0.88), 1.15);
      const heat = radial * (1.1 - Math.abs(t - 0.4) * 1.05) + (hash2d(x, y, 77 + frame) - 0.5) * 0.14;
      const c = pickDither(ramp, heat * 1.12 - 0.06, x, y, 0.24);
      px.set(x, y, c, 255);
      if (heat > 0.54) px.setEmissive(x, y, c, 220);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Emerald Prism Beam (Native 2×: 2 px dark sheath, period-24 chevrons, `#E8FFF0` spine)
// ─────────────────────────────────────────────────────────────────────────────

function liftBeamColor(c: number): number {
  if (c === BM.edge) return BM.dark;
  if (c === BM.dark) return BM.mid;
  if (c === BM.mid) return BM.core;
  if (c === BM.core) return BM.hot;
  return c;
}

const BEAM_PROFILES: Readonly<Record<Tier | 'wing', readonly number[]>> = {
  // 8 px wing rail: 2 px edge sheath + mid + 2 px hot filament
  wing: [BM.edge, BM.edge, BM.mid, BM.hot, BM.hot, BM.mid, BM.edge, BM.edge],
  // 12 px Lv 1: 2 px edge | dark | mid | core | 2 px hot | core | mid | dark | 2 px edge
  1: [BM.edge, BM.edge, BM.dark, BM.mid, BM.core, BM.hot, BM.hot, BM.core, BM.mid, BM.dark, BM.edge, BM.edge],
  // 14 px Lv 2
  2: [BM.edge, BM.edge, BM.dark, BM.mid, BM.mid, BM.core, BM.hot, BM.hot, BM.core, BM.mid, BM.mid, BM.dark, BM.edge, BM.edge],
  // 18 px Lv 3
  3: [
    BM.edge, BM.edge,
    BM.dark, BM.dark,
    BM.mid, BM.mid,
    BM.core, BM.core,
    BM.hot, BM.hot,
    BM.core, BM.core,
    BM.mid, BM.mid,
    BM.dark, BM.dark,
    BM.edge, BM.edge,
  ],
  // 22 px Lv 4: 2 px razor-bright `#E8FFF0` inner plasma spine flanked by punchy `BM.mid` (`0x24eb74`)
  4: [
    BM.edge, BM.edge,
    BM.dark, BM.dark,
    BM.mid, BM.mid, BM.mid, BM.mid,
    BM.core, BM.core,
    BM.hot, BM.hot,
    BM.core, BM.core,
    BM.mid, BM.mid, BM.mid, BM.mid,
    BM.dark, BM.dark,
    BM.edge, BM.edge,
  ],
};

/**
 * Seamless 2× Emerald Prism Beam column (`height = 92`, tiling cleanly across `72 px` pitch).
 * Scrolling chevron energy bands repeat with exact `period = 24 px` (`72 / 24 = 3`).
 */
function paintBeamSegment2x(px: Px2x, level: Tier | 'wing'): void {
  const w = px.w;
  const h = px.h;
  const profile = BEAM_PROFILES[level];
  const half = (w - 1) * 0.5;

  for (let y = 0; y < h; y++) {
    const subPulse = mod(y, 12);
    for (let x = 0; x < w; x++) {
      let c = profile[x] ?? BM.edge;
      const isOuterSheath = x < 2 || x >= w - 2;
      const dist = Math.abs(x - half);

      // Period-24 px upward-pointing scrolling chevron energy wavefront (`72 % 24 === 0`)
      const chevPhase = mod(y - Math.round(dist * 1.4), 24);
      const onChevronCrest = chevPhase === 0 || chevPhase === 1;
      const onChevronTrail = chevPhase === 2 || chevPhase === 3;

      if (!isOuterSheath) {
        if (onChevronCrest) {
          c = liftBeamColor(c);
        } else if (onChevronTrail && level !== 'wing') {
          c = liftBeamColor(c);
        } else if (level === 4 && subPulse >= 5 && subPulse <= 6 && dist <= 4.0) {
          // Secondary crystalline prism harmonic on Lv 4 overcharged beam
          c = liftBeamColor(c);
        } else if (level !== 'wing' && mod(y, 6) === 2 && (x === 2 || x === w - 3)) {
          // Flowing plasma edge shimmer
          c = liftBeamColor(c);
        }
      } else if ((x === 1 || x === w - 2) && onChevronCrest && level !== 'wing') {
        // Subtle bevel glint along the inner pixel of the 2 px dark emerald sheath
        c = BM.dark;
      }

      px.set(x, y, c, 255);
      if (c === BM.hot) {
        px.setEmissive(x, y, BM.hot, 255);
      } else if (c === BM.core) {
        px.setEmissive(x, y, BM.core, 170);
      }
    }
  }
}

/**
 * Pierce-evolution electromagnetic rail (`18×92`, tiling across `72 px` pitch with period-24 collars).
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
        // 2 px dark emerald outer rail sheath, briefly catching collar energy
        c = collarCore && d < cx - 1 ? BM.mid : BM.edge;
      } else if (d < 2) {
        // 4 px `#E8FFF0` plasma spine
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

  // Dark contrast outer halo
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

  // Mid emerald lightning body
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

  // Razor-bright `#E8FFF0` plasma filament spine
  for (let i = 0; i < spine.length - 1; i++) {
    const [x0, y0] = spine[i]!;
    const [x1, y1] = spine[i + 1]!;
    px.line(x0, y0, x1, y1, BM.hot, 255, 2);
  }

  // Emissive glow on bright pixels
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
// Spread (Native 2×: chamfered cyan chevrons, 2 px dark teal bevels, white tips)
// ─────────────────────────────────────────────────────────────────────────────

function paintSpreadChevron2x(px: Px2x, level: Tier, side: boolean): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;

  // Build silhouette polygons sized specifically for each tier so Lv 1 → 4 grows strictly monotonically
  const outlinePoly = (pts: readonly (readonly [number, number])[]): void => {
    px.fillPoly(pts, SP.deep, 255);
  };

  if (!side) {
    if (level === 1) {
      // 14×16 crisp single dart chevron
      outlinePoly([
        [cx, 0.5],
        [w - 0.6, 8.5],
        [w - 2.2, 13.8],
        [cx + 1.8, 11.2],
        [cx, 15.2],
        [cx - 1.8, 11.2],
        [2.2, 13.8],
        [0.6, 8.5],
      ]);
      px.fillPoly(
        [
          [cx, 2.4],
          [w - 2.4, 8.8],
          [w - 3.4, 11.6],
          [cx + 1.6, 9.4],
          [cx, 13.0],
          [cx - 1.6, 9.4],
          [3.4, 11.6],
          [2.4, 8.8],
        ],
        SP.dark,
      );
      px.fillPoly(
        [
          [cx, 3.2],
          [w - 3.6, 8.4],
          [cx + 1.4, 8.2],
          [cx, 11.2],
          [cx - 1.4, 8.2],
          [3.6, 8.4],
        ],
        SP.bright,
      );
      px.fillPoly(
        [
          [cx, 3.6],
          [cx + 2.2, 7.6],
          [cx, 9.2],
          [cx - 2.2, 7.6],
        ],
        SP.core,
      );
      px.rect(cx - 1, 2, 2, 3, FX.flashWhite);
    } else if (level === 2) {
      // 16×18 reinforced twin-tail chevron
      outlinePoly([
        [cx, 0.4],
        [w - 0.5, 9.2],
        [w - 2.2, 16.5],
        [cx + 2.5, 13.0],
        [cx, 17.2],
        [cx - 2.5, 13.0],
        [2.2, 16.5],
        [0.5, 9.2],
      ]);
      px.fillPoly(
        [
          [cx, 2.2],
          [w - 2.3, 9.5],
          [w - 3.4, 14.0],
          [cx + 2.2, 11.0],
          [cx, 14.8],
          [cx - 2.2, 11.0],
          [3.4, 14.0],
          [2.3, 9.5],
        ],
        SP.dark,
      );
      px.fillPoly(
        [
          [cx, 3.0],
          [w - 3.6, 9.2],
          [cx + 2.2, 9.8],
          [cx, 13.0],
          [cx - 2.2, 9.8],
          [3.6, 9.2],
        ],
        SP.bright,
      );
      px.fillPoly(
        [
          [cx, 3.5],
          [cx + 2.8, 8.2],
          [cx, 11.0],
          [cx - 2.8, 8.2],
        ],
        SP.core,
      );
      px.rect(cx - 1, 2, 2, 4, FX.flashWhite);
    } else if (level === 3) {
      // 20×20 sweeping winged twin-chevron lance
      outlinePoly([
        [cx, 0.4],
        [w - 0.4, 10.0],
        [w - 2.0, 17.6],
        [cx + 4.0, 14.6],
        [cx + 2.2, 19.2],
        [cx, 17.6],
        [cx - 2.2, 19.2],
        [cx - 4.0, 14.6],
        [2.0, 17.6],
        [0.4, 10.0],
      ]);
      px.fillPoly(
        [
          [cx, 2.2],
          [w - 2.4, 10.2],
          [w - 3.6, 15.2],
          [cx + 3.4, 12.6],
          [cx, 16.4],
          [cx - 3.4, 12.6],
          [3.6, 15.2],
          [2.4, 10.2],
        ],
        SP.dark,
      );
      px.fillPoly(
        [
          [cx, 3.0],
          [w - 4.0, 10.0],
          [cx + 3.0, 11.0],
          [cx, 14.6],
          [cx - 3.0, 11.0],
          [4.0, 10.0],
        ],
        SP.bright,
      );
      px.fillPoly(
        [
          [cx, 3.6],
          [cx + 3.8, 9.2],
          [cx, 12.6],
          [cx - 3.8, 9.2],
        ],
        SP.core,
      );
      px.fillPoly(
        [
          [cx, 2.0],
          [cx + 2.0, 6.2],
          [cx, 8.2],
          [cx - 2.0, 6.2],
        ],
        FX.flashWhite,
      );
    } else {
      // 22×24 overcharged Lv 4 tri-fin super-lance
      outlinePoly([
        [cx, 0.4],
        [w - 0.4, 11.4],
        [w - 1.8, 19.8],
        [cx + 5.2, 16.4],
        [cx + 3.4, 22.8],
        [cx, 20.6],
        [cx - 3.4, 22.8],
        [cx - 5.2, 16.4],
        [1.8, 19.8],
        [0.4, 11.4],
      ]);
      px.fillPoly(
        [
          [cx, 2.2],
          [w - 2.4, 11.6],
          [w - 3.6, 17.2],
          [cx + 4.4, 14.2],
          [cx + 2.2, 20.2],
          [cx, 18.4],
          [cx - 2.2, 20.2],
          [cx - 4.4, 14.2],
          [3.6, 17.2],
          [2.4, 11.6],
        ],
        SP.dark,
      );
      px.fillPoly(
        [
          [cx, 3.0],
          [w - 4.2, 11.2],
          [cx + 4.2, 12.6],
          [cx, 17.0],
          [cx - 4.2, 12.6],
          [4.2, 11.2],
        ],
        SP.bright,
      );
      px.fillPoly(
        [
          [cx, 3.6],
          [cx + 4.2, 10.6],
          [cx, 14.8],
          [cx - 4.2, 10.6],
        ],
        SP.core,
      );
      px.fillPoly(
        [
          [cx, 2.0],
          [cx + 2.4, 7.4],
          [cx, 10.6],
          [cx - 2.4, 7.4],
        ],
        FX.flashWhite,
      );
      // Secondary lateral contrast notches for hi-bit depth
      px.rect(cx - 5, 12, 2, 2, SP.deep);
      px.rect(cx + 3, 12, 2, 2, SP.deep);
    }
  } else {
    // Side pellets: 10×10, 12×12, 12×16, 14×18 sleeker angled darts
    if (level === 1) {
      outlinePoly([
        [cx, 0.5],
        [w - 0.6, 5.5],
        [w - 1.8, 9.4],
        [cx, 7.4],
        [1.8, 9.4],
        [0.6, 5.5],
      ]);
      px.fillPoly(
        [
          [cx, 2.2],
          [w - 2.4, 5.8],
          [cx, 6.4],
          [2.4, 5.8],
        ],
        SP.bright,
      );
      px.rect(cx - 1, 2, 2, 2, FX.flashWhite);
      px.rect(cx - 1, 4, 2, 2, SP.core);
    } else if (level === 2) {
      outlinePoly([
        [cx, 0.5],
        [w - 0.6, 6.2],
        [w - 1.8, 11.2],
        [cx + 1.4, 9.2],
        [cx, 11.4],
        [cx - 1.4, 9.2],
        [1.8, 11.2],
        [0.6, 6.2],
      ]);
      px.fillPoly(
        [
          [cx, 2.2],
          [w - 2.4, 6.4],
          [cx + 1.4, 7.8],
          [cx, 9.4],
          [cx - 1.4, 7.8],
          [2.4, 6.4],
        ],
        SP.dark,
      );
      px.fillPoly(
        [
          [cx, 2.6],
          [w - 3.4, 6.2],
          [cx, 8.0],
          [3.4, 6.2],
        ],
        SP.bright,
      );
      px.rect(cx - 1, 2, 2, 3, FX.flashWhite);
      px.rect(cx - 1, 5, 2, 2, SP.core);
    } else if (level === 3) {
      outlinePoly([
        [cx, 0.4],
        [w - 0.5, 7.2],
        [w - 1.6, 13.8],
        [cx + 1.8, 11.4],
        [cx, 15.2],
        [cx - 1.8, 11.4],
        [1.6, 13.8],
        [0.5, 7.2],
      ]);
      px.fillPoly(
        [
          [cx, 2.2],
          [w - 2.3, 7.4],
          [w - 2.8, 11.4],
          [cx + 1.5, 9.8],
          [cx, 13.0],
          [cx - 1.5, 9.8],
          [2.8, 11.4],
          [2.3, 7.4],
        ],
        SP.dark,
      );
      px.fillPoly(
        [
          [cx, 3.0],
          [w - 3.2, 7.4],
          [cx + 1.2, 8.8],
          [cx, 11.0],
          [cx - 1.2, 8.8],
          [3.2, 7.4],
        ],
        SP.bright,
      );
      px.fillPoly(
        [
          [cx, 3.4],
          [cx + 2.0, 7.0],
          [cx, 9.2],
          [cx - 2.0, 7.0],
        ],
        SP.core,
      );
      px.rect(cx - 1, 2, 2, 4, FX.flashWhite);
    } else {
      // 14×18 Lv 4 heavy side dart
      outlinePoly([
        [cx, 0.4],
        [w - 0.5, 8.2],
        [w - 1.6, 15.8],
        [cx + 2.2, 12.8],
        [cx, 17.4],
        [cx - 2.2, 12.8],
        [1.6, 15.8],
        [0.5, 8.2],
      ]);
      px.fillPoly(
        [
          [cx, 2.2],
          [w - 2.3, 8.6],
          [w - 3.0, 13.2],
          [cx + 2.0, 11.0],
          [cx, 15.0],
          [cx - 2.0, 11.0],
          [3.0, 13.2],
          [2.3, 8.6],
        ],
        SP.dark,
      );
      px.fillPoly(
        [
          [cx, 3.0],
          [w - 3.4, 8.4],
          [cx + 1.8, 9.6],
          [cx, 13.0],
          [cx - 1.8, 9.6],
          [3.4, 8.4],
        ],
        SP.bright,
      );
      px.fillPoly(
        [
          [cx, 3.4],
          [cx + 2.4, 7.8],
          [cx, 11.0],
          [cx - 2.4, 7.8],
        ],
        SP.core,
      );
      px.rect(cx - 1, 2, 2, 4, FX.flashWhite);
    }
  }

  // Emissive mask on blazing core & pure-white arrowhead
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if ((px.rgba[o + 3] ?? 0) === 0) continue;
      const hex = (px.rgba[o]! << 16) | (px.rgba[o + 1]! << 8) | px.rgba[o + 2]!;
      if (hex === FX.flashWhite) px.setEmissive(x, y, FX.flashWhite, 255);
      else if (hex === SP.core) px.setEmissive(x, y, SP.core, 210);
      else if (hex === SP.bright) px.setEmissive(x, y, SP.bright, 120);
    }
  }
}

/** 10×10 cyan shrapnel burst pellet. */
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

/**
 * Compact 2× Wingman dart (`8×12`, strictly `<= 10×12`) for Flank Turrets & Point-Defense.
 * Crisp cyan/white needle chevron with dark teal contrast bevel so 2P Drone Focus stays low-coverage.
 */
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

/**
 * Compact 2× Wingman homing micro-missile (`10×12`, strictly `<= 10×12`).
 * Charcoal-steel fuselage, swept stub fins, bright gold/white nose cone, and amber thruster glint.
 */
function paintWingmanMissile2x(px: Px2x): void {
  // Swept tail fins
  px.fillPoly(
    [
      [1, 8.5],
      [9, 8.5],
      [9.4, 10.6],
      [0.6, 10.6],
    ],
    ENEMY.steelDark,
  );
  // Armored missile body
  px.rect(3, 3, 4, 7, ENEMY.steel, 255);
  px.rect(3, 3, 2, 6, ENEMY.steelLight, 255);
  px.rect(6, 4, 1, 5, ENEMY.steelDeep, 255);
  // High-visibility gold/white seeker nose cone
  px.fillPoly(
    [
      [5, 0.5],
      [7.2, 3.4],
      [2.8, 3.4],
    ],
    POWER.gold,
  );
  px.rect(4, 1, 2, 2, FX.flashWhite);
  // Crisp dark contrast outline before tail thruster
  px.outline(ENEMY.outline, 1, false);
  // Tiny blazing thruster flame at tail
  px.rect(4, 10, 2, 1, FL.core, 255);
  px.rect(4, 11, 2, 1, FL.mid, 235);
  px.setEmissive(4, 1, FX.flashWhite, 240);
  px.setEmissive(5, 1, FX.flashWhite, 240);
  px.setEmissive(4, 10, FL.core, 235);
  px.setEmissive(5, 10, FL.core, 235);
}

/**
 * Compact 2× L4 `fx_arc_bolt` jagged emerald-white electric chain (`10×32`).
 * Drawn inside `L4_PlayerFire`'s `playerFireRT` connecting chained targets (`<= 6` active/pilot, `4t` TTL).
 */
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
  // Crisp dark emerald outer contrast halo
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
  // Vivid emerald arc body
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
  // Incandescent `#E8FFF0` core filament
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
// L4 Muzzle Flares (anchor [0.5, 1]) & L5 Beam Impact Splash (3 frames)
// ─────────────────────────────────────────────────────────────────────────────

function paintMuzzleSpread2x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  // Twin splayed cyan muzzle fan wings + central vertical spike
  px.fillPoly(
    [
      [1, 1],
      [5.5, 4.5],
      [cx, 1],
      [w - 5.5, 4.5],
      [w - 1, 1],
      [w - 3.5, 7.5],
      [cx + 3, h - 0.5],
      [cx - 3, h - 0.5],
      [3.5, 7.5],
    ],
    SP.deep,
  );
  px.fillPoly(
    [
      [2.5, 2.2],
      [6.2, 5.4],
      [cx, 2.4],
      [w - 6.2, 5.4],
      [w - 2.5, 2.2],
      [w - 4.6, 7.0],
      [cx + 2.4, h - 1.2],
      [cx - 2.4, h - 1.2],
      [4.6, 7.0],
    ],
    SP.bright,
  );
  px.fillPoly(
    [
      [cx, 4.2],
      [cx + 3.2, 6.8],
      [cx + 1.8, h - 1.0],
      [cx - 1.8, h - 1.0],
      [cx - 3.2, 6.8],
    ],
    SP.core,
  );
  px.rect(cx - 2, h - 4, 4, 3, FX.flashWhite);
  for (let y = h - 4; y < h - 1; y++) {
    for (let x = cx - 2; x < cx + 2; x++) px.setEmissive(x, y, FX.flashWhite, 255);
  }
}

function paintMuzzleFlame2x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const mask = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const t = 1 - (y + 0.5) / h; // 0 = nose base (bottom), 1 = flaring tips (top)
    const hw = (w * 0.5 - 0.5) * (0.35 + 0.65 * Math.sin(clamp(t * 1.35, 0, 1) * Math.PI * 0.68));
    for (let x = 0; x < w; x++) {
      const dx = Math.abs(x + 0.5 - cx);
      if (dx > hw) continue;
      if (t > 0.62) {
        const tongue = Math.abs(Math.sin((x + 0.5) * 0.85));
        if (t > 0.62 + 0.36 * tongue) continue;
      }
      mask[y * w + x] = 1;
    }
  }

  const depth = computeEdgeDepth(mask, w, h);
  const ramp: MaterialRamp = [FL.outer, FL.mid, FL.core, FL.hot, FL.white];

  for (let y = 0; y < h; y++) {
    const t = 1 - (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (mask[i] === 0) continue;
      if (depth[i] === 1) {
        px.set(x, y, FL.deep, 255);
        continue;
      }
      const u = Math.abs(x + 0.5 - cx) / Math.max(1, w * 0.45);
      const heat = (1 - u * 0.85) * (1.28 - t * 0.72);
      const c = pickDither(ramp, heat, x, y, 0.2);
      px.set(x, y, c, 255);
      if (heat > 0.55) px.setEmissive(x, y, c, 230);
    }
  }
}

function paintMuzzleBeam2x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h; // 0 = top (meets beam), 1 = nose emitter
    const hw = 3.2 + (w * 0.5 - 3.2) * Math.pow(t, 1.55);
    const ring = y >= h - 7 && y <= h - 5;
    for (let x = 0; x < w; x++) {
      const d = Math.abs(x + 0.5 - cx);
      if (d > hw) continue;
      const u = d / hw;
      let c: number;
      if (d >= hw - 1.6) c = BM.edge;
      else if (u > 0.62) c = ring ? BM.mid : BM.dark;
      else if (u > 0.36) c = ring ? BM.core : BM.mid;
      else if (u > 0.16) c = ring ? BM.hot : BM.core;
      else c = BM.hot;
      px.set(x, y, c, 255);
      if (c === BM.hot) px.setEmissive(x, y, BM.hot, 255);
      else if (c === BM.core) px.setEmissive(x, y, BM.core, 180);
    }
  }
}

/** 14×14 molten emerald-white starburst where a beam lane burns a target (`L5`, 3 frames). */
function paintBeamSplash2x(px: Px2x, frame: 0 | 1 | 2): void {
  const cx = 7;
  const cy = 7;

  if (frame === 0) {
    // Intense tight 4-point molten starburst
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
    // Expanded 8-ray diagonal + cardinal plasma burst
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
    // Sputtering ruptured plasma ring + stray incandescent sparks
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
// Public 2× Weapon Bakery Entrypoint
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
  const px = new Px2x(w, h);
  paint(px);
  out.set(id, px.finalize(id, layer, anchorX, anchorY, 2, false));
}

export function bakeWeaponSprites2x(): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();

  // Shark Fire (L4)
  bake(out, 'shot_flame_lv1', 22, 40, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 1, 0, false));
  bake(out, 'shot_flame_lv2', 24, 44, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 2, 1, false));
  bake(out, 'shot_flame_lv3', 28, 48, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 3, 2, false));
  bake(out, 'shot_flame_lv3_alt', 28, 48, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 3, 6, false));
  bake(out, 'shot_flame_lv4', 32, 52, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 4, 3, false));

  bake(out, 'shot_flame_backdraft_lv1', 22, 40, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 1, 5, true));
  bake(out, 'shot_flame_backdraft_lv2', 24, 44, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 2, 5, true));
  bake(out, 'shot_flame_backdraft_lv3', 28, 48, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 3, 5, true));
  bake(out, 'shot_flame_backdraft_lv4', 32, 52, 'L4_PlayerFire', (px) => paintFlamePlume2x(px, 4, 5, true));

  bake(out, 'shot_flame_tip_0', 32, 32, 'L4_PlayerFire', (px) => paintFlameTip2x(px, 0));
  bake(out, 'shot_flame_tip_1', 32, 32, 'L4_PlayerFire', (px) => paintFlameTip2x(px, 1));

  // Emerald Prism Beam (L4)
  bake(out, 'shot_beam_lv1', 12, 92, 'L4_PlayerFire', (px) => paintBeamSegment2x(px, 1));
  bake(out, 'shot_beam_lv2', 14, 92, 'L4_PlayerFire', (px) => paintBeamSegment2x(px, 2));
  bake(out, 'shot_beam_lv3', 18, 92, 'L4_PlayerFire', (px) => paintBeamSegment2x(px, 3));
  bake(out, 'shot_beam_lv4', 22, 92, 'L4_PlayerFire', (px) => paintBeamSegment2x(px, 4));
  bake(out, 'shot_beam_wing', 8, 92, 'L4_PlayerFire', (px) => paintBeamSegment2x(px, 'wing'));
  bake(out, 'shot_beam_rail', 18, 92, 'L4_PlayerFire', paintBeamRail2x);
  bake(out, 'shot_beam_arc', 12, 32, 'L4_PlayerFire', paintBeamArc2x);

  // Spread (L4)
  bake(out, 'shot_spread_lv1', 14, 16, 'L4_PlayerFire', (px) => paintSpreadChevron2x(px, 1, false));
  bake(out, 'shot_spread_lv2', 16, 18, 'L4_PlayerFire', (px) => paintSpreadChevron2x(px, 2, false));
  bake(out, 'shot_spread_lv3', 20, 20, 'L4_PlayerFire', (px) => paintSpreadChevron2x(px, 3, false));
  bake(out, 'shot_spread_lv4', 22, 24, 'L4_PlayerFire', (px) => paintSpreadChevron2x(px, 4, false));
  bake(out, 'shot_spread_lv1_side', 10, 10, 'L4_PlayerFire', (px) => paintSpreadChevron2x(px, 1, true));
  bake(out, 'shot_spread_lv2_side', 12, 12, 'L4_PlayerFire', (px) => paintSpreadChevron2x(px, 2, true));
  bake(out, 'shot_spread_lv3_side', 12, 16, 'L4_PlayerFire', (px) => paintSpreadChevron2x(px, 3, true));
  bake(out, 'shot_spread_lv4_side', 14, 18, 'L4_PlayerFire', (px) => paintSpreadChevron2x(px, 4, true));
  bake(out, 'shot_spread_flak', 10, 10, 'L4_PlayerFire', paintSpreadFlak2x);

  // Wingman compact shots (`<= 10×12` at 2×) & L4 Arc-Chain bolt (L4)
  bake(out, 'shot_wingman_dart', 8, 12, 'L4_PlayerFire', paintWingmanDart2x);
  bake(out, 'shot_wingman_missile', 10, 12, 'L4_PlayerFire', paintWingmanMissile2x);
  bake(out, 'fx_arc_bolt', 10, 32, 'L4_PlayerFire', paintArcBolt2x);

  // Muzzles (L4, anchor [0.5, 1]) & Beam Impact Splash (L5)
  bake(out, 'fx_muzzle_spread', 18, 10, 'L4_PlayerFire', paintMuzzleSpread2x, 0.5, 1);
  bake(out, 'fx_muzzle_flame', 18, 16, 'L4_PlayerFire', paintMuzzleFlame2x, 0.5, 1);
  bake(out, 'fx_muzzle_beam', 18, 24, 'L4_PlayerFire', paintMuzzleBeam2x, 0.5, 1);

  bake(out, 'fx_beam_splash_0', 14, 14, 'L5_ExplosionsPickups', (px) => paintBeamSplash2x(px, 0));
  bake(out, 'fx_beam_splash_1', 14, 14, 'L5_ExplosionsPickups', (px) => paintBeamSplash2x(px, 1));
  bake(out, 'fx_beam_splash_2', 14, 14, 'L5_ExplosionsPickups', (px) => paintBeamSplash2x(px, 2));

  return out;
}
