// c1 counterfactual registries for the Fire Shark boss fix (test-side; never edits content).
//   pre09            — the pre-v0.9 (a55f049) wpn_flamer tiers verbatim.
//   w50s             — the v0.9 e2 `w50s` tiers (38258d9) verbatim (the shipped tree before c1).
//   fw:<k=v;...>     — a parametric wide-flame tier built on the w50s tier geometry (always, whatever content ships):
//       tot=<k>      total per-volley damage = k × pre-v0.9 total (default 1)
//       share=<s>    flank share of that total (default: the w50s 40/45/50/50/50/50 %)
//       core=<k>     core total = k × pre-v0.9 core total (overrides share; flank then = tot·T − core unless flank= given)
//       flank=<k>    flank total = k × the w50s flank total (only with core=)
//       a0=<ang>,a1=<ang>   sweep arc (Angle1024 off vertical; default 12, 100); a0 may be ≤ 0 (inner extreme crosses in)
//       per=<t>      sweep period ticks (default 90)
//       rng=<px>     flank reach added to the w50s reach (px; default 0); rngAbs=<px> sets every level's reach
//       rad=<Fx>     flank hit radius (default w50s 2048/2304)
//       lv=<list>    only rebuild these levels (default all); others keep the w50s tier
//   sh44             — Cyan Shrike Lv1 chevrons back at the pre-c1 44 Ang (c1 ships 34).
//   anything else    — forwarded to m2's applyCf (dmgK:, flamerWide:, hpK:).
import { applyCf as m2ApplyCf } from '../m2/evidence/cf';
import { PRE09_FLAMER_TIERS } from './pre09Flamer';
import { W50S_FLAMER_TIERS } from './w50sFlamer';

export const PRE_TOTAL = [950, 1500, 2200, 3000, 4020, 5400];
export const PRE_CORE = [950, 1500, 1700, 2240, 2800, 4000];
const W50S_SHARE = [0.4, 0.45, 0.5, 0.5, 0.5, 0.5];

function withFlamer(reg: any, tiers: any[]): any {
  return { ...reg, weapons: { ...reg.weapons, wpn_flamer: { ...reg.weapons.wpn_flamer, tiers } } };
}

export function applyCf(reg: any, cf: string | undefined | null): any {
  if (!cf) return reg;
  let out = reg;
  for (const part of cf.split('+')) {
    if (part === 'pre09') out = withFlamer(out, PRE09_FLAMER_TIERS);
    else if (part === 'w50s') out = withFlamer(out, W50S_FLAMER_TIERS);
    else if (part === 'sh44') {
      const sp = out.weapons.wpn_spread;
      const tiers = sp.tiers.map((t: any, i: number) => (i === 0 ? { ...t, emitters: t.emitters.map((e: any, j: number) => (j === 1 ? { ...e, spreadAng: 44 } : e)) } : t));
      out = { ...out, weapons: { ...out.weapons, wpn_spread: { ...sp, tiers } } };
    }
    else if (part.startsWith('fw:')) out = withFlamer(out, fwTiers(W50S_FLAMER_TIERS, part.slice(3)));
    else out = m2ApplyCf(out, part);
  }
  return out;
}

export function parseSpec(spec: string): Record<string, string> {
  const o: Record<string, string> = {};
  for (const kv of spec.split(';')) {
    if (!kv) continue;
    const [k, v] = kv.split('=');
    o[k!] = v!;
  }
  return o;
}

/** Per-level numbers: "x" (all levels) or "a/b/c/d/e/f". */
function lvNum(v: string | undefined, L: number, dflt: number): number {
  if (v === undefined) return dflt;
  const parts = v.split('/');
  return Number(parts.length === 1 ? parts[0] : parts[L - 1]);
}

export function fwTiers(cur: any[], spec: string): any[] {
  const o = parseSpec(spec);
  const only = o.lv ? new Set(o.lv.split(',').map(Number)) : null;
  return cur.map((t: any, i: number) => {
    const L = i + 1;
    if (only && !only.has(L)) return t;
    const cores = t.emitters.filter((e: any) => (e.sweepSide ?? 0) === 0);
    const flanks = t.emitters.filter((e: any) => (e.sweepSide ?? 0) !== 0);
    const T = Math.round(PRE_TOTAL[L - 1]! * lvNum(o.tot, L, 1));
    let coreTotal: number, flankTotal: number;
    if (o.core !== undefined) {
      coreTotal = Math.round(PRE_CORE[L - 1]! * lvNum(o.core, L, 1));
      const w50sFlank = Math.round(PRE_TOTAL[L - 1]! * W50S_SHARE[L - 1]!);
      flankTotal = o.flank !== undefined ? Math.round(w50sFlank * lvNum(o.flank, L, 1)) : T - coreTotal;
    } else {
      const s = lvNum(o.share, L, W50S_SHARE[L - 1]!);
      flankTotal = Math.round(T * s);
      coreTotal = T - flankTotal;
    }
    const coreEach = Math.round(coreTotal / cores.length);
    const flankEach = Math.round(flankTotal / flanks.length);
    const a0 = lvNum(o.a0, L, 12);
    const a1 = lvNum(o.a1, L, 100);
    const per = lvNum(o.per, L, t.sweepPeriodTicks ?? 90);
    const emitters = t.emitters.map((e: any) => {
      if ((e.sweepSide ?? 0) === 0) return { ...e, damageSub: coreEach };
      const rangeFx = o.rngAbs !== undefined ? Math.round(lvNum(o.rngAbs, L, 0) * 256) : e.rangeFx + Math.round(lvNum(o.rng, L, 0) * 256);
      return { ...e, damageSub: flankEach, sweepStartAng: a0, sweepEndAng: a1, rangeFx, hitboxRadiusFx: lvNum(o.rad, L, e.hitboxRadiusFx), sweepPhaseTicks: (e.sweepPhaseTicks ?? 0) > 0 ? per >> 1 : 0 };
    });
    return { ...t, sweepPeriodTicks: per, emitters };
  });
}
