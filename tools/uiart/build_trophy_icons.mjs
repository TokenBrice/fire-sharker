#!/usr/bin/env node
// Fire Sharker (Wave 3 / W3D, P8) — Deterministic Boss Trophy Boon emblem builder (6 x 16x16 binary-alpha PNGs).
//
// Builds the 6 Refit Bay trophy-chip emblems (`assets/ui/refit/trophy_<TrophyBoonId>.png`) from the committed 16x16
// 1x PixelLab sources (`assets/ui/refit/sources/trophy_<TrophyBoonId>.png`, curated by
// the retired tools/artgen/pixellab_w3d_trophy_capstone.mjs) and writes `assets/ui/refit/trophies.manifest.json`:
//   - every silhouette edge pixel (an opaque pixel with a transparent or off-canvas 4-neighbour) becomes the
//     `#0b0d1a` outer rim, so the emblem separates cleanly from the gold chip and the steel pane head; diagonal rim
//     steps are bridged through their outer corner so the rim is 4-connected;
//   - 1 px diagonal interior lines are bridged into 4-connected staircases, then any remaining orphan takes its
//     closest-coloured neighbour (OKLab), so thin gold medal rings survive with 0 orphans (rim protected);
//   - strict audit: 16x16, binary alpha, ALLOWED_HEX (units.json + #120f0d + the overhaul builder's safe highlights),
//     <= 12 colours, 0 forbidden magenta, 0 semi-alpha, 0 orphans, rim fully `#0b0d1a`.
// 16x16 matches the Module SWAP mini icons (drawn at 16 CSS px: 1:1 at 1280x720, then the Refit Bay's own scale).
//
// Usage:
//   node tools/uiart/build_trophy_icons.mjs             # deterministic rebuild of 6 emblems + manifest
//   node tools/uiart/build_trophy_icons.mjs --check     # verify sources + emblems + manifest byte-for-byte
//   node tools/uiart/build_trophy_icons.mjs --contact   # rebuild + write a 2x/3x/4x chip preview to agents/ (gitignored)

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, pngPixelsEqual, readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import { hexToRgb, loadPaletteFile, oklabDistSq, rgbToHex, rgbToOklab } from '../artgen/clean.mjs';
import { auditAsset } from '../artgen/nb3.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const REFIT_DIR = join(ROOT, 'assets/ui/refit');
const MANIFEST_PATH = join(REFIT_DIR, 'trophies.manifest.json');
const PREVIEW_DIR = join(ROOT, 'agents/pixellab-upgrade/w3d');

export const TROPHY_ICON_SIZE = 16;
export const TROPHY_MAX_COLORS = 12;
const OUTLINE = '#0b0d1a';
const DARK_WELL = '#120f0d';
// Mirrors tools/uiart/build_overhaul_icons.mjs SAFE_WEAPON_HIGHLIGHTS (same ALLOWED_HEX contract).
const SAFE_HIGHLIGHTS = ['#08e8dc', '#22b4e0', '#d8f4ff', '#009e4a', '#28f078', '#d8fff0', '#a8e030', '#fffaf0'];

/** Bit order (`TROPHY_BOON_ORDER` in src/content/trophyBoons.ts). */
export const TROPHY_IDS = [
  'trophy_iron_grit',
  'trophy_rail_feast',
  'trophy_kiln_heart',
  'trophy_sky_reef',
  'trophy_gatekeeper',
  'trophy_sovereign',
];

const UNITS = loadPaletteFile(join(ROOT, 'assets/palettes/units.json'));
const ALLOWED_HEX = new Set([UNITS.shared.outline.toLowerCase(), DARK_WELL, ...SAFE_HIGHLIGHTS]);
for (const v of Object.values(UNITS)) if (Array.isArray(v)) for (const c of v) ALLOWED_HEX.add(c.toLowerCase());

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

function rimMask(img) {
  const { width: w, height: h, data } = img;
  const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] >= 128;
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!on(x, y)) continue;
    if (!on(x - 1, y) || !on(x + 1, y) || !on(x, y - 1) || !on(x, y + 1)) mask[y * w + x] = 1;
  }
  return mask;
}

