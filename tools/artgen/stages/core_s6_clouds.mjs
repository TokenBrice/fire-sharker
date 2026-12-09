// Core Sector 6 ("Sky Citadel Otakebi", task g6 + wave8 q4) three-plane sky & cumulus cloud painter.
//   Plane 1: Rich royal-cerulean-to-indigo sky void with a very dark, calm fractured high-altitude
//            coastal patchwork of distant sea & land seen through cloud gaps.
//   Plane 2a: Connected lower cool blue-grey cloud shelves tucked beneath & trailing the upper banks.
//   Plane 2b: Monumental, organic, non-repetitive cool silver-mist cumulus continents with varied
//             cauliflower billows, crisp top-left pearlescent sunlit rims (C5), calm cool silver-mist
//             body (C4, so moored dark-steel barges, aqua spread & white-hot cores read cleanly),
//             cool blue-grey flanks (C3/C2), shadowed undersides (C1), and hard shadows (C0/S0).
//   Wave 8 q4 E-W Cross Features (~1.5 screens apart across CLOUD_H = 1152 px):
//     - E-W Towering Cumulus Anvil Ridge crossing full width around wy ~ 310..440
//     - E-W Sky-Harbour Mooring Tether Line (spanning cables + ballast buoys + cast cloud shadow)
//       around wy ~ 856..872 on `cloud_loop` (kept clear on `cloud_boss_loop` for Otakebi!)
//
// Strictly periodic over CLOUD_H = 72 * 16 = 1152 px (zero loop seam), 100% locked to P.ramps.sky (waterCodes).
// Coordinate note: R increases NORTH (up-screen), px increases EAST (right).
// Key light is TOP-LEFT (-x, +R); shadows fall LOWER-RIGHT (+x, -R).
import { ORIGIN_X } from '../../../src/render/terrain/stageTiles/geometry.ts';
import { hash } from '../../tilegen/stage/lattice.mjs';

export const CLOUD_ROWS = 72;
export const CLOUD_H = CLOUD_ROWS * 16; // 1152 px = 3.2 full playfield screens

const mod = (a, n) => ((a % n) + n) % n;

// ── Plane 1: Fractured high-altitude distant archipelago / coastal patchwork (period 1152 px) ─────────────
function distantEarthField(x, wy) {
  const ty = (mod(wy, CLOUD_H) / CLOUD_H) * Math.PI * 2;
  const tx = (x / 270) * Math.PI * 2;
  let f =
    0.42 * Math.sin(tx * 1.0 + ty * 2.0 + 0.6) +
    0.34 * Math.cos(tx * 1.5 - ty * 3.0 + 1.4) +
    0.26 * Math.sin(tx * 2.2 + ty * 5.0 - 0.9);
  f +=
    0.18 * Math.cos(tx * 3.4 + ty * 7.0 + 2.1) +
    0.14 * Math.sin(tx * 4.8 - ty * 9.0 + 0.3) +
    0.10 * Math.cos(tx * 6.5 + ty * 13.0 - 1.7);
  const qx = Math.floor(x / 4) * 4;
  const qy = Math.floor(mod(wy, CLOUD_H) / 4) * 4;
  const qtx = (qx / 270) * Math.PI * 2;
  const qty = (qy / CLOUD_H) * Math.PI * 2;
  f += 0.08 * Math.sin(qtx * 11.0 - qty * 19.0 + 0.8) + 0.06 * Math.cos(qtx * 15.0 + qty * 23.0);
  return f;
}

