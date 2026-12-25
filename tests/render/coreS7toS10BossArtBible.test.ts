// Art-bible + asset-hash + Wave 2A living-rig + dossier QA gate for Core Sectors 7–10 NB3 boss packs:
//   - core-s7-boss  (`boss_s7_magma_behemoth`    — S-7 OBSIDIAN OUROBOROS)
//   - core-s8-boss  (`boss_s8_storm_kraken`      — S-8 TEMPEST MAW)
//   - core-s9-boss  (`boss_s9_aegis_monolith`    — S-9 THE GATEKEEPER)
//   - core-s10-boss (`boss_s10_crimson_sovereign` — S-10 CRIMSON SOVEREIGN)

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import type { BossId } from '@content/types';
import {
  BOSS_S7_VISUAL_SPEC,
  BOSS_S8_VISUAL_SPEC,
  BOSS_S9_VISUAL_SPEC,
  BOSS_S10_VISUAL_SPEC,
  getBossVisualSpec,
  type BossOverlaySprite,
  type BossOverlayState,
  type BossVisualSpec,
} from '@render/bossVisuals';
import { S7_FRACTURE_SLOPE } from '@render/bossVisualsCore/s7MagmaBehemoth';
import { S8_FRACTURE_SLOPE } from '@render/bossVisualsCore/s8StormKraken';
import { S9_FRACTURE_SLOPE } from '@render/bossVisualsCore/s9AegisMonolith';
import { S10_FRACTURE_SLOPE, v8S10Overlay } from '@render/bossVisualsCore/s10CrimsonSovereign';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { resolveV8Mapping } from '@render/sprites/v8Packs';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const UNITS = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/units.json'), 'utf8')) as Record<string, unknown>;
const OUTLINE = (UNITS.shared as { outline: string }).outline.toLowerCase();
const ALLOWED = new Set<string>([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v as string[]) ALLOWED.add(c.toLowerCase());
}

const rampSet = (names: readonly string[]): Set<string> => {
  const s = new Set<string>();
  for (const n of names) for (const c of UNITS[n] as string[]) s.add(c.toLowerCase());
  return s;
};

const AUDIT_PATHS: readonly (readonly [string, ColorMatrix | null])[] = [
  ['raw', null],
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX],
];

interface Entry {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  anchorX: number;
  anchorY: number;
  layer: string;
  pixelScale: number;
  silhouette: boolean;
  tags: string[];
}
interface Manifest {
  version: number;
  generator: string;
  image: string;
  imageSha256: string;
  dirSets: { base: string; count: 8 | 9 | 16; replaces: string }[];
  sprites: Entry[];
}

interface BossPackCase {
  readonly stage: 7 | 8 | 9 | 10;
  readonly dir: string;
  readonly prefix: string;
  readonly bossId: BossId;
  readonly canonicalName: string;
  readonly spec: BossVisualSpec;
  readonly manifestSha: string;
  readonly imageSha: string;
  readonly minSpriteCount: number;
  readonly maxSheetHeight?: number;
  readonly requiredRuntimeSprites?: readonly string[];
  readonly forbiddenLegacySprites?: readonly string[];
  readonly primaryHullSpriteId: string;
  readonly dmgPrefix: string;
  readonly fractureSlope: number;
  readonly minHullOpaquePx: number;
  readonly liveWreckPairs: readonly (readonly [string, string])[];
  readonly expectedDirSets: readonly { readonly base: string; readonly count: 8 | 9 | 16; readonly replaces: string }[];
  readonly requiredOverlayFamilies: readonly string[];
}

