// Art-bible + asset-hash + sim-parity QA gate for Core Sectors 7–10 Track L boss packs:
//   - core-s7-boss (`boss_s7_magma_behemoth`)
//   - core-s8-boss (`boss_s8_storm_kraken`)
//   - core-s9-boss (`boss_s9_aegis_monolith`)
//   - core-s10-boss (`boss_s10_crimson_sovereign`)

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
  readonly dir: string;
  readonly prefix: string;
  readonly bossId: BossId;
  readonly spec: BossVisualSpec;
  readonly manifestSha: string;
  readonly imageSha: string;
}

const CASES: readonly BossPackCase[] = [
  {
    dir: 'core-s7-boss',
    prefix: 'v8b_s7_',
    bossId: 'boss_s7_magma_behemoth',
    spec: BOSS_S7_VISUAL_SPEC,
    manifestSha: '605bb9c9fda0fffb1a30db769c5330dbe82d7d82fdc87e6ab7f07392397b0712',
    imageSha: '52068dace9be6fd593baa2366c3ac052f88386d7889c4b509db79bd826904285',
  },
  {
    dir: 'core-s8-boss',
    prefix: 'v8b_s8_',
    bossId: 'boss_s8_storm_kraken',
    spec: BOSS_S8_VISUAL_SPEC,
    manifestSha: 'ee269fbc62edc9473cd2dadcf119e26e5a29705136d81dffe8215973d4f2f104',
    imageSha: '5b35f272fbbf7ede739191e88f8a209c116eab0468cbaaa83ab2bed4f2da5adf',
  },
  {
    dir: 'core-s9-boss',
    prefix: 'v8b_s9_',
    bossId: 'boss_s9_aegis_monolith',
    spec: BOSS_S9_VISUAL_SPEC,
    manifestSha: '4dc5c55e71a7c9bce890f4262e352f85f360daf2ce4ed8c3038906168fa53f13',
    imageSha: 'db48d6790e895743d218598fc04e377a4b7293f40f069e5d0b609b7f3b12b143',
  },
  {
    dir: 'core-s10-boss',
    prefix: 'v8b_s10_',
    bossId: 'boss_s10_crimson_sovereign',
    spec: BOSS_S10_VISUAL_SPEC,
    manifestSha: '602b55dc086d62b99c3206f215ca811a8a958455046509d1590147d83d782cfd',
    imageSha: 'e54bc8ed8252765042260888189b5ed20369a18d38728e9df617d3e4845b83f5',
  },
];

const hex = (r: number, g: number, b: number) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;

