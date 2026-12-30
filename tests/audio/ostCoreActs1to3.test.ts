import { describe, expect, it } from 'vitest';
import { MUSIC_VOICE_COUNT } from '@audio/fmCore';
import { PATCH_BANK } from '@audio/patches';
import { MAX_TEMPO_SCALE, MIN_TEMPO_SCALE, Sequencer, compileTrack, type SequencerSink } from '@audio/sequencer';
import { BGM_DEBRIEF } from '@audio/tracks/debrief';
import {
  ALL_TRACK_IDS,
  CLASSIC_TRACK_IDS,
  CORE_TRACK_IDS,
  TRACK_REGISTRY,
  getTrackDef,
  trackForBoss,
  trackForSector,
} from '@audio/tracks/registry';
import { BGM_BOSS1, BGM_SECTOR1 } from '@audio/tracks/sector1';
import { BGM_SECTOR2 } from '@audio/tracks/sector2';
import { BGM_SECTOR3 } from '@audio/tracks/sector3';
import { BGM_SECTOR4 } from '@audio/tracks/sector4';
import { BGM_SECTOR5 } from '@audio/tracks/sector5';
import { BGM_SECTOR6 } from '@audio/tracks/sector6';
import { BGM_SECTOR7 } from '@audio/tracks/sector7';
import { BGM_SECTOR8 } from '@audio/tracks/sector8';
import { BGM_SECTOR9 } from '@audio/tracks/sector9';
import { BGM_SECTOR10 } from '@audio/tracks/sector10';
import { BGM_BOSS_ACT, BGM_BOSS_OTAKEBI, BGM_BOSS_SOVEREIGN } from '@audio/tracks/bosses';
import { BGM_GAMEOVER, BGM_TITLE, BGM_VICTORY } from '@audio/tracks/ui';
import type { FmPatch, TrackData, TrackId } from '@audio/types';
import {
  BIOME_PATCHES,
  SR,
  makeCore,
  pitchClasses,
  renderFrames,
  renderFullTrack,
  renderThroughSequencer,
  scale,
  stats,
  trackSignature,
  type TrackRender,
} from './harness';

const OPENING_SECONDS = 3;

/** Normal-speed DSP bounds over the first 3 s of a render, so a silent opening cannot hide behind later energy. */
function expectOpeningDsp(id: TrackId, r: TrackRender): void {
  // `TrackRender.ons` counts the whole render, so count the opening attacks in a sequencer-only pass.
  let now = 0;
  let ons = 0;
  const seq = new Sequencer(
    {
      noteOn: (_channel, _patch, _note, _velocity, _pan, time) => {
        if (time < OPENING_SECONDS) ons++;
      },
      noteOff: () => undefined,
      cancelAll: () => undefined,
    },
    () => now,
    { timers: null },
  );
  seq.register(getTrackDef(id));
  seq.play(id);
  for (; now < OPENING_SECONDS; now += 0.025) seq.tick();
  expect(ons, `${id} opening noteOns`).toBeGreaterThan(10);

  const frames = OPENING_SECONDS * SR;
  for (const [ch, buf] of [['L', r.L], ['R', r.R]] as const) {
    expect(buf.length, `${id}.${ch} covers the opening`).toBeGreaterThanOrEqual(frames);
    const s = stats(buf.subarray(0, frames));
    expect(s.finite, `${id}.${ch} opening finite`).toBe(true);
    expect(s.peak, `${id}.${ch} opening headroom <= 0.95`).toBeLessThanOrEqual(0.95);
    expect(s.rms, `${id}.${ch} opening audible`).toBeGreaterThan(0.02);
  }
}

const SECTOR1_SET_TRACKS = ['bgm_sector1', 'bgm_boss1', 'bgm_debrief'] as const;

