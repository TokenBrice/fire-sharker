// Art-bible suite for the Core Sector 1-6 boss packs. The PACKS rows hold the hash pins and the shared contract; each
// describe below holds what only that boss answers to: legacy id coverage, size, colour identity, sim sockets, generator
// constants and every sprite its overlay can draw. Sectors 7-10 live in artBibleCoreS7toS10Bosses.test.ts.
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import {
  BOSS_S1_VISUAL_SPEC, BOSS_S2_VISUAL_SPEC, BOSS_S3_VISUAL_SPEC, BOSS_S4_VISUAL_SPEC, BOSS_S5_VISUAL_SPEC, BOSS_S6_VISUAL_SPEC, type BossOverlaySprite, type BossOverlayState,
} from '@render/bossVisuals';
import {
  V8_S1_DAMAGE_SPOTS, V8_S1_GROUND_SHADOW, V8_S1_MACHINE, V8_S1_TRACK_L, V8_S1_TRACKS, V8_S1_TURRETS, v8S1Overlay,
} from '@render/bossVisualsCore/s1Colossus';
import { resolveV8Mapping } from '@render/sprites/v8Packs';
import {
  V8_CS2_BATTERIES, V8_CS2_DAMAGE_SPOTS, V8_CS2_HULL_SHADOW, V8_CS2_RADAR, V8_CS2_SECONDARIES, V8_CS2_STACKS, V8_CS2_WASH_FRAMES, v8CoreS2Overlay, v8Cs2DoorState,
} from '@render/bossVisualsCore/coreS2Fortress';
import {
  V8_CS3_CHUTES, V8_CS3_CRUCIBLES, V8_CS3_DAMAGE_SPOTS, V8_CS3_DRIVE_FRAMES, V8_CS3_HULL_SHADOW, V8_CS3_STACKS, V8_CS3_TALL_SHADOW, V8_CS3_TICKS_PER_DRIVE_FRAME, V8_CS3_TURRETS, V8_CS3_WHEEL_X, v8CoreS3Overlay,
} from '@render/bossVisualsCore/s3FoundryEngine';
import {
  V8_S4_DAMAGE_SPOTS, V8_S4_DRAG, V8_S4_PLUME_FRAMES, V8_S4_STACKS, V8_S4_TRACK_FRAMES, V8_S4_TRACK_X, v8S4Overlay,
} from '@render/bossVisualsCore/s4Leviathan';
import {
  V8_S5_BAYS, V8_S5_DAMAGE, V8_S5_FRAMES, V8_S5_FUNNEL, V8_S5_LANE_ENDS, V8_S5_MAST, V8_S5_STACKS, V8_S5_TANK_R, V8_S5_TANK_RUPTURES, V8_S5_TANK_X, V8_S5_TRACK_X, V8_S5_TRACK_Y1, v8S5BayFrame, v8S5Overlay,
} from '@render/bossVisualsCore/s5CryoCarrier';
import {
  V8_S6_BEACON, V8_S6_BOOMS, V8_S6_BOW, V8_S6_DAMAGE_SPOTS, V8_S6_FLY_SHADOW, V8_S6_PIECES, V8_S6_PIVOT, V8_S6_POD_AFT, V8_S6_POD_FORE, V8_S6_PODS, V8_S6_SWEEP_FRAMES, v8S6EngineStates, v8S6Overlay,
} from '@render/bossVisualsCore/s6Otakebi';
import {
  type BossRow, describeBossPacks, dirIds, expectFamilies, expectOneFrame, expectOverlay, expectPartsOnSim, hex, hsv,
  loadPack, loopIds, rampSet, replacedIds, simOffset, sweepOverlay, tagged, untagged,
} from './support/artBible';

/** Spread between the strongest and weakest channel, 0..255: greys carry no usable hue. */
const chroma = (r: number, g: number, b: number) => Math.max(r, g, b) - Math.min(r, g, b);

const PACKS: readonly BossRow[] = [
  {
    dir: 'core-s1-boss',
    manifest: 'c0fa54438349486a191dcb92afb27b77fe479b89bdb85d6200f31e488ba0e3ec',
    image: '8399141af01b050018a200d763877655451c20df895482c407e99647b136f547',
    prefix: 'v8b_s1_',
    structure: untagged('fx', 'scar', 'core', 'secondary', 'shutter', 'shadow'),
    rimMax: 0.95,
    litExempt: tagged('track'),
    span: [0.5, ['hull', 'tfl_d08', 'tfr_d08', 'trl_d08', 'trr_d08', 'wreck']],
  },
  {
    dir: 'core-s2-boss',
    manifest: '1b8f7ad549ab91eac77bcf45b88ec9a0b8899916f1dabda23212eceb69e9b436',
    image: 'ff061ca33615c0bcbea8e77b50c9f8528a63d04acb3fbb58b5a023bd569f2abd',
    prefix: 'v8b_cs2_',
    structure: untagged('fx', 'scar', 'core', 'secondary', 'radar', 'doors', 'shutter'),
    span: [0.45, ['hull', 'turret_d04', 'wreck']],
  },
  {
    dir: 'core-s3-boss',
    manifest: '49c9aaf3fb68a66c272636803209e0fd9de570b92737ee3474d9406b7ae5996d',
    image: '543c8c15b61e303b7a0b3719d8708067efcc970984c07fccdf8591109a2ec0e0',
    prefix: 'v8b_cs3_',
    // Core states sit in the hearth, hatch leaves and turret pits in the hull, and the drive wheels are multi-plane
    // machinery seen edge-on: the hull and turrets carry the strict edge checks.
    structure: untagged('fx', 'scar', 'core', 'shutter', 'drive', 'wreck'),
    big: tagged('hull', 'hulk', 'scar'),
    rimMax: 0.92,
    litMin: 0.02,
    litExempt: tagged('hulk'),
    span: [0.45, ['hull', 'cannon_d04', 'rack_d04', 'core_locked', 'core_exposed', 'wreck', 'drive_l_0']],
  },
  {
    dir: 'core-s4-boss',
    manifest: 'd21bb68642d8a5e03bda25495dede98c29128d9f20860bf5e276161667b42511',
    image: 'a6b84a0bfaa72e543c5886643c2e5a6908538ac01bc6a0d3b467feca9a2d7e65',
    prefix: 'v8b_s4_',
    structure: untagged('fx', 'scar', 'core', 'shutter', 'track', 'wreck', 'shadow'),
    big: tagged('hull', 'hulk', 'scar', 'bridge'),
    litExempt: tagged('hulk'),
    span: [0.45, ['hull_l', 'hull_r', 'bridge_intact', 'tf_d08', 'tr_d08', 'core_locked', 'wreck']],
  },
  {
    dir: 'core-s5-boss',
    manifest: '8eeb26305568c5bdb6110887162d67744402abd174b0df951ff44b20a559b5ee',
    image: '79b663d979b2c69489d107c678dda940c05d36bd6c5d69e901c432d2603ffbf0',
    prefix: 'v8b_s5_',
    structure: tagged('hull', 'turret', 'pylon'),
    big: tagged('hull', 'scar', 'hulk', 'track', 'sink', 'ground'),
    budget: (e) => (/^v8b_s5_(?:hull$|dmg_|track_)/.test(e.id) ? 'hull' : null),
    rimMax: 0.92,
    rimExempt: () => false,
    span: [0.5, ['hull', 'gun_d08', 'mortar_d08', 'pylon_l', 'wreck']],
  },
  {
    dir: 'core-s6-boss',
    manifest: '1554b89daf3ea8edc01ffd204d6dbe8eec0ebf3040be63dad860d962d013945b',
    image: '76a6a6dec12e227abf7b47da73af2095ef709b4bd7c34130fc20cfd90a4ec1e0',
    prefix: 'v8b_s6_',
    structure: untagged('fx', 'scar', 'core', 'shadow', 'piece', 'hatch'),
    big: (e) => ['v8b_s6_hull', 'v8b_s6_wreck', 'v8b_s6_wreck_sh'].includes(e.id) || tagged('scar', 'piece')(e),
    litExempt: tagged('wreck'),
    span: [0.55, ['hull', 'gunf_d08', 'gunr_d08', 'wreck']],
  },
];

describeBossPacks(PACKS);

