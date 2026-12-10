#!/usr/bin/env node
// Fire Sharker — Round 2 Shard R2-3C: Nano Banana 3 Classic Fortress (`c-fort`) & Armored Rail (`c-rail`) Builder.
//
// Upgrades all 36 target static/animated/wreck enemy sprites across:
//   - assets/sprites/c-fort/ (24 sprites: radar_spire + a0..a7 + wreck, bridge + wreck,
//     coastal_battery_base + wreck, bomb_depot + wreck, fort_bunker_{closed,half,open,wreck},
//     grid_node_base + wreck, citadel_flak_base + wreck)
//   - assets/sprites/c-rail/ (12 sprites: rail_locomotive + wreck, rail_cannon_car + wreck,
//     rail_flak_car + wreck, rail_car_husk, heavy_crawler_wreck, citadel_rail_drone + r0..r2)
//
// Pipeline:
//   1. Extract pristine 4d0e92c Track L baseline sprites (1x + 8x padded PNGs for NB3 conditioning)
//      into gitignored `agents/graphics-review/nb3-raw/r2-w3-fort-rail/refs/`.
//   2. `--generate`: Calls live `callNanoBanana3Api({ model: 'gemini-nano-banana-3', background: 'TRANSPARENT' })`:
//      - Phase 1: Generates all live hero structures/cars/drone conditioned on 8x Track L references.
//      - Phase 2: Generates all state variants (`fort_bunker_{half,open}`) and blasted charred wrecks
//                 conditioned on BOTH their 8x Track L silhouette reference AND their live NB3 hero painting.
//   3. `--build` (default): Tight-bbox-registers each raw NB3 generation onto its exact 4d0e92c Track L
//      alpha silhouette (`alphaLock: true`, 0-px alpha drift), palette-vote cell snaps into curated
//      <=16-color `assets/palettes/units.json` ramps, enforces selective directional outline
//      (NW lit rim brighter than SE `#0b0d1a` shadow edge, `darkEdgeFrac in [0.38, 0.80]`, `lit > 0.08`),
//      eliminates 100% of 4-connected & 8-connected orphans, guarantees ZERO frame-to-frame base flicker
//      across `radar_spire_a0..a7`, `fort_bunker_{closed,half,open}`, and `citadel_rail_drone_r0..r2`,
//      writes all 36 1x PNGs + `config.json` into `nb3_sources/`, and renders a zoomed 4x Before vs After
//      QA board at `agents/graphics-review/nb3-raw/r2-w3-fort-rail/qa_fort_rail_4x.png`.
//   4. `--check`: Offline verification of committed `nb3_sources/` against every art-bible, alpha-lock,
//      wreck-luminance, and zero-flicker coherence gate (zero network calls, never writes files).
//
// Usage:
//   GEMINI_API_KEY_FILE=... node tools/artgen/enemies/build_nb3_fort_rail.mjs --generate [--only radar_spire]
//   node tools/artgen/enemies/build_nb3_fort_rail.mjs --build
//   node tools/artgen/enemies/build_nb3_fort_rail.mjs --check

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, countOrphanPixels, hexToRgb, loadPaletteFile, rgbToHex, rgbToOklab } from '../clean.mjs';
import {
  auditAsset,
  callNanoBanana3Api,
  cropRect,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  floodKeyBackground,
  NB3_RAW_ROOT,
  REPO_ROOT,
} from '../nb3.mjs';

const BASELINE_COMMIT = '4d0e92c';
const RAW_DIR = join(NB3_RAW_ROOT, 'r2-w3-fort-rail');
const REFS_DIR = join(RAW_DIR, 'refs');
const GEN_DIR = join(RAW_DIR, 'raw');
const ORIG_DIR = join(RAW_DIR, 'orig');
const QA_BOARD_PATH = join(RAW_DIR, 'qa_fort_rail_4x.png');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json'));
const OUTLINE = UNITS.shared.outline.toLowerCase(); // #0b0d1a
const ALLOWED_UNITS = new Set([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v) ALLOWED_UNITS.add(c.toLowerCase());
}

// ─────────────────────────────────────────────────────────────────────────────
// Curated <= 16-Color Unit Sub-Palettes (strictly from assets/palettes/units.json)
// ─────────────────────────────────────────────────────────────────────────────

function verifyPal(name, arr) {
  const uniq = [...new Set(arr.map((h) => h.toLowerCase()))];
  if (uniq.length > 16) throw new Error(`Palette ${name} has ${uniq.length} > 16 colors`);
  for (const h of uniq) {
    if (!ALLOWED_UNITS.has(h)) throw new Error(`Palette ${name} color ${h} not in units.json`);
  }
  return uniq;
}

const PALETTES = {
  // c-fort live palettes
  radar_spire: verifyPal('radar_spire', [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // crane_gunmetal
    '#4c4846', '#7a7468', '#d4ccb4',                       // concrete
    '#581d15', '#bb5330', '#e5925e',                       // crane_oxide
    '#383e54', '#687088', '#fafaf4',                       // livery_ivory (tower bands + rotating dish)
    '#f0c020',                                             // marking_yellow kerb markers
  ]),
  radar_spire_base: verifyPal('radar_spire_base', [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb',
    '#4c4846', '#7a7468', '#d4ccb4',
    '#581d15', '#bb5330', '#e5925e',
    '#687088', '#fafaf4',
    '#f0c020',
  ]),
  bridge: verifyPal('bridge', [
    '#0b0d1a',
    '#262428', '#4c4846', '#7a7468', '#a8a08e', '#d4ccb4', // concrete abutments & road deck
    '#2b0f0d', '#581d15', '#8c301e', '#bb5330', '#e5925e', // crane_oxide truss girders
    '#22262e', '#3c424e', '#5a6270',                       // dark_metal expansion joints & rivets
    '#b8860b', '#f0c020',                                  // marking_yellow dashed road line
  ]),
  coastal_battery_base: verifyPal('coastal_battery_base', [
    '#0b0d1a',
    '#262428', '#4c4846', '#7a7468', '#a8a08e', '#d4ccb4', // concrete parapet & casemate
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // crane_gunmetal turntable race
    '#581d15', '#bb5330', '#e5925e',                       // crane_oxide rear blast door
    '#b8860b', '#f0c020',                                  // marking_yellow hazard apron
  ]),
  bomb_depot: verifyPal('bomb_depot', [
    '#0b0d1a',
    '#262428', '#4c4846', '#7a7468', '#a8a08e', '#d4ccb4', // concrete blast walls & apron
    '#2b0f0d', '#581d15', '#8c301e', '#bb5330', '#e5925e', // crane_oxide arched magazine roof
    '#252c39', '#677284', '#a2adbb', '#d0dce8',            // steel/gunmetal bomb rack & ordnance
    '#f0c020',                                             // marking_yellow hazard stripes & bomb bands
  ]),
  fort_bunker: verifyPal('fort_bunker', [
    '#0b0d1a',
    '#262428', '#4c4846', '#7a7468', '#a8a08e', '#d4ccb4', // concrete bunker casing
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#d0dce8', // steel bezel, rails, gun barrels
    '#581d15', '#bb5330', '#e5925e',                       // crane_oxide roller shutter
    '#f0c020',                                             // marking_yellow hazard strip
  ]),
  grid_node_base: verifyPal('grid_node_base', [
    '#0b0d1a',
    '#262428', '#4c4846', '#7a7468', '#d4ccb4',            // concrete plinth
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // crane_gunmetal machinery deck & kerb
    '#5c431e', '#946d2e', '#c99c46', '#f2d482',            // brass_bronze copper/brass power coils
    '#b8860b', '#f0c020',                                  // marking_yellow pylon caps
  ]),
  citadel_flak_base: verifyPal('citadel_flak_base', [
    '#0b0d1a',
    '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce', // citadel_iron dark iron bastion & lockers
    '#24100e', '#4a2219', '#763826', '#a0553a', '#cc8660', // citadel_brick crimson-brick bastion walls
    '#bb5330', '#e5925e',                                  // crane_oxide upper highlight bevels
    '#b8860b', '#f0c020', '#fff0a0',                       // marking_yellow corner hazard plates
  ]),

  // c-fort charred wreck palettes (darker, lower contrast, soot-blackened)
  wreck_concrete: verifyPal('wreck_concrete', [
    '#0b0d1a',
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // dark_metal soot & burnt steel
    '#262428', '#4c4846', '#7a7468', '#a8a08e',            // charred concrete rubble
    '#2b0f0d', '#581d15', '#8c301e', '#bb5330',            // scorched oxide/rust
    '#7a1420', '#b8202a',                                  // dim smoldering crimson ember
  ]),
  wreck_citadel: verifyPal('wreck_citadel', [
    '#0b0d1a',
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // burnt dark iron
    '#1c171a', '#2e2624', '#4f4038',                       // foundry_iron soot
    '#2b0f0d', '#581d15', '#8c301e', '#bb5330',            // scorched brick/oxide
    '#7a1420', '#b8202a',                                  // dim ember glow
  ]),

  // c-rail live palettes
  rail_locomotive: verifyPal('rail_locomotive', [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // crane_gunmetal cowcatcher, cab, bands, stack
    '#2b0f0d', '#581d15', '#8c301e', '#bb5330', '#e5925e', // crane_oxide armored boiler plates
    '#946d2e', '#c99c46',                                  // brass_bronze pressure dome/gauge fittings
    '#f0c020', '#fff0a0',                                  // marking_yellow cowcatcher chevrons & headlamps
    '#d0dce8',                                             // specular steel highlight
  ]),
  rail_cannon_car: verifyPal('rail_cannon_car', [
    '#0b0d1a',
    '#0e1016', '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#d0dce8', // armored steel flatcar & barbette
    '#2b0f0d', '#581d15', '#8c301e', '#bb5330', '#e5925e', // crane_oxide sloped hull armor
    '#b8860b', '#f0c020', '#fff0a0',                       // marking_yellow outrigger & buffer stripes
  ]),
  rail_flak_car: verifyPal('rail_flak_car', [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#d0dce8', // steel blast wall & ammo lockers
    '#2b0f0d', '#581d15', '#bb5330', '#e5925e',            // crane_oxide front ammo locker
    '#5c3520', '#8c5a32', '#bb8650',                       // teak wooden rear deck planking
    '#f0c020', '#fff0a0',                                  // marking_yellow buffer chevrons
  ]),
  citadel_rail_drone: verifyPal('citadel_rail_drone', [
    '#0b0d1a',
    '#383e54', '#687088', '#cad0de', '#fafaf4',            // livery_ivory armored hexagonal shell
    '#1a2030', '#38445a', '#62728a', '#93a4b8', '#d0dce8', // steel ducted lift fans & rail prongs
    '#581d15', '#bb5330', '#e5925e',                       // crane_oxide dorsal spine
    '#0e2a4a', '#58a8d8', '#d8f4ff',                       // glass cyan coil & sensor eye
  ]),
  wreck_rail: verifyPal('wreck_rail', [
    '#0b0d1a',
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // soot-blackened steel hull & bogies
    '#1c171a', '#2e2624', '#4f4038',                       // foundry_iron scorched underframe
    '#2b0f0d', '#581d15', '#8c301e', '#bb5330',            // charred oxide plates
    '#73200c', '#b84410',                                  // dim smoldering firebox/ember
  ]),
};

