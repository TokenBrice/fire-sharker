#!/usr/bin/env node
// Fire Sharker (Round 2 Shard R2-1C) — Deterministic Presentation Art Builder & Verifier.
//
// Builds and verifies:
//   1. 4 M2 ShotTriggers / Cave-style 16:9 arcade side cabinet bezel murals (184x360 1x):
//      assets/ui/bezel/bezel_{core,classic}_{left,right}.png + bezel.manifest.json
//   2. 2 Illustrated arcade debrief ending key-art plates (240x68 1x):
//      assets/ui/debrief/ending_{victory,gameover}.png + endings.manifest.json
//   3. 20 Boss WARNING! tactical dossier portraits (64x40 1x, 10 Core + 10 Classic):
//      assets/ui/bosses/dossier_<bossId>.png + dossiers.manifest.json. A boss with a cleaned PixelLab
//      1x source in assets/ui/bosses/pl_sources/<bossId>.png is composed into the scope frame from it
//      (composePlDossierSource); Core S7-S10 are then finished by tools/spritegen/buildCoreBossDossiers7to10.ts.
//
// Usage:
//   node tools/uiart/build_r2_presentation.mjs            # deterministic rebuild from committed 1x sources
//   node tools/uiart/build_r2_presentation.mjs --check    # verify committed PNGs + manifests byte-for-byte (read-only)
//   node tools/uiart/build_r2_presentation.mjs --qa       # rebuild + write 3x/4x QA inspection boards to gitignored nb3-raw
//   GEMINI_API_KEY_FILE=... node tools/uiart/build_r2_presentation.mjs --generate [--only=bezels|endings|bosses|<id>] [--force]

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../gfx/cli.mjs';
import { decodePng, encodePng, pngPixelsEqual, readPng, writePng } from '../gfx/png.mjs';
import {
  buildPaletteEntries,
  hexToRgb,
  isForbiddenMagenta,
  loadPaletteFile,
  rgbToHex,
  rgbToOklab,
} from '../artgen/clean.mjs';
import {
  NB3_RAW_ROOT,
  auditAsset,
  callNanoBanana3Api,
  cropRect,
  decodeImageAny,
  eliminateAllOrphans,
} from '../artgen/nb3.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const BEZEL_DIR = join(ROOT, 'assets/ui/bezel');
export const BEZEL_SRC_DIR = join(BEZEL_DIR, 'sources');
export const BEZEL_MANIFEST_PATH = join(BEZEL_DIR, 'bezel.manifest.json');

export const DEBRIEF_DIR = join(ROOT, 'assets/ui/debrief');
export const DEBRIEF_SRC_DIR = join(DEBRIEF_DIR, 'sources');
export const ENDINGS_MANIFEST_PATH = join(DEBRIEF_DIR, 'endings.manifest.json');

export const BOSS_DIR = join(ROOT, 'assets/ui/bosses');
export const BOSS_SRC_DIR = join(BOSS_DIR, 'sources');
/** W3A native-1x PixelLab boss art (transparent, <= DOSSIER_ART_W x DOSSIER_ART_H); preferred over BOSS_SRC_DIR. */
export const BOSS_PL_SRC_DIR = join(BOSS_DIR, 'pl_sources');
export const DOSSIERS_MANIFEST_PATH = join(BOSS_DIR, 'dossiers.manifest.json');

export const RAW_SHARD_DIR = join(NB3_RAW_ROOT, 'r2-w1-presentation');
export const RAW_IMG_DIR = join(RAW_SHARD_DIR, 'raw');
export const QA_BOARD_DIR = join(RAW_SHARD_DIR, 'qa');

export const BEZEL_W = 184;
export const BEZEL_H = 360;
export const BEZEL_MAX_COLORS = 28;
export const BEZEL_MAX_MEAN_LUMA = 0.18;

export const ENDING_W = 240;
export const ENDING_H = 68;
export const ENDING_MAX_COLORS = 36;

export const DOSSIER_W = 64;
export const DOSSIER_H = 40;
export const DOSSIER_MAX_COLORS = 24;
export const DOSSIER_MAX_TINY_COMP_FRAC = 0.35;
export const DOSSIER_MAX_TINY_PX_FRAC = 0.08;
/**
 * Boss art safe box: every boss-art pixel lies in x in [7..56], y in [5..34] (zero corner-bracket overlap); only its
 * 1px #0b0d1a outline ring (a backdrop colour) may sit one pixel outside, still clear of the brackets.
 */
export const DOSSIER_SAFE = { x0: 7, x1: 56, y0: 5, y1: 34 };
export const DOSSIER_ART_W = DOSSIER_SAFE.x1 - DOSSIER_SAFE.x0 + 1; // 50
export const DOSSIER_ART_H = DOSSIER_SAFE.y1 - DOSSIER_SAFE.y0 + 1; // 30

// ─────────────────────────────────────────────────────────────────────────────
// Palettes (strictly derived from assets/ui/title/palette.json & assets/palettes/units.json)
// ─────────────────────────────────────────────────────────────────────────────

const TITLE_PALETTE_JSON = loadPaletteFile(join(ROOT, 'assets/ui/title/palette.json'));
const UNITS_JSON = loadPaletteFile(join(ROOT, 'assets/palettes/units.json'));

function collectTitlePaletteHexes() {
  const out = new Set();
  for (const list of Object.values(TITLE_PALETTE_JSON.groups ?? {})) {
    if (Array.isArray(list)) for (const h of list) out.add(h.toLowerCase());
  }
  return [...out].filter((h) => {
    const [r, g, b] = hexToRgb(h);
    return !isForbiddenMagenta(r, g, b);
  });
}

function collectUnitsPaletteHexes() {
  const out = new Set([UNITS_JSON.shared.outline.toLowerCase()]);
  for (const [k, v] of Object.entries(UNITS_JSON)) {
    if (k === 'note' || k === 'shared') continue;
    if (Array.isArray(v)) for (const h of v) out.add(h.toLowerCase());
  }
  return [...out].filter((h) => {
    const [r, g, b] = hexToRgb(h);
    return !isForbiddenMagenta(r, g, b);
  });
}

function collectBezelPaletteHexes() {
  const out = new Set(collectTitlePaletteHexes());
  const darkUnitRamps = [
    'crane_gunmetal',
    'navy_hull',
    'citadel_iron',
    'dark_metal',
    'aegis_obsidian',
    'brass_bronze',
    'foundry_iron',
    'crane_oxide',
    'heavy_slate',
    'gunship_slate',
    'navy_grey',
    'livery_ochre',
  ];
  for (const ramp of darkUnitRamps) {
    for (const h of UNITS_JSON[ramp] ?? []) out.add(h.toLowerCase());
  }
  return [...out].filter((h) => {
    const [r, g, b] = hexToRgb(h);
    return !isForbiddenMagenta(r, g, b);
  });
}

export const TITLE_HEXES = collectTitlePaletteHexes();
export const UNITS_HEXES = collectUnitsPaletteHexes();
export const BEZEL_HEXES = collectBezelPaletteHexes();

const TITLE_ENTRIES = buildPaletteEntries(TITLE_HEXES);
const UNITS_ENTRIES = buildPaletteEntries(UNITS_HEXES);
const BEZEL_ENTRIES = buildPaletteEntries(BEZEL_HEXES);

const TITLE_SET = new Set(TITLE_HEXES);
const UNITS_SET = new Set(UNITS_HEXES);
const BEZEL_SET = new Set(BEZEL_HEXES);

const OUTLINE = '#0b0d1a';

// ─────────────────────────────────────────────────────────────────────────────
// Asset Specifications
// ─────────────────────────────────────────────────────────────────────────────

export const BEZEL_SPECS = [
  {
    id: 'bezel_core_left',
    campaign: 'core',
    side: 'left',
    prompt:
      'Authentic 16-bit Japanese arcade cabinet side bezel wallpaper (M2 ShotTriggers and Cave style), vertical 9:16 left-side panel. Very dark moody carrier aircraft hangar and tactical flight-deck atmosphere in deep midnight navy-slate (#0b0d1a to #252c39). Subtle dark steel riveted structural girders along the left edge, faint low-contrast technical cutaway blueprint lines of a crimson Fire Shark biplane fighter in the middle, dim warm brass rivet framing, faint warm amber instrument edge glow, and dark dusk storm clouds. Strictly very dark, low-contrast, atmospheric background so bright foreground UI stays legible. Crisp 16-bit pixel art, zero text, zero letters, zero numbers, zero logos, zero magenta or pink.',
  },
  {
    id: 'bezel_core_right',
    campaign: 'core',
    side: 'right',
    prompt:
      'Authentic 16-bit Japanese arcade cabinet side bezel wallpaper (M2 ShotTriggers and Cave style), vertical 9:16 right-side panel. Very dark moody naval aircraft carrier flight-deck control tower and ordnance hangar bay atmosphere in deep midnight navy-slate (#0b0d1a to #252c39). Subtle dark steel riveted vertical armor framing along the right edge, faint low-contrast technical blueprint elevation of carrier superstructure, radar mast, and wing ordnance rack, dim brass rivets, faint warm amber deck beacon glow, and dark dusk clouds. Strictly very dark, low-contrast, atmospheric background so bright foreground UI stays legible. Crisp 16-bit pixel art, zero text, zero letters, zero numbers, zero logos, zero magenta or pink.',
  },
  {
    id: 'bezel_classic_left',
    campaign: 'classic',
    side: 'left',
    prompt:
      'Authentic 1989 Toaplan vertical shoot-em-up arcade cabinet side bezel artwork (Fire Shark / Same Same Same cabinet vibe), vertical 9:16 left-side panel. Very dark steel-blue and warm gunmetal battle-carrier silhouette towering through night ocean mist (#0b0d1a to #252c39), subtle classic arcade instruction-strip technical blueprint panel lines, muted dark ochre and dark crimson diagonal hazard stripe trim along the far left outer rim, warm bronze rivets. Strictly very dark, low-contrast, atmospheric background so bright HUD text pops effortlessly. Crisp 16-bit pixel art, zero text, zero letters, zero numbers, zero logos, zero magenta or pink.',
  },
  {
    id: 'bezel_classic_right',
    campaign: 'classic',
    side: 'right',
    prompt:
      'Authentic 1989 Toaplan vertical shoot-em-up arcade cabinet side bezel artwork (Fire Shark / Same Same Same cabinet vibe), vertical 9:16 right-side panel. Very dark steel-blue and warm gunmetal armored fortress-carrier deck and gun turret silhouette under dark storm clouds (#0b0d1a to #252c39), subtle classic arcade technical blueprint schematic lines, muted dark ochre and dark crimson diagonal hazard stripe trim along the far right outer rim, warm bronze rivets. Strictly very dark, low-contrast, atmospheric background so bright HUD text pops effortlessly. Crisp 16-bit pixel art, zero text, zero letters, zero numbers, zero logos, zero magenta or pink.',
  },
];

export const ENDING_SPECS = [
  {
    id: 'ending_victory',
    outcome: 'victory',
    cropYFrac: 0.50,
    frameHi: '#f2c42c',
    frameMid: '#bf7a14',
    frameLo: '#7a4a0c',
    prompt:
      'Classic 1990s 16-bit Japanese arcade game Victory Ending key art illustration (Toaplan Fire Shark / Metal Slug pixel art style), ultra-wide panoramic banner composition inside 16:9 frame. Compose the ENTIRE scene compactly in the horizontal middle band (middle 45% of vertical height) with extra open golden sky above and open deep-blue sea below so a panoramic 3.5:1 center strip frames everything cleanly: a heroic squadron of three crimson-red Fire Shark fighter biplanes flying low in tight V-formation across the center-right over a golden sunset ocean while a friendly naval steel aircraft carrier steams right below them on the lower-right horizon with sunlit wake reflections and glowing golden cumulus clouds on the left. Rich 16-bit pixel art shading, warm gold/crimson/teal palette, crisp dark outlines, zero text, zero letters, zero HUD, zero borders, zero magenta or pink.',
  },
  {
    id: 'ending_gameover',
    outcome: 'gameover',
    cropYFrac: 0.64,
    frameHi: '#62728a',
    frameMid: '#38445a',
    frameLo: '#1a2030',
    prompt:
      'Classic 1990s 16-bit Japanese arcade game Game Over / Continue aftermath key art illustration (Toaplan / Raizing / Metal Slug pixel art style), ultra-wide panoramic 16:9 composition. Dramatic twilight ocean aftermath: a smoking downed crimson-red fighter biplane wing floating partially submerged on dark cobalt-navy ocean waves in the center-right, illuminated by a sweeping golden aerial searchlight beam piercing down from dark indigo storm clouds, with a glowing amber-gold rescue flare drifting on the water sending sparks and smoke into the twilight sky. Dramatic moody shadows on the left edge, focal downed wing and golden searchlight across the center and right two-thirds. Crisp 16-bit pixel art shading, deep navy/cobalt/crimson/gold palette, zero text, zero letters, zero HUD, zero borders, zero magenta or pink.',
  },
];

