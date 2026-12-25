import type { CompiledNote, CompiledTrack } from './sequencer';
import type { TrackId } from './types';

interface RefitProfile {
  readonly velocities: Readonly<Record<number, number>>;
  /** Optional Refit-only pan overrides when muted flight voices leave the stereo field skewed. */
  readonly pans?: Readonly<Record<number, number>>;
  /** Channels whose bar-1 pattern repeats in bar 2 (replaces 2-bar flight snare fills / dropouts). */
  readonly mirrorBar1Channels?: readonly number[];
  /** Optional per-channel bar-2 velocity trim to tame pre-drop bass buildup surges. */
  readonly bar2Scale?: Readonly<Record<number, number>>;
}

const REFIT_PROFILES: Partial<Record<TrackId, RefitProfile>> = {
  bgm_sector1: { velocities: { 0: 0.42, 2: 0.38, 3: 0.36 } }, // slap bass, brass harmony, power chords
  bgm_sector2: { velocities: { 0: 0.5, 3: 0.45, 5: 0.32 } }, // slap bass, bell, timpani
  bgm_sector3: {
    velocities: { 0: 0.64, 3: 0.48, 5: 0.36 }, // overdrive bass, timpani, anvil
    mirrorBar1Channels: [3, 5],
    bar2Scale: { 0: 0.68 },
  },
  bgm_sector4: {
    velocities: { 0: 0.45, 3: 0.52, 5: 0.36 }, // bass walk, low brass, toms
    mirrorBar1Channels: [3, 5],
  },
  bgm_sector5: {
    velocities: { 2: 0.68, 3: 0.92, 5: 0.56 }, // bell arpeggio, pad, timpani
    pans: { 2: 0.06, 3: -0.24 },
  },
  bgm_sector6: {
    velocities: { 2: 0.62, 3: 0.86, 5: 0.5 }, // brass_fanfare, pad, timpani
    pans: { 2: 0.02, 3: -0.24 },
  },
  bgm_sector7: { velocities: { 0: 0.54, 3: 0.56, 5: 0.38 } }, // overdrive bass, phrygian reed, timpani/anvil
  bgm_sector8: { velocities: { 0: 0.48, 3: 0.7, 5: 0.36 } }, // slap bass, shimmer pad, timpani
  bgm_sector9: {
    velocities: { 0: 0.45, 3: 0.52, 5: 0.32 }, // overdrive bass, brass harmony, anvil/timpani
    pans: { 3: -0.06 },
  },
  bgm_sector10: { velocities: { 2: 0.54, 3: 0.7, 5: 0.45 } }, // brass proclamation, starlight bells, timpani
};

/** A temporary two-bar loop. Leave the registered score and its intro intact. */
export function refitScore(source: CompiledTrack): CompiledTrack {
  const profile = REFIT_PROFILES[source.id];
  if (!profile) throw new Error(`No Refit score for ${source.id}`);
  const barSteps = source.stepsPerBar;
  const totalSteps = barSteps * 2;
  const mirrored = profile.mirrorBar1Channels;

  const transform = (note: CompiledNote, step: number): CompiledNote | null => {
    const scale = profile.velocities[note.channel];
    // Channel 5 switches to a snare roll in the Foundry and Dune intros.
    if (!scale || note.patch === 'snare_fm') return null;
    const barTrim = step >= barSteps ? (profile.bar2Scale?.[note.channel] ?? 1) : 1;
    const pan = profile.pans?.[note.channel] ?? note.pan;
    return { ...note, vel: note.vel * scale * barTrim, pan, steps: Math.min(note.steps, totalSteps - step) };
  };

  const byStep = source.byStep.slice(0, totalSteps).map((notes, step) => {
    const out: CompiledNote[] = [];
    const inBar2 = step >= barSteps;
    for (const note of notes) {
      if (inBar2 && mirrored?.includes(note.channel)) continue;
      const mapped = transform(note, step);
      if (mapped) out.push(mapped);
    }
    if (inBar2 && mirrored && mirrored.length > 0) {
      const bar1Notes = source.byStep[step - barSteps] ?? [];
      for (const note of bar1Notes) {
        if (!mirrored.includes(note.channel)) continue;
        const mapped = transform(note, step);
        if (mapped) out.push(mapped);
      }
    }
    return out;
  });
  return { ...source, totalSteps, loopStart: 0, loopMode: 'loop', byStep };
}
