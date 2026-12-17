#!/usr/bin/env node
// Lane W2B — Core S4 (Hammer & Harpoon sand-sharks) and Core S5 (Cryo Spire) bespoke Boss Rig v2 parts via PixelLab.
//
// Eleven native-1× part sprites replace the kitbashed / mirrored / fractionally scaled stand-ins the two rigs drew:
//   core-s4-boss  v8b_s4_prow_hammer{,_wreck}   blunt armoured pile-driver ram bolted on the Hammer's bow
//                 v8b_s4_prow_harpoon{,_wreck}  twin barbed harpoon lances bolted on the Harpoon's bow
//                 v8b_s4_fin                    armoured dorsal fin cutting the sand while the Hammer is submerged
//   core-s5-boss  v8b_s5_mirror{,_cracked,_wreck}  faceted cryo-reflector drones (the three orbiting frost mirrors)
//                 v8b_s5_pump{,_active,_wreck}     armoured cryogenic manifold (the Cryo-Pump, `pylon_l`)
//
// Modes (deterministic; the build and check modes never touch the PixelLab API or `agents/`):
//   --build (default)      Runs `tools/spritegen/buildCoreS{4,5}Boss.ts` (which packs the committed
//                          `assets/sprites/core-s{4,5}-boss/pl_sources/*.png`), then re-composites the committed
//                          NB3 overlays with `tools/artgen/bosses/apply_nb3_boss.mjs`.
//   --check                Rebuilds both packs in memory (Track L base + pl_sources + nb3_sources) and verifies the
//                          committed sheet.png / manifest.json byte-for-byte, then runs the NB3 applier's own check.
//   --preview <dir>        With --build / --check: writes annotated 3x previews of the parts on the real NB3 hulls.
//   --generate [keys...]   Sequential cached `/generate-image-v2` calls into `agents/pixellab-upgrade/w2b/` (lane cap
//                          260 gens, estCost 15 pre-call guard, subscription floor cost + 50, USD credit untouched,
//                          every usage record `type: "generations"`), plus 4x labelled candidate contact sheets.
//   --sheets [keys...]     Rebuilds the candidate contact sheets from the raw cache.
//   --curate [ids...]      Cleans the picked raw candidates into the committed 1x `pl_sources/<id>.png`.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decodePng, encodePng, readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import { buildPaletteEntries, isForbiddenMagenta, oklabDistSq, rgbToHex, rgbToHsv, rgbToOklab } from './clean.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, '..', '..');
export const RAW_DIR = join(REPO_ROOT, 'agents', 'pixellab-upgrade', 'w2b');
const SHEETS_DIR = join(RAW_DIR, 'sheets');
const LEDGER = join(RAW_DIR, 'usage-ledger.jsonl');

const LANE_CAP = 260;
const EST_COST = 15;
const MIN_LEFT = 50;

const PACKS = {
  s4: { name: 'core-s4-boss', builder: 'tools/spritegen/buildCoreS4Boss.ts' },
  s5: { name: 'core-s5-boss', builder: 'tools/spritegen/buildCoreS5Boss.ts' },
};
const packDir = (k) => join(REPO_ROOT, 'assets/sprites', PACKS[k].name);

// ── Palettes: the exact machine colours already on each pack's sheet (all in assets/palettes/units.json) ────────────
// Core S4: outline + dark_metal + steel + livery_ivory + livery_orange (no core_amber[4] #fff0a8: it reads as sand).
const S4_STRUCT = [
  '#0b0d1a',
  '#0e1016', '#22262e', '#3c424e', '#5a6270',
  '#1a2030', '#38445a', '#62728a', '#93a4b8', '#d0dce8',
  '#383e54', '#687088', '#9ca4b8', '#cad0de', '#fafaf4',
  '#441418', '#882a16', '#cc581a', '#f89828',
];
// Wrecks may also smoulder in the pack's existing dark core_amber embers.
const S4_WRECK = [...S4_STRUCT, '#380e08', '#73200c', '#b84410'];
// Core S5: outline + citadel_iron + crane_gunmetal + cryo_frost + livery_orange + ivory. Never the `glass` reactor ramp
// (the art bible keeps cold cyan-white for the reactor).
const S5_STRUCT = [
  '#0b0d1a',
  '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce',
  '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb',
  '#1a2848', '#3d5a86', '#6f93bd', '#b4d0e8', '#eef6fc',
  '#441418', '#882a16', '#cc581a', '#f89828',
  '#fafaf4',
];
const S5_WRECK = [...S5_STRUCT, '#73200c', '#b84410'];
const PALETTES = { S4_STRUCT, S4_WRECK, S5_STRUCT, S5_WRECK };
const GLASS = new Set(['#0e2a4a', '#1f5a8a', '#58a8d8', '#d8f4ff']);
/** Material ramps (dark -> light) of the lane palettes, for lighting the rims on the key-light side. */
const RAMPS = [
  ['#0e1016', '#22262e', '#3c424e', '#5a6270'], // dark_metal
  ['#1a2030', '#38445a', '#62728a', '#93a4b8', '#d0dce8'], // steel
  ['#383e54', '#687088', '#9ca4b8', '#cad0de', '#fafaf4'], // livery_ivory
  ['#441418', '#882a16', '#cc581a', '#f89828'], // livery_orange
  ['#380e08', '#73200c', '#b84410'], // core_amber (dark embers)
  ['#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce'], // citadel_iron
  ['#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb'], // crane_gunmetal
  ['#1a2848', '#3d5a86', '#6f93bd', '#b4d0e8', '#eef6fc'], // cryo_frost
];

// ── PixelLab jobs (`/generate-image-v2`, sequential, cached) ─────────────────────────────────────────────────────────
const S4_LOOK =
  'strict 90-degree top-down overhead orthographic view of a 16-bit Toaplan / Raiden DX military arcade shoot-em-up ' +
  'boss machine part, heavy riveted deep blue-grey steel and dark gunmetal armour plates, bone-white armour accents ' +
  'and signal-orange hazard bands, single top-left key light with bright lit top-left bevels and dark shadowed ' +
  'lower-right edges, crisp hard chunky pixel clusters, dark navy outline on the shadow side, no anti-aliasing, ' +
  'no dithering, no text, no ground shadow, no sand, isolated on a transparent background';
const S5_LOOK =
  'strict 90-degree top-down overhead orthographic view of a 16-bit Toaplan / Raiden DX military arcade shoot-em-up ' +
  'arctic boss machine part, dark gunmetal and black iron armour with pale frost-blue ice crystal facets and small ' +
  'signal-orange markings, single top-left key light with bright lit top-left bevels and dark shadowed lower-right ' +
  'edges, crisp hard chunky pixel clusters, dark outline on the shadow side, no anti-aliasing, no dithering, no text, ' +
  'no ground shadow, no snow, isolated on a transparent background';

