// Art-bible + asset-hash + living-rig + dossier QA gate for Core Sectors 7–10 Track L boss packs:
//   - core-s7-boss  (`boss_s7_magma_behemoth`    — S-7 CALDERA BEHEMOTH)
//   - core-s8-boss  (`boss_s8_storm_kraken`      — S-8 TEMPEST SUPERCARRIER)
//   - core-s9-boss  (`boss_s9_aegis_monolith`    — S-9 AEGIS MONOLITH)
//   - core-s10-boss (`boss_s10_crimson_sovereign` — S-10 CRIMSON SOVEREIGN)

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import type { BossId } from '@content/types';
import { FX_SCALE } from '@sim/constants';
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
import { S10_FRACTURE_SLOPE, S10_PIVOT, v8S10Overlay } from '@render/bossVisualsCore/s10CrimsonSovereign';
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
  dirSets: { base: string; count: 9 | 16; replaces: string }[];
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
  readonly fractureSlope: number;
  readonly liveryRamps: readonly string[];
  readonly fixedSouthParts: readonly string[];
  readonly minHullOpaquePx: number;
  readonly requiredOverlayFamilies: readonly string[];
}

const CASES: readonly BossPackCase[] = [
  {
    stage: 7,
    dir: 'core-s7-boss',
    prefix: 'v8b_s7_',
    bossId: 'boss_s7_magma_behemoth',
    canonicalName: 'S-7 CALDERA BEHEMOTH',
    spec: BOSS_S7_VISUAL_SPEC,
    manifestSha: '3ed723f8b14dec1f1307fda571e418922f57111cb6e33ca247097fd74dd3c321',
    imageSha: 'd54fce6e04a405c73de8e04b07e423a70e1336cffccb6ebddefaa186041ed0cd',
    fractureSlope: S7_FRACTURE_SLOPE,
    liveryRamps: ['crane_oxide', 'aegis_obsidian', 'foundry_iron'],
    fixedSouthParts: [],
    minHullOpaquePx: 22_000,
    requiredOverlayFamilies: [
      'v8b_s7_pour', 'v8b_s7_fissure', 'v8b_s7_ash', 'v8b_s7_lamp_amber_on', 'v8b_s7_lamp_red_on',
      'v8b_s7_smoke', 'v8b_s7_soot', 'v8b_s7_bigsoot', 'v8b_s7_scorch', 'v8b_s7_debris', 'v8b_s7_spark',
      'v8b_s7_piece_pod_l', 'v8b_s7_piece_pod_r', 'v8b_s7_piece_kiln',
    ],
  },
  {
    stage: 8,
    dir: 'core-s8-boss',
    prefix: 'v8b_s8_',
    bossId: 'boss_s8_storm_kraken',
    canonicalName: 'S-8 TEMPEST SUPERCARRIER',
    spec: BOSS_S8_VISUAL_SPEC,
    manifestSha: 'e29e8fdff36b15b4f5adaa3e0f8dc1c5c52b7aeb89641536b667351cdaf0dfae',
    imageSha: '4f09837b1332539c4e5885f32d54630262e046476601d126eafa402e860064b7',
    fractureSlope: S8_FRACTURE_SLOPE,
    liveryRamps: ['navy_hull', 'gunship_slate', 'brass_bronze'],
    fixedSouthParts: ['boss_s8_storm_kraken_turret_rl', 'boss_s8_storm_kraken_turret_rr'],
    minHullOpaquePx: 18_000,
    requiredOverlayFamilies: [
      'v8b_s8_wake', 'v8b_s8_spray', 'v8b_s8_steam', 'v8b_s8_storm_arc', 'v8b_s8_radar',
      'v8b_s8_smoke', 'v8b_s8_soot', 'v8b_s8_bigsoot', 'v8b_s8_scorch', 'v8b_s8_debris', 'v8b_s8_spark',
      'v8b_s8_piece_prow_l', 'v8b_s8_piece_prow_r', 'v8b_s8_piece_island',
    ],
  },
  {
    stage: 9,
    dir: 'core-s9-boss',
    prefix: 'v8b_s9_',
    bossId: 'boss_s9_aegis_monolith',
    canonicalName: 'S-9 AEGIS MONOLITH',
    spec: BOSS_S9_VISUAL_SPEC,
    manifestSha: 'c9d4081f828a143010f24f92b6f1f9757e40a2161c2b1e30cad4a6e82869cd42',
    imageSha: 'e75c94efd59d8608fc062a29d3ad24a7be7fa8916ceee3e1211124e6c7256818',
    fractureSlope: S9_FRACTURE_SLOPE,
    liveryRamps: ['crane_gunmetal', 'livery_ochre', 'brass_bronze'],
    fixedSouthParts: ['boss_s9_aegis_monolith_turret_rl', 'boss_s9_aegis_monolith_turret_rr'],
    minHullOpaquePx: 18_000,
    requiredOverlayFamilies: [
      'v8b_s9_arc', 'v8b_s9_stub_l', 'v8b_s9_stub_r', 'v8b_s9_rail_spark',
      'v8b_s9_smoke', 'v8b_s9_soot', 'v8b_s9_bigsoot', 'v8b_s9_scorch', 'v8b_s9_debris', 'v8b_s9_spark',
      'v8b_s9_piece_bastion_l', 'v8b_s9_piece_bastion_r', 'v8b_s9_piece_bridge',
    ],
  },
  {
    stage: 10,
    dir: 'core-s10-boss',
    prefix: 'v8b_s10_',
    bossId: 'boss_s10_crimson_sovereign',
    canonicalName: 'S-10 CRIMSON SOVEREIGN',
    spec: BOSS_S10_VISUAL_SPEC,
    manifestSha: '041fc7cb1eb12add8a733ad39a35edcaff91ceb3244febed9a3e6c5a27955c27',
    imageSha: 'af2e8a82d43bc919beeafc743e1e4d1d478ff04529abe2fd24cee37bd3649406',
    fractureSlope: S10_FRACTURE_SLOPE,
    liveryRamps: ['livery_red', 'aegis_obsidian', 'brass_bronze'],
    fixedSouthParts: ['boss_s10_crimson_sovereign_wing_rl', 'boss_s10_crimson_sovereign_wing_rr'],
    minHullOpaquePx: 26_000,
    requiredOverlayFamilies: [
      'v8b_s10_wing_l', 'v8b_s10_wing_r', 'v8b_s10_thruster', 'v8b_s10_afterburner', 'v8b_s10_trail',
      'v8b_s10_pylon_unfold', 'v8b_s10_cloud', 'v8b_s10_heatvein',
      'v8b_s10_smoke', 'v8b_s10_soot', 'v8b_s10_bigsoot', 'v8b_s10_scorch', 'v8b_s10_debris', 'v8b_s10_spark',
      'v8b_s10_piece_crown', 'v8b_s10_piece_fin_l', 'v8b_s10_piece_fin_r',
    ],
  },
];

