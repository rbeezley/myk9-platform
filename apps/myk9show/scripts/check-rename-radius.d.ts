export const MAX_RENAMED_PER_PAGE: number;
export function findRenameSpread(
  build: { chunks: Map<string, string>; entry: string | undefined; stamps?: string[] },
  max?: number
): string[];
export function readBuild(distDir: string): {
  chunks: Map<string, string>;
  entry: string | undefined;
  stamps: string[];
  stamped: boolean;
};