const STYLE = {
  s4: 'assets/sprites/core-s4-boss/nb3_sources/v8b_s4_hull_l.png',
  s5: 'assets/sprites/core-s5-boss/nb3_sources/v8b_s5_hull.png',
};

const job = (cacheKey, pack, palKey, w, h, subject, seed, look) => ({
  cacheKey, pack, palKey, w, h, seed,
  description: `${subject}, ${look ?? (pack === 's4' ? S4_LOOK : S5_LOOK)}`,
});

export const JOBS = [
  // Core S4 (Hammer & Harpoon): bow-mounted prows face SOUTH (down the screen) toward the player.
  job('w2b_s4_prow_hammer', 's4', 'S4_STRUCT', 48, 32,
    'single isolated bolt-on armoured battering-ram prow for the bow of a huge tracked desert land-battleship, ' +
    'facing straight down (south): a very wide blunt flat-faced wedge pile-driver ram head spanning the full width, ' +
    'heavy stepped armour plates, three thick hydraulic ram pistons and a bolted clamp collar along the top edge, ' +
    'bone-white ram face with signal-orange diagonal hazard chevrons, compact chunky silhouette much wider than tall', 4101),
  job('w2b_s4_prow_hammer_wreck', 's4', 'S4_WRECK', 48, 32,
    'single isolated destroyed battering-ram prow torn off the bow of a huge tracked desert land-battleship, ' +
    'facing straight down (south): the wide blunt wedge ram head smashed and buckled, torn bent armour plates, ' +
    'snapped hydraulic pistons, scorched blackened soot patches and dark glowing ember cracks, exposed dark internal ' +
    'ribs, chipped bone-white and faded orange paint, jagged broken silhouette much wider than tall', 4102),
  job('w2b_s4_prow_harpoon', 's4', 'S4_STRUCT', 32, 48,
    'single isolated twin-harpoon lance prow for the bow of a huge tracked desert land-battleship, facing straight ' +
    'down (south): a compact bolted armoured clamp collar at the top with two long parallel slender steel harpoon ' +
    'spear lances projecting straight down with an open gap between them, each lance ending in a sharp barbed ' +
    'bone-white arrowhead tip, signal-orange bands on the lance shafts, tall narrow forked tusk silhouette', 4103),
  job('w2b_s4_prow_harpoon_wreck', 's4', 'S4_WRECK', 32, 48,
    'single isolated destroyed twin-harpoon lance prow, facing straight down (south): the armoured clamp collar ' +
    'cracked and scorched black, one steel harpoon lance snapped off short with a jagged stump, the other lance bent ' +
    'sideways with a broken barbed tip, charred dark steel, chipped bone-white and orange paint, glowing ember cracks', 4104),
  job('w2b_s4_fin', 's4', 'S4_STRUCT', 32, 32,
    'single isolated armoured mechanical shark dorsal fin breaching out of the ground, classic swept-back curved ' +
    'triangular shark fin shape with a sharp tip, riveted deep blue-grey steel fin plates, a bone-white leading edge ' +
    'and one signal-orange stripe band, flat straight cut base where it emerges, strong readable shark-fin silhouette', 4105,
    'bold 16-bit Toaplan / Raiden DX military arcade shoot-em-up pixel art, single top-left key light, lit upper-left ' +
    'edges and dark shadowed lower-right edges, crisp hard chunky pixel clusters, dark navy outline on the shadow side, ' +
    'no anti-aliasing, no dithering, no text, no ground shadow, no sand, isolated on a transparent background'),
  // Core S5 (Cryo Spire): three orbiting frost mirrors and the Cryo-Pump that regrows them.
  job('w2b_s5_mirror', 's5', 'S5_STRUCT', 32, 32,
    'single isolated hovering faceted cryo-reflector shield drone, a round hexagonal armoured gunmetal frame ring ' +
    'holding a large faceted pale frost-blue ice crystal mirror dish with sharp bright white facet highlights, four ' +
    'short stubby stabilizer vanes with small orange tips, radially symmetric compact silhouette', 5101),
  job('w2b_s5_mirror_cracked', 's5', 'S5_STRUCT', 32, 32,
    'single isolated hovering faceted cryo-reflector shield drone, damaged: a round hexagonal armoured gunmetal ' +
    'frame ring holding a large faceted pale frost-blue ice crystal mirror dish that is badly cracked with dark ' +
    'jagged fracture lines spreading across the facets and a few missing chipped facet shards, a dented scorched ' +
    'frame edge, four short stubby stabilizer vanes with small orange tips, radially symmetric compact silhouette', 5102),
  job('w2b_s5_mirror_wreck', 's5', 'S5_WRECK', 32, 32,
    'single isolated destroyed shattered cryo-reflector drone wreck lying flat: a broken bent hexagonal gunmetal ' +
    'frame ring with the ice crystal mirror dish smashed into scattered pale frost-blue crystal shards, scorched ' +
    'blackened metal and soot, a few dark ember sparks, irregular broken jagged silhouette', 5103),
  job('w2b_s5_pump', 's5', 'S5_STRUCT', 32, 32,
    'single isolated armoured cryogenic coolant pump manifold, a squat round gunmetal coolant tank with a domed bolted ' +
    'armour lid, wrapped by thick coiled dull frost-blue coolant pipes, a valve wheel and two short intake pipes, small ' +
    'signal-orange warning bands, chunky compact square silhouette', 5104),
  job('w2b_s5_pump_active', 's5', 'S5_STRUCT', 32, 32,
    'single isolated armoured cryogenic coolant pump manifold running at full power, a squat round gunmetal coolant ' +
    'tank with a domed bolted armour lid, wrapped by thick coiled coolant pipes glowing bright icy white and pale ' +
    'frost-blue, frost crystals crusted on the lid, a valve wheel, small signal-orange warning bands, chunky compact ' +
    'square silhouette', 5105),
  job('w2b_s5_pump_wreck', 's5', 'S5_WRECK', 32, 32,
    'single isolated destroyed cryogenic coolant pump wreck: a squat gunmetal coolant tank burst open and torn, ' +
    'twisted broken frost-blue coolant pipes, scorched blackened metal and soot, spilled frozen pale ice crystals, ' +
    'dark ember cracks, jagged broken silhouette', 5106),
];

