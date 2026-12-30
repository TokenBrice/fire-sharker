#!/usr/bin/env node
// p2: compile tools/pixelmask/v7-planes-props/*.pm -> assets/sprites/v7-planes-props/sheet.png + manifest.json.
//
// The .pm files hold the P1 (Crimson) frames and the propeller discs. Every `v8s_plane_<key>_p1_<bank>` frame is
// also emitted as its P2 (White / Pale Steel + Cyan-Teal trim; wave 7 task p6) twin by swapping legend ramps only
// (identical masks, so the Core silhouette dedup still holds): livery_red -> pale steel/teal, cream recognition
// bands -> vivid cyan/teal. Shark teeth, canopy, steel and outline are shared. `--preview <dir>` also writes contact
// sheets over Stage 2 ground crops.
import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { isMain } from '../gfx/cli.mjs';
import { writePng, readPng, scaleNearest } from '../gfx/png.mjs';
import { loadUnitsPalette, compileAllSprites, packSprites, lintSprite } from './lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const PALETTE_PATH = resolve(ROOT, 'assets/palettes/units.json');
const SRC_DIR = resolve(HERE, 'v7-planes-props');
const OUT_DIR = resolve(ROOT, 'assets/sprites/v7-planes-props');

/** P1 -> P2 legend swap (ramp refs): cool pale steel / white hull with deep teal shadow and cyan stripes (p6). */
export const P2_SWAP = {
  'livery_red[0]': 'livery_teal[0]',
  'livery_red[1]': 'livery_teal[2]',
  'livery_red[2]': 'naval_steel[3]',
  'livery_red[3]': 'naval_steel[4]',
  'livery_red[4]': 'jets_cyan[2]',
  'canvas_cream[2]': 'jets_cyan[1]',
  'canvas_cream[3]': 'jets_cyan[2]',
};

/** The .pm sources plus their P2 twins, as file name -> text. */
function readSources() {
  const files = new Map();
  for (const f of readdirSync(SRC_DIR).filter((n) => n.endsWith('.pm')).sort()) {
    const text = readFileSync(join(SRC_DIR, f), 'utf8');
    files.set(f, text);
    if (!/_p1_(bm2|bm1|b0|bp1|bp2)\.pm$/.test(f)) continue;
    const p2 = text
      .replace(/^id: (\S+)_p1_/m, 'id: $1_p2_')
      .replace(/^replaces: (\S+)_p1_/m, 'replaces: $1_p2_')
      .replace(/^tags: (.*)\bp1\b/m, 'tags: $1p2')
      .replace(/^(\s+\S\s*=\s*)(\S+)\s*$/gm, (m, lhs, ref) => (P2_SWAP[ref] ? `${lhs}${P2_SWAP[ref]}` : m));
    files.set(f.replace('_p1_', '_p2_'), p2);
  }
  if (!files.size) throw new Error(`no .pm sources in ${SRC_DIR}`);
  return files;
}