const NEIGHBOURS_4 = [[0, -1], [-1, 0], [1, 0], [0, 1]];

/**
 * Source -> final emblem: `#0b0d1a` silhouette rim, rim 4-connected (a diagonal rim step gets one inner bridge pixel,
 * so no outline pixel is an orphan), then interior orphans folded into their neighbours (rim protected).
 */
export function buildTrophyIcon(src) {
  const { width: w, height: h } = src;
  const out = { width: w, height: h, data: src.data.slice() };
  const mask = rimMask(out);
  const [r, g, b] = hexToRgb(OUTLINE);
  for (let i = 0; i < mask.length; i++) if (mask[i]) out.data.set([r, g, b, 255], i * 4);
  const opaque = (x, y) => x >= 0 && y >= 0 && x < w && y < h && out.data[(y * w + x) * 4 + 3] >= 128;
  const rim = (x, y) => opaque(x, y) && mask[y * w + x] === 1;
  for (let pass = 0; pass < 16; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!rim(x, y) || NEIGHBOURS_4.some(([dx, dy]) => rim(x + dx, y + dy))) continue;
      // A diagonal rim step is bridged through its OUTER (transparent) corner first, so the emblem interior is kept.
      let pick = null;
      for (const [dx, dy] of DIAGONALS) {
        if (!rim(x + dx, y + dy)) continue;
        const corners = [[x + dx, y], [x, y + dy]];
        pick = corners.find(([nx, ny]) => !opaque(nx, ny)) ?? corners[0];
        break;
      }
      if (!pick) {
        const cands = NEIGHBOURS_4.map(([dx, dy]) => [x + dx, y + dy]).filter(([nx, ny]) => opaque(nx, ny));
        if (!cands.length) continue;
        pick = cands[0];
      }
      const [bx, by] = pick;
      mask[by * w + bx] = 1;
      out.data.set([r, g, b, 255], (by * w + bx) * 4);
      changed++;
    }
    if (!changed) break;
  }
  bridgeDiagonals(out, mask);
  foldOrphansNearest(out, mask);
  return out;
}

/**
 * Folds every remaining interior orphan into its CLOSEST-coloured 4-neighbour (OKLab; ties -> more neighbours, then
 * N/W/E/S order), so a ring mixing two gold shades stays gold instead of being voted into the outline. Rim protected.
 */
function foldOrphansNearest(img, mask) {
  const { width: w, height: h, data } = img;
  const key = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return -1;
    const o = (y * w + x) * 4;
    return data[o + 3] < 128 ? -1 : (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };
  const lab = (k) => rgbToOklab((k >> 16) & 255, (k >> 8) & 255, k & 255);
  for (let pass = 0; pass < 32; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = key(x, y);
      if (c < 0 || mask[y * w + x]) continue;
      const ns = NEIGHBOURS_4.map(([dx, dy]) => key(x + dx, y + dy)).filter((k) => k >= 0);
      if (!ns.length || ns.includes(c)) continue;
      const lc = lab(c);
      let best = -1, bestD = Infinity, bestN = -1;
      for (const k of ns) {
        const n = ns.filter((q) => q === k).length;
        const d = oklabDistSq(lc, lab(k));
        if (d < bestD - 1e-12 || (Math.abs(d - bestD) <= 1e-12 && n > bestN)) { best = k; bestD = d; bestN = n; }
      }
      data.set([(best >> 16) & 255, (best >> 8) & 255, best & 255, 255], (y * w + x) * 4);
      changed++;
    }
    if (!changed) break;
  }
}

const DIAGONALS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];

/**
 * Keeps 1 px diagonal lines (medal rings, bolts) instead of folding them away as orphans: an interior pixel with no
 * same-colour 4-neighbour but a same-colour diagonal neighbour paints one shared corner pixel (the one nearer the
 * emblem centre, rim protected), turning the diagonal step into a 4-connected staircase.
 */
