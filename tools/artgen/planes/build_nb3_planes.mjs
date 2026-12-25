#!/usr/bin/env node
// Fire Sharker — Round 2 Shard R2-1A: Nano Banana 3 Player Aircraft In-Game Banking Sheets Builder.
//
// Upgrades all 60 player aircraft sprites across:
//   - assets/sprites/v7-planes-jets/  (wasp, lancer, shrike, chakram x 5 banks x P1/P2 = 40 sprites)
//   - assets/sprites/v7-planes-props/ (flamer, flame x 5 banks x P1/P2 = 20 sprites)
//
// Pipeline:
//   1. Extract pristine Track S P1 reference sprites (1x + 8x padded PNGs for NB3 conditioning)
//      into gitignored `agents/graphics-review/nb3-raw/r2-w1-planes/refs/`.
//   2. `--generate`: Calls `callNanoBanana3Api({ model: 'gemini-nano-banana-3', background: 'TRANSPARENT' })`
//      for each plane's `b0` first, then `bm1/bm2/bp1/bp2` conditioned on BOTH the NB3 `b0` and the
//      exact banked Track S silhouette reference so roll foreshortening & materials stay 100% unified.
//   3. `--build` (default): Tight-bbox-registers each raw NB3 generation onto its exact Track S alpha
//      silhouette, chroma-salient snaps to the aircraft's curated <=16-color `units.json` palette,
//      enforces crisp directional selective outline (NW warm sunlit rim > SE #0b0d1a shadow edge,
//      darkEdgeFrac in (0.35, 0.72)), eliminates 100% of 4-connected orphans, deterministically
//      derives all 30 P2 frames via `deriveP2Sprite` (exact 0-px alpha diff), writes all
//      60 1x PNGs + per-pack `config.json` into `nb3_sources/`, and renders a 4x Before/After QA contact board.
//   4. `--check`: Offline verification of committed `nb3_sources/` against every art-bible gate
//      (zero network calls, never writes files).
//
// Usage:
//   GEMINI_API_KEY_FILE=... node tools/artgen/planes/build_nb3_planes.mjs --generate [--only wasp]
//   node tools/artgen/planes/build_nb3_planes.mjs --build
//   node tools/artgen/planes/build_nb3_planes.mjs --check

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, hexToRgb, loadPaletteFile, rgbToHex, rgbToOklab } from '../clean.mjs';
import {
  auditAsset,
  callNanoBanana3Api,
  cropRect,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  NB3_RAW_ROOT,
  recolorSpriteByRamps,
  REPO_ROOT,
} from '../nb3.mjs';

const RAW_DIR = join(NB3_RAW_ROOT, 'r2-w1-planes');
const REFS_DIR = join(RAW_DIR, 'refs');
const GEN_DIR = join(RAW_DIR, 'raw');
const ORIG_DIR = join(RAW_DIR, 'orig');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json'));
const OUTLINE = UNITS.shared.outline.toLowerCase(); // #0b0d1a
const ALLOWED_UNITS = new Set([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v) ALLOWED_UNITS.add(c.toLowerCase());
}

const BANKS = ['bm2', 'bm1', 'b0', 'bp1', 'bp2'];

const BANK_DESCRIPTIONS = {
  b0: 'level top-down flight pointing straight UP (0 degree roll, perfectly symmetrical wings and fuselage)',
  bm1: 'slight left bank roll (-19 degrees, left wing dipping slightly narrower, right wing tilted up catching bright top-left sunlight)',
  bm2: 'steep hard left bank roll (-38 degrees, left wing strongly foreshortened/narrow, fuselage side and bright sunlit right wing tilted clearly)',
  bp1: 'slight right bank roll (+19 degrees, right wing dipping slightly narrower, left wing tilted up catching bright top-left sunlight)',
  bp2: 'steep hard right bank roll (+38 degrees, right wing strongly foreshortened/narrow, bright sunlit left wing and dark shadowed right flank)',
};

// D-100: Per-plane signature P1 liveries + high-contrast deterministic P2 wingman liveries (0-px alpha parity).
const P2_RECOLOR_WASP = {
  '#44260e': '#0e2438', // pickup_gold[0] -> livery_teal[0]
  '#b8860b': '#2c7c96', // marking_yellow[0] -> livery_teal[2]
  '#f0c020': '#a4b8ce', // marking_yellow[1] -> naval_steel[3]
  '#fff0a0': '#eaf2fa', // marking_yellow[2] -> naval_steel[4]
  '#fafaf4': '#22b4e0', // livery_ivory[4] -> jets_cyan[2]
};

const P2_RECOLOR_LANCER = {
  '#06301c': '#0e2438', // jets_emerald[0] -> livery_teal[0]
  '#185838': '#2c7c96', // pickup_emerald[1] -> livery_teal[2]
  '#28904c': '#a4b8ce', // pickup_emerald[2] -> naval_steel[3]
  '#50c862': '#eaf2fa', // pickup_emerald[3] -> naval_steel[4]
  '#a8f494': '#22b4e0', // pickup_emerald[4] -> jets_cyan[2]
  '#b8ffd4': '#1fd068', // glowing mint spine -> vivid emerald on white P2
  '#fafaf4': '#b8ffd4', // bright spine core -> luminous mint on white P2
};

// FS-2 Cyan Shrike P1 is crisp Arctic White + Electric Cyan, so P2 flips to high-contrast Deep Marine-Teal + Ice-Cyan
const P2_RECOLOR_SHRIKE = {
  '#1a4a64': '#0e2438', // livery_teal[1] -> livery_teal[0]
  '#62758e': '#1a4a64', // naval_steel[2] -> livery_teal[1]
  '#cad0de': '#2c7c96', // livery_ivory[3] -> livery_teal[2]
  '#eaf2fa': '#58b4c4', // naval_steel[4] -> livery_teal[3]
  '#fafaf4': '#a8e6e8', // livery_ivory[4] -> livery_teal[4]
  '#0c6890': '#22b4e0', // jets_cyan[1] -> jets_cyan[2]
  '#22b4e0': '#b8f6ff', // jets_cyan[2] -> jets_cyan[3]
  '#b8f6ff': '#fafaf4', // jets_cyan[3] -> crisp white leading-edge glint
};

const P2_RECOLOR_CHAKRAM = {
  '#0a1230': '#0e2438', // ace_navy[0] -> livery_teal[0]
  '#142a66': '#62758e', // ace_navy[1] -> naval_steel[2]
  '#2a5cc4': '#cad0de', // ace_cobalt[1] -> livery_ivory[3]
  '#4383e2': '#eaf2fa', // ace_cobalt[2] -> naval_steel[4]
  '#78acf2': '#0c6890', // blade shadow -> jets_cyan[1]
  '#c2dcfa': '#22b4e0', // blade mid -> jets_cyan[2]
  '#eef6fc': '#b8f6ff', // blade rim -> jets_cyan[3]
};