describe('FM-rock tracks', () => {
  const cases: [string, TrackData, number, string, number, number, Set<number>][] = [
    // id, track, bpm, key, intro bars, loop bars, allowed pitch classes
    ['bgm_sector1', BGM_SECTOR1, 144, 'D minor', 4, 16, scale('D', 'E', 'F', 'G', 'A', 'Bb', 'C', 'C#')],
    ['bgm_boss1', BGM_BOSS1, 160, 'E Phrygian', 2, 8, scale('E', 'F', 'G', 'A', 'B', 'C', 'D', 'Bb', 'F#')],
    ['bgm_debrief', BGM_DEBRIEF, 118, 'A minor', 0, 8, scale('A', 'B', 'C', 'D', 'E', 'F', 'G', 'G#')],
  ];

  it.each(cases)('%s compiles with the specified tempo, key, form and in-key notes', (id, track, bpm, key, intro, loop, allowed) => {
    expect(track.id).toBe(id);
    expect(track.bpm).toBe(bpm);
    expect(track.key).toBe(key);
    const c = compileTrack(track);
    expect(c.loopStart).toBe(intro * 16);
    expect(c.totalSteps - c.loopStart).toBe(loop * 16);
    for (const ch of track.channels) expect(ch.channel).toBeLessThan(MUSIC_VOICE_COUNT);
    let notes = 0;
    for (const step of c.byStep) {
      for (const n of step) {
        expect(PATCH_BANK[n.patch], n.patch).toBeDefined();
        notes++;
      }
    }
    expect(notes).toBeGreaterThan(loop * 16);
    for (const pc of pitchClasses(track)) expect(allowed.has(pc), `pitch class ${pc}`).toBe(true);
  });

  it('every voice channel is used (bass, lead, brass, chords, kick, snare, PSG)', () => {
    for (const track of [BGM_SECTOR1, BGM_BOSS1, BGM_DEBRIEF]) {
      const used = new Set(compileTrack(track).byStep.flatMap((s) => s.map((n) => n.channel)));
      expect([...used].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    }
  });

  it('renders a 96-step Sector 1 pass offline: finite, bounded, energetic', () => {
    const c = compileTrack(BGM_SECTOR1);
    const core = makeCore();
    const spb = Math.round(c.stepDur * SR);
    let sum = 0;
    let n = 0;
    let peak = 0;
    let firstBadSample = -1;
    for (let st = 0; st < 96; st++) {
      for (const note of c.byStep[st] ?? []) {
        core.handleMessage({
          type: 'noteOn',
          time: 0,
          channel: note.channel,
          patch: note.patch,
          note: note.note,
          velocity: note.vel,
          pan: note.pan,
          duration: note.steps * c.stepDur,
        });
      }
      const buf = renderFrames(core, spb);
      for (const x of buf) {
        if (firstBadSample < 0 && !Number.isFinite(x)) firstBadSample = n;
        peak = Math.max(peak, Math.abs(x));
        sum += x * x;
        n++;
      }
    }
    expect(firstBadSample, 'first non-finite sample').toBe(-1);
    expect(peak).toBeLessThanOrEqual(1);
    expect(Math.sqrt(sum / n)).toBeGreaterThan(0.05);
  });

  it.each(SECTOR1_SET_TRACKS)('%s stays within strict DSP bounds through Sequencer + FmSynth', (id) => {
    expectOpeningDsp(id, renderThroughSequencer(getTrackDef(id), OPENING_SECONDS));
  });
});

/** id, track, bpm, key, stepsPerBar, intro bars, loop bars, in-key pitch classes. */
const WT3C_TRACKS: readonly [
  TrackId,
  TrackData,
  number,
  string,
  12 | 16,
  number,
  number,
  Set<number>,
][] = [
  ['bgm_sector2', BGM_SECTOR2, 134, 'D minor', 12, 4, 16, scale('D', 'E', 'F', 'G', 'A', 'Bb', 'C', 'C#')],
  ['bgm_sector3', BGM_SECTOR3, 146, 'F# Phrygian', 16, 2, 16, scale('F#', 'G', 'A', 'B', 'C#', 'D', 'E')],
  ['bgm_sector4', BGM_SECTOR4, 142, 'E Phrygian dominant', 16, 2, 16, scale('E', 'F', 'G#', 'A', 'B', 'C', 'D')],
  ['bgm_boss_act', BGM_BOSS_ACT, 160, 'C Phrygian', 16, 4, 16, scale('C', 'Db', 'D', 'Eb', 'F', 'G', 'Ab', 'Bb', 'B')],
];

describe('WT3C — Act I & Act II YM2612 FM-Rock OST', () => {
  it('registry wires the real compositions for bgm_sector2/3/4 & bgm_boss_act while W4C slots are now dedicated tracks', () => {
    expect(getTrackDef('bgm_sector2')).toBe(BGM_SECTOR2);
    expect(getTrackDef('bgm_sector3')).toBe(BGM_SECTOR3);
    expect(getTrackDef('bgm_sector4')).toBe(BGM_SECTOR4);
    expect(getTrackDef('bgm_boss_act')).toBe(BGM_BOSS_ACT);
    expect(trackForSector('sec_2_azure_armada')).toBe('bgm_sector2');
    expect(trackForSector('sec_3_foundry_rail')).toBe('bgm_sector3');
    expect(trackForSector('sec_4_scorched_dune')).toBe('bgm_sector4');
    expect(trackForBoss('boss_s2_dreadnought')).toBe('bgm_boss_act');
    expect(trackForBoss('boss_s4_twin_leviathan')).toBe('bgm_boss_act');
    expect(trackForBoss('boss_s3_rail_fortress')).toBe('bgm_boss1');
    // W4C slots are dedicated compositions now — never aliases of the Act I / II tracks.
    expect(getTrackDef('bgm_sector5').id).toBe('bgm_sector5');
    expect(trackSignature(getTrackDef('bgm_sector5'))).not.toBe(trackSignature(BGM_SECTOR1));
    expect(trackSignature(getTrackDef('bgm_sector6'))).not.toBe(trackSignature(BGM_SECTOR1));
    expect(trackSignature(getTrackDef('bgm_boss_otakebi'))).not.toBe(trackSignature(BGM_BOSS1));
    expect(trackSignature(getTrackDef('bgm_title'))).not.toBe(trackSignature(BGM_DEBRIEF));
    expect(getTrackDef('bgm_victory')).toMatchObject({ id: 'bgm_victory', loopMode: 'once', thenTrack: 'bgm_debrief' });
    expect(getTrackDef('bgm_gameover')).toMatchObject({ id: 'bgm_gameover', loopMode: 'once', thenTrack: 'bgm_debrief' });
    expect(getTrackDef('bgm_sector2')).not.toBe(getTrackDef('bgm_sector5'));
    expect(getTrackDef('bgm_boss_act')).not.toBe(getTrackDef('bgm_boss_otakebi'));
  });

  it('bgm_sector2 is a 12/8 march while S3 / S4 / Act Boss are 4/4, each with distinct tempo, key, form and section channelPatches', () => {
    /** Exact form per track: intro name, intro / B-section `channelPatches`, loop section names. */
    interface WT3CForm {
      readonly intro: string;
      readonly introPatches: Readonly<Record<number, string>> | undefined;
      readonly loop: readonly string[];
      readonly bPatches: Readonly<Record<number, string>>;
    }
    const form: Readonly<Record<'bgm_sector2' | 'bgm_sector3' | 'bgm_sector4' | 'bgm_boss_act', WT3CForm>> = {
      bgm_sector2: {
        intro: 'intro_fanfare',
        introPatches: { 1: 'brass_fanfare' },
        loop: ['loop_A_gallop', 'loop_B_overdrive'],
        bPatches: { 0: 'bass_overdrive', 1: 'brass_fanfare', 2: 'pad_shimmer', 3: 'ep_tine' },
      },
      bgm_sector3: { intro: 'intro_klaxon', introPatches: undefined, loop: ['loop_A_train', 'loop_B_soar'], bPatches: { 2: 'brass_fanfare' } },
      bgm_sector4: {
        intro: 'intro_sirocco',
        introPatches: undefined,
        loop: ['loop_A_caravan', 'loop_B_mirage'],
        bPatches: { 1: 'horn_naval', 2: 'reed_phrygian', 3: 'pad_shimmer' },
      },
      bgm_boss_act: {
        intro: 'intro_tension',
        introPatches: { 1: 'brass_fanfare' },
        loop: ['loop_A_relentless', 'loop_B_double_time'],
        bPatches: { 2: 'brass_fanfare', 3: 'bell_arctic' },
      },
    };
    for (const [id, track, bpm, key, spb, introBars, loopBars] of WT3C_TRACKS) {
      const f = form[id as keyof typeof form];
      expect(track.id).toBe(id);
      expect(track.bpm).toBe(bpm);
      expect(track.key).toBe(key);
      expect(track.stepsPerBar).toBe(spb);
      const c = compileTrack(track);
      expect(c.stepsPerBar).toBe(spb);
      expect(c.bpm).toBe(bpm);
      expect(c.stepDur).toBeCloseTo(60 / bpm / (spb / 4), 9);
      expect(c.loopStart).toBe(introBars * spb);
      expect(c.totalSteps).toBe((introBars + loopBars) * spb);
      // Intro + exactly two named loop sections (A / B), with the documented section patch swaps.
      expect(track.intro.map((s) => s.name)).toEqual([f.intro]);
      expect(track.loop.map((s) => s.name)).toEqual(f.loop);
      expect(track.intro[0]?.channelPatches).toEqual(f.introPatches);
      const b = track.loop[1];
      expect(b?.channelPatches).toEqual(f.bPatches);
      // Every B-section override really changes the channel's default patch.
      for (const [ch, patch] of Object.entries(f.bPatches)) {
        expect(track.channels.find((cdef) => cdef.channel === Number(ch))?.patch).not.toBe(patch);
      }
      // The B section is a real composition: every channel's A pattern is re-voiced / re-written.
      const aPatterns = track.loop[0]?.patterns ?? {};
      const bPatterns = b?.patterns ?? {};
      expect(Object.keys(bPatterns).map(Number).sort()).toEqual(Object.keys(aPatterns).map(Number).sort());
      for (const ch of Object.keys(aPatterns).map(Number)) expect(bPatterns[ch], `${id} loop ch${ch}`).not.toBe(aPatterns[ch]);
    }
    // 12/8 gallop: 12 tokens per bar, 3 steps per dotted-quarter beat.
    expect(BGM_SECTOR2.stepsPerBar).toBe(12);
    expect(compileTrack(BGM_SECTOR2).stepDur).toBeCloseTo(60 / 134 / 3, 9);
    expect(new Set(WT3C_TRACKS.map(([, , bpm]) => bpm)).size).toBe(4);
    expect(new Set(WT3C_TRACKS.map(([, , , key]) => key)).size).toBe(4);
  });

  it('every new track is in-key, uses all 7 music voices, references only existing patches, and the 4 compositions are non-aliased', () => {
    for (const [id, track, , , , , , allowed] of WT3C_TRACKS) {
      for (const pc of pitchClasses(track)) expect(allowed.has(pc), `${id} pitch class ${pc}`).toBe(true);
      const used = new Set(compileTrack(track).byStep.flatMap((s) => s.map((n) => n.channel)));
      expect([...used].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
      for (const ch of track.channels) expect(ch.channel).toBeLessThan(MUSIC_VOICE_COUNT);
      for (const section of [...track.intro, ...track.loop]) {
        for (const [ch, override] of Object.entries(section.channelPatches ?? {})) {
          expect(PATCH_BANK[override ?? ''], `${id}/${section.name} ch${ch} → ${override}`).toBeDefined();
          expect(track.channels.find((c) => c.channel === Number(ch))?.patch, `${id}/${section.name} ch${ch}`).not.toBe(override);
        }
      }
      for (const step of compileTrack(track).byStep) {
        for (const n of step) expect(PATCH_BANK[n.patch], `${id} → ${n.patch}`).toBeDefined();
      }
      // Every composition leans on the new multi-biome patch set.
      const usedPatches = new Set(compileTrack(track).byStep.flatMap((s) => s.map((n) => n.patch)));
      const fresh = BIOME_PATCHES.filter((p) => usedPatches.has(p));
      expect(fresh.length, `${id} new patches`).toBeGreaterThanOrEqual(4);
    }
    // Collectively the OST exercises all 9 new patches.
    const allUsed = new Set(WT3C_TRACKS.flatMap(([, t]) => compileTrack(t).byStep.flatMap((s) => s.map((n) => n.patch))));
    for (const p of BIOME_PATCHES) expect(allUsed.has(p), `patch ${p} used`).toBe(true);
    // Non-aliased: unique signatures across the 4 new tracks AND the 3 pre-existing compositions.
    const signatures = [...WT3C_TRACKS.map(([, t]) => trackSignature(t)), trackSignature(BGM_SECTOR1), trackSignature(BGM_BOSS1), trackSignature(BGM_DEBRIEF)];
    expect(new Set(signatures).size).toBe(signatures.length);
  });

  it.each(WT3C_TRACKS)(
    'renders multiple seconds of %s through Sequencer + FmSynth: finite, |sample| <= 1, healthy RMS, non-clipping',
    (id, track) => {
      const c = compileTrack(track);
      const r = renderThroughSequencer(track, 9);
      expectOpeningDsp(id, r);
      expect(r.ons).toBeGreaterThan(100);
      // The 9 s pass leaves the intro and enters the loop.
      expect(r.position).toBeGreaterThan(c.loopStart);
      for (const [name, buf] of [['L', r.L], ['R', r.R]] as const) {
        const s = stats(buf);
        expect(s.finite, `${id}.${name} finite`).toBe(true);
        expect(s.peak, `${id}.${name} bounded`).toBeLessThanOrEqual(1);
        expect(s.peak, `${id}.${name} non-clipping headroom`).toBeLessThanOrEqual(0.9);
        expect(s.rms, `${id}.${name} healthy RMS`).toBeGreaterThan(0.02);
        // Dynamic, not a single sustained block: every 1 s window is audible.
        for (let sec = 0; sec < 9; sec++) {
          const w = stats(buf.subarray(sec * SR, (sec + 1) * SR));
          expect(w.rms, `${id}.${name} second ${sec}`).toBeGreaterThan(0.02);
        }
      }
    },
  );

  it.each(WT3C_TRACKS)('%s: every section (including every channelPatches override) renders finite, bounded, audible PCM across a full pass', (id, track) => {
    const sections = renderFullTrack(track);
    expect(sections.map((s) => s.name)).toEqual([...track.intro, ...track.loop].map((s) => s.name));
    for (const s of sections) {
      expect(s.notes, `${id}/${s.name} notes`).toBeGreaterThan(40);
      expect(s.rms, `${id}/${s.name} audible`).toBeGreaterThan(0.05);
      expect(s.peak, `${id}/${s.name} bounded`).toBeLessThanOrEqual(0.95);
    }
  });

  it('bgm_boss_act escalates cleanly with setTempoScale(1.15): faster steps AND note-offs, finite, bounded, healthy', () => {
    const base = renderThroughSequencer(BGM_BOSS_ACT, 6, 1);
    const fast = renderThroughSequencer(BGM_BOSS_ACT, 6, 1.15);
    // Step rate scales by the tempo factor (the sequencer gets ~15% further in the same wall time).
    expect(fast.position / base.position).toBeGreaterThan(1.12);
    expect(fast.position / base.position).toBeLessThan(1.18);
    expect(fast.ons).toBeGreaterThan(base.ons);
    // Bass note-on spacing AND note-off (key-down) time both track the scaled step length
    // (the 12 ms articulation gate stays constant).
    const gate = 0.012;
    const stepDur = 60 / 160 / 4;
    const stepDelta = (r: TrackRender): number => (r.onTimes[1] as number) - (r.onTimes[0] as number);
    expect(stepDelta(base)).toBeCloseTo(2 * stepDur, 6);
    expect(stepDelta(fast) / stepDelta(base)).toBeCloseTo(1 / 1.15, 3);
    const keyDown = (r: TrackRender): number => (r.offTimes[0] as number) - (r.onTimes[0] as number);
    expect(keyDown(base)).toBeCloseTo(2 * stepDur - gate, 6);
    expect(keyDown(fast)).toBeCloseTo((2 * stepDur) / 1.15 - gate, 6);
    expect(keyDown(fast)).toBeLessThan(keyDown(base));
    // The escalated render stays finite, bounded, non-clipping and energetic.
    for (const [name, buf] of [['L', fast.L], ['R', fast.R]] as const) {
      const s = stats(buf);
      expect(s.finite, `tempo 1.15 ${name} finite`).toBe(true);
      expect(s.peak, `tempo 1.15 ${name} non-clipping`).toBeLessThanOrEqual(0.9);
      expect(s.rms, `tempo 1.15 ${name} healthy RMS`).toBeGreaterThan(0.02);
    }
    // Still clamped into the documented boss-phase escalation window.
    expect(MIN_TEMPO_SCALE).toBe(0.75);
    expect(MAX_TEMPO_SCALE).toBe(1.25);
  });

  it('all 9 new YM2612 patches render finite, bounded, audible and mutually distinct audio', () => {
    const low = new Set(['bass_overdrive', 'timpani_sub']);
    const signatures = new Set<string>();
    const renders = new Set<string>();
    for (const name of BIOME_PATCHES) {
      const patch = PATCH_BANK[name] as FmPatch;
      expect(patch.kind).toBe('fm');
      expect(patch.name).toBe(name);
      expect(patch.ops).toHaveLength(4);
      signatures.add(`${patch.alg}/${patch.fb}/${JSON.stringify(patch.ops)}`);
      const core = makeCore();
      core.noteOn(0, name, low.has(name) ? 36 : 60, 1);
      const buf = renderFrames(core, SR);
      const s = stats(buf);
      expect(s.finite, name).toBe(true);
      expect(s.peak, `${name} bounded`).toBeLessThanOrEqual(1);
      // Scaled with MUSIC_HEADROOM = 0.36 (pad_shimmer peak ~0.044).
      expect(s.peak, `${name} audible`).toBeGreaterThan(0.04);
      expect(s.rms, `${name} energy`).toBeGreaterThan(0.005);
      expect(s.zeroCrossings, `${name} tone`).toBeGreaterThan(0);
      renders.add(`${s.zeroCrossings}/${s.rms.toFixed(3)}`);
    }
    expect(signatures.size).toBe(BIOME_PATCHES.length);
    expect(renders.size).toBe(BIOME_PATCHES.length);
  });
});

/** id, track, bpm, key, intro bars, loop bars, in-key pitch classes. */
const WT4C_LOOP_TRACKS: readonly [
  TrackId,
  TrackData,
  number,
  string,
  number,
  number,
  Set<number>,
][] = [
  ['bgm_sector5', BGM_SECTOR5, 138, 'C# Dorian', 4, 16, scale('C#', 'D#', 'E', 'F#', 'G#', 'A#', 'B')],
  ['bgm_sector6', BGM_SECTOR6, 152, 'E minor', 4, 16, scale('E', 'F#', 'G', 'A', 'B', 'C', 'D')],
  ['bgm_boss_otakebi', BGM_BOSS_OTAKEBI, 168, 'E harmonic minor', 4, 16, scale('E', 'F#', 'G', 'A', 'B', 'C', 'D', 'D#')],
  ['bgm_title', BGM_TITLE, 128, 'C major', 4, 16, scale('C', 'D', 'E', 'F', 'G', 'A', 'B')],
];

/** One-shot stingers: id, track, minimum / maximum duration in seconds, in-key pitch classes. */
const WT4C_STINGERS: readonly [TrackId, TrackData, number, number, Set<number>][] = [
  ['bgm_victory', BGM_VICTORY, 4, 6, scale('D', 'E', 'F#', 'G', 'A', 'B', 'C#')],
  ['bgm_gameover', BGM_GAMEOVER, 3, 5, scale('E', 'F#', 'G', 'A', 'B', 'C', 'D')],
];

/** id, track, seconds rendered at normal speed. */
const WT4C_RENDERS: readonly (readonly [TrackId, TrackData, number])[] = [
  ...WT4C_LOOP_TRACKS.map(([id, track]) => [id, track, 8] as const),
  ['bgm_victory', BGM_VICTORY, 5],
  ['bgm_gameover', BGM_GAMEOVER, 4.5],
];

interface OnceRecorded {
  ons: number;
  readonly offs: number[];
}

function onceSink(): { sink: SequencerSink; rec: OnceRecorded } {
  const rec: OnceRecorded = { ons: 0, offs: [] };
  const sink: SequencerSink = {
    noteOn: () => {
      rec.ons++;
    },
    noteOff: (_channel, time) => {
      rec.offs.push(time);
    },
    cancelAll: () => undefined,
  };
  return { sink, rec };
}

describe('WT4C — Act III YM2612 FM-Rock OST (S5 / S6 / Otakebi / Title / Stingers)', () => {
  it('registry wires all 18 Core + 8 Classic TrackIds to dedicated, non-aliased compositions with unique signatures', () => {
    expect(CORE_TRACK_IDS).toHaveLength(18);
    expect(ALL_TRACK_IDS).toHaveLength(26);
    for (const id of ALL_TRACK_IDS) {
      expect(getTrackDef(id).id, id).toBe(id);
      expect(TRACK_REGISTRY[id], id).toBe(getTrackDef(id));
    }
    expect(getTrackDef('bgm_title')).toBe(BGM_TITLE);
    expect(getTrackDef('bgm_sector5')).toBe(BGM_SECTOR5);
    expect(getTrackDef('bgm_sector6')).toBe(BGM_SECTOR6);
    expect(getTrackDef('bgm_sector7')).toBe(BGM_SECTOR7);
    expect(getTrackDef('bgm_sector8')).toBe(BGM_SECTOR8);
    expect(getTrackDef('bgm_sector9')).toBe(BGM_SECTOR9);
    expect(getTrackDef('bgm_sector10')).toBe(BGM_SECTOR10);
    expect(getTrackDef('bgm_boss_otakebi')).toBe(BGM_BOSS_OTAKEBI);
    expect(getTrackDef('bgm_boss_sovereign')).toBe(BGM_BOSS_SOVEREIGN);
    expect(getTrackDef('bgm_victory')).toBe(BGM_VICTORY);
    expect(getTrackDef('bgm_gameover')).toBe(BGM_GAMEOVER);
    expect(trackForSector('sec_5_frostbound_perimeter')).toBe('bgm_sector5');
    expect(trackForSector('sec_6_sky_citadel')).toBe('bgm_sector6');
    expect(trackForSector('sec_7_volcanic_caldera')).toBe('bgm_sector7');
    expect(trackForSector('sec_8_tempest_trench')).toBe('bgm_sector8');
    expect(trackForSector('sec_9_iron_bastion')).toBe('bgm_sector9');
    expect(trackForSector('sec_10_apex_overlord')).toBe('bgm_sector10');
    expect(trackForBoss('boss_s6_otakebi')).toBe('bgm_boss_otakebi');
    expect(trackForBoss('boss_s10_crimson_sovereign')).toBe('bgm_boss_sovereign');
    // ZERO tracks share an identical pattern/signature hash across ALL 26 TrackIds.
    const signatures = ALL_TRACK_IDS.map((id) => trackSignature(getTrackDef(id)));
    expect(new Set(signatures).size).toBe(ALL_TRACK_IDS.length);
  });

  it('the three OST suites check the normal-speed opening of all 26 catalog tracks', () => {
    // The tables below drive the `expectOpeningDsp` cases in this file. ostCoreActs4to5 and classicOst
    // assert that their own render tables equal the other two shares.
    const covered = [
      ...SECTOR1_SET_TRACKS,
      ...WT3C_TRACKS.map(([id]) => id),
      ...WT4C_RENDERS.map(([id]) => id),
      ...CORE_TRACK_IDS.filter((id) => /^bgm_(?:sector(?:[7-9]|10)|boss_sovereign)$/.test(id)),
      ...CLASSIC_TRACK_IDS,
    ].sort();
    expect(covered).toEqual([...ALL_TRACK_IDS].sort());
    expect(covered).toEqual(Object.keys(TRACK_REGISTRY).sort());
  });

  it('each new track has its documented tempo, key, form and section channelPatches', () => {
    interface WT4CForm {
      readonly intro: string;
      readonly introPatches: Readonly<Record<number, string>> | undefined;
      readonly loop: readonly string[];
      readonly bPatches: Readonly<Record<number, string>>;
    }
    const form: Readonly<Record<'bgm_sector5' | 'bgm_sector6' | 'bgm_boss_otakebi' | 'bgm_title', WT4CForm>> = {
      bgm_sector5: {
        intro: 'intro_glacier',
        introPatches: undefined,
        loop: ['loop_A_perimeter', 'loop_B_aurora'],
        bPatches: { 1: 'brass_fanfare', 2: 'lead_shred', 3: 'bell_arctic' },
      },
      bgm_sector6: {
        intro: 'intro_ascent',
        introPatches: { 1: 'brass_fanfare' },
        loop: ['loop_A_citadel', 'loop_B_triumph'],
        bPatches: { 0: 'bass_slap', 2: 'horn_naval', 3: 'brass_fanfare' },
      },
      bgm_boss_otakebi: {
        intro: 'intro_otakebi',
        introPatches: { 1: 'brass_fanfare' },
        loop: ['loop_A_shred', 'loop_B_heroic'],
        bPatches: { 0: 'bass_slap', 2: 'brass_fanfare', 3: 'pad_shimmer' },
      },
      bgm_title: {
        intro: 'intro_march',
        introPatches: { 2: 'lead_shred' },
        loop: ['loop_A_attract', 'loop_B_sortie'],
        bPatches: { 1: 'lead_shred', 2: 'brass_fanfare', 3: 'pad_shimmer' },
      },
    };
    for (const [id, track, bpm, key, introBars, loopBars] of WT4C_LOOP_TRACKS) {
      const f = form[id as keyof typeof form];
      expect(track.id).toBe(id);
      expect(track.bpm).toBe(bpm);
      expect(track.key).toBe(key);
      expect(track.stepsPerBar).toBe(16);
      const c = compileTrack(track);
      expect(c.stepsPerBar).toBe(16);
      expect(c.bpm).toBe(bpm);
      expect(c.stepDur).toBeCloseTo(60 / bpm / 4, 9);
      expect(c.loopStart).toBe(introBars * 16);
      expect(c.totalSteps).toBe((introBars + loopBars) * 16);
      // Intro + exactly two named loop sections (A / B), with the documented section patch swaps.
      expect(track.intro.map((s) => s.name)).toEqual([f.intro]);
      expect(track.loop.map((s) => s.name)).toEqual(f.loop);
      expect(track.intro[0]?.channelPatches).toEqual(f.introPatches);
      const b = track.loop[1];
      expect(b?.channelPatches).toEqual(f.bPatches);
      // Every B-section override really changes the channel's default patch.
      for (const [ch, patch] of Object.entries(f.bPatches)) {
        expect(track.channels.find((cdef) => cdef.channel === Number(ch))?.patch).not.toBe(patch);
      }
      // The B section is a real composition: every channel's A pattern is re-voiced / re-written.
      const aPatterns = track.loop[0]?.patterns ?? {};
      const bPatterns = b?.patterns ?? {};
      expect(Object.keys(bPatterns).map(Number).sort()).toEqual(Object.keys(aPatterns).map(Number).sort());
      for (const ch of Object.keys(aPatterns).map(Number)) expect(bPatterns[ch], `${id} loop ch${ch}`).not.toBe(aPatterns[ch]);
    }
    expect(new Set(WT4C_LOOP_TRACKS.map(([, , bpm]) => bpm)).size).toBe(4);
    expect(new Set(WT4C_LOOP_TRACKS.map(([, , , key]) => key)).size).toBe(4);
  });

  it('every new track is in-key, uses all 7 music voices, references only existing patches and leans on the 9 new YM2612 patches', () => {
    for (const [id, track, , , , , allowed] of WT4C_LOOP_TRACKS) {
      for (const pc of pitchClasses(track)) expect(allowed.has(pc), `${id} pitch class ${pc}`).toBe(true);
      const used = new Set(compileTrack(track).byStep.flatMap((s) => s.map((n) => n.channel)));
      expect([...used].sort(), id).toEqual([0, 1, 2, 3, 4, 5, 6]);
      for (const ch of track.channels) expect(ch.channel).toBeLessThan(MUSIC_VOICE_COUNT);
      for (const section of [...track.intro, ...track.loop]) {
        for (const [ch, override] of Object.entries(section.channelPatches ?? {})) {
          expect(PATCH_BANK[override ?? ''], `${id}/${section.name} ch${ch} → ${override}`).toBeDefined();
          expect(track.channels.find((c) => c.channel === Number(ch))?.patch, `${id}/${section.name} ch${ch}`).not.toBe(override);
        }
      }
      for (const step of compileTrack(track).byStep) {
        for (const n of step) expect(PATCH_BANK[n.patch], `${id} → ${n.patch}`).toBeDefined();
      }
      const usedPatches = new Set(compileTrack(track).byStep.flatMap((s) => s.map((n) => n.patch)));
      const fresh = BIOME_PATCHES.filter((p) => usedPatches.has(p));
      expect(fresh.length, `${id} new patches`).toBeGreaterThanOrEqual(4);
    }
    for (const [id, track, , , allowed] of WT4C_STINGERS) {
      for (const pc of pitchClasses(track)) expect(allowed.has(pc), `${id} pitch class ${pc}`).toBe(true);
      const used = new Set(compileTrack(track).byStep.flatMap((s) => s.map((n) => n.channel)));
      expect([...used].sort(), id).toEqual([0, 1, 2, 3, 4, 5, 6]);
      for (const step of compileTrack(track).byStep) {
        for (const n of step) expect(PATCH_BANK[n.patch], `${id} → ${n.patch}`).toBeDefined();
      }
    }
    // The stingers lean on the new patch set too.
    const stingPatches = new Set(WT4C_STINGERS.flatMap(([, t]) => compileTrack(t).byStep.flatMap((s) => s.map((n) => n.patch))));
    expect(BIOME_PATCHES.filter((p) => stingPatches.has(p)).length).toBeGreaterThanOrEqual(4);
  });

  it.each(WT4C_RENDERS)('renders %s through Sequencer + FmSynth: finite, |sample| <= 1, peak <= 0.92, healthy RMS', (id, track, seconds) => {
    const r = renderThroughSequencer(track, seconds);
    expectOpeningDsp(id, r);
    expect(r.ons).toBeGreaterThan(40);
    for (const [name, buf] of [['L', r.L], ['R', r.R]] as const) {
      const s = stats(buf);
      expect(s.finite, `${id}.${name} finite`).toBe(true);
      expect(s.peak, `${id}.${name} |sample| <= 1`).toBeLessThanOrEqual(1);
      expect(s.peak, `${id}.${name} peak <= 0.92`).toBeLessThanOrEqual(0.92);
      expect(s.rms, `${id}.${name} healthy RMS`).toBeGreaterThan(0.02);
    }
  });

  it.each([
    ...WT4C_LOOP_TRACKS.map(([id, track]) => [id, track] as const),
    ...WT4C_STINGERS.map(([id, track]) => [id, track] as const),
  ])('%s: every section (including every channelPatches override) renders finite, bounded, audible PCM across a full pass', (id, track) => {
    const sections = renderFullTrack(track);
    expect(sections.map((s) => s.name)).toEqual([...track.intro, ...track.loop].map((s) => s.name));
    for (const s of sections) {
      expect(s.notes, `${id}/${s.name} notes`).toBeGreaterThan(20);
      expect(s.rms, `${id}/${s.name} audible`).toBeGreaterThan(0.05);
      expect(s.peak, `${id}/${s.name} bounded`).toBeLessThanOrEqual(0.95);
    }
  });

  it.each(WT4C_STINGERS)(
    '%s is a one-shot stinger that fires onTrackEnd strictly after the final noteOff and chains into bgm_debrief',
    (id, track, minSec, maxSec) => {
      expect(track.loopMode).toBe('once');
      expect(track.thenTrack).toBe('bgm_debrief');
      const c = compileTrack(track);
      const duration = c.totalSteps * c.stepDur;
      expect(duration).toBeGreaterThanOrEqual(minSec);
      expect(duration).toBeLessThanOrEqual(maxSec);

      let now = 0;
      const ended: TrackId[] = [];
      const endedAt: number[] = [];
      const { sink, rec } = onceSink();
      const seq = new Sequencer(sink, () => now, {
        timers: null,
        onTrackEnd: (e) => {
          ended.push(e);
          endedAt.push(now);
        },
      });
      seq.register(track);
      seq.register(BGM_DEBRIEF);
      seq.play(id);

      const totalNotes = c.byStep.reduce((a, s) => a + s.length, 0);
      let guard = 0;
      while (rec.offs.length < totalNotes && guard++ < 4000) {
        now += 0.02;
        seq.tick();
      }
      expect(rec.offs).toHaveLength(totalNotes);
      const lastOff = Math.max(...rec.offs.map((o) => o));

      // Just before the final noteOff passes: the stinger still rings, nothing has ended.
      now = lastOff - 0.002;
      seq.tick();
      expect(ended).toEqual([]);
      expect(seq.state).toBe('playing');
      expect(seq.currentTrack).toBe(id);

      // Just after the final noteOff passes: onTrackEnd fires once and chains into the Debrief.
      now = lastOff + 0.001;
      seq.tick();
      expect(ended).toEqual([id]);
      expect(endedAt[0]).toBeGreaterThanOrEqual(lastOff);
      expect(seq.currentTrack).toBe('bgm_debrief');
      expect(seq.state).toBe('playing');
    },
  );

  it('bgm_boss_otakebi escalates cleanly with setTempoScale(1.15): faster steps AND note-offs, finite, bounded, healthy', () => {
    const base = renderThroughSequencer(BGM_BOSS_OTAKEBI, 6, 1);
    const fast = renderThroughSequencer(BGM_BOSS_OTAKEBI, 6, 1.15);
    // Step rate scales by the tempo factor (the sequencer gets ~15% further in the same wall time).
    expect(fast.position / base.position).toBeGreaterThan(1.12);
    expect(fast.position / base.position).toBeLessThan(1.18);
    expect(fast.ons).toBeGreaterThan(base.ons);
    // Bass note-on spacing AND note-off (key-down) time both track the scaled step length.
    const stepDelta = (r: TrackRender): number => (r.onTimes[1] as number) - (r.onTimes[0] as number);
    expect(stepDelta(fast) / stepDelta(base)).toBeCloseTo(1 / 1.15, 3);
    const keyDown = (r: TrackRender): number => (r.offTimes[0] as number) - (r.onTimes[0] as number);
    expect(keyDown(fast)).toBeLessThan(keyDown(base));
    expect(keyDown(fast) / keyDown(base)).toBeCloseTo(1 / 1.15, 2);
    // The escalated render stays finite, bounded, non-clipping and energetic.
    for (const [name, buf] of [['L', fast.L], ['R', fast.R]] as const) {
      const s = stats(buf);
      expect(s.finite, `tempo 1.15 ${name} finite`).toBe(true);
      expect(s.peak, `tempo 1.15 ${name} peak <= 0.92`).toBeLessThanOrEqual(0.92);
      expect(s.rms, `tempo 1.15 ${name} healthy RMS`).toBeGreaterThan(0.02);
    }
    expect(MIN_TEMPO_SCALE).toBe(0.75);
    expect(MAX_TEMPO_SCALE).toBe(1.25);
  });
});