function bridgeDiagonals(img, mask) {
  const { width: w, height: h, data } = img;
  const key = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return -1;
    const o = (y * w + x) * 4;
    return data[o + 3] < 128 ? -1 : (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };
  const cx = (w - 1) / 2, cy = (h - 1) / 2;
  for (let pass = 0; pass < 16; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = key(x, y);
      if (c < 0 || mask[y * w + x] || NEIGHBOURS_4.some(([dx, dy]) => key(x + dx, y + dy) === c)) continue;
      for (const [dx, dy] of DIAGONALS) {
        if (key(x + dx, y + dy) !== c) continue;
        const cands = [[x + dx, y], [x, y + dy]].filter(([bx, by]) => key(bx, by) >= 0 && !mask[by * w + bx]);
        if (!cands.length) continue;
        cands.sort((a, b) => (Math.abs(a[0] - cx) + Math.abs(a[1] - cy)) - (Math.abs(b[0] - cx) + Math.abs(b[1] - cy)));
        const [bx, by] = cands[0];
        data.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255], (by * w + bx) * 4);
        changed++;
        break;
      }
    }
    if (!changed) break;
  }
}

function audit(label, img) {
  if (img.width !== TROPHY_ICON_SIZE || img.height !== TROPHY_ICON_SIZE) throw new Error(`${label}: ${img.width}x${img.height}, expected 16x16`);
  const st = auditAsset(img);
  if (st.semiAlphaPixels) throw new Error(`${label}: ${st.semiAlphaPixels} semi-alpha px`);
  if (st.forbiddenMagenta) throw new Error(`${label}: ${st.forbiddenMagenta} forbidden magenta px`);
  const off = st.colors.filter((c) => !ALLOWED_HEX.has(c.toLowerCase()));
  if (off.length) throw new Error(`${label}: off-palette ${off.join(', ')}`);
  if (st.uniqueColors > TROPHY_MAX_COLORS) throw new Error(`${label}: ${st.uniqueColors} colours > ${TROPHY_MAX_COLORS}`);
  if (st.opaquePixels < 100) throw new Error(`${label}: only ${st.opaquePixels} opaque px`);
  return st;
}

