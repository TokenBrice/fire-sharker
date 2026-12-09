// Fire Sharker v0.8 (task g9, D12) — Chunky pixel-art arcade logotype builder for 'FIRE SHARKER'.
// Deterministic, 100% palette-locked to assets/ui/title/palette.json, authored at 1x master logical px.
// Scales cleanly by integer `--px` (2x @ 720p/800p/900p, 3x @ 1080p, 4x @ 1440p).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const PAL = JSON.parse(readFileSync(join(ROOT, 'assets/ui/title/palette.json'), 'utf8'));

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];

const C = {
  outline: hex(PAL.groups.outline[0]),        // #0b0d1a
  chromeHi: hex(PAL.groups.cream_ivory[3]),   // #fafaf4
  chrome0: hex(PAL.groups.steel[4]),          // #d0dce8
  chrome1: hex(PAL.groups.steel[3]),          // #93a4b8
  chrome2: hex(PAL.groups.steel[2]),          // #62728a
  chrome3: hex(PAL.groups.steel[1]),          // #38445a
  chrome4: hex(PAL.groups.steel[0]),          // #1a2030
  cream: hex(PAL.groups.cream_ivory[2]),      // #f2e8cc
  creamLo: hex(PAL.groups.cream_ivory[1]),    // #bfb296
  flameWhite: hex(PAL.groups.flame[7]),       // #fffaf0
  flameYel: hex(PAL.groups.flame[6]),         // #fff0a0
  flameGold: hex(PAL.groups.flame[5]),        // #f2c42c
  flameOrg: hex(PAL.groups.flame[4]),         // #f89828
  flameMid: hex(PAL.groups.flame[3]),         // #e0821c
  flameDeep: hex(PAL.groups.flame[2]),        // #cc581a
  flameBurn: hex(PAL.groups.flame[1]),        // #b84410
  flameDark: hex(PAL.groups.flame[0]),        // #73200c
  redHi: hex(PAL.groups.livery_red[4]),       // #ff8a5a
  redMid: hex(PAL.groups.livery_red[3]),      // #e2483a
  redBase: hex(PAL.groups.livery_red[2]),     // #b8202a
  redDark: hex(PAL.groups.livery_red[1]),     // #7a1420
  redDeep: hex(PAL.groups.livery_red[0]),     // #3a0a12
};

const GLYPHS = {
  F: [
    '.################',
    '#################',
    '#################',
    '#################',
    '#####............',
    '#####............',
    '##############...',
    '###############..',
    '###############..',
    '##############...',
    '#####............',
    '#####............',
    '#####............',
    '#####............',
    '#####............',
    '#####............',
  ],
  I: [
    '.########.',
    '##########',
    '##########',
    '..######..',
    '..######..',
    '..######..',
    '..######..',
    '..######..',
    '..######..',
    '..######..',
    '..######..',
    '..######..',
    '..######..',
    '##########',
    '##########',
    '.########.',
  ],
  R: [
    '.##############..',
    '################.',
    '#################',
    '#################',
    '#####.......#####',
    '#####.......#####',
    '#####......######',
    '################.',
    '###############..',
    '##############...',
    '#####....######..',
    '#####.....######.',
    '#####......######',
    '#####......######',
    '#####.......#####',
    '#####.......#####',
  ],
  E: [
    '.################',
    '#################',
    '#################',
    '#################',
    '#####............',
    '#####............',
    '##############...',
    '###############..',
    '###############..',
    '##############...',
    '#####............',
    '#####............',
    '#################',
    '#################',
    '#################',
    '.################',
  ],
  S: [
    '..##############.',
    '.################',
    '#################',
    '#####.......####.',
    '#####............',
    '######...........',
    '.##############..',
    '..##############.',
    '...##############',
    '............#####',
    '............#####',
    '.####.......#####',
    '#################',
    '#################',
    '.###############.',
    '..#############..',
  ],
  H: [
    '#####.......#####',
    '#####.......#####',
    '#####.......#####',
    '#####.......#####',
    '#####.......#####',
    '#####.......#####',
    '#################',
    '#################',
    '#################',
    '#################',
    '#####.......#####',
    '#####.......#####',
    '#####.......#####',
    '#####.......#####',
    '#####.......#####',
    '#####.......#####',
  ],
  A: [
    '.....#######.....',
    '....#########....',
    '...###########...',
    '..#############..',
    '..#####...#####..',
    '.#####.....#####.',
    '.#####.....#####.',
    '#####.......#####',
    '#####.......#####',
    '#################',
    '#################',
    '#################',
    '#####.......#####',
    '#####.......#####',
    '#####.......#####',
    '#####.......#####',
  ],
  K: [
    '#####......######',
    '#####.....######.',
    '#####....######..',
    '#####...######...',
    '#####..######....',
    '#####.######.....',
    '###########......',
    '##########.......',
    '###########......',
    '#####.######.....',
    '#####..######....',
    '#####...######...',
    '#####....######..',
    '#####.....######.',
    '#####......######',
    '#####......######',
  ],
};

