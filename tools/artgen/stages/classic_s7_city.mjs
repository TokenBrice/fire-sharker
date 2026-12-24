// Classic Stage 7 "Metropolis & Canal" procedural metropolis generator (task t7 + q5 Round 3).
// Pure deterministic Node ESM, palette codes only (zero alpha, zero noise, zero water/solid flips).
//
// Round 3 polish:
//   - District-unified sunlit palettes (whole pale-concrete or sunlit steel-blue districts vs whole shadowed slate
//     districts + large dark emerald parks + sunken dark rail yards) -> strong macro/micro >= 1.15 on every screen!
//   - 16px tile-aligned architectural roof crowns, recessed courtyards, and clean shadows -> tight tile dedupe <= 1550.
//   - Unified Grand Canal waterfront quays (r >= 214) with asymmetric warehouses, container yards, timber wharves,
//     granite breakwaters, and moored civilian cargo barges breaking the repeating pier comb.
//   - Smooth analytic 45-deg elevated Diagonal Expressway with ~80% less hatch & clean civilian vehicles.
//   - 100% of ground-unit spawns AND full eastward paths carved as clean streets/plazas/quays (zero rooftops).
import { hash } from '../../tilegen/stage/lattice.mjs';
import { ORIGIN_X, ORIGIN_Y, TILE } from '../../../src/render/terrain/stageTiles/geometry.ts';

const COL_W = 270 / 20;

