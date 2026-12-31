import { NB3_EXP_PALETTE, decodeNb3VfxFrame, type Nb3VfxFrameId } from '../nb3ExplosionsData';
import { decodePlDecal, PL_DECALS, type PlDecalId } from '../plDecalsData';
import type { Px2x, BakedSprite2x } from '../px2x';
import {
  V8_EXP_SM_IDS,
  V8_EXP_MD_IDS,
  V8_EXP_LG_IDS,
  V8_CRATER_IDS,
  V8_WATER_SLICK_IDS,
  V8_FIRE_IDS,
  V8_SMOKE_SM_IDS,
  V8_SMOKE_LG_IDS,
  V8_ENEMY_MUZZLE_SM_IDS,
  V8_ENEMY_MUZZLE_LG_IDS,
  V8_HIT_FLASH_IDS,
  V8_DEBRIS_PLATE_IDS,
  V8_DEBRIS_GIRDER_IDS,
  V8_DEBRIS_SHARD_IDS,
  V8_DEBRIS_CAP_IDS,
  V8_SHOCKWAVE_IDS,
  V8_WATER_SPLASH_SM_IDS,
  V8_WATER_SPLASH_LG_IDS,
  V8_WATER_RIPPLE_IDS,
  V8_BOW_WAKE_IDS,
  V8_PICKUP_BACK_ID,
  V8_PICKUP_RING_IDS,
  V8_STERN_WAKE_IDS,
  V8_WING_POD_IDS,
  V8_AFTERBURNER_IDS,
  V8_STEAM_JET_IDS,
  V8_ORDNANCE_IDS,
  V8_WINGMAN_SHOT_IDS,
} from './ids';
import {
  FLAME_RIM,
  FLAME_DEEP,
  FLAME_RED,
  FLAME_VERMILION,
  FLAME_ORANGE,
  FLAME_YELLOW,
  FLAME_CREAM,
  FLAME_WHITE,
  EXP_WHITE,
  EXP_CREAM,
  EXP_YELLOW,
  EXP_ORANGE,
  EXP_RED,
  EXP_CRIMSON,
  EXP_ASH,
  EXP_SMOKE,
  EXP_DARK,
  OUTLINE_DARK,
  SEA_MID,
  SEA_LIT,
  SEA_SPRAY,
  SEA_FOAM,
  SEA_WHITE,
  DEB_STEEL_DARK,
  DEB_STEEL_MID,
  DEB_STEEL_LIT,
  DEB_STEEL_HI,
  DEB_OLIVE_DARK,
  DEB_OLIVE_MID,
  DEB_OLIVE_LIT,
  DEB_DARK_MID,
  DEB_DARK_LIT,
  DEB_RED_MID,
  DEB_RED_LIT,
  SPREAD_DEEP,
  SPREAD_MID,
  SPREAD_BODY,
  SPREAD_HOT,
  SPREAD_WHITE,
  fillEllipse,
  fillFlameTongue,
  fillPuff,
  applySelectiveRim,
  pruneOrphans,
  bake1x,
} from './shared';

// ─────────────────────────────────────────────────────────────────────────────
// 2. Native-Size Multi-Stage Explosions (24×24 8f, 44×44 10f, 72×72 12f)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Blit a committed 1× Nano Banana 3 palette-locked explosion or smoke frame (`nb3ExplosionsData.ts`)
 * onto `px`, synthesizing the matching additive bloom emissive mask on ignition flash frames
 * (`sm`: f0..1, `md`: f0..2, `lg`: f0..2; `flashTier === 0` leaves late smoke & puffs matte).
 */
