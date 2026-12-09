// Fire Sharker v0.8 (task g9, D12) — Hand-authored pixel-grid hero MK-I Fire Shark + wingmen + 3-frame D10 flamethrower.
// Matches `assets/sprites/v7-planes-props` (`v8s_plane_flamer_p1_b0`) feature-for-feature:
//   - Crimson fuselage & chunky straight-tapered wings (`livery_red[0..4]`)
//   - Painted white shark-mouth teeth grinning boldly along the front cowling (`livery_ivory[4]` + `#0b0d1a`)
//   - Silver metallic nose spinner (`steel[2..4]`) + spinning yellow-tipped propeller blades & glint arc
//   - Rounded bright blue glass bubble canopy (`glass[0..3]`) with dark frame bow & top-left specular gleam
//   - Twin cream wing stripes (`canvas_cream[2..3]`) near both wingtips + cream rear fuselage band
//   - Sleek steel wing-root cannon/flamer ports + crimson tailplane & dorsal vertical stabilizer
//   - 100% locked to `assets/ui/title/palette.json`, selective `#0b0d1a` outline, zero mixels.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const PAL = JSON.parse(readFileSync(join(ROOT, 'assets/ui/title/palette.json'), 'utf8'));

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];

const C = {
  outline: hex(PAL.groups.outline[0]),
  red: PAL.groups.livery_red.map(hex),      // 0..4 (#3a0a12, #7a1420, #b8202a, #e2483a, #ff8a5a)
  // p6: P2 cool white / pale steel + cyan-teal wingman ramp (uses existing title palette colours)
  p2Hull: [
    hex(PAL.groups.outline[0]),
    hex(PAL.groups.sea[4]),                 // #0e5072 deep cool teal shadow
    hex(PAL.groups.steel[3]),               // #93a4b8 pale cool steel
    hex(PAL.groups.steel[4]),               // #d0dce8 bright silver-white
    hex(PAL.groups.sea[8]),                 // #eefafa crisp ice-white highlight
  ],
  p2Cyan: [
    hex(PAL.groups.sea[4]),                 // #0e5072
    hex(PAL.groups.sea[5]),                 // #2f7d93
    hex(PAL.groups.glass[2]),               // #58a8d8 vivid cyan stripe
    hex(PAL.groups.sea[7]),                 // #9fdde0 bright cyan highlight
  ],
  cream: PAL.groups.cream_ivory.map(hex),   // 0..3 (#827660, #bfb296, #f2e8cc, #fafaf4)
  glass: PAL.groups.glass.map(hex),         // 0..3 (#0e2a4a, #1f5a8a, #58a8d8, #d8f4ff)
  steel: PAL.groups.steel.map(hex),         // 0..4 (#1a2030, #38445a, #62728a, #93a4b8, #d0dce8)
  flame: PAL.groups.flame.map(hex),         // 0..7 (#73200c .. #fffaf0)
};

function buildBasis({ heading = 2.34, pitch = -0.62, bank = -0.46 } = {}) {
  const rot = (p) => {
    let [x, y, z] = p;
    {
      const c = Math.cos(bank), s = Math.sin(bank);
      const nx = x * c + z * s;
      const nz = -x * s + z * c;
      x = nx; z = nz;
    }
    {
      const tilt = Math.PI * 0.5 + pitch; // ~54 deg: rich 3/4 view showing canopy, cowling teeth, broad wings & dorsal fin!
      const c = Math.cos(tilt), s = Math.sin(tilt);
      const ny = y * c - z * s;
      const nz = y * s + z * c;
      y = ny; z = nz;
    }
    {
      const c = Math.cos(heading), s = Math.sin(heading);
      const nx = x * c - y * s;
      const ny = x * s + y * c;
      x = nx; y = ny;
    }
    return [x, y, z];
  };

  const ex = rot([1, 0, 0]);
  const ey = rot([0, 1, 0]);
  const ez = rot([0, 0, 1]);
  const inv = (q) => [
    q[0] * ex[0] + q[1] * ex[1] + q[2] * ex[2],
    q[0] * ey[0] + q[1] * ey[1] + q[2] * ey[2],
    q[0] * ez[0] + q[1] * ez[1] + q[2] * ez[2],
  ];
  return { fwd: rot, inv };
}

