// Art-bible suite for the unit and player-plane packs. The PACKS rows hold the hash pins and the shared contract; the
// describes below hold what only one pack answers to: plane liveries, train coupling, rig loops, the Core Sector 7-10
// wrecks and builders, and the Core Sector 1-6 roster coverage of all listed packs.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import { ENEMIES } from '@content/enemies';
import { CORE_S7_ENEMIES } from '@content/enemies/coreS7';
import { CORE_S8_ENEMIES } from '@content/enemies/coreS8';
import { CORE_S9_ENEMIES } from '@content/enemies/coreS9';
import { CORE_S10_ENEMIES } from '@content/enemies/coreS10';
import { SECTOR_1 } from '@content/sectors/sector1';
import { SECTOR_2 } from '@content/sectors/sector2';
import { SECTOR_3 } from '@content/sectors/sector3';
import { SECTOR_4 } from '@content/sectors/sector4';
import { SECTOR_5 } from '@content/sectors/sector5';
import { SECTOR_6 } from '@content/sectors/sector6';
import { huskKindForEnemyId } from '@render/livingWorld';
import { DESERT_BUNKER_POSES, ENEMY_SPLIT_TURRETS, ENEMY_SPRITES } from '@render/renderer';
import { resolveV8Mapping, V8_UNIT_RIGS, type V8MappingManifest } from '@render/sprites/v8Packs';
import { ROTATING_ENEMIES } from '@render/vfx';
import {
  ALLOWED, bandLeaks, dirIds, type Entry, expectOneFrame, expectPaletteLaw, expectPins, expectSchema, hex, hsv, type Lab,
  labDist, linear, loadPack, loopIds, oklab, OUTLINE, type Pack, type PackPins, replacedIds, ROOT,
} from './support/artBible';

type Range = readonly [number, number];
interface UnitRow extends PackPins {
  readonly prefixes: readonly string[];
  /** No isolated single pixels. */
  readonly noOrphans?: boolean;
  /** Dark-edge fraction, inclusive; `lit`: least top-left light. Both hold for the sprites `edged` accepts (default all). */
  readonly rim?: Range;
  readonly lit?: number;
  readonly edged?: (e: Entry) => boolean;
  /** Sprites whose light is judged; default: those `edged` accepts. */
  readonly litOn?: (e: Entry) => boolean;
  /** Opaque bounding box [w, h] ranges (plan §3.2) of the static or south-facing frame. */
  readonly size?: Readonly<Record<string, readonly [Range, Range]>>;
  /** Legacy atlas ids the pack must take over, and the enemies that get their own wreck. */
  readonly legacy?: readonly string[];
  readonly wrecks?: readonly string[];
  /** Direction sets that must turn in 16 steps, as `legacy id: base`. */
  readonly turns?: Readonly<Record<string, string>>;
}

const ground = (e: Entry): boolean => e.layer === 'L2_GroundUnits';