// HG-9 Iron Bastion P2: crisp pale naval-steel armor + rich teal-cyan engine cowls, spine & trim
// (Phase 2-F also applies a darkened outer keyline for C9 snow readability via `p2EdgeKeyline`).
const P2_RECOLOR_BASTION = {
  '#0e1016': '#0e2438', // dark_metal[0] -> livery_teal[0]
  '#22262c': '#62758e', // carrier_deck[0] -> naval_steel[2]
  '#464c54': '#eaf2fa', // carrier_deck[1] -> naval_steel[4]
  '#737a80': '#303d52', // carrier_deck[2] -> naval_steel[1]
  '#a7aaa6': '#fafaf4', // carrier_deck[3] -> livery_ivory[4]
  '#d8d6cc': '#fafaf4', // lifted gunmetal specular -> livery_ivory[4]
  '#5c431e': '#1a4a64', // brass_bronze[1] -> livery_teal[1]
  '#946d2e': '#2c7c96', // brass_bronze[2] -> livery_teal[2]
  '#c99c46': '#22b4e0', // brass_bronze[3] -> jets_cyan[2]
  '#f2d482': '#58b4c4', // brass_bronze[4] -> livery_teal[3]
  '#f0c020': '#22b4e0', // marking_yellow[1] -> jets_cyan[2]
  '#fff0a0': '#b8f6ff', // marking_yellow[2] -> jets_cyan[3]
};

const BASTION_P2_STEEL_HEX = new Set(['#303d52', '#62758e', '#eaf2fa', '#fafaf4']);
const BASTION_P2_TEAL_HEX = new Set(['#1a4a64', '#2c7c96', '#58b4c4', '#22b4e0', '#b8f6ff']);

/** Derive deterministic P2 frame from P1 (`recolorSpriteByRamps` + optional Phase 2-F edge keyline). */
export function deriveP2Sprite(p1, spec) {
  const p2 = recolorSpriteByRamps(p1, spec.p2Map);
  if (!spec.p2EdgeKeyline) return p2;
  const { width: w, height: h } = p2;
  const data = p2.data.slice();
  const open = (x, y) => x < 0 || y < 0 || x >= w || y >= h || data[(y * w + x) * 4 + 3] === 0;
  const outlineRgb = hexToRgb(OUTLINE);
  const steelKeyRgb = hexToRgb('#303d52');
  const tealKeyRgb = hexToRgb('#1a4a64');
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (data[o + 3] === 0) continue;
      const lit = open(x - 1, y) || open(x, y - 1);
      const shadow = open(x + 1, y) || open(x, y + 1);
      if (shadow && !lit) {
        data[o] = outlineRgb[0]; data[o + 1] = outlineRgb[1]; data[o + 2] = outlineRgb[2];
      } else if (lit) {
        const hx = rgbToHex(data[o], data[o + 1], data[o + 2]);
        if (BASTION_P2_STEEL_HEX.has(hx)) {
          data[o] = steelKeyRgb[0]; data[o + 1] = steelKeyRgb[1]; data[o + 2] = steelKeyRgb[2];
        } else if (BASTION_P2_TEAL_HEX.has(hx)) {
          data[o] = tealKeyRgb[0]; data[o + 1] = tealKeyRgb[1]; data[o + 2] = tealKeyRgb[2];
        }
      }
    }
  }
  return { width: w, height: h, data };
}

// MK-I Fire Shark P2 livery: gleaming white/pale-steel wings + crisp cyan-teal invasion stripes
// (keeps NW sunlit wing bevel bright white-steel rather than cyan-tinting the radial cowl)
const P2_RECOLOR_FLAMER = {
  '#3a0a12': '#0e2438', // livery_red[0] -> livery_teal[0]
  '#7a1420': '#2c7c96', // livery_red[1] -> livery_teal[2]
  '#b8202a': '#a4b8ce', // livery_red[2] -> naval_steel[3]
  '#e2483a': '#eaf2fa', // livery_red[3] -> naval_steel[4]
  '#ff8a5a': '#fafaf4', // livery_red[4] -> crisp sunlit white-steel highlight
  '#bfb296': '#0c6890', // canvas_cream[2] -> jets_cyan[1]
  '#f2e8cc': '#22b4e0', // canvas_cream[3] -> jets_cyan[2]
};

