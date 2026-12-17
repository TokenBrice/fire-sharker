#!/usr/bin/env node
// Lane W3A — 20 native-1× PixelLab boss recon dossier portraits (assets/ui/bosses/dossier_<bossId>.png, 64×40).
//
// Each boss gets one bespoke native 48×28 PixelLab illustration (`no_background`, referenced on the boss's real in-game
// silhouette), cleaned into a committed 1× source `assets/ui/bosses/pl_sources/<bossId>.png` (binary alpha, units.json
// colours only, <= 15 colours (<= 10 for Core S7–S10), zero 4-neighbour orphans inside its 1 px outline ring). The
// deterministic builders then centre it inside the dossier safe box x∈[7..56], y∈[5..34] over the tactical scope
// (`composePlDossierSource` in tools/uiart/build_r2_presentation.mjs) and wrap the unchanged frame:
//   16 dossiers  tools/uiart/build_r2_presentation.mjs (buildFinalDossier, <= 24 colours, units.json)
//    4 dossiers  tools/spritegen/buildCoreBossDossiers7to10.ts (Core S7–S10, <= 16 colours, canonical names)
// The legacy downsampled `assets/ui/bosses/sources/*.png` stay committed and untouched (fallback only).
//
// Modes:
//   --build (default)      Offline: validates every pl_sources/*.png, runs `build_r2_presentation.mjs --only=bosses`
//                          and `buildCoreBossDossiers7to10.ts` (no API, no `agents/`).
//   --check                Offline: validates the sources, then both builders' byte-for-byte --check (bosses only).
//   --refs                 Scratch: cuts each boss out of the in-game `pnpm gfx:capture -- --checkpoints boss
//                          --terrain-only` frames in agents/pixellab-upgrade/w3a/captures/ into refs/<id>_ref.png.
//   --generate [keys...]   Cached, strictly sequential `/generate-image-v2` calls into the gitignored
//                          agents/pixellab-upgrade/w3a/ (LANE_CAP 400 gens, estCost 15 guard, MIN_LEFT 50 subscription
//                          floor, USD credit must stay 10, every usage record `type: "generations"`), then sheets.
//   --sheets [keys...]     4× contact sheets (raw candidate + cleaned candidate inside the real dossier frame).
//   --curate [ids...]      Cleans the CURATED picks into assets/ui/bosses/pl_sources/<bossId>.png.
//   --preview              4× 20-boss before/after board (agents/pixellab-upgrade/w3a/preview/).
import { spawnSync, execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng, readPng, writePng } from '../gfx/png.mjs';
import { buildPaletteEntries, isForbiddenMagenta, oklabDistSq, rgbToOklab } from './clean.mjs';
import {
  BOSS_DOSSIER_SPECS,
  BOSS_PL_SRC_DIR,
  DOSSIER_ART_H,
  DOSSIER_ART_W,
  composePlDossierSource,
  measureFragmentation,
} from '../uiart/build_r2_presentation.mjs';

const REPO_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const RAW_DIR = join(REPO_ROOT, 'agents', 'pixellab-upgrade', 'w3a');
const SHEETS_DIR = join(RAW_DIR, 'sheets');
const REFS_DIR = join(RAW_DIR, 'refs');
const LEDGER = join(RAW_DIR, 'usage-ledger.jsonl');
export const LANE_CAP = 400;
const EST_COST = 15;
const MIN_LEFT = 50;
const USD_LOCK = 10;
const OUTLINE = '#0b0d1a';

const UNITS = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));
const UNITS_HEX = [...new Set([UNITS.shared.outline.toLowerCase(), ...Object.entries(UNITS)
  .filter(([k, v]) => k !== 'note' && k !== 'shared' && Array.isArray(v))
  .flatMap(([, v]) => v.map((h) => h.toLowerCase()))])].filter((h) => !isForbiddenMagenta(...rgbOf(h)));
const UNITS_SET = new Set(UNITS_HEX);
/** The six frame / scope colours every dossier already spends (S7–S10 cap: 16 total => <= 10 more). */
const FRAME6 = new Set(['#0b0d1a', '#11151e', '#1a2030', '#252c39', '#38445a', '#e2483a']);
const GOLD = new Set(['brass_bronze', 'livery_ochre', 'pickup_gold', 'marking_yellow'].flatMap((k) => UNITS[k].map((h) => h.toLowerCase())));