const CASES: readonly BossPackCase[] = [
  {
    stage: 7,
    dir: 'core-s7-boss',
    prefix: 'v8b_s7_',
    bossId: 'boss_s7_magma_behemoth',
    canonicalName: 'S-7 OBSIDIAN OUROBOROS',
    spec: BOSS_S7_VISUAL_SPEC,
    manifestSha: '10acdca92a9d84b06db1dec99735a4256118209750ced7217e8f351b8aaaa6e7',
    imageSha: 'b0fa49d3c6b4d91c6d11e3a4b87338647a97fdefe075a775423427f8d4a37937',
    minSpriteCount: 120,
    maxSheetHeight: 400,
    requiredRuntimeSprites: [
      'v8b_s7_wyrm_head_closed', 'v8b_s7_wyrm_head_maw', 'v8b_s7_wyrm_head_wreck',
      'v8b_s7_wyrm_head_dmg_1', 'v8b_s7_wyrm_head_dmg_2', 'v8b_s7_wyrm_head_dmg_3',
      'v8b_s7_tail_stinger', 'v8b_s7_tail_stinger_wreck',
      'v8b_s7_lava_breach_0', 'v8b_s7_lava_breach_1', 'v8b_s7_lava_breach_2', 'v8b_s7_lava_breach_3',
      'v8b_s7_fire_0', 'v8b_s7_fire_1', 'v8b_s7_fire_2', 'v8b_s7_fire_3', 'v8b_s7_fire_4', 'v8b_s7_fire_5',
      'v8b_s7_blaze_0', 'v8b_s7_blaze_1', 'v8b_s7_blaze_2', 'v8b_s7_blaze_3',
      'v8b_s7_fissure_0', 'v8b_s7_fissure_1', 'v8b_s7_fissure_2',
      'v8b_s7_heat', 'v8b_s7_ember', 'v8b_s7_glow_amber', 'v8b_s7_glow_red',
      'v8b_s7_lamp_off', 'v8b_s7_lamp_amber_on', 'v8b_s7_lamp_red_on',
    ],
    forbiddenLegacySprites: [
      'v8b_s7_hull', 'v8b_s7_wreck', 'v8b_s7_shadow', 'v8b_s7_dmg_1', 'v8b_s7_dmg_2', 'v8b_s7_dmg_3',
      'v8b_s7_core_locked', 'v8b_s7_core_bay', 'v8b_s7_core_exposed', 'v8b_s7_shutter_l', 'v8b_s7_shutter_r',
      'v8b_s7_kiln_l', 'v8b_s7_kiln_r', 'v8b_s7_tread_0', 'v8b_s7_pour_0', 'v8b_s7_tfl_d00', 'v8b_s7_tfr_d00',
    ],
    primaryHullSpriteId: 'v8b_s7_wyrm_head_closed',
    dmgPrefix: 'v8b_s7_wyrm_head_dmg_',
    fractureSlope: S7_FRACTURE_SLOPE,
    minHullOpaquePx: 3_000,
    liveWreckPairs: [
      ['v8b_s7_wyrm_head_closed', 'v8b_s7_wyrm_head_wreck'],
      ['v8b_s7_seg_armor_d08', 'v8b_s7_seg_wreck_d08'],
      ['v8b_s7_tail_stinger', 'v8b_s7_tail_stinger_wreck'],
    ],
    expectedDirSets: [
      { base: 'v8b_s7_seg_armor', count: 16, replaces: 'v8b_s7_seg_armor' },
      { base: 'v8b_s7_seg_vent_warn', count: 16, replaces: 'v8b_s7_seg_vent_warn' },
      { base: 'v8b_s7_seg_vent_open', count: 16, replaces: 'v8b_s7_seg_vent_open' },
      { base: 'v8b_s7_seg_wreck', count: 16, replaces: 'v8b_s7_seg_wreck' },
    ],
    requiredOverlayFamilies: [
      'v8b_s7_wyrm_head_maw', 'v8b_s7_wyrm_head_wreck',
      'v8b_s7_seg_armor_d08', 'v8b_s7_seg_vent_warn_d08', 'v8b_s7_seg_vent_open_d08', 'v8b_s7_seg_wreck_d08',
      'v8b_s7_tail_stinger', 'v8b_s7_tail_stinger_wreck', 'v8b_s7_lava_breach',
      'v8b_s7_ash', 'v8b_s7_smoke', 'v8b_s7_soot', 'v8b_s7_bigsoot', 'v8b_s7_scorch', 'v8b_s7_debris', 'v8b_s7_spark',
    ],
  },
  {
    stage: 8,
    dir: 'core-s8-boss',
    prefix: 'v8b_s8_',
    bossId: 'boss_s8_storm_kraken',
    canonicalName: 'S-8 TEMPEST MAW',
    spec: BOSS_S8_VISUAL_SPEC,
    manifestSha: 'f71caba035a2f9f0092ebd8f8aae07e819bd06e3058cd640d5cdb5268d9904f3',
    imageSha: '8dc9dee0274f48ca97ab3376d4dceefe73e32d3389fdacd958451e76e53fa714',
    minSpriteCount: 80,
    primaryHullSpriteId: 'v8b_s8_kraken_mantle',
    dmgPrefix: 'v8b_s8_dmg_',
    fractureSlope: S8_FRACTURE_SLOPE,
    minHullOpaquePx: 7_000,
    liveWreckPairs: [
      ['v8b_s8_kraken_mantle', 'v8b_s8_wreck'],
      ['v8b_s8_claw_lasher', 'v8b_s8_stump_wreck'],
    ],
    expectedDirSets: [
      { base: 'v8b_s8_tentacle_link', count: 16, replaces: 'v8b_s8_tentacle_link' },
    ],
    requiredOverlayFamilies: [
      'v8b_s8_tentacle_link_d08', 'v8b_s8_tentacle_knuckle',
      'v8b_s8_claw_lasher', 'v8b_s8_claw_grappler_open', 'v8b_s8_claw_grappler_closed', 'v8b_s8_claw_siphon',
      'v8b_s8_stump_wreck', 'v8b_s8_tesla_crown', 'v8b_s8_storm_arc', 'v8b_s8_sonar_ring', 'v8b_s8_surge_foam',
      'v8b_s8_smoke', 'v8b_s8_soot', 'v8b_s8_bigsoot', 'v8b_s8_debris', 'v8b_s8_spark',
      'v8b_s8_piece_mantle_l', 'v8b_s8_piece_mantle_r', 'v8b_s8_piece_crown',
    ],
  },
  {
    stage: 9,
    dir: 'core-s9-boss',
    prefix: 'v8b_s9_',
    bossId: 'boss_s9_aegis_monolith',
    canonicalName: 'S-9 THE GATEKEEPER',
    spec: BOSS_S9_VISUAL_SPEC,
    manifestSha: '717cf9d5bbf01a41b48caf77965d07d972a8e2cebe40c641a4770f7ea6214733',
    imageSha: 'fa394608c20b84af9fe6a561c4287beabbfb10b02a1ec019d020c68deac61122',
    minSpriteCount: 70,
    primaryHullSpriteId: 'v8b_s9_reactor_vault',
    dmgPrefix: 'v8b_s9_dmg_',
    fractureSlope: S9_FRACTURE_SLOPE,
    minHullOpaquePx: 7_000,
    liveWreckPairs: [
      ['v8b_s9_reactor_vault', 'v8b_s9_wreck'],
      ['v8b_s9_rail_carriage', 'v8b_s9_rail_carriage_wreck'],
      ['v8b_s9_portcullis_leaf_closed', 'v8b_s9_portcullis_leaf_wreck'],
    ],
    expectedDirSets: [],
    requiredOverlayFamilies: [
      'v8b_s9_piston_core', 'v8b_s9_rail_carriage', 'v8b_s9_rail_carriage_wreck', 'v8b_s9_rail_carriage_dmg',
      'v8b_s9_portcullis_leaf_closed', 'v8b_s9_portcullis_leaf_open', 'v8b_s9_portcullis_leaf_wreck',
      'v8b_s9_spotlight_live', 'v8b_s9_spotlight_wreck', 'v8b_s9_rail_spark',
      'v8b_s9_smoke', 'v8b_s9_soot', 'v8b_s9_bigsoot', 'v8b_s9_scorch', 'v8b_s9_debris', 'v8b_s9_spark',
      'v8b_s9_piece_bastion_l', 'v8b_s9_piece_bastion_r', 'v8b_s9_piece_portcullis',
    ],
  },
  {
    stage: 10,
    dir: 'core-s10-boss',
    prefix: 'v8b_s10_',
    bossId: 'boss_s10_crimson_sovereign',
    canonicalName: 'S-10 CRIMSON SOVEREIGN',
    spec: BOSS_S10_VISUAL_SPEC,
    manifestSha: '2a5a83ab1ac9671bd889fbc19c5a35aa10f67bc602d664b3b4df88d3634b090b',
    imageSha: 'bfd3e40f118c871b8583c15ae629209434805def0dfeb664d15c444978df89ba',
    minSpriteCount: 130,
    primaryHullSpriteId: 'v8b_s10_dread_mid',
    dmgPrefix: 'v8b_s10_dmg_',
    fractureSlope: S10_FRACTURE_SLOPE,
    minHullOpaquePx: 35_000,
    liveWreckPairs: [
      ['v8b_s10_dread_mid', 'v8b_s10_dread_wreck'],
      ['v8b_s10_aegis_core_shell_0', 'v8b_s10_aegis_core_wreck'],
      ['v8b_s10_ace_d04', 'v8b_s10_ace_wreck'],
    ],
    expectedDirSets: [
      { base: 'v8b_s10_broadside_turret', count: 16, replaces: 'v8b_s10_broadside_turret_live' },
      { base: 'v8b_s10_ace', count: 8, replaces: 'v8b_s10_ace_live' },
    ],
    requiredOverlayFamilies: [
      'v8b_s10_dread_stern', 'v8b_s10_dread_mid', 'v8b_s10_dread_bow',
      'v8b_s10_thruster', 'v8b_s10_afterburner', 'v8b_s10_trail', 'v8b_s10_cloud', 'v8b_s10_overdrive_veins',
      'v8b_s10_broadside_turret_d08', 'v8b_s10_dmg',
      'v8b_s10_aegis_core_shell', 'v8b_s10_prism_sat', 'v8b_s10_piece_shell',
      'v8b_s10_ace_d04', 'v8b_s10_ace_slash', 'v8b_s10_ace_wreck',
      'v8b_s10_piece_crown', 'v8b_s10_bigsoot', 'v8b_s10_scorch', 'v8b_s10_debris', 'v8b_s10_spark',
    ],
  },
];

