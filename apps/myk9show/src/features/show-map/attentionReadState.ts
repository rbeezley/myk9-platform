/**
 * MYK9-3254: ONE settlement rule for every read the Needs Attention tab count is built from
 * (schedule, entries, judges, incidents, tasks, waitlist, held roster, class rows, print history,
 * printed sheets, publish checks). Each read reports through `classifyAttentionRead`, and
 * `combineAttentionReads` folds them, so no call site invents its own idea of "still coming".
 *
 *  - `pending`: no usable answer yet and one is on its way, OR a refetch is replacing rows the
 *    hook itself calls unavailable (cached rows being re-read). The count waits.
 *  - `failed`: no usable answer and none is coming (an error, paused offline, never run). Terminal:
 *    the count publishes a floor ("N+") or "?", never 0 and never nothing.
 *  - `ready`: a usable answer is in hand. A background refetch alone does not hold the count;
 *    a failed refresh of rows we still hold is a floor, reported separately (`isQueryCurrent`).
 */
export type AttentionReadState = 'pending' | 'failed' | 'ready';

export interface AttentionReadInput {
  /** Data (possibly cached) is in hand. */
  hasData: boolean;
  /** A request is running (React Query `isFetching`, or the store's loading status). */
  isFetching: boolean;
  isError: boolean;
  /**
   * The hook that owns the read says the rows it holds cannot be trusted right now (cached rows
   * being replaced). Defaults to true: having data is enough.
   */
  dataUsable?: boolean;
  /** A read that is switched off asks nothing and is `ready`. Defaults to true. */
  enabled?: boolean;
}

export function classifyAttentionRead({
  hasData,
  isFetching,
  isError,
  dataUsable = true,
  enabled = true,
}: AttentionReadInput): AttentionReadState {
  if (!enabled) return 'ready';
  if (hasData && dataUsable && !isError) return 'ready';
  if (isFetching) return 'pending';
  // Rows in hand that failed their refresh still show; the count is a floor, not a wait.
  if (hasData && dataUsable) return 'ready';
  return 'failed';
}

export interface CombinedAttentionReads {
  state: AttentionReadState;
  pending: boolean;
  failed: boolean;
}

/** Pending if any read is pending; otherwise failed if any failed; otherwise ready. */
export function combineAttentionReads(
  states: readonly AttentionReadState[]
): CombinedAttentionReads {
  const pending = states.includes('pending');
  const failed = !pending && states.includes('failed');
  return { state: pending ? 'pending' : failed ? 'failed' : 'ready', pending, failed };
}
