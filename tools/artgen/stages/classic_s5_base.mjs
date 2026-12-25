// Coded exact-geometry military complex painter for Classic Stage 5 (wave 8 task q6).
// Runs during `landPass(r, W, H, ctx)` on the whole-stage palette-code raster (W=272, H=273*16=4368, south-first R=wy+8).
// Top-left key light (-x, +R); hard cast shadows lower-right (+x, -R).
// Never mutates water/solid classification (water pixels only ever receive CODE.DEEP_SH shadow; land stays land).
import { hash, valueNoise } from '../../tilegen/stage/lattice.mjs';
import { CODE, distanceField } from '../../tilegen/stage/sea.mjs';

const COL_W = 270 / 20;

// 5x7 crisp pixel digits for runway markings ("05" south threshold, "23" north threshold)
const DIGITS_5X7 = {
  '0': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
};

/**
 * Paint the coded Olive Military Complex architecture:
 * - Organic irregular olive grove breaks (missing-tree clearings, dry-stone terrace walls, shaded wooded gullies)
 * - Sun-bleached straw scuffs & red-earth vehicle tracks
 * - Weathered runway with expansion joints, asphalt patches, heavy tyre skids, painted numbers (05/23),
 *   parked-aircraft stains, TWO E-W taxiway crossings, burnt-out hangar row, and muted fuel-farm berm
 * - Solid dark-roofed Command Depot roof blocks (replaces X-lattice scaffolding!)
 * - Shadowed barracks rows (strong dark mass per screen) & E-W cross features every ~1.5 screens
 */