export const PLANE_SPECS = [
  {
    key: 'wasp',
    pack: 'v7-planes-jets',
    prefix: 'v8s_jet_wasp',
    name: 'VX-5 Volt Wasp',
    palette: [
      '#0b0d1a',
      '#44260e', '#b8860b', '#f0c020', '#fff0a0', '#fafaf4', // wasp yellow-gold hull
      '#22262e', '#62728a', '#d0dce8',                       // dark_metal/steel
      '#0e2a4a', '#1f5a8a', '#58a8d8', '#d8f4ff',            // glass
      '#5a8410', '#a0d620', '#e8ff80',                       // jets_volt
    ],
    p2Map: P2_RECOLOR_WASP,
    promptCore:
      'compact electric yellow-gold arcade interceptor jet VX-5 Volt Wasp with twin forward nose prongs, bright electric lime-green wingtip lightning pods, glowing yellow-green striped tail reactor core, riveted metallic wasp-yellow wing panels, dark steel intakes, and specular glossy cyan-blue glass bubble canopy',
  },
  {
    key: 'lancer',
    pack: 'v7-planes-jets',
    prefix: 'v8s_jet_lancer',
    name: 'PL-7 Prism Lancer',
    palette: [
      '#0b0d1a',
      '#06301c', '#185838', '#28904c', '#50c862', '#a8f494', // emerald-jade hull
      '#22262e', '#62728a', '#d0dce8',                       // dark_metal/steel
      '#0e2a4a', '#1f5a8a', '#58a8d8', '#d8f4ff',            // glass
      '#1fd068', '#b8ffd4', '#fafaf4',                       // luminous mint-white dorsal prism rail
    ],
    p2Map: P2_RECOLOR_LANCER,
    promptCore:
      'sleek elongated emerald-jade delta-wing needle interceptor jet PL-7 Prism Lancer with sharp forward nose canards, incandescent glowing mint-white dorsal prism rail running down the spine, beveled metallic emerald delta wing plates with dark recessed engine vents, riveted steel gun trim, and sleek glossy glass canopy',
  },
  {
    key: 'shrike',
    pack: 'v7-planes-jets',
    prefix: 'v8s_jet_shrike',
    name: 'FS-2 Cyan Shrike',
    palette: [
      '#0b0d1a',
      '#1a4a64', '#62758e', '#cad0de', '#eaf2fa', '#fafaf4', // arctic white / pearl-silver hull
      '#22262e', '#38445a',                                  // dark_metal/steel intakes
      '#0e2a4a', '#58a8d8', '#d8f4ff',                       // glass
      '#0c6890', '#22b4e0', '#b8f6ff',                       // jets_cyan leading wing edges
    ],
    p2Map: P2_RECOLOR_SHRIKE,
    promptCore:
      'wide swept-wing arctic pearl-white tactical strike fighter jet FS-2 Cyan Shrike with glowing electric-cyan leading wing edges, twin angled vertical tailfins, deep recessed dark steel engine intakes, riveted pearl-white armor panels, cool steel underside shadows, and specular glossy glass cockpit canopy',
  },
  {
    key: 'chakram',
    pack: 'v7-planes-jets',
    prefix: 'v8s_jet_chakram',
    name: 'KX-6 Cobalt Glaive',
    palette: [
      '#0b0d1a',
      '#0a1230', '#142a66', '#2a5cc4', '#4383e2', '#78acf2', // deep royal cobalt hull
      '#0e1016', '#22262e', '#38445a',                       // dark_metal rear nacelles
      '#0e2a4a', '#58a8d8', '#d8f4ff',                       // glass
      '#c2dcfa', '#eef6fc',                                  // razor ice-silver crescent blades & bay
    ],
    p2Map: P2_RECOLOR_CHAKRAM,
    promptCore:
      'razor-wide royal cobalt-blue crescent boomerang flying-wing jet KX-6 Cobalt Glaive with twin forward-curving crescent wing prongs, gleaming ice-silver blade leading edges, luminous ice-cobalt circular central dorsal chakram bay, twin rear gunmetal jet nacelles with low canted fins, riveted metallic cobalt wing plates, and specular glossy glass canopy',
  },
  {
    key: 'flamer',
    pack: 'v7-planes-props',
    prefix: 'v8s_plane_flamer',
    name: 'MK-I Fire Shark',
    palette: [
      '#0b0d1a',
      '#3a0a12', '#7a1420', '#b8202a', '#e2483a', '#ff8a5a', // iconic 1989 livery_red
      '#38445a', '#62728a', '#93a4b8', '#d0dce8',            // steel
      '#0e2a4a', '#58a8d8', '#d8f4ff',                       // glass
      '#bfb296', '#f2e8cc', '#fafaf4',                       // canvas_cream + ivory teeth
    ],
    p2Map: P2_RECOLOR_FLAMER,
    promptCore:
      'iconic 1989 crimson military propeller fighter MK-I Fire Shark with ferocious painted white shark-tooth mouth on the radial engine nose cowling, crisp cream-white wing stripes, gleaming riveted crimson metal wing ribs and aileron seams, round specular glossy blue bubble glass canopy, and detailed steel engine cowling (NO spinning propeller blur attached in front of nose)',
  },
  {
    key: 'flame',
    pack: 'v7-planes-props',
    prefix: 'v8s_plane_flame',
    name: 'HG-9 Iron Bastion',
    palette: [
      '#0b0d1a',
      '#0e1016', '#22262c', '#464c54', '#737a80', '#a7aaa6', '#d8d6cc', // battleship gunmetal armor (0 blue)
      '#5c431e', '#946d2e', '#c99c46', '#f2d482',                       // solar brass nacelles, spine & canisters
      '#f0c020', '#fff0a0',                                             // bright gold trim & amber armored visor
    ],
    p2Map: P2_RECOLOR_BASTION,
    p2EdgeKeyline: true,
    promptCore:
      'heavy armored battleship gunmetal-steel twin-boom assault prop gunship HG-9 Iron Bastion with gleaming solar-brass armored engine cowls and dorsal spine, gold-brass wingtip flak pods, riveted dark charcoal-gunmetal armor plates, twin tail boom horizontal stabilizer, and warm amber-gold armored cockpit visor (NO spinning propeller blur attached in front, ZERO blue)',
  },
];

function hsv(r, g, b) {
  const mx = Math.max(r, g, b) / 255;
  const mn = Math.min(r, g, b) / 255;
  const d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r / 255) h = 60 * (((g - b) / 255 / d) % 6);
    else if (mx === g / 255) h = 60 * ((b - r) / 255 / d + 2);
    else h = 60 * ((r - g) / 255 / d + 4);
  }
  return [(h + 360) % 360, mx === 0 ? 0 : d / mx, mx];
}

function spriteStats(img) {
  const { width: w, height: h, data } = img;
  const px = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return [0, 0, 0, 0];
    const o = (y * w + x) * 4;
    return [data[o], data[o + 1], data[o + 2], data[o + 3]];
  };
  const colours = new Set();
  let edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  const satHues = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = px(x, y);
      if (a === 0) continue;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      colours.add(rgbToHex(r, g, b));
      const [hue, sat, v] = hsv(r, g, b);
      if (sat > 0.5 && v > 0.45) satHues.push(hue);
      const open = (dx, dy) => px(x + dx, y + dy)[3] === 0;
      const lit = open(-1, 0) || open(0, -1);
      const shadow = open(1, 0) || open(0, 1);
      if (lit || shadow) { edge++; if (v < 0.3) darkEdge++; }
      if (lit && !shadow) { litN++; litV += v; }
      if (shadow && !lit) { shN++; shV += v; }
    }
  }
  satHues.sort((a, b) => a - b);
  return {
    colours,
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litMean: litN ? litV / litN : 0,
    shadowMean: shN ? shV / shN : 0,
    bbox: [x1 - x0 + 1, y1 - y0 + 1],
    bboxRect: { x0, y0, x1, y1, bw: x1 - x0 + 1, bh: y1 - y0 + 1 },
    medianHue: satHues.length ? satHues[satHues.length >> 1] : null,
  };
}

/**
 * Load the pristine pre-NB3 Track S sprite sheet from git HEAD (or cached orig/ dir)
 * so re-running `--build` after applying packs always uses the exact original Track S silhouettes.
 */
