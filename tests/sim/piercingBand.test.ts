/**
 * Refit v2 W5 (C8) — boss-part piercing slugs stay inside the D-032 boss band. Breach Cannon (`wu_spread_buckshot_3`)
 * and Rail Cannon (`wu_beam_rail_3`) slugs pass through boss parts, but a slug's boss damage is one budget: its first
 * part takes the normal calibrated hit and only the overkill that part could not absorb carries into the next.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { ContentRegistry, SectorDef, WeaponId } from '@content/types';
import { WEAPON_UPGRADES, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { fxFromInt } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { allocEnemy, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState, type WorldState } from '@sim/state/world';
import type { V07ShotSlotView } from '@sim/systems/weapons/index';
import { createV07WorldInit } from './bots/campaignBots';
import { createTestRegistry } from './helpers/testRegistry';

const QUIET_SECTOR_1: SectorDef = {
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
const QUIET: ContentRegistry = createTestRegistry({ sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 } });

const bit = (id: WeaponUpgradeId): number => 1 << WEAPON_UPGRADES[id].bit;
const BREACH_CANNON = bit('wu_spread_buckshot_1') | bit('wu_spread_buckshot_2') | bit('wu_spread_buckshot_3');
const RAIL_CANNON = bit('wu_beam_rail_1') | bit('wu_beam_rail_2') | bit('wu_beam_rail_3');
const FIRE = INPUT_BIT.FIRE;
const FOCUS = INPUT_BIT.FIRE | INPUT_BIT.FOCUS;
const BIG_HP = 2_000_000_000;
const PLAYER_X = 135;
const PLAYER_Y = 346;

function makeWorld(weaponId: WeaponId, mask: number): WorldState {
  const init = createV07WorldInit({ seed: 7, sectorId: 'sec_1_emerald_foothills', weapons: [weaponId, null], startWeaponLevel: 6, registry: QUIET });
  const world = createWorldState({ ...init, registry: QUIET });
  world.timeline.takeoffTicksRemaining = 0;
  const p = world.players[0];
  p.upgradeMask = mask;
  p.x = p.prevX = fxFromInt(PLAYER_X);
  p.y = p.prevY = fxFromInt(PLAYER_Y);
  p.iFrames = 100_000;
  return world;
}

/** A pinned 20 px boss hardpoint (no live boss: never a core, shutter open). */
function bossPart(world: WorldState, yPx: number, hpSub = BIG_HP): EnemySlot {
  const e = world.pools.enemies[allocEnemy(world)]!;
  e.enemyId = 'enemy_scout_fighter';
  e.layer = 'air';
  e.path = 'straight';
  e.x = e.spawnX = fxFromInt(PLAYER_X);
  e.y = e.spawnY = fxFromInt(yPx);
  e.vx = 0;
  e.vy = 0;
  e.hpSub = e.maxHpSub = hpSub;
  e.radiusFx = fxFromInt(20);
  e.attackTimers.length = 0;
  e.shutterOpen = true;
  e.armorBps = 0;
  e.bossPartId = 'boss_s1_colossus_turret_fl';
  return e;
}

/** Re-pins the column and the plane; part `i` gets `hps[i]` HP back (a breakable part is refilled every tick). */
function repin(world: WorldState, parts: readonly EnemySlot[], hps: readonly number[]): void {
  parts.forEach((e, i) => {
    e.active = true;
    e.x = e.spawnX;
    e.y = e.spawnY;
    e.vx = 0;
    e.vy = 0;
    e.hpSub = hps[i]!;
  });
  const p = world.players[0];
  p.x = p.prevX = fxFromInt(PLAYER_X);
  p.y = p.prevY = fxFromInt(PLAYER_Y);
}

/**
 * Boss damage each part of a column of `parts` boss parts `gapPx` apart takes over 300 measured ticks of held fire.
 * With `breakHp > 0` every part but the last is refilled to `breakHp` each tick, so a slug breaks it and carries its
 * overkill on; a part's take is clamped at the HP it had (overkill counts once, on the part it reaches).
 */
function columnPartDamage(weaponId: WeaponId, mask: number, distPx: number, parts: number, focused: boolean, breakHp = 0, gapPx = 30): number[] {
  const world = makeWorld(weaponId, mask);
  const column: EnemySlot[] = [];
  for (let i = 0; i < parts; i++) column.push(bossPart(world, PLAYER_Y - distPx - i * gapPx));
  const hps = column.map((_, i) => (breakHp > 0 && i < parts - 1 ? breakHp : BIG_HP));
  repin(world, column, hps);
  const dealt = column.map(() => 0);
  for (let t = 0; t < 360; t++) {
    const before = column.map((e) => e.hpSub);
    stepWorld(world, focused ? FOCUS : FIRE, 0, QUIET);
    if (t >= 60) column.forEach((e, i) => (dealt[i]! += before[i]! - Math.max(0, e.hpSub)));
    repin(world, column, hps);
  }
  return dealt;
}

