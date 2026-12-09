// Fire Sharker v0.8 (task q1, D12) — Hand-authored pixel-grid hero MK-I Fire Shark + wingmen + 3-frame D10 flamethrower.
// Matches `assets/sprites/v7-planes-props` (`v8s_plane_flamer_p1_b0` & `v8s_plane_flamer_p2_b0`) feature-for-feature:
//   - Chunky muscular WWII-style proportions (wingspan:length ~1.14:1, broad straight-chord wings with rounded tips)
//   - Crimson P1 fuselage (`livery_red[0..4]`) with bold cream wingtip stripes & cream rear fuselage band
//   - Cool white / pale steel + vivid cyan P2 wingman livery matching wave7 p6 (`v8s_plane_flamer_p2_b0`)
//   - Chunky radial cowling with bold grinning white shark-mouth teeth + painted cheek eyes
//   - Silver metallic nose spinner (`steel[2..4]`) + spinning yellow-tipped 3-blade propeller & subtle glint arcs
//   - Large rounded bright blue glass bubble canopy (`glass[0..3]`) centered between wing roots
//   - Sleek dark steel wing-root gun/flamer barrels + chunky horizontal tailplane & dorsal vertical stabilizer
//   - Hero 35° banking 3/4 attack pose showing the full planform coming dramatically toward the viewer (zero vertical slab)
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
  // P2 cool white / pale steel + vivid cyan livery (matches v8s_plane_flamer_p2_b0)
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

/**
 * Orthonormal 3D camera basis for a dramatic 3/4-front-above banking attack pose.
 * Model coords: +X = starboard wing, +Y = nose forward, +Z = dorsal (up out of canopy).
 * Screen coords: +X = right, +Y = up, +Z = toward viewer.
 *
 * Rotation sequence (local -> screen):
 *   1. Flip nose toward viewer & down-left: base view has nose pointing toward camera (+Z) and slightly down (-Y),
 *      with camera elevated by `elev` rad above the dorsal planform so both broad wings, canopy, and tail read clearly.
 *   2. `yaw`: horizontal sweep angle (positive turns nose toward screen-left).
 *   3. `bank`: roll angle around fuselage +Y (positive banks 30–40° toward the viewer, tilting the wing line cleanly).
 */
