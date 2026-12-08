import { POWER } from '../../../palette';
import { Px2x, hash2d, type BakedSprite2x, type MaterialRamp, type Pt2 } from '../px2x';
import {
  AMBER_CORE_RAMP,
  B,
  CHAR_RAMP,
  CYAN_CORE_RAMP,
  C9_CRIMSON_RAMP,
  C9_EMERALD_RAMP,
  C9_SKIRT_RAMP,
  E,
  STEEL_RAMP,
  bakeCoreSet,
  bakeGenericScar,
  bakeGenericTurretWreck,
  paintScorch,
  paintSocketWell,
} from './shared';

export const CLASSIC_C9_BOSS_SPRITE_IDS = [
  'boss_c9_hull',
  'boss_c9_hulk_split',
  'boss_c9_wake_0',
  'boss_c9_wake_1',
  'boss_c9_hull_scar_1',
  'boss_c9_hull_scar_2',
  'boss_c9_hull_scar_3',
  'boss_c9_escort_l',
  'boss_c9_escort_r',
  'boss_c9_gun_l',
  'boss_c9_gun_r',
  'boss_c9_turret_wreck',
  'boss_c9_turret_wreck_1',
  'boss_c9_core_bay',
  'boss_c9_shutter_left',
  'boss_c9_shutter_right',
  'boss_c9_core_locked',
  'boss_c9_core_exposed',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 9 Boss: `boss_c9_hovercraft_trio` — Glacier Ice-Hovercraft Squadron (`$58` ×3, `$B778`)
// Ground-truth: `boss_s9.png` — THREE separate, matching, ornately sculpted rounded-oval (pill)
// crimson / gold / emerald ice-hovercraft gliding over the glacier with ZERO connecting bridge.
//
//   Command hovercraft `boss_c9_hull`   176×236 (2×) — body superellipse hw 72 / hh 100 at (88,118)
//     gun_l(44,58) · gun_r(132,58) · core chamber (88,130)  ⇔  logical (±22,-30) · (0,+6)
//   Escort hovercraft `boss_c9_escort_l/r` 140×196 (2×) — body hw 57 / hh 82 at (70,98)
//     (identical alpha masks → ONE shared silhouette frame)
// ─────────────────────────────────────────────────────────────────────────────

/** Burnished gold-amber bumper rim & radial armor ribs (H 30–45°, warm, 0 forbidden band). */
const C9_GOLD_RAMP: MaterialRamp = [0x4a2a08, 0x8a520e, POWER.goldDeep, 0xe0a21c, POWER.gold, POWER.goldHi];
/** Hot orange radiator / intake stripes (H ~24–30°). */
const C9_ORANGE_RAMP: MaterialRamp = [0x5c2406, 0x9a4008, 0xd8650e, 0xff8c1a, 0xffb85a];
/** Pale sage-steel tubing (the iconic grey-green intake pipes in `boss_s9.png`). */
const C9_SAGE_RAMP: MaterialRamp = [0x2c3a33, 0x4a5e54, 0x6f8a7c, 0x9bb5a6, 0xc8ddd0];
/** Luminous emerald air-cushion plenum (deep → mint glint). */
const C9_PLENUM_RAMP: MaterialRamp = [0x072a16, C9_EMERALD_RAMP[0]!, C9_EMERALD_RAMP[1]!, C9_EMERALD_RAMP[2]!, C9_EMERALD_RAMP[3]!, 0xb8ffd0];
/** Ice-cyan sheen band riding on the plenum crown. */
const C9_ICE_RAMP: MaterialRamp = [CYAN_CORE_RAMP[1]!, CYAN_CORE_RAMP[2]!, CYAN_CORE_RAMP[3]!, CYAN_CORE_RAMP[4]!];
/** Shadowed crimson under-deck floor between the superstructure members. */
const C9_DECK_RAMP: MaterialRamp = [0x160605, 0x2a0d09, C9_CRIMSON_RAMP[0]!, C9_CRIMSON_RAMP[1]!];

const SE_N = 3.4;

/** Superellipse ("pill / rounded oval") normalized radius: `< 1` inside the hull body. */
function seDist(dx: number, dy: number, hw: number, hh: number): number {
  return Math.pow(Math.pow(Math.abs(dx) / hw, SE_N) + Math.pow(Math.abs(dy) / hh, SE_N), 1 / SE_N);
}

/** Outward unit normal of the superellipse level set through `(dx, dy)`. */
function seNormal(dx: number, dy: number, hw: number, hh: number): readonly [number, number] {
  const gx = (Math.sign(dx) * Math.pow(Math.abs(dx) / hw, SE_N - 1)) / hw;
  const gy = (Math.sign(dy) * Math.pow(Math.abs(dy) / hh, SE_N - 1)) / hh;
  const len = Math.hypot(gx, gy);
  if (len < 1e-6) return [0, -1];
  return [gx / len, gy / len];
}

/** Torus-section shading across a concentric band (`t = 0` inner edge → `t = 1` outer edge). */
function shadeBand(
  px: Px2x,
  x: number,
  y: number,
  ux: number,
  uy: number,
  t: number,
  ramp: MaterialRamp,
  baseH: number,
  spec: number,
): void {
  const nr = -Math.cos(Math.PI * t) * 0.85;
  const nz = Math.sin(Math.PI * t) * 0.9 + 0.22;
  px.setShaded(x, y, ramp, ux * nr, uy * nr, nz, baseH * (0.55 + 0.45 * Math.sin(Math.PI * t)), spec);
}

/** Thick bevelled crimson strut between two points (diagonal bracing arms). */
function paintStrut(px: Px2x, x0: number, y0: number, x1: number, y1: number, halfW: number, ramp: MaterialRamp): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * halfW;
  const ny = (dx / len) * halfW;
  const quad: Pt2[] = [
    [x0 + nx, y0 + ny],
    [x1 + nx, y1 + ny],
    [x1 - nx, y1 - ny],
    [x0 - nx, y0 - ny],
  ];
  px.shadePoly(quad, ramp, { baseHeight: 0.8, specPower: 18, camberX: 0.5, camberY: 0.5 });
  px.line(x0, y0, x1, y1, ramp[ramp.length - 2]!, 255, 1, 0.9);
}

