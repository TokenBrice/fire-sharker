import type { TrackId } from '../../types';

// Linear FM + PSG trims before worklet soft clipping. Match each decoded
// Classic loop (or full ending cue) at its existing 0.82 playback gain.
// Apply only to synthesized music events so releases keep their own level
// across track changes, including the automatic Victory → Debrief handoff.
const FALLBACK_GAIN: Readonly<Partial<Record<TrackId, number>>> = {
  bgm_classic_s1: 0.52,
  bgm_classic_s2: 0.61,
  bgm_classic_s3: 0.53,
  bgm_classic_s4: 0.53,
  bgm_classic_s5: 0.6,
  bgm_classic_clear: 0.74,
  bgm_classic_victory: 1.37,
  bgm_classic_gameover: 0.84,
};

export function classicFallbackGain(id: TrackId | null): number {
  return id === null ? 1 : FALLBACK_GAIN[id] ?? 1;
}
