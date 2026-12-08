/**
 * Fire Sharker v0.6 — Native 2× Hi-Bit Classic *Fire Shark* (1990) Boss & Mini-Boss Bakery Barrel.
 *
 * Delegates each Stage 1–10 Classic boss/mini-boss to its dedicated per-boss module in `./classic/`
 * for zero-conflict parallel authoring while preserving 100% of existing public exports.
 */
import type { BakeOptions, BakedSprite2x } from './px2x';
import { collectMap } from './classic/shared';
import { CLASSIC_S1_MINIBOSS_SPRITE_IDS, bakeHeavyOliveSuperTank } from './classic/c1MiniBoss';
import { CLASSIC_C2_BOSS_SPRITE_IDS, bakeBossC2Gantry } from './classic/c2Gantry';
import { CLASSIC_C3_BOSS_SPRITE_IDS, bakeBossC3Battleship } from './classic/c3Battleship';
import { CLASSIC_C4_BOSS_SPRITE_IDS, bakeBossC4RailDome } from './classic/c4RailDome';
import { CLASSIC_C5_BOSS_SPRITE_IDS, bakeBossC5HoverTank } from './classic/c5HoverTank';
import { CLASSIC_C6_BOSS_SPRITE_IDS, bakeBossC6SuperBomber } from './classic/c6SuperBomber';
import { CLASSIC_C7_BOSS_SPRITE_IDS, bakeBossC7BomberTrio } from './classic/c7BomberTrio';
import { CLASSIC_C8_BOSS_SPRITE_IDS, bakeBossC8Carrier } from './classic/c8Carrier';
import { CLASSIC_C9_BOSS_SPRITE_IDS, bakeBossC9HovercraftTrio } from './classic/c9HovercraftTrio';
import { CLASSIC_C10_BOSS_SPRITE_IDS, bakeBossC10MegaFortress } from './classic/c10MegaFortress';

export {
  CLASSIC_S1_MINIBOSS_SPRITE_IDS,
  CLASSIC_C2_BOSS_SPRITE_IDS,
  CLASSIC_C3_BOSS_SPRITE_IDS,
  CLASSIC_C4_BOSS_SPRITE_IDS,
  CLASSIC_C5_BOSS_SPRITE_IDS,
  CLASSIC_C6_BOSS_SPRITE_IDS,
  CLASSIC_C7_BOSS_SPRITE_IDS,
  CLASSIC_C8_BOSS_SPRITE_IDS,
  CLASSIC_C9_BOSS_SPRITE_IDS,
  CLASSIC_C10_BOSS_SPRITE_IDS,
};

export const CLASSIC_BOSS_SPRITE_IDS = [
  ...CLASSIC_S1_MINIBOSS_SPRITE_IDS,
  ...CLASSIC_C2_BOSS_SPRITE_IDS,
  ...CLASSIC_C3_BOSS_SPRITE_IDS,
  ...CLASSIC_C4_BOSS_SPRITE_IDS,
  ...CLASSIC_C5_BOSS_SPRITE_IDS,
  ...CLASSIC_C6_BOSS_SPRITE_IDS,
  ...CLASSIC_C7_BOSS_SPRITE_IDS,
  ...CLASSIC_C8_BOSS_SPRITE_IDS,
  ...CLASSIC_C9_BOSS_SPRITE_IDS,
  ...CLASSIC_C10_BOSS_SPRITE_IDS,
] as const;

export type ClassicBossSpriteId = (typeof CLASSIC_BOSS_SPRITE_IDS)[number];

export function bakeClassicS1MiniBossSprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeHeavyOliveSuperTank(opts?.includeNormals !== false));
}
export function bakeClassicBossC2Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC2Gantry(opts?.includeNormals !== false));
}
export function bakeClassicBossC3Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC3Battleship(opts?.includeNormals !== false));
}
export function bakeClassicBossC4Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC4RailDome(opts?.includeNormals !== false));
}
export function bakeClassicBossC5Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC5HoverTank(opts?.includeNormals !== false));
}
export function bakeClassicBossC6Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC6SuperBomber(opts?.includeNormals !== false));
}
export function bakeClassicBossC7Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC7BomberTrio(opts?.includeNormals !== false));
}
export function bakeClassicBossC8Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC8Carrier(opts?.includeNormals !== false));
}
export function bakeClassicBossC9Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC9HovercraftTrio(opts?.includeNormals !== false));
}
export function bakeClassicBossC10Sprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  return collectMap(bakeBossC10MegaFortress(opts?.includeNormals !== false));
}

/** Bake Stage 1 Heavy Olive Super-Tank mini-boss + all 9 unique Classic *Fire Shark* bosses (C2–C10). */
export function bakeAllClassicBossSprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const sprites: BakedSprite2x[] = [
    ...bakeHeavyOliveSuperTank(includeNormals),
    ...bakeBossC2Gantry(includeNormals),
    ...bakeBossC3Battleship(includeNormals),
    ...bakeBossC4RailDome(includeNormals),
    ...bakeBossC5HoverTank(includeNormals),
    ...bakeBossC6SuperBomber(includeNormals),
    ...bakeBossC7BomberTrio(includeNormals),
    ...bakeBossC8Carrier(includeNormals),
    ...bakeBossC9HovercraftTrio(includeNormals),
    ...bakeBossC10MegaFortress(includeNormals),
  ];
  const out = new Map<string, BakedSprite2x>();
  for (const s of sprites) {
    if (opts?.onlyIds && !opts.onlyIds.has(s.id)) continue;
    if (opts?.excludeIds && opts.excludeIds.has(s.id)) continue;
    out.set(s.id, s);
  }
  return out;
}