export const BOSS_DOSSIER_SPECS = [
  // Core Campaign (6)
  {
    bossId: 'boss_s1_colossus',
    campaign: 'core',
    code: 'CORE S-1',
    name: 'S-1 COLOSSUS',
    refs: ['assets/sprites/core-s1-boss/nb3_sources/v8b_s1_hull.png'],
    desc: 'massive four-turret olive-drab and gunmetal armored land dreadnought tank with twin wide caterpillar treads, heavy angled steel hull, four corner rotary cannons, and a glowing amber-orange central reactor core, advancing over emerald foothill trenches',
  },
  {
    bossId: 'boss_s2_dreadnought',
    campaign: 'core',
    code: 'CORE S-2',
    name: 'S-2 DREADNOUGHT',
    refs: ['assets/sprites/core-s2-boss/nb3_sources/v8b_cs2_hull.png'],
    desc: 'colossal naval steel and teak-deck ocean battleship dreadnought plowing through stormy dark sapphire waves with white bow wake, six heavy deck artillery turrets, armored citadel bridge superstructure, and glowing amber bridge core',
  },
  {
    bossId: 'boss_s3_rail_fortress',
    campaign: 'core',
    code: 'CORE S-3',
    name: 'S-3 RAIL-FORTRESS',
    refs: ['assets/sprites/core-s3-boss/nb3_sources/v8b_cs3_hull.png'],
    desc: 'heavy three-track foundry iron armored railway juggernaut fortress with massive twin longitudinal railgun cannons, scorched industrial steel plates, glowing molten-orange furnace core vents, and industrial smoke',
  },
  {
    bossId: 'boss_s4_twin_leviathan',
    campaign: 'core',
    code: 'CORE S-4',
    name: 'S-4 TWIN-HULL LEVIATHAN',
    refs: [
      'assets/sprites/core-s4-boss/nb3_sources/v8b_s4_hull_l.png',
      'assets/sprites/core-s4-boss/nb3_sources/v8b_s4_hull_r.png',
    ],
    desc: 'colossal twin-hull desert-tan and rusted iron sand dreadnought catamaran tank with two massive parallel armored armored hulls joined by a heavy steel bridge, twin glowing amber reactor cores, and four desert turret bastions',
  },
  {
    bossId: 'boss_s5_cryo_carrier',
    campaign: 'core',
    code: 'CORE S-5',
    name: 'S-5 CRYO-CARRIER',
    refs: ['assets/sprites/core-s5-boss/nb3_sources/v8b_s5_hull.png'],
    desc: 'giant glacial steel-blue and frost-white cryo icebreaker fortress carrier encrusted with glowing cyan ice-crystal emitters, reinforced flight deck armor, four frozen turret mounts, and a bright cyan cryo core',
  },
  {
    bossId: 'boss_s6_otakebi',
    campaign: 'core',
    code: 'CORE S-6',
    name: 'S-6 AIRBORNE OTAKEBI',
    refs: ['assets/sprites/core-s6-boss/nb3_sources/v8b_s6_hull.png'],
    desc: 'enormous obsidian-slate, cobalt, and gold-trimmed airborne flying-wing command dreadnought soaring above dark storm clouds, flanked by sweeping heavy armored wings, twin plasma pylons, and a radiant golden-amber central command core',
  },
  {
    bossId: 'boss_s7_magma_behemoth',
    campaign: 'core',
    code: 'CORE S-7',
    name: 'S-7 OBSIDIAN OUROBOROS',
    refs: ['assets/sprites/core-s7-boss/sheet.png'],
    desc: 'colossal octagonal burnt-copper and basalt tracked caldera walker bristling with four heavy armored tread pods, twin rotary turret domes, dual thermal slag kilns, and a glowing molten-amber central reactor core',
  },
  {
    bossId: 'boss_s8_storm_kraken',
    campaign: 'core',
    code: 'CORE S-8',
    name: 'S-8 TEMPEST MAW',
    refs: ['assets/sprites/core-s8-boss/sheet.png'],
    desc: 'towering twin-hull storm-navy armored catamaran dreadnought carrier cutting through tempest waters, armed with four triple-barrel main turrets, dual launch catapults, rotating radar mast, and a bright cyan-white reactor core',
  },
  {
    bossId: 'boss_s9_aegis_monolith',
    campaign: 'core',
    code: 'CORE S-9',
    name: 'S-9 THE GATEKEEPER',
    refs: ['assets/sprites/core-s9-boss/sheet.png'],
    desc: 'heavy twin-tower obsidian and gold-chevron armored bastion fortress linked by a crackling plasma bridge between dual golden-amber and cyan reactor cores, flanked by rail-mounted sliding gun pods and rear shield batteries',
  },
  {
    bossId: 'boss_s10_crimson_sovereign',
    campaign: 'core',
    code: 'CORE S-10',
    name: 'S-10 CRIMSON SOVEREIGN',
    refs: ['assets/sprites/core-s10-boss/sheet.png'],
    desc: 'supreme imperial crimson-and-gold armored airborne stratosphere command flagship with sweeping variable-geometry wing blades, four golden wing cannon blisters, twin dorsal lance pylons, and a blazing solar-amber sovereign core',
  },
  // Classic Campaign (10: C1 Heavy Super-Tank + C2..C10 End Bosses)
  {
    bossId: 'boss_c1_heavy_tank',
    campaign: 'classic',
    code: 'CLASSIC C-1',
    name: 'HEAVY SUPER-TANK',
    refs: ['assets/sprites/c1-boss/nb3_sources/v8b_c1_hull.png'],
    desc: 'heavy desert siege super-tank with wide twin steel tracks, dark gunmetal armored hull, yellow-and-black hazard chevrons on the front glacis, huge crimson-oxide armored turret with a single long main siege barrel and glowing amber roof vent',
  },
  {
    bossId: 'boss_c2_gantry',
    campaign: 'classic',
    code: 'CLASSIC C-2',
    name: 'HARBOR GANTRY CRAWLER',
    refs: ['assets/sprites/s2-boss/nb3_sources/v8b_c2_hull.png'],
    desc: 'armored twin-legged crimson-oxide and gunmetal industrial crane gantry fortress straddling harbor concrete docks, crowned with heavy rail cannons, steel truss girders, brass hazard markings, and glowing amber central core',
  },
  {
    bossId: 'boss_c3_battleship',
    campaign: 'classic',
    code: 'CLASSIC C-3',
    name: 'EMERALD DREADNOUGHT',
    refs: ['assets/sprites/c3-boss/nb3_sources/v8b_c3_hull.png'],
    desc: 'massive emerald-teal and brass-trimmed armored sea dreadnought battleship cruising through deep navy archipelago waters, bristling with rotary corner flak nests, dual 5-way bridge cannons, and armored smokestacks',
  },
  {
    bossId: 'boss_c4_rail_dome',
    campaign: 'classic',
    code: 'CLASSIC C-4',
    name: 'RAIL SIEGE DOME',
    refs: ['assets/sprites/c4-boss/nb3_sources/v8b_c4_hull.png'],
    desc: 'armored domed twin-track steel railway siege cannon fortress mounted over a dark chasm trestle bridge, featuring a massive hemispherical steel gun dome, glowing amber emitter slits, and heavy flank batteries',
  },
  {
    bossId: 'boss_c5_hover_tank',
    campaign: 'classic',
    code: 'CLASSIC C-5',
    name: 'VANGUARD HOVER-TANK',
    refs: ['assets/sprites/c5-boss/nb3_sources/v8b_c5_hull.png'],
    desc: 'sleek slate-indigo and steel-blue armored command hover-tank hovering above a military concrete apron with detachable armored sliding wing pods, twin forward cannons, and a bright cyan-white reactor core (strictly slate-blue and indigo steel, zero pink or magenta)',
  },
  {
    bossId: 'boss_c6_super_bomber',
    campaign: 'classic',
    code: 'CLASSIC C-6',
    name: 'DUNE CAMO SUPER-BOMBER',
    refs: ['assets/sprites/c6-boss/nb3_sources/v8b_c6_hull.png'],
    desc: 'playfield-spanning desert-tan and olive camouflage flying-wing strategic heavy bomber with multiple spinning propeller nacelles, armored glass nose cockpit, and heavy underwing cannon blisters flying above desert dunes',
  },
  {
    bossId: 'boss_c7_bomber_trio',
    campaign: 'classic',
    code: 'CLASSIC C-7',
    name: 'SILVER HEAVY BOMBER WING',
    refs: [
      'assets/sprites/c7-boss/nb3_sources/v8b_c7_lead_t0_b0.png',
      'assets/sprites/c7-boss/nb3_sources/v8b_c7_wl_t0_b0.png',
    ],
    desc: 'tight V-formation wing of three gleaming silver-steel and yellow-trimmed twin-engine heavy bombers with red-maroon squadron stripes banking over a twilight metropolis canal sky',
  },
  {
    bossId: 'boss_c8_carrier',
    campaign: 'classic',
    code: 'CLASSIC C-8',
    name: 'REEF SUPERCARRIER',
    refs: ['assets/sprites/c8-boss/nb3_sources/v8b_c8_hull.png'],
    desc: 'massive maroon-deck and naval-steel supercarrier warship steaming across dark reef waters, featuring armored circular pop-up turret hatches along its wide flight deck, starboard bridge island tower, and glowing amber deck core',
  },
  {
    bossId: 'boss_c9_hovercraft_trio',
    campaign: 'classic',
    code: 'CLASSIC C-9',
    name: 'GLACIER HOVERCRAFT TRIO',
    refs: ['assets/sprites/c9-boss/nb3_sources/v8b_c9_hull.png'],
    desc: 'armored crimson-red and emerald-green command ice-hovercraft flanked by two escort hovercraft skimming over dark glacial ice sheets, thick black air-cushion skirts, rear ducted fans, and four forward hull cannons',
  },
  {
    bossId: 'boss_c10_mega_fortress',
    campaign: 'classic',
    code: 'CLASSIC C-10',
    name: 'CITADEL MEGA FORTRESS',
    refs: ['assets/sprites/c10-boss/nb3_sources/v8b_c10_hull.png'],
    desc: 'colossal final-boss dark iron and brick-red armored citadel juggernaut land fortress bristling with four corner bastion towers, a massive central quad-cannon scissor turret, glowing golden-amber dual-axis reactor core, and dark smoky fortress courtyard',
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// Image Math & Palette Locking Helpers
// ─────────────────────────────────────────────────────────────────────────────

export function computeMeanLuminance(img) {
  const { width: w, height: h, data } = img;
  let sum709 = 0;
  let sum601 = 0;
  let n = 0;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3] === 0) continue;
    const r = data[o] / 255;
    const g = data[o + 1] / 255;
    const b = data[o + 2] / 255;
    sum709 += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sum601 += 0.299 * r + 0.587 * g + 0.114 * b;
    n++;
  }
  const mean709 = n > 0 ? sum709 / n : 0;
  const mean601 = n > 0 ? sum601 / n : 0;
  return { mean709, mean601, maxMean: Math.max(mean709, mean601) };
}

