// Woven sea for every stage (first made for Classic Stage 2, r1a): world-space weave patterns, the special-code lookup
// table, and the per-pixel coast pass (shallow shelf, scalloped lapping foam with a dark under-line, wet sand, deep
// patches and reef shoals) applied to the whole-stage code raster before it is cut back into 16 x 16 tiles.
// Everything is written in sea *roles*; `createSea(style)` binds them to a stage's tone ramp (palette codes), so the
// same weave serves a harbour navy, a tropical turquoise or an arctic slate sea.
import { FOAM_STEPS, SEA_FOAM, SEA_FRAMES, SEA_LAP, SEA_ZONE, SEA_ZONES, SPECIAL_BASE, SPECIAL_COUNT } from '../../../src/render/terrain/stageTiles/geometry.ts';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng } from '../../gfx/png.mjs';
import { hash, valueNoise } from './lattice.mjs';

export const PAT = 48;
export const VARIANTS = 4;
/** Sea roles, dark to light: shadow, deep weave D0-D3, crest tick D4, glint D5, shelf H0-H2, foam edge F0, foam core F1. */
export const SEA_ROLES = ['SH', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'H0', 'H1', 'H2', 'F0', 'F1'];
const Z = (zone) => SPECIAL_BASE + zone;
export const CODE = {
  DEEP: Z(SEA_ZONE.DEEP), DARK: Z(SEA_ZONE.DARK), SHELF: Z(SEA_ZONE.SHELF), DEEP_SH: Z(SEA_ZONE.DEEP_SH),
  SHELF_SH: Z(SEA_ZONE.SHELF_SH), REEF: Z(SEA_ZONE.REEF), FOAM: SEA_FOAM, LAP: SEA_LAP,
};
/** Roles bound to a ramp of 12 codes in SEA_ROLES order (the default layout of a palette's `sea` sub-palette). */
export const rolesFromRamp = (ramp) => Object.fromEntries(SEA_ROLES.map((r, i) => [r, ramp[i]]));

const mod = (a, n) => ((a % n) + n) % n;

// ── 1. Weave patterns ──────────────────────────────────────────────────────────────────────────────────────────────
// Candidate A (coded woven diagonal): steep "\" strands on a sheared lattice (a = x - floor(y / 2), 6 px columns).
// Each column carries a lit 2 px dash 6-7 rows long with a dark trough beside it (lower-right), and the next column's
// dash is offset half a 12-row period, so dark and lit dashes interlock like a basket weave. Every term depends on
// (column mod 4, dash mod 2), so the pattern repeats exactly every 48 px; the 4 variants differ only in which dashes
// carry a 2 px crest tick (D4, rarely D5), placed away from the block edge.
// Frames: crest ticks slide 0,1,2,1 px down their dash (a slow ping-pong drift); nothing else moves, so no shimmer.
export function weaveA(x, y, f, variant) {
  const a = x - Math.floor(y / 2);
  const c = Math.floor(a / 6);
  const u = mod(a, 6);
  const yy = y + c * 6;
  const v = mod(yy, 12);
  const d = Math.floor(yy / 12);
  const cls = mod(c, 4) * 2 + mod(d, 2);
  const len = 6 + (hash(cls, 0, 31) < 0.5 ? 1 : 0);
  const v2 = (v + 6) % 12;
  if (u <= 1) {
    if (v < len) {
      const tick = variant >= 0 && hash(cls, variant, 37) < 0.4 && x >= 2 && x < PAT - 2 && y >= 2 && y < PAT - 3;
      const head = [0, 1, 2, 1][f] + 1;
      if (tick && v === head) return u === 0 && hash(cls, variant, 39) < 0.2 ? 'D5' : 'D4';
      if (tick && v === head + 1 && u === 0) return 'D4';
      return v < 3 ? 'D3' : v < len - 1 && u === 0 ? 'D3' : 'D2';
    }
    return u === 0 ? 'D1' : 'D2';
  }
  if (u === 2) return v <= len ? 'D0' : 'D1';
  if (u === 3) return v2 < len ? 'D0' : 'D2';
  if (u === 4) return v2 < len ? 'D1' : 'D2';
  return v2 < len ? 'D0' : 'D1';
}

const shelfOf = (deep) => (x, y, f, variant) => {
  const c = deep(x, y, f, variant);
  if (c === 'D4' || c === 'D5') return hash(x >> 3, y >> 3, 43 + variant) < 0.5 ? 'H2' : 'H1';
  return { D0: 'D3', D1: 'H0', D2: 'H0', D3: 'H1' }[c];
};
const shelfA = shelfOf(weaveA);

export const DARKER = { D0: 'SH', D1: 'D0', D2: 'D1', D3: 'D2', D4: 'D3' };
const SHADE = { SH: 'SH', D0: 'SH', D1: 'SH', D2: 'D0', D3: 'D1', D4: 'D2', D5: 'D3', H0: 'D2', H1: 'D3', H2: 'D3' };
const REEF = { D3: 'H0', H0: 'H1', H1: 'H2', H2: 'F0' };