export function paintMilitaryComplex(r, W, H, { P, sem, landmarks, spawns, isWaterCode }) {
  const K = P.K;
  const O = P.ramps.olive; // 0..4 olive canopy, 5..8 sun-bleached straw dry grass
  const E = P.ramps.earth; // 0..3 red earth, 4..7 limestone, 8..11 sandbag/paint
  const B = P.ramps.base;  // 0..3 dark roof, 4..6 asphalt/joint, 7..8 warm concrete, 9..10 camo net

  const [O0, O1, O2, O3, O4, G0, G1, G2, G3] = O;
  const [E0, E1, E2, E3, L0, L1, L2, L3, SB0, SB1, SB2, SB3] = E;
  const [RF0, RF1, RF2, RF3, A0, A1, A2, C0, C1, N0, N1] = B;

  const isOliveCode = (c) => c === O0 || c === O1 || c === O2 || c === O3 || c === O4;
  const isGrassCode = (c) => c === G0 || c === G1 || c === G2 || c === G3;
  const isLimestoneCode = (c) => c === L0 || c === L1 || c === L2 || c === L3;
  const isConcreteCode = (c) => c === C0 || c === C1 || c === A2;
  const isRedEarthCode = (c) => c === E0 || c === E1 || c === E2 || c === E3;

  // Unified crisp 1x shadow darkening map for every terrain code (applied strictly once via `shadowed` mask)
  const SHADE = new Map([
    [G3, G0], [G2, G0], [G1, L0], [G0, E0],
    [O4, O2], [O3, O1], [O2, O0], [O1, O0], [O0, K],
    [E3, E0], [E2, E0], [E1, E0], [E0, K],
    [L3, L0], [L2, L0], [L1, RF2], [L0, RF1],
    [SB3, SB0], [SB2, L0], [SB1, RF2], [SB0, RF1],
    [C1, A2], [C0, A2], [A2, A0], [A1, A0], [A0, RF0],
    [RF3, RF1], [RF2, RF0], [RF1, K], [RF0, K],
    [N1, O1], [N0, O0],
  ]);

  // Deduplication mask so overlapping shadow sweeps (k = 1..shadowLen) never compound SHADE multiple times!
  const shadowed = new Uint8Array(W * H);

  const inB = (x, R) => x >= 0 && x < W && R >= 0 && R < H;
  const get = (x, R) => (inB(x, R) ? r[R * W + x] : 0);
  const putLand = (x, R, c) => {
    if (!inB(x, R)) return;
    const p = R * W + x;
    if (isWaterCode(r[p])) return; // NEVER flip water -> land
    r[p] = c;
    shadowed[p] = 0; // Freshly painted architecture/terrain starts lit and can receive one clean cast shadow
  };
  const putShadow = (x, R) => {
    if (!inB(x, R)) return;
    const p = R * W + x;
    if (shadowed[p]) return;
    const cur = r[p];
    if (isWaterCode(cur)) {
      if (cur < CODE.FOAM) r[p] = CODE.DEEP_SH;
      shadowed[p] = 1;
      return;
    }
    const s = SHADE.get(cur);
    if (s !== undefined) {
      r[p] = s;
      shadowed[p] = 1;
    }
  };

  const lmBoxes = landmarks.map((l) => ({
    x0: l.x + 1 - 6, x1: l.x + 1 + l.w + 6,
    R0: (l.y - l.h) + 8 - 6, R1: l.y + 8 + 6,
  }));
  const spawnPts = spawns.map((s) => ({ x: Math.round(s.x) + 1, R: Math.round(s.y) + 8, id: s.id }));

  function boxClear(x0, R0, w, h, { spawnPad = 24, lmPad = 0, allowWater = false, allowOlive = false } = {}) {
    if (x0 < 2 || x0 + w > W - 2 || R0 < 12 || R0 + h > H - 12) return false;
    const x1 = x0 + w, R1 = R0 + h;
    for (const b of lmBoxes) {
      if (x0 < b.x1 + lmPad && x1 > b.x0 - lmPad && R0 < b.R1 + lmPad && R1 > b.R0 - lmPad) return false;
    }
    for (const s of spawnPts) {
      if (s.x >= x0 - spawnPad && s.x <= x1 + spawnPad && s.R >= R0 - spawnPad && s.R <= R1 + spawnPad) return false;
    }
    if (!allowWater || !allowOlive) {
      for (let R = R0 - 2; R < R1 + 2; R += 2) {
        for (let x = x0 - 2; x < x1 + 2; x += 2) {
          if (!inB(x, R)) continue;
          const c = r[R * W + x];
          if (!allowWater && isWaterCode(c)) return false;
          if (!allowOlive && isOliveCode(c)) return false;
        }
      }
    }
    return true;
  }

  const built = new Uint8Array(W * H);
  const markBuilt = (x0, R0, w, h) => {
    for (let R = Math.max(0, R0); R < Math.min(H, R0 + h); R++) {
      for (let x = Math.max(0, x0); x < Math.min(W, x0 + w); x++) built[R * W + x] = 1;
    }
  };
  const touchesBuilt = (x0, R0, w, h, pad = 2) => {
    for (let R = Math.max(0, R0 - pad); R < Math.min(H, R0 + h + pad); R += 2) {
      for (let x = Math.max(0, x0 - pad); x < Math.min(W, x0 + w + pad); x += 2) {
        if (built[R * W + x]) return true;
      }
    }
    return false;
  };

  // ── 1. Smooth limestone terraces & red-earth tracks; enrich olive groves with dry-stone walls, gaps & gully shade ──
  function smoothRegion(mask, R0, flipIn, flipOut) {
    const N = W * H;
    const dOut = distanceField(mask, W, H);
    const inv = new Uint8Array(N);
    for (let p = 0; p < N; p++) inv[p] = mask[p] ^ 1;
    const dIn = distanceField(inv, W, H);
    const sd = new Float32Array(N);
    for (let p = 0; p < N; p++) sd[p] = mask[p] ? Math.min(dIn[p], 6) : -Math.min(dOut[p], 6);
    const tmp = new Float32Array(N), bl = new Float32Array(N);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let a = 0, n = 0;
        for (let k = -R0; k <= R0; k++) { const xx = x + k; if (xx >= 0 && xx < W) { a += sd[y * W + xx]; n++; } }
        tmp[y * W + x] = a / n;
      }
    }
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let a = 0, n = 0;
        for (let k = -R0; k <= R0; k++) { const yy = y + k; if (yy >= 0 && yy < H) { a += tmp[yy * W + x]; n++; } }
        bl[y * W + x] = a / n;
      }
    }
    for (let p = 0; p < N; p++) {
      if (isWaterCode(r[p]) || Math.abs(sd[p]) > 5) continue;
      const want = bl[p] > 0 ? 1 : 0;
      if (want === mask[p]) continue;
      const c = want ? flipIn(r[p]) : flipOut(r[p]);
      if (c < 0) continue;
      r[p] = c;
      mask[p] = want;
    }
  }

  // 1a. Smooth limestone terrace outlines
  {
    const lsMask = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p++) lsMask[p] = isLimestoneCode(r[p]) ? 1 : 0;
    smoothRegion(lsMask, 4, (c) => (isGrassCode(c) ? L2 : -1), (c) => (isLimestoneCode(c) ? G2 : -1));
    const dLs = distanceField(lsMask, W, H);
    for (let p = 0; p < W * H; p++) {
      if (!lsMask[p] && dLs[p] > 0 && dLs[p] <= 5 && (r[p] === G0 || r[p] === G1)) r[p] = G2;
    }
  }
  // 1b. Smooth red-earth tracks & paint subtle parallel dusty wheel ruts
  {
    const reMask = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p++) reMask[p] = isRedEarthCode(r[p]) ? 1 : 0;
    smoothRegion(reMask, 3, (c) => (isGrassCode(c) ? E2 : -1), (c) => (isRedEarthCode(c) ? G2 : -1));
    for (let R = 8; R < H - 8; R++) {
      let x = 2;
      while (x < W - 2) {
        if (!reMask[R * W + x]) { x++; continue; }
        let ex = x;
        while (ex + 1 < W - 2 && reMask[R * W + ex + 1]) ex++;
        const span = ex - x + 1;
        if (span >= 14 && span <= 46) {
          const mid = (x + ex) >> 1;
          for (const offset of [-5, 5]) {
            const rx = mid + offset;
            if (rx > x + 2 && rx < ex - 2) {
              putLand(rx, R, (((R & 15) + offset) % 4 === 0) ? E0 : E1);
              putLand(rx - 1, R, (((R & 15) + offset) % 4 === 2) ? E3 : E2);
            }
          }
          // Warm ochre dust down centreline (16 px periodic for clean tile dedupe!)
          if (hash(mid & 15, (R & 15) >> 2, 573) < 0.42) { putLand(mid, R, E3); putLand(mid - 1, R, E3); }
        }
        x = ex + 1;
      }
    }
  }

  // 1c. Organic olive grove breaks: carve irregular missing-tree soil pockets, dry-stone terrace walls, and wooded-gully shade!
  {
    // Carve scattered irregular missing-tree pockets inside larger olive groves (breaking any residual repetition!)
    const CLEARINGS = [
      { cx: 28, r: 24, rx: 11, ry: 9 },
      { cx: 48, r: 29, rx: 10, ry: 8 },
      { cx: 22, r: 53, rx: 10, ry: 9 },
      { cx: 122, r: 63, rx: 12, ry: 9 },
      { cx: 238, r: 114, rx: 11, ry: 8 },
      { cx: 24, r: 164, rx: 10, ry: 9 },
      { cx: 242, r: 163, rx: 10, ry: 8 },
      { cx: 26, r: 182, rx: 11, ry: 8 },
      { cx: 240, r: 206, rx: 11, ry: 9 },
      { cx: 24, r: 225, rx: 10, ry: 8 },
      { cx: 242, r: 231, rx: 11, ry: 9 },
    ];
    for (const cl of CLEARINGS) {
      const cR = cl.r * 16 + 12;
      for (let dy = -cl.ry; dy <= cl.ry; dy++) for (let dx = -cl.rx; dx <= cl.rx; dx++) {
        const x = cl.cx + dx, R = cR + dy;
        if (!inB(x, R) || !isOliveCode(get(x, R))) continue;
        const wob = (valueNoise(x, R, 5, 641) - 0.5) * 0.45;
        const d2 = (dx / cl.rx) ** 2 + (dy / cl.ry) ** 2 + wob;
        if (d2 < 0.85) {
          // Expose shaded straw + terracotta scuff floor inside the missing-tree pocket (SE shaded by NW canopy!)
          const inCanopyShade = dx < 2 && dy > -2;
          const scuffed = valueNoise(x, R, 4, 642) > 0.62;
          putLand(x, R, inCanopyShade ? O0 : scuffed ? E2 : (d2 > 0.55 ? G0 : G1));
        }
      }
    }

    // Terraced dry-stone retaining walls breaking hillside olive groves naturally:
    // trees sit on the upper terrace (+R) behind the limestone wall, casting shade over a 4 px open soil ledge below (-R)!
    const GROVE_WALLS = [
      { x0: 2, x1: 68, r: 26 },
      { x0: 2, x1: 58, r: 54 },
      { x0: 84, x1: 168, r: 62 },
      { x0: 206, x1: 268, r: 130 },
      { x0: 2, x1: 58, r: 166 },
      { x0: 216, x1: 268, r: 207 },
      { x0: 2, x1: 56, r: 226 },
      { x0: 216, x1: 268, r: 231 },
    ];
    for (const gw of GROVE_WALLS) {
      const baseR = gw.r * 16 + 10;
      for (let x = gw.x0; x <= gw.x1; x++) {
        const R = baseR + Math.round(2.5 * Math.sin(x * 0.075 + gw.r));
        if (!inB(x, R)) continue;
        const c = get(x, R);
        if (!isOliveCode(c) && !isGrassCode(c) && !isLimestoneCode(c)) continue;
        if (isWaterCode(c)) continue;
        // Open lower terrace soil ledge (4 px south of wall) so canopies step back cleanly instead of being sliced by a stripe!
        for (let d = 1; d <= 5; d++) {
          if (inB(x, R - d) && isOliveCode(get(x, R - d))) {
            putLand(x, R - d, d <= 2 ? G0 : d === 3 ? G1 : ((x + d) % 5 === 0 ? E2 : G2));
          }
        }
        putLand(x, R + 2, ((x + gw.r) % 7 === 0) ? L2 : L3); // sunlit limestone terrace coping
        putLand(x, R + 1, ((x * 3 + gw.r) % 5 === 0) ? L0 : L1); // weathered dry-stone block course
        putLand(x, R, ((x + gw.r) % 4 === 0) ? L1 : L0);         // broken stone foot (not a solid dark line)
        putShadow(x + 1, R - 1);
        putShadow(x + 2, R - 2);
        putShadow(x + 2, R - 3);
      }
    }

    // Deepen wooded-gully dark masses (48 px periodic matching olive macro blocks so tiles dedupe cleanly!)
    const GULLY_BANDS = [
      { x0: 2, x1: 268, R0: 36 * 16 + 6, R1: 41 * 16 + 6 },
      { x0: 196, x1: 268, R0: 126 * 16 + 6, R1: 135 * 16 + 6 },
      { x0: 2, x1: 66, R0: 220 * 16 + 6, R1: 231 * 16 + 6 },
    ];
    for (const gb of GULLY_BANDS) {
      for (let R = gb.R0; R < gb.R1; R++) {
        const pR = R % 48;
        for (let x = gb.x0; x < gb.x1; x++) {
          if (!inB(x, R)) continue;
          const c = get(x, R);
          const px = x % 48;
          if (c === O4) putLand(x, R, O3);
          else if (c === O3 && valueNoise(px, pR, 6, 651) < 0.58) putLand(x, R, O2);
          else if (c === O2 && valueNoise(px, pR, 5, 652) < 0.45) putLand(x, R, O0);
        }
      }
    }
  }

  // 1d. Calm wind-swept straw tufts & sparse warm red-earth scuffs on open dry grass (32 px tile-aligned periodic!)
  {
    for (let R = 12; R < H - 12; R += 4) {
      const pR = R & 31;
      for (let x = 4; x < W - 4; x += 4) {
        const c = get(x, R);
        if (c !== G2 && c !== G3) continue;
        const px = x & 31;
        const nScuff = valueNoise(px, pR, 8, 661);
        const h = hash(px, pR, 662);
        if (nScuff > 0.68 && h < 0.22) {
          putLand(x, R, E3);
          if (h < 0.10 && isGrassCode(get(x + 1, R))) putLand(x + 1, R, E2);
          if (h < 0.06 && isGrassCode(get(x, R - 1))) putLand(x, R - 1, G1);
        } else if (nScuff < 0.34 && h < 0.22) {
          putLand(x, R, G1);
          if (isGrassCode(get(x - 1, R + 1))) putLand(x - 1, R + 1, G3);
        }
      }
    }
  }

  // 1e. Grove hard cast shadows (5 px SE for stronger depth) & limestone terrace dry-stone walls
  let terraceWalls = 0, groveShadows = 0;
  {
    const src = r.slice();
    const sAt = (x, R) => (inB(x, R) ? src[R * W + x] : 0);
    for (let R = 2; R < H - 2; R++) {
      for (let x = 2; x < W - 2; x++) {
        const p = R * W + x;
        const c = src[p];
        if (isWaterCode(c)) continue;

        if (!isOliveCode(c) && (isGrassCode(c) || isLimestoneCode(c) || c === E2 || c === E3)) {
          let hit = false;
          for (let k = 1; k <= 5 && !hit; k++) {
            if (isOliveCode(sAt(x - k, R + k))) hit = true;
          }
          if (hit) {
            putShadow(x, R);
            groveShadows++;
            continue;
          }
        }

        if (isLimestoneCode(c)) {
          const dropS = !isLimestoneCode(sAt(x, R - 1)) && !isWaterCode(sAt(x, R - 1));
          const dropE = !isLimestoneCode(sAt(x + 1, R)) && !isWaterCode(sAt(x + 1, R));
          const dropS2 = !isLimestoneCode(sAt(x, R - 2)) && !isWaterCode(sAt(x, R - 2));
          const dropE2 = !isLimestoneCode(sAt(x + 2, R)) && !isWaterCode(sAt(x + 2, R));
          const litN = !isLimestoneCode(sAt(x, R + 1)) || !isLimestoneCode(sAt(x - 1, R));
          if (dropS || dropE) {
            r[p] = L0;
            terraceWalls++;
          } else if (dropS2 || dropE2) {
            r[p] = ((x + R * 2) % 7 === 0) ? L0 : L1;
          } else if (litN) {
            r[p] = L3;
          } else if (!isLimestoneCode(sAt(x, R + 2)) || !isLimestoneCode(sAt(x - 2, R))) {
            r[p] = L3;
          }
        } else if (isGrassCode(c) || c === E2 || c === E3) {
          if (isLimestoneCode(sAt(x - 1, R + 1)) || isLimestoneCode(sAt(x - 2, R + 2)) || isLimestoneCode(sAt(x - 3, R + 3))) {
            putShadow(x, R);
          }
        }
      }
    }
  }

  // ── 2. Drawing primitives for military complex architecture ────────────────────────────────────────────────────

  function paintSandbagLine(x0, R0, len, horiz = true) {
    for (let i = 0; i < len; i++) {
      const bx = horiz ? x0 + i : x0;
      const bR = horiz ? R0 : R0 + i;
      const seam = (i % 4) === 0;
      if (horiz) {
        putLand(bx, bR + 2, seam ? SB1 : SB3);
        putLand(bx, bR + 1, seam ? SB0 : SB2);
        putLand(bx, bR, seam ? L0 : SB1);
        putShadow(bx + 1, bR - 1);
        putShadow(bx + 2, bR - 2);
      } else {
        putLand(bx, bR, seam ? SB1 : SB3);
        putLand(bx + 1, bR, seam ? SB0 : SB2);
        putLand(bx + 2, bR, seam ? L0 : SB1);
        putShadow(bx + 3, bR - 1);
        putShadow(bx + 4, bR - 2);
      }
    }
  }

  function paintBuilding(x0, R0, w, h, { style = 'pitched', shadowLen = 10, sandbagS = false } = {}) {
    for (let R = R0; R < R0 + h; R++) {
      for (let x = x0; x < x0 + w; x++) {
        for (let k = 1; k <= shadowLen; k++) {
          const sx = x + k, sR = R - k;
          if (sx >= x0 && sx < x0 + w && sR >= R0 && sR < R0 + h) continue;
          putShadow(sx, sR);
        }
      }
    }
    const midR = R0 + (h >> 1);
    const midX = x0 + (w >> 1);
    const horizRidge = w >= h;
    for (let R = R0; R < R0 + h; R++) {
      for (let x = x0; x < x0 + w; x++) {
        const isN = R === R0 + h - 1, isS = R === R0;
        const isW = x === x0, isE = x === x0 + w - 1;
        let c = RF1;
        if (isS || isE) {
          c = K;
        } else if (isN || isW) {
          c = RF3;
        } else if (style === 'burnt_hangar') {
          // Bombed-out charred hangar bay: collapsed corrugated ribs over blackened scorched floor (bold dark mass!)
          const rib = ((R - R0) % 7 === 0) || ((x - x0) % 10 === 0);
          const collapsed = valueNoise(x, R, 6, 677) < 0.56;
          if (collapsed) {
            c = rib ? RF1 : ((x + R) % 5 === 0 ? RF0 : K);
          } else {
            c = ((x - x0) % 3 === 0) ? RF2 : RF1;
          }
          // Sunlit broken west wall rim
          if (x === x0 + 1 || R === R0 + h - 2) c = (hash(x, R, 678) < 0.7) ? C0 : RF0;
        } else if (style === 'shed') {
          const rib = horizRidge ? ((x - x0) % 4 === 0) : ((R - R0) % 4 === 0);
          const litHalf = horizRidge ? R >= midR : x <= midX;
          c = litHalf ? (rib ? RF3 : RF2) : (rib ? RF0 : RF1);
          if ((horizRidge && R === midR) || (!horizRidge && x === midX)) c = RF3;
          if (R === R0 + 1 && ((x - x0) % 8 >= 2 && (x - x0) % 8 <= 5)) c = RF0;
        } else {
          // Pitched dark-slate barracks roof (strong dark mass with crisp bright ridge)
          if (horizRidge) {
            if (R === midR) c = RF3;
            else if (R === midR - 1) c = RF0;
            else if (R > midR) c = ((x - x0) % 6 === 0) ? RF1 : RF2;
            else c = ((x - x0) % 6 === 0) ? RF0 : RF1;
            if (R === midR + 2 && ((x - x0) % 10 === 4 || (x - x0) % 10 === 5) && x > x0 + 2 && x < x0 + w - 3) c = A2;
          } else {
            if (x === midX) c = RF3;
            else if (x === midX + 1) c = RF0;
            else if (x < midX) c = ((R - R0) % 6 === 0) ? RF1 : RF2;
            else c = ((R - R0) % 6 === 0) ? RF0 : RF1;
          }
        }
        putLand(x, R, c);
      }
    }
    if (sandbagS) paintSandbagLine(x0 - 1, R0 - 3, w + 2, true);
    markBuilt(x0 - 2, R0 - (sandbagS ? 4 : 2), w + shadowLen + 2, h + 4);
  }

  /** Paint a muted concrete cistern / fuel-farm containment berm with horizontal slate pipes (NO red fuel-depot tanks!). */
  function paintFuelFarmBerm(x0, R0, w, h) {
    for (let R = R0; R < R0 + h; R++) for (let x = x0; x < x0 + w; x++) {
      for (let k = 1; k <= 6; k++) {
        const sx = x + k, sR = R - k;
        if (sx >= x0 && sx < x0 + w && sR >= R0 && sR < R0 + h) continue;
        putShadow(sx, sR);
      }
    }
    for (let R = R0; R < R0 + h; R++) for (let x = x0; x < x0 + w; x++) {
      const lx = x - x0, lR = R - R0;
      const wall = lx <= 1 || lx >= w - 2 || lR <= 1 || lR >= h - 2;
      if (wall) {
        putLand(x, R, (lR === 0 || lx === w - 1) ? K : (lR === h - 1 || lx === 0) ? L3 : C0);
      } else {
        // Dark shaded sump floor with 2 horizontal weathered slate-and-concrete pipe conduits
        const inBay = lx >= 4 && lx <= w - 5;
        const pipe1 = inBay && lR >= 4 && lR <= 8;
        const pipe2 = inBay && lR >= h - 9 && lR <= h - 5;
        if (pipe1 || pipe2) {
          const py = pipe1 ? lR - 4 : lR - (h - 9);
          const seam = (lx % 8) === 0;
          putLand(x, R, py === 4 ? L3 : py === 3 ? C1 : py === 2 ? (seam ? A0 : A2) : py === 1 ? A1 : K);
        } else {
          putLand(x, R, (lx === 2 || lR === h - 3) ? RF0 : RF1);
        }
      }
    }
    markBuilt(x0 - 1, R0 - 1, w + 7, h + 2);
  }

  function paintAmmoDump(x0, R0, w, h) {
    for (let R = R0; R < R0 + h; R++) for (let x = x0; x < x0 + w; x++) {
      for (let k = 1; k <= 5; k++) {
        const sx = x + k, sR = R - k;
        if (sx >= x0 && sx < x0 + w && sR >= R0 && sR < R0 + h) continue;
        putShadow(sx, sR);
      }
    }
    for (let R = R0; R < R0 + h; R++) for (let x = x0; x < x0 + w; x++) {
      const edgeN = R >= R0 + h - 2, edgeS = R <= R0 + 1;
      const edgeW = x <= x0 + 1, edgeE = x >= x0 + w - 2;
      if (edgeN || edgeS || edgeW || edgeE) {
        const seam = ((x + R) % 3) === 0;
        const c = (edgeN || edgeW) ? (seam ? SB1 : SB3) : (seam ? SB0 : SB2);
        putLand(x, R, (R === R0 || x === x0 + w - 1) ? SB0 : c);
      } else {
        const ridge = Math.abs(R - (R0 + (h >> 1))) <= 1 || Math.abs(x - (x0 + (w >> 1))) <= 1;
        const pat = ((x * 3 + R * 5) & 7) < 3;
        putLand(x, R, ridge ? N1 : pat ? N0 : O2);
      }
    }
    markBuilt(x0 - 1, R0 - 1, w + 6, h + 2);
  }

  function paintAntennaPad(cx, cR) {
    const rPad = 7;
    for (let dy = -rPad; dy <= rPad; dy++) for (let dx = -rPad; dx <= rPad; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > rPad + 3) continue;
      const edgeNW = dx === -rPad || dy === rPad || Math.abs(dx) + Math.abs(dy) === rPad + 3 && dx <= 0 && dy >= 0;
      const edgeSE = dx === rPad || dy === -rPad || Math.abs(dx) + Math.abs(dy) === rPad + 3 && dx >= 0 && dy <= 0;
      putLand(cx + dx, cR + dy, edgeSE ? A2 : edgeNW ? SB3 : C1);
    }
    for (let k = 1; k <= 14; k++) {
      putShadow(cx + k, cR - k);
      putShadow(cx + k + 1, cR - k);
    }
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      putLand(cx + dx, cR + dy, (dx === 2 || dy === -2) ? K : (dx === -2 || dy === 2) ? SB3 : A2);
    }
    putLand(cx, cR, SB3);
    putLand(cx - 1, cR + 1, SB3);
    putLand(cx + 1, cR - 1, K);
    markBuilt(cx - rPad - 1, cR - rPad - 1, rPad * 2 + 16, rPad * 2 + 2);
  }

  function paintTrenchZigZag(x0, x1, Rbase, { wireOffset = -8 } = {}) {
    const segLen = 14;
    for (let x = x0; x <= x1; x++) {
      const seg = Math.floor((x - x0) / segLen);
      const u = (x - x0) % segLen;
      const dy = (seg & 1) === 0 ? Math.round((u / segLen) * 5) : Math.round(((segLen - u) / segLen) * 5);
      const R = Rbase + dy;
      if (!inB(x, R) || isWaterCode(get(x, R)) || isOliveCode(get(x, R)) || isOliveCode(get(x, R + 3)) || isOliveCode(get(x, R - 3)) || built[R * W + x]) continue;
      let inLm = false;
      for (const b of lmBoxes) if (x >= b.x0 && x <= b.x1 && R >= b.R0 && R <= b.R1) { inLm = true; break; }
      if (inLm) continue;
      putLand(x, R + 3, (x % 4 === 0) ? SB1 : SB3);
      putLand(x, R + 2, (x % 4 === 0) ? SB0 : SB2);
      putLand(x, R + 1, K);
      putLand(x, R, RF0);
      putLand(x, R - 1, (x % 3 === 0) ? E0 : E1);
      putLand(x, R - 2, E2);
      const wR = R + wireOffset;
      if (inB(x, wR) && !isWaterCode(get(x, wR)) && !isOliveCode(get(x, wR)) && !built[wR * W + x]) {
        const zig = ((x & 3) === 0 || (x & 3) === 2) ? 0 : ((x & 3) === 1 ? 1 : -1);
        putLand(x, wR + zig, (x % 6 === 0) ? A2 : K);
        if ((x % 8) === 0) putLand(x, wR, E0);
      }
    }
  }

  // ── 2b. Ground hospital_tents cleanly onto concrete hardstand aprons (no half-grass split or wall overlap) ────
  for (const lm of landmarks) {
    if (!/hospital_tents/.test(lm.id)) continue;
    const px0 = lm.x + 1 - 3;
    const px1 = lm.x + 1 + lm.w + 3;
    const pR0 = (lm.y - lm.h) + 8 - 3;
    const pR1 = lm.y + 8 + 3;
    for (let R = pR0; R < pR1; R++) {
      for (let x = px0; x < px1; x++) {
        if (!inB(x, R) || isWaterCode(get(x, R))) continue;
        const dW = x - px0, dE = px1 - 1 - x;
        const dS = R - pR0, dN = pR1 - 1 - R;
        let c = C0;
        if (dN === 0 || dW === 0) c = L3;
        else if (dN === 1 || dW === 1) c = C1;
        else if (dS === 0 || dE === 0) c = A2;
        else if ((x & 15) === 0 || (R & 15) === 0) c = A2;
        putLand(x, R, c);
      }
      // Subtle 2-px SE cast shadow off the concrete apron edge onto surrounding grass/earth
      putShadow(px1, R - 1);
      putShadow(px1 + 1, R - 2);
    }
    for (let x = px0 + 1; x <= px1; x++) {
      putShadow(x, pR0 - 1);
      putShadow(x + 1, pR0 - 2);
    }
    markBuilt(px0 - 2, pR0 - 3, (px1 - px0) + 6, (pR1 - pR0) + 5);
  }

  // ── 3. Canal Bridges & E-W Gully Causeway (r38) ────────────────────────────────────────────────────────────────
  // 3a. Stone causeway crossing the E-W wooded gully at r36..40 (x=114..166)
  {
    const cx0 = 114, cx1 = 166, R0 = 36 * 16 + 4, R1 = 41 * 16 + 8;
    for (let R = R0; R < R1; R++) {
      for (let k = 1; k <= 5; k++) putShadow(cx1 + k - 1, R - Math.min(k, 3));
      for (let x = cx0; x < cx1; x++) {
        const wE = x - cx0, eE = cx1 - 1 - x;
        let c = C0;
        if (wE === 0) c = L3;
        else if (wE === 1) c = C1;
        else if (eE === 0) c = K;
        else if (eE === 1) c = A2;
        else if ((R % 16) === 0) c = A2;
        else if (Math.abs(x - ((cx0 + cx1) >> 1)) === 6 && (R % 5 !== 0)) c = A2; // worn tyre track
        putLand(x, R, c);
      }
    }
    markBuilt(cx0 - 1, R0, cx1 - cx0 + 6, R1 - R0);
  }

  // 3b. Moat Crossing Bridges #1 and #2
  const BRIDGES = [
    { r0: 75, r1: 77, c0: 8, c1: 11 },
    { r0: 145, r1: 147, c0: 10, c1: 13 },
  ];
  for (const br of BRIDGES) {
    const bx0 = Math.round(br.c0 * COL_W) + 1;
    const bx1 = Math.round((br.c1 + 1) * COL_W) + 1;
    const R0 = br.r0 * 16 + 8 - 4;
    const R1 = (br.r1 + 1) * 16 + 8 + 4;
    for (let R = R0; R < R1; R++) {
      for (let k = 1; k <= 9; k++) putShadow(bx1 + k - 1, R - Math.min(k, 4));
    }
    const midX = (bx0 + bx1) >> 1;
    for (let R = R0; R < R1; R++) {
      for (let x = bx0; x < bx1; x++) {
        if (!inB(x, R) || isWaterCode(get(x, R))) continue;
        const westEdge = x - bx0;
        const eastEdge = bx1 - 1 - x;
        let c = A1;
        if (westEdge === 0) c = L3;
        else if (westEdge <= 2) c = C1;
        else if (westEdge === 3) c = A2;
        else if (eastEdge === 0) c = K;
        else if (eastEdge <= 2) c = (R % 6 === 0) ? A2 : C0;
        else if (eastEdge === 3) c = A0;
        else if (Math.abs(x - midX) <= 0 && ((R >> 2) & 1) === 0) c = SB3;
        else if ((R - R0) % 16 === 0) c = A0;
        putLand(x, R, c);
      }
    }
    markBuilt(bx0 - 2, R0 - 2, bx1 - bx0 + 10, R1 - R0 + 4);
  }

  // ── 4. Weathered Operational Airstrip (r189..261): joints, patches, tyre skids, 05/23 numbers, stains & 2 E-W taxiways ─
  const RWY_X0 = 72;
  const RWY_X1 = 200;
  const RWY_R0 = 189 * 16 + 8;
  const RWY_R1 = 262 * 16 + 8;
  const RWY_MID = (RWY_X0 + RWY_X1) >> 1;

  // Two East-West Taxiway Crossings spanning full width across runway (j=213..215 & j=239..241)
  const TAXIWAYS = [
    { R0: 213 * 16 + 4, R1: 216 * 16 + 4 },
    { R0: 239 * 16 + 4, R1: 242 * 16 + 4 },
  ];
  const inTaxiway = (R) => TAXIWAYS.some((tw) => R >= tw.R0 && R < tw.R1);

  // Varied irregular asphalt/tarmac repair patches along the runway (matte weathered tar patches painted UNDER white lines!)
  const RWY_PATCHES = [
    { x: 92, R: RWY_R0 + 112, w: 30, h: 20, tone: A0 },
    { x: 146, R: RWY_R0 + 196, w: 26, h: 30, tone: A0 },
    { x: 94, R: RWY_R0 + 252, w: 40, h: 22, tone: A0 },
    { x: 140, R: RWY_R0 + 332, w: 34, h: 26, tone: A0 },
    { x: 90, R: RWY_R0 + 492, w: 28, h: 30, tone: A0 },
    { x: 144, R: RWY_R0 + 576, w: 34, h: 24, tone: A0 },
    { x: 100, R: RWY_R0 + 640, w: 38, h: 26, tone: A0 },
    { x: 148, R: RWY_R0 + 744, w: 26, h: 28, tone: A0 },
    { x: 92, R: RWY_R0 + 912, w: 36, h: 22, tone: A0 },
    { x: 138, R: RWY_R0 + 998, w: 32, h: 24, tone: A0 },
  ];

  // Parked-aircraft dark oil/exhaust stains along runway turnouts & concrete hardstands
  const AIRCRAFT_STAINS = [
    { cx: 112, cR: RWY_R0 + 150, rx: 10, ry: 7 },
    { cx: 162, cR: RWY_R0 + 310, rx: 11, ry: 8 },
    { cx: 108, cR: RWY_R0 + 530, rx: 12, ry: 7 },
    { cx: 160, cR: RWY_R0 + 704, rx: 10, ry: 8 },
    { cx: 114, cR: RWY_R0 + 948, rx: 11, ry: 7 },
    { cx: 36, cR: 214 * 16 + 12, rx: 9, ry: 6 },
    { cx: 234, cR: 214 * 16 + 12, rx: 9, ry: 6 },
    { cx: 36, cR: 240 * 16 + 12, rx: 9, ry: 6 },
    { cx: 234, cR: 240 * 16 + 12, rx: 9, ry: 6 },
  ];

  function paintRunwayDigits(str, cx, baseR, scaleX = 3, scaleY = 3) {
    const totalW = str.length * (5 * scaleX) + (str.length - 1) * 4;
    let ox = cx - (totalW >> 1);
    for (const ch of str) {
      const g = DIGITS_5X7[ch];
      if (!g) continue;
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 5; col++) {
          if (g[row][col] !== '1') continue;
          // North-up: row 0 is top (higher R), row 6 is bottom (lower R)
          for (let sy = 0; sy < scaleY; sy++) for (let sx = 0; sx < scaleX; sx++) {
            const px = ox + col * scaleX + sx;
            const pR = baseR + (6 - row) * scaleY + sy;
            // Subtle worn asphalt scuffing through paint
            if (hash(px, pR, 681) < 0.08) continue;
            putLand(px, pR, SB3);
          }
        }
      }
      ox += 5 * scaleX + 4;
    }
  }

  // 4a. Main runway surface (expansion joints, longitudinal slab seams, shoulders, thresholds, aiming bars, tyre skids)
  {
    // 4a. Base asphalt & weathered repair patches FIRST so expansion joints, tyre skids & white markings sit NATURALLY on top!
    for (let R = RWY_R0; R < RWY_R1; R++) {
      const tw = inTaxiway(R);
      for (let x = RWY_X0; x < RWY_X1; x++) {
        if (!inB(x, R) || isWaterCode(get(x, R))) continue;
        const dxL = x - RWY_X0;
        const dxR = RWY_X1 - 1 - x;
        let c = A1;
        if (!tw && (dxL < 8 || dxR < 8)) {
          c = (dxL === 0 || dxR === 7) ? L3 : (dxR === 0 || dxL === 7) ? A2 : C0;
          if ((R & 31) === 0 && dxL > 0 && dxR > 0) c = A2;
        } else if (!tw && (dxL === 8 || dxR === 8)) {
          c = A0;
        }
        putLand(x, R, c);
      }
    }

    // 4b. Organic matte weathered tar/asphalt repair patches (mottled edge, NO diagonal pinstripes or hard hatch outlines!)
    for (const pt of RWY_PATCHES) {
      for (let R = pt.R; R < pt.R + pt.h; R++) {
        if (inTaxiway(R)) continue;
        for (let x = pt.x; x < pt.x + pt.w; x++) {
          if (x <= RWY_X0 + 13 || x >= RWY_X1 - 14) continue;
          const dEdge = Math.min(x - pt.x, pt.x + pt.w - 1 - x, R - pt.R, pt.R + pt.h - 1 - R);
          // Gently chip patch corners & borders so repairs read as poured tarmac, not steel hatches
          if (dEdge === 0 && hash(x, R, 675) < 0.38) continue;
          if (dEdge === 1 && hash(x, R, 676) < 0.14) continue;
          const mott = valueNoise(x, R, 5, 679);
          putLand(x, R, mott < 0.28 ? RF0 : mott > 0.84 ? A1 : pt.tone);
        }
      }
    }

    // 4c. Expansion joints, tyre touchdown skids, sidelines, piano keys, aiming bars & centreline OVER the patches!
    for (let R = RWY_R0; R < RWY_R1; R++) {
      const tw = inTaxiway(R);
      for (let x = RWY_X0 + 9; x < RWY_X1 - 9; x++) {
        if (!inB(x, R) || isWaterCode(get(x, R))) continue;
        const dxL = x - RWY_X0;
        const dxR = RWY_X1 - 1 - x;
        const dxC = Math.abs(x - RWY_MID);
        if (!tw && (dxL === 11 || dxR === 11)) {
          putLand(x, R, SB3);
          continue;
        }
        // Transverse slab expansion joints (every 32 px, tile-aligned!) + longitudinal concrete-panel joints
        const pR32 = R & 31;
        if (pR32 === 0) putLand(x, R, A0);
        else if (pR32 === 1 && hash(x >> 2, pR32, 683) < 0.30 && get(x, R) === A1) putLand(x, R, A2);
        if (!tw && dxC === 26 && (pR32 % 4 !== 0) && get(x, R) === A1) putLand(x, R, A0);

        // Heavy rubber tyre touchdown skid marks in south & north touchdown zones + rollout wear (32 px tile-aligned!)
        const inTouchS = R >= RWY_R0 + 48 && R <= RWY_R0 + 230;
        const inTouchN = R >= RWY_R1 - 240 && R <= RWY_R1 - 52;
        if (!tw && (inTouchS || inTouchN)) {
          const skidBand = (dxC >= 12 && dxC <= 23) || (dxC >= 3 && dxC <= 7);
          if (skidBand && hash(x, pR32 >> 2, 685) < 0.44) putLand(x, R, (hash(x, pR32, 686) < 0.38) ? RF0 : A0);
        } else if (!tw && dxC >= 14 && dxC <= 20 && hash(x, pR32 >> 3, 687) < 0.24) {
          putLand(x, R, A0);
        }

        // Threshold piano keys near south & north ends
        const inSouthKeys = R >= RWY_R0 + 14 && R <= RWY_R0 + 34;
        const inNorthKeys = R >= RWY_R1 - 38 && R <= RWY_R1 - 18;
        if ((inSouthKeys || inNorthKeys) && dxL >= 15 && dxR >= 15 && ((x - RWY_X0) % 10 < 5)) {
          putLand(x, R, SB3);
        } else if (!tw && R >= RWY_R0 + 40 && R <= RWY_R1 - 44) {
          const inAimS = R >= RWY_R0 + 158 && R <= RWY_R0 + 186;
          const inAimN = R >= RWY_R1 - 190 && R <= RWY_R1 - 162;
          if ((inAimS || inAimN) && dxC >= 18 && dxC <= 29) putLand(x, R, SB3);
          const inTz1 = R >= RWY_R0 + 290 && R <= RWY_R0 + 308;
          const inTz2 = R >= RWY_R0 + 686 && R <= RWY_R0 + 704;
          if ((inTz1 || inTz2) && ((dxC >= 20 && dxC <= 24) || (dxC >= 28 && dxC <= 32))) putLand(x, R, SB3);
          const inMidDigits = R >= RWY_R0 + 324 && R <= RWY_R0 + 354;
          const clearCenter = R > RWY_R0 + 110 && R < RWY_R1 - 115 && !inAimS && !inAimN && !inMidDigits;
          if (clearCenter && dxC <= 1 && ((R >> 3) & 1) === 0) putLand(x, R, SB3);
        }
      }
    }

    // 4d. Paint TWO full-width East-West Taxiway Crossings (x=0..W) with smooth curved fillets & hold-short bars!
    for (const tw of TAXIWAYS) {
      const midR = (tw.R0 + tw.R1) >> 1;
      for (let R = tw.R0; R < tw.R1; R++) {
        for (let x = 0; x < W; x++) {
          if (!inB(x, R) || isWaterCode(get(x, R))) continue;
          const dS = R - tw.R0, dN = tw.R1 - 1 - R;
          const inRwy = x >= RWY_X0 + 8 && x < RWY_X1 - 8;
          let c = A1;
          if (!inRwy) {
            if (dS === 0 || dN === 0) c = A0;
            else if (dS === 2 || dN === 2) c = SB2;
            else if (Math.abs(R - midR) <= 0 && ((x >> 3) & 1) === 0) c = SB3;
            else if ((x % 20) === 0) c = A0;
            if (((x >= 61 && x <= 63) || (x === 65) || (x >= 207 && x <= 209) || (x === 205)) && dS >= 4 && dN >= 4) {
              c = (x === 65 || x === 205) ? (((R >> 2) & 1) === 0 ? SB3 : A1) : SB3;
            }
            putLand(x, R, c);
          } else {
            if (dS === 1 || dN === 1) putLand(x, R, A0);
            else if (Math.abs(R - midR) <= 0 && ((x >> 3) & 1) === 0 && Math.abs(x - RWY_MID) > 10) putLand(x, R, SB2);
          }
        }
      }
      // Smooth curved 12 px concave fillets at all 4 runway-taxiway intersections (no pointy wedges!)
      const rad = 12;
      for (const sx of [RWY_X0, RWY_X1 - 1]) {
        const dirX = sx === RWY_X0 ? -1 : 1;
        for (const [sR, dirR] of [[tw.R0, -1], [tw.R1 - 1, 1]]) {
          const cx = sx + dirX * rad, cR = sR + dirR * rad;
          for (let d = 1; d <= rad; d++) for (let k = 0; k <= rad; k++) {
            const fx = sx + dirX * k, fR = sR + dirR * d;
            const dist = Math.hypot(fx - cx, fR - cR);
            if (dist >= rad - 0.5) {
              if (inB(fx, fR)) putLand(fx, fR, dist <= rad + 0.8 ? A0 : A1);
            }
          }
        }
      }
      markBuilt(0, tw.R0 - 4, W, tw.R1 - tw.R0 + 8);
    }

    // 4e. Paint crisp runway numbers ("05" south, "23" north) + subtle weathered mid-runway distance marker "5" near r205!
    paintRunwayDigits('05', RWY_MID, RWY_R0 + 54, 3, 3);
    paintRunwayDigits('23', RWY_MID, RWY_R1 - 96, 3, 3);
    paintRunwayDigits('05', RWY_MID, RWY_R0 + 332, 2, 2);

    // 4f. Paint parked-aircraft dark oil/exhaust drip stains
    for (const st of AIRCRAFT_STAINS) {
      for (let dy = -st.ry; dy <= st.ry; dy++) for (let dx = -st.rx; dx <= st.rx; dx++) {
        const x = st.cx + dx, R = st.cR + dy;
        if (!inB(x, R) || isWaterCode(get(x, R))) continue;
        const d2 = (dx / st.rx) ** 2 + (dy / st.ry) ** 2 + (hash(x, R, 691) - 0.5) * 0.35;
        if (d2 < 0.78) {
          const cur = get(x, R);
          if (cur === A1 || cur === A2 || cur === C0 || cur === C1) {
            putLand(x, R, d2 < 0.36 ? RF0 : (cur === C0 || cur === C1 ? A2 : A0));
          }
        }
      }
    }
  }

  // ── 4f. Solid Dark-Roofed Command Depot Blocks (sem === 14 = 'o', REPLACES X-lattice scaffolding!) ──────────────
  // Merge contiguous horizontal runs of kind 14 into solid architectural depot roof blocks with lids, skylights & SE shadows!
  {
    for (let sr = 0; sr < sem.length; sr++) {
      let sc = 0;
      while (sc < 20) {
        if (sem[sr][sc] !== 14) { sc++; continue; }
        let ec = sc;
        while (ec + 1 < 20 && sem[sr][ec + 1] === 14) ec++;
        const x0 = Math.round(sc * COL_W) + 1;
        const x1 = Math.round((ec + 1) * COL_W) + 1;
        const R0 = sr * 16 + 8;
        const R1 = R0 + 16;
        const bw = x1 - x0;
        // 7 px hard SE cast shadow
        for (let R = R0; R < R1; R++) for (let x = x0; x < x1; x++) {
          for (let k = 1; k <= 7; k++) {
            if (x + k >= x1 || R - k < R0) putShadow(x + k, R - k);
          }
        }
        // Solid dark-slate industrial depot block with sunlit NW parapet, raised recessed roof lids & subtle vents (NO X-cross!)
        for (let R = R0; R < R1; R++) {
          for (let x = x0; x < x1; x++) {
            const lx = x - x0, lR = R - R0;
            let c = RF1; // deep dark slate depot roof mass
            if (lx === bw - 1 || lR === 0) c = K;          // sharp SE shadow edge
            else if (lx === 0 || lR === 15) c = C1;        // crisp sunlit NW concrete parapet coping
            else if (lx === 1 || lR === 14) c = RF3;       // inner lit roof bevel
            else if (lx === bw - 2 || lR === 1) c = RF0;   // deep inner shadow bevel
            else {
              // Raised modular roof lids every 18 px (solid lidded blocks, NOT scaffolding!)
              const segX = lx % 18;
              const inLid = segX >= 3 && segX <= 14 && lR >= 4 && lR <= 11;
              if (inLid) {
                if (segX === 14 || lR === 4) c = RF0;
                else if (segX === 3 || lR === 11) c = RF3;
                else if (lR >= 6 && lR <= 9 && (segX === 6 || segX === 11)) c = A2; // vent skylight bar
                else c = RF2;
              } else if (segX === 0) {
                c = RF0; // clean block seam
              }
            }
            putLand(x, R, c);
          }
        }
        markBuilt(x0, R0, bw + 6, 16);
        sc = ec + 1;
      }
    }
  }

  // ── 5. Bunker curtain walls & bright sandbag revetments along semantic wall 'q' (kind 16) ──────────────────────
  let bunkerSegments = 0;
  {
    for (let sr = 0; sr < sem.length; sr++) {
      let sc = 0;
      while (sc < 20) {
        if (sem[sr][sc] !== 16) { sc++; continue; }
        let ec = sc;
        while (ec + 1 < 20 && sem[sr][ec + 1] === 16) ec++;
        const lenCols = ec - sc + 1;
        const x0 = Math.round(sc * COL_W) + 1;
        const x1 = Math.round((ec + 1) * COL_W) + 1;
        const R0 = sr * 16 + 8;
        if (lenCols >= 3) {
          const gate = (sr === 78 || sr === 79) ? [Math.round(8 * COL_W) + 1, Math.round(12 * COL_W) + 1]
            : (sr === 148 || sr === 149) ? [Math.round(10 * COL_W) + 1, Math.round(14 * COL_W) + 1]
            : null;
          const spans = gate ? [[x0, Math.min(x1, gate[0])], [Math.max(x0, gate[1]), x1]].filter(([a, b]) => b - a >= 8) : [[x0, x1]];
          const h = 11;
          for (const [sx0, sx1] of spans) {
            const w = sx1 - sx0;
            // Skip short flank wall stubs if a landmark sits directly over them (prevents hospital_tents / wall collisions!)
            if (lenCols <= 5 && lmBoxes.some((b) => sx0 < b.x1 && sx1 > b.x0 && R0 < b.R1 && R0 + h + 4 > b.R0)) continue;
            // Also clear space on west runway burnt-hangar apron (r203..211, x < 68)
            if (sr >= 203 && sr <= 211 && sx1 <= 70) continue;
            // Skip short flank wall stubs that would embed awkwardly right inside an olive canopy grove!
            if (lenCols <= 5) {
              let olPx = 0, totPx = 0;
              for (let x = sx0; x < sx1; x += 3) { totPx++; if (isOliveCode(get(x, R0 + 6))) olPx++; }
              if (totPx > 0 && olPx >= totPx * 0.4) continue;
            }
            for (let R = R0 + 2; R < R0 + 2 + h; R++) {
              for (let x = sx0; x < sx1; x++) {
                for (let k = 1; k <= 7; k++) {
                  const rx = x + k, sR = R - k;
                  if (rx >= sx0 && rx < sx1 && sR >= R0 + 2 && sR < R0 + 2 + h) continue;
                  putShadow(rx, sR);
                }
              }
            }
            for (let R = R0 + 2; R < R0 + 2 + h; R++) {
              for (let x = sx0; x < sx1; x++) {
                const lR = R - (R0 + 2);
                const buttress = ((x - sx0) % 28) < 10;
                let c = buttress ? RF1 : RF2;
                if (lR === h - 1 || x === sx0) c = L3;
                else if (lR === h - 2) c = C1;
                else if (lR === 0 || x === sx1 - 1) c = K;
                else if (lR === 1) c = RF0;
                else if (buttress && lR >= 4 && lR <= 7 && ((x - sx0) % 28 >= 3 && (x - sx0) % 28 <= 6)) c = RF0;
                putLand(x, R, c);
              }
            }
            paintSandbagLine(sx0, R0 - 1, w, true);
            markBuilt(sx0, R0 - 2, w + 7, h + 4);
            bunkerSegments++;
          }
        } else if (lenCols <= 2 && sr >= 18 && sr <= 67 && sc === 13) {
          if (sr === 30 || sr === 31 || sr === 44 || sr === 45 || (sr >= 36 && sr <= 40)) {
            sc = ec + 1;
            continue;
          }
          const isBastion = (sr % 8) === 2 || (sr % 8) === 3;
          const wx0 = isBastion ? x0 - 2 : x0 + 2;
          const ww = isBastion ? 14 : 8;
          for (let R = R0; R < R0 + 16; R++) {
            for (let x = wx0; x < wx0 + ww; x++) {
              for (let k = 1; k <= (isBastion ? 9 : 6); k++) {
                if (x + k >= wx0 + ww) putShadow(x + k, R - Math.min(k, 5));
              }
            }
          }
          for (let R = R0; R < R0 + 16; R++) {
            for (let x = wx0; x < wx0 + ww; x++) {
              const lx = x - wx0;
              let c = isBastion ? RF1 : RF2;
              if (lx === 0) c = L3;
              else if (lx === 1) c = C1;
              else if (lx === ww - 1) c = K;
              else if (lx === ww - 2) c = RF0;
              putLand(x, R, c);
            }
          }
          paintSandbagLine(wx0 - 3, R0, 16, false);
          markBuilt(wx0 - 4, R0, ww + 12, 16);
          bunkerSegments++;
        }
        // Note: isolated 1-cell wall stubs are intentionally NOT painted as tiny square target-like casemate boxes!
        sc = ec + 1;
      }
    }
  }

  // ── 6. Authored shadowed barracks rows, burnt-out hangar row, fuel farm berm, ammo dumps, radar pads & trenches ─
  let buildingsPlaced = 0, dumpsPlaced = 0, antennasPlaced = 0;

  // Burnt-out / bombed hangar row on west runway flank (r203 & r209 — bold dark mass + aviation storytelling visible in `late`!)
  for (const hr of [203, 209]) {
    const R0 = hr * 16 + 6;
    if (boxClear(8, R0, 52, 26, { spawnPad: 14, lmPad: 2, allowOlive: true }) && !touchesBuilt(8, R0, 52, 26, 2)) {
      paintBuilding(8, R0, 52, 26, { style: 'burnt_hangar', shadowLen: 11 });
      buildingsPlaced++;
    }
  }

  // Muted industrial fuel-farm / cistern berm on upper-west runway flank (r244..248)
  {
    const R0 = 244 * 16 + 10;
    if (boxClear(10, R0, 48, 28, { spawnPad: 18, lmPad: 4, allowOlive: true }) && !touchesBuilt(10, R0, 48, 28, 2)) {
      paintFuelFarmBerm(10, R0, 48, 28);
      dumpsPlaced++;
    }
  }

  // Shadowed barracks rows & vehicle sheds (strong dark value mass on EVERY screen!)
  const BUILDING_PLANS = [
    // Screen 1: Opening outer bastion (paired dark barracks flanking parade ground)
    { x: 64, r: 2, w: 46, h: 17, style: 'pitched', shadowLen: 11, sandbagS: true },
    { x: 158, r: 2, w: 48, h: 17, style: 'shed', shadowLen: 11, sandbagS: true },
    { x: 64, r: 5, w: 40, h: 15, style: 'shed', shadowLen: 10 },
    // Screen 2: Outer complex west & east shadowed barracks rows (strong dark mass on `start`!)
    { x: 10, r: 13, w: 46, h: 18, style: 'pitched', shadowLen: 11, sandbagS: true },
    { x: 10, r: 16, w: 42, h: 16, style: 'shed', shadowLen: 10 },
    { x: 230, r: 13, w: 28, h: 42, style: 'pitched', shadowLen: 10 },
    { x: 210, r: 21, w: 46, h: 17, style: 'shed', shadowLen: 11, sandbagS: true },
    { x: 210, r: 24, w: 46, h: 16, style: 'pitched', shadowLen: 10 },
    { x: 210, r: 28, w: 44, h: 16, style: 'shed', shadowLen: 10 },
    // Screen 3: Mid-outer complex north of E-W wooded gully
    { x: 212, r: 46, w: 44, h: 17, style: 'pitched', shadowLen: 11 },
    { x: 212, r: 50, w: 44, h: 16, style: 'shed', shadowLen: 10 },
    { x: 10, r: 59, w: 44, h: 17, style: 'shed', shadowLen: 11, sandbagS: true },
    { x: 10, r: 64, w: 44, h: 16, style: 'pitched', shadowLen: 10 },
    { x: 212, r: 62, w: 44, h: 16, style: 'shed', shadowLen: 10 },
    { x: 20, r: 71, w: 46, h: 15, style: 'shed', shadowLen: 10, sandbagS: true },
    { x: 192, r: 71, w: 46, h: 15, style: 'pitched', shadowLen: 10, sandbagS: true },
    // Screen 4: Bastion islands between moats
    { x: 18, r: 81, w: 42, h: 15, style: 'pitched', shadowLen: 10, sandbagS: true },
    { x: 208, r: 81, w: 42, h: 15, style: 'pitched', shadowLen: 10 },
    { x: 22, r: 92, w: 44, h: 16, style: 'shed', shadowLen: 10, sandbagS: true },
    { x: 204, r: 92, w: 42, h: 16, style: 'pitched', shadowLen: 10 },
    // Screen 5-6: East moat embankment shadowed barracks
    { x: 202, r: 120, w: 48, h: 16, style: 'shed', shadowLen: 11, sandbagS: true },
    { x: 202, r: 139, w: 44, h: 16, style: 'pitched', shadowLen: 10, sandbagS: true },
    // Screen 7-8: Grand inner parade ground + E-W cross-road barracks row (r174..176!)
    { x: 62, r: 159, w: 46, h: 16, style: 'pitched', shadowLen: 11 },
    { x: 62, r: 164, w: 46, h: 16, style: 'pitched', shadowLen: 11 },
    { x: 160, r: 159, w: 48, h: 16, style: 'shed', shadowLen: 11, sandbagS: true },
    { x: 160, r: 170, w: 46, h: 16, style: 'pitched', shadowLen: 10 },
    { x: 12, r: 175, w: 54, h: 17, style: 'shed', shadowLen: 11, sandbagS: true },
    { x: 188, r: 175, w: 62, h: 17, style: 'pitched', shadowLen: 11, sandbagS: true },
    // Screen 9-11: Runway flank shadowed barracks rows (clear of burnt hangars, taxiways & olive gullies!)
    { x: 210, r: 194, w: 44, h: 16, style: 'shed', shadowLen: 11 },
    { x: 210, r: 218, w: 46, h: 17, style: 'pitched', shadowLen: 11, sandbagS: true },
    { x: 8, r: 233, w: 48, h: 17, style: 'pitched', shadowLen: 11, sandbagS: true },
    { x: 210, r: 245, w: 46, h: 17, style: 'pitched', shadowLen: 11, sandbagS: true },
    { x: 210, r: 249, w: 46, h: 16, style: 'shed', shadowLen: 10 },
  ];
  for (const b of BUILDING_PLANS) {
    const R0 = b.r * 16 + 8;
    if (!boxClear(b.x, R0, b.w, b.h, { spawnPad: 22, lmPad: 4 })) continue;
    if (touchesBuilt(b.x, R0, b.w, b.h, 3)) continue;
    paintBuilding(b.x, R0, b.w, b.h, b);
    buildingsPlaced++;
  }

  // Ammo dumps under camo netting
  const DUMP_PLANS = [
    { x: 120, r: 14, w: 28, h: 16 },
    { x: 96, r: 58, w: 26, h: 16 },
    { x: 148, r: 103, w: 28, h: 14 },
    { x: 154, r: 124, w: 24, h: 14 },
    { x: 112, r: 161, w: 28, h: 16 },
    { x: 216, r: 222, w: 26, h: 15 },
    { x: 216, r: 254, w: 26, h: 15 },
  ];
  for (const d of DUMP_PLANS) {
    const R0 = d.r * 16 + 8;
    if (!boxClear(d.x, R0, d.w, d.h, { spawnPad: 22, lmPad: 4 })) continue;
    if (touchesBuilt(d.x, R0, d.w, d.h, 2)) continue;
    paintAmmoDump(d.x, R0, d.w, d.h);
    dumpsPlaced++;
  }

  // Radar & antenna fields
  const ANTENNA_PADS = [
    [164, 5], [184, 5],
    [234, 33], [250, 34],
    [156, 82], [174, 82],
    [166, 154], [184, 154],
    [236, 188], [252, 190],
    [28, 229], [46, 231],
  ];
  for (const [cx, sr] of ANTENNA_PADS) {
    const cR = sr * 16 + 16;
    if (!boxClear(cx - 8, cR - 8, 16, 16, { spawnPad: 22, lmPad: 4 })) continue;
    if (touchesBuilt(cx - 8, cR - 8, 16, 16, 2)) continue;
    paintAntennaPad(cx, cR);
    antennasPlaced++;
  }

  // Trench zig-zags & barbed wire lines across open approaches
  const TRENCHES = [
    { x0: 18, x1: 110, r: 9 },
    { x0: 160, x1: 252, r: 9 },
    { x0: 26, x1: 112, r: 46 },
    { x0: 20, x1: 120, r: 73 },
    { x0: 155, x1: 252, r: 102 },
    { x0: 145, x1: 248, r: 116 },
    { x0: 145, x1: 248, r: 136 },
    { x0: 36, x1: 122, r: 156 },
    { x0: 156, x1: 244, r: 156 },
    { x0: 212, x1: 258, r: 229 },
  ];
  for (const tr of TRENCHES) {
    paintTrenchZigZag(tr.x0, tr.x1, tr.r * 16 + 12);
  }

  // ── 7. Concrete hardstand parade markings, quay bollards & oil weathering ───────────────────────────────────────
  let markings = 0;
  for (let sr = 107; sr <= 143; sr += 4) {
    const bR = sr * 16 + 14;
    if (!boxClear(142, bR - 2, 6, 6, { spawnPad: 14, lmPad: 4 })) continue;
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) {
      putLand(144 + dx, bR + dy, (dx === 0 && dy === 2) ? SB3 : (dx === 2 || dy === 0) ? K : RF2);
    }
    putShadow(147, bR - 1); putShadow(147, bR); putShadow(146, bR - 1);
  }

  for (let R = 24; R < H - 24; R += 48) {
    for (let x = 28; x < W - 28; x += 56) {
      if (R >= RWY_R0 - 16 && R <= RWY_R1 + 16 && x >= RWY_X0 - 8 && x <= RWY_X1 + 8) continue;
      if (!boxClear(x - 14, R - 8, 28, 16, { spawnPad: 0, lmPad: 8 })) continue;
      let allConc = true;
      for (let dy = -6; dy <= 6 && allConc; dy += 2) {
        for (let dx = -12; dx <= 12 && allConc; dx += 3) {
          const p = (R + dy) * W + (x + dx);
          if (built[p] || !isConcreteCode(r[p])) allConc = false;
        }
      }
      if (!allConc || hash(x, R, 559) > 0.48) continue;
      for (let k = 0; k < 5; k++) {
        putLand(x - 10 + k, R + 5, SB3); putLand(x - 10, R + 5 - k, SB3);
        putLand(x + 10 - k, R + 5, SB3); putLand(x + 10, R + 5 - k, SB3);
        putLand(x - 10 + k, R - 5, SB3); putLand(x - 10, R - 5 + k, SB3);
        putLand(x + 10 - k, R - 5, SB3); putLand(x + 10, R - 5 + k, SB3);
      }
      if (hash(x, R, 560) < 0.48) {
        putLand(x - 1, R, A2); putLand(x, R, A2); putLand(x + 1, R, A2); putLand(x, R - 1, A2);
      }
      markings++;
    }
  }

  return { terraceWalls, groveShadows, bunkerSegments, buildingsPlaced, dumpsPlaced, antennasPlaced, markings };
}
