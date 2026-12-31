import { WEAPON } from '../../../palette';
import type { Px2x, BakedSprite2x } from '../px2x';
import {
  V8_BEAM_CORE_IDS,
  V8_BEAM_RAIL_IDS,
  V8_BEAM_PRISM_LO_IDS,
  V8_BEAM_PRISM_HI_IDS,
  V8_BEAM_WING_IDS,
  V8_BEAM_LANCE_IDS,
  V8_BEAM_SHARD_IDS,
  V8_BEAM_ARC_IDS,
  V8_BEAM_MUZZLE_T1_IDS,
  V8_BEAM_MUZZLE_T2_IDS,
  V8_BEAM_MUZZLE_T3_IDS,
  V8_BEAM_WELD_IDS,
  V8_SEEKER_PUFF_IDS,
  V8_SEEKER_ION_IDS,
  V8_SEEKER_BURST_IDS,
  V8_SEEKER_MUZZLE_T1_IDS,
  V8_SEEKER_MUZZLE_T2_IDS,
  V8_SEEKER_MUZZLE_T3_IDS,
  V8_WASP_POD_IDS,
  V8_WASP_BOLT_HULL_ID,
  V8_WASP_BOLT_POD_ID,
  V8_WASP_BOLT_LATTICE_ID,
  V8_WASP_POD_MUZZLE_IDS,
  V8_CHAKRAM_DISC_IDS,
  V8_CHAKRAM_RET_IDS,
  V8_CHAKRAM_GRAND_IDS,
  V8_CHAKRAM_SAW_IDS,
  V8_CHAKRAM_CATCH_IDS,
  V8_CHAKRAM_MUZZLE_IDS,
} from './ids';
import { OUTLINE_DARK, fillEllipse, fillPuff, applySelectiveRim, pruneOrphans, bake1x } from './shared';

// ═════════════════════════════════════════════════════════════════════════════
// x1 BEGIN — PL-7 Prism Lancer (`wpn_beam`) + VX-5 Volt Wasp (`wpn_seeker`) painters & baker (wave 4, task x1)
//
// BEAM: solid plasma column (no hollow rails), white-hot core, emerald→jade body, selective dark rim
//   (#0b0d1a on the shadow/right side, deep emerald on the lit/left side). 52 px segments on a 42 px sim pitch.
//   The energy pulse pattern has period 24 px and steps 6 px per frame with `frame = ageTicks & 3`: adjacent
//   segments (3 ticks apart, 42 px apart) are then exactly in phase (42 + 6 ≡ 0 mod 24), so the column reads as one
//   unbroken stream whose chevrons climb ~8 px/tick on screen.
// SEEKER: sprite trail puffs, launch flashes and a compact lock/impact burst.
// ═════════════════════════════════════════════════════════════════════════════

const X1_BM_RIM = OUTLINE_DARK; // #0b0d1a shadow-side rim
const X1_BM_EDGE = WEAPON.beam.edge; // #0a5a2a lit-side rim
const X1_BM_DEEP = WEAPON.beam.dark; // #12a850
const X1_BM_BODY = 0x3cf59a; // jade body (ΔE00 ≥ 18 vs every terrain / weapon reference, see agents/graphics-review/wave4/x1)
const X1_BM_HOT = WEAPON.beam.core; // #b8ffd4
const X1_BM_PULSE = WEAPON.beam.hot; // #e8fff0
const X1_BM_WHITE = 0xffffff;

/** Logical height of every beam lane segment (sim pitch is 42 px: 10 px overlap). */
export const V8_BEAM_SEGMENT_H = 52;
/** Energy-pulse period (px) and per-frame step (px): `(42 + STEP) % PERIOD === 0` keeps segments in phase. */
export const V8_BEAM_PATTERN_PERIOD = 24;
export const V8_BEAM_PATTERN_STEP = 6;
/** Core column width per level (logical px, odd so the white spine is one centred px). Lv 2 fires twin 5 px cores 10 px apart. */
export const V8_BEAM_CORE_WIDTHS: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6, number>> = { 1: 7, 2: 5, 3: 9, 4: 13, 5: 15, 6: 19 };

function x1BeamPulse(y: number, d: number, frame: number): number {
  const raw = (y - d * 0.9 - frame * V8_BEAM_PATTERN_STEP) % V8_BEAM_PATTERN_PERIOD;
  const p = (raw + V8_BEAM_PATTERN_PERIOD) % V8_BEAM_PATTERN_PERIOD / V8_BEAM_PATTERN_PERIOD;
  if (p < 0.34) return 1 - p / 0.34; // sharp leading edge on top, fading tail below: chevron climbs
  if (p > 0.55 && p < 0.8) return -0.6; // thinner trough between pulses
  return 0;
}

function x1SetBeam(px: Px2x, x: number, y: number, col: number): void {
  px.set(x, y, col, 255);
  // Round 3: the additive pass washed the jade body to mint at Lv6 — keep the glow on the spine, barely on the hot band.
  if (col === X1_BM_WHITE) px.setEmissive(x, y, X1_BM_WHITE, 190);
  else if (col === X1_BM_PULSE) px.setEmissive(x, y, X1_BM_HOT, 70);
  else if (col === X1_BM_HOT) px.setEmissive(x, y, X1_BM_HOT, 40);
}

/**
 * Beam lane column (`w × 52`). `variant`: 'core' (white-hot spine), 'rail' (RAILBEAM: + twin hot rail lines just
 * inside the rim), 'soft' (outer harmonic wings: hot spine instead of white). Taper rows at both ends are coloured
 * with the full-width band function so overlapping segment ends never show a seam.
 */