function makeMask(w, h) {
  return { w, h, data: new Uint8Array(w * h) };
}
const mGet = (m, x, y) => (x >= 0 && y >= 0 && x < m.w && y < m.h ? m.data[y * m.w + x] : 0);
const mSet = (m, x, y, v = 1) => {
  if (x >= 0 && y >= 0 && x < m.w && y < m.h) m.data[y * m.w + x] = v;
};

function rasterWord(mask, word, startX, startY, { scaleY = 1.25, scaleX = 1.15, shear = 0.22, gap = 2 } = {}) {
  let cx = startX;
  const letterStarts = [];
  for (const ch of word) {
    letterStarts.push(cx);
    const rows = GLYPHS[ch];
    if (!rows) { cx += Math.round(10 * scaleX); continue; }
    const gh = rows.length;
    const gw = rows[0].length;
    const outH = Math.round(gh * scaleY);
    const outW = Math.round(gw * scaleX);
    for (let oy = 0; oy < outH; oy++) {
      const sy = Math.min(gh - 1, Math.floor((oy / outH) * gh));
      const shearX = Math.round((outH - 1 - oy) * shear);
      for (let ox = 0; ox < outW; ox++) {
        const sx = Math.min(gw - 1, Math.floor((ox / outW) * gw));
        if (rows[sy][sx] === '#') {
          mSet(mask, cx + ox + shearX, startY + oy, 1);
        }
      }
    }
    cx += outW + gap;
  }
  return { endX: cx, letterStarts };
}