function rgbOf(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
const hex = (r, g, b) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;

// ── Bosses ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// `box` = boss cut-out in the logical 270×360 boss-checkpoint capture; `side` = drawn bow-right (the existing dossier
// convention for the long C1 tank, C3 battleship and C8 carrier); every other boss faces SOUTH as in game.
const S = (bossId, stage, box, subject, opt = {}) => ({ bossId, stage, box, subject, side: false, maxColors: 15, ...opt });
export const BOSSES = [
  S('boss_s1_colossus', 'core-s1', [30, 22, 255, 186], 'a colossal tracked land-battleship tank: a square rust-red and dark gunmetal armoured hull riding on four huge black caterpillar track pods at its four corners, twin round grey cannon turret domes with a glowing orange reactor core between them, a wide polished brass-gold bulldozer plow blade bolted across the bottom front edge, small yellow-and-black hazard stripes'),
  S('boss_s2_dreadnought', 'core-s2', [40, 22, 246, 160], 'a colossal octagonal armoured sea-fortress dreadnought: a broad pale steel-grey armoured deck with dark navy armour plating, two big round dark gun turret barbettes side by side on the deck, a central command bridge with a yellow stripe, two long white steel stern pontoon hulls along both sides, white sea foam around its waterline'),
  S('boss_s3_rail_fortress', 'core-s3', [40, 22, 230, 178], 'a colossal armoured foundry railway fortress engine: a brass-bronze and black cast-iron locomotive with one big round riveted brass furnace dome glowing orange in the centre, ribbed boiler segments below it, glowing molten-orange vents and lamps, small armoured rail cars coupled at both sides'),
  S('boss_s4_twin_leviathan', 'core-s4', [66, 22, 246, 192], 'a twin-hull desert land leviathan: two enormous parallel grey-steel armoured crawler hulls side by side, joined by a short bridge carrying a white command castle, white and signal-orange trim, the left hull ends in a heavy blunt hammer ram prow at the bottom, the right hull ends in twin long harpoon lance prows pointing down'),
  S('boss_s5_cryo_carrier', 'core-s5', [28, 22, 236, 170], 'a broad armoured cryo icebreaker carrier fortress: a dark steel-blue and grey hull between two wide black track belts, round white frost-mirror dishes and white ice frost crusting its deck, a central cyan glowing cryo-pump core with orange warning trim'),
  S('boss_s6_otakebi', 'core-s6', [0, 22, 270, 172], 'an airborne flying-wing command dreadnought: very wide dark navy-black swept wings with red trim stripes, two big black engine nacelle pods with pointed cones near the wingtips, a gold armoured command tower block at the top centre, a grey arrowhead nose pointing down'),
  S('boss_s7_magma_behemoth', 'core-s7', [108, 22, 258, 150], 'a giant coiled mechanical obsidian serpent: thick charcoal-black armoured segments curled into a ring, molten glowing orange cracks and lava vents between the plates, a horned armoured serpent head in the middle with a glowing amber core', { maxColors: 10 }),
  S('boss_s8_storm_kraken', 'core-s8', [40, 22, 214, 172], 'a storm kraken war machine: a bulbous rounded steel-blue armoured dome body studded with brass rivets and spikes, a cyan glowing eye core in the centre, two armoured side claws, a crackling cyan tesla crown at the top', { maxColors: 10 }),
  S('boss_s9_aegis_monolith', 'core-s9', [16, 22, 240, 152], 'a wide armoured iron gate bastion fortress: a central dark gunmetal gatehouse with gold chevron trim and a glowing amber core, two flanking armoured gun-tower pods on the left and right with cyan lights, heavy dark steel walls', { maxColors: 10 }),
  S('boss_s10_crimson_sovereign', 'core-s10', [2, 22, 270, 360], 'a supreme imperial flagship battleship: a long dark obsidian-navy armoured hull with a wide crimson red deck down its centre, a red armoured command superstructure, four round crimson gun turrets, thin gold trim lines, a pointed bow at the bottom, two short swept wing blades at its sides', { maxColors: 10 }),
  S('boss_c1_heavy_tank', null, null, 'a heavy siege super tank: two wide dark steel caterpillar tracks along its top and bottom sides, a rust-red armoured hull, a big round rust-red turret with one long cannon barrel pointing right, yellow-and-black hazard chevrons on the front', { side: true }),
  S('boss_c2_gantry', 'classic-s2', [0, 22, 266, 230], 'an armoured harbour gantry crane crawler fortress: a rust-red steel lattice crane tower on the left side, a square grey reactor block with glowing orange vents in the centre, a dark gunmetal deck with rust-red casemate guns, yellow hazard stripes'),
  S('boss_c3_battleship', 'classic-s3', [84, 22, 254, 232], 'a large battleship: a long tan teak wooden deck, grey steel gun turrets with triple barrels fore and aft, a grey central bridge superstructure and funnel, white sea foam along its hull', { side: true }),
  S('boss_c4_rail_dome', 'classic-s4', [0, 22, 270, 182], 'an armoured rail siege dome fortress on a railway trestle: a big round grey steel gun dome in the centre, rust-red armour plates around it, railway tracks running left to right above and below, yellow-and-black hazard stripes, a glowing emitter'),
  S('boss_c5_hover_tank', 'classic-s5', [36, 22, 240, 196], 'a rounded armoured hovercraft tank: a grey steel deck inside a thick tan rubber skirt rim, two big orange-ringed lift fans at the top, round turret hatches and orange trim'),
  S('boss_c6_super_bomber', 'classic-s6', [0, 22, 270, 216], 'a huge four-engine heavy bomber plane: very wide olive-green and tan camouflage wings, four black engine nacelles with red propeller spinners, a grey fuselage with a glass nose pointing down'),
  S('boss_c7_bomber_trio', 'classic-s7', [0, 28, 270, 148], 'three silver propeller bomber planes in a V formation, noses pointing down: a large lead bomber in the centre with red trim, two smaller wingmen on its left and right with red and yellow wingtips'),
  S('boss_c8_carrier', 'classic-s8', [54, 22, 228, 346], 'an aircraft carrier: a long grey flight deck with a white dashed centre line, yellow hazard-striped elevator lifts, a round gold armoured core hatch in the middle, a grey island superstructure along one edge', { side: true }),
  S('boss_c9_hovercraft_trio', 'classic-s9', [40, 34, 268, 182], 'three armoured hovercraft side by side: a large central grey hovercraft with a red rim and round fan propellers, a smaller left one with yellow chevrons, a smaller right one with a green rim, white snow spray'),
  S('boss_c10_mega_fortress', 'classic-s10', [36, 22, 260, 252], 'a massive square citadel fortress: a rust red-brown armoured deck inside dark gunmetal walls, four heavy grey round twin-gun turrets at its corners, a big brass swirl reactor core at the bottom centre, orange lamps'),
];
const bossById = new Map(BOSSES.map((b) => [b.bossId, b]));
if (BOSSES.length !== 20 || BOSS_DOSSIER_SPECS.some((s) => !bossById.has(s.bossId))) throw new Error('W3A boss list drifted from BOSS_DOSSIER_SPECS');

// ── PixelLab jobs ──────────────────────────────────────────────────────────────────────────────────────────────────
const TOP = 'pure orthographic top-down 90-degree overhead view, 16-bit Toaplan / Raiden arcade shoot-em-up boss recon portrait pixel art of';
const SOUTH = 'its front pointing straight down toward the bottom of the image';
const SIDE = 'oriented horizontally, its front pointing to the right';
const TAIL = 'the whole machine fully visible and drawn as large as possible so it fills the whole canvas edge to edge, bold simple readable silhouette, few large flat colour clusters, chunky clean shapes, low noise, crisp hard-edged pixels, no anti-aliasing, no dither, no speckles, single key light from the top-left, selective dark outline, no text, no ground shadow, isolated on a transparent background';
const JOBS = [];
/** Generation canvas: a little larger than the 50×30 art box (PixelLab keeps a margin); oversized results are rejected. */
const GEN_W = 56, GEN_H = 32;
const job = (bossId, cacheKey, seed, { subject = null, extra = '', size = [GEN_W, GEN_H], ref = true, style = false, description = null, refKind = 'api' } = {}) => {
  const b = bossById.get(bossId);
  JOBS.push({ bossId, cacheKey, seed, size, ref, style, refKind, description: description ?? `${TOP} ${subject ?? b.subject}, ${b.side ? SIDE : SOUTH}${extra ? `, ${extra}` : ''}, ${TAIL}` });
};
// Calibration call (48×28 canvas): PixelLab left wide margins, so every later job uses the 56×32 canvas.
job('boss_s1_colossus', 'w3a_s1_colossus', 31001, { size: [48, 28] });
BOSSES.forEach((b, i) => job(b.bossId, `w3a_${b.bossId.slice(5)}_v2`, 32001 + i));
// Recipe probes on S1 (v2 came back grey and generic): a short colour-led prompt without / with the style image.
const S1_SHORT = 'top-down view of a giant rust-red armoured land battleship tank boss, a square rust-red deck with two round grey gun turrets and a glowing orange reactor core in the middle, four big black caterpillar track pods at its corners, a wide shiny gold bulldozer plow blade across the bottom front, 16-bit arcade shoot-em-up boss sprite, bold simple chunky shapes, clean pixel art, dark outline, transparent background';
job('boss_s1_colossus', 'w3a_s1_colossus_v3', 33001, { description: S1_SHORT, ref: false });
job('boss_s1_colossus', 'w3a_s1_colossus_v4', 33002, { description: S1_SHORT, ref: true, style: true });
// v3 (no reference) came back clean but zoomed in past the canvas; v4 (reference + style) matched the layout but noisy.
const S1_FIT = S1_SHORT.replace('top-down view of a giant', 'top-down view of a complete').replace(', transparent background', ', the entire machine visible and centred with a thin empty margin on every side, transparent background');
job('boss_s1_colossus', 'w3a_s1_colossus_v5', 33003, { description: S1_FIT, ref: true, refKind: 'small' });
job('boss_s1_colossus', 'w3a_s1_colossus_v6', 33004, { description: S1_FIT, ref: false });

// Batch recipe (from the S1 probes): short colour-led prompt + the reference shrunk to dossier scale, on the exact
// 50×30 art box so every result fits the safe inset without cropping.
const FIT_TAIL = '16-bit arcade shoot-em-up boss sprite, bold simple chunky shapes, clean pixel art, dark outline, the entire machine visible and centred with a thin empty margin on every side, transparent background';
const SHORT = {
  boss_s1_colossus: 'top-down view of a complete rust-red armoured land battleship tank boss, a square rust-red deck with two round grey gun turrets and a glowing orange reactor core in the middle, four big black caterpillar track pods at its corners, a shiny gold bulldozer plow blade at the bottom left front and a spiked steel ram plow at the bottom right front',
  boss_s2_dreadnought: 'top-down view of a complete armoured sea-fortress dreadnought boss on the sea, a broad rounded octagonal pale steel-grey deck with dark navy armour edges, two big round dark gun turrets side by side, a yellow-striped command bridge in the middle, two long white steel stern pontoon hulls along its left and right sides, torpedo doors at its bow at the bottom, white foam at its edges',
  boss_s3_rail_fortress: 'top-down view of a complete armoured foundry railway fortress engine boss, a bronze and black cast-iron locomotive body with one big round riveted brass furnace dome glowing orange in the middle, ribbed boiler segments below it, glowing orange vents and lamps, small dark armoured rail cars coupled on its left and right',
  boss_s4_twin_leviathan: 'top-down view of a complete twin-hull land leviathan boss, two long parallel grey steel armoured crawler hulls side by side with a gap between them, joined by a white command bridge across the middle, orange and white trim, the left hull ends in a blunt hammer ram at the bottom, the right hull ends in two long harpoon lances pointing down',
  boss_s5_cryo_carrier: 'top-down view of a complete armoured cryo icebreaker carrier boss, a dark steel-blue hull between two wide black track belts, round white frost mirror dishes and white ice crust on its deck, one glowing cyan cryo pump core in the middle with orange warning trim',
  boss_s6_otakebi: 'top-down view of a complete flying-wing command dreadnought boss aircraft, very wide dark navy-black wings with red trim stripes, two big black engine pods with pointed cones on the wings, a gold armoured command tower at the top centre, a grey arrowhead nose pointing down',
  boss_s7_magma_behemoth: 'top-down view of a complete giant coiled mechanical serpent boss, thick charcoal-black obsidian armour segments curled into a ring, glowing molten orange cracks and lava between the plates, a horned armoured head in the middle with a glowing amber core',
  boss_s8_storm_kraken: 'top-down view of a complete storm kraken war machine boss, a bulbous rounded steel-blue armoured dome body with gold rivets and short brass spikes, one cyan glowing eye core in the middle, two armoured claws at its lower sides, a crackling cyan tesla crown on top',
  boss_s9_aegis_monolith: 'top-down view of a complete armoured iron gate fortress boss, a wide dark gunmetal gatehouse in the middle with gold chevron trim and one glowing amber core, two armoured gun tower pods on its left and right with cyan lights, heavy dark steel walls',
  boss_s10_crimson_sovereign: 'top-down view of a complete imperial flagship battleship boss, a long dark navy-black armoured hull with a wide crimson red deck down its middle, a red armoured command tower, four round red gun turrets, thin gold trim, a pointed bow at the bottom, two short swept wing blades at its sides',
  boss_c1_heavy_tank: 'top-down view of a complete heavy siege super tank boss lying horizontally with its gun pointing right, two wide dark steel caterpillar tracks along its top and bottom, a rust-red armoured hull, a big round rust-red turret with one long grey cannon barrel pointing right, yellow and black hazard chevrons at the front',
  boss_c2_gantry: 'top-down view of a complete armoured harbour gantry crane fortress boss, a rust-red steel lattice crane tower on its left side, a square grey reactor block with glowing orange vents in the middle, a dark gunmetal deck with rust-red gun casemates, yellow hazard stripes',
  boss_c3_battleship: 'top-down view of a complete battleship boss lying horizontally with its bow pointing right, a long tan wooden teak deck, grey steel triple-barrel gun turrets at the front and back, a grey bridge tower and funnel in the middle, white foam along its hull',
  boss_c4_rail_dome: 'top-down view of a complete armoured rail siege dome fortress boss, one big round grey steel gun dome in the middle, rust-red armour plates around it, railway tracks running left to right above and below it, yellow and black hazard stripes',
  boss_c5_hover_tank: 'top-down view of a complete armoured hovercraft tank boss, a rounded rectangular grey steel deck inside a thick tan rubber skirt, two big round lift fans with orange rings at the top, round turret hatches with orange trim',
  boss_c6_super_bomber: 'top-down view of a complete huge four-engine heavy bomber plane boss, nose pointing down, very wide olive green wings with tan camouflage patches, four black engines with red propeller spinners, a grey fuselage with a glass nose',
  boss_c7_bomber_trio: 'top-down view of three silver propeller bomber planes flying in a V formation, noses pointing down, one large lead bomber in the middle with red trim and two smaller bombers on its left and right with red and yellow wingtips',
  boss_c8_carrier: 'top-down view of a complete aircraft carrier boss lying horizontally with its bow pointing right, a long grey flight deck with a white dashed centre line, yellow hazard striped elevator lifts, a round gold armoured hatch in the middle, a grey island tower along its top edge',
  boss_c9_hovercraft_trio: 'top-down view of three armoured hovercraft side by side, a large grey hovercraft in the middle with a red rim and round fan propellers, a smaller one on the left with yellow chevrons, a smaller one on the right with a green rim, white snow spray around them',
  boss_c10_mega_fortress: 'top-down view of a complete massive square citadel fortress boss, a rust red-brown armoured deck inside dark gunmetal walls, four heavy grey round twin-gun turrets at its corners, a big round brass reactor core at the bottom middle, orange lamps',
};
BOSSES.forEach((b, i) => job(b.bossId, `w3a_${b.bossId.slice(5)}_v7`, 37001 + i, { description: `${SHORT[b.bossId]}, ${FIT_TAIL}`, refKind: 'small', size: [DOSSIER_ART_W, DOSSIER_ART_H] }));

// Rerolls after the v7 sheets: S2 / S5 drifted to long ships, S8 came back tiny, C4 noisy, S3 dark. Larger 56×32 canvas
// (results trimmed; any that overflow the 50×30 art box are rejected) and shape-first prompts.
const LOOK = 'top-down view looking straight down at a complete';
const REROLL = {
  boss_s2_dreadnought: [`${LOOK} wide armoured sea fortress boss shaped like a rounded hexagon, wider than tall, not a long ship: a pale steel-grey armoured deck with a dark navy armour rim, two big round dark gun turrets side by side in its upper half, a small command bridge with a yellow stripe in the middle, two long white pontoon floats along its left and right edges, three torpedo door hatches along its bottom edge, white sea foam around it`, true],
  boss_s3_rail_fortress: [`${LOOK} armoured foundry railway fortress engine boss, roughly square: a bronze-brass and black cast-iron armoured body with one big round riveted brass furnace dome glowing bright orange in the middle, ribbed boiler segments below it, glowing orange vents, bright lamps at its corners, small dark rail cars coupled at its left and right`, true],
  boss_s5_cryo_carrier: [`${LOOK} wide square armoured cryo fortress carrier boss, wider than tall: a dark steel-blue armoured deck between two wide black caterpillar track belts on its left and right edges, three round white frost mirror dishes on the deck, white ice crust and snow on the plating, one glowing cyan cryo pump core in the middle with orange warning stripes`, true],
  boss_s8_storm_kraken: [`${LOOK} huge storm kraken war machine boss, wider than tall: a wide bulbous steel-blue armoured dome body with gold rivets and short brass spikes, one big cyan glowing eye core in the middle, two big armoured claws spread out at its lower left and lower right, a crackling cyan tesla crown along its top`, true],
  boss_c4_rail_dome: [`${LOOK} armoured rail siege fortress boss, wider than tall: one big round grey steel gun dome in the middle with a short cannon pointing down, rust-red armour plates and yellow-and-black hazard stripes around its base, two straight railway tracks running left to right across the whole image above and below it`, false],
};
// Second round: C7 came back as grey mush (silver on a dark reference), C10 tiny.
REROLL.boss_c7_bomber_trio = [`top-down view looking straight down at three bright silver propeller bomber planes flying in a V formation, noses pointing down, wider than tall: one big lead bomber in the middle with red wing stripes and a red nose, two smaller bombers on its left and right slightly higher with red and yellow wingtips, four spinning propellers each, clearly separated planes`, false];
REROLL.boss_c10_mega_fortress = [`${LOOK} massive square citadel fortress boss, filling the canvas height: a rust red-brown armoured deck inside thick dark gunmetal walls, four heavy grey round twin-gun turrets at its four corners, one big round brass reactor core near its bottom edge, orange lamps along the walls`, true];
Object.entries(REROLL).forEach(([bossId, [text, ref]], i) => job(bossId, `w3a_${bossId.slice(5)}_v8`, 38001 + i, { description: `${text}, ${FIT_TAIL}`, ref, refKind: 'small' }));
// v9: one more S5 pass with fewer, larger flat panels (the frost/snow wording produced speckle noise in v7/v8).
job('boss_s5_cryo_carrier', 'w3a_s5_cryo_carrier_v9', 39001, { description: `${LOOK} wide armoured tracked carrier fortress boss, wider than tall, made of a few large flat panels: a smooth dark navy-grey armoured deck between two thick black caterpillar track belts on its left and right edges, two large round pale ice-blue dome tanks on the upper deck, one big square hatch in the middle with a glowing cyan core and orange warning trim, ${FIT_TAIL}`, ref: true, refKind: 'small' });

// ── Curated picks (filled in after inspecting the contact sheets) ──────────────────────────────────────────────────
/** bossId -> { key, index } */
export const CURATED = {
  boss_s1_colossus: { key: 'w3a_s1_colossus_v5', index: 20 },
  boss_s4_twin_leviathan: { key: 'w3a_s4_twin_leviathan_v7', index: 34 },
  boss_s6_otakebi: { key: 'w3a_s6_otakebi_v7', index: 25 },
  boss_s7_magma_behemoth: { key: 'w3a_s7_magma_behemoth_v7', index: 35 },
  boss_s9_aegis_monolith: { key: 'w3a_s9_aegis_monolith_v7', index: 2 },
  boss_s10_crimson_sovereign: { key: 'w3a_s10_crimson_sovereign_v7', index: 11 },
  boss_c1_heavy_tank: { key: 'w3a_c1_heavy_tank_v7', index: 2 },
  boss_c2_gantry: { key: 'w3a_c2_gantry_v7', index: 4 },
  boss_c3_battleship: { key: 'w3a_c3_battleship_v7', index: 6 },
  boss_c5_hover_tank: { key: 'w3a_c5_hover_tank_v7', index: 0 },
  boss_c6_super_bomber: { key: 'w3a_c6_super_bomber_v7', index: 7 },
  boss_c8_carrier: { key: 'w3a_c8_carrier_v7', index: 26 },
  boss_c9_hovercraft_trio: { key: 'w3a_c9_hovercraft_trio_v7', index: 22 },
  boss_s2_dreadnought: { key: 'w3a_s2_dreadnought_v8', index: 8 },
  boss_s3_rail_fortress: { key: 'w3a_s3_rail_fortress_v8', index: 13 },
  boss_s5_cryo_carrier: { key: 'w3a_s5_cryo_carrier_v9', index: 16 },
  boss_s8_storm_kraken: { key: 'w3a_s8_storm_kraken_v8', index: 18 },
  boss_c4_rail_dome: { key: 'w3a_c4_rail_dome_v8', index: 20 },
  boss_c7_bomber_trio: { key: 'w3a_c7_bomber_trio_v8', index: 0 },
  boss_c10_mega_fortress: { key: 'w3a_c10_mega_fortress_v8', index: 20 },
};

// ── Reference images ───────────────────────────────────────────────────────────────────────────────────────────────
function rotCcw(img) {
  const { width: w, height: h, data } = img;
  const o = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o.set(data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4), ((w - 1 - x) * h + y) * 4);
  return { width: h, height: w, data: o };
}
function trimAlpha(img) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3] >= 128) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  if (x1 < 0) return { width: 0, height: 0, data: new Uint8Array(0) };
  const w = x1 - x0 + 1, h = y1 - y0 + 1, out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) out.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4), y * w * 4);
  return { width: w, height: h, data: out };
}
/** Alpha-aware majority downsample so the reference fits inside maxW × maxH. */
function fitRef(img, maxW, maxH) {
  const k = Math.max(1, Math.ceil(Math.max(img.width / maxW, img.height / maxH)));
  if (k === 1) return img;
  const w = Math.floor(img.width / k), h = Math.floor(img.height / k), out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const votes = new Map();
    let opaque = 0;
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) {
      const s = ((y * k + j) * img.width + x * k + i) * 4;
      if (img.data[s + 3] < 128) continue;
      opaque++;
      const key = hex(img.data[s], img.data[s + 1], img.data[s + 2]);
      votes.set(key, (votes.get(key) ?? 0) + 1);
    }
    if (opaque * 2 < k * k) continue;
    const [best] = [...votes].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    out.set([...rgbOf(best), 255], (y * w + x) * 4);
  }
  return { width: w, height: h, data: out };
}
function buildRefs() {
  mkdirSync(REFS_DIR, { recursive: true });
  const capDir = join(RAW_DIR, 'captures');
  for (const b of BOSSES) {
    let img;
    if (b.stage) {
      const a = readPng(join(capDir, `${b.stage}-boss-canvas.png`)), t = readPng(join(capDir, `${b.stage}-boss-terrain.png`));
      const [x0, y0, x1, y1] = b.box, w = x1 - x0, h = y1 - y0, mask = new Uint8Array(w * h);
      img = { width: w, height: h, data: new Uint8Array(w * h * 4) };
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let diff = 0;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const o = ((2 * (y0 + y) + dy) * a.width + 2 * (x0 + x) + dx) * 4;
          if (Math.abs(a.data[o] - t.data[o]) + Math.abs(a.data[o + 1] - t.data[o + 1]) + Math.abs(a.data[o + 2] - t.data[o + 2]) > 30) diff++;
        }
        const s = ((2 * (y0 + y)) * a.width + 2 * (x0 + x)) * 4;
        const [r, g, bb] = [a.data[s], a.data[s + 1], a.data[s + 2]];
        if (diff >= 2 && !isForbiddenMagenta(r, g, bb)) mask[y * w + x] = 1;
        img.data.set([r, g, bb, 255], (y * w + x) * 4);
      }
      for (let pass = 0; pass < 2; pass++) for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (!mask[i] && mask[i - 1] + mask[i + 1] + mask[i - w] + mask[i + w] >= 3) mask[i] = 1;
      }
      for (let i = 0; i < w * h; i++) if (!mask[i]) img.data[i * 4 + 3] = 0;
    } else {
      // C1 has no boss capture: assemble hull + turret + gun from the committed pack like the legacy recon layout.
      const dir = join(REPO_ROOT, 'assets/sprites/c1-boss');
      const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
      const sheet = readPng(join(dir, m.image));
      const by = new Map(m.sprites.map((s) => [s.id, s]));
      img = { width: 200, height: 200, data: new Uint8Array(200 * 200 * 4) };
      for (const [pid, dx, dy] of [['v8b_c1_hull', 0, 0], ['v8b_c1_turret_d00', 0, 2], ['v8b_c1_gun_d00', 0, 2]]) {
        const e = by.get(pid);
        for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
          const s = ((e.y + y) * sheet.width + e.x + x) * 4;
          if (sheet.data[s + 3] >= 128) img.data.set(sheet.data.subarray(s, s + 4), ((100 + dy - e.anchorY + y) * 200 + 100 + dx - e.anchorX + x) * 4);
        }
      }
    }
    img = trimAlpha(img);
    if (b.side) img = rotCcw(img);
    writePng(join(REFS_DIR, `${b.bossId}_ref.png`), img);
    writePng(join(REFS_DIR, `${b.bossId}_ref_api.png`), fitRef(img, 144, 96));
    writePng(join(REFS_DIR, `${b.bossId}_ref_small.png`), fitRef(img, 64, 40));
    console.log(`  ref ${b.bossId} ${img.width}x${img.height}`);
  }
}