function x1PaintBeamColumn(px: Px2x, frame: number, variant: 'core' | 'rail' | 'soft'): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const H = w * 0.5;
  const round = w <= 5 ? 2 : 3;
  for (let y = 0; y < h; y++) {
    const endDist = Math.min(y, h - 1 - y);
    const taper = endDist < round ? (round - endDist) * (w <= 5 ? 0.5 : 0.85) : 0;
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      const d = Math.abs(dx);
      if (d > H - taper) continue;
      const pulse = x1BeamPulse(y, d, frame);
      const outer = d > H - 1;
      let col: number;
      if (w <= 5) {
        // Thin lanes: jade bar, 1 px spine, deep-emerald shadow edge (no black rim: thin lanes side by side must not
        // read as railroad tracks).
        // Round 3: white only on the climbing pulse so thin outer lanes stop reading as white hairlines.
        const spine = variant === 'soft' ? (pulse > 0.3 ? X1_BM_PULSE : X1_BM_HOT) : pulse > 0.3 ? X1_BM_WHITE : w >= 5 ? X1_BM_PULSE : X1_BM_HOT;
        if (d < 0.6) col = spine;
        else if (outer && dx > 0) col = taper === 0 ? X1_BM_EDGE : X1_BM_DEEP;
        else if (outer && w >= 5) col = pulse > 0.3 ? X1_BM_BODY : X1_BM_DEEP;
        else col = pulse > 0.6 ? X1_BM_HOT : X1_BM_BODY;
      } else if (outer && taper === 0) {
        col = dx > 0 ? X1_BM_RIM : X1_BM_EDGE;
      } else if (outer) {
        col = X1_BM_DEEP;
      } else if (variant === 'rail' && d > H - 2) {
        col = pulse > 0.3 ? X1_BM_WHITE : X1_BM_HOT;
      } else {
        // Saturated jade mass with a narrow white-hot spine: white ≈ 15%, hot ≈ 10%, jade body ≈ 50% of the width.
        const whiteR = Math.max(0.6, H * (0.14 + 0.1 * pulse));
        // Round 4: on narrow cores (Lv1/Lv2) the hot band only flanks the spine on the pulse, else glow ate the jade.
        const hotR = H < 4 && pulse <= 0.3 ? whiteR : Math.max(whiteR + 0.8, H * (0.28 + 0.12 * pulse));
        const bodyR = Math.max(hotR + 0.9, H * (0.8 + 0.04 * pulse));
        if (d < whiteR) col = variant === 'soft' ? X1_BM_PULSE : X1_BM_WHITE;
        else if (d < hotR) col = pulse > 0.3 ? X1_BM_PULSE : X1_BM_HOT;
        else if (d < bodyR) col = pulse > 0.75 ? X1_BM_HOT : X1_BM_BODY;
        else col = X1_BM_DEEP;
      }
      x1SetBeam(px, x, y, col);
    }
  }
}

/** Rail Cannon lance slug (`9×36`): pointed white-hot spear in a jade jacket with a short tapered tail. */
function x1PaintBeamLance(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const H = w * 0.5;
  for (let y = 0; y < h; y++) {
    const yc = y + 0.5;
    let hw = H;
    if (yc < 9) hw = H * Math.sqrt(yc / 9);
    else if (yc > h - 12) hw = H * (0.35 + 0.65 * ((h - yc) / 12));
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      const d = Math.abs(dx);
      if (d > hw + 0.15) continue;
      let col: number;
      if (yc < 2.5 || d < Math.max(0.6, hw * (frame === 1 ? 0.45 : 0.36))) col = X1_BM_WHITE;
      else if (d < hw * 0.66) col = X1_BM_HOT;
      else if (d < hw - 0.9) col = X1_BM_BODY;
      else col = dx > 0 ? X1_BM_RIM : X1_BM_EDGE;
      x1SetBeam(px, x, y, col);
    }
  }
}

/** Prism shard (`5×11`): compact tapered dart for split rays, Nova sparks and Harmonic wave pulses. */
function x1PaintBeamShard(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  for (let y = 0; y < h; y++) {
    const yc = y + 0.5;
    const hw = 2.5 * Math.min(1, yc / 3.2, (h - yc) / 5);
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      const d = Math.abs(dx);
      if (d > hw + 0.1) continue;
      let col: number;
      if (d < 0.6) col = frame === 1 && y > 6 ? X1_BM_HOT : X1_BM_WHITE;
      else if (d < 1.6) col = dx < 0 ? X1_BM_HOT : X1_BM_BODY;
      else col = dx > 0 ? X1_BM_RIM : X1_BM_EDGE;
      x1SetBeam(px, x, y, col);
    }
  }
}

/** ARC chain lightning (`5×24`): 1 px white zig-zag with hot shoulders and deep-emerald tips (stretched per hop). */
function x1PaintBeamArc(px: Px2x, frame: number): void {
  const pts: readonly (readonly [number, number])[] =
    frame === 0
      ? [[2.5, 0], [1.0, 5], [3.9, 10], [1.2, 14], [3.6, 19], [2.5, 24]]
      : [[2.5, 0], [3.9, 4], [1.1, 9], [3.8, 14], [1.0, 19], [2.5, 24]];
  for (let y = 0; y < px.h; y++) {
    const yc = y + 0.5;
    let k = 0;
    while (k < pts.length - 2 && pts[k + 1]![1] < yc) k++;
    const [x0, y0] = pts[k]!;
    const [x1, y1] = pts[k + 1]!;
    const t = (yc - y0) / Math.max(0.001, y1 - y0);
    const xc = Math.max(0, Math.min(px.w - 1, Math.floor(x0 + (x1 - x0) * t)));
    x1SetBeam(px, xc, y, y < 2 || y > px.h - 3 ? X1_BM_HOT : X1_BM_WHITE);
    if (xc > 0) x1SetBeam(px, xc - 1, y, X1_BM_HOT);
    if (xc + 1 < px.w) x1SetBeam(px, xc + 1, y, y % 6 < 3 ? X1_BM_BODY : X1_BM_DEEP);
  }
}