const LOCKED_S10_NON_CORE_PARTS: readonly string[] = [
  'boss_s10_ace_fin_l',
  'boss_s10_ace_fin_r',
  'boss_s10_broadside_fl',
  'boss_s10_broadside_fr',
  'boss_s10_broadside_rl',
  'boss_s10_broadside_rr',
  'boss_s10_nacelle_l',
  'boss_s10_nacelle_r',
  'boss_s10_prism_0',
  'boss_s10_prism_1',
  'boss_s10_prism_2',
  'boss_s10_prism_3',
  'boss_s10_prism_4',
  'boss_s10_prism_5',
  'boss_s10_prow_lance',
];

const LOCKED_S10_FORM_CORES: readonly string[] = [
  'boss_s10_aegis_core',
  'boss_s10_crimson_sovereign_core',
  'boss_s10_sovereign_ace',
];

const hex = (r: number, g: number, b: number) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
const luma601 = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
const valV = (r: number, g: number, b: number) => Math.max(r, g, b) / 255;

function loadPack(dir: string) {
  const packDir = resolve(ROOT, 'assets/sprites', dir);
  const manifestRaw = readFileSync(resolve(packDir, 'manifest.json'));
  const manifest = JSON.parse(manifestRaw.toString('utf8')) as Manifest;
  const pngRaw = readFileSync(resolve(packDir, manifest.image));
  const sheet = decodePng(pngRaw);
  const byId = new Map(manifest.sprites.map((e) => [e.id, e]));
  return { packDir, manifestRaw, manifest, pngRaw, sheet, byId };
}

