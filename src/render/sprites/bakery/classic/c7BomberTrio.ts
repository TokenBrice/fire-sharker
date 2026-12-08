import { AIRFRAME, FX } from '../../../palette';
import { Px2x, clamp, hash2d, type BakedSprite2x, type MaterialRamp } from '../px2x';
import {
  AMBER_CORE_RAMP,
  B,
  C7_GOLD_RAMP,
  C7_SILVER_RAMP,
  CHAR_RAMP,
  E,
  STEEL_RAMP,
  bakeCoreSet,
  bakeGenericTurretWreck,
  paintCrack,
  paintScorch,
  paintSocketWell,
} from './shared';

export const CLASSIC_C7_BOSS_SPRITE_IDS = [
  'boss_c7_hull',
  'boss_c7_hulk_split',
  'boss_c7_thruster_0',
  'boss_c7_thruster_1',
  'boss_c7_thruster_2',
  'boss_c7_thruster_3',
  'boss_c7_hull_scar_1',
  'boss_c7_hull_scar_2',
  'boss_c7_hull_scar_3',
  'boss_c7_wing_l',
  'boss_c7_wing_r',
  'boss_c7_turret_l',
  'boss_c7_turret_r',
  'boss_c7_turret_wreck',
  'boss_c7_turret_wreck_1',
  'boss_c7_core_bay',
  'boss_c7_shutter_left',
  'boss_c7_shutter_right',
  'boss_c7_core_locked',
  'boss_c7_core_exposed',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 7 Boss: `boss_c7_bomber_trio` — Polished-Silver & Yellow Twin-Prop Heavy Bomber Squadron
// Ground-truth: `boss_s7.png` (1990 Mega Drive). Straight high-aspect silver wing with yellow bands
// at the nacelles + outboard + yellow wingtips, fat cylindrical fuselage with a glazed nose, yellow
// aft-fuselage band, rounded tailplane with twin yellow stripes and a thin dorsal fin.
//
// Lead command bomber `boss_c7_hull` = 336×288 2× (168×144 logical), nose (+Y) toward the player.
// Local airframe units (scale 1 = lead): `u` = |x − cx| (span), `d` = distance aft of the nose tip.
// Sockets (2×): core (168,156) · turret_l (120,212) · turret_r (216,212) · props (±96, 239).
// Wingmen `boss_c7_wing_l/r` = 148×136 2× (74×68 logical) — same airframe at scale 0.44.
// ─────────────────────────────────────────────────────────────────────────────

/** Deep sapphire greenhouse glazing (H ≈ 205°–215°, far from the forbidden bullet-magenta band). */
const C7_SAPPHIRE_RAMP: MaterialRamp = [0x0c1a33, 0x14305c, 0x1f4f8f, 0x3a7fc4, 0x86c2ee, 0xe6f6ff];
/** Exhaust-sooted aluminium (cool neutral grey, slightly warm-free so CVD paths stay neutral). */
const C7_SOOT_RAMP: MaterialRamp = [0x1f2328, 0x2c3238, 0x3e464f, 0x58626d, 0x7a8590];
/** Scorched wreck livery remnants for the split hulk. */
const C7_WRECK_SILVER: MaterialRamp = [B.charDeep, 0x2c3238, 0x464f59, 0x66717d, 0x8a96a3];
const C7_WRECK_GOLD: MaterialRamp = [B.charDeep, 0x4a3410, 0x7a5716, 0xa47a22];
const C7_WRECK_GLASS: MaterialRamp = [B.charDeep, 0x101a28, 0x1c2e44, 0x2f4a66];

interface AirframeRamps {
  readonly silver: MaterialRamp;
  readonly gold: MaterialRamp;
  readonly glass: MaterialRamp;
  readonly soot: MaterialRamp;
}

const LIVERY: AirframeRamps = { silver: C7_SILVER_RAMP, gold: C7_GOLD_RAMP, glass: C7_SAPPHIRE_RAMP, soot: C7_SOOT_RAMP };
const WRECK_LIVERY: AirframeRamps = { silver: C7_WRECK_SILVER, gold: C7_WRECK_GOLD, glass: C7_WRECK_GLASS, soot: CHAR_RAMP };

// ── Airframe geometry in lead units ─────────────────────────────────────────
const WING_TIP_U = 152; // start of the rounded wingtip
const WING_TIP_RX = 14;
const WING_TIP_D = 102;
const WING_TIP_RY = 20;
const GLOVE_U = 28; // inboard leading-edge glove root (houses the belly ball-turrets)
const GLOVE_D = 50;
const GLOVE_FILLET_U = 62;
const WING_LE_D = 82;
const WING_ROOT_TE_D = 140;
const NACELLE_U = 96;
const NACELLE_HW = 13;
const NACELLE_FRONT_D = 46;
const NACELLE_REAR_D = 136;
const FUSE_HW = 24;
const NOSE_D = 34;
const TAPER_START_D = 150;
const BOOM_D = 236;
const BOOM_HW = 10;
const TAIL_END_D = 276;
const TAILPLANE_LE_D = 240;
const TAILPLANE_TE_D = 270;
const TAILPLANE_TIP_U = 44;
const TAILPLANE_TIP_RX = 14;
const FIN_HW = 3.5;
const FIN_FRONT_D = 222;
const FIN_END_D = 281;

function wingLeadingEdge(u: number): number {
  // Graceful cosine fillet from the deep inboard glove (houses the belly ball-turrets) into the straight wing.
  if (u <= GLOVE_U) return GLOVE_D;
  if (u <= GLOVE_U + GLOVE_FILLET_U) {
    const t = (u - GLOVE_U) / GLOVE_FILLET_U;
    return GLOVE_D + (WING_LE_D - GLOVE_D) * (0.5 - 0.5 * Math.cos(t * Math.PI));
  }
  return WING_LE_D;
}

function wingTrailingEdge(u: number): number {
  return WING_ROOT_TE_D - (Math.min(u, WING_TIP_U) / WING_TIP_U) * 18;
}

function insideWing(u: number, d: number): boolean {
  if (u > WING_TIP_U) {
    const ex = (u - WING_TIP_U) / WING_TIP_RX;
    const ey = (d - WING_TIP_D) / WING_TIP_RY;
    return ex * ex + ey * ey <= 1;
  }
  return d >= wingLeadingEdge(u) && d <= wingTrailingEdge(u);
}

function fuselageHalfWidth(d: number): number {
  if (d < 0 || d > TAIL_END_D) return -1;
  if (d < NOSE_D) {
    const t = (NOSE_D - d) / NOSE_D;
    return FUSE_HW * Math.sqrt(Math.max(0, 1 - t * t));
  }
  if (d <= TAPER_START_D) return FUSE_HW;
  if (d <= BOOM_D) {
    const t = (d - TAPER_START_D) / (BOOM_D - TAPER_START_D);
    return BOOM_HW + (FUSE_HW - BOOM_HW) * (0.5 + 0.5 * Math.cos(t * Math.PI));
  }
  const t = (d - BOOM_D) / (TAIL_END_D - BOOM_D);
  return BOOM_HW * Math.sqrt(Math.max(0, 1 - t * t));
}

function insideTailplane(u: number, d: number): boolean {
  if (u > TAILPLANE_TIP_U) {
    const cy = (TAILPLANE_LE_D + TAILPLANE_TE_D) * 0.5;
    const ex = (u - TAILPLANE_TIP_U) / TAILPLANE_TIP_RX;
    const ey = (d - cy) / ((TAILPLANE_TE_D - TAILPLANE_LE_D) * 0.5);
    return ex * ex + ey * ey <= 1;
  }
  return d >= TAILPLANE_LE_D + u * 0.06 && d <= TAILPLANE_TE_D;
}

/** Airfoil normal across the chord (`t` 0 = leading edge, 1 = trailing edge) in image space (+Y = nose). */
function airfoilNy(t: number): number {
  return t < 0.3 ? ((0.3 - t) / 0.3) * 0.42 : -((t - 0.3) / 0.7) * 0.34;
}

/**
 * Paint one graceful twin-prop heavy bomber. `s` = scale relative to the lead airframe, `(cx, noseY)` =
 * centreline & nose tip in pixel-centre coordinates. Only spinner hubs are baked: the prop arcs are the
 * animated `boss_c7_thruster_*` blur discs (part-bound on the wingmen), so they spin live at 60 FPS.
 */
function paintBomber(px: Px2x, cx: number, noseY: number, s: number, ramps: AirframeRamps, seed: number): void {
  const fine = s >= 0.8;
  const x0 = Math.max(0, Math.floor(cx - 170 * s));
  const x1 = Math.min(px.w - 1, Math.ceil(cx + 170 * s));
  const y0 = Math.max(0, Math.floor(noseY - FIN_END_D * s - 1));
  const y1 = Math.min(px.h - 1, Math.ceil(noseY + 1));

  // ── Pass 1: tailplane + main wing (with yellow squadron bands, aileron/flap seams, exhaust soot) ──
  for (let y = y0; y <= y1; y++) {
    const d = (noseY - y) / s;
    for (let x = x0; x <= x1; x++) {
      const sx = x - cx;
      const u = Math.abs(sx) / s;
      const side = sx < 0 ? -1 : 1;
      if (insideTailplane(u, d)) {
        const le = TAILPLANE_LE_D + Math.min(u, TAILPLANE_TIP_U) * 0.06;
        const t = clamp((d - le) / (TAILPLANE_TE_D - le), 0, 1);
        let nx = 0;
        if (u > TAILPLANE_TIP_U) nx = side * ((u - TAILPLANE_TIP_U) / TAILPLANE_TIP_RX) * 0.62;
        const stripe = u >= 22 && u <= 31;
        const elevatorSeam = fine && Math.abs(d - 262) < 0.6 && u > 12;
        const ramp = stripe ? ramps.gold : ramps.silver;
        px.setShaded(x, y, ramp, nx, airfoilNy(t), 0.86, 0.62, 26);
        if (elevatorSeam) px.set(x, y, ramp[1]!, 255, 0.4);
        continue;
      }
      if (!insideWing(u, d)) continue;
      const le = u > WING_TIP_U ? WING_LE_D : wingLeadingEdge(u);
      const te = wingTrailingEdge(u);
      const t = clamp((d - le) / Math.max(1, te - le), 0, 1);
      let nx = -side * 0.05; // gentle dihedral
      if (u > WING_TIP_U) nx = side * ((u - WING_TIP_U) / WING_TIP_RX) * 0.7;
      const ny = airfoilNy(t);
      const nacelleBand = Math.abs(u - NACELLE_U) <= 19;
      const outerBand = u >= 128 && u <= 140;
      const tipCap = u >= WING_TIP_U + 3;
      // Exhaust soot streaks trailing aft over the wing behind each engine
      const sootU = Math.abs(u - NACELLE_U);
      const soot = sootU >= 11 && sootU < 17 && d > 96 && hash2d(x >> 1, Math.round(d / 3), seed) < 0.5;
      const ramp = soot ? ramps.soot : nacelleBand || outerBand || tipCap ? ramps.gold : ramps.silver;
      px.setShaded(x, y, ramp, nx, ny, 0.84, 0.66, 30);
      if (fine) {
        // Aileron + flap hinge seams and chordwise skin-panel joints
        const hinge = Math.abs(d - (te - 10)) < 0.6 && ((u > 104 && u < 150) || (u > 30 && u < 74));
        const joint = (Math.abs(u - 44) < 0.5 || Math.abs(u - 124) < 0.5) && d > le + 2 && d < te - 2;
        const lePanel = Math.abs(d - (le + 7)) < 0.6 && u > 30 && u < WING_TIP_U;
        if (hinge || joint) px.set(x, y, ramp[1]!, 255, 0.4);
        else if (lePanel) px.set(x, y, ramp[Math.min(ramp.length - 1, 4)]!, 255, 0.8);
      }
    }
  }

  // ── Pass 2: twin sculpted engine nacelles with golden cowl rings & spinners ──
  for (const side of [-1, 1] as const) {
    const ncx = cx + side * NACELLE_U * s;
    for (let y = y0; y <= y1; y++) {
      const d = (noseY - y) / s;
      if (d < NACELLE_FRONT_D - 6 || d > NACELLE_REAR_D + 10) continue;
      // Rounded cowl front, straight barrel, long tapered tail fairing past the trailing edge
      let hw = NACELLE_HW;
      let ny = 0;
      if (d < NACELLE_FRONT_D + 6) {
        const t = (NACELLE_FRONT_D + 6 - d) / 12;
        hw = NACELLE_HW * Math.sqrt(Math.max(0, 1 - t * t));
        ny = t * 0.7;
      } else if (d > NACELLE_REAR_D - 20) {
        const t = (d - (NACELLE_REAR_D - 20)) / 30;
        hw = NACELLE_HW * Math.max(0, 1 - t * t);
        ny = -t * 0.45;
      }
      if (hw <= 0.2) continue;
      for (let x = Math.floor(ncx - hw * s - 1); x <= Math.ceil(ncx + hw * s + 1); x++) {
        const lu = (x - ncx) / (hw * s);
        if (Math.abs(lu) > 1) continue;
        const nx = lu * 0.9;
        const nz = Math.sqrt(Math.max(0.08, 1 - nx * nx - ny * ny * 0.5));
        const cowl = d >= NACELLE_FRONT_D + 3 && d <= NACELLE_FRONT_D + 12;
        const ramp = cowl ? ramps.gold : ramps.silver;
        px.setShaded(x, y, ramp, nx, ny, nz, 0.82, 34);
        if (fine && Math.abs(d - (NACELLE_FRONT_D + 40)) < 0.6) px.set(x, y, ramp[1]!, 255, 0.5);
        if (fine && d > NACELLE_REAR_D - 6 && Math.abs(lu) < 0.3 && hash2d(x, y, seed + 3) < 0.6) {
          px.set(x, y, ramps.soot[1]!, 255, 0.5);
        }
      }
    }
    // Dark annular cooling intake + spinner hub (prop arc itself is the animated thruster disc)
    const iy = noseY - (NACELLE_FRONT_D + 1) * s;
    px.dome(ncx, iy, (NACELLE_HW - 3) * s, 4 * s, STEEL_RAMP, 0.5, 8);
    px.dome(ncx, noseY - (NACELLE_FRONT_D - 3) * s, 4.5 * s, 5 * s, ramps.gold, 0.95, 30);
  }

  // ── Pass 3: long slender cylindrical fuselage + glazed greenhouse nose + yellow band + panel seams ──
  for (let y = y0; y <= y1; y++) {
    const d = (noseY - y) / s;
    const hw = fuselageHalfWidth(d);
    if (hw <= 0.25) continue;
    // Longitudinal slope normal: nose faces +Y, tail cone faces −Y
    let ny = 0;
    if (d < NOSE_D) ny = ((NOSE_D - d) / NOSE_D) * 0.78;
    else if (d > TAPER_START_D && d < BOOM_D) ny = -0.14;
    else if (d >= BOOM_D) ny = -((d - BOOM_D) / (TAIL_END_D - BOOM_D)) * 0.7;
    for (let x = Math.floor(cx - hw * s - 1); x <= Math.ceil(cx + hw * s + 1); x++) {
      const lu = (x - cx) / (hw * s);
      if (Math.abs(lu) > 1) continue;
      const nx = lu * 0.92;
      const nz = Math.sqrt(Math.max(0.06, 1 - nx * nx - ny * ny * 0.6));
      const greenhouse = d < 30;
      const band = d >= 194 && d <= 207;
      const ramp = greenhouse ? ramps.glass : band ? ramps.gold : ramps.silver;
      px.setShaded(x, y, ramp, nx, ny, nz, 0.92, greenhouse ? 40 : 34);
      if (greenhouse) {
        // Multi-pane frame: two ring frames, a keel frame and diagonal mullions
        const ring = Math.abs(d - 11) < 0.55 / s || Math.abs(d - 21) < 0.55 / s;
        const keel = Math.abs(x - cx) < 0.6;
        const mull = fine && Math.abs(Math.abs(lu) - 0.55) < 0.07 && d > 11;
        if (ring || keel || mull) px.set(x, y, ramps.silver[1]!, 255, 0.55);
      } else if (fine) {
        const seam = [70, 112, 172, 224].some((sd) => Math.abs(d - sd) < 0.6);
        if (seam) px.set(x, y, ramps.silver[1]!, 255, 0.4);
        else if ([76, 118, 178].some((sd) => Math.abs(d - sd) < 0.6) && Math.abs(lu) < 0.85 && ((x + y) & 3) === 0) {
          px.rivet(x, y, ramps.silver[4]!, ramps.silver[1]!);
        }
      }
    }
  }

  // Pilot cockpit canopy (teardrop glazing on the spine behind the greenhouse)
  px.dome(cx, noseY - 54 * s, 12 * s, 15 * s, ramps.glass, 0.96, 44);
  px.line(cx, noseY - 41 * s, cx, noseY - 67 * s, ramps.silver[2]!, 255, 1);
  if (fine) {
    px.line(cx - 11, noseY - 54, cx + 11, noseY - 54, ramps.silver[2]!, 255, 1);
    // Glint dots on the greenhouse + canopy
    px.set(cx - 9, noseY - 16, ramps.glass[5]!, 255, 0.98);
    px.set(cx - 8, noseY - 17, ramps.glass[5]!, 255, 0.98);
    px.set(cx - 5, noseY - 61, ramps.glass[5]!, 255, 0.98);
  }
  // Dorsal radio-mast / astrodome bump between wing and band
  px.dome(cx, noseY - 166 * s, 5 * s, 6 * s, ramps.glass, 0.9, 40);

  // ── Pass 4: crisp dorsal vertical fin with yellow rudder stripe (thin ridge seen from above) ──
  for (let y = y0; y <= y1; y++) {
    const d = (noseY - y) / s;
    if (d < FIN_FRONT_D || d > FIN_END_D) continue;
    const t = (d - FIN_FRONT_D) / (FIN_END_D - FIN_FRONT_D);
    const hw = FIN_HW * Math.min(1, t * 3.2) * (d > FIN_END_D - 4 ? (FIN_END_D - d) / 4 + 0.35 : 1);
    for (let x = Math.floor(cx - hw * s - 1); x <= Math.ceil(cx + hw * s + 1); x++) {
      const lu = (x - cx) / Math.max(0.6, hw * s);
      if (Math.abs(lu) > 1) continue;
      const ramp = d > 266 ? ramps.gold : ramps.silver;
      px.setShaded(x, y, ramp, lu * 0.9, -0.1, Math.sqrt(Math.max(0.1, 1 - lu * lu * 0.81)), 1, 36);
    }
  }
}

function bakePropDisc(id: string, w: number, h: number, frame: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(w, h, includeNormals);
  const cx = (w - 1) * 0.5;
  const cy = (h - 1) * 0.5;
  const rx = w * 0.5 - 0.5;
  const ry = h * 0.5 - 0.5;
  // Blade streak angle alternates between frames for a convincing 2-frame spin.
  const bladeSlope = frame === 0 ? 0.22 : -0.22;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const r2 = dx * dx + dy * dy;
      if (r2 > 1) continue;
      // Thin translucent disc with a brighter tip rim + two blurred blade streaks
      let a = 54 + Math.round(r2 * 60);
      let hex: number = AIRFRAME.prop;
      const streak = Math.abs(dy - dx * bladeSlope * (rx / ry)) < 0.22;
      if (streak) {
        a = 150 + Math.round((1 - r2) * 60);
        hex = FX.flashWhite;
      }
      if (r2 > 0.82) {
        a = Math.max(a, 120);
        hex = frame === 0 ? AIRFRAME.cowlHi : AIRFRAME.prop;
      }
      px.set(x, y, hex, a, 0.6);
    }
  }
  // Polished hub
  px.dome(cx, cy, Math.max(2, w * 0.07), Math.max(2, h * 0.24), C7_SILVER_RAMP, 0.95, 30);
  return px.finalize(id, 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

/**
 * Hull-masked mirrored half-hull battle-scar strip: scorch + cracks painted only where the lead bomber's
 * airframe is opaque (zero floating mid-air scorch marks over the transparent gaps between wing & tail).
 */
function bakeMaskedScar(
  id: string,
  level: 1 | 2 | 3,
  w: number,
  h: number,
  hull: Px2x,
  hullX0: number,
  hullY0: number,
  includeNormals: boolean,
): BakedSprite2x {
  const px = new Px2x(w, h, includeNormals);
  const seedBase = 710;
  const hi = C7_GOLD_RAMP[3]!;
  paintScorch(px, w * 0.3, h * 0.52, 11, seedBase + 1, false); // wing root
  paintCrack(px, w * 0.1, h * 0.46, w * 0.7, h * 0.58, seedBase + 11, hi, false);
  if (level >= 2) {
    paintScorch(px, w * 0.82, h * 0.6, 12, seedBase + 2, true); // nacelle
    paintScorch(px, w * 0.18, h * 0.16, 8, seedBase + 3, true); // aft fuselage
    paintCrack(px, w * 0.08, h * 0.2, w * 0.2, h * 0.42, seedBase + 12, hi, true);
  }
  if (level >= 3) {
    paintScorch(px, w * 0.56, h * 0.72, 13, seedBase + 4, true); // glove
    paintScorch(px, w * 0.1, h * 0.84, 9, seedBase + 5, true); // forward fuselage
    paintCrack(px, w * 0.5, h * 0.46, w * 0.96, h * 0.52, seedBase + 13, hi, true);
    paintCrack(px, w * 0.14, h * 0.62, w * 0.4, h * 0.9, seedBase + 14, hi, true);
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const hx = hullX0 + x;
      const hy = hullY0 + y;
      const ha = hull.inBounds(hx, hy) ? hull.alphaAt(hx, hy) : 0;
      if (ha < 255) px.clear(x, y);
    }
  }
  return px.finalize(id, 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

/** Compact split hulk: the lead airframe torn in two along the spine, scorched livery remnants. */
function bakeBomberSplitHulk(includeNormals: boolean): BakedSprite2x {
  const w = 168;
  const h = 164;
  const px = new Px2x(w, h, includeNormals);
  const s = 0.5;
  const cx = (w - 1) * 0.5;
  const noseY = h - 12;
  paintBomber(px, cx, noseY, s, WRECK_LIVERY, 707);
  // Jagged torn chasm down the spine (halves drift apart)
  for (let y = 0; y < h; y++) {
    const jag = Math.round((hash2d(y >> 2, 1, 707) - 0.5) * 8);
    const gap = 5 + Math.round(hash2d(y >> 3, 2, 707) * 3);
    for (let x = Math.round(cx) - gap + jag; x <= Math.round(cx) + gap + jag; x++) {
      if (px.alphaAt(x, y) === 0) continue;
      px.clear(x, y);
    }
  }
  // Tear off the outer starboard wing panel
  for (let y = 0; y < h; y++) {
    const edge = Math.round(cx + 58 + (hash2d(y >> 2, 4, 707) - 0.5) * 8);
    for (let x = edge; x < w; x++) px.clear(x, y);
  }
  // Twisted broken spars bridging the chasm
  for (const k of [0.42, 0.56]) {
    const ry = Math.round(h * k);
    px.line(cx - 10, ry - 3, cx + 10, ry + 4, E.steelDark, 255, 3);
    px.line(cx - 10, ry - 3, cx + 10, ry + 4, E.steelLight, 255, 1);
  }
  paintScorch(px, cx - 14, h * 0.5, 14, 717, true);
  paintScorch(px, cx + 16, h * 0.62, 12, 727, true);
  paintScorch(px, cx - 48, h * 0.56, 10, 737, true);
  paintScorch(px, cx + 50, h * 0.58, 9, 747, true);
  paintScorch(px, cx + 4, h * 0.16, 8, 757, false);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_c7_hulk_split', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

export function bakeBossC7BomberTrio(includeNormals: boolean): BakedSprite2x[] {
  // ── Lead command heavy bomber (336×288 2×) ──
  const hull = new Px2x(336, 288, includeNormals);
  const hcx = 167.5;
  const hNose = 283;
  paintBomber(hull, hcx, hNose, 1, LIVERY, 700);

  // Belly ball-turret sockets in the inboard wing gloves — turret_l (120,212) & turret_r (216,212)
  paintSocketWell(hull, 119.5, 211.5, 11, C7_SILVER_RAMP);
  paintSocketWell(hull, 215.5, 211.5, 11, C7_SILVER_RAMP);

  // Dorsal golden-framed reactor bomb bay at core (168,156) — 52×48 bay inside a 60×56 gold collar
  hull.bevelPlate(138, 128, 60, 56, C7_GOLD_RAMP, 3, 0.9, 26);
  hull.rect(142, 132, 52, 48, B.charDeep, 255, 0.2);
  for (const [rx, ry] of [[141, 131], [194, 131], [141, 180], [194, 180]] as const) {
    hull.rivet(rx, ry, FX.flashWhite, C7_GOLD_RAMP[0]!);
  }

  hull.outline(E.outline, 1, false);

  // ── Hull-masked mirrored scar strips (88×140 2×) at logical (±24, +4) → hull 2× origin (172, 82) ──
  const SCAR_W = 88;
  const SCAR_H = 140;
  const scarX0 = 168 + 48 - SCAR_W / 2;
  const scarY0 = 144 + 8 - SCAR_H / 2;
  const scars = ([1, 2, 3] as const).map((lvl) =>
    bakeMaskedScar(`boss_c7_hull_scar_${lvl}`, lvl, SCAR_W, SCAR_H, hull, scarX0, scarY0, includeNormals),
  );

  // ── Animated propeller blur discs: lead 70×20 (thruster_0/1), wingmen 32×10 (thruster_2/3) ──
  const props = [
    bakePropDisc('boss_c7_thruster_0', 70, 20, 0, includeNormals),
    bakePropDisc('boss_c7_thruster_1', 70, 20, 1, includeNormals),
    bakePropDisc('boss_c7_thruster_2', 32, 10, 0, includeNormals),
    bakePropDisc('boss_c7_thruster_3', 32, 10, 1, includeNormals),
  ];

  // ── Two full flanking heavy wing bombers (148×136 2× = 74×68 logical each, same airframe @ 0.44) ──
  const wings = ([false, true] as const).map((isRight) => {
    const px = new Px2x(148, 136, includeNormals);
    paintBomber(px, 73.5, 129, 0.44, LIVERY, isRight ? 702 : 701);
    px.outline(E.outline, 1, false);
    return px.finalize(isRight ? 'boss_c7_wing_r' : 'boss_c7_wing_l', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
  });

  // ── Twin sleek silver/sapphire belly ball-turrets (30×30) ──
  const turrets = ([false, true] as const).map((isRight) => {
    const px = new Px2x(30, 30, includeNormals);
    for (const bx of [10, 16]) {
      px.cylinder(bx, 15, 4, 14, 'vertical', STEEL_RAMP, 0.86, 24);
      px.rect(bx, 27, 4, 2, E.muzzle, 255, 0.3);
    }
    px.dome(14.5, 12.5, 10.5, 10.5, C7_SILVER_RAMP, 0.92, 28);
    px.dome(14.5, 14, 6.5, 6, C7_SAPPHIRE_RAMP, 0.98, 44);
    px.line(14.5, 8, 14.5, 20, C7_SILVER_RAMP[1]!, 255, 1);
    px.bevelPlate(8, 3, 14, 3, C7_GOLD_RAMP, 1, 0.95, 24);
    px.set(isRight ? 17 : 11, 11, C7_SAPPHIRE_RAMP[5]!, 255, 0.98);
    px.outline(E.outline, 1, false);
    return px.finalize(isRight ? 'boss_c7_turret_r' : 'boss_c7_turret_l', 'L3_AirUnits', 0.5, 0.45, 2, includeNormals);
  });

  return [
    hull.finalize('boss_c7_hull', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals),
    bakeBomberSplitHulk(includeNormals),
    ...props,
    ...scars,
    ...wings,
    ...turrets,
    bakeGenericTurretWreck('boss_c7_turret_wreck', 34, 34, 0, C7_GOLD_RAMP[2]!, 720, 'L3_AirUnits', includeNormals),
    bakeGenericTurretWreck('boss_c7_turret_wreck_1', 34, 34, 1, C7_SILVER_RAMP[4]!, 721, 'L3_AirUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c7',
      w: 52,
      h: 48,
      shutterW: 22,
      shutterH: 40,
      frameRamp: C7_GOLD_RAMP,
      shutterRamp: C7_SILVER_RAMP,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'turbine',
      layer: 'L3_AirUnits',
      seed: 730,
      includeNormals,
    }),
  ];
}
