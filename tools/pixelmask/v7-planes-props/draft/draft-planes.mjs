#!/usr/bin/env node
// p2 (Track S) plane drafting aid for the v7-planes-props pack (MK-I Fire Shark, HG-9 Torch Bulwark).
//
// A plane is described as a handful of 3D solids in body space (logical px; x right, y aft, z up, origin at the
// hitbox / sprite anchor). For every bank step the solids are rolled about the y axis (bp = roll right: the right
// wing drops), ray-marched top-down with a mild perspective (rising wing reads slightly longer), lit by the
// locked top-left key light, given in-sprite cast shadows, quantised to the palette ramps and outlined on the
// shadow side. The result only fills the `grid:` block of `../<id>.pm`; every hand correction (shark mouth,
// nozzles, bevels, markings, clean-up) lives in that file's `patch:` / `overrides:` blocks and survives a redraft.
// The .pm files, not this script, are the source of truth.
//   node tools/pixelmask/v7-planes-props/draft/draft-planes.mjs <flamer|flame> [--dump]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMain } from '../../../gfx/cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

if (isMain(import.meta.url)) { // body not indented, to keep blame on this one-off script
const key = process.argv[2];
const spec = (await import(pathToFileURL(resolve(HERE, `${key}.mjs`)).href)).default;
const OUT = resolve(HERE, '..');

const BANKS = { bm2: -2, bm1: -1, b0: 0, bp1: 1, bp2: 2 };
const LIGHT = norm([-1, -1, 1.35]);
const PERSP = spec.persp ?? 0.012;

function norm(v) {
  const l = Math.hypot(...v) || 1;
  return v.map((c) => c / l);
}
const lerp = (a, b, t) => a + (b - a) * t;
function smax(a, b, k) {
  if (k <= 0) return Math.max(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + (h * h * k) / 4;
}
/** Signed distance to a closed polygon (negative inside). */
function polySdf(pts, x, y) {
  let d = Infinity;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    const ex = xj - xi, ey = yj - yi;
    const t = Math.max(0, Math.min(1, ((x - xi) * ex + (y - yi) * ey) / (ex * ex + ey * ey || 1)));
    d = Math.min(d, Math.hypot(x - xi - ex * t, y - yi - ey * t));
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside ? -d : d;
}
function profileAt(profile, y) {
  if (y < profile[0][0] || y > profile[profile.length - 1][0]) return null;
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1], b = profile[i];
    if (y <= b[0]) {
      const t = (y - a[0]) / (b[0] - a[0] || 1);
      return a.map((v, k) => lerp(v, b[k], t));
    }
  }
  return profile[profile.length - 1];
}

/** Build implicit solids: f(x,y,z) < 0 inside. Mirrored solids are expanded into two. */
function buildSolids() {
  const out = [];
  for (const p of spec.solids) {
    const sides = p.mirror ? [1, -1] : [1];
    for (const m of sides) {
      let f;
      if (p.type === 'loft') {
        const xc = (p.xc ?? 0) * m;
        f = (x, y, z) => {
          const pr = profileAt(p.profile, y);
          if (!pr) return Math.min(Math.abs(y - p.profile[0][0]), Math.abs(y - p.profile[p.profile.length - 1][0])) + 0.01;
          const [, rx, rz, zc] = pr;
          const q = Math.hypot((x - xc) / rx, (z - zc) / rz);
          return (q - 1) * Math.min(rx, rz);
        };
      } else if (p.type === 'slab') {
        const poly = p.poly.map(([x, y]) => [x * m, y]);
        f = (x, y, z) => {
          const zm = p.z0 + (p.dihedral ?? 0) * Math.abs(x);
          return smax(Math.abs(z - zm) - p.thick / 2, polySdf(poly, x, y), p.round ?? 0.5);
        };
      } else if (p.type === 'fin') {
        const xc = (p.xc ?? 0) * m;
        f = (x, y, z) => smax(Math.abs(x - xc) - p.thick / 2, polySdf(p.poly, y, z), p.round ?? 0.4);
      } else throw new Error(`unknown solid ${p.type}`);
      out.push({ ...p, side: m, f });
    }
  }
  return out;
}
const solids = buildSolids();