function paintNb3VfxFrame1x(
  px: Px2x,
  id: Nb3VfxFrameId,
  flashTier: 0 | 1 | 2 | 3 = 0,
): void {
  const indices = decodeNb3VfxFrame(id);
  const w = px.w;
  const h = px.h;

  // Additive radial outer bloom on flash frames (f0 intense starburst, f1 fiery burst, f2 warm glow)
  if (flashTier > 0) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = w * 0.46;
    const bloomR = maxR * (flashTier === 1 ? 0.88 : flashTier === 2 ? 0.92 : 0.78);
    const peakBloom = flashTier === 1 ? 155 : flashTier === 2 ? 110 : 68;
    const bloomCol = flashTier <= 2 ? EXP_YELLOW : EXP_ORANGE;
    for (let y = 0; y < h; y++) {
      const dy = y + 0.5 - cy;
      for (let x = 0; x < w; x++) {
        const dx = x + 0.5 - cx;
        const d = Math.hypot(dx, dy);
        if (d <= bloomR) {
          const a = Math.round((1 - d / bloomR) * peakBloom);
          if (a > 12) px.setEmissive(x, y, bloomCol, a);
        }
      }
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = indices[y * w + x]!;
      if (idx === 0) continue;
      const hex = NB3_EXP_PALETTE[idx]!;
      px.set(x, y, hex, 255);
      if (flashTier > 0) {
        if (idx === 1) {
          // EXP_WHITE incandescent blast core
          px.setEmissive(x, y, EXP_WHITE, 255);
        } else if (idx === 2) {
          // EXP_CREAM inner flash corona
          px.setEmissive(x, y, EXP_CREAM, flashTier === 1 ? 245 : flashTier === 2 ? 230 : 185);
        } else if (idx === 3) {
          // EXP_YELLOW solar fireball crest
          px.setEmissive(x, y, EXP_YELLOW, flashTier === 1 ? 215 : flashTier === 2 ? 175 : 120);
        } else if (idx === 4 && flashTier === 1) {
          // EXP_ORANGE shock spikes on f0
          px.setEmissive(x, y, EXP_ORANGE, 95);
        }
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Stage 2 Ground Aftermath — Opaque Craters (12/20/28/40) & Water Oil Slicks
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Blit a committed W3C PixelLab native-1× decal (`plDecalsData.ts`): opaque 3-tone scorched craters (pit `#0b090e`,
 * soot `#1c1416`, crimson-rust lip `#3b1812`; ΔV >= 0.25 vs grass/sand/tarmac) and translucent oil slicks with foam
 * ripples and charred floating wreckage.
 */
function paintPlDecal1x(px: Px2x, id: PlDecalId): void {
  const d = PL_DECALS[id];
  const rgba = decodePlDecal(id);
  for (let y = 0; y < d.h; y++) {
    for (let x = 0; x < d.w; x++) {
      const o = (y * d.w + x) * 4;
      const a = rgba[o + 3]!;
      if (a) px.set(x, y, (rgba[o]! << 16) | (rgba[o + 1]! << 8) | rgba[o + 2]!, a);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. 4-Frame Burning Fire (12×14) & 4-Frame Pixel-Art Smoke Puffs (12×12, 20×20)
// ─────────────────────────────────────────────────────────────────────────────

/** Paint one of 4 looping pixel-art wreck/crater/damage fire frames (`12×14`, anchor `[0.5, 0.85]`). */
function paintV8Fire1x(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const baseY = h - 3;
  const ph = (frame / 4) * Math.PI * 2;

  const swayMain = Math.sin(ph) * 1.4;
  const swayLeft = Math.cos(ph + 0.6) * 1.1;
  const swayRight = Math.sin(ph + 1.8) * 1.0;

  // Outer crimson-red base & 3 licking flame tongues
  fillEllipse(px, cx, baseY, 4.1, 2.7, FLAME_RED);
  fillFlameTongue(px, cx - 2.1, baseY - 0.5, -Math.PI * 0.56 + swayLeft * 0.14, 5.2 + Math.sin(ph) * 0.9, 1.9, FLAME_RED);
  fillFlameTongue(px, cx + 2.1, baseY - 0.5, -Math.PI * 0.44 + swayRight * 0.14, 4.8 + Math.cos(ph) * 0.8, 1.8, FLAME_RED);
  fillFlameTongue(px, cx + swayMain * 0.25, baseY - 1.0, -Math.PI * 0.5 + swayMain * 0.15, 7.8 + Math.sin(ph * 1.0) * 1.1, 2.6, FLAME_RED);

  // Mid orange-vermilion body
  fillEllipse(px, cx, baseY - 0.4, 3.3, 2.3, FLAME_VERMILION);
  fillFlameTongue(px, cx + swayMain * 0.22, baseY - 1.0, -Math.PI * 0.5 + swayMain * 0.14, 6.2 + Math.sin(ph) * 0.9, 2.1, FLAME_ORANGE);
  fillFlameTongue(px, cx - 1.6, baseY - 0.6, -Math.PI * 0.55 + swayLeft * 0.12, 3.6, 1.3, FLAME_ORANGE);
  fillFlameTongue(px, cx + 1.6, baseY - 0.6, -Math.PI * 0.45 + swayRight * 0.12, 3.4, 1.2, FLAME_ORANGE);

  // Bright solar yellow & white-cream core (with additive emissive)
  fillEllipse(px, cx - 0.1, baseY - 0.7, 2.4, 2.1, FLAME_YELLOW, 150);
  fillFlameTongue(px, cx + swayMain * 0.16, baseY - 1.1, -Math.PI * 0.5 + swayMain * 0.1, 3.9, 1.4, FLAME_YELLOW, 145);
  fillEllipse(px, cx - 0.1, baseY - 0.6, 1.45, 1.5, FLAME_CREAM, 215);
  fillEllipse(px, cx, baseY - 0.4, 0.9, 0.95, FLAME_WHITE, 250);

  applySelectiveRim(px, FLAME_RIM, FLAME_DEEP);

  // Detached rising glowing ember lick on top (loops cleanly across 4 frames)
  const sparkX = Math.round(cx + Math.sin(ph + 0.9) * 2.1);
  const sparkY = Math.max(1, Math.round(2.5 - (frame % 2) * 1.1));
  if (sparkX >= 1 && sparkX < w - 1 && sparkY >= 1 && sparkY < h - 1) {
    px.set(sparkX, sparkY, FLAME_YELLOW, 255);
    px.set(sparkX, sparkY + 1, FLAME_ORANGE, 255);
    px.setEmissive(sparkX, sparkY, FLAME_YELLOW, 200);
  }
  pruneOrphans(px);
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Sprite-Based Small FX: Enemy Muzzles, Streak Sparks, Debris, Shockwave, Water
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Paint 3-frame directional enemy muzzle flash (`10×12` small or `16×20` large, anchor `[0.5, 0.85]`).
 * Authored pointing UP (`-Y`) so `rotation = Math.atan2(dirY, dirX) + Math.PI / 2` aligns to shot direction.
 * Strictly warm amber-gold/orange/white (ZERO magenta so it never imitates enemy bullets).
 */
function paintV8EnemyMuzzle1x(px: Px2x, frame: number, large: boolean): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const baseY = h - 2.2;
  const scale = large ? 1.0 : 0.62;

  if (frame === 0) {
    // Frame 0: intense blazing starburst + short forward cone
    fillEllipse(px, cx, baseY - 2.2 * scale, 4.6 * scale, 3.8 * scale, FLAME_ORANGE, 180);
    fillFlameTongue(px, cx, baseY - 1.5 * scale, -Math.PI * 0.5, 11 * scale, 2.8 * scale, FLAME_ORANGE, 175);
    fillFlameTongue(px, cx, baseY - 1.5 * scale, -Math.PI * 0.78, 6.2 * scale, 1.8 * scale, FLAME_ORANGE, 140);
    fillFlameTongue(px, cx, baseY - 1.5 * scale, -Math.PI * 0.22, 6.2 * scale, 1.8 * scale, FLAME_ORANGE, 140);
    fillFlameTongue(px, cx, baseY - 1.5 * scale, -Math.PI * 0.5, 8.2 * scale, 2.0 * scale, FLAME_YELLOW, 220);
    fillEllipse(px, cx, baseY - 2.0 * scale, 3.0 * scale, 2.6 * scale, FLAME_CREAM, 245);
    fillEllipse(px, cx, baseY - 1.8 * scale, 1.8 * scale, 1.7 * scale, FLAME_WHITE, 255);
  } else if (frame === 1) {
    // Frame 1: elongated arcade trident flash with twin side blast ears
    fillFlameTongue(px, cx, baseY - 1.0 * scale, -Math.PI * 0.5, 14.5 * scale, 2.9 * scale, FLAME_RED);
    fillFlameTongue(px, cx - 1.4 * scale, baseY - 1.5 * scale, -Math.PI * 0.84, 6.8 * scale, 1.8 * scale, FLAME_RED);
    fillFlameTongue(px, cx + 1.4 * scale, baseY - 1.5 * scale, -Math.PI * 0.16, 6.8 * scale, 1.8 * scale, FLAME_RED);
    fillFlameTongue(px, cx, baseY - 1.2 * scale, -Math.PI * 0.5, 11.8 * scale, 2.2 * scale, FLAME_ORANGE, 130);
    fillFlameTongue(px, cx, baseY - 1.4 * scale, -Math.PI * 0.5, 8.5 * scale, 1.6 * scale, FLAME_YELLOW, 200);
    fillEllipse(px, cx, baseY - 2.4 * scale, 1.9 * scale, 2.4 * scale, FLAME_CREAM, 235);
    fillEllipse(px, cx, baseY - 2.0 * scale, 1.0 * scale, 1.2 * scale, FLAME_WHITE, 250);
  } else {
    // Frame 2: tapering hot ember tail (keep bright inner streak crisp on small size)
    fillFlameTongue(px, cx, baseY - 2.2 * scale, -Math.PI * 0.5, 10.5 * scale, Math.max(1.6, 2.2 * scale), FLAME_RED);
    fillFlameTongue(px, cx, baseY - 2.5 * scale, -Math.PI * 0.5, 7.2 * scale, Math.max(1.2, 1.5 * scale), FLAME_ORANGE, 100);
    applySelectiveRim(px, FLAME_RIM, FLAME_DEEP);
    fillEllipse(px, cx, baseY - 3.6 * scale, Math.max(0.85, 1.1 * scale), Math.max(1.2, 1.6 * scale), FLAME_YELLOW, 165);
    pruneOrphans(px);
    return;
  }
  applySelectiveRim(px, FLAME_RIM, FLAME_DEEP);
  pruneOrphans(px);
}

/** Paint a short neutral white-core tintable directional spark streak (`3×7` or `3×11`) so `s.tint = sp.color` yields true cyan/emerald/cobalt/ice/amber hues. */
function paintV8SparkStreak1x(px: Px2x): void {
  const h = px.h;
  const SPARK_WHITE = 0xffffff;
  const SPARK_HI = 0xe8e8e8;
  const SPARK_MID = 0xbcbcbc;
  const SPARK_TAIL = 0x7c7c7c;
  px.set(1, 0, SPARK_WHITE, 255);
  px.setEmissive(1, 0, SPARK_WHITE, 255);
  for (let y = 1; y < h; y++) {
    const t = y / (h - 1);
    const coreCol = t < 0.42 ? SPARK_WHITE : t < 0.72 ? SPARK_HI : t < 0.9 ? SPARK_MID : SPARK_TAIL;
    const wingCol = t < 0.45 ? SPARK_HI : t < 0.78 ? SPARK_MID : SPARK_TAIL;
    px.set(1, y, coreCol, 255);
    if (t < 0.65) px.setEmissive(1, y, coreCol, Math.round((1 - t) * 235));
    if (y >= 1 && y < h - 1) {
      px.set(0, y, wingCol, 240);
      px.set(2, y, t > 0.55 ? SPARK_TAIL : wingCol, 240);
    }
  }
}

/** Paint a crisp 3-frame asymmetric warm impact hit-flash (`12×12`, replaces cyan asterisk, never bullet-shaped). */
function paintV8HitFlash1x(px: Px2x, frame: number): void {
  const cx = 6;
  const cy = 6;
  if (frame === 0) {
    // Sharp diagonal cross-slash + bright core
    const dirs: readonly (readonly [number, number, number])[] = [
      [-2.35, 5.2, 1.3],
      [-0.75, 4.6, 1.1],
      [0.82, 5.0, 1.2],
      [2.42, 4.4, 1.1],
    ];
    for (const [a, len, r] of dirs) fillFlameTongue(px, cx, cy, a, len, r, FLAME_ORANGE, 170);
    for (const [a, len, r] of dirs) fillFlameTongue(px, cx, cy, a, len * 0.72, r * 0.75, FLAME_YELLOW, 225);
    fillEllipse(px, cx, cy, 2.2, 2.2, FLAME_WHITE, 255);
  } else if (frame === 1) {
    const dirs: readonly (readonly [number, number, number])[] = [
      [-2.35, 4.2, 1.0],
      [-0.75, 3.8, 0.9],
      [0.82, 4.0, 1.0],
      [2.42, 3.6, 0.9],
    ];
    for (const [a, len, r] of dirs) fillFlameTongue(px, cx, cy, a, len, r, FLAME_RED);
    for (const [a, len, r] of dirs) fillFlameTongue(px, cx, cy, a, len * 0.65, r * 0.7, FLAME_YELLOW, 180);
    fillEllipse(px, cx, cy, 1.5, 1.5, FLAME_CREAM, 220);
  } else {
    // 4 tiny flying outer amber sparks (hollow center)
    const pts: readonly (readonly [number, number])[] = [
      [2, 2],
      [9, 3],
      [3, 9],
      [9, 9],
    ];
    for (const [x, y] of pts) {
      const ix = x < 6 ? 1 : -1;
      px.set(x, y, FLAME_RED, 255);
      px.set(x + ix, y, FLAME_ORANGE, 255);
      px.set(x + ix, y + (y < 6 ? 1 : -1), FLAME_YELLOW, 255);
    }
  }
  pruneOrphans(px);
}

/**
 * Paint 4 tumbling frames of one of 4 distinct debris shard types (`10×10`, top-left light consistent per frame!).
 * Types: `plate` (bent armor plate), `girder` (steel strut), `shard` (painted fuselage splinter), `cap` (turret hatch/panel).
 */
function paintV8Debris1x(px: Px2x, kind: 'plate' | 'girder' | 'shard' | 'cap', frame: number): void {
  const cx = 5;
  const cy = 5;
  const ang = (frame / 4) * Math.PI; // 0°, 45°, 90°, 135° tumble

  if (kind === 'plate') {
    // Tumbling bent steel armor plate: foreshortens cleanly across frames 0..3
    const ry = frame === 0 ? 3.2 : frame === 1 ? 2.2 : frame === 2 ? 1.2 : 2.4;
    const rx = 3.8;
    const ca = Math.cos(ang * 0.65);
    const sa = Math.sin(ang * 0.65);
    for (let y = 1; y < 9; y++) {
      for (let x = 1; x < 9; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const lx = dx * ca + dy * sa;
        const ly = -dx * sa + dy * ca;
        if (Math.abs(lx) <= rx && Math.abs(ly) <= ry) {
          const lit = dx + dy < -0.5;
          const glint = frame === 2 && Math.abs(lx) < 2.2;
          px.set(x, y, glint ? DEB_STEEL_HI : lit ? DEB_STEEL_LIT : DEB_STEEL_MID, 255);
        }
      }
    }
    applySelectiveRim(px, OUTLINE_DARK, DEB_STEEL_DARK);
  } else if (kind === 'girder') {
    // Structural steel I-beam rotating through 4 crisp angles (3–4 px thick with bright top flange)
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    for (let y = 1; y < 9; y++) {
      for (let x = 1; x < 9; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const lx = dx * ca + dy * sa;
        const ly = -dx * sa + dy * ca;
        if (Math.abs(lx) <= 4.1 && Math.abs(ly) <= 1.75) {
          const lit = dx + dy < 0.2;
          px.set(x, y, Math.abs(ly) < 0.7 ? (lit ? DEB_STEEL_HI : DEB_STEEL_LIT) : lit ? DEB_STEEL_LIT : DEB_STEEL_MID, 255);
        }
      }
    }
    applySelectiveRim(px, OUTLINE_DARK, DEB_STEEL_LIT);
  } else if (kind === 'shard') {
    // Jagged olive/crimson painted hull splinter tumbling
    const ca = Math.cos(ang * 1.15);
    const sa = Math.sin(ang * 1.15);
    for (let y = 1; y < 9; y++) {
      for (let x = 1; x < 9; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const lx = dx * ca + dy * sa;
        const ly = -dx * sa + dy * ca;
        // Triangular jagged shard silhouette
        if (lx >= -3.6 && lx <= 3.6 && Math.abs(ly) <= (3.6 - lx) * 0.48 + 0.5) {
          const lit = dx + dy < -0.3;
          const stripe = lx < -1.2;
          px.set(
            x,
            y,
            stripe ? (lit ? DEB_RED_LIT : DEB_RED_MID) : lit ? DEB_OLIVE_LIT : DEB_OLIVE_MID,
            255,
          );
        }
      }
    }
    applySelectiveRim(px, OUTLINE_DARK, DEB_OLIVE_DARK);
  } else {
    // Broken turret hatch / wheel cap flipping front -> 3/4 -> thin edge -> shadowed underside
    const rx = frame === 2 ? 2.0 : frame === 1 || frame === 3 ? 2.8 : 3.5;
    const ry = 3.5;
    for (let y = 1; y < 9; y++) {
      for (let x = 1; x < 9; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1) {
          const lit = dx + dy < -0.4;
          const col =
            frame === 3
              ? lit
                ? DEB_DARK_LIT
                : DEB_DARK_MID
              : frame === 2
                ? lit
                  ? DEB_STEEL_HI
                  : DEB_STEEL_MID
                : lit
                  ? DEB_STEEL_LIT
                  : DEB_STEEL_MID;
          px.set(x, y, col, 255);
        }
      }
    }
    if (frame === 0) px.set(5, 5, DEB_DARK_MID, 255); // hatch bolt center
    applySelectiveRim(px, OUTLINE_DARK, frame === 2 ? DEB_STEEL_HI : DEB_DARK_MID);
  }
  pruneOrphans(px);
}

/**
 * Paint 5-frame expanding ground/heavy-kill shockwave ring (`64×64`, 2 ticks/frame = 10 ticks).
 * Pass 2: clean ground-perspective blast ellipse (no hexagonal wobble!), bold fiery leading ring +
 * dark shadow rim so late dust/ember arcs remain crisp over bright sand and grass alike.
 */
function paintV8Shockwave1x(px: Px2x, frame: number): void {
  const size = px.w;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const radii = [12, 18.5, 24, 27.5, 29.8] as const;
  const widths = [3.6, 3.2, 2.6, 2.0, 1.5] as const;
  const rMid = radii[frame]!;
  const halfW = widths[frame]!;
  const aspectY = 0.86; // subtle top-down ground perspective

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - cx;
      const dy = (y + 0.5 - cy) / aspectY;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      // Subtle organic tremor (no regular polygon ridges)
      const wobble = 0.45 * Math.sin(ang * 3 + frame * 1.1) + 0.35 * Math.cos(ang * 7 - frame * 0.8);
      const delta = d - (rMid + wobble);
      if (Math.abs(delta) > halfW) continue;

      // Later frames break cleanly into chunky directional shockwave arcs
      if (frame === 3 && Math.sin(ang * 3 + 0.8) < -0.52) continue;
      if (frame === 4 && Math.sin(ang * 4 - 0.4) < -0.05) continue;

      const inner = delta < -halfW * 0.28;
      const outer = delta > halfW * 0.42;
      const center = Math.abs(delta) <= halfW * 0.38;
      if (frame === 0) {
        const col = center ? EXP_WHITE : inner ? EXP_YELLOW : outer ? EXP_RED : EXP_ORANGE;
        px.set(x, y, col, 255);
        px.setEmissive(x, y, col, center ? 235 : 155);
      } else if (frame === 1) {
        const col = center ? EXP_CREAM : inner ? EXP_ORANGE : outer ? EXP_CRIMSON : EXP_YELLOW;
        px.set(x, y, col, 250);
        px.setEmissive(x, y, col, center ? 165 : 95);
      } else if (frame === 2) {
        const col = center ? EXP_YELLOW : outer ? EXP_CRIMSON : EXP_ORANGE;
        px.set(x, y, col, 235);
      } else if (frame === 3) {
        const col = center ? EXP_ORANGE : outer ? EXP_DARK : EXP_ASH;
        px.set(x, y, col, 215);
      } else {
        const col = center ? EXP_ASH : outer ? EXP_DARK : EXP_SMOKE;
        px.set(x, y, col, 180);
      }
    }
  }
  pruneOrphans(px);
}

/** Paint 4-frame compact water splash for shots/hits over water (`14×14`, anchor `[0.5, 0.75]`). */
function paintV8WaterSplashSm1x(px: Px2x, frame: number): void {
  const cx = 7;
  const baseY = 10;
  const rise = [3.5, 6.2, 7.2, 5.5][frame]!;
  const spread = [2.2, 3.6, 4.8, 5.4][frame]!;

  // Base foam ring
  if (frame <= 2) {
    fillEllipse(px, cx, baseY, spread, 1.7, SEA_SPRAY);
    fillEllipse(px, cx, baseY - 0.3, spread * 0.68, 1.1, SEA_FOAM);
  }
  // Rising water jet & droplets
  if (frame <= 1) {
    fillFlameTongue(px, cx, baseY, -Math.PI * 0.5, rise, 2.0 - frame * 0.3, SEA_SPRAY);
    fillFlameTongue(px, cx, baseY - 0.5, -Math.PI * 0.5, rise * 0.8, 1.3, SEA_FOAM);
    fillEllipse(px, cx, baseY - rise * 0.72, 1.3, 1.3, SEA_WHITE);
  }
  // Side spray arcs
  if (frame >= 1) {
    const dropY = baseY - rise + (frame === 3 ? 2.5 : 0);
    const lx = Math.max(1, Math.round(cx - spread * 0.85));
    const rx = Math.min(12, Math.round(cx + spread * 0.85));
    const dy = Math.max(1, Math.round(dropY));
    px.set(lx, dy, SEA_FOAM, 255);
    px.set(lx, dy + 1, SEA_SPRAY, 235);
    px.set(rx, dy, SEA_WHITE, 255);
    px.set(rx, dy + 1, SEA_SPRAY, 235);
    if (frame === 2) {
      px.set(cx, Math.max(1, dy - 1), SEA_WHITE, 255);
      px.set(cx, Math.max(2, dy), SEA_FOAM, 255);
    }
  }
  pruneOrphans(px);
}

/**
 * Paint 6-frame dramatic flaring fountain water geyser for kills over water (`28×36`, anchor `[0.5, 0.85]`).
 * Pass 2: broad Toaplan multi-plume sea eruption flaring into twin/triple spray arcs (zero lollipop silhouette!).
 */
function paintV8WaterSplashLg1x(px: Px2x, frame: number): void {
  const cx = 14;
  const baseY = 30;
  const colH = [10, 18, 23, 25, 21, 13][frame]!;
  const ringR = [6.2, 8.8, 10.8, 12.2, 12.8, 13.0][frame]!;

  // 1. Broad turbulent foaming base collar
  if (frame <= 4) {
    fillEllipse(px, cx, baseY + 0.5, ringR, 3.8, SEA_MID);
    fillEllipse(px, cx, baseY - 0.3, ringR * 0.88, 2.9, SEA_LIT);
    fillEllipse(px, cx - 0.4, baseY - 0.8, ringR * 0.72, 2.2, SEA_SPRAY);
    fillEllipse(px, cx - 0.6, baseY - 1.1, ringR * 0.48, 1.5, SEA_FOAM);
  }

  // 2. Cohesive erupting sea wall flaring into asymmetric spray crests (Pass 3: no thin trident gaps!)
  if (frame <= 4) {
    // Central turbulent boiling body connecting the lower 65% of the fountain
    const coreH = colH * 0.68;
    const coreSteps = Math.max(5, Math.ceil(coreH * 0.7));
    for (let i = 0; i <= coreSteps; i++) {
      const t = i / coreSteps;
      const y = baseY - 1 - t * coreH;
      const w = (5.4 - frame * 0.35) * (1 - t * 0.18);
      fillEllipse(px, cx + 0.4, y, w, 2.2, SEA_MID);
      fillEllipse(px, cx, y - 0.2, w * 0.86, 1.9, SEA_LIT);
      fillEllipse(px, cx - 0.4, y - 0.3, w * 0.66, 1.6, SEA_SPRAY);
      if (t > 0.2) fillEllipse(px, cx - 0.6, y - 0.4, w * 0.45, 1.3, SEA_FOAM);
    }
    const jets: readonly (readonly [number, number, number, number])[] = [
      [0, -Math.PI * 0.5, colH, 3.6 - frame * 0.25],
      [-2.4, -Math.PI * 0.58 - frame * 0.03, colH * 0.86, 2.8 - frame * 0.2],
      [2.4, -Math.PI * 0.42 + frame * 0.03, colH * 0.88, 2.8 - frame * 0.2],
    ];
    for (const [ox, ang, len, baseR] of jets) {
      const steps = Math.max(6, Math.ceil(len));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const flare = t > 0.55 ? 1 + (t - 0.55) * 0.85 : 1 - t * 0.2;
        const jx = cx + ox + Math.cos(ang) * len * t + (ox !== 0 ? Math.sign(ox) * t * t * (2.6 + frame * 0.7) : 0);
        const jy = baseY - 1 + Math.sin(ang) * len * t + t * t * (frame >= 3 ? (frame - 2) * 2.5 : 0);
        const r = Math.max(1.1, baseR * flare);
        fillEllipse(px, jx + 0.5, jy + 0.3, r, r * 0.92, SEA_MID);
        fillEllipse(px, jx, jy, r * 0.84, r * 0.8, SEA_LIT);
        fillEllipse(px, jx - 0.4, jy - 0.2, r * 0.65, r * 0.62, SEA_SPRAY);
        if (t > 0.28) fillEllipse(px, jx - 0.5, jy - 0.3, r * 0.48, r * 0.45, SEA_FOAM);
        if (t > 0.58 && frame <= 3) fillEllipse(px, jx - 0.4, jy - 0.4, r * 0.34, r * 0.32, SEA_WHITE);
      }
    }
    // Wide crest spray clouds at fountain tips (asymmetrical, sculpted foam billows)
    if (frame >= 1 && frame <= 3) {
      const topY = baseY - colH;
      fillPuff(px, cx - 4.0 - frame * 0.6, topY + 3.2, 2.9, SEA_FOAM, frame * 1.1);
      fillPuff(px, cx + 4.0 + frame * 0.6, topY + 2.8, 2.8, SEA_FOAM, frame * 2.3);
      fillPuff(px, cx - 0.5, topY + 0.6, 3.3, SEA_WHITE, frame * 0.7);
    }
  }

  // 3. Ballistic falling spray curtains & splashing droplets (frames 2..5)
  if (frame >= 2) {
    const spreadF = (frame - 1) / 4;
    const drops: readonly (readonly [number, number])[] = [
      [-1, 0.75],
      [1, 0.78],
      [-0.65, 1.0],
      [0.65, 0.96],
      [-1.18, 0.48],
      [1.18, 0.52],
    ];
    for (const [side, hMul] of drops) {
      const dx = Math.round(cx + side * (5 + spreadF * 7.5));
      const dy = Math.round(baseY - colH * hMul + spreadF * spreadF * 15);
      if (dx >= 1 && dx < 26 && dy >= 1 && dy < 34) {
        px.set(dx, dy, SEA_WHITE, 255);
        px.set(dx, dy + 1, SEA_FOAM, 255);
        px.set(dx + (side < 0 ? 1 : -1), dy + 1, SEA_SPRAY, 230);
      }
    }
  }
  if (frame === 5) {
    for (let x = 2; x < 26; x++) {
      const dx = x + 0.5 - cx;
      const d = Math.abs(dx);
      if (d >= 6.5 && d <= 12.5) {
        px.set(x, baseY, d < 9.5 ? SEA_FOAM : SEA_SPRAY, 225);
        if (d < 10.5) px.set(x, baseY + 1, SEA_LIT, 195);
      }
    }
  }
  if (frame <= 4) {
    applySelectiveRim(px, SEA_MID, SEA_LIT, 2, 0);
  }
  pruneOrphans(px);
}

/** Paint 4-frame expanding pixel-art water ripple ring (`32×32`, replaces vector `g.circle()`). */
function paintV8WaterRipple1x(px: Px2x, frame: number): void {
  const s = px.w;
  const cx = s * 0.5;
  const cy = s * 0.5;
  const r = [5.5, 9.0, 12.2, 14.5][frame]!;
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      if (frame >= 2 && Math.sin(ang * 4 + frame) < -0.25) continue;
      if (Math.abs(d - r) <= (frame <= 1 ? 1.05 : 0.85)) {
        const lit = dx + dy < -2.0;
        const deep = dx + dy > 1.5;
        const col = lit ? SEA_WHITE : deep ? SEA_SPRAY : SEA_FOAM;
        px.set(x, y, col, frame === 3 ? 185 : lit ? 245 : 215);
      } else if (frame >= 1 && Math.abs(d - r * 0.58) <= 0.65 && Math.sin(ang * 3 - frame) > 0.1) {
        px.set(x, y, SEA_LIT, 175);
      }
    }
  }
  pruneOrphans(px);
}