// ─────────────────────────────────────────────────────────────────────────────
// Target Generation Specs (23 Live NB3 API Calls -> 36 Final Sprites)
// ─────────────────────────────────────────────────────────────────────────────

export const GEN_SPECS = [
  // ── c-fort live heroes (Phase 1) ──
  {
    key: 'radar_spire_base',
    pack: 'c-fort',
    spriteId: 'v8l_radar_spire', // virtual tower-only ref from radarSpire()
    isTowerOnly: true,
    palette: PALETTES.radar_spire_base,
    nwLiftHex: '#a2adbb',
    prompt:
      'Top-down slightly oblique 16-bit Japanese arcade pixel-art military radar tower base (Toaplan Fire Shark / Batsugun / Metal Slug style, WITHOUT the top rotating radar dish). ' +
      'An octagonal reinforced concrete plinth with a heavy riveted gunmetal-steel outer kerb, recessed cable conduit, two small yellow hazard markers on the south rim, and a stepped octagonal conical radar mast rising in alternating riveted red-oxide steel and weathered ivory armored tiers topped by a dark steel gallery platform. ' +
      'Crisp top-left (NW) warm sunlight illuminating upper-left concrete bevels and mast edges, deep dark SE shadow edges (#0b0d1a). ' +
      'CRITICAL: Match the EXACT octagonal plinth silhouette, proportions, and stepped tower alignment of the pixel-art reference! Pure transparent background, NO rotating dish on top, NO glow, NO bullets, NO magenta/pink, NO text.',
  },
  {
    key: 'bridge',
    pack: 'c-fort',
    spriteId: 'v8l_bridge',
    palette: PALETTES.bridge,
    nwLiftHex: '#d4ccb4',
    prompt:
      'Top-down 16-bit Japanese arcade pixel-art military armored truss bridge spanning north-south (Toaplan Fire Shark / Raizing Battle Garegga / Metal Slug style). ' +
      'Heavy poured-concrete stone abutments at the north and south ends with weathered seams, grey concrete road deck with steel expansion joints, rivets, kerbed walkways, and crisp dashed yellow road centerline, flanked by two massive riveted red-oxide steel plate-girder trusses with proud vertical stiffener ribs and cross-braced end portal beams. ' +
      'Strong top-left (NW) sunlight illuminating the north abutment, west truss flange, and walkway kerbs; deep dark SE shadows (#0b0d1a). ' +
      'CRITICAL: Match the EXACT rectangular silhouette, truss spacing, abutments, and proportions of the pixel-art reference! Pure transparent background, NO water underneath, NO vehicles, NO magenta/pink, NO text.',
  },
  {
    key: 'coastal_battery_base',
    pack: 'c-fort',
    spriteId: 'v8l_coastal_battery_base',
    palette: PALETTES.coastal_battery_base,
    nwLiftHex: '#d4ccb4',
    prompt:
      'Top-down 16-bit Japanese arcade pixel-art heavy coastal artillery concrete casemate bastion base (empty circular gun pit, NO turret gun inside; Toaplan Fire Shark / Metal Slug style). ' +
      'Thick circular stepped reinforced concrete parapet ring with weathered expansion seams and concrete blocks, yellow-and-black hazard stripes on left and right flank aprons, a rectangular rear concrete ammunition alcove bunker at the top with a red-oxide armored blast door, and a deep recessed dark steel circular turntable turret ring in the center with bolt heads and gear teeth. ' +
      'Strong top-left (NW) sunlight illuminating the upper-left concrete parapet and rear bunker cap; deep dark SE shadows (#0b0d1a). ' +
      'CRITICAL: Match the EXACT circular ring + top rear bunker silhouette of the pixel-art reference! Pure transparent background, NO cannon barrel, NO magenta/pink, NO text.',
  },
  {
    key: 'bomb_depot',
    pack: 'c-fort',
    spriteId: 'v8l_bomb_depot',
    palette: PALETTES.bomb_depot,
    nwLiftHex: '#d4ccb4',
    prompt:
      'Top-down 16-bit Japanese arcade pixel-art military armored ordnance bunker depot (Toaplan Fire Shark / Metal Slug style). ' +
      'A corrugated curved red-oxide steel Quonset magazine roof with riveted structural ribs and ridge vent nestled between thick reinforced concrete blast walls, a concrete loading apron with crisp black-and-yellow hazard stripes at the bottom entrance, and an open steel rack on the right holding three aligned steel aerial bombs with yellow nose bands. ' +
      'Strong top-left (NW) sunlight creating a bright metallic specular highlight along the left slope of the arched red-oxide roof and concrete wall tops; deep dark SE shadows (#0b0d1a). ' +
      'CRITICAL: Match the EXACT L-shaped silhouette, concrete walls, arched roof, and 3-bomb rack layout of the pixel-art reference! Pure transparent background, NO explosions, NO magenta/pink, NO text.',
  },
  {
    key: 'fort_bunker_closed',
    pack: 'c-fort',
    spriteId: 'v8l_fort_bunker_closed',
    palette: PALETTES.fort_bunker,
    nwLiftHex: '#d4ccb4',
    prompt:
      'Top-down 16-bit Japanese arcade pixel-art heavy rectangular fortified concrete pillbox shutter bunker in CLOSED state (Toaplan Fire Shark / Metal Slug style). ' +
      'Chamfered thick poured-concrete armored casemate walls framed by a dark riveted steel footing bezel, raised armored roof slab with a recessed steel air-vent louver on the upper-left and a bolted round steel access hatch on the upper-right, crisp black-and-yellow hazard stripe along the front roof lip, and a closed ribbed red-oxide armored roller shutter completely covering the lower front firing bay between steel guide rails. ' +
      'Strong top-left (NW) sunlight illuminating upper-left concrete bevels and roof edges; deep dark SE shadows (#0b0d1a). ' +
      'CRITICAL: Match the EXACT chamfered rectangular silhouette and proportions of the pixel-art reference! Pure transparent background, NO guns visible yet, NO magenta/pink, NO text.',
  },
  {
    key: 'grid_node_base',
    pack: 'c-fort',
    spriteId: 'v8l_grid_node_base',
    palette: PALETTES.grid_node_base,
    nwLiftHex: '#d4ccb4',
    prompt:
      'Top-down 16-bit Japanese arcade pixel-art fortified automated power grid pylon node base (empty central turret ring, NO turret on top; Toaplan Fire Shark / Batsugun style). ' +
      'Chamfered square reinforced steel-and-concrete armored plinth with dark gunmetal outer footing kerb, recessed metallic machinery grates, wound copper-and-brass power induction coils flanking a dark circular central turret socket, four heavy armored corner power pylons capped with crisp yellow-brass insulator caps, and three dark armored power cable conduits extending north, west, and east. ' +
      'Strong top-left (NW) sunlight illuminating upper-left bevels, brass coils, and pylon tops; deep dark SE shadows (#0b0d1a). ' +
      'CRITICAL: Match the EXACT square plinth + 3 protruding cable duct silhouette of the pixel-art reference! Pure transparent background, NO glowing plasma orbs, NO magenta/pink, NO text.',
  },
  {
    key: 'citadel_flak_base',
    pack: 'c-fort',
    spriteId: 'v8l_citadel_flak_base',
    palette: PALETTES.citadel_flak_base,
    nwLiftHex: '#cc8660',
    prompt:
      'Top-down 16-bit Japanese arcade pixel-art armored dark-iron and crimson-brick citadel anti-air flak tower bastion base (empty central gun pit, NO flak gun inside; Toaplan Fire Shark / Battle Garegga style). ' +
      'Raised octagonal fortress parapet built from riveted dark iron plates and weathered crimson-oxide armored brick masonry, four diagonal black-and-yellow hazard corner plates on the NW/NE/SW/SE wall crowns, a recessed dark gunmetal floor pit with armored ready-ammo lockers on the left and right walls, and a recessed steel access ladder notch at the bottom. ' +
      'Strong top-left (NW) sunlight illuminating the upper-left crimson-oxide parapet bevels; deep dark SE shadows (#0b0d1a). ' +
      'CRITICAL: Match the EXACT octagonal ring silhouette of the pixel-art reference! Pure transparent background, NO gun barrels, NO magenta/pink, NO text.',
  },

  // ── c-rail live heroes (Phase 1) ──
  {
    key: 'rail_locomotive',
    pack: 'c-rail',
    spriteId: 'v8l_rail_locomotive',
    palette: PALETTES.rail_locomotive,
    nwLiftHex: '#a2adbb',
    prompt:
      'Top-down 16-bit Japanese arcade pixel-art colossal armored siege rail locomotive facing straight DOWN toward the bottom (Toaplan Fire Shark / Metal Slug style). ' +
      'Heavy riveted dark gunmetal steel cowcatcher wedge at the bottom front with crisp black-and-yellow hazard chevrons and twin small brass headlamps, massive cylindrical riveted red-oxide armored boiler housing with dark iron girth straps, recessed louvered vents, gleaming brass steam gauges & dome, thick heavy steel smokestack near the front, and an armored sloped gunmetal-and-oxide cab at the top rear with bolted armor plates and steel coupler. ' +
      'Strong top-left (NW) sunlight casting a crisp metallic highlight ridge along the left curve of the boiler and cab roof; deep dark SE shadow edge (#0b0d1a). ' +
      'CRITICAL: Match the EXACT vertical narrow locomotive silhouette facing DOWN and exact coupler/wheelbase width of the pixel-art reference! Pure transparent background, NO tracks, NO smoke plume, NO glowing tracers, NO magenta/pink, NO text.',
  },
  {
    key: 'rail_cannon_car',
    pack: 'c-rail',
    spriteId: 'v8l_rail_cannon_car',
    palette: PALETTES.rail_cannon_car,
    nwLiftHex: '#a2adbb',
    prompt:
      'Top-down 16-bit Japanese arcade pixel-art heavy armored steel railway artillery flatcar facing straight DOWN (empty central turret barbette ring, NO cannon turret mounted; Toaplan Fire Shark / Metal Slug style). ' +
      'Sloped riveted red-oxide armored hull decking over a dark steel railway underframe with yellow-and-black striped buffer beams and steel couplers at top and bottom, four heavy steel side outrigger stabilizer jacks protruding left and right, bolted rear gunmetal ammunition locker with louvered engine vents at the top end, and a large circular riveted dark-steel barbette turret ring in the center. ' +
      'Strong top-left (NW) sunlight illuminating left sloped armor plates, rivets, and barbette rim; deep dark SE shadow edge (#0b0d1a). ' +
      'CRITICAL: Match the EXACT flatcar + 4 side outrigger jack silhouette of the pixel-art reference! Pure transparent background, NO tracks, NO cannon barrel, NO magenta/pink, NO text.',
  },
  {
    key: 'rail_flak_car',
    pack: 'c-rail',
    spriteId: 'v8l_rail_flak_car',
    palette: PALETTES.rail_flak_car,
    nwLiftHex: '#a2adbb',
    prompt:
      'Top-down 16-bit Japanese arcade pixel-art armored anti-air railway flatcar facing straight DOWN (empty central octagonal flak pit, NO flak gun mounted; Toaplan Fire Shark / Metal Slug style). ' +
      'Heavy steel rail underframe with yellow-and-black striped buffer beams and couplers at top and bottom, weathered teak wooden planked rear deck at the top with two riveted pale-steel ammunition boxes, a raised octagonal riveted gunmetal blast shield ring in the center enclosing a dark gun pit, and an armored red-oxide front ammunition locker with twin steel hatches at the bottom end. ' +
      'Strong top-left (NW) sunlight illuminating the left steel blast shields, ammo boxes, and wooden deck planks; deep dark SE shadows (#0b0d1a). ' +
      'CRITICAL: Match the EXACT narrow rectangular rail flatcar silhouette of the pixel-art reference! Pure transparent background, NO tracks, NO gun barrels, NO magenta/pink, NO text.',
  },
  {
    key: 'citadel_rail_drone',
    pack: 'c-rail',
    spriteId: 'v8l_citadel_rail_drone',
    palette: PALETTES.citadel_rail_drone,
    nwLiftHex: '#d0dce8',
    prompt:
      'Top-down 16-bit Japanese arcade pixel-art automated armored citadel rail sentry drone facing straight DOWN (Toaplan Batsugun / Fire Shark style). ' +
      'Hexagonal beveled pearl-ivory armored central chassis with panel seams and a bold riveted red-oxide dorsal spine plate, tiny cyan optical sensor lens near the rear, four outboard circular riveted steel ducted lift-fan nacelles at the four corners housing metallic fan blades, and twin dark-steel forward electromagnetic accelerator prongs pointing down framing a crisp glowing pale-cyan rail coil core. ' +
      'Strong top-left (NW) sunlight illuminating the upper-left ivory armor bevels and steel fan ducts; deep dark SE shadow edges (#0b0d1a). ' +
      'CRITICAL: Match the EXACT quad-fan + twin-prong silhouette facing DOWN of the pixel-art reference! Pure transparent background, NO bullet streaks, NO magenta/pink, NO text.',
  },

  // ── Phase 2: State variants & blasted charred wrecks (conditioned on live hero!) ──
  {
    key: 'fort_bunker_half',
    pack: 'c-fort',
    spriteId: 'v8l_fort_bunker_half',
    heroKey: 'fort_bunker_closed',
    palette: PALETTES.fort_bunker,
    nwLiftHex: '#d4ccb4',
    prompt:
      'Image 1 is the exact target silhouette of the HALF-OPEN fortified concrete shutter bunker. Image 2 is the high-detail repainted CLOSED bunker. ' +
      'Keep the EXACT same outer concrete casemate, vents, hatch, and hazard band as Image 2, but repaint the lower front firing bay so the red-oxide ribbed roller shutter is HALF-RETRACTED upward, revealing a dark shadowy recessed interior steel embrasure with three armored gun mantlets peeking out from inside. ' +
      'Strong top-left (NW) sunlight, crisp 16-bit Toaplan arcade pixel art, pure transparent background, NO gunfire, NO magenta/pink, NO text.',
  },
  {
    key: 'fort_bunker_open',
    pack: 'c-fort',
    spriteId: 'v8l_fort_bunker_open',
    heroKey: 'fort_bunker_closed',
    palette: PALETTES.fort_bunker,
    nwLiftHex: '#d4ccb4',
    prompt:
      'Image 1 is the exact target silhouette of the FULLY OPEN fortified concrete shutter bunker. Image 2 is the high-detail repainted CLOSED bunker. ' +
      'Keep the EXACT same outer concrete casemate, vents, hatch, and hazard band as Image 2, but repaint the lower front firing bay so the red-oxide roller shutter is FULLY RETRACTED to the top of the slit, exposing a deep dark armored firing bay with THREE gleaming bright-steel parallel cannon barrels extending downward out of the bunker slit. ' +
      'Strong top-left (NW) sunlight, crisp 16-bit Toaplan arcade pixel art, pure transparent background, NO muzzle flash, NO bullets, NO magenta/pink, NO text.',
  },
  {
    key: 'fort_bunker_wreck',
    pack: 'c-fort',
    spriteId: 'v8l_fort_bunker_wreck',
    heroKey: 'fort_bunker_closed',
    isWreck: true,
    liveKey: 'fort_bunker_closed',
    palette: PALETTES.wreck_concrete,
    nwLiftHex: '#7a7468',
    prompt:
      'Image 1 is the exact target silhouette of the DESTROYED concrete bunker wreck. Image 2 is the intact bunker before destruction. ' +
      'Paint a dark, soot-blackened, blasted concrete bunker ruin matching Image 1: shattered roof crater with exposed bent dark rebar and scorched rubble, torn collapsed dark steel shutter bay with blackened scorch marks, muted charred ash-grey concrete walls, and only tiny dim deep-crimson smoldering embers inside the blast crater (NO bright yellow-white flames!). ' +
      'Overall noticeably darker and lower contrast than Image 2 so it reads cleanly as a dead ground wreck. Pure transparent background, 16-bit Toaplan arcade pixel art, NO magenta/pink, NO text.',
  },
  {
    key: 'radar_spire_wreck',
    pack: 'c-fort',
    spriteId: 'v8l_radar_spire_wreck',
    heroKey: 'radar_spire_base',
    isWreck: true,
    liveKey: 'radar_spire_base',
    palette: PALETTES.wreck_concrete,
    nwLiftHex: '#7a7468',
    prompt:
      'Image 1 is the exact target silhouette of the DESTROYED radar spire wreck with its snapped mast collapsed diagonally toward the lower-right. Image 2 is the intact octagonal radar spire base before destruction. ' +
      'Paint a dark, soot-blackened, blasted ruin matching Image 1: charred octagonal concrete plinth covered in ash and blast scorch marks, a jagged blasted red-oxide tower stump in the center, and the broken blackened iron lattice mast and shattered antenna ribs lying collapsed toward the lower-right, with only tiny dim deep-crimson embers in the stump (NO bright yellow-white flames!). ' +
      'Noticeably darker and lower contrast than Image 2. Pure transparent background, 16-bit Toaplan arcade pixel art, NO magenta/pink, NO text.',
  },
  {
    key: 'bridge_wreck',
    pack: 'c-fort',
    spriteId: 'v8l_bridge_wreck',
    heroKey: 'bridge',
    isWreck: true,
    liveKey: 'bridge',
    palette: PALETTES.wreck_concrete,
    nwLiftHex: '#7a7468',
    prompt:
      'Image 1 is the exact target silhouette of the COLLAPSED destructible bridge wreck (two separated charred north and south stub spans with a wide empty chasm gap in the middle). Image 2 is the intact bridge before destruction. ' +
      'Paint dark, soot-blackened blasted bridge abutments and collapsed torn roadway stubs matching Image 1: broken charred asphalt-and-concrete deck slabs, twisted scorched rust-oxide girder ends drooping into the empty center chasm, dark blast craters, and tiny dim deep-crimson embers along the torn edges (NO bright yellow-white flames, NO debris filling the transparent center gap!). ' +
      'Noticeably darker and lower contrast than Image 2. Pure transparent background, 16-bit Toaplan arcade pixel art, NO magenta/pink, NO text.',
  },
  {
    key: 'coastal_battery_wreck',
    pack: 'c-fort',
    spriteId: 'v8l_coastal_battery_wreck',
    heroKey: 'coastal_battery_base',
    isWreck: true,
    liveKey: 'coastal_battery_base',
    palette: PALETTES.wreck_concrete,
    nwLiftHex: '#7a7468',
    prompt:
      'Image 1 is the exact target silhouette of the DESTROYED coastal battery wreck (breached circular concrete parapet with a shattered gun house and snapped barrel askew in the pit). Image 2 is the intact coastal battery base before destruction. ' +
      'Paint a dark, soot-blackened blasted artillery casemate ruin matching Image 1: cracked ash-stained concrete ring breached on the lower-right, charred blackened turret wreckage and broken cannon barrel collapsed inside the scorched steel pit, and tiny dim deep-crimson smoldering embers (NO bright yellow-white fireballs!). ' +
      'Noticeably darker and lower contrast than Image 2. Pure transparent background, 16-bit Toaplan arcade pixel art, NO magenta/pink, NO text.',
  },
  {
    key: 'bomb_depot_wreck',
    pack: 'c-fort',
    spriteId: 'v8l_bomb_depot_wreck',
    heroKey: 'bomb_depot',
    isWreck: true,
    liveKey: 'bomb_depot',
    palette: PALETTES.wreck_concrete,
    nwLiftHex: '#7a7468',
    prompt:
      'Image 1 is the exact target silhouette of the DESTROYED bomb depot crater wreck (blown-out magazine roof leaving buckled charred ribs and scattered blackened bomb casings on the lower-right). Image 2 is the intact bomb depot before destruction. ' +
      'Paint a dark, soot-blackened ordnance crater ruin matching Image 1: scorched ash-grey concrete blast walls, blown-open blackened magazine floor filled with rubble and twisted dark iron roof ribs, scattered charred bomb hulks on the right, and tiny dim deep-crimson embers (NO bright yellow-white explosions!). ' +
      'Noticeably darker and lower contrast than Image 2. Pure transparent background, 16-bit Toaplan arcade pixel art, NO magenta/pink, NO text.',
  },
  {
    key: 'grid_node_wreck',
    pack: 'c-fort',
    spriteId: 'v8l_grid_node_wreck',
    heroKey: 'grid_node_base',
    isWreck: true,
    liveKey: 'grid_node_base',
    palette: PALETTES.wreck_concrete,
    nwLiftHex: '#7a7468',
    prompt:
      'Image 1 is the exact target silhouette of the DESTROYED power grid node wreck (charred square plinth with a blown-out corner pylon and cracked scorched dome turret slumped inside). Image 2 is the intact grid node base before destruction. ' +
      'Paint a dark, soot-blackened blasted power node ruin matching Image 1: scorched concrete and blackened steel plinth, melted dark copper wiring, collapsed charred red-oxide turret dome off-center with snapped barrel stubs, and tiny dim deep-crimson embers (NO bright yellow-white sparks!). ' +
      'Noticeably darker and lower contrast than Image 2. Pure transparent background, 16-bit Toaplan arcade pixel art, NO magenta/pink, NO text.',
  },
  {
    key: 'citadel_flak_wreck',
    pack: 'c-fort',
    spriteId: 'v8l_citadel_flak_wreck',
    heroKey: 'citadel_flak_base',
    isWreck: true,
    liveKey: 'citadel_flak_base',
    palette: PALETTES.wreck_citadel,
    nwLiftHex: '#5a6270',
    prompt:
      'Image 1 is the exact target silhouette of the DESTROYED citadel flak tower wreck (octagonal bastion with three breached wall segments and twisted gun wreckage inside). Image 2 is the intact citadel flak base before destruction. ' +
      'Paint a dark, soot-blackened blasted iron-and-brick bastion ruin matching Image 1: breached scorched crimson-brown masonry wall segments, blackened twisted iron flak gun cradle collapsed inside the central blast crater, and tiny dim deep-crimson embers (NO bright yellow-white fire!). ' +
      'Noticeably darker and lower contrast than Image 2. Pure transparent background, 16-bit Toaplan arcade pixel art, NO magenta/pink, NO text.',
  },
  {
    key: 'rail_locomotive_wreck',
    pack: 'c-rail',
    spriteId: 'v8l_rail_locomotive_wreck',
    heroKey: 'rail_locomotive',
    isWreck: true,
    liveKey: 'rail_locomotive',
    palette: PALETTES.wreck_rail,
    nwLiftHex: '#5a6270',
    prompt:
      'Image 1 is the exact target silhouette of the DESTROYED armored rail locomotive wreck facing DOWN. Image 2 is the intact armored siege locomotive before destruction. ' +
      'Paint a dark, soot-blackened, gutted locomotive hulk matching Image 1: split-open ruptured dark rusted boiler with missing smokestack and blown-out interior cavity, scorched slumped dark iron cab at the rear, charred cowcatcher wedge at the front, and only tiny dim dark-amber/rust smoldering coals deep in the firebox (NO bright yellow-white flames!). ' +
      'Noticeably darker and lower contrast than Image 2. Pure transparent background, 16-bit Toaplan arcade pixel art, NO magenta/pink, NO text.',
  },
  {
    key: 'rail_cannon_car_wreck',
    pack: 'c-rail',
    spriteId: 'v8l_rail_cannon_car_wreck',
    heroKey: 'rail_cannon_car',
    isWreck: true,
    liveKey: 'rail_cannon_car',
    palette: PALETTES.wreck_rail,
    nwLiftHex: '#5a6270',
    prompt:
      'Image 1 is the exact target silhouette of the DESTROYED railway artillery flatcar wreck facing DOWN (charred flatcar with a blown-out barbette and broken cannon barrel lying diagonally across the deck). Image 2 is the intact rail cannon car before destruction. ' +
      'Paint a dark, soot-blackened gutted railway cannon car hulk matching Image 1: scorched dark rusted hull plates, blown-open central turret ring with twisted steel ribs and a snapped blackened cannon barrel collapsed across the deck, charred outriggers, and tiny dim burnt-orange embers deep in the pit (NO bright yellow-white flames!). ' +
      'Noticeably darker and lower contrast than Image 2. Pure transparent background, 16-bit Toaplan arcade pixel art, NO magenta/pink, NO text.',
  },
  {
    key: 'rail_flak_car_wreck',
    pack: 'c-rail',
    spriteId: 'v8l_rail_flak_car_wreck',
    heroKey: 'rail_flak_car',
    isWreck: true,
    liveKey: 'rail_flak_car',
    palette: PALETTES.wreck_rail,
    nwLiftHex: '#5a6270',
    prompt:
      'Image 1 is the exact target silhouette of the DESTROYED armored anti-air rail flatcar wreck facing DOWN. Image 2 is the intact rail flak car before destruction. ' +
      'Paint a dark, soot-blackened blasted flak flatcar hulk matching Image 1: charred shattered rear deck planking, twisted dark iron octagonal flak pit blasted inward with black blast soot, scorched dark rust front ammo locker, and tiny dim burnt-orange embers (NO bright yellow-white flames!). ' +
      'Noticeably darker and lower contrast than Image 2. Pure transparent background, 16-bit Toaplan arcade pixel art, NO magenta/pink, NO text.',
  },
  {
    key: 'rail_car_husk',
    pack: 'c-rail',
    spriteId: 'v8l_rail_car_husk',
    heroKey: 'rail_flak_car',
    isWreck: true,
    liveKey: 'rail_flak_car',
    palette: PALETTES.wreck_rail,
    nwLiftHex: '#5a6270',
    prompt:
      'Image 1 is the exact target silhouette of a charred gutted armored rail car husk facing DOWN (stripped flatcar frame burned down to the steel deck girders). Image 2 is an intact armored rail car for material reference. ' +
      'Paint a dark, soot-blackened derailed armored rail car skeleton matching Image 1: warped blackened steel frame beams, scorched rusted deck plating, gaping soot-stained central cavity with twisted metal scraps, and a single tiny dim burnt-orange smoldering coal (NO bright yellow-white flames!). ' +
      'Noticeably darker and lower contrast than Image 2. Pure transparent background, 16-bit Toaplan arcade pixel art, NO magenta/pink, NO text.',
  },
  {
    key: 'heavy_crawler_wreck',
    pack: 'c-rail',
    spriteId: 'v8l_heavy_crawler_wreck',
    isWreck: true,
    palette: PALETTES.wreck_rail,
    nwLiftHex: '#5a6270',
    prompt:
      'Top-down 16-bit Japanese arcade pixel-art blasted heavy armored crawler tank wreck facing DOWN (Toaplan Fire Shark / Metal Slug style). ' +
      'Charred soot-blackened waisted gunmetal armored hull standing on three intact blackened corner track pods with the front-right track pod blown off, scorched rusted red-oxide side armor skirts, gaping blackened turret ring crater in the center with warped steel hatches and scorched rear exhaust stubs, and tiny dim burnt-orange smoldering embers inside the turret hole (NO bright yellow-white fireballs!). ' +
      'CRITICAL: Match the EXACT asymmetrical 3-pod crawler wreck silhouette of the pixel-art reference! Dark, low-contrast ground wreck. Pure transparent background, NO magenta/pink, NO text.',
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// Helpers: HSV, Stats, Baseline Extraction, Conditioning, Snapping, Orphans
// ─────────────────────────────────────────────────────────────────────────────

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
  let orphans8 = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0;
  let lumSum = 0, opaqueN = 0;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = px(x, y);
      if (a === 0) continue;
      opaqueN++;
      lumSum += 0.299 * r + 0.587 * g + 0.114 * b;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      colours.add(rgbToHex(r, g, b));
      let same8 = false;
      for (let oy = -1; oy <= 1 && !same8; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oy) continue;
          const q = px(x + ox, y + oy);
          if (q[3] && q[0] === r && q[1] === g && q[2] === b) { same8 = true; break; }
        }
      }
      if (!same8) orphans8++;
      const [, , v] = hsv(r, g, b);
      const open = (dx, dy) => px(x + dx, y + dy)[3] === 0;
      const lit = open(-1, 0) || open(0, -1);
      const shadow = open(1, 0) || open(0, 1);
      if (lit || shadow) { edge++; if (v < 0.3) darkEdge++; }
      if (lit && !shadow) { litN++; litV += v; }
      if (shadow && !lit) { shN++; shV += v; }
    }
  }
  return {
    colours,
    orphans8,
    orphans4: countOrphanPixels(img),
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    lit: litN ? litV / litN - shV / Math.max(1, shN) : 0,
    meanLum: opaqueN ? lumSum / opaqueN : 0,
    bboxRect: { x0, y0, x1, y1, bw: x1 - x0 + 1, bh: y1 - y0 + 1 },
  };
}

