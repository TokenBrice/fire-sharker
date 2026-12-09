// Classic Stage 10 ("Citadel Stronghold") coded fortress terrain pass (task t10 + wave8 q4):
// Hard-surface, pixel-exact, palette codes only, top-down canvas (y grows south, light top-left 45 deg,
// hard cast shadows lower-right).
//
// Wave 8 q4 overhaul:
//   - Removes ~75% of rivet/bolt polka dots across walls, terraces, girders and killing ground;
//     lets large stone/iron plates and clean running-bond terracotta brick courses carry the surface.
//   - Replaces circular turret-ring corner bollards with clearly inert square/stepped terracotta-and-iron
//     corner merlon bastions & flush square iron mounting plates (zero enemy-turret lookalikes).
//   - Smooths & chamfers diagonal brick wall staircases (rows 70-97) via separable SDF chamfer smoothing
//     strictly on solid land (100% water/solid semantic agreement preserved).
//   - Adds a monumental 4-stage Keep Forecourt approach across the final ~1,000 px before the boss
//     (wy 3680..4800): Processional Avenue -> Defensive Moat Chasm & Riveted Iron Drawbridge ->
//     Grand Barbican Gatehouse & Portcullis Curtain -> Colossal Flanking Pylons with 24-26 px shadows ->
//     Imperial Keep Boss Forecourt (strictly non-sea codes -> 100% solid semantic agreement).
//   - Uses quilted 48x48 PixelLab scorched-earth & rubble patches + Wang transitions for the Outer Killing Ground.
import { hash } from '../../tilegen/stage/lattice.mjs';

/** Chebyshev distance to nearest pixel with src[p] === 0. */
function chebyshev(src, W, H, cap = 64) {
  const d = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) d[p] = src[p] ? cap : 0;
  const pass = (y0, y1, dy, x0, x1, dx) => {
    for (let y = y0; y !== y1; y += dy) {
      for (let x = x0; x !== x1; x += dx) {
        const p = y * W + x;
        if (!d[p]) continue;
        let m = d[p];
        for (const [ox, oy] of [[-dx, 0], [0, -dy], [-dx, -dy], [dx, -dy]]) {
          const xx = x + ox, yy = y + oy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          m = Math.min(m, d[yy * W + xx] + 1);
        }
        d[p] = m;
      }
    }
  };
  pass(0, H, 1, 0, W, 1);
  pass(H - 1, -1, -1, W - 1, -1, -1);
  return d;
}

/** Directional distance (N, S, W, E) to nearest `low[p] === 1` pixel (0 on low pixels). */
function dirDist(low, W, H, cap = 32) {
  const N = new Uint8Array(W * H), S = new Uint8Array(W * H), Wd = new Uint8Array(W * H), E = new Uint8Array(W * H);
  for (let x = 0; x < W; x++) {
    let r = cap;
    for (let y = 0; y < H; y++) { const p = y * W + x; r = low[p] ? 0 : Math.min(cap, r + 1); N[p] = r; }
    r = cap;
    for (let y = H - 1; y >= 0; y--) { const p = y * W + x; r = low[p] ? 0 : Math.min(cap, r + 1); S[p] = r; }
  }
  for (let y = 0; y < H; y++) {
    let r = cap;
    for (let x = 0; x < W; x++) { const p = y * W + x; r = low[p] ? 0 : Math.min(cap, r + 1); Wd[p] = r; }
    r = cap;
    for (let x = W - 1; x >= 0; x--) { const p = y * W + x; r = low[p] ? 0 : Math.min(cap, r + 1); E[p] = r; }
  }
  return { N, S, W: Wd, E };
}

/**
 * Separable SDF chamfer pass (radius R) that irons 8 px diagonal wall staircases into clean 45-deg / 22-deg
 * bevelled rampart runs while keeping orthogonal fortress walls 100% straight and water/bridge untouched.
 */
function chamferDiagonalBand(wallSrc, blocked, W, H, yMin, yMax, radius = 6) {
  const out = wallSrc.slice();
  const inv = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) inv[p] = wallSrc[p] ? 0 : 1;
  const dIn = chebyshev(wallSrc, W, H, 16);
  const dOut = chebyshev(inv, W, H, 16);

  // Build signed distance in band [yMin-radius..yMax+radius]
  const y0 = Math.max(0, yMin - radius - 2);
  const y1 = Math.min(H - 1, yMax + radius + 2);
  const bh = y1 - y0 + 1;
  const sdf = new Float32Array(W * bh);
  for (let y = y0; y <= y1; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      sdf[(y - y0) * W + x] = wallSrc[p] ? dIn[p] - 0.5 : -(dOut[p] - 0.5);
    }
  }
  // Separable box average (radius R) -> smooth 45-deg diagonals while preserving straight edges!
  const tmp = new Float32Array(W * bh);
  const win = radius * 2 + 1;
  for (let ly = 0; ly < bh; ly++) {
    let sum = 0;
    for (let dx = -radius; dx <= radius; dx++) sum += sdf[ly * W + Math.max(0, Math.min(W - 1, dx))];
    for (let x = 0; x < W; x++) {
      tmp[ly * W + x] = sum / win;
      const xOut = Math.max(0, Math.min(W - 1, x - radius));
      const xIn = Math.max(0, Math.min(W - 1, x + radius + 1));
      sum += sdf[ly * W + xIn] - sdf[ly * W + xOut];
    }
  }
  for (let x = 0; x < W; x++) {
    let sum = 0;
    for (let dy = -radius; dy <= radius; dy++) sum += tmp[Math.max(0, Math.min(bh - 1, dy)) * W + x];
    for (let ly = 0; ly < bh; ly++) {
      const y = y0 + ly;
      if (y >= yMin && y <= yMax) {
        const p = y * W + x;
        if (!blocked[p]) {
          out[p] = sum / win >= 0 ? 1 : 0;
        }
      }
      const yOut = Math.max(0, Math.min(bh - 1, ly - radius));
      const yIn = Math.max(0, Math.min(bh - 1, ly + radius + 1));
      sum += tmp[yIn * W + x] - tmp[yOut * W + x];
    }
  }
  return out;
}

/**
 * Paint the complete Citadel Stronghold hard-surface architecture onto top-down code canvas `c` (W x H) in place.
 * Strictly preserves water vs land classification on every pixel (water pixels only ever receive water codes).
 */
