import type { WorldState } from '@sim/state/world';
import type { SimEvent } from '@sim/state/events';
import { getBossVisualSpec } from './bossVisuals';
import type { PlayerShotRenderSample } from './vfx';
import { PLAYFIELD_W, PLAYFIELD_H } from './palette';

/** Route sound and steam to the moving socket without editing the shared sim
 * event. A group with several live cores has no unique source. */
export function locateArmorBreak(event: Readonly<SimEvent>, world: Readonly<WorldState>): SimEvent {
  const spec = getBossVisualSpec(world.boss.bossId);
  if (!spec || !world.boss.active) return event;
  let result: SimEvent | undefined;
  for (const core of spec.cores) {
    if (core.armorGroup !== event.value) continue;
    const live = world.pools.enemies.find(e => e.active && e.hpSub > 0 && e.bossPartId === core.corePartId);
    if (!live) continue;
    if (result) return event;
    result = { ...event, xFx: live.x, yFx: live.y };
  }
  return result ?? event;
}

/** An armored hit briefly points back to only the emplacements guarding that core.
 * Keep the cue steady through a burst and fade after release, independently per core. */
export class ArmorResponse {
  private readonly hitAt = new Map<number, number>();
  private lastTick = -1;

  reset(): void {
    this.hitAt.clear();
    this.lastTick = -1;
  }

  observe(world: Readonly<WorldState>): void {
    if (!world.boss.active || world.tick <= this.lastTick) this.reset();
    if (!world.boss.active) return;
    this.lastTick = world.tick;
    const events = world.events;
    for (let i = 0; i < events.count; i++) {
      const event = events.events[i]!;
      if (event.type === 'enemy_hit' && event.armored && world.boss.coreUids.includes(event.value)) {
        this.hitAt.set(event.value, world.tick);
      }
    }
  }

  intensity(uid: number): number {
    const hit = this.hitAt.get(uid);
    return hit === undefined ? 0 : Math.max(0, Math.min(1, (18 - (this.lastTick - hit)) / 12));
  }
}

// A local, 12 px grid keeps overlap work linear even at the two-player shot cap.
// Dim the long ribbon's additive halo and its translucent edges where the shorter
// Torch fronts cross. Preserve the solid core, boiling tips, muzzle and hit extent.
const CELL = 12;
const COLS = Math.ceil(PLAYFIELD_W / CELL);
const ROWS = Math.ceil(PLAYFIELD_H / CELL);
export class ThermalCrossings {
  private readonly mask = new Uint8Array(COLS * ROWS);

  markTorch(samples: readonly PlayerShotRenderSample[]): void {
    this.mask.fill(0);
    for (const sample of samples) {
      if (!sample.spriteId.startsWith('v8_shot_torch_')) continue;
      const col = Math.floor(sample.x / CELL);
      const row = Math.floor(sample.y / CELL);
      for (let y = Math.max(0, row - 1); y <= Math.min(ROWS - 1, row + 1); y++) {
        for (let x = Math.max(0, col - 1); x <= Math.min(COLS - 1, col + 1); x++) {
          this.mask[y * COLS + x] = 1;
        }
      }
    }
  }

  crosses(sample: PlayerShotRenderSample): boolean {
    if (!sample.spriteId.startsWith('v8_shot_flamer_') || sample.spriteId.startsWith('v8_shot_flamer_crown_')) return false;
    const col = Math.floor(sample.x / CELL);
    const row = Math.floor(sample.y / CELL);
    return col >= 0 && col < COLS && row >= 0 && row < ROWS && this.mask[row * COLS + col] === 1;
  }
}
