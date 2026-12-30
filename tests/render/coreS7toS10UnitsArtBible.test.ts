// Art-bible + asset-hash + wreckOf + V8_UNIT_RIGS + deterministic `--check` QA gate (D-081)
// for all 4 Core Sectors 7–10 bespoke NB3 unit packs:
//   - core-s7-units  (Volcanic Caldera — 7 bespoke enemies, 37 sprites)
//   - core-s8-units  (Tempest Trench   — 7 bespoke enemies, 30 sprites)
//   - core-s9-units  (Iron Bastion     — 14 bespoke enemies/props/convoy cars, 35 sprites)
//   - core-s10-units (Apex Overlord    — 7 bespoke enemies/mid-bosses, 25 sprites)

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENEMIES } from '@content/enemies';
import { CORE_S7_ENEMIES } from '@content/enemies/coreS7';
import { CORE_S8_ENEMIES } from '@content/enemies/coreS8';
import { CORE_S9_ENEMIES } from '@content/enemies/coreS9';
import { CORE_S10_ENEMIES } from '@content/enemies/coreS10';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { ENEMY_SPRITES } from '@render/renderer';
import { V8_UNIT_RIGS, resolveV8Mapping, type V8MappingManifest } from '@render/sprites/v8Packs';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const UNITS = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/units.json'), 'utf8')) as Record<string, unknown>;
const OUTLINE = (UNITS.shared as { outline: string }).outline.toLowerCase();
const ALLOWED = new Set<string>([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v as string[]) ALLOWED.add(c.toLowerCase());
}

const AUDIT_PATHS: readonly (readonly [string, ColorMatrix | null])[] = [
  ['raw', null],
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX],
];

it('keeps every units.json ramp safe across all five bullet-band audit paths', () => {
  for (const col of ALLOWED) {
    const rgb = parseInt(col.slice(1), 16);
    const r = rgb >> 16, g = (rgb >> 8) & 255, b = rgb & 255;
    for (const [pathName, mat] of AUDIT_PATHS) {
      const [mr, mg, mb] = mat ? applyColorMatrix(mat, r, g, b) : [r, g, b];
      expect(isInForbiddenBulletBand(mr, mg, mb), `${col} ${pathName}`).toBe(false);
    }
  }
});

interface UnitEntry {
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
  replaces?: string;
  wreckOf?: string;
}

interface UnitManifest {
  version: number;
  generator: string;
  image: string;
  imageSha256: string;
  dirSets?: { base: string; count: 8 | 9 | 16; replaces: string }[];
  sprites: UnitEntry[];
}

interface UnitPackCase {
  readonly stage: 7 | 8 | 9 | 10;
  readonly dir: string;
  readonly prefix: string;
  readonly builderScript: string;
  readonly manifestSha: string;
  readonly expectedImageSha: string;
  readonly expectedSpriteCount: number;
  readonly enemyIds: readonly string[];
  readonly expectedRigEnemyIds: readonly string[];
  readonly expectedDirSets: readonly { readonly base: string; readonly count: 8 | 9 | 16; readonly replaces: string }[];
}