/** Paint 2-frame crisp foaming V-shaped ship bow wake (`24×16`, bow points +y; foam arcs curl back along -y). */
function paintV8BowWake1x(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const prowY = h - 3.5;
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const x = cx + side * (1.2 + t * 9.8);
      const y = prowY - t * t * 10.5 - (frame === 1 && (i & 1) === 0 ? 0.6 : 0);
      const col = t < 0.35 ? SEA_WHITE : t < 0.72 ? SEA_FOAM : SEA_SPRAY;
      const a = t < 0.75 ? 235 : 185;
      const ix = Math.round(x);
      const iy = Math.round(y);
      px.set(ix, iy, col, a);
      if (t < 0.65) px.set(ix, iy - 1, t < 0.25 ? SEA_FOAM : SEA_SPRAY, Math.round(a * 0.85));
      if (t > 0.2 && t < 0.85 && ((i + frame) & 1) === 0) {
        px.set(ix + side, iy + 1, SEA_SPRAY, 165);
      }
    }
  }
  // White foam crest right at the cutting prow
  px.set(Math.floor(cx) - 1, Math.round(prowY), SEA_WHITE, 245);
  px.set(Math.floor(cx), Math.round(prowY), SEA_WHITE, 245);
  px.set(Math.floor(cx) - 1, Math.round(prowY) + 1, SEA_FOAM, 210);
  px.set(Math.floor(cx), Math.round(prowY) + 1, SEA_FOAM, 210);
  pruneOrphans(px);
}

