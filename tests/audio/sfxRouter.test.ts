import { describe, expect, it } from 'vitest';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { MUSIC_VOICE_COUNT, PRIORITY_PROTECTED, SFX_VOICE_FIRST, VOICE_COUNT } from '@audio/fmCore';
import { PATCH_BANK } from '@audio/patches';
import {
  AOE_PULSE_COOLDOWN_S,
  AUDIO_PLAYFIELD_W_FX,
  BEAM_SHOT_COOLDOWN_S,
  BOSS_WARNING_DUCK,
  FLAMER_SHOT_COOLDOWN_S,
  FLAME_SHOT_COOLDOWN_S,
  GRAZE_COOLDOWN_S,
  LEVEL_UP_COOLDOWN_S,
  LEVEL_UP_LV2_PITCH,
  LEVEL_UP_LV3_PITCH,
  LEVEL_UP_LV5_PITCH,
  LEVEL_UP_PITCH_LADDER,
  MAX_EVENT_PAN,
  MAX_HIT_BOOST_DB,
  MAX_OVERLAPPING_EXPLOSIONS,
  MAX_PROCS_PER_WINDOW,
  MAX_SHOT_BOOST_DB,
  POWER_STEP_PITCH,
  PROC_WINDOW_S,
  SEEKER_SHOT_COOLDOWN_S,
  SFX_BANK,
  SHOT_TIER_DB,
  SfxRouter,
  aoePulseSfxForKind,
  avionicsSfxForKind,
  bombSfxForKind,
  bossCueSfxForKind,
  hitTierGain,
  medalChainPitch,
  panFromXFx,
  procSfxForKind,
  sfxForEvent,
  shotTierGain,
  wingmanSfxForKind,
  type SfxIdV2,
} from '@audio/sfx';
import type { AudioSimEvent, SfxId, UiCueType } from '@audio/types';
import { SR, ev, makeCore, renderFrames, renderStereo, stats } from './harness';

describe('SfxRouter', () => {
  it('enforces the graze cap: max 1 tick per 50 ms', () => {
    const r = new SfxRouter();
    expect(GRAZE_COOLDOWN_S).toBe(0.05);
    const times = [0, 0.01, 0.03, 0.049, 0.05, 0.06, 0.099, 0.1, 0.2];
    const fired = times.filter((t) => r.route([ev('graze')], t).triggers.length > 0);
    expect(fired).toEqual([0, 0.05, 0.1, 0.2]);
    // Many grazes in one tick → exactly one tick sound.
    const burst = r.route(Array.from({ length: 30 }, () => ev('graze')), 1);
    expect(burst.triggers).toHaveLength(1);
  });

  it('caps overlapping explosions at 3 and frees slots when they finish', () => {
    const r = new SfxRouter();
    expect(MAX_OVERLAPPING_EXPLOSIONS).toBe(3);
    const five = Array.from({ length: 5 }, () => ev('enemy_destroyed', { size: 'medium' }));
    expect(r.route(five, 0).triggers).toHaveLength(3);
    expect(r.route([ev('enemy_destroyed', { size: 'small' })], 0.05).triggers).toHaveLength(0);
    expect(r.activeExplosions(0.05)).toBe(3);
    expect(r.activeExplosions(5)).toBe(0);
    expect(r.route(five, 5).triggers).toHaveLength(3);
  });

  it('bomb / boss explosions bypass the explosion cap', () => {
    const r = new SfxRouter();
    r.route(Array.from({ length: 3 }, () => ev('enemy_destroyed', { size: 'large' })), 0);
    const res = r.route([ev('bomb_detonated'), ev('boss_defeated'), ev('boss_hardpoint_destroyed')], 0.01);
    expect(res.triggers.map((t) => t.sfx)).toEqual(['bomb_detonate', 'boss_defeat_chain', 'boss_hardpoint']);
  });

  it('requests music ducks: −4 dB Shatter, −5 dB Bomb, −6 dB Boss Defeat', () => {
    const r = new SfxRouter();
    expect(r.route([ev('shield_shatter')], 0).ducks.map((d) => d.db)).toEqual([-4]);
    expect(r.route([ev('bomb_launched')], 1).ducks.map((d) => d.db)).toEqual([-5]);
    expect(r.route([ev('boss_defeated')], 2).ducks.map((d) => d.db)).toEqual([-6]);
    expect(r.route([ev('graze'), ev('enemy_hit', { armored: true })], 3).ducks).toHaveLength(0);
  });

  it('maps armored vs exposed hits, weapons and medal-chain pitch', () => {
    const r = new SfxRouter();
    const res = r.route(
      [
        ev('enemy_hit', { armored: true }),
        ev('enemy_hit', { armored: false }),
        ev('player_shot_fired', { weapon: 'wpn_spread' }),
        ev('player_shot_fired', { weapon: 'wpn_flame', pilot: 1 }),
        ev('pickup_collected', { kind: 'medal', chain: 4 }),
        ev('pickup_collected', { kind: 'power' }),
        ev('ui_confirm'),
      ],
      0,
    );
    // `pickup_collected(power)` is silent in v0.2: `power_pickup` / `weapon_level_up` carry the sound.
    expect(res.triggers.map((t) => t.sfx)).toEqual(['hit_armored', 'hit_core', 'shot_spread', 'shot_flame', 'medal_chain', 'ui_confirm']);
    expect(res.triggers[4]?.pitch).toBe(medalChainPitch(4));
    expect(medalChainPitch(0)).toBeLessThan(medalChainPitch(3));
    expect(medalChainPitch(3)).toBeLessThan(medalChainPitch(8));
  });

  it('applies per-SFX cooldowns per pilot (shots)', () => {
    const r = new SfxRouter();
    const shot = (pilot: number): AudioSimEvent => ev('player_shot_fired', { weapon: 'wpn_shark_fire', pilot });
    expect(r.route([shot(0), shot(0), shot(1)], 0).triggers).toHaveLength(2);
    expect(r.route([shot(0)], 0.02).triggers).toHaveLength(0);
    expect(r.route([shot(0)], 0.1).triggers).toHaveLength(1);
  });

  it('applies per-pilot Stasis cooldowns independently across both pilots without blocking other avionics (D-099 / O11-10)', () => {
    const router = new SfxRouter();
    const events = [0, 1].map(pilot => ev('avionics_activated', { kind: 'stasis', pilot }));
    let count = 0;
    for (let i = 0; i < 60; i++) count += router.route(events, i / 60).triggers.length;
    // Per-pilot 0.30 s cooldown across 1 s admits 4 triggers per pilot = 8 total (simultaneous P1+P2 taps never starve partner).
    expect(count).toBe(8);
    expect(router.route([ev('avionics_activated', { kind: 'drone_focus' })], 1).triggers).toHaveLength(1);
  });

  it('routes distinct audible warnings, survival, Trophy, Refit and module accents', () => {
    const cases: [AudioSimEvent['type'], string, SfxId][] = [
      ['boss_attack_cue', 'slag_jet', 'hazard_eruption'],
      ['boss_attack_cue', 'lightning_column', 'hazard_sonar'],
      ['boss_attack_cue', 'solid_wall', 'hazard_laser'],
      ['shield_shatter', 'sovereign_guard', 'sovereign_guard'],
      ['boon_picked', 'trophy_unlock', 'trophy_unlock'],
      ['boon_picked', 'trophy_trigger', 'trophy_trigger'],
      ['retrofit_selected', 'pick_1', 'retrofit_select'],
      ['retrofit_selected', 'reroll', 'retrofit_reroll'],
      ['avionics_activated', 'sys_focus_dive_planes', 'module_dive_planes'],
      ['avionics_activated', 'sys_focus_flywheel', 'module_flywheel'],
      ['avionics_activated', 'sys_hull_breakaway', 'module_breakaway'],
      ['avionics_activated', 'sys_warhead_reserve_pump', 'module_reserve_pump'],
      ['avionics_activated', 'stasis', 'avio_stasis'],
    ];
    const signatures = new Set<string>();
    for (const [type, kind, id] of cases) {
      const result = new SfxRouter().route([ev(type, { kind })], 0);
      expect(result.triggers.map(t => t.sfx), kind).toEqual([id]);
      const core = makeCore();
      core.triggerSfx(id);
      const sound = stats(renderFrames(core, SR / 2, 'sfx'));
      expect(sound.finite, id).toBe(true);
      expect(sound.peak, id).toBeGreaterThan(0.01);
      signatures.add(sound.zeroCrossings + '/' + sound.rms.toFixed(4));
    }
    expect(signatures.size).toBe(cases.length);
  });

  it('every SFX step references an existing patch; priority-10 set is the critical cues', () => {
    for (const def of Object.values(SFX_BANK)) {
      for (const st of def.steps) expect(PATCH_BANK[st.patch], `${def.id} → ${st.patch}`).toBeDefined();
    }
    const p10 = Object.values(SFX_BANK)
      .filter((d) => d.priority === 10)
      .map((d) => d.id)
      .sort();
    expect(p10).toEqual([
      'bomb_detonate',
      'bomb_launch',
      'bomb_napalm_barrage',
      'bomb_score_emp',
      'boss_blast_1',
      'boss_blast_2',
      'boss_blast_3',
      'boss_blast_4',
      'boss_defeat_chain',
      'boss_impact',
      'boss_phase_shift',
      'boss_reactor',
      'deathbomb_save',
      'shield_shatter',
      'sovereign_guard',
    ]);
    // The isolated preview includes the entire sequence. Every live hit is immediate.
    const booms = SFX_BANK.boss_defeat_chain.steps.filter((s) => s.patch === 'sfx_boom');
    expect(booms.map((s) => Math.round(s.at * 60))).toEqual([0, 20, 36, 52, 64, 76]);
    for (let i = 1; i < booms.length; i++) {
      expect(booms[i]!.vel).toBeGreaterThan(booms[i - 1]!.vel);
      expect(booms[i]!.note).toBeLessThan(booms[i - 1]!.note);
    }
    expect(SFX_BANK.boss_impact.steps.some((s) => s.patch === 'psg_metal')).toBe(true);
    for (const id of ['boss_impact', 'boss_blast_1', 'boss_blast_2', 'boss_blast_3', 'boss_blast_4', 'boss_reactor'] as const) {
      expect(SFX_BANK[id].steps.every((s) => s.at === 0), id).toBe(true);
    }
    // Shield Shatter is a dissonant tritone.
    const alarm = SFX_BANK.shield_shatter.steps.filter((s) => s.patch === 'sfx_alarm' && s.at === 0);
    expect(Math.abs((alarm[0]?.note ?? 0) - (alarm[1]?.note ?? 0))).toBe(6);
  });
});