/** Target palette: the boss's own in-game colours snapped to units.json (most used first), plus the outline. */
const UNITS_ENTRIES = buildPaletteEntries(UNITS_HEX);
function nearestUnits(r, g, b, pool = UNITS_ENTRIES) {
  const lab = rgbToOklab(r, g, b);
  let best = pool[0], bd = Infinity;
  for (const e of pool) { const d = oklabDistSq(lab, e.lab, 1.1); if (d < bd || (d === bd && e.hex < best.hex)) { bd = d; best = e; } }
  return best;
}
function bossPalette(bossId, n = 22) {
  const ref = readPng(join(REFS_DIR, `${bossId}_ref.png`));
  const counts = new Map();
  for (let i = 0; i < ref.width * ref.height; i++) {
    if (ref.data[i * 4 + 3] < 128) continue;
    const e = nearestUnits(ref.data[i * 4], ref.data[i * 4 + 1], ref.data[i * 4 + 2]);
    counts.set(e.hex, (counts.get(e.hex) ?? 0) + 1);
  }
  const pal = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n).map(([h]) => h);
  if (!pal.includes(OUTLINE)) pal.push(OUTLINE);
  return pal;
}

// ── API (sequential, budget-guarded, job id persisted before polling) ──────────────────────────────────────────────
function laneSpent() {
  if (!existsSync(LEDGER)) return 0;
  let total = 0;
  for (const line of readFileSync(LEDGER, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.usage?.type !== 'generations') throw new Error(`ABORT: non-generation usage on ${e.cacheKey}: ${JSON.stringify(e.usage)}`);
    total += Number(e.usage.generations ?? 0);
  }
  return total;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function loadApi() {
  const { registerHooks } = await import('node:module');
  const target = new URL('./pixellab.mjs', import.meta.url).href;
  registerHooks({
    load(url, context, nextLoad) {
      const r = nextLoad(url, context);
      if (url !== target) return r;
      return { ...r, source: `${String(r.source)}\nexport { apiFetch as __w3aApiFetch, pollBackgroundJob as __w3aPollBackgroundJob };\n` };
    },
  });
  return import('./pixellab.mjs');
}
async function recoverJob(api, j, jobId) {
  console.log(`    -> polling background job ${jobId} for ${j.cacheKey}`);
  const res = await api.__w3aPollBackgroundJob(jobId, { intervalMs: 4000, timeoutMs: 25 * 60 * 1000 });
  const dir = join(RAW_DIR, j.cacheKey);
  const usage = res.usage ? [res.usage] : [];
  for (const u of usage) {
    appendFileSync(LEDGER, `${JSON.stringify({ ts: new Date().toISOString(), cacheKey: j.cacheKey, endpoint: '/generate-image-v2:job', usage: u })}\n`);
    if (u.type !== 'generations') throw new Error(`ABORT: usage type ${u.type} on ${j.cacheKey}`);
  }
  const images = res.last_response?.images ?? (res.last_response?.image ? [res.last_response.image] : null);
  if (!Array.isArray(images)) throw new Error(`ABORT: unexpected job response on ${j.cacheKey}`);
  const files = [];
  for (let i = 0; i < images.length; i++) {
    const item = images[i];
    const p = join(dir, `raw_${i}.png`);
    const b64 = typeof item === 'string' ? (item.startsWith('http') ? null : item) : item?.base64;
    const url = typeof item === 'string' ? (item.startsWith('http') ? item : null) : item?.url;
    if (b64) writeFileSync(p, Buffer.from(b64.includes(',') ? b64.split(',').pop() : b64, 'base64'));
    else if (url) {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`download failed (${r.status}) for ${j.cacheKey}#${i}`);
      writeFileSync(p, Buffer.from(await r.arrayBuffer()));
    } else continue;
    files.push(`raw_${i}.png`);
  }
  const meta = { cacheKey: j.cacheKey, endpoint: '/generate-image-v2', createdAt: new Date().toISOString(), usage, files, jobId };
  writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
  return meta;
}
async function runGenerate(keys) {
  const api = await loadApi();
  const selected = keys.length ? JOBS.filter((j) => keys.includes(j.cacheKey) || keys.includes(j.bossId)) : JOBS;
  mkdirSync(RAW_DIR, { recursive: true });
  const bal0 = await api.getBalance();
  if (bal0.credits?.usd !== USD_LOCK) throw new Error(`ABORT: USD credit is ${JSON.stringify(bal0.credits)} (expected ${USD_LOCK})`);
  console.log(`[w3a] start lane ${laneSpent()}/${LANE_CAP} sub ${bal0.subscription?.generations} usd ${bal0.credits?.usd}`);
  for (const j of selected) {
    const dir = join(RAW_DIR, j.cacheKey);
    if (existsSync(join(dir, 'meta.json'))) { console.log(`  [cache] ${j.cacheKey} -> ${contactSheet(j)}`); continue; }
    let meta;
    if (existsSync(join(dir, 'job.json'))) {
      meta = await recoverJob(api, j, JSON.parse(readFileSync(join(dir, 'job.json'), 'utf8')).jobId);
    } else {
      for (let attempt = 0; attempt <= 4; attempt++) {
        const spent = laneSpent();
        if (spent + EST_COST > LANE_CAP) throw new Error(`ABORT: lane cap (${spent} + ${EST_COST} > ${LANE_CAP}) before ${j.cacheKey}`);
        const bal = await api.getBalance();
        const left = Number(bal.subscription?.generations ?? 0);
        if (!(left >= EST_COST + MIN_LEFT)) throw new Error(`ABORT: subscription ${left} < ${EST_COST} + ${MIN_LEFT} before ${j.cacheKey}`);
        if (bal.credits?.usd !== USD_LOCK) throw new Error(`ABORT: USD credit changed (${JSON.stringify(bal.credits)})`);
        const refPath = join(REFS_DIR, `${j.bossId}_ref_${j.refKind}.png`);
        const ref = readPng(refPath);
        const body = {
          description: j.description,
          image_size: { width: j.size[0], height: j.size[1] },
          no_background: true,
          target_palette: { colors: bossPalette(j.bossId), max_colors: 16 },
          ...(j.ref ? { reference_images: [{ image: api.pngFileToApiImage(refPath), size: { width: ref.width, height: ref.height }, usage_description: 'the exact boss war machine to depict: copy its silhouette, layout, parts and colours, shrunk into a tiny recon portrait' }] } : {}),
          ...(j.style ? { style_image: { image: api.pngFileToApiImage(refPath), size: { width: ref.width, height: ref.height } }, style_options: { color_palette: false, outline: true, detail: false, shading: true } } : {}),
          seed: j.seed,
        };
        console.log(`  [gen] ${j.cacheKey} | lane ${spent}/${LANE_CAP} | sub ${left.toFixed(1)} | attempt ${attempt + 1}`);
        try {
          mkdirSync(dir, { recursive: true });
          writeFileSync(join(dir, 'request.json'), JSON.stringify({ endpoint: '/generate-image-v2', body: { ...body, reference_images: j.ref ? '[ref omitted]' : undefined, style_image: j.style ? '[ref omitted]' : undefined } }, null, 2));
          const initial = await api.__w3aApiFetch('/generate-image-v2', { method: 'POST', body });
          if (initial?.usage) {
            appendFileSync(LEDGER, `${JSON.stringify({ ts: new Date().toISOString(), cacheKey: j.cacheKey, endpoint: '/generate-image-v2', usage: initial.usage })}\n`);
            if (initial.usage.type !== 'generations') throw new Error(`ABORT: usage type ${initial.usage.type} on ${j.cacheKey}`);
          }
          if (!initial?.background_job_id) throw new Error(`ABORT: no background_job_id for ${j.cacheKey}`);
          writeFileSync(join(dir, 'job.json'), JSON.stringify({ jobId: initial.background_job_id, postedAt: new Date().toISOString() }, null, 2));
          meta = await recoverJob(api, j, initial.background_job_id);
          break;
        } catch (err) {
          const status = err?.status ?? 0;
          const retryable = !existsSync(join(dir, 'job.json')) && (status === 429 || (status >= 500 && status < 600));
          if (!retryable || attempt === 4) throw err;
          const ms = 4000 * 2 ** attempt;
          console.log(`    -> HTTP ${status}, retry ${attempt + 1}/4 in ${ms} ms`);
          await sleep(ms);
        }
      }
    }
    for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`ABORT: usage type ${u.type} on ${j.cacheKey}`);
    console.log(`    -> ${meta.files.length} candidates, usage ${JSON.stringify(meta.usage)} | lane ${laneSpent()}/${LANE_CAP} -> ${contactSheet(j)}`);
  }
  const bal1 = await api.getBalance();
  console.log(`[w3a] done lane ${laneSpent()}/${LANE_CAP} sub ${bal1.subscription?.generations} usd ${bal1.credits?.usd}`);
  if (bal1.credits?.usd !== USD_LOCK) throw new Error(`ABORT: USD credit changed (${JSON.stringify(bal1.credits)})`);
}