// Damage / active variants are guided by the curated intact sprite (a committed pl_source) so the silhouette, collar
// and panel layout carry over; the intact seed is reused for the same reason. (The cached hammer-wreck job used the
// first hammer pick, #12, as its reference; the final hammer is #10 of the same 36-candidate design.)
export const VARIANT_REFS = {
  w2b_s4_prow_hammer_wreck: { id: 'v8b_s4_prow_hammer', pack: 's4', seed: 4101, use: 'the same battering-ram prow, intact: keep its overall shape, size, collar and plate layout but show it destroyed' },
  w2b_s4_prow_harpoon_wreck: { id: 'v8b_s4_prow_harpoon', pack: 's4', seed: 4103, use: 'the same twin-harpoon prow, intact: keep its clamp collar, size and lance layout but show it destroyed' },
  w2b_s5_mirror_cracked: { id: 'v8b_s5_mirror', pack: 's5', seed: 5101, use: 'the same frost mirror drone, intact: keep its exact frame, size, vanes and colours, only add cracks and chips' },
  w2b_s5_mirror_wreck: { id: 'v8b_s5_mirror', pack: 's5', seed: 5101, use: 'the same frost mirror drone, intact: keep its frame size and colours but show it shattered and broken' },
  w2b_s5_pump_active: { id: 'v8b_s5_pump', pack: 's5', seed: 5104, use: 'the same coolant pump, idle: keep its exact shape, size, dome and pipes, only make the coolant pipes glow icy white' },
  w2b_s5_pump_wreck: { id: 'v8b_s5_pump', pack: 's5', seed: 5104, use: 'the same coolant pump, intact: keep its overall size and colours but show it burst, torn and destroyed' },
};

// ── Curation: picked raw candidates -> committed cleaned 1x pl_sources/<id>.png ─────────────────────────────────────
// Filled in after visual inspection of the contact sheets (never blindly candidate 0).
export const CURATION = {
  // Hammer: heavy riveted ram block, three hydraulic rams and a hazard-striped ram edge (36 alike). The light steel of
  // #10 sits on the NB3 hull's plating; the darker chevron block #12 read as a separate box in the 3x context sheet.
  v8b_s4_prow_hammer: { cacheKey: 'w2b_s4_prow_hammer', index: 10, pal: 'S4_STRUCT' },
  // Harpoon: riveted clamp collar, two long lances with orange bands and bone-white barbed tips.
  v8b_s4_prow_harpoon: { cacheKey: 'w2b_s4_prow_harpoon', index: 13, pal: 'S4_STRUCT' },
  // Frost mirror: octagonal gunmetal frame, faceted ice dish lit top-left, four orange clamps.
  v8b_s5_mirror: { cacheKey: 'w2b_s5_mirror', index: 29, pal: 'S5_STRUCT' },
  // Hammer wreck: the ram head torn off at the collar, a scorched V stub keeping the hazard-striped ram edge.
  v8b_s4_prow_hammer_wreck: { cacheKey: 'w2b_s4_prow_hammer_wreck', index: 0, pal: 'S4_WRECK' },
  // Harpoon wreck: scorched clamp collar, both lances snapped to short stubs, the right one bent.
  v8b_s4_prow_harpoon_wreck: { cacheKey: 'w2b_s4_prow_harpoon_wreck', index: 29, pal: 'S4_WRECK' },
  // Submerged fin: swept shark fin, bone-white leading edge, riveted panel seams, flat cut base.
  v8b_s4_fin: { cacheKey: 'w2b_s4_fin', index: 31, pal: 'S4_STRUCT' },
  // Cracked mirror: the intact frame and clamps (same 28x28 footprint) with radial fractures across the ice dish.
  v8b_s5_mirror_cracked: { cacheKey: 'w2b_s5_mirror_cracked', index: 2, pal: 'S5_STRUCT' },
  // Mirror wreck: the scorched frame with two clamps left, the ice dish blown out around a dark hole (keeps shards).
  v8b_s5_mirror_wreck: { cacheKey: 'w2b_s5_mirror_wreck', index: 37, pal: 'S5_WRECK', minIsland: 4 },
  // Cryo-Pump: domed bolted tank, side coolant pipes and a south-facing outlet nozzle.
  v8b_s5_pump: { cacheKey: 'w2b_s5_pump', index: 30, pal: 'S5_STRUCT' },
  // Pump venting: the same dome and outlet nozzle, its coolant coils glowing ice-white with a frost crystal on the lid.
  v8b_s5_pump_active: { cacheKey: 'w2b_s5_pump_active', index: 19, pal: 'S5_STRUCT' },
  // Pump wreck: the dome burst open with ember cracks, the base and outlet nozzle still recognisable.
  v8b_s5_pump_wreck: { cacheKey: 'w2b_s5_pump_wreck', index: 21, pal: 'S5_WRECK', minIsland: 4 },
};

// ── Tiny 3x5 bitmap font for contact-sheet labels ───────────────────────────────────────────────────────────────────
const FONT = {
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001',
  5: '111100111001111', 6: '111100111101111', 7: '111001001001001', 8: '111101111101111', 9: '111101111001111',
  A: '010101111101101', B: '110101110101110', C: '111100100100111', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '111100101101111', H: '101101111101101', I: '111010010010111', K: '101101110101101',
  L: '100100100100111', M: '101111111101101', N: '111101101101101', O: '111101101101111', P: '111101111100100',
  R: '110101110101101', S: '111100111001111', T: '111010010010010', U: '101101101101111', V: '101101101101010',
  W: '101101111111101', X: '101101010101101', Y: '101101010010010', Z: '111001010100111', _: '000000000000111',
  '-': '000000111000000', ':': '000010000010000', '.': '000000000000010', ' ': '000000000000000', '/': '001001010100100',
  J: '001001001101111', Q: '111101101111001',
};
function drawText(img, text, x0, y0, s, rgb) {
  let cx = x0;
  for (const ch of String(text).toUpperCase()) {
    const g = FONT[ch] ?? FONT[' '];
    for (let i = 0; i < 15; i++) {
      if (g[i] !== '1') continue;
      const gx = i % 3, gy = (i / 3) | 0;
      for (let sy = 0; sy < s; sy++) for (let sx = 0; sx < s; sx++) {
        const x = cx + gx * s + sx, y = y0 + gy * s + sy;
        if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
        img.data.set([rgb[0], rgb[1], rgb[2], 255], (y * img.width + x) * 4);
      }
    }
    cx += 4 * s;
  }
}
const blank = (w, h, rgba = [0, 0, 0, 0]) => {
  const img = { width: w, height: h, data: new Uint8Array(w * h * 4) };
  for (let i = 0; i < w * h; i++) img.data.set(rgba, i * 4);
  return img;
};
function blit(dst, src, dx, dy) {
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
    const so = (y * src.width + x) * 4;
    if (src.data[so + 3] < 128) continue;
    const tx = dx + x, ty = dy + y;
    if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
    dst.data.set([src.data[so], src.data[so + 1], src.data[so + 2], 255], (ty * dst.width + tx) * 4);
  }
}
function fillRect(img, x0, y0, w, h, rgb) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
    img.data.set([rgb[0], rgb[1], rgb[2], 255], (y * img.width + x) * 4);
  }
}
/** Opaque bounding box at alpha >= 128. */
function bbox(img) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (img.data[(y * img.width + x) * 4 + 3] < 128) continue;
    if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function crop(img, b) {
  const out = blank(b.w, b.h);
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const sx = b.x + x, sy = b.y + y;
    if (sx < 0 || sy < 0 || sx >= img.width || sy >= img.height) continue;
    out.data.set(img.data.subarray((sy * img.width + sx) * 4, (sy * img.width + sx) * 4 + 4), (y * b.w + x) * 4);
  }
  return out;
}

