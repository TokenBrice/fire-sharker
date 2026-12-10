/**
 * Refit v2 W5 council fixes that span several systems: Phantom Echo boss calibration (W3), no enemy fire on the tick
 * a Step-5 effect kills the unit (W6) and the slow-field segment bounding-box pre-check (W7).
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { ContentRegistry, SectorDef, WeaponId } from '@content/types';
import { WEAPON_UPGRADES, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { fxFromInt, fxSegmentHitsCircle } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { allocEnemy, segmentFieldCovers, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import {
  SHOT_BEHAVIOR,
  WEAPON_BEHAVIORS,
  overhaulBossHitScaleBps,
  type V07ShotSlotView,
  type V07WeaponTables,
} from '@sim/systems/weapons/index';
import { createV07WorldInit } from './bots/campaignBots';
import { createTestRegistry } from './helpers/testRegistry';

/** Quiet S1 (no stage events, no scroll): only the pilots and the enemies a test places exist. */
const QUIET_SECTOR: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  trackId: 'bgm_sector1',
  bossTrackId: 'bgm_boss1',
  techTier: 1,
  bossId: 'boss_s1_colossus',
  clearNoHitBonusScore: 100,
  clearXpReward: 50,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};
const QUIET: ContentRegistry = createTestRegistry({ sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR } });
const TABLES = QUIET as unknown as V07WeaponTables;
const bit = (id: WeaponUpgradeId): number => 1 << WEAPON_UPGRADES[id].bit;
/** Ranks I..`rank` of family `f`. */
const fam = (f: number, rank: number): number => ((1 << rank) - 1) << (f * 3);
const FIRE = INPUT_BIT.FIRE;
const FOCUS = INPUT_BIT.FIRE | INPUT_BIT.FOCUS;

function makeWorld(weapons: readonly [WeaponId, WeaponId | null]): WorldState {
  const init = createV07WorldInit({ seed: 7, sectorId: 'sec_1_emerald_foothills', weapons, startWeaponLevel: 6, registry: QUIET });
  const world = createWorldState({ ...init, registry: QUIET });
  world.timeline.takeoffTicksRemaining = 0;
  for (const p of world.players) p.iFrames = 100_000;
  return world;
}

function place(pl: PlayerState, xPx: number, yPx: number): void {
  pl.x = pl.prevX = fxFromInt(xPx);
  pl.y = pl.prevY = fxFromInt(yPx);
}

function foe(world: WorldState, xPx: number, yPx: number, opts: { radiusPx?: number; hpSub?: number; bossPart?: boolean } = {}): EnemySlot {
  const e = world.pools.enemies[allocEnemy(world)]!;
  e.enemyId = 'enemy_scout_fighter';
  e.layer = 'air';
  e.path = 'straight';
  e.x = e.spawnX = fxFromInt(xPx);
  e.y = e.spawnY = fxFromInt(yPx);
  e.vx = 0;
  e.vy = 0;
  e.hpSub = e.maxHpSub = opts.hpSub ?? 2_000_000_000;
  e.radiusFx = fxFromInt(opts.radiusPx ?? 8);
  e.attackTimers.length = 0;
  e.bossPartId = opts.bossPart === true ? 'boss_s1_colossus_turret_fl' : null;
  e.shutterOpen = true;
  e.armorBps = 0;
  return e;
}

/* ------------------------------------------------------------------ */
/* W3 — Phantom Echo boss calibration                                  */
/* ------------------------------------------------------------------ */

/** Boss-hit calibration of every primary shot of one Lv 6 volley fired from (135, 330), by the plane or by an echo. */
function volleyScales(weaponId: WeaponId, mask: number, input: number, fromEcho: boolean): number[] {
  const world = makeWorld([weaponId, null]);
  const p = world.players[0];
  p.upgradeMask = mask;
  if (fromEcho) {
    // The plane sits 100 px right of the echo the volley leaves from.
    place(p, 235, 330);
    p.echoTicks = 1_000;
    p.echoX = fxFromInt(135);
    p.echoY = fxFromInt(330);
  } else {
    place(p, 135, 330);
  }
  const part = foe(world, 135, 200, { radiusPx: 16, bossPart: true });
  stepWorld(world, input, 0, QUIET);
  const shots = (world.pools.playerShots as V07ShotSlotView[]).filter(
    (s) => s.active && s.pilot === 0 && s.genDepth === 0 && s.shotBehavior === SHOT_BEHAVIOR.STANDARD && s.spawnedTick === world.tick - 1,
  );
  expect(shots.length).toBeGreaterThan(0);
  return shots.map((s) => overhaulBossHitScaleBps(TABLES, WEAPON_BEHAVIORS[weaponId], p, s, part, s.firedFocused));
}

