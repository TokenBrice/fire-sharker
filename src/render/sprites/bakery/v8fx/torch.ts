import { WEAPON } from '../../../palette';
import type { Px2x } from '../px2x';
import {
  FLAME_RIM,
  FLAME_DEEP,
  FLAME_RED,
  FLAME_VERMILION,
  FLAME_YELLOW,
  FLAME_WHITE,
  CRATER_PIT,
  CRATER_SOOT,
  fillEllipse,
  fillFlameTongue,
  applySelectiveRim,
  pruneOrphans,
} from './shared';

// ─────────────────────────────────────────────────────────────────────────────
// x2 BEGIN: HG-9 Iron Bastion (`wpn_flame`) Breach Flak Cannon sprites + Overhaul variants (wave4 x2 / revamp)
// ─────────────────────────────────────────────────────────────────────────────
// Iron Bastion palette (Gunmetal Steel + Solar Brass / Tungsten White-Gold): zero crimson-orange overlap with
// MK-I Fire Shark; every tone comes from audited `WEAPON.flame` / `WEAPON.backdraft` (OKLab ΔE >= 12 across all 5 vision modes).
const TCH_RIM = WEAPON.flame.deep; // 0x222933 dark gunmetal steel outline
const TCH_STEEL_DARK = WEAPON.backdraft.outer; // 0x45505e heavy armor steel shadow
const TCH_STEEL = WEAPON.flame.outer; // 0x566272 gunmetal armor casing
const TCH_TITANIUM = WEAPON.flame.mid; // 0xc8d2dc bright titanium bevel / shrapnel edge
const TCH_BRASS_DARK = WEAPON.backdraft.rimDark; // 0x806a18 burnished brass collar shadow
const TCH_BRASS = WEAPON.flame.bright; // 0xf2ca38 vivid solar brass
const TCH_RING = WEAPON.flame.ring; // 0xe6c840 brass concussive pulse
const TCH_GOLD = WEAPON.flame.core; // 0xfff099 tungsten pale-gold core
const TCH_CREAM = WEAPON.flame.crest; // 0xfff8dc champagne shock core
const TCH_WHITE = WEAPON.flame.hot; // 0xffffff blinding tungsten flash
const TCH_SEAR = WEAPON.backdraft.rim; // 0xffe478 Bastion reactive brass rim

/** True when `(x, y)` and its 4 neighbours are transparent (so a detached shrapnel fleck never touches the mass). */
function x2IsClear(px: Px2x, x: number, y: number): boolean {
  if (x < 1 || y < 1 || x >= px.w - 1 || y >= px.h - 1) return false;
  return px.alphaAt(x, y) === 0 && px.alphaAt(x - 1, y) === 0 && px.alphaAt(x + 1, y) === 0 && px.alphaAt(x, y - 1) === 0 && px.alphaAt(x, y + 1) === 0;
}

/** 2-px vertical tungsten/brass shrapnel fleck shed beside a detonating flak cloud. */
function x2Ember(px: Px2x, x: number, y: number, hot: number, cool: number): void {
  if (!x2IsClear(px, x, y) || !x2IsClear(px, x, y + 1)) return;
  px.set(x, y, hot, 255);
  px.setEmissive(x, y, hot, 95);
  px.set(x, y + 1, cool, 255);
}

/** Fill any enclosed transparent pixel (unreachable from the border) with `hex`, so flak bursts never leave alpha holes. */
function x2FillHoles(px: Px2x, hex: number): void {
  const w = px.w;
  const h = px.h;
  const seen = new Uint8Array(w * h);
  const q: number[] = [];
  const push = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = y * w + x;
    if (seen[i] || px.alphaAt(x, y) > 0) return;
    seen[i] = 1;
    q.push(i);
  };
  for (let x = 0; x < w; x++) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    push(0, y);
    push(w - 1, y);
  }
  for (let k = 0; k < q.length; k++) {
    const x = q[k]! % w;
    const y = (q[k]! / w) | 0;
    push(x - 1, y);
    push(x + 1, y);
    push(x, y - 1);
    push(x, y + 1);
  }
  for (let i = 0; i < w * h; i++) if (!seen[i] && px.alphaAt(i % w, (i / w) | 0) === 0) px.set(i % w, (i / w) | 0, hex, 255);
}

