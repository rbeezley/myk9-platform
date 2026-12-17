import { describe, expect, it } from 'vitest';
import { QUEUE_WARNING_THRESHOLD } from '@myk9/replication';
import { backlogNoticeBand, shouldAnnounceBacklog } from './backlogNotice';

describe('backlog notice bands (MYK9-3135)', () => {
  it('is silent below the warning size and speaks first at it', () => {
    expect(backlogNoticeBand(QUEUE_WARNING_THRESHOLD - 1)).toBe(-1);
    expect(shouldAnnounceBacklog(QUEUE_WARNING_THRESHOLD - 1, -1)).toBe(false);
    expect(shouldAnnounceBacklog(QUEUE_WARNING_THRESHOLD, -1)).toBe(true);
  });

  it('does not repeat inside a band, and reminds in the next', () => {
    expect(shouldAnnounceBacklog(QUEUE_WARNING_THRESHOLD + 1, 0)).toBe(false);
    expect(shouldAnnounceBacklog(QUEUE_WARNING_THRESHOLD + 249, 0)).toBe(false);
    expect(shouldAnnounceBacklog(QUEUE_WARNING_THRESHOLD + 250, 0)).toBe(true);
  });

  it('still speaks when a burst of writes jumps past the exact threshold', () => {
    expect(shouldAnnounceBacklog(QUEUE_WARNING_THRESHOLD + 7, -1)).toBe(true);
  });

  it('re-arms once the backlog has drained below the warning size', () => {
    const lastBand = backlogNoticeBand(QUEUE_WARNING_THRESHOLD - 10);
    expect(lastBand).toBe(-1);
    expect(shouldAnnounceBacklog(QUEUE_WARNING_THRESHOLD, lastBand)).toBe(true);
  });
});
