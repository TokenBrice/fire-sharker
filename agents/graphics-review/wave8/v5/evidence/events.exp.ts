// Throwaway: dump every authored spawn event (Core + Classic, incl. elastic variants and boss phase adds) as JSON lines.
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { CONTENT_REGISTRY as R } from '@content/registry';
import { resolveSectorDef } from '@content/types';
import { spawnLeadIn } from '@sim/systems/timeline';
it('dump', () => {
  const out: string[] = [];
  const order = [...R.sectorOrder, ...((R as any).classicSectorOrder ?? [])];
  for (const sid of order) {
    const sec: any = resolveSectorDef(R, sid as any);
    sec.segments.forEach((seg: any, si: number) => {
      const groups: { key: string; evs: any[]; speed: number; scroll: boolean; dur: number }[] = [];
      if (seg.kind === 'fixed_set_piece') groups.push({ key: `${sid}#${si}`, evs: seg.events, speed: seg.scrollSpeedFx, scroll: false, dur: seg.durationTicks });
      if (seg.kind === 'scroll_map') groups.push({ key: `${sid}#${si}`, evs: seg.events, speed: seg.scrollSpeedFx, scroll: true, dur: -1 });
      if (seg.kind === 'elastic_transit') [...seg.fillerSubWaves, seg.finalSubWave].forEach((sw: any, wi: number) => sw.variants.forEach((v: any, vi: number) => groups.push({ key: `${sid}#${si}/w${wi}v${vi}`, evs: v.events, speed: seg.baseScrollSpeedFx, scroll: false, dur: sw.maxTicks ?? sw.durationTicks ?? -1 })));
      for (const g of groups) g.evs.forEach((ev: any, ei: number) => {
        const world: any = { timeline: { sectorId: sid, scrollSpeedFx: g.speed } };
        const L = spawnLeadIn(world, ev, 0, R);
        out.push(JSON.stringify({ g: g.key, ei, id: ev.enemyId, at: g.scroll ? ev.atScrollPx : ev.atTick, scroll: g.scroll, n: ev.count, sp: ev.spacingTicks, f: ev.formationId ?? 0, coop: !!ev.coopOnly, path: ev.path, spl: ev.splineId ?? '', x: ev.xFracBps, L, dur: g.dur }));
      });
    });
  }
  writeFileSync(process.env.EXP_OUT!, out.join('\n') + '\n');
});