describe('SfxRouter v0.2 power escalation', () => {
  const sdb = (gain: number): number => 20 * Math.log10(gain);

  it('never double-triggers a power pickup: pickup_collected(power) is silent, power_pickup sounds once', () => {
    expect(sfxForEvent(ev('pickup_collected', { kind: 'power' }))).toBeNull();
    const r = new SfxRouter();
    const res = r.route([ev('pickup_collected', { kind: 'power' }), ev('power_pickup', { kind: 'substep', chain: 1 })], 0);
    expect(res.triggers.map((t) => t.sfx)).toEqual(['pickup_power']);
    // Level-up pickups: only the fanfare.
    const res2 = r.route([ev('pickup_collected', { kind: 'power' }), ev('weapon_level_up', { kind: 'level', value: 2 })], 1);
    expect(res2.triggers.map((t) => t.sfx)).toEqual(['weapon_level_up']);
  });

  it('power_pickup climbs 5-step pentatonic +0/+2/+4/+7/+9 st by chain=1..5; substep_near & surplus add bell glints', () => {
    expect([...POWER_STEP_PITCH]).toEqual([0, 2, 4, 7, 9]);
    expect([1, 2, 3, 4, 5, 9].map((chain) => sfxForEvent(ev('power_pickup', { kind: 'substep', chain }))?.pitch)).toEqual([
      0, 2, 4, 7, 9, 9,
    ]);
    const near = sfxForEvent(ev('power_pickup', { kind: 'substep_near', chain: 4 }));
    expect(near).toMatchObject({ id: 'pickup_power_near', pitch: 7 });
    expect(SFX_BANK.pickup_power_near.steps.some((st) => st.patch === 'sfx_bell')).toBe(true);
    const surplus = sfxForEvent(ev('power_pickup', { kind: 'surplus', value: 1000 }));
    expect(surplus?.id).toBe('pickup_power_surplus');
    expect(SFX_BANK.pickup_power_surplus.steps.some((st) => st.patch === 'sfx_bell')).toBe(true);
  });

  it('weapon_level_up: priority 9 alert, −3 dB / 0.45 s duck, rising sweep + 5-step ascending arpeggio (+0/+2/+5/+7/+12)', () => {
    const def = SFX_BANK.weapon_level_up;
    expect(def.priority).toBe(9);
    expect(def.category).toBe('alert');
    expect(def.duck).toEqual({ db: -3, hold: 0.45 });
    expect(def.steps[0]?.patch).toBe('sfx_sweep_up');
    const arp = def.steps.filter((st) => st.patch === 'sfx_brass_stab').map((st) => st.note);
    expect(arp).toEqual([74, 78, 81, 86]); // D5 F#5 A5 D6
    const r = new SfxRouter();
    const lv2 = r.route([ev('weapon_level_up', { kind: 'level', chain: 1, value: 2 })], 0);
    expect(lv2.triggers[0]).toMatchObject({ sfx: 'weapon_level_up', pitch: 0, priority: 9 });
    expect(lv2.ducks).toEqual([{ db: -3, hold: 0.45 }]);
    const lv3 = r.route([ev('weapon_level_up', { kind: 'level', chain: 2, value: 3 })], 1);
    expect(lv3.triggers[0]).toMatchObject({ sfx: 'weapon_level_up', pitch: LEVEL_UP_LV2_PITCH });
    const lv4 = r.route([ev('weapon_level_up', { kind: 'level', chain: 3, value: 4 })], 2);
    expect(lv4.triggers[0]).toMatchObject({ sfx: 'weapon_level_up', pitch: LEVEL_UP_LV3_PITCH });
    const lv5 = r.route([ev('weapon_level_up', { kind: 'level', chain: 4, value: 5 })], 3);
    expect(lv5.triggers[0]).toMatchObject({ sfx: 'weapon_level_up_hi', pitch: LEVEL_UP_LV5_PITCH });
    const lv6 = r.route([ev('weapon_level_up', { kind: 'max', chain: 5, value: 6 })], 4);
    expect(lv6.triggers[0]).toMatchObject({ sfx: 'weapon_level_max', pitch: 0 });
    expect([...LEVEL_UP_PITCH_LADDER]).toEqual([0, 2, 5, 7, 12]);
  });

  it('co-op simultaneous level-up: ONE fanfare when both pilots level up on the same P (global 0.15 s cooldown)', () => {
    expect(LEVEL_UP_COOLDOWN_S).toBe(0.15);
    const r = new SfxRouter();
    const both = r.route(
      [ev('weapon_level_up', { kind: 'level', value: 2, pilot: 0 }), ev('weapon_level_up', { kind: 'level', value: 2, pilot: 1 })],
      10,
    );
    expect(both.triggers.map((t) => t.sfx)).toEqual(['weapon_level_up']);
    expect(both.ducks).toHaveLength(1);
    // P2 a tick later is still inside the window: deduped, not a second overlapping fanfare.
    expect(r.route([ev('weapon_level_up', { kind: 'level', value: 2, pilot: 1 })], 10.05).triggers).toHaveLength(0);
    // After the window, either pilot gets their own fanfare again.
    expect(r.route([ev('weapon_level_up', { kind: 'level', value: 3, pilot: 1 })], 10.2).triggers.map((t) => t.sfx)).toEqual(['weapon_level_up']);
    // Both pilots hitting MAX on the same P: one MAX fanfare too.
    const max = r.route([ev('weapon_level_up', { kind: 'max', value: 4, pilot: 0 }), ev('weapon_level_up', { kind: 'max', value: 4, pilot: 1 })], 20);
    expect(max.triggers.map((t) => t.sfx)).toEqual(['weapon_level_max']);
  });

  it('MAX POWER!: the fanfare +1 octave with a psg_crash shimmer', () => {
    const r = new SfxRouter();
    const res = r.route([ev('weapon_level_up', { kind: 'max', chain: 3, value: 4 })], 0);
    expect(res.triggers.map((t) => t.sfx)).toEqual(['weapon_level_max']);
    const max = SFX_BANK.weapon_level_max;
    const base = SFX_BANK.weapon_level_up.steps.filter((st) => st.patch === 'sfx_brass_stab').map((st) => st.note);
    const up = max.steps.filter((st) => st.patch === 'sfx_brass_stab').map((st) => st.note).slice(0, 4);
    expect(up).toEqual(base.map((n) => n + 12));
    expect(max.steps.some((st) => st.patch === 'psg_crash')).toBe(true);
    expect(max.priority).toBe(9);
    expect(max.duck?.db).toBe(-3);
  });

  it('weapon_level_down is a brief, subtle downward tick (no duck, low priority)', () => {
    const r = new SfxRouter();
    const res = r.route([ev('weapon_level_down', { value: 1 })], 0);
    expect(res.triggers.map((t) => t.sfx)).toEqual(['weapon_level_down']);
    expect(res.ducks).toHaveLength(0);
    const def = SFX_BANK.weapon_level_down;
    expect(def.priority).toBeLessThan(5);
    expect(def.steps.length).toBeGreaterThanOrEqual(2);
    expect(def.steps[1]!.note).toBeLessThan(def.steps[0]!.note);
    expect(Math.max(...def.steps.map((st) => st.at + st.dur))).toBeLessThanOrEqual(0.15);
  });

  it('shot SFX escalate across 3 bands (_lo Lv1–2, _hi Lv3–4, _max Lv5–6) with smooth 6-tier gain capped at +2 dB', () => {
    for (const [weapon, base, hi, max] of [
      ['wpn_spread', 'shot_spread', 'shot_spread_hi', 'shot_spread_max'],
      ['wpn_flame', 'shot_flame', 'shot_flame_hi', 'shot_flame_max'],
      ['wpn_beam', 'shot_beam', 'shot_beam_hi', 'shot_beam_max'],
    ] as const) {
      const gains: number[] = [];
      for (const value of [1, 2, 3, 4, 5, 6]) {
        const res = sfxForEvent(ev('player_shot_fired', { weapon, value }))!;
        const expectedId = value >= 5 ? max : value >= 3 ? hi : base;
        expect(res.id, `${weapon} Lv${value}`).toBe(expectedId);
        expect(res.gain, `${weapon} Lv${value} gain`).toBeCloseTo(shotTierGain(value), 9);
        expect(sdb(res.gain), `${weapon} Lv${value} <= +2 dB`).toBeLessThanOrEqual(MAX_SHOT_BOOST_DB + 1e-9);
        gains.push(res.gain);
      }
      for (let i = 1; i < gains.length; i++) {
        expect(gains[i]!, `${weapon} monotonic gain Lv${i} -> Lv${i + 1}`).toBeGreaterThan(gains[i - 1]!);
      }
      // The hi variant adds a lower (sub-octave / low-layer) voice on top of the base voice.
      const lowest = (id: typeof base | typeof hi): number => Math.min(...SFX_BANK[id].steps.map((st) => st.note));
      expect(SFX_BANK[hi].steps.length).toBeGreaterThan(SFX_BANK[base].steps.length);
      expect(lowest(hi)).toBeLessThan(lowest(base));
      expect(SFX_BANK[hi].cooldown).toBe(SFX_BANK[base].cooldown);
      expect(SFX_BANK[max].cooldown).toBe(SFX_BANK[base].cooldown);
    }
    expect(MAX_SHOT_BOOST_DB).toBe(2);
    expect([...SHOT_TIER_DB]).toEqual([0, 0.35, 0.8, 1.25, 1.65, 2]);
    expect(shotTierGain(9)).toBe(shotTierGain(6));
    // Legacy events without a level stay at unity gain.
    expect(sfxForEvent(ev('player_shot_fired', { weapon: 'wpn_beam' }))).toMatchObject({ id: 'shot_beam', gain: 1 });
  });

  it('beam / flame / seeker / flamer shot cooldowns match v0.5 cadence voice-budget windows', () => {
    expect(BEAM_SHOT_COOLDOWN_S).toBe(0.095);
    expect(FLAME_SHOT_COOLDOWN_S).toBe(0.095);
    expect(SEEKER_SHOT_COOLDOWN_S).toBe(0.09);
    expect(FLAMER_SHOT_COOLDOWN_S).toBe(0.09);
    expect(SFX_BANK.shot_beam.cooldown).toBe(0.095);
    expect(SFX_BANK.shot_flame.cooldown).toBe(0.095);
    // Shark Fire Lv 1-2 fires every 6 ticks (100 ms > 95 ms): every volley is audible.
    const r = new SfxRouter();
    const flame = (t: number): number => r.route([ev('player_shot_fired', { weapon: 'wpn_flame', value: 1 })], t).triggers.length;
    expect([0, 6, 12, 18].map((k) => flame(k / 60))).toEqual([1, 1, 1, 1]);
  });

  it('hits scale smoothly across Lv 1..6 (enemy_hit.chain) and enemy_destroyed.chain isolates Lv 4–5 kill_crunch vs Lv 6 kill_crunch_max', () => {
    expect(MAX_HIT_BOOST_DB).toBe(2);
    expect(hitTierGain(undefined)).toBe(1);
    expect(hitTierGain(1)).toBe(1);
    for (let lv = 2; lv <= 6; lv++) {
      expect(hitTierGain(lv)).toBeGreaterThan(hitTierGain(lv - 1));
    }
    expect(sdb(hitTierGain(6))).toBeCloseTo(2, 6);
    expect(hitTierGain(9)).toBe(hitTierGain(6));

    const r = new SfxRouter();
    const lv4 = r.route([ev('enemy_hit', { chain: 4 }), ev('enemy_destroyed', { size: 'small', chain: 4 })], 0);
    expect(lv4.triggers.map((t) => t.sfx)).toEqual(['hit_core', 'explode_small', 'kill_crunch']);
    expect(lv4.triggers[0]!.gain).toBeCloseTo(hitTierGain(4), 9);

    const rMax = new SfxRouter();
    const lv6 = rMax.route([ev('enemy_hit', { chain: 6 }), ev('enemy_destroyed', { size: 'small', chain: 6 })], 0);
    expect(lv6.triggers.map((t) => t.sfx)).toEqual(['hit_core', 'explode_small', 'kill_crunch_max']);
    expect(lv6.triggers[0]!.gain).toBeCloseTo(hitTierGain(6), 9);

    // Cross-pilot isolation: P1 Lv 6 enemy_hit MUST NOT cause P2 Lv 2 enemy_destroyed (chain: 2) to emit kill_crunch!
    const rIso = new SfxRouter();
    const crossPilot = rIso.route(
      [
        ev('enemy_hit', { pilot: 0, chain: 6 }),
        ev('enemy_destroyed', { pilot: 1, size: 'small', chain: 2 }),
      ],
      0,
    );
    expect(crossPilot.triggers.map((t) => t.sfx)).toEqual(['hit_core', 'explode_small']);
  });

  it('the new SFX render finite, audible audio through the synth core', () => {
    for (const id of ['weapon_level_up', 'weapon_level_max', 'weapon_level_down', 'pickup_power_surplus', 'shot_beam_hi', 'shot_flame_hi', 'shot_spread_hi', 'kill_crunch'] as const) {
      const core = makeCore();
      core.triggerSfx(id as SfxId); // v0.2 ids are plain bank keys in the synth core
      const buf = renderFrames(core, SR / 2, 'sfx');
      const st = stats(buf);
      expect(st.finite, id).toBe(true);
      expect(st.peak, id).toBeGreaterThan(0.005);
    }
  });
});