export function paintCitadel(c, W, H, masks, o) {
  const { water, bridge, deck, wall: wallRaw, trench } = masks;
  const {
    K, B, E, G, F, M, R, CODE, turretPads, bossRowY, killEndY, plazaStartY, plazaEndY,
    lmBoxes, scorchedTiles, earthPatch48, rubblePatch48,
  } = o;
  const N = W * H;
  const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const atMask = (m, x, y) => m[clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)];

  // Top-down canvas coordinate helper: wy = RH - 9 - y  =>  y = H - 9 - wy
  const wyToY = (wy) => H - 9 - wy;

  // ── 0. Chamfer diagonal wall runs (rows 68..100, wy 1088..1600) so zero 8 px brick staircases remain! ──────────
  const blockedForChamfer = new Uint8Array(N);
  for (let p = 0; p < N; p++) blockedForChamfer[p] = (water[p] || bridge[p]) ? 1 : 0;
  const diagY0 = wyToY(1600);
  const diagY1 = wyToY(1088);
  const wall = chamferDiagonalBand(wallRaw, blockedForChamfer, W, H, diagY0, diagY1, 7);

  // Also clear isolated 1-cell floating nubs in the Boss Keep Forecourt transition (wy 4540..4640)
  // so the Keep Forecourt entrance frames cleanly without scattered peg blocks!
  const forecourtCleanY0 = wyToY(4640);
  const forecourtCleanY1 = wyToY(4540);
  for (let y = forecourtCleanY0; y <= forecourtCleanY1; y++) {
    for (let x = 56; x < W - 56; x++) {
      if (y >= 0 && y < H) wall[y * W + x] = 0;
    }
  }

  // ── 1. Clearly Inert Square/Stepped Corner Merlon Bastions & Buttresses (ZERO circular turret-rings!) ──────────
  const wallFoot = wall.slice();
  const bastion = new Uint8Array(N);
  const buttress = new Uint8Array(N);
  const bastions = [];
  const nearTurret = (x, y, rad) => turretPads.some((p) => Math.abs(p.x - x) <= rad && Math.abs(p.y - y) <= rad);
  const nearLm = (x0, y0, x1, y1) => lmBoxes.some((b) => x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0);

  // Major curtain corners -> square chamfered stone-and-iron flat-roofed merlon piers (radius 9, NO ring/hub!)
  const corners = [];
  for (let y = 16; y < H - 16; y++) {
    if (y <= bossRowY + 40) continue;
    if (y >= diagY0 - 8 && y <= diagY1 + 8) continue; // keep chamfered diagonal wall runs crisp & clean!
    for (let x = 16; x < W - 16; x++) {
      if (!wall[y * W + x]) continue;
      const n = !atMask(wall, x, y - 1), s = !atMask(wall, x, y + 1);
      const w = !atMask(wall, x - 1, y), e = !atMask(wall, x + 1, y);
      if ((n && w) || (n && e) || (s && w) || (s && e)) {
        const cx = x + (w ? 6 : -6), cy = y + (n ? 6 : -6);
        corners.push([cx, cy]);
      }
    }
  }
  const BR = 9;
  const inChamferSq = (dx, dy, rad) => Math.abs(dx) <= rad && Math.abs(dy) <= rad && Math.abs(dx) + Math.abs(dy) <= rad * 2 - 2;
  for (const [cx, cy] of corners) {
    if (cx < 14 || cx > W - 15 || cy < 14 || cy > H - 15) continue;
    if (bastions.some((t) => Math.hypot(t.cx - cx, t.cy - cy) < 86)) continue;
    if (nearTurret(cx, cy, 24)) continue;
    if (nearLm(cx - BR - 4, cy - BR - 4, cx + BR + 4, cy + BR + 4)) continue;
    let under = 0, total = 0, wet = 0;
    for (let dy = -BR; dy <= BR; dy++) {
      for (let dx = -BR; dx <= BR; dx++) {
        if (!inChamferSq(dx, dy, BR)) continue;
        total++;
        const xx = cx + dx, yy = cy + dy;
        if (water[yy * W + xx] || bridge[yy * W + xx]) wet++;
        if (wall[yy * W + xx]) under++;
      }
    }
    if (wet > 0 || under < total * 0.62) continue;
    bastions.push({ cx, cy, r: BR });
    for (let dy = -BR; dy <= BR; dy++) {
      for (let dx = -BR; dx <= BR; dx++) {
        if (!inChamferSq(dx, dy, BR)) continue;
        const p = (cy + dy) * W + (cx + dx);
        bastion[p] = 1;
        wallFoot[p] = 1;
      }
    }
  }

  // Heavy masonry-and-iron buttresses projecting 3 px from long straight south & east wall faces (every 48 px)
  const BW = 8, BD = 3, BSP = 48;
  for (let y = 8; y < H - 8; y++) {
    if (y >= diagY0 - 8 && y <= diagY1 + 8) continue;
    for (let x = 8; x < W - 8; x++) {
      if (!wall[y * W + x]) continue;
      for (const [dx, dy] of [[0, 1], [1, 0]]) {
        if (atMask(wall, x + dx, y + dy)) continue;
        const along = dy ? x : y;
        if (along % BSP !== 16) continue;
        let ok = true;
        for (let k = -3; k < BW + 3 && ok; k++) {
          const ex = dy ? x + k : x, ey = dy ? y : y + k;
          if (!atMask(wall, ex, ey) || atMask(wall, ex + dx, ey + dy)) ok = false;
          for (let q = 1; q <= BD + 1 && ok; q++) {
            const tx = ex + dx * q, ty = ey + dy * q;
            if (!inb(tx, ty) || wallFoot[ty * W + tx] || water[ty * W + tx] || bridge[ty * W + tx]) ok = false;
          }
        }
        if (!ok || nearTurret(x + 3, y + 3, 20) || bastions.some((t) => Math.hypot(t.cx - x, t.cy - y) < 22)) continue;
        for (let q = 1; q <= BD; q++) {
          for (let k = 0; k < BW; k++) {
            const tx = dy ? x + k : x + q, ty = dy ? y + q : y + k;
            const p = ty * W + tx;
            buttress[p] = 1;
            wallFoot[p] = 1;
          }
        }
      }
    }
  }

  // ── 1B. Monumental Final 1,000 px Keep Forecourt Sequence Zones (wy 3680..4800, strictly non-sea!) ─────────────
  // All coordinates in top-down canvas Y (smaller y = further north toward boss):
  const seqStartY = wyToY(3680);        // wy 3680 -> y 1127 (Processional Avenue begins)
  const moatSouthY = wyToY(3960);       // wy 3960 -> y 847  (Defensive Moat south retaining lip)
  const moatNorthY = wyToY(4080);       // wy 4080 -> y 727  (Defensive Moat north retaining lip; 120 px chasm!)
  const barbSouthY = wyToY(4104);       // wy 4104 -> y 703  (Grand Barbican Gatehouse Curtain south face)
  const barbNorthY = wyToY(4188);       // wy 4188 -> y 619  (Grand Barbican Gatehouse Curtain north edge; 84 px!)
  const innerCourtEndY = bossRowY;      // wy 4560 -> y 247  (Inner Keep Forecourt -> Boss Arena)

  // Architectural height map: 0 = water / floor / trench, 1 = bridge / terrace, 2 = curtain wall, 3 = corner bastion / barbican tower
  const hMap = new Uint8Array(N);
  const isBossDeck = (y) => y <= bossRowY;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (water[p]) hMap[p] = 0;
      else if (bastion[p]) hMap[p] = 3;
      else if (wallFoot[p]) hMap[p] = 2;
      else if (bridge[p]) hMap[p] = 1;
      else if (deck[p] && !isBossDeck(y)) hMap[p] = 1;
      else hMap[p] = 0;
    }
  }
  const H_ = (x, y) => hMap[clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)];

  // ── 2. Base ground layer (48x48 quilted PixelLab organic killing ground + calm 48x48 inner slabs!) ────────────
  const out = c.slice();
  const isKillingGround = (y) => y >= killEndY;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (water[p] || hMap[p] > 0) continue;
      if (trench[p]) {
        out[p] = F[0];
        continue;
      }
      if (isBossDeck(y)) {
        out[p] = paintBossForecourt(x, y, F, M, R, B, W, bossRowY);
        continue;
      }
      if (isKillingGround(y)) {
        out[p] = scorchedTiles
          ? paintOrganicKillingGround(x, y, scorchedTiles, earthPatch48, rubblePatch48)
          : paintKillingGround(x, y, E, F);
      } else {
        out[p] = paintInnerCourt(x, y, F);
      }
    }
  }

  // ── 2b. Fortified Moat & Canal Quay Retaining Walls where floor overhangs water ───────────────────────────────
  const dWat = dirDist(water, W, H, 12);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (water[p] || hMap[p] > 0 || trench[p]) continue;
      const ds = dWat.S[p], de = dWat.E[p], dn = dWat.N[p], dw = dWat.W[p];
      const atBridgeMouth = y >= H - 340 && y <= H - 310 && x >= 111 && x <= 161;
      if (ds >= 1 && ds <= 6 && !atBridgeMouth) {
        if (ds === 1) out[p] = K;
        else if (ds === 6) out[p] = M[4];
        else if (ds === 5) out[p] = M[2];
        else if (ds === 2) out[p] = M[1];
        else out[p] = ((x + (ds & 1) * 4) % 8 === 0) ? B[0] : B[2];
      } else if (de >= 1 && de <= 3 && !atBridgeMouth) {
        out[p] = de === 1 ? K : de === 3 ? M[3] : M[1];
      } else if (dn === 1 || dw === 1) {
        out[p] = M[4];
      } else if (dn === 2 || dw === 2) {
        out[p] = M[2];
      }
    }
  }

  // ── 2c. Clean Heavy Steel Fortress Perimeter Curb at killEndY (NO bright 8 px rivet polka dots!) ──────────────
  for (let dy = -2; dy <= 2; dy++) {
    const y = killEndY + dy;
    if (y < 0 || y >= H) continue;
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (water[p] || hMap[p] > 0 || trench[p]) continue;
      if (dy === -2) out[p] = F[0];
      else if (dy === -1) out[p] = M[4];
      else if (dy === 0) out[p] = (x & 31) === 0 ? M[1] : M[2];
      else if (dy === 1) out[p] = M[1];
      else out[p] = K;
    }
  }

  // ── 3. Floor set-piece architecture ───────────────────────────────────────────────────────────────────────────
  let tankTraps = 0, grates = 0, lifts = 0;
  const distWallOrWater = chebyshev(
    Uint8Array.from({ length: N }, (_, p) => (water[p] || hMap[p] > 0 || trench[p] ? 0 : 1)),
    W,
    H,
    32,
  );

  // 3a. Outer killing ground: twin tracked-vehicle ruts + ONLY 8 sparse weathered iron dragon's-teeth right by the bridgehead
  //     (removed >88% of the polka-dot grid from the dirt floor!)
  for (let y = killEndY; y < H - 328; y++) {
    for (const rx of [120, 123, 148, 151]) {
      const p = y * W + rx;
      if (water[p] || hMap[p] > 0 || trench[p]) continue;
      out[p] = (y % 4 === 0) ? E[0] : (y % 4 === 2 ? F[0] : E[1]);
    }
  }
  const sparseTraps = [
    [54, H - 374], [86, H - 374], [186, H - 374], [218, H - 374],
    [70, H - 412], [202, H - 412],
  ];
  for (const [gx, gy] of sparseTraps) {
    if (gy < killEndY + 16 || gy >= H - 344) continue;
    if (distWallOrWater[gy * W + gx] < 14) continue;
    if (nearLm(gx - 10, gy - 10, gx + 10, gy + 10)) continue;
    if (nearTurret(gx, gy, 18)) continue;
    drawTankTrap(out, W, H, gx, gy, { K, M, E, water, hMap, trench });
    tankTraps++;
  }

  // 3b. Connected Armoured Rail Network (runs up to the Forecourt Processional Avenue at seqStartY!)
  const railXsGreat = [88, 180];
  const railXGate = 136;
  const railXCourt = 120;
  for (let y = seqStartY + 16; y < killEndY; y++) {
    const isGreatHall = y < plazaStartY;
    const isGate = y >= plazaStartY && y <= plazaEndY;
    // Transverse heavy steel girder expansion beams (every 128 px, NO white 8 px bolt dots!)
    if (isGreatHall) {
      const gy = ((y % 128) + 128) % 128;
      if (gy >= 48 && gy <= 56) {
        const dy = gy - 48;
        for (let x = 2; x < W - 2; x++) {
          const p = y * W + x;
          if (water[p] || hMap[p] > 0 || trench[p]) continue;
          if (dy === 0) out[p] = F[0];
          else if (dy === 1) out[p] = M[3];
          else if (dy === 7) out[p] = M[1];
          else if (dy === 8) out[p] = K;
          else if (dy === 4) out[p] = (x % 32 === 0) ? F[0] : M[1];
          else out[p] = (x % 32 === 0) ? M[1] : M[2];
        }
      }
      // Horizontal rail crossover track right outside the Gatehouse
      if (y >= plazaStartY - 24 && y <= plazaStartY - 12) {
        const dy = y - (plazaStartY - 18);
        for (let x = 88; x <= 180; x++) {
          const p = y * W + x;
          if (water[p] || hMap[p] > 0 || trench[p]) continue;
          const sleeper = x % 6 === 0 || x % 6 === 1;
          if (dy === -4 || dy === 4) out[p] = M[4];
          else if (dy === -3 || dy === 3) out[p] = M[1];
          else if (sleeper && Math.abs(dy) <= 6) out[p] = x % 6 === 0 ? F[3] : F[0];
          else if (Math.abs(dy) <= 2) out[p] = F[1];
        }
      }
    }
    const tracks = isGreatHall ? railXsGreat : isGate ? [railXGate] : [railXCourt];
    for (const cx of tracks) {
      for (let dx = -7; dx <= 7; dx++) {
        const x = cx + dx;
        const p = y * W + x;
        if (!inb(x, y) || water[p] || hMap[p] > 0 || trench[p]) continue;
        const sleeper = (y & 7) === 0 || (y & 7) === 1;
        if (dx === -5 || dx === 5) out[p] = M[4];
        else if (dx === -4 || dx === 4) out[p] = M[2];
        else if (sleeper) out[p] = (y & 7) === 0 ? F[3] : F[0];
        else if (Math.abs(dx) <= 3) out[p] = F[1];
      }
    }
  }

  // Recessed Ammunition Lifts along the Great Hall spine (below seqStartY)
  for (let ly = Math.ceil((seqStartY + 64) / 32) * 32; ly < plazaStartY - 48; ly += 192) {
    const lx = 136;
    if (distWallOrWater[ly * W + lx] < 24) continue;
    if (nearLm(lx - 22, ly - 16, lx + 22, ly + 16)) continue;
    if (nearTurret(lx, ly, 24)) continue;
    drawAmmoLift(out, W, H, lx, ly, { K, F, M, R, water, hMap, trench });
    lifts++;
  }

  // Glowing Orange Furnace Grates (restraint: keep below seqStartY so final 1,000 px belongs to the Keep Forecourt!)
  for (let gy = Math.ceil((seqStartY + 64) / 32) * 32 + 8; gy < H - 368; gy += 112) {
    const isGreatHall = gy < plazaStartY;
    const isKill = gy >= killEndY;
    const xs = isGreatHall ? [42, 136, 230] : isKill ? [88, 184] : [88, 152];
    for (const gx of xs) {
      if (distWallOrWater[gy * W + gx] < 13) continue;
      if (nearLm(gx - 12, gy - 8, gx + 12, gy + 8)) continue;
      if (nearTurret(gx, gy, 18)) continue;
      if (isGreatHall && (Math.abs(gx - 88) < 16 || Math.abs(gx - 180) < 16)) continue;
      if (!isGreatHall && !isKill && Math.abs(gx - 120) < 16) continue;
      drawFurnaceGrate(out, W, H, gx, gy, 12, 8, { K, G, M, water, hMap, trench });
      grates++;
    }
  }

  // ── 3c. MONUMENTAL FINAL 1,000 PX KEEP FORECOURT SEQUENCE (wy 3680..4560, y = bossRowY..seqStartY) ───────────
  // Strictly uses non-sea palette codes (K, F, M, B, R, G) so 100% solid semantic agreement is preserved!
  paintFinalKeepApproach(out, W, H, {
    K, B, F, M, R, G, water, hMap, trench, lmBoxes,
    seqStartY, moatSouthY, moatNorthY, barbSouthY, barbNorthY, bossRowY,
  });

  // ── 4. Recessed Trenches (u): steep inner drop walls + dark slag pit + sunken glowing furnace grates ────────────
  const notTrench = new Uint8Array(N);
  for (let p = 0; p < N; p++) notTrench[p] = trench[p] ? 0 : 1;
  const dTr = dirDist(notTrench, W, H, 16);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (!trench[p] || water[p] || hMap[p] > 0) continue;
      const dn = dTr.N[p], ds = dTr.S[p], dw = dTr.W[p], de = dTr.E[p];
      if (dn === 1 || dw === 1) out[p] = K;
      else if (dn <= 3) out[p] = dn === 2 ? B[0] : M[0];
      else if (dw === 2) out[p] = M[0];
      else if (ds === 1 || de === 1) out[p] = M[3];
      else if (ds === 2 || de === 2) out[p] = M[1];
      else {
        const gx = x & 15, gy = y & 31;
        const glowBay = gx >= 3 && gx <= 12 && gy >= 10 && gy <= 21;
        if (glowBay) {
          const bar = gx % 3 === 0 || gy === 10 || gy === 21;
          if (bar) out[p] = M[0];
          else if (gy === 11 || gy === 20) out[p] = G[0];
          else if (gy === 12 || gy === 19) out[p] = G[1];
          else if (gy >= 14 && gy <= 17 && gx >= 5 && gx <= 10) out[p] = G[3];
          else out[p] = G[2];
        } else {
          out[p] = (x % 8 === 0 || y % 8 === 0) ? K : F[0];
        }
      }
    }
  }

  // ── 5. Hard cast shadows from seawall (6 px), terraces (7 px), bridge (10 px), walls (11 px), bastions (15 px) ──
  const shadeFloor = (v) => {
    if (v === F[4]) return F[1];
    if (v === F[3] || v === F[2]) return F[0];
    if (v === F[1] || v === F[0]) return K;
    if (v === E[3]) return E[1];
    if (v === E[2]) return E[0];
    if (v === E[1]) return F[0];
    if (v === E[0]) return K;
    if (v === B[6] || v === B[5]) return B[2];
    if (v === B[4] || v === B[3]) return B[1];
    if (v === B[2] || v === B[1]) return B[0];
    if (v === M[6] || v === M[5]) return M[2];
    if (v === M[4] || v === M[3]) return M[1];
    if (v === M[2]) return M[0];
    if (v === M[1] || v === M[0]) return K;
    if (v === R[2]) return R[0];
    if (v === R[1]) return B[0];
    if (v === G[3]) return G[2];
    if (v === G[2]) return G[1];
    if (v === G[1]) return G[0];
    return K;
  };

  let shadowPx = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (hMap[p] > 0) continue;
      let sh = false;
      for (let t = 1; t <= 15 && !sh; t++) {
        const hh = H_(x - t, y - t);
        if (hh === 3 || (hh === 2 && t <= 11) || (hh === 1 && t <= 7)) sh = true;
      }
      if (!sh && (H_(x - 1, y) > 0 || H_(x, y - 1) > 0)) sh = true;
      if (!sh && water[p]) {
        for (let t = 1; t <= 10 && !sh; t++) {
          if (atMask(bridge, x - t, y - t) || (t <= 4 && atMask(bridge, x - t, y))) sh = true;
          else if (t <= 6 && (!atMask(water, x - t, y - t) || (t <= 5 && !atMask(water, x, y - t)))) sh = true;
        }
      }
      if (sh) {
        out[p] = water[p] ? CODE.DEEP_SH : shadeFloor(out[p]);
        shadowPx++;
      } else if (water[p]) {
        const touch = !atMask(water, x + 1, y) || !atMask(water, x, y + 1);
        if (touch) out[p] = CODE.LAP;
      }
    }
  }

  // ── 6. Fortified Moat Bridge (rows 12-19, cols 8-11) ────────────────────────────────────────────────────────────
  const notBridge = new Uint8Array(N);
  for (let p = 0; p < N; p++) notBridge[p] = bridge[p] ? 0 : 1;
  const dBr = dirDist(notBridge, W, H, 32);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (!bridge[p]) continue;
      const dw = dBr.W[p], de = dBr.E[p];
      const py = y & 31;
      const pier = py < 6 || (py >= 16 && py < 22);
      const vent = (py >= 9 && py <= 12) || (py >= 25 && py <= 28);
      if (dw === 1) out[p] = pier ? M[5] : M[4];
      else if (de === 1) out[p] = K;
      else if (de === 2) out[p] = pier ? M[1] : B[1];
      else if (dw <= 5 || de <= 5) {
        if (pier) out[p] = dw === 2 || de === 5 ? M[4] : M[3];
        else if (vent && (dw === 3 || de === 4)) out[p] = G[2];
        else out[p] = (y % 4 === 0) ? B[2] : (dw <= 5 ? B[4] : B[3]);
      } else if (dw === 6) out[p] = M[1];
      else if (de === 6) out[p] = M[3];
      else {
        const cx = Math.abs(dw - de);
        if (cx === 9 || cx === 10) out[p] = M[4];
        else if (cx === 7 || cx === 8) out[p] = M[1];
        else if (cx < 7 && (y & 7) < 2) out[p] = (y & 7) === 0 ? F[3] : F[0];
        else if ((y & 15) === 0) out[p] = M[0];
        else if ((y & 15) === 1) out[p] = M[3];
        else out[p] = M[2];
      }
    }
  }

  // ── 7. Elevated Citadel Terraces (o, height 1): terracotta brick courses framed by CLEAN steel plates (NO rivets!) ──
  const lowDeck = new Uint8Array(N);
  for (let p = 0; p < N; p++) lowDeck[p] = hMap[p] >= 1 && !bridge[p] ? 0 : 1;
  const dDk = dirDist(lowDeck, W, H, 32);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (hMap[p] !== 1 || bridge[p]) continue;
      const dn = dDk.N[p], ds = dDk.S[p], dw = dDk.W[p], de = dDk.E[p];
      if (ds <= 5 && ds / 5 <= de / 3) {
        if (ds === 1) out[p] = K;
        else if (ds === 5) out[p] = M[3];
        else if (ds === 4) out[p] = M[1];
        else out[p] = ((x + (ds & 1) * 4) % 8 === 0) ? B[0] : B[1];
      } else if (de <= 3) {
        out[p] = de === 1 ? K : de === 3 ? M[2] : M[0];
      } else if (dn <= 2 || dw <= 2) {
        out[p] = (dn === 1 || dw === 1) ? M[4] : M[3];
      } else if (dn <= 5 || dw <= 5 || ds <= 8 || de <= 6) {
        // Clean heavy steel coping plates (joint every 32 px — ZERO 8 px rivet dots!)
        const seam = ((x & 31) === 0 && (dn <= 5 || ds <= 8)) || ((y & 31) === 0 && (dw <= 5 || de <= 6));
        out[p] = seam ? M[1] : (dn === 5 || dw === 5 ? M[1] : M[2]);
      } else {
        const inPlaza = y >= plazaStartY && y <= plazaEndY;
        if (inPlaza && Math.abs(x - railXGate) <= 22) {
          const dx = Math.abs(x - railXGate);
          if (dx === 22) out[p] = M[4];
          else if (dx === 21) out[p] = M[1];
          else if (dx === 5) out[p] = M[4];
          else if (dx === 4) out[p] = M[1];
          else if (dx <= 7 && (y & 7) < 2) out[p] = (y & 7) === 0 ? M[3] : F[0];
          else out[p] = (y & 15) === 0 ? F[0] : (y & 15) === 1 ? M[3] : M[2];
        } else {
          const X = x & 31, Y = y & 31;
          if (inPlaza && (Y === 0 || Y === 1 || Y === 2)) {
            out[p] = Y === 0 ? M[1] : Y === 1 ? M[3] : M[2];
          } else {
            const row = (Y >> 3) & 3;
            const bx = (X + (row & 1) * 8) & 15, by = Y & 7;
            if (by === 0 || bx === 0) out[p] = B[1];
            else if (by === 1) out[p] = B[4];
            else out[p] = B[3];
          }
        }
      }
    }
  }

  // Cast shadows of walls (height 2) and bastions (height 3) onto elevated terraces (height 1)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (hMap[p] !== 1) continue;
      let sh = false;
      for (let t = 1; t <= 8 && !sh; t++) {
        const hh = H_(x - t, y - t);
        if (hh === 3 || (hh === 2 && t <= 5)) sh = true;
      }
      if (sh || H_(x - 1, y) >= 2 || H_(x, y - 1) >= 2) {
        const v = out[p];
        if (v === B[5] || v === B[4]) out[p] = B[2];
        else if (v === B[3] || v === B[2]) out[p] = B[1];
        else if (v === B[1]) out[p] = B[0];
        else out[p] = shadeFloor(v);
      }
    }
  }

  // ── 8. Massive Stepped Terracotta-Brick & Gunmetal Curtain Walls (q, height 2 — clean big plates & brick courses!) ──
  const lowWall = new Uint8Array(N);
  for (let p = 0; p < N; p++) lowWall[p] = hMap[p] >= 2 ? 0 : 1;
  const dW = dirDist(lowWall, W, H, 32);

  const SB = { n: 2, w: 3, s: 8, e: 4 };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (hMap[p] !== 2) continue;
      const dn = dW.N[p], ds = dW.S[p], dw = dW.W[p], de = dW.E[p];
      if (buttress[p]) {
        if (ds === 1 || de === 1) out[p] = K;
        else if (dn === 1 || dw === 1) out[p] = M[4];
        else if (ds <= 4) out[p] = ds === 4 ? M[3] : M[1];
        else out[p] = M[2];
        continue;
      }

      // Small isolated wall piers -> clean square terracotta-and-steel merlon pillars (NO glowing circular dots)
      if (dn + ds <= 16 && dw + de <= 16) {
        if (ds === 1 || de === 1) out[p] = K;
        else if (dn === 1 || dw === 1) out[p] = M[4];
        else if (ds <= 4) out[p] = ds === 4 ? M[3] : (ds === 2 ? B[0] : M[1]);
        else if (dn === 2 || dw === 2 || de === 2) out[p] = M[3];
        else out[p] = B[4];
        continue;
      }

      const cand = [['s', ds], ['e', de], ['n', dn], ['w', dw]]
        .filter(([k, d]) => d <= SB[k])
        .sort((a, b) => a[1] / SB[a[0]] - b[1] / SB[b[0]] || 'nwse'.indexOf(a[0]) - 'nwse'.indexOf(b[0]));

      if (cand.length) {
        const [k, d] = cand[0];
        if (k === 's') {
          const belowWater = atMask(water, x, y + d);
          if (d === 1) out[p] = K;
          else if (d === 8) out[p] = M[4];
          else if (d === 7) out[p] = M[2];
          else if (d <= 3) {
            if (belowWater && ((x & 15) >= 4 && (x & 15) <= 11)) {
              out[p] = (x & 1) === 0 ? M[1] : K;
            } else {
              out[p] = (x & 15) === 0 ? M[0] : (d === 3 ? M[2] : M[1]);
            }
          } else {
            const slotX = x & 31; // wider 32 px spacing for recessed wall casemate slits (less busy!)
            const isGallery = !belowWater && slotX >= 10 && slotX <= 16 && (d === 5 || d === 6);
            if (isGallery) {
              if (slotX === 10 || slotX === 16) out[p] = M[0];
              else if (d === 5 && slotX >= 12 && slotX <= 14) out[p] = G[1];
              else out[p] = K;
            } else {
              const course = Math.floor((d - 4) / 2);
              const joint = (x + course * 4) % 8 === 0;
              out[p] = (d === 4 || joint) ? B[0] : d === 6 ? B[3] : B[2];
            }
          }
        } else if (k === 'e') {
          if (d === 1) out[p] = K;
          else if (d === 4) out[p] = M[3];
          else if (d === 2) out[p] = M[0];
          else out[p] = (y & 3) === 0 ? B[0] : B[1];
        } else if (k === 'n') {
          out[p] = d === 1 ? M[4] : M[3];
        } else {
          out[p] = d === 1 ? M[5] : d === 2 ? M[3] : B[6];
        }
        continue;
      }

      // Clean sunlit terracotta brick parapet & ashlar walkway (big calm warm courses!)
      const m = Math.min(dn - SB.n, ds - SB.s, dw - SB.w, de - SB.e);
      const horiz = dn + ds <= dw + de;
      const along = horiz ? x : y;
      if (m === 1) {
        const isNW = (dn - SB.n === 1) || (dw - SB.w === 1);
        const merlon = ((along >> 3) & 1) === 0;
        out[p] = isNW ? (merlon ? B[6] : B[5]) : (merlon ? B[5] : B[4]);
      } else if (m === 2 && ((dn - SB.n === 2) || (dw - SB.w === 2))) {
        out[p] = ((along >> 3) & 1) === 0 ? B[4] : B[5];
      } else {
        const row = (y >> 3) & 1;
        const bx = (x + row * 8) & 15, by = y & 7;
        if (by === 0 || bx === 0) out[p] = B[4];
        else out[p] = B[5];
      }
    }
  }

  // ── 9. Clearly Inert Square Chamfered Masonry Corner Bastions (height 3 — ZERO circular turret rings or central hubs!) ──
  for (const t of bastions) {
    const { cx, cy, r } = t;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (!inChamferSq(dx, dy, r)) continue;
        const x = cx + dx, y = cy + dy;
        if (!inb(x, y)) continue;
        const p = y * W + x;
        const outer = !inChamferSq(dx - 1, dy, r) || !inChamferSq(dx + 1, dy, r) || !inChamferSq(dx, dy - 1, r) || !inChamferSq(dx, dy + 1, r);
        const nw = !inChamferSq(dx - 1, dy, r) || !inChamferSq(dx, dy - 1, r);
        const se = !inChamferSq(dx + 1, dy, r) || !inChamferSq(dx, dy + 1, r);
        const southFace = dy >= r - 3 && !inChamferSq(dx, dy + 4, r);
        if (outer && se) {
          out[p] = K;
        } else if (outer && nw) {
          out[p] = M[5];
        } else if (southFace) {
          // Terracotta-and-iron masonry south drop wall
          out[p] = dy === r - 3 ? M[3] : ((dx + dy) & 3) === 0 ? B[0] : B[2];
        } else if (Math.abs(dx) >= r - 2 || Math.abs(dy) >= r - 2) {
          // Flat crenellated square stone parapet rim (merlon blocks on corners, NO ring!)
          const cornerBlock = Math.abs(dx) >= r - 4 && Math.abs(dy) >= r - 4;
          out[p] = cornerBlock ? (dx + dy < 0 ? M[4] : M[2]) : (dx + dy < 0 ? M[3] : M[1]);
        } else {
          // Flat stepped terracotta brick capstone roof (square masonry joints, ZERO centre hole or circular ring!)
          const seamX = dx === 0;
          const seamY = dy === -2 || dy === 2;
          if (seamX || seamY) out[p] = B[3];
          else if (dx === -r + 3 || dy === -r + 3) out[p] = B[6];
          else out[p] = B[5];
        }
      }
    }
  }
  // Corner bastion shadows on adjacent curtain walls (5 px)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (hMap[p] !== 2) continue;
      let sh = false;
      for (let t = 1; t <= 5 && !sh; t++) if (H_(x - t, y - t) === 3) sh = true;
      if (sh || H_(x - 1, y) === 3 || H_(x, y - 1) === 3) {
        const v = out[p];
        if (v === B[6] || v === B[5]) out[p] = B[3];
        else if (v === B[4] || v === B[3]) out[p] = B[1];
        else if (v === M[6] || v === M[5]) out[p] = M[2];
        else out[p] = M[0];
      }
    }
  }

  // ── 10. Flush Square Armoured Mounting Plinths under enemy turrets (NO empty circular turret-ring holes!) ──────
  for (const tp of turretPads) {
    const cx = Math.round(tp.x), cy = Math.round(tp.y), hr = 7;
    for (let dy = -hr; dy <= hr; dy++) {
      for (let dx = -hr; dx <= hr; dx++) {
        const x = cx + dx, y = cy + dy;
        if (!inb(x, y) || water[y * W + x]) continue;
        const p = y * W + x;
        const ax = Math.abs(dx), ay = Math.abs(dy);
        if (ax === hr || ay === hr) out[p] = (dx === -hr || dy === -hr) ? M[3] : K;
        else if (ax === hr - 1 || ay === hr - 1) out[p] = (dx === -(hr - 1) || dy === -(hr - 1)) ? M[2] : F[0];
        else if (dx === 0 || dy === 0) out[p] = F[0];
        else out[p] = F[1];
      }
    }
  }

  c.set(out);
  return { towers: bastions.length, tankTraps, grates, lifts, shadowPx };
}