/** Paint 2-frame trailing foaming ship stern wake (`20×16`, trails behind stern toward -y). */
function paintV8SternWake1x(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  for (let y = 1; y < h - 1; y++) {
    const t = 1 - y / (h - 1); // 0 at stern (bottom), 1 far behind (top)
    const hw = 2.6 + t * 5.2;
    for (let x = 0; x < w; x++) {
      const dx = Math.abs(x + 0.5 - cx);
      if (dx > hw) continue;
      const edge = dx / hw;
      const ripple = ((y + frame * 2) % 3) === 0;
      if (edge > 0.62) {
        px.set(x, y, t < 0.45 ? SEA_FOAM : SEA_SPRAY, Math.round((1 - t * 0.55) * 220));
      } else if (t < 0.35 || ripple) {
        px.set(x, y, t < 0.25 ? SEA_WHITE : SEA_FOAM, Math.round((1 - t * 0.62) * 195));
      }
    }
  }
  pruneOrphans(px);
}

/** Solid dark backing disc (`26×26`, r=11); the renderer draws it semi-transparent so pickups separate from bright terrain. */
function paintV8PickupBack1x(px: Px2x): void {
  const c = px.w * 0.5;
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      if (Math.hypot(x + 0.5 - c, y + 0.5 - c) <= 11) px.set(x, y, 0x0b0d1a, 255);
    }
  }
}

