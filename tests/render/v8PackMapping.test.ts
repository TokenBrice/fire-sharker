// v0.8 data-driven sprite mapping (src/render/sprites/v8Packs.ts): `replaces`, `wreckOf` and `dirSets` resolution on a
// tiny synthetic manifest, plus the direction-frame conventions. No PNGs, no generators.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  loadV8StagePacks,
  resolveV8Mapping,
  stagePackDirsForSector,
  v8DirIndex,
  V8_UNIT_RIGS,
  type V8MappingManifest,
} from '../../src/render/sprites/v8Packs';
import { createHybridSpriteAtlas, type AtlasBakedInput, type SpriteId } from '../../src/render/sprites/atlas';
import { ENEMY_SPLIT_TURRETS, ENEMY_SPRITES } from '../../src/render/renderer';
import { huskKindForEnemyId } from '../../src/render/livingWorld';
import { CONTENT_REGISTRY } from '@content/registry';
import {
  SHUTTER_POSE_SPRITES,
  collectSectorEnemyIds,
  computeStagePackMap,
  loadAllManifests,
  readEnemyHuskMap,
  readEnemySplitTurretMap,
  readEnemySpriteMap,
  readLandmarkPacksBySector,
  readV8UnitRigSpriteTargets,
} from '../../tools/spritegen/genStagePacks.mjs';

const ENEMY_IDS = new Set(['enemy_destroyer', 'enemy_rocket_battery']);
const isEnemyId = (id: string) => ENEMY_IDS.has(id);
const frames = (base: string, n: number) => Array.from({ length: n }, (_, k) => ({ id: `${base}_d${String(k).padStart(2, '0')}` }));

const PACK_A: V8MappingManifest = {
  sprites: [
    { id: 'v8x_tank_hull', replaces: 'enemy_tank_light' },
    ...frames('v8x_tank_turret', 16),
    { id: 'v8x_tank_wreck', wreckOf: 'husk_tank_light' },
    ...frames('v8x_ship_turret', 9),
    ...frames('v8x_ace_mech', 8),
    { id: 'v8x_ship_wreck', wreckOf: 'enemy_destroyer' },
    { id: 'v8x_battery_wreck', wreckOf: 'enemy_rocket_battery' },
    { id: 'v8x_bunker_open', replaces: 'enemy_bunker_open', unknownField: 3 } as V8MappingManifest['sprites'][number],
    ...frames('v8x_broken', 15),
    ...frames('v8x_broken8', 7),
  ],
  dirSets: [
    { base: 'v8x_tank_turret', count: 16, replaces: 'enemy_tank_light_turret' },
    { base: 'v8x_ship_turret', count: 9, replaces: 'enemy_destroyer_turret' },
    { base: 'v8x_ace_mech', count: 8, replaces: 'v8b_s10_ace_live' },
    { base: 'v8x_broken', count: 16, replaces: 'enemy_broken_turret' },
    { base: 'v8x_broken8', count: 8, replaces: 'enemy_broken_ace8' },
    { base: 'v8x_bad_count', count: 12, replaces: 'enemy_whatever' },
    { count: 16, replaces: 'enemy_no_base' },
  ],
};