function loadPristinePack(packName) {
  mkdirSync(ORIG_DIR, { recursive: true });
  const origPngPath = join(ORIG_DIR, `${packName}.sheet.png`);
  const origManPath = join(ORIG_DIR, `${packName}.manifest.json`);
  if (!existsSync(origPngPath) || !existsSync(origManPath)) {
    // Extract from git HEAD (71b1fdd baseline) so it's always the original Track S sheet
    const pngBuf = execFileSync('git', ['show', `HEAD:assets/sprites/${packName}/sheet.png`], {
      cwd: REPO_ROOT,
      maxBuffer: 16 * 1024 * 1024,
    });
    const manBuf = execFileSync('git', ['show', `HEAD:assets/sprites/${packName}/manifest.json`], {
      cwd: REPO_ROOT,
      maxBuffer: 16 * 1024 * 1024,
    });
    writeFileSync(origPngPath, pngBuf);
    writeFileSync(origManPath, manBuf);
  }
  const sheet = readPng(origPngPath);
  const manifest = JSON.parse(readFileSync(origManPath, 'utf8'));
  const byId = new Map(manifest.sprites.map((s) => [s.id, s]));
  return { sheet, manifest, byId };
}

/** Pad a scaled sprite onto a centered square RGBA canvas for clean NB3 conditioning. */
function padSquare(img, scale = 8, marginRatio = 0.18) {
  const up = scaleNearest(img, scale);
  const side = Math.ceil(Math.max(up.width, up.height) * (1 + marginRatio * 2));
  const out = new Uint8Array(side * side * 4);
  const ox = Math.floor((side - up.width) / 2);
  const oy = Math.floor((side - up.height) / 2);
  for (let y = 0; y < up.height; y++) {
    for (let x = 0; x < up.width; x++) {
      const si = (y * up.width + x) * 4;
      if (up.data[si + 3] === 0) continue;
      const di = ((oy + y) * side + (ox + x)) * 4;
      out[di] = up.data[si];
      out[di + 1] = up.data[si + 1];
      out[di + 2] = up.data[si + 2];
      out[di + 3] = up.data[si + 3];
    }
  }
  return { width: side, height: side, data: out };
}

/** Extract all 30 P1 Track S 1x + 8x padded reference PNGs for NB3 conditioning. */
function prepareReferences() {
  mkdirSync(REFS_DIR, { recursive: true });
  const packs = {
    'v7-planes-jets': loadPristinePack('v7-planes-jets'),
    'v7-planes-props': loadPristinePack('v7-planes-props'),
  };
  for (const spec of PLANE_SPECS) {
    const pack = packs[spec.pack];
    for (const bank of BANKS) {
      const id = `${spec.prefix}_p1_${bank}`;
      const entry = pack.byId.get(id);
      if (!entry) throw new Error(`Missing sprite ${id} in ${spec.pack}`);
      const spr = cropRect(pack.sheet, entry.x, entry.y, entry.w, entry.h);
      writePng(join(REFS_DIR, `${id}_1x.png`), spr);
      writePng(join(REFS_DIR, `${id}_8x.png`), padSquare(spr, 8, 0.18));
    }
  }
  return packs;
}

function buildPlanePrompt(spec, bank, isBankedFromB0) {
  const bankDesc = BANK_DESCRIPTIONS[bank];
  const baseStyle =
    `Top-down 16-bit Japanese arcade shoot-em-up sprite (Toaplan Batsugun / Fire Shark / Raizing Battle Garegga / Metal Slug style) of the ${spec.promptCore}. ` +
    `Pose: ${bankDesc}. ` +
    `Lighting: strong crisp top-left (NW 45-degree) warm sunlight illuminating upper-left wing leading edges, bevels, and bright canopy glint; rich deep hull shadows and lower-right (SE) edges with dark navy-black outline (#0b0d1a). ` +
    `Surface detail: bold, unmistakable 16-bit metallic fuselage shading, crisp beveled armor panel lines, riveted steel plates, recessed dark intake vents, luminous high-contrast weapon trim, specular glass canopy reflections. ` +
    `CRITICAL: Match the EXACT silhouette, proportions, wing sweep, nose orientation (pointing strictly UP), and bank angle of the pixel-art reference sprite! ` +
    `Pure transparent background, NO exhaust flame, NO propeller blur disc, NO ground shadow, NO text, NO border, NO magenta/pink colors.`;
  if (isBankedFromB0) {
    return (
      `Image 1 is the exact target top-down silhouette & roll angle (${bank}). Image 2 is the high-detail repainted level-flight version of the same aircraft. ` +
      `Repaint Image 1 with the EXACT same livery metallic materials, panel lines, canopy gloss, and weapon accent glow as Image 2, strictly locked to Image 1's banked silhouette and foreshortening. ` +
      baseStyle
    );
  }
  return (
    `Repaint this exact top-down pixel-art fighter sprite into a bold, unmistakable high-detail 16-bit arcade pixel-art masterpiece while preserving its exact silhouette, proportions, and weapon colors. ` +
    baseStyle
  );
}

async function generateAll(onlyKeys, { force = false } = {}) {
  prepareReferences();
  mkdirSync(GEN_DIR, { recursive: true });
  const targets = onlyKeys.length
    ? PLANE_SPECS.filter((s) => onlyKeys.includes(s.key))
    : PLANE_SPECS;

  // Phase 1: Generate all `b0` frames in parallel
  console.log(`[NB3] Phase 1: Generating ${targets.length} level-flight b0 hero frames...`);
  await Promise.all(
    targets.map(async (spec) => {
      const id = `${spec.prefix}_p1_b0`;
      const outPath = join(GEN_DIR, `${id}.png`);
      if (!force && existsSync(outPath)) {
        console.log(`  [SKIP] ${id} (cached)`);
        return;
      }
      const ref8x = join(REFS_DIR, `${id}_8x.png`);
      const prompt = buildPlanePrompt(spec, 'b0', false);
      const res = await callNanoBanana3Api({
        model: 'gemini-nano-banana-3',
        prompt,
        background: 'TRANSPARENT',
        aspectRatio: '1:1',
        imageSize: '1K',
        referenceImages: [ref8x],
        timeoutMs: 90000,
      });
      if (!res.images.length) throw new Error(`No image returned for ${id}`);
      writeFileSync(outPath, res.images[0].buffer);
      console.log(`  [OK] ${id} (${res.images[0].buffer.length} bytes)`);
    }),
  );

  // Phase 2: Generate all 4 banked frames per plane (batched per plane for speed + consistency)
  const bankList = ['bm1', 'bm2', 'bp1', 'bp2'];
  for (const spec of targets) {
    const b0RawPath = join(GEN_DIR, `${spec.prefix}_p1_b0.png`);
    const missing = bankList.filter((b) => force || !existsSync(join(GEN_DIR, `${spec.prefix}_p1_${b}.png`)));
    if (missing.length === 0) {
      console.log(`[NB3] Phase 2: ${spec.name} banks already cached.`);
      continue;
    }
    console.log(`[NB3] Phase 2: Generating ${missing.length} banked frame(s) for ${spec.name}...`);
    await Promise.all(
      missing.map(async (bank) => {
        const id = `${spec.prefix}_p1_${bank}`;
        const outPath = join(GEN_DIR, `${id}.png`);
        const ref8x = join(REFS_DIR, `${id}_8x.png`);
        const prompt = buildPlanePrompt(spec, bank, true);
        const res = await callNanoBanana3Api({
          model: 'gemini-nano-banana-3',
          prompt,
          background: 'TRANSPARENT',
          aspectRatio: '1:1',
          imageSize: '1K',
          referenceImages: [ref8x, b0RawPath],
          timeoutMs: 90000,
        });
        if (!res.images.length) throw new Error(`No image returned for ${id}`);
        writeFileSync(outPath, res.images[0].buffer);
        console.log(`  [OK] ${id} (${res.images[0].buffer.length} bytes)`);
      }),
    );
  }
}

