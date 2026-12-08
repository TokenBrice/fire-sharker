// Types for tests/tools/tilegenStage.test.ts.
export interface SmokeResult {
  readonly palette: readonly string[];
  readonly files: Readonly<Record<string, Buffer>>;
  readonly stats: {
    readonly tiles: number;
    readonly agreement: { readonly centres: number; readonly centreWaterSolid: number; readonly area: number };
    readonly vertexMaterials: readonly number[];
  };
  readonly previews: Readonly<Record<string, Buffer>>;
}
export function smokeStage(opts?: { stage?: string; ramp?: 'harbourNavy' | 'tropicalTurquoise' | 'arcticSlate'; preview?: { frame: number } | null }): SmokeResult;