describe('v0.8 sprite pack mapping', () => {
  const m = resolveV8Mapping([PACK_A], isEnemyId);

  it('replaces: a legacy id resolves to the manifest sprite', () => {
    expect(m.aliases.get('enemy_tank_light')).toBe('v8x_tank_hull');
    expect(m.aliases.get('enemy_bunker_open')).toBe('v8x_bunker_open');
  });

  it('wreckOf: legacy husk ids alias, enemy ids get their own wreck', () => {
    expect(m.aliases.get('husk_tank_light')).toBe('v8x_tank_wreck');
    expect(m.wrecks.get('enemy_destroyer')).toBe('v8x_ship_wreck');
    expect(m.wrecks.get('enemy_rocket_battery')).toBe('v8x_battery_wreck');
    expect(m.aliases.has('enemy_destroyer')).toBe(false);
  });

  it('dirSets: complete sets map the legacy id; the legacy id itself shows the south-facing frame', () => {
    expect(m.dirSets.get('enemy_tank_light_turret')).toEqual({ base: 'v8x_tank_turret', count: 16 });
    expect(m.aliases.get('enemy_tank_light_turret')).toBe('v8x_tank_turret_d08');
    expect(m.dirSets.get('enemy_destroyer_turret')).toEqual({ base: 'v8x_ship_turret', count: 9 });
    expect(m.aliases.get('enemy_destroyer_turret')).toBe('v8x_ship_turret_d04');
    expect(m.dirSets.get('v8b_s10_ace_live')).toEqual({ base: 'v8x_ace_mech', count: 8 });
    expect(m.aliases.get('v8b_s10_ace_live')).toBe('v8x_ace_mech_d04');
  });

  it('incomplete or malformed sets are ignored', () => {
    for (const id of ['enemy_broken_turret', 'enemy_broken_ace8', 'enemy_whatever', 'enemy_no_base']) {
      expect(m.dirSets.has(id), id).toBe(false);
      expect(m.aliases.has(id), id).toBe(false);
    }
  });

  it('later packs override earlier ones; an explicit replaces drops an earlier pack dirSet', () => {
    const later: V8MappingManifest = {
      sprites: [{ id: 'v8y_tank_hull', replaces: 'enemy_tank_light' }, { id: 'v8y_static_turret', replaces: 'enemy_tank_light_turret' }],
    };
    const m2 = resolveV8Mapping([PACK_A, later], isEnemyId);
    expect(m2.aliases.get('enemy_tank_light')).toBe('v8y_tank_hull');
    expect(m2.aliases.get('enemy_tank_light_turret')).toBe('v8y_static_turret');
    expect(m2.dirSets.has('enemy_tank_light_turret')).toBe(false);
    expect(m2.dirSets.has('enemy_destroyer_turret')).toBe(true);
  });

  it('inside one pack an explicit replaces sets the default frame but keeps the dirSet', () => {
    const pack: V8MappingManifest = {
      sprites: [...frames('v8z_t', 16), { id: 'v8z_idle', replaces: 'enemy_t' }],
      dirSets: [{ base: 'v8z_t', count: 16, replaces: 'enemy_t' }],
    };
    const m3 = resolveV8Mapping([pack], isEnemyId);
    expect(m3.aliases.get('enemy_t')).toBe('v8z_idle');
    expect(m3.dirSets.get('enemy_t')?.base).toBe('v8z_t');
  });
});

describe('v0.8 direction frame conventions', () => {
  const deg = (d: number) => (d * Math.PI) / 180;
  // Pixi rotation of a sprite authored facing down: 0 = south, +90° (clockwise) = west, 180° = north, -90° = east.
  it('16 frames: d00 up, clockwise', () => {
    expect(v8DirIndex(16, deg(180))).toBe(0);
    expect(v8DirIndex(16, deg(-180))).toBe(0);
    expect(v8DirIndex(16, deg(-90))).toBe(4);
    expect(v8DirIndex(16, 0)).toBe(8);
    expect(v8DirIndex(16, deg(90))).toBe(12);
    expect(v8DirIndex(16, deg(-157.5))).toBe(1);
    expect(v8DirIndex(16, deg(450))).toBe(12);
  });

  it('8 frames: d00 up, d02 east, d04 south, d06 west, clockwise (matches core-s10-boss ace mech)', () => {
    expect(v8DirIndex(8, deg(180))).toBe(0);
    expect(v8DirIndex(8, deg(-180))).toBe(0);
    expect(v8DirIndex(8, deg(-135))).toBe(1);
    expect(v8DirIndex(8, deg(-90))).toBe(2);
    expect(v8DirIndex(8, deg(-45))).toBe(3);
    expect(v8DirIndex(8, 0)).toBe(4);
    expect(v8DirIndex(8, deg(45))).toBe(5);
    expect(v8DirIndex(8, deg(90))).toBe(6);
    expect(v8DirIndex(8, deg(135))).toBe(7);
    expect(v8DirIndex(8, deg(450))).toBe(6);

    const s10Manifest = JSON.parse(
      readFileSync(resolve(__dirname, '../../assets/sprites/core-s10-boss/manifest.json'), 'utf8'),
    ) as V8MappingManifest;
    const s10Map = resolveV8Mapping([s10Manifest], () => false);
    expect(s10Map.dirSets.get('v8b_s10_ace_live')).toEqual({ base: 'v8b_s10_ace', count: 8 });
    expect(s10Map.aliases.get('v8b_s10_ace_live')).toBe('v8b_s10_ace_d04');
  });

  it('9 frames: d00 west, d04 south, d08 east; the upper half clamps to the nearer end', () => {
    expect(v8DirIndex(9, deg(90))).toBe(0);
    expect(v8DirIndex(9, deg(45))).toBe(2);
    expect(v8DirIndex(9, 0)).toBe(4);
    expect(v8DirIndex(9, deg(-90))).toBe(8);
    expect(v8DirIndex(9, deg(135))).toBe(0);
    expect(v8DirIndex(9, deg(-135))).toBe(8);
    expect(v8DirIndex(9, deg(-270))).toBe(0);
  });
});