const PACKS: readonly UnitRow[] = [
  {
    dir: 's2-small',
    manifest: '575960bf85fd20a79c821d6b392c44383600e2c584c8e5966b157735fc6bdf5a',
    image: '30f1b9f7db880a97e2a9cbd2b4d5becf88ea236d231c2d72cc5c96ab2f323239',
    prefixes: ['v8s_'],
  },
  {
    dir: 'c-small',
    manifest: 'fc32238941b74f7f050545d17b8b8159803af4129bc9c7ba266bda410d23801d',
    image: 'c78486fd67d4745370d2c4c9789ebdff0047d42bc2b6d567ab150bf620480bba',
    prefixes: ['v8s_'],
    lit: 0,
    turns: {
      enemy_carrier_ace: 'v8s_carrier_ace',
      enemy_aegis_ace: 'v8s_aegis_ace',
      enemy_cryo_interceptor: 'v8s_cryo_interceptor',
      enemy_foundry_interceptor: 'v8s_foundry_interceptor',
    },
  },
  {
    dir: 'v7-planes-jets',
    manifest: '93f793d057f369e5a3daaf3ab8dd5964fb8dabe93627147ecd727a5d2ff5ae45',
    image: '8f06e2b16e348743d3fd291e08e76910f511701f49254a72e472ba9bd8da226a',
    prefixes: ['v8s_jet_'],
    rim: [0.3, 0.8],
    lit: 0,
    edged: (e) => e.silhouette,
    // Wasp smallest, Lancer long, Shrike wide, Glaive (chakram) agile and forward-swept.
    size: {
      v8s_jet_lancer_p1_b0: [[1, 24], [36, 38]],
      v8s_jet_shrike_p1_b0: [[36, 38], [1, 28]],
      v8s_jet_chakram_p1_b0: [[28, 34], [18, 24]],
    },
  },
  {
    dir: 'v7-planes-props',
    manifest: '7f71bb9a6bdb1d6eb6c2a6329d636ff0dfced51dd4e83780ab0ff9da0962dfd3',
    image: '53f8e25b6ac45ed6fd7fff55897e7e758568488bfaecd9ceb8e5ddd59c621eda',
    prefixes: ['v8s_plane_'],
    rim: [0.3, 1],
    lit: 0,
    edged: (e) => !e.id.includes('_prop_'),
  },
  {
    dir: 'core-a',
    manifest: 'd52ffa265c3e9318b38beb16789c8fb3d3481484beadcbd25550232aa0a93784',
    image: '378c476329a5576a97a86b6c47b41f2cc19df721db243c2fc9c9f1b6cb3a6d64',
    prefixes: ['v8l_', 'v8s_'],
    noOrphans: true,
    rim: [0.35, 0.85],
    lit: 0.08,
    // Train lengths are fixed by renderer.ts FREIGHT_LOCO_HALF_H / FREIGHT_CAR_HALF_H.
    size: {
      v8s_boss_drone_0: [[20, 26], [20, 26]],
      v8l_freight_loco: [[18, 24], [32, 33]],
      v8l_freight_tarp_car: [[18, 24], [28, 29]],
      v8l_freight_tank_car: [[18, 24], [28, 29]],
    },
  },
  {
    dir: 'c-fort',
    manifest: 'ea17a0b226e253f869b3a701d4f6a8bf3450b0c48509ab5b7825b102411dcca4',
    image: '6328877623a855bab782eadfcdab485932c2f9ba51438131b9bfae62f2d24645',
    prefixes: ['v8l_'],
    noOrphans: true,
    rim: [0.35, 0.85],
    lit: 0.08,
    litOn: ground,
    legacy: [
      'enemy_bunker_closed', 'enemy_bunker_half', 'enemy_bunker_open',
      'enemy_coastal_battery', 'enemy_coastal_battery_gun', 'husk_coastal_battery',
      'enemy_citadel_flak_turret', 'enemy_citadel_flak_turret_gun', 'husk_citadel_flak',
      'enemy_turret_grid_node', 'enemy_turret_grid_node_gun', 'husk_turret_grid',
      'enemy_radar_spire', 'husk_radar_spire',
      'enemy_bomb_depot',
      'enemy_destructible_bridge', 'husk_destructible_bridge',
    ],
    wrecks: ['enemy_shutter_bunker', 'enemy_bomb_depot'],
    turns: {
      enemy_coastal_battery_gun: 'v8l_coastal_battery_gun',
      enemy_citadel_flak_turret_gun: 'v8l_citadel_flak_gun',
      enemy_turret_grid_node_gun: 'v8l_grid_node_gun',
    },
    size: {
      v8l_fort_bunker_closed: [[36, 44], [34, 42]],
      v8l_fort_bunker_open: [[36, 44], [34, 42]],
      v8l_coastal_battery_base: [[38, 46], [38, 46]],
      v8l_coastal_battery_gun_d08: [[16, 24], [30, 38]],
      v8l_citadel_flak_base: [[32, 40], [32, 40]],
      v8l_citadel_flak_gun_d08: [[16, 24], [20, 28]],
      v8l_grid_node_base: [[30, 40], [30, 40]],
      v8l_grid_node_gun_d08: [[12, 18], [16, 24]],
      v8l_radar_spire: [[32, 48], [44, 56]], // stepped tower + antenna, oblique lift
      v8l_bomb_depot: [[36, 44], [34, 42]],
      v8l_bridge: [[46, 56], [60, 70]], // north-south span (Classic Stage 5 river runs east-west)
    },
  },
  {
    dir: 'c-rail',
    manifest: 'f1b7caa61bc5f605dc73ed9e683b94a1dd72d9a87d25a829c11ac42a070c4974',
    image: '764ef0255357562113205a4f24921a5d182a4d980ac66f87c58e2325e7cf8dc1',
    prefixes: ['v8l_'],
    noOrphans: true,
    rim: [0.35, 0.85],
    lit: 0.08,
    litOn: ground,
    legacy: [
      'enemy_rail_locomotive', 'enemy_rail_flak_car', 'enemy_rail_flak_turret', 'enemy_rail_cannon_car', 'enemy_rail_cannon_turret', 'husk_rail_car',
      'enemy_citadel_rail_drone',
      'enemy_heavy_crawler', 'enemy_heavy_crawler_turret', 'husk_heavy_crawler',
      'enemy_supply_convoy', 'husk_convoy',
    ],
    wrecks: ['enemy_rail_locomotive', 'enemy_rail_flak_car', 'enemy_rail_cannon_car'],
    size: {
      v8l_rail_locomotive: [[26, 32], [64, 74]],
      v8l_rail_flak_car: [[26, 32], [46, 56]],
      v8l_rail_cannon_car: [[26, 38], [50, 62]],
      v8l_citadel_rail_drone: [[22, 32], [24, 34]],
      v8l_heavy_crawler_hull_d08: [[36, 44], [40, 48]], // kept clear of the heavy landship
      v8l_supply_truck_d08: [[22, 30], [40, 50]],
    },
  },
  {
    dir: 'c-seaair',
    manifest: 'f5caa32c497b59b32e3273f884e2d5f898d5321638e8feb5b710d94ee22dcedd',
    image: 'f52889b18a8235071996a7f9e0901017d6b6d1b0a47f558036ebbbcdeb02a152',
    prefixes: ['v8l_'],
    noOrphans: true,
    rim: [0.35, 0.85],
    lit: 0.08,
    litOn: (e) => e.layer !== 'L1_GroundFX' && !e.tags.includes('prop'),
    legacy: [
      'enemy_sea_convoy', 'enemy_missile_corvette', 'enemy_slag_minelayer', 'enemy_sky_frigate', 'enemy_glacier_gunship',
      'enemy_torpedo_bomber',
    ],
    wrecks: ['enemy_sea_convoy'],
    // The bomber turns to its velocity: a full 16-frame set, never a runtime-rotated sprite.
    turns: { enemy_torpedo_bomber: 'v8l_torpedo_bomber' },
    size: {
      v8l_sea_convoy_hull: [[26, 34], [70, 82]],
      v8l_missile_corvette_hull: [[38, 48], [42, 54]],
      v8l_slag_minelayer: [[44, 54], [34, 42]],
      v8l_sky_frigate_hull: [[70, 84], [96, 112]],
      v8l_glacier_gunship_b0: [[48, 56], [40, 50]],
      v8l_torpedo_bomber_d08: [[36, 44], [28, 40]],
    },
  },
  {
    dir: 's2-ground',
    manifest: 'f6d6365ddaa57cc6bc60fa18bb4e3a809e36d8231f4e9aee23f7f7097d948d93',
    image: '39ab66d69d18ca40a52a5238ca739b39f11ac42048919414bf814ff38e6be5c0',
    prefixes: ['v8l_'],
    noOrphans: true,
    rim: [0.35, 0.85],
    lit: 0.08,
    litOn: ground,
    legacy: [
      'enemy_tank_light', 'enemy_tank_light_turret', 'husk_tank_light',
      'enemy_tank_heavy', 'enemy_tank_heavy_turret', 'husk_tank_heavy',
      'enemy_aa_turret', 'enemy_aa_turret_gun',
      'enemy_rocket_battery', 'enemy_rocket_battery_pod',
      'enemy_gunboat', 'enemy_destroyer', 'enemy_destroyer_turret', 'enemy_heavy_cruiser',
      'enemy_heavy_landship', 'enemy_heavy_turret', 'husk_heavy_landship',
      'enemy_desert_convoy', 'enemy_fuel_depot',
      'enemy_desert_bunker_closed', 'enemy_desert_bunker_half', 'enemy_desert_bunker_open',
      'enemy_destructible_hangar', 'husk_destructible_hangar',
    ],
    wrecks: [
      'enemy_aa_turret', 'enemy_rocket_battery', 'enemy_gunboat', 'enemy_destroyer', 'enemy_heavy_cruiser',
      'enemy_desert_convoy', 'enemy_fuel_depot', 'enemy_desert_shutter_bunker',
    ],
    size: {
      v8l_light_tank_hull_d08: [[24, 30], [28, 34]],
      v8l_heavy_tank_hull_d08: [[34, 44], [40, 46]],
      v8l_patrol_gunboat_hull: [[20, 26], [40, 48]],
      v8l_destroyer_hull: [[36, 44], [92, 100]],
      v8l_heavy_cruiser_hull: [[52, 60], [134, 144]],
      v8l_heavy_landship_hull: [[44, 56], [56, 66]],
      v8l_aa_base: [[32, 40], [32, 40]],
      v8l_rocket_battery_base: [[34, 40], [34, 40]],
      v8l_fuel_depot: [[36, 44], [34, 42]],
      v8l_shutter_bunker_closed: [[34, 42], [32, 42]],
      v8l_hangar: [[48, 60], [40, 50]],
      v8l_convoy_truck_d08: [[20, 28], [38, 44]],
    },
  },
  {
    dir: 's2-air',
    manifest: 'ba4777c35bff46f8aa2a4948ad6c8e8ccb585f0da533b411502017cebbff0d75',
    image: 'cb8521b52a3c0fe4e0eaee46d219263725614b2fd9af8291979a63cbc7c7f7b2',
    prefixes: ['v8l_'],
    noOrphans: true,
    rim: [0.35, 0.85],
    lit: 0.12,
    legacy: ['blimp_red_carrier', 'zeppelin_retrofit', 'enemy_super_bomber', 'enemy_heavy_gunship'],
    size: {
      v8l_blimp_red_carrier: [[40, 56], [44, 58]],
      v8l_zeppelin_retrofit: [[52, 64], [80, 110]],
      v8l_super_bomber_b0: [[72, 100], [60, 72]],
      v8l_heavy_gunship_b0: [[48, 56], [42, 50]],
    },
  },
  {
    dir: 'core-s7-units',
    manifest: 'fcab13bc532ec97190ea94008cc35210d82044dfd8701e317c33be8fc5e0ccb8',
    image: '998506b11b6ee688cef95eb16c1556cf37300a16b8100a15d169b6405c9497a7',
    prefixes: ['v8u_s7_'],
    noOrphans: true,
    turns: { enemy_cinder_kamikaze: 'v8u_s7_cinder_kamikaze' },
  },
  {
    dir: 'core-s8-units',
    manifest: '667cd73345cbcc0ad7132718f4ccd2b112b7c733ef353137b6143e9d4daded55',
    image: 'b2adba9a3b5c5c52a932228921e9684d892f0da2bae86309d599de54b088615b',
    prefixes: ['v8u_s8_'],
    noOrphans: true,
  },
  {
    dir: 'core-s9-units',
    manifest: 'c3bc5b734d9353cee7f38ef2d1e75e883c22d92040619231d28fe8e8a9a68bdc',
    image: '6534e67aad994db198bf95dd5a0e5951a48347c3acdacd46cf481b1eab0ce601',
    prefixes: ['v8u_s9_'],
    noOrphans: true,
  },
  {
    dir: 'core-s10-units',
    manifest: 'a89e70c1050839f6a55cb1d6fb3328b7887f7afd9e0748cdd61587a9ebec5273',
    image: 'bc6d33320df4e3a3d788ec8d5af440714e4c3ee92715196ea77421c0308cc968',
    prefixes: ['v8u_s10_'],
    noOrphans: true,
  },
];

