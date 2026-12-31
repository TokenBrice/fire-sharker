export interface UnitPackApplyResult {
  pack: string;
  applied: string[];
  imageSha256: string | null;
  manifestSha256: string | null;
}

export function listNb3UnitPacks(): string[];
export function applyNb3UnitPack(packName: string, opts?: { checkOnly?: boolean; base?: { png: Uint8Array; manifestText: string } }): UnitPackApplyResult;