describe('v0.8 lazy per-stage pack map (Phase 6)', () => {
  it('packs.json defines corePacks and stagePacks covering all 16 stages', () => {
    const raw = JSON.parse(
      readFileSync(resolve(__dirname, '../../assets/sprites/packs.json'), 'utf8'),
    ) as { packs: string[]; corePacks: string[]; stagePacks: Record<string, string[]> };
    const allPacks = new Set(raw.packs);
    expect(raw.corePacks.length).toBeGreaterThanOrEqual(3);
    for (const p of raw.corePacks) expect(allPacks.has(p), p).toBe(true);
    const expectedSectors = [
      ...Object.keys(CONTENT_REGISTRY.sectors),
      ...Object.keys(CONTENT_REGISTRY.classicSectors ?? {}),
    ];
    expect(expectedSectors).toHaveLength(20);
    for (const sectorId of expectedSectors) {
      const dirs = stagePackDirsForSector(sectorId);
      expect(dirs, sectorId).toEqual(raw.stagePacks[sectorId]);
      expect(dirs.length, sectorId).toBeGreaterThanOrEqual(4);
      expect(dirs.length, `${sectorId} stays lazy (not all 45 packs)`).toBeLessThan(15);
      for (const d of dirs) expect(allPacks.has(d), `${sectorId}:${d}`).toBe(true);
    }
  });

  it('HybridSpriteAtlas resolves aliases into both Core and lazy Sector packs and cleans up on unmount', () => {
    const mk = (id: string, color: number): AtlasBakedInput => ({
      id,
      width: 4,
      height: 4,
      pixelScale: 1,
      anchorX: 0.5,
      anchorY: 0.5,
      layer: 'L2_GroundUnits',
      rgba: new Uint8ClampedArray(4 * 4 * 4).fill(color),
    });
    const core = new Map<string, AtlasBakedInput>([
      ['legacy_player', mk('legacy_player', 10)],
      ['v8_player', mk('v8_player', 20)],
    ]);
    const sector = new Map<string, AtlasBakedInput>([
      ['legacy_boss', mk('legacy_boss', 30)],
      ['v8_boss', mk('v8_boss', 40)],
    ]);
    const hybrid = createHybridSpriteAtlas(core, { includeNormals: false });
    try {
      hybrid.setAliases(new Map([['legacy_player', 'v8_player'], ['legacy_boss', 'v8_boss']]));
      // Before mounting sector, only the core alias is active
      expect(hybrid.has('legacy_player')).toBe(true);
      expect(hybrid.entry('legacy_player' as SpriteId).texture).toBe(hybrid.entry('v8_player' as SpriteId).texture);
      expect(hybrid.has('legacy_boss')).toBe(false);

      // After mounting sector, sector alias resolves cleanly
      hybrid.mountSectorPack('classic_s2', sector);
      expect(hybrid.has('legacy_boss')).toBe(true);
      expect(hybrid.entry('legacy_boss' as SpriteId).texture).toBe(hybrid.entry('v8_boss' as SpriteId).texture);

      // Unmounting sector drops stale sector alias while preserving core alias
      hybrid.unmountSectorPack();
      expect(hybrid.has('legacy_boss')).toBe(false);
      expect(hybrid.has('legacy_player')).toBe(true);
    } finally {
      hybrid.destroy();
    }
  });
});

