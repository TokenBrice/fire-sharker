import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { CLASSIC_PSG_DEFAULT_GAIN, FmSynthCore } from '@audio/fmCore';
import { Sequencer } from '@audio/sequencer';
import { CLASSIC_FM_PATCHES } from '@audio/tracks/classic';
import { classicFallbackGain } from '@audio/tracks/classic/fallbackGain';
import { CLASSIC_TRACK_IDS, CORE_TRACK_IDS, getTrackDef } from '@audio/tracks/registry';
import { isStreamTrack } from '@audio/types';

// FFmpeg ebur128 at 48 kHz stereo, measured immediately before the shared
// music bus. Decoded Ogg at 0.96 vs untrimmed FmSynthCore output (MUSIC_HEADROOM = 0.36),
// each over its own loop bounds (full cue for the two non-looping Ogg endings).
const levels = [
  ['bgm_classic_s1',       -16.438, -13.575],
  ['bgm_classic_s2',       -16.376, -14.919],
  ['bgm_classic_s3',       -16.489, -13.749],
  ['bgm_classic_s4',       -16.474, -13.848],
  ['bgm_classic_s5',       -16.477, -14.913],
  ['bgm_classic_clear',    -16.449, -16.513],
  ['bgm_classic_victory',  -16.250, -18.688],
  ['bgm_classic_gameover', -16.295, -17.534],
] as const;

it('covers the Classic catalogue and leaves Core and idle playback at unity', () => {
  expect(levels.map(([id]) => id)).toEqual(CLASSIC_TRACK_IDS);
  for (const id of [...CORE_TRACK_IDS, null]) expect(classicFallbackGain(id)).toBe(1);
});

it.each(levels)('%s trim compensates the measured fallback loudness gap', (id, decoded, untrimmed) => {
  const gain = classicFallbackGain(id);
  expect(gain).toBeGreaterThan(0);
  expect(gain).toBeLessThanOrEqual(1.5); // worklet velocity ceiling
  const estimate = untrimmed + 20 * Math.log10(gain);
  expect(Math.abs(estimate - decoded)).toBeLessThanOrEqual(1.5);
});

// CLASSIC_MIX_AUDIT=1 pnpm exec vitest run tests/audio/classicMix.test.ts
// Render the full stream to check the nonlinear soft clip. FFmpeg is
// optional for development and never needed by the game or normal suite.
if (process.env.CLASSIC_MIX_AUDIT === '1') {
  it.each(levels)('%s renders within 1.5 LU of the decoded track', (id, decoded) => {
    const track = getTrackDef(id);
    if (!isStreamTrack(track)) throw new Error(id);
    const rate = 48_000;
    const core = new FmSynthCore(rate, { patches: CLASSIC_FM_PATCHES, sfx: {} });
    const gain = classicFallbackGain(id);
    let frame = 0;
    const seq = new Sequencer({
      noteOn: (channel, patch, note, velocity, pan, time) =>
        core.handleMessage({ type: 'noteOn', channel, patch, note, velocity: velocity * gain, pan, time }),
      noteOff: (channel, time) => core.handleMessage({ type: 'noteOff', channel, time }),
      pitch: (channel, note, time) => core.handleMessage({ type: 'pitch', channel, note, time }),
      psgNoise: (att, time, divider) => core.handleMessage({
        type: 'psgNoise', att, time, gain: CLASSIC_PSG_DEFAULT_GAIN * gain,
        ...(divider === undefined ? {} : { divider }),
      }),
      cancelAll: () => core.allNotesOff('music', true),
    }, () => frame / rate, { timers: null });
    seq.register(track);
    seq.play(id);

    const frameAt = (tick: number) => Math.round(rate * (0.05 + tick / track.tickRateHz));
    const end = frameAt(track.loopEndTick);
    const pcm = new Float32Array(2 * end);
    let peak = 0;
    while (frame < end) {
      seq.tick();
      const n = Math.min(1200, end - frame);
      core.render(n);
      for (let i = 0; i < n; i++) {
        const l = core.musicL[i]!;
        const r = core.musicR[i]!;
        peak = Math.max(peak, Math.abs(l), Math.abs(r));
        pcm[2 * frame] = l;
        pcm[2 * frame + 1] = r;
        frame++;
      }
    }
    expect(peak).toBeLessThanOrEqual(0.72);
    const result = execFileSync('ffmpeg', [
      '-loglevel', 'error', '-f', 'f32le', '-ar', String(rate), '-ac', '2', '-i', '-',
      '-af', 'ebur128=metadata=1,ametadata=print:key=lavfi.r128.I:file=-', '-f', 'null', '-',
    ], { input: pcm.subarray(2 * frameAt(track.loopStartTick)), encoding: 'utf8' });
    const lufs = Number(result.trim().split('=').at(-1));
    expect(Math.abs(lufs - decoded), `${lufs} LUFS vs ${decoded} LUFS`).toBeLessThanOrEqual(1.5);
  });
}
