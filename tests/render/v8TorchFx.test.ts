/**
 * Wave 4 x2 (D-098) — v0.8 HG-9 Iron Bastion (`wpn_flame`) gunmetal+brass flak/gout FX and the `?v8art=1`
 * Overhaul variants of `wpn_flame` / `wpn_flamer` / `wpn_spread` (src/render/sprites/bakery/v8Fx.ts x2 block,
 * src/render/v8OverhaulFx.ts).
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { FUSE_PAYLOAD, SHOT_BEHAVIOR, ANCHOR_STATE } from '@content/v07SimTypes';
import type { WeaponId } from '@content/types';
import { PLAYER_FIRE_MAX_COVERAGE_PX } from '@render/palette';
import { isRuntimeEmissiveSpriteId } from '@render/sprites/atlas';
import {
  V8_FLAMER_DART_IDS,
  V8_FLAMER_NOVA_FRAG_IDS,
  V8_FLAMER_ORBIT_IDS,
  V8_FLAMER_SOLAR_IDS,
  V8_FX_SPRITE_ID_SET,
  V8_SPREAD_BLADE_IDS,
  V8_SPREAD_BURST_IDS,
  V8_SPREAD_FUSE_C_IDS,
  V8_SPREAD_FUSE_S_IDS,
  V8_TORCH_AEGIS_IDS,
  V8_TORCH_BACKDRAFT_IDS,
  V8_TORCH_CINDER_IDS,
  V8_TORCH_GOUT_DIMS,
  V8_TORCH_GOUT_IDS,
  V8_TORCH_LANCE_IDS,
  V8_TORCH_MUZZLE_T1_IDS,
  V8_TORCH_MUZZLE_T2_IDS,
  V8_TORCH_MUZZLE_T3_IDS,
  V8_TORCH_ORB_IDS,
  V8_TORCH_SCORCH_IDS,
  V8_TORCH_SLAG_IDS,
  V8_TORCH_SLAG_LG_IDS,
  X2_V8_FX_IDS,
  bakeV8FxSprites1x,
} from '@render/sprites/bakery/v8Fx';
import { bakeCoreSprites, coreSpritePixelScale, coreSpriteSize } from '@render/sprites/proceduralBakery';
import { OVERHAUL_BITS, overhaulBit } from '@render/overhaulVisuals';
import { torchGoutClass, torchGoutFrame, x2V8AnchorSpriteId, x2V8ShotSpriteId } from '@render/v8OverhaulFx';
import { VfxSystem, appendV8FlamerRibbonStitches, appendMuzzleSamples, measurePlayerVfxCoverage, playerShotSpriteId, samplePlayerShots } from '@render/vfx';
import { createV07WorldInit } from '../sim/bots/campaignBots';
import { pushEvent } from '@sim/state/events';
import { INPUT_BIT, createWorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { PLAYER_SHOT_DEFAULTS, type PlayerShotSlot } from '@sim/state/pools';

const FIELD_PX = 270 * 360;

function shot(overrides: Partial<PlayerShotSlot> = {}): PlayerShotSlot {
  return {
    ...PLAYER_SHOT_DEFAULTS,
    hitUids: [],
    uid: 7,
    weaponId: 'wpn_flame',
    weaponLevel: 6,
    x: 135 * 256,
    y: 200 * 256,
    originX: 135 * 256,
    originY: 300 * 256,
    vy: -2048,
    radiusFx: 3072,
    ageTicks: 4,
    maxAgeTicks: 32,
    rangeFx: 46_080,
    hardRangeCapFx: 46_080,
    ...overrides,
  } as PlayerShotSlot;
}

function alphaHoles(s: { width: number; height: number; rgba: Uint8Array | Uint8ClampedArray }): number {
  const visited = new Uint8Array(s.width * s.height);
  const q: number[] = [];
  const push = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= s.width || y >= s.height) return;
    const i = y * s.width + x;
    if (visited[i] || s.rgba[i * 4 + 3]! > 0) return;
    visited[i] = 1;
    q.push(i);
  };
  for (let x = 0; x < s.width; x++) {
    push(x, 0);
    push(x, s.height - 1);
  }
  for (let y = 0; y < s.height; y++) {
    push(0, y);
    push(s.width - 1, y);
  }
  for (let h = 0; h < q.length; h++) {
    const x = q[h]! % s.width;
    const y = (q[h]! / s.width) | 0;
    push(x - 1, y);
    push(x + 1, y);
    push(x, y - 1);
    push(x, y + 1);
  }
  let holes = 0;
  for (let i = 0; i < s.width * s.height; i++) if (s.rgba[i * 4 + 3]! === 0 && !visited[i]) holes++;
  return holes;
}

function opaqueCount(s: { rgba: Uint8Array | Uint8ClampedArray }): number {
  let n = 0;
  for (let i = 3; i < s.rgba.length; i += 4) if (s.rgba[i]! > 0) n++;
  return n;
}

/** Mean / peak opaque playfield coverage of `weapon` under `v8Art`, ticks 35–99 (same harness as the r1c spread rework). */
function coverage(weapon: WeaponId, level: 1 | 4 | 6, coop: boolean, v8Art: boolean, core: ReturnType<typeof bakeCoreSprites>) {
  const world = createWorldState(
    createV07WorldInit({
      contentHash: 0,
      seed: 19,
      mode: coop ? 'coop' : 'solo',
      sectorId: 'classic_s2',
      weapons: [weapon, coop ? weapon : null],
      startWeaponLevel: level,
      initialAutofire: [true, coop],
    }),
  );
  const vfx = new VfxSystem(19);
  let sum = 0;
  let n = 0;
  let peak = 0;
  for (let t = 0; t < 100; t++) {
    for (const p of world.players) p.iFrames = 9999;
    stepWorld(world, INPUT_BIT.FIRE, INPUT_BIT.FIRE, CONTENT_REGISTRY);
    vfx.ingestEvents(world.events, world);
    vfx.step();
    if (t < 35) continue;
    const samples = samplePlayerShots(world.pools.playerShots, 0.5, [], world.players, v8Art);
    appendMuzzleSamples(vfx, world, 0.5, samples, v8Art);
    const cov = measurePlayerVfxCoverage(samples, core);
    sum += cov.coveredPx;
    n++;
    peak = Math.max(peak, cov.coveredPx);
  }
  return { mean: sum / n / FIELD_PX, peakPx: peak };
}