describe('SfxRouter v1.0 — Canonical SfxId, Safe Pan Law, Proc Cap & New Events', () => {
  it('unifies SfxIdV2 into canonical SfxId', () => {
    const v2: SfxIdV2 = 'weapon_level_max';
    const canonical: SfxId = v2;
    expect(SFX_BANK[canonical].id).toBe('weapon_level_max');
  });

  it('enforces xFx > 0 && step.pan === 0 pan law: xFx = 0 stays centered, ±0.45 range, authored step.pan preserved', () => {
    expect(MAX_EVENT_PAN).toBe(0.45);
    expect(panFromXFx(undefined)).toBe(0);
    expect(panFromXFx(0)).toBe(0);
    expect(panFromXFx(-100)).toBe(0);
    expect(panFromXFx(AUDIO_PLAYFIELD_W_FX / 2)).toBeCloseTo(0, 6);
    expect(panFromXFx(1)).toBeCloseTo(-0.45, 3);
    expect(panFromXFx(AUDIO_PLAYFIELD_W_FX)).toBeCloseTo(0.45, 6);
    expect(panFromXFx(AUDIO_PLAYFIELD_W_FX * 2)).toBeCloseTo(0.45, 6);

    const r = new SfxRouter();
    // Non-positional boss_warning at xFx = 0 must NOT pan hard-left!
    const warn = r.route([ev('boss_warning', { xFx: 0 })], 0);
    expect(warn.triggers[0]?.pan).toBe(0);

    // Positional explosion on right edge pans to +0.45.
    const expRight = r.route([ev('enemy_destroyed', { size: 'small', xFx: AUDIO_PLAYFIELD_W_FX })], 1);
    expect(expRight.triggers[0]?.pan).toBeCloseTo(0.45, 6);

    // Positional hit near left edge pans to ~ -0.45.
    const hitLeft = r.route([ev('enemy_hit', { xFx: 1 })], 2);
    expect(hitLeft.triggers[0]?.pan).toBeCloseTo(-0.45, 3);

    // Authored stereo spread (step.pan !== 0) is preserved verbatim in FmSynthCore!
    const coreCentered = makeCore();
    coreCentered.triggerSfx('shield_shatter', 1, 0, 0);
    const corePanned = makeCore();
    corePanned.triggerSfx('shield_shatter', 1, 0, 0.45);
    // Step 0 of shield_shatter has step.pan === 0 (psg_glass_crash) -> receives event pan (+0.45: gainR > gainL).
    const glassCentered = coreCentered.voices[SFX_VOICE_FIRST]!;
    const glassPanned = corePanned.voices[SFX_VOICE_FIRST]!;
    expect(glassCentered.gainL).toBeCloseTo(glassCentered.gainR, 6);
    expect(glassPanned.gainR).toBeGreaterThan(glassPanned.gainL);
    // Steps 1 & 2 of shield_shatter have authored step.pan = -0.2 & +0.2 -> preserved identically!
    const alarmLeftCentered = coreCentered.voices[SFX_VOICE_FIRST + 1]!;
    const alarmLeftPanned = corePanned.voices[SFX_VOICE_FIRST + 1]!;
    expect(alarmLeftPanned.gainL).toBeCloseTo(alarmLeftCentered.gainL, 9);
    expect(alarmLeftPanned.gainR).toBeCloseTo(alarmLeftCentered.gainR, 9);
    const alarmRightCentered = coreCentered.voices[SFX_VOICE_FIRST + 2]!;
    const alarmRightPanned = corePanned.voices[SFX_VOICE_FIRST + 2]!;
    expect(alarmRightPanned.gainL).toBeCloseTo(alarmRightCentered.gainL, 9);
    expect(alarmRightPanned.gainR).toBeCloseTo(alarmRightCentered.gainR, 9);
  });

  it('enforces global proc sliding window cap: MAX_PROCS_PER_WINDOW = 2 per 100 ms across arc/napalm/flak', () => {
    expect(MAX_PROCS_PER_WINDOW).toBe(2);
    expect(PROC_WINDOW_S).toBe(0.1);
    expect(SFX_BANK.proc_arc_chain.category).toBe('proc');
    expect(SFX_BANK.proc_napalm_ignite.category).toBe('proc');
    expect(SFX_BANK.proc_flak_burst.category).toBe('proc');

    const r = new SfxRouter();
    // 1st proc at t = 0.00 -> admitted
    expect(r.route([ev('evolution_proc', { kind: 'arc_chain' })], 0).triggers.map((t) => t.sfx)).toEqual(['proc_arc_chain']);
    // 2nd proc at t = 0.04 -> admitted (mixed kind!)
    expect(r.route([ev('evolution_proc', { kind: 'napalm_ignite' })], 0.04).triggers.map((t) => t.sfx)).toEqual(['proc_napalm_ignite']);
    // 3rd proc at t = 0.08 -> dropped (2 already in [0.00, 0.08] < 100ms)
    expect(r.route([ev('evolution_proc', { kind: 'flak_burst' })], 0.08).triggers).toHaveLength(0);
    expect(r.activeProcs(0.08)).toBe(2);
    // At t = 0.10 -> t=0.00 expired, t=0.04 still inside window -> 1 slot open, admitted!
    expect(r.route([ev('evolution_proc', { kind: 'flak_burst' })], 0.1).triggers.map((t) => t.sfx)).toEqual(['proc_flak_burst']);
    // At t = 0.12 -> t=0.04 & t=0.10 both within 100ms -> dropped!
    expect(r.route([ev('evolution_proc', { kind: 'arc_chain' })], 0.12).triggers).toHaveLength(0);
    // At t = 0.14 -> t=0.04 expired -> admitted!
    expect(r.route([ev('evolution_proc', { kind: 'arc_chain' })], 0.14).triggers.map((t) => t.sfx)).toEqual(['proc_arc_chain']);
  });

  it('handles weapon_level_up kind: max (including Drop-In Lv 3) plus all 4 new sim events and 5 new UI cues', () => {
    const r = new SfxRouter();
    // Drop-In Lv 3 cap sends kind: 'max' with value: 3 -> must play MAX fanfare!
    expect(sfxForEvent(ev('weapon_level_up', { kind: 'max', value: 3 }))?.id).toBe('weapon_level_max');

    const simEvents: AudioSimEvent[] = [
      ev('evolution_proc', { kind: 'arc_chain' }),
      ev('evolution_proc', { kind: 'napalm_ignite' }),
      ev('wingman_fired', { pilot: 0 }),
      ev('boss_phase_shift'),
      ev('boss_attack_cue'),
    ];
    const simRes = r.route(simEvents, 0);
    expect(simRes.triggers.map((t) => t.sfx)).toEqual([
      'proc_arc_chain',
      'proc_napalm_ignite',
      'wingman_shot',
      'boss_phase_shift',
      'boss_attack_cue',
    ]);

    const newUiCues: readonly UiCueType[] = ['ui_threat_select'];
    const uiRes = r.route(newUiCues.map((c) => ev(c)), 1);
    expect(uiRes.triggers.map((t) => t.sfx)).toEqual([...newUiCues]);

    // Every new SFX renders finite, audible audio through FmSynthCore.
    const newIds: readonly SfxId[] = [
      'proc_arc_chain',
      'proc_napalm_ignite',
      'proc_flak_burst',
      'wingman_shot',
      'boss_phase_shift',
      'boss_attack_cue',
      'ui_threat_select',
    ];
    for (const id of newIds) {
      const core = makeCore();
      core.triggerSfx(id);
      const st = stats(renderFrames(core, SR / 2, 'sfx'));
      expect(st.finite, id).toBe(true);
      expect(st.peak, id).toBeGreaterThan(0.005);
    }
  });
});