/** Nose emitter flare (`12×8` / `16×10` / `22×12`, anchor bottom-centre): white emitter bead, jade glow, lens spikes. */
function x1PaintBeamMuzzle(px: Px2x, frame: number, tier: 1 | 2 | 3): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const base = h - 0.5;
  const pulse = frame === 0 ? 1 : frame === 1 ? 0.84 : 1.1;
  const rx = w * 0.27 * pulse;
  const ry = h * 0.5 * pulse;
  fillEllipse(px, cx, base - ry * 0.55, rx, ry, X1_BM_BODY);
  fillEllipse(px, cx, base - ry * 0.5, rx * 0.68, ry * 0.7, X1_BM_HOT, 140);
  fillEllipse(px, cx, base - ry * 0.45, Math.max(0.8, rx * 0.4), Math.max(0.8, ry * 0.42), X1_BM_WHITE, 230);
  // Horizontal lens spike across the emitter (deep-emerald tips for definition on snow / sand)
  const spikeY = Math.floor(base - ry * 0.5);
  const reach = Math.floor(w * 0.48 * (frame === 2 ? 1 : 0.86));
  for (let x = Math.ceil(cx - reach); x < Math.floor(cx + reach); x++) {
    const d = Math.abs(x + 0.5 - cx);
    x1SetBeam(px, x, spikeY, d < rx * 0.6 ? X1_BM_WHITE : d > reach - 1.5 ? X1_BM_DEEP : X1_BM_HOT);
  }
  // Vertical spike up into the column
  const spineW = tier === 3 ? 2 : 1;
  const sx0 = Math.floor(cx - spineW * 0.5);
  const top = frame === 1 ? Math.floor(h * 0.25) : 0;
  for (let y = top; y < spikeY; y++) {
    for (let k = 0; k < spineW; k++) x1SetBeam(px, sx0 + k, y, y < top + 2 ? X1_BM_HOT : X1_BM_WHITE);
  }
  pruneOrphans(px);
}

/** Molten contact weld (`20×20`, L5, 4 frames): white flash → jade splash with droplets → cooling deep-emerald embers. */
function x1PaintBeamWeld(px: Px2x, frame: number): void {
  const c = px.w * 0.5;
  const outlineLowerRight = (): void => {
    const w = px.w;
    const snap = new Uint8Array(w * px.h);
    for (let i = 0; i < w * px.h; i++) snap[i] = px.rgba[i * 4 + 3]! > 0 ? 1 : 0;
    for (let y = 0; y < px.h; y++) {
      for (let x = 0; x < w; x++) {
        if (snap[y * w + x]) continue;
        if ((x > 0 && snap[y * w + x - 1]) || (y > 0 && snap[(y - 1) * w + x])) px.set(x, y, X1_BM_RIM, 255);
      }
    }
  };
  if (frame === 0) {
    fillEllipse(px, c, c, 5.4, 5.0, X1_BM_BODY);
    outlineLowerRight();
    fillEllipse(px, c - 0.3, c - 0.3, 4.2, 3.9, X1_BM_HOT, 150);
    fillEllipse(px, c - 0.4, c - 0.4, 2.8, 2.6, X1_BM_WHITE, 240);
    for (let k = -8; k <= 8; k++) {
      if (Math.abs(k) < 3) continue;
      const col = Math.abs(k) > 6 ? X1_BM_HOT : X1_BM_WHITE;
      x1SetBeam(px, Math.floor(c + k - 0.5), Math.floor(c - 0.5), col);
      x1SetBeam(px, Math.floor(c - 0.5), Math.floor(c + k - 0.5), col);
    }
  } else if (frame === 1) {
    fillPuff(px, c, c, 5.2, X1_BM_BODY, 0.7);
    outlineLowerRight();
    fillEllipse(px, c - 0.4, c - 0.4, 3.6, 3.3, X1_BM_HOT, 130);
    fillEllipse(px, c - 0.5, c - 0.5, 2.0, 1.9, X1_BM_WHITE, 220);
    for (let k = 0; k < 6; k++) {
      const a = k * (Math.PI / 3) + 0.35;
      const dx = Math.cos(a) * 7.6;
      const dy = Math.sin(a) * 7.0 + 0.6;
      fillEllipse(px, c + dx, c + dy, 1.2, 1.2, X1_BM_HOT, 90);
      px.set(Math.floor(c + dx * 1.18), Math.floor(c + dy * 1.18), X1_BM_DEEP, 255);
    }
  } else if (frame === 2) {
    fillPuff(px, c, c + 0.4, 3.6, X1_BM_DEEP, 2.1);
    fillEllipse(px, c - 0.4, c, 2.4, 2.2, X1_BM_BODY);
    fillEllipse(px, c - 0.5, c - 0.3, 1.2, 1.1, X1_BM_HOT, 90);
    for (let k = 0; k < 6; k++) {
      const a = k * (Math.PI / 3) + 0.6;
      const xx = Math.floor(c + Math.cos(a) * 8.4);
      const yy = Math.floor(c + Math.sin(a) * 8.0 + 1.2);
      px.set(xx, yy, X1_BM_BODY, 255);
      px.set(xx, yy + 1, X1_BM_DEEP, 255);
    }
  } else {
    fillEllipse(px, c, c + 0.6, 2.2, 1.8, X1_BM_EDGE);
    fillEllipse(px, c - 0.3, c + 0.3, 1.1, 1.0, X1_BM_DEEP);
    for (let k = 0; k < 4; k++) {
      const a = k * (Math.PI / 2) + 0.8;
      const xx = Math.floor(c + Math.cos(a) * 7.4);
      const yy = Math.floor(c + Math.sin(a) * 7.0 + 2);
      px.set(xx, yy, X1_BM_DEEP, 255);
      px.set(xx + 1, yy, X1_BM_EDGE, 255);
    }
  }
}

