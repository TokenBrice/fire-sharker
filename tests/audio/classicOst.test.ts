import { describe, expect, it } from 'vitest';
import { FmSynthCore, PSG_MUSIC_CHANNEL } from '@audio/fmCore';
import { PATCH_BANK } from '@audio/patches';
import {
  Sequencer,
  compileStreamTrack,
  type SequencerSink,
} from '@audio/sequencer';
import { SFX_BANK } from '@audio/sfx';
import {
  BGM_CLASSIC_GAMEOVER,
  BGM_CLASSIC_S1,
  BGM_CLASSIC_S2,
  BGM_CLASSIC_S3,
  BGM_CLASSIC_S4,
  BGM_CLASSIC_S5,
  BGM_CLASSIC_VICTORY,
  CLASSIC_FM_PATCHES,
  CLASSIC_PSG_ENVELOPES,
  FIRE_SHARK_TICK_RATE_HZ,
} from '@audio/tracks/classic';
import {
  CLASSIC_TRACK_IDS,
  TRACK_REGISTRY,
  getTrackDef,
} from '@audio/tracks/registry';
import {
  isStreamTrack,
  type FmStreamTrackDef,
  type TrackId,
} from '@audio/types';

const SR = 48_000;

function makeClassicCore(): FmSynthCore {
  const core = new FmSynthCore(SR, { patches: PATCH_BANK, sfx: SFX_BANK });
  core.handleMessage({ type: 'registerPatches', patches: CLASSIC_FM_PATCHES });
  return core;
}

interface StreamRenderResult {
  readonly L: Float32Array;
  readonly R: Float32Array;
  readonly fmNoteOns: number;
  readonly psgUpdates: number;
  readonly finalPosition: number;
}

function renderStreamTrack(
  track: FmStreamTrackDef,
  seconds: number,
  tempoScale = 1,
): StreamRenderResult {
  const core = makeClassicCore();
  let now = 0;
  let fmNoteOns = 0;
  let psgUpdates = 0;
  const sink: SequencerSink = {
    noteOn: (channel, patch, note, velocity, pan, time) => {
      fmNoteOns++;
      core.handleMessage({ type: 'noteOn', time, channel, patch, note, velocity, pan });
    },
    noteOff: (channel, time) => {
      core.handleMessage({ type: 'noteOff', time, channel });
    },
    pitch: (channel, note, time) => {
      core.handleMessage({ type: 'pitch', time, channel, note });
    },
    psgNoise: (att, time, divider) => {
      psgUpdates++;
      core.handleMessage(
        divider === undefined
          ? { type: 'psgNoise', time, att }
          : { type: 'psgNoise', time, att, divider },
      );
    },
    cancelAll: () => {
      core.handleMessage({ type: 'allNotesOff', scope: 'music', clearQueue: true });
    },
  };
  const seq = new Sequencer(sink, () => now, { timers: null });
  seq.setTempoScale(tempoScale);
  seq.register(track);
  seq.play(track.id);

  const total = Math.round(seconds * SR);
  const L = new Float32Array(total);
  const R = new Float32Array(total);
  const block = Math.round(0.025 * SR);
  let pos = 0;
  while (pos < total) {
    seq.tick();
    const n = Math.min(block, total - pos);
    core.render(n);
    L.set(core.musicL.subarray(0, n), pos);
    R.set(core.musicR.subarray(0, n), pos);
    pos += n;
    now += n / SR;
  }
  return { L, R, fmNoteOns, psgUpdates, finalPosition: seq.position };
}

function bufferStats(buf: Float32Array): { rms: number; peak: number; finite: boolean } {
  let sum = 0;
  let peak = 0;
  let finite = true;
  for (let i = 0; i < buf.length; i++) {
    const x = buf[i] as number;
    if (!Number.isFinite(x)) finite = false;
    sum += x * x;
    const ax = Math.abs(x);
    if (ax > peak) peak = ax;
  }
  return { rms: Math.sqrt(sum / buf.length), peak, finite };
}