interface HovercraftOpts {
  /** Uniform detail scale (command = 1, escorts ≈ 0.79). */
  readonly s: number;
  /** Chamber vertical offset from body centre (2× px). */
  readonly chamberDy: number;
  /** Command hovercraft (twin deck gun pedestals) vs escort (self-contained deck turret). */
  readonly command: boolean;
  readonly seed: number;
}

/**
 * Paint one complete ornate oval ice-hovercraft (`boss_s9.png`) centred on `(cx, cy)`:
 * black rubber skirt → gold bumper rim → segmented emerald/ice plenum ring with radial gold ribs →
 * crimson cross-frame superstructure with twin-tube intakes, pronged rams, striped side radiator
 * fins, diagonal braces and the amber diamond cross-hatch chamber with emerald jewel.
 */
function paintHovercraft(px: Px2x, cx: number, cy: number, hw: number, hh: number, o: HovercraftOpts): void {
  const { s } = o;
  const RIB_COUNT = 20;
  const ribHalf = 1.7 * s + 0.4;

  // 1. Concentric oval body: skirt / gold bumper / seam / emerald plenum / seam / deck floor
  const x0 = Math.floor(cx - hw - 1);
  const x1 = Math.ceil(cx + hw + 1);
  const y0 = Math.floor(cy - hh - 1);
  const y1 = Math.ceil(cy + hh + 1);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = seDist(dx, dy, hw, hh);
      if (d > 1) continue;
      const [ux, uy] = seNormal(dx, dy, hw, hh);
      if (d > 0.955) {
        shadeBand(px, x, y, ux, uy, (d - 0.955) / 0.045, C9_SKIRT_RAMP, 0.5, 10);
      } else if (d > 0.885) {
        shadeBand(px, x, y, ux, uy, (d - 0.885) / 0.07, C9_GOLD_RAMP, 0.72, 22);
      } else if (d > 0.862) {
        px.set(x, y, C9_SKIRT_RAMP[0]!, 255, 0.3);
      } else if (d > 0.645) {
        const t = (d - 0.645) / 0.217;
        // Radial gold armor ribs segmenting the plenum (distance to nearest rib ray, in px)
        const ribStep = (Math.PI * 2) / RIB_COUNT;
        const k0 = Math.round(Math.atan2(dy / hh, dx / hw) / ribStep - 0.5);
        let rd = Infinity;
        for (let k = k0 - 1; k <= k0 + 1; k++) {
          const ra = (k + 0.5) * ribStep;
          const rdx = Math.cos(ra) * hw;
          const rdy = Math.sin(ra) * hh;
          // Only the outward half-ray counts (perpendicular pixel distance to the rib spoke)
          if (dx * rdx + dy * rdy <= 0) continue;
          rd = Math.min(rd, Math.abs(dx * rdy - dy * rdx) / Math.hypot(rdx, rdy));
        }
        if (rd < ribHalf) {
          // Rib cross-section: rounded gold bar
          const rt = rd / ribHalf;
          px.setShaded(x, y, C9_GOLD_RAMP, ux * 0.35, uy * 0.35, 1 - rt * 0.5, 0.86, 24);
        } else if (rd < ribHalf + 1) {
          px.set(x, y, 0x072a16, 255, 0.35);
        } else if (t > 0.2 && t < 0.36) {
          shadeBand(px, x, y, ux, uy, t, C9_ICE_RAMP, 0.82, 26);
        } else {
          shadeBand(px, x, y, ux, uy, t, C9_PLENUM_RAMP, 0.74, 20);
        }
      } else if (d > 0.62) {
        px.set(x, y, C9_SKIRT_RAMP[0]!, 255, 0.28);
      } else {
        const n = hash2d(x >> 2, y >> 2, o.seed) - 0.5;
        px.setShaded(x, y, C9_DECK_RAMP, ux * 0.2 + n * 0.2, uy * 0.2, 0.9, 0.42, 6);
      }
    }
  }
  // Skirt segment notches (rubber skirt fingers)
  for (let k = 0; k < 36; k++) {
    const a = (k / 36) * Math.PI * 2;
    const ex = cx + Math.cos(a) * hw * 0.975;
    const ey = cy + Math.sin(a) * hh * 0.975;
    if (seDist(ex - cx, ey - cy, hw, hh) <= 1) px.set(ex, ey, C9_SKIRT_RAMP[3]!, 255, 0.6);
  }

  const ccy = cy + o.chamberDy;
  const frW = Math.round(hw * 0.5);
  const frH = Math.round(hh * 0.34);

  // 2. Diagonal crimson bracing arms (chamber frame corners → ring corners / gun pedestals)
  const brace = Math.max(3, Math.round(4.5 * s));
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const ex = cx + sx * hw * 0.6;
      const ey = cy + sy * hh * 0.64;
      paintStrut(px, cx + sx * frW * 0.7, ccy + sy * frH * 0.7, ex, ey, brace, C9_CRIMSON_RAMP);
      if (!o.command || sy > 0) {
        px.dome(ex, ey, brace + 1.5, brace + 1.5, C9_GOLD_RAMP, 0.92, 24);
        px.dome(ex, ey, brace * 0.45, brace * 0.45, C9_CRIMSON_RAMP, 0.96, 24);
      }
    }
  }

  // 3. Striped crimson / orange / sage side exhaust radiator fins (4 per flank, protruding past the rim)
  const finH = Math.max(6, Math.round(8 * s));
  const finLevels = [-0.36, -0.06, 0.24, 0.54];
  for (let i = 0; i < finLevels.length; i++) {
    const fy = Math.round(cy + finLevels[i]! * hh - finH / 2);
    const ext = Math.round((i === 0 || i === finLevels.length - 1 ? 11 : 7) * s);
    const edgeX = hw * Math.pow(1 - Math.pow(Math.abs(finLevels[i]!), SE_N), 1 / SE_N);
    const inner = Math.round(frW + 2);
    const outer = Math.round(edgeX + ext);
    const len = outer - inner;
    for (const sx of [-1, 1]) {
      const fx = sx < 0 ? Math.round(cx - outer) : Math.round(cx + inner);
      px.bevelPlate(fx, fy - 1, len, finH + 2, C9_CRIMSON_RAMP, 2, 0.84, 18);
      px.cylinder(fx + 1, fy + 1, len - 2, Math.max(3, finH - 3), 'horizontal', C9_ORANGE_RAMP, 0.9, 22);
      // Sage-steel radiator end caps + black slot stripes
      const capW = Math.max(4, Math.round(7 * s));
      const capX = sx < 0 ? fx : fx + len - capW;
      px.cylinder(capX, fy, capW, finH, 'horizontal', C9_SAGE_RAMP, 0.92, 24);
      for (let k = 1; k < 4; k++) {
        const lx = Math.round(fx + (len * k) / 4);
        px.line(lx, fy + 1, lx, fy + finH - 2, E.outline, 255, 1, 0.3);
      }
    }
  }

  // 4. Twin pronged armored bow & stern rams (protrude beyond the skirt, top & bottom)
  const ramW = Math.max(6, Math.round(9 * s));
  const ramX = Math.round(hw * 0.44);
  const ramExtTop = Math.round(14 * s);
  const ramExtBot = Math.round(14 * s);
  for (const sx of [-1, 1]) {
    const rx = Math.round(cx + sx * ramX - ramW / 2);
    const topY = Math.round(cy - hh - ramExtTop);
    const topLen = Math.round(hh * 0.5 + ramExtTop);
    px.bevelPlate(rx, topY, ramW, topLen, C9_CRIMSON_RAMP, 2, 0.88, 20);
    px.cylinder(rx + 2, topY + 2, ramW - 4, topLen - 4, 'vertical', C9_ORANGE_RAMP, 0.92, 22);
    px.bevelPlate(rx - 1, topY, ramW + 2, Math.round(5 * s) + 1, C9_GOLD_RAMP, 1, 0.95, 26);
    const botY = Math.round(cy + hh * 0.52);
    const botLen = Math.round(hh * 0.48 + ramExtBot);
    px.bevelPlate(rx, botY, ramW, botLen, C9_CRIMSON_RAMP, 2, 0.88, 20);
    px.cylinder(rx + 2, botY + 2, ramW - 4, botLen - 4, 'vertical', C9_ORANGE_RAMP, 0.92, 22);
    px.bevelPlate(rx - 1, botY + botLen - Math.round(5 * s) - 1, ramW + 2, Math.round(5 * s) + 1, C9_GOLD_RAMP, 1, 0.95, 26);
  }

  // 5. Twin-tube sage / orange intake blocks fore & aft (`boss_s9.png` vertical striped pipes)
  const inW = Math.round(hw * 0.58);
  const paintIntake = (top: number, h: number): void => {
    const ix = Math.round(cx - inW / 2);
    px.bevelPlate(ix, top, inW, h, C9_CRIMSON_RAMP, 3, 0.86, 18);
    const tubeW = Math.max(5, Math.round(8 * s));
    const gap = Math.round(inW / 2 - tubeW - 3 * s);
    for (const sx of [-1, 1]) {
      const tx = Math.round(cx + (sx < 0 ? -gap - tubeW : gap));
      px.cylinder(tx, top + 3, tubeW, h - 6, 'vertical', C9_SAGE_RAMP, 0.92, 24);
      px.cylinder(tx + tubeW + (sx < 0 ? 1 : -Math.round(4 * s) - 1), top + 4, Math.round(3 * s) + 1, h - 8, 'vertical', C9_ORANGE_RAMP, 0.9, 22);
    }
    // Centre orange ram duct with black slats
    const dW = Math.max(6, Math.round(10 * s));
    px.cylinder(Math.round(cx - dW / 2), top + 3, dW, h - 6, 'vertical', C9_ORANGE_RAMP, 0.9, 22);
    for (let yy = top + 6; yy < top + h - 5; yy += Math.max(4, Math.round(6 * s))) {
      px.line(Math.round(cx - dW / 2) + 1, yy, Math.round(cx + dW / 2) - 2, yy, E.outline, 255, 1, 0.3);
    }
  };
  const intakeH = Math.round(hh * 0.36);
  paintIntake(Math.round(cy - hh * 0.9), intakeH);
  paintIntake(Math.round(cy + hh * 0.9 - intakeH), intakeH);

  // Crimson connecting spars: intakes ↔ chamber frame
  const sparW = Math.max(5, Math.round(8 * s));
  for (const sx of [-1, 1]) {
    const spx = Math.round(cx + sx * inW * 0.3 - sparW / 2);
    const topEnd = Math.round(cy - hh * 0.9 + intakeH);
    px.bevelPlate(spx, topEnd - 2, sparW, Math.round(ccy - frH) - topEnd + 4, C9_CRIMSON_RAMP, 2, 0.82, 16);
    const botStart = Math.round(ccy + frH);
    px.bevelPlate(spx, botStart - 2, sparW, Math.round(cy + hh * 0.9 - intakeH) - botStart + 4, C9_CRIMSON_RAMP, 2, 0.82, 16);
  }

  // 6. Layered crimson cross-frame superstructure around the chamber (riveted deck plating)
  px.bevelPlate(Math.round(cx - frW), Math.round(ccy - frH), frW * 2, frH * 2, C9_CRIMSON_RAMP, Math.max(3, Math.round(4 * s)), 0.9, 20);
  const step = Math.max(3, Math.round(5 * s));
  px.bevelPlate(Math.round(cx - frW + step), Math.round(ccy - frH + step), frW * 2 - step * 2, frH * 2 - step * 2, C9_DECK_RAMP, 2, 0.6, 8);
  // Rivet rows on the frame
  for (let k = 0; k <= 8; k++) {
    const rx = cx - frW + 3 + ((frW * 2 - 7) * k) / 8;
    px.rivet(rx, ccy - frH + 1.5, E.rivet, C9_CRIMSON_RAMP[0]!);
    px.rivet(rx, ccy + frH - 3, E.rivet, C9_CRIMSON_RAMP[0]!);
  }

  // 7. Iconic amber-gold square diamond cross-hatch chamber with emerald jewel
  const ch = Math.round(Math.min(frW, frH) * 2 - step * 2 - 4);
  const chX = Math.round(cx - ch / 2);
  const chY = Math.round(ccy - ch / 2);
  px.bevelPlate(chX, chY, ch, ch, AMBER_CORE_RAMP, Math.max(2, Math.round(3 * s)), 0.9, 22);
  const inset = Math.max(4, Math.round(6 * s));
  px.bevelPlate(chX + inset, chY + inset, ch - inset * 2, ch - inset * 2, C9_ORANGE_RAMP, 2, 0.82, 18);
  const r = (ch - inset * 2) / 2 - 1;
  const ccx = chX + ch / 2 - 0.5;
  const ccyy = chY + ch / 2 - 0.5;
  // Darker recessed quarter triangles inside the diamond
  for (const [ax, ay] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    px.fillPoly(
      [
        [ccx + ax * 2, ccyy + ay * 2],
        [ccx + ax * (r - 2), ccyy + ay * 2],
        [ccx + ax * 2, ccyy + ay * (r - 2)],
      ],
      C9_ORANGE_RAMP[1]!,
      255,
      0.45,
    );
  }
  const lineW = Math.max(1, Math.round(2 * s));
  px.line(ccx - r, ccyy, ccx, ccyy - r, C9_SAGE_RAMP[3]!, 255, lineW, 0.9);
  px.line(ccx, ccyy - r, ccx + r, ccyy, C9_SAGE_RAMP[3]!, 255, lineW, 0.9);
  px.line(ccx + r, ccyy, ccx, ccyy + r, C9_SAGE_RAMP[2]!, 255, lineW, 0.9);
  px.line(ccx, ccyy + r, ccx - r, ccyy, C9_SAGE_RAMP[2]!, 255, lineW, 0.9);
  px.line(ccx - r, ccyy, ccx + r, ccyy, C9_SAGE_RAMP[4]!, 255, lineW, 0.92);
  px.line(ccx, ccyy - r, ccx, ccyy + r, C9_SAGE_RAMP[4]!, 255, lineW, 0.92);
  px.dome(ccx, ccyy, Math.max(3, 5 * s), Math.max(3, 5 * s), C9_PLENUM_RAMP, 0.98, 26, C9_EMERALD_RAMP[3]!);

  // 8. Command hovercraft: twin recessed upper deck gun wells on crimson pedestals
  if (o.command) {
    for (const sx of [-1, 1]) {
      const gx = cx + sx * 44;
      const gy = cy - 60;
      px.bevelPlate(Math.round(gx - 15), Math.round(gy - 15), 30, 30, C9_CRIMSON_RAMP, 3, 0.86, 18);
      paintSocketWell(px, gx, gy, 10, C9_GOLD_RAMP);
    }
  }

  // Crisp gold rivets along the bumper rim
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2 + 0.06;
    px.rivet(cx + Math.cos(a) * hw * 0.918, cy + Math.sin(a) * hh * 0.918, POWER.goldHi, C9_GOLD_RAMP[1]!);
  }
}