const PROC_KINDS: ReadonlyArray<readonly [string, SfxId]> = [
  ['arc_chain', 'proc_arc_chain'],
  ['napalm_ignite', 'proc_napalm_ignite'],
  ['flak_burst', 'proc_flak_burst'],
  ['backdraft', 'evol_backdraft_burst'],
  ['buckshot', 'evol_buckshot_blast'],
  ['rail_pierce', 'evol_rail_pierce'],
];
const WINGMAN_KINDS: ReadonlyArray<readonly [string, SfxId]> = [
  ['flank_turrets', 'wingman_flank_dart'],
  ['micro_missile', 'wingman_missile_launch'],
  ['point_defense', 'wingman_pd_zap'],
];
const BOSS_CUE_KINDS: ReadonlyArray<readonly [string, SfxId]> = [
  ['beam_charge', 'boss_beam_charge'],
  ['beam_fire', 'boss_beam_fire'],
  ['shutter_clang', 'boss_shutter_clang'],
  ['mine_deploy', 'boss_mine_deploy'],
];
const AVIONICS_KINDS: ReadonlyArray<readonly [string, SfxId]> = [
  ['afterburner', 'avio_afterburner_dash'],
  ['drone_focus', 'avio_drone_focus'],
];
const BOMB_KINDS: ReadonlyArray<readonly [string, SfxId]> = [
  ['score_emp', 'bomb_score_emp'],
  ['napalm_barrage', 'bomb_napalm_barrage'],
];
const V10_CUES: readonly SfxId[] = [
  ...PROC_KINDS.map(([, id]) => id),
  ...WINGMAN_KINDS.map(([, id]) => id),
  ...AVIONICS_KINDS.map(([, id]) => id),
  ...BOMB_KINDS.map(([, id]) => id),
  'boss_phase_shift',
  ...BOSS_CUE_KINDS.map(([, id]) => id),
  'weapon_level_max',
  'ui_threat_select',
];

