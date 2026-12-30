#!/usr/bin/env node
// r1 (core-a, Track S) drafting aid for the Core S1 boss drone (`enemy_boss_drone`, summoned by S-1 Colossus).
// Rasterises an analytic planform + height field (centre dome, four ducted rotors on dark arms, amber sensor eye
// facing the player) with 6x6 supersampling, shades it with the fixed top-left key light, steps every pixel onto its
// material ramp, adds a 1 px self-shadow cast to the lower-right and the selective #0b0d1a outline on the shadow side,
// and writes the `grid:` of `v8s_boss_drone_<k>.pm` (k = 0..3, the rotor loop: blades turn 45 deg per frame, diagonal
// pairs counter-rotate). Hand corrections live under each file's `overrides:` block and survive a redraft.
//   node tools/pixelmask/core-a/drafts/boss_drone.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../../../gfx/cli.mjs';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const W = 24, H = 24, AX = 12, AY = 12, SS = 6;
const L = (() => { const v = [-0.58, -0.58, 0.57]; const n = Math.hypot(...v); return v.map((c) => c / n); })();

// Ramps and the tones each material may use (dark -> light), keeping the frame <= 16 colours.
const MATS = {
  plate: { ramp: 'crane_plate', tones: [1, 2, 3, 4] },
  red: { ramp: 'livery_red', tones: [1, 2, 3, 4] },
  arm: { ramp: 'crane_gunmetal', tones: [1, 2, 3] },
  well: { ramp: 'dark_metal', tones: [0, 1] },
  blur: { ramp: 'crane_plate', tones: [2, 3] },
  blade: { ramp: 'crane_gunmetal', tones: [1, 2] },
  eye: { ramp: 'core_amber', tones: [2, 3, 4] },
};
const DUCTS = [[-7.5, -7.5, 1], [7.5, -7.5, -1], [-7.5, 7.5, -1], [7.5, 7.5, 1]];

/** Top surface at model point (x, y): { mat, z, n } or null. */
function surface(x, y, frame) {
  let top = null;
  const put = (mat, z, n) => { if (!top || z >= top.z) top = { mat, z, n }; };
  // arms: rounded bars from the hub to each duct
  for (const [dx, dy] of DUCTS) {
    const len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
    const t = x * ux + y * uy, s = -x * uy + y * ux;
    if (t > 0 && t < len - 3.2 && Math.abs(s) < 1.5) {
      const k = s / 1.5;
      put('arm', 2 + Math.sqrt(1 - k * k) * 0.8, [-uy * k * 0.8, ux * k * 0.8, 1]);
    }
  }
  // ducted rotors: raised red ring, dark well, two light blades
  DUCTS.forEach(([cx, cy, spin], i) => {
    const rx = x - cx, ry = y - cy, r = Math.hypot(rx, ry);
    if (r > 4.4) return;
    if (r >= 2.9) {
      const k = (r - 3.65) / 0.75; // -1 inner lip .. +1 outer lip
      const nr = Math.max(-1, Math.min(1, k)) * 0.9;
      put('red', 3.4 - Math.abs(k) * 0.6, [(rx / r) * nr, (ry / r) * nr, 1]);
      return;
    }
    const a = ((frame * 45 * spin + i * 20) * Math.PI) / 180;
    const ca = Math.cos(a), sa = Math.sin(a);
    const along = rx * ca + ry * sa, across = -rx * sa + ry * ca;
    if (Math.abs(across) < 0.7 && Math.abs(along) < 2.7) put('blade', 2.4, [0, 0, 1]);
    else if (r < 0.9) put('blade', 2.5, [-0.3, -0.3, 1]);
    else put('blur', 1.6, [-(rx / r) * 0.35, -(ry / r) * 0.35, 1]); // rotor disc: pale blur, lit toward the light
  });
  // hub: armoured dome, flattened sphere cap
  const hx = x, hy = y + 0.3, hr = Math.hypot(hx, hy), R = 6.4;
  if (hr < R) {
    const h = Math.sqrt(R * R - hr * hr);
    put('plate', 3 + h * 0.75, [hx / R, hy / R, h / R]);
    // collar seam: a red armour band ringing the dome base
    if (hr > R - 1.4) top.mat = 'red';
  }
  // sensor eye on the south face, in a dark visor
  const ex = x, ey = y - 2.4, er = Math.hypot(ex * 0.75, ey);
  if (er < 2.9 && top && top.mat !== 'arm') {
    if (er < 2.0) top = { mat: 'eye', z: top.z + 0.2, n: [-ex / 2, -ey / 2, 1.2] };
    else top = { ...top, mat: 'well' };
  }
  return top;
}

