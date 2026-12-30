import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PATCH_BANK } from '@audio/patches';
import {
  GLOBAL_COOLDOWN_SFX,
  SFX_BANK,
  SfxRouter,
  TEMPO_PROC_COOLDOWN_S,
  avionicsSfxForKind,
  bossCueSfxForKind,
  sfxForEvent,
  shotTierGain,
} from '@audio/sfx';
import type { AudioSimEvent, SfxId } from '@audio/types';

const effects = {
  flak_burst: 'proc_flak_burst',
  ordnance_cut: 'wingman_pd_zap',
  rail_slug: 'evol_rail_pierce',
  prism_refract: 'shot_beam_max',
  tesla_node: 'proc_arc_chain',
  cinder_burst: 'proc_flak_burst',
  plasma_burst: 'shot_flame_max',
  slag_anchor: 'proc_flak_burst',
  supernova_split: 'shot_flamer_max',
  crown_nova: 'evol_backdraft_burst',
  solar_flare: 'aoe_inferno_blast',
  // Roster v2 Volt Wing-Pods & Kinetic Chakram
  focus_array: 'proc_arc_chain',
  brake_snap: 'aoe_volt_blast',
  volt_overdrive: 'shot_seeker_max',
  pod_cutter: 'wingman_pd_zap',
  glaive_guillotine: 'shot_chakram_max',
  apex_saw: 'wingman_flank_dart',
  chakram_catch: 'chakram_catch',
  chakram_relay: 'chakram_catch',
  chakram_miss: 'weapon_level_down',
} satisfies Record<string, SfxId>;

function proc(kind: string, pilot: 0 | 1 = 0): AudioSimEvent {
  return { type: 'evolution_proc', kind, pilot, xFx: 69120 };
}