describe('wave4 x2 — D-098 Iron Bastion gunmetal+brass FX & Overhaul variants', () => {
  const baked = bakeV8FxSprites1x();

  it('bakes every x2 sprite at 1× (pixelScale 1), deterministic, 3–16 colours, registered as v8 FX', () => {
    const again = bakeV8FxSprites1x();
    const check = (ids: readonly string[], w: number, h: number, layer: string) => {
      for (const id of ids) {
        const s = baked.get(id);
        expect(s, id).toBeDefined();
        expect([s!.width, s!.height, s!.pixelScale, s!.layer], id).toEqual([w, h, 1, layer]);
        expect(V8_FX_SPRITE_ID_SET.has(id), id).toBe(true);
        expect(coreSpriteSize(id as never), id).toEqual({ width: w, height: h });
        expect(coreSpritePixelScale(id as never), id).toBe(1);
        expect(Buffer.compare(Buffer.from(s!.rgba), Buffer.from(again.get(id)!.rgba)), `${id} determinism`).toBe(0);
        const colours = new Set<number>();
        for (let i = 0; i < s!.rgba.length; i += 4) if (s!.rgba[i + 3]! > 0) colours.add((s!.rgba[i]! << 16) | (s!.rgba[i + 1]! << 8) | s!.rgba[i + 2]!);
        expect(colours.size, `${id} colours`).toBeGreaterThanOrEqual(3);
        expect(colours.size, `${id} colours`).toBeLessThanOrEqual(16);
      }
    };
    V8_TORCH_GOUT_DIMS.forEach(([gw, gh], c) => {
      check(V8_TORCH_GOUT_IDS[c]!, gw, gh, 'L4_PlayerFire');
      check(V8_TORCH_BACKDRAFT_IDS[c]!, gw, gh, 'L4_PlayerFire');
      // p1: directional teardrop/crescent gouts are never square/circular (taller than wide)
      expect(gh).toBeGreaterThan(gw);
    });
    check(V8_TORCH_LANCE_IDS, 8, 18, 'L4_PlayerFire');
    check(V8_TORCH_ORB_IDS, 13, 13, 'L4_PlayerFire');
    check(V8_TORCH_CINDER_IDS, 5, 9, 'L4_PlayerFire');
    check(V8_TORCH_AEGIS_IDS, 11, 13, 'L4_PlayerFire');
    check(V8_TORCH_MUZZLE_T1_IDS, 10, 6, 'L4_PlayerFire');
    check(V8_TORCH_MUZZLE_T2_IDS, 12, 6, 'L4_PlayerFire');
    check(V8_TORCH_MUZZLE_T3_IDS, 14, 6, 'L4_PlayerFire');
    check(V8_TORCH_SCORCH_IDS, 14, 10, 'L1_GroundFX');
    check(V8_TORCH_SLAG_IDS, 40, 40, 'L5_ExplosionsPickups');
    check(V8_TORCH_SLAG_LG_IDS, 48, 48, 'L5_ExplosionsPickups');
    check(V8_FLAMER_SOLAR_IDS, 52, 52, 'L5_ExplosionsPickups');
    check(V8_FLAMER_DART_IDS, 5, 9, 'L4_PlayerFire');
    check(V8_FLAMER_ORBIT_IDS, 12, 12, 'L4_PlayerFire');
    check(V8_FLAMER_NOVA_FRAG_IDS, 10, 10, 'L4_PlayerFire');
    check(V8_SPREAD_FUSE_C_IDS, 7, 14, 'L4_PlayerFire');
    check(V8_SPREAD_FUSE_S_IDS, 5, 10, 'L4_PlayerFire');
    check(V8_SPREAD_BLADE_IDS, 9, 9, 'L4_PlayerFire');
    check(V8_SPREAD_BURST_IDS, 16, 16, 'L5_ExplosionsPickups');
    for (const id of X2_V8_FX_IDS) expect(baked.has(id), id).toBe(true);
  });

  it('paints solid gouts (no alpha holes) with a white-hot emissive core that cools and grows across the 6 frames', () => {
    for (const ids of [...V8_TORCH_GOUT_IDS, ...V8_TORCH_BACKDRAFT_IDS]) {
      for (const id of ids) expect(alphaHoles(baked.get(id)!), `${id} holes`).toBe(0);
      // Ignition frame is compact; the rolling frames are at least 2× its mass.
      expect(opaqueCount(baked.get(ids[3]!)!)).toBeGreaterThanOrEqual(2 * opaqueCount(baked.get(ids[0]!)!));
    }
    for (const id of [...V8_TORCH_LANCE_IDS, ...V8_TORCH_ORB_IDS, ...V8_TORCH_MUZZLE_T3_IDS, ...V8_SPREAD_FUSE_C_IDS]) {
      expect(alphaHoles(baked.get(id)!), `${id} holes`).toBe(0);
    }
    // Hot frames carry a pure-white core; the cooled frame does not (reads Iron Bastion gunmetal+brass smoke/cinder).
    const hasWhite = (id: string) => {
      const s = baked.get(id)!;
      for (let i = 0; i < s.rgba.length; i += 4) if (s.rgba[i + 3]! > 0 && s.rgba[i]! === 255 && s.rgba[i + 1]! === 255 && s.rgba[i + 2]! === 255) return true;
      return false;
    };
    expect(hasWhite(V8_TORCH_GOUT_IDS[3]![0]!)).toBe(true);
    expect(hasWhite(V8_TORCH_GOUT_IDS[3]![5]!)).toBe(false);
    // D-098 palette law: Iron Bastion gunmetal+brass muzzles and flak/gout FX carry 0 blue-dominant pixels.
    const bastionFxIds = [
      ...V8_TORCH_GOUT_IDS.flat(),
      ...V8_TORCH_BACKDRAFT_IDS.flat(),
      ...V8_TORCH_MUZZLE_T1_IDS,
      ...V8_TORCH_MUZZLE_T2_IDS,
      ...V8_TORCH_MUZZLE_T3_IDS,
      ...V8_TORCH_ORB_IDS,
      ...V8_TORCH_CINDER_IDS,
      ...V8_TORCH_AEGIS_IDS,
      ...V8_TORCH_SCORCH_IDS,
      ...V8_TORCH_SLAG_IDS,
      ...V8_TORCH_SLAG_LG_IDS,
    ];
    for (const id of bastionFxIds) {
      const s = baked.get(id)!;
      let bluePx = 0;
      for (let i = 0; i < s.rgba.length; i += 4) {
        if (s.rgba[i + 3]! === 0) continue;
        const r = s.rgba[i]!, g = s.rgba[i + 1]!, b = s.rgba[i + 2]!;
        if (b > r + 24 && b > g + 16) bluePx++;
      }
      expect(bluePx, `${id} D-098 zero-blue palette`).toBe(0);
    }
    // Gout sizes grow with level: the Lv 6 centre nozzle uses the largest class.
    expect(torchGoutClass(3072)).toBe(3);
    expect(torchGoutClass(2176)).toBe(1);
    expect(torchGoutClass(1792)).toBe(0);
    // Additive emissive pass picks up the Iron Bastion shots and nozzle blast.
    expect(isRuntimeEmissiveSpriteId(V8_TORCH_GOUT_IDS[0]![0]!)).toBe(true);
    expect(isRuntimeEmissiveSpriteId(V8_TORCH_MUZZLE_T1_IDS[0])).toBe(true);
  });

  it('routes wpn_flame to v0.8 gunmetal+brass bursts that advance within the D-098 180 px (46,080 Fx) range wall', () => {
    // Frames advance with travel: ignition at the nozzle, cooling at the 180 px (46,080 Fx) range wall.
    const near = playerShotSpriteId(shot({ ageTicks: 0, y: 300 * 256 }), undefined, true);
    const far = playerShotSpriteId(shot({ ageTicks: 30, y: (300 - 170) * 256 }), undefined, true);
    expect(near).toBe(V8_TORCH_GOUT_IDS[3]![0]);
    expect(far).toBe(V8_TORCH_GOUT_IDS[3]![5]);
    // Anchored-Slag plumes have long lives: distance still cools them.
    expect(torchGoutFrame(shot({ ageTicks: 10, maxAgeTicks: 600, y: (300 - 165) * 256 }))).toBeGreaterThanOrEqual(4);
    // No runtime plume scale and no legacy tip swap under the flag.
    const samples = samplePlayerShots([shot({ ageTicks: 30, y: (300 - 175) * 256 })], 1, [], undefined, true);
    expect(samples[0]!.spriteId.startsWith('v8_shot_torch_gout_')).toBe(true);
    expect([samples[0]!.scaleX, samples[0]!.scaleY]).toEqual([1, 1]);
  });

  it('gives every wpn_flame / wpn_flamer / wpn_spread Overhaul shot a v0.8 sprite (no legacy fallback)', () => {
    const v8 = (s: PlayerShotSlot) => playerShotSpriteId(s, undefined, true);
    // wpn_flame: Airburst Wall (`wu_flame_lance_1`) renders full jagged flak bursts (`v8_shot_torch_gout_*` / `v8_shot_torch_bd_*`), never retired Jet Lance darts.
    const airburstWall = overhaulBit('wu_flame_lance_1');
    expect(v8(shot({ upgradeMask: OVERHAUL_BITS.flameBackdraft }))).toMatch(/^v8_shot_torch_bd_c3_/);
    expect(v8(shot({ upgradeMask: airburstWall }))).toMatch(/^v8_shot_torch_gout_c3_/);
    expect(v8(shot({ upgradeMask: airburstWall | OVERHAUL_BITS.flameBackdraft }))).toMatch(/^v8_shot_torch_bd_c3_/);
    expect(v8(shot({ upgradeMask: airburstWall, shotBehavior: SHOT_BEHAVIOR.FUSE, fusePayloadKind: FUSE_PAYLOAD.SHARDS }))).toMatch(/^v8_shot_torch_orb_/);
    expect(v8(shot({ shotBehavior: SHOT_BEHAVIOR.FUSE, fusePayloadKind: FUSE_PAYLOAD.ANCHOR }))).toMatch(/^v8_shot_torch_gout_/);
    expect(v8(shot({ isShrapnel: true, genDepth: 1 }))).toMatch(/^v8_shot_torch_cinder_/);
    expect(v8(shot({ shotBehavior: SHOT_BEHAVIOR.ORBIT }))).toMatch(/^v8_shot_torch_aegis_/);
    // wpn_flamer
    expect(v8(shot({ weaponId: 'wpn_flamer', isShrapnel: true }))).toMatch(/^v8_shot_flamer_dart_/);
    expect(v8(shot({ weaponId: 'wpn_flamer', genDepth: 1 }))).toMatch(/^v8_shot_flamer_novafrag_/);
    expect(v8(shot({ weaponId: 'wpn_flamer', shotBehavior: SHOT_BEHAVIOR.ORBIT }))).toMatch(/^v8_shot_flamer_orbit_/);
    expect(v8(shot({ weaponId: 'wpn_flamer', shotClass: 1, upgradeMask: OVERHAUL_BITS.flamerSupernova, shotBehavior: SHOT_BEHAVIOR.FUSE }))).toMatch(/^v8_shot_flamer_crown_super_/);
    // wpn_spread
    expect(v8(shot({ weaponId: 'wpn_spread', shotClass: 1, shotBehavior: SHOT_BEHAVIOR.FUSE, fusePayloadKind: FUSE_PAYLOAD.SHARDS }))).toMatch(/^v8_shot_spread_fuse_c_/);
    expect(v8(shot({ weaponId: 'wpn_spread', shotClass: 2, vx: 400, shotBehavior: SHOT_BEHAVIOR.FUSE }))).toMatch(/^v8_shot_spread_fuse_s_/);
    expect(v8(shot({ weaponId: 'wpn_spread', shotBehavior: SHOT_BEHAVIOR.ORBIT }))).toMatch(/^v8_shot_spread_blade_/);
    expect(v8(shot({ weaponId: 'wpn_spread', isShrapnel: true, genDepth: 1 }))).toMatch(/^v8_shot_spread_flak_/);
    // Every routed id is a baked v0.8 FX sprite.
    for (const id of [
      v8(shot({ upgradeMask: OVERHAUL_BITS.flameBackdraft })),
      v8(shot({ weaponId: 'wpn_flamer', genDepth: 1 })),
      v8(shot({ weaponId: 'wpn_spread', shotBehavior: SHOT_BEHAVIOR.ORBIT })),
    ]) {
      expect(V8_FX_SPRITE_ID_SET.has(id), id).toBe(true);
    }
    // Beam / seeker stay with their owner task: x2 never routes them.
    expect(x2V8ShotSpriteId(shot({ weaponId: 'wpn_beam' }))).toBeNull();
    expect(x2V8ShotSpriteId(shot({ weaponId: 'wpn_seeker', shotBehavior: SHOT_BEHAVIOR.ORBIT }))).toBeNull();
    // Planted N2 anchors: slag (20 / 24 px) and solar flare sprites.
    expect(x2V8AnchorSpriteId('wpn_flame', 5_120, 0, 0)).toBe(V8_TORCH_SLAG_IDS[0]);
    expect(x2V8AnchorSpriteId('wpn_flame', 6_144, 0, 0)).toBe(V8_TORCH_SLAG_LG_IDS[0]);
    expect(x2V8AnchorSpriteId('wpn_flamer', 6_656, 0, 0)).toBe(V8_FLAMER_SOLAR_IDS[0]);
    expect(x2V8AnchorSpriteId('wpn_beam', 6_656, 0, 0)).toBeNull();
    // Planted anchors never enter the L4 composite.
    expect(samplePlayerShots([shot({ shotBehavior: SHOT_BEHAVIOR.ANCHOR, anchorState: ANCHOR_STATE.PLANTED })], 1, [], undefined, true)).toHaveLength(0);
  });

  it('draws a 3-frame Iron Bastion nozzle blast at 1× scale under the flag', () => {
    const seen = new Set<string>();
    for (const tick of [0, 2, 4]) {
      const out = appendMuzzleSamples(
        { vfxTick: tick, muzzles: [{ active: true, pilot: 0, kind: 'flame', ticks: 3, weaponLevel: 6, pProgress: 4 }, { active: false, pilot: 1, kind: 'spread', ticks: 0, weaponLevel: 1, pProgress: 0 }] },
        {
          players: [
            { active: true, status: 'Alive', weaponId: 'wpn_flame', x: 135 * 256, y: 295 * 256, prevX: 135 * 256, prevY: 295 * 256 } as never,
            { active: false, status: 'Dead', weaponId: 'wpn_spread', x: 0, y: 0, prevX: 0, prevY: 0 } as never,
          ],
        },
        1,
        [],
        true,
      );
      expect(out[0]!.scaleX).toBe(1);
      seen.add(out[0]!.spriteId);
    }
    expect([...seen].sort()).toEqual([...V8_TORCH_MUZZLE_T3_IDS].sort());
  });

  it('keeps Iron Bastion compact (lesson L4): Lv 6 solo mean coverage <= 9%, 2P Lv 6 inside the opaque-core budget', () => {
    const core = bakeCoreSprites({ includeNormals: false, includeV8Fx: true });
    const lv6 = coverage('wpn_flame', 6, false, true, core);
    const coop6 = coverage('wpn_flame', 6, true, true, core);
    const lv1 = coverage('wpn_flame', 1, false, true, core);
    expect(lv1.mean).toBeGreaterThan(0);
    expect(lv6.mean).toBeLessThanOrEqual(0.09);
    expect(coop6.peakPx).toBeGreaterThan(2_000);
    expect(coop6.peakPx).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_PX);
  });
});