// ── Plane 2: Monumental connected cumulus cloud continents + E-W cross ridges (period 1152 px) ────────────
const UPPER_CLUSTERS = [
  // Bank 1 (y ~ 50..235): asymmetric western anvil continent + small eastern spire puff
  [44, 118, 48, 36, 10, 27, 101],
  [118, 152, 42, 32, 8, 25, 102],
  [18, 204, 38, 28, 7, 24, 103],
  [216, 108, 34, 24, 6, 21, 104],

  // E-W Cross Feature #1 (y ~ 315..435): continuous East-West towering cumulus barrier ridge!
  // Spans full width west-to-east across the sky chasm (and catches Otakebi's cast shadow on boss arena!)
  [24, 368, 42, 30, 8, 27, 211],
  [84, 386, 44, 30, 8, 28, 212],
  [146, 372, 46, 32, 9, 28, 213],
  [208, 392, 44, 30, 8, 27, 214],
  [258, 366, 38, 28, 7, 25, 215],
  [114, 434, 34, 22, 6, 22, 216],

  // Bank 3 (y ~ 560..765): dramatic eastern promontory + central-west island mass (open dark sky chasm at y ~ 460..560!)
  [214, 624, 50, 38, 10, 28, 301],
  [136, 672, 42, 32, 8, 25, 302],
  [250, 706, 36, 26, 6, 22, 303],
  [42, 648, 36, 26, 6, 23, 304],
  [84, 738, 32, 24, 5, 20, 305],

  // E-W Cross Feature #2 apron (y ~ 905..1075): sweeping E-W cumulus shelf north of the wy ~ 864 tether corridor!
  [36, 956, 44, 32, 8, 27, 401],
  [104, 982, 46, 32, 9, 27, 402],
  [176, 958, 46, 32, 9, 27, 403],
  [242, 984, 40, 28, 7, 25, 404],
  [154, 1072, 38, 26, 7, 23, 501],
  [78, 1126, 34, 24, 6, 21, 502],
];

// Secondary lower cool blue-grey cloud aprons bridging between upper ridges (including mooring cushions under wy=864!)
const LOWER_BRIDGES = [
  [192, 228, 36, 26, 6, 23, 601],
  [46, 512, 36, 24, 6, 22, 602],
  [198, 534, 34, 24, 5, 21, 603],
  [46, 868, 36, 30, 7, 25, 604],   // port tether-station cloud bank under E-W mooring cable (hosts mooring_mast!)
  [224, 868, 36, 30, 7, 25, 605],  // stbd tether-station cloud bank under E-W mooring cable
];

function buildPuffs(clusters) {
  const puffs = [];
  for (const [cx, cy, sx, sy, count, baseR, seed] of clusters) {
    puffs.push({
      x: cx,
      y: mod(cy, CLOUD_H),
      rx: baseR * (1.1 + hash(seed, 0, 21) * 0.2),
      ry: baseR * (0.95 + hash(seed, 0, 23) * 0.2),
      lobesA: 3 + Math.floor(hash(seed, 0, 29) * 3),
      lobesB: 6 + Math.floor(hash(seed, 0, 31) * 3),
      phase: hash(seed, 0, 17) * 6.28,
    });
    for (let i = 1; i < count; i++) {
      const a = (i / (count - 1)) * Math.PI * 2 + hash(seed, i, 3) * 0.65;
      const dist = 0.38 + hash(seed, i, 5) * 0.68;
      const px = cx + Math.cos(a) * sx * dist;
      const py = mod(cy + Math.sin(a) * sy * dist, CLOUD_H);
      const r = baseR * (0.58 + hash(seed, i, 7) * 0.52);
      const asp = 0.86 + hash(seed, i, 13) * 0.34;
      puffs.push({
        x: px,
        y: py,
        rx: r * asp,
        ry: r / Math.sqrt(asp),
        lobesA: 3 + Math.floor(hash(seed, i, 29) * 4),
        lobesB: 6 + Math.floor(hash(seed, i, 31) * 3),
        phase: hash(seed, i, 11) * 6.28,
      });
    }
  }
  return puffs;
}

const UPPER_PUFFS = buildPuffs(UPPER_CLUSTERS);
const LOWER_PUFFS = [
  ...buildPuffs(LOWER_BRIDGES),
  ...UPPER_PUFFS.map((p, idx) => ({
    x: p.x + 13,
    y: mod(p.y - 13, CLOUD_H),
    rx: p.rx * 1.08,
    ry: p.ry * 1.06,
    lobesA: p.lobesA,
    lobesB: p.lobesB,
    phase: p.phase + 1.4 + (idx % 4) * 0.35,
  })),
];

