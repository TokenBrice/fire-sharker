// Boss-calibration ghost check for change 1: the Wasp's overhaulBossHitScaleBps = T(mask) x E(0) / E(mask)
// computed with the shipped seeker module (current tree) against the pre-fix copy (m2 seeker.ghostfix.ts with
// SEEKER_FIX unset = the old mask-0 Chebyshev ghost). Geometries: boss part 60-200 px ahead, 0-80 px to the side.
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { CONTENT_REGISTRY } from '@content/registry';
import { getWeaponTier } from '@content/types';
import { SEEKER_BEHAVIOR as NEW } from '@sim/systems/weapons/seeker';
import { overhaulBossTargetBps } from '@sim/systems/weapons/shared';

const PX = 256;
const KIT = [0, 1, 6, 2, 7];
const par = (lv: number) => { const n = lv <= 3 ? 0 : lv === 4 ? 1 : lv === 5 ? 2 : 4; let m = 0; for (let i = 0; i < n; i++) m |= 1 << KIT[i]!; return m; };

it('ghost', async () => {
  delete process.env.SEEKER_FIX;
  const OLD = (await import('@exp/seeker.ghostfix')).SEEKER_BEHAVIOR;
  const reg: any = CONTENT_REGISTRY;
  const rows: any[] = [];
  for (const lv of [1, 2, 3, 4, 5, 6]) for (const mask of [0, par(lv), 0b111, 0b111000, 0b111000000]) for (const gap of [60, 120, 200]) for (const dx of [0, 40, 80]) {
    if (mask === 0 && lv >= 4) continue;
    const tier = getWeaponTier(reg.weapons.wpn_seeker, lv as any);
    const geo = { cx: 135 * PX, cy: 288 * PX, tx: (135 + dx) * PX, ty: (288 - gap) * PX, tr: 24 * PX };
    const T = overhaulBossTargetBps(reg, 'wpn_seeker', mask);
    const r: any = { lv, mask, gap, dx, T };
    for (const [k, h] of [['old', OLD], ['new', NEW]] as const) {
      const e0 = h.bossVolleyExpectation(reg, tier, lv, 0, geo);
      const e1 = mask === 0 ? e0 : h.bossVolleyExpectation(reg, tier, lv, mask, geo);
      const scale = mask === 0 ? 10_000 : e0 <= 0 || e1 <= 0 ? T : Math.min(Math.trunc((T * e0) / e1), T * 4);
      const emit = tier.emitters.reduce((a: number, e: any) => a + e.damageSub * e.count * 10_000, 0);
      r[k] = { e0Pct: Math.round((e0 / emit) * 1000) / 10, e1Pct: Math.round((e1 / emit) * 1000) / 10, scale };
    }
    rows.push(r);
  }
  writeFileSync(process.env.EXP_OUT!, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
});