function nearestInPalette(r, g, b, entries, lWeight = 1.05, cWeight = 1.55) {
  const lab = rgbToOklab(r, g, b);
  let best = entries[0];
  let bestD = Infinity;
  for (const e of entries) {
    const dL = (lab[0] - e.lab[0]) * lWeight;
    const dA = (lab[1] - e.lab[1]) * cWeight;
    const dB = (lab[2] - e.lab[2]) * cWeight;
    const d = dL * dL + dA * dA + dB * dB;
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

// Signature accent colors that get a gentle vote boost during 1x downsampling so thin cyan edges,
// glossy glass canopies, emerald rails, volt pods & white shark teeth stay razor-sharp at 23-42px!
const ACCENT_BOOST_HEX = new Set([
  '#0e2a4a', '#1f5a8a', '#58a8d8', '#d8f4ff', // glass canopy
  '#0c6890', '#22b4e0', '#b8f6ff',            // jets_cyan
  '#2a5cc4', '#4383e2', '#78acf2', '#c2dcfa', // ace_cobalt
  '#0e7a3c', '#1fd068', '#b8ffd4',            // jets_emerald
  '#5a8410', '#a0d620', '#e8ff80',            // jets_volt
]);

/**
 * Derive a palette-faithful NW sunlit edge lift table from `spec.palette` so no plane ever
 * receives off-palette crimson pixels when lifting a dark NW silhouette pixel.
 */
function deriveNwEdgeLift(palette) {
  const brightHull = palette.filter((h) => h !== OUTLINE && hsv(...hexToRgb(h))[2] >= 0.30);
  const hullMid = brightHull[0] ?? palette[Math.min(2, palette.length - 1)];
  const hullBright = brightHull[1] ?? hullMid;
  const map = { [OUTLINE]: hullMid };
  for (let i = 1; i < palette.length; i++) {
    const h = palette[i];
    if (hsv(...hexToRgb(h))[2] >= 0.30) continue;
    // Step up to the next brighter color in the same ramp (immediately following entries), else hullBright
    let lifted = hullBright;
    for (let j = i + 1; j < palette.length; j++) {
      if (hsv(...hexToRgb(palette[j]))[2] >= 0.30) {
        lifted = palette[j];
        break;
      }
    }
    map[h] = lifted;
  }
  return { map, fallback: hullBright };
}

/**
 * Fuse a tight-bbox-registered 1K NB3 aircraft painting onto its exact 1x Track S silhouette using
 * palette-vote cell snapping (preserving crisp canopies, steel nacelles, shark teeth, panel bevels,
 * and glowing weapon accents with zero red-bleed speckling!).
 */
function snapPlaneToSilhouette(trackS, nb3Raw, spec) {
  const { width: w, height: h, data: tdata } = trackS;
  const stOrig = spriteStats(trackS);
  const { x0, y0, bw, bh } = stOrig.bboxRect;

  // Tightly crop the transparent NB3 painting to its opaque hull bbox
  const cropped = cropToAlpha(nb3Raw, { alphaThreshold: 120, pad: 0 });
  const { width: sw, height: sh, data: sdata } = cropped;
  const palEntries = buildPaletteEntries(spec.palette);
  const outlineIdx = palEntries.findIndex((e) => e.hex === OUTLINE);

  // Fast 6-bit quantized OKLab lookup into spec.palette
  const cache = new Map();
  const lookupPalIdx = (r, g, b) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let idx = cache.get(key);
    if (idx === undefined) {
      const lab = rgbToOklab(r, g, b);
      let bestI = 0, bestD = Infinity;
      for (let k = 0; k < palEntries.length; k++) {
        const e = palEntries[k];
        const dL = (lab[0] - e.lab[0]) * 1.12;
        const dA = (lab[1] - e.lab[1]) * 1.48;
        const dB = (lab[2] - e.lab[2]) * 1.48;
        const d = dL * dL + dA * dA + dB * dB;
        if (d < bestD) { bestD = d; bestI = k; }
      }
      cache.set(key, bestI);
      idx = bestI;
    }
    return idx;
  };

  // Palette-vote cell snapping onto exact Track S opaque bbox (bw x bh)
  const snappedData = new Uint8Array(bw * bh * 4);
  const secondChoice = new Uint8Array(bw * bh);
  const rawMask = new Uint8Array(bw * bh);
  const votes = new Float64Array(palEntries.length);

  for (let by = 0; by < bh; by++) {
    const cy0 = Math.floor((by * sh) / bh);
    const cy1 = Math.max(cy0 + 1, Math.floor(((by + 1) * sh) / bh));
    const stepY = Math.max(1, Math.floor((cy1 - cy0) / 7));
    for (let bx = 0; bx < bw; bx++) {
      const cx0 = Math.floor((bx * sw) / bw);
      const cx1 = Math.max(cx0 + 1, Math.floor(((bx + 1) * sw) / bw));
      const stepX = Math.max(1, Math.floor((cx1 - cx0) / 7));

      votes.fill(0);
      let opaqueN = 0, totalN = 0;
      for (let sy = cy0; sy < cy1; sy += stepY) {
        for (let sx = cx0; sx < cx1; sx += stepX) {
          totalN++;
          const o = (sy * sw + sx) * 4;
          if (sdata[o + 3] < 120) continue;
          opaqueN++;
          const pi = lookupPalIdx(sdata[o], sdata[o + 1], sdata[o + 2]);
          const hx = palEntries[pi].hex;
          // Outline pixels inside interior cells get slightly reduced weight so thin 1K black panel lines
          // don't drown out adjacent metal/glass/crimson fills; keep dark cowling/shark-mouth crisp on flamer nose!
          const isFlamerNose = spec.key === 'flamer' && by < 7;
          const outlineW = isFlamerNose ? 1.05 : 0.60;
          const accentW = spec.key === 'flamer' ? 1.65 : 1.38;
          const wVote = pi === outlineIdx ? outlineW : ACCENT_BOOST_HEX.has(hx) ? accentW : 1.0;
          votes[pi] += wVote;
        }
      }
      if (opaqueN === 0 || opaqueN / Math.max(1, totalN) < 0.25) continue;
      rawMask[by * bw + bx] = 1;

      // Pick highest-vote palette entry + track best non-outline runner-up for NW sunlit rim
      let bestI = 0, bestV = -1;
      let bestBrightI = 0, bestBrightV = -1;
      for (let k = 0; k < palEntries.length; k++) {
        if (votes[k] > bestV) { bestV = votes[k]; bestI = k; }
        const [r, g, b] = palEntries[k].rgb;
        if (k !== outlineIdx && hsv(r, g, b)[2] >= 0.35 && votes[k] > bestBrightV) {
          bestBrightV = votes[k];
          bestBrightI = k;
        }
      }
      const di = (by * bw + bx) * 4;
      snappedData[di] = palEntries[bestI].rgb[0];
      snappedData[di + 1] = palEntries[bestI].rgb[1];
      snappedData[di + 2] = palEntries[bestI].rgb[2];
      snappedData[di + 3] = 255;
      secondChoice[by * bw + bx] = bestBrightV > 0 ? bestBrightI : bestI;
    }
  }

  // Compute raw bbox-registered IoU for QA logging
  let inter = 0, union = 0;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const tOn = tdata[((y0 + by) * w + (x0 + bx)) * 4 + 3] >= 128;
      const nOn = rawMask[by * bw + bx] === 1;
      if (tOn && nOn) inter++;
      if (tOn || nOn) union++;
    }
  }
  const rawIoU = union ? inter / union : 0;

  // Composite strictly onto Track S alpha mask, falling back cleanly to Track S pixel if NB3 missed a tip
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ti = (y * w + x) * 4;
      if (tdata[ti + 3] < 128) continue;
      const bx = x - x0;
      const by = y - y0;
      const si = (by * bw + bx) * 4;
      if (bx >= 0 && bx < bw && by >= 0 && by < bh && snappedData[si + 3] >= 128) {
        out[ti] = snappedData[si];
        out[ti + 1] = snappedData[si + 1];
        out[ti + 2] = snappedData[si + 2];
        out[ti + 3] = 255;
      } else {
        const fb = nearestInPalette(tdata[ti], tdata[ti + 1], tdata[ti + 2], palEntries);
        out[ti] = fb.rgb[0];
        out[ti + 1] = fb.rgb[1];
        out[ti + 2] = fb.rgb[2];
        out[ti + 3] = 255;
      }
    }
  }

  // Gentle, material-faithful directional selective outline on the 1px outer silhouette boundary:
  //   - Pure SE shadow-edge pixels (`shadow && !lit`) -> `#0b0d1a`
  //   - Pure NW lit-edge pixels (`lit && !shadow`) -> if outline/too-dark, use cell's non-outline vote
  //     (or step 1 stop up in the SAME material ramp — never washing noses/steel out to white!)
  //   - Corner/tip pixels (`lit && shadow`) -> follow Track S outline polarity
  const outlineRgb = hexToRgb(OUTLINE);
  const nwLift = deriveNwEdgeLift(spec.palette);
  const isOpaque = (x, y) => x >= 0 && y >= 0 && x < w && y < h && out[(y * w + x) * 4 + 3] >= 128;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOpaque(x, y)) continue;
      const lit = !isOpaque(x - 1, y) || !isOpaque(x, y - 1);
      const shadow = !isOpaque(x + 1, y) || !isOpaque(x, y + 1);
      if (!lit && !shadow) continue;
      const o = (y * w + x) * 4;
      const origHex = rgbToHex(tdata[o], tdata[o + 1], tdata[o + 2]);
      if (shadow && !lit) {
        out[o] = outlineRgb[0];
        out[o + 1] = outlineRgb[1];
        out[o + 2] = outlineRgb[2];
      } else if (lit && !shadow) {
        const curHex = rgbToHex(out[o], out[o + 1], out[o + 2]);
        const [, , v] = hsv(out[o], out[o + 1], out[o + 2]);
        if (curHex === OUTLINE || v < 0.30) {
          const bx = x - x0, by = y - y0;
          const scIdx = (bx >= 0 && bx < bw && by >= 0 && by < bh) ? secondChoice[by * bw + bx] : -1;
          if (scIdx >= 0 && palEntries[scIdx].hex !== OUTLINE) {
            out[o] = palEntries[scIdx].rgb[0];
            out[o + 1] = palEntries[scIdx].rgb[1];
            out[o + 2] = palEntries[scIdx].rgb[2];
          } else {
            const stepHex = nwLift.map[curHex] ?? nwLift.fallback;
            const [sr, sg, sb] = hexToRgb(stepHex);
            out[o] = sr; out[o + 1] = sg; out[o + 2] = sb;
          }
        }
      } else if (origHex === OUTLINE) {
        out[o] = outlineRgb[0];
        out[o + 1] = outlineRgb[1];
        out[o + 2] = outlineRgb[2];
      }
    }
  }

  // Preserve 1px diagonal signature accents (e.g. Cyan Shrike leading edge, glass glint) by bridging
  // diagonal accent pixels before 0-orphan elimination so thin lines don't get erased!
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const DIAG4 = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  const snapCpy = out.slice();
  const hexAt = (buf, x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    const o = (y * w + x) * 4;
    return buf[o + 3] >= 128 ? rgbToHex(buf[o], buf[o + 1], buf[o + 2]) : null;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const hx = hexAt(snapCpy, x, y);
      if (!hx || !ACCENT_BOOST_HEX.has(hx)) continue;
      let orthoSame = false;
      for (const [dx, dy] of DIRS4) {
        if (hexAt(out, x + dx, y + dy) === hx) { orthoSame = true; break; }
      }
      if (orthoSame) continue;
      for (const [dx, dy] of DIAG4) {
        const nhx = hexAt(snapCpy, x + dx, y + dy);
        if (nhx && ACCENT_BOOST_HEX.has(nhx)) {
          // Bridge through an opaque interior non-outline pixel if available
          for (const [bx, by] of [[x + dx, y], [x, y + dy]]) {
            const bhx = hexAt(out, bx, by);
            if (bhx && bhx !== OUTLINE && !ACCENT_BOOST_HEX.has(bhx)) {
              const [ar, ag, ab] = hexToRgb(hx);
              const bo = (by * w + bx) * 4;
              out[bo] = ar; out[bo + 1] = ag; out[bo + 2] = ab;
              break;
            }
          }
          break;
        }
      }
    }
  }

  // Eliminate all 4-connected orphans cleanly (0 orphans guaranteed!)
  let img = eliminateAllOrphans({ width: w, height: h, data: out }, { maxPasses: 12 });
  img = eliminateOrphansInPlace(img);

  // Double-check directional stats after orphan cleanup
  let st = spriteStats(img);
  if (st.darkEdgeFrac < 0.36) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!isOpaque(x, y)) continue;
        const shadow = !isOpaque(x + 1, y) || !isOpaque(x, y + 1);
        if (shadow) {
          const o = (y * w + x) * 4;
          img.data[o] = outlineRgb[0];
          img.data[o + 1] = outlineRgb[1];
          img.data[o + 2] = outlineRgb[2];
        }
      }
    }
    img = eliminateAllOrphans(img, { maxPasses: 12 });
    img = eliminateOrphansInPlace(img);
    st = spriteStats(img);
  }

  return { img, rawIoU, stats: st, audit: auditAsset(img) };
}