function loadPristinePack(packName) {
  mkdirSync(ORIG_DIR, { recursive: true });
  const origPngPath = join(ORIG_DIR, `${packName}.sheet.png`);
  const origManPath = join(ORIG_DIR, `${packName}.manifest.json`);
  if (!existsSync(origPngPath) || !existsSync(origManPath)) {
    const pngBuf = execFileSync('git', ['show', `${BASELINE_COMMIT}:assets/sprites/${packName}/sheet.png`], {
      cwd: REPO_ROOT,
      maxBuffer: 16 * 1024 * 1024,
    });
    const manBuf = execFileSync('git', ['show', `${BASELINE_COMMIT}:assets/sprites/${packName}/manifest.json`], {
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

function padSquare(img, scale = 8, marginRatio = 0.16) {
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

async function renderRadarParts() {
  const { render } = await import('../../spritegen/render.ts');
  const { radarSpire, radarAntenna, RADAR_SPEC } = await import('../../spritegen/units/c/radarSpire.ts');
  const baseF = render(radarSpire(), { maxColours: 16, ...RADAR_SPEC });
  const baseImg = { width: baseF.w, height: baseF.h, data: new Uint8Array(baseF.rgba) };
  const antennas = Array.from({ length: 8 }, (_, k) => {
    const f = render(radarAntenna(k), { maxColours: 16, ...RADAR_SPEC });
    return { width: f.w, height: f.h, data: new Uint8Array(f.rgba) };
  });
  return { baseImg, antennas };
}

async function prepareReferences() {
  mkdirSync(REFS_DIR, { recursive: true });
  const packs = {
    'c-fort': loadPristinePack('c-fort'),
    'c-rail': loadPristinePack('c-rail'),
  };
  const radarParts = await renderRadarParts();

  for (const spec of GEN_SPECS) {
    let spr;
    if (spec.isTowerOnly) {
      spr = radarParts.baseImg;
    } else {
      const pack = packs[spec.pack];
      const entry = pack.byId.get(spec.spriteId);
      if (!entry) throw new Error(`Missing sprite ${spec.spriteId} in ${spec.pack}`);
      spr = cropRect(pack.sheet, entry.x, entry.y, entry.w, entry.h);
    }
    writePng(join(REFS_DIR, `${spec.key}_1x.png`), spr);
    writePng(join(REFS_DIR, `${spec.key}_8x.png`), padSquare(spr, 8, 0.16));
  }
  return { packs, radarParts };
}

async function generateAll(onlyKeys, { force = false } = {}) {
  await prepareReferences();
  mkdirSync(GEN_DIR, { recursive: true });
  const selected = onlyKeys.length
    ? GEN_SPECS.filter((s) => onlyKeys.includes(s.key) || onlyKeys.includes(s.spriteId))
    : GEN_SPECS;

  const phase1 = selected.filter((s) => !s.heroKey);
  const phase2 = selected.filter((s) => !!s.heroKey);

  const runBatch = async (list, label) => {
    const concurrency = 4;
    console.log(`[NB3] ${label}: ${list.length} target(s)...`);
    for (let i = 0; i < list.length; i += concurrency) {
      const chunk = list.slice(i, i + concurrency);
      await Promise.all(
        chunk.map(async (spec) => {
          const outPath = join(GEN_DIR, `${spec.key}.png`);
          if (!force && existsSync(outPath)) {
            console.log(`  [SKIP] ${spec.key} (cached)`);
            return;
          }
          const ref8x = join(REFS_DIR, `${spec.key}_8x.png`);
          const refs = [ref8x];
          if (spec.heroKey) {
            const heroPath = join(GEN_DIR, `${spec.heroKey}.png`);
            if (!existsSync(heroPath)) {
              throw new Error(`Missing hero raw image ${heroPath} required for ${spec.key}`);
            }
            refs.push(heroPath);
          }
          const res = await callNanoBanana3Api({
            model: 'gemini-nano-banana-3',
            prompt: spec.prompt,
            background: 'TRANSPARENT',
            aspectRatio: '1:1',
            imageSize: '1K',
            referenceImages: refs,
            timeoutMs: 90000,
          });
          if (!res.images.length) throw new Error(`No image returned for ${spec.key}`);
          writeFileSync(outPath, res.images[0].buffer);
          console.log(`  [OK] ${spec.key} (${res.images[0].buffer.length} bytes)`);
        }),
      );
    }
  };

  if (phase1.length) await runBatch(phase1, 'Phase 1 (live heroes & standalone)');
  if (phase2.length) await runBatch(phase2, 'Phase 2 (states & hero-conditioned wrecks)');
}

// ─────────────────────────────────────────────────────────────────────────────
// Snapping, Selective Outline, Zero-Orphan & Zero-Flicker Mastering
// ─────────────────────────────────────────────────────────────────────────────

function ensureCleanAlpha(img) {
  const { width: w, height: h, data } = img;
  let trans = 0, total = 0;
  for (let x = 0; x < w; x += 4) {
    if (data[x * 4 + 3] < 32) trans++;
    if (data[((h - 1) * w + x) * 4 + 3] < 32) trans++;
    total += 2;
  }
  if (trans / Math.max(1, total) > 0.7) {
    const out = data.slice();
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      if (out[o + 3] < 110) {
        out[o] = 0; out[o + 1] = 0; out[o + 2] = 0; out[o + 3] = 0;
      } else {
        out[o + 3] = 255;
      }
    }
    return { width: w, height: h, data: out };
  }
  return floodKeyBackground(img, { tol: 38 });
}

function nearestInPalette(r, g, b, entries, lWeight = 1.12, cWeight = 1.38) {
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

function eliminateOrphansInPlace(img, { maxPasses = 24, protectedMask = null } = {}) {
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
        const idx = y * w + x;
        if (protectedMask && protectedMask[idx]) continue;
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
          const o = idx * 4;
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

/**
 * Stabilize pixels in `baseImg` that are adjacent to a dynamic overlay mask (or multiple masks)
 * so that when an overlay occludes pixels in `dynamicMask`, NO static pixel outside `dynamicMask`
 * is ever orphaned! Guarantees 0 orphans AND 0 base flicker simultaneously.
 */
function stabilizeBaseAgainstDynamicMasks(baseImg, dynamicMasks) {
  const { width: w, height: h } = baseImg;
  const data = baseImg.data.slice();
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const keyAt = (x, y) => {
    const o = (y * w + x) * 4;
    if (data[o + 3] < 128) return -1;
    return (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };
  for (let pass = 0; pass < 12; pass++) {
    let changed = 0;
    for (const mask of dynamicMasks) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = y * w + x;
          if (mask[idx]) continue;
          const c = keyAt(x, y);
          if (c < 0) continue;
          let sameUnoccluded = 0;
          const counts = new Map();
          for (const [dx, dy] of DIRS4) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const nIdx = ny * w + nx;
            if (mask[nIdx]) continue;
            const nc = keyAt(nx, ny);
            if (nc < 0) continue;
            if (nc === c) sameUnoccluded++;
            counts.set(nc, (counts.get(nc) || 0) + 1);
          }
          if (sameUnoccluded === 0 && counts.size > 0) {
            let bestCol = c, bestN = -1;
            for (const [k, n] of counts) {
              if (n > bestN || (n === bestN && k < bestCol)) {
                bestN = n;
                bestCol = k;
              }
            }
            const o = idx * 4;
            data[o] = (bestCol >> 16) & 255;
            data[o + 1] = (bestCol >> 8) & 255;
            data[o + 2] = bestCol & 255;
            data[o + 3] = 255;
            changed++;
          }
        }
      }
    }
    if (changed === 0) break;
  }
  return { width: w, height: h, data };
}

/**
 * Tone-adjust a raw NB3 image before snapping:
 *  - Live units: subtle contrast punch so metallic highlights & dark seams survive 1x downsampling.
 *  - Wrecks: gently darken highlights so charred wrecks always read darker & lower contrast than live units.
 */
function tonePrepare(img, { isWreck = false } = {}) {
  const { width: w, height: h, data } = img;
  const out = data.slice();
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (out[o + 3] < 128) continue;
    for (let c = 0; c < 3; c++) {
      let v = out[o + c];
      if (isWreck) {
        // Gentle darkening + slight contrast lift so twisted ribs, scorched brick & crater rubble read crisply at 1x
        v = (v * 0.93 - 78) * 1.12 + 78;
      } else {
        v = (v - 122) * 1.15 + 122;
      }
      out[o + c] = Math.max(0, Math.min(255, Math.round(v)));
    }
  }
  return { width: w, height: h, data: out };
}

const ACCENT_BOOST = new Set([
  '#f0c020', '#fff0a0', '#b8860b', // hazard yellow / brass markers / bomb nose bands
  '#c99c46', '#f2d482',            // brass coils
  '#58a8d8', '#d8f4ff',            // rail drone cyan coil
  '#b8202a', '#b84410',            // subtle wreck ember
]);

const STRONG_ACCENT = new Set(['#f0c020', '#fff0a0', '#58a8d8', '#d8f4ff']);

/**
 * Snap a high-res NB3 painting strictly onto Track L's exact 1x alpha silhouette.
 * Guarantees 0-px alpha drift, <=16 palette-locked colors, crisp selective NW/SE outline, and 0 orphans.
 */
function snapUnitToSilhouette(trackL, nb3Raw, spec) {
  const { width: w, height: h, data: tdata } = trackL;
  const stOrig = spriteStats(trackL);
  const { x0, y0, bw, bh } = stOrig.bboxRect;

  const clean = ensureCleanAlpha(nb3Raw);
  const cropped = tonePrepare(cropToAlpha(clean, { alphaThreshold: 120, pad: 0 }), {
    isWreck: !!spec.isWreck,
  });
  const { width: sw, height: sh, data: sdata } = cropped;

  const palEntries = buildPaletteEntries(spec.palette);
  const outlineIdx = palEntries.findIndex((e) => e.hex === OUTLINE);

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
        const dA = (lab[1] - e.lab[1]) * 1.56;
        const dB = (lab[2] - e.lab[2]) * 1.56;
        const d = dL * dL + dA * dA + dB * dB;
        if (d < bestD) { bestD = d; bestI = k; }
      }
      cache.set(key, bestI);
      idx = bestI;
    }
    return idx;
  };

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
          const wVote = pi === outlineIdx ? 0.60 : STRONG_ACCENT.has(hx) ? 1.72 : ACCENT_BOOST.has(hx) ? 1.32 : 1.0;
          votes[pi] += wVote;
        }
      }
      if (opaqueN === 0 || opaqueN / Math.max(1, totalN) < 0.22) continue;
      rawMask[by * bw + bx] = 1;

      let bestI = 0, bestV = -1;
      let bestBrightI = -1, bestBrightV = -1;
      const minV = spec.isWreck ? 0.30 : 0.34;
      for (let k = 0; k < palEntries.length; k++) {
        if (votes[k] > bestV) { bestV = votes[k]; bestI = k; }
        const [r, g, b] = palEntries[k].rgb;
        if (k !== outlineIdx && hsv(r, g, b)[2] >= minV && votes[k] > bestBrightV) {
          bestBrightV = votes[k];
          bestBrightI = k;
        }
      }
      const di = (by * bw + bx) * 4;
      snappedData[di] = palEntries[bestI].rgb[0];
      snappedData[di + 1] = palEntries[bestI].rgb[1];
      snappedData[di + 2] = palEntries[bestI].rgb[2];
      snappedData[di + 3] = 255;
      secondChoice[by * bw + bx] = bestBrightV > 0 ? bestBrightI : 255;
    }
  }

  // Raw silhouette IoU against Track L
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

  // Lock 100% strictly to Track L alpha mask
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ti = (y * w + x) * 4;
      if (tdata[ti + 3] < 128) continue;
      const bx = x - x0, by = y - y0;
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

  // Selective directional 1px outline (NW lit rim > SE #0b0d1a shadow edge)
  const outlineRgb = hexToRgb(OUTLINE);
  const nwLiftRgb = hexToRgb(spec.nwLiftHex);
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
        out[o] = outlineRgb[0]; out[o + 1] = outlineRgb[1]; out[o + 2] = outlineRgb[2];
      } else if (lit && !shadow) {
        const [, , v] = hsv(out[o], out[o + 1], out[o + 2]);
        const curHex = rgbToHex(out[o], out[o + 1], out[o + 2]);
        if (curHex === OUTLINE || v < (spec.isWreck ? 0.31 : 0.34)) {
          const bx = x - x0, by = y - y0;
          const scIdx = (bx >= 0 && bx < bw && by >= 0 && by < bh) ? secondChoice[by * bw + bx] : 255;
          if (scIdx < palEntries.length && palEntries[scIdx].hex !== OUTLINE) {
            out[o] = palEntries[scIdx].rgb[0];
            out[o + 1] = palEntries[scIdx].rgb[1];
            out[o + 2] = palEntries[scIdx].rgb[2];
          } else {
            out[o] = nwLiftRgb[0]; out[o + 1] = nwLiftRgb[1]; out[o + 2] = nwLiftRgb[2];
          }
        }
      } else if (origHex === OUTLINE) {
        out[o] = outlineRgb[0]; out[o + 1] = outlineRgb[1]; out[o + 2] = outlineRgb[2];
      }
    }
  }

  let img = eliminateAllOrphans({ width: w, height: h, data: out }, { maxPasses: 12 });
  img = eliminateOrphansInPlace(img);

  // Enforce comfortable darkEdgeFrac in [0.39, 0.80] and lit > 0.10 on live units
  let st = spriteStats(img);
  if (st.darkEdgeFrac < 0.39) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!isOpaque(x, y)) continue;
        const shadow = !isOpaque(x + 1, y) || !isOpaque(x, y + 1);
        if (shadow) {
          const o = (y * w + x) * 4;
          img.data[o] = outlineRgb[0]; img.data[o + 1] = outlineRgb[1]; img.data[o + 2] = outlineRgb[2];
        }
      }
    }
    img = eliminateAllOrphans(img, { maxPasses: 12 });
    img = eliminateOrphansInPlace(img);
    st = spriteStats(img);
  }
  if (st.darkEdgeFrac > 0.80 || (!spec.isWreck && st.lit <= 0.10)) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!isOpaque(x, y)) continue;
        const lit = !isOpaque(x - 1, y) || !isOpaque(x, y - 1);
        const shadow = !isOpaque(x + 1, y) || !isOpaque(x, y + 1);
        if (lit && !shadow) {
          const o = (y * w + x) * 4;
          const [, , v] = hsv(img.data[o], img.data[o + 1], img.data[o + 2]);
          if (v < 0.42) {
            img.data[o] = nwLiftRgb[0]; img.data[o + 1] = nwLiftRgb[1]; img.data[o + 2] = nwLiftRgb[2];
          }
        }
      }
    }
    img = eliminateAllOrphans(img, { maxPasses: 12 });
    img = eliminateOrphansInPlace(img);
    st = spriteStats(img);
  }

  return { img, rawIoU, stats: st, audit: auditAsset(img) };
}