describe('SfxRouter v1.0 — Full 22-Cue SFX Bank, Proc Cap & Cooldown Routing', () => {
  it('renders EVERY canonical SfxId through FmSynth: finite, |sample| <= 1, non-silent on both channels', () => {
    const ids = Object.keys(SFX_BANK) as SfxId[];
    for (const id of V10_CUES) expect(ids, id).toContain(id);
    expect(ids.length).toBeGreaterThanOrEqual(60);
    for (const id of ids) {
      const core = makeCore();
      core.triggerSfx(id);
      const { L, R } = renderStereo(core, SR);
      for (const [name, buf] of [['L', L], ['R', R]] as const) {
        const st = stats(buf);
        expect(st.finite, `${id}.${name} finite`).toBe(true);
        expect(st.peak, `${id}.${name} bounded`).toBeLessThanOrEqual(1);
        expect(st.rms, `${id}.${name} non-silent`).toBeGreaterThan(0);
      }
    }
    // No NaN leaks even when several rich cues stack on the bus.
    const stacked = makeCore();
    for (const id of ['bomb_napalm_barrage', 'boss_phase_shift', 'evol_backdraft_burst', 'ui_threat_select'] as const) {
      stacked.triggerSfx(id, 1.5);
    }
    const both = renderStereo(stacked, SR);
    expect(stats(both.L).finite && stats(both.R).finite).toBe(true);
    expect(Math.max(stats(both.L).peak, stats(both.R).peak)).toBeLessThanOrEqual(1);
  });

  it('routes evolution_proc / wingman_fired / boss_attack_cue / avionics / bomb cues by kind (with legacy fallbacks)', () => {
    for (const [kind, id] of PROC_KINDS) expect(sfxForEvent(ev('evolution_proc', { kind }))?.id, kind).toBe(id);
    expect(procSfxForKind('')).toBe('proc_flak_burst');
    expect(procSfxForKind(undefined)).toBe('proc_flak_burst');
    for (const [kind, id] of WINGMAN_KINDS) expect(sfxForEvent(ev('wingman_fired', { kind }))?.id, kind).toBe(id);
    expect(wingmanSfxForKind('')).toBe('wingman_shot');
    for (const [kind, id] of BOSS_CUE_KINDS) expect(sfxForEvent(ev('boss_attack_cue', { kind }))?.id, kind).toBe(id);
    // Legacy sim kinds: the fan-beam attack still gets the heavy beam discharge; rail lines keep the generic cue.
    expect(bossCueSfxForKind('beam')).toBe('boss_beam_fire');
    expect(bossCueSfxForKind('rail_line')).toBe('boss_attack_cue');
    for (const [kind, id] of AVIONICS_KINDS) expect(sfxForEvent(ev('avionics_activated', { kind }))?.id, kind).toBe(id);
    expect(avionicsSfxForKind('')).toBe('avionics');
    for (const [kind, id] of BOMB_KINDS) expect(sfxForEvent(ev('bomb_detonated', { kind }))?.id, kind).toBe(id);
    expect(bombSfxForKind('')).toBe('bomb_detonate');
    // P2 wingmen keep the +2 semitone detune of the legacy wingman shot.
    expect(sfxForEvent(ev('wingman_fired', { kind: 'flank_turrets', pilot: 1 }))).toMatchObject({ id: 'wingman_flank_dart', pitch: 2 });

    const r = new SfxRouter();
    const res = r.route(
      [
        ev('evolution_proc', { kind: 'arc_chain' }),
        ev('evolution_proc', { kind: 'rail_pierce' }),
        ev('wingman_fired', { kind: 'micro_missile', pilot: 0 }),
        ev('wingman_fired', { kind: 'point_defense', pilot: 1 }),
        ev('boss_phase_shift'),
        ev('boss_attack_cue', { kind: 'shutter_clang' }),
        ev('avionics_activated', { kind: 'afterburner' }),
        ev('bomb_detonated', { kind: 'score_emp', pilot: 0 }),
      ],
      0,
    );
    expect(res.triggers.map((t) => t.sfx)).toEqual([
      'proc_arc_chain',
      'evol_rail_pierce',
      'wingman_missile_launch',
      'wingman_pd_zap',
      'boss_phase_shift',
      'boss_shutter_clang',
      'avio_afterburner_dash',
      'bomb_score_emp',
    ]);
  });

  it('enforces MAX_PROCS_PER_WINDOW = 2 per 100 ms sliding window across mixed bursts of ALL six proc kinds', () => {
    expect(MAX_PROCS_PER_WINDOW).toBe(2);
    expect(PROC_WINDOW_S).toBe(0.1);
    for (const [, id] of PROC_KINDS) {
      expect(SFX_BANK[id].category, id).toBe('proc');
      expect(SFX_BANK[id].cooldown, id).toBe(0);
    }
    const r = new SfxRouter();
    // Mixed burst every 20 ms for 2 s, cycling all six kinds.
    const admitted: number[] = [];
    const kinds = PROC_KINDS.map(([k]) => k);
    for (let k = 0; k < 100; k++) {
      const t = k * 0.02;
      const res = r.route([ev('evolution_proc', { kind: kinds[k % kinds.length]!, pilot: (k % 2) as 0 | 1 })], t);
      expect(res.triggers.length, `t=${t}`).toBeLessThanOrEqual(1);
      if (res.triggers.length === 1) admitted.push(t);
      expect(r.activeProcs(t)).toBeLessThanOrEqual(MAX_PROCS_PER_WINDOW);
    }
    // Sliding-window law: never more than 2 admissions inside ANY 100 ms window.
    for (const end of admitted) {
      const inWindow = admitted.filter((t) => t <= end && end - t < PROC_WINDOW_S - 1e-9);
      expect(inWindow.length, `window ending at ${end}`).toBeLessThanOrEqual(MAX_PROCS_PER_WINDOW);
    }
    // ...and the cap never starves the channel: at least one proc per window is always admitted.
    expect(admitted.length).toBeGreaterThanOrEqual(15);
    // Same-tick burst of six different kinds -> exactly two survive (arc + napalm).
    const burst = new SfxRouter().route(
      PROC_KINDS.map(([kind], i) => ev('evolution_proc', { kind, pilot: i as 0 | 1 })),
      5,
    );
    expect(burst.triggers.map((t) => t.sfx)).toEqual(['proc_arc_chain', 'proc_napalm_ignite']);
  });

  it('per-pilot wingman cooldown: twin pods in one tick sound once, P2 is independent, window reopens', () => {
    for (const [, id] of WINGMAN_KINDS) {
      const def = SFX_BANK[id];
      expect(def.priority, id).toBeGreaterThanOrEqual(1);
      expect(def.priority, id).toBeLessThanOrEqual(2);
      expect(def.category, id).toBe('shot');
      expect(def.cooldown, id).toBeGreaterThan(0);
    }
    const r = new SfxRouter();
    const cd = SFX_BANK.wingman_flank_dart.cooldown;
    // Twin pods (same pilot, same tick) + P2's pods -> ONE dart per pilot, never a flood.
    const twin = r.route(
      [
        ev('wingman_fired', { kind: 'flank_turrets', pilot: 0 }),
        ev('wingman_fired', { kind: 'flank_turrets', pilot: 0 }),
        ev('wingman_fired', { kind: 'flank_turrets', pilot: 1 }),
        ev('wingman_fired', { kind: 'flank_turrets', pilot: 1 }),
      ],
      0,
    );
    expect(twin.triggers.map((t) => t.sfx)).toEqual(['wingman_flank_dart', 'wingman_flank_dart']);
    expect(twin.triggers[0]?.pitch).toBe(0);
    expect(twin.triggers[1]?.pitch).toBe(2);
    // Drone Focus doubles the cadence (every 4 ticks = 66 ms): still one dart per cooldown window.
    expect(r.route([ev('wingman_fired', { kind: 'flank_turrets', pilot: 0 })], cd / 2).triggers).toHaveLength(0);
    expect(r.route([ev('wingman_fired', { kind: 'flank_turrets', pilot: 0 })], cd + 1e-3).triggers).toHaveLength(1);
    // Cooldowns are per sound AND per pilot: P2 is unaffected by P1's dart, missiles by darts.
    const r2 = new SfxRouter();
    expect(r2.route([ev('wingman_fired', { kind: 'flank_turrets', pilot: 0 })], 0).triggers).toHaveLength(1);
    expect(r2.route([ev('wingman_fired', { kind: 'flank_turrets', pilot: 1 })], 0.001).triggers).toHaveLength(1);
    expect(r2.route([ev('wingman_fired', { kind: 'micro_missile', pilot: 0 })], 0.001).triggers.map((t) => t.sfx)).toEqual([
      'wingman_missile_launch',
    ]);
    expect(SFX_BANK.wingman_missile_launch.cooldown).toBeGreaterThan(SFX_BANK.wingman_pd_zap.cooldown);
    // Burst of 12 P1 missiles at 30 ms spacing -> one per 0.2 s window.
    const r3 = new SfxRouter();
    let fired = 0;
    for (let k = 0; k < 12; k++) fired += r3.route([ev('wingman_fired', { kind: 'micro_missile', pilot: 0 })], k * 0.03).triggers.length;
    expect(fired).toBe(2);
  });

  it('wingman priority 1-2 voices yield cleanly to protected cues (shield_shatter, boss_phase_shift, boss_warning, player_death, extend)', () => {
    const wingIds = [...WINGMAN_KINDS.map(([, id]) => id), 'wingman_shot'] as const;
    for (const cue of ['shield_shatter', 'boss_phase_shift', 'boss_warning', 'player_death', 'extend'] as const) {
      const core = makeCore();
      // Flood all 25 SFX voices with wingman shots (cycling the 4 wingman voices).
      let k = 0;
      while (core.voices.slice(SFX_VOICE_FIRST).some((v) => !v.active)) {
        core.triggerSfx(wingIds[k % wingIds.length] as SfxId);
        k++;
      }
      expect(core.voices.slice(SFX_VOICE_FIRST).every((v) => v.active && wingIds.includes(v.sfxId as (typeof wingIds)[number]))).toBe(true);
      core.triggerSfx(cue);
      const cueVoices = core.voices.filter((v) => v.sfxId === cue);
      const immediate = SFX_BANK[cue].steps.filter((st) => st.at === 0).length;
      expect(cueVoices.length, cue).toBe(immediate);
      expect(cueVoices.every((v) => v.priority === SFX_BANK[cue].priority && v.active)).toBe(true);
      // Every stolen voice was a wingman; no music channel was touched.
      expect(core.voices.slice(0, MUSIC_VOICE_COUNT).every((v) => !v.active)).toBe(true);
    }
    // The reverse never happens: protected voices survive a 300-shot wingman flood.
    const core = makeCore();
    core.triggerSfx('boss_phase_shift');
    core.triggerSfx('shield_shatter');
    const protectedVoices = core.voices.filter((v) => v.sfxId === 'boss_phase_shift' || v.sfxId === 'shield_shatter');
    expect(protectedVoices.length).toBeGreaterThan(0);
    expect(protectedVoices.every((v) => v.priority === PRIORITY_PROTECTED)).toBe(true);
    const orders = protectedVoices.map((v) => v.startOrder);
    for (let i = 0; i < 300; i++) core.triggerSfx(wingIds[i % wingIds.length] as SfxId);
    expect(protectedVoices.map((v) => v.sfxId)).toEqual(protectedVoices.map((v) => v.sfxId));
    expect(protectedVoices.map((v) => v.startOrder)).toEqual(orders);
    // Router side: wingmen never block a protected cue in the same tick (one per pilot per kind, then the cues).
    const r = new SfxRouter();
    const flood = Array.from({ length: 6 }, (_, i) => ev('wingman_fired', { kind: WINGMAN_KINDS[i % 3]![0], pilot: (i % 2) as 0 | 1 }));
    const res = r.route([...flood, ev('shield_shatter'), ev('boss_phase_shift'), ev('extend_awarded')], 0);
    expect(res.triggers.map((t) => t.sfx)).toEqual([
      'wingman_flank_dart',
      'wingman_missile_launch',
      'wingman_pd_zap',
      'wingman_flank_dart',
      'wingman_missile_launch',
      'wingman_pd_zap',
      'shield_shatter',
      'boss_phase_shift',
      'extend',
    ]);
    for (const t of res.triggers.slice(0, 6)) {
      expect(t.priority).toBeGreaterThanOrEqual(1);
      expect(t.priority).toBeLessThanOrEqual(2);
    }
    for (const t of res.triggers.slice(-3)) expect(t.priority).toBeGreaterThanOrEqual(8);
  });

  it('xFx > 0 && step.pan === 0 pan law holds for every v1.0 cue: xFx = 0 centered, authored stereo spreads preserved', () => {
    const cues: ReadonlyArray<readonly [AudioSimEvent['type'], string, SfxId]> = [
      ...PROC_KINDS.map(([k, id]) => ['evolution_proc', k, id] as const),
      ...WINGMAN_KINDS.map(([k, id]) => ['wingman_fired', k, id] as const),
      ...AVIONICS_KINDS.map(([k, id]) => ['avionics_activated', k, id] as const),
      ...BOMB_KINDS.map(([k, id]) => ['bomb_detonated', k, id] as const),
      ['boss_phase_shift', '', 'boss_phase_shift'] as const,
      ...BOSS_CUE_KINDS.map(([k, id]) => ['boss_attack_cue', k, id] as const),
    ];
    for (const [type, kind, id] of cues) {
      expect(SFX_BANK[id].steps.some((st) => st.pan === 0), `${id} has a positional step`).toBe(true);
      const r = new SfxRouter();
      const centered = r.route([ev(type, { kind, xFx: 0 })], 0).triggers;
      expect(centered.map((t) => t.sfx), id).toEqual([id]);
      expect(centered[0]?.pan, `${id} xFx=0`).toBe(0);
      const right = new SfxRouter().route([ev(type, { kind, xFx: AUDIO_PLAYFIELD_W_FX })], 0).triggers[0];
      expect(right?.pan, `${id} xFx=W`).toBeCloseTo(MAX_EVENT_PAN, 6);
      const left = new SfxRouter().route([ev(type, { kind, xFx: 1 })], 0).triggers[0];
      expect(left?.pan, `${id} xFx=1`).toBeCloseTo(-MAX_EVENT_PAN, 3);
      // Explicit `pan` hints still win over xFx.
      const hinted = new SfxRouter().route([ev(type, { kind, xFx: AUDIO_PLAYFIELD_W_FX, pan: 0.2 })], 0).triggers[0];
      expect(hinted?.pan, `${id} pan hint`).toBe(0.2);
      // Synth side: positional steps follow the event pan; authored step.pan is preserved verbatim.
      const coreC = makeCore();
      coreC.triggerSfx(id, 1, 0, 0);
      const coreP = makeCore();
      coreP.triggerSfx(id, 1, 0, MAX_EVENT_PAN);
      const immediate = SFX_BANK[id].steps.filter((st) => st.at === 0);
      immediate.forEach((st, i) => {
        const c = coreC.voices[SFX_VOICE_FIRST + i]!;
        const p = coreP.voices[SFX_VOICE_FIRST + i]!;
        expect(c.patchName, `${id}[${i}]`).toBe(PATCH_BANK[st.patch]!.name);
        if (st.pan === 0) {
          expect(c.gainL, `${id}[${i}] centered L=R`).toBeCloseTo(c.gainR, 6);
          expect(p.gainR, `${id}[${i}] panned R>L`).toBeGreaterThan(p.gainL);
        } else {
          expect(p.gainL, `${id}[${i}] authored L`).toBeCloseTo(c.gainL, 9);
          expect(p.gainR, `${id}[${i}] authored R`).toBeCloseTo(c.gainR, 9);
        }
      });
    }
    // UI cues carry no position: always centered.
    for (const id of ['ui_nav', 'ui_confirm', 'ui_cancel', 'ui_error', 'ui_threat_select'] as const) {
      expect(SFX_BANK[id].steps.every((st) => st.pan >= -0.3 && st.pan <= 0.3), id).toBe(true);
      expect(new SfxRouter().route([ev(id)], 0).triggers[0]?.pan, id).toBe(0);
    }
  });

  it('boss cues & layered bombs carry the documented priorities, and every v1.0 cue is layered (>= 3 steps)', () => {
    for (const [, id] of BOSS_CUE_KINDS) {
      expect(SFX_BANK[id].category, id).toBe('alert');
      expect(SFX_BANK[id].priority, id).toBeGreaterThanOrEqual(7);
      expect(SFX_BANK[id].priority, id).toBeLessThanOrEqual(10);
      expect(SFX_BANK[id].cooldown, id).toBeGreaterThan(0);
    }
    expect(SFX_BANK.boss_phase_shift.priority).toBe(PRIORITY_PROTECTED);
    for (const [, id] of BOMB_KINDS) {
      expect(SFX_BANK[id].category, id).toBe('explosion');
      expect(SFX_BANK[id].priority, id).toBe(PRIORITY_PROTECTED);
      expect(SFX_BANK[id].duck, id).toBeUndefined(); // the launch cue owns the −5 dB duck
    }
    for (const [, id] of AVIONICS_KINDS) expect(SFX_BANK[id].category, id).toBe('system');
    for (const id of V10_CUES) {
      const isWingman = id.startsWith('wingman_');
      expect(SFX_BANK[id].steps.length, `${id} layered`).toBeGreaterThanOrEqual(isWingman ? 2 : 3);
      const patches = new Set(SFX_BANK[id].steps.map((st) => st.patch));
      expect(patches.size, `${id} uses >= 2 distinct voices`).toBeGreaterThanOrEqual(2);
      for (const st of SFX_BANK[id].steps) {
        expect(st.vel, `${id} vel`).toBeGreaterThan(0);
        expect(st.vel, `${id} vel`).toBeLessThanOrEqual(1);
        expect(st.dur, `${id} dur`).toBeGreaterThan(0);
        expect(Math.abs(st.pan), `${id} pan`).toBeLessThanOrEqual(0.45);
      }
      // FM + PSG layering: at least one FM and one PSG voice per combat cue (UI cues may be FM-only).
      if (!id.startsWith('ui_')) {
        const kinds = SFX_BANK[id].steps.map((st) => PATCH_BANK[st.patch]!.kind);
        expect(kinds, `${id} FM`).toContain('fm');
        expect(kinds, `${id} PSG`).toContain('psg');
      }
    }
    // Signature layers: rail pierce shrieks highest, buckshot fires twice.
    const top = (id: SfxId): number => Math.max(...SFX_BANK[id].steps.map((st) => st.note));
    expect(top('evol_rail_pierce')).toBeGreaterThan(top('evol_buckshot_blast'));
    expect(top('evol_rail_pierce')).toBeGreaterThan(top('proc_arc_chain'));
    expect(SFX_BANK.evol_buckshot_blast.steps.filter((st) => st.patch === 'sfx_scatter_thump').map((st) => st.at)).toEqual([0, 0.075]);
    expect(SFX_BANK.weapon_level_max.steps.filter((st) => st.patch === 'sfx_brass_stab').map((st) => st.note).slice(0, 4)).toEqual([86, 90, 93, 98]);
    expect(SFX_BANK.bomb_score_emp.steps.some((st) => st.patch === 'sfx_chime')).toBe(true);
    expect(SFX_BANK.bomb_napalm_barrage.steps.some((st) => st.patch === 'psg_roar')).toBe(true);
  });
});