// ── Cleaning (raw candidate -> committed 1× source) ────────────────────────────────────────────────────────────────
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const N8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
/** Indexed { w, h, c[] } with hex or null. */
function toIx(img) {
  const c = new Array(img.width * img.height).fill(null);
  for (let i = 0; i < c.length; i++) if (img.data[i * 4 + 3] >= 128) c[i] = hex(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]);
  return { w: img.width, h: img.height, c };
}
function fromIx(ix) {
  const data = new Uint8Array(ix.w * ix.h * 4);
  ix.c.forEach((h, i) => { if (h) data.set([...rgbOf(h), 255], i * 4); });
  return { width: ix.w, height: ix.h, data };
}
const at = (ix, x, y) => (x < 0 || y < 0 || x >= ix.w || y >= ix.h ? null : ix.c[y * ix.w + x]);
function dropSpecks(ix, min) {
  const seen = new Uint8Array(ix.c.length);
  for (let i = 0; i < ix.c.length; i++) {
    if (!ix.c[i] || seen[i]) continue;
    const comp = [i];
    seen[i] = 1;
    for (let k = 0; k < comp.length; k++) {
      const x = comp[k] % ix.w, y = Math.floor(comp[k] / ix.w);
      for (const [dx, dy] of N8) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= ix.w || Y >= ix.h) continue;
        const j = Y * ix.w + X;
        if (ix.c[j] && !seen[j]) { seen[j] = 1; comp.push(j); }
      }
    }
    if (comp.length < min) for (const j of comp) ix.c[j] = null;
  }
}
function snapAndCap(ix, palette, maxColors, { gold = false } = {}) {
  const pool = buildPaletteEntries(palette);
  const cache = new Map();
  ix.c = ix.c.map((h) => {
    if (!h) return null;
    if (!cache.has(h)) cache.set(h, nearestUnits(...rgbOf(h), pool).hex);
    return cache.get(h);
  });
  const free = (h) => FRAME6.has(h); // frame colours never count against the S7–S10 cap
  for (;;) {
    const count = new Map();
    for (const h of ix.c) if (h) count.set(h, (count.get(h) ?? 0) + 1);
    const charged = [...count].filter(([h]) => !(gold && free(h)));
    if (charged.length <= maxColors) return;
    const [rare] = charged.sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1))[0];
    const others = buildPaletteEntries([...count.keys()].filter((h) => h !== rare));
    const to = nearestUnits(...rgbOf(rare), others).hex;
    ix.c = ix.c.map((h) => (h === rare ? to : h));
  }
}
/** Orphans as seen inside the composed dossier (transparent neighbours become the 1 px OUTLINE ring). */
function cleanArtOrphans(ix) {
  for (let pass = 0; pass < 30; pass++) {
    let changed = 0;
    const next = ix.c.slice();
    for (let y = 0; y < ix.h; y++) for (let x = 0; x < ix.w; x++) {
      const h = at(ix, x, y);
      if (!h) continue;
      const votes = new Map();
      let same = false;
      for (const [dx, dy] of N4) {
        const q = at(ix, x + dx, y + dy) ?? OUTLINE;
        if (q === h) { same = true; break; }
        votes.set(q, (votes.get(q) ?? 0) + 1);
      }
      if (same) continue;
      const [best] = [...votes].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
      // A lone spur whose neighbours are mostly ring is dropped; otherwise it joins its dominant neighbour.
      const outside = N4.filter(([dx, dy]) => !at(ix, x + dx, y + dy)).length;
      next[y * ix.w + x] = outside >= 3 ? null : best;
      changed++;
    }
    ix.c = next;
    if (!changed) return;
  }
}
/** Merge 4-connected same-colour islands of <= maxArea px into their dominant neighbour colour. */
function absorbTiny(ix, maxArea) {
  const seen = new Uint8Array(ix.c.length);
  let changed = 0;
  for (let i = 0; i < ix.c.length; i++) {
    if (!ix.c[i] || seen[i]) continue;
    const comp = [i];
    seen[i] = 1;
    const votes = new Map();
    for (let k = 0; k < comp.length; k++) {
      const x = comp[k] % ix.w, y = Math.floor(comp[k] / ix.w);
      for (const [dx, dy] of N4) {
        const X = x + dx, Y = y + dy;
        const q = at(ix, X, Y);
        if (q === ix.c[i]) { const j = Y * ix.w + X; if (!seen[j]) { seen[j] = 1; comp.push(j); } } else if (q) votes.set(q, (votes.get(q) ?? 0) + 1);
      }
    }
    if (comp.length > maxArea || !votes.size) continue;
    const [best] = [...votes].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    for (const j of comp) ix.c[j] = best;
    changed++;
  }
  return changed;
}
/** Trim to the opaque bbox; a result that overflows the 50×30 art box is centre-cropped to it (still native 1×). */
function trimIx(ix) {
  let x0 = ix.w, y0 = ix.h, x1 = -1, y1 = -1;
  for (let y = 0; y < ix.h; y++) for (let x = 0; x < ix.w; x++) if (at(ix, x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 - x0 + 1 > DOSSIER_ART_W) { x0 += (x1 - x0 + 1 - DOSSIER_ART_W) >> 1; x1 = x0 + DOSSIER_ART_W - 1; }
  if (y1 - y0 + 1 > DOSSIER_ART_H) { y0 += (y1 - y0 + 1 - DOSSIER_ART_H) >> 1; y1 = y0 + DOSSIER_ART_H - 1; }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, c = new Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) c[y * w + x] = at(ix, x0 + x, y0 + y);
  return { w, h, c };
}
/** Deterministic raw-candidate clean-up into a committed 1× source (+ the framed dossier it produces). */
export function cleanCandidate(bossId, raw, { tinyArea = 2 } = {}) {
  const b = bossById.get(bossId);
  let ix = toIx(raw);
  dropSpecks(ix, 6);
  ix = trimIx(ix);
  const pal = existsSync(join(REFS_DIR, `${bossId}_ref.png`)) ? bossPalette(bossId, 26) : UNITS_HEX;
  snapAndCap(ix, pal, b.maxColors, { gold: b.maxColors <= 10 });
  cleanArtOrphans(ix);
  if (tinyArea) { absorbTiny(ix, tinyArea); cleanArtOrphans(ix); }
  dropSpecks(ix, 6);
  // Orphan clean-up can pull in the ring colour; re-cap only when that pushes the source over its colour budget.
  const gold = b.maxColors <= 10;
  const charged = () => new Set(ix.c.filter((h) => h && !(gold && FRAME6.has(h)))).size;
  for (let pass = 0; pass < 4 && charged() > b.maxColors; pass++) {
    snapAndCap(ix, pal, b.maxColors, { gold });
    cleanArtOrphans(ix);
    dropSpecks(ix, 6);
  }
  const art = fromIx(trimIx(ix));
  return { art, framed: composePlDossierSource(art) };
}

