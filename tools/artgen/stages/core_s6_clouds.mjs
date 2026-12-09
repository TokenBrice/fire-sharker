// Core Sector 6 ("Sky Citadel Otakebi", task g6) three-plane sky & cumulus cloud painter (Round 2).
//   Plane 1: Rich royal-cerulean-to-indigo sky void with an authentic, very dark, very calm fractured
//            high-altitude coastal patchwork of distant sea & land seen through cloud gaps (never oval blobs!).
//   Plane 2a: Connected lower cool blue-grey cloud shelves tucked beneath & trailing the upper banks.
//   Plane 2b: Monumental, organic, non-repetitive sunlit warm-cream cumulus continents with varied
//             cauliflower billows, crisp top-left warm-cream sunlit rims (C5), calm cream-stone body (C4)
//             for aqua spread & white-hot weapon clarity, cool blue-grey flanks (C3/C2), shadowed
//             undersides (C1), and hard cloud-on-cloud shadows (C0/C1) cast 8-10 px to the lower-right.
//
// Strictly periodic over CLOUD_H = 72 * 16 = 1152 px (zero loop seam), zero value noise, zero soft
// gradients, zero lavender, 100% locked to P.ramps.sky (waterCodes = cloud_abyss).
// Coordinate note: R increases NORTH (up-screen), px increases EAST (right).
// Key light is TOP-LEFT (-x, +R); shadows fall LOWER-RIGHT (+x, -R).
import { ORIGIN_X } from '../../../src/render/terrain/stageTiles/geometry.ts';
import { hash } from '../../tilegen/stage/lattice.mjs';

export const CLOUD_ROWS = 72;
export const CLOUD_H = CLOUD_ROWS * 16; // 1152 px = 3.2 full playfield screens

const mod = (a, n) => ((a % n) + n) % n;

// ── Plane 1: Fractured high-altitude distant archipelago / coastal patchwork (period 1152 px) ─────────────
// Multi-harmonic periodic tectonic field (strictly periodic in Y over CLOUD_H) so distant landmasses have
// realistic capes, fjords, straits and faint atmospheric land-sea geometry — never smooth oval ponds!
function distantEarthField(x, wy) {
  const ty = (mod(wy, CLOUD_H) / CLOUD_H) * Math.PI * 2;
  const tx = (x / 270) * Math.PI * 2;
  // Large continental basins (harmonics 1..3 in Y, 1..2 in X)
  let f =
    0.42 * Math.sin(tx * 1.0 + ty * 2.0 + 0.6) +
    0.34 * Math.cos(tx * 1.5 - ty * 3.0 + 1.4) +
    0.26 * Math.sin(tx * 2.2 + ty * 5.0 - 0.9);
  // Medium peninsulas & bays (harmonics 5..9)
  f +=
    0.18 * Math.cos(tx * 3.4 + ty * 7.0 + 2.1) +
    0.14 * Math.sin(tx * 4.8 - ty * 9.0 + 0.3) +
    0.10 * Math.cos(tx * 6.5 + ty * 13.0 - 1.7);
  // Crisp small coastal headlands & coves (high-frequency blocky tectonic breakup, zero speckled noise)
  const qx = Math.floor(x / 4) * 4;
  const qy = Math.floor(mod(wy, CLOUD_H) / 4) * 4;
  const qtx = (qx / 270) * Math.PI * 2;
  const qty = (qy / CLOUD_H) * Math.PI * 2;
  f += 0.08 * Math.sin(qtx * 11.0 - qty * 19.0 + 0.8) + 0.06 * Math.cos(qtx * 15.0 + qty * 23.0);
  return f;
}

// ── Plane 2: Monumental connected cumulus cloud continents (period 1152 px) ───────────────────────────────
// Designed for ~52-58% cloud coverage + ~42-48% rich royal-cerulean sky chasms so:
//   - No screen is a uniform sheet (bold diagonal cloud massifs & dramatic sky rivers)
//   - Boss arena (Seg 7) places a lush sunlit cumulus deck right under Otakebi's flight zone so its
//     dark navy-black hull AND its (+26, +58) silhouette shadow both read unmistakably!
const UPPER_CLUSTERS = [
  // Bank 1 (y ~ 50..295): sweeping west-to-centre cumulus continent (boss & start hero bank!)
  [44, 118, 48, 38, 10, 28, 101],
  [124, 168, 46, 36, 9, 27, 102],
  [18, 222, 40, 32, 7, 25, 103],
  [192, 110, 36, 26, 6, 22, 104],
  [84, 248, 34, 24, 5, 21, 105],

  // Bank 2 (y ~ 310..555): grand eastern-to-central cumulus ridge (boss shadow catcher!)
  [230, 362, 50, 40, 10, 29, 201],
  [148, 412, 46, 36, 9, 27, 202],
  [254, 468, 40, 30, 7, 24, 203],
  [78, 458, 34, 26, 6, 22, 204],
  [184, 512, 34, 24, 5, 21, 205],

  // Bank 3 (y ~ 580..825): massive central-west anvil massif + dramatic eastern promontory
  [60, 636, 52, 40, 10, 29, 301],
  [146, 688, 44, 34, 8, 26, 302],
  [16, 738, 38, 28, 7, 24, 303],
  [242, 654, 38, 28, 6, 23, 304],
  [104, 772, 32, 24, 5, 20, 305],

  // Bank 4 (y ~ 840..1120): sweeping diagonal cloud plateau wrapping seamlessly to Bank 1
  [216, 888, 50, 40, 10, 29, 401],
  [130, 946, 48, 36, 9, 27, 402],
  [44, 1004, 46, 34, 8, 26, 403],
  [248, 1008, 36, 28, 6, 23, 404],
  [182, 1094, 40, 28, 7, 24, 501],
  [106, 1138, 34, 24, 6, 21, 502],
];