// ─────────────────────────────────────────────────────────────────────────────
// Multi-Frame Zero-Flicker Compositors
// ─────────────────────────────────────────────────────────────────────────────

function compositeRadarSpireFrames(towerBase, antennas) {
  const w = towerBase.width, h = towerBase.height;
  const palEntries = buildPaletteEntries(PALETTES.radar_spire);
  const antMasks = antennas.map((ant) => {
    const m = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) if (ant.data[i * 4 + 3] >= 128) m[i] = 1;
    return m;
  });

  // Stabilize towerBase ONCE so no pixel outside any antenna mask is ever orphaned by the dish edge!
  const stableTower = stabilizeBaseAgainstDynamicMasks(towerBase, antMasks);

  const frames = [];
  for (let k = 0; k < 8; k++) {
    const ant = antennas[k];
    const mask = antMasks[k];
    const data = stableTower.data.slice();
    for (let i = 0; i < w * h; i++) {
      if (!mask[i]) continue;
      const o = i * 4;
      const e = nearestInPalette(ant.data[o], ant.data[o + 1], ant.data[o + 2], palEntries, 1.15, 1.35);
      data[o] = e.rgb[0];
      data[o + 1] = e.rgb[1];
      data[o + 2] = e.rgb[2];
      data[o + 3] = 255;
    }
    // Protect ALL tower pixels outside the antenna mask so tower base has 0-pixel flicker!
    const prot = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) if (!mask[i]) prot[i] = 1;
    let img = eliminateAllOrphans({ width: w, height: h, data }, { maxPasses: 12, protectedMask: prot });
    img = eliminateOrphansInPlace(img, { protectedMask: prot });
    // If a static tower pixel is completely enclosed by the rotated dish mask (e.g. (20,23) on a4),
    // pair it with one adjacent pixel INSIDE `mask` so it has a 4-connected neighbor without touching the tower base!
    const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (mask[idx]) continue;
        const o = idx * 4;
        if (img.data[o + 3] < 128) continue;
        let same = false;
        let maskNb = -1;
        for (const [dx, dy] of DIRS4) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nIdx = ny * w + nx;
          const no = nIdx * 4;
          if (img.data[no + 3] < 128) continue;
          if (img.data[no] === img.data[o] && img.data[no + 1] === img.data[o + 1] && img.data[no + 2] === img.data[o + 2]) {
            same = true;
            break;
          }
          if (mask[nIdx] && maskNb < 0) maskNb = nIdx;
        }
        if (!same && maskNb >= 0) {
          const no = maskNb * 4;
          img.data[no] = img.data[o];
          img.data[no + 1] = img.data[o + 1];
          img.data[no + 2] = img.data[o + 2];
        }
      }
    }
    img = eliminateOrphansInPlace(img, { protectedMask: prot });
    frames.push(img);
  }
  return { stableTower, frames, antMasks };
}

