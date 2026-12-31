import type { PendingMutation } from './types';

/**
 * MYK9-3858: how long this write sat in the queue, sent with every upload.
 *
 * A device that was offline uploads hours-old writes, and the database triggers
 * cannot tell them from live ones; `notify_class_status_push` reads this header
 * and stays quiet for an old one. It is an age, not a time, so both ends come
 * from the same device clock and a wrong clock does not matter.
 */
export const QUEUED_AGE_HEADER = 'x-myk9-queued-ms';

/** Stamp a query or RPC builder with the mutation's age. Returns the builder. */
export function withQueuedAge<T>(request: T, mutation: PendingMutation): T {
  const age = Date.now() - mutation.timestamp;
  const builder = request as { setHeader?: (name: string, value: string) => unknown };
  // Test stubs have no setHeader; mutation-queued-age.test.ts proves the real client does.
  if (Number.isFinite(age) && typeof builder.setHeader === 'function') {
    builder.setHeader(QUEUED_AGE_HEADER, String(Math.max(0, Math.round(age))));
  }
  return request;
}