function evalPuffs(puffs, x, wy) {
  const y = mod(wy, CLOUD_H);
  let bestH = -1;
  let bestLit = 0;
  let secondH = -1;
  for (let i = 0; i < puffs.length; i++) {
    const p = puffs[i];
    let dy = y - p.y;
    if (dy > CLOUD_H * 0.5) dy -= CLOUD_H;
    else if (dy < -CLOUD_H * 0.5) dy += CLOUD_H;
    const dx = x - p.x;
    const maxRx = p.rx * 1.16;
    const maxRy = p.ry * 1.16;
    if (Math.abs(dx) > maxRx || Math.abs(dy) > maxRy) continue;
    const ux = dx / p.rx;
    const uy = dy / p.ry;
    const d = Math.hypot(ux, uy);
    if (d > 1.15) continue;
    const ang = Math.atan2(uy, ux);
    const sc =
      1 +
      0.075 * Math.sin(ang * p.lobesA + p.phase) +
      0.04 * Math.cos(ang * p.lobesB - p.phase * 1.25);
    if (d >= sc) continue;
    const t = d / sc;
    const h = Math.sqrt(Math.max(0, 1 - t * t));
    const nx = ux / sc;
    const ny = uy / sc;
    const lit = -nx * 0.72 + ny * 0.72 + h * 0.40;
    if (h > bestH) {
      secondH = bestH;
      bestH = h;
      bestLit = lit;
    } else if (h > secondH) {
      secondH = h;
    }
  }
  return { h: bestH, lit: bestLit, crease: secondH > 0 && bestH - secondH < 0.085 };
}

export function cloudTierAt(x, wy) {
  const up = evalPuffs(UPPER_PUFFS, x, wy);
  if (up.h > 0.05) return 2;
  const lo = evalPuffs(LOWER_PUFFS, x, wy);
  if (lo.h > 0.05) return 1;
  return 0;
}

/**
 * Paint Plane 1 (royal-cerulean sky + faint fractured distant patchwork), Plane 2 (two-tier cool silver-mist
 * cumulus deck with E-W ridge crossing), and (on `cloud_loop`) an E-W sky-harbour mooring tether line spanning
 * across the open sky chasm around wy ~ 864. Strictly uses P.ramps.sky codes (100% waterCodes = cloud_abyss).
 */