export function auditSource(bossId, img) {
  const b = bossById.get(bossId);
  const issues = [];
  if (img.width > DOSSIER_ART_W || img.height > DOSSIER_ART_H) issues.push(`size ${img.width}x${img.height} > ${DOSSIER_ART_W}x${DOSSIER_ART_H}`);
  const colors = new Set();
  let semi = 0, opaque = 0, gold = 0;
  for (let i = 0; i < img.width * img.height; i++) {
    const a = img.data[i * 4 + 3];
    if (a === 0) continue;
    if (a !== 255) semi++;
    opaque++;
    const h = hex(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]);
    colors.add(h);
    if (GOLD.has(h)) gold++;
  }
  if (semi) issues.push(`semiAlpha=${semi}`);
  for (const h of colors) if (!UNITS_SET.has(h)) issues.push(`colour ${h} not in units.json`);
  const charged = b.maxColors <= 10 ? [...colors].filter((h) => !FRAME6.has(h)).length : colors.size;
  if (charged > b.maxColors) issues.push(`colours ${charged} > ${b.maxColors}`);
  // Orphans inside the 1 px ring context.
  const ix = toIx(img);
  let orphans = 0;
  for (let y = 0; y < ix.h; y++) for (let x = 0; x < ix.w; x++) {
    const h = at(ix, x, y);
    if (h && !N4.some(([dx, dy]) => (at(ix, x + dx, y + dy) ?? OUTLINE) === h)) orphans++;
  }
  if (orphans) issues.push(`orphans=${orphans}`);
  return { issues, colors: colors.size, charged, opaque, goldFrac: opaque ? gold / opaque : 0 };
}

