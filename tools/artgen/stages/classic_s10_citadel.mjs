// Classic Stage 10 ("Citadel Stronghold") coded fortress terrain pass (task t10):
// Hard-surface, pixel-exact, palette codes only, top-down canvas (y grows south, light top-left 45 deg,
// hard cast shadows lower-right).
//
// Concentric defensive rings mapped directly from the classic_s10 semantic grid:
//   - Outer moat & canals (water): dark oily green-black weave with hard shadows, quay retaining walls & lit lap lines
//   - Fortified moat bridge (rows 12-19): riveted gunmetal girder deck, central rail, brick/iron parapets,
//     glowing side vents, 10 px hard shadow on moat water, fortified barbican bridgehead
//   - Outer killing ground (rows 20-107): scorched dark earth & fractured basalt slabs, staggered reinforced
//     dragon's-teeth tank traps, dual tracked vehicle ruts, irregular shell blast scars
//   - Stepped terracotta-brick curtain walls (q): riveted gunmetal plinth skirt, gun galleries with glowing slits,
//     running-bond terracotta brick south faces (real oblique height), gunmetal buttresses, sunlit brick walkways
//     framed by riveted steel coping rails, chamfered octagonal gunmetal bastion towers, recessed turret barbettes
//   - Elevated citadel terraces (o): stepped terracotta ashlar decks framed by riveted gunmetal beams casting 7 px
//     hard shadows onto lower courts/moats; rows 285-299 become the Keep's darker, simpler Boss Forecourt
//   - Recessed trenches (u): deep shadowed ditches with sunken glowing furnace grates & baked warm rims
//   - Inner foundry courts & Great Furnace Hall (p, rows 108-285): near-black large floor slabs, connected armoured
//     rail network, recessed ammunition lifts with brass locks, glowing furnace grates with baked warm slab rims,
//     and transverse structural steel girder ribs so no screen is ever a flat repeating sheet.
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
 * Paint the complete Citadel Stronghold hard-surface architecture onto top-down code canvas `c` (W x H) in place.
 * Strictly preserves water vs land classification on every pixel (water pixels only ever receive water codes).
 */
