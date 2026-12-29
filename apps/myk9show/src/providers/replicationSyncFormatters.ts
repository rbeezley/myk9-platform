import type { PendingMutation } from '@myk9/replication';
import { PUBLISH_GATE_MESSAGES } from '@/features/payments/onlineEntryGate';
import { UPDATE_ENTRY_HANDLER_RPC } from '@/services/replication/entryHandlerRpc';
import { RECORD_WAIVER_ACCEPTANCES_RPC } from '@/services/replication/paperWaiverRpc';
import { MOVE_UP_ENTRY_RPC } from '@/services/replication/moveUpEntryRpc';

export interface SyncFailedEventDetail {
  count: number;
  mutations: Array<
    Pick<PendingMutation, 'id' | 'tableName' | 'operation' | 'error' | 'failureKind' | 'rpc'>
  >;
  message: string;
}

export const DOWNLOAD_SYNC_FAILURE_TOAST_ID = 'replication-download-failed';
/** MYK9-2748: the least a first-time download failure waits for its one follow-up pass. */
export const DOWNLOAD_FOLLOW_UP_MS = 10_000;
/** MYK9-3198: random extra wait on top, so phones that failed together do not retry together. */
export const DOWNLOAD_FOLLOW_UP_JITTER_MS = 10_000;

/** One follow-up's delay: `DOWNLOAD_FOLLOW_UP_MS` plus up to `DOWNLOAD_FOLLOW_UP_JITTER_MS`. */
export function downloadFollowUpDelayMs(random: () => number = Math.random): number {
  return DOWNLOAD_FOLLOW_UP_MS + Math.floor(random() * DOWNLOAD_FOLLOW_UP_JITTER_MS);
}

const NON_SCORING_RINGSIDE_FIELDS = new Set([
  'run_order',
  'check_in_status',
  'is_in_ring',
  'ring_entry_time',
  'ring_exit_time',
]);

function isPermanentScoreAuthorizationMutation(
  mutation: SyncFailedEventDetail['mutations'][number]
): boolean {
  if (
    mutation.failureKind !== 'authorization' ||
    mutation.tableName !== 'entries' ||
    mutation.rpc?.name !== 'ringside_update_entry'
  ) {
    return false;
  }

  return Object.keys(mutation.rpc.fields ?? {}).some(
    field => !NON_SCORING_RINGSIDE_FIELDS.has(field)
  );
}

const CLASS_JUDGE_REFUSAL_PATTERN = /This class is judged by (.+?)\s*$/i;
const CLASS_NO_JUDGE_REFUSAL = /This class has no judge assigned/i;

/**
 * MYK9-1950: a per-judge passcode wrote to a class another judge holds (SQLSTATE RS403).
 * The stored error is the server's own sentence, which already names the judge; say whose
 * class it is instead of a generic "not authorized" or "sync failed".
 */
export function formatClassJudgeRefusal(
  mutations: SyncFailedEventDetail['mutations']
): string | undefined {
  for (const mutation of mutations) {
    if (mutation.failureKind !== 'authorization' || !mutation.error) continue;
    const named = CLASS_JUDGE_REFUSAL_PATTERN.exec(mutation.error);
    if (named?.[1]) {
      return `Score not saved. This class is judged by ${named[1]}. Ask them to score it, or ask the secretary.`;
    }
    if (CLASS_NO_JUDGE_REFUSAL.test(mutation.error)) {
      return 'Score not saved. This class has no judge assigned. Ask the secretary to assign one.';
    }
  }
  return undefined;
}

export function hasPermanentScoreAuthorizationFailure(detail: SyncFailedEventDetail): boolean {
  return detail.mutations.some(isPermanentScoreAuthorizationMutation);
}