const rawFiles = (cacheKey) => {
  const dir = join(RAW_DIR, cacheKey);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^raw(_\d+)?\.png$/.test(f))
    .sort((a, b) => parseInt(a.replace(/\D+/g, '') || '0', 10) - parseInt(b.replace(/\D+/g, '') || '0', 10));
};

/** 4x contact sheet of every candidate (snapped to the lane palette, binary alpha) with index + trimmed size labels. */
function buildContactSheet(j, scale = 4) {
  const files = rawFiles(j.cacheKey);
  if (!files.length) return null;
  const pal = buildPaletteEntries(PALETTES[j.palKey]);
  const cells = files.map((f) => {
    const img = snapToPalette(binaryAlpha(readPng(join(RAW_DIR, j.cacheKey, f))), pal);
    const b = bbox(img);
    return { f, img, b };
  });
  const cw = j.w * scale + 12, ch = j.h * scale + 26;
  const cols = Math.min(8, Math.ceil(Math.sqrt(cells.length * (ch / cw))) + 1, cells.length);
  const rows = Math.ceil(cells.length / cols);
  const sheet = blank(cols * cw, rows * ch + 24, [20, 24, 34, 255]);
  drawText(sheet, `${j.cacheKey} ${files.length}`, 6, 6, 2, [240, 244, 250]);
  const bg = j.pack === 's4' ? [[196, 150, 96], [176, 132, 82]] : [[214, 226, 238], [188, 204, 220]];
  cells.forEach(({ f, img, b }, i) => {
    const x0 = (i % cols) * cw, y0 = 24 + ((i / cols) | 0) * ch;
    for (let y = 0; y < ch - 18; y++) for (let x = 0; x < cw; x++) {
      fillRect(sheet, x0 + x, y0 + 18 + y, 1, 1, bg[((x >> 3) + (y >> 3)) & 1]);
    }
    drawText(sheet, `${f.replace(/\D+/g, '') || '0'} ${b ? `${b.w}X${b.h}` : '-'}`, x0 + 4, y0 + 4, 2, [245, 224, 150]);
    blit(sheet, scaleNearest(img, scale), x0 + 6, y0 + 22);
  });
  mkdirSync(SHEETS_DIR, { recursive: true });
  const out = join(SHEETS_DIR, `${j.cacheKey}.png`);
  writePng(out, sheet);
  return out;
}

// ── Budget-guarded sequential runner ────────────────────────────────────────────────────────────────────────────────
function laneSpent() {
  if (!existsSync(LEDGER)) return 0;
  let total = 0;
  for (const line of readFileSync(LEDGER, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const rec = JSON.parse(line);
    if (rec.usage?.type !== 'generations') throw new Error(`ABORT: non-generation usage in ledger: ${JSON.stringify(rec)}`);
    total += rec.usage.generations ?? 0;
  }
  return total;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const balLine = (b) => `sub=${b.subscription?.generations} usd=${JSON.stringify(b.credits?.usd ?? b.credits)}`;

async function runGenerate(keys) {
  const { generateCached, getBalance, pngFileToApiImage } = await import('./pixellab.mjs');
  const refImages = (j) => {
    const r = VARIANT_REFS[j.cacheKey];
    if (!r) return {};
    const file = join(packDir(r.pack), 'pl_sources', `${r.id}.png`);
    if (!existsSync(file)) throw new Error(`${j.cacheKey}: curate ${r.id} before generating its variants`);
    const im = readPng(file);
    return { reference_images: [{ image: pngFileToApiImage(file), size: { width: im.width, height: im.height }, usage_description: r.use }] };
  };
  const selected = keys.length ? JOBS.filter((j) => keys.includes(j.cacheKey)) : JOBS;
  if (keys.length && selected.length !== keys.length) throw new Error(`Unknown job key(s): ${keys.join(', ')}`);
  mkdirSync(RAW_DIR, { recursive: true });
  const start = await getBalance();
  const usd0 = JSON.stringify(start.credits?.usd ?? start.credits);
  console.log(`[w2b] start spent=${laneSpent()}/${LANE_CAP} ${balLine(start)}`);
  for (const j of selected) {
    if (existsSync(join(RAW_DIR, j.cacheKey, 'meta.json'))) {
      console.log(`  CACHED ${j.cacheKey} -> ${buildContactSheet(j)}`);
      continue;
    }
    let meta = null;
    for (let attempt = 0; attempt <= 4; attempt++) {
      const spent = laneSpent();
      if (spent + EST_COST > LANE_CAP) throw new Error(`LANE CAP: spent=${spent} + ${EST_COST} > ${LANE_CAP} before ${j.cacheKey}`);
      const bal = await getBalance();
      const left = bal.subscription?.generations ?? 0;
      if (!(left >= EST_COST + MIN_LEFT)) throw new Error(`BALANCE FLOOR: sub=${left} < ${EST_COST} + ${MIN_LEFT} before ${j.cacheKey}`);
      if (JSON.stringify(bal.credits?.usd ?? bal.credits) !== usd0) throw new Error(`USD CREDIT CHANGED (${usd0} -> ${balLine(bal)}) before ${j.cacheKey}`);
      console.log(`  CALL ${j.cacheKey} ${j.w}x${j.h} spent=${spent}/${LANE_CAP} ${balLine(bal)} attempt=${attempt + 1}`);
      try {
        const style = join(REPO_ROOT, STYLE[j.pack]);
        const st = readPng(style);
        meta = await generateCached({
          cacheKey: j.cacheKey,
          endpoint: '/generate-image-v2',
          mode: 'async-image',
          rawDir: RAW_DIR,
          body: {
            description: j.description,
            image_size: { width: j.w, height: j.h },
            no_background: true,
            style_image: { image: pngFileToApiImage(style), size: { width: st.width, height: st.height } },
            style_options: { color_palette: false, outline: true, detail: true, shading: true },
            target_palette: { colors: PALETTES[j.palKey], max_colors: 16 },
            seed: VARIANT_REFS[j.cacheKey]?.seed ?? j.seed,
            ...refImages(j),
          },
        });
        break;
      } catch (err) {
        // Retry only a refused submission (429 / 5xx on the POST itself): a failure while polling an accepted job is
        // never resubmitted, so a job is never billed twice. 400 / 402 / 422 are never retried.
        const postFailed = /PixelLab API POST /.test(String(err.message));
        const retryable = postFailed && (err.status === 429 || (err.status >= 500 && err.status < 600));
        if (!retryable || attempt === 4) throw err;
        const wait = 4000 * 2 ** attempt;
        console.warn(`  RETRY ${j.cacheKey} status=${err.status} in ${wait / 1000}s`);
        await sleep(wait);
      }
    }
    for (const u of meta.usage ?? []) {
      if (u.type !== 'generations') throw new Error(`ABORT: non-generation usage for ${j.cacheKey}: ${JSON.stringify(u)}`);
    }
    console.log(`  OK ${j.cacheKey}: ${meta.files.length} candidates usage=${JSON.stringify(meta.usage)} spent=${laneSpent()}/${LANE_CAP} -> ${buildContactSheet(j)}`);
  }
  const end = await getBalance();
  console.log(`[w2b] done spent=${laneSpent()}/${LANE_CAP} ${balLine(end)}`);
  if (JSON.stringify(end.credits?.usd ?? end.credits) !== usd0) throw new Error(`USD CREDIT CHANGED: ${usd0} -> ${balLine(end)}`);
}

// ── Cleaning helpers (shared by --curate and the candidate sheets) ──────────────────────────────────────────────────
function binaryAlpha(img) {
  const out = { width: img.width, height: img.height, data: Uint8Array.from(img.data) };
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] >= 128) out.data[i + 3] = 255;
    else out.data[i] = out.data[i + 1] = out.data[i + 2] = out.data[i + 3] = 0;
  }
  return out;
}
function snapToPalette(img, entries) {
  const out = { width: img.width, height: img.height, data: Uint8Array.from(img.data) };
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] === 0) continue;
    const lab = rgbToOklab(out.data[i], out.data[i + 1], out.data[i + 2]);
    let best = entries[0], bd = Infinity;
    for (const e of entries) { const d = oklabDistSq(lab, e.lab, 1.15); if (d < bd) { bd = d; best = e; } }
    out.data.set(best.rgb, i);
  }
  return out;
}