/** Charred split hovercraft hulk: two torn halves of the oval with scorched livery remnants. */
function bakeOvalSplitHulk(includeNormals: boolean): BakedSprite2x {
  const w = 160;
  const h = 184;
  const px = new Px2x(w, h, includeNormals);
  const cx = w / 2;
  const cy = h / 2;
  const hw = 72;
  const hh = 84;
  const seed = 909;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = seDist(dx, dy, hw, hh);
      if (d > 1) continue;
      const tear = Math.round((hash2d(y >> 2, 3, seed) - 0.5) * 12);
      if (Math.abs(dx - tear) < 7) continue;
      const [ux, uy] = seNormal(dx, dy, hw, hh);
      if (d > 0.9) {
        shadeBand(px, x, y, ux, uy, (d - 0.9) / 0.1, C9_SKIRT_RAMP, 0.5, 8);
      } else if (d > 0.66) {
        const ramp: MaterialRamp = hash2d(x >> 3, y >> 3, seed + 1) > 0.55 ? [B.charDeep, 0x0b3018, 0x14582c, 0x1f7a3c] : CHAR_RAMP;
        shadeBand(px, x, y, ux, uy, (d - 0.66) / 0.24, ramp, 0.6, 10);
      } else {
        const n = hash2d(x >> 2, y >> 2, seed + 2) - 0.5;
        px.setShaded(x, y, [B.charDeep, C9_CRIMSON_RAMP[0]!, B.char, B.charLight, C9_CRIMSON_RAMP[1]!], n * 0.4, -0.1, 0.9, 0.55, 8);
      }
    }
  }
  // Torn crimson frame stubs, buckled gold rams & twisted spars
  for (const sx of [-1, 1]) {
    px.bevelPlate(Math.round(cx + sx * 34 - 14), Math.round(cy - 30), 28, 60, [B.charDeep, C9_CRIMSON_RAMP[0]!, C9_CRIMSON_RAMP[1]!, C9_CRIMSON_RAMP[2]!], 3, 0.74, 12);
    px.bevelPlate(Math.round(cx + sx * 30 - 4), 4, 8, 34, [B.charDeep, C9_GOLD_RAMP[0]!, C9_GOLD_RAMP[1]!, C9_GOLD_RAMP[2]!], 2, 0.78, 14);
    px.bevelPlate(Math.round(cx + sx * 30 - 4), h - 38, 8, 34, [B.charDeep, C9_GOLD_RAMP[0]!, C9_GOLD_RAMP[1]!, C9_GOLD_RAMP[2]!], 2, 0.78, 14);
    px.line(cx + sx * 12, cy - 50, cx + sx * 46, cy - 62, E.steelDark, 255, 3);
    px.line(cx + sx * 12, cy - 50, cx + sx * 46, cy - 62, E.steelLight, 255, 1);
    px.line(cx + sx * 12, cy + 48, cx + sx * 48, cy + 60, E.steelDark, 255, 3);
    px.line(cx + sx * 12, cy + 48, cx + sx * 48, cy + 60, E.steelLight, 255, 1);
  }
  paintScorch(px, cx - 34, cy - 4, 16, seed + 10, true);
  paintScorch(px, cx + 34, cy + 10, 16, seed + 20, true);
  paintScorch(px, cx - 22, cy - 56, 12, seed + 30, true);
  paintScorch(px, cx + 24, cy + 58, 12, seed + 40, true);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_c9_hulk_split', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

