// v0.8 wave 4 r2 (assets/sprites/core-b): Core sectors 4-6 roster coverage. Every enemy whose first Core appearance is
// in sector 4, 5 or 6 (an enemy belongs to the lowest-numbered sector that spawns it, boss summons included) must have
// every legacy atlas id the renderer draws for it (main sprite, shutter poses, split turret, rig turret, husk/wreck)
// resolved by the v0.8 packs listed in assets/sprites/packs.json, plus direction sets for rotating units. The audit found
// all 14 such enemies already covered by the Classic roll-out packs, so core-b ships no sprites (MAPPING.md); if it
// ever gains a manifest, the schema checks below apply. Reads committed manifests only; never runs a generator.

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOSSES } from '../../src/content/bosses';
import { ENEMIES } from '../../src/content/enemies';
import { SECTOR_1 } from '../../src/content/sectors/sector1';
import { SECTOR_2 } from '../../src/content/sectors/sector2';
import { SECTOR_3 } from '../../src/content/sectors/sector3';
import { SECTOR_4 } from '../../src/content/sectors/sector4';
import { SECTOR_5 } from '../../src/content/sectors/sector5';
import { SECTOR_6 } from '../../src/content/sectors/sector6';
import { huskKindForEnemyId } from '../../src/render/livingWorld';
import { resolveV8Mapping, V8_UNIT_RIGS, type V8MappingManifest } from '../../src/render/sprites/v8Packs';

const ROOT = resolve(__dirname, '../..');
const DIR = resolve(ROOT, 'assets/sprites/core-b');

interface Legacy {
  /** ENEMY_SPRITES id(s) in renderer.ts (shutter bunkers draw three poses). */
  readonly main: readonly string[];
  /** ENEMY_SPLIT_TURRETS id in renderer.ts. */
  readonly turret?: string;
  /** In ROTATING_ENEMIES (faceVelocity): needs a 16-frame direction set. */
  readonly rotating?: boolean;
}

/** The Core S4-S6 roster (first appearance in sector 4, 5 or 6) and the legacy ids each one draws. */
const LEGACY: Readonly<Record<string, Legacy>> = {
  // Sector 4, Scorched Dune Bastion
  enemy_dune_skimmer: { main: ['enemy_dune_skimmer'], rotating: true },
  enemy_mirage_ace: { main: ['enemy_mirage_ace'], rotating: true },
  enemy_rocket_battery: { main: ['enemy_rocket_battery'], turret: 'enemy_rocket_battery_pod' },
  enemy_desert_shutter_bunker: { main: ['enemy_desert_bunker_closed', 'enemy_desert_bunker_half', 'enemy_desert_bunker_open'] },
  enemy_desert_convoy: { main: ['enemy_desert_convoy'], rotating: true },
  // Sector 5, Frostbound Perimeter
  enemy_cryo_interceptor: { main: ['enemy_cryo_interceptor'], rotating: true },
  enemy_cryo_mine_drone: { main: ['enemy_cryo_mine_drone'] },
  enemy_glacier_gunship: { main: ['enemy_glacier_gunship'] },
  enemy_turret_grid_node: { main: ['enemy_turret_grid_node'], turret: 'enemy_turret_grid_node_gun' },
  enemy_radar_spire: { main: ['enemy_radar_spire'] },
  // Sector 6, Sky Citadel
  enemy_aegis_ace: { main: ['enemy_aegis_ace'], rotating: true },
  enemy_citadel_rail_drone: { main: ['enemy_citadel_rail_drone'] },
  enemy_sky_frigate: { main: ['enemy_sky_frigate'] },
  enemy_citadel_flak_turret: { main: ['enemy_citadel_flak_turret'], turret: 'enemy_citadel_flak_turret_gun' },
};

const SECTORS = [SECTOR_1, SECTOR_2, SECTOR_3, SECTOR_4, SECTOR_5, SECTOR_6];

/** Enemy ids a sector spawns: its events (incl. linked turrets) and its boss's summons. */
function spawnedBy(sector: (typeof SECTORS)[number]): Set<string> {
  const text = JSON.stringify(sector.segments) + JSON.stringify(BOSSES[sector.bossId as keyof typeof BOSSES] ?? {});
  return new Set([...text.matchAll(/"(enemy_[a-z0-9_]+)"/g)].map((m) => m[1]!).filter((id) => Object.hasOwn(ENEMIES, id)));
}

interface PackManifest extends V8MappingManifest {
  readonly version: number;
  readonly image: string;
  readonly sprites: readonly { id: string; replaces?: unknown; wreckOf?: unknown; pixelScale?: number; layer?: string; w?: number; h?: number }[];
}

const PACKS = (JSON.parse(readFileSync(resolve(ROOT, 'assets/sprites/packs.json'), 'utf8')) as { packs: string[] }).packs;
const loaded: { dir: string; m: PackManifest }[] = [];
for (const dir of PACKS) {
  const f = resolve(ROOT, 'assets/sprites', dir, 'manifest.json');
  if (existsSync(f)) loaded.push({ dir, m: JSON.parse(readFileSync(f, 'utf8')) as PackManifest });
}
const mapping = resolveV8Mapping(
  loaded.map((p) => p.m),
  (id) => Object.hasOwn(ENEMIES, id),
);
const spriteIds = new Set(loaded.flatMap((p) => p.m.sprites.map((s) => s.id)));
const RENDERER = readFileSync(resolve(ROOT, 'src/render/renderer.ts'), 'utf8');