// Secondary lower cool blue-grey cloud aprons bridging between upper ridges (connected, never isolated grey balls!)
const LOWER_BRIDGES = [
  [196, 236, 38, 28, 6, 24, 601],
  [36, 362, 38, 28, 6, 23, 602],
  [218, 558, 36, 26, 6, 22, 603],
  [44, 856, 38, 28, 6, 23, 604],
  [172, 796, 34, 24, 5, 21, 605],
];

function buildPuffs(clusters) {
  const puffs = [];
  for (const [cx, cy, sx, sy, count, baseR, seed] of clusters) {
    puffs.push({
      x: cx,
      y: mod(cy, CLOUD_H),
      rx: baseR * (1.1 + hash(seed, 0, 21) * 0.2),
      ry: baseR * (0.95 + hash(seed, 0, 23) * 0.2),
      lobesA: 3 + Math.floor(hash(seed, 0, 29) * 3), // 3..5 varied lobes (never identical flowers!)
      lobesB: 6 + Math.floor(hash(seed, 0, 31) * 3), // 6..8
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
  // Broad SE lower-tier cloud under-skirts cradling every upper sunlit bank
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
 * Paint Plane 1 (royal-cerulean sky + faint fractured distant patchwork) and Plane 2 (two-tier cumulus deck)
 * strictly using P.ramps.sky codes (100% waterCodes = cloud_abyss).
 */
export function paintSkyAndClouds(r, W, H, { skyRamp, wyOfR }) {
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
        // Gentle crease (-0.08) so overlapping sunlit domes fuse into monumental billowing cloud continents!
        const lit = up.lit - (up.crease ? 0.08 : 0);
        let c;
        if (up.h < 0.20 && lit < 0.08) c = C1;
        else if (lit >= 0.76) c = C5;      // crisp warm-cream sunlit crown rim
        else if (lit >= 0.30) c = C4;      // calm warm-cream main body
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
        } else if (hasMaskAt(upperMask, px - 9, rowR + 9) || hasMaskAt(upperMask, px - 6, rowR + 6)) {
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

      // Plane 1: Rich royal-cerulean-to-indigo void + faint dark fractured distant land/sea patchwork far below!
      const inNearVoidSh = hasMaskAt(lowerMask, px - 6, rowR + 6) || hasMaskAt(upperMask, px - 8, rowR + 8);
      const inFarVoidSh = hasMaskAt(lowerMask, px - 12, rowR + 12) || hasMaskAt(upperMask, px - 15, rowR + 15);
      const ef = distantEarthField(lx, wy);
      let c;
      if (inNearVoidSh) {
        c = S0;
        shadowCount++;
      } else if (inFarVoidSh) {
        c = ef > 0.25 ? S0 : S1;
        shadowCount++;
      } else if (ef > 0.42) {
        // Very calm, low-contrast distant landmass shelf seen through royal-blue atmosphere
        // Keep a subtle dark shoreline step (S5) and quiet interior (S6), never bright!
        c = ef > 0.68 ? S6 : S5;
      } else if (ef > 0.22) {
        // Faint atmospheric coastal shallows merging into deep royal indigo sea
        c = S1;
      } else if (ef > -0.22) {
        // Rich royal-cerulean deep sky/sea void
        c = S2;
      } else if (ef > -0.68) {
        // Sunlit royal-cerulean atmospheric depth band in wide open sky chasms
        c = S3;
      } else {
        // Bright royal-cerulean atmospheric horizon glow in the deepest open sky windows
        c = S4;
      }
      r[p] = c;
      skyCount++;
    }
  }

  return { upperCount, lowerCount, skyCount, shadowCount };
}
