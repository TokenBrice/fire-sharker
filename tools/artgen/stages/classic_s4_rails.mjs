// Classic Stage 4 ("Chasm & Rail Yards", task g4) coded architectural & abyssal-depth raster pass.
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
 * Each track: { id, rx (center raster x), r0, r1 (semantic rows inclusive), yard?: boolean, spur?: boolean }.
 */
export const S4_TRACKS = [
  // West canyon viaduct line (r=134..203 semantic vv cols 0..1)
  { id: 'west_viaduct', rx: 16, r0: 128, r1: 204 },

  // Central mainline W (col 8, x=114.75 -> rx=116): starts at bastion gate r=74, runs continuously to r=271
  // Covers r=84 c=8, r=192 c=8, r=260 c=8 and semantic vvv cols 7..9
  { id: 'main_w', rx: colToRx(8), r0: 74, r1: 271 },

  // Central mainline Mid (col 9, x=128.25 -> rx=129): passing track & central yard lead
  // Covers r=110 c=9, r=238 c=9 and central yard sidings
  { id: 'main_c', rx: colToRx(9), r0: 82, r1: 129 },
  { id: 'yard_c', rx: colToRx(9), r0: 218, r1: 264, yard: true },

  // Central mainline E (col 10, x=141.75 -> rx=143): outer rail yard & fortress viaduct mainline
  // Covers r=84 c=10, r=91 c=10, r=140 c=10, r=162 c=10, r=192 c=10, r=211 c=10
  { id: 'main_e', rx: colToRx(10), r0: 74, r1: 226 },

  // East outer yard siding (col 11, x=155.25 -> rx=156) for r=123 flak car #2
  { id: 'siding_c11', rx: colToRx(11), r0: 117, r1: 132, spur: true },

  // East viaduct line (col 13, x=182.25 -> rx=183): covers r=123 c=13 and semantic v cols 13..14 (r=120..159)
  { id: 'east_viaduct', rx: colToRx(13), r0: 118, r1: 161 },

  // West grand marshalling yard twin tracks (cols 2..6, r=204..271 semantic wvvvvv; anchored on bastion deck)
  { id: 'yard_w1', rx: 45, r0: 205, r1: 271, yard: true, depotSouth: true },
  { id: 'yard_w2', rx: 69, r0: 205, r1: 271, yard: true, depotSouth: true },

  // East grand marshalling yard twin tracks (cols 15..17, r=209..265 semantic vvv; starts at bastion depot bay)
  { id: 'yard_e1', rx: 215, r0: 209, r1: 265, yard: true, depotSouth: true },
  { id: 'yard_e2', rx: 233, r0: 209, r1: 265, yard: true, depotSouth: true },
];

/** Diagonal switch crossovers linking parallel tracks in the rail yards: [rx0, r0, rx1, r1]. */
const S4_CROSSOVERS = [
  [colToRx(8), 80, colToRx(9), 84],
  [colToRx(10), 112, colToRx(13), 119], // branch turnout feeding east_viaduct from main_e!
  [colToRx(10), 116, colToRx(11), 120],
  [colToRx(11), 128, colToRx(10), 131],
  [colToRx(8), 194, colToRx(10), 198],
  [colToRx(10), 220, colToRx(9), 224],
  [69, 224, colToRx(8), 228],
  [colToRx(9), 258, colToRx(8), 262],
  [69, 250, colToRx(8), 254],
];

/** Overhead steel signal gantries spanning the tracks (all verified clear of ground spawns and turnouts!). */
const S4_GANTRIES = [
  { r: 89, x0: 100, x1: 158 },
  { r: 108, x0: 100, x1: 158 },
  { r: 167, x0: 100, x1: 158 },
  { r: 226, x0: 30, x1: 144 },
  { r: 249, x0: 30, x1: 248 },
];

/**
 * E-W steel truss rail bridges spanning open canyon chasm narrows (anchored cleanly into cliff rims,
 * strictly clear of boss overlay trestle rows!).
 */
const S4_CHASM_SPANS = [
  { r: 24, x0: 2, x1: 174 },    // west-to-east gorge chasm truss bridge anchored into east cliff wall!
  { r: 56, x0: 144, x1: 264 },  // upper-east canyon chasm truss viaduct
];

/** Side mountain/bastion tunnel mouths recessed into south fortress faces (real dark rail tunnels!). */
const S4_SIDE_TUNNELS = [
  { rx: 186, r: 74, stub: 16 },      // east bastion gate tunnel mouth
  { rx: 66, r: 78, stub: 16 },       // west bastion gate tunnel mouth
  { rx: 16, r: 204, stub: 0 },       // west viaduct line plunging straight into south bastion tunnel!
  { rx: 186, r: 206, stub: 8 },      // east depot service tunnel mouth (clear above engine shed)
];