const BUNKER_BAY = { x0: 7, x1: 38, y0: 26, y1: 39 };

function buildBunkerBayMask(w, h) {
  const m = new Uint8Array(w * h);
  for (let y = BUNKER_BAY.y0; y <= BUNKER_BAY.y1; y++) {
    for (let x = BUNKER_BAY.x0; x <= BUNKER_BAY.x1; x++) {
      if (x >= 0 && x < w && y >= 0 && y < h) m[y * w + x] = 1;
    }
  }
  return m;
}

function compositeBunkerStates(closedImg, halfSnapped, openSnapped, trackLOpen) {
  const w = closedImg.width, h = closedImg.height;
  const bayMask = buildBunkerBayMask(w, h);
  const stableClosed = stabilizeBaseAgainstDynamicMasks(closedImg, [bayMask]);
  const prot = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (!bayMask[i]) prot[i] = 1;

  const mergeBay = (srcImg, reinforceOpenBarrels = false) => {
    const data = stableClosed.data.slice();
    for (let i = 0; i < w * h; i++) {
      if (!bayMask[i]) continue;
      const o = i * 4;
      if (stableClosed.data[o + 3] < 128) continue;
      data[o] = srcImg.data[o];
      data[o + 1] = srcImg.data[o + 1];
      data[o + 2] = srcImg.data[o + 2];
      data[o + 3] = 255;
    }
    if (reinforceOpenBarrels && trackLOpen) {
      // Keep the 3 crisp sunlit steel barrels in the open firing slit razor-sharp at 1x!
      const steelHi = hexToRgb('#d0dce8');
      const steelMid = hexToRgb('#a2adbb');
      for (let y = BUNKER_BAY.y0; y <= BUNKER_BAY.y1; y++) {
        for (let x = BUNKER_BAY.x0; x <= BUNKER_BAY.x1; x++) {
          const o = (y * w + x) * 4;
          if (trackLOpen.data[o + 3] < 128) continue;
          const hx = rgbToHex(trackLOpen.data[o], trackLOpen.data[o + 1], trackLOpen.data[o + 2]);
          if (hx === '#d0dce8') {
            data[o] = steelHi[0]; data[o + 1] = steelHi[1]; data[o + 2] = steelHi[2];
          } else if (hx === '#a2adbb' && y >= 31) {
            data[o] = steelMid[0]; data[o + 1] = steelMid[1]; data[o + 2] = steelMid[2];
          }
        }
      }
    }
    let img = eliminateAllOrphans({ width: w, height: h, data }, { maxPasses: 12, protectedMask: prot });
    img = eliminateOrphansInPlace(img, { protectedMask: prot });
    return img;
  };

  return {
    closed: stableClosed,
    half: mergeBay(halfSnapped, false),
    open: mergeBay(openSnapped, true),
  };
}