function grad(s, x, y, z) {
  const e = 0.05;
  return norm([
    s.f(x + e, y, z) - s.f(x - e, y, z),
    s.f(x, y + e, z) - s.f(x, y - e, z),
    s.f(x, y, z + e) - s.f(x, y, z - e),
  ]);
}

function renderBank(bank) {
  const phi = ((spec.rollDeg?.[bank + 2] ?? [-55, -27, 0, 27, 55][bank + 2]) * Math.PI) / 180;
  const c = Math.cos(phi), sn = Math.sin(phi);
  const toBody = (xs, zs) => [xs * c - zs * sn, xs * sn + zs * c];
  // Lighting rolls by only part of the geometric roll (spec.lightRoll), so a banked plane shifts one ramp step
  // instead of going black / orange; the silhouette still rolls fully.
  const lphi = phi * (spec.lightRoll ?? 1);
  const lc = Math.cos(lphi), ls = Math.sin(lphi);
  const toScreenN = ([nx, ny, nz]) => [nx * lc + nz * ls, ny, -nx * ls + nz * lc];
  const toScreenP = (x, z) => [x * c + z * sn, -x * sn + z * c];
  const [W, H] = spec.canvas;
  const [ax, ay] = spec.anchor;
  const sceneF = (x, y, z, skip) => {
    let best = Infinity, who = null;
    for (const s of solids) {
      if (s === skip) continue;
      const v = s.f(x, y, z);
      if (v < best) { best = v; who = s; }
    }
    return [best, who];
  };
  /** Top-down march at screen (X, Y): first solid hit. */
  const cast = (X, Y) => {
    let prevZ = 30;
    for (let zs = 30; zs >= -30; zs -= 0.12) {
      const xs = X / (1 + PERSP * zs);
      const [xb, zb] = toBody(xs, zs);
      const [v, who] = sceneF(xb, Y, zb);
      if (v <= 0) {
        let lo = zs, hi = prevZ;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) / 2;
          const [xm, zm] = toBody(X / (1 + PERSP * mid), mid);
          if (sceneF(xm, Y, zm)[0] <= 0) lo = mid; else hi = mid;
        }
        const [xh, zh] = toBody(X / (1 + PERSP * lo), lo);
        const hitWho = sceneF(xh, Y, zh)[1] ?? who;
        return { who: hitWho, x: xh, y: Y, z: zh, zs: lo };
      }
      prevZ = zs;
    }
    return null;
  };
  const shadowed = (h) => {
    // March toward the light in screen space from the hit point; any other solid blocks.
    const [xs0, zs0] = toScreenP(h.x, h.z);
    for (let t = 0.6; t < 26; t += 0.25) {
      const xs = xs0 + LIGHT[0] * t, ys = h.y + LIGHT[1] * t, zs = zs0 + LIGHT[2] * t;
      const [xb, zb] = toBody(xs, zs);
      for (const s of solids) {
        if (s === h.who) continue;
        if (s.noShadow) continue;
        if (s.f(xb, ys, zb) < -0.05) return true;
      }
    }
    return false;
  };

  const cells = [];
  const depth = [];
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      let hits = 0;
      let centre = null;
      const SS = 3;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const X = px - ax + (sx + 0.5) / SS, Y = py - ay + (sy + 0.5) / SS;
        const h = cast(X, Y);
        if (h) { hits++; if (sx === 1 && sy === 1) centre = h; }
      }
      if (hits < (spec.coverage ?? 4)) { cells.push(null); depth.push(-99); continue; }
      if (!centre) centre = cast(px - ax + 0.5, py - ay + 0.5) ?? cast(px - ax + 0.3, py - ay + 0.3) ?? cast(px - ax + 0.7, py - ay + 0.7);
      if (!centre) { cells.push(null); depth.push(-99); continue; }
      const n = toScreenN(grad(centre.who, centre.x, centre.y, centre.z));
      let d = n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2];
      const sh = shadowed(centre);
      const mat = spec.material ? spec.material(centre.who.mat, centre.x, centre.y, centre.z, centre.who) : centre.who.mat;
      cells.push({ mat, d, sh, n });
      depth.push(centre.zs);
    }
  }
  // Quantise to legend chars.
  const RAMPS = spec.ramps;
  const grid = [];
  for (let py = 0; py < H; py++) {
    let row = '';
    for (let px = 0; px < W; px++) {
      const cell = cells[py * W + px];
      if (!cell) { row += '.'; continue; }
      if (cell.mat.startsWith('char:')) { row += cell.mat.slice(5); continue; }
      const ramp = RAMPS[cell.mat];
      let idx = 0;
      const t = ramp.t;
      while (idx < t.length && cell.d >= t[idx]) idx++;
      if (cell.sh) idx = Math.max(0, idx - (ramp.shadowSteps ?? 2));
      row += ramp.chars[Math.min(idx, ramp.chars.length - 1)];
    }
    grid.push(row);
  }
  // Shadow-side outline: an opaque pixel whose right, lower or lower-right neighbour is empty.
  const op = (x, y) => x >= 0 && y >= 0 && x < W && y < H && grid[y][x] !== '.';
  const out = grid.map((r) => r.split(''));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!op(x, y)) continue;
    if (!op(x + 1, y) || !op(x, y + 1) || (!op(x + 1, y + 1) && !op(x - 1, y + 1))) out[y][x] = 'k';
  }
  // Internal step edges: a much lower surface just right of / below a raised one gets the outline colour.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!op(x, y) || out[y][x] === 'k') continue;
    const dz = depth[y * W + x];
    const left = x > 0 ? depth[y * W + x - 1] : -99;
    const up = y > 0 ? depth[(y - 1) * W + x] : -99;
    if ((left - dz > (spec.stepEdge ?? 2.2) && op(x - 1, y)) || (up - dz > (spec.stepEdge ?? 2.2) && op(x, y - 1))) out[y][x] = 'k';
  }
  return out.map((r) => r.join(''));
}