/**
 * HG-9 Iron Bastion Breach Flak shells (`12×16` / `15×19` / `18×22` / `21×25`, 6 frames):
 *  - Frames 0..2: compact chunky metallic steel-brass sabot canisters accelerating toward the 115–180 px cap
 *    (titanium nose cone, gunmetal steel body, solar-brass driving band, tungsten-white breach tracer tail).
 *  - Frames 3..5: jagged tungsten-brass flak detonation bursts erupting at the wall (solid core, >= 2× frame-0 mass,
 *    bright solar-brass shrapnel spikes, blinding tungsten-white flash on frames 3–4, cooling steel-brass burst on frame 5).
 *  - `backdraft` (Bastion): adds swept reactive brass cutter fins (frames 0..2) and bright brass sear rim.
 */
export function paintX2TorchGout1x(px: Px2x, frame: number, cls: number, backdraft = false): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const ph = frame * 1.15 + cls * 0.85;

  if (frame <= 2) {
    // ── Frames 0..2: Metallic Steel-Brass Sabot Canister ──
    const widthScale = [0.42, 0.58, 0.72][frame]!;
    const yTop = h * [0.18, 0.11, 0.07][frame]!;
    const yBot = h * [0.82, 0.89, 0.93][frame]!;
    const maxHW = Math.max(1.85, (w * 0.5 - 1.0) * widthScale);
    const spanY = Math.max(6, yBot - yTop);

    for (let y = 0; y < h; y++) {
      const yc = y + 0.5;
      if (yc < yTop || yc > yBot) continue;
      const u = (yc - yTop) / spanY; // 0 = penetrator tip, 1 = tail propellant flash

      let env: number;
      if (u < 0.28) {
        // Pointed ballistic sabot ogive nose
        env = 0.28 + 0.72 * Math.pow(u / 0.28, 0.65);
      } else if (u < 0.74) {
        // Heavy cylindrical steel canister body (frame 2 widens slightly as sabot petals crack open)
        env = frame === 2 && u > 0.34 && u < 0.58 ? 1.04 : 0.96;
      } else {
        // Tapered propellant tracer tail
        const s = (u - 0.74) / 0.26;
        env = Math.max(0.24, 0.82 * (1 - s * 0.68));
      }
      const hw = Math.max(0.85, maxHW * env);

      for (let x = 0; x < w; x++) {
        const dx = x + 0.5 - cx;
        const adx = Math.abs(dx);
        if (adx > hw) continue;
        const nx = adx / Math.max(0.8, hw);

        let col: number;
        let em = 0;
        let emCol = 0;

        if (u < 0.24) {
          // Tungsten/titanium armor-piercing tip
          if (nx < 0.42 && u < 0.14) {
            col = TCH_WHITE;
            em = 225;
            emCol = TCH_WHITE;
          } else if (dx <= 0 || nx < 0.65) {
            col = TCH_TITANIUM;
            em = 70;
            emCol = TCH_TITANIUM;
          } else {
            col = TCH_STEEL;
          }
        } else if ((u >= 0.32 && u <= 0.48) || (frame === 2 && u >= 0.54 && u <= 0.64)) {
          // Solar-brass driving band / arming charge ring
          if (nx < 0.38) {
            col = frame === 2 ? TCH_CREAM : TCH_GOLD;
            em = frame === 2 ? 170 : 115;
            emCol = col;
          } else if (dx <= 0.5) {
            col = TCH_BRASS;
            em = 75;
            emCol = TCH_BRASS;
          } else {
            col = TCH_BRASS_DARK;
          }
        } else if (u >= 0.74) {
          // Tungsten-white & brass cannon tracer exhaust
          if (nx < 0.48 && u < 0.88) {
            col = TCH_WHITE;
            em = 235;
            emCol = TCH_WHITE;
          } else if (nx < 0.78) {
            col = TCH_GOLD;
            em = 135;
            emCol = TCH_GOLD;
          } else {
            col = TCH_BRASS;
            em = 70;
            emCol = TCH_BRASS;
          }
        } else {
          // Riveted gunmetal steel jacket with top-left titanium highlight
          if (dx < -hw * 0.25) col = TCH_TITANIUM;
          else if (dx < hw * 0.35) col = TCH_STEEL;
          else col = TCH_STEEL_DARK;
        }

        px.set(x, y, col, 255);
        if (em > 0) px.setEmissive(x, y, emCol, em);
      }
    }

    // Frame 1–2 sabot stabilizer fins (and Bastion forward brass cutter vanes)
    if (frame >= 1) {
      const finY = yTop + spanY * (backdraft ? 0.34 : 0.64);
      const finLen = 2.0 + cls * 0.45 + (backdraft ? 1.1 : 0);
      const finR = 0.95 + cls * 0.16;
      const angL = backdraft ? -Math.PI * 0.72 : Math.PI * 0.68;
      const angR = backdraft ? -Math.PI * 0.28 : Math.PI * 0.32;
      fillFlameTongue(px, cx - maxHW * 0.82, finY, angL, finLen, finR, backdraft ? TCH_BRASS : TCH_STEEL);
      fillFlameTongue(px, cx + maxHW * 0.82, finY, angR, finLen, finR, backdraft ? TCH_BRASS_DARK : TCH_STEEL_DARK);
      if (backdraft) {
        fillFlameTongue(px, cx - maxHW * 0.78, finY - 0.3, angL, finLen * 0.6, finR * 0.55, TCH_GOLD, 95);
        fillFlameTongue(px, cx + maxHW * 0.78, finY - 0.3, angR, finLen * 0.6, finR * 0.55, TCH_GOLD, 95);
      }
    }
  } else {
    // ── Frames 3..5: Jagged Tungsten-Brass Flak Detonation Burst ──
    const cy = h * [0.46, 0.48, 0.5][frame - 3]!;
    const rx = (w * 0.5 - 1.1) * [0.96, 1.0, 0.94][frame - 3]!;
    const ry = (h * 0.5 - 1.1) * [0.92, 0.96, 0.9][frame - 3]!;
    const isPeak = frame === 3;
    const isCool = frame === 5;

    // 1. Solid faceted gunmetal/brass detonation core envelope
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        const r2 = dx * dx + dy * dy;
        const ang = Math.atan2(dy, dx);
        // Jagged flak blast polygon (7-8 angular lobes)
        const jag = 0.82 + 0.18 * Math.cos(ang * 7 + ph) + 0.08 * Math.sin(ang * 5 - ph);
        if (r2 > jag * jag) continue;

        const norm = Math.sqrt(r2) / Math.max(0.25, jag);
        const lightShift = dx > 0 ? 0.08 : -0.06;
        const d = norm + lightShift;

        let col: number;
        let em = 0;
        let emCol = 0;

        if (!isCool && d < (isPeak ? 0.34 : 0.22)) {
          col = TCH_WHITE;
          em = 240;
          emCol = TCH_WHITE;
        } else if (d < (isPeak ? 0.56 : isCool ? 0.28 : 0.45)) {
          col = TCH_CREAM;
          em = isCool ? 95 : 175;
          emCol = TCH_CREAM;
        } else if (d < (isPeak ? 0.74 : isCool ? 0.54 : 0.66)) {
          col = TCH_GOLD;
          em = isCool ? 65 : 120;
          emCol = TCH_GOLD;
        } else if (d < (isCool ? 0.74 : 0.86)) {
          col = TCH_BRASS;
          em = isCool ? 40 : 75;
          emCol = TCH_BRASS;
        } else if (dx < 0) {
          col = isCool ? TCH_STEEL : TCH_TITANIUM;
        } else {
          col = isCool ? TCH_STEEL_DARK : TCH_STEEL;
        }

        px.set(x, y, col, 255);
        if (em > 0) px.setEmissive(x, y, emCol, em);
      }
    }

    // 2. Jagged radial solar-brass & titanium shrapnel spikes bursting outward
    const spikes = backdraft ? 8 : 6;
    const spikeLen = (2.8 + cls * 0.65) * (isCool ? 0.85 : 1.0);
    const spikeR = 1.05 + cls * 0.16;
    for (let k = 0; k < spikes; k++) {
      const a = (k / spikes) * Math.PI * 2 - Math.PI * 0.5 + (frame - 3) * 0.22;
      const sx0 = cx + Math.cos(a) * rx * 0.52;
      const sy0 = cy + Math.sin(a) * ry * 0.52;
      const outerCol = k % 2 === 0 ? TCH_BRASS : TCH_STEEL;
      const innerCol = isCool ? TCH_RING : k % 2 === 0 ? TCH_GOLD : TCH_TITANIUM;
      fillFlameTongue(px, sx0, sy0, a, spikeLen, spikeR, outerCol, k % 2 === 0 ? 55 : 0);
      fillFlameTongue(px, sx0, sy0, a, spikeLen * 0.58, spikeR * 0.58, innerCol, 90);
    }

    // Frame 3–4 hot flash center ensures bright starburst punch; frame 5 stays strictly cream/brass/steel (no white).
    if (!isCool) {
      fillEllipse(px, cx - 0.3, cy - 0.3, rx * (isPeak ? 0.3 : 0.2), ry * (isPeak ? 0.28 : 0.18), TCH_WHITE, 240);
    }
  }

  x2FillHoles(px, TCH_STEEL_DARK);
  applySelectiveRim(px, TCH_RIM, backdraft ? TCH_SEAR : TCH_STEEL_DARK);
  pruneOrphans(px);

  // Brief tungsten-brass shrapnel flecks shed beside the expanding flak burst (never touching main mass)
  if (frame >= 4) {
    const hot = frame === 5 ? TCH_BRASS : TCH_GOLD;
    const cool = frame === 5 ? TCH_STEEL : TCH_BRASS_DARK;
    const ex1 = Math.max(1, Math.min(w - 2, Math.round(cx - w * 0.38)));
    const ex2 = Math.max(1, Math.min(w - 2, Math.round(cx + w * 0.38)));
    const ey = Math.max(2, Math.min(h - 3, Math.round(h * 0.72)));
    x2Ember(px, ex1, ey, hot, cool);
    if (frame === 5) x2Ember(px, ex2, Math.min(h - 3, ey + 2), hot, cool);
  }
}