/** Bright pulsing ring (`26×26`): white-gold band breathing r=10..12 with four sparkle ticks that step around it. */
function paintV8PickupRing1x(px: Px2x, frame: number): void {
  const c = px.w * 0.5;
  const r = [10, 11, 12, 11][frame]!;
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      if (Math.abs(d - r) <= 0.75) px.set(x, y, frame === 2 ? 0xffffff : 0xfff0a0, 255);
    }
  }
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + (frame * Math.PI) / 8;
    const sx = Math.round(c - 0.5 + Math.cos(a) * r);
    const sy = Math.round(c - 0.5 + Math.sin(a) * r);
    for (const [ox, oy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const x = sx + ox;
      const y = sy + oy;
      if (x >= 0 && y >= 0 && x < px.w && y < px.h) px.set(x, y, 0xffffff, 255);
    }
  }
}

export function bakeWorldSprites1x(out: Map<string, BakedSprite2x>): void {
  // 4. Native-size NB3 16-bit explosions: small 24×24 (8f), medium 44×44 (10f), large 72×72 (12f)
  for (let f = 0; f < 8; f++) {
    const id = V8_EXP_SM_IDS[f]!;
    const flashTier = f === 0 ? 1 : f === 1 ? 2 : 0;
    bake1x(out, id, 24, 24, 'L5_ExplosionsPickups', (px) => paintNb3VfxFrame1x(px, id, flashTier));
  }
  for (let f = 0; f < 10; f++) {
    const id = V8_EXP_MD_IDS[f]!;
    const flashTier = f === 0 ? 1 : f === 1 ? 2 : f === 2 ? 3 : 0;
    bake1x(out, id, 44, 44, 'L5_ExplosionsPickups', (px) => paintNb3VfxFrame1x(px, id, flashTier));
  }
  for (let f = 0; f < 12; f++) {
    const id = V8_EXP_LG_IDS[f]!;
    const flashTier = f === 0 ? 1 : f === 1 ? 2 : f === 2 ? 3 : 0;
    bake1x(out, id, 72, 72, 'L5_ExplosionsPickups', (px) => paintNb3VfxFrame1x(px, id, flashTier));
  }

  // 5. W3C PixelLab 1× decals: opaque ground craters (12/20/28/40 px, 2 variants each) & water oil slicks (20/28/40 px)
  for (const id of [...V8_CRATER_IDS, ...V8_WATER_SLICK_IDS]) {
    const d = PL_DECALS[id];
    bake1x(out, id, d.w, d.h, 'L1_GroundFX', (px) => paintPlDecal1x(px, id));
  }

  // 6. 4-frame fire (12×14) & 4-frame NB3 pixel-art smoke puffs (12×12 small, 20×20 large)
  for (let f = 0; f < 4; f++) {
    const smId = V8_SMOKE_SM_IDS[f]!;
    const lgId = V8_SMOKE_LG_IDS[f]!;
    bake1x(out, V8_FIRE_IDS[f]!, 12, 14, 'L5_ExplosionsPickups', (px) => paintV8Fire1x(px, f), 0.5, 0.85);
    bake1x(out, smId, 12, 12, 'L1_GroundFX', (px) => paintNb3VfxFrame1x(px, smId, 0));
    bake1x(out, lgId, 20, 20, 'L1_GroundFX', (px) => paintNb3VfxFrame1x(px, lgId, 0));
  }

  // 7. Enemy muzzle flashes (3f × 2 sizes), directional streak sparks, 3f hit flash
  for (let f = 0; f < 3; f++) {
    bake1x(out, V8_ENEMY_MUZZLE_SM_IDS[f]!, 10, 12, 'L5_ExplosionsPickups', (px) => paintV8EnemyMuzzle1x(px, f, false), 0.5, 0.85);
    bake1x(out, V8_ENEMY_MUZZLE_LG_IDS[f]!, 16, 20, 'L5_ExplosionsPickups', (px) => paintV8EnemyMuzzle1x(px, f, true), 0.5, 0.85);
    bake1x(out, V8_HIT_FLASH_IDS[f]!, 12, 12, 'L5_ExplosionsPickups', (px) => paintV8HitFlash1x(px, f));
  }
  bake1x(out, 'v8_fx_spark_sm', 3, 7, 'L5_ExplosionsPickups', paintV8SparkStreak1x);
  bake1x(out, 'v8_fx_spark_lg', 3, 11, 'L5_ExplosionsPickups', paintV8SparkStreak1x);

  // 8. 4 tumbling debris shard types × 4 frames
  for (let f = 0; f < 4; f++) {
    bake1x(out, V8_DEBRIS_PLATE_IDS[f]!, 10, 10, 'L5_ExplosionsPickups', (px) => paintV8Debris1x(px, 'plate', f));
    bake1x(out, V8_DEBRIS_GIRDER_IDS[f]!, 10, 10, 'L5_ExplosionsPickups', (px) => paintV8Debris1x(px, 'girder', f));
    bake1x(out, V8_DEBRIS_SHARD_IDS[f]!, 10, 10, 'L5_ExplosionsPickups', (px) => paintV8Debris1x(px, 'shard', f));
    bake1x(out, V8_DEBRIS_CAP_IDS[f]!, 10, 10, 'L5_ExplosionsPickups', (px) => paintV8Debris1x(px, 'cap', f));
  }

  // 9. 5-frame ground/heavy shockwave ring (10 ticks @ 2t/f)
  for (let f = 0; f < 5; f++) {
    bake1x(out, V8_SHOCKWAVE_IDS[f]!, 64, 64, 'L5_ExplosionsPickups', (px) => paintV8Shockwave1x(px, f));
  }

  // 10. Water splash (4f small, 6f large) & 4f pixel water ripple
  for (let f = 0; f < 4; f++) {
    bake1x(out, V8_WATER_SPLASH_SM_IDS[f]!, 14, 14, 'L5_ExplosionsPickups', (px) => paintV8WaterSplashSm1x(px, f), 0.5, 0.75);
    bake1x(out, V8_WATER_RIPPLE_IDS[f]!, 32, 32, 'L1_GroundFX', (px) => paintV8WaterRipple1x(px, f));
  }
  for (let f = 0; f < 6; f++) {
    bake1x(out, V8_WATER_SPLASH_LG_IDS[f]!, 28, 36, 'L5_ExplosionsPickups', (px) => paintV8WaterSplashLg1x(px, f), 0.5, 0.85);
  }
  for (let f = 0; f < 2; f++) {
    bake1x(out, V8_BOW_WAKE_IDS[f]!, 24, 16, 'L1_GroundFX', (px) => paintV8BowWake1x(px, f), 0.5, 0.78);
    bake1x(out, V8_STERN_WAKE_IDS[f]!, 20, 16, 'L1_GroundFX', (px) => paintV8SternWake1x(px, f), 0.5, 0.9);
  }

  // 10b. Pickup visibility plate (dark backing disc + 4-frame pulsing ring)
  bake1x(out, V8_PICKUP_BACK_ID, 26, 26, 'L5_ExplosionsPickups', (px) => paintV8PickupBack1x(px));
  for (let f = 0; f < 4; f++) {
    bake1x(out, V8_PICKUP_RING_IDS[f]!, 26, 26, 'L5_ExplosionsPickups', (px) => paintV8PickupRing1x(px, f));
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// p1 BEGIN — v0.8 1× replacements for remaining legacy sprites (#16):
// wing_pod_lv2..6, fx_afterburner_0..2, fx_steam_jet_0..2, ordnance_*, wingman shots
// ═════════════════════════════════════════════════════════════════════════════

const P1_GOLD_DARK = 0x9c6b12;
const P1_GOLD_MID = 0xdba024;
const P1_GOLD_HI = 0xffe478;
const P1_ICE_DARK = 0x628098;
const P1_ICE_MID = 0xa8cbe0;
const P1_ICE_HI = 0xe8f6ff;
const P1_STEAM_DARK = 0x526274;
const P1_STEAM_MID = 0x7e92a6;
const P1_STEAM_LIT = 0xb2c4d4;
const P1_STEAM_HI = 0xd6e2ec; // muted cool mist (never #ffffff)

/** 1× armored wing weapon pod (`5×7` Lv2 → `7×10` Lv6, L3_AirUnits). */
function paintP1WingPod1x(px: Px2x, level: 2 | 3 | 4 | 5 | 6): void {
  const w = px.w;
  const h = px.h;
  const cx = Math.floor(w * 0.5);
  // Twin or single gun barrel tip at top
  if (level >= 5) {
    px.set(cx - 1, 0, DEB_STEEL_HI, 255);
    px.set(cx + 1, 0, DEB_STEEL_MID, 255);
    px.set(cx - 1, 1, DEB_STEEL_LIT, 255);
    px.set(cx + 1, 1, DEB_STEEL_DARK, 255);
  } else {
    px.set(cx, 0, DEB_STEEL_HI, 255);
    px.set(cx, 1, DEB_STEEL_MID, 255);
  }
  // Armored sponson housing (top-left lit, lower-right shaded)
  const bodyTop = 2;
  const bodyBot = h - 2;
  for (let y = bodyTop; y <= bodyBot; y++) {
    const taper = y === bodyTop || y === bodyBot ? 1 : 0;
    for (let x = taper; x < w - taper; x++) {
      const lit = x < cx || y === bodyTop;
      const col = lit ? (x === taper && y <= bodyTop + 2 ? DEB_STEEL_HI : DEB_STEEL_LIT) : x >= w - 1 - taper ? DEB_STEEL_DARK : DEB_STEEL_MID;
      px.set(x, y, col, 255);
    }
  }
  // Tier livery accent: neutral titanium/gold tip accents at Lv3–4, gold overdrive trim + bright intake pip at Lv5–6
  if (level >= 5) {
    for (let x = 1; x < w - 1; x++) {
      px.set(x, bodyTop + 1, x < cx ? P1_GOLD_HI : P1_GOLD_MID, 255);
      if (level === 6) px.set(x, bodyBot - 1, x < cx ? P1_GOLD_MID : P1_GOLD_DARK, 255);
    }
    px.set(cx, bodyTop + 3, level === 6 ? SPREAD_HOT : P1_GOLD_HI, 255);
  } else if (level >= 3) {
    px.set(cx, bodyTop + 1, level === 4 ? P1_GOLD_HI : DEB_STEEL_HI, 255);
    if (cx > 1) px.set(cx - 1, bodyTop + 1, P1_GOLD_MID, 255);
  }
  applySelectiveRim(px, OUTLINE_DARK, DEB_STEEL_DARK);
  pruneOrphans(px);
}

/** 1× cobalt-cyan jet/dash afterburner plume (`7×11`, anchor `[0.5, 0.0]`, L3_AirUnits, emissive). */
function paintP1Afterburner1x(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const len = [9.5, 10.6, 8.2][frame]!;
  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / len;
    if (t > 1) continue;
    const hw = (w * 0.45) * (t < 0.25 ? 0.8 + 0.2 * (t / 0.25) : Math.pow(Math.max(0, 1 - (t - 0.25) / 0.75), 0.9));
    for (let x = 0; x < w; x++) {
      const adx = Math.abs(x + 0.5 - cx);
      if (adx > hw) continue;
      const u = adx / Math.max(0.7, hw) + t * 0.75;
      if (u < 0.42) {
        px.set(x, y, SPREAD_WHITE, 255);
        px.setEmissive(x, y, SPREAD_WHITE, 235);
      } else if (u < 0.72) {
        px.set(x, y, SPREAD_HOT, 255);
        px.setEmissive(x, y, SPREAD_HOT, 165);
      } else if (u < 1.05) {
        px.set(x, y, SPREAD_BODY, 255);
        px.setEmissive(x, y, SPREAD_BODY, 80);
      } else {
        px.set(x, y, SEA_LIT, 255);
      }
    }
  }
  pruneOrphans(px);
}

/** 1× pressurized steam jet (`14×10`, L5_ExplosionsPickups, muted cool slate-mist ramp, never #ffffff). */
function paintP1SteamJet1x(px: Px2x, frame: number): void {
  const cy = px.h * 0.5;
  const lobes: readonly (readonly [number, number, number])[] =
    frame === 0
      ? [[2.5, cy, 2.0], [5.5, cy - 0.4, 2.6], [8.8, cy + 0.2, 2.8]]
      : frame === 1
        ? [[2.4, cy, 1.9], [5.6, cy + 0.4, 2.9], [9.4, cy - 0.5, 3.2], [11.2, cy + 0.8, 2.2]]
        : [[3.2, cy - 0.3, 2.2], [7.0, cy + 0.5, 3.2], [10.4, cy - 0.4, 3.3], [11.5, cy + 1.4, 2.1]];
  for (const [lx, ly, r] of lobes) {
    fillPuff(px, lx + 0.5, ly + 0.5, r, P1_STEAM_DARK, frame * 1.3 + lx);
    fillPuff(px, lx, ly, r * 0.88, P1_STEAM_MID, frame * 1.3 + lx + 0.5);
    fillPuff(px, lx - 0.4, ly - 0.5, r * 0.66, P1_STEAM_LIT, frame * 1.3 + lx + 1.0);
    fillEllipse(px, lx - 0.6, ly - 0.7, r * 0.36, r * 0.34, P1_STEAM_HI);
  }
  pruneOrphans(px);
}

/**
 * Destructible ordnance ramp: gunmetal steel lit from the top-left with a charcoal shadow side. The lit and mid
 * tones sit well above the dark Prussian/cobalt sea's lightness (Core S2 boss mines vanished into it on the old
 * sea-lightness ramp) and stay near-neutral so they never share the sea's hue; the renderer's dark 1 px outline
 * pass carries the silhouette over pale terrain. Never magenta, never amber (`ordnanceContrast.test.ts`).
 */
const ORD_SHADOW = 0x2e343d;
const ORD_DARK = 0x59626e;
const ORD_MID = 0x8c96a2;
const ORD_LIT = 0xb9c2cc;
const ORD_HI = 0xe2e8ee;
const ORD_OLIVE_LIT = 0x9aa686;
const ORD_OLIVE_MID = 0x7b8869;
const ORD_OLIVE_DARK = 0x535e45;

/** 1× destructible enemy ordnance missile (`10×18`, L5, points down +y, ice-white warhead collar, never magenta/amber). */
function paintP1OrdnanceMissile1x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  // Swept steel tail fins near top (y = 2..6)
  for (let y = 2; y <= 6; y++) {
    const finHW = 1.6 + (y - 2) * 0.75;
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) <= finHW) px.set(x, y, dx < 0 ? ORD_LIT : ORD_DARK, 255);
    }
  }
  // Cylindrical armored fuselage (y = 1..16, pointed nose at bottom y = 13..16)
  for (let y = 1; y < h - 1; y++) {
    const hw = y >= 13 ? Math.max(0.7, 2.3 * (1 - (y - 12.5) / 4.5)) : 2.3;
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) > hw) continue;
      let col: number;
      if (y >= 11 && y <= 15) {
        // Ice-white / ice-blue warhead nose band
        col = dx < -0.4 ? P1_ICE_HI : dx < 0.7 ? P1_ICE_MID : P1_ICE_DARK;
      } else if (y === 9 || y === 10) {
        // Darker arming collar between the steel body and the ice warhead
        col = dx < 0 ? ORD_MID : ORD_DARK;
      } else {
        col = dx < -0.6 ? ORD_HI : dx < 0.8 ? ORD_LIT : ORD_MID;
      }
      px.set(x, y, col, 255);
    }
  }
  applySelectiveRim(px, ORD_DARK, ORD_MID);
  pruneOrphans(px);
}

