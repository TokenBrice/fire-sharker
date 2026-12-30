/**
 * Same-origin `AudioWorkletProcessor` wrapping `FmSynthCore`.
 *
 * Bundled by Vite as a standalone module (`engine.ts` loads it via `?worker&url`), so the
 * DSP core, patch bank and SFX bank are compiled in. All voice state lives on the audio
 * thread: the main thread only posts tiny timestamped messages (`noteOn`, `noteOff`,
 * `sfxTrigger`, `setMix`, `allNotesOff`, `batch`) — zero AudioNode churn / GC per note.
 *
 * Outputs: [0] = music bus (stereo), [1] = SFX bus (stereo). If the host only provides one
 * output, SFX is mixed into it.
 */
import { FmSynthCore } from './fmCore';
import { PATCH_BANK } from './patches';
import { SFX_BANK } from './sfx';
import { FM_PROCESSOR_NAME, type WorkletInMessage } from './types';

interface ProcessorBase {
  readonly port: MessagePort;
}

/** Subset of `AudioWorkletGlobalScope` (not part of the DOM lib typings). */
interface WorkletScope {
  readonly sampleRate: number;
  readonly currentFrame: number;
  readonly AudioWorkletProcessor?: new () => ProcessorBase;
  registerProcessor?(name: string, ctor: new () => ProcessorBase): void;
}

const scope = globalThis as unknown as WorkletScope;

function copyInto(dst: Float32Array | undefined, src: Float32Array, n: number, add: boolean): void {
  if (!dst) return;
  if (add) for (let i = 0; i < n; i++) dst[i] = (dst[i] as number) + (src[i] as number);
  else if (src.length === n) dst.set(src);
  else for (let i = 0; i < n; i++) dst[i] = src[i] as number;
}

if (scope.AudioWorkletProcessor && scope.registerProcessor) {
  const Base = scope.AudioWorkletProcessor;

  class FmSynthProcessor extends Base {
    private readonly core = new FmSynthCore(scope.sampleRate, { patches: PATCH_BANK, sfx: SFX_BANK });

    constructor() {
      super();
      // Messages can arrive before the first `process()`. Schedule them on the host clock,
      // or that block would jump past every delayed step at once.
      this.core.frame = scope.currentFrame;
      this.port.onmessage = (e: MessageEvent<WorkletInMessage>): void => {
        if (scope.currentFrame > this.core.frame) this.core.frame = scope.currentFrame;
        this.core.handleMessage(e.data);
      };
    }

    process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
      const music = outputs[0];
      const first = music?.[0];
      if (!music || !first) return true;
      const n = first.length;
      const core = this.core;
      core.render(n, scope.currentFrame);
      copyInto(music[0], core.musicL, n, false);
      copyInto(music[1], core.musicR, n, false);
      const sfx = outputs[1];
      if (sfx && sfx.length > 0) {
        copyInto(sfx[0], core.sfxL, n, false);
        copyInto(sfx[1], core.sfxR, n, false);
      } else {
        copyInto(music[0], core.sfxL, n, true);
        copyInto(music[1], core.sfxR, n, true);
      }
      return true;
    }
  }

  scope.registerProcessor(FM_PROCESSOR_NAME, FmSynthProcessor);
}