const V05_NEW_SFX_IDS: readonly SfxId[] = [
  'shot_seeker',
  'shot_seeker_hi',
  'shot_seeker_max',
  'shot_flamer',
  'shot_flamer_hi',
  'shot_flamer_max',
  'shot_spread_max',
  'shot_flame_max',
  'shot_beam_max',
  'pickup_power_near',
  'weapon_level_up_hi',
  'kill_crunch_max',
  'proc_wildfire_arc',
  'aoe_inferno_blast',
  'aoe_volt_blast',
  'aoe_breach_blast',
  'aoe_buckshot_blast',
  'boon_picked',
  'hammer_picked',
  'sector_start',
  'miniboss_caution',
  'victory_flyoff',
  'boss_enrage',
  'boss_wind_cue',
  'player_chilled',
];

const V05_NEW_PATCHES: readonly string[] = [
  'sfx_seeker',
  'sfx_flamer_roar',
  'psg_flamer_crackle',
  'psg_flamer_boil',
  'sfx_beam_prism_hi',
  'sfx_shot_spread_max',
  'sfx_radar_ping',
  'sfx_mach_climb',
  'sfx_wind_whistle',
  'sfx_frost_chime',
];

describe('v0.5 WT1C — 5-Weapon 3-Band Escalation, Fire Shark Flamer, Hades Progression, Klaxon Ducking & AoE SFX', () => {
  const sdb = (gain: number): number => 20 * Math.log10(gain);

  it('registers all v0.4/v0.5 SfxIds in SFX_BANK with valid patches, bounds, timings & finite audible stereo PCM', () => {
    const bankKeys = Object.keys(SFX_BANK) as SfxId[];
    for (const id of V05_NEW_SFX_IDS) {
      expect(bankKeys, id).toContain(id);
      const def = SFX_BANK[id];
      expect(def.id).toBe(id);
      expect(def.steps.length, `${id} non-empty`).toBeGreaterThanOrEqual(2);
      expect(def.priority, `${id} does not encroach on PRIORITY_PROTECTED`).toBeLessThan(PRIORITY_PROTECTED);
      expect(def.steps.some((st) => st.pan === 0), `${id} has centered step for pan law`).toBe(true);
      for (const st of def.steps) {
        expect(PATCH_BANK[st.patch], `${id} → ${st.patch}`).toBeDefined();
        expect(st.vel, `${id} vel`).toBeGreaterThan(0);
        expect(st.vel, `${id} vel <= 1`).toBeLessThanOrEqual(1);
        expect(st.dur, `${id} dur > 0`).toBeGreaterThan(0);
        expect(Math.abs(st.pan), `${id} pan <= 0.45`).toBeLessThanOrEqual(MAX_EVENT_PAN);
      }

      const core = makeCore();
      core.triggerSfx(id);
      const { L, R } = renderStereo(core, SR);
      for (const [ch, buf] of [['L', L], ['R', R]] as const) {
        const s = stats(buf);
        expect(s.finite, `${id}.${ch} finite`).toBe(true);
        expect(s.peak, `${id}.${ch} bounded`).toBeLessThanOrEqual(1);
        expect(s.rms, `${id}.${ch} audible`).toBeGreaterThan(0.001);
      }
    }

    // All new v0.4/v0.5 patches exist in PATCH_BANK and render finite, bounded, audible waveforms.
    for (const name of V05_NEW_PATCHES) {
      const patch = PATCH_BANK[name];
      expect(patch, name).toBeDefined();
      const core = makeCore();
      core.noteOn(patch!.kind === 'psg' ? 6 : 0, name, 69, 1);
      const s = stats(renderFrames(core, SR / 2, 'music'));
      expect(s.finite, name).toBe(true);
      expect(s.peak, `${name} bounded`).toBeLessThanOrEqual(1);
      expect(s.rms, `${name} audible`).toBeGreaterThan(0.001);
    }

    // Signature timings and musical profiles.
    const span = (id: SfxId): number => Math.max(...SFX_BANK[id].steps.map((st) => st.at + st.dur));
    expect(span('sector_start')).toBeCloseTo(0.18, 6);
    expect(span('miniboss_caution')).toBeCloseTo(0.45, 6);
    expect(SFX_BANK.miniboss_caution.steps.filter((st) => st.patch === 'sfx_radar_ping')).toHaveLength(2);
    expect(SFX_BANK.hammer_picked.steps.some((st) => st.patch === 'anvil_clang')).toBe(true);
    expect(SFX_BANK.hammer_picked.steps.filter((st) => st.patch === 'sfx_brass_stab').length).toBeGreaterThanOrEqual(3);
  });

  it('routes wpn_seeker and wpn_flamer shots across 3 bands (Lv 1–2 / Lv 3–4 / Lv 5–6) & 5-step weapon_level_up ladder', () => {
    expect(SEEKER_SHOT_COOLDOWN_S).toBe(0.09);
    expect(FLAMER_SHOT_COOLDOWN_S).toBe(0.09);

    for (const [weapon, base, hi, max] of [
      ['wpn_seeker', 'shot_seeker', 'shot_seeker_hi', 'shot_seeker_max'],
      ['wpn_flamer', 'shot_flamer', 'shot_flamer_hi', 'shot_flamer_max'],
    ] as const) {
      let prevGain = 0;
      for (const value of [1, 2, 3, 4, 5, 6]) {
        const res = sfxForEvent(ev('player_shot_fired', { weapon, value }))!;
        const expectedId = value >= 5 ? max : value >= 3 ? hi : base;
        expect(res.id, `${weapon} Lv${value}`).toBe(expectedId);
        expect(res.pitch, `${weapon} Lv${value} P1 pitch`).toBe(0);
        expect(res.gain, `${weapon} Lv${value} gain`).toBeCloseTo(shotTierGain(value), 9);
        expect(res.gain, `${weapon} Lv${value} strictly rising`).toBeGreaterThan(prevGain);
        expect(sdb(res.gain), `${weapon} Lv${value} <= +2 dB`).toBeLessThanOrEqual(MAX_SHOT_BOOST_DB + 1e-9);
        prevGain = res.gain;
      }
      // Hi/Max layers enrich the base cue while keeping the same cooldown.
      expect(SFX_BANK[hi].steps.length).toBeGreaterThan(SFX_BANK[base].steps.length);
      expect(SFX_BANK[hi].cooldown).toBe(SFX_BANK[base].cooldown);
      expect(SFX_BANK[max].cooldown).toBe(SFX_BANK[base].cooldown);
      // P2 keeps the +2 semitone detune.
      expect(sfxForEvent(ev('player_shot_fired', { weapon, value: 2, pilot: 1 }))?.pitch).toBe(2);
    }

    // Seeker layers FM chirp + PSG thruster whoosh; Flamer layers Alg 1 furnace roar + 16-bit LFSR crackle/boil.
    expect(SFX_BANK.shot_seeker.steps.map((st) => PATCH_BANK[st.patch]!.kind)).toEqual(['fm', 'psg']);
    expect(SFX_BANK.shot_flamer.steps.map((st) => st.patch)).toEqual(['sfx_flamer_roar', 'psg_flamer_crackle']);
    expect(SFX_BANK.shot_flamer_max.steps.map((st) => st.patch)).toEqual([
      'sfx_flamer_roar',
      'sfx_flamer_roar',
      'psg_flamer_boil',
    ]);

    // 5-step ascending weapon_level_up ladder: Lv2 (+0), Lv3 (+2), Lv4 (+5), Lv5 (weapon_level_up_hi +7), Lv6 (weapon_level_max +12).
    expect(sfxForEvent(ev('weapon_level_up', { kind: 'level', value: 2 }))).toMatchObject({ id: 'weapon_level_up', pitch: 0 });
    expect(sfxForEvent(ev('weapon_level_up', { kind: 'level', value: 3 }))).toMatchObject({ id: 'weapon_level_up', pitch: 2 });
    expect(sfxForEvent(ev('weapon_level_up', { kind: 'level', value: 4 }))).toMatchObject({ id: 'weapon_level_up', pitch: 5 });
    expect(sfxForEvent(ev('weapon_level_up', { kind: 'level', value: 5 }))).toMatchObject({ id: 'weapon_level_up_hi', pitch: 7 });
    expect(sfxForEvent(ev('weapon_level_up', { kind: 'level', value: 6 }))).toMatchObject({ id: 'weapon_level_max', pitch: 0 });
    expect(sfxForEvent(ev('weapon_level_up', { kind: 'max', value: 6 }))).toMatchObject({ id: 'weapon_level_max', pitch: 0 });
  });

  it('sustained 2-second 2P Lv 6 firing stays strictly <= 6 / 25 active SFX voices with finite bounded stereo peak <= 1.0 across ALL 6 weapons', () => {
    const weapons = WEAPON_PLANE_ORDER;
    const ticks = 120; // 2.0 seconds @ 60 Hz
    const framesPerTick = Math.round(SR / 60);

    for (const weapon of weapons) {
      const router = new SfxRouter();
      const core = makeCore();
      let peakVoices = 0;
      let peakAbs = 0;
      let allFinite = true;

      for (let t = 0; t < ticks; t++) {
        const now = t / 60;
        const routed = router.route(
          [
            ev('player_shot_fired', { weapon, value: 6, pilot: 0, xFx: 20_000 }),
            ev('player_shot_fired', { weapon, value: 6, pilot: 1, xFx: 50_000 }),
          ],
          now,
        );
        for (const tr of routed.triggers) {
          core.triggerSfx(tr.sfx, tr.gain, tr.pitch, tr.pan);
        }
        // Step 1 tick in 128-frame quanta so mid-tick staggered steps are measured at true peak!
        let remaining = framesPerTick;
        while (remaining > 0) {
          const n = Math.min(128, remaining);
          core.render(n);
          for (let i = 0; i < n; i++) {
            const sL = core.sfxL[i] as number;
            const sR = core.sfxR[i] as number;
            if (!Number.isFinite(sL) || !Number.isFinite(sR)) {
              allFinite = false;
            }
            const absL = Math.abs(sL);
            const absR = Math.abs(sR);
            if (absL > peakAbs) peakAbs = absL;
            if (absR > peakAbs) peakAbs = absR;
          }
          let activeSfx = 0;
          for (let v = SFX_VOICE_FIRST; v < VOICE_COUNT; v++) {
            if (core.voices[v]?.active) activeSfx++;
          }
          if (activeSfx > peakVoices) peakVoices = activeSfx;
          remaining -= n;
        }
      }

      expect(peakVoices, `${weapon} 2P Lv 6 2s sustained peak voices <= 6 / 25`).toBeLessThanOrEqual(6);
      expect(peakVoices, `${weapon} 2P Lv 6 audible (> 0 voices)`).toBeGreaterThan(0);
      expect(allFinite, `${weapon} 2P Lv 6 2s sustained stereo samples all finite`).toBe(true);
      expect(peakAbs, `${weapon} 2P Lv 6 2s sustained stereo peak <= 1.0`).toBeLessThanOrEqual(1.0);
      expect(peakAbs, `${weapon} 2P Lv 6 2s sustained stereo non-silent (> 0)`).toBeGreaterThan(0);
    }
  });

  it('throttles aoe_pulse cues at 75 ms (priority 2) and routes proc_wildfire_arc under global 2/100ms proc cap', () => {
    expect(AOE_PULSE_COOLDOWN_S).toBe(0.075);
    expect(aoePulseSfxForKind('inferno_blast')).toBe('aoe_inferno_blast');
    expect(aoePulseSfxForKind('volt_blast')).toBe('aoe_volt_blast');
    expect(aoePulseSfxForKind('breach_blast')).toBe('aoe_breach_blast');
    expect(aoePulseSfxForKind('buckshot_blast')).toBe('aoe_buckshot_blast');
    expect(procSfxForKind('wildfire_arc')).toBe('proc_wildfire_arc');

    const r = new SfxRouter();
    const first = r.route([ev('aoe_pulse', { kind: 'inferno_blast', pilot: 0 })], 1.0);
    expect(first.triggers).toHaveLength(1);
    expect(first.triggers[0]).toMatchObject({ sfx: 'aoe_inferno_blast', priority: 2 });
    // Throttled within 75 ms for same pilot
    expect(r.route([ev('aoe_pulse', { kind: 'inferno_blast', pilot: 0 })], 1.04).triggers).toHaveLength(0);
    // Allowed again at >= 75 ms
    expect(r.route([ev('aoe_pulse', { kind: 'inferno_blast', pilot: 0 })], 1.08).triggers).toHaveLength(1);

    // Wildfire arc shares the global 2 / 100 ms proc window cap.
    const rp = new SfxRouter();
    expect(rp.route([ev('evolution_proc', { kind: 'wildfire_arc' })], 2.0).triggers.map((t) => t.sfx)).toEqual([
      'proc_wildfire_arc',
    ]);
    expect(rp.route([ev('evolution_proc', { kind: 'wildfire_arc' })], 2.02).triggers.map((t) => t.sfx)).toEqual([
      'proc_wildfire_arc',
    ]);
    expect(rp.route([ev('evolution_proc', { kind: 'wildfire_arc' })], 2.04).triggers).toEqual([]);
  });

  it('routes all new Hades progression, boss mechanics & arcade presentation AudioSimEvents cleanly and obeys stereo pan law', () => {
    const cases: ReadonlyArray<readonly [AudioSimEvent, SfxId]> = [
      [ev('boon_picked'), 'boon_picked'],
      [ev('hammer_picked'), 'hammer_picked'],
      [ev('miniboss_warning'), 'miniboss_caution'],
      [ev('victory_flyoff'), 'victory_flyoff'],
      [ev('sector_start'), 'sector_start'],
      [ev('boss_enrage'), 'boss_enrage'],
      [ev('boss_wind_cue'), 'boss_wind_cue'],
      [ev('player_chilled'), 'player_chilled'],
    ];
    for (const [event, expectedId] of cases) {
      expect(sfxForEvent(event)?.id, `${event.type}:${event.kind ?? ''}`).toBe(expectedId);
    }
    // beam_cancelled is an intentional silent VFX/sim event.
    expect(sfxForEvent(ev('beam_cancelled'))).toBeNull();

    // Pan law: xFx = 0 stays centered, xFx = W pans to +0.45, xFx = 1 pans to ~ -0.45.
    const panCases: readonly AudioSimEvent['type'][] = [
      'boon_picked',
      'hammer_picked',
      'miniboss_warning',
      'victory_flyoff',
      'sector_start',
      'boss_enrage',
      'boss_wind_cue',
      'player_chilled',
    ];
    for (const type of panCases) {
      expect(new SfxRouter().route([ev(type, { xFx: 0 })], 0).triggers[0]?.pan, `${type} xFx=0`).toBe(0);
      expect(new SfxRouter().route([ev(type, { xFx: AUDIO_PLAYFIELD_W_FX })], 0).triggers[0]?.pan, `${type} xFx=W`).toBeCloseTo(
        MAX_EVENT_PAN,
        6,
      );
      expect(new SfxRouter().route([ev(type, { xFx: 1 })], 0).triggers[0]?.pan, `${type} xFx=1`).toBeCloseTo(-MAX_EVENT_PAN, 3);
    }

    // player_chilled respects per-pilot cooldown so cryo zone edges never spam.
    const r = new SfxRouter();
    expect(r.route([ev('player_chilled', { pilot: 0 }), ev('player_chilled', { pilot: 0 })], 1).triggers).toHaveLength(1);
    expect(r.route([ev('player_chilled', { pilot: 1 })], 1.05).triggers).toHaveLength(1);
    expect(r.route([ev('player_chilled', { pilot: 0 })], 1.1).triggers).toHaveLength(0);
    expect(r.route([ev('player_chilled', { pilot: 0 })], 1.3).triggers).toHaveLength(1);
  });

  it('applies −6 dB / 1.5 s music ducking to SFX_BANK.boss_warning klaxon', () => {
    expect(BOSS_WARNING_DUCK).toEqual({ db: -6, hold: 1.5 });
    expect(SFX_BANK.boss_warning.duck).toEqual({ db: -6, hold: 1.5 });
    const r = new SfxRouter();
    const res = r.route([ev('boss_warning')], 2.5);
    expect(res.triggers.map((t) => t.sfx)).toEqual(['boss_warning']);
    expect(res.ducks).toEqual([{ db: -6, hold: 1.5 }]);
  });

  it('makes the reactor the strongest attack in the destruction sequence at 48 kHz', () => {
    const core = makeCore();
    core.triggerSfx('boss_defeat_chain');
    const { L, R } = renderStereo(core, SR * 84 / 60);
    const attack = (tick: number): number => {
      const start = tick * SR / 60;
      const end = start + SR / 10;
      return Math.hypot(stats(L.subarray(start, end)).rms, stats(R.subarray(start, end)).rms);
    };
    expect(attack(76)).toBeGreaterThan(Math.max(...[0, 20, 36, 52, 64].map(attack)));
  });

  it('holds Core clear for the large banner, independent of batch order, ring reuse and audio time', () => {
    for (const reverse of [false, true]) {
      const r = new SfxRouter();
      const defeat = { type: 'boss_defeated' as const, xFx: AUDIO_PLAYFIELD_W_FX };
      const clear = { type: 'sector_cleared' as const, pan: -0.3 };
      const batch = reverse ? [clear, defeat] : [defeat, clear];
      const first = r.route(batch, 10, { tick: 100, age: 0 });
      expect(first.triggers).toMatchObject([{ sfx: 'boss_impact', pan: MAX_EVENT_PAN }]);
      expect(first.ducks).toEqual([{ db: -6, hold: 2.6 }]);
      defeat.xFx = 0;
      clear.pan = 0;
      expect(r.route(batch, 10, { tick: 100, age: 0 }).triggers).toEqual([]);
      expect(r.route([], 90, { tick: 108, age: 0 }).triggers).toEqual([]);
      expect(r.route([], 90, { tick: 176, age: 68 }).triggers).toMatchObject([{ sfx: 'boss_reactor', pan: MAX_EVENT_PAN }]);
      expect(r.route([], 90, { tick: 183, age: 75 }).triggers).toEqual([]);
      expect(r.route([], 90, { tick: 184, age: 76 }).triggers).toMatchObject([{ sfx: 'sector_clear', pan: -0.3 }]);
      expect(r.hasPendingWreck).toBe(false);
      expect(r.route([], 90, { tick: 185, age: 76 }).triggers).toEqual([]);
    }
  });

  it('keeps previews, no-boss clears and retreats independent of live wrecks', () => {
    const r = new SfxRouter();
    expect(r.route([ev('boss_defeated')], 0).triggers).toMatchObject([{ sfx: 'boss_defeat_chain' }]);
    expect(r.route([ev('sector_cleared')], 1, null).triggers).toMatchObject([{ sfx: 'sector_clear' }]);
    expect(r.route([ev('sector_cleared', { kind: 'timeout' })], 2).triggers).toMatchObject([{ sfx: 'sector_retreat' }]);
    expect(r.hasPendingWreck).toBe(false);
    expect(r.route([], 3, { tick: 100, age: 68 }).triggers).toEqual([]);
  });

  it('drops the remaining wreck sounds on reset, abort, or skipping out of clear grace', () => {
    for (const action of ['reset', 'clearPendingDelayed', 'skip'] as const) {
      const r = new SfxRouter();
      r.route([ev('boss_defeated'), ev('sector_cleared'), ev('graze')], 0, { tick: 1, age: 0 });
      expect(r.hasPendingWreck).toBe(true);
      if (action === 'skip') r.route([], 0, null);
      else r[action]();
      expect(r.hasPendingWreck).toBe(false);
      expect(r.route([ev('graze')], 0.01).triggers).toHaveLength(action === 'reset' ? 1 : 0);
      expect(r.route([], 2, { tick: 77, age: 68 }).triggers).toEqual([]);
      expect(r.route([], 3, { tick: 85, age: 76 }).triggers).toEqual([]);
    }
  });

  it('WT1-Rem sector_start SFX routes cleanly once per eligible sector start (campaign & drop-in seg 0 tick 1, never boss practice)', () => {
    const r = new SfxRouter();
    const res = r.route([ev('sector_start', { kind: 'sec_1_emerald_foothills', value: 0 })], 1.0);
    expect(res.triggers.map((t) => t.sfx)).toEqual(['sector_start']);
    // Respects cooldown so duplicate emissions on the same tick cannot double-fire.
    const dup = r.route([ev('sector_start', { kind: 'sec_1_emerald_foothills', value: 0 })], 1.01);
    expect(dup.triggers).toEqual([]);
  });
});