const isEnemyId = (id: string): boolean => Object.hasOwn(ENEMIES, id);
const mapPacks = (...manifests: unknown[]) => resolveV8Mapping(manifests as V8MappingManifest[], isEnemyId);
const expectIn = (value: number, [lo, hi]: Range, label: string): void => {
  expect(value, label).toBeGreaterThanOrEqual(lo);
  expect(value, label).toBeLessThanOrEqual(hi);
};
/** The pulse loop of an enemy's rig, as frame ids. */
function pulseIds(enemy: string): string[] {
  const pulse = V8_UNIT_RIGS[enemy]?.pulse;
  expect(pulse, `${enemy} pulse`).toBeDefined();
  return loopIds(pulse!.base, pulse!.count);
}

it('every units.json ramp stays out of the bullet band under all five audit paths', () => {
  expect(bandLeaks(ALLOWED)).toEqual([]);
});

describe.each(PACKS)('$dir art bible', (row) => {
  const pack = loadPack(row.dir);
  const { manifest, byId, inspect } = pack;

  it('manifest v1 schema: prefixed ids, pixelScale 1, layers, anchors and frames in bounds', () => {
    expectSchema(pack, ...row.prefixes);
    expect(typeof manifest.generator).toBe('string');
    for (const e of manifest.sprites) {
      expect(e.anchorX >= 0 && e.anchorX <= e.w && e.anchorY >= 0 && e.anchorY <= e.h, `${e.id} anchor`).toBe(true);
      expect(typeof e.silhouette, e.id).toBe('boolean');
      expect(Array.isArray(e.tags), e.id).toBe(true);
      for (const link of [e.replaces, e.wreckOf]) if (link !== undefined) expect(typeof link === 'string' && link.length > 0, e.id).toBe(true);
    }
  });

  it('legacy ids, wrecks and direction sets map onto sprites of this pack', () => {
    const m = mapPacks(manifest);
    for (const id of row.legacy ?? []) expect(m.aliases.has(id), id).toBe(true);
    for (const id of row.wrecks ?? []) expect(m.wrecks.has(id), id).toBe(true);
    for (const [id, base] of Object.entries(row.turns ?? {})) expect(m.dirSets.get(id), id).toEqual({ base, count: 16 });
    for (const target of [...m.aliases.values(), ...m.wrecks.values()]) expect(byId.has(target), target).toBe(true);
    expect(m.dirSets.size).toBe(manifest.dirSets.length);
    for (const ds of manifest.dirSets) {
      expect(typeof ds.replaces === 'string' && ds.replaces.length > 0, ds.base).toBe(true);
      expect([8, 9, 16]).toContain(ds.count);
      expect(m.dirSets.get(ds.replaces), ds.base).toEqual({ base: ds.base, count: ds.count });
      expectOneFrame(pack, dirIds(ds.base, ds.count));
      if (row.litOn) for (const id of dirIds(ds.base, ds.count)) expect(inspect(byId.get(id)!).litDelta, `${id} lit side`).toBeGreaterThan(row.lit!);
    }
  });

  it('every sprite: <=16 units.json colours, opaque, 5-path bullet-band audit, edges, light and size', () => {
    for (const e of manifest.sprites) {
      const st = inspect(e);
      expect(st.opaque, `${e.id} non-empty`).toBeGreaterThan(0);
      expectPaletteLaw(e, st);
      if (row.noOrphans) expect(st.orphans, `${e.id} orphans`).toBe(0);
      const edged = row.edged?.(e) ?? true;
      if (row.rim && edged) expectIn(st.darkEdgeFrac, row.rim, `${e.id} dark-edge fraction`);
      if (row.lit !== undefined && (row.litOn?.(e) ?? edged)) expect(st.litDelta, `${e.id} top-left light`).toBeGreaterThan(row.lit);
    }
    for (const [id, [w, h]] of Object.entries(row.size ?? {})) {
      const { bbox } = inspect(byId.get(id)!);
      expectIn(bbox[0], w, `${id} width`);
      expectIn(bbox[1], h, `${id} height`);
    }
  });

  it('matches pinned manifest and sheet SHA-256 hashes', () => expectPins(row));
});