/** Helper: shade a terrain pixel under a hard cast shadow (deterministic palette remap, zero alpha). */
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

/**
 * Main coded pass for Classic Stage 4.
 * Modifies `raster` in place (Uint8Array W x H, south-first R = 0..H-1, x = 0..W-1).
 * Never touches `isWaterCode` pixels so semantic water/solid agreement stays 100%.
 */
export function paintStage4Architecture(raster, W, H, ctx) {
  const { C, isWaterCode, chasmMask, bastionMask } = ctx;
  const { K, V, P, B, G, M, S } = C;
  const shade = makeShadeMap(C);
  const inb = (x, R) => x >= 0 && x < W && R >= 0 && R < H;
  const canWrite = (x, R) => inb(x, R) && !isWaterCode(raster[R * W + x]);
  const put = (x, R, code) => { if (canWrite(x, R)) raster[R * W + x] = code; };
  const castShadowPx = (x, R) => {
    if (!canWrite(x, R)) return;
    const cur = raster[R * W + x];
    raster[R * W + x] = shade.get(cur) ?? cur;
  };

  // ── 1. Abyssal Chasm Depth & Stratified Cliff Shadow Pass ──────────────────────────────────────────────────────
  // The chasm interior already carries our quilted 48x48 organic PixelLab abyssal ledges & rock spires (`chasm_macro`).
  // Here we carve deep overhang cast shadows beneath north/west cliff rims, crisp sunlit ochre highlights on NW rims,
  // and a thin winding subterranean canyon river / mist thread snaking far below in the deepest gorge voids!
  const dInChasm = distanceField(chasmMask.map((v) => v ^ 1), W, H);
  const dOutChasm = distanceField(chasmMask, W, H);
  const isCh = (x, R) => (inb(x, R) ? chasmMask[R * W + x] === 1 : false);

  const riverX = (R) => 136 + Math.round(52 * Math.sin(R * 0.0082 + 0.45) + 18 * Math.cos(R * 0.019));

  let chasmPx = 0;
  for (let R = 0; R < H; R++) {
    const rcx = riverX(R);
    for (let x = 0; x < W; x++) {
      const p = R * W + x;
      if (isWaterCode(raster[p])) continue;

      if (chasmMask[p]) {
        chasmPx++;
        const d = dInChasm[p];
        let fromN = 0, fromW = 0;
        for (let k = 1; k <= 8; k++) {
          if (!fromN && !isCh(x, R + k)) fromN = k;
          if (!fromW && !isCh(x - k, R)) fromW = k;
        }
        // Deep cast shadow directly under north/west cliff overhangs (preserves PixelLab Wang cliff faces above!)
        if (fromN > 0 && fromN <= 6) {
          raster[p] = fromN <= 3 ? K : V[0];
          continue;
        }
        if (fromW > 0 && fromW <= 5) {
          raster[p] = fromW <= 2 ? K : V[0];
          continue;
        }
        // Keep a dark canyon shadow rim 1-7 px inside walls so the PixelLab spires rise cleanly in the deep interior
        if (d < 7) {
          if (raster[p] === V[3]) raster[p] = V[1];
          else if (raster[p] === V[2]) raster[p] = V[0];
        }

        // Thin winding misty subterranean river far below in the great opening gorge (R 290..950, d >= 10)
        if (d >= 10 && R >= 290 && R <= 950) {
          const distR = Math.abs(x - rcx);
          const rw = 3.2 + 1.0 * Math.sin(R * 0.042);
          if (distR <= rw) {
            const shimmer = ((x + (R >> 1)) % 9 === 0);
            if (distR <= 1.1 && shimmer) raster[p] = V[5];
            else if (distR <= 2.1) raster[p] = V[4];
            else raster[p] = V[3];
          } else if (distR <= rw + 2.2) {
            raster[p] = V[0];
          }
        }
      } else if (dOutChasm[p] <= 1 && !bastionMask[p]) {
        // Crisp sunlit ochre highlight along plateau NW rims overlooking the chasm
        const hasChasmNW = isCh(x - 1, R) || isCh(x, R + 1);
        const hasChasmSE = isCh(x + 1, R) || isCh(x, R - 1);
        if (hasChasmNW && !hasChasmSE && (raster[p] === P[3] || raster[p] === P[4])) raster[p] = P[5];
      }
    }
  }

  // ── 2. Riveted Railway Bastions (`q` fortress walls) ───────────────────────────────────────────────────────────
  const isB = (x, R) => (inb(x, R) ? bastionMask[R * W + x] === 1 : false);
  let bastionPx = 0;

  // Cast 10 px SE hard bastion shadows onto surrounding ground/chasm first
  for (let R = 0; R < H; R++) for (let x = 0; x < W; x++) {
    if (!bastionMask[R * W + x]) continue;
    if (isB(x + 1, R) && isB(x, R - 1)) continue;
    for (let k = 1; k <= 10; k++) {
      const sx = x + k, sR = R - k;
      if (inb(sx, sR) && !bastionMask[sR * W + sx]) castShadowPx(sx, sR);
    }
  }

  // Paint elevated bastion architecture (NW lit parapet, riveted steel deck, tall shadowed south wall + buttresses)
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

    // Interior riveted steel deck plates (16x16 periodic, low-noise)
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

  // ── 3. Steel Rail Network, Unified Multi-Track Truss Bridges, Crossovers, Tunnel Mouths & Signal Gantries ───────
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

  // Helper: check if another track runs immediately parallel at row R (within 15 px) to merge truss decks cleanly!
  const hasParallelAt = (tr, R, dir) => S4_TRACKS.some((o) => o !== tr && R >= rowToR(o.r0) && R <= rowToR(o.r1 + 1) && (o.rx - tr.rx) * dir > 0 && Math.abs(o.rx - tr.rx) <= 16);

  const drawTrussBridgeRow = (tr, R) => {
    const cx = tr.rx;
    const sleeper = ((R % 4) + 4) % 4;
    const bay = ((R % 16) + 16) % 16;
    const joinW = hasParallelAt(tr, R, -1);
    const joinE = hasParallelAt(tr, R, 1);

    // Long hard diagonal truss lattice shadow onto cliff & chasm (+11, -11 SE)
    for (let dx = -9; dx <= 9; dx++) {
      const isChord = (!joinW && dx <= -7) || (!joinE && dx >= 7) || Math.abs(dx) === 4;
      const isTie = sleeper === 1 || sleeper === 2;
      const isCross = bay === 0 || bay === 1 || Math.abs(dx) === Math.abs(bay - 8);
      if (isChord || isTie || isCross) {
        const sx = cx + dx + 11, sR = R - 11;
        if (inb(sx, sR) && !bastionMask[sR * W + sx]) castShadowPx(sx, sR);
      }
    }

    // Open void between sleepers (deep shadow below open deck)
    for (let dx = -6; dx <= 6; dx++) {
      if (sleeper === 0 || sleeper === 3) put(cx + dx, R, V[0]);
    }
    // Cross-beam steel girder every 16 px
    if (bay === 0 || bay === 1) {
      for (let dx = -8; dx <= 8; dx++) put(cx + dx, R, bay === 1 ? G[4] : G[1]);
    } else if (sleeper === 1 || sleeper === 2) {
      for (let dx = -6; dx <= 6; dx++) put(cx + dx, R, sleeper === 2 ? B[2] : B[1]);
    }
    // Twin steel rails
    for (const side of [-4, 4]) {
      put(cx + side - 1, R, G[5]);
      put(cx + side, R, G[2]);
      put(cx + side + 1, R, K);
    }
    // Outer riveted box-truss girders (or narrow shared steel walkway if paired with adjacent track!)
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

  // Paint all N-S tracks (two passes: plateau ballast/sleepers first, then truss bridges & rails so shared decks never clip!)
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
      // Heavy riveted buffer beam & rail bay stop at south end of depot siding
      for (let dx = -7; dx <= 7; dx++) {
        put(tr.rx + dx, R0 + 1, Math.abs(dx) === 7 ? K : G[5]);
        put(tr.rx + dx, R0, Math.abs(dx) === 7 ? K : G[3]);
        put(tr.rx + dx, R0 - 1, K);
      }
    }
  }

  // Paint diagonal switch crossovers with real crushed-gravel ballast bed & dark sleepers underneath!
  for (const [rx0, r0, rx1, r1] of S4_CROSSOVERS) {
    const R0 = rowToR(r0), R1 = rowToR(r1);
    const steps = Math.max(1, R1 - R0);
    // Pass A: ballast bed + cast shadow on east shoulder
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
    // Pass B: sleepers + gleaming twin steel rails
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

  // Paint recessed arched railway tunnel mouths AFTER tracks so the vaulted stone portal arches cleanly over track ends!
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

  // Paint E-W steel truss chasm bridges spanning genuine canyon chasm narrows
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

  // Paint overhead steel signal gantries with diagonal cast shadows across tracks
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

  return { chasmPx, bastionPx, trackRows, trussRows, tunnels, gantries: S4_GANTRIES.length };
}