/** Locked cross-track S9 socket coordinates (Track A bosses.ts <-> Track C spritegen/bossVisualsCore). */
const LOCKED_S9_OFFSETS: Readonly<Record<string, readonly [number, number]>> = {
  boss_s9_aegis_monolith_core_l: [-27, 0],
  boss_s9_aegis_monolith_core_r: [27, 0],
  boss_s9_aegis_monolith_pod_l: [-44, 14],
  boss_s9_aegis_monolith_pod_r: [44, 14],
  boss_s9_aegis_monolith_turret_rl: [-54, -18],
  boss_s9_aegis_monolith_turret_rr: [54, -18],
};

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

describe('Core Sectors 7–10 Track L Boss Packs — full art-bible parity, luminance/wreck/damage gates & dossiers', () => {
  const dmgCountsByTier: Record<1 | 2 | 3, Set<number>> = { 1: new Set(), 2: new Set(), 3: new Set() };

  for (const c of CASES) {
    describe(`${c.dir} (${c.bossId})`, () => {
      const { packDir, manifestRaw, manifest, pngRaw, sheet, byId } = loadPack(c.dir);
      const mapping = resolveV8Mapping([manifest], () => false);
      const hasResolvedSprite = (id: string): boolean => byId.has(id) || byId.has(mapping.aliases.get(id) ?? '');

      it('matches pinned SHA-256 hashes, valid v1 manifest schema, and ships MAPPING.md', () => {
        expect(existsSync(resolve(packDir, 'MAPPING.md')), `${c.dir}/MAPPING.md exists`).toBe(true);
        expect(createHash('sha256').update(manifestRaw).digest('hex')).toBe(c.manifestSha);
        expect(createHash('sha256').update(pngRaw).digest('hex')).toBe(c.imageSha);
        expect(manifest.imageSha256).toBe(c.imageSha);
        expect(manifest.version).toBe(1);
        expect(sheet.width).toBeLessThanOrEqual(1024);
        expect(sheet.height).toBeLessThanOrEqual(1024);
        expect(manifest.sprites.length).toBeGreaterThan(100);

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
          expect(mapping.dirSets.get(ds.replaces), `dirSet replaces ${ds.replaces}`).toEqual({ base: ds.base, count: ds.count });
          expect(hasResolvedSprite(ds.replaces), `dirSet alias ${ds.replaces}`).toBe(true);
          for (let i = 0; i < ds.count; i++) {
            expect(byId.has(`${ds.base}_d${String(i).padStart(2, '0')}`), `${ds.base} frame ${i}`).toBe(true);
          }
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

      it('meets value structure, top-left lighting, turret luminance ratio [1.25, 1.60] & brightest-10% <= 215', () => {
        const hullEntry = byId.get(c.spec.hullSpriteId)!;
        const hull = inspectSprite(sheet, hullEntry);
        expect(hull.medianV, `${c.dir} hull median V`).toBeLessThanOrEqual(0.42);
        expect(hull.vSpan, `${c.dir} hull V span`).toBeGreaterThanOrEqual(0.55);
        expect(hull.litDelta, `${c.dir} hull top-left light`).toBeGreaterThan(0.05);
        expect(hull.darkEdgeFrac, `${c.dir} hull dark edge`).toBeGreaterThanOrEqual(0.45);
        expect(hull.darkEdgeFrac, `${c.dir} hull dark edge`).toBeLessThanOrEqual(0.75);

        const guns = manifest.sprites.filter((e) => e.tags.includes('turret'));
        expect(guns.length, `${c.dir} has turret sprites`).toBeGreaterThan(0);
        let gunLumaSum = 0;
        for (const g of guns) {
          const st = inspectSprite(sheet, g);
          gunLumaSum += st.meanLuma;
          expect(st.brightest10Luma, `${g.id} brightest-10% luma <= 215`).toBeLessThanOrEqual(215);
          expect(st.vSpan, `${g.id} V span`).toBeGreaterThanOrEqual(0.55);
          expect(st.litDelta, `${g.id} top-left light`).toBeGreaterThan(0.05);
          expect(Math.max(st.bbox[0], st.bbox[1]), `${g.id} barrel reach`).toBeGreaterThanOrEqual(30);
        }
        const turretToHullRatio = (gunLumaSum / guns.length) / hull.meanLuma;
        expect(turretToHullRatio, `${c.dir} turret/hull mean luma ratio`).toBeGreaterThanOrEqual(1.25);
        expect(turretToHullRatio, `${c.dir} turret/hull mean luma ratio`).toBeLessThanOrEqual(1.60);
      });

      it('enforces hull scale, livery-preserving wreck (>=35%), multi-shape damage (dmg_3 >= 450 px), 6-frame smoke/soot & detached chunks', () => {
        const hullEntry = byId.get(c.spec.hullSpriteId)!;
        const hull = inspectSprite(sheet, hullEntry);
        expect(hull.opaque, `${c.dir} hull opaque px >= ${c.minHullOpaquePx}`).toBeGreaterThanOrEqual(c.minHullOpaquePx);
        if (c.stage === 10) {
          expect([hullEntry.w, hullEntry.h]).toEqual([234, 172]);
          const span = (k: number) => {
            const e = byId.get(`v8b_s10_wing_r_${k}`)!;
            return 2 * (S10_PIVOT[0] + inspectSprite(sheet, e).box[2] - e.anchorX);
          };
          expect(span(0)).toBeGreaterThanOrEqual(240);
          expect(span(0)).toBeLessThanOrEqual(256);
          expect(span(3)).toBeLessThan(span(0) - 16);
        }
        if (c.stage === 7) {
          expect(c.spec.animatedLayers[0]?.frames.length, 'S7 8-frame tread animation').toBe(8);
        }
        if (c.stage === 9) {
          for (let k = 0; k < 6; k++) {
            const arc = byId.get(`v8b_s9_arc_${k}`)!;
            expect([arc.w, arc.h], `v8b_s9_arc_${k} 54x14 plasma tether`).toEqual([54, 14]);
          }
        }

        // Wreck livery retention >= 35% + distinct steep fracture slope (|slope| >= 0.35).
        expect(Math.abs(c.fractureSlope), `${c.dir} |fractureSlope| >= 0.35`).toBeGreaterThanOrEqual(0.35);
        const wreckEntry = byId.get(c.spec.splitHulkSpriteId)!;
        const livery = rampSet(c.liveryRamps);
        let wreckOpaque = 0, wreckLivery = 0;
        for (let y = 0; y < wreckEntry.h; y++) for (let x = 0; x < wreckEntry.w; x++) {
          const i = ((wreckEntry.y + y) * sheet.width + wreckEntry.x + x) * 4;
          if (!sheet.data[i + 3]) continue;
          wreckOpaque++;
          if (livery.has(hex(sheet.data[i]!, sheet.data[i + 1]!, sheet.data[i + 2]!))) wreckLivery++;
        }
        expect(wreckLivery / wreckOpaque, `${c.dir} wreck livery retention >= 35%`).toBeGreaterThanOrEqual(0.35);

        // Detached wreck chunks (>= 3 pieces per boss).
        const pieces = manifest.sprites.filter((e) => e.tags.includes('piece'));
        expect(pieces.length, `${c.dir} detached wreck chunks`).toBeGreaterThanOrEqual(3);
        if (c.stage === 10) {
          for (let k = 0; k < 4; k++) {
            const crown = byId.get(`v8b_s10_piece_crown_${k}`);
            expect(crown?.silhouette, `v8b_s10_piece_crown_${k} silhouette`).toBe(true);
          }
        }

        // Damage tiers: cumulative growth, dmg_3 >= 450 px opening, unique per boss.
        const d1 = inspectSprite(sheet, byId.get(`${c.prefix}dmg_1`)!).opaque;
        const d2 = inspectSprite(sheet, byId.get(`${c.prefix}dmg_2`)!).opaque;
        const d3 = inspectSprite(sheet, byId.get(`${c.prefix}dmg_3`)!).opaque;
        expect(d1).toBeGreaterThan(200);
        expect(d2).toBeGreaterThan(d1);
        expect(d3).toBeGreaterThan(d2);
        expect(d3, `${c.dir} dmg_3 opening >= 450 px`).toBeGreaterThanOrEqual(450);
        dmgCountsByTier[1].add(d1);
        dmgCountsByTier[2].add(d2);
        dmgCountsByTier[3].add(d3);

        // 6-frame smoke, soot, bigsoot + scorch + debris + sparks + lamps.
        for (let k = 0; k < 6; k++) {
          expect(byId.has(`${c.prefix}smoke_${k}`), `smoke_${k}`).toBe(true);
          expect(byId.has(`${c.prefix}soot_${k}`), `soot_${k}`).toBe(true);
          expect(byId.has(`${c.prefix}bigsoot_${k}`), `bigsoot_${k}`).toBe(true);
        }
        for (let v = 0; v < 2; v++) expect(byId.has(`${c.prefix}scorch_${v}`), `scorch_${v}`).toBe(true);
        for (let v = 0; v < 4; v++) expect(byId.has(`${c.prefix}debris_${v}`), `debris_${v}`).toBe(true);
        for (let k = 0; k < 3; k++) expect(byId.has(`${c.prefix}spark_${k}`), `spark_${k}`).toBe(true);
      });

      it('wires getBossVisualSpec with socket alignment, aimsAtPlayer=false on fixed south mounts, and bespoke living overlay', () => {
        expect(getBossVisualSpec(c.bossId)).toBe(c.spec);
        const def = BOSSES[c.bossId];
        expect(c.spec.layer).toBe(def.layer);
        expect(byId.has(c.spec.hullSpriteId), `hull ${c.spec.hullSpriteId}`).toBe(true);
        expect(byId.has(c.spec.splitHulkSpriteId), `split ${c.spec.splitHulkSpriteId}`).toBe(true);

        const simParts = def.parts.filter((p) => p.role !== 'core');
        const simCores = def.parts.filter((p) => p.role === 'core');
        expect(c.spec.parts.map((p) => p.partId).sort()).toEqual(simParts.map((p) => p.id).sort());
        expect(c.spec.cores.map((p) => p.corePartId).sort()).toEqual(simCores.map((p) => p.id).sort());

        const hullEntry = byId.get(c.spec.hullSpriteId)!;
        const hullOpaqueAt = (ox: number, oy: number) =>
          sheet.data[((hullEntry.y + hullEntry.anchorY + oy) * sheet.width + hullEntry.x + hullEntry.anchorX + ox) * 4 + 3] === 255;

        // Check if Track A has already updated S9 sim offsets in bosses.ts (if pre-merge, pin against LOCKED_S9_OFFSETS).
        const s9SimUpdated = c.stage !== 9 || simCores.find((p) => p.id === 'boss_s9_aegis_monolith_core_l')?.offsetXFx === -6_912;

        for (const sp of c.spec.parts) {
          const simP = simParts.find((p) => p.id === sp.partId)!;
          if (c.stage === 9) {
            expect([sp.offsetX, sp.offsetY], `${sp.partId} locked S9 socket`).toEqual(LOCKED_S9_OFFSETS[sp.partId]);
            if (s9SimUpdated) {
              expect(sp.offsetX, `${sp.partId} sim offsetX`).toBe(simP.offsetXFx / FX_SCALE);
              expect(sp.offsetY, `${sp.partId} sim offsetY`).toBe(simP.offsetYFx / FX_SCALE);
            }
          } else {
            expect(sp.offsetX, `${sp.partId} offsetX`).toBe(simP.offsetXFx / FX_SCALE);
            expect(sp.offsetY, `${sp.partId} offsetY`).toBe(simP.offsetYFx / FX_SCALE);
          }
          expect(hullOpaqueAt(sp.offsetX, sp.offsetY), `${sp.partId} baked onto opaque hull bearing`).toBe(true);
          expect(hasResolvedSprite(sp.liveSpriteId), `${sp.partId} liveSpriteId`).toBe(true);
          expect(hasResolvedSprite(sp.wreckedSpriteId), `${sp.partId} wreckedSpriteId`).toBe(true);
          if (c.fixedSouthParts.includes(sp.partId)) {
            expect(sp.aimsAtPlayer, `${sp.partId} fixed south aimsAtPlayer === false`).toBe(false);
          }
        }
        for (const sc of c.spec.cores) {
          const simC = simCores.find((p) => p.id === sc.corePartId)!;
          if (c.stage === 9) {
            expect([sc.offsetX, sc.offsetY], `${sc.corePartId} locked S9 socket`).toEqual(LOCKED_S9_OFFSETS[sc.corePartId]);
            if (s9SimUpdated) {
              expect(sc.offsetX, `${sc.corePartId} sim offsetX`).toBe(simC.offsetXFx / FX_SCALE);
              expect(sc.offsetY, `${sc.corePartId} sim offsetY`).toBe(simC.offsetYFx / FX_SCALE);
            }
          } else {
            expect(sc.offsetX, `${sc.corePartId} offsetX`).toBe(simC.offsetXFx / FX_SCALE);
            expect(sc.offsetY, `${sc.corePartId} offsetY`).toBe(simC.offsetYFx / FX_SCALE);
          }
          expect(hullOpaqueAt(sc.offsetX, sc.offsetY), `${sc.corePartId} baked onto opaque hull bearing`).toBe(true);
          expect(byId.has(sc.lockedSpriteId), `${sc.corePartId} locked`).toBe(true);
          expect(byId.has(sc.baySpriteId), `${sc.corePartId} bay`).toBe(true);
          expect(byId.has(sc.exposedSpriteId), `${sc.corePartId} exposed`).toBe(true);
        }

        // Exercise bespoke living overlay across entry, phases 0..2, scars 0..3, partial wrecks, and breakup.
        expect(c.spec.overlay).toBeTypeOf('function');
        const seenFamilies = new Set<string>();
        const liveAll = new Set<string>(def.parts.map((p) => p.id));
        const scenarios: readonly { phase: number; tier: number; entry: number; wreckAge: number; alive: Set<string>; shutterOpen: boolean }[] = [
          { phase: 0, tier: 0, entry: 96, wreckAge: -1, alive: liveAll, shutterOpen: true },
          { phase: 0, tier: 1, entry: 0, wreckAge: -1, alive: liveAll, shutterOpen: false },
          { phase: 1, tier: 2, entry: 0, wreckAge: -1, alive: liveAll, shutterOpen: true },
          { phase: 2, tier: 3, entry: 0, wreckAge: -1, alive: new Set(simCores.map((x) => x.id)), shutterOpen: true },
          { phase: 1, tier: 2, entry: 0, wreckAge: -1, alive: new Set([simCores[0]!.id]), shutterOpen: true },
          { phase: 1, tier: 2, entry: 0, wreckAge: -1, alive: new Set([simCores.at(-1)!.id]), shutterOpen: true },
          { phase: 2, tier: 3, entry: 0, wreckAge: 24, alive: new Set(), shutterOpen: false },
          { phase: 2, tier: 3, entry: 0, wreckAge: 96, alive: new Set(), shutterOpen: false },
          { phase: 2, tier: 3, entry: 0, wreckAge: 126, alive: new Set(), shutterOpen: false },
        ];
        for (let sIdx = 0; sIdx < scenarios.length; sIdx++) {
          const sc = scenarios[sIdx]!;
          for (let step = 0; step < 36; step++) {
            const tick = sIdx * 100 + step * 5;
            const state: BossOverlayState = {
              time: tick + 0.25,
              tick,
              phaseIndex: sc.phase,
              scarTier: sc.tier,
              entryTicksLeft: sc.entry,
              wreckAge: sc.wreckAge,
              x: 135,
              y: 96,
              partAlive: (partId: string) => sc.wreckAge < 0 && sc.alive.has(partId),
              partShutterOpen: (partId: string) => sc.wreckAge < 0 && sc.shutterOpen && sc.alive.has(partId),
              partInfo: (partId: string) => (partId.endsWith('_pod_l') ? { dx: -52, dy: 14, hpFrac: 0.5 } : null),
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
                expect(byId.get(o.id)!.silhouette, `${o.id} shadow requires silhouette`).toBe(true);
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

  it('cross-boss gates: distinct fracture slopes, unique damage stamp pixel counts, S9 pod-wreck tracking & stateless S10 overlay', () => {
    expect(new Set(CASES.map((c) => c.fractureSlope)).size).toBe(4);
    expect(dmgCountsByTier[1].size, 'unique dmg_1 px counts across S7-S10').toBe(4);
    expect(dmgCountsByTier[2].size, 'unique dmg_2 px counts across S7-S10').toBe(4);
    expect(dmgCountsByTier[3].size, 'unique dmg_3 px counts across S7-S10').toBe(4);

    // S9 sliding pod wreck fire tracks last-live pod X from ctx.partInfo (never snaps back from -52 to -44).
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
      partAlive: (id) => id !== 'boss_s9_aegis_monolith_pod_l',
      partInfo: (id) => (id === 'boss_s9_aegis_monolith_pod_l' ? { dx: -52, dy: 14, hpFrac: 0 } : null),
    }, s9Out);
    expect(s9Out.some((o) => o.id.startsWith('v8b_s9_blaze_') && o.x === -52 && o.y === 14)).toBe(true);

    // Zero generic machineOverlay references across all 4 boss rig files, and zero module-level mutable state in S10.
    for (const file of ['s7MagmaBehemoth.ts', 's8StormKraken.ts', 's9AegisMonolith.ts', 's10CrimsonSovereign.ts']) {
      const src = readFileSync(resolve(ROOT, 'src/render/bossVisualsCore', file), 'utf8');
      expect(src, `${file} must not use generic machineOverlay`).not.toContain('machineOverlay');
      expect(src, `${file} must have zero module-level mutable let declarations`).not.toMatch(/^let\s+/m);
    }

    // Interleaved multi-instance determinism test for v8S10Overlay (stateless purity check).
    const stateA: BossOverlayState = {
      time: 120.5, tick: 120, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135, partAlive: () => true,
    };
    const stateB: BossOverlayState = {
      time: 540.5, tick: 540, phaseIndex: 2, scarTier: 3, entryTicksLeft: 0, wreckAge: -1, x: 135, partAlive: () => true,
    };
    const a1: BossOverlaySprite[] = [], a2: BossOverlaySprite[] = [], b1: BossOverlaySprite[] = [];
    v8S10Overlay(stateA, a1);
    v8S10Overlay(stateB, b1);
    v8S10Overlay(stateA, a2);
    expect(a2).toEqual(a1);
  });

  it('S7-S10 tactical dossiers match exact S1-S6 frame palette, inset margins, <=16 colors, S10 gold <=20% & canonical labels', () => {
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
