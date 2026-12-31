import type { Px2x, BakedSprite2x } from '../px2x';
import {
  V8_SPREAD_CENTER_IDS,
  V8_SPREAD_SIDE_IDS,
  V8_SPREAD_CRESCENT_LO_IDS,
  V8_SPREAD_CRESCENT_HI_IDS,
  V8_SPREAD_HOT_IDS,
  V8_SPREAD_FLAK_IDS,
  V8_SPREAD_MUZZLE_T1_IDS,
  V8_SPREAD_MUZZLE_T2_IDS,
  V8_SPREAD_MUZZLE_T3_IDS,
} from './ids';
import {
  OUTLINE_DARK,
  SPREAD_RIM,
  SPREAD_DEEP,
  SPREAD_MID,
  SPREAD_BODY,
  SPREAD_HOT,
  SPREAD_WHITE,
  SPREAD_HOT_DEEP,
  SPREAD_HOT_MID,
  SPREAD_HOT_BODY,
  SPREAD_HOT_CREAM,
  fillEllipse,
  fillFlameTongue,
  applySelectiveRim,
  pruneOrphans,
  bake1x,
} from './shared';

/** Spread fused shell: the compact aqua bolt with a dark fuse band and a blinking white fuse spark. */
export function paintX2SpreadFuse1x(px: Px2x, frame: number, isSide: boolean): void {
  paintV8SpreadBolt1x(px, frame, false, isSide);
  const w = px.w;
  const y0 = Math.floor(px.h * 0.5);
  for (let x = 0; x < w; x++) {
    if (px.alphaAt(x, y0) > 0) {
      px.set(x, y0, OUTLINE_DARK, 255);
      px.setEmissive(x, y0, 0, 0);
    }
    if (px.alphaAt(x, y0 + 1) > 0) px.set(x, y0 + 1, SPREAD_DEEP, 255);
  }
  const sx = Math.floor(w * 0.5 - 0.5);
  if (px.alphaAt(sx, y0) > 0) {
    px.set(sx, y0, frame === 2 ? SPREAD_HOT : SPREAD_WHITE, 255);
    px.setEmissive(sx, y0, SPREAD_WHITE, frame === 2 ? 60 : 200);
  }
}

/** 4-frame Blade Escort orbit blade (`9×9`): 3 swept aqua blades around a white-hot hub, stepping 30° per frame. */
export function paintX2SpreadBlade1x(px: Px2x, frame: number): void {
  const c = px.w * 0.5;
  for (let k = 0; k < 3; k++) {
    const a = k * ((Math.PI * 2) / 3) + frame * (Math.PI / 6);
    fillFlameTongue(px, c, c, a, 4.0, 1.7, SPREAD_MID);
    fillFlameTongue(px, c - 0.3, c - 0.3, a - 0.18, 3.0, 1.0, SPREAD_BODY, 40);
  }
  fillEllipse(px, c, c, 1.6, 1.6, SPREAD_HOT, 70);
  px.set(Math.floor(c - 0.5), Math.floor(c - 0.5), SPREAD_WHITE, 255);
  px.setEmissive(Math.floor(c - 0.5), Math.floor(c - 0.5), SPREAD_WHITE, 220);
  applySelectiveRim(px, SPREAD_RIM, SPREAD_DEEP);
  pruneOrphans(px);
}

