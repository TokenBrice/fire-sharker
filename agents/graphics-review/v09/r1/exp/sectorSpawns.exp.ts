// r1 review experiment: diff every spawn event (main vs HEAD) for Sector 1 and 2.
import { it } from 'vitest';
import { SECTOR_1 as H1 } from '@content/sectors/sector1';
import { SECTOR_2 as H2 } from '@content/sectors/sector2';
import { SECTOR_1 as M1 } from './sector1_main';
import { SECTOR_2 as M2 } from './sector2_main';

function flat(sec: any): string[] {
  const out: string[] = [];
  const walk = (o: any, path: string) => {
    if (Array.isArray(o)) { o.forEach((x, i) => walk(x, `${path}[${i}]`)); return; }
    if (o && typeof o === 'object') {
      if ('enemyId' in o) {
        out.push(`${path.replace(/\[\d+\]$/, '')} t=${o.atTick ?? o.atScrollPx} ${o.enemyId} n=${o.count} x=${o.xFracBps} hp=${o.hpScaleBps} path=${o.path} drop=${o.guaranteedDrop ?? '-'}`);
        return;
      }
      for (const k of Object.keys(o)) walk(o[k], `${path}.${k}`);
    }
  };
  walk(sec.segments, 'seg');
  return out;
}
it('diff', () => {
  for (const [n, m, h] of [['S1', M1, H1], ['S2', M2, H2]] as const) {
    const a = flat(m); const b = flat(h);
    const sa = new Set(a); const sb = new Set(b);
    console.log(`${n}: main ${a.length} events, head ${b.length}`);
    for (const x of a) if (!sb.has(x)) console.log(`  - ${x}`);
    for (const x of b) if (!sa.has(x)) console.log(`  + ${x}`);
  }
});
