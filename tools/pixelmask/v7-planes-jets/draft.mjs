#!/usr/bin/env node
// p1 (v7-planes-jets): draft the `grid:` of each jet bank frame .pm from geometry.mjs.
//
//   node tools/pixelmask/v7-planes-jets/draft.mjs [wasp|lancer|shrike ...]
//
// The model is rolled about the fuselage axis (real roll, positive = right wing down), projected top-down with a
// mild horizontal perspective (the lower wing reads shorter), lit by the one key light (top-left, 45 deg up) with
// hard self-shadows marched through the height field, box-downsampled 4x4 -> 1 px by majority material, snapped to
// the material's ramp, given a lit rim on top/left edges and the selective #0b0d1a outline on the shadow side.
// Only the `grid:` block of an existing .pm is replaced: its header, legend, `patch:` and `overrides:` (the hand
// work) are kept, so hand fixes survive a redraft as long as the canvas does not change.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLANES, BANKS } from './geometry.mjs';
import { isMain } from '../../gfx/cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SS = 4; // subsamples per px
const G = 72; // logical working grid (origin in the middle)
const O = G / 2;
const D = 46; // perspective distance (px): the lower wing projects shorter
const Z_REF = 1.8; // wing-root height that projects at 1:1
const L = norm([-1, -1, Math.SQRT2]);
const H = norm([L[0], L[1], L[2] + 1]);