// ── Candidate B: PixelLab weave texture (r1a_sea_weave_v1/raw_0, cleaned) ──────────────────────────────────────────
// Border cropped, made exactly 48-periodic by min-cut quilting of the 12 px overlap (columns, then rows), then locked
// to the deep roles by value rank so the tone distribution matches the weave target (dark-heavy, few crests).
const RAW = resolve(dirname(fileURLToPath(import.meta.url)), '../../../agents/graphics-review/phase1/p1c/raw');
const ROLES_BY_VALUE = ['D0', 'D1', 'D2', 'D3', 'D4', 'D5'];
const RANK_SHARE = [0.27, 0.3, 0.21, 0.15, 0.065, 0.005];
const lum = (d, o) => 0.3 * d[o] + 0.59 * d[o + 1] + 0.11 * d[o + 2];
function quilt48(src, n) {
  // src: n x n luminance grid (n >= 48 + 12); returns a 48 x 48 grid that wraps seamlessly
  const OV = n - 48;
  const at = (g, w, x, y) => g[y * w + x];
  const cut = (get, len) => {
    // minimum-error vertical path through an OV-wide overlap: cost(x, y) = |A - B|
    const cost = (x, y) => Math.abs(get(x, y, 0) - get(x, y, 1)) + 0.5 * Math.max(get(x, y, 0), get(x, y, 1));
    const E = Array.from({ length: len }, () => new Float64Array(OV));
    const B = Array.from({ length: len }, () => new Int8Array(OV));
    for (let x = 0; x < OV; x++) E[0][x] = cost(x, 0);
    for (let y = 1; y < len; y++) for (let x = 0; x < OV; x++) {
      let best = Infinity, bd = 0;
      for (const d of [-1, 0, 1]) { const xx = x + d; if (xx >= 0 && xx < OV && E[y - 1][xx] < best) { best = E[y - 1][xx]; bd = d; } }
      E[y][x] = best + cost(x, y); B[y][x] = bd;
    }
    const path = new Int16Array(len);
    let x = 0;
    for (let k = 1; k < OV; k++) if (E[len - 1][k] < E[len - 1][x]) x = k;
    for (let y = len - 1; y >= 0; y--) { path[y] = x; x += B[y][x]; }
    return path;
  };
  // columns: output x in [0, OV) takes src x + 48 left of the cut, src x right of it
  const colCut = cut((x, y, k) => at(src, n, k ? x + 48 : x, y), n);
  const midW = 48;
  const mid = new Float64Array(midW * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < midW; x++) mid[y * midW + x] = x < colCut[y] ? at(src, n, x + 48, y) : at(src, n, x, y);
  const rowCut = cut((x, y, k) => at(mid, midW, y, k ? x + 48 : x), midW); // transposed: x = row offset, y = column
  const out = new Float64Array(48 * 48);
  for (let x = 0; x < 48; x++) for (let y = 0; y < 48; y++) out[y * 48 + x] = y < rowCut[x] ? at(mid, midW, x, y + 48) : at(mid, midW, x, y);
  return out;
}
function rankRoles(g) {
  const idx = Array.from(g.keys()).sort((a, b) => g[a] - g[b] || a - b);
  const out = new Array(g.length);
  let k = 0, acc = 0;
  idx.forEach((p, i) => { while (k < RANK_SHARE.length - 1 && i >= (acc + RANK_SHARE[k]) * g.length) { acc += RANK_SHARE[k]; k++; } out[p] = ROLES_BY_VALUE[k]; });
  return out;
}
let texB = null;
function textureB() {
  if (texB) return texB;
  const f = join(RAW, 'r1a_sea_weave_v1/raw_0.png');
  if (!existsSync(f)) throw new Error(`candidate B needs the cached PixelLab texture ${f} (node tools/artgen/run_r1a_sea.mjs)`);
  const img = readPng(f);
  const n = 60, off = 2; // drop the 1-2 px frame PixelLab draws round the image
  const g = new Float64Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) g[y * n + x] = lum(img.data, ((y + off) * img.width + x + off) * 4);
  texB = rankRoles(quilt48(g, n));
  return texB;
}
/** Crest pixels (D4/D5) drift [0,1,1,0] px along the strokes (up-right); vacated pixels take D3. */
function weaveB(x, y, f, variant) {
  const t = textureB();
  const get = (xx, yy) => t[mod(yy, 48) * 48 + mod(xx, 48)];
  const s = [0, 1, 1, 0][f];
  const here = get(x, y);
  const from = get(x - s, y + s);
  const crest = (c) => c === 'D4' || c === 'D5';
  // variants: drop a hashed third of the crest clusters (interior only) so blocks differ
  const keep = (xx, yy) => variant === 0 || x < 3 || x > 44 || y < 3 || y > 44 || hash(mod(xx, 48) >> 2, mod(yy, 48) >> 2, 90 + variant) > 0.33;
  if (crest(from) && keep(x - s, y + s)) return from;
  if (crest(here)) return 'D3';
  return here;
}