function centerCropToAspect(img, targetAspect) {
  const curAspect = img.width / img.height;
  if (Math.abs(curAspect - targetAspect) < 0.01) return img;
  let cw = img.width;
  let ch = img.height;
  if (curAspect > targetAspect) {
    cw = Math.max(1, Math.round(img.height * targetAspect));
  } else {
    ch = Math.max(1, Math.round(img.width / targetAspect));
  }
  const cx = Math.floor((img.width - cw) / 2);
  const cy = Math.floor((img.height - ch) / 2);
  return cropRect(img, cx, cy, cw, ch);
}

/**
 * High-precision area-average box downsample with optional crisp unsharp enhancement
 * (preserves fine 16-bit silhouette lines, gold trim, and glowing cores cleanly without chroma blowout).
 */
function areaDownsample(img, targetW, targetH, { sharpen = 0.25 } = {}) {
  const { width: sw, height: sh, data: sdata } = img;
  const f = new Float32Array(targetW * targetH * 3);
  for (let ty = 0; ty < targetH; ty++) {
    const sy0 = (ty * sh) / targetH;
    const sy1 = ((ty + 1) * sh) / targetH;
    const iy0 = Math.floor(sy0);
    const iy1 = Math.min(sh - 1, Math.floor(sy1));
    for (let tx = 0; tx < targetW; tx++) {
      const sx0 = (tx * sw) / targetW;
      const sx1 = ((tx + 1) * sw) / targetW;
      const ix0 = Math.floor(sx0);
      const ix1 = Math.min(sw - 1, Math.floor(sx1));
      let sr = 0, sg = 0, sb = 0, wSum = 0;
      for (let sy = iy0; sy <= iy1; sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        if (wy <= 0) continue;
        for (let sx = ix0; sx <= ix1; sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          if (wx <= 0) continue;
          const wt = wx * wy;
          const o = (sy * sw + sx) * 4;
          sr += sdata[o] * wt;
          sg += sdata[o + 1] * wt;
          sb += sdata[o + 2] * wt;
          wSum += wt;
        }
      }
      const di = (ty * targetW + tx) * 3;
      const inv = wSum > 0 ? 1 / wSum : 1;
      f[di] = sr * inv;
      f[di + 1] = sg * inv;
      f[di + 2] = sb * inv;
    }
  }
  const out = new Uint8Array(targetW * targetH * 4);
  for (let y = 0; y < targetH; y++) {
    for (let x = 0; x < targetW; x++) {
      const di = (y * targetW + x) * 3;
      let r = f[di], g = f[di + 1], b = f[di + 2];
      if (sharpen > 0 && x > 0 && y > 0 && x < targetW - 1 && y < targetH - 1) {
        const l = (y * targetW + x - 1) * 3;
        const ri = (y * targetW + x + 1) * 3;
        const u = ((y - 1) * targetW + x) * 3;
        const d = ((y + 1) * targetW + x) * 3;
        const avgR = (f[l] + f[ri] + f[u] + f[d]) * 0.25;
        const avgG = (f[l + 1] + f[ri + 1] + f[u + 1] + f[d + 1]) * 0.25;
        const avgB = (f[l + 2] + f[ri + 2] + f[u + 2] + f[d + 2]) * 0.25;
        r += (r - avgR) * sharpen;
        g += (g - avgG) * sharpen;
        b += (b - avgB) * sharpen;
      }
      const o = (y * targetW + x) * 4;
      out[o] = Math.max(0, Math.min(255, Math.round(r)));
      out[o + 1] = Math.max(0, Math.min(255, Math.round(g)));
      out[o + 2] = Math.max(0, Math.min(255, Math.round(b)));
      out[o + 3] = 255;
    }
  }
  return { width: targetW, height: targetH, data: out };
}

/**
 * Quantize an opaque RGBA image strictly onto `paletteEntries` in balanced OKLab space.
 */
function quantizeOklab(img, paletteEntries, { lWeight = 1.25, chromaWeight = 1.15 } = {}) {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(w * h * 4);
  const cache = new Map();
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const r = data[o], g = data[o + 1], b = data[o + 2];
    const key = ((r >> 1) << 14) | ((g >> 1) << 7) | (b >> 1);
    let idx = cache.get(key);
    if (idx === undefined) {
      idx = nearestEntryIdx(r, g, b, paletteEntries, lWeight, chromaWeight);
      cache.set(key, idx);
    }
    const [pr, pg, pb] = paletteEntries[idx].rgb;
    out[o] = pr;
    out[o + 1] = pg;
    out[o + 2] = pb;
    out[o + 3] = 255;
  }
  return { width: w, height: h, data: out };
}

/**
 * Gently grade a raw bezel image ONLY if needed so dark bezels keep crisp blueprints/rivets
 * while strictly staying under mean luminance 0.165 (safely below 0.18).
 */
function gradeBezelImage(img, { targetMax = 0.145, targetMin = 0.095 } = {}) {
  const { width: w, height: h, data } = img;
  const cur = computeMeanLuminance(img).maxMean;
  let gain = 1.0;
  let gamma = 1.0;
  if (cur > targetMax) {
    gain = targetMax / cur;
    gamma = 1.12;
  } else if (cur < targetMin && cur > 0.01) {
    gain = Math.min(1.45, targetMin / cur);
    gamma = 0.94;
  }
  const out = new Uint8Array(data.length);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    let r = Math.pow(data[o] / 255, gamma) * gain;
    let g = Math.pow(data[o + 1] / 255, gamma) * gain;
    let b = Math.pow(data[o + 2] / 255, gamma) * gain;
    // Soft highlight knee so small bright sparks/lamps don't compete with foreground HUD
    r = Math.min(0.55, r);
    g = Math.min(0.50, g);
    b = Math.min(0.56, b);
    out[o] = Math.max(0, Math.min(255, Math.round(r * 255)));
    out[o + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
    out[o + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
    out[o + 3] = 255;
  }
  return { width: w, height: h, data: out };
}

function nearestEntryIdx(r, g, b, entries, lWeight = 1.15, chromaWeight = 1.25) {
  const lab = rgbToOklab(r, g, b);
  let best = 0;
  let bestD = Infinity;
  for (let k = 0; k < entries.length; k++) {
    const p = entries[k].lab;
    const dL = (lab[0] - p[0]) * lWeight;
    const dA = (lab[1] - p[1]) * chromaWeight;
    const dB = (lab[2] - p[2]) * chromaWeight;
    const d = dL * dL + dA * dA + dB * dB;
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}

/**
 * Reduce unique colors in an image to at most `maxColors`, combining frequency with
 * OKLab farthest-point perceptual diversity so rare bright accents (gold trim, glowing cores,
 * searchlight flares) are preserved alongside dominant hull/background ramps!
 */
function reduceColorsStrictly(img, paletteEntries, maxColors, requiredHexes = [OUTLINE]) {
  const { width: w, height: h, data } = img;
  const counts = new Map();
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3] < 128) continue;
    const hx = rgbToHex(data[o], data[o + 1], data[o + 2]);
    counts.set(hx, (counts.get(hx) ?? 0) + 1);
  }
  if (counts.size <= maxColors) return img;

  const byHex = new Map(paletteEntries.map((e) => [e.hex, e]));
  const kept = new Set();
  for (const rh of requiredHexes) {
    const low = rh.toLowerCase();
    if (counts.has(low) && kept.size < maxColors) kept.add(low);
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  // Reserve 65% of slots for most frequent colors, remaining 35% by weighted (count^0.35 * minDistToKept)
  const freqQuota = Math.max(kept.size, Math.floor(maxColors * 0.65));
  for (const [hx] of sorted) {
    if (kept.size >= freqQuota) break;
    kept.add(hx);
  }
  while (kept.size < maxColors) {
    const keptLabs = [...kept].map((hx) => (byHex.get(hx) ?? buildPaletteEntries([hx])[0]).lab);
    let bestHx = null;
    let bestScore = -1;
    for (const [hx, cnt] of sorted) {
      if (kept.has(hx)) continue;
      const lab = (byHex.get(hx) ?? buildPaletteEntries([hx])[0]).lab;
      let minD = Infinity;
      for (const kl of keptLabs) {
        const dL = lab[0] - kl[0];
        const dA = lab[1] - kl[1];
        const dB = lab[2] - kl[2];
        const d = dL * dL + (dA * dA + dB * dB) * 1.4;
        if (d < minD) minD = d;
      }
      const score = Math.sqrt(minD) * Math.pow(cnt, 0.32);
      if (score > bestScore) {
        bestScore = score;
        bestHx = hx;
      }
    }
    if (!bestHx) break;
    kept.add(bestHx);
  }

  const keptEntries = [...kept].map((hx) => byHex.get(hx) ?? buildPaletteEntries([hx])[0]);
  const out = data.slice();
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (out[o + 3] < 128) continue;
    const hx = rgbToHex(out[o], out[o + 1], out[o + 2]);
    if (kept.has(hx)) continue;
    const k = nearestEntryIdx(out[o], out[o + 1], out[o + 2], keptEntries, 1.25, 1.15);
    const [r, g, b] = keptEntries[k].rgb;
    out[o] = r;
    out[o + 1] = g;
    out[o + 2] = b;
    out[o + 3] = 255;
  }
  return { width: w, height: h, data: out };
}

function forceOpaqueAndPalette(img, paletteEntries, allowedSet) {
  const { width: w, height: h, data } = img;
  const out = data.slice();
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    out[o + 3] = 255;
    const hx = rgbToHex(out[o], out[o + 1], out[o + 2]);
    if (!allowedSet.has(hx)) {
      const k = nearestEntryIdx(out[o], out[o + 1], out[o + 2], paletteEntries, 1.15, 1.3);
      const [r, g, b] = paletteEntries[k].rgb;
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
    }
  }
  return { width: w, height: h, data: out };
}

function setPx(img, x, y, hexStr) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const [r, g, b] = hexToRgb(hexStr);
  const o = (y * img.width + x) * 4;
  img.data[o] = r;
  img.data[o + 1] = g;
  img.data[o + 2] = b;
  img.data[o + 3] = 255;
}

// ─────────────────────────────────────────────────────────────────────────────
// Raw NB3 -> 1x Source Snapping
// ─────────────────────────────────────────────────────────────────────────────

function snapBezelRawToSource(rawImg) {
  const cropped = centerCropToAspect(rawImg, BEZEL_W / BEZEL_H);
  let targetMax = 0.145;
  let bestImg = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const graded = gradeBezelImage(cropped, { targetMax, targetMin: 0.10 });
    const down = areaDownsample(graded, BEZEL_W, BEZEL_H, { sharpen: 0.35 });
    let snapped = quantizeOklab(down, BEZEL_ENTRIES, { lWeight: 1.35, chromaWeight: 1.15 });
    snapped = forceOpaqueAndPalette(snapped, BEZEL_ENTRIES, BEZEL_SET);
    snapped = reduceColorsStrictly(snapped, BEZEL_ENTRIES, BEZEL_MAX_COLORS - 4, [OUTLINE, '#11151e', '#1a2030', '#252c39']);
    snapped = eliminateAllOrphans(snapped, { maxPasses: 2 });
    const luma = computeMeanLuminance(snapped).maxMean;
    bestImg = snapped;
    if (luma <= 0.165) break;
    targetMax *= 0.82;
  }
  return bestImg;
}

function snapEndingRawToSource(rawImg, spec = {}) {
  const trimX = Math.floor(rawImg.width * 0.015);
  const innerW = rawImg.width - trimX * 2;
  const targetAspect = ENDING_W / ENDING_H;
  const cropH = Math.max(1, Math.min(rawImg.height, Math.round(innerW / targetAspect)));
  const cropYFrac = spec.cropYFrac ?? 0.5;
  const cropY = Math.max(0, Math.min(rawImg.height - cropH, Math.floor((rawImg.height - cropH) * cropYFrac)));
  const cropped = cropRect(rawImg, trimX, cropY, innerW, cropH);

  const down = areaDownsample(cropped, ENDING_W, ENDING_H, { sharpen: 0.28 });
  let snapped = quantizeOklab(down, TITLE_ENTRIES, { lWeight: 1.22, chromaWeight: 1.18 });
  snapped = forceOpaqueAndPalette(snapped, TITLE_ENTRIES, TITLE_SET);
  snapped = reduceColorsStrictly(snapped, TITLE_ENTRIES, ENDING_MAX_COLORS - 3, [OUTLINE]);
  snapped = eliminateAllOrphans(snapped, { maxPasses: 2 });
  return snapped;
}

