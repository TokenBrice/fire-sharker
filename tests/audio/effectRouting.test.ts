import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SFX_BANK, SfxRouter } from '@audio/sfx';
import type { AudioSimEvent, SfxId } from '@audio/types';

const effects = {
  flak_burst: 'proc_flak_burst',
  ordnance_cut: 'wingman_pd_zap',
  overhaul_splash: 'aoe_breach_blast',
  rail_slug: 'evol_rail_pierce',
  prism_refract: 'shot_beam_max',
  tesla_node: 'proc_arc_chain',
  cinder_burst: 'proc_wildfire_arc',
  plasma_burst: 'shot_flame_max',
  slag_anchor: 'proc_napalm_ignite',
  supernova_split: 'shot_flamer_max',
  crown_nova: 'evol_backdraft_burst',
  solar_flare: 'aoe_inferno_blast',
  // Roster v2 Volt Wing-Pods & Kinetic Chakram
  focus_array: 'sector_start',
  brake_snap: 'aoe_volt_blast',
  volt_overdrive: 'shot_seeker_max',
  pod_cutter: 'wingman_shot',
  glaive_guillotine: 'shot_chakram_max',
  apex_saw: 'wingman_flank_dart',
  chakram_catch: 'chakram_catch',
  chakram_relay: 'chakram_catch',
  chakram_miss: 'chakram_catch',
} satisfies Record<string, SfxId>;

function proc(kind: string, pilot: 0 | 1 = 0): AudioSimEvent {
  return { type: 'evolution_proc', kind, pilot, xFx: 69120 };
}

describe('Refit effect routing', () => {
  it('covers the names actually emitted in combat, including named string constants', () => {
    const base = 'src/sim/systems';
    const files = ['combat.ts', ...readdirSync(base + '/weapons').filter(f => f.endsWith('.ts')).map(f => 'weapons/' + f)];
    const emitted = new Set<string>();
    for (const file of files) {
      const source = readFileSync(base + '/' + file, 'utf8');
      const constants = new Map([...source.matchAll(/const\s+(\w+)\s*=\s*['"]([^'"]+)['"]/g)].map(m => [m[1], m[2]]));
      for (const match of source.matchAll(/(?:\.emitProc\(|emitProcEvent\(world,)[^,]*,\s*([^,]+)/g)) {
        const arg = match[1]!.trim();
        if (arg === 'kind' && file === 'combat.ts') continue; // Forwarded from the weapon context.
        emitted.add(constants.get(arg) ?? arg.replace(/['"]/g, ''));
      }
    }
    expect(emitted).toEqual(new Set(Object.keys(effects)));
  });

  it('gives each effect its own positional cue without ducks or long tails', () => {
    const cues = new Set<string>();
    for (const [kind, id] of Object.entries(effects)) {
      const { triggers, ducks } = new SfxRouter().route([proc(kind)], 0);
      expect(triggers, kind).toMatchObject([{ sfx: id, pan: 0.45 }]);
      expect(ducks).toEqual([]);
      const steps = SFX_BANK[id].steps;
      expect(steps.length).toBeLessThanOrEqual(4);
      expect(Math.max(...steps.map(s => s.at + s.dur))).toBeLessThanOrEqual(0.2);
      cues.add(`${id}:${triggers[0]!.pitch}`);
    }
    expect(cues.size).toBe(Object.keys(effects).length);
  });

  it('shares the two-proc budget across pilots without suppressing normal shots or radar cues', () => {
    const router = new SfxRouter();
    const burst = router.route([
      proc('volt_overdrive'), proc('focus_array', 1), proc('tesla_node'),
      { type: 'player_shot_fired', weapon: 'wpn_seeker', value: 6 },
      { type: 'sector_start', pilot: 1 },
    ], 0);
    expect(burst.triggers.map(t => [t.sfx, t.pitch])).toEqual([
      ['shot_seeker_max', 5], ['sector_start', 2], ['shot_seeker_max', 0], ['sector_start', 0],
    ]);
    expect(router.route([proc('plasma_burst')], 0.099).triggers).toHaveLength(0);
    expect(router.route([proc('focus_array', 1), proc('tesla_node')], 0.1).triggers).toHaveLength(2);
  });

  it('discharges on Colossus contact even within the warning cooldown', () => {
    const router = new SfxRouter();
    const cue = (kind: string, t: number) => router.route([{ type: 'boss_attack_cue', kind }], t).triggers.map(x => x.sfx);
    expect(cue('charge_warn', 0)).toEqual(['boss_beam_charge']);
    expect(cue('charge_lunge', 0.05)).toEqual(['boss_beam_fire']);
    expect(cue('charge_lunge', 0.06)).toEqual([]);
  });

  it('reserves remaining explosion slots for heavy kills and only accents admitted kills', () => {
    const router = new SfxRouter();
    const small = { type: 'enemy_destroyed', size: 'small', chain: 4 } as const;
    router.route([small], 0);
    const burst = router.route([
      small, small, { ...small, size: 'medium', chain: 1 },
      { ...small, size: 'medium' }, { ...small, size: 'large', chain: 6 },
    ], 0.1);
    expect(burst.triggers.map(t => t.sfx)).toEqual(['explode_medium', 'explode_large', 'kill_crunch_max']);
    expect(router.activeExplosions(0.1)).toBe(3);
    expect(router.route([{ ...small, size: 'large' }], 0.2).triggers).toEqual([]);
  });

  it('replaces a same-pilot chakram shot with the Guillotine cue instead of double-triggering (>3 voices)', () => {
    const router = new SfxRouter();
    const combined = router.route([
      proc('glaive_guillotine', 0),
      { type: 'player_shot_fired', weapon: 'wpn_chakram', value: 6, pilot: 0, xFx: 69120 },
    ], 0);
    expect(combined.triggers).toHaveLength(1);
    expect(combined.triggers[0]).toMatchObject({ sfx: 'shot_chakram_max', pitch: -5, gain: 0.92 });
    const voiceCount = combined.triggers.reduce((acc, t) => acc + SFX_BANK[t.sfx].steps.length, 0);
    expect(voiceCount).toBeLessThanOrEqual(3);
  });
});
