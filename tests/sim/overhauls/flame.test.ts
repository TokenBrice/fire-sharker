/**
 * Refit v2 Wave 2 — HG-9 Torch Bulwark (`wpn_flame`) Overhauls (docs/plans/refit-v2.md §6), driven through the real
 * `stepWorld` on a quiet Core S1 (no stage events):
 *
 *   LANCE     Jet Lance (focused cone / reach / pierce; unfocused = bare) · Pressure Build ramp + reset · Sunspear.
 *   NAPALM    Scorched Earth patches JAM ground (never air, never a boss core) · Slag Anchors on standing still ·
 *             Firewall links (slow field, air ignition).
 *   BACKDRAFT Ordnance Cutter · Return to Sender (reflect + mine air burst) · Thermal Aegis Ring partner midpoint.
 *   Boss band in both FOCUS states, `bossVolleyExpectation` focus rules, two-run determinism.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { getWeaponTier, type ContentRegistry, type SectorDef, type WeaponId, type WeaponLevel } from '@content/types';
import { UPGRADE_MASK_ALL, WEAPON_UPGRADES, isLegalUpgradeMask } from '@content/weaponUpgrades';
import { BPS_ONE, FX_SCALE, PLAYFIELD_H_FX } from '@sim/constants';
import { fxFromInt } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import {
  allocBossEnemy,
  allocEnemy,
  allocEnemyBullet,
  enemyJammedAt,
  type EnemyBulletSlot,
  type EnemySlot,
  type PlayerShotSlot,
} from '@sim/state/pools';
import { INPUT_BIT, computeStateHash, createWorldState, type WorldState } from '@sim/state/world';
import { ANCHOR_STATE, ORBIT_CENTER, SHOT_BEHAVIOR, WEAPON_BEHAVIORS, type V07WeaponTables } from '@sim/systems/weapons/index';
import { createV07WorldInit } from '../bots/campaignBots';
import { createTestRegistry } from '../helpers/testRegistry';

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
const TABLES: V07WeaponTables = QUIET;

/** Cumulative family ranks I..`rank` of family `fi` (0 LANCE, 1 NAPALM, 2 BACKDRAFT). */
const fam = (fi: number, rank: number): number => ((1 << rank) - 1) << (fi * 3);
const LANCE = 0;
const NAPALM = 1;
const BACKDRAFT = 2;
const PX = FX_SCALE;
const PLAYER_X_PX = 135;
const PLAYER_Y_PX = 346;
const FIRE = INPUT_BIT.FIRE;
const FOCUS = INPUT_BIT.FIRE | INPUT_BIT.FOCUS;