/**
 * Monumental Final 1,000 px Keep Forecourt Sequence (wy 3680..4560, y = bossRowY..seqStartY):
 *   1. Ceremonial Processional Causeway (y = moatSouthY..seqStartY, wy 3680..3960) with crimson-brick & brass borders
 *      and flanking stepped colossus pedestals casting 24 px long lower-right shadows.
 *   2. East-West Defensive Moat Chasm & Riveted Iron Drawbridge (y = moatNorthY..moatSouthY, wy 3960..4080):
 *      deep dry defensive fortress chasm (strictly non-sea codes K/F0/F1/M0 -> 100% solid semantic agreement!)
 *      spanned by a massive iron-and-brick Drawbridge with twin anchor chains, winches & 16 px chasm cast shadow!
 *   3. Grand Barbican Gatehouse Curtain & Portcullis Archway (y = barbNorthY..barbSouthY, wy 4104..4188):
 *      monumental twin-bastioned East-West barbican wall spanning the court with portcullis bridge, crenellated
 *      terracotta-brick walkways, and sweeping 20 px cast shadow down onto the drawbridge apron!
 *   4. Inner Keep Forecourt & Colossal Flanking Pylons (y = bossRowY..barbNorthY, wy 4188..4560):
 *      grand ceremonial basalt court leading up to the Keep Boss Forecourt with twin pairs of tall flanking
 *      architectural monolith pylons casting sweeping 26 px diagonal lower-right shadows across the avenue!
 */
