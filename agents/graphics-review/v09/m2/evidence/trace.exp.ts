// v09 m2: per-tick trace of the first two bare-tier Volt Wasp missiles against a pinned dummy (GAP px ahead, DX px
// right). Prints age, position, heading, speed and lock so the speed bleed is visible. Env: GAP, DX, LEVEL, MASK, EXP_OUT.
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { CONTENT_REGISTRY, CX, INPUT_BIT, PX, benchWorld, clearField, spawnDummy, step } from '@exp/lib';

it('trace', () => {
  const reg: any = CONTENT_REGISTRY;
  const gap = Number(process.env.GAP ?? 120), dx = Number(process.env.DX ?? 0);
  const world = benchWorld(reg, 'wpn_seeker', Number(process.env.LEVEL ?? 1), Number(process.env.MASK ?? 0));
  const p = world.players[0];
  const tgt = spawnDummy(world, reg, 'enemy_scout_fighter');
  tgt.hpSub = tgt.maxHpSub = 1_000_000_000;
  const lines: string[] = [`gap=${gap} dx=${dx} target r=${tgt.radiusFx / PX}px at (${(CX + dx * PX) / PX}, ${(p.y - gap * PX) / PX})`];
  const watch = new Set<number>();
  for (let t = 0; t < 120; t++) {
    tgt.x = CX + dx * PX; tgt.y = p.y - gap * PX; tgt.vx = 0; tgt.vy = 0;
    if ('leadInTicks' in tgt) tgt.leadInTicks = 0;
    p.iFrames = 9;
    const hp0 = tgt.hpSub;
    step(world, t < 1 ? INPUT_BIT.FIRE : 0, reg);
    clearField(world, tgt);
    for (const s of world.pools.playerShots) {
      if (!s.active && !watch.has(s.uid)) continue;
      if (s.turnRateAng <= 0) continue;
      if (watch.size < 2) watch.add(s.uid);
      if (!watch.has(s.uid)) continue;
      lines.push(`t=${t} uid=${s.uid} active=${s.active} age=${s.ageTicks} x=${(s.x / PX).toFixed(1)} y=${(s.y / PX).toFixed(1)} ang=${s.angleAng} v=(${s.vx},${s.vy}) |v|=${(Math.hypot(s.vx, s.vy) / PX).toFixed(2)}px/t lock=${s.homingTargetUid} hits=${s.hitUids.length} dmg=${hp0 - tgt.hpSub}`);
      if (!s.active) watch.delete(s.uid);
    }
  }
  writeFileSync(process.env.EXP_OUT!, lines.join('\n') + '\n');
});