// ── Small packs ─────────────────────────────────────────────────────────────────────────────────────────────────────

describe('s2-small roster', () => {
  const pack = loadPack('s2-small');

  it('direction sets and pickup loops are complete and swap in place', () => {
    for (const ds of pack.manifest.dirSets) {
      expect(typeof ds.replaces === 'string' && ds.replaces.length > 0, ds.base).toBe(true);
      expect([9, 16]).toContain(ds.count);
      expect(ds.base.startsWith('v8s_'), ds.base).toBe(true);
    }
    for (const unit of ['scout_fighter', 'flank_interceptor', 'mirage_ace', 'dune_skimmer']) expectOneFrame(pack, dirIds(`v8s_${unit}`, 16));
    for (const [base, n] of [
      ['v8s_infantry_', 2], ['v8s_infantry_squad_', 2], ['v8s_pickup_power_', 4], ['v8s_pickup_bomb_', 4], ['v8s_pickup_medal_', 6],
      ['v8s_pickup_1up_', 4], ['v8s_pickup_salvage_', 4], ['v8s_pickup_fragment_', 4], ['v8s_pickup_blueprint_', 4], ['v8s_rescue_beacon_', 2],
    ] as const) expectOneFrame(pack, loopIds(base, n));
    expect(pack.byId.has('v8s_dune_skimmer_wreck')).toBe(true);
  });
});

describe('c-small roster', () => {
  const pack = loadPack('c-small');
  const { manifest, byId, inspect } = pack;

  it('air sprites with silhouettes, exactly four fighter sets, the cryo mine pulse, no authoring masks', () => {
    for (const e of manifest.sprites) expect([e.layer, e.silhouette], e.id).toEqual(['L3_AirUnits', true]);
    expect(manifest.dirSets).toHaveLength(4);
    expectOneFrame(pack, loopIds('v8s_cryo_mine_drone_', 4));
    expect(byId.get('v8s_cryo_mine_drone_0')!.replaces).toBe('enemy_cryo_mine_drone');
    expect(manifest.sprites.filter((e) => e.id.includes('_m0'))).toEqual([]);
  });

  it('opaque sizes: fighters 20-28 px, mine drone 16-20 px', () => {
    for (const e of manifest.sprites) {
      expectIn(Math.max(...inspect(e).bbox), e.id.startsWith('v8s_cryo_mine_drone') ? [16, 20] : [20, 28], e.id);
    }
  });
});

// ── Player planes (D-100 liveries) ──────────────────────────────────────────────────────────────────────────────────

const BANKS = ['bm2', 'bm1', 'b0', 'bp1', 'bp2'];
/** Mean OKLab of a hull's pixels inside the outline. */
function hullLab({ byId, px }: Pack, id: string): Lab {
  const e = byId.get(id)!;
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
    const [r, g, b, a] = px(e, x, y);
    if (!a || hex(r, g, b) === OUTLINE) continue;
    oklab([linear(r), linear(g), linear(b)]).forEach((v, i) => { sum[i]! += v; });
    n++;
  }
  return [sum[0]! / n, sum[1]! / n, sum[2]! / n];
}
/** Pixels opaque in one frame but not in the other. */
function maskDiff({ byId, px }: Pack, idA: string, idB: string): number {
  const a = byId.get(idA)!, b = byId.get(idB)!;
  let diff = 0;
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) if ((px(a, x, y)[3] > 0) !== (px(b, x, y)[3] > 0)) diff++;
  return diff;
}