function buildMotifMasks(W, H) {
  const finMask = makeMask(W, H);
  const flameMask = makeMask(W, H);
  const barMask = makeMask(W, H);

  // 1. Properly swept, asymmetric dorsal shark fin rising from the wing-bar behind 'FIRE'
  //    Convex swept-back leading edge curving smoothly up-right to a solid hooked apex at (172, 2),
  //    paired with a deep concave crescent trailing edge (always >= 3px thick below the tip so zero pinch).
  for (let y = 2; y <= 28; y++) {
    const t = (y - 2) / 26; // 0 = sharp hooked tip (y=2), 1 = fin root on wing-bar (y=28)
    // Convex sweeping leading edge: rises briskly from base x=116 and hooks strongly back toward apex x=172
    const leadX = Math.round(172 - Math.pow(t, 0.58) * 56);
    // Concave crescent trailing edge: stays strictly right of leadX, scoops cleanly inward at mid-height (x≈156), flares to x=169 at base
    const minTrail = leadX + Math.max(2, Math.round(2 + Math.pow(t, 0.55) * 26));
    const rawTrail = Math.round(174 - Math.sin(Math.pow(t, 0.72) * Math.PI * 0.90) * 18 + Math.pow(t, 2.0) * 14);
    const trailX = Math.max(minTrail, rawTrail);
    for (let x = leadX; x <= trailX; x++) {
      mSet(finMask, x, y, 1);
    }
  }

  // 2. Swept metallic wing-blade bar locking FIRE and SHARKER together (crisp tapered tips left & right)
  for (let y = 27; y <= 32; y++) {
    const x0 = 9 + Math.abs(y - 29) * 3;
    const x1 = 226 - Math.max(0, y - 27) * 4;
    for (let x = x0; x <= x1; x++) {
      mSet(barMask, x, y, 1);
    }
  }

  // 3. Sharp streaming flame tongues trailing behind the concave fin cutout (kept clear of the apex & notch
  //    so the swept dorsal shark-fin silhouette reads unmistakably with a crisp dark outline!)
  const drawFlameLick = (bx, by, len, thick, rise, phase = 0) => {
    for (let i = 0; i < len; i++) {
      const u = i / len;
      const x = Math.round(bx + i);
      const wave = Math.sin(u * Math.PI * 2.1 + phase) * 1.3 - u * rise;
      const cy = Math.round(by + wave);
      const r = Math.max(0, Math.round(thick * Math.pow(1 - u, 0.90)));
      for (let dy = -r; dy <= r; dy++) {
        mSet(flameMask, x, cy + dy, 1);
      }
    }
  };
  drawFlameLick(168, 10, 46, 2.0, 2.0, 0.3);
  drawFlameLick(163, 16, 60, 2.6, 1.2, 1.2);
  drawFlameLick(166, 22, 56, 2.2, 0.2, 0.6);

  // Fill any isolated 1px pinholes inside flameMask
  const copy = new Uint8Array(flameMask.data);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (copy[y * W + x]) continue;
      let n = 0;
      if (copy[(y - 1) * W + x]) n++;
      if (copy[(y + 1) * W + x]) n++;
      if (copy[y * W + x - 1]) n++;
      if (copy[y * W + x + 1]) n++;
      if (n >= 3) flameMask.data[y * W + x] = 1;
    }
  }

  return { finMask, flameMask, barMask };
}

/**
 * Build the master 'FIRE SHARKER' arcade pixel-art logotype.
 * Master dimensions: 234 x 66 logical px (scales cleanly by integer `--px`).
 */