/** 4-frame Tungsten Flak Burst Orb (`13×13`): riveted steel core erupting with 4 brass-gold shrapnel spikes. */
export function paintX2TorchOrb1x(px: Px2x, frame: number): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;
  const pulse = [1.0, 0.93, 0.86, 0.93][frame]!;
  const R = 4.3;
  const rot = frame * (Math.PI / 8);
  for (let k = 0; k < 4; k++) {
    const a = rot + k * (Math.PI / 2) + Math.PI / 4;
    fillFlameTongue(px, cx + Math.cos(a) * R * 0.58, cy + Math.sin(a) * R * 0.58, a, 2.4, 1.3, TCH_STEEL);
    fillFlameTongue(px, cx + Math.cos(a) * R * 0.58, cy + Math.sin(a) * R * 0.58, a, 1.7, 0.85, TCH_BRASS, 70);
  }
  fillEllipse(px, cx, cy, R, R, TCH_STEEL);
  fillEllipse(px, cx + 0.6, cy + 0.6, R * 0.86, R * 0.86, TCH_STEEL_DARK);
  fillEllipse(px, cx - 0.4, cy - 0.4, R * 0.8, R * 0.8, TCH_BRASS);
  fillEllipse(px, cx - 0.6, cy - 0.6, R * 0.62 * pulse, R * 0.62 * pulse, TCH_GOLD, 100);
  fillEllipse(px, cx - 0.7, cy - 0.7, R * 0.44 * pulse, R * 0.44 * pulse, TCH_CREAM, 180);
  fillEllipse(px, cx - 0.9, cy - 0.9, Math.max(0.9, R * 0.24 * pulse), Math.max(0.9, R * 0.24 * pulse), TCH_WHITE, 245);
  x2FillHoles(px, TCH_STEEL_DARK);
  applySelectiveRim(px, TCH_RIM, TCH_STEEL_DARK);
  pruneOrphans(px);
}