function snapDossierRawToSource(rawImg) {
  const cropped = centerCropToAspect(rawImg, DOSSIER_W / DOSSIER_H);
  const down = areaDownsample(cropped, DOSSIER_W, DOSSIER_H, { sharpen: 0.35 });
  let snapped = quantizeOklab(down, UNITS_ENTRIES, { lWeight: 1.25, chromaWeight: 1.15 });
  snapped = forceOpaqueAndPalette(snapped, UNITS_ENTRIES, UNITS_SET);
  snapped = reduceColorsStrictly(snapped, UNITS_ENTRIES, DOSSIER_MAX_COLORS - 4, [OUTLINE]);
  snapped = eliminateAllOrphans(snapped, { maxPasses: 1 });
  return snapped;
}

/**
 * Measure 4-connected color component fragmentation on an opaque image.
 * Used as a hard readability gate on 64x40 boss tactical recon dossiers so downsampled
 * micro-confetti cannot regress back into noisy unreadable thumbnails.
 */
export function measureFragmentation(img, { maxArea = 3 } = {}) {
  const { width: w, height: h, data } = img;
  const vis = new Uint8Array(w * h);
  const qx = new Int32Array(w * h);
  const qy = new Int32Array(w * h);
  let tinyComp = 0;
  let totalComp = 0;
  let tinyPx = 0;
  let totalPx = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (vis[idx]) continue;
      const o = idx * 4;
      if (data[o + 3] === 0) continue;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      let head = 0;
      let tail = 0;
      qx[tail] = x;
      qy[tail] = y;
      tail++;
      vis[idx] = 1;
      while (head < tail) {
        const cx = qx[head];
        const cy = qy[head];
        head++;
        if (cx + 1 < w) {
          const ni = cy * w + cx + 1;
          const no = ni * 4;
          if (!vis[ni] && data[no + 3] > 0 && data[no] === r && data[no + 1] === g && data[no + 2] === b) {
            vis[ni] = 1; qx[tail] = cx + 1; qy[tail] = cy; tail++;
          }
        }
        if (cx - 1 >= 0) {
          const ni = cy * w + cx - 1;
          const no = ni * 4;
          if (!vis[ni] && data[no + 3] > 0 && data[no] === r && data[no + 1] === g && data[no + 2] === b) {
            vis[ni] = 1; qx[tail] = cx - 1; qy[tail] = cy; tail++;
          }
        }
        if (cy + 1 < h) {
          const ni = (cy + 1) * w + cx;
          const no = ni * 4;
          if (!vis[ni] && data[no + 3] > 0 && data[no] === r && data[no + 1] === g && data[no + 2] === b) {
            vis[ni] = 1; qx[tail] = cx; qy[tail] = cy + 1; tail++;
          }
        }
        if (cy - 1 >= 0) {
          const ni = (cy - 1) * w + cx;
          const no = ni * 4;
          if (!vis[ni] && data[no + 3] > 0 && data[no] === r && data[no + 1] === g && data[no + 2] === b) {
            vis[ni] = 1; qx[tail] = cx; qy[tail] = cy - 1; tail++;
          }
        }
      }
      totalComp++;
      totalPx += tail;
      if (tail <= maxArea) {
        tinyComp++;
        tinyPx += tail;
      }
    }
  }
  return {
    totalComp,
    tinyComp,
    tinyCompFrac: totalComp > 0 ? tinyComp / totalComp : 0,
    tinyPxFrac: totalPx > 0 ? tinyPx / totalPx : 0,
  };
}

/**
 * Absorb tiny 4-connected interior color speckles (area <= maxArea) into their dominant
 * 4-connected neighbor color so small 64x40 recon silhouettes read as solid 16-bit armor planes.
 */
function absorbTinyComponents(img, { maxArea = 3, passes = 4, protectHexes = new Set() } = {}) {
  const { width: w, height: h } = img;
  const out = img.data.slice();
  const qx = new Int32Array(w * h);
  const qy = new Int32Array(w * h);

  for (let pass = 0; pass < passes; pass++) {
    const vis = new Uint8Array(w * h);
    let changed = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (vis[idx]) continue;
        const o = idx * 4;
        if (out[o + 3] < 128) continue;
        const r = out[o];
        const g = out[o + 1];
        const b = out[o + 2];
        const hx = rgbToHex(r, g, b);
        let head = 0;
        let tail = 0;
        qx[tail] = x;
        qy[tail] = y;
        tail++;
        vis[idx] = 1;
        while (head < tail) {
          const cx = qx[head];
          const cy = qy[head];
          head++;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const ni = ny * w + nx;
            if (vis[ni]) continue;
            const no = ni * 4;
            if (out[no + 3] < 128) continue;
            if (out[no] === r && out[no + 1] === g && out[no + 2] === b) {
              vis[ni] = 1;
              qx[tail] = nx;
              qy[tail] = ny;
              tail++;
            }
          }
        }
        if (tail > maxArea || protectHexes.has(hx)) continue;

        // Pick dominant non-outline opaque neighbor color (or fallback to any opaque neighbor)
        const nbrs = new Map();
        const allNbrs = new Map();
        for (let k = 0; k < tail; k++) {
          const cx = qx[k];
          const cy = qy[k];
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const no = (ny * w + nx) * 4;
            if (out[no + 3] < 128) continue;
            if (out[no] === r && out[no + 1] === g && out[no + 2] === b) continue;
            const nh = rgbToHex(out[no], out[no + 1], out[no + 2]);
            allNbrs.set(nh, (allNbrs.get(nh) ?? 0) + 1);
            if (nh !== OUTLINE) nbrs.set(nh, (nbrs.get(nh) ?? 0) + 1);
          }
        }
        const pool = nbrs.size > 0 ? nbrs : allNbrs;
        if (pool.size === 0) continue;
        let bestHex = null;
        let bestCnt = -1;
        for (const [nh, cnt] of pool.entries()) {
          if (cnt > bestCnt) {
            bestCnt = cnt;
            bestHex = nh;
          }
        }
        if (bestHex) {
          const [nr, ng, nb] = hexToRgb(bestHex);
          for (let k = 0; k < tail; k++) {
            const po = (qy[k] * w + qx[k]) * 4;
            out[po] = nr;
            out[po + 1] = ng;
            out[po + 2] = nb;
          }
          changed++;
        }
      }
    }
    if (changed === 0) break;
  }
  return { width: w, height: h, data: out };
}

/**
 * Deterministic 16-boss Tactical Recon Dossier assembly from our committed Wave-C NB3
 * in-game boss sprite sheets (`assets/sprites/*-boss/sheet.png`).
 * Produces razor-sharp, zero-noise 64x40 reconnaissance silhouettes over a clean dark-navy
 * radar scope backdrop that match the exact boss war machine the player is about to face.
 */
const BOSS_RECON_LAYOUTS = {
  boss_s1_colossus: {
    pack: 'core-s1-boss',
    parts: [
      { id: 'v8b_s1_hull', dx: 0, dy: 0 },
      { id: 'v8b_s1_core_exposed', dx: 0, dy: 0 },
      { id: 'v8b_s1_tfl_d08', dx: -48, dy: 28 },
      { id: 'v8b_s1_tfr_d08', dx: 46, dy: 28 },
      { id: 'v8b_s1_trl_d08', dx: -48, dy: -32 },
      { id: 'v8b_s1_trr_d08', dx: 46, dy: -32 },
    ],
  },
  boss_s2_dreadnought: {
    pack: 'core-s2-boss',
    parts: [
      { id: 'v8b_cs2_hull', dx: 0, dy: 0 },
      { id: 'v8b_cs2_battery_l', dx: -36, dy: -44 },
      { id: 'v8b_cs2_battery_r', dx: 36, dy: -44 },
      { id: 'v8b_cs2_core_exposed', dx: 0, dy: 0 },
      { id: 'v8b_cs2_turret_d04', dx: -72, dy: 36 },
      { id: 'v8b_cs2_turret_d04', dx: 72, dy: 36 },
      { id: 'v8b_cs2_turret_d04', dx: -76, dy: -32 },
      { id: 'v8b_cs2_turret_d04', dx: 76, dy: -32 },
    ],
  },
  boss_s3_rail_fortress: {
    pack: 'core-s3-boss',
    parts: [
      { id: 'v8b_cs3_hull', dx: 0, dy: 0 },
      { id: 'v8b_cs3_core_exposed', dx: 0, dy: 0 },
      { id: 'v8b_cs3_cannon_d08', dx: -56, dy: 40 },
      { id: 'v8b_cs3_cannon_d08', dx: 56, dy: 40 },
      { id: 'v8b_cs3_rack_d08', dx: -56, dy: -40 },
      { id: 'v8b_cs3_rack_d08', dx: 56, dy: -40 },
    ],
  },
  boss_s4_twin_leviathan: {
    pack: 'core-s4-boss',
    parts: [
      { id: 'v8b_s4_bridge_intact', dx: 0, dy: 0 },
      { id: 'v8b_s4_hull_l', dx: 0, dy: 0 },
      { id: 'v8b_s4_hull_r', dx: 0, dy: 0 },
      { id: 'v8b_s4_core_exposed', dx: -68, dy: 0 },
      { id: 'v8b_s4_core_exposed', dx: 68, dy: 0 },
      { id: 'v8b_s4_tf_d08', dx: -92, dy: 36 },
      { id: 'v8b_s4_tf_d08', dx: 92, dy: 36 },
      { id: 'v8b_s4_tr_d08', dx: -92, dy: -36 },
      { id: 'v8b_s4_tr_d08', dx: 92, dy: -36 },
    ],
  },
  boss_s5_cryo_carrier: {
    pack: 'core-s5-boss',
    parts: [
      { id: 'v8b_s5_hull', dx: 0, dy: 0 },
      { id: 'v8b_s5_pylon_l', dx: -36, dy: -44 },
      { id: 'v8b_s5_pylon_r', dx: 36, dy: -44 },
      { id: 'v8b_s5_core_exposed', dx: 0, dy: 0 },
      { id: 'v8b_s5_gun_d08', dx: -68, dy: 36 },
      { id: 'v8b_s5_gun_d08', dx: 68, dy: 36 },
      { id: 'v8b_s5_mortar_d08', dx: -68, dy: -36 },
      { id: 'v8b_s5_mortar_d08', dx: 68, dy: -36 },
    ],
  },
  boss_s6_otakebi: {
    pack: 'core-s6-boss',
    parts: [
      { id: 'v8b_s6_wing_l_0', dx: -86, dy: 4 },
      { id: 'v8b_s6_wing_r_0', dx: 86, dy: 4 },
      { id: 'v8b_s6_hull', dx: 0, dy: 0 },
      { id: 'v8b_s6_pylon_l', dx: -52, dy: 12 },
      { id: 'v8b_s6_pylon_r', dx: 52, dy: 12 },
      { id: 'v8b_s6_core_exposed', dx: 0, dy: 0 },
    ],
  },
  boss_c1_heavy_tank: {
    pack: 'c1-boss',
    rotate90: true,
    parts: [
      { id: 'v8b_c1_hull', dx: 0, dy: 0 },
      { id: 'v8b_c1_turret_d00', dx: 0, dy: 2 },
      { id: 'v8b_c1_gun_d00', dx: 0, dy: 2 },
    ],
  },
  boss_c2_gantry: {
    pack: 's2-boss',
    parts: [
      { id: 'v8b_c2_hull', dx: 0, dy: 0 },
      { id: 'v8b_c2_casemate_l', dx: -72, dy: -20 },
      { id: 'v8b_c2_casemate_r', dx: 72, dy: -20 },
      { id: 'v8b_c2_core_exposed', dx: 0, dy: -4 },
      { id: 'v8b_c2_turret_d08', dx: -62, dy: 28 },
      { id: 'v8b_c2_turret_d08', dx: 62, dy: 28 },
    ],
  },
  boss_c3_battleship: {
    pack: 'c3-boss',
    rotate90: true,
    parts: [
      { id: 'v8b_c3_hull', dx: 0, dy: 0 },
      { id: 'v8b_c3_core_exposed', dx: 0, dy: 24 },
      { id: 'v8b_c3_turret_d08', dx: -28, dy: 72 },
      { id: 'v8b_c3_turret_d08', dx: 28, dy: 72 },
      { id: 'v8b_c3_turret_d08', dx: -28, dy: -56 },
      { id: 'v8b_c3_turret_d08', dx: 28, dy: -56 },
    ],
  },
  boss_c4_rail_dome: {
    pack: 'c4-boss',
    parts: [
      { id: 'v8b_c4_trestle', dx: 0, dy: -56 },
      { id: 'v8b_c4_trestle', dx: 0, dy: 56 },
      { id: 'v8b_c4_hull', dx: 0, dy: 0 },
      { id: 'v8b_c4_crown_0', dx: 0, dy: -14 },
      { id: 'v8b_c4_core_exposed', dx: 0, dy: -16 },
    ],
  },
  boss_c5_hover_tank: {
    pack: 'c5-boss',
    parts: [
      { id: 'v8b_c5_podl_d08', dx: -92, dy: 8 },
      { id: 'v8b_c5_podr_d08', dx: 92, dy: 8 },
      { id: 'v8b_c5_hull', dx: 0, dy: 0 },
      { id: 'v8b_c5_core_exposed', dx: 0, dy: 4 },
    ],
  },
  boss_c6_super_bomber: {
    pack: 'c6-boss',
    parts: [
      { id: 'v8b_c6_hull', dx: 0, dy: 0 },
      { id: 'v8b_c6_core_exposed', dx: 0, dy: 4 },
      { id: 'v8b_c6_gunf_d08', dx: -82, dy: 24 },
      { id: 'v8b_c6_gunf_d08', dx: 82, dy: 24 },
    ],
  },
  boss_c7_bomber_trio: {
    pack: 'c7-boss',
    parts: [
      { id: 'v8b_c7_wl_t0_b0', dx: -62, dy: -16 },
      { id: 'v8b_c7_wr_t0_b0', dx: 62, dy: -16 },
      { id: 'v8b_c7_lead_t0_b0', dx: 0, dy: 12 },
      { id: 'v8b_c7_core_exposed', dx: 0, dy: 12 },
    ],
  },
  boss_c8_carrier: {
    pack: 'c8-boss',
    rotate90: true,
    parts: [
      { id: 'v8b_c8_hull', dx: 0, dy: 0 },
      { id: 'v8b_c8_core_exposed', dx: -10, dy: 10 },
      { id: 'v8b_c8_lift_d08', dx: -26, dy: -74 },
      { id: 'v8b_c8_lift_d08', dx: -26, dy: 76 },
    ],
  },
  boss_c9_hovercraft_trio: {
    pack: 'c9-boss',
    parts: [
      { id: 'v8b_c9_escort_a', dx: -84, dy: 16 },
      { id: 'v8b_c9_escort_g', dx: 84, dy: 16 },
      { id: 'v8b_c9_hull', dx: 0, dy: -6 },
      { id: 'v8b_c9_core_exposed', dx: 0, dy: -6 },
    ],
  },
  boss_c10_mega_fortress: {
    pack: 'c10-boss',
    parts: [
      { id: 'v8b_c10_hull', dx: 0, dy: 0 },
      { id: 'v8b_c10_core_exposed', dx: 0, dy: 68 },
      { id: 'v8b_c10_main_d08', dx: 36, dy: -56 },
      { id: 'v8b_c10_gun_d08', dx: -74, dy: -54 },
      { id: 'v8b_c10_gun_d08', dx: -74, dy: 58 },
      { id: 'v8b_c10_gun_d08', dx: 74, dy: 58 },
    ],
  },
};

