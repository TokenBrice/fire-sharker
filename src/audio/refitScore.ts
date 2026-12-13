import type { CompiledTrack } from './sequencer';
import type { TrackId } from './types';

const REFIT_VELOCITIES: Partial<Record<TrackId, Readonly<Record<number, number>>>> = {
  bgm_sector2: { 0: 0.5, 3: 0.45, 5: 0.32 }, // slap bass, bell, timpani
  bgm_sector3: { 0: 0.5, 3: 0.36, 5: 0.27 }, // overdrive bass, timpani, anvil
  bgm_sector4: { 0: 0.4, 3: 0.45, 5: 0.3 }, // bass walk, low brass, toms
  bgm_sector5: { 2: 0.54, 3: 0.72, 5: 0.46 }, // bell arpeggio, pad, timpani
  bgm_sector6: { 2: 0.46, 3: 0.64, 5: 0.38 }, // brass harmony, pad, timpani
  bgm_sector7: { 0: 0.46, 3: 0.48, 5: 0.3 }, // overdrive bass, phrygian reed, timpani/anvil
  bgm_sector8: { 0: 0.44, 3: 0.66, 5: 0.34 }, // slap bass, shimmer pad, timpani
  bgm_sector9: { 0: 0.44, 3: 0.52, 5: 0.28 }, // overdrive bass, brass harmony, anvil/timpani
  bgm_sector10: { 2: 0.44, 3: 0.58, 5: 0.36 }, // brass proclamation, starlight bells, timpani
};

/** A temporary two-bar loop. Leave the registered score and its intro intact. */
export function refitScore(source: CompiledTrack): CompiledTrack {
  const scales = REFIT_VELOCITIES[source.id];
  if (!scales) throw new Error(`No Refit score for ${source.id}`);
  const totalSteps = source.stepsPerBar * 2;
  const byStep = source.byStep.slice(0, totalSteps).map((notes, step) =>
    notes.flatMap((note) => {
      const scale = scales[note.channel];
      // Channel 5 switches to a snare roll in the Foundry and Dune intros.
      if (!scale || note.patch === 'snare_fm') return [];
      return [{ ...note, vel: note.vel * scale, steps: Math.min(note.steps, totalSteps - step) }];
    }),
  );
  return { ...source, totalSteps, loopStart: 0, loopMode: 'loop', byStep };
}