function norm(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function lerpProf(prof, y) {
  if (y <= prof[0][0]) return prof[0];
  for (let i = 1; i < prof.length; i++) {
    const a = prof[i - 1], b = prof[i];
    if (y <= b[0]) {
      const t = (y - a[0]) / (b[0] - a[0]);
      return [y, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
    }
  }
  return prof[prof.length - 1];
}

function pointInPoly(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
/** Distance to leading edges (outward normal facing forward) and trailing edges (facing aft). */
function edgeInfo(poly, x, y) {
  // orientation: signed area
  let area = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) area += (poly[j][0] - poly[i][0]) * (poly[j][1] + poly[i][1]);
  const ccw = area > 0;
  let lead = Infinity, trail = Infinity, tip = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    let nx = b[1] - a[1], ny = -(b[0] - a[0]);
    if (!ccw) { nx = -nx; ny = -ny; }
    const l = Math.hypot(nx, ny) || 1;
    nx /= l; ny /= l;
    const d = segDist(x, y, a[0], a[1], b[0], b[1]);
    if (ny < -0.3) lead = Math.min(lead, d);
    else if (ny > 0.3) trail = Math.min(trail, d);
    else if (nx > 0.3) tip = Math.min(tip, d);
  }
  return { lead, trail, tip };
}

/** Rasterise one plane at one roll angle into a subpixel buffer. */
function splat(plane, rollDeg) {
  const th = (rollDeg * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th);
  // shading normals turn by 60% of the roll: the lit/shaded side still swaps, but a hard bank never goes murky
  const cs = Math.cos(th * 0.6), ss = Math.sin(th * 0.6);
  const N = G * SS;
  const zb = new Float32Array(N * N).fill(-Infinity);
  const mat = new Array(N * N).fill(null);
  const nrm = new Array(N * N).fill(null);
  const put = (p, n, m) => {
    // roll about the y axis
    const xr = p[0] * c + p[2] * s, zr = -p[0] * s + p[2] * c;
    const persp = D / (D - (zr - Z_REF)); // level frame (z = Z_REF) projects 1:1
    const sx = xr * persp, sy = p[1];
    const ix = Math.floor((sx + O) * SS), iy = Math.floor((sy + O) * SS);
    if (ix < 0 || iy < 0 || ix >= N || iy >= N) return;
    const k = iy * N + ix;
    if (zr <= zb[k]) return;
    let nr = [n[0] * cs + n[2] * ss, n[1], -n[0] * ss + n[2] * cs];
    if (nr[2] < 0) nr = [-nr[0], -nr[1], -nr[2]]; // two-sided thin surfaces face the camera
    zb[k] = zr;
    mat[k] = m;
    nrm[k] = nr;
  };
  const step = 0.07;
  for (const part of plane.parts) {
    if (part.kind === 'body') {
      const prof = part.prof, x0 = part.x0 ?? 0, zs = part.z0shift ?? 0;
      const sides = x0 ? [-1, 1] : [1];
      for (let y = prof[0][0]; y <= prof[prof.length - 1][0]; y += step / 2) {
        const [, hw, hh, zc] = lerpProf(prof, y);
        const [, hw2] = lerpProf(prof, y + 0.25);
        const slope = (hw2 - hw) / 0.25;
        const nPhi = Math.max(24, Math.ceil((2 * Math.PI * Math.max(hw, hh)) / (step / 2)));
        for (let k = 0; k < nPhi; k++) {
          const phi = -Math.PI + (2 * Math.PI * k) / nPhi;
          const sp = Math.sin(phi), cp = Math.cos(phi);
          const n = norm([sp / Math.max(hw, 0.2), -slope / Math.max(hw, 0.2), cp / Math.max(hh, 0.2)]);
          for (const side of sides) {
            const m = part.mat(y, phi * side);
            put([side * x0 + hw * sp, y, zc + zs + hh * cp], [n[0], n[1], n[2]], m);
          }
        }
      }
    } else if (part.kind === 'wing') {
      const xs = part.poly.map((p) => p[0]), ys = part.poly.map((p) => p[1]);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      for (let y = minY; y <= maxY; y += step) {
        for (let x = minX; x <= maxX; x += step) {
          if (!pointInPoly(part.poly, x, y)) continue;
          const e = edgeInfo(part.poly, x, y);
          // cambered section: the leading strip faces forward (catches the key light), the trailing strip faces aft
          let ny = 0;
          if (e.lead < 1.1) ny = -0.55;
          else if (e.trail < 0.9) ny = 0.35;
          let nx = e.tip < 0.8 ? 0.35 : 0;
          for (const side of [-1, 1]) {
            const z = part.z0 + part.dihedral * x;
            const n = norm([nx * side - part.dihedral * side, ny, 1]);
            put([side * x, y, z], n, part.mat(x, y, e));
          }
        }
      }
    } else if (part.kind === 'fin') {
      const ys = part.poly.map((p) => p[0]), zs = part.poly.map((p) => p[1]);
      const minY = Math.min(...ys), maxY = Math.max(...ys), minZ = Math.min(...zs), maxZ = Math.max(...zs);
      const sides = part.x0 ? [-1, 1] : [1];
      for (let y = minY; y <= maxY; y += step / 2) {
        for (let z = minZ; z <= maxZ; z += step / 2) {
          if (!pointInPoly(part.poly, y, z)) continue;
          for (const side of sides) {
            const lean = Math.tan(part.cant) * (z - minZ);
            const x = side * (part.x0 + lean);
            const n = norm([Math.cos(part.cant) * -side || 1, 0, Math.sin(part.cant)]);
            put([x, y, z], n, part.mat(y, z));
          }
        }
      }
    }
  }
  return { zb, mat, nrm, N };
}

/** Lit value per subpixel with hard shadows marched through the height field. */
function shade(buf) {
  const { zb, mat, nrm, N } = buf;
  const lit = new Float32Array(N * N);
  const lxy = Math.hypot(L[0], L[1]);
  const dx = L[0] / lxy, dy = L[1] / lxy, dz = L[2] / lxy;
  for (let k = 0; k < N * N; k++) {
    if (!mat[k]) continue;
    const n = nrm[k];
    const iy = Math.floor(k / N), ix = k % N;
    let shadowed = false;
    for (let t = 1; t <= 14 * SS; t++) {
      const qx = Math.round(ix + dx * t), qy = Math.round(iy + dy * t);
      if (qx < 0 || qy < 0 || qx >= N || qy >= N) break;
      const h = zb[qy * N + qx];
      if (h > zb[k] + (dz * t) / SS + 0.35) { shadowed = true; break; }
    }
    const d = Math.max(0, dot(n, L));
    const sp = Math.pow(Math.max(0, dot(n, H)), 36) * 0.5;
    lit[k] = shadowed ? 0.12 + 0.12 * d : 0.1 + 0.636 * d + sp;
  }
  return lit;
}

// Colour budget (<= 16 per frame): livery 4 (the outline is the darkest step), glass 3, accent 3, metals 4 shared
// between rails/probes/nozzles/wasp bands, ivory 1.
const RAMPS = {
  body: { refs: (p) => [1, 1, 2, 3, 4].map((i) => `${p.livery}[${i}]`), cut: [0.2, 0.4, 0.665, 0.86] },
  accent: { refs: (p) => [1, 1, 2, 3].map((i) => `${p.accent}[${i}]`), cut: [0.28, 0.5, 0.74] },
  hot: { refs: (p) => [2, 3].map((i) => `${p.accent}[${i}]`), cut: [0.3] },
  glass: { refs: () => ['glass[0]', 'glass[0]', 'glass[2]', 'glass[3]'], cut: [0.4, 0.7, 0.86] },
  band: { refs: () => ['dark_metal[0]', 'dark_metal[1]'], cut: [0.5] },
  metal: { refs: () => ['dark_metal[0]', 'dark_metal[1]', 'steel[2]'], cut: [0.3, 0.62] },
  steel: { refs: () => ['dark_metal[1]', 'steel[2]', 'steel[4]'], cut: [0.35, 0.62] },
  ivory: { refs: () => ['livery_ivory[4]'], cut: [] },
};
const PRIORITY = { band: 3, glass: 3, hot: 3, accent: 2, metal: 2, steel: 2, ivory: 1, body: 0 };

function downsample(buf, lit) {
  const { mat, N } = buf;
  const out = [];
  for (let j = 0; j < G; j++) {
    const row = [];
    for (let i = 0; i < G; i++) {
      const counts = new Map();
      let cov = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const k = (j * SS + sy) * N + i * SS + sx;
        if (!mat[k]) continue;
        cov++;
        const e = counts.get(mat[k]) ?? { n: 0, v: 0 };
        e.n++;
        e.v += lit[k];
        counts.set(mat[k], e);
      }
      if (cov < 7) { row.push(null); continue; }
      let best = null;
      for (const [m, e] of counts) {
        const score = e.n + (PRIORITY[m] ?? 0) * 1.5;
        if (!best || score > best.score) best = { m, score, v: e.v / e.n };
      }
      row.push({ m: best.m, v: best.v });
    }
    out.push(row);
  }
  return out;
}

