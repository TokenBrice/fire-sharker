export interface FlagSpec {
  /** Accept a read-only `--check`, only as the sole argument. */
  check?: boolean;
  flags?: readonly string[];
  values?: readonly string[];
  optional?: readonly string[];
  /** Flags read as `--flag=value`; every other flag refuses that form. */
  inline?: readonly string[];
  positionals?: boolean;
}
export function flagProblem(argv: readonly string[], spec?: FlagSpec): string | null;
export function isMain(metaUrl: string, spec?: FlagSpec): boolean;