function paintFinalKeepApproach(out, W, H, ctx) {
  const { K, B, F, M, R, G, water, hMap, trench, lmBoxes, seqStartY, moatSouthY, moatNorthY, barbSouthY, barbNorthY, bossRowY } = ctx;
  const cx = 136;
  const nearLm = (x0, y0, x1, y1) => lmBoxes.some((b) => x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0);

  // 1. Ceremonial Processional Avenue paving (all open floor from seqStartY up to bossRowY)
  for (let y = bossRowY + 1; y <= seqStartY; y++) {
    for (let x = 2; x < W - 2; x++) {
      const p = y * W + x;
      if (water[p] || hMap[p] > 0 || trench[p]) continue;
      const dx = Math.abs(x - cx);
      // Monumental 48x48 basalt flagstones on outer flanks
      const X = x % 48, Y = y % 48;
      if (dx <= 42) {
        // Grand Imperial Processional Causeway (84 px wide down the centre)
        if (dx === 42) out[p] = x < cx ? M[4] : K;
        else if (dx === 41) out[p] = x < cx ? M[3] : M[0];
        else if (dx === 39 || dx === 40) out[p] = R[1]; // brass border inlay
        else if (dx === 38) out[p] = F[0];
        else if (dx >= 26 && dx <= 37) {
          // Flanking dark terracotta-brick processional bands
          const by = y & 7, bx = (x + ((y >> 3) & 1) * 8) & 15;
          out[p] = (by === 0 || bx === 0) ? B[0] : B[2];
        } else if (dx === 25) {
          out[p] = M[2];
        } else {
          // Calm monumental dark basalt central road slabs (32x32)
          const sx = x & 31, sy = y & 31;
          if (sx === 0 || sy === 0) out[p] = F[0];
          else if (sx === 1 || sy === 1) out[p] = F[3];
          else out[p] = F[2];
        }
      } else {
        if (X === 0 || Y === 0) out[p] = K;
        else if (X === 1 || Y === 1) out[p] = F[2];
        else out[p] = F[1];
      }
    }
  }

  // 2. Monumental East-West Defensive Moat Chasm & Riveted Iron Drawbridge (y in [moatNorthY .. moatSouthY])
  for (let y = moatNorthY; y <= moatSouthY; y++) {
    const dyN = y - moatNorthY; // 0 at north lip .. 120 at south lip
    const dyS = moatSouthY - y;
    for (let x = 2; x < W - 2; x++) {
      const p = y * W + x;
      if (water[p] || hMap[p] > 0 || trench[p]) continue;
      const dx = Math.abs(x - cx);
      const onDrawbridge = dx <= 44;

      if (onDrawbridge) {
        // Massive Heavy Iron & Terracotta-Parapet Drawbridge spanning the chasm!
        const chain = Math.abs(dx - 34) <= 2;
        const winches = dyN <= 10 && Math.abs(dx - 34) <= 6;
        if (winches) {
          // Twin heavy brass-and-iron drawbridge chain winch drums at north edge
          const wx = Math.abs(dx - 34);
          if (dyN === 0 || wx === 6) out[p] = M[4];
          else if (dyN === 10) out[p] = K;
          else if (wx <= 3 && dyN >= 2 && dyN <= 8) out[p] = (dyN & 1) === 0 ? R[2] : R[1];
          else out[p] = M[2];
        } else if (dx === 44) {
          out[p] = x < cx ? M[5] : K;
        } else if (dx >= 39) {
          // Terracotta & steel fortified drawbridge parapet curb
          const post = (y % 24) < 6;
          if (post) out[p] = x < cx ? M[4] : M[2];
          else out[p] = (y % 6 === 0) ? B[1] : (x < cx ? B[4] : B[3]);
        } else if (chain) {
          // Heavy forged iron suspension links running across the drawbridge deck
          const link = (y % 6) < 3;
          out[p] = dx === 34 ? (link ? M[5] : M[1]) : (link ? M[3] : K);
        } else if (dyN <= 3 || dyS <= 3) {
          // Heavy iron hinge & locking threshold plates at both bridge ends
          out[p] = (dyN === 0 || dyS === 0) ? K : (dyN === 1 || dyS === 3) ? M[4] : M[2];
        } else {
          // Heavy ribbed iron drawbridge plates (16 px plates -> calmer macro reading!) + central brass guide strip
          if (dx <= 1) out[p] = R[1];
          else if ((y & 15) === 0) out[p] = K;
          else if ((y & 15) === 1) out[p] = M[4];
          else if ((y & 15) === 15) out[p] = M[1];
          else out[p] = M[2];
        }
      } else {
        // Deep Dry Defensive Moat Chasm (ZERO sea codes -> strictly K, F0, F1, M0..M4, B0..B2!)
        // Cast shadow from drawbridge (16 px SE onto east chasm floor!) and from north retaining wall (18 px S!)
        const inBridgeSh = x > cx + 44 && x <= cx + 44 + 18 && dyN >= (x - (cx + 44));
        if (dyN <= 10) {
          // North sheer masonry moat retaining wall (lit iron coping + brick drop + shadow base)
          if (dyN === 0) out[p] = M[5];
          else if (dyN === 1) out[p] = M[4];
          else if (dyN === 2) out[p] = M[2];
          else if (dyN === 10) out[p] = K;
          else out[p] = ((x + (dyN & 1) * 4) % 8 === 0) ? B[0] : (dyN <= 5 ? B[2] : B[1]);
        } else if (dyS <= 4) {
          // South moat lip bevel
          if (dyS === 4) out[p] = K;
          else if (dyS === 3) out[p] = M[1];
          else if (dyS === 2) out[p] = M[3];
          else out[p] = M[4];
        } else if (dyN <= 26 || inBridgeSh) {
          // Deep pitch-black shadow band at the bottom of the sheer moat wall & east of the drawbridge
          out[p] = K;
        } else {
          // Recessed dark chasm floor with sunken drainage channels & dark iron chevrons (huge dark mass!)
          const drain = (x % 32 >= 12 && x % 32 <= 20) && (y % 24 >= 8 && y % 24 <= 16);
          if (drain) out[p] = (x & 1) === 0 ? M[0] : K;
          else out[p] = (y % 16 === 0 || x % 32 === 0) ? K : F[0];
        }
      }
    }
  }

  // 3. Grand Barbican Gatehouse Curtain & Flanking Archway Bastions (y in [barbNorthY .. barbSouthY])
  // Spans East-West across the court right north of the drawbridge; twin heavy square barbican piers flank the
  // central vaulted portcullis archway (clear of R(263) shutter bunker at wy=4216, y=591!).
  const barbShadowH = 20;
  for (let y = barbNorthY; y <= barbSouthY + barbShadowH; y++) {
    for (let x = 2; x < W - 2; x++) {
      const p = y * W + x;
      if (water[p] || hMap[p] > 0 || trench[p]) continue;
      if (y > barbSouthY) {
        // Long 20 px hard lower-right shadow thrown by the Barbican Gatehouse onto the drawbridge apron!
        const dy = y - barbSouthY;
        const srcX = x - dy;
        if (srcX >= 10 && srcX < W - 10) {
          // Darken underlying paving cleanly
          const v = out[p];
          out[p] = (v === M[4] || v === M[3]) ? M[1] : (v === B[4] || v === B[3]) ? B[1] : K;
        }
        continue;
      }
      const dyN = y - barbNorthY;
      const dyS = barbSouthY - y;
      const dx = Math.abs(x - cx);
      const inPier = (x >= 44 && x <= 90) || (x >= 182 && x <= 228);
      const inArchSpan = dx < 46;

      if (dyS === 0) {
        out[p] = K;
      } else if (dyS <= 10) {
        // Tall monumental south-facing barbican facade (portcullis iron gate arch in centre, masonry walls on flanks!)
        if (inArchSpan && dx <= 30 && dyS <= 8) {
          // Recessed dark iron portcullis gate archway!
          const bar = (x % 6 === 0) || (dyS === 4);
          if (dx === 30) out[p] = x < cx ? M[4] : K;
          else if (dyS === 8) out[p] = R[2]; // gilded lintel over portcullis
          else out[p] = bar ? M[2] : K;
        } else if (dyS === 10) {
          out[p] = M[4];
        } else if (dyS === 9) {
          out[p] = M[2];
        } else if (dyS <= 3) {
          out[p] = (x % 16 === 0) ? M[0] : M[1];
        } else {
          const course = Math.floor((dyS - 4) / 2);
          out[p] = ((x + course * 4) % 8 === 0) ? B[0] : (dyS >= 7 ? B[3] : B[2]);
        }
      } else if (dyN === 0) {
        out[p] = M[5];
      } else if (dyN <= 2) {
        out[p] = M[4];
      } else if (inPier) {
        // Twin monumental raised square Barbican Bastion Towers flanking the portcullis!
        const lx = x < cx ? x - 44 : x - 182; // 0..46
        const edge = lx <= 2 || lx >= 44 || dyN <= 4 || dyS <= 13;
        const innerDeck = lx >= 10 && lx <= 36 && dyN >= 12 && dyS >= 20;
        if (lx === 46) out[p] = K;
        else if (lx === 0) out[p] = M[5];
        else if (edge) {
          const merlon = ((lx + dyN) % 12) < 6;
          out[p] = merlon ? M[4] : M[2];
        } else if (innerDeck) {
          // Flat terracotta ashlar bastion roof with brass skylight framing (clearly inert square architecture!)
          const border = lx === 10 || lx === 36 || dyN === 12 || dyS === 20;
          const by = y & 7, bx = (x + ((y >> 3) & 1) * 8) & 15;
          out[p] = border ? R[1] : (by === 0 || bx === 0) ? B[4] : B[5];
        } else {
          out[p] = (lx < 10 || dyN < 12) ? M[3] : M[1];
        }
      } else {
        // Crenellated terracotta-brick Barbican Overpass Bridge Walkway spanning east-west!
        if (dyN <= 5 || dyS <= 13) {
          const merlon = (x % 12) < 6;
          out[p] = dyN <= 5 ? (merlon ? B[6] : B[5]) : (merlon ? B[5] : B[4]);
        } else if (inArchSpan && dyN >= 20 && dyS >= 28 && dx <= 16) {
          // Central gilded Imperial Crest inlaid on the barbican bridge roof
          const rim = dx === 16 || dyN === 20 || dyS === 28;
          out[p] = rim ? R[2] : (dx <= 6 ? R[1] : B[3]);
        } else {
          const by = y & 7, bx = (x + ((y >> 3) & 1) * 8) & 15;
          out[p] = (by === 0 || bx === 0) ? B[4] : B[5];
        }
      }
    }
  }

  // 4. Flanking Colossal Architectural Pylons with VERY LONG 26 px sweeping diagonal lower-right shadows!
  // Positioned cleanly off enemy ground spawns (R(271) C(5) at wy=4344, R(279) C(14) at wy=4472) and off landmarks!
  const pylons = [
    { cx: 60, cy: moatSouthY + 62 },
    { cx: 212, cy: moatSouthY + 62 },
    { cx: 58, cy: bossRowY + 96 },
    { cx: 214, cy: bossRowY + 96 },
    { cx: 58, cy: bossRowY + 286 },
    { cx: 214, cy: bossRowY + 286 },
  ].filter((py) => !nearLm(py.cx - 32, py.cy - 32, py.cx + 32, py.cy + 32));
  const PR = 14;
  const SH_LEN = 26;
  // Pass A: paint sweeping 26 px lower-right hard shadows first
  for (const py of pylons) {
    for (let s = 1; s <= SH_LEN; s++) {
      for (let dy = -PR; dy <= PR; dy++) {
        for (let dx = -PR; dx <= PR; dx++) {
          if (Math.abs(dx) + Math.abs(dy) > PR * 2 - 4) continue;
          const x = py.cx + dx + s;
          const y = py.cy + dy + s;
          if (x < 2 || x >= W - 2 || y <= bossRowY || y >= H) continue;
          const p = y * W + x;
          if (water[p] || hMap[p] > 0 || trench[p]) continue;
          out[p] = K;
        }
      }
    }
  }
  // Pass B: paint the towering stepped terracotta-and-iron Colossal Obelisk Pylons on top
  for (const py of pylons) {
    for (let dy = -PR; dy <= PR; dy++) {
      for (let dx = -PR; dx <= PR; dx++) {
        if (Math.abs(dx) + Math.abs(dy) > PR * 2 - 4) continue;
        const x = py.cx + dx;
        const y = py.cy + dy;
        if (x < 2 || x >= W - 2 || y <= bossRowY || y >= H) continue;
        const p = y * W + x;
        if (water[p] || hMap[p] > 0 || trench[p]) continue;
        const ax = Math.abs(dx), ay = Math.abs(dy);
        if (ax === PR || ay === PR || ax + ay === PR * 2 - 4) {
          out[p] = (dx + dy < 0) ? M[5] : K;
        } else if (dy >= PR - 4) {
          // Tall sheer south face of the colossal pedestal
          out[p] = dy === PR - 4 ? M[3] : (dx % 4 === 0 ? B[0] : B[2]);
        } else if (ax >= PR - 3 || ay >= PR - 3) {
          // Stepped armoured plinth collar
          out[p] = (dx + dy < 0) ? M[4] : M[1];
        } else if (ax >= 7 || ay >= 7) {
          // Mid terracotta masonry tier
          out[p] = (dx < 0 || dy < 0) ? B[5] : B[3];
        } else if (ax >= 4 || ay >= 4) {
          // Upper bronze obelisk collar
          out[p] = (dx + dy < 0) ? R[2] : R[0];
        } else if (ax <= 2 && ay <= 2) {
          // Glowing amber ceremonial brazier summit
          out[p] = (ax <= 1 && ay <= 1) ? G[3] : G[2];
        } else {
          out[p] = M[2];
        }
      }
    }
  }
}