function norm3(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

const LIGHT = norm3([-0.48, -0.58, 0.66]);

function sampleFireShark(x, y, z, { isP2 = false } = {}) {
  const ax = Math.abs(x);

  // 1. Fuselage body (chunky radial cowling y=15..34 tapering cleanly back to tail at y=-45)
  let distFus = 999;
  if (y >= -46 && y <= 35.5) {
    let rFus = 0;
    let fusZ0 = 0;
    if (y >= 15) {
      const t = (y - 15) / 20.5;
      rFus = 10.2 * Math.sqrt(Math.max(0.08, 1 - Math.pow(Math.max(0, t - 0.68) / 0.34, 2) * 0.45));
    } else {
      const t = (15 - y) / 61;
      rFus = 10.2 * (1 - 0.72 * Math.pow(t, 1.15));
      fusZ0 = -0.35 * t;
    }
    const fy = (z - fusZ0) / 1.05;
    distFus = Math.hypot(x, fy) - rFus;
  }

  // 2. Silver metallic nose spinner cone (y=33.5..44.5)
  let distSpin = 999;
  if (y >= 33 && y <= 44.5) {
    const t = Math.max(0, (y - 33) / 11.5);
    const rSpin = 5.3 * Math.sqrt(Math.max(0, 1 - t * t * 0.96));
    distSpin = Math.hypot(x, z) - rSpin;
  }

  // 3. Rounded bright blue-glass bubble canopy perched clearly atop fuselage (y=-14..10, z=4.5..15.2)
  let distCanopy = 999;
  if (y >= -16 && y <= 11 && z >= 3.2) {
    const cx = x / 5.4;
    const cy = (y + 2.5) / 11.8;
    const cz = (z - 5.4) / 8.2;
    distCanopy = (Math.hypot(cx, cy, cz) - 1.0) * 5.6;
  }

  // 4. Chunky straight-tapered MK-I Fire Shark wings (x=-50..50, y=-11..13)
  let distWing = 999;
  if (ax <= 51) {
    const spanT = ax / 50;
    const yLead = 13.0 - spanT * 4.2 - (spanT > 0.86 ? Math.pow((spanT - 0.86) / 0.14, 2) * 4.8 : 0);
    const yTrail = -10.8 + spanT * 5.4 + (spanT > 0.86 ? Math.pow((spanT - 0.86) / 0.14, 2) * 4.0 : 0);
    const wingThick = 2.4 * (1 - 0.50 * spanT);
    const wingZ0 = -1.6 + spanT * 2.2;
    if (y >= yTrail && y <= yLead) {
      const chordPos = (y - yTrail) / Math.max(1, yLead - yTrail);
      const foil = Math.sin(chordPos * Math.PI);
      const halfT = Math.max(0.55, wingThick * (0.45 + 0.55 * foil));
      distWing = Math.abs(z - wingZ0) - halfT;
    }
  }

  // 5. Sleek dark steel wing-root gun/flamer barrels (x=±14.5, y=9..19.5)
  let distGun = 999;
  if (Math.abs(ax - 14.5) < 1.5 && y >= 9 && y <= 19.5) {
    distGun = Math.hypot(ax - 14.5, z + 1.1) - 1.05;
  }

  // 6. Horizontal tailplane (x=-20..20, y=-44..-31, z=1.6)
  let distTailH = 999;
  if (ax <= 20.5 && y >= -45 && y <= -30) {
    const st = ax / 20;
    const yL = -31.5 - st * 2.8;
    const yT = -44.0 + st * 2.4;
    if (y >= yT && y <= yL) {
      distTailH = Math.abs(z - 1.6) - (1.35 * (1 - 0.45 * st));
    }
  }

  // 7. Bold dorsal shark-fin vertical tail stabilizer (x=-1.6..1.6, y=-46..-22, z=1..21)
  let distTailV = 999;
  if (ax <= 2.1 && z >= 0.5 && z <= 21.5 && y >= -47 && y <= -21) {
    const ht = Math.max(0, (z - 1.0) / 20.0);
    const yL = -22.5 - Math.pow(ht, 0.78) * 14.5;
    const yT = -45.0 + Math.sin(ht * Math.PI * 0.85) * 2.0 + ht * 3.5;
    if (y >= yT && y <= yL) {
      distTailV = ax - (1.65 * (1 - 0.52 * ht));
    }
  }

  const parts = [
    { d: distSpin, kind: 'spinner' },
    { d: distCanopy, kind: 'canopy' },
    { d: distGun, kind: 'steel' },
    { d: distFus, kind: 'fus' },
    { d: distWing, kind: 'wing' },
    { d: distTailH, kind: 'tailH' },
    { d: distTailV, kind: 'tailV' },
  ];
  let best = parts[0];
  for (const pt of parts) if (pt.d < best.d) best = pt;
  if (best.d > 0) return null;

  let mat = isP2 ? 'amber' : 'red';
  if (best.kind === 'spinner') {
    mat = 'spinner';
  } else if (best.kind === 'canopy') {
    if (Math.abs(y - 2.6) < 0.85 || Math.abs(y + 6.5) < 0.75) mat = 'dark_steel';
    else mat = 'canopy';
  } else if (best.kind === 'steel') {
    mat = 'steel';
  } else if (best.kind === 'fus') {
    // Front engine cowling dark intake ring
    if (y > 33.0 && Math.hypot(x, z) < 7.8) {
      mat = 'dark_steel';
    }
    // Iconic painted WHITE SHARK-MOUTH TEETH wrapping boldly around the cowling crown & cheeks!
    // Directly mirrors `v8s_plane_flamer_p1_b0` rows 4-7 (`3TkTkkTkT1k` / `3kkTkTTkTkk1k`) so the teeth
    // are unmistakably visible from this heroic 3/4 view!
    else if (!isP2 && y >= 18.0 && y <= 32.2 && z >= -5.0) {
      const ang = Math.atan2(z, x); // 0 = starboard side, PI/2 = top crown, PI = port side
      // Bold crescent jaw band sweeping across the cowling top-front & cheeks
      const u = (y - 18.0) / 14.2;
      const jawCenterY = 25.5 + Math.cos(ang * 2.0) * 1.6;
      const jawHalfH = 4.6 * (0.65 + 0.35 * Math.sin(Math.max(0, Math.min(Math.PI, ang))));
      const dy = y - jawCenterY;
      if (Math.abs(dy) <= jawHalfH && z >= -3.5) {
        // Bold zigzag triangular shark fangs!
        const saw = Math.abs(((ang * 3.8) % 1 + 1) % 1 - 0.5) * 2; // 0..1
        if (Math.abs(dy) > jawHalfH - 1.0) {
          mat = 'outline_ink';
        } else if (Math.abs(dy) < jawHalfH * (0.22 + 0.48 * (1 - saw))) {
          mat = 'mouth_dark';
        } else {
          mat = 'teeth';
        }
      }
      // Fierce painted shark eye right behind the jaw on both cheeks!
      else if (Math.hypot((y - 19.2) / 2.2, (z - 5.2) / 1.8) < 1.0 && ax > 4.2) {
        mat = Math.hypot(y - 19.8, z - 5.2) < 0.9 ? 'outline_ink' : 'teeth';
      }
    }
    // Rear fuselage band ahead of tail (y = -24.5..-18.5)
    else if (y >= -24.5 && y <= -18.5) {
      mat = isP2 ? 'p2_cyan' : 'cream';
    }
    // Cowling exhaust collar (y = 14.2..16.2)
    else if (y >= 14.2 && y <= 16.0) {
      mat = 'steel';
    }
    // Dorsal panel spine seam
    else if (z > 0 && ax < 0.7 && y < -14 && y > -26) {
      mat = isP2 ? 'amber_seam' : 'red_seam';
    }
  } else if (best.kind === 'wing') {
    // Twin wing stripes near both wingtips (matching v8s_plane_flamer_p{1,2}_b0!)
    if ((ax >= 33.5 && ax <= 37.2) || (ax >= 39.2 && ax <= 42.0)) {
      mat = isP2 ? 'p2_cyan' : 'cream';
    } else if (Math.abs(ax - 19.5) < 0.65 || (y < -4.2 && y > -5.2 && ax > 14 && ax < 44)) {
      mat = isP2 ? 'amber_seam' : 'red_seam';
    }
  } else if (best.kind === 'tailV') {
    if (z >= 10.0 && z <= 12.8) {
      mat = isP2 ? 'p2_cyan' : 'cream';
    }
  }

  return { mat, kind: best.kind, d: best.d };
}

export function paintFireSharkAircraft(buf, W, H, {
  cx,
  cy,
  scale = 1.65,
  heading = 2.34,
  pitch = -0.62,
  bank = -0.46,
  isP2 = false,
  propAngle = 0.45,
  drawPropDisc = true,
  drawPropRing = true,
} = {}) {
  const { fwd, inv } = buildBasis({ heading, pitch, bank });

  const matGrid = new Array(W * H).fill(null);
  const lumGrid = new Float32Array(W * H);
  const depthGrid = new Float32Array(W * H).fill(-1e9);

  const padX = Math.ceil(66 * scale);
  const padY = Math.ceil(60 * scale);
  const x0 = Math.max(1, Math.floor(cx - padX));
  const x1 = Math.min(W - 2, Math.ceil(cx + padX));
  const y0 = Math.max(1, Math.floor(cy - padY));
  const y1 = Math.min(H - 2, Math.ceil(cy + padY));

  const stepSize = Math.max(0.42, 0.82 / scale);

  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const sx = (px - cx) / scale;
      const sy = -(py - cy) / scale;
      for (let sz = 56; sz >= -56; sz -= stepSize) {
        const persp = 1 / (1 + sz * 0.0042);
        const mp = inv([sx * persp, sy * persp, sz]);
        const hit = sampleFireShark(mp[0], mp[1], mp[2], { isP2 });
        if (hit) {
          let lo = sz, hi = sz + stepSize;
          for (let b = 0; b < 4; b++) {
            const mid = (lo + hi) * 0.5;
            const pm = 1 / (1 + mid * 0.0042);
            const hm = sampleFireShark(...inv([sx * pm, sy * pm, mid]), { isP2 });
            if (hm) lo = mid; else hi = mid;
          }
          const hz = lo;
          const hp = 1 / (1 + hz * 0.0042);
          const m = inv([sx * hp, sy * hp, hz]);
          const hFinal = sampleFireShark(m[0], m[1], m[2], { isP2 }) ?? hit;

          const eps = 1.15;
          const sdfAt = (dsx, dsy, dsz) => {
            const pp = 1 / (1 + (hz + dsz) * 0.0042);
            const q = inv([(sx + dsx) * pp, (sy + dsy) * pp, hz + dsz]);
            return sampleFireShark(q[0], q[1], q[2], { isP2 }) ? -1 : 1;
          };
          const nx = sdfAt(eps, 0, 0) - sdfAt(-eps, 0, 0);
          const ny = -(sdfAt(0, eps, 0) - sdfAt(0, -eps, 0));
          const nz = sdfAt(0, 0, eps) - sdfAt(0, 0, -eps);
          const n = norm3([nx, ny, Math.max(0.32, nz)]);
          const ndl = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);

          const idx = py * W + px;
          matGrid[idx] = hFinal.mat;
          lumGrid[idx] = ndl;
          depthGrid[idx] = hz;
          break;
        }
      }
    }
  }

  // Spinning propeller blades + restrained specular glint arcs (not a distracting full white circle)
  const propGrid = new Array(W * H).fill(null);
  if (drawPropDisc) {
    const propR = 18.8;
    if (drawPropRing) {
      const steps = 160;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        // Two crisp opposing specular arcs rather than a noisy dotted full circle
        const arc = Math.abs(Math.sin(a + 0.55));
        if (arc < 0.58) continue;
        const wp = fwd([Math.cos(a) * propR, 36.2, Math.sin(a) * propR]);
        const persp = 1 + wp[2] * 0.0042;
        const px = Math.round(cx + wp[0] * persp * scale);
        const py = Math.round(cy - wp[1] * persp * scale);
        if (px >= 0 && py >= 0 && px < W && py < H && wp[2] >= depthGrid[py * W + px] - 5) {
          propGrid[py * W + px] = arc > 0.86 ? C.steel[4] : C.steel[3];
        }
      }
    }
    for (let b = 0; b < 3; b++) {
      const ba = propAngle + (b * Math.PI * 2) / 3;
      for (let r = 3.5; r <= propR; r += 0.45) {
        const bladeHalfW = r < 13.5 ? 1.8 : 1.25 * (1 - (r - 13.5) / 7.5);
        for (let w = -bladeHalfW; w <= bladeHalfW; w += 0.45) {
          const mx = Math.cos(ba) * r - Math.sin(ba) * w;
          const mz = Math.sin(ba) * r + Math.cos(ba) * w;
          const wp = fwd([mx, 36.5, mz]);
          const persp = 1 + wp[2] * 0.0042;
          const px = Math.round(cx + wp[0] * persp * scale);
          const py = Math.round(cy - wp[1] * persp * scale);
          if (px >= 0 && py >= 0 && px < W && py < H && wp[2] >= depthGrid[py * W + px] - 5) {
            propGrid[py * W + px] = r > propR - 2.6 ? C.flame[5] : Math.abs(w) < 0.72 ? C.steel[3] : C.steel[0];
          }
        }
      }
    }
  }

  const put = (x, y, c) => {
    const o = (y * W + x) * 4;
    buf[o] = c[0]; buf[o + 1] = c[1]; buf[o + 2] = c[2]; buf[o + 3] = 255;
  };

  // Pass A: selective 1px dark outline
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const idx = py * W + px;
      if (matGrid[idx] !== null) continue;
      const hitL = matGrid[idx - 1] !== null;
      const hitR = matGrid[idx + 1] !== null;
      const hitU = matGrid[idx - W] !== null;
      const hitD = matGrid[idx + W] !== null;
      if (!hitL && !hitR && !hitU && !hitD) continue;
      const shadowSide = hitL || hitU;
      put(px, py, shadowSide ? C.outline : (isP2 ? C.p2Hull[1] : C.red[0]));
    }
  }

  // Pass B: palette-locked shading
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const idx = py * W + px;
      const mat = matGrid[idx];
      if (mat === null) continue;
      const lum = lumGrid[idx];
      let col;
      if (mat === 'outline_ink') {
        col = C.outline;
      } else if (mat === 'mouth_dark') {
        col = C.red[0];
      } else if (mat === 'teeth') {
        col = lum > 0.25 ? C.cream[3] : C.cream[2];
      } else if (mat === 'spinner') {
        col = lum > 0.68 ? C.cream[3] : lum > 0.45 ? C.steel[4] : lum > 0.24 ? C.steel[3] : C.steel[1];
      } else if (mat === 'steel') {
        col = lum > 0.62 ? C.steel[4] : lum > 0.40 ? C.steel[3] : lum > 0.20 ? C.steel[2] : C.steel[1];
      } else if (mat === 'dark_steel') {
        col = lum > 0.55 ? C.steel[2] : lum > 0.25 ? C.steel[1] : C.steel[0];
      } else if (mat === 'canopy') {
        col = lum > 0.72 ? C.glass[3] : lum > 0.42 ? C.glass[2] : lum > 0.20 ? C.glass[1] : C.glass[0];
      } else if (mat === 'cream') {
        col = lum > 0.60 ? C.cream[3] : lum > 0.30 ? C.cream[2] : C.cream[1];
      } else if (mat === 'red_seam') {
        col = C.red[1];
      } else if (mat === 'amber_seam') {
        col = C.p2Hull[1];
      } else if (mat === 'p2_cyan') {
        col = lum > 0.55 ? C.p2Cyan[3] : lum > 0.25 ? C.p2Cyan[2] : C.p2Cyan[1];
      } else if (mat === 'amber') {
        col = lum > 0.72 ? C.p2Hull[4] : lum > 0.45 ? C.p2Hull[3] : lum > 0.22 ? C.p2Hull[2] : C.p2Hull[1];
      } else {
        const litEdge = matGrid[idx - 1] === null || matGrid[idx - W] === null;
        if (litEdge && lum > 0.48) col = C.red[4];
        else if (lum > 0.72) col = C.red[4];
        else if (lum > 0.46) col = C.red[3];
        else if (lum > 0.24) col = C.red[2];
        else if (lum > 0.10) col = C.red[1];
        else col = C.red[0];
      }
      put(px, py, col);
    }
  }

  // Pass C: propeller overlay
  if (drawPropDisc) {
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const pc = propGrid[py * W + px];
        if (pc) put(px, py, pc);
      }
    }
  }

  const proj = (mp) => {
    const wp = fwd(mp);
    const persp = 1 + wp[2] * 0.0042;
    return [Math.round(cx + wp[0] * persp * scale), Math.round(cy - wp[1] * persp * scale)];
  };
  return {
    nose: proj([0, 44, 0]),
    chinNozzle: proj([0, 34, -8.5]),
    leftGun: proj([-14.5, 20, -1.1]),
    rightGun: proj([14.5, 20, -1.1]),
  };
}

