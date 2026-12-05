/**
 * Readability gates (CORE_DESIGN v1.2 §8.1, IMPLEMENTATION_PLAN §5.1, v0.1a-G5a, v0.1b-G2).
 *
 * Fully headless: the 9-layer tree is inspected on a never-initialized `PixiRenderer`
 * (no WebGL), Palette Law checks run on baked RGBA, and the 2P worst-case coverage gate
 * rasterizes the exact group-composited `L4_PlayerFire` footprint every tick.
 */
import { describe, expect, it } from 'vitest';
import type { ResolvedPilotLoadout } from '@content/types';
import { WEAPONS } from '@content/weapons';
import { FX_SCALE, SHARK_FIRE_MAX_EDGE_FX, TICK_HZ } from '@sim/constants';
import { LOOT_RNG_SALT, SIM_RNG_SALT, VFX_RNG_SALT, createRng } from '@sim/math/rng';
import { pushEvent } from '@sim/state/events';
import { allocPlayerShot, freeSlot } from '@sim/state/pools';
import { computeStateHash, createWorldState, serializeWorldState, type WorldState } from '@sim/state/world';
import {
  FILTERED_LAYERS,
  HIGH_CONTRAST_MATRIX,
  UNFILTERED_LAYERS,
  getBombFlashMaxAlpha,
  isFilteredLayer,
} from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  ORDNANCE,
  PLAYER_FIRE_GROUP_ALPHA,
  PLAYER_FIRE_MAX_COVERAGE_PX,
  PLAYFIELD_H,
  PLAYFIELD_W,
  RENDER_LAYERS,
  applyColorMatrix,
  hexToRgb,
  isInAmberBand,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { rasterizeText } from '@render/pixelFont';
import { PixiRenderer, playerFireGroupAlpha, terrainTileAt } from '@render/renderer';
import { bakeProceduralSprites, type RawBakedSprite, type SpriteId } from '@render/sprites/proceduralBakery';
import {
  BOMB_RING_TICKS,
  HIT_FLASH_TICKS,
  RUNTIME_COLORS,
  SHATTER_RING_RADIUS_PX,
  VfxSystem,
  measurePlayerVfxCoverage,
  samplePlayerShots,
  type PlayerShotRenderSample,
} from '@render/vfx';

const baked = bakeProceduralSprites();
const FILTERS: readonly (readonly [string, ColorMatrix])[] = [
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX] as const,
];

function opaquePixels(s: RawBakedSprite): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < s.rgba.length; i += 4) {
    if ((s.rgba[i + 3] ?? 0) === 0) continue;
    out.push([s.rgba[i] ?? 0, s.rgba[i + 1] ?? 0, s.rgba[i + 2] ?? 0]);
  }
  return out;
}

const LOADOUT: ResolvedPilotLoadout = {
  airframeId: 'chassis_balanced',
  primaryWeaponId: 'wpn_flame',
  primaryEvolutionId: 'evol_flame_backdraft',
  secondaryWeaponId: null,
  secondaryEvolutionId: null,
  shieldCore: null,
  wingman: null,
  ordnance: null,
  avionics: null,
  weaponMasteryBps: 0,
  verticalDpsBonusBps: 0,
  capacitorRateBonusBps: 0,
  maxShieldCharges: 1,
  startingBombs: 2,
  maxBombs: 5,
  moveSpeedFx: 640,
  focusSpeedFx: 320,
  swapRampTicks: 15,
  avionicsCooldownTicks: 0,
  bombBossDamageCapSub: 60_000,
  empBulletCap: 50,
  shatterLockoutTicks: 180,
  flags: 0,
};