/** 4-frame Flak / Cluster airburst (`16×16`, L5): aqua starburst that flashes white, spreads 6 shards, then breaks up. */
export function paintX2SpreadBurst1x(px: Px2x, frame: number): void {
  const c = px.w * 0.5;
  const reach = [3.2, 5.0, 6.2, 6.8][frame]!;
  const core = [3.0, 2.4, 1.4, 0][frame]!;
  for (let k = 0; k < 6; k++) {
    const a = k * (Math.PI / 3) + 0.26;
    const r0 = frame >= 2 ? reach * 0.45 : 0.5;
    fillFlameTongue(px, c + Math.cos(a) * r0, c + Math.sin(a) * r0, a, reach - r0, frame >= 2 ? 1.1 : 1.6, SPREAD_MID);
    fillFlameTongue(px, c + Math.cos(a) * r0, c + Math.sin(a) * r0, a, (reach - r0) * 0.6, 0.8, SPREAD_BODY, 40);
  }
  if (core > 0) {
    fillEllipse(px, c, c, core + 0.6, core + 0.6, SPREAD_BODY, 60);
    fillEllipse(px, c - 0.3, c - 0.3, core, core, SPREAD_HOT, 120);
    fillEllipse(px, c - 0.4, c - 0.4, Math.max(0.8, core * 0.5), Math.max(0.8, core * 0.5), SPREAD_WHITE, 220);
  }
  applySelectiveRim(px, SPREAD_RIM, SPREAD_DEEP);
  pruneOrphans(px);
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Player Default Spread Shot (`wpn_spread`, Electric Aqua-Cyan, 3f pulse)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Paint a compact, high-velocity Toaplan spread bolt (`5×11` Lv1 -> `8×16` Lv6 center; `3×7` -> `6×12` side).
 * Tight rounded-bullet nose, saturated electric aqua body, short tapered plasma tail, minimal white-hot nose core,
 * and crisp `#0b0d1a` selective lower-right rim so bolts read cleanly on sand, grass, tarmac, and dark teal-navy sea
 * without carpeting the screen. Zero internal alpha holes.
 */
function paintV8SpreadBolt1x(px: Px2x, frame: number, hotVariant = false, isSide = false): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;

  const colDeep = hotVariant ? SPREAD_HOT_DEEP : SPREAD_DEEP;
  const colMid = hotVariant ? SPREAD_HOT_MID : SPREAD_MID;
  const colBody = hotVariant ? SPREAD_HOT_BODY : SPREAD_BODY;
  const colHot = hotVariant ? SPREAD_HOT_CREAM : SPREAD_HOT;

  const bodyW = w * 0.5 - 0.1;
  const mask = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h;
    let env: number;
    if (isSide) {
      // Sleek high-velocity energy dart for side shots: crisp nose, taut body, short tapered tail
      if (t < 0.22) env = Math.sqrt(Math.max(0, t / 0.22));
      else if (t < 0.58) env = 1.0 - (t - 0.22) * 0.14;
      else env = Math.max(0.24, 0.95 - ((t - 0.58) / 0.42) * 0.71);
    } else {
      // Bold arcade plasma bolt for center shots: gleaming rounded nose, crisp vertical tube, short tapered tail
      if (t < 0.16) env = Math.sqrt(Math.max(0, t / 0.16));
      else if (t < 0.68) env = 1.0 - (t - 0.16) * 0.06 + (frame === 1 ? 0.02 : 0);
      else env = Math.max(0.24, 0.97 - ((t - 0.68) / 0.32) * 0.73);
    }
    const hw = Math.max(isSide ? 0.75 : 0.9, bodyW * Math.min(1, env));
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) > hw) continue;
      mask[y * w + x] = 1;

      const u = Math.abs(dx) / Math.max(0.75, hw);
      const tailFade = t > 0.64 ? (t - 0.64) / 0.36 : 0;
      const shade = Math.max(0, Math.min(1, u * 0.58 + (dx > 0 ? 0.28 : -0.14) + tailFade * 0.92));

      let col: number;
      if (shade > 0.78) col = colDeep;
      else if (shade > 0.42) col = colMid;
      else col = colBody;
      px.set(x, y, col, 255);
    }
  }

  // Gleaming upper specular cap (classic Toaplan top highlight, ~12–15% pure white area)
  const coreX = Math.max(0, Math.min(w - 1, Math.floor(cx - (w >= 7 ? 1.0 : 0.5))));
  const coreW = !isSide && w >= 7 ? 2 : 1;
  const coreY0 = Math.max(1, Math.floor(h * 0.08));
  const coreY1 = Math.min(h - 3, Math.floor(h * (frame === 2 ? 0.46 : frame === 1 ? 0.42 : 0.38)));
  for (let y = coreY0; y <= coreY1; y++) {
    for (let dx = 0; dx < coreW; dx++) {
      const x = coreX + dx;
      if (x < 0 || x >= w || mask[y * w + x] === 0) continue;
      const isPeak = dx === 0 && y <= Math.floor(h * 0.28);
      if (isPeak) {
        px.set(x, y, SPREAD_WHITE, 255);
        px.setEmissive(x, y, 88);
      } else {
        px.set(x, y, colHot, 255);
        px.setEmissive(x, y, 36);
      }
    }
  }

  // Selective rim: center bolts (vertical, never rotated) get crisp #0b0d1a on right/bottom edge;
  // side bolts (rotated along velocity) use deep teal #00445e on the flank + tight #0b0d1a tail anchor
  // so rotation stays smooth while still cutting cleanly over bright sand.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (mask[idx] === 0) continue;
      const nUp = y > 0 && mask[idx - w]! > 0;
      const nDn = y + 1 < h && mask[idx + w]! > 0;
      const nLt = x > 0 && mask[idx - 1]! > 0;
      const nRt = x + 1 < w && mask[idx + 1]! > 0;
      if (nUp && nDn && nLt && nRt) continue;
      const isLowerRight = (!nDn && y >= Math.floor(h * 0.48)) || (!nRt && x >= Math.floor(w * 0.5) && y >= 2);
      if (isLowerRight) {
        const useBlack = !isSide || (!nDn && y >= Math.floor(h * 0.65));
        px.set(x, y, useBlack ? SPREAD_RIM : colDeep, 255);
        px.setEmissive(x, y, 0);
      } else if (!nLt && y >= Math.floor(h * 0.40)) {
        px.set(x, y, colDeep, 255);
        px.setEmissive(x, y, 0);
      }
    }
  }
  pruneOrphans(px);
}