describe('v7-planes-jets liveries', () => {
  const pack = loadPack('v7-planes-jets');
  const { manifest, byId, inspect } = pack;
  const PLANES = { wasp: 'seeker', lancer: 'beam', shrike: 'spread', chakram: 'chakram' };
  const keys = Object.keys(PLANES);

  it('replaces every legacy jet id once, on one canvas per plane, with 4 exhaust frames', () => {
    for (const e of manifest.sprites) expect([e.layer, e.silhouette], e.id).toEqual(['L3_AirUnits', !e.id.includes('exhaust')]);
    expect(manifest.sprites.filter((e) => e.replaces)).toHaveLength(40);
    expect(replacedIds(pack)).toEqual(Object.values(PLANES).flatMap((k) => [1, 2].flatMap((p) => BANKS.map((b) => `plane_${k}_p${p}_${b}`))).sort());
    for (const [key, legacy] of Object.entries(PLANES)) {
      for (const p of [1, 2]) for (const b of BANKS) expect(byId.get(`v8s_jet_${key}_p${p}_${b}`)?.replaces).toBe(`plane_${legacy}_p${p}_${b}`);
      expectOneFrame(pack, [1, 2].flatMap((p) => BANKS.map((b) => `v8s_jet_${key}_p${p}_${b}`)));
      expectOneFrame(pack, loopIds(`v8s_jet_${key}_exhaust_`, 4));
    }
  });

  it('P2 is a pure livery recolour of P1; liveries separate the P1 pairs and P1 from P2', () => {
    for (const key of keys) for (const b of BANKS) expect(maskDiff(pack, `v8s_jet_${key}_p1_${b}`, `v8s_jet_${key}_p2_${b}`), `${key} ${b}`).toBe(0);
    const p1 = keys.map((k) => hullLab(pack, `v8s_jet_${k}_p1_b0`));
    keys.forEach((k, i) => {
      expect(labDist(p1[i]!, hullLab(pack, `v8s_jet_${k}_p2_b0`)), `${k} P1<->P2`).toBeGreaterThanOrEqual(10);
      for (let j = i + 1; j < keys.length; j++) expect(labDist(p1[i]!, p1[j]!), `${k} vs ${keys[j]} P1`).toBeGreaterThanOrEqual(12);
    });
  });

  it('the Wasp is the smallest jet (28-30 px), and every silhouette keeps a selective dark edge', () => {
    const area = (k: string) => { const [w, h] = inspect(byId.get(`v8s_jet_${k}_p1_b0`)!).bbox; return w * h; };
    expectIn(Math.max(...inspect(byId.get('v8s_jet_wasp_p1_b0')!).bbox), [28, 30], 'wasp');
    expect(area('wasp')).toBeLessThan(Math.min(area('lancer'), area('shrike')));
    for (const e of manifest.sprites.filter((s) => s.silhouette)) {
      expect(inspect(e).darkEdgeFrac, e.id).toBeGreaterThan(0.3);
      expect(inspect(e).darkEdgeFrac, e.id).toBeLessThan(0.8);
    }
  });
});

describe('v7-planes-props liveries', () => {
  const pack = loadPack('v7-planes-props');
  const { manifest, byId, px, inspect } = pack;
  const PLANES: Record<string, Range> = { flamer: [32, 36], flame: [40, 44] };
  const keys = Object.keys(PLANES);

  it('replaces exactly the 20 legacy prop-plane ids, one canvas per plane, with 4 prop frames', () => {
    for (const e of manifest.sprites) expect(e.layer, e.id).toBe('L3_AirUnits');
    expect(manifest.sprites.filter((e) => e.replaces)).toHaveLength(20);
    expect(replacedIds(pack)).toEqual(keys.flatMap((k) => ['p1', 'p2'].flatMap((p) => BANKS.map((b) => `plane_${k}_${p}_${b}`))).sort());
    for (const k of keys) {
      const hulls = ['p1', 'p2'].flatMap((p) => BANKS.map((b) => `v8s_plane_${k}_${p}_${b}`));
      expectOneFrame(pack, hulls);
      for (const id of hulls) expect(byId.get(id)!.silhouette, id).toBe(true);
      expectOneFrame(pack, loopIds(`v8s_plane_${k}_prop_`, 4));
    }
  });

  it('hull widths (Fire Shark 32-36, Torch Bulwark 40-44 px); a real roll narrows the banked frames', () => {
    for (const [k, range] of Object.entries(PLANES)) {
      const w = (b: string) => inspect(byId.get(`v8s_plane_${k}_p1_${b}`)!).bbox[0];
      expectIn(w('b0'), range, `${k} b0`);
      expect(w('bm2')).toBeLessThan(w('b0'));
      expect(w('bp2')).toBeLessThan(w('b0'));
    }
  });

  it('one alpha mask per frame: Fire Shark crimson / steel-cyan, Iron Bastion P1 without blue', () => {
    /** Median hue of a hull's saturated, bright pixels. */
    const hue = (id: string) => {
      const e = byId.get(id)!, hues: number[] = [];
      for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
        const [r, g, b, a] = px(e, x, y), [h, s, v] = hsv(r, g, b);
        if (a && s > 0.5 && v > 0.45) hues.push(h);
      }
      return hues.sort((m, n) => m - n)[hues.length >> 1]!;
    };
    for (const b of BANKS) {
      for (const k of keys) expect(maskDiff(pack, `v8s_plane_${k}_p1_${b}`, `v8s_plane_${k}_p2_${b}`), `${k} ${b} mask`).toBe(0);
      expect(pack.share(byId.get(`v8s_plane_flame_p1_${b}`)!, (r, g, bl) => bl > r + 24 && bl > g + 16), `flame ${b} P1 blue`).toBe(0);
      const red = hue(`v8s_plane_flamer_p1_${b}`);
      expect(red < 12 || red > 348, `flamer ${b} P1 hue ${red}`).toBe(true);
      expectIn(hue(`v8s_plane_flamer_p2_${b}`), [180, 225], `flamer ${b} P2 hue`);
    }
  });

  it('liveries separate P1 from P2, the two prop planes, and both from every jet', () => {
    const [flamer1, flamer2, flame1, flame2] = ['flamer_p1', 'flamer_p2', 'flame_p1', 'flame_p2'].map((k) => hullLab(pack, `v8s_plane_${k}_b0`));
    expect(labDist(flamer1!, flamer2!), 'flamer P1<->P2').toBeGreaterThanOrEqual(15);
    expect(labDist(flame1!, flame2!), 'flame P1<->P2').toBeGreaterThanOrEqual(14);
    expect(labDist(flamer1!, flame1!), 'flamer vs flame P1').toBeGreaterThanOrEqual(12);
    for (const jet of ['wasp', 'lancer', 'shrike', 'chakram']) {
      const lab = hullLab(loadPack('v7-planes-jets'), `v8s_jet_${jet}_p1_b0`);
      expect(labDist(lab, flamer1!), `${jet} vs flamer P1`).toBeGreaterThanOrEqual(12);
      expect(labDist(lab, flame1!), `${jet} vs flame P1`).toBeGreaterThanOrEqual(12);
    }
  });
});