function coopWorld(seed = 0x5eed): WorldState {
  return createWorldState({
    contentHash: 0,
    runSeed: seed,
    mode: 'coop',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [LOADOUT, LOADOUT],
    startWeaponLevel: 4,
    initialAutofire: [true, true],
    initialRerolls: [0, 0],
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// v0.1a — layer order & group alpha
// ─────────────────────────────────────────────────────────────────────────────

describe('v01a 9-layer order & group-composited L4 alpha', () => {
  const EXPECTED = [
    'L0_Terrain',
    'L1_GroundFX',
    'L2_GroundUnits',
    'L3_AirUnits',
    'L4_PlayerFire',
    'L5_ExplosionsPickups',
    'L6_EnemyBullets',
    'L7_PlayerHitboxes',
    'L8_InWorldHUD',
  ];

  it('RENDER_LAYERS is the strict bottom→top order', () => {
    expect([...RENDER_LAYERS]).toEqual(EXPECTED);
  });

  it('the live PixiRenderer container tree uses exactly that order (no WebGL needed)', () => {
    const r = new PixiRenderer({ baked, latencyMarker: false });
    expect(r.getLayerNames()).toEqual(EXPECTED);
    expect(r.ready).toBe(false);
    // L4 holds ONLY the two per-pilot composites (never raw shot sprites).
    expect(r.getLayer('L4_PlayerFire').children.map((c) => c.label)).toEqual(['p1FireComposite', 'p2FireComposite']);
    r.dispose();
    r.dispose(); // idempotent
  });

  it('group alpha: 0.70 solo, symmetric 0.40 / 0.40 in local 2P', () => {
    expect(PLAYER_FIRE_GROUP_ALPHA.solo).toBe(0.7);
    expect(PLAYER_FIRE_GROUP_ALPHA.coop2p).toBe(0.4);
    expect(playerFireGroupAlpha('solo')).toEqual({ p1: 0.7, p2: 0 });
    expect(playerFireGroupAlpha('coop')).toEqual({ p1: 0.4, p2: 0.4 });
  });

  it('accessibility filters never touch L6 enemy bullets, L7 hitboxes or L8 HUD', () => {
    expect([...FILTERED_LAYERS]).toEqual(EXPECTED.slice(0, 6));
    expect([...UNFILTERED_LAYERS]).toEqual(['L6_EnemyBullets', 'L7_PlayerHitboxes', 'L8_InWorldHUD']);
    expect(isFilteredLayer('L6_EnemyBullets')).toBe(false);
    expect(isFilteredLayer('L7_PlayerHitboxes')).toBe(false);
  });

  it('terrain grid tiles are valid, deterministic L0 sprites', () => {
    for (let row = -40; row < 200; row++) {
      for (let col = 0; col < 9; col++) {
        const id = terrainTileAt(col, row, row);
        expect(baked.get(id)?.layer).toBe('L0_Terrain');
        expect(terrainTileAt(col, row, row)).toBe(id);
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// v0.1a — Palette Law + L5 Destructible Ordnance audit
// ─────────────────────────────────────────────────────────────────────────────

describe('v01a Palette Law: L5 Destructible Ordnance & runtime overlays', () => {
  const ordnanceIds: SpriteId[] = ['ordnance_missile', 'ordnance_mine', 'ordnance_heavy_rocket'];

  it('ordnance draws on L5, above L4 player fire and below L6 bullets', () => {
    for (const id of ordnanceIds) expect(baked.get(id)?.layer).toBe('L5_ExplosionsPickups');
    expect(RENDER_LAYERS.indexOf('L5_ExplosionsPickups')).toBeGreaterThan(RENDER_LAYERS.indexOf('L4_PlayerFire'));
    expect(RENDER_LAYERS.indexOf('L5_ExplosionsPickups')).toBeLessThan(RENDER_LAYERS.indexOf('L6_EnemyBullets'));
  });

  it('ordnance is never magenta and never amber (raw)', () => {
    for (const id of ordnanceIds) {
      const sprite = baked.get(id);
      expect(sprite).toBeDefined();
      const px = opaquePixels(sprite as RawBakedSprite);
      expect(px.length).toBeGreaterThan(0);
      for (const [r, g, b] of px) {
        expect(isInForbiddenBulletBand(r, g, b), `${id} magenta @${r},${g},${b}`).toBe(false);
        expect(isInAmberBand(r, g, b), `${id} amber @${r},${g},${b}`).toBe(false);
      }
    }
  });

  it.each(FILTERS)('ordnance stays non-magenta / non-amber after %s', (_name, m) => {
    for (const id of ordnanceIds) {
      for (const [r0, g0, b0] of opaquePixels(baked.get(id) as RawBakedSprite)) {
        const [r, g, b] = applyColorMatrix(m, r0, g0, b0);
        expect(isInForbiddenBulletBand(r, g, b), `${id} magenta @${r},${g},${b}`).toBe(false);
        expect(isInAmberBand(r, g, b), `${id} amber @${r},${g},${b}`).toBe(false);
      }
    }
  });

  it('pulsing warhead colours are ice-white (#DCE8F5 / #FFFFFF)', () => {
    expect(RUNTIME_COLORS.warheadPulse.color).toBe(0xdce8f5);
    expect(ORDNANCE.warhead).toBe(0xdce8f5);
    for (const c of [RUNTIME_COLORS.warheadPulse.color, RUNTIME_COLORS.warheadFlash.color]) {
      const [r, g, b] = hexToRgb(c);
      expect(isInForbiddenBulletBand(r, g, b)).toBe(false);
      expect(isInAmberBand(r, g, b)).toBe(false);
    }
  });

  it('every runtime overlay colour stays out of the reserved magenta band (pre- and post-filter)', () => {
    for (const [name, { color, layer }] of Object.entries(RUNTIME_COLORS)) {
      expect(layer).not.toBe('L6_EnemyBullets');
      const [r, g, b] = hexToRgb(color);
      expect(isInForbiddenBulletBand(r, g, b), `${name} raw`).toBe(false);
      if (!isFilteredLayer(layer)) continue;
      for (const [fname, m] of FILTERS) {
        const [r2, g2, b2] = applyColorMatrix(m, r, g, b);
        expect(isInForbiddenBulletBand(r2, g2, b2), `${name} after ${fname}`).toBe(false);
      }
    }
  });

  it('callout text pixels obey the Palette Law', () => {
    const texts: [string, number][] = [
      ['+100', RUNTIME_COLORS.calloutScore.color],
      ['EXTEND!', RUNTIME_COLORS.calloutExtend.color],
      ['SHIELD READY', RUNTIME_COLORS.calloutShield.color],
      ['FULL DISMANTLE!', RUNTIME_COLORS.calloutDismantle.color],
      ['BOSS WARNING', RUNTIME_COLORS.calloutWarning.color],
    ];
    for (const [text, color] of texts) {
      const r = rasterizeText(text, color, RUNTIME_COLORS.calloutOutline.color);
      let ink = 0;
      for (let i = 0; i < r.rgba.length; i += 4) {
        if ((r.rgba[i + 3] ?? 0) === 0) continue;
        ink++;
        expect(isInForbiddenBulletBand(r.rgba[i] ?? 0, r.rgba[i + 1] ?? 0, r.rgba[i + 2] ?? 0), text).toBe(false);
      }
      expect(ink).toBeGreaterThan(text.replace(/ /g, '').length * 5);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// v0.1b — worst-case 2P composed coverage gate
// ─────────────────────────────────────────────────────────────────────────────

describe('v01b coverage measurer semantics', () => {
  const shot = (x: number, y: number, spriteId: SpriteId = 'shot_flame_3'): PlayerShotRenderSample => ({
    spriteId,
    pilot: 0,
    x,
    y,
    scaleX: 1,
    scaleY: 1,
  });
  const alphaCount = (id: SpriteId): number => opaquePixels(baked.get(id) as RawBakedSprite).length;

  it('a single unscaled on-screen shot covers exactly its alpha > 0 pixels', () => {
    const s = measurePlayerVfxCoverage([shot(135, 180)], baked);
    expect(s.coveredPx).toBe(alphaCount('shot_flame_3'));
    expect(s.coverageRatio).toBeCloseTo(s.coveredPx / (PLAYFIELD_W * PLAYFIELD_H), 12);
    expect(s.withinBudget).toBe(true);
  });

  it('overlapping shots are counted once (union, never stacked)', () => {
    const one = measurePlayerVfxCoverage([shot(100, 100)], baked).coveredPx;
    const many = measurePlayerVfxCoverage([shot(100, 100), shot(100, 100), { ...shot(100, 100), pilot: 1 }], baked).coveredPx;
    expect(many).toBe(one);
  });

  it('clips to the 270×360 playfield', () => {
    const full = alphaCount('shot_flame_3');
    expect(measurePlayerVfxCoverage([shot(-100, 50)], baked).coveredPx).toBe(0);
    const edge = measurePlayerVfxCoverage([shot(0, 180)], baked).coveredPx;
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(full);
    expect(measurePlayerVfxCoverage([shot(PLAYFIELD_W + 30, PLAYFIELD_H + 30)], baked).coveredPx).toBe(0);
  });

  it('budget threshold is 34,020 px (35% of 97,200)', () => {
    expect(PLAYFIELD_W * PLAYFIELD_H).toBe(97_200);
    expect(PLAYER_FIRE_MAX_COVERAGE_PX).toBe(34_020);
  });
});

describe('v01b worst-case 2P composed readability gate', () => {
  it('2× Lv4 wpn_flame + evol_flame_backdraft stays <= 34,020 px (35%) on every tick of 180', () => {
    const world = coopWorld();
    const flame = WEAPONS.wpn_flame;
    const tier = flame.tiers[3];
    expect(tier.level).toBe(4);
    expect(TICK_HZ / tier.cooldownTicks).toBe(15); // 15 shots/s
    const rangeCap = flame.hardRangeCapFx ?? 0;
    expect(rangeCap).toBe(SHARK_FIRE_MAX_EDGE_FX);
    expect(rangeCap).toBe(38_656);
    expect(rangeCap / FX_SCALE).toBe(151);

    const muzzleFx = 10 * FX_SCALE;
    const cooldown: [number, number] = [0, 0];
    const samples: PlayerShotRenderSample[] = [];
    let fired = 0;
    let maxTravelFx = 0;
    let maxCoveredPx = 0;
    let maxActive = 0;

    for (let t = 0; t < 180; t++) {
      // Pilots sweep in opposite directions across the lower playfield (fans the plumes out).
      for (const p of world.players) {
        p.prevX = p.x;
        p.prevY = p.y;
        const phase = (t * 3 + p.pilot * 115) % 460;
        const xPx = 20 + (phase < 230 ? phase : 460 - phase);
        const yPx = 250 + ((t * 2 + p.pilot * 50) % 180 < 90 ? (t * 2 + p.pilot * 50) % 90 : 90 - ((t * 2 + p.pilot * 50) % 90));
        p.x = (p.pilot === 0 ? xPx : PLAYFIELD_W - xPx) * FX_SCALE;
        p.y = yPx * FX_SCALE;
      }
      // Advance existing shots, enforcing the hard range cap.
      const shots = world.pools.playerShots;
      for (let i = 0; i < shots.length; i++) {
        const s = shots[i];
        if (!s?.active) continue;
        s.x += s.vx;
        s.y += s.vy;
        s.ageTicks++;
        const travel = Math.hypot(s.x - s.originX, s.y - s.originY);
        if (travel >= s.hardRangeCapFx || s.y < -32 * FX_SCALE) freeSlot(shots, i);
        else maxTravelFx = Math.max(maxTravelFx, travel);
      }
      // Fire both pilots continuously.
      for (const p of world.players) {
        const pilot = p.pilot;
        if ((cooldown[pilot] ?? 0) > 0) {
          cooldown[pilot] = (cooldown[pilot] ?? 0) - 1;
          continue;
        }
        cooldown[pilot] = tier.cooldownTicks - 1;
        for (const em of tier.emitters) {
          for (let c = 0; c < em.count; c++) {
            const idx = allocPlayerShot(world);
            expect(idx).toBeGreaterThanOrEqual(0);
            const s = shots[idx];
            if (!s) throw new Error('shot slot missing');
            s.active = true;
            s.pilot = pilot;
            s.weaponId = 'wpn_flame';
            s.evolutionId = 'evol_flame_backdraft';
            s.weaponLevel = 4;
            s.x = p.x + (em.offsetXFx ?? 0);
            s.y = p.y - muzzleFx - em.muzzleOffsetFx;
            s.originX = s.x;
            s.originY = s.y;
            s.vx = 0;
            s.vy = -em.speedFx;
            s.radiusFx = em.hitboxRadiusFx;
            s.damageSub = em.damageSub;
            s.rangeFx = em.rangeFx;
            s.hardRangeCapFx = rangeCap;
            s.maxAgeTicks = Math.ceil(rangeCap / em.speedFx);
            s.ordnanceBreaker = true;
            fired++;
          }
        }
      }
      // Measure the composed footprint at the exact tick-aligned frame.
      samplePlayerShots(shots, 1, samples);
      maxActive = Math.max(maxActive, samples.length);
      expect(samples.every((s) => s.spriteId === 'shot_flame_backdraft')).toBe(true);
      const cov = measurePlayerVfxCoverage(samples, baked);
      maxCoveredPx = Math.max(maxCoveredPx, cov.coveredPx);
      expect(cov.coveredPx, `tick ${t}`).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_PX);
      expect(cov.withinBudget).toBe(true);
    }

    expect(fired).toBe(2 * 15 * 3); // 15 shots/s × 2 pilots × 3 s
    expect(maxTravelFx).toBeLessThanOrEqual(rangeCap);
    expect(maxTravelFx).toBeGreaterThan(rangeCap - tier.emitters[0]!.speedFx - 1);
    expect(maxActive).toBeGreaterThanOrEqual(2 * Math.floor(rangeCap / tier.emitters[0]!.speedFx / tier.cooldownTicks));
    expect(maxCoveredPx).toBeGreaterThan(0);
    expect(maxCoveredPx).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_PX);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// vfxRng isolation
// ─────────────────────────────────────────────────────────────────────────────

function deepFreeze<T>(o: T): T {
  if (o !== null && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
  }
  return o;
}

function seedEvents(world: WorldState, enemyUid: number): void {
  const add = (type: Parameters<typeof pushEvent>[1], xPx: number, yPx: number, patch: Partial<{ value: number; size: 'small' | 'medium' | 'large'; kind: string }> = {}): void => {
    const e = pushEvent(world.events, type, world.tick, 0);
    if (!e) throw new Error('event ring full');
    e.xFx = xPx * FX_SCALE;
    e.yFx = yPx * FX_SCALE;
    if (patch.value !== undefined) e.value = patch.value;
    if (patch.size !== undefined) e.size = patch.size;
    if (patch.kind !== undefined) e.kind = patch.kind;
  };
  add('enemy_hit', 100, 80, { value: enemyUid });
  add('enemy_destroyed', 120, 90, { size: 'large', value: 100, kind: 'ground' });
  add('enemy_destroyed', 60, 50, { size: 'medium', value: 250 });
  add('shield_shatter', 135, 300);
  add('bomb_detonated', 140, 280);
  add('graze', 130, 290);
  add('boss_warning', 0, 0);
  add('extend_awarded', 135, 200);
  add('shield_ready', 135, 300);
  add('boss_defeated', 135, 90, { kind: 'full_dismantle' });
}

describe('vfxRng isolation', () => {
  it('VFX uses its own salted stream, distinct from sim and loot', () => {
    const world = coopWorld(42);
    const vfx = new VfxSystem(world.runSeed);
    expect(vfx.rng.state).toBe(createRng(42, VFX_RNG_SALT).state);
    expect(vfx.rng.state).not.toBe(createRng(42, SIM_RNG_SALT).state);
    expect(vfx.rng.state).not.toBe(createRng(42, LOOT_RNG_SALT).state);
    expect(vfx.rng).not.toBe(world.simRng);
    expect(vfx.rng).not.toBe(world.lootRng);
  });

  it('advancing particles / hit flashes never mutates WorldState (deep-frozen world)', () => {
    const world = coopWorld(7);
    const shotIdx = allocPlayerShot(world);
    const shot = world.pools.playerShots[shotIdx];
    if (!shot) throw new Error('no shot');
    shot.active = true;
    shot.weaponId = 'wpn_flame';
    shot.weaponLevel = 4;
    shot.y = 200 * FX_SCALE;
    shot.vy = -1536;
    const enemyUid = 9_999;
    seedEvents(world, enemyUid);

    const hashBefore = computeStateHash(world);
    const serialBefore = JSON.stringify(serializeWorldState(world));
    const eventsBefore = JSON.stringify(world.events);
    const simBefore = world.simRng.state;
    const lootBefore = world.lootRng.state;
    deepFreeze(world);

    const vfx = new VfxSystem(world.runSeed);
    const rngBefore = vfx.rng.state;
    vfx.ingestEvents(world.events, world);
    expect(vfx.hitFlashMap.get(enemyUid)).toBe(HIT_FLASH_TICKS);
    expect(vfx.rings.some((r) => r.active && r.kind === 'shatter' && r.maxRadius === SHATTER_RING_RADIUS_PX)).toBe(true);
    expect(SHATTER_RING_RADIUS_PX).toBe(36);
    const texts = vfx.callouts.filter((c) => c.active).map((c) => c.text);
    expect(texts).toEqual(expect.arrayContaining(['+100', '+250', 'EXTEND!', 'SHIELD READY', 'FULL DISMANTLE!', 'BOSS WARNING']));

    for (let t = 0; t < 240; t++) {
      vfx.step();
      samplePlayerShots(world.pools.playerShots, (t % 7) / 7);
    }

    expect(vfx.rng.state).not.toBe(rngBefore);
    expect(vfx.hitFlashMap.size).toBe(0);
    expect(vfx.bombFlashAlpha).toBe(0);
    expect(computeStateHash(world)).toBe(hashBefore);
    expect(JSON.stringify(serializeWorldState(world))).toBe(serialBefore);
    expect(JSON.stringify(world.events)).toBe(eventsBefore);
    expect(world.simRng.state).toBe(simBefore);
    expect(world.lootRng.state).toBe(lootBefore);
  });

  it('is deterministic per seed, and accessibility settings never shift the VFX stream', () => {
    const world = coopWorld(99);
    seedEvents(world, 1234);
    const run = (opts: ConstructorParameters<typeof VfxSystem>[1]): VfxSystem => {
      const v = new VfxSystem(world.runSeed, opts);
      v.ingestEvents(world.events, world);
      for (let i = 0; i < 20; i++) v.step();
      return v;
    };
    const a = run({ screenShake: 'full', reducedFlash: false });
    const b = run({ screenShake: 'full', reducedFlash: false });
    const c = run({ screenShake: 'off', reducedFlash: true });
    const sparks = (v: VfxSystem): string => JSON.stringify(v.sparks.filter((s) => s.active));
    expect(sparks(a)).toBe(sparks(b));
    expect(a.rng.state).toBe(b.rng.state);
    expect(c.rng.state).toBe(a.rng.state);
    expect(sparks(c)).toBe(sparks(a));
    expect(c.shakeX).toBe(0);
    expect(c.shakeY).toBe(0);
  });

  it('bomb flash respects getBombFlashMaxAlpha(reducedFlash) and decays to zero', () => {
    for (const reducedFlash of [false, true]) {
      const v = new VfxSystem(1, { reducedFlash });
      const world = coopWorld(1);
      const e = pushEvent(world.events, 'bomb_detonated', 0, 0);
      if (!e) throw new Error('ring full');
      v.ingestEvents(world.events, world);
      expect(v.bombFlashAlpha).toBe(getBombFlashMaxAlpha(reducedFlash));
      expect(v.bombFlashAlpha).toBeLessThanOrEqual(reducedFlash ? 0.15 : 0.55);
      for (let i = 0; i < BOMB_RING_TICKS; i++) v.step();
      expect(v.bombFlashAlpha).toBe(0);
      expect(v.rings.every((r) => !r.active)).toBe(true);
    }
  });
});
