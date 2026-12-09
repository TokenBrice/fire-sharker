// Types for core.mjs (tests import it; b1).
export interface CoreStageConfigModule {
  readonly mode: 'core';
  readonly stage: string;
  readonly sectorId: string;
  readonly palette: { readonly file: string; readonly order: readonly string[] };
  readonly materials: readonly string[];
  define(ctx: { P: unknown; root: string }): unknown;
}
export function installTsHooks(root: string): void;
export function assembleCoreStage(
  root: string,
  mod: CoreStageConfigModule,
  opts?: { weave?: string; preview?: { frame?: number } | null },
): { files: Record<string, Buffer>; stats: Record<string, unknown>; previews: Record<string, Buffer> };
