// c1 probe of tests/sim/v07Balance.test.ts §1 (75-cell live `baseline` par-bot boss gate), Classic C2–C10 only, with an
// optional Classic boss-HP override. Prints live encounter ticks (bossTicks − hitStop) per plane.
// Env: EXP_OUT, BOSS_MULT="c2,...,c10" (optional), TAG.
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { CLASSIC_PAR_BUILD_BY_STAGE, CLASSIC_SECTORS, CLASSIC_SECTOR_ORDER } from '@content/classic';
import { resolveKitAtPar, type DoctrineKitId } from '@content/doctrineKits';
import { CONTENT_REGISTRY } from '@content/registry';
import { resolveSectorDef, type CampaignSectorId, type WeaponId, type WeaponLevel } from '@content/types';
import { runCampaignBot } from '@bots/campaignBots';
import { buildCounterfactualRegistry } from '@bots/balanceHarness';
import { applyCf } from '@exp/cf';

const PLANES: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'];
const KIT: Record<string, DoctrineKitId> = { wpn_spread: 'kit_spread_flak', wpn_flame: 'kit_flame_napalm', wpn_beam: 'kit_beam_rail', wpn_seeker: 'kit_seeker_macross', wpn_flamer: 'kit_flamer_hydra' };
const STAGES = CLASSIC_SECTOR_ORDER.filter((id) => CLASSIC_SECTORS[id].bossId !== null);

it('liveProbe', () => {
  const mult = process.env.BOSS_MULT?.split(',').map(Number);
  let reg = CONTENT_REGISTRY;
  if (mult) {
    const bossHpMultBps: Partial<Record<CampaignSectorId, number>> = {};
    STAGES.forEach((sid, i) => (bossHpMultBps[sid] = mult[i]!));
    reg = buildCounterfactualRegistry({ bossHpMultBps });
  }
  reg = applyCf(reg, process.env.CF);
  for (const sid of (process.env.STAGES?.split(',') as CampaignSectorId[] | undefined) ?? STAGES) {
    const par = CLASSIC_PAR_BUILD_BY_STAGE[CLASSIC_SECTOR_ORDER.indexOf(sid as never)]!;
    const seg = resolveSectorDef(reg, sid).segments.findIndex((s) => s.kind === 'boss');
    const row: Record<string, number> = {};
    for (const w of PLANES) {
      const b = resolveKitAtPar(KIT[w]!, par.parOverhaulCount, par.parModuleCount);
      const snap = { weaponId: w, weaponLevel: par.parWeaponLevel as WeaponLevel, upgradeMask: b.upgradeMask, modules: b.modules };
      const res = runCampaignBot({ style: 'baseline', seed: 0x4d_2026, startSectorId: sid, maxSectorIndex: CLASSIC_SECTOR_ORDER.indexOf(sid as never), p1WeaponId: w,
        startWeaponLevel: snap.weaponLevel, threatRank: 0, practiceSnapshot: [snap, null], rules: { startSegmentIndex: seg }, maxTicks: 14_000, registry: reg } as never) as any;
      const s = res.sectors[0];
      row[w] = s.bossTimedOut ? -1 : s.bossTicks - s.bossHitStopTicks;
    }
    appendFileSync(process.env.EXP_OUT!, JSON.stringify({ tag: process.env.TAG ?? '', sid, ...row }) + '\n');
  }
});
