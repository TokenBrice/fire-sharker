import { FX, WEAPON, type RenderLayerId } from '../../../palette';
import { Px2x, type BakedSprite2x } from '../px2x';
import type { V8FxSpriteId } from './ids';

const FM = WEAPON.flamer;

// Curated 8-colour Toaplan flame palette (D10: crimson -> orange -> yellow -> white-hot core).
// All tones come directly from Palette-Law-audited `WEAPON.flamer` + `FX.flashWhite`.
export const FLAME_RIM = FM.crust; // 0x520b05 — deep dark crimson selective edge (pops over bright sand)
export const FLAME_DEEP = FM.deep; // 0x9e240e — dark crimson shadow
export const FLAME_RED = FM.outer; // 0xc4280c — scarlet-crimson outer flame
export const FLAME_VERMILION = FM.mid; // 0xee4c16 — hot vermilion-orange
export const FLAME_ORANGE = FM.core; // 0xff8c1c — vivid Toaplan orange
export const FLAME_YELLOW = FM.hot; // 0xffd652 — solar golden yellow
export const FLAME_CREAM = FM.white; // 0xfff6d4 — incandescent cream
export const FLAME_WHITE = FX.flashWhite; // 0xffffff — pure white-hot core

// Curated 9-colour flat-shaded explosion palette (hue-shifted, deltaV >= 0.10, zero forbidden magenta).
export const EXP_WHITE = FX.flashWhite; // 0xffffff
export const EXP_CREAM = 0xfff3b8; // pale flash cream
export const EXP_YELLOW = FX.fireYellow; // 0xffd24a
export const EXP_ORANGE = FX.fireOrange; // 0xff8a1e
export const EXP_RED = FX.fireRed; // 0xd9481a
export const EXP_CRIMSON = 0x8a2210; // deep crimson ember
export const EXP_ASH = 0x68504a; // lit warm charcoal ash (top-left highlight on smoke)
export const EXP_SMOKE = 0x3b2c2e; // mid dark crimson-charcoal smoke body
export const EXP_DARK = 0x1a1319; // deepest charcoal shadow / shadow-side rim

// Stage 2 opaque ground crater palette (3 dark colours, ΔV >= 0.25 vs grass/sand/dirt/tarmac).
export const CRATER_PIT = 0x0b090e; // V = 0.055 — deep black-charcoal blast pit
export const CRATER_SOOT = 0x1c1416; // V = 0.110 — scorched soot basin & ragged rim

// Stage 2 water aftermath & splash palette (matches assets/palettes/classic_s2.json sea + steel debris).
export const OUTLINE_DARK = 0x0b0d1a; // shared selective shadow outline
export const SEA_MID = 0x1f4aa8; // deep azure column base
export const SEA_LIT = 0x3f7ad8; // lit wave body
export const SEA_SPRAY = 0x63a0e8; // bright water spray
export const SEA_FOAM = 0xbfe3f5; // luminous surf foam
export const SEA_WHITE = 0xffffff; // crisp splash crest

// Debris material ramps from assets/palettes/units.json (steel, olive, dark_metal, livery_red).
export const DEB_STEEL_DARK = 0x38445a;
export const DEB_STEEL_MID = 0x62728a;
export const DEB_STEEL_LIT = 0x93a4b8;
export const DEB_STEEL_HI = 0xd0dce8;
export const DEB_OLIVE_DARK = 0x34421e;
export const DEB_OLIVE_MID = 0x52642c;
export const DEB_OLIVE_LIT = 0x7a8c40;
export const DEB_DARK_MID = 0x22262e;
export const DEB_DARK_LIT = 0x5a6270;
export const DEB_RED_MID = 0xb8202a;
export const DEB_RED_LIT = 0xe2483a;

// Electric Aqua-Cyan spread bolt palette (high contrast across grass, sand, tarmac, blue sea, dark teal-navy sea).
// Rich saturated turquoise body with tight hot nose-core and crisp dark selective shadow rim.
export const SPREAD_RIM = OUTLINE_DARK; // #0b0d1a — crisp lower-right selective outline
export const SPREAD_DEEP = 0x00445e; // deep shadow teal (upper-left crisp border & tapered tail)
export const SPREAD_MID = 0x0096a8; // rich saturated turquoise body shadow
export const SPREAD_BODY = 0x08e8dc; // vivid electric aqua body (pops on dark teal-navy #0c2a4a-#1a4a6a & bright sand)
export const SPREAD_HOT = 0x8efcf4; // tight hot aqua rim around the small incandescent core
export const SPREAD_WHITE = 0xffffff; // compact pure white-hot nose-core streak

// Overpressure hot-gold spread variant (`ham2_spread_overpressure`).
export const SPREAD_HOT_DEEP = 0x8a4808;
export const SPREAD_HOT_MID = 0xe89614;
export const SPREAD_HOT_BODY = 0xffdc38;
export const SPREAD_HOT_CREAM = 0xfff7c4;

// ─────────────────────────────────────────────────────────────────────────────
// Low-level flat-shaded pixel helpers (no noise, no dither, crisp pixel clusters)
// ─────────────────────────────────────────────────────────────────────────────