function writePm(id, bankName, grid) {
  const path = resolve(OUT, `${id}.pm`);
  const header = spec.header(bankName);
  if (!existsSync(path)) {
    writeFileSync(path, `${header}\ngrid:\n${grid.map((r) => `  ${r}`).join('\n')}\n`);
    return;
  }
  const text = readFileSync(path, 'utf8');
  const lines = text.split('\n');
  const gi = lines.findIndex((l) => l.trim() === 'grid:');
  let end = gi + 1;
  while (end < lines.length && lines[end].startsWith('  ') && !/^\s*(patch:|overrides:)/.test(lines[end]) && lines[end].trim() !== '') end++;
  lines.splice(gi + 1, end - gi - 1, ...grid.map((r) => `  ${r}`));
  writeFileSync(path, lines.join('\n'));
}

for (const [bankName, bank] of Object.entries(BANKS)) {
  // Fully hand-authored frames (spec.handFrames) are never redrafted.
  if ((spec.handFrames ?? []).includes(bankName) && !process.argv.includes('--dump')) continue;
  const grid = renderBank(bank);
  const id = `${spec.idBase}_${bankName}`;
  if (process.argv.includes('--dump')) console.log(`${id}\n${grid.join('\n')}\n`);
  else writePm(id, bankName, grid);
}
if (!process.argv.includes('--dump')) console.log(`drafted ${spec.idBase}_{bm2,bm1,b0,bp1,bp2}`);
}