// ── Contact sheets ─────────────────────────────────────────────────────────────────────────────────────────────────
function fill(img, x0, y0, w, h, rgb) {
  for (let y = Math.max(0, y0); y < Math.min(img.height, y0 + h); y++) for (let x = Math.max(0, x0); x < Math.min(img.width, x0 + w); x++) img.data.set([...rgb, 255], (y * img.width + x) * 4);
}
function blitK(dst, src, ox, oy, k) {
  for (let y = 0; y < src.height * k; y++) for (let x = 0; x < src.width * k; x++) {
    const s = (Math.floor(y / k) * src.width + Math.floor(x / k)) * 4;
    if (src.data[s + 3] < 128) continue;
    const X = ox + x, Y = oy + y;
    if (X >= 0 && Y >= 0 && X < dst.width && Y < dst.height) dst.data.set([src.data[s], src.data[s + 1], src.data[s + 2], 255], (Y * dst.width + X) * 4);
  }
}
const FONT = {
  0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'], 2: ['111', '001', '111', '100', '111'],
  3: ['111', '001', '111', '001', '111'], 4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'],
  6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '010', '010', '010'], 8: ['111', '101', '111', '101', '111'],
  9: ['111', '101', '111', '001', '111'],
};
function label(img, text, x, y, k = 2, rgb = [255, 255, 255]) {
  let cx = x;
  for (const ch of String(text)) {
    const g = FONT[ch];
    if (g) for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (g[r][c] === '1') fill(img, cx + c * k, y + r * k, k, k, rgb);
    cx += 4 * k;
  }
}
function frameFor(bossId, src) {
  // Same frame as both builders (classic brackets gold, core crimson).
  const spec = BOSS_DOSSIER_SPECS.find((s) => s.bossId === bossId);
  const img = { width: src.width, height: src.height, data: src.data.slice() };
  const put = (x, y, h) => img.data.set([...rgbOf(h), 255], (y * img.width + x) * 4);
  const W = img.width, H = img.height, ret = spec.campaign === 'classic' ? '#f0c020' : '#e2483a';
  for (let x = 0; x < W; x++) { put(x, 0, OUTLINE); put(x, H - 1, OUTLINE); }
  for (let y = 0; y < H; y++) { put(0, y, OUTLINE); put(W - 1, y, OUTLINE); }
  for (let x = 1; x < W - 1; x++) { put(x, 1, '#38445a'); put(x, H - 2, '#1a2030'); }
  for (let y = 1; y < H - 1; y++) { put(1, y, '#38445a'); put(W - 2, y, '#1a2030'); }
  for (const pts of [[[3, 3], [4, 3], [5, 3], [6, 3], [3, 4], [3, 5]], [[W - 4, 3], [W - 5, 3], [W - 6, 3], [W - 7, 3], [W - 4, 4], [W - 4, 5]],
    [[3, H - 4], [4, H - 4], [5, H - 4], [6, H - 4], [3, H - 5], [3, H - 6]], [[W - 4, H - 4], [W - 5, H - 4], [W - 6, H - 4], [W - 7, H - 4], [W - 4, H - 5], [W - 4, H - 6]]]) {
    for (const [x, y] of pts) put(x, y, ret);
  }
  return img;
}
function contactSheet(j) {
  const metaPath = join(RAW_DIR, j.cacheKey, 'meta.json');
  if (!existsSync(metaPath)) return null;
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const files = meta.files.map((f) => join(RAW_DIR, j.cacheKey, f.split('/').pop()));
  const K = 4, cw = 64 * K + 8, ch = 14 + GEN_H * K + 4 + 40 * K + 6;
  const cols = Math.min(files.length, 5), rows = Math.ceil(files.length / cols);
  const out = { width: cols * cw, height: rows * ch, data: new Uint8Array(cols * cw * rows * ch * 4) };
  fill(out, 0, 0, out.width, out.height, [40, 40, 52]);
  files.forEach((f, i) => {
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
    label(out, i, x + 3, y + 2);
    const raw = readPng(f);
    fill(out, x + 4, y + 14, raw.width * K, raw.height * K, [17, 21, 30]);
    blitK(out, raw, x + 4, y + 14, K);
    try {
      const { framed } = cleanCandidate(j.bossId, raw);
      blitK(out, frameFor(j.bossId, framed), x + 4, y + 18 + GEN_H * K, K);
    } catch (err) {
      label(out, 0, x + 40, y + 18 + GEN_H * K, 4, [255, 60, 60]);
    }
  });
  mkdirSync(SHEETS_DIR, { recursive: true });
  const p = join(SHEETS_DIR, `${j.cacheKey}_4x.png`);
  writePng(p, out);
  return p;
}

