import { PREMIUM_JUDGE_AFFILIATIONS_KEY } from '@/services/database/judges/judgeAffiliationKeys';

export type TableSyncStatus = 'idle' | 'syncing' | 'success' | 'error';

export interface TableSyncResultSummary {
  name: string;
  ok: boolean;
  error?: string | undefined;
  recoveredFromEmptyReplica: boolean;
  /** A download that stayed short of the server's count (MYK9-2254): failed, but never toasted. */
  shortReplica?: boolean | undefined;
}

export interface ClassifiedTableSyncResults {
  tableStatusUpdates: Record<string, TableSyncStatus>;
  downloadFailures: Array<{ name: string; error: string }>;
  recoveredTables: string[];
  abortedTables: Array<{ name: string; error?: string | undefined }>;
}

export function createTablesStatus(
  tableNames: readonly string[],
  status: TableSyncStatus
): Record<string, TableSyncStatus> {
  return Object.fromEntries(tableNames.map(name => [name, status]));
}

export function classifyTableSyncResults(
  results: readonly TableSyncResultSummary[],
  isAbortSyncError: (error?: string) => boolean
): ClassifiedTableSyncResults {
  const downloadFailures: Array<{ name: string; error: string }> = [];
  const recoveredTables: string[] = [];
  const abortedTables: Array<{ name: string; error?: string }> = [];
  const tableStatusUpdates: Record<string, TableSyncStatus> = {};

  for (const { name, ok, error, recoveredFromEmptyReplica, shortReplica } of results) {
    if (ok) {
      tableStatusUpdates[name] ??= 'success';
      if (recoveredFromEmptyReplica) {
        recoveredTables.push(name);
      }
    } else if (shortReplica) {
      // Not ok (status, readiness), but the offline line and checklist already say the copy is
      // incomplete, so it never joins the download-failure toast (docs/INTENT.md).
      tableStatusUpdates[name] = 'error';
    } else if (isAbortSyncError(error)) {
      if (tableStatusUpdates[name] !== 'error') tableStatusUpdates[name] = 'idle';
      abortedTables.push(error === undefined ? { name } : { name, error });
    } else {
      const errorMsg = error || 'Unknown error';
      downloadFailures.push({ name, error: errorMsg });
      tableStatusUpdates[name] = 'error';
    }
  }

  return { tableStatusUpdates, downloadFailures, recoveredTables, abortedTables };
}

export interface DownloadFailureTally {
  /** Failures that already failed on the pass before: the only ones worth a toast. */
  toastable: Array<{ name: string; error: string }>;
  /** Tables whose latest download failed, carried to the next pass. */
  failedTables: Set<string>;
}

/**
 * MYK9-2748: a table's first failed download does not toast. A brand-new session can fail one
 * pass while its identity settles, and one follow-up pass then succeeds, so
 * the red toast stays for a table that fails on two consecutive FULL passes. Full passes only:
 * the provider never calls this for a scoped pass, which toasts every failure at once. A pass
 * only judges the tables it ran.
 */
export function tallyDownloadFailures(
  failures: ReadonlyArray<{ name: string; error: string }>,
  previouslyFailed: ReadonlySet<string>,
  passTableNames: readonly string[]
): DownloadFailureTally {
  const failedTables = new Set(previouslyFailed);
  for (const name of passTableNames) failedTables.delete(name);
  for (const { name } of failures) failedTables.add(name);
  return { toastable: failures.filter(({ name }) => previouslyFailed.has(name)), failedTables };
}

export function getPostSyncInvalidationKeys(tableNames: readonly string[]): string[][] {
  // The judge dashboard reads a denormalized judge_assignments + classes query.
  const keys = [...tableNames.map(name => [name]), ['judges', 'assignments']];
  // MYK9-2292: the premium checklist reads each show judge's affiliation from the server, so it
  // refreshes once an uploaded roster or person edit has actually landed, not when it was queued.
  // It also reads live classes and trials (the judges that print), so their uploads count too.
  if (
    tableNames.some(name => ['judge_assignments', 'people', 'classes', 'trials'].includes(name))
  ) {
    keys.push([PREMIUM_JUDGE_AFFILIATIONS_KEY]);
  }
  return keys;
}

export function shouldRequestPostUploadSync(
  uploadedTables: readonly string[],
  replicatedTableNames: ReadonlySet<string>,
  isSyncing: boolean
): boolean {
  if (isSyncing) return false;

  return uploadedTables.some(table => replicatedTableNames.has(table));
}

/**
 * MYK9-3207: whether the device holds a complete copy for the signed-in user. Only a FULL pass
 * decides it: every table must be ok (a short replica is not ok) and the same user must still be
 * signed in when it ends. A scoped pass leaves it as it was.
 */
export function nextReplicaWarmth(input: {
  current: boolean;
  isFullPass: boolean;
  results: readonly { ok: boolean }[];
  sameUser: boolean;
}): boolean {
  if (!input.isFullPass) return input.current;
  return input.sameUser && input.results.every(result => result.ok);
}
