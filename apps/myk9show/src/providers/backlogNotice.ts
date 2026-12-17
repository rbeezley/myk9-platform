import { QUEUE_WARNING_THRESHOLD } from '@myk9/replication';

/** Past the warning size, the notice comes back after this many more unsent changes. */
export const BACKLOG_REMINDER_EVERY = 250;

/**
 * Which notice band an unsent-change count is in: -1 below the warning size, 0 from the warning
 * size up to the first reminder, then one more per reminder step. Read from the real count, so
 * writes that commit in any order or at once cannot skip a notice (MYK9-3135).
 */
export function backlogNoticeBand(pendingCount: number): number {
  if (pendingCount < QUEUE_WARNING_THRESHOLD) return -1;
  return Math.floor((pendingCount - QUEUE_WARNING_THRESHOLD) / BACKLOG_REMINDER_EVERY);
}

/** True when the count has moved into a band the person has not been told about. */
export function shouldAnnounceBacklog(pendingCount: number, lastBand: number): boolean {
  const band = backlogNoticeBand(pendingCount);
  return band >= 0 && band !== lastBand;
}

export function backlogNoticeText(pendingCount: number): string {
  return `This device is holding ${pendingCount} changes that have not been sent. Everything is saved here. Connect to the internet when you can so they can be sent.`;
}
