/**
 * Warn when the unsent-change list reaches this size. A two-day show entered wholly offline
 * leaves roughly 5 unsent changes per dog (check-in, run order, in-ring, score, placement), so
 * a 300-dog weekend holds about 1,500 and a 600-dog one about 3,500 (MYK9-3135), well below.
 */
export const QUEUE_WARNING_THRESHOLD = 5000;

/** Maximum unsent changes; the next save is refused at this size. Twice the warning. */
export const QUEUE_MAX_SIZE = 10000;

/** Past the warning size, the notice repeats on every Nth save (the toast replaces itself). */
export const BACKLOG_REMINDER_EVERY = 250;

export type MutationQueueCapacity = 'ok' | 'warning' | 'overflow';

export function getMutationQueueCapacity(count: number): MutationQueueCapacity {
  if (count >= QUEUE_MAX_SIZE) return 'overflow';
  if (count >= QUEUE_WARNING_THRESHOLD) return 'warning';
  return 'ok';
}
