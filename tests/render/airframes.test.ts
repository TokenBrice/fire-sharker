import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Graphics } from 'pixi.js';
import { CONTENT_REGISTRY } from '@content/registry';
import type { WeaponId } from '@content/types';
import { FX_SCALE } from '@sim/constants';
import { allocEnemy, allocPlayerShot } from '@sim/state/pools';
import { createWorldState } from '@sim/state/world';
import { getLiveOverhaulContext } from '@sim/systems/combat';
import { stepMotionAndEnemyAI } from '@sim/systems/enemies';
import {
  ENEMY_SPRITES, EnemyMotionHistory, PixiRenderer, enemyHullFrame, enemyPropFrame, interpEnemyX, interpEnemyY,
} from '@render/renderer';
import { planeSpriteId } from '@render/sprites/bakery/weaponPlanes';
import type { SpriteId } from '@render/sprites/atlas';
import { resolveV8Mapping, V8_UNIT_RIGS } from '@render/sprites/v8Packs';
import { V7_JET_EXHAUST } from '@render/sprites/v7PlanesJets';
import { v8JetAttachments, v8PlaneRig } from '@render/sprites/v8PlaneRigs';
import { VfxSystem, appendMuzzleSamples, samplePlayerShots } from '@render/vfx';
import { WASP_MUZZLE_DY } from '@render/v8BeamSeeker';
import air from '../../assets/sprites/s2-air/manifest.json';
import seaAir from '../../assets/sprites/c-seaair/manifest.json';
import jets from '../../assets/sprites/v7-planes-jets/manifest.json';
import { decodePng } from '../../tools/gfx/png.mjs';
import { createV07WorldInit } from '../sim/bots/campaignBots';

const makeWorld = (weapon: WeaponId = 'wpn_beam') => createWorldState(createV07WorldInit({
  sectorId: 'sec_2_azure_armada', seed: 7, weapons: [weapon, weapon],
}));

describe('banked enemy hulls', () => {
  const { aliases } = resolveV8Mapping([air, seaAir], () => false);
  const frames = [...air.sprites, ...seaAir.sprites];
  const atlas = { has: (id: string): id is SpriteId => frames.some((s) => s.id === id) };

  it.each(['enemy_super_bomber', 'enemy_heavy_gunship', 'enemy_glacier_gunship'])(
    '%s resolves its alias before choosing a bank and keeps the shadow and flash anchor', (enemy) => {
      const rig = V8_UNIT_RIGS[enemy]!;
      const legacy = ENEMY_SPRITES[enemy]!;
      const base = enemyHullFrame(legacy, aliases, rig, 0, atlas);
      expect(base).toBe(rig.bank!.from);
      const { w, h, anchorX, anchorY } = frames.find((s) => s.id === base)!;
      for (const bank of [-1, 1] as const) {
        const id = enemyHullFrame(legacy, aliases, rig, bank, atlas);
        expect(id).toBe(base.replace('_b0', bank > 0 ? '_bp1' : '_bm1'));
        expect(frames.find((s) => s.id === id)).toMatchObject({ w, h, anchorX, anchorY, silhouette: true });
        if (rig.props) expect(enemyPropFrame(id, rig.props, 0, 0)).toBeNull();
      }
      expect(enemyHullFrame(legacy, aliases, rig, 1, { has: (id): id is SpriteId => id === base })).toBe(base);
      expect(enemyHullFrame(legacy, new Map(), rig, 1, atlas)).toBe(legacy);
    },
  );

  it('cycles the four level overlays and keeps directional torpedo bomber props on their own frames', () => {
    const bomber = V8_UNIT_RIGS.enemy_super_bomber!;
    for (let tick = 0; tick < 8; tick++) {
      const id = enemyPropFrame(bomber.bank!.from, bomber.props!, tick, 1);
      expect(id).toBe(`v8l_super_bomber_prop_${((tick >> 1) + 1) % 4}`);
      expect(frames.find((s) => s.id === id)).toMatchObject({ anchorX: 48, anchorY: 36, silhouette: false });
    }
    const torpedo = V8_UNIT_RIGS.enemy_torpedo_bomber!;
    for (const dir of ['d07', 'd08', 'd09']) {
      const hull = enemyHullFrame(`v8l_torpedo_bomber_${dir}`, aliases, torpedo, 1, atlas);
      expect(enemyPropFrame(hull, torpedo.props!, 4, 0)).toBe(`v8l_torpedo_bomber_prop_${dir === 'd08' ? 'bp1' : dir}_2`);
    }
  });

  it('holds the bank through small fluctuations, never across a slot reuse or seek', () => {
    const world = makeWorld();
    const en = world.pools.enemies[allocEnemy(world)]!;
    en.enemyId = 'enemy_glacier_gunship';
    en.layer = 'air';
    const history = new EnemyMotionHistory();
    const observe = (vx: number, step = 1) => {
      world.tick += step;
      en.vx = vx;
      history.observe(world);
      return history.sample(en, world.tick)!.bank;
    };
    expect([23, 24, 23, 16, 15, -24, -18, 18, 24].map((v) => observe(v))).toEqual([0, 1, 1, 1, 0, -1, -1, 0, 1]);
    en.uid++;
    expect(observe(21)).toBe(0);
    expect(observe(-27)).toBe(-1);
    expect(observe(-21, -2)).toBe(0);
  });
});