/** 4-frame Reactive Steel-Brass Aegis Shield (`11×13`): chunky armored shield plate with brass reactive chevron & tungsten glint. */
export function paintX2TorchAegis1x(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const cy = h * 0.5;
  for (let y = 1; y < h - 1; y++) {
    const u = (y + 0.5 - 1) / (h - 2);
    // Shield silhouette: wide armored brow tapering cleanly to a reinforced keel
    const env = u < 0.22 ? 0.55 + 0.45 * (u / 0.22) : u < 0.62 ? 1.0 : Math.max(0.25, 1.0 - ((u - 0.62) / 0.38) * 0.75);
    const hw = (w * 0.5 - 1.0) * env;
    for (let x = 1; x < w - 1; x++) {
      const dx = x + 0.5 - cx;
      const adx = Math.abs(dx);
      if (adx > hw) continue;
      // Reactive brass chevron embedded across the steel face
      const chev = Math.abs(u - 0.42 - (adx / Math.max(1, hw)) * 0.16);
      let col: number;
      let em = 0;
      if (chev < 0.13) {
        const hot = frame === 1 || (frame === 2 && adx < 1.8);
        col = hot ? TCH_GOLD : TCH_BRASS;
        em = hot ? 165 : 95;
      } else if (u < 0.28 && adx < hw * 0.75) {
        col = TCH_TITANIUM;
      } else if (dx < 0) {
        col = TCH_STEEL;
      } else {
        col = TCH_STEEL_DARK;
      }
      px.set(x, y, col, 255);
      if (em > 0) px.setEmissive(x, y, col, em);
    }
  }
  // Pulsing tungsten core rivet on the shield brow
  const glintY = Math.round(cy - 1.5 + (frame === 3 ? 1 : 0));
  px.set(Math.floor(cx - 0.5), glintY, frame === 1 ? TCH_WHITE : TCH_CREAM, 255);
  px.setEmissive(Math.floor(cx - 0.5), glintY, TCH_WHITE, frame === 1 ? 235 : 155);
  x2FillHoles(px, TCH_STEEL_DARK);
  applySelectiveRim(px, TCH_RIM, TCH_SEAR);
  pruneOrphans(px);
}