// ── Seeker ───────────────────────────────────────────────────────────────────

const X1_SK_RIM = OUTLINE_DARK; // #0b0d1a full crisp dark outline
const X1_SK_FIN = WEAPON.seeker.deep; // #223604
const X1_SK_SHADOW = WEAPON.seeker.dark; // #529206
const X1_SK_BODY = WEAPON.seeker.bright; // #a8f000 saturated volt lime (ΔE00 ≥ 25 snow/sand, ≥ 95 vs magenta bullets)
const X1_SK_LIT = WEAPON.seeker.core; // #d2ff38
const X1_SK_NOSE = WEAPON.seeker.hot; // #eeff96
const X1_SK_WHITE = 0xffffff;
const X1_VAPOR_LIT = 0xeef2f4;
const X1_VAPOR_MID = 0xc2ccd4;
const X1_VAPOR_SHADOW = 0x8995a0;

/** p1: Compact, light contrail wisp (`7×7`, L5) — ~60% smaller footprint than the old smoke puff, with subtle dark edge for snow readability. */
function x1PaintSeekerPuff(px: Px2x, frame: number): void {
  const c = 3.5;
  if (frame === 0) {
    fillEllipse(px, c, c, 1.35, 1.35, X1_VAPOR_MID);
    px.set(3, 3, X1_VAPOR_LIT, 255);
    px.set(4, 4, X1_VAPOR_SHADOW, 255);
  } else if (frame === 1) {
    fillEllipse(px, c + 0.2, c + 0.2, 1.65, 1.55, X1_VAPOR_SHADOW);
    fillEllipse(px, c - 0.2, c - 0.2, 1.25, 1.2, X1_VAPOR_MID);
    px.set(2, 2, X1_VAPOR_LIT, 255);
  } else if (frame === 2) {
    fillEllipse(px, c + 0.3, c + 0.3, 1.4, 1.3, X1_VAPOR_SHADOW);
    px.set(3, 2, X1_VAPOR_MID, 255);
    px.set(2, 3, X1_VAPOR_MID, 255);
  } else {
    px.set(2, 3, X1_VAPOR_SHADOW, 255);
    px.set(4, 3, X1_VAPOR_SHADOW, 255);
    px.set(3, 4, X1_VAPOR_MID, 255);
  }
}

/** Volt ion puff (`5×5`, L5): white spark → lime diamond → fading lime pip. */
function x1PaintSeekerIon(px: Px2x, frame: number): void {
  if (frame === 0) {
    for (const [x, y] of [[2, 1], [1, 2], [3, 2], [2, 3]] as const) {
      px.set(x, y, X1_SK_LIT, 255);
      px.setEmissive(x, y, X1_SK_LIT, 140);
    }
    px.set(2, 2, X1_SK_WHITE, 255);
    px.setEmissive(2, 2, X1_SK_WHITE, 220);
  } else if (frame === 1) {
    for (const [x, y] of [[2, 0], [1, 1], [2, 1], [3, 1], [0, 2], [1, 2], [3, 2], [4, 2], [1, 3], [2, 3], [3, 3], [2, 4]] as const) px.set(x, y, X1_SK_BODY, 255);
    px.set(2, 2, X1_SK_LIT, 255);
    px.setEmissive(2, 2, X1_SK_LIT, 120);
  } else if (frame === 2) {
    for (const [x, y] of [[2, 1], [1, 2], [2, 2], [3, 2], [2, 3]] as const) px.set(x, y, X1_SK_SHADOW, 255);
    px.set(2, 2, X1_SK_BODY, 255);
  } else {
    px.set(2, 2, X1_SK_SHADOW, 255);
    px.set(3, 2, X1_SK_FIN, 255);
    px.set(2, 3, X1_SK_FIN, 255);
  }
}

/** Compact lock/impact burst (`14×14`, L5): white pop + lime ring + four lock-bracket ticks, then scatter. */
function x1PaintSeekerBurst(px: Px2x, frame: number): void {
  const c = 7;
  const ring = (r0: number, r1: number, col: number, em: number, gapEvery = 0): void => {
    for (let y = 0; y < px.h; y++) {
      for (let x = 0; x < px.w; x++) {
        const dx = x + 0.5 - c;
        const dy = y + 0.5 - c;
        const d = Math.hypot(dx, dy);
        if (d < r0 || d > r1) continue;
        if (gapEvery > 0) {
          const ang = (Math.atan2(dy, dx) + Math.PI) / (Math.PI * 2);
          if (Math.floor(ang * gapEvery * 2) % 2 === 1) continue;
        }
        px.set(x, y, col, 255);
        if (em > 0) px.setEmissive(x, y, col, em);
      }
    }
  };
  const ticks = (r: number, col: number, diagonal: boolean): void => {
    for (let k = 0; k < 4; k++) {
      const a = k * (Math.PI / 2) + (diagonal ? Math.PI / 4 : 0);
      for (let t = 0; t < 2; t++) {
        const xx = Math.floor(c + Math.cos(a) * (r + t));
        const yy = Math.floor(c + Math.sin(a) * (r + t));
        px.set(xx, yy, col, 255);
      }
    }
  };
  if (frame === 0) {
    ring(3.2, 4.3, X1_SK_BODY, 0);
    fillEllipse(px, c, c, 3.0, 3.0, X1_SK_LIT, 150);
    fillEllipse(px, c - 0.3, c - 0.3, 1.9, 1.9, X1_SK_WHITE, 230);
    ticks(5.0, X1_SK_WHITE, true);
  } else if (frame === 1) {
    ring(4.4, 5.4, X1_SK_LIT, 120);
    ring(5.4, 6.0, X1_SK_SHADOW, 0);
    fillEllipse(px, c, c, 1.6, 1.6, X1_SK_BODY);
    px.set(6, 6, X1_SK_WHITE, 255);
    ticks(6.0, X1_SK_LIT, false);
  } else if (frame === 2) {
    ring(5.4, 6.3, X1_SK_BODY, 0, 4);
    px.set(7, 7, X1_SK_SHADOW, 255);
    px.set(6, 7, X1_SK_SHADOW, 255);
  } else {
    ring(6.0, 6.8, X1_SK_SHADOW, 0, 4);
  }
}

