import {
  NOT_ACCEPTED_ENTRY_STATUSES,
  notRunningStateOf,
  SETTLED_ELSEWHERE_ENTRY_STATUSES,
  type NotRunningState,
} from '../../runOrder.ts';
import { PENDING_NOT_RUNNING_LABEL } from './types.ts';

/**
 * MYK9-2387: the one rule for which entries a class's paper sheets list and which of those run.
 *
 * Pure, importing only the shared run-order file (`_shared/runOrder.ts`, MYK9-2630), so the app
 * and a Deno edge function read the same rule. `apps/myk9show/src/lib/reports/sheetEntryRule.test.ts`
 * fails when the app's status classifier drifts from it.
 *
 * Precedence for a dog that will not run: withdrawn, then absent, then pulled (scratched or a
 * check-in `pulled`), then Pending. A lifecycle or recorded-result `withdrawn` / `absent` wins
 * over a check-in `pulled`, as in `notRunningReasonOf`. A declined (rejected) entry and the
 * source half of a move-up are not listed at all.
 */
export interface SheetEntryStateInput {
  entryStatus?: string | null | undefined;
  checkInStatus?: string | null | undefined;
  /** The recorded result (`result_status` / the report entry's `resultText`). */
  resultStatus?: string | null | undefined;
}

export interface SheetEntryState {
  /** On the check-in sheet (running or not). */
  listed: boolean;
  /** The status the sheet prints for a listed dog that will not run; null when it runs. */
  notRunningLabel: string | null;
  /**
   * Whether the entry catalog lists it: decided on the lifecycle and check-in status alone (a
   * runner or a Pending dog), as before MYK9-2387. A result recorded as absent or withdrawn
   * changes the sheet label, not the catalog.
   */
  inCatalog: boolean;
}

export const SHEET_WITHDRAWN_LABEL = 'Withdrawn';
export const SHEET_ABSENT_LABEL = 'Absent';
/** Stored `scratched`, printed "Pulled": the same act, one word (MYK9-632). */
export const SHEET_PULLED_LABEL = 'Pulled';

const LABEL_OF: Record<NotRunningState, string> = {
  withdrawn: SHEET_WITHDRAWN_LABEL,
  absent: SHEET_ABSENT_LABEL,
  pulled: SHEET_PULLED_LABEL,
  pending: PENDING_NOT_RUNNING_LABEL,
};

export function sheetEntryState(input: SheetEntryStateInput): SheetEntryState {
  const status = input.entryStatus?.trim().toLowerCase() ?? '';
  if (SETTLED_ELSEWHERE_ENTRY_STATUSES.has(status) || NOT_ACCEPTED_ENTRY_STATUSES.has(status)) {
    return { listed: false, notRunningLabel: null, inCatalog: false };
  }
  // The catalog is decided on the lifecycle and check-in status alone (MYK9-2387).
  const fromLifecycle = notRunningStateOf({
    entryStatus: input.entryStatus,
    checkInStatus: input.checkInStatus,
  });
  const inCatalog = fromLifecycle === null || fromLifecycle === 'pending';
  // The sheet label follows the one precedence (R1-a), with the recorded result counted.
  const state = notRunningStateOf(input);
  return { listed: true, notRunningLabel: state ? LABEL_OF[state] : null, inCatalog };
}