/** 8-connected components of opaque pixels, largest first. */
function components(img) {
  const { width: w, height: h, data } = img;
  const seen = new Uint8Array(w * h);
  const out = [];
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || data[i * 4 + 3] === 0) continue;
    const comp = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const k = stack.pop();
      comp.push(k);
      const x = k % w, y = (k / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (!seen[n] && data[n * 4 + 3]) { seen[n] = 1; stack.push(n); }
      }
    }
    out.push(comp);
  }
  return out.sort((a, b) => b.length - a.length);
}
/** Drop detached specks: keep the main body and any island of at least `minIsland` px (wreck debris). */
function dropSpecks(img, minIsland) {
  const out = { width: img.width, height: img.height, data: Uint8Array.from(img.data) };
  const comps = components(out);
  comps.forEach((c, i) => { if (i > 0 && c.length < minIsland) for (const k of c) out.data.fill(0, k * 4, k * 4 + 4); });
  return out;
}
/** Merge the least-used colours into their nearest kept neighbour until at most `max` remain. */
function capColours(img, max) {
  const out = { width: img.width, height: img.height, data: Uint8Array.from(img.data) };
  const count = new Map();
  for (let i = 0; i < out.data.length; i += 4) if (out.data[i + 3]) { const k = rgbToHex(out.data[i], out.data[i + 1], out.data[i + 2]); count.set(k, (count.get(k) ?? 0) + 1); }
  const lab = (hx) => rgbToOklab(parseInt(hx.slice(1, 3), 16), parseInt(hx.slice(3, 5), 16), parseInt(hx.slice(5, 7), 16));
  while (count.size > max) {
    const [drop] = [...count].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1))[0];
    count.delete(drop);
    let best = null, bd = Infinity;
    for (const k of count.keys()) { const d = oklabDistSq(lab(drop), lab(k), 1.15); if (d < bd) { bd = d; best = k; } }
    const rgb = [parseInt(best.slice(1, 3), 16), parseInt(best.slice(3, 5), 16), parseInt(best.slice(5, 7), 16)];
    for (let i = 0; i < out.data.length; i += 4) {
      if (out.data[i + 3] && rgbToHex(out.data[i], out.data[i + 1], out.data[i + 2]) === drop) { out.data.set(rgb, i); count.set(best, count.get(best) + 1); }
    }
  }
  return out;
}
/**
 * Zero orphans under the art-bible definition (every opaque pixel shares its colour with an 8-neighbour): an orphan
 * takes the most common colour among its opaque 8-neighbours (nearest in OKLab on ties); a fully isolated pixel is
 * cleared. Iterates to a fixed point.
 */
function fixOrphans(img) {
  const out = { width: img.width, height: img.height, data: Uint8Array.from(img.data) };
  const { width: w, height: h, data } = out;
  const key = (o) => (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  for (let pass = 0; pass < 12; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (!data[o + 3]) continue;
      const c = key(o);
      const tally = new Map();
      let same = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = (ny * w + nx) * 4;
        if (!data[q + 3]) continue;
        const k = key(q);
        if (k === c) same = true;
        tally.set(k, (tally.get(k) ?? 0) + 1);
      }
      if (same) continue;
      changed++;
      if (!tally.size) { data.fill(0, o, o + 4); continue; }
      const cl = rgbToOklab(data[o], data[o + 1], data[o + 2]);
      let best = 0, bs = -Infinity;
      for (const [k, n] of tally) {
        const d = oklabDistSq(cl, rgbToOklab((k >> 16) & 255, (k >> 8) & 255, k & 255), 1);
        const score = n * 4 - Math.sqrt(d) * 3;
        if (score > bs || (score === bs && k < best)) { bs = score; best = k; }
      }
      data[o] = (best >> 16) & 255; data[o + 1] = (best >> 8) & 255; data[o + 2] = best & 255;
    }
    if (!changed) break;
  }
  return out;
}

