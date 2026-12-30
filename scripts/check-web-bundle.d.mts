export const MAX_STARTUP_GZIP_BYTES: number;

export function extractJsModuleSpecifiers(filePath: string, sourceText: string): {
  staticSpecifiers: string[];
  dynamicSpecifiers: string[];
};

export interface WebBundleCheckResult {
  readonly ok: boolean;
  readonly violations: readonly string[];
  readonly textFilesCount: number;
  readonly bytesScanned: number;
  readonly startupGzipBytes: number;
  readonly startupFiles: readonly { readonly ref: string; readonly rawBytes: number; readonly gzipBytes: number }[];
}

export function checkWebBundle(options?: {
  readonly rootDir?: string;
  readonly distDir?: string;
  readonly postStrip?: boolean;
  readonly maxStartupGzipBytes?: number;
  /** Report async chunk groups that the build no longer emits. Defaults to true only when the script is run directly. */
  readonly requireAsyncGroups?: boolean;
}): WebBundleCheckResult;