export function buildTitleLogo() {
  const W = 234;
  const H = 66;
  const data = new Uint8Array(W * H * 4);
  const put = (x, y, c) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const o = (y * W + x) * 4;
    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = c[3];
  };

  const fireMask = makeMask(W, H);
  const sharkerMask = makeMask(W, H);
  const { finMask, flameMask, barMask } = buildMotifMasks(W, H);

  rasterWord(fireMask, 'FIRE', 16, 6, { scaleX: 1.32, scaleY: 1.40, shear: 0.24, gap: 3 });
  rasterWord(sharkerMask, 'SHARKER', 7, 32, { scaleX: 1.56, scaleY: 1.68, shear: 0.22, gap: 3 });

  const textMask = makeMask(W, H);
  for (let i = 0; i < W * H; i++) {
    if (fireMask.data[i] || sharkerMask.data[i]) textMask.data[i] = 1;
  }

  const solidMask = makeMask(W, H);
  for (let i = 0; i < W * H; i++) {
    if (textMask.data[i] || finMask.data[i] || barMask.data[i]) solidMask.data[i] = 1;
  }

  const allMask = makeMask(W, H);
  for (let i = 0; i < W * H; i++) {
    if (solidMask.data[i] || flameMask.data[i]) allMask.data[i] = 1;
  }

  // ── PASS 1: Solid 3D extruded drop-block + crisp 1px #0b0d1a outer outline (Round 4: deeper drop shadow) ──
  const extrudeMask = makeMask(W, H);
  for (let d = 1; d <= 5; d++) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const sx = x - Math.ceil(d * 0.72);
        const sy = y - d;
        if (mGet(textMask, sx, sy) || (d <= 4 && (mGet(finMask, sx, sy) || mGet(barMask, sx, sy)))) {
          if (!mGet(extrudeMask, x, y)) mSet(extrudeMask, x, y, d);
        }
      }
    }
  }

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) {
        for (let dx = -1; dx <= 1 && !near; dx++) {
          if (mGet(allMask, x + dx, y + dy) || mGet(extrudeMask, x + dx, y + dy)) near = true;
        }
      }
      if (near) put(x, y, C.outline);
    }
  }

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = mGet(extrudeMask, x, y);
      if (!d || mGet(allMask, x, y)) continue;
      if (d >= 4) put(x, y, C.outline);
      else if (d === 3) put(x, y, C.redDeep);
      else if (d === 2) put(x, y, C.redDark);
      else put(x, y, C.chrome4);
    }
  }

  // ── PASS 2: Multi-band flame tongues streaming from behind the swept dorsal fin ──
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!mGet(flameMask, x, y)) continue;
      const d1 = mGet(flameMask, x, y - 1) && mGet(flameMask, x, y + 1) && mGet(flameMask, x - 1, y) && mGet(flameMask, x + 1, y);
      const d2 = d1 && mGet(flameMask, x, y - 2) && mGet(flameMask, x, y + 2);
      const rootHot = Math.max(0, 1 - Math.max(0, x - 158) / 62);
      if (d2 && rootHot > 0.62) put(x, y, C.flameWhite);
      else if (d1 && rootHot > 0.44) put(x, y, C.flameYel);
      else if (d1 && rootHot > 0.22) put(x, y, C.flameGold);
      else if (rootHot > 0.34) put(x, y, C.flameOrg);
      else if (rootHot > 0.16) put(x, y, C.flameDeep);
      else put(x, y, C.redMid);
    }
  }

  // ── PASS 2.5: Crisp 1px #0b0d1a dark separator around the dorsal fin so its concave trailing edge pops cleanly over flames! ──
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (mGet(finMask, x, y)) continue;
      let adjFin = false;
      for (let dy = -1; dy <= 1 && !adjFin; dy++) {
        for (let dx = -1; dx <= 1 && !adjFin; dx++) {
          if (mGet(finMask, x + dx, y + dy)) adjFin = true;
        }
      }
      if (adjFin) put(x, y, C.outline);
    }
  }

  // ── PASS 3: Swept Crimson Dorsal Shark Fin (sharp hooked apex, concave trailing edge, MK-I livery stripes) ──
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!mGet(finMask, x, y)) continue;
      const topEdge = !mGet(finMask, x, y - 1) || !mGet(finMask, x - 1, y);
      const rightEdge = !mGet(finMask, x + 1, y) || !mGet(finMask, x, y + 1);
      const leadBevel = !mGet(finMask, x - 2, y) || !mGet(finMask, x - 1, y - 1);
      // Twin swept diagonal MK-I Fire Shark cream stripes echoing the leading-edge sweep
      const diag = (x - 144) + (y - 14) * 1.45;
      const stripe1 = Math.abs(diag - 4.5) < 2.0 && y > 9 && y < 26;
      const stripe2 = Math.abs(diag - 11.5) < 1.3 && y > 13 && y < 26;
      // Horizontal panel seam near base
      const panelSeam = y === 24 && x > 120 && x < 162;
      if (topEdge) put(x, y, C.chromeHi);
      else if (leadBevel) put(x, y, C.chrome0);
      else if (rightEdge) put(x, y, y < 14 ? C.redDeep : C.redDark);
      else if (panelSeam) put(x, y, C.redDeep);
      else if (stripe1) put(x, y, y > 20 ? C.creamLo : C.cream);
      else if (stripe2) put(x, y, C.flameGold);
      else if (y < 9) put(x, y, C.redHi);
      else if (y < 17) put(x, y, C.redMid);
      else if (y < 23) put(x, y, C.redBase);
      else put(x, y, C.redDark);
    }
  }
  // Tiny riveted steel bolts on the dorsal fin root
  put(126, 25, C.chrome1);
  put(140, 25, C.chrome1);
  put(154, 25, C.chrome1);

  // Swept metallic/gold wing-blade divider bar
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!mGet(barMask, x, y)) continue;
      const leftSteel = x < 20;
      if (y === 27) put(x, y, C.chromeHi);
      else if (y === 28) put(x, y, leftSteel ? C.chrome0 : C.flameYel);
      else if (y === 29) put(x, y, leftSteel ? C.chrome1 : C.flameGold);
      else if (y === 30) put(x, y, leftSteel ? C.chrome2 : C.flameOrg);
      else if (y === 31) put(x, y, leftSteel ? C.chrome3 : C.redBase);
      else put(x, y, C.redDeep);
    }
  }

  // ── PASS 4: Crisp 1px #0b0d1a separator around text ──
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (mGet(textMask, x, y)) continue;
      let adjText = false;
      for (let dy = -1; dy <= 1 && !adjText; dy++) {
        for (let dx = -1; dx <= 1 && !adjText; dx++) {
          if (mGet(textMask, x + dx, y + dy)) adjText = true;
        }
      }
      if (adjText) put(x, y, C.outline);
    }
  }

  // ── PASS 5: Chunky Bevelled Metallic Chrome + Dark Horizon Crease + Hot Flame-Band Lettering ──
  const shadeWord = (mask, yTop, yBot, isTopWord) => {
    const span = Math.max(1, yBot - yTop);
    for (let y = yTop; y <= yBot; y++) {
      for (let x = 0; x < W; x++) {
        if (!mGet(mask, x, y)) continue;
        const isTop = !mGet(mask, x, y - 1);
        const isLeft = !mGet(mask, x - 1, y);
        const isBot = !mGet(mask, x, y + 1);
        const isRight = !mGet(mask, x + 1, y);
        const isTop2 = !mGet(mask, x, y - 2);
        const isLeft2 = !mGet(mask, x - 2, y);

        const tRaw = (y - yTop) / span;
        const flameWave =
          Math.sin(x * 0.21 + (isTopWord ? 0.3 : 1.5)) * 0.055 +
          Math.sin(x * 0.49 - 0.6) * 0.03;
        const split = (isTopWord ? 0.45 : 0.47) + flameWave;

        let col;
        if (tRaw < split) {
          const u = tRaw / Math.max(0.1, split);
          if (isTop) col = C.chromeHi;
          else if (isLeft && u < 0.78) col = C.chrome0;
          else if (isRight || isBot) col = C.chrome4;
          else if (u > 0.87) col = C.chrome4; // crisp metallic chrome horizon crease right above the flame!
          else if ((isTop2 || isLeft2) && u < 0.35) col = C.chrome0;
          else if (u < 0.30) col = C.chrome0;
          else if (u < 0.62) col = C.chrome1;
          else if (u < 0.80) col = C.chrome2;
          else col = C.chrome3;
        } else {
          const v = (tRaw - split) / Math.max(0.1, 1 - split);
          if (isBot) col = C.redDeep;
          else if (isRight && v > 0.28) col = C.redDark;
          else if (isTop) col = C.flameWhite;
          else if (isLeft && v < 0.55) col = C.flameYel;
          else if (v < 0.13) col = C.flameWhite;
          else if (v < 0.30) col = C.flameYel;
          else if (v < 0.50) col = C.flameGold;
          else if (v < 0.70) col = C.flameOrg;
          else if (v < 0.86) col = C.flameDeep;
          else col = C.redMid;
        }

        if (isTop && isLeft) col = C.chromeHi;
        put(x, y, col);
      }
    }
  };

  shadeWord(fireMask, 5, 29, true);
  shadeWord(sharkerMask, 31, 60, false);

  // ── PASS 6: Crisp arcade specular star-glints ──
  const spark = (cx, cy) => {
    put(cx, cy, C.flameWhite);
    put(cx - 1, cy, C.flameYel);
    put(cx + 1, cy, C.flameYel);
    put(cx, cy - 1, C.flameYel);
    put(cx, cy + 1, C.flameYel);
  };
  spark(174, 3);  // swept dorsal shark-fin tip
  spark(21, 7);   // top-left of 'F'
  spark(14, 33);  // top-left of 'S'
  spark(196, 33); // top-left of final 'R'

  return { width: W, height: H, data };
}
