import { describe, expect, it } from 'vitest';
import { FmSynthCore } from '@audio/fmCore';
import { PATCH_BANK } from '@audio/patches';
import { hitTierGain, SFX_BANK, SfxRouter } from '@audio/sfx';
import type { AudioSimEvent } from '@audio/types';
import type { WeaponId } from '@content/types';
import { WEAPONS } from '@content/weapons';
import { createDefaultSettingsV4 } from '@platform/storageV4';

const SR = 48_000;
const TICKS = 120; // Two seconds contain whole periods for every admitted volley cadence.
const { masterVolume, sfxVolume } = createDefaultSettingsV4();

// Stereo RMS at the saved gains before Web Audio compression. The 12 s R128
// measurements use FFmpeg offline, keeping the test suite independent of it.
function render(events: (tick: number) => AudioSimEvent[]) {
  const router = new SfxRouter();
  const synth = new FmSynthCore(SR, { patches: PATCH_BANK, sfx: SFX_BANK });
  let sum = 0;
  let peak = 0;
  let voices = 0;
  for (let tick = 0; tick < TICKS; tick++) {
    for (const t of router.route(events(tick), tick / 60).triggers) {
      synth.triggerSfx(t.sfx, t.gain, t.pitch, t.pan);
    }
    for (let left = SR / 60; left > 0; left -= 128) {
      const n = Math.min(128, left);
      synth.render(n);
      voices = Math.max(voices, synth.voices.filter(v => v.active).length);
      for (let i = 0; i < n; i++) {
        const l = synth.sfxL[i]! * masterVolume * sfxVolume;
        const r = synth.sfxR[i]! * masterVolume * sfxVolume;
        sum += l * l + r * r;
        peak = Math.max(peak, Math.abs(l), Math.abs(r));
      }
    }
  }
  return { db: 10 * Math.log10(sum / (2 * TICKS * SR / 60)), peak, voices };
}

function held(level: number, ...weapons: WeaponId[]) {
  const shots = weapons.map((weapon, pilot) => ({
    type: 'player_shot_fired' as const, weapon, pilot, value: level,
    xFx: weapons.length === 1 ? 34_560 : pilot === 0 ? 20_000 : 50_000,
  }));
  return render(tick => shots.filter(s => tick % WEAPONS[s.weapon].tiers[level - 1]!.cooldownTicks === 0));
}

describe('48 kHz weapon mix', () => {
  it('builds through all six levels at actual volley rates and keeps Seeker within 3 dB RMS of Torch', () => {
    expect(SFX_BANK.shot_flame_max.steps).toMatchObject([
      { patch: 'kick_fm' }, { patch: 'sfx_flak_pop' }, { patch: 'psg_metal' },
    ]);
    const previous = new Map<WeaponId, number>();
    for (let level = 1; level <= 6; level++) {
      for (const { id } of Object.values(WEAPONS)) {
        const { db, voices } = held(level, id);
        const label = `${id} Lv${level}`;
        expect(voices, label).toBeLessThanOrEqual(3);
        expect(db, label).toBeGreaterThan(previous.get(id) ?? -40);
        expect(db, label).toBeLessThan(-30);
        previous.set(id, db);
      }
      expect(Math.abs(previous.get('wpn_flame')! - previous.get('wpn_seeker')!)).toBeLessThan(3);
    }
  });

  it('leaves headroom for attacks with synchronized Torch, Seeker and Spread volleys', () => {
    const teams = [
      ['wpn_flame', 'wpn_flame'], ['wpn_flame', 'wpn_seeker'],
      ['wpn_seeker', 'wpn_seeker'], ['wpn_spread', 'wpn_spread'],
      ['wpn_chakram', 'wpn_chakram'],
    ] as const;
    for (const team of teams) {
      for (const level of [5, 6]) {
        const mix = held(level, ...team);
        expect(mix.voices).toBe(6);
        expect(mix.peak).toBeLessThan(10 ** (-10 / 20)); // compressor threshold
      }
    }
  });

  it('keeps borrowed top-tier proc voices near their original level at ten triggers/s', () => {
    for (const [kind, originalDb] of [['plasma_burst', -37.5], ['swarm_echo', -37.8], ['prism_refract', -39.1]] as const) {
      const { db } = render(t => t % 6 === 0 ? [{ type: 'evolution_proc', kind }] : []);
      expect(Math.abs(db - originalDb), kind).toBeLessThan(1);
    }
  });
});

describe('impact articulation', () => {
  const hit = { type: 'enemy_hit', value: 42, chain: 6, armored: true, xFx: 69_120 } as const;

  it('softens only admitted repeats per pilot and restores contact on surface, target, gap and reset', () => {
    const router = new SfxRouter();
    const first = { sfx: 'hit_armored', gain: hitTierGain(6), pitch: 0, pan: 0.45 };
    expect(router.route([hit], 0).triggers).toMatchObject([first]);
    expect(router.route([{ ...hit, value: 71 }], 0.01).triggers).toEqual([]);
    const [repeat, partner] = router.route([hit, { ...hit, pilot: 1 }], 8 / 60).triggers;
    expect(partner).toMatchObject(first);
    expect(repeat!.gain).toBeLessThan(first.gain);
    expect(repeat!.pan).toBe(first.pan);
    const [next, secondPilot] = router.route([hit, { ...hit, pilot: 1 }], 0.2).triggers;
    expect(next!.pitch).not.toBe(repeat!.pitch);
    expect(next!.gain).not.toBe(repeat!.gain);
    expect(next!.pitch).not.toBe(secondPilot!.pitch);
    expect(router.route([{ type: 'boss_attack_cue', kind: 'charge_warn' }], 0.2).triggers)
      .toMatchObject([{ sfx: 'boss_beam_charge', pitch: 0, gain: 1 }]);
    const core = { ...hit, armored: false };
    expect(router.route([core], 0.21).triggers).toMatchObject([{ ...first, sfx: 'hit_core' }]);
    expect(router.route([hit], 0.25).triggers).toMatchObject([first]);
    expect(router.route([{ ...hit, value: 71 }], 0.3).triggers).toMatchObject([first]);
    expect(router.route([{ ...hit, value: 71 }], 0.6).triggers).toMatchObject([first]);
    router.reset();
    expect(router.route([{ ...hit, value: 71 }], 0.67).triggers).toMatchObject([first]);
  });

  it.each([true, false])('reduces a sustained impact bed by 4–7 dB without muting it (armor %s)', armored => {
    const bed = render(() => [{ ...hit, armored }]);
    const fresh = render(t => [{ ...hit, armored, value: t + 1 }]);
    expect(fresh.db - bed.db).toBeGreaterThan(4);
    expect(fresh.db - bed.db).toBeLessThan(7);
  });
});

it('BUG-88: the router never emits non-finite pan, gain or pitch', () => {
  const triggers = new SfxRouter().route([
    { type: 'player_shot_fired', weapon: 'wpn_seeker', value: Number.NaN, pan: Number.NaN },
    { type: 'enemy_hit', chain: Number.NaN, xFx: Number.NaN },
    { type: 'pickup_collected', kind: 'medal', chain: Number.NaN, pan: Number.POSITIVE_INFINITY },
  ], 1).triggers;
  expect(triggers.length).toBeGreaterThan(0);
  for (const t of triggers) {
    expect([t.gain, t.pitch, t.pan].every(Number.isFinite), t.sfx).toBe(true);
    expect(Math.abs(t.pan)).toBeLessThanOrEqual(1);
  }
});