/**
 * Paint a 3-frame animated D10 white-hot gold/orange-to-crimson flamethrower stream
 * blasting diagonally from the Fire Shark's chin/wing nozzles down-left across the sea!
 */
export function buildFlameFrame(W, H, origin, target, frameIdx, { gunOrigins = [] } = {}) {
  const data = new Uint8Array(W * H * 4);
  const put = (x, y, c) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const o = (y * W + x) * 4;
    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
  };

  const dx = target[0] - origin[0];
  const dy = target[1] - origin[1];
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const px = -uy, py = ux;

  const h = (a, b) => {
    let v = (a * 374761393 + b * 668265263 + frameIdx * 1442695041) | 0;
    v = Math.imul(v ^ (v >>> 13), 1274126177);
    return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
  };

  const heat = new Float32Array(W * H);
  const steps = Math.ceil(len / 2.2);
  const phase = frameIdx * 2.1;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const wobble = Math.sin(t * 14.0 - phase) * (1.0 + t * 1.8) + Math.cos(t * 23.0 + phase * 1.4) * (0.5 + t * 1.1);
    const cx = origin[0] + dx * t + px * wobble;
    const cy = origin[1] + dy * t + py * wobble;
    const pulse = Math.sin(t * 18.0 - phase * 1.8) * (0.9 + t * 2.2);
    const r = 3.2 + Math.pow(t, 0.78) * 14.0 + pulse;
    const x0 = Math.max(1, Math.floor(cx - r - 2));
    const x1 = Math.min(W - 2, Math.ceil(cx + r + 2));
    const y0 = Math.max(1, Math.floor(cy - r - 2));
    const y1 = Math.min(H - 2, Math.ceil(cy + r + 2));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, y - cy) / r;
        if (d >= 1.0) continue;
        // White-hot near muzzle, rich billowing gold/orange/crimson fire pockets farther down the jet!
        const turb = 0.08 * Math.sin(x * 0.25 + y * 0.2 + phase);
        const val = (1 - d * d) * (1.16 - t * 0.36 + turb);
        const idx = y * W + x;
        if (val > heat[idx]) heat[idx] = val;
      }
    }
  }

  for (const go of gunOrigins) {
    const gLen = 13 + frameIdx * 2;
    for (let s = 0; s < gLen; s++) {
      const u = s / gLen;
      const gx = go[0] + ux * s;
      const gy = go[1] + uy * s;
      const r = 2.4 * (1 - u * 0.55);
      for (let dy2 = -3; dy2 <= 3; dy2++) {
        for (let dx2 = -3; dx2 <= 3; dx2++) {
          const xx = Math.round(gx + dx2), yy = Math.round(gy + dy2);
          if (xx < 1 || yy < 1 || xx >= W - 1 || yy >= H - 1) continue;
          const val = (1 - Math.hypot(dx2, dy2) / (r + 0.4)) * (0.98 - u * 0.42);
          if (val > heat[yy * W + xx]) heat[yy * W + xx] = val;
        }
      }
    }
  }

  for (let k = 0; k < 18; k++) {
    const t = 0.10 + (k / 18) * 0.86;
    const side = k % 2 === 0 ? 1 : -1;
    const bx = origin[0] + dx * t + px * side * (3.5 + t * 9.5);
    const by = origin[1] + dy * t + py * side * (3.5 + t * 9.5);
    const lickLen = 7 + h(k, 7) * 11;
    for (let s = 0; s < lickLen; s++) {
      const u = s / lickLen;
      const lx = Math.round(bx + (ux * 0.72 + px * side * 0.40) * s);
      const ly = Math.round(by + (uy * 0.72 + py * side * 0.40 - 0.30) * s);
      const lr = Math.max(1, Math.round((1 - u) * 2.8));
      for (let dy2 = -lr; dy2 <= lr; dy2++) {
        for (let dx2 = -lr; dx2 <= lr; dx2++) {
          const xx = lx + dx2, yy = ly + dy2;
          if (xx < 1 || yy < 1 || xx >= W - 1 || yy >= H - 1) continue;
          const val = (1 - Math.hypot(dx2, dy2) / (lr + 0.5)) * (0.62 - u * 0.32);
          if (val > heat[yy * W + xx]) heat[yy * W + xx] = val;
        }
      }
    }
  }

  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const v = heat[y * W + x];
      if (v <= 0.16) continue;
      if (v > 0.82) put(x, y, C.flame[7]);
      else if (v > 0.65) put(x, y, C.flame[6]);
      else if (v > 0.49) put(x, y, C.flame[5]);
      else if (v > 0.36) put(x, y, C.flame[4]);
      else if (v > 0.26) put(x, y, C.flame[2]);
      else if (v > 0.20) put(x, y, C.red[3]);
      else put(x, y, C.red[2]);
    }
  }

  for (let s = 0; s < 28; s++) {
    const t = 0.08 + h(s, 11) * 0.90;
    const spread = (h(s, 23) - 0.5) * (16 + t * 36);
    const sx = Math.round(origin[0] + dx * t + px * spread);
    const sy = Math.round(origin[1] + dy * t + py * spread);
    const c = s % 3 === 0 ? C.flame[6] : s % 3 === 1 ? C.flame[4] : C.red[3];
    put(sx, sy, c);
    if (s % 2 === 0) put(sx + 1, sy, c);
  }

  return { width: W, height: H, data };
}