function buildDroneRotorMask(trackR0, trackR1, trackR2) {
  const w = trackR0.width, h = trackR0.height;
  const m = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const same01 = trackR0.data[o] === trackR1.data[o] && trackR0.data[o + 1] === trackR1.data[o + 1] && trackR0.data[o + 2] === trackR1.data[o + 2];
    const same02 = trackR0.data[o] === trackR2.data[o] && trackR0.data[o + 1] === trackR2.data[o + 1] && trackR0.data[o + 2] === trackR2.data[o + 2];
    if (!same01 || !same02) m[i] = 1;
  }
  return m;
}

function pairEnclosedProtectedPixels(img, dynamicMask) {
  const { width: w, height: h, data } = img;
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (dynamicMask[idx]) continue;
      const o = idx * 4;
      if (data[o + 3] < 128) continue;
      let same = false;
      let maskNb = -1;
      for (const [dx, dy] of DIRS4) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nIdx = ny * w + nx;
        const no = nIdx * 4;
        if (data[no + 3] < 128) continue;
        if (data[no] === data[o] && data[no + 1] === data[o + 1] && data[no + 2] === data[o + 2]) {
          same = true;
          break;
        }
        if (dynamicMask[nIdx] && maskNb < 0) maskNb = nIdx;
      }
      if (!same && maskNb >= 0) {
        const no = maskNb * 4;
        data[no] = data[o];
        data[no + 1] = data[o + 1];
        data[no + 2] = data[o + 2];
      }
    }
  }
}

function compositeDroneFrames(upgradedDrone, trackR0, trackR1, trackR2) {
  const w = upgradedDrone.width, h = upgradedDrone.height;
  const rotorMask = buildDroneRotorMask(trackR0, trackR1, trackR2);
  const stableChassis = stabilizeBaseAgainstDynamicMasks(upgradedDrone, [rotorMask]);
  const palEntries = buildPaletteEntries(PALETTES.citadel_rail_drone);
  const prot = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (!rotorMask[i]) prot[i] = 1;

  const trackFrames = [trackR0, trackR1, trackR2];
  const frames = trackFrames.map((tf) => {
    const data = stableChassis.data.slice();
    for (let i = 0; i < w * h; i++) {
      if (!rotorMask[i]) continue;
      const o = i * 4;
      if (stableChassis.data[o + 3] < 128) continue;
      const e = nearestInPalette(tf.data[o], tf.data[o + 1], tf.data[o + 2], palEntries, 1.15, 1.35);
      data[o] = e.rgb[0];
      data[o + 1] = e.rgb[1];
      data[o + 2] = e.rgb[2];
      data[o + 3] = 255;
    }
    let img = eliminateAllOrphans({ width: w, height: h, data }, { maxPasses: 12, protectedMask: prot });
    img = eliminateOrphansInPlace(img, { protectedMask: prot });
    pairEnclosedProtectedPixels(img, rotorMask);
    img = eliminateOrphansInPlace(img, { protectedMask: prot });
    return img;
  });
  return { frames, rotorMask };
}

// ─────────────────────────────────────────────────────────────────────────────
// Validation Gate + 4x Before/After QA Board
// ─────────────────────────────────────────────────────────────────────────────

function validateSpriteGate(id, img, layer, baselineImg = null) {
  const audit = auditAsset(img);
  const st = spriteStats(img);
  const errs = [];
  if (audit.semiAlphaPixels > 0) errs.push(`semiAlpha=${audit.semiAlphaPixels}`);
  if (audit.forbiddenMagenta > 0) errs.push(`magenta=${audit.forbiddenMagenta}`);
  if (audit.uniqueColors > 16) errs.push(`colors=${audit.uniqueColors}>16`);
  if (audit.orphans > 0) errs.push(`orphans4=${audit.orphans}`);
  if (st.orphans8 > 0) errs.push(`orphans8=${st.orphans8}`);
  const strays = audit.colors.filter((c) => !ALLOWED_UNITS.has(c.toLowerCase()));
  if (strays.length > 0) errs.push(`strayColors=${strays.join(',')}`);
  if (st.darkEdgeFrac < 0.35 || st.darkEdgeFrac > 0.85) {
    errs.push(`darkEdgeFrac=${st.darkEdgeFrac.toFixed(3)} outside [0.35, 0.85]`);
  }
  if (layer === 'L2_GroundUnits' && !(st.lit > 0.08)) {
    errs.push(`lit=${st.lit.toFixed(3)} <= 0.08`);
  }
  if (baselineImg) {
    if (baselineImg.width !== img.width || baselineImg.height !== img.height) {
      errs.push(`size ${img.width}x${img.height} !== ${baselineImg.width}x${baselineImg.height}`);
    } else {
      let diff = 0;
      for (let i = 0; i < img.width * img.height; i++) {
        if ((img.data[i * 4 + 3] > 0) !== (baselineImg.data[i * 4 + 3] > 0)) diff++;
      }
      if (diff > 0) errs.push(`alphaDrift=${diff}px`);
    }
  }
  if (errs.length > 0) {
    throw new Error(`Art-bible gate failed for ${id}: ${errs.join('; ')}`);
  }
  return { audit, st };
}

