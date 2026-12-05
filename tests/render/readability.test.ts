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
import { FX_SCALE, SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, SHARK_FIRE_MAX_EDGE_FX, TICK_HZ } from '@sim/constants';
import { LOOT_RNG_SALT, SIM_RNG_SALT, VFX_RNG_SALT, createRng } from '@sim/math/rng';
import { pushEvent } from '@sim/state/events';
import { allocPlayerShot, freeSlot, type EnemySlot } from '@sim/state/pools';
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
import {
  PixiRenderer,
  interpBossCoord,
  interpEnemyX,
  interpEnemyY,
  interpScrollPx,
  playerFireGroupAlpha,
  compositedPlayerFireOpacity,
  terrainTileAt,
  turretBarrelRotation,
  wrapAngle,
} from '@render/renderer';
import { bakeProceduralSprites, type RawBakedSprite, type SpriteId } from '@render/sprites/proceduralBakery';
import {
  BOMB_RING_TICKS,
  HIT_FLASH_TICKS,
  RUNTIME_COLORS,
  SHATTER_RING_RADIUS_PX,
  VfxSystem,
  measurePlayerVfxCoverage,
  samplePlayerShots,
  shotScreenRect,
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
    // L4 holds ONLY the single shared P1+P2 composite (never raw shot sprites).
    expect(r.getLayer('L4_PlayerFire').children.map((c) => c.label)).toEqual(['playerFireComposite']);
    r.dispose();
    r.dispose(); // idempotent
  });

  it('group alpha: 0.70 solo, single shared 0.40 composite in local 2P', () => {
    expect(PLAYER_FIRE_GROUP_ALPHA.solo).toBe(0.7);
    expect(PLAYER_FIRE_GROUP_ALPHA.coop2p).toBe(0.4);
    expect(playerFireGroupAlpha('solo')).toBe(0.7);
    expect(playerFireGroupAlpha('coop')).toBe(0.4);
  });

  it('overlapping P1 + P2 plumes composite in ONE 40% pass (never 64%)', () => {
    const twoLayerStack = 1 - (1 - 0.4) * (1 - 0.4); // legacy per-pilot RTs → 0.64
    expect(twoLayerStack).toBeCloseTo(0.64, 5);
    for (const n of [1, 2, 3, 8]) {
      const o = compositedPlayerFireOpacity('coop', n);
      expect(o).toBeLessThanOrEqual(0.4);
      expect(o).toBe(0.4);
      expect(compositedPlayerFireOpacity('solo', n)).toBe(0.7);
    }
    expect(compositedPlayerFireOpacity('coop', 0)).toBe(0);
    // Exactly one composite sprite on L4, so there is no second layer to stack.
    const r = new PixiRenderer({ baked, latencyMarker: false });
    expect(r.getLayer('L4_PlayerFire').children).toHaveLength(1);
    r.dispose();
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
    minTop: -Infinity,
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

// ─────────────────────────────────────────────────────────────────────────────
// Phase 1 committee regressions — interpolation, turret traverse, flame edge, flak ring
// ─────────────────────────────────────────────────────────────────────────────

describe('v01a ground units & ground FX stay locked to the interpolated terrain scroll', () => {
  type GroundUnit = Pick<EnemySlot, 'x' | 'y' | 'vx' | 'vy' | 'path'>;
  const ALPHAS = [0, 0.25, 0.5, 0.75, 1] as const;

  it.each([SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, 333])('scroll_ground y moves exactly with L0_Terrain at scrollSpeedFx=%i', (speed) => {
    // One sim tick: the terrain and a scroll_ground unit (vy = 0) both advance by scrollSpeedFx.
    const tl = { totalScrollPxFx: 1_000 * FX_SCALE + 77, scrollSpeedFx: speed };
    const unit: GroundUnit = { x: 90 * FX_SCALE, y: 120 * FX_SCALE + 13, vx: 0, vy: 0, path: 'scroll_ground' };
    // Exact pre-tick positions (alpha = 1 of the previous tick).
    const prevScroll = interpScrollPx(tl, 1);
    const prevY = interpEnemyY(unit, speed, 1);
    tl.totalScrollPxFx += speed;
    unit.y += speed;
    // alpha = 0 of the new tick resumes exactly where the previous frame ended (no snap).
    expect(interpScrollPx(tl, 0)).toBeCloseTo(prevScroll, 9);
    expect(interpEnemyY(unit, speed, 0)).toBeCloseTo(prevY, 9);
    for (const a of ALPHAS) {
      const terrainDelta = interpScrollPx(tl, a) - prevScroll;
      const unitDelta = interpEnemyY(unit, speed, a) - prevY;
      expect(unitDelta, `alpha ${a}`).toBeCloseTo(terrainDelta, 9);
      expect(unitDelta, `alpha ${a}`).toBeCloseTo((speed / FX_SCALE) * a, 9);
    }
    // Endpoints are exact (no snap at the tick boundary).
    expect(interpEnemyY(unit, speed, 1)).toBe(unit.y / FX_SCALE);
  });

  it('scroll_ground units that also steer sideways keep x on their own vx', () => {
    const unit: GroundUnit = { x: 50 * FX_SCALE, y: 0, vx: 128, vy: 0, path: 'scroll_ground' };
    expect(interpEnemyX(unit, 0.5)).toBeCloseTo((50 * FX_SCALE - 64) / FX_SCALE, 9);
  });

  it('non-ground paths still interpolate on vy alone (scroll never leaks into air units)', () => {
    const air: GroundUnit = { x: 0, y: 200 * FX_SCALE, vx: 0, vy: 512, path: 'straight' };
    for (const a of ALPHAS) {
      expect(interpEnemyY(air, SCROLL_ELASTIC_MAX_FX, a)).toBeCloseTo((200 * FX_SCALE - 512 * (1 - a)) / FX_SCALE, 9);
    }
  });

  it('crater decals and ground-origin explosions use the same interpolated scroll as L0', () => {
    const world = coopWorld(3);
    world.timeline.totalScrollPxFx = 500 * FX_SCALE;
    world.timeline.scrollSpeedFx = SCROLL_ELASTIC_MAX_FX;
    const ground = pushEvent(world.events, 'enemy_destroyed', world.tick, 0);
    const air = pushEvent(world.events, 'enemy_destroyed', world.tick, 0);
    if (!ground || !air) throw new Error('event ring full');
    ground.xFx = 60 * FX_SCALE;
    ground.yFx = 140 * FX_SCALE;
    ground.size = 'medium';
    ground.kind = 'ground';
    air.xFx = 200 * FX_SCALE;
    air.yFx = 90 * FX_SCALE;
    air.size = 'medium';
    const vfx = new VfxSystem(world.runSeed);
    vfx.ingestEvents(world.events, world);
    const decal = vfx.decals.find((d) => d.active);
    const groundBoom = vfx.explosions.find((e) => e.active && e.groundAnchored);
    const airBoom = vfx.explosions.find((e) => e.active && !e.groundAnchored);
    if (!decal || !groundBoom || !airBoom) throw new Error('expected decal + ground and air explosions');

    // Spawn-tick frame at alpha = 1: both sit exactly on the event point.
    expect(VfxSystem.explosionScreenY(groundBoom, interpScrollPx(world.timeline, 1))).toBe(140);
    for (let tick = 0; tick < 6; tick++) {
      vfx.step();
      world.timeline.totalScrollPxFx += world.timeline.scrollSpeedFx;
      for (const a of [0.25, 0.5, 0.75]) {
        const scroll = interpScrollPx(world.timeline, a);
        const crater = VfxSystem.groundAnchoredY(decal.y, decal.scrollAtSpawnPx, scroll);
        // Locked to the crater (and therefore to the terrain) on every sub-tick frame.
        expect(VfxSystem.explosionScreenY(groundBoom, scroll)).toBeCloseTo(crater, 9);
        expect(crater - 140).toBeCloseTo(scroll - 500, 9);
        // Air blasts stay in screen space.
        expect(VfxSystem.explosionScreenY(airBoom, scroll)).toBe(90);
      }
    }
    // Satellites of a large ground blast inherit the terrain anchor.
    const v2 = new VfxSystem(1);
    v2.spawnExplosion('large', 10, 10, 0, 42);
    expect(v2.explosions.filter((e) => e.active).every((e) => e.groundAnchored && e.scrollAtSpawnPx === 42)).toBe(true);
  });
});

describe('v01a boss turret barrel traverse', () => {
  const HALF = Math.PI / 2;
  const legacy = (dx: number, dy: number): number => {
    // The pre-fix formula (clamp without wrap) — kept only to prove the regression.
    const DIR = (Math.PI * 2) / 16;
    const aim = Math.atan2(dy, dx) - HALF;
    return Math.max(-HALF, Math.min(HALF, Math.round(aim / DIR) * DIR));
  };

  it('wrapAngle maps into (-π, π]', () => {
    expect(wrapAngle(0)).toBe(0);
    expect(wrapAngle(-Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle((-5 * Math.PI) / 4)).toBeCloseTo((3 * Math.PI) / 4, 12);
    expect(wrapAngle((7 * Math.PI) / 2)).toBeCloseTo(-HALF, 12);
    for (let r = -20; r <= 20; r += 0.37) {
      const w = wrapAngle(r);
      expect(w).toBeGreaterThan(-Math.PI);
      expect(w).toBeLessThanOrEqual(Math.PI);
    }
  });

  it('rest (target straight below) is 0; side stops are ±π/2 within the traverse arc', () => {
    expect(turretBarrelRotation(0, 50)).toBe(0);
    expect(turretBarrelRotation(-50, 0)).toBeCloseTo(HALF, 12); // left stop
    expect(turretBarrelRotation(50, 0)).toBeCloseTo(-HALF, 12); // right stop
  });

  it('targets above-left pin to the LEFT stop and above-right to the RIGHT stop (never snap backwards)', () => {
    expect(turretBarrelRotation(-40, -40)).toBeCloseTo(HALF, 12);
    expect(turretBarrelRotation(-5, -80)).toBeCloseTo(HALF, 12);
    expect(turretBarrelRotation(40, -40)).toBeCloseTo(-HALF, 12);
    expect(turretBarrelRotation(5, -80)).toBeCloseTo(-HALF, 12);
    // The pre-fix formula flipped above-left targets to the opposite (right) stop.
    expect(legacy(-40, -40)).toBeCloseTo(-HALF, 12);
  });

  it('sweeping a target around each side is monotonic and never crosses to the other side', () => {
    // Left side: from straight below (θ = π/2) counter-clockwise past left to almost straight above.
    let prev = -Infinity;
    for (let deg = 90; deg <= 265; deg += 1) {
      const t = (deg * Math.PI) / 180;
      const r = turretBarrelRotation(Math.cos(t) * 60, Math.sin(t) * 60);
      expect(r, `left ${deg}°`).toBeGreaterThanOrEqual(0);
      expect(r, `left ${deg}°`).toBeLessThanOrEqual(HALF + 1e-12);
      expect(r).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = r;
    }
    // Right side: from straight below clockwise past right to almost straight above.
    prev = Infinity;
    for (let deg = 90; deg >= -85; deg -= 1) {
      const t = (deg * Math.PI) / 180;
      const r = turretBarrelRotation(Math.cos(t) * 60, Math.sin(t) * 60);
      expect(r, `right ${deg}°`).toBeLessThanOrEqual(0);
      expect(r, `right ${deg}°`).toBeGreaterThanOrEqual(-HALF - 1e-12);
      expect(r).toBeLessThanOrEqual(prev + 1e-12);
      prev = r;
    }
  });
});

describe('v01a Shark Fire plume: drawn leading edge never passes the 151 px hard cap', () => {
  const capPx = SHARK_FIRE_MAX_EDGE_FX / FX_SCALE;
  const flameSprites: SpriteId[] = ['shot_flame_0', 'shot_flame_1', 'shot_flame_2', 'shot_flame_3', 'shot_flame_backdraft'];

  it('every level / evolution, every travel distance, every interpolation alpha stays within 151 px of the muzzle', () => {
    expect(capPx).toBe(151);
    const flame = WEAPONS.wpn_flame;
    const world = coopWorld(11);
    const shots = world.pools.playerShots;
    const samples: PlayerShotRenderSample[] = [];
    let worstReachPx = 0;
    let clampedFrames = 0;
    for (const evolutionId of [null, 'evol_flame_backdraft'] as const) {
      for (const tier of flame.tiers) {
        const em = tier.emitters[0];
        if (!em) throw new Error('flame tier without emitter');
        for (const originYPx of [340.25, 300, 251.5]) {
          for (let i = 0; i < shots.length; i++) freeSlot(shots, i);
          const idx = allocPlayerShot(world);
          const s = shots[idx];
          if (!s) throw new Error('no shot');
          s.active = true;
          s.pilot = 0;
          s.weaponId = 'wpn_flame';
          s.evolutionId = evolutionId;
          s.weaponLevel = tier.level;
          s.originX = 135 * FX_SCALE;
          s.originY = Math.round(originYPx * FX_SCALE);
          s.x = s.originX;
          s.vx = 0;
          s.vy = -em.speedFx;
          s.radiusFx = em.hitboxRadiusFx;
          s.rangeFx = em.rangeFx;
          s.hardRangeCapFx = SHARK_FIRE_MAX_EDGE_FX;
          // Walk the sim's motion, including the pinned final tick (y - radius = origin - cap).
          const pinnedY = s.originY - SHARK_FIRE_MAX_EDGE_FX + s.radiusFx;
          for (let y = s.originY; ; y -= em.speedFx) {
            s.y = Math.max(y, pinnedY);
            for (const a of [0, 0.25, 0.5, 0.75, 1]) {
              samplePlayerShots(shots, a, samples);
              const sample = samples[0];
              if (!sample) throw new Error('no sample');
              const sprite = baked.get(sample.spriteId);
              if (!sprite) throw new Error(`missing ${sample.spriteId}`);
              expect(flameSprites).toContain(sample.spriteId);
              const r = shotScreenRect(sample, sprite.width, sprite.height, sprite.anchorX, sprite.anchorY);
              const reach = s.originY / FX_SCALE - r.top;
              worstReachPx = Math.max(worstReachPx, reach);
              expect(reach, `${sample.spriteId} Lv${tier.level} y=${s.y} a=${a}`).toBeLessThanOrEqual(capPx);
              const unclamped = shotScreenRect({ ...sample, minTop: -Infinity }, sprite.width, sprite.height, sprite.anchorX, sprite.anchorY);
              if (unclamped.top < r.top) clampedFrames++;
              expect(r.height).toBeGreaterThanOrEqual(1);
              // Clamping only moves the leading edge; the trailing edge is untouched.
              expect(r.top + r.height).toBe(Math.max(unclamped.top + unclamped.height, r.top + 1));
            }
            if (s.y === pinnedY) break;
          }
        }
      }
    }
    // The clamp is exercised (unclamped sprites would overshoot the cap) and the plume still reaches it.
    expect(clampedFrames).toBeGreaterThan(0);
    expect(worstReachPx).toBeGreaterThan(capPx - 1.5);
  });

  it('the coverage measurer rasterizes the SAME clamped footprint (no pixel above the cap row)', () => {
    const sample: PlayerShotRenderSample = { spriteId: 'shot_flame_backdraft', pilot: 0, x: 135, y: 160, scaleX: 1.5, scaleY: 1.25, minTop: 155 };
    const sprite = baked.get('shot_flame_backdraft');
    if (!sprite) throw new Error('missing sprite');
    const r = shotScreenRect(sample, sprite.width, sprite.height, sprite.anchorX, sprite.anchorY);
    expect(r.top).toBe(155);
    const clamped = measurePlayerVfxCoverage([sample], baked).coveredPx;
    const free = measurePlayerVfxCoverage([{ ...sample, minTop: -Infinity }], baked).coveredPx;
    expect(clamped).toBeGreaterThan(0);
    expect(clamped).toBeLessThan(free);
  });

  it('shots without a hard range cap are never clamped', () => {
    const world = coopWorld(12);
    const idx = allocPlayerShot(world);
    const s = world.pools.playerShots[idx];
    if (!s) throw new Error('no shot');
    s.active = true;
    s.weaponId = 'wpn_beam';
    s.weaponLevel = 1;
    s.hardRangeCapFx = 0;
    s.y = 10 * FX_SCALE;
    const [sample] = samplePlayerShots(world.pools.playerShots, 1);
    expect(sample?.minTop).toBe(-Infinity);
  });
});

describe('v01a thermal flak ring: shaken with the boss, under enemy bullets', () => {
  it('lives on L5 (shaken, below L6/L7) and not on the steady L8 HUD', () => {
    const r = new PixiRenderer({ baked, latencyMarker: false });
    const l5 = r.getLayer('L5_ExplosionsPickups').children.map((c) => c.label);
    expect(l5[0]).toBe('L5_flak');
    expect(r.getLayer('L8_InWorldHUD').children.map((c) => c.label)).not.toContain('L5_flak');
    for (const k of ['flakWarning', 'flakWarningHi', 'flakBurn'] as const) {
      const layer = RUNTIME_COLORS[k].layer;
      expect(layer).toBe('L5_ExplosionsPickups');
      expect(RENDER_LAYERS.indexOf(layer)).toBeLessThan(RENDER_LAYERS.indexOf('L6_EnemyBullets'));
    }
    r.dispose();
  });

  it('ring centre uses the same interpolated, pixel-snapped boss anchor as the hull', () => {
    const x = 135 * FX_SCALE + 100;
    const vx = 200;
    for (const a of [0, 0.25, 0.5, 0.75, 1]) {
      expect(interpBossCoord(x, vx, a)).toBe(Math.round((x - vx * (1 - a)) / FX_SCALE));
      expect(Number.isInteger(interpBossCoord(x, vx, a))).toBe(true);
    }
  });
});
