// e1 step 3 counterfactuals: Cyan Shrike (`wpn_spread`) fan rewrites, test-side registry copies only.
// `shrikeFan:<variant>` replaces `spreadAng` of the listed emitters per level (damage, count, cadence unchanged,
// so per-volley emitted damage is identical). Anything else falls through to the m2 `applyCf`.
import { withWeaponTiers } from '@exp/lib';

/** level -> { emitterIndex: spreadAng } */
type Fan = Record<number, Record<number, number>>;
export const SHRIKE_FANS: Record<string, Fan> = {
  // Inner pairs tightened to land on a 120 px target (half-angle <= 17 Ang); outer crescents untouched.
  t1: { 1: { 1: 34 }, 4: { 2: 18, 3: 34 }, 5: { 3: 18, 4: 34 }, 6: { 3: 12, 4: 22, 5: 32 } },
  // Same without the Lv1 change (Lv1 stays 35%).
  t0: { 4: { 2: 18, 3: 34 }, 5: { 3: 18, 4: 34 }, 6: { 3: 12, 4: 22, 5: 32 } },
  // Minimal: only the pairs that must move, other inner pairs keep their angle.
  m1: { 1: { 1: 34 }, 4: { 3: 34 }, 5: { 4: 34 }, 6: { 4: 30, 5: 34 } },
};

export function shrikeCf(base: (reg: any, cf: any) => any, reg: any, cf: string | undefined | null): any {
  if (!cf) return reg;
  const m = /^shrikeFan:([a-z0-9]+)$/.exec(cf);
  if (!m) return base(reg, cf);
  const fan = SHRIKE_FANS[m[1]!];
  if (fan === undefined) throw new Error(`shrike fan ${m[1]}`);
  const tiers = reg.weapons.wpn_spread.tiers.map((t: any, i: number) => {
    const o = fan[i + 1];
    if (o === undefined) return t;
    return { ...t, emitters: t.emitters.map((e: any, k: number) => (o[k] === undefined ? e : { ...e, spreadAng: o[k] })) };
  });
  return withWeaponTiers(reg, 'wpn_spread', tiers);
}