// ── Curate / build / check / preview ───────────────────────────────────────────────────────────────────────────────
function curate(ids) {
  mkdirSync(BOSS_PL_SRC_DIR, { recursive: true });
  for (const [bossId, pick] of Object.entries(CURATED)) {
    if (ids.length && !ids.includes(bossId)) continue;
    const raw = readPng(join(RAW_DIR, pick.key, `raw_${pick.index}.png`));
    const { art, framed } = cleanCandidate(bossId, raw, pick);
    const a = auditSource(bossId, art);
    if (a.issues.length) throw new Error(`${bossId}: ${a.issues.join('; ')}`);
    writeFileSync(join(BOSS_PL_SRC_DIR, `${bossId}.png`), encodePng(art));
    const frag = measureFragmentation(frameFor(bossId, framed), { maxArea: 3 });
    console.log(`  curated ${bossId} <- ${pick.key}#${pick.index}: ${art.width}x${art.height} colours=${a.colors} gold=${(a.goldFrac * 100).toFixed(1)}% tinyComp=${frag.tinyCompFrac.toFixed(3)} tinyPx=${frag.tinyPxFrac.toFixed(3)}`);
  }
}
function validateSources() {
  const files = existsSync(BOSS_PL_SRC_DIR) ? readdirSync(BOSS_PL_SRC_DIR).filter((f) => f.endsWith('.png')).sort() : [];
  const expected = BOSSES.map((b) => `${b.bossId}.png`).sort();
  if (JSON.stringify(files) !== JSON.stringify(expected)) throw new Error(`pl_sources mismatch: have [${files.join(', ')}]`);
  for (const b of BOSSES) {
    const a = auditSource(b.bossId, decodePng(readFileSync(join(BOSS_PL_SRC_DIR, `${b.bossId}.png`))));
    if (a.issues.length) throw new Error(`pl_sources/${b.bossId}.png: ${a.issues.join('; ')}`);
  }
  console.log(`[w3a] ${files.length} pl_sources validated (binary alpha, units.json, colour caps, zero ring orphans)`);
}
function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: REPO_ROOT, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} exited ${r.status}`);
}
function build({ check }) {
  validateSources();
  run(process.execPath, ['tools/uiart/build_r2_presentation.mjs', '--only=bosses', ...(check ? ['--check'] : [])]);
  run(process.execPath, ['tools/spritegen/buildCoreBossDossiers7to10.ts', ...(check ? ['--check'] : [])]);
  console.log(check ? '[w3a] --check OK: 20 dossiers + manifest byte-for-byte' : '[w3a] built 20 dossiers + manifest');
}
function preview() {
  const dir = join(RAW_DIR, 'preview');
  mkdirSync(dir, { recursive: true });
  const K = 4, cw = 64 * K * 2 + 12, ch = 40 * K + 8, cols = 2, rows = 10;
  const out = { width: cols * cw + 8, height: rows * ch + 8, data: new Uint8Array((cols * cw + 8) * (rows * ch + 8) * 4) };
  fill(out, 0, 0, out.width, out.height, [40, 40, 52]);
  BOSS_DOSSIER_SPECS.forEach((s, i) => {
    const rel = `assets/ui/bosses/dossier_${s.bossId}.png`;
    const before = decodePng(execFileSync('git', ['show', `e6d6900b:${rel}`], { cwd: REPO_ROOT }));
    const after = readPng(join(REPO_ROOT, rel));
    const x = 4 + (i % cols) * cw, y = 4 + Math.floor(i / cols) * ch;
    blitK(out, before, x, y, K);
    blitK(out, after, x + 64 * K + 4, y, K);
  });
  writePng(join(dir, 'before_after_4x.png'), out);
  const k6 = { width: 5 * (64 * 6 + 6), height: 4 * (40 * 6 + 6), data: null };
  k6.data = new Uint8Array(k6.width * k6.height * 4);
  fill(k6, 0, 0, k6.width, k6.height, [40, 40, 52]);
  BOSS_DOSSIER_SPECS.forEach((s, i) => blitK(k6, readPng(join(REPO_ROOT, `assets/ui/bosses/dossier_${s.bossId}.png`)), (i % 5) * (64 * 6 + 6), Math.floor(i / 5) * (40 * 6 + 6), 6));
  writePng(join(dir, 'after_6x.png'), k6);
  console.log(`[w3a] preview -> ${dir}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const rest = args.filter((a) => !a.startsWith('--'));
  if (args.includes('--refs')) buildRefs();
  else if (args.includes('--generate')) await runGenerate(rest);
  else if (args.includes('--sheets')) for (const j of JOBS.filter((q) => !rest.length || rest.includes(q.cacheKey) || rest.includes(q.bossId))) console.log(contactSheet(j));
  else if (args.includes('--curate')) curate(rest);
  else if (args.includes('--preview')) preview();
  else if (args.includes('--dry')) for (const j of JOBS) console.log(`${j.cacheKey} seed ${j.seed} | ${j.description.length} chars`);
  else build({ check: args.includes('--check') });
}
