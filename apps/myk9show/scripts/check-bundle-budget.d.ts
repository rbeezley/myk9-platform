export interface BundleStats {
  initialJsKb: number;
  initialCssKb: number;
  largestChunk: { file: string; kb: number };
  /** The router file (signed-in shell); null when a collected build has none. */
  routerChunk?: { file: string; kb: number } | null;
  initialJsFiles?: Array<{ file: string; kb: number }>;
  initialCssFiles?: Array<{ file: string; kb: number }>;
  chunkCount?: number;
  /** Startup files (and the router) carrying react-dom/server (must be empty). */
  serverRenderStartupFiles?: string[];
  /** SHELL_CHUNKS names no built chunk carries (must be empty). */
  shellChunksMissing?: string[];
  /** Chunks carrying the missing-variable throw; any entry means the build is not the app. */
  builtWithoutEnvironmentFiles?: string[];
  pdfChunkFiles?: string[];
  pdfStaticImports?: PdfStaticImport[];
  /** Precached chunks that statically import an on-demand chunk (must be empty). */
  onDemandStaticImports?: Array<{ importer: string; imported: string }>;
  /** ON_DEMAND_CHUNKS names no built chunk carries (must be empty). */
  onDemandMissing?: string[];
  precacheManifestFound?: boolean;
  precacheFileCount?: number;
  precacheTotalKb?: number;
  largestNonCodePrecached?: { file: string; kb: number };
}

export interface PdfStaticImport {
  importer: string;
  imported: string;
  kind: string;
}

export interface PdfChunkPolicy {
  lazyChunkNames: RegExp[];
  tolerated: Array<{ chunkName: string; kind: string; max: number }>;
}

export interface BundleBudgets {
  initialJsKb: number;
  initialCssKb: number;
  maxChunkKb: number;
  routerChunkKb: number;
  precacheTotalKb: number;
  precacheNonCodeFileKb: number;
}

export interface BudgetViolation {
  metric: string;
  actual: number;
  budget: number;
  file?: string;
  imported?: string;
  message?: string;
}

export const BUDGETS: BundleBudgets;
export const ENV_MISSING_MARKER: string;
export const SERVER_RENDER_MARKER: string;
export const SHELL_CHUNKS: string[];
export const ON_DEMAND_CHUNKS: string[];
export const PDF_CHUNK_MARKERS: Array<{ kind: string; marker: string }>;
export const PDF_CHUNK_POLICY: PdfChunkPolicy;
export function chunkName(file: string): string;
export function findPdfStaticImports(
  chunks: Array<{ file: string; source: string }>
): PdfStaticImport[];
export function findOnDemandStaticImports(
  chunks: Array<{ file: string; source: string }>,
  names?: string[]
): Array<{ importer: string; imported: string }>;
export function evaluatePdfChunkImports(
  edges: PdfStaticImport[],
  policy?: PdfChunkPolicy
): BudgetViolation[];
export function staticImportClosure(
  roots: string[],
  chunks: Array<{ file: string; source: string }>
): string[];
export function parsePrecacheUrls(swSource: string): string[];
export function collectBundleStats(distDir: string): BundleStats;
export function evaluateBudgets(stats: BundleStats, budgets?: BundleBudgets): BudgetViolation[];

export interface PrecacheAllowance {
  issue: string;
  kb: number;
  reason: string;
}

export interface PrecacheAllowances {
  entries: PrecacheAllowance[];
  problems: string[];
  totalKb: number;
}

export const PRECACHE_BASE_KB: number;
export const MAX_ALLOWANCE_KB: number;
export const MAX_ALLOWANCE_TOTAL_KB: number;
export const PRECACHE_ALLOWANCE_DIR: string;
export function readPrecacheAllowances(dir?: string): PrecacheAllowances;