describe('P1-2: packs.json content sync & per-stage enemy sprite resolution guard', () => {
  const packsJsonPath = resolve(__dirname, '../../assets/sprites/packs.json');

  it('committed assets/sprites/packs.json matches genStagePacks.mjs --check output exactly', async () => {
    const committedText = readFileSync(packsJsonPath, 'utf8');
    const committed = JSON.parse(committedText) as {
      packs: string[];
      corePacks: string[];
      stagePacks: Record<string, string[]>;
    };
    const derived = await computeStagePackMap(CONTENT_REGISTRY);

    expect(committed.corePacks).toEqual(derived.corePacks);
    expect(committed.stagePacks).toEqual(derived.stagePacks);
    expect(
      committedText,
      'assets/sprites/packs.json is out of date; run: node tools/spritegen/genStagePacks.mjs',
    ).toBe(derived.formatted);
  });

  it('genStagePacks finds every runtime unit rig sprite target', () => {
    const parsed = readV8UnitRigSpriteTargets();
    expect(Object.keys(parsed).length).toBeGreaterThan(0);
    const expected: Record<string, string[]> = {};
    for (const [id, rig] of Object.entries(V8_UNIT_RIGS)) {
      if (!rig) continue;
      const targets: string[] = [];
      if (rig.turret) targets.push(rig.turret);
      if (rig.linkedTurret) targets.push(rig.linkedTurret);
      if (rig.pulse) {
        for (let i = 0; i < rig.pulse.count; i++) targets.push(rig.pulse.base + i);
      }
      if (rig.bank) targets.push(rig.bank.from, rig.bank.base + 'bp1', rig.bank.base + 'bm1');
      if (targets.length) expected[id] = targets;
    }
    expect(parsed).toEqual(expected);
  });

  it('genStagePacks source parsers agree 100% with runtime ENEMY_SPRITES, ENEMY_SPLIT_TURRETS, huskKindForEnemyId, and landmark kits', () => {
    expect(readEnemySpriteMap()).toEqual(ENEMY_SPRITES);

    const parsedTurrets = readEnemySplitTurretMap();
    const expectedTurrets: Record<string, string> = {};
    for (const [eid, spec] of Object.entries(ENEMY_SPLIT_TURRETS)) {
      if (spec) expectedTurrets[eid] = spec.id;
    }
    expect(parsedTurrets).toEqual(expectedTurrets);

    const parsedHusks = readEnemyHuskMap();
    for (const eid of Object.keys(CONTENT_REGISTRY.enemies)) {
      expect(parsedHusks[eid] ?? 'none', `huskKindForEnemyId(${eid})`).toBe(huskKindForEnemyId(eid));
    }

    const landmarkPacks = readLandmarkPacksBySector();
    const allSectorIds = [
      ...Object.keys(CONTENT_REGISTRY.sectors),
      ...Object.keys(CONTENT_REGISTRY.classicSectors ?? {}),
    ];
    for (const sid of allSectorIds) {
      expect(landmarkPacks[sid], `landmark pack parsed for ${sid}`).toBeTruthy();
    }
  });

  it('every stage mounts packs that resolve every sprite id, turret, rig frame, wreckOf, and husk for every enemy the stage or its boss can spawn', () => {
    const raw = JSON.parse(readFileSync(packsJsonPath, 'utf8')) as {
      packs: string[];
      corePacks: string[];
      stagePacks: Record<string, string[]>;
    };
    const allManifests = loadAllManifests(raw.packs);
    const manifestByDir = new Map(allManifests.map((m) => [m.dir, m.manifest as V8MappingManifest]));
    const packOrder = new Map(raw.packs.map((d, i) => [d, i]));
    const isEnemy = (id: string) => Object.hasOwn(CONTENT_REGISTRY.enemies, id);
    const eagerMapping = resolveV8Mapping(
      allManifests.map((m) => m.manifest as V8MappingManifest),
      isEnemy,
    );

    const allSectors = [
      ...Object.entries(CONTENT_REGISTRY.sectors),
      ...Object.entries(CONTENT_REGISTRY.classicSectors ?? {}),
    ];
    expect(allSectors).toHaveLength(20);

    const failures: string[] = [];
    for (const [sectorId, sectorDef] of allSectors) {
      const mountedDirs = [...new Set([...raw.corePacks, ...stagePackDirsForSector(sectorId)])].sort(
        (a, b) => (packOrder.get(a) ?? 0) - (packOrder.get(b) ?? 0),
      );
      const mountedManifests = mountedDirs
        .map((d) => manifestByDir.get(d))
        .filter((m): m is V8MappingManifest => m !== undefined);
      const mountedIds = new Set<string>();
      for (const m of mountedManifests) {
        for (const s of m.sprites) mountedIds.add(s.id);
      }
      const mapping = resolveV8Mapping(mountedManifests, isEnemy);
      const resolves = (id: string): boolean => {
        const target = mapping.aliases.get(id) ?? id;
        return mountedIds.has(target);
      };

      // Union of genStagePacks collector and recursive `enemy_*` walk over sector + boss defs so no spawn path escapes.
      const enemyIds = new Set<string>(collectSectorEnemyIds(sectorDef, CONTENT_REGISTRY.bosses));
      const collectEnemyStrings = (o: unknown): void => {
        if (typeof o === 'string') {
          if (o.startsWith('enemy_') && isEnemy(o)) enemyIds.add(o);
        } else if (Array.isArray(o)) {
          for (const x of o) collectEnemyStrings(x);
        } else if (o && typeof o === 'object') {
          for (const v of Object.values(o)) collectEnemyStrings(v);
        }
      };
      collectEnemyStrings(sectorDef);
      const bossId = (sectorDef as { bossId?: string | null }).bossId;
      if (bossId && Object.hasOwn(CONTENT_REGISTRY.bosses, bossId)) {
        collectEnemyStrings(CONTENT_REGISTRY.bosses[bossId as keyof typeof CONTENT_REGISTRY.bosses]);
      }
      expect(enemyIds.size, `${sectorId} has spawnable enemies`).toBeGreaterThan(0);

      for (const eid of enemyIds) {
        if (!isEnemy(eid)) continue;
        const primary = ENEMY_SPRITES[eid] ?? eid;
        const primaryTarget =
          mapping.aliases.get(primary) ??
          (mapping.dirSets.has(primary) || mountedIds.has(primary) ? primary : undefined);
        if (!primaryTarget || (!mountedIds.has(primaryTarget) && !mapping.dirSets.has(primary))) {
          failures.push(`${sectorId}: ${eid} primary sprite '${primary}' unmounted`);
        } else if (eagerMapping.aliases.has(primary) && mapping.aliases.get(primary) !== eagerMapping.aliases.get(primary)) {
          failures.push(
            `${sectorId}: ${eid} primary '${primary}' resolved to '${mapping.aliases.get(primary)}' instead of eager '${eagerMapping.aliases.get(primary)}'`,
          );
        }

        for (const pose of (SHUTTER_POSE_SPRITES as Record<string, readonly string[] | undefined>)[eid] ?? []) {
          if (!resolves(pose)) failures.push(`${sectorId}: ${eid} shutter pose '${pose}' unmounted`);
        }

        const splitTurret = ENEMY_SPLIT_TURRETS[eid];
        if (splitTurret && !resolves(splitTurret.id)) {
          failures.push(`${sectorId}: ${eid} split turret '${splitTurret.id}' unmounted`);
        }

        const rig = V8_UNIT_RIGS[eid];
        if (rig) {
          if (rig.turret && !resolves(rig.turret)) {
            failures.push(`${sectorId}: ${eid} rig turret '${rig.turret}' unmounted`);
          }
          if (rig.linkedTurret && !resolves(rig.linkedTurret)) {
            failures.push(`${sectorId}: ${eid} rig linkedTurret '${rig.linkedTurret}' unmounted`);
          }
          if (rig.pulse) {
            for (let k = 0; k < rig.pulse.count; k++) {
              const fid = `${rig.pulse.base}${k}`;
              if (!mountedIds.has(fid)) failures.push(`${sectorId}: ${eid} pulse frame '${fid}' unmounted`);
            }
          }
          if (rig.bank) {
            for (const fid of [rig.bank.from, `${rig.bank.base}bp1`, `${rig.bank.base}bm1`]) {
              if (!mountedIds.has(fid)) failures.push(`${sectorId}: ${eid} bank frame '${fid}' unmounted`);
            }
          }
          if (rig.props) {
            for (let k = 0; k < rig.props.count; k++) {
              const suffix = `_${k}`;
              const hasAny = [...mountedIds].some((id) => id.startsWith(rig.props!.overlay) && id.endsWith(suffix));
              if (!hasAny) failures.push(`${sectorId}: ${eid} prop overlay '${rig.props.overlay}*${suffix}' unmounted`);
            }
          }
        }

        // Ground enemy wreck: every ground enemy with a non-'none' husk MUST unconditionally resolve to a mounted wreck.
        const enemyDef = CONTENT_REGISTRY.enemies[eid as keyof typeof CONTENT_REGISTRY.enemies] as { layer: string };
        const huskKind = huskKindForEnemyId(eid);
        if (enemyDef.layer === 'ground' && huskKind !== 'none') {
          const wreck = mapping.wrecks.get(eid) ?? mapping.aliases.get(huskKind);
          if (!wreck || !mountedIds.has(wreck)) {
            failures.push(`${sectorId}: ${eid} ground wreck (${huskKind}) unmounted`);
          }
        }
        // Per-enemy wreck (`wreckOf: <enemyId>`)
        if (eagerMapping.wrecks.has(eid)) {
          const w = mapping.wrecks.get(eid);
          if (!w || !mountedIds.has(w)) {
            failures.push(`${sectorId}: ${eid} per-enemy wreckOf '${eagerMapping.wrecks.get(eid)}' unmounted`);
          }
        }

        // Legacy husk (`huskKindForEnemyId(eid)`)
        if (huskKind !== 'none' && eagerMapping.aliases.has(huskKind)) {
          if (!resolves(huskKind)) {
            failures.push(`${sectorId}: ${eid} husk '${huskKind}' (target '${eagerMapping.aliases.get(huskKind)}') unmounted`);
          }
        }
      }
    }

    expect(failures, failures.join('\n')).toEqual([]);
  });

  it('computeStagePackMap explicitly pulls packs for boss-summoned units and legacy husks', async () => {
    const syntheticRegistry = {
      enemies: CONTENT_REGISTRY.enemies,
      bosses: {
        boss_test_summoner: {
          phases: [
            {
              spawnEvents: [],
              summons: [{ enemyId: 'enemy_boss_drone' }],
            },
          ],
          enragePhases: [
            {
              spawnEvents: [{ enemyId: 'enemy_supply_convoy_truck' }],
              summons: [],
            },
          ],
        },
      },
      sectors: {
        sec_synthetic: {
          bossId: 'boss_test_summoner',
          segments: [],
        },
      },
      classicSectors: {},
    };
    const { stagePacks } = await computeStagePackMap(syntheticRegistry);
    // enemy_boss_drone lives in core-a; enemy_supply_convoy_truck + husk_convoy live in c-rail.
    expect(stagePacks.sec_synthetic).toContain('core-a');
    expect(stagePacks.sec_synthetic).toContain('c-rail');
  });
});