export function splitPermanentScoreAuthorizationFailures(
  detail: SyncFailedEventDetail
): SyncFailedEventDetail[] {
  const authorizationScoreMutations = detail.mutations.filter(
    isPermanentScoreAuthorizationMutation
  );
  if (
    authorizationScoreMutations.length === 0 ||
    authorizationScoreMutations.length === detail.mutations.length
  ) {
    return [detail];
  }

  const otherMutations = detail.mutations.filter(
    mutation => !isPermanentScoreAuthorizationMutation(mutation)
  );
  return [
    {
      ...detail,
      count: authorizationScoreMutations.length,
      mutations: authorizationScoreMutations,
    },
    {
      ...detail,
      count: otherMutations.length,
      mutations: otherMutations,
    },
  ];
}

const TABLE_LABELS: Record<string, string> = {
  shows: 'show',
  trials: 'trial',
  classes: 'class',
  entries: 'entry',
  dogs: 'dog',
  clubs: 'club',
  judge_assignments: 'judge assignment',
  armbands: 'armband',
  waitlist_entries: 'waitlist entry',
  waiver_acceptances: 'paper waiver',
};

const OPERATION_LABELS: Record<string, string> = {
  INSERT: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
};

function objectLabel(tableName: string | undefined): string {
  if (!tableName) return 'change';
  return TABLE_LABELS[tableName] ?? 'change';
}

function actionLabel(operation: string | undefined): string {
  if (!operation) return 'save';
  return OPERATION_LABELS[operation.toUpperCase()] ?? 'save';
}

/** Every refusal here hit the server's one-live-entry-per-dog-per-class index. */
function isDuplicateEntryRefusal(mutations: SyncFailedEventDetail['mutations']): boolean {
  return (
    mutations.length > 0 &&
    mutations.every(mutation => mutation.error?.includes('entries_dog_class_unique_idx'))
  );
}

export function formatSyncFailureToast(detail: SyncFailedEventDetail): string {
  const classJudgeRefusal = formatClassJudgeRefusal(detail.mutations);
  if (classJudgeRefusal) return classJudgeRefusal;
  if (hasPermanentScoreAuthorizationFailure(detail)) {
    return "Score not saved. You're not authorized to score this class. Get a judge passcode or ask the secretary to fix access, then retry.";
  }

  // MYK9-3726: Try again can never succeed, and the refused entry may carry the only record of money.
  if (isDuplicateEntryRefusal(detail.mutations)) {
    return 'This dog is already entered in that class, so the second entry was not added. Discard it. If you took cash or a check for it, write that down first: discarding removes the record.';
  }

  const first = detail.mutations[0];
  // MYK9-716 / MYK9-979: a publish-gate refusal (a public show clearing its
  // entry window, a show edit-panel status change that would make it public,
  // turning online entries on without Stripe payouts) is the whole answer;
  // say it instead of the generic line. Retrying cannot succeed.
  const gateMessage = PUBLISH_GATE_MESSAGES.find(message => first?.error?.includes(message));
  if (detail.count === 1 && gateMessage) {
    return `We couldn't save this show change. ${gateMessage}`;
  }
  // A class change is one saved write per dog; count the dogs.
  if (
    detail.mutations.length > 0 &&
    detail.mutations.every(mutation => mutation.rpc?.name === MOVE_UP_ENTRY_RPC)
  ) {
    const moves = new Set(
      detail.mutations.map(mutation => String(mutation.rpc?.args?.p_new_entry_id ?? mutation.id))
    );
    return moves.size > 1
      ? `We couldn't change the class of ${moves.size} dogs. Discard to put them back in their old classes, or try again.`
      : "We couldn't change this dog's class. Discard to put the dog back in its old class, or try again.";
  }
  if (
    detail.mutations.length > 0 &&
    detail.mutations.every(m => m.rpc?.name === UPDATE_ENTRY_HANDLER_RPC)
  ) {
    return detail.mutations.length > 1
      ? `We couldn't change the handler on ${detail.mutations.length} entries. Discard to put the old handlers back, or try again.`
      : "We couldn't change this entry's handler. Discard to put the old handler back, or try again.";
  }
  // MYK9-3109: the entry waits behind its paper waiver, so the notice says where the entry is.
  if (
    detail.mutations.length > 0 &&
    detail.mutations.every(m => m.rpc?.name === RECORD_WAIVER_ACCEPTANCES_RPC)
  ) {
    // One write per waiver, and Discard drops every one in this notice.
    const count = detail.mutations.length;
    return count > 1
      ? `We couldn't record ${count} paper waivers, so the entries waiting on them have not been sent and are still saved on this device. Try again, or discard all ${count} waivers to send those entries without them. An entry is still refused if the show needs a waiver it is missing.`
      : "We couldn't record a paper waiver, so the entries waiting on it have not been sent and are still saved on this device. Try again, or discard the waiver to send them without it. An entry is still refused if the show needs that waiver.";
  }
  if (detail.count === 1 && first) {
    return `We couldn't ${actionLabel(first.operation)} this ${objectLabel(first.tableName)}. Try again or discard this change.`;
  }

  return `We couldn't save ${detail.count} changes. Try again or discard these changes.`;
}

