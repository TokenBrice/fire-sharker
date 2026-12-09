// Classic Stage 7 "Metropolis & Canal" procedural city-block, street, bridge & quay generator (task t7).
// Pure deterministic Node ESM, palette codes only (zero alpha, zero noise, zero water/solid flips).
//
// Round 3 polish:
//   - Tight 16px-aligned architectural grid + discrete shadow steps (4, 8, 12 px) so unique tiles stay comfortably
//     under 1,500 (well within the 2 MB active-stage RAM cap) while every block has crisp non-repeating composition.
//   - Fixes Diagonal Expressway lane stripes to run PARALLEL along the NW->SE carriageway (x - y across, x + y along),
//     clears stray mid-highway islands into a clean twin-carriageway expressway with a bold concrete centre median.
//   - Steel-truss canal bridge at rows 15-16 gets full north/south Warren truss girders, sidewalks, and deck ribs.
//   - West embankment & east pier waterfront warehouses on the Grand Canal (rows 215..287) casting long shadows
//     across the turquoise woven canal water.
//
// Sacred invariants:
//   - NEVER flips a water pixel to land or a land pixel to water (100% semantic-centre agreement preserved).
//   - Keeps landmark footprints and ground-spawn clearings free of tall buildings.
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

  // Distance to nearest water pixel (Manhattan cap 20)
  const dWater = new Uint8Array(N).fill(20);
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

  // ── 0. Pre-analyze semantic grid to classify continuous roads, diagonal expressway, and bridge ─────────────────
  const K_ROAD_V = 5, K_ROAD_H = 6, K_BRIDGE = 7, K_BLOCK = 11;
  const SR = sem.length, SC = 20;
  const semAt = (r, col) => (r >= 0 && r < SR && col >= 0 && col < SC ? sem[r][col] : K_BLOCK);

  // semRole[r * 20 + col]: 0=block/lot, 1=roadV, 2=roadH, 3=roadDiag
  const semRole = new Uint8Array(SR * SC);
  for (let r = 0; r < SR; r++) {
    for (let col = 0; col < SC; col++) {
      const k = sem[r][col];
      // Diagonal expressway in rows 90..127 (sweeping NW->SE across the city; absorb stray 1-2 cell median blocks!)
      if (r >= 91 && r <= 126) {
        if (k === K_ROAD_V) { semRole[r * SC + col] = 3; continue; }
        // Absorb small 1-2 cell islands trapped inside the diagonal expressway (rows 95..124) so it reads as ONE bold viaduct
        if (k === K_BLOCK && r >= 94 && r <= 125) {
          let fNear = 0;
          for (let dr = -1; dr <= 1; dr++) for (let dc = -2; dc <= 2; dc++) {
            if (semAt(r + dr, col + dc) === K_ROAD_V) fNear++;
          }
          if (fNear >= 6) { semRole[r * SC + col] = 3; continue; }
        }
      }
      if (k !== K_ROAD_V && k !== K_ROAD_H) continue;
      // In the Grand Canal (rows >= 214), col 14 (`g`) is a continuous NORTH-SOUTH pier avenue!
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

  // Classify every land pixel on clean 16px tile cells wherever possible (minimizes tile fragmentation!)
  // 0=water, 1=roadV, 2=roadH, 3=roadDiag, 4=plaza, 5=quay, 6=park, 7=bridge, 8=blockHigh, 9=blockMid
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
      else if (sr === 3) zone[p] = 3;
      else if (sr === 2) zone[p] = 2;
      else if (sr === 1) zone[p] = 1;
      else if (k === K_BLOCK) zone[p] = 8;
      else if (r >= 214) zone[p] = 5;
      else zone[p] = 9;
    }
  }

  // Clean 45-degree bevel on the Diagonal Expressway (zone 3) using a crisp 45-deg diamond distance check (no fuzzy wobble!)
  {
    const diag = new Uint8Array(N);
    for (let p = 0; p < N; p++) if (zone[p] === 3) diag[p] = 1;
    const yTop = Math.max(8, yOfWy(2064)), yBot = Math.min(H - 9, yOfWy(1440));
    const tmp = new Uint16Array(N);
    const RAD = 6;
    for (let y = yTop; y <= yBot; y++) {
      let s = 0;
      for (let x = 0; x < W; x++) {
        if (x === 0) for (let k = -RAD; k <= RAD; k++) s += diag[y * W + Math.max(0, Math.min(W - 1, k))];
        else s += diag[y * W + Math.min(W - 1, x + RAD)] - diag[y * W + Math.max(0, x - RAD - 1)];
        tmp[y * W + x] = s;
      }
    }
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let y = yTop; y <= yBot; y++) {
        if (y === yTop) for (let k = -RAD; k <= RAD; k++) s += tmp[Math.max(yTop, Math.min(yBot, y + k)) * W + x];
        else s += tmp[Math.min(yBot, y + RAD) * W + x] - tmp[Math.max(yTop, y - RAD - 1) * W + x];
        const p = y * W + x;
        if (water[p] || zone[p] === 2 || zone[p] === 6 || zone[p] === 5) continue;
        if (s > (2 * RAD + 1) * (2 * RAD + 1) * 0.48) zone[p] = 3;
        else if (zone[p] === 3) zone[p] = 9;
      }
    }
  }

  // Carve tile-aligned secondary avenues (full 16px tiles at gx = 5, 11 and every 6th row) through deep built-up zones
  // so every block cluster is framed by clean shadowed dark-asphalt canyons (AND tiles deduplicate cleanly!)
  const GW = Math.floor(W / 16); // 17
  const GH = Math.floor(H / 16); // 289
  for (let gy = 0; gy < GH; gy++) {
    const wyMid = wyOf(gy * 16 + 8);
    const r = Math.floor(wyMid / 16);
    if (r >= 213 || (r >= 89 && r <= 128)) continue;
    const isRowStreet = (gy % 6 === 3) && r > 18;
    for (let gx = 0; gx < GW; gx++) {
      const isColStreet = (gx === 5 || gx === 11);
      if (!isRowStreet && !isColStreet) continue;
      for (let ly = 0; ly < 16; ly++) {
        const y = gy * 16 + ly;
        for (let lx = 0; lx < 16; lx++) {
          const x = gx * 16 + lx;
          const p = y * W + x;
          if (zone[p] !== 8 && zone[p] !== 9) continue;
          // 12px roadway centred inside the 16px tile (2px concrete curb each side)
          if (isColStreet && lx >= 2 && lx <= 13) zone[p] = 1;
          else if (isRowStreet && ly >= 2 && ly <= 13) zone[p] = 2;
        }
      }
    }
  }

  // Keep-out mask for tall buildings
  const noBuild = new Uint8Array(N);
  for (let p = 0; p < N; p++) if (zone[p] !== 8 && zone[p] !== 9) noBuild[p] = 1;

  // Give every placed landmark a clean tile-snapped warm cream civic plaza apron!
  const lmRects = landmarks.map((l) => {
    const x0 = Math.max(0, l.x + 1);
    const y0 = Math.max(0, yOfWy(l.y));
    const x1 = Math.min(W - 1, x0 + l.w - 1);
    const y1 = Math.min(H - 1, y0 + l.h - 1);
    return { id: l.id, x0, y0, x1, y1, isCrane: /crane/.test(l.id) };
  });
  for (const lm of lmRects) {
    // Snap plaza boundary to clean 8px increments so plaza edges deduplicate cleanly
    const px0 = lm.isCrane ? Math.max(0, lm.x0 - 2) : Math.max(0, (lm.x0 - 4) & ~7);
    const py0 = lm.isCrane ? Math.max(0, lm.y0 - 2) : Math.max(0, (lm.y0 - 4) & ~7);
    const px1 = lm.isCrane ? Math.min(W - 1, lm.x1 + 2) : Math.min(W - 1, ((lm.x1 + 11) & ~7) - 1);
    const py1 = lm.isCrane ? Math.min(H - 1, lm.y1 + 2) : Math.min(H - 1, ((lm.y1 + 11) & ~7) - 1);
    for (let y = py0; y <= py1; y++) {
      for (let x = px0; x <= px1; x++) {
        const p = y * W + x;
        noBuild[p] = 1;
        if (!water[p] && (zone[p] === 8 || zone[p] === 9 || zone[p] === 1 || zone[p] === 2)) {
          zone[p] = lm.isCrane ? 5 : 4;
        }
      }
    }
  }

  // Keep ground spawns clear of skyscrapers (snapped cleanly to 16px cells so no stray tan slivers appear!)
  const spawnPts = spawns.map((s) => ({
    id: s.id,
    x: Math.round(s.x) + 1,
    y: Math.round(yOfWy(s.y)),
    rad: /hangar|landship|bunker|depot/.test(s.id) ? 16 : 10,
    isHeavy: /hangar|landship|bunker|depot/.test(s.id),
  }));
  for (const sp of spawnPts) {
    const x0 = Math.max(0, (sp.x - sp.rad) & ~15);
    const y0 = Math.max(0, (sp.y - sp.rad) & ~15);
    const x1 = Math.min(W - 1, ((sp.x + sp.rad + 15) & ~15) - 1);
    const y1 = Math.min(H - 1, ((sp.y + sp.rad + 15) & ~15) - 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const p = y * W + x;
        noBuild[p] = 1;
        // Heavy destructible structures sit on clean concrete apron plazas (zone 4); tanks/infantry sit on existing street/sidewalk
        if (sp.isHeavy && !water[p] && (zone[p] === 8 || zone[p] === 9)) zone[p] = 4;
      }
    }
  }

  // ── 1. Paint Base Ground Surfaces: Streets, Diagonal Expressway, Plazas, Quays, Parks, Bridge ──────────────────
  const isRoadZone = (z) => z === 1 || z === 2 || z === 3;
  const zoneAt = (x, y) => (inb(x, y) ? zone[y * W + x] : 0);

  // Distance from edge of diagonal expressway (for crisp concrete viaduct guardrails!)
  const dDiagEdge = new Uint8Array(N).fill(20);
  for (let p = 0; p < N; p++) if (zone[p] !== 3) dDiagEdge[p] = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    if (zone[p] !== 3) continue;
    if (x > 0 && dDiagEdge[p - 1] + 1 < dDiagEdge[p]) dDiagEdge[p] = dDiagEdge[p - 1] + 1;
    if (y > 0 && dDiagEdge[p - W] + 1 < dDiagEdge[p]) dDiagEdge[p] = dDiagEdge[p - W] + 1;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const p = y * W + x;
    if (zone[p] !== 3) continue;
    if (x + 1 < W && dDiagEdge[p + 1] + 1 < dDiagEdge[p]) dDiagEdge[p] = dDiagEdge[p + 1] + 1;
    if (y + 1 < H && dDiagEdge[p + W] + 1 < dDiagEdge[p]) dDiagEdge[p] = dDiagEdge[p + W] + 1;
  }

  for (let y = 0; y < H; y++) {
    const ly = y & 15;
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
          // Elevated Diagonal Metropolitan Expressway (runs NW -> SE!):
          // across = (x - y), along = (x + y) so lane markings run PARALLEL along the carriageway!
          const de = dDiagEdge[p];
          const nwEdge = !nRoad || !wRoad;
          const seEdge = !sRoad || !eRoad;
          if (nwEdge) col = T.CN4;
          else if (seEdge) col = T.K;
          else if (de === 2) col = (!isRoadZone(zoneAt(x - 2, y)) || !isRoadZone(zoneAt(x, y - 2))) ? T.CN2 : T.CN0;
          else if (de === 3) col = T.ST0;
          else {
            const across = ((x - y) % 48 + 48) % 48;
            const along = ((x + y) % 16 + 16) % 16;
            if (across === 0) col = T.CN3;                                // crisp raised centre median barrier!
            else if (across === 1) col = T.ST0;                           // median cast shadow
            else if (across === 24 && along >= 3 && along <= 10) col = T.PL2; // calm spaced dashed lane divider
            else if (across === 23 || across === 25) col = T.ST2;
            else col = T.ST1;
          }
        } else if (!nRoad || !wRoad) {
          col = T.ST0;
        } else if (!sRoad || !eRoad) {
          col = T.CN1;
        } else if (z === 2) {
          // Horizontal crosstown boulevard (dark asphalt + twin steel tram rails + dashed cream centre)
          if (ly === 7 || ly === 8) col = (lx >= 3 && lx <= 10) ? T.PL2 : T.ST2;
          else if (ly === 4 || ly === 11) col = T.ST3;
          else if (ly === 5 || ly === 12) col = T.ST0;
          else col = T.ST1;
        } else {
          // Vertical avenue / pier boulevard
          if (lx === 7 || lx === 8) col = (ly >= 3 && ly <= 10) ? T.PL2 : T.ST2;
          else if (lx === 4 || lx === 11) col = T.ST3;
          else if (lx === 5 || lx === 12) col = T.ST0;
          else col = T.ST1;
        }
        c[p] = col;
      } else if (z === 4) {
        // Warm cream civic plaza around landmarks & heavy spawn aprons (calm, 16px slab joints)
        const nearRoad = isRoadZone(zoneAt(x - 1, y)) || isRoadZone(zoneAt(x, y - 1));
        const edgeSE = isRoadZone(zoneAt(x + 1, y)) || isRoadZone(zoneAt(x, y + 1));
        if (nearRoad) c[p] = T.PL2;
        else if (edgeSE) c[p] = T.PL0;
        else if (lx === 0 || ly === 0) c[p] = T.PL0;
        else c[p] = T.PL1;
      } else if (z === 5) {
        // Concrete canal quay promenade (pale concrete slabs with lit NW coping & dark SE masonry face)
        const wN = y > 0 && water[p - W], wW = x > 0 && water[p - 1];
        const wS = y + 1 < H && water[p + W], wE = x + 1 < W && water[p + 1];
        const wS2 = y + 2 < H && water[p + 2 * W], wE2 = x + 2 < W && water[p + 2];
        if (wS || wE) c[p] = T.K;
        else if (wS2 || wE2) c[p] = T.CN0;
        else if (wN || wW) c[p] = T.CN4;
        else if ((y > 1 && water[p - 2 * W]) || (x > 1 && water[p - 2])) c[p] = T.CN3;
        else if (lx === 0 || ly === 0) c[p] = T.CN1;
        else c[p] = T.CN2;
      } else if (z === 6) {
        // Urban park: preserve PixelLab organic park grass + leafy tree-canopy Wang tiles, add crisp cream limestone curb!
        const nonParkN = zoneAt(x, y - 1) !== 6 && !water[p];
        const nonParkW = zoneAt(x - 1, y) !== 6 && !water[p];
        const nonParkS = zoneAt(x, y + 1) !== 6 && !water[p];
        const nonParkE = zoneAt(x + 1, y) !== 6 && !water[p];
        const nonPark2 = zoneAt(x, y - 2) !== 6 || zoneAt(x - 2, y) !== 6 || zoneAt(x, y + 2) !== 6 || zoneAt(x + 2, y) !== 6;
        if (nonParkN || nonParkW) c[p] = T.PL2;
        else if (nonParkS || nonParkE) c[p] = T.PL0;
        else if (nonPark2) c[p] = T.PL1;
        else if (c[p] !== T.K && (c[p] < T.GR0 || c[p] > T.GR4)) c[p] = T.GR3;
      } else if (z === 7) {
        // Iconic Steel-Truss Canal Bridge (rows 15-16 cols 2-5): north/south Warren truss girders + sidewalks + deck ribs!
        const nonN = zoneAt(x, y - 1) !== 7, nonS = zoneAt(x, y + 1) !== 7;
        const nonN2 = zoneAt(x, y - 2) !== 7, nonS2 = zoneAt(x, y + 2) !== 7;
        const nonN3 = zoneAt(x, y - 3) !== 7, nonS3 = zoneAt(x, y + 3) !== 7;
        const nonN4 = zoneAt(x, y - 4) !== 7, nonS4 = zoneAt(x, y + 4) !== 7;
        const nonN5 = zoneAt(x, y - 5) !== 7, nonS5 = zoneAt(x, y + 5) !== 7;
        const trussPost = (x & 7) === 0 || (x & 7) === 1;
        if (nonN) c[p] = T.SB4;                                 // sunlit north steel top chord
        else if (nonN2 || nonN3) c[p] = trussPost ? T.SB4 : T.SB2; // steel truss webbing
        else if (nonS) c[p] = T.K;                              // dark south bridge shadow lip
        else if (nonS2 || nonS3) c[p] = trussPost ? T.SB3 : T.SB0;
        else if (nonN4 || nonN5) c[p] = T.CN3;                  // north concrete pedestrian walk
        else if (nonS4 || nonS5) c[p] = T.CN2;                  // south concrete pedestrian walk
        else if (lx === 0 || lx === 15) c[p] = T.ST2;           // steel expansion deck ribs
        else if ((ly === 15 || ly === 0) && (lx >= 3 && lx <= 11)) c[p] = T.PL2; // dashed centre lane
        else c[p] = T.ST1;
      } else {
        // Urban block sidewalk & shadowed alley base (darker slate-stone so shadowed canyons pop against sunlit roofs!)
        const nearRoad = isRoadZone(zoneAt(x - 1, y)) || isRoadZone(zoneAt(x, y - 1));
        const edgeSE = isRoadZone(zoneAt(x + 1, y)) || isRoadZone(zoneAt(x, y + 1));
        if (nearRoad) c[p] = T.CN2;
        else if (edgeSE) c[p] = T.ST0;
        else c[p] = (lx === 0 || ly === 0) ? T.ST1 : T.ST2;
      }
    }
  }

  // ── 2. Crosswalks, Canal Shadows & Lap Lines, Bollards, Park Trees, Parked Vehicles ───────────────────────────
  for (let ty = 1; ty < GH - 1; ty++) {
    for (let tx = 1; tx < GW - 1; tx++) {
      const cx = tx * 16 + 8, cy = ty * 16 + 8;
      if (zone[cy * W + cx] !== 2) continue;
      const fromN = zone[(cy - 16) * W + cx] === 1;
      const fromS = zone[(cy + 16) * W + cx] === 1;
      if (!fromN && !fromS) continue;
      for (const side of [fromN ? -1 : 0, fromS ? 1 : 0]) {
        if (!side) continue;
        const y0 = ty * 16 + (side < 0 ? 1 : 12);
        for (let dy = 0; dy < 3; dy++) for (let dx = 2; dx < 14; dx++) {
          if ((dx & 3) < 2) putLand(tx * 16 + dx, y0 + dy, dy === 0 ? T.CN4 : T.CN3);
        }
      }
    }
  }

  // Canal hard cast shadows (CODE.DEEP_SH), sunlit lap lines (CODE.LAP), and turquoise edge shelf
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (!water[p]) continue;
      let sh = false;
      for (let k = 1; k <= 6 && !sh; k++) {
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
  // Mooring bollards along straight canal quays (every 32 px)
  for (let y = 8; y < H - 8; y += 32) {
    for (let x = 2; x < W - 2; x++) {
      if (zone[y * W + x] !== 5) continue;
      if ((water[y * W + x + 3] && !water[y * W + x + 1]) || (water[y * W + x - 3] && !water[y * W + x - 1])) {
        putLand(x, y, T.CN4); putLand(x + 1, y, T.ST0);
        putLand(x, y + 1, T.ST0); putLand(x + 1, y + 1, T.K);
      }
    }
  }

  // PixelLab organic park tree canopies are already painted by the Wang tileset in PARK zones!
  let parkTrees = 0;

  // Tiny bold parked vehicles along straight avenues (restrained & tile-aligned)
  const carColors = [
    [T.TC3, T.TC2, T.TC0],
    [T.PL2, T.PL1, T.PL0],
    [T.SB3, T.SB2, T.SB0],
  ];
  let parkedCars = 0;
  for (let ty = 2; ty < GH - 2; ty++) {
    for (let tx = 1; tx < GW - 1; tx++) {
      const cx = tx * 16 + 8, cy = ty * 16 + 8;
      const z = zone[cy * W + cx];
      if (z !== 1 && z !== 2) continue;
      if (hash(tx, ty, 731) > 0.12) continue;
      let pure = true;
      for (let dy = -6; dy <= 6 && pure; dy += 6) for (let dx = -6; dx <= 6 && pure; dx += 6) {
        if (zoneAt(cx + dx, cy + dy) !== z) pure = false;
      }
      if (!pure) continue;
      const [hi, body, dk] = carColors[Math.floor(hash(tx, ty, 732) * carColors.length)];
      if (z === 1) {
        const x0 = tx * 16 + 2, y0 = ty * 16 + 5;
        for (let dy = 0; dy < 6; dy++) {
          putLand(x0 + 3, y0 + dy + 1, T.K);
          putLand(x0, y0 + dy, dy === 1 || dy === 4 ? T.SK0 : hi);
          putLand(x0 + 1, y0 + dy, dy === 1 || dy === 4 ? T.SK0 : body);
          putLand(x0 + 2, y0 + dy, dk);
        }
        putLand(x0 + 1, y0 + 6, T.K); putLand(x0 + 2, y0 + 6, T.K);
      } else {
        const x0 = tx * 16 + 5, y0 = ty * 16 + 2;
        for (let dx = 0; dx < 6; dx++) {
          putLand(x0 + dx + 1, y0 + 3, T.K);
          putLand(x0 + dx, y0, dx === 1 || dx === 4 ? T.SK0 : hi);
          putLand(x0 + dx, y0 + 1, dx === 1 || dx === 4 ? T.SK0 : body);
          putLand(x0 + dx, y0 + 2, dk);
        }
        putLand(x0 + 6, y0 + 1, T.K); putLand(x0 + 6, y0 + 2, T.K);
      }
      parkedCars++;
    }
  }

  // ── 3. Procedural City-Block Building Generator (strictly 16px-aligned for lush skyline + tight RAM budget!) ────
  const cellCls = new Uint8Array(GW * GH);
  for (let gy = 0; gy < GH; gy++) {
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
      if (!anyWater && bad <= 40 && ok8 + ok9 >= 210) {
        cellCls[gy * GW + gx] = ok8 >= ok9 ? 2 : 1;
      }
    }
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

  // Larger dramatic building footprints (2x2, 3x2, 2x3, 2x1, 1x2, 1x1) create BIG value masses & low tile count!
  const SHAPES = [
    [3, 2], [2, 3], [2, 2], [3, 1], [1, 3], [2, 1], [1, 2], [1, 1],
  ];

  function pickMaterial(gx, gy, gw, gh, isHigh) {
    const u = hash(gx, gy, 751);
    if (gw >= 2 && gh >= 2 && u > 0.86) return 4; // glass skylight atrium on wide blocks
    if (isHigh) {
      if (u < 0.52) return 0; // steel-blue (signature Stage 7 identity!)
      if (u < 0.74) return 1; // pale concrete
      if (u < 0.87) return 2; // terracotta
      return 3;               // verdigris copper
    }
    if (u < 0.44) return 0;
    if (u < 0.70) return 1;
    if (u < 0.86) return 2;
    return 3;
  }

  for (let gy = 0; gy < GH; gy++) {
    for (let gx = 0; gx < GW; gx++) {
      const idx = gy * GW + gx;
      if (!cellCls[idx] || used[idx]) continue;

      const pref = Math.floor(hash(gx, gy, 741) * 5);
      const order = pref === 0 ? [0, 2, 5, 6, 7]
        : pref === 1 ? [1, 2, 6, 5, 7]
        : pref === 2 ? [2, 3, 4, 5, 6, 7]
        : pref === 3 ? [5, 6, 2, 7]
        : [3, 4, 2, 5, 6, 7];

      let chosen = [1, 1];
      for (const si of order) {
        const [sw, sh] = SHAPES[si];
        if (canRect(gx, gy, sw, sh)) { chosen = [sw, sh]; break; }
      }
      const [gw, gh] = chosen;
      markRect(gx, gy, gw, gh);

      let hiCnt = 0;
      for (let dy = 0; dy < gh; dy++) for (let dx = 0; dx < gw; dx++) if (cellCls[(gy + dy) * GW + (gx + dx)] === 2) hiCnt++;
      const isHigh = hiCnt * 2 >= gw * gh;

      const x0 = gx * 16 + 2;
      const y0 = gy * 16 + 2;
      const bw = gw * 16 - 4;
      const bh = gh * 16 - 4;

      const hRand = hash(gx, gy, 742);
      const area = gw * gh;
      let tier;
      if (area >= 4 && (isHigh || hRand > 0.42)) tier = 3;      // tall terraced skyline tower (12px shadow!)
      else if (area >= 2 && (isHigh || hRand > 0.38)) tier = 2; // tall mid-rise (8px shadow)
      else if (hRand > 0.28) tier = 1;                          // mid-rise (8px shadow)
      else tier = 0;                                            // low commercial block (4px shadow)

      // Discrete shadow lengths (4, 8, 12 px) snap cleanly across tile edges -> HUGE tile dedupe savings!
      const wallH = [3, 4, 5, 6][tier];
      const shadowLen = [4, 8, 8, 12][tier];
      const mat = pickMaterial(gx, gy, gw, gh, isHigh);
      const style = Math.floor(hash(gx, gy, 743) * 4);
      buildings.push({ x0, y0, w: bw, h: bh, mat, tier, wallH, shadowLen, style, gx, gy });
    }
  }

  // Grand Canal Waterfront Warehouses (rows 215..287): crisp tile-aligned maritime sheds & terraced depots
  // on the west embankment (gx = 0, x = 2..16) and east pier bastions (gx = 10, x = 160..174), casting 12px shadows
  // straight across the turquoise canal water!
  for (let gy = 2; gy < 73; gy += 4) {
    // West embankment warehouse (gx = 0, 14x36 px — leaves 12px sunlit quay promenade with bollards!)
    for (const [gx, gw, gh, salt] of [
      [0, 1, 2, 801],  // West waterfront warehouse (x 2..15, 2 tiles tall = 28 px!)
      [10, 1, 2, 802], // East pier bastion warehouse (x 162..175, clear of col 14 road & col 13 spawns!)
    ]) {
      const x0 = gx * 16 + 2, y0 = gy * 16 + 2, bw = gw * 16 - 4, bh = gh * 16 - 4;
      let ok = true;
      for (let y = y0; y < y0 + bh && ok; y += 2) {
        for (let x = x0; x < x0 + bw && ok; x += 2) {
          if (!inb(x, y) || water[y * W + x] || zone[y * W + x] === 1 || zone[y * W + x] === 4) ok = false;
        }
      }
      for (const sp of spawnPts) {
        if (Math.abs(sp.x - (x0 + bw / 2)) < bw / 2 + sp.rad && Math.abs(sp.y - (y0 + bh / 2)) < bh / 2 + sp.rad) ok = false;
      }
      for (const lm of lmRects) {
        if (x0 < lm.x1 + 4 && x0 + bw > lm.x0 - 4 && y0 < lm.y1 + 4 && y0 + bh > lm.y0 - 4) ok = false;
      }
      if (!ok) continue;
      const mat = hash(gy, salt, 781) < 0.55 ? 0 : hash(gy, salt, 782) < 0.85 ? 2 : 1;
      buildings.push({
        x0, y0, w: bw, h: bh, mat, tier: 2, wallH: 5, shadowLen: 12, style: gy % 2, gx, gy,
      });
    }
  }

  // Material ramp table: [parapetHi, roofLit, roofBody, roofShade, wallFace, wallDark]
  const MATS = [
    [T.SB4, T.SB3, T.SB2, T.SB1, T.SB0, T.ST0], // 0: steel-blue (primary Stage 7 signature!)
    [T.CN4, T.CN3, T.CN2, T.CN1, T.CN0, T.ST0], // 1: pale concrete
    [T.TC3, T.TC2, T.TC2, T.TC1, T.TC0, T.K],   // 2: terracotta
    [T.VG2, T.VG2, T.VG1, T.VG0, T.VG0, T.K],   // 3: verdigris copper
    [T.SB4, T.SB3, T.SB2, T.SB1, T.SB0, T.ST0], // 4: glass skylight
  ];

  const bHeight = new Uint8Array(N);
  for (const b of buildings) {
    const hv = b.tier + 1;
    for (let y = b.y0; y < b.y0 + b.h; y++) for (let x = b.x0; x < b.x0 + b.w; x++) {
      if (inb(x, y) && !water[y * W + x]) bHeight[y * W + x] = Math.max(bHeight[y * W + x], hv);
    }
  }

  const shadowRemap = new Map([
    [T.ST3, T.ST0], [T.ST2, T.ST0], [T.ST1, T.K], [T.ST0, T.K],
    [T.CN4, T.CN0], [T.CN3, T.CN0], [T.CN2, T.ST1], [T.CN1, T.ST0], [T.CN0, T.ST0],
    [T.PL2, T.PL0], [T.PL1, T.PL0], [T.PL0, T.ST1],
    [T.GR4, T.GR1], [T.GR3, T.GR1], [T.GR2, T.GR0], [T.GR1, T.GR0], [T.GR0, T.GR0],
    [T.SB4, T.SB1], [T.SB3, T.SB1], [T.SB2, T.SB0], [T.SB1, T.ST1], [T.SB0, T.ST0],
    [T.TC3, T.TC1], [T.TC2, T.TC0], [T.TC1, T.TC0], [T.TC0, T.K],
    [T.VG2, T.VG0], [T.VG1, T.VG0], [T.VG0, T.K],
    [T.SK0, T.ST0],
  ]);

  // ── 3a. Cast ALL building drop shadows FIRST onto ground (streets, plazas, parks, canals) ─────────────────────
  for (const b of buildings) {
    const len = b.shadowLen;
    const x0 = b.x0, y0 = b.y0, x1 = b.x0 + b.w - 1, y1 = b.y0 + b.h - 1;
    for (let k = 1; k <= len; k++) {
      const sx = x1 + k;
      if (sx < W) {
        const sy0 = Math.max(0, y0 + k), sy1 = Math.min(H - 1, y1 + k);
        for (let sy = sy0; sy <= sy1; sy++) {
          const p = sy * W + sx;
          if (bHeight[p] >= b.tier + 1) continue;
          if (water[p]) c[p] = CODE.DEEP_SH;
          else if (bHeight[p] === 0) c[p] = shadowRemap.get(c[p]) ?? T.K;
        }
      }
      const sy = y1 + k;
      if (sy < H) {
        const sx0 = Math.max(0, x0 + k), sx1 = Math.min(W - 1, x1 + k);
        for (let sx2 = sx0; sx2 <= sx1; sx2++) {
          const p = sy * W + sx2;
          if (bHeight[p] >= b.tier + 1) continue;
          if (water[p]) c[p] = CODE.DEEP_SH;
          else if (bHeight[p] === 0) c[p] = shadowRemap.get(c[p]) ?? T.K;
        }
      }
    }
  }

  // ── 3b. Paint Buildings (sorted low-to-high) ──────────────────────────────────────────────────────────────────
  const sorted = buildings.slice().sort((a, b) => a.tier - b.tier || a.y0 - b.y0 || a.x0 - b.x0);
  const drawRoofBox = (x0, y0, w, h, wallH, [hi, lit, body, shade, wall, wallDk], opts = {}) => {
    const roofH = Math.max(4, h - wallH);
    const ry1 = y0 + roofH - 1;
    const x1 = x0 + w - 1;
    for (let dy = 0; dy < wallH; dy++) {
      const y = y0 + roofH + dy;
      const bot = dy === wallH - 1;
      for (let x = x0; x <= x1; x++) {
        const left = x === x0, right = x === x1;
        const win = wallH >= 3 && dy >= 1 && dy < wallH - 1 && ((x - x0) % 4 === 1 || (x - x0) % 4 === 2) && !left && !right;
        putLand(x, y, bot || right ? T.K : left ? shade : win ? wallDk : wall);
      }
    }
    for (let y = y0; y <= ry1; y++) {
      for (let x = x0; x <= x1; x++) {
        const n = y === y0, s = y === ry1, we = x === x0, ea = x === x1;
        const n2 = y === y0 + 1, we2 = x === x0 + 1;
        let col = body;
        if (n && we) col = hi;
        else if (n || we) col = lit;
        else if (s || ea) col = shade;
        else if ((n2 || we2) && opts.parapet) col = shade;
        else if (opts.pitched) {
          const midY = y0 + (roofH >> 1);
          if (y === midY) col = hi;
          else if (y < midY) col = ((x - x0) & 3) === 0 ? body : lit;
          else col = ((x - x0) & 3) === 0 ? wall : shade;
        } else if (opts.skylight && x >= x0 + 3 && x <= x1 - 3 && y >= y0 + 3 && y <= ry1 - 3) {
          const mullion = (x - x0) % 5 === 0 || (y - y0) % 5 === 0;
          const glint = ((x + y) % 7 === 0) && x < x0 + (w >> 1) + 2;
          col = mullion ? lit : glint ? T.SB3 : T.SK0;
        }
        putLand(x, y, col);
      }
    }
    return { x0, y0, x1, ry1, roofH };
  };

  for (const b of sorted) {
    const ramp = MATS[b.mat];
    const [hi, lit, body, shade, wall, wallDk] = ramp;
    const isPitched = b.mat === 2 && b.w >= 12 && b.h >= 12 && b.tier <= 1 && (b.style & 1) === 0;
    const isSkylight = b.mat === 4 && b.w >= 18 && b.h >= 18;
    const base = drawRoofBox(b.x0, b.y0, b.w, b.h, b.wallH, ramp, {
      parapet: !isPitched && b.w >= 12 && b.h >= 12,
      pitched: isPitched,
      skylight: isSkylight,
    });

    const rw = b.w, rh = base.roofH;
    // Terraced setback upper tier on medium/tall non-pitched buildings (aligned cleanly for tight tile dedupe!)
    if (!isPitched && !isSkylight && b.tier >= 2 && rw >= 24 && rh >= 18) {
      const tw = Math.max(12, rw - 10);
      const th = Math.max(10, rh - 8);
      const tx0 = b.x0 + 4, ty0 = b.y0 + 3;
      const tSh = 3;
      for (let y = ty0 + tSh; y < Math.min(base.ry1, ty0 + th + tSh); y++) {
        for (let x = tx0 + tSh; x < Math.min(base.x1, tx0 + tw + tSh); x++) putLand(x, y, shade);
      }
      const topRamp = b.mat === 1 && b.tier >= 3 ? MATS[0] : [hi, hi, lit, shade, wall, wallDk];
      const top = drawRoofBox(tx0, ty0, tw, th, 2, topRamp, { parapet: true });

      if (b.tier === 3 && tw >= 16 && th >= 12) {
        const px0 = tx0 + 4, py0 = ty0 + 3, pw = Math.max(6, tw - 8), ph = Math.max(5, th - 7);
        for (let y = py0 + 2; y <= Math.min(top.ry1, py0 + ph + 1); y++) {
          for (let x = px0 + 2; x <= Math.min(top.x1, px0 + pw + 1); x++) putLand(x, y, shade);
        }
        drawRoofBox(px0, py0, pw, ph, 1, [hi, hi, lit, shade, wall, wallDk], {});
        if ((b.style & 1) === 0) {
          const ax = px0 + (pw >> 1), ay = py0 + (ph >> 1);
          putLand(ax, ay, T.CN4); putLand(ax, ay - 1, T.CN4); putLand(ax, ay - 2, T.TC3);
          for (let k = 1; k <= 5; k++) if (ax + k < base.x1 && ay + k < base.ry1) putLand(ax + k, ay + k, wall);
        }
      }
    }

    // Bold, restrained rooftop furniture on calm open roofs (aligned inside 16px sub-cells!)
    if (!isPitched && !isSkylight && rw >= 12 && rh >= 10 && b.tier <= 2) {
      const fType = Math.floor(hash(b.gx, b.gy, 771) * 5);
      const fx = b.x0 + 4, fy = b.y0 + 3;
      if (fType === 0 && rw >= 24 && rh >= 20) {
        const hcx = b.x0 + (rw >> 1), hcy = b.y0 + (rh >> 1);
        for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
          const d = Math.hypot(dx, dy);
          if (d >= 4.2 && d <= 5.2) putLand(hcx + dx, hcy + dy, T.PL2);
        }
        for (let dy = -2; dy <= 2; dy++) { putLand(hcx - 2, hcy + dy, T.PL2); putLand(hcx + 2, hcy + dy, T.PL2); }
        for (let dx = -1; dx <= 1; dx++) putLand(hcx + dx, hcy, T.PL2);
      } else if (fType === 1 && rw >= 12 && rh >= 10) {
        for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) putLand(fx + dx + 2, fy + dy + 2, wall);
        for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
          putLand(fx + dx, fy + dy, dx === 0 || dy === 0 ? T.CN4 : dx === 3 || dy === 3 ? T.CN0 : T.CN2);
        }
      } else if (fType === 2 && rw >= 16 && rh >= 10) {
        for (const ox of [0, 6]) {
          if (fx + ox + 5 >= base.x1) continue;
          for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 4; dx++) putLand(fx + ox + dx + 1, fy + dy + 1, wall);
          for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 4; dx++) {
            putLand(fx + ox + dx, fy + dy, dy === 0 ? T.CN4 : dx === 1 && dy === 1 ? T.ST0 : T.CN2);
          }
        }
      } else if (fType === 3 && rw >= 20 && rh >= 12) {
        const bx0 = b.x0 + 4, bw2 = Math.min(12, rw - 8), by0 = b.y0 + 3;
        for (let dx = 0; dx < bw2; dx++) {
          putLand(bx0 + dx, by0, T.PL2);
          putLand(bx0 + dx, by0 + 1, dx < 4 ? T.TC2 : T.SB3);
          putLand(bx0 + dx + 2, by0 + 2, wall);
          putLand(bx0 + dx + 2, by0 + 3, wall);
        }
      } else if (fType === 4 && rw >= 14 && rh >= 12) {
        const sx0 = b.x0 + 4, sy0 = b.y0 + 4, sw2 = Math.min(8, rw - 8), sh2 = Math.min(4, rh - 8);
        for (let dy = 0; dy < sh2; dy++) for (let dx = 0; dx < sw2; dx++) {
          putLand(sx0 + dx, sy0 + dy, dy === 0 ? T.SB4 : (dx % 3 === 0) ? T.SB2 : T.SK0);
        }
      }
    }
  }

  // ── 3c. Inter-building cast shadows ───────────────────────────────────────────────────────────────────────────
  for (const b of sorted) {
    if (b.tier < 2) continue;
    const len = 4;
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

  // ── 4. Bridge cast shadow onto the canal water ────────────────────────────────────────────────────────────────
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (zone[y * W + x] !== 7) continue;
    for (let k = 1; k <= 7; k++) putWater(x + k, y + k, CODE.DEEP_SH);
  }

  return { buildings: buildings.length, parkTrees, parkedCars };
}
