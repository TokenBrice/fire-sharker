// Wave 11 v8 audit probe: per-stage "every spawnable enemy resolves to a mounted v0.8 sprite (and wreck)" —
// the v0.8 replacement for the deleted heavySprites/classicBossVisuals "ZERO fallbacks" guards.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CONTENT_REGISTRY } from '@content/registry';
import { ENEMY_SPRITES } from '@render/renderer';
import { huskKindForEnemyId } from '@render/livingWorld';
import { resolveV8Mapping, stagePackDirsForSector, type V8MappingManifest } from '@render/sprites/v8Packs';

const ROOT = resolve(__dirname, '../../../../../..');
const packsJson = JSON.parse(readFileSync(resolve(ROOT, 'assets/sprites/packs.json'), 'utf8')) as { corePacks: string[] };
const manifest = (dir: string): V8MappingManifest | null => {
  const f = resolve(ROOT, 'assets/sprites', dir, 'manifest.json');
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as V8MappingManifest) : null;
};
const collect = (o: unknown, out: Set<string>): Set<string> => {
  if (typeof o === 'string') { if (o.startsWith('enemy_')) out.add(o); }
  else if (Array.isArray(o)) o.forEach((x) => collect(x, out));
  else if (o && typeof o === 'object') Object.values(o).forEach((v) => collect(v, out));
  return out;
};

describe('per-stage v0.8 enemy sprite resolution (corePacks ∪ stagePacks[stage])', () => {
  const sectors = [...Object.entries(CONTENT_REGISTRY.sectors), ...Object.entries(CONTENT_REGISTRY.classicSectors ?? {})];
  it('covers 16 stages', () => expect(sectors).toHaveLength(16));
  for (const [sid, def] of sectors) {
    it(`${sid}: every spawnable enemy and its wreck resolve to a mounted pack sprite`, () => {
      const dirs = [...packsJson.corePacks, ...stagePackDirsForSector(sid)];
      const mans = dirs.map(manifest).filter((m): m is V8MappingManifest => m !== null);
      const ids = new Set(mans.flatMap((m) => m.sprites.map((s) => s.id)));
      const mapping = resolveV8Mapping(mans, (id) => Object.hasOwn(CONTENT_REGISTRY.enemies, id));
      const spawned = collect(def, new Set());
      const d = def as { bossId: string | null };
      if (d.bossId) collect(CONTENT_REGISTRY.bosses[d.bossId as keyof typeof CONTENT_REGISTRY.bosses], spawned);
      const missing: string[] = [];
      for (const e of spawned) {
        if (!Object.hasOwn(CONTENT_REGISTRY.enemies, e)) continue;
        const legacy = ENEMY_SPRITES[e] ?? e;
        const target = mapping.aliases.get(legacy) ?? (mapping.dirSets.has(legacy) ? legacy : undefined);
        if (!target || (!ids.has(target) && !mapping.dirSets.has(legacy))) missing.push(`${e} sprite(${legacy})`);
        // Husks are spawned only for ground deaths (livingWorld.resolveDeadGroundEnemyId) and never for 'none'.
        const def = CONTENT_REGISTRY.enemies[e as keyof typeof CONTENT_REGISTRY.enemies] as { layer: string };
        if (def.layer !== 'ground' || huskKindForEnemyId(e) === 'none') continue;
        const wreck = mapping.wrecks.get(e) ?? mapping.aliases.get(huskKindForEnemyId(e));
        if (!wreck || !ids.has(wreck)) missing.push(`${e} wreck(${huskKindForEnemyId(e)})`);
      }
      expect(spawned.size).toBeGreaterThan(0);
      if (missing.length) console.log(sid, JSON.stringify(missing));
      expect(missing).toEqual([]);
    });
  }
});