// ── Candidate C: hybrid, coded weave A with PixelLab crest slivers (r1a_crest_shapes_v1) as the crest marks ──────────
let slivers = null;
function crestSlivers() {
  if (slivers) return slivers;
  // Cached only once complete: a throw half-way must not leave a short list for the next call.
  const found = [];
  for (let i = 0; i < 16 && found.length < 24; i++) {
    const f = join(RAW, `r1a_crest_shapes_v1/raw_${i}.png`);
    if (!existsSync(f)) throw new Error(`candidate C needs ${f}`);
    const img = readPng(f);
    const W = img.width, H = img.height;
    const light = (x, y) => x >= 2 && y >= 2 && x < W - 2 && y < H - 2 && lum(img.data, (y * W + x) * 4) > 150;
    const seen = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (seen[y * W + x] || !light(x, y)) continue;
      const comp = [];
      const st = [[x, y]];
      seen[y * W + x] = 1;
      while (st.length) {
        const [cx, cy] = st.pop();
        comp.push([cx, cy, lum(img.data, (cy * W + cx) * 4)]);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const nx = cx + dx, ny = cy + dy;
          if (nx >= 0 && ny >= 0 && nx < W && ny < H && !seen[ny * W + nx] && light(nx, ny)) { seen[ny * W + nx] = 1; st.push([nx, ny]); }
        }
      }
      if (comp.length < 3 || comp.length > 4) continue;
      const x0 = Math.min(...comp.map((c) => c[0])), y0 = Math.min(...comp.map((c) => c[1]));
      if (Math.max(...comp.map((c) => c[0])) - x0 > 5 || Math.max(...comp.map((c) => c[1])) - y0 > 3) continue;
      const top = Math.max(...comp.map((c) => c[2]));
      found.push(comp.map(([cx, cy]) => [cx - x0, cy - y0, 'D4']));
      if (found.length >= 24) break;
    }
  }
  if (found.length < 8) throw new Error('too few crest slivers');
  slivers = found;
  return slivers;
}
/** Per variant: crest slivers on a jittered 12 px lattice (about half the cells), drifting [0,1,1,0] px down-right. */
function weaveC(x, y, f, variant) {
  const base = weaveA(x, y, f, -1);
  const sl = crestSlivers();
  const s = [0, 1, 1, 0][f];
  const cx = Math.floor(x / 12), cy = Math.floor(y / 12);
  for (let oy = -1; oy <= 0; oy++) for (let ox = -1; ox <= 0; ox++) {
    const gx = cx + ox, gy = cy + oy;
    if (gx < 0 || gy < 0 || hash(gx, gy, 120 + variant) > 0.3) continue;
    const shape = sl[Math.floor(hash(gx, gy, 130 + variant) * sl.length)];
    const px = gx * 12 + 3 + Math.floor(hash(gx, gy, 140 + variant) * 5) + s;
    const py = gy * 12 + 3 + Math.floor(hash(gx, gy, 150 + variant) * 6) + s;
    for (const [dx, dy, r] of shape) if (px + dx === x && py + dy === y && x < 46 && y < 46) return r;
  }
  return base;
}

// t3: Option-gated viscous molten slag flow ('molten' candidate): thick dark basalt crust islands drifting on a deep
// crimson-red molten body with thin pulsing orange/amber/gold fissure veins. Strictly 48-periodic (integer harmonics
// only) with strong interior-only per-variant crust diversity so consecutive 48 px blocks vary organically with zero seams.
function weaveMolten(x, y, f, variant) {
  const TAU = Math.PI * 2;
  const ax = (x / PAT) * TAU;
  const ay = (y / PAT) * TAU;
  const phi = (f / 4) * TAU;
  // Interior envelope: 0 along 48 px block borders (guarantees 100% seamless block stitching), 1 inside
  const bx = Math.sin((x / PAT) * Math.PI);
  const by = Math.sin((y / PAT) * Math.PI);
  const inner = bx * by;
  const vShift = variant * 1.5707963;
  // Exact 48-periodic domain warp (integer harmonics only!)
  const wx = ax + 0.56 * Math.sin(ay + 0.35) + 0.26 * Math.cos(2 * ay - ax);
  const wy = ay + 0.44 * Math.sin(ax - 0.65) + 0.20 * Math.sin(2 * ax + ay);
  // Base crust plates + strong interior-only variant modulation so vertical slag rivers never look stamped
  const vMod =
    0.46 * inner * Math.sin(ax + ay + vShift * 1.3) +
    0.30 * inner * Math.cos(2 * ax - ay - vShift * 0.9) +
    0.18 * inner * Math.sin(2 * ay + vShift * 2.1);
  const crust =
    0.36 * Math.sin(wx + wy) +
    0.28 * Math.cos(2 * wx - wy + 0.85) +
    0.18 * Math.sin(wx + 2 * wy - 0.55) +
    0.14 * Math.cos(wx - 2 * wy + 1.4) +
    vMod;
  // Thin branching incandescent magma fissures cutting between cooled basalt crust islands
  const ridge = Math.abs(
    Math.sin(wx - wy + 0.45 * Math.cos(ay) + 0.65 * inner * Math.sin(vShift)) +
    0.34 * Math.cos(2 * ay + wx),
  );
  // Slow cyclic thermal pulse across the 4 frames (crust plates stay steady; hot veins breathe & creep slowly)
  const pulse = 0.08 * Math.sin(phi + wy - wx) + 0.06 * inner * Math.cos(phi - ax + vShift);
  const heat = crust + pulse;
  if (heat < -0.20) return 'D0';
  if (heat < 0.04) return 'D1';
  if (heat > 0.48 && ridge < 0.28 + 0.05 * Math.sin(phi + ax)) return 'D5';
  if (heat > 0.30 && ridge < 0.50) return 'D4';
  if (heat > 0.64) return 'D4';
  if (heat > 0.18) return 'D3';
  return 'D2';
}
function shelfMolten(x, y, f, variant) {
  const c = weaveMolten(x, y, f, variant);
  if (c === 'D5') return 'H2';
  if (c === 'D4') return 'H2';
  if (c === 'D3') return 'H1';
  if (c === 'D2') return 'H0';
  return c === 'D1' ? 'D2' : 'D1';
}
// end t3