describe('v0.8 core-b: Core S4-S6 roster coverage', () => {
  it('the S4-S6 first-appearance roster is exactly the audited list', () => {
    const first = new Map<string, number>();
    SECTORS.forEach((s, i) => {
      for (const id of spawnedBy(s)) if (!first.has(id)) first.set(id, i + 1);
    });
    const late = [...first].filter(([, n]) => n >= 4).map(([id]) => id).sort();
    expect(late).toEqual(Object.keys(LEGACY).sort());
  });

  it('the legacy ids in the audit match the renderer and the husk table', () => {
    for (const [enemy, l] of Object.entries(LEGACY)) {
      if (l.main.length === 1) expect(RENDERER.includes(`  ${enemy}: '${l.main[0]}',`), `ENEMY_SPRITES.${enemy}`).toBe(true);
      for (const id of l.main) expect(RENDERER.includes(`'${id}'`), `${enemy} draws ${id}`).toBe(true);
      if (l.turret) expect(RENDERER.includes(`  ${enemy}: { id: '${l.turret}'`), `ENEMY_SPLIT_TURRETS.${enemy}`).toBe(true);
    }
    const rotating = RENDERER.slice(RENDERER.indexOf('const ROTATING_ENEMIES'), RENDERER.indexOf('const SEA_WAKE_ENEMIES'));
    for (const [enemy, l] of Object.entries(LEGACY)) expect(rotating.includes(`'${enemy}'`), enemy).toBe(Boolean(l.rotating));
  });

  it('every legacy sprite id resolves to a v0.8 sprite that exists', () => {
    for (const [enemy, l] of Object.entries(LEGACY)) {
      for (const id of [...l.main, ...(l.turret ? [l.turret] : [])]) {
        const to = mapping.aliases.get(id);
        expect(to, `${enemy}: ${id}`).toBeDefined();
        expect(spriteIds.has(to!), `${enemy}: ${id} -> ${to}`).toBe(true);
      }
    }
  });

  it('rotating units and split turrets use 16-frame direction sets (no runtime rotation)', () => {
    for (const [enemy, l] of Object.entries(LEGACY)) {
      if (l.rotating) expect(mapping.dirSets.get(l.main[0]!)?.count, enemy).toBe(16);
      if (l.turret) expect(mapping.dirSets.get(l.turret)?.count, `${enemy} turret`).toBe(16);
    }
  });

  it('every ground unit that leaves a husk has a v0.8 wreck', () => {
    for (const enemy of Object.keys(LEGACY)) {
      const def = ENEMIES[enemy as keyof typeof ENEMIES];
      const husk = huskKindForEnemyId(enemy);
      if (def.layer !== 'ground') continue;
      expect(husk, enemy).not.toBe('none');
      const wreck = mapping.wrecks.get(enemy) ?? mapping.aliases.get(husk);
      expect(wreck, `${enemy} (${husk})`).toBeDefined();
      expect(spriteIds.has(wreck!), `${enemy} -> ${wreck}`).toBe(true);
    }
  });

  it('rig-only parts (turrets, pulse loops, bank frames) are present', () => {
    const frigate = V8_UNIT_RIGS.enemy_sky_frigate;
    expect(frigate?.turret).toBeDefined();
    expect(mapping.dirSets.get(frigate!.turret!)?.count).toBe(16);
    for (const enemy of ['enemy_cryo_mine_drone', 'enemy_radar_spire', 'enemy_citadel_rail_drone']) {
      const pulse = V8_UNIT_RIGS[enemy]?.pulse;
      expect(pulse, enemy).toBeDefined();
      for (let n = 0; n < pulse!.count; n++) expect(spriteIds.has(`${pulse!.base}${n}`), `${enemy} ${n}`).toBe(true);
    }
    const bank = V8_UNIT_RIGS.enemy_glacier_gunship?.bank;
    expect(bank).toBeDefined();
    for (const s of ['bm1', 'bp1']) expect(spriteIds.has(`${bank!.base}${s}`), s).toBe(true);
  });

  it('core-b documents the audit; any manifest it gains is schema v1 at 1 art px', () => {
    const md = readFileSync(resolve(DIR, 'MAPPING.md'), 'utf8');
    for (const enemy of Object.keys(LEGACY)) expect(md, enemy).toContain(`\`${enemy}\``);
    const f = resolve(DIR, 'manifest.json');
    if (!existsSync(f)) return;
    const m = JSON.parse(readFileSync(f, 'utf8')) as PackManifest;
    expect(m.version).toBe(1);
    expect(existsSync(resolve(DIR, m.image))).toBe(true);
    for (const s of m.sprites) {
      expect(s.pixelScale, s.id).toBe(1);
      expect(s.id, s.id).toMatch(/^v8[ls]_/);
    }
  });
});