function quantise(px, plane) {
  const r = RAMPS[px.m];
  let idx = 0;
  while (idx < r.cut.length && px.v >= r.cut[idx]) idx++;
  return { m: px.m, idx, refs: r.refs(plane) };
}

function finish(grid, plane) {
  const h = grid.length, w = grid[0].length;
  const q = grid.map((row) => row.map((p) => (p ? quantise(p, plane) : null)));
  const op = (x, y) => x >= 0 && y >= 0 && x < w && y < h && q[y][x] !== null;
  // lit rim: pixels open to the top/left (and not to the bottom/right) step up one tone on livery/accent
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = q[y][x];
    if (!p || (p.m !== 'body' && p.m !== 'accent')) continue;
    const litSide = !op(x - 1, y) || !op(x, y - 1);
    const shSide = !op(x + 1, y) || !op(x, y + 1);
    if (litSide && !shSide) p.idx = Math.min(p.refs.length - 1, p.idx + 1);
  }
  const cells = q.map((row) => row.map((p) => (p ? p.refs[p.idx] : null)));
  // selective outline on the shadow side: grow 1 px right / down
  const out = cells.map((row) => row.slice());
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (cells[y][x]) continue;
    const l = x > 0 && cells[y][x - 1], t = y > 0 && cells[y - 1][x], tl = x > 0 && y > 0 && cells[y - 1][x - 1];
    if (l || t || tl) out[y][x] = 'shared.outline';
  }
  return out;
}

const LEGEND = (plane) => [
  ['k', 'shared.outline'],
  ...[0, 1, 2, 3, 4].map((i) => [String(i), `${plane.livery}[${i}]`]),
  ...['a', 'b', 'c', 'd'].map((ch, i) => [ch, `${plane.accent}[${i}]`]),
  ...['g', 'h', 'i', 'j'].map((ch, i) => [ch, `glass[${i}]`]),
  ...['m', 'n', 'o', 'p'].map((ch, i) => [ch, `dark_metal[${i}]`]),
  ...['s', 't', 'u', 'v'].map((ch, i) => [ch, `steel[${i + 1}]`]),
  ...['w', 'x', 'y'].map((ch, i) => [ch, `livery_ivory[${i + 2}]`]),
];