// ── Painterly NB3 Ocean Weaves ('nb3_ocean', 'nb3_harbor', 'nb3_tropical', 'nb3_arctic') ──────────────────────────
// Reads committed 48x48 toroidal 6-level value-role PNGs from `assets/tiles/sources/nb3_sea_<kind>.png` (cached in
// memory, 100% offline deterministic). Guarantees:
//   - Border invariance: x in [0..2, 45..47] and y in [0..2, 45..47] are identical across all 4 variants & 4 frames
//     so adjacent 48x48 world blocks stitch with ZERO seam and ZERO edge shimmer.
//   - Organic interior modulation across variants 0..3 so open seas never look stamped on a 48 px grid.
//   - Calm 4-frame ping-pong crest drift ([0, 1, 2, 1]) + soft D3 swell undulation staying <= 5% pixel diff/frame.
const NB3_SEA_SOURCES = resolve(dirname(fileURLToPath(import.meta.url)), '../../../assets/tiles/sources');
const NB3_SEA_LEVELS = [24, 64, 108, 152, 200, 244];
const NB3_SWELL_DIR = {
  ocean: [-1, 1],
  harbor: [1, 0],
  tropical: [1, 0],
  arctic: [-1, 1],
};
const nb3SeaCache = new Map();

function loadNb3SeaRoles(kind) {
  let cached = nb3SeaCache.get(kind);
  if (cached) return cached;
  const filePath = join(NB3_SEA_SOURCES, `nb3_sea_${kind}.png`);
  if (!existsSync(filePath)) {
    throw new Error(`NB3 ocean weave '${kind}' missing committed source ${filePath} (run tools/tilegen/stage/nb3_sea_build.mjs)`);
  }
  const img = readPng(filePath);
  if (img.width !== PAT || img.height !== PAT) {
    throw new Error(`NB3 ocean weave '${kind}' expected ${PAT}x${PAT}, got ${img.width}x${img.height}`);
  }
  const roles = new Array(PAT * PAT);
  for (let i = 0; i < PAT * PAT; i++) {
    const v = img.data[i * 4];
    let best = 0;
    let bestD = Infinity;
    for (let k = 0; k < NB3_SEA_LEVELS.length; k++) {
      const d = Math.abs(v - NB3_SEA_LEVELS[k]);
      if (d < bestD) { bestD = d; best = k; }
    }
    roles[i] = ROLES_BY_VALUE[best];
  }
  nb3SeaCache.set(kind, roles);
  return roles;
}

