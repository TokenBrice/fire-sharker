// Types for assemble.mjs (tests import it; w3).
export interface StageConfigModule {
  readonly stage: string;
  readonly palette: { readonly file: string; readonly order: readonly string[] };
  readonly materials: readonly string[];
  define(ctx: { P: unknown }): unknown;
}
export function assembleStage(
  root: string,
  mod: StageConfigModule,
  opts?: { weave?: string; preview?: { frame?: number } | null },
): { files: Record<string, Buffer>; stats: Record<string, unknown>; previews: Record<string, Buffer> };