/** The compiler reads a directory, so the sources go through a scratch one that is always removed. */
function compileSources() {
  const files = readSources();
  const palette = loadUnitsPalette(PALETTE_PATH);
  const work = mkdtempSync(join(tmpdir(), 'pm-v7-planes-props-'));
  try {
    for (const [name, text] of files) writeFileSync(join(work, name), text);
    return compileAllSprites(work, palette);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url, { values: ['--preview'] })) {
  const sprites = compileSources();
  const { image, manifest } = packSprites(sprites, 256, 1);

  mkdirSync(OUT_DIR, { recursive: true });
  const pngPath = resolve(OUT_DIR, 'sheet.png');
  writePng(pngPath, image);
  manifest.imageSha256 = createHash('sha256').update(readFileSync(pngPath)).digest('hex');
  const manifestText = JSON.stringify(manifest, null, 2) + '\n';
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), manifestText);
  console.log(`Compiled ${sprites.length} sprites -> ${pngPath} (${image.width}x${image.height})`);
  console.log(`  sheet.png sha256 ${manifest.imageSha256}`);
  console.log(`  manifest  sha256 ${createHash('sha256').update(manifestText).digest('hex')}`);

  for (const s of sprites) {
    const m = lintSprite(s);
    const flags = [];
    if (m.colors > 16) flags.push(`COLORS=${m.colors}>16`);
    if (m.forbidden > 0) flags.push(`FORBIDDEN=${m.forbidden}`);
    if (!s.id.includes('prop') && (m.darkEdgeFrac < 0.3 || m.darkEdgeFrac > 0.85)) flags.push(`DARK_EDGE=${m.darkEdgeFrac}`);
    console.log(
      `  ${m.id.padEnd(30)} canvas=${m.canvas.padEnd(6)} bbox=${m.bbox.padEnd(6)} cols=${String(m.colors).padStart(2)} ` +
        `darkEdge=${m.darkEdgeFrac.toFixed(2)} tlV=${m.tlV.toFixed(2)} brV=${m.brV.toFixed(2)}` +
        (flags.length ? `  [WARN: ${flags.join(', ')}]` : ''),
    );
  }

  // ── previews ───────────────────────────────────────────────────────────────
  const pi = process.argv.indexOf('--preview');
  if (pi > 0) {
    const outDir = resolve(process.argv[pi + 1]);
    mkdirSync(outDir, { recursive: true });
    const byId = new Map(sprites.map((s) => [s.id, s]));
    /** Attach points (logical px from the hull anchor) per plane & bank, mirrored in src/render/sprites/v8PlaneRigs.ts. */
    const RIG = JSON.parse(readFileSync(resolve(SRC_DIR, 'attach.json'), 'utf8'));
    // Ground swatches: 1x crops of the approved Stage 2 board (2x capture panels, 540x720 each).
    const board = readPng(resolve(ROOT, 'tools/reference/stage2-refined-start-mid-late-boss.png'));
    const crop1x = (x0, y0, w, h) => {
      const data = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const so = ((y0 + y * 2) * board.width + x0 + x * 2) * 4;
        data.set(board.data.subarray(so, so + 4), (y * w + x) * 4);
      }
      return { width: w, height: h, data };
    };
    const grounds = [
      ['grass', crop1x(30, 330, 64, 64)],
      ['forest', crop1x(60, 640, 64, 64)],
      ['sea', crop1x(560, 520, 64, 64)],
      ['concrete', crop1x(1180, 160, 64, 64)],
      ['sand', crop1x(1630, 560, 64, 64)],
    ];
    const blit = (dst, s, dx, dy, shadow = false) => {
      for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
        const so = (y * s.w + x) * 4;
        if (!s.data[so + 3]) continue;
        const tx = dx + x, ty = dy + y;
        if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
        const to = (ty * dst.width + tx) * 4;
        if (shadow) for (let c = 0; c < 3; c++) dst.data[to + c] = Math.round(dst.data[to + c] * 0.4);
        else dst.data.set(s.data.subarray(so, so + 4), to);
      }
    };
    const canvas = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4).fill(255) });
    const fillGround = (dst, g, x0, y0, w, h) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const so = ((y % g.height) * g.width + (x % g.width)) * 4;
        dst.data.set(g.data.subarray(so, so + 4), ((y0 + y) * dst.width + x0 + x) * 4);
      }
    };
    const BANKS = ['bm2', 'bm1', 'b0', 'bp1', 'bp2'];
    const drawPlane = (dst, key, pilot, bank, cx, cy, frame = 0) => {
      const hull = byId.get(`v8s_plane_${key}_p${pilot}_${bank}`);
      if (!hull) return;
      blit(dst, hull, cx - hull.anchorX + 7, cy - hull.anchorY + 9, true); // air shadow, lower-right
      blit(dst, hull, cx - hull.anchorX, cy - hull.anchorY);
      const prop = byId.get(`v8s_plane_${key}_prop_${frame}`);
      for (const [ox, oy] of RIG[key]?.props?.[bank] ?? []) {
        if (prop) blit(dst, prop, cx + ox - prop.anchorX, cy + oy - prop.anchorY);
      }
    };
    const lineup = (keys, cell, name) => {
      const cols = BANKS.length * 2;
      const img = canvas(cols * cell, grounds.length * cell * keys.length);
      let row = 0;
      for (const key of keys) for (const [, g] of grounds) {
        fillGround(img, g, 0, row * cell, img.width, cell);
        BANKS.forEach((b, i) => {
          drawPlane(img, key, 1, b, i * cell + (cell >> 1) - 3, row * cell + (cell >> 1) - 3, i % 4);
          drawPlane(img, key, 2, b, (i + 5) * cell + (cell >> 1) - 3, row * cell + (cell >> 1) - 3, (i + 2) % 4);
        });
        row++;
      }
      writePng(resolve(outDir, `${name}-1x.png`), img);
      writePng(resolve(outDir, `${name}-4x.png`), scaleNearest(img, 4));
    };
    const keys = [...new Set(sprites.map((s) => s.id.match(/^v8s_plane_([a-z]+)_p1_b0$/)?.[1]).filter(Boolean))];
    for (const k of keys) lineup([k], k === 'flame' ? 58 : 50, `${k}-banks`);
    // Prop loop filmstrip at 8x.
    for (const k of keys) {
      const cell = k === 'flame' ? 58 : 50;
      const img = canvas(cell * 4, cell);
      fillGround(img, grounds[2][1], 0, 0, img.width, cell);
      for (let f = 0; f < 4; f++) drawPlane(img, k, 1, 'b0', f * cell + (cell >> 1) - 3, (cell >> 1) - 3, f);
      writePng(resolve(outDir, `${k}-prop-loop-8x.png`), scaleNearest(img, 8));
    }
    // Lineup vs the enemy fighters of s2-small and c-small (b0 only, both pilots), over sea + grass + concrete.
    const loadPack = (dir) => {
      const man = JSON.parse(readFileSync(resolve(ROOT, `assets/sprites/${dir}/manifest.json`), 'utf8'));
      const png = readPng(resolve(ROOT, `assets/sprites/${dir}/${man.image}`));
      const m = new Map();
      for (const e of man.sprites) {
        const data = new Uint8Array(e.w * e.h * 4);
        for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
          const so = ((e.y + y) * png.width + e.x + x) * 4;
          data.set(png.data.subarray(so, so + 4), (y * e.w + x) * 4);
        }
        m.set(e.id, { ...e, data });
      }
      return m;
    };
    const enemies = [];
    try {
      const s2 = loadPack('s2-small');
      const cs = loadPack('c-small');
      for (const id of ['v8s_scout_fighter_d08', 'v8s_flank_interceptor_d08', 'v8s_mirage_ace_d08']) if (s2.has(id)) enemies.push(s2.get(id));
      for (const id of [...cs.keys()].filter((k) => /_d08$/.test(k))) enemies.push(cs.get(id));
    } catch (e) {
      console.warn('enemy lineup skipped', e.message);
    }
    const cell = 56;
    const n = keys.length * 2 + enemies.length;
    const img = canvas(n * cell, cell * 3);
    [grounds[2][1], grounds[0][1], grounds[3][1]].forEach((g, r) => {
      fillGround(img, g, 0, r * cell, img.width, cell);
      let c = 0;
      for (const k of keys) for (const p of [1, 2]) drawPlane(img, k, p, 'b0', c++ * cell + (cell >> 1) - 3, r * cell + (cell >> 1) - 3, 1);
      for (const e of enemies) {
        const cx = c++ * cell + (cell >> 1) - 3, cy = r * cell + (cell >> 1) - 3;
        blit(img, e, cx - e.anchorX + 6, cy - e.anchorY + 8, true);
        blit(img, e, cx - e.anchorX, cy - e.anchorY);
      }
    });
    writePng(resolve(outDir, 'lineup-vs-enemies-1x.png'), img);
    writePng(resolve(outDir, 'lineup-vs-enemies-3x.png'), scaleNearest(img, 3));
    console.log(`previews -> ${outDir}`);
  }
}
