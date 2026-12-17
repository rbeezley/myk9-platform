/**
 * A copy of the work on this laptop that has not reached the server (MYK9-3136).
 *
 * The queue lives only in the browser's storage. A secretary who stays without internet all
 * day can lose it if the laptop dies or its browser data is cleared, so she can save the queue
 * to a file she keeps (a folder, a USB stick) and load it back on this or another laptop signed
 * in to the same account. Loading puts each change back in the queue; the normal upload then
 * sends it, with the same version checks as work saved on the spot, so a row changed by someone
 * else in the meantime still shows up as a conflict instead of being overwritten.
 *
 * Only the signed-in account's own changes are saved, waiting and refused. A file holds nothing
 * but the changes themselves, which the account could already send, so it carries no secret.
 */
import {
  databaseManager,
  QUEUE_MAX_SIZE,
  REPLICATION_STORES,
  type PendingMutation,
} from '@myk9/replication';

export const UNSENT_COPY_FORMAT = 'myk9-unsent-work';
export const UNSENT_COPY_VERSION = 1;
/** Far above the 10,000-change queue limit, so a damaged file cannot ask for a huge write. */
const MAX_COPY_CHANGES = QUEUE_MAX_SIZE * 2;
/** The queue's own counter in the sync metadata store (see MutationQueueStore). */
const OPERATIONS: readonly string[] = ['INSERT', 'UPDATE', 'DELETE', 'BATCH_UPDATE'];
const SEQUENCE_METADATA_KEY = '__mutation_sequence__';

export interface UnsentWorkCopy {
  format: typeof UNSENT_COPY_FORMAT;
  version: typeof UNSENT_COPY_VERSION;
  savedAt: string;
  /** The account the changes were made under; only that account can load the file. */
  accountId: string;
  changes: PendingMutation[];
}

export type ParseCopyResult = { ok: true; copy: UnsentWorkCopy } | { ok: false; reason: string };

export type RestoreCopyResult =
  { ok: true; restored: number; alreadyHere: number } | { ok: false; reason: string };

function compareOrder(a: PendingMutation, b: PendingMutation): number {
  const sa = a.sequenceNumber ?? Number.MAX_SAFE_INTEGER;
  const sb = b.sequenceNumber ?? Number.MAX_SAFE_INTEGER;
  if (sa !== sb) return sa - sb;
  if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
  return a.id.localeCompare(b.id);
}

/** Every unsent change this account has on this laptop: waiting plus refused, in queue order. */
export async function readUnsentChanges(accountId: string): Promise<PendingMutation[]> {
  const db = await databaseManager.getDatabase('MutationManager');
  const [pending, failed] = await Promise.all([
    db.getAll(REPLICATION_STORES.PENDING_MUTATIONS) as Promise<PendingMutation[]>,
    db.getAll(REPLICATION_STORES.FAILED_MUTATIONS) as Promise<PendingMutation[]>,
  ]);
  return [...pending, ...failed].filter(m => m.authUserId === accountId).sort(compareOrder);
}

export async function buildUnsentWorkCopy(accountId: string): Promise<UnsentWorkCopy> {
  return {
    format: UNSENT_COPY_FORMAT,
    version: UNSENT_COPY_VERSION,
    savedAt: new Date().toISOString(),
    accountId,
    changes: await readUnsentChanges(accountId),
  };
}

export function unsentCopyFileName(savedAt: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = `${savedAt.getFullYear()}-${pad(savedAt.getMonth() + 1)}-${pad(savedAt.getDate())}`;
  const time = `${pad(savedAt.getHours())}${pad(savedAt.getMinutes())}`;
  return `myk9-unsent-work-${day}-${time}.json`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isChange(value: unknown): value is PendingMutation {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.tableName === 'string' &&
    value.tableName.length > 0 &&
    typeof value.rowId === 'string' &&
    typeof value.timestamp === 'number' &&
    isRecord(value.data) &&
    OPERATIONS.includes(value.operation as string)
  );
}

const NOT_OURS = "That file isn't a saved copy of unsent work from myK9Show.";

/** Reads a saved copy back from its text, refusing anything that is not exactly one. */
export function parseUnsentWorkCopy(text: string): ParseCopyResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: NOT_OURS };
  }
  if (!isRecord(raw) || raw.format !== UNSENT_COPY_FORMAT) return { ok: false, reason: NOT_OURS };
  if (raw.version !== UNSENT_COPY_VERSION) {
    return { ok: false, reason: 'That copy was saved by a newer version of myK9Show.' };
  }
  if (typeof raw.accountId !== 'string' || typeof raw.savedAt !== 'string') {
    return { ok: false, reason: NOT_OURS };
  }
  if (!Array.isArray(raw.changes) || raw.changes.length > MAX_COPY_CHANGES) {
    return { ok: false, reason: NOT_OURS };
  }
  if (!raw.changes.every(isChange)) {
    return { ok: false, reason: 'That copy is damaged. Nothing was loaded.' };
  }
  return {
    ok: true,
    copy: {
      format: UNSENT_COPY_FORMAT,
      version: UNSENT_COPY_VERSION,
      savedAt: raw.savedAt,
      accountId: raw.accountId,
      changes: raw.changes,
    },
  };
}

