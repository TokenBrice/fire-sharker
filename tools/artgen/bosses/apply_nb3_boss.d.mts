export interface ApplyNb3BossOptions {
  checkOnly?: boolean;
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