export function paintCitadel(c, W, H, masks, o) {
  const { water, bridge, deck, wall, trench } = masks;
  const { K, B, E, G, F, M, R, CODE, turretPads, bossRowY, killEndY, plazaStartY, plazaEndY, lmBoxes, scorchedTiles } = o;
  const N = W * H;
  const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const atMask = (m, x, y) => m[clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)];

  // ── 1. Chamfered octagonal corner bastion towers & gunmetal buttresses (substantial curtain corners only!) ──────
  const wallFoot = wall.slice();
  const tower = new Uint8Array(N);
  const buttress = new Uint8Array(N);
  const towers = [];
  const nearTurret = (x, y, rad) => turretPads.some((p) => Math.abs(p.x - x) <= rad && Math.abs(p.y - y) <= rad);
  const nearLm = (x0, y0, x1, y1) => lmBoxes.some((b) => x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0);

  // Convex outer wall corners -> chamfered octagonal bastion towers (radius 10, 21x21)
  // Require real curtain-wall mass (no stray towers on isolated 1-cell wall nubs, especially near Boss Forecourt!)
  const corners = [];
  for (let y = 14; y < H - 14; y++) {
    if (y <= bossRowY + 26) continue; // keep Keep Forecourt perimeter clean of floating pegs
    for (let x = 14; x < W - 14; x++) {
      if (!wall[y * W + x]) continue;
      const n = !atMask(wall, x, y - 1), s = !atMask(wall, x, y + 1);
      const w = !atMask(wall, x - 1, y), e = !atMask(wall, x + 1, y);
      if ((n && w) || (n && e) || (s && w) || (s && e)) {
        const cx = x + (w ? 6 : -6), cy = y + (n ? 6 : -6);
        corners.push([cx, cy]);
      }
    }
  }
  const TR = 10;
  const inOct = (dx, dy, rad) => Math.abs(dx) <= rad && Math.abs(dy) <= rad && Math.abs(dx) + Math.abs(dy) <= Math.round(rad * 1.42);
  for (const [cx, cy] of corners) {
    if (cx < 14 || cx > W - 15 || cy < 14 || cy > H - 15) continue;
    if (towers.some((t) => Math.hypot(t.cx - cx, t.cy - cy) < 68)) continue;
    if (nearTurret(cx, cy, 22)) continue;
    if (nearLm(cx - TR - 4, cy - TR - 4, cx + TR + 4, cy + TR + 4)) continue;
    let under = 0, total = 0, wet = 0;
    for (let dy = -TR; dy <= TR; dy++) {
      for (let dx = -TR; dx <= TR; dx++) {
        if (!inOct(dx, dy, TR)) continue;
        total++;
        const xx = cx + dx, yy = cy + dy;
        if (water[yy * W + xx] || bridge[yy * W + xx]) wet++;
        if (wall[yy * W + xx]) under++;
      }
    }
    // Require >= 55% of bastion footprint backed by real wall mass (prevents floating hexagonal pegs!)
    if (wet > 0 || under < total * 0.55) continue;
    towers.push({ cx, cy, r: TR });
    for (let dy = -TR; dy <= TR; dy++) {
      for (let dx = -TR; dx <= TR; dx++) {
        if (!inOct(dx, dy, TR)) continue;
        const p = (cy + dy) * W + (cx + dx);
        tower[p] = 1;
        wallFoot[p] = 1;
      }
    }
  }

  // Riveted gunmetal buttresses projecting 3 px from long straight south & east wall faces (never into water/bridge)
  const BW = 7, BD = 3, BSP = 32;
  for (let y = 6; y < H - 6; y++) {
    for (let x = 6; x < W - 6; x++) {
      if (!wall[y * W + x]) continue;
      for (const [dx, dy] of [[0, 1], [1, 0]]) {
        if (atMask(wall, x + dx, y + dy)) continue;
        const along = dy ? x : y;
        if (along % BSP !== 12) continue; // periodic 32 px alignment keeps tileset compact!
        let ok = true;
        for (let k = -3; k < BW + 3 && ok; k++) {
          const ex = dy ? x + k : x, ey = dy ? y : y + k;
          if (!atMask(wall, ex, ey) || atMask(wall, ex + dx, ey + dy)) ok = false;
          for (let q = 1; q <= BD + 1 && ok; q++) {
            const tx = ex + dx * q, ty = ey + dy * q;
            if (!inb(tx, ty) || wallFoot[ty * W + tx] || water[ty * W + tx] || bridge[ty * W + tx]) ok = false;
          }
        }
        if (!ok || nearTurret(x + 3, y + 3, 18) || towers.some((t) => Math.hypot(t.cx - x, t.cy - y) < 22)) continue;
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

  // Height map: 0 = water / floor / trench, 1 = bridge / elevated terrace (deck), 2 = curtain wall, 3 = bastion tower
  const hMap = new Uint8Array(N);
  const isBossDeck = (y) => y <= bossRowY; // top of stage (rows 285..299, small y in top-down canvas)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (water[p]) hMap[p] = 0;
      else if (tower[p]) hMap[p] = 3;
      else if (wallFoot[p]) hMap[p] = 2;
      else if (bridge[p]) hMap[p] = 1;
      else if (deck[p] && !isBossDeck(y)) hMap[p] = 1;
      else hMap[p] = 0;
    }
  }
  const H_ = (x, y) => hMap[clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)];

  // ── 2. Base ground layer (clean 32x32 / 48x48 periodic paving so tile dedupe stays tight!) ──────────────────────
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
        out[p] = paintBossForecourt(x, y, F, M, R, W);
        continue;
      }
      if (isKillingGround(y)) {
        out[p] = scorchedTiles
          ? paintOrganicKillingGround(x, y, scorchedTiles)
          : paintKillingGround(x, y, E, F);
      } else {
        out[p] = paintInnerCourt(x, y, F);
      }
    }
  }

  // ── 2b. Fortified Moat & Canal Quay Retaining Walls where floor overhangs water (outer moat bank & canals!) ─────
  const dWat = dirDist(water, W, H, 12);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (water[p] || hMap[p] > 0 || trench[p]) continue;
      const ds = dWat.S[p], de = dWat.E[p], dn = dWat.N[p], dw = dWat.W[p];
      // Fortified seawall retaining drop (open cleanly where the moat bridge meets the outer bank!)
      const atBridgeMouth = y >= H - 340 && y <= H - 310 && x >= 111 && x <= 161;
      if (ds >= 1 && ds <= 6 && !atBridgeMouth) {
        // Fortified brick & gunmetal seawall drop into the moat (6 px tall south quay face!)
        if (ds === 1) out[p] = K;
        else if (ds === 6) out[p] = M[4]; // sunlit steel seawall coping lip
        else if (ds === 5) out[p] = M[2];
        else if (ds === 2) out[p] = M[1];
        else out[p] = ((x + (ds & 1) * 4) % 8 === 0) ? B[0] : B[2];
      } else if (de >= 1 && de <= 3 && !atBridgeMouth) {
        out[p] = de === 1 ? K : de === 3 ? M[3] : M[1];
      } else if (dn === 1 || dw === 1) {
        out[p] = M[5];
      } else if (dn === 2 || dw === 2) {
        out[p] = M[3];
      }
    }
  }

  // ── 2c. Riveted Gunmetal Fortress Perimeter Threshold Curb at killEndY (row 108: Killing Ground -> Inner Court) ─
  for (let dy = -2; dy <= 2; dy++) {
    const y = killEndY + dy;
    if (y < 0 || y >= H) continue;
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (water[p] || hMap[p] > 0 || trench[p]) continue;
      if (dy === -2) out[p] = F[0];
      else if (dy === -1) out[p] = M[4]; // sunlit steel threshold lip
      else if (dy === 0) out[p] = (x & 7) === 0 ? M[5] : M[2];
      else if (dy === 1) out[p] = M[1];
      else out[p] = K;
    }
  }

  // ── 3. Floor set-piece architecture (16 px tile-aligned for compact dedupe + crisp geometry!) ───────────────────
  let tankTraps = 0, grates = 0, lifts = 0;
  const distWallOrWater = chebyshev(
    Uint8Array.from({ length: N }, (_, p) => (water[p] || hMap[p] > 0 || trench[p] ? 0 : 1)),
    W,
    H,
    32,
  );

  // 3a. Outer killing ground: twin armoured vehicle ruts from bridge exit (cols 8..11) + staggered dragon's-teeth tank traps
  for (let y = killEndY; y < H - 328; y++) {
    for (const rx of [120, 123, 148, 151]) {
      const p = y * W + rx;
      if (water[p] || hMap[p] > 0 || trench[p]) continue;
      out[p] = (y % 4 === 0) ? E[0] : (y % 4 === 2 ? F[0] : E[1]);
    }
  }
  // 16 px tile-aligned staggered dragon's-teeth anti-tank pyramids (each fits cleanly inside one 16x16 tile cell!)
  for (let ty = Math.ceil((killEndY + 16) / 16) * 16; ty < H - 352; ty += 48) {
    const rowIdx = Math.floor(ty / 48);
    for (let tx = 16 + (rowIdx & 1) * 16; tx < W - 32; tx += 32) {
      const gx = tx + 6, gy = ty + 6;
      if (gx >= 104 && gx <= 166) continue; // central armoured bridge approach stays open
      if (distWallOrWater[gy * W + gx] < 14) continue;
      if (nearLm(tx - 2, ty - 2, tx + 18, ty + 18)) continue;
      if (nearTurret(gx, gy, 18)) continue;
      drawTankTrap(out, W, H, gx, gy, { K, M, E, water, hMap, trench });
      tankTraps++;
    }
  }

  // 3b. Connected Armoured Rail Network:
  //     - Foundry Court (rows 108..179): central track at x=120 (tile-aligned) running straight north
  //     - Great Hall (rows 212..284): twin tracks at x=88 & x=180 (aligns 1:1 with armoured train_shed portal & clear of turrets!) + girders
  //     - Gatehouse Corridor (rows 198..211): central track at x=136 connecting the Plaza into the Great Hall!
  const railXsGreat = [88, 180];
  const railXGate = 136;
  const railXCourt = 120;
  for (let y = bossRowY + 16; y < killEndY; y++) {
    const isGreatHall = y < plazaStartY;
    const isGate = y >= plazaStartY && y <= plazaEndY;
    // Transverse riveted steel girder expansion beams across Great Hall on exact 16 px tile rows (every 96 px!)
    if (isGreatHall) {
      const gy = ((y % 96) + 96) % 96;
      if (gy >= 48 && gy <= 57) {
        const dy = gy - 48;
        for (let x = 2; x < W - 2; x++) {
          const p = y * W + x;
          if (water[p] || hMap[p] > 0 || trench[p]) continue;
          if (dy === 0) out[p] = F[0];
          else if (dy === 1) out[p] = M[4]; // sunlit north bevel
          else if (dy === 8) out[p] = M[1];
          else if (dy === 9) out[p] = K;
          else if (dy === 4 || dy === 5) out[p] = (x % 8 < 2) ? F[0] : M[2];
          else out[p] = (x % 16 === 0) ? M[1] : (dy === 2 && x % 8 === 4 ? M[5] : M[3]);
        }
      }
      // Horizontal rail crossover track right outside the Gatehouse (y = plazaStartY - 24 .. plazaStartY - 12)
      if (y >= plazaStartY - 24 && y <= plazaStartY - 12) {
        const dy = y - (plazaStartY - 18);
        for (let x = 88; x <= 180; x++) {
          const p = y * W + x;
          if (water[p] || hMap[p] > 0 || trench[p]) continue;
          const sleeper = x % 6 === 0 || x % 6 === 1;
          if (dy === -4 || dy === 4) out[p] = M[5];
          else if (dy === -3 || dy === 3) out[p] = M[2];
          else if (sleeper && Math.abs(dy) <= 6) out[p] = x % 6 === 0 ? F[4] : F[0];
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
        if (dx === -5 || dx === 5) out[p] = M[5];
        else if (dx === -4 || dx === 4) out[p] = M[2];
        else if (sleeper) out[p] = (y & 7) === 0 ? F[4] : F[0];
        else if (Math.abs(dx) <= 3) out[p] = F[1];
      }
    }
  }

  // Tile-aligned Recessed Ammunition Lifts along the Great Hall spine (x = 136, every 192 px, clear of landmarks/turrets)
  for (let ly = Math.ceil((bossRowY + 96) / 32) * 32; ly < plazaStartY - 48; ly += 192) {
    const lx = 136;
    if (distWallOrWater[ly * W + lx] < 24) continue;
    if (nearLm(lx - 22, ly - 16, lx + 22, ly + 16)) continue;
    if (nearTurret(lx, ly, 24)) continue;
    drawAmmoLift(out, W, H, lx, ly, { K, F, M, R, water, hMap, trench });
    lifts++;
  }

  // Tile-aligned Glowing Orange Furnace Grates (16 px aligned! 16x10 grate + 2 px baked warm ember rim on adjacent slabs)
  for (let gy = Math.ceil((bossRowY + 64) / 32) * 32 + 8; gy < H - 368; gy += 96) {
    const isGreatHall = gy < plazaStartY;
    const isKill = gy >= killEndY;
    const xs = isGreatHall ? [40, 112, 160, 232] : isKill ? [88, 184] : [88, 152];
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
        // Sunken trench grate slots on a clean 16x32 repeat (tight tile dedupe!)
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

  // ── 5. Hard cast shadows from seawall (6 px), terraces (7 px), bridge (10 px), walls (11 px), towers (15 px) ───
  const shadeFloor = (v) => {
    if (v === F[4]) return F[1];
    if (v === F[3] || v === F[2]) return F[0];
    if (v === F[1] || v === F[0]) return K;
    if (v === E[3]) return E[1];
    if (v === E[2]) return E[0];
    if (v === E[1]) return F[0];
    if (v === E[0]) return K;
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
      // Bridge & fortified seawall drop shadows onto oily moat/canal water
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
      const py = y & 31; // 32 px period for crisp tile dedupe!
      const pier = py < 6 || (py >= 16 && py < 22);
      const vent = (py >= 9 && py <= 12) || (py >= 25 && py <= 28);
      if (dw === 1) out[p] = pier ? M[6] : M[5];
      else if (de === 1) out[p] = K;
      else if (de === 2) out[p] = pier ? M[1] : B[1];
      else if (dw <= 5 || de <= 5) {
        if (pier) out[p] = dw === 2 || de === 5 ? M[5] : M[3];
        else if (vent && (dw === 3 || de === 4)) out[p] = G[2];
        else out[p] = (y % 4 === 0) ? B[2] : (dw <= 5 ? B[4] : B[3]);
      } else if (dw === 6) out[p] = M[1];
      else if (de === 6) out[p] = M[4];
      else {
        const cx = Math.abs(dw - de);
        if (cx === 9 || cx === 10) out[p] = M[5];
        else if (cx === 7 || cx === 8) out[p] = M[1];
        else if (cx < 7 && (y & 7) < 2) out[p] = (y & 7) === 0 ? F[4] : F[0];
        else if ((y & 15) === 0) out[p] = M[0];
        else if ((y & 15) === 1) out[p] = M[4];
        else out[p] = ((y & 7) === 4 && (dw === 9 || de === 9)) ? M[4] : M[2];
      }
    }
  }

  // ── 7. Elevated Citadel Terraces (o, height 1): terracotta ashlar decks framed by riveted gunmetal beams ────────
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
        out[p] = (dn === 1 || dw === 1) ? M[5] : M[3];
      } else if (dn <= 5 || dw <= 5 || ds <= 8 || de <= 6) {
        const rivet = ((x % 8 === 0) && (dn === 4 || ds === 7)) || ((y % 8 === 0) && (dw === 4 || de === 5));
        out[p] = rivet ? M[5] : (dn === 5 || dw === 5 ? M[1] : M[2]);
      } else {
        const inPlaza = y >= plazaStartY && y <= plazaEndY;
        if (inPlaza && Math.abs(x - railXGate) <= 22) {
          // Central armoured causeway & rail track crossing the Bastion Plaza into the Gatehouse!
          const dx = Math.abs(x - railXGate);
          if (dx === 22) out[p] = M[5];
          else if (dx === 21) out[p] = M[1];
          else if (dx === 5) out[p] = M[5];
          else if (dx === 4) out[p] = M[1];
          else if (dx <= 7 && (y & 7) < 2) out[p] = (y & 7) === 0 ? M[4] : F[0];
          else out[p] = (y & 15) === 0 ? F[0] : (y & 15) === 1 ? M[3] : M[2];
        } else {
          // Monumental terracotta ashlar deck (zero checkerboard! Clean running-bond brick courses + structural steel ribs in Plaza)
          const X = x & 31, Y = y & 31;
          if (inPlaza && (Y === 0 || Y === 1 || Y === 2)) {
            // Recessed gunmetal structural expansion strips across the big Bastion Plaza
            out[p] = Y === 0 ? M[1] : Y === 1 ? M[4] : M[2];
          } else {
            const row = (Y >> 3) & 3;
            const bx = (X + (row & 1) * 8) & 15, by = Y & 7;
            if (by === 0 || bx === 0) out[p] = B[1];
            else if (by === 1) out[p] = B[4]; // sunlit top course lip
            else if (X === 1 || Y === 3) out[p] = B[4];
            else out[p] = B[3]; // rich uniform terracotta brick body (matches C10 boss!)
          }
        }
      }
    }
  }

  // Cast shadows of walls (height 2) and towers (height 3) onto elevated terraces (height 1)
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

  // ── 8. Massive Stepped Terracotta-Brick & Gunmetal Curtain Walls (q, height 2) ──────────────────────────────────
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
        else if (dn === 1 || dw === 1) out[p] = M[5];
        else if (ds <= 4) out[p] = ds === 4 ? M[3] : M[1];
        else out[p] = M[2];
        continue;
      }

      // Isolated small 1-cell wall nubs (like Keep Forecourt entrance pylons): render as clean armoured brazier pylons!
      if (dn + ds <= 18 && dw + de <= 18) {
        if (ds === 1 || de === 1) out[p] = K;
        else if (dn === 1 || dw === 1) out[p] = M[6];
        else if (ds <= 4) out[p] = ds === 4 ? M[3] : (ds === 2 ? B[0] : M[1]);
        else if (dn === 2 || dw === 2 || de === 2) out[p] = M[4];
        else if (Math.abs(dn - ds) <= 3 && Math.abs(dw - de) <= 3) {
          out[p] = Math.abs(dn - ds) <= 1 && Math.abs(dw - de) <= 1 ? G[3] : G[1]; // glowing Keep entrance brazier!
        } else {
          out[p] = R[1]; // brass brazier collar
        }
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
              out[p] = (x & 7) === 0 ? M[0] : (d === 3 ? M[2] : M[1]);
            }
          } else {
            const slotX = x & 15; // 16 px aligned gun gallery slits -> tight tile dedupe!
            const isGallery = !belowWater && slotX >= 5 && slotX <= 11 && (d === 5 || d === 6);
            if (isGallery) {
              if (slotX === 5 || slotX === 11) out[p] = M[0];
              else if (d === 5 && slotX >= 7 && slotX <= 9) out[p] = G[2];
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
          out[p] = d === 1 ? M[5] : M[4];
        } else {
          out[p] = d === 1 ? M[6] : d === 2 ? M[4] : B[6];
        }
        continue;
      }

      // Sunlit terracotta brick parapet & walkway: big clean bright warm mass (low micro-noise, strong NW bevel!)
      const m = Math.min(dn - SB.n, ds - SB.s, dw - SB.w, de - SB.e);
      const horiz = dn + ds <= dw + de;
      const along = horiz ? x : y;
      if (m === 1) {
        const isNW = (dn - SB.n === 1) || (dw - SB.w === 1);
        const merlon = ((along >> 2) & 1) === 0;
        out[p] = isNW ? (merlon ? B[6] : B[5]) : (merlon ? B[5] : B[4]);
      } else if (m === 2 && ((dn - SB.n === 2) || (dw - SB.w === 2))) {
        out[p] = ((along >> 2) & 1) === 0 ? B[4] : B[5];
      } else {
        // Calm sunlit 16x8 terracotta ashlar walkway (B5 body + subtle B4 mortar -> crisp macro bright warm mass!)
        const row = (y >> 3) & 1;
        const bx = (x + row * 8) & 15, by = y & 7;
        if (by === 0 || bx === 0) out[p] = B[4];
        else out[p] = B[5];
      }
    }
  }

  // ── 9. Chamfered Octagonal Gunmetal Bastion Towers (height 3) ───────────────────────────────────────────────────
  for (const t of towers) {
    const { cx, cy, r } = t;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (!inOct(dx, dy, r)) continue;
        const x = cx + dx, y = cy + dy;
        if (!inb(x, y)) continue;
        const p = y * W + x;
        const outer = !inOct(dx - 1, dy, r) || !inOct(dx + 1, dy, r) || !inOct(dx, dy - 1, r) || !inOct(dx, dy + 1, r);
        const nw = !inOct(dx - 1, dy, r) || !inOct(dx, dy - 1, r);
        const se = !inOct(dx + 1, dy, r) || !inOct(dx, dy + 1, r);
        const southFace = dy >= r - 4 && !inOct(dx, dy + 5, r);
        const dCenter = Math.hypot(dx, dy + 1.5);
        if (outer && se) out[p] = K;
        else if (outer && nw) out[p] = M[6];
        else if (southFace) {
          if (dx >= -1 && dx <= 1 && dy === r - 2) out[p] = G[2];
          else out[p] = dx > 2 ? M[0] : (dy === r - 4 ? M[3] : M[1]);
        } else if (dCenter <= 3.2) {
          out[p] = dCenter <= 1.8 ? M[0] : (dx + dy < 0 ? R[2] : R[0]);
        } else if (dCenter <= 6.2) {
          out[p] = (dy === -5 || dx === -5) ? B[6] : ((dx + dy) % 4 === 0 ? B[3] : B[5]);
        } else {
          const rivet = (Math.abs(dx) === 7 && dy === 0) || (Math.abs(dy) === 7 && dx === 0);
          out[p] = rivet ? M[6] : (dx + dy < 0 ? M[4] : M[2]);
        }
      }
    }
  }
  // Tower shadows on adjacent curtain walls (5 px)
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

  // ── 10. Recessed Gunmetal & Brass Turret Barbettes under wall-mounted enemy turrets ─────────────────────────────
  for (const tp of turretPads) {
    const cx = Math.round(tp.x), cy = Math.round(tp.y), rad = 9;
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const x = cx + dx, y = cy + dy;
        if (!inb(x, y) || water[y * W + x]) continue;
        const d = Math.hypot(dx, dy);
        if (d > rad + 0.3) continue;
        const p = y * W + x;
        if (d >= rad - 0.8) out[p] = dx + dy < 0 ? M[5] : K;
        else if (d >= rad - 2.3) out[p] = dx + dy < 0 ? M[4] : M[1];
        else if (d >= rad - 3.6) out[p] = dx + dy < 0 ? R[2] : R[0];
        else out[p] = dx < -2 || dy < -2 ? K : F[0];
      }
    }
  }

  c.set(out);
  return { towers: towers.length, tankTraps, grates, lifts, shadowPx };
}