/** Starts the technical detail line; the plain-English permission sentence does not. */
export const SYNC_FAILURE_REASON_PREFIX = 'Reason: ';
const REASON_MAX_LENGTH = 160;
const NO_DETAIL_REASON = 'no details were given.';
// "Not authorized to update class <id>" is how the ringside RPCs refuse (MYK9-1993).
const PERMISSION_ERROR_PATTERN =
  /row-level security|rls policy blocked|permission denied|not authorized to|\b42501\b/i;
/** What the queue prepends when it stores a failure (mutation-retry.ts); not the reason. */
const QUEUE_PREFIX_PATTERN = /^(?:non-retryable error|max retries exceeded):\s*/i;

/**
 * The server's reason for a refused write, shown under the failure toast so a
 * secretary (and whoever she calls) can see WHY Retry keeps failing. The
 * headline from `formatSyncFailureToast` stays plain English; this is the
 * detail line. Permission refusals are translated, anything else is the
 * refusal's own message (the server's, or a client timeout), trimmed.
 * The "Reason:" line is deliberate and staff only: `SyncFailureReason` hides it
 * from exhibitor-only accounts (MYK9-1849).
 */
export function formatSyncFailureReason(detail: SyncFailedEventDetail): string | undefined {
  // The headline already says it all; a "Reason:" line would repeat the server's sentence.
  if (formatClassJudgeRefusal(detail.mutations)) return undefined;
  if (isDuplicateEntryRefusal(detail.mutations)) return undefined;
  const first = detail.mutations.find(mutation => mutation.error?.trim());
  const error = first?.error?.trim().replace(QUEUE_PREFIX_PATTERN, '');
  if (!first || !error) return undefined;
  // Rows stored before MYK9-1146 may hold "[object Object]"; never show it.
  if (error.includes('[object Object]')) return `${SYNC_FAILURE_REASON_PREFIX}${NO_DETAIL_REASON}`;
  if (PERMISSION_ERROR_PATTERN.test(error)) {
    return `You don't have permission to change this ${objectLabel(first.tableName)}.`;
  }
  const clipped =
    error.length > REASON_MAX_LENGTH ? `${error.slice(0, REASON_MAX_LENGTH - 1)}…` : error;
  return `${SYNC_FAILURE_REASON_PREFIX}${clipped}`;
}

export function formatDownloadFailureToast(
  failures: Array<{ name: string; error: string }>
): string {
  const first = failures[0];
  const label = first ? objectLabel(first.name) : 'show data';
  const remainingCount = failures.length - 1;
  const tail =
    remainingCount > 0
      ? ` ${remainingCount} more area${remainingCount === 1 ? '' : 's'} also ${
          remainingCount === 1 ? 'needs' : 'need'
        } to refresh.`
      : '';
  return `We couldn't refresh ${label} data. You can keep using the saved copy while we try again.${tail}`;
}