describe('core-s1-boss: boss_s1_colossus', () => {
  const pack = loadPack('core-s1-boss');
  const { manifest, byId, px, inspect, share } = pack;
  const TURRET_KEYS = ['fl', 'fr', 'rl', 'rr'] as const;

  it('replaces all 20 legacy Sector 1 boss sprites; each turret resolves through its own 16-direction set', () => {
    expect(replacedIds(pack)).toEqual([
      'boss_s1_core_bay', 'boss_s1_core_exposed', 'boss_s1_core_locked', 'boss_s1_hulk_split',
      'boss_s1_hull', 'boss_s1_hull_scar_1', 'boss_s1_hull_scar_2', 'boss_s1_hull_scar_3',
      'boss_s1_shutter_left', 'boss_s1_shutter_right', 'boss_s1_treads_0', 'boss_s1_treads_1',
      'boss_s1_treads_2', 'boss_s1_treads_3', 'boss_s1_turret_fl', 'boss_s1_turret_fr', 'boss_s1_turret_rl',
      'boss_s1_turret_rr', 'boss_s1_turret_wreck', 'boss_s1_turret_wreck_1',
    ]);
    expect(manifest.dirSets).toEqual(TURRET_KEYS.map((k) => ({ base: `v8b_s1_t${k}`, count: 16, replaces: `boss_s1_turret_${k}` })));
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_s1_hull')).toBe('v8b_s1_hull');
    expect(mapping.aliases.get('boss_s1_hulk_split')).toBe('v8b_s1_wreck');
    expect(mapping.aliases.get('boss_s1_treads_2')).toBe('v8b_s1_track_2');
    expect(mapping.aliases.get('boss_s1_turret_rl')).toBe('v8b_s1_trl_d08');
    expect(mapping.dirSets.get('boss_s1_turret_fr')).toEqual({ base: 'v8b_s1_tfr', count: 16 });
    for (const fam of [...TURRET_KEYS.map((k) => `v8b_s1_t${k}`), 'v8b_s1_aa']) expectOneFrame(pack, dirIds(fam, 16));
    const t = byId.get('v8b_s1_track_0')!;
    for (let k = 1; k < 4; k++) expect(byId.get(`v8b_s1_track_${k}`)).toMatchObject({ w: t.w, h: t.h, anchorX: t.anchorX, anchorY: t.anchorY });
  });

  it('dominates the screen: hull >= 180 px wide with tracks, >= 150 px tall; every turret socket and the core sit on the hull', () => {
    const hullE = byId.get('v8b_s1_hull')!;
    const hull = inspect(hullE);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(150);
    const shadow = inspect(byId.get('v8b_s1_shadow')!);
    expect(shadow.bbox[0]).toBeGreaterThanOrEqual(200);
    const def = BOSSES.boss_s1_colossus;
    for (const p of def.parts) {
      const x = Math.round(p.offsetXFx / 256), y = Math.round(p.offsetYFx / 256);
      expect(px(hullE, hullE.anchorX + x, hullE.anchorY + y)[3], p.id).toBe(255);
    }
    // the track units stand outside the hull's main body: four separate units at the corners
    for (const [x, y] of V8_S1_TRACKS) expect(Math.abs(x) + 14, `track at ${x},${y}`).toBeGreaterThan(hull.bbox[0] / 2 - 2);
  });

  it('the red-oxide deck dominates the hull: a warm field that separates from green grass and grey plate', () => {
    const oxide = rampSet('crane_oxide');
    expect(share(byId.get('v8b_s1_hull')!, (r, g, b) => oxide.has(hex(r, g, b)))).toBeGreaterThan(0.2);
  });

  it('never olive or green: the machine sprites stay out of the hue band the valley is painted in', () => {
    for (const e of manifest.sprites.filter(untagged('fx', 'scar', 'core', 'secondary', 'shutter', 'shadow'))) {
      const olive = share(e, (r, g, b) => { const [h, s] = hsv(r, g, b); return chroma(r, g, b) >= 24 && h >= 60 && h <= 170 && s > 0.25; });
      expect(olive, `${e.id} olive fraction`).toBe(0);
    }
  });

  it('flag on: battleship data (four rolling track units, one full-size scar layer, overlay shadow, aiming turrets, whole hulk)', () => {
    expect(BOSS_S1_VISUAL_SPEC.overlay).toBe(v8S1Overlay);
    expect(BOSS_S1_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_S1_VISUAL_SPEC.animatedLayers.map((a) => [a.offsetX, a.offsetY, a.mirrorX])).toEqual(V8_S1_TRACKS.map(([x, y]) => [x, y, false]));
    expect(BOSS_S1_VISUAL_SPEC.shadowParts).toEqual([]);
    expect(BOSS_S1_VISUAL_SPEC.scarLayers).toHaveLength(1);
    expect(BOSS_S1_VISUAL_SPEC.scarLayers[0]).toMatchObject({ offsetX: 0, offsetY: 0 });
    expect(BOSS_S1_VISUAL_SPEC.parts.every((p) => p.aimsAtPlayer)).toBe(true);
    const shutter = BOSS_S1_VISUAL_SPEC.cores[0]!.shutter!;
    const leaf = byId.get('v8b_s1_shutter_l')!;
    // the two leaves cover the cupola: each leaf is pocketHalfWPx wide and maxVisibleH2x / 2 tall
    expect(leaf.w - 2).toBe(shutter.pocketHalfWPx);
    expect(shutter.maxVisibleH2x / 2).toBeLessThanOrEqual(leaf.h);
    expect(BOSS_S1_VISUAL_SPEC.lungeExhaust!.nozzleOffsets).toEqual(V8_S1_MACHINE.stacks.map(([x, y]) => [x, y - 6]));
    for (const r of BOSS_S1_VISUAL_SPEC.trackRuts) expect(V8_S1_TRACKS.some(([x]) => x === r.offsetX)).toBe(true);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = BOSSES.boss_s1_colossus;
    const unit = 256;
    expect(BOSS_S1_VISUAL_SPEC.parts.map((p) => p.partId)).toEqual([...V8_S1_TURRETS]);
    expectPartsOnSim(def, BOSS_S1_VISUAL_SPEC.parts);
    const core = def.parts.find((q) => q.id === 'boss_s1_colossus_core')!;
    expect([BOSS_S1_VISUAL_SPEC.cores[0]!.offsetX * unit, BOSS_S1_VISUAL_SPEC.cores[0]!.offsetY * unit]).toEqual([core.offsetXFx, core.offsetYFx]);
    const { SOCKETS } = await import('../../tools/spritegen/units/bossS1/hull.ts');
    const sim = simOffset(def, unit);
    expect([...SOCKETS.core]).toEqual(sim('boss_s1_colossus_core'));
    for (const k of TURRET_KEYS) expect([...SOCKETS.turrets[k]], k).toEqual(sim(`boss_s1_colossus_turret_${k}`));
  });

  it('track units, damage spots, machinery and the ground shadow match the generator', async () => {
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossS1/damage.ts');
    const { MACHINE, TRACKS, TRACK_L } = await import('../../tools/spritegen/units/bossS1/hull.ts');
    const { GROUND_SHADOW } = await import('../../tools/spritegen/buildCoreS1Boss.ts');
    expect(V8_S1_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect(V8_S1_TRACKS).toEqual(TRACKS);
    expect(V8_S1_TRACK_L).toBe(TRACK_L);
    expect([...V8_S1_GROUND_SHADOW]).toEqual([...GROUND_SHADOW]);
    for (const k of ['stacks', 'aa', 'mast', 'headlights', 'blinkers', 'alarms'] as const) expect(V8_S1_MACHINE[k], k).toEqual(MACHINE[k]);
  });

  it('flag on: every overlay sprite exists in the pack, across entry, damage tiers, armour broken and the defeat sequence', () => {
    const all = [...V8_S1_TURRETS];
    const seen = sweepOverlay(pack, v8S1Overlay, [
      [0, 0, 100, -1, all], [0, 0, 0, -1, all], [0, 1, 0, -1, all], [1, 2, 0, -1, all.slice(2)],
      [1, 2, 0, -1, []], [2, 3, 0, -1, []], [0, 3, 0, 10, []], [0, 3, 0, 60, []], [0, 3, 0, 100, []], [0, 3, 0, 150, []],
    ]);
    expectFamilies(seen, ['v8b_s1_shadow', 'v8b_s1_dust', 'v8b_s1_aa', 'v8b_s1_exhaust', 'v8b_s1_soot', 'v8b_s1_bigsoot', 'v8b_s1_bigdust', 'v8b_s1_fire', 'v8b_s1_bigfire', 'v8b_s1_scorch', 'v8b_s1_lamp_red_on', 'v8b_s1_glow_core', 'v8b_s1_glow_head', 'v8b_s1_spark']);
  });
});

describe('core-s2-boss: boss_s2_dreadnought', () => {
  const pack = loadPack('core-s2-boss');
  const { manifest, byId, inspect } = pack;
  const P = 'v8b_cs2_';

  it('replaces every legacy Core S2 boss sprite; the four twin turrets resolve through one 9-direction set', () => {
    expect(replacedIds(pack)).toEqual([
      'boss_s2_aa_l', 'boss_s2_aa_r', 'boss_s2_core_bay', 'boss_s2_core_exposed', 'boss_s2_core_locked',
      'boss_s2_hulk_split', 'boss_s2_hull', 'boss_s2_hull_scar_1', 'boss_s2_hull_scar_2',
      'boss_s2_hull_scar_3', 'boss_s2_shutter_left', 'boss_s2_shutter_right', 'boss_s2_turret_fl',
      'boss_s2_turret_fr', 'boss_s2_turret_rl', 'boss_s2_turret_rr', 'boss_s2_turret_wreck',
      'boss_s2_turret_wreck_1', 'boss_s2_wake_0', 'boss_s2_wake_1', 'boss_s2_wake_2', 'boss_s2_wake_3',
    ]);
    expect(manifest.dirSets).toEqual(['fl', 'fr', 'rl', 'rr'].map((s) => ({ base: `${P}turret`, count: 9, replaces: `boss_s2_turret_${s}` })));
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_s2_hull')).toBe(`${P}hull`);
    expect(mapping.aliases.get('boss_s2_hulk_split')).toBe(`${P}wreck`);
    expect(mapping.aliases.get('boss_s2_turret_fl')).toBe(`${P}turret_d04`);
    expect(mapping.aliases.get('boss_s2_aa_l')).toBe(`${P}battery_l`);
    expect(mapping.dirSets.get('boss_s2_turret_rr')).toEqual({ base: `${P}turret`, count: 9 });
    expect(mapping.dirSets.has('boss_s2_aa_r')).toBe(false); // fixed launchers: no runtime rotation
    for (const fam of [`${P}turret`, `${P}sec`]) expectOneFrame(pack, dirIds(fam, 9));
    for (let k = 0; k < V8_CS2_WASH_FRAMES; k++) expect(byId.has(`${P}wash_${k}`), `wash ${k}`).toBe(true);
    expect(byId.has(`${P}wash_${V8_CS2_WASH_FRAMES}`)).toBe(false);
  });

  it('Core boss scale: pointed-bow sea fortress (165..250 px wide, wider than long, no Phase 1 sway clipping), wake trailing >= 150 px past the stern', () => {
    const hull = inspect(byId.get(`${P}hull`)!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(165);
    expect(hull.bbox[0]).toBeLessThanOrEqual(250);
    expect(hull.bbox[0]).toBeGreaterThan(hull.bbox[1] * 1.25);
    // the woven sea runs #0f2e4e .. #1a4a6a (luma <= 0.26): the hull's mean luma stays well above it
    expect(hull.meanLuma / 255).toBeGreaterThan(0.4);
    const wash = byId.get(`${P}wash_0`)!;
    const hullE = byId.get(`${P}hull`)!;
    expect(wash.h - wash.anchorY - (hullE.h - hullE.anchorY)).toBeGreaterThanOrEqual(150);
  });

  it('flag on: sea-fortress data (wash via overlay, one full-size scar layer, long water shadow, whole hulk)', () => {
    expect(BOSS_S2_VISUAL_SPEC.overlay).toBe(v8CoreS2Overlay);
    expect(BOSS_S2_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_S2_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_S2_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: [`${P}dmg_1`, `${P}dmg_2`, `${P}dmg_3`], offsetX: 0, offsetY: 0 }]);
    const sh = BOSS_S2_VISUAL_SPEC.shadowParts[0]!;
    expect([sh.shadowDx, sh.shadowDy]).toEqual([...V8_CS2_HULL_SHADOW]);
    const batteries = BOSS_S2_VISUAL_SPEC.parts.filter((p) => p.partId.includes('_aa_'));
    expect(batteries.map((p) => [p.aimsAtPlayer, p.wreckedSpriteId])).toEqual([[false, `${P}battery_wreck`], [false, `${P}battery_wreck`]]);
    expect(BOSS_S2_VISUAL_SPEC.parts.filter((p) => p.partId.includes('_turret_')).every((p) => p.aimsAtPlayer)).toBe(true);
    expect(BOSS_S2_VISUAL_SPEC.cores[0]!.coreLightRgb).toEqual([1.0, 0.56, 0.2]);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = BOSSES.boss_s2_dreadnought;
    const unit = 256;
    expectPartsOnSim(def, BOSS_S2_VISUAL_SPEC.parts, unit);
    const core = BOSS_S2_VISUAL_SPEC.cores[0]!;
    const simCore = def.parts.find((q) => q.id === core.corePartId)!;
    expect([core.offsetX * unit, core.offsetY * unit]).toEqual([simCore.offsetXFx, simCore.offsetYFx]);
    const { SOCKETS, RADAR, STACKS, SECONDARIES } = await import('../../tools/spritegen/units/bossS2/hull.ts');
    const at = simOffset(def, unit);
    const sim = (id: string) => at(`boss_s2_dreadnought_${id}`);
    expect([...SOCKETS.core]).toEqual(sim('core'));
    expect([...SOCKETS.turrets].map((t) => [...t]).sort()).toEqual(['turret_fl', 'turret_fr', 'turret_rl', 'turret_rr'].map(sim).sort());
    expect([...SOCKETS.batteries].map((t) => [...t])).toEqual(['aa_l', 'aa_r'].map(sim));
    expect(V8_CS2_BATTERIES.map(([id, x, y]) => [id, x, y])).toEqual(['aa_l', 'aa_r'].map((s) => [`boss_s2_dreadnought_${s}`, ...sim(s)]));
    expect([...V8_CS2_RADAR]).toEqual([...RADAR]);
    expect(V8_CS2_STACKS.map((s) => [...s])).toEqual(STACKS.map((s) => [...s]));
    expect(V8_CS2_SECONDARIES.map((s) => [...s])).toEqual(SECONDARIES.map((s) => [...s]));
  });

  it('damage spots and wash constants match the generator', async () => {
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossS2/damage.ts');
    const { WASH, HULL_SHADOW } = await import('../../tools/spritegen/units/bossS2/fx.ts');
    expect(V8_CS2_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect(V8_CS2_WASH_FRAMES).toBe(WASH.frames);
    expect([...V8_CS2_HULL_SHADOW]).toEqual([...HULL_SHADOW]);
  });

  it('missile hatch doors cycle shut -> cracked -> open -> cracked, the two batteries out of step', () => {
    const states = new Set<string>();
    for (let t = 0; t < 480; t++) states.add(`${v8Cs2DoorState(t, 0)}${v8Cs2DoorState(t, 1)}`);
    expect(states.has('00') || states.has('01') || states.has('10')).toBe(true);
    expect(states.has('22')).toBe(false);
    expect([...new Set([...Array(480).keys()].map((t) => v8Cs2DoorState(t, 0)))].sort()).toEqual([0, 1, 2]);
  });

  it('flag on: every overlay sprite exists in the pack, across entry, damage tiers and the defeat sequence', () => {
    const parts = ['turret_fl', 'turret_fr', 'turret_rl', 'turret_rr', 'aa_l', 'aa_r'].map((s) => `boss_s2_dreadnought_${s}`);
    const seen = sweepOverlay(pack, v8CoreS2Overlay, [
      [0, 0, 100, -1, parts], [0, 0, 0, -1, parts], [0, 1, 0, -1, parts.slice(1)], [1, 2, 0, -1, parts.slice(3)],
      [2, 3, 0, -1, []], [0, 3, 0, 10, []], [0, 3, 0, 60, []], [0, 3, 0, 100, []], [0, 3, 0, 150, []],
    ]);
    expectFamilies(seen, ['wash', 'radar', 'sec', 'smoke', 'bigsoot', 'fire', 'bigfire', 'oil', 'debris', 'splash', 'doors', 'lamp_red_on', 'lamp_green_on', 'glow_core'].map((fam) => P + fam));
    const replaced = new Set(manifest.sprites.map((e) => e.replaces).filter(Boolean));
    for (const s of BOSS_S2_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
    for (const s of BOSS_S2_VISUAL_SPEC.shadowParts) expect(byId.has(s.spriteId) || replaced.has(s.spriteId), s.spriteId).toBe(true);
    for (const p of BOSS_S2_VISUAL_SPEC.parts) expect(byId.has(p.wreckedSpriteId) || replaced.has(p.wreckedSpriteId), p.wreckedSpriteId).toBe(true);
  });
});

describe('core-s3-boss: boss_s3_rail_fortress', () => {
  const pack = loadPack('core-s3-boss');
  const { manifest, byId, inspect, share } = pack;
  const TURRET_PARTS = V8_CS3_TURRETS.map(([id]) => id);
  const CORE_PART = 'boss_s3_rail_fortress_core';
  function state(o: Partial<BossOverlayState> & { alive?: readonly string[]; shut?: readonly string[] }): BossOverlayState {
    const alive = o.alive ?? TURRET_PARTS;
    const shut = o.shut ?? [];
    return {
      time: o.time ?? 0.5, tick: o.tick ?? 0, phaseIndex: o.phaseIndex ?? 0, scarTier: o.scarTier ?? 0,
      entryTicksLeft: o.entryTicksLeft ?? 0, wreckAge: o.wreckAge ?? -1, x: o.x ?? 135,
      partAlive: (id) => id === CORE_PART || alive.includes(id),
      partShutterOpen: (id) => !shut.includes(id),
      bossVx: () => o.x === undefined ? 0 : 1,
    };
  }

  it('replaces all 20 legacy S3 boss sprites; cannons and racks resolve through 9-direction sets', () => {
    expect(replacedIds(pack)).toEqual([
      'boss_s3_bogie_0', 'boss_s3_bogie_1', 'boss_s3_bogie_2', 'boss_s3_bogie_3', 'boss_s3_core_bay',
      'boss_s3_core_exposed', 'boss_s3_core_locked', 'boss_s3_hulk_split', 'boss_s3_hull',
      'boss_s3_hull_scar_1', 'boss_s3_hull_scar_2', 'boss_s3_hull_scar_3', 'boss_s3_shutter_left',
      'boss_s3_shutter_right', 'boss_s3_turret_fl', 'boss_s3_turret_fr', 'boss_s3_turret_rl',
      'boss_s3_turret_rr', 'boss_s3_turret_wreck', 'boss_s3_turret_wreck_1',
    ]);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_cs3_cannon', count: 9, replaces: 'boss_s3_turret_fl' },
      { base: 'v8b_cs3_cannon', count: 9, replaces: 'boss_s3_turret_fr' },
      { base: 'v8b_cs3_rack', count: 9, replaces: 'boss_s3_turret_rl' },
      { base: 'v8b_cs3_rack', count: 9, replaces: 'boss_s3_turret_rr' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_s3_hull')).toBe('v8b_cs3_hull');
    expect(mapping.aliases.get('boss_s3_hulk_split')).toBe('v8b_cs3_wreck');
    expect(mapping.aliases.get('boss_s3_shutter_left')).toBe('v8b_cs3_door_l');
    expect(mapping.aliases.get('boss_s3_turret_fl')).toBe('v8b_cs3_cannon_d04');
    expect(mapping.aliases.get('boss_s3_turret_rr')).toBe('v8b_cs3_rack_d04');
    expect(mapping.dirSets.get('boss_s3_turret_rl')).toEqual({ base: 'v8b_cs3_rack', count: 9 });
    for (const fam of ['v8b_cs3_cannon', 'v8b_cs3_rack']) expectOneFrame(pack, dirIds(fam, 9));
    for (const fam of ['v8b_cs3_drive_l_', 'v8b_cs3_drive_r_']) expectOneFrame(pack, loopIds(fam, V8_CS3_DRIVE_FRAMES));
  });

  it('a massive engine that still fits the screen at hover y 90: hull >= 150 x 150 px, nothing above y 8', () => {
    const e = byId.get('v8b_cs3_hull')!;
    const hull = inspect(e);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(150);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(150);
    expect(90 - (e.anchorY - hull.box[1])).toBeGreaterThanOrEqual(8);
  });

  it('hot accent: the hull carries molten amber (the furnace, crucibles, chutes and grille glow)', () => {
    const e = byId.get('v8b_cs3_hull')!;
    const amber = rampSet('core_amber');
    expect(share(e, (r, g, b) => amber.has(hex(r, g, b))) * inspect(e).opaque).toBeGreaterThan(400);
  });

  it('flag on: foundry-engine data (overlay, one full-size scar layer, hatch-leaf shutter, whole hulk)', () => {
    const s = BOSS_S3_VISUAL_SPEC;
    expect(s.overlay).toBe(v8CoreS3Overlay);
    expect(s.hulkWhole).toBe(true);
    expect(s.overlayDrawsShutteredParts).toBe(true);
    expect(s.animatedLayers).toEqual([]);
    expect(s.shadowParts).toEqual([]);
    expect(s.scarLayers).toEqual([{ tierSprites: ['v8b_cs3_dmg_1', 'v8b_cs3_dmg_2', 'v8b_cs3_dmg_3'], offsetX: 0, offsetY: 0 }]);
    expect(s.cores[0]!.shutter).toMatchObject({ pocketHalfWPx: 18, maxVisibleH2x: 72, retractFactor: 0.94 });
    expect(s.cores[0]!).toMatchObject({ coreLightRgb: [1.0, 0.5, 0.12], coreLightRadius2x: 124, coreLightIntensity: 0.4 });
    expect(s.turretShutterCue).toMatchObject({ minPhaseIndex: 0, steamJetLengthPx: 18 });
  });

  it('sim sockets are untouched: visual parts, rig and generator sockets sit exactly on the sim part offsets', async () => {
    const def = BOSSES.boss_s3_rail_fortress;
    const sim = simOffset(def);
    for (const p of BOSS_S3_VISUAL_SPEC.parts) expect([p.offsetX, p.offsetY], p.partId).toEqual(sim(p.partId));
    expect([BOSS_S3_VISUAL_SPEC.cores[0]!.offsetX, BOSS_S3_VISUAL_SPEC.cores[0]!.offsetY]).toEqual(sim(CORE_PART));
    for (const [id, x, y] of V8_CS3_TURRETS) expect([x, y], id).toEqual(sim(id));
    const { SOCKETS } = await import('../../tools/spritegen/units/bossS3/hull.ts');
    expect(SOCKETS.core).toEqual(sim(CORE_PART));
    for (const k of ['fl', 'fr', 'rl', 'rr'] as const) expect(SOCKETS.turrets[k]).toEqual(sim(`boss_s3_rail_fortress_turret_${k}`));
  });

  it('geometry constants match the generator (damage spots, shadows, stacks, crucibles, chutes, wheels)', async () => {
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossS3/damage.ts');
    const { HULL_SHADOW, TALL_SHADOW } = await import('../../tools/spritegen/units/bossS3/fx.ts');
    const { CHUTES, CRUCIBLES, STACKS, WHEEL_R, WHEEL_X } = await import('../../tools/spritegen/units/bossS3/hull.ts');
    const { DRIVE_FRAMES } = await import('../../tools/spritegen/units/bossS3/parts.ts');
    expect(V8_CS3_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect([...V8_CS3_HULL_SHADOW]).toEqual([...HULL_SHADOW]);
    expect([...V8_CS3_TALL_SHADOW]).toEqual([...TALL_SHADOW]);
    expect(V8_CS3_STACKS).toEqual(STACKS);
    expect(V8_CS3_CRUCIBLES).toEqual(CRUCIBLES);
    expect(V8_CS3_CHUTES).toEqual(CHUTES);
    expect(V8_CS3_WHEEL_X).toBe(WHEEL_X);
    expect(V8_CS3_DRIVE_FRAMES).toBe(DRIVE_FRAMES);
    // the wheels roll without slipping at the 1 px/tick ground speed
    expect(V8_CS3_TICKS_PER_DRIVE_FRAME * V8_CS3_DRIVE_FRAMES).toBeCloseTo(2 * Math.PI * WHEEL_R, 9);
  });

  it('wheels roll with time; a shut turret is hooded; dead turrets burn; the overlay is deterministic', () => {
    const run = (o: Parameters<typeof state>[0]) => { const out: BossOverlaySprite[] = []; v8CoreS3Overlay(state(o), out); return out.map((s) => ({ ...s })); };
    const wheel = (t: number) => run({ time: t }).find((o) => o.id.startsWith('v8b_cs3_drive_l_') && o.layer === 'under')!.id;
    expect(wheel(0.5)).not.toBe(wheel(0.5 + V8_CS3_TICKS_PER_DRIVE_FRAME * 1.01));
    expect(wheel(0.5)).toBe(wheel(0.5 + V8_CS3_TICKS_PER_DRIVE_FRAME * V8_CS3_DRIVE_FRAMES));
    const hoods = run({ phaseIndex: 1, shut: ['boss_s3_rail_fortress_turret_fl'] }).filter((o) => (o.id as string) === 'v8b_cs3_hood');
    expect(hoods.map((o) => [o.x, o.y])).toEqual([[-28, 20]]);
    expect(run({}).some((o) => (o.id as string) === 'v8b_cs3_hood')).toBe(false);
    const dead = run({ alive: TURRET_PARTS.slice(1) });
    expect(dead.some((o) => o.id.startsWith('v8b_cs3_fire_') || o.id.startsWith('v8b_cs3_bigfire_'))).toBe(true);
    expect(run({ time: 77.5, scarTier: 2 })).toEqual(run({ time: 77.5, scarTier: 2 }));
  });

  it('flag on: every overlay sprite exists in the pack, across entry, damage tiers, shutters and the defeat sequence', () => {
    const seen = new Set<string>();
    for (const [phase, tier, entry, wreck, alive, moving] of [
      [0, 0, 100, -1, TURRET_PARTS, false], [0, 0, 0, -1, TURRET_PARTS, true], [1, 1, 0, -1, TURRET_PARTS.slice(1), false],
      [1, 2, 0, -1, TURRET_PARTS.slice(2), true], [2, 3, 0, -1, [], false], [2, 3, 0, 10, [], false],
      [2, 3, 0, 60, [], false], [2, 3, 0, 100, [], false], [2, 3, 0, 150, [], false],
    ] as const) {
      for (let t = 0; t < 480; t += 7) {
        const out: BossOverlaySprite[] = [];
        const shut = t % 14 === 0 ? TURRET_PARTS : [];
        v8CoreS3Overlay(state({ time: t + 0.5, tick: t, phaseIndex: phase, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, alive, shut, ...(moving ? { x: 100 } : {}) }), out);
        expectOverlay(pack, out);
        for (const o of out) seen.add(o.id);
      }
    }
    expectFamilies(seen, [
      'v8b_cs3_tall_sil', 'v8b_cs3_hull', 'v8b_cs3_drive_l', 'v8b_cs3_drive_r', 'v8b_cs3_wreck', 'v8b_cs3_slagpool', 'v8b_cs3_pour',
      'v8b_cs3_drop', 'v8b_cs3_ember', 'v8b_cs3_hood', 'v8b_cs3_glow_vent', 'v8b_cs3_glow_eye', 'v8b_cs3_glow_amber',
      'v8b_cs3_bigsmoke', 'v8b_cs3_bigsoot', 'v8b_cs3_steam', 'v8b_cs3_fire', 'v8b_cs3_bigfire', 'v8b_cs3_spark',
    ]);
    for (const l of BOSS_S3_VISUAL_SPEC.scarLayers) for (const f of l.tierSprites) expect(byId.has(f), f).toBe(true);
    const replaced = new Set(replacedIds(pack));
    for (const p of BOSS_S3_VISUAL_SPEC.parts) for (const id of [p.liveSpriteId, p.wreckedSpriteId]) expect(replaced.has(id), id).toBe(true);
    for (const c of BOSS_S3_VISUAL_SPEC.cores) {
      for (const id of [c.lockedSpriteId, c.exposedSpriteId, c.baySpriteId, c.shutter?.leftSpriteId, c.shutter?.rightSpriteId]) if (id) expect(replaced.has(id), id).toBe(true);
    }
  });
});

describe('core-s4-boss: boss_s4_twin_leviathan', () => {
  const pack = loadPack('core-s4-boss');
  const { manifest, byId, px, inspect, share } = pack;
  const P = 'boss_s4_twin_leviathan_';

  it('replaces all 20 legacy Sector 4 boss sprites; each turret resolves through a 16-direction set', () => {
    expect(replacedIds(pack)).toEqual([
      'boss_s4_core_bay', 'boss_s4_core_exposed', 'boss_s4_core_locked', 'boss_s4_hulk_split',
      'boss_s4_hull', 'boss_s4_hull_scar_1', 'boss_s4_hull_scar_2', 'boss_s4_hull_scar_3',
      'boss_s4_shutter_left', 'boss_s4_shutter_right', 'boss_s4_treads_0', 'boss_s4_treads_1',
      'boss_s4_treads_2', 'boss_s4_treads_3', 'boss_s4_turret_fl', 'boss_s4_turret_fr', 'boss_s4_turret_rl',
      'boss_s4_turret_rr', 'boss_s4_turret_wreck', 'boss_s4_turret_wreck_1',
    ]);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_s4_tf', count: 16, replaces: 'boss_s4_turret_fl' },
      { base: 'v8b_s4_tf', count: 16, replaces: 'boss_s4_turret_fr' },
      { base: 'v8b_s4_tr', count: 16, replaces: 'boss_s4_turret_rl' },
      { base: 'v8b_s4_tr', count: 16, replaces: 'boss_s4_turret_rr' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_s4_hulk_split')).toBe('v8b_s4_wreck');
    expect(mapping.aliases.get('boss_s4_turret_fl')).toBe('v8b_s4_tf_d08');
    expect(mapping.aliases.get('boss_s4_turret_rr')).toBe('v8b_s4_tr_d08');
    expect(mapping.dirSets.get('boss_s4_turret_fr')).toEqual({ base: 'v8b_s4_tf', count: 16 });
    for (const fam of ['v8b_s4_tf', 'v8b_s4_tr']) expectOneFrame(pack, dirIds(fam, 16));
  });

  it('dominates the screen: the twin hulls plus outer tracks span >= 180 px, hulls >= 110 px long, a gap between them', () => {
    const l = byId.get('v8b_s4_hull_l')!, r = byId.get('v8b_s4_hull_r')!;
    const tr = byId.get('v8b_s4_track_ro_0')!;
    const L = inspect(l), R = inspect(r);
    expect(L.bbox[1]).toBeGreaterThanOrEqual(110);
    expect(R.bbox[1]).toBeGreaterThanOrEqual(110);
    const outer = V8_S4_TRACK_X[0] + inspect(tr).bbox[0] / 2;
    expect(outer * 2).toBeGreaterThanOrEqual(180);
    // open ground between the hulls (the bridge spans it): the hull sprites stop short of the centre line
    expect(l.anchorX - (L.box[2] + 1)).toBeGreaterThanOrEqual(10);
    expect(R.box[0] - r.anchorX).toBeGreaterThanOrEqual(10);
  });

  it('every part socket sits on its hull: turrets on the barbettes and cores in the cupolas (opaque hull pixels)', () => {
    for (const p of BOSSES.boss_s4_twin_leviathan.parts) {
      const x = p.offsetXFx / 256, y = p.offsetYFx / 256;
      const e = byId.get(x < 0 ? 'v8b_s4_hull_l' : 'v8b_s4_hull_r')!;
      for (const [dx, dy] of [[0, 0], [-8, 0], [8, 0], [0, -8], [0, 8]] as const) {
        expect(px(e, e.anchorX + x + dx, e.anchorY + y + dy)[3], `${p.id} ${dx},${dy}`).toBe(255);
      }
    }
  });

  it('never sand-coloured: the machine sprites stay out of the tan/ochre band of the dune arena', () => {
    for (const e of manifest.sprites.filter(untagged('fx', 'scar', 'core', 'shutter', 'track', 'wreck', 'shadow'))) {
      // desert tan / ochre: hue 25-60, moderately saturated, mid value (signal orange is hue < 25 or very saturated)
      const tan = share(e, (r, g, b) => { const [h, s, v] = hsv(r, g, b); return h >= 25 && h <= 60 && s > 0.2 && s < 0.6 && v > 0.3; });
      expect(tan, `${e.id} tan fraction`).toBeLessThan(0.02);
    }
  });

  it('long hard shadows: each hull and the bridge throw a ground shadow reaching >= 8 px past them to the lower-right', () => {
    for (const [obj, shd] of [['v8b_s4_hull_r', 'v8b_s4_shadow_r'], ['v8b_s4_hull_l', 'v8b_s4_shadow_l'], ['v8b_s4_bridge_intact', 'v8b_s4_shadow_bridge_intact']] as const) {
      const o = byId.get(obj)!, s = byId.get(shd)!;
      expect(s.silhouette, shd).toBe(true);
      const ob = inspect(o).box, sb = inspect(s).box;
      const oRight = ob[2] - o.anchorX, sRight = sb[2] - s.anchorX;
      const oBottom = ob[3] - o.anchorY, sBottom = sb[3] - s.anchorY;
      expect(sRight - oRight, `${shd} x reach`).toBeGreaterThanOrEqual(8);
      expect(sBottom - oBottom, `${shd} y reach`).toBeGreaterThanOrEqual(0);
    }
  });

  it('flag on: overlay rig (no renderer hull, treads, scars or shadow parts), aiming turrets, whole hulk', () => {
    expect(BOSS_S4_VISUAL_SPEC.overlay).toBe(v8S4Overlay);
    expect(BOSS_S4_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(byId.has(BOSS_S4_VISUAL_SPEC.hullSpriteId)).toBe(false);
    expect(BOSS_S4_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_S4_VISUAL_SPEC.scarLayers).toEqual([]);
    expect(BOSS_S4_VISUAL_SPEC.shadowParts).toEqual([]);
    expect(BOSS_S4_VISUAL_SPEC.parts.every((p) => p.aimsAtPlayer && p.hideWhenWrecked)).toBe(true);
    expect(BOSS_S4_VISUAL_SPEC.trackRuts.map((r) => r.offsetX)).toEqual([-V8_S4_TRACK_X[0], V8_S4_TRACK_X[0]]);
    const shutter = BOSS_S4_VISUAL_SPEC.cores[0]!.shutter!;
    const leaf = byId.get('v8b_s4_shutter_l')!;
    // the two leaves exactly cover the reactor: each leaf is pocketHalfWPx + 2 wide and at least maxVisibleH2x / 2 tall
    expect(leaf.w - 2).toBe(shutter.pocketHalfWPx);
    expect(shutter.maxVisibleH2x / 2).toBeLessThanOrEqual(leaf.h);
    // the burnt pit that covers each exposed core in the wreck pass is wider than the core sprite's disc
    expect(byId.get('v8b_s4_core_dead')!.w).toBeGreaterThan(byId.get('v8b_s4_core_exposed')!.w);
  });

  it('sim sockets are untouched: visual parts, cores and the generator sockets sit exactly on the sim offsets', async () => {
    const def = BOSSES.boss_s4_twin_leviathan;
    expectPartsOnSim(def, BOSS_S4_VISUAL_SPEC.parts);
    for (const c of BOSS_S4_VISUAL_SPEC.cores) {
      const simCore = def.parts.find((q) => q.id === c.corePartId)!;
      expect([c.offsetX * 256, c.offsetY * 256], c.corePartId).toEqual([simCore.offsetXFx, simCore.offsetYFx]);
    }
    const { SOCKETS } = await import('../../tools/spritegen/units/bossS4/hull.ts');
    const at = simOffset(def);
    const sim = (id: string) => at(`${P}${id}`);
    for (const [k, v] of Object.entries(SOCKETS.turrets)) expect([...v], k).toEqual(sim(`turret_${k}`));
    for (const [k, v] of Object.entries(SOCKETS.cores)) expect([...v], k).toEqual(sim(`core_${k}`));
  });

  it('damage spots, drag, tracks, plumes and stacks match the generator', async () => {
    const { DAMAGE_SPOTS, DRAG } = await import('../../tools/spritegen/units/bossS4/damage.ts');
    const { PLUME } = await import('../../tools/spritegen/units/bossS4/fx.ts');
    const { STACKS, TRACK_FRAMES, trackX } = await import('../../tools/spritegen/units/bossS4/hull.ts');
    expect(V8_S4_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect(V8_S4_DRAG).toBe(DRAG);
    expect(V8_S4_TRACK_FRAMES).toBe(TRACK_FRAMES);
    expect(V8_S4_PLUME_FRAMES).toBe(PLUME.frames);
    expect([...V8_S4_TRACK_X]).toEqual([trackX(1, 'o'), trackX(1, 'i')]);
    expect(V8_S4_STACKS).toEqual(STACKS(1));
  });

  it('flag on: every overlay sprite exists, per-hull states (one down either side), damage tiers and the defeat sequence', () => {
    const all = ['turret_fl', 'turret_rl', 'turret_fr', 'turret_rr', 'core_l', 'core_r'].map((k) => `${P}${k}`);
    const without = (...ks: string[]) => all.filter((id) => !ks.some((k) => id === `${P}${k}`));
    const seen = new Set<string>();
    const cases: [number, number, number, readonly string[], number][] = [
      [0, 100, -1, all, 1], [0, 0, -1, all, 1], [1, 0, -1, without('turret_fl'), 1], [1, 0, -1, without('turret_fl', 'turret_rl'), 0.3],
      [2, 0, -1, without('turret_fl', 'turret_rl', 'core_l'), 1], [2, 0, -1, without('turret_fr', 'turret_rr', 'core_r'), 1],
      [3, 0, -1, without('turret_fl', 'turret_rl', 'core_l', 'turret_fr', 'turret_rr'), 0.2],
      [3, 0, 10, [], 0], [3, 0, 60, [], 0], [3, 0, 100, [], 0], [3, 0, 150, [], 0],
    ];
    for (const [tier, entry, wreck, alive, coreFrac] of cases) {
      for (let t = 0; t < 480; t += 7) {
        const out: BossOverlaySprite[] = [];
        const st: BossOverlayState = {
          time: t + 0.5, tick: t, phaseIndex: 0, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, x: 135,
          partAlive: (id) => alive.includes(id),
          partInfo: (id) => (alive.includes(id) ? { dx: 0, dy: 0, hpFrac: id.includes('core') ? coreFrac : 1 } : null),
        };
        v8S4Overlay(st, out);
        expectOverlay(pack, out);
        for (const o of out) seen.add(o.id);
      }
    }
    expect([...seen].filter((id) => id.startsWith('v8b_s4_bridge_')).sort()).toEqual(['v8b_s4_bridge_brk_l', 'v8b_s4_bridge_brk_r', 'v8b_s4_bridge_intact', 'v8b_s4_bridge_wreck']);
    expectFamilies(seen, [
      'v8b_s4_hull_l', 'v8b_s4_hull_r', 'v8b_s4_dmg_l', 'v8b_s4_dmg_r', 'v8b_s4_dead_l', 'v8b_s4_dead_r', 'v8b_s4_track_lo', 'v8b_s4_track_ri',
      'v8b_s4_shadow_l', 'v8b_s4_shadow_dead_r', 'v8b_s4_plume', 'v8b_s4_spray', 'v8b_s4_bigdust', 'v8b_s4_turret_wreck', 'v8b_s4_smoke',
      'v8b_s4_soot', 'v8b_s4_fire', 'v8b_s4_bigfire', 'v8b_s4_spark', 'v8b_s4_scorch', 'v8b_s4_lamp_red_on', 'v8b_s4_core_dead',
    ]);
  });

  it('a dead hull is drawn as the dragged wreck, never with its live hull, and only the live hull runs its tracks', () => {
    const alive = [`${P}turret_fr`, `${P}turret_rr`, `${P}core_r`];
    const out: BossOverlaySprite[] = [];
    v8S4Overlay({
      time: 40, tick: 40, phaseIndex: 2, scarTier: 2, entryTicksLeft: 0, wreckAge: -1, x: 135,
      partAlive: (id) => alive.includes(id), partInfo: () => ({ dx: 0, dy: 0, hpFrac: 1 }),
    }, out);
    const ids = out.map((o) => o.id as string);
    expect(ids).toContain('v8b_s4_dead_l');
    expect(ids).not.toContain('v8b_s4_hull_l');
    expect(ids).toContain('v8b_s4_hull_r');
    expect(ids.some((id) => id.startsWith('v8b_s4_track_l'))).toBe(false);
    expect(ids.some((id) => id.startsWith('v8b_s4_track_r'))).toBe(true);
    expect(out.find((o) => (o.id as string) === 'v8b_s4_dead_l')!.y).toBeGreaterThanOrEqual(V8_S4_DRAG);
  });
});

describe('core-s5-boss: boss_s5_cryo_carrier', () => {
  const pack = loadPack('core-s5-boss');
  const { manifest, byId, inspect } = pack;
  const rampHas = (st: { colours: Set<string> }, ramp: string) => [...rampSet(ramp)].some((h) => st.colours.has(h));

  it('replaces all 22 legacy Sector 5 boss sprites; the four turrets resolve through two 16-direction sets', () => {
    expect(replacedIds(pack)).toEqual([
      'boss_s5_core_bay', 'boss_s5_core_exposed', 'boss_s5_core_locked', 'boss_s5_hulk_split',
      'boss_s5_hull', 'boss_s5_hull_scar_1', 'boss_s5_hull_scar_2', 'boss_s5_hull_scar_3',
      'boss_s5_pylon_l', 'boss_s5_pylon_r', 'boss_s5_shutter_left', 'boss_s5_shutter_right',
      'boss_s5_treads_0', 'boss_s5_treads_1', 'boss_s5_treads_2', 'boss_s5_treads_3', 'boss_s5_turret_fl',
      'boss_s5_turret_fr', 'boss_s5_turret_rl', 'boss_s5_turret_rr', 'boss_s5_turret_wreck',
      'boss_s5_turret_wreck_1',
    ]);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_s5_gun', count: 16, replaces: 'boss_s5_turret_fl' },
      { base: 'v8b_s5_gun', count: 16, replaces: 'boss_s5_turret_fr' },
      { base: 'v8b_s5_mortar', count: 16, replaces: 'boss_s5_turret_rl' },
      { base: 'v8b_s5_mortar', count: 16, replaces: 'boss_s5_turret_rr' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_s5_hull')).toBe('v8b_s5_hull');
    expect(mapping.aliases.get('boss_s5_hulk_split')).toBe('v8b_s5_wreck');
    expect(mapping.aliases.get('boss_s5_turret_fl')).toBe('v8b_s5_gun_d08');
    expect(mapping.aliases.get('boss_s5_turret_rr')).toBe('v8b_s5_mortar_d08');
    expect(mapping.dirSets.get('boss_s5_turret_rl')).toEqual({ base: 'v8b_s5_mortar', count: 16 });
    for (const fam of ['v8b_s5_gun', 'v8b_s5_mortar']) expectOneFrame(pack, dirIds(fam, 16));
  });

  it('boss scale and look: 180-250 px wide, shared gunmetal armour with ice-white plates and signal orange, cold cyan only in the reactor', () => {
    const hull = inspect(byId.get('v8b_s5_hull')!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(180);
    expect(hull.bbox[0]).toBeLessThanOrEqual(250);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(140);
    // dark gunmetal base with crisp ice-white plates against bright arctic snow
    expect(hull.meanLum).toBeLessThan(0.36);
    expect(rampHas(hull, 'crane_gunmetal') && rampHas(hull, 'cryo_frost') && rampHas(hull, 'livery_orange') && rampHas(hull, 'citadel_iron')).toBe(true);
    expect(rampHas(hull, 'ace_navy')).toBe(false);
    // the cold cyan-white reactor ramp (`glass`) appears on the reactor sprites, and on the hull only as bridge glazing
    for (const id of ['v8b_s5_core_bay', 'v8b_s5_core_exposed', 'v8b_s5_core_locked']) expect(rampHas(inspect(byId.get(id)!), 'glass'), id).toBe(true);
    for (const e of manifest.sprites) {
      if (e.tags.includes('core') || e.id === 'v8b_s5_glow_core' || e.tags.includes('hull') || e.tags.includes('scar') || e.tags.includes('track') || e.tags.includes('hulk') || e.tags.includes('sink')) continue;
      expect(rampHas(inspect(e), 'glass'), `${e.id} uses the reactor cyan`).toBe(false);
    }
  });

  it('flag on: crawler-carrier data (overlay, one full-size scar layer, wide ruts, whole hulk, new shutter pockets)', () => {
    expect(BOSS_S5_VISUAL_SPEC.overlay).toBe(v8S5Overlay);
    expect(BOSS_S5_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_S5_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_S5_VISUAL_SPEC.shadowParts).toEqual([]);
    expect(BOSS_S5_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: ['v8b_s5_dmg_1', 'v8b_s5_dmg_2', 'v8b_s5_dmg_3'], offsetX: 0, offsetY: 0 }]);
    expect(BOSS_S5_VISUAL_SPEC.trackRuts.map((r) => r.offsetX)).toEqual([-V8_S5_TRACK_X, V8_S5_TRACK_X]);
    expect(BOSS_S5_VISUAL_SPEC.cores[0]!.shutter).toMatchObject({ pocketHalfWPx: 17, maxVisibleH2x: 64 });
    expect(BOSS_S5_VISUAL_SPEC.parts.find((p) => p.partId.endsWith('pylon_r'))!.wreckedSpriteId).toBe('v8b_s5_pylon_wreck');
    expect(BOSS_S5_VISUAL_SPEC.parts.filter((p) => p.partId.includes('_turret_')).every((p) => p.aimsAtPlayer)).toBe(true);
    // the shutter leaf fills its pocket: leaf frame width == pocket + 1
    expect(byId.get('v8b_s5_shutter_l')!.w).toBe(18);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = BOSSES.boss_s5_cryo_carrier;
    expectPartsOnSim(def, BOSS_S5_VISUAL_SPEC.parts);
    const at = simOffset(def);
    const sim = (id: string) => at(`boss_s5_cryo_carrier_${id}`);
    const { SOCKETS, GEO } = await import('../../tools/spritegen/units/bossS5/hull.ts');
    expect([...SOCKETS.core]).toEqual(sim('core'));
    for (const k of ['fl', 'fr', 'rl', 'rr'] as const) expect([...SOCKETS.turrets[k]]).toEqual(sim(`turret_${k}`));
    for (const k of ['l', 'r'] as const) expect([...SOCKETS.pylons[k]]).toEqual(sim(`pylon_${k}`));
    // runtime geometry mirrors the generator
    expect([GEO.trackX, GEO.trackY1, GEO.tankX, GEO.tankR]).toEqual([V8_S5_TRACK_X, V8_S5_TRACK_Y1, V8_S5_TANK_X, V8_S5_TANK_R]);
    expect(GEO.bays.map((b) => [...b])).toEqual(V8_S5_BAYS.map((b) => [...b]));
    expect(GEO.laneEnds.map((b) => [...b])).toEqual(V8_S5_LANE_ENDS.map((b) => [...b]));
    expect(GEO.stacks.map((b) => [...b])).toEqual(V8_S5_STACKS.map((b) => [...b]));
    expect([...GEO.funnel]).toEqual([...V8_S5_FUNNEL]);
    expect([...GEO.mast]).toEqual([...V8_S5_MAST]);
    // the twin tracks straddle the stage's central crevasse (x 112..158 px) at every waypoint x (129..141)
    for (const bx of [129, 135, 141]) {
      expect(bx - GEO.trackX + GEO.trackHW).toBeLessThan(112);
      expect(bx + GEO.trackX - GEO.trackHW).toBeGreaterThan(158);
    }
  });

  it('damage tables and frame counts match the generator', async () => {
    const { DAMAGE, TANK_RUPTURES } = await import('../../tools/spritegen/units/bossS5/damage.ts');
    expect(V8_S5_DAMAGE).toEqual(DAMAGE);
    expect(V8_S5_TANK_RUPTURES).toEqual(TANK_RUPTURES);
    for (const [k, n] of [['track_l', V8_S5_FRAMES.track], ['track_r', V8_S5_FRAMES.track], ['bay', V8_S5_FRAMES.bay], ['spray', V8_S5_FRAMES.spray],
      ['vapour', V8_S5_FRAMES.vapour], ['jet_e', V8_S5_FRAMES.jet], ['jet_w', V8_S5_FRAMES.jet], ['fire', V8_S5_FRAMES.fire], ['bigsoot', V8_S5_FRAMES.smoke],
      ['burst', V8_S5_FRAMES.burst], ['spark', V8_S5_FRAMES.spark], ['crack', V8_S5_FRAMES.crack], ['sink', V8_S5_FRAMES.sink]] as const) {
      expect(byId.has(`v8b_s5_${k}_${n - 1}`), `${k} ${n - 1}`).toBe(true);
      expect(byId.has(`v8b_s5_${k}_${n}`), `${k} ${n}`).toBe(false);
    }
    // bay doors cycle shut -> open -> shut, the two bays half a cycle apart
    const seq = Array.from({ length: 300 }, (_, t) => v8S5BayFrame(t, 0));
    expect(seq[0]).toBe(0);
    expect(Math.max(...seq)).toBe(3);
    expect(seq[299]).toBe(0);
    expect(v8S5BayFrame(150, 1)).toBe(0);
  });

  it('flag on: every overlay sprite exists, across entry, damage tiers, parts lost and the defeat', () => {
    const seen = new Set<string>();
    const all = BOSS_S5_VISUAL_SPEC.parts.map((p) => p.partId);
    const run = (t: number, tier: number, entry: number, wreck: number, alive: readonly string[]) => {
      const out: BossOverlaySprite[] = [];
      const st: BossOverlayState = {
        time: t + 0.5, tick: t, phaseIndex: 0, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, x: 135,
        partAlive: (id) => alive.includes(id),
      };
      v8S5Overlay(st, out);
      expectOverlay(pack, out);
      for (const o of out) seen.add(o.id);
      return out;
    };
    let t = 0;
    for (; t < 120; t += 3) run(t, 0, 120 - t, -1, all);
    for (const tier of [1, 2, 3]) for (let k = 0; k < 320; k += 5, t += 5) run(t, tier, 0, -1, all.slice(tier));
    for (let k = 0; k < 60; k += 3, t += 3) run(t, 3, 0, -1, []);
    for (const age of [0, 10, 40, 70, 82, 90, 110, 130, 150]) run(t + age, 3, 0, age, []);
    expectFamilies(seen, ['v8b_s5_shadow', 'v8b_s5_track_l', 'v8b_s5_track_r', 'v8b_s5_spray', 'v8b_s5_bay', 'v8b_s5_vapour', 'v8b_s5_glow_pylon', 'v8b_s5_glow_core',
      'v8b_s5_jet_w', 'v8b_s5_jet_e', 'v8b_s5_fire', 'v8b_s5_bigfire', 'v8b_s5_smoke', 'v8b_s5_soot', 'v8b_s5_bigsoot', 'v8b_s5_burst', 'v8b_s5_spark',
      'v8b_s5_crack', 'v8b_s5_icehole', 'v8b_s5_sink', 'v8b_s5_lamp_red', 'v8b_s5_lamp_amber', 'v8b_s5_lamp_off']);
    for (const s of BOSS_S5_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
  });
});

describe('core-s6-boss: boss_s6_otakebi', () => {
  const pack = loadPack('core-s6-boss');
  const { manifest, byId, px, inspect } = pack;
  /** Every legacy Core S6 boss sprite id (src/render/sprites/bakery/bossS6.ts + the S6 spec in bossVisuals.ts). */
  const LEGACY_S6_IDS = [
    'boss_s6_hull', 'boss_s6_hulk_split', 'boss_s6_hull_scar_1', 'boss_s6_hull_scar_2', 'boss_s6_hull_scar_3',
    'boss_s6_thruster_0', 'boss_s6_thruster_1', 'boss_s6_thruster_2', 'boss_s6_thruster_3',
    'boss_s6_wing_fl', 'boss_s6_wing_fr', 'boss_s6_wing_rl', 'boss_s6_wing_rr', 'boss_s6_pylon_l', 'boss_s6_pylon_r',
    'boss_s6_turret_wreck', 'boss_s6_turret_wreck_1', 'boss_s6_core_locked', 'boss_s6_core_bay', 'boss_s6_core_exposed',
    'boss_s6_shutter_left', 'boss_s6_shutter_right',
  ] as const;
  const ID = 'boss_s6_otakebi';
  const BATTERIES = [`${ID}_wing_fl`, `${ID}_wing_fr`, `${ID}_wing_rl`, `${ID}_wing_rr`];
  const PYLONS = [`${ID}_pylon_l`, `${ID}_pylon_r`];

  it('replaces all 22 legacy Core S6 boss sprites; the four batteries resolve through 16-direction sets', () => {
    const replaced = new Set(replacedIds(pack));
    for (const legacy of LEGACY_S6_IDS) expect(replaced.has(legacy), `replaces ${legacy}`).toBe(true);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_s6_gunf', count: 16, replaces: 'boss_s6_wing_fl' },
      { base: 'v8b_s6_gunf', count: 16, replaces: 'boss_s6_wing_fr' },
      { base: 'v8b_s6_gunr', count: 16, replaces: 'boss_s6_wing_rl' },
      { base: 'v8b_s6_gunr', count: 16, replaces: 'boss_s6_wing_rr' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_s6_hull')).toBe('v8b_s6_hull');
    expect(mapping.aliases.get('boss_s6_hulk_split')).toBe('v8b_s6_wreck');
    expect(mapping.aliases.get('boss_s6_thruster_0')).toBe('v8b_s6_flame_cruise_0');
    expect(mapping.aliases.get('boss_s6_wing_fl')).toBe('v8b_s6_gunf_d08');
    expect(mapping.dirSets.get('boss_s6_wing_rr')).toEqual({ base: 'v8b_s6_gunr', count: 16 });
    for (const fam of ['v8b_s6_gunf', 'v8b_s6_gunr']) {
      expectOneFrame(pack, dirIds(fam, 16));
      // thick barrels survive every direction frame (no dropped diagonals): the turret reaches well past its house
      for (const id of dirIds(fam, 16)) expect(Math.max(...inspect(byId.get(id)!).bbox), `${id} barrel reach`).toBeGreaterThanOrEqual(30);
    }
  });

  it('a colossus: hull >= 196 x 150 px, outer wings take the span to 240-256 px at rest, narrower swept', () => {
    const hull = inspect(byId.get('v8b_s6_hull')!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(196);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(150);
    const span = (k: number) => {
      const e = byId.get(`v8b_s6_wing_r_${k}`)!;
      return 2 * (V8_S6_PIVOT[0] + inspect(e).box[2] - e.anchorX);
    };
    expect(span(0)).toBeGreaterThanOrEqual(240);
    expect(span(0)).toBeLessThanOrEqual(256);
    expect(span(V8_S6_SWEEP_FRAMES - 1)).toBeLessThan(span(0) - 16);
  });

  it('unified docked shadows v8b_s6_shadow_0..3 equal the exact pixel union of hull + ±PIVOT wings and reach ±127 at sweep 0', () => {
    const hullE = byId.get('v8b_s6_hull')!;
    for (let k = 0; k < V8_S6_SWEEP_FRAMES; k++) {
      const shE = byId.get(`v8b_s6_shadow_${k}`)!;
      const wingL = byId.get(`v8b_s6_wing_l_${k}`)!;
      const wingR = byId.get(`v8b_s6_wing_r_${k}`)!;
      expect(shE.silhouette, shE.id).toBe(true);
      expect(shE.tags, shE.id).toContain('shadow');
      let minX = Infinity, maxX = -Infinity, mismatch = 0;
      for (let y = 0; y < shE.h; y++) {
        for (let x = 0; x < shE.w; x++) {
          const bx = x - shE.anchorX;
          const by = y - shE.anchorY;
          const shOn = px(shE, x, y)[3] > 0;
          const hullOn = px(hullE, bx + hullE.anchorX, by + hullE.anchorY)[3] > 0;
          const wlOn = px(wingL, bx + V8_S6_PIVOT[0] + wingL.anchorX, by - V8_S6_PIVOT[1] + wingL.anchorY)[3] > 0;
          const wrOn = px(wingR, bx - V8_S6_PIVOT[0] + wingR.anchorX, by - V8_S6_PIVOT[1] + wingR.anchorY)[3] > 0;
          if (shOn !== (hullOn || wlOn || wrOn)) mismatch++;
          if (shOn) { minX = Math.min(minX, bx); maxX = Math.max(maxX, bx); }
        }
      }
      expect(mismatch, `${shE.id} exact union mismatch`).toBe(0);
      if (k === 0) {
        expect(minX, 'sweep 0 left wing shadow reach').toBeLessThanOrEqual(-127);
        expect(maxX, 'sweep 0 right wing shadow reach').toBeGreaterThanOrEqual(127);
      }
    }
  });

  it('weak points read as weak points: a dark navy hull (median V <= 0.42), batteries brighter than the deck they stand on', () => {
    const median = (id: string) => inspect(byId.get(id)!).medianV;
    expect(median('v8b_s6_hull')).toBeLessThanOrEqual(0.42);
    for (const id of ['v8b_s6_gunf_d08', 'v8b_s6_gunr_d08']) expect(median(id) - median('v8b_s6_hull'), id).toBeGreaterThan(0.15);
  });

  it('flag on: dreadnought data (overlay shadow, wings and flames, one full-size scar layer, whole hulk)', () => {
    expect(BOSS_S6_VISUAL_SPEC.overlay).toBe(v8S6Overlay);
    expect(BOSS_S6_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_S6_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_S6_VISUAL_SPEC.shadowParts).toEqual([]);
    expect(BOSS_S6_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: ['v8b_s6_dmg_1', 'v8b_s6_dmg_2', 'v8b_s6_dmg_3'], offsetX: 0, offsetY: 0 }]);
    expect(BOSS_S6_VISUAL_SPEC.cores[0]!.offsetX).toBe(0);
    expect(BOSS_S6_VISUAL_SPEC.cores[0]!.offsetY).toBe(0);
    expect(BOSS_S6_VISUAL_SPEC.jetOverdrive!.jetPhaseIndex).toBe(1);
    expect(BOSS_S6_VISUAL_SPEC.jetOverdrive!.afterburnerOffsets).toEqual(V8_S6_BOOMS.map(([x, y]) => [x, y - 4]));
    expect(BOSS_S6_VISUAL_SPEC.parts.filter((p) => PYLONS.includes(p.partId)).map((p) => p.wreckedSpriteId)).toEqual(['v8b_s6_pylon_wreck_l', 'v8b_s6_pylon_wreck_r']);
    for (const p of BOSS_S6_VISUAL_SPEC.parts) expect(byId.has(p.wreckedSpriteId) || LEGACY_S6_IDS.includes(p.wreckedSpriteId as (typeof LEGACY_S6_IDS)[number]), p.partId).toBe(true);
  });

  it('sim sockets are untouched: visual parts, cores and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = BOSSES.boss_s6_otakebi;
    const sim = simOffset(def);
    for (const p of BOSS_S6_VISUAL_SPEC.parts) expect([p.offsetX, p.offsetY], p.partId).toEqual(sim(p.partId));
    expect([BOSS_S6_VISUAL_SPEC.cores[0]!.offsetX, BOSS_S6_VISUAL_SPEC.cores[0]!.offsetY]).toEqual(sim(`${ID}_core`));
    const { SOCKETS } = await import('../../tools/spritegen/units/bossS6/ship.ts');
    expect([...SOCKETS.core]).toEqual(sim(`${ID}_core`));
    expect(SOCKETS.front.map((s) => [...s])).toEqual([sim(`${ID}_wing_fl`), sim(`${ID}_wing_fr`)]);
    expect(SOCKETS.rear.map((s) => [...s])).toEqual([sim(`${ID}_wing_rl`), sim(`${ID}_wing_rr`)]);
    expect(SOCKETS.pylon.map((s) => [...s])).toEqual([sim(`${ID}_pylon_l`), sim(`${ID}_pylon_r`)]);
  });

  it('rig constants match the generator (shadow, booms, pivot, pods, lamps, damage spots, falling sections)', async () => {
    const ship = await import('../../tools/spritegen/units/bossS6/ship.ts');
    const { DAMAGE_SPOTS, PIECE_CENTRE } = await import('../../tools/spritegen/units/bossS6/damage.ts');
    const { FLY_SHADOW } = await import('../../tools/spritegen/units/bossS6/fx.ts');
    expect([...V8_S6_FLY_SHADOW]).toEqual([...FLY_SHADOW]);
    expect(V8_S6_BOOMS.map((b) => [...b])).toEqual(ship.MACHINE.booms.map((b) => [...b]));
    expect([...V8_S6_PIVOT]).toEqual([...ship.PIVOT]);
    expect(V8_S6_SWEEP_FRAMES).toBe(ship.SWEEP_FRAMES);
    for (let k = 0; k < ship.SWEEP_FRAMES; k++) expect([...V8_S6_PODS[k]!]).toEqual([...ship.podAt('B', 1, ship.sweepOf(k))]);
    expect([V8_S6_POD_FORE, V8_S6_POD_AFT]).toEqual([ship.POD.fore, ship.POD.aft]);
    expect([...V8_S6_BEACON]).toEqual([...ship.MACHINE.beacon]);
    expect([...V8_S6_BOW]).toEqual([...ship.MACHINE.bow]);
    expect(V8_S6_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect(V8_S6_PIECES.map(([, x, y]) => [x, y])).toEqual([[...PIECE_CENTRE.boomL], [...PIECE_CENTRE.boomR], [...PIECE_CENTRE.crown]]);
  });

  it('engines fail one by one as batteries, pylons and the core damage tiers fall', () => {
    const all = (id: string) => [...BATTERIES, ...PYLONS].includes(id);
    expect(v8S6EngineStates(0, 0, all)).toEqual([0, 0, 0, 0]);
    expect(v8S6EngineStates(0, 0, (id) => id !== BATTERIES[0])).toEqual([1, 0, 0, 0]);
    expect(v8S6EngineStates(1, 0, (id) => PYLONS.includes(id))).toEqual([1, 1, 0, 0]);
    expect(v8S6EngineStates(1, 0, (id) => id === PYLONS[1])).toEqual([2, 1, 1, 0]);
    expect(v8S6EngineStates(2, 1, () => false)).toEqual([2, 2, 1, 1]);
    expect(v8S6EngineStates(2, 2, () => false)).toEqual([3, 2, 1, 1]);
    expect(v8S6EngineStates(2, 3, () => false)).toEqual([3, 3, 2, 1]);
  });

  it('flag on: every overlay sprite exists in the pack, across entry, both modes, damage tiers and the break-up', () => {
    const seen = new Set<string>();
    const run = (phase: number, tier: number, entry: number, wreck: number, alive: readonly string[], t0: number) => {
      for (let t = t0; t < t0 + 240; t += 3) {
        const out: BossOverlaySprite[] = [];
        const st: BossOverlayState = {
          time: t + 0.5, tick: t, phaseIndex: phase, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, x: 135,
          partAlive: (id) => alive.includes(id),
        };
        v8S6Overlay(st, out);
        expectOverlay(pack, out);
        for (const o of out) seen.add(o.id);
      }
    };
    run(0, 0, 110, -1, [...BATTERIES], 0);
    run(0, 0, 60, -1, [...BATTERIES], 1000);
    run(0, 0, 0, -1, [...BATTERIES], 2000);
    run(0, 0, 0, -1, BATTERIES.slice(1), 3000);
    run(1, 0, 0, -1, [...PYLONS], 4000);
    run(1, 0, 0, -1, [PYLONS[1]!], 5000);
    run(2, 1, 0, -1, [], 6000);
    run(2, 3, 0, -1, [], 7000);
    for (const age of [10, 50, 75, 90, 110, 130, 150]) run(0, 3, 0, age, [], 8000 + age * 10);
    expectFamilies(seen, [
      'v8b_s6_hull', 'v8b_s6_shadow', 'v8b_s6_wing_l', 'v8b_s6_wing_r', 'v8b_s6_trail', 'v8b_s6_flame_cruise', 'v8b_s6_flame_jet', 'v8b_s6_flame_pod',
      'v8b_s6_flame_sick', 'v8b_s6_glow_blue', 'v8b_s6_glow_amber', 'v8b_s6_glow_core', 'v8b_s6_hatch_l', 'v8b_s6_hatch_r', 'v8b_s6_smoke',
      'v8b_s6_soot', 'v8b_s6_bigsoot', 'v8b_s6_fire', 'v8b_s6_bigfire', 'v8b_s6_lamp_red_on', 'v8b_s6_lamp_green_on', 'v8b_s6_cloud',
      'v8b_s6_wreck_sh', 'v8b_s6_piece_booml', 'v8b_s6_piece_boomr', 'v8b_s6_piece_crown', 'v8b_s6_spark', 'v8b_s6_debris',
    ]);
    for (const s of BOSS_S6_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
  });

  it('jet mode is a visible transformation: wings sweep through every frame and the thrusters change', () => {
    const frame = (phase: number, t: number) => {
      const out: BossOverlaySprite[] = [];
      v8S6Overlay({ time: t, tick: Math.floor(t), phaseIndex: phase, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135, partAlive: () => true }, out);
      return out.filter((o) => o.layer === 'under').map((o) => o.id as string);
    };
    frame(0, 20000);
    const cruise = frame(0, 20010);
    expect(cruise).toContain('v8b_s6_wing_r_0');
    expect(cruise.some((id) => id.startsWith('v8b_s6_flame_cruise'))).toBe(true);
    const sweeps = new Set<string>();
    for (let t = 20020; t < 20080; t += 2) for (const id of frame(1, t)) if (id.startsWith('v8b_s6_wing_r_')) sweeps.add(id);
    expect([...sweeps].sort()).toEqual(['v8b_s6_wing_r_0', 'v8b_s6_wing_r_1', 'v8b_s6_wing_r_2', 'v8b_s6_wing_r_3']);
    const jet = frame(1, 20120);
    expect(jet).toContain('v8b_s6_wing_r_3');
    expect(jet.some((id) => id.startsWith('v8b_s6_flame_jet'))).toBe(true);
    expect(jet.some((id) => id.startsWith('v8b_s6_flame_pod'))).toBe(true);
    expect(jet.some((id) => id.startsWith('v8b_s6_flame_cruise'))).toBe(false);
  });
});