/** Near-black large armoured slabs (32x32 periodic, calm dark mass with crisp joints and subtle NW catch-light). */
function paintInnerCourt(x, y, F) {
  const X = x & 31, Y = y & 31;
  const row = Y >> 4;
  const sx = (X + row * 16) & 31, sy = Y & 15;
  if (sx === 0 || sy === 0) return F[0];
  if (sx === 1 || sy === 1) return F[2];
  return F[1];
}

/**
 * Organic scorched battlefield earth & blasted masonry rubble for the Outer Killing Ground (rows 20-107),
 * tiled from the cleaned PixelLab 16-tile Wang set (assets/tiles/classic_s10/kit.{png,json}) on a 128x128 macro field!
 */
function paintOrganicKillingGround(x, y, tiles) {
  const tx = x >> 4, ty = y >> 4;
  const lx = x & 15, ly = y & 15;
  // Smooth organic rubble clusters repeating every 8 tiles (128 px) for zero harsh grid seams & tight tile dedupe!
  const isRubble = (vx, vy) => {
    const wx = ((vx % 8) + 8) % 8, wy = ((vy % 8) + 8) % 8;
    const v = hash(wx >> 1, wy >> 1, 701) * 0.6 + hash(wx, wy, 702) * 0.4;
    return v > 0.58;
  };
  const mask =
    (isRubble(tx, ty) ? 1 : 0) |
    (isRubble(tx + 1, ty) ? 2 : 0) |
    (isRubble(tx, ty + 1) ? 4 : 0) |
    (isRubble(tx + 1, ty + 1) ? 8 : 0);
  return tiles[mask][(ly << 4) | lx];
}