function draft(frame) {
  const cells = [];
  const hgt = new Float32Array(W * H).fill(-1);
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const cnt = new Map();
    let nx = 0, ny = 0, nz = 0, z = 0, op = 0;
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
      const s = surface(px + (i + 0.5) / SS - AX, py + (j + 0.5) / SS - AY, frame);
      if (!s) continue;
      op++;
      cnt.set(s.mat, (cnt.get(s.mat) ?? 0) + 1);
      const l = Math.hypot(...s.n);
      nx += s.n[0] / l; ny += s.n[1] / l; nz += s.n[2] / l; z += s.z;
    }
    if (op < SS * SS * 0.45) { cells.push(null); continue; }
    let mat = null, best = -1;
    for (const [m, c] of cnt) if (c > best) { best = c; mat = m; }
    const nl = Math.hypot(nx, ny, nz);
    const lit = (nx * L[0] + ny * L[1] + nz * L[2]) / nl; // ~0.3 .. 1
    hgt[py * W + px] = z / op;
    cells.push({ mat, lit });
  }
  // self shadow: a pixel lower than the one up-left of it by > 1.2 takes a darker tone
  const out = [];
  for (let py = 0; py < H; py++) {
    let row = '';
    for (let px = 0; px < W; px++) {
      const c = cells[py * W + px];
      if (!c) { row += '.'; continue; }
      const op = (x, y) => x >= 0 && y >= 0 && x < W && y < H && cells[y * W + x] !== null;
      // selective outline: open to the lower-right
      if (!op(px + 1, py) || !op(px, py + 1) || !op(px + 1, py + 1)) {
        const openUL = !op(px - 1, py) || !op(px, py - 1);
        if (!openUL || !op(px + 1, py + 1)) { row += 'o'; continue; }
      }
      const m = MATS[c.mat];
      let t = c.lit;
      const up = py > 0 && px > 0 ? hgt[(py - 1) * W + px - 1] : -1;
      if (up > hgt[py * W + px] + 1.2) t -= 0.35;
      if (!op(px - 1, py) || !op(px, py - 1)) t += 0.15; // lit rim on the light side
      const k = Math.max(0, Math.min(m.tones.length - 1, Math.floor(((t - 0.35) / 0.6) * m.tones.length)));
      row += KEY[c.mat][k];
    }
    out.push(row);
  }
  return deorphan(out);
}

/** Art-bible orphan rule: a pixel whose colour no 8-neighbour shares takes its most common neighbour (edges weigh 2). */
function deorphan(rows) {
  const g = rows.map((r) => r.split(''));
  for (let pass = 0; pass < 6; pass++) {
    let changed = 0;
    const src = g.map((r) => r.slice());
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = src[y][x];
      if (c === '.') continue;
      const votes = new Map();
      let same = false;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const n = src[y + oy]?.[x + ox];
        if (!n || n === '.') continue;
        if (n === c) same = true;
        votes.set(n, (votes.get(n) ?? 0) + (ox && oy ? 1 : 2));
      }
      if (same || !votes.size) continue;
      let best = null, bv = -1;
      for (const [k, v] of [...votes].sort()) if (v > bv) { best = k; bv = v; }
      g[y][x] = best;
      changed++;
    }
    if (!changed) break;
  }
  return g.map((r) => r.join(''));
}

const KEY = { plate: 'abcd', red: 'efgh', arm: 'ijk', well: 'lm', blur: 'uv', blade: 'nq', eye: 'rst' };
const legend = ['  . = transparent', '  o = shared.outline'];
for (const [mat, keys] of Object.entries(KEY)) MATS[mat].tones.forEach((t, i) => legend.push(`  ${keys[i]} = ${MATS[mat].ramp}[${t}]`));

if (isMain(import.meta.url, {})) {
  for (let k = 0; k < 4; k++) {
    const id = `v8s_boss_drone_${k}`;
    const p = join(OUT, `${id}.pm`);
    const gridText = 'grid:\n' + draft(k).map((r) => '  ' + r).join('\n') + '\n';
    let tail = '';
    if (existsSync(p)) {
      const s = readFileSync(p, 'utf8');
      const oi = s.search(/\n(patch:|overrides:)/);
      if (oi >= 0) tail = '\n' + s.slice(oi + 1);
    }
    const head = `id: ${id}\nlayer: L3_AirUnits\nanchor: ${AX}, ${AY}\nsilhouette: true\ntags: enemy, air, boss_drone, pulse_${k}\n` +
      (k === 0 ? 'replaces: enemy_boss_drone\n' : '') +
      `\n# r1 Core S1 boss drone, rotor frame ${k} of 4 (V8_UNIT_RIGS.enemy_boss_drone.pulse). Grid drafted by\n` +
      `# drafts/boss_drone.mjs; hand corrections go under overrides:.\n\nlegend:\n${legend.join('\n')}\n\n`;
    writeFileSync(p, head + gridText + tail);
    console.log(id + '\n' + draft(k).join('\n'));
  }
}
