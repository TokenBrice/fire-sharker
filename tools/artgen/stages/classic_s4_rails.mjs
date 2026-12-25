// Classic Stage 4 ("Chasm & Rail Yards", task g4 + q5 overhaul) coded architectural, chamfered cliff & rail pass.
// Runs inside `landPass` on the whole-stage code raster (272 x 4368, R = worldY + 8, north = +R, east = +x).
// Light from top-left (-x, +R); hard cast shadows fall lower-right (+x, -R).
import { distanceField } from '../../tilegen/stage/sea.mjs';

const COL_W = 270 / 20;

/** Convert logical playfield x (0..270) to raster column px (ORIGIN_X = -1 -> px = x + 1). */
export const xToRx = (x) => Math.round(x) + 1;
/** Convert semantic column centre (0..19) to raster column px. */
export const colToRx = (c) => Math.round((c + 0.5) * COL_W) + 1;
/** Convert semantic row r to raster row range [R0, R1) (worldY = 16*r..16*(r+1), R = worldY + 8). */
export const rowToR = (r) => r * 16 + 8;

/**
 * Authored N-S rail tracks covering every semantic `v` rail corridor AND every `enemy_rail_*` spawn in S4_EVENTS.
 */
export const S4_TRACKS = [
  { id: 'west_viaduct', rx: 16, r0: 128, r1: 204 },
  { id: 'main_w', rx: colToRx(8), r0: 74, r1: 271 },
  { id: 'main_c', rx: colToRx(9), r0: 82, r1: 129 },
  { id: 'yard_c', rx: colToRx(9), r0: 218, r1: 264, yard: true, depotSouth: true },
  { id: 'main_e', rx: colToRx(10), r0: 74, r1: 226 },
  { id: 'siding_c11', rx: colToRx(11), r0: 117, r1: 132, spur: true },
  { id: 'east_viaduct', rx: colToRx(13), r0: 118, r1: 161 },
  { id: 'yard_w1', rx: 45, r0: 205, r1: 271, yard: true, depotSouth: true },
  { id: 'yard_w2', rx: 69, r0: 205, r1: 271, yard: true, depotSouth: true },
  { id: 'yard_e1', rx: 215, r0: 209, r1: 265, yard: true, depotSouth: true },
  { id: 'yard_e2', rx: 233, r0: 209, r1: 265, yard: true, depotSouth: true },
];

/**
 * q5: Authored E-W steel rail transfer spurs overlaid along 100% of every `enemy_rail_*` unit's full eastward
 * `scroll_ground` path in S4_EVENTS (spawns at x0, drifts +70 px east at constant row r).
 * Also serves as bold east-west cross features breaking up the vertical rail corridor!
 */
export const S4_EW_SPURS = [
  { r: 84, x0: 108, x1: 222 },   // r=84 flak_car x2 (c=8,10 -> x=115..212)
  { r: 91, x0: 108, x1: 222 },   // r=91 cannon_car (c=10 -> x=142..212)
  { r: 110, x0: 108, x1: 208 },  // r=110 locomotive (c=9 -> x=128..198)
  { r: 123, x0: 136, x1: 262 },  // r=123 flak_car x2 (c=11,13 -> x=155..252)
  { r: 140, x0: 108, x1: 222 },  // r=140 cannon_car (c=10 -> x=142..212)
  { r: 162, x0: 108, x1: 222 },  // r=162 locomotive (c=10 -> x=142..212)
  { r: 192, x0: 108, x1: 222 },  // r=192 flak_car x2 (c=8,10 -> x=115..212)
  { r: 211, x0: 108, x1: 238 },  // r=211 locomotive (c=10 -> x=142..212, crosses bastion to east yard!)
  { r: 238, x0: 108, x1: 220 },  // r=238 cannon_car (c=9 -> x=128..198, links main_w to yard_e1!)
  { r: 260, x0: 108, x1: 220 },  // r=260 flak_car (c=8 -> x=115..185, links main_w to yard_e1!)
];

/** Heavy crawler compacted gravel service aprons (keeps tracked crawlers grounded on industrial pads). */
const S4_CRAWLER_PADS = [
  { r: 97, rx: colToRx(4) },
  { r: 169, rx: colToRx(15) },
  { r: 218, rx: 93, hw: 14 },
  { r: 253, rx: colToRx(14) },
];

const S4_CROSSOVERS = [
  [colToRx(8), 80, colToRx(9), 84],
  [colToRx(10), 112, colToRx(13), 119],
  [colToRx(10), 116, colToRx(11), 120],
  [colToRx(11), 128, colToRx(10), 131],
  [colToRx(8), 194, colToRx(10), 198],
  [colToRx(10), 220, colToRx(9), 224],
  [69, 224, colToRx(8), 228],
  [colToRx(9), 258, colToRx(8), 262],
  [69, 250, colToRx(8), 254],
];

const S4_GANTRIES = [
  { r: 89, x0: 100, x1: 158 },
  { r: 107, x0: 100, x1: 158 },
  { r: 167, x0: 100, x1: 158 },
  { r: 226, x0: 30, x1: 144 },
  { r: 249, x0: 30, x1: 248 },
];

const S4_CHASM_SPANS = [
  { r: 24, x0: 2, x1: 174 },
  { r: 56, x0: 144, x1: 264 },
];

const S4_SIDE_TUNNELS = [
  { rx: 186, r: 74, stub: 16 },
  { rx: 66, r: 78, stub: 16 },
  { rx: 16, r: 204, stub: 0 },
  { rx: 186, r: 206, stub: 8 },
];

