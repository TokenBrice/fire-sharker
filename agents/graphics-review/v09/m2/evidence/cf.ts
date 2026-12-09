// Test-side counterfactual registries (never edits content). `CF` names one; null / undefined = shipped content.
import { withWeaponTiers } from '@exp/lib';

export function applyCf(reg: any, cf: string | undefined | null): any {
  if (!cf) return reg;
  let out = reg;
  for (const part of cf.split('+')) out = applyOne(out, part);
  return out;
}

function applyOne(reg: any, cf: string): any {
  // dmgK:<weapon>:<k>  — scale every emitter damage of one weapon (or 'all').
  let m = /^dmgK:([a-z_]+):([\d.]+)$/.exec(cf);
  if (m) {
    const ws = m[1] === 'all' ? Object.keys(reg.weapons) : [m[1]!];
    const k = Number(m[2]);
    const out = { ...reg, weapons: { ...reg.weapons } };
    for (const w of ws) {
      const def = reg.weapons[w];
      out.weapons[w] = { ...def, tiers: def.tiers.map((t: any) => ({ ...t, emitters: t.emitters.map((e: any) => ({ ...e, damageSub: Math.round(e.damageSub * k) })) })) };
    }
    return out;
  }
  // flamerWide:<variant> — Fire Shark side-stream redesign candidates (see WEAPONS.md §B).
  m = /^flamerWide:([a-z0-9]+)$/.exec(cf);
  if (m) return withWeaponTiers(reg, 'wpn_flamer', flamerWide(reg.weapons.wpn_flamer.tiers, m[1]!));
  // hpK:<k> — scale every timeline spawn event's hpScaleBps (Core sectors + Classic stages).
  m = /^hpK:(core|classic|all):([\d.]+)$/.exec(cf);
  if (m) return scaleHp(reg, m[1]!, Number(m[2]));
  throw new Error(`unknown CF ${cf}`);
}

function rewriteHpNode(node: any, k: number): any {
  if (Array.isArray(node)) return node.map((n) => rewriteHpNode(n, k));
  if (node === null || typeof node !== 'object') return node;
  const out: any = {};
  for (const [key, v] of Object.entries(node)) out[key] = rewriteHpNode(v, k);
  if (typeof node.hpScaleBps === 'number' && typeof node.enemyId === 'string') out.hpScaleBps = Math.max(1, Math.round(node.hpScaleBps * k));
  return out;
}

export function scaleHp(reg: any, which: string, k: number): any {
  const out = { ...reg };
  if (which !== 'classic') out.sectors = rewriteHpNode(reg.sectors, k);
  if (which !== 'core' && reg.classicSectors) out.classicSectors = rewriteHpNode(reg.classicSectors, k);
  return out;
}

export function flamerWide(tiers: any[], variant: string): any[] {
  const opts = FLAMER_VARIANTS[variant];
  if (opts === undefined) throw new Error(`flamer variant ${variant}`);
  return tiers.map((t: any, i: number) => buildWideTier(t, i + 1, opts));
}

/**
 * Wide-sweep Fire Shark tier: keeps the tier's total emitted damage per volley (so emitted DPS per level is the
 * v0.7 budget) and its cadence / core geometry, moves `share[L]` of it into sweeping flank streams (one per side at
 * Lv 1-4, two phase-offset per side at Lv 5-6), with the given sweep arc (Angle1024 off vertical), period, flank
 * hit radius and pierce.
 */