function makeNb3Weave(kind) {
  const [dx, dy] = NB3_SWELL_DIR[kind] ?? [1, 0];
  const isCrest = (r) => r === 'D4' || r === 'D5';

  const baseAt = (t, x, y, variant) => {
    const wx = mod(x, PAT);
    const wy = mod(y, PAT);
    let r = t[wy * PAT + wx];
    // Strict 3 px border invariance across all 4 variants -> zero 48 px block seams!
    // Demote any border D5 glint to D4 so bright glints vary organically inside blocks without a 48 px rhythm.
    if (wx < 3 || wx >= PAT - 3 || wy < 3 || wy >= PAT - 3) return r === 'D5' ? 'D4' : r;
    const cx = wx >> 2;
    const cy = wy >> 2;
    if (r === 'D5') {
      // Vary interior glint placement per variant so bright D5 flecks never repeat on a 48 px grid
      const keepThresh = variant === 0 ? 0.36 : 0.32;
      if (hash(cx, cy, 191 + variant * 7) > keepThresh) return 'D4';
    } else if (r === 'D4') {
      if (variant > 0 && hash(cx, cy, 173 + variant * 11) < 0.28) return 'D3';
      if (variant > 0 && hash(cx, cy, 211 + variant * 13) < 0.06) {
        const adj = t[wy * PAT + mod(wx + 1, PAT)] === 'D4' || t[wy * PAT + mod(wx - 1, PAT)] === 'D4';
        if (adj && hash(wx, wy, 223 + variant) < 0.35) return 'D5';
      }
    } else if (variant > 0 && (r === 'D1' || r === 'D2')) {
      const mx = wx >> 3;
      const my = wy >> 3;
      if (hash(mx, my, 157 + variant * 5) < 0.14) {
        if (r === 'D2' && (variant & 1) === 1) return 'D1';
        if (r === 'D1' && (variant & 1) === 0) return 'D2';
      }
    }
    return r;
  };

  const deep = (x, y, f, variant) => {
    const t = loadNb3SeaRoles(kind);
    const wx = mod(x, PAT);
    const wy = mod(y, PAT);
    const here = baseAt(t, wx, wy, variant);
    // Keep 3 px border frame-steady so adjacent blocks and coast lines never shimmer
    if (wx < 3 || wx >= PAT - 3 || wy < 3 || wy >= PAT - 3) return here;

    const step = [0, 1, 2, 1][f & 3];
    const animCell = (ax, ay) => ax >= 4 && ax < PAT - 4 && ay >= 4 && ay < PAT - 4 && hash(ax >> 2, ay >> 2, 233) < 0.38;

    if (step > 0) {
      const sx = wx - step * dx;
      const sy = wy - step * dy;
      if (sx >= 4 && sx < PAT - 4 && sy >= 4 && sy < PAT - 4 && animCell(sx, sy)) {
        const from = baseAt(t, sx, sy, variant);
        if (isCrest(from)) return from;
      }
      if (isCrest(here) && animCell(wx, wy)) return 'D3';
    }

    // Gentle soft D3 swell shoulder breathing on frames 1..2 (~1% pixel change, calm rolling feel)
    if ((f === 1 || f === 2) && here === 'D2' && wx >= 4 && wx < PAT - 4 && wy >= 4 && wy < PAT - 4) {
      if (hash(wx >> 3, wy >> 3, 251) < 0.16 && baseAt(t, wx - dx, wy - dy, variant) === 'D3') {
        return 'D3';
      }
    }
    return here;
  };

  const shelf = (x, y, f, variant) => {
    const c = deep(x, y, f, variant);
    const wx = mod(x, PAT);
    const wy = mod(y, PAT);
    const border = wx < 3 || wx >= PAT - 3 || wy < 3 || wy >= PAT - 3;
    if (c === 'D4' || c === 'D5') return hash(wx >> 3, wy >> 3, 43 + (border ? 0 : variant)) < 0.5 ? 'H2' : 'H1';
    return { D0: 'D3', D1: 'H0', D2: 'H0', D3: 'H1' }[c];
  };

  return { deep, shelf };
}

export const CANDIDATES = {
  A: { deep: weaveA, shelf: shelfA },
  B: { deep: weaveB, shelf: shelfOf(weaveB) },
  C: { deep: weaveC, shelf: shelfOf(weaveC) },
  // t3: option-gated molten slag flow candidate
  molten: { deep: weaveMolten, shelf: shelfMolten },
  // end t3
  nb3_ocean: makeNb3Weave('ocean'),
  nb3_harbor: makeNb3Weave('harbor'),
  nb3_tropical: makeNb3Weave('tropical'),
  nb3_arctic: makeNb3Weave('arctic'),
};

/**
 * zone × variant × frame × PAT × PAT palette codes (`roles`: sea role -> palette code). `zones` (optional, a stage's
 * sea layers, e.g. seaLagoon.mjs): { [zone index]: (x, y, f, variant) -> role } replacing that zone's motif.
 */
export function buildPatterns(roles, candidate = 'A', zones = null) {
  const { deep, shelf } = CANDIDATES[candidate];
  const out = new Uint8Array(SEA_ZONES * VARIANTS * SEA_FRAMES * PAT * PAT);
  const zoneFn = [
    (x, y, f, v) => deep(x, y, f, v),
    (x, y, f, v) => DARKER[deep(x, y, f, v)] ?? deep(x, y, f, v),
    (x, y, f, v) => shelf(x, y, f, v),
    (x, y, f, v) => SHADE[deep(x, y, f, v)],
    (x, y, f, v) => SHADE[shelf(x, y, f, v)],
    (x, y, f, v) => REEF[shelf(x, y, f, v)] ?? shelf(x, y, f, v),
    (x, y) => (((x + y) & 1) === 0 ? 'F0' : 'H1'),
    (x, y) => ((x & 1) === 0 && ((x >> 1) + y) % 2 === 0 ? 'F0' : 'H1'),
  ];
  if (zones) for (const [z, fn] of Object.entries(zones)) zoneFn[Number(z)] = fn;
  for (let z = 0; z < SEA_ZONES; z++) for (let v = 0; v < VARIANTS; v++) for (let f = 0; f < SEA_FRAMES; f++) {
    const o = ((z * VARIANTS + v) * SEA_FRAMES + f) * PAT * PAT;
    for (let y = 0; y < PAT; y++) for (let x = 0; x < PAT; x++) {
      const code = roles[zoneFn[z](x, y, f, v)];
      if (!code) throw new Error(`pattern zone ${z} has no sea role at ${x},${y}`);
      out[o + y * PAT + x] = code;
    }
  }
  return out;
}