/** The change as a fresh waiting one: this account owns it, with none of the old bookkeeping. */
function asWaitingChange(change: PendingMutation, accountId: string): PendingMutation {
  const fresh: PendingMutation = {
    ...change,
    authUserId: accountId,
    status: 'pending',
    retries: 0,
  };
  for (const key of [
    'error',
    'failureKind',
    'failedAt',
    'nextRetryAt',
    'transportRetries',
    'occRetries',
    'ownerIsAnonymous',
    'showId',
    'ringsideClaim',
  ] as const) {
    delete fresh[key];
  }
  return fresh;
}

/**
 * Puts a saved copy's changes back in this laptop's queue, in their original order after
 * whatever is already waiting. A change already on this laptop (same id) is left alone, so
 * loading the same file twice sends nothing twice. All or nothing: one transaction.
 */
export interface QueueSequencer {
  next: (persisted: number | undefined) => number;
}

export async function restoreUnsentWorkCopy(
  copy: UnsentWorkCopy,
  accountId: string,
  sequencer: QueueSequencer
): Promise<RestoreCopyResult> {
  if (copy.accountId !== accountId) {
    return {
      ok: false,
      reason: 'That copy was saved under a different account. Sign in to that account to load it.',
    };
  }
  const db = await databaseManager.getDatabase('MutationManager');
  const tx = db.transaction(
    [
      REPLICATION_STORES.PENDING_MUTATIONS,
      REPLICATION_STORES.FAILED_MUTATIONS,
      REPLICATION_STORES.SYNC_METADATA,
      REPLICATION_STORES.REPLICATED_TABLES,
    ],
    'readwrite'
  );
  try {
    const pendingStore = tx.objectStore(REPLICATION_STORES.PENDING_MUTATIONS);
    const failedStore = tx.objectStore(REPLICATION_STORES.FAILED_MUTATIONS);
    const metadata = tx.objectStore(REPLICATION_STORES.SYNC_METADATA);
    const existing = (await pendingStore.getAll()) as PendingMutation[];
    const known = new Set(existing.map(m => m.id));
    for (const failed of (await failedStore.getAll()) as PendingMutation[]) known.add(failed.id);

    const toAdd = [...copy.changes].sort(compareOrder).filter(change => !known.has(change.id));
    if (existing.length + toAdd.length > QUEUE_MAX_SIZE) {
      tx.abort();
      await tx.done.catch(() => undefined);
      return {
        ok: false,
        reason:
          'This laptop already holds too many unsent changes to add that copy. Nothing was loaded.',
      };
    }

    // A change to a row this laptop has never loaded cannot show a conflict if the server's
    // copy has moved on, so the show's data must be on this laptop first.
    const rows = tx.objectStore(REPLICATION_STORES.REPLICATED_TABLES);
    let missingRows = 0;
    for (const change of toAdd) {
      if (change.operation === 'INSERT') continue;
      if (!(await rows.get([change.tableName, String(change.rowId)]))) missingRows += 1;
    }
    if (missingRows > 0) {
      tx.abort();
      await tx.done.catch(() => undefined);
      return {
        ok: false,
        reason:
          'This laptop has not loaded the show these changes belong to. Open the show while connected so its data loads, then load the copy again. Nothing was loaded.',
      };
    }

    const record = (await metadata.get(SEQUENCE_METADATA_KEY)) as { value?: number } | undefined;
    const failedMax = Math.max(
      0,
      ...((await failedStore.getAll()) as PendingMutation[]).map(m => m.sequenceNumber ?? 0)
    );
    // Numbered through the queue's own counter, so it moves in memory as well as on disk and a
    // change made right after loading sorts after the loaded ones.
    let sequence = Math.max(
      record?.value ?? 0,
      failedMax,
      ...existing.map(m => m.sequenceNumber ?? 0)
    );
    for (const change of toAdd) {
      sequence = sequencer.next(sequence);
      void pendingStore.put({ ...asWaitingChange(change, accountId), sequenceNumber: sequence });
    }
    if (toAdd.length > 0) {
      void metadata.put({ tableName: SEQUENCE_METADATA_KEY, value: sequence });
    }
    await tx.done;
    return { ok: true, restored: toAdd.length, alreadyHere: copy.changes.length - toAdd.length };
  } catch (error) {
    try {
      tx.abort();
    } catch {
      /* already finished */
    }
    await tx.done.catch(() => undefined);
    throw error;
  }
}