export function bakeBossC9HovercraftTrio(includeNormals: boolean): BakedSprite2x[] {
  // Central Command Ice-Hovercraft — free-standing oval, ZERO connecting wings / bridge bars
  const hull = new Px2x(176, 236, includeNormals);
  paintHovercraft(hull, 88, 118, 72, 100, { s: 1, chamberDy: 12, command: true, seed: 901 });
  hull.outline(E.outline, 1, false);

  // 2-frame glacial snow-spray & ice-downdraft cushion wake (`28×192`, left-flank crescent, mirrored R)
  const wakes = ([0, 1] as const).map((frame) => {
    const ww = 28;
    const wh = 192;
    const px = new Px2x(ww, wh, includeNormals);
    for (let y = 0; y < wh; y++) {
      const v = (y + 0.5 - wh / 2) / (wh / 2);
      const e = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(v), SE_N)), 1 / SE_N);
      const xi = 4 + 22 * e;
      for (let x = 0; x < ww; x++) {
        const dist = xi - x;
        if (dist < -2) continue;
        // Clumped snow-spray puffs scrolling aft (2 frames), densest against the skirt, fading at bow/stern
        const yy = y - frame * 6;
        const coarse = hash2d(x >> 2, yy >> 2, 977);
        const fine = hash2d(x >> 1, yy >> 1, 983);
        const clump = 0.35 * coarse + 0.25 * fine + 0.4 * (0.5 + 0.5 * Math.sin(yy * 0.31 + x * 0.45));
        const fall = Math.exp(-Math.max(0, dist) / (4 + 6 * e));
        const a = Math.round(250 * Math.sqrt(e) * fall * (0.25 + 0.75 * clump));
        if (a < 24) continue;
        const hex = clump > 0.62 ? 0xf2fdff : clump > 0.45 ? 0xd2f5ff : fine > 0.5 ? 0xa8e8f6 : 0x86d8ee;
        px.set(x, y, hex, a, 0.25);
      }
    }
    return px.finalize(`boss_c9_wake_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // TWO large independent matching oval Escort Ice-Hovercraft (`140×196` 2×, identical alpha masks)
  const escorts = ([false, true] as const).map((isRight) => {
    const px = new Px2x(140, 196, includeNormals);
    paintHovercraft(px, 70, 98, 57, 82, { s: 0.79, chamberDy: 0, command: false, seed: isRight ? 941 : 931 });
    // Hull-number pips: amber (L) vs ice-cyan (R) running lights on the bow intake
    const pip = isRight ? C9_ICE_RAMP : AMBER_CORE_RAMP;
    px.dome(isRight ? 79 : 61, 30, 2.5, 2.5, pip, 0.98, 26);
    px.outline(E.outline, 1, false);
    return px.finalize(isRight ? 'boss_c9_escort_r' : 'boss_c9_escort_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Twin crimson-and-gold deck guns (`32×32`, barrels toward +Y)
  const guns = ([false, true] as const).map((isRight) => {
    const px = new Px2x(32, 32, includeNormals);
    for (const bx of [9, 18]) {
      px.cylinder(bx, 15, 5, 15, 'vertical', STEEL_RAMP, 0.86, 22);
      px.rect(bx + 1, 28, 3, 2, E.muzzle, 255, 0.2);
    }
    px.dome(15.5, 13, 11, 10, C9_GOLD_RAMP, 0.88, 22);
    px.dome(15.5, 12.5, 8.5, 7.5, C9_CRIMSON_RAMP, 0.94, 22);
    px.dome(isRight ? 18 : 13, 11, 3.5, 3.5, C9_PLENUM_RAMP, 0.98, 26);
    px.outline(E.outline, 1, false);
    return px.finalize(isRight ? 'boss_c9_gun_r' : 'boss_c9_gun_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  return [
    hull.finalize('boss_c9_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeOvalSplitHulk(includeNormals),
    ...wakes,
    bakeGenericScar('boss_c9_hull_scar_1', 72, 152, 1, C9_CRIMSON_RAMP[4]!, 910, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c9_hull_scar_2', 72, 152, 2, C9_CRIMSON_RAMP[4]!, 910, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c9_hull_scar_3', 72, 152, 3, C9_CRIMSON_RAMP[4]!, 910, 'L2_GroundUnits', includeNormals),
    ...escorts,
    ...guns,
    bakeGenericTurretWreck('boss_c9_turret_wreck', 38, 38, 0, C9_CRIMSON_RAMP[4]!, 920, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c9_turret_wreck_1', 38, 38, 1, C9_EMERALD_RAMP[2]!, 921, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c9',
      w: 56,
      h: 56,
      shutterW: 24,
      shutterH: 48,
      frameRamp: AMBER_CORE_RAMP,
      shutterRamp: C9_CRIMSON_RAMP,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'diamond_cross',
      layer: 'L2_GroundUnits',
      seed: 930,
      includeNormals,
    }),
  ];
}