/** Missile launch flash (`6×5` / `8×6` / `10×7`, anchor bottom-centre). */
function x1PaintSeekerMuzzle(px: Px2x, frame: number, tier: 1 | 2 | 3): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const base = h - 0.5;
  const pulse = frame === 0 ? 1 : frame === 1 ? 0.82 : 1.08;
  if (tier >= 2) {
    fillEllipse(px, cx - w * 0.3, base - 1.2, 1.4 * pulse, 1.2 * pulse, X1_VAPOR_MID);
    fillEllipse(px, cx + w * 0.3, base - 1.2, 1.4 * pulse, 1.2 * pulse, X1_VAPOR_SHADOW);
  }
  fillEllipse(px, cx, base - h * 0.45, w * 0.26 * pulse, h * 0.48 * pulse, X1_SK_BODY);
  fillEllipse(px, cx, base - h * 0.45, Math.max(0.8, w * 0.17 * pulse), Math.max(0.8, h * 0.32 * pulse), X1_SK_LIT, 140);
  fillEllipse(px, cx - 0.3, base - h * 0.5, 0.75, Math.max(0.8, h * 0.2), X1_SK_WHITE, 230);
  pruneOrphans(px);
}

/** Bake every x1 beam + seeker sprite into `out` (called from `bakeV8FxSprites1x`). */
export function bakeV8BeamSeekerSprites1x(out: Map<string, BakedSprite2x>): void {
  const H = V8_BEAM_SEGMENT_H;
  for (const lv of [1, 2, 3, 4, 5, 6] as const) {
    const w = V8_BEAM_CORE_WIDTHS[lv];
    for (let f = 0; f < 4; f++) {
      bake1x(out, V8_BEAM_CORE_IDS[lv][f]!, w, H, 'L4_PlayerFire', (px) => x1PaintBeamColumn(px, f, 'core'));
      bake1x(out, V8_BEAM_RAIL_IDS[lv][f]!, w + 2, H, 'L4_PlayerFire', (px) => x1PaintBeamColumn(px, f, 'rail'));
    }
  }
  for (let f = 0; f < 4; f++) {
    bake1x(out, V8_BEAM_PRISM_LO_IDS[f]!, 3, H, 'L4_PlayerFire', (px) => x1PaintBeamColumn(px, f, 'core'));
    bake1x(out, V8_BEAM_PRISM_HI_IDS[f]!, 5, H, 'L4_PlayerFire', (px) => x1PaintBeamColumn(px, f, 'core'));
    bake1x(out, V8_BEAM_WING_IDS[f]!, 3, H, 'L4_PlayerFire', (px) => x1PaintBeamColumn(px, f, 'soft'));
    bake1x(out, V8_BEAM_WELD_IDS[f]!, 20, 20, 'L5_ExplosionsPickups', (px) => x1PaintBeamWeld(px, f));
  }
  for (let f = 0; f < 2; f++) {
    bake1x(out, V8_BEAM_LANCE_IDS[f]!, 9, 36, 'L4_PlayerFire', (px) => x1PaintBeamLance(px, f));
    bake1x(out, V8_BEAM_SHARD_IDS[f]!, 5, 11, 'L4_PlayerFire', (px) => x1PaintBeamShard(px, f));
    bake1x(out, V8_BEAM_ARC_IDS[f]!, 5, 24, 'L4_PlayerFire', (px) => x1PaintBeamArc(px, f));
  }
  for (let f = 0; f < 3; f++) {
    bake1x(out, V8_BEAM_MUZZLE_T1_IDS[f]!, 12, 8, 'L4_PlayerFire', (px) => x1PaintBeamMuzzle(px, f, 1), 0.5, 1);
    bake1x(out, V8_BEAM_MUZZLE_T2_IDS[f]!, 16, 10, 'L4_PlayerFire', (px) => x1PaintBeamMuzzle(px, f, 2), 0.5, 1);
    bake1x(out, V8_BEAM_MUZZLE_T3_IDS[f]!, 22, 12, 'L4_PlayerFire', (px) => x1PaintBeamMuzzle(px, f, 3), 0.5, 1);
    bake1x(out, V8_SEEKER_MUZZLE_T1_IDS[f]!, 6, 5, 'L4_PlayerFire', (px) => x1PaintSeekerMuzzle(px, f, 1), 0.5, 1);
    bake1x(out, V8_SEEKER_MUZZLE_T2_IDS[f]!, 8, 6, 'L4_PlayerFire', (px) => x1PaintSeekerMuzzle(px, f, 2), 0.5, 1);
    bake1x(out, V8_SEEKER_MUZZLE_T3_IDS[f]!, 10, 7, 'L4_PlayerFire', (px) => x1PaintSeekerMuzzle(px, f, 3), 0.5, 1);
  }
  for (let f = 0; f < 4; f++) {
    bake1x(out, V8_SEEKER_PUFF_IDS[f]!, 7, 7, 'L5_ExplosionsPickups', (px) => x1PaintSeekerPuff(px, f));
    bake1x(out, V8_SEEKER_ION_IDS[f]!, 5, 5, 'L5_ExplosionsPickups', (px) => x1PaintSeekerIon(px, f));
    bake1x(out, V8_SEEKER_BURST_IDS[f]!, 14, 14, 'L5_ExplosionsPickups', (px) => x1PaintSeekerBurst(px, f));
  }
}
// x1 END (painters & baker)