/** Near-black large armoured slabs (48x48 periodic, calm dark mass with crisp joints and subtle NW catch-light). */
function paintInnerCourt(x, y, F) {
  const X = x % 48, Y = y % 48;
  const row = Math.floor(Y / 24);
  const sx = (X + row * 24) % 48, sy = Y % 24;
  if (sx === 0 || sy === 0) return F[0];
  if (sx === 1 || sy === 1) return F[2];
  return F[1];
}

/**
 * Organic scorched battlefield earth & blasted masonry rubble for the Outer Killing Ground (rows 20-107).
 * Uses a broad, sweeping low-frequency macro field so ~68% of the ground is calm continuous 48x48 quilted
 * dark scorched earth (`earthPatch48`) punctuated by large, organic islands of fractured stone rubble
 * (`rubblePatch48`), seamlessly bordered by the tone-matched PixelLab Wang transition set!
 */
function paintOrganicKillingGround(x, y, tiles, earthPatch48, rubblePatch48) {
  const tx = x >> 4, ty = y >> 4;
  const lx = x & 15, ly = y & 15;
  // Sweeping macro rubble continents (broad 5-8 tile masses, zero jittery 1-tile jigsaw noise!)
  const isRubble = (vx, vy) => {
    const f =
      0.55 * Math.sin(vx * 0.34 + vy * 0.19 + 0.7) +
      0.45 * Math.cos(vx * 0.21 - vy * 0.29 + 1.9) +
      0.22 * Math.sin(vx * 0.52 - vy * 0.44 - 0.5);
    return f > 0.38;
  };
  const mask =
    (isRubble(tx, ty) ? 1 : 0) |
    (isRubble(tx + 1, ty) ? 2 : 0) |
    (isRubble(tx, ty + 1) ? 4 : 0) |
    (isRubble(tx + 1, ty + 1) ? 8 : 0);
  if (mask === 0 && earthPatch48) {
    return earthPatch48[(y % 48) * 48 + (x % 48)];
  }
  if (mask === 15 && rubblePatch48) {
    return rubblePatch48[(y % 48) * 48 + (x % 48)];
  }
  return tiles[mask][(ly << 4) | lx];
}