const UNIT_PACKS: readonly UnitPackCase[] = [
  {
    stage: 7,
    dir: 'core-s7-units',
    prefix: 'v8u_s7_',
    builderScript: 'tools/artgen/enemies/build_nb3_core_s7_units.mjs',
    manifestSha: 'fcab13bc532ec97190ea94008cc35210d82044dfd8701e317c33be8fc5e0ccb8',
    expectedImageSha: '998506b11b6ee688cef95eb16c1556cf37300a16b8100a15d169b6405c9497a7',
    expectedSpriteCount: 37,
    enemyIds: Object.keys(CORE_S7_ENEMIES),
    expectedRigEnemyIds: ['enemy_pyro_cluster_pod'],
    expectedDirSets: [{ base: 'v8u_s7_cinder_kamikaze', count: 16, replaces: 'enemy_cinder_kamikaze' }],
  },
  {
    stage: 8,
    dir: 'core-s8-units',
    prefix: 'v8u_s8_',
    builderScript: 'tools/artgen/enemies/build_nb3_core_s8_units.mjs',
    manifestSha: '667cd73345cbcc0ad7132718f4ccd2b112b7c733ef353137b6143e9d4daded55',
    expectedImageSha: 'b2adba9a3b5c5c52a932228921e9684d892f0da2bae86309d599de54b088615b',
    expectedSpriteCount: 30,
    enemyIds: Object.keys(CORE_S8_ENEMIES),
    expectedRigEnemyIds: ['enemy_squall_vortex_pod', 'enemy_storm_buoy', 'enemy_storm_skiff'],
    expectedDirSets: [],
  },
  {
    stage: 9,
    dir: 'core-s9-units',
    prefix: 'v8u_s9_',
    builderScript: 'tools/artgen/enemies/build_nb3_core_s9_units.mjs',
    manifestSha: 'c3bc5b734d9353cee7f38ef2d1e75e883c22d92040619231d28fe8e8a9a68bdc',
    expectedImageSha: '6534e67aad994db198bf95dd5a0e5951a48347c3acdacd46cf481b1eab0ce601',
    expectedSpriteCount: 35,
    enemyIds: Object.keys(CORE_S9_ENEMIES),
    expectedRigEnemyIds: ['enemy_bastion_aegis_projector'],
    expectedDirSets: [],
  },
  {
    stage: 10,
    dir: 'core-s10-units',
    prefix: 'v8u_s10_',
    builderScript: 'tools/artgen/enemies/build_nb3_core_s10_units.mjs',
    manifestSha: 'a89e70c1050839f6a55cb1d6fb3328b7887f7afd9e0748cdd61587a9ebec5273',
    expectedImageSha: 'bc6d33320df4e3a3d788ec8d5af440714e4c3ee92715196ea77421c0308cc968',
    expectedSpriteCount: 25,
    enemyIds: Object.keys(CORE_S10_ENEMIES),
    expectedRigEnemyIds: ['enemy_sovereign_royal_guard', 'enemy_sovereign_prism_relay', 'enemy_triarchy_ace'],
    expectedDirSets: [],
  },
];

const hex = (r: number, g: number, b: number) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
const luma601 = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

function loadUnitPack(dir: string) {
  const packDir = resolve(ROOT, 'assets/sprites', dir);
  const manifestRaw = readFileSync(resolve(packDir, 'manifest.json'));
  const manifest = JSON.parse(manifestRaw.toString('utf8')) as UnitManifest;
  const pngRaw = readFileSync(resolve(packDir, manifest.image));
  const sheet = decodePng(pngRaw);
  const byId = new Map(manifest.sprites.map((e) => [e.id, e]));
  return { packDir, manifestRaw, manifest, pngRaw, sheet, byId };
}

function inspectSprite(sheet: { width: number; data: Uint8Array }, e: UnitEntry) {
  const px = (x: number, y: number): [number, number, number, number] => {
    if (x < 0 || y < 0 || x >= e.w || y >= e.h) return [0, 0, 0, 0];
    const i = ((e.y + y) * sheet.width + e.x + x) * 4;
    return [sheet.data[i]!, sheet.data[i + 1]!, sheet.data[i + 2]!, sheet.data[i + 3]!];
  };
  const colours = new Map<string, { r: number; g: number; b: number; x: number; y: number }>();
  let opaque = 0;
  let semi = 0;
  let orphans4 = 0;
  let orphans8 = 0;
  let lumSum = 0;
  for (let y = 0; y < e.h; y++) {
    for (let x = 0; x < e.w; x++) {
      const [r, g, b, a] = px(x, y);
      if (!a) continue;
      if (a !== 255) semi++;
      opaque++;
      lumSum += luma601(r, g, b);
      const hx = hex(r, g, b);
      if (!colours.has(hx)) colours.set(hx, { r, g, b, x, y });
      let same4 = false;
      let same8 = false;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oy) continue;
          const q = px(x + ox, y + oy);
          if (q[3] && q[0] === r && q[1] === g && q[2] === b) {
            same8 = true;
            if (ox === 0 || oy === 0) same4 = true;
          }
        }
      }
      if (!same4) orphans4++;
      if (!same8) orphans8++;
    }
  }
  return {
    colours,
    opaque,
    semi,
    orphans4,
    orphans8,
    meanLuma: lumSum / Math.max(1, opaque),
  };
}