it.each(['unmapped', 'constructor', '__proto__'])('ignores unknown sector %s without decoding packs', async id => {
  expect(stagePackDirsForSector(id)).toEqual([]);
  await expect(loadV8StagePacks(id)).resolves.toBeNull();
});

it('clears a previous direction set when only a static replacement is valid', () => {
  const replaces = 'enemy_tank_light_turret';
  const resolved = resolveV8Mapping([PACK_A, {
    sprites: [{ id: 'static_turret', replaces }],
    dirSets: [{ base: 'incomplete', count: 8, replaces }],
  }], isEnemyId);
  expect(resolved.aliases.get(replaces)).toBe('static_turret');
  expect(resolved.dirSets.has(replaces)).toBe(false);
});

it('honours a sector sprite that disables its matching core silhouette', () => {
  const id = 'enemy_tank_light' as SpriteId;
  const sprite: AtlasBakedInput = {
    id, width: 4, height: 4, pixelScale: 1, anchorX: 0.5, anchorY: 0.5,
    layer: 'L2_GroundUnits', silhouette: true, rgba: new Uint8ClampedArray(64).fill(255),
  };
  const atlas = createHybridSpriteAtlas(new Map([[id, sprite]]), { includeNormals: false });
  try {
    expect(atlas.silhouette(id)).not.toBeNull();
    atlas.mountSectorPack('classic_s2', new Map([[id, { ...sprite, silhouette: false }]]));
    expect(atlas.silhouette(id)).toBeNull();
  } finally {
    atlas.destroy();
  }
});