// ── Track L packs ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Opaque pixels of the row at the anchor: the underframe width of a train car. */
const rowWidth = ({ px }: Pack, e: Entry): number => Array.from({ length: e.w }, (_, x) => px(e, x, e.anchorY)[3]).filter(Boolean).length;
/** Opaque reach of the centre column [behind, ahead of] the anchor: a train car's couplers. */
function couplers({ px }: Pack, e: Entry): Range {
  const ys = Array.from({ length: e.h }, (_, y) => y).filter((y) => px(e, e.anchorX, y)[3]);
  return [e.anchorY - ys[0]!, ys.at(-1)! - e.anchorY];
}

/** Legacy ids core-a takes over: the boss drone and the Sector 1 freight train. */
const CORE_A_OWN = {
  enemy_boss_drone: 'v8s_boss_drone_0',
  train_loco: 'v8l_freight_loco',
  train_flatcar_0: 'v8l_freight_tarp_car',
  train_flatcar_1: 'v8l_freight_tank_car',
};

describe('core-a roster', () => {
  const pack = loadPack('core-a');
  const { manifest, byId } = pack;

  it('maps exactly its own legacy ids, all with silhouettes', () => {
    const m = mapPacks(manifest);
    expect(Object.fromEntries(m.aliases)).toEqual(CORE_A_OWN);
    expect([m.wrecks.size, m.dirSets.size]).toEqual([0, 0]);
    for (const e of manifest.sprites) expect(e.silhouette, e.id).toBe(true);
  });

  it('boss drone rotor loop swaps in place on the air layer', () => {
    const ids = pulseIds('enemy_boss_drone');
    expectOneFrame(pack, ids);
    for (const id of ids) expect(byId.get(id)!.layer, id).toBe('L3_AirUnits');
  });

  it('freight cars are centred on their anchors and share one body width', () => {
    const cars = ['v8l_freight_loco', 'v8l_freight_tarp_car', 'v8l_freight_tank_car'].map((id) => byId.get(id)!);
    expect(new Set(cars.map((e) => rowWidth(pack, e))).size).toBe(1);
    for (const e of cars) {
      const [rear, front] = couplers(pack, e);
      expect(Math.abs(rear - front), `${e.id} centred`).toBeLessThanOrEqual(1);
    }
  });
});

describe('c-fort rigs', () => {
  it('every fortification casts a rig shadow; the radar spire sweep swaps in place', () => {
    for (const id of [
      'enemy_shutter_bunker', 'enemy_coastal_battery', 'enemy_citadel_flak_turret', 'enemy_turret_grid_node',
      'enemy_radar_spire', 'enemy_bomb_depot', 'enemy_destructible_bridge',
    ]) expect(V8_UNIT_RIGS[id]?.shadow, id).toBeDefined();
    expectOneFrame(loadPack('c-fort'), ['v8l_radar_spire', ...pulseIds('enemy_radar_spire')]);
  });
});

describe('c-rail train and drone', () => {
  const pack = loadPack('c-rail');
  const { manifest, byId } = pack;

  it('rigs need no turret key; the superseded classic heavy tank stays in c1-boss', () => {
    for (const id of ['enemy_rail_locomotive', 'enemy_rail_flak_car', 'enemy_rail_cannon_car', 'enemy_heavy_crawler']) {
      expect(V8_UNIT_RIGS[id], id).toBeDefined();
      expect(V8_UNIT_RIGS[id]?.turret, id).toBeUndefined();
    }
    expect(manifest.sprites.filter((e) => e.id.includes('classic_heavy_tank'))).toEqual([]);
  });

  it('cars share one wheelbase and coupler line, and meet coupler to coupler 45 ticks (~53.4 px) apart', () => {
    const [loco, flak, cannon] = ['v8l_rail_locomotive', 'v8l_rail_flak_car', 'v8l_rail_cannon_car'].map((id) => byId.get(id)!);
    const train = [loco!, flak!, cannon!];
    expect(new Set(train.map((e) => rowWidth(pack, e))).size).toBe(1);
    expect(new Set(train.map((e) => e.anchorX - (e.w >> 1))).size).toBe(1);
    const [locoRear] = couplers(pack, loco!), [flakRear, flakFront] = couplers(pack, flak!), [, cannonFront] = couplers(pack, cannon!);
    for (const gap of [locoRear + flakFront, flakRear + cannonFront]) expectIn(gap, [51, 54], 'coupled length');
  });

  it('the rail drone spin loop swaps in place on one layer', () => {
    const ids = ['v8l_citadel_rail_drone', ...pulseIds('enemy_citadel_rail_drone')];
    expectOneFrame(pack, ids);
    expect(new Set(ids.map((id) => byId.get(id)!.layer)).size).toBe(1);
  });
});

describe('c-seaair rigs', () => {
  const pack = loadPack('c-seaair');
  const { manifest, byId } = pack;

  it('rig turret keys resolve to direction sets of this pack', () => {
    const m = mapPacks(manifest);
    for (const enemy of ['enemy_sea_convoy', 'enemy_missile_corvette', 'enemy_sky_frigate']) {
      const rig = V8_UNIT_RIGS[enemy];
      expect(rig, enemy).toBeDefined();
      if (rig?.turret !== undefined) expect(m.dirSets.has(rig.turret) && m.aliases.has(rig.turret), rig.turret).toBe(true);
    }
  });

  it('bank frames swap in place, and all 18 bomber hulls have a prop overlay on the same anchor', () => {
    for (const enemy of ['enemy_torpedo_bomber', 'enemy_glacier_gunship']) {
      const bank = V8_UNIT_RIGS[enemy]?.bank;
      expect(bank, enemy).toBeDefined();
      expectOneFrame(pack, [bank!.from, `${bank!.base}bm1`, `${bank!.base}bp1`]);
    }
    const props = V8_UNIT_RIGS.enemy_torpedo_bomber?.props;
    expect(props).toBeDefined();
    const hulls = manifest.sprites.filter((e) => e.id.startsWith(props!.base) && !e.id.startsWith(props!.overlay));
    expect(hulls).toHaveLength(18); // 16 directions + 2 banks
    for (const h of hulls) for (let n = 0; n < props!.count; n++) {
      const o = byId.get(`${props!.overlay}${h.id.slice(props!.base.length)}_${n}`);
      expect(o, `${h.id} prop ${n}`).toBeDefined();
      expect(o!.tags).toContain('prop');
      expect([o!.anchorX, o!.anchorY], o!.id).toEqual([h.anchorX, h.anchorY]);
    }
  });
});