/** Darker, calmer, monumental boss arena forecourt (rows 285-299) so the 242 px C10 Citadel Keep pops cleanly. */
function paintBossForecourt(x, y, F, M, R, W) {
  if (x < 22 || x >= W - 22) {
    const edge = x === 21 || x === W - 22;
    if (edge) return x === 21 ? M[3] : M[1];
    if ((y & 15) === 0) return F[0];
    if ((y & 15) === 1) return M[2];
    if ((x === 10 || x === W - 11) && (y & 15) === 8) return R[0];
    return F[2];
  }
  // 32x32 monumental dark basalt flagstones with quiet sunken seams
  const X = x & 31, Y = y & 31;
  if (X === 0 || Y === 0) return F[0];
  if (X === 1 || Y === 1) return F[2];
  return F[1];
}

/**
 * Outer killing ground (rows 20-107): scorched dark earth & shattered basalt paving on a clean 64x64 world period
 * (no repeating polka-dot craters — crisp fractured apron slabs alternating with weathered scorched earth lanes).
 */
function paintKillingGround(x, y, E, F) {
  const X = x & 63, Y = y & 63;
  const bx = X >> 5, by = Y >> 5;
  const lx = X & 31, ly = Y & 31;
  // Scorched dark earth with subtle cracked soil striations (clean, restrained, zero polka-dots)
  if ((bx ^ by) === 0) {
    if (lx === 0 || ly === 0) return E[0];
    if (lx === 1 || ly === 1) return E[2];
    const ridge = ((lx + (ly >> 1)) & 15) === 3 && ly > 4 && ly < 26;
    if (ridge) return bx === 0 ? E[3] : E[0];
    return E[1];
  }
  // Fractured dark scorched basalt paving slabs (32x16 running bond)
  const row = ly >> 4;
  const sx = (lx + row * 16) & 31, sy = ly & 15;
  if (sx === 0 || sy === 0) return E[0];
  if (sx === 1 || sy === 1) return E[3];
  if (bx === 1 && sx === sy + 6 && sy >= 3 && sy <= 11) return F[0];
  return E[2];
}