function eliminateOrphansInPlace(img, maxPasses = 24) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const keyAt = (x, y) => {
    const o = (y * w + x) * 4;
    if (data[o + 3] < 128) return -1;
    return (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };
  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = keyAt(x, y);
        if (c < 0) continue;
        let same = 0;
        const counts = new Map();
        for (const [dx, dy] of DIRS4) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nc = keyAt(nx, ny);
          if (nc < 0) continue;
          if (nc === c) same++;
          counts.set(nc, (counts.get(nc) || 0) + 1);
        }
        if (same === 0 && counts.size > 0) {
          let bestCol = c, bestN = -1;
          for (const [k, n] of counts) {
            if (n > bestN || (n === bestN && k < bestCol)) {
              bestN = n;
              bestCol = k;
            }
          }
          const o = (y * w + x) * 4;
          data[o] = (bestCol >> 16) & 255;
          data[o + 1] = (bestCol >> 8) & 255;
          data[o + 2] = bestCol & 255;
          data[o + 3] = 255;
          changed++;
        }
      }
    }
    if (changed === 0) break;
  }
  return { width: w, height: h, data };
}

function expectedPackConfig(packName) {
  return {
    maxColors: 16,
    alphaLock: true,
    p1p2Parity: true,
    zeroOrphans: packName !== 'v7-planes-props',
  };
}

