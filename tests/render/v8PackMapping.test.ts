// v0.8 data-driven sprite mapping (src/render/sprites/v8Packs.ts): `replaces`, `wreckOf` and `dirSets` resolution on a
// tiny synthetic manifest, plus the direction-frame conventions. No PNGs, no generators.

import { describe, expect, it } from 'vitest';
import { resolveV8Mapping, v8DirIndex, type V8MappingManifest } from '../../src/render/sprites/v8Packs';

const ENEMY_IDS = new Set(['enemy_destroyer', 'enemy_rocket_battery']);
const isEnemyId = (id: string) => ENEMY_IDS.has(id);
const frames = (base: string, n: number) => Array.from({ length: n }, (_, k) => ({ id: `${base}_d${String(k).padStart(2, '0')}` }));

const PACK_A: V8MappingManifest = {
  sprites: [
    { id: 'v8x_tank_hull', replaces: 'enemy_tank_light' },
    ...frames('v8x_tank_turret', 16),
    { id: 'v8x_tank_wreck', wreckOf: 'husk_tank_light' },
    ...frames('v8x_ship_turret', 9),
    { id: 'v8x_ship_wreck', wreckOf: 'enemy_destroyer' },
    { id: 'v8x_battery_wreck', wreckOf: 'enemy_rocket_battery' },
    { id: 'v8x_bunker_open', replaces: 'enemy_bunker_open', unknownField: 3 } as V8MappingManifest['sprites'][number],
    ...frames('v8x_broken', 15),
  ],
  dirSets: [
    { base: 'v8x_tank_turret', count: 16, replaces: 'enemy_tank_light_turret' },
    { base: 'v8x_ship_turret', count: 9, replaces: 'enemy_destroyer_turret' },
    { base: 'v8x_broken', count: 16, replaces: 'enemy_broken_turret' },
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
  });

  it('incomplete or malformed sets are ignored', () => {
    for (const id of ['enemy_broken_turret', 'enemy_whatever', 'enemy_no_base']) {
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