function makeWorld(mask: number, level: WeaponLevel = 6, partner: WeaponId | null = null, partnerMask = 0): WorldState {
  const init = createV07WorldInit({ seed: 7, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_flame', partner], startWeaponLevel: level, registry: QUIET });
  const world = createWorldState({ ...init, registry: QUIET });
  world.timeline.takeoffTicksRemaining = 0;
  const p = world.players[0];
  p.upgradeMask = mask;
  p.x = p.prevX = fxFromInt(PLAYER_X_PX);
  p.y = p.prevY = fxFromInt(PLAYER_Y_PX);
  if (partner !== null) world.players[1].upgradeMask = partnerMask;
  return world;
}

function step(world: WorldState, p1: number, p2 = 0, n = 1): void {
  for (let i = 0; i < n; i++) stepWorld(world, p1, p2, QUIET);
}

function spawnEnemy(world: WorldState, xPx: number, yPx: number, layer: 'air' | 'ground', hpSub = 2_000_000, radiusPx = 4): EnemySlot {
  const e = world.pools.enemies[allocEnemy(world)]! as EnemySlot;
  e.enemyId = layer === 'air' ? 'enemy_scout_fighter' : 'enemy_aa_turret';
  e.layer = layer;
  e.path = 'straight';
  e.x = e.spawnX = fxFromInt(xPx);
  e.y = e.spawnY = fxFromInt(yPx);
  e.vx = 0;
  e.vy = 0;
  e.hpSub = e.maxHpSub = hpSub;
  e.radiusFx = fxFromInt(radiusPx);
  e.attackTimers.length = 0;
  e.armorBps = 0;
  e.shutterOpen = true;
  return e;
}

function pin(e: EnemySlot, xPx: number, yPx: number): void {
  e.x = fxFromInt(xPx);
  e.y = fxFromInt(yPx);
  e.vx = 0;
  e.vy = 0;
}

function spawnOrdnance(world: WorldState, xPx: number, yPx: number, kind: 'missile' | 'mine' | 'heavy_rocket' | 'none', sourceUid = -1): EnemyBulletSlot {
  const b = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  b.x = fxFromInt(xPx);
  b.y = fxFromInt(yPx);
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = 1_536;
  b.maxAgeTicks = 10_000;
  b.ordnanceKind = kind;
  b.sourceEnemyUid = sourceUid;
  if (kind !== 'none') b.hpSub = b.maxHpSub = 3_000;
  return b;
}

function liveShots(world: WorldState, pilot: 0 | 1 = 0): PlayerShotSlot[] {
  return world.pools.playerShots.filter((s) => s.active && s.pilot === pilot);
}

/** Fires one volley at the given input after a cooldown reset; returns its primaries. */
function volleyAt(world: WorldState, input: number): PlayerShotSlot[] {
  world.players[0].fireCooldownTicks = 0;
  const tick = world.tick;
  step(world, input);
  return liveShots(world).filter((s) => s.spawnedTick === tick && s.genDepth === 0 && s.shotBehavior === SHOT_BEHAVIOR.STANDARD);
}

function reachOf(s: PlayerShotSlot): number {
  return s.hardRangeCapFx > 0 ? Math.min(s.rangeFx, s.hardRangeCapFx) : s.rangeFx;
}

function napalmPatches(world: WorldState, pilot: 0 | 1 = 0) {
  return world.pools.hazards.filter((h) => h.active && h.kind === 'napalm' && h.pilot === pilot);
}

function plantedAnchors(world: WorldState, pilot: 0 | 1 = 0) {
  return liveShots(world, pilot).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ANCHOR && s.anchorState === ANCHOR_STATE.PLANTED);
}

function orbiters(world: WorldState, pilot: 0 | 1 = 0) {
  return liveShots(world, pilot).filter((s) => s.shotBehavior === SHOT_BEHAVIOR.ORBIT);
}

function tierTotal(level: WeaponLevel): number {
  let total = 0;
  for (const em of getWeaponTier(QUIET.weapons.wpn_flame, level).emitters) total += em.damageSub * em.count;
  return total;
}

/* ------------------------------------------------------------------ */
/* LANCE (FOCUS)                                                       */
/* ------------------------------------------------------------------ */

describe('wpn_flame LANCE — Jet Lance / Pressure Build / Sunspear', () => {
  const sig = (shots: PlayerShotSlot[]) => shots.map((s) => [s.x, s.vx, s.vy, s.damageSub, s.pierceRemaining, s.maxAgeTicks, s.rangeFx, s.hardRangeCapFx].join(',')).sort();

  it('Jet Lance: unfocused fire is the bare volley; focused fire narrows the cone 50%, adds 40% reach and +1 pierce', () => {
    const bare = volleyAt(makeWorld(0), FIRE);
    expect(sig(volleyAt(makeWorld(fam(LANCE, 1)), FIRE))).toEqual(sig(bare));
    const bareFocused = volleyAt(makeWorld(0), FOCUS);
    expect(sig(bareFocused)).toEqual(sig(bare));

    const jet = volleyAt(makeWorld(fam(LANCE, 1)), FOCUS);
    expect(jet).toHaveLength(bare.length);
    const width = (shots: PlayerShotSlot[]) => Math.max(...shots.map((s) => Math.abs(s.vx)));
    expect(width(jet)).toBeLessThan(width(bare) * 0.6);
    expect(width(jet)).toBeGreaterThan(width(bare) * 0.4);
    const cap = bare[0]!.hardRangeCapFx;
    for (const s of jet) {
      expect(s.hardRangeCapFx).toBe(Math.trunc((cap * 14_000) / BPS_ONE));
      expect(s.pierceRemaining).toBe(bare[0]!.pierceRemaining + 1);
      expect(s.maxAgeTicks * 2_048).toBeGreaterThanOrEqual(s.hardRangeCapFx - 2_048);
    }
  });

  it('Pressure Build: each 60 t of unbroken Focus adds +50 px reach and +1 pierce (2 steps max); releasing resets', () => {
    const world = makeWorld(fam(LANCE, 2));
    const first = volleyAt(world, FOCUS);
    const baseReach = reachOf(first[0]!);
    const basePierce = first[0]!.pierceRemaining;
    step(world, FOCUS, 0, 59);
    const step1 = volleyAt(world, FOCUS);
    expect(world.players[0].focusHeldTicks).toBe(61);
    expect(reachOf(step1[0]!)).toBe(baseReach + 50 * PX);
    expect(step1[0]!.pierceRemaining).toBe(basePierce + 1);
    step(world, FOCUS, 0, 120);
    const step2 = volleyAt(world, FOCUS);
    expect(reachOf(step2[0]!)).toBe(baseReach + 100 * PX);
    expect(step2[0]!.pierceRemaining).toBe(basePierce + 2);
    step(world, FIRE);
    const again = volleyAt(world, FOCUS);
    expect(reachOf(again[0]!)).toBe(baseReach);
    expect(again[0]!.pierceRemaining).toBe(basePierce);
  });

  it('Sunspear: after 60 t of Focus the center jet flies full-screen with 99+ pierce and Lv 4+ trades the outer pair', () => {
    const world = makeWorld(fam(LANCE, 3));
    const early = volleyAt(world, FOCUS);
    expect(early.every((s) => s.hardRangeCapFx > 0)).toBe(true);
    step(world, FOCUS, 0, 60);
    const spear = volleyAt(world, FOCUS);
    expect(spear).toHaveLength(early.length - 2);
    const core = spear.filter((s) => s.hardRangeCapFx === 0);
    expect(core).toHaveLength(1);
    expect(core[0]!.rangeFx).toBe(PLAYFIELD_H_FX);
    expect(core[0]!.pierceRemaining).toBeGreaterThanOrEqual(99);
    expect(core[0]!.pierceRemaining).toBeGreaterThan(Math.max(...spear.filter((s) => s.hardRangeCapFx > 0).map((s) => s.pierceRemaining)) + 90);
    // Unfocused, the Capstone owner fires the bare tier again.
    expect(volleyAt(world, FIRE)).toHaveLength(early.length);

    // Lv 3 keeps every nozzle.
    const lv3 = makeWorld(fam(LANCE, 3), 3);
    step(lv3, FOCUS, 0, 61);
    const lv3Spear = volleyAt(lv3, FOCUS);
    expect(lv3Spear).toHaveLength(5);
    expect(lv3Spear.filter((s) => s.hardRangeCapFx === 0)).toHaveLength(1);
  });

  it('Sunspear reaches a target past the capped (Pressure-extended) Lv 1 jet', () => {
    const hitAfter = (mask: number): boolean => {
      const world = makeWorld(mask, 1);
      const far = spawnEnemy(world, PLAYER_X_PX, 20, 'air');
      for (let t = 0; t < 110; t++) {
        step(world, FOCUS);
        pin(far, PLAYER_X_PX, 20);
      }
      return far.hpSub < far.maxHpSub;
    };
    expect(hitAfter(fam(LANCE, 3))).toBe(true);
    expect(hitAfter(fam(LANCE, 2))).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* NAPALM (FLIGHT)                                                     */
/* ------------------------------------------------------------------ */

describe('wpn_flame NAPALM — Scorched Earth / Slag Anchors / Firewall', () => {
  it('Scorched Earth: flames leave 180 t burning-ground patches that JAM ground units inside, never air', () => {
    const world = makeWorld(fam(NAPALM, 1));
    const cap = getWeaponTier(QUIET.weapons.wpn_flame, 6).hardRangeCapFx!;
    step(world, FIRE);
    const p = world.players[0];
    const tipYPx = (p.y - cap) / PX;
    const patches = napalmPatches(world);
    expect(patches).toHaveLength(1);
    expect(patches[0]!.x).toBe(p.x);
    expect(patches[0]!.y).toBe(p.y - cap);
    expect(patches[0]!.maxTicks).toBe(180);
    const ground = spawnEnemy(world, PLAYER_X_PX, tipYPx, 'ground');
    const air = spawnEnemy(world, PLAYER_X_PX + 2, tipYPx, 'air');
    step(world, 0);
    expect(enemyJammedAt(ground, world.tick)).toBe(true);
    expect(ground.jamScaleBps).toBe(0);
    expect(enemyJammedAt(air, world.tick)).toBe(false);
    expect(ground.burnTicks).toBeGreaterThan(0);
    // Patches drop every 20 t while firing and expire after 180 t (cap 8 per pilot).
    step(world, FIRE, 0, 200);
    expect(napalmPatches(world).length).toBeGreaterThan(0);
    expect(napalmPatches(world).length).toBeLessThanOrEqual(8);
    // In-flight plumes may still refresh a patch on the turret; then nothing new burns for 180 t.
    step(world, 0, 0, 40 + 181);
    expect(napalmPatches(world)).toHaveLength(0);
    // Without the card the plain Torch leaves nothing.
    const plain = makeWorld(fam(LANCE, 1));
    step(plain, FIRE, 0, 30);
    expect(napalmPatches(plain)).toHaveLength(0);
  });

  it('Scorched Earth: a flame striking a ground unit sets the ground under it alight; a boss core never jams', () => {
    const world = makeWorld(fam(NAPALM, 1));
    const ground = spawnEnemy(world, PLAYER_X_PX, PLAYER_Y_PX - 60, 'ground');
    step(world, FIRE, 0, 12);
    expect(napalmPatches(world).some((h) => h.x === ground.x && h.y === ground.y)).toBe(true);
    expect(enemyJammedAt(ground, world.tick)).toBe(true);

    const coreWorld = makeWorld(fam(NAPALM, 1));
    const core = coreWorld.pools.enemies[allocBossEnemy(coreWorld)]! as EnemySlot;
    core.bossPartId = 'boss_s1_colossus_core';
    core.layer = 'ground';
    core.x = fxFromInt(PLAYER_X_PX);
    core.y = fxFromInt(PLAYER_Y_PX - 260);
    core.hpSub = core.maxHpSub = 2_000_000_000;
    core.radiusFx = fxFromInt(20);
    core.shutterOpen = true;
    coreWorld.boss.coreUid = core.uid;
    step(coreWorld, FIRE, 0, 30);
    expect(enemyJammedAt(core, coreWorld.tick)).toBe(false);
  });

  it('Slag Anchors: 30 t standing still plants one anchor at the flame tip (refreshed while still); moving does not', () => {
    const world = makeWorld(fam(NAPALM, 2));
    step(world, FIRE, 0, 28);
    expect(plantedAnchors(world)).toHaveLength(0);
    step(world, FIRE, 0, 10);
    const anchors = plantedAnchors(world);
    expect(anchors).toHaveLength(1);
    const cap = getWeaponTier(QUIET.weapons.wpn_flame, 6).hardRangeCapFx!;
    expect(anchors[0]!.x).toBe(world.players[0].x);
    expect(anchors[0]!.y).toBe(world.players[0].y - cap);
    expect(anchors[0]!.isShrapnel).toBe(true);
    // Staying put keeps one anchor (merge-refresh); a ground unit inside stays jammed.
    const ground = spawnEnemy(world, PLAYER_X_PX + 10, (world.players[0].y - cap) / PX, 'ground');
    step(world, FIRE, 0, 120);
    expect(plantedAnchors(world)).toHaveLength(1);
    expect(enemyJammedAt(ground, world.tick)).toBe(true);
    // Strafing never plants.
    const mover = makeWorld(fam(NAPALM, 2));
    for (let t = 0; t < 90; t++) step(mover, FIRE | ((t >> 3) & 1 ? INPUT_BIT.LEFT : INPUT_BIT.RIGHT));
    expect(plantedAnchors(mover)).toHaveLength(0);
  });

  it('Slag Anchors: stop-and-go plants a chain capped at 4 anchors', () => {
    const world = makeWorld(fam(NAPALM, 2));
    for (let k = 0; k < 6; k++) {
      step(world, FIRE, 0, 40);
      step(world, FIRE | INPUT_BIT.LEFT, 0, 8);
    }
    expect(plantedAnchors(world)).toHaveLength(4);
  });

  it('Firewall: consecutive anchors link into slow-field segments that ignite crossing air', () => {
    const world = makeWorld(fam(NAPALM, 3));
    step(world, FIRE, 0, 40);
    step(world, FIRE | INPUT_BIT.RIGHT, 0, 12);
    step(world, FIRE, 0, 40);
    const anchors = plantedAnchors(world).sort((a, b) => a.spawnedTick - b.spawnedTick);
    expect(anchors).toHaveLength(2);
    const [a, b] = anchors as [PlayerShotSlot, PlayerShotSlot];
    const fields = world.slowFields.filter((f) => f.active);
    expect(fields).toHaveLength(1);
    expect([fields[0]!.kind, fields[0]!.x0, fields[0]!.y0, fields[0]!.x1, fields[0]!.y1, fields[0]!.scaleBps, fields[0]!.ownerPilot]).toEqual([
      1,
      a.x,
      a.y,
      b.x,
      b.y,
      6_500,
      0,
    ]);
    // An enemy bullet on the link moves at 65% speed; a standard bullet is never erased.
    const midX = Math.trunc((a.x + b.x) / 2);
    const bullet = spawnOrdnance(world, 0, 0, 'none');
    bullet.x = midX;
    bullet.y = a.y;
    bullet.vy = 1_000;
    const y0 = bullet.y;
    step(world, 0);
    expect(bullet.active).toBe(true);
    expect(bullet.y - y0).toBe(650);
    // Air crossing the wall ignites.
    const air = spawnEnemy(world, midX / PX, a.y / PX, 'air');
    step(world, 0);
    expect(air.burnTicks).toBeGreaterThan(0);
    // Napalm II alone never links.
    const two = makeWorld(fam(NAPALM, 2));
    step(two, FIRE, 0, 40);
    step(two, FIRE | INPUT_BIT.RIGHT, 0, 12);
    step(two, FIRE, 0, 40);
    expect(plantedAnchors(two)).toHaveLength(2);
    expect(two.slowFields.filter((f) => f.active)).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* BACKDRAFT (ROLE)                                                    */
/* ------------------------------------------------------------------ */

describe('wpn_flame BACKDRAFT — Ordnance Cutter / Return to Sender / Thermal Aegis Ring', () => {
  it('Ordnance Cutter: flames destroy a missile; the plain Torch flames pass it; standard bullets are never cut', () => {
    const world = makeWorld(fam(BACKDRAFT, 1), 1);
    const missile = spawnOrdnance(world, PLAYER_X_PX, PLAYER_Y_PX - 40, 'missile');
    const bullet = spawnOrdnance(world, PLAYER_X_PX + 1, PLAYER_Y_PX - 60, 'none');
    step(world, FIRE, 0, 20);
    expect(missile.active).toBe(false);
    expect(bullet.active).toBe(true);
    const plain = makeWorld(0, 1);
    const kept = spawnOrdnance(plain, PLAYER_X_PX, PLAYER_Y_PX - 40, 'missile');
    step(plain, FIRE, 0, 20);
    expect(kept.active).toBe(true);
    expect(liveShots(world).some((s) => s.genDepth > 0)).toBe(false);
  });

  it('Return to Sender: a touched missile flies back at its launcher as a non-boss shot', () => {
    const world = makeWorld(fam(BACKDRAFT, 2), 1);
    const launcher = spawnEnemy(world, PLAYER_X_PX + 80, PLAYER_Y_PX - 160, 'air');
    const missile = spawnOrdnance(world, PLAYER_X_PX, PLAYER_Y_PX - 40, 'missile', launcher.uid);
    let reflected: PlayerShotSlot | undefined;
    for (let t = 0; t < 20 && reflected === undefined; t++) {
      step(world, FIRE);
      pin(launcher, PLAYER_X_PX + 80, PLAYER_Y_PX - 160);
      reflected = liveShots(world).find((s) => s.genDepth === 1);
    }
    expect(missile.active).toBe(false);
    expect(reflected).toBeDefined();
    expect(reflected!.isShrapnel).toBe(true);
    expect(reflected!.damageSub).toBe(tierTotal(1) / 2);
    expect(reflected!.vx).toBeGreaterThan(0);
    expect(reflected!.vy).toBeLessThan(0);
    for (let t = 0; t < 60; t++) {
      step(world, 0);
      pin(launcher, PLAYER_X_PX + 80, PLAYER_Y_PX - 160);
    }
    expect(launcher.hpSub).toBeLessThan(launcher.maxHpSub);
  });

  it('Return to Sender: a cut mine bursts against air beside it, never ground', () => {
    const world = makeWorld(fam(BACKDRAFT, 2), 1);
    const mine = spawnOrdnance(world, PLAYER_X_PX, PLAYER_Y_PX - 40, 'mine');
    const air = spawnEnemy(world, PLAYER_X_PX - 18, PLAYER_Y_PX - 40, 'air');
    const ground = spawnEnemy(world, PLAYER_X_PX + 18, PLAYER_Y_PX - 40, 'ground');
    for (let t = 0; t < 20 && mine.active; t++) step(world, FIRE);
    expect(mine.active).toBe(false);
    expect(air.maxHpSub - air.hpSub).toBe(tierTotal(1) / 2);
    expect(ground.hpSub).toBe(ground.maxHpSub);
  });

  it('Thermal Aegis Ring: 6 cutters around the pilot; with the partner within 96 px they circle the midpoint, wider', () => {
    const world = makeWorld(fam(BACKDRAFT, 3), 6, 'wpn_spread');
    const p2 = world.players[1];
    const parkPartner = (dxPx: number) => {
      p2.x = p2.prevX = fxFromInt(PLAYER_X_PX + dxPx);
      p2.y = p2.prevY = fxFromInt(PLAYER_Y_PX);
    };
    parkPartner(150);
    step(world, FIRE, 0, 40);
    let ring = orbiters(world);
    expect(ring).toHaveLength(6);
    const p = world.players[0];
    const dist = (s: PlayerShotSlot, cx: number, cy: number) => Math.round(Math.hypot(s.x - cx, s.y - cy) / PX);
    expect(ring.every((s) => s.orbitCenterPilot === ORBIT_CENTER.OWNER)).toBe(true);
    for (const s of ring) expect(dist(s, p.x, p.y)).toBe(24);

    parkPartner(60);
    step(world, FIRE);
    ring = orbiters(world);
    expect(ring.every((s) => s.orbitCenterPilot === ORBIT_CENTER.MIDPOINT)).toBe(true);
    const mx = (p.x + p2.x) / 2;
    const my = (p.y + p2.y) / 2;
    for (const s of ring) expect(dist(s, mx, my)).toBe(24 + 30);
    // A downed partner drops the link.
    p2.status = 'DownedBeacon';
    step(world, FIRE);
    expect(orbiters(world).every((s) => s.orbitCenterPilot === ORBIT_CENTER.OWNER)).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Boss band, calibration model, determinism                           */
/* ------------------------------------------------------------------ */

/** Realized boss-part damage over 300 t of held FIRE (+ FOCUS) against a pinned 20 px turret (as `v07Balance`). */
function bossDamage(mask: number, distPx: number, focused: boolean): number {
  const world = makeWorld(mask);
  const p = world.players[0];
  const part = world.pools.enemies[allocEnemy(world)]! as EnemySlot;
  part.enemyId = 'enemy_scout_fighter';
  part.layer = 'air';
  part.path = 'straight';
  part.radiusFx = fxFromInt(20);
  part.attackTimers.length = 0;
  part.bossPartId = 'boss_s1_colossus_turret_fl';
  part.shutterOpen = true;
  part.armorBps = 0;
  let measured = 0;
  for (let t = 0; t < 360; t++) {
    part.x = fxFromInt(PLAYER_X_PX);
    part.y = fxFromInt(PLAYER_Y_PX - distPx);
    part.vx = part.vy = 0;
    part.active = true;
    part.hpSub = 2_000_000_000;
    p.x = fxFromInt(PLAYER_X_PX);
    p.y = fxFromInt(PLAYER_Y_PX);
    step(world, focused ? FOCUS : FIRE);
    if (t >= 60) measured += 2_000_000_000 - part.hpSub;
  }
  return measured;
}

describe('wpn_flame boss band and calibration model', () => {
  it('bossVolleyExpectation: unfocused (and mask 0) is the bare fan; only a focused LANCE changes it', () => {
    const geo = { cx: fxFromInt(135), cy: fxFromInt(346), tx: fxFromInt(135), ty: fxFromInt(206), tr: fxFromInt(20) };
    const handler = WEAPON_BEHAVIORS.wpn_flame;
    for (const level of [1, 2, 3, 4, 5, 6] as const) {
      const tier = getWeaponTier(QUIET.weapons.wpn_flame, level);
      const bare = handler.bossVolleyExpectation(TABLES, tier, level, 0, geo, false);
      expect(bare).toBeGreaterThan(0);
      expect(handler.bossVolleyExpectation(TABLES, tier, level, 0, geo, true)).toBe(bare);
      for (let mask = 1; mask <= UPGRADE_MASK_ALL; mask++) {
        if (!isLegalUpgradeMask(mask)) continue;
        expect(handler.bossVolleyExpectation(TABLES, tier, level, mask, geo, false)).toBe(bare);
        if ((mask & fam(LANCE, 1)) === 0) expect(handler.bossVolleyExpectation(TABLES, tier, level, mask, geo, true)).toBe(bare);
      }
      // Sunspear at Lv 4+ trades the outer pair, so its focused fan lands less than the Jet Lance fan.
      const jet = handler.bossVolleyExpectation(TABLES, tier, level, fam(LANCE, 1), geo, true);
      const spear = handler.bossVolleyExpectation(TABLES, tier, level, fam(LANCE, 3), geo, true);
      expect(jet).toBeGreaterThanOrEqual(bare);
      if (level >= 4) expect(spear).toBeLessThan(jet);
    }
  });

  it.each([
    ['Jet Lance', fam(LANCE, 1)],
    ['Sunspear + Napalm II', fam(LANCE, 3) | fam(NAPALM, 2)],
    ['Pressure + Firewall', fam(LANCE, 2) | fam(NAPALM, 3)],
    ['Aegis + Pressure', fam(BACKDRAFT, 3) | fam(LANCE, 2)],
  ])('%s realizes [1.00×, 1.35×] of the bare boss DPS in both FOCUS states', (_label, mask) => {
    for (const focused of [false, true]) {
      for (const dist of [60, 140]) {
        const ratio = bossDamage(mask, dist, focused) / bossDamage(0, dist, focused);
        expect(ratio, `focused=${focused} @${dist}px`).toBeGreaterThanOrEqual(1);
        expect(ratio, `focused=${focused} @${dist}px`).toBeLessThanOrEqual(1.35);
      }
    }
  }, 60_000);

  it('every card id resolves to the flame weapon and grammar order', () => {
    expect(WEAPON_UPGRADES.wu_flame_lance_1.familyIndex).toBe(0);
    expect(WEAPON_UPGRADES.wu_flame_napalm_1.familyIndex).toBe(1);
    expect(WEAPON_UPGRADES.wu_flame_backdraft_1.familyIndex).toBe(2);
  });
});

describe('wpn_flame determinism', () => {
  function run(): number[] {
    const world = makeWorld(fam(LANCE, 2) | fam(NAPALM, 3), 6, 'wpn_flame', fam(BACKDRAFT, 3) | fam(NAPALM, 2));
    world.players[1].x = world.players[1].prevX = fxFromInt(PLAYER_X_PX + 50);
    world.players[1].y = world.players[1].prevY = fxFromInt(PLAYER_Y_PX);
    const launcher = spawnEnemy(world, 60, 80, 'air', 500_000);
    spawnEnemy(world, 140, 120, 'ground', 500_000);
    spawnEnemy(world, 200, 90, 'air', 500_000);
    const hashes: number[] = [];
    for (let t = 0; t < 420; t++) {
      if (t % 30 === 0) spawnOrdnance(world, 120 + (t % 60), 200, t % 90 === 0 ? 'mine' : 'missile', launcher.uid);
      const phase = (t >> 5) & 3;
      const p1 = phase === 0 ? FOCUS : phase === 1 ? FIRE : phase === 2 ? FIRE | INPUT_BIT.LEFT : FIRE;
      const p2 = phase === 3 ? FIRE | INPUT_BIT.RIGHT : FIRE;
      step(world, p1, p2);
      if (t % 60 === 59) hashes.push(computeStateHash(world));
    }
    return hashes;
  }

  it('two identical runs hash identically', () => {
    const a = run();
    expect(a).toHaveLength(7);
    expect(run()).toEqual(a);
  });
});
