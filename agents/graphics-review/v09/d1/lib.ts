// d1 shared helpers: counterfactual registries for Prism Lancer (test-side only, never edits content).
// CF grammar (joined with '+'): see applyCf below. PLANE_OVERRIDE JSON patches weaponPlanes like b1.
import { CONTENT_REGISTRY } from '@content/registry';

type Reg = typeof CONTENT_REGISTRY;

/** Per-level array parser: "a,b,c,d,e,f" (6 values) or a single value for all levels. */
function lv(s: string): number[] {
  const v = s.split('/').map(Number);
  return v.length === 1 ? [v[0]!, v[0]!, v[0]!, v[0]!, v[0]!, v[0]!] : v;
}

function mapBeamTiers(reg: any, f: (t: any, level: number) => any): any {
  const def = reg.weapons.wpn_beam;
  return { ...reg, weapons: { ...reg.weapons, wpn_beam: { ...def, tiers: def.tiers.map((t: any, i: number) => f(t, i + 1)) } } };
}

/**
 * Candidate grammar (levels separated by '/', 6 values or 1):
 *  coreR:<fx/..>      core (shotClass 1) hitboxRadiusFx per level (0 = unchanged)
 *  allR:<k>           multiply every beam emitter hitbox radius by k
 *  side:<dmg/..>:<offFx>:<rFx>:<ang>[:<pierce>]  add a symmetric side pair per level (dmg per lane, 0 = none), damage
 *                     taken out of the core so emitted DPS per level is unchanged. ang > 0: refraction pair fanned +-ang
 *                     (Angle1024) from the ship centre; ang = 0: parallel prisms at +-offFx.
 *  sideAdd:...        same, but damage is added (emitted DPS rises).
 *  linger:<ticks/..>  core lingerTicks per level
 *  dmgK:<k/..>        scale all emitter damage per level
 *  coreOff:<fx/..>    Lv1 core split into a twin pair at +-offFx (damage halved each) per level (0 = unchanged)
 *  speed:<fx/..>      every emitter speedFx per level (range unchanged)
 *  plane:<json>       weaponPlanes override for wpn_beam
 */
export function applyCf(reg: any, cf: string | undefined | null): any {
  if (!cf) return reg;
  let out = reg;
  for (const part of cf.split('+')) out = applyOne(out, part);
  return out;
}

function applyOne(reg: any, cf: string): any {
  const [kind, ...rest] = cf.split(':');
  switch (kind) {
    case 'coreR': {
      const r = lv(rest[0]!);
      return mapBeamTiers(reg, (t, L) => (r[L - 1]! > 0 ? { ...t, emitters: t.emitters.map((e: any) => (e.shotClass === 1 ? { ...e, hitboxRadiusFx: r[L - 1] } : e)) } : t));
    }
    case 'allR': {
      const k = lv(rest[0]!);
      return mapBeamTiers(reg, (t, L) => ({ ...t, emitters: t.emitters.map((e: any) => ({ ...e, hitboxRadiusFx: Math.round(e.hitboxRadiusFx * k[L - 1]!) })) }));
    }
    case 'side':
    case 'sideAdd': {
      const dmg = lv(rest[0]!);
      const off = Number(rest[1]);
      const r = Number(rest[2]);
      const ang = Number(rest[3] ?? 0);
      const pierce = Number(rest[4] ?? 2);
      return mapBeamTiers(reg, (t, L) => {
        const d = dmg[L - 1]!;
        if (d <= 0) return t;
        const emitters = t.emitters.map((e: any) => ({ ...e }));
        const nCore = emitters.filter((e: any) => e.shotClass === 1).length;
        if (kind === 'side') for (const e of emitters) if (e.shotClass === 1) e.damageSub = e.damageSub - Math.round((2 * d) / nCore);
        if (ang > 0) {
          // Refraction pair: one emitter, count 2, fanned +-ang (Angle1024) off vertical from the ship centre.
          emitters.push({ damageSub: d, speedFx: 3584, count: 2, spreadAng: 2 * ang, muzzleOffsetFx: 0, offsetXFx: 0, hitboxRadiusFx: r, rangeFx: 92_160, pierce, lingerTicks: 0, shotClass: 3 });
        } else {
          for (const s of [-1, 1]) emitters.push({ damageSub: d, speedFx: 3584, count: 1, spreadAng: 0, muzzleOffsetFx: 0, offsetXFx: s * off, hitboxRadiusFx: r, rangeFx: 92_160, pierce, lingerTicks: 0, shotClass: 3 });
        }
        return { ...t, emitters };
      });
    }
    case 'linger': {
      const l = lv(rest[0]!);
      return mapBeamTiers(reg, (t, L) => ({ ...t, emitters: t.emitters.map((e: any) => (e.shotClass === 1 ? { ...e, lingerTicks: l[L - 1] } : e)) }));
    }
    case 'dmgK': {
      const k = lv(rest[0]!);
      return mapBeamTiers(reg, (t, L) => ({ ...t, emitters: t.emitters.map((e: any) => ({ ...e, damageSub: Math.round(e.damageSub * k[L - 1]!) })) }));
    }
    case 'coreOff': {
      const o = lv(rest[0]!);
      return mapBeamTiers(reg, (t, L) => {
        if (o[L - 1]! <= 0) return t;
        const out: any[] = [];
        for (const e of t.emitters) {
          if (e.shotClass === 1 && e.offsetXFx === 0) {
            out.push({ ...e, damageSub: Math.round(e.damageSub / 2), offsetXFx: -o[L - 1]! }, { ...e, damageSub: Math.round(e.damageSub / 2), offsetXFx: o[L - 1]! });
          } else out.push(e);
        }
        return { ...t, emitters: out };
      });
    }
    case 'speed': {
      const v = lv(rest[0]!);
      return mapBeamTiers(reg, (t, L) => ({ ...t, emitters: t.emitters.map((e: any) => ({ ...e, speedFx: v[L - 1] })) }));
    }
    case 'plane': {
      const o = JSON.parse(rest.join(':'));
      return { ...reg, weaponPlanes: { ...reg.weaponPlanes, wpn_beam: { ...reg.weaponPlanes.wpn_beam, ...o } } };
    }
    default:
      throw new Error(`unknown CF ${cf}`);
  }
}

export function registryFromEnv(): Reg {
  let reg: any = CONTENT_REGISTRY;
  const po = process.env.PLANE_OVERRIDE ? (JSON.parse(process.env.PLANE_OVERRIDE) as Record<string, object>) : null;
  if (po) {
    const weaponPlanes = { ...reg.weaponPlanes } as Record<string, object>;
    for (const [id, o] of Object.entries(po)) weaponPlanes[id] = { ...weaponPlanes[id], ...o };
    reg = { ...reg, weaponPlanes };
  }
  return applyCf(reg, process.env.CF) as Reg;
}