/** Darker, calmer, monumental boss arena forecourt (rows 285-299) so the 242 px C10 Citadel Keep pops cleanly. */
function paintBossForecourt(x, y, F, M, R, B, W, bossRowY) {
  const cx = 136;
  if (x < 22 || x >= W - 22) {
    const edge = x === 21 || x === W - 22;
    if (edge) return x === 21 ? M[3] : M[1];
    if ((y & 31) === 0) return F[0];
    if ((y & 31) === 1) return M[2];
    return F[2];
  }
  // Monumental Keep threshold trim at south edge of boss arena (y = bossRowY - 6 .. bossRowY)
  if (y >= bossRowY - 6) {
    const dy = bossRowY - y;
    if (dy === 0) return M[0];
    if (dy === 1) return M[3];
    if (dy === 3 || dy === 4) return R[1];
    return F[2];
  }
  // Quiet octagonal Imperial Seal inlay in the centre of the Keep Forecourt (low-contrast dark bronze & slate!)
  const dx = x - cx, dy = y - Math.floor(bossRowY * 0.52);
  const oct = Math.max(Math.abs(dx), Math.abs(dy), (Math.abs(dx) + Math.abs(dy)) * 0.72);
  if (Math.abs(oct - 54) <= 1.2) return R[0];
  if (Math.abs(oct - 36) <= 1.0) return B[0];

  // 48x48 monumental dark basalt flagstones with quiet sunken seams
  const X = x % 48, Y = y % 48;
  if (X === 0 || Y === 0) return F[0];
  if (X === 1 || Y === 1) return F[2];
  return F[1];
}