interface X2EmberPalette {
  readonly rim: number;
  readonly deep: number;
  readonly red: number;
  readonly verm: number;
  readonly gold: number;
  readonly white: number;
}
export const X2_TORCH_EMBER: X2EmberPalette = { rim: TCH_RIM, deep: TCH_STEEL_DARK, red: TCH_STEEL, verm: TCH_BRASS, gold: TCH_GOLD, white: TCH_WHITE };
export const X2_FLAMER_EMBER: X2EmberPalette = { rim: FLAME_RIM, deep: FLAME_DEEP, red: FLAME_RED, verm: FLAME_VERMILION, gold: FLAME_YELLOW, white: FLAME_WHITE };

/** 3-frame shrapnel / ember dart (`5×9`, nose up, rotated along velocity): hot head + sharp trailing streak. */
export function paintX2EmberDart1x(px: Px2x, frame: number, pal: X2EmberPalette): void {
  const cx = px.w * 0.5;
  const tail = [4.2, 5.0, 3.6][frame]!;
  fillFlameTongue(px, cx, 3.2, Math.PI * 0.5 + (frame - 1) * 0.12, tail, 1.6, pal.red);
  fillEllipse(px, cx, 2.6, 2.1, 2.3, pal.red);
  fillFlameTongue(px, cx - 0.2, 3.0, Math.PI * 0.5, tail * 0.6, 1.0, pal.verm);
  fillEllipse(px, cx - 0.3, 2.4, 1.4, 1.6, pal.gold, 110);
  px.set(Math.floor(cx - 0.5), 2, pal.white, 255);
  px.setEmissive(Math.floor(cx - 0.5), 2, pal.white, 240);
  applySelectiveRim(px, pal.rim, pal.deep);
  pruneOrphans(px);
}

