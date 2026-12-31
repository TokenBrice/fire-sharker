import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CLASSIC_FM_HEADROOM,
  CLASSIC_PSG_DEFAULT_DIVIDER,
  CLASSIC_PSG_DEFAULT_GAIN,
  FmSynthCore,
  LFSR_SEED,
  PSG_CLOCK,
  PSG_MUSIC_CHANNEL,
  psgNoiseRate,
  sn76489NoiseDivider,
  sn76489NoiseHz,
  stepLfsr,
} from '@audio/fmCore';
import { PATCH_BANK } from '@audio/patches';
import {
  Sequencer,
  compileStreamTrack,
  type SequencerSink,
} from '@audio/sequencer';
import { SFX_BANK } from '@audio/sfx';
import { BGM_DEBRIEF } from '@audio/tracks/debrief';
import {
  BGM_CLASSIC_CLEAR,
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
  YM2612_PAL_CLOCK_HZ,
} from '@audio/tracks/classic';
import {
  CLASSIC_PSG_NOISE_CONTROL,
  FIRE_SHARK_TIMER_A,
  FIRE_SHARK_TIMER_A_LSB,
  FIRE_SHARK_TIMER_A_MSB,
} from '@audio/tracks/classic/classicPatches';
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
      if (time < seconds) fmNoteOns++;
      core.handleMessage({ type: 'noteOn', time, channel, patch, note, velocity, pan });
    },
    noteOff: (channel, time) => {
      core.handleMessage({ type: 'noteOff', time, channel });
    },
    pitch: (channel, note, time) => {
      core.handleMessage({ type: 'pitch', time, channel, note });
    },
    psgNoise: (att, time, divider, periodic) => {
      psgUpdates++;
      core.handleMessage({
        type: 'psgNoise',
        time,
        att,
        ...(divider === undefined ? {} : { divider }),
        ...(periodic === undefined ? {} : { periodic }),
      });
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
  it('registers all 8 Classic TrackIds in TRACK_REGISTRY as genuine FmStreamTrackDef tracks (never Core aliases)', () => {
    const expectedIds: readonly TrackId[] = [
      'bgm_classic_s1',
      'bgm_classic_s2',
      'bgm_classic_s3',
      'bgm_classic_s4',
      'bgm_classic_s5',
      'bgm_classic_clear',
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
    expect(TRACK_REGISTRY.bgm_classic_clear).toBe(BGM_CLASSIC_CLEAR);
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

    // Stage Clear / Carrier Landing (t07), Victory ("In the Blue Sky", t06), and Game Over / Continue ("Low Expectations", t1f)
    expect(BGM_CLASSIC_CLEAR.loopMode).toBe('loop');
    expect(BGM_CLASSIC_CLEAR.loopStartTick).toBeLessThan(BGM_CLASSIC_CLEAR.loopEndTick);
    expect(BGM_CLASSIC_CLEAR.fmNotes.length).toBeGreaterThan(300);
    expect(BGM_CLASSIC_VICTORY.loopMode).toBe('once');
    expect(BGM_CLASSIC_VICTORY.thenTrack).toBe('bgm_debrief');
    expect(BGM_CLASSIC_VICTORY.fmNotes.length).toBeGreaterThan(600);
    expect(BGM_CLASSIC_GAMEOVER.loopMode).toBe('once');
    expect(BGM_CLASSIC_GAMEOVER.loopStartTick).toBeLessThan(BGM_CLASSIC_GAMEOVER.loopEndTick);
    expect(BGM_CLASSIC_GAMEOVER.fmNotes.length).toBeGreaterThan(300);
    expect(BGM_CLASSIC_VICTORY.fmNotes.slice(0, 60)).not.toEqual(BGM_CLASSIC_CLEAR.fmNotes.slice(0, 60));
    expect(BGM_CLASSIC_VICTORY.fmNotes.slice(0, 60)).not.toEqual(BGM_CLASSIC_GAMEOVER.fmNotes.slice(0, 60));
    expect(BGM_CLASSIC_CLEAR.fmNotes.slice(0, 60)).not.toEqual(BGM_CLASSIC_GAMEOVER.fmNotes.slice(0, 60));
  });

  it('ends the Classic Game Over FM cue once, with no wrap or follow-up', () => {
    let now = 0;
    const ended: string[] = [];
    let attacks = 0;
    const seq = new Sequencer({
      noteOn: () => { attacks++; },
      noteOff() {},
      cancelAll() {},
    }, () => now, { timers: null, onTrackEnd: id => ended.push(id) });
    seq.register(BGM_CLASSIC_GAMEOVER);
    seq.play('bgm_classic_gameover');
    for (; now < 32; now += 0.025) seq.tick();
    expect(attacks).toBe(BGM_CLASSIC_GAMEOVER.fmNotes.length / 6);
    expect(ended).toEqual(['bgm_classic_gameover']);
    expect(seq.state).toBe('stopped');
  });

  it('renders 3 seconds of clean, audible stereo audio through headless FmSynthCore + Sequencer for every Classic track', () => {
    const allClassic: readonly FmStreamTrackDef[] = [
      BGM_CLASSIC_S1,
      BGM_CLASSIC_S2,
      BGM_CLASSIC_S3,
      BGM_CLASSIC_S4,
      BGM_CLASSIC_S5,
      BGM_CLASSIC_CLEAR,
      BGM_CLASSIC_VICTORY,
      BGM_CLASSIC_GAMEOVER,
    ];

    // The Core half of the catalog is covered in ostCoreActs1to3 and ostCoreActs4to5.
    expect(allClassic.map((track) => track.id)).toEqual(CLASSIC_TRACK_IDS);

    for (const track of allClassic) {
      const r = renderStreamTrack(track, 3);
      expect(r.fmNoteOns, `${track.id} FM noteOns`).toBeGreaterThan(10);
      expect(r.psgUpdates, `${track.id} PSG3 updates`).toBeGreaterThan(0);

      for (const [chName, buf] of [['L', r.L], ['R', r.R]] as const) {
        const s = bufferStats(buf);
        expect(s.finite, `${track.id}.${chName} finite`).toBe(true);
        expect(s.peak, `${track.id}.${chName} peak <= 0.95`).toBeLessThanOrEqual(0.95);
        expect(s.rms, `${track.id}.${chName} RMS > 0.02`).toBeGreaterThan(0.02);
      }
    }
  });

  it('wraps seamlessly across loopEndTick -> loopStartTick with continuous audible audio and zero NaN/clipping', () => {
    // Render bgm_classic_clear (Track 0x07) across its full 787-tick cycle (13.23s) + 1.5s into loop 2
    const fullCyclePlusWrapS = (BGM_CLASSIC_CLEAR.loopEndTick / FIRE_SHARK_TICK_RATE_HZ) + 1.5;
    const r = renderStreamTrack(BGM_CLASSIC_CLEAR, fullCyclePlusWrapS);
    expect(r.finalPosition).toBeGreaterThanOrEqual(BGM_CLASSIC_CLEAR.loopStartTick);
    expect(r.finalPosition).toBeLessThan(BGM_CLASSIC_CLEAR.loopEndTick);

    // Inspect the 2-second window straddling the loop wrap boundary
    const wrapFrame = Math.round((BGM_CLASSIC_CLEAR.loopEndTick / FIRE_SHARK_TICK_RATE_HZ) * SR);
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
    // Allow the 2 ms click-free mute fade and 5 Hz DC blocker tail to decay naturally to silence.
    core.render(Math.round(0.4 * SR));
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

  // -------------------------------------------------------------------------
  // Council Seat 2 Remediation Regression Tests (P1-2, P1-3, P1-4, P1-5, P2)
  // -------------------------------------------------------------------------

  it('P1-2: 450 ms clock jump on bgm_classic_victory (tick 862 -> 888+) mutes PSG voice 6 immediately and releases skipped FM key-offs; thenTrack releases all outgoing voices', () => {
    const core = makeClassicCore();
    let now = 0;
    const psgLog: { tickAtDispatch: number; att: number; time: number; divider: number | undefined }[] = [];
    const fmOffLog: { channel: number; time: number }[] = [];
    const sink: SequencerSink = {
      noteOn: (channel, patch, note, velocity, pan, time) => {
        core.handleMessage({ type: 'noteOn', time, channel, patch, note, velocity, pan });
      },
      noteOff: (channel, time) => {
        fmOffLog.push({ channel, time });
        core.handleMessage({ type: 'noteOff', time, channel });
      },
      pitch: (channel, note, time) => {
        core.handleMessage({ type: 'pitch', time, channel, note });
      },
      psgNoise: (att, time, divider, periodic) => {
        psgLog.push({ tickAtDispatch: seq.position, att, time, divider });
        core.handleMessage({
          type: 'psgNoise',
          time,
          att,
          ...(divider === undefined ? {} : { divider }),
          ...(periodic === undefined ? {} : { periodic }),
        });
      },
      cancelAll: () => {
        core.handleMessage({ type: 'allNotesOff', scope: 'music', clearQueue: true });
      },
    };
    const seq = new Sequencer(sink, () => now, { timers: null });
    seq.register(BGM_CLASSIC_VICTORY);
    seq.register(BGM_DEBRIEF);
    seq.play('bgm_classic_victory');

    // Advance carefully until tick 861 (the final PSG hit att=0 in bgm_classic_victory) has been
    // scheduled into the worklet and seq.position === 862 (so tick 862..865 mute are NOT yet queued).
    const tickDur = 1 / FIRE_SHARK_TICK_RATE_HZ;
    let frame = 0;
    const stepSamples = 128;
    while (seq.position < 862) {
      seq.tick();
      core.render(stepSamples, frame);
      frame += stepSamples;
      now = frame / SR;
    }
    expect(seq.position).toBe(862);
    // Render audio forward on the audio thread WITHOUT ticking the main-thread scheduler
    // for 450 ms — replicating main-thread starvation across ticks 862..888 (skipping tick 865 mute!).
    const preJumpTime = now;
    const stallSamples = Math.round(0.45 * SR);
    // First render through tick 861's audio time (~100 ms ahead) so voice 6 genuinely triggers att=0.
    const triggerChunk = Math.round(0.12 * SR);
    core.render(triggerChunk, frame);
    frame += triggerChunk;
    expect(core.voices[PSG_MUSIC_CHANNEL]!.active).toBe(true);
    expect(core.voices[PSG_MUSIC_CHANNEL]!.psgAmp).toBeGreaterThan(0.9);

    // Finish the 450 ms stall on the audio thread, then wake up the main-thread scheduler!
    const remStall = stallSamples - triggerChunk;
    core.render(remStall, frame);
    frame += remStall;
    now = frame / SR;
    expect(now - preJumpTime).toBeCloseTo(0.45, 2);

    const psgBeforeWake = psgLog.length;
    const fmOffsBeforeWake = fmOffLog.length;
    seq.tick();
    // Starvation skip must have jumped past tick 880+ and IMMEDIATELY muted PSG voice 6 at `now`.
    expect(seq.position).toBeGreaterThanOrEqual(888);
    const wakePsg = psgLog.slice(psgBeforeWake);
    expect(wakePsg.length).toBeGreaterThanOrEqual(1);
    expect(wakePsg[0]!.att).toBe(15);
    expect(wakePsg[0]!.time).toBeCloseTo(now, 6);
    expect(wakePsg[0]!.divider).toBe(CLASSIC_PSG_DEFAULT_DIVIDER);

    // FM voices 4 & 5 had key-offs at tick 865 (skipped in [862, 888)) -> must be released at `now`.
    const wakeFmOffs = fmOffLog.slice(fmOffsBeforeWake).filter((e) => Math.abs(e.time - now) < 1e-6);
    expect(wakeFmOffs.map((e) => e.channel)).toEqual(expect.arrayContaining([4, 5]));

    // Render one block at `now` and confirm PSG voice 6 is muted IMMEDIATELY and stays silent through tick 1501.
    core.render(128, frame);
    frame += 128;
    now = frame / SR;
    expect(core.voices[PSG_MUSIC_CHANNEL]!.active).toBe(false);

    const targetTime = 0.05 + 1501 * tickDur;
    const block = Math.round(0.025 * SR);
    while (now < targetTime) {
      seq.tick();
      core.render(block, frame);
      frame += block;
      now = frame / SR;
      expect(core.voices[PSG_MUSIC_CHANNEL]!.active).toBe(false);
    }

    // Part B: Verify automatic `once` -> `thenTrack` handoff explicitly releases FM voices 0..5
    // and mutes PSG voice 6 at the handoff timestamp before starting `thenTrack`.
    const handoffTrack: FmStreamTrackDef = {
      kind: 'stream',
      id: 'bgm_classic_victory',
      title: 'Handoff Test',
      key: 'C major',
      tickRateHz: 60,
      loopMode: 'once',
      thenTrack: 'bgm_debrief',
      loopStartTick: 0,
      loopEndTick: 12,
      patchTable: ['classic_fm_21'],
      psgEnvelopes: [[0, 0, 12, 15]],
      psgNoiseControl: CLASSIC_PSG_NOISE_CONTROL,
      fmNotes: [0, 12, 2, 0, 6000, 0],
      psgNoise: [0, 0],
    };
    const core2 = makeClassicCore();
    let t2 = 0;
    const events: { kind: string; channel?: number; att?: number; time: number }[] = [];
    const ended: TrackId[] = [];
    const sink2: SequencerSink = {
      noteOn: (ch, patch, note, vel, pan, time) => {
        events.push({ kind: 'noteOn', channel: ch, time });
        core2.handleMessage({ type: 'noteOn', time, channel: ch, patch, note, velocity: vel, pan });
      },
      noteOff: (ch, time) => {
        events.push({ kind: 'noteOff', channel: ch, time });
        core2.handleMessage({ type: 'noteOff', time, channel: ch });
      },
      psgNoise: (att, time, divider, periodic) => {
        events.push({ kind: 'psgNoise', att, time });
        core2.handleMessage({
          type: 'psgNoise',
          time,
          att,
          ...(divider === undefined ? {} : { divider }),
          ...(periodic === undefined ? {} : { periodic }),
        });
      },
      cancelAll: () => {
        core2.handleMessage({ type: 'allNotesOff', scope: 'music', clearQueue: true });
      },
    };
    const seq2 = new Sequencer(sink2, () => t2, { timers: null, onTrackEnd: (id) => ended.push(id) });
    seq2.register(handoffTrack);
    seq2.register(BGM_DEBRIEF);
    seq2.play('bgm_classic_victory');

    // Step until handoff to bgm_debrief completes.
    let guard = 0;
    while (seq2.currentTrack !== 'bgm_debrief' && guard++ < 40) {
      t2 += 0.025;
      seq2.tick();
    }
    expect(ended).toEqual(['bgm_classic_victory']);
    expect(seq2.currentTrack).toBe('bgm_debrief');

    // Verify FM channels 0..5 noteOff + PSG att=15 all fired at the exact handoff timestamp BEFORE bgm_debrief starts!
    const handoffOffs = events.filter((e) => e.kind === 'noteOff' && Math.abs(e.time - t2) < 1e-6);
    const releasedChannels = Array.from(new Set(handoffOffs.map((e) => e.channel))).sort(
      (a, b) => (a ?? 0) - (b ?? 0),
    );
    expect(releasedChannels).toEqual([0, 1, 2, 3, 4, 5]);
    const handoffPsgMute = events.filter((e) => e.kind === 'psgNoise' && e.att === 15 && Math.abs(e.time - t2) < 1e-6);
    expect(handoffPsgMute.length).toBeGreaterThanOrEqual(1);
    const firstHangarOn = events.find((e) => e.kind === 'noteOn' && e.time > t2);
    expect(firstHangarOn).toBeDefined();
    expect(firstHangarOn!.time).toBeGreaterThan(t2);
    // Render core2 up to the handoff timestamp: PSG voice 6 is muted immediately and FM voice 2 is released.
    core2.render(Math.round(t2 * SR) + 64, 0);
    expect(core2.voices[PSG_MUSIC_CHANNEL]!.active).toBe(false);
    expect(core2.voices[2]!.released || !core2.voices[2]!.active).toBe(true);
  });

  it('P1-3: SN76489 PSG3 noise drives the 16-bit LFSR at exact /512, /1024, /2048 dividers (never /64) while Core PSG patches stay untouched', () => {
    const N = SR; // 48,000 samples = 1.000 s
    const cases: readonly {
      readonly label: string;
      readonly msg: { noiseRate?: 0 | 1 | 2 | 3; ctrl?: number };
      readonly denom: 512 | 1024 | 2048;
      readonly periodic: boolean;
    }[] = [
      { label: 'rate 0 (/512 white)', msg: { noiseRate: 0 }, denom: 512, periodic: false },
      { label: 'rate 1 (/1024 white)', msg: { noiseRate: 1 }, denom: 1024, periodic: false },
      { label: 'rate 2 (/2048 white)', msg: { noiseRate: 2 }, denom: 2048, periodic: false },
      { label: 'ctrl 0xE7 (rate 3 Tone2-unused -> /512 white)', msg: { ctrl: 0xe7 }, denom: 512, periodic: false },
      { label: 'default omitted -> /512 white (never /64)', msg: {}, denom: 512, periodic: false },
      { label: 'ctrl 0xE1 (/1024 periodic)', msg: { ctrl: 0xe1 }, denom: 1024, periodic: true },
    ];

    for (const c of cases) {
      const core = makeClassicCore();
      core.handleMessage({ type: 'psgNoise', time: 0, att: 0, ...c.msg });
      const v = core.voices[PSG_MUSIC_CHANNEL]!;
      const expectedHz = PSG_CLOCK / c.denom;
      expect(v.psgFixedRate, `${c.label} shift Hz`).toBeCloseTo(expectedHz, 6);
      expect(v.psgMode, `${c.label} mode`).toBe(c.periodic ? 'periodic' : 'white');

      // Render N samples in 128-sample blocks and verify the exact LFSR shift count & final register state.
      for (let i = 0; i < N; i += 128) core.render(Math.min(128, N - i));

      const step = expectedHz / SR;
      let acc = 0;
      let shifts = 0;
      let expectedLfsr = LFSR_SEED;
      for (let i = 0; i < N; i++) {
        acc += step;
        while (acc >= 1) {
          acc -= 1;
          expectedLfsr = stepLfsr(expectedLfsr, c.periodic);
          shifts++;
        }
      }
      // Verify shift count matches exact SN76489 divider formula (6991, 3495, or 1747 shifts/sec — never 55,930!).
      expect(Math.abs(shifts - Math.floor((N * expectedHz) / SR)), `${c.label} shift count`).toBeLessThanOrEqual(1);
      expect(v.lfsr, `${c.label} exact 16-bit LFSR state after ${shifts} shifts`).toBe(expectedLfsr);
    }

    // Helper functions match SN76489 datasheet dividers
    expect(sn76489NoiseDivider(0)).toBe(16);
    expect(sn76489NoiseDivider(1)).toBe(32);
    expect(sn76489NoiseDivider(2)).toBe(64);
    expect(sn76489NoiseDivider(3)).toBe(16);
    expect(sn76489NoiseHz(0)).toBeCloseTo(PSG_CLOCK / 512, 6);
    expect(sn76489NoiseHz(1)).toBeCloseTo(PSG_CLOCK / 1024, 6);
    expect(sn76489NoiseHz(2)).toBeCloseTo(PSG_CLOCK / 2048, 6);

    // Every Classic track encodes captured 0xE7 and compiles PSG events to /512 (divider 16) white noise.
    for (const track of [
      BGM_CLASSIC_S1,
      BGM_CLASSIC_S2,
      BGM_CLASSIC_S3,
      BGM_CLASSIC_S4,
      BGM_CLASSIC_S5,
      BGM_CLASSIC_CLEAR,
      BGM_CLASSIC_VICTORY,
      BGM_CLASSIC_GAMEOVER,
    ]) {
      expect(track.psgNoiseControl, track.id).toBe(CLASSIC_PSG_NOISE_CONTROL);
      const compiled = compileStreamTrack(track);
      const psgEvs = compiled.events.filter((e): e is Extract<typeof e, { kind: 'psgNoise' }> => e.kind === 'psgNoise');
      expect(psgEvs.length, track.id).toBeGreaterThan(0);
      expect(psgEvs.every((e) => e.divider === 16 && !e.periodic), `${track.id} /512 white`).toBe(true);
    }

    // Core PSG percussion patches (via noteOn) stay 100% untouched.
    const corePsg = makeClassicCore();
    corePsg.noteOn(PSG_MUSIC_CHANNEL, 'psg_snare_snap', 60, 1);
    const snarePatch = PATCH_BANK.psg_snare_snap!;
    expect(snarePatch.kind).toBe('psg');
    if (snarePatch.kind === 'psg') {
      expect(corePsg.voices[PSG_MUSIC_CHANNEL]!.psgFixedRate).toBeCloseTo(psgNoiseRate(snarePatch.divider!), 6);
    }
  });

  it('P1-4: tick-scheduled stream key-offs are tempo-scale safe — setTempoScale(1.25) mid-note never cuts off the successor note', () => {
    const adjacentTrack: FmStreamTrackDef = {
      kind: 'stream',
      id: 'bgm_classic_s1',
      title: 'Tempo-Safe Adjacent Notes',
      key: 'C major',
      tickRateHz: 60,
      loopMode: 'loop',
      loopStartTick: 0,
      loopEndTick: 100,
      patchTable: ['classic_fm_00'],
      // Note 1: tick 0..20 (C4=60), Note 2: tick 20..50 (C5=72) — strictly adjacent on FM ch 2.
      // Plus a wrap-spanning note: tick 95..107 (wraps to tick 7 on loop pass 1+).
      fmNotes: [
        0, 20, 2, 0, 6000, 0,
        20, 30, 2, 0, 7200, 0,
        95, 12, 3, 0, 6400, 0,
      ],
    };

    // 1. Verify compileStreamTrack orders noteOff strictly BEFORE noteOn at tick 20,
    //    and places a wrapOnly noteOff at tick 7 for the loop-spanning note on channel 3.
    const compiled = compileStreamTrack(adjacentTrack);
    const at20 = compiled.events.filter((e) => e.tick === 20 && e.kind !== 'psgNoise' && e.channel === 2);
    expect(at20.map((e) => e.kind)).toEqual(['noteOff', 'noteOn']);
    const wrapOff = compiled.events.find((e) => e.kind === 'noteOff' && e.channel === 3);
    expect(wrapOff).toMatchObject({ kind: 'noteOff', tick: 7, channel: 3, wrapOnly: true });

    // 2. Drive real Sequencer + FmSynthCore, speeding up to 1.25x midway through Note 1.
    const core = makeClassicCore();
    let now = 0;
    const ch2Log: { kind: 'on' | 'off'; time: number; note?: number }[] = [];
    const sink: SequencerSink = {
      noteOn: (ch, patch, note, vel, pan, time) => {
        if (ch === 2) ch2Log.push({ kind: 'on', time, note });
        core.handleMessage({ type: 'noteOn', time, channel: ch, patch, note, velocity: vel, pan });
      },
      noteOff: (ch, time) => {
        if (ch === 2) ch2Log.push({ kind: 'off', time });
        core.handleMessage({ type: 'noteOff', time, channel: ch });
      },
      cancelAll: () => {
        core.handleMessage({ type: 'allNotesOff', scope: 'music', clearQueue: true });
      },
    };
    const seq = new Sequencer(sink, () => now, { timers: null });
    seq.register(adjacentTrack);
    seq.play('bgm_classic_s1');

    const block = Math.round(0.025 * SR);
    let frame = 0;
    let scaled = false;
    let voice2MidNote2Alive = false;
    let midNote2Rms = 0;
    while (now < 0.75) {
      if (!scaled && now >= 0.12) {
        seq.setTempoScale(1.25);
        scaled = true;
      }
      seq.tick();
      core.render(block, frame);
      frame += block;
      now = frame / SR;

      // At t ~ 0.48 s (well past old unscaled off1 = 0.05 + 20/60 = 0.383 s, and midway through Note 2),
      // Note 2 MUST still be active & unreleased!
      if (!voice2MidNote2Alive && now >= 0.47 && now < 0.52) {
        const v2 = core.voices[2]!;
        voice2MidNote2Alive = v2.active && !v2.released && Math.abs(v2.note - 72) < 0.01;
        midNote2Rms = bufferStats(core.musicL.subarray(0, block)).rms;
      }
    }

    // Strict sequence: Note 1 on -> Note 1 off -> Note 2 on -> Note 2 off.
    expect(ch2Log.slice(0, 4).map((e) => e.kind)).toEqual(['on', 'off', 'on', 'off']);
    const [on1, off1, on2, off2] = ch2Log;
    expect(on1!.time).toBeLessThan(off1!.time);
    expect(off1!.time).toBeLessThanOrEqual(on2!.time + 1e-9);
    expect(off2!.time).toBeGreaterThan(on2!.time + 0.35);
    expect(voice2MidNote2Alive).toBe(true);
    expect(midNote2Rms).toBeGreaterThan(0.02);
  });

  it('P1-5: pause() preserves the exact audible stream tick (queued lookahead attack plays on resume) and restores sustaining FM pitch + PSG state', () => {
    // Part (a): Pause right before a queued attack inside the 100 ms lookahead -> attack MUST play after resume.
    const attackTrack: FmStreamTrackDef = {
      kind: 'stream',
      id: 'bgm_classic_s2',
      title: 'Queued Attack Pause Test',
      key: 'C major',
      tickRateHz: 60,
      loopMode: 'loop',
      loopStartTick: 0,
      loopEndTick: 120,
      patchTable: ['classic_fm_00'],
      // Attack at tick 10 (t = 0.05 + 10/60 = 0.2167 s).
      fmNotes: [10, 20, 2, 0, 7200, 0],
    };
    const coreA = makeClassicCore();
    let nowA = 0;
    let frameA = 0;
    const onTimesAfterResume: number[] = [];
    let resumedA = false;
    const sinkA: SequencerSink = {
      noteOn: (ch, patch, note, vel, pan, time) => {
        if (resumedA && ch === 2 && Math.abs(note - 72) < 0.01) onTimesAfterResume.push(time);
        coreA.handleMessage({ type: 'noteOn', time, channel: ch, patch, note, velocity: vel, pan });
      },
      noteOff: (ch, time) => coreA.handleMessage({ type: 'noteOff', time, channel: ch }),
      cancelAll: () => coreA.handleMessage({ type: 'allNotesOff', scope: 'music', clearQueue: true }),
    };
    const seqA = new Sequencer(sinkA, () => nowA, { timers: null });
    seqA.register(attackTrack);
    seqA.play('bgm_classic_s2');

    // Step to now = 0.175 s: lookahead [0.175, 0.275) has ALREADY queued tick 10 (t = 0.2167 s),
    // but tick 10 has NOT sounded yet (audible tick is 7).
    const blk = Math.round(0.025 * SR);
    while (nowA < 0.175) {
      seqA.tick();
      coreA.render(blk, frameA);
      frameA += blk;
      nowA = frameA / SR;
    }
    expect(seqA.position).toBeGreaterThan(10);
    expect(coreA.voices[2]!.active).toBe(false);

    // Pause before tick 10 sounds, wait 4 seconds, then resume!
    seqA.pause();
    expect(seqA.position).toBeLessThan(10);
    nowA += 4.0;
    frameA = Math.round(nowA * SR);
    resumedA = true;
    seqA.resume();

    // Render 0.25 s after resume: the previously cancelled tick-10 attack MUST play audibly!
    const postA = new Float32Array(Math.round(0.25 * SR));
    let pA = 0;
    while (pA < postA.length) {
      seqA.tick();
      const n = Math.min(blk, postA.length - pA);
      coreA.render(n, frameA);
      postA.set(coreA.musicL.subarray(0, n), pA);
      pA += n;
      frameA += n;
      nowA = frameA / SR;
    }
    expect(onTimesAfterResume.length).toBe(1);
    expect(onTimesAfterResume[0]).toBeGreaterThanOrEqual(4.175);
    expect(bufferStats(postA).rms).toBeGreaterThan(0.02);

    // Part (b): Pause midway through a sustained FM note (with live pitch bend) + active PSG burst,
    // then resume -> sustained note MUST restore audibly at its bent pitch and still release at its offTick!
    const sustainTrack: FmStreamTrackDef = {
      kind: 'stream',
      id: 'bgm_classic_s3',
      title: 'Sustained Note Restore Test',
      key: 'C major',
      tickRateHz: 60,
      loopMode: 'loop',
      loopStartTick: 0,
      loopEndTick: 160,
      patchTable: ['classic_fm_00'],
      psgEnvelopes: CLASSIC_PSG_ENVELOPES,
      psgNoiseControl: CLASSIC_PSG_NOISE_CONTROL,
      // Long sustained note on ch 2 from tick 2..90 (1.47 s) with pitch bend at tick 15 to MIDI 67.
      fmNotes: [2, 88, 2, 0, 6000, 0],
      fmBends: [15, 2, 6700],
      // 15-tick PSG envelope starting at tick 20 (att 0..15 across ticks 20..35).
      psgNoise: [20, 4],
    };
    const coreB = makeClassicCore();
    let nowB = 0;
    let frameB = 0;
    const restoredOns: { channel: number; note: number; time: number }[] = [];
    const restoredPsg: { att: number; time: number }[] = [];
    let resumedB = false;
    const sinkB: SequencerSink = {
      noteOn: (ch, patch, note, vel, pan, time) => {
        if (resumedB) restoredOns.push({ channel: ch, note, time });
        coreB.handleMessage({ type: 'noteOn', time, channel: ch, patch, note, velocity: vel, pan });
      },
      noteOff: (ch, time) => coreB.handleMessage({ type: 'noteOff', time, channel: ch }),
      pitch: (ch, note, time) => coreB.handleMessage({ type: 'pitch', time, channel: ch, note }),
      psgNoise: (att, time, divider, periodic) => {
        if (resumedB) restoredPsg.push({ att, time });
        coreB.handleMessage({
          type: 'psgNoise',
          time,
          att,
          ...(divider === undefined ? {} : { divider }),
          ...(periodic === undefined ? {} : { periodic }),
        });
      },
      cancelAll: () => coreB.handleMessage({ type: 'allNotesOff', scope: 'music', clearQueue: true }),
    };
    const seqB = new Sequencer(sinkB, () => nowB, { timers: null });
    seqB.register(sustainTrack);
    seqB.play('bgm_classic_s3');

    // Play up to ~tick 25 (now = 0.05 + 25/60 = 0.467 s): FM ch 2 is sustaining at bent pitch 67, PSG is active!
    while (nowB < 0.47) {
      seqB.tick();
      coreB.render(blk, frameB);
      frameB += blk;
      nowB = frameB / SR;
    }
    expect(coreB.voices[2]!.active).toBe(true);
    expect(coreB.voices[2]!.note).toBeCloseTo(67, 2);
    expect(coreB.voices[PSG_MUSIC_CHANNEL]!.active).toBe(true);

    // Pause and render 50 ms so fast-release finishes cleanly to silence.
    seqB.pause();
    expect(seqB.position).toBeGreaterThanOrEqual(24);
    expect(seqB.position).toBeLessThanOrEqual(26);
    coreB.render(Math.round(0.05 * SR), frameB);
    frameB += Math.round(0.05 * SR);
    expect(coreB.voices[2]!.active).toBe(false);
    expect(coreB.voices[PSG_MUSIC_CHANNEL]!.active).toBe(false);

    // Advance clock 3 seconds while paused, then resume!
    nowB += 3.0;
    frameB = Math.round(nowB * SR);
    resumedB = true;
    seqB.resume();

    // Verify sustaining FM ch 2 was restored with its bent pitch (67) and renders audible PCM right away!
    expect(restoredOns.some((o) => o.channel === 2 && Math.abs(o.note - 67) < 0.01)).toBe(true);
    expect(restoredPsg.some((p) => p.att < 15)).toBe(true);

    const postB = new Float32Array(Math.round(0.35 * SR));
    let pB = 0;
    while (pB < postB.length) {
      seqB.tick();
      const n = Math.min(blk, postB.length - pB);
      coreB.render(n, frameB);
      postB.set(coreB.musicL.subarray(0, n), pB);
      pB += n;
      frameB += n;
      nowB = frameB / SR;
    }
    expect(coreB.voices[2]!.active).toBe(true);
    expect(coreB.voices[2]!.note).toBeCloseTo(67, 2);
    expect(bufferStats(postB).rms).toBeGreaterThan(0.02);
    // PSG envelope 4 finished within 10 ticks (~0.17 s) after resume -> must be muted now!
    expect(coreB.voices[PSG_MUSIC_CHANNEL]!.active).toBe(false);
  });

  it('P2: independent YM2612 hardware register fixture verifies Timer-A (0x24/0x25), F-num/Block -> Hz, operator slots, and PAL EG rates', () => {
    // 1. Timer-A register writes captured verbatim from fixed_logs/t01.log (T0):
    //    YM 0 24 20 (MSB), YM 0 25 01 (LSB) -> 10-bit TA = (0x20 << 2) | 0x01 = 129.
    const rawTimerA = (FIRE_SHARK_TIMER_A_MSB << 2) | (FIRE_SHARK_TIMER_A_LSB & 0x03);
    expect(rawTimerA).toBe(129);
    expect(FIRE_SHARK_TIMER_A).toBe(129);
    const expectedTickHz = YM2612_PAL_CLOCK_HZ / (144 * (1024 - rawTimerA));
    expect(FIRE_SHARK_TICK_RATE_HZ).toBeCloseTo(expectedTickHz, 4);

    // 2. Independent YM2612 F-num + Block -> Hz -> MIDI cents check against opening FM3 notes in t01.log
    //    (T4: 0x23/0xD3, T40: 0x22/0xDE, T52: 0x23/0x68, T88: 0x24/0x8D).
    const rawFm3Notes = [
      { tick: 4, a6: 0x23, a2: 0xd3 },
      { tick: 40, a6: 0x22, a2: 0xde },
      { tick: 52, a6: 0x23, a2: 0x68 },
      { tick: 88, a6: 0x24, a2: 0x8d },
    ];
    for (const raw of rawFm3Notes) {
      const block = (raw.a6 >> 3) & 0x07;
      const fnum = ((raw.a6 & 0x07) << 8) | raw.a2;
      const hz = (fnum * YM2612_PAL_CLOCK_HZ) / (144 * Math.pow(2, 21 - block));
      const midiCents = Math.round((69 + 12 * Math.log2(hz / 440)) * 100);
      // Locate matching (tick, channel=2) entry in BGM_CLASSIC_S1.fmNotes
      let found: number | null = null;
      for (let i = 0; i < BGM_CLASSIC_S1.fmNotes.length; i += 6) {
        if (BGM_CLASSIC_S1.fmNotes[i] === raw.tick && BGM_CLASSIC_S1.fmNotes[i + 2] === 2) {
          found = BGM_CLASSIC_S1.fmNotes[i + 4] as number;
          break;
        }
      }
      expect(found, `BGM_CLASSIC_S1 FM3 tick ${raw.tick}`).toBe(midiCents);
    }

    // 3. Independent YM2612 operator-slot (+0 OP1, +8 OP2, +4 OP3, +12 OP4) and PAL EG 60 dB fall-time
    //    fixture from fixed_logs/t01.log T4 FM3 registers -> verified against CLASSIC_FM_PATCHES.classic_fm_00.
    const rawRegs: Readonly<Record<number, number>> = {
      // Slot +0 (OP1): reg base +2
      0x32: 0x30, 0x42: 0x1c, 0x52: 0x90, 0x62: 0x06, 0x72: 0x08, 0x82: 0xfc,
      // Slot +4 (OP3): reg base +6
      0x36: 0x32, 0x46: 0x14, 0x56: 0x9f, 0x66: 0x02, 0x76: 0x00, 0x86: 0xf6,
      // Slot +8 (OP2): reg base +A
      0x3a: 0x10, 0x4a: 0x0d, 0x5a: 0x95, 0x6a: 0x06, 0x7a: 0x07, 0x8a: 0x81,
      // Slot +12 (OP4): reg base +E
      0x3e: 0x11, 0x4e: 0x0c, 0x5e: 0x95, 0x6e: 0x03, 0x7e: 0x0f, 0x8e: 0xf6,
      // Channel feedback/algorithm
      0xb2: 0x73,
    };
    const patch = CLASSIC_FM_PATCHES.classic_fm_00!;
    const regB2 = rawRegs[0xb2]!;
    expect(patch.alg).toBe(regB2 & 0x07);
    expect(patch.fb).toBe((regB2 >> 3) & 0x07);

    const egClockHz = YM2612_PAL_CLOCK_HZ / (144 * 3);
    const decodeDt = (dtRaw: number): number => (dtRaw >= 4 ? -(dtRaw - 4) : dtRaw);
    const ymDecay60dBSec = (effRate: number): number => {
      const r = Math.min(63, effRate);
      const shift = Math.max(0, 11 - (r >> 2));
      const mult = r >= 48 ? 1 << ((r >> 2) - 11) : 1;
      const avgInc = r >= 60 ? 8 : ((4 + (r & 3)) / 8) * mult;
      return 640 / (egClockHz * (avgInc / (1 << shift)));
    };

    // Logical OP1..OP4 correspond to YM2612 register strides +0, +8, +4, +12 (base channel 2).
    const slotOffsets = [0x02, 0x0a, 0x06, 0x0e] as const;
    const keycode = 16; // Block 4 (C4 reference keycode for KS rate scaling)
    for (let opIdx = 0; opIdx < 4; opIdx++) {
      const off = slotOffsets[opIdx]!;
      const dtMul = rawRegs[0x30 + off]!;
      const tl = rawRegs[0x40 + off]! & 0x7f;
      const ksAr = rawRegs[0x50 + off]!;
      const d1r = rawRegs[0x60 + off]! & 0x1f;
      const d2r = rawRegs[0x70 + off]! & 0x1f;
      const slRr = rawRegs[0x80 + off]!;
      const ks = (ksAr >> 6) & 0x03;
      const kc = keycode >> (3 - ks);
      const rawSl = (slRr >> 4) & 0x0f;
      const rr = slRr & 0x0f;

      const op = patch.ops[opIdx]!;
      expect(op.mul, `OP${opIdx + 1} MUL`).toBe(dtMul & 0x0f);
      expect(op.dt, `OP${opIdx + 1} DT`).toBe(decodeDt((dtMul >> 4) & 0x07));
      expect(op.tl, `OP${opIdx + 1} TL`).toBe(tl);
      expect(op.sl, `OP${opIdx + 1} SL`).toBe(rawSl === 15 ? 31 : rawSl);
      expect(op.decay, `OP${opIdx + 1} D1R`).toBeCloseTo(ymDecay60dBSec(2 * d1r + kc), 3);
      if (d2r === 0) {
        expect(op.sustainDecay, `OP${opIdx + 1} D2R`).toBe(0);
      } else {
        expect(op.sustainDecay, `OP${opIdx + 1} D2R`).toBeCloseTo(ymDecay60dBSec(2 * d2r + kc), 3);
      }
      expect(op.release, `OP${opIdx + 1} RR`).toBeCloseTo(ymDecay60dBSec(4 * rr + 2 + kc), 3);
    }
  });

  it('P1-5b: pausing shortly after setTempoScale() (1.25x or 0.75x) preserves exact queued worklet timestamps and never skips an unplayed attack', () => {
    for (const newScale of [1.25, 0.75] as const) {
      const oneTickAttackTrack: FmStreamTrackDef = {
        kind: 'stream',
        id: 'bgm_classic_s4',
        title: `Tempo-Change Pause (${newScale}x)`,
        key: 'C major',
        tickRateHz: 60,
        loopMode: 'loop',
        loopStartTick: 0,
        loopEndTick: 120,
        patchTable: ['classic_fm_00'],
        // 1-tick attack at tick 10 -> originally queued at 0.05 + 10/60 = 216.67 ms!
        fmNotes: [10, 1, 2, 0, 7400, 0],
      };

      const core = makeClassicCore();
      let now = 0;
      let resumed = false;
      const resumedAttacks: { note: number; time: number }[] = [];
      const sink: SequencerSink = {
        noteOn: (ch, patch, note, vel, pan, time) => {
          if (resumed && ch === 2) resumedAttacks.push({ note, time });
          core.handleMessage({ type: 'noteOn', time, channel: ch, patch, note, velocity: vel, pan });
        },
        noteOff: (ch, time) => core.handleMessage({ type: 'noteOff', time, channel: ch }),
        cancelAll: () => core.handleMessage({ type: 'allNotesOff', scope: 'music', clearQueue: true }),
      };

      const seq = new Sequencer(sink, () => now, { timers: null });
      seq.register(oneTickAttackTrack);
      seq.play('bgm_classic_s4');

      // Advance to 125 ms: 100 ms lookahead [125, 225) has ALREADY queued tick 10 at 216.67 ms.
      now = 0.125;
      seq.tick();
      expect(seq.position, `${newScale}x lookahead queued past tick 10`).toBeGreaterThan(10);

      // Change tempo at 125 ms (already-queued tick 10 stays at 216.67 ms in the worklet!).
      seq.setTempoScale(newScale);

      // Advance to 215 ms (< 216.67 ms: tick 10 has NOT sounded yet!) and pause.
      now = 0.215;
      seq.tick();
      seq.pause();
      // Pause MUST rewind to tick 10 (the exact first unplayed queued tick), NEVER skip to tick 11+!
      expect(seq.position, `${newScale}x pause preserves unplayed tick 10`).toBe(10);

      // Resume after a 2-second pause -> tick 10 attack MUST fire cleanly!
      now += 2.0;
      resumed = true;
      seq.resume();
      seq.tick();

      expect(resumedAttacks.length, `${newScale}x tick-10 attack plays on resume`).toBe(1);
      expect(resumedAttacks[0]!.note).toBeCloseTo(74, 2);
      expect(resumedAttacks[0]!.time).toBeCloseTo(now + 0.05, 6);
    }
  });

  it('bundles all 8 Sega Genesis Fire Shark Classic OST .ogg files in public/audio/classic/ with valid OggS headers and compact total size', () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
    const classicDir = path.join(repoRoot, 'public', 'audio', 'classic');
    const expectedFiles = [
      'bgm_classic_s1.ogg',
      'bgm_classic_s2.ogg',
      'bgm_classic_s3.ogg',
      'bgm_classic_s4.ogg',
      'bgm_classic_s5.ogg',
      'bgm_classic_clear.ogg',
      'bgm_classic_victory.ogg',
      'bgm_classic_gameover.ogg',
    ] as const;

    let totalBytes = 0;
    for (const file of expectedFiles) {
      const fullPath = path.join(classicDir, file);
      expect(fs.existsSync(fullPath), `${file} exists`).toBe(true);
      const stat = fs.statSync(fullPath);
      expect(stat.size, `${file} non-empty (> 64 KiB)`).toBeGreaterThan(64 * 1024);
      totalBytes += stat.size;
      const fd = fs.openSync(fullPath, 'r');
      try {
        const header = Buffer.alloc(44);
        fs.readSync(fd, header, 0, header.length, 0);
        expect(header.toString('ascii', 0, 4), `${file} OggS magic header`).toBe('OggS');
        // The first Ogg page contains the Vorbis identification packet.
        const packet = 27 + header[26]!;
        expect(header.toString('ascii', packet + 1, packet + 7)).toBe('vorbis');
        expect(header[packet + 11], file).toBe(file === 'bgm_classic_clear.ogg' ? 1 : 2);
        expect(header.readUInt32LE(packet + 12), file).toBe(44100);
      } finally {
        fs.closeSync(fd);
      }
    }
    // Compact browser-friendly footprint (<= 16 MiB total across all 8 44.1 kHz Ogg Vorbis tracks).
    expect(totalBytes).toBeLessThanOrEqual(16 * 1024 * 1024);
  });

  it('FM fallback headroom: all 8 Classic YM2612+PSG tracks render with generous headroom (peak <= 0.72 / -2.8 dBFS, zero saturation)', () => {
    expect(CLASSIC_FM_HEADROOM).toBeGreaterThan(0);
    expect(CLASSIC_FM_HEADROOM).toBeLessThan(1);
    expect(CLASSIC_PSG_DEFAULT_GAIN).toBeGreaterThan(0);
    expect(CLASSIC_PSG_DEFAULT_GAIN).toBeLessThan(0.42);

    const allClassic: readonly FmStreamTrackDef[] = [
      BGM_CLASSIC_S1,
      BGM_CLASSIC_S2,
      BGM_CLASSIC_S3,
      BGM_CLASSIC_S4,
      BGM_CLASSIC_S5,
      BGM_CLASSIC_CLEAR,
      BGM_CLASSIC_VICTORY,
      BGM_CLASSIC_GAMEOVER,
    ];

    for (const track of allClassic) {
      const renderSeconds = Math.min(12, track.loopEndTick / track.tickRateHz);
      const r = renderStreamTrack(track, renderSeconds);
      for (const [chName, buf] of [['L', r.L], ['R', r.R]] as const) {
        const s = bufferStats(buf);
        expect(s.finite, `${track.id}.${chName} finite`).toBe(true);
        expect(s.peak, `${track.id}.${chName} peak <= 0.72 (-2.8 dBFS)`).toBeLessThanOrEqual(0.72);
        expect(s.rms, `${track.id}.${chName} audible RMS > 0.02`).toBeGreaterThan(0.02);
      }
    }
  });

  it('N21-5: Classic stages 1-5 have balanced stereo pan (centered FM bass, |L-R| < 0.25 dB)', () => {
    for (const track of [BGM_CLASSIC_S1, BGM_CLASSIC_S2, BGM_CLASSIC_S3, BGM_CLASSIC_S4, BGM_CLASSIC_S5]) {
      for (let i = 0; i < track.fmNotes.length; i += 6) {
        const ch = track.fmNotes[i + 2] as number;
        const panQ = track.fmNotes[i + 5] as number;
        if (ch === 4) expect(panQ, `${track.id} FM4 bass centered pan`).toBe(0);
      }
      const r = renderStreamTrack(track, 6.0);
      const lStats = bufferStats(r.L);
      const rStats = bufferStats(r.R);
      const skewDb = Math.abs(20 * Math.log10((lStats.rms + 1e-12) / (rStats.rms + 1e-12)));
      expect(skewDb, `${track.id} |L-R| < 0.25 dB`).toBeLessThan(0.25);
    }
  });
});