it('stitches a high-slot Flamer shot and reuses its samples after an empty frame', () => {
  const world = createWorldState(createV07WorldInit({ seed: 1, sectorId: 'classic_s1', weapons: ['wpn_flamer', null] }));
  const p = world.players[0];
  p.prevY = p.y = 300 * 256;
  p.prevX = p.x = 135 * 256;
  const slots = world.pools.playerShots;
  const high = slots[600]!;
  Object.assign(high, shot({ active: true, weaponId: 'wpn_flamer', tendrilIdx: 0, shotClass: 1, ageTicks: 2, y: 244 * 256 }));
  const out = samplePlayerShots(slots, 1, [], world.players);
  expect(out).toHaveLength(1);
  appendV8FlamerRibbonStitches(slots, world.players, 1, out);
  expect(out).toHaveLength(2);
  const stitch = out[1];
  high.active = false;
  samplePlayerShots(slots, 1, out, world.players);
  expect(out).toHaveLength(0);
  high.active = true;
  samplePlayerShots(slots, 1, out, world.players);
  appendV8FlamerRibbonStitches(slots, world.players, 1, out);
  expect(out[1]).toBe(stitch);
});

it('preserves active burn cooldowns after 65 distinct hits and prunes expired UIDs', () => {
  const world = createWorldState(createV07WorldInit({ seed: 7, sectorId: 'classic_s1' }));
  const vfx = new VfxSystem(world.runSeed);
  const hit = pushEvent(world.events, 'enemy_hit', 10, 0)!;
  hit.weapon = 'wpn_flamer';
  for (let uid = 1; uid <= 65; uid++) {
    hit.value = uid;
    vfx.ingestEvent(hit, world);
  }
  const cooldowns = vfx['flamerBurnLastTick'];
  expect(cooldowns.size).toBe(65);
  hit.value = 1;
  hit.tick++;
  vfx.ingestEvent(hit, world);
  expect(cooldowns.get(1)).toBe(10);
  hit.tick += 100;
  vfx.ingestEvent(hit, world);
  expect(cooldowns.size).toBe(1);
});

it('keeps pooled muzzle storage while the frame has no active muzzle', () => {
  const world = createWorldState(createV07WorldInit({ seed: 7, sectorId: 'classic_s1' }));
  const vfx = new VfxSystem(world.runSeed);
  const cursor = { count: 0 };
  vfx.muzzles[0].active = true;
  const samples = appendMuzzleSamples(vfx, world, 1, [], true, undefined, cursor);
  expect(cursor.count).toBeGreaterThan(0);
  const first = samples[0];
  cursor.count = 0;
  vfx.muzzles[0].active = false;
  appendMuzzleSamples(vfx, world, 1, samples, true, undefined, cursor);
  expect(cursor.count).toBe(0);
  expect(samples[0]).toBe(first);
  vfx.muzzles[0].active = true;
  appendMuzzleSamples(vfx, world, 1, samples, true, undefined, cursor);
  expect(cursor.count).toBeGreaterThan(0);
  expect(samples[0]).toBe(first);
});