/**
 * Lap level L per frame. Foam reach codes: e < L - 1 foam core, e = L - 1 soft foam, e = L and L + 1 dithered foam
 * edge (1/2 then 1/4 foam), e = L + 2 the dark under-line, beyond that the shelf: a 2-4 px band lapping 2 px.
 */
export const LAP_LEVEL = [1, 2, 3, 2];
export function buildLut(SEA, lapLevel = LAP_LEVEL, underline = SEA.D3) {
  const lut = new Int16Array(SPECIAL_COUNT * 4);
  for (let z = 0; z < SEA_ZONES; z++) for (let f = 0; f < 4; f++) lut[z * 4 + f] = -z - 1;
  for (let e = 0; e < FOAM_STEPS; e++) for (let f = 0; f < 4; f++) {
    const L = lapLevel[f];
    lut[(SEA_FOAM - SPECIAL_BASE + e) * 4 + f] = e < L - 1 ? SEA.F1 : e === L - 1 ? SEA.F0 : e === L || e === L + 1 ? -SEA_ZONE.FOAM_EDGE - 1 - (e - L) : e === L + 2 ? underline : -SEA_ZONE.SHELF - 1;
  }
  [SEA.D4, SEA.F0, SEA.D4, SEA.D3].forEach((c, f) => { lut[(SEA_LAP - SPECIAL_BASE) * 4 + f] = c; });
  return lut;
}

// ── 2. Distance transform (Felzenszwalb-Huttenlocher, squared Euclidean) ──────────────────────────────────────────
function edt1(f, n, d, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s;
    for (;;) {
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      if (s <= z[k]) { k--; if (k < 0) { k = 0; break; } } else break;
    }
    if (s <= z[k]) { v[0] = q; z[0] = -Infinity; z[1] = Infinity; k = 0; continue; }
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
}
/** Euclidean distance from every pixel to the nearest pixel with `src[p]` set (large where none). */
export function distanceField(src, W, H) {
  const INF = 1e9;
  const g = new Float64Array(W * H);
  const n = Math.max(W, H);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = src[y * W + x] ? 0 : INF;
    edt1(f, H, d, v, z);
    for (let y = 0; y < H; y++) g[y * W + x] = d[y];
  }
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = g[y * W + x];
    edt1(f, W, d, v, z);
    for (let x = 0; x < W; x++) out[y * W + x] = Math.sqrt(d[x]);
  }
  return out;
}

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (x, y) => (BAYER4[(mod(y, 4) << 2) | mod(x, 4)] + 0.5) / 16;

// ── 3. Coast pass ─────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * `codes`: W x H raster, row R = worldY + 8 (south first), column = composed px. Water pixels must hold a sea code
 * (CODE.DEEP for plain water; quay tiles may hold DEEP_SH / LAP). `quay`: 1 on land that is quay or paving (no beach,
 * no shelf against it). Rewrites water pixels to zone / foam codes and darkens wet sand. Returns stats.
 */
/**
 * Smooth the beach waterline (the Wang corner art leaves 45-degree stair steps): box-blur the clamped signed distance
 * to the other class (radius 3) and re-threshold. Only sand and water pixels may flip, never within 3 px of quay or
 * paving, never a `locked` pixel (semantic cell centres). New sand takes the sand body colour; the wet band follows.
 */
export function smoothCoast(sea, codes, quay, locked, W, H) {
  const { isSeaCode } = sea;
  const { isSand, fill } = sea.beach;
  const N = W * H;
  const water = new Uint8Array(N);
  for (let p = 0; p < N; p++) water[p] = isSeaCode(codes[p]) ? 1 : 0;
  const dLand = distanceField(water.map((v) => v ^ 1), W, H);
  const dWater = distanceField(water, W, H);
  const dQuay = distanceField(quay, W, H);
  const sd = new Float32Array(N);
  for (let p = 0; p < N; p++) sd[p] = water[p] ? Math.min(dLand[p], 6) : -Math.min(dWater[p], 6);
  const R = 3;
  const tmp = new Float32Array(N), bl = new Float32Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0, n = 0;
    for (let k = -R; k <= R; k++) { const xx = x + k; if (xx >= 0 && xx < W) { a += sd[y * W + xx]; n++; } }
    tmp[y * W + x] = a / n;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0, n = 0;
    for (let k = -R; k <= R; k++) { const yy = y + k; if (yy >= 0 && yy < H) { a += tmp[yy * W + x]; n++; } }
    bl[y * W + x] = a / n;
  }
  let flips = 0;
  for (let p = 0; p < N; p++) {
    if (locked[p] || dQuay[p] <= 3 || Math.abs(sd[p]) > 4) continue;
    const want = bl[p] > 0 ? 1 : 0;
    if (want === water[p]) continue;
    const c = codes[p];
    if (want) {
      if (!isSand(c)) continue; // only sand (and its dark rim) becomes water
      codes[p] = CODE.DEEP;
    } else {
      if (c !== CODE.DEEP) continue;
      codes[p] = fill;
    }
    flips++;
  }
  return flips;
}