/** 3-frame cannon muzzle shock-cone (`t1` 10×6, `t2` 12×6, `t3` 14×6, anchor `[0.5, 1]`): wide brass-white artillery muzzle-brake blast. */
export function paintX2TorchMuzzle1x(px: Px2x, frame: number, tier: 1 | 2 | 3): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const baseY = h - 1.2;
  const k = [0.88, 1.0, 0.82][frame]!;
  const side = w * (0.28 + 0.03 * tier) * (frame === 2 ? 1.12 : 1);
  // Wide lateral artillery muzzle-brake blast lobes + forward shock cone
  fillEllipse(px, cx, baseY - h * 0.36 * k, w * 0.34 * k, h * 0.44 * k, TCH_STEEL);
  fillEllipse(px, cx - side * 0.72, baseY - h * 0.24 * k, w * 0.22 * k, h * 0.32 * k, TCH_BRASS_DARK);
  fillEllipse(px, cx + side * 0.72, baseY - h * 0.24 * k, w * 0.22 * k, h * 0.32 * k, TCH_BRASS_DARK);
  fillEllipse(px, cx, baseY - h * 0.34 * k, w * 0.28 * k, h * 0.36 * k, TCH_BRASS, 95);
  fillEllipse(px, cx - side * 0.52, baseY - h * 0.22 * k, w * 0.16 * k, h * 0.24 * k, TCH_GOLD, 120);
  fillEllipse(px, cx + side * 0.52, baseY - h * 0.22 * k, w * 0.16 * k, h * 0.24 * k, TCH_GOLD, 120);
  fillEllipse(px, cx, baseY - h * 0.28 * k, w * 0.18 * k, h * 0.26 * k, TCH_CREAM, 195);
  fillEllipse(px, cx, baseY - h * 0.24 * k, Math.max(1.0, w * 0.1 * k), Math.max(0.9, h * 0.15 * k), TCH_WHITE, 245);
  x2FillHoles(px, TCH_STEEL_DARK);
  applySelectiveRim(px, TCH_RIM, TCH_STEEL_DARK);
  pruneOrphans(px);
}