function writePm(path, id, plane, bank, grid, anchor) {
  const legend = LEGEND(plane);
  const charOf = new Map(legend.map(([ch, ref]) => [ref, ch]));
  const rows = grid.map((row) => '  ' + row.map((ref) => (ref ? charOf.get(ref) : '.')).join(''));
  if (existsSync(path)) {
    const lines = readFileSync(path, 'utf8').split('\n');
    const gi = lines.findIndex((l) => l.trim() === 'grid:');
    let end = gi + 1;
    while (end < lines.length && (lines[end].startsWith('  ') || lines[end].trim() === '') && !/^\s*(patch:|overrides:)/.test(lines[end])) end++;
    // keep a trailing blank line before the next section
    const next = lines.slice(end);
    const head = lines.slice(0, gi + 1).map((l) => (l.startsWith('anchor:') ? `anchor: ${anchor[0]}, ${anchor[1]}` : l));
    writeFileSync(path, [...head, ...rows, '', ...next.filter((l, i) => !(i === 0 && l.trim() === ''))].join('\n'));
    return;
  }
  const text = [
    `id: ${id}`,
    'layer: L3_AirUnits',
    `anchor: ${anchor[0]}, ${anchor[1]}`,
    'silhouette: true',
    `tags: player, air, jet, ${plane.key}, p1, bank_${bank}`,
    `replaces: plane_${plane.legacy}_p1_${bank}`,
    '',
    `# ${plane.title}, bank ${bank} (roll ${BANKS[bank]} deg). Grid drafted by tools/pixelmask/v7-planes-jets/draft.mjs;`,
    '# hand fixes live in the patch:/overrides: blocks below and survive a redraft.',
    '',
    'legend:',
    '  . = transparent',
    ...legend.map(([ch, ref]) => `  ${ch} = ${ref}`),
    '',
    'grid:',
    ...rows,
    '',
    'overrides:',
    '',
  ].join('\n');
  writeFileSync(path, text);
}

const TITLES = {
  wasp: 'VX-5 Volt Wasp (wpn_seeker)',
  lancer: 'PL-7 Prism Lancer (wpn_beam)',
  shrike: 'FS-2 Cyan Shrike (wpn_spread)',
  chakram: 'KX-6 Cobalt Glaive (wpn_chakram)',
};

if (isMain(import.meta.url, { positionals: true })) {
  const only = new Set(process.argv.slice(2));
  const OUT = resolve(HERE, 'sprites');
  mkdirSync(OUT, { recursive: true });
  const attach = {};
  for (const def of Object.values(PLANES)) {
    if (only.size && !only.has(def.key)) continue;
    const plane = { ...def, livery: 'livery_red', title: TITLES[def.key] };
    const frames = {};
    for (const [bank, deg] of Object.entries(BANKS)) {
      const buf = splat(plane, deg);
      frames[bank] = finish(downsample(buf, shade(buf)), plane);
    }
    // common canvas across the five banks
    let x0 = G, y0 = G, x1 = -1, y1 = -1;
    for (const f of Object.values(frames)) for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) if (f[y][x]) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    const anchor = [O - x0, O - y0];
    attach[def.key] = {};
    for (const [bank, f] of Object.entries(frames)) {
      const crop = f.slice(y0, y1 + 1).map((r) => r.slice(x0, x1 + 1));
      const id = `v8s_jet_${def.key}_p1_${bank}`;
      writePm(resolve(OUT, `${id}.pm`), id, plane, bank, crop, anchor);
      // nozzle attach points after roll + perspective (logical px from the anchor)
      const th = (BANKS[bank] * Math.PI) / 180;
      attach[def.key][bank] = def.nozzles.map(([nx, ny]) => {
        const z = 1.7;
        const xr = nx * Math.cos(th) + z * Math.sin(th), zr = -nx * Math.sin(th) + z * Math.cos(th);
        return [Number((xr * (D / (D - (zr - Z_REF)))).toFixed(1)), ny];
      });
    }
    console.log(`${def.key}: canvas ${x1 - x0 + 1}x${y1 - y0 + 1} anchor ${anchor}`);
  }
  console.log(JSON.stringify(attach));
}