function inspectSprite(sheet: { width: number; data: Uint8Array }, e: Entry) {
  const px = (x: number, y: number): [number, number, number, number] => {
    if (x < 0 || y < 0 || x >= e.w || y >= e.h) return [0, 0, 0, 0];
    const i = ((e.y + y) * sheet.width + e.x + x) * 4;
    return [sheet.data[i]!, sheet.data[i + 1]!, sheet.data[i + 2]!, sheet.data[i + 3]!];
  };
  const colours = new Set<string>();
  const lumas: number[] = [];
  const vs: number[] = [];
  let semi = 0, orphans = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0, vMin = 1, vMax = 0;
  let x0 = e.w, y0 = e.h, x1 = -1, y1 = -1;
  for (let y = 0; y < e.h; y++) {
    for (let x = 0; x < e.w; x++) {
      const [r, g, b, a] = px(x, y);
      if (!a) continue;
      if (a !== 255) semi++;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      const hx = hex(r, g, b);
      colours.add(hx);
      lumas.push(luma601(r, g, b));
      const v = valV(r, g, b);
      vs.push(v);
      let same = false;
      for (let oy = -1; oy <= 1 && !same; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const q = px(x + ox, y + oy);
        if (q[3] && q[0] === r && q[1] === g && q[2] === b) { same = true; break; }
      }
      if (!same) orphans++;
      const open = (dx: number, dy: number) => px(x + dx, y + dy)[3] === 0;
      const lit = open(-1, 0) || open(0, -1);
      const sh = open(1, 0) || open(0, 1);
      if (hx !== OUTLINE) { vMin = Math.min(vMin, v); vMax = Math.max(vMax, v); }
      if (lit || sh) { edge++; if (v < 0.3) darkEdge++; }
      if (lit && !sh) { litN++; litV += v; }
      if (sh && !lit) { shN++; shV += v; }
    }
  }
  lumas.sort((a, b) => a - b);
  vs.sort((a, b) => a - b);
  const meanLuma = lumas.reduce((acc, v) => acc + v, 0) / Math.max(1, lumas.length);
  const top10 = lumas.slice(Math.floor(lumas.length * 0.9));
  const brightest10Luma = top10.reduce((acc, v) => acc + v, 0) / Math.max(1, top10.length);
  return {
    colours,
    opaque: lumas.length,
    semi,
    orphans,
    meanLuma,
    brightest10Luma,
    medianV: vs[vs.length >> 1] ?? 0,
    vSpan: vMax - vMin,
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litDelta: (litN ? litV / litN : 0) - (shN ? shV / shN : 0),
    bbox: [x1 - x0 + 1, y1 - y0 + 1] as const,
    box: [x0, y0, x1, y1] as const,
  };
}