function rotate90Ccw(img) {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const so = (y * w + x) * 4;
      const nx = y;
      const ny = w - 1 - x;
      const doff = (ny * h + nx) * 4;
      out[doff] = data[so];
      out[doff + 1] = data[so + 1];
      out[doff + 2] = data[so + 2];
      out[doff + 3] = data[so + 3];
    }
  }
  return { width: h, height: w, data: out };
}

function composeBossReconSource(spec) {
  const layout = BOSS_RECON_LAYOUTS[spec.bossId];
  if (!layout) throw new Error(`Missing BOSS_RECON_LAYOUTS entry for ${spec.bossId}`);

  const packDir = join(ROOT, 'assets/sprites', layout.pack);
  const manifest = JSON.parse(readFileSync(join(packDir, 'manifest.json'), 'utf8'));
  const sheet = readPng(join(packDir, manifest.image));
  const byId = new Map(manifest.sprites.map((s) => [s.id, s]));

  // Compute bounding box of assembled parts around origin (0, 0)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const resolved = [];
  for (const part of layout.parts) {
    const entry = byId.get(part.id);
    if (!entry) continue;
    const x0 = Math.round(part.dx - entry.anchorX);
    const y0 = Math.round(part.dy - entry.anchorY);
    minX = Math.min(minX, x0);
    minY = Math.min(minY, y0);
    maxX = Math.max(maxX, x0 + entry.w);
    maxY = Math.max(maxY, y0 + entry.h);
    resolved.push({ entry, x0, y0 });
  }
  const cw = Math.max(1, maxX - minX);
  const ch = Math.max(1, maxY - minY);
  const comp = new Uint8Array(cw * ch * 4);
  for (const { entry, x0, y0 } of resolved) {
    for (let sy = 0; sy < entry.h; sy++) {
      for (let sx = 0; sx < entry.w; sx++) {
        const so = ((entry.y + sy) * sheet.width + entry.x + sx) * 4;
        if (sheet.data[so + 3] < 128) continue;
        const dx = x0 - minX + sx;
        const dy = y0 - minY + sy;
        const doff = (dy * cw + dx) * 4;
        comp[doff] = sheet.data[so];
        comp[doff + 1] = sheet.data[so + 1];
        comp[doff + 2] = sheet.data[so + 2];
        comp[doff + 3] = 255;
      }
    }
  }

  // Tight crop to opaque pixels
  let bx0 = cw, by0 = ch, bx1 = -1, by1 = -1;
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      if (comp[(y * cw + x) * 4 + 3] >= 128) {
        if (x < bx0) bx0 = x;
        if (y < by0) by0 = y;
        if (x > bx1) bx1 = x;
        if (y > by1) by1 = y;
      }
    }
  }
  let tight = cropRect({ width: cw, height: ch, data: comp }, bx0, by0, bx1 - bx0 + 1, by1 - by0 + 1);
  if (layout.rotate90) tight = rotate90Ccw(tight);

  // Proportional fit inside inner 52x30 recon viewport (leaving clean border + corner bracket margin)
  const maxW = 52;
  const maxH = 30;
  const scale = Math.min(maxW / tight.width, maxH / tight.height);
  const tw = Math.max(12, Math.round(tight.width * scale));
  const th = Math.max(10, Math.round(tight.height * scale));

  // Alpha-aware box downsample with chroma-salient majority voting onto units.json
  const sprData = new Uint8Array(tw * th * 4);
  for (let ty = 0; ty < th; ty++) {
    const sy0 = Math.floor((ty * tight.height) / th);
    const sy1 = Math.max(sy0 + 1, Math.ceil(((ty + 1) * tight.height) / th));
    for (let tx = 0; tx < tw; tx++) {
      const sx0 = Math.floor((tx * tight.width) / tw);
      const sx1 = Math.max(sx0 + 1, Math.ceil(((tx + 1) * tight.width) / tw));
      let opaque = 0;
      let total = 0;
      const colScore = new Map();
      for (let sy = sy0; sy < Math.min(tight.height, sy1); sy++) {
        for (let sx = sx0; sx < Math.min(tight.width, sx1); sx++) {
          total++;
          const so = (sy * tight.width + sx) * 4;
          if (tight.data[so + 3] < 128) continue;
          opaque++;
          const r = tight.data[so];
          const g = tight.data[so + 1];
          const b = tight.data[so + 2];
          const hx = rgbToHex(r, g, b);
          // Mild chroma salience boost so glowing cores, trim stripes, and highlights survive downscaling
          const mx = Math.max(r, g, b) / 255;
          const mn = Math.min(r, g, b) / 255;
          const sat = mx > 0 ? (mx - mn) / mx : 0;
          const weight = hx === OUTLINE ? 0.55 : 1 + sat * mx * 1.15;
          colScore.set(hx, (colScore.get(hx) ?? 0) + weight);
        }
      }
      if (opaque / Math.max(1, total) < 0.38) continue;
      let bestHx = OUTLINE;
      let bestW = -1;
      for (const [hx, wVal] of colScore.entries()) {
        if (wVal > bestW) {
          bestW = wVal;
          bestHx = hx;
        }
      }
      const [pr, pg, pb] = hexToRgb(bestHx);
      const doff = (ty * tw + tx) * 4;
      sprData[doff] = pr;
      sprData[doff + 1] = pg;
      sprData[doff + 2] = pb;
      sprData[doff + 3] = 255;
    }
  }

  let bossSpr = { width: tw, height: th, data: sprData };
  // Enforce strict units.json membership & crisp 10-color boss block budget before compositing
  for (let i = 0; i < tw * th; i++) {
    const o = i * 4;
    if (bossSpr.data[o + 3] < 128) continue;
    const hx = rgbToHex(bossSpr.data[o], bossSpr.data[o + 1], bossSpr.data[o + 2]);
    if (!UNITS_SET.has(hx)) {
      const k = nearestEntryIdx(bossSpr.data[o], bossSpr.data[o + 1], bossSpr.data[o + 2], UNITS_ENTRIES, 1.2, 1.25);
      const [r, g, b] = UNITS_ENTRIES[k].rgb;
      bossSpr.data[o] = r;
      bossSpr.data[o + 1] = g;
      bossSpr.data[o + 2] = b;
    }
  }
  bossSpr = reduceColorsStrictly(bossSpr, UNITS_ENTRIES, 10, [OUTLINE]);
  bossSpr = absorbTinyComponents(bossSpr, { maxArea: 3, passes: 5 });
  bossSpr = eliminateAllOrphans(bossSpr, { maxPasses: 4 });

  // Build crisp 64x40 dark-navy tactical radar-scope backdrop (clean solid blocks, zero confetti)
  const bgData = new Uint8Array(DOSSIER_W * DOSSIER_H * 4);
  const bgImg = { width: DOSSIER_W, height: DOSSIER_H, data: bgData };
  const deepNavy = '#0b0d1a';
  const scopeBase = '#11151e';
  const scopeMid = '#1a2030';
  const gridCol = '#252c39';
  const cx = Math.floor(DOSSIER_W / 2);
  const cy = Math.floor(DOSSIER_H / 2);

  for (let y = 0; y < DOSSIER_H; y++) {
    for (let x = 0; x < DOSSIER_W; x++) {
      // Subtle top/bottom vignette band in solid 2-tone scope navy
      const isVignette = y <= 5 || y >= DOSSIER_H - 6 || x <= 4 || x >= DOSSIER_W - 5;
      let col = isVignette ? deepNavy : scopeBase;
      // Clean solid tactical radar grid (every 12px horizontally, 10px vertically)
      if (!isVignette && (x === cx || y === cy)) {
        col = scopeMid;
      } else if (!isVignette && ((x - cx) % 12 === 0 || (y - cy) % 10 === 0)) {
        col = scopeMid;
      }
      // Subtle center range tick bar on edges
      if (y === cy && (x === 3 || x === 4 || x === DOSSIER_W - 4 || x === DOSSIER_W - 5)) {
        col = gridCol;
      }
      setPx(bgImg, x, y, col);
    }
  }

  // Center the boss silhouette cleanly inside 64x40 with a crisp 1px #0b0d1a silhouette outline
  // and subtle 1px dark-steel drop shadow offset (+1, +1) for strong figure-ground separation
  const ox = Math.floor((DOSSIER_W - tw) / 2);
  const oy = Math.floor((DOSSIER_H - th) / 2);

  // Pass 1: 1px #0b0d1a silhouette rim around opaque boss pixels (and +2,+2 cast drop shadow)
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      if (bossSpr.data[(y * tw + x) * 4 + 3] < 128) continue;
      setPx(bgImg, ox + x + 2, oy + y + 2, deepNavy);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        setPx(bgImg, ox + x + dx, oy + y + dy, OUTLINE);
      }
    }
  }
  // Pass 2: Blit crisp boss pixels
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const so = (y * tw + x) * 4;
      if (bossSpr.data[so + 3] < 128) continue;
      const tx = ox + x;
      const ty = oy + y;
      if (tx < 2 || ty < 2 || tx >= DOSSIER_W - 2 || ty >= DOSSIER_H - 2) continue;
      const doff = (ty * DOSSIER_W + tx) * 4;
      bgImg.data[doff] = bossSpr.data[so];
      bgImg.data[doff + 1] = bossSpr.data[so + 1];
      bgImg.data[doff + 2] = bossSpr.data[so + 2];
      bgImg.data[doff + 3] = 255;
    }
  }

  return eliminateAllOrphans(bgImg, { maxPasses: 3 });
}