export interface WideOpts { share: number[]; arc: [number, number][]; period: number[]; radiusFx: number[]; pierce: number[]; rangeFx?: number[] }
function buildWideTier(t: any, level: number, o: WideOpts): any {
  const total = t.emitters.reduce((a: number, e: any) => a + e.damageSub * e.count, 0);
  const cores = t.emitters.filter((e: any) => (e.sweepSide ?? 0) === 0);
  const oldFlank = t.emitters.find((e: any) => (e.sweepSide ?? 0) !== 0);
  const share = o.share[level - 1]!;
  const coreEach = Math.round((total * (1 - share)) / cores.length);
  const pairs = level >= 5 ? 2 : 1;
  const flankEach = Math.round((total * share) / (2 * pairs));
  const rangeFx = o.rangeFx?.[level - 1] ?? oldFlank?.rangeFx ?? Math.round(cores[0].rangeFx * 0.92);
  const [a0, a1] = o.arc[level - 1]!;
  const period = o.period[level - 1]!;
  const emitters: any[] = cores.map((e: any) => ({ ...e, damageSub: coreEach }));
  let tendril = 2;
  for (let k = 0; k < pairs; k++) for (const side of [-1, 1]) {
    emitters.push({ damageSub: flankEach, speedFx: 2304, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: side * (k === 0 ? 2048 : 2304),
      hitboxRadiusFx: o.radiusFx[level - 1]!, rangeFx, pierce: o.pierce[level - 1]!, lingerTicks: 0, shotClass: 2, tendrilIdx: tendril++, sweepSide: side,
      sweepStartAng: a0, sweepEndAng: a1, sweepPhaseTicks: k === 0 ? 0 : period >> 1 });
  }
  return { ...t, sweepPeriodTicks: period, emitters };
}
const ARC_N: [number, number][] = [[12, 96], [12, 96], [12, 110], [12, 110], [12, 120], [12, 120]];
const ARC_OLD: [number, number][] = [[22, 137], [22, 137], [22, 137], [22, 171], [28, 171], [28, 176]];
const ARC_S: [number, number][] = [[12, 100], [12, 100], [12, 100], [12, 100], [12, 100], [12, 100]];
const RANGE_S = [43_520, 43_520, 46_080, 46_080, 48_640, 48_640]; // 170 / 180 / 190 px
const R_W = [2048, 2048, 2048, 2304, 2304, 2304];
const R_OLD = [1152, 1152, 1152, 1280, 1280, 1408];
const P2 = [2, 2, 2, 2, 2, 3];
export const FLAMER_VARIANTS: Record<string, WideOpts> = {
  // Flank share only (old arcs, old width): isolates the damage split.
  s50old: { share: [0.4, 0.45, 0.5, 0.5, 0.5, 0.5], arc: ARC_OLD, period: [150, 150, 120, 150, 150, 150], radiusFx: R_OLD, pierce: P2 },
  // Recommended family: 40-50 % flanks, arc 4-42 deg, 1.5 s sweep, 8-9 px flame width.
  w40: { share: [0.35, 0.4, 0.4, 0.4, 0.4, 0.4], arc: ARC_N, period: [90, 90, 90, 90, 90, 90], radiusFx: R_W, pierce: P2 },
  w50: { share: [0.4, 0.45, 0.5, 0.5, 0.5, 0.5], arc: ARC_N, period: [90, 90, 90, 90, 90, 90], radiusFx: R_W, pierce: P2 },
  w50f: { share: [0.4, 0.45, 0.5, 0.5, 0.5, 0.5], arc: ARC_N, period: [60, 60, 60, 60, 60, 60], radiusFx: R_W, pierce: P2 },
  w50wide: { share: [0.4, 0.45, 0.5, 0.5, 0.5, 0.5], arc: ARC_OLD, period: [90, 90, 90, 90, 90, 90], radiusFx: R_W, pierce: P2 },
  w60: { share: [0.45, 0.5, 0.6, 0.6, 0.6, 0.6], arc: ARC_N, period: [90, 90, 90, 90, 90, 90], radiusFx: R_W, pierce: P2 },
  // Sim reach clamp matching the art review's +-80..96 px: flank range 170-190 px with a 4-35 deg arc, so a flank
  // tip can never be more than ~100 px to the side (what is drawn is where the damage lands).
  w50s: { share: [0.4, 0.45, 0.5, 0.5, 0.5, 0.5], arc: ARC_S, period: [90, 90, 90, 90, 90, 90], radiusFx: R_W, pierce: P2, rangeFx: RANGE_S },
  w60s: { share: [0.45, 0.5, 0.6, 0.6, 0.6, 0.6], arc: ARC_S, period: [90, 90, 90, 90, 90, 90], radiusFx: R_W, pierce: P2, rangeFx: RANGE_S },
};