describe('s2-ground rigs', () => {
  it('rig turret keys this pack defines resolve to its direction sets', () => {
    const { manifest } = loadPack('s2-ground');
    const m = mapPacks(manifest);
    const own = new Set(manifest.dirSets.map((d) => d.replaces));
    const keys = Object.values(V8_UNIT_RIGS).flatMap((rig) => [rig?.turret, rig?.linkedTurret]).filter((k) => k !== undefined);
    const held = keys.filter((k) => own.has(k) || k.startsWith('v8_gunboat') || k.startsWith('v8_heavy_cruiser'));
    expect(held.length).toBeGreaterThan(0);
    for (const key of held) expect(m.dirSets.has(key), key).toBe(true);
  });
});

describe('s2-air roster', () => {
  it('has the bank and prop frames, no direction sets, and no longer carries the Stage 2 boss', () => {
    const { manifest, byId } = loadPack('s2-air');
    for (const id of ['bm1', 'b0', 'bp1'].flatMap((b) => [`v8l_super_bomber_${b}`, `v8l_heavy_gunship_${b}`])) expect(byId.has(id), id).toBe(true);
    for (const id of loopIds('v8l_super_bomber_prop_', 4)) expect(byId.has(id), id).toBe(true);
    expect(manifest.sprites.filter((e) => e.id.includes('boss'))).toEqual([]);
    expect(manifest.dirSets).toEqual([]);
  });
});

// ── Core Sectors 7-10 (D-081) ───────────────────────────────────────────────────────────────────────────────────────

describe.each([
  { stage: 7, count: 37, enemies: CORE_S7_ENEMIES, rigs: ['enemy_pyro_cluster_pod'] },
  { stage: 8, count: 30, enemies: CORE_S8_ENEMIES, rigs: ['enemy_squall_vortex_pod', 'enemy_storm_buoy', 'enemy_storm_skiff'] },
  { stage: 9, count: 35, enemies: CORE_S9_ENEMIES, rigs: ['enemy_bastion_aegis_projector'] },
  { stage: 10, count: 25, enemies: CORE_S10_ENEMIES, rigs: ['enemy_sovereign_royal_guard', 'enemy_sovereign_prism_relay', 'enemy_triarchy_ace'] },
])('Core Sector $stage units', ({ stage, count, enemies, rigs }) => {
  const { packDir, manifest, sheet, byId, inspect } = loadPack(`core-s${stage}-units`);
  const enemyIds = Object.keys(enemies);

  it('ships MAPPING.md, a 1x NB3 source per sprite, a sheet within 512 px, and no 4-connected orphans', () => {
    expect(existsSync(resolve(packDir, 'MAPPING.md'))).toBe(true);
    expect(Math.max(sheet.width, sheet.height)).toBeLessThanOrEqual(512);
    expect(manifest.sprites).toHaveLength(count);
    for (const e of manifest.sprites) {
      expect(existsSync(resolve(packDir, 'sources', `nb3_${e.id}.png`)), `sources/nb3_${e.id}.png`).toBe(true);
      expect(inspect(e).orphans4, `${e.id} orphans`).toBe(0);
    }
  });

  it('every enemy has its own flat wreck, darker than the live sprite', () => {
    const mapping = mapPacks(manifest);
    const wrecks = manifest.sprites.filter((e) => e.id.endsWith('_wreck') || e.tags.includes('wreck'));
    expect(wrecks).toHaveLength(enemyIds.length);
    expect(new Set(wrecks.map((w) => w.wreckOf)).size, 'one wreck per enemy').toBe(wrecks.length);
    for (const w of wrecks) {
      expect(w.silhouette, w.id).toBe(false);
      expect(w.wreckOf !== undefined && isEnemyId(w.wreckOf), `${w.id} wreckOf ${w.wreckOf}`).toBe(true);
    }
    for (const id of enemyIds) {
      const legacy = ENEMY_SPRITES[id];
      expect(legacy, `${id} in ENEMY_SPRITES`).toBeTruthy();
      const live = byId.get(mapping.aliases.get(legacy!) ?? legacy!), wreck = byId.get(mapping.wrecks.get(id)!);
      expect(live, `${id} live sprite`).toBeDefined();
      expect(wreck, `${id} wreck`).toBeDefined();
      expect(inspect(wreck!).meanLuma, `${wreck!.id} darker than ${live!.id}`).toBeLessThan(inspect(live!).meanLuma);
    }
  });

  it('pulse and bank rigs resolve every frame in this pack', () => {
    for (const id of rigs) {
      const { pulse, bank } = V8_UNIT_RIGS[id] ?? {};
      expect(pulse ?? bank, `${id} pulse or bank`).toBeDefined();
      const frames = [...(pulse ? loopIds(pulse.base, pulse.count) : []), ...(bank ? [bank.from, `${bank.base}bm1`, `${bank.base}bp1`] : [])];
      for (const f of frames) expect(byId.has(f), `${id} ${f}`).toBe(true);
    }
  });

  it('passes the deterministic offline builder --check', () => {
    const builder = resolve(ROOT, `tools/artgen/enemies/build_nb3_core_s${stage}_units.mjs`);
    expect(execFileSync(process.execPath, [builder, '--check'], { cwd: ROOT, encoding: 'utf8' }).length).toBeGreaterThan(0);
  });
});

// ── Core Sectors 1-6 roster coverage ────────────────────────────────────────────────────────────────────────────────
// Every legacy atlas id a Core S1-6 enemy draws must resolve through the listed packs. core-b ships no sprites: the S4-6
// roster is covered by the Classic roll-out packs.