/**
 * W3A: compose a committed native-1x PixelLab boss portrait (`pl_sources/<bossId>.png`, transparent, trimmed to at
 * most DOSSIER_ART_W x DOSSIER_ART_H) into the 64x40 pre-frame dossier source: the exact tactical scope backdrop
 * (bg #0b0d1a vignette, scope #11151e, grid #1a2030 every 12/10 px, #252c39 range ticks), the art centred inside
 * DOSSIER_SAFE with a crisp 1px #0b0d1a outline ring, then 4-neighbour orphan cleanup around the safe box only.
 * Shared by buildAll (16 dossiers) and tools/spritegen/buildCoreBossDossiers7to10.ts (Core S7-S10).
 */
export function composePlDossierSource(pl) {
  let x0 = pl.width, y0 = pl.height, x1 = -1, y1 = -1;
  for (let y = 0; y < pl.height; y++) {
    for (let x = 0; x < pl.width; x++) {
      const a = pl.data[(y * pl.width + x) * 4 + 3];
      if (a !== 0 && a !== 255) throw new Error(`pl source has semi-alpha at (${x},${y})`);
      if (a === 255) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
  }
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  if (x1 < 0 || w > DOSSIER_ART_W || h > DOSSIER_ART_H) throw new Error(`pl source art ${w}x${h} exceeds ${DOSSIER_ART_W}x${DOSSIER_ART_H}`);
  const img = { width: DOSSIER_W, height: DOSSIER_H, data: new Uint8Array(DOSSIER_W * DOSSIER_H * 4) };
  const cx = DOSSIER_W >> 1;
  const cy = DOSSIER_H >> 1;
  for (let y = 0; y < DOSSIER_H; y++) {
    for (let x = 0; x < DOSSIER_W; x++) {
      const isVignette = y <= 5 || y >= DOSSIER_H - 6 || x <= 4 || x >= DOSSIER_W - 5;
      let col = isVignette ? OUTLINE : '#11151e';
      if (!isVignette && ((x - cx) % 12 === 0 || (y - cy) % 10 === 0)) col = '#1a2030';
      if (y === cy && (x === 3 || x === 4 || x === DOSSIER_W - 4 || x === DOSSIER_W - 5)) col = '#252c39';
      setPx(img, x, y, col);
    }
  }
  const ox = DOSSIER_SAFE.x0 + ((DOSSIER_ART_W - w) >> 1);
  const oy = DOSSIER_SAFE.y0 + ((DOSSIER_ART_H - h) >> 1);
  const art = (x, y) => x >= 0 && y >= 0 && x < w && y < h && pl.data[((y0 + y) * pl.width + x0 + x) * 4 + 3] === 255;
  for (let y = -1; y <= h; y++) {
    for (let x = -1; x <= w; x++) {
      if (art(x, y)) {
        const so = ((y0 + y) * pl.width + x0 + x) * 4;
        img.data.set([pl.data[so], pl.data[so + 1], pl.data[so + 2], 255], ((oy + y) * DOSSIER_W + ox + x) * 4);
      } else if (art(x - 1, y) || art(x + 1, y) || art(x, y - 1) || art(x, y + 1)) {
        setPx(img, ox + x, oy + y, OUTLINE);
      }
    }
  }
  const protectedMask = new Uint8Array(DOSSIER_W * DOSSIER_H);
  for (let y = 0; y < DOSSIER_H; y++) {
    for (let x = 0; x < DOSSIER_W; x++) {
      if (x < DOSSIER_SAFE.x0 - 1 || x > DOSSIER_SAFE.x1 + 1 || y < DOSSIER_SAFE.y0 - 1 || y > DOSSIER_SAFE.y1 + 1) protectedMask[y * DOSSIER_W + x] = 1;
    }
  }
  return eliminateAllOrphans(img, { maxPasses: 4, protectedMask });
}

export function composeBossDossierSources() {
  mkdirSync(BOSS_SRC_DIR, { recursive: true });
  for (const spec of BOSS_DOSSIER_SPECS) {
    const fileBase = `dossier_${spec.bossId}`;
    const srcImg = composeBossReconSource(spec);
    writePng(join(BOSS_SRC_DIR, `${fileBase}.png`), srcImg);
    const frag = measureFragmentation(srcImg, { maxArea: 3 });
    const audit = auditAsset(srcImg);
    console.log(
      `[recon] ${fileBase}: cols=${audit.uniqueColors} orph=${audit.orphans} tinyComp=${(frag.tinyCompFrac * 100).toFixed(1)}% tinyPx=${(frag.tinyPxFrac * 100).toFixed(1)}% comps=${frag.totalComp}`,
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic 1x Source -> Final Framed Assets
// ─────────────────────────────────────────────────────────────────────────────

function buildFinalBezel(spec, srcImg) {
  const img = { width: BEZEL_W, height: BEZEL_H, data: srcImg.data.slice() };
  const isLeft = spec.side === 'left';
  const innerX = isLeft ? BEZEL_W - 1 : 0;
  const innerX2 = isLeft ? BEZEL_W - 2 : 1;
  const innerX3 = isLeft ? BEZEL_W - 3 : 2;
  const outerX = isLeft ? 0 : BEZEL_W - 1;
  const outerX2 = isLeft ? 1 : BEZEL_W - 2;
  const outerX3 = isLeft ? 2 : BEZEL_W - 3;

  // Crisp 1px cabinet outline + dark steel inner edge bevel facing the playfield
  for (let y = 0; y < BEZEL_H; y++) {
    setPx(img, innerX, y, OUTLINE);
    setPx(img, innerX2, y, '#252c39');
    setPx(img, innerX3, y, '#11151e');
    setPx(img, outerX, y, OUTLINE);
    if (spec.campaign === 'classic') {
      // Subtle muted ochre/crimson arcade outer rim hazard stripe ticks (2px wide, strictly dark)
      const band = Math.floor((y + (isLeft ? 0 : 4)) / 6) % 2;
      const stripeCol = band === 0 ? '#643c22' : '#581d15';
      setPx(img, outerX2, y, stripeCol);
      setPx(img, outerX3, y, OUTLINE);
    } else {
      setPx(img, outerX2, y, '#1a2030');
      setPx(img, outerX3, y, '#11151e');
    }
  }
  // Subtle recessed brass rivet pairs along the inner playfield border every 36px
  for (let ry = 18; ry < BEZEL_H - 12; ry += 36) {
    setPx(img, innerX2, ry, '#5c431e');
    setPx(img, innerX2, ry + 1, '#946d2e');
    setPx(img, innerX3, ry, '#2b2012');
    setPx(img, innerX3, ry + 1, '#5c431e');
  }
  // Top & bottom 1px dark anchor edge
  for (let x = 0; x < BEZEL_W; x++) {
    setPx(img, x, 0, OUTLINE);
    setPx(img, x, BEZEL_H - 1, OUTLINE);
  }

  let out = reduceColorsStrictly(img, BEZEL_ENTRIES, BEZEL_MAX_COLORS, [OUTLINE, '#11151e', '#252c39', '#5c431e', '#946d2e']);
  out = eliminateAllOrphans(out, { maxPasses: 2 });
  return out;
}

function buildFinalEnding(spec, srcImg) {
  const img = { width: ENDING_W, height: ENDING_H, data: srcImg.data.slice() };
  // Crisp 1px #0b0d1a outer cabinet border + subtle 1px inner bevel locked strictly to palette.json
  for (let x = 0; x < ENDING_W; x++) {
    setPx(img, x, 0, OUTLINE);
    setPx(img, x, ENDING_H - 1, OUTLINE);
    if (x > 0 && x < ENDING_W - 1) {
      setPx(img, x, 1, spec.frameHi);
      setPx(img, x, ENDING_H - 2, spec.frameLo);
    }
  }
  for (let y = 0; y < ENDING_H; y++) {
    setPx(img, 0, y, OUTLINE);
    setPx(img, ENDING_W - 1, y, OUTLINE);
    if (y > 1 && y < ENDING_H - 2) {
      setPx(img, 1, y, spec.frameMid);
      setPx(img, ENDING_W - 2, y, spec.frameLo);
    }
  }
  let out = reduceColorsStrictly(img, TITLE_ENTRIES, ENDING_MAX_COLORS, [OUTLINE, spec.frameHi, spec.frameMid, spec.frameLo]);
  out = eliminateAllOrphans(out, { maxPasses: 1 });
  return out;
}

function buildFinalDossier(spec, srcImg) {
  const img = { width: DOSSIER_W, height: DOSSIER_H, data: srcImg.data.slice() };
  const retCol = spec.campaign === 'classic' ? '#f0c020' : '#e2483a';
  const rimHi = '#38445a';
  const rimLo = '#1a2030';

  // Crisp 1px #0b0d1a outer border
  for (let x = 0; x < DOSSIER_W; x++) {
    setPx(img, x, 0, OUTLINE);
    setPx(img, x, DOSSIER_H - 1, OUTLINE);
  }
  for (let y = 0; y < DOSSIER_H; y++) {
    setPx(img, 0, y, OUTLINE);
    setPx(img, DOSSIER_W - 1, y, OUTLINE);
  }
  // 1px recessed gunmetal inner frame
  for (let x = 1; x < DOSSIER_W - 1; x++) {
    setPx(img, x, 1, rimHi);
    setPx(img, x, DOSSIER_H - 2, rimLo);
  }
  for (let y = 1; y < DOSSIER_H - 1; y++) {
    setPx(img, 1, y, rimHi);
    setPx(img, DOSSIER_W - 2, y, rimLo);
  }
  // 4-connected tactical targeting corner L-brackets (inset at 3..7)
  const brackets = [
    [[3, 3], [4, 3], [5, 3], [6, 3], [3, 4], [3, 5]],
    [[DOSSIER_W - 4, 3], [DOSSIER_W - 5, 3], [DOSSIER_W - 6, 3], [DOSSIER_W - 7, 3], [DOSSIER_W - 4, 4], [DOSSIER_W - 4, 5]],
    [[3, DOSSIER_H - 4], [4, DOSSIER_H - 4], [5, DOSSIER_H - 4], [6, DOSSIER_H - 4], [3, DOSSIER_H - 5], [3, DOSSIER_H - 6]],
    [[DOSSIER_W - 4, DOSSIER_H - 4], [DOSSIER_W - 5, DOSSIER_H - 4], [DOSSIER_W - 6, DOSSIER_H - 4], [DOSSIER_W - 7, DOSSIER_H - 4], [DOSSIER_W - 4, DOSSIER_H - 5], [DOSSIER_W - 4, DOSSIER_H - 6]],
  ];
  for (const pts of brackets) {
    for (const [bx, by] of pts) setPx(img, bx, by, retCol);
  }

  let out = reduceColorsStrictly(img, UNITS_ENTRIES, DOSSIER_MAX_COLORS, [OUTLINE, rimHi, rimLo, retCol]);
  out = eliminateAllOrphans(out, { maxPasses: 1 });
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Live Nano Banana 3 Generation (--generate ONLY)
// ─────────────────────────────────────────────────────────────────────────────

function upscaleForRef(srcPngPath, scale = 3) {
  const src = readPng(srcPngPath);
  const w = src.width * scale;
  const h = src.height * scale;
  const data = new Uint8Array(w * h * 4);
  const [br, bg, bb] = hexToRgb('#11151e');
  for (let y = 0; y < h; y++) {
    const sy = Math.floor(y / scale);
    for (let x = 0; x < w; x++) {
      const sx = Math.floor(x / scale);
      const so = (sy * src.width + sx) * 4;
      const doff = (y * w + x) * 4;
      if (src.data[so + 3] >= 128) {
        data[doff] = src.data[so];
        data[doff + 1] = src.data[so + 1];
        data[doff + 2] = src.data[so + 2];
        data[doff + 3] = 255;
      } else {
        data[doff] = br;
        data[doff + 1] = bg;
        data[doff + 2] = bb;
        data[doff + 3] = 255;
      }
    }
  }
  return encodePng({ width: w, height: h, data });
}

async function generateOneNb3({ id, prompt, aspectRatio, refPaths = [], rawOutPath, force = false }) {
  if (!force && existsSync(rawOutPath)) {
    console.log(`[skip raw exists] ${id}`);
    return decodeImageAny(rawOutPath);
  }
  const referenceImages = refPaths.map((p) => ({
    mimeType: 'image/png',
    buffer: upscaleForRef(join(ROOT, p), 2),
  }));
  console.log(`[NB3] generating ${id} (${aspectRatio}, refs=${referenceImages.length})...`);
  const t0 = Date.now();
  const res = await callNanoBanana3Api({
    model: 'gemini-nano-banana-3',
    prompt,
    background: 'AUTO',
    aspectRatio,
    imageSize: '1K',
    referenceImages,
    timeoutMs: 90000,
  });
  if (!res.images || res.images.length === 0) {
    throw new Error(`NB3 returned 0 images for ${id}`);
  }
  const imgBuf = res.images[0].buffer;
  const ext = res.images[0].mimeType.includes('jpeg') ? '.jpg' : res.images[0].mimeType.includes('webp') ? '.webp' : '.png';
  const actualPath = rawOutPath.replace(/\.(png|jpg|webp)$/i, ext);
  mkdirSync(dirname(actualPath), { recursive: true });
  writeFileSync(actualPath, imgBuf);
  const decoded = decodeImageAny(actualPath);
  // Always persist decoded PNG at rawOutPath for uniform inspection
  if (actualPath !== rawOutPath) writePng(rawOutPath, decoded);
  console.log(`[NB3] done ${id} (${decoded.width}x${decoded.height}) in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  return decoded;
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

async function runGenerate({ only = null, force = false } = {}) {
  mkdirSync(RAW_IMG_DIR, { recursive: true });
  mkdirSync(BEZEL_SRC_DIR, { recursive: true });
  mkdirSync(DEBRIEF_SRC_DIR, { recursive: true });
  mkdirSync(BOSS_SRC_DIR, { recursive: true });

  const tasks = [];

  if (!only || only === 'bezels' || BEZEL_SPECS.some((b) => b.id === only)) {
    for (const spec of BEZEL_SPECS) {
      if (only && only !== 'bezels' && only !== spec.id) continue;
      tasks.push({
        kind: 'bezel',
        id: spec.id,
        spec,
        aspectRatio: '9:16',
        prompt: spec.prompt,
        refPaths: [],
        rawOutPath: join(RAW_IMG_DIR, `${spec.id}.png`),
        srcOutPath: join(BEZEL_SRC_DIR, `${spec.id}.png`),
      });
    }
  }

  if (!only || only === 'endings' || ENDING_SPECS.some((e) => e.id === only)) {
    for (const spec of ENDING_SPECS) {
      if (only && only !== 'endings' && only !== spec.id) continue;
      tasks.push({
        kind: 'ending',
        id: spec.id,
        spec,
        aspectRatio: '16:9',
        prompt: spec.prompt,
        refPaths: [],
        rawOutPath: join(RAW_IMG_DIR, `${spec.id}.png`),
        srcOutPath: join(DEBRIEF_SRC_DIR, `${spec.id}.png`),
      });
    }
  }

  if (!only || only === 'bosses' || BOSS_DOSSIER_SPECS.some((b) => b.bossId === only || `dossier_${b.bossId}` === only)) {
    for (const spec of BOSS_DOSSIER_SPECS) {
      if (only && only !== 'bosses' && only !== spec.bossId && only !== `dossier_${spec.bossId}`) continue;
      const id = `dossier_${spec.bossId}`;
      const prompt =
        `Authentic 16-bit Japanese arcade shoot-em-up boss tactical reconnaissance portrait (Toaplan Fire Shark / Raizing / Metal Slug pixel-art style), 16:9 close-up. Faithfully depict the EXACT war machine shown in the attached sprite reference — preserving its exact hull shape, armor livery colors, weapon turrets, and glowing core: ${spec.desc}. Dramatic elevated 3/4 oblique recon camera angle filling 80% of the frame, high-contrast 16-bit pixel-art shading with crisp #0b0d1a dark outlines, rim lighting against a dark moody tactical night-navy backdrop (#0b0d1a..#1a2030). ZERO text, ZERO labels, ZERO borders, ZERO UI overlays, ZERO magenta or pink.`;
      tasks.push({
        kind: 'boss',
        id,
        spec,
        aspectRatio: '16:9',
        prompt,
        refPaths: spec.refs,
        rawOutPath: join(RAW_IMG_DIR, `${id}.png`),
        srcOutPath: join(BOSS_SRC_DIR, `${id}.png`),
      });
    }
  }

  await runPool(tasks, 4, async (task) => {
    const raw = await generateOneNb3({ ...task, force });
    let snapped;
    if (task.kind === 'bezel') snapped = snapBezelRawToSource(raw);
    else if (task.kind === 'ending') snapped = snapEndingRawToSource(raw, task.spec);
    else snapped = snapDossierRawToSource(raw);
    writePng(task.srcOutPath, snapped);
    const audit = auditAsset(snapped);
    const lumaInfo = task.kind === 'bezel' ? ` luma=${computeMeanLuminance(snapped).maxMean.toFixed(3)}` : '';
    console.log(`[snapped] ${task.id}: ${audit.width}x${audit.height} cols=${audit.uniqueColors} mag=${audit.forbiddenMagenta} orph=${audit.orphans}${lumaInfo}`);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// QA Contact Board Rendering (gitignored agents/graphics-review/nb3-raw/)
// ─────────────────────────────────────────────────────────────────────────────

function blitNearest(dst, src, dx, dy, scale) {
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const so = (y * src.width + x) * 4;
      const r = src.data[so], g = src.data[so + 1], b = src.data[so + 2], a = src.data[so + 3];
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          const tx = dx + x * scale + sx;
          const ty = dy + y * scale + sy;
          if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
          const doff = (ty * dst.width + tx) * 4;
          dst.data[doff] = r;
          dst.data[doff + 1] = g;
          dst.data[doff + 2] = b;
          dst.data[doff + 3] = a;
        }
      }
    }
  }
}

function makeBoard(w, h, bgHex = '#070910') {
  const data = new Uint8Array(w * h * 4);
  const [r, g, b] = hexToRgb(bgHex);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255;
  }
  return { width: w, height: h, data };
}

function writeQaBoards(bezelImgs, endingImgs, dossierImgs) {
  mkdirSync(QA_BOARD_DIR, { recursive: true });

  // 1. All 4 bezels at 2x side by side (184*2 = 368 wide, 360*2 = 720 tall)
  const bScale = 2;
  const bPad = 12;
  const bBoard = makeBoard(bPad + 4 * (BEZEL_W * bScale + bPad), BEZEL_H * bScale + bPad * 2);
  bezelImgs.forEach((im, i) => {
    blitNearest(bBoard, im, bPad + i * (BEZEL_W * bScale + bPad), bPad, bScale);
  });
  writePng(join(QA_BOARD_DIR, 'qa_bezels_2x.png'), bBoard);

  // 2. Both endings at 3x stacked (240*3 = 720 wide, 68*3 = 204 tall)
  const eScale = 3;
  const ePad = 14;
  const eBoard = makeBoard(ENDING_W * eScale + ePad * 2, ePad + 2 * (ENDING_H * eScale + ePad));
  endingImgs.forEach((im, i) => {
    blitNearest(eBoard, im, ePad, ePad + i * (ENDING_H * eScale + ePad), eScale);
  });
  writePng(join(QA_BOARD_DIR, 'qa_endings_3x.png'), eBoard);

  // 3. 4x4 contact sheet of all 16 boss dossier portraits at 4x (64*4 = 256, 40*4 = 160)
  const dScale = 4;
  const dPad = 12;
  const dBoard = makeBoard(dPad + 4 * (DOSSIER_W * dScale + dPad), dPad + 4 * (DOSSIER_H * dScale + dPad));
  dossierImgs.forEach((im, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    blitNearest(dBoard, im, dPad + col * (DOSSIER_W * dScale + dPad), dPad + row * (DOSSIER_H * dScale + dPad), dScale);
  });
  writePng(join(QA_BOARD_DIR, 'qa_boss_dossiers_4x4.png'), dBoard);
}

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic Build & --check Verifier
// ─────────────────────────────────────────────────────────────────────────────

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function assertPaletteSubset(img, allowedSet, label) {
  const bad = new Set();
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * 4;
    if (img.data[o + 3] === 0) continue;
    const hx = rgbToHex(img.data[o], img.data[o + 1], img.data[o + 2]);
    if (!allowedSet.has(hx)) bad.add(hx);
  }
  if (bad.size > 0) {
    throw new Error(`${label}: off-palette colors detected: ${[...bad].slice(0, 8).join(', ')}`);
  }
}

function assertBorderOutline(img, label) {
  const samples = [
    [0, 0], [img.width - 1, 0], [0, img.height - 1], [img.width - 1, img.height - 1],
    [Math.floor(img.width / 2), 0], [Math.floor(img.width / 2), img.height - 1],
    [0, Math.floor(img.height / 2)], [img.width - 1, Math.floor(img.height / 2)],
  ];
  for (const [x, y] of samples) {
    const o = (y * img.width + x) * 4;
    const hx = rgbToHex(img.data[o], img.data[o + 1], img.data[o + 2]);
    if (hx !== OUTLINE) {
      throw new Error(`${label}: border (${x},${y}) expected ${OUTLINE}, got ${hx}`);
    }
  }
}

export function buildAll({ check = false, writeQa = false, only = null } = {}) {
  const mismatches = [];
  // `only` = bezels | endings | bosses: every section is still built and gated, but only that section is written/checked.
  const sectionDir = { bezels: 'assets/ui/bezel/', endings: 'assets/ui/debrief/', bosses: 'assets/ui/bosses/' }[only];
  /**
   * Returns the digest the manifest must record. PNGs are compared by pixels, so in check mode that is the digest of the
   * committed bytes; the exact JSON comparison then fails on a stale committed `outputSha256`.
   */
  const verifyOrWrite = (filePath, expectedBuf, label) => {
    const expectedSha = sha256(expectedBuf);
    if (sectionDir && !label.startsWith(sectionDir)) return expectedSha;
    if (!check) {
      mkdirSync(dirname(filePath), { recursive: true });
      writeFileSync(filePath, expectedBuf);
      return expectedSha;
    }
    if (!existsSync(filePath)) {
      mismatches.push(`missing: ${label}`);
      return expectedSha;
    }
    const actual = readFileSync(filePath);
    if (label.endsWith('.png')) {
      const pixels = pngPixelsEqual(actual, expectedBuf);
      if (pixels.equal) return sha256(actual);
      mismatches.push(`drift: ${label} (${pixels.reason})`);
    } else if (!actual.equals(expectedBuf)) {
      mismatches.push(`drift: ${label} (expected ${expectedSha.slice(0, 12)}, actual ${sha256(actual).slice(0, 12)})`);
    }
    return expectedSha;
  };

  // 1. Bezels
  const bezelEntries = [];
  const bezelImgs = [];
  for (const spec of BEZEL_SPECS) {
    const srcPath = join(BEZEL_SRC_DIR, `${spec.id}.png`);
    if (!existsSync(srcPath)) throw new Error(`Missing bezel source: ${srcPath}`);
    const srcBuf = readFileSync(srcPath);
    const srcImg = readPng(srcPath);
    if (srcImg.width !== BEZEL_W || srcImg.height !== BEZEL_H) {
      throw new Error(`${spec.id} source wrong dims ${srcImg.width}x${srcImg.height}`);
    }
    const finalImg = buildFinalBezel(spec, srcImg);
    const audit = auditAsset(finalImg);
    const luma = computeMeanLuminance(finalImg);
    if (audit.semiAlphaPixels !== 0) throw new Error(`${spec.id}: semiAlpha=${audit.semiAlphaPixels}`);
    if (audit.forbiddenMagenta !== 0) throw new Error(`${spec.id}: magenta=${audit.forbiddenMagenta}`);
    if (audit.uniqueColors > BEZEL_MAX_COLORS) throw new Error(`${spec.id}: colors=${audit.uniqueColors} > ${BEZEL_MAX_COLORS}`);
    if (luma.maxMean > BEZEL_MAX_MEAN_LUMA) throw new Error(`${spec.id}: meanLuminance=${luma.maxMean.toFixed(4)} > ${BEZEL_MAX_MEAN_LUMA}`);
    assertPaletteSubset(finalImg, BEZEL_SET, spec.id);

    const outBuf = encodePng(finalImg);
    const outPath = join(BEZEL_DIR, `${spec.id}.png`);
    const outputSha256 = verifyOrWrite(outPath, outBuf, `assets/ui/bezel/${spec.id}.png`);
    bezelImgs.push(finalImg);
    bezelEntries.push({
      id: spec.id,
      campaign: spec.campaign,
      side: spec.side,
      source: `assets/ui/bezel/sources/${spec.id}.png`,
      output: `assets/ui/bezel/${spec.id}.png`,
      width: BEZEL_W,
      height: BEZEL_H,
      uniqueColors: audit.uniqueColors,
      semiAlphaPixels: audit.semiAlphaPixels,
      forbiddenMagenta: audit.forbiddenMagenta,
      orphans: audit.orphans,
      meanLuminance709: Number(luma.mean709.toFixed(4)),
      meanLuminance601: Number(luma.mean601.toFixed(4)),
      sourceSha256: sha256(srcBuf),
      outputSha256,
    });
  }
  const bezelManifest = {
    schema: 'fire-sharker.r2-bezel.v1',
    dimensions: { width: BEZEL_W, height: BEZEL_H },
    maxColors: BEZEL_MAX_COLORS,
    maxMeanLuminance: BEZEL_MAX_MEAN_LUMA,
    bezels: bezelEntries,
  };
  verifyOrWrite(BEZEL_MANIFEST_PATH, Buffer.from(`${JSON.stringify(bezelManifest, null, 2)}\n`), 'assets/ui/bezel/bezel.manifest.json');

  // 2. Endings
  const endingEntries = [];
  const endingImgs = [];
  for (const spec of ENDING_SPECS) {
    const srcPath = join(DEBRIEF_SRC_DIR, `${spec.id}.png`);
    if (!existsSync(srcPath)) throw new Error(`Missing ending source: ${srcPath}`);
    const srcBuf = readFileSync(srcPath);
    const srcImg = readPng(srcPath);
    if (srcImg.width !== ENDING_W || srcImg.height !== ENDING_H) {
      throw new Error(`${spec.id} source wrong dims ${srcImg.width}x${srcImg.height}`);
    }
    const finalImg = buildFinalEnding(spec, srcImg);
    const audit = auditAsset(finalImg);
    if (audit.semiAlphaPixels !== 0) throw new Error(`${spec.id}: semiAlpha=${audit.semiAlphaPixels}`);
    if (audit.forbiddenMagenta !== 0) throw new Error(`${spec.id}: magenta=${audit.forbiddenMagenta}`);
    if (audit.uniqueColors > ENDING_MAX_COLORS) throw new Error(`${spec.id}: colors=${audit.uniqueColors} > ${ENDING_MAX_COLORS}`);
    assertPaletteSubset(finalImg, TITLE_SET, spec.id);
    assertBorderOutline(finalImg, spec.id);

    const outBuf = encodePng(finalImg);
    const outPath = join(DEBRIEF_DIR, `${spec.id}.png`);
    const outputSha256 = verifyOrWrite(outPath, outBuf, `assets/ui/debrief/${spec.id}.png`);
    endingImgs.push(finalImg);
    endingEntries.push({
      id: spec.id,
      outcome: spec.outcome,
      source: `assets/ui/debrief/sources/${spec.id}.png`,
      output: `assets/ui/debrief/${spec.id}.png`,
      width: ENDING_W,
      height: ENDING_H,
      uniqueColors: audit.uniqueColors,
      semiAlphaPixels: audit.semiAlphaPixels,
      forbiddenMagenta: audit.forbiddenMagenta,
      orphans: audit.orphans,
      sourceSha256: sha256(srcBuf),
      outputSha256,
    });
  }
  const endingsManifest = {
    schema: 'fire-sharker.r2-endings.v1',
    palette: 'assets/ui/title/palette.json',
    dimensions: { width: ENDING_W, height: ENDING_H },
    maxColors: ENDING_MAX_COLORS,
    endings: endingEntries,
  };
  verifyOrWrite(ENDINGS_MANIFEST_PATH, Buffer.from(`${JSON.stringify(endingsManifest, null, 2)}\n`), 'assets/ui/debrief/endings.manifest.json');

  // 3. Boss Dossier Portraits
  const dossierEntries = [];
  const dossierImgs = [];
  for (const spec of BOSS_DOSSIER_SPECS) {
    const fileBase = `dossier_${spec.bossId}`;
    const plPath = join(BOSS_PL_SRC_DIR, `${spec.bossId}.png`);
    const usePl = existsSync(plPath);
    const srcPath = usePl ? plPath : join(BOSS_SRC_DIR, `${fileBase}.png`);
    if (!existsSync(srcPath)) throw new Error(`Missing boss dossier source: ${srcPath}`);
    const srcBuf = readFileSync(srcPath);
    const srcImg = usePl ? composePlDossierSource(decodePng(srcBuf)) : readPng(srcPath);
    if (srcImg.width !== DOSSIER_W || srcImg.height !== DOSSIER_H) {
      throw new Error(`${fileBase} source wrong dims ${srcImg.width}x${srcImg.height}`);
    }
    const finalImg = buildFinalDossier(spec, srcImg);
    const audit = auditAsset(finalImg);
    const frag = measureFragmentation(finalImg, { maxArea: 3 });
    if (audit.semiAlphaPixels !== 0) throw new Error(`${fileBase}: semiAlpha=${audit.semiAlphaPixels}`);
    if (audit.forbiddenMagenta !== 0) throw new Error(`${fileBase}: magenta=${audit.forbiddenMagenta}`);
    if (audit.orphans !== 0) throw new Error(`${fileBase}: orphans=${audit.orphans}`);
    if (audit.uniqueColors > DOSSIER_MAX_COLORS) throw new Error(`${fileBase}: colors=${audit.uniqueColors} > ${DOSSIER_MAX_COLORS}`);
    if (frag.tinyCompFrac > DOSSIER_MAX_TINY_COMP_FRAC) {
      throw new Error(`${fileBase}: tinyCompFrac=${frag.tinyCompFrac.toFixed(3)} > ${DOSSIER_MAX_TINY_COMP_FRAC}`);
    }
    if (frag.tinyPxFrac > DOSSIER_MAX_TINY_PX_FRAC) {
      throw new Error(`${fileBase}: tinyPxFrac=${frag.tinyPxFrac.toFixed(3)} > ${DOSSIER_MAX_TINY_PX_FRAC}`);
    }
    assertPaletteSubset(finalImg, UNITS_SET, fileBase);
    assertBorderOutline(finalImg, fileBase);

    const outBuf = encodePng(finalImg);
    const outPath = join(BOSS_DIR, `${fileBase}.png`);
    const outputSha256 = verifyOrWrite(outPath, outBuf, `assets/ui/bosses/${fileBase}.png`);
    dossierImgs.push(finalImg);
    dossierEntries.push({
      bossId: spec.bossId,
      campaign: spec.campaign,
      code: spec.code,
      name: spec.name,
      source: usePl ? `assets/ui/bosses/pl_sources/${spec.bossId}.png` : `assets/ui/bosses/sources/${fileBase}.png`,
      output: `assets/ui/bosses/${fileBase}.png`,
      width: DOSSIER_W,
      height: DOSSIER_H,
      uniqueColors: audit.uniqueColors,
      semiAlphaPixels: audit.semiAlphaPixels,
      forbiddenMagenta: audit.forbiddenMagenta,
      orphans: audit.orphans,
      tinyCompFrac: Number(frag.tinyCompFrac.toFixed(4)),
      tinyPxFrac: Number(frag.tinyPxFrac.toFixed(4)),
      sourceSha256: sha256(srcBuf),
      outputSha256,
    });
  }
  const dossiersManifest = {
    schema: 'fire-sharker.r2-boss-dossiers.v1',
    palette: 'assets/palettes/units.json',
    dimensions: { width: DOSSIER_W, height: DOSSIER_H },
    maxColors: DOSSIER_MAX_COLORS,
    count: dossierEntries.length,
    dossiers: dossierEntries,
  };
  verifyOrWrite(DOSSIERS_MANIFEST_PATH, Buffer.from(`${JSON.stringify(dossiersManifest, null, 2)}\n`), 'assets/ui/bosses/dossiers.manifest.json');

  if (check) {
    if (mismatches.length > 0) {
      throw new Error(`--check failed with ${mismatches.length} mismatch(es):\n  - ${mismatches.join('\n  - ')}`);
    }
    console.log(
      `[OK] R2-1C presentation verified (PNG pixels, digests, exact manifests): ${bezelEntries.length} bezels, ${endingEntries.length} endings, ${dossierEntries.length} boss dossiers.`,
    );
  } else {
    if (writeQa) {
      writeQaBoards(bezelImgs, endingImgs, dossierImgs);
      console.log(`[QA] wrote zoomed QA boards to ${QA_BOARD_DIR}`);
    }
    console.log(
      `[BUILT] R2-1C presentation: ${bezelEntries.length} bezels, ${endingEntries.length} endings, ${dossierEntries.length} boss dossiers.`,
    );
  }
  return { bezelManifest, endingsManifest, dossiersManifest };
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI Entry (guarded with fileURLToPath)
// ─────────────────────────────────────────────────────────────────────────────

if (isMain(import.meta.url, { flags: ['--check', '--generate', '--compose-bosses', '--qa', '--force'], values: ['--only'] })) {
  const args = new Set(process.argv.slice(2));
  const check = args.has('--check');
  const generate = args.has('--generate');
  const composeBosses = args.has('--compose-bosses');
  const writeQa = args.has('--qa');
  const force = args.has('--force');
  const onlyArg = process.argv.slice(2).find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.slice('--only='.length) : null;

  if (composeBosses) {
    composeBossDossierSources();
    buildAll({ check: false, writeQa: true });
  } else if (generate) {
    await runGenerate({ only, force });
    if (!only) {
      buildAll({ check: false, writeQa: true });
    }
  } else {
    buildAll({ check, writeQa, only });
  }
}
