/**
 * v0.9 c1 — human-bot stage targeting (d1 bot-artefact fix): the `HumanBotController` never selects, and never keeps,
 * a non-boss stage target that sits level with or behind the ship (`e.y > p.y - STAGE_TARGET_MIN_AHEAD_FX`, 16 px).
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { spawnEnemyFromEvent } from '@sim/systems/timeline';
import { createCampaignWorld } from './bots/campaignBots';
import { HUMAN_BOT_PRESETS, HumanBotController, STAGE_TARGET_MIN_AHEAD_FX } from './bots/humanBots';

const PX = 256;

/** A quiet S1 world: pilot at (135, 272) px, no enemies, bullets or pickups. */
function quietWorld() {
  const world = createCampaignWorld({ style: 'mastered', seed: 7, startSectorId: 'sec_1_emerald_foothills', p1WeaponId: 'wpn_beam', startWeaponLevel: 1 } as never);
  world.timeline.takeoffTicksRemaining = 0;
  for (const e of world.pools.enemies) e.active = false;
  for (const b of world.pools.enemyBullets) b.active = false;
  for (const k of world.pools.pickups) k.active = false;
  const p = world.players[0];
  p.x = 135 * PX;
  p.y = 272 * PX;
  return world;
}

/** Spawns one light tank at (`xPx`, `yPx`), already noticed (old enough, lead-in over). */
function placeTank(world: ReturnType<typeof quietWorld>, xPx: number, yPx: number) {
  const before = new Set(world.pools.enemies.filter((e) => e.active).map((e) => e.uid));
  spawnEnemyFromEvent(world, { atTick: 0, enemyId: 'enemy_light_tank', count: 1, spacingTicks: 0, xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' } as never, 0, CONTENT_REGISTRY);
  const e = world.pools.enemies.find((x) => x.active && !before.has(x.uid))!;
  e.x = xPx * PX;
  e.y = yPx * PX;
  e.vx = 0;
  e.vy = 0;
  e.ageTicks = 600;
  e.leadInTicks = 0;
  return e;
}

describe('v0.9 c1 human bot — never targets a non-boss enemy level with or behind the ship', () => {
  it('the margin is 16 px', () => {
    expect(STAGE_TARGET_MIN_AHEAD_FX).toBe(16 * PX);
  });

  it('selectStageTarget skips enemies inside the 16 px line and picks the one ahead', () => {
    for (const preset of ['average', 'skilled'] as const) {
      const world = quietWorld();
      const p = world.players[0];
      const behind = placeTank(world, 135, 290); // below the ship, straight under it
      const level = placeTank(world, 140, 262); // 10 px above the ship: inside the line
      const bot = new HumanBotController(HUMAN_BOT_PRESETS[preset], 1) as unknown as { selectStageTarget(w: unknown, p: unknown): { uid: number } | null };
      expect(bot.selectStageTarget(world, p), `${preset}: only enemies at or below the line`).toBeNull();
      const ahead = placeTank(world, 200, 120); // far to the side, but ahead
      const pick = bot.selectStageTarget(world, p);
      expect(pick?.uid, preset).toBe(ahead.uid);
      expect([behind.uid, level.uid]).not.toContain(pick?.uid);
    }
  });

  it('drops an existing lock once its target slides past the 16 px line', () => {
    const world = quietWorld();
    const p = world.players[0];
    const tank = placeTank(world, 135, 200);
    const bot = new HumanBotController(HUMAN_BOT_PRESETS.average, 1);
    const priv = bot as unknown as { lockedTargetUid: number; lockRemainingTicks: number; retargetWaitTicks: number };
    priv.lockedTargetUid = tank.uid;
    priv.lockRemainingTicks = 60;
    priv.retargetWaitTicks = 0;
    bot.nextInput(world, 0, CONTENT_REGISTRY);
    expect(priv.lockedTargetUid, 'a target 72 px ahead stays locked').toBe(tank.uid);
    tank.y = p.y - STAGE_TARGET_MIN_AHEAD_FX + PX; // 15 px above the ship
    bot.nextInput(world, 0, CONTENT_REGISTRY);
    expect(priv.lockedTargetUid, 'the lock is released inside the line').not.toBe(tank.uid);
    for (let t = 0; t < 30; t++) {
      bot.nextInput(world, 0, CONTENT_REGISTRY);
      expect(priv.lockedTargetUid, `never re-acquired (tick ${t})`).not.toBe(tank.uid);
    }
  });
});