/** Art-bible metrics, matching tests/render/coreS{4,5}BossArtBible.test.ts (`inspect`). */
export function partStats(img) {
  const { width: w, height: h, data } = img;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? [0, 0, 0, 0] : [...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)]);
  const colours = new Set();
  let semi = 0, orphans = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0, vMin = 1, vMax = 0, tan = 0, n = 0, magenta = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b, a] = at(x, y);
    if (!a) continue;
    n++;
    if (a !== 255) semi++;
    colours.add(rgbToHex(r, g, b));
    if (isForbiddenMagenta(r, g, b)) magenta++;
    let same = false;
    for (let oy = -1; oy <= 1 && !same; oy++) for (let ox = -1; ox <= 1; ox++) {
      if (!ox && !oy) continue;
      const q = at(x + ox, y + oy);
      if (q[3] && q[0] === r && q[1] === g && q[2] === b) { same = true; break; }
    }
    if (!same) orphans++;
    const open = (dx, dy) => at(x + dx, y + dy)[3] === 0;
    const lit = open(-1, 0) || open(0, -1), sh = open(1, 0) || open(0, 1);
    const v = Math.max(r, g, b) / 255;
    if (r !== 0x0b || g !== 0x0d || b !== 0x1a) { vMin = Math.min(vMin, v); vMax = Math.max(vMax, v); }
    if (lit || sh) { edge++; if (v < 0.3) darkEdge++; }
    if (lit && !sh) { litN++; litV += v; }
    if (sh && !lit) { shN++; shV += v; }
    const hsv = rgbToHsv(r, g, b);
    if (hsv.h >= 25 && hsv.h <= 60 && hsv.s > 0.2 && hsv.s < 0.6 && v > 0.3) tan++;
  }
  return {
    w, h, opaque: n, colours: colours.size, semi, orphans, magenta,
    glass: [...colours].filter((c) => GLASS.has(c)).length,
    darkEdgeFrac: +(edge ? darkEdge / edge : 0).toFixed(3),
    litDelta: +((litN ? litV / litN : 0) - (shN ? shV / shN : 0)).toFixed(3),
    vRange: +(vMax - vMin).toFixed(3),
    tanFrac: +(n ? tan / n : 0).toFixed(4),
  };
}

/**
 * Selective outline for the top-left key light: boundary pixels facing the lower-right become the `#0b0d1a` outline;
 * boundary pixels facing the upper-left that are dark (V < 0.3, PixelLab draws a full outline) take the first tone of
 * their inward neighbour's own ramp at V >= 0.3, so lit rims stay in their material instead of going black.
 */
function selectiveOutline(img, palette, shadowThreshold) {
  const { width: w, height: h, data } = img;
  const out = { width: w, height: h, data: Uint8Array.from(data) };
  const allowed = new Set(palette);
  const op = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] > 0;
  const hexAt = (x, y) => rgbToHex(...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 3));
  const vOf = (hx) => Math.max(parseInt(hx.slice(1, 3), 16), parseInt(hx.slice(3, 5), 16), parseInt(hx.slice(5, 7), 16)) / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!op(x, y)) continue;
    if (op(x - 1, y) && op(x + 1, y) && op(x, y - 1) && op(x, y + 1)) continue;
    let nx = 0, ny = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && !op(x + dx, y + dy)) { nx += dx; ny += dy; }
    const len = Math.hypot(nx, ny) || 1;
    const dot = ((nx + ny) / len) * Math.SQRT1_2;
    const o = (y * w + x) * 4;
    if (dot >= shadowThreshold) { out.data.set([11, 13, 26], o); continue; }
    if (dot > -0.15 || vOf(hexAt(x, y)) >= 0.3) continue;
    // walk inward (against the outward normal) to the first non-outline material pixel
    const sx = -Math.sign(Math.round(nx / len)), sy = -Math.sign(Math.round(ny / len));
    let inner = null;
    for (let k = 1; k <= 3 && !inner; k++) {
      const ix = x + sx * k, iy = y + sy * k;
      if (!op(ix, iy)) break;
      const hx = hexAt(ix, iy);
      if (hx !== '#0b0d1a') inner = hx;
    }
    if (!inner) continue;
    const ramp = RAMPS.find((r) => r.includes(inner));
    if (!ramp) continue;
    const rim = ramp.slice(ramp.indexOf(inner)).find((c) => vOf(c) >= 0.3 && allowed.has(c));
    if (rim) out.data.set([parseInt(rim.slice(1, 3), 16), parseInt(rim.slice(3, 5), 16), parseInt(rim.slice(5, 7), 16)], o);
  }
  return out;
}

/** Raw PixelLab candidate -> committed native-1x source (binary alpha, pack palette, <= 16 colours, 0 orphans). */
export function cleanCandidate(raw, c) {
  const entries = buildPaletteEntries(PALETTES[c.pal]);
  let img = binaryAlpha(raw);
  img = dropSpecks(img, c.minIsland ?? 1e9);
  img = snapToPalette(img, entries);
  img = capColours(img, c.maxColors ?? 16);
  img = selectiveOutline(img, PALETTES[c.pal], c.shadowThreshold ?? 0.05);
  img = fixOrphans(img);
  img = dropSpecks(img, c.minIsland ?? 1e9);
  const b = bbox(img);
  return crop(img, b);
}

function runCurate(ids) {
  const picks = Object.entries(CURATION).filter(([id]) => !ids.length || ids.includes(id));
  if (!picks.length) throw new Error('No curated picks (fill CURATION after inspecting the contact sheets)');
  for (const [id, c] of picks) {
    const job = JOBS.find((j) => j.cacheKey === c.cacheKey);
    if (!job) throw new Error(`${id}: unknown cacheKey ${c.cacheKey}`);
    const raw = readPng(join(RAW_DIR, c.cacheKey, `raw_${c.index}.png`));
    const img = cleanCandidate(raw, c);
    const out = join(packDir(job.pack), 'pl_sources', `${id}.png`);
    writePng(out, img);
    console.log(`  ${id} <- ${c.cacheKey}/raw_${c.index}: ${JSON.stringify(partStats(img))}`);
  }
}

// ── Build / check (offline: committed pl_sources + nb3_sources only) ──────────────────────────────────────────────────
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** Rebuild one pack in memory exactly as `buildCoreS{4,5}Boss.ts` + `apply_nb3_boss.mjs` write it. */
async function rebuildInMemory(k) {
  const mod = await import(pathToFileURL(join(REPO_ROOT, PACKS[k].builder)).href);
  const { png, manifestText } = mod.buildPack();
  const manifest = JSON.parse(manifestText);
  const sheet = decodePng(Buffer.from(png));
  const byId = new Map(manifest.sprites.map((e) => [e.id, e]));
  const nb3 = join(packDir(k), 'nb3_sources');
  for (const f of readdirSync(nb3).filter((x) => x.endsWith('.png')).sort()) {
    const e = byId.get(f.replace(/\.png$/, ''));
    if (!e) throw new Error(`${PACKS[k].name}: nb3_sources/${f} has no sprite`);
    const ov = readPng(join(nb3, f));
    if (ov.width !== e.w || ov.height !== e.h) throw new Error(`${PACKS[k].name}/${f}: size drift`);
    for (let y = 0; y < e.h; y++) sheet.data.set(ov.data.subarray(y * e.w * 4, (y + 1) * e.w * 4), ((e.y + y) * sheet.width + e.x) * 4);
  }
  const outPng = encodePng(sheet);
  manifest.imageSha256 = sha256(outPng);
  return { png: outPng, manifestText: `${JSON.stringify(manifest, null, 1)}\n`, manifest, sheet };
}