// ═════════════════════════════════════════════════════════════════════════════
// Roster v2 BEGIN — Volt Wing-Pod (`wpn_seeker`) & Kinetic Chakram (`wpn_chakram`) 1× FX
// ═════════════════════════════════════════════════════════════════════════════

const CHK_RIM = OUTLINE_DARK;
const CHK_DEEP = WEAPON.chakram.deep;
const CHK_DARK = WEAPON.chakram.dark;
const CHK_BRIGHT = WEAPON.chakram.bright;
const CHK_CORE = WEAPON.chakram.core;
const CHK_HOT = WEAPON.chakram.hot;
const CHK_WHITE = 0xffffff;
// Olive-gunmetal hub shades for VX-5 Volt Wing-Pods (strictly outside the CVD lavender-blue collapse zone; ΔE >= 12 in all 5 modes).
const WASP_POD_HUB_LIT = 0x5c6e40;
const WASP_POD_HUB_MID = 0x3a482a;

/** 4-frame rotating/pulsing Volt Wing-Pod chevron drone (`11×11`, `L3_AirUnits`, nose up). */
function paintRosterV2WaspPod1x(px: Px2x, frame: number): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;
  // Forward-swept twin chevron winglets + central armored volt emitter hub
  for (let y = 1; y < px.h - 1; y++) {
    const dy = y + 0.5 - cy;
    for (let x = 1; x < px.w - 1; x++) {
      const dx = x + 0.5 - cx;
      const adx = Math.abs(dx);
      // Forward-swept chevron wings: tips advance toward top (`dy < 0`) as `adx` grows
      const wingCenterY = 1.6 - adx * 0.55;
      const inWing = adx >= 1.2 && adx <= 4.6 && Math.abs(dy - wingCenterY) <= 1.35;
      const inHub = adx <= 1.8 && dy >= -3.6 && dy <= 3.2;
      if (!inWing && !inHub) continue;
      let col: number;
      if (inHub) {
        if (dy < -1.8) col = X1_SK_NOSE;
        else if (adx < 0.8 && Math.abs(dy) < 1.2) col = frame === 0 || frame === 2 ? X1_SK_WHITE : X1_SK_LIT;
        else col = dx < 0 ? WASP_POD_HUB_LIT : WASP_POD_HUB_MID;
      } else {
        col = dy < wingCenterY ? (dx < 0 ? X1_SK_LIT : X1_SK_BODY) : X1_SK_SHADOW;
      }
      px.set(x, y, col, 255);
      if (col === X1_SK_WHITE) px.setEmissive(x, y, X1_SK_WHITE, 210);
      else if (col === X1_SK_NOSE || col === X1_SK_LIT) px.setEmissive(x, y, X1_SK_LIT, 120);
    }
  }
  // Pulsing emitter ring glint around hub
  const pulsePts: readonly (readonly [number, number])[] = [
    [5, 2],
    [7, 5],
    [5, 8],
    [3, 5],
  ];
  const [gx, gy] = pulsePts[frame & 3]!;
  px.set(gx, gy, X1_SK_WHITE, 255);
  px.setEmissive(gx, gy, X1_SK_WHITE, 220);
  // Crisp aft micro-thruster pip
  px.set(5, 9, frame % 2 === 0 ? X1_SK_LIT : X1_SK_BODY, 255);
  px.setEmissive(5, 9, X1_SK_LIT, 140);
  applySelectiveRim(px, X1_SK_RIM, X1_SK_BODY);
  pruneOrphans(px);
}

/** Crisp 1× Volt Wing-Pod bolts (`hull` 5×11, `pod` 5×9, `lattice` 7×12; `L4_PlayerFire`, nose up). */
function paintRosterV2WaspBolt1x(px: Px2x, kind: 'hull' | 'pod' | 'lattice'): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  for (let y = 0; y < h; y++) {
    const t = (y + 0.5) / h; // 0 = nose, 1 = tail
    let hw: number;
    if (kind === 'lattice') {
      hw = t < 0.25 ? 0.7 + 2.2 * (t / 0.25) : t < 0.6 ? 2.9 : Math.max(0.6, 2.9 * (1 - (t - 0.6) / 0.45));
    } else if (kind === 'hull') {
      hw = t < 0.22 ? 0.6 + 1.4 * (t / 0.22) : t < 0.72 ? 2.0 : Math.max(0.55, 2.0 * (1 - (t - 0.72) / 0.34));
    } else {
      hw = t < 0.28 ? 0.6 + 1.3 * (t / 0.28) : Math.max(0.5, 1.9 * (1 - (t - 0.28) / 0.8));
    }
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      const d = Math.abs(dx);
      if (d > hw) continue;
      let col: number;
      let em = 0;
      if (d < 0.65 && t < 0.72) {
        col = X1_SK_WHITE;
        em = 225;
      } else if (d < hw * 0.55 && t < 0.82) {
        col = kind === 'lattice' && t < 0.35 ? X1_SK_WHITE : X1_SK_NOSE;
        em = 145;
      } else if (d < hw * 0.82) {
        col = dx < 0 ? X1_SK_LIT : X1_SK_BODY;
        em = 75;
      } else {
        col = kind === 'lattice' ? X1_SK_SHADOW : X1_SK_BODY;
      }
      px.set(x, y, col, 255);
      if (em > 0) px.setEmissive(x, y, col === X1_SK_WHITE ? X1_SK_WHITE : X1_SK_LIT, em);
    }
  }
  applySelectiveRim(px, X1_SK_RIM, X1_SK_FIN);
  pruneOrphans(px);
}