/** 1× destructible enemy spiked contact mine (`16×16`, L5, gunmetal hull + 8 light contact horns + ice-white lamp). */
function paintP1OrdnanceMine1x(px: Px2x): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;
  // Armored round casing: mid gunmetal, charcoal shadow crescent lower-right, lit cap upper-left
  fillEllipse(px, cx, cy, 5.2, 5.2, ORD_MID);
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= 5.2 * 5.2 && dx + dy > 3.2) px.set(x, y, ORD_DARK, 255);
    }
  }
  fillEllipse(px, cx - 1.2, cy - 1.2, 2.9, 2.9, ORD_LIT);
  fillEllipse(px, cx - 2.2, cy - 2.2, 1.2, 1.2, ORD_HI);
  // Central arming lamp in a charcoal socket (ice-white, zero magenta/amber)
  fillEllipse(px, cx, cy, 1.9, 1.9, ORD_SHADOW);
  fillEllipse(px, cx - 0.2, cy - 0.2, 1.2, 1.2, P1_ICE_MID);
  px.set(Math.floor(cx - 0.5), Math.floor(cy - 0.5), P1_ICE_HI, 255);
  applySelectiveRim(px, ORD_SHADOW, ORD_DARK);
  pruneOrphans(px);
  // 8 protruding contact horns, painted after the rim and orphan passes so they stay light and the diagonal
  // 1 px stair-steps survive (the renderer's outline pass gives them their dark contour).
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    for (let r = 5.6; r <= 7.2; r += 0.5) {
      const x = Math.floor(cx + Math.cos(a) * r);
      const y = Math.floor(cy + Math.sin(a) * r);
      if (x >= 0 && y >= 0 && x < px.w && y < px.h) {
        px.set(x, y, r > 6.6 ? P1_ICE_MID : Math.cos(a) + Math.sin(a) < 0 ? ORD_LIT : ORD_MID, 255);
      }
    }
  }
}