function buildBasis({ yaw = 0.56, elev = 0.72, bank = -0.60 } = {}) {
  const rot = (p) => {
    let [x, y, z] = p;
    // Start with aircraft flying toward the viewer (+Z) with dorsal top (+Z model -> +Y screen):
    // Map model (+X starboard, +Y nose, +Z dorsal) -> camera-front frame:
    //   cx = -x (starboard is screen-left when coming toward viewer)
    //   cy = z  (dorsal is up)
    //   cz = y  (nose is toward viewer)
    // Apply aircraft bank (roll around fuselage axis Y) first in model space:
    {
      const c = Math.cos(bank), s = Math.sin(bank);
      const nx = x * c - z * s;
      const nz = x * s + z * c;
      x = nx; z = nz;
    }
    // Map to camera-facing coords:
    let sx = -x;
    let sy = z;
    let sz = y;
    // Apply yaw around world vertical (turns nose toward screen-left when yaw > 0):
    {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const nx = sx * c - sz * s;
      const nz = sx * s + sz * c;
      sx = nx; sz = nz;
    }
    // Apply camera elevation (pitch camera above plane by `elev` rad so full planform tilts toward viewer):
    {
      const c = Math.cos(elev), s = Math.sin(elev);
      const ny = sy * c - sz * s;
      const nz = sy * s + sz * c;
      sy = ny; sz = nz;
    }
    return [sx, sy, sz];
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

// Locked art-bible top-left key light
const LIGHT = norm3([-0.50, 0.56, 0.66]);

/**
 * Signed-distance model of the MK-I Fire Shark matching `v8s_plane_flamer_p1_b0.pm` (34x32 proportions).
 * Wingspan: ±42 (84 units), Length: -36..+36 (72 units) -> chunky muscular 1.17:1 silhouette!
 */
function sampleFireShark(x, y, z, { isP2 = false } = {}) {
  const ax = Math.abs(x);

  // 1. Chunky barrel radial fuselage (cowling y=12..29.5 tapering smoothly to tail at y=-36)
  let distFus = 999;
  if (y >= -37 && y <= 30.5) {
    let rFus = 0;
    let fusZ0 = 0;
    if (y >= 12) {
      const t = (y - 12) / 18.5;
      rFus = 10.6 * Math.sqrt(Math.max(0.14, 1 - Math.pow(Math.max(0, t - 0.64) / 0.38, 2) * 0.42));
    } else {
      const t = (12 - y) / 49;
      rFus = 10.6 * (1 - 0.68 * Math.pow(t, 1.12));
      fusZ0 = -0.3 * t;
    }
    const fz = (z - fusZ0) / 1.04;
    distFus = Math.hypot(x, fz) - rFus;
  }

  // 2. Silver metallic nose spinner cone (y=28.5..37.5)
  let distSpin = 999;
  if (y >= 28 && y <= 38) {
    const t = Math.max(0, (y - 28.5) / 9.2);
    const rSpin = 5.4 * Math.sqrt(Math.max(0, 1 - t * t * 0.96));
    distSpin = Math.hypot(x, z) - rSpin;
  }

  // 3. Large rounded bright blue glass bubble canopy perched right between wing roots (y=-11..9, z=4..14.8)
  let distCanopy = 999;
  if (y >= -12 && y <= 10.5 && z >= 3.0) {
    const cx = x / 5.8;
    const cy = (y + 1.0) / 10.2;
    const cz = (z - 5.4) / 8.6;
    distCanopy = (Math.hypot(cx, cy, cz) - 1.0) * 5.6;
  }

  // 4. Broad chunky straight-chord MK-I Fire Shark wings (x=-42..42, broad chord y=-10..11.5, rounded tips)
  let distWing = 999;
  if (ax <= 43) {
    const spanT = ax / 42;
    const tipRound = spanT > 0.80 ? Math.pow((spanT - 0.80) / 0.20, 2) : 0;
    const yLead = 11.4 - spanT * 2.2 - tipRound * 5.2;
    const yTrail = -10.2 + spanT * 4.4 + tipRound * 4.6;
    const wingThick = 2.6 * (1 - 0.44 * spanT);
    const wingZ0 = -1.4 + spanT * 1.8;
    if (y >= yTrail && y <= yLead) {
      const chordPos = (y - yTrail) / Math.max(1, yLead - yTrail);
      const foil = Math.sin(chordPos * Math.PI);
      const halfT = Math.max(0.65, wingThick * (0.45 + 0.55 * foil));
      distWing = Math.abs(z - wingZ0) - halfT;
    }
  }

  // 5. Sleek dark steel wing-root gun/flamer barrels (x=±15, y=8..17.5)
  let distGun = 999;
  if (Math.abs(ax - 15.0) < 1.7 && y >= 8 && y <= 17.8) {
    distGun = Math.hypot(ax - 15.0, z + 0.8) - 1.15;
  }

  // 6. Chunky horizontal tailplane (x=-19..19, y=-34..-23, z=1.4)
  let distTailH = 999;
  if (ax <= 19.5 && y >= -35 && y <= -22.5) {
    const st = ax / 19;
    const tipR = st > 0.78 ? Math.pow((st - 0.78) / 0.22, 2) : 0;
    const yL = -23.2 - st * 1.8 - tipR * 2.2;
    const yT = -34.2 + st * 2.2 + tipR * 2.0;
    if (y >= yT && y <= yL) {
      distTailH = Math.abs(z - 1.4) - (1.45 * (1 - 0.42 * st));
    }
  }

  // 7. Swept dorsal shark-fin vertical tail stabilizer (x=-1.7..1.7, y=-35..-17, z=1..18)
  let distTailV = 999;
  if (ax <= 2.1 && z >= 0.5 && z <= 18.5 && y >= -36 && y <= -16.5) {
    const ht = Math.max(0, (z - 1.0) / 17.0);
    const yL = -17.5 - Math.pow(ht, 0.72) * 12.0;
    const yT = -34.8 + Math.sin(ht * Math.PI * 0.88) * 2.6 + ht * 2.8;
    if (y >= yT && y <= yL) {
      distTailV = ax - (1.65 * (1 - 0.50 * ht));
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

  let mat = isP2 ? 'p2_hull' : 'red';
  if (best.kind === 'spinner') {
    mat = 'spinner';
  } else if (best.kind === 'canopy') {
    if (Math.abs(y - 2.4) < 0.85 || Math.abs(y + 5.2) < 0.75) mat = 'dark_steel';
    else mat = 'canopy';
  } else if (best.kind === 'steel') {
    mat = 'steel';
  } else if (best.kind === 'fus') {
    // Front engine cowling dark intake ring
    if (y > 28.0 && Math.hypot(x, z) < 8.2) {
      mat = 'dark_steel';
    }
    // Iconic painted WHITE SHARK-MOUTH TEETH wrapping across the cowling crown & cheeks (both P1 & P2 have teeth in-game!)
    else if (y >= 15.8 && y <= 27.4 && z >= -4.8) {
      const ang = Math.atan2(z, x);
      const jawCenterY = 22.0 + Math.cos(ang * 2.0) * 1.4;
      const jawHalfH = 4.2 * (0.68 + 0.32 * Math.sin(Math.max(0, Math.min(Math.PI, ang))));
      const dy = y - jawCenterY;
      if (Math.abs(dy) <= jawHalfH && z >= -3.6) {
        const saw = Math.abs(((ang * 3.6) % 1 + 1) % 1 - 0.5) * 2;
        if (Math.abs(dy) > jawHalfH - 0.95) {
          mat = 'outline_ink';
        } else if (Math.abs(dy) < jawHalfH * (0.20 + 0.48 * (1 - saw))) {
          mat = isP2 ? 'p2_mouth_dark' : 'mouth_dark';
        } else {
          mat = 'teeth';
        }
      }
      // Fierce painted shark eye right behind the jaw on both cheeks
      else if (Math.hypot((y - 16.4) / 2.0, (z - 5.4) / 1.8) < 1.0 && ax > 4.0) {
        mat = Math.hypot(y - 16.9, z - 5.4) < 0.85 ? 'outline_ink' : 'teeth';
      }
    }
    // Rear fuselage livery band ahead of tail (matches rows 52-53 of v8s_plane_flamer_p1_b0.pm)
    else if (y >= -21.2 && y <= -15.6) {
      mat = isP2 ? 'p2_cyan' : 'cream';
    }
    // Cowling exhaust collar
    else if (y >= 11.8 && y <= 13.8) {
      mat = 'steel';
    }
    // Dorsal panel spine seam
    else if (z > 0 && ax < 0.7 && y < -11 && y > -22) {
      mat = isP2 ? 'p2_seam' : 'red_seam';
    }
  } else if (best.kind === 'wing') {
    // Bold iconic MK-I wingtip stripe + crisp companion accent (matches v8s_plane_flamer_p{1,2}_b0.pm)
    if ((ax >= 27.5 && ax <= 33.2) || (ax >= 35.0 && ax <= 37.2)) {
      mat = isP2 ? 'p2_cyan' : 'cream';
    } else if (Math.abs(ax - 18.0) < 0.65 || (y < -4.2 && y > -5.2 && ax > 12 && ax < 38)) {
      mat = isP2 ? 'p2_seam' : 'red_seam';
    }
  } else if (best.kind === 'tailV') {
    if (z >= 8.5 && z <= 11.2) {
      mat = isP2 ? 'p2_cyan' : 'cream';
    }
  }

  return { mat, kind: best.kind, d: best.d };
}

export function paintFireSharkAircraft(buf, W, H, {
  cx,
  cy,
  scale = 1.40,
  yaw = 0.56,
  elev = 0.72,
  bank = -0.60,
  isP2 = false,
  propAngle = 0.45,
  drawPropDisc = true,
  drawPropRing = true,
} = {}) {
  const { fwd, inv } = buildBasis({ yaw, elev, bank });

  const matGrid = new Array(W * H).fill(null);
  const lumGrid = new Float32Array(W * H);
  const depthGrid = new Float32Array(W * H).fill(-1e9);

  const padX = Math.ceil(58 * scale);
  const padY = Math.ceil(52 * scale);
  const x0 = Math.max(1, Math.floor(cx - padX));
  const x1 = Math.min(W - 2, Math.ceil(cx + padX));
  const y0 = Math.max(1, Math.floor(cy - padY));
  const y1 = Math.min(H - 2, Math.ceil(cy + padY));

  const stepSize = Math.max(0.38, 0.72 / scale);
  const perspK = 0.0046;

  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const sx = (px - cx) / scale;
      const sy = -(py - cy) / scale;
      for (let sz = 52; sz >= -52; sz -= stepSize) {
        const persp = 1 / (1 + sz * perspK);
        const mp = inv([sx * persp, sy * persp, sz]);
        const hit = sampleFireShark(mp[0], mp[1], mp[2], { isP2 });
        if (hit) {
          let lo = sz, hi = sz + stepSize;
          for (let b = 0; b < 4; b++) {
            const mid = (lo + hi) * 0.5;
            const pm = 1 / (1 + mid * perspK);
            const hm = sampleFireShark(...inv([sx * pm, sy * pm, mid]), { isP2 });
            if (hm) lo = mid; else hi = mid;
          }
          const hz = lo;
          const hp = 1 / (1 + hz * perspK);
          const m = inv([sx * hp, sy * hp, hz]);
          const hFinal = sampleFireShark(m[0], m[1], m[2], { isP2 }) ?? hit;

          const eps = 1.05;
          const sdfAt = (dsx, dsy, dsz) => {
            const pp = 1 / (1 + (hz + dsz) * perspK);
            const q = inv([(sx + dsx) * pp, (sy + dsy) * pp, hz + dsz]);
            return sampleFireShark(q[0], q[1], q[2], { isP2 }) ? -1 : 1;
          };
          const nx = sdfAt(eps, 0, 0) - sdfAt(-eps, 0, 0);
          const ny = sdfAt(0, eps, 0) - sdfAt(0, -eps, 0);
          const nz = sdfAt(0, 0, eps) - sdfAt(0, 0, -eps);
          const n = norm3([nx, ny, Math.max(0.30, nz)]);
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

  // Spinning 3-blade propeller + subtle specular glint arcs
  const propGrid = new Array(W * H).fill(null);
  if (drawPropDisc) {
    const propR = 17.6;
    if (drawPropRing) {
      const steps = 160;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const arc = Math.abs(Math.sin(a + 0.55));
        if (arc < 0.62) continue;
        const wp = fwd([Math.cos(a) * propR, 31.8, Math.sin(a) * propR]);
        const persp = 1 + wp[2] * perspK;
        const px = Math.round(cx + wp[0] * persp * scale);
        const py = Math.round(cy - wp[1] * persp * scale);
        if (px >= 0 && py >= 0 && px < W && py < H && wp[2] >= depthGrid[py * W + px] - 5) {
          propGrid[py * W + px] = arc > 0.88 ? C.steel[4] : C.steel[3];
        }
      }
    }
    for (let b = 0; b < 3; b++) {
      const ba = propAngle + (b * Math.PI * 2) / 3;
      for (let r = 3.2; r <= propR; r += 0.42) {
        const bladeHalfW = r < 12.5 ? 1.85 : 1.25 * (1 - (r - 12.5) / 7.0);
        for (let w = -bladeHalfW; w <= bladeHalfW; w += 0.42) {
          const mx = Math.cos(ba) * r - Math.sin(ba) * w;
          const mz = Math.sin(ba) * r + Math.cos(ba) * w;
          const wp = fwd([mx, 32.0, mz]);
          const persp = 1 + wp[2] * perspK;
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

  // Pass A: selective 1px dark outline (darkest on lower-right shadow side, ramp-dark on top-left lit side)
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

  // Pass B: palette-locked cel shading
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
      } else if (mat === 'p2_mouth_dark') {
        col = C.outline;
      } else if (mat === 'teeth') {
        col = lum > 0.22 ? C.cream[3] : C.cream[2];
      } else if (mat === 'spinner') {
        col = lum > 0.66 ? C.cream[3] : lum > 0.42 ? C.steel[4] : lum > 0.22 ? C.steel[3] : C.steel[1];
      } else if (mat === 'steel') {
        col = lum > 0.60 ? C.steel[4] : lum > 0.38 ? C.steel[3] : lum > 0.18 ? C.steel[2] : C.steel[1];
      } else if (mat === 'dark_steel') {
        col = lum > 0.52 ? C.steel[2] : lum > 0.22 ? C.steel[1] : C.steel[0];
      } else if (mat === 'canopy') {
        col = lum > 0.70 ? C.glass[3] : lum > 0.40 ? C.glass[2] : lum > 0.18 ? C.glass[1] : C.glass[0];
      } else if (mat === 'cream') {
        col = lum > 0.58 ? C.cream[3] : lum > 0.28 ? C.cream[2] : C.cream[1];
      } else if (mat === 'red_seam') {
        col = C.red[1];
      } else if (mat === 'p2_seam') {
        col = C.p2Hull[1];
      } else if (mat === 'p2_cyan') {
        col = lum > 0.52 ? C.p2Cyan[3] : lum > 0.22 ? C.p2Cyan[2] : C.p2Cyan[1];
      } else if (mat === 'p2_hull') {
        const litEdge = matGrid[idx - 1] === null || matGrid[idx - W] === null;
        if (litEdge && lum > 0.45) col = C.p2Hull[4];
        else if (lum > 0.70) col = C.p2Hull[4];
        else if (lum > 0.44) col = C.p2Hull[3];
        else if (lum > 0.22) col = C.p2Hull[2];
        else col = C.p2Hull[1];
      } else {
        const litEdge = matGrid[idx - 1] === null || matGrid[idx - W] === null;
        if (litEdge && lum > 0.50) col = C.red[4];
        else if (lum > 0.80) col = C.red[4];
        else if (lum > 0.48) col = C.red[3];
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
    const persp = 1 + wp[2] * perspK;
    return [Math.round(cx + wp[0] * persp * scale), Math.round(cy - wp[1] * persp * scale)];
  };
  return {
    nose: proj([0, 38, 0]),
    chinNozzle: proj([0, 29, -8.0]),
    leftGun: proj([-15.0, 18.5, -0.8]),
    rightGun: proj([15.0, 18.5, -0.8]),
    portWingTip: proj([-42, 0, 0]),
    starboardWingTip: proj([42, 0, 0]),
  };
}

/**
 * Paint a 3-frame animated D10 white-hot gold/orange-to-crimson flamethrower stream
 * blasting diagonally from the Fire Shark's chin/wing nozzles down-left across the burning bay!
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
    const pulse = Math.sin(t * 18.0 - phase * 1.8) * (0.9 + t * 2.0);
    const r = 3.0 + Math.pow(t, 0.78) * 13.0 + pulse;
    const x0 = Math.max(1, Math.floor(cx - r - 2));
    const x1 = Math.min(W - 2, Math.ceil(cx + r + 2));
    const y0 = Math.max(1, Math.floor(cy - r - 2));
    const y1 = Math.min(H - 2, Math.ceil(cy + r + 2));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, y - cy) / r;
        if (d >= 1.0) continue;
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
    const bx = origin[0] + dx * t + px * side * (3.5 + t * 9.0);
    const by = origin[1] + dy * t + py * side * (3.5 + t * 9.0);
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

  for (let s = 0; s < 26; s++) {
    const t = 0.08 + h(s, 11) * 0.90;
    const spread = (h(s, 23) - 0.5) * (15 + t * 34);
    const sx = Math.round(origin[0] + dx * t + px * spread);
    const sy = Math.round(origin[1] + dy * t + py * spread);
    const c = s % 3 === 0 ? C.flame[6] : s % 3 === 1 ? C.flame[4] : C.red[3];
    put(sx, sy, c);
    if (s % 2 === 0) put(sx + 1, sy, c);
  }

  return { width: W, height: H, data };
}