const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

describe('piercing slugs vs stacked boss parts (D-032)', () => {
  const CARDS: readonly [string, WeaponId, number][] = [
    ['Breach Cannon', 'wpn_spread', BREACH_CANNON],
    ['Rail Cannon', 'wpn_beam', RAIL_CANNON],
  ];

  it.each(CARDS)('%s: total boss damage on an unbroken stacked column stays inside the 1.60× band (D-076)', (label, weaponId, mask) => {
    for (const focused of [false, true]) {
      for (const dist of [60, 140]) {
        for (const parts of [1, 2, 3]) {
          const bare = sum(columnPartDamage(weaponId, 0, dist, parts, focused));
          const ratio = sum(columnPartDamage(weaponId, mask, dist, parts, focused)) / bare;
          const tag = `${label} ${parts} part(s) @${dist}px ${focused ? 'FOCUS' : 'free'} ratio ${ratio.toFixed(3)}`;
          expect(ratio, tag).toBeGreaterThanOrEqual(0.85);
          expect(ratio, tag).toBeLessThanOrEqual(1.6);
        }
      }
    }
  }, 120_000);

  // Focused within its trigger range every volley is the slug (Breach: 96 px), so breakable parts pass overkill back.
  const SLUG_CELLS: readonly [string, WeaponId, number, readonly number[]][] = [
    ['Breach Cannon', 'wpn_spread', BREACH_CANNON, [60]],
    ['Rail Cannon', 'wpn_beam', RAIL_CANNON, [60, 140]],
  ];

  it.each(SLUG_CELLS)('%s: breakable front parts — every part takes carried damage, each inside the band, one budget per slug', (label, weaponId, mask, dists) => {
    for (const dist of dists) {
      const lone = columnPartDamage(weaponId, mask, dist, 1, true)[0]!;
      for (const breakHp of [1_500, 3_000]) {
        for (const parts of [2, 3]) {
          const card = columnPartDamage(weaponId, mask, dist, parts, true, breakHp);
          const tag = `${label} ${parts} parts @${dist}px break ${breakHp}: [${card.join(', ')}]`;
          card.forEach((dmg, i) => {
            // Not vacuous: the overkill really reaches every part behind a broken one.
            expect(dmg, `${tag} part ${i} takes damage`).toBeGreaterThan(0);
            // Each part: at most 1.60× of what the bare plane deals to that part alone at its distance.
            const bareAlone = columnPartDamage(weaponId, 0, dist + i * 30, 1, true)[0]!;
            expect(dmg / bareAlone, `${tag} part ${i} vs bare alone`).toBeLessThanOrEqual(1.6);
          });
          // One budget per slug: the whole column never takes more than the slug deals to a lone unbroken part.
          expect(sum(card), `${tag} column vs lone part ${lone}`).toBeLessThanOrEqual(lone);
        }
      }
    }
  }, 120_000);

  it('Breach Cannon: only the overkill a broken part could not absorb carries into the part behind it', () => {
    /** Fires one fused volley, then lets the lone slug fly out (it fizzles at 120 px, so the back part sits 106 px ahead); returns the HP each part lost. */
    const oneSlug = (frontHp: number, withBack: boolean): { front: number; back: number } => {
      const world = makeWorld('wpn_spread', BREACH_CANNON);
      const front = bossPart(world, 270, frontHp);
      const back = withBack ? bossPart(world, 240) : null;
      stepWorld(world, FOCUS, 0, QUIET);
      const slugs = (world.pools.playerShots as V07ShotSlotView[]).filter((s) => s.active && s.bossPartPierce > 0);
      expect(slugs).toHaveLength(1);
      for (let t = 0; t < 60; t++) {
        stepWorld(world, 0, 0, QUIET);
        for (const e of back === null ? [front] : [front, back]) {
          e.x = e.spawnX;
          e.y = e.spawnY;
        }
      }
      return { front: frontHp - front.hpSub, back: back === null ? 0 : BIG_HP - back.hpSub };
    };
    const single = oneSlug(BIG_HP, false).front;
    expect(single).toBeGreaterThan(0);
    // An unbroken front part absorbs the whole slug: nothing reaches the part behind it.
    expect(oneSlug(BIG_HP, true)).toEqual({ front: single, back: 0 });
    // A front part with half the slug's damage left breaks; the back part takes exactly the overkill.
    const half = single >> 1;
    const broken = oneSlug(half, true);
    expect(broken.front).toBe(single);
    expect(broken.back).toBe(single - half);
  });
});