/** 1× destructible enemy heavy artillery rocket (`14×22`, L5, points down +y, gunmetal hull, olive band, ice-white warhead). */
function paintP1OrdnanceHeavyRocket1x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  // Wide cruciform stabilizer fins (y = 2..8)
  for (let y = 2; y <= 8; y++) {
    const finHW = 2.4 + (y - 2) * 0.72;
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) <= finHW) px.set(x, y, dx < 0 ? ORD_LIT : ORD_DARK, 255);
    }
  }
  // Thick rocket body (y = 1..20)
  for (let y = 1; y < h - 1; y++) {
    const hw = y >= 15 ? Math.max(0.8, 3.5 * Math.sqrt(Math.max(0, 1 - (y - 14.5) / 6.2))) : 3.4;
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) > hw) continue;
      let col: number;
      if (y >= 14) {
        col = dx < -0.6 ? P1_ICE_HI : dx < 1.0 ? P1_ICE_MID : P1_ICE_DARK;
      } else if (y === 12 || y === 13) {
        col = dx < 0 ? ORD_MID : ORD_DARK;
      } else if (y === 10 || y === 11) {
        // Olive identification band (desaturated, clear of the amber band raw and under every CVD filter).
        col = dx < -1.0 ? ORD_OLIVE_LIT : dx < 1.0 ? ORD_OLIVE_MID : ORD_OLIVE_DARK;
      } else {
        col = dx < -1.0 ? ORD_HI : dx < 1.0 ? ORD_LIT : ORD_MID;
      }
      px.set(x, y, col, 255);
    }
  }
  applySelectiveRim(px, ORD_DARK, ORD_MID);
  pruneOrphans(px);
}