/** Paint 3-frame compact outer horizon energy dart-chevron (`7×7` lo, `8×8` hi): solid bright nose + short forked tail, crisp at any wide flank angle. */
function paintV8SpreadCrescent1x(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const mask = new Uint8Array(w * h);

  // Compact pointed plasma arrowhead: solid 3–4 px wide nose tapering into a crisp short notched tail
  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h;
    let hw: number;
    if (t < 0.38) hw = w * 0.46 * (0.25 + 0.75 * (t / 0.38));
    else if (t < 0.72) hw = w * 0.46 * (1.0 - (t - 0.38) * 0.42);
    else hw = w * 0.46 * Math.max(0.22, 0.85 - ((t - 0.72) / 0.28) * 0.63);
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) > hw) continue;
      // Subtle center notch on the very last row for a fast dart silhouette
      if (y === h - 1 && Math.abs(dx) < 0.65) continue;
      mask[y * w + x] = 1;
      const u = Math.abs(dx) / Math.max(0.8, hw);
      const shade = u * 0.55 + (dx > 0 ? 0.22 : -0.10) + (t > 0.60 ? (t - 0.60) * 1.1 : 0);
      const col = shade > 0.76 ? SPREAD_DEEP : shade > 0.42 ? SPREAD_MID : SPREAD_BODY;
      px.set(x, y, col, 255);
    }
  }
  // Crisp white-hot leading nose core (2 px vertical glint)
  const coreX = Math.floor(cx - 0.5);
  const yEnd = frame === 1 ? 3 : 2;
  for (let y = 1; y <= yEnd; y++) {
    if (mask[y * w + coreX]) {
      px.set(coreX, y, y === 1 ? SPREAD_WHITE : SPREAD_HOT, 255);
      px.setEmissive(coreX, y, y === 1 ? 85 : 38);
    }
  }
  // Clean deep-teal border + tiny dark trailing edge anchor (pops over sand & sea without jagged rotation)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (mask[idx] === 0) continue;
      const nDn = y + 1 < h && mask[idx + w]! > 0;
      const nRt = x + 1 < w && mask[idx + 1]! > 0;
      if (!nDn && y >= Math.floor(h * 0.55)) {
        px.set(x, y, SPREAD_RIM, 255);
        px.setEmissive(x, y, 0);
      } else if (!nRt && x >= Math.floor(w * 0.55) && y >= 2) {
        px.set(x, y, SPREAD_DEEP, 255);
        px.setEmissive(x, y, 0);
      }
    }
  }
  pruneOrphans(px);
}

/** Paint 2-frame compact shrapnel flak bolt (`5×5`, Electric Aqua diamond-bolt). */
function paintV8SpreadFlak1x(px: Px2x, frame: number): void {
  const cx = 2.5;
  const cy = 2.5;
  fillEllipse(px, cx, cy, 2.0, 2.2, SPREAD_MID);
  fillEllipse(px, cx - 0.25, cy - 0.25, 1.4, 1.5, SPREAD_BODY, 45);
  px.set(2, frame === 0 ? 2 : 1, SPREAD_WHITE, 255);
  px.setEmissive(2, frame === 0 ? 2 : 1, 85);
  applySelectiveRim(px, SPREAD_RIM, SPREAD_DEEP);
  pruneOrphans(px);
}