export function main({ check = false, contact = false } = {}) {
  const existing = check && existsSync(MANIFEST_PATH) ? readFileSync(MANIFEST_PATH, 'utf8') : null;
  if (check && existing === null) throw new Error(`Missing ${MANIFEST_PATH}`);
  const icons = [];
  const built = [];
  for (const [ordinal, id] of TROPHY_IDS.entries()) {
    const srcRel = `assets/ui/refit/sources/${id}.png`;
    const srcPath = join(ROOT, srcRel);
    if (!existsSync(srcPath)) throw new Error(`Missing 16x16 source: ${srcRel}`);
    const srcBuf = readFileSync(srcPath);
    const src = readPng(srcPath);
    const srcSt = audit(srcRel, src);

    const icon = buildTrophyIcon(src);
    const st = audit(id, icon);
    if (st.orphans !== 0) throw new Error(`${id}: ${st.orphans} orphans`);
    const mask = rimMask(icon);
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      const o = i * 4;
      if (rgbToHex(icon.data[o], icon.data[o + 1], icon.data[o + 2]) !== OUTLINE) throw new Error(`${id}: rim pixel ${i} is not ${OUTLINE}`);
    }

    const buf = encodePng(icon);
    let hash = sha256(buf);
    const rel = `assets/ui/refit/${id}.png`;
    const outPath = join(ROOT, rel);
    if (check) {
      if (!existsSync(outPath)) throw new Error(`Missing ${rel}`);
      const diskBuf = readFileSync(outPath);
      const pixels = pngPixelsEqual(diskBuf, buf);
      if (!pixels.equal) throw new Error(`Mismatch ${rel}: ${pixels.reason}`);
      // The manifest comparison below then requires the committed digest to cover the committed bytes.
      hash = sha256(diskBuf);
    } else {
      writePng(outPath, icon);
    }
    built.push({ id, src, icon });
    icons.push({
      id,
      ordinal,
      bit: 9 + ordinal,
      source: srcRel,
      sourceSha256: sha256(srcBuf),
      sourceUniqueColors: srcSt.uniqueColors,
      output: rel,
      width: TROPHY_ICON_SIZE,
      height: TROPHY_ICON_SIZE,
      opaquePixels: st.opaquePixels,
      uniqueColors: st.uniqueColors,
      colors: [...st.colors].sort(),
      orphans: st.orphans,
      forbiddenMagenta: 0,
      semiAlphaPixels: 0,
      outlineHex: OUTLINE,
      outputSha256: hash,
    });
  }
  const manifest = {
    version: 1,
    task: 'w3d-trophy-emblems',
    generator: 'tools/uiart/build_trophy_icons.mjs',
    sourceGenerator: 'tools/artgen/pixellab_w3d_trophy_capstone.mjs',
    paletteFile: 'assets/palettes/units.json',
    darkWell: DARK_WELL,
    safeHighlights: SAFE_HIGHLIGHTS,
    dimensions: { width: TROPHY_ICON_SIZE, height: TROPHY_ICON_SIZE },
    maxColors: TROPHY_MAX_COLORS,
    iconCount: icons.length,
    icons,
  };
  const text = `${JSON.stringify(manifest, null, 2)}\n`;
  if (check) {
    if (existing !== text) throw new Error('trophies.manifest.json does not match the deterministic build');
    console.log(`trophy-icons --check OK (${icons.length} 16x16 emblems, strict palette, <= ${TROPHY_MAX_COLORS} colours, 0 orphans, #0b0d1a rim)`);
  } else {
    writeFileSync(MANIFEST_PATH, text, 'utf8');
    console.log(`Built ${icons.length} trophy emblems (16x16) + ${MANIFEST_PATH}`);
    if (contact) writeContact(built);
  }
  return manifest;
}

/** 2x/3x/4x preview: source, final, and the final on the gold chip / steel pane head at each cabinet scale. */
function writeContact(built) {
  const pad = 8;
  const colW = [16 * 6, 16 * 6, 20 * 2, 20 * 3, 20 * 4, 20 * 4];
  const W = pad + colW.reduce((a, c) => a + c + pad, 0);
  const rowH = 16 * 6 + pad;
  const H = pad + built.length * rowH;
  const img = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  const fill = (x0, y0, w, h, hex) => {
    const [r, g, b] = hexToRgb(hex);
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) img.data.set([r, g, b, 255], (y * W + x) * 4);
  };
  const blit = (src, dx, dy) => {
    for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
      const o = (y * src.width + x) * 4;
      if (src.data[o + 3] < 128) continue;
      img.data.set([src.data[o], src.data[o + 1], src.data[o + 2], 255], ((dy + y) * W + dx + x) * 4);
    }
  };
  fill(0, 0, W, H, '#1f3042');
  built.forEach(({ src, icon }, i) => {
    const y = pad + i * rowH;
    let x = pad;
    fill(x, y, 96, 96, '#62728a'); blit(scaleNearest(src, 6), x, y); x += colW[0] + pad;
    fill(x, y, 96, 96, '#15212e'); blit(scaleNearest(icon, 6), x, y); x += colW[1] + pad;
    for (const [k, bg] of [[2, '#ffd25e'], [3, '#ffd25e'], [4, '#ffd25e'], [4, '#15212e']]) {
      fill(x, y, 20 * k, 20 * k, '#000000');
      fill(x + k, y + k, 18 * k, 18 * k, bg);
      blit(scaleNearest(icon, k), x + 2 * k, y + 2 * k);
      x += 20 * k + pad;
    }
  });
  mkdirSync(PREVIEW_DIR, { recursive: true });
  const out = join(PREVIEW_DIR, 'trophies_contact.png');
  writePng(out, img);
  console.log(`  contact -> ${out}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = new Set(process.argv.slice(2));
  main({ check: args.has('--check'), contact: args.has('--contact') });
}