async function runBuild() {
  const { applyNb3BossPack } = await import('./bosses/apply_nb3_boss.mjs');
  for (const k of Object.keys(PACKS)) {
    execFileSync(process.execPath, [join(REPO_ROOT, PACKS[k].builder)], { cwd: REPO_ROOT, stdio: 'inherit' });
    const r = applyNb3BossPack(PACKS[k].name);
    console.log(`[build] ${r.packName}: ${r.applied.length} NB3 overlay(s), machineColors=${r.machineColors}, image=${r.sha256}, manifest=${r.manifestSha256}`);
  }
}

async function runCheck() {
  const { applyNb3BossPack } = await import('./bosses/apply_nb3_boss.mjs');
  let bad = 0;
  for (const k of Object.keys(PACKS)) {
    const dir = packDir(k);
    const { png, manifestText, manifest } = await rebuildInMemory(k);
    const curPng = readFileSync(join(dir, 'sheet.png'));
    const curMan = readFileSync(join(dir, 'manifest.json'));
    const okPng = Buffer.compare(Buffer.from(png), curPng) === 0;
    const okMan = Buffer.compare(Buffer.from(manifestText), curMan) === 0;
    if (!okPng || !okMan) bad++;
    const r = applyNb3BossPack(PACKS[k].name, { checkOnly: true });
    const ids = manifest.sprites.filter((e) => readdirSync(join(dir, 'pl_sources')).includes(`${e.id}.png`));
    console.log(`[check] ${PACKS[k].name}: sheet ${okPng ? 'OK' : 'DRIFT'} (${sha256(curPng)}), manifest ${okMan ? 'OK' : 'DRIFT'} (${sha256(curMan)}), ` +
      `NB3 check OK (${r.applied.length} overlays, machineColors=${r.machineColors}), pl parts: ${ids.map((e) => `${e.id} ${e.w}x${e.h}`).join(', ')}`);
  }
  if (bad) throw new Error(`${bad} pack(s) differ from the deterministic rebuild: run --build`);
}