describe('W3 — Phantom Echo volleys calibrate like plane volleys', () => {
  const builds: readonly [string, WeaponId, number, number][] = [
    ['Choke (focused)', 'wpn_spread', fam(0, 1), FOCUS],
    ['Slipstream (unfocused)', 'wpn_spread', fam(1, 1), FIRE],
    ['Collimator (focused)', 'wpn_beam', bit('wu_beam_rail_1'), FOCUS],
  ];
  for (const [name, weaponId, mask, input] of builds) {
    it(`${name}: an echo-fired volley 100 px off the plane scales boss hits exactly like the same volley from the plane`, () => {
      const plane = volleyScales(weaponId, mask, input, false);
      const echo = volleyScales(weaponId, mask, input, true);
      expect(echo).toEqual(plane);
    });
  }
});

/* ------------------------------------------------------------------ */
/* W6 — no fire on the Step-5 kill tick                                */
/* ------------------------------------------------------------------ */

describe('W6 — a unit killed by a Step-5 effect never fires on its death tick', () => {
  it('a scout on a Tesla Link arc with its fire timer at 1 dies on the pulse tick without loosing its aimed bullet', () => {
    const world = makeWorld(['wpn_beam', 'wpn_spread']);
    const [p, q] = world.players;
    p.upgradeMask = bit('wu_beam_arc_1');
    place(p, 135, 300);
    place(q, 60, 300);
    const scout = foe(world, 97, 300, { hpSub: 1 });
    let killTick = -1;
    for (let t = 0; t < 30 && killTick < 0; t++) {
      for (const b of world.pools.enemyBullets) b.active = false;
      // Due this tick: an alive scout fires its aimed shot every tick it reaches Step 5.
      scout.attackTimers.length = 0;
      scout.attackTimers.push(1);
      stepWorld(world, 0, 0, QUIET);
      place(p, 135, 300);
      place(q, 60, 300);
      if (!scout.active || scout.hpSub <= 0) killTick = world.tick;
      else expect(world.pools.enemyBullets.some((b) => b.active && b.sourceEnemyUid === scout.uid)).toBe(true);
    }
    expect(killTick).toBeGreaterThan(0);
    expect(world.pools.enemyBullets.some((b) => b.active && b.sourceEnemyUid === scout.uid)).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* W7 — slow-field segment pre-check is exact                          */
/* ------------------------------------------------------------------ */

describe('W7 — segment slow-field bounding-box pre-check', () => {
  it('matches the exact swept segment-circle test bit for bit over a grid of points, segments and radii', () => {
    const segments: readonly [number, number, number, number][] = [
      [0, 0, 0, 0],
      [10_000, 20_000, 10_000, 20_000],
      [5_000, 40_000, 60_000, 40_000],
      [30_000, 5_000, 30_000, 70_000],
      [2_000, 3_000, 64_000, 81_000],
      [64_000, 3_000, 2_000, 81_000],
      [-4_000, 50_000, 72_000, -6_000],
      [33_333, 44_444, 33_589, 44_190],
    ];
    const radii = [0, 1, 255, 1_024, 4_096, 12_345];
    let checked = 0;
    let inside = 0;
    for (const [x0, y0, x1, y1] of segments) {
      for (const r of radii) {
        for (let x = -8_000; x <= 80_000; x += 1_237) {
          for (let y = -8_000; y <= 90_000; y += 1_511) {
            const exact = fxSegmentHitsCircle(x0, y0, x1, y1, x, y, r);
            expect(segmentFieldCovers(x0, y0, x1, y1, x, y, r)).toBe(exact);
            checked += 1;
            if (exact) inside += 1;
          }
        }
        // Points exactly on the inflated box edge and the segment end caps.
        for (const [x, y] of [[x0 - r, y0], [x1 + r, y1], [x0, y0 - r], [x1, y1 + r], [x0 - r, y0 - r], [x1 + r, y1 + r]] as const) {
          expect(segmentFieldCovers(x0, y0, x1, y1, x, y, r)).toBe(fxSegmentHitsCircle(x0, y0, x1, y1, x, y, r));
        }
      }
    }
    expect(checked).toBeGreaterThan(100_000);
    expect(inside).toBeGreaterThan(1_000);
  });
});
