import { it } from 'vitest';
import { CONTENT_REGISTRY as R } from '../../../../../src/content/registry';
import { resolveSectorDef, resolveSplinePath as _r } from '../../../../../src/content/types';
import { spawnLeadIn } from '../../../../../src/sim/systems/timeline';
const FX = 256;
it('content stats', () => {
  const counts: Record<string, number> = {};
  const lead = { members: 0, needLead: 0, capByAt: 0, cap240: 0, capByAtList: [] as string[] };
  const spline = { moved: [] as string[] };
  const add = (id: string, w: number) => { counts[id] = (counts[id] ?? 0) + w; };
  const order = [...R.sectorOrder, ...(R.classicSectorOrder ?? [])];
  for (const sid of order) {
    const sec = resolveSectorDef(R, sid as any);
    sec.segments.forEach((seg: any, si: number) => {
      const groups: { evs: any[]; w: number; speed: number; scroll: boolean }[] = [];
      if (seg.kind === 'fixed_set_piece') groups.push({ evs: seg.events, w: 1, speed: seg.scrollSpeedFx, scroll: false });
      if (seg.kind === 'scroll_map') groups.push({ evs: seg.events, w: 1, speed: seg.scrollSpeedFx, scroll: true });
      if (seg.kind === 'elastic_transit') for (const sw of [...seg.fillerSubWaves, seg.finalSubWave]) for (const v of sw.variants) groups.push({ evs: v.events, w: 1 / sw.variants.length, speed: seg.baseScrollSpeedFx, scroll: false });
      for (const g of groups) for (const ev of g.evs) {
        if (ev.coopOnly) continue;
        if (ev.minThreatRank !== undefined && ev.minThreatRank > 0) continue;
        add(ev.enemyId, ev.count * g.w);
        const world: any = { timeline: { sectorId: sid, scrollSpeedFx: g.speed } };
        for (let i = 0; i < ev.count; i++) {
          const L = spawnLeadIn(world, ev, i, R);
          lead.members += g.w;
          if (L > 0) lead.needLead += g.w;
          if (L >= 240) lead.cap240 += g.w;
          const at = g.scroll ? Math.trunc((ev.atScrollPx * FX + i * ev.spacingTicks * g.speed) / g.speed) : ev.atTick + i * ev.spacingTicks;
          if (L > at) { lead.capByAt += g.w; lead.capByAtList.push(`${sid}#${si} ${ev.enemyId} at=${at} L=${L}`); }
        }
        const def = R.enemies[ev.enemyId as keyof typeof R.enemies] as any;
        if (ev.path === 'spline' && ev.xFracBps < 0 && def.shotHitRadiusFx !== undefined && def.shotHitRadiusFx !== def.hitboxRadiusFx) {
          spline.moved.push(`${sid}#${si} ${ev.enemyId} spline=${ev.splineId} dShift<=${((def.shotHitRadiusFx - def.hitboxRadiusFx) / FX).toFixed(1)}px`);
        }
      }
    });
  }
  // boss phase adds
  const bossAdds: Record<string, number> = {};
  for (const b of Object.values(R.bosses) as any[]) for (const ph of b.phases ?? []) for (const ev of ph.spawnEvents ?? []) if (!ev.coopOnly) { bossAdds[ev.enemyId] = (bossAdds[ev.enemyId] ?? 0) + ev.count; add(ev.enemyId, ev.count); }
  let n = 0, lin = 0, area = 0; const rows: string[] = [];
  for (const [id, c] of Object.entries(counts)) {
    const def = R.enemies[id as keyof typeof R.enemies] as any;
    const s = def.shotHitRadiusFx ?? def.hitboxRadiusFx, b = def.hitboxRadiusFx;
    n += c; lin += c * s / b; area += c * (s / b) ** 2;
    rows.push(`${id} spawns=${c.toFixed(1)} body=${(b/FX).toFixed(1)} shot=${(s/FX).toFixed(1)} area=${((s/b)**2).toFixed(2)}`);
  }
  rows.sort((a, b) => Number(b.split('spawns=')[1].split(' ')[0]) - Number(a.split('spawns=')[1].split(' ')[0]));
  console.log(`SPAWNS total=${n.toFixed(0)} meanLinear=${(lin/n).toFixed(3)} meanArea=${(area/n).toFixed(3)}`);
  console.log(rows.join('\n'));
  console.log(`BOSSADDS ${JSON.stringify(bossAdds)}`);
  console.log(`LEADIN members=${lead.members.toFixed(0)} needLead=${lead.needLead.toFixed(0)} cap240=${lead.cap240.toFixed(1)} capByAt=${lead.capByAt.toFixed(1)}`);
  console.log(lead.capByAtList.slice(0, 40).join('\n'));
  console.log(`SPLINE_SHIFT ${spline.moved.length}\n${spline.moved.join('\n')}`);
});