describe('interpolated enemy motion', () => {
  it.each(['rail', 'sea_drift'] as const)('follows actual %s motion through scroll, creep, hold and release', (path) => {
    const world = makeWorld();
    const en = world.pools.enemies[allocEnemy(world)]!;
    en.enemyId = path === 'rail' ? 'enemy_rail_locomotive' : 'enemy_heavy_cruiser';
    en.layer = 'ground';
    en.path = path;
    en.spawnX = en.x = 125 * FX_SCALE;
    en.y = 95 * FX_SCALE;
    en.vy = 161;
    en.isMiniBoss = true;
    en.hpSub = 1;
    const speed = world.timeline.scrollSpeedFx = 333;
    const history = new EnemyMotionHistory();
    const ctx = getLiveOverhaulContext(world, CONTENT_REGISTRY);
    history.observe(world);
    for (let i = 0; i < 4; i++) {
      if (i === 2) {
        en.y = 136 * FX_SCALE;
        en.stateParam = 389;
        world.tick++;
        history.observe(world);
      }
      const { x, y } = en;
      stepMotionAndEnemyAI(world, CONTENT_REGISTRY, ctx);
      world.tick++;
      history.observe(world);
      history.observe(world);
      const motion = history.sample(en, world.tick)!;
      if (i === 0) expect(interpEnemyY(en, speed, 0)).toBe(y / FX_SCALE);
      if (i === 2) expect(en.y).toBe(y);
      if (i === 3) expect(en.y).toBeGreaterThan(y);
      for (const a of [0, 0.25, 0.5, 0.75, 1]) {
        expect(interpEnemyX(en, a, motion)).toBe((x + a * (en.x - x)) / FX_SCALE);
        expect(interpEnemyY(en, speed, a, motion)).toBe((y + a * (en.y - y)) / FX_SCALE);
      }
    }
  });
});