export const bayerAt = bayer;

export function paintSea(sea, codes, quay, W, H, opts = {}) {
  const { isSeaCode } = sea;
  const { isSand, wet: [wetNear, wetFar] } = sea.beach;
  const shelfMin = opts.shelfMin ?? 19, shelfSpan = opts.shelfSpan ?? 12, foamR = opts.foamR ?? 3.6;
  const N = W * H;
  const flips = opts.locked ? smoothCoast(sea, codes, quay, opts.locked, W, H) : 0;
  const water = new Uint8Array(N), beach = new Uint8Array(N), land = new Uint8Array(N);
  for (let p = 0; p < N; p++) {
    water[p] = isSeaCode(codes[p]) ? 1 : 0;
    land[p] = water[p] ^ 1;
    beach[p] = land[p] && !quay[p] ? 1 : 0;
  }
  const dBeach = distanceField(beach, W, H);
  const dLand = distanceField(land, W, H);
  const dWater = distanceField(water, W, H);
  // scallop anchors: one coast pixel per 6 x 6 cell (the lowest hash), jittered by the cell grid
  const anchor = new Uint8Array(N);
  const CELL = 9;
  for (let cy = 0; cy < H; cy += CELL) for (let cx = 0; cx < W; cx += CELL) {
    let best = -1, bh = 2;
    for (let y = cy; y < Math.min(H, cy + CELL); y++) for (let x = cx; x < Math.min(W, cx + CELL); x++) {
      const p = y * W + x;
      if (!water[p] || dBeach[p] > 1.01) continue;
      const h = hash(x, y, 77);
      if (h < bh) { bh = h; best = p; }
    }
    if (best >= 0) anchor[best] = 1;
  }
  const dAnchor = distanceField(anchor, W, H);
  // beach area in an 81 x 81 window: small islands get a proportionally narrower shelf (no round lagoon discs)
  const area = new Float32Array(N);
  {
    const B = 40, tmp = new Float32Array(N);
    for (let y = 0; y < H; y++) { let a = 0; for (let x = -B; x < W + B; x++) { if (x + B < W && x + B >= 0) a += beach[y * W + x + B]; if (x - B - 1 >= 0 && x - B - 1 < W) a -= beach[y * W + x - B - 1]; if (x >= 0 && x < W) tmp[y * W + x] = a; } }
    for (let x = 0; x < W; x++) { let a = 0; for (let y = -B; y < H + B; y++) { if (y + B < H && y + B >= 0) a += tmp[(y + B) * W + x]; if (y - B - 1 >= 0 && y - B - 1 < H) a -= tmp[(y - B - 1) * W + x]; if (y >= 0 && y < H) area[y * W + x] = a; } }
  }
  // large-scale interest in long open stretches: darker deep patches and lighter reef shoals (60-150 px), as binary
  // masks whose edges are dithered only within ~1.5 px (distance fields), so they read as shapes, not haze
  const darkM = new Uint8Array(N), reefM = new Uint8Array(N);
  const seamMargin = opts.seamMargin ?? 0; // b1: core chunks suppress open-water blobs across join seams (0 = Classic unchanged)
  for (let R = 0; R < H; R++) for (let x = 0; x < W; x++) {
    const p = R * W + x, wy = R - 8;
    if (!water[p] || dLand[p] < 30 || (seamMargin > 0 && (R < seamMargin || R >= H - seamMargin))) continue;
    const fade = Math.min(1, (dLand[p] - 30) / 18);
    const nd = valueNoise(x, wy, 64, 61) * 0.75 + valueNoise(x, wy, 23, 62) * 0.25;
    const nr = valueNoise(x + 500, wy, 80, 63) * 0.8 + valueNoise(x, wy, 21, 64) * 0.2;
    if (nd * fade > (opts.darkT ?? 0.67)) darkM[p] = 1;
    else if ((1 - nr) * fade > (opts.reefT ?? 0.8)) reefM[p] = 1;
  }
  // keep only big shapes (small blobs read as puddles): drop components under `min` px
  const dropSmall = (m, min) => {
    const seen = new Uint8Array(N);
    const stack = [];
    for (let p0 = 0; p0 < N; p0++) {
      if (!m[p0] || seen[p0]) continue;
      const comp = [];
      stack.push(p0); seen[p0] = 1;
      while (stack.length) {
        const q = stack.pop(); comp.push(q);
        const x = q % W;
        for (const n of [q - W, q + W, x > 0 ? q - 1 : -1, x < W - 1 ? q + 1 : -1]) if (n >= 0 && n < N && m[n] && !seen[n]) { seen[n] = 1; stack.push(n); }
      }
      if (comp.length < min) for (const q of comp) m[q] = 0;
    }
  };
  dropSmall(darkM, 2400);
  dropSmall(reefM, 1600);
  const inv = (m) => m.map((v) => v ^ 1);
  const darkIn = distanceField(inv(darkM), W, H), darkOut = distanceField(darkM, W, H);
  const reefIn = distanceField(inv(reefM), W, H), reefOut = distanceField(reefM, W, H);
  /** signed distance (negative inside) -> in/out with a 3 px ordered-dither band */
  const inside = (m, din, dout, p, x, wy) => {
    const q = m[p] ? 0.5 - din[p] : dout[p] - 0.5;
    return q < -1.5 ? true : q > 1.5 ? false : bayer(x, wy) < (1.5 - q) / 3;
  };
  const stats = { flips, shelf: 0, deep: 0, dark: 0, reef: 0, foam: 0, wet: 0 };
  for (let R = 0; R < H; R++) {
    const wy = R - 8;
    for (let x = 0; x < W; x++) {
      const p = R * W + x;
      if (!water[p]) {
        // wet sand: one or two px of darker sand along the waterline (beach only)
        if (beach[p] && dWater[p] <= 3.2) {
          const c = codes[p];
          if (isSand(c)) { codes[p] = dWater[p] <= 1.5 ? wetNear : wetFar; stats.wet++; }
        }
        continue;
      }
      const c0 = codes[p];
      const shelfW = (shelfMin + shelfSpan * valueNoise(x, wy, 36, 51)) * Math.max(0.4, Math.min(1, area[p] / 750));
      const q = dBeach[p] - shelfW;
      const shelf = q < -1 ? true : q > 1 ? false : bayer(x, wy) < (1 - q) / 2;
      if (c0 === CODE.DEEP_SH) { codes[p] = shelf ? CODE.SHELF_SH : CODE.DEEP_SH; continue; }
      if (c0 === CODE.LAP) continue;
      const fd = Math.min(dBeach[p] - 1, dAnchor[p] - foamR);
      if (fd < FOAM_STEPS) { codes[p] = CODE.FOAM + Math.max(0, Math.floor(fd)); stats.foam++; continue; }
      if (shelf) { codes[p] = CODE.SHELF; stats.shelf++; continue; }
      let code = CODE.DEEP;
      if (inside(darkM, darkIn, darkOut, p, x, wy)) { code = CODE.DARK; stats.dark++; }
      else if (inside(reefM, reefIn, reefOut, p, x, wy)) { code = CODE.REEF; stats.reef++; }
      if (code === CODE.DEEP) stats.deep++;
      codes[p] = code;
    }
  }
  return stats;
}