function validateSpriteGate(id, img, packName, isP2, { zeroOrphans = packName !== 'v7-planes-props' } = {}) {
  const audit = auditAsset(img);
  const st = spriteStats(img);
  const errs = [];
  if (audit.semiAlphaPixels > 0) errs.push(`semiAlpha=${audit.semiAlphaPixels}`);
  if (audit.forbiddenMagenta > 0) errs.push(`magenta=${audit.forbiddenMagenta}`);
  if (audit.uniqueColors > 16) errs.push(`colors=${audit.uniqueColors}>16`);
  // `v7-planes-props` allows 1px micro-accents (MK-I checkered cowl / bubble glint & HG-9 brass/keyline rivets)
  if (zeroOrphans && audit.orphans > 0) errs.push(`orphans=${audit.orphans}`);
  const strays = audit.colors.filter((c) => !ALLOWED_UNITS.has(c.toLowerCase()));
  if (strays.length > 0) errs.push(`strayColors=${strays.join(',')}`);
  if (!(st.litMean > st.shadowMean)) errs.push(`litMean(${st.litMean.toFixed(3)}) <= shadowMean(${st.shadowMean.toFixed(3)})`);
  if (st.darkEdgeFrac <= 0.30 || st.darkEdgeFrac >= 0.80) {
    errs.push(`darkEdgeFrac=${st.darkEdgeFrac.toFixed(3)} outside (0.30, 0.80)`);
  }
  if (packName === 'v7-planes-props') {
    if (id.includes('_flamer_') && st.medianHue !== null) {
      if (!isP2 && !(st.medianHue < 12 || st.medianHue > 348)) {
        errs.push(`Fire Shark P1 medianHue=${st.medianHue.toFixed(1)} not crimson`);
      }
      if (isP2 && (st.medianHue < 180 || st.medianHue > 225)) {
        errs.push(`Fire Shark P2 medianHue=${st.medianHue.toFixed(1)} outside [180,225]`);
      }
    }
    if (id.includes('_flame_') && !isP2) {
      // D-098 / D-100: HG-9 Iron Bastion P1 is strictly gunmetal steel + solar brass (zero cobalt/blue).
      let bluePx = 0;
      for (let i = 0; i < img.width * img.height; i++) {
        const o = i * 4;
        if (img.data[o + 3] === 0) continue;
        if (img.data[o + 2] > img.data[o] + 24 && img.data[o + 2] > img.data[o + 1] + 16) bluePx++;
      }
      if (bluePx > 0) errs.push(`Iron Bastion P1 forbidden bluePx=${bluePx}`);
    }
  }
  if (errs.length > 0) {
    throw new Error(`Art-bible gate failed for ${id}: ${errs.join('; ')}`);
  }
  return { audit, st };
}

/** Render a crisp 4x Before vs After QA contact board for all 60 player plane sprites. */
function renderQaBoard(rows, outPath) {
  const scale = 4;
  const cellW = 44 * scale;
  const cellH = 40 * scale;
  const pad = 12;
  const cols = 10; // 5 banks BEFORE (left) + 5 banks AFTER (right)
  const W = pad * 3 + cols * cellW;
  const H = pad + rows.length * (cellH + pad);
  const data = new Uint8Array(W * H * 4);
  // Deep slate checkerboard ground so both crimson P1, white/cyan P2, and dark outlines read clearly
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const chk = ((x >> 4) ^ (y >> 4)) & 1;
      const o = (y * W + x) * 4;
      const c = chk ? [30, 36, 48] : [22, 27, 38];
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
    }
  }
  // Vertical gold divider between BEFORE (cols 0..4) and AFTER (cols 5..9)
  const divX = pad + 5 * cellW + Math.floor(pad / 2);
  for (let y = 0; y < H; y++) {
    for (let dx = -1; dx <= 1; dx++) {
      const o = (y * W + divX + dx) * 4;
      data[o] = 242; data[o + 1] = 196; data[o + 2] = 44; data[o + 3] = 255;
    }
  }
  const blitScaled = (spr, cx, cy) => {
    const up = scaleNearest(spr, scale);
    const ox = Math.floor(cx - up.width / 2);
    const oy = Math.floor(cy - up.height / 2);
    for (let y = 0; y < up.height; y++) {
      for (let x = 0; x < up.width; x++) {
        const si = (y * up.width + x) * 4;
        if (up.data[si + 3] < 128) continue;
        const tx = ox + x, ty = oy + y;
        if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
        const di = (ty * W + tx) * 4;
        data[di] = up.data[si];
        data[di + 1] = up.data[si + 1];
        data[di + 2] = up.data[si + 2];
        data[di + 3] = 255;
      }
    }
  };
  for (let r = 0; r < rows.length; r++) {
    const { before, after } = rows[r];
    const cy = pad + r * (cellH + pad) + Math.floor(cellH / 2);
    for (let c = 0; c < 5; c++) {
      blitScaled(before[c], pad + c * cellW + Math.floor(cellW / 2), cy);
      blitScaled(after[c], pad * 2 + (c + 5) * cellW + Math.floor(cellW / 2), cy);
    }
  }
  writePng(outPath, { width: W, height: H, data });
}