function makeShadeMap(C) {
  const { K, V, P, R, S, B, G, M } = C;
  return new Map([
    [P[5], P[1]], [P[4], P[0]], [P[3], P[0]], [P[2], R[0]], [P[1], R[0]], [P[0], R[0]],
    [R[3], R[0]], [R[2], R[0]], [R[1], V[6]], [R[0], K],
    [S[3], S[0]], [S[2], S[0]], [S[1], S[0]], [S[0], K],
    [B[3], B[1]], [B[2], B[0]], [B[1], B[0]], [B[0], K],
    [G[5], G[2]], [G[4], G[1]], [G[3], G[1]], [G[2], G[0]], [G[1], G[0]], [G[0], K],
    [M[2], M[0]], [M[1], G[1]], [M[0], G[0]],
    [V[7], V[6]], [V[6], K], [V[5], V[2]], [V[4], V[1]], [V[3], V[0]], [V[2], V[0]], [V[1], V[0]], [V[0], V[0]],
  ]);
}

/** Two-pass separable box blur over a Float32Array (W x H) for crisp SDF chamfering of staircase canyon rims! */
function boxBlur(src, W, H, rad) {
  const N = W * H;
  const tmp = new Float32Array(N);
  const dst = new Float32Array(N);
  for (let y = 0; y < H; y++) {
    let a = 0, n = 0;
    for (let k = 0; k <= rad && k < W; k++) { a += src[y * W + k]; n++; }
    for (let x = 0; x < W; x++) {
      tmp[y * W + x] = a / n;
      if (x + rad + 1 < W) { a += src[y * W + x + rad + 1]; n++; }
      if (x - rad >= 0) { a -= src[y * W + x - rad]; n--; }
    }
  }
  for (let x = 0; x < W; x++) {
    let a = 0, n = 0;
    for (let k = 0; k <= rad && k < H; k++) { a += tmp[k * W + x]; n++; }
    for (let y = 0; y < H; y++) {
      dst[y * W + x] = a / n;
      if (y + rad + 1 < H) { a += tmp[(y + rad + 1) * W + x]; n++; }
      if (y - rad >= 0) { a -= tmp[(y - rad) * W + x]; n--; }
    }
  }
  return dst;
}

/**
 * Main coded pass for Classic Stage 4.
 * Modifies `raster` in place (Uint8Array W x H, south-first R = 0..H-1, x = 0..W-1).
 * Never touches `isWaterCode` pixels so semantic water/solid agreement stays 100%.
 */