/** 1× compact Point-Defense wingman dart (`5×9`) or homing mini-missile (`7×11`) on L4. */
function paintP1WingmanShot1x(px: Px2x, missile: boolean): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h;
    const hw = missile
      ? t < 0.25
        ? 0.7 + 1.2 * (t / 0.25)
        : t > 0.68 && t < 0.9
          ? 2.8
          : 1.6
      : t < 0.28
        ? 0.6 + 1.2 * (t / 0.28)
        : Math.max(0.6, 1.8 * (1 - (t - 0.28) * 0.7));
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) > hw) continue;
      const col =
        t < 0.3
          ? SPREAD_WHITE
          : t < 0.65
            ? dx < 0
              ? SPREAD_HOT
              : SPREAD_BODY
            : missile && Math.abs(dx) > 1.7
              ? DEB_STEEL_DARK
              : SPREAD_MID;
      px.set(x, y, col, 255);
      if (col === SPREAD_WHITE) px.setEmissive(x, y, SPREAD_WHITE, 210);
      else if (col === SPREAD_HOT) px.setEmissive(x, y, SPREAD_HOT, 110);
    }
  }
  applySelectiveRim(px, OUTLINE_DARK, SPREAD_DEEP);
  pruneOrphans(px);
}

export function bakeP1V8FxSprites1x(out: Map<string, BakedSprite2x>): void {
  const podDims: Readonly<Record<2 | 3 | 4 | 5 | 6, readonly [number, number]>> = {
    2: [5, 7],
    3: [5, 8],
    4: [6, 8],
    5: [6, 9],
    6: [7, 10],
  };
  for (const lv of [2, 3, 4, 5, 6] as const) {
    const [pw, ph] = podDims[lv];
    bake1x(out, V8_WING_POD_IDS[lv], pw, ph, 'L3_AirUnits', (px) => paintP1WingPod1x(px, lv));
  }
  for (let f = 0; f < 3; f++) {
    bake1x(out, V8_AFTERBURNER_IDS[f]!, 7, 11, 'L3_AirUnits', (px) => paintP1Afterburner1x(px, f), 0.5, 0.0);
    bake1x(out, V8_STEAM_JET_IDS[f]!, 14, 10, 'L5_ExplosionsPickups', (px) => paintP1SteamJet1x(px, f));
  }
  bake1x(out, V8_ORDNANCE_IDS.missile, 10, 18, 'L5_ExplosionsPickups', paintP1OrdnanceMissile1x);
  bake1x(out, V8_ORDNANCE_IDS.mine, 16, 16, 'L5_ExplosionsPickups', paintP1OrdnanceMine1x);
  bake1x(out, V8_ORDNANCE_IDS.heavy_rocket, 14, 22, 'L5_ExplosionsPickups', paintP1OrdnanceHeavyRocket1x);
  bake1x(out, V8_WINGMAN_SHOT_IDS[0], 5, 9, 'L4_PlayerFire', (px) => paintP1WingmanShot1x(px, false));
  bake1x(out, V8_WINGMAN_SHOT_IDS[1], 7, 11, 'L4_PlayerFire', (px) => paintP1WingmanShot1x(px, true));
}
// p1 END
