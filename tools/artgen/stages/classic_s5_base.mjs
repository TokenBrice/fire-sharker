// Coded exact-geometry military complex painter for Classic Stage 5 (task g5).
// Runs during `landPass(r, W, H, ctx)` on the whole-stage palette-code raster (W=272, H=273*16=4368, south-first R=wy+8).
// Top-left key light (-x, +R); hard cast shadows lower-right (+x, -R).
// Never mutates water/solid classification (water pixels only ever receive CODE.DEEP_SH shadow; land stays land).
import { hash } from '../../tilegen/stage/lattice.mjs';
import { CODE, distanceField } from '../../tilegen/stage/sea.mjs';

const COL_W = 270 / 20;

/**
 * Paint the coded Olive Military Complex architecture, bunker lines, sandbags, barracks/sheds,
 * trenches & wire, ammo dumps, antenna fields, canal bridges, chevron airstrip, and girder gantry.
 */
export function paintMilitaryComplex(r, W, H, { P, sem, landmarks, spawns, isWaterCode }) {
  const K = P.K;
  const O = P.ramps.olive; // 0..4 olive canopy, 5..8 dry grass
  const E = P.ramps.earth; // 0..3 red earth, 4..7 limestone, 8..11 sandbag/paint
  const B = P.ramps.base;  // 0..3 dark roof, 4..6 asphalt/joint, 7..8 concrete, 9..10 camo net

  const [O0, O1, O2, O3, O4, G0, G1, G2, G3] = O;
  const [E0, E1, E2, E3, L0, L1, L2, L3, SB0, SB1, SB2, SB3] = E;
  const [RF0, RF1, RF2, RF3, A0, A1, A2, C0, C1, N0, N1] = B;

  const isOliveCode = (c) => c === O0 || c === O1 || c === O2 || c === O3 || c === O4;
  const isGrassCode = (c) => c === G0 || c === G1 || c === G2 || c === G3;
  const isLimestoneCode = (c) => c === L0 || c === L1 || c === L2 || c === L3;
  const isConcreteCode = (c) => c === C0 || c === C1 || c === A2;

  // Unified shadow darkening map for every terrain code (used by all cast shadows!)
  const SHADE = new Map([
    [G3, G1], [G2, G0], [G1, O1], [G0, O0],
    [O4, O2], [O3, O1], [O2, O0], [O1, O0], [O0, K],
    [E3, E1], [E2, E0], [E1, E0], [E0, K],
    [L3, L1], [L2, L0], [L1, A2], [L0, RF1],
    [SB3, SB1], [SB2, SB0], [SB1, L0], [SB0, RF1],
    [C1, A2], [C0, A2], [A2, A1], [A1, A0], [A0, RF0],
    [RF3, RF1], [RF2, RF0], [RF1, RF0], [RF0, K],
    [N1, N0], [N0, O0],
  ]);

  const inB = (x, R) => x >= 0 && x < W && R >= 0 && R < H;
  const get = (x, R) => (inB(x, R) ? r[R * W + x] : 0);
  const putLand = (x, R, c) => {
    if (!inB(x, R)) return;
    const p = R * W + x;
    if (isWaterCode(r[p])) return; // NEVER flip water -> land
    r[p] = c;
  };
  const putShadow = (x, R) => {
    if (!inB(x, R)) return;
    const p = R * W + x;
    const cur = r[p];
    if (isWaterCode(cur)) {
      if (cur < CODE.FOAM) r[p] = CODE.DEEP_SH;
      return;
    }
    const s = SHADE.get(cur);
    if (s !== undefined) r[p] = s;
  };

  // Clearance helpers: keep coded buildings/props clear of ground spawns, landmarks, and water!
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

  // Track painted architectural footprints so later passes don't overlap them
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

  // ── 1. Sculpted limestone terraces (smooth Wang sawtooth -> crisp dry-stone walls), red-earth wheel ruts & grove shadows ──
  const isRedEarthCode = (c) => c === E0 || c === E1 || c === E2 || c === E3;

  /** Smooth a binary region mask (box radius R0 on clamped signed distance) so straight Wang edges lose their 16 px sawtooth. */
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

  // 1a. Smooth pale limestone terrace outlines so dry-stone ledges are crisp sculpted contours (zero 16 px comb teeth!)
  {
    const lsMask = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p++) lsMask[p] = isLimestoneCode(r[p]) ? 1 : 0;
    smoothRegion(lsMask, 4, (c) => (isGrassCode(c) ? L2 : -1), (c) => (isLimestoneCode(c) ? G2 : -1));
    // Clear leftover pre-smoothed Wang shadow flecks (G0/G1) within 4 px of limestone so our single clean 3 px terrace shadow reads crisp
    const dLs = distanceField(lsMask, W, H);
    for (let p = 0; p < W * H; p++) {
      if (!lsMask[p] && dLs[p] > 0 && dLs[p] <= 5 && (r[p] === G0 || r[p] === G1)) r[p] = G2;
    }
  }
  // 1b. Smooth red-earth convoy track edges & carve churned parallel vehicle wheel ruts along the centreline!
  {
    const reMask = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p++) reMask[p] = isRedEarthCode(r[p]) ? 1 : 0;
    smoothRegion(reMask, 3, (c) => (isGrassCode(c) ? E2 : -1), (c) => (isRedEarthCode(c) ? G2 : -1));
    // Measure horizontal centre of each red-earth track slice to paint paired parallel tyre ruts (6 px apart)
    for (let R = 8; R < H - 8; R++) {
      let x = 2;
      while (x < W - 2) {
        if (!reMask[R * W + x]) { x++; continue; }
        let ex = x;
        while (ex + 1 < W - 2 && reMask[R * W + ex + 1]) ex++;
        const span = ex - x + 1;
        if (span >= 14 && span <= 44) {
          const mid = (x + ex) >> 1;
          for (const offset of [-4, 4]) {
            const rx = mid + offset;
            if (rx > x + 2 && rx < ex - 2) {
              putLand(rx, R, ((R + offset) % 7 === 0) ? E0 : E1);
              putLand(rx - 1, R, ((R + offset) % 5 === 0) ? E3 : E2);
            }
          }
          // Subtle dusty ochre track shoulder highlights
          if (hash(x, R >> 2, 571) < 0.35) putLand(x + 1, R, E3);
          if (hash(ex, R >> 2, 572) < 0.35) putLand(ex - 1, R, E1);
        }
        x = ex + 1;
      }
    }
  }

  let terraceWalls = 0, groveShadows = 0;
  {
    const src = r.slice();
    const sAt = (x, R) => (inB(x, R) ? src[R * W + x] : 0);
    for (let R = 2; R < H - 2; R++) {
      for (let x = 2; x < W - 2; x++) {
        const p = R * W + x;
        const c = src[p];
        if (isWaterCode(c)) continue;

        // Olive grove hard cast shadow onto dry grass / limestone / red earth (3-4 px to SE: +x, -R)
        if (!isOliveCode(c) && (isGrassCode(c) || isLimestoneCode(c) || c === E2 || c === E3)) {
          let hit = false;
          for (let k = 1; k <= 4 && !hit; k++) {
            if (isOliveCode(sAt(x - k, R + k))) hit = true;
          }
          if (hit) {
            putShadow(x, R);
            groveShadows++;
            continue;
          }
        }

        // Pale limestone terrace: clean sculpted dry-stone wall along SE edge (L0/L1 stone blocks, NO harsh black teeth!)
        // + bright sunlit NW coping (L3) + crisp 3 px hard cast shadow onto lower grass!
        if (isLimestoneCode(c)) {
          const dropS = !isLimestoneCode(sAt(x, R - 1)) && !isWaterCode(sAt(x, R - 1));
          const dropE = !isLimestoneCode(sAt(x + 1, R)) && !isWaterCode(sAt(x + 1, R));
          const dropS2 = !isLimestoneCode(sAt(x, R - 2)) && !isWaterCode(sAt(x, R - 2));
          const dropE2 = !isLimestoneCode(sAt(x + 2, R)) && !isWaterCode(sAt(x + 2, R));
          const litN = !isLimestoneCode(sAt(x, R + 1)) || !isLimestoneCode(sAt(x - 1, R));
          if (dropS || dropE) {
            r[p] = L0; // warm dark limestone dry-stone wall foot
            terraceWalls++;
          } else if (dropS2 || dropE2) {
            r[p] = ((x + R * 2) % 7 === 0) ? L0 : L1; // weathered dry-stone course
          } else if (litN) {
            r[p] = L3; // sunlit limestone coping rim
          } else if (!isLimestoneCode(sAt(x, R + 2)) || !isLimestoneCode(sAt(x - 2, R))) {
            r[p] = L3;
          }
        } else if (isGrassCode(c) || c === E2 || c === E3) {
          // Thin crisp 3 px hard cast shadow from limestone terrace wall to SE
          if (isLimestoneCode(sAt(x - 1, R + 1)) || isLimestoneCode(sAt(x - 2, R + 2)) || isLimestoneCode(sAt(x - 3, R + 3))) {
            putShadow(x, R);
          }
        }
      }
    }
  }

  // ── 2. Drawing primitives for exact military complex geometry ──────────────────────────────────────────────────

  /** Paint a bright sunlit sandbag bolster row (horizontal or vertical) with dark mortar/creases and 2 px shadow. */
  function paintSandbagLine(x0, R0, len, horiz = true) {
    for (let i = 0; i < len; i++) {
      const bx = horiz ? x0 + i : x0;
      const bR = horiz ? R0 : R0 + i;
      const seam = (i % 4) === 0;
      if (horiz) {
        putLand(bx, bR + 2, seam ? SB1 : SB3); // lit north top of bag
        putLand(bx, bR + 1, seam ? SB0 : SB2); // sunlit body
        putLand(bx, bR, seam ? L0 : SB1);      // shaded south edge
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

  /**
   * Paint a dark-roofed military barrack or vehicle shed with long hard SE cast shadow.
   * `style`: 'pitched' (ridged dark roof), 'shed' (corrugated vehicle shed with apron doors), 'casemate' (bunker roof).
   */
  function paintBuilding(x0, R0, w, h, { style = 'pitched', shadowLen = 9, sandbagS = false } = {}) {
    // 1. Cast long hard shadow first (only outside footprint, SE = +k, -k)
    for (let R = R0; R < R0 + h; R++) {
      for (let x = x0; x < x0 + w; x++) {
        for (let k = 1; k <= shadowLen; k++) {
          const sx = x + k, sR = R - k;
          if (sx >= x0 && sx < x0 + w && sR >= R0 && sR < R0 + h) continue;
          putShadow(sx, sR);
        }
      }
    }
    // 2. Paint roof & bevels (top-left lit: north = R0+h-1, west = x0)
    const midR = R0 + (h >> 1);
    const midX = x0 + (w >> 1);
    const horizRidge = w >= h;
    for (let R = R0; R < R0 + h; R++) {
      for (let x = x0; x < x0 + w; x++) {
        const isN = R === R0 + h - 1, isS = R === R0;
        const isW = x === x0, isE = x === x0 + w - 1;
        let c = RF1;
        if (isS || isE) {
          c = K; // sharp dark SE outline
        } else if (isN || isW) {
          c = RF3; // crisp sunlit NW roof eave
        } else if (style === 'casemate') {
          // Stepped concrete-and-dark-slate bunker roof with recessed central hatch
          const inset = Math.min(x - x0, x0 + w - 1 - x, R - R0, R0 + h - 1 - R);
          if (inset === 1) c = (R > midR || x < midX) ? RF2 : RF0;
          else if (inset === 2) c = (R > midR || x < midX) ? RF3 : RF1;
          else c = (Math.abs(x - midX) <= 2 && Math.abs(R - midR) <= 1) ? RF0 : RF2;
        } else if (style === 'shed') {
          // Corrugated vehicle shed roof with transverse ribs & sunlit upper bay
          const rib = horizRidge ? ((x - x0) % 4 === 0) : ((R - R0) % 4 === 0);
          const litHalf = horizRidge ? R >= midR : x <= midX;
          c = litHalf ? (rib ? RF3 : RF2) : (rib ? RF0 : RF1);
          if ((horizRidge && R === midR) || (!horizRidge && x === midX)) c = RF3;
          // South-edge vehicle bay dark doorway lintel hint
          if (R === R0 + 1 && ((x - x0) % 8 >= 2 && (x - x0) % 8 <= 5)) c = RF0;
        } else {
          // Pitched dark-slate barracks roof with bright central ridge and subtle skylights/vents
          if (horizRidge) {
            if (R === midR) c = RF3;
            else if (R === midR - 1) c = RF0;
            else if (R > midR) c = ((x - x0) % 6 === 0) ? RF1 : RF2;
            else c = ((x - x0) % 6 === 0) ? RF0 : RF1;
            // Roof vents along lit slope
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

  /** Paint an ammo dump under olive camo netting inside a bright sandbag revetment. */
  function paintAmmoDump(x0, R0, w, h) {
    // Shadow
    for (let R = R0; R < R0 + h; R++) for (let x = x0; x < x0 + w; x++) {
      for (let k = 1; k <= 5; k++) {
        const sx = x + k, sR = R - k;
        if (sx >= x0 && sx < x0 + w && sR >= R0 && sR < R0 + h) continue;
        putShadow(sx, sR);
      }
    }
    // Bright sandbag perimeter wall
    for (let R = R0; R < R0 + h; R++) for (let x = x0; x < x0 + w; x++) {
      const edgeN = R >= R0 + h - 2, edgeS = R <= R0 + 1;
      const edgeW = x <= x0 + 1, edgeE = x >= x0 + w - 2;
      if (edgeN || edgeS || edgeW || edgeE) {
        const seam = ((x + R) % 3) === 0;
        const c = (edgeN || edgeW) ? (seam ? SB1 : SB3) : (seam ? SB0 : SB2);
        putLand(x, R, (R === R0 || x === x0 + w - 1) ? SB0 : c);
      } else {
        // Draped olive camo netting weave (N0/N1/O1 with pole ridges)
        const ridge = Math.abs(R - (R0 + (h >> 1))) <= 1 || Math.abs(x - (x0 + (w >> 1))) <= 1;
        const pat = ((x * 3 + R * 5) & 7) < 3;
        putLand(x, R, ridge ? N1 : pat ? N0 : O2);
      }
    }
    markBuilt(x0 - 1, R0 - 1, w + 6, h + 2);
  }

  /** Paint a radar / antenna array pad with crisp thin tall diagonal mast shadow. */
  function paintAntennaPad(cx, cR) {
    const rPad = 7;
    // Concrete octagonal pad
    for (let dy = -rPad; dy <= rPad; dy++) for (let dx = -rPad; dx <= rPad; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > rPad + 3) continue;
      const edgeNW = dx === -rPad || dy === rPad || Math.abs(dx) + Math.abs(dy) === rPad + 3 && dx <= 0 && dy >= 0;
      const edgeSE = dx === rPad || dy === -rPad || Math.abs(dx) + Math.abs(dy) === rPad + 3 && dx >= 0 && dy <= 0;
      putLand(cx + dx, cR + dy, edgeSE ? A2 : edgeNW ? SB3 : C1);
    }
    // Thin long diagonal tower shadow (14 px!)
    for (let k = 1; k <= 14; k++) {
      putShadow(cx + k, cR - k);
      putShadow(cx + k + 1, cR - k);
    }
    // Equipment shack & lattice base on pad
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      putLand(cx + dx, cR + dy, (dx === 2 || dy === -2) ? K : (dx === -2 || dy === 2) ? SB3 : A2);
    }
    putLand(cx, cR, SB3); // antenna mast tip highlight
    putLand(cx - 1, cR + 1, SB3);
    putLand(cx + 1, cR - 1, K);
    markBuilt(cx - rPad - 1, cR - rPad - 1, rPad * 2 + 16, rPad * 2 + 2);
  }

  /** Paint a zig-zag infantry trench + forward barbed wire line. */
  function paintTrenchZigZag(x0, x1, Rbase, { wireOffset = -8 } = {}) {
    const segLen = 14;
    for (let x = x0; x <= x1; x++) {
      const seg = Math.floor((x - x0) / segLen);
      const u = (x - x0) % segLen;
      const dy = (seg & 1) === 0 ? Math.round((u / segLen) * 5) : Math.round(((segLen - u) / segLen) * 5);
      const R = Rbase + dy;
      if (!inB(x, R) || isWaterCode(get(x, R)) || isOliveCode(get(x, R)) || isOliveCode(get(x, R + 3)) || isOliveCode(get(x, R - 3)) || built[R * W + x]) continue;
      // Also never overwrite a landmark zone with a trench
      let inLm = false;
      for (const b of lmBoxes) if (x >= b.x0 && x <= b.x1 && R >= b.R0 && R <= b.R1) { inLm = true; break; }
      if (inLm) continue;
      // Sandbag parapet on north lip (+R), recessed dark trench floor, lit earth berm on south lip
      putLand(x, R + 3, (x % 4 === 0) ? SB1 : SB3);
      putLand(x, R + 2, (x % 4 === 0) ? SB0 : SB2);
      putLand(x, R + 1, K);  // deep shadowed north trench wall
      putLand(x, R, RF0);     // trench floor
      putLand(x, R - 1, (x % 3 === 0) ? E0 : E1); // trench duckboard / red earth floor
      putLand(x, R - 2, E2); // south spoil berm
      // Concertina barbed wire forward of trench
      const wR = R + wireOffset;
      if (inB(x, wR) && !isWaterCode(get(x, wR)) && !isOliveCode(get(x, wR)) && !built[wR * W + x]) {
        const zig = ((x & 3) === 0 || (x & 3) === 2) ? 0 : ((x & 3) === 1 ? 1 : -1);
        putLand(x, wR + zig, (x % 6 === 0) ? A2 : K);
        if ((x % 8) === 0) putLand(x, wR, E0); // wire picket post
      }
    }
  }

  // ── 3. Canal Bridges (Moat Crossing #1 r75..77 cols 8..11 & Moat Crossing #2 r145..147 cols 10..13) ───────────
  const BRIDGES = [
    { r0: 75, r1: 77, c0: 8, c1: 11 },
    { r0: 145, r1: 147, c0: 10, c1: 13 },
  ];
  for (const br of BRIDGES) {
    const bx0 = Math.round(br.c0 * COL_W) + 1;
    const bx1 = Math.round((br.c1 + 1) * COL_W) + 1;
    const R0 = br.r0 * 16 + 8 - 4;
    const R1 = (br.r1 + 1) * 16 + 8 + 4;
    // Hard bridge cast shadow onto the canal water to the east-southeast
    for (let R = R0; R < R1; R++) {
      for (let k = 1; k <= 9; k++) putShadow(bx1 + k - 1, R - Math.min(k, 4));
    }
    // Bridge deck & raised concrete parapets (ONLY onto land pixels so water/solid agreement stays 100%!)
    const midX = (bx0 + bx1) >> 1;
    for (let R = R0; R < R1; R++) {
      for (let x = bx0; x < bx1; x++) {
        if (!inB(x, R) || isWaterCode(get(x, R))) continue;
        const westEdge = x - bx0;
        const eastEdge = bx1 - 1 - x;
        let c = A1; // dark bridge roadway asphalt
        if (westEdge === 0) c = L3;         // sunlit west parapet coping
        else if (westEdge <= 2) c = C1;     // west walkway kerb
        else if (westEdge === 3) c = A2;    // inner kerb shadow
        else if (eastEdge === 0) c = K;     // dark east parapet drop
        else if (eastEdge <= 2) c = (R % 6 === 0) ? A2 : C0; // east parapet posts
        else if (eastEdge === 3) c = A0;
        else if (Math.abs(x - midX) <= 0 && ((R >> 2) & 1) === 0) c = SB3; // crisp dashed centreline
        else if ((R - R0) % 16 === 0) c = A0; // steel expansion joint across bridge deck
        putLand(x, R, c);
      }
    }
    markBuilt(bx0 - 2, R0 - 2, bx1 - bx0 + 10, R1 - R0 + 4);
  }

  // ── 4. Inner Chevron Airstrip (r189..261, exact match to TARMAC vertices i=5..12 -> px=72..200, dead-centre x=135!) ─
  const RWY_X0 = 72;
  const RWY_X1 = 200;
  const RWY_R0 = 189 * 16 + 8;
  const RWY_R1 = 262 * 16 + 8;
  const RWY_MID = (RWY_X0 + RWY_X1) >> 1;
  {
    for (let R = RWY_R0; R < RWY_R1; R++) {
      for (let x = RWY_X0; x < RWY_X1; x++) {
        if (!inB(x, R) || isWaterCode(get(x, R))) continue;
        const dxL = x - RWY_X0;
        const dxR = RWY_X1 - 1 - x;
        const dxC = Math.abs(x - RWY_MID);
        let c = A1; // dark charcoal-slate airstrip asphalt (olive tanks & bone boss pop!)
        // Concrete apron shoulders (8 px each side)
        if (dxL < 8 || dxR < 8) {
          c = (dxL === 0 || dxR === 7) ? L3 : (dxR === 0 || dxL === 7) ? A2 : C0;
          if ((R % 32) === 0 && dxL > 0 && dxR > 0) c = A2;
        } else if (dxL === 8 || dxR === 8) {
          c = A0; // asphalt kerb gutter
        } else if (dxL === 11 || dxR === 11) {
          c = SB3; // crisp off-white runway sideline
        } else {
          // Subtle longitudinal asphalt lanes & tyre touchdown rubber skids
          if (dxC >= 18 && dxC <= 24 && ((R + x * 3) % 7 === 0)) c = A0;
          if ((R % 48) === 0) c = A0; // tarmac seam
          // Bold threshold piano keys near south (r190..192) & north (r258..260) ends
          const inSouthKeys = R >= RWY_R0 + 18 && R <= RWY_R0 + 38;
          const inNorthKeys = R >= RWY_R1 - 42 && R <= RWY_R1 - 22;
          if ((inSouthKeys || inNorthKeys) && dxL >= 15 && dxR >= 15 && ((x - RWY_X0) % 10 < 5)) {
            c = SB3;
          } else if (R >= RWY_R0 + 58 && R <= RWY_R1 - 58) {
            // Iconic Chevron Airstrip arrows every 96 px pointing north (clear of threshold piano keys!)
            const phase = (R - (RWY_R0 + 58)) % 96;
            if (phase >= 14 && phase <= 42 && dxC <= 34) {
              const arm = Math.abs((42 - phase) - Math.round(dxC * 0.72));
              if (arm <= 2) c = SB3;
            }
            // Dashed centre line between chevrons
            if (dxC <= 1 && (phase < 8 || phase > 54) && ((R >> 3) & 1) === 0) c = SB3;
          }
        }
        putLand(x, R, c);
      }
    }
  }

  // Girder Gantry Deck & steel structures (semantic kind 14 = 'o', especially r262..271 boss gate!)
  {
    for (let sr = 0; sr < sem.length; sr++) {
      for (let sc = 0; sc < 20; sc++) {
        if (sem[sr][sc] !== 14) continue;
        const x0 = Math.round(sc * COL_W) + 1;
        const x1 = Math.round((sc + 1) * COL_W) + 1;
        const R0 = sr * 16 + 8;
        const R1 = R0 + 16;
        // Shadow under girder block
        for (let R = R0; R < R1; R++) for (let x = x0; x < x1; x++) {
          for (let k = 1; k <= 6; k++) {
            if (x + k >= x1 || R - k < R0) putShadow(x + k, R - k);
          }
        }
        for (let R = R0; R < R1; R++) {
          for (let x = x0; x < x1; x++) {
            const lx = x - x0, lR = R - R0;
            const bw = x1 - x0;
            const frame = lx <= 1 || lx >= bw - 2 || lR <= 1 || lR >= 14;
            const diag = Math.abs(lx - lR) <= 1 || Math.abs((bw - 1 - lx) - lR) <= 1;
            let c = RF0; // recessed steel gantry bay
            if (frame) c = (lx === 0 || lR === 15) ? C1 : (lx === bw - 1 || lR === 0) ? K : RF2;
            else if (diag) c = (lx + lR < 15) ? A2 : RF1;
            else if ((lx === 4 || lx === bw - 5) && (lR === 4 || lR === 11)) c = SB2; // rivet bolts
            putLand(x, R, c);
          }
        }
        markBuilt(x0, R0, x1 - x0, 16);
      }
    }
  }

  // ── 5. Bunker lines & bright sandbag revetments along semantic wall 'q' (kind 16) ──────────────────────────────
  let bunkerSegments = 0;
  {
    // Scan horizontal runs of kind 16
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
          // Horizontal bastion parapet with dark bunker roof, gun embrasures & bright sandbag front!
          // Leave clean vehicle gateway openings aligned with Bridge #1 (r78..79, cols 8..11) and Bridge #2 (r148..149, cols 10..13)!
          const gate = (sr === 78 || sr === 79) ? [Math.round(8 * COL_W) + 1, Math.round(12 * COL_W) + 1]
            : (sr === 148 || sr === 149) ? [Math.round(10 * COL_W) + 1, Math.round(14 * COL_W) + 1]
            : null;
          const spans = gate ? [[x0, Math.min(x1, gate[0])], [Math.max(x0, gate[1]), x1]].filter(([a, b]) => b - a >= 8) : [[x0, x1]];
          const h = 11;
          for (const [sx0, sx1] of spans) {
            const w = sx1 - sx0;
            // Cast shadow south-east
            for (let R = R0 + 2; R < R0 + 2 + h; R++) {
              for (let x = sx0; x < sx1; x++) {
                for (let k = 1; k <= 6; k++) {
                  const rx = x + k, sR = R - k;
                  if (rx >= sx0 && rx < sx1 && sR >= R0 + 2 && sR < R0 + 2 + h) continue;
                  putShadow(rx, sR);
                }
              }
            }
            // Stepped dark concrete bunker parapet + bright sandbag breastwork along south edge
            for (let R = R0 + 2; R < R0 + 2 + h; R++) {
              for (let x = sx0; x < sx1; x++) {
                const lR = R - (R0 + 2);
                const pillbox = ((x - sx0) % 28) < 12;
                let c = pillbox ? RF1 : RF2;
                if (lR === h - 1 || x === sx0) c = L3;       // bright sunlit limestone/concrete top coping
                else if (lR === h - 2) c = C1;
                else if (lR === 0 || x === sx1 - 1) c = K;   // hard shadow wall foot
                else if (lR === 1) c = RF0;                  // shaded bunker face
                else if (pillbox && lR >= 4 && lR <= 7 && ((x - sx0) % 28 >= 3 && (x - sx0) % 28 <= 8)) c = RF0; // recessed gun slot
                putLand(x, R, c);
              }
            }
            paintSandbagLine(sx0, R0 - 1, w, true);
            markBuilt(sx0, R0 - 2, w + 6, h + 4);
            bunkerSegments++;
          }
        } else if (lenCols <= 2 && sr >= 18 && sr <= 67 && sc === 13) {
          // Rhythmic north-south fortified bastion line down col 13: pillbox casemates every 8 rows,
          // vehicle access gate gaps at r30-31 and r44-45, stepped curtain wall + bright sandbag breastwork!
          if (sr === 30 || sr === 31 || sr === 44 || sr === 45) {
            // Gate posts on north/south edges, open road between
            sc = ec + 1;
            continue;
          }
          const isCasemate = (sr % 8) === 2 || (sr % 8) === 3;
          const wx0 = isCasemate ? x0 - 2 : x0 + 2;
          const ww = isCasemate ? 14 : 8;
          for (let R = R0; R < R0 + 16; R++) {
            for (let x = wx0; x < wx0 + ww; x++) {
              for (let k = 1; k <= (isCasemate ? 8 : 6); k++) {
                if (x + k >= wx0 + ww) putShadow(x + k, R - Math.min(k, 5));
              }
            }
          }
          for (let R = R0; R < R0 + 16; R++) {
            for (let x = wx0; x < wx0 + ww; x++) {
              const lx = x - wx0;
              let c = isCasemate ? RF1 : RF2;
              if (lx === 0) c = L3;
              else if (lx === 1) c = C1;
              else if (lx === ww - 1) c = K;
              else if (lx === ww - 2) c = RF0;
              else if (isCasemate && lx >= 4 && lx <= 9 && (R - R0) >= 3 && (R - R0) <= 12) c = (lx === 4 || (R - R0) === 12) ? RF3 : RF0;
              putLand(x, R, c);
            }
          }
          // Bright sandbag line facing the west approach
          paintSandbagLine(wx0 - 3, R0, 16, false);
          markBuilt(wx0 - 4, R0, ww + 12, 16);
          bunkerSegments++;
        } else if (lenCols >= 1) {
          // Small square concrete bunker casemate with bright sandbag horseshoe!
          const bx0 = x0 + 1, bw = Math.max(12, x1 - x0 - 2), bh = 12;
          if (boxClear(bx0, R0 + 2, bw, bh, { spawnPad: 18 })) {
            paintBuilding(bx0, R0 + 2, bw, bh, { style: 'casemate', shadowLen: 7, sandbagS: true });
            bunkerSegments++;
          }
        }
        sc = ec + 1;
      }
    }
  }

  // ── 6. Authored barracks rows, vehicle sheds, ammo dumps, radar pads & trenches (respecting spawns & landmarks) ─
  let buildingsPlaced = 0, dumpsPlaced = 0, antennasPlaced = 0;

  // Candidate barracks & vehicle sheds across the entire stage (placed strictly off olive groves, spawns & landmarks!)
  const BUILDING_PLANS = [
    // Opening outer bastion (r1..6) — flanking the central concrete parade ground
    { x: 66, r: 2, w: 42, h: 16, style: 'pitched', shadowLen: 9, sandbagS: true },
    { x: 162, r: 2, w: 44, h: 16, style: 'shed', shadowLen: 9, sandbagS: true },
    { x: 66, r: 5, w: 36, h: 14, style: 'shed', shadowLen: 8 },
    // Outer complex west & east compounds (r13..73) — clear of orchards, spawns & boss centre!
    { x: 14, r: 13, w: 38, h: 15, style: 'pitched', shadowLen: 9 },
    { x: 208, r: 13, w: 44, h: 15, style: 'shed', shadowLen: 9 },
    { x: 214, r: 22, w: 42, h: 16, style: 'shed', shadowLen: 9, sandbagS: true },
    { x: 14, r: 35, w: 34, h: 15, style: 'casemate', shadowLen: 8, sandbagS: true },
    { x: 214, r: 46, w: 40, h: 16, style: 'pitched', shadowLen: 9 },
    { x: 12, r: 59, w: 38, h: 16, style: 'shed', shadowLen: 9, sandbagS: true },
    { x: 12, r: 64, w: 38, h: 15, style: 'pitched', shadowLen: 9 },
    { x: 214, r: 62, w: 40, h: 15, style: 'shed', shadowLen: 9 },
    { x: 22, r: 71, w: 44, h: 14, style: 'casemate', shadowLen: 8, sandbagS: true },
    { x: 194, r: 71, w: 42, h: 14, style: 'casemate', shadowLen: 8, sandbagS: true },
    // Bastion islands between moats (r80..84, r92..95)
    { x: 20, r: 81, w: 36, h: 14, style: 'casemate', shadowLen: 8, sandbagS: true },
    { x: 212, r: 81, w: 38, h: 14, style: 'pitched', shadowLen: 8 },
    { x: 24, r: 92, w: 40, h: 15, style: 'shed', shadowLen: 8, sandbagS: true },
    { x: 208, r: 92, w: 38, h: 15, style: 'casemate', shadowLen: 8 },
    // East moat embankment compounds (r106..144)
    { x: 204, r: 121, w: 44, h: 15, style: 'shed', shadowLen: 9, sandbagS: true },
    { x: 204, r: 139, w: 40, h: 14, style: 'casemate', shadowLen: 8, sandbagS: true },
    // Inner base plaza barracks rows (on the wide concrete hardstand edges, clear of orchards & spawns!)
    { x: 64, r: 159, w: 42, h: 15, style: 'pitched', shadowLen: 9 },
    { x: 64, r: 164, w: 42, h: 15, style: 'pitched', shadowLen: 9 },
    { x: 162, r: 159, w: 44, h: 15, style: 'shed', shadowLen: 9, sandbagS: true },
    { x: 162, r: 170, w: 44, h: 15, style: 'pitched', shadowLen: 9 },
    { x: 66, r: 170, w: 38, h: 15, style: 'shed', shadowLen: 9 },
    // Inner airstrip flanks (only on limestone/dry-grass bays between olive orchards!)
    { x: 214, r: 194, w: 40, h: 15, style: 'shed', shadowLen: 9 },
    { x: 10, r: 210, w: 38, h: 15, style: 'pitched', shadowLen: 9, sandbagS: true },
    { x: 214, r: 220, w: 40, h: 15, style: 'pitched', shadowLen: 9, sandbagS: true },
    { x: 10, r: 234, w: 38, h: 15, style: 'pitched', shadowLen: 9, sandbagS: true },
    { x: 10, r: 239, w: 38, h: 15, style: 'shed', shadowLen: 9 },
    { x: 214, r: 246, w: 40, h: 16, style: 'pitched', shadowLen: 9, sandbagS: true },
  ];
  for (const b of BUILDING_PLANS) {
    const R0 = b.r * 16 + 8;
    if (!boxClear(b.x, R0, b.w, b.h, { spawnPad: 24, lmPad: 4 })) continue;
    if (touchesBuilt(b.x, R0, b.w, b.h, 3)) continue;
    paintBuilding(b.x, R0, b.w, b.h, b);
    buildingsPlaced++;
  }

  // Ammo dumps under netting
  const DUMP_PLANS = [
    { x: 120, r: 14, w: 28, h: 16 },
    { x: 96, r: 58, w: 26, h: 16 },
    { x: 148, r: 103, w: 28, h: 14 },
    { x: 154, r: 124, w: 24, h: 14 },
    { x: 112, r: 161, w: 28, h: 16 },
    { x: 14, r: 215, w: 26, h: 15 },
    { x: 218, r: 218, w: 26, h: 15 },
    { x: 218, r: 252, w: 26, h: 15 },
  ];
  for (const d of DUMP_PLANS) {
    const R0 = d.r * 16 + 8;
    if (!boxClear(d.x, R0, d.w, d.h, { spawnPad: 22, lmPad: 4 })) continue;
    if (touchesBuilt(d.x, R0, d.w, d.h, 2)) continue;
    paintAmmoDump(d.x, R0, d.w, d.h);
    dumpsPlaced++;
  }

  // Radar & antenna fields (clusters of 2-3 pads on elevated concrete/limestone terraces)
  const ANTENNA_PADS = [
    [164, 5], [184, 5],
    [234, 34], [250, 36],
    [156, 82], [174, 82],
    [166, 154], [184, 154],
    [236, 188], [252, 190],
    [28, 228], [46, 230],
    [234, 241], [250, 243],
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
    { x0: 26, x1: 120, r: 46 },
    { x0: 20, x1: 120, r: 73 },
    { x0: 155, x1: 252, r: 102 },
    { x0: 145, x1: 248, r: 116 },
    { x0: 145, x1: 248, r: 135 },
    { x0: 36, x1: 122, r: 156 },
    { x0: 156, x1: 244, r: 156 },
    { x0: 12, x1: 60, r: 213 },
    { x0: 212, x1: 258, r: 230 },
  ];
  for (const tr of TRENCHES) {
    paintTrenchZigZag(tr.x0, tr.x1, tr.r * 16 + 12);
  }

  // ── 7. Concrete hardstand parade markings, quay bollards & subtle weathering ────────────────────────────────────
  let markings = 0;
  // Quay mooring bollards along the East Moat Harbor seawall (r107..143, px ~144)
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
      // Only paint crisp bay markings inside large uninterrupted concrete aprons (never near buildings/landmarks/water)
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
      // Paint clean L-corner vehicle bay ticks + subtle weathered oil patch in off-white SB3 / A2
      for (let k = 0; k < 5; k++) {
        putLand(x - 10 + k, R + 5, SB3); putLand(x - 10, R + 5 - k, SB3);
        putLand(x + 10 - k, R + 5, SB3); putLand(x + 10, R + 5 - k, SB3);
        putLand(x - 10 + k, R - 5, SB3); putLand(x - 10, R - 5 + k, SB3);
        putLand(x + 10 - k, R - 5, SB3); putLand(x + 10, R - 5 + k, SB3);
      }
      if (hash(x, R, 560) < 0.4) {
        putLand(x - 1, R, A2); putLand(x, R, A2); putLand(x, R - 1, A2);
      }
      markings++;
    }
  }

  return { terraceWalls, groveShadows, bunkerSegments, buildingsPlaced, dumpsPlaced, antennasPlaced, markings };
}