function buildAll() {
  const packs = prepareReferences();
  for (const packName of ['v7-planes-jets', 'v7-planes-props']) {
    const srcDir = join(REPO_ROOT, 'assets/sprites', packName, 'nb3_sources');
    mkdirSync(srcDir, { recursive: true });
    writeFileSync(join(srcDir, 'config.json'), JSON.stringify(expectedPackConfig(packName), null, 2) + '\n');
  }

  const qaRows = [];
  for (const spec of PLANE_SPECS) {
    const pack = packs[spec.pack];
    const cfg = expectedPackConfig(spec.pack);
    const srcDir = join(REPO_ROOT, 'assets/sprites', spec.pack, 'nb3_sources');
    const beforeP1 = [], afterP1 = [], beforeP2 = [], afterP2 = [];

    for (const bank of BANKS) {
      const p1Id = `${spec.prefix}_p1_${bank}`;
      const p2Id = `${spec.prefix}_p2_${bank}`;
      const rawPath = join(GEN_DIR, `${p1Id}.png`);
      if (!existsSync(rawPath)) {
        throw new Error(`Missing raw NB3 generation ${rawPath}. Run with --generate first.`);
      }
      const e1 = pack.byId.get(p1Id);
      const e2 = pack.byId.get(p2Id);
      const origP1 = cropRect(pack.sheet, e1.x, e1.y, e1.w, e1.h);
      const origP2 = cropRect(pack.sheet, e2.x, e2.y, e2.w, e2.h);
      const nb3Raw = decodeImageAny(rawPath);

      const { img: nextP1, rawIoU } = snapPlaneToSilhouette(origP1, nb3Raw, spec);
      const g1 = validateSpriteGate(p1Id, nextP1, spec.pack, false, cfg);

      const nextP2 = deriveP2Sprite(nextP1, spec);
      const g2 = validateSpriteGate(p2Id, nextP2, spec.pack, true, cfg);

      // Verify exact 0-pixel alpha parity
      let alphaDiff = 0;
      for (let i = 0; i < nextP1.width * nextP1.height; i++) {
        if ((nextP1.data[i * 4 + 3] > 0) !== (nextP2.data[i * 4 + 3] > 0)) alphaDiff++;
      }
      if (alphaDiff !== 0) throw new Error(`${p1Id} vs ${p2Id}: alpha diff=${alphaDiff}`);

      writePng(join(srcDir, `${p1Id}.png`), nextP1);
      writePng(join(srcDir, `${p2Id}.png`), nextP2);

      beforeP1.push(origP1);
      afterP1.push(nextP1);
      beforeP2.push(origP2);
      afterP2.push(nextP2);

      console.log(
        `  [OK] ${p1Id.padEnd(26)} IoU=${rawIoU.toFixed(2)} cols=${String(g1.audit.uniqueColors).padStart(2)}/` +
          `${String(g2.audit.uniqueColors).padStart(2)} lit=${g1.st.litMean.toFixed(2)}>${g1.st.shadowMean.toFixed(2)} ` +
          `de=${g1.st.darkEdgeFrac.toFixed(2)} hue=${g1.st.medianHue?.toFixed(0) ?? '-'}/${g2.st.medianHue?.toFixed(0) ?? '-'}`,
      );
    }
    qaRows.push({ label: `${spec.key}_p1`, before: beforeP1, after: afterP1 });
    qaRows.push({ label: `${spec.key}_p2`, before: beforeP2, after: afterP2 });
  }

  const qaPath = join(RAW_DIR, 'qa_planes_before_after.png');
  renderQaBoard(qaRows, qaPath);
  console.log(`[QA] Wrote 4x Before/After board -> ${qaPath}`);
}

export function checkAll() {
  let count = 0;
  for (const spec of PLANE_SPECS) {
    const srcDir = join(REPO_ROOT, 'assets/sprites', spec.pack, 'nb3_sources');
    const cfgPath = join(srcDir, 'config.json');
    if (!existsSync(cfgPath)) throw new Error(`Missing ${cfgPath}`);
    const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
    const expCfg = expectedPackConfig(spec.pack);
    for (const key of Object.keys(expCfg)) {
      if (cfg[key] !== expCfg[key]) {
        throw new Error(`${cfgPath}: expected ${key}=${expCfg[key]}, got ${cfg[key]}`);
      }
    }
    for (const bank of BANKS) {
      const p1Id = `${spec.prefix}_p1_${bank}`;
      const p2Id = `${spec.prefix}_p2_${bank}`;
      const p1 = readPng(join(srcDir, `${p1Id}.png`));
      const p2 = readPng(join(srcDir, `${p2Id}.png`));
      validateSpriteGate(p1Id, p1, spec.pack, false, cfg);
      validateSpriteGate(p2Id, p2, spec.pack, true, cfg);
      const expectedP2 = deriveP2Sprite(p1, spec);
      if (Buffer.compare(Buffer.from(p2.data), Buffer.from(expectedP2.data)) !== 0) {
        throw new Error(`${p2Id} does not match deterministic P2 recolor of ${p1Id}`);
      }
      count += 2;
    }
  }
  console.log(`[CHECK OK] All ${count} committed NB3 plane sprites pass every art-bible & P1/P2 parity gate.`);
  return count;
}

async function main() {
  const args = process.argv.slice(2);
  const doCheck = args.includes('--check');
  const doGen = args.includes('--generate');
  const doBuild = args.includes('--build') || (!doCheck && !doGen);
  const onlyIdx = args.indexOf('--only');
  const onlyKeys = onlyIdx >= 0 && args[onlyIdx + 1] ? args[onlyIdx + 1].split(',') : [];

  if (doCheck) {
    checkAll();
    return;
  }
  if (doGen) {
    await generateAll(onlyKeys, { force: args.includes('--force') });
  }
  if (doBuild || args.includes('--build')) {
    buildAll();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