describe('jet attachments', () => {
  const sheet = decodePng(readFileSync('assets/sprites/v7-planes-jets/sheet.png'));
  it.each(['wpn_beam', 'wpn_seeker', 'wpn_spread', 'wpn_chakram'] as const)('%s follows both liveries in every bank', (weapon) => {
    const world = makeWorld(weapon);
    const vfx = new VfxSystem(world.runSeed);
    for (const bank of [-2, -1, 0, 1, 2] as const) {
      const { nose, left, right } = v8JetAttachments(weapon, bank)!;
      for (const pilot of [0, 1] as const) {
        const frame = jets.sprites.find((s) => s.replaces === planeSpriteId(weapon, pilot, bank))!;
        const solid = (dx: number, dy: number) => {
          const x = frame.anchorX + Math.floor(dx);
          const y = frame.anchorY + dy;
          return x >= 0 && x < frame.w && y >= 0 && y < frame.h &&
            sheet.data[((frame.y + y) * sheet.width + frame.x + x) * 4 + 3] === 255;
        };
        expect(solid(...nose)).toBe(true);
        expect(solid(nose[0], nose[1] - 1)).toBe(false);
        // Verify nose X sits on the horizontal center of the contiguous leading-edge nose run (`<= 0.5 px` tolerance).
        const noseRowY = frame.anchorY + nose[1];
        const seedX = frame.anchorX + Math.floor(nose[0]);
        let minX = seedX;
        let maxX = seedX;
        const isOpaqueAt = (pxX: number) =>
          pxX >= 0 && pxX < frame.w && sheet.data[((frame.y + noseRowY) * sheet.width + frame.x + pxX) * 4 + 3] === 255;
        while (isOpaqueAt(minX - 1)) minX--;
        while (isOpaqueAt(maxX + 1)) maxX++;
        const rowCenterRelX = (minX + maxX + 1) * 0.5 - frame.anchorX;
        expect(Math.abs(nose[0] - rowCenterRelX), `${weapon} bank ${bank} nose center`).toBeLessThanOrEqual(0.5);
        for (const [x, y] of [left, right]) {
          expect(solid(x, y - 1)).toBe(true);
          expect(solid(x, y)).toBe(false);
          expect(solid(x + Math.sign(x), y - 1)).toBe(false);
        }
        const p = world.players[pilot];
        p.dashTicksRemaining = 5;
        vfx.living.bankIdx[pilot] = bank;
        vfx.living.bankSmooth[pilot] = bank / 2;
        p.prevX = p.x - p.combatStats.moveSpeedFx * bank / 2;
        vfx.triggerMuzzle(pilot, weapon);
      }
      world.tick++;
      vfx.observeWorld(world);
      for (const pilot of [0, 1] as const) {
        const p = world.players[pilot];
        const pair = vfx.living.wingtipContrails(pilot);
        expect(pair.map((r) => [r.nodes[r.head]!.x - p.x / FX_SCALE, r.nodes[r.head]!.y - p.y / FX_SCALE])).toEqual([left, right]);
      }
      if (bank === 0) {
        const flashes = appendMuzzleSamples(vfx, world, 1, [], true, () => true);
        expect(flashes).toHaveLength(2);
        // Volt Wasp aligns `WASP_MUZZLE_DY` with `JET_PLANE_RIGS.wpn_seeker.muzzleDy` (`nose[1] = -12`).
        expect(WASP_MUZZLE_DY).toBe(12);
        for (const flash of flashes) expect(flash.y).toBe(Math.round(world.players[flash.pilot].y / FX_SCALE) + nose[1]);
      }
    }
  });

  it('starts the dash trail at the rendered wingtip between ticks', () => {
    const world = makeWorld('wpn_seeker');
    const renderer = new PixiRenderer({ baked: new Map() });
    try {
      const p = world.players[0];
      p.dashTicksRemaining = 4;
      p.prevY = 240 * FX_SCALE;
      p.y = 230 * FX_SCALE;
      renderer.vfx.observeWorld(world);
      renderer.vfx.step();
      const view = renderer as unknown as {
        contrailGraphics: Graphics;
        drawContrails(state: typeof world, alpha: number): void;
      };
      const circles = vi.spyOn(view.contrailGraphics, 'circle');
      view.drawContrails(world, 0.5);
      const x = p.x / FX_SCALE;
      expect(circles.mock.calls.map(([cx, cy]) => [cx, cy])).toEqual([
        [(x - 13.5) * 2, 469], [(x + 14.5) * 2, 469],
      ]);
      circles.mockRestore();
    } finally {
      renderer.dispose();
    }
  });

  it('clips beam columns at the 1× lance tip only for a loaded jet pack', () => {
    const world = makeWorld();
    const shot = world.pools.playerShots[allocPlayerShot(world)]!;
    shot.weaponId = 'wpn_beam';
    shot.originY = shot.y = 280 * FX_SCALE;
    for (const loaded of [true, false]) {
      const [sample] = samplePlayerShots([shot], 1, [], world.players, true, () => loaded);
      expect(sample!.maxBottom).toBe(280 - (loaded ? 17 : 13));
    }
  });

  it('N05-6: applies per-bank prop nose X offsets (±2 px) and keeps twin jet nozzles symmetric across banks', () => {
    for (const weapon of ['wpn_flamer', 'wpn_flame'] as const) {
      const rig = v8PlaneRig(weapon)!;
      expect('noseX' in rig).toBe(true);
      if ('noseX' in rig) {
        expect(rig.noseX).toEqual({ [-2]: -2, [-1]: -1, [0]: 0, [1]: 1, [2]: 2 });
      }
      const world = makeWorld(weapon);
      const vfx = new VfxSystem(world.runSeed);
      for (const bank of [-2, -1, 0, 1, 2] as const) {
        vfx.living.bankIdx[0] = bank;
        vfx.triggerMuzzle(0, weapon);
        const flashes = appendMuzzleSamples(vfx, world, 1, [], true, () => true);
        expect(flashes[0]!.x).toBe(Math.round(world.players[0].x / FX_SCALE) + bank);
      }
    }

    for (const weapon of ['wpn_beam', 'wpn_spread', 'wpn_chakram'] as const) {
      const nozzles = V7_JET_EXHAUST[weapon]!.nozzles;
      // b0 is exact mirror around x = 0
      expect(nozzles[0][0]![0]).toBe(-nozzles[0][1]![0]);
      // bm1/bp1 and bm2/bp2 are exact mirrors
      for (const k of [1, 2] as const) {
        expect(nozzles[-k as -1 | -2][0]![0]).toBe(-nozzles[k][1]![0]);
        expect(nozzles[-k as -1 | -2][1]![0]).toBe(-nozzles[k][0]![0]);
      }
    }
  });
});
