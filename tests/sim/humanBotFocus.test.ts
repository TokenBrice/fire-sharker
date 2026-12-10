/**
 * Overhauls v3 W8d (owner decision 2026-12-10) — the human bot holds FOCUS in boss fights when its build owns a
 * FOCUS-family Overhaul card (family index 0), and a focusing pilot aims first at the hardpoints that keep a core
 * armored (the fused focused volley has no flank spill onto neighbouring parts).
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { WeaponId } from '@content/types';
import { stepWorld } from '@sim/step';
import type { EnemySlot } from '@sim/state/pools';
import { INPUT_BIT } from '@sim/state/world';
import { isBossCoreUid, snapshotBossArmorAtTickStart, spawnBoss } from '@sim/systems/boss';
import { FAMILY_FLIGHT, FAMILY_FOCUS, upgradeBit } from '@sim/systems/weapons/behavior';
import { createCampaignWorld } from './bots/campaignBots';
import { HUMAN_BOT_PRESETS, HumanBotController, focusedVolleyReaches, holdsFocusInBoss } from './bots/humanBots';

const PX = 256;

/** S1 world with the C3 battleship parked on screen: no bullets, no stage enemies, pilot Alive at 272 px. */
function battleshipWorld(p1WeaponId: WeaponId = 'wpn_flamer') {
  const world = createCampaignWorld({ style: 'mastered', seed: 7, startSectorId: 'sec_1_emerald_foothills', p1WeaponId, startWeaponLevel: 5 } as never);
  world.timeline.takeoffTicksRemaining = 0;
  for (const e of world.pools.enemies) e.active = false;
  spawnBoss(world, 'boss_c3_battleship', CONTENT_REGISTRY);
  for (let t = 0; t < 240; t++) stepWorld(world, 0, 0, CONTENT_REGISTRY);
  for (const e of world.pools.enemies) if (e.bossPartId === null) e.active = false;
  for (const b of world.pools.enemyBullets) b.active = false;
  for (const k of world.pools.pickups) k.active = false;
  snapshotBossArmorAtTickStart(world);
  const p = world.players[0];
  p.status = 'Alive';
  p.y = 272 * PX;
  return world;
}

function part(world: ReturnType<typeof battleshipWorld>, suffix: string): EnemySlot {
  const e = world.pools.enemies.find((x) => x.active && x.bossPartId === `boss_c3_battleship_${suffix}`);
  if (e === undefined) throw new Error(`missing part ${suffix}`);
  return e;
}

type BotPrivate = {
  lockedTargetUid: number;
  lockRemainingTicks: number;
  retargetWaitTicks: number;
  selectBossTarget(w: unknown, p: unknown, focused: boolean): EnemySlot | null;
};

describe('W8d human bot — FOCUS in boss fights', () => {
  it('holds FOCUS while lined up on a boss part only when the build owns a FOCUS-family card', () => {
    const cases = [
      { label: 'Dragon Core (FOCUS I)', mask: 1 << upgradeBit(FAMILY_FOCUS, 1), focus: true },
      { label: 'Hydra Steering (FLIGHT I)', mask: 1 << upgradeBit(FAMILY_FLIGHT, 1), focus: false },
      { label: 'no Overhaul', mask: 0, focus: false },
    ];
    for (const c of cases) {
      const world = battleshipWorld();
      const p = world.players[0];
      p.upgradeMask = c.mask;
      const flak = part(world, 'flak_fl');
      p.x = flak.x;
      expect(holdsFocusInBoss(world, p), c.label).toBe(c.focus);
      const bot = new HumanBotController(HUMAN_BOT_PRESETS.average, 1);
      const priv = bot as unknown as BotPrivate;
      priv.lockedTargetUid = flak.uid;
      priv.lockRemainingTicks = 60;
      priv.retargetWaitTicks = 0;
      for (let t = 0; t < 4; t++) {
        const input = bot.nextInput(world, 0, CONTENT_REGISTRY);
        expect((input & INPUT_BIT.FOCUS) !== 0, `${c.label} tick ${t}`).toBe(c.focus);
      }
    }
  });

  it('holds FOCUS only where the focused volley reaches the part (Buckshot fizzles past 120 px)', () => {
    const world = battleshipWorld('wpn_spread');
    const p = world.players[0];
    p.upgradeMask = 1 << upgradeBit(FAMILY_FOCUS, 1);
    const flak = part(world, 'flak_rl'); // stern pod
    p.x = flak.x;
    expect(p.y - flak.y, 'the bot fights from far below the battleship').toBeGreaterThan(120 * PX);
    expect(focusedVolleyReaches(p, flak, CONTENT_REGISTRY), 'Choke out of reach').toBe(false);
    const bot = new HumanBotController(HUMAN_BOT_PRESETS.average, 1);
    const priv = bot as unknown as BotPrivate;
    priv.lockedTargetUid = flak.uid;
    priv.lockRemainingTicks = 60;
    priv.retargetWaitTicks = 0;
    expect(bot.nextInput(world, 0, CONTENT_REGISTRY) & INPUT_BIT.FOCUS, 'no FOCUS out of reach').toBe(0);
    p.y = flak.y + 48 * PX;
    expect(focusedVolleyReaches(p, flak, CONTENT_REGISTRY), 'Choke point-blank').toBe(true);
    const flamer = battleshipWorld();
    const q = flamer.players[0];
    q.upgradeMask = 1 << upgradeBit(FAMILY_FOCUS, 1);
    const flamerFlak = part(flamer, 'flak_fl');
    q.x = flamerFlak.x;
    expect(focusedVolleyReaches(q, flamerFlak, CONTENT_REGISTRY), 'Dragon Core reaches from 272 px').toBe(true);
  });

  it('never holds FOCUS outside a live boss fight', () => {
    const world = battleshipWorld();
    const p = world.players[0];
    p.upgradeMask = 1 << upgradeBit(FAMILY_FOCUS, 1);
    world.boss.defeated = true;
    expect(holdsFocusInBoss(world, p)).toBe(false);
    const bot = new HumanBotController(HUMAN_BOT_PRESETS.average, 1);
    for (let t = 0; t < 4; t++) expect(bot.nextInput(world, 0, CONTENT_REGISTRY) & INPUT_BIT.FOCUS).toBe(0);
  });

  it('a focusing pilot under the C3 stern hatch targets a core-guarding flak pod; unfocused it keeps the hatch', () => {
    const world = battleshipWorld();
    const p = world.players[0];
    const hatch = part(world, 'hatch');
    p.x = hatch.x;
    const core = world.pools.enemies.find((e) => e.active && e.bossPartId !== null && isBossCoreUid(world.boss, e.uid))!;
    expect(core.coreArmoredAtTickStart, 'the flak pods keep the core armored').toBe(true);
    const bot = new HumanBotController(HUMAN_BOT_PRESETS.average, 1) as unknown as BotPrivate;
    expect(bot.selectBossTarget(world, p, false)?.uid, 'unfocused: nearest hardpoint').toBe(hatch.uid);
    const focusedPick = bot.selectBossTarget(world, p, true);
    expect(focusedPick?.bossPartId ?? '', 'focused: a core-guarding flak pod').toMatch(/_flak_/);
  });
});