const SPRITES = 'assets/sprites'; // a bare literal on purpose: this suite owns every pack (test-changed)
const LISTED = (JSON.parse(readFileSync(resolve(ROOT, SPRITES, 'packs.json'), 'utf8')) as { packs: string[] }).packs
  .map((dir) => resolve(ROOT, SPRITES, dir, 'manifest.json'))
  .filter((p) => existsSync(p))
  .map((p) => JSON.parse(readFileSync(p, 'utf8')) as V8MappingManifest & { sprites: readonly { id: string }[] });
const listed = mapPacks(...LISTED);
const listedIds = new Set(LISTED.flatMap((m) => m.sprites.map((s) => s.id)));

describe('Core Sector 1-3 roster coverage', () => {
  /** Every `enemyId` string in a content object (sector scripts, boss summons). */
  function enemyIdsIn(o: unknown, out = new Set<string>()): Set<string> {
    if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) {
      if (k === 'enemyId' && typeof v === 'string') out.add(v);
      else enemyIdsIn(v, out);
    }
    return out;
  }

  it('every legacy sprite a Core S1-3 enemy draws is replaced by a listed pack', () => {
    const ids = enemyIdsIn([SECTOR_1, SECTOR_2, SECTOR_3, BOSSES.boss_s1_colossus, BOSSES.boss_s2_dreadnought, BOSSES.boss_s3_rail_fortress]);
    ids.add('enemy_heavy_turret'); // sim-linked pods on the landship / cruiser
    const missing: string[] = [];
    for (const id of ids) {
      const legacy: string[] = [ENEMY_SPRITES[id], ENEMY_SPLIT_TURRETS[id]?.id].filter((x) => x !== undefined);
      if (id === 'enemy_shutter_bunker') legacy.push('enemy_bunker_half', 'enemy_bunker_open');
      if (id === 'enemy_infantry_squad') legacy.push('enemy_infantry_1');
      for (const l of legacy) if (!listed.aliases.has(l)) missing.push(`${id} -> ${l}`);
      const husk = huskKindForEnemyId(id);
      if (husk !== 'none' && !listed.wrecks.has(id) && !listed.aliases.has(husk)) missing.push(`${id} -> ${husk}`);
    }
    expect(missing).toEqual([]);
    for (const [legacy, id] of Object.entries(CORE_A_OWN)) expect(listed.aliases.get(legacy), legacy).toBe(id);
  });
});

describe('Core Sector 4-6 roster coverage (core-b)', () => {
  interface Legacy {
    /** ENEMY_SPRITES id(s) in renderer.ts (shutter bunkers draw three poses). */
    readonly main: readonly string[];
    /** ENEMY_SPLIT_TURRETS id in renderer.ts. */
    readonly turret?: string;
    /** In ROTATING_ENEMIES (faceVelocity): needs a 16-frame direction set. */
    readonly rotating?: boolean;
  }
  /** Enemies whose first Core appearance is in sector 4, 5 or 6 (boss summons included), and the legacy ids each draws. */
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
  const roster = Object.entries(LEGACY);

  it('the S4-S6 first-appearance roster is exactly the audited list', () => {
    const first = new Map<string, number>();
    [SECTOR_1, SECTOR_2, SECTOR_3, SECTOR_4, SECTOR_5, SECTOR_6].forEach((s, i) => {
      const text = JSON.stringify(s.segments) + JSON.stringify(BOSSES[s.bossId as keyof typeof BOSSES] ?? {});
      for (const [, id] of text.matchAll(/"(enemy_[a-z0-9_]+)"/g)) if (isEnemyId(id!) && !first.has(id!)) first.set(id!, i + 1);
    });
    expect([...first].filter(([, n]) => n >= 4).map(([id]) => id).sort()).toEqual(Object.keys(LEGACY).sort());
  });

  it('the legacy ids in the audit match the renderer', () => {
    for (const [enemy, l] of roster) {
      expect(ENEMY_SPRITES[enemy], `ENEMY_SPRITES.${enemy}`).toBe(l.main[0]); // the bunker defaults to closed
      expect(ENEMY_SPLIT_TURRETS[enemy]?.id, `ENEMY_SPLIT_TURRETS.${enemy}`).toBe(l.turret);
      expect(ROTATING_ENEMIES.has(enemy), enemy).toBe(Boolean(l.rotating));
    }
    expect(Object.values(DESERT_BUNKER_POSES)).toEqual(LEGACY.enemy_desert_shutter_bunker!.main);
  });

  it('every legacy sprite id resolves to a listed sprite; rotating units and split turrets turn in 16 steps', () => {
    for (const [enemy, l] of roster) {
      for (const id of [...l.main, ...(l.turret ? [l.turret] : [])]) {
        const to = listed.aliases.get(id);
        expect(to !== undefined && listedIds.has(to), `${enemy}: ${id} -> ${to}`).toBe(true);
      }
      if (l.rotating) expect(listed.dirSets.get(l.main[0]!)?.count, enemy).toBe(16);
      if (l.turret) expect(listed.dirSets.get(l.turret)?.count, `${enemy} turret`).toBe(16);
    }
  });

  it('every ground unit that leaves a husk has a listed wreck', () => {
    for (const [enemy] of roster) {
      if (ENEMIES[enemy as keyof typeof ENEMIES].layer !== 'ground') continue;
      const husk = huskKindForEnemyId(enemy);
      expect(husk, enemy).not.toBe('none');
      const wreck = listed.wrecks.get(enemy) ?? listed.aliases.get(husk);
      expect(wreck !== undefined && listedIds.has(wreck), `${enemy} (${husk}) -> ${wreck}`).toBe(true);
    }
  });

  it('rig-only parts (turrets, pulse loops, bank frames) are present', () => {
    expect(listed.dirSets.get(V8_UNIT_RIGS.enemy_sky_frigate!.turret!)?.count).toBe(16);
    const bank = V8_UNIT_RIGS.enemy_glacier_gunship!.bank!;
    const frames = [...['enemy_cryo_mine_drone', 'enemy_radar_spire', 'enemy_citadel_rail_drone'].flatMap(pulseIds), `${bank.base}bm1`, `${bank.base}bp1`];
    for (const id of frames) expect(listedIds.has(id), id).toBe(true);
  });
});
