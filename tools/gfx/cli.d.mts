export interface FlagSpec {
  flags?: readonly string[];
  values?: readonly string[];
  optional?: readonly string[];
  positionals?: boolean;
}
export function flagProblem(argv: readonly string[], spec?: FlagSpec): string | null;
export function isMain(metaUrl: string, spec?: FlagSpec): boolean;