/** Fallback procedural scorched earth if PixelLab kit absent. */
function paintKillingGround(x, y, E, F) {
  const X = x & 63, Y = y & 63;
  const bx = X >> 5, by = Y >> 5;
  const lx = X & 31, ly = Y & 31;
  if ((bx ^ by) === 0) {
    if (lx === 0 || ly === 0) return E[0];
    if (lx === 1 || ly === 1) return E[2];
    return E[1];
  }
  const row = ly >> 4;
  const sx = (lx + row * 16) & 31, sy = ly & 15;
  if (sx === 0 || sy === 0) return E[0];
  if (sx === 1 || sy === 1) return E[3];
  if (bx === 1 && sx === sy + 6 && sy >= 3 && sy <= 11) return F[0];
  return E[2];
}

/** Weathered dark-iron anti-tank barricade pyramid (9x9 + 3 px shadow, muted tone so never reads as a white dot). */
function drawTankTrap(out, W, H, cx, cy, ctx) {
  const { K, M, E, water, hMap, trench } = ctx;
  for (let dy = -2; dy <= 7; dy++) {
    for (let dx = -2; dx <= 7; dx++) {
      if (dx + dy < 2 || Math.abs(dx - 2.5) > 4.2 || Math.abs(dy - 2.5) > 4.2) continue;
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const p = y * W + x;
      if (water[p] || hMap[p] > 0 || trench[p]) continue;
      out[p] = E[0];
    }
  }
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const p = y * W + x;
      if (water[p] || hMap[p] > 0 || trench[p]) continue;
      const ax = Math.abs(dx), ay = Math.abs(dy);
      if ((ax === 4 && dy >= -2) || (ay === 4 && dx >= -2)) out[p] = K;
      else if (dx <= 0 && dy <= 0) out[p] = (ax <= 1 && ay <= 1) ? M[4] : M[3];
      else if (dx <= 0 || dy <= 0) out[p] = M[2];
      else out[p] = M[1];
    }
  }
}

