import { expect } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { ContentRegistry, SectorDef, WeaponId } from '@content/types';
import { fxFromInt } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { allocEnemy, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState, type WorldState } from '@sim/state/world';
import { FLAMER_BEHAVIOR } from '@sim/systems/weapons/flamer';
import { createV07WorldInit } from '../bots/campaignBots';
import { createTestRegistry } from '../helpers/testRegistry';

/** Quiet S1 (no stage events, no scroll) so only the pilots and the placed targets exist. */
const QUIET_SECTOR: SectorDef = {
  ...CONTENT_REGISTRY.sectors.sec_1_emerald_foothills,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};
export const REG: ContentRegistry = createTestRegistry({ sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR } });

const { FIRE, FOCUS, LEFT, RIGHT, BOMB } = INPUT_BIT;
/** `bit = family * 3 + rank - 1`; ranks are cumulative. */
export const fam = (family: number, rank: number): number => ((1 << rank) - 1) << (family * 3);
export const DRAGON = 0;
export const HYDRA = 1;
export const NOVA = 2;

export function makeWorld(mask: number, partner: WeaponId | null = null, partnerMask = 0, level: 1 | 6 = 6): WorldState {
  const init = createV07WorldInit({ seed: 42, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_flamer', partner], startWeaponLevel: level, registry: REG });
  const world = createWorldState({ ...init, registry: REG });
  world.timeline.takeoffTicksRemaining = 0;
  const p = world.players[0];
  p.upgradeMask = mask;
  p.x = p.prevX = fxFromInt(135);
  p.y = p.prevY = fxFromInt(300);
  p.iFrames = 100_000;
  if (partner !== null) {
    const q = world.players[1];
    q.upgradeMask = partnerMask;
    q.iFrames = 100_000;
  }
  return world;
}

export function step(world: WorldState, in0: number, in1 = 0, ticks = 1): void {
  for (let t = 0; t < ticks; t++) stepWorld(world, in0, in1, REG);
}

export function placeEnemy(world: WorldState, xPx: number, yPx: number, layer: 'air' | 'ground' = 'air', hpSub = 1_000_000, radiusPx = 6): EnemySlot {
  const e = world.pools.enemies[allocEnemy(world)]!;
  e.enemyId = 'enemy_scout_fighter';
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

export function placeBossPart(world: WorldState, xPx: number, yPx: number): EnemySlot {
  const part = placeEnemy(world, xPx, yPx, 'air', 2_000_000_000, 20);
  part.bossPartId = 'boss_s1_colossus_turret_fl';
  return part;
}

export function pin(e: EnemySlot, xPx: number, yPx: number): void {
  e.x = fxFromInt(xPx);
  e.y = fxFromInt(yPx);
  e.vx = 0;
  e.vy = 0;
}

/** Runs `measure` with every Fire Shark boss hit forced to `conditionBps` (`null` = the live hook). */
export function withCondition<T>(conditionBps: number | null, measure: () => T): T {
  if (conditionBps === null) return measure();
  const own = FLAMER_BEHAVIOR.bossConditionBps!;
  FLAMER_BEHAVIOR.bossConditionBps = () => conditionBps;
  try {
    return measure();
  } finally {
    FLAMER_BEHAVIOR.bossConditionBps = own;
  }
}


/* ------------------------------------------------------------------ */
/* W10d council cells: off-axis parts, White-Hot sweeps, motion        */
/* ------------------------------------------------------------------ */

/** Every legal mask (contiguous ranks, ≤ 5 cards, ≤ 1 Capstone), the end builds and every prefix of them. */
function legalMasks(): readonly number[] {
  const out: number[] = [];
  for (let a = 0; a <= 3; a++) {
    for (let b = 0; b <= 3; b++) {
      for (let c = 0; c <= 3; c++) {
        if (a + b + c > 5 || (a === 3 ? 1 : 0) + (b === 3 ? 1 : 0) + (c === 3 ? 1 : 0) > 1) continue;
        out.push(fam(DRAGON, a) | fam(HYDRA, b) | fam(NOVA, c));
      }
    }
  }
  return out.sort((x, y) => x - y);
}

export interface LiveCell {
  level: 1 | 6;
  aheadPx: number;
  offPx: number;
  focused: boolean;
  /** A real bomb on the first tick: White-Hot (NOVA builds) is live through the whole window. */
  bomb: boolean;
  /**
   * Held strafe (`RIGHT` / `LEFT`) at one column: the plane flies its full strafe each tick and is shifted back after it
   * (its eased velocity keeps the real delta), so Hydra's lean and Wide Wings' speed arc run at full while the part
   * geometry stays fixed. A plane that really crosses the screen ties its column to the sweep phase: over a few
   * thousand ticks that samples the lattice unevenly (±2–4% either way), which is noise, not the boss model.
   */
  strafe: 0 | typeof RIGHT | typeof LEFT;
  /**
   * Floor for this cell (default 1.00×). Lower only where the plain plane barely touches the part (≤ 1 volley in 15):
   * each card hit then carries 1/11 of a lane and the integer per-hit scale truncates ~4% of it.
   */
  minRatio?: number;
}

/**
 * Whole sweep cycles only (cd 3 × period 90 → 30 volleys = 90 ticks), so the plain plane and the card build sample the
 * same angle lattice the same number of times; the window opens after the bomb blast.
 */
const LIVE_FROM_TICK = 60;
const LIVE_TICKS = 270;

/**
 * Realized boss damage of a 20 px part `aheadPx` ahead and `offPx` right of x = 135 (live pipeline, Fire held). Every
 * Fire Shark boss hit is forced to `conditionBps` (`null` = the live hook), as in the band gate.
 */
function liveBossDamage(mask: number, cell: LiveCell, conditionBps: number | null): number {
  return withCondition(conditionBps, () => {
    const world = makeWorld(mask, null, 0, cell.level);
    const p = world.players[0];
    const px = p.x;
    const py = p.y;
    const tx = 135 + cell.offPx;
    const ty = 300 - cell.aheadPx;
    const part = placeBossPart(world, tx, ty);
    let dealt = 0;
    for (let t = 0; t < LIVE_FROM_TICK + LIVE_TICKS; t++) {
      let input = FIRE | (cell.focused ? FOCUS : 0) | cell.strafe;
      if (cell.bomb && t === 0) input |= BOMB;
      if (t === LIVE_FROM_TICK && cell.bomb && (mask & fam(NOVA, 1)) !== 0) expect(p.overhaulRegs[3]!, 'White-Hot live').toBeGreaterThan(world.tick + LIVE_TICKS);
      const before = part.hpSub;
      step(world, input);
      if (t >= LIVE_FROM_TICK) dealt += before - part.hpSub;
      pin(part, tx, ty);
      part.active = true;
      part.hpSub = 2_000_000_000;
      // Back to the column; the motion register (reg 0 = last x) shifts with it, so the next tick reads the full strafe.
      p.overhaulRegs[0] = p.overhaulRegs[0]! - (p.x - px);
      p.x = px;
      p.y = py;
    }
    return dealt;
  });
}

const cellLabel = (c: LiveCell): string =>
  `Lv${c.level} ${c.aheadPx}↑${c.offPx >= 0 ? '+' : ''}${c.offPx} ${c.focused ? 'FOCUS' : 'free'}${c.bomb ? ' bomb' : ''}${c.strafe === RIGHT ? ' strafe→' : c.strafe === LEFT ? ' strafe←' : ''}`;

/**
 * Realized floor and peak ratios (vs the plain plane under the same inputs) of every legal mask that owns `owns`, in
 * `cell`: the failures outside [`minRatio`, 1.60×] and the extremes. Focused, a Dragon Core build fuses every tendril
 * forward (an owner-kept Focus form that trades the sweep for the fused core), so focused cells skip DRAGON builds.
 */
function bandCell(cell: LiveCell, owns: (mask: number) => boolean): { fails: string[]; min: number; max: number } {
  const bare = liveBossDamage(0, cell, null);
  expect(bare, `${cellLabel(cell)}: the plain plane reaches the part`).toBeGreaterThan(0);
  const fails: string[] = [];
  let min = Infinity;
  let max = -Infinity;
  for (const mask of legalMasks()) {
    if (!owns(mask) || (cell.focused && (mask & fam(DRAGON, 1)) !== 0)) continue;
    for (const c of [0, 10_000]) {
      const ratio = liveBossDamage(mask, cell, c) / bare;
      min = Math.min(min, ratio);
      max = Math.max(max, ratio);
      if (ratio < (cell.minRatio ?? 1) || ratio > 1.6) fails.push(`${cellLabel(cell)} 0b${mask.toString(2).padStart(9, '0')} ${c === 0 ? 'floor' : 'peak'} ${ratio.toFixed(3)}`);
    }
  }
  return { fails, min, max };
}

export function expectBand(cells: readonly LiveCell[], owns: (mask: number) => boolean): void {
  const fails: string[] = [];
  for (const cell of cells) fails.push(...bandCell(cell, owns).fails);
  expect(fails).toEqual([]);
}

export const owning = (card: number) => (mask: number): boolean => (mask & card) === card;
/** Every position at Lv 1 and Lv 6, unfocused and focused, still. */
export function stillCells(positions: readonly { aheadPx: number; offPx: number }[], bomb: boolean): LiveCell[] {
  const cells: LiveCell[] = [];
  for (const pos of positions) {
    for (const level of [1, 6] as const) {
      for (const focused of [false, true]) {
        // Lv 1 70 px ahead ±90 px: the plain plane lands only its sweep's last lattice angle (1 volley in 30).
        const sparse = level === 1 && pos.aheadPx === 70 && Math.abs(pos.offPx) === 90;
        cells.push({ ...pos, level, focused, bomb, strafe: 0, ...(sparse ? { minRatio: 0.95 } : {}) });
      }
    }
  }
  return cells;
}

/** The council's off-axis parts (70–220 px ahead, 40–90 px off-axis). */
export const OFF_AXIS = [
  { aheadPx: 140, offPx: 60 },
  { aheadPx: 140, offPx: 40 },
  { aheadPx: 200, offPx: 80 },
  { aheadPx: 220, offPx: 60 },
  { aheadPx: 220, offPx: -60 },
  { aheadPx: 70, offPx: 90 },
  { aheadPx: 70, offPx: -90 },
] as const;

export const onAxis = [{ aheadPx: 60, offPx: 0 }, { aheadPx: 140, offPx: 0 }];