export function paintStage4Architecture(raster, W, H, ctx) {
  const { C, isWaterCode, chasmMask, rockMask, bastionMask, landmarks = [], textures } = ctx;
  const { K, V, P, R: Rc, B, G, M, S } = C;
  const { CLIFF_TEX, ROCK_TEX, TRENCH_TEX } = textures;
  const shade = makeShadeMap(C);
  const N = W * H;
  const inb = (x, R) => x >= 0 && x < W && R >= 0 && R < H;
  const canWrite = (x, R) => inb(x, R) && !isWaterCode(raster[R * W + x]);
  const put = (x, R, code) => { if (canWrite(x, R)) raster[R * W + x] = code; };
  const castShadowPx = (x, R) => {
    if (!canWrite(x, R)) return;
    const cur = raster[R * W + x];
    raster[R * W + x] = shade.get(cur) ?? cur;
  };

  // ── 0. SDF Chamfer Smoothing on Chasm Mask (melts ALL 8px / 16px canyon rim staircases into smooth 22/45 deg!) ─
  // Preserve explicit mid-stage J-slot rail cutting trench (r=99..112, x=186..218) so blur never erodes it!
  const isJSlotBox = (x, R) => R >= rowToR(99) && R <= rowToR(112) + 8 && x >= 186 && x <= 216;
  const isJSlotFoot = (x, R) => R >= rowToR(99) && R <= rowToR(101) + 8 && x >= 174 && x <= 216;
  {
    // First carve the clean J-slot rail cutting shape into chasmMask before smoothing its corners gently
    for (let R = rowToR(99); R <= rowToR(112) + 8; R++) {
      for (let x = 174; x <= 216; x++) {
        if (!inb(x, R) || bastionMask[R * W + x] || isWaterCode(raster[R * W + x])) continue;
        if (isJSlotBox(x, R) || isJSlotFoot(x, R)) {
          chasmMask[R * W + x] = 1;
          if (rockMask) rockMask[R * W + x] = 0;
        }
      }
    }
    const dOut = distanceField(chasmMask, W, H);
    const dIn = distanceField(chasmMask.map((v) => v ^ 1), W, H);
    const sd = new Float32Array(N);
    for (let p = 0; p < N; p++) sd[p] = chasmMask[p] ? Math.min(dIn[p], 14) : -Math.min(dOut[p], 14);
    const sm = boxBlur(boxBlur(sd, W, H, 10), W, H, 7);
    for (let R = 0; R < H; R++) for (let x = 0; x < W; x++) {
      const p = R * W + x;
      if (isWaterCode(raster[p]) || bastionMask[p]) continue;
      // Keep the J-slot trench walls crisp (gentle corner chamfer only, never erode the 28px width!)
      if (R >= rowToR(98) && R <= rowToR(113) + 8 && x >= 170 && x <= 222) {
        if (Math.abs(sd[p]) <= 3.5 && sm[p] > 0.05 && !chasmMask[p]) {
          chasmMask[p] = 1;
          raster[p] = V[0];
          if (rockMask) rockMask[p] = 0;
        }
        continue;
      }
      if (Math.abs(sd[p]) > 13.5) continue;
      const want = sm[p] > 0.0 ? 1 : 0;
      if (want === chasmMask[p]) continue;
      chasmMask[p] = want;
      if (want) {
        raster[p] = V[0];
        if (rockMask) rockMask[p] = 0;
      } else {
        raster[p] = P[4];
      }
    }
  }

  // ── 1. Classify Interior Narrow Rail Cuttings (J-slot & yard trenches) vs Abyssal Gorges & Side Canyons ──────
  const dInChasm = distanceField(chasmMask.map((v) => v ^ 1), W, H);
  const dOutChasm = distanceField(chasmMask, W, H);
  const isCh = (x, R) => (inb(x, R) ? chasmMask[R * W + x] === 1 : false);

  // Only INTERIOR narrow trenches (not touching the left/right map edges, r >= 72, max half-width <= 18 px)
  // become recessed ballast/sleeper/drainage rail cuttings; edge-touching side canyons keep dramatic stratified cliffs!
  const trenchMask = new Uint8Array(N);
  {
    const seen = new Uint8Array(N);
    const stack = [];
    for (let p0 = 0; p0 < N; p0++) {
      if (!chasmMask[p0] || seen[p0]) continue;
      const comp = [];
      let maxD = 0, minR = H, touchesSide = false;
      seen[p0] = 1;
      stack.push(p0);
      while (stack.length) {
        const q = stack.pop();
        comp.push(q);
        if (dInChasm[q] > maxD) maxD = dInChasm[q];
        const qr = (q / W) | 0;
        if (qr < minR) minR = qr;
        const qx = q % W;
        if (qx <= 2 || qx >= W - 3) touchesSide = true;
        for (const nb of [q - W, q + W, qx > 0 ? q - 1 : -1, qx < W - 1 ? q + 1 : -1]) {
          if (nb >= 0 && nb < N && chasmMask[nb] && !seen[nb]) { seen[nb] = 1; stack.push(nb); }
        }
      }
      if (!touchesSide && minR >= rowToR(72) && maxD <= 20) {
        for (const q of comp) trenchMask[q] = 1;
      }
    }
    // Always classify the J-slot rail cutting (r=99..112, x=174..216) as a recessed rail trench even if it touches a side alcove
    for (let R = rowToR(98); R <= rowToR(113) + 8; R++) {
      for (let x = 172; x <= 220; x++) {
        if (inb(x, R) && chasmMask[R * W + x] && (isJSlotBox(x, R) || isJSlotFoot(x, R))) {
          trenchMask[R * W + x] = 1;
        }
      }
    }
  }

  // ── 1b. Stratified PixelLab Canyon Cliff Faces, Directional Rim Lighting, and Recessed Rail Trench Floor ───────
  const riverX = (R) => 136 + Math.round(52 * Math.sin(R * 0.0082 + 0.45) + 18 * Math.cos(R * 0.019));
  const out = raster.slice();
  let chasmPx = 0;

  for (let R = 0; R < H; R++) {
    const rcx = riverX(R);
    for (let x = 0; x < W; x++) {
      const p = R * W + x;
      if (isWaterCode(raster[p])) continue;

      if (chasmMask[p]) {
        chasmPx++;
        const d = dInChasm[p];
        const ray = (dx, dR, max) => { for (let k = 1; k <= max; k++) if (!isCh(x + dx * k, R + dR * k)) return k; return 0; };
        const up = ray(0, 1, 14);
        const left = ray(-1, 0, 10);
        const nw = ray(-1, 1, 12);
        const down = ray(0, -1, 7);
        const right = ray(1, 0, 7);

        const x64 = x & 63, y64 = (H - 1 - R) & 63;

        if (trenchMask[p]) {
          // RECESSED RAIL TRENCH CUTTING (J-slot & narrow yard cuttings):
          // Engineered masonry retaining walls, crushed charcoal-umber ballast (B[1]/B[2]), weathered
          // timber sleepers every 4 px (B[2]/B[3]), twin sunken steel rails (G[3]/G[2]), and recessed central
          // iron drainage channel with horizontal grate bars (G[2]/G[1]/V[0]), framed by a 4 px NW cast shadow.
          if (up && up <= 2) {
            out[p] = up === 1 ? M[1] : M[0];
          } else if (left && left <= 2) {
            out[p] = left === 1 ? M[0] : G[0];
          } else if (down === 1 || right === 1) {
            out[p] = M[2];
          } else {
            let lxSpan = 0, rxSpan = 0;
            while (lxSpan < 26 && isCh(x - lxSpan - 1, R) && trenchMask[R * W + (x - lxSpan - 1)]) lxSpan++;
            while (rxSpan < 26 && isCh(x + rxSpan + 1, R) && trenchMask[R * W + (x + rxSpan + 1)]) rxSpan++;
            const spanW = lxSpan + rxSpan + 1;
            const midOffset = Math.round((lxSpan - rxSpan) * 0.5);
            const absMid = Math.abs(midOffset);
            const railOff = spanW >= 22 ? 6 : 4;
            const sleeper = ((R % 4) + 4) % 4;
            const grateBar = ((R % 3) + 3) % 3 === 0;
            let fc;
            if (absMid <= 2) {
              // Central recessed iron drainage channel with horizontal grate bars
              fc = absMid === 2 ? G[2] : grateBar ? G[1] : V[0];
            } else if (absMid === railOff) {
              // Sunken twin steel rails flanking the drainage channel
              fc = midOffset < 0 ? G[3] : G[2];
            } else if ((sleeper === 1 || sleeper === 2) && absMid <= railOff + 4) {
              // Weathered creosote timber sleepers embedded across the ballast bed
              fc = sleeper === 2 ? B[3] : B[2];
            } else {
              // Crushed dark gravel ballast floor (from PixelLab trench texture pattern)
              const tCode = TRENCH_TEX[(y64 << 6) | (x64 & 63)];
              fc = (tCode === K || tCode === V[0]) ? B[1] : tCode;
            }
            // Directional NW cast shadow across the north/left edge of the recessed floor
            if ((up && up <= 4) || (left && left <= 3)) {
              out[p] = shade.get(fc) ?? B[0];
            } else {
              out[p] = fc;
            }
          }
          continue;
        }

        // WIDE ABYSSAL CANYON GORGE & SHADOWED SIDE CANYONS:
        const cliffCode = CLIFF_TEX[(y64 << 6) | x64];
        const isNorthCliff = up > 0 && up <= 9;
        const isWestCliff = left > 0 && left <= 6;
        const isSouthWall = down > 0 && down <= 5;
        const isEastWall = right > 0 && right <= 4;

        if (isNorthCliff) {
          if (up === 1) out[p] = P[3];
          else if (up <= 5) out[p] = cliffCode;
          else if (up <= 7) out[p] = shade.get(cliffCode) ?? Rc[0];
          else out[p] = V[6];
        } else if (isWestCliff && !isEastWall) {
          if (left === 1) out[p] = P[1];
          else if (left <= 4) out[p] = shade.get(cliffCode) ?? Rc[0];
          else out[p] = K;
        } else if (isSouthWall || isEastWall) {
          const dSE = Math.min(down || 99, right || 99);
          if (dSE === 1) out[p] = P[4];
          else if (dSE <= 3) out[p] = cliffCode;
          else out[p] = shade.get(cliffCode) ?? V[6];
        } else if ((up > 9 && up <= 14) || (left > 6 && left <= 10) || (nw > 0 && nw <= 12)) {
          out[p] = (up <= 11 || left <= 8) ? K : V[0];
        } else {
          let c = raster[p];
          if (c !== V[0] && c !== V[1] && c !== V[2] && c !== V[3] && c !== K) c = V[0];
          if (d < 10 && c === V[3]) c = V[1];
          if (d >= 12 && R >= 290 && R <= 950) {
            const distR = Math.abs(x - rcx);
            const rw = 3.2 + 1.0 * Math.sin(R * 0.042);
            if (distR <= rw) {
              const shimmer = ((x + (R >> 1)) % 9 === 0);
              if (distR <= 1.1 && shimmer) c = V[5];
              else if (distR <= 2.1) c = V[4];
              else c = V[3];
            } else if (distR <= rw + 2.2) {
              c = V[0];
            }
          }
          out[p] = c;
        }
      } else if (dOutChasm[p] <= 3 && !bastionMask[p]) {
        const hasChasmS = isCh(x, R - 1) || isCh(x, R - 2);
        const hasChasmE = isCh(x + 1, R) || isCh(x + 2, R);
        const hasChasmN = isCh(x, R + 1) || isCh(x, R + 2) || isCh(x, R + 3);
        const hasChasmW = isCh(x - 1, R) || isCh(x - 2, R) || isCh(x - 3, R);
        if ((hasChasmS || hasChasmE) && !(hasChasmN || hasChasmW)) {
          out[p] = (isCh(x, R - 1) || isCh(x + 1, R)) ? P[5] : P[4];
        } else if ((hasChasmN || hasChasmW) && !(hasChasmS || hasChasmE)) {
          const near1 = isCh(x, R + 1) || isCh(x - 1, R);
          const near2 = isCh(x, R + 2) || isCh(x - 2, R);
          out[p] = near1 ? P[1] : near2 ? P[2] : P[3];
        }
      }
    }
  }
  raster.set(out);

  // ── 1c. Hard SE Cast Shadows & Seamless 32px PixelLab Rock Facets on Real Rock Outcrops ONLY (zero scrub streaks!) ─
  if (rockMask) {
    // Filter out tiny isolated < 60 px specks from rockMask so only cohesive dark rock ridges cast shadows!
    const seenR = new Uint8Array(N);
    const st = [];
    for (let p0 = 0; p0 < N; p0++) {
      if (!rockMask[p0] || seenR[p0]) continue;
      const comp = [];
      seenR[p0] = 1;
      st.push(p0);
      while (st.length) {
        const q = st.pop();
        comp.push(q);
        const qx = q % W;
        for (const nb of [q - W, q + W, qx > 0 ? q - 1 : -1, qx < W - 1 ? q + 1 : -1]) {
          if (nb >= 0 && nb < N && rockMask[nb] && !seenR[nb]) { seenR[nb] = 1; st.push(nb); }
        }
      }
      if (comp.length < 60) for (const q of comp) rockMask[q] = 0;
    }

    // Collect rock shadow mask first so EVERY shadowed pixel is shaded ONCE (crisp solid shadow, ZERO checkerboard!)
    const rockShadow = new Uint8Array(N);
    for (let R = 0; R < H; R++) for (let x = 0; x < W; x++) {
      const p = R * W + x;
      if (!rockMask[p] || chasmMask[p] || bastionMask[p] || isWaterCode(raster[p])) continue;
      const x64 = x & 63, y64 = (H - 1 - R) & 63;
      const inCore = inb(x - 2, R) && rockMask[p - 2] && inb(x + 2, R) && rockMask[p + 2] && inb(x, R - 2) && rockMask[p - 2 * W] && inb(x, R + 2) && rockMask[p + 2 * W];
      if (inCore) raster[p] = ROCK_TEX[(y64 << 6) | x64];
      const edgeS = !inb(x, R - 1) || !rockMask[p - W];
      const edgeE = !inb(x + 1, R) || !rockMask[p + 1];
      if (edgeS || edgeE) {
        for (let k = 1; k <= 5; k++) {
          for (const [sx, sR] of [[x + k, R - k], [x + k, R - k + 1]]) {
            if (!inb(sx, sR) || rockMask[sR * W + sx] || chasmMask[sR * W + sx] || bastionMask[sR * W + sx]) continue;
            rockShadow[sR * W + sx] = 1;
          }
        }
      }
    }
    for (let R = 0; R < H; R++) for (let x = 0; x < W; x++) {
      if (rockShadow[R * W + x]) castShadowPx(x, R);
    }
  }

  // ── 2. Riveted Railway Bastions (`q` fortress walls) ───────────────────────────────────────────────────────────
  const isB = (x, R) => (inb(x, R) ? bastionMask[R * W + x] === 1 : false);
  let bastionPx = 0;

  const bastionShadow = new Uint8Array(N);
  for (let R = 0; R < H; R++) for (let x = 0; x < W; x++) {
    if (!bastionMask[R * W + x]) continue;
    if (isB(x + 1, R) && isB(x, R - 1)) continue;
    for (let k = 1; k <= 10; k++) {
      for (const [sx, sR] of [[x + k, R - k], [x + k, R - k + 1]]) {
        if (inb(sx, sR) && !bastionMask[sR * W + sx]) bastionShadow[sR * W + sx] = 1;
      }
    }
  }
  for (let R = 0; R < H; R++) for (let x = 0; x < W; x++) {
    if (bastionShadow[R * W + x]) castShadowPx(x, R);
  }

  for (let R = 0; R < H; R++) for (let x = 0; x < W; x++) {
    const p = R * W + x;
    if (!bastionMask[p] || isWaterCode(raster[p])) continue;
    bastionPx++;

    let dN = 0, dS = 0, dW = 0, dE = 0;
    for (let k = 1; k <= 9; k++) {
      if (!dN && !isB(x, R + k)) dN = k;
      if (!dS && !isB(x, R - k)) dS = k;
      if (!dW && !isB(x - k, R)) dW = k;
      if (!dE && !isB(x + k, R)) dE = k;
    }

    if (dS > 0 && dS <= 6) {
      const rib = ((x % 24) + 24) % 24;
      const isButtress = rib >= 10 && rib <= 13;
      if (dS === 1) raster[p] = K;
      else if (dS === 6) raster[p] = G[4];
      else if (isButtress) raster[p] = rib === 10 ? G[3] : rib === 13 ? G[0] : G[2];
      else raster[p] = (dS === 3 || x % 8 === 0) ? G[0] : G[1];
      continue;
    }
    if (dE > 0 && dE <= 3) {
      raster[p] = dE === 1 ? K : dE === 2 ? G[0] : G[1];
      continue;
    }
    if ((dN > 0 && dN <= 3) || (dW > 0 && dW <= 3)) {
      const dLit = Math.min(dN || 99, dW || 99);
      const crenel = (((x + R) >> 3) & 1) === 0;
      raster[p] = dLit === 1 ? (crenel ? M[2] : G[5]) : dLit === 2 ? G[4] : G[3];
      continue;
    }

    const lx = x & 15, ly = R & 15;
    let c = G[2];
    if (lx === 0 || ly === 0) c = G[1];
    else if (lx === 1 || ly === 15) c = G[3];
    else if ((lx === 3 || lx === 12) && (ly === 3 || ly === 12)) c = G[1];
    else if (((x >> 4) + (R >> 4)) % 3 === 0 && lx >= 5 && lx <= 10 && ly >= 5 && ly <= 10) {
      c = (lx === 5 || ly === 10) ? G[3] : (lx === 10 || ly === 5) ? G[0] : G[1];
    }
    raster[p] = c;
  }

  // ── 2b. Compacted Gravel Service Pads under Heavy Crawlers & Broken Rail Spurs under Wrecked Wagons ──────────
  for (const pad of S4_CRAWLER_PADS) {
    const cy = rowToR(pad.r) + 8;
    const hw = pad.hw ?? 18;
    for (let dy = -16; dy <= 16; dy++) for (let dx = -hw; dx <= hw; dx++) {
      const x = pad.rx + dx, R = cy + dy;
      if (!canWrite(x, R) || isCh(x, R) || isB(x, R)) continue;
      const edge = Math.abs(dx) === hw || Math.abs(dy) === 16;
      const inner = Math.abs(dx) === hw - 1 || Math.abs(dy) === 15;
      if (edge && (dx > 0 || dy < 0)) castShadowPx(x, R);
      else if (edge) put(x, R, M[2]);
      else if (inner) put(x, R, B[2]);
      else put(x, R, ((x * 5 + R * 3) & 7) === 0 ? B[2] : B[3]);
    }
  }

  // Paint a short broken/rusted rail spur right underneath every `wrecked_wagon` landmark so it reads as derailed!
  for (const lm of landmarks) {
    if (!/wrecked_wagon/.test(lm.id)) continue;
    const cx = lm.x + 1 + Math.round(lm.w * 0.45);
    const cy = lm.y + 8 - Math.round(lm.h * 0.45);
    for (let s = -22; s <= 18; s++) {
      const x = cx + s;
      const R = cy + Math.round(s * 0.35);
      if (!canWrite(x, R) || isCh(x, R)) continue;
      for (let dy = -6; dy <= 6; dy++) {
        if (Math.abs(dy) <= 5) put(x, R + dy, ((x + dy) & 3) === 0 ? B[1] : B[2]);
      }
      if ((s & 3) === 0 || (s & 3) === 1) {
        for (let dy = -4; dy <= 4; dy++) put(x, R + dy, B[0]);
      }
      if (s < 10) {
        put(x, R - 3, G[3]); put(x, R + 3, G[3]);
      }
    }
  }

  // ── 3. Steel Rail Network: E-W Transfer Spurs (100% rail enemy paths!) + N-S Mainlines + Bridges + Crossings ──
  const drawPlateauRailRow = (cx, R) => {
    const sleeper = ((R % 4) + 4) % 4;
    for (let dx = -7; dx <= 7; dx++) {
      const x = cx + dx;
      if (!canWrite(x, R)) continue;
      if (bastionMask[R * W + x]) {
        if (Math.abs(dx) <= 5) put(x, R, sleeper === 0 ? B[0] : G[1]);
        continue;
      }
      const edge = Math.abs(dx);
      if (edge === 7) {
        if (dx > 0) castShadowPx(x, R);
        else put(x, R, B[2]);
      } else {
        put(x, R, ((x * 3 + R * 5) & 7) === 0 ? B[2] : B[3]);
      }
    }
    if (sleeper === 1 || sleeper === 2) {
      for (let dx = -5; dx <= 5; dx++) {
        const x = cx + dx;
        if (!canWrite(x, R)) continue;
        put(x, R, sleeper === 2 ? (dx === 5 ? B[0] : B[2]) : (dx === 5 ? K : B[1]));
      }
    } else if (sleeper === 0) {
      for (let dx = -5; dx <= 5; dx++) put(cx + dx, R, B[0]);
    }
    for (const side of [-4, 4]) {
      put(cx + side - 1, R, G[5]);
      put(cx + side, R, G[2]);
      put(cx + side + 1, R, B[0]);
    }
  };

  // Paint E-W transfer rail spurs FIRST (ballast + sleepers + twin gleaming steel rails along every rail enemy's drift path;
  // spans recessed trenches / side chasms on a riveted steel girder rail bridge so ZERO rail cars ever float off track!)
  let ewSpurPx = 0;
  for (const sp of S4_EW_SPURS) {
    const cy = rowToR(sp.r) + 8; // exact worldY = r * 16 + 8 -> R = r * 16 + 16!
    for (let x = sp.x0; x <= sp.x1; x++) {
      if (!canWrite(x, cy)) continue;
      ewSpurPx++;
      const sleeper = ((x % 4) + 4) % 4;
      const onChasm = isCh(x, cy);
      const onBastion = isB(x, cy);
      if (onChasm) {
        // Steel girder rail bridge spanning recessed trench / gorge
        const bay = ((x % 12) + 12) % 12;
        for (let dy = -7; dy <= 7; dy++) castShadowPx(x + 4, cy + dy - 6);
        for (let dy = -6; dy <= 6; dy++) {
          if (Math.abs(dy) === 6) put(x, cy + dy, dy > 0 ? G[4] : G[1]);
          else if (sleeper === 1 || sleeper === 2) put(x, cy + dy, sleeper === 2 ? B[2] : B[1]);
          else put(x, cy + dy, bay === 0 ? G[3] : G[0]);
        }
        put(x, cy + 7, bay === 6 ? G[5] : G[3]);
        put(x, cy - 7, K);
      } else {
        for (let dy = -7; dy <= 7; dy++) {
          const R = cy + dy;
          if (!canWrite(x, R) || isCh(x, R)) continue;
          if (onBastion) {
            if (Math.abs(dy) <= 5) put(x, R, sleeper === 0 ? B[0] : G[1]);
            continue;
          }
          if (dy === -7) castShadowPx(x, R);
          else if (dy === 7) put(x, R, B[2]);
          else put(x, R, ((x * 5 + R * 3) & 7) === 0 ? B[2] : B[3]);
        }
        if (sleeper === 1 || sleeper === 2) {
          for (let dy = -5; dy <= 5; dy++) put(x, cy + dy, sleeper === 2 ? B[2] : B[1]);
        } else if (sleeper === 0) {
          for (let dy = -5; dy <= 5; dy++) put(x, cy + dy, B[0]);
        }
      }
      // Gleaming horizontal twin steel rails at cy ± 4 (with G[5] sunlit north crown + G[2] web + B[0] shadow)
      for (const side of [-4, 4]) {
        put(x, cy + side + 1, G[5]);
        put(x, cy + side, G[2]);
        put(x, cy + side - 1, B[0]);
      }
    }
    // Steel rail buffer stop at the east dead end (if not terminating on another track)
    const endX = sp.x1;
    for (let dy = -6; dy <= 6; dy++) {
      put(endX, cy + dy, Math.abs(dy) === 6 ? K : G[4]);
      put(endX + 1, cy + dy, K);
    }
  }

  const hasParallelAt = (tr, R, dir) => S4_TRACKS.some((o) => o !== tr && R >= rowToR(o.r0) && R <= rowToR(o.r1 + 1) && (o.rx - tr.rx) * dir > 0 && Math.abs(o.rx - tr.rx) <= 16);

  const drawTrussBridgeRow = (tr, R) => {
    const cx = tr.rx;
    const sleeper = ((R % 4) + 4) % 4;
    const bay = ((R % 16) + 16) % 16;
    const joinW = hasParallelAt(tr, R, -1);
    const joinE = hasParallelAt(tr, R, 1);

    for (let dx = -9; dx <= 9; dx++) {
      const isChord = (!joinW && dx <= -7) || (!joinE && dx >= 7) || Math.abs(dx) === 4;
      const isTie = sleeper === 1 || sleeper === 2;
      const isCross = bay === 0 || bay === 1 || Math.abs(dx) === Math.abs(bay - 8);
      if (isChord || isTie || isCross) {
        const sx = cx + dx + 11, sR = R - 11;
        if (inb(sx, sR) && !bastionMask[sR * W + sx]) castShadowPx(sx, sR);
      }
    }

    for (let dx = -6; dx <= 6; dx++) {
      if (sleeper === 0 || sleeper === 3) put(cx + dx, R, V[0]);
    }
    if (bay === 0 || bay === 1) {
      for (let dx = -8; dx <= 8; dx++) put(cx + dx, R, bay === 1 ? G[4] : G[1]);
    } else if (sleeper === 1 || sleeper === 2) {
      for (let dx = -6; dx <= 6; dx++) put(cx + dx, R, sleeper === 2 ? B[2] : B[1]);
    }
    for (const side of [-4, 4]) {
      put(cx + side - 1, R, G[5]);
      put(cx + side, R, G[2]);
      put(cx + side + 1, R, K);
    }
    const rivet = (bay & 3) === 2;
    if (!joinW) {
      put(cx - 9, R, K);
      put(cx - 8, R, rivet ? G[5] : G[4]);
      put(cx - 7, R, bay === 8 ? G[5] : G[3]);
      put(cx - 6, R, G[1]);
    } else {
      put(cx - 7, R, bay === 0 ? G[4] : G[2]);
      put(cx - 6, R, G[1]);
    }
    if (!joinE) {
      put(cx + 6, R, G[4]);
      put(cx + 7, R, rivet ? G[2] : G[3]);
      put(cx + 8, R, G[1]);
      put(cx + 9, R, K);
    } else {
      put(cx + 6, R, G[3]);
      put(cx + 7, R, G[1]);
    }
  };

  const drawAbutment = (cx, R) => {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -10; dx <= 10; dx++) {
      if (Math.abs(dx) < 6) continue;
      put(cx + dx, R + dy, dy === 2 || dx === -10 ? M[2] : dy === -2 || dx === 10 ? K : M[1]);
    }
  };

  // Paint all N-S tracks
  let trackRows = 0;
  let trussRows = 0;
  for (const tr of S4_TRACKS) {
    const R0 = Math.max(0, rowToR(tr.r0));
    const R1 = Math.min(H - 1, rowToR(tr.r1 + 1));
    let prevChasm = false;
    for (let R = R0; R <= R1; R++) {
      if (isWaterCode(raster[R * W + tr.rx])) continue;
      let overChasm = false;
      for (let dx = -6; dx <= 6; dx++) if (isCh(tr.rx + dx, R)) { overChasm = true; break; }
      const onBastion = isB(tr.rx, R);

      if (overChasm && !onBastion) {
        drawTrussBridgeRow(tr, R);
        trussRows++;
      } else {
        drawPlateauRailRow(tr.rx, R);
        trackRows++;
      }
      if (overChasm !== prevChasm && R > R0) drawAbutment(tr.rx, R);
      prevChasm = overChasm;
    }
    if (tr.spur) {
      for (let dx = -6; dx <= 6; dx++) {
        put(tr.rx + dx, R1, Math.abs(dx) === 6 ? K : G[4]);
        put(tr.rx + dx, R1 - 1, G[1]);
      }
    }
    if (tr.depotSouth) {
      for (let dx = -7; dx <= 7; dx++) {
        put(tr.rx + dx, R0 + 1, Math.abs(dx) === 7 ? K : G[5]);
        put(tr.rx + dx, R0, Math.abs(dx) === 7 ? K : G[3]);
        put(tr.rx + dx, R0 - 1, K);
      }
    }
  }

  // Paint steel diamond crossing plates where E-W spurs intersect N-S tracks (so BOTH rail pairs read continuously!)
  for (const sp of S4_EW_SPURS) {
    const cy = rowToR(sp.r) + 8;
    for (const tr of S4_TRACKS) {
      if (tr.rx < sp.x0 || tr.rx > sp.x1) continue;
      if (sp.r < tr.r0 || sp.r > tr.r1) continue;
      for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
        const isRailX = Math.abs(dx) === 4;
        const isRailY = Math.abs(dy) === 4;
        if (isRailX || isRailY) put(tr.rx + dx, cy + dy, G[5]);
        else if (Math.abs(dx) === 5 || Math.abs(dy) === 5) put(tr.rx + dx, cy + dy, G[1]);
        else put(tr.rx + dx, cy + dy, G[2]);
      }
    }
  }

  // Paint diagonal switch crossovers
  for (const [rx0, r0, rx1, r1] of S4_CROSSOVERS) {
    const R0 = rowToR(r0), R1 = rowToR(r1);
    const steps = Math.max(1, R1 - R0);
    for (let s = 0; s <= steps; s++) {
      const R = R0 + s;
      const cx = Math.round(rx0 + ((rx1 - rx0) * s) / steps);
      if (isCh(cx, R) || isB(cx, R)) continue;
      for (let dx = -7; dx <= 7; dx++) {
        if (Math.abs(dx) === 7) {
          if (dx > 0) castShadowPx(cx + dx, R);
          else put(cx + dx, R, B[2]);
        } else {
          put(cx + dx, R, ((cx + dx) * 3 + R * 5 & 7) === 0 ? B[2] : B[3]);
        }
      }
    }
    for (let s = 0; s <= steps; s++) {
      const R = R0 + s;
      const cx = Math.round(rx0 + ((rx1 - rx0) * s) / steps);
      if (isCh(cx, R)) continue;
      const sl = s & 3;
      if (sl === 1 || sl === 2) {
        for (let dx = -5; dx <= 5; dx++) put(cx + dx, R, sl === 2 ? B[2] : B[1]);
      } else if (sl === 0) {
        for (let dx = -5; dx <= 5; dx++) put(cx + dx, R, B[0]);
      }
      for (const side of [-4, 4]) {
        put(cx + side - 1, R, G[5]);
        put(cx + side, R, G[2]);
        put(cx + side + 1, R, B[0]);
      }
    }
  }

  // Paint recessed arched railway tunnel mouths AFTER tracks
  let tunnels = 0;
  for (const tm of S4_SIDE_TUNNELS) {
    const R0 = rowToR(tm.r);
    let wallR = R0;
    for (let d = -6; d <= 12; d++) {
      if (isB(tm.rx, R0 + d) && !isB(tm.rx, R0 + d - 1)) { wallR = R0 + d; break; }
    }
    if (!isB(tm.rx, wallR)) continue;
    tunnels++;
    if (tm.stub > 0) {
      for (let R = wallR - tm.stub; R < wallR; R++) {
        const sl = ((R % 4) + 4) % 4;
        for (let dx = -7; dx <= 7; dx++) put(tm.rx + dx, R, Math.abs(dx) === 7 ? B[2] : B[3]);
        if (sl === 1 || sl === 2) for (let dx = -5; dx <= 5; dx++) put(tm.rx + dx, R, sl === 2 ? B[2] : B[1]);
        for (const side of [-4, 4]) { put(tm.rx + side - 1, R, G[5]); put(tm.rx + side, R, G[2]); }
      }
      for (let dx = -6; dx <= 6; dx++) put(tm.rx + dx, wallR - tm.stub, G[1]);
    }
    for (let h = 0; h < 9; h++) {
      const rCur = wallR + h;
      for (let dx = -10; dx <= 10; dx++) {
        const ax = Math.abs(dx);
        if (ax <= 6 && h <= 5) {
          if (h <= 2 && (ax === 4 || ax === 5)) put(tm.rx + dx, rCur, G[1]);
          else put(tm.rx + dx, rCur, h >= 3 ? V[0] : K);
        } else if (ax <= 9 && h <= 7) {
          const isLit = dx < 0 || h === 7;
          put(tm.rx + dx, rCur, isLit ? (ax <= 2 ? M[2] : M[1]) : M[0]);
        } else if (ax === 10 && h <= 7) {
          put(tm.rx + dx, rCur, dx < 0 ? G[4] : K);
        } else if (h === 8 && ax <= 10) {
          put(tm.rx + dx, rCur, M[2]);
        }
      }
    }
  }

  // Paint E-W steel truss chasm bridges
  for (const sp of S4_CHASM_SPANS) {
    const cy = rowToR(sp.r) + 8;
    for (let x = sp.x0; x <= sp.x1; x++) {
      const bay = ((x % 16) + 16) % 16;
      const sleeper = ((x % 4) + 4) % 4;
      for (let dy = -9; dy <= 9; dy++) {
        const isChord = Math.abs(dy) >= 7 || Math.abs(dy) === 4;
        const isTie = sleeper === 1 || sleeper === 2;
        const isCross = bay === 0 || Math.abs(dy) === Math.abs(bay - 8);
        if (isChord || isTie || isCross) castShadowPx(x + 11, cy + dy - 12);
      }
      for (let dy = -6; dy <= 6; dy++) {
        if (sleeper === 1 || sleeper === 2) put(x, cy + dy, sleeper === 1 ? B[2] : B[1]);
        else if (isCh(x, cy + dy)) put(x, cy + dy, V[0]);
      }
      if (bay === 0 || bay === 1) for (let dy = -8; dy <= 8; dy++) put(x, cy + dy, bay === 0 ? G[4] : G[1]);
      for (const side of [-4, 4]) {
        put(x, cy + side + 1, G[5]);
        put(x, cy + side, G[2]);
        put(x, cy + side - 1, K);
      }
      put(x, cy + 9, K);
      put(x, cy + 8, (bay & 3) === 2 ? G[5] : G[4]);
      put(x, cy + 7, G[3]);
      put(x, cy - 7, G[3]);
      put(x, cy - 8, G[1]);
      put(x, cy - 9, K);
    }
    for (const ax of [sp.x0 - 2, sp.x1 + 2]) {
      for (let dy = -10; dy <= 10; dy++) for (let dx = -2; dx <= 2; dx++) {
        if (Math.abs(dy) < 6) continue;
        put(ax + dx, cy + dy, dx === -2 || dy === 10 ? M[2] : dx === 2 || dy === -10 ? K : M[1]);
      }
    }
  }

  // Paint overhead steel signal gantries
  for (const g of S4_GANTRIES) {
    const cy = rowToR(g.r) + 8;
    for (let x = g.x0; x <= g.x1; x++) {
      for (let dy = -2; dy <= 2; dy++) {
        if (dy === 2 || dy === -2 || ((x + dy) & 3) === 0) castShadowPx(x + 9, cy + dy - 9);
      }
    }
    for (const tx of [g.x0, g.x1]) {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -2; dx <= 2; dx++) {
        put(tx + dx, cy + dy, dx === -2 || dy === 4 ? G[5] : dx === 2 || dy === -4 ? K : G[3]);
      }
    }
    for (let x = g.x0 + 2; x <= g.x1 - 2; x++) {
      const brace = ((x % 6) + 6) % 6;
      put(x, cy + 3, K);
      put(x, cy + 2, G[5]);
      put(x, cy + 1, brace === 0 || brace === 3 ? G[4] : G[1]);
      put(x, cy, brace === 1 || brace === 4 ? G[3] : G[1]);
      put(x, cy - 1, G[2]);
      put(x, cy - 2, K);
      if (((x - g.x0) % 26) === 14) {
        put(x - 1, cy - 3, G[4]); put(x, cy - 3, S[3]); put(x + 1, cy - 3, K);
        put(x - 1, cy - 4, K); put(x, cy - 4, K); put(x + 1, cy - 4, K);
      }
    }
  }

  return { chasmPx, bastionPx, trackRows, trussRows, ewSpurPx, tunnels, gantries: S4_GANTRIES.length };
}
