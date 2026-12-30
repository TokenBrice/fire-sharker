import { describe, expect, it } from 'vitest';
import {
  MAX_TEMPO_SCALE,
  MIN_TEMPO_SCALE,
  SCHEDULER_INTERVAL_MS,
  SCHEDULER_LOOKAHEAD_S,
  Sequencer,
  compileTrack,
  type SequencerSink,
  type SequencerTimers,
} from '@audio/sequencer';
import { BGM_DEBRIEF } from '@audio/tracks/debrief';
import { BGM_BOSS1, BGM_SECTOR1 } from '@audio/tracks/sector1';
import type { TrackData, TrackId } from '@audio/types';

interface Recorded {
  ons: { channel: number; time: number }[];
  offs: number;
  cancels: number;
  streams: string[];
}

function fakeSink(): { sink: SequencerSink; rec: Recorded } {
  const rec: Recorded = { ons: [], offs: 0, cancels: 0, streams: [] };
  const sink: SequencerSink = {
    noteOn: (channel, _p, _n, _v, _pan, time) => rec.ons.push({ channel, time }),
    noteOff: () => {
      rec.offs++;
    },
    cancelAll: () => {
      rec.cancels++;
    },
    playStream: (_id, url) => rec.streams.push(url),
    stopStream: () => undefined,
  };
  return { sink, rec };
}

describe('Sequencer — lookahead scheduler', () => {
  it('uses a 25 ms timer with a 100 ms lookahead', () => {
    expect(SCHEDULER_INTERVAL_MS).toBe(25);
    expect(SCHEDULER_LOOKAHEAD_S).toBe(0.1);
    const calls: number[] = [];
    const timers: SequencerTimers = {
      setInterval: (_fn, ms) => {
        calls.push(ms);
        return 1;
      },
      clearInterval: () => undefined,
    };
    const { sink } = fakeSink();
    const seq = new Sequencer(sink, () => 0, { timers });
    seq.register(BGM_SECTOR1);
    seq.play('bgm_sector1');
    expect(calls).toEqual([25]);
  });

  it('only schedules notes inside the lookahead window, sample-timestamped in the future', () => {
    let now = 10;
    const { sink, rec } = fakeSink();
    const seq = new Sequencer(sink, () => now, { timers: null });
    seq.register(BGM_BOSS1);
    seq.play('bgm_boss1');
    for (let k = 0; k < 200; k++) {
      now += 0.025;
      seq.tick();
      for (const on of rec.ons) expect(on.time).toBeLessThan(now + SCHEDULER_LOOKAHEAD_S + 1e-9);
    }
    expect(rec.ons.length).toBeGreaterThan(50);
    expect(rec.offs).toBe(rec.ons.length);
  });

  it('cancels cleanly on blur and resumes with zero burst catch-up', () => {
    let now = 0;
    const { sink, rec } = fakeSink();
    const seq = new Sequencer(sink, () => now, { timers: null });
    seq.register(BGM_SECTOR1);
    seq.play('bgm_sector1');
    for (let k = 0; k < 40; k++) {
      now += 0.025;
      seq.tick();
    }
    const position = seq.position;
    const before = rec.ons.length;
    seq.pause(); // tab blur
    expect(seq.state).toBe('paused');
    expect(rec.cancels).toBe(1); // queued worklet events dropped

    // Tab hidden for 30 s — ticks while paused do nothing.
    for (let k = 0; k < 100; k++) {
      now += 0.3;
      seq.tick();
    }
    expect(rec.ons.length).toBe(before);

    seq.resume();
    expect(seq.state).toBe('playing');
    const resumed = rec.ons.slice(before);
    // Song position preserved, nothing scheduled in the past, at most one lookahead window.
    expect(resumed.every((n) => n.time >= now)).toBe(true);
    const track = compileTrack(BGM_SECTOR1);
    const windowSteps = Math.ceil((SCHEDULER_LOOKAHEAD_S + 0.05) / track.stepDur) + 1;
    expect(seq.position - position).toBeLessThanOrEqual(windowSteps);
    expect(resumed.length).toBeLessThanOrEqual(windowSteps * 7);
  });

  it('reschedules the first unheard Core step after pause and preserves the next step across starvation', () => {
    let now = 0;
    const notes: number[] = [];
    const seq = new Sequencer({
      noteOn: (_channel, _patch, note) => notes.push(note),
      noteOff() {},
      cancelAll: () => { notes.length = 0; },
    }, () => now, { timers: null });
    seq.register({
      ...BGM_SECTOR1, bpm: 120, channels: [BGM_SECTOR1.channels[0]!], intro: [],
      loop: [{ name: 'scale', bars: 1, patterns: { 0: 'C4 D4 E4 F4 G4 A4 B4 C5 C4 D4 E4 F4 G4 A4 B4 C5' } }],
    });
    seq.play('bgm_sector1');
    now = 0.1;
    seq.tick();
    expect(notes).toEqual([60, 62]); // D4 is queued at 0.175, still unheard.
    seq.pause();
    expect(seq.position).toBe(1);
    now += 20;
    seq.resume();
    expect(notes).toEqual([62]);
    now += 7;
    seq.tick();
    expect(notes).toEqual([62, 64]);
    expect(seq.position).toBe(3);
  });

  it('limits scheduling to one lookahead when the timer starves without a blur', () => {
    let now = 0;
    const { sink, rec } = fakeSink();
    const seq = new Sequencer(sink, () => now, { timers: null });
    seq.register(BGM_DEBRIEF);
    seq.play('bgm_debrief');
    const before = rec.ons.length;
    now += 5; // throttled background timer
    seq.tick();
    const late = rec.ons.slice(before);
    expect(late.every((n) => n.time >= now - 1e-9)).toBe(true);
    expect(late.length).toBeLessThanOrEqual(7 * 2);
  });

  it('stop() cancels queued events and supports .ogg overrides per TrackId', () => {
    let now = 0;
    const { sink, rec } = fakeSink();
    const seq = new Sequencer(sink, () => now, { timers: null });
    seq.register(BGM_SECTOR1);
    seq.register(BGM_DEBRIEF);
    seq.play('bgm_sector1');
    now += 0.05;
    seq.tick();
    seq.stop();
    expect(rec.cancels).toBe(1);
    expect(seq.state).toBe('stopped');

    seq.setOggOverride('bgm_debrief', '/music/hangar.ogg');
    const ons = rec.ons.length;
    seq.play('bgm_debrief');
    seq.tick();
    expect(rec.streams).toEqual(['/music/hangar.ogg']);
    expect(rec.ons.length).toBe(ons);
    expect(seq.isStreaming).toBe(true);
    seq.setOggOverride('bgm_debrief', null);
    expect(seq.getOggOverride('bgm_debrief')).toBeNull();
  });
});