/** Recessed armoured ammunition lift platform (30x22) with brass corner locks & ribbed steel deck. */
function drawAmmoLift(out, W, H, cx, cy, ctx) {
  const { K, F, M, R, water, hMap, trench } = ctx;
  const hw = 15, hh = 11;
  for (let dy = -hh; dy <= hh; dy++) {
    for (let dx = -hw; dx <= hw; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const p = y * W + x;
      if (water[p] || hMap[p] > 0 || trench[p]) continue;
      const ax = Math.abs(dx), ay = Math.abs(dy);
      if (ax === hw || ay === hh) out[p] = (dx === -hw || dy === -hh) ? M[4] : F[0];
      else if (ax === hw - 1 || ay === hh - 1) out[p] = (dx === -(hw - 1) || dy === -(hh - 1)) ? K : M[3];
      else if (ax >= hw - 4 && ay >= hh - 3) out[p] = (dx < 0 && dy < 0) ? R[2] : R[1];
      else if (ax === hw - 2 || ay === hh - 2) out[p] = K;
      else if (dx === 0) out[p] = F[0];
      else if (dy % 4 === 0) out[p] = M[1];
      else out[p] = (dy === -(hh - 3) || dx === -(hw - 3)) ? M[3] : M[2];
    }
  }
}

/** Glowing orange furnace grate (12x8 inner + 2 px baked warm ember rim). */
function drawFurnaceGrate(out, W, H, cx, cy, gw, gh, ctx) {
  const { K, G, M, water, hMap, trench } = ctx;
  const hw = Math.floor(gw / 2), hh = Math.floor(gh / 2);
  for (let dy = -hh - 2; dy <= hh + 2; dy++) {
    for (let dx = -hw - 2; dx <= hw + 2; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const p = y * W + x;
      if (water[p] || hMap[p] > 0 || trench[p]) continue;
      const ax = Math.abs(dx), ay = Math.abs(dy);
      if (ax <= hw && ay <= hh) continue;
      if (ax === hw + 2 && ay === hh + 2) continue;
      const innerRim = ax <= hw + 1 && ay <= hh + 1;
      out[p] = innerRim ? G[1] : G[0];
    }
  }
  for (let dy = -hh; dy <= hh; dy++) {
    for (let dx = -hw; dx <= hw; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const p = y * W + x;
      if (water[p] || hMap[p] > 0 || trench[p]) continue;
      const frame = Math.abs(dx) === hw || Math.abs(dy) === hh;
      if (frame) {
        out[p] = (dx === -hw || dy === -hh) ? M[3] : K;
        continue;
      }
      const bar = ((dx + hw) % 3 === 0) || dy === 0;
      if (bar) {
        out[p] = (dy === -hh + 1 || dx === -hw + 1) ? M[1] : M[0];
      } else {
        const dist = Math.hypot(dx / hw, dy / hh);
        out[p] = dist < 0.42 ? G[3] : dist < 0.72 ? G[2] : G[1];
      }
    }
  }
}