describe('Refit effect routing', () => {
  it('covers the names actually emitted in combat, including named string constants', () => {
    const base = 'src/sim/systems';
    const sources = readdirSync(base, { recursive: true, encoding: 'utf8' })
      .filter(f => f.endsWith('.ts'))
      .map(f => [f, readFileSync(base + '/' + f, 'utf8')] as const);
    const constantsIn = (source: string) =>
      new Map([...source.matchAll(/const\s+(\w+)\s*=\s*['"]([^'"]+)['"]/g)].map(m => [m[1], m[2]]));
    const shared = constantsIn(sources.map(([, source]) => source).join('\n')); // a kind may be imported from a sibling file
    const emitted = new Set<string>();
    for (const [file, source] of sources) {
      const constants = constantsIn(source);
      for (const match of source.matchAll(/(?:\.emitProc\(|emitProcEvent\(world,)[^,]*,\s*([^,]+)/g)) {
        const arg = match[1]!.trim();
        if (arg === 'kind' && file.startsWith('combat')) continue; // Forwarded from the weapon context.
        emitted.add(constants.get(arg) ?? shared.get(arg) ?? arg.replace(/['"]/g, ''));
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
      ['shot_seeker_max', 5], ['proc_arc_chain', 7], ['shot_seeker_max', 0], ['sector_start', 0],
    ]);
    expect(router.route([proc('plasma_burst')], 0.099).triggers).toHaveLength(0);
    expect(router.route([proc('focus_array', 1), proc('tesla_node')], 0.1).triggers).toHaveLength(2);
  });

  it('reserves one of the two proc slots per pilot from tick 0 in 2P co-op with staggered expiration, zero overflow, and clean solo restoration', () => {
    const router = new SfxRouter();
    router.setCoopMode(true);

    // Tick 0: P1 fires two procs before P2 has ever fired -> P1 gets 1 slot, P2's slot is already reserved.
    const p1Only = router.route([proc('apex_saw', 0), proc('plasma_burst', 0)], 0);
    expect(p1Only.triggers.map(t => t.sfx)).toEqual(['wingman_flank_dart']);
    expect(router.activeProcs(0)).toBe(1);

    // Staggered 100 ms expiration with zero overflow across every sliding window:
    // t=0.03: P2 takes its reserved slot -> total 2 in [0.00, 0.03].
    const emitted: number[] = [0];
    const p2At30 = router.route([proc('tesla_node', 1)], 0.03);
    expect(p2At30.triggers.map(t => t.sfx)).toEqual(['proc_arc_chain']);
    emitted.push(0.03);
    expect(router.activeProcs(0.03)).toBe(2);

    // t=0.05: both pilots are capped -> neither can evict the other or exceed 2/100 ms.
    expect(router.route([proc('ordnance_cut', 0), proc('pod_cutter', 1)], 0.05).triggers).toHaveLength(0);
    expect(router.activeProcs(0.05)).toBe(2);

    // t=0.10: P1's t=0.00 expired while P2's t=0.03 is still active -> P1 reopens, P2 stays capped.
    const at100 = router.route([proc('ordnance_cut', 0), proc('pod_cutter', 1)], 0.10);
    expect(at100.triggers.map(t => t.sfx)).toEqual(['wingman_pd_zap']);
    emitted.push(0.10);
    expect(router.activeProcs(0.10)).toBe(2);

    // t=0.13: P2's t=0.03 expired while P1's t=0.10 is still active -> P2 reopens, P1 stays capped.
    const at130 = router.route([proc('apex_saw', 0), proc('pod_cutter', 1)], 0.13);
    expect(at130.triggers.map(t => t.sfx)).toEqual(['wingman_pd_zap']);
    emitted.push(0.13);
    expect(router.activeProcs(0.13)).toBe(2);

    // Every 100 ms sliding window across all emitted triggers contains at most 2 procs (never 3).
    for (const end of emitted) {
      const inWindow = emitted.filter(t => t <= end && end - t < 0.1 - 1e-9);
      expect(inWindow.length, `window ending at ${end}`).toBeLessThanOrEqual(2);
    }

    // Same-tick flood in co-op: P1 fires three procs alongside P2's proc -> 1 for P1, 1 for P2.
    router.reset();
    const sameTick = router.route([
      proc('apex_saw', 0), proc('plasma_burst', 0), proc('ordnance_cut', 0), proc('tesla_node', 1),
    ], 0);
    expect(sameTick.triggers.map(t => t.sfx)).toEqual(['wingman_flank_dart', 'proc_arc_chain']);
    expect(router.activeProcs(0)).toBe(2);

    // Co-op followed by solo on the same router: clearing coop mode + resetting admits 2 simultaneous P1 solo procs.
    router.setCoopMode(false);
    router.reset();
    const soloAfterCoop = router.route([proc('apex_saw', 0), proc('plasma_burst', 0), proc('ordnance_cut', 0)], 0);
    expect(soloAfterCoop.triggers.map(t => t.sfx)).toEqual(['wingman_flank_dart', 'shot_flame_max']);
    expect(router.activeProcs(0)).toBe(2);
  });

  it('exempts Kinetic Tempo cues from the proc spam cap with per-pilot 50 ms cooldown and gives chakram_miss a descending contour', () => {
    expect(TEMPO_PROC_COOLDOWN_S).toBe(0.05);
    // chakram_miss uses a strictly descending 2-note interval instead of the ascending chakram_catch triad.
    const missResolve = sfxForEvent(proc('chakram_miss'))!;
    const catchResolve = sfxForEvent(proc('chakram_catch'))!;
    expect(missResolve.id).not.toBe(catchResolve.id);
    const missSteps = SFX_BANK[missResolve.id].steps;
    expect(missSteps.length).toBeGreaterThanOrEqual(2);
    expect(missSteps[1]!.note).toBeLessThan(missSteps[0]!.note);
    const catchSteps = SFX_BANK[catchResolve.id].steps;
    expect(catchSteps[catchSteps.length - 1]!.note).toBeGreaterThan(catchSteps[0]!.note);

    // Flood the global 2/100 ms evolution_proc window with rapid procs first.
    const router = new SfxRouter();
    const flood = router.route([
      proc('apex_saw', 0), proc('plasma_burst', 0), proc('pod_cutter', 0), proc('ordnance_cut', 0),
    ], 0);
    expect(flood.triggers).toHaveLength(2);
    expect(router.activeProcs(0)).toBe(2);

    // All three Kinetic Tempo cues still break through immediately despite the saturated proc window.
    const tempo = router.route([
      proc('chakram_catch', 0), proc('chakram_relay', 0), proc('chakram_miss', 0),
    ], 0.01);
    expect(tempo.triggers.map(t => [t.sfx, t.pitch])).toEqual([
      ['chakram_catch', 0], ['chakram_catch', 5], ['weapon_level_down', -2],
    ]);
    // Per-pilot 50 ms cooldown: P1 suppressed within 50 ms, P2 unaffected, P1 reopens at +50 ms.
    expect(router.route([proc('chakram_catch', 0)], 0.03).triggers).toHaveLength(0);
    expect(router.route([proc('chakram_catch', 1)], 0.03).triggers.map(t => t.sfx)).toEqual(['chakram_catch']);
    expect(router.route([proc('chakram_catch', 0)], 0.06).triggers.map(t => t.sfx)).toEqual(['chakram_catch']);
  });

  it('routes D-099 Stasis per-pilot, Phantom Echo to shimmer/chime, boss guards to metallic clangs, and squadron_wiped to a reward cue', () => {
    // D-099: avio_stasis is per-pilot (not globally coalesced), so P1 and P2 can trigger simultaneously.
    expect(GLOBAL_COOLDOWN_SFX.has('avio_stasis')).toBe(false);
    const router = new SfxRouter();
    const bothStasis = router.route([
      { type: 'avionics_activated', kind: 'stasis', pilot: 0 },
      { type: 'avionics_activated', kind: 'stasis', pilot: 1 },
    ], 0);
    expect(bothStasis.triggers.map(t => t.sfx)).toEqual(['avio_stasis', 'avio_stasis']);
    // Same pilot is still rate-limited within its 300 ms per-pilot cooldown.
    expect(router.route([{ type: 'avionics_activated', kind: 'stasis', pilot: 0 }], 0.1).triggers).toHaveLength(0);
    expect(router.route([{ type: 'avionics_activated', kind: 'stasis', pilot: 0 }], 0.31).triggers.map(t => t.sfx)).toEqual(['avio_stasis']);

    // Phantom Echo gets a distinct shimmer/chime feel rather than the plain generic avionics fallback.
    expect(avionicsSfxForKind('echo')).not.toBe('avionics');
    expect(avionicsSfxForKind('sys_active_echo')).toBe(avionicsSfxForKind('echo'));
    expect(sfxForEvent({ type: 'avionics_activated', kind: 'echo' })).toMatchObject({
      id: 'player_chilled',
      pitch: -5,
      gain: 0.9,
    });

    // R3-Astra #3: Phantom Echo uses an independent per-pilot cooldown key ('avio_echo') so S5 cryo entry
    // (player_chilled) and Echo NEVER silence each other within 250 ms in either ordering.
    const chillFirst = new SfxRouter();
    expect(chillFirst.route([{ type: 'player_chilled', pilot: 0 }], 0).triggers.map(t => t.sfx)).toEqual(['player_chilled']);
    const echoAfterChill = chillFirst.route([{ type: 'avionics_activated', kind: 'echo', pilot: 0 }], 0.05);
    expect(echoAfterChill.triggers).toMatchObject([{ sfx: 'player_chilled', pitch: -5, gain: 0.9 }]);
    // Duplicate Echo on same pilot within 250 ms is still rate-limited; P2 Echo is independent.
    expect(chillFirst.route([{ type: 'avionics_activated', kind: 'echo', pilot: 0 }], 0.10).triggers).toHaveLength(0);
    expect(chillFirst.route([{ type: 'avionics_activated', kind: 'echo', pilot: 1 }], 0.10).triggers).toHaveLength(1);
    expect(chillFirst.route([{ type: 'avionics_activated', kind: 'echo', pilot: 0 }], 0.31).triggers).toHaveLength(1);

    const echoFirst = new SfxRouter();
    expect(echoFirst.route([{ type: 'avionics_activated', kind: 'echo', pilot: 0 }], 0).triggers).toMatchObject([
      { sfx: 'player_chilled', pitch: -5, gain: 0.9 },
    ]);
    const chillAfterEcho = echoFirst.route([{ type: 'player_chilled', pilot: 0 }], 0.05);
    expect(chillAfterEcho.triggers).toMatchObject([{ sfx: 'player_chilled', pitch: 0, gain: 1 }]);

    // Boss wall_block and guard_reflect route to metallic clang/ping instead of the generic boss_attack_cue alarm.
    expect(bossCueSfxForKind('wall_block')).toBe('hit_armored');
    expect(bossCueSfxForKind('guard_reflect')).toBe('boss_shutter_clang');

    // Squadron wipe routes to a distinct pitched reward flourish with positional pan.
    const wipe = router.route([{ type: 'squadron_wiped', xFx: 69120, value: 1500 }], 1);
    expect(wipe.triggers).toHaveLength(1);
    expect(wipe.triggers[0]).toMatchObject({ sfx: 'boon_picked', pitch: 2, gain: 0.85, pan: 0.45 });

    // Dead patch PSG_MISSILE_WHOOSH pruned from PATCH_BANK.
    expect(PATCH_BANK['psg_missile_whoosh']).toBeUndefined();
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

  it('replaces a same-pilot chakram shot with the Guillotine cue while preserving P2 pitch and shotTierGain (<=3 voices)', () => {
    const router = new SfxRouter();
    const p1 = router.route([
      proc('glaive_guillotine', 0),
      { type: 'player_shot_fired', weapon: 'wpn_chakram', value: 6, pilot: 0, xFx: 69120 },
    ], 0);
    expect(p1.triggers).toHaveLength(1);
    expect(p1.triggers[0]).toMatchObject({ sfx: 'shot_chakram_max', pitch: -5 });
    expect(p1.triggers[0]!.gain).toBeCloseTo(0.92 * shotTierGain(6), 6);
    const voiceCount = p1.triggers.reduce((acc, t) => acc + SFX_BANK[t.sfx].steps.length, 0);
    expect(voiceCount).toBeLessThanOrEqual(3);

    const p2 = router.route([
      proc('glaive_guillotine', 1),
      { type: 'player_shot_fired', weapon: 'wpn_chakram', value: 6, pilot: 1, xFx: 69120 },
    ], 0);
    expect(p2.triggers).toHaveLength(1);
    expect(p2.triggers[0]).toMatchObject({ sfx: 'shot_chakram_max', pitch: -3 });
    expect(p2.triggers[0]!.gain).toBeCloseTo(0.92 * shotTierGain(6), 6);
  });
});
