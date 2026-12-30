import { describe, expect, it } from 'vitest';
import { updateTouchZones } from '@app/touchZones';
import type { TouchZone } from '@app/hudStore';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { LaunchRunSpecV4 } from '@content/v07SimTypes';
import { FX_SCALE as F } from '@sim/constants';
import { buildWorldFromLaunchSpec } from '@sim/replay';
import { allocEnemy, allocEnemyBullet, allocHazard } from '@sim/state/pools';

const SPEC: LaunchRunSpecV4 = {
  seed: 7,
  mode: 'solo',
  campaignMode: 'core',
  runKind: 'campaign',
  weapons: ['wpn_spread', null],
  startSectorId: 'sec_1_emerald_foothills',
  startSegmentIndex: 0,
  maxSectorIndex: 0,
  startWeaponLevel: 1,
  practicePhase: 1,
  practiceBossId: null,
  threatRank: 0,
  arcadePure: false,
  doctrineKits: [null, null],
  practiceSnapshot: [null, null],
  initialAutofire: [false, false],
};

function setup() {
  const world = buildWorldFromLaunchSpec(SPEC, CONTENT_REGISTRY, CONTENT_HASH);
  const calls: string[] = [];
  const zone: TouchZone = {
    left: 210 / 270, right: 250 / 270, top: 300 / 360, bottom: 330 / 360,
    showOverlap: value => calls.push(value),
  };
  function overlap() {
    calls.length = 0;
    updateTouchZones([zone], world, 1);
    expect(calls).toHaveLength(1);
    return calls[0];
  }
  return { world, overlap };
}

describe('Slim overlays', () => {
  it('protects both pilots even during deathbomb and restores the button as they leave', () => {
    const { world, overlap } = setup();
    const shot = world.pools.enemyBullets[allocEnemyBullet(world)]!;
    shot.x = 230 * F;
    shot.y = 316 * F;
    expect(overlap()).toBe('threat');
    for (const p of world.players) {
      p.active = true;
      p.status = 'Alive';
      p.x = 230 * F;
      p.y = 340 * F;
      expect(overlap()).toBe('plane');
      p.status = 'PendingDeathbomb';
      expect(overlap()).toBe('plane');
      p.x = 100 * F;
      expect(overlap()).toBe('threat');
    }
    shot.active = false;
    expect(overlap()).toBe('clear');
  });

  it('distinguishes crossing beams from those whose bounding box only grazes the corner', () => {
    const { world, overlap } = setup();
    const beam = world.pools.enemyBullets[allocEnemyBullet(world)]!;
    Object.assign(beam, { x: 225 * F, y: 90 * F, angleAng: 256, lengthFx: 270 * F, radiusFx: 5 * F, isBeam: true });
    expect(overlap()).toBe('threat');
    Object.assign(beam, { x: 40 * F, y: 40 * F, angleAng: 128, lengthFx: 400 * F });
    expect(overlap()).toBe('clear');
    beam.y += 90 * F;
    expect(overlap()).toBe('threat');
    beam.lengthFx = 100 * F;
    expect(overlap()).toBe('clear');
  });

  it('checks ground warnings by shape and ignores friendly effects', () => {
    const { world, overlap } = setup();
    const h = world.pools.hazards[allocHazard(world)]!;
    Object.assign(h, { kind: 'mortar_zone', x: 231 * F, y: 274 * F, radiusFx: 30 * F, telegraphTicks: 5 });
    expect(overlap()).toBe('threat');
    Object.assign(h, { kind: 'slag_pool', shape: 'rect', halfWFx: F * 10, halfHFx: F * 12 });
    expect(overlap()).toBe('clear');
    h.halfHFx = F * 32;
    expect(overlap()).toBe('threat');
    h.kind = 'bomb_blast';
    expect(overlap()).toBe('clear');
  });

  it('fades for thermal_aura, hostile slag_jet/lightning_column, solid_wall, vortex_field and air-layer enemies', () => {
    const { world, overlap } = setup();
    const h = world.pools.hazards[allocHazard(world)]!;

    Object.assign(h, { kind: 'thermal_aura', shape: 'circle', x: 230 * F, y: 315 * F, radiusFx: 18 * F, damageSub: 0 });
    expect(overlap()).toBe('threat');

    Object.assign(h, { kind: 'vortex_field', shape: 'circle', radiusFx: 20 * F });
    expect(overlap()).toBe('threat');

    Object.assign(h, { kind: 'solid_wall', shape: 'rect', halfWFx: 12 * F, halfHFx: 10 * F });
    expect(overlap()).toBe('threat');

    // Friendly slag_jet / lightning_column (damageSub === 0) stay clear; hostile ones (damageSub > 0) fade.
    Object.assign(h, { kind: 'slag_jet', shape: 'rect', halfWFx: 12 * F, halfHFx: 30 * F, damageSub: 0 });
    expect(overlap()).toBe('clear');
    h.damageSub = 150;
    expect(overlap()).toBe('threat');

    Object.assign(h, { kind: 'lightning_column', damageSub: 0 });
    expect(overlap()).toBe('clear');
    h.damageSub = 150;
    expect(overlap()).toBe('threat');
    h.active = false;
    expect(overlap()).toBe('clear');

    // Air-layer live enemies fade the zone; ground-layer or submerged enemies do not.
    const e = world.pools.enemies[allocEnemy(world)]!;
    Object.assign(e, { x: 230 * F, y: 315 * F, hpSub: 1000, radiusFx: 10 * F, bodyRadiusFx: 10 * F, layer: 'ground' });
    expect(overlap()).toBe('clear');
    e.layer = 'air';
    expect(overlap()).toBe('threat');
    e.submergedState = 1;
    expect(overlap()).toBe('clear');
    e.submergedState = 0;
    e.hpSub = 0;
    expect(overlap()).toBe('clear');
  });
});