/** Paint 3-frame compact nose-tip spread muzzle glint (`t1` 6×4, `t2` 8×5, `t3` 10×6, anchor `[0.5, 1]`). Rim-free luminous spark clear of the nose. */
function paintV8SpreadMuzzle1x(px: Px2x, frame: number, tier: 1 | 2 | 3): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const baseY = h - 0.5;
  const pulse = frame === 1 ? 1.05 : frame === 2 ? 0.78 : 0.92;
  const rx = w * 0.42 * pulse;
  const ry = h * 0.55 * pulse;
  fillEllipse(px, cx, baseY - ry * 0.55, rx, ry, SPREAD_BODY, 55);
  if (tier >= 2) {
    // Crisp twin-port nose spark flare
    fillEllipse(px, cx - w * 0.22, baseY - h * 0.35, 1.3 * pulse, 1.6 * pulse, SPREAD_HOT, 75);
    fillEllipse(px, cx + w * 0.22, baseY - h * 0.35, 1.3 * pulse, 1.6 * pulse, SPREAD_HOT, 75);
  }
  fillEllipse(px, cx, baseY - ry * 0.45, Math.max(1.1, rx * 0.55), Math.max(0.9, ry * 0.52), SPREAD_HOT, 80);
  fillEllipse(px, cx, baseY - ry * 0.38, Math.max(0.7, rx * 0.28), Math.max(0.6, ry * 0.30), SPREAD_WHITE, 110);
  pruneOrphans(px);
}

export function bakeSpreadSprites1x(out: Map<string, BakedSprite2x>): void {
  // 11. Compact, punchy Electric Aqua-Cyan player spread shots (`wpn_spread`, 3f pulse, 5×11 -> 8×16 center; 3×7 -> 6×12 side)
  const centerDims: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6, readonly [number, number]>> = {
    1: [5, 11],
    2: [6, 12],
    3: [6, 13],
    4: [7, 14],
    5: [7, 15],
    6: [8, 16],
  };
  const sideDims: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6, readonly [number, number]>> = {
    1: [3, 7],
    2: [4, 8],
    3: [4, 9],
    4: [5, 10],
    5: [5, 11],
    6: [6, 12],
  };
  for (const lv of [1, 2, 3, 4, 5, 6] as const) {
    const [cw, ch] = centerDims[lv];
    const [sw, sh] = sideDims[lv];
    for (let f = 0; f < 3; f++) {
      bake1x(out, V8_SPREAD_CENTER_IDS[lv][f]!, cw, ch, 'L4_PlayerFire', (px) => paintV8SpreadBolt1x(px, f, false, false));
      bake1x(out, V8_SPREAD_SIDE_IDS[lv][f]!, sw, sh, 'L4_PlayerFire', (px) => paintV8SpreadBolt1x(px, f, false, true));
    }
  }
  for (let f = 0; f < 3; f++) {
    bake1x(out, V8_SPREAD_CRESCENT_LO_IDS[f]!, 7, 7, 'L4_PlayerFire', (px) => paintV8SpreadCrescent1x(px, f));
    bake1x(out, V8_SPREAD_CRESCENT_HI_IDS[f]!, 8, 8, 'L4_PlayerFire', (px) => paintV8SpreadCrescent1x(px, f));
    bake1x(out, V8_SPREAD_HOT_IDS[f]!, 8, 16, 'L4_PlayerFire', (px) => paintV8SpreadBolt1x(px, f, true, false));
    bake1x(out, V8_SPREAD_MUZZLE_T1_IDS[f]!, 6, 4, 'L4_PlayerFire', (px) => paintV8SpreadMuzzle1x(px, f, 1), 0.5, 1);
    bake1x(out, V8_SPREAD_MUZZLE_T2_IDS[f]!, 8, 5, 'L4_PlayerFire', (px) => paintV8SpreadMuzzle1x(px, f, 2), 0.5, 1);
    bake1x(out, V8_SPREAD_MUZZLE_T3_IDS[f]!, 10, 6, 'L4_PlayerFire', (px) => paintV8SpreadMuzzle1x(px, f, 3), 0.5, 1);
  }
  for (let f = 0; f < 2; f++) {
    bake1x(out, V8_SPREAD_FLAK_IDS[f]!, 5, 5, 'L4_PlayerFire', (px) => paintV8SpreadFlak1x(px, f));
  }
}