// ── 4. Per-stage binding ──────────────────────────────────────────────────────────────────────────────────────────
/**
 * Bind the sea to a stage. `style` (a config's `water`):
 *   roles      sea role -> palette code (`rolesFromRamp(P.ramps.sea)` for a 12-colour ramp in SEA_ROLES order);
 *              the tone ramp is the stage's: dark saturated weave D0-D3, crest D4, glint D5, shelf H0-H2, foam F0-F1
 *   waterCodes [lo, hi] palette codes that are water (default: the roles' range; keep the sea ramp contiguous)
 *   weave      'A' coded basket weave (default); 'B' / 'C' are the Stage 2 PixelLab trials (cached raws needed)
 *   beach      { isSand(code), fill (code for new sand), wet: [near, far] } - sand that may flip to water / get wet
 *   coast      paintSea options: shelfMin 19, shelfSpan 12 (shelf width px), foamR 3.6, darkT 0.67, reefT 0.8
 *   lapLevel   foam lap level per frame (default [1, 2, 3, 2]); glint: three roles (default D4, D5, F1)
 *   layers     optional stage sea layers replacing parts of the above (Classic Stage 3: `lagoonLayers()` in
 *              seaLagoon.mjs): { zones (buildPatterns motif overrides), foamUnderline (role), paint(sea, codes, quay,
 *              W, H, opts) (coast pass) }. Absent: the Stage 2 sea, unchanged.
 */
export function createSea(style) {
  const roles = style.roles;
  for (const r of SEA_ROLES) if (!(roles[r] > 0)) throw new Error(`sea role ${r} has no palette code`);
  const vals = Object.values(roles);
  const [lo, hi] = style.waterCodes ?? [Math.min(...vals), Math.max(...vals)];
  const isSeaCode = (c) => (c >= lo && c <= hi) || (c >= SPECIAL_BASE && c < SPECIAL_BASE + SPECIAL_COUNT);
  const sea = {
    style, roles, CODE, isSeaCode, waterCodes: [lo, hi], beach: style.beach,
    glint: (style.glint ?? ['D4', 'D5', 'F1']).map((r) => roles[r]),
    patterns: (candidate = style.weave ?? 'A') => buildPatterns(roles, candidate, style.layers?.zones),
    lut: () => buildLut(roles, style.lapLevel ?? LAP_LEVEL, roles[style.layers?.foamUnderline ?? 'D3']),
    paint: (codes, quay, W, H, opts = {}) => (style.layers?.paint ?? paintSea)(sea, codes, quay, W, H, { ...style.coast, ...opts }),
  };
  return sea;
}
