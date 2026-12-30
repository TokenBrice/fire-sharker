import { describe, expect, it } from 'vitest';
import { PATCH_BANK } from '@audio/patches';
import { Sequencer, compileTrack } from '@audio/sequencer';
import { CORE_TRACK_IDS, getTrackDef } from '@audio/tracks/registry';
import { BGM_SECTOR7 } from '@audio/tracks/sector7';
import { BGM_SECTOR8 } from '@audio/tracks/sector8';
import { BGM_SECTOR9 } from '@audio/tracks/sector9';
import { BGM_SECTOR10 } from '@audio/tracks/sector10';
import { BGM_BOSS_OTAKEBI, BGM_BOSS_SOVEREIGN } from '@audio/tracks/bosses';
import type { FmPatch, TrackData, TrackId } from '@audio/types';
import {
  SR,
  makeCore,
  pitchClasses,
  renderFrames,
  renderFullTrack,
  renderThroughSequencer,
  scale,
  stats,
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

const ACT45_STAGE_TRACKS: readonly [
  TrackId,
  TrackData,
  number,
  12 | 16,
  string,
  Set<number>,
][] = [
  ['bgm_sector7', BGM_SECTOR7, 148, 16, 'G Phrygian dominant', scale('G', 'Ab', 'B', 'C', 'D', 'Eb', 'F')],
  ['bgm_sector8', BGM_SECTOR8, 142, 12, 'A minor', scale('A', 'B', 'C', 'D', 'E', 'F', 'G')],
  ['bgm_sector9', BGM_SECTOR9, 156, 16, 'Bb minor', scale('Bb', 'C', 'Db', 'Eb', 'F', 'Gb', 'Ab', 'A')],
  ['bgm_sector10', BGM_SECTOR10, 162, 16, 'C minor', scale('C', 'D', 'Eb', 'F', 'G', 'Ab', 'Bb', 'B')],
];

const ACT45_ALL_TRACKS: readonly (readonly [TrackId, TrackData, Set<number>])[] = [
  ...ACT45_STAGE_TRACKS.map(([id, t, , , , allowed]) => [id, t, allowed] as const),
  ['bgm_boss_sovereign', BGM_BOSS_SOVEREIGN, scale('G', 'Ab', 'A', 'Bb', 'C', 'D', 'Eb', 'F#')],
];

/** The tempo and opening checks share one normal-speed Sovereign render. */
let sovereignRender: TrackRender | undefined;
function sovereignAtNormalSpeed(): TrackRender {
  return (sovereignRender ??= renderThroughSequencer(BGM_BOSS_SOVEREIGN, 6, 1));
}

function countMinor2ndClashes(track: TrackData): number {
  const c = compileTrack(track);
  const active: number[][] = Array.from({ length: c.totalSteps }, () => []);
  for (let st = 0; st < c.totalSteps; st++) {
    for (const note of c.byStep[st] ?? []) {
      if (note.channel < 0 || note.channel > 3) continue;
      for (let k = 0; k < note.steps && st + k < c.totalSteps; k++) {
        (active[st + k] as number[]).push(note.note);
      }
    }
  }
  let clashes = 0;
  for (const sounding of active) {
    let hit = false;
    for (let i = 0; i < sounding.length && !hit; i++) {
      for (let j = i + 1; j < sounding.length; j++) {
        const diff = Math.abs((sounding[i] as number) - (sounding[j] as number)) % 12;
        if (diff === 1 || diff === 11) {
          hit = true;
          break;
        }
      }
    }
    if (hit) clashes++;
  }
  return clashes;
}

function analyzeLeadLoop(track: TrackData): {
  uniquePitches: number;
  minMidi: number;
  maxMidi: number;
  range: number;
  straight8thRatio: number;
  syncopation16thRatio: number;
  restSteps: number;
} {
  const c = compileTrack(track);
  const loopSteps = c.totalSteps - c.loopStart;
  const active = new Array<boolean>(loopSteps).fill(false);
  const notes: { step: number; note: number; steps: number }[] = [];
  for (let st = c.loopStart; st < c.totalSteps; st++) {
    for (const n of c.byStep[st] ?? []) {
      if (n.channel !== 1) continue;
      const rel = st - c.loopStart;
      notes.push({ step: rel, note: n.note, steps: n.steps });
      for (let k = 0; k < n.steps && rel + k < loopSteps; k++) active[rel + k] = true;
    }
  }
  const uniquePitches = new Set(notes.map((n) => n.note)).size;
  const minMidi = Math.min(...notes.map((n) => n.note));
  const maxMidi = Math.max(...notes.map((n) => n.note));
  const straight8ths = notes.filter((n) => n.steps === 2 && n.step % 2 === 0).length;
  const sync16 = notes.filter(
    (n) => n.steps === 1 || (c.stepsPerBar === 16 ? n.step % 2 === 1 : n.step % 3 !== 0),
  ).length;
  return {
    uniquePitches,
    minMidi,
    maxMidi,
    range: maxMidi - minMidi,
    straight8thRatio: straight8ths / notes.length,
    syncopation16thRatio: sync16 / notes.length,
    restSteps: active.filter((x) => !x).length,
  };
}

describe('Act IV–V YM2612 FM-Rock OST Overhaul (S7–S10 & Crimson Sovereign)', () => {
  it('organ_sovereign and synth_brass_edge render finite, bounded, audible, mutually distinct waveforms', () => {
    const names = ['organ_sovereign', 'synth_brass_edge'] as const;
    const renders = new Set<string>();
    for (const name of names) {
      const patch = PATCH_BANK[name] as FmPatch;
      expect(patch, name).toBeDefined();
      expect(patch.kind).toBe('fm');
      expect(patch.name).toBe(name);
      expect(patch.ops).toHaveLength(4);
      const core = makeCore();
      core.noteOn(0, name, 60, 1);
      const buf = renderFrames(core, SR);
      const s = stats(buf);
      expect(s.finite, `${name} finite`).toBe(true);
      expect(s.peak, `${name} bounded`).toBeLessThanOrEqual(1);
      expect(s.peak, `${name} audible`).toBeGreaterThan(0.05);
      expect(s.rms, `${name} energy`).toBeGreaterThan(0.01);
      expect(s.zeroCrossings, `${name} pitched`).toBeGreaterThan(100);
      renders.add(`${s.zeroCrossings}/${s.rms.toFixed(3)}`);
    }
    expect(renders.size).toBe(names.length);
  });

  it('enforces Act IV–V compositional guards: distinct keys/meters/grooves, 24b+ stage loops, 32b+ Sovereign concerto & zero minor-2nd clashes', () => {
    // Distinct BPMs and keys across all 4 Act IV–V stages + Sovereign
    expect(new Set(ACT45_STAGE_TRACKS.map(([, , bpm]) => bpm)).size).toBe(4);
    expect(new Set([...ACT45_STAGE_TRACKS.map(([, , , , key]) => key), BGM_BOSS_SOVEREIGN.key]).size).toBe(5);

    // Zero copy-pasted drum kits across all loop sections of S7–S10 & Sovereign
    const drumSigs = new Set<string>();
    let totalLoopSections = 0;

    for (const [id, track, bpm, stepsPerBar, key] of ACT45_STAGE_TRACKS) {
      expect(track.bpm, id).toBe(bpm);
      expect(track.stepsPerBar, id).toBe(stepsPerBar);
      expect(track.key, id).toBe(key);
      expect(track.intro.reduce((a, s) => a + s.bars, 0), `${id} 4-bar intro`).toBe(4);
      const loopBars = track.loop.reduce((a, s) => a + s.bars, 0);
      expect(loopBars, `${id} loop >= 24 bars`).toBeGreaterThanOrEqual(24);
      expect(countMinor2ndClashes(track), `${id} zero minor-2nd clashes`).toBe(0);

      const lead = analyzeLeadLoop(track);
      expect(lead.maxMidi, `${id} lead <= F6`).toBeLessThanOrEqual(89);
      expect(lead.straight8thRatio, `${id} straight 8ths <= 52%`).toBeLessThanOrEqual(0.52);
      expect(lead.syncopation16thRatio, `${id} 16th/sync >= 15%`).toBeGreaterThanOrEqual(0.15);
      expect(lead.restSteps, `${id} rests >= 6`).toBeGreaterThanOrEqual(6);

      for (const s of track.loop) {
        totalLoopSections++;
        drumSigs.add(`${s.patterns[4]}||${s.patterns[5]}||${s.patterns[6]}`);
      }
    }

    // S8 specifically uses 12/8 meter
    expect(BGM_SECTOR8.stepsPerBar).toBe(12);

    // Crimson Sovereign finale concerto guards
    expect(BGM_BOSS_SOVEREIGN.bpm).toBe(170);
    expect(BGM_BOSS_SOVEREIGN.key).toBe('G harmonic minor');
    expect(BGM_BOSS_SOVEREIGN.channels).not.toBe(BGM_BOSS_OTAKEBI.channels);
    expect(BGM_BOSS_SOVEREIGN.intro.reduce((a, s) => a + s.bars, 0)).toBe(4);
    expect(BGM_BOSS_SOVEREIGN.loop.length).toBeGreaterThanOrEqual(3);
    expect(BGM_BOSS_SOVEREIGN.loop.reduce((a, s) => a + s.bars, 0)).toBeGreaterThanOrEqual(32);
    expect(countMinor2ndClashes(BGM_BOSS_SOVEREIGN)).toBe(0);

    const sovLead = analyzeLeadLoop(BGM_BOSS_SOVEREIGN);
    expect(sovLead.uniquePitches, 'Sovereign >= 22 unique lead pitches').toBeGreaterThanOrEqual(22);
    expect(sovLead.range, 'Sovereign >= 26-semitone lead range').toBeGreaterThanOrEqual(26);
    expect(sovLead.maxMidi, 'Sovereign lead <= G6').toBeLessThanOrEqual(91);
    expect(sovLead.straight8thRatio, 'Sovereign straight 8ths < 45%').toBeLessThan(0.45);
    expect(sovLead.syncopation16thRatio, 'Sovereign 16th/sync >= 25%').toBeGreaterThanOrEqual(0.25);
    expect(sovLead.restSteps, 'Sovereign rests >= 8').toBeGreaterThanOrEqual(8);

    for (const s of BGM_BOSS_SOVEREIGN.loop) {
      totalLoopSections++;
      drumSigs.add(`${s.patterns[4]}||${s.patterns[5]}||${s.patterns[6]}`);
    }
    expect(drumSigs.size).toBe(totalLoopSections);
  });

  it.each(ACT45_ALL_TRACKS)('%s is in-key, uses all 7 music channels, valid channelPatches overrides, and renders finite bounded PCM across every section with no DC drift', (id, track, allowed) => {
    for (const pc of pitchClasses(track)) expect(allowed.has(pc), `${id} pitch class ${pc}`).toBe(true);
    const compiled = compileTrack(track);
    const usedCh = new Set(compiled.byStep.flatMap((s) => s.map((n) => n.channel)));
    expect([...usedCh].sort(), id).toEqual([0, 1, 2, 3, 4, 5, 6]);

    for (const section of [...track.intro, ...track.loop]) {
      for (const [ch, override] of Object.entries(section.channelPatches ?? {})) {
        expect(PATCH_BANK[override ?? ''], `${id}/${section.name} ch${ch} → ${override}`).toBeDefined();
        expect(track.channels.find((c) => c.channel === Number(ch))?.patch, `${id}/${section.name} ch${ch}`).not.toBe(
          override,
        );
      }
    }

    // Full-pass offline PCM render of every section + channelPatches override
    const sections = renderFullTrack(track);
    expect(sections.map((s) => s.name)).toEqual([...track.intro, ...track.loop].map((s) => s.name));
    for (const s of sections) {
      expect(s.notes, `${id}/${s.name} notes`).toBeGreaterThan(20);
      expect(s.rms, `${id}/${s.name} audible RMS > 0.05`).toBeGreaterThan(0.05);
      expect(s.peak, `${id}/${s.name} peak <= 0.95`).toBeLessThanOrEqual(0.95);
      expect(s.dc, `${id}/${s.name} bounded DC`).toBeLessThan(0.06);
    }
  });

  it('bgm_boss_sovereign escalates cleanly with setTempoScale(1.15): faster steps AND note-offs, finite, bounded, healthy', () => {
    const base = sovereignAtNormalSpeed();
    const fast = renderThroughSequencer(BGM_BOSS_SOVEREIGN, 6, 1.15);
    expect(fast.position / base.position).toBeGreaterThan(1.12);
    expect(fast.position / base.position).toBeLessThan(1.18);
    expect(fast.ons).toBeGreaterThan(base.ons);
    const stepDelta = (r: TrackRender): number => (r.onTimes[1] as number) - (r.onTimes[0] as number);
    expect(stepDelta(fast) / stepDelta(base)).toBeCloseTo(1 / 1.15, 3);
    const keyDown = (r: TrackRender): number => (r.offTimes[0] as number) - (r.onTimes[0] as number);
    expect(keyDown(fast)).toBeLessThan(keyDown(base));
    expect(keyDown(fast) / keyDown(base)).toBeCloseTo(1 / 1.15, 2);
    for (const [name, buf] of [['L', fast.L], ['R', fast.R]] as const) {
      const s = stats(buf);
      expect(s.finite, `sovereign tempo 1.15 ${name} finite`).toBe(true);
      expect(s.peak, `sovereign tempo 1.15 ${name} peak <= 0.92`).toBeLessThanOrEqual(0.92);
      expect(s.rms, `sovereign tempo 1.15 ${name} healthy RMS`).toBeGreaterThan(0.02);
    }
  });

  it('the opening checks cover every Act IV–V catalog track', () => {
    // ostCoreActs1to3 uses the same rule to prove that the three OST suites cover all 26 tracks.
    const act45 = CORE_TRACK_IDS.filter((id) => /^bgm_(?:sector(?:[7-9]|10)|boss_sovereign)$/.test(id));
    expect(ACT45_ALL_TRACKS.map(([id]) => id)).toEqual(act45);
  });

  it.each(ACT45_ALL_TRACKS)('%s stays within strict DSP bounds through Sequencer + FmSynth', (id) => {
    const r = id === 'bgm_boss_sovereign' ? sovereignAtNormalSpeed() : renderThroughSequencer(getTrackDef(id), OPENING_SECONDS);
    expectOpeningDsp(id, r);
  });
});