describe('Core Sectors 7–10 Bespoke NB3 Unit Packs (D-081) — art-bible, darker wrecks, wreckOf parity, rigs & --check', () => {
  const isEnemyId = (id: string) => Object.hasOwn(ENEMIES, id);

  for (const pack of UNIT_PACKS) {
    describe(`${pack.dir} (Core Sector ${pack.stage})`, () => {
      const { packDir, manifestRaw, manifest, pngRaw, sheet, byId } = loadUnitPack(pack.dir);
      const mapping = resolveV8Mapping([manifest as unknown as V8MappingManifest], isEnemyId);

      it('has valid v1 manifest schema, MAPPING.md, committed 1x NB3 sources, exact manifest + sheet SHA-256 & complete dirSets', () => {
        expect(existsSync(resolve(packDir, 'MAPPING.md')), `${pack.dir}/MAPPING.md exists`).toBe(true);
        const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
        expect(sha(pngRaw)).toBe(manifest.imageSha256);
        expect(sha(manifestRaw), `${pack.dir}/manifest.json`).toBe(pack.manifestSha);
        expect(sha(pngRaw), `${pack.dir}/${manifest.image}`).toBe(pack.expectedImageSha);
        expect(manifest.version).toBe(1);
        expect(sheet.width).toBeLessThanOrEqual(512);
        expect(sheet.height).toBeLessThanOrEqual(512);
        expect(manifest.sprites).toHaveLength(pack.expectedSpriteCount);

        const ids = new Set<string>();
        for (const e of manifest.sprites) {
          expect(e.id.startsWith(pack.prefix), e.id).toBe(true);
          expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
          ids.add(e.id);
          expect(e.pixelScale).toBe(1);
          expect(RENDER_LAYERS as readonly string[], `${e.id} layer ${e.layer}`).toContain(e.layer);
          expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
          expect(e.x).toBeGreaterThanOrEqual(0);
          expect(e.y).toBeGreaterThanOrEqual(0);
          expect(e.x + e.w).toBeLessThanOrEqual(sheet.width);
          expect(e.y + e.h).toBeLessThanOrEqual(sheet.height);
          expect(
            existsSync(resolve(packDir, 'sources', `nb3_${e.id}.png`)),
            `${pack.dir}/sources/nb3_${e.id}.png committed`,
          ).toBe(true);
        }

        for (const ds of manifest.dirSets ?? []) {
          expect([8, 9, 16]).toContain(ds.count);
          expect(mapping.dirSets.get(ds.replaces)).toEqual({ base: ds.base, count: ds.count });
          for (let i = 0; i < ds.count; i++) {
            expect(byId.has(`${ds.base}_d${String(i).padStart(2, '0')}`), `${ds.base} frame ${i}`).toBe(true);
          }
        }
        for (const exp of pack.expectedDirSets) {
          expect(mapping.dirSets.get(exp.replaces)).toEqual({ base: exp.base, count: exp.count });
        }
      });

      it('passes binary alpha, <=16 units.json colors, 0 orphans (4- and 8-connected) & 0 forbidden magenta across 5 CVD paths', () => {
        for (const e of manifest.sprites) {
          const st = inspectSprite(sheet, e);
          expect(st.opaque, `${e.id} non-empty`).toBeGreaterThan(0);
          expect(st.semi, `${e.id} binary alpha (0 semi-alpha)`).toBe(0);
          expect(st.orphans4, `${e.id} 0 4-connected orphans`).toBe(0);
          expect(st.orphans8, `${e.id} 0 8-connected orphans`).toBe(0);
          expect(st.colours.size, `${e.id} <= 16 colors`).toBeLessThanOrEqual(16);
          // CVD is pointwise. Retain the first occurrence of each colour for diagnostics.
          for (const [col, { r, g, b, x, y }] of st.colours) {
            expect(ALLOWED.has(col), `${e.id} off-palette ${col}`).toBe(true);
            for (const [pathName, mat] of AUDIT_PATHS) {
              const [mr, mg, mb] = mat ? applyColorMatrix(mat, r, g, b) : [r, g, b];
              expect(isInForbiddenBulletBand(mr, mg, mb), `${e.id} ${pathName} (${x},${y})`).toBe(false);
            }
          }
        }
      });

      it('enforces darker wrecks, 100% per-enemy wreckOf parity, and complete V8_UNIT_RIGS pulse/bank frame resolution', () => {
        const wreckEntries = manifest.sprites.filter((e) => e.id.endsWith('_wreck') || e.tags.includes('wreck'));
        expect(wreckEntries.length, `${pack.dir} has wreck sprites for every bespoke enemy`).toBe(pack.enemyIds.length);

        const mappedWreckEnemies = new Set<string>();
        for (const w of wreckEntries) {
          expect(w.silhouette, `${w.id} wreck silhouette === false`).toBe(false);
          expect(typeof w.wreckOf, `${w.id} declares wreckOf`).toBe('string');
          expect(isEnemyId(w.wreckOf!), `${w.id} wreckOf '${w.wreckOf}' is a registered EnemyId`).toBe(true);
          expect(mappedWreckEnemies.has(w.wreckOf!), `duplicate wreckOf '${w.wreckOf}'`).toBe(false);
          mappedWreckEnemies.add(w.wreckOf!);
        }

        for (const eid of pack.enemyIds) {
          const primaryKey = ENEMY_SPRITES[eid];
          expect(primaryKey, `${eid} mapped in ENEMY_SPRITES`).toBeTruthy();
          const resolvedPrimary = mapping.aliases.get(primaryKey!) ?? primaryKey!;
          const liveEntry = byId.get(resolvedPrimary);
          expect(liveEntry, `${eid} primary '${primaryKey}' resolves in ${pack.dir}`).toBeDefined();

          const wreckId = mapping.wrecks.get(eid);
          expect(wreckId, `${eid} resolves bespoke per-enemy wreckOf in ${pack.dir}`).toBeTruthy();
          const wreckEntry = byId.get(wreckId!);
          expect(wreckEntry, `${eid} wreck '${wreckId}' exists in ${pack.dir}`).toBeDefined();

          const liveStats = inspectSprite(sheet, liveEntry!);
          const wreckStats = inspectSprite(sheet, wreckEntry!);
          expect(
            wreckStats.meanLuma,
            `${wreckId} (${wreckStats.meanLuma.toFixed(1)}) strictly darker than ${resolvedPrimary} (${liveStats.meanLuma.toFixed(1)})`,
          ).toBeLessThan(liveStats.meanLuma);
        }

        // Verify animated/banked V8_UNIT_RIGS entries resolve every pulse/bank frame inside this pack.
        for (const eid of pack.expectedRigEnemyIds) {
          const rig = V8_UNIT_RIGS[eid];
          expect(rig, `${eid} registered in V8_UNIT_RIGS`).toBeDefined();
          expect(Boolean(rig?.pulse || rig?.bank), `${eid} defines pulse or bank rig`).toBe(true);
          if (rig?.pulse) {
            for (let k = 0; k < rig.pulse.count; k++) {
              expect(byId.has(`${rig.pulse.base}${k}`), `${eid} pulse frame ${rig.pulse.base}${k}`).toBe(true);
            }
          }
          if (rig?.bank) {
            expect(byId.has(rig.bank.from), `${eid} bank base ${rig.bank.from}`).toBe(true);
            expect(byId.has(`${rig.bank.base}bm1`), `${eid} bank left ${rig.bank.base}bm1`).toBe(true);
            expect(byId.has(`${rig.bank.base}bp1`), `${eid} bank right ${rig.bank.base}bp1`).toBe(true);
          }
        }
      });

      it('passes deterministic offline `--check` builder verification', () => {
        const out = execFileSync(process.execPath, [resolve(ROOT, pack.builderScript), '--check'], {
          cwd: ROOT,
          encoding: 'utf8',
        });
        expect(out.length).toBeGreaterThan(0);
      });
    });
  }
});