describe('Core Sectors 7–10 Track L Boss Packs — art bible, SHA-256 pins & sim parity', () => {
  for (const c of CASES) {
    describe(`${c.dir} (${c.bossId})`, () => {
      const packDir = resolve(ROOT, 'assets/sprites', c.dir);
      const manifestRaw = readFileSync(resolve(packDir, 'manifest.json'));
      const manifest = JSON.parse(manifestRaw.toString('utf8')) as Manifest;
      const pngRaw = readFileSync(resolve(packDir, manifest.image));
      const sheet = decodePng(pngRaw);
      const byId = new Map(manifest.sprites.map((e) => [e.id, e]));
      const mapping = resolveV8Mapping([manifest], () => false);
      const hasResolvedSprite = (id: string): boolean => byId.has(id) || byId.has(mapping.aliases.get(id) ?? '');

      it('matches pinned SHA-256 hashes and valid v1 manifest schema', () => {
        expect(createHash('sha256').update(manifestRaw).digest('hex')).toBe(c.manifestSha);
        expect(createHash('sha256').update(pngRaw).digest('hex')).toBe(c.imageSha);
        expect(manifest.imageSha256).toBe(c.imageSha);
        expect(manifest.version).toBe(1);
        expect(manifest.sprites.length).toBeGreaterThan(40);
        const ids = new Set<string>();
        for (const e of manifest.sprites) {
          expect(e.id.startsWith(c.prefix), e.id).toBe(true);
          expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
          ids.add(e.id);
          expect(e.pixelScale).toBe(1);
          expect(RENDER_LAYERS as readonly string[], `${e.id} layer ${e.layer}`).toContain(e.layer);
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

      it('passes pixel-art palette law: zero semi-alpha, zero off-palette colors, zero forbidden bullet-band pixels across all 5 vision paths', () => {
        const px = (e: Entry, x: number, y: number): [number, number, number, number] => {
          const i = ((e.y + y) * sheet.width + e.x + x) * 4;
          return [sheet.data[i]!, sheet.data[i + 1]!, sheet.data[i + 2]!, sheet.data[i + 3]!];
        };
        for (const e of manifest.sprites) {
          let opaque = 0;
          for (let y = 0; y < e.h; y++) {
            for (let x = 0; x < e.w; x++) {
              const [r, g, b, a] = px(e, x, y);
              if (a === 0) continue;
              opaque++;
              expect(a, `${e.id} (${x},${y}) opaque alpha`).toBe(255);
              expect(ALLOWED.has(hex(r, g, b)), `${e.id} (${x},${y}) palette ${hex(r, g, b)}`).toBe(true);
              for (const [pathName, mat] of AUDIT_PATHS) {
                const [mr, mg, mb] = mat ? applyColorMatrix(mat, r, g, b) : [r, g, b];
                expect(
                  isInForbiddenBulletBand(mr, mg, mb),
                  `${e.id} ${pathName} (${x},${y})`,
                ).toBe(false);
              }
            }
          }
          expect(opaque, `${e.id} non-empty`).toBeGreaterThan(0);
        }
      });

      it('wires getBossVisualSpec with 100% part-ID & offset parity against BOSSES and valid overlay sprite references', () => {
        expect(getBossVisualSpec(c.bossId)).toBe(c.spec);
        const def = BOSSES[c.bossId];
        expect(c.spec.layer).toBe(def.layer);
        expect(byId.has(c.spec.hullSpriteId), `hull ${c.spec.hullSpriteId}`).toBe(true);
        expect(byId.has(c.spec.splitHulkSpriteId), `split ${c.spec.splitHulkSpriteId}`).toBe(true);

        const simParts = def.parts.filter((p) => p.role !== 'core');
        const simCores = def.parts.filter((p) => p.role === 'core');
        expect(c.spec.parts.map((p) => p.partId).sort()).toEqual(simParts.map((p) => p.id).sort());
        expect(c.spec.cores.map((p) => p.corePartId).sort()).toEqual(simCores.map((p) => p.id).sort());

        for (const sp of c.spec.parts) {
          const simP = simParts.find((p) => p.id === sp.partId)!;
          expect(sp.offsetX, `${sp.partId} offsetX`).toBe(simP.offsetXFx / FX_SCALE);
          expect(sp.offsetY, `${sp.partId} offsetY`).toBe(simP.offsetYFx / FX_SCALE);
          expect(hasResolvedSprite(sp.liveSpriteId), `${sp.partId} liveSpriteId ${sp.liveSpriteId}`).toBe(true);
          expect(hasResolvedSprite(sp.wreckedSpriteId), `${sp.partId} wreckedSpriteId ${sp.wreckedSpriteId}`).toBe(true);
        }
        for (const sc of c.spec.cores) {
          const simC = simCores.find((p) => p.id === sc.corePartId)!;
          expect(sc.offsetX, `${sc.corePartId} offsetX`).toBe(simC.offsetXFx / FX_SCALE);
          expect(sc.offsetY, `${sc.corePartId} offsetY`).toBe(simC.offsetYFx / FX_SCALE);
          expect(byId.has(sc.lockedSpriteId), `${sc.corePartId} locked`).toBe(true);
          expect(byId.has(sc.baySpriteId), `${sc.corePartId} bay`).toBe(true);
          expect(byId.has(sc.exposedSpriteId), `${sc.corePartId} exposed`).toBe(true);
          if (sc.shutter) {
            expect(byId.has(sc.shutter.leftSpriteId), `${sc.corePartId} shutter L`).toBe(true);
            expect(byId.has(sc.shutter.rightSpriteId), `${sc.corePartId} shutter R`).toBe(true);
          }
        }

        expect(c.spec.overlay).toBeTypeOf('function');
        const liveParts = new Set<string>(def.parts.map((p) => p.id));
        const phases = Math.max(3, def.phases.length);
        for (let phaseIndex = 0; phaseIndex < phases; phaseIndex++) {
          for (const wreckAge of [-1, 24]) {
            const tick = phaseIndex * 19 + (wreckAge >= 0 ? 7 : 3);
            const state: BossOverlayState = {
              time: tick + 0.25,
              tick,
              phaseIndex,
              scarTier: Math.min(3, phaseIndex),
              entryTicksLeft: 0,
              wreckAge,
              x: 135,
              y: 96,
              partAlive: (partId: string) => wreckAge < 0 && liveParts.has(partId),
              partShutterOpen: (partId: string) => wreckAge < 0 && liveParts.has(partId),
              targetDx: 16,
              targetDy: 120,
            };
            const sprites: BossOverlaySprite[] = [];
            c.spec.overlay!(state, sprites);
            expect(sprites.length, `${c.bossId} p=${phaseIndex} wreckAge=${wreckAge}`).toBeGreaterThan(0);
            for (const s of sprites) {
              expect(hasResolvedSprite(s.id), `${c.bossId} overlay sprite ${s.id}`).toBe(true);
            }
          }
        }
      });
    });
  }
});