/** 3-frame compact Volt Wing-Pod muzzle spark (`7×6`, anchor bottom-centre). */
function paintRosterV2WaspPodMuzzle1x(px: Px2x, frame: number): void {
  const cx = px.w * 0.5;
  const base = px.h - 0.5;
  const k = [1.0, 0.82, 1.12][frame]!;
  fillEllipse(px, cx, base - 2.0 * k, 2.2 * k, 2.0 * k, X1_SK_BODY);
  fillEllipse(px, cx, base - 1.8 * k, 1.4 * k, 1.3 * k, X1_SK_LIT, 140);
  px.set(3, Math.max(1, Math.floor(base - 2.0)), X1_SK_WHITE, 255);
  px.setEmissive(3, Math.max(1, Math.floor(base - 2.0)), X1_SK_WHITE, 230);
  if (frame !== 1) {
    px.set(1, 3, X1_SK_NOSE, 255);
    px.set(5, 3, X1_SK_NOSE, 255);
    px.set(3, 0, X1_SK_LIT, 255);
  }
  pruneOrphans(px);
}

/**
 * 4-frame spinning Kinetic Chakram hollow-ring disc (`disc` 13×13, `ret` 13×13, `grand` 21×21; `L4_PlayerFire`).
 * Hollow centre keeps 2P Lv 6 opaque-core L4 coverage lean while 4 swept razor blades clearly telegraph spin!
 */
function paintRosterV2ChakramDisc1x(px: Px2x, frame: number, variant: 'disc' | 'ret' | 'grand'): void {
  const w = px.w;
  const c = w * 0.5;
  const isGrand = variant === 'grand';
  const isRet = variant === 'ret';
  const outerR = isGrand ? 9.4 : 5.6;
  const innerR = isGrand ? 4.8 : 2.6;
  const rot = (frame * Math.PI) / 8; // 22.5° spin per frame (4 frames = 90° = 4-fold seamless loop)

  for (let y = 0; y < w; y++) {
    const dy = y + 0.5 - c;
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - c;
      const r = Math.hypot(dx, dy);
      if (r < innerR - 0.2 || r > outerR + 0.4) continue;
      const ang = Math.atan2(dy, dx) - rot;
      // 4-fold swept sawtooth blade modulation around the outer cutting rim
      const bladePhase = ((ang * 4) / (Math.PI * 2) % 1 + 1) % 1;
      const bladeTooth = bladePhase < 0.38 ? (1 - bladePhase / 0.38) * (isGrand ? 1.05 : 0.65) : -0.35;
      const rMax = outerR + bladeTooth;
      if (r > rMax || r < innerR) continue;

      const radialT = (r - innerR) / Math.max(0.5, rMax - innerR); // 0 = inner steel ring, 1 = outer cutting edge
      const onLeadingEdge = bladePhase < 0.26;
      let col: number;
      let em = 0;
      if (isRet) {
        if (radialT > 0.72 || (onLeadingEdge && radialT > 0.42)) {
          col = CHK_WHITE;
          em = 235;
        } else if (radialT > 0.44) {
          col = CHK_HOT;
          em = 175;
        } else if (radialT > 0.22) {
          col = CHK_BRIGHT;
          em = 105;
        } else {
          col = CHK_DARK;
        }
      } else if (isGrand) {
        if ((onLeadingEdge && radialT > 0.62) || radialT > 0.84) {
          col = CHK_WHITE;
          em = 235;
        } else if (radialT > 0.6) {
          col = CHK_HOT;
          em = 165;
        } else if (radialT > 0.38) {
          col = CHK_BRIGHT;
          em = 95;
        } else if (radialT > 0.16) {
          col = CHK_DARK;
        } else {
          col = CHK_DEEP;
        }
      } else {
        if (onLeadingEdge && radialT > 0.68) {
          col = CHK_HOT;
          em = 175;
        } else if (radialT > 0.62) {
          col = CHK_BRIGHT;
          em = 95;
        } else if (radialT > 0.28) {
          col = dx + dy < 0 ? CHK_CORE : CHK_DARK;
          em = dx + dy < 0 ? 55 : 0;
        } else {
          col = CHK_DEEP;
        }
      }
      px.set(x, y, col, 255);
      if (em > 0) px.setEmissive(x, y, col === CHK_WHITE ? CHK_WHITE : CHK_BRIGHT, em);
    }
  }
  // Crisp outer selective dark rim (leave hollow interior crisp steel)
  applySelectiveRim(px, CHK_RIM, CHK_DEEP);
  pruneOrphans(px);
}

