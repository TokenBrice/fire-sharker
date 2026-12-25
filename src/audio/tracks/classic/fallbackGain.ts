import type { TrackId } from '../../types';

// Linear FM + PSG trims before worklet soft clipping. Match each decoded
// Classic loop (or full ending cue) at its 0.96 playback gain.
// Apply only to synthesized music events so releases keep their own level
// across track changes, including the automatic Victory → Debrief handoff.
const FALLBACK_GAIN: Readonly<Partial<Record<TrackId, number>>> = {
  bgm_classic_s1: 0.72,
  bgm_classic_s2: 0.85,
  bgm_classic_s3: 0.73,
  bgm_classic_s4: 0.74,
  bgm_classic_s5: 0.84,
  bgm_classic_clear: 1.01,
  bgm_classic_victory: 1.32,
  bgm_classic_gameover: 1.15,
};

export function classicFallbackGain(id: TrackId | null): number {
  return id === null ? 1 : FALLBACK_GAIN[id] ?? 1;
}