/** Dark shrapnel crater decal (`14×10`, L1, `alpha <= 0.70`): dark blast pit, gunmetal steel-soot rim, 2–3 brass shrapnel flecks. */
export function paintX2TorchScorch1x(px: Px2x, variant: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const seed = 1.3 + variant * 2.17;
  const MAX_ALPHA = 175; // 68.6% <= 70% (`NAPALM_MAX_ALPHA = 0.70`)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - cx) / (w * 0.47);
      const dy = (y + 0.5 - cy) / (h * 0.46);
      const a = Math.atan2(dy, dx);
      const jag = 1 + 0.12 * Math.sin(a * 5 + seed) + 0.08 * Math.cos(a * 9 - seed);
      const r2 = dx * dx + dy * dy;
      if (r2 > jag * jag * 0.92) continue;
      let col: number = TCH_RIM;
      if (r2 < 0.22) col = CRATER_PIT;
      else if (r2 < 0.48) col = CRATER_SOOT;
      else if (dx < 0 && r2 > 0.62) col = TCH_STEEL_DARK;
      px.set(x, y, col, MAX_ALPHA);
    }
  }
  const glints: readonly (readonly [number, number])[] = [
    [cx + 2.2 + (variant % 2), cy + 1.4],
    [cx - 3.0, cy + 1.0 - (variant % 2)],
    [cx + 0.4 - variant, cy - 2.0],
  ];
  for (let i = 0; i < 2 + (variant === 1 ? 1 : 0); i++) {
    const [gx, gy] = glints[i]!;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    if (px.alphaAt(ix, iy) === 0) continue;
    px.set(ix, iy, i === 0 ? TCH_BRASS : TCH_BRASS_DARK, MAX_ALPHA);
  }
}

/**
 * 4-frame Riveted Steel-Brass Flak Beacon (`40×40` / `48×48`, L5, drawn at <= 40% alpha):
 * octagonal gunmetal armor housing, titanium bevels, 8 brass corner rivets, and a pulsing solar-brass + tungsten
 * concussive emitter ring (never radial mine spikes so it never reads as enemy ordnance or bullets).
 */
export function paintX2TorchSlag1x(px: Px2x, frame: number): void {
  const w = px.w;
  const cx = w * 0.5;
  const cy = w * 0.5;
  const R = w * 0.42;
  const pulse = 1 + 0.08 * Math.sin((frame / 4) * Math.PI * 2);

  // 1. Octagonal riveted gunmetal steel baseplate
  for (let y = 0; y < w; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const adx = Math.abs(dx);
      const ady = Math.abs(dy);
      const oct = Math.max(adx, ady, (adx + ady) * 0.72);
      if (oct > R) continue;
      let col: number;
      if (oct > R * 0.88) {
        col = dx + dy < 0 ? TCH_TITANIUM : TCH_STEEL_DARK;
      } else if (oct > R * 0.66) {
        col = dx < 0 ? TCH_STEEL : TCH_STEEL_DARK;
      } else {
        col = TCH_RIM;
      }
      px.set(x, y, col, 255);
    }
  }

  // 2. 8 riveted brass mounting studs around the steel collar
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    const rx = cx + Math.cos(a) * R * 0.77;
    const ry = cy + Math.sin(a) * R * 0.77;
    fillEllipse(px, rx, ry, R * 0.09, R * 0.09, TCH_BRASS_DARK);
    fillEllipse(px, rx - 0.4, ry - 0.4, R * 0.055, R * 0.055, TCH_BRASS);
  }

  // 3. Recessed brass-gold concussive flak emitter core + 4 rotating tungsten pulse bars
  fillEllipse(px, cx, cy, R * 0.52 * pulse, R * 0.52 * pulse, TCH_BRASS_DARK);
  fillEllipse(px, cx, cy, R * 0.4 * pulse, R * 0.4 * pulse, TCH_BRASS);
  fillEllipse(px, cx - 0.6, cy - 0.6, R * 0.26 * pulse, R * 0.26 * pulse, TCH_GOLD);
  fillEllipse(px, cx - 0.8, cy - 0.8, R * 0.13 * pulse, R * 0.13 * pulse, TCH_WHITE);

  const rot = frame * (Math.PI / 8);
  for (let k = 0; k < 4; k++) {
    const a = rot + k * (Math.PI / 2);
    const bx = cx + Math.cos(a) * R * 0.46;
    const by = cy + Math.sin(a) * R * 0.46;
    fillEllipse(px, bx, by, R * 0.08, R * 0.08, TCH_CREAM);
  }

  x2FillHoles(px, TCH_RIM);
  applySelectiveRim(px, TCH_RIM, TCH_STEEL_DARK);
  pruneOrphans(px);
}