describe('Core Sectors 7–10 Wave 2A NB3 Boss Packs — art-bible parity, dirSets (8/9/16), living rigs & dossiers', () => {
  const dmgCountsByTier: Record<1 | 2 | 3, Set<number>> = { 1: new Set(), 2: new Set(), 3: new Set() };

  for (const c of CASES) {
    describe(`${c.dir} (${c.bossId} — ${c.canonicalName})`, () => {
      const { packDir, manifestRaw, manifest, pngRaw, sheet, byId } = loadPack(c.dir);
      const mapping = resolveV8Mapping([manifest], () => false);
      const hasResolvedSprite = (id: string): boolean => byId.has(id) || byId.has(mapping.aliases.get(id) ?? '');

      it('matches pinned NB3 SHA-256 hashes, valid v1 manifest schema, dirSets (8|9|16) & MAPPING.md', () => {
        expect(existsSync(resolve(packDir, 'MAPPING.md')), `${c.dir}/MAPPING.md exists`).toBe(true);
        expect(createHash('sha256').update(manifestRaw).digest('hex')).toBe(c.manifestSha);
        expect(createHash('sha256').update(pngRaw).digest('hex')).toBe(c.imageSha);
        expect(manifest.imageSha256).toBe(c.imageSha);
        expect(manifest.version).toBe(1);
        expect(sheet.width).toBeLessThanOrEqual(1024);
        expect(sheet.height).toBeLessThanOrEqual(c.maxSheetHeight ?? 1024);
        expect(manifest.sprites.length).toBeGreaterThanOrEqual(c.minSpriteCount);
        if (c.requiredRuntimeSprites) {
          for (const reqId of c.requiredRuntimeSprites) {
            expect(byId.has(reqId), `${c.dir} required runtime sprite ${reqId}`).toBe(true);
          }
        }
        if (c.forbiddenLegacySprites) {
          for (const deadId of c.forbiddenLegacySprites) {
            expect(byId.has(deadId), `${c.dir} pruned legacy sprite ${deadId} absent`).toBe(false);
          }
          expect(manifest.dirSets).toHaveLength(c.expectedDirSets.length);
        }

        const ids = new Set<string>();
        for (const e of manifest.sprites) {
          expect(e.id.startsWith(c.prefix), e.id).toBe(true);
          expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
          ids.add(e.id);
          expect(e.pixelScale).toBe(1);
          expect(RENDER_LAYERS as readonly string[], `${e.id} layer ${e.layer}`).toContain(e.layer);
          expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
          expect(e.x).toBeGreaterThanOrEqual(0);
          expect(e.y).toBeGreaterThanOrEqual(0);
          expect(e.x + e.w).toBeLessThanOrEqual(sheet.width);
          expect(e.y + e.h).toBeLessThanOrEqual(sheet.height);
        }

        for (const ds of manifest.dirSets) {
          expect([8, 9, 16]).toContain(ds.count);
          expect(mapping.dirSets.get(ds.replaces), `dirSet replaces ${ds.replaces}`).toEqual({ base: ds.base, count: ds.count });
          expect(hasResolvedSprite(ds.replaces), `dirSet alias ${ds.replaces}`).toBe(true);
          for (let i = 0; i < ds.count; i++) {
            expect(byId.has(`${ds.base}_d${String(i).padStart(2, '0')}`), `${ds.base} frame ${i}`).toBe(true);
          }
        }
        for (const exp of c.expectedDirSets) {
          expect(mapping.dirSets.get(exp.replaces), `${c.dir} expected dirSet ${exp.replaces}`).toEqual({
            base: exp.base,
            count: exp.count,
          });
        }
      });

      it('passes pixel-art palette law, color caps, zero orphans & 5-path CVD forbidden bullet-band audit', () => {
        const machine = new Set<string>();
        for (const e of manifest.sprites) {
          const st = inspectSprite(sheet, e);
          expect(st.opaque, `${e.id} non-empty`).toBeGreaterThan(0);
          expect(st.semi, `${e.id} semi-alpha`).toBe(0);
          expect(st.orphans, `${e.id} orphans`).toBe(0);
          const big = e.tags.some((t) => ['hull', 'hulk', 'scar', 'piece'].includes(t));
          expect(st.colours.size, `${e.id} colour cap`).toBeLessThanOrEqual(big ? 24 : 16);
          if (!e.tags.some((t) => ['fx', 'hulk', 'piece'].includes(t))) {
            for (const col of st.colours) machine.add(col);
          }
          for (const col of st.colours) {
            expect(ALLOWED.has(col), `${e.id} off-palette ${col}`).toBe(true);
          }
          for (let y = 0; y < e.h; y++) {
            for (let x = 0; x < e.w; x++) {
              const i = ((e.y + y) * sheet.width + e.x + x) * 4;
              if (!sheet.data[i + 3]) continue;
              const [r, g, b] = [sheet.data[i]!, sheet.data[i + 1]!, sheet.data[i + 2]!];
              for (const [pathName, mat] of AUDIT_PATHS) {
                const [mr, mg, mb] = mat ? applyColorMatrix(mat, r, g, b) : [r, g, b];
                expect(isInForbiddenBulletBand(mr, mg, mb), `${e.id} ${pathName} (${x},${y})`).toBe(false);
              }
            }
          }
        }
        expect(machine.size, `${c.dir} machine colour count`).toBeLessThanOrEqual(32);
      });

      it('meets primary hull value structure, NW top-left lighting & darker charred wrecks', () => {
        const hullEntry = byId.get(c.primaryHullSpriteId)!;
        expect(hullEntry, `${c.dir} has primary hull ${c.primaryHullSpriteId}`).toBeDefined();
        const hull = inspectSprite(sheet, hullEntry);
        expect(hull.opaque, `${c.dir} hull opaque px >= ${c.minHullOpaquePx}`).toBeGreaterThanOrEqual(c.minHullOpaquePx);
        expect(hull.medianV, `${c.dir} hull median V`).toBeLessThanOrEqual(0.42);
        expect(hull.vSpan, `${c.dir} hull V span`).toBeGreaterThanOrEqual(0.55);
        expect(hull.litDelta, `${c.dir} hull top-left light`).toBeGreaterThan(0.05);
        expect(hull.darkEdgeFrac, `${c.dir} hull dark edge`).toBeGreaterThanOrEqual(0.45);
        expect(hull.darkEdgeFrac, `${c.dir} hull dark edge`).toBeLessThanOrEqual(0.75);

        for (const [liveId, wreckId] of c.liveWreckPairs) {
          const live = inspectSprite(sheet, byId.get(liveId)!);
          const wreck = inspectSprite(sheet, byId.get(wreckId)!);
          expect(wreck.meanLuma, `${wreckId} darker than ${liveId}`).toBeLessThan(live.meanLuma);
        }
      });

      it('enforces multi-shape damage scars (dmg_3 >= 450 px), 6-frame smoke/soot, detached chunks & 3-form S10 kit', () => {
        expect(Math.abs(c.fractureSlope), `${c.dir} |fractureSlope| >= 0.35`).toBeGreaterThanOrEqual(0.35);

        // Detached wreck chunks (>= 3 pieces per boss).
        const pieces = manifest.sprites.filter((e) => e.tags.includes('piece'));
        expect(pieces.length, `${c.dir} detached wreck chunks`).toBeGreaterThanOrEqual(3);
        if (c.stage === 10) {
          // 600 px 3-section Form 0 dreadnought + Form 1 peeling Aegis Core + Form 2 8-dir Ace Mech + 4-frame crown.
          for (const sec of ['v8b_s10_dread_stern', 'v8b_s10_dread_mid', 'v8b_s10_dread_bow']) {
            const e = byId.get(sec)!;
            expect([e.w, e.h], `${sec} 220x200 section`).toEqual([220, 200]);
          }
          for (let k = 0; k < 4; k++) {
            expect(byId.get(`v8b_s10_piece_crown_${k}`)?.silhouette, `piece_crown_${k} silhouette`).toBe(true);
            expect(byId.get(`v8b_s10_piece_shell_${k}`)?.silhouette, `piece_shell_${k} silhouette`).toBe(true);
          }
          const c1 = inspectSprite(sheet, byId.get('v8b_s10_aegis_core_dmg_1')!).opaque;
          const c2 = inspectSprite(sheet, byId.get('v8b_s10_aegis_core_dmg_2')!).opaque;
          const c3 = inspectSprite(sheet, byId.get('v8b_s10_aegis_core_dmg_3')!).opaque;
          expect(c1).toBeGreaterThan(200);
          expect(c2).toBeGreaterThan(c1);
          expect(c3).toBeGreaterThan(c2);
        }

        // Progressive damage tiers: cumulative growth, dmg_3 >= 450 px opening, unique per boss.
        const d1 = inspectSprite(sheet, byId.get(`${c.dmgPrefix}1`)!).opaque;
        const d2 = inspectSprite(sheet, byId.get(`${c.dmgPrefix}2`)!).opaque;
        const d3 = inspectSprite(sheet, byId.get(`${c.dmgPrefix}3`)!).opaque;
        expect(d1).toBeGreaterThan(200);
        expect(d2).toBeGreaterThan(d1);
        expect(d3).toBeGreaterThan(d2);
        expect(d3, `${c.dir} dmg_3 opening >= 450 px`).toBeGreaterThanOrEqual(450);
        dmgCountsByTier[1].add(d1);
        dmgCountsByTier[2].add(d2);
        dmgCountsByTier[3].add(d3);

        // 6-frame smoke, soot, bigsoot + scorch + debris + sparks.
        for (let k = 0; k < 6; k++) {
          expect(byId.has(`${c.prefix}smoke_${k}`), `smoke_${k}`).toBe(true);
          expect(byId.has(`${c.prefix}soot_${k}`), `soot_${k}`).toBe(true);
          expect(byId.has(`${c.prefix}bigsoot_${k}`), `bigsoot_${k}`).toBe(true);
        }
        for (let v = 0; v < 2; v++) expect(byId.has(`${c.prefix}scorch_${v}`), `scorch_${v}`).toBe(true);
        for (let v = 0; v < 4; v++) expect(byId.has(`${c.prefix}debris_${v}`), `debris_${v}`).toBe(true);
        for (let k = 0; k < 3; k++) expect(byId.has(`${c.prefix}spark_${k}`), `spark_${k}`).toBe(true);
      });

      it('wires getBossVisualSpec with 100% manifest sprite resolution and exercises living overlay across all states', () => {
        expect(getBossVisualSpec(c.bossId)).toBe(c.spec);
        const def = BOSSES[c.bossId];
        expect(c.spec.layer).toBe(def.layer);
        if (c.spec.hullSpriteId !== '') {
          expect(byId.has(c.spec.hullSpriteId), `hull ${c.spec.hullSpriteId}`).toBe(true);
        }
        expect(byId.has(c.spec.splitHulkSpriteId), `split ${c.spec.splitHulkSpriteId}`).toBe(true);

        for (const scar of c.spec.scarLayers) {
          for (const sid of scar.tierSprites) {
            expect(byId.has(sid), `scar ${sid}`).toBe(true);
          }
        }
        for (const sp of c.spec.parts) {
          if (sp.liveSpriteId !== '') expect(hasResolvedSprite(sp.liveSpriteId), `${sp.partId} liveSpriteId`).toBe(true);
          if (sp.wreckedSpriteId !== '') expect(hasResolvedSprite(sp.wreckedSpriteId), `${sp.partId} wreckedSpriteId`).toBe(true);
        }
        for (const sc of c.spec.cores) {
          if (sc.lockedSpriteId !== '') expect(byId.has(sc.lockedSpriteId), `${sc.corePartId} locked`).toBe(true);
          if (sc.baySpriteId !== '') expect(byId.has(sc.baySpriteId), `${sc.corePartId} bay`).toBe(true);
          if (sc.exposedSpriteId !== '') expect(byId.has(sc.exposedSpriteId), `${sc.corePartId} exposed`).toBe(true);
        }

        const simParts = def.parts.filter((p) => p.role !== 'core');
        const simCores = def.parts.filter((p) => p.role === 'core');
        if (c.stage === 10) {
          // Visual spec always locks all 3 forms (15 parts + 3 cores); cross-check sim once Wave 2B S10 forms land.
          expect(c.spec.parts.map((p) => p.partId).sort()).toEqual(LOCKED_S10_NON_CORE_PARTS);
          expect(c.spec.cores.map((p) => p.corePartId).sort()).toEqual(LOCKED_S10_FORM_CORES);
          if (def.forms && def.forms.length >= 3) {
            expect(c.spec.parts.map((p) => p.partId).sort()).toEqual(simParts.map((p) => p.id).sort());
            expect(c.spec.cores.map((p) => p.corePartId).sort()).toEqual(simCores.map((p) => p.id).sort());
          }
        } else {
          expect(c.spec.parts.map((p) => p.partId).sort()).toEqual(simParts.map((p) => p.id).sort());
          expect(c.spec.cores.map((p) => p.corePartId).sort()).toEqual(simCores.map((p) => p.id).sort());
        }

        // Exercise bespoke living overlay across entry, phases 0..2, forms 0..2, presence states (0..3), scars, partial wrecks, and breakup.
        expect(c.spec.overlay).toBeTypeOf('function');
        const seenFamilies = new Set<string>();
        const allVisualPartIds = [
          ...c.spec.parts.map((p) => p.partId),
          ...c.spec.cores.map((p) => p.corePartId),
        ];
        const liveAll = new Set<string>(allVisualPartIds);
        const coreOnly = new Set<string>(c.spec.cores.map((x) => x.corePartId));
        const halfOpen = new Set<string>(c.spec.parts.filter((_, idx) => idx % 2 === 0).map((p) => p.partId));

        interface OverlayScenario {
          readonly phase: number;
          readonly form: number;
          readonly tier: number;
          readonly entry: number;
          readonly wreckAge: number;
          readonly alive: Set<string>;
          readonly openSet: Set<string>;
          readonly presence: 0 | 1 | 2 | 3;
          readonly hpFrac: number;
        }
        const scenarios: readonly OverlayScenario[] = [
          { phase: 0, form: 0, tier: 0, entry: 96, wreckAge: -1, alive: liveAll, openSet: halfOpen, presence: 0, hpFrac: 1 },
          { phase: 0, form: 0, tier: 1, entry: 0, wreckAge: -1, alive: liveAll, openSet: new Set(), presence: 0, hpFrac: 0.6 },
          { phase: 1, form: 1, tier: 2, entry: 0, wreckAge: -1, alive: liveAll, openSet: liveAll, presence: 2, hpFrac: 0.3 },
          { phase: 1, form: 1, tier: 2, entry: 0, wreckAge: -1, alive: liveAll, openSet: halfOpen, presence: 3, hpFrac: 0.5 },
          { phase: 2, form: 2, tier: 3, entry: 0, wreckAge: -1, alive: coreOnly, openSet: liveAll, presence: 0, hpFrac: 0.25 },
          { phase: 2, form: 2, tier: 3, entry: 0, wreckAge: -1, alive: liveAll, openSet: liveAll, presence: 0, hpFrac: 0.2 },
          { phase: 2, form: 2, tier: 3, entry: 0, wreckAge: 24, alive: new Set(), openSet: new Set(), presence: 0, hpFrac: 0 },
          { phase: 2, form: 2, tier: 3, entry: 0, wreckAge: 96, alive: new Set(), openSet: new Set(), presence: 0, hpFrac: 0 },
          { phase: 2, form: 2, tier: 3, entry: 0, wreckAge: 126, alive: new Set(), openSet: new Set(), presence: 0, hpFrac: 0 },
        ];

        for (let sIdx = 0; sIdx < scenarios.length; sIdx++) {
          const sc = scenarios[sIdx]!;
          for (let step = 0; step < 36; step++) {
            const tick = sIdx * 100 + step * 5;
            const state: BossOverlayState = {
              time: tick + 0.25,
              tick,
              phaseIndex: sc.phase,
              formIndex: sc.form,
              scarTier: sc.tier,
              entryTicksLeft: sc.entry,
              wreckAge: sc.wreckAge,
              x: 135,
              y: 96,
              partAlive: (partId: string) => sc.wreckAge < 0 && sc.alive.has(partId),
              partShutterOpen: (partId: string) => sc.wreckAge < 0 && sc.openSet.has(partId),
              partPresence: () => sc.presence,
              partAngle1024: () => (tick * 17) & 1023,
              partInfo: (partId: string) => {
                const sp = c.spec.parts.find((p) => p.partId === partId);
                return sp ? { dx: sp.offsetX, dy: sp.offsetY, hpFrac: sc.hpFrac } : { dx: 0, dy: 0, hpFrac: sc.hpFrac };
              },
              trailPose: (idx, outPt) => {
                outPt[0] = Math.sin(idx * 0.15) * 18;
                outPt[1] = -idx * 2;
                return true;
              },
              targetDx: 16,
              targetDy: 120,
            };
            const sprites: BossOverlaySprite[] = [];
            c.spec.overlay!(state, sprites);
            expect(sprites.length, `${c.bossId} scenario ${sIdx} emits sprites`).toBeGreaterThan(0);
            for (const o of sprites) {
              expect(hasResolvedSprite(o.id), `${c.bossId} overlay sprite ${o.id}`).toBe(true);
              expect(Number.isFinite(o.x) && Number.isFinite(o.y) && o.alpha >= 0 && o.alpha <= 1, o.id).toBe(true);
              if (o.layer === 'shadow') {
                expect(byId.get(o.id)?.silhouette, `${o.id} shadow requires silhouette`).toBe(true);
              }
              if (o.dir16Base) {
                for (let d = 0; d < 16; d++) {
                  expect(byId.has(`${o.dir16Base}_d${String(d).padStart(2, '0')}`), `${o.dir16Base} d${d}`).toBe(true);
                }
              }
              if (o.dir8Base) {
                for (let d = 0; d < 8; d++) {
                  expect(byId.has(`${o.dir8Base}_d${String(d).padStart(2, '0')}`), `${o.dir8Base} d${d}`).toBe(true);
                }
              }
              seenFamilies.add(o.id.replace(/_\d+$/, ''));
            }
          }
        }
        for (const fam of c.requiredOverlayFamilies) {
          expect(seenFamilies.has(fam), `${c.bossId} overlay emits ${fam}`).toBe(true);
        }
      });
    });
  }

  it('cross-boss gates: distinct fracture slopes, unique damage counts, S9 carriage-wreck tracking & S10 3-form isolation + stateless purity', () => {
    expect(new Set(CASES.map((c) => c.fractureSlope)).size).toBe(4);
    expect(dmgCountsByTier[1].size, 'unique dmg_1 px counts across S7-S10').toBe(4);
    expect(dmgCountsByTier[2].size, 'unique dmg_2 px counts across S7-S10').toBe(4);
    expect(dmgCountsByTier[3].size, 'unique dmg_3 px counts across S7-S10').toBe(4);

    // S9 Gatekeeper side-trench carriage wreck tracks last-live offset from lastPartOffset (never snaps back to fallback).
    const s9Out: BossOverlaySprite[] = [];
    BOSS_S9_VISUAL_SPEC.overlay!({
      time: 40,
      tick: 40,
      phaseIndex: 1,
      scarTier: 1,
      entryTicksLeft: 0,
      wreckAge: -1,
      x: 135,
      y: 96,
      partAlive: (id) => id !== 'boss_s9_carriage_l',
      lastPartOffset: (id) => (id === 'boss_s9_carriage_l' ? [-86, 48] : null),
    }, s9Out);
    expect(s9Out.some((o) => o.id === 'v8b_s9_rail_carriage_wreck' && o.x === -86 && o.y === 48)).toBe(true);

    // S10 3-form isolation: Form 1 emits zero Form 0 dreadnought / Form 2 ace sprites; Form 2 emits zero Form 0/1 hull sprites.
    const f1Out: BossOverlaySprite[] = [];
    v8S10Overlay({
      time: 120.5, tick: 120, phaseIndex: 1, formIndex: 1, scarTier: 1, entryTicksLeft: 0, wreckAge: -1, x: 135,
      partAlive: (id) => id === 'boss_s10_aegis_core' || id.startsWith('boss_s10_prism_'),
    }, f1Out);
    expect(f1Out.some((o) => o.id.startsWith('v8b_s10_aegis_core_shell_'))).toBe(true);
    expect(f1Out.some((o) => o.id.startsWith('v8b_s10_dread_') || o.id.startsWith('v8b_s10_ace_'))).toBe(false);

    const f2Out: BossOverlaySprite[] = [];
    v8S10Overlay({
      time: 240.5, tick: 240, phaseIndex: 2, formIndex: 2, scarTier: 2, entryTicksLeft: 0, wreckAge: -1, x: 135,
      partAlive: (id) => id === 'boss_s10_sovereign_ace' || id.startsWith('boss_s10_ace_fin_'),
    }, f2Out);
    expect(f2Out.some((o) => o.id.startsWith('v8b_s10_ace_d'))).toBe(true);
    expect(f2Out.some((o) => o.id.startsWith('v8b_s10_dread_') || o.id.startsWith('v8b_s10_aegis_core_'))).toBe(false);

    // Zero generic machineOverlay references and zero module-level mutable state across all 4 boss rig files.
    for (const file of ['s7MagmaBehemoth.ts', 's8StormKraken.ts', 's9AegisMonolith.ts', 's10CrimsonSovereign.ts']) {
      const src = readFileSync(resolve(ROOT, 'src/render/bossVisualsCore', file), 'utf8');
      expect(src, `${file} must not use generic machineOverlay`).not.toContain('machineOverlay');
      expect(src, `${file} must have zero module-level mutable let declarations`).not.toMatch(/^let\s+/m);
    }

    // Interleaved multi-instance determinism test for v8S10Overlay (stateless purity check).
    const stateA: BossOverlayState = {
      time: 120.5, tick: 120, phaseIndex: 0, formIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135, partAlive: () => true,
    };
    const stateB: BossOverlayState = {
      time: 540.5, tick: 540, phaseIndex: 2, formIndex: 2, scarTier: 3, entryTicksLeft: 0, wreckAge: -1, x: 135, partAlive: () => true,
    };
    const a1: BossOverlaySprite[] = [], a2: BossOverlaySprite[] = [], b1: BossOverlaySprite[] = [];
    v8S10Overlay(stateA, a1);
    v8S10Overlay(stateB, b1);
    v8S10Overlay(stateA, a2);
    expect(a2).toEqual(a1);
  });

  it('S7-S10 tactical dossiers match exact S1-S6 frame palette, inset margins, <=16 colors, S10 gold <=20% & canonical Wave 2 labels', () => {
    const manifest = JSON.parse(readFileSync(resolve(ROOT, 'assets/ui/bosses/dossiers.manifest.json'), 'utf8')) as {
      dossiers: Array<{ bossId: string; name: string; uniqueColors: number; orphans: number }>;
    };
    const bgCols = new Set(['#0b0d1a', '#11151e', '#1a2030', '#252c39', '#38445a', '#e2483a']);
    const goldCols = rampSet(['brass_bronze', 'livery_ochre', 'pickup_gold', 'marking_yellow']);

    for (const c of CASES) {
      const entry = manifest.dossiers.find((d) => d.bossId === c.bossId)!;
      expect(entry.name, `${c.bossId} canonical manifest label`).toBe(c.canonicalName);
      expect(entry.uniqueColors, `${c.bossId} <= 16 colors`).toBeLessThanOrEqual(16);
      expect(entry.orphans, `${c.bossId} 0 orphans`).toBe(0);

      const img = decodePng(readFileSync(resolve(ROOT, `assets/ui/bosses/dossier_${c.bossId}.png`)));
      expect([img.width, img.height]).toEqual([64, 40]);

      const rgbAt = (x: number, y: number): [number, number, number] => {
        const o = (y * 64 + x) * 4;
        return [img.data[o]!, img.data[o + 1]!, img.data[o + 2]!];
      };
      // Exact S1-S6 frame palette: bg = (11,13,26) outer border & vignette, grid = (26,32,48), crimson corner brackets.
      expect(rgbAt(0, 0), `${c.bossId} outer border`).toEqual([11, 13, 26]);
      expect(rgbAt(2, 2), `${c.bossId} vignette bg`).toEqual([11, 13, 26]);
      expect(rgbAt(8, 10), `${c.bossId} radar grid (26,32,48)`).toEqual([26, 32, 48]);
      expect(rgbAt(3, 3), `${c.bossId} corner L-bracket`).toEqual([0xe2, 0x48, 0x3a]);
      expect(rgbAt(60, 36), `${c.bossId} bottom-right L-bracket`).toEqual([0xe2, 0x48, 0x3a]);

      const colors = new Set<string>();
      let bossPx = 0, goldPx = 0;
      for (let y = 0; y < 40; y++) {
        for (let x = 0; x < 64; x++) {
          const [r, g, b] = rgbAt(x, y);
          const hx = hex(r, g, b);
          colors.add(hx);
          if (x >= 2 && x <= 61 && y >= 2 && y <= 37 && !bgCols.has(hx)) {
            // Boss art strictly inset inside x in [7..56], y in [5..34] (zero bracket overlap!).
            expect(x, `${c.bossId} boss px x in [7..56]`).toBeGreaterThanOrEqual(7);
            expect(x, `${c.bossId} boss px x in [7..56]`).toBeLessThanOrEqual(56);
            expect(y, `${c.bossId} boss px y in [5..34]`).toBeGreaterThanOrEqual(5);
            expect(y, `${c.bossId} boss px y in [5..34]`).toBeLessThanOrEqual(34);
            bossPx++;
            if (goldCols.has(hx)) goldPx++;
          }
        }
      }
      expect(colors.size, `${c.bossId} dossier <= 16 colors`).toBeLessThanOrEqual(16);
      expect(bossPx, `${c.bossId} dossier has boss silhouette`).toBeGreaterThan(400);
      if (c.stage === 10) {
        expect(goldPx / bossPx, 'S10 dossier gold ratio <= 20% of boss px').toBeLessThanOrEqual(0.2);
        expect(goldPx / (64 * 40), 'S10 dossier gold ratio <= 20% of total px').toBeLessThanOrEqual(0.2);
      }
    }
  });
});