describe('Authentic 1990 Fire Shark (Mega Drive) Classic OST', () => {
  it('registers all 7 Classic TrackIds in TRACK_REGISTRY as genuine FmStreamTrackDef tracks (never Core aliases)', () => {
    const expectedIds: readonly TrackId[] = [
      'bgm_classic_s1',
      'bgm_classic_s2',
      'bgm_classic_s3',
      'bgm_classic_s4',
      'bgm_classic_s5',
      'bgm_classic_victory',
      'bgm_classic_gameover',
    ];
    expect(CLASSIC_TRACK_IDS).toEqual(expectedIds);

    const coreAliases: readonly TrackId[] = [
      'bgm_sector1',
      'bgm_sector2',
      'bgm_sector3',
      'bgm_sector4',
      'bgm_sector5',
      'bgm_sector6',
      'bgm_victory',
      'bgm_gameover',
    ];

    const seenDefs = new Set<unknown>();
    for (const id of expectedIds) {
      const def = TRACK_REGISTRY[id];
      expect(def, id).toBeDefined();
      expect(getTrackDef(id), id).toBe(def);
      expect(def.id, id).toBe(id);
      expect(isStreamTrack(def), `${id} must be FmStreamTrackDef`).toBe(true);
      expect(seenDefs.has(def), `${id} must be unique`).toBe(false);
      seenDefs.add(def);

      for (const coreId of coreAliases) {
        expect(def, `${id} must not alias ${coreId}`).not.toBe(TRACK_REGISTRY[coreId]);
      }

      if (isStreamTrack(def)) {
        expect(def.tickRateHz).toBeCloseTo(FIRE_SHARK_TICK_RATE_HZ, 4);
        const compiled = compileStreamTrack(def);
        expect(compiled.events.length, id).toBeGreaterThan(100);
        for (const patchName of def.patchTable) {
          expect(CLASSIC_FM_PATCHES[patchName], `${id} missing patch ${patchName}`).toBeDefined();
        }
      }
    }

    expect(TRACK_REGISTRY.bgm_classic_s1).toBe(BGM_CLASSIC_S1);
    expect(TRACK_REGISTRY.bgm_classic_s2).toBe(BGM_CLASSIC_S2);
    expect(TRACK_REGISTRY.bgm_classic_s3).toBe(BGM_CLASSIC_S3);
    expect(TRACK_REGISTRY.bgm_classic_s4).toBe(BGM_CLASSIC_S4);
    expect(TRACK_REGISTRY.bgm_classic_s5).toBe(BGM_CLASSIC_S5);
    expect(TRACK_REGISTRY.bgm_classic_victory).toBe(BGM_CLASSIC_VICTORY);
    expect(TRACK_REGISTRY.bgm_classic_gameover).toBe(BGM_CLASSIC_GAMEOVER);
  });

  it('bgm_classic_s1 opening FM3 melody matches the exact Fire Shark G-minor theme (G -> D -> F -> G -> Bb -> ... within ±25 cents)', () => {
    const compiled = compileStreamTrack(BGM_CLASSIC_S1);
    const fm3Notes = compiled.events
      .filter((e): e is Extract<typeof e, { kind: 'noteOn' }> => e.kind === 'noteOn' && e.channel === 2)
      .slice(0, 13);

    expect(fm3Notes).toHaveLength(13);

    // Hardware YM2612 formula: f = (F_num * 7_600_489) / (144 * 2^(21 - block)).
    // Opening FM3 riff in G minor: G4, D4, F4, G4, Bb4, Bb4, Bb4, A4, Bb4, A4, G4, F4, G4.
    const expectedMidi = [67, 62, 65, 67, 70, 70, 70, 69, 70, 69, 67, 65, 67];
    for (let i = 0; i < expectedMidi.length; i++) {
      const actualMidi = (fm3Notes[i] as (typeof fm3Notes)[number]).note;
      const targetMidi = expectedMidi[i] as number;
      const centsError = Math.abs((actualMidi - targetMidi) * 100);
      expect(centsError, `FM3 note #${i} (actual MIDI ${actualMidi.toFixed(2)} vs ${targetMidi})`).toBeLessThanOrEqual(25);
    }
  });

  it('all 5 stage tracks have valid seamless musical loops (25s-120s), and Victory & Game Over are distinct non-empty tracks', () => {
    const stageTracks: readonly FmStreamTrackDef[] = [
      BGM_CLASSIC_S1,
      BGM_CLASSIC_S2,
      BGM_CLASSIC_S3,
      BGM_CLASSIC_S4,
      BGM_CLASSIC_S5,
    ];
    for (const track of stageTracks) {
      expect(track.loopMode, track.id).toBe('loop');
      expect(track.loopStartTick, track.id).toBeGreaterThanOrEqual(0);
      expect(track.loopStartTick, track.id).toBeLessThan(track.loopEndTick);
      const loopDurS = (track.loopEndTick - track.loopStartTick) / track.tickRateHz;
      expect(loopDurS, `${track.id} loop duration ${loopDurS.toFixed(1)}s`).toBeGreaterThanOrEqual(25);
      expect(loopDurS, `${track.id} loop duration ${loopDurS.toFixed(1)}s`).toBeLessThanOrEqual(120);
      expect(track.fmNotes.length / 6, track.id).toBeGreaterThan(200);
      expect((track.psgNoise?.length ?? 0) / 2, track.id).toBeGreaterThan(50);
    }

    // Victory ("In the Blue Sky", t06) vs Game Over / Continue ("Try Again", t07)
    expect(BGM_CLASSIC_VICTORY.loopMode).toBe('once');
    expect(BGM_CLASSIC_VICTORY.thenTrack).toBe('bgm_hangar');
    expect(BGM_CLASSIC_VICTORY.fmNotes.length).toBeGreaterThan(600);
    expect(BGM_CLASSIC_GAMEOVER.loopMode).toBe('loop');
    expect(BGM_CLASSIC_GAMEOVER.loopStartTick).toBeLessThan(BGM_CLASSIC_GAMEOVER.loopEndTick);
    expect(BGM_CLASSIC_GAMEOVER.fmNotes.length).toBeGreaterThan(300);
    expect(BGM_CLASSIC_VICTORY.fmNotes.slice(0, 60)).not.toEqual(BGM_CLASSIC_GAMEOVER.fmNotes.slice(0, 60));
  });

  it('renders 2 seconds of clean, audible stereo audio through headless FmSynthCore + Sequencer for every Classic track', () => {
    const allClassic: readonly FmStreamTrackDef[] = [
      BGM_CLASSIC_S1,
      BGM_CLASSIC_S2,
      BGM_CLASSIC_S3,
      BGM_CLASSIC_S4,
      BGM_CLASSIC_S5,
      BGM_CLASSIC_VICTORY,
      BGM_CLASSIC_GAMEOVER,
    ];

    for (const track of allClassic) {
      const r = renderStreamTrack(track, 2.0);
      expect(r.fmNoteOns, `${track.id} FM noteOns`).toBeGreaterThan(10);
      expect(r.psgUpdates, `${track.id} PSG3 updates`).toBeGreaterThan(0);

      for (const [chName, buf] of [['L', r.L], ['R', r.R]] as const) {
        const s = bufferStats(buf);
        expect(s.finite, `${track.id}.${chName} finite`).toBe(true);
        expect(s.peak, `${track.id}.${chName} peak <= 1`).toBeLessThanOrEqual(1.0);
        expect(s.rms, `${track.id}.${chName} RMS > 0.01`).toBeGreaterThan(0.01);
      }
    }
  });

  it('wraps seamlessly across loopEndTick -> loopStartTick with continuous audible audio and zero NaN/clipping', () => {
    // Render bgm_classic_gameover across its full 787-tick cycle (13.24s) + 1.5s into loop 2
    const fullCyclePlusWrapS = (BGM_CLASSIC_GAMEOVER.loopEndTick / FIRE_SHARK_TICK_RATE_HZ) + 1.5;
    const r = renderStreamTrack(BGM_CLASSIC_GAMEOVER, fullCyclePlusWrapS);
    expect(r.finalPosition).toBeGreaterThanOrEqual(BGM_CLASSIC_GAMEOVER.loopStartTick);
    expect(r.finalPosition).toBeLessThan(BGM_CLASSIC_GAMEOVER.loopEndTick);

    // Inspect the 2-second window straddling the loop wrap boundary
    const wrapFrame = Math.round((BGM_CLASSIC_GAMEOVER.loopEndTick / FIRE_SHARK_TICK_RATE_HZ) * SR);
    const windowStart = Math.max(0, wrapFrame - SR);
    const windowEnd = Math.min(r.L.length, wrapFrame + SR);
    const postStart = wrapFrame + Math.round(0.1 * SR);
    const postEnd = Math.min(r.L.length, wrapFrame + Math.round(1.1 * SR));

    const straddle = bufferStats(r.L.subarray(windowStart, windowEnd));
    const postWrap = bufferStats(r.L.subarray(postStart, postEnd));
    expect(straddle.finite).toBe(true);
    expect(straddle.peak).toBeLessThanOrEqual(1.0);
    expect(postWrap.finite).toBe(true);
    expect(postWrap.peak).toBeLessThanOrEqual(1.0);
    expect(postWrap.rms).toBeGreaterThan(0.01);

    // Also verify wrap position arithmetic on a stage track (bgm_classic_s1) via fast-forward starvation skip
    let now = 0;
    const wrappedEvents: number[] = [];
    const seq = new Sequencer(
      {
        noteOn: (_ch, _p, _n, _v, _pan, t) => wrappedEvents.push(t),
        noteOff: () => undefined,
        cancelAll: () => undefined,
      },
      () => now,
      { timers: null },
    );
    seq.register(BGM_CLASSIC_S1);
    seq.play('bgm_classic_s1');
    // Jump clock to 0.15s before loopEndTick, then step at 25ms intervals across the boundary
    const endSec = BGM_CLASSIC_S1.loopEndTick / FIRE_SHARK_TICK_RATE_HZ;
    now = endSec - 0.15;
    seq.tick();
    const posBefore = seq.position;
    expect(posBefore).toBeLessThan(BGM_CLASSIC_S1.loopEndTick);
    wrappedEvents.length = 0;
    for (let step = 1; step <= 20; step++) {
      now = endSec - 0.15 + step * 0.025;
      seq.tick();
    }
    expect(seq.position).toBeGreaterThanOrEqual(BGM_CLASSIC_S1.loopStartTick);
    expect(seq.position).toBeLessThan(BGM_CLASSIC_S1.loopStartTick + 60);
    expect(wrappedEvents.length).toBeGreaterThan(0);
  });

  it('supports live FM pitch updates without envelope retrigger, direct SN76489 PSG3 noise, pause/resume, and tempoScale', () => {
    // 1. Live pitch bend without envelope retrigger
    const core = makeClassicCore();
    core.noteOn(2, 'classic_fm_00', 67, 1);
    core.render(2400); // 50 ms into the note
    const ageBefore = core.voices[2]!.age;
    const incBefore = core.voices[2]!.op4.inc;
    core.handleMessage({ type: 'pitch', time: 0, channel: 2, note: 74 }); // bend up a fifth
    const ageAfter = core.voices[2]!.age;
    const incAfter = core.voices[2]!.op4.inc;
    expect(ageAfter).toBe(ageBefore);
    expect(incAfter).toBeGreaterThan(incBefore * 1.45);
    expect(incAfter).toBeLessThan(incBefore * 1.55);

    // 2. Direct SN76489 PSG3 noise attenuation ladder on music voice 6
    core.handleMessage({ type: 'allNotesOff', scope: 'music', clearQueue: true });
    core.render(2400);
    core.handleMessage({ type: 'psgNoise', time: 0, att: 0 });
    core.render(1024);
    const loud = bufferStats(core.musicL.subarray(0, 1024));
    expect(core.voices[PSG_MUSIC_CHANNEL]!.active).toBe(true);
    expect(loud.rms).toBeGreaterThan(0.05);

    core.handleMessage({ type: 'psgNoise', time: 0, att: 8 });
    core.render(1024);
    const mid = bufferStats(core.musicL.subarray(0, 1024));
    expect(mid.rms).toBeGreaterThan(0.005);
    expect(mid.rms).toBeLessThan(loud.rms * 0.35);

    core.handleMessage({ type: 'psgNoise', time: 0, att: 15 });
    expect(core.voices[PSG_MUSIC_CHANNEL]!.active).toBe(false);
    core.render(512);
    const silent = bufferStats(core.musicL.subarray(0, 512));
    expect(silent.rms).toBe(0);

    // 3. Pause / resume / stop / tempoScale on stream track
    let clock = 0;
    let cancelled = 0;
    const noteTimes: number[] = [];
    const seq = new Sequencer(
      {
        noteOn: (_c, _p, _n, _v, _pan, t) => noteTimes.push(t),
        noteOff: () => undefined,
        cancelAll: () => {
          cancelled++;
        },
      },
      () => clock,
      { timers: null },
    );
    seq.register(BGM_CLASSIC_S1);
    seq.play('bgm_classic_s1');
    clock = 0.2;
    seq.tick();
    const posAtPause = seq.position;
    expect(posAtPause).toBeGreaterThan(0);

    seq.pause();
    expect(seq.state).toBe('paused');
    expect(cancelled).toBeGreaterThan(0);

    // Advance clock 5 seconds while paused — resume must NOT burst-catch-up missed ticks
    clock = 5.2;
    noteTimes.length = 0;
    seq.resume();
    expect(seq.state).toBe('playing');
    expect(seq.position).toBeLessThan(posAtPause + 15);
    for (const t of noteTimes) {
      expect(t).toBeGreaterThanOrEqual(5.2);
    }

    // tempoScale speeds up tick rate proportionally
    seq.stop();
    expect(seq.state).toBe('stopped');
    const normal = renderStreamTrack(BGM_CLASSIC_S2, 1.0, 1.0);
    const fast = renderStreamTrack(BGM_CLASSIC_S2, 1.0, 1.25);
    expect(fast.finalPosition).toBeGreaterThan(normal.finalPosition);

    // Verify all 5 PSG drum envelopes are non-empty and end at attenuation 15
    expect(CLASSIC_PSG_ENVELOPES).toHaveLength(5);
    for (const env of CLASSIC_PSG_ENVELOPES) {
      expect(env.length % 2).toBe(0);
      expect(env[env.length - 1]).toBe(15);
    }
  });
});