function assertIdenticalOutsideMask(label, imgA, imgB, allowMask) {
  let drift = 0;
  for (let i = 0; i < imgA.width * imgA.height; i++) {
    if (allowMask && allowMask[i]) continue;
    const o = i * 4;
    if (
      imgA.data[o] !== imgB.data[o] ||
      imgA.data[o + 1] !== imgB.data[o + 1] ||
      imgA.data[o + 2] !== imgB.data[o + 2] ||
      imgA.data[o + 3] !== imgB.data[o + 3]
    ) {
      drift++;
    }
  }
  if (drift > 0) {
    throw new Error(`Zero-flicker check failed for ${label}: ${drift} differing static pixels`);
  }
}

function renderQaBoard(pairs, outPath) {
  const scale = 4;
  const cols = 4; // 4 Before|After pairs per row
  const maxW = Math.max(...pairs.map((p) => p.before.width));
  const maxH = Math.max(...pairs.map((p) => p.before.height));
  const cellW = maxW * scale + 16;
  const pairW = cellW * 2 + 10;
  const rowH = maxH * scale + 24;
  const pad = 16;
  const rows = Math.ceil(pairs.length / cols);
  const W = pad + cols * (pairW + pad);
  const H = pad + rows * (rowH + pad);
  const data = new Uint8Array(W * H * 4);

  // Neutral dark slate checkerboard so pale concrete, dark iron, and #0b0d1a outlines all read clearly
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const chk = ((x >> 4) ^ (y >> 4)) & 1;
      const o = (y * W + x) * 4;
      const c = chk ? [42, 48, 58] : [32, 37, 46];
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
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

  pairs.forEach((pair, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x0 = pad + c * (pairW + pad);
    const y0 = pad + r * (rowH + pad);
    // Thin gold divider between BEFORE (left) and AFTER (right)
    const divX = x0 + cellW + 5;
    for (let y = y0 + 6; y < y0 + rowH - 6; y++) {
      for (let dx = -1; dx <= 1; dx++) {
        const o = (y * W + divX + dx) * 4;
        data[o] = 242; data[o + 1] = 196; data[o + 2] = 44; data[o + 3] = 255;
      }
    }
    // Thin steel border around pair box
    for (let x = x0; x < x0 + pairW; x++) {
      for (const y of [y0, y0 + rowH - 1]) {
        const o = (y * W + x) * 4;
        data[o] = 98; data[o + 1] = 114; data[o + 2] = 138; data[o + 3] = 255;
      }
    }
    for (let y = y0; y < y0 + rowH; y++) {
      for (const x of [x0, x0 + pairW - 1]) {
        const o = (y * W + x) * 4;
        data[o] = 98; data[o + 1] = 114; data[o + 2] = 138; data[o + 3] = 255;
      }
    }
    blitScaled(pair.before, x0 + Math.floor(cellW / 2), y0 + Math.floor(rowH / 2));
    blitScaled(pair.after, x0 + cellW + 10 + Math.floor(cellW / 2), y0 + Math.floor(rowH / 2));
  });

  mkdirSync(RAW_DIR, { recursive: true });
  writePng(outPath, { width: W, height: H, data });
  console.log(`[QA] Wrote 4x Before/After board (${pairs.length} pairs, ${W}x${H}) -> ${outPath}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Build All 36 Overlays (`--build`)
// ─────────────────────────────────────────────────────────────────────────────

async function buildAll() {
  const { packs, radarParts } = await prepareReferences();
  const cFortDir = resolve(REPO_ROOT, 'assets/sprites/c-fort/nb3_sources');
  const cRailDir = resolve(REPO_ROOT, 'assets/sprites/c-rail/nb3_sources');
  mkdirSync(cFortDir, { recursive: true });
  mkdirSync(cRailDir, { recursive: true });

  const cfgJson = `${JSON.stringify({ maxColors: 16, alphaLock: true, zeroOrphans: true }, null, 2)}\n`;
  writeFileSync(join(cFortDir, 'config.json'), cfgJson);
  writeFileSync(join(cRailDir, 'config.json'), cfgJson);

  const snappedByKey = new Map();
  const iouLog = [];

  for (const spec of GEN_SPECS) {
    const rawPath = join(GEN_DIR, `${spec.key}.png`);
    if (!existsSync(rawPath)) {
      throw new Error(`Missing raw NB3 image ${rawPath}. Run --generate first.`);
    }
    const nb3Raw = decodeImageAny(rawPath);
    const trackL = spec.isTowerOnly
      ? radarParts.baseImg
      : (() => {
          const e = packs[spec.pack].byId.get(spec.spriteId);
          return cropRect(packs[spec.pack].sheet, e.x, e.y, e.w, e.h);
        })();
    const res = snapUnitToSilhouette(trackL, nb3Raw, spec);
    snappedByKey.set(spec.key, res);
    iouLog.push({ key: spec.key, spriteId: spec.spriteId, rawIoU: Number(res.rawIoU.toFixed(4)), lum: Number(res.stats.meanLum.toFixed(1)) });
  }

  // Assemble all 24 c-fort + 12 c-rail final 1x overlays
  const outputs = { 'c-fort': new Map(), 'c-rail': new Map() };

  // 1. c-fort: radar_spire + a0..a7
  const radarRes = compositeRadarSpireFrames(snappedByKey.get('radar_spire_base').img, radarParts.antennas);
  outputs['c-fort'].set('v8l_radar_spire', radarRes.frames[0]);
  for (let k = 0; k < 8; k++) {
    outputs['c-fort'].set(`v8l_radar_spire_a${k}`, radarRes.frames[k]);
  }
  // Verify 0-px tower flicker across a0..a7
  for (let k = 1; k < 8; k++) {
    const unionAnt = new Uint8Array(radarRes.antMasks[0].length);
    for (let i = 0; i < unionAnt.length; i++) unionAnt[i] = radarRes.antMasks[0][i] || radarRes.antMasks[k][i];
    assertIdenticalOutsideMask(`radar_spire a0 vs a${k}`, radarRes.frames[0], radarRes.frames[k], unionAnt);
  }

  // 2. c-fort: fort_bunker_{closed,half,open}
  const openEntry = packs['c-fort'].byId.get('v8l_fort_bunker_open');
  const trackLOpen = cropRect(packs['c-fort'].sheet, openEntry.x, openEntry.y, openEntry.w, openEntry.h);
  const bunkerRes = compositeBunkerStates(
    snappedByKey.get('fort_bunker_closed').img,
    snappedByKey.get('fort_bunker_half').img,
    snappedByKey.get('fort_bunker_open').img,
    trackLOpen,
  );
  outputs['c-fort'].set('v8l_fort_bunker_closed', bunkerRes.closed);
  outputs['c-fort'].set('v8l_fort_bunker_half', bunkerRes.half);
  outputs['c-fort'].set('v8l_fort_bunker_open', bunkerRes.open);
  const bayMask = buildBunkerBayMask(bunkerRes.closed.width, bunkerRes.closed.height);
  assertIdenticalOutsideMask('fort_bunker closed vs half', bunkerRes.closed, bunkerRes.half, bayMask);
  assertIdenticalOutsideMask('fort_bunker closed vs open', bunkerRes.closed, bunkerRes.open, bayMask);

  // 3. c-fort: remaining 12 direct sprites
  for (const key of [
    'radar_spire_wreck',
    'bridge', 'bridge_wreck',
    'coastal_battery_base', 'coastal_battery_wreck',
    'bomb_depot', 'bomb_depot_wreck',
    'fort_bunker_wreck',
    'grid_node_base', 'grid_node_wreck',
    'citadel_flak_base', 'citadel_flak_wreck',
  ]) {
    const spec = GEN_SPECS.find((s) => s.key === key);
    outputs['c-fort'].set(spec.spriteId, snappedByKey.get(key).img);
  }

  // 4. c-rail: citadel_rail_drone + r0..r2
  const rPack = packs['c-rail'];
  const getRailOrig = (id) => {
    const e = rPack.byId.get(id);
    return cropRect(rPack.sheet, e.x, e.y, e.w, e.h);
  };
  const droneRes = compositeDroneFrames(
    snappedByKey.get('citadel_rail_drone').img,
    getRailOrig('v8l_citadel_rail_drone_r0'),
    getRailOrig('v8l_citadel_rail_drone_r1'),
    getRailOrig('v8l_citadel_rail_drone_r2'),
  );
  outputs['c-rail'].set('v8l_citadel_rail_drone', droneRes.frames[0]);
  outputs['c-rail'].set('v8l_citadel_rail_drone_r0', droneRes.frames[0]);
  outputs['c-rail'].set('v8l_citadel_rail_drone_r1', droneRes.frames[1]);
  outputs['c-rail'].set('v8l_citadel_rail_drone_r2', droneRes.frames[2]);
  assertIdenticalOutsideMask('citadel_rail_drone r0 vs r1', droneRes.frames[0], droneRes.frames[1], droneRes.rotorMask);
  assertIdenticalOutsideMask('citadel_rail_drone r0 vs r2', droneRes.frames[0], droneRes.frames[2], droneRes.rotorMask);

  // 5. c-rail: remaining 8 direct sprites
  for (const key of [
    'rail_locomotive', 'rail_locomotive_wreck',
    'rail_cannon_car', 'rail_cannon_car_wreck',
    'rail_flak_car', 'rail_flak_car_wreck',
    'rail_car_husk',
    'heavy_crawler_wreck',
  ]) {
    const spec = GEN_SPECS.find((s) => s.key === key);
    outputs['c-rail'].set(spec.spriteId, snappedByKey.get(key).img);
  }

  // Validate every single output sprite, check wreck darkness vs live, and write PNGs!
  const qaPairs = [];
  for (const packName of ['c-fort', 'c-rail']) {
    const srcDir = resolve(REPO_ROOT, 'assets/sprites', packName, 'nb3_sources');
    const pack = packs[packName];
    console.log(`\n=== Mastering ${packName} (${outputs[packName].size} sprites) ===`);
    for (const [id, img] of outputs[packName]) {
      const entry = pack.byId.get(id);
      const orig = cropRect(pack.sheet, entry.x, entry.y, entry.w, entry.h);
      const { audit, st } = validateSpriteGate(id, img, entry.layer, orig);
      writePng(join(srcDir, `${id}.png`), img);
      console.log(
        `  [OK] ${id.padEnd(28)} ${img.width}x${img.height} | cols=${String(audit.uniqueColors).padStart(2)} | ` +
          `edge=${st.darkEdgeFrac.toFixed(2)} | lit=${st.lit.toFixed(2)} | lum=${st.meanLum.toFixed(1)} | orphans=0`,
      );
      qaPairs.push({ id, before: orig, after: img });
    }
  }

  // Verify every wreck is darker than its live counterpart
  const wreckPairs = [
    ['c-fort', 'v8l_radar_spire', 'v8l_radar_spire_wreck'],
    ['c-fort', 'v8l_bridge', 'v8l_bridge_wreck'],
    ['c-fort', 'v8l_coastal_battery_base', 'v8l_coastal_battery_wreck'],
    ['c-fort', 'v8l_bomb_depot', 'v8l_bomb_depot_wreck'],
    ['c-fort', 'v8l_fort_bunker_closed', 'v8l_fort_bunker_wreck'],
    ['c-fort', 'v8l_grid_node_base', 'v8l_grid_node_wreck'],
    ['c-fort', 'v8l_citadel_flak_base', 'v8l_citadel_flak_wreck'],
    ['c-rail', 'v8l_rail_locomotive', 'v8l_rail_locomotive_wreck'],
    ['c-rail', 'v8l_rail_cannon_car', 'v8l_rail_cannon_car_wreck'],
    ['c-rail', 'v8l_rail_flak_car', 'v8l_rail_flak_car_wreck'],
    ['c-rail', 'v8l_rail_flak_car', 'v8l_rail_car_husk'],
  ];
  console.log('\n=== Wreck vs Live Mean Luminance ===');
  for (const [packName, liveId, wreckId] of wreckPairs) {
    const liveLum = spriteStats(outputs[packName].get(liveId)).meanLum;
    const wreckLum = spriteStats(outputs[packName].get(wreckId)).meanLum;
    console.log(`  ${wreckId.padEnd(28)} lum=${wreckLum.toFixed(1)} < ${liveId} lum=${liveLum.toFixed(1)}`);
    if (!(wreckLum < liveLum)) {
      throw new Error(`Wreck luminance check failed: ${wreckId} (${wreckLum.toFixed(1)}) >= ${liveId} (${liveLum.toFixed(1)})`);
    }
  }

  console.log('\n=== Raw NB3 Silhouette IoU Summary ===');
  for (const row of iouLog) {
    console.log(`  ${row.key.padEnd(24)} rawIoU=${row.rawIoU.toFixed(4)}  lum=${row.lum}`);
  }

  renderQaBoard(qaPairs, QA_BOARD_PATH);
}

// ─────────────────────────────────────────────────────────────────────────────
// Offline `--check` Verification (Zero Network, Never Writes Files)
// ─────────────────────────────────────────────────────────────────────────────

const EXPECTED_IDS = {
  'c-fort': [
    'v8l_radar_spire',
    'v8l_radar_spire_a0', 'v8l_radar_spire_a1', 'v8l_radar_spire_a2', 'v8l_radar_spire_a3',
    'v8l_radar_spire_a4', 'v8l_radar_spire_a5', 'v8l_radar_spire_a6', 'v8l_radar_spire_a7',
    'v8l_radar_spire_wreck',
    'v8l_bridge', 'v8l_bridge_wreck',
    'v8l_coastal_battery_base', 'v8l_coastal_battery_wreck',
    'v8l_bomb_depot', 'v8l_bomb_depot_wreck',
    'v8l_fort_bunker_closed', 'v8l_fort_bunker_half', 'v8l_fort_bunker_open', 'v8l_fort_bunker_wreck',
    'v8l_grid_node_base', 'v8l_grid_node_wreck',
    'v8l_citadel_flak_base', 'v8l_citadel_flak_wreck',
  ],
  'c-rail': [
    'v8l_rail_locomotive', 'v8l_rail_locomotive_wreck',
    'v8l_rail_cannon_car', 'v8l_rail_cannon_car_wreck',
    'v8l_rail_flak_car', 'v8l_rail_flak_car_wreck',
    'v8l_rail_car_husk',
    'v8l_heavy_crawler_wreck',
    'v8l_citadel_rail_drone', 'v8l_citadel_rail_drone_r0', 'v8l_citadel_rail_drone_r1', 'v8l_citadel_rail_drone_r2',
  ],
};

export async function checkAll() {
  const radarParts = await renderRadarParts();
  const loaded = { 'c-fort': new Map(), 'c-rail': new Map() };

  for (const packName of ['c-fort', 'c-rail']) {
    const packDir = resolve(REPO_ROOT, 'assets/sprites', packName);
    const srcDir = join(packDir, 'nb3_sources');
    const cfgPath = join(srcDir, 'config.json');
    if (!existsSync(cfgPath)) throw new Error(`Missing ${cfgPath}`);
    const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
    if (cfg.alphaLock !== true || cfg.zeroOrphans !== true || cfg.maxColors !== 16) {
      throw new Error(`${packName}: invalid nb3_sources/config.json: ${JSON.stringify(cfg)}`);
    }

    const man = JSON.parse(readFileSync(join(packDir, 'manifest.json'), 'utf8'));
    const byId = new Map(man.sprites.map((s) => [s.id, s]));
    const sheet = readPng(join(packDir, man.image));

    for (const id of EXPECTED_IDS[packName]) {
      const p = join(srcDir, `${id}.png`);
      if (!existsSync(p)) throw new Error(`Missing committed NB3 source ${p}`);
      const img = readPng(p);
      const entry = byId.get(id);
      const sheetCrop = cropRect(sheet, entry.x, entry.y, entry.w, entry.h);
      validateSpriteGate(id, img, entry.layer, sheetCrop);
      loaded[packName].set(id, img);
    }
  }

  // Zero-flicker checks
  const antMasks = radarParts.antennas.map((ant) => {
    const m = new Uint8Array(ant.width * ant.height);
    for (let i = 0; i < m.length; i++) if (ant.data[i * 4 + 3] >= 128) m[i] = 1;
    return m;
  });
  assertIdenticalOutsideMask('radar_spire vs a0', loaded['c-fort'].get('v8l_radar_spire'), loaded['c-fort'].get('v8l_radar_spire_a0'), null);
  for (let k = 1; k < 8; k++) {
    const unionAnt = new Uint8Array(antMasks[0].length);
    for (let i = 0; i < unionAnt.length; i++) unionAnt[i] = antMasks[0][i] || antMasks[k][i];
    assertIdenticalOutsideMask(
      `radar_spire a0 vs a${k}`,
      loaded['c-fort'].get('v8l_radar_spire_a0'),
      loaded['c-fort'].get(`v8l_radar_spire_a${k}`),
      unionAnt,
    );
  }

  const bClosed = loaded['c-fort'].get('v8l_fort_bunker_closed');
  const bayMask = buildBunkerBayMask(bClosed.width, bClosed.height);
  assertIdenticalOutsideMask('fort_bunker closed vs half', bClosed, loaded['c-fort'].get('v8l_fort_bunker_half'), bayMask);
  assertIdenticalOutsideMask('fort_bunker closed vs open', bClosed, loaded['c-fort'].get('v8l_fort_bunker_open'), bayMask);

  const d0 = loaded['c-rail'].get('v8l_citadel_rail_drone_r0');
  const d1 = loaded['c-rail'].get('v8l_citadel_rail_drone_r1');
  const d2 = loaded['c-rail'].get('v8l_citadel_rail_drone_r2');
  assertIdenticalOutsideMask('citadel_rail_drone vs r0', loaded['c-rail'].get('v8l_citadel_rail_drone'), d0, null);
  // Check drone chassis stability outside the 4 circular fan duct interiors (x in [1..11] or [20..30], y in [5..11] or [18..24])
  const droneFanMask = new Uint8Array(d0.width * d0.height);
  for (let y = 0; y < d0.height; y++) {
    for (let x = 0; x < d0.width; x++) {
      const inX = (x >= 1 && x <= 10) || (x >= 21 && x <= 30);
      const inY = (y >= 5 && y <= 11) || (y >= 18 && y <= 24);
      if (inX && inY) droneFanMask[y * d0.width + x] = 1;
    }
  }
  assertIdenticalOutsideMask('citadel_rail_drone r0 vs r1', d0, d1, droneFanMask);
  assertIdenticalOutsideMask('citadel_rail_drone r0 vs r2', d0, d2, droneFanMask);

  // Wreck luminance darker than live
  const wreckChecks = [
    ['c-fort', 'v8l_radar_spire', 'v8l_radar_spire_wreck'],
    ['c-fort', 'v8l_bridge', 'v8l_bridge_wreck'],
    ['c-fort', 'v8l_coastal_battery_base', 'v8l_coastal_battery_wreck'],
    ['c-fort', 'v8l_bomb_depot', 'v8l_bomb_depot_wreck'],
    ['c-fort', 'v8l_fort_bunker_closed', 'v8l_fort_bunker_wreck'],
    ['c-fort', 'v8l_grid_node_base', 'v8l_grid_node_wreck'],
    ['c-fort', 'v8l_citadel_flak_base', 'v8l_citadel_flak_wreck'],
    ['c-rail', 'v8l_rail_locomotive', 'v8l_rail_locomotive_wreck'],
    ['c-rail', 'v8l_rail_cannon_car', 'v8l_rail_cannon_car_wreck'],
    ['c-rail', 'v8l_rail_flak_car', 'v8l_rail_flak_car_wreck'],
    ['c-rail', 'v8l_rail_flak_car', 'v8l_rail_car_husk'],
  ];
  for (const [packName, liveId, wreckId] of wreckChecks) {
    const liveLum = spriteStats(loaded[packName].get(liveId)).meanLum;
    const wreckLum = spriteStats(loaded[packName].get(wreckId)).meanLum;
    if (!(wreckLum < liveLum)) {
      throw new Error(`Wreck luminance check failed: ${wreckId} (${wreckLum.toFixed(1)}) >= ${liveId} (${liveLum.toFixed(1)})`);
    }
  }

  console.log(
    `[CHECK OK] c-fort (${EXPECTED_IDS['c-fort'].length} sprites) + c-rail (${EXPECTED_IDS['c-rail'].length} sprites) = 36 overlays passed all art-bible, alpha-lock, wreck-luminance & zero-flicker gates!`,
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI Entrypoint (Guarded with fileURLToPath(import.meta.url))
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);
  const doCheck = args.includes('--check');
  const doGen = args.includes('--generate');
  const doBuild = args.includes('--build') || (!doCheck && !doGen);
  const force = args.includes('--force');
  const onlyIdx = args.indexOf('--only');
  const onlyKeys = onlyIdx >= 0 && args[onlyIdx + 1] ? args[onlyIdx + 1].split(',') : [];

  if (doCheck) {
    await checkAll();
    return;
  }
  if (doGen) {
    await generateAll(onlyKeys, { force });
  }
  if (doBuild) {
    await buildAll();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