describe('Sequencer v2 — loopMode: once, stepsPerBar, channelPatches, tempoScale', () => {
  interface DetailedRecorded {
    ons: { channel: number; patch: string; note: number; time: number }[];
    offs: { channel: number; time: number }[];
    cancels: number;
  }

  function detailedSink(): { sink: SequencerSink; rec: DetailedRecorded } {
    const rec: DetailedRecorded = { ons: [], offs: [], cancels: 0 };
    const sink: SequencerSink = {
      noteOn: (channel, patch, note, _v, _pan, time) => rec.ons.push({ channel, patch, note, time }),
      noteOff: (channel, time) => rec.offs.push({ channel, time }),
      cancelAll: () => {
        rec.cancels++;
      },
    };
    return { sink, rec };
  }

  const makeOneShot = (thenTrack?: TrackId, silent = false): TrackData => ({
    id: 'bgm_victory',
    title: 'Victory Stinger',
    bpm: 120, // stepDur = 0.125s at 16 steps/bar (1 bar = 2.0s)
    key: 'D major',
    loopMode: 'once',
    ...(thenTrack ? { thenTrack } : {}),
    channels: [{ channel: 0, patch: 'lead_heroic', volume: 1, pan: 0 }],
    intro: [
      {
        name: 'fanfare',
        bars: 1,
        patterns: {
          0: silent
            ? '. . . . . . . . . . . . . . . .'
            : 'D5 - . . F#5 - . . A5 - . . D6 - - -',
        },
      },
    ],
    loop: [],
  });

  it('loopMode: once fires onTrackEnd AFTER the last scheduled noteOff passes and never cuts off early or spins forever', () => {
    let now = 0;
    const { sink, rec } = detailedSink();
    const ended: TrackId[] = [];
    const cleared: unknown[] = [];
    const timers: SequencerTimers = {
      setInterval: () => 42,
      clearInterval: (h) => cleared.push(h),
    };
    const seq = new Sequencer(sink, () => now, { timers, onTrackEnd: (id) => ended.push(id) });
    seq.register(makeOneShot());
    seq.play('bgm_victory');

    // Advance until all 4 notes are scheduled (step reaches 16), before final noteOff passes.
    while (rec.offs.length < 4 && now < 3) {
      now += 0.025;
      seq.tick();
    }
    expect(rec.ons).toHaveLength(4);
    expect(rec.offs).toHaveLength(4);
    const lastNoteOff = Math.max(...rec.offs.map((o) => o.time));

    // Just before lastNoteOff: must NOT have fired onTrackEnd or stopped (final note rings cleanly!).
    now = lastNoteOff - 0.002;
    seq.tick();
    expect(ended).toEqual([]);
    expect(seq.state).toBe('playing');
    expect(rec.cancels).toBe(0);

    // Just after lastNoteOff: onTrackEnd fires once, timer stops, sequencer stops cleanly!
    now = lastNoteOff + 0.001;
    seq.tick();
    expect(ended).toEqual(['bgm_victory']);
    expect(seq.state).toBe('stopped');
    expect(seq.currentTrack).toBeNull();
    expect(cleared).toContain(42);

    // Further ticks do not re-fire or schedule extra notes (no silent spin).
    now += 10;
    seq.tick();
    expect(ended).toEqual(['bgm_victory']);
    expect(rec.ons).toHaveLength(4);

    // Silent one-shot track also terminates cleanly after its bar duration without spinning forever.
    now = 0;
    const silentEnded: TrackId[] = [];
    const seq2 = new Sequencer(sink, () => now, { timers: null, onTrackEnd: (id) => silentEnded.push(id) });
    seq2.register(makeOneShot(undefined, true));
    seq2.play('bgm_victory');
    for (let k = 0; k < 120; k++) {
      now += 0.025;
      seq2.tick();
    }
    expect(silentEnded).toEqual(['bgm_victory']);
    expect(seq2.state).toBe('stopped');
  });

  it('loopMode: once + thenTrack transitions automatically to follow-up track after last noteOff', () => {
    let now = 0;
    const { sink, rec } = detailedSink();
    const ended: TrackId[] = [];
    const seq = new Sequencer(sink, () => now, { timers: null, onTrackEnd: (id) => ended.push(id) });
    seq.register(makeOneShot('bgm_debrief'));
    seq.register(BGM_DEBRIEF);
    seq.play('bgm_victory');

    for (let k = 0; k < 120; k++) {
      now += 0.025;
      seq.tick();
    }
    expect(ended).toEqual(['bgm_victory']);
    expect(seq.currentTrack).toBe('bgm_debrief');
    expect(seq.state).toBe('playing');
    // Hangar notes were scheduled after the 4 stinger notes.
    expect(rec.ons.length).toBeGreaterThan(4);
  });

  it('leaves a registered successor stopped when the host defers the handoff', () => {
    let now = 0;
    const { sink } = detailedSink();
    const handoffs: [TrackId, TrackId | null][] = [];
    sink.handoff = (id, next) => handoffs.push([id, next]);
    const seq = new Sequencer(sink, () => now, { timers: null });
    seq.register(makeOneShot('bgm_debrief'));
    seq.register(BGM_DEBRIEF);
    seq.play('bgm_victory');
    for (; now < 3; now += 0.025) seq.tick();
    expect(handoffs).toEqual([['bgm_victory', 'bgm_debrief']]);
    expect(seq.state).toBe('stopped');
    expect(seq.currentTrack).toBeNull();
  });

  it('supports stepsPerBar: 12 (12/8 triplet feel: stepDur = 60 / bpm / 3) vs default 16', () => {
    const tripletTrack: TrackData = {
      id: 'bgm_sector2',
      title: 'Triplet Armada',
      bpm: 120,
      key: 'A minor',
      stepsPerBar: 12,
      channels: [{ channel: 0, patch: 'bass_slap', volume: 1, pan: 0 }],
      intro: [],
      loop: [
        {
          name: 'triplet_bar',
          bars: 1,
          patterns: { 0: 'A2 . . C3 . . E3 . . A3 . .' }, // 12 tokens
        },
      ],
    };
    const c12 = compileTrack(tripletTrack);
    expect(c12.stepsPerBar).toBe(12);
    expect(c12.totalSteps).toBe(12);
    expect(c12.stepDur).toBeCloseTo(60 / 120 / 3, 9);

    const c16 = compileTrack(BGM_SECTOR1);
    expect(c16.stepsPerBar).toBe(16);
    expect(c16.stepDur).toBeCloseTo(60 / BGM_SECTOR1.bpm / 4, 9);

    // Scheduling confirms 3-step intervals = 3 * (60/120/3) = 0.5 s per beat.
    let now = 0;
    const { sink, rec } = detailedSink();
    const seq = new Sequencer(sink, () => now, { timers: null });
    seq.register(tripletTrack);
    seq.play('bgm_sector2');
    for (let k = 0; k < 60; k++) {
      now += 0.025;
      seq.tick();
    }
    expect(rec.ons.length).toBeGreaterThanOrEqual(4);
    expect((rec.ons[1]!.time - rec.ons[0]!.time)).toBeCloseTo(0.5, 6);
  });

  it('supports section-level channelPatches overrides dynamically without mutating other sections', () => {
    const switchingTrack: TrackData = {
      id: 'bgm_sector3',
      title: 'Section Switch',
      bpm: 120,
      key: 'D minor',
      channels: [{ channel: 1, patch: 'lead_heroic', volume: 0.9, pan: 0 }],
      intro: [
        {
          name: 'sec_a',
          bars: 1,
          patterns: { 1: 'D5 - . . . . . . . . . . . . . .' },
        },
      ],
      loop: [
        {
          name: 'sec_b_override',
          bars: 1,
          channelPatches: { 1: 'brass_harmony' },
          patterns: { 1: 'A5 - . . . . . . . . . . . . . .' },
        },
        {
          name: 'sec_c_default',
          bars: 1,
          patterns: { 1: 'F5 - . . . . . . . . . . . . . .' },
        },
      ],
    };
    const compiled = compileTrack(switchingTrack);
    expect(compiled.byStep[0]?.[0]?.patch).toBe('lead_heroic');
    expect(compiled.byStep[16]?.[0]?.patch).toBe('brass_harmony');
    expect(compiled.byStep[32]?.[0]?.patch).toBe('lead_heroic');
  });

  it('setTempoScale clamps to [0.75, 1.25] and scales BOTH step dur and noteOff times cleanly', () => {
    const simpleTrack: TrackData = {
      id: 'bgm_boss_act',
      title: 'Tempo Test',
      bpm: 120, // base stepDur = 0.125s
      key: 'E minor',
      channels: [{ channel: 0, patch: 'bass_slap', volume: 1, pan: 0 }],
      intro: [],
      loop: [
        {
          name: 'bar',
          bars: 1,
          patterns: { 0: 'E2 - - - G2 - - - A2 - - - B2 - - -' }, // 4-step notes
        },
      ],
    };

    const measure = (requestedScale: number): { applied: number; stepDelta: number; noteLen: number } => {
      let now = 0;
      const { sink, rec } = detailedSink();
      const seq = new Sequencer(sink, () => now, { timers: null });
      const applied = seq.setTempoScale(requestedScale);
      seq.register(simpleTrack);
      seq.play('bgm_boss_act');
      for (let k = 0; k < 60; k++) {
        now += 0.025;
        seq.tick();
      }
      return {
        applied,
        stepDelta: rec.ons[1]!.time - rec.ons[0]!.time,
        noteLen: rec.offs[0]!.time - rec.ons[0]!.time,
      };
    };

    expect(MIN_TEMPO_SCALE).toBe(0.75);
    expect(MAX_TEMPO_SCALE).toBe(1.25);

    const normal = measure(1.0);
    const fast = measure(2.0); // clamped to 1.25
    const slow = measure(0.2); // clamped to 0.75
    const nanScale = measure(Number.NaN);

    expect(fast.applied).toBe(1.25);
    expect(slow.applied).toBe(0.75);
    expect(nanScale.applied).toBe(1);

    // Base 4-step interval = 0.5s. At 1.25x -> 0.4s; at 0.75x -> 0.6667s.
    expect(normal.stepDelta).toBeCloseTo(0.5, 6);
    expect(fast.stepDelta).toBeCloseTo(0.5 / 1.25, 6);
    expect(slow.stepDelta).toBeCloseTo(0.5 / 0.75, 6);

    // NoteOff duration also scales cleanly (`4 * dur - 0.012`).
    expect(normal.noteLen).toBeCloseTo(0.5 - 0.012, 6);
    expect(fast.noteLen).toBeCloseTo(0.5 / 1.25 - 0.012, 6);
    expect(slow.noteLen).toBeCloseTo(0.5 / 0.75 - 0.012, 6);
  });
});