/** Concrete/steel dragon's-teeth anti-tank pyramid trap (9x9 + 3 px shadow, fits inside one 16x16 tile cell!). */
function drawTankTrap(out, W, H, cx, cy, ctx) {
  const { K, M, E, water, hMap, trench } = ctx;
  // Shadow first (3 px lower-right, contained within tx..tx+15, ty..ty+15)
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
  // Bevelled reinforced steel-concrete pyramid (dx, dy in -4..4)
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const p = y * W + x;
      if (water[p] || hMap[p] > 0 || trench[p]) continue;
      const ax = Math.abs(dx), ay = Math.abs(dy);
      if ((ax === 4 && dy >= -2) || (ay === 4 && dx >= -2)) out[p] = K;
      else if (dx <= 0 && dy <= 0) out[p] = (ax <= 1 && ay <= 1) ? M[6] : (dx === -4 || dy === -4 ? M[4] : M[5]);
      else if (dx <= 0 || dy <= 0) out[p] = M[3];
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
      else out[p] = (dy === -(hh - 3) || dx === -(hw - 3)) ? M[4] : M[2];
    }
  }
}

/**
 * Glowing orange furnace grate (12x8 inner + 2 px baked warm ember rim = 16x12 total, fits inside ONE 16x16 tile cell!)
 * with cast-iron bars over molten glow and a baked warm ember rim catching adjacent dark floor slab edges.
 */
function drawFurnaceGrate(out, W, H, cx, cy, gw, gh, ctx) {
  const { K, G, M, water, hMap, trench } = ctx;
  const hw = Math.floor(gw / 2), hh = Math.floor(gh / 2);
  // Baked warm rim on the 2 px adjacent slab bezel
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
  // Grate iron frame + glowing slots beneath dark cast-iron bars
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