// ── Annotated previews (3x): the parts alone and mounted on the real NB3 hulls ─────────────────────────────────────────
function spriteOf(sheet, manifest, id) {
  const e = manifest.sprites.find((s) => s.id === id);
  if (!e) throw new Error(`preview: missing ${id}`);
  return { e, img: crop(sheet, { x: e.x, y: e.y, w: e.w, h: e.h }) };
}
function ground(w, h, a, b) {
  const g = blank(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g.data.set([...(((x >> 4) + (y >> 4)) & 1 ? a : b), 255], (y * w + x) * 4);
  return g;
}
function put(scene, s, id, x, y) { const { e, img } = spriteOf(s.sheet, s.manifest, id); blit(scene, img, x - e.anchorX, y - e.anchorY); }
function shade(scene, s, id, x, y, alpha = 0.45) {
  const { e, img } = spriteOf(s.sheet, s.manifest, id);
  for (let yy = 0; yy < img.height; yy++) for (let xx = 0; xx < img.width; xx++) {
    if (img.data[(yy * img.width + xx) * 4 + 3] < 128) continue;
    const tx = x - e.anchorX + xx, ty = y - e.anchorY + yy;
    if (tx < 0 || ty < 0 || tx >= scene.width || ty >= scene.height) continue;
    const o = (ty * scene.width + tx) * 4;
    for (let c = 0; c < 3; c++) scene.data[o + c] = Math.round(scene.data[o + c] * (1 - alpha) + [11, 13, 26][c] * alpha);
  }
}
function labelled(img, text, scale) {
  const big = scaleNearest(img, scale);
  const out = blank(big.width, big.height + 16, [20, 24, 34, 255]);
  drawText(out, text, 4, 4, 2, [245, 224, 150]);
  blit(out, big, 0, 16);
  return out;
}
function hstack(imgs, gap = 8) {
  const W = imgs.reduce((a, m) => a + m.width + gap, gap), H = Math.max(...imgs.map((m) => m.height)) + gap * 2;
  const out = blank(W, H, [12, 14, 22, 255]);
  let x = gap;
  for (const m of imgs) { blit(out, m, x, gap); x += m.width + gap; }
  return out;
}
function vstack(imgs, gap = 8) {
  const W = Math.max(...imgs.map((m) => m.width)) + gap * 2, H = imgs.reduce((a, m) => a + m.height + gap, gap);
  const out = blank(W, H, [12, 14, 22, 255]);
  let y = gap;
  for (const m of imgs) { blit(out, m, gap, y); y += m.height + gap; }
  return out;
}

// Mirrors of the runtime rig constants (src/render/bossVisualsCore/s4Leviathan.ts, s5CryoCarrier.ts).
const S4_PROW = { hammer: [-47, 47], harpoon: [47, 50], deadDx: 4, deadDy: 2 };
async function runPreview(dir) {
  mkdirSync(dir, { recursive: true });
  const s4 = await rebuildInMemory('s4');
  const s5 = await rebuildInMemory('s5');
  const sand = [[201, 160, 106], [190, 150, 98]], snow = [[226, 236, 244], [212, 224, 236]];
  // S4 parts alone (4x)
  const s4ids = ['v8b_s4_prow_hammer', 'v8b_s4_prow_hammer_wreck', 'v8b_s4_prow_harpoon', 'v8b_s4_prow_harpoon_wreck', 'v8b_s4_fin'];
  const s5ids = ['v8b_s5_mirror', 'v8b_s5_mirror_cracked', 'v8b_s5_mirror_wreck', 'v8b_s5_pump', 'v8b_s5_pump_active', 'v8b_s5_pump_wreck'];
  const alone = (s, ids, bg) => hstack(ids.map((id) => {
    const { img } = spriteOf(s.sheet, s.manifest, id);
    const g = ground(img.width + 8, img.height + 8, ...bg);
    blit(g, img, 4, 4);
    return labelled(g, `${id.replace(/^v8b_s\d_/, '')} ${img.width}X${img.height}`, 4);
  }));
  writePng(join(dir, 's4-parts-4x.png'), alone(s4, s4ids, sand));
  writePng(join(dir, 's5-parts-4x.png'), alone(s5, s5ids, snow));

  // S4 in context: the two NB3 hulls with tracks, bridge, turrets and cores, prows on their bows.
  const scene4 = (state) => {
    const W = 260, H = 210, BX = 130, BY = 84;
    const g = ground(W, H, ...sand);
    const deadL = state === 'dead_l';
    if (state === 'submerged') {
      put(g, s4, 'v8b_s4_hull_r', BX, BY);
      put(g, s4, 'v8b_s4_prow_harpoon', BX + S4_PROW.harpoon[0], BY + S4_PROW.harpoon[1]);
      put(g, s4, 'v8b_s4_scorch_1', BX - 48, BY + 4);
      put(g, s4, 'v8b_s4_fin', BX - 48, BY + 6);
      return g;
    }
    shade(g, s4, deadL ? 'v8b_s4_shadow_dead_l' : 'v8b_s4_shadow_l', BX, BY + (deadL ? 2 : 0));
    shade(g, s4, 'v8b_s4_shadow_r', BX, BY);
    for (const [s, t] of [[-1, 'l'], [1, 'r']]) {
      if (deadL && s < 0) continue;
      for (const [k, tx] of [['o', 84], ['i', 18]]) put(g, s4, `v8b_s4_track_${t}${k}_0`, BX + s * tx, BY);
    }
    put(g, s4, deadL ? 'v8b_s4_dead_l' : 'v8b_s4_hull_l', BX, BY + (deadL ? 2 : 0));
    put(g, s4, 'v8b_s4_hull_r', BX, BY);
    const hammer = state === 'full' ? 'v8b_s4_prow_hammer' : 'v8b_s4_prow_hammer_wreck';
    const harpoon = state === 'harpoon_wreck' ? 'v8b_s4_prow_harpoon_wreck' : 'v8b_s4_prow_harpoon';
    put(g, s4, hammer, BX + S4_PROW.hammer[0] + (deadL ? S4_PROW.deadDx : 0), BY + S4_PROW.hammer[1] + (deadL ? S4_PROW.deadDy + 2 : 0));
    put(g, s4, harpoon, BX + S4_PROW.harpoon[0], BY + S4_PROW.harpoon[1]);
    put(g, s4, deadL ? 'v8b_s4_bridge_brk_l' : 'v8b_s4_bridge_intact', BX, BY);
    for (const [x, y, k] of [[-46, 18, 'f'], [-46, -18, 'r'], [46, 18, 'f'], [46, -18, 'r']]) {
      if (deadL && x < 0) continue;
      put(g, s4, `v8b_s4_t${k}_d08`, BX + x, BY + y);
    }
    if (!deadL) put(g, s4, 'v8b_s4_core_locked', BX - 34, BY);
    put(g, s4, 'v8b_s4_core_locked', BX + 34, BY);
    return g;
  };
  const states4 = [['full', 'FULL'], ['hammer_wreck', 'HAMMER PROW DOWN'], ['harpoon_wreck', 'HARPOON PROW DOWN'], ['dead_l', 'HAMMER DEAD'], ['submerged', 'HAMMER SUBMERGED']];
  writePng(join(dir, 's4-context-3x.png'), vstack([hstack(states4.slice(0, 3).map(([s, t]) => labelled(scene4(s), t, 3))), hstack(states4.slice(3).map(([s, t]) => labelled(scene4(s), t, 3)))]));

  // S5 in context: the NB3 carrier hull, the counter-lance, three mirrors on the 56 px ring and the pump on its wing rail.
  const scene5 = (state) => {
    const W = 270, H = 230, BX = 135, BY = 112;
    const g = ground(W, H, ...snow);
    shade(g, s5, 'v8b_s5_shadow', BX + 6, BY + 7, 0.4);
    put(g, s5, 'v8b_s5_hull', BX, BY);
    put(g, s5, 'v8b_s5_track_l_0', BX, BY);
    put(g, s5, 'v8b_s5_track_r_0', BX, BY);
    put(g, s5, 'v8b_s5_core_locked', BX, BY);
    put(g, s5, 'v8b_s5_pylon_r', BX + 68, BY + 20);
    put(g, s5, state === 'regrow' ? 'v8b_s5_pump_active' : state === 'pump_dead' ? 'v8b_s5_pump_wreck' : 'v8b_s5_pump', BX - 68, BY + 20);
    const ang = [0, 341, 682].map((a) => ((a + 64) / 1024) * Math.PI * 2);
    put(g, s5, 'v8b_s5_mortar_d08', BX + Math.round(Math.cos(2.4) * 44), BY + Math.round(Math.sin(2.4) * 44));
    ang.forEach((a, i) => {
      const x = BX + Math.round(Math.cos(a) * 56), y = BY + Math.round(Math.sin(a) * 56);
      const id = state === 'full' ? 'v8b_s5_mirror' : i === 0 ? (state === 'cracked' ? 'v8b_s5_mirror_cracked' : 'v8b_s5_mirror_wreck') : 'v8b_s5_mirror';
      put(g, s5, id, x, y);
    });
    return g;
  };
  const states5 = [['full', 'FULL RING'], ['cracked', 'MIRROR UNDER HALF HP'], ['regrow', 'MIRROR DOWN PUMP VENTING'], ['pump_dead', 'PUMP DOWN']];
  writePng(join(dir, 's5-context-3x.png'), vstack([hstack(states5.slice(0, 2).map(([s, t]) => labelled(scene5(s), t, 3))), hstack(states5.slice(2).map(([s, t]) => labelled(scene5(s), t, 3)))]));
  console.log(`[preview] -> ${dir}`);
}

async function main() {
  const args = process.argv.slice(2);
  const rest = (flag) => {
    const i = args.indexOf(flag);
    if (i < 0) return [];
    const out = [];
    for (let k = i + 1; k < args.length && !args[k].startsWith('--'); k++) out.push(args[k]);
    return out;
  };
  if (args.includes('--generate')) return runGenerate(rest('--generate'));
  if (args.includes('--sheets')) {
    const keys = rest('--sheets');
    for (const j of JOBS) if (!keys.length || keys.includes(j.cacheKey)) console.log(buildContactSheet(j));
    return undefined;
  }
  if (args.includes('--curate')) return runCurate(rest('--curate'));
  if (args.includes('--check')) await runCheck();
  else await runBuild();
  const pv = args.indexOf('--preview');
  if (pv >= 0) await runPreview(resolve(args[pv + 1] ?? join(RAW_DIR, 'preview')));
  return undefined;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(err.stack || String(err));
    process.exit(1);
  });
}
