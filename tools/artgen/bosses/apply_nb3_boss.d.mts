import type { RgbaImage } from '../../gfx/metrics.mjs';

export interface ApplyNb3BossOptions {
  checkOnly?: boolean;
  /** In-memory base render to overlay instead of the committed sheet and manifest. */
  base?: { png: Uint8Array; manifestText: string };
  maxHullColors?: number;
  maxMachineColors?: number;
}

export interface ApplyNb3BossResult {
  packName: string;
  sha256: string;
  manifestSha256: string;
  machineColors: number;
  applied: Array<{ id: string; uniqueColors: number; opaquePixels: number }>;
}

export function applyNb3BossPack(packName: string, opts?: ApplyNb3BossOptions): ApplyNb3BossResult;

export interface OverlaidPack {
  png: Buffer;
  manifestText: string;
  manifest: {
    imageSha256: string;
    sprites: Array<{ id: string; x: number; y: number; w: number; h: number; [field: string]: unknown }>;
    [field: string]: unknown;
  };
  sheet: RgbaImage;
}

/** Paints the committed `nb3_sources` into a boss builder's `buildPack()` result, in memory. */
export function overlayNb3Sources(packName: string, pack: { png: Uint8Array; manifestText: string }): OverlaidPack;