export function paintSkyAndClouds(r, W, H, { skyRamp, wyOfR, isBossLoop = false }) {
  const [S0, S1, S2, S3, S4, S5, S6, S7, C0, C1, C2, C3, C4, C5] = skyRamp;
  const N = W * H;
  const upperMask = new Uint8Array(N);
  const lowerMask = new Uint8Array(N);
  const upperTone = new Uint8Array(N);
  const lowerTone = new Uint8Array(N);

  for (let rowR = 0; rowR < H; rowR++) {
    const wy = wyOfR(rowR);
    for (let px = 0; px < W; px++) {
      const lx = px + ORIGIN_X;
      const p = rowR * W + px;

      const up = evalPuffs(UPPER_PUFFS, lx, wy);
      if (up.h > 0.02) {
        upperMask[p] = 1;
        const lit = up.lit - (up.crease ? 0.08 : 0);
        let c;
        if (up.h < 0.20 && lit < 0.08) c = C1;
        else if (lit >= 0.78) c = C5;      // crisp cool pearlescent sunlit crown rim
        else if (lit >= 0.30) c = C4;      // calm cool silver-mist cloud body
        else if (lit >= -0.02) c = C3;     // cool blue-grey stepped mid-tone
        else if (lit >= -0.30) c = C2;     // cool slate-blue shadowed body
        else c = C1;                       // deep blue-slate underside
        upperTone[p] = c;
      }

      const lo = evalPuffs(LOWER_PUFFS, lx, wy);
      if (lo.h > 0.02) {
        lowerMask[p] = 1;
        const lit = lo.lit - (lo.crease ? 0.07 : 0);
        let c;
        if (lo.h < 0.18 && lit < 0.06) c = C0;
        else if (lit >= 0.56) c = C3;
        else if (lit >= 0.08) c = C2;
        else if (lit >= -0.26) c = C1;
        else c = C0;
        lowerTone[p] = c;
      }
    }
  }

  const hasMaskAt = (mask, px, rowR) => {
    const cx = Math.max(0, Math.min(W - 1, px));
    const cr = Math.max(0, Math.min(H - 1, rowR));
    return mask[cr * W + cx] === 1;
  };

  let upperCount = 0;
  let lowerCount = 0;
  let skyCount = 0;
  let shadowCount = 0;

  for (let rowR = 0; rowR < H; rowR++) {
    const wy = wyOfR(rowR);
    for (let px = 0; px < W; px++) {
      const lx = px + ORIGIN_X;
      const p = rowR * W + px;

      if (upperMask[p]) {
        r[p] = upperTone[p];
        upperCount++;
        continue;
      }

      if (lowerMask[p]) {
        let inUpperSh = false;
        let deepSh = false;
        if (hasMaskAt(upperMask, px - 4, rowR + 4) || hasMaskAt(upperMask, px - 2, rowR + 2)) {
          inUpperSh = true;
          deepSh = true;
        } else if (hasMaskAt(upperMask, px - 10, rowR + 10) || hasMaskAt(upperMask, px - 7, rowR + 7)) {
          inUpperSh = true;
        }
        if (inUpperSh) {
          r[p] = deepSh ? C0 : lowerTone[p] === C3 ? C1 : C0;
          shadowCount++;
        } else {
          r[p] = lowerTone[p];
        }
        lowerCount++;
        continue;
      }

      const inNearVoidSh = hasMaskAt(lowerMask, px - 6, rowR + 6) || hasMaskAt(upperMask, px - 9, rowR + 9);
      const inFarVoidSh = hasMaskAt(lowerMask, px - 13, rowR + 13) || hasMaskAt(upperMask, px - 16, rowR + 16);
      const ef = distantEarthField(lx, wy);
      let c;
      if (inNearVoidSh) {
        c = S0;
        shadowCount++;
      } else if (inFarVoidSh) {
        c = ef > 0.25 ? S0 : S1;
        shadowCount++;
      } else if (ef > 0.42) {
        c = ef > 0.68 ? S6 : S5;
      } else if (ef > 0.22) {
        c = S1;
      } else if (ef > -0.22) {
        c = S2;
      } else if (ef > -0.68) {
        c = S3;
      } else {
        c = S4;
      }
      r[p] = c;
      skyCount++;
    }
  }

  // Wave 8 q4: East-West Sky-Harbour Mooring Tether Line spanning across the open sky chasm (wy ~ 864)
  // Painted strictly in `sky` ramp codes (100% waterCodes = cloud_abyss) so 100% water/solid agreement holds!
  if (!isBossLoop) {
    const TETHER_Y = 864;
    for (let rowR = 0; rowR < H; rowR++) {
      const wy = mod(wyOfR(rowR), CLOUD_H);
      const dy = wy - TETHER_Y;
      if (dy < -24 || dy > 16) continue;
      for (let px = 0; px < W; px++) {
        const lx = px + ORIGIN_X;
        const p = rowR * W + px;
        // Gentle catenary sag between 3 mooring stations at x = 44, 135, 226
        const span = Math.min(Math.abs(lx - 44), Math.abs(lx - 135), Math.abs(lx - 226));
        const sag = -Math.round((span * span) / 420); // sags south (-wy) up to 4 px mid-span
        const cyNorth = TETHER_Y + 4 + sag;
        const cySouth = TETHER_Y - 4 + sag;

        // Cast shadow of the twin tether cables onto clouds/sky 10 px SE
        const shSpan = Math.min(Math.abs(lx - 10 - 44), Math.abs(lx - 10 - 135), Math.abs(lx - 10 - 226));
        const shSag = -Math.round((shSpan * shSpan) / 420);
        const shNorth = TETHER_Y + 4 + shSag - 10;
        const shSouth = TETHER_Y - 4 + shSag - 10;
        if (Math.abs(wy - shNorth) <= 1 || Math.abs(wy - shSouth) <= 1) {
          r[p] = upperMask[p] ? C1 : S0;
        }

        // Cross-strut spreader bars every 24 px connecting the twin sky-harbour cables
        const strut = mod(lx - 44, 24) <= 1 && wy >= cySouth && wy <= cyNorth;
        // Small moored tension buoys at mid-spans (x = 90, 180)
        const dBuoy = Math.min(Math.hypot(lx - 90, wy - (TETHER_Y + sag)), Math.hypot(lx - 180, wy - (TETHER_Y + sag)));
        if (dBuoy <= 5.2) {
          if (dBuoy > 4.0) r[p] = lx < 90 || (lx > 135 && lx < 180) ? C4 : S0;
          else if (dBuoy < 2.2) r[p] = C5;
          else r[p] = wy > TETHER_Y + sag ? C3 : C1;
        } else if (wy === cyNorth || wy === cySouth) {
          r[p] = C4; // sunlit top highlight of aerial mooring cable
        } else if (wy === cyNorth - 1 || wy === cySouth - 1) {
          r[p] = S0; // crisp dark underside shadow of cable (100% readable against both sky & cloud!)
        } else if (strut) {
          r[p] = mod(lx - 44, 24) === 0 ? C3 : C0;
        }
      }
    }
  }

  return { upperCount, lowerCount, skyCount, shadowCount };
}