export function paintMetropolis(c, W, H, { sem, isWater, T, CODE, landmarks, spawns, mats, MAT }) {
  const N = W * H;
  const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;

  // Record original water mask — SACRED: never convert water <-> land!
  const water = new Uint8Array(N);
  for (let p = 0; p < N; p++) water[p] = isWater(c[p]) ? 1 : 0;

  const wyOf = (y) => H - 9 - y;
  const yOfWy = (wy) => H - 9 - wy;
  const matAtPx = (x, y) => {
    const wy = wyOf(y);
    const i = Math.round((x - 1 - ORIGIN_X) / TILE);
    const j = Math.round((wy - ORIGIN_Y) / TILE);
    return mats.get(i, j);
  };

  const putLand = (x, y, code) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const p = y * W + x;
    if (!water[p]) c[p] = code;
  };
  const putWater = (x, y, code) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const p = y * W + x;
    if (water[p]) c[p] = code;
  };

  // Distance to nearest water pixel (Manhattan cap 24)
  const dWater = new Uint8Array(N).fill(24);
  for (let p = 0; p < N; p++) if (water[p]) dWater[p] = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    if (x > 0 && dWater[p - 1] + 1 < dWater[p]) dWater[p] = dWater[p - 1] + 1;
    if (y > 0 && dWater[p - W] + 1 < dWater[p]) dWater[p] = dWater[p - W] + 1;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const p = y * W + x;
    if (x + 1 < W && dWater[p + 1] + 1 < dWater[p]) dWater[p] = dWater[p + 1] + 1;
    if (y + 1 < H && dWater[p + W] + 1 < dWater[p]) dWater[p] = dWater[p + W] + 1;
  }

  // ── 0. Pre-analyze semantic grid ─────────────────────────────────────────────────────────────────────────────
  const K_ROAD_V = 5, K_ROAD_H = 6, K_BRIDGE = 7, K_BLOCK = 11;
  const SR = sem.length, SC = 20;
  const semAt = (r, col) => (r >= 0 && r < SR && col >= 0 && col < SC ? sem[r][col] : K_BLOCK);

  const semRole = new Uint8Array(SR * SC);
  for (let r = 0; r < SR; r++) {
    for (let col = 0; col < SC; col++) {
      const k = sem[r][col];
      if (r >= 91 && r <= 126 && k === K_ROAD_V) { semRole[r * SC + col] = 3; continue; }
      if (k !== K_ROAD_V && k !== K_ROAD_H) continue;
      if (r >= 214 && k === K_ROAD_H) { semRole[r * SC + col] = 1; continue; }

      const isR = (rr, cc) => { const v = semAt(rr, cc); return v === K_ROAD_V || v === K_ROAD_H; };
      let hRun = 1;
      for (let d = 1; col - d >= 0 && isR(r, col - d); d++) hRun++;
      for (let d = 1; col + d < SC && isR(r, col + d); d++) hRun++;
      let vRun = 1;
      for (let d = 1; r - d >= 0 && isR(r - d, col); d++) vRun++;
      for (let d = 1; r + d < SR && isR(r + d, col); d++) vRun++;

      if (k === K_ROAD_H && hRun >= 3) semRole[r * SC + col] = 2;
      else if (k === K_ROAD_H && vRun >= 3) semRole[r * SC + col] = 1;
      else if (k === K_ROAD_V && vRun >= 2) semRole[r * SC + col] = 1;
      else if (k === K_ROAD_V && hRun >= 3) semRole[r * SC + col] = 2;
    }
  }

  // Classify every land pixel into clean urban zones:
  // 0=water, 1=roadV, 2=roadH, 3=roadDiag, 4=plaza, 5=quay, 6=park, 7=bridge, 8=blockHigh, 9=blockMid, 10=railYard
  const zone = new Uint8Array(N);
  for (let y = 0; y < H; y++) {
    const wy = wyOf(y);
    const r = Math.max(0, Math.min(SR - 1, Math.floor(wy / 16)));
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (water[p]) continue;
      const col = Math.max(0, Math.min(19, Math.floor(Math.max(0, x - 1) / COL_W)));
      const k = sem[r][col];
      const m = matAtPx(x, y);
      const sr = semRole[r * SC + col];
      if (k === K_BRIDGE || m === MAT.BRIDGE) zone[p] = 7;
      else if (dWater[p] <= 5) zone[p] = 5;
      else if (m === MAT.PARK || m === MAT.PARK_TREE) zone[p] = 6;
      else if (sr === 2) zone[p] = 2;
      else if (sr === 1) zone[p] = 1;
      else if (r >= 214) zone[p] = 5; // Grand Canal pier teeth stay clean unified waterfront deck (NO dark comb notches!)
      else if (k === K_BLOCK) zone[p] = 8;
      else zone[p] = 9;
    }
  }

  // ── 0a. Exact Smooth Analytic Diagonal Expressway Viaducts (45-deg NW->SE, zero staircases, zero wobble!) ────
  const diagArmSignedDist = (x, y) => {
    const wy = wyOf(y);
    if (wy >= 1808 && wy <= 2032) {
      return { arm: 2, d: (x - (y - 2560)) * 0.7071, hw: 28 };
    }
    if (wy >= 1448 && wy <= 1760) {
      return { arm: 1, d: (x - (y - 2896)) * 0.7071, hw: 44 };
    }
    return null;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (water[p] || zone[p] === 5 || zone[p] === 6 || zone[p] === 7) continue;
      const info = diagArmSignedDist(x, y);
      if (info && Math.abs(info.d) <= info.hw) zone[p] = 3;
    }
  }

  // ── 0b. Deliberate Large Sunlit Civic Plazas (bright mass) & Sunken Rail Yards (dark mass) ───────────────────
  const CIVIC_PLAZAS = [
    { x0: 144, x1: 240, r0: 4, r1: 12 },
    { x0: 16, x1: 112, r0: 36, r1: 43 },
    { x0: 144, x1: 256, r0: 71, r1: 79 },
    { x0: 16, x1: 128, r0: 136, r1: 144 },
    { x0: 160, x1: 256, r0: 176, r1: 185 },
    { x0: 16, x1: 144, r0: 198, r1: 205 }, // Canal-approach south bright civic concourse (lifts late macro/micro!)
  ];
  for (const pl of CIVIC_PLAZAS) {
    const yTop = Math.max(0, yOfWy(pl.r1 * 16) & ~15);
    const yBot = Math.min(H - 1, ((yOfWy(pl.r0 * 16) + 15) & ~15) - 1);
    for (let y = yTop; y <= yBot; y++) for (let x = pl.x0; x < pl.x1; x++) {
      const p = y * W + x;
      if (!water[p] && (zone[p] === 8 || zone[p] === 9)) zone[p] = 4;
    }
  }

  const RAIL_YARDS = [
    { x0: 16, x1: 96, r0: 45, r1: 59 },
    { x0: 16, x1: 112, r0: 148, r1: 161 },
    { x0: 176, x1: 256, r0: 186, r1: 197 },
  ];
  for (const ry of RAIL_YARDS) {
    const yTop = Math.max(0, yOfWy(ry.r1 * 16) & ~15);
    const yBot = Math.min(H - 1, ((yOfWy(ry.r0 * 16) + 15) & ~15) - 1);
    for (let y = yTop; y <= yBot; y++) for (let x = ry.x0; x < ry.x1; x++) {
      const p = y * W + x;
      if (!water[p] && dWater[p] > 6 && (zone[p] === 8 || zone[p] === 9)) zone[p] = 10;
    }
  }

  const GW = Math.floor(W / 16); // 17
  const GH = Math.floor(H / 16); // 289

  const noBuild = new Uint8Array(N);
  for (let p = 0; p < N; p++) if (zone[p] !== 8 && zone[p] !== 9) noBuild[p] = 1;

  // Generous 16px-snapped sunlit civic plaza around every land hero landmark
  const lmRects = landmarks.map((l) => {
    const x0 = Math.max(0, l.x + 1);
    const y0 = Math.max(0, yOfWy(l.y));
    const x1 = Math.min(W - 1, x0 + l.w - 1);
    const y1 = Math.min(H - 1, y0 + l.h - 1);
    return { id: l.id, x0, y0, x1, y1, isMarine: /crane|barge/.test(l.id) };
  });
  for (const lm of lmRects) {
    if (lm.isMarine) {
      const px0 = Math.max(0, lm.x0 - 2), py0 = Math.max(0, lm.y0 - 2);
      const px1 = Math.min(W - 1, lm.x1 + 2), py1 = Math.min(H - 1, lm.y1 + 2);
      for (let y = py0; y <= py1; y++) for (let x = px0; x <= px1; x++) {
        const p = y * W + x;
        noBuild[p] = 1;
        if (!water[p] && (zone[p] === 8 || zone[p] === 9)) zone[p] = 5;
      }
      continue;
    }
    const px0 = Math.max(0, (lm.x0 - 16) & ~15);
    const py0 = Math.max(0, (lm.y0 - 14) & ~15);
    const px1 = Math.min(W - 1, ((lm.x1 + 24) & ~15) - 1);
    const py1 = Math.min(H - 1, ((lm.y1 + 22) & ~15) - 1);
    for (let y = py0; y <= py1; y++) for (let x = px0; x <= px1; x++) {
      const p = y * W + x;
      noBuild[p] = 1;
      if (!water[p] && zone[p] !== 3 && zone[p] !== 5 && zone[p] !== 6 && zone[p] !== 7) zone[p] = 4;
    }
  }

  // ── 0c. 100% Ground-Unit Spawn & Full Eastward Path Streets / Plazas (ZERO tanks on rooftops!) ───────────────
  const spawnPts = spawns.map((s) => ({
    id: s.id,
    x: Math.round(s.x) + 1,
    y: Math.round(yOfWy(s.y)),
    isGround: Boolean(s.isGround),
    driftPx: s.driftPx ?? 0,
    isHeavy: /hangar|landship|bunker|depot/.test(s.id),
    isMoving: (s.driftPx ?? 0) > 0,
  }));

  for (const sp of spawnPts) {
    if (!sp.isGround) continue;
    if (sp.isMoving) {
      // Full 3-tile-tall (48 px) asphalt boulevard centered on unit y + generous entry lead-in & exit margins
      // so even 42-px-tall heavy tanks and multi-unit columns stay 100% on street/plaza (zero roof overlap).
      const tyMid = Math.floor(sp.y / 16);
      const bandY0 = Math.max(0, (tyMid - 1) * 16);
      const bandY1 = Math.min(H - 1, (tyMid + 2) * 16 - 1);
      const sx0 = Math.max(0, (sp.x - 28) & ~15);
      const sx1 = Math.min(W - 1, ((sp.x + sp.driftPx + 36) & ~15) - 1);
      for (let y = bandY0; y <= bandY1; y++) {
        for (let x = sx0; x <= sx1; x++) {
          const p = y * W + x;
          noBuild[p] = 1;
          if (!water[p] && zone[p] !== 3 && zone[p] !== 7 && zone[p] !== 5) zone[p] = 2;
        }
      }
    } else {
      const rad = sp.isHeavy ? 32 : 20;
      const x0 = Math.max(0, (sp.x - rad) & ~15);
      const y0 = Math.max(0, (sp.y - rad) & ~15);
      const x1 = Math.min(W - 1, ((sp.x + rad + 15) & ~15) - 1);
      const y1 = Math.min(H - 1, ((sp.y + rad + 15) & ~15) - 1);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const p = y * W + x;
          noBuild[p] = 1;
          if (!water[p] && zone[p] !== 3 && zone[p] !== 7 && zone[p] !== 1 && zone[p] !== 2 && zone[p] !== 5) zone[p] = 4;
        }
      }
    }
  }

  // ── 1. Paint Base Ground Surfaces ─────────────────────────────────────────────────────────────────────────────
  const isRoadZone = (z) => z === 1 || z === 2 || z === 3;
  const zoneAt = (x, y) => (inb(x, y) ? zone[y * W + x] : 0);

  // Calm, clean 32x32 weathered urban asphalt (ST0/ST1 only: subtle longitudinal tire wear + sparse 2x1 aggregate flecks,
  // ZERO repeating 16x16 zig-zag crack stamp and ZERO checkerboard dither).
  const asphaltPatina = (x, y, vertical) => {
    const u = (vertical ? y : x) & 31;
    const v = (vertical ? x : y) & 31;
    // Faint broken longitudinal tire-wear streaks along the two lane tracks
    if (v === 3 && ((u >= 2 && u <= 5) || (u >= 19 && u <= 22))) return T.ST0;
    if (v === 12 && ((u >= 10 && u <= 13) || (u >= 25 && u <= 28))) return T.ST0;
    if (v === 19 && ((u >= 5 && u <= 8) || (u >= 22 && u <= 25))) return T.ST0;
    if (v === 28 && ((u >= 13 && u <= 16) || (u >= 28 && u <= 30))) return T.ST0;
    // Sparse 2x1 restrained dark tar/aggregate flecks (32x32 non-16-periodic)
    if (v === 6 && (u === 12 || u === 13)) return T.ST0;
    if (v === 15 && (u === 3 || u === 4)) return T.ST0;
    if (v === 23 && (u === 27 || u === 28)) return T.ST0;
    if (v === 30 && (u === 8 || u === 9)) return T.ST0;
    return T.ST1;
  };

  // Precompute Chebyshev (90-deg architectural) distance from plaza boundary (capped at 5) for crisp courtyard borders
  const dPlazaEdge = new Uint8Array(N).fill(5);
  for (let p = 0; p < N; p++) if (zone[p] !== 4) dPlazaEdge[p] = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    if (dPlazaEdge[p] === 0) continue;
    let mn = dPlazaEdge[p];
    if (x > 0 && dPlazaEdge[p - 1] + 1 < mn) mn = dPlazaEdge[p - 1] + 1;
    if (y > 0 && dPlazaEdge[p - W] + 1 < mn) mn = dPlazaEdge[p - W] + 1;
    if (x > 0 && y > 0 && dPlazaEdge[p - W - 1] + 1 < mn) mn = dPlazaEdge[p - W - 1] + 1;
    if (x + 1 < W && y > 0 && dPlazaEdge[p - W + 1] + 1 < mn) mn = dPlazaEdge[p - W + 1] + 1;
    dPlazaEdge[p] = mn;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const p = y * W + x;
    if (dPlazaEdge[p] === 0) continue;
    let mn = dPlazaEdge[p];
    if (x + 1 < W && dPlazaEdge[p + 1] + 1 < mn) mn = dPlazaEdge[p + 1] + 1;
    if (y + 1 < H && dPlazaEdge[p + W] + 1 < mn) mn = dPlazaEdge[p + W] + 1;
    if (x + 1 < W && y + 1 < H && dPlazaEdge[p + W + 1] + 1 < mn) mn = dPlazaEdge[p + W + 1] + 1;
    if (x > 0 && y + 1 < H && dPlazaEdge[p + W - 1] + 1 < mn) mn = dPlazaEdge[p + W - 1] + 1;
    dPlazaEdge[p] = mn;
  }

  for (let y = 0; y < H; y++) {
    const ly = y & 15;
    const wy = wyOf(y);
    const semR = Math.max(0, Math.min(SR - 1, Math.floor(wy / 16)));
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      const z = zone[p];
      if (z === 0) continue;
      const lx = x & 15;

      if (z === 1 || z === 2 || z === 3) {
        const nRoad = isRoadZone(zoneAt(x, y - 1)), sRoad = isRoadZone(zoneAt(x, y + 1));
        const wRoad = isRoadZone(zoneAt(x - 1, y)), eRoad = isRoadZone(zoneAt(x + 1, y));
        let col = T.ST1;
        if (z === 3) {
          const info = diagArmSignedDist(x, y);
          const d = info ? info.d : 0;
          const hw = info ? info.hw : 36;
          const ad = Math.abs(d);
          const along = ((x + y) % 32 + 32) % 32;
          if (d >= hw - 1.5) col = T.CN4;
          else if (d >= hw - 3.2) col = T.CN2;
          else if (d <= -hw + 1.5) col = T.K;
          else if (d <= -hw + 3.2) col = T.CN0;
          else if (ad <= 1.0) col = T.CN2;
          else if (d < -1.0 && d >= -2.4) col = T.ST0;
          else if (hw >= 38 && Math.abs(ad - 20) <= 0.7 && along >= 4 && along <= 10) col = T.CN1;
          else {
            // Subtle 45-degree longitudinal tire wear along diagonal expressway lanes (zero repeating cracks)
            const laneBand = Math.round(ad);
            const wear =
              ((laneBand === 9 || laneBand === 26) && ((along >= 3 && along <= 6) || (along >= 19 && along <= 22))) ||
              ((laneBand === 15 || laneBand === 32) && ((along >= 11 && along <= 14) || (along >= 26 && along <= 29)));
            col = wear ? T.ST0 : T.ST1;
          }
        } else if (!nRoad || !wRoad) {
          col = T.ST0;
        } else if (!sRoad || !eRoad) {
          col = T.CN0;
        } else if (z === 2) {
          // Crisp intersection zebra crosswalk bars only at genuine major boulevard crossings
          const wideH = zoneAt(x, y - 6) === 2 && zoneAt(x, y + 6) === 2;
          const nearCrossW = wideH && lx >= 2 && lx <= 4 && zoneAt(x - 6, y) === 1 && zoneAt(x - 14, y) === 1 && zoneAt(x - 6, y - 8) === 1 && zoneAt(x - 6, y + 8) === 1;
          const nearCrossE = wideH && lx >= 11 && lx <= 13 && zoneAt(x + 6, y) === 1 && zoneAt(x + 14, y) === 1 && zoneAt(x + 6, y - 8) === 1 && zoneAt(x + 6, y + 8) === 1;
          const midY = (zoneAt(x, y - 4) === 2 && zoneAt(x, y + 4) === 2) && (ly === 7);
          if ((nearCrossW || nearCrossE) && ((ly & 3) === 1 || (ly & 3) === 2)) {
            col = T.CN1;
          } else if (midY && lx >= 4 && lx <= 9) {
            col = T.CN2;
          } else {
            col = T.ST1;
          }
        } else {
          const wideV = zoneAt(x - 6, y) === 1 && zoneAt(x + 6, y) === 1;
          const nearCrossN = wideV && ly >= 2 && ly <= 4 && zoneAt(x, y - 6) === 2 && zoneAt(x, y - 14) === 2 && zoneAt(x - 8, y - 6) === 2 && zoneAt(x + 8, y - 6) === 2;
          const nearCrossS = wideV && ly >= 11 && ly <= 13 && zoneAt(x, y + 6) === 2 && zoneAt(x, y + 14) === 2 && zoneAt(x - 8, y + 6) === 2 && zoneAt(x + 8, y + 6) === 2;
          const midX = (zoneAt(x - 4, y) === 1 && zoneAt(x + 4, y) === 1) && (lx === 7);
          if ((nearCrossN || nearCrossS) && ((lx & 3) === 1 || (lx & 3) === 2)) {
            col = T.CN1;
          } else if (midX && ly >= 4 && ly <= 9) {
            col = T.CN2;
          } else {
            col = T.ST1;
          }
        }
        c[p] = col;
      } else if (z === 4) {
        // Grand Sunlit Civic Plaza: framed limestone courtyard border (interior flagstones painted in pass 3f
        // only on unshadowed plaza pixels so building drop shadows stay smooth and tile dedupe stays tight!)
        const dE = dPlazaEdge[p];
        const edgeNW = zoneAt(x - 1, y) !== 4 || zoneAt(x, y - 1) !== 4;
        const edgeSE = zoneAt(x + 1, y) !== 4 || zoneAt(x, y + 1) !== 4;
        if (dE === 1) {
          c[p] = edgeNW ? T.PL2 : edgeSE ? T.PL0 : T.PL1;
        } else {
          c[p] = T.PL1;
        }
      } else if (z === 5) {
        // Varied Grand Canal Waterfront Quays (distinct bright/timber/granite harbour zones break the comb completely!)
        const wN = y > 0 && water[p - W], wW = x > 0 && water[p - 1];
        const wS = y + 1 < H && water[p + W], wE = x + 1 < W && water[p + 1];
        const wS2 = y + 2 < H && water[p + 2 * W], wE2 = x + 2 < W && water[p + 2];
        const harbourSec = semR >= 214 ? Math.floor((semR - 214) / 15) : -1;
        const isTimber = harbourSec === 1 || harbourSec === 4;
        const isBreakwater = harbourSec === 2;
        if (wS || wE) c[p] = T.K;
        else if (wS2 || wE2) c[p] = isTimber ? T.TC0 : isBreakwater ? T.ST0 : T.CN0;
        else if (wN || wW) c[p] = isTimber ? T.PL2 : isBreakwater ? T.CN3 : T.CN4;
        else if ((y > 1 && water[p - 2 * W]) || (x > 1 && water[p - 2])) c[p] = isTimber ? T.PL1 : isBreakwater ? T.CN2 : T.CN3;
        else if (isTimber) {
          c[p] = (ly & 3) === 0 ? T.PL0 : T.PL1;
        } else if (isBreakwater) {
          c[p] = (lx === 0 || ly === 0) ? T.ST1 : T.CN1;
        } else {
          // Bright sunlit concrete quay esplanade (strong bright mass on canal screens!)
          c[p] = (lx === 0 || ly === 0) ? T.CN2 : T.CN3;
        }
      } else if (z === 6) {
        const nonParkN = zoneAt(x, y - 1) !== 6 && !water[p];
        const nonParkW = zoneAt(x - 1, y) !== 6 && !water[p];
        const nonParkS = zoneAt(x, y + 1) !== 6 && !water[p];
        const nonParkE = zoneAt(x + 1, y) !== 6 && !water[p];
        if (nonParkN || nonParkW) c[p] = T.PL2;
        else if (nonParkS || nonParkE) c[p] = T.PL0;
        else if (c[p] !== T.K && (c[p] < T.GR0 || c[p] > T.GR4)) c[p] = T.GR1;
      } else if (z === 7) {
        const nonN = zoneAt(x, y - 1) !== 7, nonS = zoneAt(x, y + 1) !== 7;
        const nonN2 = zoneAt(x, y - 2) !== 7, nonS2 = zoneAt(x, y + 2) !== 7;
        const nonN3 = zoneAt(x, y - 3) !== 7, nonS3 = zoneAt(x, y + 3) !== 7;
        const nonN4 = zoneAt(x, y - 4) !== 7, nonS4 = zoneAt(x, y + 4) !== 7;
        const trussPost = (x & 7) === 0 || (x & 7) === 1;
        if (nonN) c[p] = T.SB4;
        else if (nonN2 || nonN3) c[p] = trussPost ? T.SB4 : T.SB2;
        else if (nonS) c[p] = T.K;
        else if (nonS2 || nonS3) c[p] = trussPost ? T.SB3 : T.SB0;
        else if (nonN4) c[p] = T.CN3;
        else if (nonS4) c[p] = T.CN2;
        else if ((ly === 15 || ly === 0) && (lx >= 4 && lx <= 10)) c[p] = T.CN3;
        else c[p] = T.ST1;
      } else if (z === 10) {
        const edgeN = zoneAt(x, y - 1) !== 10, edgeW = zoneAt(x - 1, y) !== 10;
        const edgeS = zoneAt(x, y + 1) !== 10, edgeE = zoneAt(x + 1, y) !== 10;
        if (edgeN || edgeW) c[p] = T.K;
        else if (zoneAt(x, y - 2) !== 10 || zoneAt(x - 2, y) !== 10) c[p] = T.ST0;
        else if (edgeS || edgeE) c[p] = T.CN2;
        else {
          const tx = x & 15;
          const sleeper = (y & 3) === 1;
          if (tx === 4 || tx === 11) c[p] = T.CN3;
          else if (tx === 5 || tx === 12) c[p] = T.ST2;
          else if (tx >= 3 && tx <= 12 && sleeper) c[p] = T.ST1;
          else c[p] = T.ST0;
        }
      } else {
        const nearRoad = isRoadZone(zoneAt(x - 1, y)) || isRoadZone(zoneAt(x, y - 1));
        const edgeSE = isRoadZone(zoneAt(x + 1, y)) || isRoadZone(zoneAt(x, y + 1));
        if (nearRoad) c[p] = T.CN1;
        else if (edgeSE) c[p] = T.ST0;
        else c[p] = T.ST1;
      }
    }
  }

  // ── 2. Shadows, Canal Shelf, Clean Civilian Vehicles on Diagonal Expressway ──────────────────────────────────
  const shadowRemap = new Map([
    [T.ST3, T.ST0], [T.ST2, T.ST0], [T.ST1, T.K], [T.ST0, T.K],
    [T.CN4, T.CN0], [T.CN3, T.CN0], [T.CN2, T.ST1], [T.CN1, T.ST0], [T.CN0, T.ST0],
    [T.PL2, T.PL0], [T.PL1, T.PL0], [T.PL0, T.ST1],
    [T.GR4, T.GR1], [T.GR3, T.GR1], [T.GR2, T.GR0], [T.GR1, T.GR0], [T.GR0, T.K],
    [T.SB4, T.SB1], [T.SB3, T.SB1], [T.SB2, T.SB0], [T.SB1, T.ST1], [T.SB0, T.ST0],
    [T.TC3, T.TC1], [T.TC2, T.TC0], [T.TC1, T.TC0], [T.TC0, T.K],
    [T.VG2, T.VG0], [T.VG1, T.VG0], [T.VG0, T.K],
    [T.SK0, T.ST0],
  ]);

  // Hard 8px cast shadow under the elevated Diagonal Expressway
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (zone[y * W + x] !== 3) continue;
    if (zoneAt(x + 1, y) === 3 && zoneAt(x, y + 1) === 3) continue;
    for (let k = 1; k <= 8; k++) {
      const sx = x + k, sy = y + k;
      if (!inb(sx, sy)) continue;
      const sp = sy * W + sx;
      if (zone[sp] === 3 || water[sp]) continue;
      c[sp] = shadowRemap.get(c[sp]) ?? T.K;
    }
  }

  // Canal cast shadows, sunlit lap lines, and turquoise shelf
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (!water[p]) continue;
      let sh = false;
      for (let k = 1; k <= 7 && !sh; k++) {
        if (inb(x - k, y - k) && !water[(y - k) * W + (x - k)]) sh = true;
        else if (k <= 4 && ((inb(x - k, y) && !water[y * W + (x - k)]) || (inb(x, y - k) && !water[(y - k) * W + x]))) sh = true;
      }
      if (sh) {
        c[p] = CODE.DEEP_SH;
      } else {
        const touch = (inb(x + 1, y) && !water[y * W + x + 1]) || (inb(x, y + 1) && !water[(y + 1) * W + x]);
        if (touch) c[p] = CODE.LAP;
        else if (
          (inb(x + 2, y) && !water[y * W + x + 2]) || (inb(x, y + 2) && !water[(y + 2) * W + x]) ||
          (inb(x + 3, y) && !water[y * W + x + 3]) || (inb(x, y + 3) && !water[(y + 3) * W + x])
        ) {
          c[p] = CODE.SHELF;
        }
      }
    }
  }

  // Clean solid-roofed civilian vehicles on the Diagonal Expressway (tile-centred so zero extra tile bloat!)
  const carColors = [
    [T.PL2, T.PL1, T.PL0],
    [T.CN4, T.CN3, T.CN1],
    [T.TC3, T.TC2, T.TC0],
    [T.SB4, T.SB3, T.SB1],
  ];
  let parkedCars = 0;
  const diagCarSpots = [
    [40, 2920], [104, 2984], [184, 3064], [88, 3016], [168, 3096],
    [72, 2616], [136, 2680], [216, 2760], [104, 2680], [184, 2760],
  ];
  diagCarSpots.forEach(([cx, cy], idx) => {
    if (!inb(cx, cy) || zone[cy * W + cx] !== 3) return;
    const [hi, body, dk] = carColors[idx % carColors.length];
    // Solid 45-degree civilian van/truck (fills both parity diagonals so ZERO checkerboard holes!)
    for (let u = -2; u <= 2; u++) {
      for (let v = -1; v <= 1; v++) {
        const px = cx + u + v, py = cy + u - v;
        if (zoneAt(px, py) !== 3) continue;
        putLand(px + 2, py + 2, T.K);
        putLand(px + 1, py + 2, T.K);
      }
    }
    for (let u = -2; u <= 2; u++) {
      for (let v = -1; v <= 1; v++) {
        const px = cx + u + v, py = cy + u - v;
        if (zoneAt(px, py) !== 3) continue;
        const col = u === 1 ? T.ST0 : (v === 1 ? hi : v === 0 ? body : dk);
        putLand(px, py, col);
        if (zoneAt(px + 1, py) === 3) putLand(px + 1, py, u === 1 ? T.SK0 : col);
      }
    }
    parkedCars++;
  });

  // ── 3. District-Unified Superblock Generator (HIGH macro σV, LOW micro σV, TIGHT tile dedupe <= 1550!) ───────
  const cellCls = new Uint8Array(GW * GH);
  for (let gy = 0; gy < GH; gy++) {
    const semR = Math.floor(wyOf(gy * 16 + 8) / 16);
    if (semR >= 214) continue;
    for (let gx = 0; gx < GW; gx++) {
      let ok8 = 0, ok9 = 0, bad = 0, anyWater = false;
      for (let ly = 0; ly < 16; ly++) {
        for (let lx = 0; lx < 16; lx++) {
          const p = (gy * 16 + ly) * W + gx * 16 + lx;
          if (water[p]) { anyWater = true; break; }
          if (noBuild[p]) bad++;
          else if (zone[p] === 8) ok8++;
          else if (zone[p] === 9) ok9++;
        }
        if (anyWater) break;
      }
      if (!anyWater && bad === 0 && ok8 + ok9 >= 216) {
        cellCls[gy * GW + gx] = ok8 >= ok9 ? 2 : 1;
      }
    }
  }

  // Whole-district value choreography: each 11-tile vertical band has ONE unified sunlit side (bright pale concrete
  // OR bright sunlit steel-blue) and ONE unified deeply shadowed side (dark slate-navy)!
  function districtInfo(gx, gy) {
    const band = Math.floor(gy / 11);
    const eastSun = (band & 1) === 0;
    const sunlit = eastSun ? gx >= 8 : gx < 9;
    const brightMat = (band % 3 === 0) ? 1 : 0; // alternate pale-concrete districts vs sunlit steel-blue districts!
    return { sunlit, brightMat };
  }

  const used = new Uint8Array(GW * GH);
  const buildings = [];

  const canRect = (gx0, gy0, gw, gh) => {
    if (gx0 < 0 || gy0 < 0 || gx0 + gw > GW || gy0 + gh > GH) return false;
    for (let dy = 0; dy < gh; dy++) for (let dx = 0; dx < gw; dx++) {
      const idx = (gy0 + dy) * GW + (gx0 + dx);
      if (!cellCls[idx] || used[idx]) return false;
    }
    return true;
  };
  const markRect = (gx0, gy0, gw, gh) => {
    for (let dy = 0; dy < gh; dy++) for (let dx = 0; dx < gw; dx++) used[(gy0 + dy) * GW + (gx0 + dx)] = 1;
  };

  // Prefer WIDE chunky superblocks (no cascading 1x3 domino strips along diagonal expressway!)
  const SHAPES = [
    [4, 3], [3, 3], [4, 2], [2, 4], [3, 2], [2, 3], [2, 2], [3, 1], [2, 1], [1, 2], [1, 1],
  ];

  const screenTowerCount = new Map();
  for (let gy = 0; gy < GH; gy++) {
    for (let gx = 0; gx < GW; gx++) {
      const idx = gy * GW + gx;
      if (!cellCls[idx] || used[idx]) continue;

      let chosen = [1, 1];
      for (const [sw, sh] of SHAPES) {
        if (canRect(gx, gy, sw, sh)) { chosen = [sw, sh]; break; }
      }
      const [gw, gh] = chosen;
      markRect(gx, gy, gw, gh);

      const { sunlit, brightMat } = districtInfo(gx + (gw >> 1), gy + (gh >> 1));
      const area = gw * gh;
      const screenId = Math.floor(gy / 20);
      const towersHere = screenTowerCount.get(screenId) ?? 0;

      let tier;
      if (area >= 6 && towersHere < 2 && sunlit) {
        tier = 4; // Monumental Skyscraper Tower (24px cast shadow!)
        screenTowerCount.set(screenId, towersHere + 1);
      } else if (area >= 4 && sunlit) {
        tier = 3; // Tall Sunlit Superblock (16px shadow)
      } else if (area >= 4 && !sunlit) {
        tier = 1; // Deep Shadowed District Superblock
      } else if (sunlit) {
        tier = 2; // Bright Mid-Rise
      } else {
        tier = 0; // Shadowed Low Commercial Block
      }

      // 1px inset for tile-dedupe-friendly cohesive superblocks!
      const x0 = gx * 16 + 1;
      const y0 = gy * 16 + 1;
      const bw = gw * 16 - 2;
      const bh = gh * 16 - 2;

      const u = hash(gx, gy, 751);
      let mat;
      if (!sunlit) {
        // Unified dark shadowed district (deep navy-slate & shadowed steel-blue)
        mat = u < 0.72 ? 5 : 6;
      } else {
        // Unified bright sunlit district (80% district primary bright hue -> HUGE macro mass, ZERO striped confetti!)
        if (u < 0.78) mat = brightMat;
        else if (u < 0.92) mat = brightMat === 1 ? 0 : 1;
        else mat = 3; // subtle verdigris architectural accent (terracotta reserved for landmarks & canal containers!)
      }

      const wallH = [3, 4, 4, 5, 6][tier];
      const shadowLen = [4, 8, 8, 16, 24][tier];
      const style = Math.floor(hash(gx, gy, 743) * 3);
      buildings.push({ x0, y0, w: bw, h: bh, mat, tier, wallH, shadowLen, style, gx, gy, gw, gh, sunlit });
    }
  }

  // ── 3a. Asymmetric Varied Grand Canal Waterfront & Pier Structures (r=215..287, ZERO comb repetition!) ───────
  const canalTopGy = Math.max(1, Math.floor(yOfWy(286 * 16) / 16));
  const canalBotGy = Math.min(GH - 3, Math.floor(yOfWy(215 * 16) / 16));
  const containers = [];
  const tanks = [];
  for (let gy = canalTopGy; gy <= canalBotGy; gy++) {
    const semR = Math.floor(wyOf(gy * 16 + 8) / 16);
    const sec = Math.floor((semR - 214) / 15);
    const localR = (semR - 214) % 15;

    const tryQuayBuilding = (gx, gw, gh, mat, tier) => {
      const x0 = gx * 16 + 1, y0 = gy * 16 + 1, bw = gw * 16 - 2, bh = gh * 16 - 2;
      for (let y = y0; y < y0 + bh; y += 2) for (let x = x0; x < x0 + bw; x += 2) {
        if (!inb(x, y) || water[y * W + x] || zone[y * W + x] === 1 || zone[y * W + x] === 4) return false;
      }
      for (const sp of spawnPts) {
        if (Math.abs(sp.x - (x0 + bw / 2)) < bw / 2 + 18 && Math.abs(sp.y - (y0 + bh / 2)) < bh / 2 + 18) return false;
      }
      for (const lm of lmRects) {
        if (x0 < lm.x1 + 4 && x0 + bw > lm.x0 - 4 && y0 < lm.y1 + 4 && y0 + bh > lm.y0 - 4) return false;
      }
      buildings.push({ x0, y0, w: bw, h: bh, mat, tier, wallH: 4, shadowLen: 12, style: 0, gx, gy, gw, gh, sunlit: true });
      return true;
    };

    if (sec === 0 && localR === 3) tryQuayBuilding(0, 1, 4, 0, 2);
    if (sec === 1 && localR === 6) tryQuayBuilding(0, 1, 3, 2, 2);
    if (sec === 2 && localR === 2) tryQuayBuilding(0, 1, 5, 1, 3);
    if (sec === 3 && localR === 5) tryQuayBuilding(0, 1, 3, 0, 2);
    if (sec === 4 && localR === 4) tryQuayBuilding(0, 1, 4, 3, 2);

    // Asymmetric east pier cargo containers, sheds & storage tanks on solid pier spine (x=172..184, clear of road & spawns!)
    const spineClear = (y0, h) => {
      for (const sp of spawnPts) if (Math.abs(sp.x - 178) < 20 && Math.abs(sp.y - (y0 + h / 2)) < h / 2 + 18) return false;
      return true;
    };
    if (localR === 11 && sec % 2 === 0) {
      containers.push({ x0: 2, y0: gy * 16 + 2, w: 12, h: 28, col: sec === 0 ? T.TC2 : T.VG1, lit: sec === 0 ? T.TC3 : T.VG2, dk: sec === 0 ? T.TC0 : T.VG0 });
    }
    if (localR === 1 && sec % 2 === 1) {
      tanks.push({ cx: 9, cy: gy * 16 + 10, r: 6 });
      tanks.push({ cx: 9, cy: gy * 16 + 26, r: 6 });
    }
    if (localR === 4 && sec === 0 && spineClear(gy * 16 + 2, 24)) {
      containers.push({ x0: 171, y0: gy * 16 + 2, w: 12, h: 24, col: T.TC2, lit: T.TC3, dk: T.TC0 });
    }
    if (localR === 8 && sec === 1 && spineClear(gy * 16 + 2, 32)) {
      containers.push({ x0: 171, y0: gy * 16 + 2, w: 12, h: 32, col: T.SB2, lit: T.SB3, dk: T.SB0 });
    }
    if (localR === 3 && sec === 2 && spineClear(gy * 16 + 2, 28)) {
      containers.push({ x0: 171, y0: gy * 16 + 2, w: 12, h: 28, col: T.VG1, lit: T.VG2, dk: T.VG0 });
    }
    if (localR === 9 && sec === 3 && spineClear(gy * 16 + 2, 24)) {
      tanks.push({ cx: 177, cy: gy * 16 + 8, r: 6 });
      tanks.push({ cx: 177, cy: gy * 16 + 22, r: 6 });
    }
    if (localR === 5 && sec === 4 && spineClear(gy * 16 + 2, 28)) {
      containers.push({ x0: 171, y0: gy * 16 + 2, w: 12, h: 28, col: T.TC2, lit: T.TC3, dk: T.TC0 });
    }
  }

  // Material ramp table: [parapetHi, roofLit, roofBody, roofShade, wallFace, wallDark]
  // Ramps 0 & 1 = strong bright sunlit masses (V ~0.78-0.86); Ramps 5 & 6 = deep shadowed districts (V ~0.24-0.31)!
  const MATS = [
    [T.SB4, T.SB4, T.SB3, T.SB2, T.SB0, T.ST0], // 0: sunlit bright steel-blue
    [T.CN4, T.CN4, T.CN3, T.CN2, T.CN0, T.ST0], // 1: sunlit bright pale concrete
    [T.TC3, T.TC2, T.TC2, T.TC1, T.TC0, T.K],   // 2: waterfront terracotta shed
    [T.VG2, T.VG2, T.VG1, T.VG0, T.VG0, T.K],   // 3: verdigris copper accent
    [T.SB4, T.SB3, T.SB2, T.SB1, T.SB0, T.ST0], // 4: glass
    [T.ST3, T.ST2, T.ST1, T.ST0, T.ST0, T.K],   // 5: SHADOWED deep navy-slate district block (DARK MASS!)
    [T.SB2, T.SB1, T.SB0, T.ST1, T.ST0, T.K],   // 6: SHADOWED deep steel-blue district block (DARK MASS!)
  ];

  const bHeight = new Uint8Array(N);
  for (const b of buildings) {
    const hv = b.tier + 1;
    for (let y = b.y0; y < b.y0 + b.h; y++) for (let x = b.x0; x < b.x0 + b.w; x++) {
      if (inb(x, y) && !water[y * W + x]) bHeight[y * W + x] = Math.max(bHeight[y * W + x], hv);
    }
  }

  // ── 3b. Cast ALL building drop shadows FIRST onto ground (deduplicated so east/south corners never double-darken!) ──
  const bShadowed = new Uint8Array(N);
  for (const b of buildings) {
    const len = b.shadowLen;
    const x0 = b.x0, y0 = b.y0, x1 = b.x0 + b.w - 1, y1 = b.y0 + b.h - 1;
    for (let k = 1; k <= len; k++) {
      const sx = x1 + k;
      if (sx < W) {
        const sy0 = Math.max(0, y0 + k), sy1 = Math.min(H - 1, y1 + k);
        for (let sy = sy0; sy <= sy1; sy++) {
          const p = sy * W + sx;
          if (bShadowed[p] || bHeight[p] >= b.tier + 1) continue;
          bShadowed[p] = 1;
          if (water[p]) c[p] = CODE.DEEP_SH;
          else if (bHeight[p] === 0) c[p] = shadowRemap.get(c[p]) ?? T.K;
        }
      }
      const sy = y1 + k;
      if (sy < H) {
        const sx0 = Math.max(0, x0 + k), sx1 = Math.min(W - 1, x1 + k);
        for (let sx2 = sx0; sx2 <= sx1; sx2++) {
          const p = sy * W + sx2;
          if (bShadowed[p] || bHeight[p] >= b.tier + 1) continue;
          bShadowed[p] = 1;
          if (water[p]) c[p] = CODE.DEEP_SH;
          else if (bHeight[p] === 0) c[p] = shadowRemap.get(c[p]) ?? T.K;
        }
      }
    }
  }

  // ── 3c. Paint Buildings (1x Toaplan recessed parapet decks, facade bays & tile-aligned rooftop architecture) ──
  const sorted = buildings.slice().sort((a, b) => a.tier - b.tier || a.y0 - b.y0 || a.x0 - b.x0);
  const drawRoofBox = (x0, y0, w, h, wallH, [hi, lit, body, shade, wall, wallDk], drawSeams = true) => {
    const roofH = Math.max(5, h - wallH);
    const ry1 = y0 + roofH - 1;
    const x1 = x0 + w - 1;
    // South elevation wall with crisp 4px-periodic architectural window bays on mid/high-rise blocks
    for (let dy = 0; dy < wallH; dy++) {
      const y = y0 + roofH + dy;
      const bot = dy === wallH - 1;
      const winRow = (wallH >= 4 && dy === 1) || (wallH >= 5 && dy === 3);
      for (let x = x0; x <= x1; x++) {
        const left = x === x0, right = x === x1;
        const winBay = winRow && x > x0 + 1 && x < x1 - 1 && ((x & 3) === 1 || (x & 3) === 2);
        putLand(x, y, bot || right ? T.K : left ? shade : winBay ? wallDk : wall);
      }
    }
    // Roof deck: outer parapet coping + 2px recessed inner parapet shadow trench & SE inner catch-light
    const hasRecess = w >= 10 && roofH >= 8;
    const hasSeams = drawSeams && (w >= 32 && roofH >= 24);
    for (let y = y0; y <= ry1; y++) {
      const dy = y - y0;
      const fromS = ry1 - y;
      const ly = y & 15;
      for (let x = x0; x <= x1; x++) {
        const dx = x - x0;
        const fromE = x1 - x;
        let col = body;
        if (dx === 0 && dy === 0) col = hi;
        else if (dx === 0 || dy === 0) col = lit;
        else if (fromE === 0 || fromS === 0) col = shade;
        else if (hasRecess && dx >= 2 && fromE >= 2 && dy >= 2 && fromS >= 2) {
          if (dx === 2 || dy === 2) col = shade; // Recessed NW inner parapet shadow trench
          else if (fromE === 2 || fromS === 2) col = lit; // Inner SE parapet catch-light
          else if (hasSeams && dx >= 4 && fromE >= 4 && dy >= 4 && fromS >= 4 && ly === 0) {
            col = shade; // Subtle 16px tile-aligned precast roof panel seam on wide superblocks
          }
        }
        putLand(x, y, col);
      }
    }
    return { x0, y0, x1, ry1, roofH };
  };

  // Clamped pixel writer inside a roof's recessed interior deck (never breaks the 2px parapet frame!)
  const makeDeckPut = (base) => {
    const ix0 = base.x0 + 3, iy0 = base.y0 + 3, ix1 = base.x1 - 3, iy1 = base.ry1 - 3;
    return (x, y, col) => {
      if (x >= ix0 && x <= ix1 && y >= iy0 && y <= iy1) putLand(x, y, col);
    };
  };

  // Tile-aligned 1x Toaplan rooftop mechanical modules (fit 100% inside writable recessed deck with 0 clipped writes:
  // west/interior tiles start at +4 [4..13], east-most tiles start at +2 [2..11], all <= 10px wide including shadow!)
  const tileOx = (gx, b) => gx * 16 + (gx === b.gx + b.gw - 1 ? 2 : 4);

  // Module A: Twin HVAC chiller units with horizontal dark vent louvers + 1px hard SE shadow (10x7 footprint)
  const paintHvacTile = (gx, gy, b, ramp, shadowed, put) => {
    const [hi, lit, body, shade, wall, wallDk] = ramp;
    const ox = tileOx(gx, b), oy = gy * 16 + 4;
    const sh = shadowed ? T.K : shade;
    const boxHi = shadowed ? T.ST3 : hi;
    const boxBody = shadowed ? T.ST2 : body;
    const boxDk = shadowed ? T.ST0 : wall;
    const louver = shadowed ? T.K : wallDk;
    // Two 4x6 chillers at ox+0..3 and ox+5..8, oy+0..5 with 1px SE shadow (total x: ox..ox+9, y: oy..oy+6)
    for (const bx of [ox, ox + 5]) {
      for (let dy = 1; dy <= 6; dy++) for (let dx = 1; dx <= 4; dx++) {
        if (dx >= 4 || dy >= 6) put(bx + dx, oy + dy, sh);
      }
      for (let dy = 0; dy < 6; dy++) for (let dx = 0; dx < 4; dx++) {
        const isLouver = (dx === 1 || dx === 2) && (dy === 2 || dy === 4);
        const col = (dx === 0 || dy === 0) ? boxHi : (dx === 3 || dy === 5) ? boxDk : isLouver ? louver : boxBody;
        put(bx + dx, oy + dy, col);
      }
    }
  };

  // Module B: Stairwell bulkhead / elevator machine penthouse + 2px hard SE shadow (9x9 footprint)
  const paintBulkheadTile = (gx, gy, b, ramp, shadowed, put) => {
    const [hi, lit, body, shade, wall, wallDk] = ramp;
    const ox = tileOx(gx, b), oy = gy * 16 + 4;
    const sh = shadowed ? T.K : shade;
    // 2px hard SE cast shadow (total x: ox..ox+8, y: oy..oy+8)
    for (let dy = 2; dy <= 8; dy++) for (let dx = 2; dx <= 8; dx++) {
      if (dx >= 7 || dy >= 7) put(ox + dx, oy + dy, sh);
    }
    // 7x5 penthouse cap + 2px south wall with recessed dark access door
    for (let dy = 0; dy < 5; dy++) for (let dx = 0; dx < 7; dx++) {
      const col = (dx === 0 && dy === 0) ? hi : (dx === 0 || dy === 0) ? lit : (dx === 6 || dy === 4) ? shade : body;
      put(ox + dx, oy + dy, col);
    }
    for (let dy = 5; dy < 7; dy++) for (let dx = 0; dx < 7; dx++) {
      const door = dx === 3;
      put(ox + dx, oy + dy, (dy === 6 || dx === 6) ? T.K : door ? wallDk : wall);
    }
  };

  // Module C: Recessed architectural skylight strip (SK0 glass framed by lit/shade with crisp mullions; 10x7 footprint)
  const paintSkylightTile = (gx, gy, b, ramp, shadowed, put) => {
    const [, lit, , shade, ,] = ramp;
    const ox = tileOx(gx, b), oy = gy * 16 + 4;
    const frameNW = shadowed ? shade : shade;
    const frameSE = lit;
    for (let dy = 0; dy < 7; dy++) for (let dx = 0; dx < 10; dx++) {
      let col;
      if (dy === 0 || dx === 0) col = frameNW;
      else if (dy === 6 || dx === 9) col = frameSE;
      else if (dy === 1 || dx === 1) col = T.ST0; // NW glass recess shadow
      else if (dx === 4 || dx === 7) col = shade; // vertical skylight mullions
      else col = T.SK0;
      put(ox + dx, oy + dy, col);
    }
  };

  // Module D: Dual octagonal exhaust vent cowlings + 1px SE shadow (10x5 footprint)
  const paintDualVentsTile = (gx, gy, b, ramp, shadowed, put) => {
    const [, lit, body, shade, wall, wallDk] = ramp;
    const ox = tileOx(gx, b), oy = gy * 16 + 4;
    const sh = shadowed ? T.K : shade;
    for (const bx of [ox, ox + 5]) {
      for (let dy = 1; dy <= 4; dy++) for (let dx = 1; dx <= 4; dx++) {
        if (dx >= 4 || dy >= 4) put(bx + dx, oy + dy, sh);
      }
      for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
        const core = (dx === 1 || dx === 2) && (dy === 1 || dy === 2);
        const col = core ? (shadowed ? T.K : wallDk) : (dx === 0 || dy === 0) ? lit : (dx === 3 || dy === 3) ? wall : body;
        put(bx + dx, oy + dy, col);
      }
    }
  };

  for (const b of sorted) {
    const ramp = MATS[b.mat];
    const [hi, lit, body, shade, wall, wallDk] = ramp;
    const base = drawRoofBox(b.x0, b.y0, b.w, b.h, b.wallH, ramp, true);
    const putDeck = makeDeckPut(base);
    const shadowed = !b.sunlit;

    // Tile-aligned architectural setbacks, courtyards & rooftop mechanical units across sunlit AND shadowed blocks
    if (b.tier >= 3 && b.gw >= 3 && b.gh >= 2) {
      // Exact 16px-snapped inner skyscraper tower crown!
      const tx0 = (b.gx + 1) * 16;
      const ty0 = b.gy * 16 + 6;
      const tw = (b.gw - 2) * 16;
      const th = Math.max(16, (b.gh - 1) * 16 - 4);
      if (tw >= 16 && ty0 + th < base.ry1) {
        for (let y = ty0 + 4; y < Math.min(base.ry1, ty0 + th + 4); y++) {
          for (let x = tx0 + 4; x < Math.min(base.x1, tx0 + tw + 4); x++) putLand(x, y, shade);
        }
        const topRamp = b.tier >= 4 ? [T.CN4, T.CN4, T.CN4, T.CN2, T.CN0, T.ST0] : [hi, hi, lit, shade, wall, wallDk];
        const crown = drawRoofBox(tx0, ty0, tw, th, 3, topRamp, false);
        // Crown rooftop elevator penthouse (tier 4) or recessed skylight (tier 3) snapped inside 1 tile for tight dedupe
        const putCrown = makeDeckPut(crown);
        const cx = tx0 + 5;
        const cy = ty0 + 3;
        if (b.tier >= 4) {
          for (let dy = 1; dy <= 6; dy++) for (let dx = 1; dx <= 7; dx++) {
            if (dx >= 6 || dy >= 5) putCrown(cx + dx, cy + dy, T.CN2);
          }
          for (let dy = 0; dy < 5; dy++) for (let dx = 0; dx < 6; dx++) {
            putCrown(cx + dx, cy + dy, (dx === 0 || dy === 0) ? T.CN4 : (dx === 5 || dy === 4) ? T.CN1 : T.CN3);
          }
        } else {
          for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 8; dx++) {
            const col = (dy === 0 || dx === 0) ? T.CN2 : (dy === 3 || dx === 7) ? T.CN4 : (dx === 4 ? T.CN2 : T.SK0);
            putCrown(cx - 1 + dx, cy + dy, col);
          }
        }
      }
    } else if (b.gw >= 3 && b.gh >= 2 && b.sunlit && b.style === 0) {
      // Exact 16px-aligned recessed sunlit courtyard lightwell + mechanical unit on west wing
      const cx0 = (b.gx + 1) * 16 + 2;
      const cy0 = b.gy * 16 + 8;
      const cw = (b.gw - 2) * 16 - 4;
      const ch = Math.max(10, (b.gh - 1) * 16 - 8);
      if (cw >= 10 && cy0 + ch < base.ry1 - 1) {
        for (let y = cy0; y < cy0 + ch; y++) for (let x = cx0; x < cx0 + cw; x++) {
          const shNW = y < cy0 + 3 || x < cx0 + 3;
          const litSE = y === cy0 + ch - 1 || x === cx0 + cw - 1;
          putLand(x, y, litSE ? lit : shNW ? T.ST0 : T.SK0);
        }
      }
      paintHvacTile(b.gx, b.gy, b, ramp, false, putDeck);
    } else if (b.gw >= 2 && b.gh >= 2 && b.sunlit && b.style === 1) {
      // Exact 16px-aligned crisp helipad + service bulkhead in NE corner if >= 3 wide
      const hcx = b.gx * 16 + 16, hcy = b.gy * 16 + 14;
      if (hcx - 6 > b.x0 + 2 && hcx + 6 < base.x1 - 2 && hcy - 6 > b.y0 + 2 && hcy + 6 < base.ry1 - 2) {
        for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
          const d = Math.hypot(dx, dy);
          if (d >= 4.2 && d <= 5.2) putLand(hcx + dx, hcy + dy, T.PL2);
        }
        for (let dy = -2; dy <= 2; dy++) { putLand(hcx - 2, hcy + dy, T.PL2); putLand(hcx + 2, hcy + dy, T.PL2); }
        for (let dx = -1; dx <= 1; dx++) putLand(hcx + dx, hcy, T.PL2);
      }
      if (b.gw >= 3) paintBulkheadTile(b.gx + b.gw - 1, b.gy, b, ramp, false, putDeck);
    } else if (b.gw >= 2 && b.gh >= 2) {
      // Medium & large sunlit (style 2) AND all shadowed superblocks: material-keyed tile-dedupe-friendly archetypes!
      if (b.mat === 1 || b.mat === 5) {
        paintBulkheadTile(b.gx, b.gy, b, ramp, shadowed, putDeck);
        paintHvacTile(b.gx + b.gw - 1, b.gy, b, ramp, shadowed, putDeck);
        if (b.gh >= 3) paintSkylightTile(b.gx + 1, b.gy + 1, b, ramp, shadowed, putDeck);
      } else {
        paintSkylightTile(b.gx, b.gy, b, ramp, shadowed, putDeck);
        paintDualVentsTile(b.gx + b.gw - 1, b.gy, b, ramp, shadowed, putDeck);
        if (b.gw >= 3) paintHvacTile(b.gx + 1, b.gy, b, ramp, shadowed, putDeck);
      }
    } else if (b.gw >= 2 && b.gh === 1) {
      // Compact horizontal strip block (2x1 or 3x1): material-keyed skylight or compact HVAC vents (1 tile/material!)
      const my = b.y0 + 3;
      if (b.mat === 0 || b.mat === 3 || b.mat === 6) {
        for (let t = 0; t < b.gw; t++) {
          const sx = (b.gx + t) * 16 + 4;
          for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 8; dx++) {
            const col = (dy === 0 || dx === 0) ? shade : (dy === 3 || dx === 7) ? lit : (dx === 4 ? shade : T.SK0);
            putDeck(sx + dx, my + dy, col);
          }
        }
      } else {
        for (let t = 0; t < b.gw; t++) {
          const sx = (b.gx + t) * 16 + 5;
          const sh = shadowed ? T.K : shade;
          for (let dy = 1; dy <= 3; dy++) for (let dx = 1; dx <= 6; dx++) {
            if (dx >= 5 || dy >= 3) putDeck(sx + dx, my + dy, sh);
          }
          for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 5; dx++) {
            putDeck(sx + dx, my + dy, (dx === 0 || dy === 0) ? lit : (dx === 2 && dy === 1) ? wallDk : (dx === 4 || dy === 2) ? wall : body);
          }
        }
      }
    } else if (b.gw === 1 && b.gh >= 2) {
      // Compact vertical block (1x2+): full writable deck X is [tile+4..tile+11] (8 px wide), 0 clipped writes!
      const ox = b.gx * 16 + 4, oy = b.gy * 16 + 4;
      if (b.mat === 0 || b.mat === 3 || b.mat === 6) {
        // 8x7 framed recessed skylight with center mullion (x: ox..ox+7, y: oy..oy+6)
        for (let dy = 0; dy < 7; dy++) for (let dx = 0; dx < 8; dx++) {
          let col;
          if (dy === 0 || dx === 0) col = shade;
          else if (dy === 6 || dx === 7) col = lit;
          else if (dy === 1 || dx === 1) col = T.ST0;
          else if (dx === 4) col = shade;
          else col = T.SK0;
          putDeck(ox + dx, oy + dy, col);
        }
      } else {
        // 6x5 penthouse cap + 2px south wall + 2px SE shadow (total 8x9: x: ox..ox+7, y: oy..oy+8)
        const sh = shadowed ? T.K : shade;
        for (let dy = 2; dy <= 8; dy++) for (let dx = 2; dx <= 7; dx++) {
          if (dx >= 6 || dy >= 7) putDeck(ox + dx, oy + dy, sh);
        }
        for (let dy = 0; dy < 5; dy++) for (let dx = 0; dx < 6; dx++) {
          const col = (dx === 0 && dy === 0) ? hi : (dx === 0 || dy === 0) ? lit : (dx === 5 || dy === 4) ? shade : body;
          putDeck(ox + dx, oy + dy, col);
        }
        for (let dy = 5; dy < 7; dy++) for (let dx = 0; dx < 6; dx++) {
          const door = dx === 2 || dx === 3;
          putDeck(ox + dx, oy + dy, (dy === 6 || dx === 5) ? T.K : door ? wallDk : wall);
        }
      }
    } else if (b.gw === 1 && b.gh === 1) {
      // Compact 1x1 block: material-keyed centered rooftop HVAC or skylight inside recessed parapet deck (1 tile/material!)
      const sx = b.gx * 16 + 5;
      const sy = b.gy * 16 + 4;
      if (b.mat === 0 || b.mat === 3 || b.mat === 6) {
        for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 6; dx++) {
          putDeck(sx + dx, sy + dy, (dy === 0 || dx === 0) ? shade : (dy === 2 || dx === 5) ? lit : T.SK0);
        }
      } else {
        const sh = shadowed ? T.K : shade;
        for (let dy = 1; dy <= 3; dy++) for (let dx = 1; dx <= 6; dx++) {
          if (dx >= 5 || dy >= 3) putDeck(sx + dx, sy + dy, sh);
        }
        for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 5; dx++) {
          putDeck(sx + dx, sy + dy, (dx === 0 || dy === 0) ? lit : (dx === 2 && dy === 1) ? wallDk : (dx === 4 || dy === 2) ? wall : body);
        }
      }
    }
  }

  // ── 3d. Long Inter-Building Cast Shadows (Mega-towers cast deep shadows across neighboring blocks!) ───────────
  for (const b of sorted) {
    if (b.tier < 3) continue;
    const len = b.tier >= 4 ? 16 : 8;
    const x0 = b.x0, y0 = b.y0, x1 = b.x0 + b.w - 1, y1 = b.y0 + b.h - 1;
    for (let k = 1; k <= len; k++) {
      const sx = x1 + k;
      if (sx < W) {
        for (let sy = Math.max(0, y0 + k); sy <= Math.min(H - 1, y1 + k); sy++) {
          const p = sy * W + sx;
          if (bHeight[p] > 0 && bHeight[p] < b.tier + 1 && !water[p]) c[p] = shadowRemap.get(c[p]) ?? T.ST0;
        }
      }
      const sy = y1 + k;
      if (sy < H) {
        for (let sx2 = Math.max(0, x0 + k); sx2 <= Math.min(W - 1, x1 + k); sx2++) {
          const p = sy * W + sx2;
          if (bHeight[p] > 0 && bHeight[p] < b.tier + 1 && !water[p]) c[p] = shadowRemap.get(c[p]) ?? T.ST0;
        }
      }
    }
  }

  // ── 3e. Paint Grand Canal Containers & Cylindrical Storage Tanks ──────────────────────────────────────────────
  for (const ct of containers) {
    let ok = true;
    for (let y = ct.y0; y < ct.y0 + ct.h && ok; y += 2) for (let x = ct.x0; x < ct.x0 + ct.w && ok; x += 2) {
      if (!inb(x, y) || water[y * W + x] || bHeight[y * W + x] > 0) ok = false;
    }
    if (!ok) continue;
    for (let k = 1; k <= 4; k++) {
      for (let y = ct.y0 + k; y < ct.y0 + ct.h + k; y++) putLand(ct.x0 + ct.w - 1 + k, y, T.ST0);
      for (let x = ct.x0 + k; x < ct.x0 + ct.w + k; x++) putLand(x, ct.y0 + ct.h - 1 + k, T.ST0);
    }
    for (let y = ct.y0; y < ct.y0 + ct.h; y++) for (let x = ct.x0; x < ct.x0 + ct.w; x++) {
      const top = y === ct.y0 || x === ct.x0;
      const bot = y === ct.y0 + ct.h - 1 || x === ct.x0 + ct.w - 1;
      const seam = ((y - ct.y0) % 7 === 0);
      putLand(x, y, bot ? T.K : top ? ct.lit : seam ? ct.dk : ct.col);
    }
  }
  for (const tk of tanks) {
    if (!inb(tk.cx, tk.cy) || water[tk.cy * W + tk.cx] || bHeight[tk.cy * W + tk.cx] > 0) continue;
    for (let dy = -tk.r; dy <= tk.r + 4; dy++) for (let dx = -tk.r; dx <= tk.r + 4; dx++) {
      if (Math.hypot(dx - 4, dy - 4) <= tk.r) putLand(tk.cx + dx, tk.cy + dy, T.ST0);
    }
    for (let dy = -tk.r; dy <= tk.r; dy++) for (let dx = -tk.r; dx <= tk.r; dx++) {
      const d = Math.hypot(dx, dy);
      if (d > tk.r) continue;
      const lit = dx + dy < -2;
      const rim = d > tk.r - 1.1;
      putLand(tk.cx + dx, tk.cy + dy, rim ? (dx + dy > 0 ? T.K : T.CN4) : lit ? T.CN4 : d < 2 ? T.CN1 : T.CN3);
    }
  }

  // ── 3f. Tile-Phase-Smart Asphalt Patina, Courtyard Limestone Flagstones & Raised Emerald Planter Islands ──────
  // Apply 32x32 longitudinal asphalt wear ONLY on pure unshadowed road tiles (4 phases -> tight tile dedupe!),
  // and framed courtyard borders + 32x16 running-bond limestone flagstones onto unshadowed plaza surfaces
  // so cast building shadows stay smooth and cohesive while plazas read as richly paved civic concourses.
  for (let ty = 0; ty < GH; ty++) {
    const y0 = ty * 16;
    for (let tx = 0; tx < GW; tx++) {
      const x0 = tx * 16;
      let pureRoadV = true, pureRoadH = true, purePlaza = true, anyUnshadowedPlaza = false;
      for (let ly = 0; ly < 16; ly++) {
        const off = (y0 + ly) * W + x0;
        for (let lx = 0; lx < 16; lx++) {
          const p = off + lx;
          const z = zone[p];
          const v = c[p];
          if (z !== 1 || (v !== T.ST1 && v !== T.CN2)) pureRoadV = false;
          if (z !== 2 || (v !== T.ST1 && v !== T.CN2)) pureRoadH = false;
          if (z !== 4 || dPlazaEdge[p] < 4 || v !== T.PL1) purePlaza = false;
          if (z === 4 && v === T.PL1) anyUnshadowedPlaza = true;
        }
      }
      if (pureRoadV || pureRoadH) {
        const vert = pureRoadV;
        for (let ly = 0; ly < 16; ly++) {
          const y = y0 + ly;
          for (let lx = 0; lx < 16; lx++) {
            const x = x0 + lx;
            const p = y * W + x;
            if (c[p] === T.ST1) c[p] = asphaltPatina(x, y, vert);
          }
        }
      } else if (purePlaza) {
        // Pure unshadowed interior plaza tile: 32x16 staggered running-bond limestone flagstones (only 2 tiles!)
        const hasVJoint = ((tx + ty) & 1) === 0;
        for (let ly = 0; ly < 16; ly++) {
          const y = y0 + ly;
          for (let lx = 0; lx < 16; lx++) {
            const p = y * W + x0 + lx;
            if (ly === 0 || (hasVJoint && lx === 0)) c[p] = T.PL0;
            else if (ly === 1 || (hasVJoint && lx === 1)) c[p] = T.PL2;
          }
        }
      } else if (anyUnshadowedPlaza) {
        // Edge or partially shadowed plaza tile: crisp framed courtyard border groove + horizontal flagstone course
        // only on unshadowed PL1 pixels (keeps cast shadows smooth and saves ~50 edge-shadow tiles!)
        for (let ly = 0; ly < 16; ly++) {
          const y = y0 + ly;
          for (let lx = 0; lx < 16; lx++) {
            const x = x0 + lx;
            const p = y * W + x;
            if (zone[p] !== 4 || c[p] !== T.PL1) continue;
            const dE = dPlazaEdge[p];
            if (dE === 3) c[p] = T.PL0;
            else if (dE >= 4) {
              if (ly === 0) c[p] = T.PL0;
              else if (ly === 1) c[p] = T.PL2;
            }
          }
        }
      }
    }
  }

  // Strictly 16px tile-aligned raised emerald planter islands (1 unique tile!) cleanly clear of spawns, paths, landmarks & roads.
  const planterUsed = new Uint8Array(GW * GH);
  const canPlacePlanter = (gx, gy) => {
    if (gx < 1 || gy < 1 || gx >= GW - 1 || gy >= GH - 1) return false;
    // Keep spacious spacing (>= 2 tiles apart) so civic plazas remain grand and calm
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const nx = gx + dx, ny = gy + dy;
      if (nx >= 0 && ny >= 0 && nx < GW && ny < GH && planterUsed[ny * GW + nx]) return false;
    }
    const x0 = gx * 16, y0 = gy * 16, x1 = x0 + 15, y1 = y0 + 15;
    // Entire tile + 6px surrounding apron must be pure open plaza (no road, building, water, or building shadow edge)
    for (let y = y0 - 6; y <= y1 + 6; y += 2) for (let x = x0 - 6; x <= x1 + 6; x += 2) {
      if (!inb(x, y) || water[y * W + x] || zone[y * W + x] !== 4 || bHeight[y * W + x] > 0) return false;
    }
    // Cleanly clear of every landmark footprint (including SE landmark shadow)
    for (const lm of lmRects) {
      if (x1 >= lm.x0 - 12 && x0 <= lm.x1 + 18 && y1 >= lm.y0 - 12 && y0 <= lm.y1 + 18) return false;
    }
    // Cleanly clear of every ground spawn & moving eastward ground travel corridor
    for (const sp of spawnPts) {
      const sx0 = sp.x - 24;
      const sx1 = sp.x + sp.driftPx + 24;
      const sy0 = sp.y - 24;
      const sy1 = sp.y + 24;
      if (x1 >= sx0 && x0 <= sx1 && y1 >= sy0 && y0 <= sy1) return false;
    }
    return true;
  };

  // Sculpted 12x12 raised limestone/emerald planter (lx=2..13, ly=2..13) + 2px SE shadow (lx/ly=14..15)
  const PLANTER_FOLIAGE = [
    [T.GR3, T.GR3, T.GR2, T.GR2, T.GR3, T.GR2, T.GR1, T.GR0],
    [T.GR3, T.GR2, T.GR2, T.GR3, T.GR2, T.GR2, T.GR1, T.GR0],
    [T.GR2, T.GR2, T.GR3, T.GR2, T.GR2, T.GR1, T.GR1, T.GR0],
    [T.GR2, T.GR3, T.GR2, T.GR2, T.GR1, T.GR2, T.GR1, T.GR0],
    [T.GR3, T.GR2, T.GR2, T.GR1, T.GR1, T.GR1, T.GR0, T.GR0],
    [T.GR2, T.GR2, T.GR1, T.GR1, T.GR2, T.GR1, T.GR0, T.GR0],
    [T.GR1, T.GR1, T.GR1, T.GR0, T.GR1, T.GR0, T.GR0, T.GR0],
    [T.GR0, T.GR0, T.GR0, T.GR0, T.GR0, T.GR0, T.GR0, T.GR0],
  ];
  let plazaPlanters = 0;
  for (let gy = 2; gy < GH - 2; gy++) {
    for (let gx = 1; gx < GW - 1; gx++) {
      if (!canPlacePlanter(gx, gy)) continue;
      // Verify the tile isn't already covered by a dark cast shadow from a tall neighbor
      const ox = gx * 16, oy = gy * 16;
      if (c[(oy + 4) * W + (ox + 4)] !== T.PL1 && c[(oy + 4) * W + (ox + 4)] !== T.PL2) continue;
      planterUsed[gy * GW + gx] = 1;
      plazaPlanters++;
      // 2px hard SE cast shadow strictly inside tile bounds [ox..ox+15, oy..oy+15]
      for (let dy = 4; dy <= 15; dy++) for (let dx = 4; dx <= 15; dx++) {
        if (dx >= 14 || dy >= 14) putLand(ox + dx, oy + dy, T.PL0);
      }
      // Raised limestone kerb frame (2..13) + recessed sculpted emerald foliage (4..11)
      for (let dy = 2; dy <= 13; dy++) for (let dx = 2; dx <= 13; dx++) {
        let col;
        if (dx === 2 || dy === 2) col = T.PL2; // NW sunlit kerb rim
        else if (dx === 13 || dy === 13) col = T.PL0; // SE shadowed kerb face
        else if (dx === 3 || dy === 3 || dx === 12 || dy === 12) col = (dx === 3 || dy === 3) ? T.PL1 : T.PL2;
        else col = PLANTER_FOLIAGE[dy - 4][dx - 4];
        putLand(ox + dx, oy + dy, col);
      }
    }
  }

  // ── 4. Bridge cast shadow onto the canal water ────────────────────────────────────────────────────────────────
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (zone[y * W + x] !== 7) continue;
    for (let k = 1; k <= 8; k++) putWater(x + k, y + k, CODE.DEEP_SH);
  }

  return { buildings: buildings.length, parkTrees: 0, parkedCars, plazaPlanters };
}