/** 4-frame Apex Saw spin sparks (`15×15`, `L5_ExplosionsPickups`): tangential white-blue spark streaks. */
function paintRosterV2ChakramSaw1x(px: Px2x, frame: number): void {
  const c = px.w * 0.5;
  const rot = (frame * Math.PI) / 4;
  for (let k = 0; k < 4; k++) {
    const a = rot + k * (Math.PI / 2);
    const r0 = 3.4 + (frame & 1) * 0.6;
    const x0 = c + Math.cos(a) * r0;
    const y0 = c + Math.sin(a) * r0;
    // Tangential spark streak flying clockwise off the disc edge
    const tang = a + Math.PI * 0.55;
    for (let t = 0; t <= 4; t++) {
      const xx = Math.floor(x0 + Math.cos(tang) * t * 0.85);
      const yy = Math.floor(y0 + Math.sin(tang) * t * 0.85);
      if (xx < 0 || yy < 0 || xx >= px.w || yy >= px.h) continue;
      const col = t <= 1 ? CHK_WHITE : t === 2 ? CHK_HOT : CHK_BRIGHT;
      px.set(xx, yy, col, 255);
      px.setEmissive(xx, yy, col, t <= 1 ? 225 : 130);
    }
  }
  pruneOrphans(px);
}

/** 4-frame Kinetic Catch expanding burst ring (`19×19`, `L5_ExplosionsPickups`). */
function paintRosterV2ChakramCatch1x(px: Px2x, frame: number): void {
  const c = px.w * 0.5;
  const rInner = [3.6, 5.2, 6.6, 7.8][frame]!;
  const rOuter = [5.2, 6.6, 7.8, 8.8][frame]!;
  const col = [CHK_WHITE, CHK_HOT, CHK_BRIGHT, CHK_DARK][frame]!;
  const em = [230, 175, 110, 0][frame]!;
  for (let y = 0; y < px.h; y++) {
    const dy = y + 0.5 - c;
    for (let x = 0; x < px.w; x++) {
      const dx = x + 0.5 - c;
      const d = Math.hypot(dx, dy);
      if (d < rInner || d > rOuter) continue;
      if (frame >= 2) {
        const ang = ((Math.atan2(dy, dx) + Math.PI) / (Math.PI * 2)) * 8;
        if (Math.floor(ang) % 2 === 1) continue;
      }
      px.set(x, y, col, 255);
      if (em > 0) px.setEmissive(x, y, col, em);
    }
  }
  // Four diagonal kinetic catch flash ticks on frames 0..1
  if (frame <= 1) {
    for (let k = 0; k < 4; k++) {
      const a = k * (Math.PI / 2) + Math.PI / 4;
      const rr = rOuter + 1.2;
      const xx = Math.floor(c + Math.cos(a) * rr);
      const yy = Math.floor(c + Math.sin(a) * rr);
      if (xx >= 0 && yy >= 0 && xx < px.w && yy < px.h) {
        px.set(xx, yy, CHK_WHITE, 255);
        px.setEmissive(xx, yy, CHK_WHITE, 220);
      }
    }
  }
  pruneOrphans(px);
}

/** 3-frame compact Kinetic Chakram launch arc flare (`10×6`, `L4_PlayerFire`, anchor bottom-centre). */
function paintRosterV2ChakramMuzzle1x(px: Px2x, frame: number): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const base = h - 0.5;
  const k = [1.0, 0.84, 1.1][frame]!;
  fillEllipse(px, cx, base - 1.8 * k, 3.6 * k, 2.0 * k, CHK_DARK);
  fillEllipse(px, cx, base - 2.0 * k, 2.8 * k, 1.4 * k, CHK_BRIGHT, 110);
  fillEllipse(px, cx, base - 2.1 * k, 1.6 * k, 0.9 * k, CHK_WHITE, 225);
  applySelectiveRim(px, CHK_RIM, CHK_DEEP);
  pruneOrphans(px);
}

export function bakeRosterV2FxSprites1x(out: Map<string, BakedSprite2x>): void {
  for (let f = 0; f < 4; f++) {
    bake1x(out, V8_WASP_POD_IDS[f]!, 11, 11, 'L3_AirUnits', (px) => paintRosterV2WaspPod1x(px, f));
    bake1x(out, V8_CHAKRAM_DISC_IDS[f]!, 13, 13, 'L4_PlayerFire', (px) => paintRosterV2ChakramDisc1x(px, f, 'disc'));
    bake1x(out, V8_CHAKRAM_RET_IDS[f]!, 13, 13, 'L4_PlayerFire', (px) => paintRosterV2ChakramDisc1x(px, f, 'ret'));
    bake1x(out, V8_CHAKRAM_GRAND_IDS[f]!, 21, 21, 'L4_PlayerFire', (px) => paintRosterV2ChakramDisc1x(px, f, 'grand'));
    bake1x(out, V8_CHAKRAM_SAW_IDS[f]!, 15, 15, 'L5_ExplosionsPickups', (px) => paintRosterV2ChakramSaw1x(px, f));
    bake1x(out, V8_CHAKRAM_CATCH_IDS[f]!, 19, 19, 'L5_ExplosionsPickups', (px) => paintRosterV2ChakramCatch1x(px, f));
  }
  bake1x(out, V8_WASP_BOLT_HULL_ID, 5, 11, 'L4_PlayerFire', (px) => paintRosterV2WaspBolt1x(px, 'hull'));
  bake1x(out, V8_WASP_BOLT_POD_ID, 5, 9, 'L4_PlayerFire', (px) => paintRosterV2WaspBolt1x(px, 'pod'));
  bake1x(out, V8_WASP_BOLT_LATTICE_ID, 7, 12, 'L4_PlayerFire', (px) => paintRosterV2WaspBolt1x(px, 'lattice'));
  for (let f = 0; f < 3; f++) {
    bake1x(out, V8_WASP_POD_MUZZLE_IDS[f]!, 7, 6, 'L4_PlayerFire', (px) => paintRosterV2WaspPodMuzzle1x(px, f), 0.5, 1);
    bake1x(out, V8_CHAKRAM_MUZZLE_IDS[f]!, 10, 6, 'L4_PlayerFire', (px) => paintRosterV2ChakramMuzzle1x(px, f), 0.5, 1);
  }
}
// Roster v2 END