export function fillEllipse(
  px: Px2x,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  hex: number,
  emissiveAlpha = 0,
): void {
  if (rx <= 0.25 || ry <= 0.25) return;
  const x0 = Math.max(0, Math.floor(cx - rx - 0.5));
  const x1 = Math.min(px.w - 1, Math.ceil(cx + rx + 0.5));
  const y0 = Math.max(0, Math.floor(cy - ry - 0.5));
  const y1 = Math.min(px.h - 1, Math.ceil(cy + ry + 0.5));
  const invRx2 = 1 / (rx * rx);
  const invRy2 = 1 / (ry * ry);
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - cy;
    const dyTerm = dy * dy * invRy2;
    if (dyTerm > 1) continue;
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      if (dx * dx * invRx2 + dyTerm <= 1) {
        px.set(x, y, hex, 255);
        if (emissiveAlpha > 0) px.setEmissive(x, y, hex, emissiveAlpha);
      }
    }
  }
}

/** Paint a tapered angled flame tongue (thick rounded base tapering to a crisp licking tip). */
export function fillFlameTongue(
  px: Px2x,
  x0: number,
  y0: number,
  angle: number,
  len: number,
  baseR: number,
  hex: number,
  emissiveAlpha = 0,
): void {
  const steps = Math.max(4, Math.ceil(len * 1.4));
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = Math.max(0.65, baseR * Math.pow(1 - t * 0.84, 0.78));
    fillEllipse(px, x0 + dx * len * t, y0 + dy * len * t, r, r, hex, emissiveAlpha);
  }
}

/**
 * Paint a hand-shaped organic puff cluster (main disc + 2-3 offset shoulder bumps)
 * so every fireball/smoke lobe looks lumpy and hand-drawn instead of a sterile circle.
 */
export function fillPuff(
  px: Px2x,
  cx: number,
  cy: number,
  r: number,
  hex: number,
  angleSeed: number,
  emissiveAlpha = 0,
): void {
  if (r <= 0.4) return;
  fillEllipse(px, cx, cy, r, r, hex, emissiveAlpha);
  if (r >= 2.0) {
    const b1a = angleSeed;
    const b2a = angleSeed + 2.25;
    const b3a = angleSeed + 4.15;
    fillEllipse(px, cx + Math.cos(b1a) * (r * 0.36), cy + Math.sin(b1a) * (r * 0.36), r * 0.68, r * 0.65, hex, emissiveAlpha);
    fillEllipse(px, cx + Math.cos(b2a) * (r * 0.33), cy + Math.sin(b2a) * (r * 0.33), r * 0.62, r * 0.6, hex, emissiveAlpha);
    if (r >= 4.0) {
      fillEllipse(px, cx + Math.cos(b3a) * (r * 0.32), cy + Math.sin(b3a) * (r * 0.32), r * 0.58, r * 0.56, hex, emissiveAlpha);
    }
  }
}

/** Add a crisp 1 px selective silhouette edge around opaque pixels (shadow side darker, lit side warmer). */
export function applySelectiveRim(px: Px2x, shadowHex: number, litHex: number, skipTopRows = 0, skipBottomRows = 0): void {
  const w = px.w;
  const h = px.h;
  const alphaSnap = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) alphaSnap[i] = px.rgba[i * 4 + 3] ?? 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (alphaSnap[idx] === 0) continue;
      const nUp = y > 0 && alphaSnap[(y - 1) * w + x]! > 0;
      const nDn = y + 1 < h && alphaSnap[(y + 1) * w + x]! > 0;
      const nLt = x > 0 && alphaSnap[y * w + (x - 1)]! > 0;
      const nRt = x + 1 < w && alphaSnap[y * w + (x + 1)]! > 0;
      if (nUp && nDn && nLt && nRt) continue;
      if (skipTopRows > 0 && y < skipTopRows && !nUp && nLt && nRt) continue;
      if (skipBottomRows > 0 && y >= h - skipBottomRows && !nDn && nLt && nRt) continue;
      const isShadowEdge = !nDn || !nRt;
      px.set(x, y, isShadowEdge ? shadowHex : litHex, 255);
    }
  }
}

/** Remove isolated 1 px orphan pixels (0 cardinal opaque neighbours) for crisp clusters. */
export function pruneOrphans(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const snap = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) snap[i] = px.rgba[i * 4 + 3] ?? 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (snap[idx] === 0) continue;
      let n = 0;
      if (x > 0 && snap[idx - 1]! > 0) n++;
      if (x + 1 < w && snap[idx + 1]! > 0) n++;
      if (y > 0 && snap[idx - w]! > 0) n++;
      if (y + 1 < h && snap[idx + w]! > 0) n++;
      if (n === 0) {
        const o = idx * 4;
        px.rgba[o] = 0;
        px.rgba[o + 1] = 0;
        px.rgba[o + 2] = 0;
        px.rgba[o + 3] = 0;
      }
    }
  }
}

export function bake1x(
  out: Map<string, BakedSprite2x>,
  id: V8FxSpriteId,
  w: number,
  h: number,
  layer: RenderLayerId,
  paint: (px: Px2x) => void,
  anchorX = 0.5,
  anchorY = 0.5,
): void {
  const px = new Px2x(w, h);
  paint(px);
  out.set(id, px.finalize(id, layer, anchorX, anchorY, 1));
}
